/**
 * Preizkusi pomocnikov za OpenAI-zdruzljive streznike z modeli Qwen (qwen4-orodja.ts) in njihovega priklopa v providers.ts.
 * Brez omrezja (samo lazen fetch), kljuci so izmisljeni. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  dodatnaPoljaZahtevka,
  dekodirajArgumentPoShemi,
  razcleniXmlKliceOrodij,
  tipIzSheme,
  urediRezultateOrodij,
  ustvariPretocniRazclenjevalnikOrodij,
} from "./qwen4-orodja.ts";
import { callProviderZOrodji, providerRequestZOrodji, type DefinicijaOrodja, type SporociloOrodja } from "./providers.ts";

const OGRAJA = "\x60\x60\x60";

const ORODJA: DefinicijaOrodja[] = [
  {
    ime: "poisci_kraj",
    opis: "Poisce kraj po postni stevilki.",
    parametri: {
      type: "object",
      properties: {
        posta: { type: "string" },
        drzava: { type: "string" },
        meja: { type: "integer" },
      },
      required: ["posta"],
    },
  },
  {
    ime: "nastavi",
    opis: "Nastavi vrednosti.",
    parametri: {
      type: "object",
      properties: {
        vklop: { type: "boolean" },
        cena: { type: "number" },
        seznam: { type: "array", items: { type: "string" } },
        opis: { type: "object" },
        prazno: { type: "null" },
      },
    },
  },
];

const xml = (ime: string, parametri: Record<string, string>, nl = "\n") =>
  ["<tool_call>", "<function=" + ime + ">", ...Object.entries(parametri).flatMap(([k, v]) => ["<parameter=" + k + ">", v, "</parameter>"]), "</function>", "</tool_call>"].join(nl);

describe("qwen4-orodja: tipIzSheme in dekodirajArgumentPoShemi", () => {
  it("tip iz sheme: type, seznam tipov, anyOf/oneOf, properties, items, enum", () => {
    assert.equal(tipIzSheme({ type: "string" }), "string");
    assert.equal(tipIzSheme({ type: ["integer", "null"] }), "integer");
    assert.equal(tipIzSheme({ type: ["string", "number"] }), undefined);
    assert.equal(tipIzSheme({ anyOf: [{ type: "integer" }, { type: "null" }] }), "integer");
    assert.equal(tipIzSheme({ oneOf: [{ type: "boolean" }] }), "boolean");
    assert.equal(tipIzSheme({ properties: { a: {} } }), "object");
    assert.equal(tipIzSheme({ items: { type: "string" } }), "array");
    assert.equal(tipIzSheme({ enum: ["a", "b"] }), "string");
    assert.equal(tipIzSheme({ enum: [1, 2] }), "integer");
    assert.equal(tipIzSheme({}), undefined);
    assert.equal(tipIzSheme(undefined), undefined);
  });

  it("niz ostane niz: »1000« in »75001« se ne spremenita v stevilo", () => {
    assert.strictEqual(dekodirajArgumentPoShemi("1000", { type: "string" }), "1000");
    assert.strictEqual(dekodirajArgumentPoShemi("75001", { type: "string" }), "75001");
    assert.strictEqual(dekodirajArgumentPoShemi("true", { type: "string" }), "true");
    assert.strictEqual(dekodirajArgumentPoShemi("  z šumniki čž  ", { type: "string" }), "  z šumniki čž  ");
    // neznan tip: surovo besedilo
    assert.strictEqual(dekodirajArgumentPoShemi("1000", undefined), "1000");
  });

  it("integer, number, boolean, object, array in null se pretvorijo samo ob ujemanju tipa", () => {
    assert.strictEqual(dekodirajArgumentPoShemi("42", { type: "integer" }), 42);
    assert.strictEqual(dekodirajArgumentPoShemi("-7", { type: "integer" }), -7);
    assert.strictEqual(dekodirajArgumentPoShemi("4.2", { type: "integer" }), "4.2");
    assert.strictEqual(dekodirajArgumentPoShemi("4.5", { type: "number" }), 4.5);
    assert.strictEqual(dekodirajArgumentPoShemi("true", { type: "boolean" }), true);
    assert.strictEqual(dekodirajArgumentPoShemi("false", { type: "boolean" }), false);
    assert.deepEqual(dekodirajArgumentPoShemi('{"a": 1}', { type: "object" }), { a: 1 });
    assert.deepEqual(dekodirajArgumentPoShemi('["č", "ž"]', { type: "array" }), ["č", "ž"]);
    assert.strictEqual(dekodirajArgumentPoShemi("null", { type: "null" }), null);
    // neujemanje tipa: surovo besedilo
    assert.strictEqual(dekodirajArgumentPoShemi('"12"', { type: "integer" }), '"12"');
    assert.strictEqual(dekodirajArgumentPoShemi("[1]", { type: "object" }), "[1]");
    assert.strictEqual(dekodirajArgumentPoShemi("da", { type: "boolean" }), "da");
  });

  it("napacen JSON ostane surovo besedilo", () => {
    assert.strictEqual(dekodirajArgumentPoShemi("{ni json", { type: "object" }), "{ni json");
    assert.strictEqual(dekodirajArgumentPoShemi("dvanajst", { type: "integer" }), "dvanajst");
    assert.strictEqual(dekodirajArgumentPoShemi("", { type: "array" }), "");
  });
});

describe("qwen4-orodja: razcleniXmlKliceOrodij", () => {
  it("en klic z besedilom pred njim; postna stevilka ostane niz", () => {
    const b = "Pogledam.\n" + xml("poisci_kraj", { posta: "1000", drzava: "Slovenija" });
    const r = razcleniXmlKliceOrodij(b, ORODJA);
    assert.equal(r.zavrnjeno, false);
    assert.equal(r.besedilo, "Pogledam.");
    assert.deepEqual(r.klici, [{ ime: "poisci_kraj", argumenti: { posta: "1000", drzava: "Slovenija" } }]);
  });

  it("vec klicev, CRLF in sumniki", () => {
    const b = xml("poisci_kraj", { posta: "75001", drzava: "Škofja Loka – občina" }, "\r\n") + "\r\n" + xml("nastavi", { vklop: "true", seznam: '["čebela", "žoga"]' }, "\r\n");
    const r = razcleniXmlKliceOrodij(b, ORODJA);
    assert.equal(r.zavrnjeno, false);
    assert.equal(r.besedilo, "");
    assert.deepEqual(r.klici, [
      { ime: "poisci_kraj", argumenti: { posta: "75001", drzava: "Škofja Loka – občina" } },
      { ime: "nastavi", argumenti: { vklop: true, seznam: ["čebela", "žoga"] } },
    ]);
  });

  it("gnezden JSON v parametru object in stevilski parameter", () => {
    const r = razcleniXmlKliceOrodij(xml("nastavi", { opis: '{"kraj": {"ime": "Ljubljana"}, "n": [1, 2]}' }) + "\n" + xml("poisci_kraj", { posta: "2000", meja: "3" }), ORODJA);
    assert.deepEqual(r.klici[0]!.argumenti, { opis: { kraj: { ime: "Ljubljana" }, n: [1, 2] } });
    assert.deepEqual(r.klici[1]!.argumenti, { posta: "2000", meja: 3 });
  });

  it("vecvrsticna vrednost ohrani notranje prelome", () => {
    const r = razcleniXmlKliceOrodij(xml("poisci_kraj", { posta: "1000", drzava: "prva\ndruga" }), ORODJA);
    assert.equal(r.klici[0]!.argumenti.drzava, "prva\ndruga");
  });

  it("neznano orodje, JSON zapis v <tool_call>, nepopoln blok ali blok v kodi se ne pretvori", () => {
    for (const b of [
      xml("neznano", { a: "1" }),
      '<tool_call>\n{"name":"poisci_kraj","arguments":{"posta":"1000"}}\n</tool_call>',
      "<tool_call>\n<function=poisci_kraj>\n<parameter=posta>\n1000",
      OGRAJA + "xml\n" + xml("poisci_kraj", { posta: "1000" }) + "\n" + OGRAJA,
      xml("poisci_kraj", { posta: "1000" }) + "\n</tool_call>",
      xml("poisci_kraj", { posta: "1000" }) + "\n" + xml("neznano", {}),
    ]) {
      const r = razcleniXmlKliceOrodij(b, ORODJA);
      assert.equal(r.zavrnjeno, true, b);
      assert.equal(r.besedilo, b);
      assert.deepEqual(r.klici, []);
    }
  });

  it("besedilo brez oznake ostane nespremenjeno", () => {
    const r = razcleniXmlKliceOrodij("Končano: kraj najden.", ORODJA);
    assert.deepEqual(r, { besedilo: "Končano: kraj najden.", klici: [], zavrnjeno: false });
  });
});

describe("qwen4-orodja: pretocni razclenjevalnik", () => {
  it("delna oznaka »<to« na koncu kosa ne uide v vidno besedilo", () => {
    const p = ustvariPretocniRazclenjevalnikOrodij(ORODJA);
    const a = p.dodaj("Iščem kraj. <to");
    assert.equal(a.besedilo, "Iščem kraj. ");
    const b = p.dodaj("ol_call>\n<function=poisci_kraj>\n<parameter=posta>\n1000\n</parameter>\n</function>\n</tool_call>");
    assert.equal(b.besedilo.includes("<"), false);
    assert.deepEqual(b.klici, [{ ime: "poisci_kraj", argumenti: { posta: "1000" } }]);
    assert.deepEqual(p.zakljuci(), { besedilo: "", klici: [] });
  });

  it("oznaka, razrezana znak po znak, in klic cez vec kosov", () => {
    const p = ustvariPretocniRazclenjevalnikOrodij(ORODJA);
    let vidno = "";
    const klici: unknown[] = [];
    const celota = "Živjo " + xml("nastavi", { cena: "3.5" }) + " konec";
    for (const z of celota) {
      const r = p.dodaj(z);
      vidno += r.besedilo;
      klici.push(...r.klici);
      assert.equal(r.besedilo.includes("<"), false);
    }
    const k = p.zakljuci();
    vidno += k.besedilo;
    assert.equal(vidno, "Živjo  konec");
    assert.deepEqual(klici, [{ ime: "nastavi", argumenti: { cena: 3.5 } }]);
  });

  it("navadno besedilo se izpise sproti, zadrzani »<« se ob zakljucku sprosti", () => {
    const p = ustvariPretocniRazclenjevalnikOrodij(ORODJA);
    assert.equal(p.dodaj("Vrednost a < b in c ").besedilo, "Vrednost a < b in c ");
    assert.equal(p.dodaj("je manjša.<").besedilo, "je manjša.");
    assert.equal(p.zakljuci().besedilo, "<");
  });

  it("nedokoncan blok ali neveljaven klic gre ob zakljucku ven kot besedilo", () => {
    const p = ustvariPretocniRazclenjevalnikOrodij(ORODJA);
    const a = p.dodaj("x<tool_call>\n<function=poisci");
    assert.equal(a.besedilo, "x");
    assert.equal(p.zakljuci().besedilo, "<tool_call>\n<function=poisci");
    const q = ustvariPretocniRazclenjevalnikOrodij(ORODJA);
    const b = q.dodaj(xml("neznano", { a: "1" }));
    assert.equal(b.besedilo, xml("neznano", { a: "1" }));
    assert.deepEqual(b.klici, []);
  });
});

describe("qwen4-orodja: urediRezultateOrodij", () => {
  const asistent = { role: "assistant", content: null, tool_calls: [{ id: "a1" }, { id: "b2" }, { id: "c3" }] };
  const t = (id: string | undefined, content: unknown = "izid " + id) => ({ role: "tool", ...(id !== undefined ? { tool_call_id: id } : {}), content });

  it("besedilne rezultate z znanimi id uredi po vrstnem redu tool_calls; vhod ostane nespremenjen", () => {
    const vhod = [{ role: "user", content: "x" }, asistent, t("c3"), t("a1"), t("b2"), { role: "assistant", content: "konec" }];
    const kopija = JSON.stringify(vhod);
    const izhod = urediRezultateOrodij(vhod);
    assert.deepEqual((izhod as Array<Record<string, unknown>>).map((m) => m.tool_call_id ?? m.role), ["user", "assistant", "a1", "b2", "c3", "assistant"]);
    assert.equal(JSON.stringify(vhod), kopija);
  });

  it("niz s predstavnostjo, manjkajocim, neznanim ali ponovljenim id ostane v vhodnem vrstnem redu", () => {
    for (const niz of [
      [t("b2", [{ type: "text", text: "slika" }]), t("a1")],
      [t("b2"), t(undefined)],
      [t("b2"), t("zz")],
      [t("b2"), t("b2")],
    ]) {
      const izhod = urediRezultateOrodij([asistent, ...niz]);
      assert.deepEqual(izhod.slice(1), niz);
    }
  });

  it("rezultati brez prejsnjega assistant s tool_calls ostanejo, kot so", () => {
    const vhod = [{ role: "user", content: "x" }, t("b2"), t("a1")];
    assert.deepEqual(urediRezultateOrodij(vhod), vhod);
  });
});

describe("qwen4-orodja: dodatnaPoljaZahtevka", () => {
  it("prepise samo dovoljena polja; jedro zahtevka je zasciteno", () => {
    assert.deepEqual(dodatnaPoljaZahtevka({ reasoning_effort: "off", model: "x", messages: [], stream: true }, { enable_thinking: false }), {
      reasoning_effort: "off",
      chat_template_kwargs: { enable_thinking: false },
    });
    assert.deepEqual(dodatnaPoljaZahtevka(undefined, undefined), {});
    assert.deepEqual(dodatnaPoljaZahtevka("niz", 5), {});
  });
});

// --- priklop v providers.ts -------------------------------------------------------------------------------------------

const praviFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = praviFetch;
});

type Zajeto = { url: string; telo: Record<string, unknown> };
function lazniFetch(telo: unknown, zajeto: Zajeto[]): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    zajeto.push({ url: String(url), telo: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
    return new Response(JSON.stringify(telo), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

const CUSTOM = { provider: "custom" as const, model: "qwen4-slovenski", key: "", naslov: "http://127.0.0.1:11434/v1" };

const POGOVOR: SporociloOrodja[] = [
  { vloga: "uporabnik", besedilo: "Poišči kraja." },
  { vloga: "asistent", klici: [{ id: "k1", ime: "poisci_kraj", argumenti: { posta: "1000" } }, { id: "k2", ime: "poisci_kraj", argumenti: { posta: "2000" } }] },
  { vloga: "orodje", id: "k2", ime: "poisci_kraj", rezultat: "Maribor" },
  { vloga: "orodje", id: "k1", ime: "poisci_kraj", rezultat: "Ljubljana" },
];

describe("providers: dodatna polja in vrstni red rezultatov za lasten streznik", () => {
  it("custom: extraBody in chatTemplateKwargs gresta v zahtevek, zascitena polja ne", () => {
    const { url, init } = providerRequestZOrodji(CUSTOM, [{ vloga: "uporabnik", besedilo: "Živjo" }], ORODJA, {
      extraBody: { reasoning_effort: "off", model: "podtaknjen", stream: true },
      chatTemplateKwargs: { enable_thinking: false },
    });
    const telo = JSON.parse(String(init.body)) as Record<string, unknown>;
    assert.equal(url, "http://127.0.0.1:11434/v1/chat/completions");
    assert.equal(telo.reasoning_effort, "off");
    assert.deepEqual(telo.chat_template_kwargs, { enable_thinking: false });
    assert.equal(telo.model, "qwen4-slovenski");
    assert.equal("stream" in telo, false);
  });

  it("brez dodatnih polj je zahtevek enak kot prej; drugi ponudniki dodatnih polj ne dobijo", () => {
    const brez = JSON.parse(String(providerRequestZOrodji(CUSTOM, POGOVOR, ORODJA).init.body)) as Record<string, unknown>;
    assert.equal("reasoning_effort" in brez, false);
    assert.equal("chat_template_kwargs" in brez, false);
    const openai = JSON.parse(
      String(providerRequestZOrodji({ provider: "openai", model: "gpt-5", key: "k-test" }, POGOVOR, ORODJA, { extraBody: { reasoning_effort: "off" }, chatTemplateKwargs: { a: 1 } }).init.body),
    ) as Record<string, unknown>;
    assert.equal("reasoning_effort" in openai, false);
    assert.equal("chat_template_kwargs" in openai, false);
  });

  it("rezultati orodij gredo v vrstnem redu tool_calls (po tool_call_id)", () => {
    for (const ponudnik of [CUSTOM, { provider: "openai" as const, model: "gpt-5", key: "k-test" }]) {
      const telo = JSON.parse(String(providerRequestZOrodji(ponudnik, POGOVOR, ORODJA).init.body)) as { messages: Array<{ role: string; tool_call_id?: string }> };
      assert.deepEqual(telo.messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id), ["k1", "k2"]);
    }
  });
});

describe("providers: nadomestna pot XML <tool_call> pri lastnem strezniku", () => {
  const odgovor = (message: Record<string, unknown>, finish = "stop") => ({ choices: [{ message: { role: "assistant", ...message }, finish_reason: finish }] });

  it("custom: XML klic v besedilu brez strukturiranih tool_calls postane pravi klic; »1000« ostane niz", async () => {
    globalThis.fetch = lazniFetch(odgovor({ content: "Pogledam.\n" + xml("poisci_kraj", { posta: "1000", drzava: "Slovenija" }) }), []);
    const r = await callProviderZOrodji(CUSTOM, [{ vloga: "uporabnik", besedilo: "Kje je 1000?" }], ORODJA);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.klici.length, 1);
    assert.equal(r.klici[0]!.ime, "poisci_kraj");
    assert.deepEqual(r.klici[0]!.argumenti, { posta: "1000", drzava: "Slovenija" });
    assert.equal(r.besedilo, "Pogledam.");
    assert.equal(r.razlogKonca, "orodje");
  });

  it("custom: prazen seznam tool_calls in dva XML klica", async () => {
    globalThis.fetch = lazniFetch(odgovor({ content: xml("poisci_kraj", { posta: "75001" }) + "\n" + xml("nastavi", { vklop: "false" }), tool_calls: [] }, "tool_calls"), []);
    const r = await callProviderZOrodji(CUSTOM, [{ vloga: "uporabnik", besedilo: "x" }], ORODJA);
    assert.equal(r.ok && r.klici.length, 2);
    if (r.ok) assert.deepEqual(r.klici.map((k) => k.argumenti), [{ posta: "75001" }, { vklop: false }]);
  });

  it("strukturirani tool_calls imajo prednost; XML v besedilu jih ne spremeni", async () => {
    globalThis.fetch = lazniFetch(
      odgovor(
        {
          content: xml("poisci_kraj", { posta: "9999" }),
          tool_calls: [{ id: "s1", type: "function", function: { name: "poisci_kraj", arguments: '{"posta":"1000"}' } }],
        },
        "tool_calls",
      ),
      [],
    );
    const r = await callProviderZOrodji(CUSTOM, [{ vloga: "uporabnik", besedilo: "x" }], ORODJA);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.deepEqual(r.klici, [{ id: "s1", ime: "poisci_kraj", argumenti: { posta: "1000" } }]);
  });

  it("JSON zapis v <tool_call>, neznano orodje, blok kode ali odrezan odgovor ostanejo besedilo (obstojeca obravnava)", async () => {
    for (const [vsebina, finish] of [
      ['<tool_call>\n{"name":"poisci_kraj","arguments":{"posta":"1000"}}\n</tool_call>', "stop"],
      [xml("neznano", { a: "1" }), "stop"],
      ["Primer:\n" + OGRAJA + "xml\n" + xml("poisci_kraj", { posta: "1000" }) + "\n" + OGRAJA, "stop"],
      [xml("poisci_kraj", { posta: "1000" }), "length"],
    ] as const) {
      globalThis.fetch = lazniFetch(odgovor({ content: vsebina }, finish), []);
      const r = await callProviderZOrodji(CUSTOM, [{ vloga: "uporabnik", besedilo: "x" }], ORODJA);
      assert.equal(r.ok, true);
      if (!r.ok) continue;
      assert.deepEqual(r.klici, [], vsebina);
      assert.equal(r.besedilo, vsebina.trim());
    }
  });

  it("drugi OpenAI-zdruzljivi ponudniki (OpenAI, OpenRouter) XML klica ne pretvorijo", async () => {
    for (const ponudnik of [
      { provider: "openai" as const, model: "gpt-5", key: "k-test" },
      { provider: "openrouter" as const, model: "qwen/qwen3", key: "k-test" },
    ]) {
      const vsebina = xml("poisci_kraj", { posta: "1000" });
      globalThis.fetch = lazniFetch(odgovor({ content: vsebina }), []);
      const r = await callProviderZOrodji(ponudnik, [{ vloga: "uporabnik", besedilo: "x" }], ORODJA);
      assert.equal(r.ok, true);
      if (!r.ok) continue;
      assert.deepEqual(r.klici, []);
      assert.equal(r.besedilo, vsebina);
    }
  });
});
