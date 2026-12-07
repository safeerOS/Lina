import { useCallback, useEffect, useState } from "react";
import { nadaljujPorabaDanesFn, shraniMejoPorabeFn, stanjePorabeFn } from "@/lib/lina/functions.ts";
import { razberiVnosMeje, type PovzetekPorabe } from "@/lib/lina/meja-porabe.ts";
import { IME_PONUDNIKA, type BrainProvider } from "@/lib/lina/types.ts";
import { lokalizacija } from "@/lib/lina/besedila.ts";
import { Ikona } from "./domov.tsx";
import { t2 } from "./besedila.ts";

/**
 * NALOGA-85: pregled porabe placljivih modelov (danes, ta mesec, po ponudniku) in dnevna meja (stikalo privzeto izklopljeno, lastnik 7. 12. 2026; vklopi ga lastnik sam).
 * MejaPorabeNastavitve je ista kartica v Nastavitvah > Mozgani; zaslon Poraba je v levem meniju.
 */
const POLJE = "rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-2 py-1 text-sm";
const st = (n: number) => n.toLocaleString(lokalizacija());

function useStanjePorabe() {
  const [s, setS] = useState<PovzetekPorabe | null>(null);
  const [napaka, setNapaka] = useState(false);
  const osvezi = useCallback(() => {
    stanjePorabeFn()
      .then((x) => {
        setS(x);
        setNapaka(false);
      })
      .catch(() => setNapaka(true));
  }, []);
  useEffect(() => osvezi(), [osvezi]);
  return { s, setS, napaka, setNapaka, osvezi };
}

export function MejaPorabeNastavitve({ s, onS }: { s: PovzetekPorabe; onS: (s: PovzetekPorabe) => void }) {
  const [meja, setMeja] = useState(String(s.dnevnaMejaZetonov));
  const [napaka, setNapaka] = useState(false);
  const [neveljavno, setNeveljavno] = useState(false);
  const [shranjujem, setShranjujem] = useState(false);
  useEffect(() => setMeja(String(s.dnevnaMejaZetonov)), [s.dnevnaMejaZetonov]);
  async function shrani(popravek: { vklop?: boolean; dnevnaMejaZetonov?: number }) {
    setNapaka(false);
    setShranjujem(true);
    try {
      onS(await shraniMejoPorabeFn({ data: { popravek } }));
    } catch {
      setNapaka(true);
    } finally {
      setShranjujem(false);
    }
  }
  return (
    <fieldset className="flex flex-col gap-2" aria-label={t2("porMejaNaslov")}>
      <legend className="text-sm font-semibold">{t2("porMejaNaslov")}</legend>
      <p className="text-xs text-[var(--color-moss)]">{t2("porMejaOpis")}</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={s.vklop} disabled={shranjujem} onChange={(e) => void shrani({ vklop: e.target.checked })} />
        {t2("porMejaStikalo")}
      </label>
      <form
        className="flex flex-wrap items-center gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          const n = razberiVnosMeje(meja);
          setNeveljavno(n === null);
          if (n !== null) void shrani({ dnevnaMejaZetonov: n });
        }}
      >
        <label className="flex items-center gap-2">
          {t2("porMejaZetonov")}
          <input
            className={`${POLJE} w-36`}
            inputMode="numeric"
            value={meja}
            onChange={(e) => {
              setMeja(e.target.value);
              setNeveljavno(false);
            }}
            disabled={!s.vklop}
            aria-invalid={neveljavno || undefined}
            aria-describedby={neveljavno ? "poraba-meja-napaka" : undefined}
          />
        </label>
        <button type="submit" className="lina-gumb-majhen" disabled={!s.vklop || shranjujem}>
          {t2("porShrani")}
        </button>
      </form>
      {neveljavno && s.vklop ? <p id="poraba-meja-napaka" className="text-xs text-[var(--color-signal)]" role="alert">{t2("porNeveljavno")}</p> : null}
      {s.samoPomnilnik ? <p className="text-xs text-[var(--color-signal)]" role="alert">{t2("porSamoPomnilnik")}</p> : null}
      {napaka ? <p className="text-xs text-[var(--color-signal)]" role="alert">{t2("porNapaka")}</p> : null}
    </fieldset>
  );
}

/** Kartica za Nastavitve > Mozgani (samostojno nalozi stanje). */
export function MejaPorabeKartica() {
  const { s, setS, napaka } = useStanjePorabe();
  if (napaka) return <p className="text-xs text-[var(--color-signal)]" role="alert">{t2("porNapaka")}</p>;
  return s ? <MejaPorabeNastavitve s={s} onS={setS} /> : null;
}

export function PorabaPanel() {
  const { s, setS, napaka, setNapaka, osvezi } = useStanjePorabe();
  const [zaposlen, setZaposlen] = useState(false);
  async function nadaljuj() {
    setZaposlen(true);
    try {
      setS(await nadaljujPorabaDanesFn());
    } catch {
      setNapaka(true);
    } finally {
      setZaposlen(false);
    }
  }
  if (napaka && !s) return <p className="mt-5 text-sm text-[var(--color-signal)]" role="alert">{t2("porNapaka")}</p>;
  if (!s) return null;
  return <PorabaPogled s={s} onS={setS} zaposlen={zaposlen} onNadaljuj={() => void nadaljuj()} onOsvezi={osvezi} />;
}

/** Prikaz brez nalaganja (preizkus izrise ta del). */
export function PorabaPogled({
  s,
  onS,
  zaposlen,
  onNadaljuj,
  onOsvezi,
}: {
  s: PovzetekPorabe;
  onS: (s: PovzetekPorabe) => void;
  zaposlen: boolean;
  onNadaljuj: () => void;
  onOsvezi: () => void;
}) {
  const ponudniki = Object.entries(s.danes.poPonudniku).filter(([, n]) => (n ?? 0) > 0) as Array<[BrainProvider, number]>;
  return (
    <section className="mt-5 grid items-start gap-5 lg:grid-cols-2" aria-label={t2("porNaslov")}>
      <div className="lina-kartica flex flex-col gap-3">
        <h3><Ikona ime="poraba" /> {t2("porNaslov")}</h3>
        <p className="text-sm text-[var(--color-moss)]">{t2("porNamig")}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt>{t2("porDanes")}</dt>
          <dd>{st(s.danes.zetoni)} {t2("porZetonov")} · {st(s.danes.klici)} {t2("porKlicev")}</dd>
          <dt>{t2("porMesec")}</dt>
          <dd>{st(s.mesec.zetoni)} {t2("porZetonov")} · {st(s.mesec.klici)} {t2("porKlicev")}</dd>
        </dl>
        {s.vklop ? (
          <div className="flex flex-col gap-1 text-sm">
            <span>{t2("porMejaDanes")}: {st(s.danes.zetoni)} / {st(s.meja)} ({Math.min(s.odstotek, 999)} %)</span>
            <progress className="w-full" max={100} value={Math.min(100, s.odstotek)} aria-label={t2("porMejaDanes")} />
            {s.stopnja === "opozorilo" ? <p className="text-[var(--color-signal)]">{t2("porOpozorilo")}</p> : null}
            {s.stopnja === "dosezena" ? (
              <div className="flex flex-col gap-2" role="alert">
                <p className="text-[var(--color-signal)]">{t2("porDosezena")}</p>
                <button type="button" className="lina-gumb-majhen self-start" disabled={zaposlen} onClick={onNadaljuj}>
                  {t2("porNadaljuj")}
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-[var(--color-moss)]">{t2("porIzklopljeno")}</p>
        )}
        {ponudniki.length ? (
          <table className="text-sm">
            <caption className="text-left text-xs text-[var(--color-moss)]">{t2("porPoPonudniku")}</caption>
            <tbody>
              {ponudniki.map(([p, n]) => (
                <tr key={p}>
                  <th scope="row" className="pr-4 text-left font-normal">{IME_PONUDNIKA[p] ?? p}</th>
                  <td>{st(n)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <p className="text-xs text-[var(--color-moss)]">{t2("porNeSteje")}</p>
        <button type="button" className="lina-gumb-majhen self-start" onClick={onOsvezi}>
          {t2("porOsvezi")}
        </button>
      </div>
      <div className="lina-kartica">
        <MejaPorabeNastavitve s={s} onS={onS} />
      </div>
    </section>
  );
}
