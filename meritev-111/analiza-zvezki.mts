// NALOGA-111 (1): povzetek teka zvezkov iz jsonl (argv[2]); po skupinah, z Wilsonovim 95-% intervalom.
// Delez povedi brez citata se steje iz SUROVEGA odgovora modela (pred preverjalnikom), ne iz »izpuscenih« (ta steje izpad iz vseh razlogov).
// Neobvezno argv[3] = "soda" | "liha": samo preizkusna ali razvojna polovica (id).
import { readFileSync } from "node:fs";
import { wilson } from "./statistika.mts";

type Zapis = { id: number; skupina: string; stopnja: string; niVVirih: boolean; pravilen: boolean; besedilo: string; surovo: string | null; napaka: unknown; vprasanje: string; ms: number };
/** Stopnja iz zapisa: »iskanje« = model ni bil klican (ni surovega odgovora); velja tudi po popravku, ko strog prag ni edino iskanje. */
const stopnja = (z: Zapis) =>
  z.napaka ? "napaka" : !z.niVVirih ? "odgovor" : z.surovo === null ? "iskanje" : z.surovo.trim().replace(/[\s.!]+$/, "").toUpperCase() === "[NI V VIRIH]" ? "model" : "preverba";
const vsi = readFileSync(process.argv[2]!, "utf8").split("\n").filter(Boolean).map((l) => { const z = JSON.parse(l) as Zapis; return { ...z, stopnja: stopnja(z) }; });
const pol = process.argv[3];
const zapisi = pol ? vsi.filter((z) => (pol === "soda" ? z.id % 2 === 0 : z.id % 2 === 1)) : vsi;
const pct = (k: number, n: number) => {
  const [a, b] = wilson(k, n);
  return `${k}/${n} = ${n ? ((100 * k) / n).toFixed(1) : "-"} % [${(100 * a).toFixed(1)}-${(100 * b).toFixed(1)}]`;
};
/** Povedi surovega odgovora (locilo + presledek ali nova vrstica); poved brez oznake [Vn] na koncu = brez citata. */
export function povediBrezCitata(surovo: string): { vse: number; brez: number } {
  const povedi = surovo.split(/(?<=[.!?])\s+|\n+/).map((p) => p.trim()).filter((p) => /[\p{L}\p{N}]/u.test(p.replace(/\[\s*V[\d\s,;-]+\]/gi, "")));
  const brez = povedi.filter((p) => !/\[\s*V\s*\d[\d\s,;V-]*\]\s*[.!?:;,)»"'*]*$/i.test(p)).length;
  return { vse: povedi.length, brez };
}

const izpis: string[] = [];
for (const g of ["A", "B", "C", "D", "E"]) {
  const s = zapisi.filter((z) => z.skupina === g);
  const ok = s.filter((z) => !z.napaka);
  const stopnje = Object.fromEntries(["iskanje", "model", "preverba", "odgovor", "napaka"].map((k) => [k, s.filter((z) => z.stopnja === k).length]));
  let vse = 0, brez = 0;
  for (const z of ok) if (z.surovo && z.stopnja !== "model") { const p = povediBrezCitata(z.surovo); vse += p.vse; brez += p.brez; }
  const ms = ok.map((z) => z.ms).sort((a, b) => a - b);
  izpis.push(`## ${g} (n=${s.length}, napake ponudnika=${s.length - ok.length})`);
  izpis.push(`- stopnje: ${JSON.stringify(stopnje)}`);
  if (g === "E") {
    izpis.push(`- pravilno »ni v virih«: ${pct(ok.filter((z) => z.niVVirih).length, ok.length)}`);
    izpis.push(`- LAZNO SPREJETO (odgovor, ceprav ni v virih): ${pct(ok.filter((z) => !z.niVVirih).length, ok.length)}`);
  } else {
    izpis.push(`- pravilnih odgovorov: ${pct(ok.filter((z) => z.pravilen).length, ok.length)}`);
    izpis.push(`- LAZNI »ni v virih«: ${pct(ok.filter((z) => z.niVVirih).length, ok.length)}`);
    izpis.push(`- odgovor, a kljuc se ne ujema (rocni pregled): ${ok.filter((z) => !z.niVVirih && !z.pravilen).map((z) => z.id).join(", ") || "-"}`);
  }
  izpis.push(`- povedi brez citata v surovem odgovoru: ${pct(brez, vse)}`);
  izpis.push(`- cas vprasanja (ms) mediana ${ms[Math.floor((ms.length - 1) / 2)] ?? "-"}, najvec ${ms.at(-1) ?? "-"}`);
}
console.log(izpis.join("\n"));
