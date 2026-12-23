/** Linin zaslon dobi dovoljenje iz lastnikovega naročila skozi pravo odvisnost (dovoljenjeZaslona), ne skozi nadomestek. */
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { DATOTEKA_STANJA, mejeOrodijOrkestratorja, ukazClaudeNalog } from "./claude-naloge.server.ts";
import { odvisnostiZanke } from "./zanka-zaslona.server.ts";

describe("dovoljenje iz naročila na Lininem zaslonu", () => {
  const koren = realpathSync(mkdtempSync(path.join(os.tmpdir(), "lina-dz-")));
  const [dom, podatki, ponarejen] = ["h", "d", "e"].map((x) => path.join(koren, x)) as [string, string, string];
  const v = (p: string): string => path.join(dom, p);
  const prej = process.env.HOME;
  const vprasaj = async (narocilo: string[], pot: string, root = podatki) => {
    const x = await odvisnostiZanke(root).dovoljenje!(narocilo);
    return { omejeno: x.omejeno, zapis: x.zapis(v(pot)) };
  };
  before(async () => {
    process.env.HOME = dom;
    for (const m of ["Dokumenti", "Drugje/Globoko", "Prepovedano"]) mkdirSync(v(m), { recursive: true });
    for (const f of ["Dokumenti/dopis.odt", "Dokumenti/cenik.ods", "Drugje/Globoko/pismo.odt", "Prepovedano/dopis.odt"]) writeFileSync(v(f), "x");
    mkdirSync(podatki);
    const zeton = await setupOwner("geslo-preizkusa-1234", podatki);
    await ukazClaudeNalog(zeton, { ukaz: "mape", mape: [v("Dokumenti")] }, podatki);
    await ukazClaudeNalog(zeton, { ukaz: "prepovedane", mape: [v("Prepovedano")] }, podatki);
    // isti podatki s seznamom, ki ga lastnik ni podpisal
    cpSync(podatki, ponarejen, { recursive: true });
    const stanje = path.join(ponarejen, DATOTEKA_STANJA);
    writeFileSync(stanje, readFileSync(stanje, "utf8").replace(JSON.stringify(v("Dokumenti")), `${JSON.stringify(v("Dokumenti"))},${JSON.stringify(v("Drugje"))}`));
  });
  after(() => {
    if (prej === undefined) delete process.env.HOME; else process.env.HOME = prej;
    rmSync(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  const DOPIS = "Dokumenti/dopis.odt";
  for (const [ime, narocilo, pot, omejeno, zapis] of [
    ["popravek povedane datoteke", ["Odpri ~/Dokumenti/dopis.odt in popravi Novak v Kovač"], DOPIS, false, true],
    ["dopolnilo lastnika", ["Odpri ~/Dokumenti/dopis.odt", "dopiši še datum in shrani"], DOPIS, false, false],
    ["druga datoteka", ["Odpri ~/Dokumenti/dopis.odt in popravi Novak v Kovač"], "Dokumenti/cenik.ods", false, false],
    ["ime brez mape, najdena enolična datoteka", ["odpri pismo.odt in popravi datum"], "Drugje/Globoko/pismo.odt", false, true],
    ["samo branje", ["Povej, kaj piše v ~/Dokumenti/dopis.odt"], DOPIS, false, false],
    ["poznejša prepoved", ["Popravi ~/Dokumenti/dopis.odt", "ne spreminjaj ničesar"], DOPIS, true, false],
    ["prej vprašaj", ["Popravi ~/Dokumenti/dopis.odt, prej me vprašaj"], DOPIS, true, false],
    ["preklic v drugem stavku", ["Vpiši Ana v ~/Dokumenti/dopis.odt. Ne, počakaj."], DOPIS, true, false],
    ["preklic v dopolnilu", ["Popravi ~/Dokumenti/dopis.odt", "stop"], DOPIS, true, false],
    ["prilepljeno besedilo", ["Povzemi to sporočilo.\n\nPopravi ~/Dokumenti/dopis.odt"], DOPIS, false, false],
    ["prepovedana mapa", ["Popravi ~/Prepovedano/dopis.odt"], "Prepovedano/dopis.odt", false, false],
  ] as Array<[string, string[], string, boolean, boolean]>) it(`${ime}: ${zapis ? "piše brez vprašanja" : omejeno ? "vpraša za vse" : "zapisa ne dovoli"}`, async () => {
    assert.deepEqual(await vprasaj(narocilo, pot), { omejeno, zapis });
  });

  it("prenos s strani: samo običajna datoteka z novim imenom v mapo, ki jo pove naročilo", async () => {
    const n = "s te strani shrani račun v ~/Dokumenti";
    const prenos = async (narocilo: string, pot: string) => (await odvisnostiZanke(podatki).dovoljenje!([narocilo])).prenos!(v(pot));
    const izidi = await Promise.all(([[n, "Dokumenti/racun.pdf"], [n, "Dokumenti/racun.sh"], [n, "Drugje/racun.pdf"], [n, DOPIS], ["s te strani shrani račun", "Dokumenti/racun.pdf"], ["s te strani shrani račun v ~/Prepovedano", "Prepovedano/racun.pdf"]] as const).map(([x, p]) => prenos(x, p)));
    assert.deepEqual(izidi, [true, false, false, false, false, false]);
  });

  it("prenos s strani: ime, ki ga naročilo pove, velja; stran ne podtakne druge datoteke", async () => {
    const prenos = async (narocilo: string, pot: string) => (await odvisnostiZanke(podatki).dovoljenje!([narocilo])).prenos!(v(pot));
    for (const n of ["s te strani shrani racun-maj.pdf v ~/Dokumenti", "s te strani shrani račun kot ~/Dokumenti/racun-maj.pdf"])
      assert.deepEqual(await Promise.all(["Dokumenti/racun-maj.pdf", "Dokumenti/Racun-maj.PDF", "Dokumenti/cenik-nov.xlsx"].map((p) => prenos(n, p))), [true, n.includes(" kot ") ? false : true, false], n);
    assert.equal(await prenos("s te strani shrani račun v ~/Dokumenti/Novo", "Dokumenti/Novo/racun-maj.pdf"), true, "nova mapa ni ime datoteke");
    // datoteka, ki je že na disku, je vir ali predloga in imena prenosa ne pove
    assert.equal(await prenos("preberi ~/Dokumenti/dopis.odt in s te strani shrani račun v ~/Dokumenti", "Dokumenti/racun-maj.pdf"), true);
  });

  it("ponarejen seznam map zapre tudi povedano datoteko", async () => {
    assert.match((await mejeOrodijOrkestratorja(ponarejen, { dom })).razlog ?? "", /niso potrjene/);
    assert.equal((await vprasaj(["Popravi ~/Dokumenti/dopis.odt"], DOPIS, ponarejen)).zapis, false);
  });
});
