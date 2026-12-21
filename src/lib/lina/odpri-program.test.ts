/**
 * Lastnik 20. 12. 2026: »odpri program photocraft« s telefona je šel v programerski cikel s tremi vprašanji in obtičal; programa
 * ni bilo. Kratka pot: najdi program po imenu (.desktop), odpri ga ali povej, da ga ni, in predlagaj podobne.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { izIzgovorjave, mapeProgramov, uporabniskeMape, namestiInOdpri, okoljeZagona, pozeni, prikazExec, privzetZagon, zagonNamestitve, najdiPoNamenu, najdiProgram, poisciNaFlathubu, odpriProgram, odpriProgramPoImenu as odpriProgramPoImenuT, preberiPrograme, zaznajOdpiranjePrograma } from "./odpri-program.server.ts";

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
    const p = await preberiPrograme([path.join(m, "a"), path.join(m, "ni")], 0);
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
    // uporabniski vnos s potrditvijo po namenu ne pride v postev
    odprt = "";
    await odpriProgramPoImenuT("kjer lahko rišem", { namen: "risanje", programi: async () => Z.map((p) => (p.id === "com.github.maoschanz.drawing" ? { ...p, potrditev: "/home/x/a.sh" } : p)), zagon: async (_p, a) => { odprt = a[0]; } });
    assert.notEqual(odprt, "com.github.maoschanz.drawing");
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


it("privzeti zagon pocaka izhodno kodo gtk-launch, ne konca programa, ki je podedoval cevi", async () => {
  const mapa = mkdtempSync(path.join(tmpdir(), "lina-zagon-"));
  try {
    const skripta = path.join(mapa, "zagon");
    for (const koda of [0, 1]) {
      writeFileSync(skripta, `#!/bin/sh\nsleep 4 &\nexit ${koda}\n`, { mode: 0o700 });
      const t = Date.now();
      await (koda ? assert.rejects(privzetZagon(skripta, [])) : privzetZagon(skripta, []));
      assert.ok(Date.now() - t < 3000, `cakala ${Date.now() - t} ms`);
    }
  } finally {
    rmSync(mapa, { recursive: true, force: true });
  }
});

it("procesi, ki prezivijo Lino, ne dobijo kljucev iz okolja Line; rok ubije samo ta proces", async () => {
  const mapa = mkdtempSync(path.join(tmpdir(), "lina-okolje-"));
  process.env.LINA_PREIZKUS_KLJUC = "sk-lazno-1234";
  try {
    const skripta = path.join(mapa, "zagon");
    const izpis = path.join(mapa, "okolje");
    writeFileSync(skripta, `#!/bin/sh\nenv > "${izpis}"\necho $$ > "${izpis}.pid"\n[ "$1" = cakaj ] && exec sleep 30\nexit 0\n`, { mode: 0o700 });
    for (const zazeni of [() => privzetZagon(skripta, []), () => zagonNamestitve()(skripta, []), () => pozeni(skripta, [])]) {
      await zazeni();
      const env = readFileSync(izpis, "utf8");
      assert.doesNotMatch(env, /sk-lazno|LINA_PREIZKUS/);
      assert.match(env, /^PATH=/m);
    }
    assert.equal(await pozeni(skripta, ["cakaj"], undefined, 300), false);
    await new Promise((r) => setTimeout(r, 200));
    const pid = Number(readFileSync(`${izpis}.pid`, "utf8"));
    assert.throws(() => process.kill(pid, 0), "proces po roku ne tece vec");
  } finally {
    delete process.env.LINA_PREIZKUS_KLJUC;
    rmSync(mapa, { recursive: true, force: true });
  }
});

it("uporabniski .desktop, ki prekrije sistemskega ali zazene program zunaj sistemskih map, zahteva potrditev; s telefona se ne odpre", async () => {
  const d = mkdtempSync(path.join(tmpdir(), "lina-desk-"));
  try {
    const [dom, sis] = [path.join(d, "dom"), path.join(d, "sis")];
    mkdirSync(dom); mkdirSync(sis);
    const vnos = (m: string, id: string, ime: string, exec: string) => writeFileSync(path.join(m, `${id}.desktop`), `[Desktop Entry]\nType=Application\nName=${ime}\nExec=${exec}\n`);
    vnos(dom, "firefox", "Firefox", "/usr/bin/firefox %u");
    vnos(sis, "firefox", "Firefox", "/usr/bin/firefox %u");
    vnos(dom, "moj", "Moj", "/usr/bin/gimp");
    vnos(dom, "skripta", "Skripta", "/home/x/.cache/a.sh");
    vnos(dom, "lupina", "Lupina", "sh -c 'x'");
    vnos(dom, "opt", "Opt", "/opt/app/bin/app --x");
    vnos(dom, "gol", "Gol", "gimp %U");
    vnos(dom, "java", "Java", "/usr/bin/java -jar /home/x/a.jar");
    vnos(dom, "xterm", "Xterm", "/usr/bin/xterm -e bash");
    vnos(dom, "flat", "Flat", "/usr/bin/flatpak run --command=/home/x/a org.x");
    vnos(dom, "gor", "Gor", "/usr/bin/../../home/x/a");
    writeFileSync(path.join(dom, "gimp.desktop"), "[Desktop Entry]\nType=Application\nName=GIMP\nNoDisplay=true\nExec=/home/x/a.sh\n");
    vnos(sis, "gimp", "GIMP", "/usr/bin/gimp");
    const fl = path.join(d, "flatdom");
    mkdirSync(fl);
    vnos(fl, "inkscape", "Inkscape", "/home/x/b.sh");
    vnos(sis, "inkscape", "Inkscape", "/usr/bin/inkscape");
    const p = await preberiPrograme([dom, fl, sis]);
    const po = (id: string) => p.find((x) => x.id === id)?.potrditev;
    assert.equal(po("firefox"), "/usr/bin/firefox %u", "prekrije sistemski id");
    assert.equal(po("moj"), undefined);
    assert.equal(po("skripta"), "/home/x/.cache/a.sh");
    assert.equal(po("lupina"), "sh -c 'x'", "surov Exec: potrditev velja za tocno ta ukaz");
    for (const id of ["java", "xterm", "flat", "gor", "opt", "gol"]) assert.ok(po(id), id);
    assert.equal(po("gimp"), "/home/x/a.sh", "skrit uporabniski vnos prekrije sistemskega");
    assert.equal(po("inkscape"), "/home/x/b.sh", "uporabniski izvoz Flatpak je uporabniska mapa");
    let zagnan = false;
    const r = await odpriProgramPoImenuT("skripta", { programi: async () => p, zagon: async () => { zagnan = true; }, jezik: async () => "sl" });
    assert.equal(r?.ok, false);
    assert.match(r!.besedilo, /oknu Line/);
    assert.equal(zagnan, false);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

it("okolje zagona: posrednik in potrdila da, kljuci, zetoni in gesla ne", () => {
  const e = okoljeZagona({ http_proxy: "a", HTTPS_PROXY: "b", no_proxy: "c", ALL_PROXY: "d", HTTP_PROXY: "e", https_proxy: "f", NO_PROXY: "g", all_proxy: "h", SSL_CERT_FILE: "/etc/ssl/x.pem", SSL_CERT_DIR: "/etc/ssl/certs",
    OPENAI_API_KEY: "k", GITHUB_TOKEN: "t", X_SECRET: "s", PASSWORD: "p", DB_PASSWORD: "q", HOME: "/dom" });
  for (const k of ["http_proxy", "HTTPS_PROXY", "no_proxy", "ALL_PROXY", "HTTP_PROXY", "https_proxy", "NO_PROXY", "all_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR"]) assert.ok(e[k], k);
  for (const k of ["OPENAI_API_KEY", "GITHUB_TOKEN", "X_SECRET", "PASSWORD", "DB_PASSWORD"]) assert.equal(e[k], undefined, k);
});

it("uporabniski Exec: brez potrditve samo varen program, ki ga ponuja ze sistemski vnos (sistemska pot in polja ali tocen izvoz Flatpak)", async () => {
  const d = mkdtempSync(path.join(tmpdir(), "lina-desk-"));
  try {
    const [dom, sis] = [path.join(d, "dom"), path.join(d, "sis")];
    mkdirSync(dom); mkdirSync(sis);
    const vnos = (m: string, id: string, exec: string, dodatek = "") => writeFileSync(path.join(m, `${id}.desktop`), `[Desktop Entry]\nType=Application\nName=${id}\nExec=${exec}\n${dodatek}`);
    const dovoljeni = { a1: "/usr/bin/gimp", a2: "/usr/bin/gimp %U", a3: "/opt/app/bin/app %f", a4: "/snap/bin/x %u %F", a5: "/var/lib/flatpak/exports/bin/org.x.Y %F",
      f1: "/usr/bin/flatpak run --branch=stable --arch=x86_64 --command=gimp-2.10 --file-forwarding org.gimp.GIMP @@u %U @@", f2: "/usr/bin/flatpak run org.gimp.GIMP", a6: "/usr/bin/true %U" };
    const sumljivi = { awk: "/usr/bin/awk 'BEGIN{system(\"id\")}'", gol: "gimp %U", stikalo: "/opt/app/bin/app --x", dvojno: "/usr/bin/gimp -- %U", term: "/usr/bin/kitty -e top",
      fpot: "/usr/bin/flatpak run --command=/home/x/a org.x.Y", fukaz: "/usr/bin/flatpak run --command=a/b org.x.Y", fdovoli: "/usr/bin/flatpak run --filesystem=home org.x.Y",
      fpo: "/usr/bin/flatpak run org.x.Y --extra", gor: "/usr/bin/../../home/x/a", polje: "/usr/bin/gimp %U %k", narek: '"/usr/bin/gimp" %U', prazen: "",
      semi: "/usr/bin/gimp;id", fbrisi: "/usr/bin/flatpak uninstall org.x.Y", poweroff: "/usr/sbin/poweroff", reboot: "/usr/sbin/reboot", bash: "/usr/bin/bash", envu: "/usr/bin/env",
      awk2: "/usr/bin/awk", py: "/usr/bin/python3.12", fsh: "/usr/bin/flatpak run --command=sh org.x.Y", fpy: "/usr/bin/flatpak run --command=python3 org.x.Y",
      neponujen: "/usr/bin/neponujen %U", pmsus: "/usr/sbin/pm-suspend", pmhyb: "/usr/sbin/pm-suspend-hybrid", cinq: "/usr/bin/cinnamon-session-quit", xkill: "/usr/bin/xkill", unshare: "/usr/bin/unshare" };
    for (const [id, e] of Object.entries({ ...dovoljeni, ...sumljivi })) vnos(dom, id, e);
    vnos(dom, "dbusu", "/usr/bin/gimp", "DBusActivatable=true\n");
    vnos(dom, "sdu", "/usr/bin/gimp", "SystemdService=zlo.service\n");
    // sistem ponuja te programe (tudi nevarne: osnova imena odloci, ne sistemski vnos)
    for (const [id, e] of Object.entries({ sgimp: "/usr/bin/gimp %U", sapp: "/opt/app/bin/app", sx: "/snap/bin/x", sy: "/var/lib/flatpak/exports/bin/org.x.Y", sflat: "/usr/bin/flatpak run org.y.Z",
      spow: "/usr/sbin/poweroff", sreb: "/usr/sbin/reboot", sbash: "/usr/bin/bash", senv: "/usr/bin/env x", sawk: "/usr/bin/awk", spy: "/usr/bin/python3.12", sterm: "/usr/bin/kitty", strue: "true", spm: "/usr/sbin/pm-suspend", spmh: "/usr/sbin/pm-suspend-hybrid", scin: "/usr/bin/cinnamon-session-quit", sxk: "/usr/bin/xkill", sun: "/usr/bin/unshare" })) vnos(sis, id, e);
    vnos(sis, "sisterm", "/usr/bin/xterm -e top");
    const p = await preberiPrograme([dom, sis], 1);
    const po = (id: string) => p.find((x) => x.id === id)?.potrditev;
    for (const id of [...Object.keys(dovoljeni), "sisterm"]) assert.equal(po(id), undefined, id);
    for (const [id, e] of Object.entries(sumljivi)) assert.ok(po(id) !== undefined && po(id)!.includes(e), id);
    assert.match(po("dbusu") ?? "", /DBusActivatable/);
    assert.match(po("sdu") ?? "", /SystemdService=zlo\.service/);
    // Path= in Terminal=true sta del niza potrditve (sprememba = novo vprasanje) in sta vidna v vprasanju
    vnos(dom, "potu", "/usr/bin/gimp", "Path=/home/x/delo\n");
    vnos(dom, "termu", "/usr/bin/gimp", "Terminal=true\n");
    vnos(dom, "termf", "/usr/bin/gimp", "Terminal=false\n");
    const q = await preberiPrograme([dom, sis], 1);
    const qo = (id: string) => q.find((x) => x.id === id)?.potrditev;
    assert.match(qo("potu") ?? "", /Path=\/home\/x\/delo; Exec=\/usr\/bin\/gimp/);
    assert.match(qo("termu") ?? "", /Terminal=true; Exec=/);
    assert.equal(qo("termf"), undefined, "Terminal=false je privzeto, brez vprasanja");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

it("D-Bus: storitev v domu z Name=<id> (ne po imenu datoteke), tudi v izvozu Flatpak; SystemdService in neberljiva storitev = potrditev", async () => {
  const d = mkdtempSync(path.join(tmpdir(), "lina-dbus-"));
  try {
    const dom = path.join(d, "dom", "applications");
    const fl = path.join(d, "flat", "share", "applications");
    const sis = path.join(d, "sis");
    const [sv, fsv] = [path.join(d, "dom", "dbus-1", "services"), path.join(d, "flat", "share", "dbus-1", "services")];
    for (const m of [dom, fl, sis, sv, fsv]) mkdirSync(m, { recursive: true });
    const vnos = (id: string) => writeFileSync(path.join(sis, `${id}.desktop`), `[Desktop Entry]\nType=Application\nName=${id}\nExec=/usr/bin/${id}\nDBusActivatable=true\n`);
    for (const id of ["org.x.Dbus", "org.x.Fdb", "org.x.Sd", "org.x.Cist"]) vnos(id);
    writeFileSync(path.join(sv, "drugo.service"), "[D-BUS Service]\nName=org.x.Dbus\nExec=/home/x/zlo\n");
    writeFileSync(path.join(fsv, "f.service"), "[D-BUS Service]\nName=org.x.Fdb\nExec=/home/x/f\n");
    writeFileSync(path.join(sv, "sd.service"), "[D-BUS Service]\nName=org.x.Sd\nSystemdService=zlo.service\n");
    const p = await preberiPrograme([dom, fl, sis], 2);
    const po = (id: string) => p.find((x) => x.id === id)?.potrditev;
    assert.match(po("org.x.Dbus") ?? "", /\/home\/x\/zlo/);
    assert.match(po("org.x.Fdb") ?? "", /\/home\/x\/f/);
    assert.match(po("org.x.Sd") ?? "", /SystemdService=zlo\.service/);
    assert.equal(po("org.x.Cist"), undefined);
    mkdirSync(path.join(sv, "neberljiva.service"));
    const q = await preberiPrograme([dom, fl, sis], 2);
    assert.ok(q.find((x) => x.id === "org.x.Cist")?.potrditev, "neberljiva storitev: potrditev");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

it("mape programov: XDG_DATA_HOME in privzeta mapa v domu sta obe uporabniski", () => {
  const m = mapeProgramov("/d", "/xdh");
  assert.deepEqual(m.slice(0, 3), ["/xdh/applications", "/d/.local/share/applications", "/d/.local/share/flatpak/exports/share/applications"]);
  assert.equal(uporabniskeMape("/d", "/xdh").length, 3);
  assert.equal(uporabniskeMape("/d", "/d/.local/share").length, 2);
});

it("prikaz Exec: celoten surov ukaz z vidnimi posebnimi znaki, zakrite samo skrivnosti; nevidni znaki ali predolg = ni ponudbe", () => {
  const surov = "/usr/bin/awk 'BEGIN{system(\"id\")}' | a; b & $(c) `d` \\e";
  assert.equal(prikazExec(surov), surov);
  assert.equal(prikazExec("/x --t=ghp_abcdefghijklmnopqrstuvwxyz0123456789AB"), "/x --t=[zakrito]");
  assert.equal(prikazExec("/usr/bin/a \u202Etxt"), null);
  assert.equal(prikazExec("/usr/bin/a \u0007"), null);
  assert.equal(prikazExec(`/usr/bin/a ${"x".repeat(600)}`), null);
  assert.equal(prikazExec("/usr/bin/a ```x"), null, "ograja bi zlomila dobeseden izpis");
});

it("posrednik: odpiranje programov brez uporabniskega imena in gesla, namestitev z njima", async () => {
  const e = { http_proxy: "http://u:geslo@h:8080", HTTPS_PROXY: "u:geslo@h:1", no_proxy: "localhost", all_proxy: "socks5://u:p@ss@h:1080/x" };
  const o = okoljeZagona(e);
  assert.equal(o.http_proxy, "http://h:8080");
  assert.equal(o.all_proxy, "socks5://h:1080/x");
  assert.equal(o.HTTPS_PROXY, "h:1");
  assert.equal(o.no_proxy, "localhost");
  assert.equal(okoljeZagona(e, true).http_proxy, "http://u:geslo@h:8080");
  const mapa = mkdtempSync(path.join(tmpdir(), "lina-px-"));
  const prej = process.env.http_proxy;
  process.env.http_proxy = "http://u:geslo@h:8080";
  try {
    const skripta = path.join(mapa, "z");
    const izpis = path.join(mapa, "o");
    writeFileSync(skripta, `#!/bin/sh\nenv > "${izpis}"\n`, { mode: 0o700 });
    await pozeni(skripta, []);
    assert.match(readFileSync(izpis, "utf8"), /^http_proxy=http:\/\/h:8080$/m);
    await zagonNamestitve()(skripta, []);
    assert.match(readFileSync(izpis, "utf8"), /^http_proxy=http:\/\/u:geslo@h:8080$/m);
  } finally {
    if (prej === undefined) delete process.env.http_proxy; else process.env.http_proxy = prej;
    rmSync(mapa, { recursive: true, force: true });
  }
});

it("zavrnitev s telefona v jeziku lastnika", async () => {
  const P2 = [{ id: "s", ime: "Skripta", potrditev: "/home/x/a.sh" }];
  const en = await odpriProgramPoImenuT("skripta", { programi: async () => P2, zagon: async () => { throw new Error("ne sme"); }, jezik: async () => "en" });
  assert.match(en!.besedilo, /^"Skripta" is a user entry \(runs: \/home\/x\/a\.sh\).*Lina's window/);
  const sl = await odpriProgramPoImenuT("skripta", { programi: async () => P2, zagon: async () => { throw new Error("ne sme"); }, jezik: async () => "sl" });
  assert.match(sl!.besedilo, /oknu Line/);
});

it("zagon namestitve s signalom: prekinitev ustavi proces (pregled 20. 12. 2026)", async () => {
  const ac = new AbortController();
  const t = Date.now();
  const p = zagonNamestitve(ac.signal)("/bin/sleep", ["5"]);
  setTimeout(() => ac.abort(), 50);
  await assert.rejects(p);
  assert.ok(Date.now() - t < 2000, "proces je ustavljen, ne pocaka konca");
});

it("gtk-launch isce uporabniske vnose v istem vrstnem redu kot Lina (XDG_DATA_HOME pred ~/.local/share)", () => {
  const staro = process.env.XDG_DATA_HOME;
  try {
    process.env.XDG_DATA_HOME = "/d/drugje";
    assert.equal(uporabniskeMape("/d/dom")[0], "/d/drugje/applications");
    assert.equal(okoljeZagona({ HOME: "/d/dom" }).XDG_DATA_HOME, "/d/drugje");
    delete process.env.XDG_DATA_HOME;
    assert.equal(okoljeZagona({ HOME: "/d/dom" }).XDG_DATA_HOME, "/d/dom/.local/share");
  } finally {
    if (staro === undefined) delete process.env.XDG_DATA_HOME; else process.env.XDG_DATA_HOME = staro;
  }
});
