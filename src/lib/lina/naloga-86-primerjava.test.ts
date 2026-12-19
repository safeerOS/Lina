/**
 * NALOGA-86 (1): slepa primerjava dveh mozganov. Brez pravih kljucev in omrezja: lazni fetch steje zahtevke.
 * Zaklene: pred glasom ni imena ponudnika ne modela, nakljucen vrstni red, glas razkrije in steje, shrani se samo tabela,
 * »Samo moje naprave« in izklopljeno stikalo ne posljeta nicesar, samo lastnik, en glas na primerjavo.
 * Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { saveBrain, shraniLastniStreznik } from "./keys.server.ts";
import { nastaviSamoMojeNaprave, SPOROCILO_SAMO_MOJE, zapisiMojoNapravo } from "./moje-naprave.server.ts";
import type { callProvider } from "./providers.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import {
  DATOTEKA_PRIMERJAVE,
  glasujPrimerjavo,
  jePrimerjavaVklopljena,
  nastaviPrimerjavo,
  stanjePrimerjave,
  zacniPrimerjavo,
} from "./primerjava-mozganov.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n86-primerjava-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
const KLJUC_GEMINI = "AIzaIzmisljenKljucGemini0086";
const KLJUC_CLAUDE = "sk-ant-izmisljen-kljuc-claude-0086";
const ODG_G = "Odgovor iz prvega vira o tisku majic.";
const ODG_C = "Odgovor iz drugega vira o tisku majic.";
const VPRASANJE = "Kako natisnem belo barvo na temno majico?";
const A = "gemini|gemini-3.5-flash-lite";
const B = "claude|claude-opus-5-5";
const LOKALNI = "http://127.0.0.1:3186/v1";
let zahtevki: string[] = [];
let staroOkolje: string | undefined;

beforeEach(() => {
  staroOkolje = process.env.LINA_DATA;
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  zahtevki = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = new URL(String(url instanceof Request ? url.url : url));
    zahtevki.push(u.hostname);
    if (u.hostname === "generativelanguage.googleapis.com") return Response.json({ candidates: [{ content: { parts: [{ text: ODG_G }] }, finishReason: "STOP" }] });
    if (u.hostname === "api.anthropic.com") return Response.json({ type: "message", content: [{ type: "text", text: ODG_C }], stop_reason: "end_turn" });
    if (u.hostname === "127.0.0.1") return Response.json({ choices: [{ message: { content: "Lokalni odgovor." }, finish_reason: "stop" }] });
    throw new Error(`nepricakovan naslov ${u.hostname}`);
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
});

async function pripravi(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: KLJUC_GEMINI }, token, dir);
  await saveBrain({ provider: "claude", model: "claude-opus-5-5", key: KLJUC_CLAUDE }, token, dir);
  zahtevki = [];
  return { dir, token };
}

describe("NALOGA-86 (1): slepa primerjava mozganov", () => {
  it("stikalo je privzeto vklopljeno; seznam ponudi oba lastnikova mozgana", async () => {
    const { dir, token } = await pripravi();
    assert.equal(await jePrimerjavaVklopljena(dir), true);
    const s = await stanjePrimerjave(token, dir);
    assert.equal(s.vklop, true);
    assert.deepEqual(s.mozgani.map((m) => m.id).sort(), [A, B].sort());
  });

  it("pred glasom odjemalec ne dobi ponudnika ne modela; oba odgovora prideta skupaj", async () => {
    const { dir, token } = await pripravi();
    const r = await zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, token, dir, { nakljucno: () => 0 });
    assert.deepEqual(Object.keys(r).sort(), ["id", "odgovori"]);
    assert.deepEqual(r.odgovori, [ODG_G, ODG_C]);
    const json = JSON.stringify(r);
    for (const ime of ["gemini", "Gemini", "claude", "Claude", "opus", "flash", "anthropic", "google"]) assert.ok(!json.includes(ime), `ime ${ime} pred glasom`);
    assert.deepEqual(zahtevki.sort(), ["api.anthropic.com", "generativelanguage.googleapis.com"]);
  });

  it("nakljucje zamenja vrstni red; glas razkrije pravega zmagovalca in steje", async () => {
    const { dir, token } = await pripravi();
    const r = await zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, token, dir, { nakljucno: () => 1 });
    assert.deepEqual(r.odgovori, [ODG_C, ODG_G]);
    const g = await glasujPrimerjavo({ id: r.id, glas: "1" }, token, dir);
    assert.match(g.prvi, /claude-opus-5-5/);
    assert.match(g.drugi, /gemini-3.5-flash-lite/);
    const claude = g.izidi.find((x) => x.id === B)!;
    const gemini = g.izidi.find((x) => x.id === A)!;
    assert.deepEqual([claude.zmage, claude.porazi, gemini.zmage, gemini.porazi], [1, 0, 0, 1]);
    // en glas na primerjavo
    await assert.rejects(glasujPrimerjavo({ id: r.id, glas: "2" }, token, dir), /ni več/);
  });

  it("izenaceno pristeje obema; na disk gre samo tabela (brez vprasanja in odgovorov)", async () => {
    const { dir, token } = await pripravi();
    const r = await zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, token, dir);
    await glasujPrimerjavo({ id: r.id, glas: "enako" }, token, dir);
    const disk = readFileSync(path.join(dir, DATOTEKA_PRIMERJAVE), "utf8");
    assert.ok(!disk.includes("majic") && !disk.includes("Odgovor iz"), "vsebina na disku");
    // cela podatkovna mapa (dnevniki porabe, filtra, revizija ...): ne vprasanje ne odgovora
    for (const ime of readdirSync(dir, { recursive: true }) as string[]) {
      const pot = path.join(dir, ime);
      if (!statSync(pot).isFile()) continue;
      const vsebina = readFileSync(pot).toString("utf8");
      for (const niz of ["belo barvo", "temno majico", ODG_G, ODG_C]) assert.ok(!vsebina.includes(niz), `»${niz}« v ${ime}`);
    }
    const z = JSON.parse(disk) as { izidi: Record<string, { izenaceno: number }> };
    assert.equal(z.izidi[A]!.izenaceno, 1);
    assert.equal(z.izidi[B]!.izenaceno, 1);
  });

  it("»Samo moje naprave«: cela primerjava zavrnjena, niti en zahtevek ne gre ven", async () => {
    const { dir, token } = await pripravi();
    await nastaviSamoMojeNaprave(true, token, dir);
    await assert.rejects(zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, token, dir), (e: Error) => e.message === SPOROCILO_SAMO_MOJE);
    assert.deepEqual(zahtevki, []);
  });

  it("»Samo moje naprave« z enim lokalnim (potrjena naprava) in enim oblakom: tudi lokalna polovica ne gre ven", async () => {
    const { dir, token } = await pripravi();
    await shraniLastniStreznik({ naslov: LOKALNI, key: "lokalni-izmisljen-kljuc-0086", model: "qwen3-8b", uporabiZaPogovor: false }, token, dir);
    await zapisiMojoNapravo(LOKALNI, "potrdil", dir);
    const lokalni = (await stanjePrimerjave(token, dir)).mozgani.find((m) => m.id.startsWith("custom|"));
    assert.ok(lokalni, "lokalni mozgani niso med izbiro");
    await nastaviSamoMojeNaprave(true, token, dir);
    zahtevki = [];
    await assert.rejects(zacniPrimerjavo({ vprasanje: VPRASANJE, a: lokalni.id, b: A }, token, dir), (e: Error) => e.message === SPOROCILO_SAMO_MOJE);
    assert.deepEqual(zahtevki, [], "polovica primerjave je sla ven");
  });

  it("klic ponudnika: izbrani model brez samodejne zamenjave in brez prehoda; »povratek« (drug model) ustavi primerjavo", async () => {
    const { dir, token } = await pripravi();
    const vhodi: Array<Parameters<typeof callProvider>[0]> = [];
    const klic: typeof callProvider = async (v) => (vhodi.push(v), { ok: true, text: `odgovor ${v.model}` });
    await zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, token, dir, { klic });
    assert.equal(vhodi.length, 2);
    for (const v of vhodi) {
      assert.equal(v.brezZamenjave, true);
      assert.equal((v.prehod as { vklop?: unknown } | undefined)?.vklop, false);
      assert.equal(v.vsebinaKlica, false);
      assert.ok((v.najvecZnakov ?? 0) >= 4000);
      // privzetek callProvider je 32 zetonov: brez izrecne meje bi bila odgovora odrezana
      assert.ok((v.maxTokens ?? 0) >= 1000, `maxTokens ${v.maxTokens}`);
    }
    const zamenjan: typeof callProvider = async (v) => ({ ok: true, text: "x", ...(v.provider === "gemini" ? { povratek: "Lina je preklopila na drug model." } : {}) });
    await assert.rejects(zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, token, dir, { klic: zamenjan }), /drug model/);
  });

  it("glas po izklopu stikala ni sprejet", async () => {
    const { dir, token } = await pripravi();
    const r = await zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, token, dir);
    await nastaviPrimerjavo(false, token, dir);
    await assert.rejects(glasujPrimerjavo({ id: r.id, glas: "1" }, token, dir), /izklopljena/);
    assert.deepEqual((await stanjePrimerjave(token, dir)).izidi, []);
  });

  it("izklopljeno stikalo zavrne primerjavo brez zahtevka; vklop jo vrne", async () => {
    const { dir, token } = await pripravi();
    assert.deepEqual(await nastaviPrimerjavo(false, token, dir), { vklop: false });
    await assert.rejects(zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, token, dir), /izklopljena/);
    assert.deepEqual(zahtevki, []);
    await nastaviPrimerjavo(true, token, dir);
    await zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, token, dir);
    assert.equal(zahtevki.length, 2);
  });

  it("samo lastnik; tuji ali enaki mozgani in prazno vprasanje so zavrnjeni brez zahtevka", async () => {
    const { dir, token } = await pripravi();
    await assert.rejects(zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, "napacen-zeton", dir));
    await assert.rejects(stanjePrimerjave(null, dir));
    await assert.rejects(nastaviPrimerjavo(false, null, dir));
    await assert.rejects(zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: A }, token, dir), /različna/);
    await assert.rejects(zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: "openai|gpt-x" }, token, dir), /niso med/);
    await assert.rejects(zacniPrimerjavo({ vprasanje: "  ", a: A, b: B }, token, dir), /vprašanje/);
    assert.deepEqual(zahtevki, []);
  });
});

describe("Pregled 0250 N22: glasovi v vrsti", () => {
  it("dva socasna glasova se oba pristejeta", async () => {
    const { dir, token } = await pripravi();
    const r1 = await zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, token, dir);
    const r2 = await zacniPrimerjavo({ vprasanje: VPRASANJE, a: A, b: B }, token, dir);
    await Promise.all([glasujPrimerjavo({ id: r1.id, glas: "enako" }, token, dir), glasujPrimerjavo({ id: r2.id, glas: "enako" }, token, dir)]);
    const z = JSON.parse(readFileSync(path.join(dir, DATOTEKA_PRIMERJAVE), "utf8")) as { izidi: Record<string, { izenaceno: number }> };
    assert.equal(z.izidi[A]?.izenaceno, 2);
    assert.equal(z.izidi[B]?.izenaceno, 2);
  });
});
