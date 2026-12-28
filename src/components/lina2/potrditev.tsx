import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { t2 } from "./besedila.ts";

/**
 * Cela potrditev (0.2.64, varnost): lastnik sme dovoliti samo korak, katerega besedilo je prebral od zacetka do konca. Pravilo je SAMO tu; uporabi
 * ga vsako mesto odlocitve: besedilo v BesediloVprasanja, »Dovoli« v VrataDovoli, vmes VrsticaPotrditve (kaj manjka). Steje zvezno prebrani del:
 * kar je na zaslonu, steje samo, ce se stika z ze prebranim, ali ce je na zaslonu hkrati vse. Kolesce, dotik, puscice, PageDown in »Pokaži vse«
 * vrata odprejo; skok (End, Home, drsnik, »Potek«, fokus na gumb pod besedilom) jih ne. Do takrat lahko lastnik korak samo zavrne ali ustavi delo.
 */

/** Zaokrozevanje polozajev ni vrzel v branju. */
const DOTIK = 1;
/** Brskalnik pomik po skoku izrisuje 170-250 ms (izmerjeno) in ga vnos v tem casu ne ustavi, zato tak vnos se ni branje. */
const PRELET_MS = 300;

/** celo = prebrano do konca; okno = koliko visine besedila je tu sploh lahko vidno naenkrat; odrezano = besedilo je visje od okna. */
export type Meritev = { celo: boolean; okno: number; odrezano: boolean };

/**
 * Meri branje vsebine elementa `koren`, dokler je ne odjavi; `ob` dobi vsako meritev. Meri ob pomiku kateregakoli dela strani in ob spremembi
 * velikosti, `izmeri` pa ob drugih spremembah razporeda.
 */
export function spremljajBranje(koren: Element, ob: (m: Meritev) => void): { izmeri: () => void; odjavi: () => void } {
  const obseg = document.createRange();
  const odstavek = koren.parentElement!;
  // vsak del vprasanja (slika okna, besedilo) posebej: slika, ki se nalozi nad ze prebranim besedilom, je se neprebrana
  const deli = new WeakMap<Node, { prebrano: number; visina: number }>();
  // cas skoka; do naslednjega vnosa, s katerim lastnik bere, se prebrano ne podaljsa (konec pomika o tem ne odloca: javi ga tudi tuj pomik)
  let skok: number | null = null;
  let pomik = 0;
  const minilo = (od: number) => performance.now() - od >= PRELET_MS;
  const izmeri = () => {
    const meje = Array.from(koren.childNodes, (del) => {
      obseg.selectNode(del);
      const { top, bottom } = obseg.getBoundingClientRect();
      return { del, zacetek: top, konec: bottom };
    }).filter((m) => m.konec - m.zacetek >= 1);
    const [prvi, zadnji] = [meje[0], meje.at(-1)];
    if (!prvi || !zadnji) return; // mesto je skrito
    // do dna odstavka, ne samo do dna crk: sicer je zadnja vrstica se pod zabrisanim robom
    zadnji.konec = Math.max(zadnji.konec, odstavek.getBoundingClientRect().bottom);
    let [vrh, dno, okno] = [0, innerHeight, innerHeight];
    for (let p: Element | null = odstavek; p; p = p.parentElement) {
      const slog = getComputedStyle(p);
      if (slog.overflowY !== "visible") {
        const r = p.getBoundingClientRect();
        vrh = Math.max(vrh, r.top);
        dno = Math.min(dno, r.bottom);
        okno = Math.min(okno, p.clientHeight);
      }
      if (slog.position === "fixed") break; // pogovorno okno (ogled zaslona): stran pod njim ga ne reze
    }
    // po skoku velja sele, ko besedilo miruje, ne v okvirju, ki ga skok samo preleti (naslednja meritev: izris vsako sekundo)
    const vseHkrati = vrh <= prvi.zacetek + DOTIK && dno >= zadnji.konec - DOTIK && (skok === null || minilo(Math.max(skok, pomik)));
    let celo = true;
    for (const { del, zacetek, konec } of meje) {
      const visina = konec - zacetek;
      const d = deli.get(del) ?? { prebrano: 0, visina };
      // zraste: prebrano ostane, novi del se manjka. Nizji prelom: na pol prebrana visina ne pove vec, do kod; v celoti prebrano velja tudi, ko se
      // prejsnji prelom vrne (»Potek« odprt in zaprt)
      if (visina < d.visina - DOTIK && d.prebrano < d.visina - DOTIK) d.prebrano = 0;
      d.visina = visina;
      if (vseHkrati) d.prebrano = Math.max(d.prebrano, visina);
      else if (skok === null && vrh - zacetek <= d.prebrano + DOTIK) d.prebrano = Math.max(d.prebrano, Math.min(dno - zacetek, visina));
      deli.set(del, d);
      celo &&= d.prebrano >= visina - DOTIK;
    }
    ob({ celo, okno, odrezano: zadnji.konec - prvi.zacetek > okno + DOTIK });
  };
  const naPomik = () => {
    pomik = performance.now();
    izmeri();
  };
  const skoci = () => void (skok = performance.now());
  const bere = () => {
    if (skok !== null && !minilo(skok)) return;
    skok = null;
    izmeri(); // kar je na zaslonu pred pomikom
  };
  const naTipko = (e: KeyboardEvent) => {
    if (/^(End|Home)$/.test(e.key) || (e.metaKey && e.key.startsWith("Arrow"))) skoci();
    else if (/^(Page|Arrow)(Up|Down)$|^ $/.test(e.key)) bere();
  };
  const naPritisk = (e: PointerEvent) => {
    const [cilj, miska] = [e.target as Element, e.pointerType === "mouse"];
    // drsnik nima svojega elementa: pritisk nanj dobi okvir, ki se pomika. Dotik sme stran pomikati tudi od tam, zato je drsnik samo na robu
    if (cilj.contains(koren) && !odstavek.contains(cilj) && (miska || e.offsetX >= cilj.clientWidth)) skoci();
    else if (!miska || odstavek.contains(cilj)) bere();
  };
  const velikosti = new ResizeObserver(izmeri);
  for (let p: Element | null = odstavek; p; p = p.parentElement) velikosti.observe(p);
  const zajem = { capture: true, passive: true };
  document.addEventListener("scroll", naPomik, zajem);
  window.addEventListener("resize", izmeri);
  window.addEventListener("wheel", bere, zajem);
  window.addEventListener("keydown", naTipko, zajem);
  window.addEventListener("pointerdown", naPritisk, zajem);
  izmeri();
  return {
    izmeri,
    odjavi: () => {
      velikosti.disconnect();
      document.removeEventListener("scroll", naPomik, zajem);
      window.removeEventListener("resize", izmeri);
      window.removeEventListener("wheel", bere, zajem);
      window.removeEventListener("keydown", naTipko, zajem);
      window.removeEventListener("pointerdown", naPritisk, zajem);
    },
  };
}

/**
 * Besedilo vprasanja. `children`: ze izrisano ISTO besedilo; `pred`: kar je del vprasanja in stoji pred besedilom (predogled slike okna), zato
 * mora biti videno tudi to.
 */
export function BesediloVprasanja({ besedilo, onBranje, pred, children }: { besedilo: string; onBranje?: (m: Meritev) => void; pred?: ReactNode; children?: ReactNode }) {
  const koren = useRef<HTMLSpanElement>(null);
  const branje = useRef<ReturnType<typeof spremljajBranje>>(null);
  // layout: kratko besedilo je prebrano, se preden se stran izrise (vrata in stavek pod besedilom ne utripnejo)
  useLayoutEffect(() => {
    if (!onBranje || !koren.current) return;
    const b = (branje.current = spremljajBranje(koren.current, onBranje));
    return () => {
      b.odjavi();
      branje.current = null;
    };
  }, [onBranje]);
  // stanje zanke se bere vsako sekundo in vsakic izrise znova: takrat se ujame tudi premik razporeda brez pomika in brez spremembe velikosti
  useEffect(() => branje.current?.izmeri());
  return <span ref={koren}>{pred}{children ?? besedilo}</span>;
}

type Korak = { zeton: string; opis: string; zadnje?: string; cilj?: string };
export const besediloKoraka = (st: Korak | undefined): string => st?.opis || st?.zadnje || st?.cilj || "";

/**
 * Kaj je lastnik od vprasanja `kljuc` ze prebral. `delno`: celo besedilo ni bilo vidno takoj, zato stavek pod njim ostane do konca vprasanja;
 * `drsi`: obmocje se pomika samo, zato je ob stavku »Pokaži vse«; `vse`: razsirjeno (null: se ni odloceno, glej NIZKO); `okno`: v kako visokem
 * oknu je bilo vidno vse hkrati (0: prebrano s pomikom); `krog`: steje branja.
 */
export type VidenoBesedilo = { kljuc: string; celo: boolean; delno: boolean; drsi: boolean; vse: boolean | null; okno: number; krog: number };
const NOVO: VidenoBesedilo = { kljuc: "", celo: false, delno: false, drsi: false, vse: null, okno: 0, krog: 0 };
/** Dva koraka kolesca (po 53 px; v Windows je en korak 100 px): v nizjem obmocju korak preskoci vrstico, zato se »Pokaži vse« pokaze samo. */
const NIZKO = 106;
/** Novo vprasanje (drug zeton ali besedilo) zacne znova; brez kljuca ni kaj dovoliti. */
export const videnoZa = (s: VidenoBesedilo, kljuc: string): VidenoBesedilo => (kljuc && s.kljuc === kljuc ? s : { ...NOVO, kljuc });
/**
 * Stanje po meritvi. Kar je bilo samo hkrati na zaslonu v visjem oknu (stran se je se nalagala, »Pokaži manj«, manjse okno) in je zdaj odrezano, ne
 * steje vec: branje se zacne znova. Kdor je besedilo prebral s pomikom, ga je prebral za vsako visino. Vprasanje, ki po branju zraste (pozno
 * nalozena slika), vrata zapre, isto branje pa tece naprej.
 */
export function poMeritvi(v: VidenoBesedilo, m: Meritev, drsi: boolean): VidenoBesedilo {
  if (v.celo && m.odrezano && m.okno < v.okno - 10) return { ...v, celo: false, delno: true, krog: v.krog + 1 };
  if (m.celo) return v.celo ? v : { ...v, celo: true, okno: m.odrezano ? 0 : m.okno };
  // prva meritev je se pred umikom podatkov o nalogi, zato o razsiritvi odloca sele naslednja
  const vse = v.vse ?? (v.drsi && drsi && m.okno < NIZKO ? true : null);
  return !v.celo && v.delno && (v.drsi || !drsi) && vse === v.vse ? v : { ...v, celo: false, delno: true, drsi: v.drsi || drsi, vse };
}

export type CelaPotrditev = Pick<VidenoBesedilo, "celo" | "delno" | "drsi"> & { vse: boolean; obmocje: RefObject<HTMLDivElement | null>; onBranje: (m: Meritev) => void; onVse: () => void };

/**
 * `prikazano` = besedilo je na tem mestu izrisano; dokler ni (zaprta razsiritev doka) ali koraka ni, `celo` ne velja. `obmocje` je za mesta, kjer se
 * besedilo pomika v svojem okvirju (ObmocjePotrditve); drugje (plosca nadzora) se pomika s tem, kar je okrog njega.
 */
export function useCelaPotrditev(st: Korak | undefined, prikazano: boolean): CelaPotrditev {
  const kljuc = prikazano && besediloKoraka(st) ? `${st!.zeton}|${besediloKoraka(st)}` : "";
  const obmocje = useRef<HTMLDivElement>(null);
  const [s, setS] = useState(NOVO);
  const { celo, delno, drsi, krog, vse: izbira } = videnoZa(s, kljuc);
  const vse = !!izbira;
  const klik = useRef(false);
  const onBranje = useCallback((m: Meritev) => {
    const o = obmocje.current;
    const poKrogu = (v: VidenoBesedilo) => (v.krog === krog ? poMeritvi(v, m, !!o && o.scrollHeight > o.clientHeight + 1) : v);
    setS((p) => {
      const v = videnoZa(p, kljuc);
      const n = poKrogu(v);
      return n === v && p.kljuc === kljuc ? p : n;
    });
  }, [kljuc, krog]);
  const onVse = useCallback(() => {
    klik.current = true;
    setS((p) => ({ ...videnoZa(p, kljuc), vse: !videnoZa(p, kljuc).vse }));
  }, [kljuc]);
  // novo vprasanje, novo branje in »Pokaži vse« se zacnejo na zacetku besedila
  const prejsnji = useRef("");
  useLayoutEffect(() => {
    const novo = !!kljuc && prejsnji.current !== kljuc;
    prejsnji.current = kljuc;
    if (!celo && (novo || krog || vse) && obmocje.current) obmocje.current.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `celo` se samo prebere: konec branja obmocja ne premakne
  }, [kljuc, krog, vse]);
  // po kliku dobi besedilo fokus: PageDown, puscice in presledek ga pomikajo, bralnik zaslona ga bere od zacetka
  useEffect(() => {
    if (vse && klik.current) obmocje.current?.focus();
    klik.current = false;
  }, [vse]);
  return { celo, delno, drsi, vse, obmocje, onBranje, onVse };
}

/** Drsno obmocje z besedilom koraka; zunaj potrditve navaden ovoj na istem mestu v drevesu. */
export function ObmocjePotrditve({ p, caka, className, children }: { p: CelaPotrditev; caka: boolean; className: string; children: ReactNode }) {
  return (
    <div
      ref={p.obmocje}
      className={className}
      {...(caka ? { role: "group", tabIndex: 0, "aria-label": t2("potrBesedilo"), "data-potrditev": "", "data-drsi": p.drsi ? "" : undefined } : {})}
    >
      {children}
    </div>
  );
}

/**
 * Med besedilom in gumbi: kaj se manjka do »Dovoli« (vidno in napovedano bralniku) in »Pokaži vse«. Kadar je celo besedilo vidno takoj, stavka ni.
 * `children` = kar je tu, kadar ni »Pokaži vse«.
 */
export function VrsticaPotrditve({ p, children }: { p: CelaPotrditev; children?: ReactNode }) {
  const stavek = !p.celo || p.delno;
  if (!stavek && !p.drsi && !children) return null;
  return (
    <div className="lina-potrditev-vrstica">
      {stavek ? <p role="status">{t2(p.celo ? "potrVideno" : "potrNajprejCelo")}</p> : null}
      {p.drsi ? <button type="button" className="lina-dok-gumb" aria-expanded={p.vse} onClick={p.onVse}>{t2(p.vse ? "potrManj" : "potrVse")}</button> : children}
    </div>
  );
}

/**
 * Predogled dejanja s pravilom branja; `meri` = ob njem je »Dovoli«. `pred`: berljiv povzetek istega vnosa (kadar ni kar vnos sam), v istem
 * okvirju, ker bi drug drsnik branje razdelil. Znaki stojijo po vrsti (bidi-override): crke, ki se berejo z desne, bi sicer zamenjale vrstni red poti v ukazu.
 */
export function PredogledDejanja({ p, besedilo, meri, pred }: { p: CelaPotrditev; besedilo: string; meri: boolean; pred?: string }) {
  return (
    <>
      {/* ne ObmocjePotrditve: njegov data-potrditev dok in skok bereta kot mesto odlocitve zanke zaslona */}
      <div ref={p.obmocje} role="group" tabIndex={0} aria-label={t2("potrBesedilo")} dir="ltr" className={`mb-1 mt-2 overflow-auto whitespace-pre-wrap break-all font-mono text-xs ${p.vse ? "" : "max-h-48"}`}>
        {/* lasten element: sicer bi bil pritisk na drsnik okvirja videti kot pritisk v besedilo in bi poteg do dna stel kot branje */}
        <div className="[unicode-bidi:bidi-override]">
          <BesediloVprasanja besedilo={besedilo} onBranje={meri ? p.onBranje : undefined} pred={pred && pred !== besedilo.trim() ? <span className="mb-1 block font-sans [overflow-wrap:anywhere] [unicode-bidi:bidi-override] [word-break:normal]">{pred}</span> : null} />
        </div>
      </div>
      {meri ? <VrsticaPotrditve p={p} /> : null}
    </>
  );
}

/** Toliko casa po odprtju vrat klik se ne velja: lahko je bil namenjen »Pokaži vse« ali pomiku (isti zamik kot GumbDovoli po novem vprasanju). */
const ZAMIK_VRAT_MS = 500;

/** Vrata pred gumbom »Dovoli« nadzora: dokler besedilo ni bilo videno, ga ni mogoce klikniti, doseci s tipko ali z bralnikom (inert). */
export function VrataDovoli({ celo, children }: { celo: boolean; children: ReactNode }) {
  const odprta = useRef(0);
  useLayoutEffect(() => {
    odprta.current = performance.now();
  }, [celo]);
  return (
    <span className="lina-potrditev-dovoli" inert={!celo} onClickCapture={(e) => { if (!celo || performance.now() - odprta.current < ZAMIK_VRAT_MS) e.stopPropagation(); }}>
      {children}
    </span>
  );
}
