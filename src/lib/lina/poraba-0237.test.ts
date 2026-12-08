/**
 * Popravki pred izdajo 0.2.37: stetje porabe (zgornja meja javljene porabe, stevec v pomnilniku), filter vsebine pri pogovoru
 * in odgovor brez potrjenega konca v orkestratorju. Lazni fetch pozna samo nastete gostitelje; za drugega vrze napako.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { pocistiStanjaPorabe, shraniMejoPorabe, stanjeMejePorabe } from "./meja-porabe.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { NAVODILO_ORKESTRATORJA } from "./orkestrator.ts";
import { ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { pocistiPorabo, posnetekPorabe, razberiPorabo, zabeleziPorabo } from "./poraba-modelov.ts";
import { callProvider, nastaviMapoPorabeZaPreizkus, type RezultatOrodij } from "./providers.ts";

const praviFetch = globalThis.fetch;
let staroOkolje: string | undefined;
beforeEach(() => {
  staroOkolje = process.env.LINA_DATA;
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  pocistiStanjaPorabe();
  pocistiPorabo();
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  nastaviMapoPorabeZaPreizkus(null);
  pocistiStanjaPorabe();
  pocistiPorabo();
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
});

/** Lazni fetch: samo podani gostitelj, drugi vrze napako. */
function lazni(gostitelj: string, odgovor: () => unknown): string[] {
  const klici: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    if (new URL(String(url)).hostname !== gostitelj) throw new Error(`neznan gostitelj: ${String(url)}`);
    klici.push(String(url));
    return new Response(JSON.stringify(odgovor()), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return klici;
}

describe("zgornja meja javljene porabe (pregled 4) in števec v pomnilniku (pregled 5)", () => {
  it("dnevni števec: ponudnik javi 1/1e8 za kratek klic; šteje se največ, kar je klic lahko porabil, dnevna meja ni izčrpana", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-poraba-0237-"));
    process.env.LINA_DATA = dir;
    nastaviMapoPorabeZaPreizkus(dir);
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniMejoPorabe({ vklop: true, dnevnaMejaZetonov: 5_000_000 }, token, dir);
    lazni("generativelanguage.googleapis.com", () => ({ candidates: [{ content: { parts: [{ text: "Odgovor." }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 100_000_000 } }));
    const r = await callProvider({ provider: "gemini", model: "gemini-3.8-flash", key: "AIza-1", text: "x".repeat(400), vsebinaKlica: false });
    assert.equal(r.ok, true);
    const zetoni = async () => (await stanjeMejePorabe(token, dir)).danes.zetoni;
    const konec = Date.now() + 5_000;
    while (Date.now() < konec && (await zetoni()) === 0) await new Promise((res) => setTimeout(res, 10));
    const st = await zetoni();
    assert.ok(st > 0 && st < 1_000_000, `števec ${st}`);
  });

  it("števec v pomnilniku: javljena poraba 1e308 ne da Infinity v posnetku", () => {
    for (let i = 0; i < 2; i++) zabeleziPorabo("gemini", "gemini-3.8-flash", razberiPorabo({ usageMetadata: { promptTokenCount: 1e308, candidatesTokenCount: 1e308 } }), "pogovor");
    const s = posnetekPorabe().skupaj;
    assert.ok(Number.isFinite(s.vhod) && Number.isFinite(s.izhod), JSON.stringify(s));
    assert.ok(s.vhod + s.izhod <= 2 * 100_000_000, JSON.stringify(s));
  });
});

describe("točka 13: ocena vhoda meri, kar je šlo ponudniku", () => {
  it("kratka naloga: sistemsko navodilo in definicije orodij štejejo; javljenih 10/5 je zato neverjetnih in velja ocena", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-ocena-0237-"));
    const o = ustvariOrkestrator(root, { oceni: null, ucenje: null, imaGeslo: async () => true, klicModela: async () => ({ ok: true, besedilo: "Koncano z dokazom.", klici: [], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "konec" }) });
    const s = await o.teci((await o.nova({ cilj: "Preberi a.ts." })).id);
    assert.equal(s.faza, "koncano");
    assert.equal(s.poraba.ocenjeno, true, JSON.stringify(s.poraba));
    assert.ok(s.poraba.vhod >= Math.ceil(NAVODILO_ORKESTRATORJA.length / 4), JSON.stringify(s.poraba));
  });
});

describe("pregled 7: filter vsebine ni odrez", () => {
  async function pripravi(): Promise<{ dir: string; token: string }> {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-filter-0237-"));
    process.env.LINA_DATA = dir;
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-0237", model: "auto", uporabiZaPogovor: true }, token, dir);
    return { dir, token };
  }

  it("content_filter: ni drugega (plačanega) klica »nadaljuj«; odrez (length) ga ima", async () => {
    for (const [konec, klicev] of [["content_filter", 1], ["length", 2]] as const) {
      const { dir, token } = await pripravi();
      const klici = lazni("127.0.0.1", () => ({ choices: [{ message: { content: "Delni odgovor" }, finish_reason: konec }] }));
      const izid = await asistentPogovor("Razlozi mi, kako deluje sesalnik.", token, dir);
      assert.equal(izid.ok, true, izid.sporocilo);
      assert.equal(klici.length, klicev, konec);
    }
  });

  it("drugi del: nepopoln odgovor (filter, ponovno odrezano nadaljevanje, neuspelo nadaljevanje) lastnik dobi z opombo", async () => {
    const primeri: [string, (n: number) => Response][] = [
      ["filter", () => Response.json({ choices: [{ message: { content: "Delni odgovor" }, finish_reason: "content_filter" }] })],
      ["nadaljevanje spet odrezano", () => Response.json({ choices: [{ message: { content: "Delni odgovor" }, finish_reason: "length" }] })],
      ["nadaljevanje ni uspelo", (n) => (n === 1 ? Response.json({ choices: [{ message: { content: "Delni odgovor" }, finish_reason: "length" }] }) : new Response("napaka", { status: 500 }))],
      ["kontrola: celoten odgovor", () => Response.json({ choices: [{ message: { content: "Celoten odgovor." }, finish_reason: "stop" }] })],
    ];
    for (const [ime, odgovor] of primeri) {
      const { dir, token } = await pripravi();
      let n = 0;
      globalThis.fetch = (async (url: string | URL | Request) => {
        if (new URL(String(url)).hostname !== "127.0.0.1") throw new Error(`neznan gostitelj: ${String(url)}`);
        return odgovor(++n);
      }) as typeof fetch;
      const izid = await asistentPogovor("Razlozi mi, kako deluje sesalnik.", token, dir);
      assert.equal(izid.ok, true, `${ime}: ${izid.sporocilo}`);
      const zadnji = izid.zgodovina.at(-1)?.besedilo ?? "";
      if (ime.startsWith("kontrola")) assert.doesNotMatch(zadnji, /nepopoln/, ime);
      else assert.match(zadnji, /odgovor je nepopoln/i, `${ime}: ${zadnji}`);
    }
  });
});

describe("pregled 6: odgovor brez potrjenega konca (razlog »drugo«)", () => {
  const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;
  const drugo: RezultatOrodij = { ok: true, besedilo: "Delni odgovor, ki se je", klici: [], usage: null, razlogKonca: "drugo" };
  const koncni: RezultatOrodij = { ok: true, besedilo: "Koncano z dokazom.", klici: [], usage: null, razlogKonca: "konec" };

  it("prvi tak odgovor ni končni odgovor naloge: model dobi prošnjo za potrditev", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-drugo-0237-"));
    let klicev = 0;
    const f: KlicModela = async () => (++klicev === 1 ? drugo : koncni);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: f });
    const s = await o.teci((await o.nova({ cilj: "Povzemi a.ts." })).id);
    assert.equal(s.faza, "koncano");
    assert.equal(klicev, 2);
    assert.doesNotMatch(s.odgovor ?? "", /Delni odgovor, ki se je/);
  });

  it("omejeno: ponudnik, ki konca vedno brez potrditve, nalogo konča po enem dodatnem koraku", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-drugo-0237-"));
    let klicev = 0;
    const o = ustvariOrkestrator(root, { ...brez, klicModela: async () => (++klicev, drugo) });
    const s = await o.teci((await o.nova({ cilj: "Povzemi a.ts." })).id);
    assert.equal(s.faza, "koncano");
    assert.equal(klicev, 2);
  });
});
