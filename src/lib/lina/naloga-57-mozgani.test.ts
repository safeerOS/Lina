/**
 * NALOGA-57: naucena izbira mozganov skozi PRAVI privzeti klic modela orkestratorja (klicModelaProgramiranja = privzetiKlicModela),
 * z laznim fetch (brez omrezja, izmisljeni kljuci). Primeri: vescina mozganov postavi model na prvo mesto; lastnikova izbira stopnje
 * ima prednost; ob nadaljevanju velja nacrt vescin, lokalni model ne; brez ucenja naloge ni preureditve. Plus ukazi kartice prek
 * ukazOrkestratorja (samo lastnik) in id mozganov iz kataloga je veljaven za binarni zapis.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { idVescine } from "./izkusnje-analiza.ts";
import { DIM } from "./izkusnje-model.ts";
import { jeIdMozganov } from "./izkusnje-zapis.server.ts";
import { NASTAVITVE_IZBIRE } from "./izbira-mozganov.server.ts";
import { saveBrain } from "./keys.server.ts";
import { klicModelaProgramiranja, ukazOrkestratorja } from "./orkestrator.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import type { SporociloOrodja } from "./providers.ts";
import { PRIPOROCENI_MODELI } from "./types.ts";
import { NASTAVITVE_UCENJA_IZKUSENJ } from "./ucenje-izkusenj.server.ts";

const praviFetch = globalThis.fetch;
let modeli: string[] = [];
let staroOkolje: string | undefined;
let mape: string[] = [];

beforeEach(() => {
  staroOkolje = process.env.LINA_DATA;
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  modeli = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url instanceof Request ? url.url : url));
    const telo = JSON.parse(String(init?.body ?? "{}")) as { model?: string };
    modeli.push(`${u.hostname} ${telo.model ?? decodeURIComponent(u.pathname.split("/models/")[1]?.split(":")[0] ?? "")}`);
    if (u.hostname === "generativelanguage.googleapis.com") return Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] });
    if (u.hostname === "openrouter.ai") return Response.json({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
    throw new Error(`nepricakovan naslov ${u.hostname}`);
  }) as typeof fetch;
});
afterEach(async () => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
  for (const m of mape) await rm(m, { recursive: true, force: true });
  mape = [];
});

const SONNET = "openrouter|anthropic/claude-sonnet-4"; // moc 3
const PRO = "gemini|gemini-3-pro"; // moc 4 - prvi po pravilih za »zahtevno«
const NALOGA = "o-00000000000000c1";

/** Dva lastnikova kljuca za programiranje (gemini pro, openrouter sonnet); izmisljena. */
async function pripravi(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-n57-moz-"));
  mape.push(dir);
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGemini0057" }, token, dir);
  await saveBrain({ provider: "openrouter", model: "anthropic/claude-sonnet-4", key: "sk-or-v1-izmisljen-kljuc-0057" }, token, dir);
  modeli = [];
  return { dir, token };
}
const vescinaMozganov = { id: idVescine("mozgani", "programiranje", SONNET), vrsta: "mozgani", tip: "programiranje", mozgani: SONNET, stanje: "sprejeta", odkritje: { n: 20, uspehov: 18, nPrimerjava: 20, uspehovPrimerjava: 6 }, ustvarjena: 1 };
/** Sprejet lokalni model, ki napove sibkejsi model: odmik +8, utez moci -10 (p(pro) ~ 0,12, p(sonnet) ~ 0,62). */
const modelZaSibkejsega = () => { const utezi = new Array<number>(DIM).fill(0); utezi[0] = 8; utezi[17] = -10; return { utezi, ucnih: 800, zadrzanih: 200, natancnostModela: 0.9, natancnostPravil: 0.5, natancnostVecine: 0.5, mcnemarZ: 5, sprejet: true, cas: 1 }; };

async function klic(dir: string, o: { uc: boolean; nadaljevanje?: boolean }): Promise<{ model: string; mozgani: string }> {
  let mozgani = "";
  const km = await klicModelaProgramiranja(dir, o.uc ? { naloga: NALOGA, tip: "programiranje", naMozgane: (m) => (mozgani = m) } : undefined);
  const sporocila: SporociloOrodja[] = [{ vloga: "uporabnik", besedilo: "Popravi funkcijo." }, ...(o.nadaljevanje ? [{ vloga: "asistent" as const, besedilo: "Najprej preberem datoteko." }, { vloga: "uporabnik" as const, besedilo: "Nadaljuj." }] : [])];
  const r = await km(sporocila, [], {});
  assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
  return { model: modeli.at(-1)!, mozgani };
}

describe("naloga 57: naucena izbira mozganov skozi privzeti klic modela", () => {
  it("brez vescine pravila izberejo najmocnejsega (gemini pro)", async () => {
    const { dir } = await pripravi();
    assert.match((await klic(dir, { uc: true })).model, /gemini-3-pro/);
  });

  it("sprejeta vescina mozganov postavi sonnet na prvo mesto; id mozganov je veljaven za zapis", async () => {
    const { dir } = await pripravi();
    await writeFile(path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({ vklopljen: true, vescine: [vescinaMozganov] }));
    const r = await klic(dir, { uc: true });
    assert.match(r.model, /^openrouter\.ai anthropic\/claude-sonnet-4$/);
    assert.equal(r.mozgani, SONNET);
    assert.equal(jeIdMozganov(r.mozgani), true);
  });

  it("lastnikova izbira za stopnjo ima prednost pred vescino", async () => {
    const { dir } = await pripravi();
    await writeFile(path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({ vklopljen: true, vescine: [vescinaMozganov] }));
    await writeFile(path.join(dir, NASTAVITVE_IZBIRE), JSON.stringify({ samodejno: true, prvi: { zahtevno: PRO } }));
    assert.match((await klic(dir, { uc: true })).model, /gemini-3-pro/);
  });

  it("nadaljevanje: nacrt vescin velja (isti model), lokalni model ne", async () => {
    const { dir } = await pripravi();
    await writeFile(path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({ vklopljen: true, vescine: [vescinaMozganov] }));
    assert.match((await klic(dir, { uc: true, nadaljevanje: true })).model, /claude-sonnet-4/, "vescina tudi ob nadaljevanju");
    const { dir: d2 } = await pripravi();
    await writeFile(path.join(d2, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({ vklopljen: true, vescine: [], model: modelZaSibkejsega() }));
    assert.match((await klic(d2, { uc: true })).model, /claude-sonnet-4/, "sprejet model na prvem obratu preuredi");
    assert.match((await klic(d2, { uc: true, nadaljevanje: true })).model, /gemini-3-pro/, "ob nadaljevanju model ne vpliva");
  });

  it("brez ucenja naloge (uc ni podan) ni preureditve, tudi s sprejeto vescino", async () => {
    const { dir } = await pripravi();
    await writeFile(path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({ vklopljen: true, vescine: [vescinaMozganov] }));
    assert.match((await klic(dir, { uc: false })).model, /gemini-3-pro/);
  });
});

describe("naloga 57: ukazi kartice prek ukazOrkestratorja", () => {
  it("pregled, stikalo in izbris samo z lastnikovo sejo", async () => {
    const { dir, token } = await pripravi();
    await writeFile(path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({ vklopljen: true, vescine: [vescinaMozganov] }));
    await assert.rejects(ukazOrkestratorja(null, { vrsta: "ucenje-pregled" }, dir));
    await assert.rejects(ukazOrkestratorja("napacen-zeton", { vrsta: "ucenje-stikalo", vklop: false }, dir));
    const p = await ukazOrkestratorja(token, { vrsta: "ucenje-pregled" }, dir);
    assert.equal(p.ucenjeIzkusenj?.vklopljen, true);
    assert.deepEqual(p.ucenjeIzkusenj?.vescine.map((v) => v.id), [vescinaMozganov.id]);
    assert.equal((await ukazOrkestratorja(token, { vrsta: "ucenje-vescina", vescina: vescinaMozganov.id, vklop: false }, dir)).ucenjeIzkusenj?.vescine[0]?.izklop, true);
    assert.deepEqual((await ukazOrkestratorja(token, { vrsta: "ucenje-izbrisi", vescina: vescinaMozganov.id }, dir)).ucenjeIzkusenj?.vescine, []);
    assert.equal((await ukazOrkestratorja(token, { vrsta: "ucenje-stikalo", vklop: false }, dir)).ucenjeIzkusenj?.vklopljen, false);
    await assert.rejects(ukazOrkestratorja(token, { vrsta: "ucenje-neznano" }, dir));
  });
});

it("id mozganov iz kataloga priporocenih modelov je veljaven za binarni zapis", () => {
  for (const [ponudnik, seznam] of Object.entries(PRIPOROCENI_MODELI)) for (const m of seznam) assert.equal(jeIdMozganov(`${ponudnik}|${m}`), true, `${ponudnik}|${m}`);
  assert.equal(jeIdMozganov("custom|moj model z presledki"), false);
});

describe("S7: orkestrator ob zasebnem pravilu ne poslje prebranih podatkov v oblak", () => {
  it("z izidom orodja v pogovoru: 0 zahtevkov in posten razlog; brez izida (samo cilj) oblak sme", async () => {
    const { dir } = await pripravi();
    await writeFile(path.join(dir, NASTAVITVE_IZBIRE), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
    const km = await klicModelaProgramiranja(dir);
    const sPodatki: SporociloOrodja[] = [
      { vloga: "uporabnik", besedilo: "Popravi funkcijo." },
      { vloga: "asistent", besedilo: "", klici: [{ id: "k1", ime: "preberi_datoteko", argumenti: { pot: "a.ts" } }] },
      { vloga: "orodje", id: "k1", ime: "preberi_datoteko", rezultat: "zasebna vsebina datoteke" },
    ];
    const r = await km(sPodatki, [], {});
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.sporocilo, /^Zasebno pravilo je vklopljeno/);
    assert.equal(modeli.length, 0);
    const km2 = await klicModelaProgramiranja(dir);
    const sPorocilom: SporociloOrodja[] = [
      { vloga: "uporabnik", besedilo: "Popravi funkcijo." },
      { vloga: "asistent", besedilo: "", klici: [{ id: "k2", ime: "porocaj_vmesno", argumenti: { besedilo: "Zacenjam." } }] },
      { vloga: "orodje", id: "k2", ime: "porocaj_vmesno", rezultat: "ok" },
    ];
    assert.equal((await km2(sPorocilom, [], {})).ok, true, "vmesno porocilo ni podatek (kot imaPodatke)");
    assert.equal((await km2([{ vloga: "uporabnik", besedilo: "Popravi funkcijo." }], [], {})).ok, true);
  });
});
