import { useCallback, useEffect, useState } from "react";
import { vprasajZvezekFn, zvezkiDejanjeFn, zvezkiFn, zvokZvezkaFn } from "@/lib/lina/functions.ts";
import { lokalizacija, t } from "@/lib/lina/besedila.ts";
import type { CallSession } from "@/lib/lina/types.ts";
import { tZ, type BesedaZ } from "@/lib/lina/besedila-zvezki.ts";
import { besedaDatotek, type BesedaDatotek } from "@/lib/lina/znanje-datoteke-besedila.ts";
import type { NapakaZvezka, OdgovorZvezka, StanjeZvezkov, VirZvezka, Zvezek } from "@/lib/lina/zvezki.server.ts";
import { filtrirajZvezke, steviloBesed, VRSTE_PREOBLIKOVANJA, type VrstaPreoblikovanja } from "@/lib/lina/zvezki.ts";
import { Ikona } from "./domov.tsx";

/**
 * NALOGA-91: zaslon Zvezki (levi meni). Viri po projektu, vprasanje s citati, preoblikovanja na vir, zvocni povzetek z Lininim glasom.
 * ZvezkiPogled je cist izris (vitest brez nalaganja); ZvezkiPanel nalaga in klice streznik.
 */
export const MEJA_VPRASANJA = 2000;
/** Najvec bajtov dokumenta (enako kot MEJE_DOKUMENTA.bajtov na strezniku): vecjega ne posljemo. */
export const NAJVEC_BAJTOV_DATOTEKE = 15 * 1024 * 1024;
const POLJE = "rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-2 py-1 text-sm";

export function besediloNapake(n: NapakaZvezka): string {
  if (n.napaka === "dokument") return besedaDatotek(n.razlog as BesedaDatotek);
  if (n.napaka === "model") return n.sporocilo;
  if (n.napaka === "glas") return n.koda === "samoMoje" ? tZ("e_samoMoje") : t(n.koda);
  return tZ(`e_${n.napaka}` as BesedaZ);
}

const jeNapaka = (x: unknown): x is NapakaZvezka => Boolean(x && typeof x === "object" && "napaka" in x);

export type DejanjeZvezka =
  | { dejanje: "stikalo"; vklop: boolean }
  | { dejanje: "ustvari"; ime: string }
  | { dejanje: "izbrisi"; zvezek: string }
  | { dejanje: "dodajVir"; zvezek: string; vnos: Record<string, string> }
  | { dejanje: "izbrisiVir"; zvezek: string; vir: string }
  | { dejanje: "kontekst"; zvezek: string; vir: string; vKontekstu: boolean }
  | { dejanje: "preoblikuj"; zvezek: string; vir: string; vrsta: VrstaPreoblikovanja };

/** Klic za izbiro vira »prepis klica«: ID in cas (lastnik ID klica sicer ne vidi nikjer). */
export type KlicZaVir = { id: string; kdaj: string; ime: string };

/** Zadnjih 30 zakljucenih klicev s prepisom, najnovejsi prvi. */
export function kliciZaVir(klici: ReadonlyArray<CallSession> | undefined): KlicZaVir[] {
  return (klici ?? [])
    .filter((k) => k.status === "zakljucen" && (k.transcript?.length ?? 0) > 0 && typeof k.callSid === "string")
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1))
    .slice(0, 30)
    .map((k) => ({ id: k.callSid, kdaj: new Date(k.startedAt).toLocaleString(lokalizacija()), ime: k.order?.customerName || "" }));
}

type Props = {
  stanje: StanjeZvezkov | null;
  klici?: KlicZaVir[];
  izbran: string | null;
  odgovor: OdgovorZvezka | null;
  zvok: string | null;
  zaposlen: boolean;
  sporocilo: string;
  onIzberi: (id: string) => void;
  onDejanje: (d: DejanjeZvezka) => void;
  onVprasaj: (vprasanje: string) => void;
  onZvok: () => void;
  onDatoteka: (f: File) => void;
};

function Vir({ z, v, zaposlen, onDejanje }: { z: Zvezek; v: VirZvezka; zaposlen: boolean; onDejanje: Props["onDejanje"] }) {
  return (
    <li className="flex flex-col gap-1 border-t border-[var(--color-rule)] pt-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{v.ime}</span>
        <span className="text-xs text-[var(--color-moss)]">
          {v.znakov.toLocaleString()} {tZ("znakov")}
          {v.delno ? ` · ${tZ("delno")}` : ""}
          {v.izpusceno ? ` · ${tZ("izpusceno")}` : ""}
          {v.nepreverjeno ? ` · ${tZ("nepreverjeno")}` : ""}
        </span>
        <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={v.vKontekstu} disabled={zaposlen} onChange={(e) => onDejanje({ dejanje: "kontekst", zvezek: z.id, vir: v.id, vKontekstu: e.target.checked })} />
          {tZ("vKontekstu")}
        </label>
        <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => onDejanje({ dejanje: "izbrisiVir", zvezek: z.id, vir: v.id })}>
          {tZ("izbrisi")}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {VRSTE_PREOBLIKOVANJA.map((vr) => (
          <button key={vr} type="button" className="lina-gumb-majhen" disabled={zaposlen || !v.vKontekstu} onClick={() => onDejanje({ dejanje: "preoblikuj", zvezek: z.id, vir: v.id, vrsta: vr })}>
            {tZ("naredi")}: {tZ(vr)}
          </button>
        ))}
      </div>
      {VRSTE_PREOBLIKOVANJA.map((vr) => {
        const p = v.preoblikovanja[vr];
        if (!p) return null;
        return (
          <div key={vr} className="text-sm">
            <p className="text-xs font-semibold">{tZ(vr)}</p>
            {"niVVirih" in p ? (
              <p>{tZ("niVVirih")}</p>
            ) : (
              <>
                <Odgovor besedilo={p.besedilo} citati={p.citati} />
                {p.delno ? <p className="text-xs text-[var(--color-signal)]">{tZ("delnoPreoblikovanje")}</p> : null}
              </>
            )}
          </div>
        );
      })}
    </li>
  );
}

function Odgovor({ besedilo, citati }: { besedilo: string; citati: ReadonlyArray<{ ime: string; odsek: number; izsek: string }> }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="whitespace-pre-wrap">{besedilo}</p>
      <ol className="list-decimal pl-5 text-xs text-[var(--color-moss)]" aria-label={tZ("viriOdgovora")}>
        {citati.map((c, i) => (
          <li key={i}>
            <span className="font-semibold">{c.ime}</span>, {tZ("odsek")} {c.odsek}: »{c.izsek}«
          </li>
        ))}
      </ol>
    </div>
  );
}

function DodajVir({ z, klici, zaposlen, onDejanje, onDatoteka }: { z: Zvezek; klici: KlicZaVir[]; zaposlen: boolean; onDejanje: Props["onDejanje"]; onDatoteka: Props["onDatoteka"] }) {
  const [naslov, setNaslov] = useState("");
  const [ime, setIme] = useState("");
  const [besedilo, setBesedilo] = useState("");
  const st = steviloBesed(besedilo);
  const [klic, setKlic] = useState("");
  return (
    <div className="flex flex-col gap-2 text-sm">
      <label className="flex flex-wrap items-center gap-2">
        {tZ("dodajDatoteko")}
        <input type="file" accept=".pdf,.docx,.odt,.xlsx,.csv,.txt,.md" disabled={zaposlen} onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = ""; // ista datoteka znova sprozi izbiro
            if (f) onDatoteka(f);
          }} />
      </label>
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => (e.preventDefault(), onDejanje({ dejanje: "dodajVir", zvezek: z.id, vnos: { vrsta: "splet", naslov } }))}>
        <label className="flex items-center gap-2">
          {tZ("dodajSplet")}
          <input className={POLJE} type="url" value={naslov} onChange={(e) => setNaslov(e.target.value)} />
        </label>
        <button type="submit" className="lina-gumb-majhen" disabled={zaposlen || !naslov.trim()}>{tZ("dodaj")}</button>
      </form>
      <form className="flex flex-col gap-1" onSubmit={(e) => (e.preventDefault(), onDejanje({ dejanje: "dodajVir", zvezek: z.id, vnos: { vrsta: "besedilo", ime, besedilo } }))}>
        <span className="font-semibold">{tZ("dodajZapisek")}</span>
        <label className="flex items-center gap-2">
          {tZ("imeZapiska")}
          <input className={POLJE} value={ime} onChange={(e) => setIme(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          {tZ("besediloZapiska")}
          <textarea className={POLJE} rows={3} value={besedilo} aria-describedby="zvezek-stevec" onChange={(e) => setBesedilo(e.target.value)} />
        </label>
        <p id="zvezek-stevec" className="text-xs text-[var(--color-moss)]">{tZ("stevec").replace("{b}", String(st.besede)).replace("{z}", String(st.znaki))}</p>
        <button type="submit" className="lina-gumb-majhen self-start" disabled={zaposlen || !ime.trim() || !besedilo.trim()}>{tZ("dodaj")}</button>
      </form>
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => (e.preventDefault(), onDejanje({ dejanje: "dodajVir", zvezek: z.id, vnos: { vrsta: "klic", klic } }))}>
        <label className="flex items-center gap-2">
          {tZ("dodajKlic")}
          <select className={POLJE} value={klic} onChange={(e) => setKlic(e.target.value)}>
            <option value="">{klici.length ? tZ("izberiKlic") : tZ("niKlicev")}</option>
            {klici.map((k) => (
              <option key={k.id} value={k.id}>
                {k.kdaj}
                {k.ime ? ` · ${k.ime}` : ""}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="lina-gumb-majhen" disabled={zaposlen || !klic.trim()}>{tZ("dodaj")}</button>
      </form>
    </div>
  );
}

export function ZvezkiPogled(p: Props) {
  const [ime, setIme] = useState("");
  const [iskanje, setIskanje] = useState("");
  const [vprasanje, setVprasanje] = useState("");
  const s = p.stanje;
  const z = s?.zvezki.find((x) => x.id === p.izbran) ?? s?.zvezki[0] ?? null;
  // iskanje velja samo, ko je polje vidno (vec kot 5 zvezkov); sicer bi ostal neviden filter (pregled ecc 19. 12.)
  const st = s?.zvezki.length ?? 0;
  // polje izgine pri <= 5 zvezkih: izprazni iskanje, da filter ne ozivi pri sestem
  useEffect(() => {
    if (st <= 5) setIskanje("");
  }, [st]);
  const vidni = s ? filtrirajZvezke(s.zvezki, s.zvezki.length > 5 ? iskanje : "") : [];
  return (
    <section className="mt-5 grid items-start gap-5 lg:grid-cols-2" aria-label={tZ("naslov")}>
      <div className="lina-kartica flex flex-col gap-3">
        <h3><Ikona ime="zvezki" /> {tZ("naslov")}</h3>
        <p className="text-sm text-[var(--color-moss)]">{tZ("namig")}</p>
        {s ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.vklopljen} disabled={p.zaposlen} onChange={(e) => p.onDejanje({ dejanje: "stikalo", vklop: e.target.checked })} />
            {tZ("stikalo")}
          </label>
        ) : null}
        {p.sporocilo ? <p role="alert" className="text-sm text-[var(--color-signal)]">{p.sporocilo}</p> : null}
        {s && !s.vklopljen ? <p className="text-sm">{tZ("izklopljeno")}</p> : null}
        {s?.vklopljen ? (
          <>
            <form className="flex flex-wrap items-center gap-2 text-sm" onSubmit={(e) => (e.preventDefault(), p.onDejanje({ dejanje: "ustvari", ime }), setIme(""))}>
              <label className="flex items-center gap-2">
                {tZ("novZvezek")}
                <input className={POLJE} value={ime} onChange={(e) => setIme(e.target.value)} />
              </label>
              <button type="submit" className="lina-gumb-majhen" disabled={p.zaposlen || !ime.trim()}>{tZ("ustvari")}</button>
            </form>
            {s.zvezki.length > 5 ? (
              <label className="flex items-center gap-2 text-sm">
                {tZ("isciZvezke")}
                <input className={POLJE} type="search" value={iskanje} onChange={(e) => setIskanje(e.target.value)} />
              </label>
            ) : null}
            {s.zvezki.length && !vidni.length ? <p role="status" className="text-sm">{tZ("niZadetkov")}</p> : null}
            {s.zvezki.length ? (
              <ul className="flex flex-wrap gap-2" aria-label={tZ("naslov")}>
                {vidni.map((x) => (
                  <li key={x.id}>
                    <button type="button" className="lina-gumb-majhen" aria-pressed={x.id === z?.id} disabled={p.zaposlen} onClick={() => p.onIzberi(x.id)}>
                      {x.ime} ({x.viri.length})
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm">{tZ("ni")}</p>
            )}
          </>
        ) : null}
      </div>
      {s?.vklopljen && z ? (
        <div className="lina-kartica flex flex-col gap-3">
          <h3>{z.ime}</h3>
          <form className="flex flex-col gap-2 text-sm" onSubmit={(e) => (e.preventDefault(), p.onVprasaj(vprasanje))}>
            <label className="flex flex-col gap-1">
              {tZ("vprasanje")}
              <input className={POLJE} maxLength={MEJA_VPRASANJA} value={vprasanje} onChange={(e) => setVprasanje(e.target.value)} />
            </label>
            <button type="submit" className="lina-gumb-majhen self-start" disabled={p.zaposlen || !vprasanje.trim()}>{tZ("vprasaj")}</button>
          </form>
          <div aria-live="polite" className="text-sm">
            {p.zaposlen ? <p>{tZ("delam")}</p> : null}
            {p.odgovor && !jeNapaka(p.odgovor) ? (p.odgovor.niVVirih ? <p>{tZ("niVVirih")}</p> : <Odgovor besedilo={p.odgovor.besedilo} citati={p.odgovor.citati} />) : null}
          </div>
          <div className="flex flex-col gap-1 text-sm">
            <button type="button" className="lina-gumb-majhen self-start" disabled={p.zaposlen} onClick={p.onZvok}>{tZ("zvok")}</button>
            <p className="text-xs text-[var(--color-moss)]">{tZ("zvokNamig")}</p>
            {p.zvok ? <audio controls src={p.zvok} aria-label={tZ("zvok")} /> : null}
          </div>
          <h4 className="text-sm font-semibold">{tZ("viri")}</h4>
          {z.viri.length ? (
            <ul className="flex flex-col gap-2">
              {z.viri.map((v) => <Vir key={v.id} z={z} v={v} zaposlen={p.zaposlen} onDejanje={p.onDejanje} />)}
            </ul>
          ) : (
            <p className="text-sm">{tZ("brezVirov")}</p>
          )}
          <DodajVir key={z.id} z={z} klici={p.klici ?? []} zaposlen={p.zaposlen} onDejanje={p.onDejanje} onDatoteka={p.onDatoteka} />
          <button
            type="button"
            className="lina-gumb-majhen self-start"
            disabled={p.zaposlen}
            onClick={() => (typeof window === "undefined" || window.confirm(tZ("potrdiIzbris"))) && p.onDejanje({ dejanje: "izbrisi", zvezek: z.id })}
          >
            {tZ("izbrisiZvezek")}
          </button>
        </div>
      ) : null}
    </section>
  );
}

function base64(f: File): Promise<string> {
  return new Promise((ok, ne) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => ne(r.error);
    r.readAsDataURL(f);
  });
}

export function ZvezkiPanel({ klici }: { klici?: ReadonlyArray<CallSession> }) {
  const [stanje, setStanje] = useState<StanjeZvezkov | null>(null);
  const [izbran, setIzbran] = useState<string | null>(null);
  const [odgovor, setOdgovor] = useState<OdgovorZvezka | null>(null);
  const [zvok, setZvok] = useState<string | null>(null);
  const [zaposlen, setZaposlen] = useState(false);
  const [sporocilo, setSporocilo] = useState("");
  const delo = useCallback(async (f: () => Promise<unknown>) => {
    setZaposlen(true);
    setSporocilo("");
    try {
      const r = await f();
      if (jeNapaka(r)) setSporocilo(besediloNapake(r));
      else if (r && typeof r === "object" && "zvezki" in r) setStanje(r as StanjeZvezkov);
      return r;
    } catch {
      setSporocilo(tZ("napaka"));
      return null;
    } finally {
      setZaposlen(false);
    }
  }, []);
  useEffect(() => {
    void delo(() => zvezkiFn());
  }, [delo]);
  const z = stanje?.zvezki.find((x) => x.id === izbran) ?? stanje?.zvezki[0] ?? null;
  return (
    <ZvezkiPogled
      stanje={stanje}
      klici={kliciZaVir(klici)}
      izbran={z?.id ?? null}
      odgovor={odgovor}
      zvok={zvok}
      zaposlen={zaposlen}
      sporocilo={sporocilo}
      onIzberi={(id) => (setIzbran(id), setOdgovor(null), setZvok(null))}
      onDejanje={(d) => {
        // odgovor iz izbrisanega ali izkljucenega vira ne ostane na zaslonu
        if (d.dejanje === "izbrisiVir" || d.dejanje === "kontekst" || d.dejanje === "izbrisi" || d.dejanje === "stikalo") {
          setOdgovor(null);
          setZvok(null);
        }
        void delo(() => zvezkiDejanjeFn({ data: d }));
      }}
      onVprasaj={(q) =>
        void delo(async () => {
          setOdgovor(null);
          const r = await vprasajZvezekFn({ data: { zvezek: z?.id, vprasanje: q } });
          if (!jeNapaka(r)) setOdgovor(r);
          return r;
        })
      }
      onZvok={() =>
        void delo(async () => {
          setZvok(null);
          const r = await zvokZvezkaFn({ data: { zvezek: z?.id } });
          if (!jeNapaka(r)) setZvok(`data:${r.mime};base64,${r.wavBase64}`);
          return r;
        })
      }
      onDatoteka={(f) => {
        if (f.size > NAJVEC_BAJTOV_DATOTEKE) return setSporocilo(besedaDatotek("velik"));
        if (z) void delo(async () => zvezkiDejanjeFn({ data: { dejanje: "dodajVir", zvezek: z.id, vnos: { vrsta: "datoteka", ime: f.name, podatki: await base64(f) } } }));
      }}
    />
  );
}
