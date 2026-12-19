/**
 * API /api/lina/v1 (spec Hybrid AI, razdelek 7; lastnik 19. 12. 2026 »Vse uporabi«): samo ta racunalnik, samo lastnik, nobena pot
 * ne obide potrditve (dejanja vrnejo caka_potrditev, naloga je samo predlog, potrditve prek API ni), kljuci nikoli v odgovoru.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleApiV1, type OdvApiV1 } from "./api-v1.server.ts";

const LOK = "127.0.0.1";
const zahteva = (pot: string, o: { metoda?: string; telo?: unknown; zeton?: string | null; glave?: Record<string, string> } = {}) =>
  new Request(`http://127.0.0.1:3000/api/lina/v1/${pot}`, {
    method: o.metoda ?? "GET",
    headers: { host: "127.0.0.1:3000", ...(o.zeton === null ? {} : { authorization: `Bearer ${o.zeton ?? "dober-zeton-lastnika-0001"}` }), ...(o.telo ? { "content-type": "application/json" } : {}), ...o.glave },
    ...(o.telo ? { body: JSON.stringify(o.telo) } : {}),
  });

function lazno(dodatno: Partial<OdvApiV1> = {}) {
  const klici: Array<[string, unknown]> = [];
  const odv: OdvApiV1 = {
    lastnik: async (t) => { if (t !== "dober-zeton-lastnika-0001") throw new Error("ni lastnik"); },
    imaGeslo: async () => false,
    kandidati: async () => [{ provider: "anthropic", model: "claude-x", key: "sk-ant-SKRIVNO" }, { provider: "custom", model: "lina-lokalni", key: "x" }],
    izvajalec: async (_d, k) => { klici.push(["izvajalec", k]); return { koda: "caka_potrditev", besedilo: "zahteva z1", zahteva: "z1" }; },
    stanjeNalog: async () => ({ naloge: [{ id: "n1", stanje: "tece" }, { id: "n2", stanje: "koncana" }] }),
    ukazNalog: async (_t, u) => { klici.push(["ukaz", u]); return {}; },
    predlagaj: async (_d, mapa, besedilo, moznosti) => { klici.push(["predlog", { mapa, besedilo, moznosti }]); return { id: "n3", stanje: "predlog" }; },
    ...dodatno,
  };
  return { odv, klici };
}

describe("api v1: dostop", () => {
  it("nelokalna zahteva ali glava posrednika = 403; brez zetona ali z napacnim = 401", async () => {
    const { odv } = lazno();
    assert.equal((await handleApiV1(zahteva("models"), "10.0.0.5", undefined, odv)).status, 403);
    assert.equal((await handleApiV1(zahteva("models", { glave: { "x-forwarded-for": "1.2.3.4" } }), LOK, undefined, odv)).status, 403);
    assert.equal((await handleApiV1(zahteva("models", { zeton: null }), LOK, undefined, odv)).status, 401);
    assert.equal((await handleApiV1(zahteva("models", { zeton: "slab-zeton-ni-lastnik-01" }), LOK, undefined, odv)).status, 401);
  });

  it("neznana pot 404; chat, calls/transfer in activity posteno 501", async () => {
    const { odv } = lazno({ imaGeslo: async () => true });
    assert.equal((await handleApiV1(zahteva("nic"), LOK, undefined, odv)).status, 404);
    assert.equal((await handleApiV1(zahteva("chat", { metoda: "POST", telo: { besedilo: "zivjo" } }), LOK, undefined, odv)).status, 501);
    assert.equal((await handleApiV1(zahteva("calls/transfer", { metoda: "POST", telo: {} }), LOK, undefined, odv)).status, 501);
  });
});

describe("api v1: vsebina brez skrivnosti in brez obida potrditve", () => {
  it("models: ponudnik, model, lokalni - kljuca ni v odgovoru", async () => {
    const r = await handleApiV1(zahteva("models"), LOK, undefined, lazno({ imaGeslo: async () => true }).odv);
    const besedilo = await r.text();
    assert.equal(r.status, 200);
    assert.doesNotMatch(besedilo, /sk-ant|"key"/);
    assert.deepEqual(JSON.parse(besedilo).modeli, [{ ponudnik: "anthropic", model: "claude-x", lokalni: false }, { ponudnik: "custom", model: "lina-lokalni", lokalni: true }]);
  });

  it("computer/action gre skozi vrata pogodbe: vrne caka_potrditev; koordinatni klik se ne izvede (422)", async () => {
    const { odv, klici } = lazno({ imaGeslo: async () => true });
    const r = await handleApiV1(zahteva("computer/action", { metoda: "POST", telo: { vrsta: "typeText", text: "Pozdrav" } }), LOK, undefined, odv);
    assert.equal(r.status, 202);
    assert.equal((await r.json()).koda, "caka_potrditev");
    const z = await handleApiV1(zahteva("computer/action", { metoda: "POST", telo: { vrsta: "click", x: 5, y: 5 } }), LOK, undefined, odv);
    assert.equal(z.status, 422, "zavrnjeno dejanje ni uspeh");
    assert.equal((await z.json()).koda, "zavrnjeno");
    assert.deepEqual(klici, [["izvajalec", { orodje: "vpisi_besedilo", besedilo: "Pozdrav" }]]);
  });

  it("tasks: nova naloga je samo predlog; cancel poslje samo »preklici« (telo ne more podtakniti »potrdi«)", async () => {
    const { odv, klici } = lazno({ imaGeslo: async () => true });
    const p = await handleApiV1(zahteva("tasks", { metoda: "POST", telo: { task: "Preglej projekt", mapa: "/tmp/p" } }), LOK, undefined, odv);
    assert.equal(p.status, 202);
    assert.deepEqual(await p.json(), { id: "n3", stanje: "predlog" }, "odgovor pove dejansko stanje zapisa");
    await handleApiV1(zahteva("tasks/n1/cancel", { metoda: "POST", telo: { ukaz: "potrdi", id: "n2" } }), LOK, undefined, odv);
    assert.deepEqual(klici, [["predlog", { mapa: "/tmp/p", besedilo: "Preglej projekt", moznosti: { brezDovoljenjaPodobnih: true } }], ["ukaz", { ukaz: "preklici", id: "n1" }]]);
    const t = await handleApiV1(zahteva("tasks/n2"), LOK, undefined, odv);
    assert.deepEqual(await t.json(), { id: "n2", stanje: "koncana" });
    assert.equal((await handleApiV1(zahteva("tasks/n9"), LOK, undefined, odv)).status, 404);
  });

  it("branje, izvoz, brisanje in popravek spomina brez gesla Line = 403 (lokalni proces brez gesla ima sejo lastnika)", async () => {
    const { odv } = lazno();
    assert.equal((await handleApiV1(zahteva("memory/search?projekt=/tmp/p&q=x"), LOK, undefined, odv)).status, 403);
    assert.equal((await handleApiV1(zahteva("memory/export?projekt=/tmp/p"), LOK, undefined, odv)).status, 403);
    assert.equal((await handleApiV1(zahteva("memory/1", { metoda: "DELETE" }), LOK, undefined, odv)).status, 403);
    assert.equal((await handleApiV1(zahteva("memory/1", { metoda: "PATCH", telo: { odlocitve: "x" } }), LOK, undefined, odv)).status, 403);
  });

  it("zaslon, dejanje in seznam nalog brez gesla Line: 403, izvajalec ni klican (pregled Grok 19. 12.)", async () => {
    const { odv, klici } = lazno();
    for (const [pot, metoda, telo] of [["computer/observe", "POST", {}], ["computer/action", "POST", { vrsta: "typeText", text: "x" }], ["tasks", "GET", undefined], ["tasks/n1", "GET", undefined], ["tasks", "POST", { mapa: "/tmp/p", task: "x" }], ["tasks/n1/cancel", "POST", {}], ["models", "GET", undefined]] as const) {
      const r = await handleApiV1(zahteva(pot, { metoda, telo }), LOK, undefined, odv);
      assert.equal(r.status, 403, pot);
    }
    assert.deepEqual(klici, []);
  });

  it("neveljavno telo dejanja: zavrnjeno, izvajalec ni klican", async () => {
    const { odv, klici } = lazno({ imaGeslo: async () => true });
    for (const telo of [{ vrsta: "scroll", deltaY: "300" }, { vrsta: "rm" }, { vrsta: "typeText" }]) {
      const r = await handleApiV1(zahteva("computer/action", { metoda: "POST", telo }), LOK, undefined, odv);
      assert.equal((await r.json()).koda, "zavrnjeno", JSON.stringify(telo));
    }
    assert.deepEqual(klici, []);
  });

  it("privzeti predlog naloge ne uporabi dovoljenja podobnih (vezava na predlagajClaudeNalogo)", async () => {
    const { readFile } = await import("node:fs/promises");
    const s = await readFile(new URL("./api-v1.server.ts", import.meta.url), "utf8");
    assert.match(s, /predlagajClaudeNalogo\(root, mapa, besedilo, \{\}, new Date\(\), moznosti\)/);
  });

  it("predolgo telo = 413", async () => {
    const r = await handleApiV1(zahteva("tasks", { metoda: "POST", telo: { task: "x".repeat(70_000) } }), LOK, undefined, lazno({ imaGeslo: async () => true }).odv);
    assert.equal(r.status, 413);
  });
});
