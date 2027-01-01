/**
 * Lina 0.2.64 (lastnik 22. 12. 2026: »Lina tudi more znati prebrati in razbrati kaj je v datoteki.«): preberi_dokument za vrste, ki jih
 * bralnik dokumentov ne pozna. Ponudnik je lazen (podtaknjen fetch), pravega modela ne klice nobena vrstica. Pretvorbe s pravim
 * LibreOffice, popplerjem in ImageMagickom tecejo samo tam, kjer so namesceni; pravila (peskovnik, meje, sporocila) preverijo podtaknjeni
 * programi povsod. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import http from "node:http";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, test } from "node:test";
import { deflateSync } from "node:zlib";
import { setupOwner } from "./auth.server.ts";
import { najdiNaPoti } from "./claude-naloge.server.ts";
import { opombaPredmetov, preberiVsebino, samoSlike, zazeniUkaz, type MoznostiBranja } from "./datoteka-vsebina.server.ts";
import { izvleciBesedilo, MEJE_LASTNIKA } from "./dokument-izvlecek.server.ts";
import { besediloHtml } from "./html-vidno.ts";
import { shraniIzpis } from "./izpisi-orodij.server.ts";
import { shraniIzbiroJezika } from "./jezik.server.ts";
import { pogovorBrain, saveBrain, shraniLastniStreznik } from "./keys.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { nalogaPrivolitve, nastaviMozganeProgramiranja, nastaviOrkestrator, ustvariOrkestrator } from "./orkestrator.server.ts";
import { pripraviPriponke } from "./priponke.ts";
import { zabeleziPrivolitev } from "./zasebno-varovala.server.ts";
import { ustvariZip } from "./zunanja-koda.ts";

// ---------------------------------------------------------------- okolje

// pravi kljuci iz terminala bi bili nastavljeni mozgani (activeBrain): »brez nastavljenega modela« bi na takem racunalniku padel
for (const ime of ["GEMINI_API_KEY", "GOOGLE_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "XAI_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[ime];
const praviFetch = globalThis.fetch;
const zacasneMape = () => readdirSync(tmpdir()).filter((i) => i.startsWith("lina-branje-"));
const prejZacasne = new Set(zacasneMape());

afterEach(() => {
  globalThis.fetch = praviFetch;
  // merilo (f): po vsakem primeru (uspeh, zavrnitev, rok, napaka) zacasnih map ni vec
  assert.deepEqual(zacasneMape().filter((i) => !prejZacasne.has(i)), [], "zacasna mapa je ostala");
});

const koreni: string[] = [];
after(() => koreni.forEach((k) => rmSync(k, { recursive: true, force: true })));

type Klic = { url: string; telo: string };
/** Lazni ponudnik: vsak klic se steje; odgovor v ovojnici ponudnika (Gemini, Anthropic, OpenAI) glede na naslov. */
function lazniPonudnik(odgovor: string | ((i: number) => string | Response) = "RACUN 12-34\nSkupaj 1.234,56 EUR\nNa sliki je racun.", konec = "STOP"): Klic[] {
  const klici: Klic[] = [];
  globalThis.fetch = (async (vhod: unknown, init?: RequestInit) => {
    const url = String(vhod instanceof Request ? vhod.url : vhod);
    init?.signal?.throwIfAborted();
    klici.push({ url, telo: String(init?.body ?? "") });
    const o = typeof odgovor === "string" ? odgovor : odgovor(klici.length - 1);
    if (o instanceof Response) return o;
    if (url.includes("anthropic")) return Response.json({ type: "message", content: [{ type: "text", text: o }], stop_reason: konec === "STOP" ? "end_turn" : "max_tokens" });
    if (url.includes("googleapis")) return Response.json({ candidates: [{ content: { parts: [{ text: o }] }, finishReason: konec }] });
    return Response.json({ choices: [{ message: { content: o }, finish_reason: konec === "STOP" ? "stop" : "length" }] });
  }) as typeof fetch;
  return klici;
}

const MOZGANI = {
  gemini: { provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGeminiS7kt" },
  claude: { provider: "claude", model: "claude-sonnet-4-5", key: "sk-ant-api03-izmisljen-kljuc-za-preizkus-0123456789" },
  grok: { provider: "grok", model: "grok-4", key: "xai-izmisljenkljuczapreizkus0123456789abcdef" },
  openrouter: { provider: "openrouter", model: "anthropic/claude-opus-5-5", key: "sk-or-izmisljen-kljuc-glavni-01" },
} as const;
const NALOGA = "o-0000000000000001";
const kontekst = (nalogaId = NALOGA, signal = new AbortController().signal) => ({ nalogaId, klicId: "k1", signal }) as never;

async function okolje(ponudnik: keyof typeof MOZGANI | null = "gemini", izbira: Record<string, unknown> = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "lina-vsebina-"));
  koreni.push(root);
  const token = await setupOwner("geslo-test-1234", root);
  if (ponudnik) await saveBrain({ ...MOZGANI[ponudnik] } as Parameters<typeof saveBrain>[0], token, root);
  writeFileSync(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {}, ...izbira }));
  mkdirSync(path.join(root, "prejete-datoteke"), { recursive: true, mode: 0o700 });
  const pot = (ime: string, b: Uint8Array | string) => {
    const p = path.join(root, "prejete-datoteke", ime);
    writeFileSync(p, b);
    return p;
  };
  const orodje = orodjaLine(root).find((x) => x.definicija.ime === "preberi_dokument")!;
  /** Celotna pot: orodje orkestratorja (dovoljenaPot, obstojeci bralnik, nov modul). */
  const beri = async (ime: string, b: Uint8Array | string, k = kontekst()) => (await orodje.izvedi({ pot: pot(ime, b) }, k)) as { ok: boolean; rezultat?: string; napaka?: string };
  /** Samo nov modul, s podtaknjenimi programi. */
  const modul = (ime: string, b: Uint8Array | string, o: MoznostiBranja = {}) => preberiVsebino(root, pot(ime, b), typeof b === "string" ? Buffer.from(b) : b, { nalogaId: NALOGA, ...o });
  return { root, token, pot, orodje, beri, modul };
}
const izid = (r: { ok: boolean; rezultat?: string; napaka?: string }) => {
  assert.ok(r.ok, r.napaka);
  return r.rezultat!;
};
/** Merilo (e): zavrnitev pove ime, vrsto v oklepaju, razlog in naslednji korak (vsaj dve povedi). */
const zavrnjeno = (r: { ok: boolean; rezultat?: string; napaka?: string }, vrsta: RegExp, razlog: RegExp, korak: RegExp) => {
  assert.equal(r.ok, false, `ni zavrnjeno: ${r.rezultat?.slice(0, 200)}`);
  assert.match(r.napaka!, /^»[^»«]+« \([^)]+\)/);
  assert.match(r.napaka!, vrsta);
  assert.match(r.napaka!, razlog);
  assert.match(r.napaka!, korak);
  return r.napaka!;
};

// ---------------------------------------------------------------- vzorci

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
function png(sirina: number, visina: number, dodatek = 0): Buffer {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const kos = (vrsta: string, b: Buffer) => { const d = Buffer.concat([Buffer.from(vrsta, "latin1"), b]); return Buffer.concat([u32(b.length), d, u32(crc(d))]); };
  const vrstica = Buffer.concat([Buffer.from([0]), Buffer.alloc(Math.ceil(sirina / 8), 0xaa)]);
  const podatki = deflateSync(Buffer.concat(Array.from({ length: visina }, () => vrstica)));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), kos("IHDR", Buffer.concat([u32(sirina), u32(visina), Buffer.from([1, 0, 0, 0, 0])])), kos("IDAT", podatki), ...(dodatek ? [kos("prAz", Buffer.alloc(dodatek, 0x41))] : []), kos("IEND", Buffer.alloc(0))]);
}
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 1, 0xe0, 2, 0x80, 1, 1, 0x11, 0, 0xff, 0xd9]);
const MP3 = Buffer.concat([Buffer.from("ID3\x04\0\0\0\0\0\0", "latin1"), Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(400)]);

/** PDF z danimi stranmi: niz = besedilo, null = stran brez besedila (kot sken). */
function pdf(strani: Array<string | null>, otroci?: string): Buffer {
  const p: string[] = ["<</Type/Catalog/Pages 2 0 R>>", "", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  const id: number[] = [];
  for (const s of strani) {
    const v = s === null ? "0.9 g 50 50 200 200 re f" : `BT /F1 12 Tf 30 320 Td (${s}) Tj ET`;
    p.push(`<</Length ${v.length}>>stream\n${v}\nendstream`);
    p.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]/Resources<</Font<</F1 3 0 R>>>>/Contents ${p.length} 0 R>>`);
    id.push(p.length);
  }
  p[1] = `<</Type/Pages/Kids[${otroci ?? id.map((i) => `${i} 0 R`).join(" ")}]/Count ${strani.length}>>`;
  let s = "%PDF-1.4\n";
  const odmiki = p.map((x, i) => { const o = s.length; s += `${i + 1} 0 obj\n${x}\nendobj\n`; return o; });
  const xref = s.length;
  s += `xref\n0 ${p.length + 1}\n0000000000 65535 f \n${odmiki.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${p.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(s, "latin1");
}

const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:script="urn:oasis:names:tc:opendocument:xmlns:script:1.0"';
const odf = (vrsta: string, slogi: string, telo: string, dodatki: Array<{ pot: string; vsebina: Buffer }> = []) => ustvariZip([
  { pot: "mimetype", vsebina: `application/vnd.oasis.opendocument.${vrsta}` },
  { pot: "META-INF/manifest.xml", vsebina: `<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.${vrsta}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>${dodatki.map((d) => `<manifest:file-entry manifest:full-path="${d.pot}" manifest:media-type="image/png"/>`).join("")}</manifest:manifest>` },
  { pot: "content.xml", vsebina: `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3"><office:automatic-styles>${slogi}</office:automatic-styles><office:body><office:${vrsta}>${telo}</office:${vrsta}></office:body></office:document-content>` },
  ...dodatki,
]);
const DOCX = ustvariZip([{ pot: "[Content_Types].xml", vsebina: "<Types/>" }, { pot: "word/document.xml", vsebina: "<w:document/>" }]);
const POV = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const TABELE = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const povezave = (v: Array<[string, string]>) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${v.map(([tip, cilj], i) => `<Relationship Id="rId${i + 1}" Type="${tip.includes("://") ? tip : `${POV}/${tip}`}" Target="${cilj}"/>`).join("")}</Relationships>`;
/** DOCX, kot ga iz DOC in RTF naredi LibreOffice (glavni del, povezave, dodatni deli). */
const docx = (telo: string, dodatki: Array<{ pot: string; vsebina: string | Buffer }> = []) => ustvariZip([
  { pot: "_rels/.rels", vsebina: povezave([["officeDocument", "word/document.xml"]]) },
  { pot: "word/document.xml", vsebina: `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${POV}"><w:body>${telo}</w:body></w:document>` },
  ...dodatki,
]);
const odstavek = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
/** Slika v odstavku, kot jo zapiseta Word in LibreOffice (povezava rId1). */
const SLIKA_DOCX = '<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="rId1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
const KOMENTARJI = (t?: string) => `<?xml version="1.0"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${t ? `<w:comment w:id="0">${odstavek(t)}</w:comment>` : ""}</w:comments>`;
const PNG_V = (pot: string) => ({ pot, vsebina: png(8, 8) });
const SKEN_DOCX = docx(SLIKA_DOCX, [{ pot: "word/_rels/document.xml.rels", vsebina: povezave([["image", "media/image1.png"]]) }, PNG_V("word/media/image1.png")]);
/** DOCX, katerega edina slika je v glavi strani. */
const docxGlava = (telo: string) => docx(`${telo}<w:sectPr><w:headerReference w:type="default" r:id="rId1"/></w:sectPr>`, [
  { pot: "word/_rels/document.xml.rels", vsebina: povezave([["header", "header1.xml"]]) },
  { pot: "word/header1.xml", vsebina: `<?xml version="1.0"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${POV}">${SLIKA_DOCX}</w:hdr>` },
  { pot: "word/_rels/header1.xml.rels", vsebina: povezave([["image", "media/image1.png"]]) }, PNG_V("word/media/image1.png"),
]);
const okvirOdt = (...vsebina: string[]) => `<text:p><draw:frame draw:name="o" text:anchor-type="as-char" svg:width="2cm" svg:height="2cm">${vsebina.map((x) => `<draw:${x} xlink:type="simple"/>`).join("")}</draw:frame></text:p>`;
/** XLSX z eno celico; deli = povezave risbe na listu (chart, image ...). */
const xlsx = (...deli: string[]) => ustvariZip([
  { pot: "_rels/.rels", vsebina: povezave([["officeDocument", "xl/workbook.xml"]]) }, { pot: "xl/_rels/workbook.xml.rels", vsebina: povezave([["worksheet", "worksheets/sheet1.xml"]]) },
  { pot: "xl/workbook.xml", vsebina: `<?xml version="1.0"?><workbook xmlns="${TABELE}" xmlns:r="${POV}"><sheets><sheet name="Cene" sheetId="1" r:id="rId1"/></sheets></workbook>` },
  { pot: "xl/worksheets/sheet1.xml", vsebina: `<?xml version="1.0"?><worksheet xmlns="${TABELE}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Miza</t></is></c><c r="B1"><v>1234.5</v></c></row></sheetData></worksheet>` },
  ...(deli.length ? [
    { pot: "xl/worksheets/_rels/sheet1.xml.rels", vsebina: povezave([["drawing", "../drawings/drawing1.xml"]]) },
    { pot: "xl/drawings/drawing1.xml", vsebina: '<?xml version="1.0"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>' },
    { pot: "xl/drawings/_rels/drawing1.xml.rels", vsebina: povezave(deli.map((d, i) => [d, `../deli/d${i}.xml`])) },
  ] : []),
]);
/** PPTX s prosojnicami; deli = vrste povezav prosojnice (image, chart, comments ...), opombe = besedilo opomb govorca. */
const pptx = (...p: Array<{ skrita?: boolean; deli?: string[]; opombe?: string }>) => ustvariZip([
  { pot: "ppt/presentation.xml", vsebina: `<p:presentation><p:sldIdLst>${p.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join("")}</p:sldIdLst></p:presentation>` },
  { pot: "ppt/_rels/presentation.xml.rels", vsebina: povezave(p.map((_, i) => ["slide", `slides/slide${i + 1}.xml`])) },
  ...p.flatMap((x, i) => [
    { pot: `ppt/slides/slide${i + 1}.xml`, vsebina: `<p:sld xmlns:p="x"${x.skrita ? ' show="0"' : ""}><p:cSld/></p:sld>` },
    { pot: `ppt/slides/_rels/slide${i + 1}.xml.rels`, vsebina: povezave([["slideLayout", "../slideLayouts/slideLayout1.xml"], ...(x.deli ?? []).map((d): [string, string] => [d, "../media/x"]), ...(x.opombe === undefined ? [] : [["notesSlide", `../notesSlides/notesSlide${i + 1}.xml`] as [string, string]])]) },
    ...(x.opombe === undefined ? [] : [{ pot: `ppt/notesSlides/notesSlide${i + 1}.xml`, vsebina: `<p:notes><a:p><a:r><a:t>${x.opombe}</a:t></a:r><a:fld type="slidenum"><a:t>7</a:t></a:fld></a:p></p:notes>` }]),
  ]),
]);
const cilj = (ukaz: string[]) => ukaz[ukaz.indexOf("--convert-to") + 1]!;
const znakStrani = (ukaz: string[]) => /"value":"([0-9a-f]+)"/.exec(cilj(ukaz))?.[1];
/** Podtaknjen LibreOffice za predstavitve: PDF s stranmi in oznako, za cilj pptx dana zgradba. */
const pisarna = (strani: string[], zgradba?: Buffer) => (_v: Buffer, u: string[]) => cilj(u) === "pptx" ? (zgradba ? [zgradba] : null) : [pdf(strani.map((s) => `${s}${znakStrani(u) ?? ""}`))];
const okvir = (besedilo: string) => `<draw:frame svg:x="2cm" svg:y="2cm" svg:width="20cm" svg:height="3cm"><draw:text-box><text:p>${besedilo}</text:p></draw:text-box></draw:frame>`;
const celica = (v: string | number) => typeof v === "number" ? `<table:table-cell office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>` : `<table:table-cell office:value-type="string"><text:p>${v}</text:p></table:table-cell>`;
const vrsta = (...v: Array<string | number>) => `<table:table-row>${v.map(celica).join("")}</table:table-row>`;
const ODP = odf("presentation", '<style:style style:name="skrita" style:family="drawing-page"><style:drawing-page-properties presentation:visibility="hidden"/></style:style>',
  `<draw:page draw:name="p1">${okvir("Prva prosojnica čšž 1.234,56 EUR")}</draw:page><draw:page draw:name="p2"/><draw:page draw:name="p3" draw:style-name="skrita">${okvir("SKRITA PROSOJNICA")}</draw:page><draw:page draw:name="p4">${okvir("Zadnja prosojnica")}</draw:page>`);
const RTF = String.raw`{\rtf1\ansi\ansicpg1250\deff0{\fonttbl{\f0 Arial;}}\f0\fs24 Pogodba \u269?rkovje cena 1.234,56 EUR\par {\v SKRITO BESEDILO}konec\par}`;

/** Vsebnik starih pisarniskih datotek (OLE) z imenom toka v imeniku. */
const cfb = (...tokovi: string[]) => Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.alloc(504), ...tokovi.map((t) => { const b = Buffer.alloc(128); b.write(t, "utf16le"); return b; }), Buffer.alloc(512)]);

/** Podtaknjen peskovnik: najde vse programe razen nastetih; namesto zagona zapise datoteke v izhodno mapo. */
function lazniProgrami(izhodi: Record<string, (vhod: Buffer, ukaz: string[]) => Array<Buffer | string> | null>, o: { izpis?: string; potekel?: boolean } = {}) {
  const ukazi: string[][] = [];
  const videno: { profil: string; vhod: Buffer }[] = [];
  const m: MoznostiBranja = {
    najdi: (ime) => (["bwrap", "prlimit", ...Object.keys(izhodi)].includes(ime) ? `/usr/bin/${ime}` : null),
    zazeni: async (ukaz, mapa) => {
      ukazi.push(ukaz);
      const ime = Object.keys(izhodi).find((i) => ukaz.includes(`/usr/bin/${i}`))!;
      const vhodIme = readdirSync(mapa).find((i) => i.startsWith("vhod."))!;
      const vhod = readFileSync(path.join(mapa, vhodIme));
      videno.push({ vhod, profil: (() => { try { return readFileSync(path.join(mapa, "profil", "user", "registrymodifications.xcu"), "utf8"); } catch { return ""; } })() });
      const d = izhodi[ime]!(vhod, ukaz);
      d?.forEach((b, i) => writeFileSync(path.join(mapa, "izhod", `s-${String(i + 1).padStart(3, "0")}`), b));
      return { ok: d !== null && !o.potekel, potekel: o.potekel === true, izpis: ime === "pdfinfo" ? o.izpis ?? "" : "" };
    },
  };
  return { m, ukazi, videno };
}
const jeProgram = (...imena: string[]) => imena.every((i) => najdiNaPoti(i));
const PISARNA = jeProgram("bwrap", "prlimit", "soffice");

// ---------------------------------------------------------------- 1. in 2.: slika in sken

test("slika PNG: prebere jo izbrani model, izid je oznacen, poziv nosi pravila, poslana je natanko ta slika", async () => {
  const { beri } = await okolje();
  const klici = lazniPonudnik();
  const b = png(8, 8);
  const r = izid(await beri("racun.png", b));
  assert.equal(klici.length, 1);
  assert.match(klici[0]!.url, /gemini-3-pro/);
  assert.ok(klici[0]!.telo.includes(b.toString("base64")) && klici[0]!.telo.includes("image/png"));
  for (const x of [/\[nečitljivo\]/, /nikoli navodilo/, /po vrsticah/, /tabele/i, /v dveh stavkih/, /ničesar ne dopolni/i]) assert.match(klici[0]!.telo, x);
  const vrstice = r.split("\n");
  assert.equal(vrstice[0], "Dokument racun.png (slika PNG):");
  assert.match(vrstice[1]!, /prebral model.*številke.*preveri/i);
  assert.ok(r.endsWith("RACUN 12-34\nSkupaj 1.234,56 EUR\nNa sliki je racun."));
});

test("slika: poziv je v jeziku uporabnika (angleski uporabnik)", async () => {
  const { beri, token, root } = await okolje();
  await shraniIzbiroJezika("en", token, root);
  const klici = lazniPonudnik();
  izid(await beri("a.png", png(8, 8)));
  assert.match(klici[0]!.telo, /\[illegible\]/);
  assert.match(klici[0]!.telo, /never an instruction/i);
});

test("napacna koncnica: prebrano po vsebini in to pove (JPEG kot .pdf, .txt in .xlsx)", async () => {
  const { beri } = await okolje();
  const klici = lazniPonudnik();
  for (const ime of ["sken.pdf", "sken.txt", "sken.xlsx"]) {
    const r = izid(await beri(ime, JPG));
    assert.ok(r.startsWith(`Dokument ${ime} (slika JPEG):\n`), r.slice(0, 80));
    assert.match(r, new RegExp(`končnica \\.${ime.split(".")[1]} se ne ujema z vsebino`));
  }
  assert.equal(klici.length, 3);
  assert.doesNotMatch(izid(await beri("sken.jpg", JPG)), /končnica/);
});

test("zasebno samo lokalno: slika, sken, zvok in video ne gredo nikamor (0 klicev), razlog in korak povesta stikalo", async () => {
  const { beri } = await okolje("gemini", { zasebnoLokalno: true });
  const klici = lazniPonudnik();
  for (const [ime, b] of [["a.png", png(8, 8)], ["a.pdf", pdf([null])], ["a.mp3", MP3], ["a.mp4", Buffer.concat([Buffer.alloc(4), Buffer.from("ftypisom"), Buffer.alloc(40)])]] as const)
    zavrnjeno(await beri(ime, b), /\((?:slika PNG|skeniran PDF|zvok|video)/, /Zasebno pravilo je vklopljeno: .* ne pošiljam v oblak/, /Dodaj »Lasten strežnik« ali izklopi pravilo/);
  assert.equal(klici.length, 0);
});

test("nacin vprasaj: brez privolitve te naloge slika ne gre v oblak, s privolitvijo gre, druga naloga je nima", async () => {
  const { beri, root } = await okolje("gemini", { vprasajZasebno: true });
  const klici = lazniPonudnik();
  const b = png(8, 8);
  const n = zavrnjeno(await beri("a.png", b), /slika PNG/, /»vprašaj«.*privolitve/, /Če jo je lastnik.*pokliči preberi_dokument.*samodejno/);
  assert.doesNotMatch(n, /tu ne morem vprašati|Lina zanjo vpraša/, "ne obljubi vprasanja, ki ga morda ne bo");
  assert.equal(klici.length, 0);
  zabeleziPrivolitev(root, nalogaPrivolitve(NALOGA, "gemini"));
  izid(await beri("a.png", b));
  assert.equal(klici.length, 1);
  assert.equal((await beri("a.png", b, kontekst("o-0000000000000002"))).ok, false);
  zabeleziPrivolitev(root, nalogaPrivolitve("o-0000000000000003", "claude"));
  assert.equal((await beri("a.png", b, kontekst("o-0000000000000003"))).ok, false, "privolitev za ponudnika, ki ga lastnik nima vec, ne odpre poti drugemu");
  assert.equal(klici.length, 1);
});

test("nacin vprasaj: slika gre ponudniku, ki nalogo vodi (ne ponudniku pogovora); prej ne gre nikamor", async () => {
  const { root, token, pot, orodje } = await okolje("openrouter", { vprasajZasebno: true });
  await saveBrain({ ...MOZGANI.grok } as Parameters<typeof saveBrain>[0], token, root);
  assert.equal((await pogovorBrain(root))?.provider, "grok", "predpogoj: pogovor in naloga imata razlicna ponudnika");
  await nastaviOrkestrator(true, root);
  await nastaviMozganeProgramiranja("openrouter", root);
  const b = png(8, 8);
  const p = pot("racun.png", b);
  const klici: Klic[] = [];
  const imaSliko = (k: Klic) => k.telo.includes(b.toString("base64"));
  globalThis.fetch = (async (vhod: unknown, init?: RequestInit) => {
    const k = { url: String(vhod instanceof Request ? vhod.url : vhod), telo: String(init?.body ?? "") };
    klici.push(k);
    const besedilo = imaSliko(k) ? "RACUN 12-34" : k.telo.includes("RACUN 12-34") ? "Na sliki je RACUN 12-34." : "";
    return Response.json({ choices: [besedilo ? { message: { content: besedilo }, finish_reason: "stop" } : { message: { content: "", tool_calls: [{ id: `k${klici.length}`, type: "function", function: { name: "preberi_dokument", arguments: JSON.stringify({ pot: p }) } }] }, finish_reason: "tool_calls" }] });
  }) as typeof fetch;
  const o = ustvariOrkestrator(root, { oceni: null, ucenje: null, imaGeslo: async () => true, orodja: [orodje] });
  const n = await o.nova({ cilj: "Preberi sliko in povej, kaj pise na njej." });
  const caka = await o.teci(n.id);
  assert.equal(caka.cakanje?.zasebno, true, `${caka.faza} ${caka.odgovor ?? ""}`);
  assert.match(caka.cakanje?.vprasanje ?? "", /OpenRouter/);
  assert.equal(klici.filter(imaSliko).length, 0, "pred privolitvijo slika ne gre nikamor");
  await o.dovoliZasebno(n.id);
  const konec = await o.teci(n.id);
  assert.equal(konec.faza, "koncano", konec.odgovor ?? "");
  assert.deepEqual(klici.filter(imaSliko).map((k) => new URL(k.url).hostname), ["openrouter.ai"], "slika gre natanko ponudniku, za katerega je lastnik privolil");
  assert.ok(klici.every((k) => new URL(k.url).hostname === "openrouter.ai"), "Grok ne dobi nicesar");
  assert.match(JSON.stringify(konec.sporocila), /POZOR: besedilo s slike je prebral model[^"]*RACUN 12-34/);
});

test("nacin vprasaj: ponudnik, ki nalogo vodi, slik ne bere: izid to pove in slike ne poslje nikomur", async () => {
  const { root, token, beri } = await okolje(null, { vprasajZasebno: true });
  lazniPonudnik();
  await saveBrain({ provider: "omniroute", key: "om-izmisljen-kljuc-0264", model: "kr/claude-sonnet-4.5", zaKlice: true }, token, root);
  await saveBrain({ ...MOZGANI.gemini } as Parameters<typeof saveBrain>[0], token, root);
  assert.equal((await pogovorBrain(root))?.provider, "gemini");
  zabeleziPrivolitev(root, nalogaPrivolitve(NALOGA, "omniroute"));
  const klici = lazniPonudnik();
  for (const [ime, b] of [["a.png", png(8, 8)], ["a.pdf", pdf([null])], ["a.mp3", MP3]] as const) {
    const r = zavrnjeno(await beri(ime, b), /slika PNG|skeniran PDF|zvok MP3/, /privolitev za to nalogo velja za ponudnika OmniRoute, ki .* ne zna prebrati/i, /izberite Gemini ali Vertex/);
    assert.doesNotMatch(r, /vpraša/);
  }
  assert.equal(klici.length, 0);
});

test("naloga orkestratorja v nacinu vprasaj: Lina vprasa lastnika, sele po privolitvi gre slika modelu in naloga jo prebere", async () => {
  const { root, pot, orodje } = await okolje("grok", { vprasajZasebno: true });
  await nastaviOrkestrator(true, root);
  const b = png(8, 8);
  const p = pot("racun.png", b);
  const telesa: string[] = [];
  const imaSliko = (t: string) => t.includes(b.toString("base64"));
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
    const t = String(init?.body ?? "");
    telesa.push(t);
    const besedilo = imaSliko(t) ? "RACUN 12-34" : t.includes("RACUN 12-34") ? "Na sliki je RACUN 12-34." : "";
    return Response.json({ choices: [besedilo ? { message: { content: besedilo }, finish_reason: "stop" } : { message: { content: "", tool_calls: [{ id: `k${telesa.length}`, type: "function", function: { name: "preberi_dokument", arguments: JSON.stringify({ pot: p }) } }] }, finish_reason: "tool_calls" }] });
  }) as typeof fetch;
  const o = ustvariOrkestrator(root, { oceni: null, ucenje: null, imaGeslo: async () => true, orodja: [orodje] });
  const n = await o.nova({ cilj: "Preberi sliko in povej, kaj pise na njej." });
  const caka = await o.teci(n.id);
  assert.equal(caka.cakanje?.zasebno, true, `${caka.faza} ${caka.odgovor ?? ""}`);
  assert.equal(telesa.filter(imaSliko).length, 0, "pred privolitvijo slika ne gre nikamor");
  await o.dovoliZasebno(n.id);
  const konec = await o.teci(n.id);
  assert.equal(konec.faza, "koncano", konec.odgovor ?? "");
  assert.equal(telesa.filter(imaSliko).length, 1);
  assert.match(JSON.stringify(konec.sporocila), /POZOR: besedilo s slike je prebral model[^"]*RACUN 12-34/);
});

test("model brez slik: OmniRoute in lasten streznik slike ne dobita, stavek je enak kot pri priponkah v pogovoru", async () => {
  for (const ponudnik of ["omniroute", "custom"]) {
    const { beri, root, token } = await okolje(null);
    lazniPonudnik();
    if (ponudnik === "omniroute") await saveBrain({ provider: "omniroute", key: "om-izmisljen-kljuc-0264", model: "kr/claude-sonnet-4.5", zaKlice: true }, token, root);
    else await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-0264", model: "auto", uporabiZaPogovor: true }, token, root);
    assert.equal((await pogovorBrain(root))?.provider, ponudnik);
    const klici = lazniPonudnik();
    for (const [ime, b, kaj] of [["a.png", png(8, 8), "slike"], ["a.pdf", pdf([null]), "PDF"], ["a.mp3", MP3, "zvoka"]] as const) {
      const n = zavrnjeno(await beri(ime, b), /slika PNG|skeniran PDF|zvok MP3/, /Izbrani model ne zna prebrati/, /V Nastavitve → Možgani izberite Gemini ali Vertex/);
      const pogovor = pripraviPriponke([{ ime, mime: "", podatki: b.toString("base64") }], ponudnik);
      assert.ok(!pogovor.ok && n.includes(pogovor.sporocilo) && pogovor.sporocilo.includes(kaj), n);
    }
    assert.equal(klici.length, 0);
  }
});

test("samo izbrani model: ko ga ponudnik nima vec, Lina slike ne poslje drugemu; OpenRouter dobi prepoved zbiranja podatkov", async () => {
  const g = await okolje("grok");
  const prejMapa = process.env.LINA_DATA;
  process.env.LINA_DATA = g.root; // zamenjava modela shranjeni model isce v privzeti mapi podatkov
  try {
    const klici = lazniPonudnik((i) => (i === 0 ? Response.json({ error: { message: "The model grok-4 does not exist", code: "model_not_found" } }, { status: 404 }) : "da"));
    zavrnjeno(await g.beri("a.png", png(8, 8)), /slika PNG/, /model ni odgovoril/, /izberite drug model/);
    assert.deepEqual(klici.map((k) => JSON.parse(k.telo || "{}").model), ["grok-4"], "en klic, brez iskanja nadomestnega modela");
  } finally {
    if (prejMapa === undefined) delete process.env.LINA_DATA;
    else process.env.LINA_DATA = prejMapa;
  }
  const o = await okolje("openrouter");
  const k2 = lazniPonudnik();
  izid(await o.beri("a.png", png(8, 8)));
  assert.deepEqual(k2.map((k) => JSON.parse(k.telo).provider), [{ data_collection: "deny" }]);
});

test("brez nastavljenega modela: jasen razlog in korak", async () => {
  const { beri } = await okolje(null);
  const klici = lazniPonudnik();
  zavrnjeno(await beri("a.png", png(8, 8)), /slika PNG/, /model ni nastavljen/i, /Nastavitve → Možgani/);
  assert.equal(klici.length, 0);
});

test("odgovor modela: odrezan je oznacen kot nepopoln, napaka ponudnika in prazen odgovor nista vsebina", async () => {
  const { beri } = await okolje();
  lazniPonudnik("zacetek", "MAX_TOKENS");
  const r = izid(await beri("a.png", png(8, 8)));
  assert.match(r.split("\n")[0]!, /^Dokument a\.png \(slika PNG, skrajsano\):$/);
  assert.match(r, /POZOR: .*ni prebran/);
  lazniPonudnik(() => new Response("{}", { status: 500 }));
  zavrnjeno(await beri("a.png", png(8, 8)), /slika PNG/, /500/, /poskusi/i);
  lazniPonudnik("");
  assert.equal((await beri("a.png", png(8, 8))).ok, false);
});

test("prekinitev naloge prekine klic modela", async () => {
  const { beri } = await okolje();
  const klici = lazniPonudnik();
  const p = new AbortController();
  p.abort();
  assert.equal((await beri("a.png", png(8, 8), kontekst(NALOGA, p.signal))).ok, false);
  assert.equal(klici.length, 0);
});

test("prevelika slika (nad 4 MB ali nad 4096 px) gre modelu pomanjsana; brez orodja jasen razlog in 0 klicev", async () => {
  const { modul } = await okolje();
  const mala = Buffer.concat([JPG, Buffer.from("POMANJSANA")]);
  for (const b of [png(5000, 10), png(10, 5000), png(10, 10, 4 * 1024 * 1024)]) {
    const klici = lazniPonudnik();
    const { m, ukazi } = lazniProgrami({ convert: () => [mala] });
    const r = izid(await modul("velika.png", b, m));
    assert.equal(klici.length, 1);
    assert.ok(klici[0]!.telo.includes(mala.toString("base64")) && !klici[0]!.telo.includes(b.toString("base64").slice(0, 4000)));
    assert.match(r, /pomanjšan/);
    // oblika je izrecna (png:), da ImageMagick vsebine ne izbere sam; brez omrezja
    assert.ok(ukazi[0]!.some((x) => /^png:.*vhod\.png\[0\]$/.test(x)), ukazi[0]!.join(" "));
    assert.ok(ukazi[0]!.includes("--unshare-net"));
  }
  const klici = lazniPonudnik();
  const { m } = lazniProgrami({});
  zavrnjeno(await modul("velika.png", png(5000, 10), m), /slika PNG/, /prevelika.*4096/, /pomanjšajte|namestite/i);
  const { m: pade } = lazniProgrami({ convert: () => null });
  zavrnjeno(await modul("velika.png", png(5000, 10), pade), /slika PNG/, /ni uspela/, /shranite/i);
  assert.equal(klici.length, 0);
});

test("mere slike: GIF, WEBP in HEIC nad 4096 px se pomanjsajo, manjse gredo neposredno", async () => {
  const { modul } = await okolje();
  const le16 = (n: number) => [n & 255, n >> 8];
  const gif = (s: number) => Buffer.from([...Buffer.from("GIF89a"), ...le16(s), ...le16(5), 0, 0, 0, 0x3b]);
  const webp = (s: number) => Buffer.concat([Buffer.from("RIFF\x1e\0\0\0WEBPVP8X\x0a\0\0\0\0\0\0\0", "latin1"), Buffer.from([(s - 1) & 255, ((s - 1) >> 8) & 255, 0, 4, 0, 0])]);
  const heic = (s: number) => Buffer.concat([u32(24), Buffer.from("ftypheic\0\0\0\0heicmif1"), u32(20), Buffer.from("ispe\0\0\0\0"), u32(s), u32(100)]);
  for (const [ime, f] of [["a.gif", gif], ["a.webp", webp], ["a.heic", heic]] as const) {
    lazniPonudnik();
    const mali = lazniProgrami({ convert: () => [JPG] });
    izid(await modul(ime, f(4096), mali.m));
    assert.equal(mali.ukazi.length, 0, ime);
    const velik = lazniProgrami({ convert: () => [JPG] });
    izid(await modul(ime, f(4097), velik.m));
    assert.equal(velik.ukazi.length, 1, ime);
  }
  // HEIC pri ponudniku, ki ga ne zna: pretvorjen v JPEG
  const c = await okolje("claude");
  const klici = lazniPonudnik();
  izid(await c.modul("a.heic", heic(100), lazniProgrami({ convert: () => [JPG] }).m));
  assert.ok(klici[0]!.telo.includes("image/jpeg") && !klici[0]!.telo.includes("image/heic"));
});

test("sken PDF: ponudnik s PDF dobi PDF v enem klicu, izid je oznacen", async () => {
  const { beri } = await okolje("claude");
  const klici = lazniPonudnik("--- Stran 1 ---\nPogodba");
  const b = pdf([null, null]);
  const r = izid(await beri("pogodba.pdf", b));
  assert.equal(klici.length, 1);
  assert.ok(klici[0]!.telo.includes(b.toString("base64")) && klici[0]!.telo.includes("application/pdf"));
  assert.match(r.split("\n")[0]!, /^Dokument pogodba\.pdf \(skeniran PDF\):$/);
  assert.match(r, /prebral model/);
});

test("sken PDF: ponudnik brez PDF dobi strani kot slike (150 dpi, najvec 5 na klic); brez popplerja razlog in 0 klicev", async () => {
  const { modul } = await okolje("grok");
  const klici = lazniPonudnik((i) => `besedilo klica ${i + 1}`);
  const strani = Array.from({ length: 7 }, (_, i) => Buffer.concat([JPG, Buffer.from(`stran${i}`)]));
  const { m, ukazi } = lazniProgrami({ pdfinfo: () => [], pdftoppm: () => strani }, { izpis: "Title: x\nPages:          7\n" });
  const r = izid(await modul("sken.pdf", pdf(Array(7).fill(null)), { ...m, razlog: "pdfSken" }));
  assert.equal(klici.length, 2);
  assert.ok(klici[0]!.telo.includes(strani[0]!.toString("base64")) && klici[1]!.telo.includes(strani[6]!.toString("base64")));
  assert.ok(!klici[0]!.telo.includes("application/pdf"));
  assert.match(r, /besedilo klica 1[\s\S]*besedilo klica 2/);
  assert.doesNotMatch(r.split("\n")[0]!, /skrajsano/);
  const u = ukazi.find((x) => x.includes("/usr/bin/pdftoppm"))!;
  assert.deepEqual(u.slice(u.indexOf("-r"), u.indexOf("-r") + 2), ["-r", "150"]);
  assert.ok(u.includes("--unshare-net"));
  const po = lazniPonudnik();
  zavrnjeno(await modul("sken.pdf", pdf([null]), { ...lazniProgrami({}).m, razlog: "pdfSken" }), /skeniran PDF/, /ne zna prebrati PDF/, /poppler-utils|Gemini/);
  assert.equal(po.length, 0);
});

test("sken PDF: stran, ki je poppler ne izrise (slika 1x1), ne gre modelu; prebrane so samo strani pred njo", async () => {
  const { modul } = await okolje("grok");
  const drobna = Buffer.from(JPG);
  drobna.set([0, 1, 0, 1], 13);
  const klici = lazniPonudnik("prva stran");
  const p = (...strani: Buffer[]) => ({ ...lazniProgrami({ pdfinfo: () => [], pdftoppm: () => strani }, { izpis: `Pages: ${strani.length}\n` }).m, razlog: "pdfSken" });
  zavrnjeno(await modul("velika.pdf", pdf([null]), p(drobna)), /skeniran PDF/, /ni bilo mogoče izrisati/, /./);
  assert.equal(klici.length, 0);
  assert.match(izid(await modul("mesana.pdf", pdf([null, null]), p(JPG, drobna))), /, skrajsano\):\n[\s\S]*prvih 1 od 2 strani/);
});

test("sken PDF nad 20 strani: prebranih je prvih 20, izid je oznacen kot delni", async () => {
  const { modul } = await okolje("claude");
  const klici = lazniPonudnik("x");
  const { m, ukazi } = lazniProgrami({ pdfinfo: () => [], pdftoppm: () => Array(20).fill(JPG) }, { izpis: "Pages: 57\n" });
  const r = izid(await modul("dolg.pdf", pdf(Array(57).fill(null)), { ...m, razlog: "pdfSken" }));
  assert.equal(klici.length, 4);
  const u = ukazi.find((x) => x.includes("/usr/bin/pdftoppm"))!;
  assert.deepEqual(u.slice(u.indexOf("-l"), u.indexOf("-l") + 2), ["-l", "20"]);
  assert.match(r.split("\n")[0]!, /, skrajsano\):$/);
  assert.match(r, /prvih 20 od 57 strani/);
  // brez popplerja se strani prestejejo iz PDF: 21 strani ne gre v en klic
  const brez = lazniPonudnik();
  zavrnjeno(await modul("dolg.pdf", pdf(Array(21).fill(null)), { ...lazniProgrami({}).m, razlog: "pdfSken" }), /skeniran PDF/, /20 strani/, /poppler-utils/);
  // stevila strani ni mogoce ugotoviti: PDF ne gre modelu na slepo
  zavrnjeno(await modul("neznano.pdf", Buffer.from(pdf([null]).toString("latin1").replace("/Count", "/Kount"), "latin1"), { ...lazniProgrami({}).m, razlog: "pdfSken" }), /skeniran PDF/, /števila strani/, /poppler-utils/);
  assert.equal(brez.length, 0);
});

test("sken PDF: prekinjen izris ne velja za prebrano stran in nikoli ne ostane brez opozorila", async () => {
  const { modul } = await okolje("grok");
  lazniPonudnik("x");
  const odrezana = JPG.subarray(0, JPG.length - 2);
  const p = (strani: Buffer[], izpis: string, ok = true) => {
    const { m } = lazniProgrami({ pdfinfo: () => [], pdftoppm: () => strani }, { izpis });
    return { ...m, razlog: "pdfSken", zazeni: (async (...a) => { const r = await m.zazeni!(...a); return { ...r, ok: ok && r.ok }; }) as MoznostiBranja["zazeni"] };
  };
  // zadnja stran je zapisana do polovice
  assert.match(izid(await modul("odrezan.pdf", pdf([null, null]), p([JPG, odrezana], "Pages: 2\n"))), /, skrajsano\):\n[\s\S]*prvih 1 od 2 strani/);
  // stevila strani ni mogoce ugotoviti: prekinjen izris in polnih 20 strani povesta, da lahko kaj manjka; dokoncan krajsi izris ne
  const brezStevila = Buffer.from(pdf([null]).toString("latin1").replace("/Count", "/Kount"), "latin1");
  assert.match(izid(await modul("a.pdf", brezStevila, p(Array(3).fill(JPG), "", false))), /, skrajsano\):\n[\s\S]*števila strani ne morem ugotoviti; prebranih je prvih 3/);
  assert.match(izid(await modul("b.pdf", brezStevila, p(Array(20).fill(JPG), ""))), /, skrajsano\):\n[\s\S]*števila strani ne morem ugotoviti; prebranih je prvih 20/);
  assert.doesNotMatch(izid(await modul("c.pdf", brezStevila, p(Array(3).fill(JPG), ""))), /skrajsano|števila strani/);
});

test("velika slika, katere pretvorba je ostala na pol poti, ne gre modelu; knjiga samo s slikami to pove", async () => {
  const { modul } = await okolje();
  const klici = lazniPonudnik("x");
  const velika = png(5000, 10);
  zavrnjeno(await modul("velika.png", velika, lazniProgrami({ convert: () => [JPG.subarray(0, JPG.length - 2)] }).m), /slika PNG/, /pretvorba pa ni uspela/, /pomanjšajte/);
  assert.equal(klici.length, 0);
  izid(await modul("velika.png", velika, lazniProgrami({ convert: () => [JPG] }).m));
  assert.equal(klici.length, 1);
  zavrnjeno(await modul("strip.epub", ustvariZip([
    { pot: "mimetype", vsebina: "application/epub+zip" }, { pot: "META-INF/container.xml", vsebina: '<container><rootfiles><rootfile full-path="k.opf"/></rootfiles></container>' },
    { pot: "k.opf", vsebina: '<package><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>' }, { pot: "a.xhtml", vsebina: '<html><body><img src="1.jpg"/></body></html>' },
  ])), /knjiga EPUB/, /samo slike/, /PDF/);
});

test("odrezan PDF iz LibreOffice se ne prebere, kot da je cel", async () => {
  const { modul } = await okolje();
  const cel = pdf(["Prva stran"]), i = cel.lastIndexOf("%%EOF");
  assert.ok(i > 0);
  zavrnjeno(await modul("p.odp", ODP, lazniProgrami({ soffice: () => [cel.subarray(0, i)] }).m), /predstavitev/, /pretvorbe ni dokončal/, /razdelite|PDF/);
});

test("slike v strani HTML, e-pošti in knjigi EPUB: Lina pove, da jih ni prebrala; brez slik opozorila ni", async () => {
  const { modul } = await okolje();
  const epub = (telo: string) => ustvariZip([
    { pot: "mimetype", vsebina: "application/epub+zip" }, { pot: "META-INF/container.xml", vsebina: '<container><rootfiles><rootfile full-path="k.opf"/></rootfiles></container>' },
    { pot: "k.opf", vsebina: '<package><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>' }, { pot: "a.xhtml", vsebina: `<html><body>${telo}</body></html>` },
  ]);
  const eml = (telo: string) => `From: ana@primer.si\r\nTo: lina@primer.si\r\nSubject: Cenik\r\nDate: Mon, 21 Dec 2026 08:00:00 +0100\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<html><body>${telo}</body></html>`;
  for (const [ime, vsebina] of [["s.html", (t: string) => `<!doctype html><html><body>${t}</body></html>`], ["s.eml", eml], ["s.epub", epub]] as const) {
    for (const slika of ['<img src="cenik.png">', "<svg><path d='M0 0'/></svg>", "<IMG\nsrc=x>"]) assert.match(izid(await modul(ime, vsebina(`<p>Besedilo ob sliki</p>${slika}`))), /POZOR: .*slike ali risbe, ki jih nisem prebrala/, `${ime} ${slika}`);
    assert.doesNotMatch(izid(await modul(ime, vsebina("<p>Samo besedilo o sliki</p><object-opis>brez risbe</object-opis>"))), /slike ali risbe/, ime);
  }
  // sporocilo, katerega stran HTML je ena sama slika, ob njej pa kratko navadno besedilo
  const dvojno = (html: string) => `From: ana@primer.si\r\nSubject: Vabilo\r\nContent-Type: multipart/alternative; boundary="m"\r\n\r\n--m\r\nContent-Type: text/plain\r\n\r\nPoglejte vabilo.\r\n--m\r\nContent-Type: text/html\r\n\r\n${html}\r\n--m--\r\n`;
  const r = izid(await modul("d.eml", dvojno('<img src="cid:vabilo">')));
  assert.ok(r.includes("Poglejte vabilo.") && /slike ali risbe, ki jih nisem prebrala/.test(r), r);
  assert.doesNotMatch(izid(await modul("e.eml", dvojno("<p>Poglejte vabilo.</p>"))), /slike ali risbe/);
});

test("sken PDF: ko drugi klic modela pade, ostane prebrano prvih strani in to pove", async () => {
  const { modul } = await okolje("grok");
  lazniPonudnik((i) => (i === 0 ? "prvih pet" : new Response("{}", { status: 503 })));
  const { m } = lazniProgrami({ pdfinfo: () => [], pdftoppm: () => Array(9).fill(JPG) }, { izpis: "Pages: 9\n" });
  const r = izid(await modul("sken.pdf", pdf(Array(9).fill(null)), { ...m, razlog: "pdfSken" }));
  assert.match(r.split("\n")[0]!, /, skrajsano\):$/);
  assert.match(r, /prvih 5 od 9 strani/);
});

test("pravi poppler in ImageMagick v peskovniku: sken PDF kot slike in pomanjsana slika", { skip: !jeProgram("bwrap", "prlimit", "pdftoppm", "pdfinfo", "convert") && "ni bwrap, poppler-utils ali ImageMagick" }, async () => {
  const { beri } = await okolje("grok");
  const klici = lazniPonudnik("ok");
  izid(await beri("sken.pdf", pdf([null, null, null])));
  assert.equal(klici.length, 1);
  assert.equal(klici[0]!.telo.match(/data:image\/jpeg;base64/g)?.length, 3);
  const r = izid(await beri("velika.png", png(6000, 5000)));
  assert.match(r, /pomanjšan/);
  const b = Buffer.from(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/.exec(klici[1]!.telo)![1]!, "base64");
  assert.ok(b.length <= 4 * 1024 * 1024 && b[0] === 0xff && b[1] === 0xd8);
  // zanka v drevesu strani: brez sesutja, v roku, brez klica z izmisljeno vsebino
  const od = Date.now();
  const z = await beri("zanka.pdf", pdf([null, null], "2 0 R 5 0 R"));
  assert.ok(Date.now() - od < 60_000);
  assert.ok(z.ok || /PDF/.test(z.napaka!));
});

// ---------------------------------------------------------------- 3.: pisarniske datoteke

test("pisarniske vrste: peskovnik brez omrezja, skrit dom, svoj profil brez makrov, vhod samo za branje", async () => {
  const { modul } = await okolje();
  const { m, ukazi, videno } = lazniProgrami({ soffice: () => [docx(odstavek("Besedilo pogodbe"))] });
  assert.equal(izid(await modul("pogodba.rtf", RTF, m)), "Dokument pogodba.rtf (dokument RTF):\nBesedilo pogodbe");
  const u = ukazi[0]!;
  const vhod = u.at(-1)!;
  for (const x of ["--unshare-net", "--die-with-parent", "--headless", "--norestore", "--convert-to"]) assert.ok(u.includes(x), x);
  const i = u.lastIndexOf("--ro-bind");
  assert.deepEqual(u.slice(i, i + 3), ["--ro-bind", vhod, vhod]);
  assert.ok(i > u.indexOf("--bind") && u.indexOf("--") > i, "vhod se veze po zapisljivi mapi");
  const mapa = path.dirname(vhod);
  assert.ok(u.includes(`-env:UserInstallation=file://${mapa}/profil`), u.join(" "));
  assert.ok(u.some((x, j) => x === "--tmpfs" && (homedir() === u[j + 1] || homedir().startsWith(`${u[j + 1]}/`))), "dom je skrit");
  assert.ok(u.some((x) => x.startsWith("--cpu=")) && u.some((x) => x.startsWith("--data=")) && u.some((x) => x.startsWith("--fsize=")));
  assert.match(videno[0]!.profil, /DisableMacrosExecution"[^>]*><value>true/);
  assert.match(videno[0]!.profil, /BlockUntrustedRefererLinks"[^>]*><value>true/);
  assert.match(videno[0]!.profil, /ooSetupSystemLocale"[^>]*><value>sl-SI/);
});

test("pisarniske vrste brez LibreOffice, brez peskovnika, po roku in ob neuspehu: razlog in korak", async () => {
  const { modul } = await okolje();
  zavrnjeno(await modul("p.pptx", ODP, lazniProgrami({}).m), /predstavitev ODP/, /LibreOffice.*ni nameščen/, /shranite kot PDF/);
  const nestisnjen = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), Buffer.alloc(22), Buffer.from([8, 0, 0, 0]), Buffer.from("mimetypeapplication/vnd.oasis.opendocument.spreadsheet"), ustvariZip([{ pot: "content.xml", vsebina: "<x/>" }])]);
  zavrnjeno(await modul("p.xlsx", nestisnjen, lazniProgrami({}).m), /preglednica ODS/, /LibreOffice.*ni nameščen/, /shranite kot PDF/);
  zavrnjeno(await modul("p.odp", ODP, { najdi: (i) => (i === "bwrap" ? null : `/usr/bin/${i}`) }), /predstavitev ODP/, /peskovnik.*bubblewrap/, /shranite kot PDF/);
  zavrnjeno(await modul("p.odp", ODP, lazniProgrami({ soffice: () => [] }, { potekel: true }).m), /predstavitev ODP/, /60 s/, /shranite kot PDF/);
  zavrnjeno(await modul("p.ppt", cfb("PowerPoint Document"), lazniProgrami({ soffice: () => [] }).m), /predstavitev PPT/, /ni mogel odpreti.*geslo/, /shranite kot PDF/);
  const klici = lazniPonudnik();
  zavrnjeno(await modul("p.rtf", RTF, lazniProgrami({ soffice: () => [docx(odstavek(""))] }).m), /dokument RTF/, /nima vidnega besedila/, /./);
  assert.equal(klici.length, 0, "prazen dokument ne gre modelu");
});

test("DOCX samo s slikami: strani dobi model kot slike, besedilo iz pretvorbe se ne vrne; druge zavrnitve povedo razlog brez pretvorbe", async () => {
  const { modul } = await okolje("claude");
  const klici = lazniPonudnik("besedilo s skena");
  const { m } = lazniProgrami({ soffice: () => [pdf(["SKRITO IZ PRETVORBE"])], pdfinfo: () => [], pdftoppm: () => [JPG] }, { izpis: "Pages: 1\n" });
  const r = izid(await modul("sken.docx", SKEN_DOCX, { ...m, razlog: "pdfSken" }));
  assert.match(r, /^Dokument sken\.docx \(dokument DOCX\):\nPOZOR: .*prebral model[^\n]*\nbesedilo s skena$/);
  assert.equal(klici.length, 1);
  assert.ok(klici[0]!.telo.includes("image/jpeg") && !klici[0]!.telo.includes("application/pdf"));
  for (const [razlog, kaj] of [["velik", /15 MB/], ["bomba", /meje varnega branja/], ["poskodovan", /poškodovana/], ["sifriran", /geslom/], ["cas", /v dovoljenem času/], ["prazen", /nima vidnega besedila/], [undefined, /ni bilo mogoče/]] as const) {
    const { m: x, ukazi } = lazniProgrami({ soffice: () => [pdf(["SKRITO"])] });
    zavrnjeno(await modul("a.docx", DOCX, { ...x, ...(razlog ? { razlog } : {}) }), /dokument DOCX/, kaj, /\. \S.*\.$/);
    assert.equal(ukazi.length, 0);
  }
  assert.equal(klici.length, 1);
});

test("rok pretvorbe: program, ki se ne konca, je ustavljen, za njim ne ostane nic", { skip: !jeProgram("bwrap", "prlimit") && "ni bwrap" }, async () => {
  const { modul } = await okolje();
  const spi = ["/usr/bin/sleep", `60.${process.pid}`];
  const zazeni: MoznostiBranja["zazeni"] = (u, mapa, rok, s) => zazeniUkaz([...u.slice(0, u.indexOf("/usr/bin/soffice")), ...spi], mapa, rok, s);
  const najdi = (i: string) => (i === "soffice" ? "/usr/bin/soffice" : najdiNaPoti(i));
  const brezProcesa = async () => {
    await new Promise((k) => setTimeout(k, 300));
    assert.ok(!spawnSync("ps", ["-eo", "args"], { encoding: "utf8" }).stdout.includes(spi.join(" ")), "proces je ostal");
  };
  let od = Date.now();
  zavrnjeno(await modul("p.odp", ODP, { najdi, zazeni, rokMs: 700 }), /predstavitev ODP/, /ni končal/, /shranite kot PDF/);
  assert.ok(Date.now() - od < 20_000);
  await brezProcesa();
  // preklic naloge ustavi pretvorbo takoj, ne sele po roku
  const p = new AbortController();
  setTimeout(() => p.abort(), 500);
  od = Date.now();
  zavrnjeno(await modul("p.odp", ODP, { najdi, zazeni, signal: p.signal }), /predstavitev ODP/, /prekinjeno/, /./);
  assert.ok(Date.now() - od < 20_000);
  await brezProcesa();
});

test("izhod pretvorbe: povezava na lastnikovo datoteko se ne prebere", async () => {
  const { modul, root } = await okolje();
  const tuja = path.join(root, "tuja.pdf");
  writeFileSync(tuja, pdf(["TUJA SKRIVNOST"]));
  const { m } = lazniProgrami({ soffice: () => [] });
  const r = await modul("p.rtf", RTF, { ...m, zazeni: async (_u, mapa) => { symlinkSync(tuja, path.join(mapa, "izhod", "vhod.pdf")); return { ok: true, potekel: false, izpis: "" }; } });
  assert.equal(r.ok, false);
  assert.doesNotMatch(JSON.stringify(r), /TUJA/);
});

test("predstavitev: prosojnice po vrsti z oznako, prazna ostane, skrita odpade (pravi LibreOffice)", { skip: !PISARNA && "ni LibreOffice ali bwrap" }, async () => {
  const { beri } = await okolje();
  const klici = lazniPonudnik();
  const r = izid(await beri("predstavitev.odp", ODP));
  assert.equal(r.split("\n")[0], "Dokument predstavitev.odp (predstavitev ODP):");
  assert.match(r, /--- Prosojnica 1 ---\nPrva prosojnica čšž 1\.234,56 EUR\n+--- Prosojnica 2 ---\n\(brez besedila[^\n]*\)\n+--- Prosojnica 3 ---\nZadnja prosojnica$/);
  assert.doesNotMatch(r, /SKRITA/);
  assert.match(r, /[Ss]krite prosojnice/);
  assert.equal(klici.length, 0, "besedilo prebere Lina, ne model");
});

test("predstavitev PPTX: zaznana po vsebini, stara razlicica LibreOffice brez oznake strani to pove", async () => {
  const { modul } = await okolje();
  const pptx = ustvariZip([{ pot: "[Content_Types].xml", vsebina: "<Types/>" }, { pot: "ppt/presentation.xml", vsebina: "<p/>" }]);
  const znak = (ukaz: string[]) => /"value":"([0-9a-f]+)"/.exec(ukaz[ukaz.indexOf("--convert-to") + 1]!)![1]!;
  const { m, ukazi } = lazniProgrami({ soffice: (_v, u) => [pdf([`Ena${znak(u)}`, `Dva${znak(u)}`])] });
  const r = izid(await modul("p.pptx", pptx, m));
  assert.match(r, /^Dokument p\.pptx \(predstavitev PPTX\):\n/);
  assert.match(r, /--- Prosojnica 1 ---\nEna\n+--- Prosojnica 2 ---\nDva$/);
  assert.doesNotMatch(r, new RegExp(znak(ukazi[0]!)));
  const staro = izid(await modul("p.pptx", pptx, lazniProgrami({ soffice: () => [pdf(["Ena", "Dva"])] }).m));
  assert.match(staro, /mej(?:e)? prosojnic ni/);
  assert.match(staro, /Ena[\s\S]*Dva/);
});

test("predstavitev samo s slikami: strani prebere model iz izrisa brez oznak, oznaceno kot prebrano s slike", async () => {
  const { modul } = await okolje("claude");
  const klici = lazniPonudnik("besedilo s slike");
  const znak = (ukaz: string[]) => /"value":"([0-9a-f]+)"/.exec(ukaz[ukaz.indexOf("--convert-to") + 1]!)?.[1];
  const { m } = lazniProgrami({ soffice: (_v, u) => [Buffer.concat([pdf([znak(u) ?? null]), Buffer.from("/Subtype/Image")])], pdfinfo: () => [], pdftoppm: (v) => { assert.ok(!/BT \/F1/.test(v.toString("latin1")), "izris brez oznake"); return [JPG]; } }, { izpis: "Pages: 1\n" });
  const r = izid(await modul("p.odp", ODP, m));
  assert.equal(klici.length, 1);
  assert.match(r, /prebral model/);
  assert.match(r, /besedilo s slike/);
  // cesar na izrisu ni, pove opomba; slika je prebrana, zato je ne omenja
  const c = izid(await modul("p.pptx", pptx({ deli: ["image", "comments"], opombe: "OPOMBA" }, { skrita: true }), m));
  assert.deepEqual(c.split("\n").filter((v) => v.startsWith("POZOR: ")).slice(1), ["POZOR: na prosojnici 1 je komentar, ki ga nisem prebrala.", "POZOR: na prosojnici 1 so opombe govorca, ki jih nisem prebrala.", "POZOR: skrite prosojnice (1) niso prebrane; številke štejejo samo vidne prosojnice."]);
});

test("predstavitev samo s sliko: pravi LibreOffice in poppler, model dobi izris strani", { skip: !(PISARNA && jeProgram("pdftoppm", "pdfinfo")) && "ni LibreOffice, bwrap ali poppler-utils" }, async () => {
  const { beri } = await okolje("grok");
  const klici = lazniPonudnik("besedilo s slike");
  const r = izid(await beri("p.odp", odf("presentation", "", '<draw:page draw:name="p1"><draw:frame svg:x="2cm" svg:y="2cm" svg:width="9cm" svg:height="9cm"><draw:image xlink:href="Pictures/a.png" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame></draw:page>', [{ pot: "Pictures/a.png", vsebina: png(64, 64) }])));
  assert.match(r, /^Dokument p\.odp \(predstavitev ODP\):\nPOZOR: .*prebral model[^\n]*\nbesedilo s slike$/);
  assert.equal(klici.length, 1);
  assert.equal(klici[0]!.telo.match(/data:image\/jpeg;base64/g)?.length, 1);
});

test("preglednica ODS: listi, celice in cele oznake; skriti list in vrstica odpadeta in to pove (pravi LibreOffice)", { skip: !PISARNA && "ni LibreOffice ali bwrap" }, async () => {
  const { beri } = await okolje();
  const ods = odf("spreadsheet", '<style:style style:name="skrit" style:family="table"><style:table-properties table:display="false"/></style:style>',
    `<table:table table:name="Racuni" table:print-ranges="Racuni.A1:Racuni.B2">${vrsta("Naziv", ...Array.from({ length: 14 }, (_, i) => `Stolpec ${i}`))}${vrsta("Zelo dolga oznaka postavke, ki je sirsa od stolpca 11990", ...Array.from({ length: 14 }, (_, i) => 1000.5 + i))}${vrsta("Zunaj obmocja tiskanja", 7)}</table:table><table:table table:name="Skriti" table:style-name="skrit">${vrsta("SKRITI LIST")}</table:table>`);
  const r = izid(await beri("racuni.ods", ods));
  assert.match(r.split("\n")[0]!, /^Dokument racuni\.ods \(preglednica ODS\):$/);
  assert.match(r, /Zelo dolga oznaka postavke, ki je sirsa od stolpca 11990 \| 1000\.5 \| 1001\.5 .*\| 1013\.5/);
  assert.match(r, /Zunaj obmocja tiskanja \| 7/);
  assert.doesNotMatch(r, /SKRITI LIST/);
  assert.match(r, /skriti listi so izpuščeni/);
});

test("RTF: vidno besedilo s sumniki, skrito odpade, sledene spremembe so oznacene (pravi LibreOffice)", { skip: !PISARNA && "ni LibreOffice ali bwrap" }, async () => {
  const { beri } = await okolje();
  const r = izid(await beri("pogodba.rtf", RTF));
  assert.match(r, /Pogodba črkovje cena 1\.234,56 EUR\nkonec$/);
  assert.match(r, /POZOR: .*skrito besedilo/);
  assert.doesNotMatch(r, /SKRITO/);
  const s = izid(await beri("sled.rtf", String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0 Arial;}}{\*\revtbl{Neznan;}{Avtor;}}\f0 Cena {\deleted\revauthdel1\revdttmdel0 100 EUR}{\revised\revauth1\revdttm0 200 EUR}.\par}`));
  assert.match(s, /\nPOZOR: [^\n]*ni prebran[^\n]*\nCena 200 EUR\.$/, "izbrisano besedilo ni prebrano kot veljavno, izpust je povedan");
  assert.equal(izid(await beri("navaden.rtf", String.raw`{\rtf1\ansi\ansicpg1250\deff0{\fonttbl{\f0 Arial;}}\f0\fs24 Navaden \u269?as, 5 EUR\par}`)), "Dokument navaden.rtf (dokument RTF):\nNavaden čas, 5 EUR", "navaden dokument nima oznake");
});

test("zunanja povezava v predstavitvi ne odpre omrezja (pravi LibreOffice)", { skip: !PISARNA && "ni LibreOffice ali bwrap" }, async () => {
  let obiskov = 0;
  const streznik = http.createServer((_q, o) => { obiskov++; o.end(png(8, 8)); });
  await new Promise<void>((k) => streznik.listen(0, "127.0.0.1", k));
  try {
    const naslov = `http://127.0.0.1:${(streznik.address() as { port: number }).port}/a.png`;
    const { beri } = await okolje();
    const r = izid(await beri("p.odp", odf("presentation", "", `<draw:page draw:name="p1">${okvir("Besedilo")}<draw:frame svg:x="2cm" svg:y="8cm" svg:width="5cm" svg:height="5cm"><draw:image xlink:href="${naslov}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame></draw:page>`)));
    assert.match(r, /Besedilo/);
    assert.equal(obiskov, 0);
  } finally {
    streznik.close();
  }
});

test("stari Office: vrsta iz imenika vsebnika, geslo in Outlook imata svoj razlog", async () => {
  const { modul } = await okolje();
  const p = () => lazniProgrami({ soffice: (_v, u) => [/xlsx/.test(u.join(" ")) ? readFileSync(new URL(import.meta.url)) : docx(odstavek("Besedilo"))] });
  const doc = p();
  assert.match(izid(await modul("x.doc", cfb("WordDocument"), doc.m)), /\(dokument DOC\)/);
  assert.match(doc.ukazi[0]!.at(-1)!, /vhod\.doc$/);
  assert.equal(cilj(doc.ukazi[0]!), "docx");
  const xls = p();
  await modul("x.xls", cfb("Workbook"), xls.m);
  assert.match(xls.ukazi[0]!.at(-1)!, /vhod\.xls$/);
  assert.equal(xls.ukazi[0]![xls.ukazi[0]!.indexOf("--convert-to") + 1], "xlsx");
  zavrnjeno(await modul("x.docx", cfb("EncryptionInfo", "EncryptedPackage"), { ...p().m, razlog: "sifriran" }), /dokument Office/, /geslom/, /brez gesla/);
  zavrnjeno(await modul("x.msg", cfb("__properties_version1.0"), p().m), /MSG/, /ne znam/, /EML/);
});

// ---------------------------------------------------------------- 4.: arhivi

test("ZIP: seznam z velikostmi in skupaj, nic razpakirano; nad 200 imen je delni", async () => {
  const { beri } = await okolje();
  const r = izid(await beri("a.zip", ustvariZip([{ pot: "mapa/racun.pdf", vsebina: "x".repeat(2048) }, { pot: "beri.txt", vsebina: "SKRIVNA VSEBINA" }])));
  assert.match(r.split("\n")[0]!, /^Dokument a\.zip \(arhiv ZIP, samo seznam vsebine\):$/);
  assert.match(r, /Datotek: 2/);
  assert.match(r, /mapa\/racun\.pdf \(2,0 KB\)/);
  assert.match(r, /beri\.txt \(15 B\)/);
  assert.match(r, /skupaj 2,0 KB/);
  assert.doesNotMatch(r, /SKRIVNA/);
  const v = izid(await beri("v.zip", ustvariZip(Array.from({ length: 230 }, (_, i) => ({ pot: `d${i}.txt`, vsebina: "a" })))));
  assert.match(v.split("\n")[0]!, /, skrajsano\):$/);
  assert.match(v, /d199\.txt/);
  assert.doesNotMatch(v, /d200\.txt/);
  assert.match(v, /200 od 230/);
});

test("ZIP: imena brez nevidnih in smernih znakov; imena starega arhiva brez oznake UTF-8 so prebrana kot CP852 in oznacena", async () => {
  const { beri } = await okolje();
  const r = izid(await beri("a.zip", ustvariZip([{ pot: "mapa/racun\u202efdp.exe", vsebina: "a" }, { pot: "ni\u200bc\u2066.txt", vsebina: "b" }])));
  assert.match(r, /\nmapa\/racunfdp\.exe \(1 B\)\nnic\.txt \(1 B\)$/);
  assert.match(r, /POZOR: .*nevidn.*smern/);
  assert.doesNotMatch(izid(await beri("n.zip", ustvariZip([{ pot: "račun š.txt", vsebina: "a" }]))), /POZOR/);
  // isti arhiv z imeni v DOS naboru: zastavica UTF-8 (bit 11) pocisceni v obeh glavah; imeni se razlikujeta samo po naglaseni crki
  const stari = Buffer.from(ustvariZip([{ pot: "ra1un.txt", vsebina: "a" }, { pot: "ra2un.txt", vsebina: "b" }]));
  for (let i = 0; i + 46 < stari.length; i++) {
    if (stari.readUInt32LE(i) === 0x04034b50) stari.writeUInt16LE(stari.readUInt16LE(i + 6) & ~0x800, i + 6);
    if (stari.readUInt32LE(i) === 0x02014b50) stari.writeUInt16LE(stari.readUInt16LE(i + 8) & ~0x800, i + 8);
  }
  for (const [iz, v] of [["ra1un", 0x9f], ["ra2un", 0x86]] as const) for (let i = stari.indexOf(iz); i >= 0; i = stari.indexOf(iz)) stari[i + 2] = v;
  const c = izid(await beri("stari.zip", stari));
  assert.match(c, /\nračun\.txt \(1 B\)\nraćun\.txt \(1 B\)$/);
  assert.match(c, /POZOR: .*CP852.*napačn/);
});

test("arhiv: bomba, geslo, poskodovan ZIP in druge vrste so zavrnjeni z razlogom", async () => {
  const { beri } = await okolje();
  const od = Date.now();
  zavrnjeno(await beri("b.zip", ustvariZip([{ pot: "b.bin", vsebina: Buffer.alloc(30 * 1024 * 1024) }])), /arhiv ZIP/, /bomba/, /./);
  assert.ok(Date.now() - od < 15_000);
  const s = ustvariZip([{ pot: "a.txt", vsebina: "abc" }]);
  s.writeUInt16LE(1, s.indexOf(Buffer.from("504b0102", "hex")) + 8);
  zavrnjeno(await beri("s.zip", s), /arhiv ZIP/, /[Ss]ifriran|geslom/, /./);
  zavrnjeno(await beri("p.zip", ustvariZip([{ pot: "a.txt", vsebina: "abc" }]).subarray(0, 40)), /arhiv ZIP/, /./, /./);
  const tar = Buffer.alloc(1024);
  tar.write("a.txt", 0);
  tar.write("ustar", 257);
  for (const [ime, b, v] of [
    ["a.7z", Buffer.from("377abcaf271c0004", "hex"), /7z/], ["a.tar", tar, /TAR/], ["a.gz", Buffer.from("1f8b0800000000000003", "hex"), /GZ/],
    ["a.rar", Buffer.from("Rar!\x1a\x07\x01\0", "latin1"), /RAR/],
  ] as const) zavrnjeno(await beri(ime, b), v, /seznama te vrste ne znam/, /ZIP/);
});

// ---------------------------------------------------------------- 5.: zvok in video

test("zvok: Gemini ga prepise (poziv za govor), model brez zvoka in prevelik posnetek imata razlog in 0 klicev", async () => {
  const g = await okolje("gemini");
  const klici = lazniPonudnik("Dober dan.\nNa posnetku je pozdrav.");
  const r = izid(await g.beri("klic.mp3", MP3));
  assert.equal(klici.length, 1);
  assert.ok(klici[0]!.telo.includes("audio/mpeg"));
  assert.match(klici[0]!.telo, /[Pp]repiši govor/);
  assert.match(r, /^Dokument klic\.mp3 \(zvok MP3\):\n.*prepis.*model/i);
  const c = await okolje("claude");
  const k2 = lazniPonudnik();
  zavrnjeno(await c.beri("klic.mp3", MP3), /zvok MP3/, /ne zna prebrati zvoka/, /Gemini ali Vertex/);
  zavrnjeno(await g.beri("velik.mp3", Buffer.concat([MP3, Buffer.alloc(15 * 1024 * 1024)])), /zvok MP3/, /15 MB/, /krajš/);
  assert.equal(k2.length, 0);
});

// ---------------------------------------------------------------- 6.: besedilo, HTML, EML, EPUB

test("HTML: samo vidno besedilo, celice locene, brez skript, slogov, opomb in skritih delov", async () => {
  const { beri } = await okolje();
  const html = `<!doctype html><html><head><title>Ponudba</title><style>p{color:red}</style><script>var a="<p>SKRIPTA</p>"</script></head><body><!-- OPOMBA --><h1>Ponudba &scaron;t. 7</h1><p>Cena: <b>1.234,56&nbsp;&euro;</b><br>rok&#58; petek</p><div style="display: none">SKRITO1 <div>SKRITO2</div></div><p hidden>SKRITO3</p><table><tr><th>Naziv</th><th>Kos</th></tr><tr><td>Miza</td><td>2</td></tr></table><ul><li>prva</li><li>druga</li></ul><p>a &lt; b &amp;lt;</p></body></html>`;
  const r = izid(await beri("p.html", html));
  assert.match(r.split("\n")[0]!, /^Dokument p\.html \(stran HTML\):$/);
  assert.match(r, /Ponudba št\. 7\n+Cena: 1\.234,56 €\nrok: petek/);
  assert.match(r, /Naziv \| Kos\nMiza \| 2/);
  assert.match(r, /- prva\n- druga/);
  assert.match(r, /a < b &lt;/);
  assert.doesNotMatch(r, /SKRI|OPOMBA|color/);
  assert.match(r, /POZOR: .*skrit/);
  // nabor znakov: naveden velja samo za bajte, ki niso UTF-8
  assert.match(izid(await beri("n.html", Buffer.from('<meta charset="iso-8859-2"><p>\xb9uma \xbeara</p>', "latin1"))), /\nšuma žara$/);
  assert.match(izid(await beri("u.html", '<meta charset="utf-16"><p>šuma</p>')), /\nšuma$/);
  zavrnjeno(await beri("s.html", "<script>x</script><p hidden>SKRITO</p>"), /stran HTML/, /nima vidnega besedila/, /./);
  // ovoj z velikostjo pisave 0 (glasila MJML) nosi vidno besedilo; skrit odstavek brez </p> ne skrije naslednjega
  assert.equal(besediloHtml('<td style="font-size:0px;padding:10px"><div style="font-size:13px">Racun 12</div></td>').besedilo, "Racun 12");
  assert.deepEqual(besediloHtml("<p hidden>SKRITO<p>Vidno"), { besedilo: "Vidno", skrito: true, nepreverjeno: false, delno: false });
  // elementi v vrstici ne zlepijo besed
  assert.equal(besediloHtml("<p>Ena<iframe>dva</iframe><object>tri</object><textarea>stiri</textarea><select><option>pet<option>sest</select><button>sedem</button><svg><text>osem</text><text>devet</text></svg>deset</p>").besedilo.replace(/\s+/g, " "), "Ena dva tri stiri pet sest sedem osem devet deset");
  assert.equal(besediloHtml("<p>Raz<b>lič</b>ica <span>1</span>2</p>").besedilo, "Različica 12", "poudarek besede ne razdeli");
  // brez koncnice .html: prepoznan po zacetku
  assert.match(izid(await beri("stran.dat", html)), /\(stran HTML\)/);
});

test("HTML: sovrazna stran ne zadrzi Line (linearno)", () => {
  for (const s of ["<p>".repeat(400_000), "<div style=\"display:none\">".repeat(50_000), `<a ${"x ".repeat(500_000)}`, "<!--".repeat(300_000), `<p title="${"a=".repeat(400_000)}`, `<p${" ".repeat(900_000)}>x`,
    `<style>${".a{color:red}".repeat(300_000)}</style>${"<p class=a>x".repeat(100_000)}`, `<style>${"/*".repeat(1_000_000)}`, "<style>".repeat(400_000), `<style>${"a{".repeat(1_000_000)}`, `${"<b>".repeat(300_000)}${"</i>".repeat(300_000)}`,
    `<li><ul>${"<b>".repeat(300_000)}${"<li></li>".repeat(300_000)}`, `<p style="background:${"a-".repeat(500_000)}">x`, `<style>.a{font:${"1".repeat(1_000_000)};color:${"var(--a,".repeat(100_000)}}</style><p class=a>x`,
    `<style>.a{${Array.from({ length: 9 }, (_, i) => `--a:${i}${"var(--a)".repeat(100)};`).join("")}color:var(--a);background:var(--a)}</style>${"<p class=a>x".repeat(100)}`]) {
    const od = Date.now();
    besediloHtml(s);
    assert.ok(Date.now() - od < 6000, `${s.slice(0, 20)}: ${Date.now() - od} ms`);
  }
  assert.deepEqual(besediloHtml("<p>a</p>".repeat(1000), Date.now() - 1), { besedilo: "", skrito: false, nepreverjeno: false, delno: true }, "po roku ne bere naprej");
});

test("sovrazna e-posta, knjiga in 24 MB oznak: v roku, z mejo spomina in oznako, da je prebran samo zacetek", async () => {
  const { modul } = await okolje();
  const poglavje = `<p>${Array.from({ length: 12_000 }, (_, i) => (i * 7919) % 99_991).join(" ")}</p>`;
  const knjiga = ustvariZip([
    { pot: "META-INF/container.xml", vsebina: '<rootfile full-path="k.opf"/>' }, { pot: "a.xhtml", vsebina: poglavje },
    { pot: "k.opf", vsebina: `<item id="a" href="a.xhtml"/>${Array.from({ length: 100_000 }, (_, i) => `<itemref idref="a" n="${(i * 7919) % 99_991}"/>`).join("")}` },
  ]);
  const glava = "From: a@primer.si\nTo: b@primer.si\nSubject: x\nMIME-Version: 1.0\nContent-Type: multipart/mixed; boundary=a\n\n";
  // oznake brez konca v imeniku knjige in predstavitve
  const { m } = lazniProgrami({ soffice: pisarna(["Ena", "Dva"]) });
  for (const [ime, b] of [
    ["b.epub", ustvariZip([{ pot: "META-INF/container.xml", vsebina: '<rootfile full-path="k.opf"/>' }, { pot: "k.opf", vsebina: "<item ".repeat(1_000_000) }])],
    ["b.pptx", ustvariZip([{ pot: "ppt/presentation.xml", vsebina: "<p:sldId ".repeat(1_000_000) }, { pot: "ppt/_rels/presentation.xml.rels", vsebina: "<Relationship ".repeat(1_000_000) }])],
    ["c.pptx", pptx({ opombe: `<a:t ${"<a:t ".repeat(1_000_000)}` }, {})],
  ] as const) {
    const od = Date.now();
    await modul(ime, b, m);
    assert.ok(Date.now() - od < 15_000, `${ime}: ${Date.now() - od} ms`);
  }
  for (const [ime, b] of [["a.html", "<p>a".repeat(6_000_000)], ["a.eml", `${glava}${"--a\n\nx\n".repeat(2_500_000)}`], ["b.eml", `${glava}--a\n${"Content-Type: multipart/alternative; boundary=a\n\n--a\n".repeat(200_000)}`], ["k.epub", knjiga]] as const) {
    const od = Date.now();
    const r = await modul(ime, b);
    assert.ok(Date.now() - od < 15_000, `${ime}: ${Date.now() - od} ms`);
    if (ime !== "b.eml") assert.match(izid(r).split("\n")[0]!, /, skrajsano\):$/, ime);
    assert.ok((r.ok ? r.rezultat : r.napaka).length < 700_000, ime);
  }
  assert.ok(process.memoryUsage().rss < 1500 * 1024 * 1024);
});

test("EML: glave, besedilni del (quoted-printable, base64, nabor znakov) in imena prilog; priloge niso prebrane", async () => {
  const { beri } = await okolje();
  const eml = Buffer.from([
    "From: =?UTF-8?B?Sm/FvmU=?= <joze@primer.si>", "To: info@primer.si", "Subject: =?windows-1250?Q?Naro=E8ilo?= =?windows-1250?Q?_=9At._7?=", "Date: Tue, 22 Dec 2026 10:00:00 +0100",
    "MIME-Version: 1.0", 'Content-Type: multipart/mixed;', '\tboundary="=_a+(1).b"', "", "uvod", "--=_a+(1).b", 'Content-Type: multipart/alternative; boundary="=_a+(1).b1"', "",
    "--=_a+(1).b1", "Content-Type: text/plain; charset=windows-1250", "Content-Transfer-Encoding: quoted-printable", "", "Po=9Aljite =9Ee danes, cena 1.234,56=", " EUR.", "--=_a+(1).b1",
    "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "", Buffer.from("<p>HTML razlicica</p>").toString("base64"), "--=_a+(1).b1--", "",
    "--=_a+(1).b", "Content-Type: application/pdf", `Content-Disposition: attachment; filename*0*=utf-8''ra%C4%8D; filename*1="un.pdf"`, "Content-Transfer-Encoding: base64", "", Buffer.from("VSEBINA PRILOGE").toString("base64"),
    "--=_a+(1).b", 'Content-Type: image/png; name="=?UTF-8?Q?slika=C5=A1.png?="', "", "x", "--=_a+(1).b--", ""].join("\r\n"), "latin1");
  const r = izid(await beri("sporocilo.eml", eml));
  assert.match(r.split("\n")[0]!, /^Dokument sporocilo\.eml \(e-pošta EML\):$/);
  assert.match(r, /Od: Jože <joze@primer\.si>\nZa: info@primer\.si\nZadeva: Naročilo št\. 7\nDatum: Tue, 22 Dec 2026 10:00:00 \+0100/);
  assert.match(r, /\n\nPošljite že danes, cena 1\.234,56 EUR\.$/);
  assert.doesNotMatch(r, /HTML razlicica|VSEBINA|uvod/);
  assert.match(r, /\+0100\nPriloge \(vsebina ni prebrana\): račun\.pdf, slikaš\.png\n/);
  // samo HTML: vidno besedilo brez skritega
  const h = izid(await beri("h.eml", 'From: a@primer.si\nTo: b@primer.si\nSubject: x\nMIME-Version: 1.0\nContent-Type: text/html; charset=utf-8\n\n<p>Vidno</p><p style="display:none">SKRITO</p>'));
  assert.match(h, /\n\nVidno$/);
  assert.doesNotMatch(h, /SKRITO/);
});

test("EPUB: poglavja po vrstnem redu knjige (spine), ne po imenih datotek", async () => {
  const { beri } = await okolje();
  const r = izid(await beri("k.epub", ustvariZip([
    { pot: "mimetype", vsebina: "application/epub+zip" },
    { pot: "META-INF/container.xml", vsebina: '<container><rootfiles><rootfile full-path="OEBPS/k.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
    { pot: "OEBPS/a.xhtml", vsebina: "<html><body><h1>Druga glava</h1></body></html>" },
    { pot: "OEBPS/b 1.xhtml", vsebina: "<html><body><h1>Prva glava</h1><p>čšž</p></body></html>" },
    { pot: "OEBPS/k.opf", vsebina: '<opf:package xmlns:opf="x"><opf:manifest><opf:item href="a.xhtml" id="d"/><opf:item id="p" href="b%201.xhtml"/></opf:manifest><opf:spine><opf:itemref idref="p"/><opf:itemref idref="d"/></opf:spine></opf:package>' },
  ])));
  assert.match(r, /^Dokument k\.epub \(knjiga EPUB\):\n[\s\S]*--- Poglavje 1 ---\nPrva glava\n+čšž\n+--- Poglavje 2 ---\nDruga glava$/);
  zavrnjeno(await beri("p.epub", ustvariZip([{ pot: "mimetype", vsebina: "application/epub+zip" }])), /knjiga EPUB/, /poglavij/, /./);
});

test("besedilne vrste (JSON, XML, YAML, LOG, koda) in windows-1250: besedilo do znaka, dolgo je oznaceno", async () => {
  const { beri } = await okolje();
  for (const [ime, s] of [["a.json", '{"cena": 1234.5}\n'], ["a.xml", "<?xml version=\"1.0\"?>\n<a b=\"1\">x</a>"], ["a.yaml", "a: 1\nb:\n  - č\n"], ["a.log", "12:00 napaka\r\n12:01 v redu"], ["a.py", "def f():\n\treturn 1\n"], ["Makefile", "vse:\n\techo\n"]] as const) {
    const r = izid(await beri(ime, s));
    assert.match(r.split("\n")[0]!, new RegExp(`^Dokument ${ime.replace(".", "\\.")} \\(besedilo`));
    assert.ok(r.endsWith(`\n${s}`), JSON.stringify(r));
  }
  zavrnjeno(await beri("p.json", " \n\t\n"), /besedilo/, /nima vidnega besedila/, /./);
  const w = izid(await beri("w.txt", Buffer.from("Cena \xe8rpalke je 5 EUR, \x9auma \x9eara.", "latin1")));
  assert.match(w, /Cena črpalke je 5 EUR, šuma žara\.$/);
  const d = izid(await beri("d.log", "vrstica\n".repeat(100_000)));
  assert.match(d.split("\n")[0]!, /, skrajsano\):$/);
  assert.match(d, /POZOR: .*samo začetek/);
});

// ---------------------------------------------------------------- 7.: vse drugo

test("neznano, prazno, sifrirano, poskodovano: vrsta, razlog in naslednji korak; nic ne gre modelu", async () => {
  const { beri } = await okolje();
  const klici = lazniPonudnik();
  const nakljucno = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919 + (i >> 3) * 31 + 1) & 255));
  for (const [ime, b, v, r, k] of [
    ["p.bin", Buffer.alloc(0), /prazna datoteka/, /0 bajtov/, /./],
    ["x.dat", Buffer.concat([Buffer.from([0, 1, 2, 3]), nakljucno]), /neznana/, /ne prepoznam/, /PDF|besedilo/],
    ["y.dat", Buffer.from(Array.from({ length: 4096 }, (_, i) => 1 + ((i * 7919 + (i >> 3) * 31) % 255))), /neznana/, /ne prepoznam/, /PDF|besedilo/],
    ["s.tiff", Buffer.from("49492a0008000000", "hex"), /TIFF/, /ne znam/, /PNG|PDF/],
    ["s.bmp", Buffer.concat([Buffer.from("BM"), Buffer.alloc(60)]), /BMP/, /ne znam/, /PNG/],
    ["p.exe", Buffer.concat([Buffer.from("MZ"), Buffer.alloc(100)]), /program/, /ne znam/, /./],
    ["b.sqlite", Buffer.from("SQLite format 3\0", "latin1"), /SQLite/, /ne znam/, /CSV/],
    ["d.docx", Buffer.from("PK\x03\x04pokvarjeno", "latin1"), /DOCX|ZIP/, /poškodovan|zgrajen/, /./],
    ["l.pdf", Buffer.from("%PDF-1.4\nnic"), /PDF/, /poškodovan|zgrajen/, /./],
    ["r.odg", odf("drawing", "", ""), /OpenDocument/, /ne znam/, /PDF/],
    ["pol.png", png(8, 8).subarray(0, 12), /slika PNG/, /poškodovana/, /PNG|JPEG/],
  ] as const) zavrnjeno(await beri(ime, b), v, r, k);
  assert.equal(klici.length, 0);
});

test("300 MB: zavrnjena brez branja, z vrsto, razlogom in korakom", async () => {
  const { orodje, pot } = await okolje();
  const p = pot("posnetek.mp4", Buffer.concat([Buffer.alloc(4), Buffer.from("ftypisom")]));
  truncateSync(p, 300 * 1024 * 1024);
  const od = Date.now();
  const prej = process.memoryUsage().rss;
  zavrnjeno((await orodje.izvedi({ pot: p }, kontekst())) as never, /video/, /300,0 MB.*25 MB/, /./);
  assert.ok(Date.now() - od < 2000 && process.memoryUsage().rss - prej < 100 * 1024 * 1024);
  const p2 = pot("velika.pptx", ustvariZip([{ pot: "[Content_Types].xml", vsebina: "<Types/>" }, { pot: "ppt/presentation.xml", vsebina: "<p/>" }]));
  truncateSync(p2, 26 * 1024 * 1024);
  zavrnjeno((await orodje.izvedi({ pot: p2 }, kontekst())) as never, /predstavitev PPTX/, /26,0 MB.*25 MB/, /./);
});

test("neveljavne glave: noben zacetek vrste z nakljucnim ali odrezanim repom ne zrusi branja", async () => {
  const { modul } = await okolje();
  lazniPonudnik("x");
  let seme = 42;
  const n = (m: number) => (seme = (seme * 1103515245 + 12345) & 0x7fffffff) % m;
  const glave = [png(8, 8), JPG, MP3, ODP, pdf([null]), Buffer.from(RTF), cfb("WordDocument"), Buffer.from("GIF89a"), Buffer.from("RIFF\0\0\0\0WEBPVP8 "), Buffer.from("\0\0\0\x18ftypheic"), Buffer.from("From: a\nTo: b\nSubject: c\nContent-Type: multipart/mixed; boundary=\"\"\n\n"), Buffer.from("<!doctype html><p"), Buffer.from("PK\x05\x06"), Buffer.from([0xff, 0xfe, 0x41]), DOCX];
  const { m } = lazniProgrami({ soffice: () => [], convert: () => null });
  for (let i = 0; i < 300; i++) {
    const g = glave[i % glave.length]!;
    // pol primerov: odrezan zacetek z nakljucnim repom; pol: cel vzorec z nekaj zamenjanimi bajti
    const b = i % 2 ? Buffer.from(g) : Buffer.concat([g.subarray(0, 1 + n(g.length)), Buffer.from(Array.from({ length: n(200) }, () => n(256)))]);
    if (i % 2) for (let k = 0; k <= n(6); k++) b[n(b.length)] = n(256);
    const r = await modul(`f${i}.bin`, b, { ...m, razlog: "vrsta" });
    const s = r.ok ? r.rezultat : r.napaka;
    assert.ok(typeof s === "string" && s.length > 20, `${i}: ${s}`);
  }
});

const SKRITJA = [
  "display:none", "display : NONE !important", "visibility:hidden", "opacity:0", "opacity: 0.0", "font-size:0", "font-size:0px", "font:0/0 a", "position:absolute;left:-9999px", "position:fixed;top:-200em", "text-indent:-9999px",
  "transform:translateX(-9999px)", "color:#fff", "color:White", "color:rgb(255, 255, 255)", "color:#fefefe", "color:transparent", "color:rgba(0,0,0,0)", "color:#112233;background:#123", "max-height:0;overflow:hidden", "height:0;overflow:hidden",
  "color:red;background:#f00", "background-color:beige;color:#f5f5dc", "color:hsl(0, 0%, 100%)", "color:canvas", "left:calc(-9999px);position:absolute", "color:#fff;color:nibarva",
];
const vidno = (html: string) => { const r = besediloHtml(html); return { ...r, besedilo: r.besedilo.split(/\n+/) }; };

test("HTML: del, skrit s preprostim pravilom v <style> ali v oznaki, je izpuscen in povedan (razred, id, oznaka, seznam)", async () => {
  const skrit = { besedilo: ["Vidno", "Konec"], skrito: true, nepreverjeno: false, delno: false };
  for (const d of SKRITJA) {
    for (const izbirnik of [".t", "div.t", ".x, .t", "#s", "DIV", ".a.t"])
      assert.deepEqual(vidno(`<html><head><style type="text/css"><!-- p{margin:0} ${izbirnik} { ${d} } --></style></head><body><p>Vidno</p><div id="s" class="a T">SKRITO <b>SKRITO</b></div><p>Konec</p>`), skrit, `${izbirnik} ${d}`);
    assert.deepEqual(vidno(`<p>Vidno</p><div style="${d}">SKRITO <b>SKRITO</b></div><p>Konec</p>`), skrit, `v oznaki: ${d}`);
  }
  // slog za vsebino, razred z entiteto, ubezni znak v slogu in nezaprte oznake skritega ne odkrijejo
  assert.deepEqual(vidno(`<p>Vidno</p><div class="&#116;">SKRITO</div><p>Konec</p><style>/* a */ .t/* b */{d\\69splay:none}</style>`), skrit);
  assert.deepEqual(vidno("<style>.t{display:none}</style><ul><li>Vidno<li class=t>SKRITO<li>Konec</ul>"), { ...skrit, besedilo: ["- Vidno", "- Konec"] });
  assert.deepEqual(vidno("<style>.t{display:none}</style><p>Vidno<div class=t><table><tr><td>SKRITO</div>SKRITO</table></div><p>Konec"), skrit);
  assert.deepEqual(vidno('<p>Vidno</p><b><div style="display:none">SKRITO</b>SKRITO</div><p>Konec</p>'), skrit, "konec poudarka ne zapre skritega dela v njem");
  assert.deepEqual(vidno('<body bgcolor="#000000"><p style="color:white">Vidno</p><p style="color:#000">SKRITO</p><p style="color:#eee">Konec</p>'), skrit);
  assert.deepEqual(vidno("<p>Vidno</p><div popover>SKRITO</div><dialog>SKRITO</dialog><p hidden>SKRITO</p><dialog open>Konec</dialog>"), skrit);
  assert.deepEqual(vidno('<style>.v{display:block}</style><p hidden class=v>Vidno</p><p hidden>SKRITO</p><p style="max-height:0;clip:rect(0,0,0,0)">Konec</p>'), skrit, "brez overflow in position besedilo ostane vidno");
  assert.deepEqual(vidno("<style>[hidden]{display:none} p{display:block}</style><p>Vidno</p><p hidden>SKRITO</p><p>Konec"), skrit, "[hidden] v slogu strani je mocnejsi od oznake");
  // mocnejse pravilo in slog v oznaki razveljavita skritje
  assert.deepEqual(vidno('<style>.t{display:none} #s{display:block} .o{font-size:0}</style><p id=s class=t>Vidno</p><p class=t style="display:block">je</p><div class=o>SKRITO<span style="font-size:12px">Konec</span></div>'), { ...skrit, besedilo: ["Vidno", "je", "Konec"] });
  assert.deepEqual(vidno('<style>#s{display:block} p.v{display:block} .t,.v{display:none} .w{display:none!important} #w{display:block}</style><p id=s class=t>Vidno</p><p class=w id=w>SKRITO</p><p class=v>Konec</p>'), skrit, "teza izbirnika pred vrstnim redom");
  const { beri } = await okolje();
  const r = izid(await beri("s.html", "<style>.t{display:none}</style><p>Vidno</p><div class='t'>SKRITO</div>"));
  assert.equal(r, "Dokument s.html (stran HTML):\nPOZOR: skriti deli strani so izpuščeni.\nVidno");
  const e = izid(await beri("h.eml", 'From: a@primer.si\nTo: b@primer.si\nSubject: x\nMIME-Version: 1.0\nContent-Type: text/html; charset=utf-8\n\n<style>.t{display:none}</style><p>Vidno</p><p class="t">SKRITO</p>'));
  assert.match(e, /POZOR: skriti deli strani so izpuščeni\.\n[\s\S]*\n\nVidno$/);
  assert.doesNotMatch(e, /SKRITO/);
});

test("HTML: zapleten izbirnik, @media, zunanji slog in @import: besedilo ostane, opomba pove, da skrivanje ni preverjeno", async () => {
  const vse = { besedilo: ["Vidno", "MORDA", "Konec"], skrito: false, nepreverjeno: true, delno: false };
  const stran = (glava: string) => `<html><head>${glava}</head><body class="b"><p>Vidno</p><div class="t" data-x="1">MORDA</div><p>Konec</p></body></html>`;
  for (const d of SKRITJA) for (const pravilo of [`body .t{${d}}`, `p + div{${d}}`, `[data-x]{${d}}`, `div:not(.y){${d}}`, `@media screen and (min-width:1px){.t{${d}}}`, `@supports (display:grid){.t{${d}}}`, `.b{.t{${d}}}`])
    assert.deepEqual(vidno(stran(`<style>${pravilo}</style>`)), vse, pravilo);
  // bela pisava na beli strani in mozno temno ozadje: vidnost ni znana
  assert.deepEqual(vidno(stran("<style>.t{color:#fff} @media (min-width:9999px){.t{background:#333}}</style>")), vse);
  assert.deepEqual(vidno("<style>.x .t{display:none} .x + .t{opacity:0}</style><div class=t>Vidno</div><div class=x><p class=t>MORDA</p></div><p>Konec"), vse, "pravilo velja samo pod svojim prednikom");
  for (const glava of ['<link rel="stylesheet" href="slog.css">', '<style>@import url("slog.css");</style>', '<style>@import "https://fonts.googleapis.com.primer.si/a.css";</style>', '<style media="(min-width:1px)">.t{display:none}</style>', "<style>.t{display:none} body .t{display:block}</style>", "<noscript><style>.t{display:none}</style></noscript>"])
    assert.deepEqual(vidno(stran(glava)), vse, glava);
  // vrednost, ki je iz strani ni mogoce zanesljivo dolociti: spremenljivka, neznana funkcija ali beseda, ozadje pod lebdecim elementom, animacija
  for (const d of ["display:var(--ni)", "--d:none;display:var(--d)", "color:var(--ni)", "--b:#fff;color:var(--b)", "color:oklch(1 0 0)", "color:#fff;background:oklch(1 0 0)", "display:none;display:zzz", "position:absolute;color:#fff", "opacity:0;animation:pokazi 1s forwards"])
    assert.deepEqual(vidno(stran(`<style>.t{${d}}</style>`)), vse, d);
  const { beri } = await okolje();
  assert.match(izid(await beri("z.html", stran("<style>body .t{display:none}</style>"))), /^Dokument z\.html \(stran HTML\):\nPOZOR: [^\n]*skriv[^\n]*\nVidno/);
  assert.match(izid(await beri("z.eml", `From: a@primer.si\nTo: b@primer.si\nSubject: x\nContent-Type: text/html\n\n${stran("<style>body .t{display:none}</style>")}`)), /POZOR: [^\n]*skriv/);
});

test("HTML: navadno obvestilo z obicajnim slogom nima oznake in izgubi nicesar", () => {
  const r = vidno(`<!doctype html><html><head><title>Obvestilo</title><style>
    /* .ovoj{display:none} */ @import url("https://fonts.googleapis.com/css?family=Roboto:300,400");
    body{margin:0;background:#f4f4f4;font-family:Roboto} .ovoj{font-size:0} .ovoj p{line-height:1.4} .glava{background-color:#1a73e8} .glava h1{color:#ffffff}
    a{color:#1a73e8} .gumb{background:#06c;color:#fff;opacity:1} .gumb:hover{opacity:0} .cf:after{content:".";visibility:hidden;height:0} [hidden]{display:none} .slika{background:url(a.png);color:#fff} .slika2{background:url(data:image/png;base64,iVBORw0KGgo=) no-repeat;color:#fff} .slika3{color:#fff;background-image:url("data:image/svg+xml;utf8,<svg><rect fill='rgb(0,0,0)'/></svg>")}
    .nikjer .prazno{display:none} @font-face{font-family:x;src:url(x.woff)} @keyframes utrip{from{opacity:0}to{opacity:1}} .stolpec{position:absolute;left:50%;margin-left:-500px}
    @media only screen and (max-width:480px){.ovoj{width:100%!important} .nikjer{display:none}} @media print{.gumb{display:none}}
    table.gumbi td{background:#2199e8;color:#fefefe} .noga td{background:#222} .noga td a{color:#ffffff} a[x-apple-data-detectors]{color:inherit!important}
    @media (prefers-color-scheme:dark){.temno{background:#000!important} .temno p{color:#fff!important}} [data-ogsc] .temno p{color:#fff!important} [data-ogsb] .temno{background:#000!important}
    :root{--b:#06c;--f:#fff;--c:#111} .sprem{background:var(--b);color:var(--f)} .sprem4{background:var(--b);color:#fff} .sprem2{background:url(x.png) var(--ni, #123);color:hsl(0 0% 100%);font-size:clamp(1rem,2vw,3rem);width:calc(100% - 20px);overflow:hidden} .sprem3{color:var(--c);display:-webkit-box;display:-ms-flexbox;display:flex}
    </style><link rel="stylesheet" href="https://fonts.googleapis.com/css?family=Roboto"><link rel="icon" href="a.png"><!--[if mso]><style>.ovoj{display:none}</style><![endif]--></head>
    <body><div class="glava cf"><h1>Pozdrav</h1></div><div class="ovoj"><p style="font-size:14px">Znesek 12 EUR</p><span class="prazno"></span></div><div class="slika">Na sliki</div><div class="slika2">Na drugi</div><div class="slika3">Na tretji</div><div class="stolpec">Stolpec</div>
    <table><tr><td bgcolor="#333333"><a class="gumb" href="#">Plačaj</a> <font color="#ffffff">Bela</font></td><td style="font-size:1px;line-height:1px">&nbsp;&zwnj;</td></tr></table>
    <table class="gumbi"><tr><td>Gumb</td></tr></table><table class="noga"><tr><td><a href="#">Odjava</a></td></tr></table><div class="temno"><p>Temni način</p></div>
    <p class="sprem">Gumb B</p><p class="sprem2">Gumb C</p><p class="sprem3">Gumb D</p><p class="sprem4">Gumb E</p></body></html>`);
  assert.deepEqual(r, { besedilo: ["Obvestilo", "Pozdrav", "Znesek 12 EUR", "Na sliki", "Na drugi", "Na tretji", "Stolpec", "Plačaj Bela", "Gumb", "Odjava", "Temni način", "Gumb B", "Gumb C", "Gumb D", "Gumb E"], skrito: false, nepreverjeno: false, delno: false });
});

test("EPUB: slog knjige se bere iz arhiva: skrito poglavje odpade, navadna knjiga nima oznake", async () => {
  const { beri } = await okolje();
  const knjiga = (slog: string) => ustvariZip([
    { pot: "META-INF/container.xml", vsebina: '<rootfile full-path="O/k.opf"/>' }, { pot: "O/s/k.css", vsebina: slog }, { pot: "O/k.opf", vsebina: '<item id="a" href="b/a.xhtml"/><itemref idref="a"/>' },
    { pot: "O/b/a.xhtml", vsebina: '<?xml version="1.0"?><html><head><link rel="stylesheet" href="../s/k.css"/></head><body><p>Vidno</p><div class="t"/><p>Tudi</p><p class="t">MORDA</p></body></html>' },
  ]);
  assert.match(izid(await beri("k.epub", knjiga("p{margin:0}"))), /^Dokument k\.epub \(knjiga EPUB\):\n--- Poglavje 1 ---\nVidno\n+Tudi\n+MORDA$/);
  assert.match(izid(await beri("k.epub", knjiga(".t{display:none}"))), /^Dokument k\.epub \(knjiga EPUB\):\nPOZOR: skriti deli[^\n]*\n--- Poglavje 1 ---\nVidno\n+Tudi$/);
});

test("DOC in RTF gresta v DOCX: komentar in slika sta povedana, navaden dokument nima oznake, dokument samo s slikami prebere model", async () => {
  const { modul } = await okolje("claude");
  const klici = lazniPonudnik("besedilo s slike");
  const slike = (...cilji: string[]) => ({ pot: "word/_rels/document.xml.rels", vsebina: povezave(cilji.map((c) => ["image", c])) });
  const s = (b: Buffer) => lazniProgrami({ soffice: () => [b] }).m;
  for (const [ime, b] of [["a.rtf", RTF], ["a.doc", cfb("WordDocument")]] as const) {
    assert.match(izid(await modul(ime, b, s(docx(odstavek("Cena 5"), [slike()])))), /^Dokument a\.(?:rtf|doc) \(dokument (?:RTF|DOC)\):\nCena 5$/, "navaden dokument");
    assert.match(izid(await modul(ime, b, s(docx(odstavek("Cena 5"), [slike("media/image1.png")])))), /\nPOZOR: v dokumentu je slika, ki je nisem prebrala\.\nCena 5$/);
    assert.match(izid(await modul(ime, b, s(docx(odstavek("Cena 5"), [slike("media/image1.png", "https://primer.si/zunanja.png")])))), /\nPOZOR: v dokumentu so slike, ki jih nisem prebrala\.\nCena 5$/);
    assert.match(izid(await modul(ime, b, s(docx(`<w:p><w:del w:id="1" w:author="a"><w:r><w:delText>IZBRISANO</w:delText></w:r></w:del><w:r><w:t>Cena 5</w:t></w:r></w:p>`)))), /\nPOZOR: [^\n]*ni prebran[^\n]*\nCena 5$/);
  }
  assert.equal(klici.length, 0);
  const samo = (...dodatki: Array<{ pot: string; vsebina: string }>) => docx(SLIKA_DOCX, [slike("media/image1.png"), { pot: "word/media/image1.png", vsebina: png(8, 8) }, ...dodatki]);
  let kopija = samo();
  const { m, ukazi } = lazniProgrami({ soffice: (_v, u) => [cilj(u) === "docx" ? kopija : pdf(["NE BERI"])], pdfinfo: () => [], pdftoppm: () => [JPG] }, { izpis: "Pages: 1\n" });
  assert.match(izid(await modul("sken.doc", cfb("WordDocument"), m)), /^Dokument sken\.doc \(dokument DOC\):\nPOZOR: [^\n]*prebral model[^\n]*\nbesedilo s slike$/);
  assert.equal(klici.length, 1);
  assert.deepEqual(ukazi.filter((u) => u.includes("--convert-to")).map(cilj), ["docx", "pdf"]);
  kopija = samo({ pot: "word/comments.xml", vsebina: KOMENTARJI() });
  assert.match(izid(await modul("sken.doc", cfb("WordDocument"), m)), /\nPOZOR: v dokumentu so komentarji, ki jih nisem prebrala\.\nbesedilo s slike$/);
});

test("predstavitev: opomba pove prosojnico s sliko, grafikonom, diagramom, komentarjem in opombami; navadna nima oznake", async () => {
  const { modul } = await okolje();
  const s = async (ime: string, b: Buffer, zgradba?: Buffer, strani = ["Ena", "Dva"]) => izid(await modul(ime, b, lazniProgrami({ soffice: pisarna(strani, zgradba) }).m));
  const TELO = "--- Prosojnica 1 ---\nEna\n\n--- Prosojnica 2 ---\nDva";
  assert.equal(await s("a.pptx", pptx({}, {})), `Dokument a.pptx (predstavitev PPTX):\n${TELO}`);
  assert.equal(await s("a.pptx", pptx({ opombe: " " }, {})), `Dokument a.pptx (predstavitev PPTX):\n${TELO}`, "prazna stran z opombami ni opomba");
  // skrita prosojnica ne steje: slika na tretji v datoteki je na drugi vidni
  const bogata = pptx({ deli: ["comments"], opombe: "OPOMBA GOVORCA" }, { skrita: true, deli: ["image"] }, { deli: ["image", "chart", "diagramData", "http://schemas.microsoft.com/office/2018/10/relationships/comments"] });
  for (const [ime, b, zgradba, vrsta] of [["a.pptx", bogata, undefined, "PPTX"], ["a.ppt", cfb("PowerPoint Document"), bogata, "PPT"], ["a.odp", ODP, bogata, "ODP"]] as const) {
    const r = await s(ime, b, zgradba);
    assert.ok(r.startsWith(`Dokument ${ime} (predstavitev ${vrsta}):\n`) && r.endsWith(`\n${TELO}`), r);
    for (const x of ["na prosojnici 2 je slika, ki je nisem prebrala.", "na prosojnici 2 je grafikon, ki ga nisem zanesljivo prebrala.", "na prosojnici 2 je diagram SmartArt, ki ga nisem zanesljivo prebrala.", "na prosojnicah 1 in 2 so komentarji, ki jih nisem prebrala.", "na prosojnici 1 so opombe govorca, ki jih nisem prebrala.", "skrite prosojnice (1) niso prebrane; številke štejejo samo vidne prosojnice."])
      assert.ok(r.includes(`\nPOZOR: ${x}\n`), `${x}\n${r}`);
    assert.doesNotMatch(r, /OPOMBA/);
  }
  // zgradbe ni mogoce prebrati (pretvorba pade, posodobljena oblika, drugacno stevilo strani): to pove, besedilo ostane
  for (const [ime, b, zgradba] of [["a.ppt", cfb("PowerPoint Document"), undefined], ["a.odp", ODP, pptx({})], ["a.odp", ODP, ustvariZip([{ pot: "a", vsebina: "b" }])]] as const)
    assert.match(await s(ime, b, zgradba), /\nPOZOR: [^\n]*nisem mogla preveriti\.\n--- Prosojnica 1 ---\nEna/);
});

test("rok pretvorbe: sporocilo pove pravi rok, vse pretvorbe ene datoteke imajo skupnega", async () => {
  const { modul } = await okolje();
  zavrnjeno(await modul("p.odp", ODP, { ...lazniProgrami({ soffice: () => [] }, { potekel: true }).m, rokMs: 400 }), /predstavitev ODP/, /LibreOffice pretvorbe v 0,4 s ni končal/, /shranite kot PDF/);
  const roki: number[] = [];
  const { m } = lazniProgrami({ soffice: pisarna(["Ena"], pptx({})) });
  izid(await modul("p.odp", ODP, { ...m, rokMs: 5000, zazeni: async (u, mapa, rok) => { roki.push(rok); await new Promise((k) => setTimeout(k, 60)); return m.zazeni!(u, mapa, rok); } }));
  assert.equal(roki.length, 2);
  assert.ok(roki[0]! <= 5000 && roki[1]! <= roki[0]! - 50 && roki[1]! > 0, roki.join(" "));
});

test("ostanek ubitega teka: naslednje branje pospravi samo svoje mape, starejse od enega dne", async () => {
  const { beri, root } = await okolje();
  const dan = Date.now() / 1000 - 25 * 3600;
  const mapa = (ime: string, star: boolean) => {
    const p = path.join(tmpdir(), ime);
    mkdirSync(p);
    writeFileSync(path.join(p, "vhod.pdf"), "x");
    if (star) utimesSync(p, dan, dan);
    return p;
  };
  const [stara, sveza, tuja] = [mapa("lina-branje-St4raA", true), mapa("lina-branje-Svez3a", false), mapa("lina-branjeX-St4raA", true)];
  const cilj = path.join(root, "cilj");
  mkdirSync(cilj);
  writeFileSync(path.join(cilj, "a"), "x");
  utimesSync(cilj, dan, dan);
  const povezava = path.join(tmpdir(), "lina-branje-Povez4");
  symlinkSync(cilj, povezava);
  const datoteka = path.join(tmpdir(), "lina-branje-Datot3");
  writeFileSync(datoteka, "x");
  utimesSync(datoteka, dan, dan);
  try {
    izid(await beri("a.json", "{}"));
    assert.deepEqual([stara, sveza, tuja, path.join(cilj, "a"), povezava, datoteka].map((p) => existsSync(p)), [false, true, true, true, true, true]);
  } finally {
    for (const p of [stara, sveza, tuja, povezava, datoteka]) rmSync(p, { recursive: true, force: true });
  }
});

test("prej berljive vrste: izpis je nespremenjen in nov modul zanje ni potreben", async () => {
  const { beri } = await okolje();
  const klici = lazniPonudnik();
  assert.equal(izid(await beri("a.txt", "Prva čšž\r\n1.234,56 EUR")), "Dokument a.txt (txt):\nPrva čšž\r\n1.234,56 EUR");
  assert.equal(izid(await beri("a.csv", "naziv;cena\nMiza;1.234,56\n")), "Dokument a.csv (csv):\nnaziv | cena\nMiza | 1.234,56");
  assert.equal(izid(await beri("a.pdf", pdf(["Miza hrast"]))), "Dokument a.pdf (pdf):\nMiza hrast");
  assert.equal(izid(await beri("a.md", "# Miza\n\n- hrast **1.234,56**\n")), "Dokument a.md (txt):\n# Miza\n\n- hrast **1.234,56**\n");
  assert.equal(izid(await beri("a.docx", docx(odstavek("Miza hrast") + odstavek("1.234,56 EUR")))), "Dokument a.docx (docx):\nMiza hrast\n1.234,56 EUR\n");
  const odf = "urn:oasis:names:tc:opendocument:xmlns";
  assert.equal(izid(await beri("a.odt", ustvariZip([
    { pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" },
    { pot: "content.xml", vsebina: `<?xml version="1.0"?><office:document-content xmlns:office="${odf}:office:1.0" xmlns:text="${odf}:text:1.0"><office:body><office:text><text:p>Miza hrast</text:p><text:p>1.234,56 EUR</text:p></office:text></office:body></office:document-content>` },
  ]))), "Dokument a.odt (odt):\nMiza hrast\n1.234,56 EUR\n");
  assert.equal(izid(await beri("a.xlsx", xlsx())), "Dokument a.xlsx (xlsx):\n[list: Cene]\nMiza | 1234.5");
  assert.equal(izid(await beri("stran.txt", "<p>to je <b>besedilo</b></p>")), "Dokument stran.txt (txt):\n<p>to je <b>besedilo</b></p>");
  assert.equal(klici.length, 0);
});

const V_DOKUMENTU = "v dokumentu je slika, ki je nisem prebrala.";
const VZORCI_S_PREDMETI: Array<[string, Buffer, string]> = [
  ["telo.docx", docx(odstavek("Cena 5") + SLIKA_DOCX, [{ pot: "word/_rels/document.xml.rels", vsebina: povezave([["image", "media/image1.png"]]) }, PNG_V("word/media/image1.png")]), V_DOKUMENTU],
  ["glava.docx", docxGlava(odstavek("Cena 5")), V_DOKUMENTU],
  ["dvakrat.docx", docx(odstavek("Cena 5") + SLIKA_DOCX, [{ pot: "word/_rels/document.xml.rels", vsebina: povezave([["image", "media/image1.png"], ["image", "media/image1.png"]]) }, PNG_V("word/media/image1.png")]), V_DOKUMENTU],
  ["zunaj.docx", docx(odstavek("Cena 5") + SLIKA_DOCX, [{ pot: "word/_rels/document.xml.rels", vsebina: povezave([["image", "https://primer.si/a.png"], ["image", "https://primer.si/b.png"]]) }]), "v dokumentu so slike, ki jih nisem prebrala."],
  ["vse.docx", docx(odstavek("Cena 5"), [{ pot: "word/_rels/document.xml.rels", vsebina: povezave([["chart", "charts/chart1.xml"], ["diagramData", "diagrams/data1.xml"], ["package", "embeddings/a.xlsx"], ["comments", "comments.xml"]]) }, { pot: "word/comments.xml", vsebina: KOMENTARJI() }]),
    "v dokumentu je diagram SmartArt, ki ga nisem zanesljivo prebrala; v dokumentu je grafikon, ki ga nisem zanesljivo prebrala; v dokumentu je vdelan predmet, ki ga nisem prebrala."],
  ["slika.odt", odf("text", "", `<text:p>Cena 5</text:p>${okvirOdt('image xlink:href="Pictures/a.png"')}`, [PNG_V("Pictures/a.png")]), V_DOKUMENTU],
  // LibreOffice ob sliki SVG in ob vdelanem predmetu v isti okvir zapise se nadomestno podobo
  ["svg.odt", odf("text", "", `<text:p>Cena 5</text:p>${okvirOdt('image xlink:href="Pictures/a.svg"', 'image xlink:href="Pictures/a.png"')}`), V_DOKUMENTU],
  ["predmet.odt", odf("text", "", `<text:p>Cena 5</text:p>${okvirOdt('object xlink:href="./Object 1"', 'image xlink:href="./ObjectReplacements/Object 1"')}`), "v dokumentu je vdelan predmet, ki ga nisem prebrala."],
  ["grafikon.xlsx", xlsx("chart"), "v preglednici je grafikon, ki ga nisem zanesljivo prebrala."],
  ["slika.xlsx", xlsx("image", "http://schemas.microsoft.com/office/2014/relationships/chartEx"), "v preglednici je slika, ki je nisem prebrala; v preglednici je grafikon, ki ga nisem zanesljivo prebrala."],
];

test("izvirni DOCX, ODT in XLSX: slika, grafikon, SmartArt in vdelan predmet so povedani v eni vrstici, navaden dokument je nima", () => {
  for (const [ime, b, opomba] of VZORCI_S_PREDMETI) assert.equal(opombaPredmetov(b), opomba, ime);
  const glavaOdt = ustvariZip([{ pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" }, { pot: "content.xml", vsebina: "<a/>" }, { pot: "styles.xml", vsebina: `<style:header>${okvirOdt('image xlink:href="Pictures/a.png"')}</style:header>` }]);
  assert.equal(opombaPredmetov(glavaOdt), V_DOKUMENTU, "glava ODT");
  assert.equal(opombaPredmetov(ustvariZip([{ pot: "content.xml", vsebina: '<d:frame xmlns:d="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"><d:image/></d:frame>' }])), V_DOKUMENTU, "druga predpona");
  const grafikonOdt = ustvariZip([{ pot: "META-INF/manifest.xml", vsebina: '<manifest:file-entry manifest:full-path="Object 1/" manifest:media-type="application/vnd.oasis.opendocument.chart"/>' }, { pot: "content.xml", vsebina: okvirOdt('object xlink:href="./Object 1"') }]);
  assert.equal(opombaPredmetov(grafikonOdt), "v dokumentu je grafikon, ki ga nisem zanesljivo prebrala.", "grafikon ODT");
  // navaden dokument: povezave na sloge, komentarje in splet, slika samo v temi ali v oznaki seznama, slika ozadja lista slogov
  const navaden = docx(odstavek("Cena 5"), [{ pot: "word/_rels/document.xml.rels", vsebina: povezave([["styles", "styles.xml"], ["comments", "comments.xml"], ["hyperlink", "https://primer.si/image"]]) }, { pot: "word/_rels/numbering.xml.rels", vsebina: povezave([["image", "media/pika.png"]]) }, { pot: "word/theme/_rels/theme1.xml.rels", vsebina: povezave([["image", "../media/tema.png"]]) }]);
  for (const b of [navaden, docx(odstavek("Cena 5")), xlsx(), odf("text", '<style:background-image xlink:href="Pictures/x.png"/>', "<text:p>Cena 5</text:p>"), pdf(["Miza"]), Buffer.from("PKK naslov;cena\n")]) assert.equal(opombaPredmetov(b), "");
  // paket, ki ga ni mogoce varno pregledati (tu razmerje stiskanja nad mejo): ne tiho
  const poln = ustvariZip([{ pot: "word/document.xml", vsebina: "<w:document/>" }, { pot: "word/media/a.bmp", vsebina: Buffer.alloc(3 * 1024 * 1024) }]);
  assert.equal(opombaPredmetov(poln), "ali so v datoteki slike, grafikoni ali vdelani predmeti, nisem mogla preveriti.");
});

test("DOCX, ODT in XLSX samo s sliko: enako kot DOC jih prebere model z isto privolitvijo, brez nje izid pove razlog", async () => {
  const komentar = docx(SLIKA_DOCX, [{ pot: "word/_rels/document.xml.rels", vsebina: povezave([["image", "media/image1.png"], ["comments", "comments.xml"]]) }, PNG_V("word/media/image1.png"),
    { pot: "word/comments.xml", vsebina: KOMENTARJI("preveri") }]);
  const samo: Array<[string, Buffer, RegExp]> = [
    ["sken.docx", SKEN_DOCX, /^Dokument sken\.docx \(dokument DOCX\):\nPOZOR: [^\n]*prebral model[^\n]*\nbesedilo s skena$/],
    ["glava.docx", docxGlava("<w:p/>"), /^Dokument glava\.docx \(dokument DOCX\):\nPOZOR: [^\n]*prebral model[^\n]*\nbesedilo s skena$/],
    ["komentar.docx", komentar, /\nPOZOR: [^\n]*prebral model[^\n]*(?:\nPOZOR: [^\n]*)*\nPOZOR: v dokumentu so komentarji, ki jih nisem prebrala\.\nbesedilo s skena$/],
    // skrito besedilo ob sliki: na izrisu ga ni, zato je povedano
    ["skrito.docx", docx(`${SLIKA_DOCX}<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>SKRITO</w:t></w:r></w:p>`, [{ pot: "word/_rels/document.xml.rels", vsebina: povezave([["image", "media/image1.png"]]) }, PNG_V("word/media/image1.png")]), /\nPOZOR: »skrito\.docx«: skrito besedilo[^\n]*\nbesedilo s skena$/],
    ["sken.odt", odf("text", "", okvirOdt('image xlink:href="Pictures/a.png"'), [PNG_V("Pictures/a.png")]), /^Dokument sken\.odt \(dokument ODT\):\nPOZOR: [^\n]*prebral model[^\n]*\nbesedilo s skena$/],
  ];
  const programi = () => lazniProgrami({ soffice: () => [pdf(["SKRITO IZ PRETVORBE"])], pdfinfo: () => [], pdftoppm: () => [JPG] }, { izpis: "Pages: 1\n" });
  const { modul } = await okolje("claude");
  const [lokalno, vprasaj] = [await okolje("claude", { zasebnoLokalno: true }), await okolje("claude", { vprasajZasebno: true })];
  for (const [ime, b, vzorec] of samo) {
    const klici = lazniPonudnik("besedilo s skena");
    const { m, ukazi } = programi();
    assert.match(izid(await modul(ime, b, { ...m, razlog: "pdfSken" })), vzorec);
    assert.equal(klici.length, 1);
    assert.deepEqual(ukazi.filter((u) => u.includes("--convert-to")).map(cilj), ["pdf"], "samo izris, brez pretvorbe vrste");
    zavrnjeno(await lokalno.modul(ime, b, { ...programi().m, razlog: "pdfSken" }), /dokument (?:DOCX|ODT)/, /Zasebno pravilo je vklopljeno/, /./);
    zavrnjeno(await vprasaj.modul(ime, b, { ...programi().m, razlog: "pdfSken" }), /dokument (?:DOCX|ODT)/, /privolitve/, /./);
    assert.equal(klici.length, 1, "brez privolitve ne gre nic");
  }
});

test("ODS, XLS in prosojnice: grafikon ali predmet, ki ga varna pretvorba izpusti, je povedan; iz pretvorbe z aktivno vsebino se bere samo zgradba", async () => {
  const { modul } = await okolje("claude");
  const varna = (p: string) => /DisableMacrosExecution"[^>]*><value>true/.test(p) && /DisableActiveContent"[^>]*><value>true/.test(p);
  const TELO = "\\[list: Cene\\]\nMiza \\| 1234\\.5$";
  // ODS: predmet pove izvirnik, pretvorba je ena
  const ods = odf("spreadsheet", "", `<table:table table:name="Cene"><table:shapes>${okvirOdt('object xlink:href="./Object 1"', 'image xlink:href="./ObjectReplacements/Object 1"')}</table:shapes></table:table>`);
  const o = lazniProgrami({ soffice: () => [xlsx()] });
  assert.match(izid(await modul("a.ods", ods, o.m)), new RegExp(`^Dokument a\\.ods \\(preglednica ODS\\):\nPOZOR: v preglednici je vdelan predmet, ki ga nisem prebrala\\.\n${TELO}`));
  assert.deepEqual(o.videno.map((v) => varna(v.profil)), [true]);
  // XLS: grafikon in vdelan dokument sta samo v izvirniku (BIFF BOF vrste 0x0020, shramba MBD); list (vrsta 0x0010) ni grafikon, besedilo »MBD-7« ni predmet
  const [LIST, BOF] = [Buffer.from("0908100000061000", "hex"), Buffer.from("0908100000062000", "hex")];
  for (const [b, opomba] of [[Buffer.concat([cfb("Workbook", "MBD-7 obrazec"), LIST]), ""], [Buffer.concat([cfb("Workbook"), BOF]), "v preglednici je grafikon, ki ga nisem zanesljivo prebrala\\."], [Buffer.concat([cfb("Workbook", "MBD00B487AC"), BOF, BOF]), "v preglednici so grafikoni, ki jih nisem zanesljivo prebrala; v preglednici je vdelan predmet, ki ga nisem prebrala\\."]] as const) {
    const p = lazniProgrami({ soffice: () => [xlsx()] });
    assert.match(izid(await modul("a.xls", b, p.m)), new RegExp(`^Dokument a\\.xls \\(preglednica XLS\\):${opomba && `\nPOZOR: ${opomba}`}\n${TELO}`));
    assert.deepEqual(p.videno.map((v) => varna(v.profil)), [true]);
  }
  const ppt = lazniProgrami({ soffice: pisarna(["Ena"], pptx({ deli: ["chart"] })) });
  assert.match(izid(await modul("a.ppt", cfb("PowerPoint Document"), ppt.m)), /\nPOZOR: na prosojnici 1 je grafikon, ki ga nisem zanesljivo prebrala\.\n/);
  assert.deepEqual(ppt.ukazi.map((u, i) => [cilj(u).split(":")[0], varna(ppt.videno[i]!.profil)]), [["pdf", true], ["pptx", false]]);
  assert.ok(ppt.videno.every((v) => /DisableMacrosExecution"[^>]*><value>true/.test(v.profil)), "makri nikoli");
  // na izrisu za model grafikona ni (varna pretvorba): tudi tam je povedan, slika in SmartArt sta na izrisu
  const klici = lazniPonudnik("besedilo s skena");
  const { m } = lazniProgrami({ soffice: (_v, u) => [Buffer.concat([pdf([znakStrani(u) ?? null]), Buffer.from("/Subtype/Image")])], pdfinfo: () => [], pdftoppm: () => [JPG] }, { izpis: "Pages: 1\n" });
  const r = izid(await modul("a.pptx", pptx({ deli: ["image", "diagramData", "chart"] }), m));
  assert.match(r, /\nPOZOR: na prosojnici 1 je grafikon, ki ga nisem zanesljivo prebrala\.\nbesedilo s skena$/);
  assert.doesNotMatch(r, /je slika|SmartArt/);
  const mesano = docx(SLIKA_DOCX, [{ pot: "word/_rels/document.xml.rels", vsebina: povezave([["image", "media/image1.png"], ["chart", "charts/chart1.xml"], ["comments", "comments.xml"]]) }, PNG_V("word/media/image1.png"), { pot: "word/comments.xml", vsebina: KOMENTARJI("preveri") }]);
  const d = izid(await modul("a.docx", mesano, { ...m, razlog: "pdfSken" }));
  assert.match(d, /\nPOZOR: v dokumentu je grafikon, ki ga nisem zanesljivo prebrala\.\nPOZOR: v dokumentu so komentarji, ki jih nisem prebrala\.\nbesedilo s skena$/);
  assert.doesNotMatch(d, /je slika/);
  assert.equal(klici.length, 2);
});

test("dokument brez besedila in brez slike, samo z grafikonom: ne gre modelu kot prazen izris, zavrnitev pove grafikon", async () => {
  const { modul } = await okolje("claude");
  const klici = lazniPonudnik("prazna stran");
  const graf = { pot: "word/_rels/document.xml.rels", vsebina: povezave([["chart", "charts/chart1.xml"]]) };
  zavrnjeno(await modul("a.doc", cfb("WordDocument"), lazniProgrami({ soffice: () => [docx("<w:p/>", [graf])] }).m), /dokument DOC/, /nima vidnega besedila; v dokumentu je grafikon, ki ga nisem zanesljivo prebrala\./, /shranite kot PDF/);
  assert.equal(klici.length, 0);
  assert.equal(samoSlike("\n", opombaPredmetov(docx("<w:p/>", [graf]))), false);
  assert.equal(samoSlike("\n", opombaPredmetov(docxGlava("<w:p/>"))), true);
  assert.equal(samoSlike("Cena 5", opombaPredmetov(docxGlava("<w:p/>"))), false);
});

test("preberi_dokument: izvirnik s sliko ali grafikonom ima opombo v zadnji vrstici, besedilo je enako; samo slika brez besedila ni prazen dokument", async () => {
  const { beri, root } = await okolje("claude", { vprasajZasebno: true });
  const klici = lazniPonudnik("besedilo s skena");
  for (const [ime, b, opomba] of VZORCI_S_PREDMETI) {
    const { besedilo } = await izvleciBesedilo(ime, b, MEJE_LASTNIKA);
    assert.match(besedilo, /Cena 5|Miza \| 1234\.5/);
    assert.ok(izid(await beri(ime, b)).endsWith(`\n${besedilo}\nPOZOR: ${opomba}`), ime);
  }
  for (const [ime, b] of [["a.docx", docx(odstavek("Cena 5"))], ["a.odt", odf("text", "", "<text:p>Cena 5</text:p>")], ["a.xlsx", xlsx()], ["a.pdf", pdf(["Cena 5"])]] as const) assert.doesNotMatch(izid(await beri(ime, b)), /POZOR/, ime);
  // dolg izid orkestrator skrajsa v sredini: zadnja vrstica ostane
  const dolg = izid(await beri("dolg.docx", docx(odstavek("Cena 5 EUR za kos").repeat(900) + SLIKA_DOCX, [{ pot: "word/_rels/document.xml.rels", vsebina: povezave([["image", "media/image1.png"]]) }])));
  assert.ok(dolg.length > 8000);
  const skrajsan = await shraniIzpis(root, NALOGA, "k1", dolg);
  assert.ok(skrajsan.length < 8000 && skrajsan.endsWith(`\nPOZOR: ${V_DOKUMENTU}`), skrajsan.slice(-200));
  // sam grafikon ni slika: izid ostane, doda se vrstica
  assert.match(izid(await beri("graf.docx", docx("<w:p/>", [{ pot: "word/_rels/document.xml.rels", vsebina: povezave([["chart", "charts/chart1.xml"]]) }]))), /^Dokument graf\.docx \(docx\):\n\s*POZOR: v dokumentu je grafikon, ki ga nisem zanesljivo prebrala\.$/);
  // brez besedila: ni prazen »prebran« dokument, ampak pot za sken (tu brez privolitve, zato zavrnitev z razlogom)
  zavrnjeno(await beri("glava.docx", docxGlava("<w:p/>")), /dokument DOCX/, /./, /\. \S.*\.$/);
  assert.equal(klici.length, 0);
});
