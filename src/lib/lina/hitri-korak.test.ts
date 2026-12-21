/**
 * F5 hitri odlocevalni model koraka (hitri-korak.ts): odlocitve usmerjanja in to, da potrditve in vrata ostanejo enaka, ko korak
 * predlaga hitri model. Brez omrezja: lazni modeli.
 */
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { NASTAVITVE_IZBIRE, nastaviPonovitevZaPreizkus } from "./izbira-mozganov.server.ts";
import { saveBrain } from "./keys.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { ALIAS_LOKALNIH, nastaviMocLokalnih, type Kandidat } from "./izbira-mozganov.ts";
import { hitriModelKoraka, jePreprostKorakZaslona, zHitrimKorakom } from "./hitri-korak.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { klicModelaProgramiranja, nastaviPraviloProgramiranja, ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import type { RezultatOrodij, SporociloOrodja } from "./providers.ts";

const naloge: Kandidat = { provider: "openai", model: "gpt-5" };
const lokalni: Kandidat = { provider: "custom", model: ALIAS_LOKALNIH };
const poceni: Kandidat = { provider: "openrouter", model: "qwen-7b" };
const drag: Kandidat = { provider: "grok", model: "grok-4-pro" };

const branje = (ime = "drevo_okna_racunalnika", napaka = false): SporociloOrodja[] => [
  { vloga: "uporabnik", besedilo: "Odpri nastavitve v Firefoxu." },
  { vloga: "asistent", klici: [{ id: "a", ime, argumenti: {} }] },
  { vloga: "orodje", id: "a", ime, rezultat: "#1 [gumb] »Meni«\n#2 [gumb] »Nastavitve«", ...(napaka ? { napaka: true } : {}) },
];

describe("F5: kdaj je korak preprost", () => {
  it("po branju drevesa okna, iskanju ali drevesu naprave da", () => {
    for (const ime of ["drevo_okna_racunalnika", "najdi_v_oknu_racunalnika", "element_na_tocki_okna", "drevo_zaslona_naprave"]) assert.equal(jePreprostKorakZaslona(branje(ime)), true, ime);
  });
  it("nacrtovanje: prvi korak in popravek lastnika ostaneta na modelu naloge", () => {
    assert.equal(jePreprostKorakZaslona([{ vloga: "uporabnik", besedilo: "Odpri Firefox." }]), false);
    assert.equal(jePreprostKorakZaslona([...branje(), { vloga: "uporabnik", besedilo: "Ne, raje Chromium." }]), false);
  });
  it("preverjanje: po dejanju, napaki, odlozenem izidu ali mesanem obratu ostane model naloge", () => {
    assert.equal(jePreprostKorakZaslona(branje("dejanje_v_oknu_racunalnika")), false);
    assert.equal(jePreprostKorakZaslona(branje("okno_v_ospredju_racunalnika")), false, "ime okna ni ostevilcen element");
    assert.equal(jePreprostKorakZaslona(branje("drevo_okna_racunalnika", true)), false);
    const odl = branje();
    odl[2] = { ...(odl[2] as Extract<SporociloOrodja, { vloga: "orodje" }>), odlozeno: true };
    assert.equal(jePreprostKorakZaslona(odl), false);
    const mesano: SporociloOrodja[] = [
      { vloga: "asistent", klici: [{ id: "a", ime: "drevo_okna_racunalnika", argumenti: {} }, { id: "b", ime: "beri_datoteko", argumenti: {} }] },
      { vloga: "orodje", id: "a", ime: "drevo_okna_racunalnika", rezultat: "#1" },
      { vloga: "orodje", id: "b", ime: "beri_datoteko", rezultat: "x" },
    ];
    assert.equal(jePreprostKorakZaslona(mesano), false);
    assert.equal(jePreprostKorakZaslona(mesano.slice(0, 2)), false, "manjka izid drugega klica");
  });
});

describe("F5: izbira hitrega modela", () => {
  it("lokalni model ima prednost, sicer najcenejsi", () => {
    assert.deepEqual(hitriModelKoraka(branje(), [naloge, poceni, lokalni], naloge), lokalni);
    assert.deepEqual(hitriModelKoraka(branje(), [drag, naloge, poceni], naloge), poceni);
    // tudi pred enako poceni (cena 0) brezplacnim modelom v oblaku, ko je lokalni izmerjen kot mocnejsi
    nastaviMocLokalnih(3);
    try {
      assert.deepEqual(hitriModelKoraka(branje(), [{ provider: "openrouter", model: "x/y:free" }, lokalni], naloge), lokalni);
    } finally { nastaviMocLokalnih(null); }
  });
  it("ni preprost korak, ni cenejsega ali je isti model: model naloge", () => {
    assert.equal(hitriModelKoraka(branje("dejanje_v_oknu_racunalnika"), [naloge, lokalni], naloge), null);
    assert.equal(hitriModelKoraka(branje(), [naloge, drag], naloge), null);
    assert.equal(hitriModelKoraka(branje(), [drag], naloge), null, "modela naloge ni v nacrtu: drazji ga ne nadomesti");
    assert.equal(hitriModelKoraka(branje(), [poceni], poceni), null);
    assert.equal(hitriModelKoraka(branje(), [], naloge), null);
  });
  it("naloga na lastnem strezniku (custom) nikoli ne gre v oblak, samo na drug lokalni model", () => {
    const lasten: Kandidat = { provider: "custom", model: "moj-velik-model" };
    const oblak: Kandidat = { provider: "openai", model: "gpt-5-nano" }; // cenejsi od neznanega modela
    assert.equal(hitriModelKoraka(branje(), [lasten, oblak, poceni], lasten), null);
    assert.equal(hitriModelKoraka(branje(), [oblak, poceni], lasten), null);
    assert.deepEqual(hitriModelKoraka(branje(), [oblak, lasten, lokalni], lasten), lokalni);
    assert.equal(hitriModelKoraka(branje(), [oblak, lokalni], lokalni), null);
  });
  it("Gemini/Vertex se ne mesata z drugimi (podpisi razmisljanja)", () => {
    assert.equal(hitriModelKoraka(branje(), [lokalni], { provider: "gemini", model: "gemini-3-pro" }), null);
    assert.equal(hitriModelKoraka(branje(), [{ provider: "vertex", model: "gemini-3-flash-lite" }], naloge), null);
  });
});

const ok = (besedilo: string, klici: Array<{ id: string; ime: string; argumenti: Record<string, unknown> }> = []): RezultatOrodij =>
  ({ ok: true, besedilo, klici, usage: { vhod: 1, izhod: 1 } as never, razlogKonca: klici.length ? "orodje" : "konec" });

describe("F5: ovoj klica", () => {
  it("brez izbire klice samo glavni; z izbiro hitri; neveljaven ali neuspel hitri pade na glavni z zavrzeno porabo", async () => {
    const klici: string[] = [];
    const glavni: KlicModela = async () => (klici.push("glavni"), ok("g"));
    const hitri = (r: RezultatOrodij) => async () => (klici.push("hitri"), r);
    assert.equal((await zHitrimKorakom(glavni, async () => null, hitri(ok("h")))([], [], {}) as { besedilo: string }).besedilo, "g");
    assert.equal((await zHitrimKorakom(glavni, async () => lokalni, hitri(ok("h")))([], [], {}) as { besedilo: string }).besedilo, "h");
    const nev = { ...ok("h"), razlogKonca: "neveljaven-klic" } as RezultatOrodij;
    const r = await zHitrimKorakom(glavni, async () => lokalni, hitri(nev))([], [], {});
    assert.equal((r as { besedilo: string }).besedilo, "g");
    assert.equal(r.zavrzeno?.length, 1);
    assert.equal((await zHitrimKorakom(glavni, async () => lokalni, hitri({ ok: false, sporocilo: "503" }))([], [], {}) as { besedilo: string }).besedilo, "g");
    assert.equal((await zHitrimKorakom(glavni, async () => { throw new Error("disk"); }, hitri(ok("h")))([], [], {}) as { besedilo: string }).besedilo, "g");
    assert.deepEqual(klici, ["glavni", "hitri", "hitri", "glavni", "hitri", "glavni", "glavni"]);
  });

  it("ustavljena naloga in dnevna meja: modela naloge ne poklice; zasebno-vprasaj in druge napake da", async () => {
    let glavnih = 0;
    const glavni: KlicModela = async () => (glavnih++, ok("g"));
    const tek = (r: RezultatOrodij, signal?: AbortSignal) => zHitrimKorakom(glavni, async () => lokalni, async () => r)([], [], { signal });
    const prekinjen: RezultatOrodij = { ok: false, sporocilo: "prekinjeno" };
    const meja: RezultatOrodij = { ok: false, sporocilo: "meja", vzrok: "meja-porabe" };
    assert.equal(await tek(prekinjen, AbortSignal.abort()), prekinjen);
    assert.equal(glavnih, 0, "po ustavitvi ni drugega klica");
    assert.equal(await tek(meja), meja);
    assert.equal(glavnih, 0, "po dnevni meji ni drugega klica");
    assert.equal((await tek({ ok: false, sporocilo: "?", vzrok: "zasebno-vprasaj", ponudnik: "openai" })).ok, true);
    assert.equal((await tek(prekinjen, new AbortController().signal)).ok, true);
    assert.equal(glavnih, 2);
  });

  it("potrditev ostane: dejanje, ki ga predlaga hitri model, caka lastnika", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-hitri-"));
    let izvedeno = false;
    const drevo: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "drevo_okna_racunalnika", opis: "d", parametri: { type: "object", properties: {} } }, izvedi: async () => ({ ok: true, rezultat: "#1 [gumb] »Nastavitve«" }) };
    const dejanje: OrodjeOrkestratorja = { razred: "pisanje", potrditev: true, definicija: { ime: "dejanje_v_oknu_racunalnika", opis: "d", parametri: { type: "object", properties: { id: { type: "string" } } } }, izvedi: async () => ((izvedeno = true), { ok: true, rezultat: "klik" }) };
    const kdo: string[] = [];
    const glavni: KlicModela = async () => (kdo.push("glavni"), ok("", [{ id: "d1", ime: "drevo_okna_racunalnika", argumenti: {} }]));
    const km = zHitrimKorakom(glavni, async (s) => hitriModelKoraka(s, [naloge, lokalni], naloge), async () => (kdo.push("hitri"), ok("", [{ id: "k1", ime: "dejanje_v_oknu_racunalnika", argumenti: { id: "1" } }])));
    const o = ustvariOrkestrator(root, { oceni: null, ucenje: null, imaGeslo: async () => true, orodja: [drevo, dejanje], klicModela: km });
    const s = await o.teci((await o.nova({ cilj: "Odpri nastavitve v oknu." })).id);
    // nacrt na modelu naloge, korak po drevesu na hitrem, po odlozenem dejanju (preverjanje) spet model naloge
    assert.deepEqual(kdo.slice(0, 3), ["glavni", "hitri", "glavni"]);
    const izid = s.sporocila.find((m) => m.vloga === "orodje" && m.ime === "dejanje_v_oknu_racunalnika");
    assert.equal(izid?.vloga === "orodje" && izid.odlozeno, true, "dejanje hitrega modela caka lastnikovo potrditev");
    assert.equal(izvedeno, false, "brez potrditve dejanje ni izvedeno");
  });
});

describe("F5: vezava v pravi klic modela orkestratorja (nadomestni fetch, izmisljena kljuca)", () => {
  it("nacrt -> model naloge, korak po drevesu -> hitri, po dejanju -> model naloge; izklop: vedno model naloge", async () => {
    const pravi = globalThis.fetch;
    const staro = process.env.LINA_DATA;
    const root = await mkdtemp(path.join(tmpdir(), "lina-hitri-vezava-"));
    process.env.LINA_DATA = root;
    nastaviToplePovezave(false);
    nastaviOgrevanjeZaPreizkus(async () => {});
    nastaviPonovitevZaPreizkus(0);
    const modeli: string[] = [];
    let telesa = "";
    let motnje = 0;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(url instanceof Request ? url.url : url));
      assert.ok(["openrouter.ai", "api.openai.com"].includes(u.hostname), u.hostname);
      telesa += String(init?.body);
      modeli.push(u.hostname);
      if (motnje > 0 && motnje--) return Response.json({ error: { message: "zaseden" } }, { status: 503 });
      return Response.json({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 800, completion_tokens: 10 } });
    }) as typeof fetch;
    try {
      const token = await setupOwner("geslo-test-1234", root);
      await saveBrain({ provider: "openai", model: "gpt-5-nano", key: "sk-izmisljen-kljuc-hitri-000001" }, token, root);
      await saveBrain({ provider: "openrouter", model: "anthropic/claude-sonnet-4", key: "sk-or-v1-izmisljen-kljuc-hitri1" }, token, root);
      await writeFile(path.join(root, NASTAVITVE_IZBIRE), JSON.stringify({ samodejno: true, prvi: {} }));
      const teci = async () => {
        modeli.length = 0;
        const km = await klicModelaProgramiranja(root);
        for (const s of [branje().slice(0, 1), branje(), branje("dejanje_v_oknu_racunalnika")]) assert.equal((await km(s, [], {})).ok, true);
        return [...modeli];
      };
      assert.deepEqual(await teci(), ["openrouter.ai", "api.openai.com", "openrouter.ai"]);
      assert.equal(await nastaviPraviloProgramiranja("hitriKoraki", false, root), false);
      assert.deepEqual(await teci(), ["openrouter.ai", "openrouter.ai", "openrouter.ai"]);
      // skrivnost v zgodovini je zakrita tudi na poti do hitrega modela
      assert.equal(await nastaviPraviloProgramiranja("hitriKoraki", true, root), true);
      const skrivnost = "sk-or-v1-" + "a1b2c3d4".repeat(8);
      telesa = "";
      const km = await klicModelaProgramiranja(root);
      await km(branje().slice(0, 1), [], {});
      const z = branje();
      z[2] = { vloga: "orodje", id: "a", ime: "drevo_okna_racunalnika", rezultat: `#1 ${skrivnost}` };
      modeli.length = 0;
      await km(z, [], {});
      assert.deepEqual(modeli, ["api.openai.com"]);
      assert.equal(telesa.includes(skrivnost), false);
      // kratka motnja: hitri model pade, model naloge dobi kratko ponovitev (ista zahteva); brez dovoljenja ponovitve je ni
      for (const [dovoli, pricakovano] of [[true, ["api.openai.com", "openrouter.ai", "openrouter.ai"]], [false, ["api.openai.com", "openrouter.ai"]]] as const) {
        motnje = 2;
        modeli.length = 0;
        const poskusi: number[] = [];
        const r = await km(branje(), [], { predPonovitvijo: async (_n, p) => (poskusi.push(p), dovoli) });
        assert.deepEqual([modeli, poskusi, r.ok], [pricakovano, [0], dovoli]);
      }
    } finally {
      globalThis.fetch = pravi;
      nastaviOgrevanjeZaPreizkus(null);
      nastaviPonovitevZaPreizkus(null);
      if (staro === undefined) delete process.env.LINA_DATA; else process.env.LINA_DATA = staro;
    }
  });
});
