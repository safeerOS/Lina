import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { izidNalogeOdrezan, t2 } from "./besedila.ts";
import { Ikona } from "./domov.tsx";
import { potekZanke, trajanjeBesedilo, trajanjeKoraka } from "./dok-stanje.ts";
import { stanjeKartice, type GumbKartice } from "./lina-dela.ts";
import type { DelZanke } from "./nadzor-zanke.tsx";
import { ZnackaStanja } from "./znacka-stanja.tsx";

/**
 * Telo kartice »Lina dela« na Domovu (skica lastnika 20. 12. 2026). Izrise ga Linin dok (dok.tsx) s portalom v kartico, zato je to ISTA
 * instanca nadzora zanke kot dok: eno branje stanja, en Esc, isti gumbi z zetonom in isti »Skrij« po koncu. Zivega obmocja tu ni
 * (korak in cakanje napove dok). Korak je pravi korak s streznika od meje korakov; delez ni izracunan in odstotka ni.
 */
export function LinaDela({ d, onZaslon }: { d: DelZanke | null; onZaslon: () => void }) {
  const s = stanjeKartice(d?.st ?? null, d?.koncanViden ?? false);
  const st = d?.st;
  const id = useId();
  const koren = useRef<HTMLDivElement>(null);
  const notri = useRef(false);
  const [potek, setPotek] = useState(false);
  const imaPotek = s.gumbi.includes("potek");
  useEffect(() => {
    if (!imaPotek) setPotek(false);
  }, [imaPotek]);
  // gumb s fokusom je izginil (Dovoli enkrat, Zavrni, Ustavi, Skrij): fokus gre na kartico, nikoli na drug ukaz (ponovljena tipka bi ga sprozila)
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

  const tece = s.nacin === "dela" || s.nacin === "potrditev" || s.nacin === "polovica" || s.nacin === "caka_tebe";
  const koraki = potekZanke(st?.potek);
  const trajanje = trajanjeKoraka(st?.trajanje);
  // koda naloge, faza in kratek izid (lastnik 20. 12. 2026): vidna, dokler kartica kaze delo ali konec; zivega obmocja tu ni
  const naloga = s.nacin !== "neznano" && s.nacin !== "miruje" ? (d?.naloga ?? "") : "";
  const gumbi: Record<GumbKartice, ReactNode> = {
    zaslon: <button type="button" className="lina-dok-gumb" data-linin-zaslon="" onClick={onZaslon}>{t2("zankaPokaziZaslon")}</button>,
    ustavi: d?.gumbi.ustavi,
    dovoli: d?.gumbi.dovoli,
    zavrni: d?.gumbi.zavrni,
    nadaljuj: d?.gumbi.nadaljuj,
    naredil_sem: d?.gumbi.naredilSem,
    zapri_zaslon: d?.gumbi.zapriZaslon,
    skrij: d?.gumbi.skrij,
    potek: (
      <button type="button" className="lina-dok-gumb" aria-expanded={potek} aria-controls={potek ? `${id}-potek` : undefined} onClick={() => setPotek(!potek)}>
        {t2("zankaPotek")}
      </button>
    ),
  };

  return (
    <div
      ref={koren}
      tabIndex={-1}
      className="lina-dela"
      data-nacin={s.nacin}
      onFocus={() => (notri.current = true)}
      onBlur={(e) => {
        // onemogocen ali odstranjen gumb (blur brez relatedTarget) zastavice ne izbrise
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) notri.current = false;
      }}
    >
      {s.nacin === "neznano" ? <p className="lina-dela-opomba">{t2("domDelaNeznano")}</p> : (
        <p className="lina-dela-stanje">
          <ZnackaStanja stanje={s.stanje} />
          {tece && st ? <span className="lina-dela-zaslon">{t2(st.zaslon === "svoj" ? "zankaSvoj" : "zankaTvoj")}</span> : null}
        </p>
      )}
      {s.nacin === "miruje" ? <p className="lina-dela-opomba">{t2("domDelaPripravljena")}</p> : null}
      {naloga ? <p className="lina-dela-opomba" data-naloga="">{naloga}</p> : null}
      {/* ob potrditvi je v kartici vprasanje (cilj je v Poteku in v doku), da so Dovoli enkrat / Zavrni vidni brez pomika */}
      {tece && s.nacin !== "potrditev" && st?.cilj ? <p className="lina-dela-cilj" title={st.cilj}>{st.cilj}</p> : null}
      {/* vprasanje je izpisano v celoti ob Dovoli enkrat / Zavrni: lastnik mora videti, kaj dovoljuje */}
      {s.nacin === "potrditev" ? <p className="lina-dela-vprasanje">{d?.vprasanje ?? (st?.opis || st?.zadnje || st?.cilj)}</p> : null}
      {s.nacin === "potrditev" ? d?.predogled : null}
      {/* dopolnilo ali nova smer namesto odgovora: korak odpade; lastnik to vidi brez odpiranja »Poteka« (odprt »Potek« ima isti stavek ob vnosu) */}
      {s.nacin === "potrditev" && !(potek && imaPotek) ? <p className="lina-dela-opomba">{t2("zankaNajprejPotrdi")}</p> : null}
      {tece && s.nacin !== "potrditev" && st?.opis ? <p className="lina-dela-opomba">{t2("domDelaTrenutno").replace("{o}", () => st.opis)}</p> : null}
      {s.korak ? (
        <p className="lina-dela-korak">
          <span>{t2("domDelaKorak").replace("{k}", String(s.korak.k)).replace("{n}", String(s.korak.n))}</span>
          {/* besedilo ob vrstici pove isto, zato je vrstica za bralnik skrita; dolzina = pravi korak / meja korakov (lina2.css) */}
          <span className="lina-dela-vrstica" aria-hidden="true" style={{ "--lina-dela-korak": s.korak.k, "--lina-dela-najvec": s.korak.n } as CSSProperties}><span /></span>
        </p>
      ) : null}
      {/* kratek izid je ze v vrstici naloge; cel izid samo, ce vrstice naloge ni ali je izid v njej odrezan */}
      {s.nacin === "konec" && st?.izid && (!naloga || izidNalogeOdrezan(st.izid)) ? <p className="lina-dela-cilj">{st.izid}</p> : null}
      {s.nacin === "konec" && d?.odprla ? <p className="lina-dela-opomba">{d.odprla}</p> : null}
      {d?.napaka ? <p role="alert" className="lina-dok-napaka"><Ikona ime="odjava" /> {d.napaka}</p> : null}
      <div className="lina-dela-gumbi">
        {s.gumbi.map((g) => (gumbi[g] ? <span key={g} className="lina-dela-mesto" data-gumb={g}>{gumbi[g]}</span> : null))}
      </div>
      {potek && imaPotek ? (
        <div id={`${id}-potek`} className="lina-dela-potek" role="group" aria-label={t2("dokPotek")}>
          {s.nacin === "potrditev" && st?.cilj ? <p className="lina-dela-cilj">{st.cilj}</p> : null}
          {koraki.length ? <ol className="lina-dok-potek">{koraki.map((k, i) => <li key={i}>{k}</li>)}</ol> : <p className="lina-dela-opomba">{st?.zadnje || t2("dokBrezPoteka")}</p>}
          {trajanje ? <p className="lina-dela-opomba">{trajanjeBesedilo(t2("zankaTrajanje"), trajanje)}</p> : null}
          {d?.obrazecSmeri}
        </div>
      ) : null}
    </div>
  );
}
