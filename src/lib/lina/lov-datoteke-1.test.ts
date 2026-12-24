/**
 * Lov 24. 12. 2026, podrocje datoteke: zneski iz tabel v odgovorih iz dokumentov. (1) Kazalo tabelo reze na 600 znakov ne glede na vrstice, tudi
 * sredi zneska: model dobi »Kosilnica 148 | 19« namesto 1956,80 in Lina napacno ceno navede z virom. (2) Pravilen znesek v slovenskem zapisu
 * (1.250,50 €) dobi opombo »te številke v navedenem viru ne najdem«, ker je v prebrani tabeli zapisan 1250.50.
 * Lazni model na 127.0.0.1 prepise zadnji stolpec vrstice, ki jo dobi v odsekih, oziroma vrne vnaprej dolocen stavek.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { nastaviDokumente, zadetkiDokumentov } from "./dokumenti-podjetja.server.ts";
import { preveriViriOdgovora } from "./dokumenti-viri.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { razdeliNaOdseke } from "./znanje-odseki.ts";
import { ustvariZip } from "./zunanja-koda.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lov-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const NASLOV = "http://127.0.0.1:3192/v1";
const praviFetch = globalThis.fetch;
let odgovori: (sistem: string) => string = () => "V redu.";

before(() => {
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (!String(url).startsWith(NASLOV)) throw new Error(`omrezje mimo laznika: ${String(url)}`);
    const telo = JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ role: string; content: string }> };
    const content = odgovori(telo.messages?.find((m) => m.role === "system")?.content ?? "");
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = praviFetch;
});

async function pripravi(ime: string, vsebina: string | Buffer) {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await shraniLastniStreznik({ naslov: NASLOV, key: "freellmapi-izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: true }, token, dir);
  const mapa = path.join(dir, "moji-dokumenti");
  await mkdir(mapa);
  await writeFile(path.join(mapa, ime), vsebina);
  await nastaviDokumente(token, { mapa }, dir);
  return { dir, vprasaj: async (v: string) => (await asistentPogovor(v, token, dir)).zgodovina.at(-1)!.besedilo };
}

const IMENA = ["Kosilnica", "Škropilnica", "Prikolica", "Vrtavkasta brana", "Plug", "Trosilnik"];
const CENIK = Array.from({ length: 80 }, (_, i) => ({ ime: `${IMENA[i % 6]} ${100 + i}`, cena: `${180 + i * 37},${String((i * 35) % 100).padStart(2, "0")}` }));
const CSV = `Izdelek;Cena z DDV\n${CENIK.map((x) => `${x.ime};${x.cena}`).join("\n")}\n`;

test("cena iz cenika z 80 izdelki: odgovor z virom ima celo ceno 1956,80 in ne 19", async () => {
  const { vprasaj } = await pripravi("cenik.csv", CSV);
  odgovori = (s) => `Kosilnica 148 stane ${/^Kosilnica 148 \| (.*)$/m.exec(s)?.[1] ?? "(ni v odsekih)"} EUR [D1].`;
  assert.equal(await vprasaj("Koliko stane kosilnica 148?"), "Kosilnica 148 stane 1956,80 EUR (vir: cenik.csv, odsek 3).");
});

test("vsak izdelek cenika je v kazalu v isti vrstici s svojo celo ceno", async () => {
  const { dir } = await pripravi("cenik.csv", CSV);
  const slabe: string[] = [];
  for (const { ime, cena } of CENIK) {
    const vrstica = (await zadetkiDokumentov(dir, `Koliko stane ${ime}?`)).flatMap((z) => z.besedilo.split("\n")).find((v) => v.startsWith(ime));
    if (vrstica !== `${ime} | ${cena}`) slabe.push(`${ime} | ${cena} -> ${vrstica ?? "ni zadetka"}`);
  }
  assert.deepEqual(slabe, []);
});

test("vrstica, daljsa od odseka: znesek ostane cel", () => {
  for (let n = 560; n < 640; n++) {
    const opis = "opis del ".repeat(80).slice(0, n).trim();
    assert.ok(razdeliNaOdseke(`Naloga | Opis | Znesek\nStreha | ${opis} | 12345,67 | v delu`).some((o) => /(?<!\d)12345,67(?!\d)/.test(o)), `opis ${n} znakov`);
  }
});

const P = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pov = (p: Array<[string, string, string]>) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${p.map(([id, tip, cilj]) => `<Relationship Id="${id}" Type="${P}/${tip}" Target="${cilj}"/>`).join("")}</Relationships>`;
const b = (r: string, s: string) => `<c r="${r}" t="inlineStr"><is><t>${s}</t></is></c>`;
const PONUDBE = ustvariZip([
  { pot: "_rels/.rels", vsebina: pov([["rId1", "officeDocument", "xl/workbook.xml"]]) },
  { pot: "xl/_rels/workbook.xml.rels", vsebina: pov([["rId1", "worksheet", "worksheets/sheet1.xml"], ["rId2", "styles", "styles.xml"]]) },
  { pot: "xl/workbook.xml", vsebina: `<workbook><sheets><sheet name="List1" sheetId="1" r:id="rId1" xmlns:r="${P}"/></sheets></workbook>` },
  { pot: "xl/styles.xml", vsebina: '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>' },
  { pot: "xl/worksheets/sheet1.xml", vsebina: `<worksheet><sheetData><row r="1">${b("A1", "Dobavitelj")}${b("B1", "Ponudba")}</row><row r="2">${b("A2", "Mizarstvo Breza")}<c r="B2" s="1"><v>1250.5</v></c></row><row r="3">${b("A3", "Tesarstvo Smreka")}<c r="B3" s="0"><v>12800</v></c></row></sheetData></worksheet>` },
]);

test("pravilen znesek iz XLSX v slovenskem zapisu ne dobi opombe, da ga v viru ni", async () => {
  const { vprasaj } = await pripravi("ponudbe.xlsx", PONUDBE);
  odgovori = () => "Mizarstvo Breza ponuja delo za 1.250,50 € [D1]. Tesarstvo Smreka ponuja delo za 12.800,00 € [D1].";
  const o = await vprasaj("Kakšna je ponudba dobavitelja Mizarstvo Breza?");
  assert.match(o, /1\.250,50 € .*vir: ponudbe\.xlsx/);
  assert.doesNotMatch(o, /te številke v navedenem viru ne najdem/);
});

test("napacna stevilka ostane oznacena, datum in telefon ne", () => {
  const vir = [{ ime: "ponudbe.xlsx", odsek: 1, besedilo: "Breza | 1250.75 € | 2026-12-29 | 01 234 56 78\nSmreka | 48.05 € | 12800\nJavor | 980.5" }];
  const opomba = (s: string) => /te številke v navedenem viru ne najdem/.test(preveriViriOdgovora(`Ponudba je ${s} [D1].`, vir).besedilo);
  const napacne = ["1.250,05 €", "1.520,75 €", "48,50 €", "12.080 €", "128.000 €", "7 dni"];
  const prave = ["1.250,75 €", "1250,75 €", "1 250,75 €", "48,05 €", "12.800,00 €", "12 800 €", "980,50 €", "veljavna do 29. 12. 2026", "na telefonu 01/234-56-78", "1.250,75 € do 29. 12. 2026"];
  assert.deepEqual(napacne.filter((s) => !opomba(s)), [], "napacne brez opombe");
  assert.deepEqual(prave.filter(opomba), [], "pravilne z opombo");
});
