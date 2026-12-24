import { intervalVidno } from "@/components/vidno-interval.ts";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { sporociloNapake, sporociloStreznika, t } from "@/lib/lina/besedila.ts";
import { BESEDA_CAKANJA, stanjePoZagonu } from "./posodobitev-po-zagonu.ts";
import { imenikIzbrisiFn, imenikSeznamFn, imenikShraniFn, obvestiloPosodobitveFn, posodobiKljubCakanjuFn, posodobiLinoFn, stanjePosodobitveFn } from "@/lib/lina/functions.ts";
import { t2 } from "./besedila.ts";
import { kliciZaPrikaz, normalizirajTelefon, steviloNovih, type StikImenik } from "@/lib/lina/imenik.ts";
import { lokalniCas, uraBesedilo } from "@/lib/lina/koledar.ts";
import { datumDanes, vLjubljani } from "@/lib/lina/ui-videz.ts";
import type { BrainPublic, CallSession } from "@/lib/lina/types.ts";
import type { RazlogCakanja } from "@/lib/lina/posodobitev.server.ts";
import type { OznakaLinije, TelefonLinije } from "@/lib/lina/oznaka-linije.ts";
import { AsistentPanel, DanesKartica, type Danes } from "@/components/lina2/pogovor.tsx";
import { MotivacijaBesedilo } from "./mediji.tsx";
import { PredlogDomov } from "./predlog-domov.tsx";
import { menijStrani } from "./okvir-meni.ts";
import {
  KLJUC_IZBIRE, NAJVEC_PLOSCIC, STRAN_PLOSCICE, izbirnePloscice, jeOknoVidno, preklopiOkno, preklopiPloscico, privzetaIzbira,
  NAJVEC_KLICEV_TAJNICE, aktivenKlic, celihVrstic, prvaIzbira, razberiIzbiro, serializirajIzbiro, vidnePloscice, zadnjiKliciDomov, type IdOkna, type IdPloscice, type IzbiraDomov,
} from "./domov-izbira.ts";
import { usePreverjeniKlici } from "@/lib/lina/preverjeni-klici.ts";
import { odpriVir } from "./kaj-potrebuje-tebe.tsx";
import { PozornostPlosca } from "./pozornost.tsx";
import type { ZankaPozornosti } from "./pozornost.ts";
import { naloziSpomin } from "./spomin.ts";
import { UvodDomov } from "./uvod-domov.tsx";
import { ZnackaStanja } from "./znacka-stanja.tsx";
import { cipiDomova, delPozdravaDomov, klicevDanes, naslednjiDogodek, vrsticaStanja, type Cip } from "./domov-povzetek.ts";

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
  // obstojeca znaka (zvonec iz glave okvirja, kvadrat »konec« z mikrofona) za enotna stanja (stanje-dela.ts)
  zvonec: <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" />,
  ustavi: <rect x="7" y="7" width="10" height="10" rx="2.5" />,
};

export function Ikona({ ime }: { ime: string }) {
  // privzeta velikost: kjer je slog ne doloci, bi se ikona raztegnila cez celo kartico (pogled Rutine, 17. 12. 2026); CSS jo povozi
  return (
    <svg viewBox="0 0 24 24" width="1.25em" height="1.25em" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {IKONE[ime] ?? IKONE.domov}
    </svg>
  );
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
  // neuspelo branje ni prazen imenik
  const [niBrano, setNiBrano] = useState(false);
  const osvezi = useCallback(() => {
    void imenikSeznamFn().then((i) => { setImenik(i); setNiBrano(false); }).catch(() => setNiBrano(true));
  }, []);
  useEffect(osvezi, [osvezi]);
  return { imenik, setImenik, niBrano, osvezi };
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
        <button type="button" className="lina-gumb-majhen" onClick={() => shraniIzbiro({ ...privzetaIzbira(), pogled: izbira.pogled })}>{t("d2Ponastavi")}</button>
      </div>
    </section>
  );
}

/** Pozdrav po ljubljanski uri; iste meje kot misel dneva (domov-povzetek.ts delPozdravaDomov). Ponoci »Dober večer«: »Lahko noč« je slovo. */
const POZDRAV: Record<ReturnType<typeof delPozdravaDomov>, "d2DoberJutro" | "d2DoberDan" | "d2DoberVecer"> = { noc: "d2DoberVecer", jutro: "d2DoberJutro", dan: "d2DoberDan", vecer: "d2DoberVecer" };
const IKONA_CIPA: Record<Cip["id"], string> = { klici: "klic", dogodki: "koledar", naloge: "racunalnik" };

/**
 * Koliko vrstic seznama gre CELIH v `okno`; ob spremembi okna, pisave ali seznama se izmeri znova. Vrstice cez to stevilo dobijo
 * `data-skrit`: ohranijo visino (zato je meritev mogoca), niso pa vidne in nimajo fokusa (lina2.css).
 */
function useCeleVrstice(okno: RefObject<HTMLElement | null>, vrstic: number): number {
  const [vidnih, setVidnih] = useState(vrstic);
  useLayoutEffect(() => {
    const el = okno.current;
    if (!el) return;
    const izmeri = () => {
      const vrh = el.getBoundingClientRect().top;
      setVidnih(celihVrstic([...el.querySelectorAll("li")].map((li) => li.getBoundingClientRect().bottom - vrh), el.clientHeight));
    };
    izmeri();
    const o = new ResizeObserver(izmeri);
    o.observe(el);
    if (el.firstElementChild) o.observe(el.firstElementChild);
    return () => o.disconnect();
  }, [okno, vrstic]);
  return vidnih;
}

/**
 * Zacetna stran (skica lastnika 20. 12. 2026, zdruzena z nadzorno plosco istega dne): levo kratek pozdrav z vrstico stanja, vrstica
 * povzetka s pravimi stevili in stiri kartice (»Čaka tebe«, »Lina dela«, »Današnji koledar«, »Zadnji klici«); desno klepet z Lino cez
 * vso visino (ista kompaktna plosca pogovora kot prej, ne tretja instanca). Cel Domov je v enem zaslonu; pomikajo se samo telo klepeta
 * in dolgi seznami v karticah. Brez lika, velike kartice pozdrava, menijske vrstice in podatkov, ki jih Lina nima.
 */
export function DomovPanel({ calls, linija, onOdpri, brain, ukaz, glas, onPrevzeto, strani, posodobitev: posodobitevProp, dodatekStanja, vnos, zanka, onGlasStanje, onPrepis, onVnosov, odpriPozornost, onPozornostOdprta, danes, onMestoDela, imeLastnika, telefonLinije = null, mozgani = Boolean(brain.nastavljen || brain.vodi), onOdpriKlic, onVprasanja }: {
  calls: CallSession[];
  /** ukazna vrstica lupine: del okna pogovora */
  vnos?: ReactNode;
  /** prepis govora, ki se ne poslje sam (zanka med cakajoco potrditvijo): v ukazno vrstico */
  onPrepis?: (besedilo: string) => void;
  /** stanje zanke na Lininem zaslonu (bere ga trak v glavi okvirja) */
  zanka?: ZankaPozornosti | null;
  podjetje?: string;
  /** Naloga 16: skupna oznaka linije (racunalnik in telefon), oznaka-linije.ts. */
  linija: OznakaLinije;
  onOdpri: Odpri;
  brain: BrainPublic;
  ukaz?: { id: number; besedilo: string } | null;
  glas?: number;
  /** dok v glavi: stanje mikrofona, stevilo postavk »Potrebuje vnos« in zahteva, naj se plosca pozornosti odpre */
  onGlasStanje?: (s: "mirno" | "poslusam" | "prepisujem") => void;
  onVnosov?: (n: number) => void;
  odpriPozornost?: number;
  onPozornostOdprta?: () => void;
  /** dogodki in opomniki dneva: bere jih okvir enkrat (znacka Koledar, cip in kartica kazejo isto stevilo) */
  danes?: Danes | null;
  /** mesto v kartici »Lina dela«: vanj Linin dok izrise stanje in svoje gumbe (dok.tsx, ena instanca nadzora zanke) */
  onMestoDela?: (el: HTMLElement | null) => void;
  /** ime iz nastavitev (ime-kartica.tsx); brez njega je pozdrav brez imena */
  imeLastnika?: string;
  /** UI-5: »ne« = telefon ni povezan; null = se ne vemo */
  telefonLinije?: TelefonLinije | null;
  mozgani?: boolean;
  /** UI-4: odpre stran Klici na tem klicu */
  onOdpriKlic?: (sid: string) => void;
  /** C5: odpre sejo, ki caka lastnika */
  onVprasanja?: () => void;
  onPrevzeto?: () => void;
  /** Id-ji strani, ki so v meniju tega nacina (npr. brez Znanja v osebnem nacinu); ploscice brez strani se ne ponudijo. */
  strani?: string[];
  posodobitev?: { razlicica: string | null; opombe: string } | null;
  /** Z6: dodatek vrstice stanja nad vnosnim poljem (npr. nadzor zanke upravljanja racunalnika), ko kaj tece. */
  dodatekStanja?: ReactNode;
}) {
  const { imenik } = useImenik();
  const [izbira, shraniIzbiro] = useIzbiraDomov();
  // UI-1: en Domov, dve razporeditvi istih delov; »Čaka tebe« je v obeh prva, delo Line se v »Tajnica« pokaze, ko kaj tece ali caka
  const pogled = izbira.pogled ?? "asistentka";
  useEffect(() => {
    let ziv = true;
    // odloci se enkrat, ob prvi uporabi; samo »tajnica« se zapise (obstojeca namestitev in izbira lastnika ostaneta brez spremembe)
    void prvaIzbira(() => localStorage.getItem(KLJUC_IZBIRE), naloziSpomin(), { klicev: calls.length, mozgani }).then((i) => {
      if (ziv && i) shraniIzbiro(i);
    });
    return () => { ziv = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- samo stanje ob prvem odprtju
  }, []);
  const [zdaj, setZdaj] = useState<Date | null>(null);
  const [lokalnaPosodobitev, setLokalnaPosodobitev] = useState<{ razlicica: string; opombe: string } | null>(null);
  const [stanjeZagona, setStanjeZagona] = useState<"" | "delam" | "zacela" | "napaka" | "namescena">("");
  const [zacetekZagona, setZacetekZagona] = useState(0);
  const [ciljZagona, setCiljZagona] = useState<string | null>(null);
  // U1: posodobitev je pripravljena in caka konec naloge ali klica; ob vrnitvi na Domov se cakanje pokaze znova
  const [cakaZagon, setCakaZagon] = useState<RazlogCakanja | null>(null);
  useEffect(() => {
    let ziv = true;
    void stanjePosodobitveFn()
      .then((s) => {
        if (!ziv || !s.naVoljo || !s.caka) return;
        setCakaZagon(s.caka);
        setZacetekZagona(Date.now());
        setCiljZagona(s.razpolozljiva);
        setStanjeZagona("zacela");
      })
      .catch(() => undefined);
    return () => {
      ziv = false;
    };
  }, []);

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
          setCakaZagon(s.naVoljo ? (s.caka ?? null) : null);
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

  // na minuto in ob vrnitvi v okno: pozdrav, »Klici danes« in starost poste ostanejo pravi tudi cez polnoc (koledar se ze osvezuje)
  useEffect(() => {
    setZdaj(new Date());
    return intervalVidno(() => setZdaj(new Date()), 60_000);
  }, []);

  const besediloOblacka = !novaRazlicica
    ? ""
    : stanjeZagona === "delam"
    ? t2("posGovorZacenjam")
    : stanjeZagona === "zacela"
    ? cakaZagon ? t(BESEDA_CAKANJA[cakaZagon]) : t2("posGovorZacela")
    : stanjeZagona === "namescena"
    ? t2("posGovorNamescena").replace("{r}", () => ciljZagona ?? novaRazlicica)
    : stanjeZagona === "napaka"
    ? t2("posGovorNapaka")
    : t2("posGovorNaslov").replace("{r}", () => novaRazlicica);

  const { nepreverjeniCount: novih } = usePreverjeniKlici(calls);
  const klici = kliciZaPrikaz(calls, imenik);
  const zadnji = zadnjiKliciDomov(klici, pogled === "tajnica" ? NAJVEC_KLICEV_TAJNICE : undefined, zdaj);
  // telefona ne potrebuje, kdor klice sprejema ze na racunalniku (odprta linija)
  const telefonUrejen = linija.ton === "ok" ? true : telefonLinije === null ? null : telefonLinije !== "ne";
  const odpriTelefon = () => onOdpri("telefon");
  const ponudiTelefon = zadnji.length > 0 && telefonUrejen === false;
  const oknoKlicev = useRef<HTMLDivElement>(null);
  const vidnih = useCeleVrstice(oknoKlicev, zadnji.length);
  const ploscice = vidnePloscice(izbira, strani);
  const posodabljam = stanjeZagona === "delam" || stanjeZagona === "zacela" || stanjeZagona === "namescena";

  const [tekocih, setTekocih] = useState<number | null>(null);
  const klicevZdaj = zdaj ? klicevDanes(calls, zdaj) : null;
  const cipi = cipiDomova({ klicev: klicevZdaj, dogodkov: danes?.pregled ? danes.vrstice.length : null, tekocih, strani, koledarNapaka: danes?.koledar === "napaka" });
  const stanje = vrsticaStanja({ faza: zanka?.faza ?? "miruje", cilj: zanka?.cilj });
  // vrstica je enovrsticna s tropicjem (lina2.css): celo besedilo je tudi v namigu
  const vrsticaPovzetka = t2(stanje.kljuc).replace("{cilj}", () => stanje.cilj ?? "");
  const naslednji = danes?.zdaj ? naslednjiDogodek(danes.vrstice, lokalniCas(danes.zdaj)) : null;
  const ime = (imeLastnika ?? "").trim();
  const stevilo = (n: number | null) => (n === null ? <><span aria-hidden="true">…</span><span className="sr-only">{t2("domCipNeznano")}</span></> : n);

  return (
    <section className="lina-domov" data-pogled={pogled}>
      <AsistentPanel kompakt brain={brain} ukaz={ukaz} glas={glas} onPrevzeto={onPrevzeto} onGlasStanje={onGlasStanje} onOdpriPogovor={() => onOdpri("pogovor")} onOdpri={onOdpri} dodatekStanja={dodatekStanja} vnos={vnos} onPrepis={onPrepis}
        pozornost={(s) => (
          <div className="lina-domov-pregled">
            <header className="lina-domov-pozdrav">
              <div>
                {/* ena kratka vrstica; ura je ljubljanska in znana sele v brskalniku, zato je do takrat prazna */}
                <h2 suppressHydrationWarning>{zdaj ? `${t(POZDRAV[delPozdravaDomov(zdaj)])}${ime ? `, ${ime}` : ""}` : "\u00a0"}</h2>
                {/* brez role=status: isto ze napove dok (korak, cakanje); tu bi se bralo dvakrat */}
                <p title={vrsticaPovzetka}>{vrsticaPovzetka}</p>
              </div>
              {/* UI-1: preklop razporeda namesto cipa »Tajnica: stanje linije« (stanje linije je v glavi okvirja) */}
              <div className="lina-domov-pogled" role="group" aria-label={t2("domPogled")}>
                {(["tajnica", "asistentka"] as const).map((p) => (
                  <button key={p} type="button" aria-pressed={pogled === p} onClick={() => shraniIzbiro({ ...izbira, pogled: p })}>{t2(p === "tajnica" ? "pozTajnica" : "domPogledAsistentka")}</button>
                ))}
              </div>
            </header>
            {/* Tajnica cipov nima: »Klici danes« je v glavi kartice klicev, delo Line v kartici »Lina dela« */}
            {pogled === "tajnica" ? null : (
              <ul className="lina-domov-cipi" aria-label={t2("domPovzetek")}>
                {cipi.map((c) => {
                  const vsebina = <><Ikona ime={IKONA_CIPA[c.id]} /><span>{t2(c.oznaka)}</span><strong>{c.napaka ? <><span aria-hidden="true">!</span><span className="sr-only">{t2("domKoledarNapaka")}</span></> : stevilo(c.stevilo)}</strong></>;
                  return (
                    <li key={c.id}>
                      {c.stran ? (
                        <button type="button" className="lina-domov-cip" data-cip={c.id} onClick={() => onOdpri(c.stran!)}>{vsebina}</button>
                      ) : (
                        <span className="lina-domov-cip" data-cip={c.id}>{vsebina}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {/* ploscic privzeto ni; najvec 3, ki jih clovek doda sam v Nastavitvah ali s predlogom */}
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
            <p className="sr-only" role="status" aria-live="polite">{stanjeZagona ? besediloOblacka : ""}</p>
            {novaRazlicica ? (
              // lastnik 20. 12. 2026: obvestilo o posodobitvi ostane, majhno, nad karticami (posodobitev sprozi pravi gumb)
              <section className="lina-karta lina-posodobitev-mala" aria-label={t2("posZnackaNova")}>
                <p className="lina-posodobitev-vrsta">
                  <span className="lina-posodobitev-znacka">
                    {stanjeZagona === "delam" ? t2("posZnackaDelam") : stanjeZagona === "zacela" ? t2("posZnackaZagnano") : stanjeZagona === "namescena" ? t2("posZnackaNamescena") : stanjeZagona === "napaka" ? t2("splNapaka") : t2("posZnackaNova")}
                  </span>
                  <span>{besediloOblacka}</span>
                </p>
                <div className="lina-posodobitev-dejanja">
                  {stanjeZagona === "" || stanjeZagona === "napaka" ? (
                    <button type="button" className="lina-posodobi-gumb" onClick={zazeniPosodobitev} aria-disabled={posodabljam ? true : undefined}>
                      {t2("posPasGumb")}
                    </button>
                  ) : null}
                  {stanjeZagona === "zacela" && cakaZagon ? (
                    <button type="button" className="lina-posodobi-gumb" onClick={() => void posodobiKljubCakanjuFn().then(() => setCakaZagon(null)).catch(() => undefined)}>
                      {t("posKljubCakanju")}
                    </button>
                  ) : null}
                  {aktivnaPosodobitev?.opombe ? (
                    <details className="lina-posodobitev-opombe">
                      <summary>{t2("posPasNovo")}</summary>
                      <p>{aktivnaPosodobitev.opombe}</p>
                    </details>
                  ) : null}
                </div>
              </section>
            ) : null}
            <div className="lina-domov-kartice">
              <PozornostPlosca nepregledaniKlici={novih} onOdpri={onOdpri} strani={strani} onVnosov={onVnosov} onTece={setTekocih} odpri={odpriPozornost}
                onOdprto={onPozornostOdprta} kdaj={zdaj ? (iso) => kdajBesedilo(iso, zdaj) : undefined}
                onVprasanja={onVprasanja} vrstice={s.vrstice} zanka={zanka ?? null} potrditev={s.potrditev} onPotrdi={s.onPotrdi}
                naslednje={
                  // nic ne caka: naslednja koristna stvar je naslednji dogodek dneva (ce je) in pot do nove naloge
                  <div className="lina-pozornost-naslednje">
                    {naslednji ? <p>{t2("domNaslednje").replace("{ura}", uraBesedilo(naslednji.cas)).replace("{naslov}", () => naslednji.naslov)}</p> : danes?.pregled ? <p>{t2("domBrezNaslednjega")}</p> : null}
                    <button type="button" className="lina-gumb-majhen" onClick={() => onOdpri("racunalnik")}>{t2("domNovaNaloga")}</button>
                  </div>
                }
                dodatek={<PredlogDomov pripete={izbira.ploscice} dovoljene={izbirnePloscice(strani)} imePloscice={(id) => t(OPIS_PLOSCIC[id].besedilo)}
                  imeZaslona={(st) => menijStrani(undefined).find((n) => n.id === st)?.oznaka ?? st} onDodaj={(id) => (izbira.ploscice.includes(id) ? undefined : shraniIzbiro(preklopiPloscico(izbira, id)))} />} />
              {/* telo kartice izrise Linin dok (ista instanca nadzora zanke): stanje, korak, Pokaži Linin zaslon, Ustavi, Potek, Dovoli enkrat / Zavrni */}
              <section className="lina-karta lina-dela-karta" aria-labelledby="lina-dela-naslov">
                <h3 className="lina-karta-naslov" id="lina-dela-naslov">
                  <span className="lina-naslov-z-ikono"><Ikona ime="racunalnik" /> {t2("domLinaDela")}</span>
                </h3>
                <div ref={onMestoDela} className="lina-dela-mesto-kartice" />
              </section>
              {pogled !== "tajnica" && jeOknoVidno(izbira, "danes") ? <DanesKartica danes={danes} onVec={() => onOdpri("koledar")} ikona={<Ikona ime="koledar" />} /> : null}
              {/* Vedno vidna (ni v izbiri oken): sprejeti klici brez drsenja; Z1: najvec 3, v razporedu Tajnica 5. */}
              <section className="lina-karta lina-zadnji-klici" aria-labelledby="lina-zadnji-klici-naslov">
                <h3 className="lina-karta-naslov" id="lina-zadnji-klici-naslov">
                  <span className="lina-naslov-z-ikono"><Ikona ime="klic" /> {t("d2ZadnjiKlici")}</span>
                  {pogled === "tajnica" ? <span className="lina-karta-stevilo">{t2("domCipKlici")}: {stevilo(klicevZdaj)}</span> : null}
                  {ponudiTelefon && pogled !== "tajnica" ? <button type="button" className="lina-gumb-majhen lina-karta-gumb" onClick={odpriTelefon}>{t2("navTelefon")}</button> : null}
                  <button type="button" className="lina-karta-vec" aria-label={`${t2("domVec")}: ${t("d2VsiKlici")}`} onClick={() => onOdpri("klic")}>{t2("domVec")}</button>
                </h3>
                {/* Tajnica ima prostor za velik gumb; v mali kartici Asistentke je majhen v glavi, da ne izrine klicev */}
                {ponudiTelefon && pogled === "tajnica" ? <button type="button" className="lina-gumb-glavni lina-karta-korak" onClick={odpriTelefon}>{t2("navTelefon")}</button> : null}
                {zadnji.length === 0 && !(telefonUrejen && mozgani) ? (
                  <UvodDomov telefon={telefonUrejen} mozgani={mozgani} onTelefon={odpriTelefon} onMozgani={() => odpriVir("preklop", onOdpri)} />
                ) : zadnji.length === 0 ? (
                  <>
                    <p className="lina-karta-prazno">{t("d2KliciPrazno")}</p>
                    {/* naslednji korak ob praznem seznamu: stanje linije, ce ta stran v tem nacinu obstaja */}
                    {!strani || strani.includes("linija") ? <button type="button" className="lina-gumb-majhen lina-karta-korak" onClick={() => onOdpri("linija")}>{t2("domPreveriLinijo")}</button> : null}
                  </>
                ) : (
                  <div ref={oknoKlicev} className="lina-zadnji-okno">
                    <ul className="lina-zadnji-seznam">
                      {zadnji.map((k, i) => (
                        <li key={k.sid} data-skrit={i >= vidnih ? "" : undefined}>
                          <button type="button" className="lina-zadnji-klic" onClick={() => (onOdpriKlic ? onOdpriKlic(k.sid) : onOdpri("klic"))}>
                            <span className="lina-zadnji-vrh">
                              <span className="lina-zadnji-ime">{k.ime || oblikujTelefon(k.telefon) || t("d2NeznanKlicatelj")}</span>
                              {aktivenKlic(k, zdaj) ? <ZnackaStanja stanje="izvaja" podrobno={t("d2VTeku")} /> : <span className="lina-zadnji-cas">{zdaj ? kdajBesedilo(k.kdaj, zdaj) : ""}</span>}
                            </span>
                            {k.ime && k.telefon ? <span className="lina-zadnji-tel">{oblikujTelefon(k.telefon)}</span> : null}
                            <span className="lina-zadnji-kaj">{k.kaj || t("d2BrezPovzetka")}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            </div>
            {/* Izklopljena misel dneva: kartice ni (MotivacijaBesedilo vrne null). */}
            {zdaj && pogled !== "tajnica" && jeOknoVidno(izbira, "majhni") ? <MotivacijaBesedilo rezerva={t("d2MajhniKoraki")} zdaj={zdaj} /> : null}
          </div>
        )} />
    </section>
  );
}

/** Zavihek Imenik: shranjeni klicatelji; iskanje, dodajanje, brisanje. Stevilo klicev iz zgodovine. */
export function ImenikPanel({ calls }: { calls: CallSession[] }) {
  const { imenik, setImenik, niBrano, osvezi } = useImenik();
  const neznan = niBrano && imenik.length === 0; // po uspelem shranjevanju stika je seznam spet znan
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
    const r = await imenikShraniFn({ data: { ime, telefon, opomba } }).catch((e) => ({ ok: false as const, sporocilo: sporociloNapake(e) }));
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
        <h3><Ikona ime="imenik" /> {t("d2Stiki")} {neznan ? null : <span className="lina-znacka">{imenik.length}</span>}</h3>
        <label className="sr-only" htmlFor="imenik-iskanje">{t("d2IskanjeImenik")}</label>
        <input id="imenik-iskanje" value={iskanje} onChange={(e) => setIskanje(e.target.value)} placeholder={t("d2IskanjeNamig")} className={`${polje} mt-3 w-full`} />
        {neznan ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-[var(--color-signal)]">{t2("imenikNapaka")}</p>
            <button type="button" className="lina-gumb-majhen" onClick={osvezi}>{t2("poskusiZnova")}</button>
          </div>
        ) : prikaz.length === 0 ? (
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
                      setNapaka("");
                      const r = await imenikIzbrisiFn({ data: { id: s.id } }).catch((e) => ({ ok: false as const, sporocilo: sporociloNapake(e) }));
                      if (r.ok) setImenik(r.stiki);
                      else setNapaka(sporociloStreznika(r.sporocilo));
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
