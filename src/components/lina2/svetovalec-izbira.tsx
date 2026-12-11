import { useEffect, useId, useState } from "react";
import { izberiSvetovalcaFn, svetovalecFn } from "@/lib/lina/functions.ts";
import { NAMIG, OZNAKA_POLJA, POLJE } from "@/components/ui-lina.tsx";
import { t2 } from "./besedila.ts";

const IMENA = { claude: "Claude", agy: "Antigravity (agy)", grok: "Grok" } as const;

/** Svetovalec lokalnega modela: lastnik samo izbere že prijavljen program; brez ključev in terminala. */
export function SvetovalecIzbira() {
  const [stanje, setStanje] = useState<Awaited<ReturnType<typeof svetovalecFn>> | null>(null);
  const id = useId();
  useEffect(() => {
    let zivo = true;
    svetovalecFn()
      .then((n) => zivo && setStanje(n))
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  if (!stanje?.naVoljo.length) return null;
  return (
    <div className="mt-4">
      <label htmlFor={id} className={OZNAKA_POLJA}>{t2("svetovalecNaslov")}</label>
      <select id={id} className={`${POLJE} max-w-sm`} value={stanje.izbran ?? ""} onChange={(e) => void izberiSvetovalcaFn({ data: { agent: e.target.value } }).then(setStanje).catch(() => undefined)}>
        <option value="">{t2("svetovalecBrez")}</option>
        {stanje.naVoljo.map((s) => (
          <option key={s} value={s}>{IMENA[s]}</option>
        ))}
      </select>
      <p className={NAMIG}>{t2("svetovalecOpis")}</p>
    </div>
  );
}
