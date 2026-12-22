// Korak zanke »odpri branje|spreminjanje | <pot>« (0.2.64): kateri program odpre lastnikov dokument in cesar Lina ne odpre.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { jeImeDokumenta, privzetiProgram } from "./privzeti-program.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "s64-privzeti-"));
after(() => rmSync(KOREN, { recursive: true, force: true }));
const vnos = (ime: string, exec = "pisar %U", dodatno = "") => `[Desktop Entry]\nType=Application\nName=${ime}\nExec=${exec}\n${dodatno}\n[Desktop Action Novo]\nName=Novo\nExec=pisar --novo\nTerminal=true\n`;
/** Sistemska mapa vnosov, lastnikove nastavitve in dokument; vse v zacasni mapi. */
function okolje(o: { vnosi?: Record<string, string>; seznami?: Record<string, string>; sistem?: Record<string, string> } = {}) {
  const m = mkdtempSync(path.join(KOREN, "t-")), vnosi = path.join(m, "applications"), nastavitve = path.join(m, "config");
  for (const p of [vnosi, nastavitve]) mkdirSync(p);
  const pisi = (mapa: string, d: Record<string, string>) => Object.entries(d).forEach(([ime, b]) => writeFileSync(path.join(mapa, ime), b));
  pisi(vnosi, { "pisar.desktop": vnos("Pisar"), "drugi.desktop": vnos("Drugi", "/usr/bin/drugi %f"), ...o.vnosi, ...o.sistem });
  pisi(nastavitve, o.seznami ?? {});
  const doseg = { vnosi: [vnosi], seznami: [nastavitve, vnosi], namizja: ["x-cinnamon"] };
  const najdi = async (ime = "dopis.odt", vsebina: string | Buffer = "vsebina", jezik: "sl" | "en" = "sl") => {
    const pot = path.join(m, ime);
    writeFileSync(pot, vsebina);
    const p = await privzetiProgram(pot, jezik, doseg);
    return "razlog" in p ? p.razlog : `${p.id} »${p.ime}«`;
  };
  return { najdi, vnosi, m, doseg };
}
const ODT = "application/vnd.oasis.opendocument.text";
const CACHE = (v: string, vrsta = ODT) => ({ "mimeinfo.cache": `[MIME Cache]\n${vrsta}=${v};\n` });
const PRIVZETO = (v: string, vrsta = ODT) => `[Default Applications]\n${vrsta}=${v}\n`;

it("ime dokumenta v narocilu: koncnica vrste, ki jo Lina odpira, v katerikoli velikosti; beseda, stevilka ali naslov ni ime", () => {
  assert.deepEqual(["dopis.odt", "CENIK.XLSX", "zapiski.txt", "slika.Jpeg"].filter((x) => !jeImeDokumenta(x)), []);
  assert.deepEqual(["dopis", "odt", ".odt", "12.5", "itd.", "safeer.si", "skripta.sh", ""].filter(jeImeDokumenta), []);
});

describe("privzeti program: vrstni red kot v namizju", () => {
  it("lastnikova izbira, nato sistemska, nato dodani programi in na koncu predpomnilnik; nenamescenega preskoci", async () => {
    const s = { ...CACHE("pisar.desktop") };
    assert.equal(await okolje({ sistem: s }).najdi(), "pisar »Pisar«");
    assert.equal(await okolje({ sistem: { ...s, "mimeapps.list": PRIVZETO("drugi.desktop") } }).najdi(), "drugi »Drugi«");
    assert.equal(await okolje({ sistem: { ...s, "mimeapps.list": PRIVZETO("drugi.desktop") }, seznami: { "mimeapps.list": PRIVZETO("ni-namescen.desktop;pisar.desktop;") } }).najdi(), "pisar »Pisar«", "lastnik pred sistemom");
    assert.equal(await okolje({ sistem: s, seznami: { "mimeapps.list": `[Added Associations]\n${ODT}=drugi.desktop;\n` } }).najdi(), "drugi »Drugi«");
    assert.equal(await okolje({ sistem: { ...s, "mimeapps.list": PRIVZETO("pisar.desktop") }, seznami: { "mimeapps.list": `[Added Associations]\n${ODT}=drugi.desktop;\n` } }).najdi(), "pisar »Pisar«", "izbran pred dodanim");
    assert.equal(await okolje({ seznami: { "mimeapps.list": PRIVZETO("pisar.desktop"), "x-cinnamon-mimeapps.list": PRIVZETO("drugi.desktop") } }).najdi(), "drugi »Drugi«", "seznam namizja pred splosnim");
    assert.equal(await okolje({ sistem: s, vnosi: { "pisar.desktop": vnos("Pisar", "pisar %U", "Hidden=true") } }).najdi().then((x) => /ni nameščenega programa/.test(x)), true, "izbrisan vnos ni program");
  });
  it("markdown in csv brez svojega programa odpre program za besedilo; drugih vrst ne ugiba", async () => {
    const o = okolje({ sistem: CACHE("pisar.desktop", "text/plain") });
    for (const ime of ["zapiski.txt", "zapiski.md", "tabela.csv", "ZAPISKI.TXT"]) assert.equal(await o.najdi(ime), "pisar »Pisar«", ime);
    for (const ime of ["dopis.odt", "racun.pdf", "slika.png"]) assert.match(await o.najdi(ime), /ni nameščenega programa/, ime);
  });
  it("ime programa je v jeziku lastnika in brez znakov, ki bi v vprasanju kaj ponaredili", async () => {
    const o = okolje({ sistem: CACHE("pisar.desktop"), vnosi: { "pisar.desktop": vnos("Text Editor", "xed %U", "Name[sl]=Urejevalnik besedil") } });
    assert.equal(await o.najdi(), "pisar »Urejevalnik besedil«");
    assert.equal(await o.najdi("dopis.odt", "x", "en"), "pisar »Text Editor«");
    assert.equal(await okolje({ sistem: CACHE("pisar.desktop"), vnosi: { "pisar.desktop": vnos("Pisar« (varno)‮") } }).najdi(), "pisar »Pisar varno«");
  });
});

describe("cesar Lina ne odpre: razlog, nikoli drug program", () => {
  it("terminal, zaseben program, Linin program in program, ki datoteke ne sprejme", async () => {
    for (const [ime, v] of [
      ["Vim", vnos("Vim", "vim %F", "Terminal=true")],
      ["Konzola", vnos("Konzola", "konzola %f", "Categories=System;TerminalEmulator;")],
      ["Thunderbird", vnos("Thunderbird", "thunderbird %u")],
      ["Lina", vnos("Lina", "lina %f")],
      ["Brez datoteke", vnos("Brez datoteke", "program --novo")],
      ["Povezava", vnos("Povezava", "x %f").replace("Type=Application", "Type=Link")],
    ] as const) {
      const r = await okolje({ sistem: { ...CACHE("drugi.desktop"), "mimeapps.list": PRIVZETO("izbran.desktop;drugi.desktop") }, vnosi: { "izbran.desktop": v } }).najdi();
      assert.match(r, new RegExp(`privzeti program .*»${ime}«.*ne odpre`), ime);
    }
  });
  it("skripte, vnosi .desktop, programi, arhivi in datoteke brez znane koncnice", async () => {
    const vse = ["application/x-shellscript", "application/x-desktop", "text/x-python", "application/x-executable", "text/html", "application/zip"].map((v) => `${v}=pisar.desktop;`).join("\n");
    const o = okolje({ sistem: { "mimeinfo.cache": `[MIME Cache]\n${ODT}=pisar.desktop;\n${vse}\n` } });
    for (const ime of ["zagon.sh", "zagon.desktop", "dopis.odt.desktop", "dopis.odt.sh", "skripta.py", "program.exe", "program.AppImage", "paket.deb", "arhiv.zip", "stran.html", "brez", "constructor", "x.constructor", ".odt"]) assert.match(await o.najdi(ime), /te vrste datoteke Lina ne odpira/, ime);
  });
  it("program ali skripta z imenom dokumenta; besedilo, ki se samo zacne podobno, je dokument", async () => {
    const o = okolje({ sistem: { "mimeinfo.cache": `[MIME Cache]\n${ODT}=pisar.desktop;\ntext/plain=pisar.desktop;\n` } });
    for (const [ime, b] of [["a.odt", "\x7fELF\x02\x01"], ["a.txt", "#!/bin/sh\necho"], ["b.odt", "MZ\x90\0\x03"]] as const) assert.match(await o.najdi(ime, Buffer.from(b, "latin1")), /program ali skripta/, ime);
    for (const b of ["MZŠ je objavil razpis.", "# naslov", "", "ELF"]) assert.equal(await o.najdi("a.txt", b), "pisar »Pisar«", b);
  });
  it("id vnosa je samo ime v sistemski mapi (brez poti in stikal); vnos v jeziku en ima razlog v en", async () => {
    const o = okolje({ sistem: { ...CACHE("../config/tuj.desktop;-h.desktop;tuj;pisar.desktop"), "tuj": vnos("Tuj") }, seznami: { "tuj.desktop": vnos("Tuj") } });
    assert.equal(await o.najdi(), "pisar »Pisar«");
    assert.match(await o.najdi("a.sh", "x", "en"), /does not open this type of file/);
  });
});
