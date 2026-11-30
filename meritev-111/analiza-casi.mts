// NALOGA-111 (2): mediana in p90 casov po rokih iz jsonl (argv[2]); polje argv[3] (privzeto ms), ponovitev 0 (ogrevanje) izpuscena.
import { readFileSync } from "node:fs";
import { kvantil } from "./statistika.mts";

const polje = process.argv[3] ?? "ms";
const z = readFileSync(process.argv[2]!, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
const roki = [...new Set(z.map((x) => String(x.rok)))];
for (const rok of roki) {
  const s = z.filter((x) => x.rok === rok && Number(x.ponovitev) > 0);
  const ok = s.filter((x) => x.ok !== false);
  const v = ok.map((x) => Number(x[polje])).filter(Number.isFinite);
  console.log(`${rok}: n=${s.length} ok=${ok.length} ${polje} mediana=${Math.round(kvantil(v, 0.5))} p90=${Math.round(kvantil(v, 0.9))} min=${Math.min(...v)} max=${Math.max(...v)}`);
}
