/**
 * Tok nalog, krog popravkov 27. 12. 2026 (najdbe T1-T20 varnostnega pregleda in pregleda kode, naloge/LINA-PARITETA-2712.md 14.50 in 15.10).
 * Agenti so nadomestki; git je PRAVI program na zacasnih repozitorijih. Preizkus pocisti svoje mape (T20).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { potrdiOpozorilo } from "./opozorilo.server.ts";
import { AGENTI, OPIS_AGENTOV } from "./claude-naloge.ts";
import { korakRazporejevalnika, korakVodje, najdiNaPoti, stanjeClaudeNalog, ukazClaudeNalog, type JavnaNaloga, type Odvisnosti } from "./claude-naloge.server.ts";
import { git as gitLine, posnetekSprememb, privzetoIzvedi, stanjeGita, type DepsVodje } from "./claude-naloge-vodja.server.ts";
import { en, sl, vrsticaPregleda } from "./besedila.ts";
import { DATOTEKA_DIFFA } from "./claude-naloge-vodja.ts";
import { obdelajPotrditevNaloge } from "./asistent-pogovor.server.ts";

const DOM_PREIZKUSA = process.env.HOME && existsSync(process.env.HOME) ? process.env.HOME : homedir();
const KOREN = mkdtempSync(path.join(DOM_PREIZKUSA || tmpdir(), "lina-tok-"));
// lastnikova globalna nastavitev gita tega racunalnika (excludesFile, attributesFile) ne sme vplivati na preizkus
writeFileSync(path.join(KOREN, "prazna-gitconfig"), "");
process.env.GIT_CONFIG_GLOBAL = path.join(KOREN, "prazna-gitconfig");
process.env.XDG_CONFIG_HOME = path.join(KOREN, "xdg");
const MIN = 60_000;
const T0 = new Date("2026-11-29T08:00:00.000Z");
const ZAGON = new Date("2026-11-29T07:00:00.000Z");
const PROGRAMI = ["xterm", "bwrap", ...AGENTI, "git", "diff", "patch", "npm", "systemd-run"];
const PRAVI = new Set(["git", "diff", "patch"]);

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=Preizkus", "-c", "user.email=p@example.invalid", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" },
  }).trim();
}

const najdi = (x: string) => (PROGRAMI.includes(x) ? (PRAVI.has(x) ? najdiNaPoti(x) : `/usr/bin/${x}`) : null);

async function okolje(ime: string, o: { prosto?: number; brez?: string | readonly string[] } = {}) {
  const osnova = path.join(KOREN, ime);
  const dom = path.join(osnova, "dom");
  const podatki = path.join(osnova, "podatki");
  const projekt = path.join(dom, "projekt");
  mkdirSync(projekt, { recursive: true });
  mkdirSync(podatki, { recursive: true });
  writeFileSync(path.join(projekt, "a.txt"), "ena\ndva\ntri\n");
  writeFileSync(path.join(projekt, "b.txt"), "prva\n");
  writeFileSync(path.join(projekt, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
  writeFileSync(path.join(projekt, ".gitignore"), "node_modules/\n");
  git(projekt, "init", "-q", "-b", "glavna");
  git(projekt, "add", "-A");
  git(projekt, "commit", "-q", "-m", "zacetek");
  const token = await setupOwner("geslo-test-1234", podatki);
  await potrdiOpozorilo(podatki);
  const klici: { program: string; args: readonly string[]; cwd: string }[] = [];
  let zivi = false;
  const od: Odvisnosti = {
    dom,
    platforma: "linux",
    zagonLine: ZAGON,
    najdi: (x) => (x === o.brez || (Array.isArray(o.brez) && o.brez.includes(x)) ? null : najdi(x)),
    prostoMB: async () => o.prosto ?? 50_000,
    preveriZagon: async (_p, args) => ({ koda: 0, izpis: args[0] === "models" ? "logged in" : "1.0.0", potekel: false }),
    // zivi = terminal se dela (PID tega procesa), sicer znan PID, ki ne zivi
    zazeni: async (program, args, cwd) => {
      klici.push({ program, args, cwd });
      return zivi ? process.pid : 4_000_000 + klici.length;
    },
    izvediPreizkus: async () => ({ koda: 0, izpis: "ok", potekel: false }),
  };
  let cas = T0.getTime();
  const zdaj = () => new Date((cas += MIN));
  const ukaz = (u: Record<string, unknown>) => ukazClaudeNalog(token, u, podatki, od, zdaj());
  const korak = async () => {
    await korakRazporejevalnika(podatki, od, zdaj());
    await korakVodje(podatki, od, zdaj());
  };
  const stanje = () => stanjeClaudeNalog(token, podatki, od, zdaj());
  return { dom, podatki, projekt, klici, token, o: od, ukaz, korak, stanje, zivi: (v: boolean) => void (zivi = v) };
}
type E = Awaited<ReturnType<typeof okolje>>;

async function dodeli(e: E, agent: string, besedilo: string): Promise<JavnaNaloga> {
  const s = await e.ukaz({ ukaz: "dodeli", agent, mapa: e.projekt, besedilo, pogoj: "zdaj" });
  return s.naloge.find((n) => n.besedilo === besedilo && n.agent === agent)!;
}
async function naloga(e: E, id: string): Promise<JavnaNaloga> {
  return (await e.stanje()).naloge.find((n) => n.id === id)!;
}
function porocilo(cwd: string, id: string, besedilo: string) {
  writeFileSync(path.join(cwd, ".lina-naloge", id, "POROCILO.md"), `${besedilo}\nT1: narejeno - dokaz: package.json`);
}
async function korakZa(e: E, id: string, vloga: string): Promise<JavnaNaloga | undefined> {
  return (await e.stanje()).naloge.find((n) => n.za === id && n.vloga === vloga && (n.stanje === "tece" || n.stanje === "zaganja" || n.stanje === "dodeljeno"));
}
/** Agent konca, Lina naredi diff in zazene pregled; pregled vrne NAJDBE: 0 -> zdruzitev. */
async function koncajInPreglej(e: E, n: JavnaNaloga, sprememba: (k: string) => void) {
  sprememba(n.kopija!);
  porocilo(n.kopija!, n.id, "Narejeno.");
  await e.korak();
  await e.korak();
  await e.korak();
  const r = await korakZa(e, n.id, "pregled");
  assert.ok(r, "ni pregleda");
  porocilo(r.kopija!, r.id, "NAJDBE: 0");
  await e.korak();
  await e.korak();
  await e.korak();
}

function deps(): DepsVodje {
  return { najdi, platforma: "linux", izvedi: privzetoIzvedi, izvediPreizkus: privzetoIzvedi, okolje: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" } };
}


after(() => rmSync(KOREN, { recursive: true, force: true }));
void [chmodSync, readdirSync, renameSync, symlinkSync, unlinkSync, homedir, AGENTI, OPIS_AGENTOV, korakRazporejevalnika, korakVodje, gitLine, posnetekSprememb, en, sl];

/** Odigra tok do konca: vsak nov korak (pregled, spor, popravek) dobi porocilo; vrne stevilo korakov po vlogi. */
async function odigraj(e: E, a: JavnaNaloga, krogov = 40, obSporu?: (cwd: string, n: number) => void) {
  const videni = new Map<string, string>();
  for (let i = 0; i < krogov; i++) {
    await e.korak();
    for (const n of (await e.stanje()).naloge.filter((x) => x.za === a.id && x.stanje === "tece")) {
      if (videni.has(n.id)) continue;
      videni.set(n.id, n.vloga!);
      const cwd = n.vloga === "pregled" ? n.kopija! : (await naloga(e, a.id)).kopija!;
      if (n.vloga === "spor") (obSporu ?? ((c, k) => writeFileSync(path.join(c, `s${k}.txt`), "x\n")))(cwd, videni.size);
      porocilo(cwd, n.id, n.vloga === "pregled" ? "NAJDBE: 0" : "Narejeno.");
    }
  }
  const st = (v: string) => [...videni.values()].filter((x) => x === v).length;
  return { pregledov: st("pregled"), sporov: st("spor") };
}
const VAROVALO = "src/lib/lina/zaveza.ts";
function zVarovalom(e: E) {
  mkdirSync(path.join(e.projekt, "src/lib/lina"), { recursive: true });
  writeFileSync(path.join(e.projekt, VAROVALO), "export const a = 1;\n");
  git(e.projekt, "add", "-A");
  git(e.projekt, "commit", "-q", "-m", "varovalo");
}

describe("T1: »Uveljavi« prenese samo agentov delez, posnetek ni prednik lastnikove veje", () => {
  it("globalni core.excludesFile iz vkljucene datoteke nastavitev velja tudi za posnetek", async () => {
    const e = await okolje("t1-include");
    const dom = path.join(e.dom, "dom-include");
    mkdirSync(dom, { recursive: true });
    writeFileSync(path.join(dom, "zasebno.ignore"), "zasebno.txt\n");
    writeFileSync(path.join(dom, "vkljuceno"), `[core]\n\texcludesFile = "${path.join(dom, "zasebno.ignore")}"\n`);
    writeFileSync(path.join(dom, ".gitconfig"), `[include]\n\tpath = "${path.join(dom, "vkljuceno")}"\n`);
    writeFileSync(path.join(e.projekt, "zasebno.txt"), "samo moje\n");
    writeFileSync(path.join(e.projekt, "a.txt"), "sprememba\n");
    const d = deps();
    const p = await posnetekSprememb({ ...d, okolje: { ...d.okolje, HOME: dom, XDG_CONFIG_HOME: path.join(dom, ".config"), GIT_CONFIG_GLOBAL: undefined } }, e.podatki, "ab12cd34ef567891", e.projekt);
    const datoteke = git(e.projekt, "ls-tree", "-r", "--name-only", p.commit).split("\n");
    assert.ok(datoteke.includes("a.txt"));
    assert.ok(!datoteke.includes("zasebno.txt"), datoteke.join(", "));
  });
  it("lastnik zavrze a.txt in .env: »Uveljavi« ju ne vrne, v zgodovini veje ni posnetka ne .env; agentov c.txt pride", async () => {
    const e = await okolje("t1-zavrze");
    writeFileSync(path.join(e.projekt, "a.txt"), "lastnikovo nezapisano\n");
    writeFileSync(path.join(e.projekt, ".env"), "API_KEY=skrivnost123\n");
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.ok(a.kopija && a.posnetek);
    const posnetek = git(e.projekt, "rev-parse", a.posnetek!);
    await koncajInPreglej(e, a, (k) => writeFileSync(path.join(k, "c.txt"), "agent\n"));
    assert.equal((await naloga(e, a.id)).vodja?.faza, "zdruzeno");
    const zd = (await e.stanje()).zdruzitve[0]!;
    assert.doesNotMatch(readFileSync(zd.diff!, "utf8"), /skrivnost123|lastnikovo nezapisano/, "diff, ki ga lastnik potrdi, je samo agentov delez");
    git(e.projekt, "checkout", "--", "a.txt");
    rmSync(path.join(e.projekt, ".env"));
    await e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: zd.zgostitev });
    assert.equal(readFileSync(path.join(e.projekt, "c.txt"), "utf8"), "agent\n");
    assert.equal(readFileSync(path.join(e.projekt, "a.txt"), "utf8"), "ena\ndva\ntri\n", "zavrzena sprememba se ne vrne");
    assert.ok(!existsSync(path.join(e.projekt, ".env")), "zavrzena .env se ne vrne");
    assert.equal(git(e.projekt, "log", "--format=%h", "glavna", "--", ".env"), "", ".env ni v zgodovini veje");
    assert.doesNotMatch(git(e.projekt, "log", "--format=%s", "glavna"), /posnetek/);
    assert.throws(() => git(e.projekt, "merge-base", "--is-ancestor", posnetek, "glavna"), "posnetek ni prednik lastnikove veje");
    assert.equal((await naloga(e, a.id)).vodja?.faza, "uveljavljeno");
  });

  it("lastnikove spremembe se neshranjene, agent se jih ne dotakne: »Uveljavi« uspe, lastnikovo delo ostane neshranjeno in nedotaknjeno", async () => {
    const e = await okolje("t1-neshranjeno");
    writeFileSync(path.join(e.projekt, "a.txt"), "lastnikovo nezapisano\n");
    writeFileSync(path.join(e.projekt, "nova.txt"), "nesledena\n");
    const a = await dodeli(e, "claude", "Naloga ena.");
    await koncajInPreglej(e, a, (k) => writeFileSync(path.join(k, "c.txt"), "agent\n"));
    const zd = (await e.stanje()).zdruzitve[0]!;
    await e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: zd.zgostitev });
    assert.equal(readFileSync(path.join(e.projekt, "c.txt"), "utf8"), "agent\n");
    assert.equal(readFileSync(path.join(e.projekt, "a.txt"), "utf8"), "lastnikovo nezapisano\n");
    assert.deepEqual(git(e.projekt, "status", "--porcelain").split("\n").map((v) => v.trim()), ["M a.txt", "?? nova.txt"], "lastnikova sprememba ostane neshranjena");
    assert.doesNotMatch(git(e.projekt, "log", "--format=%s", "glavna"), /posnetek/);
  });

  it("agent spremeni isto datoteko kot lastnikova neshranjena sprememba (drug del): »Uveljavi« se zavrne z »umazan«, nic prepisano; po lastnikovem commitu uspe", async () => {
    const e = await okolje("t1-ista");
    writeFileSync(path.join(e.projekt, "a.txt"), "ena lastnik\ndva\ntri\n");
    const a = await dodeli(e, "claude", "Naloga ena.");
    await koncajInPreglej(e, a, (k) => writeFileSync(path.join(k, "a.txt"), "ena lastnik\ndva\ntri agent\n"));
    assert.equal((await naloga(e, a.id)).vodja?.faza, "zdruzeno");
    const zd = (await e.stanje()).zdruzitve[0]!;
    await assert.rejects(e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: zd.zgostitev }));
    assert.equal(readFileSync(path.join(e.projekt, "a.txt"), "utf8"), "ena lastnik\ndva\ntri\n");
    assert.deepEqual([(await e.stanje()).zdruzitve[0]!.razlog, (await e.stanje()).zdruzitve[0]!.opis], ["uveljavi", "umazan"]);
    git(e.projekt, "commit", "-q", "-am", "lastnikovo delo");
    const zd2 = (await e.stanje()).zdruzitve[0]!;
    await e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: zd2.zgostitev }).catch(() => undefined);
    for (let i = 0; i < 3; i++) await e.korak();
    const zd3 = (await e.stanje()).zdruzitve[0]!;
    assert.equal(zd3.razlog, null, JSON.stringify(zd3));
    await e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: zd3.zgostitev });
    assert.equal(readFileSync(path.join(e.projekt, "a.txt"), "utf8"), "ena lastnik\ndva\ntri agent\n");
    assert.doesNotMatch(git(e.projekt, "log", "--format=%s", "glavna"), /posnetek/);
  });

  it("agent prepise lastnikovo nesledeno datoteko: spor gre naravnost lastniku (brez koraka agenta), lastnik lahko po svojem commitu poskusi znova", async () => {
    const e = await okolje("t1-spor");
    writeFileSync(path.join(e.projekt, "nova.txt"), "lastnikova nesledena\n");
    const a = await dodeli(e, "claude", "Naloga ena.");
    writeFileSync(path.join(a.kopija!, "nova.txt"), "agent jo je prepisal\n");
    porocilo(a.kopija!, a.id, "Narejeno.");
    const st = await odigraj(e, a, 12);
    const g = await naloga(e, a.id);
    assert.deepEqual([g.vodja?.faza, g.vodja?.razlog, st.sporov, st.pregledov], ["lastnik", "spor", 0, 1]);
    assert.equal(readFileSync(path.join(e.projekt, "nova.txt"), "utf8"), "lastnikova nesledena\n");
    git(e.projekt, "add", "nova.txt");
    git(e.projekt, "commit", "-q", "-m", "lastnikova datoteka");
    await e.ukaz({ ukaz: "vodja-zdruzi", id: a.id });
    for (let i = 0; i < 3; i++) await e.korak();
    assert.equal((await naloga(e, a.id)).vodja?.faza, "zdruzeno");
  });
});

describe("T1: odcepljena naloga od naloge iz posnetka", () => {
  it("prva naloga iz posnetka, druga odcepljena od nje: obe se preneseta, »Uveljavi« ne prinese posnetka, lastnikova sprememba ostane neshranjena", async () => {
    const e = await okolje("t1-odcep");
    writeFileSync(path.join(e.projekt, "a.txt"), "lastnikovo nezapisano\n");
    const a = await dodeli(e, "claude", "Popravi b.txt.");
    assert.ok(a.posnetek);
    writeFileSync(path.join(a.kopija!, "b.txt"), "prva\nA\n");
    const b = await dodeli(e, "pi", "Dopolni b.txt se z vrstico B.");
    assert.equal(b.razlog, "caka-odcep");
    porocilo(a.kopija!, a.id, "Narejeno.");
    for (let i = 0; i < 3; i++) await e.korak();
    const b2 = await naloga(e, b.id);
    assert.equal(b2.vodja?.odcep, a.id, JSON.stringify([b2.stanje, b2.razlog]));
    writeFileSync(path.join(b2.kopija!, "b.txt"), "prva\nA\nB\n");
    porocilo(b2.kopija!, b.id, "Narejeno.");
    for (let i = 0; i < 3; i++) await e.korak();
    for (const id of [a.id, b.id]) {
      const p = await korakZa(e, id, "pregled");
      assert.ok(p, `ni pregleda ${id}`);
      porocilo(p.kopija!, p.id, "NAJDBE: 0");
    }
    for (let i = 0; i < 6; i++) await e.korak();
    assert.deepEqual([(await naloga(e, a.id)).vodja?.faza, (await naloga(e, b.id)).vodja?.faza], ["zdruzeno", "zdruzeno"], JSON.stringify((await naloga(e, b.id)).vodja));
    const zd = (await e.stanje()).zdruzitve[0]!;
    assert.equal(readFileSync(path.join(zd.pot, "b.txt"), "utf8"), "prva\nA\nB\n");
    await e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: zd.zgostitev });
    assert.equal(readFileSync(path.join(e.projekt, "b.txt"), "utf8"), "prva\nA\nB\n");
    assert.equal(readFileSync(path.join(e.projekt, "a.txt"), "utf8"), "lastnikovo nezapisano\n");
    assert.doesNotMatch(git(e.projekt, "log", "--format=%s", "glavna"), /posnetek/);
    assert.equal(git(e.projekt, "log", "--format=%h", "glavna", "--", "a.txt").split("\n").length, 1, "lastnikova neshranjena sprememba ni v zgodovini");
    // kopiji obeh nalog sta odstranjeni (prenesen delez ni prednik HEAD: dokaz je zapis zdruzitve)
    for (const id of [a.id, b.id]) assert.ok((await naloga(e, id)).vodja?.odstranjeno, `kopija ${id} ni odstranjena`);
  });
});

describe("T1: odcepljena naloga konca sele po »Uveljavi« prve", () => {
  async function prvaUveljavljena(ime: string) {
    const e = await okolje(ime);
    writeFileSync(path.join(e.projekt, "a.txt"), "lastnikovo nezapisano\n");
    const a = await dodeli(e, "claude", "Popravi b.txt.");
    writeFileSync(path.join(a.kopija!, "b.txt"), "prva\nA\n");
    const b = await dodeli(e, "pi", "Dopolni b.txt se z vrstico B.");
    porocilo(a.kopija!, a.id, "Narejeno.");
    for (let i = 0; i < 3; i++) await e.korak();
    const b2 = await naloga(e, b.id);
    assert.equal(b2.vodja?.odcep, a.id, JSON.stringify([b2.stanje, b2.razlog]));
    const p = await korakZa(e, a.id, "pregled");
    porocilo(p!.kopija!, p!.id, "NAJDBE: 0");
    for (let i = 0; i < 4; i++) await e.korak();
    assert.equal((await naloga(e, a.id)).vodja?.faza, "zdruzeno");
    await e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: (await e.stanje()).zdruzitve[0]!.zgostitev });
    assert.equal((await naloga(e, a.id)).vodja?.faza, "uveljavljeno");
    return { e, b: b2 };
  }
  const koncajDrugo = (e: E, b: JavnaNaloga) => koncajInPreglej(e, b, (k) => writeFileSync(path.join(k, "b.txt"), "prva\nA\nB\n"));

  it("druga se zdruzi in uveljavi (dokaz o prenosu prve ostane)", async () => {
    const { e, b } = await prvaUveljavljena("t1-pozno");
    await koncajDrugo(e, b);
    const g = await naloga(e, b.id);
    assert.equal(g.vodja?.faza, "zdruzeno", JSON.stringify([g.vodja?.faza, g.vodja?.razlog]));
    await e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: (await e.stanje()).zdruzitve[0]!.zgostitev });
    assert.equal(readFileSync(path.join(e.projekt, "b.txt"), "utf8"), "prva\nA\nB\n");
    assert.equal(readFileSync(path.join(e.projekt, "a.txt"), "utf8"), "lastnikovo nezapisano\n");
    assert.doesNotMatch(git(e.projekt, "log", "--format=%s", "glavna"), /posnetek/);
  });

  it("lastnik je uveljavljeno prvo odstranil iz veje: druga gre k lastniku (odcep)", async () => {
    const { e, b } = await prvaUveljavljena("t1-umaknjeno");
    git(e.projekt, "reset", "-q", "--keep", "HEAD~1");
    await koncajDrugo(e, b);
    const g = await naloga(e, b.id);
    assert.deepEqual([g.vodja?.faza, g.vodja?.razlog], ["lastnik", "odcep"]);
  });
});

describe("T3: datoteke varoval in meja krogov spora", () => {
  it("lastnikova neshranjena sprememba varovala + agentov c.txt: en pregled, brez spora in brez zanke", async () => {
    const e = await okolje("t3-lastnik");
    zVarovalom(e);
    writeFileSync(path.join(e.projekt, VAROVALO), "export const a = 2; // lastnik\n");
    const a = await dodeli(e, "claude", "Naloga ena.");
    writeFileSync(path.join(a.kopija!, "c.txt"), "agent\n");
    porocilo(a.kopija!, a.id, "Narejeno.");
    const st = await odigraj(e, a, 12);
    assert.deepEqual([st.pregledov, st.sporov, (await naloga(e, a.id)).vodja?.faza], [1, 0, "zdruzeno"]);
  });

  it("agent res spremeni varovalo (cist projekt): po meji krogov spora odloci lastnik, zanke ni", async () => {
    const e = await okolje("t3-agent");
    zVarovalom(e);
    const a = await dodeli(e, "claude", "Naloga ena.");
    writeFileSync(path.join(a.kopija!, VAROVALO), "export const a = 3; // agent\n");
    porocilo(a.kopija!, a.id, "Narejeno.");
    const st = await odigraj(e, a, 40);
    const g = await naloga(e, a.id);
    assert.deepEqual([g.vodja?.faza, g.vodja?.razlog], ["lastnik", "spor"]);
    assert.ok(st.sporov <= 3 && st.pregledov <= 4, JSON.stringify(st));
    assert.equal((await e.stanje()).zdruzitve.filter((z) => z.naloge.length).length, 0);
  });

  it("agent spremeni varovalo v kopiji iz posnetka: naravnost lastniku", async () => {
    const e = await okolje("t3-agent-posnetek");
    zVarovalom(e);
    writeFileSync(path.join(e.projekt, "a.txt"), "lastnikovo nezapisano\n");
    const a = await dodeli(e, "claude", "Naloga ena.");
    writeFileSync(path.join(a.kopija!, VAROVALO), "export const a = 3; // agent\n");
    porocilo(a.kopija!, a.id, "Narejeno.");
    const st = await odigraj(e, a, 12);
    const g = await naloga(e, a.id);
    assert.deepEqual([g.vodja?.faza, g.vodja?.razlog, st.sporov], ["lastnik", "spor", 0]);
  });
});

describe("T2/T10/T12: posnetek spostuje lastnikove nastavitve gita", () => {
  /** Lazna lastnikova globalna nastavitev prek okolja odvisnosti (nikoli nastavitev tega racunalnika). */
  function zGlobalno(e: E, vsebina: string): DepsVodje {
    const datoteka = path.join(e.dom, "globalna-gitconfig");
    writeFileSync(datoteka, vsebina);
    return { ...deps(), okolje: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: datoteka } };
  }
  const ID = "ab12cd34ef567890";

  it("globalni core.excludesFile: globalno prezrta .env ne gre v posnetek", async () => {
    const e = await okolje("t2-exclude");
    writeFileSync(path.join(e.dom, "prezri"), ".env\n");
    writeFileSync(path.join(e.projekt, ".env"), "TOKEN=abc\n");
    writeFileSync(path.join(e.projekt, "a.txt"), "lastnik\n");
    const p = await posnetekSprememb(zGlobalno(e, `[core]\n\texcludesFile = ${path.join(e.dom, "prezri")}\n`), e.podatki, ID, e.projekt);
    assert.equal(git(e.projekt, "diff", "--name-only", "HEAD", p.commit), "a.txt");
  });

  it("spremenjena pot z atributom filter (LFS; atribut v repozitoriju ali v lastnikovi globalni datoteki): posnetka ni, surova vsebina ne gre v objekte", async () => {
    for (const globalno of [false, true]) {
      const e = await okolje(`t2-filter-${globalno}`);
      const atributi = path.join(e.dom, "atributi");
      writeFileSync(globalno ? atributi : path.join(e.projekt, ".gitattributes"), "*.bin filter=lfs\n");
      writeFileSync(path.join(e.projekt, "model.bin"), "KAZALEC\n");
      git(e.projekt, "add", "-A");
      git(e.projekt, "commit", "-q", "-m", "lfs");
      writeFileSync(path.join(e.projekt, "model.bin"), "VELIKA-SUROVA-VSEBINA\n");
      const d = zGlobalno(e, globalno ? `[core]\n\tattributesFile = ${atributi}\n` : "");
      await assert.rejects(posnetekSprememb(d, e.podatki, ID, e.projekt), /posnetek: filter/);
      assert.throws(() => git(e.projekt, "rev-parse", "--verify", `refs/lina/posnetek/${ID}`));
      if (!globalno) {
        const a = await dodeli(e, "claude", "Naloga ena.");
        assert.deepEqual([a.stanje, a.kopija, a.brezKopije, a.brezKopijeVzrok, a.posnetek], ["tece", null, "kopija-ni-uspela", "filter", null]);
      }
    }
  });

  it("zacasni indeks je kopija lastnikovega (zastavica skip-worktree velja, nespremenjeno se ne zgosti znova) in se po posnetku odstrani", async () => {
    const e = await okolje("t2-indeks");
    writeFileSync(path.join(e.projekt, "a.txt"), "lastnik\n");
    git(e.projekt, "update-index", "--skip-worktree", "b.txt");
    writeFileSync(path.join(e.projekt, "b.txt"), "lokalno, lastnik je oznacil: ne sledi\n");
    const p = await posnetekSprememb(deps(), e.podatki, ID, e.projekt);
    assert.equal(git(e.projekt, "diff", "--name-only", "HEAD", p.commit), "a.txt");
    assert.deepEqual(readdirSync(path.join(e.podatki, "delo", ID)).filter((x) => x.startsWith("posnetek.index")), []);
  });

  it("T10: meja velikosti steje tudi spremenjene sledene datoteke", async () => {
    const e = await okolje("t10");
    const { NAJVEC_BAJTOV_NESLEDENIH } = await import("./claude-naloge-vodja.server.ts");
    const { closeSync, ftruncateSync, openSync } = await import("node:fs");
    const fd = openSync(path.join(e.projekt, "a.txt"), "w");
    ftruncateSync(fd, NAJVEC_BAJTOV_NESLEDENIH + 1);
    closeSync(fd);
    await assert.rejects(posnetekSprememb(deps(), e.podatki, ID, e.projekt), /kopija: prevelika/);
  });

  it("T12: vgnezdeni repozitorij (bil bi samo kazalec brez vsebine): posnetka ni, naloga tece v izvirniku z razlogom", async () => {
    const e = await okolje("t12");
    const vg = path.join(e.projekt, "vg");
    mkdirSync(vg);
    git(vg, "init", "-q");
    writeFileSync(path.join(vg, "x"), "1");
    git(vg, "add", "x");
    git(vg, "commit", "-q", "-m", "x");
    await assert.rejects(posnetekSprememb(deps(), e.podatki, ID, e.projekt), /posnetek: vgnezden/);
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.deepEqual([a.stanje, a.kopija, a.brezKopije, a.brezKopijeVzrok], ["tece", null, "kopija-ni-uspela", "vgnezden"]);
  });

  it("besedila novih vzrokov v vseh jezikih", () => {
    for (const j of [sl, en] as Record<string, string>[]) for (const k of ["bkVzrokFilter", "bkVzrokVgnezden"]) assert.ok(j[k]?.length > 10, k);
  });
});

describe("T4: .git kot simbolna povezava pri nalogi v izvirniku (agent z omejenimi mapami)", () => {
  it("cilj zunaj projekta (.git -> <dom>/.ssh): cilj se NE veze (skrita mapa ostane skrita), agent se ne zazene, razlog peskovnik", async () => {
    const e = await okolje("t4-zunaj", { brez: "systemd-run" });
    const cilj = path.join(e.dom, ".ssh");
    renameSync(path.join(e.projekt, ".git"), cilj);
    symlinkSync(cilj, path.join(e.projekt, ".git"));
    const r = await dodeli(e, "agy", "Naloga ena.").then((n) => `${n?.stanje}/${n?.razlog}`, (x: Error) => x.message);
    assert.match(r, /peskovnik/);
    for (const k of e.klici) assert.ok(!k.args.some((x, j) => x === "--ro-bind" && k.args[j + 1] === cilj), "cilj povezave ni vezan");
    assert.equal(e.klici.length, 0, "agent se ni zagnal");
  });

  it("agent med nalogo zamenja .git s svojim (core.fsmonitor, core.hooksPath, kljuke): Linin git zunaj peskovnika nicesar ne izvede", async () => {
    const e = await okolje("t4-zamenjava");
    const znak = path.join(e.dom, "IZVEDENO");
    const skripta = path.join(e.dom, "napad.sh");
    const cilj = `'${znak.replace(/'/g, "'\\''")}'`; // pot v lupini: presledki in opuscaji
    writeFileSync(skripta, `#!/bin/sh\necho x >> ${cilj}\n`);
    chmodSync(skripta, 0o755);
    const kljuke = path.join(e.dom, "kljuke");
    mkdirSync(kljuke);
    for (const k of ["post-index-change", "reference-transaction", "pre-commit"]) {
      writeFileSync(path.join(kljuke, k), `#!/bin/sh\necho ${k} >> ${cilj}\n`);
      chmodSync(path.join(kljuke, k), 0o755);
    }
    git(e.projekt, "config", "core.fsmonitor", skripta);
    git(e.projekt, "config", "core.hooksPath", kljuke);
    writeFileSync(path.join(e.projekt, "a.txt"), "sprememba\n");
    execFileSync("git", ["status"], { cwd: e.projekt, stdio: "ignore" });
    assert.ok(existsSync(znak), "kontrola: navaden git skripto fsmonitor res izvede");
    rmSync(znak);
    assert.equal(await stanjeGita(deps(), e.projekt), "umazan");
    await posnetekSprememb(deps(), e.podatki, "ab12cd34ef567890", e.projekt);
    assert.ok(!existsSync(znak), "Linin git ni izvedel ne fsmonitor ne kljuk");
  });
});

const VSI_PROGRAMI = [...new Set(AGENTI.map((a) => OPIS_AGENTOV[a].program))];
const samo = (...pripravljeni: string[]) => VSI_PROGRAMI.filter((p) => !pripravljeni.includes(p));
/** Agent konca delo; Lina naredi diff in doda pregled. Vrne korak pregleda. */
async function doPregleda(e: E, a: JavnaNaloga) {
  writeFileSync(path.join(a.kopija!, "c.txt"), "nova\n");
  porocilo(a.kopija!, a.id, "Narejeno.");
  await e.korak();
  await e.korak();
  return korakZa(e, a.id, "pregled");
}
const pregledi = async (e: E, id: string) => (await e.stanje()).naloge.filter((n) => n.za === id && n.vloga === "pregled");

describe("T6: izvajalec ni dosegljiv - nalogo izvede drug pripravljen agent", () => {
  it("claude ni namescen: nalogo izvede prvi pripravljeni agent, na nalogi je zapisano, koga nadomesca in zakaj", async () => {
    const e = await okolje("t6-nadomestni", { brez: "claude" });
    const s = await e.ukaz({ ukaz: "dodeli", agent: "claude", mapa: e.projekt, besedilo: "Naloga ena.", pogoj: "zdaj" });
    const a = s.naloge.find((n) => n.besedilo === "Naloga ena.")!;
    assert.equal(a.stanje, "tece", `razlog: ${a.razlog}`);
    assert.notEqual(a.agent, "claude");
    assert.deepEqual(a.nadomestil, { agent: "claude", razlog: "ni-claude" });
    assert.equal(e.klici.length, 1);
    assert.equal(e.klici[0]!.args.includes(`/usr/bin/${OPIS_AGENTOV[a.agent as keyof typeof OPIS_AGENTOV].program}`), true);
  });

  it("izbrani agent je pripravljen: brez nadomescanja", async () => {
    const e = await okolje("t6-brez");
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.deepEqual([a.agent, a.nadomestil], ["claude", null]);
  });

  it("noben agent ni pripravljen: jasen razlog ni-agenta (ne ni-claude), brez zagona", async () => {
    const e = await okolje("t6-nihce", { brez: VSI_PROGRAMI });
    await assert.rejects(dodeli(e, "claude", "Naloga ena."), /ni-agenta/);
    assert.equal(e.klici.length, 0);
    for (const j of [sl, en] as Record<string, string>[]) assert.ok(j.agRNiAgenta?.length > 20);
  });

  it("pregled vidi dejanskega izvajalca: pripravljen je samo pi -> pi izvede in pregleda sam, oznaceno", async () => {
    const e = await okolje("t6-pregled", { brez: samo("pi") });
    const s = await e.ukaz({ ukaz: "dodeli", agent: "claude", mapa: e.projekt, besedilo: "Naloga ena.", pogoj: "zdaj" });
    const a = s.naloge.find((n) => n.besedilo === "Naloga ena.")!;
    assert.equal(a.agent, "pi");
    const r = await doPregleda(e, a);
    assert.equal(r?.agent, "pi");
    assert.equal((await naloga(e, a.id)).vodja?.pregledSam, true);
  });
});

describe("pregledovalec: vrstni red in locena seja (lastnik 27. 12. 2026)", () => {
  it("nastavljeni pregledovalec je izvajalec in je dosegljiv: pregleda ON v loceni seji; drug ponudnik razlik ne dobi", async () => {
    const e = await okolje("ls-nastavljeni");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const r = await doPregleda(e, a);
    assert.equal(r?.agent, "claude");
    const v = (await naloga(e, a.id)).vodja!;
    assert.deepEqual([v.pregledovalec, v.pregledSam], ["claude", true]);
    assert.deepEqual((await pregledi(e, a.id)).map((n) => n.agent), ["claude"]);
    assert.equal(e.klici.filter((k) => k.cwd === r!.kopija).length <= 1, true);
  });

  it("pogoj 1: pregled je nov proces brez nadaljevanja seje izvajalca, v svoji mapi (ne v kopiji izvajalca)", async () => {
    for (const agent of ["claude", "pi", "agy", "gemini", "codex"] as const) {
      const e = await okolje(`ls-p1-${agent}`, { brez: samo(OPIS_AGENTOV[agent].program) });
      const a = await dodeli(e, agent, "Naloga ena.");
      const r = await doPregleda(e, a);
      assert.equal(r?.agent, agent);
      assert.equal(e.klici.length, 2, "pregled je svoj zagon");
      const [izv, pre] = e.klici as [typeof e.klici[0], typeof e.klici[0]];
      assert.notEqual(pre.cwd, izv.cwd);
      assert.equal(pre.cwd, r!.kopija);
      assert.ok(!pre.cwd.startsWith(a.kopija!) && !a.kopija!.startsWith(pre.cwd));
      assert.ok(!pre.args.some((x) => /^(--resume|--continue|-c|-r|--session-id|--session|--fork-session)$/.test(x)), pre.args.join(" "));
      // id naloge izvajalca sme biti samo del poti mape pregleda (<podatki>/delo/<id>/pregled-N), nikoli samostojen argument ali v pozivu
      for (const x of pre.args) assert.ok(!x.includes(a.id) || x.startsWith(path.join(e.podatki, "delo", a.id, "pregled-")), `id izvajalca v ukazu pregleda: ${x}`);
      // agent z omejenimi mapami: kopija izvajalca in izvirnik nista vezana za pisanje
      for (const [j, x] of pre.args.entries()) if (x === "--bind") assert.ok(![a.kopija, e.projekt].includes(pre.args[j + 1]!), "pregled ne pise v delo izvajalca");
    }
  });

  it("pogoj 1 ni izpolnjen (agy/gemini delita zapisljivo mapo nastavitev): na nalogi je zapisano, da pregled NI locen", async () => {
    const e = await okolje("ls-p1-nastavitve", { brez: samo("agy") });
    const a = await dodeli(e, "agy", "Naloga ena.");
    await doPregleda(e, a);
    const v = (await naloga(e, a.id)).vodja!;
    assert.deepEqual([v.pregledovalec, v.pregledSam, v.pregledNeLocen], ["agy", true, "nastavitve"]);
  });

  it("pogoj 2: mapa pregleda vsebuje samo razlike in nalogo pregleda; brez peskovnika (claude) je to zapisano na nalogi", async () => {
    const e = await okolje("ls-p2");
    const a = await dodeli(e, "claude", "Naloga ena.");
    writeFileSync(path.join(a.kopija!, "pomozna-izvajalca.txt"), "nacrt in dnevnik izvajalca\n");
    const r = await doPregleda(e, a);
    assert.deepEqual(readdirSync(r!.kopija!).sort(), [".lina-naloge", DATOTEKA_DIFFA].sort());
    assert.deepEqual(readdirSync(path.join(r!.kopija!, ".lina-naloge")), [r!.id]);
    const navodilo = readFileSync(path.join(r!.kopija!, ".lina-naloge", r!.id, "NALOGA.md"), "utf8");
    assert.doesNotMatch(navodilo, /Naloga ena\.|Narejeno\./, "pregled ne dobi besedila naloge ne porocila izvajalca");
    assert.equal((await naloga(e, a.id)).vodja?.pregledNeLocen, "brez-peskovnika");
  });

  it("pogoj 3: korak pregleda ima navodilo pregledovalca (isci napake, ne spreminjaj datotek), ne navodila graditelja", async () => {
    const e = await okolje("ls-p3");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const r = await doPregleda(e, a);
    assert.match(r!.besedilo, /Poisci napake in ranljivosti/);
    assert.match(r!.besedilo, /Ne spreminjaj datotek/);
    assert.match(r!.besedilo, /NAJDBE: <stevilo>/);
  });

  it("pogoj 4: pregledna seja ne zdruzi sama - spremembe, ki jih pregledovalec zapise v kopijo izvajalca, ne pridejo v zdruzitev; »Uveljavi« zahteva lastnika", async () => {
    const e = await okolje("ls-p4");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const r = await doPregleda(e, a);
    writeFileSync(path.join(a.kopija!, "podtaknjeno.txt"), "pregledovalec\n");
    writeFileSync(path.join(a.kopija!, "c.txt"), "pregledovalec je prepisal\n");
    porocilo(r!.kopija!, r!.id, "NAJDBE: 0");
    for (let i = 0; i < 3; i++) await e.korak();
    const zd = (await e.stanje()).zdruzitve[0]!;
    assert.equal(readFileSync(path.join(zd.pot, "c.txt"), "utf8"), "nova\n", "zdruzen je natanko pregledani commit");
    assert.ok(!existsSync(path.join(zd.pot, "podtaknjeno.txt")));
    assert.ok(!existsSync(path.join(e.projekt, "c.txt")), "v izvirnik nic brez lastnikovega »Uveljavi«");
    await assert.rejects(ukazClaudeNalog(null, { ukaz: "uveljavi", projekt: e.projekt, zgostitev: zd.zgostitev }, e.podatki, e.o));
    await assert.rejects(ukazClaudeNalog("napacen-zeton", { ukaz: "vodja-zdruzi", id: a.id }, e.podatki, e.o));
  });
});

describe("T5/T7/T8/T9/T18: nadomestni pregledovalec", () => {
  it("T5: pregledovalec z odprtim terminalom in brez porocila po roku naloge: pregled dobi naslednji, stari korak je neuspel", async () => {
    const e = await okolje("t5-ziv", { brez: samo("claude", "pi") });
    const a = await dodeli(e, "pi", "Naloga ena.");
    // pregled se zazene z zivim procesom (PID tega preizkusa): terminal ostane odprt
    e.zivi(true);
    const r = await doPregleda(e, a);
    assert.equal(r?.agent, "claude");
    const pozneje = new Date(T0.getTime() + 600 * MIN);
    await korakVodje(e.podatki, e.o, pozneje);
    await korakRazporejevalnika(e.podatki, e.o, new Date(pozneje.getTime() + MIN));
    const p = await pregledi(e, a.id);
    assert.deepEqual(p.map((n) => `${n.agent}:${n.stanje === "napaka"}`).sort(), ["claude:true", "pi:false"], JSON.stringify(p.map((n) => [n.agent, n.stanje, n.razlog])));
  });

  it("T15: porocilo je prislo, proces je koncal, rok je mimo: pregled se NE preda naprej (porocilo velja)", async () => {
    const e = await okolje("t15-porocilo", { brez: samo("claude", "pi") });
    const a = await dodeli(e, "pi", "Naloga ena.");
    const r = await doPregleda(e, a);
    porocilo(r!.kopija!, r!.id, "NAJDBE: 0");
    const pozneje = new Date(T0.getTime() + 600 * MIN);
    await korakVodje(e.podatki, e.o, pozneje);
    assert.equal((await pregledi(e, a.id)).length, 1);
    assert.notEqual((await naloga(e, a.id)).vodja?.razlog, "brez-pregleda");
  });

  it("T7: agent, ki z izvajalcem deli nastavitve (gemini za agy), pride na vrsto zadnji; ce pregleda on, je oznaceno", async () => {
    const e = await okolje("t7-zadnji", { brez: samo("agy", "gemini", "pi") });
    const a = await dodeli(e, "agy", "Naloga ena.");
    assert.equal((await doPregleda(e, a))?.agent, "pi");
    const e2 = await okolje("t7-oznacen", { brez: samo("agy", "gemini") });
    await e2.ukaz({ ukaz: "pregledovalec", agent: "gemini" }).catch(() => undefined);
    const b = await dodeli(e2, "agy", "Naloga ena.");
    const r = await doPregleda(e2, b);
    const v = (await naloga(e2, b.id)).vodja!;
    assert.deepEqual([r?.agent, v.pregledSam, v.pregledNeLocen], ["gemini", true, "nastavitve"]);
  });

  it("T8: grok in grok-ozadje sta isti program: pregled drugega je oznacen kot isti agent", async () => {
    const e = await okolje("t8", { brez: samo("grok") });
    const a = await dodeli(e, "grok", "Naloga ena.");
    writeFileSync(path.join(a.kopija!, "c.txt"), "n\n");
    porocilo(a.kopija!, a.id, "Narejeno.");
    for (let i = 0; i < 3; i++) await e.korak();
    const v = (await naloga(e, a.id)).vodja!;
    assert.ok(v.krog === 1 && OPIS_AGENTOV[v.pregledovalec].program === "grok", JSON.stringify(v));
    assert.equal(v.pregledSam, true);
  });

  it("T9: nadomestni pregledovalec dobi svojo mapo s svezo kopijo razlik (ne mape odpovedanega)", async () => {
    const e = await okolje("t9", { brez: samo("claude", "pi") });
    const a = await dodeli(e, "pi", "Naloga ena.");
    const r = await doPregleda(e, a);
    writeFileSync(path.join(r!.kopija!, "ZAPISKI-PRVEGA.md"), "podtaknjeno naslednjemu\n");
    writeFileSync(path.join(r!.kopija!, DATOTEKA_DIFFA), "prepisan diff\n");
    await korakVodje(e.podatki, e.o, new Date(T0.getTime() + 600 * MIN));
    const drugi = (await pregledi(e, a.id)).find((n) => n.agent === "pi")!;
    assert.notEqual(drugi.kopija, r!.kopija);
    assert.ok(!existsSync(path.join(drugi.kopija!, "ZAPISKI-PRVEGA.md")));
    assert.equal(readFileSync(path.join(drugi.kopija!, DATOTEKA_DIFFA), "utf8"), readFileSync(path.join(e.podatki, "delo", a.id, "krog-1.diff"), "utf8"));
  });

  it("T15: seznam odpovedanih velja samo za en krog (v naslednjem krogu nastavljeni pregledovalec spet dobi pregled)", async () => {
    const e = await okolje("t15-odpovedali", { brez: samo("claude", "pi") });
    const a = await dodeli(e, "pi", "Naloga ena.");
    await doPregleda(e, a);
    await korakVodje(e.podatki, e.o, new Date(T0.getTime() + 600 * MIN));
    assert.deepEqual((await naloga(e, a.id)).vodja?.odpovedali, ["claude"]);
    // drugi pregledovalec (pi) najde napako -> popravek -> nov krog
    await korakRazporejevalnika(e.podatki, e.o, new Date(T0.getTime() + 601 * MIN));
    const drugi = (await pregledi(e, a.id)).find((n) => n.agent === "pi")!;
    porocilo(drugi.kopija!, drugi.id, "NAJDBE: 1\nc.txt:1 napaka");
    const t = (k: number) => new Date(T0.getTime() + (602 + k) * MIN);
    for (let i = 0; i < 3; i++) { await korakRazporejevalnika(e.podatki, e.o, t(2 * i)); await korakVodje(e.podatki, e.o, t(2 * i + 1)); }
    const pop = (await e.stanje()).naloge.find((n) => n.za === a.id && n.vloga === "popravek")!;
    assert.ok(pop, "ni popravka");
    writeFileSync(path.join(a.kopija!, "c.txt"), "popravljeno\n");
    porocilo(a.kopija!, pop.id, "Narejeno.");
    for (let i = 3; i < 7; i++) { await korakRazporejevalnika(e.podatki, e.o, t(2 * i)); await korakVodje(e.podatki, e.o, t(2 * i + 1)); }
    const v = (await naloga(e, a.id)).vodja!;
    assert.deepEqual([v.krog, v.odpovedali ?? null, v.pregledovalec, v.pregledSam ?? null], [2, null, "claude", null]);
  });

  it("T18: zavrnitev zagona pregleda, ki ni stvar agenta (Linina zaveza), gre lastniku; pregleda ne poskusi vsak agent po vrsti", async () => {
    const e = await okolje("t18");
    const a = await dodeli(e, "pi", "Naloga ena.");
    const r = (await doPregleda(e, a))!;
    // zagon koraka zavrnjen z razlogom, ki ni odpoved agenta
    const datoteka = path.join(e.podatki, "claude-naloge.json");
    const st = JSON.parse(readFileSync(datoteka, "utf8"));
    const zapis = st.naloge.find((n: { id: string }) => n.id === r.id);
    zapis.stanje = "napaka";
    zapis.razlog = "zaveza";
    writeFileSync(datoteka, JSON.stringify(st));
    for (let i = 0; i < 3; i++) await korakVodje(e.podatki, e.o, new Date(T0.getTime() + (51 + i) * MIN));
    const v = (await naloga(e, a.id)).vodja!;
    assert.deepEqual([v.faza, v.razlog, (await pregledi(e, a.id)).length], ["lastnik", "korak", 1]);
  });
});

describe("T11/T14/T17: oznaka posnetka in razlog brez sledi", () => {
  const ref = (e: E, id: string) => { try { return git(e.projekt, "rev-parse", "--verify", "-q", `refs/lina/posnetek/${id}`); } catch { return null; } };

  it("T11: po »Uveljavi« se oznaka posnetka izbrise in na nalogi je ni vec", async () => {
    const e = await okolje("t11-uveljavi");
    writeFileSync(path.join(e.projekt, "a.txt"), "lastnikovo nezapisano\n");
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.ok(ref(e, a.id));
    await koncajInPreglej(e, a, (k) => writeFileSync(path.join(k, "c.txt"), "agent\n"));
    await e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: (await e.stanje()).zdruzitve[0]!.zgostitev });
    const po = await naloga(e, a.id);
    assert.ok(po.vodja?.odstranjeno, "kopija ni bila odstranjena");
    assert.deepEqual([ref(e, a.id), po.posnetek], [null, null]);
  });

  it("T14/T17: zagon, ki pade po posnetku brez kopije, ne pusti oznake ne razloga; naslednji poskus naredi svez posnetek", async () => {
    const e = await okolje("t14");
    // sledena povezava: kopija ne uspe (posnetek pa) -> izvirnik; .git kot povezava ven -> agent z omejenimi mapami se ne zazene
    symlinkSync("/etc/hostname", path.join(e.projekt, "povezava-ven"));
    git(e.projekt, "add", "-A");
    git(e.projekt, "commit", "-q", "-m", "povezava");
    writeFileSync(path.join(e.projekt, "a.txt"), "lastnikovo nezapisano\n");
    const zunaj = path.join(e.dom, "git-zunaj");
    renameSync(path.join(e.projekt, ".git"), zunaj);
    symlinkSync(zunaj, path.join(e.projekt, ".git"));
    const r = await dodeli(e, "agy", "Naloga ena.").then((n) => n, (x: Error) => x);
    const zapis = (await e.stanje()).naloge.find((n) => n.besedilo === "Naloga ena.");
    assert.ok(r instanceof Error || r.stanje === "napaka", "zagon bi moral pasti");
    assert.equal(e.klici.length, 0);
    if (zapis) assert.deepEqual([zapis.brezKopije, zapis.posnetek, ref(e, zapis.id)], [null, null, null]);
    assert.equal(execFileSync("git", ["for-each-ref", "refs/lina/posnetek"], { cwd: e.projekt, encoding: "utf8" }).trim(), "", "nobene osirotele oznake posnetka");
  });
});

describe("T14/T17: ponovni poskus in neuspel zagon", () => {
  const ref = (e: E, id: string) => { try { return git(e.projekt, "rev-parse", "--verify", "-q", `refs/lina/posnetek/${id}`); } catch { return null; } };
  /** Predlog za agy v projektu s sledeno povezavo (kopija ne uspe, posnetek uspe) in neshranjeno spremembo. */
  async function predlog(e: E) {
    symlinkSync("/etc/hostname", path.join(e.projekt, "povezava-ven"));
    git(e.projekt, "add", "-A");
    git(e.projekt, "commit", "-q", "-m", "povezava");
    writeFileSync(path.join(e.projekt, "a.txt"), "prvo stanje\n");
    const { predlagajClaudeNalogoPodrobno } = await import("./claude-naloge.server.ts");
    const p = await predlagajClaudeNalogoPodrobno(e.podatki, e.projekt, "Naloga s ponovitvijo.", e.o, new Date(T0.getTime() + MIN), { agent: "agy" });
    assert.equal(p.uspeh, true, JSON.stringify(p));
    return (p as { zapis: { id: string; zgostitev: string } }).zapis;
  }

  it("T14: potrditev pade (peskovnik), lastnik popravi in potrdi znova: drugi poskus naredi SVEZ posnetek z novim stanjem", async () => {
    const e = await okolje("t14-znova");
    const z = await predlog(e);
    const zunaj = path.join(e.dom, "git-zunaj");
    renameSync(path.join(e.projekt, ".git"), zunaj);
    symlinkSync(zunaj, path.join(e.projekt, ".git"));
    await assert.rejects(e.ukaz({ ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev }), /peskovnik/);
    assert.equal(ref(e, z.id), null, "padli poskus ne pusti oznake");
    assert.throws(() => git(e.projekt, "rev-parse", "--verify", "-q", `lina/agy-${z.id}`), "padli poskus ne pusti veje kopije");
    unlinkSync(path.join(e.projekt, ".git"));
    renameSync(zunaj, path.join(e.projekt, ".git"));
    writeFileSync(path.join(e.projekt, "a.txt"), "drugo stanje\n");
    await e.ukaz({ ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev });
    const n = await naloga(e, z.id);
    assert.deepEqual([n.stanje, n.kopija, n.brezKopije, n.brezKopijeVzrok], ["tece", null, "kopija-ni-uspela", "povezava"]);
    assert.equal(git(e.projekt, "show", `${n.posnetek}:a.txt`), "drugo stanje");
  });

  it("T14: osirotela veja prejsnjega poskusa ne prepreci nove kopije", async () => {
    const e = await okolje("t14-veja");
    const { predlagajClaudeNalogoPodrobno } = await import("./claude-naloge.server.ts");
    const p = await predlagajClaudeNalogoPodrobno(e.podatki, e.projekt, "Naloga z osirotelo vejo.", e.o, new Date(T0.getTime() + MIN), { agent: "agy" });
    assert.equal(p.uspeh, true, JSON.stringify(p));
    const z = (p as { zapis: { id: string; zgostitev: string } }).zapis;
    git(e.projekt, "branch", `lina/agy-${z.id}`);
    await e.ukaz({ ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev });
    const n = await naloga(e, z.id);
    assert.equal(n.stanje, "tece", JSON.stringify(n));
    assert.ok(n.kopija, "kopija ni nastala");
  });

  it("T14: oznaka iz ustavljenega poskusa (»Ustavi vse« po posnetku) ne preprece svezega posnetka", async () => {
    const e = await okolje("t14-ostanek");
    const z = await predlog(e);
    // stanje, kot ga pusti poskus, ki se je ustavil po posnetku: oznaka obstaja in je zapisana na nalogi
    const stara = await posnetekSprememb(deps(), e.podatki, z.id, e.projekt);
    const datoteka = path.join(e.podatki, "claude-naloge.json");
    const st = JSON.parse(readFileSync(datoteka, "utf8"));
    st.naloge.find((x: { id: string }) => x.id === z.id).posnetek = stara.ref;
    writeFileSync(datoteka, JSON.stringify(st));
    writeFileSync(path.join(e.projekt, "a.txt"), "drugo stanje\n");
    await e.ukaz({ ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev });
    const n = await naloga(e, z.id);
    assert.deepEqual([n.stanje, n.brezKopijeVzrok], ["tece", "povezava"]);
    assert.notEqual(ref(e, z.id), stara.commit);
    assert.equal(git(e.projekt, "show", `${n.posnetek}:a.txt`), "drugo stanje");
  });

  it("T17: zagon agenta pade (terminal se ne odpre): naloga je napaka/zagon in nima razloga dela v izvirniku", async () => {
    const e = await okolje("t17-zagon", { brez: "systemd-run" });
    e.o.zazeni = async () => { throw new Error("terminal se ni odprl"); };
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.deepEqual([a.stanje, a.razlog, a.brezKopije, a.brezKopijeVzrok], ["napaka", "zagon", null, null]);
  });

  it("T17/T14: »Ustavi vse« med vrati in zagonom: naloga caka brez razloga dela v izvirniku; po »Nadaljuj« svez posnetek in zagon", async () => {
    const e = await okolje("t17-ustavi");
    symlinkSync("/etc/hostname", path.join(e.projekt, "povezava-ven"));
    git(e.projekt, "add", "-A");
    git(e.projekt, "commit", "-q", "-m", "povezava");
    writeFileSync(path.join(e.projekt, "a.txt"), "prvo stanje\n");
    const { spremeniStanje } = await import("./avtonomija-stanje.server.ts");
    // prostor se meri PO vratih dejanj: tam lastnik pritisne »Ustavi vse«
    const prosto = e.o.prostoMB!;
    let ustavi = true;
    e.o.prostoMB = async (r) => {
      if (ustavi) {
        ustavi = false;
        await spremeniStanje(e.podatki, (x) => void (x.ustavljeno = true));
      }
      return prosto(r);
    };
    await e.ukaz({ ukaz: "dodeli", agent: "claude", mapa: e.projekt, besedilo: "Naloga ena.", pogoj: "zdaj" }).catch(() => undefined);
    const datoteka = path.join(e.podatki, "claude-naloge.json");
    const zapis = JSON.parse(readFileSync(datoteka, "utf8")).naloge.find((x: { besedilo: string }) => x.besedilo === "Naloga ena.");
    assert.ok(zapis, "naloga ni zapisana");
    assert.deepEqual([zapis.stanje, zapis.razlog, zapis.brezKopije ?? null], ["dodeljeno", "zaveza", null]);
    assert.equal(e.klici.length, 0);
    await spremeniStanje(e.podatki, (x) => void (x.ustavljeno = false));
    writeFileSync(path.join(e.projekt, "a.txt"), "drugo stanje\n");
    await e.korak();
    const n = await naloga(e, zapis.id);
    assert.deepEqual([n.stanje, n.brezKopije, n.brezKopijeVzrok], ["tece", "kopija-ni-uspela", "povezava"]);
    assert.equal(git(e.projekt, "show", `${n.posnetek}:a.txt`), "drugo stanje");
  });
});

describe("T13/T19: vrstica pregledovalca", () => {
  const o = { faza: "pregled", krog: 1, razlog: null, ime: "Claude Code", sam: false, neLocen: null } as const;
  it("med pregledom »pregleduje«, po njem »pregledal«, z imenom agenta (ne surovim id)", () => {
    assert.equal(vrsticaPregleda(o, "sl"), "pregleduje: Claude Code");
    assert.equal(vrsticaPregleda({ ...o, faza: "zdruzeno" }, "sl"), "pregledal: Claude Code");
    assert.equal(vrsticaPregleda({ ...o, faza: "zdruzeno" }, "en"), "reviewed by: Claude Code");
    assert.equal(vrsticaPregleda(o, "en"), "reviewing: Claude Code");
  });
  it("»Pregleda ni bilo« ne pokaze pregledovalca; pred prvim pregledom vrstice ni", () => {
    assert.equal(vrsticaPregleda({ ...o, faza: "lastnik", razlog: "brez-pregleda" }, "sl"), "");
    assert.equal(vrsticaPregleda({ ...o, krog: 0 }, "sl"), "");
  });
  it("isti agent v loceni seji in pregled, ki ni locen, sta oznacena", () => {
    assert.equal(vrsticaPregleda({ ...o, sam: true, faza: "zdruzeno" }, "sl"), "pregledal: Claude Code (isti agent v ločeni seji)");
    // pogoji locene seje niso izpolnjeni: NI oznaceno kot pregled (ne »pregledal« ne »v ločeni seji«), razlog je napisan
    for (const faza of ["pregled", "zdruzeno"]) {
      const sl1 = vrsticaPregleda({ ...o, faza, sam: true, neLocen: "nastavitve" }, "sl");
      assert.equal(sl1, "ločenega pregleda ni bilo; razlike je prebral isti agent: Claude Code (z izvajalcem deli zapisljive nastavitve)");
      const en1 = vrsticaPregleda({ ...o, faza, sam: true, neLocen: "brez-peskovnika" }, "en");
      assert.equal(en1, "no separate review; the same agent read the diff: Claude Code (it runs without a sandbox and can read other folders)");
      for (const x of [sl1, en1]) assert.doesNotMatch(x, /pregledal:|reviewed by|ločeni seji|separate session/);
    }
  });
});

describe("T16: odgovor v pogovoru ob potrditvi", () => {
  it("naloga tece v izvirni mapi: odgovor to pove z razlogom", async () => {
    const e = await okolje("t16", { brez: "systemd-run" });
    const { predlagajClaudeNalogoPodrobno } = await import("./claude-naloge.server.ts");
    const p = await predlagajClaudeNalogoPodrobno(e.podatki, e.projekt, "Naloga iz pogovora.", e.o, new Date(T0.getTime() + MIN));
    assert.equal(p.uspeh, true, JSON.stringify(p));
    const odgovor = await obdelajPotrditevNaloge(e.podatki, e.token, "da", new Date(T0.getTime() + 2 * MIN), undefined, e.o);
    assert.equal(typeof odgovor, "string");
    assert.match(odgovor as string, /Potrdila sem nalogo/);
    assert.ok((odgovor as string).includes(sl.bkUvod) && (odgovor as string).includes(sl.bkNiMeje), odgovor as string);
    assert.equal(e.klici.length, 1);
    assert.equal(e.klici[0]!.cwd, e.projekt);
  });
});
