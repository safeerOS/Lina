import { useEffect, useState } from "react";
import { FOKUS } from "@/components/ui-lina.tsx";
import { stanjePredlogovFn } from "@/lib/lina/functions.ts";
import { t2 } from "./besedila.ts";
import { ZaslonStikalo } from "./mediji.tsx";
import { UpravljanjeStikalo } from "./upravljanje-stikalo.tsx";
import { nastaviPredloge } from "./predlogi-odjemalec.ts";
import { naloziSpomin, nastaviZapomni, pozabiVse } from "./spomin.ts";

/**
 * NALOGA-58 + NALOGA-67: Nastavitve > Zasebnost. Locene kategorije, vsaka s svojim stikalom in razlago v navadnem jeziku:
 * (a) funkcionalno »Zapomni si moje nastavitve vmesnika« in (b) »Osebni predlogi« (obe privzeto vklopljeni), stopnje opazovanja
 * racunalnika in »Pozabi«. Analitike za tretje in oglasevanja ni (ni kategorije). Nobena izbira ne blokira uporabe.
 */
export function ZapomniNastavitve({ razred }: { razred: string }) {
  const [vklop, setVklop] = useState<boolean | null>(null);
  const [predlogi, setPredlogi] = useState<boolean | null>(null);
  const [predlogiNapaka, setPredlogiNapaka] = useState(false);
  // po izklopu iz napake se gumb odmontira: fokus dobi polje, ki ga nadomesti (tipkovnica ne izgubi mesta)
  const [fokusPolja, setFokusPolja] = useState(false);
  const [sporocilo, setSporocilo] = useState("");
  const [caka, setCaka] = useState(false);
  useEffect(() => {
    let zivo = true;
    void naloziSpomin().then((s) => {
      if (zivo) setVklop(s.zapomni);
    });
    stanjePredlogovFn({ data: { pripete: [] } })
      .then((s) => {
        if (zivo) setPredlogi(s.vklop);
      })
      .catch(() => {
        // stanja ni bilo mogoce prebrati: stanje je neznano (streznik morda steje) - ne kot izklop; izklop ostane na voljo (naloga 78)
        if (zivo) setPredlogiNapaka(true);
      });
    return () => {
      zivo = false;
    };
  }, []);
  async function spremeni(nov: boolean) {
    setSporocilo("");
    const prej = vklop;
    setVklop(nov);
    setCaka(true);
    try {
      setVklop((await nastaviZapomni(nov)).zapomni);
    } catch {
      setVklop(prej);
      setSporocilo(t2("zapNapaka"));
    } finally {
      setCaka(false);
    }
  }
  async function spremeniPredloge(nov: boolean) {
    setSporocilo("");
    const prej = predlogi;
    setPredlogi(nov);
    setCaka(true);
    try {
      const r = await nastaviPredloge(nov);
      setPredlogi(r.vklop);
      if (predlogiNapaka) setFokusPolja(true);
      setPredlogiNapaka(false);
    } catch {
      setPredlogi(prej);
      setSporocilo(t2("zapNapaka"));
    } finally {
      setCaka(false);
    }
  }
  async function pozabi() {
    setSporocilo("");
    setCaka(true);
    try {
      await pozabiVse();
      setSporocilo(t2("zapPozabljeno"));
    } catch {
      setSporocilo(t2("zapNapaka"));
    } finally {
      setCaka(false);
    }
  }
  if (vklop === null || (predlogi === null && !predlogiNapaka)) return null;
  return (
    <section className="mt-4" aria-labelledby="zap-naslov">
      <h3 id="zap-naslov" className="text-sm font-medium">
        {t2("zapNaslov")}
      </h3>
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("zapUvod")}</p>

      <h4 className="mt-3 text-xs font-semibold">{t2("zapFunkNaslov")}</h4>
      <label className={razred}>
        <input type="checkbox" checked={vklop} disabled={caka} aria-describedby="zap-opis" onChange={(e) => void spremeni(e.target.checked)} />
        {t2("zapStikalo")}
      </label>
      <p id="zap-opis" className="mt-1 text-xs text-[var(--color-moss)]">
        {t2("zapOpis")}
      </p>

      <h4 className="mt-3 text-xs font-semibold">{t2("zapPredNaslov")}</h4>
      {predlogiNapaka ? (
        <>
          <p role="status" className="text-xs text-[var(--color-brass)]">{t2("zapPredNapaka")}</p>
          <button
            type="button"
            disabled={caka}
            aria-describedby="zap-pred-opis"
            className={`mt-1 min-h-11 rounded-full px-3 py-1 text-xs text-[var(--color-signal)] hover:bg-[var(--color-surface)] ${FOKUS}`}
            onClick={() => void spremeniPredloge(false)}
          >
            {t2("zapPredIzklopi")}
          </button>
        </>
      ) : (
        <label className={razred}>
          <input type="checkbox" checked={predlogi === true} autoFocus={fokusPolja} disabled={caka} aria-describedby="zap-pred-opis" onChange={(e) => void spremeniPredloge(e.target.checked)} />
          {t2("zapPredStikalo")}
        </label>
      )}
      <p id="zap-pred-opis" className="mt-1 text-xs text-[var(--color-moss)]">
        {t2("zapPredOpis")}
      </p>

      <ZaslonStikalo razred={razred} />
      <UpravljanjeStikalo razred={razred} />

      <button
        type="button"
        disabled={caka}
        aria-describedby="zap-pozabi-opis"
        className={`mt-3 min-h-11 rounded-full px-3 py-1 text-xs text-[var(--color-signal)] hover:bg-[var(--color-surface)] ${FOKUS}`}
        onClick={() => void pozabi()}
      >
        {t2("zapPozabi")}
      </button>
      <p id="zap-pozabi-opis" className="mt-1 text-xs text-[var(--color-moss)]">
        {t2("zapPozabiOpis")}
      </p>
      {sporocilo ? (
        <p role="status" className="text-xs text-[var(--color-brass)]">
          {sporocilo}
        </p>
      ) : null}
    </section>
  );
}
