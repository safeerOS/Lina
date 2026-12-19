import { useCallback, useEffect, useId, useRef, useState } from "react";
import { linZaslonStanjeFn, linZaslonUkazFn } from "@/lib/lina/functions.ts";
import { t2, type Beseda2 } from "./besedila.ts";

type Stanje = Awaited<ReturnType<typeof linZaslonStanjeFn>>;
const NAPAKE: Record<string, Beseda2> = {
  x11: "linZaslonNapakaX11",
  "ni-xephyr": "linZaslonNapakaNiXephyr",
  "ni-xvfb": "linZaslonNapakaNiXvfb",
  "druga-vrsta": "linZaslonNapakaDrugaVrsta",
  windows: "linZaslonNiNaVoljo",
};

/** F1: Linin lastni zaslon (vklopi v ozadju / z ogledom / ustavi). Klik lastnika je njegova potrditev. */
export function LininZaslon() {
  const [st, setSt] = useState<Stanje | null>(null);
  const [zaposlen, setZaposlen] = useState(false);
  const [napaka, setNapaka] = useState("");
  const opisId = useId();
  const koren = useRef<HTMLDivElement>(null);
  const zivo = useRef(true);
  const osvezi = useCallback(() => void linZaslonStanjeFn().then((n) => zivo.current && setSt(n)).catch(() => undefined), []);
  useEffect(() => {
    zivo.current = true;
    osvezi();
    // uporabnik lahko zapre okno ogleda ali ukaz da druga seja: stanje se prebere znova, ko se okno vrne v ospredje
    const vidno = () => document.visibilityState === "visible" && osvezi();
    window.addEventListener("focus", osvezi);
    document.addEventListener("visibilitychange", vidno);
    return () => {
      zivo.current = false;
      window.removeEventListener("focus", osvezi);
      document.removeEventListener("visibilitychange", vidno);
    };
  }, [osvezi]);
  async function ukaz(u: "ozadje" | "ogled" | "ustavi") {
    if (zaposlen) return;
    setNapaka("");
    setZaposlen(true);
    try {
      const n = await linZaslonUkazFn({ data: { ukaz: u } });
      if (!zivo.current) return;
      setSt(n);
      if (n.koda) setNapaka(t2(NAPAKE[n.koda] ?? "linZaslonNapaka"));
    } catch {
      if (zivo.current) setNapaka(t2("linZaslonNapaka"));
    } finally {
      if (zivo.current) {
        setZaposlen(false);
        // gumbi se zamenjajo (Vklopi <-> Ustavi): fokus ostane v skupini, ne pade na telo strani
        requestAnimationFrame(() => koren.current?.querySelector<HTMLButtonElement>("button")?.focus());
      }
    }
  }
  if (!st) return null;
  return (
    <div ref={koren} className="mt-3 text-sm" role="group" aria-labelledby={`${opisId}-n`} aria-describedby={opisId}>
      <strong id={`${opisId}-n`}>{t2("linZaslonNaslov")}</strong>
      <p id={opisId} className="text-xs text-[var(--color-moss)]">{t2("linZaslonOpis")}</p>
      <p role="status" className="mt-1 text-xs">
        {st.naVoljo
          ? st.vklopljen
            ? t2("linZaslonVklopljen").replace("{n}", String(st.stevilka)).replace("{vrsta}", t2(st.vrsta === "ogled" ? "linZaslonVrstaOgled" : "linZaslonVrstaOzadje"))
            : t2("linZaslonIzklopljen")
          : t2("linZaslonNiNaVoljo")}
      </p>
      {st.naVoljo ? (
        <div className="mt-1 flex flex-wrap gap-2">
          {st.vklopljen ? (
            <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void ukaz("ustavi")}>{t2("linZaslonUstavi")}</button>
          ) : (
            <>
              <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void ukaz("ozadje")}>{t2("linZaslonOzadje")}</button>
              <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void ukaz("ogled")}>{t2("linZaslonOgled")}</button>
            </>
          )}
        </div>
      ) : null}
      {napaka ? <p role="alert" className="mt-1 text-xs text-[var(--color-brass)]">{napaka}</p> : null}
    </div>
  );
}
