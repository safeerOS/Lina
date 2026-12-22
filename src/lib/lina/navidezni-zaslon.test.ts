/**
 * F1 Linin navidezni zaslon (lastnik 16. 12. 2026: »lina dobi svoj virtualni zaslon tako omogocimo da ne moti uporabnika in uporabnik
 * lahko spremlja njen virtualni zaslon ... na drugem zaslonu poveznao z hdmi ...«). Xephyr = okno, ki je Linin zaslon (ogled);
 * Xvfb = brez ogleda. Samo lokalno (-nolisten tcp), s piskotkom (-auth, 600), ustavitev po PID. NACRT-LINA-FREEFALL-NAVIDEZNI-ZASLON.md.
 */
import assert from "node:assert/strict";
import { mkdtemp, stat } from "node:fs/promises";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { orodjaUpravljanja } from "./upravljanje-zaslona.server.ts";
import {
  argumentiZaslona,
  okoljeLininegaZaslona,
  prostaStevilka,
  ustaviZaslon,
  vklopiZaslon,
  zOkoljemLininegaZaslona,
  type OdvisnostiZaslona,
} from "./navidezni-zaslon.server.ts";
// kazalec za Safeer Link se v preizkusih ne sme zapisati v pravi XDG_RUNTIME_DIR
process.env.XDG_RUNTIME_DIR = mkdtempSync(path.join(tmpdir(), "lina-zaslon-run-"));

afterEach(() => void ustaviZaslon());
/** Cas zagona tega procesa (polje 22 v /proc/self/stat): Kernel ga primerja s pidom v zapisu okolja. */
const ZAGON_LINE = (() => { const st = readFileSync(`/proc/${process.pid}/stat`, "utf8"); return st.slice(st.lastIndexOf(")") + 2).split(" ")[19]; })();

function lazno(o: { prezgodajKonec?: boolean; pripravljen?: boolean } = {}) {
  const zagoni: { program: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
  /** Upravljalnik oken (zadnji zagon na Lininem zaslonu), loceno od X streznika. */
  const upravljalniki: ((typeof zagoni)[number] & { poStrezniku: boolean })[] = [];
  let upravljalnikUstavljen = 0;
  const xauth: { auth: string; stevilka: number; piskotek: string }[] = [];
  let ustavljen = 0;
  const odv: OdvisnostiZaslona = {
    zaseden: (n) => n === 47,
    najdi: (ime) => `/usr/bin/${ime}`,
    xauth: async (auth, stevilka, piskotek) => void xauth.push({ auth, stevilka, piskotek }),
    zazeni: (program, args, env) => {
      if (/\/(metacity|marco)$/.test(program)) {
        upravljalniki.push({ program, args, env, poStrezniku: zagoni.length > 0 });
        return { pid: 4343, ustavi: () => void upravljalnikUstavljen++, konec: new Promise<void>(() => {}) };
      }
      zagoni.push({ program, args, env });
      return { pid: 4242, ustavi: () => void ustavljen++, konec: o.prezgodajKonec ? Promise.resolve() : new Promise<void>(() => {}) };
    },
    pripravljen: async () => o.pripravljen ?? true,
    vodilo: async () => null, // brez pravega dbus-daemon v enotskih preizkusih
    okolje: { DISPLAY: ":0", XAUTHORITY: "/dom/.Xauthority", HOME: "/dom", SKRIVNI_KLJUC: "x", PATH: "/usr/bin" },
  };
  return { odv, zagoni, upravljalniki, xauth, ustavljen: () => ustavljen, upravljalnikUstavljen: () => upravljalnikUstavljen };
}

describe("argumentiZaslona", () => {
  it("Xvfb (ozadje): samo lokalno, s piskotkom, prava velikost", () => {
    const { program, args } = argumentiZaslona("ozadje", 48, "/p/zaslon.auth");
    assert.equal(program, "Xvfb");
    assert.equal(args[0], ":48");
    assert.equal(args[args.indexOf("-nolisten") + 1], "tcp");
    assert.equal(args[args.indexOf("-auth") + 1], "/p/zaslon.auth");
    assert.ok(args.includes("1920x1080x24"));
    assert.ok(!args.includes("-listen"));
  });
  it("0.2.64: brez MIT-SHM (program v peskovniku ima svoj IPC; z razsiritvijo so bila okna GTK4 in OpenGL crna)", () => {
    for (const vrsta of ["ozadje", "ogled"] as const) {
      const { args } = argumentiZaslona(vrsta, 47, "/a");
      assert.equal(args[args.indexOf("-extension") + 1], "MIT-SHM", vrsta);
    }
  });
  it("Xephyr (ogled): okno z naslovom, samo lokalno, s piskotkom, brez zajema tipkovnice gostitelja", () => {
    const { program, args } = argumentiZaslona("ogled", 48, "/p/zaslon.auth");
    assert.equal(program, "Xephyr");
    assert.equal(args[0], ":48");
    assert.equal(args[args.indexOf("-nolisten") + 1], "tcp");
    assert.equal(args[args.indexOf("-auth") + 1], "/p/zaslon.auth");
    assert.equal(args[args.indexOf("-screen") + 1], "1920x1080");
    assert.ok(args.includes("-no-host-grab"));
    assert.equal(args[args.indexOf("-title") + 1], "Linin zaslon");
  });
});

describe("prostaStevilka", () => {
  it("preskoci zasedene, vrne null, ko ni proste", () => {
    assert.equal(prostaStevilka((n) => n < 50), 50);
    assert.equal(prostaStevilka(() => true), null);
  });
});

describe("vklopiZaslon / ustaviZaslon", () => {
  it("zazene zaslon s piskotkom (600) in ozkim okoljem; orodja dobijo DISPLAY Lininega zaslona; ustavitev pocisti", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    const r = await vklopiZaslon(root, "ogled", l.odv);
    assert.deepEqual(r, { ok: true, stevilka: 48, vrsta: "ogled" });
    assert.equal(l.zagoni.length, 1);
    assert.equal(l.zagoni[0].program, "/usr/bin/Xephyr");
    const auth = l.zagoni[0].args[l.zagoni[0].args.indexOf("-auth") + 1];
    assert.ok(auth.startsWith(root), auth);
    assert.equal((await stat(auth)).mode & 0o777, 0o600);
    assert.match(l.xauth[0].piskotek, /^[0-9a-f]{32}$/);
    assert.equal(l.xauth[0].stevilka, 48);
    // Xephyr potrebuje gostiteljev zaslon, a ne kljucev iz okolja Line
    assert.equal(l.zagoni[0].env.DISPLAY, ":0");
    assert.equal(l.zagoni[0].env.SKRIVNI_KLJUC, undefined);
    assert.deepEqual(okoljeLininegaZaslona(), { DISPLAY: ":48", XAUTHORITY: auth });
    const e = zOkoljemLininegaZaslona({ DISPLAY: ":0", XAUTHORITY: "/dom/.Xauthority", HOME: "/dom" });
    assert.equal(e.DISPLAY, ":48");
    assert.equal(e.XAUTHORITY, auth);
    assert.equal(e.HOME, "/dom");
    const r2 = await vklopiZaslon(root, "ogled", l.odv);
    assert.equal(r2.ok, true);
    assert.equal(l.zagoni.length, 1, "drugi vklop ne zazene drugega zaslona");
    assert.equal(ustaviZaslon(), true);
    assert.equal(l.ustavljen(), 1);
    assert.equal(okoljeLininegaZaslona(), null);
    assert.equal(existsSync(auth), false, "piskotek se po ustavitvi izbrise");
    assert.equal(zOkoljemLininegaZaslona({ DISPLAY: ":0" }).DISPLAY, ":0", "brez Lininega zaslona ostane uporabnikov");
  });

  it("Xvfb (ozadje) ne dobi gostiteljevega DISPLAY", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    await vklopiZaslon(root, "ozadje", l.odv);
    assert.equal(l.zagoni[0].program, "/usr/bin/Xvfb");
    assert.equal(l.zagoni[0].env.DISPLAY, undefined);
  });

  it("ogled brez gostiteljevega zaslona: napaka brez zagona", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    l.odv.okolje = { HOME: "/dom" };
    const r = await vklopiZaslon(root, "ogled", l.odv);
    assert.equal(r.ok, false);
    assert.equal(l.zagoni.length, 0);
  });

  it("zaslon se ne pripravi ali se takoj konca: napaka, proces ustavljen, stanje prazno", async () => {
    for (const o of [{ pripravljen: false }, { prezgodajKonec: true, pripravljen: false }]) {
      const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
      const l = lazno(o);
      const r = await vklopiZaslon(root, "ozadje", l.odv);
      assert.equal(r.ok, false, JSON.stringify(o));
      assert.equal(okoljeLininegaZaslona(), null);
      assert.equal(l.ustavljen(), 1, "proces, ki se ni pripravil, se ustavi");
    }
  });

  it("brez programa (Xephyr ni namescen): napaka z navodilom", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    l.odv.najdi = () => null;
    const r = await vklopiZaslon(root, "ogled", l.odv);
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.napaka, /xserver-xephyr/);
  });
});

describe("orodja za okna delajo na Lininem zaslonu", () => {
  it("ko je Linin zaslon vklopljen, xdotool/xprop dobijo njen DISPLAY in XAUTHORITY; brez njega uporabnikovega", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const okolja: NodeJS.ProcessEnv[] = [];
    const t = orodjaUpravljanja(root, {
      izvedi: async (_p, _a, op) => (okolja.push(op?.env ?? {}), Promise.reject(new Error("lazno"))),
      najdi: (ime) => `/usr/bin/${ime}`,
      okolje: { DISPLAY: ":0", XAUTHORITY: "/dom/.Xauthority", HOME: "/dom" },
      windows: false,
      zagonProcesa: async () => "1",
      skripta: "/lazno/lina-atspi.py",
    });
    const okno = t.find((o) => o.definicija.ime === "okno_v_ospredju_racunalnika")!;
    const k = { nalogaId: "n-zaslon", signal: AbortSignal.timeout(5000), potrjeno: false };
    await okno.izvedi({ namen: "katero okno" }, k);
    assert.ok(okolja.length > 0);
    assert.ok(okolja.every((e) => e.DISPLAY === ":0"), JSON.stringify(okolja));
    okolja.length = 0;
    const l = lazno();
    await vklopiZaslon(root, "ozadje", l.odv);
    const auth = okoljeLininegaZaslona()!.XAUTHORITY;
    await okno.izvedi({ namen: "katero okno" }, k);
    assert.ok(okolja.length > 0);
    assert.ok(okolja.every((e) => e.DISPLAY === ":48" && e.XAUTHORITY === auth), JSON.stringify(okolja));
  });
});

describe("ECC 16. 12.: dirke, pripravljenost, piskotek, ostanki, okolje", () => {
  it("socasen vklop zazene en sam zaslon", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    const [a, b] = await Promise.all([vklopiZaslon(root, "ozadje", l.odv), vklopiZaslon(root, "ozadje", l.odv)]);
    assert.equal(a.ok && b.ok, true);
    assert.equal(l.zagoni.length, 1);
  });

  it("ustavitev med vklopom: zaslon se ustavi, stanje ostane prazno", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    let sprosti!: (v: boolean) => void;
    l.odv.pripravljen = () => new Promise((r) => (sprosti = r));
    const p = vklopiZaslon(root, "ozadje", l.odv);
    while (!sprosti) await new Promise((r) => setTimeout(r, 1));
    assert.equal(ustaviZaslon(), true, "vklop v teku se steje kot vklopljen");
    assert.equal(l.ustavljen(), 1, "proces se ustavi takoj, ne sele po pripravljenosti (ECC 2. krog)");
    sprosti(true);
    const r = await p;
    assert.equal(r.ok, false);
    assert.equal(okoljeLininegaZaslona(), null);
    assert.equal(l.ustavljen(), 1);
  });

  it("pripravljenost se preveri za NAS proces (pid), ne za tuj vticnik z isto stevilko", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    const pidi: number[] = [];
    l.odv.pripravljen = async (_n, pid) => (pidi.push(pid), true);
    await vklopiZaslon(root, "ozadje", l.odv);
    assert.deepEqual(pidi, [4242]);
  });

  it("piskotek gre xauth prek stdin, ne v argumentih (privzetXauth)", async () => {
    const { argumentiXauth } = await import("./navidezni-zaslon.server.ts");
    const { args, vhod } = argumentiXauth("/p/a.auth", 48, "ab".repeat(16));
    assert.ok(!args.join(" ").includes("ab".repeat(16)), args.join(" "));
    assert.deepEqual(args, ["-f", "/p/a.auth", "source", "-"]);
    assert.equal(vhod, `add :48 . ${"ab".repeat(16)}\n`);
  });

  it("neuspel xauth: napaka (ne izjema), brez datotek piskotka", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    l.odv.xauth = async () => { throw new Error("x"); };
    const r = await vklopiZaslon(root, "ozadje", l.odv);
    assert.equal(r.ok, false);
    assert.equal(l.zagoni.length, 0);
    assert.equal(existsSync(path.join(root, "linin-zaslon.auth")), false);
  });

  it("obstojeca datoteka piskotka (644 ali povezava) se zamenja z novo 600", async () => {
    const { writeFile: wf, symlink } = await import("node:fs/promises");
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    await wf(path.join(root, "drugo.txt"), "ne prepisi", { mode: 0o644 });
    await symlink(path.join(root, "drugo.txt"), path.join(root, "linin-zaslon.auth"));
    const l = lazno();
    const r = await vklopiZaslon(root, "ozadje", l.odv);
    assert.equal(r.ok, true);
    const { readFile, lstat } = await import("node:fs/promises");
    assert.equal(await readFile(path.join(root, "drugo.txt"), "utf8"), "ne prepisi");
    const st = await lstat(path.join(root, "linin-zaslon.auth"));
    assert.equal(st.isSymbolicLink(), false);
    assert.equal(st.mode & 0o777, 0o600);
  });

  it("kazalec za Safeer Link: ob vklopu kaže na mapo podatkov, ob izklopu ga ni več", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const run = await mkdtemp(path.join(tmpdir(), "lina-run-"));
    const l = lazno();
    const r = await vklopiZaslon(root, "ozadje", { ...l.odv, okolje: { ...process.env, XDG_RUNTIME_DIR: run } });
    assert.equal(r.ok, true);
    assert.equal(readFileSync(path.join(run, "lina", "linin-zaslon.pot"), "utf8"), `${root}\n`);
    ustaviZaslon();
    assert.equal(existsSync(path.join(run, "lina", "linin-zaslon.pot")), false);
  });

  it("nemapa podatkov: napaka, ne izjema", async () => {
    const l = lazno();
    const r = await vklopiZaslon(path.join(tmpdir(), "lina-ne-obstaja-" + Date.now(), "x"), "ozadje", l.odv);
    assert.equal(r.ok, false);
  });

  it("uporabnik zapre okno (proces se konca): stanje se pocisti", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    let konec!: () => void;
    l.odv.zazeni = (program, args, env) => (l.zagoni.push({ program, args, env }), { pid: 4242, ustavi: () => {}, konec: new Promise<void>((r) => (konec ??= r)) }); // prvi = X streznik
    await vklopiZaslon(root, "ogled", l.odv);
    assert.ok(okoljeLininegaZaslona());
    konec();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(okoljeLininegaZaslona(), null);
  });

  it("star zaslon iz prejsnjega zagona Line (pidfile) se ustavi pred novim", async () => {
    const { writeFile: wf } = await import("node:fs/promises");
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    await wf(path.join(root, "linin-zaslon.pid"), "777 55501\n");
    const l = lazno();
    const koncani: [number, string][] = [];
    l.odv.koncajStari = (pid, zagon) => void koncani.push([pid, zagon]);
    l.odv.zagonProcesa = (pid) => (pid === 4242 ? "99901" : null);
    await vklopiZaslon(root, "ozadje", l.odv);
    assert.deepEqual(koncani, [[777, "55501"]], "stari se ustavi samo z ujemajocim casom zagona (ne ponovno dodeljen pid)");
    const { readFile } = await import("node:fs/promises");
    assert.equal((await readFile(path.join(root, "linin-zaslon.pid"), "utf8")).trim(), "4242 99901");
    ustaviZaslon();
    assert.equal(existsSync(path.join(root, "linin-zaslon.pid")), false);
  });

  it("z Lininim zaslonom otrok ne dobi vodil in Waylanda uporabnikove seje", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    await vklopiZaslon(root, "ozadje", l.odv);
    const e = zOkoljemLininegaZaslona({
      DISPLAY: ":0", WAYLAND_DISPLAY: "wayland-0", DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1/bus",
      AT_SPI_BUS_ADDRESS: "unix:path=/x", XDG_SESSION_TYPE: "wayland", HOME: "/dom",
    });
    assert.equal(e.WAYLAND_DISPLAY, undefined);
    assert.equal(e.DBUS_SESSION_BUS_ADDRESS, undefined);
    assert.equal(e.AT_SPI_BUS_ADDRESS, undefined);
    assert.equal(e.XDG_SESSION_TYPE, "x11");
    assert.equal(l.zagoni[0].env.XAUTHORITY, undefined, "Xvfb ne dobi uporabnikovega piskotka");
  });
});

describe("ECC 16. 12. (2. krog)", () => {
  it("vklop takoj po ustavitvi med vklopom uspe", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    let sprosti!: (v: boolean) => void;
    l.odv.pripravljen = () => new Promise((r) => (sprosti = r));
    const p = vklopiZaslon(root, "ozadje", l.odv);
    while (!sprosti) await new Promise((r) => setTimeout(r, 1));
    ustaviZaslon();
    l.odv.pripravljen = async () => true;
    const p2 = vklopiZaslon(root, "ozadje", l.odv);
    sprosti(true);
    assert.equal((await p).ok, false);
    assert.equal((await p2).ok, true);
    assert.ok(okoljeLininegaZaslona());
  });

  it("ustavitev Line s signalom ustavi zaslon (poslusalci samo, ko je zaslon vklopljen)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const pred = ["SIGTERM", "SIGINT", "SIGHUP"].map((s) => process.listenerCount(s));
    const l = lazno();
    await vklopiZaslon(root, "ozadje", l.odv);
    assert.deepEqual(["SIGTERM", "SIGINT", "SIGHUP"].map((s) => process.listenerCount(s)), pred.map((n) => n + 1));
    ustaviZaslon();
    assert.deepEqual(["SIGTERM", "SIGINT", "SIGHUP"].map((s) => process.listenerCount(s)), pred);
  });
});

describe("pidfile brez casa zagona", () => {
  it("star zapis samo s pid ne ustavi nicesar (pid je morda ze tuj)", async () => {
    const { writeFile: wf } = await import("node:fs/promises");
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    await wf(path.join(root, "linin-zaslon.pid"), "777\n");
    const l = lazno();
    const koncani: number[] = [];
    l.odv.koncajStari = (pid) => void koncani.push(pid);
    await vklopiZaslon(root, "ozadje", l.odv);
    assert.deepEqual(koncani, []);
  });
});

describe("vstopna tocka: orodji vklopi/ustavi_linin_zaslon", () => {
  const orodja = (root: string, l: ReturnType<typeof lazno>, okolje: NodeJS.ProcessEnv = { DISPLAY: ":0", HOME: "/dom" }) =>
    orodjaUpravljanja(root, { okolje, windows: false, najdi: (ime) => `/usr/bin/${ime}`, izvedi: async () => Promise.reject(new Error("lazno")), zaslon: l.odv });
  const k = (potrjeno: boolean) => ({ nalogaId: "n-zaslon", signal: AbortSignal.timeout(5000), potrjeno });

  it("vklop brez lastnikove potrditve ne zazene zaslona; s potrditvijo ga; ustavitev ga ustavi", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    const t = orodja(root, l);
    const vklopi = t.find((o) => o.definicija.ime === "vklopi_linin_zaslon")!;
    const ustavi = t.find((o) => o.definicija.ime === "ustavi_linin_zaslon")!;
    assert.equal(vklopi.potrditev, true);
    assert.deepEqual(await vklopi.izvedi({ namen: "preizkus" }, k(false)), { ok: false, napaka: "Dejanje potrebuje lastnikovo potrditev »Dovoli enkrat«." });
    assert.equal(l.zagoni.length, 0);
    const izid = await vklopi.izvedi({ namen: "preizkus" }, k(true));
    assert.deepEqual("ok" in izid && izid.ok, true);
    assert.equal(l.zagoni[0].program, "/usr/bin/Xvfb");
    assert.equal(okoljeLininegaZaslona()?.DISPLAY, ":48");
    assert.deepEqual(await ustavi.izvedi({ namen: "konec dela" }, k(false)), { ok: true, rezultat: "Linin zaslon je ustavljen." });
    assert.equal(l.ustavljen(), 1);
    assert.equal(okoljeLininegaZaslona(), null);
  });

  it("upravljanje na Waylandu javi napako, razen ce ima Lina svoj zaslon", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    const t = orodja(root, l, { WAYLAND_DISPLAY: "wayland-0", XDG_SESSION_TYPE: "wayland", HOME: "/dom" });
    const okno = t.find((o) => o.definicija.ime === "okno_v_ospredju_racunalnika")!;
    const prej = await okno.izvedi({ namen: "katero okno" }, k(false));
    assert.match((prej as { napaka: string }).napaka, /Wayland/);
    await vklopiZaslon(root, "ozadje", l.odv);
    const potem = await okno.izvedi({ namen: "katero okno" }, k(false));
    assert.doesNotMatch((potem as { napaka?: string }).napaka ?? "", /Wayland|Ni zaslona/);
  });
});

describe("Kernel dobi okolje Lininega zaslona prek datoteke", () => {
  it("vklop zapise linin-zaslon.okolje, ustavitev jo odstrani", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    await vklopiZaslon(root, "ozadje", l.odv);
    assert.deepEqual(JSON.parse(readFileSync(path.join(root, "linin-zaslon.okolje"), "utf8")), { DISPLAY: ":48", pid: process.pid, zagon: ZAGON_LINE });
    assert.equal((statSync(path.join(root, "linin-zaslon.okolje")).mode & 0o777), 0o600);
    ustaviZaslon();
    assert.equal(existsSync(path.join(root, "linin-zaslon.okolje")), false);
  });
});

describe("ECC pregled F1: ostanki po sesutju in napaka zapisa okolja", () => {
  it("ustavi brez vklopljenega zaslona pocisti ostanke (okolje, piskotek, pidfile) in ustavi osirotel zaslon", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    for (const d of ["linin-zaslon.okolje", "linin-zaslon.auth"]) writeFileSync(path.join(root, d), "{}");
    writeFileSync(path.join(root, "linin-zaslon.pid"), "4242 777\n");
    const koncani: [number, string][] = [];
    assert.equal(ustaviZaslon(root, { koncajStari: (pid, zagon) => void koncani.push([pid, zagon]) }), true);
    assert.deepEqual(koncani, [[4242, "777"]]);
    for (const d of ["linin-zaslon.okolje", "linin-zaslon.auth", "linin-zaslon.pid"]) assert.equal(existsSync(path.join(root, d)), false, d);
    assert.equal(ustaviZaslon(root), false, "drugic ni nicesar");
  });

  it("zapis okolja ne uspe: vklop javi napako, zaslon se ustavi", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const l = lazno();
    const izid = await vklopiZaslon(root, "ozadje", { ...l.odv, zapisiOkolje: () => { throw new Error("EACCES"); } });
    assert.equal(izid.ok, false);
    assert.equal(l.ustavljen(), 1);
    assert.equal(okoljeLininegaZaslona(), null);
  });
});

describe("vmesnik lastnika: kartica »Lina dela nalogo«", () => {
  it("samo lastnik; neveljaven ukaz zavrnjen; vklop in ustavitev prek ukaza", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { stanjeZaslonaLastnik, ukazZaslonaLastnik } = await import("./navidezni-zaslon.server.ts");
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const token = await setupOwner("geslo-test-1234", root);
    await assert.rejects(stanjeZaslonaLastnik(null, root));
    await assert.rejects(ukazZaslonaLastnik("ozadje", null, root, lazno().odv));
    await assert.rejects(ukazZaslonaLastnik("rm -rf", token, root, lazno().odv), /Neveljaven ukaz/);
    const l = lazno();
    const vklop = await ukazZaslonaLastnik("ozadje", token, root, l.odv);
    assert.deepEqual({ v: vklop.vklopljen, n: vklop.stevilka, r: vklop.vrsta }, { v: true, n: 48, r: "ozadje" });
    assert.equal((await stanjeZaslonaLastnik(token, root)).vklopljen, true);
    assert.equal((await ukazZaslonaLastnik("ustavi", token, root, l.odv)).vklopljen, false);
    assert.equal(l.ustavljen(), 1);
  });

  it("vklop, ki ne uspe, vrne napako; besedila sl in en imata enake kljuce", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { ukazZaslonaLastnik } = await import("./navidezni-zaslon.server.ts");
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const token = await setupOwner("geslo-test-1234", root);
    const izid = await ukazZaslonaLastnik("ogled", token, root, { ...lazno().odv, okolje: { HOME: "/dom" } }); // brez DISPLAY: ogled ni mogoc
    assert.equal(izid.vklopljen, false);
    assert.equal(izid.koda, "x11");
    const b = readFileSync(new URL("../../components/lina2/besedila.ts", import.meta.url), "utf8");
    for (const k of ["linZaslonNaslov", "linZaslonOpis", "linZaslonVklopljen", "linZaslonIzklopljen", "linZaslonOzadje", "linZaslonOgled", "linZaslonUstavi", "linZaslonNapaka", "linZaslonNiNaVoljo", "linZaslonVrstaOgled", "linZaslonVrstaOzadje", "linZaslonNapakaX11", "linZaslonNapakaNiXephyr", "linZaslonNapakaNiXvfb", "linZaslonNapakaDrugaVrsta"]) {
      assert.equal((b.match(new RegExp(`${k}:`, "g")) ?? []).length, 2, `${k}: sl in en`);
    }
  });
});

describe("vmesnik lastnika: platforma, druga vrsta, kode napak", () => {
  it("Windows: koda windows, zaslon se ne zazene; druga vrsta ne vrne tihega uspeha; manjkajoc program ima kodo", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { ukazZaslonaLastnik } = await import("./navidezni-zaslon.server.ts");
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const token = await setupOwner("geslo-test-1234", root);
    const l = lazno();
    const w = await ukazZaslonaLastnik("ozadje", token, root, { ...l.odv, windows: true });
    assert.deepEqual({ koda: w.koda, naVoljo: w.naVoljo, zagoni: l.zagoni.length }, { koda: "windows", naVoljo: false, zagoni: 0 });
    assert.equal((await ukazZaslonaLastnik("ozadje", token, root, { ...l.odv, windows: false })).vklopljen, true);
    const druga = await ukazZaslonaLastnik("ogled", token, root, { ...l.odv, windows: false });
    assert.equal(druga.koda, "druga-vrsta");
    assert.equal(l.zagoni.length, 1, "drugega zaslona ni zagnal");
    await ukazZaslonaLastnik("ustavi", token, root, l.odv);
    const brez = await ukazZaslonaLastnik("ozadje", token, root, { ...l.odv, najdi: () => null, windows: false });
    assert.equal(brez.koda, "ni-xvfb");
  });
});

describe("lastno vodilo seje za AT-SPI", () => {
  const fakeVodilo = (root: string, ustavljeno: string[]) => async () => {
    const run = path.join(root, "linin-zaslon-run");
    mkdirSync(run, { recursive: true });
    return { naslov: "unix:path=/tmp/x/linin-zaslon-run/bus", run, pid: 5151, ustavi: () => void ustavljeno.push("vodilo") };
  };
  const UPORABNIKOVO = { DISPLAY: ":0", WAYLAND_DISPLAY: "w0", DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus", XDG_RUNTIME_DIR: "/run/user/1000", AT_SPI_BUS_ADDRESS: "x", HOME: "/dom" };

  it("okolje otrok: Linino vodilo in lasten XDG_RUNTIME_DIR, nikoli uporabnikov /run/user", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const ust: string[] = [];
    const l = lazno();
    await vklopiZaslon(root, "ozadje", { ...l.odv, vodilo: fakeVodilo(root, ust) });
    const e = zOkoljemLininegaZaslona(UPORABNIKOVO);
    assert.equal(e.DBUS_SESSION_BUS_ADDRESS, "unix:path=/tmp/x/linin-zaslon-run/bus");
    assert.equal(e.XDG_RUNTIME_DIR, path.join(root, "linin-zaslon-run"));
    assert.equal(e.GTK_A11Y, "atspi");
    assert.equal(e.WAYLAND_DISPLAY, undefined);
    assert.equal(e.AT_SPI_BUS_ADDRESS, undefined);
    assert.ok(!String(e.XDG_RUNTIME_DIR).startsWith("/run/user"));
    assert.deepEqual(readFileSync(path.join(root, "linin-zaslon.dbus"), "utf8").trim().split(" ")[0], "5151");
    assert.deepEqual(JSON.parse(readFileSync(path.join(root, "linin-zaslon.okolje"), "utf8")), { DISPLAY: ":48", pid: process.pid, zagon: ZAGON_LINE, dbus: "unix:path=/tmp/x/linin-zaslon-run/bus" }, "Kernel dobi naslov vodila");
    ustaviZaslon();
    assert.deepEqual(ust, ["vodilo"]);
    assert.equal(existsSync(path.join(root, "linin-zaslon.dbus")), false);
    assert.equal(existsSync(path.join(root, "linin-zaslon-run")), false);
  });

  it("brez vodila (ni dbus-daemon ali napaka): zaslon deluje, uporabnikovega XDG_RUNTIME_DIR in vodila ni", async () => {
    for (const vodilo of [async () => null, async () => { throw new Error("dbus"); }]) {
      const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
      const izid = await vklopiZaslon(root, "ozadje", { ...lazno().odv, vodilo });
      assert.equal(izid.ok, true);
      const e = zOkoljemLininegaZaslona(UPORABNIKOVO);
      assert.equal(e.XDG_RUNTIME_DIR, undefined, "Gio bi sicer nasel uporabnikovo vodilo seje");
      assert.equal(e.DBUS_SESSION_BUS_ADDRESS, undefined);
      assert.equal(e.DISPLAY, ":48");
      ustaviZaslon();
    }
  });

  it("ustavitev med zagonom vodila ustavi tudi vodilo", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const ust: string[] = [];
    let sprosti!: () => void;
    const p = vklopiZaslon(root, "ozadje", { ...lazno().odv, vodilo: () => new Promise((ok) => (sprosti = () => ok(fakeVodilo(root, ust)().then((v) => v)) as unknown as void)) });
    while (!sprosti) await new Promise((r) => setTimeout(r, 1));
    ustaviZaslon();
    sprosti();
    const izid = await p;
    assert.equal(izid.ok, false);
    assert.deepEqual(ust, ["vodilo"]);
    assert.equal(okoljeLininegaZaslona(), null);
    assert.equal(existsSync(path.join(root, "linin-zaslon-run")), false);
  });

  it("osirotelo vodilo po sesutju: ustavi in nov vklop ga ustavita (samo dbus-daemon z istim casom zagona)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    writeFileSync(path.join(root, "linin-zaslon.dbus"), "6161 999\n");
    mkdirSync(path.join(root, "linin-zaslon-run"));
    const koncani: [number, string, string[] | undefined][] = [];
    assert.equal(ustaviZaslon(root, { koncajStari: (pid, zagon, imena) => void koncani.push([pid, zagon, imena]) }), true);
    assert.deepEqual(koncani, [[6161, "999", ["dbus-daemon"]]]);
    assert.equal(existsSync(path.join(root, "linin-zaslon.dbus")), false);
    assert.equal(existsSync(path.join(root, "linin-zaslon-run")), false);
  });

  it("pocistiMapoBrezPriklopov: odstrani vsebino, povezave samo odstrani (ne sledi jim)", async () => {
    const { pocistiMapoBrezPriklopov } = await import("./navidezni-zaslon.server.ts");
    const { symlinkSync } = await import("node:fs");
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const zunaj = await mkdtemp(path.join(tmpdir(), "lina-zunaj-"));
    writeFileSync(path.join(zunaj, "pomembno.txt"), "x");
    const run = path.join(root, "run");
    mkdirSync(path.join(run, "at-spi", "globoko"), { recursive: true });
    writeFileSync(path.join(run, "at-spi", "globoko", "vticnica"), "");
    symlinkSync(zunaj, path.join(run, "povezava"));
    pocistiMapoBrezPriklopov(run);
    assert.equal(existsSync(run), false);
    assert.equal(existsSync(path.join(zunaj, "pomembno.txt")), true, "povezavi se ne sledi");
  });

  it("vodilo umre samo (sesutje): Kernel ga ne dobi vec (okolje brez dbus, vticnica in zapis pid odstranjena), zaslon ostane", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const ust: string[] = [];
    let umri!: () => void;
    const konec = new Promise<void>((ok) => (umri = ok));
    const vodilo = async () => {
      const v = await fakeVodilo(root, ust)();
      writeFileSync(path.join(v.run, "bus"), "");
      return { ...v, konec };
    };
    await vklopiZaslon(root, "ozadje", { ...lazno().odv, vodilo });
    const inode = statSync(path.join(root, "linin-zaslon.okolje")).ino;
    umri();
    for (let i = 0; i < 200 && statSync(path.join(root, "linin-zaslon.okolje")).ino === inode; i++) await new Promise((r) => setTimeout(r, 10));
    // atomsko (nova datoteka + zamenjava): Kernel med prepisom nikoli ne prebere prazne ali polovicne datoteke
    assert.notEqual(statSync(path.join(root, "linin-zaslon.okolje")).ino, inode, "prepis na mestu (skrajsaj + pisi) ni atomski");
    assert.deepEqual(readdirSync(root).filter((f) => f.endsWith(".tmp")), [], "brez ostanka zacasne datoteke");
    assert.deepEqual(JSON.parse(readFileSync(path.join(root, "linin-zaslon.okolje"), "utf8")), { DISPLAY: ":48", pid: process.pid, zagon: ZAGON_LINE }, "brez dbus");
    assert.equal(existsSync(path.join(root, "linin-zaslon.dbus")), false);
    assert.equal(existsSync(path.join(root, "linin-zaslon-run", "bus")), false, "stara vticnica bi sicer prestala preverbo Kernela");
    assert.equal(zOkoljemLininegaZaslona(UPORABNIKOVO).DBUS_SESSION_BUS_ADDRESS, undefined);
    assert.equal(okoljeLininegaZaslona()?.DISPLAY, ":48", "zaslon dela naprej brez dostopnosti");
    ustaviZaslon();
  });

  it("nasa ustavitev vodila ne sprozi nadzora (okolje se po ustavitvi ne zapise znova)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    let umri!: () => void;
    const konec = new Promise<void>((ok) => (umri = ok));
    await vklopiZaslon(root, "ozadje", { ...lazno().odv, vodilo: async () => ({ ...(await fakeVodilo(root, [])()), ustavi: () => umri(), konec }) });
    ustaviZaslon();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(existsSync(path.join(root, "linin-zaslon.okolje")), false);
  });

  it("demon vodila dobi samo PATH, jezik in zaslon (brez HOME: ~/.local/share/dbus-1 bi dodal storitve)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    let env: NodeJS.ProcessEnv = {};
    await vklopiZaslon(root, "ozadje", { ...lazno().odv, okolje: { HOME: "/dom", DISPLAY: ":0" }, vodilo: async (_r, e) => { env = e; return null; } });
    ustaviZaslon();
    assert.equal(env.HOME, undefined);
    assert.equal(env.DISPLAY, ":48");
  });

  it("nastavitev vodila: aktivira samo storitve iz nase mape (ne sistemskih ne uporabnikovih), poti XML-ubezne", async () => {
    const { nastavitevVodila } = await import("./navidezni-zaslon.server.ts");
    const c = nastavitevVodila("/p/a&b<c/run", "/p/a&b<c/run/storitve");
    assert.ok(!c.includes("standard_session_servicedirs"));
    assert.ok(!c.includes("<servicedir>/usr"));
    assert.equal((c.match(/<servicedir>/g) ?? []).length, 1);
    assert.ok(c.includes("<servicedir>/p/a&amp;b&lt;c/run/storitve</servicedir>"));
    assert.ok(c.includes("<listen>unix:path=/p/a&amp;b&lt;c/run/bus</listen>"));
    // brez zivega dbus (CI brez at-spi) mora izpad zavrnitve vseeno pasti: deny obstaja in je za allow (zadnje pravilo prevlada)
    const deny = c.indexOf('<deny send_destination="org.freedesktop.DBus" send_interface="org.freedesktop.DBus" send_member="UpdateActivationEnvironment"/>');
    assert.ok(deny > c.lastIndexOf("<allow "), "UpdateActivationEnvironment mora biti zavrnjen za vsemi allow");
  });

  it("zivo (ce je dbus-daemon in at-spi-bus-launcher): aktivirati je mogoce samo org.a11y.Bus; konec se sprozi ob ustavitvi", { skip: !existsSync("/usr/bin/dbus-daemon") || !existsSync("/usr/libexec/at-spi-bus-launcher") }, async () => {
    const { privzetoVodilo } = await import("./navidezni-zaslon.server.ts");
    const { execFile } = await import("node:child_process");
    const root = await mkdtemp(path.join(tmpdir(), "lina-vodilo-"));
    const v = await privzetoVodilo(root, { PATH: "/usr/bin:/bin", LANG: "C.UTF-8" });
    assert.ok(v, "vodilo se ni zagnalo");
    try {
      const izpis = await new Promise<string>((ok, ne) => execFile("/usr/bin/dbus-send", ["--bus=" + v.naslov, "--print-reply", "--dest=org.freedesktop.DBus", "/", "org.freedesktop.DBus.ListActivatableNames"], (e, so) => (e ? ne(e) : ok(so))));
      assert.deepEqual([...izpis.matchAll(/string "([^"]+)"/g)].map((m) => m[1]).sort(), ["org.a11y.Bus", "org.freedesktop.DBus"]);
      // okolje aktivacije (LD_PRELOAD, PATH) bi ukaz sicer podtaknil v at-spi-bus-launcher, ki tece mimo Kernela
      const napaka = await new Promise<string>((ok) => execFile("/usr/bin/dbus-send", ["--bus=" + v.naslov, "--print-reply", "--dest=org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus.UpdateActivationEnvironment", "dict:string:string:LD_PRELOAD,/tmp/x.so"], (e, so, se) => ok(e ? String(se) : `USPELO: ${so}`)));
      assert.match(napaka, /AccessDenied/);
    } finally {
      v.ustavi();
    }
    await Promise.race([v.konec, new Promise((_, ne) => setTimeout(() => ne(new Error("konec se ni sprozil")), 5000))]);
    rmSync(root, { recursive: true, force: true });
  });

  it("zapis okolja ne uspe: ustavi se tudi vodilo (ne uhaja)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const ust: string[] = [];
    const izid = await vklopiZaslon(root, "ozadje", { ...lazno().odv, vodilo: fakeVodilo(root, ust), zapisiOkolje: () => { throw new Error("EACCES"); } });
    assert.equal(izid.ok, false);
    assert.deepEqual(ust, ["vodilo"]);
    assert.equal(existsSync(path.join(root, "linin-zaslon.dbus")), false);
  });

  it("pocistiMapoBrezPriklopov: povezava kot zacetna mapa se odstrani, cilj ostane poln", async () => {
    const { pocistiMapoBrezPriklopov } = await import("./navidezni-zaslon.server.ts");
    const { symlinkSync } = await import("node:fs");
    const root = await mkdtemp(path.join(tmpdir(), "lina-zaslon-"));
    const zunaj = await mkdtemp(path.join(tmpdir(), "lina-zunaj-"));
    writeFileSync(path.join(zunaj, "pomembno.txt"), "x");
    const run = path.join(root, "run");
    symlinkSync(zunaj, run);
    pocistiMapoBrezPriklopov(run);
    assert.equal(existsSync(run), false);
    assert.equal(existsSync(path.join(zunaj, "pomembno.txt")), true);
  });
});

describe("F2: nacini upravljanja (vodenje, dry-run, ozadje)", () => {
  const orodja = (root: string, l: ReturnType<typeof lazno>) =>
    orodjaUpravljanja(root, { okolje: { DISPLAY: ":0", HOME: "/dom" }, windows: false, najdi: (ime) => `/usr/bin/${ime}`, izvedi: async () => Promise.reject(new Error("izvedi: dry-run in ozadje ne smeta do tod")), zaslon: l.odv });
  const k = (potrjeno: boolean) => ({ nalogaId: "n-nacin", signal: AbortSignal.timeout(5000), potrjeno });
  const ime = (t: ReturnType<typeof orodja>, i: string) => t.find((o) => o.definicija.ime === i)!;
  const DEJANJA: Record<string, Record<string, unknown>> = {
    dovoli_okno_racunalnika: { okno: "4194311", aplikacija: "Gedit", naslov: "zapiski", namen: "shrani zapiske" },
    dejanje_v_oknu_racunalnika: { id: "7", vloga: "push button", ime: "Shrani", dejanje: "klik", namen: "shrani zapiske" },
    klik_v_oknu_racunalnika: { x: 10, y: 10, namen: "klik v okno" },
    vklopi_linin_zaslon: { namen: "delo v ozadju" },
  };
  const nastavi = async (root: string, nacin: unknown) => {
    const { writeJson } = await import("./store.server.ts");
    await writeJson(root, "upravljanje-zaslona.json", { vklopljen: true, nacin });
  };

  it("nacin: privzeto vodenje, neznan ali pokvarjen nacin = vodenje, izklopljeno ostane izklopljeno", async () => {
    const { nacinUpravljanja, jeUpravljanjeVklopljeno } = await import("./upravljanje-zaslona.server.ts");
    const root = await mkdtemp(path.join(tmpdir(), "lina-nacin-"));
    assert.equal(await nacinUpravljanja(root), "vodenje");
    for (const n of ["dry-run", "ozadje", "vodenje"]) {
      await nastavi(root, n);
      assert.equal(await nacinUpravljanja(root), n);
    }
    for (const n of ["DRY-RUN", "", 5, null, ["dry-run"], "__proto__"]) {
      await nastavi(root, n);
      assert.equal(await nacinUpravljanja(root), "vodenje", String(n));
    }
    const { writeJson } = await import("./store.server.ts");
    await writeJson(root, "upravljanje-zaslona.json", { vklopljen: false, nacin: "dry-run" });
    assert.equal(await jeUpravljanjeVklopljeno(root), false, "nacin ne vklopi izklopljenega upravljanja");
  });

  it("lastnik: nacin in vklop se spreminjata vsak zase; neveljavno zavrnjeno; brez zetona zavrnjeno", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { nastaviUpravljanjeLastnik, stanjeUpravljanjaLastnik } = await import("./upravljanje-zaslona.server.ts");
    const root = await mkdtemp(path.join(tmpdir(), "lina-nacin-"));
    const token = await setupOwner("geslo-test-1234", root);
    await assert.rejects(nastaviUpravljanjeLastnik(undefined, null, root, "dry-run"));
    assert.deepEqual(await nastaviUpravljanjeLastnik(undefined, token, root, "dry-run"), { vklopljen: true, nacin: "dry-run", takojsnjiUkazi: true });
    assert.deepEqual(await nastaviUpravljanjeLastnik(false, token, root), { vklopljen: false, nacin: "dry-run", takojsnjiUkazi: true }, "vklop ne izbrise nacina");
    assert.deepEqual(await nastaviUpravljanjeLastnik(true, token, root, "ozadje"), { vklopljen: true, nacin: "ozadje", takojsnjiUkazi: true });
    for (const [v, n] of [[undefined, undefined], [undefined, "hitro"], ["da", undefined], [undefined, 3], [true, null]] as const) {
      await assert.rejects(nastaviUpravljanjeLastnik(v, token, root, n), /Neveljavna nastavitev/, JSON.stringify([v, n]));
    }
    const s = await stanjeUpravljanjaLastnik(token, root, "linux");
    assert.equal(s.nacin, "ozadje");
    assert.equal(s.vklopljen, true);
  });

  it("hkratni spremembi vklopa in nacina ne izgubita nobene (zapis po vrsti)", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { nastaviUpravljanjeLastnik, stanjeUpravljanjaLastnik } = await import("./upravljanje-zaslona.server.ts");
    const root = await mkdtemp(path.join(tmpdir(), "lina-nacin-"));
    const token = await setupOwner("geslo-test-1234", root);
    await Promise.all([nastaviUpravljanjeLastnik(false, token, root), nastaviUpravljanjeLastnik(undefined, token, root, "dry-run")]);
    const s = await stanjeUpravljanjaLastnik(token, root, "linux");
    assert.deepEqual({ v: s.vklopljen, n: s.nacin }, { v: false, n: "dry-run" });
  });

  it("dry-run: nobeno dejanje se ne izvede in ne vprasa; Lina dobi opis; zaslon se ne zazene", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-nacin-"));
    await nastavi(root, "dry-run");
    const l = lazno();
    const t = orodja(root, l);
    for (const [i, arg] of Object.entries(DEJANJA)) {
      const o = ime(t, i);
      assert.equal(await o.potrditevZa!(arg, { nalogaId: "n-nacin", imaPodatke: false }), false, `${i}: v dry-runu brez vprasanja`);
      for (const potrjeno of [false, true]) {
        const r = await o.izvedi(arg, k(potrjeno));
        assert.equal("ok" in r && r.ok, true, i);
        assert.match("ok" in r && r.ok ? r.rezultat : "", /Dry-run.*NI izvedeno/s, i);
        assert.match("ok" in r && r.ok ? r.rezultat : "", new RegExp(String(arg.namen)), `${i}: namen v opisu`);
      }
    }
    assert.equal(l.zagoni.length, 0, "dry-run ne zazene zaslona");
    assert.equal(okoljeLininegaZaslona(), null);
  });

  it("dry-run ne trdi »bi uspelo«, kjer bi pravo dejanje zavrnilo okolje (brez zaslona, Wayland) ali zaklenjen zaslon", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-nacin-"));
    await nastavi(root, "dry-run");
    const l = lazno();
    const brez = (okolje: Record<string, string>, stdout = "") =>
      orodjaUpravljanja(root, { okolje, windows: false, najdi: (i) => `/usr/bin/${i}`, izvedi: async () => ({ stdout: Buffer.from(stdout), stderr: Buffer.alloc(0) }) as never, zaslon: l.odv });
    for (const okolje of [{ HOME: "/dom" }, { DISPLAY: ":0", WAYLAND_DISPLAY: "wayland-0" }, { DISPLAY: ":0", XDG_SESSION_TYPE: "wayland" }] as Record<string, string>[]) {
      for (const i of ["dovoli_okno_racunalnika", "dejanje_v_oknu_racunalnika", "klik_v_oknu_racunalnika"]) {
        const r = await ime(brez(okolje), i).izvedi(DEJANJA[i]!, k(true));
        assert.equal("ok" in r && r.ok, false, `${i} ${JSON.stringify(okolje)}`);
      }
    }
    for (const i of ["dejanje_v_oknu_racunalnika", "klik_v_oknu_racunalnika"]) {
      const r = await ime(brez({ DISPLAY: ":0" }, "yes\n"), i).izvedi(DEJANJA[i]!, k(true));
      assert.equal("ok" in r && r.ok, false, `${i}: zaklenjen zaslon`);
    }
    const r = await ime(brez({ DISPLAY: ":0" }, "no\n"), "dejanje_v_oknu_racunalnika").izvedi(DEJANJA.dejanje_v_oknu_racunalnika!, k(true));
    assert.equal("ok" in r && r.ok, true, "odklenjen zaslon z DISPLAY: dry-run opis");
    const win = orodjaUpravljanja(root, { okolje: { DISPLAY: ":0" }, windows: true, najdi: (i) => `/usr/bin/${i}`, izvedi: async () => Promise.reject(new Error("izvedi")), zaslon: l.odv });
    for (const i of Object.keys(DEJANJA)) {
      const w = await ime(win, i).izvedi(DEJANJA[i]!, k(true));
      assert.equal("ok" in w && w.ok, false, `${i}: Windows ni podprt, dry-run ne sme reci »bi uspelo«`);
    }
    const v = await ime(brez({ HOME: "/dom" }), "vklopi_linin_zaslon").izvedi(DEJANJA.vklopi_linin_zaslon!, k(true));
    assert.equal("ok" in v && v.ok, true, "vklop zaslona ne potrebuje uporabnikovega DISPLAY");
  });

  it("dry-run ne zavaruje ustavitve in izklopa: ustavi_linin_zaslon dela, izklopljeno upravljanje vseeno zavrne", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-nacin-"));
    const { writeJson } = await import("./store.server.ts");
    await writeJson(root, "upravljanje-zaslona.json", { vklopljen: false, nacin: "dry-run" });
    const t = orodja(root, lazno());
    const r = await ime(t, "dejanje_v_oknu_racunalnika").izvedi(DEJANJA.dejanje_v_oknu_racunalnika!, k(true));
    assert.equal("ok" in r && r.ok, false, "dry-run ne sme prikriti izklopa; Lina ne sme trditi, da bi dejanje uspelo");
  });

  it("vodenje: vsako dejanje se se vedno vprasa (potrditevZa true)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-nacin-"));
    await nastavi(root, "vodenje");
    const t = orodja(root, lazno());
    for (const [i, arg] of Object.entries(DEJANJA)) assert.equal(await ime(t, i).potrditevZa!(arg, { nalogaId: "n-nacin", imaPodatke: false }), true, i);
  });

  it("ozadje: orodja za okna brez Lininega zaslona zavrnjena (uporabnikov zaslon se ne dotakne); vklop zaslona dela", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-nacin-"));
    await nastavi(root, "ozadje");
    const l = lazno();
    const t = orodja(root, l);
    for (const i of ["dovoli_okno_racunalnika", "dejanje_v_oknu_racunalnika", "klik_v_oknu_racunalnika", "okno_v_ospredju_racunalnika", "drevo_okna_racunalnika", "najdi_v_oknu_racunalnika", "element_na_tocki_okna"]) {
      const o = ime(t, i);
      const arg = DEJANJA[i] ?? { okno: "4194311", id: "7", ime: "x", vloga: "frame", x: 1, y: 1, namen: "preizkus ozadja" };
      const r = await o.izvedi(arg, k(true));
      assert.equal("ok" in r && r.ok, false, i);
      assert.match("napaka" in r ? r.napaka : "", /Ozadje/, i);
    }
    const v = await ime(t, "vklopi_linin_zaslon").izvedi(DEJANJA.vklopi_linin_zaslon!, k(true));
    assert.equal("ok" in v && v.ok, true, "vklop zaslona ni blokiran z nacinom ozadje");
    assert.equal(l.zagoni.length, 1);
  });
});

describe("upravljalnik oken na Lininem zaslonu", () => {
  it("po vklopu tece na zaslonu Line, z njenim piskotkom in brez uporabnikovega okolja", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-wm-"));
    const l = lazno();
    assert.equal((await vklopiZaslon(root, "ozadje", l.odv)).ok, true);
    const wm = l.upravljalniki;
    assert.deepEqual(wm.map((z) => z.program), ["/usr/bin/metacity"]);
    assert.deepEqual(wm[0]!.env, {
      HOME: path.join(root, "linin-zaslon-run"), PATH: "/usr/bin:/bin", LANG: "C.UTF-8", DISPLAY: ":48", XAUTHORITY: path.join(root, "linin-zaslon.auth"),
      GSETTINGS_BACKEND: "memory", DBUS_SESSION_BUS_ADDRESS: "disabled:",
    });
    assert.equal(wm[0]!.poStrezniku, true, "sele po X strezniku");
    ustaviZaslon();
    assert.equal(l.upravljalnikUstavljen(), 1, "ustavitev zaslona ustavi tudi upravljalnik");
  });
  it("z Lininim vodilom dobi njegov naslov in mapo, tudi pri ogledu nikoli uporabnikovega zaslona", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-wm-"));
    const l = lazno();
    const vodilo = async () => ({ naslov: "unix:path=/p/run/bus", run: "/p/run", pid: 4444, ustavi: () => {} });
    assert.equal((await vklopiZaslon(root, "ogled", { ...l.odv, vodilo })).ok, true);
    const e = l.upravljalniki[0]!.env;
    assert.deepEqual([e.DISPLAY, e.DBUS_SESSION_BUS_ADDRESS, e.XDG_RUNTIME_DIR], [":48", "unix:path=/p/run/bus", "/p/run"]);
  });
  it("metacity manjka: marco; ni nobenega ali zagon pade: zaslon se vseeno vklopi", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-wm-"));
    const a = lazno();
    assert.equal((await vklopiZaslon(root, "ozadje", { ...a.odv, najdi: (i) => (i === "metacity" ? null : `/usr/bin/${i}`) })).ok, true);
    assert.equal(a.upravljalniki.at(-1)!.program, "/usr/bin/marco");
    ustaviZaslon();
    const b = lazno();
    assert.equal((await vklopiZaslon(root, "ozadje", { ...b.odv, najdi: (i) => (i === "Xvfb" ? "/usr/bin/Xvfb" : null) })).ok, true);
    assert.equal(b.upravljalniki.length, 0);
    ustaviZaslon();
    const c = lazno();
    const zazeni = c.odv.zazeni!;
    assert.equal((await vklopiZaslon(root, "ozadje", { ...c.odv, zazeni: (p, args, e) => { if (p.endsWith("metacity")) throw new Error("EAGAIN"); return zazeni(p, args, e); } })).ok, true);
  });
});
