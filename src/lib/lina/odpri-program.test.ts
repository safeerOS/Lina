/**
 * Lastnik 20. 12. 2026: »odpri program photocraft« s telefona je šel v programerski cikel s tremi vprašanji in obtičal; programa
 * ni bilo. Kratka pot: najdi program po imenu (.desktop), odpri ga ali povej, da ga ni, in predlagaj podobne.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { izIzgovorjave, najdiProgram, odpriProgram, odpriProgramPoImenu as odpriProgramPoImenuT, preberiPrograme, zaznajOdpiranjePrograma } from "./odpri-program.server.ts";

const P = [
  { id: "PhotoSuite", ime: "PhotoSuite" },
  { id: "ai.storyteller.gridcraft", ime: "GridCraft" },
  { id: "ai.storyteller.cadcraft", ime: "CADCraft" },
  { id: "org.gnome.Calculator", ime: "Kalkulator" },
  { id: "firefox", ime: "Firefox Web Browser" },
];

describe("zaznava »odpri program«", () => {
  it("slovenski in angleški ukazi, z besedo program/aplikacijo ali brez", () => {
    assert.equal(zaznajOdpiranjePrograma("Odpri program Photocraft")?.ime, "Photocraft");
    assert.equal(zaznajOdpiranjePrograma("odpri aplikacijo gridcraft.")?.ime, "gridcraft");
    assert.equal(zaznajOdpiranjePrograma("Zaženi program Firefox")?.ime, "Firefox");
    assert.equal(zaznajOdpiranjePrograma("odpri Firefox")?.ime, "Firefox");
    assert.equal(zaznajOdpiranjePrograma("Lina, odpri program fotokraft")?.ime, "fotokraft");
    assert.equal(zaznajOdpiranjePrograma("open app PhotoSuite")?.ime, "PhotoSuite");
  });
  it("ni ukaz za odpiranje programa: datoteke, spletne strani, daljši stavki", () => {
    assert.equal(zaznajOdpiranjePrograma("odpri datoteko poročilo.pdf"), null);
    assert.equal(zaznajOdpiranjePrograma("odpri stran safeer.si"), null);
    assert.equal(zaznajOdpiranjePrograma("odpri program in napiši pismo za Marka o sestanku jutri ob desetih"), null);
    assert.equal(zaznajOdpiranjePrograma("napiši program za kalkulator"), null);
    assert.equal(zaznajOdpiranjePrograma("pozeni preizkuse"), null);
    assert.equal(zaznajOdpiranjePrograma("Zaženi Firefox"), null);
    // pregled 20. 12.: »app« ni predpona besede; veznik pomeni nalogo
    assert.equal(zaznajOdpiranjePrograma("open appimage")?.ime, "appimage");
    assert.equal(zaznajOdpiranjePrograma("odpri programerski cikel")?.ime, "programerski cikel");
    assert.equal(zaznajOdpiranjePrograma("odpri pošto in odgovori"), null);
    assert.equal(zaznajOdpiranjePrograma("odpri program"), null);
    assert.equal(zaznajOdpiranjePrograma("odpri program Photocraft")?.izrecno, true);
    assert.equal(zaznajOdpiranjePrograma("odpri Photocraft")?.izrecno, false);
  });
});

describe("iskanje programa po imenu", () => {
  it("izgovorjava: ph=f, c/k, brez šumnikov in presledkov", () => {
    assert.equal(izIzgovorjave("Photo Craft"), izIzgovorjave("fotokraft"));
    assert.equal(izIzgovorjave("Kalkulátor"), "kalkulator");
  });
  it("tocno ime ali isto izgovorjeno ime: najden", () => {
    assert.equal(najdiProgram("photosuite", P).najden?.id, "PhotoSuite");
    assert.equal(najdiProgram("Foto suite", P).najden?.id, "PhotoSuite");
    assert.equal(najdiProgram("grid kraft", P).najden?.id, "ai.storyteller.gridcraft");
    assert.equal(najdiProgram("firefox", P).najden?.id, "firefox");
  });
  it("prva beseda imena samo, ce je enolicna; predlogi brez dvojnikov", () => {
    const Q = [...P, { id: "bt", ime: "Backup Tool" }, { id: "bm", ime: "Backup Manager" }, { id: "ark2", ime: "GridCraft" }];
    assert.equal(najdiProgram("backup", Q).najden, null);
    const r = najdiProgram("gridkraf", Q);
    assert.equal(r.predlogi.filter((x) => x === "GridCraft").length, 1);
  });
  it("programa ni: ni najden, predlogi samo blizu (najvec 3)", () => {
    const r = najdiProgram("Photo suit", P);
    assert.equal(r.najden, null);
    assert.deepEqual(r.predlogi, ["PhotoSuite"]);
    assert.deepEqual(najdiProgram("Photocraft", P).predlogi, [], "daleč od vseh: brez nesmiselnih predlogov");
  });
});

describe(".desktop in zagon", () => {
  it("prebere Name in id, preskoči NoDisplay in Hidden", async () => {
    const m = mkdtempSync(path.join(tmpdir(), "prog-"));
    mkdirSync(path.join(m, "a"));
    writeFileSync(path.join(m, "a", "PhotoSuite.desktop"), "[Desktop Entry]\nName=PhotoSuite\nName[sl]=FotoZbirka\nExec=photosuite\nType=Application\n");
    writeFileSync(path.join(m, "a", "skrit.desktop"), "[Desktop Entry]\nName=Skrit\nNoDisplay=true\nType=Application\n");
    writeFileSync(path.join(m, "a", "nic.txt"), "x");
    const p = await preberiPrograme([path.join(m, "a"), path.join(m, "ni")]);
    assert.deepEqual(p, [{ id: "PhotoSuite", ime: "PhotoSuite" }]);
  });
  it("zagon z gtk-launch in id-jem, brez lupine; napaka zagona ne vrže", async () => {
    let klic: [string, string[]] | null = null;
    assert.equal(await odpriProgram("PhotoSuite", async (p, a) => { klic = [p, a]; }), true);
    assert.deepEqual(klic, ["/usr/bin/gtk-launch", ["PhotoSuite"]]);
    assert.equal(await odpriProgram("PhotoSuite", async () => { throw new Error("x"); }), false);
  });
});

describe("izid za telefon", () => {
  it("najden: odpre in pove; ni: pove in predlaga", async () => {
    let odprt = "";
    const a = await odpriProgramPoImenuT("foto suite", { programi: async () => P, zagon: async (_p, a) => { odprt = a[0]; } });
    assert.deepEqual(a, { ok: true, besedilo: "Odprla sem PhotoSuite." });
    assert.equal(odprt, "PhotoSuite");
    const b = await odpriProgramPoImenuT("Photosuit", { izrecno: true, programi: async () => P, zagon: async () => { throw new Error("ne sme"); } });
    assert.equal(b?.ok, false);
    assert.match(b!.besedilo, /^Programa »Photosuit« na računalniku ni\. Podobni: PhotoSuite\./);
    assert.equal(await odpriProgramPoImenuT("porocilo za januar", { izrecno: true, programi: async () => P }), null, "nic podobnega: obicajna pot");
    assert.equal(await odpriProgramPoImenuT("Photo suit", { programi: async () => P }), null, "brez besede program: brez predlogov, obicajna pot");
    assert.equal(await odpriProgramPoImenuT("application form", { izrecno: true, programi: async () => [...P, { id: "f", ime: "Font Selection" }] }), null, "vec besed: brez predlogov");
    let zagnan = false;
    assert.equal(await odpriProgramPoImenuT("PhotoSuite", { programi: async () => P, lahko: () => false, zagon: async () => { zagnan = true; } }), null, "ustavljena: brez zagona");
    assert.equal(zagnan, false);
    assert.equal(await odpriProgram("-x", async () => {}), false);
  });
});
