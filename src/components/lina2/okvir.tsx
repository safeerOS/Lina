import { useRouter } from "@tanstack/react-router";
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { namestiMostNareka } from "./narek-most.ts";
import { LinaDesk } from "@/components/lina-desk.tsx";
import { izberiModelFn, logoutFn, obvestiloPosodobitveFn, stanjeVprasanjAgentovFn, telefonZaLinijoFn } from "@/lib/lina/functions.ts";
import type { ObvestiloPosodobitve } from "@/lib/lina/posodobitev-samodejno.server.ts";
import { t } from "@/lib/lina/besedila.ts";
import { oznakaLinije, type TelefonLinije } from "@/lib/lina/oznaka-linije.ts";
import { IME_PONUDNIKA } from "@/lib/lina/types.ts";
import { kliciZaPrikaz, steviloNovih } from "@/lib/lina/imenik.ts";
import { datumGlave, uraGlave, type RazdelekLine } from "@/lib/lina/ui-videz.ts";
import { DomovPanel, Ikona, ImenikPanel } from "./domov.tsx";
import { KoledarPanel } from "./koledar.tsx";
import { ImeKartica } from "./ime-kartica.tsx";
import { MedijiPanel } from "./mediji.tsx";
import { NovicePanel } from "./novice.tsx";
import { PorabaPanel } from "./poraba.tsx";
import { ZvezkiPanel } from "./zvezki.tsx";
// grafi: knjiznica grafov samo v brskalniku in sele ob odprtju strani
const GrafiPanel = lazy(() => import("../grafi/grafi.tsx"));
import { KontrolaTiskaPanel } from "./kontrola-tiska.tsx";
import { AsistentPanel } from "./pogovor.tsx";
import { PrevzetiKliciPanel } from "./prevzeti-klici.tsx";
import { usePreverjeniKlici } from "@/lib/lina/preverjeni-klici.ts";
import { t2 } from "./besedila.ts";
import { cakajocaVprasanja, jeStran, menijStrani, najdiStran, skupineMenija, veljavnaStran, type Stran } from "./okvir-meni.ts";
import { zabeleziObiskZaslona } from "./predlogi-odjemalec.ts";
import { naloziSpomin, rodSpomina, zapomniSi } from "./spomin.ts";
import { DOGODEK_POZABI } from "@/lib/lina/spomin-vmesnika.ts";

/**
 * Lina 2.0: lupina programa (leva zlozljiva navigacija, zgornja vrstica, vsebina). Zasloni z lastnimi podatki
 * (Domov, Pogovor, Koledar, Imenik, Klici) so nove komponente; znanje, narocila, dnevnik, zapiski, linija in nastavitve
 * so obstojeci LinaDesk v vdelanem nacinu (nic ni odstranjeno). Strani brez pravega vira podatkov se ne pokazejo.
 */
type Props = Parameters<typeof LinaDesk>[0];

const LASTNI: ReadonlyArray<Stran> = ["domov", "pogovor", "koledar", "imenik", "novice", "mediji", "kontrola", "racunalnik", "poraba", "zvezki", "grafi", "klic"];
const KLJUC_MENIJA = "lina2-menu-zmanjsan";
const KLJUC_OGLED = "lina-klici-ogled";
const KLJUC_OBVESTILA_POSODOBITVE = "lina-obvestilo-posodobitve";

export function Lina2Okvir(props: Props) {
  const router = useRouter();
  const nacin = props.pravila.nacinKlica;
  const meni = useMemo(() => menijStrani(nacin), [nacin]);
  const [stran, setStran] = useState<Stran>(() => {
    if (typeof window !== "undefined") {
      const h = window.location.hash.replace(/^#/, "") as Stran;
      if (h && veljavnaStran(h, nacin) === h) return h;
      const q = new URLSearchParams(window.location.search).get("stran") as Stran;
      if (q && veljavnaStran(q, nacin) === q) return q;
    }
    return "domov";
  });
  const aktivnaStran = veljavnaStran(stran, nacin);
  // Lastnik 9. 12. 2026: krajsi meni; »Več« je odprt rocno ali kadar je izbrana stran v njem.
  const skupine = skupineMenija(meni, aktivnaStran);
  // null = samodejno (odprto, ko je aktivna stran v skupini Več); klik gumba Več vedno preklopi prikaz.
  const [vecRocno, setVecRocno] = useState<boolean | null>(null);
  const vecViden = vecRocno ?? skupine.vecOdprt;
  useEffect(() => { setVecRocno(null); }, [aktivnaStran]);
  // 0.2.46 narek v tuje polje: most za lupino (izklopljen, dokler lupina ne nastavi LINA_NAREK=1)
  useEffect(() => namestiMostNareka(), []);
  // NALOGA-58: brez izrecnega cilja (#stran, ?stran=, zavihek lupine) Lina odpre zadnji zaslon in drsnik, kjer je uporabnik ostal.
  const spominNalozen = useRef(false);
  // NALOGA-67: zacetni in iz spomina obnovljeni zaslon nista obisk uporabnika
  const preskociObisk = useRef<string | null>(aktivnaStran);
  const drsniki = useRef<Record<string, number>>({});
  useEffect(() => {
    const izrecno = window.location.hash.length > 1 || new URLSearchParams(window.location.search).has("stran");
    let ziv = true;
    void naloziSpomin().then((sp) => {
      if (!ziv) return;
      drsniki.current = { ...sp.drsniki };
      spominNalozen.current = true;
      const cilj = sp.stran as Stran | null;
      if (!izrecno && cilj && veljavnaStran(cilj, nacin) === cilj) {
        if (cilj !== prikazana.current) preskociObisk.current = cilj;
        setStran(cilj);
        obnoviDrsnik(cilj);
      }
    });
    return () => {
      ziv = false;
    };
  }, []);
  useEffect(() => {
    if (spominNalozen.current) zapomniSi({ stran: aktivnaStran });
  }, [aktivnaStran]);
  // NALOGA-67: osebni predlogi - obisk zaslona steje samo, ko ga uporabnik odpre (ne zacetni ali obnovljeni zaslon ob zagonu)
  useEffect(() => {
    if (preskociObisk.current === aktivnaStran) {
      preskociObisk.current = null;
      return;
    }
    preskociObisk.current = null;
    zabeleziObiskZaslona(aktivnaStran);
  }, [aktivnaStran]);
  useEffect(() => {
    const pozabi = () => {
      drsniki.current = {};
    };
    window.addEventListener(DOGODEK_POZABI, pozabi);
    return () => window.removeEventListener(DOGODEK_POZABI, pozabi);
  }, []);
  // Drsnik pripada zaslonu, ki je prikazan ob koncu zamika (ref), ne zaslonu ob zacetku drsenja.
  const prikazana = useRef(aktivnaStran);
  prikazana.current = aktivnaStran;
  useEffect(() => {
    let cakam = 0;
    const obDrsenju = () => {
      if (!spominNalozen.current || cakam) return;
      const rod = rodSpomina();
      cakam = window.setTimeout(() => {
        cakam = 0;
        if (rod !== rodSpomina()) return;
        const y = Math.round(window.scrollY);
        drsniki.current[prikazana.current] = y;
        // Zamik, ki se je zacel pred »Pozabi« ali izklopom, se zavrze (rod).
        zapomniSi({ drsniki: { [prikazana.current]: y } }, rod);
      }, 300);
    };
    window.addEventListener("scroll", obDrsenju, { passive: true });
    return () => {
      window.removeEventListener("scroll", obDrsenju);
      if (cakam) window.clearTimeout(cakam);
    };
  }, []);
  function obnoviDrsnik(cilj: Stran) {
    window.scrollTo({ top: 0 });
    const y = drsniki.current[cilj] ?? 0;
    // Vsebina zaslona se nalozi po izrisu; brskalnik polozaj omeji na visino strani.
    if (y > 0) window.requestAnimationFrame(() => window.setTimeout(() => window.scrollTo({ top: y }), 120));
  }
  const [zmanjsan, setZmanjsan] = useState(false);
  const [iskanje, setIskanje] = useState("");
  const [ukaz, setUkaz] = useState<{ id: number; besedilo: string } | null>(null);
  const [glas, setGlas] = useState(0);
  const [zdaj, setZdaj] = useState<Date | null>(null);
  const [ogled, setOgled] = useState<string | null>(null);
  const vnosRef = useRef<HTMLInputElement>(null);
  // Izbirnik modela za pogovor (kot pri Claudu in ChatGPT): izbira velja za odgovore asistentke, ne za klice.
  const [pogovorModel, setPogovorModel] = useState(props.brain.pogovor ?? null);
  useEffect(() => {
    setPogovorModel(props.brain.pogovor ?? null);
  }, [props.brain.pogovor?.provider, props.brain.pogovor?.model]);
  const izbireModelov = (props.brain.shranjeni ?? []).flatMap((p) => p.modeli.map((m) => ({ provider: p.provider, model: m })));
  async function izberiModel(vrednost: string) {
    const [provider, ...ostalo] = vrednost.split("|");
    const model = ostalo.join("|");
    try {
      const izid = await izberiModelFn({ data: vrednost ? { provider, model } : { provider: "", model: "" } });
      setPogovorModel(izid.pogovor ?? null);
      await router.invalidate();
    } catch {
      setPogovorModel(props.brain.pogovor ?? null);
    }
  }

  // Shramba brskalnika je samo udobje (zmanjsan meni); brez nje ostane privzeto.
  useEffect(() => {
    try {
      setZmanjsan(localStorage.getItem(KLJUC_MENIJA) === "1");
    } catch {
      /* privzeto razsirjen */
    }
  }, []);
  function preklopiMeni() {
    setZmanjsan((v) => {
      try {
        localStorage.setItem(KLJUC_MENIJA, v ? "0" : "1");
      } catch {
        /* velja do zaprtja */
      }
      return !v;
    });
  }

  // Ura in datum: osvezitev na pol minute (ne vsako sekundo), ustavi se, ko je zavihek skrit.
  useEffect(() => {
    setZdaj(new Date());
    const c = setInterval(() => {
      if (!document.hidden) setZdaj(new Date());
    }, 30_000);
    return () => clearInterval(c);
  }, []);

  useEffect(() => {
    setStran((s) => veljavnaStran(s, nacin));
  }, [nacin]);

  // Naloga 16: oznaka linije uposteva tudi telefon (ziva pot klicev OpenLine ali dodan telefon), ne samo linije racunalnika.
  const [telefon, setTelefon] = useState<TelefonLinije | null>(null);
  useEffect(() => {
    let ziv = true;
    const osvezi = () => {
      if (document.hidden) return;
      void telefonZaLinijoFn().then((x) => { if (ziv) setTelefon(x); }).catch(() => { if (ziv) setTelefon(null); });
    };
    osvezi();
    const c = setInterval(osvezi, 20_000);
    // pregled 16 (5): ob vrnitvi na zavihek takoj, ne sele ob naslednjem intervalu
    document.addEventListener("visibilitychange", osvezi);
    return () => { ziv = false; clearInterval(c); document.removeEventListener("visibilitychange", osvezi); };
  }, []);

  const { nepreverjeniCount: novihKlicev } = usePreverjeniKlici(props.calls);

  // Pregled 0213 B7: agent (Claude Code v Lini) stoji, dokler lastnik ne odgovori - znacka na Racunalniku in obvestilo namizja
  // (ce ga je lastnik dovolil), tudi ko zavihek Racunalnik ni odprt; brez odgovora je vprasanje cez 10 min zavrnjeno.
  const [vprasanj, setVprasanj] = useState(0);
  const prejVprasanj = useRef(0);
  useEffect(() => {
    let ziv = true;
    const osvezi = () => {
      void stanjeVprasanjAgentovFn().then((st) => {
        if (!ziv) return;
        const n = cakajocaVprasanja(st);
        if (n > prejVprasanj.current && typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification(t2("obvestiloVprasanjaNaslov"), { body: t2("obvestiloVprasanjaTelo") });
        }
        prejVprasanj.current = n;
        setVprasanj(n);
      }).catch(() => undefined);
    };
    osvezi();
    const c = setInterval(osvezi, 10_000);
    return () => {
      ziv = false;
      clearInterval(c);
    };
  }, []);

  // Naloga 28: streznik sam preverja GitHub (6 h); tu samo beremo njegovo stanje. Obvestilo namizja enkrat na razlicico (ce je
  // dovoljeno); klik nanj odpre Domov s pasom in gumbom Posodobi (obvestilo brskalnika na Linuxu gumba ne nosi).
  const [posodobitev, setPosodobitev] = useState<ObvestiloPosodobitve | null>(null);
  const pojdiRef = useRef<(s: Stran) => void>(() => undefined);
  useEffect(() => {
    let ziv = true;
    // brez preskoka skritega okna: Lina v pladnju mora obvestiti (branje je iz pomnilnika streznika, brez omrezja)
    const osvezi = () => {
      void obvestiloPosodobitveFn().then((o) => {
        if (!ziv) return;
        setPosodobitev(o);
        if (!o.razlicica || typeof Notification === "undefined" || Notification.permission !== "granted") return;
        try {
          if (localStorage.getItem(KLJUC_OBVESTILA_POSODOBITVE) === o.razlicica) return;
          localStorage.setItem(KLJUC_OBVESTILA_POSODOBITVE, o.razlicica);
        } catch {
          return;
        }
        const r = o.razlicica;
        const obv = new Notification(t2("posObvestiloNaslov").replace("{r}", () => r), { body: t2("posObvestiloTelo") });
        obv.onclick = () => {
          window.focus();
          pojdiRef.current("domov");
        };
      }).catch(() => undefined);
    };
    osvezi();
    const c = setInterval(osvezi, 10 * 60_000);
    document.addEventListener("visibilitychange", osvezi);
    return () => {
      ziv = false;
      clearInterval(c);
      document.removeEventListener("visibilitychange", osvezi);
    };
  }, []);

  useEffect(() => {
    function obSpremembiHash() {
      const h = window.location.hash.replace(/^#/, "") as Stran;
      if (h && veljavnaStran(h, nacin) === h) {
        setStran(h);
      }
    }
    window.addEventListener("hashchange", obSpremembiHash);
    return () => window.removeEventListener("hashchange", obSpremembiHash);
  }, [nacin]);

  function pojdi(cilj: Stran) {
    const v = veljavnaStran(cilj, nacin);
    setStran(v);
    if (typeof window !== "undefined") {
      try {
        if (window.location.hash !== `#${v}`) {
          window.location.hash = v;
        }
      } catch {
        /* brez hash posodobitve */
      }
    }
    obnoviDrsnik(v);
  }

  pojdiRef.current = pojdi;

  /** Zaslon je prevzel ukaz ali glasovno zahtevo: pozabi ju, da se ob vrnitvi na zaslon ne ponovita. */
  function prevzeto() {
    setUkaz(null);
    setGlas(0);
  }

  function posljiUkaz() {
    const q = iskanje.trim();
    if (!q) return;
    // Ime strani (npr. »koledar«) odpre stran; vse drugo je ukaz Lini.
    const zadetek = najdiStran(q, nacin);
    if (zadetek) pojdi(zadetek);
    else {
      // Na Domovu odgovori okno za odgovore (brez menjave zaslona); drugje se odpre Pogovor.
      setUkaz({ id: Date.now(), besedilo: q });
      if (aktivnaStran !== "domov") pojdi("pogovor");
    }
    setIskanje("");
  }

  const ura = zdaj ? uraGlave(zdaj) : "";
  const datum = zdaj ? datumGlave(zdaj) : "";
  const oznaka = oznakaLinije(props.line.open, telefon);
  const pika = oznaka.ton === "ok" ? "lina2-pika-ok" : oznaka.ton === "zaprta" ? "lina2-pika-slaba" : "lina2-pika-neznano";
  const mozgani = props.brain.nastavljen || props.llm || Boolean(props.brain.vodi);

  return (
    <div className="lina2">
      <a href="#glavna-vsebina" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-full focus:bg-[var(--color-signal)] focus:px-4 focus:py-2 focus:text-sm focus:text-[var(--color-on-ink)]">{t2("preskociNaVsebino")}</a>
      <div className="lina2-okvir" data-zmanjsan={zmanjsan ? "1" : "0"}>
        <aside className="lina2-stranska">
          <div className="lina2-logo">
            <span className="lina2-logo-znak" aria-hidden="true">
              <img src="/lina/lina-ikona.webp" alt="" width={72} height={72} decoding="async" />
            </span>
            <span className="lina2-logo-besedilo">
              <span className="lina2-logo-ime">Lina</span>
              <span className="lina2-logo-podnaslov">{t2("logoPodnaslov")}</span>
            </span>
          </div>
          <nav aria-label={t2("navAria")}>
            <ul className="lina2-nav">
              {[...skupine.glavno, ...(vecViden ? skupine.vec : []), ...skupine.dno].map((n) => (
                <Fragment key={n.id}>
                {n.id === (vecViden ? skupine.vec[0]?.id : skupine.dno[0]?.id) && skupine.vec.length > 0 ? (
                  <li>
                    <button
                      type="button"
                      className="lina2-nav-gumb lina2-nav-vec"
                      aria-expanded={vecViden}
                      title={zmanjsan ? t2("navVec") : undefined}
                      onClick={() => setVecRocno(!vecViden)}
                    >
                      <Ikona ime="vec" />
                      <span className="lina2-nav-besedilo">{t2("navVec")}</span>
                    </button>
                  </li>
                ) : null}
                <li>
                  <button
                    type="button"
                    className="lina2-nav-gumb"
                    aria-current={aktivnaStran === n.id || (n.id === "pogovor" && aktivnaStran === "racunalnik") ? "page" : undefined}
                    aria-label={
                      n.id === "pogovor" && vprasanj > 0
                        ? `${n.oznaka}: ${vprasanj} ${t2("navVprasanjaAgenta")}`
                        : n.id === "klic" && novihKlicev > 0
                        ? `${n.oznaka}: ${novihKlicev} ${t2("obvestilaKlici")}`
                        : undefined
                    }
                    title={
                      n.id === "pogovor" && vprasanj > 0
                        ? `${n.oznaka}: ${vprasanj} ${t2("navVprasanjaAgenta")}`
                        : n.id === "klic" && novihKlicev > 0
                        ? `${n.oznaka}: ${novihKlicev} ${t2("obvestilaKlici")}`
                        : zmanjsan
                        ? n.oznaka
                        : undefined
                    }
                    onClick={() => pojdi(n.id)}
                  >
                    <Ikona ime={n.ikona} />
                    <span className="lina2-nav-besedilo">{n.oznaka}</span>
                    {n.id === "pogovor" && vprasanj > 0 ? <span className="lina2-znacka-st" aria-hidden="true">{vprasanj}</span> : null}
                    {n.id === "klic" && novihKlicev > 0 ? <span className="lina2-znacka-st" aria-hidden="true">{novihKlicev}</span> : null}
                  </button>
                </li>
                </Fragment>
              ))}
            </ul>
          </nav>
          <div className="lina2-stranska-dno">
            <div className="lina2-online" role="status">
              <span className={`lina2-pika ${pika}`} aria-hidden="true" />
              <span className="lina2-online-besedilo">
                {oznaka.odpreLinijo ? (
                  <button type="button" className="lina2-stanje-gumb" aria-label={t("linOznakaOdpri")} onClick={() => pojdi("linija")}><strong>{t(oznaka.kljuc)}</strong></button>
                ) : <strong>{t(oznaka.kljuc)}</strong>}
                {/* »Klice prevzema Lina« samo, ko to res ve (linija racunalnika); o telefonu racunalnik tega ne ve */}
                <span>{oznaka.ton === "zaprta" ? t2("offlineOpis") : oznaka.kljuc === "linOznaka_odprta" || oznaka.kljuc === "linOznaka_racunalnik" ? t2("onlineOpis") : ""}</span>
              </span>
            </div>
            <button type="button" className="lina2-nav-gumb" aria-expanded={!zmanjsan} onClick={preklopiMeni}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={zmanjsan ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} />
              </svg>
              <span className="lina2-nav-besedilo">{zmanjsan ? t2("navRazsiri") : t2("navZmanjsaj")}</span>
            </button>
          </div>
        </aside>

        <div className="lina2-glavni">
          <header className="lina2-vrh" aria-label={t2("vrhAria")}>
            <div className="lina2-vrh-desno">
              <button type="button" className="lina2-ikona-gumb lina2-zvonec" aria-label={`${t2("obvestilaAria")}: ${novihKlicev > 0 ? `${novihKlicev} ${t2("obvestilaKlici")}` : t2("obvestilaNic")}`} title={novihKlicev > 0 ? `${novihKlicev} ${t2("obvestilaKlici")}` : t2("obvestilaNic")} onClick={() => pojdi("domov")}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" />
                </svg>
                {novihKlicev > 0 ? <span className="lina2-znacka-st">{novihKlicev}</span> : null}
              </button>
              <p className="lina2-stanje" role="status">
                <span className={`lina2-pika ${pika}`} aria-hidden="true" />
                {oznaka.odpreLinijo ? (
                  <button type="button" className="lina2-stanje-gumb" aria-label={t("linOznakaOdpri")} onClick={() => pojdi("linija")}>{t(oznaka.kljuc)}</button>
                ) : <span>{t(oznaka.kljuc)}</span>}
                <span className="lina2-loci" aria-hidden="true">·</span>
                <span>{mozgani ? `${t2("mozganiDa")}: ${props.brain.vodi ?? props.brain.provider ?? "OK"}` : t2("mozganiNe")}</span>
              </p>
              <p className="lina2-ura" suppressHydrationWarning>
                <strong>{ura}</strong>
                <span>{datum}</span>
              </p>
            </div>
          </header>

          <main id="glavna-vsebina" tabIndex={-1} className="lina2-vsebina">
            {aktivnaStran === "domov" && nacin === "osebna" && !(props.pravila.imeLastnika ?? "").trim() ? (
              <ImeKartica onShranjeno={() => router.invalidate()} />
            ) : null}
            {aktivnaStran === "domov" ? (
              <DomovPanel
                calls={props.calls}
                podjetje={props.line.catalog.company.name}
                linija={oznaka}
                onOdpri={(z) => (jeStran(z, nacin) ? pojdi(z) : undefined)}
                brain={props.brain}
                ukaz={ukaz}
                glas={glas}
                onPrevzeto={prevzeto}
                strani={meni.map((m) => m.id)}
                posodobitev={posodobitev}
              />
            ) : null}
            {aktivnaStran === "pogovor" || aktivnaStran === "racunalnik" ? (
              <AsistentPanel
                naloge={aktivnaStran === "racunalnik"}
                onNaloge={(b) => pojdi(b ? "racunalnik" : "pogovor")}
                cakaVprasanj={vprasanj}
                brain={props.brain}
                ukaz={ukaz}
                glas={glas}
                onPrevzeto={prevzeto}
                pogovorModel={pogovorModel}
                izbireModelov={izbireModelov}
                onIzberiModel={izberiModel}
              />
            ) : null}
            {aktivnaStran === "koledar" ? <KoledarPanel /> : null}
            {aktivnaStran === "imenik" ? <ImenikPanel calls={props.calls} /> : null}
            {aktivnaStran === "novice" ? <NovicePanel /> : null}
            {aktivnaStran === "mediji" ? <MedijiPanel /> : null}
            {aktivnaStran === "kontrola" ? <KontrolaTiskaPanel /> : null}
            {aktivnaStran === "poraba" ? <PorabaPanel /> : null}
            {aktivnaStran === "zvezki" ? <ZvezkiPanel klici={props.calls} /> : null}
            {aktivnaStran === "grafi" ? (
              <Suspense fallback={null}>
                <GrafiPanel />
              </Suspense>
            ) : null}
            {aktivnaStran === "klic" ? (
              <PrevzetiKliciPanel
                calls={props.calls}
                storage={props.storage}
                pravila={props.pravila}
                telefonLinije={telefon}
                vdelanProps={props}
              />
            ) : null}
            {LASTNI.includes(aktivnaStran) ? null : <LinaDesk {...props} zacetniZavihek={aktivnaStran as RazdelekLine} vdelan telefonLinije={telefon} />}
          </main>

          {aktivnaStran === "domov" ? (
            <form
              className="lina2-iskanje lina2-ukazna"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                posljiUkaz();
              }}
            >
              <svg className="lina2-ukazna-lupa" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" />
              </svg>
              <input
                ref={vnosRef}
                value={iskanje}
                onChange={(e) => setIskanje(e.target.value)}
                placeholder={t2("iskanjeNamig")}
                aria-label={t2("iskanjeAria")}
                maxLength={500}
              />
              {izbireModelov.length > 1 ? (
                <select
                  className="lina2-model"
                  aria-label={t2("modelAria")}
                  title={t2("modelAria")}
                  value={pogovorModel ? `${pogovorModel.provider}|${pogovorModel.model}` : ""}
                  onChange={(e) => void izberiModel(e.target.value)}
                >
                  <option value="">{t2("modelPrivzeto")}</option>
                  {(props.brain.shranjeni ?? []).map((p) => (
                    <optgroup key={p.provider} label={IME_PONUDNIKA[p.provider]}>
                      {p.modeli.map((m) => (
                        <option key={m} value={`${p.provider}|${m}`}>
                          {m}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              ) : null}
              {iskanje.trim() ? (
                <button type="submit" className="lina2-poslji" aria-label={t2("iskanjePosli")} title={t2("iskanjePosli")}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 12h15M13 6l6 6-6 6" />
                  </svg>
                </button>
              ) : null}
              <button
                type="button"
                className="lina2-ikona-gumb"
                aria-label={t2("mikAria")}
                title={t2("mikAria")}
                onClick={() => {
                  setGlas(Date.now());
                  if (aktivnaStran !== "domov") pojdi("pogovor");
                }}
              >
                <Ikona ime="mik" />
              </button>
              <button type="button" className="lina2-ikona-gumb" aria-label={t2("tipkanjeAria")} title={t2("tipkanjeAria")} onClick={() => vnosRef.current?.focus()}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 7h18v11H3zM7 11h.01M11 11h.01M15 11h.01M19 11h.01M7 15h10" />
                </svg>
              </button>
              {props.brezGesla ? null : (
                <button
                  type="button"
                  className="lina2-ikona-gumb"
                  aria-label={t2("navOdjava")}
                  title={t2("navOdjava")}
                  onClick={async () => {
                    await logoutFn();
                    await router.invalidate();
                  }}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 3v8M6.3 6.8a8 8 0 1 0 11.4 0" />
                  </svg>
                </button>
              )}
            </form>
          ) : null}
        </div>
      </div>
    </div>
  );
}
