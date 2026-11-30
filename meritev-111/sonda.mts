// NALOGA-111 korak 0: en pravi klic Vertex skozi Linino callProvider; stevec mora videti natanko eno zahtevo na aiplatform.
import assert from "node:assert/strict";
import { MAPA, pripravi, skrij, zahteve, wilson, kvantil } from "./skupno.mts";
import { pogovorBrain } from "../src/lib/lina/keys.server.ts";
import { callProvider } from "../src/lib/lina/providers.ts";

// samopreverba pomoznih funkcij
const [a, b] = wilson(15, 30);
assert.ok(Math.abs(a - 0.3315) < 0.001 && Math.abs(b - 0.6685) < 0.001, `wilson ${a} ${b}`);
assert.equal(kvantil([1, 2, 3, 4], 0.5), 2.5);
assert.equal(kvantil([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 0.9), 91);

await pripravi();
const br = await pogovorBrain(MAPA);
assert.ok(br && br.provider === "vertex", "mozgani niso vertex");
const t0 = performance.now();
const r = await callProvider({ ...br, text: "Odgovori z eno besedo: koliko je dva plus dva?", maxTokens: 64, timeoutMs: 30_000 });
const ms = Math.round(performance.now() - t0);
console.log(skrij(JSON.stringify({ ok: r.ok, besedilo: r.ok ? r.text.slice(0, 80) : (r as { sporocilo?: string }).sporocilo, ms, zahteve })));
const ai = zahteve.filter((z) => z.gostitelj.includes("aiplatform"));
console.log(ai.length === 1 && r.ok ? "SONDA-OK" : "SONDA-NAPAKA");
