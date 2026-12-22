/** »Razveljavi zadnje« (0.2.64): zadnji zapis naloge se obnovi samo, ce je na disku se tocno to, kar je zapisala Lina; ukaz da samo lastnik. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import fsp, { mkdir, mkdtemp, readdir, readFile, realpath, rename, symlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { odpriLokalnoSejo, setupOwner } from "./auth.server.ts";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { povrniKopijo, seznamKopij } from "./kopije-prepisov.server.ts";
import { dejanjaNaloge } from "./dnevnik-dejanj.ts";
import * as ukazi from "./lokalni-ukazi.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { jeZankaNalogeVTeku, ustvariOrkestrator, type KlicModela, type Orkestrator, type StanjeNaloge } from "./orkestrator.server.ts";
import { simulacijaPlatforme } from "./platforma.server.ts";
import { samoLinux } from "./preizkus-platforma.ts";
import type { KlicOrodja, RezultatOrodij } from "./providers.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";

// dinamicno: brez nove kode preizkus pade na trditvi, ne na uvozu
const razveljavi = async (...a: Parameters<typeof import("./razveljavi-zapis.server.ts").razveljaviZadnjiZapis>) => {
  const m = await import("./razveljavi-zapis.server.ts").catch(() => null);
  assert.ok(m, "modul razveljavi-zapis.server.ts obstaja");
  return m.razveljaviZadnjiZapis(...a);
};

async function okolje() {
  const baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-razv-")));
  const root = path.join(baza, "podatki");
  const proj = path.join(baza, "projekt");
  const smeti = path.join(baza, "smeti");
  for (const m of [root, proj, smeti]) await mkdir(m, { recursive: true });
  const podpisi = { podpisMap: await podpisSeznama(root, "mape", [proj]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) };
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [proj], naloge: [], prepovedane: [], ...podpisi }));
  const vSmetnjak = (pot: string) => rename(pot, path.join(smeti, path.basename(pot)));
  return { baza, root, proj, smeti, vSmetnjak };
}

const klic = (ime: string, argumenti: Record<string, unknown>): KlicOrodja => ({ id: "x", ime, argumenti });
const odg = (klici: KlicOrodja[], besedilo = ""): RezultatOrodij => ({ ok: true, besedilo, klici, usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: klici.length ? "orodje" : "konec" });

/** Prava naloga s pravimi orodji zapisa (brez vprasanj: potrditve niso predmet tega preizkusa) in podpisanim stanjem na disku. */
async function naloga(root: string, klici: KlicOrodja[]): Promise<{ o: Orkestrator; id: string }> {
  const koraki = [...klici.map((k) => odg([k])), odg([], "Konec.")];
  let i = 0;
  const klicModela: KlicModela = async () => koraki[Math.min(i++, koraki.length - 1)]!;
  const orodja = orodjaLine(root).map((x) => ({ ...x, potrditev: false, potrditevZa: undefined }) as OrodjeOrkestratorja);
  const o = ustvariOrkestrator(root, { oceni: null, ucenje: null, imaGeslo: async () => true, klicModela, orodja });
  const n = await o.nova({ cilj: "Uredi datoteko." });
  let s = await o.teci(n.id);
  // korak, ki ga varovala vseeno odlozijo (zapis po nezaupanem izidu), lastnik potrdi: izid pride kot pozni izid odlozenega klica
  for (let i = 0; i < 500 && (s.faza !== "koncano" || jeZankaNalogeVTeku(n.id)); i++) {
    for (const v of stanjeVprasanjZaRoot(root).vprasanja) if (v.naloga === n.id && v.stanje === "caka") await odgovoriNaVprasanje(root, v.id, "dovoli", v.zgostitev, "lastnik");
    await new Promise((r) => setTimeout(r, 20));
    s = (await o.preberi(n.id))!;
  }
  assert.equal(s.faza, "koncano", JSON.stringify(s.dogodki.map((d) => d.besedilo)));
  return { o, id: n.id };
}

const STARO = `dva\nsest\n${Array.from({ length: 30 }, (_, i) => `vrstica ${i}`).join("\n")}\n`;
const NOVO = STARO.replace("sest", "SEST");

describe("razveljavi zadnji zapis: obnova", () => {
  it("prepis: vrne prejsnjo vsebino, sedanjo shrani (ponovitev mogoca), drugic pove, da je ze razveljavljeno", async () => {
    const { root, proj } = await okolje();
    const f = path.join(proj, "zapiski.txt");
    await writeFile(f, STARO);
    const { o, id } = await naloga(root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO, prepisi: true })]);
    assert.equal(await readFile(f, "utf8"), NOVO);
    const r = await razveljavi(root, id, { naloge: o });
    assert.equal(r.ok, true, r.sporocilo);
    assert.ok(r.sporocilo.includes(f), "sporocilo imenuje datoteko");
    assert.ok((await readFile(path.join(root, "revizija.jsonl"), "utf8")).includes(`"naloga":"${id}"`), "razveljavitev je v reviziji");
    assert.equal(await readFile(f, "utf8"), STARO);
    const znova = await razveljavi(root, id, { naloge: o });
    assert.equal(znova.ok, false);
    assert.match(znova.sporocilo, /že v stanju pred/);
    assert.equal(await readFile(f, "utf8"), STARO);
    // ponovitev: razveljavljena vsebina je med prejsnjimi razlicicami
    const shranjena = (await seznamKopij(root)).find((k) => k.vir === "pred-povrnitvijo");
    assert.equal((await povrniKopijo(root, shranjena!.id)).ok, true);
    assert.equal(await readFile(f, "utf8"), NOVO);
  });

  it("uredi_kodo zamenjaj ($& dobesedno): vrne samo zadnji korak iste datoteke", async () => {
    const { root, proj } = await okolje();
    const f = path.join(proj, "opis.md");
    await writeFile(f, STARO);
    const { o, id } = await naloga(root, [
      klic("zapisi_datoteko", { pot: f, vsebina: NOVO, prepisi: true }),
      klic("uredi_kodo", { pot: f, vrsta: "zamenjaj", staraVsebina: "dva", novaVsebina: "$&2" }),
    ]);
    assert.equal(await readFile(f, "utf8"), NOVO.replace("dva", () => "$&2"));
    const r = await razveljavi(root, id, { naloge: o });
    assert.equal(r.ok, true, r.sporocilo);
    assert.equal(await readFile(f, "utf8"), NOVO);
  });

  it("ustvarjena datoteka gre v smetnjak (ne izbris), vsebina je shranjena in vrnljiva", async () => {
    const { root, proj, smeti, vSmetnjak } = await okolje();
    for (const k of [
      (f: string) => klic("zapisi_datoteko", { pot: f, vsebina: NOVO }),
      (f: string) => klic("uredi_kodo", { pot: f, vrsta: "zapisi", novaVsebina: NOVO }),
    ]) {
      const f = path.join(proj, `nova-${k("").ime}.txt`);
      const { o, id } = await naloga(root, [k(f)]);
      const r = await razveljavi(root, id, { naloge: o, vSmetnjak });
      assert.equal(r.ok, true, r.sporocilo);
      assert.equal(existsSync(f), false);
      const vKosu = (await readdir(smeti)).filter((x) => x.startsWith(`${path.parse(f).name} (razveljavljeno `) && x.endsWith(".txt"));
      assert.equal(vKosu.length, 1, "ime v smetnjaku je prepoznavno in ohrani koncnico");
      assert.equal(await readFile(path.join(smeti, vKosu[0]!), "utf8"), NOVO);
      assert.deepEqual((await readdir(proj)).filter((x) => x.startsWith(path.parse(f).name)), [], "v mapi ne ostane nic");
      assert.equal((await povrniKopijo(root, (await seznamKopij(root)).find((x) => x.pot === f)!.id)).ok, true);
      assert.equal(await readFile(f, "utf8"), NOVO);
    }
  });

  /** Polna meja starih kopij: iz seznama kopij se ne vidi vec, ali je kopija pred zapisom kdaj obstajala. */
  async function polneKopije(root: string, proj: string) {
    const kopije = Array.from({ length: 30 }, (_, i) => ({
      id: `${1_600_000_000_000 + i}-0000000a`, pot: path.join(proj, `stara-${i}.txt`), cas: new Date(1_600_000_000_000 + i).toISOString(), velikost: 1, sha256: "0".repeat(64), vir: "uredi_kodo", nacin: 0o600,
    }));
    await writeFile(path.join(root, "kopije-prepisov.json"), JSON.stringify({ v: 1, kopije }), { mode: 0o600 });
  }

  for (const ime of ["nova.txt", "nova.py", "s presledkom, nova datoteka).txt"]) it(`uredi_kodo: ob polnih starih kopijah izid orodja dokaze, da je datoteka nova (${ime})`, async () => {
    const { root, proj, vSmetnjak } = await okolje();
    await polneKopije(root, proj);
    const f = path.join(proj, ime);
    const vsebina = ime.endsWith(".py") ? "try:\n    x = 1\nexcept:\n    pass\n" : NOVO;
    const { o, id } = await naloga(root, [klic("uredi_kodo", { pot: f, vrsta: "zapisi", novaVsebina: vsebina })]);
    const r = await razveljavi(root, id, { naloge: o, vSmetnjak });
    assert.equal(r.ok, true, r.sporocilo);
    assert.equal(existsSync(f), false);
  });

  it("kernel_zapisi: ob polnih starih kopijah velja samo izid z natanko to potjo in velikostjo", async () => {
    const { root, proj, vSmetnjak } = await okolje();
    await polneKopije(root, proj);
    const f = path.join(proj, "nova.txt");
    const { o, id } = await naloga(root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO })]);
    const s = JSON.parse(JSON.stringify(await o.preberi(id)).replaceAll("zapisi_datoteko", "kernel_zapisi")) as StanjeNaloge;
    const velikost = Buffer.byteLength(NOVO);
    const zIzidom = (v: string) => {
      const x = structuredClone(s);
      for (const m of x.sporocila) if (m.vloga === "orodje" && m.ime === "kernel_zapisi") m.rezultat = String(m.rezultat).replace(/Zapisano: .*\./, () => v);
      assert.ok(JSON.stringify(x.sporocila).includes(JSON.stringify(v).slice(1, -1)), "izid je zamenjan");
      return razveljavi(root, id, { naloge: { preberi: async () => x, seznam: async () => [x] }, vSmetnjak });
    };
    for (const v of [
      `Zapisano: ${f} (${velikost} B).`, `Zapisano: ${f} (${velikost + 1} B, nova datoteka).`, `Zapisano: ${f}x (${velikost} B, nova datoteka).`,
      `Zapisano: ${f} (${velikost} B). Zapisano: ${f} (${velikost} B, nova datoteka).`, `Zapisano: ${f} (${velikost} B).\nZapisano: ${f} (${velikost} B, nova datoteka).`,
    ]) {
      const r = await zIzidom(v);
      assert.equal(r.ok, false, v);
      assert.equal(await readFile(f, "utf8"), NOVO);
    }
    const r = await zIzidom(`Zapisano: ${f} (${velikost} B, nova datoteka).`);
    assert.equal(r.ok, true, r.sporocilo);
    assert.equal(existsSync(f), false);
  });

  it("uredi_kodo cez obstojeco datoteko nikoli ne pravi, da je nova; ob izpadli kopiji se ne razveljavi", async () => {
    const { root, proj, vSmetnjak } = await okolje();
    const f = path.join(proj, "stara.txt");
    await writeFile(f, STARO);
    const { o, id } = await naloga(root, [klic("uredi_kodo", { pot: f, vrsta: "zapisi", novaVsebina: NOVO })]);
    assert.ok(!JSON.stringify((await o.preberi(id))!.sporocila).includes("nova datoteka)"));
    await polneKopije(root, proj);
    const r = await razveljavi(root, id, { naloge: o, vSmetnjak });
    assert.equal(r.ok, false);
    assert.equal(await readFile(f, "utf8"), NOVO);
  });

  it("kernel_zapisi (isto stanje, ime orodja Kernela): vrne prejsnjo vsebino; brez id velja zadnja naloga", async () => {
    const { root, proj } = await okolje();
    const f = path.join(proj, "zapiski.txt");
    await writeFile(f, STARO);
    const { o, id } = await naloga(root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO, prepisi: true })]);
    const s = JSON.parse(JSON.stringify(await o.preberi(id)).replaceAll("zapisi_datoteko", "kernel_zapisi")) as StanjeNaloge;
    const starejsa = { ...s, id: "o-0000000000000001", posodobljeno: "2020-01-01T00:00:00.000Z", sporocila: [] };
    const r = await razveljavi(root, undefined, { naloge: { preberi: async () => null, seznam: async () => [starejsa, s] } });
    assert.equal(r.ok, true, r.sporocilo);
    assert.equal(await readFile(f, "utf8"), STARO);
  });

  it("smetnjak ni na voljo: datoteka ostane, brez trditve o uspehu", async () => {
    const { root, proj, smeti } = await okolje();
    const f = path.join(proj, "nova.txt");
    const { o, id } = await naloga(root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO })]);
    const r = await razveljavi(root, id, { naloge: o, vSmetnjak: async () => { throw new Error("ni"); } });
    assert.equal(r.ok, false);
    assert.equal(await readFile(f, "utf8"), NOVO);
    // premik ni uspel, datoteke pa ni (odstranil jo je nekdo drug): ne trdi, da je v smetnjaku
    const g = await razveljavi(root, id, { naloge: o, vSmetnjak: async (pot) => { await rename(pot, path.join(smeti, "drugam")); throw new Error("ni"); } });
    assert.equal(g.ok, false);
    assert.match(g.sporocilo, /ni več na disku/);
  });

  for (const osnova of ["-nova datoteka", "č".repeat(125)]) it(`pravi smetnjak (gio): ime kot zastavica in najdaljse ime sta v mapi Trash (${Buffer.byteLength(osnova)} B)`, { skip: samoLinux("smetnjak prek gio") || (existsSync("/usr/bin/gio") ? false : "brez gio") }, async () => {
    const { baza, root, proj } = await okolje();
    const f = path.join(proj, `${osnova}.txt`);
    const { o, id } = await naloga(root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO })]);
    const prej = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = path.join(baza, "xdg");
    try {
      const r = await razveljavi(root, id, { naloge: o });
      // disk brez smetnjaka (npr. tmpfs v CI): zavrnitev, datoteka ostane; dovoljena samo, ce smetnjak odkloni tudi kratko ime
      if (!r.ok) {
        const kratka = path.join(proj, "a.txt");
        await writeFile(kratka, "a");
        assert.throws(() => execFileSync("gio", ["trash", "--", kratka], { stdio: "ignore" }), r.sporocilo);
      }
      assert.equal(existsSync(f), !r.ok, r.sporocilo);
      if (r.ok) {
        const [ime] = await readdir(path.join(baza, "xdg", "Trash", "files"));
        const zacetek = /^(.+) \(razveljavljeno [0-9a-f]{16}\)\.txt$/.exec(ime!)?.[1] ?? "";
        assert.ok(zacetek.length > 10 && osnova.startsWith(zacetek), ime);
        assert.equal(await readFile(path.join(baza, "xdg", "Trash", "files", ime!), "utf8"), NOVO);
        // izvirna pot v smetnjaku: ista mapa, prepoznavno ime (obnovitev jo vrne poleg izvirne)
        const info = await readFile(path.join(baza, "xdg", "Trash", "info", `${ime}.trashinfo`), "utf8");
        assert.equal(decodeURIComponent(/^Path=(.*)$/m.exec(info)![1]!), path.join(proj, ime!));
      }
    } finally {
      if (prej === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = prej;
    }
  });
});

describe("razveljavi zadnji zapis: zavrnitve (datoteka in seznam razlicic nespremenjena)", () => {
  async function pripravi() {
    const e = await okolje();
    const f = path.join(e.proj, "zapiski.txt");
    await writeFile(f, STARO);
    const n = await naloga(e.root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO, prepisi: true })]);
    return { ...e, ...n, f };
  }
  const nespremenjeno = async (e: { root: string; f: string }, vsebina: string, delo: () => ReturnType<typeof razveljavi>, razlog: RegExp) => {
    const prej = await seznamKopij(e.root);
    const r = await delo();
    assert.equal(r.ok, false);
    assert.match(r.sporocilo, razlog);
    assert.equal(await readFile(e.f, "utf8"), vsebina);
    assert.deepEqual(await seznamKopij(e.root), prej);
  };

  it("lastnikova poznejsa sprememba se nikoli ne povozi (prepisana in ustvarjena datoteka)", async () => {
    const e = await pripravi();
    await writeFile(e.f, `${NOVO}moje\n`);
    await nespremenjeno(e, `${NOVO}moje\n`, () => razveljavi(e.root, e.id, { naloge: e.o }), /po mojem zapisu spremenila/);
    const f = path.join(e.proj, "nova.txt");
    const n = await naloga(e.root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO })]);
    await writeFile(f, "moje\n");
    await nespremenjeno({ root: e.root, f }, "moje\n", () => razveljavi(e.root, n.id, { naloge: n.o, vSmetnjak: e.vSmetnjak }), /po mojem zapisu spremenila/);
  });

  it("lastnik shrani datoteko med preverbo in povrnitvijo: njegova vsebina ostane", async () => {
    const e = await pripravi();
    const r = await razveljavi(e.root, e.id, { naloge: e.o, povrni: async (root, id, zg) => { await writeFile(e.f, "moje vmes\n"); return povrniKopijo(root, id, zg); } });
    assert.equal(r.ok, false);
    assert.match(r.sporocilo, /po mojem zapisu spremenila/);
    assert.equal(await readFile(e.f, "utf8"), "moje vmes\n");
  });

  /** Med branjem in zamenjavo: `vmes` se izvede, ko povrnitev odpre svojo zacasno datoteko (sedanja razlicica je takrat ze shranjena). */
  async function obZacasni<T>(vmes: () => Promise<void>, delo: () => Promise<T>, prviRename?: () => Promise<void>): Promise<T> {
    const pravi = { open: fsp.open, rename: fsp.rename };
    let prvic = true;
    fsp.open = (async (...a: Parameters<typeof pravi.open>) => {
      if (String(a[0]).includes(".lina-povrni.")) await vmes();
      return pravi.open(...a);
    }) as typeof fsp.open;
    fsp.rename = async (a, b) => {
      if (prviRename && prvic && String(a).includes(".lina-povrni.")) {
        prvic = false;
        await prviRename();
      }
      return pravi.rename(a, b);
    };
    syncBuiltinESMExports();
    try {
      return await delo();
    } finally {
      Object.assign(fsp, pravi);
      syncBuiltinESMExports();
    }
  }

  it("lastnik shrani v oknu med branjem in zamenjavo: ostane njegova vsebina, brez zacasne datoteke; brez zgostitve velja kot doslej", async () => {
    const e = await pripravi();
    let sprozeno = 0;
    const shrani = async () => { sprozeno++; await writeFile(e.f, "moje v oknu\n"); };
    const r = await obZacasni(shrani, () => razveljavi(e.root, e.id, { naloge: e.o }));
    assert.equal(sprozeno, 1);
    assert.equal(await readFile(e.f, "utf8"), "moje v oknu\n");
    assert.equal(r.ok, false);
    assert.match(r.sporocilo, /po mojem zapisu spremenila/);
    assert.deepEqual((await readdir(e.proj)).filter((x) => x.startsWith(".lina-povrni.")), []);
    // obstojeci klicatelj (gumb v Nastavitvah) zgostitve ne poda
    const k = (await seznamKopij(e.root)).find((x) => x.odtis && x.vir !== "pred-povrnitvijo")!;
    assert.equal((await povrniKopijo(e.root, k.id)).ok, true);
    assert.equal(await readFile(e.f, "utf8"), STARO);
  });

  it("Windows: lastnik shrani, medtem ko zamenjava caka na zasedeno datoteko: preveri se pred vsakim poskusom", async () => {
    const e = await pripravi();
    simulacijaPlatforme.platforma = "win32";
    try {
      const zasedena = async () => {
        await writeFile(e.f, "moje med cakanjem\n");
        throw Object.assign(new Error("EPERM"), { code: "EPERM" });
      };
      const id = (await seznamKopij(e.root))[0]!.id;
      const zg = createHash("sha256").update(NOVO).digest("hex");
      const r = await obZacasni(async () => undefined, () => povrniKopijo(e.root, id, zg), zasedena);
      assert.equal(await readFile(e.f, "utf8"), "moje med cakanjem\n");
      assert.equal(r.ok, false);
    } finally {
      simulacijaPlatforme.platforma = null;
    }
  });

  /** Ustvarjena datoteka; `vmes` se izvede tik pred preimenovanjem v enolicno ime (prejsnja vsebina je ze preverjena in shranjena). */
  async function ustvarjena() {
    const e = await okolje();
    const f = path.join(e.proj, "nova.txt");
    const n = await naloga(e.root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO })]);
    const pred = async (vmes: () => Promise<void>, vSmetnjak = e.vSmetnjak) => {
      const pravi = fsp.rename;
      fsp.rename = async (a, b) => {
        if (String(a) === f && String(b).includes("(razveljavljeno ")) await vmes();
        return pravi(a, b);
      };
      syncBuiltinESMExports();
      try {
        return await razveljavi(e.root, n.id, { naloge: n.o, vSmetnjak });
      } finally {
        fsp.rename = pravi;
        syncBuiltinESMExports();
      }
    };
    const ostanki = async () => (await readdir(e.proj)).filter((x) => x.includes("(razveljavljeno ")).map((x) => path.join(e.proj, x));
    return { ...e, ...n, f, pred, ostanki };
  }

  it("ustvarjena: lastnik shrani po preverbi, pred premikom: njegova vsebina gre nazaj na izvirno ime, v smetnjak nic", async () => {
    const e = await ustvarjena();
    const r = await e.pred(() => writeFile(e.f, "moje tik pred\n"));
    assert.equal(r.ok, false);
    assert.match(r.sporocilo, /po mojem zapisu spremenila/);
    assert.equal(await readFile(e.f, "utf8"), "moje tik pred\n");
    assert.deepEqual([await e.ostanki(), await readdir(e.smeti)], [[], []]);
  });

  it("ustvarjena: med zagonom smetnjaka shranjena nova datoteka na izvirni poti ostane", async () => {
    const e = await ustvarjena();
    const r = await e.pred(async () => undefined, async (pot) => {
      await writeFile(e.f, "moje med zagonom\n");
      await e.vSmetnjak(pot);
    });
    assert.equal(await readFile(e.f, "utf8"), "moje med zagonom\n");
    assert.equal(r.ok, true);
    assert.match(r.sporocilo, /Moja različica je v smetnjaku[\s\S]*vaša nova datoteka ostaja/);
    assert.match(await readFile(path.join(e.root, "revizija.jsonl"), "utf8"), /"izid":"novaOstaja"/);
    assert.equal(await readFile(path.join(e.smeti, (await readdir(e.smeti))[0]!), "utf8"), NOVO);
  });

  it("Windows: nova datoteka med zagonom smetnjaka: brez trditve, da je Linina razlicica v kosu", async () => {
    const e = await ustvarjena();
    simulacijaPlatforme.platforma = "win32";
    try {
      const r = await razveljavi(e.root, e.id, { naloge: e.o, vSmetnjak: async (pot) => { await writeFile(e.f, "moje\n"); await e.vSmetnjak(pot); } });
      assert.equal(r.ok, true, r.sporocilo);
      assert.doesNotMatch(r.sporocilo, /različica je v smetnjaku/);
      assert.match(r.sporocilo, /vaša nova datoteka ostaja[\s\S]*če je koš/);
    } finally {
      simulacijaPlatforme.platforma = null;
    }
  });

  it("ostanek je samo tocno ime umika; lastnikova podobna datoteka ni", async () => {
    const e = await ustvarjena();
    await rename(e.f, path.join(e.baza, "umik.txt"));
    for (const x of ["nova (razveljavljeno po dogovoru).txt", "nova (razveljavljeno 00112233445566778).txt", "nova (razveljavljeno 0011223344556677) kopija).txt", `nova (razveljavljeno ${createHash("sha256").update("nova.txt").digest("hex").slice(0, 8)} moja).txt`, "nova (razveljavljeno 0011223344556677).txt"]) await writeFile(path.join(e.proj, x), "moje");
    const r = await razveljavi(e.root, e.id, { naloge: e.o, vSmetnjak: e.vSmetnjak });
    assert.match(r.sporocilo, /ni več na disku/);
  });

  for (const osnova of ["č".repeat(120), ...["a", "aa", "aaa", "aaaa"].map((x) => x + "😀".repeat(61 - (x.length > 3 ? 1 : 0)))]) {
    it(`predolgo ime (${Buffer.byteLength(osnova)} B): umik uspe, ime je celo in prepoznavno, ostanek se najde`, async () => {
      const e = await okolje();
      const f = path.join(e.proj, `${osnova}.txt`);
      const n = await naloga(e.root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO })]);
      const r = await razveljavi(e.root, n.id, { naloge: n.o, vSmetnjak: e.vSmetnjak });
      assert.equal(r.ok, true, r.sporocilo);
      const [ime] = await readdir(e.smeti);
      const zacetek = /^(.+) \(razveljavljeno [0-9a-f]{16}\)\.txt$/u.exec(ime!)?.[1] ?? "";
      assert.ok(zacetek.length > 80 && osnova.startsWith(zacetek) && Buffer.from(zacetek).toString() === zacetek && !ime!.includes("\uFFFD"), ime);
      assert.ok(Buffer.byteLength(ime!) <= 238, "daljsega imena gio ne sprejme");
      // prekinjena razveljavitev: ostanek v mapi; druga datoteka z enakim zacetkom imena ga ne prisvoji
      await rename(path.join(e.smeti, ime!), path.join(e.proj, ime!));
      const ostanek = await razveljavi(e.root, n.id, { naloge: n.o, vSmetnjak: e.vSmetnjak });
      assert.ok(ostanek.sporocilo.includes(path.join(e.proj, ime!)), ostanek.sporocilo);
      const g = path.join(e.proj, `${osnova.slice(0, -2)}xy.txt`);
      const m = await naloga(e.root, [klic("zapisi_datoteko", { pot: g, vsebina: NOVO })]);
      await rename(g, path.join(e.baza, "umik.txt"));
      assert.match((await razveljavi(e.root, m.id, { naloge: m.o, vSmetnjak: e.vSmetnjak })).sporocilo, /ni več na disku/);
    });
  }

  it("predolga koncnica: umik ni mogoc, datoteka ostane in sporocilo pove razlog", async () => {
    const e = await okolje();
    const f = path.join(e.proj, `a.${"b".repeat(230)}`);
    const n = await naloga(e.root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO })]);
    const r = await razveljavi(e.root, n.id, { naloge: n.o, vSmetnjak: e.vSmetnjak });
    assert.equal(r.ok, false);
    assert.match(r.sporocilo, /ime datoteke je predolgo/i);
    assert.equal(await readFile(f, "utf8"), NOVO);
  });

  it("ustvarjena: vrnitev nikoli ne prepise nove datoteke; ostaneta obe in lastnik dobi obe poti", async () => {
    const e = await ustvarjena();
    // smetnjak odpove, medtem pa je na izvirni poti ze nova lastnikova datoteka
    const r = await e.pred(async () => undefined, async () => {
      await writeFile(e.f, "moja nova\n");
      throw new Error("ni");
    });
    const [ostala] = await e.ostanki();
    assert.equal(r.ok, false);
    assert.equal(await readFile(e.f, "utf8"), "moja nova\n");
    assert.equal(await readFile(ostala!, "utf8"), NOVO);
    assert.ok(r.sporocilo.includes(e.f) && r.sporocilo.includes(ostala!), r.sporocilo);
  });

  it("ustvarjena: smetnjak odpove = izvirno ime je nazaj, brez ostanka", async () => {
    const e = await ustvarjena();
    let podana = "";
    const r = await e.pred(async () => undefined, async (pot) => { podana = pot; throw new Error("ni"); });
    assert.notEqual(podana, e.f, "v smetnjak gre preimenovana, ne izvirna pot");
    assert.match(r.sporocilo, /Smetnjak za to datoteko ni na voljo/);
    assert.equal(await readFile(e.f, "utf8"), NOVO);
    assert.deepEqual(await e.ostanki(), []);
  });

  it("ustvarjena: povezava, podtaknjena tik pred preimenovanjem, se ne odpre in cilj ostane", { skip: samoLinux("simbolne povezave") }, async () => {
    const e = await ustvarjena();
    const cilj = path.join(e.baza, "cilj.txt");
    await writeFile(cilj, NOVO);
    const r = await e.pred(async () => { await rename(e.f, path.join(e.baza, "umik.txt")); await symlink(cilj, e.f); });
    assert.equal(r.ok, false);
    assert.equal(await fsp.readlink(e.f), cilj);
    assert.equal(await readFile(cilj, "utf8"), NOVO);
    assert.deepEqual(await readdir(e.smeti), []);
  });

  it("ustvarjena: sesutje med koraki: datoteka je v isti mapi pod prepoznavnim imenom, naslednji poskus pove njeno pot", async () => {
    const e = await ustvarjena();
    let vTrenutku: string[] = [];
    // stanje na disku ob sesutju = stanje, ko smetnjak se ni koncal
    void razveljavi(e.root, e.id, { naloge: e.o, vSmetnjak: async () => { vTrenutku = await e.ostanki(); return new Promise<void>(() => undefined); } });
    for (let i = 0; i < 300 && !vTrenutku.length; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(vTrenutku.length, 1);
    assert.equal(await readFile(vTrenutku[0]!, "utf8"), NOVO);
    assert.ok((await seznamKopij(e.root)).some((x) => x.pot === e.f), "vsebina je tudi med prejsnjimi razlicicami");
    const r = await razveljavi(e.root, e.id, { naloge: e.o, vSmetnjak: e.vSmetnjak });
    assert.equal(r.ok, false);
    assert.ok(r.sporocilo.includes(vTrenutku[0]!), r.sporocilo);
  });

  it("»Ustavi vse« in datoteka zunaj dovoljenih map", async () => {
    const e = await pripravi();
    await writeFile(path.join(e.root, "avtonomija.json"), "pokvarjeno"); // fail-closed = ustavljeno
    await nespremenjeno(e, NOVO, () => razveljavi(e.root, e.id, { naloge: e.o }), /Ustavi vse/);
    const g = await pripravi();
    await writeFile(path.join(g.root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [], naloge: [] }));
    await nespremenjeno(g, NOVO, () => razveljavi(g.root, g.id, { naloge: g.o }), /ni v mapi, kamor smem pisati/);
  });

  it("povezava namesto datoteke ali mape: ne sledi", { skip: samoLinux("simbolne povezave") }, async () => {
    const e = await pripravi();
    const cilj = path.join(e.proj, "drugo.txt");
    await rename(e.f, cilj);
    await symlink(cilj, e.f);
    await nespremenjeno(e, NOVO, () => razveljavi(e.root, e.id, { naloge: e.o }), /varno prebrati/);
    const mapa = path.join(e.proj, "mapa");
    await mkdir(mapa);
    const f = path.join(mapa, "a.txt");
    const n = await naloga(e.root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO })]);
    await rename(mapa, path.join(e.proj, "prava"));
    await symlink(path.join(e.proj, "prava"), mapa);
    await nespremenjeno({ root: e.root, f }, NOVO, () => razveljavi(e.root, n.id, { naloge: n.o, vSmetnjak: e.vSmetnjak }), /vodi prek povezave/);
  });

  it("zadnji zapis brez kopije (dodaj_na_konec): zavrne in starejsega zapisa ne razveljavi namesto njega", async () => {
    const { root, proj } = await okolje();
    const f = path.join(proj, "zapiski.txt");
    const g = path.join(proj, "dnevnik.txt");
    await writeFile(f, STARO);
    await writeFile(g, STARO);
    const { o, id } = await naloga(root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO, prepisi: true }), klic("dodaj_na_konec", { pot: g, besedilo: "sedem\n" })]);
    await nespremenjeno({ root, f }, NOVO, () => razveljavi(root, id, { naloge: o }), /dodaj_na_konec/);
    assert.equal(await readFile(g, "utf8"), `${STARO}sedem\n`);
  });

  it("kopija druge naloge ni prejsnje stanje: po razveljavitvi novejse naloge starejsa vrne SVOJE prejsnje stanje", async () => {
    const e = await pripravi();
    const druga = await naloga(e.root, [klic("zapisi_datoteko", { pot: e.f, vsebina: `${NOVO}sedem\n`, prepisi: true })]);
    assert.equal((await razveljavi(e.root, druga.id, { naloge: druga.o })).ok, true);
    assert.equal(await readFile(e.f, "utf8"), NOVO);
    const r = await razveljavi(e.root, e.id, { naloge: e.o });
    assert.equal(r.ok, true, r.sporocilo);
    assert.equal(await readFile(e.f, "utf8"), STARO);
  });

  it("nejasno prejsnje stanje, skrajsano stanje, nepreverjena in tekoca naloga, naloga brez zapisa", async () => {
    const e = await pripravi();
    const s = (await e.o.preberi(e.id))!;
    const zNalogo = (p: Partial<StanjeNaloge>) => ({ naloge: { preberi: async () => ({ ...structuredClone(s), ...p }), seznam: async () => [{ ...structuredClone(s), ...p }] } });
    await nespremenjeno(e, NOVO, () => razveljavi(e.root, e.id, zNalogo({ dogodki: [] })), /ne morem zanesljivo določiti/);
    const pozneje = s.dogodki.map((d) => ({ ...d, cas: new Date(Date.parse(d.cas) + 60_000).toISOString() }));
    await nespremenjeno(e, NOVO, () => razveljavi(e.root, e.id, zNalogo({ dogodki: pozneje })), /ne morem zanesljivo določiti/);
    const skrajsana = s.sporocila.map((x) => (x.vloga === "asistent" && x.klici ? { ...x, klici: x.klici.map((k) => ({ ...k, argumenti: { ...k.argumenti, vsebina: "ena[skrajsano zaradi dolzine]" } })) } : x));
    await nespremenjeno(e, NOVO, () => razveljavi(e.root, e.id, zNalogo({ sporocila: skrajsana })), /ne morem zanesljivo določiti/);
    await nespremenjeno(e, NOVO, () => razveljavi(e.root, undefined, zNalogo({ nepreverjeno: true })), /Ni naloge/);
    await nespremenjeno(e, NOVO, () => razveljavi(e.root, e.id, zNalogo({ faza: "caka-potrditev" })), /še ni končana/);
    await nespremenjeno(e, NOVO, () => razveljavi(e.root, e.id, zNalogo({ sporocila: [] })), /nisem zapisala nobene datoteke/);
    await nespremenjeno(e, NOVO, () => razveljavi(e.root, "../x", { naloge: e.o }), /Ni naloge/);
  });

  it("izrinjena kopija: prepisana datoteka nikoli ne velja za ustvarjeno (star zapis brez kopije = zavrnitev)", async () => {
    const e = await okolje();
    const f = path.join(e.proj, "koda.txt");
    await writeFile(f, STARO); // pred zapisom res obstaja: izid orodja ne pravi »nova datoteka«
    const { o, id } = await naloga(e.root, [klic("uredi_kodo", { pot: f, vrsta: "zapisi", novaVsebina: NOVO })]);
    await writeFile(path.join(e.root, "kopije-prepisov.json"), JSON.stringify({ v: 1, kopije: [] })); // kopija je izpadla
    const s = (await o.preberi(id))!;
    const star = { ...s, izhodiscaPrepisov: undefined, dogodki: s.dogodki.map((d) => ({ ...d, cas: new Date(Date.parse(d.cas) - 25 * 60 * 60_000).toISOString() })) };
    await nespremenjeno({ root: e.root, f }, NOVO, () => razveljavi(e.root, id, { naloge: { preberi: async () => star, seznam: async () => [star] }, vSmetnjak: e.vSmetnjak }), /ne morem zanesljivo določiti/);
  });

  it("kopija je izginila, naloga pa pozna prejsnje stanje poti: svez zapis ne velja za ustvarjeno datoteko", async () => {
    const e = await okolje();
    const f = path.join(e.proj, "koda.txt");
    await writeFile(f, STARO);
    const { o, id } = await naloga(e.root, [klic("uredi_kodo", { pot: f, vrsta: "zapisi", novaVsebina: NOVO })]);
    await writeFile(path.join(e.root, "kopije-prepisov.json"), JSON.stringify({ v: 1, kopije: [] }));
    const s = { ...(await o.preberi(id))!, izhodiscaPrepisov: { [f]: { vrstic: 1, bajtov: 1 } } } as unknown as StanjeNaloge;
    await nespremenjeno({ root: e.root, f }, NOVO, () => razveljavi(e.root, id, { naloge: { preberi: async () => s, seznam: async () => [s] }, vSmetnjak: e.vSmetnjak }), /ne morem zanesljivo določiti/);
  });

  it("ponovno uporabljena stara kopija, ki je nato izpadla: prepisana datoteka ne velja za ustvarjeno", async () => {
    const e = await okolje();
    const f = path.join(e.proj, "koda.txt");
    await writeFile(f, STARO); // pred zapisom res obstaja: izid orodja ne pravi »nova datoteka«
    const { o, id } = await naloga(e.root, [klic("uredi_kodo", { pot: f, vrsta: "zapisi", novaVsebina: NOVO })]);
    const brez = { ...(await o.preberi(id))!, izhodiscaPrepisov: undefined }; // tudi brez izhodisca v nalogi odlocijo meje kopij
    // stanje po izpadu: za to pot nobene kopije, kopije drugih poti pa polnijo mejo starih po stevilu oziroma po velikosti
    for (const [stevilo, velikost] of [[30, 1], [6, 9 * 1024 * 1024]] as const) {
      const kopije = Array.from({ length: stevilo }, (_, i) => ({ id: `${1_700_000_000_000 + i}-0000000a`, pot: path.join(e.proj, `druga-${i}.txt`), cas: "2023-11-14T22:13:20.000Z", velikost, sha256: "a".repeat(64), vir: "x", nacin: 0o600 }));
      await writeFile(path.join(e.root, "kopije-prepisov.json"), JSON.stringify({ v: 1, kopije }));
      await nespremenjeno({ root: e.root, f }, NOVO, () => razveljavi(e.root, id, { naloge: { preberi: async () => brez, seznam: async () => [brez] }, vSmetnjak: e.vSmetnjak }), /ne morem zanesljivo določiti/);
    }
  });

  it("stavek brez naloge ne razveljavi zapisa, starejsega od 24 ur; gumb na nalogi ga", async () => {
    const e = await pripravi();
    const s = (await e.o.preberi(e.id))!;
    const zamik = 25 * 60 * 60_000;
    const star = { ...s, dogodki: s.dogodki.map((d) => ({ ...d, cas: new Date(Date.parse(d.cas) - zamik).toISOString() })) };
    const sez = JSON.parse(await readFile(path.join(e.root, "kopije-prepisov.json"), "utf8"));
    for (const k of sez.kopije) k.cas = new Date(Date.parse(k.cas) - zamik).toISOString();
    await writeFile(path.join(e.root, "kopije-prepisov.json"), JSON.stringify(sez));
    const naloge = { preberi: async () => star, seznam: async () => [star] };
    await nespremenjeno(e, NOVO, () => razveljavi(e.root, undefined, { naloge }), /starejši od enega dne[\s\S]*gumb »Razveljavi zadnji zapis«/);
    const r = await razveljavi(e.root, e.id, { naloge });
    assert.equal(r.ok, true, r.sporocilo);
    assert.equal(await readFile(e.f, "utf8"), STARO);
  });

  it("Windows: ob ustvarjeni datoteki ne trdi, da je v smetnjaku; crka pogona c: in C: je ista pot", async () => {
    const e = await okolje();
    const f = path.join(e.proj, "nova.txt");
    const { o, id } = await naloga(e.root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO })]);
    const { istaPot } = await import("./razveljavi-zapis.server.ts");
    assert.equal(istaPot("c:\\a\\b.txt", "C:\\a\\b.txt"), false, "drugje so velike in male crke razlicne");
    simulacijaPlatforme.platforma = "win32";
    try {
      assert.equal(istaPot("c:\\a\\b.txt", "C:\\a\\b.txt"), true);
      assert.equal(istaPot("c:\\a\\b.txt", "C:\\a\\c.txt"), false);
      const r = await razveljavi(e.root, id, { naloge: o, vSmetnjak: e.vSmetnjak });
      assert.equal(r.ok, true, r.sporocilo);
      assert.doesNotMatch(r.sporocilo, /premaknila v smetnjak/);
      assert.match(r.sporocilo, /shranjena v Nastavitvah[\s\S]*če je koš/);
    } finally {
      simulacijaPlatforme.platforma = null;
    }
  });
});

describe("razveljavi zadnje: ukaz samo lastnika", () => {
  it("fraze; »razveljavi vnos« ostane Ctrl+Z, golo »razveljavi« in stavek z vec besedami nista ukaz; ni lokalni ukaz za MCP, postopek in vticnico", () => {
    const je = (ukazi as { jeRazveljaviZadnje?: (s: string) => boolean }).jeRazveljaviZadnje;
    assert.ok(je, "jeRazveljaviZadnje obstaja");
    for (const s of ["razveljavi zadnje", "Razveljavi zadnji zapis.", "Lina, prosim razveljavi zadnjo spremembo", "undo last", "Undo the last change",
      // besede z gumbov na kartici naloge
      sl2.orkRazveljavi, sl2.orkRazveljaviPremik, en2.orkRazveljavi, en2.orkRazveljaviPremik, "razveljavi zadnji premik", "Razveljavi zadnji premik datoteke.", "undo the last move", "undo the last file write"]) {
      assert.equal(je(s), true, s);
      assert.equal(ukazi.razberiLokalniUkaz(s), null, `${s}: ne gre skozi pot, ki jo ima tudi MCP`);
    }
    for (const s of ["razveljavi", "razveljavi vnos", "undo typing", "undo", "ne razveljavi zadnje", "razveljavi zadnje naročilo", "razveljavi zadnji premik sestanka", "undo last file move to trash", "undo last file change", "v dokumentu pise razveljavi zadnje"]) assert.equal(je(s), false, s);
    assert.deepEqual(ukazi.razberiLokalniUkaz("razveljavi vnos"), { vrsta: "tipke", tipke: "ctrl+z" });
  });

  it("pogovor: lastnikov stavek razveljavi brez modela; isti stavek iz povezave OS ne", async () => {
    const { root, proj } = await okolje();
    const token = await setupOwner("geslo-razveljavi-1234", root);
    const f = path.join(proj, "zapiski.txt");
    await writeFile(f, STARO);
    await naloga(root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO, prepisi: true })]);
    const os = await asistentPogovor("razveljavi zadnje", token, root, undefined, undefined, undefined, undefined, true);
    assert.match(os.zgodovina.at(-1)?.besedilo ?? "", /v pogovoru v oknu Line/);
    assert.equal(await readFile(f, "utf8"), NOVO);
    const r = await asistentPogovor("Razveljavi zadnje.", token, root);
    assert.match(r.zgodovina.at(-1)?.besedilo ?? "", /^Razveljavljeno\./);
    assert.equal(await readFile(f, "utf8"), STARO);
    await assert.rejects(asistentPogovor("razveljavi zadnje", "napacen", root));
  });

  it("brez gesla: stavek in gumb delujeta samo iz okna lupine", async () => {
    const { root, proj } = await okolje();
    const token = await odpriLokalnoSejo({ address: "127.0.0.1", forwardedFor: null, forwarded: null, host: "localhost:3000", origin: null, fetchSite: null }, root);
    assert.ok(token, "lokalna seja brez gesla");
    const f = path.join(proj, "zapiski.txt");
    await writeFile(f, STARO);
    const { id } = await naloga(root, [klic("zapisi_datoteko", { pot: f, vsebina: NOVO, prepisi: true })]);
    const { razveljaviKotLastnik } = await import("./razveljavi-zapis.server.ts");
    const stavek = await asistentPogovor("razveljavi zadnje", token, root);
    assert.match(stavek.zgodovina.at(-1)?.besedilo ?? "", /samo v oknu Line ali v seji z geslom/);
    const gumb = await razveljaviKotLastnik(token, false, id, root);
    assert.equal(gumb.ok, false);
    assert.match(gumb.sporocilo, /samo v oknu Line ali v seji z geslom/);
    assert.equal(await readFile(f, "utf8"), NOVO);
    const okno = await asistentPogovor("razveljavi zadnje", token, root, undefined, undefined, undefined, undefined, false, true);
    assert.match(okno.zgodovina.at(-1)?.besedilo ?? "", /^Razveljavljeno\./);
    assert.equal(await readFile(f, "utf8"), STARO);
    await assert.rejects(razveljaviKotLastnik("napacen", true, id, root));
  });

  it("gumb samo, ce je ZADNJI zapis razveljavljiv (ista logika kot streznik)", async () => {
    const { root, proj } = await okolje();
    const f = path.join(proj, "zapiski.txt");
    const g = path.join(proj, "dnevnik.txt");
    for (const x of [f, g]) await writeFile(x, STARO);
    const prepis = klic("zapisi_datoteko", { pot: f, vsebina: NOVO, prepisi: true });
    const dodaj = klic("dodaj_na_konec", { pot: g, besedilo: "sedem\n" });
    const oznake = async (klici: KlicOrodja[]) => {
      const { o, id } = await naloga(root, klici);
      return dejanjaNaloge((await o.preberi(id))!, () => "pisanje", (x) => x).map((d) => d.razveljavljivo === true);
    };
    assert.deepEqual(await oznake([prepis, dodaj]), [false, false]);
    await writeFile(f, STARO);
    assert.deepEqual(await oznake([dodaj, prepis]), [false, true]);
    const zip = { sporocila: [{ vloga: "asistent", besedilo: "", klici: [{ ...prepis, id: "1" }, { ...prepis, id: "2", ime: "shrani_nov_zip" }] }, { vloga: "orodje", id: "1", ime: "zapisi_datoteko", vsebina: "ok" }, { vloga: "orodje", id: "2", ime: "shrani_nov_zip", vsebina: "ok" }], odprti: [] };
    assert.deepEqual(dejanjaNaloge(zip as unknown as StanjeNaloge, () => "pisanje", (x) => x).map((d) => d.razveljavljivo === true), [false, false]);
  });

  it("oba vhoda v functions.ts podata zeton lupine na pravo mesto (izLupine, ne izPovezaveOS)", () => {
    const fn = readFileSync(new URL("./functions.ts", import.meta.url), "utf8");
    assert.match(fn, /razveljaviKotLastnik\(await sessionToken\(\), await zahtevaIzLupine\(\), data\.id, undefined, undefined, data\.klic\)/);
    assert.match(fn, /asistentPogovorZId\(.*data\.priponke : undefined, undefined, undefined, undefined, undefined, await zahtevaIzLupine\(\), data\?\.tipkano === true\);/);
    assert.match(fn, /function zahtevaIzLupine\(\)[\s\S]{0,200}return veljavenZetonLupine\(getRequest\(\)\.headers\.get\(GLAVA_LUPINE\), zetonLupine\(\)\);/);
  });

  it("ni orodje modela; kartica bere samo oznako streznika", async () => {
    const { root } = await okolje();
    assert.equal(orodjaLine(root).some((x) => /razveljav|undo/i.test(x.definicija.ime)), false);
    const k = readFileSync(new URL("../../components/lina2/orkestrator-kartica.tsx", import.meta.url), "utf8");
    assert.match(k, /ukazi && n\.dejanja\?\.some\(\(d\) => d\.razveljavljivo\)/);
    assert.match(k, /role=\{izid\.ok \? "status" : "alert"\}/);
  });
});
