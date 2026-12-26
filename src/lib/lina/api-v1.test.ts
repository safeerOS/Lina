/**
 * API /api/lina/v1 (spec Hybrid AI, razdelek 7; lastnik 19. 12. 2026 »Vse uporabi«): samo ta racunalnik, samo lastnik, nobena pot
 * ne obide potrditve (dejanja vrnejo caka_potrditev, naloga je samo predlog, potrditve prek API ni), kljuci nikoli v odgovoru.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { handleApiV1, type OdvApiV1 } from "./api-v1.server.ts";
import { SPOMIN_NALOG_DATOTEKA, zapisiOpazanjeNaloge } from "./spomin-nalog.server.ts";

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

  it("spomin: iskanje pove, katere starejse razlicice zapis nadomesca; izbris odstrani tudi nje", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-api-spomin-"));
    try {
      const { odv } = lazno({ imaGeslo: async () => true });
      const zapis = (nalogaId: string, cas: number, nadomesca: string[] = []) =>
        zapisiOpazanjeNaloge(dir, { nalogaId, projekt: "/tmp/p", naslov: nalogaId, kajNarejeno: "mreza", odlocitve: "", datoteke: [], odprto: "", cas }, { nadomesca });
      await zapis("staro", 1000);
      await zapis("drugo", 1500);
      await zapis("vmesno", 1800, ["staro"]);
      await zapis("vmesno-2", 1900);
      const novo = await zapis("novo", 2000, ["vmesno", "vmesno-2"]);
      assert.ok(novo.zapisano);
      const beri = async (pot: string) => (await (await handleApiV1(zahteva(`memory/${pot}?projekt=/tmp/p`), LOK, dir, odv)).json()).zapisi as Array<{ nalogaId: string; nadomesca?: number[] }>;
      assert.deepEqual((await beri("search")).map((z) => [z.nalogaId, z.nadomesca]), [["novo", [4, 3, 1]], ["drugo", []]]);
      assert.equal((await handleApiV1(zahteva(`memory/${novo.id}`, { metoda: "DELETE" }), LOK, dir, odv)).status, 200);
      assert.deepEqual((await beri("export")).map((z) => z.nalogaId), ["drugo"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("spomin: dolga veriga in rocno narejen cikel nadomescenih; izbris z zastarelim id-jem je 404 in nic ne izbrise", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-api-spomin-"));
    const P = path.resolve("/tmp/p");
    try {
      const { odv } = lazno({ imaGeslo: async () => true });
      const isci = async () => {
        const r = await handleApiV1(zahteva("memory/search?projekt=/tmp/p"), LOK, dir, odv);
        assert.equal(r.status, 200);
        return ((await r.json()).zapisi as Array<{ id: number; nadomesca: number[] }>).map((z) => [z.id, z.nadomesca] as const);
      };
      const sql = (stavek: string, ...v: Array<string | number>) => {
        const db = new DatabaseSync(path.join(dir, SPOMIN_NALOG_DATOTEKA));
        try { db.prepare(stavek).run(...v); } finally { db.close(); }
      };
      const DOLZINA = 5000;
      await zapisiOpazanjeNaloge(dir, { nalogaId: "v1", projekt: P, naslov: "n", kajNarejeno: "mreza", odlocitve: "", datoteke: [], odprto: "", cas: 1 });
      sql(`WITH RECURSIVE s(i) AS (VALUES (2) UNION ALL SELECT i + 1 FROM s WHERE i < ${DOLZINA}) INSERT INTO opazanja (id, naloga_id, projekt, naslov, kaj_narejeno, cas) SELECT i, 'v' || i, ?, 'n', 'mreza', i FROM s`, P);
      sql(`UPDATE opazanja SET velja_do = id + 1, nadomescen_z = id + 1 WHERE id < ${DOLZINA}`);
      assert.deepEqual(await isci(), [[DOLZINA, Array.from({ length: DOLZINA - 1 }, (_, i) => DOLZINA - 1 - i)]]);
      // cikel, v katerem je zadnji zapis veljaven (brez velja_do), zato pride v iskanje
      sql("UPDATE opazanja SET nadomescen_z = 1 WHERE id = ?", DOLZINA);
      assert.equal((await isci())[0][1].length, DOLZINA - 1);
      // starejsa Lina izbrise samo zadnjega: prejsnji spet velja in izbris po starem id-ju ga ne sme odstraniti
      sql("DELETE FROM opazanja WHERE id = ?", DOLZINA);
      const izbrisi = async (id: number) => (await handleApiV1(zahteva(`memory/${id}`, { metoda: "DELETE" }), LOK, dir, odv)).status;
      assert.equal(await izbrisi(DOLZINA), 404);
      assert.equal((await isci())[0][0], DOLZINA - 1);
      assert.equal(await izbrisi(DOLZINA - 1), 200);
      assert.deepEqual(await isci(), []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("predolgo telo = 413", async () => {
    const r = await handleApiV1(zahteva("tasks", { metoda: "POST", telo: { task: "x".repeat(70_000) } }), LOK, undefined, lazno({ imaGeslo: async () => true }).odv);
    assert.equal(r.status, 413);
  });
});
