/**
 * Naloga 53 (tocka 4): izid kode samo iz izvajanja. Koncno porocilo naloge s kodo: trditev »koda vrne / izpise X« brez X v izpisu
 * zazeni_preizkuse ali kernel_ukaz iz iste naloge dobi oznako NEPREVERJENO. Branje datotek, splet in besedilo modela niso dokaz.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";

const OZNAKA = "[NEPREVERJENO: ni izpisa iz teka v tej nalogi]";
const usage = { vhod: 1, izhod: 1, predpomnjeni: 0 };
const orodje = (ime: string, rezultat: string): OrodjeOrkestratorja =>
  ({ razred: "branje", definicija: { ime, opis: ime, parametri: { type: "object", properties: { mapa: { type: "string" }, pot: { type: "string" } } } }, izvedi: async () => ({ ok: true, rezultat }) });

/** Naloga: model poklice podana orodja po vrsti, nato koncni odgovor. */
async function potek(cilj: string, klici: Array<{ ime: string; argumenti: Record<string, unknown> }>, orodja: OrodjeOrkestratorja[], koncni: string) {
  const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
  const root = await mkdtemp(path.join(os.tmpdir(), "lina-n53-izid-"));
  let i = 0;
  const o = ustvariOrkestrator(root, {
    oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, orodja,
    klicModela: async () => {
      const k = klici[i++];
      return k
        ? { ok: true, besedilo: "", klici: [{ id: `x${i}`, ime: k.ime, argumenti: k.argumenti }], usage, razlogKonca: "orodje" }
        : { ok: true, besedilo: koncni, klici: [], usage, razlogKonca: "konec" };
    },
  });
  const n = await o.nova({ cilj });
  return o.teci(n.id);
}

describe("naloga 53 (tocka 4): izid kode samo iz izvajanja", () => {
  it("trditev brez izpisa iz teka dobi NEPREVERJENO, trditev z izpisom ostane; branje datoteke ni dokaz", async () => {
    const s = await potek(
      "Napiši funkcijo vsota in program pozdrav.",
      [{ ime: "preberi_datoteko", argumenti: { pot: "README.md" } }, { ime: "zazeni_preizkuse", argumenti: { mapa: "/x" } }],
      [orodje("preberi_datoteko", "Program izpise Pozdrav (README)."), orodje("zazeni_preizkuse", "Preizkusi uspesno opravljeni (koda 0):\nvsota([1,2,3]) = 6\n")],
      "Funkcija vsota([1, 2, 3]) vrne 6. Program izpise `Pozdrav`.",
    );
    assert.equal(s.faza, "koncano");
    assert.equal(s.odgovor, `Funkcija vsota([1, 2, 3]) vrne 6. Program izpise \`Pozdrav\`. ${OZNAKA}`);
  });

  it("kontrola: naloga brez kode - porocilo ostane nespremenjeno", async () => {
    const s = await potek("Kupi kruh in mleko.", [], [], "Trgovina vrne denar za mleko.");
    assert.equal(s.odgovor, "Trgovina vrne denar za mleko.");
  });

  it("cista funkcija: meja besede, sestavljena vrednost, ovojnica podatka, vec trditev v vrstici", async () => {
    const m = (await import("./orkestrator.ts")) as unknown as { oznaciNepreverjeneIzide?: (o: string, i: string[]) => string };
    assert.ok(m.oznaciNepreverjeneIzide, "izvoz obstaja");
    const f = m.oznaciNepreverjeneIzide;
    assert.equal(f("Funkcija vrne 3.", ["ok 13 v3"]), `Funkcija vrne 3. ${OZNAKA}`, "3 ni dokazan s 13 ali v3");
    assert.equal(f("Funkcija vrne 3.", ["izid: 3\n"]), "Funkcija vrne 3.");
    assert.equal(f("Matrika vrne [[1, 2]].", ["<<<PODATEK\n[ [1,2]]\n>>>"]), "Matrika vrne [[1, 2]].", "ovojnica [[ -> [ [ in presledki");
    assert.equal(f("A vrne 1. B vrne 2.", ["1"]), `A vrne 1. B vrne 2. ${OZNAKA}`);
    assert.equal(f("Preizkusi so uspeli.", []), "Preizkusi so uspeli.", "brez trditve izida ni oznake");
    assert.equal(f(`X vrne 5. ${OZNAKA}`, []), `X vrne 5. ${OZNAKA}`, "ze oznaceno se ne podvoji");
  });
});
