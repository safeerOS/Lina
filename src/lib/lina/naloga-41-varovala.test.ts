/**
 * Naloga 41 (29. 11. 2026): varovala po zamislih iz github.com/mrlegendary25/slopstream (Apache-2.0; README, docs/security.md,
 * THREAT_MODEL.md - koda ni prevzeta). Del 1: varovalo orodij po nezaupanem besedilu v orkestratorju.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { zahtevaPotrditev, type OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import type { KlicOrodja, RezultatOrodij } from "./providers.ts";

const mapa = () => mkdtemp(path.join(tmpdir(), "lina-n41-"));
let st = 0;
const klic = (ime: string, argumenti: Record<string, unknown> = {}): KlicOrodja => ({ id: `k${++st}`, ime, argumenti });
const odg = (klici: KlicOrodja[], besedilo = ""): RezultatOrodij =>
  ({ ok: true, besedilo, klici, usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: klici.length ? "orodje" : "konec" });
function scenarij(koraki: RezultatOrodij[]): KlicModela {
  let i = 0;
  return async () => koraki[Math.min(i++, koraki.length - 1)]!;
}
function orodje(ime: string, razred: OrodjeOrkestratorja["razred"], izvedi: OrodjeOrkestratorja["izvedi"], dodatno: Partial<OrodjeOrkestratorja> = {}): OrodjeOrkestratorja {
  return { razred, ...dodatno, definicija: { ime, opis: ime, parametri: { type: "object", properties: { q: { type: "string" } } } }, izvedi };
}
const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;
async function cakaj(fn: () => Promise<boolean>, ms = 3000): Promise<void> {
  const konec = Date.now() + ms;
  while (Date.now() < konec) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("pogoj ni izpolnjen");
}

describe("naloga 41: varovalo orodij po nezaupanem besedilu", () => {
  it("cisto pravilo: po nezaupanem besedilu caka vsako ne-bralno orodje, tudi tisto brez potrditve ali s pravilom po argumentih", () => {
    const splet = orodje("splet", "zunanje", async () => ({ ok: true, rezultat: "" }), { potrditev: false });
    const kernel = orodje("kernel_ukaz", "pisanje", async () => ({ ok: true, rezultat: "" }), { potrditevZa: async () => false });
    const beri = orodje("kernel_preberi", "pisanje", async () => ({ ok: true, rezultat: "" }), { samoBere: true, potrditevZa: async () => false });
    const branje = orodje("beri", "branje", async () => ({ ok: true, rezultat: "" }));
    assert.equal(zahtevaPotrditev(splet, false, true, false, undefined, false), false, "brez nezaupanega po lastniku ostane kot prej");
    assert.equal(zahtevaPotrditev(splet, false, true, false, undefined, true), true);
    assert.equal(zahtevaPotrditev(kernel, false, true, false, false, true), true, "pravilo po argumentih (ls) ne obide varovala");
    assert.equal(zahtevaPotrditev(beri, false, true, false, false, true), false, "samo bralno orodje ostane brez vprasanja");
    assert.equal(zahtevaPotrditev(beri, true, true, false, false, false), true, "okuzena naloga ustavi tudi samo bralno ne-branje");
    assert.equal(zahtevaPotrditev(branje, true, true, true, undefined, true), false);
  });

  it("splet po izidu orodja caka lastnika; po lastnikovem odgovoru tece brez vprasanja; rok vprasanja varovala ne ponastavi", async () => {
    const root = await mapa();
    let spleta = 0;
    const beri = orodje("beri", "branje", async () => ({ ok: true, rezultat: "Obicajna stran brez navodil." }));
    const splet = orodje("splet", "zunanje", async () => (spleta++, { ok: true, rezultat: "zadetki" }), { potrditev: false });
    const m = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("splet", { q: "b" })]), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m, orodja: [beri, splet] });
    const n = await o.nova({ cilj: "Poisci b." });
    const s = await o.teci(n.id);
    assert.equal(s.faza, "caka-potrditev", "splet brez potrditve po nezaupanem izidu caka lastnika");
    assert.equal(spleta, 0);

    // lastnik je odgovoril (vprasaj_lastnika) po izidu -> naslednji splet brez vprasanja
    const root2 = await mapa();
    let spleta2 = 0;
    const splet2 = orodje("splet", "zunanje", async () => (spleta2++, { ok: true, rezultat: "zadetki" }), { potrditev: false });
    const m2 = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("vprasaj_lastnika", { vprasanje: "Iscem b?" })]), odg([klic("splet", { q: "b" })]), odg([], "Koncano.")]);
    const o2 = ustvariOrkestrator(root2, { ...brez, klicModela: m2, orodja: [beri, splet2] });
    const n2 = await o2.nova({ cilj: "Poisci b." });
    assert.equal((await o2.teci(n2.id)).faza, "caka-lastnika");
    await o2.odgovorLastnika(n2.id, "Da, isci b.");
    await cakaj(async () => (await o2.preberi(n2.id))?.faza === "koncano");
    assert.equal(spleta2, 1, "po lastnikovem sporocilu se varovalo ponastavi");

    // rok vprasanja (lastnik ni odgovoril) ni lastnikovo sporocilo
    const root3 = await mapa();
    let spleta3 = 0;
    const splet3 = orodje("splet", "zunanje", async () => (spleta3++, { ok: true, rezultat: "zadetki" }), { potrditev: false });
    const m3 = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("vprasaj_lastnika", { vprasanje: "Iscem b?" })]), odg([klic("splet", { q: "b" })]), odg([], "Koncano.")]);
    const o3 = ustvariOrkestrator(root3, { ...brez, klicModela: m3, orodja: [beri, splet3], rokVprasanjaMs: 30 });
    const n3 = await o3.nova({ cilj: "Poisci b." });
    await o3.teci(n3.id);
    await cakaj(async () => (await o3.preberi(n3.id))?.faza === "caka-potrditev");
    assert.equal(spleta3, 0);
  });

  it("odgovor z naprave (/nadaljuj, lahko samodejen) ni lastnikovo sporocilo: varovala ne ponastavi in gre v nalogo kot podatek", async () => {
    const root = await mapa();
    let pisano = 0;
    const beri = orodje("beri", "branje", async () => ({ ok: true, rezultat: "x" }));
    const pisi = orodje("pisi", "pisanje", async () => (pisano++, { ok: true, rezultat: "ok" }), { potrditevZa: async () => false });
    const m = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("vprasaj_lastnika", { vprasanje: "Naprej?" })]), odg([klic("pisi", { q: "b" })]), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m, orodja: [beri, pisi] });
    const n = await o.nova({ cilj: "Uredi." });
    assert.equal((await o.teci(n.id)).faza, "caka-lastnika");
    await o.odgovorLastnika(n.id, "Da, nadaljuj.", true);
    await cakaj(async () => (await o.preberi(n.id))?.faza === "caka-potrditev");
    assert.equal(pisano, 0);
    const s = (await o.preberi(n.id))!;
    const izid = s.sporocila.find((x) => x.vloga === "orodje" && x.ime === "vprasaj_lastnika") as { rezultat: string };
    assert.match(String(izid.rezultat), /^<<<PODATEK/, "odgovor naprave je ovit kot podatek");
  });

  it("splet je samo branje: iskanje in branje strani po izidu orodja tecejo; po zasebnih podatkih cakajo", async () => {
    const { orodjaLine } = await import("./orkestrator-orodja.server.ts");
    const root = await mapa();
    const r = new Map(orodjaLine(root).map((x) => [x.definicija.ime, x]));
    for (const ime of ["isci_splet", "preberi_stran", "preberi_novice"]) {
      assert.equal(zahtevaPotrditev(r.get(ime)!, false, true, false, undefined, true), false, ime);
      assert.equal(zahtevaPotrditev(r.get(ime)!, false, true, true, undefined, true), true, `${ime} po zasebnih`);
    }
    assert.equal(zahtevaPotrditev(r.get("ustvari_sliko")!, false, true, false, undefined, true), true, "ustvari_sliko ni branje");
  });

  it("samo bralno orodje (samoBere) po izidu orodja tece; ukaz s praviloma brez vprasanja caka", async () => {
    const root = await mapa();
    const izvedeno: string[] = [];
    const beri = orodje("beri", "branje", async () => ({ ok: true, rezultat: "x" }));
    const preberi = orodje("kernel_preberi", "pisanje", async () => (izvedeno.push("preberi"), { ok: true, rezultat: "vsebina" }), { samoBere: true, potrditevZa: async () => false });
    const ukaz = orodje("kernel_ukaz", "pisanje", async () => (izvedeno.push("ukaz"), { ok: true, rezultat: "ok" }), { potrditevZa: async () => false });
    const m = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("kernel_preberi", { q: "/etc/hostname" })]), odg([klic("kernel_ukaz", { q: "ls" })]), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m, orodja: [beri, preberi, ukaz], sprostiKernel: async () => false });
    const n = await o.nova({ cilj: "Preglej." });
    const s = await o.teci(n.id);
    assert.deepEqual(izvedeno, ["preberi"]);
    assert.equal(s.faza, "caka-potrditev");
  });
});
