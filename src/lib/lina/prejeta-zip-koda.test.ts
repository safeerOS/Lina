/**
 * Lastnik 12. 12. 2026: »ce ji dam zip projekta, mora prebrati kodo in predlagati popravke«. Zip s telefona se shrani v prejete-datoteke
 * (podatki Line), zato ga odpri_zunanjo_kodo mora smeti brati SAMO od tam; druge poti v podatkih Line ostanejo zaprte.
 */
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { shraniPrejetoDatoteko } from "./prejete-datoteke.server.ts";
import { ustvariZip } from "./zunanja-koda.ts";

const orodje = (root: string) => orodjaLine(root).find((x) => x.definicija.ime === "odpri_zunanjo_kodo")!;

describe("zip projekta s telefona: Lina ga odpre in prebere kodo", () => {
  it("shranjen zip se odpre z odpri_zunanjo_kodo (brez vpisane dovoljene mape)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zip-"));
    const zip = ustvariZip([{ pot: "src/a.ts", vsebina: "export const a = 1;\n" }]);
    const sh = await shraniPrejetoDatoteko(root, "projekt.zip", zip);
    assert.ok(sh.ok, JSON.stringify(sh));
    if (!sh.ok) return;
    const r = await orodje(root).izvedi({ vir: "zip", pot: sh.pot }, { root } as any);
    assert.ok((r as any).ok, JSON.stringify(r));
    assert.match(String((r as any).rezultat), /uspesno odprta/);
    // naslednji korak verige: koda v seji se da prebrati in popraviti v delovni kopiji (zip -> odpri -> beri -> uredi)
    const id = /sejo (z-[a-z0-9-]+|[a-z0-9-]+)\./i.exec(String((r as any).rezultat))?.[1] ?? "";
    assert.ok(id, String((r as any).rezultat));
    const beri = orodjaLine(root).find((x) => x.definicija.ime === "preberi_datoteko")!;
    const b = (await beri.izvedi({ pot: path.join(root, "zunanja-koda", id, "delo", "src", "a.ts") }, { root } as any)) as any;
    assert.ok(b.ok, JSON.stringify(b));
    assert.match(String(b.rezultat), /export const a = 1/);
    // navodilo telefona (nalogaZaZip): po odpiranju seznam_mape nad delovno mapo, tudi v podmapah
    const seznam = orodjaLine(root).find((x) => x.definicija.ime === "seznam_mape")!;
    const s = (await seznam.izvedi({ pot: path.join(root, "zunanja-koda", id, "delo") }, { root } as any)) as any;
    assert.ok(s.ok, JSON.stringify(s));
    assert.match(String(s.rezultat), /src/);
  });

  it("druga datoteka v podatkih Line ostane zaprta", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zip-"));
    await mkdir(path.join(root, "drugo"), { recursive: true });
    const zip = ustvariZip([{ pot: "a.txt", vsebina: "x" }]);
    await writeFile(path.join(root, "drugo", "x.zip"), zip);
    const r = await orodje(root).izvedi({ vir: "zip", pot: path.join(root, "drugo", "x.zip") }, { root } as any);
    assert.equal((r as any).ok, false);
  });

  it("preberi_dokument prebere PDF z besedilom iz prejetih datotek in zavrne lazni PDF", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pdf-"));
    const o = orodjaLine(root).find((x) => x.definicija.ime === "preberi_dokument")!;
    assert.ok(o, "orodje preberi_dokument obstaja");
    const dober = await shraniPrejetoDatoteko(root, "knjiga.pdf", Buffer.from(narediPdf("Miza hrast")));
    assert.ok(dober.ok);
    if (dober.ok) {
      const r = (await o.izvedi({ pot: dober.pot }, { root } as any)) as any;
      assert.ok(r.ok, JSON.stringify(r));
      assert.match(String(r.rezultat), /Miza hrast/);
    }
    const laz = await shraniPrejetoDatoteko(root, "laz.pdf", Buffer.from("%PDF-1.4\nnic"));
    assert.ok(laz.ok);
    if (laz.ok) assert.equal(((await o.izvedi({ pot: laz.pot }, { root } as any)) as any).ok, false);
  });
});

/** Najmanjsi veljaven PDF (ena stran, Helvetica) s pravilno tabelo xref; brez besedila = prazna stran (kot sken brez OCR). */
function narediPdf(besedilo: string | null, surovo?: string): Uint8Array {
  const vsebina = surovo ?? (besedilo === null ? "" : `BT /F1 12 Tf 72 720 Td (${besedilo}) Tj ET`);
  const predmeti = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>",
    `<</Length ${vsebina.length}>>stream\n${vsebina}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  let izhod = "%PDF-1.4\n";
  const odmiki: number[] = [];
  predmeti.forEach((p, k) => {
    odmiki.push(izhod.length);
    izhod += `${k + 1} 0 obj\n${p}\nendobj\n`;
  });
  const xref = izhod.length;
  izhod += `xref\n0 ${predmeti.length + 1}\n0000000000 65535 f \n`;
  for (const o of odmiki) izhod += `${String(o).padStart(10, "0")} 00000 n \n`;
  izhod += `trailer\n<</Size ${predmeti.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(izhod);
}
