import { intervalVidno } from "@/components/vidno-interval.ts";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { sporociloStreznika, t } from "@/lib/lina/besedila.ts";
import { stanjePoZagonu } from "./posodobitev-po-zagonu.ts";
import { imenikIzbrisiFn, imenikSeznamFn, imenikShraniFn, obvestiloPosodobitveFn, posodobiLinoFn, stanjePosodobitveFn } from "@/lib/lina/functions.ts";
import { t2 } from "./besedila.ts";
import { kliciZaPrikaz, normalizirajTelefon, steviloNovih, type StikImenik } from "@/lib/lina/imenik.ts";
import { lokalniCas, uraBesedilo } from "@/lib/lina/koledar.ts";
import { datumDanes, vLjubljani } from "@/lib/lina/ui-videz.ts";
import { delPozdrava, type DelPozdrava } from "@/lib/lina/motivacija.ts";
import type { BrainPublic, CallSession } from "@/lib/lina/types.ts";
import type { OznakaLinije } from "@/lib/lina/oznaka-linije.ts";
import { AsistentPanel, DanesKartica } from "@/components/lina2/pogovor.tsx";
import { MotivacijaBesedilo } from "./mediji.tsx";
import { PredlogDomov } from "./predlog-domov.tsx";
import { menijStrani } from "./okvir-meni.ts";
import {
  KLJUC_IZBIRE, NAJVEC_PLOSCIC, STRAN_PLOSCICE, izbirnePloscice, jeOknoVidno, preklopiOkno, preklopiPloscico, privzetaIzbira,
  NAJVEC_ZADNJIH_KLICEV, razberiIzbiro, serializirajIzbiro, vidnePloscice, zadnjiKliciDomov, type IdOkna, type IdPloscice, type IzbiraDomov,
} from "./domov-izbira.ts";
import { usePreverjeniKlici } from "@/lib/lina/preverjeni-klici.ts";
import { GooglePrijavaObvestilo } from "@/components/google-prijava.tsx";
import { KajPotrebujeTebeKartica } from "./kaj-potrebuje-tebe.tsx";

const OGLED = "lina-klici-ogled";

export const IKONE: Record<string, ReactNode> = {
  domov: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  pogovor: <path d="M4 5h16v11H9l-5 4z" />,
  koledar: <path d="M5 5h14v15H5zM5 10h14M9 3v4M15 3v4" />,
  imenik: <path d="M6 3h12v18H6zM9 9a3 3 0 1 0 6 0 3 3 0 0 0-6 0M9 17c0-2 6-2 6 0" />,
  novice: <path d="M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM18 8h2v10a2 2 0 0 1-2 2M8 8h7M8 12h7M8 16h4" />,
  klic: <path d="M5 4l4 1 1 4-2 1.5a11 11 0 0 0 5.5 5.5L15 14l4 1 1 4c-8 3-17-6-15-15z" />,
  znanje: <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11" />,
  narocila: <path d="M8 4h8l3 3v13H5V4zM9 11h6M9 15h6" />,
  dnevnik: <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />,
  zapiski: <path d="M6 3h9l3 3v15H6zM9 10h6M9 14h6" />,
  telefon: <path d="M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2" />,
  linija: <path d="M4 12h3l2-6 4 12 2-6h5" />,
  nastavitve: <path d="M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM4 12l2-.6.6-1.6-1-1.8 1.8-1.8 1.8 1 1.6-.6L12 4l.2 2.6 1.6.6 1.8-1 1.8 1.8-1 1.8.6 1.6L20 12l-2.6.2-.6 1.6 1 1.8-1.8 1.8-1.8-1-1.6.6L12 20l-.2-2.6-1.6-.6-1.8 1-1.8-1.8 1-1.8-.6-1.6z" />,
  mediji: <path d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01" />,
  racunalnik: <path d="M3 5h18v11H3zM8 20h8M12 16v4" />,
  poraba: <path d="M4 17a8 8 0 1 1 16 0M12 17l4-5M4 20h16" />,
  zvezki: <path d="M6 3h11a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6zM9 3v18M12 8h4M12 12h4" />,
  grafi: <path d="M4 20h16M7 16V9M7 9h0M11 16V5M15 16v-6M19 16V8M6 9h2M10 5h2M14 10h2M18 8h2" />,
  kontrola: <path d="M4 4h11v11H4zM7 8h5M7 11h3M14 14l6 6M3 20h6" />,
  mik: <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4" />,
  vec: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />,
  opravilo: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.5l2.7 2.7L16 9.5" />,
  sporocila: <path d="M4 6h16v12H4zM4 7l8 6 8-6" />,
  odjava: <path d="M12 3v8M6.3 6.8a8 8 0 1 0 11.4 0" />,
};

export function Ikona({ ime }: { ime: string }) {
  // privzeta velikost: kjer je slog ne doloci, bi se ikona raztegnila cez celo kartico (pogled Rutine, 17. 12. 2026); CSS jo povozi
  return (
    <svg viewBox="0 0 24 24" width="1.25em" height="1.25em" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {IKONE[ime] ?? IKONE.domov}
    </svg>
  );
}

/** Pozdrav po ljubljanski uri; isti vir ure kot misel dneva (motivacija.ts delPozdrava, URA_VECERA). */
const POZDRAV: Record<DelPozdrava, "d2LahkoNoc" | "d2DoberJutro" | "d2DoberDan" | "d2DoberVecer"> = {
  noc: "d2LahkoNoc", jutro: "d2DoberJutro", dan: "d2DoberDan", vecer: "d2DoberVecer",
};
function pozdrav(zdaj: Date): string {
  return t(POZDRAV[delPozdrava(zdaj)]);
}

function kdajBesedilo(iso: string, zdaj: Date): string {
  const t0 = new Date(iso);
  if (Number.isNaN(t0.getTime())) return "";
  // trenutek klica in »zdaj« v ljubljanskem stenskem casu, ne v pasu sistema
  const d = vLjubljani(t0);
  const cas = uraBesedilo(lokalniCas(d));
  const isti = d.toDateString() === vLjubljani(zdaj).toDateString();
  return isti ? `${t("d2Danes")}, ${cas}` : `${datumDanes(d)}, ${cas}`;
}

function oblikujTelefon(tel: string): string {
  return tel.replace(/^(\+386)(\d{2})(\d{3})(\d{3})$/, "$1 $2 $3 $4");
}

function stKlicevBesedilo(n: number): string {
  const m100 = n % 100;
  const m10 = n % 10;
  const kljuc = n === 1 ? "d2Klic1" : m100 === 2 ? "d2Klic2" : m100 === 3 || m100 === 4 ? "d2Klic34" : m10 === 1 && m100 !== 11 ? "d2Klic1" : "d2KlicN";
  return `${n} ${t(kljuc)}`;
}

function useImenik() {
  const [imenik, setImenik] = useState<StikImenik[]>([]);
  const osvezi = useCallback(() => {
    void imenikSeznamFn().then(setImenik).catch(() => setImenik([]));
  }, []);
  useEffect(osvezi, [osvezi]);
  return { imenik, setImenik, osvezi };
}

type Odpri = (zavihek: string) => void;

/** Opis ploscic hitrih dejanj (ikona, besedilo); katere se prikazejo, izbere uporabnik (domov-izbira.ts, nacelo priljubljenih). */
type BesediloPloscice = "d2PlVprasanje" | "d2PlKoledar" | "d2PlOpravilo" | "d2PlSporocila" | "d2PlKlici" | "d2PlNastavitve"
  | "d2PlImenik" | "d2PlZapiski" | "d2PlDnevnik" | "d2PlTelefon" | "d2PlLinija" | "d2PlZnanje";
const OPIS_PLOSCIC: Record<IdPloscice, { ikona: string; besedilo: BesediloPloscice }> = {
  vprasanje: { ikona: "pogovor", besedilo: "d2PlVprasanje" },
  koledar: { ikona: "koledar", besedilo: "d2PlKoledar" },
  opravilo: { ikona: "opravilo", besedilo: "d2PlOpravilo" },
  sporocila: { ikona: "sporocila", besedilo: "d2PlSporocila" },
  klici: { ikona: "klic", besedilo: "d2PlKlici" },
  nastavitve: { ikona: "nastavitve", besedilo: "d2PlNastavitve" },
  imenik: { ikona: "imenik", besedilo: "d2PlImenik" },
  zapiski: { ikona: "zapiski", besedilo: "d2PlZapiski" },
  dnevnik: { ikona: "dnevnik", besedilo: "d2PlDnevnik" },
  telefon: { ikona: "telefon", besedilo: "d2PlTelefon" },
  linija: { ikona: "linija", besedilo: "d2PlLinija" },
  znanje: { ikona: "znanje", besedilo: "d2PlZnanje" },
};
const OPIS_OKEN: Record<IdOkna, "d2OknoDanes" | "d2OknoMajhni"> = { danes: "d2OknoDanes", majhni: "d2OknoMajhni" };

/** Izbira oken na Domovu: privzeto kot po skici, shranjena izbira (lokalna shramba) se prebere po nalozitvi strani. */
function useIzbiraDomov() {
  const [izbira, nastavi] = useState<IzbiraDomov>(privzetaIzbira);
  useEffect(() => {
    try {
      nastavi(razberiIzbiro(localStorage.getItem(KLJUC_IZBIRE)));
    } catch {
      /* shramba ni na voljo */
    }
  }, []);
  const shrani = useCallback((n: IzbiraDomov) => {
    nastavi(n);
    try {
      localStorage.setItem(KLJUC_IZBIRE, serializirajIzbiro(n));
    } catch {
      /* shramba ni na voljo */
    }
  }, []);
  return [izbira, shrani] as const;
}

/**
 * Z1 (posvet zasnove 19. 12. 2026): urejanje ploscic in oken Domova je v Nastavitvah (Domov ima en glavni ukrep). Isti zapis v lokalni
 * shrambi kot prej; Domov ga prebere ob odprtju.
 */
export function DomovIzbiraNastavitve({ strani }: { strani?: string[] }) {
  const [izbira, shraniIzbiro] = useIzbiraDomov();
  return (
    <section className="lina-domov-izbira" aria-labelledby="lina-domov-izbira-naslov">
      <h3 id="lina-domov-izbira-naslov">{t("d2PrilagodiNaslov")}</h3>
      <p className="lina-domov-izbira-podnaslov">{t("d2PrilagodiPloscice")}</p>
      <ul className="lina-cipi">
        {izbirnePloscice(strani).map((id) => {
          const vkljucena = izbira.ploscice.includes(id);
          const poln = !vkljucena && izbira.ploscice.length >= NAJVEC_PLOSCIC;
          return (
            <li key={id}>
              <button type="button" className="lina-cip" aria-pressed={vkljucena} disabled={poln} title={poln ? t("d2PrilagodiMeja") : t(OPIS_PLOSCIC[id].besedilo)}
                onClick={() => shraniIzbiro(preklopiPloscico(izbira, id))}>
                <Ikona ime={OPIS_PLOSCIC[id].ikona} />
                <span>{t(OPIS_PLOSCIC[id].besedilo)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {izbira.ploscice.length >= NAJVEC_PLOSCIC ? <p className="lina-domov-izbira-opomba">{t("d2PrilagodiMeja")}</p> : null}
      <p className="lina-domov-izbira-podnaslov">{t("d2PrilagodiOkna")}</p>
      <ul className="lina-cipi lina-cipi-okna">
        {(["danes", "majhni"] as IdOkna[]).map((id) => (
          <li key={id}>
            <button type="button" className="lina-cip lina-cip-okno" aria-pressed={jeOknoVidno(izbira, id)}
              onClick={() => shraniIzbiro(preklopiOkno(izbira, id))}>
              <span>{t(OPIS_OKEN[id])}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="lina-domov-izbira-gumbi">
        <button type="button" className="lina-gumb-majhen" onClick={() => shraniIzbiro(privzetaIzbira())}>{t("d2Ponastavi")}</button>
      </div>
    </section>
  );
}

/** Zacetna stran (Z1): pozdrav v eni vrstici, ukazna vrstica je sidro (okvir.tsx), »Kaj potrebuje tebe« samo, ko kaj caka, zadnji klici. */
/** Posvet Grok in agy 19. 12. 2026: tri prednosti Line v eni vrstici stanja (tajnica, svetovalci, Linin zaslon); vsaka vodi na svojo stran. */
function PrednostiDomov({ linija, brain, novih, onOdpri }: { linija: OznakaLinije; brain: BrainPublic; novih: number; onOdpri: Odpri }) {
  const pika = linija.ton === "ok" ? "lina2-pika-ok" : linija.ton === "zaprta" ? "lina2-pika-slaba" : "lina2-pika-neznano";
  const vodi = brain.vodi || (brain.nastavljen ? brain.provider : "");
  return (
    <nav className="lina-prednosti" aria-label={t2("prednostiSkupina")}>
      <button type="button" className="lina-prednost" onClick={() => onOdpri("klic")}>
        <span className={`lina2-pika ${pika}`} aria-hidden="true" />
        <span className="lina-prednost-ime">{t2("prednostTajnica")}</span>
        <span>{t(linija.kljuc)}{novih > 0 ? ` · ${t2("prednostNovih").replace("{n}", String(novih))}` : ""}</span>
      </button>
      <button type="button" className="lina-prednost" onClick={() => onOdpri("nastavitve")}>
        <span className="lina-prednost-ime">{t2("prednostSvetovalci")}</span>
        <span>{vodi || t2("prednostIzberiSvetovalce")}</span>
      </button>
      <button type="button" className="lina-prednost" onClick={() => onOdpri("racunalnik")}>
        <span className="lina-prednost-ime">{t2("prednostZaslon")}</span>
        <span>{t2("prednostPokaziZaslon")}</span>
      </button>
    </nav>
  );
}

export function DomovPanel({ calls, podjetje, linija, onOdpri, brain, ukaz, glas, onPrevzeto, strani, posodobitev: posodobitevProp, dodatekStanja }: {
  calls: CallSession[];
  podjetje: string;
  /** Naloga 16: skupna oznaka linije (racunalnik in telefon), oznaka-linije.ts. */
  linija: OznakaLinije;
  onOdpri: Odpri;
  brain: BrainPublic;
  ukaz?: { id: number; besedilo: string } | null;
  glas?: number;
  onPrevzeto?: () => void;
  /** Id-ji strani, ki so v meniju tega nacina (npr. brez Znanja v osebnem nacinu); ploscice brez strani se ne ponudijo. */
  strani?: string[];
  posodobitev?: { razlicica: string | null; opombe: string } | null;
  /** Z6: dodatek vrstice stanja nad vnosnim poljem (npr. nadzor zanke upravljanja racunalnika), ko kaj tece. */
  dodatekStanja?: ReactNode;
}) {
  const { imenik } = useImenik();
  const [izbira, shraniIzbiro] = useIzbiraDomov();
  const [zdaj, setZdaj] = useState<Date | null>(null);
  const [ogled, setOgled] = useState<string | null>(null);
  const [lokalnaPosodobitev, setLokalnaPosodobitev] = useState<{ razlicica: string; opombe: string } | null>(null);
  const [stanjeZagona, setStanjeZagona] = useState<"" | "delam" | "zacela" | "napaka" | "namescena">("");
  const [zacetekZagona, setZacetekZagona] = useState(0);
  const [ciljZagona, setCiljZagona] = useState<string | null>(null);

  useEffect(() => {
    let ziv = true;
    const osveziPosodobitev = () => {
      void obvestiloPosodobitveFn()
        .then((o) => {
          if (!ziv) return;
          if (o.razlicica) {
            setLokalnaPosodobitev({ razlicica: o.razlicica, opombe: o.opombe });
            return;
          }
          void stanjePosodobitveFn()
            .then((s) => {
              if (!ziv) return;
              if (s.naVoljo && s.novejsa && s.razpolozljiva) {
                setLokalnaPosodobitev({ razlicica: s.razpolozljiva, opombe: "" });
              }
            })
            .catch(() => undefined);
        })
        .catch(() => {
          void stanjePosodobitveFn()
            .then((s) => {
              if (!ziv) return;
              if (s.naVoljo && s.novejsa && s.razpolozljiva) {
                setLokalnaPosodobitev({ razlicica: s.razpolozljiva, opombe: "" });
              }
            })
            .catch(() => undefined);
        });
    };
    osveziPosodobitev();
    const ustavi = intervalVidno(osveziPosodobitev, 60_000); // skrit zavihek ne poizveduje (Grok D I1)
    return () => {
      ziv = false;
      ustavi();
    };
  }, []);

  const aktivnaPosodobitev = (posodobitevProp?.razlicica ? posodobitevProp : null) ?? lokalnaPosodobitev;
  const novaRazlicica = aktivnaPosodobitev?.razlicica ?? null;

  const zazeniPosodobitev = () => {
    if (stanjeZagona === "delam" || stanjeZagona === "zacela" || stanjeZagona === "namescena") return;
    setZacetekZagona(Date.now());
    setCiljZagona(novaRazlicica);
    setStanjeZagona("delam");
    posodobiLinoFn()
      .then((izid) => {
        setStanjeZagona(izid.ok ? "zacela" : "napaka");
      })
      .catch(() => {
        setStanjeZagona("napaka");
      });
  };

  // Po zagonu oblacek ne sme ostati pri »zagnana«: streznik (dpkg-query) pove, ali je nova razlicica ze namescena.
  useEffect(() => {
    if (stanjeZagona !== "zacela" || !ciljZagona) return;
    let ziv = true;
    const preveri = () => {
      void stanjePosodobitveFn()
        .then((s) => {
          if (!ziv) return;
          const n = stanjePoZagonu(s, ciljZagona, zacetekZagona);
          if (n !== "zacela") setStanjeZagona(n);
        })
        .catch(() => undefined);
    };
    const ustavi = intervalVidno(preveri, 5_000);
    return () => {
      ziv = false;
      ustavi();
    };
  }, [stanjeZagona, ciljZagona, zacetekZagona]);

  useEffect(() => {
    setZdaj(new Date());
  }, []);

  const besediloOblacka = !novaRazlicica
    ? ""
    : stanjeZagona === "delam"
    ? t2("posGovorZacenjam")
    : stanjeZagona === "zacela"
    ? t2("posGovorZacela")
    : stanjeZagona === "namescena"
    ? t2("posGovorNamescena").replace("{r}", () => ciljZagona ?? novaRazlicica)
    : stanjeZagona === "napaka"
    ? t2("posGovorNapaka")
    : t2("posGovorNaslov").replace("{r}", () => novaRazlicica);

  const { nepreverjeniCount: novih } = usePreverjeniKlici(calls);
  const klici = kliciZaPrikaz(calls, imenik, NAJVEC_ZADNJIH_KLICEV);
  const zadnji = zadnjiKliciDomov(klici);
  const ploscice = vidnePloscice(izbira, strani);
  const posodabljam = stanjeZagona === "delam" || stanjeZagona === "zacela" || stanjeZagona === "namescena";

  return (
    <section className="mt-5 flex flex-col gap-5">
      <GooglePrijavaObvestilo onNastavitve={() => onOdpri("nastavitve")} />
      {/* posvet Grok in agy 19. 12. 2026: kar caka lastnika, najprej; Z1: samo, ko kaj caka */}
      <KajPotrebujeTebeKartica nepregledaniKlici={novih} onOdpri={onOdpri} strani={strani} kdaj={zdaj ? (iso) => kdajBesedilo(iso, zdaj) : undefined} skrijPrazno />
      <div className="lina-scena">
        <img className="lina-scena-lik" src="/lina/lina-domov.webp" alt="" width={802} height={1100} loading="eager" decoding="async" />
        <div className="lina-scena-sredina">
          <div className="lina-scena-glava">
          <p className="sr-only" role="status" aria-live="polite">{stanjeZagona ? besediloOblacka : ""}</p>
          {novaRazlicica ? (
            // Z8: oblacek ni role=button (v njem je <details>); posodobitev sprozi pravi gumb
            <div className="lina-hero-oblacek lina-hero-oblacek-posodobitev">
              <p className="flex items-center gap-2">
                <span className="lina-posodobitev-pika" aria-hidden="true" />
                <span className="lina-posodobitev-znacka">
                  {stanjeZagona === "delam" ? t2("posZnackaDelam") : stanjeZagona === "zacela" ? t2("posZnackaZagnano") : stanjeZagona === "namescena" ? t2("posZnackaNamescena") : stanjeZagona === "napaka" ? t2("splNapaka") : t2("posZnackaNova")}
                </span>
              </p>
              <h2>{besediloOblacka}</h2>
              {stanjeZagona === "" || stanjeZagona === "napaka" ? (
                <button type="button" className="lina-posodobi-gumb lina-hero-poziv" onClick={zazeniPosodobitev} aria-disabled={posodabljam ? true : undefined}>
                  {t2("posGovorPoziv")}
                </button>
              ) : null}
              {aktivnaPosodobitev?.opombe ? (
                <details className="lina-posodobitev-opombe">
                  <summary>{t2("posPasNovo")}</summary>
                  <p>{aktivnaPosodobitev.opombe}</p>
                </details>
              ) : null}
            </div>
          ) : (
            <div className="lina-hero-oblacek">
              {podjetje ? <p className="lina-hero-podjetje">{podjetje}</p> : null}
              <h2>
                {zdaj ? pozdrav(zdaj) : t("d2Pozdravljeni")}! <span className="lina-hero-vprasanje">{t("d2HeroVprasanje")}</span>
              </h2>
            </div>
          )}
          </div>
          {/* pregled agy/Grok 19. 12.: v prizoru (stalna visina), da Zadnji klici ostanejo vidni brez drsenja */}
          <PrednostiDomov linija={linija} brain={brain} novih={novih} onOdpri={onOdpri} />
          {/* Z1: ploscic privzeto ni (meni je edina navigacija); najvec 3, ki jih doda clovek sam v Nastavitvah ali s predlogom */}
          {ploscice.length > 0 ? (
          <ul className="lina-plosce" aria-label={t("d2PlosciceSkupina")}>
            {ploscice.map((id) => (
              <li key={id}>
                <button type="button" className="lina-plosca" onClick={() => onOdpri(STRAN_PLOSCICE[id])}>
                  <Ikona ime={OPIS_PLOSCIC[id].ikona} />
                  <span>{t(OPIS_PLOSCIC[id].besedilo)}</span>
                </button>
              </li>
            ))}
          </ul>
          ) : null}
          <PredlogDomov pripete={izbira.ploscice} dovoljene={izbirnePloscice(strani)} imePloscice={(id) => t(OPIS_PLOSCIC[id].besedilo)}
            imeZaslona={(st) => menijStrani(undefined).find((n) => n.id === st)?.oznaka ?? st} onDodaj={(id) => (izbira.ploscice.includes(id) ? undefined : shraniIzbiro(preklopiPloscico(izbira, id)))} />
        </div>
        <AsistentPanel kompakt brain={brain} ukaz={ukaz} glas={glas} onPrevzeto={onPrevzeto} onOdpriPogovor={() => onOdpri("pogovor")} dodatekStanja={dodatekStanja} />
        <div className="lina-scena-desno">
          {/* Vedno vidna (ni v izbiri oken): sprejeti klici brez drsenja pri 1366x768 in 1920x1080; Z1: najvec 3. */}
          <section className="lina-karta lina-zadnji-klici" aria-labelledby="lina-zadnji-klici-naslov">
            <h3 className="lina-karta-naslov" id="lina-zadnji-klici-naslov">
              <span className="lina-naslov-z-ikono"><Ikona ime="klic" /> {t("d2ZadnjiKlici")}</span>
              <button type="button" className="lina-karta-vec" onClick={() => onOdpri("klic")}>{t("d2VsiKlici")}</button>
            </h3>
            {zadnji.length === 0 ? (
              <p className="lina-karta-prazno">{t("d2KliciPrazno")}</p>
            ) : (
              <ul className="lina-zadnji-seznam">
                {zadnji.map((k) => (
                  <li key={k.sid}>
                    <button type="button" className="lina-zadnji-klic" onClick={() => onOdpri("klic")}>
                      <span className="lina-zadnji-vrh">
                        <span className="lina-zadnji-ime">{k.ime || oblikujTelefon(k.telefon) || t("d2NeznanKlicatelj")}</span>
                        <span className="lina-zadnji-cas">{zdaj ? kdajBesedilo(k.kdaj, zdaj) : ""}{k.zakljucen ? "" : ` · ${t("d2VTeku")}`}</span>
                      </span>
                      {k.ime && k.telefon ? <span className="lina-zadnji-tel">{oblikujTelefon(k.telefon)}</span> : null}
                      <span className="lina-zadnji-kaj">{k.kaj || t("d2BrezPovzetka")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {jeOknoVidno(izbira, "danes") ? <DanesKartica onVec={() => onOdpri("koledar")} /> : null}
          {/* Izklopljena misel dneva: kartice ni (MotivacijaBesedilo vrne null). */}
          {jeOknoVidno(izbira, "majhni") ? <MotivacijaBesedilo rezerva={t("d2MajhniKoraki")} /> : null}
        </div>
      </div>

    </section>
  );
}

/** Zavihek Imenik: shranjeni klicatelji; iskanje, dodajanje, brisanje. Stevilo klicev iz zgodovine. */
export function ImenikPanel({ calls }: { calls: CallSession[] }) {
  const { imenik, setImenik } = useImenik();
  const [iskanje, setIskanje] = useState("");
  const [ime, setIme] = useState("");
  const [telefon, setTelefon] = useState("");
  const [opomba, setOpomba] = useState("");
  const [napaka, setNapaka] = useState("");

  const q = iskanje.trim().toLowerCase();
  const qStev = normalizirajTelefon(iskanje);
  const prikaz = imenik.filter((s) => !q || s.ime.toLowerCase().includes(q) || s.opomba.toLowerCase().includes(q) || (qStev.length > 3 && s.telefon.includes(qStev)));
  const stKlicev = (tel: string) => calls.filter((c) => !c.vaja && normalizirajTelefon(c.stik?.telefon || c.order.phone || c.from || "") === tel).length;

  async function dodaj() {
    setNapaka("");
    const r = await imenikShraniFn({ data: { ime, telefon, opomba } });
    if (r.ok) {
      setImenik(r.stiki);
      setIme("");
      setTelefon("");
      setOpomba("");
    } else setNapaka(sporociloStreznika(r.sporocilo));
  }

  // Z8: brez outline-none; viden fokus ostane globalni obroc iz styles.css
  const polje = "rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-2 text-sm focus:border-[var(--color-ink)]";
  return (
    <section className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <form
        className="lina-kartica flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void dodaj();
        }}
      >
        <h3><Ikona ime="imenik" /> {t("d2NovStik")}</h3>
        <label className="grid gap-1 text-sm">{t("d2Ime")}<input value={ime} onChange={(e) => setIme(e.target.value)} maxLength={80} className={polje} /></label>
        <label className="grid gap-1 text-sm">{t("d2Telefon")}<input value={telefon} onChange={(e) => setTelefon(e.target.value)} inputMode="tel" placeholder="041 123 456" className={polje} /></label>
        <label className="grid gap-1 text-sm">{t("d2Opomba")}<input value={opomba} onChange={(e) => setOpomba(e.target.value)} maxLength={300} className={polje} /></label>
        {napaka ? <p role="alert" className="text-sm text-[var(--color-signal)]">{napaka}</p> : null}
        <button type="submit" className="self-start rounded-full bg-[var(--color-signal-fill)] px-5 py-2 text-sm text-[var(--lina2-na-polnilu)]">{t("d2ShraniStik")}</button>
      </form>

      <div className="lina-kartica">
        <h3><Ikona ime="imenik" /> {t("d2Stiki")} <span className="lina-znacka">{imenik.length}</span></h3>
        <label className="sr-only" htmlFor="imenik-iskanje">{t("d2IskanjeImenik")}</label>
        <input id="imenik-iskanje" value={iskanje} onChange={(e) => setIskanje(e.target.value)} placeholder={t("d2IskanjeNamig")} className={`${polje} mt-3 w-full`} />
        {prikaz.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--color-moss)]">{imenik.length === 0 ? t("d2ImenikPrazen") : t("d2NiZadetkov")}</p>
        ) : (
          <ul className="mt-2 divide-y divide-[var(--color-rule)]">
            {prikaz.map((s) => {
              const n = stKlicev(s.telefon);
              return (
                <li key={s.id} className="flex items-start gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{s.ime}</p>
                    <p className="text-[0.8125rem] tabular-nums text-[var(--color-moss)]">{oblikujTelefon(s.telefon)}{n > 0 ? ` · ${stKlicevBesedilo(n)}` : ""}</p>
                    {s.opomba ? <p className="mt-1 text-sm text-[var(--color-moss)]">{s.opomba}</p> : null}
                  </div>
                  <button
                    type="button"
                    className="lina-gumb-majhen"
                    aria-label={`${t("d2IzbrisiStik")} ${s.ime}`}
                    onClick={async () => {
                      const r = await imenikIzbrisiFn({ data: { id: s.id } });
                      if (r.ok) setImenik(r.stiki);
                    }}
                  >
                    {t("d2Izbrisi")}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
