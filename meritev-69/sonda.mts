// NALOGA-54 korak 0: sonda - katere modele Gemini Lina sprejme, ocena moci, kandidati, nacrt po stopnjah, en kratek klic na model.
import { pripraviMapo, zetoni, zapisi, skrij, SIBEK, MOCAN } from "./skupno.mts";
import { kandidatiAsistentke } from "../src/lib/lina/keys.server.ts";
import { nacrtMozganov } from "../src/lib/lina/izbira-mozganov.server.ts";
import { oceniModel } from "../src/lib/lina/izbira-mozganov.ts";
import { callProvider } from "../src/lib/lina/providers.ts";

const modeli = (process.env.N54_MODELI ?? `${SIBEK},gemini-3-flash-preview,${MOCAN}`).split(",");
const { dir } = await pripraviMapo(process.env.N54_MAPA ?? "sonda-vx", modeli);
const { kandidati, rocni } = await kandidatiAsistentke(dir);
console.log("rocni", rocni, "kandidati", kandidati.map((k) => `${k.provider}|${k.model}`).join(" "));
for (const m of modeli) console.log("ocena", m, JSON.stringify(oceniModel("gemini", m)));
for (const [besedilo, vrsta] of [["Kdaj je sestanek?", "pogovor"], ["Napiši e-pošto dobavitelju o zamudi.", "pogovor"], ["", "orodja"]] as const) {
  const n = await nacrtMozganov(dir, { besedilo, vrsta } as never).catch((e) => String(e));
  console.log("nacrt", vrsta, JSON.stringify(n && typeof n === "object" ? { stopnja: n.stopnja, razlog: n.razlog, red: n.red.map((k) => k.model) } : n));
}
for (const k of kandidati) {
  const t0 = Date.now();
  const r = await callProvider({ ...k, text: "Odgovori samo z besedo: pripravljena", system: "Si Lina.", maxTokens: 50, najvecZnakov: 200, vsebinaKlica: false, timeoutMs: 60_000, brezZamenjave: true } as never);
  const z = zetoni(k.model);
  const v = { model: k.model, ok: r.ok, ms: Date.now() - t0, odgovor: r.ok ? r.text.slice(0, 80) : (r as { sporocilo?: string }).sporocilo?.slice(0, 200), ...z };
  console.log("klic", skrij(JSON.stringify(v)));
  zapisi("sonda.jsonl", v);
}
