// NALOGA-54 scenarij 4a: izpad ponudnika (vbrizgan 503 za prvi model nacrta) v asistentPogovor s tremi shranjenimi modeli.
import { pripraviMapo, zetoni, zapisi, skrij, preusmeritve } from "./skupno.mts";
import { asistentPogovor } from "../src/lib/lina/asistent-pogovor.server.ts";
import { dnevnikIzbire, nacrtMozganov } from "../src/lib/lina/izbira-mozganov.server.ts";
const [celica, besedilo] = process.argv.slice(2);
const { dir, token } = await pripraviMapo(celica!, ["gemini-3.5-flash-lite", "gemini-3-flash-preview", "gemini-3.1-pro-preview"]);
const n = await nacrtMozganov(dir, { besedilo: besedilo! });
console.log("NACRT", JSON.stringify(n && { stopnja: n.stopnja, razlog: n.razlog, red: n.red.map((k) => k.model) }), "VBRIZGAN 503 ZA", process.env.N54_503);
const t0 = Date.now();
const r = await asistentPogovor(besedilo!, token, dir);
const z = r.zgodovina[r.zgodovina.length - 1];
const v = { celica, ok: r.ok, ms: Date.now() - t0, sporocilo: r.sporocilo, mozgani: z?.mozgani ?? null, odgovor: skrij(z?.vloga === "lina" ? z.besedilo : "").slice(0, 600), dnevnik: dnevnikIzbire(), vbrizganih503: preusmeritve.vbrizganih503 ?? 0, zetoni: zetoni() };
zapisi("okrevanje.jsonl", v);
console.log("IZID", JSON.stringify(v));
process.exit(0);
