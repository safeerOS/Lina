/**
 * Lastnik 19. 12. 2026 (0.2.56): mikrofon v pogovoru »ne deluje«, kartica pokaze rdeco »Prijava v Google je potekla«. Prepis govora je
 * sel samo k Vertexu (activeBrain); ob potekli prijavi je bila napaka prijave edini izid, ceprav je lokalni slovenski prepis (RSDO) namescen.
 * Zacasni HOME brez ADC (Vertex vrne vzrok »prijava« brez omrezja), lazni RSDO; komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-prepis-g-"));
const DOM = path.join(KOREN, "dom");
mkdirSync(DOM, { recursive: true });
process.env.HOME = DOM;
process.env.USERPROFILE = DOM;
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
after(() => rmSync(KOREN, { recursive: true, force: true }));

const { setupOwner } = await import("./auth.server.ts");
const { saveBrain } = await import("./keys.server.ts");
const { prepisiZvok } = await import("./glas-pogovor.server.ts");
const { PRIJAVA_POTEKLA, ADC_MANJKA } = await import("./google-prijava-stanje.ts");
const { besedila } = await import("./besedila.ts");
const adc = await import("./adc.server.ts");

// potekla prijava kot pri lastniku (invalid_grant), brez omrezja: fetch v preizkusu vrze (naloga-71.test.ts)
const prejFetch = globalThis.fetch;
let klicevOmrezja = 0;
beforeEach(() => {
  adc.pozabiZeton();
  adc.nastaviPridobitevZaPreizkus(async () => Promise.reject(Object.assign(new Error("invalid_grant"), { response: { data: { error: "invalid_grant" } } })));
  klicevOmrezja = 0;
  globalThis.fetch = (async (vhod: string | URL, init?: RequestInit) => {
    // ogrevanje povezave (povezave.server.ts: prazen HEAD brez prijave in posnetka) tece v ozadju in ni klic oblaka
    if (!(init?.method === "HEAD" && String(vhod).endsWith("/generate_204"))) klicevOmrezja += 1;
    throw new Error("omrezje v preizkusu ni dovoljeno");
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = prejFetch;
  adc.nastaviPridobitevZaPreizkus(null);
  adc.pozabiZeton();
});

const ZVOK = "A".repeat(400);
const ffmpegOk = async () => ({ koda: 0, izhod: "" });

async function lastnikZVertexom() {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await saveBrain({ provider: "vertex", model: "gemini-3-flash-preview", project: "izmisljen-projekt" }, token, dir);
  return { dir, token };
}

describe("prepis govora brez prijave Google", () => {
  it("Vertex brez prijave: prepis naredi lokalni RSDO, napaka prijave ni izid", async () => {
    const { dir, token } = await lastnikZVertexom();
    const rsdo = { izvajalec: ffmpegOk, streznik: { pripravljen: () => true, prepisi: async () => "odpri pošto" } };
    const r = await prepisiZvok(ZVOK, "audio/webm", token, dir, rsdo, { jezik: "sl" });
    assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    assert.match(r.ok ? r.besedilo : "", /odpri pošto/i);
    assert.equal(r.ok && r.pot, "rsdo-brez-oblaka");
    assert.equal(r.ok && r.oblak, PRIJAVA_POTEKLA, "lastnik izve, da prijava v Google ne dela");
    assert.equal(klicevOmrezja, 0);
  });

  it("brez lokalnega prepisa: jasno sporocilo za mikrofon (sl in en), ne golo besedilo prijave", async () => {
    const { dir, token } = await lastnikZVertexom();
    const rsdo = { izvajalec: async () => ({ koda: 1, izhod: "" }), streznik: { pripravljen: () => false, prepisi: async () => null }, prostiRamMB: () => 64 };
    const sl = await prepisiZvok(ZVOK, "audio/webm", token, dir, rsdo, { jezik: "sl" });
    assert.equal(sl.ok, false);
    assert.notEqual(sl.ok ? "" : sl.sporocilo, PRIJAVA_POTEKLA);
    assert.notEqual(sl.ok ? "" : sl.sporocilo, ADC_MANJKA);
    assert.equal(sl.ok ? "" : sl.sporocilo, besedila.sl.mikBrezGoogla);
    const en = await prepisiZvok(ZVOK, "audio/webm", token, dir, rsdo, { jezik: "en" });
    // en: besedilo je v angleski tabeli, zato ga vmesnik pokaze brez uvoda »napaka streznika«
    assert.equal(en.ok ? "" : en.sporocilo, besedila.en.mikBrezGoogla);
  });

  it("brez izbranih mozganov (samo svetovalci): prepis naredi lokalni RSDO; brez njega ostane sporocilo o mozganih (G3)", async () => {
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    process.env.LINA_DATA = dir;
    const token = await setupOwner("geslo-test-1234", dir);
    const rsdo = { izvajalec: ffmpegOk, streznik: { pripravljen: () => true, prepisi: async () => "odpri pošto" } };
    const r = await prepisiZvok(ZVOK, "audio/webm", token, dir, rsdo, { jezik: "sl" });
    assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    assert.deepEqual(r.ok && [r.pot, r.oblak], ["rsdo-brez-oblaka", undefined], "oblak ni bil izbran");
    const brez = await prepisiZvok(ZVOK, "audio/webm", token, dir, { izvajalec: async () => ({ koda: 1, izhod: "" }), streznik: { pripravljen: () => false, prepisi: async () => null }, prostiRamMB: () => 64 }, { jezik: "sl" });
    assert.match(brez.ok ? "" : brez.sporocilo, /še nima možganov/);
    assert.equal(klicevOmrezja, 0);
  });
});

describe("pogovor: svetovalec odgovori namesto Vertexa brez prijave", () => {
  it("majhno obvestilo v jeziku vmesnika, brez navodila kot napake", async () => {
    const { obvestiloSvetovalcaBrezGoogla } = await import("./svetovalec-vodja.server.ts");
    assert.equal(obvestiloSvetovalcaBrezGoogla("claude", "potekla", false), "Google prijava je potekla – odgovarja svetovalec claude");
    assert.equal(obvestiloSvetovalcaBrezGoogla("claude", "manjka", true), "No Google sign-in – advisor claude is answering");
    assert.equal(obvestiloSvetovalcaBrezGoogla("claude", "potekla", true), "Google sign-in has expired – advisor claude is answering");
    assert.equal(obvestiloSvetovalcaBrezGoogla("claude", "deluje", false), null);
    assert.equal(obvestiloSvetovalcaBrezGoogla("claude", "neznano", false), null);
    // vezava: glavni pogovor ga doda, ko je odgovoril svetovalec in so izbrani mozgani Vertex
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("./asistent-pogovor.server.ts", import.meta.url), "utf8");
    assert.match(src, /obvestiloEnkrat\(odSvetovalca\.kdo, zdravjePrijave\(\), jezik === "en", \(await import\("\.\/google-prijava-stanje\.ts"\)\)\.rodDelujocePrijave\(\)\)/);
  });

  it("namig samo s polnilom ni prepis; namig z besedilom je ociscen (pregled 0.2.57)", async () => {
    const { dir } = await lastnikZVertexom();
    const { prepisBrezOblaka } = await import("./glas-pogovor.server.ts");
    const prazno = await prepisBrezOblaka(ZVOK, "audio/webm", dir, {}, "sl", "ehm, mmm");
    assert.equal(prazno.ok, false);
    const r = await prepisBrezOblaka(ZVOK, "audio/webm", dir, {}, "sl", "ehm odpri pošto");
    assert.equal(r.ok && r.besedilo, "Odpri pošto");
  });

  it("obvestilo o potekli prijavi enkrat na obdobje potekle prijave", async () => {
    const { obvestiloEnkrat } = await import("./svetovalec-vodja.server.ts");
    assert.match(obvestiloEnkrat("claude", "potekla", false, 7) ?? "", /potekla/);
    assert.equal(obvestiloEnkrat("claude", "potekla", false, 7), null);
    assert.match(obvestiloEnkrat("claude", "potekla", false, 8) ?? "", /potekla/);
    assert.equal(obvestiloEnkrat("claude", "deluje", false, 9), null);
  });
});
