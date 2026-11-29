import { useEffect, useState } from "react";
import { Razdelek } from "@/components/ui-lina.tsx";
import { t } from "@/lib/lina/besedila.ts";
import {
  nastaviMozganeProgramiranjaFn,
  nastaviNacrtDiagramFn,
  nastaviKernelFn,
  nastaviOrkestratorFn,
  stanjeAgentPomociFn,
} from "@/lib/lina/functions.ts";

/**
 * Nastavitve > Agenti (lastnik 24. 11. 2026, »Lina nacrtuje z diagramom«): stikalo, privzeto VKLOPLJENO. Do odgovora streznika kaze
 * privzeto vrednost in je onemogoceno, da lastnik ne preklopi stanja, ki ga se ne vidi.
 */
export function NacrtStikalo({ id }: { id: string }) {
  const [vklop, setVklop] = useState(true);
  // orkestrator (25. 11. 2026, lastnikova ideja): privzeto vklopljen, isti razdelek Agenti
  const [ork, setOrk] = useState(true);
  // naloga 40: Lina-Kernel po potrebi (lastnikova ideja: privzeto vklopljen)
  const [kernel, setKernel] = useState(true);
  const [mozgani, setMozgani] = useState<string>("gemini");
  const [nalozeno, setNalozeno] = useState(false);
  useEffect(() => {
    let zivo = true;
    stanjeAgentPomociFn()
      .then((s) => {
        if (!zivo) return;
        setVklop(s.nacrtDiagram);
        setOrk(s.orkestrator);
        setKernel(s.kernel);
        if (s.mozganiProgramiranja) setMozgani(s.mozganiProgramiranja);
        setNalozeno(true);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  return (
    <Razdelek id={id} naslov={t("nacrtNaslov")}>
      <label className="flex cursor-pointer items-start gap-2 text-sm" htmlFor="nacrt-diagram-vklop">
        <input
          id="nacrt-diagram-vklop"
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={vklop}
          disabled={!nalozeno}
          onChange={(e) => {
            const v = e.target.checked;
            setVklop(v);
            void nastaviNacrtDiagramFn({ data: { vklop: v } }).then((r) => setVklop(r.vklopljen)).catch(() => setVklop(!v));
          }}
        />
        <span>{t("nacrtStikalo")}</span>
      </label>
      <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm" htmlFor="orkestrator-vklop">
        <input
          id="orkestrator-vklop"
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={ork}
          disabled={!nalozeno}
          onChange={(e) => {
            const v = e.target.checked;
            setOrk(v);
            void nastaviOrkestratorFn({ data: { vklop: v } }).then((r) => setOrk(r.vklopljen)).catch(() => setOrk(!v));
          }}
        />
        <span><strong>{t("orkStikaloNaslov")}.</strong> {t("orkStikalo")}</span>
      </label>
      <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm" htmlFor="kernel-vklop">
        <input
          id="kernel-vklop"
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={kernel}
          disabled={!nalozeno}
          onChange={(e) => {
            const v = e.target.checked;
            setKernel(v);
            void nastaviKernelFn({ data: { vklop: v } }).then((r) => setKernel(r.vklopljen)).catch(() => setKernel(!v));
          }}
        />
        <span><strong>{t("kernelStikaloNaslov")}.</strong> {t("kernelStikalo")}</span>
      </label>
      <div className="mt-4 flex flex-col gap-1 text-sm">
        <label htmlFor="ork-mozgani-izbira" className="font-medium text-[var(--color-ink)]">
          {t("orkMozganiNaslov")}
        </label>
        <p className="text-xs text-[var(--color-moss)]">{t("orkMozganiOpis")}</p>
        <select
          id="ork-mozgani-izbira"
          value={mozgani}
          disabled={!nalozeno || !ork}
          onChange={(e) => {
            const m = e.target.value;
            setMozgani(m);
            void nastaviMozganeProgramiranjaFn({ data: { mozgani: m } }).catch(() => undefined);
          }}
          className="mt-1 max-w-xs rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-1.5 text-sm outline-none focus:border-[var(--aurora-1)]"
        >
          <option value="gemini">Gemini (Google)</option>
          <option value="vertex">Vertex AI (Google Cloud)</option>
          <option value="openrouter">OpenRouter</option>
          <option value="omniroute">OmniRoute</option>
        </select>
      </div>
    </Razdelek>
  );
}
