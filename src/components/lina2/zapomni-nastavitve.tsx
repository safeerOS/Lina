import { useEffect, useState } from "react";
import { FOKUS } from "@/components/ui-lina.tsx";
import { t2 } from "./besedila.ts";
import { naloziSpomin, nastaviZapomni, pozabiVse } from "./spomin.ts";

/** NALOGA-58: Nastavitve > Zasebnost: stikalo »Zapomni si moje nastavitve vmesnika« (privzeto vklopljeno) in »Pozabi«. */
export function ZapomniNastavitve({ razred }: { razred: string }) {
  const [vklop, setVklop] = useState<boolean | null>(null);
  const [sporocilo, setSporocilo] = useState("");
  const [caka, setCaka] = useState(false);
  useEffect(() => {
    let zivo = true;
    void naloziSpomin().then((s) => {
      if (zivo) setVklop(s.zapomni);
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
  if (vklop === null) return null;
  return (
    <section className="mt-4" aria-labelledby="zap-naslov">
      <h3 id="zap-naslov" className="text-sm font-medium">
        {t2("zapNaslov")}
      </h3>
      <label className={razred}>
        <input type="checkbox" checked={vklop} disabled={caka} aria-describedby="zap-opis" onChange={(e) => void spremeni(e.target.checked)} />
        {t2("zapStikalo")}
      </label>
      <p id="zap-opis" className="mt-1 text-xs text-[var(--color-moss)]">
        {t2("zapOpis")}
      </p>
      <button
        type="button"
        disabled={caka}
        aria-describedby="zap-pozabi-opis"
        className={`mt-2 min-h-11 rounded-full px-3 py-1 text-xs text-[var(--color-signal)] hover:bg-[var(--color-surface)] ${FOKUS}`}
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
