import { useEffect, useState } from "react";
import { Razdelek } from "@/components/ui-lina.tsx";
import { t } from "@/lib/lina/besedila.ts";
import { t2 } from "./lina2/besedila.ts";
import {
  nastaviMozganeProgramiranjaFn,
  nastaviNacrtDiagramFn,
  nastaviKernelFn,
  nastaviOrkestratorFn,
  nastaviPraviloProgramiranjaFn,
  nastaviVarovalaAgentovFn,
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
  // naloga 97d/6: na Windows Lina-Kernel ni preverjen
  const [kernelNepreverjeno, setKernelNepreverjeno] = useState(false);
  const [mozgani, setMozgani] = useState<string>("gemini");
  // naloga 53: pravila programiranja (lastnikova ideja: privzeto vklopljeno)
  const [najprejPreizkus, setNajprejPreizkus] = useState(true);
  const [primer, setPrimer] = useState(true);
  // F5: preprost korak na zaslonu gre hitremu modelu (privzeto vklopljeno)
  const [hitriKoraki, setHitriKoraki] = useState(true);
  // naloga 41: najvec sporocil med agenti brez lastnika (privzeto 4; spremeni samo lastnik tukaj)
  const [obrati, setObrati] = useState(4);
  const [nalozeno, setNalozeno] = useState(false);
  useEffect(() => {
    let zivo = true;
    stanjeAgentPomociFn()
      .then((s) => {
        if (!zivo) return;
        setVklop(s.nacrtDiagram);
        setOrk(s.orkestrator);
        setKernel(s.kernel);
        setKernelNepreverjeno(s.kernelNepreverjeno);
        setObrati(s.najvecObratov);
        setNajprejPreizkus(s.najprejPreizkus);
        setPrimer(s.primerVhodIzhod);
        setHitriKoraki(s.hitriKoraki);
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
      <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm" htmlFor="ork-najprej-preizkus">
        <input
          id="ork-najprej-preizkus"
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={najprejPreizkus}
          disabled={!nalozeno || !ork}
          onChange={(e) => {
            const v = e.target.checked;
            setNajprejPreizkus(v);
            void nastaviPraviloProgramiranjaFn({ data: { pravilo: "najprejPreizkus", vklop: v } }).then((r) => setNajprejPreizkus(r.vklopljen)).catch(() => setNajprejPreizkus(!v));
          }}
        />
        <span><strong>{t("orkNajprejPreizkusNaslov")}.</strong> {t("orkNajprejPreizkus")}</span>
      </label>
      <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm" htmlFor="ork-primer-vhod-izhod">
        <input
          id="ork-primer-vhod-izhod"
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={primer}
          disabled={!nalozeno || !ork}
          onChange={(e) => {
            const v = e.target.checked;
            setPrimer(v);
            void nastaviPraviloProgramiranjaFn({ data: { pravilo: "primerVhodIzhod", vklop: v } }).then((r) => setPrimer(r.vklopljen)).catch(() => setPrimer(!v));
          }}
        />
        <span><strong>{t("orkPrimerNaslov")}.</strong> {t("orkPrimer")}</span>
      </label>
      <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-2 text-sm" htmlFor="ork-hitri-koraki">
        <input
          id="ork-hitri-koraki"
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={hitriKoraki}
          disabled={!nalozeno || !ork}
          onChange={(e) => {
            const v = e.target.checked;
            setHitriKoraki(v);
            void nastaviPraviloProgramiranjaFn({ data: { pravilo: "hitriKoraki", vklop: v } }).then((r) => setHitriKoraki(r.vklopljen)).catch(() => setHitriKoraki(!v));
          }}
        />
        <span><strong>{t2("hkNaslov")}.</strong> {t2("hkOpis")}</span>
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
      {kernelNepreverjeno ? <p className="ml-6 mt-1 text-xs text-[var(--color-moss)]">{t("kernelWindowsNepreverjeno")}</p> : null}
      <div className="mt-4 flex flex-col gap-1 text-sm">
        <label htmlFor="agenti-obrati-izbira" className="font-medium text-[var(--color-ink)]">
          {t("obratiNaslov")}
        </label>
        <p className="text-xs text-[var(--color-moss)]">{t("obratiOpis")}</p>
        <select
          id="agenti-obrati-izbira"
          value={obrati}
          disabled={!nalozeno}
          onChange={(e) => {
            const prej = obrati;
            const n = Number(e.target.value);
            setObrati(n);
            void nastaviVarovalaAgentovFn({ data: { najvecObratov: n } }).then((r) => setObrati(r.najvecObratov)).catch(() => setObrati(prej));
          }}
          className="mt-1 max-w-xs rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-1.5 text-sm outline-none focus:border-[var(--color-ink)]"
        >
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </div>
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
            const prej = mozgani;
            setMozgani(m);
            void nastaviMozganeProgramiranjaFn({ data: { mozgani: m } }).catch(() => setMozgani(prej));
          }}
          className="mt-1 max-w-xs rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-1.5 text-sm outline-none focus:border-[var(--color-ink)]"
        >
          <option value="gemini">Gemini (Google)</option>
          <option value="vertex">Vertex AI (Google Cloud)</option>
          <option value="openrouter">OpenRouter</option>
          <option value="omniroute">OmniRoute</option>
          <option value="nvidia">NVIDIA</option>
          <option value="openai">OpenAI</option>
          <option value="grok">Grok (xAI)</option>
          <option value="custom">{t("orkMozganiLasten")}</option>
        </select>
      </div>
    </Razdelek>
  );
}
