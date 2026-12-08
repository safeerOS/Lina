/**
 * Slab klic orodja ne konca naloge (ideja: OpenWorker, MIT, coworker/engine.py): nerazclenljivi ali odrezani argumenti in klic orodja,
 * puscen kot besedilo. Nadomestni model vraca SUROV odgovor ponudnika skozi pravi razclenjevalnik. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";
import { jePuscenKlicOrodja, type OrodjeOrkestratorja } from "./orkestrator.ts";
import { NAJVEC_ISTIH_NAPAK, ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import { razberiOdgovorZOrodji, type RezultatOrodij, type SporociloOrodja } from "./providers.ts";

/** Zacasna mapa; ciscenje je registrirano takoj po nastanku (tudi ob padcu preizkusa). */
const mapa = async (t: TestContext) => {
  const d = await mkdtemp(path.join(tmpdir(), "lina-slab-klic-"));
  t.after(() => rm(d, { recursive: true, force: true }));
  return d;
};
const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;
const SKRIVNI_DEL = "odrezana-vsebina-7731";

/** Surov odgovor OpenAI-zdruzljivega ponudnika z enim klicem orodja. */
const surovo = (argumenti: string, finish: string, ime = "beri"): RezultatOrodij =>
  razberiOdgovorZOrodji("openai", JSON.stringify({
    choices: [{ message: { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: ime, arguments: argumenti } }] }, finish_reason: finish }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  }));
const besedilo = (b: string): RezultatOrodij => ({ ok: true, besedilo: b, klici: [], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "konec" });

function scenarij(koraki: RezultatOrodij[]) {
  const vhodi: SporociloOrodja[][] = [];
  let i = 0;
  const f: KlicModela = async (s) => {
    vhodi.push(s.map((x) => ({ ...x })) as SporociloOrodja[]);
    return koraki[Math.min(i++, koraki.length - 1)]!;
  };
  return { f, vhodi, stevilo: () => i };
}

function beriOrodje(prebrano: string[]): OrodjeOrkestratorja {
  return {
    razred: "branje",
    definicija: { ime: "beri", opis: "beri", parametri: { type: "object", properties: { pot: { type: "string" } } } },
    izvedi: async (a) => (prebrano.push(String(a.pot)), { ok: true, rezultat: `vsebina ${a.pot}` }),
  };
}

describe("razclenjevalnik: neveljavni argumenti klica orodja", () => {
  it("odrezani argumenti (finish_reason length) so razlog »dolzina« brez klicev, ne napaka", () => {
    const r = surovo(`{"pot":"${SKRIVNI_DEL}`, "length");
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.razlogKonca, "dolzina");
      assert.deepEqual(r.klici, []);
    }
  });

  it("nerazclenljivi argumenti brez odreza so razlog »neveljaven-klic« z imenom orodja in brez surovih argumentov", () => {
    for (const arg of [`{"pot": ${SKRIVNI_DEL}}`, "", `["${SKRIVNI_DEL}"]`]) {
      const r = surovo(arg, "tool_calls");
      assert.equal(r.ok, true, arg);
      if (!r.ok) continue;
      assert.equal(r.razlogKonca, "neveljaven-klic");
      assert.deepEqual(r.klici, []);
      assert.equal(r.neveljavenKlic?.ime, "beri");
      assert.ok(r.neveljavenKlic?.napaka);
      assert.equal(JSON.stringify(r).includes(SKRIVNI_DEL), false);
    }
  });

  it("varnostni filter (content_filter) s pokvarjenimi argumenti ostane »varnost«; odrez ostane »dolzina«", () => {
    const v = surovo(`{"pot": ${SKRIVNI_DEL}`, "content_filter");
    assert.ok(v.ok);
    if (v.ok) {
      assert.equal(v.razlogKonca, "varnost");
      assert.deepEqual(v.klici, []);
      assert.equal(v.neveljavenKlic, undefined);
    }
    const d = surovo(`{"pot": ${SKRIVNI_DEL}`, "length");
    assert.ok(d.ok && d.razlogKonca === "dolzina");
  });

  it("veljaven sosednji klic se ne izvede napol: ob enem neveljavnem ni nobenega klica", () => {
    const r = razberiOdgovorZOrodji("openai", JSON.stringify({
      choices: [{ message: { tool_calls: [
        { id: "a", function: { name: "beri", arguments: `{"pot":"a"}` } },
        { id: "b", function: { name: "pisi", arguments: `{"pot":` } },
      ] }, finish_reason: "tool_calls" }],
    }));
    assert.ok(r.ok);
    if (r.ok) {
      assert.deepEqual(r.klici, []);
      assert.equal(r.neveljavenKlic?.ime, "pisi");
    }
  });
});

describe("orkestrator: slab klic orodja ne konca naloge", () => {
  for (const [opis, finish, vzorec] of [
    ["odrezani argumenti (length)", "length", /odrezan/i],
    ["nerazclenljivi argumenti", "tool_calls", /beri[\s\S]*deklariranimi parametri/],
  ] as const) {
    it(`${opis}: model dobi opomnik, naslednji veljaven klic se izvede, naloga konca »koncano«`, async (t) => {
      const root = await mapa(t);
      const prebrano: string[] = [];
      const m = scenarij([surovo(`{"pot":"${SKRIVNI_DEL}`, finish), surovo(`{"pot":"a"}`, "tool_calls"), besedilo("Koncano: a prebran.")]);
      const o = ustvariOrkestrator(root, { ...brez, klicModela: m.f, orodja: [beriOrodje(prebrano)] });
      const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
      assert.equal(s.faza, "koncano", `razlog: ${s.razlog}; odgovor: ${s.odgovor}`);
      assert.deepEqual(prebrano, ["a"]);
      assert.equal(s.koraki, 3, "vsak poskus steje kot korak");
      assert.match(m.vhodi[1]!.at(-1)!.vloga === "uporabnik" ? String((m.vhodi[1]!.at(-1) as { besedilo?: string }).besedilo) : "", vzorec);
      assert.equal(JSON.stringify(s).includes(SKRIVNI_DEL), false, "surovi argumenti ne gredo v stanje");
    });
  }

  it("nerazclenljivi argumenti zapored: po obstojeci meji istih napak se naloga ustavi z razlogom »ponovitev«", async (t) => {
    const root = await mapa(t);
    const m = scenarij([surovo("{ni json", "tool_calls")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m.f, orodja: [beriOrodje([])] });
    const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
    assert.equal(s.faza, "ustavljeno");
    assert.equal(s.razlog, "ponovitev");
    assert.equal(m.stevilo(), NAJVEC_ISTIH_NAPAK);
  });
});

describe("orkestrator: stevec slabih klicev in sporocilo ob ustavitvi", () => {
  const PUSCEN = `<tool_call>{"name":"beri","arguments":{"pot":"a"}}</tool_call>`;
  const slab = () => surovo("{ni json", "tool_calls");

  for (const [opis, koraki, zadnji] of [
    ["2x neveljaven klic + 1x besedilni", [slab(), slab(), besedilo(PUSCEN)], /zadnji[^.]*besedilo/i],
    ["2x besedilni + 1x neveljaven klic", [besedilo(PUSCEN), besedilo(PUSCEN), slab()], /zadnji[^.]*neveljaven klic orodja beri/i],
  ] as const) {
    it(`mesan niz (${opis}): sporocilo ne pripise zadnjega tipa vsem trem`, async (t) => {
      const root = await mapa(t);
      const m = scenarij([...koraki]);
      const o = ustvariOrkestrator(root, { ...brez, klicModela: m.f, orodja: [beriOrodje([])] });
      const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
      assert.equal(s.razlog, "ponovitev");
      assert.equal(m.stevilo(), NAJVEC_ISTIH_NAPAK);
      const stanje = JSON.stringify(s);
      assert.doesNotMatch(stanje, /-krat zapored (zapisal klic orodja kot besedilo|poslal neveljaven klic)/);
      assert.match(stanje, new RegExp(`${NAJVEC_ISTIH_NAPAK}-krat[^.]*slab klic orodja`));
      assert.match(stanje, zadnji);
    });
  }

  it("odrezan ali prazen odgovor stevca ne ponastavi (ponastavi ga samo veljaven odgovor): tretji slab klic ustavi nalogo", async (t) => {
    const root = await mapa(t);
    const m = scenarij([slab(), surovo(`{"pot":"a`, "length"), slab(), besedilo(""), slab(), besedilo("Koncano.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m.f, orodja: [beriOrodje([])] });
    const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
    assert.equal(s.razlog, "ponovitev");
    assert.equal(m.stevilo(), 5);
  });

  it("veljaven klic orodja stevec ponastavi: slab, slab, veljaven, slab, slab ne ustavi naloge", async (t) => {
    const root = await mapa(t);
    const m = scenarij([slab(), slab(), surovo(`{"pot":"a"}`, "tool_calls"), slab(), slab(), besedilo("Koncano: a prebran.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m.f, orodja: [beriOrodje([])] });
    const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
    assert.equal(s.faza, "koncano", `razlog: ${s.razlog}`);
  });
});

describe("jePuscenKlicOrodja", () => {
  it("oznake klica orodja zunaj blokov kode so zadetek", () => {
    for (const b of [
      `<tool_call>{"name":"beri","arguments":{"pot":"a"}}`,
      `Zdaj berem.\n<function=beri>{"pot":"a"}</function>`,
      `<invoke name="beri">\n<parameter name="pot">a</parameter>`,
      `<parameter=pot>a</parameter>`,
      "Razlaga:\n```\n<tool_call>primer</tool_call>\n```\nIn zdaj zares:\n  <TOOL_CALL>{\"name\":\"beri\"}",
      "Oznaka `<invoke >` je razlozena, klic pa sledi:\n<invoke name=\"beri\">",
    ]) assert.equal(jePuscenKlicOrodja(b), true, b);
  });

  it("oznaka v bloku kode ali brez oznake ni zadetek", () => {
    for (const b of [
      "Koncano: a prebran.",
      "Model klic zapise tako:\n```xml\n<tool_call>{\"name\":\"beri\"}</tool_call>\n```\nTo je vse.",
      "Oznaka `<tool_call>` in `<invoke name=\"x\">` sta del zapisa.",
      "Nezaprt blok:\n```\n<function=beri>",
      "Vrednost a < tool_call in funkcija invoke(parameter = 1).",
      "Model klic zapise z oznako <tool_call> in parametre z <parameter=ime>; to je samo opis zapisa.",
      "Primer:\n~~~xml\n<tool_call>{\"name\":\"beri\"}</tool_call>\n<invoke name=\"x\">\n~~~\nKonec.",
      "Nezaprt blok:\n~~~\n<function=beri>",
      "`koda` <invoke name=\"x\"> za kodo v isti vrstici ni zacetek vrstice.",
      "",
    ]) assert.equal(jePuscenKlicOrodja(b), false, b);
  });

  it("ograja z zamikom 4+ (blok kode v gnezdenem seznamu) je blok kode: primer oznake v njem ni puscen klic", () => {
    const b = "1. Korak\n   - primer:\n\n     ```xml\n     <tool_call>{}</tool_call>\n     ```\n\nKonec.";
    assert.equal(jePuscenKlicOrodja(b), false, b);
    // zunaj bloka je zamaknjena oznaka se vedno zadetek
    assert.equal(jePuscenKlicOrodja("Besedilo\n     <tool_call>{}</tool_call>"), true);
  });

  it("krajsa ograja ne zapre daljse; ograja sredi vrstice proze ne odpre bloka", () => {
    // blok s stirimi znaki, v njem vrstica s tremi: oznaka je se vedno v bloku
    for (const b of [
      "Primer:\n````\n```\n<tool_call>{}</tool_call>\n```\n````\nKonec.",
      "~~~~\n~~~\n<invoke name=\"x\">\n~~~~",
      "~~~\n```\n<function=beri>\n~~~",
      "Nezaprt daljsi blok:\n````\n```\n<function=beri>",
      "   ```\n<tool_call>{}\n   ```",
      "Primer (CRLF):\r\n```\r\n<tool_call>{}</tool_call>\r\n```\r\nKonec.",
    ]) assert.equal(jePuscenKlicOrodja(b), false, b);
    for (const b of [
      // daljsi blok je pravilno zaprt, klic za njim je puscen
      "````\n```\n````\n<tool_call>{\"name\":\"beri\"}",
      "Ograjo ``` uporabi za kodo.\n<tool_call>{\"name\":\"beri\"}",
      "Znak ~~~ sredi stavka ni ograja.\n<invoke name=\"beri\">",
      // ograja z drugim znakom bloka ne zapre in ne odpre novega
      "```\nkoda\n```\n<function=beri>{}",
    ]) assert.equal(jePuscenKlicOrodja(b), true, b);
  });
});

describe("orkestrator: klic orodja, puscen kot besedilo, ni koncni odgovor", () => {
  const PUSCEN = `<tool_call>{"name":"beri","arguments":{"pot":"a"}}</tool_call>`;

  it("model dobi prosnjo za pravi klic; po pravem klicu naloga konca »koncano« brez puscenega besedila", async (t) => {
    const root = await mapa(t);
    const prebrano: string[] = [];
    const m = scenarij([besedilo(PUSCEN), surovo(`{"pot":"a"}`, "tool_calls"), besedilo("Koncano: a prebran.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m.f, orodja: [beriOrodje(prebrano)] });
    const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
    assert.equal(s.faza, "koncano");
    assert.equal(s.odgovor, "Koncano: a prebran.");
    assert.deepEqual(prebrano, ["a"]);
    assert.match(String((m.vhodi[1]!.at(-1) as { besedilo?: string }).besedilo), /pravi klic orodja/);
  });

  it("model vztraja: naloga se ustavi (»ponovitev«), ni »koncano« in pusceno besedilo ni odgovor", async (t) => {
    const root = await mapa(t);
    const m = scenarij([besedilo(PUSCEN)]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m.f, orodja: [beriOrodje([])] });
    const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
    assert.notEqual(s.faza, "koncano");
    assert.equal(s.razlog, "ponovitev");
    assert.equal(String(s.odgovor ?? "").includes("<tool_call"), false);
    assert.equal(m.stevilo(), NAJVEC_ISTIH_NAPAK);
  });

  it("razlaga oznak v bloku kode je veljaven koncni odgovor", async (t) => {
    const root = await mapa(t);
    const odgovor = "Koncano. Zapis klica:\n```\n<tool_call>{}</tool_call>\n```";
    const o = ustvariOrkestrator(root, { ...brez, klicModela: scenarij([besedilo(odgovor)]).f, orodja: [beriOrodje([])] });
    const s = await o.teci((await o.nova({ cilj: "Razlozi zapis." })).id);
    assert.equal(s.faza, "koncano");
    assert.equal(s.odgovor, odgovor);
  });
});
