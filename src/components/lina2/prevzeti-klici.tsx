import { useEffect, useRef, useState, useMemo } from "react";
import type { CallSession, StorageView, Pravila } from "@/lib/lina/types.ts";
import { lokalizacija, sporociloNapake, sporociloStreznika, t } from "@/lib/lina/besedila.ts";
import { t2 } from "./besedila.ts";
import { Ikona } from "./domov.tsx";
import { PrepisKlica, ZnackaTelefon } from "@/components/klic-telefon.tsx";
import { blokirajStevilkoFn, imenikSeznamFn, imenikShraniFn, odpriMapoPodatkovFn, odpriMapoZapiskovFn, readPravilaFn } from "@/lib/lina/functions.ts";
import { kajJeHotel, normalizirajTelefon } from "@/lib/lina/imenik.ts";
import { jeBlokirljiva } from "@/lib/lina/filter-klicev.ts";
import { vE164 } from "@/lib/lina/plast.ts";
import type { TelefonLinije } from "@/lib/lina/oznaka-linije.ts";
import { LinaDesk } from "@/components/lina-desk.tsx";
import { usePreverjeniKlici } from "@/lib/lina/preverjeni-klici.ts";
import { akcijaKlica, sporociloKlica } from "@/lib/lina/akcija-klica.ts";
import { DejanjaKlica, OZNAKA_AKCIJE } from "./dejanja-klica.tsx";
import { NezeleniKlici } from "./nezeleni-klici.tsx";
import { naloziSpomin, zapomniSi } from "./spomin.ts";

type Props = {
  calls: CallSession[];
  storage?: StorageView;
  pravila?: Pravila;
  telefonLinije?: TelefonLinije | null;
  vdelanProps?: Parameters<typeof LinaDesk>[0];
  /** UI-4: klic, izbran na Domovu: prepis je odprt, vrstica v pogledu in v fokusu */
  zacetniKlic?: string | null;
  /** T6: osnutek za ukazno polje asistentke (lastnik ga uredi in poslje sam) */
  onVAsistentko?: (besedilo: string) => void;
};

function oblikujTelefon(tel: string): string {
  return tel.replace(/^(\+386)(\d{2})(\d{3})(\d{3})$/, "$1 $2 $3 $4");
}

function formatirajDatum(isoString?: string): string {
  if (!isoString) return "";
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    return d.toLocaleString(lokalizacija(), {
      day: "numeric",
      month: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return isoString;
  }
}

const FILTRI_KLICEV = ["vsi", "nepreverjeni", "telefon", "racunalnik", "nujno"] as const;
type FilterKlicev = (typeof FILTRI_KLICEV)[number];

export function PrevzetiKliciPanel({ calls, storage, pravila, telefonLinije, vdelanProps, zacetniKlic = null, onVAsistentko }: Props) {
  const [izbranFilter, setFilter] = useState<FilterKlicev | null>(null);
  const filter = izbranFilter ?? "vsi";
  const [iskanje, setIskanje] = useState("");
  const [odprtiPrepisi, setOdprtiPrepisi] = useState<Record<string, boolean>>(() => (zacetniKlic ? { [zacetniKlic]: true } : {}));
  const vrsticaIzbranega = useRef<HTMLLIElement>(null);
  useEffect(() => {
    vrsticaIzbranega.current?.scrollIntoView({ block: "center" });
    vrsticaIzbranega.current?.focus();
  }, []);
  const [kopirano, setKopirano] = useState(false);
  // Grok in agy 19. 12. 2026: klicatelja z neznano stevilko dodas v imenik neposredno s kartice klica
  const [vImenik, setVImenik] = useState<Record<string, { stanje: "teku" | "dodano" | "napaka"; sporocilo?: string }>>({});
  // stevilke iz zivega imenika (pregled agy/Grok 19. 12.): drug klic iste stevilke ali stik, dodan v Imeniku, gumba nima
  const [znaneStevilke, setZnaneStevilke] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    void imenikSeznamFn()
      .then((sez) => setZnaneStevilke(new Set(sez.map((x) => x.telefon))))
      .catch(() => undefined);
  }, []);
  const znana = (tel: string) => {
    const n = normalizirajTelefon(tel);
    return n.replace(/\D/g, "").length < 6 || znaneStevilke.has(n);
  };
  const dodajVImenik = (sid: string, ime: string, tel: string, kdaj?: string) => {
    const st = vImenik[sid]?.stanje;
    if (st === "teku" || st === "dodano") return;
    setVImenik((m) => ({ ...m, [sid]: { stanje: "teku" } }));
    void imenikShraniFn({ data: { ime: (ime || tel).slice(0, 80), telefon: tel, opomba: t2("kliciImenikOpomba").replace("{d}", formatirajDatum(kdaj)), samoNov: true } })
      .then((r) => {
        setVImenik((m) => ({ ...m, [sid]: r.ok ? { stanje: "dodano" } : { stanje: "napaka", sporocilo: r.sporocilo } }));
        if (r.ok) setZnaneStevilke((z) => new Set([...z, normalizirajTelefon(tel)]));
      })
      .catch(() => setVImenik((m) => ({ ...m, [sid]: { stanje: "napaka", sporocilo: t2("kliciImenikNapaka") } })));
  };
  const [blokirane, setBlokirane] = useState<readonly string[]>(pravila?.blokirane ?? []);
  const [filterKlicev, setFilterKlicev] = useState<Pravila | null>(null);
  useEffect(() => {
    void readPravilaFn()
      .then((p) => {
        setFilterKlicev(p);
        setBlokirane(p.blokirane ?? []);
      })
      .catch(() => undefined);
  }, []);
  const [blokadaTece, setBlokadaTece] = useState(false);
  const [napakaBlokade, setNapakaBlokade] = useState<{ stevilka: string; sporocilo: string } | null>(null);
  const preklopiBlokado = (stevilka: string, blokiraj: boolean) => {
    if (blokadaTece) return;
    setBlokadaTece(true);
    setNapakaBlokade(null);
    void blokirajStevilkoFn({ data: { stevilka, blokiraj } })
      .then((r) => (r.ok ? setBlokirane(r.blokirane) : setNapakaBlokade({ stevilka, sporocilo: r.sporocilo })))
      .catch(() => setNapakaBlokade({ stevilka, sporocilo: t2("kliciBlokadaNapaka") }))
      .finally(() => setBlokadaTece(false));
  };
  const [odpiram, setOdpiram] = useState(false);
  const [statusMape, setStatusMape] = useState<string | null>(null);
  const [kratkiKlici, setKratkiKlici] = useState(false);
  const [pokaziSimulator, setPokaziSimulator] = useState(false);

  const { jePreverjen, nepreverjeniCount, oznaciKlic, oznaciVseKlice } = usePreverjeniKlici(calls);

  // NALOGA-58: zadnji filter klicev ostane (iskalni niz ne: lahko je ime ali stevilka klicatelja).
  const [filterNalozen, setFilterNalozen] = useState(false);
  useEffect(() => {
    // izbrani klic mora biti viden: zapomnjeni filter bi ga lahko skril (ostane shranjen za naslednjic)
    if (zacetniKlic) return;
    let zivo = true;
    void naloziSpomin().then((sp) => {
      if (!zivo) return;
      const f = sp.filtri["klici.filter"];
      if (FILTRI_KLICEV.includes(f as FilterKlicev)) setFilter((prej) => prej ?? (f as FilterKlicev)); // izbira med nalaganjem ostane
      if (sp.filtri["klici.kratki"] === "1") setKratkiKlici(true);
      setFilterNalozen(true);
    });
    return () => {
      zivo = false;
    };
  }, []);
  useEffect(() => {
    if (filterNalozen) zapomniSi({ filtri: { "klici.filter": filter, "klici.kratki": kratkiKlici ? "1" : "0" } });
  }, [filter, kratkiKlici, filterNalozen]);

  // pregled 11. 12., U-13: brez izmisljene poti Linux; dokler mapa ni znana, poti ne prikazemo
  const mapaPot = storage?.mapa ?? "";

  // Preštej klice po izvoru in nujnosti
  const stevilke = useMemo(() => {
    let telefon = 0;
    let racunalnik = 0;
    let nujni = 0;
    for (const c of calls) {
      if (c.izvor === "telefon") telefon++;
      else racunalnik++;
      if (c.povzetek?.nujno || c.order?.tajnica?.nujno) nujni++;
    }
    return { skupaj: calls.length, telefon, racunalnik, nujni, nepreverjeni: nepreverjeniCount };
  }, [calls, nepreverjeniCount]);
  // Gumb »nujno« je viden samo, ko so nujni klici; zapomnjen »nujno« brez njih bi dal prazen seznam brez izbranega gumba.
  useEffect(() => {
    if (filter === "nujno" && stevilke.nujni === 0) setFilter("vsi");
  }, [filter, stevilke.nujni]);

  // Filtriraj in uredi klice (najnovejši na vrhu)
  const filtriraniKlici = useMemo(() => {
    const q = iskanje.trim().toLowerCase();
    const urejeni = [...calls].sort((a, b) => {
      const ta = new Date(a.startedAt || 0).getTime();
      const tb = new Date(b.startedAt || 0).getTime();
      return tb - ta;
    });

    return urejeni.filter((c) => {
      if (filter === "nepreverjeni" && jePreverjen(c)) return false;
      if (filter === "telefon" && c.izvor !== "telefon") return false;
      if (filter === "racunalnik" && c.izvor === "telefon") return false;
      if (filter === "nujno" && !(c.povzetek?.nujno || c.order?.tajnica?.nujno)) return false;

      if (!q) return true;

      const ime = (c.order?.customerName || c.stik?.ime || "").toLowerCase();
      const tel = (c.from || c.order?.phone || "").toLowerCase();
      const sporocilo = (
        c.povzetek?.sporocilo ||
        c.povzetek?.zelel ||
        c.order?.tajnica?.sporocilo ||
        c.dobesedno ||
        ""
      ).toLowerCase();
      const zapisek = (c.zapisek || "").toLowerCase();
      const vTranskriptu = (c.transcript || []).some((t) => t.text.toLowerCase().includes(q));

      return (
        ime.includes(q) ||
        tel.includes(q) ||
        sporocilo.includes(q) ||
        zapisek.includes(q) ||
        vTranskriptu
      );
    });
  }, [calls, filter, iskanje, jePreverjen]);

  const prepisVklopljen = (sid: string) => Boolean(odprtiPrepisi[sid]);

  const preklopiPrepis = (sid: string) => {
    setOdprtiPrepisi((prev) => ({
      ...prev,
      [sid]: !prev[sid],
    }));
  };

  const kopirajPot = async () => {
    try {
      await navigator.clipboard.writeText(mapaPot);
      setKopirano(true);
      setTimeout(() => setKopirano(false), 2500);
    } catch {
      setStatusMape(t2("kliciKopirajNi"));
    }
  };

  const odpriMapo = async (zvrst: "podatki" | "zapiski") => {
    setOdpiram(true);
    setStatusMape(null);
    try {
      const rez = zvrst === "podatki" ? await odpriMapoPodatkovFn() : await odpriMapoZapiskovFn();
      if (rez.ok) {
        setStatusMape(t2("kliciMapaOdprta").replace("{mapa}", () => rez.mapa));
      } else {
        setStatusMape(rez.razlog || t2("kliciMapaNi"));
      }
    } catch (e) {
      setStatusMape(sporociloNapake(e));
    } finally {
      setOdpiram(false);
      setTimeout(() => setStatusMape(null), 5000);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Glava oddelka */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="display flex items-center gap-2.5 text-2xl font-bold tracking-tight text-[var(--color-ink)] sm:text-3xl">
            <span className="flex h-9 w-9 items-center text-base justify-center rounded-xl bg-[var(--color-moss)]/10 text-[var(--color-moss)]">
              <Ikona ime="klic" />
            </span>
            {t2("kliciNaslov")}
          </h1>
          <p className="mt-1 text-sm text-[var(--color-moss)]">
            {t2("kliciOpis")}
          </p>
        </div>

        {/* Števci */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] border border-[var(--color-rule)]">
            <span className="h-2 w-2 rounded-full bg-[var(--color-moss)]" aria-hidden="true" />
            {stevilke.skupaj} {t2("d2KlicevSkupaj")}
          </span>
          {nepreverjeniCount > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-brass)]/10 px-2.5 py-1 text-xs font-semibold text-[var(--color-brass)] border border-[var(--color-brass)]/40">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--color-brass)] animate-pulse motion-reduce:animate-none" />
              {nepreverjeniCount} {t2("kliciNepreverjeni").toLowerCase()}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-moss)]/10 px-2.5 py-1 text-xs font-medium text-[var(--color-moss)] border border-[var(--color-rule)]">
              <svg className="w-3.5 h-3.5 text-[var(--color-moss)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              {t2("kliciVsePreverjeno")}
            </span>
          )}
          {stevilke.telefon > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-moss)]/10 px-2.5 py-1 text-xs font-medium text-[var(--color-moss)] border border-[var(--color-rule)]">
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="5" y="2" width="14" height="20" rx="2" ry="2" />
                <line x1="12" y1="18" x2="12.01" y2="18" />
              </svg>
              {stevilke.telefon} {t2("kliciTelefon")}
            </span>
          ) : null}
          {stevilke.racunalnik > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-ink)]/5 px-2.5 py-1 text-xs font-medium text-[var(--color-ink)] border border-[var(--color-rule)]">
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                <line x1="8" y1="21" x2="16" y2="21" />
                <line x1="12" y1="17" x2="12" y2="21" />
              </svg>
              {stevilke.racunalnik} {t2("kliciRacunalnik")}
            </span>
          ) : null}
          {stevilke.nujni > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-signal)]/10 px-2.5 py-1 text-xs font-semibold text-[var(--color-signal)] border border-[var(--color-signal)]/40">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--color-signal-fill)] animate-pulse motion-reduce:animate-none" />
              {stevilke.nujni} {t2("kliciNujni")}
            </span>
          ) : null}
        </div>
      </div>

      {/* Kartica mape z izpisi in podatki klicev */}
      <section className="rounded-2xl border-2 border-[var(--color-rule)] bg-gradient-to-br from-[var(--color-surface)] via-[var(--color-surface)] to-[var(--color-sheet)] p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <svg className="w-5 h-5 text-[var(--color-moss)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
              </svg>
              <h2 className="text-base font-bold text-[var(--color-ink)]">
                {t2("kliciMapaNaslov")}
              </h2>
            </div>
            <p className="text-xs text-[var(--color-moss)]">
              {t2("kliciMapaOpis")}
            </p>
            {mapaPot ? (
              <div className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-surface)] px-3 py-1.5 text-xs font-mono text-[var(--color-ink)] border border-[var(--color-rule)] select-all">
                <span>{mapaPot}</span>
              </div>
            ) : null}
            <p className="text-xs text-[var(--color-brass)]">
              {t2("kliciDatotekeInfo")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={odpiram}
              onClick={() => void odpriMapo("podatki")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--color-ink-fill)] px-3.5 py-2 text-xs font-semibold text-[var(--lina2-na-polnilu)] shadow-sm hover:opacity-90 transition-colors disabled:opacity-50"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                <line x1="12" y1="11" x2="12" y2="17" />
                <polyline points="9 14 12 11 15 14" />
              </svg>
              <span>{t2("kliciOdpriMapo")}</span>
            </button>
            <button
              type="button"
              disabled={odpiram}
              onClick={() => void odpriMapo("zapiski")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] shadow-sm hover:bg-[var(--color-sheet)] transition-colors disabled:opacity-50"
            >
              <svg className="w-4 h-4 text-[var(--color-moss)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
                <polyline points="10 9 9 9 8 9" />
              </svg>
              <span>{t2("kliciOdpriZapiske")}</span>
            </button>
            <button
              type="button"
              disabled={!mapaPot}
              onClick={() => void kopirajPot()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-sheet)] transition-colors"
            >
              <svg className="w-3.5 h-3.5 text-[var(--color-moss)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              <span>{kopirano ? t2("kliciPotKopirana") : t2("kliciKopirajPot")}</span>
            </button>
          </div>
        </div>

        {statusMape ? (
          <div className="mt-3 rounded-lg bg-[var(--color-moss)]/10 px-3 py-2 text-xs text-[var(--color-ink)] border border-[var(--color-rule)]">
            {statusMape}
          </div>
        ) : null}
      </section>

      {filterKlicev ? <NezeleniKlici pravila={filterKlicev} blokirane={blokirane} zaseden={blokadaTece} onOdblokiraj={(s) => preklopiBlokado(s, false)} /> : null}

      {/* Iskanje in filtri */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--color-moss)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            aria-label={t2("kliciIskanje")}
            value={iskanje}
            onChange={(e) => setIskanje(e.target.value)}
            placeholder={t2("kliciIskanje")}
            className="w-full rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] py-2 pl-9 pr-3 text-sm text-[var(--color-ink)] placeholder:text-[var(--color-moss)] focus:border-[var(--color-ink)] focus:ring-1 focus:ring-[var(--color-ink)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFilter("vsi")}
            aria-pressed={filter === "vsi"}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              filter === "vsi"
                ? "bg-[var(--color-ink-fill)] text-[var(--lina2-na-polnilu)] shadow-sm"
                : "bg-[var(--color-surface)] text-[var(--color-ink)] border border-[var(--color-rule)] hover:bg-[var(--color-sheet)]"
            }`}
          >
            {t2("kliciVsi")} ({stevilke.skupaj})
          </button>
          <button
            type="button"
            onClick={() => setFilter("nepreverjeni")}
            aria-pressed={filter === "nepreverjeni"}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
              filter === "nepreverjeni"
                ? "bg-[var(--color-ink-fill)] text-[var(--lina2-na-polnilu)] shadow-sm"
                : "bg-[var(--color-surface)] text-[var(--color-ink)] border border-[var(--color-rule)] hover:bg-[var(--color-sheet)]"
            }`}
          >
            <span>{t2("kliciNepreverjeni")}</span>
            <span className={`rounded-full px-1.5 py-0.2 text-[13px] font-bold ${filter === "nepreverjeni" ? "bg-[var(--lina2-na-polnilu)]/20 text-[var(--lina2-na-polnilu)]" : "bg-[var(--color-brass)]/20 text-[var(--color-ink)]"}`}>
              {nepreverjeniCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setFilter("telefon")}
            aria-pressed={filter === "telefon"}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              filter === "telefon"
                ? "bg-[var(--color-ink-fill)] text-[var(--lina2-na-polnilu)] shadow-sm"
                : "bg-[var(--color-surface)] text-[var(--color-ink)] border border-[var(--color-rule)] hover:bg-[var(--color-sheet)]"
            }`}
          >
            {t2("kliciTelefon")} ({stevilke.telefon})
          </button>
          <button
            type="button"
            onClick={() => setFilter("racunalnik")}
            aria-pressed={filter === "racunalnik"}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              filter === "racunalnik"
                ? "bg-[var(--color-ink-fill)] text-[var(--lina2-na-polnilu)] shadow-sm"
                : "bg-[var(--color-surface)] text-[var(--color-ink)] border border-[var(--color-rule)] hover:bg-[var(--color-sheet)]"
            }`}
          >
            {t2("kliciRacunalnik")} ({stevilke.racunalnik})
          </button>
          {stevilke.nujni > 0 ? (
            <button
              type="button"
              onClick={() => setFilter("nujno")}
              aria-pressed={filter === "nujno"}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                filter === "nujno"
                  ? "bg-[var(--color-signal-fill)] text-[var(--lina2-na-polnilu)] shadow-sm"
                  : "bg-[var(--color-surface)] text-[var(--color-signal)] border border-[var(--color-signal)]/50 hover:bg-[var(--color-sheet)]"
              }`}
            >
              {t2("kliciNujni")} ({stevilke.nujni})
            </button>
          ) : null}

          <button
            type="button"
            onClick={oznaciVseKlice}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-rule)] bg-[var(--color-moss)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-moss)]/20 transition-colors"
            title={t2("kliciOznaciVsePreverjeno")}
          >
            <svg className="w-3.5 h-3.5 text-[var(--color-moss)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span>{t2("kliciOznaciVsePreverjeno")}</span>
          </button>

          {vdelanProps ? (
            <button
              type="button"
              onClick={() => setPokaziSimulator(!pokaziSimulator)}
              className="rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-sheet)]"
            >
              {t2("kliciSimulator")}
            </button>
          ) : null}
        </div>
      </div>

      {/* Simulator / virtualna slušalka ob izbiri */}
      {pokaziSimulator && vdelanProps ? (
        <div className="rounded-2xl border border-[var(--color-rule)] bg-[var(--color-sheet)] p-4">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-[var(--color-rule)]">
            <h3 className="text-sm font-semibold">{t2("kliciSimulator")}</h3>
            <button
              type="button"
              onClick={() => setPokaziSimulator(false)}
              className="text-xs text-[var(--color-moss)] hover:underline"
            >
              {t2("kliciZapriSimulator")}
            </button>
          </div>
          <LinaDesk {...vdelanProps} zacetniZavihek="klic" vdelan />
        </div>
      ) : null}

      {/* Seznam klicev */}
      {filtriraniKlici.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--color-rule)] bg-[var(--color-sheet)] p-12 text-center">
          <p className="text-sm font-medium text-[var(--color-moss)]">
            {iskanje ? t2("kliciNiZadetkov") : t2("kliciPrazno")}
          </p>
        </div>
      ) : (
        <ul className="space-y-4" data-prevzeti-klici="1">
          {filtriraniKlici.map((call) => {
            const sid = call.callSid;
            const odprt = prepisVklopljen(sid);
            const jeTelefon = call.izvor === "telefon";
            const jeNujno = Boolean(call.povzetek?.nujno || call.order?.tajnica?.nujno);
            const preverjen = jePreverjen(call);
            const ime = call.order?.customerName || call.stik?.ime || "";
            const tel = call.from || call.order?.phone || "";
            const sporocilo = sporociloKlica(call);
            const akcija = akcijaKlica(call);
            const imaPrepis = (call.transcript && call.transcript.length > 0) || call.dobesedno;
            const v = vImenik[sid];
            // samo stevilka klica: povedana stevilka (order.phone) je lahko od koga drugega
            const zaBlokado = jeBlokirljiva(call.from ?? "");
            const blokiran = zaBlokado && blokirane.includes(vE164(call.from) ?? "");

            return (
              <li
                key={sid}
                ref={sid === zacetniKlic ? vrsticaIzbranega : undefined}
                tabIndex={sid === zacetniKlic ? -1 : undefined}
                className="rounded-2xl border border-[var(--color-rule)] bg-[var(--color-surface)] p-5 shadow-xs transition-shadow hover:shadow-sm"
              >
                {/* Zgornja vrstica klica */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-[var(--color-ink)]">
                        {ime || (tel ? oblikujTelefon(tel) : t("uiKlicNeznan"))}
                      </h3>
                      {ime && tel ? (
                        <span className="rounded-md bg-[var(--color-sheet)] px-2 py-0.5 font-mono text-xs text-[var(--color-ink)]">
                          {oblikujTelefon(tel)}
                        </span>
                      ) : null}
                      {preverjen ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--color-moss)]/10 px-2 py-0.5 text-xs font-medium text-[var(--color-moss)] border border-[var(--color-rule)]">
                          <svg className="w-3 h-3 text-[var(--color-moss)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                          {t2("kliciPreverjen")}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--color-brass)]/10 px-2 py-0.5 text-xs font-semibold text-[var(--color-brass)] border border-[var(--color-brass)]/40">
                          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--color-brass)] animate-pulse motion-reduce:animate-none" />
                          {t2("kliciNovoOznaka")}
                        </span>
                      )}
                      {jeTelefon ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--color-moss)]/10 px-2 py-0.5 text-xs font-medium text-[var(--color-moss)] border border-[var(--color-rule)]">
                          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <rect x="5" y="2" width="14" height="20" rx="2" ry="2" />
                            <line x1="12" y1="18" x2="12.01" y2="18" />
                          </svg>
                          {t2("kliciTelefon")}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--color-ink)]/5 px-2 py-0.5 text-xs font-medium text-[var(--color-ink)] border border-[var(--color-rule)]">
                          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                            <line x1="8" y1="21" x2="16" y2="21" />
                            <line x1="12" y1="17" x2="12" y2="21" />
                          </svg>
                          {t2("kliciRacunalnik")}
                        </span>
                      )}
                      {call.zavrnjen ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--color-signal)]/10 px-2 py-0.5 text-xs font-medium text-[var(--color-signal)]">
                          {t2(call.prekinjen ? "kliciZavrnjenPrekinjen" : call.zavrnjen === "tujina" ? "kliciZavrnjenTujina" : "kliciZavrnjenBlokirana")}
                        </span>
                      ) : null}
                      {jeNujno ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--color-signal)]/10 px-2 py-0.5 text-xs font-bold text-[var(--color-signal)]">
                          {t2("kliciNujno")}
                        </span>
                      ) : null}
                      {akcija ? (
                        <span data-akcija={akcija.vrsta} className="inline-flex items-center rounded-md bg-[var(--color-ink)]/5 px-2 py-0.5 text-xs font-semibold text-[var(--color-ink)] border border-[var(--color-rule)]">
                          {t2(OZNAKA_AKCIJE[akcija.vrsta])}
                        </span>
                      ) : null}
                      {call.status === "v-teku" ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--color-brass)]/10 px-2 py-0.5 text-xs font-medium text-[var(--color-brass)]">
                          {t2("kliciVTeku")}
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-1 text-xs text-[var(--color-moss)]">
                      {formatirajDatum(call.startedAt)}
                      {call.order?.productName ? ` · ${call.order.productName}` : ""}
                    </p>
                  </div>

                  {/* Gumbi dejanj */}
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <button
                      type="button"
                      onClick={() => oznaciKlic(sid, !preverjen)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                        preverjen
                          ? "bg-[var(--color-surface)] text-[var(--color-moss)] border border-[var(--color-rule)] hover:bg-[var(--color-sheet)]"
                          : "bg-[var(--color-ink-fill)] text-[var(--lina2-na-polnilu)] shadow-xs hover:opacity-90"
                      }`}
                      title={preverjen ? t2("kliciOznaciNepreverjen") : t2("kliciOznaciPreverjen")}
                    >
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      <span>{preverjen ? t2("kliciPreverjen") : t2("kliciOznaciPreverjen")}</span>
                    </button>
                    {tel && !call.stik && (v?.stanje === "dodano" || !znana(tel)) ? (
                      <>
                        <button
                          type="button"
                          disabled={v?.stanje === "teku"}
                          aria-disabled={v?.stanje === "dodano"}
                          onClick={() => dodajVImenik(sid, ime, tel, call.startedAt)}
                          className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors bg-[var(--color-sheet)] text-[var(--color-ink)] hover:bg-[var(--color-rule)] disabled:opacity-60 aria-disabled:opacity-60"
                        >
                          <span>{t2(v?.stanje === "dodano" ? "kliciDodanoVImenik" : "kliciDodajVImenik")}</span>
                        </button>
                        <span className="sr-only" role="status">{v?.stanje === "dodano" ? t2("kliciDodanoVImenik") : ""}</span>
                        {v?.stanje === "napaka" ? (
                          <span role="alert" className="text-xs font-medium text-[var(--color-signal)]">{sporociloStreznika(v.sporocilo)}</span>
                        ) : null}
                      </>
                    ) : null}
                    {zaBlokado ? (
                      <>
                        <button
                          type="button"
                          disabled={blokadaTece}
                          onClick={() => preklopiBlokado(call.from, !blokiran)}
                          className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors bg-[var(--color-sheet)] text-[var(--color-ink)] hover:bg-[var(--color-rule)] disabled:opacity-60"
                        >
                          <span>{t2(blokiran ? "kliciOdblokiraj" : "kliciBlokiraj")}</span>
                        </button>
                        {napakaBlokade?.stevilka === call.from ? (
                          <span role="alert" className="text-xs font-medium text-[var(--color-signal)]">{sporociloStreznika(napakaBlokade.sporocilo)}</span>
                        ) : null}
                      </>
                    ) : null}
                    {imaPrepis ? (
                      <button
                        type="button"
                        onClick={() => preklopiPrepis(sid)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                          odprt
                            ? "bg-[var(--color-ink-fill)] text-[var(--lina2-na-polnilu)]"
                            : "bg-[var(--color-sheet)] text-[var(--color-ink)] hover:bg-[var(--color-rule)]"
                        }`}
                      >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                        </svg>
                        <span>{odprt ? t2("kliciSkrijPrepis") : t2("kliciPokaziPrepis")}</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Vsebina / sporočilo klica */}
                {sporocilo ? (
                  <div className="mt-3 rounded-xl bg-[var(--color-sheet)] p-3 text-sm text-[var(--color-ink)] border border-[var(--color-rule)]/50">
                    <p className="text-xs font-medium text-[var(--color-moss)] mb-1">
                      {t2("kliciZabelezeno")}
                    </p>
                    <p className="leading-relaxed">{sporocilo}</p>
                  </div>
                ) : null}

                {akcija ? <DejanjaKlica kdo={ime || oblikujTelefon(tel)} telefon={tel} cas={formatirajDatum(call.startedAt)} sporocilo={sporocilo || kajJeHotel(call)} povratni={akcija.povratni} pravila={filterKlicev ?? pravila ?? {}} onVAsistentko={onVAsistentko} /> : null}

                {/* Zapis klica na disku */}
                {call.zapisek ? (
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-[var(--color-brass)] font-mono">
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    </svg>
                    <span>zapiski/{call.zapisek}</span>
                  </div>
                ) : null}

                {/* Razširjen dobeseden prepis pogovora */}
                {odprt ? (
                  <div className="mt-4 pt-4 border-t border-[var(--color-rule)]">
                    <p className="text-xs font-semibold text-[var(--color-ink)] mb-2 flex items-center gap-1.5">
                      <svg className="w-4 h-4 text-[var(--color-moss)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                      </svg>
                      {t2("kliciPrepisNaslov")}
                    </p>
                    <PrepisKlica call={call} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
