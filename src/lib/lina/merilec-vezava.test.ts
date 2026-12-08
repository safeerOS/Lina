/**
 * Točka 15: vrstica merilca (merilec-naloge.ts) po vsakem obratu v tem, kar model vidi; privzeto vklopljeno, stikalo za izklop.
 * Zgodovina naloge (stanje na disku) vrstice nima. Brez omrežja: lažni model.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { nastaviMerilec, ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import type { SporociloOrodja } from "./providers.ts";

const beri: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "beri", opis: "beri", parametri: { type: "object", properties: { q: { type: "string" } } } }, izvedi: async () => ({ ok: true, rezultat: "vsebina a.ts" }) };
const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;

async function tek(vklop?: boolean): Promise<{ vhodi: SporociloOrodja[][]; sporocila: SporociloOrodja[] }> {
  const root = await mkdtemp(path.join(tmpdir(), "lina-merilec-"));
  if (vklop !== undefined) await nastaviMerilec(vklop, root);
  const vhodi: SporociloOrodja[][] = [];
  let i = 0;
  const f: KlicModela = async (s) => {
    vhodi.push(s.map((x) => ({ ...x })));
    return i++ < 2
      ? { ok: true, besedilo: "", klici: [{ id: `k${i}`, ime: "beri", argumenti: { q: "a.ts" } }], usage: null, razlogKonca: "orodje" }
      : { ok: true, besedilo: "Koncano z dokazom.", klici: [], usage: null, razlogKonca: "konec" };
  };
  const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: f });
  const s = await o.teci((await o.nova({ cilj: "Preberi a.ts." })).id);
  assert.equal(s.faza, "koncano");
  return { vhodi, sporocila: s.sporocila };
}

const besedilo = (m: SporociloOrodja | undefined) => (m?.vloga === "orodje" ? String(m.rezultat) : m?.vloga === "uporabnik" ? m.besedilo : "");

describe("točka 15: merilec v zanki orkestratorja", () => {
  it("privzeto: od drugega obrata naprej je zadnje sporočilo modela opremljeno z vrstico merilca; zgodovina naloge je brez nje", async () => {
    const { vhodi, sporocila } = await tek();
    assert.equal(vhodi.length, 3);
    assert.doesNotMatch(JSON.stringify(vhodi[0]), /\[merilec\]/, "prvi obrat je brez merilca");
    assert.match(besedilo(vhodi[1]!.at(-1)), /\n\n\[merilec\] korak 2 · kontekst ≈\d+ žetonov · poraba \S+\/400K žetonov · čas 0 min\/45 min$/);
    assert.match(besedilo(vhodi[2]!.at(-1)), /\[merilec\] korak 3 /);
    // samo zadnje sporočilo nosi vrstico (predpona za predpomnjenje ostane enaka)
    assert.equal(JSON.stringify(vhodi[2]).match(/\[merilec\]/g)?.length, 1);
    assert.doesNotMatch(JSON.stringify(sporocila), /\[merilec\]/);
  });

  it("stikalo izklopljeno: model vrstice ne vidi", async () => {
    const { vhodi } = await tek(false);
    assert.equal(vhodi.length, 3);
    assert.doesNotMatch(JSON.stringify(vhodi), /\[merilec\]/);
  });
});
