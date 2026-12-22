import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { zankaZaslonaStanjeFn, zankaZaslonaUkazFn } from "@/lib/lina/functions.ts";
import { intervalVidno } from "../vidno-interval.ts";
import { nalogaZanke, t2, type Beseda2 } from "./besedila.ts";
import { zankaZaPlosco, type ZankaPozornosti } from "./pozornost.ts";
import { stanjeZanke } from "./stanje-dela.ts";
import { nadzorNapove, potekZanke, trajanjeBesedilo, trajanjeKoraka } from "./dok-stanje.ts";
import { ZnackaStanja } from "./znacka-stanja.tsx";
import { obEscUstavi } from "./esc-ustavi.ts";

type Stanje = Awaited<ReturnType<typeof zankaZaslonaStanjeFn>>;
type Ukaz = "ustavi" | "dovoli" | "samo_prvi" | "zavrni" | "nadaljuj" | "naredil_sem" | "zapri_zaslon";
const TECE = new Set(["dela", "caka_potrditev", "caka_tebe", "polovica"]);
const OSVEZI_MS = 1000;
/** trak v glavi: ko zanka miruje, redko preveri, ali se je zacela (npr. iz pogovora). */
const OSVEZI_MIRUJE_MS = 2000;
/** koda napake vprasanja ob strani (streznik) -> besedilo v jeziku vmesnika */
const NAPAKA_OB_STRANI = { ni_modela: "zankaObStraniNiModela", napaka: "zankaObStraniNapaka", prazno: "zankaObStraniPrazno", zastarelo: "zankaObStraniZastarelo" } as const;
/** N5: mejnik zadnjega dejanja (zanka-zaslona.server.ts) -> besedilo; prazno ali neznano = nic. */
const MEJNIKI: Record<string, Beseda2> = { poslano: "zankaMejnikPoslano", izvedeno: "zankaMejnikIzvedeno", potrjeno: "zankaMejnikPotrjeno", negotovo: "zankaMejnikNegotovo", ni_uspelo: "zankaMejnikNiUspelo" };
export const mejnikBesedilo = (m: string | undefined): string => (m && Object.hasOwn(MEJNIKI, m) ? t2("zankaMejnik").replace("{m}", t2(MEJNIKI[m]!)) : "");
/** min 44 px: Ustavi in odgovori so glavni ukrepi, tudi na dotik. */
const GUMB = "min-h-[44px] min-w-[44px] rounded-full border border-[var(--color-rule)] bg-[var(--color-surface)] px-4 text-sm";

/** Zakaj ukaz ni veljal (zanka-zaslona.server.ts, izidUkaza): prvi odgovor velja, tudi ce je prisel s telefona. */
const UKAZ_NE_VELJA: Record<string, Beseda2> = { ze_odgovorjeno: "zankaZeOdgovorjeno", ne_tece: "zankaNeTeceVec", neveljavno: "zankaNeveljavno" };
/** Zadnji sprejeti ukaz lastnika in od kod je prisel (zanka-zaslona.server.ts, zadnjiUkaz); »naprava:<id>« = telefon ali tablica. */
type ZadnjiUkaz = { vrsta: string; odgovor?: string; kdo: string; koda?: string };
const S_TELEFONA: Record<string, Beseda2> = {
  dovoli: "zankaTelDovoljeno", samo_prvi: "zankaTelDovoljeno", zavrni: "zankaTelZavrnjeno", nadaljuj: "zankaTelNadaljuj", naredil_sem: "zankaTelNadaljuj",
  ustavi: "zankaTelUstavljeno", dopolni: "zankaTelDopolnjeno", cilj: "zankaTelSpremenjeno",
};
/** Vprasanje zanke v cloveskem jeziku s celim obsegom (zanka-zaslona.server.ts, vprasanje); star streznik polja nima. */
type VprasanjeOkna = { besedilo: string; moznosti: readonly string[]; koraki?: readonly string[] };
const vprasanjeOkna = (st: object | null): VprasanjeOkna | undefined => (st as { vprasanje?: VprasanjeOkna } | null)?.vprasanje;
/** Med vprasanjem je opis celo vprasanje: plosca, dok in kartica na Domovu ob »Dovoli« tako pokazejo isto (pri nacrtu vse korake). */
export function zVprasanjem<T extends { opis: string }>(st: T | null): T | null {
  const v = vprasanjeOkna(st);
  if (!st || !v) return st;
  const manjka = v.koraki?.some((k) => !v.besedilo.includes(k)) ? `\n${v.koraki.map((k, i) => `${i + 1}. ${k}`).join("\n")}` : "";
  return { ...st, opis: v.besedilo + manjka };
}
/** »Dovoljeno na telefonu.«; prazno, ce je zadnji ukaz te naloge prisel iz okna ali ga ni bilo. */
export function ukazSTelefona(st: { koda: string }): string {
  const u = (st as { zadnjiUkaz?: ZadnjiUkaz }).zadnjiUkaz;
  if (!u?.kdo.startsWith("naprava:") || (u.koda ?? st.koda) !== st.koda) return "";
  const k = (u.vrsta === "odgovor" ? u.odgovor : u.vrsta) ?? "";
  return Object.hasOwn(S_TELEFONA, k) ? t2(S_TELEFONA[k]!) : "";
}

/**
 * 0.2.51 (Skydive 2, 4, 7, 10): nadzor zanke korakov na Lininem zaslonu. Vrstica stanja (kateri korak tece ali caka potrditev), vedno
 * vidno »na svojem zaslonu« / »na tvojem samo kaze«, Ustavi (tudi Esc), Dovoli enkrat / Zavrni, Nadaljuj na polovici meje, »Naredil
 * sem, nadaljuj« pri CAPTCHA ali prijavi; po koncu ena vrstica, kaj je odprla, in »Zapri Linin zaslon«. Vnos nove smeri ostane odklenjen
 * (koncan stavek ob Enter; glas samo ob pritisku mikrofona v pogovoru). Komentarji brez sumnikov.
 */
/**
 * Lastnik 20. 12. 2026: trak »Lina dela« pod glavo je zamenjal Linin dok (dok.tsx). Ta komponenta mu da stanje in ZE zgrajene gumbe
 * (`dok`); sama izrise samo nadzor na strani Pogovor / Naloge. Veja traku je odstranjena (po zamenjavi je bila nedosegljiva).
 */
/** Kar dok (dok.tsx) dobi od nadzora: stanje in ZE zgrajeni gumbi z zetonom, da se ukazi ne podvajajo. */
export type DelZanke = {
  st: Stanje;
  /** koda naloge, faza in kratek izid v eni vrstici (»N-0012 · Ustavljeno · razlog«); prazno, dokler zanka se ni tekla */
  naloga: string;
  /** koncano delo, ki ga je lastnik videl in ga se ni skril */
  koncanViden: boolean;
  /** N5: »Zadnje dejanje: izvedeno, ...« ali prazno */
  mejnik?: string;
  /** vprasanje »Dovoli?« v celoti (isto besedilo kot st.opis); kjer je izrisano, lastnik vidi, kaj dovoljuje */
  vprasanje?: ReactNode;
  /** L1b: slika okna, o kateri je vprasanje (sicer null) */
  predogled?: ReactNode;
  napaka: string;
  /** zapriZaslon je null, dokler delo ni koncano na Lininem zaslonu */
  gumbi: { ustavi: ReactNode; dovoli: ReactNode; zavrni: ReactNode; nadaljuj: ReactNode; naredilSem: ReactNode; skrij: ReactNode; zapriZaslon: ReactNode };
  /** po koncu: »Odprla je: ...« ali prazno */
  odprla: string;
  obrazecSmeri: ReactNode;
};

/** Koda naloge ob naslovu plosce (zunaj zivega obmocja: anketa je ne napoveduje); brez kode nic. */
export function KodaNaloge({ koda }: { koda?: string }) {
  return koda ? <span className="rounded-full border border-[var(--color-rule)] px-2 text-[0.8125rem]">{t2("zankaKoda").replace("{koda}", koda)}</span> : null;
}

/** Med potrditvijo sta mogoca tudi »Dopolni« in »Spremeni«, a koraka ne dovolita: lastnik mora to videti (ni zivo obmocje; vprasanje napove dok). */
export function NamigPotrditve({ id }: { id: string }) {
  return <p id={id} className="w-full text-[0.8125rem]">{t2("zankaNajprejPotrdi")}</p>;
}

/** Vrstica stanja (zivo obmocje plosce in doka): korak in opis, po koncu izid. Kode naloge v njej ni (anketa bi jo brala znova). */
export function vrsticaNadzora(st: { faza: string; korak: number; najvec: number; opis: string; izid: string }): string {
  return TECE.has(st.faza)
    ? `${t2("zankaDela").replace("{k}", String(st.korak)).replace("{n}", String(st.najvec))}${st.opis ? ` · ${st.opis}` : ""}`
    : st.faza === "ustavljeno"
      ? `${st.izid} ${t2("zankaUstavljena")}`
      : st.izid;
}

/** Toliko casa po prikazu novega vprasanja »Dovoli« ne sprejme klika ali tipke. */
const ZAMIK_DOVOLI_MS = 500;

/** Klice `ob`, ko sta bila vidna oba konca besedila (ne nujno hkrati: dolg seznam se pomika). */
export function obCelem(ob: () => void): (vnosi: readonly { target: unknown; isIntersecting: boolean }[]) => void {
  const videno = new Set<unknown>();
  return (vnosi) => {
    for (const v of vnosi) if (v.isIntersecting) videno.add(v.target);
    if (videno.size === 2) ob();
  };
}

/** Besedilo vprasanja; `onCelo`, ko je lastnik videl zacetek in konec. Brez IntersectionObserver se ne klice (koraka se takrat ne da dovoliti). */
export function BesediloVprasanja({ besedilo, onCelo }: { besedilo: string; onCelo?: () => void }) {
  const zacetek = useRef<HTMLSpanElement>(null);
  const konec = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!onCelo || !zacetek.current || !konec.current || typeof IntersectionObserver === "undefined") return;
    const o = new IntersectionObserver(obCelem(onCelo));
    o.observe(zacetek.current);
    o.observe(konec.current);
    return () => o.disconnect();
  }, [besedilo, onCelo]);
  return <><span ref={zacetek} />{besedilo}<span ref={konec} /></>;
}

/** »Dovoli enkrat«: drugi klik dvojnega klika (npr. na sliko ogleda) in klik tik po prikazu vprasanja nista odgovor nanj. Tipkovnica ima detail 0. */
export function GumbDovoli({ zaposlen, prikazan, onDovoli, napis = "zankaDovoli", namig }: { zaposlen: boolean; prikazan: { readonly current: number }; onDovoli: () => void; napis?: Beseda2; namig?: string }) {
  return (
    <button type="button" className={GUMB} disabled={zaposlen} title={namig} onClick={(e) => { if (e.detail <= 1 && performance.now() - prikazan.current >= ZAMIK_DOVOLI_MS) onDovoli(); }}>
      {t2(napis)}
    </button>
  );
}

/** Kaj velja, pove gumb, ne besedilo; Enter med delom dopolni (nicesar ne zavrze). */
export const ukazSmeri = (tece: boolean, gumb: { value?: string } | null | undefined): "cilj" | "dopolni" => (tece && gumb?.value !== "cilj" ? "dopolni" : "cilj");

/**
 * Vnos cilja, med delom pa »Dopolni« (cilj ostane) in »Spremeni« (nov cilj). Lastnik 22. 12. 2026: »lahko kadarkoli dopolnim nalogo ali jo
 * ustavim ali spremenim nalogo«, zato tudi med potrditvijo.
 */
export function ObrazecSmeri({ vnosId, namigId, tece, caka, zaposlen, cilj, onCilj, onOddaj }: {
  vnosId: string; namigId: string; tece: boolean; caka: boolean; zaposlen: boolean; cilj: string; onCilj: (v: string) => void; onOddaj: (e: FormEvent) => void;
}) {
  return (
    <form className="flex flex-wrap gap-2" onSubmit={onOddaj}>
      <label htmlFor={vnosId} className="sr-only">{t2(tece ? "zankaNovaSmer" : "zankaCilj")}</label>
      <input
        id={vnosId}
        value={cilj}
        maxLength={1000}
        autoComplete="off"
        placeholder={t2(tece ? "zankaNovaSmer" : "zankaCilj")}
        onChange={(e) => onCilj(e.target.value)}
        aria-describedby={caka ? namigId : undefined}
        className="min-h-[44px] min-w-0 flex-1 rounded-full border border-[var(--color-rule)] bg-transparent px-3"
      />
      <button type="submit" className={GUMB} title={tece ? t2("zankaDopolniNamig") : undefined} disabled={zaposlen || !cilj.trim()}>{t2(tece ? "zankaDopolni" : "zankaZacni")}</button>
      {tece ? <button type="submit" value="cilj" className={GUMB} title={t2("zankaSpremeniNamig")} disabled={zaposlen || !cilj.trim()}>{t2("zankaSpremeni")}</button> : null}
      {caka ? <NamigPotrditve id={namigId} /> : null}
    </form>
  );
}

/** Plosca nadzora na strani Pogovor / Naloge: izris iz podanega stanja in ZE zgrajenih gumbov (izvozen za preizkus izrisa). */
export function PloscaNadzora({ st, nId, namigId, zVnosom, gumbi, vprasanje, predogled, odprla, obrazecSmeri, obStrani, odgovor, napaka }: {
  st: Stanje; nId: string; namigId: string; zVnosom: boolean;
  gumbi: Pick<DelZanke["gumbi"], "ustavi" | "dovoli" | "zavrni" | "nadaljuj" | "naredilSem" | "zapriZaslon">;
  vprasanje?: ReactNode; predogled?: ReactNode; odprla: string; obrazecSmeri: ReactNode;
  /** obrazec vprasanja ob strani (samo med delom in z vnosom) */
  obStrani: ReactNode; odgovor: string; napaka: string;
}) {
  const tece = TECE.has(st.faza);
  const konec = st.faza === "koncano" || st.faza === "ustavljeno";
  const caka = st.faza === "caka_potrditev";
  const vrstica = caka && vprasanje ? <>{vrsticaNadzora({ ...st, opis: "" })} · {vprasanje}</> : vrsticaNadzora(st);
  // potek in trajanje zadnjega koraka (nova polja streznika, brana obrambno; isto branje kot dok)
  const koraki = potekZanke(st.potek);
  const trajanje = trajanjeKoraka(st.trajanje);
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-[var(--color-rule)] bg-[var(--color-sheet)] p-2 text-sm whitespace-pre-line [overflow-wrap:anywhere]" aria-labelledby={nId}>
      <div className="flex flex-wrap items-center gap-2">
        <strong id={nId}>{t2("zankaNaslov")}</strong>
        <KodaNaloge koda={st.koda} />
        {tece || konec ? <ZnackaStanja stanje={stanjeZanke(st.faza)} podrobno={caka ? t2("zankaPotrditev") : undefined} /> : null}
        <span className="rounded-full border border-[var(--color-rule)] px-2 text-[0.8125rem] text-[var(--color-moss)]">{t2(st.zaslon === "svoj" ? "zankaSvoj" : "zankaTvoj")}</span>
        {tece ? <div className="ml-auto flex flex-wrap gap-2">{gumbi.ustavi}</div> : null}
      </div>
      {st.cilj && tece ? <p className="text-[0.8125rem] font-semibold">{st.cilj}</p> : null}
      <p role="status" aria-live="polite" className="text-[0.8125rem] font-semibold">{ukazSTelefona(st)}</p>
      <p role="status" aria-live="polite" className="text-[0.8125rem]">
        {vrstica}
      </p>
      {tece && st.zadnje ? <p className="text-[0.8125rem] text-[var(--color-moss)]">{t2("zankaZadnje").replace("{d}", st.zadnje)}</p> : null}
      {(tece || konec) && mejnikBesedilo(st.mejnik) ? <p className="text-[0.8125rem] text-[var(--color-moss)]">{mejnikBesedilo(st.mejnik)}</p> : null}
      {(tece || konec) && (koraki.length || trajanje) ? (
        <details className="text-[0.8125rem]">
          <summary className="cursor-pointer text-[var(--color-moss)]">{t2("zankaPotek")}</summary>
          {koraki.length ? <ol className="mt-1 list-decimal pl-5">{koraki.map((k, i) => <li key={i}>{k}</li>)}</ol> : null}
          {trajanje ? <p className="mt-1 text-[var(--color-moss)]">{trajanjeBesedilo(t2("zankaTrajanje"), trajanje)}</p> : null}
        </details>
      ) : null}
      {caka ? predogled : null}
      {caka ? (
        <div className="flex flex-wrap gap-2">
          {gumbi.dovoli}
          {gumbi.zavrni}
        </div>
      ) : null}
      {st.faza === "polovica" ? gumbi.nadaljuj : null}
      {st.faza === "caka_tebe" ? gumbi.naredilSem : null}
      {odprla ? <p className="text-[0.8125rem] text-[var(--color-moss)]">{odprla}</p> : null}
      {gumbi.zapriZaslon}
      {/* med delom povsod, kjer je nadzor (tudi Pogovor in ogled zaslona): polje pogovora pise Lini, ne tekoci nalogi */}
      {zVnosom || tece ? obrazecSmeri : null}
      {obStrani}
      {zVnosom ? <p role="status" aria-live="polite" className="text-[0.8125rem]">{odgovor}</p> : null}
      {napaka ? <p role="alert" className="text-[0.8125rem] text-[var(--color-signal)]">{napaka}</p> : null}
    </section>
  );
}

export function NadzorZanke({ zVnosom = true, napoved = false, onStanje, onTocka, dok }: {
  /** Linin dok v glavi: izrise, kar vrne ta funkcija (tudi v mirovanju; null = stanje se ni znano) */
  dok?: (d: DelZanke | null) => ReactNode;
  /** ogled: ko zanka caka tocko v oknu brez drevesa, dobi ukaz zanjo (z zetonom tega vprasanja), sicer null */
  onTocka?: (izberi: ((x: number, y: number) => void) | null) => void;
  zVnosom?: boolean;
  /** dok: stalno zivo obmocje za bralnik zaslona (korak, konec); plosca na strani ima svoje */
  napoved?: boolean;
  /** Domov (plosca pozornosti) bere isto stanje, brez druge poizvedbe */
  onStanje?: (z: ZankaPozornosti | null) => void;
}) {
  const [surovo, setSt] = useState<Stanje | null>(null);
  const st = zVprasanjem(surovo);
  const [cilj, setCilj] = useState("");
  const [napaka, setNapaka] = useState("");
  const [zaposlen, setZaposlen] = useState(false);
  const zivo = useRef(true);
  const nId = useId();
  const vnosId = useId();
  const obId = useId();
  const namigId = useId();
  const tece = !!st && TECE.has(st.faza);
  const caka = st?.faza === "caka_potrditev";
  // cas prikaza vprasanja za GumbDovoli; layout: zapisan pred izrisom, da prehiter klik ne vidi casa prejsnjega vprasanja
  const prikazan = useRef(0);
  useLayoutEffect(() => {
    prikazan.current = performance.now();
  }, [caka, st?.zeton]);
  // po koncu dela dok ostane z izidom in Zapri Linin zaslon, dokler ga uporabnik ne skrije (samo za delo, ki ga je videl)
  const [koncanPrikaz, setKoncanPrikaz] = useState(false);
  useEffect(() => {
    if (tece) setKoncanPrikaz(true);
  }, [tece]);
  // skrit konec se plosci ne poslje vec (sicer »Končano 1« ob kartici, ki kaze mirovanje)
  useEffect(() => {
    onStanje?.(zankaZaPlosco(st ? { faza: st.faza, cilj: st.cilj, opis: st.opis, izid: st.izid } : null, koncanPrikaz));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- samo polja, ki jih plosca kaze: `st` je ob vsakem branju nov objekt, onStanje pa nova funkcija ob vsakem izrisu starsa
  }, [st?.faza, st?.cilj, st?.opis, st?.izid, koncanPrikaz]);
  // vracanje fokusa, ko gumb izgine (Ustavi, Skrij, Dovoli): dok.tsx

  const osvezi = useCallback(() => void zankaZaslonaStanjeFn().then((n) => zivo.current && setSt(n)).catch(() => undefined), []);
  useEffect(() => {
    zivo.current = true;
    osvezi();
    window.addEventListener("focus", osvezi);
    return () => {
      zivo.current = false;
      window.removeEventListener("focus", osvezi);
    };
  }, [osvezi]);
  // stanje se bere samo, ko zanka tece (ne stalno)
  useEffect(() => {
    if (!tece) return;
    const t = window.setInterval(osvezi, OSVEZI_MS);
    return () => window.clearInterval(t);
  }, [tece, osvezi]);
  // v mirovanju redko preveri, ali se je delo zacelo (trak in nadzor na Pogovoru)
  useEffect(() => {
    if (tece) return;
    return intervalVidno(osvezi, OSVEZI_MIRUJE_MS);
  }, [tece, osvezi]);

  const poslji = useCallback(async (data: { ukaz: Ukaz | "cilj" | "dopolni" | "tocka"; besedilo?: string; koncan?: boolean; zeton?: string; x?: number; y?: number }) => {
    setNapaka("");
    setZaposlen(true);
    try {
      const n = await zankaZaslonaUkazFn({ data });
      if (zivo.current) setSt(n);
      const razlog = UKAZ_NE_VELJA[(n as { izidUkaza?: string }).izidUkaza ?? ""];
      // ustavitev naloge, ki je ravnokar koncala, je izpolnjena
      if (!razlog || data.ukaz === "ustavi") return true;
      if (zivo.current) setNapaka(t2(razlog));
      return false;
    } catch {
      if (zivo.current) setNapaka(t2("zankaNapaka"));
      return false;
    } finally {
      if (zivo.current) setZaposlen(false);
    }
  }, []);

  // L1b: predogled slike okna; »Dovoli« je mogoc sele, ko lastnik sliko vidi. Slika ostane samo v tem oknu, dokler vprasanje caka
  const [slika, setSlika] = useState({ zeton: "", url: "" });
  const zetonSlike = st?.predogled ? st.zeton : "";
  useEffect(() => {
    setSlika({ zeton: "", url: "" });
    if (!zetonSlike) return;
    let velja = true;
    void zankaZaslonaUkazFn({ data: { ukaz: "predogled", zeton: zetonSlike } })
      .then((n) => velja && setSlika({ zeton: zetonSlike, url: n.slikaOkna ?? "" }))
      .catch(() => velja && setNapaka(t2("zankaNapaka")));
    return () => {
      velja = false;
    };
  }, [zetonSlike]);
  const slikaVidna = !!zetonSlike && slika.zeton === zetonSlike && slika.url !== "";

  // vsako vprasanje (nacrt, obrazec, tudi en korak: pove besedilo okna in kaj se izgubi) sme lastnik dovoliti sele, ko je videl njegov zacetek in konec
  const [celZeton, setCelZeton] = useState("");
  const zetonVprasanja = st?.vprasanje?.zeton ?? "";
  const onCelo = useCallback(() => setCelZeton(zetonVprasanja), [zetonVprasanja]);
  const celoVideno = !zetonVprasanja || celZeton === zetonVprasanja;
  const zaprto = zaposlen || (!!zetonSlike && !slikaVidna) || !celoVideno;
  const namigDovoli = celoVideno ? undefined : t2("zankaNacrtPreberi");

  const zetonTocke = st?.tocka ? st.zeton : "";
  useEffect(() => {
    onTocka?.(zetonTocke ? (x, y) => void poslji({ ukaz: "tocka", x, y, zeton: zetonTocke }) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- samo ob drugem vprasanju; onTocka je nova funkcija ob vsakem izrisu starsa
  }, [zetonTocke, poslji]);

  // Esc ustavi zanko (ustavitev je vedno varna); samo, ko tece. Poslusalec tipke in vrstni red sta v esc-ustavi.ts: isti Esc ustavi
  // tudi pogovor (odgovor, govor, samodejni posnetek), ukaz pa gre strezniku enkrat, tudi ko nadzor kazeta dok in plosca hkrati.
  useEffect(() => {
    if (!tece) return;
    return obEscUstavi("zanka", () => void poslji({ ukaz: "ustavi" }));
  }, [tece, poslji]);

  // vprasanje ob strani (OpenAgentd /btw): svoj vnos, zanka tece naprej, smer se ne spremeni
  const [vprasanje, setVprasanje] = useState("");
  const [odgovor, setOdgovor] = useState("");
  // smer ob zacetku vprasanja: odgovor za staro smer se zavrze (CodeRabbit 0.2.55)
  const ciljRef = useRef(st?.cilj);
  ciljRef.current = st?.cilj;
  // odgovor velja za delo, ob katerem je bil dan: nov cilj ali konec dela ga pobrise (celoten pregled 0.2.55)
  useEffect(() => setOdgovor(""), [st?.cilj, tece]);
  // locen zaposlen: vprasanje (do 30 s) ne zaklene Dovoli / Zavrni (pregled ecc 19. 12.)
  const [sprasujem, setSprasujem] = useState(false);
  // zaklep pred await: dvojni klik ne poslje dveh vprasanj (stanje se osvezi sele po izrisu)
  const sprasujemRef = useRef(false);
  async function vprasajObStrani(e: FormEvent) {
    e.preventDefault();
    const b = vprasanje.trim();
    if (!b || sprasujemRef.current) return;
    sprasujemRef.current = true;
    const zacetniCilj = ciljRef.current;
    setNapaka("");
    setSprasujem(true);
    try {
      const r = await zankaZaslonaUkazFn({ data: { ukaz: "ob_strani", besedilo: b } });
      if (!zivo.current || ciljRef.current !== zacetniCilj) return;
      setOdgovor("");
      // brez odgovora vnos ostane, razlog je v role="alert"
      if (r.napaka) setNapaka(t2(NAPAKA_OB_STRANI[r.napaka]));
      else (setOdgovor(r.odgovor ?? ""), setVprasanje(""));
    } catch {
      if (zivo.current) setNapaka(t2("zankaNapaka"));
    } finally {
      sprasujemRef.current = false;
      if (zivo.current) setSprasujem(false);
    }
  }

  async function oddaj(e: FormEvent) {
    e.preventDefault();
    const ukaz = ukazSmeri(tece, (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null);
    const b = cilj.trim();
    if (!b) return;
    // cel vnos ob Enter ali kliku je koncan stavek; ce ukaz ni veljal, besedilo ostane v polju
    if (await poslji({ ukaz, besedilo: b, koncan: true })) setCilj("");
  }

  if (!st) return dok ? <>{dok(null)}</> : null;
  const konec = st.faza === "koncano" || st.faza === "ustavljeno";
  const vrstica = vrsticaNadzora(st);
  // dok: en stalen element zivega obmocja (isti polozaj v drevesu, napove tudi konec)
  const zivoObmocje = napoved ? <p className="sr-only" role="status" aria-live="polite">{nadzorNapove(st.faza, tece, konec) ? vrstica : ""}</p> : null;
  // gumbi z zetonom so zgrajeni ENKRAT; uporabita jih plosca spodaj in dok
  const gUstavi = (
    <button type="button" className={`${GUMB} border-[var(--color-signal)] font-semibold text-[var(--color-signal)]`} aria-keyshortcuts="Escape" title={t2("zankaUstaviNamig")} onClick={() => void poslji({ ukaz: "ustavi" })}>
      {t2("zankaUstavi")}
    </button>
  );
  const gSkrij = <button type="button" className={GUMB} onClick={() => setKoncanPrikaz(false)}>{t2("zankaSkrij")}</button>;
  const gDovoli = <GumbDovoli zaposlen={zaprto} prikazan={prikazan} napis={st.vprasanje?.vrsta === "nacrt" ? "zankaDovoliNacrt" : "zankaDovoli"} namig={namigDovoli} onDovoli={() => void poslji({ ukaz: "dovoli", zeton: st.zeton })} />;
  const gZavrni = <button type="button" className={GUMB} disabled={zaposlen} onClick={() => void poslji({ ukaz: "zavrni", zeton: st.zeton })}>{t2("zankaZavrni")}</button>;
  const gNadaljuj = <button type="button" className={`${GUMB} self-start`} disabled={zaposlen} onClick={() => void poslji({ ukaz: "nadaljuj", zeton: st.zeton })}>{t2("zankaNadaljuj")}</button>;
  const odprla = konec && st.odprto.length ? t2("zankaOdprla").replace("{seznam}", st.odprto.join(", ")) : "";
  const gZapriZaslon = konec && st.zaslon === "svoj" ? (
    <button type="button" className={`${GUMB} self-start`} disabled={zaposlen} onClick={() => void poslji({ ukaz: "zapri_zaslon" })}>{t2("zankaZapriZaslon")}</button>
  ) : null;
  const gNaredilSem = <button type="button" className={`${GUMB} self-start`} disabled={zaposlen} onClick={() => void poslji({ ukaz: "naredil_sem", zeton: st.zeton })}>{t2("zankaNaredilSem")}</button>;
  const obrazecSmeri = <ObrazecSmeri vnosId={vnosId} namigId={namigId} tece={tece} caka={caka} zaposlen={zaposlen} cilj={cilj} onCilj={setCilj} onOddaj={(e) => void oddaj(e)} />;
  const gumbi = { ustavi: gUstavi, dovoli: gDovoli, zavrni: gZavrni, nadaljuj: gNadaljuj, naredilSem: gNaredilSem, skrij: gSkrij, zapriZaslon: gZapriZaslon };
  // nacrt: samo, ko ga zanka prav zdaj sprejme; ZA »Zavrni«, da bliznjica doka (prvi gumb po imenu) ne pristane na dovoljenju
  if (vprasanjeOkna(surovo)?.moznosti.includes("samo_prvi")) gumbi.zavrni = <>{gumbi.zavrni}<GumbDovoli napis="zankaSamoPrvi" zaposlen={zaprto} prikazan={prikazan} namig={namigDovoli} onDovoli={() => void poslji({ ukaz: "samo_prvi", zeton: st.zeton })} /></>;
  const predogled = !zetonSlike ? null : slikaVidna ? (
    <img src={slika.url} alt={t2("zankaPredogled")} className="max-h-[50vh] max-w-full self-start rounded border border-[var(--color-rule)] object-contain" />
  ) : (
    <p className="text-[0.8125rem]">{t2("zankaPredogledNalagam")}</p>
  );
  const vprasanoZdaj = caka && st.vprasanje ? <BesediloVprasanja besedilo={st.opis} onCelo={onCelo} /> : undefined;
  if (dok) {
    return (
      <>{zivoObmocje}
        {dok({ st, naloga: nalogaZanke(st), koncanViden: konec && koncanPrikaz, mejnik: mejnikBesedilo(st.mejnik), vprasanje: vprasanoZdaj, predogled, napaka, gumbi, odprla, obrazecSmeri })}
      </>
    );
  }
  if (!tece && !konec && !zVnosom) return null;

  const obStrani = zVnosom && tece ? (
    <form className="flex flex-wrap gap-2" onSubmit={(e) => void vprasajObStrani(e)}>
      <label htmlFor={obId} className="sr-only">{t2("zankaObStraniVnos")}</label>
      <input
        id={obId}
        value={vprasanje}
        maxLength={400}
        autoComplete="off"
        placeholder={t2("zankaObStraniVnos")}
        onChange={(e) => setVprasanje(e.target.value)}
        className="min-h-[44px] min-w-0 flex-1 rounded-full border border-[var(--color-rule)] bg-transparent px-3"
      />
      <button type="submit" className={GUMB} disabled={sprasujem || !vprasanje.trim()}>{t2("zankaObStrani")}</button>
    </form>
  ) : null;
  return <PloscaNadzora st={st} nId={nId} namigId={namigId} zVnosom={zVnosom} gumbi={gumbi} vprasanje={vprasanoZdaj} predogled={predogled} odprla={odprla} obrazecSmeri={obrazecSmeri} obStrani={obStrani} odgovor={odgovor} napaka={napaka} />;
}
