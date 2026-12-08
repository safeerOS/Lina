/**
 * NALOGA-97e (CodeRabbit 97d): zasedenost linije in nadgradnja OmniRoute.
 * #8: Live prevzem ne sme izriniti Gather klica, ki med branjem zapisa osvezi rezervacijo.
 * #11: Live tok drzi klicTeceZdaj (isti zemljevid) ves cas toka, tudi po ZASEDENOST_IZTEK_MS; ob koncu toka se sprosti.
 * Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { LiveMost, type OdvisnostiMosta, type TwilioVrata } from "./live/most.ts";
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import { klicTeceZdaj, osveziAktivniKlic, prevzemiLinijo, sprostiAktivniKlic } from "./voice.server.ts";
import { ZASEDENOST_IZTEK_MS } from "./zasedenost.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-97e-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
let n = 0;
const nova = () => path.join(KOREN, `d-${(n += 1)}`);

describe("97e #8: prevzem linije in osvezitev rezervacije", () => {
  it("Gather klic A osvezi potekla rezervacijo, medtem ko Live klic B bere zapis A: B dobi zasedeno, A ostane", async () => {
    const root = nova();
    const t0 = 1_000_000;
    assert.equal(await prevzemiLinijo(root, "CA-A", t0), true);
    const t = t0 + ZASEDENOST_IZTEK_MS + 1000;
    const b = prevzemiLinijo(root, "CA-B", t); // B obstane na await preberiKlic
    osveziAktivniKlic(root, "CA-A", t); // A: /turn osvezi rezervacijo
    assert.equal(await b, false, "B ne sme izriniti osvezenega klica A");
    assert.equal(klicTeceZdaj(root, t), true);
    sprostiAktivniKlic(root, "CA-B");
    assert.equal(klicTeceZdaj(root, t), true, "linijo se vedno drzi A");
    sprostiAktivniKlic(root, "CA-A");
  });

  it("kontrola: brez osvezitve B prevzame potekla rezervacijo A", async () => {
    const root = nova();
    const t0 = 1_000_000;
    assert.equal(await prevzemiLinijo(root, "CA-A", t0), true);
    const t = t0 + ZASEDENOST_IZTEK_MS + 1000;
    assert.equal(await prevzemiLinijo(root, "CA-B", t), true);
    sprostiAktivniKlic(root, "CA-A");
    assert.equal(klicTeceZdaj(root, t), true, "linijo drzi B");
    sprostiAktivniKlic(root, "CA-B");
  });

  it("kontrola: sveza rezervacija A brez osvezitve -> B dobi zasedeno", async () => {
    const root = nova();
    assert.equal(await prevzemiLinijo(root, "CA-A", 1_000_000), true);
    assert.equal(await prevzemiLinijo(root, "CA-B", 1_000_000 + 1000), false);
    sprostiAktivniKlic(root, "CA-A");
  });
});

describe("97e #11: Live tok osvezuje zasedenost v istem zemljevidu kot klicTeceZdaj", () => {
  it("tok, ki tece dlje od ZASEDENOST_IZTEK_MS: klicTeceZdaj ostane true; po stop false", async () => {
    const root = nova();
    const ura = { zdaj: 5_000_000 };
    const sid = "CA-LIVE-97E";
    assert.equal(await prevzemiLinijo(root, sid, ura.zdaj), true);
    let zaprto = false;
    const twilio: TwilioVrata = { poslji: () => undefined, zapri: () => void (zaprto = true) };
    const odv = {
      porabiZeton: () => ({ izid: "ok", from: "+38640000001" }),
      nalozi: async () => ({ setup: { setup: {} }, katalog: { company: { name: "P", trade: "", phone: "", address: "", hours: "", about: "" }, materials: [], products: [], zapiski: [], znanje: "" }, pozdrav: "Pozdravljeni, Lina, umetna inteligenca.", temaOdgovor: "x", oprostilo: "x", najdaljsiMinut: null }),
      odpriLive: async () => ({ poslji: () => undefined, zapri: () => undefined }),
      zapisnik: {
        zacni: async () => undefined, izrek: async () => undefined, odgovor: async () => undefined, vrzel: async () => undefined,
        cas: async () => null, povprasevanje: async () => ({ sprejeto: [], zavrnjeno: [] }), zakljuci: async () => undefined,
      },
      // isto kot pot /api/voice/$ (routes/api/voice/$.ts): osveziAktivniKlic in sprostiAktivniKlic istega korena
      zasedenost: { osvezi: (s: string) => osveziAktivniKlic(root, s, ura.zdaj), sprosti: (s: string) => sprostiAktivniKlic(root, s) },
      posnetek: async () => new Uint8Array(1600), // pozdrav z razkritjem (brez njega klic konca)
      ura: () => ura.zdaj,
      tikMs: 5,
    } as OdvisnostiMosta;
    const most = new LiveMost(twilio, odv);
    most.naSporocilo(JSON.stringify({ event: "connected" }));
    most.naSporocilo(JSON.stringify({ event: "start", start: { streamSid: "MZ97E", callSid: sid, mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 }, customParameters: { zeton: "z" } } }));
    // ura tece po 10 s; most ima tik na 5 ms - pocakamo, da tik vidi vsak korak
    for (let i = 0; i < 30; i += 1) {
      ura.zdaj += 10_000;
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(zaprto, false, `tok se ni smel zapreti (korak ${i})`);
    }
    assert.ok(ura.zdaj - 5_000_000 > 2 * ZASEDENOST_IZTEK_MS);
    assert.equal(klicTeceZdaj(root, ura.zdaj), true, "tok po 300 s se vedno steje kot klic");
    most.naSporocilo(JSON.stringify({ event: "stop" }));
    const rok = Date.now() + ROK_CAKANJA_PREIZKUSA_MS;
    while (klicTeceZdaj(root, ura.zdaj) && Date.now() < rok) await new Promise((r) => setTimeout(r, 10));
    assert.equal(klicTeceZdaj(root, ura.zdaj), false, "po koncu toka linija prosta");
  });

  it("K1: zapisnik, ki ob koncu klica obvisi, ne drzi klicatelja na zvezi in ne pusti linije zasedene", async () => {
    const root = nova();
    const ura = { zdaj: 5_000_000 };
    const sid = "CA-LIVE-K1";
    assert.equal(await prevzemiLinijo(root, sid, ura.zdaj), true);
    let zaprto = false;
    let zakljucekKlican = false;
    const twilio: TwilioVrata = { poslji: () => undefined, zapri: () => void (zaprto = true) };
    const odv = {
      porabiZeton: () => ({ izid: "ok", from: "+38640000001" }),
      nalozi: async () => ({ setup: { setup: {} }, katalog: { company: { name: "P", trade: "", phone: "", address: "", hours: "", about: "" }, materials: [], products: [], zapiski: [], znanje: "" }, pozdrav: "Pozdravljeni, Lina, umetna inteligenca.", temaOdgovor: "x", oprostilo: "x", najdaljsiMinut: null }),
      odpriLive: async () => ({ poslji: () => undefined, zapri: () => undefined }),
      zapisnik: {
        zacni: async () => undefined, izrek: async () => undefined, odgovor: async () => undefined, vrzel: async () => undefined,
        cas: async () => null, povprasevanje: async () => ({ sprejeto: [], zavrnjeno: [] }),
        // zapis na disk se nikoli ne konca (poln disk, zaklenjena datoteka)
        zakljuci: () => { zakljucekKlican = true; return new Promise<undefined>(() => undefined); },
      },
      zasedenost: { osvezi: (s: string) => osveziAktivniKlic(root, s, ura.zdaj), sprosti: (s: string) => sprostiAktivniKlic(root, s) },
      posnetek: async () => new Uint8Array(1600),
      ura: () => ura.zdaj,
      tikMs: 5,
    } as OdvisnostiMosta;
    const most = new LiveMost(twilio, odv);
    most.naSporocilo(JSON.stringify({ event: "connected" }));
    most.naSporocilo(JSON.stringify({ event: "start", start: { streamSid: "MZK1", callSid: sid, mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 }, customParameters: { zeton: "z" } } }));
    await new Promise((r) => setTimeout(r, 200)); // klic se zacne (zapisnik.zacni)
    most.naSporocilo(JSON.stringify({ event: "stop" }));
    const rok = Date.now() + 6_000; // rok zapisnika v mostu je 3 s
    while ((!zaprto || klicTeceZdaj(root, ura.zdaj)) && Date.now() < rok) await new Promise((r) => setTimeout(r, 20));
    assert.equal(zakljucekKlican, true, "predpogoj: most je zakljucek zapisa res poklical");
    assert.equal(zaprto, true, "povezava s klicateljem se zapre kljub visecemu zapisniku");
    assert.equal(klicTeceZdaj(root, ura.zdaj), false, "linija je prosta za naslednjega klicatelja");
  });

  it("K1: zapis v vrsti, pocasnejsi od 3 s roka, se konca PRED zakljuckom zapisnika (vrstni red ostane)", async () => {
    const root = nova();
    const ura = { zdaj: 5_000_000 };
    const sid = "CA-LIVE-K1B";
    assert.equal(await prevzemiLinijo(root, sid, ura.zdaj), true);
    let zaprto = false;
    const red: string[] = [];
    const twilio: TwilioVrata = { poslji: () => undefined, zapri: () => void (zaprto = true) };
    const odv = {
      porabiZeton: () => ({ izid: "ok", from: "+38640000001" }),
      nalozi: async () => ({ setup: { setup: {} }, katalog: { company: { name: "P", trade: "", phone: "", address: "", hours: "", about: "" }, materials: [], products: [], zapiski: [], znanje: "" }, pozdrav: "Pozdravljeni, Lina, umetna inteligenca.", temaOdgovor: "x", oprostilo: "x", najdaljsiMinut: null }),
      odpriLive: async () => ({ poslji: () => undefined, zapri: () => undefined }),
      zapisnik: {
        // pocasen disk: prvi zapis v vrsti traja 3,5 s (dlje od roka mostu)
        zacni: () => new Promise<undefined>((r) => setTimeout(() => { red.push("zacni"); r(undefined); }, 3_500)),
        izrek: async () => undefined, odgovor: async () => undefined, vrzel: async () => undefined,
        cas: async () => null, povprasevanje: async () => ({ sprejeto: [], zavrnjeno: [] }),
        zakljuci: async () => { red.push("zakljuci"); },
      },
      zasedenost: { osvezi: (s: string) => osveziAktivniKlic(root, s, ura.zdaj), sprosti: (s: string) => sprostiAktivniKlic(root, s) },
      posnetek: async () => new Uint8Array(1600),
      ura: () => ura.zdaj,
      tikMs: 5,
    } as OdvisnostiMosta;
    const most = new LiveMost(twilio, odv);
    most.naSporocilo(JSON.stringify({ event: "connected" }));
    most.naSporocilo(JSON.stringify({ event: "start", start: { streamSid: "MZK1B", callSid: sid, mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 }, customParameters: { zeton: "z" } } }));
    await new Promise((r) => setTimeout(r, 200));
    most.naSporocilo(JSON.stringify({ event: "stop" }));
    const rok = Date.now() + 9_000;
    while (red.length < 2 && Date.now() < rok) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(red, ["zacni", "zakljuci"], "zakljucek zapisnika ne prehiti zapisov v vrsti");
    while (!zaprto && Date.now() < rok) await new Promise((r) => setTimeout(r, 20));
    assert.equal(zaprto, true);
    assert.equal(klicTeceZdaj(root, ura.zdaj), false);
  });

  it("K1: zapis v vrsti visi za vedno - zakljucek (stanje klica, izbris posnetkov) se vseeno izvede, natanko enkrat", async () => {
    const root = nova();
    const ura = { zdaj: 5_000_000 };
    const sid = "CA-LIVE-K1C";
    assert.equal(await prevzemiLinijo(root, sid, ura.zdaj), true);
    let zaprto = false;
    let zakljuckov = 0;
    const twilio: TwilioVrata = { poslji: () => undefined, zapri: () => void (zaprto = true) };
    const odv = {
      porabiZeton: () => ({ izid: "ok", from: "+38640000001" }),
      nalozi: async () => ({ setup: { setup: {} }, katalog: { company: { name: "P", trade: "", phone: "", address: "", hours: "", about: "" }, materials: [], products: [], zapiski: [], znanje: "" }, pozdrav: "Pozdravljeni, Lina, umetna inteligenca.", temaOdgovor: "x", oprostilo: "x", najdaljsiMinut: null }),
      odpriLive: async () => ({ poslji: () => undefined, zapri: () => undefined }),
      zapisnik: {
        zacni: () => new Promise<undefined>(() => undefined), // zaklenjena datoteka: zapis se ne konca nikoli
        izrek: async () => undefined, odgovor: async () => undefined, vrzel: async () => undefined,
        cas: async () => null, povprasevanje: async () => ({ sprejeto: [], zavrnjeno: [] }),
        zakljuci: async () => { zakljuckov += 1; },
      },
      zasedenost: { osvezi: (s: string) => osveziAktivniKlic(root, s, ura.zdaj), sprosti: (s: string) => sprostiAktivniKlic(root, s) },
      posnetek: async () => new Uint8Array(1600),
      ura: () => ura.zdaj,
      tikMs: 5,
    } as OdvisnostiMosta;
    const most = new LiveMost(twilio, odv);
    most.naSporocilo(JSON.stringify({ event: "connected" }));
    most.naSporocilo(JSON.stringify({ event: "start", start: { streamSid: "MZK1C", callSid: sid, mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 }, customParameters: { zeton: "z" } } }));
    await new Promise((r) => setTimeout(r, 200));
    most.naSporocilo(JSON.stringify({ event: "stop" }));
    const rok = Date.now() + 9_000; // dva roka po 3 s
    while ((!zaprto || zakljuckov === 0) && Date.now() < rok) await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(zakljuckov, 1, "zakljucek natanko enkrat kljub visecemu zapisu");
    assert.equal(zaprto, true);
    assert.equal(klicTeceZdaj(root, ura.zdaj), false);
  });
});
