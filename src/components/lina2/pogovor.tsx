import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { vsebinaKartice } from "./kartica-odgovora.ts";
import { ARIA_BLIZNJICA_UKAZA, zapriMeni } from "./bliznjica-ukaza.ts";
import { Ustavljeno, zUstavitvijo } from "../../lib/lina/ustavi-cakanje.ts";
import { strazaGovora } from "./straza-govora.ts";
import { PrekinitevGovora, StevecNedosegljivosti, jeDelo, stanjeLine, type StanjeLine } from "./stanje-line.ts";
import { en, jezikVmesnika, sl, sporociloNapake, sporociloStreznika, t } from "@/lib/lina/besedila.ts";
import { jeUkazUstavi } from "./ukaz-ustavi.ts";
import { asistentFn, ukazAvtonomijeFn, napredekNalogFn, osnutekOdgovoraFn, zgodovinaZaOsvezitevFn, ustaviPogovorFn, pripraviPonovitevFn, asistentSibkejsiFn, dovoliZasebnoFn, nadaljujPorabaDanesFn, asistentZgodovinaFn, govorFn, koledarSeznamFn, koledarSpremeniFn, nastavitveObvestilFn, nastavitveZvokaFn, prepisFn, zacniGlasTokFn, kosGlasTokaFn, koncajGlasTokFn } from "@/lib/lina/functions.ts";
import { ustvariTok } from "./glas-tok-odjemalec.ts";
import { wav16k } from "@/lib/lina/glas-tok.ts";
import { PRAG_GOVORA_RMS, ZaznavaGovora, omejitveMikrofona } from "@/lib/lina/zvok-mikrofon.ts";
import { PRIVZETE_NASTAVITVE_OBVESTIL, odlociObvestilo } from "@/lib/lina/obvestila-odlocitev.ts";
import { pregledDneva, razberiCas, uraBesedilo, type ZapisKoledar } from "@/lib/lina/koledar.ts";
import type { BrainPublic } from "@/lib/lina/types.ts";
import { datumDanes, vLjubljani } from "@/lib/lina/ui-videz.ts";
import { UcenjePopravkovKartica } from "./ucenje-popravkov-kartica.tsx";
import { UcenjeIzkusenjKartica } from "./ucenje-izkusenj-kartica.tsx";
import { odpriSnemanje, type Zaklep } from "./odpiranje-mikrofona.ts";
import { kopirajBesedilo } from "@/lib/lina/odlozisca.ts";
import { oznakaMozganov } from "./izbira-mozganov.tsx";
import { naloziSpomin, zapomniSi } from "./spomin.ts";
import { DOGODEK_POZABI } from "@/lib/lina/spomin-vmesnika.ts";
import { t2 } from "./besedila.ts";
import { sejeIzStanja } from "@/lib/lina/seje.ts";
import { OrkestratorKartica } from "./orkestrator-kartica.tsx";
import { PreklopNacina, SejeSeznam, useStanjeSej } from "./seje.tsx";
import { PrejsnjiPogovori } from "./prejsnji-pogovori.tsx";
import { MarkdownMini } from "./markdown-mini.tsx";
import { jePonudbaPotrditve, jeVprasanjeMcp } from "@/lib/lina/ponudba-potrditve.ts";
import { ukazIzPonudbeNaloge } from "@/lib/lina/ponudba-naloge.ts";
import { PREDPONA_AGENTA, RacunalnikPanel, VprasanjaAgentaKartica, useSejeAgentov } from "./racunalnik.tsx";

/** Izbira v stolpcu sej, ki ni seja: rutine, agenti in nastavitve. */
const ORODJA = "orodja";

/** Prva stran programa: pogovor z Lino (tipkanje ali govor) in pregled dneva. Videz: styles.css (.zar, .lina-*). */
export const DOGODEK_KOLEDAR = "lina-koledar";

function fault(cause: unknown): string {
  return sporociloNapake(cause);
}

type Sporocilo = { vloga: "lastnik" | "lina"; besedilo: string; cas: string; mozgani?: unknown; cakaPotrditev?: true };
type IzbranaPriponka = { id: number; datoteka: File };
/** Iste meje kot pripraviPriponke na strezniku (priponke.ts); tu samo, da uporabnik napako vidi takoj. */
const NAJVEC_PRIPONK = 5;
const NAJVEC_BAJTOV_PRIPONK = 15 * 1024 * 1024;
const SPREJME_PRIPONKE = "image/*,application/pdf,video/*,audio/*,text/*,.md,.csv,.tsv,.json,.xml,.yaml,.yml,.log,.srt,.vtt,.py,.ts,.js,.kt,.java,.sh";

function IkonaSponka() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.5 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.8 1.8 0 0 1-2.5-2.5l7.9-7.9" />
    </svg>
  );
}

/** Odgovor Line kot datoteka (.md): lastnik je zahteval obdelavo, rezultat shrani z enim klikom. */
function shraniKotDatoteko(besedilo: string, cas: string) {
  const blob = new Blob([besedilo], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Lina-${cas.slice(0, 16).replace(/[:T]/g, "-")}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/** Ura sporocila (HH:MM, krajevni cas); neveljaven cas = prazno. */
function casSporocila(cas: string): string {
  const d = new Date(cas);
  if (Number.isNaN(d.getTime())) return "";
  const ura = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  // F8: sporocilo iz drugega dne nosi datum (prej samo HH:MM, pogovor cez vec dni je bil brez casovnega okvira)
  return d.toDateString() === new Date().toDateString() ? ura : `${d.getDate()}. ${d.getMonth() + 1}. ${ura}`;
}
type StanjeMika = "mirno" | "poslusam" | "prepisujem";

const NAJDALJSI_POSNETEK_MS = 60_000;
const TISINA_PO_GOVORU_MS = 1_600;
const BREZ_GOVORA_MS = 8_000;
const STOLPCEV = 56;
/** Prekinjanje z govorom: toliko neprekinjenega govora uporabnika, da odmev Line in kratek zvok ne prekineta. */
const PRAG_PREKINITVE_MS = 350;

const BESEDILO_STANJA = {
  pripravljena: "stanjePripravljena",
  poslusam: "stanjePoslusam",
  prepisujem: "stanjePrepisujem",
  govorim: "stanjeGovorim",
  razmisljam: "stanjeRazmisljam",
  izvajam: "stanjeIzvajam",
  nedosegljiva: "stanjeNedosegljiva",
} as const satisfies Record<StanjeLine, Parameters<typeof t>[0]>;

/**
 * 0.2.46: eno vidno stanje Line; pri delu tudi kaj izvaja, ob koncu dokaz (vrstice napredka streznika).
 * Z6 (posvet zasnove 19. 12. 2026): ena vrstica stanja nad vnosnim poljem; Ustavi ali Utisaj je vedno na istem mestu (desno).
 * `dodatek`: prostor za nadzor zanke upravljanja racunalnika, ko tece (vklopi ga lupina).
 */
function ZnakStanja({ stanje, vrstice, caka, govori, onUstavi, onUtisaj, dodatek }: {
  stanje: StanjeLine;
  vrstice: string[];
  caka?: boolean;
  govori?: boolean;
  onUstavi?: () => void;
  onUtisaj?: () => void;
  dodatek?: ReactNode;
}) {
  const barva = stanje === "nedosegljiva" ? "text-[var(--color-signal)]" : "text-[var(--color-moss)]";
  return (
    <div className="lina-odgovor-stanje lina-vrstica-stanja" data-stanje-line={stanje}>
      <div className="flex min-h-10 items-center gap-2">
        <p role="status" aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2">
          <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full bg-current ${barva}`} />
          <span className="truncate">{t(BESEDILO_STANJA[stanje])}</span>
        </p>
        {caka && onUstavi ? (
          <button type="button" className="lina-stanje-gumb lina-stanje-ustavi" onClick={onUstavi} aria-keyshortcuts="Escape">{t("pogovorUstavi")}</button>
        ) : govori && onUtisaj ? (
          <button type="button" className="lina-stanje-gumb" onClick={onUtisaj} aria-keyshortcuts="Escape">{t("glasUtisaj")}</button>
        ) : null}
      </div>
      {dodatek ? <div className="lina-vrstica-stanja-dodatek" data-dodatek-stanja="">{dodatek}</div> : null}
      {vrstice.length ? (
        <ul data-napredek-nalog="true">
          {vrstice.map((v) => <li key={v}>{v}</li>)}
        </ul>
      ) : null}
    </div>
  );
}

function IkonaMikrofon({ konec }: { konec: boolean }) {
  return konec ? (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="currentColor">
      <rect x="7" y="7" width="10" height="10" rx="2.5" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="3" width="6" height="12" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
    </svg>
  );
}

export function kodiraj(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const bralnik = new FileReader();
    bralnik.onerror = () => reject(new Error(t("d2PosnetkaNiBrati")));
    bralnik.onload = () => resolve(String(bralnik.result).split(",")[1] ?? "");
    bralnik.readAsDataURL(blob);
  });
}

// Privzeta naprava (ALSA/PipeWire) na nekaterih računalnikih ne zažene zvoka (NotReadableError),
// konkretne naprave pa delujejo: če privzeta odpove, poskusimo vse vhode (najprej tiste s programsko pretvorbo).
export async function odpriMikrofon(): Promise<MediaStream> {
  const md = navigator.mediaDevices;
  try {
    return await md.getUserMedia({ audio: omejitveMikrofona() });
  } catch (napaka) {
    if (!(napaka instanceof DOMException) || napaka.name !== "NotReadableError") throw napaka;
    const vhodi = (await md.enumerateDevices()).filter((d) => d.kind === "audioinput" && d.deviceId !== "default" && d.deviceId !== "");
    vhodi.sort((a, b) => Number(/software conversions/i.test(b.label)) - Number(/software conversions/i.test(a.label)));
    for (const d of vhodi) {
      try {
        // ista obdelava (NS, AEC, AGC) kot privzeta naprava; prej jo je rezervna pot izgubila
        return await md.getUserMedia({ audio: omejitveMikrofona(d.deviceId) });
      } catch {
        /* naslednja naprava */
      }
    }
    throw napaka;
  }
}

/**
 * ukaz: besedilo iz spodnje ukazne vrstice lupine (poslje se enkrat na id); glas: id zahteve za zacetek snemanja.
 * onPrevzeto: ukaz ali glas je prevzet, lupina ju pozabi (sicer bi se ob vrnitvi na zaslon poslala znova).
 * kompakt: okno za odgovore na Domovu (brez mikrofona, polja in napisov); pokaze samo zadnje vprasanje in odgovor, ko je bilo kaj vprasano.
 */
export function AsistentPanel({
  brain,
  ukaz,
  glas,
  onPrevzeto,
  kompakt,
  onOdpriPogovor,
  pogovorModel,
  izbireModelov,
  onIzberiModel,
  naloge,
  onNaloge,
  cakaVprasanj = 0,
  dodatekStanja,
}: {
  /** Z6: dodatek vrstice stanja nad vnosnim poljem (npr. nadzor zanke upravljanja racunalnika), ko kaj tece. */
  dodatekStanja?: ReactNode;
  /** Pogled Naloge namesto pogovora; določa ga naslov strani (#racunalnik), da povezave in obvestila odprejo pravi pogled. */
  naloge?: boolean;
  onNaloge?: (naloge: boolean) => void;
  /** Vprašanja zunanjih agentov, ki čakajo lastnika (števec ob preklopu Naloge). */
  cakaVprasanj?: number;
  brain: BrainPublic;
  ukaz?: { id: number; besedilo: string } | null;
  glas?: number;
  onPrevzeto?: () => void;
  kompakt?: boolean;
  onOdpriPogovor?: () => void;
  pogovorModel?: { provider: string; model: string } | null;
  izbireModelov?: Array<{ provider: string; model: string }>;
  onIzberiModel?: (vrednost: string) => Promise<void>;
}) {
  const [sporocila, setSporocila] = useState<Sporocilo[]>([]);
  const cakaRef = useRef(false);
  const ustaviRef = useRef<AbortController | null>(null);
  /** F2: prekine klic modela na strezniku, nato se cakanje v brskalniku (odgovor ostane obvestilo v pogovoru). */
  const ustavi = () => { utisaj(); void ustaviPogovorFn().catch(() => undefined); ustaviRef.current?.abort(); };
  // Pregledna povrsina kot pogovorno okno: stranski pregled dneva je privzeto zlozen in na voljo z gumbom na vrhu.
  const [prikaziDanes, setPrikaziDanes] = useState(false);
  // na isti strani se preklaplja med pogovorom in nalogami (vsaka naloga je seja); osnutek sporočila ob preklopu ostane
  const [stanjeSej, setStanjeSej] = useStanjeSej(!kompakt);
  const [nacinLokalni, setNacinLokalni] = useState<"pogovor" | "naloge">("pogovor");
  const nacin = naloge === undefined ? nacinLokalni : naloge ? "naloge" : "pogovor";
  const setNacin = (n: "pogovor" | "naloge") => (onNaloge ? onNaloge(n === "naloge") : setNacinLokalni(n));
  const [izbranaSeja, setIzbranaSeja] = useState<string | null>(null);
  useEffect(() => {
    if (nacin !== "naloge") return;
    // velja tudi za mikrofon, ki se šele odpira: po zagonu se takoj ustavi in posnetek zavrže
    zavrziPosnetek.current = true;
    snemanje.current?.ustavi();
    utisaj(); // skrit pogovor: Lina utihne, mikrofon za prekinjanje se zapre
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nacin]);
  const sejeOrk = sejeIzStanja(stanjeSej);
  const seje = [...sejeOrk, ...useSejeAgentov(!kompakt)];
  const seja = izbranaSeja && sejeOrk.some((s) => s.id === izbranaSeja) ? izbranaSeja : null;
  // rutine, agenti in nastavitve (prej zavihek Računalnik); seja zunanjega agenta odpre njegove ukaze na zavihku Agenti
  const orodja = izbranaSeja === ORODJA ? "rutine" : izbranaSeja?.startsWith(PREDPONA_AGENTA) && seje.some((s) => s.id === izbranaSeja) ? "agenti" : null;
  const [besedilo, setBesedilo] = useState("");
  const [caka, setCaka] = useState(false);
  cakaRef.current = caka;
  // A8: napredek tekocih nalog (cilj, merila z dokazom); lahka poizvedba na 4 s samo ko je zavihek viden
  const [napredek, setNapredek] = useState<string[]>([]);
  // 0.2.46 vidno stanje: »nedosegljiva« samo ob omrezni napaki (strežnik Line ne odgovori), ne ob zavrnitvi zahteve
  const [nedosegljiva, setNedosegljiva] = useState(false);
  const [nedosegljivost] = useState(() => new StevecNedosegljivosti());
  useEffect(() => {
    let zivo = true;
    const preberi = () => {
      if (document.visibilityState !== "visible") return;
      void napredekNalogFn().then((o) => { if (zivo) { setNapredek(Array.isArray(o?.vrstice) ? o.vrstice : []); setNedosegljiva(nedosegljivost.uspeh()); } }).catch((e: unknown) => { if (zivo) setNedosegljiva(nedosegljivost.padec(e instanceof TypeError)); });
    };
    preberi();
    const casovnik = setInterval(preberi, 4000);
    return () => { zivo = false; clearInterval(casovnik); };
  }, []);
  // F2 pretakanje: med cakanjem kratko povprasevanje po osnutku (strezniku ze filtriran; ni odgovor). Ob koncu, napaki ali prekinitvi izgine.
  const [osnutek, setOsnutek] = useState("");
  useEffect(() => {
    if (!caka) { setOsnutek(""); return; }
    let zivo = true;
    // smernice pretakanja: osvezitev na ~100 ms; nova poizvedba sele, ko je prejsnja koncana (pocasna povezava ne nakopici zahtev)
    let vTeku = false;
    const casovnik = setInterval(() => {
      if (vTeku) return;
      vTeku = true;
      void osnutekOdgovoraFn().then((o) => { if (zivo) setOsnutek(o.besedilo); }).catch(() => undefined).finally(() => { vTeku = false; });
    }, 100);
    return () => { zivo = false; clearInterval(casovnik); setOsnutek(""); };
  }, [caka]);
  const [napaka, setNapaka] = useState("");
  // naloga 49: enkratna ponudba sibkejsega modela za zadnje sporocilo (id iz odgovora streznika; nikoli v zgodovini)
  const [sibkejsi, setSibkejsi] = useState<{ id: string; model: string; besedilo: string } | null>(null);
  /** NALOGA-85: dosezena dnevna meja porabe - lastnik odloci z gumbom (nikoli iz besedila pogovora). */
  const [mejaPorabe, setMejaPorabe] = useState(false);
  // S7 »vprasaj«: prosnja za privolitev (kam gre zasebna vsebina) in sporocilo, ki ga po privolitvi posljemo znova
  const [privolitev, setPrivolitev] = useState<{ kam: string; besedilo: string; vnos: boolean } | null>(null);
  const [namig, setNamig] = useState("");
  const [kopiranoCas, setKopiranoCas] = useState<string | null>(null);
  const [hitraOdprta, setHitraOdprta] = useState(false);
  const [hitraVse, setHitraVse] = useState(false);
  const [stanje, setStanje] = useState<StanjeMika>("mirno");
  const [glasOn, setGlasOn] = useState(true);
  const [govori, setGovori] = useState(false);
  const [straza] = useState(strazaGovora);
  const zapriPrekinjanje = useRef<(() => void) | null>(null);
  const [aktivno, setAktivno] = useState(false);
  // zacetek zadnjega dejanja kartice (poslji, mikrofon): ob napaki kartica ne pokaze starejse izmenjave kot odgovora
  const zacetekKartice = useRef("");
  // zaprto kompaktno okno: Lina utihne in mikrofon za prekinjanje se zapre (Grok 15. 12.)
  useEffect(() => {
    if (!kompakt) return;
    if (!aktivno) utisaj();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aktivno]);
  const [priponke, setPriponke] = useState<IzbranaPriponka[]>([]);
  const [vlecenje, setVlecenje] = useState(false);
  const izbirnik = useRef<HTMLInputElement | null>(null);
  const stevecPriponk = useRef(0);
  const konec = useRef<HTMLDivElement | null>(null);
  const polje = useRef<HTMLTextAreaElement | null>(null);
  const zar = useRef<HTMLButtonElement | null>(null);
  const platno = useRef<HTMLCanvasElement | null>(null);
  const snemanje = useRef<{ ustavi: () => void } | null>(null);
  // preklop na Naloge med snemanjem: posnetek se zavrže (pogovor je skrit, govor se ne sme poslati brez pogleda nanj)
  const zavrziPosnetek = useRef(false);
  // N9: en sam zagon mikrofona naenkrat (od odpiranja do rec.onstop)
  const zaklepMikrofona = useRef<Zaklep>({ zaseden: false });
  const zvok = useRef<HTMLAudioElement | null>(null);
  const ziv = useRef(true);

  // NALOGA-58: nedokoncan osnutek prezivi zapiranje Line; po poslanem sporocilu je prazen (zapis ""), »Pozabi« ga izbrise.
  const osnutekNalozen = useRef(false);
  useEffect(() => {
    let zivo = true;
    void naloziSpomin().then((sp) => {
      if (!zivo) return;
      if (sp.osnutek) setBesedilo((prej) => prej || sp.osnutek);
      osnutekNalozen.current = true;
    });
    return () => {
      zivo = false;
    };
  }, []);
  useEffect(() => {
    if (osnutekNalozen.current) zapomniSi({ osnutek: besedilo });
    const el = polje.current;
    if (!kompakt && el) {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
    }
  }, [besedilo, kompakt]);
  useEffect(() => {
    const pozabi = () => setBesedilo("");
    window.addEventListener(DOGODEK_POZABI, pozabi);
    return () => window.removeEventListener(DOGODEK_POZABI, pozabi);
  }, []);

  useEffect(() => {
    ziv.current = true;
    void asistentZgodovinaFn().then(setSporocila).catch(() => setSporocila([]));
    // Lina piše v pogovor tudi sama (izid naloge, opomnik); sveže ne povozi sporočila, ki se še pošilja
    // F5: strezniku poslje podpis zadnje znane zgodovine; ce se ni spremenila, odgovor ne nosi sporocil (spremembe z drugih naprav, tudi urejanje, pridejo)
    let podpis = "";
    const osvezi = setInterval(() => {
      if (document.visibilityState !== "visible" || cakaRef.current) return;
      void zgodovinaZaOsvezitevFn({ data: { podpis } }).then((o) => {
        podpis = o.podpis;
        if (!o.enako && ziv.current && !cakaRef.current) setSporocila(o.zgodovina);
      }).catch(() => undefined);
    }, 4_000);
    try {
      setGlasOn(localStorage.getItem("lina-glas-odgovor") !== "0");
    } catch {
      /* Brez shrambe ostane privzeto vklopljeno. */
    }
    return () => {
      clearInterval(osvezi);
      ziv.current = false;
      straza.prekini();
      snemanje.current?.ustavi();
      zvok.current?.pause();
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);
  // Pregledni pogovor: samodejni pomik na zadnje sporocilo samo, ce je uporabnik ze pri dnu (branja starejsih sporocil ne prekinemo);
  // pomika se samo okno pogovora, ne cela stran.
  const okvirPogovora = useRef<HTMLDivElement | null>(null);
  const priDnu = useRef(true);
  const [pokaziNaDno, setPokaziNaDno] = useState(false);
  const naDno = useCallback((gladko = false) => {
    const el = okvirPogovora.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: gladko && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto" });
    priDnu.current = true;
    setPokaziNaDno(false);
  }, []);
  useEffect(() => {
    const zadnje = sporocila[sporocila.length - 1];
    // lastnikovo novo sporocilo vedno pokaze; Linin odgovor samo, ce je bil uporabnik pri dnu
    if (priDnu.current || zadnje?.vloga === "lastnik") naDno();
    else setPokaziNaDno(true);
  }, [sporocila, caka, naDno]);
  // pretok: rastoci osnutek odgovora drsi okno samo, ce je uporabnik pri dnu (sicer le gumb »na dno«)
  useEffect(() => {
    if (!osnutek) return;
    if (priDnu.current) naDno();
    else setPokaziNaDno(true);
  }, [osnutek, naDno]);
  // vnosno polje raste z besedilom (do ~8 vrstic), nato se pomika
  useEffect(() => {
    const el = polje.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [besedilo]);
  // Domov (ozko okno, stran se pomika): okno odgovora v celoti nad spodnjo vrstico (CSS scroll-margin-bottom), 25. 11. 2026.
  const oknoOdgovora = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (kompakt && aktivno) oknoOdgovora.current?.scrollIntoView({ block: "nearest" });
  }, [kompakt, aktivno, sporocila, caka]);
  const obdelanUkaz = useRef(0);
  useEffect(() => {
    if (ukaz && ukaz.id !== obdelanUkaz.current) {
      obdelanUkaz.current = ukaz.id;
      void poslji(ukaz.besedilo);
      onPrevzeto?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ukaz?.id]);
  const obdelanGlas = useRef(0);
  useEffect(() => {
    if (glas && glas !== obdelanGlas.current) {
      obdelanGlas.current = glas;
      void zacniSnemanje();
      onPrevzeto?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glas]);

  // Esc ustavi cakanje na Lino in njen govor (0.2.46); dialog, ki Esc obdela sam, ima prednost.
  // Z8: poslusalec se veze enkrat; ustavi/utisaj se bereta iz ref (vedno trenutni izris).
  const naEscRef = useRef(() => undefined as void);
  naEscRef.current = () => {
    if (cakaRef.current) ustavi();
    else utisaj();
  };
  useEffect(() => {
    const naEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      // Esc v dialogu zapre dialog (brskalnik ga zapre sele po poslusalcih, zato defaultPrevented tu ne zadostuje)
      if ((e.target as Element | null)?.closest?.("dialog, [role='dialog'], [aria-modal='true']")) return;
      naEscRef.current();
    };
    window.addEventListener("keydown", naEsc);
    return () => window.removeEventListener("keydown", naEsc);
  }, []);
  // meni ⋯ v glavi Pogovora: klik zunaj ga zapre (Escape ga zapre v onKeyDown, preden doseze naEsc)
  const meniRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const naKlik = (e: PointerEvent) => {
      const m = meniRef.current;
      if (m && !m.contains(e.target as Node)) zapriMeni(m);
    };
    document.addEventListener("pointerdown", naKlik);
    return () => document.removeEventListener("pointerdown", naKlik);
  }, []);

  // 0.2.46 prekinjanje z govorom: med Lininim glasovnim odgovorom (samo v glasovnem pogovoru, ki ga je začel uporabnik)
  // poslušamo; neprekinjen govor uporabnika Lino utiša in začne snemanje. Brez mikrofona ostaneta Utišaj in Esc.
  useEffect(() => {
    if (!govori) return;
    let konec = false;
    let okvir = 0;
    let tok: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    const zapri = () => { zapriPrekinjanje.current = null; konec = true; tok?.getTracks().forEach((s) => s.stop()); cancelAnimationFrame(okvir); void ctx?.close().catch(() => undefined); ctx = null; };
    zapriPrekinjanje.current = zapri;
    void (async () => {
      try {
        const t0 = await navigator.mediaDevices.getUserMedia({ audio: omejitveMikrofona() });
        tok = t0;
        if (konec) { t0.getTracks().forEach((s) => s.stop()); return; }
        ctx = new AudioContext();
        const analiza = ctx.createAnalyser();
        analiza.fftSize = 1024;
        ctx.createMediaStreamSource(t0).connect(analiza);
        const zaznava = new ZaznavaGovora(ctx.sampleRate);
        const prekinitev = new PrekinitevGovora(PRAG_PREKINITVE_MS);
        const vzorec = new Float32Array(analiza.fftSize);
        const zanka = (zdaj: number) => {
          if (konec) return;
          analiza.getFloatTimeDomainData(vzorec);
          if (prekinitev.okvir(zaznava.okvir(vzorec, zdaj), zdaj)) { zapri(); utisaj(); void zacniSnemanje(); return; }
          okvir = requestAnimationFrame(zanka);
        };
        okvir = requestAnimationFrame(zanka);
      } catch {
        zapri(); // mikrofon ni na voljo ali priprava zvoka je padla: tok se zapre; Utišaj in Esc delujeta
      }
    })();
    return zapri;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [govori]);

  function utisaj() {
    straza.prekini();
    zapriPrekinjanje.current?.(); // sinhrono, preden zacniSnemanje odpre mikrofon
    zvok.current?.pause();
    zvok.current = null;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setGovori(false);
  }

  async function izgovori(odgovor: string) {
    utisaj();
    const rod = straza.zacni();
    setNamig("");
    try {
      const izid = await govorFn({ data: { besedilo: odgovor } });
      if (!ziv.current || !straza.velja(rod)) return; // utisano med pripravo govora
      if (izid.ok) {
        const el = new Audio(`data:audio/wav;base64,${izid.wavB64}`);
        zvok.current = el;
        el.onended = () => { if (straza.velja(rod)) setGovori(false); };
        el.onerror = () => { if (straza.velja(rod)) setGovori(false); };
        setGovori(true);
        await el.play().catch(() => { if (straza.velja(rod)) setGovori(false); });
        if (!ziv.current || !straza.velja(rod)) el.pause(); // utisano med zagonom predvajanja
        return;
      }
    } catch {
      /* Poskusimo z glasom sistema. */
    }
    if (!ziv.current || !straza.velja(rod)) return;
    if ("speechSynthesis" in window) {
      const glas = window.speechSynthesis.getVoices().find((g) => /^sl/i.test(g.lang));
      if (glas) {
        const u = new SpeechSynthesisUtterance(odgovor);
        u.voice = glas;
        u.lang = glas.lang;
        u.onend = () => { if (straza.velja(rod)) setGovori(false); };
        u.onerror = () => { if (straza.velja(rod)) setGovori(false); };
        setGovori(true);
        window.speechSynthesis.speak(u);
        return;
      }
    }
    setNamig(t("glasBrez"));
  }

  function dodajPriponke(datoteke: FileList | File[] | null) {
    if (!datoteke) return;
    const nove = Array.from(datoteke);
    if (nove.length === 0) return;
    setNapaka("");
    setPriponke((prej) => {
      const vse = [...prej, ...nove.map((datoteka) => ({ id: ++stevecPriponk.current, datoteka }))];
      if (vse.length > NAJVEC_PRIPONK) {
        setNapaka(t("pogovorPrevec"));
        return prej;
      }
      if (vse.reduce((v, p) => v + p.datoteka.size, 0) > NAJVEC_BAJTOV_PRIPONK) {
        setNapaka(t("pogovorPreveliko"));
        return prej;
      }
      return vse;
    });
  }

  /** F4: umakne zadnjo izmenjavo (strezniku shranjena v pogovor-zavrzeno) in jo ali pošlje znova ali da besedilo v polje za urejanje. */
  async function ponovi(urejaj: boolean) {
    if (caka) return;
    setNapaka("");
    const r = await pripraviPonovitevFn({ data: {} }).catch(() => null);
    if (!r) return;
    if (!r.ok) {
      setNapaka(t(r.razlog === "naloga-nastala" ? "pogovorPonoviNaloga" : r.razlog === "priponke" ? "pogovorPonoviPriponke" : "pogovorPonoviOstalo"));
      return;
    }
    setSporocila(r.zgodovina);
    if (urejaj) { setBesedilo(r.besedilo); setNamig(t("pogovorUrediNamig")); return; }
    await poslji(r.besedilo);
  }

  /** »ustavi« v pogovoru: prekine odgovor in pritisne »Ustavi vse« (streznik preveri lastnika); velja tudi, ko Lina se odgovarja. */
  async function ustaviVse(vnos: boolean) {
    ustavi();
    if (vnos) setBesedilo("");
    setNapaka("");
    setNamig("");
    setSibkejsi(null);
    setPrivolitev(null);
    try {
      const stanje = await ukazAvtonomijeFn({ data: { ukaz: { ukaz: "ustavi" } } });
      if (!ziv.current) return;
      // pocisti tudi »Ustavljeno ...« prekinjenega odgovora: velja samo eno sporocilo
      setNapaka(stanje.ustavljeno ? "" : t2("pogUstaviNiUspelo"));
      setNamig(stanje.ustavljeno ? t2("pogUstaviVse") : "");
    } catch (e) {
      if (ziv.current) setNapaka(fault(e));
    }
  }

  async function poslji(vsebina?: string, glasovno = false) {
    const novo = (vsebina ?? besedilo).trim();
    if (jeUkazUstavi(novo)) return ustaviVse(vsebina === undefined);
    // Pri glasovnem ali ukaznem sporocilu (vsebina podana) priponke ostanejo za naslednje vnosno sporocilo.
    const zPriponkami = vsebina === undefined ? priponke : [];
    if ((!novo && zPriponkami.length === 0) || caka) return;
    setAktivno(true);
    zacetekKartice.current = new Date().toISOString();
    setCaka(true);
    setNapaka("");
    setSibkejsi(null);
    setMejaPorabe(false);
    setPrivolitev(null);
    setNamig("");
    const oznaka = zPriponkami.length ? `📎 ${zPriponkami.map((p) => p.datoteka.name).join(", ")}` : "";
    const casPoslano = new Date().toISOString();
    setSporocila((prej) => [...prej, { vloga: "lastnik", besedilo: [novo, oznaka].filter(Boolean).join("\n"), cas: casPoslano }]);
    setBesedilo("");
    if (zPriponkami.length) setPriponke([]);
    try {
      const podatki = zPriponkami.length
        ? await Promise.all(zPriponkami.map(async (p) => ({ ime: p.datoteka.name, mime: p.datoteka.type, podatki: await kodiraj(p.datoteka) })))
        : undefined;
      const idSporocila = crypto.randomUUID().replace(/-/g, "");
      const ctrl = new AbortController();
      ustaviRef.current = ctrl;
      const delo = asistentFn({ data: podatki ? { besedilo: novo, idSporocila, priponke: podatki } : { besedilo: novo, idSporocila } });
      let izid: Awaited<typeof delo>;
      try {
        izid = await zUstavitvijo(delo, ctrl.signal);
      } catch (e) {
        if (e instanceof Ustavljeno) {
          // F2: sporocilo je na strezniku; ko Lina konca, se odgovor zapise v zgodovino, zato ga ob prihodu pokazemo (ce ni vmes novega pošiljanja).
          setNapaka(t("pogovorUstavljeno"));
          void delo.then((r) => { if (ziv.current && !cakaRef.current) setSporocila(r.zgodovina); }).catch(() => undefined);
          return;
        }
        throw e;
      } finally {
        ustaviRef.current = null;
      }
      if (!ziv.current) return;
      setSporocila(izid.zgodovina);
      if (!izid.ok) {
        // NALOGA-85: vprasanje meje je ze v jeziku uporabnika (streznik), ni »napaka streznika«
        setNapaka("mejaPorabe" in izid && izid.mejaPorabe ? izid.sporocilo : sporociloStreznika(izid.sporocilo));
        if ("sibkejsi" in izid && izid.sibkejsi) setSibkejsi({ ...izid.sibkejsi, besedilo: novo });
        if ("mejaPorabe" in izid && izid.mejaPorabe) setMejaPorabe(true);
        if ("privolitev" in izid && izid.privolitev) setPrivolitev({ kam: izid.privolitev.kam, besedilo: novo, vnos: vsebina === undefined });
        // Znanje 22. 11. 2026: ob napaki uporabnikovo besedilo ostane (ne izgine), da lahko samo pritisne Poslji znova.
        if (vsebina === undefined) setBesedilo((prej) => prej || novo);
        // Neuspesno poslane priponke se vrnejo v vrstico, da jih uporabniku ni treba izbrati znova.
        if (zPriponkami.length) setPriponke((prej) => (prej.length ? prej : zPriponkami));
      }
      else {
        // Pogovor je lahko dodal opomnik ali zapisek: pregled dneva in koledar se osvezita.
        window.dispatchEvent(new Event(DOGODEK_KOLEDAR));
        const odgovor = izid.zgodovina[izid.zgodovina.length - 1];
        if (glasovno && glasOn && odgovor?.vloga === "lina") void izgovori(odgovor.besedilo);
      }
    } catch (e) {
      // omrezna ali bralna napaka: neposlano sporocilo ne ostane v pogovoru, besedilo in priponke se vrnejo (kot pri !izid.ok)
      if (ziv.current) {
        setSporocila((prej) => prej.filter((x) => x.cas !== casPoslano));
        if (vsebina === undefined) setBesedilo((prej) => prej || novo);
        if (zPriponkami.length) setPriponke((prej) => (prej.length ? prej : zPriponkami));
      }
      setNapaka(fault(e));
    } finally {
      if (ziv.current) setCaka(false);
    }
  }

  /** Naloga 49: en klik = to eno sporocilo s sibkejsim modelom (streznik ponudbo porabi; brez klika se ne zgodi nic). */
  async function uporabiSibkejsega() {
    const p = sibkejsi;
    if (!p || caka) return;
    setSibkejsi(null);
    setCaka(true);
    setNapaka("");
    try {
      const izid = await asistentSibkejsiFn({ data: { id: p.id } });
      if (!ziv.current) return;
      setSporocila(izid.zgodovina);
      // drugi krog #8: tudi ta pot lahko doseze dnevno mejo - vprasanje z gumbom, ne »napaka streznika«
      const meja = "mejaPorabe" in izid && izid.mejaPorabe === true;
      if (meja) setMejaPorabe(true);
      if (!izid.ok) setNapaka(meja ? izid.sporocilo : sporociloStreznika(izid.sporocilo));
      else setBesedilo((prej) => (prej === p.besedilo ? "" : prej));
    } catch (e) {
      setNapaka(fault(e));
    } finally {
      if (ziv.current) setCaka(false);
    }
  }
  async function nadaljujPoMeji() {
    if (caka) return;
    setMejaPorabe(false);
    try {
      await nadaljujPorabaDanesFn();
      if (!ziv.current) return;
      setNapaka("");
      setNamig(t2("pogMejaNadaljujeno"));
    } catch (e) {
      if (ziv.current) setNapaka(fault(e));
    }
  }
  /** S7 »vprasaj«: en klik = privolitev za ta pogovor (streznik preveri sejo lastnika), nato isto sporocilo znova. */
  async function dovoliZasebno() {
    const p = privolitev;
    if (!p || caka) return;
    setPrivolitev(null);
    try {
      await dovoliZasebnoFn();
      if (!ziv.current) return;
      setNapaka("");
      await (p.vnos ? poslji() : poslji(p.besedilo));
    } catch (e) {
      if (ziv.current) setNapaka(fault(e));
    }
  }
  const gumbPrivolitve = privolitev ? (
    <button type="button" disabled={caka} className="lina-gumb-majhen mt-1" onClick={() => void dovoliZasebno()}>
      {t2("pogDovoliZasebno")} ({privolitev.kam})
    </button>
  ) : null;
  const gumbMeje = mejaPorabe ? (
    <button type="button" disabled={caka} className="lina-gumb-majhen mt-1" onClick={() => void nadaljujPoMeji()}>
      {t2("porNadaljuj")}
    </button>
  ) : null;
  const gumbSibkejsi = sibkejsi ? (
    <button type="button" disabled={caka} className="lina-gumb-majhen mt-1" onClick={() => void uporabiSibkejsega()}>
      {t("pogovorSibkejsi")} ({sibkejsi.model}, {t("pogovorSibkejsiNamig")})
    </button>
  ) : null;

  async function zacniSnemanje() {
    setAktivno(true);
    zacetekKartice.current = new Date().toISOString();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNapaka(t("mikNiPodprt"));
      return;
    }
    utisaj();
    setNapaka("");
    zavrziPosnetek.current = false;
    // Stikalo »Zmanjšanje hrupa« (zvok.json, privzeto vklopljeno): konec govora po zaznavi, odporni na hrup; izklop = stari stalni prag.
    const zmanjsanjeHrupa = nastavitveZvokaFn().then((n) => n.ciscenjeKlicev !== false, () => true);
    // N9: zaklep (drugi zagon se zavrne), preverba priklopa po vsakem await, ob napaki priprave se sledi ustavijo
    const odprto = await odpriSnemanje({
      zaklep: zaklepMikrofona.current,
      odpri: odpriMikrofon,
      nastavitev: zmanjsanjeHrupa,
      ziv: () => ziv.current,
      pripravi: (tok, zmanjsanje) => {
        const ctx = new AudioContext();
        try {
          const zaznava = zmanjsanje ? new ZaznavaGovora(ctx.sampleRate) : null;
          const analiza = ctx.createAnalyser();
          analiza.fftSize = 1024;
          ctx.createMediaStreamSource(tok).connect(analiza);
          const tip = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((x) => MediaRecorder.isTypeSupported(x));
          const rec = new MediaRecorder(tok, tip ? { mimeType: tip } : undefined);
          return { ctx, zaznava, analiza, rec };
        } catch (e) {
          void ctx.close();
          throw e;
        }
      },
    });
    if (!odprto.ok) {
      if (odprto.razlog === "mikrofon" || odprto.razlog === "priprava") setNapaka(t("mikNapaka"));
      return;
    }
    const tok = odprto.tok;
    const { ctx, zaznava, analiza, rec } = odprto.vrednost;
    // F5: stranski pretocni kanal (stikalo na strezniku, privzeto vklopljeno). Takojsnji ukaz se izvede ob premoru,
    // snemanje tece naprej; v prepis gre potem samo govor za ukazom (sicer bi ga asistent izvedel se enkrat). Brez ukaza vse kot doslej.
    let ukazStekel = false;
    const pokaziUkaz = (u: { uspeh: boolean; sporocilo: string }) => {
      if (u.uspeh) setNamig(u.sporocilo);
      else setNapaka(sporociloStreznika(u.sporocilo));
    };
    const pretok = ustvariTok({
      zacni: () => zacniGlasTokFn(),
      poslji: (id, st, pcm) => kosGlasTokaFn({ data: { id, st, pcm } }),
      koncaj: (id) => koncajGlasTokFn({ data: { id } }),
      obIzvedenem: (u) => {
        if (!ziv.current) return;
        ukazStekel = true;
        pokaziUkaz(u);
      },
      // konec po strezniku velja samo ob ukazu ali govoru, ki ga je zaznal tudi vmesnik (udarec in tisina ne odrezeta lastnika)
      obKoncu: () => {
        if (ukazStekel || govoril) ustavi();
      },
    });
    try {
      const zajem = ctx.createScriptProcessor(4096, 1, 1);
      zajem.onaudioprocess = (e) => pretok.dodaj(e.inputBuffer.getChannelData(0), ctx.sampleRate);
      ctx.createMediaStreamSource(tok).connect(zajem);
      zajem.connect(ctx.destination);
    } catch {
      void pretok.ustavi();
    }
    const kosi: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) kosi.push(e.data);
    };
    const zacetek = performance.now();
    const vzorec = new Float32Array(analiza.fftSize);
    const zgodovinaGlasnosti: number[] = Array.from({ length: STOLPCEV }, () => 0);
    let govoril = false;
    // glasnost nad starim pragom: posnetek se ne zavrze kot »nic govora«, tudi ce zaznava govora (zelo glasen hrup) ni sprozila
    let slisno = false;
    let tihoOd = 0;
    let koncano = false;
    let okvir = 0;
    let zadnjiVzorec = 0;
    const mirno = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const risi = (zdaj: number) => {
      analiza.getFloatTimeDomainData(vzorec);
      let vsota = 0;
      for (let i = 0; i < vzorec.length; i++) vsota += vzorec[i] * vzorec[i];
      const raven = Math.sqrt(vsota / vzorec.length);
      if (!mirno) zar.current?.style.setProperty("--glasnost", String(1 + Math.min(raven * 2.4, 0.3)));
      if (zdaj - zadnjiVzorec > 45) {
        zadnjiVzorec = zdaj;
        zgodovinaGlasnosti.push(raven);
        zgodovinaGlasnosti.shift();
      }
      const p = mirno ? null : platno.current;
      const g = p?.getContext("2d");
      if (p && g) {
        const dpr = window.devicePixelRatio || 1;
        const sirina = p.clientWidth;
        const visina = p.clientHeight;
        if (p.width !== Math.round(sirina * dpr)) {
          p.width = Math.round(sirina * dpr);
          p.height = Math.round(visina * dpr);
        }
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, sirina, visina);
        const stil = getComputedStyle(p);
        // barvi vala iz teme (styles.css); brez spremenljivke ostane barva besedila
        const a = stil.getPropertyValue("--color-moss").trim() || stil.color;
        const b = stil.getPropertyValue("--color-brass").trim() || stil.color;
        const korak = sirina / STOLPCEV;
        const zlato = g.createLinearGradient(0, 0, sirina, 0);
        zlato.addColorStop(0, a);
        zlato.addColorStop(1, b);
        g.fillStyle = zlato;
        zgodovinaGlasnosti.forEach((v, i) => {
          const h = Math.max(3, Math.min(visina, v * visina * 7));
          g.beginPath();
          g.roundRect(i * korak + korak * 0.2, (visina - h) / 2, Math.max(2, korak * 0.6), h, 2);
          g.fill();
        });
      }
      if (raven > PRAG_GOVORA_RMS) slisno = true;
      if (zaznava ? zaznava.okvir(vzorec, zdaj) : raven > PRAG_GOVORA_RMS) {
        govoril = true;
        tihoOd = 0;
      } else if (govoril) {
        if (!tihoOd) tihoOd = zdaj;
        if (zdaj - tihoOd > TISINA_PO_GOVORU_MS) return ustavi();
      }
      if (zdaj - zacetek > NAJDALJSI_POSNETEK_MS || (!govoril && zdaj - zacetek > BREZ_GOVORA_MS)) return ustavi();
      okvir = requestAnimationFrame(risi);
    };
    function ustavi() {
      if (koncano) return;
      koncano = true;
      cancelAnimationFrame(okvir);
      if (rec.state !== "inactive") rec.stop();
    }
    rec.onstop = async () => {
      const konecToka = pretok.ustavi();
      tok.getTracks().forEach((s) => s.stop());
      zaklepMikrofona.current.zaseden = false;
      void ctx.close();
      zar.current?.style.removeProperty("--glasnost");
      snemanje.current = null;
      if (!ziv.current) return;
      if (zavrziPosnetek.current) {
        zavrziPosnetek.current = false;
        setStanje("mirno");
        return;
      }
      setStanje("prepisujem");
      const ukaz = await konecToka;
      if (!ziv.current) return;
      if (ukaz) {
        if (!ukazStekel) pokaziUkaz(ukaz);
        // ukaz je zapisan v pogovor kot natipkan: pokazi ga takoj
        void asistentZgodovinaFn().then((z) => { if (ziv.current && !cakaRef.current) setSporocila(z); }).catch(() => undefined);
        if (!ukaz.ostanek) {
          setStanje("mirno");
          return;
        }
      } else if (!govoril && !slisno) {
        setStanje("mirno");
        setNapaka(t("mikNicGovora"));
        return;
      }
      try {
        const blob = ukaz?.ostanek ? new Blob([wav16k(ukaz.ostanek)], { type: "audio/wav" }) : new Blob(kosi, { type: rec.mimeType || "audio/webm" });
        const izid = await prepisFn({ data: { zvok: await kodiraj(blob), mime: blob.type, jezik: jezikVmesnika() } });
        if (!ziv.current) return;
        setStanje("mirno");
        if (!izid.ok) setNapaka(sporociloStreznika(izid.sporocilo));
        else await poslji(izid.besedilo, true);
      } catch (e) {
        if (ziv.current) {
          setStanje("mirno");
          setNapaka(fault(e));
        }
      }
    };
    snemanje.current = { ustavi };
    try {
      rec.start();
    } catch {
      void pretok.ustavi();
      tok.getTracks().forEach((s) => s.stop());
      void ctx.close();
      snemanje.current = null;
      zaklepMikrofona.current.zaseden = false;
      setNapaka(t("mikNapaka"));
      return;
    }
    setStanje("poslusam");
    okvir = requestAnimationFrame(risi);
    if (zavrziPosnetek.current) ustavi();
  }

  function preklopiMikrofon() {
    if (stanje === "poslusam") snemanje.current?.ustavi();
    else if (stanje === "mirno") void zacniSnemanje();
  }

  function nastaviGlas(vklop: boolean) {
    setGlasOn(vklop);
    if (!vklop) utisaj();
    try {
      localStorage.setItem("lina-glas-odgovor", vklop ? "1" : "0");
    } catch {
      /* Izbira velja do zaprtja. */
    }
  }

  const poslusam = stanje === "poslusam";
  const stanjeZdaj = stanjeLine({ nedosegljiva, poslusam, prepisujem: stanje === "prepisujem", govori, caka, izvaja: jeDelo(napredek) });
  const cakajoSeje = seje.filter((s) => s.stanje === "caka").length + cakaVprasanj;
  if (kompakt) {
    if (!aktivno) return null;
    const { vprasanje, odgovor } = vsebinaKartice(sporocila, napaka, zacetekKartice.current);
    return (
      <div ref={oknoOdgovora} className="lina-odgovor" role="region" aria-label={t("pogovorNaslov")} aria-live="polite">
        <div className="lina-odgovor-telo">
          {vprasanje ? <p className="lina-odgovor-vprasanje">{vprasanje}</p> : null}
          {odgovor ? <p className="lina-odgovor-besedilo">{odgovor}</p> : null}
          {caka && osnutek ? (
            <div className="flex items-start gap-3 w-full opacity-70" aria-live="off" data-osnutek="true">
              <div className="flex-1 min-w-0 text-[var(--color-ink)] text-[16px] leading-[1.65] break-words">
                {/* sprotni markdown: nedokoncane oblike (** brez konca, tabela brez locilne vrstice) ostanejo besedilo */}
                <MarkdownMini besedilo={osnutek} />
                <span className="block not-italic text-xs text-[var(--color-moss)] mt-1">{t("pogovorOsnutek")}</span>
              </div>
            </div>
          ) : null}
          {napaka ? <p role="alert" className="lina-odgovor-napaka">{napaka}</p> : null}
          {gumbSibkejsi}
          {gumbPrivolitve}
          {gumbMeje}
          {namig ? <p className="lina-odgovor-stanje">{namig}</p> : null}
        </div>
        <ZnakStanja stanje={stanjeZdaj} vrstice={napredek} caka={caka} govori={govori} onUstavi={ustavi} onUtisaj={utisaj} dodatek={dodatekStanja} />
        <div className="lina-odgovor-gumbi">
          {poslusam ? (
            <button type="button" onClick={preklopiMikrofon}>{t("mikKonec")}</button>
          ) : null}
          {onOdpriPogovor ? (
            <button type="button" onClick={onOdpriPogovor}>{t("d2OdpriPogovor")} ›</button>
          ) : null}
          <button type="button" className="lina-odgovor-zapri" onClick={() => setAktivno(false)} aria-label={t("d2Zapri")} title={t("d2Zapri")}>
            ×
          </button>
        </div>
      </div>
    );
  }
  return (
    <section className="lina-pogovor-okvir flex flex-1 flex-col lg:flex-row h-[calc(100vh-6.25rem)] min-h-[420px] w-full gap-4 overflow-hidden">
      {/* relative na drsnikih: sicer skrito besedilo (sr-only) raztegne celo stran v prazno crnino. Z5: stolpec samo v nacinu Naloge. */}
      {nacin === "naloge" ? (
      <div className="relative flex shrink-0 flex-col gap-4 lg:w-60 lg:overflow-y-auto">
        <PreklopNacina nacin={nacin} onNacin={setNacin} cakajo={cakajoSeje} />
          <>
            <SejeSeznam seje={seje} izbrana={orodja === "rutine" ? ORODJA : orodja ? izbranaSeja : seja} onIzberi={setIzbranaSeja} prva={t2("sejeNova")} onStanje={setStanjeSej} />
            <button type="button" aria-current={orodja === "rutine" ? "page" : undefined} className={`rounded-xl px-3 py-2 text-left text-sm text-[var(--color-moss)] hover:text-[var(--color-ink)] ${orodja === "rutine" ? "bg-[var(--color-surface)] text-[var(--color-ink)]" : ""}`} onClick={() => setIzbranaSeja(ORODJA)}>
              {t2("sejeOrodja")}
            </button>
          </>
      </div>
      ) : null}
      {nacin === "naloge" ? (
        <div className="relative flex flex-1 min-w-0 flex-col overflow-y-auto rounded-2xl bg-[var(--color-sheet)]/90 p-4 sm:p-6">
          {orodja ? (
            <RacunalnikPanel key={izbranaSeja ?? orodja} vNalogah zacetni={orodja} />
          ) : seja ? (
            <OrkestratorKartica samo={seja} onSeja={setIzbranaSeja} sStikali zunanjeStanje={stanjeSej} onStanje={setStanjeSej} />
          ) : (
            <div className="flex flex-col gap-5">
              <OrkestratorKartica brezSeznama brezZunanjeKode zunanjeStanje={stanjeSej} onStanje={setStanjeSej} />
              {/* Z11: en vnosni obrazec na vrhu; Hitra analiza kode in Zunanja koda sta v zavihku Orodja */}
              <VprasanjaAgentaKartica />
            </div>
          )}
        </div>
      ) : null}
      <div className={`${nacin === "naloge" ? "hidden" : "flex"} flex-1 min-w-0 flex-col rounded-2xl bg-[var(--color-sheet)]/90 border border-[var(--color-rule)]/50 px-3 sm:px-5 pt-2.5 pb-3 overflow-hidden`}>
        {/* Vrh pogovora (Z5): ena vrstica - naslov, pika stanja mozganov, preklop Pogovor|Naloge in meni z ostalim */}
        <div className="lina-pogovor-vrh flex items-center justify-between gap-2 pb-2 border-b border-[var(--color-rule)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-base sm:text-lg font-semibold tracking-tight text-[var(--color-ink)] truncate">
              {t("pogovorNaslov")}
            </h2>
            <span
              className={`inline-block h-2 w-2 shrink-0 rounded-full ${brain.nastavljen || brain.vodi ? "bg-[var(--color-moss)]" : "border-2 border-[var(--color-brass)]"}`}
              role="img"
              aria-label={brain.vodi ? `${t2("svetovalecVodi")} ${brain.vodi}` : brain.nastavljen ? `${brain.provider ?? ""} ${brain.model}`.trim() : t("pogovorNepovezano")}
              title={brain.vodi ? `${t2("svetovalecVodi")} ${brain.vodi}` : brain.nastavljen ? `${brain.provider ?? ""} ${brain.model}`.trim() : t("pogovorNepovezano")}
            />
          </div>
          <div className="flex items-center gap-2">
            <PreklopNacina nacin={nacin} onNacin={setNacin} cakajo={cakajoSeje} />
            <details ref={meniRef} className="lina-pogovor-meni relative" onKeyDown={(e) => zapriMeni(e.currentTarget, e)}>
              <summary className="lina2-ikona-gumb list-none" aria-label={t2("pogMeniAria")} title={t2("pogMeniAria")}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
              </summary>
              <div className="lina-pogovor-meni-plosca">
                <PrejsnjiPogovori onNov={() => setSporocila([])} onNadaljuj={setSporocila} />
                {izbireModelov && izbireModelov.length > 1 && onIzberiModel ? (
                  <label className="flex flex-col gap-1 text-xs text-[var(--color-moss)]">
                    {t2("pogModelIzbira")}
                    <select
                      className="lina2-model rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)] px-2.5 py-1 text-sm text-[var(--color-ink)]"
                      value={pogovorModel ? `${pogovorModel.provider}|${pogovorModel.model}` : ""}
                      onChange={(e) => void onIzberiModel(e.target.value)}
                    >
                      <option value="">{t2("pogModelPrivzeti")}</option>
                      {brain.shranjeni?.map((p) => (
                        <optgroup key={p.provider} label={p.provider}>
                          {p.modeli.map((m) => (
                            <option key={m} value={`${p.provider}|${m}`}>
                              {m}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--color-ink)]">
                  <input type="checkbox" checked={glasOn} onChange={(e) => nastaviGlas(e.target.checked)} />
                  <span>{t("glasOdgovor")}</span>
                </label>
                <button
                  type="button"
                  className="lina-gumb-majhen self-start"
                  aria-pressed={prikaziDanes}
                  onClick={() => setPrikaziDanes((p) => !p)}
                  title={prikaziDanes ? t2("pogSkrijPregled") : t2("pogPrikaziPregled")}
                >
                  {prikaziDanes ? t2("pogPolnaSirina") : t2("pogPregledDneva")}
                </button>
              </div>
            </details>
          </div>
        </div>

        {/* Sporocila: zasedejo skoraj celo visino okna, centrirana berljiva sirina */}
        <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={okvirPogovora}
          role="log"
          aria-label={jezikVmesnika() === "en" ? "Conversation with Lina" : "Pogovor z Lino"}
          onScroll={(e) => {
            const el = e.currentTarget;
            const blizu = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            priDnu.current = blizu;
            if (blizu) setPokaziNaDno(false);
          }}
          className={`lina-pogovor relative flex-1 min-h-0 overflow-y-auto px-1 sm:px-4 py-4 motion-safe:scroll-smooth ${vlecenje ? "rounded-xl ring-2 ring-[var(--color-ink)]/30 bg-[var(--color-ink)]/5" : ""}`}
          onDragOver={(e) => {
            if (!Array.from(e.dataTransfer.types).includes("Files")) return;
            e.preventDefault();
            setVlecenje(true);
          }}
          onDragLeave={() => setVlecenje(false)}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            setVlecenje(false);
            dodajPriponke(e.dataTransfer.files);
          }}
        >
          <div className="mx-auto w-full max-w-[42rem] flex flex-col gap-6">
          {vlecenje ? <p className="m-auto text-base font-medium text-[var(--color-moss)] animate-pulse motion-reduce:animate-none">{t("pogovorSpusti")}</p> : null}
          {sporocila.length === 0 ? (
            <div className="m-auto flex max-w-lg flex-col items-center gap-3 text-center py-12">
              <div className="w-14 h-14 rounded-full border border-[var(--color-ink)]/30 bg-[var(--color-surface)] flex items-center justify-center shadow-lg">
                <img src="/lina/lina-ikona.webp" alt="Lina" className="w-11 h-11 rounded-full object-cover" />
              </div>
              <p className="text-base font-medium text-[var(--color-ink)]">{t("pogovorPrazno")}</p>
              <p className="text-xs text-[var(--color-moss)] leading-relaxed">{t("pogovorNamig")}</p>
              <p className="text-xs text-[var(--color-moss)]/80">{t2("pogPraznoNamig")}</p>
            </div>
          ) : null}

          {sporocila.map((s, i) =>
            s.vloga === "lastnik" ? (
              <div key={`${s.cas}-${i}`} className="flex flex-col items-end w-full group">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-[var(--color-rule)]/80 bg-[var(--color-surface)] px-4 py-2.5 text-[14.5px] sm:text-[15px] leading-relaxed text-[var(--color-ink)] shadow-sm break-words select-text">
                  <span className="whitespace-pre-wrap">{s.besedilo}</span>
                </div>
                <div className="lina-pogovor-akcije mt-1 mr-1 opacity-0 [@media(hover:none)]:opacity-100 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-2 text-[13px] text-[var(--color-moss)]">
                  <span>{casSporocila(s.cas)}</span>
                  {i === sporocila.map((x) => x.vloga).lastIndexOf("lastnik") && !caka ? (
                    <button type="button" className="rounded-md px-1.5 py-0.5 text-[var(--color-moss)] hover:text-[var(--color-ink)]" onClick={() => void ponovi(true)}>{t("pogovorUredi")}</button>
                  ) : null}
                  <button
                    type="button"
                    className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-all ${
                      kopiranoCas === s.cas ? "text-[var(--color-ink)] font-medium" : "text-[var(--color-moss)] hover:text-[var(--color-ink)]"
                    }`}
                    onClick={async () => {
                      const uspeh = await kopirajBesedilo(s.besedilo);
                      if (uspeh) {
                        setKopiranoCas(s.cas);
                        setNamig(t("pogovorKopirano"));
                        setTimeout(() => {
                          setKopiranoCas((trenutno) => (trenutno === s.cas ? null : trenutno));
                        }, 2500);
                      }
                    }}
                    title={t("pogovorKopiraj")}
                  >
                    {kopiranoCas === s.cas ? (
                      <>
                        <svg className="w-3 h-3 text-[var(--color-ink)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                        <span className="text-[var(--color-ink)]">{t("pogovorKopirano")}</span>
                      </>
                    ) : (
                      <>
                        <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
                        <span>{t("pogovorKopiraj")}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div key={`${s.cas}-${i}`} className="flex items-start gap-3 w-full group">
                <div className="w-7 h-7 rounded-full border border-[var(--color-ink)]/40 shrink-0 bg-[var(--color-surface)] overflow-hidden mt-0.5">
                  <img src="/lina/lina-ikona.webp" alt="Lina" className="w-full h-full object-cover" />
                </div>
                <div className="flex-1 min-w-0 text-[var(--color-ink)] text-[16px] leading-[1.65] break-words space-y-2 select-text">
                  <div className="flex items-center gap-2 text-xs text-[var(--color-moss)]">
                    <span className="font-semibold text-[var(--color-moss)]">Lina</span>
                    {casSporocila(s.cas) ? <span>· {casSporocila(s.cas)}</span> : null}
                    {oznakaMozganov(s.mozgani) ? <span className="truncate">· {oznakaMozganov(s.mozgani)}</span> : null}
                  </div>
                  <div className="break-words"><MarkdownMini besedilo={s.besedilo} /></div>
                  <div className="lina-pogovor-akcije pt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-moss)]">
                    <button
                      type="button"
                      className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-xs transition-all ${
                        kopiranoCas === s.cas
                          ? "bg-[var(--color-moss)]/15 text-[var(--color-ink)] font-medium"
                          : "hover:bg-[var(--color-surface)] text-[var(--color-moss)] hover:text-[var(--color-ink)]"
                      }`}
                      onClick={async () => {
                        const uspeh = await kopirajBesedilo(s.besedilo);
                        if (uspeh) {
                          setKopiranoCas(s.cas);
                          setNamig(t("pogovorKopirano"));
                          setTimeout(() => {
                            setKopiranoCas((trenutno) => (trenutno === s.cas ? null : trenutno));
                          }, 2500);
                        }
                      }}
                      title={kopiranoCas === s.cas ? t("pogovorKopirano") : t("pogovorKopiraj")}
                    >
                      {kopiranoCas === s.cas ? (
                        <>
                          <svg className="w-3.5 h-3.5 text-[var(--color-ink)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                          <span className="text-[var(--color-ink)] font-medium">{t("pogovorKopirano")}</span>
                        </>
                      ) : (
                        <>
                          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
                          <span>{t("pogovorKopiraj")}</span>
                        </>
                      )}
                    </button>
                    {i === sporocila.length - 1 && !caka && s.cakaPotrditev !== true ? (
                      <button type="button" className="rounded-md px-1.5 py-0.5 text-[var(--color-moss)] hover:text-[var(--color-ink)]" onClick={() => void ponovi(false)}>{t("pogovorPonovi")}</button>
                    ) : null}
                    {i === sporocila.length - 1 && !caka && s.vloga === "lina" && ukazIzPonudbeNaloge(s.besedilo) ? (
                      <button type="button" className="rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)] hover:bg-[var(--color-sheet)] text-[var(--color-ink)] px-2.5 py-1 text-xs" data-zazeni-nalogo="true" onClick={() => void poslji(ukazIzPonudbeNaloge(s.besedilo)!)}>{t("pogovorZazeniNalogo")}</button>
                    ) : null}
                    {i === sporocila.length - 1 && !caka && (
                      s.cakaPotrditev === true ||
                      s.besedilo.endsWith(sl.paketKlepetVprasanje) ||
                      s.besedilo.endsWith(en.paketKlepetVprasanje) ||
                      jePonudbaPotrditve(s.besedilo)
                    ) ? (
                      <div className="flex items-center gap-1.5">
                        {/* dejanje MCP potrdi samo izrecna fraza iz vprasanja, ne klik */}
                        {jeVprasanjeMcp(s.besedilo) ? null : (
                          <button
                            type="button"
                            className="flex items-center gap-1 rounded-lg bg-[var(--color-ink-fill)] hover:opacity-95 text-[var(--lina2-na-polnilu)] font-medium px-3 py-1 text-xs shadow-sm transition-all"
                            onClick={() => void poslji("da")}
                          >
                            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                            <span>{t("paketPotrdi")}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="flex items-center gap-1 rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)] hover:bg-[var(--color-sheet)] text-[var(--color-moss)] px-2.5 py-1 text-xs transition-colors"
                          onClick={() => void poslji("ne")}
                        >
                          <span>{t2("splPreklici")}</span>
                        </button>
                      </div>
                    ) : null}
                    {s.besedilo.length > 400 || sporocila[i - 1]?.besedilo.includes("📎") ? (
                      <button
                        type="button"
                        className="flex items-center gap-1 rounded-md px-2 py-0.5 text-xs text-[var(--color-moss)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)] transition-colors"
                        onClick={() => shraniKotDatoteko(s.besedilo, s.cas)}
                      >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>
                        <span>{t("pogovorShrani")}</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ),
          )}

          {caka && osnutek ? (
            <div className="flex items-start gap-3 w-full opacity-70" aria-live="off" data-osnutek="true">
              <div className="flex-1 min-w-0 text-[var(--color-ink)] text-[16px] leading-[1.65] break-words">
                <MarkdownMini besedilo={osnutek} />
                <span className="block not-italic text-xs text-[var(--color-moss)] mt-1">{t("pogovorOsnutek")}</span>
              </div>
            </div>
          ) : null}
          <div ref={konec} />
          </div>
        </div>
        {pokaziNaDno ? (
          <button
            type="button"
            onClick={() => naDno(true)}
            className="lina-pogovor-akcije absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-[var(--color-ink)]/60 bg-[var(--color-surface)] px-3.5 py-1 text-xs font-medium text-[var(--color-ink)] shadow-lg hover:bg-[var(--color-sheet)]"
          >
            {t2("pogNaDno")}
          </button>
        ) : null}
        </div>

        {/* Spodnje kompaktno vnosno okno po zgledu preglednih klepetalnih oken */}
        <div className="mx-auto w-full max-w-[42rem] shrink-0 pt-2">
          <ZnakStanja stanje={stanjeZdaj} vrstice={napredek} caka={caka} govori={govori} onUstavi={ustavi} onUtisaj={utisaj} dodatek={dodatekStanja} />
          {napaka ? <p role="alert" className="mb-1.5 text-xs sm:text-sm text-[var(--color-signal)] px-1">{napaka}</p> : null}
          {gumbSibkejsi ? <div className="mb-1.5 px-1">{gumbSibkejsi}</div> : null}
          {gumbPrivolitve ? <div className="mb-1.5 px-1">{gumbPrivolitve}</div> : null}
          {gumbMeje ? <div className="mb-1.5 px-1">{gumbMeje}</div> : null}
          {namig ? <p className="mb-1.5 text-xs text-[var(--color-brass)] px-1">{namig}</p> : null}

          <form
            className="flex flex-col gap-1.5 rounded-2xl border border-[var(--color-rule)] bg-[var(--color-surface)]/95 backdrop-blur-md px-3.5 py-2.5 shadow-lg focus-within:border-[var(--color-ink)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-ink)]"
            onSubmit={(event) => {
              event.preventDefault();
              void poslji();
            }}
          >
            {priponke.length ? (
              <ul className="lina-pogovor-orodja flex flex-wrap gap-1.5 pb-1" aria-label={t("pogovorPrilozi")}>
                {priponke.map((p) => (
                  <li key={p.id} className="flex items-center gap-1 rounded-full border border-[var(--color-rule)] bg-[var(--color-sheet)] py-0.5 pl-2.5 pr-1 text-xs text-[var(--color-ink)]">
                    <span className="max-w-48 truncate">📎 {p.datoteka.name}</span>
                    <button
                      type="button"
                      className="rounded-full px-1.5 py-0.5 hover:bg-[var(--color-rule)]"
                      aria-label={`${t("pogovorOdstraniPriponko")}: ${p.datoteka.name}`}
                      title={t("pogovorOdstraniPriponko")}
                      onClick={() => setPriponke((prej) => prej.filter((x) => x.id !== p.id))}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {hitraOdprta ? (
              <div className="lina-pogovor-orodja flex flex-wrap gap-1.5 pb-1.5 max-h-28 overflow-y-auto border-b border-[var(--color-rule)]/30" aria-label={jezikVmesnika() === "en" ? "Quick actions" : "Hitra dejanja"}>
                {(jezikVmesnika() === "en"
                  ? [
                      { oznaka: "Daily summary", vnos: "Prepare a short summary of today (calendar, notes, and answered calls)." },
                      { oznaka: "Agent status", vnos: "Check which agents are ready and the status of tasks." },
                      { oznaka: "Autonomous task", vnos: "Write a TypeScript module with node:test tests: " },
                      { oznaka: "Working copy", vnos: "Create an isolated working copy of project " },
                      { oznaka: "Learn (graph)", vnos: "Teach me step by step (measure first, knowledge graph): " },
                      { oznaka: "Multi-model", vnos: "Give me a second opinion (multi-model collaboration): " },
                      { oznaka: "Deep Research", vnos: "Deep research with primary sources: " },
                      { oznaka: "n8n workflow", vnos: "Design a multi-step n8n workflow in one step: " },
                      { oznaka: "UI micro-interactions", vnos: "Design UI micro-interactions and all 6 states for: " },
                      { oznaka: "Release pipeline (1-click)", vnos: "Run release pipeline (CodeRabbit, CI, build package, and install): " },
                    ]
                  : [
                      { oznaka: "Povzetek dneva", vnos: "Pripravi kratek povzetek današnjega dne (koledar, zapiski in sprejeti klici)." },
                      { oznaka: "Stanje agentov", vnos: "Preveri, kateri agenti so pripravljeni in kakšno je stanje nalog." },
                      { oznaka: "Samostojna naloga", vnos: "Napiši program in ga preizkusi: " },
                      { oznaka: "Delovna kopija", vnos: "Ustvari samostojno delovno kopijo projekta " },
                      { oznaka: "Učenje (graf)", vnos: "Nauči me korak za korakom (najprej izmeri moje znanje, graf znanja): " },
                      { oznaka: "Sodelovanje modelov", vnos: "Preveri z drugim modelom (sodelovanje modelov): " },
                      { oznaka: "Globoko raziskovanje", vnos: "Globoko razišči primarne vire za: " },
                      { oznaka: "n8n tok", vnos: "Pripravi več-stopenjsko n8n avtomatizacijo v enem koraku za: " },
                      { oznaka: "UI mikro-interakcije", vnos: "Načrtuj mikro-interakcije in vseh 6 stanj vmesnika za: " },
                      { oznaka: "Cevovod izdaje (1 klik)", vnos: "Poženi cevovod izdaje (CodeRabbit, CI, paket in namestitev): " },
                    ]
                ).flatMap((h, i) =>
                  // Z5: vidna so tri (povzetek dneva, zadnji klici, koledar); ostala ostanejo za gumbom »Več dejanj«
                  i === 0
                    ? [h, { oznaka: t2("pogHitroKlici"), vnos: t2("pogHitroKliciVnos") }, { oznaka: t2("pogHitroKoledar"), vnos: t2("pogHitroKoledarVnos") }]
                    : hitraVse ? [h] : [],
                ).map((h) => (
                  <button
                    key={h.oznaka}
                    type="button"
                    disabled={caka}
                    onClick={() => {
                      setBesedilo((prej) => (prej.trim() ? `${prej.trimEnd()} ${h.vnos}` : h.vnos)); // F7: osnutek se ne prepise
                      setHitraOdprta(false);
                      polje.current?.focus();
                    }}
                    className="rounded-full border border-[var(--color-rule)] bg-[var(--color-sheet)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-ink)] transition-colors hover:border-[var(--color-ink)] disabled:opacity-50"
                  >
                    {h.oznaka}
                  </button>
                ))}
                <button type="button" aria-expanded={hitraVse} onClick={() => setHitraVse((x) => !x)} className="rounded-full px-2.5 py-0.5 text-xs text-[var(--color-moss)] underline underline-offset-2 hover:text-[var(--color-ink)]">
                  {hitraVse ? t2("pogHitroManj") : t2("pogHitroVec")}
                </button>
              </div>
            ) : null}

            <div className="relative w-full">
              <textarea
                ref={polje}
                value={besedilo}
                rows={1}
                maxLength={90_000}
                aria-label={t("pogovorPolje")}
                aria-keyshortcuts={ARIA_BLIZNJICA_UKAZA}
                data-ukazno-polje=""
                placeholder={t2("pogPoljeNamig")}
                onChange={(event) => setBesedilo(event.target.value)}
                onPaste={(event) => {
                  // F8: slika iz odlozisca (Ctrl+V) postane priponka; navadno besedilo se prilepi kot doslej
                  const slike = Array.from(event.clipboardData.files).filter((f) => f.type.startsWith("image/"));
                  if (slike.length) { event.preventDefault(); dodajPriponke(slike); }
                }}
                onKeyDown={(event) => {
                  // F8: Enter med sestavljanjem znakov (IME: japonscina, kitajscina) potrdi znak, ne poslje sporocila
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void poslji();
                  }
                }}
                className="w-full max-h-[180px] resize-none overflow-y-auto bg-transparent px-1 py-1 text-[14.5px] sm:text-[15px] leading-relaxed text-[var(--color-ink)] placeholder:text-[var(--color-moss)] focus-visible:outline-none"
              />
              {besedilo.length > 80_000 ? <span className="absolute bottom-0 right-2 text-[13px] text-[var(--color-moss)]" aria-live="polite">{besedilo.length}/90000</span> : null}
              {poslusam || stanje === "prepisujem" ? (
                <div className="absolute inset-0 flex flex-col justify-center gap-0.5 rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3">
                  <canvas ref={platno} className="h-7 w-full" aria-hidden="true" />
                  <span className="text-[13px] text-[var(--color-moss)]" role="status">{poslusam ? t("mikPoslusam") : t("mikPrepisujem")}</span>
                </div>
              ) : null}
            </div>

            <div className="lina-pogovor-orodja flex items-center justify-between gap-2 pt-0.5">
              <div className="flex items-center gap-1.5">
                <input
                  ref={izbirnik}
                  type="file"
                  multiple
                  accept={SPREJME_PRIPONKE}
                  className="hidden"
                  onChange={(e) => {
                    dodajPriponke(e.target.files);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  className="shrink-0 rounded-full border border-[var(--color-rule)]/60 bg-[var(--color-sheet)]/60 px-2 py-1 text-[var(--color-moss)] hover:text-[var(--color-ink)] hover:bg-[var(--color-sheet)] transition-colors"
                  aria-label={t("pogovorPrilozi")}
                  title={t("pogovorPrilozi")}
                  disabled={caka}
                  onClick={() => izbirnik.current?.click()}
                >
                  <IkonaSponka />
                </button>
                <button
                  type="button"
                  aria-expanded={hitraOdprta}
                  onClick={() => setHitraOdprta((x) => !x)}
                  className={`rounded-full px-2.5 py-1 text-xs transition-colors ${hitraOdprta ? "bg-[var(--color-ink)]/15 text-[var(--color-ink)]" : "text-[var(--color-moss)] hover:text-[var(--color-ink)]"}`}
                >
                  {jezikVmesnika() === "en" ? (hitraOdprta ? "Hide quick actions ▴" : "Quick actions ▾") : (hitraOdprta ? "Skrij hitra dejanja ▴" : "Hitra dejanja ▾")}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  ref={zar}
                  type="button"
                  className="zar zar-kompakt shrink-0"
                  data-stanje={stanje}
                  aria-pressed={poslusam}
                  aria-label={poslusam ? t("mikKonec") : t("mikZacni")}
                  title={poslusam ? t("mikKonec") : t("mikZacni")}
                  disabled={stanje === "prepisujem" || caka}
                  onClick={preklopiMikrofon}
                >
                  <IkonaMikrofon konec={poslusam} />
                </button>
                <button
                  type="submit"
                  disabled={caka || (!besedilo.trim() && priponke.length === 0)}
                  className="lina-poslji-pogovor rounded-full bg-[var(--color-ink-fill)] px-4 py-1.5 text-sm font-medium text-[var(--lina2-na-polnilu)] shadow-sm hover:opacity-95 disabled:opacity-40 flex items-center gap-1.5"
                >
                  <span>{t("pogovorPosli")}</span>
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14M12 5l7 7-7 7" /></svg>
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>

      {/* Stranski pregled dneva (privzeto skrit, na voljo z gumbom) */}
      {prikaziDanes ? (
        <div className="relative w-72 xl:w-80 shrink-0 flex flex-col overflow-y-auto">
          <DanesPregled
            osveziPopravke={sporocila.length}
            onPredlog={(b) => {
              setBesedilo((prej) => (prej.trim() ? `${prej.trimEnd()} ${b}` : b)); // F7: osnutek se ne prepise
              polje.current?.focus();
            }}
          />
        </div>
      ) : null}
    </section>
  );
}

/** Skupni viri za »Danes«: zapisi koledarja, osvezitev na minuto in ob dogodku koledarja; uporabljata ga polni pregled in kartica. */
function useDanes() {
  const [napaka, setNapaka] = useState("");
  const [zapisi, setZapisi] = useState<ZapisKoledar[] | null>(null);
  const [zdaj, setZdaj] = useState<Date | null>(null);
  const osvezi = useCallback(() => {
    setZdaj(vLjubljani(new Date()));
    void koledarSeznamFn().then(setZapisi).catch(() => setZapisi([]));
  }, []);
  useEffect(() => {
    osvezi();
    window.addEventListener(DOGODEK_KOLEDAR, osvezi);
    const casovnik = setInterval(osvezi, 60_000);
    return () => {
      window.removeEventListener(DOGODEK_KOLEDAR, osvezi);
      clearInterval(casovnik);
    };
  }, [osvezi]);

  const pregled = zdaj && zapisi ? pregledDneva(zapisi, zdaj) : null;
  const vrstice = pregled ? [...pregled.dogodki, ...pregled.opomniki].sort((a, b) => (a.cas ?? "").localeCompare(b.cas ?? "")) : [];

  async function opravljeno(id: string) {
    setNapaka("");
    try {
      await koledarSpremeniFn({ data: { id, opravljeno: true } });
      window.dispatchEvent(new Event(DOGODEK_KOLEDAR));
    } catch (e) {
      setNapaka(fault(e));
    }
  }
  return { zdaj, pregled, vrstice, opravljeno, napaka };
}

export function DanesPregled({ onPredlog, osveziPopravke }: { onPredlog: (besedilo: string) => void; osveziPopravke?: number }) {
  const { zdaj, pregled, vrstice, opravljeno, napaka } = useDanes();

  return (
    <aside className="flex min-w-0 flex-col gap-6 rounded-3xl bg-[var(--color-sheet)] p-5 sm:p-6" aria-label={t("danesNaslov")}>
      <div>
        <h3 className="display text-2xl">{t("danesNaslov")}</h3>
        <p className="mt-1 text-sm text-[var(--color-moss)]">{zdaj ? datumDanes(zdaj) : " "}</p>
        {napaka ? <p role="alert" className="mt-2 text-sm text-[var(--color-signal)]">{napaka}</p> : null}
        {pregled && vrstice.length === 0 && pregled.zamujeno.length === 0 ? <p className="mt-4 text-sm text-[var(--color-brass)]">{t("danesPrazno")}</p> : null}
        {vrstice.length > 0 ? (
          <ul className="mt-4 divide-y divide-[var(--color-rule)]">
            {vrstice.map((z) => (
              <li key={z.id} className="flex items-start gap-3 py-2.5">
                <span className="w-12 shrink-0 pt-0.5 text-sm tabular-nums text-[var(--color-brass)]">{uraBesedilo(z.cas)}</span>
                <span className="min-w-0 flex-1 text-sm">{z.naslov}</span>
                <button type="button" onClick={() => void opravljeno(z.id)} aria-label={`${t("danesOpravi")}: ${z.naslov}`} title={t("danesOpravi")} className="lina-kljukica shrink-0" />
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {pregled && pregled.zamujeno.length > 0 ? (
        <div>
          <h4 className="text-sm font-semibold text-[var(--color-signal)]">{t("danesZamujeno")}</h4>
          <ul className="mt-2 divide-y divide-[var(--color-rule)]">
            {pregled.zamujeno.map((z) => (
              <li key={z.id} className="flex items-start gap-3 py-2.5">
                <span className="min-w-0 flex-1 text-sm">
                  {z.naslov}
                  <span className="block text-xs text-[var(--color-brass)]">{(() => { const d = razberiCas(z.cas); return d ? `${datumDanes(d)}, ${uraBesedilo(z.cas)}` : ""; })()}</span>
                </span>
                <button type="button" onClick={() => void opravljeno(z.id)} aria-label={`${t("danesOpravi")}: ${z.naslov}`} title={t("danesOpravi")} className="lina-kljukica shrink-0" />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {pregled && pregled.zapiski.length > 0 ? (
        <div>
          <h4 className="text-sm font-semibold">{t("danesZapiski")}</h4>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-sm marker:text-[var(--color-brass)]">
            {pregled.zapiski.slice(0, 5).map((z) => (
              <li key={z.id}>{z.naslov}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div>
        <h4 className="text-sm font-semibold">{t("predlogiNaslov")}</h4>
        <div className="mt-2 flex flex-wrap gap-2">
          {[t("predlog1"), t("predlog2"), t("predlog3")].map((p) => (
            <button key={p} type="button" onClick={() => onPredlog(p)} className="lina-predlog">
              {p}
            </button>
          ))}
        </div>
      </div>

      <UcenjePopravkovKartica osveziZnak={osveziPopravke} />
      <UcenjeIzkusenjKartica />
    </aside>
  );
}

/** Kompaktna kartica »Danes« za zacetni zaslon (skica lastnika 21. 11. 2026): prvi dogodki in opomniki dneva iz istih virov kot polni pregled. */
export function DanesKartica({ onVec }: { onVec: () => void }) {
  const { zdaj, pregled, vrstice } = useDanes();
  const prikaz = vrstice.slice(0, 4);
  return (
    <aside className="lina-karta" aria-label={t("danesNaslov")}>
      <h3 className="lina-karta-naslov">
        <span>{t("danesNaslov")}</span>
        <button type="button" className="lina-karta-vec" onClick={onVec}>
          {t("d2Vec")} ›
        </button>
      </h3>
      <p className="lina-karta-datum">{zdaj ? datumDanes(zdaj) : " "}</p>
      {prikaz.length > 0 ? (
        <ul className="lina-danes-seznam">
          {prikaz.map((z) => (
            <li key={z.id}>
              <span className="lina-pika-dogodka" aria-hidden="true" />
              <span className="tabular-nums">{uraBesedilo(z.cas)}</span>
              <span className="lina-danes-naslov">{z.naslov}</span>
            </li>
          ))}
        </ul>
      ) : pregled ? (
        <p className="lina-karta-prazno">{t("danesPrazno")}</p>
      ) : null}
      {pregled && pregled.zamujeno.length > 0 ? (
        <p className="lina-karta-zamujeno">
          {t("danesZamujeno")}: {pregled.zamujeno.length}
        </p>
      ) : null}
    </aside>
  );
}

/** Opomniki v ozadju: ob casu pokaze sistemsko obvestilo in pasico v oknu; deluje, dokler je program zagnan (tudi v pladnju). */
export function OpomnikiVOzadju() {
  const [opozorila, setOpozorila] = useState<ZapisKoledar[]>([]);
  const [napakaOpozorila, setNapakaOpozorila] = useState("");
  useEffect(() => {
    let ziv = true;
    try {
      if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission();
    } catch {
      /* Pasica v oknu deluje tudi brez sistemskih obvestil. */
    }
    async function preveri() {
      try {
        const zapisi = await koledarSeznamFn();
        const zdaj = Date.now();
        const dospeli = zapisi.filter((z) => !z.opravljeno && !z.obvesceno && z.vrsta !== "zapisek" && z.cas && (razberiCas(z.cas)?.getTime() ?? Infinity) <= zdaj);
        if (!ziv || dospeli.length === 0) return;
        // Enotna odlocitev obvestil (22. 11. 2026): pasica v oknu ostane vedno, sistemsko obvestilo samo, ce odlocitev rece da
        // (ne moti, ure miru, raven za opomnike). Brez nastavitev veljajo privzete.
        const nastavitve = await nastavitveObvestilFn().catch(() => PRIVZETE_NASTAVITVE_OBVESTIL);
        for (const z of dospeli) {
          await koledarSpremeniFn({ data: { id: z.id, obvesceno: true } });
          // Opomnik, ki je zamudil ze vec kot 6 ur (program je bil ugasnjen), se ne razglasi na novo: ostane viden v pregledu kot zamujen.
          if (zdaj - (razberiCas(z.cas)?.getTime() ?? 0) > 6 * 3600 * 1000) continue;
          setOpozorila((prej) => [...prej, z]);
          try {
            const odl = odlociObvestilo(
              { vrsta: "opomnik", neposredno: true, casMs: razberiCas(z.cas)?.getTime() ?? zdaj, besedilo: z.naslov },
              nastavitve,
              { racunalnikAktiven: true, telefonPovezan: false, uraLokalno: new Date().getHours() },
            );
            if (odl.poslji && "Notification" in window && Notification.permission === "granted") new Notification(t("opozoriloNaslov"), { body: `${uraBesedilo(z.cas)} ${z.naslov}` });
          } catch {
            /* Pasica v oknu je dovolj. */
          }
        }
        window.dispatchEvent(new Event(DOGODEK_KOLEDAR));
      } catch {
        /* Brez prijave ali strežnika ni opomnikov. */
      }
    }
    void preveri();
    const casovnik = setInterval(() => void preveri(), 20_000);
    return () => {
      ziv = false;
      clearInterval(casovnik);
    };
  }, []);

  if (opozorila.length === 0) return null;
  return (
    <div className="fixed bottom-5 right-5 z-50 flex w-[min(24rem,calc(100vw-2.5rem))] flex-col gap-3" role="status" aria-live="polite">
      {napakaOpozorila ? <p role="alert" className="rounded-2xl bg-[var(--color-sheet)] p-3 text-sm text-[var(--color-signal)] shadow-lg">{napakaOpozorila}</p> : null}
      {opozorila.map((z) => (
        <div key={z.id} className="lina-opozorilo rounded-2xl bg-[var(--color-sheet)] p-4 shadow-lg">
          <p className="text-xs text-[var(--color-brass)]">{t("opozoriloNaslov")}, {uraBesedilo(z.cas)}</p>
          <p className="mt-1 text-sm">{z.naslov}</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="rounded-full bg-[var(--color-ink-fill)] px-4 py-1.5 text-xs text-[var(--lina2-na-polnilu)]"
              onClick={async () => {
                setNapakaOpozorila("");
                try {
                  await koledarSpremeniFn({ data: { id: z.id, opravljeno: true } });
                  setOpozorila((prej) => prej.filter((p) => p.id !== z.id));
                  window.dispatchEvent(new Event(DOGODEK_KOLEDAR));
                } catch (e) {
                  setNapakaOpozorila(fault(e));
                }
              }}
            >
              {t("koledarOpravljeno")}
            </button>
            <button type="button" className="rounded-full border border-[var(--color-rule)] px-4 py-1.5 text-xs" onClick={() => setOpozorila((prej) => prej.filter((p) => p.id !== z.id))}>
              {t("opozoriloZapri")}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
