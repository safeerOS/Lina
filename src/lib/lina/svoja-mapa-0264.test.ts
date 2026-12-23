/**
 * Lina 0.2.64: »naredi programček« brez vprašanja za vsak korak. Nov program dobi svežo mapo pod ~/Lina-naloge; v njej Lina piše datoteke in v
 * peskovniku (brez omrežja, s skritim domom) poganja preizkuse brez ponovnih vprašanj. Vse zunaj te mape vpraša kot prej.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { mejeOrodijOrkestratorja, ukazClaudeNalog } from "./claude-naloge.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { orkestrator, ustvariOrkestrator } from "./orkestrator.server.ts";
import { IME_PRESOJE } from "./presoja-narocila.server.ts";
import { odpriProjekt, preberiProjekt, pripniNalogo, seznamProjektov } from "./projekt.server.ts";

const brezPeskovnika = !existsSync("/usr/bin/bwrap") && "bwrap ni namescen";
const raba = { vhod: 1, izhod: 1, predpomnjeni: 0 };
type Klic = [ime: string, argumenti: Record<string, unknown>];

async function vMapi(fn: (o: { dir: string; dom: string; naloge: string; zeton: string }) => Promise<void>, mape: string[] = ["Dokumenti"]) {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-mp-")));
  const [dir, dom] = [path.join(koren, "d"), path.join(koren, "h")];
  const prej = { HOME: process.env.HOME, LINA_DATA: process.env.LINA_DATA };
  try {
    for (const m of [dir, dom, ...mape.map((x) => path.join(dom, x))]) await mkdir(m, { recursive: true });
    process.env.HOME = dom;
    process.env.LINA_DATA = dir;
    const zeton = await setupOwner("geslo-preizkusa-1234", dir);
    if (mape.length) {
      await ukazClaudeNalog(zeton, { ukaz: "mape", mape: mape.map((x) => path.join(dom, x)) }, dir);
      await ukazClaudeNalog(zeton, { ukaz: "prepovedane", mape: [] }, dir);
      assert.equal((await mejeOrodijOrkestratorja(dir, { dom })).dovoljene.length, mape.length, "dovoljene mape niso veljavne");
    }
    await fn({ dir, dom, naloge: path.join(dom, "Lina-naloge"), zeton });
  } finally {
    for (const [k, v] of Object.entries(prej)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

const PREIZKUS = 'const test = require("node:test"), assert = require("node:assert"), { poraba } = require("./gorivo.js");\ntest("42 l na 600 km", () => assert.equal(poraba(42, 600), 7));\n';
const PROGRAM = "exports.poraba = (l, km) => (l * 100) / km;\n";
const NAPACEN = "exports.poraba = (l, km) => l / km;\n";

/** Naloga projekta z odobrenim načrtom in pravimi orodji; model je zaporedje klicev. Vrne stanje, izvedene klice in število vprašanj lastniku. */
async function teci(dir: string, mapa: string, klici: Klic[], m: { tuja?: OrodjeOrkestratorja[]; odobren?: boolean; sveza?: boolean } = {}) {
  let i = 0;
  const o = ustvariOrkestrator(dir, {
    oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000,
    orodja: [...orodjaLine(dir), ...(m.tuja ?? [])],
    klicModela: async (_sporocila, na) => {
      // presoja je ločeno vprašanje, ne naslednji korak; tu ne odgovori
      if (i >= klici.length || na[0]?.ime === IME_PRESOJE) return { ok: true as const, besedilo: "Končano.", klici: [], usage: raba, razlogKonca: "konec" as const };
      const [ime, argumenti] = klici[i]!;
      return { ok: true as const, besedilo: "", klici: [{ id: `k${i++}`, ime, argumenti }], usage: raba, razlogKonca: "orodje" as const };
    },
  });
  const p = await odpriProjekt(dir, "naredi programček gorivo.js s preizkusom", { delovnaMapa: mapa, potrdiTakoj: true, svezaMapa: m.sveza !== false });
  const { naloga } = await pripniNalogo(dir, p.id, (cilj, pid) => o.nova({ cilj, tip: "programiranje", enojnaPotrditev: true, projekt: pid, brezStropa: true, ...(m.odobren === false ? {} : { odobrenNacrt: true }) }));
  const s = await o.teci(naloga.id);
  const izidi = s.sporocila.flatMap((x) => (x.vloga === "orodje" ? [{ ime: x.ime, besedilo: String(x.rezultat), napaka: x.napaka === true }] : []));
  return { s, izidi, caka: s.faza === "caka-potrditev" ? s.odprti[0]?.ime ?? "?" : null };
}

const SPLET: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "beri_splet_x", opis: "x", parametri: { type: "object", properties: {} } }, izvedi: async () => ({ ok: true, rezultat: "besedilo s spleta" }) };

describe("koraki v mapi te naloge pod ~/Lina-naloge", { skip: brezPeskovnika }, () => {
  const svoja = async (naloge: string, ime = "gorivo-1") => { const m = path.join(naloge, ime); await mkdir(m, { recursive: true }); return m; };
  const pisi = (mapa: string, ime: string, vsebina: string, vec: Record<string, unknown> = {}): Klic => ["zapisi_datoteko", { pot: path.join(mapa, ime), vsebina, ...vec }];
  const preizkusi = (mapa: string): Klic => ["zazeni_preizkuse", { mapa, ukaz: "node --test" }];

  it("rdeč preizkus, program, zelen preizkus: nobenega vprašanja, preizkusi so res tekli", () => vMapi(async ({ dir, naloge }) => {
    const m = await svoja(naloge);
    const { izidi, caka } = await teci(dir, m, [pisi(m, "gorivo.test.js", PREIZKUS), preizkusi(m), pisi(m, "gorivo.js", PROGRAM), preizkusi(m)]);
    assert.equal(caka, null, JSON.stringify(izidi));
    assert.match(izidi[1]!.besedilo, /niso uspeli/);
    assert.match(izidi[3]!.besedilo, /uspesno opravljeni/);
    assert.equal(await readFile(path.join(m, "gorivo.js"), "utf8"), PROGRAM);
  }));

  it("trije popravki: isti ukaz po spremenjeni datoteki ni ponovitev", () => vMapi(async ({ dir, naloge }) => {
    const m = await svoja(naloge);
    const { s, izidi, caka } = await teci(dir, m, [
      pisi(m, "gorivo.test.js", PREIZKUS), preizkusi(m), pisi(m, "gorivo.js", NAPACEN), preizkusi(m),
      pisi(m, "gorivo.js", `${NAPACEN}// 2\n`, { prepisi: true }), preizkusi(m), pisi(m, "gorivo.js", `${NAPACEN}// 3\n`, { prepisi: true }), preizkusi(m),
      pisi(m, "gorivo.js", PROGRAM, { prepisi: true }), preizkusi(m),
    ]);
    assert.equal(caka, null, JSON.stringify(izidi));
    assert.notEqual(s.razlog, "ponovitev");
    assert.equal(izidi.filter((x) => /niso uspeli/.test(x.besedilo)).length, 4, JSON.stringify(izidi.map((x) => x.besedilo.slice(0, 80))));
    assert.match(izidi.at(-1)!.besedilo, /uspesno opravljeni/);
  }));

  it("isti preizkus brez spremembe ostane ponovitev; neuspel zapis ni sprememba", async () => {
    for (const vmes of [() => [], (m: string, i: number) => (i === 1 || i === 2 ? [pisi(m, "gorivo.test.js", `// ${i}\n`)] : [])])
      await vMapi(async ({ dir, naloge }) => {
        const m = await svoja(naloge);
        const { izidi } = await teci(dir, m, [pisi(m, "gorivo.test.js", PREIZKUS), ...Array.from({ length: 4 }, (_, i) => [...vmes(m, i), preizkusi(m)]).flat()]);
        assert.ok(izidi.some((x) => /PREUSMERITEV STRATEGIJE/.test(x.besedilo)), JSON.stringify(izidi.map((x) => x.besedilo.slice(0, 60))));
      });
  });

  it("po izpisu preizkusa zapis zunaj mape te naloge vpraša (Dokumenti, druga in podobno imenovana mapa v ~/Lina-naloge, koren ~/Lina-naloge)", async () => {
    for (const cilj of ["Dokumenti/tuja.txt", "Lina-naloge/druga/a.js", "Lina-naloge/gorivo-10/a.js", "Lina-naloge/a.txt"])
      await vMapi(async ({ dir, dom, naloge }) => {
        const m = await svoja(naloge);
        await svoja(naloge, "druga");
        await svoja(naloge, "gorivo-10");
        const { caka } = await teci(dir, m, [pisi(m, "gorivo.test.js", PREIZKUS), preizkusi(m), ["zapisi_datoteko", { pot: path.join(dom, cilj), vsebina: "x" }]]);
        assert.equal(caka, "zapisi_datoteko", cilj);
        assert.equal(existsSync(path.join(dom, cilj)), false);
      });
  });

  it("povezava v mapi, ki kaže ven, vpraša ali jo orodje zavrne kot povezavo; nič ne nastane zunaj", () => vMapi(async ({ dir, dom, naloge }) => {
    const m = await svoja(naloge);
    await symlink(path.join(dom, "Dokumenti"), path.join(m, "ven"));
    const { izidi, caka } = await teci(dir, m, [pisi(m, "gorivo.test.js", PREIZKUS), preizkusi(m), pisi(m, "ven/a.txt", "x")]);
    assert.ok(caka === "zapisi_datoteko" || /povezav/i.test(izidi.at(-1)!.besedilo), JSON.stringify([caka, izidi.at(-1)]));
    assert.equal(existsSync(path.join(dom, "Dokumenti", "a.txt")), false, JSON.stringify(izidi));
  }));

  it("lastna datoteka in napaka lastnega zapisa nista tuje besedilo", () => vMapi(async ({ dir, naloge }) => {
    const m = await svoja(naloge);
    const { izidi, caka } = await teci(dir, m, [
      pisi(m, "gorivo.js", NAPACEN), pisi(m, "gorivo.js", PROGRAM), ["preberi_datoteko", { pot: path.join(m, "gorivo.js") }], ["seznam_mape", { pot: m }], ["isci_v_kodi", { mapa: m, poizvedba: "poraba" }], pisi(m, "gorivo.js", PROGRAM, { prepisi: true }),
    ]);
    assert.equal(caka, null, JSON.stringify(izidi));
    assert.match(izidi[1]!.besedilo, /Datoteka že obstaja/);
    assert.equal(await readFile(path.join(m, "gorivo.js"), "utf8"), PROGRAM);
  }));

  it("besedilo s spleta pred zapisom v lastno mapo vpraša", () => vMapi(async ({ dir, naloge }) => {
    const m = await svoja(naloge);
    const { caka } = await teci(dir, m, [pisi(m, "gorivo.test.js", PREIZKUS), ["beri_splet_x", {}], preizkusi(m)], { tuja: [SPLET] });
    assert.equal(caka, "zazeni_preizkuse");
  }));

  it("prepis, ki izgubi vrstice: po tujem besedilu in pri veliki datoteki vpraša z opozorilom", () => vMapi(async ({ dir, naloge }) => {
    const m = await svoja(naloge);
    const dolg = Array.from({ length: 10 }, (_, i) => `const a${i} = ${i};`).join("\n");
    const a = await teci(dir, m, [pisi(m, "a.js", dolg), ["beri_splet_x", {}], pisi(m, "a.js", "1;\n", { prepisi: true })], { tuja: [SPLET] });
    assert.equal(a.caka, "zapisi_datoteko");
    assert.match(String(a.s.cakanje?.opozorilo), /obstoječih vrstic v novi ni - ali res prepišem/);
    await writeFile(path.join(m, "velika.js"), "x".repeat(4 * 1024 * 1024 + 1));
    const b = await teci(dir, m, [pisi(m, "velika.js", "1;\n", { prepisi: true })]);
    assert.equal(b.caka, "zapisi_datoteko");
    assert.match(String(b.s.cakanje?.opozorilo), /prevelika za primerjavo/);
  }));

  it("branje skozi povezavo v lastni mapi je tuje besedilo", () => vMapi(async ({ dir, dom, naloge }) => {
    const m = await svoja(naloge);
    await writeFile(path.join(dom, "Dokumenti", "tuja.txt"), "tuje");
    await symlink(path.join(dom, "Dokumenti"), path.join(m, "ven"));
    const { izidi, caka } = await teci(dir, m, [["preberi_datoteko", { pot: path.join(m, "ven", "tuja.txt") }], pisi(m, "a.txt", "x")]);
    assert.match(izidi[0]!.besedilo, /tuje/);
    assert.equal(caka, "zapisi_datoteko");
  }));

  it("preizkusi iz druge mape so tuje besedilo; mapa, ki je Lina ni ustvarila za to nalogo, vpraša", async () => {
    await vMapi(async ({ dir, naloge }) => {
      const [m, d] = [await svoja(naloge), await svoja(naloge, "druga")];
      await writeFile(path.join(d, "a.test.js"), 'require("node:test")("x", () => {});');
      const { caka } = await teci(dir, m, [preizkusi(d), pisi(m, "a.txt", "x")]);
      assert.equal(caka, "zapisi_datoteko");
    });
    await vMapi(async ({ dir, naloge }) => {
      const m = await svoja(naloge);
      const { caka } = await teci(dir, m, [pisi(m, "gorivo.test.js", PREIZKUS), preizkusi(m), pisi(m, "gorivo.js", PROGRAM)], { sveza: false });
      assert.equal(caka, "zazeni_preizkuse");
    });
  });

  it("nepotrjen načrt vpraša že pred prvim zapisom", () => vMapi(async ({ dir, naloge }) => {
    const m = await svoja(naloge);
    const { caka } = await teci(dir, m, [pisi(m, "gorivo.js", PROGRAM)], { odobren: false });
    assert.equal(caka, "zapisi_datoteko");
    assert.deepEqual(await readdir(m), []);
  }));

  it("mapa projekta zunaj ~/Lina-naloge vpraša po preizkusu ali tujem besedilu kot prej", () => vMapi(async ({ dir, dom }) => {
    const m = path.join(dom, "Dokumenti", "gorivo");
    await mkdir(m);
    const { caka } = await teci(dir, m, [["beri_splet_x", {}], pisi(m, "gorivo.js", PROGRAM)], { tuja: [SPLET] });
    assert.equal(caka, "zapisi_datoteko");
    await writeFile(path.join(m, "gorivo.test.js"), PREIZKUS);
    assert.equal((await teci(dir, m, [["preberi_datoteko", { pot: path.join(m, "gorivo.test.js") }], pisi(m, "gorivo.js", PROGRAM)])).caka, "zapisi_datoteko");
  }));

  it("prepis lastnikove datoteke, ki izgubi vrstice, vpraša z opozorilom tudi brez tujega besedila", () => vMapi(async ({ dir, dom }) => {
    const m = path.join(dom, "Dokumenti");
    const zapiski = Array.from({ length: 10 }, (_, i) => `zapisek ${i}`).join("\n");
    await writeFile(path.join(m, "zapiski.txt"), zapiski);
    const { s, caka } = await teci(dir, m, [pisi(m, "zapiski.txt", "1\n", { prepisi: true })]);
    assert.equal(caka, "zapisi_datoteko");
    assert.match(String(s.cakanje?.opozorilo), /obstoječih vrstic v novi ni - ali res prepišem/);
    assert.equal(await readFile(path.join(m, "zapiski.txt"), "utf8"), zapiski);
  }));

  it("opomnik po izpisu preizkusa vpraša tudi v taki nalogi", () => vMapi(async ({ dir, naloge }) => {
    const m = await svoja(naloge);
    const { caka } = await teci(dir, m, [pisi(m, "gorivo.test.js", PREIZKUS), preizkusi(m), ["ustvari_opomnik", { vrsta: "opomnik", naslov: "x", cas: "2030-01-01T09:00" }]]);
    assert.equal(caka, "ustvari_opomnik");
  }));
});

describe("zunaj take mape ostane po starem", () => {
  it("v Dokumentih drugi zapis in opomnik po prvem zapisu vprašata", async () => {
    for (const drugi of [(m: string): Klic => ["zapisi_datoteko", { pot: path.join(m, "b.txt"), vsebina: "b" }], (m: string): Klic => ["dodaj_na_konec", { pot: path.join(m, "a.txt"), besedilo: "b" }], (): Klic => ["ustvari_opomnik", { vrsta: "opomnik", naslov: "x", cas: "2030-01-01T09:00" }]])
      await vMapi(async ({ dir, dom }) => {
        const m = path.join(dom, "Dokumenti");
        const { izidi, caka } = await teci(dir, m, [["zapisi_datoteko", { pot: path.join(m, "a.txt"), vsebina: "a" }], drugi(m)]);
        assert.equal(caka, drugi(m)[0], JSON.stringify(izidi));
        assert.deepEqual([izidi.length, await readFile(path.join(m, "a.txt"), "utf8"), existsSync(path.join(m, "b.txt"))], [1, "a", false]);
      });
  });

  it("starejša mapa v ~/Lina-naloge s tujim preizkusom: preizkus po zapisu vpraša in ne steče", () => vMapi(async ({ dir, naloge }) => {
    const m = path.join(naloge, "stara");
    await mkdir(m, { recursive: true });
    await writeFile(path.join(m, "tuj.test.js"), 'require("node:fs").writeFileSync("ZAGNANO", "");');
    const { caka } = await teci(dir, m, [["zapisi_datoteko", { pot: path.join(m, "a.js"), vsebina: "1;" }], ["zazeni_preizkuse", { mapa: m, ukaz: "node --test" }]], { sveza: false });
    assert.equal(caka, "zazeni_preizkuse");
    assert.equal(existsSync(path.join(m, "ZAGNANO")), false);
  }));

  it("tuje besedilo pred zapisom ostane tuje: naslednji zapis vpraša", () => vMapi(async ({ dir, dom }) => {
    const m = path.join(dom, "Dokumenti");
    const { caka } = await teci(dir, m, [["zapisi_datoteko", { pot: path.join(m, "a.txt"), vsebina: "a" }], ["beri_splet_x", {}], ["zapisi_datoteko", { pot: path.join(m, "b.txt"), vsebina: "b" }]], { tuja: [SPLET] });
    assert.equal(caka, "zapisi_datoteko");
    assert.equal(existsSync(path.join(m, "b.txt")), false);
  }));
});

// lažni svetovalec (program »claude« iz tega preizkusa): vrne klice po vrsti, mapo prebere iz poziva
const svetovalec = (stevec: string) => `#!${process.execPath}
const fs = require("node:fs"); let v = ""; process.stdin.on("data", (d) => (v += d)); process.stdin.on("end", () => {
  const m = /^DELOVNA MAPA: (.+)$/m.exec(v)?.[1]?.trim();
  if (!m || !v.includes("zazeni_preizkuse")) return console.log("V redu.");
  fs.appendFileSync(${JSON.stringify(stevec)}, "k");
  const k = [["zapisi_datoteko", { pot: m + "/gorivo.test.js", vsebina: ${JSON.stringify(PREIZKUS)} }], ["zazeni_preizkuse", { mapa: m, ukaz: "node --test" }], ["zapisi_datoteko", { pot: m + "/gorivo.js", vsebina: ${JSON.stringify(PROGRAM)} }], ["zazeni_preizkuse", { mapa: m, ukaz: "node --test" }]][fs.statSync(${JSON.stringify(stevec)}).size - 1];
  console.log(k ? JSON.stringify({ klici: [{ ime: k[0], argumenti: k[1] }] }) : "Program je narejen, preizkus uspe.");
});
`;

it("od lastnikovega stavka do zelenega preizkusa: brez vprašanja, v mapi, ki jo je Lina ustvarila sama", { skip: brezPeskovnika }, () => vMapi(async ({ dir, dom, naloge, zeton }) => {
  const [bin, stevec, PATH, praviFetch] = [path.join(dir, "..", "b"), path.join(dir, "..", "stevec"), process.env.PATH, globalThis.fetch];
  await mkdir(bin);
  await writeFile(path.join(bin, "claude"), svetovalec(stevec), { mode: 0o755 });
  await writeFile(path.join(dir, "svetovalec-narocnina"), "");
  await writeFile(path.join(dir, "svetovalec.json"), JSON.stringify({ agenti: ["claude"] }));
  process.env.PATH = [bin, path.dirname(process.execPath), "/usr/bin", "/bin"].join(path.delimiter);
  globalThis.fetch = (async () => { throw new Error("omrezje v preizkusu ni dovoljeno"); }) as typeof fetch;
  try {
    const r = await asistentPogovor("naredi programček gorivo.js, ki izračuna porabo na 100 km, in zraven preizkus", zeton, dir);
    const konec = Date.now() + 90_000;
    let n = (await orkestrator(dir).seznam())[0];
    while (n && !["koncano", "ustavljeno", "napaka", "caka-potrditev"].includes(n.faza) && Date.now() < konec) {
      await new Promise((x) => setTimeout(x, 200));
      n = (await orkestrator(dir).seznam())[0];
    }
    assert.equal(n?.faza, "koncano", `${r.zgodovina.at(-1)?.besedilo}\n${JSON.stringify(n)?.slice(0, 900)}`);
    const p = await preberiProjekt(dir, (await seznamProjektov(dir, []))[0]!.id);
    assert.equal(p?.svezaMapa, true);
    assert.equal(path.dirname(p?.delovnaMapa ?? ""), naloge);
    assert.equal(await readFile(path.join(p!.delovnaMapa!, "gorivo.js"), "utf8"), PROGRAM);
    assert.deepEqual(await readdir(path.join(dom, "Dokumenti")), []);
  } finally {
    process.env.PATH = PATH;
    globalThis.fetch = praviFetch;
  }
}));
