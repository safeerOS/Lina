import { useEffect, useRef, useState } from "react";
import { NAMIG, OZNAKA_POLJA } from "@/components/ui-lina.tsx";
import { izberiSvetovalceFn, preizkusiSvetovalcaFn, svetovalecFn } from "@/lib/lina/functions.ts";
import { t2 } from "./besedila.ts";

const IMENA = { claude: "Claude", agy: "Antigravity (agy)", grok: "Grok", chatgpt: "ChatGPT (Codex)" } as const;
type Agent = keyof typeof IMENA;
// ključ = ime vloge na strežniku (VLOGE_SVETOVALCEV), vrednost = oznaka v jeziku vmesnika
const VLOGE = { "načrtovalec": "vlogaNacrtovalec", "kritik": "vlogaKritik", "preizkuševalec": "vlogaPreizkusevalec", "poenostavljalec": "vlogaPoenostavljalec" } as const;

/** Svetovalci: lastnik samo označi že prijavljene programe; ob označitvi se povezava takoj preizkusi. */
export function SvetovalecIzbira() {
  const [stanje, setStanje] = useState<Awaited<ReturnType<typeof svetovalecFn>> | null>(null);
  const [preizkus, setPreizkus] = useState<Partial<Record<Agent, "teče" | "ok" | "ne">>>({});
  // šteje spremembe po programu: izid preizkusa, ki pride po odznačitvi, ne velja več
  const krog = useRef<Partial<Record<Agent, number>>>({});
  // odgovor starejše zahteve ne povozi novejšega stanja
  const zahteva = useRef(0);
  // napaka shranjevanja ni vec pozrta (Grok D I4); stanje ostane strezniski odgovor, zato ga ni treba vracati
  const [napaka, setNapaka] = useState(false);
  const shrani = async (data: { agenti?: Agent[]; vloge?: Record<string, string> }) => {
    const moja = ++zahteva.current;
    setNapaka(false);
    try {
      const n = await izberiSvetovalceFn({ data });
      if (moja === zahteva.current) setStanje(n);
    } catch (e) {
      if (moja === zahteva.current) setNapaka(true);
      throw e;
    }
  };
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
    const moj = (krog.current[agent] = (krog.current[agent] ?? 0) + 1);
    await shrani({ agenti });
    if (moj !== krog.current[agent]) return;
    if (!oznacen) return setPreizkus((p) => ({ ...p, [agent]: undefined }));
    setPreizkus((p) => ({ ...p, [agent]: "teče" }));
    const r = await preizkusiSvetovalcaFn({ data: { agent } }).catch(() => ({ ok: false }));
    if (moj === krog.current[agent]) setPreizkus((p) => ({ ...p, [agent]: r.ok ? "ok" : "ne" }));
  }

  return (
    <fieldset className="mt-4">
      <legend className={OZNAKA_POLJA}>{t2("svetovalecNaslov")}</legend>
      {stanje.naVoljo.map((a) => (
        <div key={a} className="flex min-h-11 items-center gap-3 text-sm">
          <label className="flex items-center gap-3">
            <input type="checkbox" className="h-5 w-5" checked={stanje.izbrani.includes(a)} onChange={(e) => void spremeni(a, e.target.checked).catch(() => undefined)} />
            {IMENA[a]}
          </label>
          {/* vloga v posvetu (zamisel Girru): samo, ko je izbranih več svetovalcev */}
          {stanje.izbrani.length > 1 && stanje.izbrani.includes(a) ? (
            <select
              aria-label={`${IMENA[a]}: ${t2("svetovalecVloga")}`}
              className="min-h-11 rounded border px-2 text-sm"
              value={stanje.vloge[a] ?? ""}
              onChange={(e) => void shrani({ vloge: { [a]: e.target.value } }).catch(() => undefined)}
            >
              <option value="">{t2("svetovalecVlogaSamodejno")}</option>
              {Object.entries(VLOGE).map(([v, k]) => (
                <option key={v} value={v}>{t2(k)}</option>
              ))}
            </select>
          ) : null}
          <span role="status" className="text-xs text-[var(--color-moss)]">
            {!stanje.izbrani.includes(a) ? "" : preizkus[a] === "teče" ? t2("svetovalecPreverjam") : preizkus[a] === "ok" ? t2("svetovalecPovezan") : preizkus[a] === "ne" ? t2("svetovalecNiOdgovora") : ""}
          </span>
        </div>
      ))}
      {napaka ? <p role="alert" className="text-xs text-[var(--color-brass)]">{t2("svetovalecNapaka")}</p> : null}
      <p className={NAMIG}>{t2("svetovalecOpis")}</p>
      {stanje.izbrani.includes("claude") && (
        <>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={stanje.tajnica} onChange={(e) => void izberiSvetovalceFn({ data: { agenti: stanje.izbrani, tajnica: e.target.checked } }).then(setStanje).catch(() => undefined)} />
            {t2("svetovalecTajnica")}
          </label>
          <p className={NAMIG}>{t2("svetovalecTajnicaOpis")}{stanje.glas ? "" : ` ${t2("svetovalecBrezGlasu")}`}</p>
        </>
      )}
    </fieldset>
  );
}
