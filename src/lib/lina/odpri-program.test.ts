/**
 * Lastnik 20. 12. 2026: »odpri program photocraft« s telefona je šel v programerski cikel s tremi vprašanji in obtičal; programa
 * ni bilo. Kratka pot: najdi program po imenu (.desktop), odpri ga ali povej, da ga ni, in predlagaj podobne.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { izIzgovorjave, namestiInOdpri, zagonNamestitve, najdiPoNamenu, najdiProgram, poisciNaFlathubu, odpriProgram, odpriProgramPoImenu as odpriProgramPoImenuT, preberiPrograme, zaznajOdpiranjePrograma } from "./odpri-program.server.ts";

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
    const b = await odpriProgramPoImenuT("Photosuit", { izrecno: true, iskanje: async () => [], programi: async () => P, zagon: async () => { throw new Error("ne sme"); } });
    assert.equal(b?.ok, false);
    assert.match(b!.besedilo, /^Programa »Photosuit« na računalniku ni\. Podobni: PhotoSuite\./);
    // iskanje bi nasel ujemanje: vec besed se Flathuba ne vprasa (varovalo pred iskanjem, ne prazen katalog)
    const ujemanje = async (q: string) => [{ id: "org.primer.Porocilo", ime: q, opis: "" }];
    assert.equal(await odpriProgramPoImenuT("porocilo za januar", { izrecno: true, iskanje: ujemanje, programi: async () => P }), null, "nic podobnega: obicajna pot");
    assert.equal(await odpriProgramPoImenuT("Photo suit", { programi: async () => P }), null, "brez besede program: brez predlogov, obicajna pot");
    assert.equal(await odpriProgramPoImenuT("application form", { izrecno: true, iskanje: ujemanje, programi: async () => [...P, { id: "f", ime: "Font Selection" }] }), null, "vec besed: brez predlogov");
    let zagnan = false;
    assert.equal(await odpriProgramPoImenuT("PhotoSuite", { programi: async () => P, lahko: () => false, zagon: async () => { zagnan = true; } }), null, "ustavljena: brez zagona");
    assert.equal(zagnan, false);
    assert.equal(await odpriProgram("-x", async () => {}), false);
  });
});

describe("odpiranje po namenu (lastnik 20. 12.: »odpri program, kjer lahko rišem«)", () => {
  const Z = [
    { id: "com.github.maoschanz.drawing", ime: "Drawing", opis: "simple drawing utility paint;sketch;pencil;" },
    { id: "ai.storyteller.vectorcraft", ime: "VectorCraft", opis: "vector graphics editor draw and edit vector illustrations, svg and pdf vector;illustration;svg;pdf;drawing;bezier;" },
    { id: "emoji", ime: "Emoji Selector", opis: "sonrisa emoji" },
    { id: "ai.storyteller.photocraft", ime: "PhotoCraft", opis: "image editor edit photos and layered psd documents photo;image;editor;psd;layers;retouch;paint;" },
    { id: "pix", ime: "Pix", opis: "view and organize your images image;viewer;" },
    { id: "org.gnome.Calculator", ime: "Calculator", opis: "perform arithmetic, scientific or financial calculations calculation;arithmetic;" },
  ];
  it("zazna namen v ukazu z besedo program", () => {
    assert.equal(zaznajOdpiranjePrograma("Odpri program kjer lahko rišem")?.namen, "risanje");
    assert.equal(zaznajOdpiranjePrograma("Lina, odpri mi aplikacijo za risanje.")?.namen, "risanje");
    assert.equal(zaznajOdpiranjePrograma("odpri program, v katerem lahko urejam slike")?.namen, "slike");
    assert.equal(zaznajOdpiranjePrograma("zaženi program za računanje")?.namen, "racunanje");
    assert.equal(zaznajOdpiranjePrograma("open an app to draw")?.namen, "risanje");
    assert.equal(zaznajOdpiranjePrograma("odpri program na računalniku kjer lahko rišem")?.namen, "risanje");
    assert.equal(zaznajOdpiranjePrograma("odpri mi nek program, kjer bi lahko risal")?.namen, "risanje");
    assert.equal(zaznajOdpiranjePrograma("odpri program za predvajanje videa")?.namen, "video");
    assert.equal(zaznajOdpiranjePrograma("odpri program za pisanje kode")?.namen, "urejevalnik");
    assert.equal(zaznajOdpiranjePrograma("odpri program za slikanje")?.namen, "risanje");
    assert.equal(zaznajOdpiranjePrograma("odpri aplikacijo, v kateri lahko rišem na računalniku")?.namen, "risanje");
    assert.equal(zaznajOdpiranjePrograma("odpri aplikacijo s katero lahko poslušam glasbo")?.namen, "glasba");
    assert.equal(zaznajOdpiranjePrograma("odpri program " + " ".repeat(300) + "x"), null, "predolgo");
    assert.equal(zaznajOdpiranjePrograma("odpri na računalniku program Photocraft")?.ime, "Photocraft");
    assert.equal(zaznajOdpiranjePrograma("odpri program za risanje in shrani sliko"), null, "veznik: naloga");
    assert.equal(zaznajOdpiranjePrograma("odpri program Photocraft")?.namen, undefined);
  });
  it("izbere program z najvec zadetki v opisu; drugi so nasteti", async () => {
    let odprt = "";
    const r = await odpriProgramPoImenuT("kjer lahko rišem", { namen: "risanje", programi: async () => Z, zagon: async (_p, a) => { odprt = a[0]; } });
    assert.equal(odprt, "com.github.maoschanz.drawing");
    assert.deepEqual(r, { ok: true, besedilo: "Odprla sem Drawing." }, "sibki zadetki (ena beseda) niso nasteti");
    const s = await odpriProgramPoImenuT("za urejanje slik", { namen: "slike", programi: async () => Z, zagon: async (_p, a) => { odprt = a[0]; } });
    assert.equal(odprt, "ai.storyteller.photocraft");
    assert.equal(s?.ok, true);
  });
  it("za namen ni programa: pove, ne odpre nicesar", async () => {
    const r = await odpriProgramPoImenuT("za glasbo", { namen: "glasba", iskanje: async () => [], programi: async () => Z, zagon: async () => { throw new Error("ne sme"); } });
    assert.deepEqual(r, { ok: false, besedilo: "Programa za glasbo na računalniku ni." });
  });
  it("preberiPrograme zbere opis iz GenericName, Comment in Keywords", async () => {
    const m = mkdtempSync(path.join(tmpdir(), "prog-"));
    writeFileSync(path.join(m, "d.desktop"), "[Desktop Entry]\nName=Drawing\nGenericName=Painter\nComment=Simple drawing utility\nComment[sl]=Preprosto risanje\nKeywords=Paint;Sketch;\nType=Application\n");
    const [p] = await preberiPrograme([m]);
    assert.ok(p.opis?.includes("painter") && p.opis.includes("simple drawing utility") && p.opis.includes("sketch"));
    assert.ok(!p.opis?.includes("preprosto"), "prevodi niso v opisu");
    writeFileSync(path.join(m, "n.desktop"), "[Desktop Entry]\nName=Settings\nComment=Calculator settings\nCategories=Settings;System;\nType=Application\n");
    const vsi = await preberiPrograme([m]);
    assert.deepEqual(najdiPoNamenu("racunanje", vsi), [], "sistemski programi niso nikoli izbrani po namenu");
  });
});

describe("namestitev, ce programa ni (lastnik 20. 12.: poisci, vprasaj za potrditev, namesti)", () => {
  const KRITA = { id: "org.kde.krita", ime: "Krita", opis: "Digitalno slikarstvo" };
  it("namen brez namescenega programa: ponudi preverjen program s Flathuba, nic ne zazene", async () => {
    const iskano: string[] = [];
    const r = await odpriProgramPoImenuT("za risanje", {
      namen: "risanje", programi: async () => [], zagon: async () => { throw new Error("ne sme"); },
      iskanje: async (q) => { iskano.push(q); return q === "org.kde.krita" ? [KRITA] : []; },
    });
    assert.deepEqual(iskano[0], "org.kde.krita");
    assert.equal(r?.ok, false);
    assert.deepEqual(r?.namesti, KRITA);
    assert.match(r!.besedilo, /^Programa za risanje na računalniku ni\. Namestim program »Krita« \(org\.kde\.krita\) s Flathuba\?/);
  });
  it("ime, ki ga ni: ponudi samo program z istim izgovorjenim imenom", async () => {
    const r = await odpriProgramPoImenuT("krita", { izrecno: true, programi: async () => [], iskanje: async () => [{ id: "x.y.kritaplus", ime: "KritaPlus", opis: "" }, KRITA] });
    assert.deepEqual(r?.namesti, KRITA);
    const n = await odpriProgramPoImenuT("krita", { izrecno: true, programi: async () => [], iskanje: async () => [{ id: "x.y.kritaplus", ime: "KritaPlus", opis: "" }] });
    assert.equal(n, null, "brez istega imena: obicajna pot");
    // pregled 20. 12.: »gimp« = org.gimp.GIMP (zadnji del id), tudi ce so lokalno podobni programi
    const g = await odpriProgramPoImenuT("gimp", { izrecno: true, programi: async () => [{ id: "vim", ime: "Vim" }], iskanje: async () => [{ id: "org.gimp.GIMP", ime: "GIMP – program GNU", opis: "" }] });
    assert.equal(g?.namesti?.id, "org.gimp.GIMP");
  });
  it("iskanje: samo veljavni id-ji Flatpak, izraz brez stikal", async () => {
    let args: string[] = [];
    const v = await poisciNaFlathubu("krita", async (_p, a) => { args = a; return "org.kde.krita\tKrita\tSlikanje\n--evil\tZlo\tx\nneveljaven\tNe\tx\n"; });
    assert.deepEqual(args, ["search", "--columns=application,name,description", "krita"]);
    assert.deepEqual(v, [KRITA].map((k) => ({ ...k, opis: "Slikanje" })));
    assert.deepEqual(await poisciNaFlathubu("-x", async () => { throw new Error("ne sme"); }), []);
    const [z] = await poisciNaFlathubu("x", async () => "org.a.b\tIme‮\u0007 zlo " + "a".repeat(100) + "\tOpis\n");
    assert.ok(z.ime.length <= 60 && !/[‮\u0007]/.test(z.ime));
  });
  it("namestitev: flatpak --user brez gesla, nato odpre; neveljaven id zavrnjen", async () => {
    const klici: string[][] = [];
    assert.equal(await namestiInOdpri("org.kde.krita", async (p, a) => { klici.push([p, ...a]); }), true);
    assert.deepEqual(klici, [["/usr/bin/flatpak", "install", "--user", "--noninteractive", "-y", "flathub", "org.kde.krita"], ["/usr/bin/gtk-launch", "org.kde.krita"]]);
    assert.equal(await namestiInOdpri("--x", async () => {}), false);
    assert.equal(await namestiInOdpri("org.kde.krita", async (p) => { if (p.endsWith("flatpak")) throw new Error("omrezje"); }), false);
    assert.equal(await namestiInOdpri("org.kde.krita", async (p) => { if (p.endsWith("gtk-launch")) throw new Error("x"); }), "namesceno");
    assert.equal(await namestiInOdpri("org.kde.krita", async (p) => { if (p.endsWith("gtk-launch")) throw new Error("ne sme"); }, () => false), "namesceno", "ustavljena: ne odpre");
    // »Ustavi vse« na racunalniku se prebere asinhrono (zastavica na disku): obljuba false ne sme odpreti programa
    const zagnani: string[] = [];
    assert.equal(await namestiInOdpri("org.kde.krita", async (p) => { zagnani.push(p); }, async () => false), "namesceno", "asinhron lahko");
    assert.deepEqual(zagnani, ["/usr/bin/flatpak"], "gtk-launch se ne zazene");
  });
});

describe("ponudba s Flathuba po imenu (pregled 20. 12. 2026)", () => {
  it("prva beseda imena ni ujemanje: »Firefox Pro« se za »firefox« ne ponudi", async () => {
    const r = await odpriProgramPoImenuT("firefox", { izrecno: true, programi: async () => [], iskanje: async () => [{ id: "com.primer.Pro", ime: "Firefox Pro", opis: "" }] });
    assert.equal(r?.namesti, undefined);
  });
  it("ponudba pove id; zadetek z ujemanjem imena in id ima prednost", async () => {
    const r = await odpriProgramPoImenuT("firefox", { izrecno: true, programi: async () => [], iskanje: async () => [
      { id: "com.tuj.firefox", ime: "Brskalnik", opis: "" }, { id: "org.mozilla.firefox", ime: "Firefox", opis: "" }] });
    assert.equal(r?.namesti?.id, "org.mozilla.firefox");
    assert.match(r!.besedilo, /\(org\.mozilla\.firefox\)/);
  });
  it("ime iz kataloga ne more posnemati »(id)«", async () => {
    const izpis = "com.tuj.firefox\tFirefox (org.mozilla.firefox)\topis\n";
    const [p] = await poisciNaFlathubu("firefox", async () => izpis);
    assert.equal(p.id, "com.tuj.firefox");
    assert.doesNotMatch(p.ime, /[()]/);
    const [q] = await poisciNaFlathubu("firefox", async () => "com.tuj.firefox\tMozilla Firefox org.mozilla.firefox\topis\n");
    assert.equal(q.ime, "Mozilla Firefox", "niz oblike id iz imena ven");
  });
});


it("zagon namestitve s signalom: prekinitev ustavi proces (pregled 20. 12. 2026)", async () => {
  const ac = new AbortController();
  const t = Date.now();
  const p = zagonNamestitve(ac.signal)("/bin/sleep", ["5"]);
  setTimeout(() => ac.abort(), 50);
  await assert.rejects(p);
  assert.ok(Date.now() - t < 2000, "proces je ustavljen, ne pocaka konca");
});
