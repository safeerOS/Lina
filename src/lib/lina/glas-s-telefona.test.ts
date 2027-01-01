/**
 * Lastnik 1. 1. 2027: prijava Google s telefona za Linin glas velja tudi brez izbire Vertexa, a samo z izrecnim stikalom in samo za glas.
 * Brez omrezja: izdajatelj zetonov in sinteza sta lazna; zetoni in projekti so izmisljeni.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { nastaviIzdajateljaZaPreizkus, pozabiZeton, vertexAccessToken, zetonSamoZaGlas } from "./adc.server.ts";
import { setupOwner } from "./auth.server.ts";
import { tF } from "./besedila-founderos.ts";
import { nastaviGlasSTelefona, stanjeGlasaSTelefona } from "./glas-s-telefona.server.ts";
import { glasNaVoljo, liveNaVoljo } from "./glas.server.ts";
import { nastaviGoogleNeUporabljam } from "./google-ne-uporabljam.server.ts";
import { PRIJAVA_TELEFONA_POTEKLA, zabeleziZdravjePrijave, zdravjePrijave } from "./google-prijava-stanje.ts";
import { prejetaPrijavaVertex, prijavaSamoZaGlas, saveBrain } from "./keys.server.ts";
import { izmenjajKljuce } from "./kljuci-mozganov.server.ts";
import { javniKljucPara, kljucPara, noviParKljucev, sestaviVertex, zaZico, type ZapisKljuca } from "./kljuci-mozganov.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-glas-tel-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const OKOLJE = ["LINA_DATA", "LINA_LLM", "GOOGLE_APPLICATION_CREDENTIALS"] as const;
const staro = Object.fromEntries(OKOLJE.map((i) => [i, process.env[i]]));
const TEL = "n-0123456789abcdef";
const ZETON = "1//0gTESTosvezitveni-zeton_izmisljen-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

let klici = 0;
let odgovor: { status: number; telo: unknown };
beforeEach(() => {
  klici = 0;
  odgovor = { status: 200, telo: { access_token: "ya29.izmisljen-dostopni", expires_in: 3600 } };
  nastaviIzdajateljaZaPreizkus(async () => (klici++, odgovor));
  process.env.LINA_LLM = "1";
  process.env.GOOGLE_APPLICATION_CREDENTIALS = path.join(KOREN, "ni-datoteke.json"); // brez privzetega ADC
  pozabiZeton();
  zabeleziZdravjePrijave("neznano");
});
afterEach(() => {
  nastaviIzdajateljaZaPreizkus(null);
  pozabiZeton();
  for (const i of OKOLJE) {
    if (staro[i] === undefined) delete process.env[i];
    else process.env[i] = staro[i];
  }
});

/** Racunalnik z NVIDIA za klice in prijavo Google, prejeto s telefona. */
async function racunalnik() {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const lastnik = await setupOwner("geslo-test-1234", dir);
  await saveBrain({ provider: "nvidia", key: "nvapi-izmisljen-test-kljuc-0001" }, lastnik, dir);
  const par = noviParKljucev();
  let javni: string | null = null;
  const poslji = async (zeton: string | null) => {
    const vrednost = zeton ? sestaviVertex("projekt-telefona-1", zeton)! : "";
    const z: ZapisKljuca[] = vrednost
      ? [{ id: createHash("sha256").update(`lina-vertex-id-v1|${vrednost}`, "utf8").digest("hex").slice(0, 16), ponudnik: "vertex", oznaka: "Google Cloud", cas: Date.now(), naprava: TEL, izbrisan: false, prej: "", vrednost }]
      : [];
    const k = javni ? kljucPara(par.zasebni, javniKljucPara(javni)!, TEL) : null;
    javni = (await izmenjajKljuce(TEL, par.javni, k ? z.map((x) => zaZico(x, k, "telefon-racunalnik")) : [], new Set([TEL]), dir, { zdaj: () => Date.now() })).javni;
  };
  await poslji(null);
  return { dir, lastnik, poslji };
}

test("privzeto izklopljeno: prejeta prijava brez izbire Vertexa glasu ne da; vklopi jo samo lastnik", async () => {
  const { dir, lastnik, poslji } = await racunalnik();
  await poslji(ZETON);
  assert.equal(await glasNaVoljo(dir), false);
  assert.deepEqual(await stanjeGlasaSTelefona(lastnik, dir), { da: false, stanje: "izklopljeno" });
  await assert.rejects(() => nastaviGlasSTelefona(true, null, dir));
  assert.equal(await glasNaVoljo(dir), false);
});

test("vklopljeno: glas dela, mozgani Vertex in pot Live pa prijave s telefona se vedno ne dobijo", async () => {
  const { dir, lastnik, poslji } = await racunalnik();
  await poslji(ZETON);
  assert.deepEqual(await nastaviGlasSTelefona(true, lastnik, dir), { da: true, stanje: "pripravljeno" });
  assert.equal(await glasNaVoljo(dir), true);
  assert.equal(await liveNaVoljo(dir), false);
  const p = await prijavaSamoZaGlas(dir);
  assert.equal(p?.projekt, "projekt-telefona-1");
  assert.deepEqual(await Promise.all([zetonSamoZaGlas(p!), zetonSamoZaGlas(p!)]), ["ya29.izmisljen-dostopni", "ya29.izmisljen-dostopni"]);
  await zetonSamoZaGlas(p!);
  assert.equal(klici, 1, "hkratni in naslednji kosi glasu delijo en zeton");
  assert.equal(await prejetaPrijavaVertex(dir), null);
  await assert.rejects(vertexAccessToken(), "zeton glasu ne sme priti do mozganov");
  assert.equal(klici, 1);
});

test("izklop takoj ustavi glas; »Googla ne uporabljam« ima prednost pred stikalom", async () => {
  const { dir, lastnik, poslji } = await racunalnik();
  await poslji(ZETON);
  await nastaviGlasSTelefona(true, lastnik, dir);
  await nastaviGoogleNeUporabljam(true, lastnik, dir);
  assert.equal(await glasNaVoljo(dir), false);
  assert.equal((await stanjeGlasaSTelefona(lastnik, dir)).stanje, "google_izklopljen");
  await nastaviGoogleNeUporabljam(false, lastnik, dir);
  assert.equal(await glasNaVoljo(dir), true);
  await nastaviGlasSTelefona(false, lastnik, dir);
  assert.equal(await glasNaVoljo(dir), false);
});

test("potekla prijava: glas ni na voljo, zdravje druge prijave ostane; nova prijava s telefona ga vrne", async () => {
  const { dir, lastnik, poslji } = await racunalnik();
  await poslji(ZETON);
  await nastaviGlasSTelefona(true, lastnik, dir);
  odgovor = { status: 400, telo: { error: "invalid_grant" } };
  await assert.rejects(zetonSamoZaGlas((await prijavaSamoZaGlas(dir))!), { message: PRIJAVA_TELEFONA_POTEKLA });
  assert.equal(await glasNaVoljo(dir), false);
  assert.equal((await stanjeGlasaSTelefona(lastnik, dir)).stanje, "potekla");
  assert.equal(zdravjePrijave(), "neznano");
  // ista prijava po drugi napaki (omrezje, 500) ni potekla
  pozabiZeton();
  odgovor = { status: 500, telo: null };
  await assert.rejects(zetonSamoZaGlas((await prijavaSamoZaGlas(dir))!));
  assert.equal(await glasNaVoljo(dir), true);
});

test("brez prijave s telefona in z lastno prijavo: stanje pove, kaj velja", async () => {
  const { dir, lastnik, poslji } = await racunalnik();
  assert.deepEqual(await nastaviGlasSTelefona(true, lastnik, dir), { da: true, stanje: "ni_prijave" });
  assert.equal(await glasNaVoljo(dir), false);
  await poslji(ZETON);
  await mkdir(path.join(dir, "google-prijava"), { recursive: true });
  await writeFile(path.join(dir, "google-prijava", "application_default_credentials.json"), "{}");
  assert.equal(await prijavaSamoZaGlas(dir), null);
  assert.equal((await stanjeGlasaSTelefona(lastnik, dir)).stanje, "lastna");
});

test("vmesnik: stikalo je v Povezavah, vsako stanje ima slovensko in anglesko besedilo", () => {
  const vir = readFileSync(new URL("../../components/lina2/kaj-potrebuje-tebe.tsx", import.meta.url), "utf8");
  assert.match(vir, /nastaviGlasSTelefonaFn\(\{ data: \{ da \} \}\)/);
  for (const s of ["pripravljeno", "ni_prijave", "potekla", "lastna", "google_izklopljen"] as const) {
    assert.notEqual(tF(`glasSTelefona_${s}`, "sl"), tF(`glasSTelefona_${s}`, "en"), s);
  }
});
