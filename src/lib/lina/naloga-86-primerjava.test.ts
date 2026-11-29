/**
 * NALOGA-86 (1): slepa primerjava dveh mozganov. Brez pravih kljucev in omrezja: lazni fetch steje zahtevke.
 * Zaklene: pred glasom ni imena ponudnika ne modela, nakljucen vrstni red, glas razkrije in steje, shrani se samo tabela,
 * »Samo moje naprave« in izklopljeno stikalo ne posljeta nicesar, samo lastnik, en glas na primerjavo.
 * Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { saveBrain } from "./keys.server.ts";
import { nastaviSamoMojeNaprave, SPOROCILO_SAMO_MOJE } from "./moje-naprave.server.ts";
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
