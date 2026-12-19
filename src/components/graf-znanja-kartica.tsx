import { useEffect, useRef, useState } from "react";
import { t, type Beseda } from "@/lib/lina/besedila.ts";
import { grafZnanjaFn, izbrisiTrditevZnanjaFn, nastaviGrafZnanjaFn, pozabiGrafZnanjaFn, urediTrditevZnanjaFn } from "@/lib/lina/functions.ts";
import type { GrafZnanjaPogled } from "@/lib/lina/graf-znanja.server.ts";
import type { StatusZnanja } from "@/lib/lina/graf-znanja.ts";

const STANJA: ReadonlyArray<[StatusZnanja, Beseda]> = [
  ["razumljeno", "grafStanjeRazumljeno"],
  ["v_teku", "grafStanjeVTeku"],
  ["zmeda", "grafStanjeZmeda"],
];

/** »Kaj vem o tebi« (16. 12. 2026): graf znanja, ki ga Lina zapise med ucenjem v pogovoru - pregled, popravek, brisanje, stikalo. */
export function GrafZnanjaKartica({ onError }: { onError: (m: string) => void }) {
  const [g, setG] = useState<GrafZnanjaPogled | null>(null);
  const [urejam, setUrejam] = useState<string | null>(null);
  const [besedilo, setBesedilo] = useState("");
  const [lokalna, setLokalna] = useState("");
  const [zaposlen, setZaposlen] = useState(false);
  const zaposlenRef = useRef(false);

  useEffect(() => {
    void grafZnanjaFn()
      .then(setG)
      .catch((cause) => onError(cause instanceof Error ? cause.message : ""));
  }, []);

  async function izvedi(f: () => Promise<GrafZnanjaPogled>, potem?: () => void) {
    if (zaposlenRef.current) return;
    zaposlenRef.current = true;
    setZaposlen(true);
    setLokalna("");
    try {
      setG(await f());
      potem?.();
    } catch (cause) {
      setLokalna(cause instanceof Error ? cause.message : "");
    } finally {
      zaposlenRef.current = false;
      setZaposlen(false);
    }
  }

  const polje = "mt-1 w-full rounded-xl border border-[var(--color-rule)] bg-[var(--color-sheet)] text-[var(--color-ink)] px-3 py-2";
  const gumb = "w-fit rounded-xl border border-[var(--color-rule)] px-4 py-2 text-sm disabled:opacity-50";
  const trditve = g?.trditve ?? [];
  return (
    <section aria-labelledby="gz-naslov" className="grid gap-2">
      <h3 id="gz-naslov" className="text-lg">{t("grafNaslov")}</h3>
      <p className="text-sm text-[var(--color-moss)]">{t("grafRazlaga")}</p>
      <label className="flex items-start gap-2 text-sm" htmlFor="gz-stikalo">
        <input
          id="gz-stikalo"
          type="checkbox"
          className="mt-1 h-5 w-5"
          checked={g?.vklopljen ?? false}
          disabled={!g || zaposlen}
          onChange={(e) => void izvedi(() => nastaviGrafZnanjaFn({ data: { vklopljen: e.target.checked } }))}
        />
        <span>{t("grafStikalo")}</span>
      </label>
      <p className="text-xs text-[var(--color-moss)]">
        {trditve.length} / {g?.najvec ?? 300}
      </p>
      {g && trditve.length === 0 ? <p className="text-sm">{t("grafPrazno")}</p> : null}
      <ul className="grid gap-2 text-sm">
        {trditve.map((z) => (
          <li key={z.id} className="grid gap-1 rounded-xl border border-[var(--color-rule)] p-3">
            <p className="text-xs text-[var(--color-moss)]">{z.tema}</p>
            {urejam === z.id ? (
              <>
                <textarea aria-label={t("spominUredi")} rows={2} maxLength={240} value={besedilo} onChange={(e) => setBesedilo(e.target.value)} className={polje} />
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={gumb}
                    disabled={zaposlen}
                    onClick={() => void izvedi(() => urediTrditevZnanjaFn({ data: { id: z.id, trditev: besedilo } }), () => setUrejam(null))}
                  >
                    {t("spominShrani")}
                  </button>
                  <button type="button" className={gumb} onClick={() => setUrejam(null)}>
                    {t("spominPreklici")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>{z.trditev}</p>
                <label className="flex items-center gap-2" htmlFor={`gz-s-${z.id}`}>
                  <span>{t("grafStanje")}</span>
                  <select
                    id={`gz-s-${z.id}`}
                    aria-label={`${t("grafStanje")}: ${z.trditev}`}
                    value={z.status}
                    disabled={zaposlen}
                    className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-sheet)] text-[var(--color-ink)] px-2 py-1"
                    onChange={(e) => void izvedi(() => urediTrditevZnanjaFn({ data: { id: z.id, status: e.target.value } }))}
                  >
                    {STANJA.map(([v, b]) => (
                      <option key={v} value={v}>
                        {t(b)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={gumb}
                    aria-label={`${t("spominUredi")}: ${z.trditev}`}
                    onClick={() => {
                      setUrejam(z.id);
                      setBesedilo(z.trditev);
                    }}
                  >
                    {t("spominUredi")}
                  </button>
                  <button type="button" className={gumb} aria-label={`${t("spominIzbrisi")}: ${z.trditev}`} disabled={zaposlen} onClick={() => void izvedi(() => izbrisiTrditevZnanjaFn({ data: { id: z.id } }))}>
                    {t("spominIzbrisi")}
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className={gumb}
        disabled={zaposlen || trditve.length === 0}
        onClick={() => {
          if (window.confirm(t("grafPotrdiVse"))) void izvedi(() => pozabiGrafZnanjaFn());
        }}
      >
        {t("grafIzbrisiVse")}
      </button>
      {lokalna ? (
        <p role="alert" className="text-sm text-[var(--color-signal)]">
          {lokalna}
        </p>
      ) : null}
    </section>
  );
}
