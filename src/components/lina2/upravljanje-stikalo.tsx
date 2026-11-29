import { useEffect, useState } from "react";
import { nastaviUpravljanjeStikaloFn, upravljanjeStikaloFn } from "@/lib/lina/functions.ts";
import { t2 } from "./besedila.ts";

/** Naloga 68: stikalo »Lina sme upravljati racunalnik« (privzeto vklopljeno): dejanja v dovoljenem oknu, vsako z »Dovoli enkrat«. */
export function UpravljanjeStikalo({ razred }: { razred: string }) {
  const [vklop, setVklop] = useState<boolean | null>(null);
  const [sporocilo, setSporocilo] = useState("");
  useEffect(() => {
    let zivo = true;
    upravljanjeStikaloFn()
      .then((n) => {
        if (zivo) setVklop(n.vklopljen);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  async function spremeni(nov: boolean) {
    setSporocilo("");
    try {
      setVklop((await nastaviUpravljanjeStikaloFn({ data: { vklop: nov } })).vklopljen);
    } catch {
      setSporocilo(t2("upravljanjeNapaka"));
    }
  }
  if (vklop === null) return null;
  return (
    <div className="mt-4">
      <label className={razred}>
        <input type="checkbox" checked={vklop} onChange={(e) => void spremeni(e.target.checked)} />
        {t2("upravljanjeNaslov")}
      </label>
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("upravljanjeOpis")}</p>
      {sporocilo ? (
        <p role="status" className="text-xs text-[var(--color-brass)]">
          {sporocilo}
        </p>
      ) : null}
    </div>
  );
}
