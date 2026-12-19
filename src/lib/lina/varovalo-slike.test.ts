/**
 * Lina 0.2.51 (Skydive, predlog 5): preden gre slika okna modelu, pomocnik AT-SPI preveri drevo okna. Polje gesla, zasebno okno ali okno
 * Scita = slike ni; modelu gre samo drevo brez gesel in Lina v eni vrstici pove, zakaj okna ne gleda. Neznano (brez drevesa) = slike ni.
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { zajemRacunalnika, zasebnoNaRacunalniku, type IzvajalecZaslona } from "./zaslon-naprave.server.ts";
import { odlociSliko, preveriSliko, vrsticeDrevesa } from "./varovalo-slike.server.ts";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("lazna-slika")]);
const mape: string[] = [];
after(async () => {
  for (const m of mape) await rm(m, { recursive: true, force: true });
});

const GESLO_DREVO = [
  { id: "1", vloga: "frame", globina: 0, ime: "Prijava - Primer" },
  { id: "2", vloga: "entry", globina: 1, ime: "Uporabnik", besedilo: "oseba@primer.si" },
  // pomocnik besedila gesla nikoli ne vrne; tudi ce bi ga, Lina ga ne poslje
  { id: "3", vloga: "geslo", globina: 1, ime: "Geslo", besedilo: "skrivnost123" },
  { id: "4", vloga: "push button", globina: 1, ime: "Prijava" },
];

describe("Ščit je zasebno okno", () => {
  it("razred safeer-os.scit in naslovi Safeer Ščit / Safeer Shield", () => {
    for (const o of ["safeer-os.scit\tSafeer OS", "Safeer-os\tSafeer Ščit", "x\tSafeer Shield", "x\tŠčit", "x\tsafeer-scit"]) assert.ok(zasebnoNaRacunalniku(o), o);
  });
  it("kontrola: zaščita, ščitnik in navadna okna niso zasebna", () => {
    for (const o of ["Xed\tZaščita podatkov.txt", "Xed\tščitnik.md", "Xed\tzapiski.txt", "Firefox\tPovzetek člankov"]) assert.ok(!zasebnoNaRacunalniku(o), o);
  });
  it("vzorec deluje tudi v Pythonu (pomocnik dobi isti vir)", async () => {
    const { ZASEBNO_OKNO_RACUNALNIKA } = await import("./zaslon-naprave.server.ts");
    const { spawnSync } = await import("node:child_process");
    const py = `import re,sys\nv=sys.argv[1]\nprint(int(bool(re.search(v,"safeer-os.scit\\tx",re.I))),int(bool(re.search(v,"Xed\\tZaščita",re.I))),int(bool(re.search(v,"x\\tSafeer Ščit",re.I))))`;
    const r = spawnSync("python3", ["-I", "-c", py, ZASEBNO_OKNO_RACUNALNIKA.source], { encoding: "utf8" });
    assert.equal(r.stdout.trim(), "1 0 1", r.stderr);
  });
});

describe("odlociSliko", () => {
  it("cisto drevo = slika sme; geslo, zasebno, prekinjeno ali napaka = slike ni", () => {
    assert.deepEqual(odlociSliko({ ok: true, geslo: false, zasebno: false, prekinjeno: null, vozlisca: [] }), { slika: true });
    assert.equal(odlociSliko({ ok: true, geslo: true, zasebno: false, prekinjeno: null, vozlisca: GESLO_DREVO }).slika, false);
    assert.equal(odlociSliko({ ok: true, geslo: false, zasebno: true, prekinjeno: null, vozlisca: [] }).slika, false);
    assert.equal(odlociSliko({ ok: true, geslo: false, zasebno: false, prekinjeno: "rok", vozlisca: [] }).slika, false);
    assert.equal(odlociSliko({ ok: false, koda: "brez_drevesa" }).slika, false);
    assert.equal(odlociSliko(null).slika, false);
    // geslo: true kot niz ali manjkajoce polje ni »cisto«
    assert.equal(odlociSliko({ ok: true, geslo: "ne", zasebno: false, prekinjeno: null }).slika, false);
  });
  it("vrstice drevesa: brez vsebine gesla in brez e-naslova", () => {
    const v = vrsticeDrevesa(GESLO_DREVO).join("\n");
    assert.doesNotMatch(v, /skrivnost123/);
    assert.doesNotMatch(v, /oseba@primer\.si/);
    assert.match(v, /\[geslo\] "Geslo" \(vsebina skrita\)/);
    assert.match(v, /\[push button\] "Prijava"/);
  });
});

function laznoPomocnik(odgovor: unknown) {
  const pomocnik: Array<{ ukaz: string; arg: Record<string, unknown> }> = [];
  const izvedi: IzvajalecZaslona = async (_p, args) => {
    pomocnik.push({ ukaz: args[2]!, arg: JSON.parse(args[3]!) });
    return { stdout: Buffer.from(JSON.stringify(odgovor)), stderr: Buffer.alloc(0) };
  };
  return { pomocnik, izvedi };
}

describe("preveriSliko", () => {
  it("polje gesla: slike ni, besedilo pove zakaj (sl) in nosi drevo brez gesla; pomocnik dobi vzorec zasebnih oken", async () => {
    const l = laznoPomocnik({ ok: true, geslo: true, zasebno: false, prekinjeno: null, vozlisca: GESLO_DREVO });
    const r = await preveriSliko({ izvedi: l.izvedi, python: "/usr/bin/python3", skripta: "/lazno/lina-atspi.py", env: {}, okna: [{ pid: 20, naslov: "Prijava" }], jezik: async () => "sl" });
    assert.equal(r.slika, false);
    assert.match(r.slika ? "" : r.besedilo, /^Tega okna ne gledam: /);
    assert.doesNotMatch(r.slika ? "" : r.besedilo, /skrivnost123/);
    assert.equal(l.pomocnik[0]?.ukaz, "varnost");
    assert.deepEqual(l.pomocnik[0]?.arg.okna, [{ pid: 20, naslov: "Prijava" }]);
    assert.match(String(l.pomocnik[0]?.arg.zasebno), /scit/);
  });
  it("anglescina: »I'm not looking at this window«", async () => {
    const l = laznoPomocnik({ ok: true, geslo: false, zasebno: true, prekinjeno: null, vozlisca: [] });
    const r = await preveriSliko({ izvedi: l.izvedi, python: "/usr/bin/python3", skripta: "/x", env: {}, okna: [{ pid: 1, naslov: "x" }], jezik: async () => "en" });
    assert.match(r.slika ? "" : r.besedilo, /^I'm not looking at this window: /);
  });
  it("brez pythona ali okna brez pid: slike ni (neznano)", async () => {
    const l = laznoPomocnik({ ok: true, geslo: false, zasebno: false, prekinjeno: null, vozlisca: [] });
    assert.equal((await preveriSliko({ izvedi: l.izvedi, python: null, skripta: "/x", env: {}, okna: [{ pid: 1, naslov: "x" }], jezik: async () => "sl" })).slika, false);
    assert.equal((await preveriSliko({ izvedi: l.izvedi, python: "/p", skripta: "/x", env: {}, okna: [], jezik: async () => "sl" })).slika, false);
    assert.equal(l.pomocnik.length, 0);
  });
});

/** Okno v ospredju na :0 (xdotool, xprop, import) in pomocnik AT-SPI z danim odgovorom. */
function laznoRacunalnik(razred: string, naslov: string, varnost: unknown) {
  const klici: string[][] = [];
  const opisi: Buffer[] = [];
  const izvedi: IzvajalecZaslona = async (program, args) => {
    klici.push([program, ...args]);
    const out = (s: string) => ({ stdout: Buffer.from(s), stderr: Buffer.alloc(0) });
    if (program === "/lazno/xdotool") {
      if (args[0] === "getactivewindow") return out("4242\n");
      if (args[0] === "getwindowname") return out(`${naslov}\n`);
      if (args[0] === "getwindowpid") return out("20\n");
      throw new Error(`xdotool ${args[0]}`);
    }
    if (program === "/lazno/xprop") return out(`WM_CLASS(STRING) = "${razred.toLowerCase()}", "${razred}"\n`);
    if (program === "/lazno/import") {
      await writeFile(args[args.length - 1]!, PNG);
      return out("");
    }
    if (program === "/lazno/python3") return out(JSON.stringify(varnost));
    throw new Error(`neznan program ${program}`);
  };
  const najdi = (ime: string) => (["xdotool", "import", "xprop", "python3"].includes(ime) ? `/lazno/${ime}` : null);
  return { klici, opisi, odv: { izvedi, najdi, okolje: { DISPLAY: ":0", PATH: "/lazno" }, windows: false, skriptaAtspi: "/lazno/lina-atspi.py", opisi: async (png: Buffer) => (opisi.push(png), "Okno urejevalnika."), zdaj: () => 1_700_000_000_000 } };
}

async function mapa() {
  const m = await mkdtemp(path.join(tmpdir(), "lina-varovalo-slike-"));
  mape.push(m);
  return m;
}

describe("zajem racunalnika z varovalom slike", () => {
  it("polje gesla v oknu: slika NE gre modelu, opis je drevo brez gesla in ni povzetek opazovalca", async () => {
    const m = await mapa();
    const l = laznoRacunalnik("Firefox", "Prijava - Primer d.o.o.", { ok: true, geslo: true, zasebno: false, prekinjeno: null, vozlisca: GESLO_DREVO });
    const izid = await zajemRacunalnika(m, l.odv)(path.join(m, "zaslon"), new AbortController().signal);
    assert.ok("okno" in izid, JSON.stringify(izid));
    assert.equal(l.opisi.length, 0, "slika ne sme k modelu");
    assert.equal(izid.opisan, false);
    assert.match(izid.opis, /Tega okna ne gledam/);
    assert.match(izid.opis, /\[push button\] "Prijava"/);
    assert.doesNotMatch(izid.opis, /skrivnost123/);
    const p = l.klici.find((k) => k[0] === "/lazno/python3");
    assert.deepEqual(JSON.parse(p![4]!).okna, [{ pid: 20, naslov: "Prijava - Primer d.o.o.", razred: "Firefox" }]);
  });

  it("okno Ščita (razred safeer-os.scit): posnetka sploh ni", async () => {
    const m = await mapa();
    const l = laznoRacunalnik("safeer-os.scit", "Safeer OS", { ok: true, geslo: false, zasebno: false, prekinjeno: null, vozlisca: [] });
    const izid = await zajemRacunalnika(m, l.odv)(path.join(m, "zaslon"), new AbortController().signal);
    assert.ok("napaka" in izid, JSON.stringify(izid));
    assert.match(izid.napaka, /^Tega okna ne gledam: .*Ščit/, "ena vrstica, zakaj Lina okna ne gleda");
    assert.equal(l.klici.filter((k) => k[0] === "/lazno/import").length, 0);
    assert.equal(l.opisi.length, 0);
  });

  it("drevesa ni (aplikacija brez dostopnosti): slike ni", async () => {
    const m = await mapa();
    const l = laznoRacunalnik("Gedit", "zapiski.txt", { ok: false, koda: "brez_drevesa", napaka: "okno ni v drevesu dostopnosti" });
    const izid = await zajemRacunalnika(m, l.odv)(path.join(m, "zaslon"), new AbortController().signal);
    assert.ok("okno" in izid && !izid.opisan, JSON.stringify(izid));
    assert.equal(l.opisi.length, 0);
  });

  it("kontrola: cisto drevo = slika gre modelu kot doslej", async () => {
    const m = await mapa();
    const l = laznoRacunalnik("Gedit", "zapiski.txt", { ok: true, geslo: false, zasebno: false, prekinjeno: null, vozlisca: [] });
    const izid = await zajemRacunalnika(m, l.odv)(path.join(m, "zaslon"), new AbortController().signal);
    assert.ok("okno" in izid && izid.opisan, JSON.stringify(izid));
    assert.equal(l.opisi.length, 1);
  });
});
