/**
 * NALOGA-86 (2): razvrscanje prejete poste s kodo (oznaka vrste), vrstni red ostane, stikalo privzeto vklopljeno, samo lastnik.
 * Povezava s pogovorom (lazni n8n): naloga-56-posta.test.ts, describe »NALOGA-86«. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { DATOTEKA_RAZVRSCANJA, jeRazvrscanjeVklopljeno, nastaviRazvrscanje } from "./posta-pogovor.server.ts";
import { razvrstiSporocilo, skupinePoste } from "./posta-razvrscanje.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n86-posta-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));

describe("NALOGA-86 (2): razvrscanje poste", () => {
  const primeri: Array<[string, { od?: string; zadeva?: string; besedilo?: string }, string]> = [
    ["nujno v zadevi", { od: "ana@podjetje.example", zadeva: "NUJNO: dostava jutri", besedilo: "Prosim odgovor." }, "nujno"],
    ["čim prej (sumnik na zacetku besede)", { od: "a@b.example", zadeva: "Servis", besedilo: "Pokličite me čim prej." }, "nujno"],
    ["zadnji opomin je nujen, ne samo racun", { od: "racuni@dobavitelj.example", zadeva: "Zadnji opomin za plačilo računa 12", besedilo: "" }, "nujno"],
    ["povprasevanje", { od: "stranka@x.example", zadeva: "Povpraševanje za 20 majic", besedilo: "Zanima me cena." }, "povprasevanje"],
    ["inquiry (en)", { od: "buyer@x.example", zadeva: "Quote request", besedilo: "Could you send a quote?" }, "povprasevanje"],
    ["racun", { od: "info@dobavitelj.example", zadeva: "Račun št. 2026-114", besedilo: "V prilogi je račun." }, "racun"],
    ["invoice (en)", { od: "billing@x.example", zadeva: "Your invoice", besedilo: "" }, "racun"],
    ["racunalnik ni racun", { od: "a@b.example", zadeva: "Računalnik se ne zažene", besedilo: "Pomoč prosim." }, "ostalo"],
    ["novicnik s »takoj« ni nujen", { od: "newsletter@trgovina.example", zadeva: "Akcija! Kupite takoj", besedilo: "Odjava od novic spodaj." }, "novice"],
    ["no-reply potrditev narocila ni povprasevanje", { od: "no-reply@trgovina.example", zadeva: "Potrditev naročila", besedilo: "Hvala za naročilo." }, "novice"],
    ["navadno sporocilo", { od: "kolega@podjetje.example", zadeva: "Sestanek", besedilo: "Se vidimo v sredo." }, "ostalo"],
  ];
  for (const [ime, p, vrsta] of primeri) {
    it(ime, () => assert.equal(razvrstiSporocilo(p), vrsta));
  }

  it("skupine ohranijo stevilke prihoda in izpustijo prazne vrste", () => {
    assert.equal(skupinePoste(["ostalo", "nujno", "povprasevanje", "nujno"]), "Nujno: #2, #4 · Povpraševanje: #3 · Ostalo: #1");
    assert.equal(skupinePoste([]), "");
  });

  it("stikalo: privzeto vklopljeno, izklop zapise samo lastnik, izklop velja", async () => {
    const dir = mkdtempSync(path.join(KOREN, "d-"));
    const token = await setupOwner("geslo-test-1234", dir);
    assert.equal(await jeRazvrscanjeVklopljeno(dir), true);
    await assert.rejects(nastaviRazvrscanje(false, null, dir));
    await assert.rejects(nastaviRazvrscanje(false, "napacen", dir));
    assert.equal(await jeRazvrscanjeVklopljeno(dir), true);
    assert.deepEqual(await nastaviRazvrscanje(false, token, dir), { vklop: false });
    assert.equal(await jeRazvrscanjeVklopljeno(dir), false);
    assert.deepEqual(JSON.parse(readFileSync(path.join(dir, DATOTEKA_RAZVRSCANJA), "utf8")), { vklop: false });
    await nastaviRazvrscanje(true, token, dir);
    assert.equal(await jeRazvrscanjeVklopljeno(dir), true);
  });
});
