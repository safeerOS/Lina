import { useEffect, useId, useRef, useState, type KeyboardEvent as TipkaReact } from "react";
import { createPortal } from "react-dom";
import { izidNalogeOdrezan, t2 } from "./besedila.ts";
import { Ikona } from "./domov.tsx";
import { fokusPoIzgubi, jeBliznjicaDoka, mikrofonDoka, napovedDoka, podDokom, postanekTab, premikFokusa, stanjeDoka, trajanjeBesedilo, type GlasDoka, type GumbDoka } from "./dok-stanje.ts";
import { LinaDela } from "./lina-dela.tsx";
import { NadzorZanke, type DelZanke } from "./nadzor-zanke.tsx";
import type { ZankaPozornosti } from "./pozornost.ts";
import { ZnackaStanja } from "./znacka-stanja.tsx";

type Lastnosti = {
  glas: GlasDoka;
  /** stevilo postavk »Potrebuje vnos« (plosca pozornosti na Domovu) */
  vnosov: number;
  /** Pogovor ima nadzor zanke ze v plosci ali platnu: dok tam ne podvaja Ustavi / Dovoli / Zavrni (dok-stanje.ts dokNaStrani) */
  nadzorDrugje: boolean;
  /** dok napoveduje bralniku zaslona; false, ko isto ze napove nadzor na strani Pogovor (sicer bi se vsak korak prebral dvakrat) */
  napoved: boolean;
  /** Domov: stevilo »Potrebuje vnos« je v vrstici povzetka, dok ga ne kaze kot gumb (dok-stanje.ts dokNaStrani) */
  vnosDrugje?: boolean;
  /** Domov: »Skrij« po koncu je v kartici »Lina dela«; drugje ga ob nadzoru na strani (Pogovor) kaze dok (dok-stanje.ts dokNaStrani) */
  skrijDrugje?: boolean;
  /** Domov: mesto v kartici »Lina dela«; dok vanj izrise stanje in SVOJE gumbe (ena instanca nadzora, brez druge poizvedbe) */
  kartica?: HTMLElement | null;
  onMikrofon: () => void;
  onPozornost: () => void;
  onZaslon: () => void;
};

/**
 * Linin dok (lastnik 20. 12. 2026): zgoraj na sredi, namesto traku »Lina dela«. Ovije NadzorZanke: stanje, Ustavi, Dovoli enkrat /
 * Zavrni in vnos nove smeri so NJEGOVI elementi (ista koda in isti zeton kot na Pogovoru), dok jih samo razporedi.
 * Zamisel (pika, vrstica, tabletka): Abhishek764/opensky, licenca MIT; koda je nasa.
 */
export function Dok({ onStanje, ...l }: Lastnosti & { onStanje?: (z: ZankaPozornosti | null) => void }) {
  return <NadzorZanke napoved={l.napoved} zVnosom={false} onStanje={onStanje} dok={(d) => <DokIzris d={d} {...l} />} />;
}

/** Izris doka iz podanega stanja (izvozen za preizkus izrisa). */
export function DokIzris({ d, glas, vnosov, nadzorDrugje, vnosDrugje, skrijDrugje, kartica, napoved, onMikrofon, onPozornost, onZaslon }: Lastnosti & { d: DelZanke | null }) {
  const s = stanjeDoka({ zanka: d?.st ?? null, glas, vnosov, koncanViden: d?.koncanViden ?? false, nadzorDrugje, vnosDrugje, skrijDrugje });
  const id = useId();
  const koren = useRef<HTMLDivElement>(null);
  const orodna = useRef<HTMLDivElement>(null);
  // null = privzeto za nacin (potrditev odprta, drugo zaprto); rocna izbira velja do menjave nacina
  const [odprto, setOdprto] = useState<boolean | null>(null);
  useEffect(() => setOdprto(null), [s.nacin]);
  const razsirjeno = s.gumbi.includes("vec") && (odprto ?? s.odprtoPrivzeto);
  // postanek Tab se pomni po IMENU gumba (data-dok-gumb), ne po indeksu: indeks bi po spremembi seznama pokazal na »Dovoli enkrat«
  const aktivni = useRef<GumbDoka>("mikrofon");
  const vDoku = useRef(false);
  const gumbi = () => Array.from(orodna.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
  const imeGumba = (b: Element | null) => (b?.closest<HTMLElement>("[data-dok-gumb]")?.dataset.dokGumb ?? "mikrofon") as GumbDoka;

  // en postanek Tab: fokus v orodni vrstici nosi natanko en gumb (ostali -1), tudi ko se seznam gumbov spremeni
  useEffect(() => {
    const g = gumbi();
    const imena = g.map(imeGumba);
    aktivni.current = postanekTab(aktivni.current, imena);
    // fokus je bil v doku in je padel na body (Dovoli / Zavrni / Skrij je izginil): vrni ga na neskodljiv gumb ali na vsebino strani
    if (vDoku.current && (!document.activeElement || document.activeElement === document.body)) {
      const cilj = fokusPoIzgubi(imena);
      if (cilj) {
        aktivni.current = cilj;
        g[imena.indexOf(cilj)]?.focus();
      } else {
        vDoku.current = false;
        document.getElementById("glavna-vsebina")?.focus();
      }
    }
    g.forEach((b, i) => (b.tabIndex = imena[i] === aktivni.current ? 0 : -1));
  });
  useEffect(() => {
    const tipka = (e: KeyboardEvent) => {
      if (!jeBliznjicaDoka(e)) return;
      e.preventDefault();
      const g = gumbi();
      g[g.map(imeGumba).indexOf(aktivni.current)]?.focus();
    };
    // klik zunaj doka: fokus ni vec »v doku« (blur brez relatedTarget tega ne pove)
    const zunaj = (e: PointerEvent) => {
      if (!koren.current?.contains(e.target as Node)) vDoku.current = false;
    };
    window.addEventListener("keydown", tipka);
    document.addEventListener("pointerdown", zunaj);
    return () => {
      window.removeEventListener("keydown", tipka);
      document.removeEventListener("pointerdown", zunaj);
    };
  }, []);
  // razsiritev se zapre ob kliku zunaj (Esc: naTipko)
  useEffect(() => {
    if (!razsirjeno) return;
    const zunaj = (e: PointerEvent) => {
      if (!koren.current?.contains(e.target as Node)) setOdprto(false);
    };
    document.addEventListener("pointerdown", zunaj);
    return () => document.removeEventListener("pointerdown", zunaj);
  }, [razsirjeno]);

  function naTipko(e: TipkaReact<HTMLDivElement>) {
    if (e.key === "Escape" && razsirjeno) {
      e.preventDefault(); // Esc najprej zapre razsiritev; nicesar ne ustavi (esc-ustavi.ts gleda defaultPrevented)
      setOdprto(false);
      orodna.current?.querySelector<HTMLButtonElement>("[data-dok-vec]")?.focus();
      return;
    }
    if (!orodna.current?.contains(e.target as Node) || (e.target as Element).tagName !== "BUTTON") return;
    const g = gumbi();
    const naprej = premikFokusa(e.key, g.indexOf(e.target as HTMLButtonElement), g.length);
    if (naprej === null) return;
    e.preventDefault();
    aktivni.current = imeGumba(g[naprej] ?? null);
    g.forEach((b, i) => (b.tabIndex = i === naprej ? 0 : -1));
    g[naprej]?.focus();
  }

  const poslusam = glas === "poslusam";
  const mik = mikrofonDoka(glas);
  const napovedano = napovedDoka({ napoved, nacin: s.nacin, vrstica: s.vrstica, glas });
  const vrstica = s.vrsticaKljuc ? t2(s.vrsticaKljuc) : s.vrstica;
  // koda naloge, faza in kratek izid (lastnik 20. 12. 2026): vidna v vrstici, dokler dok kaze delo ali konec; zunaj zivega obmocja
  const naloga = s.nacin !== "pika" && !s.vrsticaKljuc ? (d?.naloga ?? "") : "";
  // po koncu je vrstica doka izid; ce je v vrstici naloge ze CEL (ni odrezan), ga dok ne izpise drugic
  const izidVNalogi = s.nacin === "konec" && !!naloga && vrstica === d?.st.izid && !izidNalogeOdrezan(vrstica);
  const spodaj = podDokom({ razsirjeno, kartica: !!kartica, napaka: !!d?.napaka, nadzorDrugje, nacin: s.nacin });
  const izris: Record<GumbDoka, () => React.ReactNode> = {
    mikrofon: () => (
      <button type="button" className="lina-dok-mik" data-dok-gumb="mikrofon" data-poslusam={poslusam ? "" : undefined} aria-disabled={mik.onemogocen || undefined} aria-label={t2(mik.ime)} title={t2(mik.ime)} onClick={mik.onemogocen ? undefined : onMikrofon}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      </button>
    ),
    vnos: () => <button type="button" className="lina-dok-gumb" onClick={onPozornost}>{t2("pozVnos")} <strong>{s.stevec}</strong></button>,
    zaslon: () => <button type="button" className="lina-dok-gumb" onClick={onZaslon}>{t2("dokZaslon")}</button>,
    dovoli: () => d?.gumbi.dovoli,
    zavrni: () => d?.gumbi.zavrni,
    nadaljuj: () => d?.gumbi.nadaljuj,
    naredil_sem: () => d?.gumbi.naredilSem,
    ustavi: () => d?.gumbi.ustavi,
    skrij: () => d?.gumbi.skrij,
    vec: () => (
      <button type="button" className="lina-dok-gumb" data-dok-vec="" aria-expanded={razsirjeno} aria-controls={razsirjeno ? `${id}-vec` : undefined} onClick={() => setOdprto(!razsirjeno)}>
        {t2("dokVec")}
      </button>
    ),
  };

  return (
    <>
    <div
      ref={koren}
      className="lina-dok"
      data-nacin={s.nacin}
      data-stanje={s.stanje}
      onKeyDown={naTipko}
      onFocus={() => (vDoku.current = true)}
      onBlur={(e) => {
        // onemogocen ali odstranjen gumb (blur brez relatedTarget) zastavice ne izbrise
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) vDoku.current = false;
      }}
    >
      <div
        ref={orodna}
        role="toolbar"
        aria-label={t2("dokAria")}
        aria-keyshortcuts="Control+."
        className="lina-dok-vrsta"
        onFocus={(e) => {
          if ((e.target as Element).tagName === "BUTTON") aktivni.current = imeGumba(e.target as Element);
        }}
      >
        <span className="lina-dok-pika"><ZnackaStanja stanje={s.stanje} /></span>
        {izris.mikrofon()}
        {/* ob potrditvi je vprasanje v razsiritvi (v vrstici bi ga gumbi odrezali) */}
        {naloga ? <span className="lina-dok-besedilo" data-naloga="" title={naloga}>{naloga}</span> : null}
        {s.nacin !== "pika" && !(s.nacin === "potrditev" && razsirjeno) && vrstica && !izidVNalogi ? <span className="lina-dok-besedilo" title={vrstica}>{(s.nacin === "potrditev" && d?.vprasanje) || vrstica}</span> : null}
        {s.gumbi.filter((g) => g !== "mikrofon").map((g) => <span key={g} className="lina-dok-mesto" data-dok-gumb={g}>{izris[g]()}</span>)}
      </div>
      {/* potrditev (in na Domovu poslusanje / prepisovanje) se napove, fokus ostane, kjer je (stanjeDoka.samodejniFokus === false) */}
      <p className="sr-only" role="status" aria-live="polite">{napovedano ? `${t2(napovedano.kljuc)}${napovedano.dodatek ? `: ${napovedano.dodatek}` : ""}` : ""}</p>
      {spodaj === "razsiritev" ? (
        <div id={`${id}-vec`} className="lina-dok-vec" role="group" aria-label={t2("dokPotek")}>
          {s.nacin === "potrditev" && s.vrstica ? <p className="lina-dok-vprasanje">{d?.vprasanje ?? s.vrstica}</p> : null}
          {s.nacin === "potrditev" ? d?.predogled : null}
          {d?.st.cilj ? <p className="lina-dok-cilj">{d.st.cilj}</p> : null}
          {s.potek.length ? (
            <ol className="lina-dok-potek">{s.potek.map((k, i) => <li key={i}>{k}</li>)}</ol>
          ) : (
            <p className="lina-dok-opomba">{d?.st.zadnje || t2("dokBrezPoteka")}</p>
          )}
          {d?.mejnik ? <p className="lina-dok-opomba">{d.mejnik}</p> : null}
          {s.trajanje ? <p className="lina-dok-opomba">{trajanjeBesedilo(t2("zankaTrajanje"), s.trajanje)}</p> : null}
          {/* po koncu: kaj je Lina odprla in »Zapri Linin zaslon« (prej v traku) */}
          {s.nacin === "konec" && d?.odprla ? <p className="lina-dok-opomba">{d.odprla}</p> : null}
          {s.nacin === "konec" ? d?.gumbi.zapriZaslon : null}
          {d?.obrazecSmeri}
          {d?.napaka ? <p role="alert" className="lina-dok-napaka"><Ikona ime="odjava" /> {d.napaka}</p> : null}
        </div>
      ) : spodaj === "napaka" && d ? (
        // zaprta razsiritev: napaka ukaza (npr. »Ustavi« ni uspel) je VIDNA pod dokom, ne samo za bralnik zaslona; na Domovu jo kaze kartica
        <p role="alert" className="lina-dok-vec lina-dok-napaka"><Ikona ime="odjava" /> {d.napaka}</p>
      ) : spodaj === "namig" ? (
        // zaprta razsiritev med potrditvijo: lastnik brez odpiranja vidi, da Lina caka odgovor (Domov: kartica, Pogovor: plosca nadzora)
        <div className="lina-dok-vec lina-dok-opomba">{d?.predogled}<p>{t2("zankaNajprejPotrdi")}</p></div>
      ) : null}
    </div>
    {/* zunaj korena doka: dogodki kartice ne gredo skozi rocice doka (Esc, puscice, fokus) */}
    {kartica ? createPortal(<LinaDela d={d} onZaslon={onZaslon} />, kartica) : null}
    </>
  );
}
