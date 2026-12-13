/** Centralna omejitev hkratnih zahtevkov na lasten strežnik (Basalt) in dinamična meja 1/2/3. */
import assert from "node:assert/strict";
import http from "node:http";
import { afterEach, describe, it } from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { potrdiMojoNapravo } from "./moje-naprave.server.ts";
import { callProvider, callProviderZOrodji } from "./providers.ts";
import {
  izberiMejo, nastaviMejoZaPreizkus, pozabiMeritveZaPreizkus, pridobiMesto, stanjeOmejitve,
  type Meritev, type Viri,
} from "./omejitev-lokalnih.server.ts";

const m = (k: number, n: number, hitrost: number): Meritev[] => Array.from({ length: n }, () => ({ socasnost: k, ms: 1000, znakov: hitrost * 1000 }));
const VIRI: Viri = { vramProstoMb: 8000, ramProstoMb: 16000 };

function streznik(trajanjeMs: number) {
  const st = { aktivnih: 0, najvec: 0, skupaj: 0 };
  const s = http.createServer((q, r) => {
    q.resume();
    st.aktivnih++; st.skupaj++; st.najvec = Math.max(st.najvec, st.aktivnih);
    setTimeout(() => {
      st.aktivnih--;
      r.setHeader("content-type", "application/json");
      r.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
    }, trajanjeMs);
  });
  return new Promise<{ st: typeof st; naslov: string; zapri: () => Promise<void> }>((res) =>
    s.listen(0, "127.0.0.1", () => res({ st, naslov: `http://127.0.0.1:${(s.address() as { port: number }).port}/v1`, zapri: () => new Promise((z) => s.close(() => z())) })));
}
const klic = (naslov: string) => callProvider({ provider: "custom", naslov, model: "x", key: "", text: "pozdravljen" } as never);
const klicZOrodji = (naslov: string) => callProviderZOrodji({ provider: "custom", naslov, model: "x", key: "" } as never, [{ vloga: "uporabnik", besedilo: "pozdravljen" }], []);

/** Strežnik se potrdi kot »moja naprava« v zacasni podatkovni mapi (sicer klic lastnega strežnika zavrne vrata naprav). */
async function zMojimStreznikom<T>(trajanjeMs: number, delo: (s: Awaited<ReturnType<typeof streznik>>) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-omejitev-"));
  const staro = process.env.LINA_DATA;
  process.env.LINA_DATA = dir;
  const s = await streznik(trajanjeMs);
  try {
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniLastniStreznik({ naslov: s.naslov, model: "x" }, token, dir);
    await potrdiMojoNapravo(s.naslov, token, dir);
    return await delo(s);
  } finally {
    await s.zapri();
    if (staro === undefined) delete process.env.LINA_DATA; else process.env.LINA_DATA = staro;
  }
}

describe("izberiMejo (dinamicna vzporednost)", () => {
  it("brez meritev ali virov je meja 1", () => {
    assert.equal(izberiMejo({ najvec: 3, meritve: [], viri: VIRI }), 1);
    assert.equal(izberiMejo({ najvec: 3, meritve: [...m(1, 6, 10), ...m(2, 6, 9)], viri: { vramProstoMb: null, ramProstoMb: null } }), 1);
  });
  it("2 samo ob izmerjeni koristi (>= 1,3x) in dovolj VRAM", () => {
    assert.equal(izberiMejo({ najvec: 3, meritve: [...m(1, 6, 10), ...m(2, 6, 7)], viri: VIRI }), 2, "2x7=14 proti 10 je 1,4x");
    assert.equal(izberiMejo({ najvec: 3, meritve: [...m(1, 6, 10), ...m(2, 6, 6)], viri: VIRI }), 1, "12 proti 10 je samo 1,2x");
    assert.equal(izberiMejo({ najvec: 3, meritve: [...m(1, 6, 10), ...m(2, 6, 7)], viri: { vramProstoMb: 1000, ramProstoMb: 16000 } }), 1, "premalo VRAM");
  });
  it("3 samo ob koristi tretjega zahtevka in zadostnih virih; lastnikov strop velja", () => {
    const vse = [...m(1, 6, 10), ...m(2, 6, 7), ...m(3, 6, 6)];
    assert.equal(izberiMejo({ najvec: 3, meritve: vse, viri: VIRI }), 3);
    assert.equal(izberiMejo({ najvec: 2, meritve: vse, viri: VIRI }), 2, "strop 2");
    assert.equal(izberiMejo({ najvec: 3, meritve: vse, viri: { vramProstoMb: 3000, ramProstoMb: 16000 } }), 2, "VRAM za 3 ne zadostuje");
    assert.equal(izberiMejo({ najvec: 1, meritve: vse, viri: VIRI }), 1, "strop 1");
  });
});

describe("centralna omejitev klicev lastnega strežnika", () => {
  afterEach(() => { nastaviMejoZaPreizkus(null); pozabiMeritveZaPreizkus(); });

  it("privzeto 1: stirje hkratni klici (pogovor in orodja skupaj) pridejo na streznik po enega", async () => {
    pozabiMeritveZaPreizkus();
    await zMojimStreznikom(80, async (s) => {
      const r = await Promise.all([klic(s.naslov), klicZOrodji(s.naslov), klic(s.naslov), klicZOrodji(s.naslov)]);
      assert.ok(r.every((x) => x.ok), JSON.stringify(r));
      assert.equal(s.st.skupaj, 4);
      assert.equal(s.st.najvec, 1, "streznik je videl vec hkratnih zahtevkov");
    });
  });

  it("meja 2: najvec dva hkrati", async () => {
    nastaviMejoZaPreizkus(() => 2);
    await zMojimStreznikom(80, async (s) => {
      const r = await Promise.all([1, 2, 3, 4, 5].map(() => klic(s.naslov)));
      assert.ok(r.every((x) => x.ok), JSON.stringify(r));
      assert.equal(s.st.najvec, 2);
    });
  });

  it("prekinjen klic v vrsti zapusti vrsto in ne zasede mesta", async () => {
    nastaviMejoZaPreizkus(() => 1);
    const naslov = "http://127.0.0.1:9/v1";
    const sprosti = await pridobiMesto(naslov);
    const ac = new AbortController();
    const caka = pridobiMesto(naslov, ac.signal);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(stanjeOmejitve(naslov).cakajo, 1);
    ac.abort(new Error("stop"));
    await assert.rejects(caka, /stop/);
    assert.equal(stanjeOmejitve(naslov).cakajo, 0);
    sprosti(0);
    assert.equal(stanjeOmejitve(naslov).dejavnih, 0);
  });

  it("razlicna streznika se ne blokirata", async () => {
    nastaviMejoZaPreizkus(() => 1);
    const a = await pridobiMesto("http://127.0.0.1:9001/v1");
    const b = await Promise.race([pridobiMesto("http://127.0.0.1:9002/v1"), new Promise<null>((r) => setTimeout(() => r(null), 200))]);
    assert.ok(b, "drugi streznik je moral takoj dobiti mesto");
    a(0); b?.(0);
  });
});
