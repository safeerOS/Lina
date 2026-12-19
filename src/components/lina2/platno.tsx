/**
 * Desno platno ob Pogovoru. Zamisel OpenAgentd (Apache-2.0, github.com/lthoangg/openagentd, design/layout.md: pogovor in
 * platno z zavihki, Mod+D ga skrije); koda je lastna. Nase moznosti: »Lina dela« (zanka na Lininem zaslonu z vprasanjem ob
 * strani) in Poraba.
 */
import { useEffect, useRef, type KeyboardEvent } from "react";
import { t2 } from "./besedila.ts";
import { NadzorZanke } from "./nadzor-zanke.tsx";
import { PorabaPanel } from "./poraba.tsx";

export type ZavihekPlatna = "dela" | "poraba";
const ZAVIHKI = [
  ["dela", "platnoLinaDela"],
  ["poraba", "platnoPoraba"],
] as const;
export function Platno({ zavihek, onZavihek, onZapri, fokus }: { zavihek: ZavihekPlatna; onZavihek: (z: ZavihekPlatna) => void; onZapri: () => void; fokus?: boolean }) {
  const gumbi = useRef<Array<HTMLButtonElement | null>>([]);
  // odprto z gumbom: fokus na izbrani zavihek (gumb Pokazi izgine iz strani)
  useEffect(() => {
    if (fokus) gumbi.current[ZAVIHKI.findIndex(([id]) => id === zavihek)]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- samo ob odprtju
  }, []);
  // vzorec WAI-ARIA za zavihke: puscici premakneta izbiro in fokus
  function tipka(e: KeyboardEvent<HTMLDivElement>) {
    const i = ZAVIHKI.findIndex(([id]) => id === zavihek);
    const z = ZAVIHKI.length;
    const n = e.key === "ArrowRight" ? (i + 1) % z : e.key === "ArrowLeft" ? (i - 1 + z) % z : e.key === "Home" ? 0 : e.key === "End" ? z - 1 : -1;
    if (n < 0) return;
    e.preventDefault();
    onZavihek(ZAVIHKI[n][0]);
    gumbi.current[n]?.focus();
  }
  return (
    <aside className="lina-kartica lina2-platno" aria-label={t2("platnoOznaka")}>
      <div className="flex items-center justify-between gap-2">
        <div role="tablist" aria-orientation="horizontal" aria-label={t2("platnoOznaka")} onKeyDown={tipka} className="flex gap-1.5">
          {ZAVIHKI.map(([id, kljuc], i) => {
            const aktiven = zavihek === id;
            return (
              <button
                key={id}
                id={`platno-zavihek-${id}`}
                ref={(g) => {
                  gumbi.current[i] = g;
                }}
                type="button"
                role="tab"
                aria-selected={aktiven}
                aria-controls="platno-vsebina"
                tabIndex={aktiven ? 0 : -1}
                onClick={() => onZavihek(id)}
                className={aktiven ? "rounded-full bg-[var(--color-ink-fill)] px-3.5 py-1.5 text-sm font-medium text-[var(--lina2-na-polnilu)]" : "lina-gumb-majhen"}
              >
                {t2(kljuc)}
              </button>
            );
          })}
        </div>
        <button type="button" className="lina-gumb-majhen" onClick={onZapri} aria-keyshortcuts="Control+D Meta+D">
          {t2("platnoSkrij")}
        </button>
      </div>
      <div id="platno-vsebina" role="tabpanel" aria-labelledby={`platno-zavihek-${zavihek}`} className="mt-3 min-h-0 overflow-y-auto">
        {zavihek === "dela" ? <NadzorZanke zVnosom /> : <PorabaPanel />}
      </div>
    </aside>
  );
}
