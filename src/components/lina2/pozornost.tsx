import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { intervalVidno } from "@/components/vidno-interval.ts";
import { GooglePrijavaObvestilo } from "@/components/google-prijava.tsx";
import { t } from "@/lib/lina/besedila.ts";
import { tF } from "@/lib/lina/besedila-founderos.ts";
import { kajPotrebujeTebeFn, stanjeGoogleFn } from "@/lib/lina/functions.ts";
import { googleTezava } from "@/lib/lina/google-prijava-stanje.ts";
import { jeNapakaVira, jePrijavaObvezna } from "@/lib/lina/kaj-potrebuje-tebe.ts";
import { NAPIS_OKOLJA, t2, type Beseda2 } from "./besedila.ts";
import { napisVrstice, odpriVir } from "./kaj-potrebuje-tebe.tsx";
import { MarkdownMini } from "./markdown-mini.tsx";
import { RED_SKUPIN, imaStranVira, jeOdprta, jeZamenjana, poIzginuliPotrditvi, poSkupinah, postavkePozornosti, privzetoOdprta, sporociloPlosce, viriZaPlosco, type OdprtaPodrobnost, type Postavka, type Skupina, type ViriPlosce, type ZankaPozornosti } from "./pozornost.ts";
import { ZnackaStanja } from "./znacka-stanja.tsx";
import { pokaziLininZaslon } from "./ogled-zaslona.tsx";

const OSVEZI_MS = 60_000;
/** imena stevcev; »vnos« stevca nima (naslov kartice) */
const IME_SKUPINE: Record<Exclude<Skupina, "vnos">, Beseda2> = { tece: "pozTece", koncano: "pozKoncano", neuspesno: "pozNeuspesno" };

/**
 * Branje virov »Kaj potrebuje tebe« (kajPotrebujeTebeFn) na minuto, samo ko je `aktivno`. Uporabljata ga plosca na Domovu in okvir
 * za stevec doka na drugih straneh (prej je stevec zunaj Domova ostal pri zadnji vrednosti). null = se ni odgovora ali je potrebna prijava.
 */
export function useViriPozornosti(aktivno: boolean, /** »Poskusi znova«: nova vrednost prebere takoj */ poskus = 0): ViriPlosce {
  const [viri, setViri] = useState<ViriPlosce>(null);
  useEffect(() => {
    if (!aktivno) return;
    let ziv = true;
    let zadnji = 0;
    const osvezi = () => {
      const st = ++zadnji;
      void kajPotrebujeTebeFn()
        .then((s) => (ziv && st === zadnji ? setViri(s) : undefined))
        .catch((e) => (ziv && st === zadnji ? setViri(jePrijavaObvezna(e) ? null : "napaka") : undefined));
    };
    osvezi();
    const ustavi = intervalVidno(osvezi, OSVEZI_MS);
    return () => {
      ziv = false;
      ustavi();
    };
  }, [aktivno, poskus]);
  return viri;
}

/**
 * Kartica »Čaka tebe« na Domovu (prej plosca »Potrebuje tvojo pozornost«, lastnik 20. 12. 2026): ena vrstica na postavko (stanje, kratko
 * besedilo, dejanje), podrobnosti za gumbom. Skupine so stevci v glavi; prazna ali dolga skupina je zlozena. Viri so obstojeci
 * (pozornost.ts). Stanje tajnice je v vrstici povzetka, Linin zaslon v kartici »Lina dela« (skica lastnika 20. 12. 2026).
 */
export function PozornostPlosca({ nepregledaniKlici, onOdpri, strani, kdaj, vrstice, zanka, potrditev, onPotrdi, dodatek, onVnosov, onTece, naslednje, odpri, onOdprto, onVprasanja }: {
  nepregledaniKlici: number;
  onOdpri: (stran: string) => void;
  strani?: string[];
  kdaj?: (iso: string) => string;
  /** vrstice napredka nalog (napredekNalogFn; bere jih ze kartica pogovora) */
  vrstice: readonly string[];
  /** stanje zanke na Lininem zaslonu (bere ga ze trak v glavi) */
  zanka: ZankaPozornosti | null;
  /** zadnje Linino sporocilo caka »da/ne«: predogled namere pred dejanjem (obstojeca vrata potrditve v pogovoru) */
  potrditev: { besedilo: string; samoFraza: boolean } | null;
  /** `prikazano` = besedilo namere, ki je bilo izrisano ob kliku (pogovor preveri, da je vprasanje se isto) */
  onPotrdi: (da: boolean, prikazano: string) => void;
  /** dok v glavi: stevilo postavk »Potrebuje vnos« in zahteva (cas klika), naj se ta skupina odpre in dobi fokus */
  onVnosov?: (n: number) => void;
  /** cip »Naloge v teku« na Domovu: stevilo iz ISTEGA izracuna kot kartica */
  onTece?: (n: number) => void;
  /** prazna kartica: naslednja koristna stvar (naslednji dogodek, nova naloga) */
  naslednje?: ReactNode;
  odpri?: number;
  /** zahteva `odpri` je porabljena: stars jo ponastavi, da se ob naslednjem prihodu na Domov ne ponovi */
  onOdprto?: () => void;
  /** C5: »Odpri« pri vprasanju ali tekoci nalogi odpre prav to sejo (okvir), ne praznega obrazca */
  onVprasanja?: () => void;
  /** osebni predlog (predlog-domov.tsx), ce obstaja */
  dodatek?: ReactNode;
}) {
  const id = useId();
  const [poskus, setPoskus] = useState(0);
  const viri = useViriPozornosti(true, poskus);
  const [google, setGoogle] = useState<false | "racunalnik" | "telefon">(false);
  useEffect(() => {
    let ziv = true;
    const osvezi = () => {
      // isti pogoj kot GooglePrijavaObvestilo (googleTezava): potekla ali manjka, preverba je ne potrjuje, lastnik Google uporablja
      void stanjeGoogleFn()
        .then((s) => (ziv ? setGoogle(googleTezava(s) && (s.prejeta && s.zdravje === "potekla" ? "telefon" : "racunalnik")) : undefined))
        .catch(() => undefined);
    };
    osvezi();
    const ustavi = intervalVidno(osvezi, OSVEZI_MS);
    return () => {
      ziv = false;
      ustavi();
    };
  }, []);

  const seznam = viriZaPlosco(viri, nepregledaniKlici);
  const skupine = poSkupinah(postavkePozornosti({ viri: seznam, vrstice, zanka, cakaPotrditev: potrditev !== null, googlePotekla: google !== false }));
  const skupaj = RED_SKUPIN.reduce((n, s) => n + skupine[s].length, 0);
  // rocna izbira ima prednost pred privzetim (odprta najvec ena skupina); »vnos« stevca nima, zato je odprt vedno, kadar kaj caka
  const [rocno, setRocno] = useState<Partial<Record<Skupina, boolean>>>({});
  const [podrobno, setPodrobno] = useState<OdprtaPodrobnost>(null);
  // potrditev: kljuc razsiritve je besedilo namere (zamenjano vprasanje jo zapre); druge postavke samo id
  const kljuc = (p: Postavka) => (p.vrsta === "potrditev" ? potrditev?.besedilo ?? "" : "");
  const brezPotrditve = potrditev === null;
  useEffect(() => {
    if (brezPotrditve) setPodrobno(poIzginuliPotrditvi);
  }, [brezPotrditve]);
  const privzeta = privzetoOdprta({ vnos: skupine.vnos.length, tece: skupine.tece.length, koncano: skupine.koncano.length, neuspesno: skupine.neuspesno.length });
  const odprta = (s: Skupina) => rocno[s] ?? privzeta === s;
  const stevci = RED_SKUPIN.filter((s) => s !== "vnos").filter((s) => skupine[s].length > 0);
  const koren = useRef<HTMLElement>(null);
  const notri = useRef(false);
  // gumb s fokusom je izginil (Zavrni, Potrdi, Preklici ali zaprta razsiritev): fokus gre na kartico, nikoli na drug ukaz (kot lina-dela.tsx)
  useEffect(() => {
    if (notri.current && (!document.activeElement || document.activeElement === document.body)) koren.current?.focus();
  });
  useEffect(() => {
    // klik zunaj kartice: fokus ni vec »v kartici« (blur brez relatedTarget tega ne pove)
    const zunaj = (e: PointerEvent) => {
      if (!koren.current?.contains(e.target as Node)) notri.current = false;
    };
    document.addEventListener("pointerdown", zunaj);
    return () => document.removeEventListener("pointerdown", zunaj);
  }, []);
  const vnosov = skupine.vnos.length;
  useEffect(() => {
    onVnosov?.(vnosov);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onVnosov je setState starsa; javlja se samo sprememba stevila
  }, [vnosov]);
  const tece = skupine.tece.length;
  useEffect(() => {
    onTece?.(tece);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onTece je setState starsa; javlja se samo sprememba stevila
  }, [tece]);
  useEffect(() => {
    if (!odpri) return;
    setRocno((r) => ({ ...r, neuspesno: true }));
    koren.current?.focus();
    onOdprto?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onOdprto je setState starsa; sprozi samo nova zahteva
  }, [odpri]);
  const sporocilo = sporociloPlosce(viri, skupaj);

  return (
    <section ref={koren} tabIndex={-1} className="lina-pozornost" aria-labelledby={`${id}-n`} data-pozornost="" onFocus={() => (notri.current = true)}
      onBlur={(e) => {
        // odstranjen gumb (blur brez relatedTarget) zastavice ne izbrise
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) notri.current = false;
      }}>
      <div className="lina-pozornost-glava">
        <h3 id={`${id}-n`}>
          {t2("domCakaTebe")}
          {/* stevilo je del naslova (bralnik: »Čaka tebe 2«) */}
          {vnosov > 0 ? <span className="lina-znacka" data-caka="">{vnosov}</span> : null}
        </h3>
        {stevci.length ? (
          <ul className="lina-pozornost-skupine">
            {stevci.map((s) => (
              <li key={s}>
                <button type="button" className="lina-pozornost-stevec" aria-expanded={odprta(s)} aria-controls={`${id}-${s}`} onClick={() => setRocno({ ...rocno, [s]: !odprta(s) })}>
                  {t2(IME_SKUPINE[s])} <strong>{skupine[s].length}</strong>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {sporocilo === "napaka" ? (
        <div className="lina-pozornost-naslednje">
          <p role="alert">{t2("pozNapakaBranja")}</p>
          <button type="button" className="lina-gumb-majhen" onClick={() => setPoskus(Date.now())}>{t2("poskusiZnova")}</button>
        </div>
      ) : null}
      {sporocilo === "prazno" ? <p className="lina-pozornost-opomba">{t2("pozPrazno")}</p> : null}
      {sporocilo === "prazno" ? naslednje : null}
      {RED_SKUPIN.map((s) =>
        skupine[s].length ? (
          <ul key={s} id={`${id}-${s}`} hidden={!odprta(s)} className="lina-pozornost-seznam" {...(s === "vnos" ? { "aria-labelledby": `${id}-n` } : { "aria-label": t2(IME_SKUPINE[s]) })}>
            {skupine[s].map((p) => (
              <Vrstica key={p.id} p={p} id={`${id}-${p.id}`} odprto={jeOdprta(podrobno, p.id, kljuc(p))} onPreklop={() => setPodrobno(jeOdprta(podrobno, p.id, kljuc(p)) ? null : { id: p.id, besedilo: kljuc(p) })}
                pregledano={podrobno?.besedilo ?? ""}
                zamenjano={jeZamenjana(podrobno, p.id, kljuc(p))}
                onOdpri={onOdpri} onVprasanja={onVprasanja} strani={strani} kdaj={kdaj} potrditev={potrditev} onPotrdi={onPotrdi} googleTelefon={google === "telefon"} />
            ))}
          </ul>
        ) : null,
      )}
      {dodatek}
    </section>
  );
}

function Vrstica({ p, id, odprto, pregledano, zamenjano, onPreklop, onOdpri, onVprasanja, strani, kdaj, potrditev, onPotrdi, googleTelefon }: {
  /** potekla je prijava, prejeta s telefona: obnovi se tam */
  googleTelefon: boolean;
  p: Postavka;
  id: string;
  odprto: boolean;
  /** pregled je bil odprt za prejsnje vprasanje: zaprt je, kartica pove, zakaj »Potrdi« ni vec na voljo */
  zamenjano: boolean;
  /** besedilo namere, shranjeno ob kliku »Preglej«: »Potrdi« potrdi to, ne tekocega vprasanja */
  pregledano: string;
  onPreklop: () => void;
  onOdpri: (stran: string) => void;
  onVprasanja?: () => void;
  strani?: string[];
  kdaj?: (iso: string) => string;
  potrditev: { besedilo: string; samoFraza: boolean } | null;
  onPotrdi: (da: boolean, prikazano: string) => void;
}) {
  // ime gumbov (»Odpri«, »Podrobnosti« ...) je vezano na besedilo postavke
  const opisId = `${id}-b`;
  let besedilo = "";
  let dejanje: ReactNode = null;
  let podrobnosti: ReactNode = null;
  let predogled = "";
  const gumb = "lina-gumb-majhen";
  if (p.vrsta === "potrditev") {
    besedilo = t2("pozPotrditev");
    // pregled delte 20. 12. 2026: »Potrdi« je SAMO ob izrisani nameri (v podrobnostih), nikoli slepo v vrstici; fraza MCP se ne potrjuje z gumbom
    const namera = potrditev?.besedilo ?? "";
    // skica lastnika 20. 12. 2026: namera je vidna ze pod vrstico (predogled), »Preglej« odpre celo namero s »Potrdi«, »Zavrni« je vedno varen
    predogled = namera;
    dejanje = <button type="button" className={gumb} aria-describedby={opisId} onClick={() => onPotrdi(false, namera)}>{t2("zankaZavrni")}</button>;
    podrobnosti = (
      <>
        <div className="lina-pozornost-namera"><MarkdownMini besedilo={namera} /></div>
        <div className="lina-pozornost-gumbi">
          {potrditev && !potrditev.samoFraza && namera.trim() ? <button type="button" className={gumb} aria-describedby={opisId} onClick={() => onPotrdi(true, pregledano)}>{t("paketPotrdi")}</button> : null}
          <button type="button" className={gumb} aria-describedby={opisId} onClick={() => onPotrdi(false, namera)}>{t2("splPreklici")}</button>
        </div>
      </>
    );
  } else if (p.vrsta === "vir") {
    const v = p.vir;
    const napaka = jeNapakaVira(v);
    besedilo = `${napaka ? `${tF("napaka")}: ` : ""}${napisVrstice(v)}${!napaka && v.stevilo > 1 ? ` (${v.stevilo})` : ""}`;
    // »racunalnik« (pogled Naloge) nima vnosa v meniju, a je vedno veljavna stran (okvir-meni.ts SKRITE)
    if (imaStranVira(v.vir, strani)) dejanje = <button type="button" className={gumb} aria-describedby={opisId} onClick={() => (v.vir === "vprasanja" && onVprasanja ? onVprasanja() : odpriVir(v.vir, onOdpri))}>{t2("pozOdpri")}</button>;
    const starost = !napaka && v.vir === "posta" && v.najstarejse && kdaj ? tF("postaStarost").replace("{kdaj}", () => kdaj(v.najstarejse ?? "")) : "";
    const manjka = !napaka && v.vir === "okolje" ? (v.manjka ?? []).filter((m) => Object.hasOwn(NAPIS_OKOLJA, m)) : [];
    if (starost || manjka.length) podrobnosti = <>{starost ? <p>{starost}</p> : null}{manjka.map((m) => <p key={m}>{t2(NAPIS_OKOLJA[m])}</p>)}</>;
  } else if (p.vrsta === "naloga") {
    besedilo = p.vrstica;
    dejanje = <button type="button" className={gumb} aria-describedby={opisId} onClick={() => (p.stanje === "izvaja" && onVprasanja ? onVprasanja() : onOdpri("racunalnik"))}>{t2("pozOdpri")}</button>;
    podrobnosti = <p>{p.vrstica}</p>;
  } else if (p.vrsta === "zanka") {
    // vsebina brez predpone: »Lina upravlja računalnik: ...« je v ozki vrstici odrezala prav cilj
    besedilo = p.zanka.cilj || t2("zankaNaslov");
    dejanje = <button type="button" className={gumb} aria-describedby={opisId} onClick={pokaziLininZaslon}>{t2("zankaPokaziZaslon")}</button>;
    const opis = [p.zanka.cilj, p.zanka.opis, p.zanka.izid].filter(Boolean);
    if (opis.length) podrobnosti = <>{opis.map((o, i) => <p key={i}>{o}</p>)}</>;
  } else {
    besedilo = t2(googleTelefon ? "pozGoogleTelefon" : "pozGoogle");
    dejanje = <button type="button" className={gumb} aria-describedby={opisId} onClick={() => odpriVir("preklop", onOdpri)}>{t2("pozGooglePrijava")}</button>;
    // polno obvestilo (prijava z enim gumbom, potek preverbe) samo ob razsiritvi
    podrobnosti = <GooglePrijavaObvestilo onNastavitve={() => onOdpri("nastavitve")} />;
  }
  return (
    <li className="lina-pozornost-postavka" data-postavka={p.id}>
      <div className="lina-pozornost-vrstica">
        {/* kar caka, pove naslov kartice: vrstica nosi samo vsebino. V drugih skupinah znacka loci stanje (napaka, ustavljeno ...) */}
        {p.skupina === "vnos" ? null : <ZnackaStanja stanje={p.stanje} />}
        <span id={opisId} className="lina-pozornost-besedilo" title={besedilo}>{besedilo}</span>
        {/* potrditev: »Preglej« je pred »Zavrni« (vrstni red tipke Tab = vrstni red branja) */}
        {p.vrsta === "potrditev" ? null : dejanje}
        {podrobnosti ? (
          <button type="button" className={p.vrsta === "potrditev" ? gumb : "lina-pozornost-vec"} aria-describedby={opisId} aria-expanded={odprto} aria-controls={odprto ? id : undefined} onClick={onPreklop}>{t2(p.vrsta === "potrditev" ? "pozPreglej" : "pozPodrobnosti")}</button>
        ) : null}
        {p.vrsta === "potrditev" ? dejanje : null}
      </div>
      {zamenjano ? <p role="status" className="lina-pozornost-opomba">{t2("pozPotrditevSpremenjena")}</p> : null}
      {predogled && !odprto ? <div className="lina-pozornost-predogled"><MarkdownMini besedilo={predogled} /></div> : null}
      {podrobnosti && odprto ? <div id={id} className="lina-pozornost-podrobnosti">{podrobnosti}</div> : null}
    </li>
  );
}
