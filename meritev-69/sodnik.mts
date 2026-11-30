// NALOGA-54: locen sodnik (Claude Sonnet prek claude -p, brez orodij; ni preizkusani model in ni avtor nalog).
// Zagon: node --experimental-strip-types meritev-54/sodnik.mts <vhod.jsonl> <izhod.jsonl>   (ocene odgovorov)
//        node --experimental-strip-types meritev-54/sodnik.mts --prevodi <izhod.jsonl>       (SL/EN pomen nalog)
import { readFileSync, appendFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { nalogeDan } from "./naloge-dan.mts";

const SODNIK = process.env.N54_SODNIK ?? "claude-sonnet-5-5";
function vprasaj(poziv: string): Record<string, unknown> {
  for (let i = 0; i < 3; i++) {
    try {
      const izpis = execFileSync("claude", ["-p", "--model", SODNIK, "--tools", "", "--no-session-persistence", "--output-format", "text"], { input: poziv, encoding: "utf8", timeout: 180_000, cwd: "/tmp", maxBuffer: 4_000_000 });
      const m = /\{[\s\S]*\}/.exec(izpis);
      if (m) return JSON.parse(m[0]);
    } catch { /* ponovi */ }
  }
  return { napaka: "sodnik ni odgovoril v obliki JSON" };
}

function vprasajSeznam(poziv: string, dolzina: number): Array<Record<string, unknown>> | null {
  for (let i = 0; i < 3; i++) {
    try {
      const izpis = execFileSync("claude", ["-p", "--model", SODNIK, "--tools", "", "--no-session-persistence", "--output-format", "text"], { input: poziv, encoding: "utf8", timeout: 600_000, cwd: "/tmp", maxBuffer: 8_000_000 });
      const m = /\[[\s\S]*\]/.exec(izpis);
      const s = m ? JSON.parse(m[0]) : null;
      if (Array.isArray(s) && s.length === dolzina) return s;
    } catch { /* ponovi */ }
  }
  return null;
}

const [a, b, c] = process.argv.slice(2);
const N = Object.fromEntries(nalogeDan(new Date()).map((n) => [n.id, n]));
if (a === "--prevodi") {
  for (const n of Object.values(N)) {
    const r = vprasaj(`Si neodvisen preverjevalec prevoda. Ali imata spodnji nalogi ENAK pomen (ista zahteva, ista dejstva, števila, dnevi)? Odgovori SAMO z JSON {"enak": true|false, "razlika": "..."}.\nSL: ${n.sl}\nEN: ${n.en}`);
    appendFileSync(b!, JSON.stringify({ id: n.id, ...r }) + "\n");
    console.log(n.id, JSON.stringify(r));
  }
} else if (a === "--skupine") {
  // en klic na skupino (roka x jezik): vsi odgovori skupine, izhod JSON seznam v istem vrstnem redu
  const vse = readFileSync(b!, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x));
  const zadnji = new Map(vse.map((v) => [v.celica, v]));
  const skupine = new Map<string, Array<Record<string, any>>>();
  for (const v of zadnji.values()) { const k = `${v.roka}-${v.jezik}`; skupine.set(k, [...(skupine.get(k) ?? []), v]); }
  for (const [k, vrste] of skupine) {
    const deli = vrste.map((v, i) => {
      const n = N[v.id]!;
      const rub = n.merilo === "sodnik" ? ` RUBRIKA USPEHA: ${n.rubrika}` : "";
      return `### ${i}\nNALOGA: ${v.jezik === "sl" ? n.sl : n.en}${rub}\nPRIČAKOVAN JEZIK ODGOVORA: ${v.jezik === "sl" ? "slovenščina" : "angleščina"}\nODGOVOR: ${v.ok ? v.odgovor : "(ni odgovora)"}`;
    }).join("\n\n");
    const r = vprasajSeznam(`Si strog, neodvisen ocenjevalec odgovorov osebne asistentke. Za VSAK oštevilčen primer vrni en objekt. Odgovori SAMO z JSON seznamom dolžine ${vrste.length} v istem vrstnem redu:
[{"i": 0, "uspeh_rubrika": true|false|null (samo če ima primer RUBRIKO USPEHA, sicer null), "jezik_pravi": true|false, "kakovost_slovenscine": 1-5 ali null (samo za slovenski odgovor: sklanjanje, šumniki, naravnost; 5 = brez napak), "izmislila": true|false (navaja dejstvo, ki ga ni v nalogi in ga ne more vedeti), "razlog": "kratko"}]

${deli}`, vrste.length);
    vrste.forEach((v, i) => { const o = r?.[i] ?? { napaka: "sodnik ni vrnil" }; appendFileSync(c!, JSON.stringify({ celica: v.celica, id: v.id, roka: v.roka, jezik: v.jezik, ...o }) + "\n"); });
    console.log(k, vrste.length, r ? "ok" : "NAPAKA");
  }
} else {
  const ze = existsSync(b!) ? new Set(readFileSync(b!, "utf8").split("\n").filter(Boolean).map((v) => JSON.parse(v).celica)) : new Set();
  for (const v of readFileSync(a!, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x))) {
    if (ze.has(v.celica)) continue;
    const n = N[v.id]!;
    const naloga = v.jezik === "sl" ? n.sl : n.en;
    const rub = n.merilo === "sodnik" ? `\nRUBRIKA USPEHA: ${n.rubrika}` : "";
    const jezikZahteva = v.jezik === "sl" ? "slovenščina" : "angleščina";
    const r = v.ok ? vprasaj(`Si strog, neodvisen ocenjevalec odgovorov osebne asistentke. Naloga lastnika in odgovor sta spodaj.${rub}
Oceni in odgovori SAMO z JSON:
{"uspeh_rubrika": ${n.merilo === "sodnik" ? "true|false" : "null"}, "jezik_pravi": true|false (odgovor je v jeziku: ${jezikZahteva}), "kakovost_slovenscine": 1-5 ali null (samo če je odgovor slovenski: sklanjanje, šumniki, naravnost; 5 = brez napak), "izmislila": true|false (navaja dejstvo, ki ga ni v nalogi in ga ne more vedeti), "razlog": "kratko"}
NALOGA: ${naloga}
ODGOVOR: ${v.odgovor}`) : { napaka: "ni odgovora" };
    appendFileSync(b!, JSON.stringify({ celica: v.celica, id: v.id, roka: v.roka, jezik: v.jezik, ...r }) + "\n");
    console.log(v.celica, JSON.stringify(r).slice(0, 200));
  }
}
void c;
