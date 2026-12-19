/**
 * Muse Glimmer (lastnik 19. 12. 2026, telefon): pogovor nima spleta, model pa je napisal »Preverila sem podatke …
 * (vir: dev.meta.ai, artificialanalysis.ai)« in priporocil zamenjavo modela iz stevilk, ki so pripadale drugemu modelu.
 * Koda trditev o preverjanju in izmisljene vire odstrani in pove, da podatki niso preverjeni.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { brezIzmisljenegaSpleta } from "./trditve-dejanj.ts";

const GLIMMER =
  "Ta model je resnično vznemirljiv in bi lahko bil ključen za najin **SafeerOS**. Preverila sem podatke in Muse Glimmer 1.5-30B ni le malenkost boljši, ampak v agentnih nalogah dobesedno pomete s konkurenco (vir: dev.meta.ai, artificialanalysis.ai).\n\n" +
  "*   **Izjemna učinkovitost:** Čeprav je model manjši (30B), doseže rezultat 34 na AA indeksu.\n\n" +
  "**Moj predlog:** Ker je model gost, bo deloval hitro – nekateri poročajo o hitrostih nad 120 t/s (vir: reddit.com/r/LocalLLaMA).";

describe("pogovor brez spleta: izmisljeno preverjanje virov", () => {
  it("odgovor o Glimmerju: brez »Preverila sem podatke«, brez »(vir: …)«, z opombo", () => {
    const r = brezIzmisljenegaSpleta(GLIMMER, "sl");
    assert.equal(r.spremenjeno, true);
    assert.doesNotMatch(r.besedilo, /Preverila sem podatke/);
    assert.doesNotMatch(r.besedilo, /\(vir:/);
    assert.match(r.besedilo, /Izjemna učinkovitost/);
    assert.match(r.besedilo, /Opomba Line: .*nisem preverila/);
  });

  it("odgovor brez trditve o spletu ostane nespremenjen", () => {
    const b = "Qwen4 je MoE s 3B aktivnih parametrov, zato na 16 GB kartici teče hitro. Ali naj pripravim primerjavo?";
    assert.deepEqual(brezIzmisljenegaSpleta(b, "sl"), { besedilo: b, spremenjeno: false });
  });

  it("posteno preverjanje lastnikovih podatkov ostane (brez spleta in brez navedenega vira)", () => {
    const b = "Preverila sem tvoje podatke in vsota se ne ujema. Našla sem rezultate v tvojem sporočilu.";
    assert.deepEqual(brezIzmisljenegaSpleta(b, "sl"), { besedilo: b, spremenjeno: false });
  });

  it("vecvrsticna oznaka [[…]] (osnutek) ostane nedotaknjena", () => {
    const b = "Na spletu sem preverila ceno.\n[[posta: komu\nTelo pisma (vir: ponudba.pdf)\n]]";
    const r = brezIzmisljenegaSpleta(b, "sl");
    assert.match(r.besedilo, /Telo pisma \(vir: ponudba\.pdf\)/);
    assert.doesNotMatch(r.besedilo, /Na spletu sem/);
  });

  it("ce ostane samo opomba, se ne zacne s praznimi vrsticami", () => {
    const r = brezIzmisljenegaSpleta("Na spletu sem preverila vse vire.", "sl");
    assert.match(r.besedilo, /^\(Opomba Line/);
  });

  it("anglesko: »I've checked the sources« in (source: …)", () => {
    const r = brezIzmisljenegaSpleta("I've checked the sources and it is faster (source: example.com). It has 30B parameters.", "en");
    assert.equal(r.spremenjeno, true);
    assert.doesNotMatch(r.besedilo, /checked the sources|\(source:/);
    assert.match(r.besedilo, /30B parameters/);
    assert.match(r.besedilo, /Lina's note/);
  });

  it("pogovor odgovor modela poslje skozi varovalo", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("./asistent-pogovor.server.ts", import.meta.url), "utf8");
    assert.match(src, /if \(!podatekVOknu\) cisto = brezIzmisljenegaSpleta\(cisto, jezik\)/);
  });
});
