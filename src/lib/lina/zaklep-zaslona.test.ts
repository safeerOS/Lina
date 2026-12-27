/**
 * Varovalo zaklepa: logind LockedHint in ohranjevalniki na vodilu seje (cinnamon-screensaver LockedHint nikoli ne nastavi).
 * Izvajalci so lazni: preizkus ne zaklene racunalnika, ne klikne in ne bere pravega vodila.
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DATOTEKA_JEZIKA } from "./jezik.server.ts";
import { izvediLokalniUkaz } from "./lokalni-ukazi.server.ts";
import { ustaviZaslon, vklopiZaslon } from "./navidezni-zaslon.server.ts";
import { writeJson } from "./store.server.ts";
import { kontekstUpravljanja, orodjaUpravljanja, zaporednoMiska } from "./upravljanje-zaslona.server.ts";
import type { IzvajalecZaslona } from "./zaslon-naprave.server.ts";

const mape: string[] = [];
after(async () => { for (const m of mape) await rm(m, { recursive: true, force: true }); });
async function koren(): Promise<string> {
  const dom = await mkdtemp(path.join(tmpdir(), "lina-zak-"));
  mape.push(dom);
  await mkdir(path.join(dom, "lina"));
  return path.join(dom, "lina");
}

const CIN = "org.cinnamon.ScreenSaver";
type Odgovor = boolean | "napaka";
type Vodilo = Record<string, Odgovor> | "napaka";
const SEJA = { DISPLAY: ":168", HOME: "/home/x", PATH: "/usr/bin", XDG_RUNTIME_DIR: "/run/user/lastnik", LINA_SKRIVNI_KLJUC: "skrivno" };

/** Okno 200 pod kazalcem; vodilo: lastniki imen in njihov GetActive. */
function lazno(o: { hint?: string; vodilo?: Vodilo; okolje?: NodeJS.ProcessEnv; zakasnitev?: number; brezBusctl?: boolean; drevo?: boolean; xss?: string } = {}) {
  const st = { hint: o.hint ?? "no", vodilo: o.vodilo ?? ({} as Vodilo) };
  const klici: string[][] = [];
  const okoljaVodila: NodeJS.ProcessEnv[] = [];
  let kazalec = ["5", "5"];
  const izvedi: IzvajalecZaslona = async (program, args, opc) => {
    const ime = path.basename(program);
    klici.push([ime, ...args]);
    if (o.zakasnitev) await new Promise((r) => setTimeout(r, o.zakasnitev));
    const ok = (s: string) => ({ stdout: Buffer.from(s), stderr: Buffer.alloc(0) });
    if (ime === "loginctl") return ok(`${st.hint}\n`);
    if (ime === "xscreensaver-command") {
      assert.deepEqual(args, ["-time"]);
      if (o.xss === undefined) throw new Error("no screensaver is running on display :0");
      return ok(`XScreenSaver 6.08: ${o.xss}\n`);
    }
    if (ime === "busctl") {
      okoljaVodila.push(opc?.env ?? {});
      assert.ok(args.includes("--auto-start=no"), "poizvedba nikoli ne zazene ohranjevalnika");
      if (st.vodilo === "napaka") throw new Error("Failed to connect to bus");
      if (args.at(-1) === "ListNames") return ok(`as 2 ${['"org.freedesktop.DBus"', ...Object.keys(st.vodilo).map((n) => `"${n}"`)].join(" ")}\n`);
      const n = args.at(-4)!;
      assert.deepEqual(args.slice(-4), [n, `/${n.replaceAll(".", "/")}`, n, "GetActive"]);
      const v = st.vodilo[n];
      if (typeof v !== "boolean") throw new Error("Connection timed out");
      return ok(`b ${v}\n`);
    }
    if (ime === "xprop") return ok(args[0] === "-root" ? "_NET_CLIENT_LIST_STACKING(WINDOW): window id # 0xc8\n" : 'WM_CLASS(STRING) = "xed", "Xed"\n');
    if (ime === "xwininfo") return ok("  Absolute upper-left X:  0\n  Absolute upper-left Y:  0\n  Width: 600\n  Height: 400\n");
    if (ime === "xdotool") {
      if (args[0] === "getactivewindow") return ok("200");
      if (args[0] === "getwindowname") return ok("zapiski.txt");
      if (args[0] === "getwindowpid") return ok("20");
      if (args[0] === "getmouselocation") return ok(`X=${kazalec[0]}\nY=${kazalec[1]}\nSCREEN=0\nWINDOW=200\n`);
      if (args[0] === "mousemove") { kazalec = args.slice(-2); return ok(""); }
      return ok("");
    }
    if (ime === "python3") {
      const ukaz = args[2]!;
      klici.push(["pomocnik", ukaz]);
      return ok(JSON.stringify(ukaz === "okno" && !o.drevo ? { ok: false, koda: "brez_drevesa" } : { ok: true, bus: ":1.5", okno: "0", vozlisca: [], pid: 20, enako: true }));
    }
    throw new Error(`nepricakovan ${ime}`);
  };
  const odv = { izvedi, najdi: (i: string) => (i === "busctl" && o.brezBusctl ? null : `/usr/bin/${i}`), okolje: o.okolje ?? SEJA, windows: false, zagonProcesa: async () => "1", skripta: "/lazno.py", pocakaj: async () => undefined };
  return { odv, klici, okoljaVodila, st, ima: (...z: string[]) => klici.some((k) => z.every((x, i) => k[i] === x)) };
}
const tekst = (i: unknown) => { const x = i as { ok?: boolean; rezultat?: string; napaka?: string }; return x.ok ? x.rezultat! : x.napaka!; };
async function zLininimZaslonom(r: string, delo: () => Promise<void>) {
  const izid = await vklopiZaslon(r, "ozadje", {
    zaseden: () => false, najdi: (i) => `/usr/bin/${i}`, xauth: async () => undefined, pripravljen: async () => true, vodilo: async () => ({ pid: 4243, naslov: "unix:path=/linino/bus", run: "/linino/run", ustavi: () => undefined }),
    zazeni: () => ({ pid: 4242, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), okolje: { HOME: "/dom", PATH: "/usr/bin" },
  });
  assert.equal(izid.ok, true);
  try { await delo(); } finally { ustaviZaslon(); }
}

describe("vir zaklepa", () => {
  it("drsenje v lastnikovi seji: katerikoli zanesljiv vir zaklene; storitev, ki tece in ne odgovori, zavrne z razlogom", async () => {
    const r = await koren();
    const primeri: Array<[string, Parameters<typeof lazno>[0], RegExp | null]> = [
      ["nihce", {}, null],
      ["LockedHint", { hint: "yes" }, /zaklenjen/],
      ["Cinnamon aktiven", { vodilo: { [CIN]: true } }, /zaklenjen/],
      ["Cinnamon miruje", { vodilo: { [CIN]: false } }, null],
      ["MATE", { vodilo: { "org.mate.ScreenSaver": true } }, /zaklenjen/],
      ["GNOME", { vodilo: { "org.gnome.ScreenSaver": true } }, /zaklenjen/],
      ["KDE", { vodilo: { "org.freedesktop.ScreenSaver": true } }, /zaklenjen/],
      ["en miruje, drug aktiven", { vodilo: { [CIN]: false, "org.freedesktop.ScreenSaver": true } }, /zaklenjen/],
      ["Cinnamon ne odgovori", { vodilo: { [CIN]: "napaka" } }, /ne odgovori/],
      ["ne odgovori, a LockedHint pove", { hint: "yes", vodilo: { [CIN]: "napaka" } }, /zaklenjen/],
      ["posrednik brez GetActive ni ohranjevalnik", { vodilo: { "org.freedesktop.ScreenSaver": "napaka" } }, null],
      ["MATE in GNOME brez pricakovane metode ne zapreta upravljanja", { vodilo: { "org.mate.ScreenSaver": "napaka", "org.gnome.ScreenSaver": "napaka" } }, null],
      ["Xfce", { vodilo: { "org.xfce.ScreenSaver": true } }, /zaklenjen/],
      ["Xfce brez metode", { vodilo: { "org.xfce.ScreenSaver": "napaka" } }, null],
      ["xscreensaver zaklenjen", { xss: "screen locked since Mon Dec 21 20:00:00 2026" }, /zaklenjen/],
      ["xscreensaver zatemnjen", { xss: "screen blanked since Mon Dec 21 20:00:00 2026" }, /zaklenjen/],
      ["xscreensaver miruje", { xss: "screen non-blanked since Mon Dec 21 20:00:00 2026" }, null],
      ["vodilo ne odgovori", { vodilo: "napaka" }, /ne odgovori/],
      ["seja brez vodila", { vodilo: "napaka", okolje: { DISPLAY: ":168" } }, null],
      ["brez busctl", { vodilo: { [CIN]: true }, brezBusctl: true }, null],
    ];
    for (const [ime, o, re] of primeri) {
      const l = lazno(o);
      const i = await izvediLokalniUkaz(r, { vrsta: "drsi", dy: 300 }, l.odv);
      assert.equal(i.ok, !re, `${ime}: ${tekst(i)}`);
      if (re) assert.match(tekst(i), re, ime);
      assert.equal(l.ima("xdotool", "click"), !re, ime);
    }
  });
  it("poizvedba dobi vodilo lastnikove seje in nobenega kljuca", async () => {
    const l = lazno({ vodilo: { [CIN]: false } });
    await izvediLokalniUkaz(await koren(), { vrsta: "drsi", dy: 300 }, l.odv);
    assert.ok(l.okoljaVodila.length > 1);
    for (const e of l.okoljaVodila) assert.deepEqual(e, { PATH: "/usr/bin:/bin", LC_ALL: "C", XDG_RUNTIME_DIR: "/run/user/lastnik" });
  });
  it("anglesko", async () => {
    const r = await koren();
    await writeJson(r, DATOTEKA_JEZIKA, { izbira: "en" });
    assert.match(tekst(await izvediLokalniUkaz(r, { vrsta: "drsi", dy: 300 }, lazno({ vodilo: { [CIN]: true } }).odv)), /screen is locked/);
    assert.match(tekst(await izvediLokalniUkaz(r, { vrsta: "drsi", dy: 300 }, lazno({ vodilo: { [CIN]: "napaka" } }).odv)), /does not answer/);
  });
  it("Linin zaslon: zakrit lastnikov zaslon ga ne ustavi (vodila ne sprasuje), LockedHint kot doslej; glasnost pa je v lastnikovi seji", async () => {
    const r = await koren();
    await zLininimZaslonom(r, async () => {
      const l = lazno({ vodilo: { [CIN]: true } });
      assert.equal((await izvediLokalniUkaz(r, { vrsta: "drsi", dy: 300 }, l.odv)).ok, true);
      assert.equal(l.okoljaVodila.length, 0);
      assert.equal((await izvediLokalniUkaz(r, { vrsta: "drsi", dy: 300 }, lazno({ hint: "yes" }).odv)).ok, false);
      const g = await izvediLokalniUkaz(r, { vrsta: "glasnost", dejanje: "utisaj" }, l.odv);
      assert.match(tekst(g), /Glasnosti nisem spremenila.*zaklenjen/);
      assert.equal(l.ima("pactl"), false);
      // predvajanje je prav tako v lastnikovi seji: zakrit lastnikov zaslon ga ustavi tudi ob Lininem zaslonu
      // (premor je izjema: lastnik 27. 12. 2026, spodaj)
      for (const dejanje of ["nadaljuj", "naslednja", "prejsnja"] as const) {
        const p = await izvediLokalniUkaz(r, { vrsta: "predvajanje", dejanje }, l.odv);
        assert.match(tekst(p), /Predvajanja nisem spremenila.*zaklenjen/, dejanje);
      }
      assert.equal(l.ima("gdbus"), false);
      // angleski uporabnik dobi razlog (zaklep), ne splosnega stavka
      await writeJson(r, DATOTEKA_JEZIKA, { izbira: "en" });
      assert.match(tekst(await izvediLokalniUkaz(r, { vrsta: "predvajanje", dejanje: "nadaljuj" }, l.odv)), /^I did not change playback\. The computer's screen is locked/);
      assert.equal(l.ima("gdbus"), false);
      // premor zaklep ne ustavi: pride do vodila seje (lastnik 27. 12. 2026: »Premor predvajanja naj deluje tudi ob zaklenjenem zaslonu«)
      const premor = await izvediLokalniUkaz(r, { vrsta: "predvajanje", dejanje: "premor" }, l.odv);
      assert.ok(!/locked|zaklenjen/.test(tekst(premor)), tekst(premor));
      assert.equal(l.ima("gdbus"), true);
      assert.deepEqual(l.okoljaVodila[0], { PATH: "/usr/bin:/bin", LC_ALL: "C", XDG_RUNTIME_DIR: "/run/user/lastnik" });
    });
  });
});

it("»zakleni« ob neznanem stanju zaklep vseeno poslje in pove, da ni potrjen", async () => {
  const l = lazno({ vodilo: { [CIN]: "napaka" } });
  const i = await izvediLokalniUkaz(await koren(), { vrsta: "zakleni" }, l.odv);
  assert.equal(l.ima("loginctl", "lock-session"), true);
  assert.equal(i.ok, false);
  assert.match(tekst(i), /poslala.*ne odgovori/);
});

it("»zakleni« ob ze zaklenjenem racunalniku nicesar ne poslje", async () => {
  const l = lazno({ hint: "yes" });
  const i = await izvediLokalniUkaz(await koren(), { vrsta: "zakleni" }, l.odv);
  assert.match(tekst(i), /že zaklenjen/);
  assert.equal(l.ima("loginctl", "lock-session"), false);
});

it("stanje MCP: da, ne, zakrit ali neznano", async () => {
  const { izvediKlicMcp } = await import("./lina-mcp-izvedba.server.ts");
  for (const [o, pricakovano] of [[{}, "ne"], [{ hint: "yes" }, "da"], [{ vodilo: { [CIN]: true } }, "zakrit"], [{ vodilo: { [CIN]: "napaka" } }, "neznano (dejanja zavrnjena)"]] as const) {
    const i = await izvediKlicMcp(await koren(), { orodje: "stanje_naloge" }, { ...lazno(o as Parameters<typeof lazno>[0]).odv, linZaslon: () => null });
    assert.match(i.besedilo, new RegExp(`^zaklenjen: ${pricakovano.replace(/[()]/g, "\\$&")}$`, "m"), JSON.stringify(o));
  }
});

describe("zaklep med potrditvijo in dejanjem", () => {
  const k = { nalogaId: "o-00000000000000aa", signal: new AbortController().signal, potrjeno: true };
  async function dovoli(r: string, l: ReturnType<typeof lazno>) {
    const orodje = (ime: string) => orodjaUpravljanja(r, l.odv).find((x) => x.definicija.ime === ime)!;
    const i = await orodje("dovoli_okno_racunalnika").izvedi({ okno: "200", aplikacija: "Xed", naslov: "zapiski.txt", namen: "preizkus" }, k);
    assert.equal((i as { ok?: boolean }).ok, true, JSON.stringify(i));
    return orodje;
  }
  /** Zasede vrsto miske, medtem ko se zaslon zakrije. */
  async function medCakanjem(l: ReturnType<typeof lazno>, dejanje: () => Promise<unknown>) {
    let spusti!: () => void;
    const zasedeno = zaporednoMiska(() => new Promise<void>((s) => { spusti = s; }));
    const t = dejanje();
    await new Promise((s) => setTimeout(s, 60));
    l.st.vodilo = { [CIN]: true };
    spusti();
    await zasedeno;
    return t;
  }
  it("klik z misko: zaslon se zakrije med cakanjem v vrsti", async () => {
    const r = await koren();
    const l = lazno({ vodilo: { [CIN]: false } });
    const orodje = await dovoli(r, l);
    const i = await medCakanjem(l, () => orodje("klik_v_oknu_racunalnika").izvedi({ x: 50, y: 50, namen: "preizkus" }, k) as Promise<unknown>);
    assert.match(tekst(i), /zaklenjen/);
    assert.equal(l.ima("xdotool", "click"), false);
  });
  it("lokalni ukaz: tipke, drsenje in preklop okna", async () => {
    for (const u of [{ vrsta: "tipke", tipke: "Next" }, { vrsta: "drsi", dy: 300 }, { vrsta: "preklopi_okno", ime: "xed", izrecno: true }] as const) {
      const l = lazno({ vodilo: { [CIN]: false } });
      const r = await koren();
      const i = await medCakanjem(l, () => izvediLokalniUkaz(r, u, l.odv));
      assert.match(tekst(i), /zaklenjen/, u.vrsta);
      for (const x of ["click", "key", "windowactivate"]) assert.equal(l.ima("xdotool", x), false, `${u.vrsta} ${x}`);
    }
  });
  it("dejanje dostopnosti: zaslon se zakrije med preverbo okna", async () => {
    const r = await koren();
    const l = lazno({ vodilo: { [CIN]: false }, drevo: true });
    const orodje = await dovoli(r, l);
    const prej = l.odv.izvedi;
    l.odv.izvedi = async (p, a, o) => { const i = await prej(p, a, o); if (a[0] === "getwindowname") l.st.vodilo = { [CIN]: true }; return i; };
    const i = await orodje("dejanje_v_oknu_racunalnika").izvedi({ id: "1", vloga: "push button", ime: "Shrani", dejanje: "klik", namen: "preizkus" }, k);
    assert.match(tekst(i), /zaklenjen/);
    assert.equal(l.ima("pomocnik", "dejanje"), false);
  });
});

it("cena: ena preverba je najvec dva kroga procesov (loginctl in vodilo hkrati)", async () => {
  const l = lazno({ vodilo: { [CIN]: false, "org.freedesktop.ScreenSaver": false }, zakasnitev: 60 });
  const k = kontekstUpravljanja(await koren(), l.odv);
  const t = performance.now();
  assert.equal(await k.zaklep(), null);
  const ms = performance.now() - t;
  assert.equal(l.klici.length, 5);
  assert.ok(ms < 175, `dva kroga po 60 ms, izmerjeno ${Math.round(ms)} ms`);
});
