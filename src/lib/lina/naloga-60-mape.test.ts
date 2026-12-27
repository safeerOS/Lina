/**
 * Naloga 60 (lastnik 29. 11. 2026: »Lina mu mora sama znati dodeliti delovne mape, tako njemu in ostalim agentom kot tudi sebi«):
 * vsaka naloga agenta dobi svojo kopijo (veja lina/<agent>-<id>), odcep od veje tekoce naloge z istimi datotekami, poskusna zdruzitev
 * (git merge-tree) brez dotika zdruzitve ob sporu, odstranitev samo Linine kopije, stikalo (privzeto vklopljeno) in prag prostora.
 * Agenti so nadomestki; git je PRAVI program na zacasnih repozitorijih (kot claude-naloge-vodja.test.ts).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync, writeSync } from "node:fs";
import { samoLinux } from "./preizkus-platforma.ts";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { potrdiOpozorilo } from "./opozorilo.server.ts";
import { AGENTI, OPIS_AGENTOV, RAZLOGI_BREZ_KOPIJE, VZROKI_BREZ_KOPIJE } from "./claude-naloge.ts";
import { BESEDA_BREZ_KOPIJE, BESEDA_VZROKA_KOPIJE, en, sl, vrsticaBrezKopije } from "./besedila.ts";
import { korakRazporejevalnika, korakVodje, najdiNaPoti, stanjeClaudeNalog, ukazClaudeNalog, type JavnaNaloga, type Odvisnosti } from "./claude-naloge.server.ts";
import { RAZLOGI_VODJE, oceniPrekrivanje, vejaNaloge } from "./claude-naloge-vodja.ts";
import { odstraniKopijo, poskusnaZdruzitev, privzetoIzvedi, spremenjeneDatoteke, type DepsVodje } from "./claude-naloge-vodja.server.ts";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { realpathSync } from "node:fs";

const DOM_PREIZKUSA = process.env.HOME && existsSync(process.env.HOME) ? process.env.HOME : homedir();
const KOREN = mkdtempSync(path.join(DOM_PREIZKUSA || tmpdir(), "lina-n60-"));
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
  return { dom, podatki, projekt, klici, o: od, ukaz, korak, stanje, zivi: (v: boolean) => void (zivi = v) };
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

// T20: preizkus pocisti SVOJO mapo (samo to, ki jo je naredil ta tek)
after(() => rmSync(KOREN, { recursive: true, force: true }));

describe("naloga 60: cista logika", () => {
  it("veja naloge je lina/<agent>-<id>", () => {
    assert.equal(vejaNaloge("grok-ozadje", "ab12"), "lina/grok-ozadje-ab12");
    assert.equal(vejaNaloge("pi", "ff00"), "lina/pi-ff00");
  });

  it("prekrivanje: ime datoteke = da, ime brez koncnice ali mapa = dvom, drugo = ne", () => {
    assert.equal(oceniPrekrivanje("Popravi b.txt in dodaj preizkus.", ["b.txt"]), "da");
    assert.equal(oceniPrekrivanje("Uredi src/lib/lina/claude-naloge.server.ts.", ["src/lib/lina/claude-naloge.server.ts"]), "da");
    assert.equal(oceniPrekrivanje("Dopolni claude-naloge.server.ts", ["src/lib/lina/claude-naloge.server.ts"]), "da");
    assert.equal(oceniPrekrivanje("Nekaj v orkestratorju (orkestrator).", ["src/lib/lina/orkestrator.ts"]), "dvom");
    assert.equal(oceniPrekrivanje("Preglej mapo src/lib/lina", ["src/lib/lina/a.ts"]), "dvom");
    assert.equal(oceniPrekrivanje("Dodaj gumb v nastavitve.", ["src/lib/lina/a.ts"]), "ne");
    // del drugega imena ni zadetek
    assert.equal(oceniPrekrivanje("Uredi ab.txt", ["b.txt"]), "ne");
    assert.equal(oceniPrekrivanje("x", []), "ne");
    // slepi pregled #9: mapa samo kot cela beseda (»src« ni v »resource«)
    assert.equal(oceniPrekrivanje("Dodaj resource za library.", ["lib/a.ts"]), "ne");
    assert.equal(oceniPrekrivanje("Uredi vse v src/lib.", ["src/lib/a.ts"]), "dvom");
  });
});

describe("naloga 60: vsak agent svojo mapo", () => {
  it("privzeto vklopljeno: dve nalogi dveh agentov dobita dve razlicni kopiji (ne izvirnik), veji lina/<agent>-<id>", async () => {
    const e = await okolje("dve-mapi");
    assert.equal((await e.stanje()).samodejneMape, true);
    e.zivi(true);
    const a = await dodeli(e, "claude", "Prva naloga.");
    const b = await dodeli(e, "pi", "Druga naloga.");
    assert.equal(a.stanje, "tece");
    assert.equal(b.stanje, "tece");
    assert.ok(a.kopija && b.kopija);
    assert.notEqual(a.kopija, b.kopija);
    assert.notEqual(a.kopija, e.projekt);
    assert.equal(a.kopija, path.join(e.podatki, "delo", a.id, "delo"));
    assert.equal(git(a.kopija!, "rev-parse", "--abbrev-ref", "HEAD"), `lina/claude-${a.id}`);
    assert.equal(git(b.kopija!, "rev-parse", "--abbrev-ref", "HEAD"), `lina/pi-${b.id}`);
    // agent je zagnan v svoji kopiji
    assert.equal(e.klici[0]!.cwd, a.kopija);
    assert.equal(e.klici[1]!.cwd, b.kopija);
    const s = await e.stanje();
    assert.equal(s.mapeAgentov.length, 2);
    assert.ok(s.mapeAgentov.every((m) => m.velikost !== null && m.velikost > 0 && !m.odstranljiva), JSON.stringify(s.mapeAgentov));
  });

  it("isti agent, dve nalogi: dve razlicni mapi in veji", async () => {
    const e = await okolje("isti-agent");
    e.zivi(true);
    const a = await dodeli(e, "claude", "Prva naloga.");
    const b = await dodeli(e, "claude", "Druga naloga.");
    assert.equal(b.stanje, "tece");
    assert.ok(a.kopija && b.kopija && a.kopija !== b.kopija);
    assert.notEqual(git(a.kopija!, "rev-parse", "--abbrev-ref", "HEAD"), git(b.kopija!, "rev-parse", "--abbrev-ref", "HEAD"));
  });

  it("stikalo izklopljeno: naloga sama v projektu dela v izvirniku (vedenje pred nalogo 60)", async () => {
    const e = await okolje("izklop");
    await e.ukaz({ ukaz: "samodejne-mape", vklopljeno: false });
    assert.equal((await e.stanje()).samodejneMape, false);
    const a = await dodeli(e, "claude", "Prva naloga.");
    assert.equal(a.kopija, null);
    assert.equal(e.klici[0]!.cwd, e.projekt);
  });

  it("premalo prostora za kopijo: naloga caka (dodeljeno, razlog prostor), ne gre v izvirnik", async () => {
    const e = await okolje("prostor", { prosto: 10 });
    const a = await dodeli(e, "claude", "Prva naloga.");
    assert.equal(a.stanje, "dodeljeno");
    assert.equal(a.razlog, "prostor");
    assert.equal(e.klici.length, 0);
  });
});

describe("naloga 60: odcep od tekoce naloge z istimi datotekami", () => {
  it("nova naloga za isto datoteko caka, dokler prva ni zapisana; nato se odcepi od njenega commita in se zdruzi sele za njo", async () => {
    const e = await okolje("odcep");
    const a = await dodeli(e, "claude", "Popravi b.txt.");
    // agent prve naloge se dela: sprememba ni zapisana
    writeFileSync(path.join(a.kopija!, "b.txt"), "prva\nA\n");
    const b = await dodeli(e, "pi", "Dopolni b.txt se z vrstico B.");
    assert.equal(b.stanje, "dodeljeno");
    assert.equal(b.razlog, "caka-odcep");
    // prva konca: diff (commit na veji) in pregled; razporejevalnik nato zazene drugo kot odcep
    porocilo(a.kopija!, a.id, "Narejeno.");
    await e.korak();
    await e.korak();
    await e.korak();
    const glavaA = (await naloga(e, a.id)).vodja!.glava!;
    assert.ok(glavaA);
    const b2 = await naloga(e, b.id);
    assert.equal(b2.stanje, "tece");
    assert.equal(b2.vodja?.odcep, a.id);
    assert.equal(b2.vodja?.osnova, glavaA, "osnova odcepa je pregledani commit prve");
    assert.equal(readFileSync(path.join(b2.kopija!, "b.txt"), "utf8"), "prva\nA\n");
    // druga konca PRED prvo zdruzitvijo: pregled da, zdruzitev pa caka prvo
    writeFileSync(path.join(b2.kopija!, "b.txt"), "prva\nA\nB\n");
    porocilo(b2.kopija!, b.id, "Narejeno.");
    await e.korak();
    await e.korak();
    await e.korak();
    const pb = await korakZa(e, b.id, "pregled");
    assert.ok(pb);
    porocilo(pb.kopija!, pb.id, "NAJDBE: 0");
    await e.korak();
    await e.korak();
    assert.equal((await naloga(e, b.id)).vodja?.faza, "zdruzi", "odcepljena se ne zdruzi pred prvo");
    assert.equal((await e.stanje()).zdruzitve.length, 0);
    // prva: pregled brez najdb -> zdruzena, nato druga
    const pa = await korakZa(e, a.id, "pregled");
    assert.ok(pa);
    porocilo(pa.kopija!, pa.id, "NAJDBE: 0");
    for (let i = 0; i < 4; i++) await e.korak();
    assert.equal((await naloga(e, a.id)).vodja?.faza, "zdruzeno");
    assert.equal((await naloga(e, b.id)).vodja?.faza, "zdruzeno");
    const zd = (await e.stanje()).zdruzitve[0]!;
    assert.equal(readFileSync(path.join(zd.pot, "b.txt"), "utf8"), "prva\nA\nB\n");
  });

  it("naloga, ki ne omenja istih datotek, gre takoj od vrha izvirnika (brez odcepa)", async () => {
    const e = await okolje("brez-odcepa");
    const a = await dodeli(e, "claude", "Popravi b.txt.");
    writeFileSync(path.join(a.kopija!, "b.txt"), "prva\nA\n");
    const c = await dodeli(e, "grok", "Dodaj c.txt.");
    assert.equal(c.stanje, "tece");
    assert.equal(c.vodja?.odcep, undefined);
    assert.equal(git(c.kopija!, "rev-parse", "HEAD"), git(e.projekt, "rev-parse", "HEAD"));
  });

  it("prva naloga, od katere je odcep, se ustavi pri lastniku: odcepljena ne gre v zdruzitev (lastnik odloci)", async () => {
    const e = await okolje("odcep-lastnik");
    const a = await dodeli(e, "claude", "Popravi b.txt.");
    writeFileSync(path.join(a.kopija!, "b.txt"), "prva\nA\n");
    porocilo(a.kopija!, a.id, "Narejeno.");
    await e.korak();
    // pregled prve (se dodeljen) preklican, preden druga nastane: prva ima glavo, faza se ni koncna -> druga se odcepi
    const pa = await korakZa(e, a.id, "pregled");
    assert.ok(pa);
    assert.equal(pa.stanje, "dodeljeno");
    await e.ukaz({ ukaz: "preklici", id: pa.id });
    const b = await dodeli(e, "pi", "Dopolni b.txt.");
    assert.equal(b.vodja?.odcep, a.id);
    await e.korak();
    assert.equal((await naloga(e, a.id)).vodja?.faza, "lastnik");
    writeFileSync(path.join(b.kopija!, "b.txt"), "prva\nA\nB\n");
    porocilo(b.kopija!, b.id, "Narejeno.");
    await e.korak();
    await e.korak();
    await e.korak();
    const pb = await korakZa(e, b.id, "pregled");
    porocilo(pb!.kopija!, pb!.id, "NAJDBE: 0");
    for (let i = 0; i < 3; i++) await e.korak();
    const g = await naloga(e, b.id);
    assert.equal(g.vodja?.faza, "lastnik");
    assert.equal(g.vodja?.razlog, "odcep");
    assert.equal((await e.stanje()).zdruzitve.length, 0);
  });
});

describe("naloga 60: poskusna zdruzitev in odstranitev", () => {
  it("merge-tree: spor -> ni zdruzitve (drevo in glava zdruzitve nespremenjena, brez MERGE_HEAD), datoteke spora za lastnika", async () => {
    const e = await okolje("spor");
    e.zivi(true);
    const a = await dodeli(e, "claude", "Naloga ena.");
    const b = await dodeli(e, "pi", "Naloga dve.");
    e.zivi(false);
    // terminala sta zivi PID: konec = porocilo + ustavljen terminal; tu jih koncamo z znanim nezivim PID ob naslednjem koraku ni mogoce,
    // zato porocilo in rocno preklopimo na nezive nadomestne PID-e prek novega zagona ni potreben: preverimo neposredno funkcijo
    writeFileSync(path.join(a.kopija!, "a.txt"), "ena\nENA-STRAN\ntri\n");
    git(a.kopija!, "commit", "-q", "-am", "a");
    writeFileSync(path.join(b.kopija!, "a.txt"), "ena\nDRUGA-STRAN\ntri\n");
    git(b.kopija!, "commit", "-q", "-am", "b");
    const ga = git(a.kopija!, "rev-parse", "HEAD");
    const gb = git(b.kopija!, "rev-parse", "HEAD");
    const r = await poskusnaZdruzitev(deps(), a.kopija!, ga, gb);
    assert.equal(r.spor, true);
    assert.deepEqual(r.datoteke, ["a.txt"]);
    assert.equal(git(a.kopija!, "rev-parse", "HEAD"), ga, "glava se ne premakne");
    assert.equal(git(a.kopija!, "status", "--porcelain", "--untracked-files=no"), "");
    assert.ok(!existsSync(path.join(e.projekt, ".git", "worktrees", path.basename(path.dirname(a.kopija!)), "MERGE_HEAD")));
    const brez = await poskusnaZdruzitev(deps(), a.kopija!, ga, git(e.projekt, "rev-parse", "HEAD"));
    assert.equal(brez.spor, false);
  });

  it("spor v toku vodje: zdruzitev ostane na prvi nalogi, druga dobi datoteke spora (sporDatoteke) in korak za razresitev", async () => {
    const e = await okolje("spor-tok");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const b = await dodeli(e, "pi", "Naloga dve.");
    await koncajInPreglej(e, a, (k) => writeFileSync(path.join(k, "a.txt"), "ena\nENA-STRAN\ntri\n"));
    assert.equal((await naloga(e, a.id)).vodja?.faza, "zdruzeno");
    const zd = (await e.stanje()).zdruzitve[0]!;
    const glava = git(zd.pot, "rev-parse", "HEAD");
    await koncajInPreglej(e, b, (k) => writeFileSync(path.join(k, "a.txt"), "ena\nDRUGA-STRAN\ntri\n"));
    const g = await naloga(e, b.id);
    assert.equal(g.vodja?.faza, "spor");
    assert.deepEqual(g.vodja?.sporDatoteke, ["a.txt"]);
    assert.equal(git(zd.pot, "rev-parse", "HEAD"), glava, "zdruzitev ni spremenjena");
    assert.equal(readFileSync(path.join(zd.pot, "a.txt"), "utf8"), "ena\nENA-STRAN\ntri\n");
  });

  it("po Uveljavi Lina odstrani svojo kopijo (porocilo ostane v arhivu, veja ostane), uporabnikova mapa ne", async () => {
    const e = await okolje("odstrani");
    const a = await dodeli(e, "claude", "Naloga ena.");
    await koncajInPreglej(e, a, (k) => writeFileSync(path.join(k, "c.txt"), "nova\n"));
    const zd = (await e.stanje()).zdruzitve[0]!;
    await e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: zd.zgostitev });
    const g = await naloga(e, a.id);
    assert.equal(g.vodja?.faza, "uveljavljeno");
    assert.ok(g.vodja?.odstranjeno, "kopija ni odstranjena");
    assert.ok(!existsSync(a.kopija!), "mapa kopije se obstaja");
    assert.match(g.kopija ?? "", new RegExp(`^${path.join(e.podatki, "delo", a.id).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${path.sep === "\\" ? "\\\\" : "/"}arhiv-[0-9a-f]{6}$`)); // naloga 97: locilo poti platforme
    assert.match(g.porocilo ?? "", /Narejeno/);
    assert.equal(git(e.projekt, "rev-parse", "--verify", `lina/claude-${a.id}`).length, 40, "veja ostane");
    assert.equal(readFileSync(path.join(e.projekt, "c.txt"), "utf8"), "nova\n");
    assert.equal((await e.stanje()).mapeAgentov.length, 0);
  });

  it("odstranitev zavrne uporabnikovo mapo, tujo pot, povezavo in kopijo brez zapisa lastnistva ali z nezapisanim delom", async () => {
    const e = await okolje("zavrni");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const d = deps();
    const glava = git(a.kopija!, "rev-parse", "HEAD");
    const v = (await naloga(e, a.id)).vodja!;
    // uporabnikova mapa (izvirnik) - pot ni <podatki>/delo/<id>/delo
    await assert.rejects(odstraniKopijo(d, e.podatki, a.id, { projekt: e.projekt, kopija: e.projekt, lastnistvo: v.lastnistvo, glava, zahtevajZdruzeno: false }), /odstrani: pot/);
    // napacen zapis lastnistva
    await assert.rejects(odstraniKopijo(d, e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: "1:1", glava, zahtevajZdruzeno: false }), /lastnistvo/);
    await assert.rejects(odstraniKopijo(d, e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, glava, zahtevajZdruzeno: false }), /lastnistvo/);
    // nezapisano delo
    writeFileSync(path.join(a.kopija!, "d.txt"), "delo\n");
    await assert.rejects(odstraniKopijo(d, e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, glava, zahtevajZdruzeno: false }), /nezapisano/);
    // ni zdruzeno v izvirnik (samodejna odstranitev)
    git(a.kopija!, "add", "d.txt");
    git(a.kopija!, "commit", "-q", "-m", "d");
    const g2 = git(a.kopija!, "rev-parse", "HEAD");
    await assert.rejects(odstraniKopijo(d, e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, glava: g2 }), /ni zdruzeno/);
    assert.ok(existsSync(a.kopija!));
    assert.ok(existsSync(path.join(e.projekt, "a.txt")));
    // gumb v vmesniku: naloga se tece -> zavrnjeno
    await assert.rejects(e.ukaz({ ukaz: "odstrani-mapo", id: a.id, potrdi: true }), /ni-lina-kopija/);
    await assert.rejects(e.ukaz({ ukaz: "odstrani-mapo", id: a.id }), /ni-najdeno/);
    assert.ok(existsSync(a.kopija!));
  });
});

describe("naloga 60: Lina sama sebi", () => {
  it("orodje ustvari_delovno_kopijo v nalogi Line da vejo lina/lina-<naloga> (kot agentom)", async () => {
    const baza = realpathSync(mkdtempSync(path.join(tmpdir(), "lina-n60s-")));
    const root = path.join(baza, "podatki");
    const delo = path.join(baza, "delo");
    const proj = path.join(delo, "projekt");
    mkdirSync(proj, { recursive: true });
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [delo], naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", [delo]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) }));
    git(proj, "init", "-q", "-b", "main");
    writeFileSync(path.join(proj, "a.ts"), "export const a = 1;\n");
    git(proj, "add", "-A");
    git(proj, "commit", "-q", "-m", "zacetek");
    const o = orodjaLine(root, {}).find((x) => x.definicija.ime === "ustvari_delovno_kopijo")!;
    const r = await o.izvedi({ izvornaPot: proj, imeKopije: "projekt-delo-1" }, { nalogaId: "o-00000000000000ab", signal: new AbortController().signal, potrjeno: true });
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    // naloga 75: od naloge 69 (N54-2) je kopija v <nadmapa izvora>/lina-delovne-kopije - pot iz izida, ne sestavljena (sicer git v cwd, ki ne obstaja: ENOENT)
    const kopija = (r as unknown as { delovnaPot: string }).delovnaPot;
    assert.equal(kopija, path.join(delo, "lina-delovne-kopije", "projekt-delo-1"));
    assert.match(git(kopija, "rev-parse", "--abbrev-ref", "HEAD"), /^lina\/lina-o-00000000000000ab-[0-9a-z]+$/);
    // slepi pregled #11: drugi klic v isti nalogi ne trci z vejo prvega
    const r2 = await o.izvedi({ izvornaPot: proj, imeKopije: "projekt-delo-2" }, { nalogaId: "o-00000000000000ab", signal: new AbortController().signal, potrjeno: true });
    assert.ok("ok" in r2 && r2.ok, JSON.stringify(r2));
  });
});

describe("naloga 60: najdbe slepega pregleda (krog 1)", () => {
  it("#1 prva naloga po odcepu prepise zgodovino in zdruzi drug commit: odcepljena NE gre v zdruzitev (lastnik, odcep)", async () => {
    const e = await okolje("p1-prepis");
    const a = await dodeli(e, "claude", "Popravi b.txt.");
    const osnova = git(a.kopija!, "rev-parse", "HEAD");
    writeFileSync(path.join(a.kopija!, "b.txt"), "prva\nA1\n");
    porocilo(a.kopija!, a.id, "Narejeno.");
    await e.korak();
    const b = await dodeli(e, "pi", "Dopolni b.txt.");
    assert.equal(b.vodja?.odcep, a.id);
    const a1 = (await naloga(e, a.id)).vodja!.glava!;
    assert.equal(b.vodja?.osnova, a1);
    // pregled prve najde napako -> popravek: agent prepise zgodovino (A2 ni potomec A1)
    await e.korak();
    const pa = await korakZa(e, a.id, "pregled");
    porocilo(pa!.kopija!, pa!.id, "NAJDBE: 1\nnapaka v b.txt");
    await e.korak();
    await e.korak();
    const pop = await korakZa(e, a.id, "popravek");
    assert.ok(pop, "ni popravka");
    git(a.kopija!, "reset", "-q", "--hard", osnova);
    writeFileSync(path.join(a.kopija!, "b.txt"), "prva\nA2\n");
    porocilo(a.kopija!, pop.id, "Popravljeno.");
    for (let i = 0; i < 3; i++) await e.korak();
    const pa2 = await korakZa(e, a.id, "pregled");
    porocilo(pa2!.kopija!, pa2!.id, "NAJDBE: 0");
    for (let i = 0; i < 3; i++) await e.korak();
    assert.equal((await naloga(e, a.id)).vodja?.faza, "zdruzeno");
    const zd = (await e.stanje()).zdruzitve[0]!;
    assert.throws(() => git(zd.pot, "merge-base", "--is-ancestor", a1, "HEAD"), "A1 ni v zdruzitvi");
    // druga konca, pregled 0 -> ne zdruzi (A1 bi prisel mimo pregleda)
    writeFileSync(path.join(b.kopija!, "b.txt"), "prva\nA1\nB\n");
    porocilo(b.kopija!, b.id, "Narejeno.");
    for (let i = 0; i < 3; i++) await e.korak();
    const pb = await korakZa(e, b.id, "pregled");
    porocilo(pb!.kopija!, pb!.id, "NAJDBE: 0");
    for (let i = 0; i < 3; i++) await e.korak();
    const g = await naloga(e, b.id);
    assert.equal(g.vodja?.faza, "lastnik");
    assert.equal(g.vodja?.razlog, "odcep");
    assert.equal(readFileSync(path.join(zd.pot, "b.txt"), "utf8"), "prva\nA2\n");
  });

  it("#2 datoteke tekoce naloge se berejo prek upravne mape izvirnika, ne prek .git kopije (agent ga lahko zamenja)", async () => {
    const e = await okolje("p2-git");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const osnova = git(a.kopija!, "rev-parse", "HEAD");
    writeFileSync(path.join(a.kopija!, "b.txt"), "prva\nA\n");
    // agent zamenja .git kopije z lastnim repozitorijem (drugacna vsebina, druga zgodovina)
    const tuj = path.join(a.kopija!, "tuj");
    mkdirSync(tuj);
    git(tuj, "init", "-q", "-b", "x");
    writeFileSync(path.join(tuj, "z.txt"), "z\n");
    git(tuj, "add", "-A");
    git(tuj, "commit", "-q", "-m", "tuj");
    // naloga 97 (kot 88 v naloga-61): Git for Windows .git v worktreeju skrije; writeFile skrito datoteko zavrne (EPERM) - prepis na mestu
    const fd = openSync(path.join(a.kopija!, ".git"), "r+");
    try { ftruncateSync(fd, 0); writeSync(fd, `gitdir: ${path.join(tuj, ".git")}\n`, 0); } finally { closeSync(fd); }
    const dat = await spremenjeneDatoteke(deps(), e.projekt, a.kopija!, osnova);
    assert.ok(dat, "datotek ni bilo mogoce prebrati");
    assert.ok(dat.includes("b.txt"), JSON.stringify(dat));
  });

  it("#3 odstranitev zavrne kopijo s pravo mapo node_modules (delo agenta, ki ga git ignorira)", async () => {
    const e = await okolje("p3-nm");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const v = (await naloga(e, a.id)).vodja!;
    const glava = git(a.kopija!, "rev-parse", "HEAD");
    mkdirSync(path.join(a.kopija!, "node_modules", "x"), { recursive: true });
    writeFileSync(path.join(a.kopija!, "node_modules", "x", "i.js"), "delo\n");
    await assert.rejects(odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, glava, zahtevajZdruzeno: false }), /nezapisano/);
    assert.ok(existsSync(path.join(a.kopija!, "node_modules", "x", "i.js")));
  });

  it("#4 git brez merge-tree --write-tree (izhod 129): poskus vrne »ni znano«, ne napake (zdruzitev ostane pri merge + abort)", async () => {
    const e = await okolje("p4-star-git");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const g = git(a.kopija!, "rev-parse", "HEAD");
    const d = deps();
    const star: DepsVodje = { ...d, izvedi: (p, args, o) => (args.includes("merge-tree") ? Promise.resolve({ koda: 129, izpis: "", potekel: false, napaka: "usage" }) : d.izvedi(p, args, o)) };
    const r = await poskusnaZdruzitev(star, a.kopija!, g, g);
    assert.equal(r.spor, null);
  });

  it("#7 arhiv porocil kopira samo datoteke in mape (FIFO agenta ne ustavi odstranitve)", { skip: samoLinux("FIFO (mkfifo) na Windows ne obstaja") }, async () => {
    const e = await okolje("p7-fifo");
    const a = await dodeli(e, "claude", "Naloga ena.");
    await koncajInPreglej(e, a, (k) => {
      writeFileSync(path.join(k, "c.txt"), "nova\n");
      execFileSync("mkfifo", [path.join(k, ".lina-naloge", a.id, "cev")]);
    });
    const zd = (await e.stanje()).zdruzitve[0]!;
    await e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: zd.zgostitev });
    const g = await naloga(e, a.id);
    assert.ok(g.vodja?.odstranjeno, "kopija ni odstranjena");
    assert.ok(!existsSync(path.join(g.kopija!, ".lina-naloge", a.id, "cev")));
    assert.match(g.porocilo ?? "", /Narejeno/);
  });
});

describe("naloga 60: najdbe slepega pregleda (krog 2)", () => {
  it("#1 skip-worktree skrije spremembo pred statusom: odstranitev zavrne", async () => {
    const e = await okolje("k2-skip");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const v = (await naloga(e, a.id)).vodja!;
    const glava = git(a.kopija!, "rev-parse", "HEAD");
    git(a.kopija!, "update-index", "--skip-worktree", "a.txt");
    writeFileSync(path.join(a.kopija!, "a.txt"), "skrito delo\n");
    assert.equal(git(a.kopija!, "status", "--porcelain", "--", ".", ":(exclude).lina-naloge"), "", "status spremembe ne vidi");
    await assert.rejects(odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, glava, zahtevajZdruzeno: false }), /nezapisano/);
    assert.equal(readFileSync(path.join(a.kopija!, "a.txt"), "utf8"), "skrito delo\n");
  });

  it("#4 kopija brez dela (brez glave, vrh = osnova): lastnikov gumb jo sme odstraniti; s spremembo ne", async () => {
    const e = await okolje("k2-brez-glave");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const v = (await naloga(e, a.id)).vodja!;
    assert.equal(v.glava, undefined);
    // samodejna odstranitev (zahtevaj zdruzeno) brez glave: zavrnjeno
    await assert.rejects(odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, osnova: v.osnova }), /commit/);
    writeFileSync(path.join(a.kopija!, "nova.txt"), "x\n");
    await assert.rejects(odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, osnova: v.osnova, zahtevajZdruzeno: false }), /nezapisano/);
    git(a.kopija!, "add", "nova.txt");
    git(a.kopija!, "commit", "-q", "-m", "x");
    await assert.rejects(odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, osnova: v.osnova, zahtevajZdruzeno: false }), /nezapisano/, "commit mimo osnove");
    const b = await dodeli(e, "pi", "Naloga dve.");
    const vb = (await naloga(e, b.id)).vodja!;
    await odstraniKopijo(deps(), e.podatki, b.id, { projekt: e.projekt, kopija: b.kopija!, lastnistvo: vb.lastnistvo, osnova: vb.osnova, zahtevajZdruzeno: false });
    assert.ok(!existsSync(b.kopija!));
    assert.ok(existsSync(path.join(e.projekt, "a.txt")));
  });

  it("#5 umazan izvirnik: kopija mape (velika, neodstranljiva) ne nastane; od 27. 12. 2026 naloga tece v kopiji iz oznacenega posnetka", async () => {
    const e = await okolje("k2-umazan");
    writeFileSync(path.join(e.projekt, "a.txt"), "lastnikovo nezapisano\n");
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.ok(a.kopija && a.vodja?.git);
    assert.equal(e.klici[0]!.cwd, a.kopija);
    assert.ok(!existsSync(path.join(e.podatki, "delo", a.id, "osnova")), "kopija mape ni nastala");
  });
});

describe("naloga 60: najdbe slepega pregleda (krog 3)", () => {
  it("#1 delo v podmodulu z ignore=all: odstranitev zavrne", async () => {
    const e = await okolje("k3-podmodul");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const v = (await naloga(e, a.id)).vodja!;
    // vgnezden repozitorij kot gitlink (160000) in .gitmodules z ignore=all (brez absolutne poti)
    const sub = path.join(a.kopija!, "s");
    mkdirSync(sub);
    git(sub, "init", "-q", "-b", "m");
    writeFileSync(path.join(sub, "x.txt"), "x\n");
    git(sub, "add", "-A");
    git(sub, "commit", "-q", "-m", "x");
    writeFileSync(path.join(a.kopija!, ".gitmodules"), '[submodule "s"]\n\tpath = s\n\turl = ./s\n\tignore = all\n');
    git(a.kopija!, "add", "-A", "--", ".", ":(exclude).lina-naloge");
    git(a.kopija!, "commit", "-q", "-m", "podmodul");
    writeFileSync(path.join(a.kopija!, "s", "wip.txt"), "delo\n");
    const glava = git(a.kopija!, "rev-parse", "HEAD");
    await assert.rejects(odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, glava, zahtevajZdruzeno: false }), /nezapisano/);
    assert.ok(existsSync(path.join(a.kopija!, "s", "wip.txt")));
  });

  it("#3 locen HEAD (commiti samo v reflogu): odstranitev zavrne", async () => {
    const e = await okolje("k3-detached");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const v = (await naloga(e, a.id)).vodja!;
    const glava = git(a.kopija!, "rev-parse", "HEAD");
    git(a.kopija!, "checkout", "-q", "--detach");
    await assert.rejects(odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, glava, zahtevajZdruzeno: false }), /nezapisano/);
    assert.ok(existsSync(a.kopija!));
  });
});

describe("naloga 60: brez slepe ulice (svetovalec)", () => {
  it("umazan izvirnik in premalo prostora: naloga sama v projektu dela v izvirniku (ne caka na prostor, ki ga ne rabi)", async () => {
    const e = await okolje("sv-umazan-prostor", { prosto: 10 });
    writeFileSync(path.join(e.projekt, "a.txt"), "nezapisano\n");
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.equal(a.stanje, "tece");
    assert.equal(a.kopija, null);
  });

  it("brez systemd-run (meje pomnilnika za preizkuse): samodejne kopije ni, naloga v izvirniku", async () => {
    const e = await okolje("sv-brez-meje", { brez: "systemd-run" });
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.equal(a.kopija, null);
    assert.equal(e.klici[0]!.cwd, e.projekt);
  });

  it("pregledovalec (claude) izklopljen: od 27. 12. 2026 naloga VSEENO dobi kopijo (pregleda nadomestni pregledovalec)", async () => {
    const e = await okolje("sv-brez-pregleda");
    await e.ukaz({ ukaz: "agenti", agenti: { claude: false } });
    const a = await dodeli(e, "pi", "Naloga ena.");
    assert.ok(a.kopija);
    assert.equal(a.brezKopije, null);
    assert.equal(e.klici[0]!.cwd, a.kopija);
  });

  it("lastnikov »Odstrani« (potrditev) za koncano nalogo pri lastniku: kopija izgine, porocilo se bere iz arhiva, veja ostane", async () => {
    const e = await okolje("sv-odstrani-gumb");
    const a = await dodeli(e, "claude", "Naloga ena.");
    writeFileSync(path.join(a.kopija!, "c.txt"), "nova\n");
    porocilo(a.kopija!, a.id, "Narejeno.");
    await e.korak();
    const pa = await korakZa(e, a.id, "pregled");
    await e.ukaz({ ukaz: "preklici", id: pa!.id });
    await e.korak();
    assert.equal((await naloga(e, a.id)).vodja?.faza, "lastnik");
    const m = (await e.stanje()).mapeAgentov.find((x) => x.id === a.id);
    assert.equal(m?.odstranljiva, true, JSON.stringify(m));
    await e.ukaz({ ukaz: "odstrani-mapo", id: a.id, potrdi: true });
    const g = await naloga(e, a.id);
    assert.ok(!existsSync(a.kopija!));
    assert.match(g.porocilo ?? "", /Narejeno/);
    assert.equal(git(e.projekt, "rev-parse", "--verify", `lina/claude-${a.id}`).length, 40);
    assert.equal((await e.stanje()).mapeAgentov.length, 0);
  });
});

describe("naloga 60: najdbe slepega pregleda (krog 4, surova primerjava)", () => {
  async function zavrni(ime: string, priprava: (k: string, e: E) => void) {
    const e = await okolje(ime);
    const a = await dodeli(e, "claude", "Naloga ena.");
    const v = (await naloga(e, a.id)).vodja!;
    priprava(a.kopija!, e);
    const glava = git(a.kopija!, "rev-parse", "HEAD");
    await assert.rejects(odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, glava, zahtevajZdruzeno: false }), /nezapisano/, ime);
    assert.ok(existsSync(a.kopija!), ime);
  }
  const commit = (k: string) => {
    git(k, "add", "-A", "--", ".", ":(exclude).lina-naloge");
    git(k, "commit", "-q", "-m", "delo");
  };

  it("#1 atribut ident: vsebina na disku ni ta v commitu -> zavrne", async () => {
    await zavrni("k4-ident", (k) => {
      writeFileSync(path.join(k, ".gitattributes"), "* ident\n");
      writeFileSync(path.join(k, "f.txt"), "x $Id: SKRIVNO DELO $ y\n");
      commit(k);
    });
  });

  it("#2 .git v podmapi (gnezden repozitorij z lastno zgodovino) -> zavrne", async () => {
    await zavrni("k4-gnezden", (k) => {
      mkdirSync(path.join(k, "sub"));
      writeFileSync(path.join(k, "sub", "a.txt"), "a\n");
      commit(k);
      git(path.join(k, "sub"), "init", "-q", "-b", "m");
      git(path.join(k, "sub"), "add", "-A");
      git(path.join(k, "sub"), "commit", "-q", "-m", "samo tu");
    });
  });

  it("#4 izvrsljivost ob core.filemode=false -> zavrne", { skip: samoLinux("izvrsljivega bita (chmod +x) na NTFS ni") }, async () => {
    await zavrni("k4-filemode", (k, e) => {
      git(e.projekt, "config", "core.filemode", "false");
      execFileSync("chmod", ["+x", path.join(k, "a.txt")]);
    });
  });

  it("#5 commit samo v refs/worktree (izbrisal bi ga remove) -> zavrne", async () => {
    await zavrni("k4-refs", (k) => {
      writeFileSync(path.join(k, "z.txt"), "z\n");
      commit(k);
      git(k, "update-ref", "refs/worktree/shranjeno", "HEAD");
      git(k, "reset", "-q", "--hard", "HEAD~1");
    });
  });

  it("#6 prazna mapa (ni v commitu) -> zavrne; cista kopija se odstrani", async () => {
    await zavrni("k4-prazna", (k) => mkdirSync(path.join(k, "prazna")));
    const e = await okolje("k4-cista");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const v = (await naloga(e, a.id)).vodja!;
    writeFileSync(path.join(a.kopija!, "c.txt"), "c\n");
    symlinkSync("c.txt", path.join(a.kopija!, "povezava")); // naloga 97: brez zunanjega »ln« (na Windows ga ni na poti)
    commit(a.kopija!);
    await odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, glava: git(a.kopija!, "rev-parse", "HEAD"), zahtevajZdruzeno: false });
    assert.ok(!existsSync(a.kopija!));
  });
});

describe("naloga 60: najdbe slepega pregleda (krog 5)", () => {
  const commit = (k: string) => {
    git(k, "add", "-A", "--", ".", ":(exclude).lina-naloge");
    git(k, "commit", "-q", "-m", "delo");
  };
  async function priprava(ime: string) {
    const e = await okolje(ime);
    const a = await dodeli(e, "claude", "Naloga ena.");
    return { e, a, v: (await naloga(e, a.id)).vodja! };
  }

  it("#3 cist repozitorij z eol=crlf (checkout pretvori): kopija se SME odstraniti (ni lazne zavrnitve)", async () => {
    const e = await okolje("k5-crlf");
    writeFileSync(path.join(e.projekt, ".gitattributes"), "*.bat text eol=crlf\n");
    writeFileSync(path.join(e.projekt, "z.bat"), "echo a\necho b\n");
    git(e.projekt, "add", "-A");
    git(e.projekt, "commit", "-q", "-m", "bat");
    const a = await dodeli(e, "claude", "Naloga ena.");
    const v = (await naloga(e, a.id)).vodja!;
    // worktree add je datoteko zapisal s CRLF (v commitu LF)
    assert.ok(readFileSync(path.join(a.kopija!, "z.bat"), "utf8").includes("\r\n"));
    await odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, osnova: v.osnova, zahtevajZdruzeno: false });
    assert.ok(!existsSync(a.kopija!));
  });

  it("#8 commit samo v reflogu HEAD kopije (locen HEAD, nazaj na vejo): zavrne", async () => {
    const { e, a, v } = await priprava("k5-reflog");
    const veja = git(a.kopija!, "rev-parse", "--abbrev-ref", "HEAD");
    git(a.kopija!, "checkout", "-q", "--detach");
    writeFileSync(path.join(a.kopija!, "skrito.txt"), "s\n");
    commit(a.kopija!);
    git(a.kopija!, "checkout", "-q", veja);
    await assert.rejects(odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, glava: git(a.kopija!, "rev-parse", "HEAD"), zahtevajZdruzeno: false }), /nezapisano/);
    assert.ok(existsSync(a.kopija!));
  });

  it("#1 ne-UTF-8 ime se ne zlije z imenom U+FFFD: zavrne", { skip: samoLinux("ime z bajtom 0xFF (ne UTF-8) na NTFS ni mogoce") }, async () => {
    const { e, a, v } = await priprava("k5-bajti");
    const k = Buffer.from(a.kopija!);
    const ff = Buffer.concat([k, Buffer.from("/"), Buffer.from([0xff])]);
    writeFileSync(ff, "ORIG\n");
    commit(a.kopija!);
    writeFileSync(ff, "DELO\n");
    writeFileSync(path.join(a.kopija!, "�"), "ORIG\n");
    await assert.rejects(odstraniKopijo(deps(), e.podatki, a.id, { projekt: e.projekt, kopija: a.kopija!, lastnistvo: v.lastnistvo, glava: git(a.kopija!, "rev-parse", "HEAD"), zahtevajZdruzeno: false }), /nezapisano/);
    assert.equal(readFileSync(ff, "utf8"), "DELO\n");
  });
});

describe("naloga 60: agent z omejenimi mapami v samodejni kopiji (svetovalec)", () => {
  it("opencode sam v cistem git projektu: zagnan v kopiji, peskovnik veze kopijo za pisanje", async () => {
    const e = await okolje("sv-opencode");
    const a = await dodeli(e, "opencode", "Naloga ena.");
    assert.equal(a.stanje, "tece", `razlog: ${a.razlog}`);
    assert.ok(a.kopija);
    const k = e.klici[0]!;
    assert.equal(k.cwd, a.kopija);
    const i = k.args.indexOf("--bind");
    assert.ok(k.args.some((x, j) => x === "--bind" && k.args[j + 1] === a.kopija && k.args[j + 2] === a.kopija), JSON.stringify(k.args.slice(Math.max(0, i - 2), i + 6)));
    assert.ok(!k.args.some((x, j) => x === "--bind" && k.args[j + 1] === e.projekt), "izvirnik ni zapisljiv");
  });
});

// Lastnik 27. 12. 2026: »Naloga se more vedno narediti« - brez kopije naloga tece v izvirniku, a Lina to ZAPISE in POVE (razlog iz zaprtega nabora).
describe("naloga se vedno izvede: delo v izvirniku ima zapisan razlog", () => {
  it("brez systemd-run: razlog ni-meje-pomnilnika, naloga tece", async () => {
    const e = await okolje("bk-meja", { brez: "systemd-run" });
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.deepEqual([a.stanje, a.kopija, a.brezKopije], ["tece", null, "ni-meje-pomnilnika"]);
  });

  it("mapa brez gita: razlog ni-cist-git, naloga tece v izvirniku", async () => {
    const e = await okolje("bk-nigit");
    rmSync(path.join(e.projekt, ".git"), { recursive: true });
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.deepEqual([a.stanje, a.kopija, a.brezKopije], ["tece", null, "ni-cist-git"]);
    assert.equal(e.klici[0]!.cwd, e.projekt);
  });

  it("umazan izvirnik in premalo prostora za kopijo: razlog ni-prostora, naloga tece (ne caka)", async () => {
    const e = await okolje("bk-prostor", { prosto: 10 });
    writeFileSync(path.join(e.projekt, "a.txt"), "nezapisano\n");
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.deepEqual([a.stanje, a.kopija, a.brezKopije], ["tece", null, "ni-prostora"]);
  });

  it("B3 kopija ni uspela (simbolna povezava ven): razlog kopija-ni-uspela z vzrokom iz zaprtega nabora, brez poti; naloga tece", async () => {
    const e = await okolje("bk-povezava");
    symlinkSync("/etc/hostname", path.join(e.projekt, "skrivna-pot-ven"));
    git(e.projekt, "add", "-A");
    git(e.projekt, "commit", "-q", "-m", "povezava");
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.deepEqual([a.stanje, a.kopija, a.brezKopije, a.brezKopijeVzrok], ["tece", null, "kopija-ni-uspela", "povezava"]);
    assert.equal(e.klici[0]!.cwd, e.projekt);
    assert.doesNotMatch(readFileSync(path.join(e.podatki, "claude-naloge.json"), "utf8"), /povezava ven|skrivna-pot-ven/);
    // nujna kopija (v projektu ze dela agent) ob istem neuspehu se vedno zavrne s »kopija« (obstojece vedenje)
    e.zivi(true);
    const b = await dodeli(e, "pi", "Naloga dve.").catch((n: Error) => ({ stanje: "napaka", razlog: n.message, brezKopije: null }));
    assert.equal(b.razlog, "kopija");
    // T16: trditev preveri SHRANJENI zapis (kontrola: naloga dve je v stanju), ne predmeta iz catch
    const shranjena = JSON.parse(readFileSync(path.join(e.podatki, "claude-naloge.json"), "utf8")).naloge.find((n: { besedilo: string }) => n.besedilo === "Naloga dve.");
    assert.ok(shranjena, "naloga dve ni zapisana");
    assert.deepEqual([shranjena.stanje, shranjena.razlog, shranjena.brezKopije ?? null, shranjena.kopija ?? null], ["napaka", "kopija", null, null]);
    assert.equal(e.klici.length, 1, "naloga dve se ni zagnala");
  });

  it("naloga v kopiji nima razloga", async () => {
    const e = await okolje("bk-kopija");
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.ok(a.kopija);
    assert.equal(a.brezKopije, null);
    assert.equal(a.brezKopijeVzrok, null);
  });

  it("besedilo za vsak razlog in vzrok obstaja v vseh jezikih; vrstica pove izvirno mapo in razlog", () => {
    for (const r of RAZLOGI_BREZ_KOPIJE) {
      for (const [ime, j] of [["sl", sl], ["en", en]] as const) assert.ok((j as Record<string, string>)[BESEDA_BREZ_KOPIJE[r]]?.length > 10, `${ime} ${r}`);
    }
    for (const v of VZROKI_BREZ_KOPIJE) for (const j of [sl, en]) assert.ok((j as Record<string, string>)[BESEDA_VZROKA_KOPIJE[v]], v);
    assert.equal(vrsticaBrezKopije("ni-meje-pomnilnika", null, "sl"), `${sl.bkUvod} ${sl.bkNiMeje}`);
    assert.match(vrsticaBrezKopije("kopija-ni-uspela", "povezava", "en"), /original project folder.*symbolic link/);
    assert.match(sl.mpNamig, /izvirni mapi/);
    assert.match(en.mpNamig, /original folder/);
  });
});

// Lastnik 27. 12. 2026: »Spremebe se morejo shraniti označeno« - neshranjene spremembe gredo v oznacen posnetek, kopija nastane iz njega.
describe("oznacen posnetek neshranjenih sprememb", () => {
  const stanjeLastnika = (p: string) => [
    git(p, "status", "--porcelain"), git(p, "rev-parse", "HEAD"), git(p, "symbolic-ref", "HEAD"), git(p, "ls-files", "-s"),
    readFileSync(path.join(p, ".git", "index")).toString("base64"), git(p, "stash", "list"), git(p, "tag"), git(p, "branch", "--list", "glavna"),
  ];
  function umazi(e: E) {
    writeFileSync(path.join(e.projekt, ".gitignore"), "node_modules/\n.env\n");
    git(e.projekt, "add", "-A");
    git(e.projekt, "commit", "-q", "-m", "prezri");
    writeFileSync(path.join(e.projekt, "a.txt"), "lastnikovo nezapisano\n");
    writeFileSync(path.join(e.projekt, "nova.txt"), "nesledena\n");
    writeFileSync(path.join(e.projekt, ".env"), "SKRIVNOST=1\n");
    git(e.projekt, "status"); // osvezi stat v indeksu pred meritvijo
  }

  it("umazan repozitorij: naloga v kopiji s sledeno in nesledeno spremembo, brez prezrte; lastnikovo drevo, indeks, veja in HEAD nespremenjeni", async () => {
    const e = await okolje("po-umazan");
    umazi(e);
    const prej = stanjeLastnika(e.projekt);
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.equal(a.stanje, "tece", `razlog: ${a.razlog}`);
    assert.ok(a.kopija, `brezKopije: ${a.brezKopije} ${a.brezKopijeVzrok}`);
    assert.equal(a.brezKopije, null);
    assert.equal(a.posnetek, `refs/lina/posnetek/${a.id}`);
    assert.equal(readFileSync(path.join(a.kopija, "a.txt"), "utf8"), "lastnikovo nezapisano\n");
    assert.equal(readFileSync(path.join(a.kopija, "nova.txt"), "utf8"), "nesledena\n");
    assert.ok(!existsSync(path.join(a.kopija, ".env")), "prezrta datoteka ne sme v kopijo");
    assert.deepEqual(stanjeLastnika(e.projekt), prej);
    const commit = git(e.projekt, "rev-parse", "--verify", a.posnetek!);
    assert.equal(git(e.projekt, "rev-parse", `${commit}^`), git(e.projekt, "rev-parse", "HEAD"), "stars posnetka je HEAD");
    assert.match(git(e.projekt, "log", "-1", "--format=%an|%s", commit), new RegExp(`^Lina\\|.*${a.id}.*\\d{4}-\\d\\d-\\d\\dT`));
    assert.doesNotMatch(git(e.projekt, "ls-tree", "-r", "--name-only", commit), /\.env|lina-naloge/);
    assert.equal(a.vodja?.osnova, commit, "osnova pregleda je posnetek (diff = samo agentove spremembe)");
    assert.equal(git(e.projekt, "for-each-ref", "refs/tags", "refs/stash"), "");
  });

  it("oznaka z istim id ze obstaja (tuja ali prejsnji zagon): ni prepisana, posnetek zavrne", async () => {
    const e = await okolje("po-oznaka");
    umazi(e);
    const { posnetekSprememb } = await import("./claude-naloge-vodja.server.ts");
    const glava = git(e.projekt, "rev-parse", "HEAD");
    git(e.projekt, "update-ref", "refs/lina/posnetek/ab12cd34ef567890", glava);
    await assert.rejects(posnetekSprememb(deps(), e.podatki, "ab12cd34ef567890", e.projekt), /posnetek|update-ref/);
    assert.equal(git(e.projekt, "rev-parse", "refs/lina/posnetek/ab12cd34ef567890"), glava);
    const p = await posnetekSprememb(deps(), e.podatki, "ab12cd34ef567891", e.projekt);
    await assert.rejects(posnetekSprememb(deps(), e.podatki, "ab12cd34ef567891", e.projekt));
    assert.equal(git(e.projekt, "rev-parse", p.ref), p.commit);
    await assert.rejects(posnetekSprememb(deps(), e.podatki, "../x", e.projekt), /posnetek: id/);
  });

  it("nesledena simbolna povezava ven ne uide v kopijo: naloga tece v izvirniku z zapisanim razlogom, posnetek ostane kot varnostna kopija", async () => {
    const e = await okolje("po-povezava");
    symlinkSync("/etc/hostname", path.join(e.projekt, "ven"));
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.deepEqual([a.stanje, a.kopija, a.brezKopije, a.brezKopijeVzrok], ["tece", null, "kopija-ni-uspela", "povezava"]);
    assert.equal(a.posnetek, `refs/lina/posnetek/${a.id}`);
    assert.ok(!existsSync(path.join(e.podatki, "delo", a.id, "delo")), "worktree s povezavo ne sme ostati");
    assert.equal(e.klici[0]!.cwd, e.projekt);
  });

  it("nesledene datoteke nad mejo: brez posnetka, naloga tece v izvirniku (kopija-ni-uspela, kopija-velika)", async () => {
    const e = await okolje("po-velika");
    const { NAJVEC_BAJTOV_NESLEDENIH } = await import("./claude-naloge-vodja.server.ts");
    const fd = openSync(path.join(e.projekt, "velika.bin"), "w");
    ftruncateSync(fd, NAJVEC_BAJTOV_NESLEDENIH + 1);
    closeSync(fd);
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.deepEqual([a.stanje, a.kopija, a.brezKopije, a.brezKopijeVzrok, a.posnetek], ["tece", null, "kopija-ni-uspela", "kopija-velika", null]);
  });

  it("druga naloga v umazanem projektu, ko prva ze dela v kopiji iz posnetka: tudi ta dobi git kopijo iz svojega posnetka (ne kopije mape)", async () => {
    const e = await okolje("po-druga");
    umazi(e);
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.ok(a.vodja?.git);
    e.zivi(true);
    const b = await dodeli(e, "pi", "Naloga dve.");
    assert.equal(b.stanje, "tece", `razlog: ${b.razlog}`);
    assert.ok(b.kopija && b.kopija !== a.kopija);
    assert.deepEqual([b.vodja?.git, b.posnetek], [true, `refs/lina/posnetek/${b.id}`]);
    assert.equal(readFileSync(path.join(b.kopija, "nova.txt"), "utf8"), "nesledena\n");
  });

  // T1 (krog popravkov 27. 12. 2026): na zdruzitev gre samo agentov delez (posnetek..glava); spor s posnetkom odloci lastnik
  async function doKonca(e: E, a: JavnaNaloga, sprememba: (k: string) => void) {
    sprememba(a.kopija!);
    porocilo(a.kopija!, a.id, "Narejeno.");
    for (let i = 0; i < 3; i++) await e.korak();
    const r = await korakZa(e, a.id, "pregled");
    porocilo(r!.kopija!, r!.id, "NAJDBE: 0");
    for (let i = 0; i < 3; i++) await e.korak();
    return (await naloga(e, a.id)).vodja!;
  }

  it("samo nesledena lastnikova datoteka, agent jo spremeni: spor odloci lastnik, datoteka ni prepisana, nic ni zdruzeno", async () => {
    const e = await okolje("po-nesledena");
    writeFileSync(path.join(e.projekt, "nova.txt"), "lastnikova nesledena\n");
    const prej = stanjeLastnika(e.projekt);
    const a = await dodeli(e, "claude", "Naloga ena.");
    assert.ok(a.posnetek);
    const v = await doKonca(e, a, (k) => writeFileSync(path.join(k, "nova.txt"), "agent jo je prepisal\n"));
    assert.deepEqual([v.faza, v.razlog, v.sporDatoteke], ["lastnik", "spor", ["nova.txt"]]);
    assert.equal(readFileSync(path.join(e.projekt, "nova.txt"), "utf8"), "lastnikova nesledena\n");
    assert.deepEqual(stanjeLastnika(e.projekt), prej);
    assert.equal((await e.stanje()).zdruzitve.filter((z) => z.naloge.length).length, 0);
  });

  it("agent doda svojo datoteko ob lastnikovih neshranjenih spremembah: »Uveljavi« prinese samo agentovo delo, lastnikovo ostane neshranjeno", async () => {
    const e = await okolje("po-izhod");
    umazi(e);
    const a = await dodeli(e, "claude", "Naloga ena.");
    const v = await doKonca(e, a, (k) => writeFileSync(path.join(k, "c.txt"), "agent\n"));
    assert.equal(v.faza, "zdruzeno");
    const zd = (await e.stanje()).zdruzitve[0]!;
    await e.ukaz({ ukaz: "uveljavi", projekt: e.projekt, zgostitev: zd.zgostitev });
    assert.equal(readFileSync(path.join(e.projekt, "c.txt"), "utf8"), "agent\n");
    assert.equal(readFileSync(path.join(e.projekt, "a.txt"), "utf8"), "lastnikovo nezapisano\n");
    assert.equal(readFileSync(path.join(e.projekt, "nova.txt"), "utf8"), "nesledena\n");
    assert.match(git(e.projekt, "status", "--porcelain"), /M a\.txt/);
    assert.equal((await naloga(e, a.id)).vodja?.faza, "uveljavljeno");
  });

  it("agent prepise iste vrstice kot lastnikova neshranjena sprememba: spor odloci lastnik, lastnikove datoteke ostanejo nedotaknjene", async () => {
    const e = await okolje("po-vrnitev");
    umazi(e);
    const prej = stanjeLastnika(e.projekt);
    const a = await dodeli(e, "claude", "Naloga ena.");
    const v = await doKonca(e, a, (k) => writeFileSync(path.join(k, "a.txt"), "agent je vse prepisal\n"));
    assert.deepEqual([v.faza, v.razlog], ["lastnik", "spor"]);
    assert.equal(readFileSync(path.join(e.projekt, "a.txt"), "utf8"), "lastnikovo nezapisano\n");
    assert.deepEqual(stanjeLastnika(e.projekt), prej);
  });
});

// B1 (varnostni pregled 27. 12. 2026): agent z omejenimi mapami v IZVIRNIKU ne sme pisati v .git (hooks, config bi tekli zunaj peskovnika).
describe("B1: .git izvirnika samo za branje tudi v terminalskem peskovniku (agy, gemini)", { skip: samoLinux("peskovnik bwrap je samo na Linuxu") }, () => {
  for (const agent of ["agy", "gemini"]) {
    it(`${agent} brez kopije: projekt zapisljiv, .git za njim vezan samo za branje; naloga tece`, async () => {
      const e = await okolje(`b1-${agent}`, { brez: "systemd-run" });
      const a = await dodeli(e, agent, "Naloga ena.");
      assert.deepEqual([a.stanje, a.kopija], ["tece", null], `razlog: ${a.razlog}`);
      const u = e.klici[0]!.args;
      const mesto = (...d: string[]) => u.findIndex((_, i) => d.every((x, j) => u[i + j] === x));
      const git = path.join(e.projekt, ".git");
      const projekt = mesto("--bind", e.projekt, e.projekt);
      assert.ok(projekt >= 0, "projekt ni zapisljiv");
      assert.ok(mesto("--ro-bind", git, git) > projekt, "ni --ro-bind .git za vezavo projekta");
    });
  }

  it("agy v kopiji: nespremenjeno (izvirnik ni vezan za pisanje, dodatne vezave .git ni)", async () => {
    const e = await okolje("b1-kopija");
    const a = await dodeli(e, "agy", "Naloga ena.");
    assert.ok(a.kopija);
    const u = e.klici[0]!.args;
    assert.ok(!u.some((x, j) => x === "--bind" && u[j + 1] === e.projekt));
  });

  it(".git kot simbolna povezava: naloga se NE zavrne (lastnik: vedno se izvede), cilj povezave je vezan samo za branje", async () => {
    const e = await okolje("b1-povezava", { brez: "systemd-run" });
    // T4: cilj je ZNOTRAJ projekta (cilj zunaj projekta: tok-nalog-popravki.test.ts)
    const pravi = path.join(e.projekt, ".pravi-git");
    renameSync(path.join(e.projekt, ".git"), pravi);
    symlinkSync(pravi, path.join(e.projekt, ".git"));
    const a = await dodeli(e, "agy", "Naloga ena.");
    assert.equal(a.stanje, "tece", `razlog: ${a.razlog}`);
    const u = e.klici[0]!.args;
    assert.ok(u.some((x, j) => x === "--ro-bind" && u[j + 1] === pravi && u[j + 2] === pravi));
  });
});

// Lastnik 27. 12. 2026: »Tudi ce claude ni dosegljiv se more naloga izvesti« in »Naloga se more tudi pregledati tudi če ni drugega
// pregledovalca«: nastavljeni pregledovalec -> drug pripravljen agent -> isti agent v loceni seji (oznaceno); nikoli zdruzitev brez pregleda.
describe("pregled se vedno opravi: nadomestni pregledovalec", () => {
  const programi = [...new Set(AGENTI.map((a) => OPIS_AGENTOV[a].program))];
  const samo = (...pripravljeni: string[]) => programi.filter((p) => !pripravljeni.includes(p));
  async function doPregleda(e: E, a: JavnaNaloga) {
    writeFileSync(path.join(a.kopija!, "c.txt"), "nova\n");
    porocilo(a.kopija!, a.id, "Narejeno.");
    await e.korak();
    await e.korak();
    return korakZa(e, a.id, "pregled");
  }

  it("claude ni pripravljen, grok je: naloga v kopiji, pregleda grok", async () => {
    const e = await okolje("np-grok", { brez: samo("pi", "grok") });
    const a = await dodeli(e, "pi", "Naloga ena.");
    assert.ok(a.kopija, `brezKopije: ${a.brezKopije}`);
    const r = await doPregleda(e, a);
    assert.equal(r?.agent, "grok");
    const v = (await naloga(e, a.id)).vodja!;
    assert.deepEqual([v.faza, v.pregledovalec, v.pregledSam ?? false], ["pregled", "grok", false]);
  });

  it("drug agent je pripravljen: nadomestni pregledovalec ni nikoli izvajalec sam", async () => {
    const e = await okolje("np-drug", { brez: ["claude"] });
    const a = await dodeli(e, "agy", "Naloga ena.");
    const r = await doPregleda(e, a);
    assert.ok(r && r.agent !== "agy" && r.agent !== "claude", r?.agent);
    assert.equal((await naloga(e, a.id)).vodja!.pregledSam ?? false, false);
    // deterministicno: prvi pripravljeni po vrstnem redu AGENTI
    assert.equal(r.agent, AGENTI.find((x) => x !== "claude" && x !== "agy"));
  });

  it("pripravljen je samo izvajalec: pregleda isti agent v loceni seji (nova naloga, samo diff), oznaceno; zdruzitev sele po pregledu", async () => {
    const e = await okolje("np-sam", { brez: samo("pi") });
    const a = await dodeli(e, "pi", "Naloga ena.");
    assert.ok(a.kopija);
    const r = await doPregleda(e, a);
    assert.equal(r?.agent, "pi");
    assert.notEqual(r.id, a.id);
    assert.notEqual(r.kopija, a.kopija, "pregled tece v loceni mapi z diffom, ne v kopiji izvajalca");
    assert.doesNotMatch(r.besedilo, /Naloga ena|Narejeno/, "brez konteksta izvajalca");
    const v = (await naloga(e, a.id)).vodja!;
    assert.deepEqual([v.faza, v.pregledovalec, v.pregledSam], ["pregled", "pi", true]);
    assert.equal((await e.stanje()).zdruzitve.length, 0);
  });

  it("pregledovalec odpove med nalogo (zagon pregleda pade): pregled prevzame naslednji pripravljeni", async () => {
    const e = await okolje("np-odpove");
    const a = await dodeli(e, "pi", "Naloga ena.");
    writeFileSync(path.join(a.kopija!, "c.txt"), "nova\n");
    porocilo(a.kopija!, a.id, "Narejeno.");
    await korakRazporejevalnika(e.podatki, e.o, new Date(T0.getTime() + 500 * MIN));
    await korakVodje(e.podatki, e.o, new Date(T0.getTime() + 501 * MIN));
    const prvi = (await e.stanje()).naloge.find((n) => n.za === a.id && n.vloga === "pregled")!;
    assert.deepEqual([prvi.agent, prvi.stanje], ["claude", "dodeljeno"]);
    await e.ukaz({ ukaz: "agenti", agenti: { claude: false } });
    await e.korak();
    await e.korak();
    assert.equal((await naloga(e, prvi.id)).stanje, "napaka");
    const drugi = await korakZa(e, a.id, "pregled");
    assert.equal(drugi?.agent, "agy");
    const v = (await naloga(e, a.id)).vodja!;
    assert.deepEqual([v.faza, v.pregledovalec, v.odpovedali], ["pregled", "agy", ["claude"]]);
  });

  it("pregledovalec umre med pregledom (terminal mrtev, porocila ni, odlog mine): pregled ne obtici, prevzame ga naslednji pripravljeni", async () => {
    const e = await okolje("np-umre");
    const a = await dodeli(e, "pi", "Naloga ena.");
    const prvi = await doPregleda(e, a);
    assert.deepEqual([prvi?.agent, prvi?.stanje], ["claude", "tece"]);
    const pozneje = new Date(T0.getTime() + 24 * 60 * MIN);
    await korakVodje(e.podatki, e.o, pozneje);
    const v = (await naloga(e, a.id)).vodja!;
    assert.deepEqual([v.faza, v.pregledovalec, v.odpovedali], ["pregled", "agy", ["claude"]]);
    assert.equal((await naloga(e, prvi!.id)).stanje, "napaka");
  });

  it("zagon pregleda spodleti pri vseh: naloga ostane v kopiji z zapisanim razlogom, nic se ne zdruzi in nic ne vrne v projekt", async () => {
    const e = await okolje("np-nihce");
    const a = await dodeli(e, "pi", "Naloga ena.");
    writeFileSync(path.join(a.kopija!, "c.txt"), "nova\n");
    porocilo(a.kopija!, a.id, "Narejeno.");
    await korakRazporejevalnika(e.podatki, e.o, new Date(T0.getTime() + 500 * MIN));
    await korakVodje(e.podatki, e.o, new Date(T0.getTime() + 501 * MIN));
    await e.ukaz({ ukaz: "agenti", agenti: Object.fromEntries(AGENTI.map((x) => [x, false])) });
    for (let i = 0; i < 4; i++) await e.korak();
    const g = await naloga(e, a.id);
    assert.deepEqual([g.vodja?.faza, g.vodja?.razlog], ["lastnik", "brez-pregleda"]);
    assert.ok(g.kopija && existsSync(path.join(g.kopija, "c.txt")), "delo ostane v kopiji");
    assert.ok(!existsSync(path.join(e.projekt, "c.txt")), "nic vrnjeno v projekt");
    assert.equal((await e.stanje()).zdruzitve.length, 0);
  });

  it("besedila: razlog brez pregleda, kdo je pregledal in oznaka istega agenta v vseh jezikih", () => {
    for (const j of [sl, en] as Record<string, string>[]) for (const k of ["vdRBrezPregleda", "vdPregledal", "vdPregledSam"]) assert.ok(j[k]?.length > 5, k);
    assert.ok((RAZLOGI_VODJE as readonly string[]).includes("brez-pregleda"));
  });
});
