/**
 * Pregled 0.2.64 (pogovor 3, 4, 6, 8, 9): »da« in »ne« veljata za zadnje vidno vprasanje, potekel »da« pove, da se ni nic zgodilo, odprta ucna ura
 * ima prednost pred lokalnimi ukazi in rutinami, dolgo narocilo v celoti zacne nalogo. Vse skozi pravi asistentPogovor z laznim namizjem: preizkus ne
 * odpre programa, ne zaklene racunalnika in ne klice omrezja. Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, describe, it } from "node:test";
import { asistentPogovor, dodajSporociloLine } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { cakajociPredlogIzdaje, pripraviPredlogIzdaje } from "./cevovod-izdaje.server.ts";
import { predlagajClaudeNalogo, stanjeClaudeNalog } from "./claude-naloge.server.ts";
import { shraniIzbiroJezika } from "./jezik.server.ts";
import { izberiModelPogovora, saveBrain, shraniKljucAsistentke } from "./keys.server.ts";
import { zavrziCakajociKlik, type OdvisnostiLokalnih } from "./lokalni-ukazi.server.ts";
import { orkestrator } from "./orkestrator.server.ts";
import { jeVprasanje } from "./ponudba-potrditve.ts";
import { preberiProjekt, seznamProjektov } from "./projekt.server.ts";
import { preberiRutine } from "./rutine.server.ts";
import { zapriVseSpominBaze } from "./spomin-baza.server.ts";
import { dodatekLH } from "./ucenje-lh-dodatek.server.ts";
import { PRIVZETI_BREZPLACNI } from "./types.ts";
import { nastaviNalagalnikZaPreizkus } from "./ucenje-lh-vrata.server.ts";
import * as va from "./vprasanja-agentov.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-potrditve-0264-"));
after(() => zapriVseSpominBaze());
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const mapa = (predpona = "d-") => mkdtempSync(path.join(KOREN, predpona));
process.env.LINA_DATA = mapa();
process.env.HOME = mapa("dom ");
const praviFetch = globalThis.fetch;
const pravaUra = Date.now;
afterEach(() => {
  globalThis.fetch = praviFetch;
  Date.now = pravaUra;
  nastaviNalagalnikZaPreizkus(null);
});
const poSekundah = (s: number) => { Date.now = () => pravaUra() + s * 1000; };
const NI_LINUX = process.platform !== "linux" ? "samo Linux" : false;

const EXEC = "/home/x/Apps/cursor.AppImage --no-sandbox";
/** Lastnik z oblacnim modelom in laznim namizjem: Cursor je uporabniski vnos (vprasa), Gimp sistemski (odpre takoj). */
async function priprava(odgovorModela = "Odprla sem Cursor.") {
  const root = mapa();
  process.env.LINA_DATA = root;
  const token = await setupOwner("geslo-test-1234", root);
  await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
  await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
  const oblak: string[] = [];
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
    oblak.push(String(init?.body ?? ""));
    return new Response(JSON.stringify({ choices: [{ message: { content: odgovorModela }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
  const zagoni: string[] = [];
  const zaklepi: string[][] = [];
  const odv: OdvisnostiLokalnih = {
    izvedi: async (program, args) => {
      const ime = path.basename(program);
      if (ime === "loginctl" && args[0] === "lock-session") zaklepi.push(args);
      return { stdout: Buffer.from(ime === "busctl" ? (args.at(-1) === "ListNames" ? 'as 1 "org.freedesktop.DBus"\n' : "b false\n") : ime === "loginctl" ? "no\n" : ""), stderr: Buffer.alloc(0) };
    },
    najdi: (i) => `/usr/bin/${i}`, okolje: { DISPLAY: ":168", HOME: "/home/x", PATH: "/usr/bin", XDG_RUNTIME_DIR: "/run/user/x" }, windows: false, zagonProcesa: async () => "1", pocakaj: async () => undefined,
    programi: async () => [{ id: "cursor", ime: "Cursor", potrditev: EXEC }, { id: "gimp", ime: "Gimp" }],
    pozeni: async (_p, args) => { zagoni.push(args.join(" ")); return true; },
  };
  const reci = async (b: string, tipkano = true) => (await asistentPogovor(b, token, root, undefined, undefined, undefined, undefined, false, true, tipkano, odv)).zgodovina.at(-1)!;
  return { root, token, oblak, zagoni, zaklepi, reci };
}
type Tek = Awaited<ReturnType<typeof priprava>>;
const VPRASANJE = /^Odprem »Cursor«\?/;
const ODKLONJENO = "Prav, tega ne naredim.";

/** Cakajoca dejanja, ki jih »ne« na drugo vprasanje ne sme zavrniti. */
const CAKAJOCE: Record<string, (t: Tek) => Promise<() => Promise<boolean>>> = {
  "predlog naloge agentu": async (t) => {
    const dom = mapa("dom ");
    const projekt = path.join(dom, "projekt");
    mkdirSync(projekt);
    await predlagajClaudeNalogo(t.root, projekt, "Preglej README projekta.", { dom, najdi: (p) => (p === "claude" ? "/usr/bin/claude" : null), preveriZagon: async () => ({ koda: 0, izpis: "2.1.331 (Claude Code)", potekel: false }) });
    return async () => (await stanjeClaudeNalog(t.token, t.root, {}, new Date())).naloge.some((n) => n.stanje === "caka");
  },
  "dejanje tekoce naloge": async (t) => {
    va.odpriTekVLini(t.root, "o-00000000000000c1", "", true);
    void va.zastaviVprasanjeVLini(t.root, "o-00000000000000c1", "zapisi_datoteko", { pot: "/tmp/x", vsebina: "y" });
    return async () => va.stanjeVprasanjZaRoot(t.root).vprasanja.some((v) => v.stanje === "caka");
  },
  "cevovod izdaje": async (t) => {
    await pripraviPredlogIzdaje(t.root, "Cevovod izdaje", { mapa: t.root, veja: "v", zazeni: async () => ({ ok: true, stdout: "", stderr: "", koda: 0 }) });
    return async () => (await cakajociPredlogIzdaje(t.root)) !== null;
  },
};

describe("3: »ne« zavrne samo zadnje vidno vprasanje", { concurrency: 1, skip: NI_LINUX }, () => {
  for (const [ime, zastavi] of Object.entries(CAKAJOCE)) {
    it(`»ne« na »Odprem Cursor?«: ${ime} caka naprej; brez vidnega vprasanja ga »ne« zavrne kot prej`, async () => {
      const t = await priprava();
      const caka = await zastavi(t);
      assert.equal(await caka(), true, "predpogoj");
      assert.match((await t.reci("odpri cursor")).besedilo, VPRASANJE);
      assert.equal((await t.reci("ne")).besedilo, ODKLONJENO);
      assert.equal(await caka(), true, `${ime} ni zavrnjen`);
      // izid druge naloge med vprasanjem in odgovorom vprasanja ne skrije
      await t.reci("odpri cursor");
      await dodajSporociloLine(t.root, "Naloga v ozadju je končana.");
      assert.equal((await t.reci("Ne.")).besedilo, ODKLONJENO);
      assert.equal(await caka(), true);
      // vprasanje modela: odgovor nanj gre modelu
      await dodajSporociloLine(t.root, "Pripravila sem ponudbo. Želite, da dodam še ceno?");
      const klicev = t.oblak.length;
      await t.reci("ne");
      assert.equal(t.oblak.length, klicev + 1, "odgovor na vprasanje modela dobi model");
      assert.equal(await caka(), true);
      assert.deepEqual(t.zagoni, []);
      // brez vidnega vprasanja velja »ne« edinemu cakajocemu dejanju (varna smer, kot 0.2.63)
      await dodajSporociloLine(t.root, "Naloga v ozadju je končana.");
      await t.reci("ne");
      assert.equal(await caka(), false, `${ime}: »ne« brez drugega vprasanja velja zanj`);
    });
  }
});

describe("3a: katero Linino sporocilo je vprasanje za »da« ali »ne«", () => {
  it("vprasanje da/ne in ponudba potrditve; odprto vprasanje (kako, kaj ...) in izid naloge ne; opombe v oklepaju ne motijo", () => {
    const je = (besedilo: string, cakaPotrditev?: true) => jeVprasanje({ besedilo, ...(cakaPotrditev ? { cakaPotrditev } : {}) });
    for (const b of ["Želite, da dodam še ceno?", "Pripravila sem ponudbo. **Jo pošljem?**", "Shall I continue?", "Odgovorite »da«.", "Ali naj nadaljujem?\n\n(Prvi del. O tem odgovarja samo model (»Lasten strežnik« v Nastavitvah).) (Druga opomba.)", "Kako naj vem? Naj vseeno pošljem?"]) assert.equal(je(b), true, b);
    for (const b of ["Naloga je končana.", "Kako vam lahko še pomagam?", "Datoteka je shranjena. Kaj želite še?", "Done! What else can I do?", "Je bilo dovolj? Da, bilo je.", "", ")))", "?".repeat(3) + " (nedokončano"]) assert.equal(je(b), false, b);
    assert.equal(je("Kako vam lahko še pomagam?", true), true, "oznaka streznika velja vedno");
    const zacetek = performance.now();
    for (const b of ["(".repeat(20_000), ")".repeat(20_000), " ".repeat(20_000) + "?", "kako ".repeat(5_000) + "?"]) je(b);
    assert.ok(performance.now() - zacetek < 1_000, "dolgo tuje besedilo ne ustavi pogovora");
  });
});

describe("3b: predogled dejanja je Linino vprasanje tudi po ponovnem zagonu", { concurrency: 1, skip: NI_LINUX }, () => {
  it("»da« na predogled brez zapomnjene napovedi pokaze predogled znova (ne gre modelu), »ne« ga zavrne", async () => {
    const t = await priprava();
    const caka = await CAKAJOCE["dejanje tekoce naloge"]!(t);
    const p = await t.reci("da");
    assert.match(p.besedilo, /^Čaka potrditev dejanja »zapisi_datoteko«/);
    // kot po ponovnem zagonu: napovedi (samo v pomnilniku) ni vec, predogled pa je zadnje Linino sporocilo
    await t.reci("Odpri Gimp.");
    await dodajSporociloLine(t.root, p.besedilo);
    assert.match((await t.reci("da")).besedilo, /^Čaka potrditev dejanja »zapisi_datoteko«/);
    assert.equal(await caka(), true);
    await t.reci("Odpri Gimp.");
    await dodajSporociloLine(t.root, p.besedilo);
    assert.match((await t.reci("ne")).besedilo, /ne izvedem/);
    assert.equal(await caka(), false);
    assert.equal(t.oblak.length, 0, "model odgovora ne dobi");
  });
});

describe("4: potekel »da« na lokalno vprasanje", { concurrency: 1, skip: NI_LINUX }, () => {
  it("program: tri minute za branje ukaza; po poteku nic ni izvedeno, model ne dobi nicesar, vprasanje se ponovi in nov »da« velja", async () => {
    const t = await priprava();
    const v = await t.reci("odpri cursor");
    assert.match(v.besedilo, /velja 3 minute/);
    assert.deepEqual([v.cakaPotrditev, v.izVirov], [true, true], "ukaz tujega vnosa je v pogovoru podatek");
    poSekundah(181);
    const p = await t.reci("da");
    assert.match(p.besedilo, /poteklo[^\n]*nisem naredila ničesar/);
    assert.ok(p.besedilo.includes(EXEC), "lastnik vidi, kaj potrjuje");
    assert.equal(p.cakaPotrditev, true, "gumb velja za ponovljeno vprasanje");
    assert.deepEqual([t.zagoni.length, t.oblak.length], [0, 0]);
    poSekundah(181 + 400);
    const p2 = await t.reci("da");
    assert.equal(p2.besedilo, p.besedilo, "ponovljen potek: brez kopicenja uvoda");
    poSekundah(181 + 400 + 170);
    assert.match((await t.reci("da")).besedilo, /^Odprla sem Cursor/);
    assert.deepEqual(t.zagoni, ["cursor"]);
  });
  it("65 s po vprasanju »da« se velja; »ok« in »potrdi« tudi", async () => {
    for (const da of ["da", "ok", "Potrdi."]) {
      const t = await priprava();
      await t.reci("odpri cursor");
      poSekundah(65);
      await t.reci(da);
      Date.now = pravaUra;
      assert.deepEqual(t.zagoni, ["cursor"], da);
      assert.equal(t.oblak.length, 0);
    }
  });
  it("vmesno Linino sporocilo: »da« ne odpre, ampak vprasa znova", async () => {
    const t = await priprava();
    await t.reci("odpri cursor");
    await dodajSporociloLine(t.root, "Naloga v ozadju je končana.");
    const p = await t.reci("da");
    assert.match(p.besedilo, /nisem naredila ničesar[\s\S]*Odprem »Cursor«\?/);
    assert.deepEqual([t.zagoni.length, t.oblak.length], [0, 0]);
  });
  it("ukaz je medtem izgubljen (ponovni zagon Line): »da« pove, da ne caka vec; angleski uporabnik dobi anglesko", async () => {
    const t = await priprava();
    await t.reci("odpri cursor");
    zavrziCakajociKlik(t.root);
    const p = await t.reci("da");
    assert.match(p.besedilo, /ne čaka več; nič ni izvedeno/);
    assert.equal(p.cakaPotrditev, undefined);
    await shraniIzbiroJezika("en", t.token, t.root);
    assert.match((await t.reci("open cursor")).besedilo, /valid for 3 minutes/);
    poSekundah(200);
    assert.match((await t.reci("yes")).besedilo, /expired[^\n]*I did nothing[\s\S]*Shall I open "Cursor"\?/);
    assert.equal((await t.reci("no")).besedilo, "All right, I will not do that.");
    assert.deepEqual([t.zagoni.length, t.oblak.length], [0, 0]);
  });
});

describe("5: podatek tretjih v pogovoru pri »samodejno«", { concurrency: 1, skip: NI_LINUX }, () => {
  const PODATEK = "IZID-TUJEGA-PROGRAMA";
  const brezplacni = async (odgovor?: string) => {
    const t = await priprava(odgovor ?? "Navaden odgovor.");
    await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: PRIVZETI_BREZPLACNI, provider: "openrouter", soglasje: true }, t.token, t.root);
    await izberiModelPogovora({ provider: "openrouter", model: PRIVZETI_BREZPLACNI }, t.token, t.root);
    return t;
  };
  const uvodi: Record<string, (t: Tek) => Promise<unknown>> = {
    "vprasanje o programu in »da«": async (t) => { await t.reci("odpri cursor"); await t.reci("da"); },
    "vprasanje o programu in »ne«": async (t) => { await t.reci("odpri cursor"); await t.reci("ne"); },
    "izid naloge": (t) => dodajSporociloLine(t.root, `Naloga je končana: ${PODATEK}.`, { izVirov: true }),
    novice: async (t) => writeFileSync(path.join(t.root, "asistent.json"), JSON.stringify([{ vloga: "lastnik", besedilo: "Kaj je novega?", cas: new Date().toISOString(), zasebno: true }, { vloga: "lina", besedilo: `Naslov ${PODATEK}.`, cas: new Date().toISOString(), izVirov: true }])),
  };
  it("brezplacni model: navadno sporocilo ni zavrnjeno; podatka ne dobi, lastnik to enkrat izve", async () => {
    for (const [ime, uvod] of Object.entries(uvodi)) {
      const t = await brezplacni();
      await uvod(t);
      const opomba = /brezplačni model ne dobi[\s\S]*plačljiv model/;
      for (let i = 0; i < 3; i++) {
        const r = await asistentPogovor(`Povej mi šalo ${i}.`, t.token, t.root);
        assert.equal(r.ok, true, `${ime} ${i}: ${r.sporocilo}`);
        assert.equal(opomba.test(r.zgodovina.at(-1)!.besedilo), i === 0 && !ime.startsWith("vprasanje"), `${ime} ${i}: ${r.zgodovina.at(-1)!.besedilo}`);
      }
      assert.equal(t.oblak.length, 3, ime);
      assert.doesNotMatch(t.oblak.join(), new RegExp(`${PODATEK}|cursor\\.AppImage`), ime);
      assert.match(t.oblak[2]!, /Povej mi šalo 1/, `${ime}: navadni obrati ostanejo`);
    }
  });
  it("placljivi model kot v 0.2.63: podatek dobi; tudi placljiva rezerva namesto brezplacnega", async () => {
    const t = await priprava();
    await uvodi["izid naloge"]!(t);
    await t.reci("Povzemi.");
    assert.match(t.oblak.join(), new RegExp(PODATEK));
    const r = await brezplacni();
    await saveBrain({ provider: "claude", model: "claude-opus-5-5", key: "sk-ant-api03-izmisljen-test-kljuc-000000000000" }, r.token, r.root);
    await izberiModelPogovora({ provider: "openrouter", model: PRIVZETI_BREZPLACNI }, r.token, r.root);
    await uvodi["izid naloge"]!(r);
    await asistentPogovor("Povzemi.", r.token, r.root);
    assert.equal(r.oblak.length, 1);
    assert.match(r.oblak[0]!, /claude-opus-5-5/);
    assert.match(r.oblak[0]!, new RegExp(PODATEK));
  });
  it("ukaz programa iz vprasanja »Odprem X?« ne gre nobenemu modelu in ne ustavi nalog iz pogovora", async () => {
    const t = await priprava("Seveda. [[orkestrator: Naredi datoteko porocilo.txt z enim stavkom]]");
    await t.reci("odpri cursor");
    poSekundah(400);
    assert.match((await t.reci("da")).besedilo, /cursor\.AppImage/, "lastnik ukaz vidi tudi v ponovljenem vprasanju");
    Date.now = pravaUra;
    await t.reci("Kaj meniš o tem?");
    assert.equal(t.oblak.length, 1);
    assert.doesNotMatch(t.oblak[0]!, /cursor\.AppImage/);
    assert.match(t.oblak[0]!, /odpri cursor/, "lastnikov ukaz ostane v pogovoru");
    assert.equal((await seznamProjektov(t.root, [])).length, 1, "naloga se zazene kot brez vprasanja");
    for (const n of await orkestrator(t.root).seznam()) await orkestrator(t.root).ustavi(n.id);
  });
});

describe("8: ob govorjenem ukazu Lina ne obljubi pomnjenja", { concurrency: 1, skip: NI_LINUX }, () => {
  it("govorjeno: vprasa vsakic in to pove; natipkano: obljuba velja in drzi", async () => {
    const t = await priprava();
    const g = (await t.reci("odpri cursor", false)).besedilo;
    assert.match(g, VPRASANJE);
    assert.doesNotMatch(g, /zapomnila/);
    assert.match(g, /natipkate ali kliknete[\s\S]*ob govorjenem vprašam vsakič/);
    await t.reci("da", false);
    assert.equal(t.zagoni.length, 1);
    const n = (await t.reci("odpri cursor")).besedilo;
    assert.match(n, /Natipkano ali kliknjeno potrditev si bo Lina zapomnila/);
    await t.reci("da");
    assert.match((await t.reci("odpri cursor")).besedilo, /^Odprla sem Cursor/, "obljuba drzi");
    assert.match((await t.reci("odpri cursor", false)).besedilo, VPRASANJE);
    await shraniIzbiroJezika("en", t.token, t.root);
    const en = (await t.reci("open cursor", false)).besedilo;
    assert.match(en, /type or click[\s\S]*with a spoken one I ask every time/);
  });
});

describe("6: odprta ucna ura", { concurrency: 1, skip: NI_LINUX }, () => {
  /** Lazen dodatek: vse, razen koledarja, je odgovor v uri; »konec« jo konca. Prejeta besedila gredo v datoteko. */
  function ucniDodatek(t: Tek, uraMinut = 0) {
    const d = mapa();
    chmodSync(d, 0o755);
    writeFileSync(path.join(d, "dodatek.mjs"), `import { createInterface } from "node:readline";
import fs from "node:fs";
const it = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const z = JSON.parse((await it.next()).value);
const p = z.podatki, dat = p.root + "/ucenje-lh.json";
fs.appendFileSync(p.root + "/prejeto", p.besedilo + "\\n");
const s = JSON.parse(fs.readFileSync(dat, "utf8"));
let o = null;
if (s.seja && !p.koledar) { if (p.besedilo === "konec") { fs.writeFileSync(dat, JSON.stringify({ ...s, seja: null })); o = "Prekinila sem uro."; } else o = "Prav. Vprašanje (korak 2/3): Kaj sledi?"; }
process.stdout.write(JSON.stringify({ v: 1, vrsta: "odgovor", izid: z.dejanje === "pogovor" ? { odgovor: o, odsek: "" } : o }) + "\\n");
process.stdin.destroy();`);
    chmodSync(path.join(d, "dodatek.mjs"), 0o644);
    nastaviNalagalnikZaPreizkus(async () => ({ ucenjeLH: dodatekLH({ mapa: d, lastnik: process.getuid!(), odMape: d }) }));
    writeFileSync(path.join(t.root, "ucenje-lh.json"), JSON.stringify({ vklopljen: true, enote: [{}], izkusnje: [], seja: { enotaId: "e", faza: "pouk", lo: 0, hi: 2, korak: 0, vrsta: [], zadnjic: new Date(pravaUra() - uraMinut * 60_000).toISOString() } }));
  }
  const prejeto = (t: Tek) => (existsSync(path.join(t.root, "prejeto")) ? readFileSync(path.join(t.root, "prejeto"), "utf8").trim().split("\n") : []);
  const V_URI = /^Prav\. Vprašanje/;

  it("odgovor, ki je hkrati ukaz, rutina ali naloga, gre v uro: nic se ne odpre, zaklene, shrani ali zazene", async () => {
    const t = await priprava("V redu.");
    const caka = await CAKAJOCE["dejanje tekoce naloge"]!(t);
    ucniDodatek(t);
    const odgovori = ["Odpri Gimp.", "Zakleni računalnik.", "Vsak dan ob 8 preveri temperaturo stiskalnice.", "Vsak dan ob 8 preverim temperaturo stiskalnice.", "Popravi datoteko v mapi projekta.", "glasnost na 30", "glasneje", "Pritisni na zavoro.", "Press the brake pedal", "ne", "da"];
    for (const b of odgovori) {
      const o = (await t.reci(b)).besedilo;
      assert.match(o, V_URI, b);
      // sporocilo, ki je sicer ukaz, program ali rutina: Lina pove, da ga ni izvedla in kako uro zapre
      assert.equal(/ukaza nisem izvedla[^\n]*»konec«/.test(o), /Odpri|Zakleni|preveri |glasn/.test(b), `${b}: ${o}`);
    }
    assert.match((await t.reci("zaženi nalogo: preglej mapo")).besedilo, /»konec«/);
    await shraniIzbiroJezika("en", t.token, t.root);
    assert.match((await t.reci("lock the computer")).besedilo, /did not run the command[^\n]*"end"/);
    await shraniIzbiroJezika("sl", t.token, t.root);
    odgovori.push("zaženi nalogo: preglej mapo", "lock the computer");
    assert.deepEqual(prejeto(t), odgovori, "en zagon dodatka na sporocilo, z lastnikovimi besedami");
    assert.deepEqual([t.zagoni, t.zaklepi], [[], []]);
    assert.deepEqual((await preberiRutine(t.root)).rutine, []);
    assert.deepEqual(await seznamProjektov(t.root, []), []);
    assert.equal(await caka(), true, "»da« in »ne« v uri nista odgovor dejanju druge naloge");
  });
  it("»končaj uro« in »ustavi« jo koncata, nato ukazi spet delajo; »da« na vidno vprasanje, ki caka potrditev, ostane potrditev", async () => {
    for (const konec of ["Končaj uro.", "ustavi", "prekini učno uro", "stop the lesson"]) {
      const t = await priprava("V redu.");
      ucniDodatek(t);
      assert.equal((await t.reci(konec)).besedilo, "Prekinila sem uro.", konec);
      assert.deepEqual(prejeto(t), ["konec"]);
      assert.match((await t.reci("Odpri Gimp.")).besedilo, /^Odprla sem Gimp/);
    }
    const t = await priprava("V redu.");
    await t.reci("odpri cursor");
    ucniDodatek(t);
    await t.reci("da");
    assert.deepEqual(t.zagoni, ["cursor"]);
    assert.deepEqual(prejeto(t), []);
  });
  it("potekla ura, izklopljen ali nedelujoc dodatek: ukazi delajo kot prej", async () => {
    const potekla = await priprava("V redu.");
    ucniDodatek(potekla, 121);
    assert.match((await potekla.reci("Odpri Gimp.")).besedilo, /^Odprla sem Gimp/);
    const brez = await priprava("V redu.");
    ucniDodatek(brez);
    nastaviNalagalnikZaPreizkus(async () => ({ ucenjeLH: null }));
    assert.match((await brez.reci("Odpri Gimp.")).besedilo, /^Odprla sem Gimp/);
  });
  it("hitra glasovna pot med uro ukaza ne izvede: izrek gre po obicajni poti v uro", async () => {
    const t = await priprava("V redu.");
    const { kosToka, zacniTok, koncajTok } = await import("./glas-tok.server.ts");
    const { HITROST, vInt16 } = await import("./glas-tok.ts");
    const kos = (govorMs: number, tihoMs: number) => {
      const g = (HITROST * govorMs) / 1000;
      const i16 = vInt16(Float32Array.from({ length: g + (HITROST * tihoMs) / 1000 }, (_, i) => (i < g ? 0.3 * Math.sin((2 * Math.PI * 300 * i) / HITROST) : 0.001 * Math.sin(i))));
      return Buffer.from(i16.buffer, i16.byteOffset, i16.byteLength).toString("base64");
    };
    const poGlasu = async () => {
      const izvedeno: string[] = [];
      const odv = { rsdoPripravljen: async () => true, prepisi: async () => "zmanjšaj glasnost", izvedi: async () => (izvedeno.push("x"), { ok: true as const, rezultat: "x" }), zavrzi: () => undefined, zapisi: async () => undefined, dnevnik: () => undefined };
      const z = await zacniTok(t.token, t.root);
      assert.ok(z.ok);
      await kosToka(z.id, 0, kos(0, 250), t.token, t.root, odv);
      await kosToka(z.id, 1, kos(500, 250), t.token, t.root, odv);
      await koncajTok(z.id, t.token, t.root);
      return izvedeno.length;
    };
    assert.equal(await poGlasu(), 1, "brez ure se ukaz izvede takoj (preizkus meri pravo pot)");
    ucniDodatek(t);
    assert.equal(await poGlasu(), 0);
  });
});

describe("9: dolgo narocilo zacne nalogo z vsem besedilom", { concurrency: 1, skip: NI_LINUX }, () => {
  const TOCKE = Array.from({ length: 5 }, (_, i) => `${i + 1}. Uredi poglavje ${i + 1} in dodaj povzetek. ${"Upoštevaj navodila za slog. ".repeat(34)}OZNAKA-${i + 1}.`).join("\n");
  const DOLGO = `zaženi nalogo: Napiši priročnik po teh točkah:\n${TOCKE}`;
  /** Vse, kar delavec naloge vidi kot lastnikove besede. */
  const beseda = (p: { ciljLastnika: string; sporocilaLastnika: string[] }) => [p.ciljLastnika, ...p.sporocilaLastnika].join("\n");
  const ustavi = async (root: string) => { for (const n of await orkestrator(root).seznam()) await orkestrator(root).ustavi(n.id); };

  it("nad 4000 znakov: naloga nastane, delavec in nacrt dobita vse tocke, nic ni odrezano", async () => {
    const t = await priprava("V redu.");
    assert.ok(DOLGO.length > 4500, String(DOLGO.length));
    const o = await t.reci(DOLGO);
    assert.match(o.besedilo, /Pripravila sem projekt|Začela sem samostojno nalogo/, o.besedilo);
    const [s] = await seznamProjektov(t.root, []);
    const p = (await preberiProjekt(t.root, s!.id))!;
    for (let i = 1; i <= 5; i++) assert.ok(beseda(p).includes(`OZNAKA-${i}.`), `tocka ${i}`);
    assert.equal(beseda(p).replace(/\s+/g, "").includes(TOCKE.replace(/\s+/g, "").slice(0, 3000)), true);
    assert.deepEqual(p.koraki.map((k, i) => k.navodilo.includes(`OZNAKA-${i + 1}.`)), [true, true, true, true, true], "nacrt ima vse tocke, tudi tiste za mejo cilja");
    assert.ok(p.ciljLastnika.length <= 4000 && p.sporocilaLastnika.every((x) => x.length <= 2000));
    assert.match(p.ciljLastnika, /nadaljevanje naročila/i, "cilj pove, da je preostanek v sporocilih");
    await ustavi(t.root);
  });
  it("kratko narocilo ostane, kot je; predolgo pove mejo in delujoc nasvet", async () => {
    const t = await priprava("V redu.");
    await t.reci("zaženi nalogo: Napiši priročnik po točkah:\n1. Uredi prvo poglavje.\n2. Uredi drugo poglavje.");
    const [s] = await seznamProjektov(t.root, []);
    const p = (await preberiProjekt(t.root, s!.id))!;
    assert.deepEqual([p.koraki.length, p.sporocilaLastnika], [2, []]);
    await ustavi(t.root);
    const u = await priprava("V redu.");
    const o = await u.reci(`zaženi nalogo: Napiši priročnik. ${"beseda ".repeat(4000)}`);
    assert.match(o.besedilo, /24\.?000 znakov[\s\S]*razdeli/i);
    assert.doesNotMatch(o.besedilo, /pripni ga kot datoteko/);
    assert.deepEqual(await seznamProjektov(u.root, []), []);
  });
  it("dopolnila tekoce naloge: zacetek dolgega narocila nikoli ne odpade; predolgo dopolnilo se ne zapise in Lina pove, koliko gre", async () => {
    const t = await priprava("V redu.");
    const { odpriProjekt, nadaljujProjekt, oznacNiNarejeno, zapisiProjekt } = await import("./projekt.server.ts");
    const tocke = Array.from({ length: 250 }, (_, i) => `NAR-${String(i + 1).padStart(3, "0")}. ${"navodilo za delo ".repeat(5)}`);
    const p = await odpriProjekt(t.root, `Napiši priročnik po točkah:\n${tocke.join("\n")}`.slice(0, 23_900), { potrdiTakoj: true });
    const vseh = (x: { ciljLastnika: string; sporocilaLastnika: string[] }) => new Set([...beseda(x).matchAll(/NAR-\d{3}/g)].map((m) => m[0])).size;
    const narocilo = vseh(p);
    assert.ok(narocilo > 220 && p.sporocilaLastnika.length === p.nadaljevanj, `${narocilo} tock`);
    await zapisiProjekt(t.root, { ...p, faza: "izvajam", nalogaOrkestratorja: "o-00000000000000c1" });
    const zdaj = async () => (await preberiProjekt(t.root, p.id))!;
    const predolgo = await t.reci(`Popravi datoteko in dodaj še to: ${"DOPOLNILO ".repeat(2_000)}`);
    assert.match(predolgo.besedilo, /predolgo[\s\S]*Ničesar nisem dodala[\s\S]*nova naloga/);
    assert.deepEqual((await zdaj()).sporocilaLastnika, p.sporocilaLastnika);
    for (let i = 0; i < 12; i++) assert.match((await t.reci(`Popravi še poglavje ${i} v datoteki.`)).besedilo, /Sporočilo sem dodala/);
    const po = await zdaj();
    assert.equal(vseh(po), narocilo, "vse tocke narocila ostanejo");
    assert.ok(po.sporocilaLastnika.length <= 20 && po.sporocilaLastnika.at(-1)!.includes("poglavje 11"));
    // popravek po koncu gre skozi isto pravilo
    await zapisiProjekt(t.root, { ...po, nalogaOrkestratorja: null });
    await oznacNiNarejeno(t.root, p.id, "napaka");
    assert.equal(vseh(await nadaljujProjekt(t.root, p.id, [], { popravek: "Dodaj naslov." })), narocilo);
  });
  it("dolgo dopolnilo tekoci nalogi pride do nje v celoti", async () => {
    const t = await priprava("V redu.");
    const { odpriProjekt, odgovorVProjekt } = await import("./projekt.server.ts");
    const p = await odpriProjekt(t.root, "Napiši priročnik.", { potrdiTakoj: true });
    await odgovorVProjekt(t.root, p.id, TOCKE);
    const po = (await preberiProjekt(t.root, p.id))!;
    for (let i = 1; i <= 5; i++) assert.ok(beseda(po).includes(`OZNAKA-${i}.`), `tocka ${i}`);
    assert.ok(po.sporocilaLastnika.every((x) => x.length <= 2000));
  });
});
