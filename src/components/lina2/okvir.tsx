import { useRouter } from "@tanstack/react-router";
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { namestiMostNareka } from "./narek-most.ts";
import { LinaDesk } from "@/components/lina-desk.tsx";
import { cakajVprasanjaAgentovFn, izberiModelFn, listCalls, logoutFn, obvestiloPosodobitveFn, stanjeOrkestratorjaFn, stanjePosodobitveFn, stanjeVprasanjAgentovFn, telefonZaLinijoFn, ukazOrkestratorjaFn } from "@/lib/lina/functions.ts";
import type { ObvestiloPosodobitve } from "@/lib/lina/posodobitev-samodejno.server.ts";
import { jezikVmesnika, t } from "@/lib/lina/besedila.ts";
import { stavekDejanja } from "@/lib/lina/stavek-dejanja.ts";
import { oznakaLinije, type OznakaLinije, type TelefonLinije } from "@/lib/lina/oznaka-linije.ts";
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
import { deloNalog } from "@/lib/lina/seje.ts";
import { intervalVidno } from "@/components/vidno-interval.ts";
import { AsistentPanel, OpomnikiVOzadju, useDanes } from "./pogovor.tsx";
import { NadzorZanke } from "./nadzor-zanke.tsx";
import { Dok } from "./dok.tsx";
import { Platno, type ZavihekPlatna } from "./platno.tsx";
import { jeBliznjicaPlatna, odprtoPogovornoOkno, shraniPlatno, zacetnoPlatno } from "./platno-logika.ts";
import { PrevzetiKliciPanel } from "./prevzeti-klici.tsx";
import { usePreverjeniKlici } from "@/lib/lina/preverjeni-klici.ts";
import { t2 } from "./besedila.ts";
import { ciljKlikaObvestila, moznostiObvestila, poisciKarticoZaslona, pokaziKartico, uskladiObvestila, type ObvestiloNamizja } from "./obvestila-vprasanj.ts";
import { cakajocaVprasanja, jeStran, menijStrani, najdiStran, skupineMenija, veljavnaStran, type Stran } from "./okvir-meni.ts";
import { zabeleziObiskZaslona } from "./predlogi-odjemalec.ts";
import { naloziSpomin, rodSpomina, zapomniSi } from "./spomin.ts";
import { DOGODEK_POZABI } from "@/lib/lina/spomin-vmesnika.ts";
import { dejanjeBliznjice, tipkaIzDogodka } from "./bliznjica-ukaza.ts";
import { UkaznaVrstica } from "./ukazna-vrstica.tsx";
import { viriZaPlosco, vnosovZunajDomova, type ZankaPozornosti } from "./pozornost.ts";
import { useViriPozornosti } from "./pozornost.tsx";
import { dokNaStrani } from "./dok-stanje.ts";
import { istiKlici } from "./domov-izbira.ts";
import { odpriVir } from "./kaj-potrebuje-tebe.tsx";
import { useStanjeSej } from "./seje.tsx";
import { dodajVPolje } from "./zanka-poslusanja.ts";
import { OgledZaslona, pokaziLininZaslon } from "./ogled-zaslona.tsx";

/**
 * Lina 2.0: lupina programa (leva zlozljiva navigacija, zgornja vrstica, vsebina). Zasloni z lastnimi podatki
 * (Domov, Pogovor, Koledar, Imenik, Klici) so nove komponente; znanje, narocila, dnevnik, zapiski, linija in nastavitve
 * so obstojeci LinaDesk v vdelanem nacinu (nic ni odstranjeno). Strani brez pravega vira podatkov se ne pokazejo.
 */
type Props = Parameters<typeof LinaDesk>[0];

const LASTNI: ReadonlyArray<Stran> = ["domov", "pogovor", "koledar", "imenik", "novice", "mediji", "kontrola", "racunalnik", "poraba", "zvezki", "grafi", "klic"];
const KLJUC_MENIJA = "lina2-menu-zmanjsan";
const KLJUC_OBVESTILA_POSODOBITVE = "lina-obvestilo-posodobitve";

/** Z2 (posvet zasnove 19. 12. 2026): edino mesto stanja linije in mozganov (glava okvirja). */
export function StanjeGlave({ oznaka, mozgani, ponudnik, onOdpriLinijo, onOdpriMozgane }: { oznaka: OznakaLinije; mozgani: boolean; ponudnik?: string | null; onOdpriLinijo: () => void; /** UI-6: »Možgani niso povezani« je pot do njihove nastavitve */ onOdpriMozgane?: () => void }) {
  const pika = oznaka.ton === "ok" ? "lina2-pika-ok" : oznaka.ton === "zaprta" ? "lina2-pika-slaba" : "lina2-pika-neznano";
  return (
    <p className="lina2-stanje" role="status">
      <span className={`lina2-pika ${pika}`} aria-hidden="true" />
      {oznaka.odpreLinijo ? (
        <button type="button" className="lina2-stanje-gumb" aria-label={t("linOznakaOdpri")} onClick={onOdpriLinijo}>{t(oznaka.kljuc)}</button>
      ) : <span>{t(oznaka.kljuc)}</span>}
      <span className="lina2-loci" aria-hidden="true">·</span>
      {mozgani || !onOdpriMozgane ? (
        <span>{mozgani ? `${t2("mozganiDa")}: ${ponudnik ?? "OK"}` : t2("mozganiNe")}</span>
      ) : <button type="button" className="lina2-stanje-gumb" onClick={onOdpriMozgane}>{t2("mozganiNe")}</button>}
    </p>
  );
}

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
  // platno ob Pogovoru (OpenAgentd): privzeto odprto na sirokem zaslonu, potem velja zadnja izbira; Ctrl/Cmd+D ga preklopi
  const [platno, setPlatnoStanje] = useState(false);
  const [zavihekPlatna, setZavihekPlatna] = useState<ZavihekPlatna>("dela");
  // fokus po preklopu: "platno" = izbrani zavihek, "gumb" = Pokazi platno (gumb in bliznjica ob zaprtju); odpiranje z bliznjico fokusa ne premika
  const [fokusPlatna, setFokusPlatna] = useState<"platno" | "gumb" | null>(null);
  const pokaziRef = useRef<HTMLButtonElement>(null);
  // ob menjavi strani platno ob vrnitvi ne krade fokusa (pregled ecc 19. 12.)
  useEffect(() => { setFokusPlatna(null); }, [aktivnaStran]);
  const setPlatno = (odprto: boolean, fokus: "platno" | "gumb" | null = null) => {
    setPlatnoStanje(odprto);
    setFokusPlatna(fokus);
    try { shraniPlatno(window.localStorage, odprto); } catch { /* shramba ni na voljo: platno dela, samo brez spomina */ }
  };
  useEffect(() => {
    let shramba: Storage | null = null;
    try {
      shramba = window.localStorage;
    } catch {
      shramba = null;
    }
    setPlatnoStanje(zacetnoPlatno(shramba, window.innerWidth));
  }, []);
  useEffect(() => {
    if (fokusPlatna === "gumb") pokaziRef.current?.focus();
  }, [fokusPlatna, platno]);
  useEffect(() => {
    if (aktivnaStran !== "pogovor") return;
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    const ob = (e: KeyboardEvent) => {
      if (!jeBliznjicaPlatna(e, mac)) return;
      if (odprtoPogovornoOkno(document)) return;
      e.preventDefault();
      // zaprto platno bi fokus pustilo na body: fokus na Pokazi platno (kot gumb Skrij)
      setPlatno(!platno, platno ? "gumb" : null);
    };
    window.addEventListener("keydown", ob);
    return () => window.removeEventListener("keydown", ob);
  }, [aktivnaStran, platno]);
  const platnoZDelom = aktivnaStran === "pogovor" && platno && zavihekPlatna === "dela";
  // 0.2.46 narek v tuje polje: most za lupino (izklopljen, dokler lupina ne nastavi LINA_NAREK=1)
  useEffect(() => namestiMostNareka(), []);
  // NALOGA-58: brez izrecnega cilja (#stran, ?stran=, zavihek lupine) Lina odpre zadnji zaslon in drsnik, kjer je uporabnik ostal.
  const spominNalozen = useRef(false);
  // NALOGA-67: zacetni in iz spomina obnovljeni zaslon nista obisk uporabnika
  const preskociObisk = useRef<string | null>(aktivnaStran);
  const drsniki = useRef<Record<string, number>>({});
  useEffect(() => {
    let ziv = true;
    const naslov = window.location.hash;
    const vNaslovu = [naslov.slice(1), new URLSearchParams(window.location.search).get("stran")];
    void naloziSpomin().then((sp) => {
      if (!ziv) return;
      drsniki.current = { ...sp.drsniki, ...drsniki.current };
      spominNalozen.current = true;
      const cilj = sp.stran as Stran | null;
      // stran, ki jo je lastnik izbral z naslovom okna ali s klikom med nalaganjem, ima prednost; neznan naslov ni izbira in spomina ne prepise
      if (vNaslovu.includes(aktivnaStran) || window.location.hash !== naslov) zapomniSi({ stran: prikazana.current });
      else if (!vNaslovu.some(Boolean) && cilj && veljavnaStran(cilj, nacin) === cilj) {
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
    const naslov = window.location.hash;
    // Vsebina zaslona se nalozi po izrisu; brskalnik polozaj omeji na visino strani. Sidro ali druga stran v vmesnem casu ima prednost.
    if (y > 0) window.requestAnimationFrame(() => window.setTimeout(() => { if (window.location.hash === naslov) window.scrollTo({ top: y }); }, 120));
  }
  const [zmanjsan, setZmanjsan] = useState(false);
  const [iskanje, setIskanje] = useState("");
  const [ukaz, setUkaz] = useState<{ id: number; besedilo: string } | null>(null);
  const [glas, setGlas] = useState(0);
  const [novaNaloga, setNovaNaloga] = useState(0);
  // stanje zanke iz traku v glavi; Domov (plosca pozornosti) ga dobi brez druge poizvedbe
  const [zanka, setZanka] = useState<ZankaPozornosti | null>(null);
  // Linin dok v glavi: stanje mikrofona aktivne plosce pogovora, stevilo postavk »Potrebuje vnos« in zahteva za odprtje plosce pozornosti
  const [glasStanje, setGlasStanje] = useState<"mirno" | "poslusam" | "prepisujem">("mirno");
  const [vnosov, setVnosov] = useState(0);
  const [odpriPozornost, setOdpriPozornost] = useState(0);
  const [zdaj, setZdaj] = useState<Date | null>(null);
  const vnosRef = useRef<HTMLTextAreaElement>(null);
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

  // UI-3: klic, ki pride ob odprtem Domovu ali strani Klici, se pokaze sam; ob napaki ostanejo prejsnji klici
  const [klici, setKlici] = useState(props.calls);
  useEffect(() => setKlici(props.calls), [props.calls]);
  useEffect(() => {
    if (aktivnaStran !== "domov" && aktivnaStran !== "klic") return;
    let ziv = true;
    const osvezi = () => void listCalls().then((n) => { if (ziv) setKlici((prej) => (istiKlici(prej, n) ? prej : n)); }).catch(() => undefined);
    osvezi();
    const ustavi = intervalVidno(osvezi, 10_000);
    return () => { ziv = false; ustavi(); };
  }, [aktivnaStran]);
  // UI-4: klic, izbran na Domovu; stran Klici ga odpre in pomakne v pogled, ob odhodu z nje se pozabi
  const [izbranKlic, setIzbranKlic] = useState<string | null>(null);
  useEffect(() => { if (aktivnaStran !== "klic") setIzbranKlic(null); }, [aktivnaStran]);
  function odpriKlic(sid: string) {
    setIzbranKlic(sid);
    pojdi("klic", true);
  }
  const { nepreverjeniCount: novihKlicev } = usePreverjeniKlici(klici);

  // C6: stanje nalog orkestratorja bere okvir ENKRAT (dok, kartica »Lina dela« in Naloge)
  const sejeStanje = useStanjeSej(true, 10_000);
  const [stanjeSej, setStanjeSej] = sejeStanje;
  const delo = useMemo(() => deloNalog(stanjeSej, (orodje, predogled) => stavekDejanja(orodje, predogled, jezikVmesnika())), [stanjeSej]);
  const [napakaNaloge, setNapakaNaloge] = useState("");
  async function ustaviNalogo() {
    if (!delo?.ustavi) return;
    setNapakaNaloge("");
    const r = await ukazOrkestratorjaFn({ data: { ukaz: { vrsta: "ustavi", id: delo.ustavi } } }).catch(() => null);
    if (r?.ok) setStanjeSej(r.stanje);
    else setNapakaNaloge(t2("dokUstaviNapaka"));
  }
  // C5: »Odpri« odpre sejo, ki caka (sveze stanje PRED izbiro), ne praznega obrazca nove naloge
  const [odpriSejo, setOdpriSejo] = useState(0);
  useEffect(() => { if (aktivnaStran !== "racunalnik") setOdpriSejo(0); }, [aktivnaStran]);
  // Skok z obvestila na TO vprasanje (ne sejaZaOdpri): ID in cas, da plosca Nalog odpre kartico in fokusira vrstico.
  const [odpriVprasanjeId, setOdpriVprasanjeId] = useState("");
  const [odpriVprasanjeCas, setOdpriVprasanjeCas] = useState(0);
  const [fokusZanke, setFokusZanke] = useState(0);
  useEffect(() => {
    if (aktivnaStran !== "racunalnik") {
      setOdpriVprasanjeId("");
      setOdpriVprasanjeCas(0);
    }
  }, [aktivnaStran]);
  async function odpriVprasanje() {
    const st = await stanjeOrkestratorjaFn().catch(() => null);
    if (st) setStanjeSej(st);
    setOdpriSejo(Date.now());
    pojdi("racunalnik", true);
  }
  // UI-7: pokaze, kaj je obstalo, in v prazno ukazno polje da OSNUTEK prosnje (poslje ga lastnik)
  function zataknilo() {
    pojdi("domov", true);
    setOdpriPozornost(Date.now());
    setIskanje((prej) => (prej.trim() ? prej : t2("zatVprasanje")));
  }
  // skica lastnika 20. 12. 2026: dogodki in opomniki dneva se berejo ENKRAT tukaj; znacka Koledar v meniju ter cip in kartica na Domovu kazejo isto stevilo
  const danes = useDanes();
  const dogodkovDanes = danes.pregled ? danes.vrstice.length : 0;
  // mesto v kartici »Lina dela« na Domovu: dok vanj izrise stanje in svoje gumbe (ena instanca nadzora zanke)
  const [mestoDela, setMestoDela] = useState<HTMLElement | null>(null);
  // razlicica v dnu menija: isti vir kot Nastavitve > O Lini (namescen paket); kjer Lina ni namescena kot paket, je ni
  const [razlicica, setRazlicica] = useState("");
  useEffect(() => {
    let ziv = true;
    void stanjePosodobitveFn().then((st) => { if (ziv && st.naVoljo) setRazlicica(st.namescena); }).catch(() => undefined);
    return () => { ziv = false; };
  }, []);
  // dok: kje je nadzor zanke, kdo napoveduje in kam vodi mikrofon (dok-stanje.ts)
  const naStrani = dokNaStrani(aktivnaStran);
  // stevec »Potrebuje vnos« zunaj Domova (na Domovu ga javlja plosca pozornosti, ki pozna tudi potrditev iz pogovora)
  const viriZunaj = useViriPozornosti(aktivnaStran !== "domov");
  const vnosovZunaj = vnosovZunajDomova(viriZaPlosco(viriZunaj, novihKlicev), zanka);

  // Pregled 0213 B7: agent (Claude Code v Lini) stoji, dokler lastnik ne odgovori - znacka na Racunalniku in obvestilo namizja
  // (ce ga je lastnik dovolil), tudi ko zavihek Racunalnik ni odprt; brez odgovora je vprasanje cez 10 min zavrnjeno.
  // 27. 12. 2026 (potrditve sproti): namesto 10-sekundnega povprasevanja okno caka na spremembo shrambe (cakajVprasanjaAgentovFn). Vsako
  // cakajoce vprasanje - tudi zanke zaslona - dobi SVOJE obvestilo (oznaka = ID), ki se zapre, ko je vprasanje zaprto na katerikoli napravi.
  // Klik samo odpre kartico TEGA vprasanja; odloci lastnik tam (geslo za »dovoli« ostane). Besedilo je splosno, ob »Ne moti« tiho.
  // Obvestilo ostane do odgovora (lastnik 28. 12. 2026), zato se zapre tudi ob kliku in ob zaprtju okna.
  const [vprasanj, setVprasanj] = useState(0);
  const odpriKarticoRef = useRef<(id: string, zaslon: boolean) => void>(() => undefined);
  useEffect(() => {
    let ziv = true;
    let zap = -1;
    const odprta = new Map<string, ObvestiloNamizja>();
    const zapriVsa = () => uskladiObvestila(odprta, [], () => null);
    window.addEventListener("pagehide", zapriVsa);
    const krog = async () => {
      while (ziv) {
        const st = await cakajVprasanjaAgentovFn({ data: { odkar: zap } }).catch(() => null);
        if (!ziv) return;
        if (st) {
          setVprasanj(st.caka.filter((v) => !v.zaslon).length);
          uskladiObvestila(odprta, st.caka, (id) => {
            if (typeof Notification === "undefined" || Notification.permission !== "granted") return null;
            const obv = new Notification(t2("obvestiloVprasanjaNaslov"), moznostiObvestila(id, st.tiho));
            const zaslon = Boolean(st.caka.find((v) => v.id === id)?.zaslon);
            obv.onclick = () => {
              obv.close();
              window.focus();
              odpriKarticoRef.current(id, zaslon);
            };
            return obv;
          });
        } else {
          // cakanje ni uspelo: znacka po stari poti, da stevilo ne zastari
          await stanjeVprasanjAgentovFn().then((s) => ziv && setVprasanj(cakajocaVprasanja(s))).catch(zapriVsa); // streznik ne odgovarja: ne ostane obvestilo, na katero ni mogoce odgovoriti
        }
        // napaka ali odgovor brez cakanja in brez spremembe (meja cakajocih povezav): pocasi kot prej, nikoli tesna zanka
        if (!st || (!st.cakal && st.zap === zap)) await new Promise((r) => setTimeout(r, 10_000));
        if (st) zap = st.zap;
      }
    };
    void krog();
    return () => {
      ziv = false;
      window.removeEventListener("pagehide", zapriVsa);
      zapriVsa();
    };
  }, []);

  // Naloga 28: streznik sam preverja GitHub (6 h); tu samo beremo njegovo stanje. Obvestilo namizja enkrat na razlicico (ce je
  // dovoljeno); klik nanj odpre Domov s pasom in gumbom Posodobi (obvestilo brskalnika na Linuxu gumba ne nosi).
  const [posodobitev, setPosodobitev] = useState<ObvestiloPosodobitve | null>(null);
  const pojdiRef = useRef<(s: Stran, skok?: boolean) => void>(() => undefined);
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
          pojdiRef.current("domov", true);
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

  /** skok: odpre doloceno vsebino (klic, vprasanje, polje); zapomnjeni polozaj strani je ne sme preglasiti, obnova pride sele za pomikom nanjo */
  function pojdi(cilj: Stran, skok = false) {
    const v = veljavnaStran(cilj, nacin);
    if (skok) {
      drsniki.current[v] = 0;
      zapomniSi({ drsniki: { [v]: 0 } }); // sicer se po ponovnem zagonu vrne stari polozaj
    }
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
  odpriKarticoRef.current = (id, zaslon) => {
    if (zaslon) setFokusZanke(Date.now());
    else {
      setOdpriVprasanjeId(id);
      setOdpriVprasanjeCas(Date.now());
    }
    pojdi(ciljKlikaObvestila(zaslon), true);
  };
  useEffect(() => {
    if (!fokusZanke || aktivnaStran !== "domov") return; // na prejsnji strani je lahko druga plosca zanke
    let ziv = true;
    let poskus = 0;
    const krog = () => {
      if (!ziv) return;
      const e = poisciKarticoZaslona();
      if (e) pokaziKartico(e);
      // kartica se nalozi po branju stanja zanke; brez ponovitve bi skok zgresil prazen Domov
      else if (poskus++ < 80) return void window.setTimeout(krog, 50);
      setFokusZanke(0); // porabljeno: poznejsa menjava strani fokusa ne prestavi
    };
    krog();
    return () => {
      ziv = false;
    };
  }, [fokusZanke, aktivnaStran]);

  // en preklop mikrofona za dok in lupino (Ctrl+Alt+P, main.js preklopiMikrofonPogovora); brez te funkcije lupina javi, da mikrofona na strani ni
  function preklopiMikrofon() {
    setGlas(Date.now());
    // mikrofon snema samo ob vidnem pogovoru: z Nalog in drugih strani klik najprej odpre Pogovor
    if (naStrani.mikNaPogovor) pojdi("pogovor");
  }
  const mikrofonRef = useRef(preklopiMikrofon);
  mikrofonRef.current = preklopiMikrofon;
  useEffect(() => {
    const w = window as Window & { __linaMikrofon?: () => void };
    w.__linaMikrofon = () => mikrofonRef.current();
    return () => { delete w.__linaMikrofon; };
  }, []);

  // Z8: `/` (zunaj vnosa) in Ctrl+K skoceta v ukazno polje zaslona (Domov: ukazna vrstica, Pogovor: polje pogovora); drugje odpre Domov.
  /** Fokus v ukazno polje zaslona; kjer ga ni, najprej odpre Domov (bliznjici `/` in Ctrl+K ter »Iskanje« v hitrem dostopu). */
  function vUkaznoPolje() {
    const polje = document.querySelector<HTMLElement>("[data-ukazno-polje]");
    if (polje) {
      polje.focus();
      return;
    }
    pojdiRef.current("domov", true);
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-ukazno-polje]")?.focus());
  }
  useEffect(() => {
    const naTipko = (e: KeyboardEvent) => {
      const dejanje = dejanjeBliznjice(tipkaIzDogodka(e), Boolean(document.querySelector("[data-ukazno-polje]")));
      if (!dejanje) return;
      e.preventDefault();
      vUkaznoPolje();
    };
    window.addEventListener("keydown", naTipko);
    return () => window.removeEventListener("keydown", naTipko);
  }, []);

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
      <a href="#glavna-vsebina" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-full focus:bg-[var(--color-signal)] focus:px-4 focus:py-2 focus:text-sm focus:text-[var(--color-paper)]">{t2("preskociNaVsebino")}</a>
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
                {n.id === skupine.dno[0]?.id ? (
                  // skica lastnika 20. 12. 2026: »Hitri dostop« - vsak vnos ima pravi cilj (Naloge, ukazno polje); Nastavitve so obstojeci vnos spodaj
                  <>
                    <li className="lina2-nav-naslov" role="presentation"><span className="lina2-nav-besedilo">{t2("navHitriDostop")}</span></li>
                    <li>
                      <button type="button" className="lina2-nav-gumb" data-hitri="naloga" title={zmanjsan ? t2("domNovaNaloga") : undefined} onClick={() => { setNovaNaloga(Date.now()); pojdi("racunalnik", true); }}>
                        <Ikona ime="opravilo" />
                        <span className="lina2-nav-besedilo">{t2("domNovaNaloga")}</span>
                      </button>
                    </li>
                    <li>
                      <button type="button" className="lina2-nav-gumb" data-hitri="iskanje" aria-keyshortcuts="/ Control+K Meta+K" title={zmanjsan ? t2("navIskanje") : undefined} onClick={vUkaznoPolje}>
                        <Ikona ime="kontrola" />
                        <span className="lina2-nav-besedilo">{t2("navIskanje")}</span>
                      </button>
                    </li>
                  </>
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
                        : n.id === "koledar" && dogodkovDanes > 0
                        ? `${n.oznaka}: ${dogodkovDanes} ${t2("navDanes")}`
                        : undefined
                    }
                    title={
                      n.id === "pogovor" && vprasanj > 0
                        ? `${n.oznaka}: ${vprasanj} ${t2("navVprasanjaAgenta")}`
                        : n.id === "klic" && novihKlicev > 0
                        ? `${n.oznaka}: ${novihKlicev} ${t2("obvestilaKlici")}`
                        : n.id === "koledar" && dogodkovDanes > 0
                        ? `${n.oznaka}: ${dogodkovDanes} ${t2("navDanes")}`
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
                    {/* stevilo dogodkov in opomnikov dneva (ni opozorilo, zato tiha barva) */}
                    {n.id === "koledar" && dogodkovDanes > 0 ? <span className="lina2-znacka-st lina2-znacka-tiha" aria-hidden="true">{dogodkovDanes}</span> : null}
                  </button>
                </li>
                </Fragment>
              ))}
            </ul>
          </nav>
          <div className="lina2-stranska-dno">
            {zmanjsan ? (
              <p className="lina2-online-pika" title={t(oznaka.kljuc)}>
                <span className={`lina2-pika ${pika}`} aria-hidden="true" />
                <span className="sr-only">{t(oznaka.kljuc)}</span>
              </p>
            ) : null}
            <button type="button" className="lina2-nav-gumb" title={zmanjsan ? t2("zatGumb") : undefined} onClick={zataknilo}>
              <Ikona ime="znanje" />
              <span className="lina2-nav-besedilo">{t2("zatGumb")}</span>
            </button>
            {props.brezGesla ? null : (
              <button
                type="button"
                className="lina2-nav-gumb"
                title={zmanjsan ? t2("navOdjava") : undefined}
                onClick={async () => {
                  await logoutFn();
                  await router.invalidate();
                }}
              >
                <Ikona ime="odjava" />
                <span className="lina2-nav-besedilo">{t2("navOdjava")}</span>
              </button>
            )}
            <button type="button" className="lina2-nav-gumb" aria-expanded={!zmanjsan} onClick={preklopiMeni}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={zmanjsan ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} />
              </svg>
              <span className="lina2-nav-besedilo">{zmanjsan ? t2("navRazsiri") : t2("navZmanjsaj")}</span>
            </button>
            {razlicica && !zmanjsan ? <p className="lina2-razlicica">{t2("navRazlicica").replace("{r}", () => razlicica)}</p> : null}
          </div>
        </aside>

        <div className="lina2-glavni">
          <header className="lina2-vrh" aria-label={t2("vrhAria")}>
            {/* lastnik 20. 12. 2026 (»Naj bo dok zgoraj na sredi«): dok zamenja trak »Lina dela« pod glavo; tretje vrstice ni. Izjema (pregled delte): v oknu 901-1280 px dok Z GUMBI dobi svojo vrstico pod glavo, ker ob stanju linije in uri zanj ni sirine (lina2.css) */}
            <Dok
              glas={glasStanje}
              vnosov={aktivnaStran === "domov" ? vnosov : vnosovZunaj}
              nadzorDrugje={naStrani.nadzorDrugje}
              vnosDrugje={naStrani.vnosDrugje}
              skrijDrugje={naStrani.skrijDrugje}
              kartica={aktivnaStran === "domov" ? mestoDela : null}
              napoved={naStrani.napoved}
              onStanje={setZanka}
              onZaslon={pokaziLininZaslon}
              onMikrofon={preklopiMikrofon}
              naloge={delo}
              napakaNaloge={delo ? napakaNaloge : ""}
              onOdpriNalogo={() => void odpriVprasanje()}
              onUstaviNalogo={() => void ustaviNalogo()}
              onPozornost={() => {
                if (aktivnaStran !== "domov") pojdi("domov", true);
                setOdpriPozornost(Date.now());
              }}
            />
            <div className="lina2-vrh-desno">
              <button type="button" className="lina2-ikona-gumb lina2-zvonec" aria-label={`${t2("obvestilaAria")}: ${novihKlicev > 0 ? `${novihKlicev} ${t2("obvestilaKlici")}` : t2("obvestilaNic")}`} title={novihKlicev > 0 ? `${novihKlicev} ${t2("obvestilaKlici")}` : t2("obvestilaNic")} onClick={() => pojdi("klic", true)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" />
                </svg>
                {novihKlicev > 0 ? <span className="lina2-znacka-st">{novihKlicev}</span> : null}
              </button>
              <StanjeGlave oznaka={oznaka} mozgani={Boolean(mozgani)} ponudnik={props.brain.vodi ?? props.brain.provider} onOdpriLinijo={() => pojdi("linija")} onOdpriMozgane={() => odpriVir("preklop", (s) => pojdi(s as Stran))} />
              <p className="lina2-ura" suppressHydrationWarning>
                <strong>{ura}</strong>
                <span>{datum}</span>
              </p>
            </div>
          </header>
          <OgledZaslona />

          <main id="glavna-vsebina" tabIndex={-1} className="lina2-vsebina">
            {aktivnaStran === "domov" && nacin === "osebna" && (!(props.pravila.imeLastnika ?? "").trim() || !props.pravila.spolLastnika) ? (
              <ImeKartica
                onShranjeno={() => router.invalidate()}
                zacetnoIme={props.pravila.imeLastnika ?? ""}
                zacetniTozilnik={props.pravila.imeLastnikaTozilnik ?? ""}
              />
            ) : null}
            {aktivnaStran === "domov" ? (
              <DomovPanel
                calls={klici}
                podjetje={props.line.catalog.company.name}
                linija={oznaka}
                // gumb na Domovu odpre Naloge zaradi »Nova naloga« ali tega, kar caka, Klice zaradi novih: vse to je na vrhu
                onOdpri={(z) => (jeStran(z, nacin) ? pojdi(z, z === "racunalnik" || z === "klic") : undefined)}
                brain={props.brain}
                ukaz={ukaz}
                glas={glas}
                onPrevzeto={prevzeto}
                strani={meni.map((m) => m.id)}
                posodobitev={posodobitev}
                zanka={zanka}
                onGlasStanje={setGlasStanje}
                onPrepis={(b) => setIskanje((prej) => dodajVPolje(prej, b))}
                onVnosov={setVnosov}
                odpriPozornost={odpriPozornost}
                onPozornostOdprta={() => setOdpriPozornost(0)}
                danes={danes}
                onMestoDela={setMestoDela}
                imeLastnika={props.pravila.imeLastnika ?? ""}
                telefonLinije={telefon}
                mozgani={Boolean(mozgani)}
                onOdpriKlic={odpriKlic}
                onVprasanja={() => void odpriVprasanje()}
                vnos={
                  // lastnik 20. 12. 2026: vnos je del okna pogovora na Domovu (prej lepljiva vrstica na dnu strani)
                  <UkaznaVrstica vrednost={iskanje} onVrednost={setIskanje} onPoslji={posljiUkaz} vnosRef={vnosRef} onMikrofon={() => setGlas(Date.now())} />
                }
              />
            ) : null}
            {aktivnaStran === "pogovor" || aktivnaStran === "racunalnik" ? (
              <div className="lina2-pogovor-platno" data-platno={aktivnaStran === "pogovor" && platno ? "1" : "0"}>
              <div className="min-w-0">
              {aktivnaStran === "pogovor" && !platno ? (
                <div className="mb-2 flex justify-end">
                  <button ref={pokaziRef} type="button" className="lina-gumb-majhen" aria-expanded={false} aria-keyshortcuts="Control+D Meta+D" onClick={() => setPlatno(true, "platno")}>{t2("platnoPokazi")}</button>
                </div>
              ) : null}
              <AsistentPanel
                naloge={aktivnaStran === "racunalnik"}
                sejeStanje={sejeStanje}
                odpriSejo={odpriSejo}
                onSejaOdprta={() => setOdpriSejo(0)}
                odpriVprasanjeId={odpriVprasanjeId}
                odpriVprasanjeCas={odpriVprasanjeCas}
                onVprasanjeOdprto={() => { setOdpriVprasanjeId(""); setOdpriVprasanjeCas(0); }}
                dodatekStanja={platnoZDelom ? null : <NadzorZanke zVnosom={aktivnaStran === "racunalnik"} />}
                onNaloge={(b) => pojdi(b ? "racunalnik" : "pogovor")}
                cakaVprasanj={vprasanj}
                brain={props.brain}
                ukaz={ukaz}
                glas={glas}
                novaNaloga={novaNaloga}
                onPrevzeto={prevzeto}
                onGlasStanje={setGlasStanje}
                pogovorModel={pogovorModel}
                izbireModelov={izbireModelov}
                onIzberiModel={izberiModel}
              />
              </div>
              {aktivnaStran === "pogovor" && platno ? <Platno zavihek={zavihekPlatna} onZavihek={setZavihekPlatna} onZapri={() => setPlatno(false, "gumb")} fokus={fokusPlatna === "platno"} /> : null}
              </div>
            ) : null}
            {aktivnaStran === "koledar" ? <KoledarPanel /> : null}
            {aktivnaStran === "imenik" ? <ImenikPanel calls={klici} /> : null}
            {aktivnaStran === "novice" ? <NovicePanel /> : null}
            {aktivnaStran === "mediji" ? <MedijiPanel /> : null}
            {aktivnaStran === "kontrola" ? <KontrolaTiskaPanel /> : null}
            {aktivnaStran === "poraba" ? <PorabaPanel /> : null}
            {aktivnaStran === "zvezki" ? <ZvezkiPanel klici={klici} /> : null}
            {aktivnaStran === "grafi" ? (
              <Suspense fallback={null}>
                <GrafiPanel />
              </Suspense>
            ) : null}
            {aktivnaStran === "klic" ? (
              <PrevzetiKliciPanel
                key={izbranKlic ?? "vsi"}
                calls={klici}
                zacetniKlic={izbranKlic}
                onVAsistentko={(b) => {
                  // T6: OSNUTEK v ukazno polje (nikoli setUkaz, ta poslje takoj)
                  setIskanje((prej) => dodajVPolje(prej, b));
                  vUkaznoPolje();
                }}
                storage={props.storage}
                pravila={props.pravila}
                telefonLinije={telefon}
                vdelanProps={props}
              />
            ) : null}
            {LASTNI.includes(aktivnaStran) ? null : <LinaDesk {...props} zacetniZavihek={aktivnaStran as RazdelekLine} vdelan telefonLinije={telefon} />}
          </main>

        </div>
      </div>
      {/* enkrat za vse strani: opomnik se prozi, dokler Lina tece (prej ni bil nikjer izrisan) */}
      <OpomnikiVOzadju />
    </div>
  );
}
