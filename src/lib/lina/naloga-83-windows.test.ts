/**
 * Naloga 83: danasnje novosti Line na Windows - preizkusi s SIMULIRANO platformo (parameter platforma, ne process.platform).
 * Vsak preizkus razen varovala za agenta na kodi pred popravkom pade (nove funkcije se uvozijo dinamicno, da manjkajoca ne podre
 * cele datoteke).
 * Vedenje na pravem Windows NI preverjeno (POROCILO-83.md, seznam za pravo napravo).
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { AGENTI } from "./claude-naloge.ts";
import { najdiNaPoti, podpisSeznama, ukazClaudeNalog, type Odvisnosti, type PreverbaZagona } from "./claude-naloge.server.ts";
import { okoljeZaGh } from "./gradnje-github.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { potrdiOpozorilo } from "./opozorilo.server.ts";
import { stanjePrijave, ukazPrijave, zacniPrijavo } from "./prijava-google.server.ts";
import { okoljeOrodij } from "./razvojni-tok.server.ts";
import { stanjeUpravljanjaLastnik } from "./upravljanje-zaslona.server.ts";

const KOREN = realpathSync(mkdtempSync(path.join(tmpdir(), "lina-n83-")));
const T0 = new Date("2026-11-29T20:00:00.000Z");
const WIN_OKOLJE: NodeJS.ProcessEnv = {
  Path: "C:\\Windows\\system32;C:\\Program Files\\Git\\cmd",
  SystemRoot: "C:\\Windows",
  USERPROFILE: "C:\\Users\\Ime Priimek",
  TEMP: "C:\\Users\\Ime Priimek\\AppData\\Local\\Temp",
  LOCALAPPDATA: "C:\\Users\\Ime Priimek\\AppData\\Local",
  OPENAI_API_KEY: "sk-skrivnost",
  GH_TOKEN: "ghp_skrivnost",
};

describe("naloga 83: zagon paketne skripte (gcloud.cmd) na Windows", () => {
  it("ukazZagona: .cmd na Windows gre prek cmd.exe z absolutno potjo in dobesednimi argumenti; drugod in .exe nespremenjeno", async () => {
    const { ukazZagona } = await import("./platforma.server.ts");
    assert.equal(typeof ukazZagona, "function", "ukazZagona manjka");
    const gc = "C:\\Users\\Ime Priimek\\AppData\\Local\\Lina\\gcloud\\google-cloud-sdk\\bin\\gcloud.cmd";
    const u = ukazZagona(gc, ["auth", "application-default", "login", "--quiet"], "win32", { SystemRoot: "C:\\Windows" });
    assert.equal(u.ukaz, "C:\\Windows\\System32\\cmd.exe");
    assert.deepEqual(u.args.slice(0, 4), ["/d", "/v:off", "/s", "/c"]);
    assert.equal(u.args[4], `""${gc}" "auth" "application-default" "login" "--quiet""`);
    assert.equal(u.windowsVerbatimArguments, true);
    // privzeta mapa namestitve gcloud ima oklepaje in presledke: v narekovajih so dovoljeni
    assert.doesNotThrow(() => ukazZagona("C:\\Program Files (x86)\\Google\\Cloud SDK\\google-cloud-sdk\\bin\\gcloud.cmd", ["--version"], "win32", {}));
    assert.throws(() => ukazZagona("C:\\a%PATH%\\gcloud.cmd", [], "win32", {}), /cmd\.exe/);
    assert.throws(() => ukazZagona(gc, ['x" & calc'], "win32", {}), /cmd\.exe/);
    assert.deepEqual(ukazZagona("/usr/bin/gcloud", ["a"], "linux"), { ukaz: "/usr/bin/gcloud", args: ["a"] });
    assert.deepEqual(ukazZagona("C:\\x\\llama-server.exe", ["a"], "win32"), { ukaz: "C:\\x\\llama-server.exe", args: ["a"] });
  });

  it("ukazPrijave na Windows ne zazene gcloud.cmd neposredno (Node bi ga zavrnil z EINVAL)", () => {
    const u = (ukazPrijave as (g: string, p?: NodeJS.Platform) => { ukaz: string; args: string[] })("C:\\L\\bin\\gcloud.cmd", "win32");
    assert.match(u.ukaz, /cmd\.exe$/i);
    assert.ok(u.args.at(-1)!.includes('"auth" "application-default" "login" "--quiet"'), u.args.join(" "));
    assert.deepEqual(ukazPrijave("/x/gcloud", "linux"), { ukaz: "/x/gcloud", args: ["auth", "application-default", "login", "--quiet"] });
  });

  it("sinhrona izjema zagona (kot EINVAL na Windows) je napaka »zagon«, ne vecno »caka«", () => {
    let izid: ReturnType<typeof stanjePrijave> | undefined;
    assert.doesNotThrow(() => {
      izid = zacniPrijavo(path.join(KOREN, "gcloud\0neveljavno"), path.join(KOREN, "konf"));
    });
    assert.equal(izid?.faza, "napaka");
    assert.equal(stanjePrijave().faza, "napaka");
    assert.equal(stanjePrijave().vzrok, "zagon");
  });
});

describe("naloga 83: okolje za git in gh na Windows", () => {
  it("okoljeOrodij: na Windows Path, SystemRoot, TEMP in profil ostanejo, kljuci ne; na Linuxu brez sprememb", () => {
    const w = (okoljeOrodij as (o: NodeJS.ProcessEnv, g: boolean, p?: NodeJS.Platform) => NodeJS.ProcessEnv)(WIN_OKOLJE, false, "win32");
    assert.equal(w.Path, WIN_OKOLJE.Path);
    assert.equal(w.SystemRoot, "C:\\Windows");
    assert.equal(w.USERPROFILE, WIN_OKOLJE.USERPROFILE);
    assert.equal(w.TEMP, WIN_OKOLJE.TEMP);
    assert.equal(w.OPENAI_API_KEY, undefined);
    assert.equal(w.GH_TOKEN, undefined);
    assert.deepEqual(okoljeOrodij(WIN_OKOLJE, false, "linux"), { GIT_TERMINAL_PROMPT: "0" });
    assert.deepEqual(okoljeOrodij({ PATH: "/usr/bin", HOME: "/h", X: "1" }, false, "linux"), { PATH: "/usr/bin", HOME: "/h", GIT_TERMINAL_PROMPT: "0" });
  });

  it("okoljeZaGh: na Windows Path in SystemRoot, brez zetona okolja", () => {
    const w = (okoljeZaGh as (o: NodeJS.ProcessEnv, g: boolean, p?: NodeJS.Platform) => NodeJS.ProcessEnv)(WIN_OKOLJE, true, "win32");
    assert.equal(w.Path, WIN_OKOLJE.Path);
    assert.equal(w.SystemRoot, "C:\\Windows");
    assert.equal(w.GH_TOKEN, undefined);
    assert.equal(w.OPENAI_API_KEY, undefined);
    assert.equal(okoljeZaGh(WIN_OKOLJE, true, "linux").Path, undefined);
  });

  it("git: na Windows kljuke v absolutni mapi Line (ne \\dev\\null na disku C:, ne relativni NUL v drevesu), datoteke na NUL; Linux /dev/null", async () => {
    const m = (await import("./razvojni-tok.server.ts")) as Record<string, unknown>;
    assert.equal(typeof m.gitVarno, "function", "gitVarno manjka");
    const gitVarno = m.gitVarno as (p?: NodeJS.Platform, podatki?: string) => string[];
    const gitOkoljeVarno = m.gitOkoljeVarno as (p?: NodeJS.Platform) => Record<string, string>;
    const podatki = "C:\\Users\\Ime Priimek\\AppData\\Local\\Lina";
    assert.ok(gitVarno("win32", podatki).includes(`core.hooksPath=${podatki}\\git-brez-kljuk`), gitVarno("win32", podatki).join(" "));
    assert.ok(gitVarno("win32", podatki).includes("core.attributesFile=NUL"));
    assert.ok(!gitVarno("win32", podatki).includes("core.hooksPath=NUL"));
    assert.equal(gitOkoljeVarno("win32").GIT_CONFIG_GLOBAL, "NUL");
    assert.ok(gitVarno("linux", "/x").includes("core.hooksPath=/dev/null"));
    // Najdba CodeRabbit: GIT_VARNO uporabi platformo, na kateri tece preizkus (na Windows je drugacna).
    if (process.platform !== "win32") assert.deepEqual(m.GIT_VARNO, gitVarno("linux"), "na Linuxu konstanta enaka kot pred nalogo 83");
    else assert.deepEqual(m.GIT_VARNO, gitVarno("win32"), "na Windows konstanta za Windows");
    assert.equal(gitOkoljeVarno("linux").GIT_CONFIG_GLOBAL, "/dev/null");
    assert.ok(!gitVarno("win32", podatki).some((a) => a.includes("/dev/null")));
  });

  it("gh prijava (github-dostop): na Windows Path in SystemRoot, brez zetona okolja; Linux brez sprememb", async () => {
    const { okoljeZaGh: zaPrijavo } = await import("./github-dostop.server.ts");
    const w = (zaPrijavo as (o: NodeJS.ProcessEnv, p?: NodeJS.Platform) => NodeJS.ProcessEnv)(WIN_OKOLJE, "win32");
    assert.equal(w.Path, WIN_OKOLJE.Path);
    assert.equal(w.SystemRoot, "C:\\Windows");
    assert.equal(w.GH_TOKEN, undefined);
    assert.equal(w.OPENAI_API_KEY, undefined);
    assert.equal((zaPrijavo as (o: NodeJS.ProcessEnv, p?: NodeJS.Platform) => NodeJS.ProcessEnv)(WIN_OKOLJE, "linux").Path, undefined);
  });

  it("odstranitev kopije: povezava node_modules se odstrani kot povezava, izvirni node_modules ostane", async () => {
    const m = (await import("./delovna-kopija.server.ts")) as Record<string, unknown>;
    assert.equal(typeof m.odstraniPovezavoModulov, "function", "odstraniPovezavoModulov manjka");
    const baza = realpathSync(mkdtempSync(path.join(KOREN, "nm-")));
    const izvor = path.join(baza, "izvor", "node_modules");
    const kopija = path.join(baza, "kopija");
    mkdirSync(path.join(izvor, "paket"), { recursive: true });
    writeFileSync(path.join(izvor, "paket", "index.js"), "1");
    mkdirSync(kopija);
    symlinkSync(izvor, path.join(kopija, "node_modules"), "junction");
    await (m.odstraniPovezavoModulov as (k: string) => Promise<void>)(kopija);
    assert.equal(existsSync(path.join(kopija, "node_modules")), false);
    assert.equal(readFileSync(path.join(izvor, "paket", "index.js"), "utf8"), "1");
    // prava mapa (ne povezava) ostane - gre z drevesom
    mkdirSync(path.join(kopija, "node_modules"));
    await (m.odstraniPovezavoModulov as (k: string) => Promise<void>)(kopija);
    assert.equal(existsSync(path.join(kopija, "node_modules")), true);
  });

  it("delovna kopija: node_modules kot junction (Windows brez skrbniskih pravic), nikoli simbolna povezava tipa »dir«", () => {
    const vir = readFileSync(new URL("./delovna-kopija.server.ts", import.meta.url), "utf8");
    assert.doesNotMatch(vir, /symlink\([^)]*"dir"\)/);
    assert.equal((vir.match(/symlink\(realModules, ciljModules, "junction"\)/g) ?? []).length, 2);
  });
});

describe("naloga 83: besedila na Windows", () => {
  it("zazeni_preizkuse na Windows: jasno, da peskovnika ni, brez napotila na agenta s peskovnikom", async () => {
    const baza = realpathSync(mkdtempSync(path.join(KOREN, "pr-")));
    const root = path.join(baza, "podatki");
    const projekt = path.join(baza, "projekt");
    await mkdir(root, { recursive: true });
    await mkdir(projekt, { recursive: true });
    await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [projekt], naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", [projekt]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) }));
    await writeFile(path.join(projekt, "package.json"), JSON.stringify({ name: "x", scripts: { test: "node -e 1" } }));
    const orodje = orodjaLine(root, { platforma: "win32" } as never).find((x) => x.definicija.ime === "zazeni_preizkuse")!;
    const r = await orodje.izvedi({ mapa: projekt, ukaz: "npm test" }, { nalogaId: "o-n83", signal: new AbortController().signal });
    assert.ok("napaka" in r, JSON.stringify(r).slice(0, 300));
    assert.match(r.napaka, /Na Windows/);
    assert.doesNotMatch(r.napaka, /Claude Code/);
  });

  // varovalo (ze na osnovi zeleno: razlogTerminala v zazeniZapis): ostane, da sprememba zagona ne vrne besedila »namestite xterm« na Windows
  it("zgradi_deb_paket z lokalno na Windows: jasno, da je to samo Linux, in pot prek GitHuba", async () => {
    const root = realpathSync(mkdtempSync(path.join(KOREN, "deb-")));
    const orodje = orodjaLine(root, { platforma: "win32" } as never).find((x) => x.definicija.ime === "zgradi_deb_paket")!;
    const r = await orodje.izvedi({ mapa: path.join(root, "x"), lokalno: true }, { nalogaId: "o-n83", signal: new AbortController().signal });
    assert.ok("napaka" in r, JSON.stringify(r).slice(0, 300));
    assert.match(r.napaka, /Na Windows.*GitHub/);
  });

  it("agent Claude Code na Windows: razlog »ni-na-voljo« (besedilo rcNiNaVoljo), ne »ni-terminala« (namestite xterm)", async () => {
    const osnova = path.join(KOREN, "agent");
    const dom = path.join(osnova, "dom");
    const podatki = path.join(osnova, "podatki");
    const projekt = path.join(dom, "projekt");
    mkdirSync(projekt, { recursive: true });
    mkdirSync(podatki, { recursive: true });
    writeFileSync(path.join(projekt, "a.txt"), "a");
    const token = await setupOwner("geslo-test-1234", podatki);
    await potrdiOpozorilo(podatki);
    const preverba: PreverbaZagona = async () => ({ koda: 0, izpis: "2.1.0 (Claude Code)", potekel: false });
    const o: Odvisnosti = {
      dom, platforma: "win32", zagonLine: T0, preveriZagon: preverba,
      najdi: (p) => ((AGENTI as readonly string[]).includes(p) ? `C:\\bin\\${p}.exe` : p === "bwrap" ? null : najdiNaPoti(p)),
      zazeni: async () => 4_300_000,
    };
    const z = await ukazClaudeNalog(token, { ukaz: "dodeli", agent: "claude", mapa: projekt, besedilo: "Dodaj funkcijo vsota.", pogoj: "zdaj" }, podatki, o, T0).then(
      (s) => ({ razlog: s.naloge[0]?.razlog ?? s.naloge[0]?.stanje }),
      (e: unknown) => ({ razlog: (e as { razlog?: string }).razlog ?? String(e) }),
    );
    assert.equal(z.razlog, "ni-na-voljo");
  });

  it("stikalo »Lina sme upravljati racunalnik«: na Windows ni na voljo (privzeti vklop ne obljublja dejanj), na Linuxu je", async () => {
    const podatki = path.join(KOREN, "upravljanje");
    mkdirSync(podatki, { recursive: true });
    const token = await setupOwner("geslo-test-1234", podatki);
    const st = stanjeUpravljanjaLastnik as (t: string, d: string, p?: NodeJS.Platform) => Promise<{ vklopljen: boolean; naVoljo?: boolean }>;
    assert.equal((await st(token, podatki, "win32")).naVoljo, false);
    assert.equal((await st(token, podatki, "linux")).naVoljo, true);
    const besedila = readFileSync(new URL("../../components/lina2/besedila.ts", import.meta.url), "utf8");
    assert.equal((besedila.match(/upravljanjeNiNaVoljoWindows:/g) ?? []).length, 2, "sl in en");
  });
});
