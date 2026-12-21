import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { linZaslonPosnetekFn } from "@/lib/lina/functions.ts";
import type { IzidPosnetka } from "@/lib/lina/navidezni-zaslon.server.ts";
import { t2 } from "./besedila.ts";
import { LininZaslon } from "./linin-zaslon.tsx";
import { NadzorZanke } from "./nadzor-zanke.tsx";
import { naTocko, premakniTocko, zamikOgleda, type Tocka } from "./ogled-logika.ts";

/**
 * Lastnik 20. 12. 2026 (»ko kliknem gumb pokaži linin zaslon me vrze na nalog namesto na linin navidezni zaslon«): ogled Lininega
 * zaslona v Lini. Zaslon v ozadju (Xvfb) nima okna, zato Lina sproti pokaze posnetek; zaslon in naloga tečeta naprej.
 */
const DOGODEK = "lina:pokazi-zaslon";

/** Odpre ogled (en ogled v okvir.tsx posluša); gumbi »Linin zaslon« v doku, kartici in »Kaj potrebuje vas«. */
export const pokaziLininZaslon = () => window.dispatchEvent(new Event(DOGODEK));

/**
 * L1 (0.2.64): okno brez drevesa - slika je gumb, lastnik izbere mesto klika z misko ali puscicami in Enter. Izbira samo odpre vprasanje
 * »Dovoli enkrat«; slika ostane tu in ne gre modelu. Slika je zajem celega zaslona, zato je njena naravna velikost velikost zaslona.
 */
function IzbiraTocke({ slika, onTocka }: { slika: string; onTocka: (x: number, y: number) => void }) {
  const [zaslon, setZaslon] = useState<{ w: number; h: number } | null>(null);
  const [tocka, setTocka] = useState<Tocka | null>(null);
  const id = useId();
  const izberi = (e: MouseEvent<HTMLButtonElement>) => {
    if (!zaslon) return;
    // detail 0 = klik s tipkovnice (Enter, preslednica): velja tocka, premaknjena s puscicami
    const t = e.detail === 0 ? tocka : naTocko({ x: e.clientX, y: e.clientY }, e.currentTarget.getBoundingClientRect(), zaslon);
    if (!t) return;
    setTocka(t);
    onTocka(t.x, t.y);
  };
  const tipka = (e: KeyboardEvent<HTMLButtonElement>) => {
    const t = zaslon && tocka && premakniTocko(e.key, e.shiftKey, tocka, zaslon);
    if (!t) return;
    e.preventDefault();
    setTocka(t);
  };
  return (
    <>
      <p id={`${id}-o`} className="text-sm">{t2("ogledTockaOpis")}</p>
      <button type="button" className="lina-ogled-tocka" aria-label={t2("ogledTockaAria")} aria-describedby={`${id}-o`} onClick={izberi} onKeyDown={tipka} style={zaslon ? { width: `min(100%, calc(70vh * ${zaslon.w / zaslon.h}))` } : undefined}>
        <img
          src={slika}
          alt=""
          className="block h-auto w-full"
          onLoad={(e) => {
            const w = e.currentTarget.naturalWidth, h = e.currentTarget.naturalHeight;
            if (!w || !h || (zaslon?.w === w && zaslon.h === h)) return;
            setZaslon({ w, h });
            setTocka({ x: Math.floor(w / 2), y: Math.floor(h / 2) });
          }}
        />
        {zaslon && tocka ? <span aria-hidden="true" className="lina-ogled-kriz" style={{ left: `${(100 * (tocka.x + 0.5)) / zaslon.w}%`, top: `${(100 * (tocka.y + 0.5)) / zaslon.h}%` }} /> : null}
      </button>
      <p role="status" className="text-xs text-[var(--color-moss)]">{tocka ? t2("ogledTockaKje").replace("{x}", String(tocka.x)).replace("{y}", String(tocka.y)) : ""}</p>
    </>
  );
}

export function OgledZaslonaVsebina({ izid, onTocka }: { izid: IzidPosnetka | null; onTocka?: (x: number, y: number) => void }) {
  const vsebina = izid?.slika && onTocka ? (
    <IzbiraTocke slika={izid.slika} onTocka={onTocka} />
  ) : izid?.slika ? (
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
  const [izberiTocko, setIzberiTocko] = useState<((x: number, y: number) => void) | null>(null);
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
    // L4: hitro, dokler se slika spreminja (okvir pred klikom je viden manj kot sekundo), pocasneje, ko miruje
    let enakih = 0;
    let prejsnja: string | null = null;
    let zacetek = 0;
    const naprej = () => {
      if (zivo) cas = setTimeout(nalozi, zamikOgleda(enakih, zacetek ? performance.now() - zacetek : 0));
    };
    // skrito okno ne zajema zaslona
    const nalozi = () => {
      zacetek = 0;
      if (document.visibilityState !== "visible") return naprej();
      zacetek = performance.now();
      linZaslonPosnetekFn()
        .then((n) => {
          enakih = n.slika === prejsnja ? enakih + 1 : 0;
          prejsnja = n.slika;
          if (zivo) setIzid(n);
        })
        .catch(() => zivo && setIzid({ slika: null, koda: "napaka" }))
        .finally(naprej);
    };
    nalozi();
    return () => {
      zivo = false;
      clearTimeout(cas);
    };
  }, [odprt]);
  // po izbiri tocke gumb slike izgine: fokus ostane v oknu (naslednji Tab gre na Ustavi / Dovoli), nikoli sam na »Dovoli«
  useEffect(() => {
    if (odprt && !izberiTocko && document.activeElement === document.body) okno.current?.focus();
  }, [odprt, izberiTocko]);
  return (
    <dialog ref={okno} tabIndex={-1} className="lina-ogled-zaslona" aria-labelledby={`${id}-n`} aria-describedby={`${id}-o`} onClose={() => setOdprt(false)}>
      {odprt ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={`${id}-n`} className="text-base font-semibold">{t2("linZaslonNaslov")}</h2>
              <p id={`${id}-o`} className="text-xs text-[var(--color-moss)]">{t2("ogledOpis")}</p>
            </div>
            <button type="button" className="lina-gumb-majhen" autoFocus onClick={() => setOdprt(false)}>{t2("ogledZapri")}</button>
          </div>
          {/* L2b: Ustavi, Dovoli, Zavrni ... z istim zetonom kot dok; Esc tu samo zapre ogled (esc-ustavi.ts) */}
          <NadzorZanke zVnosom={false} onTocka={(f) => setIzberiTocko(() => f)} />
          <OgledZaslonaVsebina izid={izid} onTocka={izberiTocko ?? undefined} />
        </div>
      ) : null}
    </dialog>
  );
}
