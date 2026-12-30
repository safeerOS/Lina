import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { vsebinaKartice } from "./kartica-odgovora.ts";
import { ARIA_BLIZNJICA_UKAZA, zapriMeni } from "./bliznjica-ukaza.ts";
import { Ustavljeno, zUstavitvijo } from "../../lib/lina/ustavi-cakanje.ts";
import { strazaGovora } from "./straza-govora.ts";
import { PrekinitevGovora, StevecNedosegljivosti, jeDelo, stanjeLine, type StanjeLine } from "./stanje-line.ts";
import { en, jezikVmesnika, sl, sporociloNapake, sporociloStreznika, t } from "@/lib/lina/besedila.ts";
import { SPREJME_PRIPONKE, sprejmePriponko } from "./sprejem-priponk.ts";
import { jeUkazUstavi } from "./ukaz-ustavi.ts";
import { stanjeDela, stanjeVrstice, type StanjeDela } from "./stanje-dela.ts";
import { stanjeKoledarja } from "./domov-povzetek.ts";
import { ZnackaStanja } from "./znacka-stanja.tsx";
import { kamSSporocilom, korakVrste, obnoviVrsto, ponoviIskanjeOsnutka, shraniVrsto, type RazlogZadrzanja, type VVrsti } from "./vrsta-sporocila.ts";
import { obEscUstavi } from "./esc-ustavi.ts";
import { kamSPrepisom, obvestiloPrepisa, klikMikrofonaDoka, izvediEsc, dodajVPolje, poGlasovnemOdgovoru, poPraznemKrogu, poTakojsnjemUkazu, smeNaMirno, smeSnemati, zZaznavoGovora } from "./zanka-poslusanja.ts";
import { smePotrditi } from "./pozornost.ts";
import { asistentFn, glasovniPogovorFn, ukazAvtonomijeFn, napredekNalogFn, osnutekOdgovoraFn, zgodovinaZaOsvezitevFn, ustaviPogovorFn, pripraviPonovitevFn, asistentSibkejsiFn, dovoliZasebnoFn, nadaljujPorabaDanesFn, asistentZgodovinaFn, govorFn, koledarSeznamFn, koledarSpremeniFn, nastavitveObvestilFn, nastavitveZvokaFn, prepisFn, zacniGlasTokFn, kosGlasTokaFn, koncajGlasTokFn } from "@/lib/lina/functions.ts";
import { ustvariTok } from "./glas-tok-odjemalec.ts";
import { wav16k } from "@/lib/lina/glas-tok.ts";
import { PRAG_GOVORA_RMS, ZaznavaGovora, omejitveMikrofona, smePoslusatiNaprej, krogZanke } from "@/lib/lina/zvok-mikrofon.ts";
import { PRIVZETE_NASTAVITVE_OBVESTIL, odlociObvestilo } from "@/lib/lina/obvestila-odlocitev.ts";
import { pregledDneva, razberiCas, uraBesedilo, type ZapisKoledar } from "@/lib/lina/koledar.ts";
import type { BrainPublic } from "@/lib/lina/types.ts";
import { datumDanes, vLjubljani } from "@/lib/lina/ui-videz.ts";
import { UcenjePopravkovKartica } from "./ucenje-popravkov-kartica.tsx";
import { UcenjeIzkusenjKartica } from "./ucenje-izkusenj-kartica.tsx";
import { odpriSnemanje, type Zaklep } from "./odpiranje-mikrofona.ts";
import { kopirajBesedilo } from "@/lib/lina/odlozisca.ts";
import { oznakaMozganov } from "./izbira-mozganov.tsx";
import { NAJDALJSI_OSNUTEK } from "@/lib/lina/spomin-vmesnika.ts";
import { naloziSpomin, zapomniSi } from "./spomin.ts";
import { t2, type Beseda2 } from "./besedila.ts";
import { vstavi } from "@/lib/lina/ui-videz.ts";
import { sejaZaOdpri, sejeIzStanja } from "@/lib/lina/seje.ts";
import { stavekDejanja } from "@/lib/lina/stavek-dejanja.ts";
import { odpriVir } from "./kaj-potrebuje-tebe.tsx";
import { pokaziKartico } from "./obvestila-vprasanj.ts";
import { OrkestratorKartica } from "./orkestrator-kartica.tsx";
import { PreklopNacina, SejeSeznam, useStanjeSej } from "./seje.tsx";
import { PrejsnjiPogovori } from "./prejsnji-pogovori.tsx";
import { MarkdownMini } from "./markdown-mini.tsx";
import { ViriSporocila, type VirSporocila } from "./viri-sporocila.tsx";
import { jePonudbaPotrditve, jeVprasanjeMcp } from "@/lib/lina/ponudba-potrditve.ts";
import { kratekCiljGumba, ukazIzPonudbeNaloge, zadnjeLastnikovo } from "@/lib/lina/ponudba-naloge.ts";
import { PREDPONA_AGENTA, RacunalnikPanel, VprasanjaAgentaKartica, useSejeAgentov } from "./racunalnik.tsx";

/** U1: odprta seja nalog v spominu vmesnika (filtri), da jo Lina po posodobitvi znova odpre. */
const SPOMIN_SEJE = "pogovor.seja";
let sejaObnovljena = false;
/** Izbira v stolpcu sej, ki ni seja: rutine, agenti in nastavitve. */
const ORODJA = "orodja";

/** Prva stran programa: pogovor z Lino (tipkanje ali govor) in pregled dneva. Videz: styles.css (.zar, .lina-*). */
export const DOGODEK_KOLEDAR = "lina-koledar";

function fault(cause: unknown): string {
  return sporociloNapake(cause);
}

type Sporocilo = { vloga: "lastnik" | "lina"; besedilo: string; cas: string; mozgani?: unknown; cakaPotrditev?: true; viri?: VirSporocila[]; brezPreverjenihVirov?: true };
type IzbranaPriponka = { id: number; datoteka: File };
/** Iste meje kot pripraviPriponke na strezniku (priponke.ts); tu samo, da uporabnik napako vidi takoj. */
const NAJVEC_PRIPONK = 5;
const NAJVEC_BAJTOV_PRIPONK = 15 * 1024 * 1024;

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
const KLJUC_NEPREKINJENO = "lina-poslusaj-neprekinjeno";
const STOLPCEV = 56;
const RAZLOG_VRSTE: Record<RazlogZadrzanja, Beseda2> = { potrditev: "vrstaZadrzanaPotrditev", neuspelo: "vrstaZadrzanaNeuspelo", prenos: "vrstaZadrzanaPrenos", napaka: "vrstaZadrzanaNapaka" };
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

/** Dodatek k enotnemu stanju: kaj natanko Lina pocne z glasom ali zakaj je nedosegljiva (ni drugo stanje). */
function podrobnoStanje(stanje: StanjeLine): string | undefined {
  return stanje === "poslusam" || stanje === "prepisujem" || stanje === "govorim" || stanje === "nedosegljiva" ? t(BESEDILO_STANJA[stanje]) : undefined;
}

/**
 * 0.2.46: eno vidno stanje Line; pri delu tudi kaj izvaja, ob koncu dokaz (vrstice napredka streznika).
 * Z6 (posvet zasnove 19. 12. 2026): ena vrstica stanja nad vnosnim poljem; Ustavi ali Utisaj je vedno na istem mestu (desno).
 * `dodatek`: prostor za nadzor zanke upravljanja racunalnika, ko tece (vklopi ga lupina).
 */
function ZnakStanja({ stanje, dela, ustavljeno, vrstice, caka, govori, onUstavi, onUtisaj, dodatek }: {
  stanje: StanjeLine;
  /** enotno stanje (stanje-dela.ts): ena ikona, beseda in barva */
  dela: StanjeDela;
  ustavljeno?: boolean;
  vrstice: string[];
  caka?: boolean;
  govori?: boolean;
  onUstavi?: () => void;
  onUtisaj?: () => void;
  dodatek?: ReactNode;
}) {
  return (
    <div className="lina-odgovor-stanje lina-vrstica-stanja" data-stanje-line={stanje}>
      <div className="flex min-h-10 items-center gap-2">
        <p role="status" aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2">
          <ZnackaStanja stanje={dela} podrobno={podrobnoStanje(stanje)} />
        </p>
        {caka && onUstavi ? (
          <button type="button" className="lina-stanje-gumb lina-stanje-ustavi" onClick={onUstavi} aria-keyshortcuts="Escape">{t("pogovorUstavi")}</button>
        ) : govori && onUtisaj ? (
          <button type="button" className="lina-stanje-gumb" onClick={onUtisaj} aria-keyshortcuts="Escape">{t("glasUtisaj")}</button>
        ) : null}
      </div>
      {ustavljeno ? <p data-ustavljeno="">{t2("sdUstavljenoVrstica")}</p> : null}
      {/* tabIndex -1: dok sem pripelje fokus, ko nadzor caka potrditev (dok.tsx MESTO_ODLOCITVE) */}
      {dodatek ? <div className="lina-vrstica-stanja-dodatek" data-dodatek-stanja="" tabIndex={-1}>{dodatek}</div> : null}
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
  novaNaloga,
  onPrevzeto,
  onGlasStanje,
  kompakt,
  onOdpriPogovor,
  pogovorModel,
  izbireModelov,
  onIzberiModel,
  naloge,
  onNaloge,
  cakaVprasanj = 0,
  dodatekStanja,
  vnos,
  pozornost,
  onOdpri,
  onPrepis,
  sejeStanje,
  odpriSejo = 0,
  onSejaOdprta,
  odpriVprasanjeId = "",
  odpriVprasanjeCas = 0,
  onVprasanjeOdprto,
}: {
  /** stanje nalog, ki ga okvir ze bere (dok); brez njega ga plosca bere sama */
  sejeStanje?: ReturnType<typeof useStanjeSej>;
  /** C5: zahteva (cas klika »Odpri«), naj se odpre seja, ki caka lastnika; `onSejaOdprta` jo porabi */
  odpriSejo?: number;
  onSejaOdprta?: () => void;
  /** Skok z obvestila: ID vprasanja in cas klika; sejaZaOdpri se tedaj ne uporabi, da kartica TEGA vprasanja ostane vidna. */
  odpriVprasanjeId?: string;
  odpriVprasanjeCas?: number;
  onVprasanjeOdprto?: () => void;
  /** Domov (kompakt): prepis, ki se ne poslje sam, gre v ukazno vrstico okvirja (tam je vnosno polje) */
  onPrepis?: (besedilo: string) => void;
  /** stanje mikrofona za dok v glavi */
  onGlasStanje?: (s: "mirno" | "poslusam" | "prepisujem") => void;
  /** Domov (kompakt): vnosna vrstica je del okna pogovora (lastnik 20. 12. 2026) */
  vnos?: ReactNode;
  /** Domov (kompakt): plosca pod oknom dobi podatke, ki jih pogovor ze bere (brez druge poizvedbe) */
  pozornost?: (s: { vrstice: string[]; potrditev: { besedilo: string; samoFraza: boolean } | null; onPotrdi: (da: boolean, prikazano: string) => void }) => ReactNode;
  onOdpri?: (stran: string) => void;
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
  /** Id klika »Nova naloga« v meniju: odprta seja se zapre, da je viden prazen obrazec. */
  novaNaloga?: number;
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
  const idKlepeta = useId();
  // na isti strani se preklaplja med pogovorom in nalogami (vsaka naloga je seja); osnutek sporočila ob preklopu ostane
  const lastnoStanje = useStanjeSej(!kompakt && !sejeStanje);
  const [stanjeSej, setStanjeSej] = sejeStanje ?? lastnoStanje;
  const [nacinLokalni, setNacinLokalni] = useState<"pogovor" | "naloge">("pogovor");
  const nacin = naloge === undefined ? nacinLokalni : naloge ? "naloge" : "pogovor";
  const setNacin = (n: "pogovor" | "naloge") => (onNaloge ? onNaloge(n === "naloge") : setNacinLokalni(n));
  // ref: zanka poslusanja tece na zaprtjih starega izrisa (onended, onstop), nacin pa mora biti trenuten
  const nacinRef = useRef(nacin);
  nacinRef.current = nacin;
  const [izbranaSeja, setIzbranaSeja] = useState<string | null>(null);
  useEffect(() => {
    if (!kompakt && osnutekNalozen.current) zapomniSi({ filtri: { [SPOMIN_SEJE]: izbranaSeja ?? "" } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [izbranaSeja]);
  useEffect(() => {
    if (novaNaloga) setIzbranaSeja(null);
  }, [novaNaloga]);
  // C5: po prvem branju stanja izbere sejo, ki caka; fokus dobi njeno vprasanje, sicer kartica vprasanj zunanjih agentov
  const [fokusSeje, setFokusSeje] = useState("");
  const [fokusAgenta, setFokusAgenta] = useState(0);
  const [fokusAgentaId, setFokusAgentaId] = useState("");
  useEffect(() => {
    if (!odpriVprasanjeCas) return;
    // skok z obvestila ima prednost pred sejo, ki caka: lastnik je kliknil TO vprasanje
    setIzbranaSeja(null);
    setFokusAgentaId(odpriVprasanjeId);
    setFokusAgenta(odpriVprasanjeCas);
    onVprasanjeOdprto?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- samo nova zahteva skoka
  }, [odpriVprasanjeCas]);
  useEffect(() => {
    if (!odpriSejo || !stanjeSej) return;
    if (odpriVprasanjeCas) return;
    const cilj = sejaZaOdpri(stanjeSej, cakaVprasanj);
    setIzbranaSeja(cilj?.seja ?? null);
    if (cilj) setFokusSeje(cilj.fokus);
    else setFokusAgenta(odpriSejo);
    onSejaOdprta?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- samo nova zahteva ali prvo branje stanja
  }, [odpriSejo, stanjeSej === null]);
  useEffect(() => {
    if (!fokusSeje) return;
    const e = document.getElementById(fokusSeje);
    if (e) pokaziKartico(e);
    setFokusSeje("");
  }, [fokusSeje]);
  useEffect(() => {
    if (nacin !== "naloge") return;
    // velja tudi za mikrofon, ki se šele odpira: po zagonu se takoj ustavi in posnetek zavrže
    zavrziPosnetek.current = true;
    naprejPoOdgovoru.current = false;
    snemanje.current?.ustavi();
    utisaj(); // skrit pogovor: Lina utihne, mikrofon za prekinjanje se zapre
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nacin]);
  const sejeOrk = sejeIzStanja(stanjeSej, (orodje, predogled) => stavekDejanja(orodje, predogled, jezikVmesnika()));
  const seje = [...sejeOrk, ...useSejeAgentov(!kompakt)];
  const seja = izbranaSeja && sejeOrk.some((s) => s.id === izbranaSeja) ? izbranaSeja : null;
  // rutine, agenti in nastavitve (prej zavihek Računalnik); seja zunanjega agenta odpre njegove ukaze na zavihku Agenti
  const orodja = izbranaSeja === ORODJA ? "rutine" : izbranaSeja?.startsWith(PREDPONA_AGENTA) && seje.some((s) => s.id === izbranaSeja) ? "agenti" : null;
  const [besedilo, setBesedilo] = useState("");
  const [caka, setCaka] = useState(false);
  cakaRef.current = caka;
  // pregled 20. 12. 2026: najvec eno sporocilo caka na konec odgovora (novo zamenja prejsnje); vOzadju = po »Ustavi« klic na strezniku se tece
  // vrsta zivi v skupni shrambi (vrsta-sporocila.ts), da »Odpri pogovor« med odgovorom sporocila ne izgubi; nova plosca jo dobi zadrzano
  const [vVrsti, setVVrstiStanje] = useState<VVrsti | null>(obnoviVrsto);
  const nastaviVrsto = (v: VVrsti | null) => { shraniVrsto(v); setVVrstiStanje(v); };
  /** zadnje posiljanje ni uspelo (zavrnitev ali izjema): vrsta se ne poslje sama, napaka in ponudbe ostanejo */
  const zadnjeNeuspelo = useRef(false);
  const [vOzadju, setVOzadju] = useState(false);
  const vOzadjuRef = useRef(false);
  const umikam = useRef(false);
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
  const stevecPosiljanj = useRef(0);
  // »Nadaljuj v pogovoru« med odgovorom: odgovor tece v klicu prejsnje plosce (Domov). Nova plosca ob odprtju vprasa po osnutku;
  // ce ga streznik ima, ga kaze naprej, in ko izgine (odgovor koncan), takoj prebere zgodovino (ne caka 4 s).
  const [tujeDelo, setTujeDelo] = useState(false);
  const tujeDeloRef = useRef(false);
  tujeDeloRef.current = tujeDelo;
  // za ponavljanje iskanja osnutka: ali je zgodovina ze prebrana in cigavo je zadnje sporocilo
  const zgodovinaNalozena = useRef(false);
  const zadnjaVloga = useRef<string | undefined>(undefined);
  zadnjaVloga.current = sporocila[sporocila.length - 1]?.vloga;
  useEffect(() => {
    if (!caka) { if (!tujeDelo) setOsnutek(""); return; }
    setTujeDelo(false);
    let zivo = true;
    // smernice pretakanja: osvezitev na ~100 ms; nova poizvedba sele, ko je prejsnja koncana (pocasna povezava ne nakopici zahtev)
    let vTeku = false;
    const casovnik = setInterval(() => {
      if (vTeku) return;
      vTeku = true;
      void osnutekOdgovoraFn().then((o) => { if (zivo) setOsnutek(o.besedilo); }).catch(() => undefined).finally(() => { vTeku = false; });
    }, 100);
    return () => { zivo = false; clearInterval(casovnik); setOsnutek(""); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tujeDelo se bere samo ob spremembi cakanja; njegov pretok vodi ucinek spodaj
  }, [caka]);
  useEffect(() => {
    let zivo = true;
    let poskusov = 0;
    let casovnik: ReturnType<typeof setTimeout> | undefined;
    // dokler Lina ni izpisala znaka, osnutka ni: en sam poskus je odgovor prejsnje plosce zgresil (pregled delte 20. 12. 2026)
    const poskusi = () => void osnutekOdgovoraFn().then((o) => {
      if (!zivo || cakaRef.current) return;
      if (o.besedilo) { setOsnutek(o.besedilo); setTujeDelo(true); return; }
      if (ponoviIskanjeOsnutka({ poskusov: ++poskusov, zgodovinaNalozena: zgodovinaNalozena.current, zadnjaVloga: zadnjaVloga.current })) casovnik = setTimeout(poskusi, 300);
    }).catch(() => undefined);
    poskusi();
    return () => { zivo = false; clearTimeout(casovnik); };
  }, []);
  useEffect(() => {
    if (!tujeDelo || caka) return;
    let zivo = true;
    let vTeku = false;
    const casovnik = setInterval(() => {
      if (vTeku) return;
      vTeku = true;
      void osnutekOdgovoraFn().then((o) => {
        if (!zivo) return;
        if (o.besedilo) return setOsnutek(o.besedilo);
        setTujeDelo(false);
        setOsnutek("");
        const posiljanj = stevecPosiljanj.current;
        void asistentZgodovinaFn().then((z) => { if (zivo && posiljanj === stevecPosiljanj.current && !cakaRef.current) setSporocila(z); }).catch(() => undefined);
      }).catch(() => undefined).finally(() => { vTeku = false; });
    }, 300);
    return () => { zivo = false; clearInterval(casovnik); };
  }, [tujeDelo, caka]);
  const [napaka, setNapaka] = useState("");
  // lastnik 20. 12. 2026: »Ustavljeno« je stanje (stanje-dela.ts), ne rdeca napaka ob piki »Pripravljena«
  const [ustavljeno, setUstavljeno] = useState(false);
  // naloga 49: enkratna ponudba sibkejsega modela za zadnje sporocilo (id iz odgovora streznika; nikoli v zgodovini)
  const [sibkejsi, setSibkejsi] = useState<{ id: string; model: string; besedilo: string } | null>(null);
  /** NALOGA-85: dosezena dnevna meja porabe - lastnik odloci z gumbom (nikoli iz besedila pogovora). */
  const [mejaPorabe, setMejaPorabe] = useState(false);
  // S7 »vprasaj«: prosnja za privolitev (kam gre zasebna vsebina) in sporocilo, ki ga po privolitvi posljemo znova
  const [privolitev, setPrivolitev] = useState<{ kam: string; besedilo: string; vnos: boolean } | null>(null);
  const [namig, setNamig] = useState("");
  // G2: kaj Lina slisi med govorom; samo prikaz (ne poslje se in ne gre v zapis), zunaj zivega obmocja
  const [delni, setDelni] = useState("");
  const [kopiranoCas, setKopiranoCas] = useState<string | null>(null);
  const [hitraOdprta, setHitraOdprta] = useState(false);
  const [hitraVse, setHitraVse] = useState(false);
  const [stanje, setStanje] = useState<StanjeMika>("mirno");
  // ref: Esc in skritje okna tecejo v enkrat vezanih poslusalcih
  const stanjeRef = useRef(stanje);
  stanjeRef.current = stanje;
  // dok v glavi kaze stanje mikrofona te plosce; ob zaprtju plosce je spet »mirno«
  useEffect(() => {
    onGlasStanje?.(stanje);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onGlasStanje je setState starsa (stabilen); javlja se samo sprememba stanja
  }, [stanje]);
  useEffect(() => () => onGlasStanje?.("mirno"), []); // eslint-disable-line react-hooks/exhaustive-deps -- samo ob zaprtju plosce
  const [glasOn, setGlasOn] = useState(true);
  // ref: poslji v zanki poslusanja je iz starega izrisa, izklop »Glasni odgovori« mora veljati takoj
  const glasOnRef = useRef(true);
  glasOnRef.current = glasOn;
  const [neprekinjeno, setNeprekinjeno] = useState(false);
  const neprekinjenoRef = useRef(false);
  /** zanka poslusanja: ali se je tekoci posnetek zacel brez klika lastnika (zanka ali prekinitev govora z glasom; Esc in skrito okno ga zavrzeta), koliko je bilo zaporednih praznih, in ali po odgovoru brez glasu poslusamo naprej */
  const samodejniPosnetek = useRef(false);
  const prazniKrogi = useRef(0);
  const naprejPoOdgovoru = useRef(false);
  /** posnetek je ustavil lastnik (dok, gumb): prazen samodejni posnetek potem konca zanko, ne odpre mikrofona znova */
  const rocnoUstavljeno = useRef(false);
  /** prepisuje se posnetek brez klika lastnika (zanka, prekinitev z glasom); Esc ali skrito okno ga zavrze: prepis se ne poslje in ne gre v polje */
  const prepisBrezKlika = useRef(false);
  const zavrziPrepis = useRef(false);
  /** caka potrditveno vprasanje (ref: zaprtje rec.onstop ima vrednost starega izrisa) */
  const cakaNateRef = useRef(false);
  useEffect(() => {
    // sele ko cakanje res pade (setCaka(false) tece v finally po odgovoru): prej bi smePoslusatiNaprej videl »zasedeno«
    if (caka || !naprejPoOdgovoru.current) return;
    naprejPoOdgovoru.current = false;
    poslusajNaprej();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poslusajNaprej bere samo refe; sprozi ga izkljucno padec cakanja
  }, [caka]);
  useEffect(() => {
    // okno se skrije: samodejni posnetek se ustavi in ZAVRZE, zanka se konca (rocno narekovanje ostane, kot doslej)
    const obSkritju = () => {
      if (document.visibilityState !== "hidden") return;
      naprejPoOdgovoru.current = false;
      if (samodejniPosnetek.current && zaklepMikrofona.current.zaseden) {
        zavrziPosnetek.current = true;
        snemanje.current?.ustavi();
      } else if (stanjeRef.current === "prepisujem" && prepisBrezKlika.current) zavrziPrepis.current = true;
    };
    document.addEventListener("visibilitychange", obSkritju);
    return () => document.removeEventListener("visibilitychange", obSkritju);
  }, []);
  const [govori, setGovori] = useState(false);
  // U1: dokler mikrofon ali govor dela, streznik ve, da glasovni pogovor tece (posodobitev ga ne prekine)
  const glasDela = stanje !== "mirno" || govori;
  useEffect(() => {
    if (!glasDela) return;
    const javi = () => void glasovniPogovorFn().catch(() => undefined);
    javi();
    const utrip = setInterval(javi, 15_000);
    return () => clearInterval(utrip);
  }, [glasDela]);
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
  // Obnovljenega besedila ne zapise nazaj: ni nov vpis, druga stran iste Line pa ga je medtem morda pozabila ali pisala naprej.
  const obnovljen = useRef<string | null>(null);
  useEffect(() => {
    let zivo = true;
    void naloziSpomin().then((sp) => {
      if (!zivo) return;
      osnutekNalozen.current = true;
      if (polje.current?.value) zapomniSi({ osnutek: polje.current.value }); // vpisano med nalaganjem
      else if (sp.osnutek) {
        obnovljen.current = sp.osnutek;
        setBesedilo((prej) => prej || sp.osnutek);
      }
      // U1: samo po posodobitvi Line se enkrat odpre ista seja nalog; »Nova naloga« ima prednost
      if (!kompakt && !sejaObnovljena) {
        sejaObnovljena = true;
        if (!novaNaloga && sp.poPosodobitvi) setIzbranaSeja((prej) => prej ?? (sp.filtri[SPOMIN_SEJE] || null));
      }
    });
    return () => {
      zivo = false;
    };
  }, []);
  useEffect(() => {
    if (osnutekNalozen.current && besedilo !== obnovljen.current) {
      obnovljen.current = null;
      zapomniSi({ osnutek: besedilo });
    }
    const el = polje.current;
    if (!kompakt && el) {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
    }
  }, [besedilo, kompakt]);

  useEffect(() => {
    ziv.current = true;
    void asistentZgodovinaFn().then(setSporocila).catch(() => setSporocila([])).finally(() => { zgodovinaNalozena.current = true; });
    // Lina piše v pogovor tudi sama (izid naloge, opomnik); sveže ne povozi sporočila, ki se še pošilja
    // F5: strezniku poslje podpis zadnje znane zgodovine; ce se ni spremenila, odgovor ne nosi sporocil (spremembe z drugih naprav, tudi urejanje, pridejo)
    let podpis = "";
    const osvezi = setInterval(() => {
      if (document.visibilityState !== "visible" || cakaRef.current) return;
      setVVrstiStanje((v) => v ?? obnoviVrsto()); // neuspelo sporocilo plosce, ki je medtem zaprta
      // odgovor branja, ki je zacelo PRED posiljanjem, ne nosi novega sporocila: ce je vmes steklo posiljanje (tudi ze koncano), ga zavrzemo
      const posiljanj = stevecPosiljanj.current;
      void zgodovinaZaOsvezitevFn({ data: { podpis } }).then((o) => {
        if (posiljanj !== stevecPosiljanj.current || cakaRef.current) return; // podpis ostane star: naslednje branje prinese sveze stanje
        podpis = o.podpis;
        if (!o.enako && ziv.current) setSporocila(o.zgodovina);
      }).catch(() => undefined);
    }, 4_000);
    try {
      setGlasOn(localStorage.getItem("lina-glas-odgovor") !== "0");
      neprekinjenoRef.current = localStorage.getItem(KLJUC_NEPREKINJENO) === "1";
      setNeprekinjeno(neprekinjenoRef.current);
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
  // okno sporocil se skrci ali zraste (visje vnosno polje, nadzor zanke, velikost okna): kdor je bil pri dnu, ostane pri dnu
  useEffect(() => {
    const el = okvirPogovora.current;
    if (!el) return;
    const o = new ResizeObserver(() => { if (priDnu.current) el.scrollTo({ top: el.scrollHeight, behavior: "instant" }); });
    o.observe(el);
    return () => o.disconnect();
  }, []);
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
      // prevzeto samo, ko je sporocilo res poslano ali v vrsti (sicer ga lupina obdrzi)
      if (sprejmi(ukaz.besedilo)) onPrevzeto?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ukaz?.id]);
  const obdelanGlas = useRef(0);
  useEffect(() => {
    if (glas && glas !== obdelanGlas.current) {
      obdelanGlas.current = glas;
      // dok: klik preklaplja (drugi klik konca poslusanje in poslje)
      // med prepisovanjem prejsnjega posnetka klik ne zacne novega
      const klik = klikMikrofonaDoka({ snema: snemanje.current !== null, stanje });
      if (klik === "ustavi") {
        rocnoUstavljeno.current = true;
        snemanje.current?.ustavi();
      } else if (klik === "zacni") void zacniSnemanje();
      onPrevzeto?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glas]);

  // En Esc ustavi vse (pregled delte 3, 20. 12. 2026): poslusalec tipke in vrstni red med deli strani sta v esc-ustavi.ts (dialog, IME
  // in Esc, ki ga je obdelal kdo drug, tam ne ustavijo nicesar); kaj ustavi ta plosca, doloci korakiEsc (zanka-poslusanja.ts).
  // Z8: prijava se veze enkrat; dejanje se bere iz ref (vedno trenutni izris).
  const naEscRef = useRef(() => undefined as void);
  /** Posnetek brez klika lastnika (zanka ali prekinitev govora z glasom), tudi ko se mikrofon sele odpira: Esc ga ZAVRZE (ne poslje) in zanko konca. */
  function zavrziSamodejniPosnetek(): boolean {
    if (!samodejniPosnetek.current || !zaklepMikrofona.current.zaseden) return false;
    zavrziPosnetek.current = true;
    naprejPoOdgovoru.current = false;
    snemanje.current?.ustavi();
    setNamig(t2("mikZankaUstavljena"));
    return true;
  }
  naEscRef.current = () => izvediEsc(
    { brezKlika: samodejniPosnetek.current, mikrofon: zaklepMikrofona.current.zaseden, prepisujeBrezKlika: stanjeRef.current === "prepisujem" && prepisBrezKlika.current, caka: cakaRef.current, vVrsti: vVrsti !== null },
    {
      koncajZanko: () => { naprejPoOdgovoru.current = false; }, // zanka poslusanja se po Esc ne nadaljuje, tudi ko odgovor se pride
      zavrziPosnetek: zavrziSamodejniPosnetek,
      zavrziPrepis: () => { zavrziPrepis.current = true; }, // rec.onstop ga po cakanju zavrze in napove
      zavrziVrsto: () => nastaviVrsto(null), // kot »Ustavi vse«: sporocilo v vrsti se po prekinjenem odgovoru ne poslje samo
      ustaviOdgovor: ustavi,
      utisaj,
    },
  );
  useEffect(() => obEscUstavi("pogovor", () => naEscRef.current()), []);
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
          if (prekinitev.okvir(zaznava.okvir(vzorec, zdaj), zdaj)) { zapri(); utisaj(); void zacniSnemanje("prekinitev"); return; }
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

  /** Po odgovoru na glasovno sporocilo: poslusaj naprej (stikalo), nikoli v skritem oknu ali zaprti plosci. */
  function poslusajNaprej() {
    if (smePoslusatiNaprej({ neprekinjeno: neprekinjenoRef.current, okno: document.visibilityState, odprto: ziv.current && smeSnemati(nacinRef.current), zasedeno: cakaRef.current })) void zacniSnemanje(true);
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
        el.onended = () => { if (straza.velja(rod)) { setGovori(false); poslusajNaprej(); } };
        // govor ne uspe: besedilni odgovor je viden, zanka poslusanja tece naprej (drugi klic zavrne zaklep mikrofona)
        el.onerror = () => { if (straza.velja(rod)) { setGovori(false); poslusajNaprej(); } };
        setGovori(true);
        await el.play().catch(() => { if (straza.velja(rod)) { setGovori(false); poslusajNaprej(); } });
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
        u.onend = () => { if (straza.velja(rod)) { setGovori(false); poslusajNaprej(); } };
        u.onerror = () => { if (straza.velja(rod)) { setGovori(false); poslusajNaprej(); } };
        setGovori(true);
        window.speechSynthesis.speak(u);
        return;
      }
    }
    setNamig(t("glasBrez"));
    poslusajNaprej();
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

  /** Vnos na strani Pogovor: med odgovorom gre besedilo v isto vrsto enega sporocila (prej je ostalo v polju); priponke pocakajo v polju. */
  function oddajVnos() {
    if ((cakaRef.current || vOzadjuRef.current || tujeDeloRef.current) && priponke.length === 0) {
      if (sprejmi(besedilo)) setBesedilo("");
    } else void poslji();
  }

  /** Sporocilo iz ukazne vrstice ali prepisa govora: poslje takoj ali da v vrsto (med odgovorom). Vrne, ali je prevzeto. */
  function sprejmi(vsebina: string, glasovno = false): boolean {
    const kam = kamSSporocilom(vsebina, cakaRef.current || vOzadjuRef.current || tujeDeloRef.current);
    if (kam === "nic") return false;
    if (kam === "vrsta") {
      setAktivno(true);
      nastaviVrsto({ besedilo: vsebina.trim(), glasovno });
    } else void poslji(vsebina, glasovno);
    return true;
  }

  /** F4: umakne zadnjo izmenjavo (strezniku shranjena v pogovor-zavrzeno) in jo ali pošlje znova ali da besedilo v polje za urejanje. */
  async function ponovi(urejaj: boolean) {
    // zaklep pred awaitom: drugi klik ali klik, dokler ustavljeni klic na strezniku se tece, bi umaknil STAREJSO izmenjavo
    if (umikam.current || cakaRef.current || vOzadjuRef.current || tujeDeloRef.current) return;
    umikam.current = true;
    setNapaka("");
    const r = await pripraviPonovitevFn({ data: {} }).catch(() => null).finally(() => (umikam.current = false));
    if (!r) { setNapaka(t("uiPoskusiZnova")); return; }
    if (!r.ok) {
      setNapaka(t(r.razlog === "naloga-nastala" ? "pogovorPonoviNaloga" : r.razlog === "priponke" ? "pogovorPonoviPriponke" : r.razlog === "razveljavitev" ? "pogovorPonoviRazveljavitev" : r.razlog === "spomin" ? "pogovorPonoviSpomin" : "pogovorPonoviOstalo"));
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
    nastaviVrsto(null); // »ustavi vse« velja tudi za sporocilo, ki je cakalo
    try {
      const stanje = await ukazAvtonomijeFn({ data: { ukaz: { ukaz: "ustavi" } } });
      if (!ziv.current) return;
      // pocisti tudi »Ustavljeno ...« prekinjenega odgovora: velja samo eno sporocilo. Sele tukaj: prekinjeni poslji ga nastavi PO sinhronem delu zgoraj
      if (stanje.ustavljeno) setUstavljeno(false);
      setNapaka(stanje.ustavljeno ? "" : t2("pogUstaviNiUspelo"));
      setNamig(stanje.ustavljeno ? t2("pogUstaviVse") : "");
    } catch (e) {
      if (ziv.current) setNapaka(fault(e));
    }
  }

  // Domov ima vnosno polje v ukazni vrstici okvirja (onPrepis), Pogovor svoje
  const vPolje = (b: string) => (onPrepis ? onPrepis(b) : setBesedilo((prej) => dodajVPolje(prej, b)));
  async function poslji(vsebina?: string, glasovno = false) {
    const novo = (vsebina ?? besedilo).trim();
    // neuspelo sporocilo (tudi z Domova, z glasom, iz vrste, ob ponovitvi) gre nazaj v polje; ce je ta plosca ze zaprta, ga v vrstici z gumboma pokaze odprta
    const vrni = () => {
      if (!novo || vsebina === "da" || vsebina === "ne") return; // gumba ostaneta ob vprasanju
      if (ziv.current) vPolje(novo);
      else shraniVrsto({ besedilo: novo, glasovno, zadrzano: "napaka" });
    };
    if (jeUkazUstavi(novo)) return ustaviVse(vsebina === undefined);
    // Pri glasovnem ali ukaznem sporocilu (vsebina podana) priponke ostanejo za naslednje vnosno sporocilo.
    const zPriponkami = vsebina === undefined ? priponke : [];
    // ref, ne stanje iz zaprtja: poslji iz starega izrisa (prepis govora, zacet med odgovorom) ne sme tiho zavreci sporocila
    if ((!novo && zPriponkami.length === 0) || cakaRef.current) return;
    setAktivno(true);
    zacetekKartice.current = new Date().toISOString();
    // zaklep pred prvim awaitom: stanje `caka` se osvezi sele po izrisu, ref takoj (nikoli dva klica modela hkrati)
    cakaRef.current = true;
    stevecPosiljanj.current += 1;
    setCaka(true);
    zadnjeNeuspelo.current = false;
    setNapaka("");
    setUstavljeno(false);
    setSibkejsi(null);
    setMejaPorabe(false);
    setPrivolitev(null);
    setNamig("");
    const oznaka = zPriponkami.length ? `📎 ${zPriponkami.map((p) => p.datoteka.name).join(", ")}` : "";
    const casPoslano = new Date().toISOString();
    setSporocila((prej) => [...prej, { vloga: "lastnik", besedilo: [novo, oznaka].filter(Boolean).join("\n"), cas: casPoslano }]);
    // sporocilo iz vrste, glasu ali ukazne vrstice ne brise osnutka, ki ga lastnik medtem tipka
    if (vsebina === undefined) setBesedilo("");
    if (zPriponkami.length) setPriponke([]);
    try {
      const podatki = zPriponkami.length
        ? await Promise.all(zPriponkami.map(async (p) => ({ ime: p.datoteka.name, mime: p.datoteka.type, podatki: await kodiraj(p.datoteka) })))
        : undefined;
      const idSporocila = crypto.randomUUID().replace(/-/g, "");
      const ctrl = new AbortController();
      ustaviRef.current = ctrl;
      // tipkano: samo tak »da« si Lina zapomni za zaganjalnik; prepis govora (mikrofon) nikoli
      const delo = asistentFn({ data: podatki ? { besedilo: novo, idSporocila, priponke: podatki, tipkano: !glasovno } : { besedilo: novo, idSporocila, tipkano: !glasovno } });
      let izid: Awaited<typeof delo>;
      try {
        izid = await zUstavitvijo(delo, ctrl.signal);
      } catch (e) {
        if (e instanceof Ustavljeno) {
          // F2: sporocilo je na strezniku; ko Lina konca, se odgovor zapise v zgodovino, zato ga ob prihodu pokazemo (ce ni vmes novega pošiljanja).
          setUstavljeno(true);
          // sporocilo v vrsti pocaka, da prekinjeni klic na strezniku res konca
          vOzadjuRef.current = true;
          setVOzadju(true);
          void delo.then((r) => { if (ziv.current && !cakaRef.current) setSporocila(r.zgodovina); }).catch(() => undefined)
            .finally(() => { vOzadjuRef.current = false; if (ziv.current) setVOzadju(false); });
          return;
        }
        throw e;
      } finally {
        ustaviRef.current = null;
      }
      if (!ziv.current) { if (!izid.ok) vrni(); return; }
      setSporocila(izid.zgodovina);
      if (!izid.ok) {
        zadnjeNeuspelo.current = true;
        // NALOGA-85: vprasanje meje je ze v jeziku uporabnika (streznik), ni »napaka streznika«
        setNapaka("mejaPorabe" in izid && izid.mejaPorabe ? izid.sporocilo : sporociloStreznika(izid.sporocilo));
        if ("sibkejsi" in izid && izid.sibkejsi) setSibkejsi({ ...izid.sibkejsi, besedilo: novo });
        if ("mejaPorabe" in izid && izid.mejaPorabe) setMejaPorabe(true);
        if ("privolitev" in izid && izid.privolitev) setPrivolitev({ kam: izid.privolitev.kam, besedilo: novo, vnos: vsebina === undefined });
        // Znanje 22. 11. 2026: ob napaki uporabnikovo besedilo ostane (ne izgine), da lahko samo pritisne Poslji znova.
        // Besedilo z Domova, glasu ali iz vrste ob ponudbi (sibkejsi model, privolitev) ze hrani njen gumb.
        if (vsebina === undefined) setBesedilo((prej) => dodajVPolje(prej, novo));
        else if (!("sibkejsi" in izid && izid.sibkejsi) && !("privolitev" in izid && izid.privolitev)) vrni();
        // Neuspesno poslane priponke se vrnejo v vrstico, da jih uporabniku ni treba izbrati znova.
        if (zPriponkami.length) setPriponke((prej) => (prej.length ? prej : zPriponkami));
      }
      else {
        // Pogovor je lahko dodal opomnik ali zapisek: pregled dneva in koledar se osvezita.
        window.dispatchEvent(new Event(DOGODEK_KOLEDAR));
        const odgovor = izid.zgodovina[izid.zgodovina.length - 1];
        // odgovor po preklopu na Naloge (skrit pogovor) se ne prebere na glas in ne odpre mikrofona
        const po = poGlasovnemOdgovoru({ glasovno, glasOn: glasOnRef.current, nacin: nacinRef.current, odLine: odgovor?.vloga === "lina" });
        if (po === "izgovori") void izgovori(odgovor!.besedilo);
        else if (po === "nic") { /* skrit pogovor ali natipkano sporocilo: brez govora in brez mikrofona */ }
        else if (glasovno) naprejPoOdgovoru.current = true; // brez glasnega odgovora: naprej, ko cakanje pade (ucinek na `caka`); vrstico pripenja naloga-zvok-hrup.test.ts
      }
    } catch (e) {
      // omrezna ali bralna napaka: neposlano sporocilo ne ostane v pogovoru, besedilo in priponke se vrnejo (kot pri !izid.ok)
      zadnjeNeuspelo.current = true;
      if (ziv.current) {
        setSporocila((prej) => prej.filter((x) => x.cas !== casPoslano));
        if (vsebina === undefined) setBesedilo((prej) => dodajVPolje(prej, novo));
        else vrni();
        if (zPriponkami.length) setPriponke((prej) => (prej.length ? prej : zPriponkami));
      } else vrni();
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

  async function zacniSnemanje(samodejno?: unknown) {
    // zaklep NAJPREJ: samodejni zagon med rocnim posnetkom ne sme ponastaviti »zavrzi«, kartice ali napake tekocega posnetka
    if (zaklepMikrofona.current.zaseden || !smeSnemati(nacinRef.current)) return;
    rocnoUstavljeno.current = false;
    const vZanki = samodejno === true; // klic iz onClick poda dogodek, ne true
    // posnetek brez klika lastnika (zanka ali prekinitev Lininega govora z glasom): med cakajoco potrditvijo se prepis ne poslje sam
    const brezKlika = vZanki || samodejno === "prekinitev";
    samodejniPosnetek.current = brezKlika;
    if (!vZanki) prazniKrogi.current = 0;
    setAktivno(true);
    zacetekKartice.current = new Date().toISOString();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNapaka(t("mikNiPodprt"));
      return;
    }
    utisaj();
    setNapaka("");
    setDelni("");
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
          const zaznava = zZaznavoGovora(zmanjsanje, vZanki) ? new ZaznavaGovora(ctx.sampleRate) : null;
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
      obDelnem: (b) => { if (ziv.current) setDelni(b); },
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
      if (!mirno) document.documentElement.style.setProperty("--lina-dok-glasnost", String(Math.min(raven * 8, 1))); // obroc mikrofona v doku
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
    // po await: stari onstop ne sme povoziti stanja novega posnetka
    const naMirno = () => { if (smeNaMirno(snemanje.current !== null)) setStanje("mirno"); };
    rec.onstop = async () => {
      const rocno = rocnoUstavljeno.current;
      const konecToka = pretok.ustavi();
      tok.getTracks().forEach((s) => s.stop());
      zaklepMikrofona.current.zaseden = false;
      void ctx.close();
      zar.current?.style.removeProperty("--glasnost");
      document.documentElement.style.removeProperty("--lina-dok-glasnost");
      snemanje.current = null;
      if (!ziv.current) return;
      if (zavrziPosnetek.current) {
        zavrziPosnetek.current = false;
        setStanje("mirno");
        return;
      }
      setStanje("prepisujem");
      stanjeRef.current = "prepisujem"; // takoj: Esc ali skritje okna pred naslednjim izrisom
      prepisBrezKlika.current = brezKlika;
      zavrziPrepis.current = false;
      // Esc ali skrito okno med cakanjem na pretok ali prepis: posnetek brez klika se ne poslje in ne gre v polje (prej se je poslal po vrnitvi)
      const prepisZavrzen = () => {
        if (!zavrziPrepis.current) return false;
        zavrziPrepis.current = false;
        naMirno();
        setNamig(t2("mikZankaUstavljena"));
        return true;
      };
      const ukaz = await konecToka;
      if (!ziv.current) return;
      if (ukaz) {
        if (!ukazStekel) pokaziUkaz(ukaz);
        // ukaz je zapisan v pogovor kot natipkan: pokazi ga takoj
        void asistentZgodovinaFn().then((z) => { if (ziv.current && !cakaRef.current) setSporocila(z); }).catch(() => undefined);
        if (!ukaz.ostanek) {
          naMirno();
          // zanka po ukazu poslusa naprej (prej je tiho ugasnila); rocna ustavitev ali neuspel ukaz jo koncata z obvestilom
          const po = poTakojsnjemUkazu({ vZanki, rocno, uspeh: ukaz.uspeh });
          // Esc ali skrito okno med cakanjem na pretok: ukaz je ze izveden, zanka pa se konca z obvestilom
          const ustavljeno = zavrziPrepis.current;
          zavrziPrepis.current = false;
          if (po === "naprej" && !ustavljeno) {
            prazniKrogi.current = 0;
            poslusajNaprej();
          } else if (po === "napovej" || ustavljeno) setNamig(`${ukaz.uspeh ? `${ukaz.sporocilo} ` : ""}${t2("mikZankaUstavljena")}`);
          return;
        }
      } else if (vZanki && !govoril) {
        // zanka: samo glasba ali hrup (tudi »slisno«) se ne prepise; konec zanke je tih (obvestilo, ne rdeca napaka)
        if (prepisZavrzen()) return; // Esc ali skrito okno med cakanjem na pretok: zanka se konca z obvestilom
        const krog = poPraznemKrogu(rocno, krogZanke(false, prazniKrogi.current));
        prazniKrogi.current = krog.prazniZapored;
        naMirno();
        if (krog.naprej) poslusajNaprej();
        else if (krog.napovej) setNamig(t2(rocno ? "mikZankaUstavljena" : "mikZankaKonec"));
        return;
      } else if (!govoril && !slisno) {
        naMirno();
        setNapaka(t("mikNicGovora"));
        return;
      }
      if (prepisZavrzen()) return;
      if (vZanki) prazniKrogi.current = krogZanke(true, prazniKrogi.current).prazniZapored;
      try {
        const blob = ukaz?.ostanek ? new Blob([wav16k(ukaz.ostanek)], { type: "audio/wav" }) : new Blob(kosi, { type: rec.mimeType || "audio/webm" });
        const izid = await prepisFn({ data: { zvok: await kodiraj(blob), mime: blob.type, jezik: jezikVmesnika() } });
        if (!ziv.current) return;
        if (prepisZavrzen()) return;
        naMirno();
        if (!izid.ok) setNapaka(sporociloStreznika(izid.sporocilo));
        // izgovorjeni »ustavi« ustavi tudi med cakajoco potrditvijo in ob skritem pogovoru (vse drugo gre tam v polje, kamSPrepisom)
        else if (jeUkazUstavi(izid.besedilo)) void ustaviVse(false);
        else {
          // pogovor je medtem skrit (Naloge) ali posnetek brez klika med cakajoco potrditvijo: prepis se NE poslje, pocaka v polju (zanka se s tem konca)
          const kam = kamSPrepisom(nacinRef.current, { brezKlika, cakaPotrditev: cakaNateRef.current });
          if (kam === "poslji") sprejmi(izid.besedilo, true);
          else vPolje(izid.besedilo);
          const obvestilo = obvestiloPrepisa(kam, izid.oblak); // za posiljanjem, ki staro obvestilo pobrise
          if (obvestilo) setNamig(vstavi(t2(obvestilo), { razlog: sporociloStreznika(izid.oblak) }));
        }
      } catch (e) {
        if (ziv.current) {
          naMirno();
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
    if (stanje === "poslusam") {
      rocnoUstavljeno.current = true;
      snemanje.current?.ustavi();
    } else if (stanje === "mirno") void zacniSnemanje();
  }

  function nastaviNeprekinjeno(vklop: boolean) {
    neprekinjenoRef.current = vklop;
    setNeprekinjeno(vklop);
    try {
      localStorage.setItem(KLJUC_NEPREKINJENO, vklop ? "1" : "0");
    } catch {
      /* Izbira velja do zaprtja. */
    }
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
  const slisim = stanje !== "mirno" && delni ? <p className="lina-odgovor-stanje" aria-live="off" data-delni="">»{delni}«</p> : null;
  const stanjeZdaj = stanjeLine({ nedosegljiva, poslusam, prepisujem: stanje === "prepisujem", govori, caka, izvaja: jeDelo(napredek) });
  const cakajoSeje = seje.filter((s) => s.stanje === "caka").length + cakaVprasanj;
  const zadnjeSporocilo = sporocila[sporocila.length - 1];
  // obstojeca vrata potrditve: Lina pred dejanjem vprasa in caka »da/ne« (streznik postavi cakaPotrditev)
  const cakaNate = !caka && zadnjeSporocilo?.vloga === "lina" && (
    zadnjeSporocilo.cakaPotrditev === true ||
    zadnjeSporocilo.besedilo.endsWith(sl.paketKlepetVprasanje) ||
    zadnjeSporocilo.besedilo.endsWith(en.paketKlepetVprasanje) ||
    jePonudbaPotrditve(zadnjeSporocilo.besedilo)
  );
  cakaNateRef.current = Boolean(cakaNate);
  // vrsta enega sporocila: poslje se samo po uspesnem odgovoru brez vprasanja za potrditev (korakVrste); sicer ostane zadrzana z gumboma
  useEffect(() => {
    const korak = korakVrste(vVrsti, { caka, vOzadju, tujeDelo, cakaNate: Boolean(cakaNate), neuspelo: zadnjeNeuspelo.current });
    if (korak.kaj === "cakaj") return;
    if (korak.kaj === "zadrzi") return nastaviVrsto({ ...vVrsti!, zadrzano: korak.razlog });
    nastaviVrsto(null);
    void poslji(korak.sporocilo.besedilo, korak.sporocilo.glasovno);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `poslji` je nova funkcija ob vsakem izrisu; vrsta se odloca samo ob spremembi cakanja ali vrste (cakaNate je takrat ze svez: zgodovina in konec cakanja prideta v istem izrisu)
  }, [caka, vOzadju, tujeDelo, vVrsti]);
  const vrsticaVrste = vVrsti ? (
    <div className="lina-vrsta" data-v-vrsti="" data-zadrzano={vVrsti.zadrzano}>
      <span role="status">{vVrsti.zadrzano ? t2(RAZLOG_VRSTE[vVrsti.zadrzano]) : t2("vrstaPoOdgovoru")} »{vVrsti.besedilo}«</span>
      {vVrsti.zadrzano ? (
        <button type="button" className="lina-gumb-majhen" disabled={caka || vOzadju || tujeDelo} onClick={() => { const v = vVrsti; nastaviVrsto(null); void poslji(v.besedilo, v.glasovno); }}>{t2("vrstaPosljiZdaj")}</button>
      ) : null}
      <button type="button" className="lina-gumb-majhen" onClick={() => nastaviVrsto(null)}>{t2("vrstaZavrzi")}</button>
    </div>
  ) : null;
  if (kompakt) {
    const { vprasanje, odgovor } = aktivno ? vsebinaKartice(sporocila, napaka, zacetekKartice.current) : { vprasanje: null, odgovor: null };
    const dela = stanjeDela({ line: stanjeZdaj, ustavljeno, napaka: Boolean(napaka), cakaNate: aktivno && cakaNate, imaOdgovor: odgovor !== null });
    const vOzadjuVrstica = napredek.find((v) => stanjeVrstice(v) === "izvaja");
    return (
      <div className="lina-domov-levo">
        {/* skica lastnika 20. 12. 2026: pregled (pozdrav, povzetek, kartice) je levo in v dokumentu PRED klepetom (vrstni red tipke Tab = vrstni red branja) */}
        {pozornost?.({
          vrstice: napredek,
          potrditev: cakaNate ? { besedilo: zadnjeSporocilo!.besedilo, samoFraza: jeVprasanjeMcp(zadnjeSporocilo!.besedilo) } : null,
          // »da« samo za vprasanje, ki je bilo prikazano ob kliku (osvezitev zgodovine ga lahko zamenja); zavrnitev je vedno varna
          onPotrdi: (da, prikazano) => {
            if (!da) return void poslji("ne");
            if (smePotrditi({ prikazano, nameraVidna: true, samoFraza: jeVprasanjeMcp(prikazano), zadnje: zadnjeSporocilo?.besedilo, cakaNate: Boolean(cakaNate) })) return void poslji("da");
            setNamig(t2("pozPotrditevSpremenjena"));
          },
        })}
        <div ref={oknoOdgovora} className="lina-odgovor" role="region" aria-labelledby={`${idKlepeta}-n`}>
          <div className="lina-odgovor-glava" data-stanje-line={stanjeZdaj}>
            <h3 id={`${idKlepeta}-n`} className="lina-odgovor-naslov">{t2("domKlepet")}</h3>
            {/* brez role=status: bralnik napove odgovor iz telesa (aria-live), stanje bi se sicer napovedalo dvakrat */}
            <p><ZnackaStanja stanje={dela} podrobno={podrobnoStanje(stanjeZdaj)} /></p>
            {vOzadjuVrstica ? (
              // ziva drobtina: naloga ali agent tece v ozadju; klik odpre Naloge
              <button type="button" className="lina-drobtina" title={vOzadjuVrstica} onClick={() => onOdpri?.("racunalnik")}>
                <span className="lina-drobtina-pika" aria-hidden="true" />
                <span className="lina-drobtina-besedilo">{t2("drobtinaOzadje")} {vOzadjuVrstica}</span>
              </button>
            ) : null}
            {caka ? (
              <button type="button" className="lina-stanje-gumb lina-stanje-ustavi" onClick={ustavi} aria-keyshortcuts="Escape">{t("pogovorUstavi")}</button>
            ) : govori ? (
              <button type="button" className="lina-stanje-gumb" onClick={utisaj} aria-keyshortcuts="Escape">{t("glasUtisaj")}</button>
            ) : null}
          </div>
          <div className="lina-odgovor-telo" aria-live="polite">
            {!aktivno ? <p className="lina-odgovor-prazno">{t2("domPrazno")}</p> : null}
            {vprasanje ? <p className="lina-odgovor-vprasanje" title={vprasanje}><span>{vprasanje}</span></p> : null}
            {/* koncni odgovor skozi isti markdown kot osnutek (prej <p>: po pretakanju so ostale gole zvezdice) */}
            {odgovor ? <div className="lina-odgovor-besedilo"><MarkdownMini besedilo={odgovor} /></div> : null}
            {(caka || tujeDelo) && osnutek ? (
              <div className="lina-odgovor-besedilo lina-odgovor-osnutek" aria-live="off" data-osnutek="true">
                {/* sprotni markdown: nedokoncane oblike (** brez konca, tabela brez locilne vrstice) ostanejo besedilo */}
                <MarkdownMini besedilo={osnutek} brezPovezav />
                <span className="lina-odgovor-osnutek-opomba">{t("pogovorOsnutek")}</span>
              </div>
            ) : null}
            {/* vrstica samo, dokler prekinjeni klic na strezniku se tece; potem je v pogovoru Linino sporocilo, da odgovor ni dokoncan */}
            {ustavljeno && vOzadju ? <p className="lina-odgovor-stanje" data-ustavljeno="">{t2("sdUstavljenoVrstica")}</p> : null}
            {napaka ? <p role="alert" className="lina-odgovor-napaka">{napaka}</p> : null}
            {/* UI-8: brez mozganov je napaka za cloveka slepa ulica: pot do nastavitve je ob njej */}
            {napaka && onOdpri && !brain.nastavljen && !brain.vodi && !brain.pogovor ? <button type="button" className="lina-gumb-majhen mt-1" onClick={() => odpriVir("preklop", onOdpri)}>{t2("uvodIzberiMozgane")}</button> : null}
            {gumbSibkejsi}
            {gumbPrivolitve}
            {gumbMeje}
            {slisim}
            {namig ? <p className="lina-odgovor-stanje">{namig}</p> : null}
          </div>
          {/* zunaj zivega obmocja odgovora: vrstica ima svoj role=status in gumba */}
          {vrsticaVrste}
          {dodatekStanja ? <div data-dodatek-stanja="">{dodatekStanja}</div> : null}
          {aktivno || poslusam ? (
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
          ) : null}
          {vnos}
        </div>
      </div>
    );
  }
  return (
    <section className="lina-pogovor-okvir flex flex-1 flex-col lg:flex-row w-full gap-4 overflow-hidden" data-nacin={nacin}>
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
              <OrkestratorKartica brezSeznama brezZunanjeKode onSeja={setIzbranaSeja} zunanjeStanje={stanjeSej} onStanje={setStanjeSej} />
              {/* Z11: en vnosni obrazec na vrhu; Hitra analiza kode in Zunanja koda sta v zavihku Orodja */}
              <VprasanjaAgentaKartica fokus={fokusAgenta} fokusId={fokusAgentaId} onFokus={() => { setFokusAgenta(0); setFokusAgentaId(""); }} />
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
                <PrejsnjiPogovori zaseden={caka || vOzadju || tujeDelo} onNov={() => setSporocila([])} onNadaljuj={setSporocila} />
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
                <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--color-ink)]">
                  <input type="checkbox" checked={neprekinjeno} onChange={(e) => nastaviNeprekinjeno(e.target.checked)} />
                  <span>{t2("mikNeprekinjeno")}</span>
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
        <div className="lina-pogovor-sporocila relative flex-1 min-h-0 flex flex-col">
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
                  {i === sporocila.map((x) => x.vloga).lastIndexOf("lastnik") && !caka && !vOzadju && !tujeDelo ? (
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
                  <ViriSporocila viri={s.viri} brezPreverjenihVirov={s.brezPreverjenihVirov} />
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
                    {i === sporocila.length - 1 && !caka && !vOzadju && !tujeDelo && s.cakaPotrditev !== true ? (
                      <button type="button" className="rounded-md px-1.5 py-0.5 text-[var(--color-moss)] hover:text-[var(--color-ink)]" onClick={() => void ponovi(false)}>{t("pogovorPonovi")}</button>
                    ) : null}
                    {i === sporocila.length - 1 && !caka && s.vloga === "lina" && ukazIzPonudbeNaloge(s.besedilo, zadnjeLastnikovo(sporocila, i)) ? (
                      <button type="button" className="rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)] hover:bg-[var(--color-sheet)] text-[var(--color-ink)] px-2.5 py-1 text-xs" data-zazeni-nalogo="true" title={ukazIzPonudbeNaloge(s.besedilo, zadnjeLastnikovo(sporocila, i))!} onClick={() => void poslji(ukazIzPonudbeNaloge(s.besedilo, zadnjeLastnikovo(sporocila, i))!)}>{t("pogovorZazeniNalogo")}{": "}<span className="break-words">{kratekCiljGumba(ukazIzPonudbeNaloge(s.besedilo, zadnjeLastnikovo(sporocila, i))!)}</span></button>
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

          {(caka || tujeDelo) && osnutek ? (
            <div className="flex items-start gap-3 w-full opacity-70" aria-live="off" data-osnutek="true">
              <div className="flex-1 min-w-0 text-[var(--color-ink)] text-[16px] leading-[1.65] break-words">
                <MarkdownMini besedilo={osnutek} brezPovezav />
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
        {/* 0.2.64: polje z gumbi je svoj clen stolpca in se nikoli ne skrci; kar je nad njim (stanje, nadzor zanke, napake), se ob
            pomanjkanju visine pomika samo. Visino celega okna doloci lina2.css (»Pogovor: vnosno polje je vedno vidno«). */}
        <div className="lina-pogovor-nad-poljem mx-auto w-full max-w-[42rem] min-h-0 overflow-y-auto pt-2">
          <ZnakStanja stanje={stanjeZdaj} dela={stanjeDela({ line: stanjeZdaj, ustavljeno, napaka: Boolean(napaka), cakaNate, imaOdgovor: false })} ustavljeno={ustavljeno && vOzadju} vrstice={napredek} caka={caka} govori={govori} onUstavi={ustavi} onUtisaj={utisaj} dodatek={dodatekStanja} />
          {napaka ? <p role="alert" className="mb-1.5 text-xs sm:text-sm text-[var(--color-signal)] px-1">{napaka}</p> : null}
          {gumbSibkejsi ? <div className="mb-1.5 px-1">{gumbSibkejsi}</div> : null}
          {gumbPrivolitve ? <div className="mb-1.5 px-1">{gumbPrivolitve}</div> : null}
          {gumbMeje ? <div className="mb-1.5 px-1">{gumbMeje}</div> : null}
          {namig ? <p role="status" className="mb-1.5 text-[0.8125rem] text-[var(--color-brass)] px-1">{namig}</p> : null}
          {slisim}
          {vrsticaVrste}
        </div>
        <div className="mx-auto w-full max-w-[42rem] shrink-0">
          <form
            className="flex flex-col gap-1.5 rounded-2xl border border-[var(--color-rule)] bg-[var(--color-surface)]/95 backdrop-blur-md px-3.5 py-2.5 shadow-lg focus-within:border-[var(--color-ink)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-ink)]"
            onSubmit={(event) => {
              event.preventDefault();
              oddajVnos();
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
                maxLength={NAJDALJSI_OSNUTEK}
                aria-label={t("pogovorPolje")}
                aria-keyshortcuts={ARIA_BLIZNJICA_UKAZA}
                data-ukazno-polje=""
                placeholder={t2("pogPoljeNamig")}
                onChange={(event) => setBesedilo(event.target.value)}
                onPaste={(event) => {
                  // F8: datoteka iz odlozisca (Ctrl+V) postane priponka, ce bi jo sprejela tudi izbira datoteke; navadno besedilo se prilepi kot doslej
                  const datoteke = Array.from(event.clipboardData.files).filter(sprejmePriponko);
                  if (datoteke.length) { event.preventDefault(); dodajPriponke(datoteke); }
                }}
                onKeyDown={(event) => {
                  // F8: Enter med sestavljanjem znakov (IME: japonscina, kitajscina) potrdi znak, ne poslje sporocila
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    oddajVnos();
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
                  disabled={(caka && priponke.length > 0) || (!besedilo.trim() && priponke.length === 0)}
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
export function useDanes() {
  const [napaka, setNapaka] = useState("");
  const [zapisi, setZapisi] = useState<ZapisKoledar[] | null>(null);
  const [napakaBranja, setNapakaBranja] = useState(false);
  const [zdaj, setZdaj] = useState<Date | null>(null);
  const osvezi = useCallback(() => {
    setZdaj(vLjubljani(new Date()));
    // napaka branja ni »prazen dan«: prej nalozeni zapisi ostanejo; pred prvim uspehom je to »napaka« s ponovitvijo (stanjeKoledarja), ne neskoncni »…«
    void koledarSeznamFn().then((z) => { setZapisi(z); setNapakaBranja(false); }, () => setNapakaBranja(true));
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
  return { zdaj, pregled, vrstice, opravljeno, napaka, koledar: stanjeKoledarja({ prebrano: zapisi !== null, napaka: napakaBranja }), osvezi };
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

/** Podatki dneva iz koledarja: bere jih okvir ENKRAT (znacka Koledar v meniju, cip in kartica na Domovu kazejo isto stevilo). */
export type Danes = Pick<ReturnType<typeof useDanes>, "zdaj" | "pregled" | "vrstice" | "koledar" | "osvezi">;

/**
 * Kartica »Današnji koledar« na Domovu (skica lastnika 20. 12. 2026; prej »Danes«, 21. 11. 2026): dogodki in opomniki dneva iz istih
 * virov kot polni pregled. Dolg seznam se pomika v kartici; prazen dan ponudi naslednji korak.
 */
export function DanesKartica({ danes, onVec, ikona }: { danes?: Danes | null; onVec: () => void; ikona?: ReactNode }) {
  const { zdaj, pregled, vrstice } = danes ?? { zdaj: null, pregled: null, vrstice: [] };
  return (
    <aside className="lina-karta lina-danes-karta" aria-label={t2("domKoledar")}>
      <h3 className="lina-karta-naslov">
        <span className="lina-naslov-z-ikono">{ikona} {t2("domKoledar")}</span>
        <button type="button" className="lina-karta-vec" aria-label={`${t2("domVec")}: ${t2("navKoledar")}`} onClick={onVec}>
          {t2("domVec")}
        </button>
      </h3>
      <p className="lina-karta-datum">{zdaj ? datumDanes(zdaj) : " "}</p>
      {vrstice.length > 0 ? (
        <ul className="lina-danes-seznam">
          {vrstice.map((z) => (
            <li key={z.id}>
              <span className="lina-pika-dogodka" aria-hidden="true" />
              <span className="tabular-nums">{uraBesedilo(z.cas)}</span>
              <span className="lina-danes-naslov">{z.naslov}</span>
            </li>
          ))}
        </ul>
      ) : pregled ? (
        <>
          <p className="lina-karta-prazno">{t("danesPrazno")}</p>
          <button type="button" className="lina-gumb-majhen lina-karta-korak" onClick={onVec}>{t2("domKoledarDodaj")}</button>
        </>
      ) : danes?.koledar === "napaka" ? (
        <>
          <p role="alert" className="lina-karta-prazno">{t2("domKoledarNapaka")}</p>
          <button type="button" className="lina-gumb-majhen lina-karta-korak" onClick={danes?.osvezi}>{t2("poskusiZnova")}</button>
        </>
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
const ZAMUJEN_OPOMNIK_MS = 6 * 3600 * 1000;

export function OpomnikiVOzadju() {
  const [opozorila, setOpozorila] = useState<ZapisKoledar[]>([]);
  const [napakaOpozorila, setNapakaOpozorila] = useState("");
  useEffect(() => {
    let ziv = true;
    const prikazani = new Set<string>();
    try {
      if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission();
    } catch {
      /* Pasica v oknu deluje tudi brez sistemskih obvestil. */
    }
    async function preveri() {
      try {
        const zapisi = await koledarSeznamFn();
        const zdaj = Date.now();
        // Opomnik, ki je zamudil vec kot 6 ur (program je bil ugasnjen), se ne razglasi in se NE oznaci kot obvescen: lastnik ga
        // se ni videl, v pregledu ostane kot zamujen. Ze prikazani (pasica je v stanju) se ne ponovijo, tudi ce zapis »obvesceno« ni uspel.
        const dospeli = zapisi.filter((z) => {
          const cas = razberiCas(z.cas ?? "")?.getTime() ?? Infinity;
          return !z.opravljeno && !z.obvesceno && z.vrsta !== "zapisek" && !!z.cas && cas <= zdaj && zdaj - cas <= ZAMUJEN_OPOMNIK_MS && !prikazani.has(z.id);
        });
        if (!ziv || dospeli.length === 0) return;
        // Enotna odlocitev obvestil (22. 11. 2026): pasica v oknu ostane vedno, sistemsko obvestilo samo, ce odlocitev rece da
        // (ne moti, ure miru, raven za opomnike). Brez nastavitev veljajo privzete.
        const nastavitve = await nastavitveObvestilFn().catch(() => PRIVZETE_NASTAVITVE_OBVESTIL);
        for (const z of dospeli) {
          // najprej pasica v stanje, sele nato zapis »obvesceno«: ce zapis pade ali se okno vmes zapre, opomnik ni izgubljen
          prikazani.add(z.id);
          setOpozorila((prej) => [...prej, z]);
          await koledarSpremeniFn({ data: { id: z.id, obvesceno: true } }).catch(() => undefined);
          try {
            const odl = odlociObvestilo(
              { vrsta: "opomnik", neposredno: true, casMs: razberiCas(z.cas)?.getTime() ?? zdaj, besedilo: z.naslov },
              nastavitve,
              // ure miru po ljubljanski uri, isti kot pozdrav in koledar (ne po pasu brskalnika)
              { racunalnikAktiven: true, telefonPovezan: false, uraLokalno: vLjubljani(new Date()).getHours() },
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
    // vec oken Line: branje in zapis »obvesceno« po vrsti, sicer opomnik zazvoni v vsakem oknu
    const poVrsti = () => void (navigator.locks ? navigator.locks.request("lina-opomniki", { ifAvailable: true }, (z) => (z ? preveri() : undefined)) : preveri());
    poVrsti();
    const casovnik = setInterval(poVrsti, 20_000);
    return () => {
      ziv = false;
      clearInterval(casovnik);
    };
  }, []);

  // prazno obmocje ostane v dokumentu (bralnik zaslona prebere ze prvo pasico); zgoraj, da ne prekrije gumba Poslji in potrditev
  return (
    <div className="fixed right-5 top-20 z-50 flex max-h-[50vh] w-[min(24rem,calc(100vw-2.5rem))] flex-col gap-3 overflow-y-auto" role="status" aria-live="polite">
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
