// NALOGA-54: analiza vsakodnevnih nalog (PROTOKOL.md, Statistika). Vhod: izidi/dan*.jsonl + izidi/sodnik-dan*.jsonl. Izpis: markdown.
// Zagon: node --experimental-strip-types meritev-54/analiza.mts [oznaka]
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
const D = path.join(path.dirname(new URL(import.meta.url).pathname), "izidi");
const oz = process.argv[2] ? `-${process.argv[2]}` : "";
const beri = (f: string) => (existsSync(path.join(D, f)) ? readFileSync(path.join(D, f), "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)) : []);
type V = { celica: string; roka: string; jezik: string; id: string; vrsta: string; uspeh: boolean | null; ok: boolean; ms: number; vhod: number; izhod: number; izmisljeno?: boolean; odgovoril: string };
const vrstice: V[] = beri(`dan${oz}.jsonl`);
const sod = new Map(beri(`sodnik-dan-skupine${oz}.jsonl`).map((s) => [s.celica, s]));
// zadnji zapis celice velja (ponovitev po napaki orodja meritve)
const celice = new Map<string, V & { s: number; jezikPravi: boolean | null; kakovost: number | null; izmislila: boolean | null }>();
for (const v of vrstice) {
  const s = sod.get(v.celica) ?? {};
  const uspeh = v.uspeh === null ? (s.uspeh_rubrika === true ? 1 : 0) : v.uspeh ? 1 : 0;
  celice.set(v.celica, { ...v, s: uspeh, jezikPravi: typeof s.jezik_pravi === "boolean" ? s.jezik_pravi : null, kakovost: typeof s.kakovost_slovenscine === "number" ? s.kakovost_slovenscine : null, izmislila: typeof s.izmislila === "boolean" ? s.izmislila : null });
}
const vse = [...celice.values()];
const ids = [...new Set(vse.map((v) => v.id))].sort();
const naloga = (roka: string, jezik: string) => new Map(vse.filter((v) => v.roka === roka && v.jezik === jezik).map((v) => [v.id, v]));
const med = (a: number[]) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor((b.length - 1) / 2)]! : 0; };

// parni bootstrap (seme 54) in tocen McNemar
function rng(seme: number) { let s = seme >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
function par(x: Map<string, { s: number }>, y: Map<string, { s: number }>) {
  const skupni = ids.filter((i) => x.has(i) && y.has(i));
  const d = skupni.map((i) => x.get(i)!.s - y.get(i)!.s);
  const r = rng(54);
  const bs: number[] = [];
  for (let k = 0; k < 10000; k++) { let v = 0; for (let j = 0; j < d.length; j++) v += d[Math.floor(r() * d.length)]!; bs.push(v / d.length); }
  bs.sort((a, b) => a - b);
  const b = d.filter((v) => v === 1).length, c = d.filter((v) => v === -1).length, n = b + c;
  let p = 0;
  for (let k = 0; k <= n; k++) { const pk = binom(n, k) / 2 ** n; if (k <= Math.min(b, c) || k >= Math.max(b, c)) p += pk; }
  return { n: d.length, razlika: (d.reduce((s, v) => s + v, 0) / (d.length || 1)) * 100, ci: [bs[249]! * 100, bs[9749]! * 100], b, c, p: n ? Math.min(1, p) : 1 };
}
function binom(n: number, k: number) { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; }

const out: string[] = [];
out.push(`| roka | jezik | uspeh | izmišljeno (koda) | izmislila (sodnik) | jezik pravi | kakovost SL (povpr.) | mediana ms | mediana vhod/izhod | odgovoril |`);
out.push(`|---|---|---|---|---|---|---|---|---|---|`);
for (const roka of ["A", "B", "C"]) for (const jezik of ["sl", "en"]) {
  const c = [...naloga(roka, jezik).values()];
  if (!c.length) continue;
  const k = c.filter((v) => v.kakovost !== null).map((v) => v.kakovost!);
  out.push(`| ${roka} | ${jezik} | ${c.reduce((s, v) => s + v.s, 0)}/${c.length} | ${c.filter((v) => v.izmisljeno).length} | ${c.filter((v) => v.izmislila).length} | ${c.filter((v) => v.jezikPravi).length}/${c.filter((v) => v.jezikPravi !== null).length} | ${k.length ? (k.reduce((s, v) => s + v, 0) / k.length).toFixed(2) : "-"} | ${med(c.map((v) => v.ms))} | ${med(c.map((v) => v.vhod))}/${med(c.map((v) => v.izhod))} | ${[...new Set(c.map((v) => v.odgovoril))].join(", ")} |`);
}
out.push("");
out.push(`| primerjava (parno po nalogah) | n | razlika o.t. | 95 % IZ (bootstrap) | samo prvi / samo drugi | McNemar p |`);
out.push(`|---|---|---|---|---|---|`);
const P: Array<[string, string, string, string, string]> = [
  ["C-sl minus B-sl (močan proti šibkemu z znanjem)", "C", "sl", "B", "sl"], ["C-en minus B-en", "C", "en", "B", "en"],
  ["B-sl minus A-sl (znanje Line pri šibkem)", "B", "sl", "A", "sl"], ["B-en minus A-en", "B", "en", "A", "en"],
  ["B-sl minus B-en (jezik, šibek z Lino)", "B", "sl", "B", "en"], ["C-sl minus C-en (jezik, močan z Lino)", "C", "sl", "C", "en"], ["A-sl minus A-en", "A", "sl", "A", "en"],
];
for (const [ime, r1, j1, r2, j2] of P) {
  const x = naloga(r1, j1), y = naloga(r2, j2);
  if (!x.size || !y.size) continue;
  const p = par(x, y);
  out.push(`| ${ime} | ${p.n} | ${p.razlika.toFixed(1)} | [${p.ci[0]!.toFixed(1)}, ${p.ci[1]!.toFixed(1)}] | ${p.b} / ${p.c} | ${p.p.toFixed(3)} |`);
}
out.push("");
out.push(`| naloga | ${["A", "B", "C"].flatMap((r) => ["sl", "en"].map((j) => `${r}-${j}`)).join(" | ")} |`);
out.push(`|---|${"---|".repeat(6)}`);
for (const i of ids) out.push(`| ${i} | ${["A", "B", "C"].flatMap((r) => ["sl", "en"].map((j) => { const v = naloga(r, j).get(i); return v ? (v.s ? "1" : "0") + (v.izmisljeno || v.izmislila ? "*" : "") : "-"; })).join(" | ")} |`);
console.log(out.join("\n"));
