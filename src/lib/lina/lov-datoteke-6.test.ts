/**
 * Lov 24. 12. 2026, podrocje datoteke: PDF, v katerem so nekatere strani skenirane (priloga s ceno, podpisana stran). Bralnik vrne besedilo
 * ostalih strani brez vsake oznake, zato Lina delno prebran dokument predstavi kot celega. Sken samih strani zna povedati, DOCX in ODT s
 * slikami tudi; PDF, ki je samo delno sken, ne.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { izvleciBesedilo, MEJE_LASTNIKA } from "./dokument-izvlecek.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { MAPA_PREJETIH_DATOTEK } from "./prejete-datoteke.server.ts";
import { opombaIzpuscenega } from "./priponke.ts";

type Stran = { besedilo?: string; slika?: boolean };
const SKEN: Stran = { slika: true };
const PRAZNA: Stran = {};

/** PDF z navadnimi stranmi (besedilo), skeniranimi (cela stran je slika) in praznimi; brez slik tudi predmeta slike ni. */
function pdf(strani: Stran[]): Buffer {
  const slike = strani.some((s) => s.slika);
  const p: string[] = ["<</Type/Catalog/Pages 2 0 R>>", "", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>", slike ? `<</Type/XObject/Subtype/Image/Width 8/Height 8/ColorSpace/DeviceGray/BitsPerComponent 8/Length 64>>stream\n${"Z".repeat(64)}\nendstream` : "<<>>"];
  const id: number[] = [];
  for (const s of strani) {
    const v = `${s.slika ? "q 595 0 0 842 0 0 cm /Slika Do Q " : ""}${s.besedilo ? `BT /F1 12 Tf 30 700 Td (${s.besedilo}) Tj ET` : ""}`;
    p.push(`<</Length ${v.length}>>stream\n${v}\nendstream`);
    p.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>${slike ? "/XObject<</Slika 4 0 R>>" : ""}>>/Contents ${p.length} 0 R>>`);
    id.push(p.length);
  }
  p[1] = `<</Type/Pages/Kids[${id.map((i) => `${i} 0 R`).join(" ")}]/Count ${strani.length}>>`;
  let s = "%PDF-1.4\n";
  const odmiki = p.map((x, i) => { const o = s.length; s += `${i + 1} 0 obj\n${x}\nendobj\n`; return o; });
  const xref = s.length;
  s += `xref\n0 ${p.length + 1}\n0000000000 65535 f \n${odmiki.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${p.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(s, "latin1");
}

const POGODBA = pdf([{ besedilo: "Pogodba o najemu. Najemnina je v prilogi 1." }, SKEN, { besedilo: "Podpisnika potrjujeta pogodbo in prilogo 1." }, SKEN]);

test("preberi_dokument: pri pogodbi s skenirano prilogo model izve, da del dokumenta ni prebran", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lov_"));
  const mapa = path.join(root, MAPA_PREJETIH_DATOTEK);
  await mkdir(mapa, { recursive: true });
  await writeFile(path.join(mapa, "pogodba.pdf"), POGODBA);
  const o = orodjaLine(root).find((x) => x.definicija.ime === "preberi_dokument")!;
  const r = (await o.izvedi({ pot: path.join(mapa, "pogodba.pdf") }, { root } as never)) as { ok: boolean; rezultat: string };
  assert.match(r.rezultat, /Najemnina je v prilogi 1/);
  assert.match(r.rezultat, /POZOR: del vidne vsebine ni prebran/);
});

test("priponka v pogovoru: opomba, ki jo odgovoru doda koda, pove, da PDF ni prebran cel", async () => {
  const iz = await izvleciBesedilo("pogodba.pdf", POGODBA, MEJE_LASTNIKA);
  assert.match(opombaIzpuscenega([{ ime: "pogodba.pdf", izpusceno: iz.izpusceno ?? [] }], false), /»pogodba\.pdf«: del vidne vsebine .* ni prebran/);
});

test("brez laznega opozorila: slika na strani z besedilom (logotip) in prazna stran v PDF brez slik", async () => {
  for (const strani of [[{ besedilo: "Racun 12, za placilo 48,50 EUR", slika: true }], [{ besedilo: "Racun 13, za placilo 12,00 EUR" }, PRAZNA]]) {
    const iz = await izvleciBesedilo("racun.pdf", pdf(strani), MEJE_LASTNIKA);
    assert.match(iz.besedilo, /za placilo/);
    assert.equal(iz.izpusceno, undefined);
  }
});

test("PDF iz samih skenov ostane zavrnjen kot sken", async () => {
  await assert.rejects(izvleciBesedilo("sken.pdf", pdf([SKEN, SKEN]), MEJE_LASTNIKA), (e: { razlog?: string }) => e.razlog === "pdfSken");
});
