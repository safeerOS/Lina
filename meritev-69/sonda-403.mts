// NALOGA-54: pogostost 403 pri Vertex express (10 kratkih klicev na model), telo napake v dnevnik (brez kljuca).
import { pripraviMapo, skrij } from "./skupno.mts";
import { kandidatiAsistentke } from "../src/lib/lina/keys.server.ts";
import { callProvider } from "../src/lib/lina/providers.ts";
const { dir } = await pripraviMapo("sonda-g", []);
const { kandidati } = await kandidatiAsistentke(dir);
for (let i = 0; i < 6; i++) for (const k of kandidati) {
  const r = await callProvider({ ...k, text: `Koliko je ${i}+${i}? Samo stevilka.`, system: "Si Lina.", maxTokens: 50, najvecZnakov: 200, vsebinaKlica: false, timeoutMs: 60_000, brezZamenjave: true } as never);
  console.log(i, k.model, r.ok ? "ok " + r.text.slice(0, 10) : skrij(String((r as { sporocilo?: string }).sporocilo)));
}
