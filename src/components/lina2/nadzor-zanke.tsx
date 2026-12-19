import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { zankaZaslonaStanjeFn, zankaZaslonaUkazFn } from "@/lib/lina/functions.ts";
import { intervalVidno } from "../vidno-interval.ts";
import { t2 } from "./besedila.ts";

type Stanje = Awaited<ReturnType<typeof zankaZaslonaStanjeFn>>;
type Ukaz = "ustavi" | "dovoli" | "zavrni" | "nadaljuj" | "naredil_sem" | "zapri_zaslon";
const TECE = new Set(["dela", "caka_potrditev", "caka_tebe", "polovica"]);
const OSVEZI_MS = 1000;
/** trak v glavi: ko zanka miruje, redko preveri, ali se je zacela (npr. iz pogovora). */
const OSVEZI_MIRUJE_MS = 5000;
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
  const tece = !!st && TECE.has(st.faza);
  const fokusVTraku = useRef(false);
  // ko trak izgine s fokusom v sebi (npr. po Ustavi), fokus gre na vsebino strani, ne na body
  useEffect(() => {
    if (!trak || tece || !fokusVTraku.current) return;
    fokusVTraku.current = false;
    document.getElementById("glavna-vsebina")?.focus();
  }, [trak, tece]);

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
  useEffect(() => {
    if (!trak || tece) return;
    return intervalVidno(osvezi, OSVEZI_MIRUJE_MS);
  }, [trak, tece, osvezi]);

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

  async function oddaj(e: FormEvent) {
    e.preventDefault();
    const b = cilj.trim();
    if (!b) return;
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
  if (trak && !tece) return <>{zivoObmocje}{null}</>;
  if (!tece && !konec && !zVnosom) return null;

  return (
    <>{zivoObmocje}
    <section onFocus={() => (fokusVTraku.current = true)} onBlur={() => (fokusVTraku.current = false)} className={`${trak ? "lina2-trak-dela " : ""}flex flex-col gap-2 rounded-lg border border-[var(--color-rule)] bg-[var(--color-sheet)] p-2 text-sm`} aria-labelledby={nId}>
      <div className="flex flex-wrap items-center gap-2">
        <strong id={nId}>{t2("zankaNaslov")}</strong>
        <span className="rounded-full border border-[var(--color-rule)] px-2 text-xs text-[var(--color-moss)]">{t2(st.zaslon === "svoj" ? "zankaSvoj" : "zankaTvoj")}</span>
        {tece ? (
          <button type="button" className={`${GUMB} ml-auto border-[var(--color-signal)] font-semibold text-[var(--color-signal)]`} aria-keyshortcuts="Escape" title={t2("zankaUstaviNamig")} onClick={() => void poslji({ ukaz: "ustavi" })}>
            {t2("zankaUstavi")}
          </button>
        ) : null}
      </div>
      {trak && st.cilj ? <p className="text-xs font-semibold">{st.cilj}</p> : null}
      <p role={trak ? undefined : "status"} aria-live={trak ? undefined : "polite"} className="text-xs">
        {vrstica}
      </p>
      {trak && st.zadnje ? <p className="text-xs text-[var(--color-moss)]">{t2("zankaZadnje").replace("{d}", st.zadnje)}</p> : null}
      {trak && onPokazi ? (
        <button type="button" className={`${GUMB} self-start`} onClick={onPokazi}>{t2("zankaPokaziZaslon")}</button>
      ) : null}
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
          <button type="submit" className={GUMB} disabled={zaposlen || !cilj.trim()}>{t2(tece ? "zankaSpremeni" : "zankaZacni")}</button>
        </form>
      ) : null}
      {napaka ? <p role="alert" className="text-xs text-[var(--color-signal)]">{napaka}</p> : null}
    </section>
    </>
  );
}
