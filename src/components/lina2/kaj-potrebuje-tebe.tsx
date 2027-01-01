import { intervalVidno } from "@/components/vidno-interval.ts";
/**
 * NALOGA-90 (zamisel iz FounderOS, MIT; koda napisana na novo): kartica »Kaj potrebuje vas« na Domovu, stikalo zanjo in pregled
 * »Stanje povezav« v Nastavitve → Dodatki. Kartica samo steje in odpre zaslon, kjer lastnik odloci (brez podvojenih gumbov
 * za potrditev). Barve samo iz obstojecih razredov (lina2-pika-*). Komentarji so brez sumnikov.
 */
import { useEffect, useState } from "react";
import { NAMIG, Podrazdelek } from "@/components/ui-lina.tsx";
import { tF, type BesedaF } from "@/lib/lina/besedila-founderos.ts";
import type { StanjeGlasaSTelefona } from "@/lib/lina/glas-s-telefona.server.ts";
import { IME_PONUDNIKA, type BrainProvider } from "@/lib/lina/types.ts";
import { NAPIS_OKOLJA, t2 } from "./besedila.ts";
import { glasSTelefonaFn, googleNeUporabljamFn, kajPotrebujeTebeFn, nastaviGlasSTelefonaFn, nastaviGoogleNeUporabljamFn, nastaviKajPotrebujeFn, nastaviOkoljeKajPotrebujeFn, stanjeKajPotrebujeFn, stanjePovezavFn } from "@/lib/lina/functions.ts";
import {
  SIDRO_VIRA, STRAN_VIRA, jeNapakaVira, jePrijavaObvezna, skupajPotreb, vrsticePotreb, zKlici,
  type IdPovezave, type IzidVira, type KajPotrebujeTebe, type Povezava, type StanjePovezave, type VirPotrebe,
} from "@/lib/lina/kaj-potrebuje-tebe.ts";

const OSVEZI_MS = 60_000;

const NAPIS_VIRA: Record<Exclude<VirPotrebe, "okolje">, BesedaF> = {
  tajnica: "tajnica", vprasanja: "vprasanja", avtonomija: "avtonomija", n8n: "n8n", posta: "posta", poraba: "porabaOpozorilo", preklop: "preklop", povezave: "povezave", klici: "klici",
};

/**
 * Odpre zaslon vira in nato nastavi sidro podokna. Vrstni red je pomemben: pojdi() v okvirju nastavi #stran, zato sidro
 * pride PO njem (slepi pregled 90, krog 2); lina-desk.tsx in podokna.tsx ga prebereta ob prikazu ali ob hashchange.
 */
export function odpriVir(vir: VirPotrebe, onOdpri: (stran: string) => void): void {
  onOdpri(STRAN_VIRA[vir]);
  const sidro = SIDRO_VIRA[vir];
  if (sidro && typeof window !== "undefined") window.location.hash = sidro;
}

export function napisVrstice(v: IzidVira): string {
  if (v.vir === "poraba" && !jeNapakaVira(v) && v.stopnja === "dosezena") return tF("porabaDosezena");
  // NALOGA-105: prek = id ponudnika s streznika; ime samo iz zaprte tabele (neznan id ne pride v besedilo)
  if (v.vir === "tajnica" && !jeNapakaVira(v) && v.pot === "nadomestek") {
    const ime = Object.hasOwn(IME_PONUDNIKA, v.prek ?? "") ? IME_PONUDNIKA[v.prek as BrainProvider] : "";
    return tF("tajnicaNadomestek").replace("{prek}", () => ime).trim();
  }
  // slepi pregled 105 (2): napaka branja ostane »Ne morem prebrati: Zdravje tajnice«, ne trditev »brez delujoce poti«
  if (v.vir === "tajnica" && !jeNapakaVira(v) && v.pot === "brez") return tF("tajnicaBrez");
  if (v.vir === "okolje") return t2("okoNaslov");
  return tF(NAPIS_VIRA[v.vir]);
}

/** Kartica na Domovu; ob izklopljenem stikalu ali neuspelem branju celote je ni (iskreno ali nic). */
export function KajPotrebujeTebeKartica({ nepregledaniKlici, onOdpri, kdaj, strani, skrijPrazno }: {
  nepregledaniKlici: number;
  skrijPrazno?: boolean;
  /** Strani v meniju tega nacina; vrstica, katere strani ni (npr. Znanje v osebnem nacinu), ni gumb. */
  strani?: string[];
  onOdpri: (stran: string) => void;
  /** Oblika casa iz Domova (ljubljanski cas). */
  kdaj?: (iso: string) => string;
}) {
  const [stanje, setStanje] = useState<KajPotrebujeTebe | "napaka" | null>(null);
  useEffect(() => {
    let ziv = true;
    let zadnji = 0;
    const osvezi = () => {
      // samo najnovejsi odgovor velja (pocasen star odgovor ne prepise novejsega)
      const st = ++zadnji;
      void kajPotrebujeTebeFn()
        .then((s) => (ziv && st === zadnji ? setStanje(s) : undefined))
        .catch((e) => (ziv && st === zadnji ? setStanje(jePrijavaObvezna(e) ? null : "napaka") : undefined));
    };
    osvezi();
    const ustavi = intervalVidno(osvezi, OSVEZI_MS); // skrit zavihek ne poizveduje (Grok D I1)
    return () => {
      ziv = false;
      ustavi();
    };
  }, []);
  return <KajPotrebujeTebePogled stanje={stanje} nepregledaniKlici={nepregledaniKlici} onOdpri={onOdpri} kdaj={kdaj} strani={strani} skrijPrazno={skrijPrazno} />;
}

/** Izris brez nalaganja (preizkus: naloga-90-founderos-ui.spec.ts). */
export function KajPotrebujeTebePogled({ stanje, nepregledaniKlici, onOdpri, kdaj, strani, skrijPrazno }: {
  strani?: string[];
  /** Z1 (Domov): kartica se pokaze samo, ko kaj caka */
  skrijPrazno?: boolean;
  stanje: KajPotrebujeTebe | "napaka" | null;
  nepregledaniKlici: number;
  onOdpri: (stran: string) => void;
  kdaj?: (iso: string) => string;
}) {
  if (stanje === "napaka") {
    // celote ni bilo mogoce prebrati: kartica pove, da ne vidi, kaj caka (ne izgine tiho)
    return (
      <section className="lina-kartica" aria-labelledby="lina-kaj-potrebuje-naslov" data-kaj-potrebuje="">
        <h3 id="lina-kaj-potrebuje-naslov">{tF("naslov")}</h3>
        <p className="mt-2 text-sm" role="alert">{tF("napakaCelote")}</p>
      </section>
    );
  }
  if (!stanje?.vklop) return null;
  const viri = zKlici(stanje.viri, nepregledaniKlici);
  const vrstice = vrsticePotreb(viri);
  const skupaj = skupajPotreb(viri);
  if (skrijPrazno && vrstice.length === 0) return null;
  return (
    <section className="lina-kartica" aria-labelledby="lina-kaj-potrebuje-naslov" data-kaj-potrebuje="">
      <h3 id="lina-kaj-potrebuje-naslov">
        {tF("naslov")}
        {skupaj > 0 ? <span className="lina-znacka">{skupaj}</span> : null}
      </h3>
      {vrstice.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--color-moss)]">{tF("prazno")}</p>
      ) : (
        <ul className="mt-3 grid gap-2">
          {vrstice.map((v) => {
            const vsebina = (
              <>
                <span className={`lina2-pika ${jeNapakaVira(v) || (v.vir === "tajnica" && v.pot === "brez") ? "lina2-pika-slaba" : "lina2-pika-neznano"}`} aria-hidden="true" />
                <span className="flex-1">
                  {jeNapakaVira(v) ? `${tF("napaka")}: ${napisVrstice(v)}` : napisVrstice(v)}
                  {!jeNapakaVira(v) && v.vir === "posta" && v.najstarejse && kdaj ? (
                    <span className="block text-xs text-[var(--color-moss)]">{tF("postaStarost").replace("{kdaj}", () => kdaj(v.najstarejse ?? ""))}</span>
                  ) : null}
                  {!jeNapakaVira(v) && v.vir === "okolje"
                    ? (v.manjka ?? []).filter((id) => Object.hasOwn(NAPIS_OKOLJA, id)).map((id) => (
                        <span key={id} className="mt-1 block text-xs text-[var(--color-moss)]" data-okolje={id}>{t2(NAPIS_OKOLJA[id])}</span>
                      ))
                    : null}
                </span>
                {jeNapakaVira(v) || v.vir === "poraba" || v.vir === "tajnica" ? null : <span className="font-semibold tabular-nums">{v.stevilo}</span>}
              </>
            );
            const razred = "flex min-h-11 w-full items-center gap-3 rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-2 text-left text-sm text-[var(--color-ink)]";
            // stran ni v meniju tega nacina (npr. Znanje v osebnem): stevilo ostane vidno, gumba brez ucinka ni (slepi pregled 90, krog 2)
            const dosegljiva = !strani || strani.includes(STRAN_VIRA[v.vir]);
            return (
              <li key={v.vir}>
                {dosegljiva ? (
                  <button type="button" className={razred} onClick={() => odpriVir(v.vir, onOdpri)}>
                    {vsebina}
                    <span className="sr-only">{tF("odpri")}</span>
                  </button>
                ) : (
                  <div className={razred}>{vsebina}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Stikalo kartice (privzeto vklopljeno), v Nastavitve → Dodatki. */
export function KajPotrebujeStikalo({ busy, onError }: { busy: boolean; onError: (message: string) => void }) {
  const [vklop, setVklop] = useState<boolean | null>(null);
  const [okolje, setOkolje] = useState(true);
  const [poteka, setPoteka] = useState(false);
  useEffect(() => {
    void stanjeKajPotrebujeFn()
      .then((s) => {
        setVklop(s.vklop);
        setOkolje(s.okolje);
      })
      .catch((e) => onError(e instanceof Error ? e.message : String(e)));
  }, []);
  if (vklop === null) return null;
  return (
    <div className="mt-3">
      <label className="flex min-h-11 items-center gap-3 text-sm" htmlFor="stikalo-kaj-potrebuje">
        <input
          id="stikalo-kaj-potrebuje"
          type="checkbox"
          role="switch"
          aria-checked={vklop}
          disabled={busy || poteka}
          checked={vklop}
          onChange={(e) => {
            const v = e.target.checked;
            setPoteka(true);
            void nastaviKajPotrebujeFn({ data: { vklop: v } })
              .then((r) => setVklop(r.vklop))
              .catch((err) => onError(err instanceof Error ? err.message : String(err)))
              .finally(() => setPoteka(false));
          }}
        />
        {tF("stikalo")}
      </label>
      <p className={NAMIG}>{tF("stikaloOpis")}</p>
      <label className="flex min-h-11 items-center gap-3 text-sm" htmlFor="stikalo-kaj-potrebuje-okolje">
        <input
          id="stikalo-kaj-potrebuje-okolje"
          type="checkbox"
          role="switch"
          aria-checked={okolje}
          disabled={busy || poteka || !vklop}
          checked={okolje}
          onChange={(e) => {
            const v = e.target.checked;
            setPoteka(true);
            void nastaviOkoljeKajPotrebujeFn({ data: { okolje: v } })
              .then((r) => setOkolje(r.okolje))
              .catch((err) => onError(err instanceof Error ? err.message : String(err)))
              .finally(() => setPoteka(false));
          }}
        />
        {t2("okoStikalo")}
      </label>
      <p className={NAMIG}>{t2("okoStikaloOpis")}</p>
    </div>
  );
}

const IME_POVEZAVE: Record<IdPovezave, BesedaF> = {
  google: "google", sip: "sip", twilio: "twilio", n8n: "n8n_ime", brave: "brave", tinyfish: "tinyfish", github: "github", soniox: "soniox",
};
const NAPIS_STANJA: Record<StanjePovezave, BesedaF> = {
  deluje: "deluje", nastavljeno: "nastavljeno", ni_nastavljeno: "ni_nastavljeno", ni_v_uporabi: "ni_v_uporabi", napaka: "napakaPovezave",
};
export function razredPike(s: StanjePovezave): string {
  return s === "deluje" ? "lina2-pika-ok" : s === "napaka" ? "lina2-pika-slaba" : "lina2-pika-neznano";
}

/** Pregled vseh povezav: zelena samo z zivim dokazom. */
export function StanjePovezavPregled() {
  const [povezave, setPovezave] = useState<Povezava[] | null>(null);
  const [napaka, setNapaka] = useState(false);
  useEffect(() => {
    void stanjePovezavFn()
      .then((r) => setPovezave(r.povezave))
      .catch(() => setNapaka(true));
  }, []);
  const [neGoogle, setNeGoogle] = useState(false);
  useEffect(() => {
    void googleNeUporabljamFn().then((r) => setNeGoogle(r.ne)).catch(() => {});
  }, []);
  const [glas, setGlas] = useState<StanjeGlasaSTelefona | null>(null);
  useEffect(() => {
    void glasSTelefonaFn().then(setGlas).catch(() => {});
  }, []);
  const preklopiGlas = (da: boolean) => {
    void nastaviGlasSTelefonaFn({ data: { da } }).then(setGlas).catch(() => setNapaka(true));
  };
  const preklopi = (ne: boolean) => {
    void nastaviGoogleNeUporabljamFn({ data: { ne } })
      .then((r) => {
        setNeGoogle(r.ne);
        void glasSTelefonaFn().then(setGlas).catch(() => {});
        return stanjePovezavFn();
      })
      .then((r) => setPovezave(r.povezave))
      .catch(() => setNapaka(true));
  };
  return (
    <>
      <StanjePovezavSeznam povezave={povezave} napaka={napaka} />
      <label className="flex min-h-9 items-center gap-2 text-sm">
        <input type="checkbox" checked={neGoogle} onChange={(e) => preklopi(e.target.checked)} />
        {tF("googleNeUporabljam")}
      </label>
      <p className={NAMIG}>{tF("googleNeUporabljamOpis")}</p>
      <label className="flex min-h-9 items-center gap-2 text-sm">
        <input type="checkbox" checked={glas?.da === true} disabled={!glas} onChange={(e) => preklopiGlas(e.target.checked)} />
        {tF("glasSTelefona")}
      </label>
      <p className={NAMIG}>{tF("glasSTelefonaOpis")}</p>
      {glas && glas.stanje !== "izklopljeno" ? <p className="text-sm" role="status">{tF(`glasSTelefona_${glas.stanje}`)}</p> : null}
    </>
  );
}

export function StanjePovezavSeznam({ povezave, napaka }: { povezave: Povezava[] | null; napaka: boolean }) {
  return (
    <Podrazdelek id="stanje-povezav" naslov={tF("povezaveNaslov")} opis={tF("povezaveOpis")}>
      {napaka ? <p className="text-sm" role="alert">{tF("napakaPovezav")}</p> : null}
      {povezave ? (
        <ul className="grid gap-2">
          {povezave.map((p) => (
            <li key={p.id} className="flex min-h-9 items-center gap-3 text-sm" data-povezava={p.id} data-stanje={p.stanje}>
              <span className={`lina2-pika ${razredPike(p.stanje)}`} aria-hidden="true" />
              <span className="flex-1">{tF(IME_POVEZAVE[p.id])}</span>
              <span className="text-[var(--color-moss)]">{tF(NAPIS_STANJA[p.stanje])}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </Podrazdelek>
  );
}
