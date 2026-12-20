import { useEffect, useId, useRef, useState } from "react";
import { linZaslonPosnetekFn } from "@/lib/lina/functions.ts";
import type { IzidPosnetka } from "@/lib/lina/navidezni-zaslon.server.ts";
import { t2 } from "./besedila.ts";
import { LininZaslon } from "./linin-zaslon.tsx";

/**
 * Lastnik 20. 12. 2026 (»ko kliknem gumb pokaži linin zaslon me vrze na nalog namesto na linin navidezni zaslon«): ogled Lininega
 * zaslona v Lini. Zaslon v ozadju (Xvfb) nima okna, zato Lina sproti pokaze posnetek; zaslon in naloga tečeta naprej.
 */
const DOGODEK = "lina:pokazi-zaslon";
const OSVEZI_MS = 1500;

/** Odpre ogled (en ogled v okvir.tsx posluša); gumbi »Linin zaslon« v doku, kartici in »Kaj potrebuje vas«. */
export const pokaziLininZaslon = () => window.dispatchEvent(new Event(DOGODEK));

export function OgledZaslonaVsebina({ izid }: { izid: IzidPosnetka | null }) {
  const vsebina = izid?.slika ? (
    <img src={izid.slika} alt={t2("ogledAlt")} className="block h-auto max-h-[70vh] w-full object-contain" />
  ) : izid?.koda === "izklopljen" ? (
    <p role="status">{t2("ogledIzklopljen")}</p>
  ) : izid?.koda ? (
    <p role="alert" className="text-[var(--color-brass)]">{t2(izid.koda === "ni-import" ? "ogledNiImport" : "ogledNapaka")}</p>
  ) : (
    <p role="status">{t2("ogledNalagam")}</p>
  );
  // vklop in ustavitev zaslona ostaneta v oknu tudi, ko je slika (gumb ne izgine pod lastnikom)
  return <>{vsebina}{izid ? <LininZaslon /> : null}</>;
}

export function OgledZaslona() {
  const okno = useRef<HTMLDialogElement>(null);
  const [odprt, setOdprt] = useState(false);
  const [izid, setIzid] = useState<IzidPosnetka | null>(null);
  const id = useId();
  useEffect(() => {
    const odpri = () => {
      setIzid(null);
      setOdprt(true);
    };
    window.addEventListener(DOGODEK, odpri);
    return () => window.removeEventListener(DOGODEK, odpri);
  }, []);
  useEffect(() => {
    const d = okno.current;
    if (!d) return;
    // showModal: fokus ostane v oknu, Esc zapre, ob zaprtju se fokus vrne na gumb, ki ga je odprl
    if (odprt && !d.open) d.showModal();
    if (!odprt && d.open) d.close();
  }, [odprt]);
  useEffect(() => {
    if (!odprt) return;
    let zivo = true;
    let cas: ReturnType<typeof setTimeout> | undefined;
    const naprej = () => {
      if (zivo) cas = setTimeout(nalozi, OSVEZI_MS);
    };
    // skrito okno ne zajema zaslona
    const nalozi = () => {
      if (document.visibilityState !== "visible") return naprej();
      linZaslonPosnetekFn()
        .then((n) => zivo && setIzid(n))
        .catch(() => zivo && setIzid({ slika: null, koda: "napaka" }))
        .finally(naprej);
    };
    nalozi();
    return () => {
      zivo = false;
      clearTimeout(cas);
    };
  }, [odprt]);
  return (
    <dialog ref={okno} className="lina-ogled-zaslona" aria-labelledby={`${id}-n`} aria-describedby={`${id}-o`} onClose={() => setOdprt(false)}>
      {odprt ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={`${id}-n`} className="text-base font-semibold">{t2("linZaslonNaslov")}</h2>
              <p id={`${id}-o`} className="text-xs text-[var(--color-moss)]">{t2("ogledOpis")}</p>
            </div>
            <button type="button" className="lina-gumb-majhen" autoFocus onClick={() => setOdprt(false)}>{t2("ogledZapri")}</button>
          </div>
          <OgledZaslonaVsebina izid={izid} />
        </div>
      ) : null}
    </dialog>
  );
}
