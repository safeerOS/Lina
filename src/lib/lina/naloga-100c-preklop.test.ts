/**
 * NALOGA-100c: najdbe CodeRabbita in slepega pregleda za 100a (preklop med modeli in zdravje modelov). Vsak preizkus brez popravka pade.
 * Brez pravega omrezja in kljucev: lazni klici ali lazni fetch, izmisljeni kljuci. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Kandidat } from "./izbira-mozganov.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { izloci, jeIzlocen, klicPoVerigi, mocOsnoveVerige, NAPAK_DO_ODKLOPA, nastaviUroPreklopa, ODKLOP_MS, pocistiIzlocitve, preskociNedelujocega, stanjeNedelujocega, vrstaNapake, zabeleziIzidModela, type IzidKlica } from "./preklop-ponudnikov.ts";
import { callProvider, vzrokNapake } from "./providers.ts";

const praviFetch = globalThis.fetch;
type M = Kandidat & { key?: string };

beforeEach(() => {
  pocistiIzlocitve();
  nastaviToplePovezave(false);
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  pocistiIzlocitve();
});

describe("A6 / CR14 / CR15: 429 ERR_INPUT_LIMIT je prevelik vhod (en razvrstitev za vzrok in besedilo), veriga preklopi", () => {
  it("vzrokNapake: koda, sporocilo ali golo besedilo ERR_INPUT_LIMIT = vhod; druga 429 ostane omejitev", () => {
    assert.equal(vzrokNapake(429, JSON.stringify({ error: { code: "ERR_INPUT_LIMIT", message: "Request rejected" } })), "vhod");
    assert.equal(vzrokNapake(429, JSON.stringify({ error: { message: "DuckDuckGo AI Chat error: ERR_INPUT_LIMIT" } })), "vhod");
    assert.equal(vzrokNapake(429, "ERR_INPUT_LIMIT"), "vhod");
    assert.equal(vzrokNapake(429, JSON.stringify({ error: { message: "rate limit" } })), "omejitev");
    assert.equal(vzrokNapake(429, "Too many requests"), "omejitev");
  });

  for (const [provider, gostitelj] of [["openrouter", "openrouter.ai"], ["gemini", "generativelanguage.googleapis.com"], ["openai", "api.openai.com"]] as const) {
    it(`CR14: ${provider} ohrani »vhod je prevelik« (ne omejitev ali kvota)`, async () => {
      globalThis.fetch = (async (url: string | URL | Request) => {
        assert.equal(new URL(String(url instanceof Request ? url.url : url)).hostname, gostitelj);
        return new Response(JSON.stringify({ error: { code: "ERR_INPUT_LIMIT", message: "Request rejected" } }), { status: 429 });
      }) as typeof fetch;
      const r = await callProvider({ provider, model: provider === "gemini" ? "gemini-2.5-flash" : provider === "openrouter" ? "anthropic/claude-sonnet-4" : "gpt-5", key: "izmisljen-kljuc-100c", text: "x" } as Parameters<typeof callProvider>[0]);
      assert.equal(r.ok, false);
      assert.equal((r as { vzrok?: string }).vzrok, "vhod");
      assert.match(r.ok ? "" : r.sporocilo, /vhod je prevelik/);
    });
  }

  it("A6: veriga po prevelikem vhodu prvega takoj poskusi naslednjega enake moci (brez ponovitve istega)", async () => {
    const a: M = { provider: "claude", model: "claude-sonnet-5-5", key: "a" };
    const b: M = { provider: "claude", model: "claude-sonnet-5-5", key: "b" };
    const klici: string[] = [];
    const izid = await klicPoVerigi([a, b], async (m): Promise<IzidKlica> => {
      klici.push(m.key!);
      return m === a ? { ok: false, sporocilo: "Ponudnik je zavrnil klic (429): vhod je prevelik za model (ERR_INPUT_LIMIT).", vzrok: "vhod" } : { ok: true };
    }, { ponovitevMs: 0, namen: "pogovor" });
    assert.deepEqual(klici, ["a", "b"]);
    assert.equal(izid?.rezultat.ok, true);
    assert.equal(vrstaNapake({ ok: false, vzrok: "vhod" }), "prehodna");
  });
});

describe("CR10 / A5: prevelik vhod ne oznaci modela kot nedelujocega (kratko sporocilo ga se doseze)", () => {
  it("dve zavrnitvi zaradi velikosti -> model ni nedelujoc; naslednji kratek klic ga doseze", async () => {
    const m: M = { provider: "claude", model: "claude-sonnet-5-5", key: "a" };
    for (let i = 0; i < NAPAK_DO_ODKLOPA + 1; i++) zabeleziIzidModela("pogovor", m, { ok: false, sporocilo: "Ponudnik je zavrnil klic (429): vhod je prevelik za model (ERR_INPUT_LIMIT).", vzrok: "vhod" });
    assert.equal(stanjeNedelujocega("pogovor", m), null);
    let klicev = 0;
    const izid = await klicPoVerigi([m], async () => (klicev++, { ok: true }), { ponovitevMs: 0, namen: "pogovor" });
    assert.equal(klicev, 1);
    assert.equal(izid?.rezultat.ok, true);
  });
});

describe("CR9 / CR8 / A9: niz zaporednih napak in rezervacija sonde", () => {
  afterEach(() => nastaviUroPreklopa(null));
  it("CR9: rok, zavrnitev dnevne meje, rok -> ni dveh ZAPOREDNIH napak, model ni nedelujoc", () => {
    const m: M = { provider: "claude", model: "claude-sonnet-5-5" };
    zabeleziIzidModela("pogovor", m, { ok: false, sporocilo: "The operation was aborted due to timeout" });
    zabeleziIzidModela("pogovor", m, { ok: false, sporocilo: "Dosežena je dnevna meja porabe.", vzrok: "meja-porabe" });
    zabeleziIzidModela("pogovor", m, { ok: false, sporocilo: "The operation was aborted due to timeout" });
    assert.equal(stanjeNedelujocega("pogovor", m), null);
  });
  it("CR8/A9: sonda, ki konca z napako dostopa ali drugo napako, sprosti rezervacijo (model ni nedelujoc se 5 min)", () => {
    let zdaj = 1_000_000;
    nastaviUroPreklopa(() => zdaj);
    for (const koncna of [{ ok: false, sporocilo: "Ključ ni veljaven (401).", vzrok: "kljuc" }, { ok: false, sporocilo: "Ponudnik je zavrnil klic (400)." }]) {
      const m: M = { provider: "openai", model: `gpt-5-${koncna.vzrok ?? "drugo"}` };
      for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("pogovor", m, { ok: false, sporocilo: "Ponudnik je zavrnil klic (503)." });
      zdaj += ODKLOP_MS + 1;
      assert.equal(preskociNedelujocega("pogovor", m), false, "sonda");
      assert.notEqual(stanjeNedelujocega("pogovor", m), null, "kontrola: med sondo je oznacen");
      zabeleziIzidModela("pogovor", m, koncna);
      assert.equal(stanjeNedelujocega("pogovor", m), null, koncna.sporocilo);
      assert.equal(preskociNedelujocega("pogovor", m), false);
    }
  });
});

describe("CR5: izolirani pravi poskus izlocenega kljuca zabelezi tudi zdravje modela", () => {
  it("izlocen (dostop) IN nedelujoc -> pravi poskus uspe -> ni vec ne izlocen ne nedelujoc", async () => {
    const m: M = { provider: "openai", model: "gpt-5", key: "k" };
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("pogovor", m, { ok: false, sporocilo: "Ponudnik je zavrnil klic (503)." });
    izloci(m, "kljuc");
    let klicev = 0;
    const izid = await klicPoVerigi([m], async () => (klicev++, { ok: true }), { ponovitevMs: 0, namen: "pogovor" });
    assert.equal(klicev, 1, "kontrola: pravi poskus je bil");
    assert.equal(izid?.rezultat.ok, true);
    assert.equal(jeIzlocen(m), false);
    assert.equal(stanjeNedelujocega("pogovor", m), null);
  });
});

describe("CR12: klic (tajnica) ohrani zadnjo moznost po napaki dostopa nadomestka", () => {
  it("A nedelujoc, edini nadomestek B zavrne kljuc -> A se vseeno poskusi (klic ne ostane brez odgovora)", async () => {
    const a: M = { provider: "claude", model: "claude-sonnet-5-5", key: "a" };
    const b: M = { provider: "claude", model: "claude-opus-5-5", key: "b" }; // enake ali vecje moci (sicer ga pravilo moci preskoci)
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("klic", a, { ok: false, sporocilo: "Ponudnik je zavrnil klic (503)." });
    const klici: string[] = [];
    const izid = await klicPoVerigi([a, b], async (m): Promise<IzidKlica> => (klici.push(m.key!), m === b ? { ok: false, sporocilo: "Ključ ni veljaven (401).", vzrok: "kljuc" } : { ok: true }), { samoDostop: true, namen: "klic", ponovitevMs: 0 });
    assert.deepEqual(klici, ["b", "a"]);
    assert.equal(izid?.rezultat.ok, true);
    assert.equal(izid?.izbran, a);
  });
  it("kontrola: ce nadomestek uspe, A ni klican", async () => {
    const a: M = { provider: "claude", model: "claude-sonnet-5-5", key: "a" };
    const b: M = { provider: "claude", model: "claude-opus-5-5", key: "b" }; // enake ali vecje moci (sicer ga pravilo moci preskoci)
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("klic", a, { ok: false, sporocilo: "Ponudnik je zavrnil klic (503)." });
    const klici: string[] = [];
    await klicPoVerigi([a, b], async (m) => (klici.push(m.key!), { ok: true }), { samoDostop: true, namen: "klic", ponovitevMs: 0 });
    assert.deepEqual(klici, ["b"]);
  });
});

describe("CR3: izbira (mozganiKlica) in klic po verigi uporabljata isto osnovo moci", () => {
  it("A izlocen, B nedelujoc, zdrav C enake moci kot B -> klic gre na C (kot izbira), ne na nedelujocega B", async () => {
    const a: M = { provider: "claude", model: "claude-opus-5-5", key: "a" };
    const b: M = { provider: "openai", model: "gpt-5", key: "b" };
    const c: M = { provider: "gemini", model: "gemini-3.8-flash", key: "c" };
    izloci(a, "kljuc");
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("klic", b, { ok: false, sporocilo: "Ponudnik je zavrnil klic (503)." });
    assert.equal(mocOsnoveVerige([a, b, c]), 2, "osnova = prvi neizloceni (B)");
    const klici: string[] = [];
    const izid = await klicPoVerigi([a, b, c], async (m) => (klici.push(m.key!), { ok: true }), { samoDostop: true, namen: "klic", ponovitevMs: 0 });
    assert.deepEqual(klici, ["c"]);
    assert.equal(izid?.izbran, c);
  });
});

describe("A10: premik ure nazaj ne podaljsa odklopa", () => {
  afterEach(() => nastaviUroPreklopa(null));
  it("oznacen ob T, ura skoci na T - 1 h -> ni vec v oknu, sonda je mogoca", () => {
    let zdaj = Date.parse("2026-11-30T18:00:00Z");
    nastaviUroPreklopa(() => zdaj);
    const m: M = { provider: "claude", model: "claude-sonnet-5-5" };
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("pogovor", m, { ok: false, sporocilo: "Ponudnik je zavrnil klic (503)." });
    assert.notEqual(stanjeNedelujocega("pogovor", m), null, "kontrola: oznacen");
    zdaj -= 60 * 60_000;
    assert.equal(stanjeNedelujocega("pogovor", m), null);
    assert.equal(preskociNedelujocega("pogovor", m), false);
  });
});

describe("A11: zdravje modela je po racunu (kljucu) - rezervni kljuc istega modela ne deli odklopa", () => {
  it("racun A dvakrat 429 -> A nedelujoc, B (isti model, drug kljuc) ne; veriga klice B", async () => {
    const a: M = { provider: "claude", model: "claude-sonnet-5-5", key: "kljuc-racuna-a" };
    const b: M = { provider: "claude", model: "claude-sonnet-5-5", key: "kljuc-racuna-b" };
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("pogovor", a, { ok: false, sporocilo: "Ponudnik je zavrnil klic (429).", vzrok: "omejitev" });
    assert.notEqual(stanjeNedelujocega("pogovor", a), null);
    assert.equal(stanjeNedelujocega("pogovor", b), null);
    const klici: string[] = [];
    const izid = await klicPoVerigi([a, b], async (m) => (klici.push(m.key!), { ok: true }), { ponovitevMs: 0, namen: "pogovor" });
    assert.deepEqual(klici, ["kljuc-racuna-b"]);
    assert.equal(izid?.rezultat.ok, true);
  });
});

describe("CR11 (vprasanje): edini model v odklopu za »agent« na prvem obratu orodij", () => {
  it("klicZNadomestnim vrne strukturiran neuspeh (ok: false z razlogom), model se ne klice, ni izjeme", async () => {
    const { klicZNadomestnim } = await import("./izbira-mozganov.server.ts");
    const m = { provider: "claude" as const, model: "claude-sonnet-5-5", key: "k-agent" };
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("agent", m, { ok: false, sporocilo: "Ponudnik je zavrnil klic (503)." });
    let klicev = 0;
    const izid = await klicZNadomestnim({ stopnja: "srednja", razlog: "preizkus", red: [m] } as unknown as Parameters<typeof klicZNadomestnim>[0], async () => (klicev++, { ok: true }), "agent");
    assert.equal(klicev, 0);
    assert.equal(izid.rezultat.ok, false);
    assert.match((izid.rezultat as { sporocilo: string }).sporocilo, /ne deluje/);
  });
});

describe("B3 (slepi pregled) + lastnik (izpit 30. 11.): prevelik vhod se ne klice znova z enako velikim vhodom, kratek ga se doseze", () => {
  it("zavrnjen vhod 50 000 znakov -> naslednji vhod >= 50 000 ne klice tega modela (5 min); vhod 500 znakov ga klice", async () => {
    const m: M = { provider: "claude", model: "claude-haiku-5-5", key: "h" };
    const vhod = { ok: false, sporocilo: "Ponudnik je zavrnil klic (429): vhod je prevelik za model (ERR_INPUT_LIMIT).", vzrok: "vhod" };
    let klicev = 0;
    const klic = async (): Promise<IzidKlica> => (klicev++, vhod);
    await klicPoVerigi([m], klic, { ponovitevMs: 0, namen: "pogovor", znakov: 50_000 });
    assert.equal(klicev, 1);
    await klicPoVerigi([m], klic, { ponovitevMs: 0, namen: "pogovor", znakov: 52_000 });
    assert.equal(klicev, 1, "enako velik ali vecji vhod ne klice znova");
    assert.equal(stanjeNedelujocega("pogovor", m), null, "model ni »nedelujoc« (CR10)");
    const izid = await klicPoVerigi([m], async () => (klicev++, { ok: true }), { ponovitevMs: 0, namen: "pogovor", znakov: 500 });
    assert.equal(klicev, 2, "kratek vhod model doseze");
    assert.equal(izid?.rezultat.ok, true);
  });
});

describe("B6 (slepi pregled): prevelik vhod ob preizkusnem klicu pri shranjevanju kljuca ni zavrnitev kljuca", () => {
  it("izberiDelujocModel: 429 ERR_INPUT_LIMIT -> brez vzroka (kljuc se shrani s privzetim modelom kot prej), besedilo pove pravi vzrok", async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: { code: "ERR_INPUT_LIMIT", message: "Request rejected" } }), { status: 429 })) as typeof fetch;
    const { izberiDelujocModel } = await import("./samodejni-model.server.ts");
    const izid = await izberiDelujocModel({ provider: "openai", key: "izmisljen-kljuc-b6", zaKlice: true } as Parameters<typeof izberiDelujocModel>[0]);
    assert.equal(izid.ok, false);
    assert.equal((izid as { vzrok?: string }).vzrok, undefined);
    assert.match(izid.ok ? "" : izid.sporocilo, /prevelik/);
  });
});
