/**
 * Lov 24. 12. 2026, podrocje datoteke: dolg dokument model dobi skrajsan (zacetek in konec), sredino naj bi prebral z isci_v_izpisu. To
 * orodje vsako vrstico brez oznake odreze pri 300 znakih, odstavek pogodbe ali siroka vrstica tabele pa je ena sama vrstica: vsebina po 300.
 * znaku je nedosegljiva in Lina ne izve, da manjka.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { orodjeIzpisov, shraniIzpis } from "./izpisi-orodij.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { MAPA_PREJETIH_DATOTEK } from "./prejete-datoteke.server.ts";
import { povezave } from "./vidnost-primeri.ts";
import { ustvariZip } from "./zunanja-koda.ts";

const NALOGA = "o-00000000000000a1";
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const POLNILO = "Stranki se zavezujeta ravnati v skladu z dogovorom, se pravočasno obveščati o vseh okoliščinah, ki vplivajo na izvedbo del, in skrbno varovati prejeto dokumentacijo. ";
const ZNESEK = "znaša pogodbena kazen 4.500,00 EUR, odpovedni rok pa je 90 dni.";

const docx = (odstavki: string[]) => ustvariZip([
  { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "word/document.xml"]]) },
  { pot: "word/document.xml", vsebina: `<?xml version="1.0"?><w:document ${W}><w:body>${odstavki.map((o) => `<w:p><w:r><w:t xml:space="preserve">${o}</w:t></w:r></w:p>`).join("")}</w:body></w:document>` },
]);

/** Prava pot naloge: preberi_dokument, nato skrajsan izid za model in orodje isci_v_izpisu. */
async function preberi(ime: string, bajti: Buffer | string) {
  const root = await mkdtemp(path.join(tmpdir(), "lov_"));
  const mapa = path.join(root, MAPA_PREJETIH_DATOTEK);
  await mkdir(mapa, { recursive: true });
  await writeFile(path.join(mapa, ime), bajti);
  const beri = orodjaLine(root).find((x) => x.definicija.ime === "preberi_dokument")!;
  const iz = (await beri.izvedi({ pot: path.join(mapa, ime) }, { root } as never)) as { ok: boolean; rezultat: string };
  assert.ok(iz.ok);
  const zaModel = await shraniIzpis(root, NALOGA, "k1", iz.rezultat);
  const isci = async (a: Record<string, unknown>) => {
    const r = (await orodjeIzpisov(root).izvedi({ izpis: "k1", ...a }, { nalogaId: NALOGA, signal: new AbortController().signal })) as { ok: boolean; rezultat: string };
    assert.ok(r.ok);
    return r.rezultat;
  };
  return { cel: iz.rezultat, zaModel, isci };
}

const pogodba = () => {
  const odstavki = Array.from({ length: 30 }, (_, i) => `${i + 1}. člen: ${POLNILO.repeat(3)}`);
  odstavki[14] = `15. člen: ${POLNILO.repeat(2)}Če izvajalec zamudi rok, ${ZNESEK}`;
  return docx(odstavki);
};

test("pogodba: iskanje »pogodbena kazen« pokaze znesek in rok, ne samo zacetka odstavka", async () => {
  const p = await preberi("pogodba.docx", pogodba());
  assert.ok(p.cel.includes(ZNESEK) && !p.zaModel.includes("4.500,00"), "znesek je v prebranem dokumentu, v skrajsanem izidu za model pa ne");
  assert.match(await p.isci({ iskanje: "pogodbena kazen" }), /4\.500,00 EUR, odpovedni rok pa je 90 dni/);
});

test("pogodba: razpon od/do vrne cele odstavke", async () => {
  const p = await preberi("pogodba.docx", pogodba());
  assert.match(await p.isci({ od: 16, do: 16 }), /4\.500,00 EUR, odpovedni rok pa je 90 dni/);
});

test("siroka vrstica tabele: znesek v zadnjem stolpcu je dosegljiv", async () => {
  const vrstice = Array.from({ length: 60 }, (_, i) => [`Projekt ${i + 1}`, ...Array.from({ length: 12 }, (_, k) => `Opis dela v fazi ${k + 1} za lokacijo ${i + 1}`), `${1000 + i},50 EUR`].join(";"));
  const p = await preberi("projekti.csv", `Projekt;${Array.from({ length: 12 }, (_, k) => `Faza ${k + 1}`).join(";")};Znesek\n${vrstice.join("\n")}\n`);
  assert.ok(!p.zaModel.includes("1030,50"));
  assert.match(await p.isci({ iskanje: "Projekt 31" }), /1030,50 EUR/);
});

test("zelo dolga vrstica: okno okrog zadetka, izpuscen zacetek in konec sta oznacena", async () => {
  const p = await preberi("zapisnik.docx", docx([`${POLNILO.repeat(40)}Sklep: ${ZNESEK} ${POLNILO.repeat(40)}`]));
  const r = await p.isci({ iskanje: "pogodbena kazen" });
  assert.match(r, /^\d+: ….*4\.500,00 EUR.*…$/s);
  assert.ok(r.length < 2000, String(r.length));
});
