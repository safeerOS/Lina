/**
 * Preverba virov skozi pravo pot pogovora (asistentPogovor), lastnik 25. 12. 2026: izmisljena povezava, opomba in sklic v odgovoru
 * modela niso klikljivi in so oznaceni; naslov, ki ga je dal lastnik, ostane; odgovor iz dokumentov nosi znacke virov z izsekom.
 * Lazni model na 127.0.0.1 (lasten streznik), brez pravega omrezja.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { asistentPogovor, asistentZgodovina, naslovaLastnika, type SporociloAsistenta } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { nastaviDokumente } from "./dokumenti-podjetja.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { klikljiviNaslovi } from "./preverba-virov.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-viri-pogovor-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
const NASLOV = "http://127.0.0.1:3193/v1";
let staroOkolje: string | undefined;
let odgovor = "V redu.";

beforeEach(() => {
  staroOkolje = process.env.LINA_DATA;
  globalThis.fetch = (async (url: string | URL | Request) => {
    if (!String(url).startsWith(NASLOV)) throw new Error(`omrezje mimo laznika: ${String(url)}`);
    return new Response(JSON.stringify({ choices: [{ message: { content: odgovor }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
});

async function pripravi(zDokumenti: boolean): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await shraniLastniStreznik({ naslov: NASLOV, key: "freellmapi-izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: true }, token, dir);
  const mapa = path.join(dir, "moji-dokumenti");
  await mkdir(mapa);
  await writeFile(path.join(mapa, "vzdrzevanje.txt"), "Garancija za popravila velja šest mesecev od dneva popravila.");
  if (zDokumenti) await nastaviDokumente(token, { mapa }, dir);
  else await nastaviDokumente(token, { vklop: false }, dir);
  return { dir, token };
}

const zadnje = (z: SporociloAsistenta[]) => z[z.length - 1]!;

describe("preverba virov v poti pogovora", () => {
  it("izmisljena povezava, opomba in sklic niso klikljivi; sporocilo je oznaceno kot brez preverjenih virov", async () => {
    const { dir, token } = await pripravi(false);
    odgovor = "Po sodbi [VS RS](https://sodna-praksa-lazna.example/ips-12) velja rok 8 dni.[^1] Glej tudi https://phish.example/prijava in [V3].\n\n[^1]: Zakon o primeru, https://uradni-lazni.example/zakon";
    const izid = await asistentPogovor("Kakšen je rok za pritožbo?", token, dir);
    assert.equal(izid.ok, true);
    const s = zadnje(izid.zgodovina);
    assert.deepEqual(klikljiviNaslovi(s.besedilo), []);
    assert.match(s.besedilo, /nepreverjen vir: https\[:\]\/\/sodna-praksa-lazna\.example\/ips-12/);
    assert.match(s.besedilo, /https\[:\]\/\/phish\.example\/prijava \[nepreverjen vir\]/);
    assert.equal(s.besedilo.includes("[^1]"), false);
    assert.equal(s.besedilo.includes("uradni-lazni"), false);
    assert.equal(s.brezPreverjenihVirov, true);
    assert.equal(s.viri, undefined);
  });

  it("naslov, ki ga je dal lastnik (tudi v prejsnjem sporocilu), ostane klikljiv; navaden odgovor ni oznacen", async () => {
    const { dir, token } = await pripravi(false);
    odgovor = "Prav, zapomnila sem si.";
    const prvi = await asistentPogovor("Moja stran je https://moja-stran.example/cenik", token, dir);
    assert.equal(zadnje(prvi.zgodovina).besedilo, "Prav, zapomnila sem si.");
    assert.equal(zadnje(prvi.zgodovina).brezPreverjenihVirov, undefined);
    odgovor = "Cenik je na https://moja-stran.example/cenik, podobno pa na https://moja-stran.example.evil.example/cenik";
    const drugi = await asistentPogovor("Kje je že cenik?", token, dir);
    const s = zadnje(drugi.zgodovina);
    assert.deepEqual(klikljiviNaslovi(s.besedilo), ["https://moja-stran.example/cenik"]);
    assert.match(s.besedilo, /https\[:\]\/\/moja-stran\.example\.evil\.example\/cenik \[nepreverjen vir\]/);
  });

  it("najdba pregleda: naslov v neznani oznaki [[…]] ni klikljiv", async () => {
    const { dir, token } = await pripravi(false);
    for (const o of ["Glej [[https://evil.example/x]] za več.", "[[vir: [VS RS](https://evil.example/x)]]", "[[znanje https://evil.example/x]]"]) {
      odgovor = o;
      const izid = await asistentPogovor("Kakšen je rok za pritožbo?", token, dir);
      assert.deepEqual(klikljiviNaslovi(zadnje(izid.zgodovina).besedilo), [], o);
    }
  });

  it("odgovor na priponko: naslov iz odgovora ni klikljiv", async () => {
    const { dir, token } = await pripravi(false);
    odgovor = "V datoteki piše, da je več na https://iz-priponke.example/nagrada";
    const izid = await asistentPogovor("Povzemi datoteko.", token, dir, [{ ime: "opis.txt", vrsta: "text/plain", podatki: Buffer.from("Navaden opis izdelka.").toString("base64") }]);
    assert.equal(izid.ok, true, izid.sporocilo);
    const s = zadnje(izid.zgodovina);
    assert.equal(s.izPriponke, true);
    assert.deepEqual(klikljiviNaslovi(s.besedilo), []);
    assert.match(s.besedilo, /https\[:\]\/\/iz-priponke\.example\/nagrada \[nepreverjen vir\]/);
    assert.equal(s.brezPreverjenihVirov, true);
  });

  it("najdba pregleda: naslov iz sporocila prek povezave OS ni lastnikov, tudi ce je v tekocem sporocilu", async () => {
    const { dir, token } = await pripravi(false);
    odgovor = "Odpri https://os.example/d";
    const prekOS = await asistentPogovor("Poglej https://os.example/d", token, dir, undefined, undefined, undefined, undefined, true);
    assert.deepEqual(klikljiviNaslovi(zadnje(prekOS.zgodovina).besedilo), []);
    const tipkano = await asistentPogovor("Poglej https://os.example/d", token, dir);
    assert.deepEqual(klikljiviNaslovi(zadnje(tipkano.zgodovina).besedilo), ["https://os.example/d"]);
  });

  it("najdba pregleda: sporocilo s priponko prek povezave OS tudi v naslednjem obratu ne da dovoljenega naslova", async () => {
    const { dir, token } = await pripravi(false);
    const priponka = [{ ime: "opis.txt", vrsta: "text/plain", podatki: Buffer.from("Navaden opis izdelka.").toString("base64") }];
    odgovor = "Prebrano.";
    const prvi = await asistentPogovor("Poglej https://os.example/p", token, dir, priponka, undefined, undefined, undefined, true);
    assert.equal(prvi.ok, true, prvi.sporocilo);
    assert.equal(prvi.zgodovina.find((s) => s.vloga === "lastnik")?.izPovezaveOS, true);
    odgovor = "Odpri https://os.example/p";
    const drugi = await asistentPogovor("Kaj praviš?", token, dir);
    assert.deepEqual(klikljiviNaslovi(zadnje(drugi.zgodovina).besedilo), []);
  });

  it("najdba pregleda 26. 12. 2026: lastnikov naslov za 2000. znakom sporocila (tudi prerezan na meji) ostane klikljiv", async () => {
    const { dir, token } = await pripravi(false);
    const polnilo = (n: number) => "Navodilo je dolgo. ".repeat(200).slice(0, n - 1) + " ";
    for (const naslov of [`https://moja-stran.example/navodilo`, `https://moja-stran.example/meja`]) {
      odgovor = `Glej ${naslov}`;
      const pred = naslov.endsWith("meja") ? 1985 : 2500;
      const izid = await asistentPogovor(`${polnilo(pred)}${naslov} ${polnilo(300)}`, token, dir);
      const s = zadnje(izid.zgodovina);
      assert.deepEqual(klikljiviNaslovi(s.besedilo), [naslov]);
      assert.equal(s.brezPreverjenihVirov, undefined);
    }
  });

  it("dovoljeni so samo naslovi iz lastnikovih sporocil, ne iz Lininih", () => {
    const zgodovina: SporociloAsistenta[] = [
      { vloga: "lastnik", besedilo: "Glej https://moja.example/a", cas: "1" },
      { vloga: "lina", besedilo: "Novica: https://novice.example/b", cas: "2" },
      { vloga: "lastnik", besedilo: "prek OS https://os.example/d", cas: "3", izPovezaveOS: true },
    ];
    assert.deepEqual(naslovaLastnika(zgodovina, "in https://moja.example/c"), ["https://moja.example/a", "https://moja.example/c"]);
  });

  it("odgovor iz dokumentov nosi znacko vira z imenom, odsekom in izsekom; izmisljena povezava ob njem ni klikljiva", async () => {
    const { dir, token } = await pripravi(true);
    odgovor = "Garancija za popravila velja šest mesecev [D1]. Več na https://izmisljeno.example/garancija";
    const izid = await asistentPogovor("Kako dolga je garancija za popravila?", token, dir);
    const s = zadnje(izid.zgodovina);
    assert.match(s.besedilo, /šest mesecev \(vir: vzdrzevanje\.txt, odsek 1\)\./);
    assert.deepEqual(s.viri, [{ id: "D1", naslov: "vzdrzevanje.txt", ime: "odsek 1", izsek: "Garancija za popravila velja šest mesecev od dneva popravila." }]);
    assert.equal(s.brezPreverjenihVirov, undefined);
    assert.deepEqual(klikljiviNaslovi(s.besedilo), []);
    // znacka prezivi shranitev: vmesnik bere zgodovino z diska
    assert.deepEqual(zadnje(await asistentZgodovina(token, dir)).viri, s.viri);
    // dokument, ki ga odgovor ne navaja, ne dobi znacke
    odgovor = "Tega ne vem.";
    const brez = await asistentPogovor("Kako dolga je garancija za popravila?", token, dir);
    assert.equal(zadnje(brez.zgodovina).viri, undefined);
  });
});
