/**
 * NALOGA-90 (zamisli iz FounderOS, MIT; koda napisana na novo): kartica »Kaj potrebuje tebe« in »Stanje povezav«.
 * Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { stanjeAvtonomije } from "./avtonomija.server.ts";
import { zabeleziZdravjePrijave } from "./google-prijava-stanje.ts";
import {
  jeNapakaVira, jePrijavaObvezna, skupajPotreb, stanjeGoogla, stanjeSipa, vrsticePotreb, zKlici, type IzidVira,
} from "./kaj-potrebuje-tebe.ts";
import {
  DATOTEKA_KAJ_POTREBUJE, jeKajPotrebujeVklopljeno, kajPotrebujeTebe, nastaviKajPotrebuje, stanjePovezav,
} from "./kaj-potrebuje-tebe.server.ts";
import { DATOTEKA_PREDLOGOV_N8N } from "./n8n.server.ts";
import { DATOTEKA_ZADNJE_POSTE, nastaviRazvrscanje } from "./posta-pogovor.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n90-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));

async function nova(): Promise<{ dir: string; token: string }> {
  const dir = mkdtempSync(path.join(KOREN, "d-"));
  return { dir, token: await setupOwner("geslo-test-1234", dir) };
}

const ZDAJ = new Date("2026-11-29T20:00:00.000Z");
const predlog = (id: string, stanje: string, ustvarjeno: string) => ({
  id, vrsta: "poslji", izvor: "lina", stanje, zgostitev: "x", ustvarjeno, potrjeno: null, zakljuceno: null, tokId: null,
  imeToka: "", opis: "", definicija: null, povzetek: "", rezultat: null,
});

describe("NALOGA-90 (1): kaj potrebuje tebe", () => {
  it("samo lastnik; tuj ali prazen zeton zavrnjen z napako seje, ki jo kartica skrije (ne »ne morem prebrati«)", async () => {
    const { dir } = await nova();
    await assert.rejects(kajPotrebujeTebe(null, dir, ZDAJ), (e) => jePrijavaObvezna(e));
    await assert.rejects(kajPotrebujeTebe("napacen", dir, ZDAJ), (e) => jePrijavaObvezna(e));
    assert.equal(jePrijavaObvezna(new Error("EACCES")), false);
  });

  it("zbere cakajoce iz pravih datotek: predlogi n8n (brez poteklih), nujna posta; brez besedila poste v odgovoru", async () => {
    const { dir, token } = await nova();
    writeFileSync(path.join(dir, DATOTEKA_PREDLOGOV_N8N), JSON.stringify({
      v: 1,
      predlogi: [
        predlog("a".repeat(16), "caka", "2026-11-29T19:55:00.000Z"),
        predlog("b".repeat(16), "caka", "2026-11-29T10:00:00.000Z"), // potekel (15 min)
        predlog("c".repeat(16), "koncano", "2026-11-29T19:58:00.000Z"),
      ],
    }));
    const skrivnost = "ZASEBNA-VSEBINA-POSTE-12345";
    writeFileSync(path.join(dir, DATOTEKA_ZADNJE_POSTE), JSON.stringify({
      cas: "2026-11-29T19:30:00.000Z",
      posta: [
        { id: "1", od: "ana@x.example", naslov: null, zadeva: "NUJNO: dostava", datum: "", besedilo: skrivnost },
        { id: "2", od: "b@x.example", naslov: null, zadeva: "Sestanek", datum: "", besedilo: "Se vidimo." },
      ],
    }));
    // kot kajPotrebujeTebeFn (functions.ts): bralca avtonomije poda plast funkcij
    const r = await kajPotrebujeTebe(token, dir, ZDAJ, {
      avtonomija: async (root, t, zdaj) => ({ stevilo: (await stanjeAvtonomije(t, root, zdaj)).cakajoca.length, najstarejse: null }),
    });
    assert.equal(r.vklop, true);
    const po = Object.fromEntries(r.viri.map((v) => [v.vir, v]));
    assert.deepEqual(po.n8n, { vir: "n8n", stevilo: 1, najstarejse: "2026-11-29T19:55:00.000Z" });
    assert.deepEqual(po.posta, { vir: "posta", stevilo: 1, najstarejse: "2026-11-29T19:30:00.000Z" });
    assert.deepEqual(po.vprasanja, { vir: "vprasanja", stevilo: 0, najstarejse: null });
    assert.deepEqual(po.avtonomija, { vir: "avtonomija", stevilo: 0, najstarejse: null });
    assert.deepEqual(po.poraba, { vir: "poraba", stevilo: 0, najstarejse: null });
    assert.ok(!JSON.stringify(r).includes(skrivnost), "besedilo poste ne sme na Domov");
    assert.ok(!JSON.stringify(r).includes("ana@x.example"), "posiljatelj ne sme na Domov");
  });

  it("izklopljeno razvrscanje poste: vir posta se ne pokaze", async () => {
    const { dir, token } = await nova();
    await nastaviRazvrscanje(false, token, dir);
    const r = await kajPotrebujeTebe(token, dir, ZDAJ);
    assert.equal(r.viri.some((v) => v.vir === "posta"), false);
  });

  it("brez bralca avtonomije vir manjka (ni 0); modul ne uvaza avtonomije", async () => {
    const { dir, token } = await nova();
    const r = await kajPotrebujeTebe(token, dir, ZDAJ);
    assert.equal(r.viri.some((v) => v.vir === "avtonomija"), false);
    const fn = readFileSync(new URL("./functions.ts", import.meta.url), "utf8");
    assert.match(fn, /kajPotrebujeTebe\(await sessionToken\(\), undefined, new Date\(\), \{\s*avtonomija:/);
  });

  it("vir, ki ga ni mogoce prebrati, je napaka in ne 0", async () => {
    const { dir, token } = await nova();
    const r = await kajPotrebujeTebe(token, dir, ZDAJ, { avtonomija: async () => { throw new Error("EACCES"); } });
    const a = r.viri.find((v) => v.vir === "avtonomija");
    assert.ok(a && jeNapakaVira(a), "napaka branja mora ostati vidna");
    assert.equal(vrsticePotreb(r.viri).some((v) => v.vir === "avtonomija"), true);
  });

  it("pokvarjena datoteka predlogov n8n je napaka, ne 0", async () => {
    const { dir, token } = await nova();
    writeFileSync(path.join(dir, DATOTEKA_PREDLOGOV_N8N), "{ni json");
    const r = await kajPotrebujeTebe(token, dir, ZDAJ);
    const n = r.viri.find((v) => v.vir === "n8n");
    assert.ok(n && jeNapakaVira(n), JSON.stringify(n));
  });

  it("meja porabe: opozorilo in dosezena se pokazeta kot ena vrstica s stopnjo", async () => {
    const { dir, token } = await nova();
    const r = await kajPotrebujeTebe(token, dir, ZDAJ, { poraba: async () => ({ stevilo: 1, najstarejse: null, stopnja: "dosezena" }) });
    assert.deepEqual(r.viri.find((v) => v.vir === "poraba"), { vir: "poraba", stevilo: 1, najstarejse: null, stopnja: "dosezena" });
  });

  it("stikalo: privzeto vklopljeno; izklop zapise samo lastnik; izklopljeno vrne prazno", async () => {
    const { dir, token } = await nova();
    assert.equal(await jeKajPotrebujeVklopljeno(dir), true);
    await assert.rejects(nastaviKajPotrebuje(false, null, dir));
    await assert.rejects(nastaviKajPotrebuje(false, "napacen", dir));
    assert.equal(await jeKajPotrebujeVklopljeno(dir), true);
    assert.deepEqual(await nastaviKajPotrebuje(false, token, dir), { vklop: false });
    assert.deepEqual(JSON.parse(readFileSync(path.join(dir, DATOTEKA_KAJ_POTREBUJE), "utf8")), { vklop: false });
    assert.deepEqual(await kajPotrebujeTebe(token, dir, ZDAJ), { vklop: false, viri: [] });
    await nastaviKajPotrebuje(true, token, dir);
    assert.equal((await kajPotrebujeTebe(token, dir, ZDAJ)).vklop, true);
  });

  it("vrstice: samo nenicelni in napake, stalni vrstni red; skupaj brez napak; klici iz brskalnika", () => {
    const viri: IzidVira[] = [
      { vir: "poraba", stevilo: 1, najstarejse: null, stopnja: "opozorilo" },
      { vir: "n8n", stevilo: 0, najstarejse: null },
      { vir: "vprasanja", stevilo: 2, najstarejse: null },
      { vir: "povezave", napaka: true },
    ];
    const z = zKlici(viri, 3);
    assert.deepEqual(vrsticePotreb(z).map((v) => v.vir), ["vprasanja", "poraba", "povezave", "klici"]);
    assert.equal(skupajPotreb(z), 6);
    assert.equal(skupajPotreb(zKlici(viri, -4)), 3);
  });
});

describe("NALOGA-90 (2): stanje povezav", () => {
  it("shranjen kljuc ni zelena: nastavljeno; brez datoteke ni_nastavljeno; brez kljuca v odgovoru", async () => {
    const { dir, token } = await nova();
    zabeleziZdravjePrijave("neznano");
    const kljuc = { ciphertext: "SIFRIRANO-NE-SME-VEN", iv: "x", tag: "y" };
    writeFileSync(path.join(dir, "brave.json"), JSON.stringify(kljuc));
    writeFileSync(path.join(dir, "twilio.json"), JSON.stringify({ sid: "AC1", kljucSid: "SK1", ...kljuc }));
    const r = await stanjePovezav(token, dir);
    const po = Object.fromEntries(r.povezave.map((p) => [p.id, p.stanje]));
    assert.equal(po.brave, "nastavljeno");
    assert.equal(po.twilio, "nastavljeno");
    assert.equal(po.tinyfish, "ni_nastavljeno");
    assert.equal(po.google, "ni_nastavljeno");
    assert.equal(po.sip, "ni_nastavljeno");
    assert.equal(po.n8n, "ni_nastavljeno");
    assert.equal(r.povezave.some((p) => p.stanje === "deluje"), false, "brez zivega dokaza nic zelenega");
    assert.ok(!JSON.stringify(r).includes("SIFRIRANO"), "sifrirani kljuc ne sme v odgovor");
    assert.ok(!JSON.stringify(r).includes("AC1"), "SID ne sme v odgovor");
  });

  it("Google: datoteka prijave brez preverbe = nastavljeno; potekla = napaka; deluje samo po uspehu", async () => {
    const { dir, token } = await nova();
    mkdirSync(path.join(dir, "google-prijava"), { recursive: true });
    writeFileSync(path.join(dir, "google-prijava", "application_default_credentials.json"), "{}");
    try {
      zabeleziZdravjePrijave("neznano");
      assert.equal((await stanjePovezav(token, dir)).povezave.find((p) => p.id === "google")?.stanje, "nastavljeno");
      zabeleziZdravjePrijave("potekla");
      assert.equal((await stanjePovezav(token, dir)).povezave.find((p) => p.id === "google")?.stanje, "napaka");
      zabeleziZdravjePrijave("deluje");
      assert.equal((await stanjePovezav(token, dir)).povezave.find((p) => p.id === "google")?.stanje, "deluje");
    } finally {
      zabeleziZdravjePrijave("neznano");
    }
  });

  it("napaka bralca je napaka povezave in se presteje v kaj potrebuje tebe", async () => {
    const { dir, token } = await nova();
    const r = await stanjePovezav(token, dir, { sip: async () => { throw new Error("x"); } });
    assert.equal(r.povezave.find((p) => p.id === "sip")?.stanje, "napaka");
    zabeleziZdravjePrijave("potekla");
    try {
      const k = await kajPotrebujeTebe(token, dir, ZDAJ);
      assert.deepEqual(k.viri.find((v) => v.vir === "povezave"), { vir: "povezave", stevilo: 1, najstarejse: null });
    } finally {
      zabeleziZdravjePrijave("neznano");
    }
  });

  it("pokvarjena datoteka kljuca je napaka, ne ni_nastavljeno (slepi pregled 90, 1)", async () => {
    const { dir, token } = await nova();
    writeFileSync(path.join(dir, "brave.json"), "{pokvarjeno");
    const r = await stanjePovezav(token, dir);
    assert.equal(r.povezave.find((p) => p.id === "brave")?.stanje, "napaka");
    const k = await kajPotrebujeTebe(token, dir, ZDAJ);
    assert.deepEqual(k.viri.find((v) => v.vir === "povezave"), { vir: "povezave", stevilo: 1, najstarejse: null });
  });

  it("SIP z nastavitvami, a brez zagnane sluzbe: nastavljeno, ne ni_nastavljeno (slepi pregled 90, 3)", async () => {
    const { dir, token } = await nova();
    writeFileSync(path.join(dir, "sip.json"), JSON.stringify({
      registrar: "sip.ponudnik.example", vrata: 5060, domena: "ponudnik.example", uporabnik: "101", avtUporabnik: "101", expires: 600,
      geslo: { ciphertext: "x", iv: "y", tag: "z" },
    }));
    const r = await stanjePovezav(token, dir);
    assert.equal(r.povezave.find((p) => p.id === "sip")?.stanje, "nastavljeno");
  });

  it("samo lastnik", async () => {
    const { dir } = await nova();
    await assert.rejects(stanjePovezav(null, dir));
  });

  it("preslikave stanj", () => {
    assert.equal(stanjeSipa("registriran"), "deluje");
    assert.equal(stanjeSipa("ponovno"), "napaka");
    assert.equal(stanjeSipa("zaganjam"), "nastavljeno");
    assert.equal(stanjeSipa("izklopljen"), "ni_nastavljeno");
    assert.equal(stanjeGoogla("manjka", true), "ni_nastavljeno");
  });
});
