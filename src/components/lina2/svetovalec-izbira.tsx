import { useEffect, useState } from "react";
import { NAMIG, OZNAKA_POLJA } from "@/components/ui-lina.tsx";
import { izberiSvetovalceFn, preizkusiSvetovalcaFn, svetovalecFn } from "@/lib/lina/functions.ts";
import { t2 } from "./besedila.ts";

const IMENA = { claude: "Claude", agy: "Antigravity (agy)", grok: "Grok" } as const;
type Agent = keyof typeof IMENA;

/** Svetovalci: lastnik samo označi že prijavljene programe; ob označitvi se povezava takoj preizkusi. */
export function SvetovalecIzbira() {
  const [stanje, setStanje] = useState<Awaited<ReturnType<typeof svetovalecFn>> | null>(null);
  const [preizkus, setPreizkus] = useState<Partial<Record<Agent, "teče" | "ok" | "ne">>>({});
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

  async function spremeni(agent: Agent, oznacen: boolean) {
    const agenti = oznacen ? [...stanje!.izbrani, agent] : stanje!.izbrani.filter((a) => a !== agent);
    setStanje(await izberiSvetovalceFn({ data: { agenti } }));
    if (!oznacen) return setPreizkus((p) => ({ ...p, [agent]: undefined }));
    setPreizkus((p) => ({ ...p, [agent]: "teče" }));
    const r = await preizkusiSvetovalcaFn({ data: { agent } }).catch(() => ({ ok: false }));
    setPreizkus((p) => ({ ...p, [agent]: r.ok ? "ok" : "ne" }));
  }

  return (
    <fieldset className="mt-4">
      <legend className={OZNAKA_POLJA}>{t2("svetovalecNaslov")}</legend>
      {stanje.naVoljo.map((a) => (
        <label key={a} className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={stanje.izbrani.includes(a)} onChange={(e) => void spremeni(a, e.target.checked).catch(() => undefined)} />
          {IMENA[a]}
          <span role="status" className="text-xs text-[var(--color-moss)]">
            {preizkus[a] === "teče" ? t2("svetovalecPreverjam") : preizkus[a] === "ok" ? t2("svetovalecPovezan") : preizkus[a] === "ne" ? t2("svetovalecNiOdgovora") : ""}
          </span>
        </label>
      ))}
      <p className={NAMIG}>{t2("svetovalecOpis")}</p>
    </fieldset>
  );
}
