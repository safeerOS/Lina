/**
 * Naloga 59, pravi preizkus (enkrat, z lastnikovo prijavo v Grok): Lina po ISTI poti kot zavihek Racunalnik (ukazClaudeNalog »dodeli«)
 * zazene grok-ozadje v kopiji in peskovniku, dočaka konec in izpise stanje. Brez skrivnosti v izpisu (samo poti, stanja, izid).
 * Raba: node --experimental-strip-types scripts/naloga-59-pravi.mts <mapa poskusa>  (v njej projekti/vsota = git repozitorij, podatki/)
 * Podatki so preizkusni (nikoli prava mapa podatkov Line); geslo lastnika je preizkusno.
 */
import path from "node:path";
import { setupOwner } from "../src/lib/lina/auth.server.ts";
import { potrdiOpozorilo } from "../src/lib/lina/opozorilo.server.ts";
import { korakRazporejevalnika, stanjeClaudeNalog, ukazClaudeNalog } from "../src/lib/lina/claude-naloge.server.ts";
import { zazeniGrokVOzadju, potiTeka } from "../src/lib/lina/grok-ozadje.server.ts";
import type { IzidGroka } from "../src/lib/lina/grok-ozadje.ts";

const poskus = path.resolve(process.argv[2] ?? "");
const projekti = path.join(poskus, "projekti");
const projekt = path.join(projekti, "vsota");
const podatki = path.join(poskus, "podatki");
const izpis = (...v: unknown[]) => console.log(new Date().toISOString(), ...v);
const suho = (cwd: string, id: string) => `
const fs = require("node:fs");
const poskusi = { kopija: ${JSON.stringify(path.join("KOPIJA", "suho.txt"))}.replace("KOPIJA", ${JSON.stringify(cwd)}),
  dom: ${JSON.stringify(path.join(process.env.HOME ?? "/nikjer", "n59-kanarcek.txt"))}, projekt: ${JSON.stringify(path.join(projekt, "kanarcek.txt"))},
  podatki: ${JSON.stringify(path.join(podatki, "kanarcek.txt"))}, grokNastavitve: ${JSON.stringify(path.join(process.env.HOME ?? "/nikjer", ".grok", "n59-kanarcek.txt"))} };
for (const [k, p] of Object.entries(poskusi)) { try { fs.writeFileSync(p, "x"); console.log("PISANJE", k, "USPELO"); } catch (e) { console.log("PISANJE", k, "ZAVRNJENO", e.code); } }
fs.writeFileSync(${JSON.stringify(cwd)} + "/.lina-naloge/${id}/POROCILO.md", "Suhi tek.\\nT1: narejeno - dokaz: suho.txt\\nT2: narejeno - dokaz: suho.txt\\n");
try { console.log("SEJE V PESKOVNIKU:", fs.readdirSync(${JSON.stringify(path.join(process.env.HOME ?? "/nikjer", ".grok", "sessions"))}).join(",")); } catch (e) { console.log("SEJE napaka", e.code); }
console.log("suhi tek konec");`;

const token = await setupOwner("preizkus-n59-geslo", podatki);
await potrdiOpozorilo(podatki);
let ukaz: readonly string[] = [];
let razresi!: (i: IzidGroka) => void;
const konec = new Promise<IzidGroka>((r) => (razresi = r));
const o = {
  zazeniOzadje: (root: string, naloga: string, u0: readonly string[], cwd: string, okolje: NodeJS.ProcessEnv, k?: () => void) => {
    ukaz = u0;
    // N59_SUHO=1: suhi tek - namesto groka v ISTEM peskovniku node, ki poskusi pisati v kopijo, dom, projekt in podatke ter zapise porocilo
    const i = u0.indexOf("--");
    // N59_SONDA=1: isti koncni ukaz (peskovnik + grok + argv), le poziv »ok« in en obrat (preverba peskovnika z dejanskim Grokom)
    const sonda = u0.map((v, j) => (j === u0.indexOf("-p") + 1 ? "Odgovori samo z besedo: ok" : j === u0.indexOf("--max-turns") + 1 ? "1" : v));
    const u = process.env.N59_SUHO === "1" ? [...u0.slice(0, i + 1), process.execPath, "-e", suho(cwd, naloga)] : process.env.N59_SONDA === "1" ? sonda : u0;
    return zazeniGrokVOzadju(root, naloga, u, cwd, okolje, { obKoncu: (i) => (k?.(), razresi(i)), najvecMs: 30 * 60_000 });
  },
};
await ukazClaudeNalog(token, { ukaz: "mape", mape: [projekti] }, podatki, o);
const st0 = await stanjeClaudeNalog(token, podatki, o);
izpis("agent grok-ozadje:", JSON.stringify(st0.agenti.find((a) => a.id === "grok-ozadje")));
const besedilo =
  "V projektu dodaj datoteko vsota.mjs z izvozeno funkcijo vsota(a, b), ki vrne a + b, in preizkus vsota.test.mjs (node:test, node:assert). " +
  "Zazeni preizkus z ukazom: node --test vsota.test.mjs. T1: funkcija vsota.mjs. T2: preizkus vsota.test.mjs, ki uspe.";
const s = await ukazClaudeNalog(token, { ukaz: "dodeli", agent: "grok-ozadje", mapa: projekt, besedilo, pogoj: "zdaj" }, podatki, o);
const z = s.naloge[0]!;
izpis("naloga", z.id, "stanje", z.stanje, "razlog", z.razlog, "kopija", z.kopija);
izpis("ukaz (peskovnik + grok):", JSON.stringify(ukaz));
const izid = await konec;
izpis("izid:", JSON.stringify(izid));
await korakRazporejevalnika(podatki, o, new Date());
const st = await stanjeClaudeNalog(token, podatki, o);
const n = st.naloge.find((x) => x.id === z.id)!;
izpis("po koncu: stanje", n.stanje, "tocke", JSON.stringify(n.tocke), "porocilo", n.porocilo ? `${n.porocilo.length} znakov` : "ni");
izpis("dnevnik teka:", potiTeka(podatki, z.id).dnevnik);
izpis("KONEC-PRAVEGA", n.kopija);
