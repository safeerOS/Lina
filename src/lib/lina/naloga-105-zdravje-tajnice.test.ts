/**
 * NALOGA-105 (lastnik: »Ce prijava google potece ce ima uporabnik vnesenih vec api prijav bi morala tajnica in asistentka tudi
 * delovati brez google prijave.«): pregled zdravja tajnice na racunalniku v kartici »Kaj potrebuje vas« - »deluje prek nadomestka«,
 * ko je glavni v verigi klica izlocen, »brez delujoce poti«, ko so izloceni vsi. Samo branje: brez omrezja, brez nove izlocitve.
 * Izmisljeni kljuci, brez pravega omrezja. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { zabeleziZdravjePrijave } from "./google-prijava-stanje.ts";
import { RED_VIROV, SIDRO_VIRA, STRAN_VIRA, vrsticePotreb, zdravjeTajnice, type IzidVira } from "./kaj-potrebuje-tebe.ts";
import { kajPotrebujeTebe } from "./kaj-potrebuje-tebe.server.ts";
import { saveBrain } from "./keys.server.ts";
import { izloci, jeIzlocen, odprteIzlocitve, pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { verigaKlica } from "./preklop-ponudnikov.server.ts";
import { mapaPrijave } from "./google-poti.server.ts";
import { potAdc } from "./prijava-google.server.ts";
import { writeJson } from "./store.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n105-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
const okolje: Record<string, string | undefined> = {};
let zahtevkov = 0;

beforeEach(() => {
  for (const ime of ["LINA_DATA", "OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) okolje[ime] = process.env[ime];
  for (const ime of ["OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) delete process.env[ime];
  pocistiIzlocitve();
  zabeleziZdravjePrijave("neznano");
  zahtevkov = 0;
  // saveBrain(vertex) v pripravi sprozi ogrevanje povezav po 1 s (obnoviOsvezevanjePoMenjavi); pod obremenitvijo je padlo v merjeni
  // del preizkusa (HEAD /generate_204) in stelo kot klic pregleda. Ogrevanje ni predmet tega preizkusa.
  nastaviOgrevanjeZaPreizkus(async () => {});
  // pregled zdravja ne sme nicesar poslati navzven (tudi ne preizkusnega klica modela)
  globalThis.fetch = (async () => {
    zahtevkov++;
    throw new Error("pregled zdravja ne sme klicati omrezja");
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  pocistiIzlocitve();
  zabeleziZdravjePrijave("neznano");
  for (const [ime, v] of Object.entries(okolje)) {
    if (v === undefined) delete process.env[ime];
    else process.env[ime] = v;
  }
});

async function lastnik(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  // 0.2.44 S1(a): vrstica tajnice je samo, ce racunalnik streze klicem - tu glas telefona (brez njega vrstice ni: kaj-potrebuje-google-ne-uporabljam.test.ts)
  await writeJson(dir, "glas-telefon.json", { vklop: true });
  return { dir, token: await setupOwner("geslo-test-1234", dir) };
}

/** Gemini, Claude in na koncu Vertex (zadnji shranjen = ponudnik za klice, lastnikov primer s prijavo Google). */
async function vertexZNadomestki(): Promise<{ dir: string; token: string }> {
  const o = await lastnik();
  await saveBrain({ provider: "gemini", model: "gemini-3.8-flash", key: "AIzaIzmisljenKljucGemini0105xxxxxxxxxx" }, o.token, o.dir);
  await saveBrain({ provider: "claude", model: "claude-sonnet-5-5", key: "sk-ant-izmisljen-kljuc-claude-0105" }, o.token, o.dir);
  await saveBrain({ provider: "vertex", model: "gemini-3-flash-preview", project: "izmisljen-projekt" }, o.token, o.dir);
  return o;
}

const tajnica = async (dir: string, token: string) => (await kajPotrebujeTebe(token, dir)).viri.find((v) => v.vir === "tajnica");

describe("NALOGA-105: cista logika (po vzorcu telefona)", () => {
  it("glavni deluje -> glavna; glavni izlocen -> prvi neizloceni je nadomestek; vsi izloceni -> brez; prazna veriga -> null", () => {
    assert.deepEqual(zdravjeTajnice([{ ponudnik: "vertex", izlocen: false }, { ponudnik: "gemini", izlocen: false }]), { pot: "glavna" });
    assert.deepEqual(zdravjeTajnice([{ ponudnik: "vertex", izlocen: true }, { ponudnik: "gemini", izlocen: false }]), { pot: "nadomestek", prek: "gemini" });
    assert.deepEqual(
      zdravjeTajnice([{ ponudnik: "vertex", izlocen: true }, { ponudnik: "gemini", izlocen: true }, { ponudnik: "claude", izlocen: false }]),
      { pot: "nadomestek", prek: "claude" },
    );
    assert.deepEqual(zdravjeTajnice([{ ponudnik: "vertex", izlocen: true }, { ponudnik: "gemini", izlocen: true }]), { pot: "brez" });
    assert.deepEqual(zdravjeTajnice([{ ponudnik: "grok", izlocen: true }]), { pot: "brez" }, "en sam kljuc, izlocen");
    assert.equal(zdravjeTajnice([]), null, "mozgani za klice niso nastavljeni: ni »ne deluje«");
  });

  it("vrstica tajnice je prva na kartici in odpre Nastavitve → Možgani", () => {
    assert.equal(RED_VIROV[0], "tajnica");
    assert.equal(STRAN_VIRA.tajnica, "nastavitve");
    assert.equal(SIDRO_VIRA.tajnica, "nast-mozgani");
    const viri: IzidVira[] = [
      { vir: "vprasanja", stevilo: 1, najstarejse: null },
      { vir: "tajnica", stevilo: 1, najstarejse: null, pot: "nadomestek", prek: "gemini" },
    ];
    assert.deepEqual(vrsticePotreb(viri).map((v) => v.vir), ["tajnica", "vprasanja"]);
  });
});

describe("NALOGA-105: kartica Kaj potrebuje vas (pravi podatki, prava veriga klica)", () => {
  it("lastnikov primer: prijava Google potekla, vnesena kljuca Gemini in Claude -> »deluje prek nadomestka«, ne rdece", async () => {
    const { dir, token } = await vertexZNadomestki();
    zabeleziZdravjePrijave("deluje");
    const v = await verigaKlica(dir);
    assert.equal(v[0]?.provider, "vertex", JSON.stringify(v.map((m) => m.provider)));
    assert.deepEqual(await tajnica(dir, token), { vir: "tajnica", stevilo: 0, najstarejse: null }, "prijava deluje: ni vrstice");
    zabeleziZdravjePrijave("potekla");
    const t = await tajnica(dir, token);
    assert.equal(t && "pot" in t ? t.pot : undefined, "nadomestek", JSON.stringify(t));
    assert.equal(t && "prek" in t ? t.prek : undefined, v.find((m) => m.provider !== "vertex")?.provider);
    assert.equal(t && "stevilo" in t ? t.stevilo : undefined, 1);
  });

  it("vsi v verigi klica izloceni -> »brez delujoce poti«", async () => {
    const { dir, token } = await vertexZNadomestki();
    zabeleziZdravjePrijave("potekla");
    for (const m of await verigaKlica(dir)) if (!jeIzlocen(m)) izloci(m, "kljuc");
    assert.deepEqual(await tajnica(dir, token), { vir: "tajnica", stevilo: 1, najstarejse: null, pot: "brez" });
  });

  it("zamenjan kljuc ali spet veljavna prijava -> vrstica izgine (ne steje starih izlocitev)", async () => {
    const { dir, token } = await vertexZNadomestki();
    zabeleziZdravjePrijave("potekla");
    assert.equal((await tajnica(dir, token) as { pot?: string }).pot, "nadomestek");
    zabeleziZdravjePrijave("deluje");
    assert.equal((await tajnica(dir, token) as { stevilo: number }).stevilo, 0);
  });

  it("brez mozganov za klice: vrstica se ne pokaze (nenastavljeno ni »brez delujoce poti«)", async () => {
    const { dir, token } = await lastnik();
    assert.deepEqual(await verigaKlica(dir), []);
    assert.deepEqual(await tajnica(dir, token), { vir: "tajnica", stevilo: 0, najstarejse: null });
  });

  it("samo branje: brez omrezja, brez nove izlocitve (pravilo »nikoli tiho nizje« in veriga ostaneta nespremenjena)", async () => {
    const { dir, token } = await vertexZNadomestki();
    zabeleziZdravjePrijave("potekla");
    const prej = JSON.stringify(odprteIzlocitve());
    await kajPotrebujeTebe(token, dir);
    await kajPotrebujeTebe(token, dir);
    assert.equal(zahtevkov, 0, "pregled ne klice omrezja");
    assert.equal(JSON.stringify(odprteIzlocitve()), prej, "pregled ne izloci in ne zabelezi nadomestka");
    assert.ok(!(await verigaKlica(dir)).slice(1).some((m) => jeIzlocen(m)), "nadomestki niso izloceni zaradi pregleda");
  });

  it("prijava se ni izmerjena (zagon): ni trditve »prek nadomestka« ali »brez poti« - z datoteko Line ali brez (privzeti ADC uporabnika)", async () => {
    const { dir, token } = await vertexZNadomestki();
    zabeleziZdravjePrijave("neznano");
    assert.deepEqual(await tajnica(dir, token), { vir: "tajnica", stevilo: 0, najstarejse: null }, "brez datoteke Line");
    const adc = potAdc(mapaPrijave(dir));
    mkdirSync(path.dirname(adc), { recursive: true });
    writeFileSync(adc, "{}");
    assert.deepEqual(await tajnica(dir, token), { vir: "tajnica", stevilo: 0, najstarejse: null }, "z datoteko Line");
  });

  it("samo lastnik", async () => {
    const { dir } = await vertexZNadomestki();
    await assert.rejects(kajPotrebujeTebe(null, dir));
  });
});
