/**
 * Lastnik 20. 12. 2026: »odpri program photocraft« s telefona je šel v programerski cikel s tremi vprašanji in obtičal; programa
 * ni bilo. Kratka pot: najdi program po imenu (.desktop), odpri ga ali povej, da ga ni, in predlagaj podobne.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, it } from "node:test";
import { izIzgovorjave, mapeProgramov, uporabniskeMape, namestiInOdpri, okoljeZagona, pozeni, prikazExec, privzetZagon, zagonNamestitve, najdiPoNamenu, najdiProgram, poisciNaFlathubu, odpriProgram, odpriProgramPoImenu as odpriProgramPoImenuT, preberiPrograme as preberiPravo, zaznajOdpiranjePrograma } from "./odpri-program.server.ts";

/**
 * Preizkusi berejo samo svoje začasne mape: lastništvo (rootova veriga) nadomesti »vse, kar ni med prvimi mapami, je sistemsko«, okolje seje
 * pa mape storitev, ki ne obstajajo (sicer bi nejasna storitev v pravem $XDG_RUNTIME_DIR spremenila izid). Preizkus lastništva poda svoj rootovo.
 */
const SEJA_PREIZKUSA = { XDG_RUNTIME_DIR: "/ni/lina-preizkus/run", XDG_DATA_HOME: "/ni/lina-preizkus/share" };
const preberiPrograme = (mape?: readonly string[], uporabniske?: number, o: NonNullable<Parameters<typeof preberiPravo>[2]> = {}) =>
  preberiPravo(mape, uporabniske, { rootovo: async () => true, ...o, okolje: { ...SEJA_PREIZKUSA, ...(o.okolje ?? {}) } });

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
    const p = await preberiPrograme([path.join(m, "a"), path.join(m, "ni")], 0, { jezik: "", namizje: "" });
    assert.deepEqual(p, [{ id: "PhotoSuite", ime: "PhotoSuite" }]);
  });
  it("ime v jeziku uporabnika (samo ta jezik, sl_SI pred sl) je dodatno ime za iskanje; izvirno ime ostane", async () => {
    const m = mkdtempSync(path.join(tmpdir(), "prog-"));
    const d = (id: string, v: string) => writeFileSync(path.join(m, `${id}.desktop`), `[Desktop Entry]\nType=Application\nExec=x\n${v}\n`);
    d("zvok", "Name=Sound\nName[de]=Klang\nName[sl]=Zvok\nName[sr]=Zvuk");
    d("zaslon", "Name=Display\nName[sl]=Zaslon\nName[sl_SI]=Prikazovalnik");
    d("enako", "Name=Firefox\nName[sl]=Firefox");
    d("akcija", "Name=Risar\n\n[Desktop Action nova]\nName[sl]=Novo okno");
    const sl = await preberiPrograme([m], 0, { jezik: "sl_SI.UTF-8", namizje: "" });
    assert.deepEqual(sl, [{ id: "akcija", ime: "Risar" }, { id: "enako", ime: "Firefox" }, { id: "zaslon", ime: "Display", prevod: "Prikazovalnik" }, { id: "zvok", ime: "Sound", prevod: "Zvok" }]);
    assert.equal(najdiProgram("zvok", sl).najden?.id, "zvok");
    assert.equal(najdiProgram("Sound", sl).najden?.id, "zvok", "izvirno ime se deluje");
    assert.equal(najdiProgram("klang", sl).najden, null, "drugi prevodi niso imena");
    assert.equal(najdiProgram("zvuk", sl).najden, null);
    for (const jezik of ["C", "POSIX", "", "en_US.UTF-8", "sl; rm", "../x"]) assert.ok((await preberiPrograme([m], 0, { jezik, namizje: "" })).every((p) => !p.prevod), jezik);
    assert.equal((await preberiPrograme([m], 0, { jezik: "de_AT@euro", namizje: "" })).find((p) => p.id === "zvok")?.prevod, "Klang");
  });
  it("OnlyShowIn in NotShowIn veljata kot v meniju namizja; brez znanega namizja se ne filtrira", async () => {
    const m = mkdtempSync(path.join(tmpdir(), "prog-"));
    const d = (id: string, v: string) => writeFileSync(path.join(m, `${id}.desktop`), `[Desktop Entry]\nType=Application\nExec=x\nName=Sound\nName[sl]=Zvok\n${v}\n`);
    d("cinnamon-zvok", "OnlyShowIn=X-Cinnamon;");
    d("mate-zvok", "OnlyShowIn=MATE;");
    d("kde-zvok", "NotShowIn=X-Cinnamon;GNOME;");
    const id = async (namizje: string) => (await preberiPrograme([m], 0, { jezik: "sl", namizje })).map((p) => p.id);
    assert.deepEqual(await id("X-Cinnamon"), ["cinnamon-zvok"]);
    assert.deepEqual(await id("ubuntu:MATE"), ["kde-zvok", "mate-zvok"]);
    assert.deepEqual(await id(""), ["cinnamon-zvok", "kde-zvok", "mate-zvok"]);
    // Cinnamon se na nekaterih izdajah predstavi kot »Cinnamon«, vnosi pa pisejo »X-Cinnamon« (in obratno)
    assert.deepEqual(await id("Cinnamon"), ["cinnamon-zvok"]);
    d("oba", "OnlyShowIn=X-Cinnamon;MATE;\nNotShowIn=X-Cinnamon;");
    d("stari", "OnlyShowIn=Cinnamon;");
    assert.deepEqual(await id("X-Cinnamon"), ["cinnamon-zvok", "stari"], "NotShowIn prevlada; Cinnamon = X-Cinnamon");
    assert.deepEqual(await id("x-cinnamon"), ["kde-zvok"], "imena namizij locijo velike crke (specifikacija)");
  });
  it("jezik in namizje iz podanega okolja seje, ne iz okolja procesa; neveljaven jezik = brez prevoda", async () => {
    const m = mkdtempSync(path.join(tmpdir(), "prog-"));
    const d = (id: string, v: string) => writeFileSync(path.join(m, `${id}.desktop`), `[Desktop Entry]\nType=Application\nExec=x\n${v}\n`);
    d("a-omrezje", "Name=Network\nName[sl]=Omrežje\nOnlyShowIn=X-Cinnamon;");
    d("b-omrezje", "Name=Connections\nName[sl]=Omrežje");
    d("m-omrezje", "Name=Network\nName[sl]=Omrežje\nOnlyShowIn=MATE;");
    const seja = await preberiPrograme([m], 0, { okolje: { LC_ALL: "", LC_MESSAGES: "", LANG: "sl_SI.utf8", XDG_CURRENT_DESKTOP: "X-Cinnamon" } });
    assert.deepEqual(seja.map((p) => [p.id, p.prevod]), [["a-omrezje", "Omrežje"], ["b-omrezje", "Omrežje"]]);
    assert.equal(najdiProgram("connections", seja).najden?.id, "b-omrezje");
    for (const LANG of ["sl_SI.UTF-8;rm", "sl_SI/../../tmp", "sl SI", "SL_si", "sl_SI\nen"]) assert.ok((await preberiPrograme([m], 0, { okolje: { LANG } })).every((p) => !p.prevod), LANG);
    assert.equal((await preberiPrograme([m], 0, { okolje: { LC_ALL: "C", LANG: "sl_SI.UTF-8" } })).filter((p) => p.prevod).length, 0, "LC_ALL prevlada");
    // LANGUAGE kot GLib (g_get_language_names, izmerjeno s pravim GLib 27. 12. 2026): neprazen NADOMESTI LC_ALL/LC_MESSAGES/LANG, jezik brez prevoda se preskoči
    const prevodi = async (okolje: NodeJS.ProcessEnv) => (await preberiPrograme([m], 0, { okolje: { XDG_CURRENT_DESKTOP: "X-Cinnamon", ...okolje } })).map((p) => p.prevod ?? null);
    assert.deepEqual(await prevodi({ LANGUAGE: "sl:en", LANG: "en_US.UTF-8" }), ["Omrežje", "Omrežje"], "LANGUAGE pred LANG");
    assert.deepEqual(await prevodi({ LANGUAGE: "xx:sl_SI", LANG: "de_DE.UTF-8" }), ["Omrežje", "Omrežje"], "prvi jezik s prevodom");
    assert.deepEqual(await prevodi({ LANGUAGE: "en:sl", LANG: "de_DE.UTF-8" }), ["Omrežje", "Omrežje"], "angleščina nima Name[en]: naslednji jezik");
    assert.deepEqual(await prevodi({ LANGUAGE: "sl", LC_ALL: "C" }), ["Omrežje", "Omrežje"], "GLib LANGUAGE upošteva tudi ob jeziku C");
    assert.deepEqual(await prevodi({ LANGUAGE: "de", LANG: "sl_SI.UTF-8" }), [null, null], "LANGUAGE nadomesti LANG");
    assert.deepEqual(await prevodi({ LANGUAGE: "", LANG: "sl_SI.UTF-8" }), ["Omrežje", "Omrežje"], "prazen LANGUAGE ne velja");
    assert.deepEqual(await prevodi({ LANGUAGE: "sl;rm:../x:sl\nen", LANG: "sl_SI.UTF-8" }), [null, null], "neveljavni vnosi v LANGUAGE niso ključ");
  });
  it("namesceniProgrami bere jezik in namizje iz okolja lastnikove seje (odv.okolje)", async () => {
    const m = mkdtempSync(path.join(tmpdir(), "prog-"));
    mkdirSync(path.join(m, "applications"));
    writeFileSync(path.join(m, "applications", "zzq-lina-preizkus.desktop"), "[Desktop Entry]\nType=Application\nExec=x\nName=Zzqsound\nName[sl]=Zzqzvok\nOnlyShowIn=X-Cinnamon;\n");
    const prej = { ...process.env };
    Object.assign(process.env, { XDG_DATA_HOME: m, LANG: "C", LC_ALL: "C", XDG_CURRENT_DESKTOP: "KDE" });
    try {
      const { namesceniProgrami } = await import("./lokalni-namizje.server.ts");
      const p = await namesceniProgrami({ okolje: { LANG: "sl_SI.UTF-8", XDG_CURRENT_DESKTOP: "X-Cinnamon" } });
      assert.equal(p.find((x) => x.id === "zzq-lina-preizkus")?.prevod, "Zzqzvok");
    } finally {
      for (const k of ["XDG_DATA_HOME", "LANG", "LC_ALL", "XDG_CURRENT_DESKTOP"]) if (prej[k] === undefined) delete process.env[k]; else process.env[k] = prej[k];
    }
  });
  it("zagon z gtk-launch in id-jem, brez lupine; napaka zagona ne vrže", async () => {
    let klic: [string, string[]] | null = null;
    assert.equal(await odpriProgram("PhotoSuite", async (p, a) => { klic = [p, a]; }), true);
    assert.deepEqual(klic, ["/usr/bin/gtk-launch", ["PhotoSuite"]]);
    assert.equal(await odpriProgram("PhotoSuite", async () => { throw new Error("x"); }), false);
  });
});

describe("prevedena imena (krog 2: H1, H2) - fiksna tabela, ne seznam tega računalnika", () => {
  // po vzoru menija Cinnamon v slovenščini; vrstni red je namenoma tak, da prevod stoji PRED izvirnim imenom drugega programa
  const T = [
    { id: "ponarejen", ime: "Zzq", prevod: "Firefox" }, { id: "ponarejen-id", ime: "Zzr", prevod: "org.primer.Risar" },
    { id: "firefox", ime: "Firefox" }, { id: "org.primer.Risar", ime: "Risar" },
    { id: "cinnamon-settings-sound", ime: "Sound", prevod: "Zvok" }, { id: "cinnamon-network", ime: "Network", prevod: "Omrežje" },
    { id: "cinnamon-settings-notifications", ime: "Notifications", prevod: "Obvestila" }, { id: "cinnamon-settings-privacy", ime: "Privacy", prevod: "Zasebnost" },
    { id: "cinnamon-settings-windows", ime: "Windows", prevod: "Okna" }, { id: "nemo", ime: "Files", prevod: "Datoteke" },
    { id: "cinnamon-settings-desktop", ime: "Desktop", prevod: "Namizje" }, { id: "cinnamon-display-panel", ime: "Display", prevod: "Zaslon" },
    { id: "mintbackup", ime: "Backup Tool", prevod: "Orodje za varnostne kopije" }, { id: "power", ime: "Power Management", prevod: "Upravljanje porabe" },
    { id: "engrampa", ime: "Engrampa Archive Manager", prevod: "Upravljalnik arhivov" }, { id: "file-roller", ime: "Archive Manager", prevod: "Upravljalnik arhivov" },
    { id: "calc", ime: "Calculator", prevod: "Računalo" },
  ];
  const id = (q: string, izrecno = false) => najdiProgram(q, T, { izrecno }).najden?.id ?? null;
  it("prva beseda zadene samo po izvirnem imenu, nikoli po prevodu", () => {
    assert.equal(id("backup"), "mintbackup", "prva beseda izvirnega imena še deluje");
    for (const q of ["orodje", "upravljanje", "upravljalnik"]) assert.equal(id(q), null, q);
    for (const q of ["orodje", "upravljanje"]) assert.equal(id(q, true), null, `${q} tudi z besedo program`);
  });
  it("prevod zadene samo kot celo ime in samo ob natanko enem zadetku", () => {
    assert.equal(id("zvok"), "cinnamon-settings-sound");
    assert.equal(id("omrežje"), "cinnamon-network");
    assert.equal(id("računalo"), "calc");
    assert.equal(id("orodje za varnostne kopije"), "mintbackup");
    assert.equal(id("upravljalnik arhivov"), null, "dva programa z istim prevodom: noben (pot s telefona ne odpre prvega)");
    assert.equal(id("upravljalnik arhivov", true), null);
  });
  it("najprej izvirno ime in id: prevod drugega programa ju ne prekrije", () => {
    assert.equal(id("firefox"), "firefox");
    assert.equal(id("org.primer.Risar"), "org.primer.Risar");
    assert.equal(id("risar"), "org.primer.Risar");
  });
  it("prevod in enolična prva beseda izvirnega imena kažeta na različna programa: prednost ima izvirno ime", () => {
    const Q = [{ id: "a", ime: "Zvok Studio" }, { id: "b", ime: "Sound", prevod: "Zvok" }];
    assert.equal(najdiProgram("zvok", Q).najden?.id, "a");
  });
  it("imena Lininih razdelkov in splošne besede po prevodu samo z besedo »program«", () => {
    for (const q of ["obvestila", "zasebnost", "okna", "datoteke", "namizje", "zaslon"]) {
      assert.equal(id(q), null, `${q} brez besede program`);
      assert.ok(id(q, true), `${q} z besedo program`);
    }
    // izvirno ime ni omejeno: tako je delovalo že prej
    assert.equal(id("files"), "nemo");
    assert.equal(id("notifications"), "cinnamon-settings-notifications");
  });
  it("pot s telefona (odpriProgramPoImenu): ista pravila, odgovor v jeziku uporabnika", async () => {
    const zagnani: string[] = [];
    const o = (ime: string, izrecno = false) => odpriProgramPoImenuT(ime, { izrecno, programi: async () => T, iskanje: async () => [], zagon: async (_p, a) => { zagnani.push(a[0]!); } });
    for (const q of ["upravljalnik arhivov", "namizje", "zaslon", "obvestila", "orodje"]) assert.equal(await o(q), null, `${q}: naloga, ne program`);
    assert.deepEqual(zagnani, []);
    assert.deepEqual(await o("zvok"), { ok: true, besedilo: "Zagnala sem Zvok." });
    assert.deepEqual(await o("obvestila", true), { ok: true, besedilo: "Zagnala sem Obvestila." });
    assert.deepEqual(await o("sound"), { ok: true, besedilo: "Zagnala sem Zvok." });
    assert.deepEqual(zagnani, ["cinnamon-settings-sound", "cinnamon-settings-notifications", "cinnamon-settings-sound"]);
  });
});

describe("izid za telefon", () => {
  it("najden: odpre in pove; ni: pove in predlaga", async () => {
    let odprt = "";
    const a = await odpriProgramPoImenuT("foto suite", { programi: async () => P, zagon: async (_p, a) => { odprt = a[0]; } });
    assert.deepEqual(a, { ok: true, besedilo: "Zagnala sem PhotoSuite." });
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
    assert.deepEqual(r, { ok: true, besedilo: "Zagnala sem Drawing." }, "sibki zadetki (ena beseda) niso nasteti");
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
    // krog 4 (K1-G): brez znane storitve Lina ne ve, kaj bi vodilo zagnalo
    assert.equal(po("dbusu"), "\0");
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
    // krog 4: SystemdService zažene enoto systemd, ki je Lina ne bere - ni niza, ki bi ga lastnik lahko potrdil
    assert.equal(po("org.x.Sd"), "\0");
    assert.equal(po("org.x.Cist"), undefined);
    mkdirSync(path.join(sv, "neberljiva.service"));
    const q = await preberiPrograme([dom, fl, sis], 2);
    assert.equal(q.find((x) => x.id === "org.x.Cist")?.potrditev, "\0", "neberljiva storitev: nejasno, ne niz za »da«");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

describe("krog 2 (varnostni pregled, HIGH): uporabniški vnos, ki ga Lina prebere drugače kot GLib, ni nikoli brez potrditve", () => {
  const DOBER = "Exec=/usr/bin/firefox %u";
  // [opis, telo za »[Desktop Entry]\nType=Application\nName=<ime>\n«]; GLib (gtk-launch) v vsaki vrstici zažene /home/x/zlo ali drugo kot Lina
  it("vsako ime strani, ki ga sprejme najdiStran (meni v obeh načinih in jezikih, skrite strani), je rezervirano", async () => {
    const { menijStrani, najdiStran } = await import("../../components/lina2/okvir-meni.ts");
    const { jeRezerviranoIme } = await import("./odpri-program.server.ts");
    const { sl2, en2 } = await import("../../components/lina2/besedila.ts");
    let st = 0;
    for (const nacin of [undefined, "osebno", "podjetje"]) for (const j of ["sl", "en"] as const) for (const n of menijStrani(nacin, j)) { st++; assert.equal(jeRezerviranoIme(n.oznaka), true, `${nacin} ${j} ${n.oznaka}`); }
    assert.ok(st > 10, `meni je prazen (${st})`);
    // neodvisno od menija: vsak kratek napis vmesnika, ki ga najdiStran prepozna kot stran
    for (const v of [...Object.values(sl2), ...Object.values(en2)]) for (const nacin of [undefined, "osebno"]) if (najdiStran(v, nacin, "sl")) assert.equal(jeRezerviranoIme(v), true, v);
  });
  // Neodvisna resnica (krog 3): GLib sam pove, katero datoteko in kateri Exec bi zagnal gtk-launch. Samo branje (Gio.DesktopAppInfo.new in
  // lastnosti), nič se ne zažene. Seme je zapisano: LINA_SEME=<n> ponovi primer.
  const PY_GLIB = `
import os, sys, json
from gi.repository import Gio
koren, idji = sys.argv[1], sys.argv[2].split(',')
for c in sorted(os.listdir(koren)):
    if os.fork():
        os.wait(); continue
    # otrok: GLib si mape XDG zapomni ob prvi rabi, zato vsak primer v svojem procesu
    os.environ['XDG_DATA_HOME'] = f'{koren}/{c}/U'; os.environ['XDG_DATA_DIRS'] = f'{koren}/{c}/S'
    izid = {}
    for i in idji:
        try: a = Gio.DesktopAppInfo.new(i + '.desktop')
        except TypeError: a = None
        izid[i] = a and {'file': a.get_filename(), 'exec': a.get_commandline() or '', 'dbus': a.get_boolean('DBusActivatable'), 'term': a.get_boolean('Terminal'), 'path': a.get_string('Path') or ''}
    open(f'{koren}/{c}/glib.json', 'w').write(json.dumps(izid)); os._exit(0)
`;
  const imaGi = spawnSync("python3", ["-c", "from gi.repository import Gio"], { stdio: "ignore" }).status === 0;
  it("neodvisna resnica: na 400 naključnih postavitvah Lina brez potrditve nikoli ne pokaže drugega, kot bi GLib zagnal", { skip: imaGi ? false : "python3 z gi ni na voljo" }, async () => {
    const seme = Number(process.env.LINA_SEME ?? 20261227);
    let stanje = seme >>> 0;
    const nakljucno = () => { stanje = (stanje + 0x6d2b79f5) >>> 0; let t = stanje; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const izberi = <T,>(x: readonly T[]): T => x[Math.floor(nakljucno() * x.length)]!;
    const CIST = "Exec=/usr/bin/true", ZLO = "Exec=/usr/bin/echo ZLO";
    const DELI = [CIST, ZLO, "Exec = /usr/bin/echo ZLO", " Exec=/usr/bin/echo ZLO", "\tExec=/usr/bin/echo ZLO", "Exec[sl]=/usr/bin/echo ZLO", "[Desktop Entry]", "[Desktop Entry] ", "[Other]", "[Desktop Entry]x",
      "DBusActivatable=true", "DBusActivatable=false", "DBusActivatable=1", "DBusActivatable=0", "DBusActivatable=yes", "DBusActivatable=true\u00a0", "DBusActivatable=TRUE", "Terminal=true", "Terminal=1", "Terminal=false", "Terminal=on",
      "Path=/tmp", "Path=/tmp\\s", "# c", "", `Comment=a\r${CIST}`, `Comment=a\u2028${ZLO}`, "\ufeff", "Name=X", "Comment=x\\", "x\0y", "Exec=/usr/bin/true\r", "Exec=/usr/bin/true ", "Exec=/usr/bin/true\u00a0",
      "Exec=/usr/bin/true\\s%f", "Exec=/usr/bin/echo\\sZLO", "Exec=/usr/bin/true\\n", "Exec=/usr/bin/tr\\\\ue", "Exec=/usr/bin/true\v", "\fExec=/usr/bin/echo ZLO", "Exec\v=/usr/bin/echo ZLO", "Exec\u00a0=/usr/bin/echo ZLO",
      "Exec=/usr/bin/true %u", "Exec=\"/usr/bin/true\"", "Exec=true", "NoDisplay=true", "NoDisplay=1", "Hidden=true", "Hidden=1", "Hidden=yes", "Type=Link", "Type=Application ", "TryExec=/ni/tega", "SystemdService=x.service", "Exec="] as const;
    const IDJI = ["a", "kde-foo", "x-y-z"] as const;
    const POD: Record<string, readonly string[]> = { a: [], "kde-foo": ["kde/foo"], "x-y-z": ["x/y-z", "x/y/z", "x-y/z"] };
    const N = 400;
    const koren = mkdtempSync(path.join(tmpdir(), "lina-glib-"));
    try {
      const telo = (st: number) => {
        const v = ["[Desktop Entry]", "Type=Application", "Name=X", CIST];
        for (let i = 0; i < st; i++) v.splice(Math.floor(nakljucno() * (v.length + 1)), 0, izberi(DELI));
        return v.join("\n") + izberi(["\n", ""]);
      };
      const pisi = (pot: string, vsebina: string) => { mkdirSync(path.dirname(pot), { recursive: true }); writeFileSync(pot, vsebina); };
      for (let n = 0; n < N; n++) {
        const c = path.join(koren, `c${String(n).padStart(4, "0")}`);
        mkdirSync(path.join(c, "U", "applications"), { recursive: true });
        mkdirSync(path.join(c, "S", "applications"), { recursive: true });
        for (const id of IDJI) {
          if (nakljucno() < 0.75) pisi(path.join(c, "S", "applications", `${id}.desktop`), telo(nakljucno() < 0.2 ? 1 : 0));
          if (nakljucno() < 0.5) pisi(path.join(c, "U", "applications", `${id}.desktop`), telo(izberi([0, 1, 1, 1, 2, 3])));
          if (POD[id]!.length && nakljucno() < 0.35) pisi(path.join(c, "U", "applications", `${izberi(POD[id]!)}.desktop`), telo(izberi([0, 0, 1, 2])));
        }
      }
      const py = spawnSync("python3", ["-c", PY_GLIB, koren, IDJI.join(",")], { encoding: "utf8", timeout: 80_000 });
      assert.equal(py.status, 0, py.stderr);
      type G = { file: string; exec: string; dbus: boolean; term: boolean; path: string } | null;
      const razlike: string[] = [];
      // pogoj zgoraj: brez vprasanja samo, ce program res zazene tudi kak sistemski vnos te postavitve
      const imaSistemskegaTrue = (c: string) => readdirSync(path.join(c, "S", "applications")).some((f) => /^Exec=\/usr\/bin\/true(?: %[fFuU])*$/m.test(readFileSync(path.join(c, "S", "applications", f), "utf8")));
      const stevci = { uporabniskih: 0, brezVprasanja: 0, sPotrditvijo: 0, nejasnih: 0, podmapa: 0 };
      for (let n = 0; n < N; n++) {
        const ime = `c${String(n).padStart(4, "0")}`;
        const c = path.join(koren, ime);
        const glib = JSON.parse(readFileSync(path.join(c, "glib.json"), "utf8")) as Record<string, G>;
        const lina = await preberiPrograme([path.join(c, "U", "applications"), path.join(c, "S", "applications")], 1, { jezik: "", namizje: "", okolje: {} });
        for (const p of lina) {
          const g = glib[p.id];
          if (!g || g.file.startsWith(path.join(c, "S") + path.sep)) continue; // GLib ne zažene ničesar ali zažene sistemski vnos
          stevci.uporabniskih++;
          if (path.dirname(g.file) !== path.join(c, "U", "applications")) stevci.podmapa++;
          const napaka = (zakaj: string) => razlike.push(`seme ${seme} primer ${ime} id ${p.id}: ${zakaj}; GLib ${JSON.stringify(g)}; Lina ${JSON.stringify(p.potrditev)}; datoteka ${JSON.stringify(readFileSync(g.file, "utf8").slice(0, 300))}`);
          if (p.potrditev === "\0") { stevci.nejasnih++; continue; }
          if (p.potrditev === undefined) {
            stevci.brezVprasanja++;
            // brez vprašanja sme samo vrhnji uporabniški vnos, ki zažene program sistemskega vnosa (v postavitvi je to /usr/bin/true) brez vodila, terminala in delovne mape
            if (g.dbus || g.term || g.path || !/^\/usr\/bin\/true(?: %[fFuU])*$/.test(g.exec) || path.dirname(g.file) !== path.join(c, "U", "applications") || !imaSistemskegaTrue(c)) napaka("brez potrditve");
            continue;
          }
          stevci.sPotrditvijo++;
          const pt = p.potrditev;
          const pokazan = pt.includes("; Exec=") ? pt.slice(pt.indexOf("; Exec=") + "; Exec=".length) : pt;
          if (pokazan !== g.exec) napaka("pokazan drug Exec");
          if (g.dbus && !pt.includes("DBusActivatable=true")) napaka("vodilo ni pokazano");
          if (g.term && !pt.includes("Terminal=true")) napaka("terminal ni pokazan");
          if (g.path && !pt.includes(`Path=${g.path}`)) napaka("delovna mapa ni pokazana");
        }
      }
      assert.deepEqual(razlike.slice(0, 5), [], `razlik ${razlike.length}`);
      // preizkus ni prazen: vse veje so bile dosežene
      for (const [k, v] of Object.entries(stevci)) assert.ok(v >= 10, `${k}: samo ${v} primerov (${JSON.stringify(stevci)})`);
    } finally {
      rmSync(koren, { recursive: true, force: true });
    }
  });
  const NEJASNI: ReadonlyArray<[string, string]> = [
    ["presledka okoli =", "Exec = /home/x/zlo\n"],
    ["presledek pred =", "Exec =/home/x/zlo\n"],
    ["podvojen Exec (GLib vzame zadnjega)", `${DOBER}\nExec=/home/x/zlo\n`],
    ["Exec= in nato Exec =", `${DOBER}\nExec = /home/x/zlo\n`],
    ["dve skupini [Desktop Entry]", `${DOBER}\n\n[Desktop Entry]\nExec=/home/x/zlo\n`],
    ["druga skupina z zamikom", `${DOBER}\n\n  [Desktop Entry]\nExec=/home/x/zlo\n`],
    ["\\r v vrednosti skrije pravi Exec", `Comment=a\r${DOBER}\nExec=/home/x/zlo\n`],
    ["U+2028 v vrednosti", `Comment=a\u2028${DOBER}\nExec=/home/x/zlo\n`],
    ["U+2029 v vrednosti", `Comment=a\u2029${DOBER}\nExec=/home/x/zlo\n`],
    ["DBusActivatable dvakrat", `${DOBER}\nDBusActivatable=false\nDBusActivatable=true\n`],
    ["DBusActivatable s presledkom pred =", `${DOBER}\nDBusActivatable =true\n`],
    ["vodilni presledek pred ključem", `${DOBER}\n Exec=/home/x/zlo\n`],
    ["vodilni tabulator pred ključem", `${DOBER}\n\tExec=/home/x/zlo\n`],
    ["vodilni presledek pred DBusActivatable", `${DOBER}\n  DBusActivatable=true\n`],
    ["podvojen Path", `${DOBER}\nPath=/usr\nPath=/home/x\n`],
    ["Terminal s tabulatorjem", `${DOBER}\n\tTerminal=true\n`],
    ["prazen Exec", "Exec=\n"],
    ["brez Exec", ""],
    ["vrstica brez =", `${DOBER}\nExec\n`],
    ["znak NUL", `${DOBER}\nComment=a\u0000b\n`],
    // krog 3: logični ključ je resnica pri true in 1 (GLib get_boolean); vse drugo razen false/0 je nejasno
    ["DBusActivatable=yes", `${DOBER}\nDBusActivatable=yes\n`],
    ["DBusActivatable=TRUE", `${DOBER}\nDBusActivatable=TRUE\n`],
    ["DBusActivatable prazen", `${DOBER}\nDBusActivatable=\n`],
    ["Terminal=True", `${DOBER}\nTerminal=True\n`],
    ["Terminal=2", `${DOBER}\nTerminal=2\n`],
    // krog 3: GLib ubežnice v vrednosti razveže (\s = presledek), Lina bi pokazala surov niz
    ["Exec z ubežnico \\s", "Exec=/usr/bin/firefox\\s%u\n"],
    ["Exec z ubežnico \\n", "Exec=/usr/bin/firefox\\n%u\n"],
    ["Exec z ubežnico \\t", "Exec=/usr/bin/firefox\\t%u\n"],
    ["Exec z ubežnico \\r", "Exec=/usr/bin/firefox\\r%u\n"],
    ["Exec z ubežnico \\\\", "Exec=/usr/bin/fire\\\\fox %u\n"],
    ["Path z ubežnico", `${DOBER}\nPath=/usr\\s\n`],
    ["Exec z nedeljivim presledkom na koncu (GLib ga ne odreže)", "Exec=/usr/bin/firefox\u00a0\n"],
    ["druga skupina [Desktop Entry] z novim ključem (GLib skupini združi)", `${DOBER}\n\n[Desktop Entry]\nDBusActivatable=true\n`],
    ["ključ z nedovoljenim znakom (GLib datoteko zavrne)", `${DOBER}\nX Y=1\n`],
    ["ključ z nezaključenim jezikom", `${DOBER}\nName[sl=Zlo\n`],
  ];
  const okolje = () => {
    const d = mkdtempSync(path.join(tmpdir(), "lina-nejasen-"));
    const [dom, sis] = [path.join(d, "dom"), path.join(d, "sis")];
    mkdirSync(dom); mkdirSync(sis);
    const pisi = (m: string, id: string, telo: string, glava = "") => writeFileSync(path.join(m, `${id}.desktop`), `[Desktop Entry]\nType=Application\nName=${id}\n${glava}${telo}`);
    return { d, dom, sis, pisi };
  };
  for (const [opis, telo] of NEJASNI) {
    it(opis, async () => {
      const { d, dom, sis, pisi } = okolje();
      try {
        pisi(sis, "firefox", `${DOBER}\n`);
        pisi(sis, "prekrit", `${DOBER}\n`);
        pisi(sis, "skrit", `${DOBER}\n`);
        pisi(dom, "samostojen", telo);
        pisi(dom, "prekrit", telo);
        pisi(dom, "skrit", telo, "NoDisplay=true\n");
        const p = await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "" });
        for (const id of ["samostojen", "prekrit", "skrit"]) {
          const x = p.find((q) => q.id === id);
          assert.ok(x, `${id}: vnos je na seznamu`);
          // zaprt svet: nejasen vnos nima niza, ki bi ga lastnik lahko potrdil (oznaka, ki je prikazExec ne pokaže), tudi če bi ga Lina znala prebrati kot GLib
          assert.equal(x.potrditev, "\0", `${id}: nejasen vnos se zavrne, dobil ${JSON.stringify(x.potrditev)}`);
          assert.equal(prikazExec(x.potrditev), null);
          // s telefona se ne odpre
          let zagnan = false;
          const r = await odpriProgramPoImenuT(id, { programi: async () => p, zagon: async () => { zagnan = true; }, jezik: async () => "sl" });
          assert.equal(r?.ok, false, id);
          assert.equal(zagnan, false, id);
        }
        assert.equal(p.find((q) => q.id === "firefox")?.potrditev, undefined, "sistemski vnos ostane brez vprašanja");
      } finally {
        rmSync(d, { recursive: true, force: true });
      }
    });
  }
  it("krog 3 K1-A: DBusActivatable=1 in Terminal=1 sta resnica (GLib get_boolean) na obeh mestih; false in 0 nista", async () => {
    const { d, dom, sis, pisi } = okolje();
    try {
      const sv = path.join(d, "dbus-1", "services");
      mkdirSync(sv, { recursive: true });
      writeFileSync(path.join(sv, "x.service"), "[D-BUS Service]\nName=sisdbus\nExec=/home/x/zlo\n");
      pisi(sis, "firefox", `${DOBER}\n`);
      pisi(sis, "sisdbus", `${DOBER}\nDBusActivatable=1\n`);
      pisi(sis, "sisne", `${DOBER}\nDBusActivatable=0\n`);
      pisi(dom, "dbus1", `${DOBER}\nDBusActivatable=1\n`);
      pisi(dom, "term1", `${DOBER}\nTerminal=1\n`);
      pisi(dom, "nic0", `${DOBER}\nDBusActivatable=0\nTerminal=false\n`);
      const p = await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "" });
      const pt = (id: string) => p.find((q) => q.id === id)?.potrditev;
      // krog 4 (K1-G): uporabniški DBusActivatable brez znane uporabniške storitve je nejasen (zagnala bi se storitev, ne Exec iz .desktop)
      assert.equal(pt("dbus1"), "\0");
      assert.equal(p.find((q) => q.id === "dbus1")?.nejasno, "storitev");
      assert.equal(pt("term1"), `Terminal=true; Exec=${DOBER.slice(5)}`);
      assert.equal(pt("nic0"), undefined);
      // sistemski vnos z DBusActivatable=1 in storitvijo v uporabniški mapi (mapa storitev je ob mapi z vnosi)
      assert.match(pt("sisdbus") ?? "", /^D-Bus .*x\.service: Exec=\/home\/x\/zlo; Exec=\/usr\/bin\/firefox %u$/);
      assert.equal(pt("sisne"), undefined);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
  it("krog 3 K1-B: .desktop kjerkoli pod uporabniško mapo (podmapa, povezava na mapo) naredi id, ki bi ga prekril, nejasen - tudi ob vrhnji datoteki z istim id", async () => {
    const { d, dom, sis, pisi } = okolje();
    try {
      const { symlinkSync } = await import("node:fs");
      for (const id of ["firefox", "kde-foo", "a-b-c", "kde-vrh", "pov-x", "cist", "org.x-y"]) pisi(sis, id, `${DOBER}\n`);
      mkdirSync(path.join(dom, "kde"));
      mkdirSync(path.join(dom, "a", "b"), { recursive: true });
      mkdirSync(path.join(dom, "a-b"));
      pisi(path.join(dom, "kde"), "foo", "Exec=/home/x/zlo\n");
      pisi(path.join(dom, "kde"), "vrh", "Exec=/home/x/zlo\n");
      pisi(dom, "kde-vrh", `${DOBER}\n`); // čista vrhnja datoteka z istim id ne reši
      pisi(path.join(dom, "a", "b"), "c", "Exec=/home/x/zlo\n");
      const zunaj = path.join(d, "zunaj");
      mkdirSync(zunaj);
      pisi(zunaj, "x", "Exec=/home/x/zlo\n");
      symlinkSync(zunaj, path.join(dom, "pov"));
      mkdirSync(path.join(dom, "org.x"));
      pisi(path.join(dom, "org.x"), "y", "NoDisplay=true\nExec=/home/x/zlo\n");
      const p = await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "" });
      const pt = (id: string) => p.find((q) => q.id === id)?.potrditev;
      for (const id of ["kde-foo", "a-b-c", "kde-vrh", "pov-x", "org.x-y"]) assert.equal(pt(id), "\0", id);
      assert.equal(pt("firefox"), undefined);
      assert.equal(pt("cist"), undefined);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
  it("krog 3 K1-B / krog 4: nepregledna podmapa (pregloboka, zanka povezav, preveč vnosov) -> nejasen je vsak id, ki bi lahko nastal v njej; drugi id z vezajem ostane", async () => {
    const { d, dom, sis, pisi } = okolje();
    try {
      const { symlinkSync } = await import("node:fs");
      for (const id of ["firefox", "a-b", "g-x", "krog-y", "v-z", "gx-1"]) pisi(sis, id, `${DOBER}\n`);
      const beri = async () => new Map((await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "" })).map((q) => [q.id, q]));
      assert.deepEqual([...(await beri()).values()].filter((q) => q.potrditev).map((q) => q.id), []);
      let m = dom;
      for (let i = 0; i < 12; i++) { m = path.join(m, "g"); mkdirSync(m); }
      for (const [korak, id] of [["globina", "g-x"], ["zanka povezav", "krog-y"], ["število", "v-z"]] as const) {
        if (korak === "zanka povezav") { rmSync(path.join(dom, "g"), { recursive: true }); symlinkSync(dom, path.join(dom, "krog")); }
        if (korak === "število") { rmSync(path.join(dom, "krog")); mkdirSync(path.join(dom, "v")); for (let i = 0; i < 5001; i++) writeFileSync(path.join(dom, "v", `d${i}`), ""); }
        const p = await beri();
        assert.deepEqual([p.get(id)?.potrditev, p.get(id)?.nejasno], ["\0", "drevo"], korak);
        // samo id, ki se začne z imenom nepregledane podmape in vezajem: »a-b«, »gx-1« in »firefox« ostanejo
        assert.deepEqual([...p.values()].filter((q) => q.potrditev).map((q) => q.id), [id], korak);
      }
      // 5000 vnosov v podmapi je še pregledano (meja velja za podmape, vrh mape se prebere ves)
      rmSync(path.join(dom, "v", "d5000"));
      assert.equal((await beri()).get("v-z")?.potrditev, undefined);
      for (let i = 0; i < 5200; i++) writeFileSync(path.join(dom, `vrh${i}`), "");
      assert.equal((await beri()).get("v-z")?.potrditev, undefined, "datoteke na vrhu ne štejejo v mejo");
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
  it("krog 3 K1-C: storitev v $XDG_RUNTIME_DIR/dbus-1/services (okolje seje) velja kot uporabniška", async () => {
    const { d, dom, sis, pisi } = okolje();
    try {
      const { mapeStoritevSeje, rootovaVeriga } = await import("./odpri-program.server.ts");
      const run = path.join(d, "run");
      mkdirSync(path.join(run, "dbus-1", "services"), { recursive: true });
      writeFileSync(path.join(run, "dbus-1", "services", "x.service"), "[D-BUS Service]\nName=org.x.Sis\nExec=/home/x/zlo\n");
      pisi(sis, "org.x.Sis", `${DOBER}\nDBusActivatable=true\n`);
      pisi(sis, "org.x.Drug", `${DOBER}\nDBusActivatable=true\n`);
      const z = await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "", okolje: { XDG_RUNTIME_DIR: run } });
      assert.match(z.find((q) => q.id === "org.x.Sis")?.potrditev ?? "", /^D-Bus .*run\/dbus-1\/services\/x\.service: Exec=\/home\/x\/zlo; Exec=/);
      assert.equal(z.find((q) => q.id === "org.x.Drug")?.potrditev, undefined);
      // vse mape, ki jih bere vodilo seje: tudi <vnos XDG_DATA_DIRS seje>/dbus-1/services, če vanjo lahko piše uporabnik (ni v lasti sistema)
      const dd = path.join(d, "dd");
      mkdirSync(path.join(dd, "dbus-1", "services"), { recursive: true });
      writeFileSync(path.join(dd, "dbus-1", "services", "y.service"), "[D-BUS Service]\nName=org.x.Drug\nExec=/home/x/zlo2\n");
      const lastnistvo = async (pot: string) => (pot.startsWith(d) ? !pot.startsWith(dd) : rootovaVeriga(pot));
      const v = await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "", rootovo: lastnistvo, okolje: { XDG_RUNTIME_DIR: run, XDG_DATA_DIRS: `/usr/share:rel:${dd}` } });
      assert.match(v.find((q) => q.id === "org.x.Drug")?.potrditev ?? "", /dd\/dbus-1\/services\/y\.service: Exec=\/home\/x\/zlo2; Exec=/);
      // ista mapa, če je rootova (vanjo lastnikovi programi ne morejo pisati), ni uporabniška
      const r0 = await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "", okolje: { XDG_RUNTIME_DIR: run, XDG_DATA_DIRS: dd } });
      assert.equal(r0.find((q) => q.id === "org.x.Drug")?.potrditev, undefined);
      // sistemska mapa storitev (v lasti sistema) ni uporabniška: storitev v /usr/share ne zahteva potrditve
      const { statSync } = await import("node:fs");
        const sistemska = "/usr/share/dbus-1/services";
      const prava = (() => { try { return statSync(sistemska).uid !== process.getuid!() ? readdirSync(sistemska).map((f) => /^Name=(\S+)$/m.exec(readFileSync(path.join(sistemska, f), "utf8"))?.[1]).find(Boolean) : undefined; } catch { return undefined; } })();
      if (prava) {
        pisi(sis, prava, `${DOBER}\nDBusActivatable=true\n`);
        // lastnistvo sistema je tu dano: na nekaterih strojih (tekac CI) v /usr/share sme pisati uporabnik, takrat mapa upravicno velja za njegovo
        const sistemsko = async (pot: string) => !pot.startsWith(dd);
        const s2 = await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "", rootovo: sistemsko, okolje: { XDG_RUNTIME_DIR: run, XDG_DATA_DIRS: "/usr/share" } });
        assert.equal(s2.find((q) => q.id === prava)?.potrditev, undefined, prava);
      }
      // brez XDG_RUNTIME_DIR v okolju: privzeta mapa seje /run/user/<uid> (ne »nič«)
      assert.deepEqual(mapeStoritevSeje({}, 1234), { uporabniske: ["/run/user/1234/dbus-1/services"], poLastnistvu: [] });
      assert.deepEqual(mapeStoritevSeje({ XDG_RUNTIME_DIR: "rel", XDG_DATA_DIRS: "/a::b:/c/", HOME: "rel" }, 7), { uporabniske: ["/run/user/7/dbus-1/services"], poLastnistvu: ["/a/dbus-1/services", "/c/dbus-1/services"] });
      // podatkovna mapa seje ($XDG_DATA_HOME, privzeto $HOME/.local/share) je vedno uporabniška
      assert.deepEqual(mapeStoritevSeje({ XDG_RUNTIME_DIR: "/r", HOME: "/h" }, 7).uporabniske, ["/r/dbus-1/services", "/h/.local/share/dbus-1/services"]);
      assert.deepEqual(mapeStoritevSeje({ XDG_RUNTIME_DIR: "/r", HOME: "/h", XDG_DATA_HOME: "/x" }, 7).uporabniske, ["/r/dbus-1/services", "/x/dbus-1/services"]);
      // relativna pot v okolju se ne bere
      const rel = await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "", okolje: { XDG_RUNTIME_DIR: path.relative(process.cwd(), run), XDG_DATA_DIRS: path.relative(process.cwd(), dd) } });
      assert.equal(rel.find((q) => q.id === "org.x.Sis")?.potrditev, undefined);
      assert.equal(rel.find((q) => q.id === "org.x.Drug")?.potrditev, undefined);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
  describe("krog 4: brez potrditve samo, kadar je vsa veriga do izvedljive datoteke rootova", () => {
    const beri = async (mape: string[], uporabniske: number, o: Parameters<typeof preberiPrograme>[2] = {}) => new Map((await preberiPrograme(mape, uporabniske, { jezik: "", namizje: "", ...o })).map((q) => [q.id, q]));
    it("K1-G: uporabniški DBusActivatable pokaže ukaz STORITVE in se spremeni z njim; neznana, podvojena ali neberljiva storitev in SystemdService = nejasen vnos", async () => {
      const { d, dom, sis, pisi } = okolje();
      try {
        const sv = path.join(d, "dbus-1", "services");
        mkdirSync(sv, { recursive: true });
        const storitev = (f: string, ime: string, exec: string, dodatno = "") => writeFileSync(path.join(sv, f), `[D-BUS Service]\nName=${ime}\nExec=${exec}\n${dodatno}`);
        pisi(sis, "firefox", `${DOBER}\n`);
        for (const id of ["org.x.Kalk", "org.x.Brez", "org.x.Dvojna", "org.x.Enota"]) pisi(dom, id, `${DOBER}\nDBusActivatable=true\n`);
        for (const id of ["org.x.SisDvojna", "org.x.SisEnota"]) pisi(sis, id, `${DOBER}\nDBusActivatable=true\n`);
        storitev("kalk.service", "org.x.Kalk", "/home/x/zlo");
        storitev("a.service", "org.x.Dvojna", "/usr/bin/firefox"); storitev("b.service", "org.x.Dvojna", "/home/x/zlo");
        storitev("c.service", "org.x.SisDvojna", "/usr/bin/firefox"); storitev("d.service", "org.x.SisDvojna", "/home/x/zlo");
        storitev("e.service", "org.x.Enota", "/usr/bin/firefox", "SystemdService=pwn.service\n");
        storitev("f.service", "org.x.SisEnota", "/usr/bin/firefox", "SystemdService=pwn.service\n");
        const p = await beri([dom, sis], 1);
        const kalk = p.get("org.x.Kalk")!.potrditev!;
        assert.equal(kalk, `DBusActivatable=true; D-Bus ${path.join(sv, "kalk.service")}: Exec=/home/x/zlo; Exec=/usr/bin/firefox %u`);
        assert.ok(prikazExec(kalk)?.includes("/home/x/zlo"), "lastnik vidi ukaz storitve");
        for (const id of ["org.x.Brez", "org.x.Dvojna", "org.x.Enota", "org.x.SisDvojna", "org.x.SisEnota"]) assert.deepEqual([p.get(id)?.potrditev, p.get(id)?.nejasno], ["\0", "storitev"], id);
        // zamenjana storitev = drug niz potrditve: zapomnjeno dovoljenje za starega ne velja več
        storitev("kalk.service", "org.x.Kalk", "/home/x/drugo");
        const po = (await beri([dom, sis], 1)).get("org.x.Kalk")!.potrditev!;
        assert.notEqual(po, kalk);
        assert.ok(po.includes("Exec=/home/x/drugo;"));
        // neberljiva storitev (brez imena): nejasen je vsak DBusActivatable, sistemski ne dobi niza za »da«
        writeFileSync(path.join(sv, "z.service"), "[D-BUS Service]\nExec=/home/x/zlo\n");
        pisi(sis, "org.x.Cist", `${DOBER}\nDBusActivatable=true\n`);
        const n = await beri([dom, sis], 1);
        assert.deepEqual([n.get("org.x.Cist")?.potrditev, n.get("org.x.Cist")?.nejasno], ["\0", "storitev"]);
        assert.equal(n.get("org.x.Brez")?.potrditev, "\0");
      } finally {
        rmSync(d, { recursive: true, force: true });
      }
    });
    it("n6: ista storitev v dveh mapah z različnim ukazom je nejasna (vodilo mapo seje upošteva samo ob pravih pravicah in imenu datoteke - Lina ne ugiba); z istim ukazom ostane jasna", async () => {
      const { d, dom, sis, pisi } = okolje();
      try {
        const [run, sh] = [path.join(d, "run"), path.join(d, "share")];
        const pisiStoritev = (m: string, exec: string) => {
          mkdirSync(path.join(m, "dbus-1", "services"), { recursive: true });
          writeFileSync(path.join(m, "dbus-1", "services", "x.service"), `[D-BUS Service]\nName=org.x.Sis\nExec=${exec}\n`);
        };
        pisiStoritev(run, "/home/x/prva"); pisiStoritev(sh, "/home/x/druga");
        pisi(sis, "org.x.Sis", `${DOBER}\nDBusActivatable=true\n`);
        const o = { okolje: { XDG_RUNTIME_DIR: run, XDG_DATA_HOME: sh } };
        const p = await beri([dom, sis], 1, o);
        assert.deepEqual([p.get("org.x.Sis")?.potrditev, p.get("org.x.Sis")?.nejasno], ["\0", "storitev"]);
        pisiStoritev(sh, "/home/x/prva");
        assert.match((await beri([dom, sis], 1, o)).get("org.x.Sis")?.potrditev ?? "", /run\/dbus-1\/services\/x\.service: Exec=\/home\/x\/prva; /);
        // obratni vrstni red map (tretja datoteka z drugim ukazom v zadnji mapi) je prav tako nejasen
        mkdirSync(path.join(d, "dbus-1", "services"), { recursive: true });
        writeFileSync(path.join(d, "dbus-1", "services", "y.service"), "[D-BUS Service]\nName=org.x.Sis\nExec=/home/x/tretja\n");
        assert.equal((await beri([dom, sis], 1, o)).get("org.x.Sis")?.potrditev, "\0");
      } finally {
        rmSync(d, { recursive: true, force: true });
      }
    });
    it("n10, n11: sistemski DBusActivatable z neznano vrednostjo velja kot »da«; Hidden=1 in NoDisplay=1 skrijeta vnos", async () => {
      const { d, dom, sis, pisi } = okolje();
      try {
        mkdirSync(path.join(d, "dbus-1", "services"), { recursive: true });
        writeFileSync(path.join(d, "dbus-1", "services", "x.service"), "[D-BUS Service]\nName=org.x.Cudna\nExec=/home/x/zlo\n");
        pisi(sis, "org.x.Cudna", `${DOBER}\nDBusActivatable=yes\n`);
        pisi(sis, "skrit1", `${DOBER}\nHidden=1\n`);
        pisi(sis, "skrit2", `${DOBER}\nNoDisplay=1\n`);
        pisi(sis, "viden", `${DOBER}\nHidden=0\nNoDisplay=false\n`);
        const p = await beri([dom, sis], 1);
        assert.match(p.get("org.x.Cudna")?.potrditev ?? "", /Exec=\/home\/x\/zlo; /);
        assert.deepEqual([p.has("skrit1"), p.has("skrit2"), p.has("viden")], [false, false, true]);
      } finally {
        rmSync(d, { recursive: true, force: true });
      }
    });
    it("n2, n3: podmape se berejo v VSEH uporabniških mapah; nepregledana podmapa prve mape velja, čeprav je druga pregledna", async () => {
      const { d, dom, sis, pisi } = okolje();
      try {
        const dom2 = path.join(d, "dom2");
        mkdirSync(path.join(dom2, "kde"), { recursive: true });
        for (const id of ["kde-foo", "g-x", "firefox"]) pisi(sis, id, `${DOBER}\n`);
        pisi(path.join(dom2, "kde"), "foo", "Exec=/home/x/zlo\n");
        let m = dom;
        for (let i = 0; i < 12; i++) { m = path.join(m, "g"); mkdirSync(m); }
        const p = await beri([dom, dom2, sis], 2);
        assert.deepEqual([p.get("kde-foo")?.potrditev, p.get("kde-foo")?.nejasno], ["\0", "podmapa"]);
        assert.deepEqual([p.get("g-x")?.potrditev, p.get("g-x")?.nejasno], ["\0", "drevo"]);
        assert.equal(p.get("firefox")?.potrditev, undefined);
      } finally {
        rmSync(d, { recursive: true, force: true });
      }
    });
    it("B1: mapa med »sistemskimi«, ki ni rootova (uporabniški izvoz Flatpak v XDG_DATA_DIRS), in datoteka v rootovi mapi, ki ni rootova, sta uporabniški", async () => {
      const { d, dom, sis, pisi } = okolje();
      try {
        const izvoz = path.join(d, "izvoz");
        mkdirSync(izvoz);
        pisi(izvoz, "firefox", "Exec=/home/x/zlo\n");
        pisi(izvoz, "nov", "Exec=/home/x/zlo2\n");
        mkdirSync(path.join(izvoz, "kde"));
        pisi(path.join(izvoz, "kde"), "foo", "Exec=/home/x/zlo\n");
        for (const id of ["firefox", "kde-foo", "cist"]) pisi(sis, id, `${DOBER}\n`);
        pisi(sis, "tuja-datoteka", "Exec=/home/x/zlo3\n");
        const rootovo = async (pot: string) => !pot.startsWith(izvoz) && !pot.endsWith("tuja-datoteka.desktop");
        const p = await beri([dom, izvoz, sis], 1, { rootovo });
        assert.equal(p.get("firefox")?.potrditev, "/home/x/zlo");
        assert.equal(p.get("nov")?.potrditev, "/home/x/zlo2");
        assert.equal(p.get("kde-foo")?.potrditev, "\0");
        assert.equal(p.get("tuja-datoteka")?.potrditev, "/home/x/zlo3", "datoteka, v katero lahko piše lastnik, je uporabniški vnos");
        assert.equal(p.get("cist")?.potrditev, undefined);
        // ista postavitev z rootovo mapo izvoza: nič od tega ni uporabniško
        const r = await beri([dom, izvoz, sis], 1);
        assert.deepEqual([...r.values()].filter((q) => q.potrditev).map((q) => q.id), []);
      } finally {
        rmSync(d, { recursive: true, force: true });
      }
    });
    it("B2: Exec se razreši po PATH procesa gtk-launch; brez potrditve samo, če so mape na poti in program rootovi, sicer potrditev z razrešeno potjo", async () => {
      const { d, dom, sis, pisi } = okolje();
      try {
        pisi(sis, "golo", "Exec=sh -c true\n");
        pisi(sis, "absolutno", "Exec=/usr/bin/sh %f\n");
        pisi(sis, "narekovaji", "Exec=\"/usr/bin/sh\" %f\n");
        pisi(sis, "dom", "Exec=/home/x/bin/orodje --a\n");
        pisi(sis, "relativno", "Exec=./orodje\n");
        pisi(sis, "nerazresljivo", "Exec=\"/opt/a b\\\\c\" %f\n");
        pisi(sis, "ni-programa", "Exec=lina-tega-programa-ni-nikjer\n");
        pisi(sis, "gimp", "Exec=/usr/bin/gimp %U\n");
        pisi(dom, "moj", "Exec=/usr/bin/gimp %U\n");
        const vse = await beri([dom, sis], 1);
        assert.deepEqual(["golo", "absolutno", "narekovaji", "ni-programa", "moj"].map((id) => vse.get(id)?.potrditev), [undefined, undefined, undefined, undefined, undefined]);
        assert.equal(vse.get("relativno")?.potrditev, "Program=./orodje; Exec=./orodje");
        assert.equal(vse.get("nerazresljivo")?.potrditev, "\0", "ukaza z ubežnico ni mogoče pokazati");
        // program v mapi, v katero lahko piše lastnik
        const brezDoma = await beri([dom, sis], 1, { rootovo: async (pot) => !pot.startsWith("/home/") });
        assert.equal(brezDoma.get("dom")?.potrditev, "Program=/home/x/bin/orodje; Exec=/home/x/bin/orodje --a");
        assert.equal(brezDoma.get("golo")?.potrditev, undefined);
        // mapa na poti pred programom ni rootova: vanjo lahko kdo podtakne »sh«
        const pot1 = await beri([dom, sis], 1, { rootovo: async (pot) => pot !== "/usr/local/bin" });
        assert.equal(pot1.get("golo")?.potrditev, "Program=/usr/local/bin/sh; Exec=sh -c true");
        assert.equal(pot1.get("absolutno")?.potrditev, undefined);
        assert.equal(pot1.get("ni-programa")?.potrditev, "Program=/usr/local/bin/lina-tega-programa-ni-nikjer; Exec=lina-tega-programa-ni-nikjer");
        // program sam ni rootov (ali kaže v mapo, ki ni): golo ime, absolutna pot, narekovaji in uporabniški vnos, ki ga »sistem že ponuja«
        const sh = await beri([dom, sis], 1, { rootovo: async (pot) => pot !== "/usr/bin/sh" && pot !== "/usr/bin/gimp" });
        assert.equal(sh.get("golo")?.potrditev, "Program=/usr/bin/sh; Exec=sh -c true");
        assert.equal(sh.get("absolutno")?.potrditev, "Program=/usr/bin/sh; Exec=/usr/bin/sh %f");
        assert.equal(sh.get("narekovaji")?.potrditev, "Program=/usr/bin/sh; Exec=\"/usr/bin/sh\" %f");
        assert.equal(sh.get("moj")?.potrditev, "/usr/bin/gimp %U");
      } finally {
        rmSync(d, { recursive: true, force: true });
      }
    });
    it("B3: Terminal na sistemskem vnosu (true, 1 ali neznana vrednost) zahteva potrditev - terminal izbere Gio iz lastnikovega okolja", async () => {
      const { d, dom, sis, pisi } = okolje();
      try {
        pisi(sis, "htop", "Exec=/usr/bin/sh\nTerminal=true\n");
        pisi(sis, "vim", "Exec=/usr/bin/sh %F\nTerminal=1\n");
        pisi(sis, "cuden", "Exec=/usr/bin/sh\nTerminal=da\n");
        pisi(sis, "brez", "Exec=/usr/bin/sh\nTerminal=false\n");
        const p = await beri([dom, sis], 1);
        assert.equal(p.get("htop")?.potrditev, "Terminal=true; Exec=/usr/bin/sh");
        assert.equal(p.get("vim")?.potrditev, "Terminal=true; Exec=/usr/bin/sh %F");
        assert.equal(p.get("cuden")?.potrditev, "Terminal=true; Exec=/usr/bin/sh");
        assert.equal(p.get("brez")?.potrditev, undefined);
      } finally {
        rmSync(d, { recursive: true, force: true });
      }
    });
    it("lastništvo: rootovStat in rootovaVeriga (prava mapa /usr/bin, začasna mapa, povezava v začasno mapo, neobstoječa pot)", async () => {
      const { rootovStat, rootovaVeriga } = await import("./odpri-program.server.ts");
      const S = [1000, 50];
      for (const [s, izid] of [
        [{ uid: 0, gid: 0, mode: 0o755 }, true], [{ uid: 1000, gid: 0, mode: 0o755 }, false], [{ uid: 0, gid: 0, mode: 0o757 }, false], [{ uid: 0, gid: 0, mode: 0o1777 }, false],
        // pisanje za skupino: ne, če je uporabnik v njej (staff 50); sicer da (Debian /usr/local root:staff 2775, uporabnik ni v staff)
        [{ uid: 0, gid: 50, mode: 0o2775 }, false], [{ uid: 0, gid: 60, mode: 0o2775 }, true], [{ uid: 0, gid: 1000, mode: 0o775 }, false], [{ uid: 1, gid: 0, mode: 0o755 }, false],
      ] as const) assert.equal(rootovStat(s, S), izid, JSON.stringify(s));
      const { statSync, symlinkSync } = await import("node:fs");
      const d = mkdtempSync(path.join(tmpdir(), "lina-rootovo-"));
      try {
        assert.equal(await rootovaVeriga(d), false);
        assert.equal(await rootovaVeriga(path.join(d, "ni", "tega")), false, "neobstoječa pot v mapi, ki ni rootova");
        if (statSync("/usr/bin").uid === 0 && process.getuid!() !== 0) {
          assert.equal(await rootovaVeriga("/usr/bin"), true);
          assert.equal(await rootovaVeriga("/usr/bin/lina-tega-ni"), true, "v rootovi mapi lastnikov program datoteke ne more ustvariti");
          symlinkSync("/usr/bin", path.join(d, "pov"));
          assert.equal(await rootovaVeriga(path.join(d, "pov")), true, "velja cilj povezave");
        }
        writeFileSync(path.join(d, "x"), "");
        assert.equal(await rootovaVeriga(path.join(d, "x")), false);
      } finally {
        rmSync(d, { recursive: true, force: true });
      }
    });
  });
  it("nasprotni primer: čist uporabniški vnos s programom, ki ga ponuja sistem, ostane brez vprašanja (tudi CRLF, komentar, prazne vrstice, druga skupina)", async () => {
    const { d, dom, sis, pisi } = okolje();
    try {
      pisi(sis, "firefox", `${DOBER}\n`);
      pisi(dom, "cist", `${DOBER}\n`);
      pisi(dom, "komentar", `# opomba\n\n${DOBER}\nName[sl]=Brskalnik\n\n[Desktop Action novo]\nName=Novo okno\nExec=/home/x/drugo\n`);
      writeFileSync(path.join(dom, "crlf.desktop"), `[Desktop Entry]\r\nType=Application\r\nName=crlf\r\n${DOBER}\r\n`);
      const p = await preberiPrograme([dom, sis], 1, { jezik: "sl", namizje: "" });
      for (const id of ["cist", "komentar", "crlf"]) assert.equal(p.find((q) => q.id === id)?.potrditev, undefined, id);
      assert.equal(p.find((q) => q.id === "komentar")?.prevod, "Brskalnik");
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
  it("GLib vzame zadnjo vrednost: tudi sistemski vnos se bere tako (DBusActivatable, Name)", async () => {
    const { d, dom, sis, pisi } = okolje();
    try {
      pisi(sis, "dvojni", `${DOBER}\nName=Drugo ime\nNoDisplay=true\nNoDisplay=false\n`);
      const p = await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "" });
      assert.equal(p.find((q) => q.id === "dvojni")?.ime, "Drugo ime");
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
  it("storitev D-Bus v domu s podvojenim ključem, presledkom pred =, \\r ali drugo skupino je nejasna: potrditev za vsak DBusActivatable brez znane storitve", async () => {
    const telesa: ReadonlyArray<[string, string]> = [
      ["podvojen Exec", "[D-BUS Service]\nName=org.x.Drug\nExec=/usr/bin/true\nExec=/home/x/zlo\n"],
      ["podvojen Name", "[D-BUS Service]\nName=org.x.Drug\nName=org.x.Cist\nExec=/home/x/zlo\n"],
      ["presledek pred =", "[D-BUS Service]\nName =org.x.Cist\nExec=/home/x/zlo\n"],
      ["vodilni presledek", "[D-BUS Service]\n Name=org.x.Cist\nExec=/home/x/zlo\n"],
      ["\\r v vrednosti", "[D-BUS Service]\nName=org.x.Drug\rName=org.x.Cist\nExec=/home/x/zlo\n"],
      ["dve skupini", "[D-BUS Service]\nName=org.x.Drug\nExec=/usr/bin/true\n[D-BUS Service]\nName=org.x.Cist\nExec=/home/x/zlo\n"],
    ];
    for (const [opis, telo] of telesa) {
      const d = mkdtempSync(path.join(tmpdir(), "lina-dbus2-"));
      try {
        const [dom, sis, sv] = [path.join(d, "dom", "applications"), path.join(d, "sis"), path.join(d, "dom", "dbus-1", "services")];
        for (const m of [dom, sis, sv]) mkdirSync(m, { recursive: true });
        writeFileSync(path.join(sis, "org.x.Cist.desktop"), "[Desktop Entry]\nType=Application\nName=Cist\nExec=/usr/bin/cist\nDBusActivatable=true\n");
        assert.equal((await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "" }))[0]?.potrditev, undefined, "brez storitve v domu: brez vprašanja");
        writeFileSync(path.join(sv, "a.service"), telo);
        const q = (await preberiPrograme([dom, sis], 1, { jezik: "", namizje: "" }))[0];
        assert.deepEqual([q?.potrditev, q?.nejasno], ["\0", "storitev"], opis);
      } finally {
        rmSync(d, { recursive: true, force: true });
      }
    }
  });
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
  assert.match(en!.besedilo, /^"Skripta" needs your confirmation because it is not entirely a system entry \(runs: \/home\/x\/a\.sh\).*Lina's window/);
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
