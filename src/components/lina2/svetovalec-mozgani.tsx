import { useEffect, useState } from "react";
import { NAMIG, OZNAKA_POLJA } from "@/components/ui-lina.tsx";
import { svetovalecMozganiFn } from "@/lib/lina/functions.ts";
import { t2 } from "./besedila.ts";

/** Možgani pogovora: običajni model (privzeto) ali označeni svetovalci (lastnik 17. 12. 2026). Brez prijavljenih svetovalcev (in izbire) ni prikazano. */
export function SvetovalecMozgani() {
  const [stanje, setStanje] = useState<Awaited<ReturnType<typeof svetovalecMozganiFn>> | null>(null);
  const [napaka, setNapaka] = useState("");
  useEffect(() => {
    let zivo = true;
    svetovalecMozganiFn({ data: {} })
      .then((n) => zivo && setStanje(n))
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  // tudi brez programov, kadar so svetovalci izbrani: lastnik mora vedno moči preklopiti nazaj
  if (!stanje || (!stanje.vklop && !stanje.naVoljo.length)) return null;

  async function izberi(vklop: boolean) {
    setNapaka("");
    try {
      setStanje(await svetovalecMozganiFn({ data: { vklop } }));
    } catch {
      setNapaka(t2("svMozNapaka"));
    }
  }

  return (
    <fieldset className="mt-4" aria-describedby="sv-moz-opis">
      <legend className={OZNAKA_POLJA}>{t2("svMozNaslov")}</legend>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="radio" name="sv-mozgani" className="h-5 w-5" checked={!stanje.vklop} onChange={() => void izberi(false)} />
        {t2("svMozObicajni")}
      </label>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="radio" name="sv-mozgani" className="h-5 w-5" checked={stanje.vklop} onChange={() => void izberi(true)} data-svetovalci-mozgani />
        {t2("svMozSvetovalci")}
      </label>
      <p id="sv-moz-opis" className={NAMIG}>{t2("svMozOpis")}</p>
      {napaka ? <p role="alert" className="text-sm text-[var(--color-signal)]">{napaka}</p> : null}
    </fieldset>
  );
}
