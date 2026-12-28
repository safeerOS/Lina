/**
 * Lov 24. 12. 2026, podrocje datoteke: Lina trdi »Tega v vaših dokumentih ne najdem.«, ceprav dokument z odgovorom je v izbrani mapi.
 * Vzroki: (1) na vprasanje prebere najvec 20 datotek, o preostalih pa ne pove nicesar; (2) vprasalnice »kakšen« in »stane« ter beseda
 * »cenik« iz imena datoteke pokvarijo ujemanje; (3) besedilo v windows-1250 in UTF-16 gre v kazalo prazno, ceprav ga preberi_dokument prebere;
 * (4) preimenovana ali odklopljena mapa velja za prazno.
 * Lazni model na 127.0.0.1 naredi natanko, kar mu narocijo navodila Line: prepise odsek D1, brez njega pa izrece zapovedani stavek.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { nastaviDokumente, zadetkiDokumentov } from "./dokumenti-podjetja.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lov-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const NASLOV = "http://127.0.0.1:3192/v1";
const praviFetch = globalThis.fetch;

before(() => {
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (!String(url).startsWith(NASLOV)) throw new Error(`omrezje mimo laznika: ${String(url)}`);
    const telo = JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ role: string; content: string }> };
    const sistem = telo.messages?.find((m) => m.role === "system")?.content ?? "";
    const odsek = /\n\[D1\] «[^»]*», odsek \d+:\n([^]*?)(?=\n\[D2\]|\nKadar odgovarjaš)/.exec(sistem)?.[1];
    const content = odsek ? `${odsek.replace(/\n/g, "; ").replace(/\.$/, "")} [D1].` : (/odgovori natanko: »([^«]+)«/.exec(sistem)?.[1] ?? "V redu.");
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = praviFetch;
});

/** Lastnik z izbrano mapo dokumentov. */
async function pripravi(datoteke: Record<string, string | Buffer>) {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await shraniLastniStreznik({ naslov: NASLOV, key: "freellmapi-izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: true }, token, dir);
  const mapa = path.join(dir, "moji-dokumenti");
  await mkdir(mapa);
  for (const [ime, vsebina] of Object.entries(datoteke)) await writeFile(path.join(mapa, ime), vsebina);
  await nastaviDokumente(token, { mapa }, dir);
  return { dir, mapa, vprasaj: async (v: string) => (await asistentPogovor(v, token, dir)).zgodovina.at(-1)!.besedilo };
}

test("mapa s 46 dokumenti: prvi odgovor ne trdi, da podatka v dokumentih ni, naslednji ga najde", async () => {
  const datoteke = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`dopis-${String(i + 1).padStart(2, "0")}.txt`, `Dopis številka ${i + 1} o urejanju skladišča.`]));
  const { dir, vprasaj } = await pripravi({ ...datoteke, "pogodba-omega.txt": "Pogodba s podjetjem Omega: odpovedni rok je 90 dni." });
  const VPRASANJE = "Kakšen je odpovedni rok v pogodbi s podjetjem Omega?";
  const prvi = await vprasaj(VPRASANJE);
  assert.doesNotMatch(prvi, /Tega v vaših dokumentih ne najdem/);
  // krog prebere najvec 20 datotek ali bere 3 s: na pocasnem racunalniku jih ostane vec, stevilo mora ostati resnicno
  const ostalo = Number(/Neprebranih dokumentov je še (\d+)/.exec(prvi)?.[1]);
  assert.ok(ostalo >= 26 && ostalo <= 46, prvi);
  // branje se med pogovorom nadaljuje samo; iskanje caka v isti vrsti (hiter racunalnik je gotov po treh krogih)
  let naslednji = "";
  for (let i = 1; i <= 40 && !naslednji.includes("90 dni"); i++) {
    await zadetkiDokumentov(dir, "skladišča");
    if (i >= 3) naslednji = await vprasaj(VPRASANJE);
  }
  assert.match(naslednji, /odpovedni rok je 90 dni \(vir: pogodba-omega\.txt, odsek 1\)/);
});

test("cenik v CSV: obicajna vprasanja o ceni najdejo vrstico", async () => {
  const { dir, vprasaj } = await pripravi({ "cenik.csv": "storitev;znesek\nservisna ura;48,00\nprevoz na km;0,60\nmontaža;120,00\nodvoz;35,00\npopust za stalne stranke;10 %\n" });
  const vprasanja = ["Koliko stane montaža?", "Koliko stane montaža po ceniku?", "Koliko znaša odvoz po našem ceniku?", "Kakšen je popust?", "Kakšen je popust po ceniku?", "Kakšna je cena montaže?", "Kakšna je cena montaže v ceniku?"];
  const brez: string[] = [];
  for (const v of vprasanja) if (!(await zadetkiDokumentov(dir, v)).length) brez.push(v);
  assert.deepEqual(brez, [], "vprasanja, pri katerih Lina vrstice cenika ne dobi");
  assert.match(await vprasaj("Koliko stane montaža po ceniku?"), /120,00/);
});

test("obicajna sporocila odsekov iz cenika ne dobijo", async () => {
  const { dir } = await pripravi({ "cenik.csv": "storitev;znesek\nservisna ura;48,00\nmontaža;120,00\npopust za stalne stranke;10 %\n" });
  for (const s of ["Kakšen dan!", "Koliko stane?", "Kakšno vreme bo jutri?", "Pripravi mi osnutek ponudbe za novo stranko", "Pokliči stranko in prestavi sestanek"]) assert.deepEqual(await zadetkiDokumentov(dir, s), [], s);
});

test("mapa z dokumenti je preimenovana ali na odklopljenem disku: Lina pove, da je ne more odpreti; ko je spet tam, najde", async () => {
  for (const znanje of ["Podjetje Vrt izdeluje vrtne ograje.", ""]) {
    const { dir, mapa, vprasaj } = await pripravi({ "pogodba-omega.txt": "Pogodba s podjetjem Omega: odpovedni rok je 90 dni." });
    await writeFile(path.join(dir, "line.json"), JSON.stringify({ catalog: { znanje } }));
    const VPRASANJE = "Kakšen je odpovedni rok v pogodbi s podjetjem Omega?";
    await rename(mapa, `${mapa}-2026`);
    assert.match(await vprasaj(VPRASANJE), /^Mape z vašimi dokumenti ne morem odpreti/, `znanje podjetja: »${znanje}«`);
    await rename(`${mapa}-2026`, mapa);
    assert.match(await vprasaj(VPRASANJE), /odpovedni rok je 90 dni \(vir: pogodba-omega\.txt/);
  }
});

test("dokument v windows-1250 (Beležnica) in tabela v UTF-16 (Excel) sta v kazalu", async () => {
  const w1250 = Buffer.from([...Buffer.from("?ifra alarma se menja vsako ?etrtletje.", "latin1")].map((b, i) => (b !== 0x3f ? b : i ? 0xe8 : 0x8a))); // Š in č v windows-1250
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Orodje\tMesto\nBrusilnik\tpolica 4\nVrtalnik\tpolica 7\n", "utf16le")]);
  const { dir } = await pripravi({ "alarm.txt": w1250, "orodje.csv": utf16 });
  assert.match((await zadetkiDokumentov(dir, "Kdaj se menja šifra alarma?"))[0]?.besedilo ?? "(ni zadetka)", /^Šifra alarma se menja vsako četrtletje\./);
  assert.match((await zadetkiDokumentov(dir, "Kje je brusilnik?"))[0]?.besedilo ?? "(ni zadetka)", /Brusilnik.*polica 4/);
});
