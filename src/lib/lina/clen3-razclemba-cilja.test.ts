/**
 * Clen 3, lastnik 14. 12. 2026: noben klic v oblak pred potrditvijo listine. Razclemba cilja brez ostevilcenega seznama je
 * deterministicna (alineje; zaporedje »najprej ... nato ... na koncu«), ustvarjanje projekta ne poklice nobenega modela.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { razclemiCiljNaKorake } from "./projekt.ts";
import { odpriProjekt } from "./projekt.server.ts";

describe("clen 3: razclemba cilja brez modela", () => {
  it("alineje ostanejo en korak (pogosto so seznam zahtev, ne zaporedje)", () => {
    assert.equal(razclemiCiljNaKorake("Naredi:\n- Ustvari datoteko a.txt\n- Ustvari datoteko b.txt\n- Preveri obe datoteki"), null);
    assert.equal(razclemiCiljNaKorake("Zahteve:\n- uporabi samo TypeScript\n- brez novih knjiznic"), null);
  });
  it("zaporedje »najprej ... nato ... na koncu« da korake; navaden stavek s »potem« ne", () => {
    assert.deepEqual(razclemiCiljNaKorake("Najprej ustvari datoteko a.txt, nato ustvari datoteko b.txt, na koncu preveri obe datoteki."), ["ustvari datoteko a.txt", "ustvari datoteko b.txt", "preveri obe datoteki"]);
    assert.equal(razclemiCiljNaKorake("Popravi funkcijo izracun, potem mi povej, kaj si spremenil."), null);
    assert.equal(razclemiCiljNaKorake("Najprej preberi navodila v datoteki README."), null);
    // veznik brez locila pred njim je del stavka, ne nov korak
    assert.deepEqual(razclemiCiljNaKorake("Najprej odpri datoteko a.txt, nato dodaj piko na koncu vsake vrstice."), ["odpri datoteko a.txt", "dodaj piko na koncu vsake vrstice"]);
  });
  it("ustvarjanje projekta s prostim ciljem pred potrditvijo listine ne poklice nobenega streznika", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-clen3-"));
    const pravi = globalThis.fetch;
    let klicev = 0;
    globalThis.fetch = (async () => { klicev += 1; return new Response("{}"); }) as typeof fetch;
    try {
      const p = await odpriProjekt(dir, "Najprej ustvari datoteko a.txt, nato ustvari datoteko b.txt, na koncu preveri obe datoteki.");
      assert.equal(p.listina?.potrjeno, null);
      assert.equal(p.koraki.length, 3);
      assert.equal(klicev, 0);
    } finally {
      globalThis.fetch = pravi;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
