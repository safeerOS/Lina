import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { zankaZaslonaStanjeFn, zankaZaslonaUkazFn } from "@/lib/lina/functions.ts";
import { intervalVidno } from "../vidno-interval.ts";
import { t2 } from "./besedila.ts";

type Stanje = Awaited<ReturnType<typeof zankaZaslonaStanjeFn>>;
type Ukaz = "ustavi" | "dovoli" | "zavrni" | "nadaljuj" | "naredil_sem" | "zapri_zaslon";
const TECE = new Set(["dela", "caka_potrditev", "caka_tebe", "polovica"]);
const OSVEZI_MS = 1000;
/** trak v glavi: ko zanka miruje, redko preveri, ali se je zacela (npr. iz pogovora). */
const OSVEZI_MIRUJE_MS = 2000;
/** koda napake vprasanja ob strani (streznik) -> besedilo v jeziku vmesnika */
const NAPAKA_OB_STRANI = { ni_modela: "zankaObStraniNiModela", napaka: "zankaObStraniNapaka", prazno: "zankaObStraniPrazno", zastarelo: "zankaObStraniZastarelo" } as const;
/** min 44 px: Ustavi in odgovori so glavni ukrepi, tudi na dotik. */
const GUMB = "min-h-[44px] min-w-[44px] rounded-full border border-[var(--color-rule)] bg-[var(--color-surface)] px-4 text-sm";

/**
 * 0.2.51 (Skydive 2, 4, 7, 10): nadzor zanke korakov na Lininem zaslonu. Vrstica stanja (kateri korak tece ali caka potrditev), vedno
 * vidno »na svojem zaslonu« / »na tvojem samo kaze«, Ustavi (tudi Esc), Dovoli enkrat / Zavrni, Nadaljuj na polovici meje, »Naredil
 * sem, nadaljuj« pri CAPTCHA ali prijavi; po koncu ena vrstica, kaj je odprla, in »Zapri Linin zaslon«. Vnos nove smeri ostane odklenjen
 * (koncan stavek ob Enter; glas samo ob pritisku mikrofona v pogovoru). Komentarji brez sumnikov.
 */
/**
 * trak (posvet ChatGPT, Grok in agy 19. 12. 2026): ista komponenta v glavi okvirja na vseh straneh, vidna samo med delom; pokaze cilj,
 * kje dela, kaj dela zdaj in zadnje izvedeno dejanje (iz izvajalnika), brez odstotkov; Pokazi Linin zaslon, Ustavi, Dovoli / Zavrni.
 */
export function NadzorZanke({ zVnosom = true, trak = false, onPokazi }: { zVnosom?: boolean; trak?: boolean; onPokazi?: () => void }) {
  const [st, setSt] = useState<Stanje | null>(null);
  const [cilj, setCilj] = useState("");
  const [napaka, setNapaka] = useState("");
  const [zaposlen, setZaposlen] = useState(false);
  const zivo = useRef(true);
  const nId = useId();
  const vnosId = useId();
  const obId = useId();
  const tece = !!st && TECE.has(st.faza);
  // med potrditvijo nova smer ne sme mimo Dovoli / Zavrni (nov cilj bi zbudil cakanje)
  const caka = st?.faza === "caka_potrditev";
  const fokusVTraku = useRef(false);
  // po koncu dela trak ostane z izidom in Zapri Linin zaslon, dokler ga uporabnik ne skrije (samo za delo, ki ga je videl)
  const [koncanPrikaz, setKoncanPrikaz] = useState(false);
  useEffect(() => {
    if (tece) setKoncanPrikaz(true);
  }, [tece]);
  // ko trak izgine s fokusom v sebi (Ustavi, Skrij), fokus gre na vsebino strani, ne na body
  const videnTrak = trak && (tece || koncanPrikaz);
  useEffect(() => {
    if (!trak || videnTrak || !fokusVTraku.current) return;
    fokusVTraku.current = false;
    if (!document.activeElement || document.activeElement === document.body) document.getElementById("glavna-vsebina")?.focus();
  }, [trak, videnTrak]);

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

  const poslji = useCallback(async (data: { ukaz: Ukaz | "cilj"; besedilo?: string; koncan?: boolean; zeton?: string }) => {
    setNapaka("");
    setZaposlen(true);
    try {
      const n = await zankaZaslonaUkazFn({ data });
      if (zivo.current) setSt(n);
      return true;
    } catch {
      if (zivo.current) setNapaka(t2("zankaNapaka"));
      return false;
    } finally {
      if (zivo.current) setZaposlen(false);
    }
  }, []);

  // Esc ustavi zanko (ustavitev je vedno varna); samo, ko tece
  useEffect(() => {
    if (!tece) return;
    const tipka = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // neodvisni pregled 19. 12.: Esc v odprtem pogovornem oknu zapre okno, ne ustavi zanke
      if ((e.target as Element | null)?.closest?.('[role="dialog"], dialog')) return;
      e.preventDefault(); // trak v glavi in nadzor na strani: ustavi se poslje enkrat
      void poslji({ ukaz: "ustavi" });
    };
    window.addEventListener("keydown", tipka);
    return () => window.removeEventListener("keydown", tipka);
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
    const b = cilj.trim();
    if (!b || caka) return;
    // cel vnos ob Enter je koncan stavek
    if (await poslji({ ukaz: "cilj", besedilo: b, koncan: true })) setCilj("");
  }

  if (!st) return null;
  const konec = st.faza === "koncano" || st.faza === "ustavljeno";
  const vrstica = tece
    ? `${t2("zankaDela").replace("{k}", String(st.korak)).replace("{n}", String(st.najvec))}${st.opis ? ` · ${st.opis}` : ""}`
    : st.faza === "ustavljeno"
      ? `${st.izid} ${t2("zankaUstavljena")}`
      : st.izid;
  // trak: en stalen element zivega obmocja (isti polozaj v drevesu, napove tudi konec); vidni del samo med delom
  const zivoObmocje = trak ? <p className="sr-only" role="status" aria-live="polite">{tece || konec ? vrstica : ""}</p> : null;
  if (trak && !tece && !(konec && koncanPrikaz)) return <>{zivoObmocje}{null}</>;
  if (!tece && !konec && !zVnosom) return null;

  return (
    <>{zivoObmocje}
    <section
      onFocus={() => (fokusVTraku.current = true)}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) fokusVTraku.current = false;
      }}
      className={`${trak ? "lina2-trak-dela " : ""}flex flex-col gap-2 rounded-lg border border-[var(--color-rule)] bg-[var(--color-sheet)] p-2 text-sm`} aria-labelledby={nId}>
      <div className="flex flex-wrap items-center gap-2">
        <strong id={nId}>{t2("zankaNaslov")}</strong>
        <span className="rounded-full border border-[var(--color-rule)] px-2 text-xs text-[var(--color-moss)]">{t2(st.zaslon === "svoj" ? "zankaSvoj" : "zankaTvoj")}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {trak && onPokazi ? <button type="button" className={GUMB} onClick={onPokazi}>{t2("zankaPokaziZaslon")}</button> : null}
          {tece ? (
            <button type="button" className={`${GUMB} border-[var(--color-signal)] font-semibold text-[var(--color-signal)]`} aria-keyshortcuts="Escape" title={t2("zankaUstaviNamig")} onClick={() => void poslji({ ukaz: "ustavi" })}>
              {t2("zankaUstavi")}
            </button>
          ) : trak ? (
            <button type="button" className={GUMB} onClick={() => setKoncanPrikaz(false)}>{t2("zankaSkrij")}</button>
          ) : null}
        </div>
      </div>
      {st.cilj && (tece || trak) ? <p className="text-xs font-semibold">{st.cilj}</p> : null}
      <p role={trak ? undefined : "status"} aria-live={trak ? undefined : "polite"} className="text-xs">
        {vrstica}
      </p>
      {tece && st.zadnje ? <p className="text-xs text-[var(--color-moss)]">{t2("zankaZadnje").replace("{d}", st.zadnje)}</p> : null}
      {st.faza === "caka_potrditev" ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={GUMB} disabled={zaposlen} onClick={() => void poslji({ ukaz: "dovoli", zeton: st.zeton })}>{t2("zankaDovoli")}</button>
          <button type="button" className={GUMB} disabled={zaposlen} onClick={() => void poslji({ ukaz: "zavrni", zeton: st.zeton })}>{t2("zankaZavrni")}</button>
        </div>
      ) : null}
      {st.faza === "polovica" ? (
        <button type="button" className={`${GUMB} self-start`} disabled={zaposlen} onClick={() => void poslji({ ukaz: "nadaljuj", zeton: st.zeton })}>{t2("zankaNadaljuj")}</button>
      ) : null}
      {st.faza === "caka_tebe" ? (
        <button type="button" className={`${GUMB} self-start`} disabled={zaposlen} onClick={() => void poslji({ ukaz: "naredil_sem", zeton: st.zeton })}>{t2("zankaNaredilSem")}</button>
      ) : null}
      {konec && st.odprto.length ? <p className="text-xs text-[var(--color-moss)]">{t2("zankaOdprla").replace("{seznam}", st.odprto.join(", "))}</p> : null}
      {konec && st.zaslon === "svoj" ? (
        <button type="button" className={`${GUMB} self-start`} disabled={zaposlen} onClick={() => void poslji({ ukaz: "zapri_zaslon" })}>{t2("zankaZapriZaslon")}</button>
      ) : null}
      {zVnosom ? (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => void oddaj(e)}>
          <label htmlFor={vnosId} className="sr-only">{t2(tece ? "zankaNovaSmer" : "zankaCilj")}</label>
          <input
            id={vnosId}
            value={cilj}
            maxLength={1000}
            autoComplete="off"
            placeholder={t2(tece ? "zankaNovaSmer" : "zankaCilj")}
            onChange={(e) => setCilj(e.target.value)}
            className="min-h-[44px] min-w-0 flex-1 rounded-full border border-[var(--color-rule)] bg-transparent px-3"
          />
          <button type="submit" className={GUMB} disabled={zaposlen || caka || !cilj.trim()}>{t2(tece ? "zankaSpremeni" : "zankaZacni")}</button>
        </form>
      ) : null}
      {zVnosom && tece ? (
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
      ) : null}
      {zVnosom ? <p role="status" aria-live="polite" className="text-xs">{odgovor}</p> : null}
      {napaka ? <p role="alert" className="text-xs text-[var(--color-signal)]">{napaka}</p> : null}
    </section>
    </>
  );
}
