/**
 * NALOGA-77 dodatek 7, 9, 10: lokalni mozgani za tajnico in stikalo »Samo moje naprave (nic na internet)«.
 * Lazen fetch, zacasna mapa podatkov; nikjer pravega omrezja. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { activeBrain, obnoviKliceZaLokalnimi, odstraniLastniStreznik, readBrain, saveBrain, shraniLastniStreznik, uporabiLokalneZaKlice } from "./keys.server.ts";
import { klicZNadomestnim, type Mozgani } from "./izbira-mozganov.server.ts";
import { polishReplyIzid } from "./llm.server.ts";
import { sintetizirajVertex } from "./glas.server.ts";
import { odpriLiveWs } from "./live/odjemalec.server.ts";
import {
  jeMojaNaprava,
  nastaviSamoMojeNaprave,
  potrdiMojoNapravo,
  SPOROCILO_KLIC_NI_MOJA,
  SPOROCILO_SAMO_MOJE,
  zapisiMojoNapravo,
} from "./moje-naprave.server.ts";
import { callProvider, callProviderZOrodji, httpsFetch, omnirouteFetch } from "./providers.ts";

const praviFetch = globalThis.fetch;
const staroOkolje = process.env.LINA_DATA;
let dir = "";
let token = "";
let klici: string[] = [];

function odgovor(besedilo: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content: besedilo }, finish_reason: "stop" }] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "lina-n77-"));
  process.env.LINA_DATA = dir;
  token = await setupOwner("geslo-test-1234", dir);
  klici = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    klici.push(String(url));
    return odgovor("Lokalni odgovor.");
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = praviFetch;
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
  rmSync(dir, { recursive: true, force: true });
});

const LOKALNI = "http://127.0.0.1:18080/v1";
const LAN = "http://192.168.1.50:11434/v1";

describe("NALOGA-77 (7): tajnica dobi lokalne mozgane samo na uporabnikovi napravi", () => {
  it("custom na 127.0.0.1 brez potrditve: klic zavrnjen, nic ne gre v omrezje", async () => {
    const r = await callProvider({ provider: "custom", model: "lina-lokalni", key: "", naslov: LOKALNI, text: "Pozdravljeni", vsebinaKlica: true });
    assert.deepEqual(r, { ok: false, sporocilo: SPOROCILO_KLIC_NI_MOJA });
    assert.equal(klici.length, 0);
  });

  it("custom na napravi, ki jo je namestila Lina: klic gre na lokalni strežnik", async () => {
    await zapisiMojoNapravo(LOKALNI, "lina", dir);
    const r = await callProvider({ provider: "custom", model: "lina-lokalni", key: "", naslov: LOKALNI, text: "Pozdravljeni", vsebinaKlica: true });
    assert.deepEqual(r, { ok: true, text: "Lokalni odgovor." });
    assert.deepEqual(klici, [`${LOKALNI}/chat/completions`]);
  });

  it("zvok (prepis) lastni streznik se vedno zavrne", async () => {
    await zapisiMojoNapravo(LOKALNI, "lina", dir);
    const r = await callProvider({ provider: "custom", model: "m", key: "", naslov: LOKALNI, text: "x", audio: { mime: "audio/wav", data: "AAAA" } });
    assert.equal(r.ok, false);
    assert.equal(klici.length, 0);
  });

  it("orodja: custom z vsebino klica brez potrditve zavrnjen, s potrditvijo dovoljen", async () => {
    const s = [{ vloga: "uporabnik" as const, besedilo: "Pozdrav" }];
    const ne = await callProviderZOrodji({ provider: "custom", model: "m", key: "", naslov: LOKALNI }, s, [], { vsebinaKlica: true });
    assert.equal(ne.ok, false);
    await zapisiMojoNapravo(LOKALNI, "lina", dir);
    const da = await callProviderZOrodji({ provider: "custom", model: "m", key: "", naslov: LOKALNI }, s, [], { vsebinaKlica: true });
    assert.equal(da.ok, true);
  });

  it("activeBrain: kljuci.json custom + potrjena naprava = mozgani za klice; nov naslov potrditev izbrise", async () => {
    await shraniLastniStreznik({ naslov: LOKALNI, model: "lina-lokalni" }, token, dir);
    await assert.rejects(uporabiLokalneZaKlice(token, dir), /potrjeno napravo/);
    await zapisiMojoNapravo(LOKALNI, "lina", dir);
    const javno = await uporabiLokalneZaKlice(token, dir);
    assert.equal(javno.provider, "custom");
    assert.equal(javno.nastavljen, true);
    assert.deepEqual(await activeBrain(dir), { provider: "custom", model: "lina-lokalni", key: "", naslov: LOKALNI });
    // isti naslov znova shranjen: potrditev ostane
    await shraniLastniStreznik({ naslov: LOKALNI, model: "lina-lokalni" }, token, dir);
    assert.equal((await activeBrain(dir))?.provider, "custom");
    // drug naslov: nova naprava, brez potrditve tajnica nima mozganov (ne tuj streznik)
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:18081/v1", model: "lina-lokalni" }, token, dir);
    assert.equal(await activeBrain(dir), null);
    assert.equal((await readBrain(token, dir)).nastavljen, false);
  });

  it("slepi pregled 77 #5: izbira za klice je vezana na naslov - pozneje potrjena druga naprava klicev ne dobi sama", async () => {
    await shraniLastniStreznik({ naslov: LOKALNI, model: "lina-lokalni" }, token, dir);
    await zapisiMojoNapravo(LOKALNI, "lina", dir);
    await uporabiLokalneZaKlice(token, dir);
    await shraniLastniStreznik({ naslov: LAN, model: "m" }, token, dir);
    await potrdiMojoNapravo(LAN, token, dir);
    assert.equal(await activeBrain(dir), null);
  });

  it("slepi pregled 77 #4: odstranjen lastni strežnik ni več potrjena naprava", async () => {
    await shraniLastniStreznik({ naslov: LAN, model: "m" }, token, dir);
    await potrdiMojoNapravo(LAN, token, dir);
    await odstraniLastniStreznik(token, dir);
    assert.equal(await jeMojaNaprava(LAN, dir), false);
  });
});

describe("NALOGA-77 (10): naprava v domacem omrezju", () => {
  it("zasebni naslov s potrditvijo dovoljen, brez potrditve zavrnjen, javni naslova ni mogoce potrditi", async () => {
    const klic = () => callProvider({ provider: "custom", model: "m", key: "", naslov: LAN, text: "x", vsebinaKlica: true });
    assert.equal((await klic()).ok, false);
    await potrdiMojoNapravo(LAN, token, dir);
    assert.equal((await klic()).ok, true);
    assert.equal(await jeMojaNaprava("http://192.168.1.51:11434/v1", dir), false, "druga naprava v istem Wi-Fi ni potrjena");
    await assert.rejects(potrdiMojoNapravo("https://api.example.com/v1", token, dir), /domačem omrežju/);
    await assert.rejects(potrdiMojoNapravo("http://8.8.8.8/v1", token, dir));
    await assert.rejects(potrdiMojoNapravo(LAN, null, dir));
  });

  it("prehoda v oblak na tem racunalniku (OmniRoute, freellmapi) ni mogoce potrditi kot moje naprave", async () => {
    await assert.rejects(potrdiMojoNapravo("http://127.0.0.1:20128/v1", token, dir), /prehod/);
    mkdirSync(path.join(dir, "freellmapi"), { recursive: true });
    writeFileSync(path.join(dir, "freellmapi", ".env"), "ENCRYPTION_KEY=x\nPORT=3192\nHOST_BIND=127.0.0.1\n");
    await assert.rejects(potrdiMojoNapravo("http://127.0.0.1:3192/v1", token, dir), /prehod/);
    await potrdiMojoNapravo("http://127.0.0.1:11434/v1", token, dir);
  });

  it("slepi pregled 77 #4: prehod, namescen PO potrditvi na istih vratih, ni vec moja naprava (preverba ob uporabi)", async () => {
    await potrdiMojoNapravo("http://127.0.0.1:3193/v1", token, dir);
    assert.equal(await jeMojaNaprava("http://127.0.0.1:3193/v1", dir), true);
    mkdirSync(path.join(dir, "freellmapi"), { recursive: true });
    writeFileSync(path.join(dir, "freellmapi", ".env"), "PORT=3193\n");
    assert.equal(await jeMojaNaprava("http://127.0.0.1:3193/v1", dir), false);
  });
});

describe("NALOGA-77 (9): stikalo »Samo moje naprave«", () => {
  it("vklopljeno: oblacni ponudnik in OmniRoute zavrnjena brez omrezja, tudi v pogovoru z asistentko in z orodji", async () => {
    await nastaviSamoMojeNaprave(true, token, dir);
    const oblak = await callProvider({ provider: "openai", model: "gpt-4o-mini", key: "sk-test-123456789", text: "x", vsebinaKlica: false });
    assert.deepEqual(oblak, { ok: false, sporocilo: SPOROCILO_SAMO_MOJE });
    const omni = await callProvider({ provider: "omniroute", model: "auto", key: "om-test-1", naslov: "http://127.0.0.1:20128/v1", text: "x", vsebinaKlica: false });
    assert.equal(omni.ok, false);
    const orodja = await callProviderZOrodji({ provider: "gemini", model: "gemini-2.5-flash", key: "AIza-test-12345" }, [{ vloga: "uporabnik", besedilo: "x" }], []);
    assert.equal(orodja.ok, false);
    const neznan = await callProvider({ provider: "custom", model: "m", key: "", naslov: LAN, text: "x", vsebinaKlica: false });
    assert.deepEqual(neznan, { ok: false, sporocilo: SPOROCILO_SAMO_MOJE }, "nepotrjena naprava v LAN tudi za asistentko ne");
    assert.equal(klici.length, 0);
    await zapisiMojoNapravo(LOKALNI, "lina", dir);
    const lokalno = await callProvider({ provider: "custom", model: "m", key: "", naslov: LOKALNI, text: "x", vsebinaKlica: false });
    assert.equal(lokalno.ok, true);
    assert.deepEqual(klici, [`${LOKALNI}/chat/completions`]);
  });

  it("slepi pregled 77 #1: skupni tocki httpsFetch in omnirouteFetch (preizkusni klici, seznam modelov, govor) zavrneta", async () => {
    await nastaviSamoMojeNaprave(true, token, dir);
    await assert.rejects(httpsFetch("https://api.openai.com/v1/models"), /Samo moje naprave/);
    await assert.rejects(omnirouteFetch("http://127.0.0.1:20128/v1/models"), /Samo moje naprave/);
    assert.equal(klici.length, 0);
  });

  it("izklopljeno: oblacni ponudnik dela kot prej", async () => {
    await nastaviSamoMojeNaprave(false, token, dir);
    const r = await callProvider({ provider: "openai", model: "gpt-4o-mini", key: "sk-test-123456789", text: "x", vsebinaKlica: false });
    assert.equal(r.ok, true);
  });

  it("pokvarjena datoteka stikala = vklopljeno (ob dvomu nic na internet)", async () => {
    writeFileSync(path.join(dir, "samo-moje-naprave.json"), "{pokvarjeno");
    const r = await callProvider({ provider: "openai", model: "gpt-4o-mini", key: "sk-test-123456789", text: "x", vsebinaKlica: false });
    assert.equal(r.ok, false);
    assert.equal(klici.length, 0);
  });

  it("samo lastnik sme preklopiti stikalo", async () => {
    await assert.rejects(nastaviSamoMojeNaprave(true, null, dir));
  });
});

describe("NALOGA-77 svetovalec: prava pot tajnice, obnova, preklop, govor", () => {
  it("tajnica skozi polishReplyIzid (obrat klica): lokalni na potrjeni napravi odgovori", async () => {
    await shraniLastniStreznik({ naslov: LOKALNI, model: "lina-lokalni" }, token, dir);
    await zapisiMojoNapravo(LOKALNI, "lina", dir);
    await uporabiLokalneZaKlice(token, dir);
    const odg = await polishReplyIzid("Klicatelj želi dve paleti opeke.", dir);
    assert.equal(odg, "Lokalni odgovor.");
    assert.deepEqual(klici, [`${LOKALNI}/chat/completions`]);
  });

  it("odstranitev lokalnih vrne klicem prejšnje možgane (oblak)", async () => {
    await saveBrain({ provider: "openai", key: "sk-test-1234567890abcdef", model: "gpt-4o-mini" }, token, dir);
    await shraniLastniStreznik({ naslov: LOKALNI, model: "lina-lokalni" }, token, dir);
    await zapisiMojoNapravo(LOKALNI, "lina", dir);
    await uporabiLokalneZaKlice(token, dir);
    assert.equal((await activeBrain(dir))?.provider, "custom");
    await obnoviKliceZaLokalnimi(LOKALNI, dir);
    const b = await activeBrain(dir);
    assert.equal(b?.provider, "openai");
    assert.equal(b?.key, "sk-test-1234567890abcdef");
  });

  it("točka 4: padel lokalni -> preklop na oblak; s stikalom -> jasno sporočilo, nič v oblak", async () => {
    await potrdiMojoNapravo(LAN, token, dir);
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      klici.push(u);
      if (u.startsWith("http://192.168.")) throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
      return odgovor("Oblak odgovori.");
    }) as typeof fetch;
    const red = [
      // lokalni mozgani Line (moc iz meritve, privzeto 1) in mocnejsi oblak: obstojeci preklop gre samo na enako ali bolj mocnega
      { provider: "custom", model: "lina-lokalni", key: "", naslov: LAN },
      { provider: "openai", model: "gpt-4o", key: "sk-test-123456789" },
    ] as unknown as Mozgani[];
    const klic = (m: Mozgani) => callProvider({ ...m, text: "x", vsebinaKlica: false });
    const brez = await klicZNadomestnim({ stopnja: "preprosto", razlog: "t", red }, klic);
    assert.deepEqual(brez.rezultat, { ok: true, text: "Oblak odgovori." });
    await nastaviSamoMojeNaprave(true, token, dir);
    klici = [];
    const s = await klicZNadomestnim({ stopnja: "preprosto", razlog: "t", red }, klic);
    assert.equal(s.rezultat.ok, false);
    assert.ok(!klici.some((u) => u.startsWith("https://")), "nič v oblak");
  });

  it("stikalo: Gemini Live in sinteza Vertex zavrneta, preden kaj gre ven", async () => {
    await nastaviSamoMojeNaprave(true, token, dir);
    let zeton = 0;
    await assert.rejects(
      odpriLiveWs({ naslov: "ws://127.0.0.1:9/x", zeton: async () => (zeton++, "z") })({ setup: {} as never, onSporocilo: () => {}, onZaprto: () => {} } as never),
      /Samo moje naprave/,
    );
    assert.equal(zeton, 0);
    await assert.rejects(sintetizirajVertex("Pozdravljeni.", "projekt-test", { fetch: globalThis.fetch, zeton: async () => (zeton++, "z") }), /Samo moje naprave/);
    assert.equal(zeton, 0);
    assert.equal(klici.length, 0);
  });
});
