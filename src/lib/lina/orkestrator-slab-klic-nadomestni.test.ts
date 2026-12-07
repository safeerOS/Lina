/**
 * Slab klic orodja in nadomestni model skozi PRAVI privzeti klic modela orkestratorja (brez omrezja: nadomestni fetch, izmisljena
 * kljuca). Neveljaven klic prvega modela je zgresen poskus: odgovori naslednji enako mocan ali mocnejsi. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { dnevnikIzbire, NASTAVITVE_IZBIRE, pocistiDnevnikIzbire } from "./izbira-mozganov.server.ts";
import { saveBrain } from "./keys.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator } from "./orkestrator.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";

const praviFetch = globalThis.fetch;
const SONNET = "openrouter|anthropic/claude-sonnet-4"; // moc 3, lastnikova izbira za stopnjo -> prvi
const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;
let klici: string[] = [];
let geminiKlicev = 0;
/** Koliko prvih odgovorov OpenRouter je slabih (privzeto vsi). */
let slabihNajvec = Infinity;
let staroOkolje: string | undefined;
let mape: string[] = [];

const slabKlic = { choices: [{ message: { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "beri", arguments: '{"pot": ' } }] }, finish_reason: "tool_calls" }] };
const dobroOpenRouter = (n: number) => n === 1
  ? { choices: [{ message: { content: null, tool_calls: [{ id: "c2", type: "function", function: { name: "beri", arguments: '{"pot":"a"}' } }] }, finish_reason: "tool_calls" }] }
  : { choices: [{ message: { content: "Koncano: a prebran." }, finish_reason: "stop" }] };

beforeEach(() => {
  staroOkolje = process.env.LINA_DATA;
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  pocistiDnevnikIzbire();
  klici = [];
  geminiKlicev = 0;
  slabihNajvec = Infinity;
  let dobrih = 0;
  let slabih = 0;
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = new URL(String(url instanceof Request ? url.url : url));
    klici.push(u.hostname);
    if (u.hostname === "openrouter.ai") return Response.json(slabih++ < slabihNajvec ? slabKlic : dobroOpenRouter(++dobrih));
    if (u.hostname === "generativelanguage.googleapis.com") {
      geminiKlicev += 1;
      return Response.json(geminiKlicev === 1
        ? { candidates: [{ content: { parts: [{ functionCall: { name: "beri", args: { pot: "a" } } }] }, finishReason: "STOP" }] }
        : { candidates: [{ content: { parts: [{ text: "Koncano: a prebran." }] }, finishReason: "STOP" }] });
    }
    throw new Error(`nepricakovan naslov ${u.hostname}`);
  }) as typeof fetch;
});
afterEach(async () => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
  for (const m of mape) await rm(m, { recursive: true, force: true });
  mape = [];
});

async function pripravi(zGemini: boolean, samodejno = true): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-slab-nadomestni-"));
  mape.push(dir);
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  if (zGemini) await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGeminiSlab1" }, token, dir);
  await saveBrain({ provider: "openrouter", model: "anthropic/claude-sonnet-4", key: "sk-or-v1-izmisljen-kljuc-slab1" }, token, dir);
  await writeFile(path.join(dir, NASTAVITVE_IZBIRE), JSON.stringify({ samodejno, prvi: { zahtevno: SONNET } }));
  klici = [];
  return dir;
}
const beriOrodje = (prebrano: string[]): OrodjeOrkestratorja => ({
  razred: "branje",
  definicija: { ime: "beri", opis: "beri", parametri: { type: "object", properties: { pot: { type: "string" } } } },
  izvedi: async (a) => (prebrano.push(String(a.pot)), { ok: true, rezultat: `vsebina ${a.pot}` }),
});

describe("orkestrator: slab klic orodja in nadomestni model", () => {
  it("prvi model vedno vrne pokvarjene argumente, drugi veljaven klic: naloga konca »koncano« z drugim modelom", async () => {
    const dir = await pripravi(true);
    const prebrano: string[] = [];
    const o = ustvariOrkestrator(dir, { ...brez, orodja: [beriOrodje(prebrano)] });
    const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
    assert.equal(s.faza, "koncano", `razlog: ${s.razlog}; odgovor: ${s.odgovor}; klici: ${klici.join(",")}`);
    assert.deepEqual(prebrano, ["a"]);
    // en zgresen poskus prvega modela, nato vse pri drugem (pripet); opomnik za ponovitev ni bil potreben
    assert.deepEqual(klici, ["openrouter.ai", "generativelanguage.googleapis.com", "generativelanguage.googleapis.com"]);
    assert.equal(s.koraki, 2);
    assert.equal(JSON.stringify(s.sporocila).includes("deklariranimi parametri"), false);
    // slab klic v dnevniku izbire ni uspeh
    const or = dnevnikIzbire().poKljucu.find((v) => v.ponudnik === "openrouter");
    assert.equal(or?.napake, 1);
  });

  it("nadomestnega ni: vrne se »neveljaven-klic«, opomnik deluje in isti model nalogo konca", async () => {
    const dir = await pripravi(false);
    const prebrano: string[] = [];
    const o = ustvariOrkestrator(dir, { ...brez, orodja: [beriOrodje(prebrano)] });
    slabihNajvec = 1; // po prvem slabem klicu model »ozdravi«
    const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
    assert.equal(s.faza, "koncano", `razlog: ${s.razlog}; odgovor: ${s.odgovor}`);
    assert.deepEqual(prebrano, ["a"]);
    assert.equal(klici.every((k) => k === "openrouter.ai"), true);
    assert.match(JSON.stringify(s.sporocila), /deklariranimi parametri/);
  });

  it("brez samodejne izbire (veriga asistentke): slab klic prvega kandidata je zgresen poskus, odgovori naslednji", async () => {
    const dir = await pripravi(true, false);
    const prebrano: string[] = [];
    const o = ustvariOrkestrator(dir, { ...brez, orodja: [beriOrodje(prebrano)] });
    const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
    assert.equal(klici[0], "openrouter.ai", `pot verige asistentke mora zaceti pri OpenRouter; klici: ${klici.join(",")}`);
    assert.equal(s.faza, "koncano", `razlog: ${s.razlog}; klici: ${klici.join(",")}`);
    assert.deepEqual(klici, ["openrouter.ai", "generativelanguage.googleapis.com", "generativelanguage.googleapis.com"]);
    assert.deepEqual(prebrano, ["a"]);
  });
});
