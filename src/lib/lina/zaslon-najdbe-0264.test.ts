/**
 * Pregled celote 0.2.64 (23. 12. 2026), najdbe Lininega zaslona: slika okna in vsebina oken nikoli brezplacnemu ali nenavedenemu modelu, razlog z
 * navodilom, kadar bwrap ne dela, in licenca v paketu deb. Pravi pogovorBrain, veriga in callProvider; omrezje je lazno.
 */
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, describe, it } from "node:test";
import { promisify } from "node:util";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { setupOwner } from "./auth.server.ts";
import * as K from "./keys.server.ts";
import { ustaviZaslon, vklopiZaslon } from "./navidezni-zaslon.server.ts";
import { zazeniNaZaslonu } from "./lokalni-ukazi.server.ts";
import { ponastaviOkolje, porociloOkolja, preveriOkolje, type OdvisnostiOkolja } from "./okolje-racunalnika.server.ts";
import { BESEDILA_PESKOVNIKA } from "./peskovnik-zaslona.server.ts";
import { pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { NapakaSlike, pripraviSliko, vprasajZaTocko } from "./slika-okna.server.ts";
import { kontekstUpravljanja } from "./upravljanje-zaslona.server.ts";
import { NapakaPonudnika, odvisnostiZanke, RazlogZanke, ZankaZaslona, type Drevo } from "./zanka-zaslona.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "s64-najdbe-"));
const praviFetch = globalThis.fetch;
const zivo = setInterval(() => undefined, 1000);
afterEach(() => { globalThis.fetch = praviFetch; pocistiIzlocitve(); });
after(() => (clearInterval(zivo), rmSync(KOREN, { recursive: true, force: true })));
const dokler = async (pogoj: () => unknown, kaj: string) => {
  for (let i = 0; i < 500 && !(await pogoj()); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(await pogoj(), kaj);
};

const PLACLJIV = "anthropic/claude-sonnet-4.5", BREZPLACEN = "google/gemma-4-31b-it:free";
/** Lastnik z OpenRouter in vklopljenim stikalom brezplacnih modelov; za pogovor je izbran `model`. */
async function lastnik(model = PLACLJIV) {
  const root = mkdtempSync(path.join(KOREN, "l-"));
  const token = await setupOwner("geslo-test-1234", root);
  await K.shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0264", model, provider: "openrouter", soglasje: true }, token, root);
  await K.nastaviBrezplacneModele(true, token, root);
  await K.izberiModelPogovora({ provider: "openrouter", model }, token, root);
  return { root, token };
}
/** Lazno omrezje: placljivi modeli vrnejo `status`, brezplacni vedno odgovorijo. Zapise model in ali je v zahtevi `iskano`. */
function omrezje(status: number, odgovor: string, iskano: string) {
  const zahteve: { model: string; vsebina: boolean }[] = [];
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
    const telo = String(init?.body ?? ""), model = String((telo ? (JSON.parse(telo) as { model?: string }) : {}).model ?? "");
    zahteve.push({ model, vsebina: telo.includes(iskano) });
    if (status !== 200 && !model.endsWith(":free")) return Response.json({ error: { message: "x", code: status } }, { status });
    return Response.json({ choices: [{ message: { content: odgovor }, finish_reason: "stop" }], usage: {} });
  }) as typeof fetch;
  return zahteve;
}

describe("slika okna gre samo modelu, ki ga je vprasanje imenovalo", () => {
  const png = Buffer.alloc(40);
  png.write("\x89PNG\r\n\x1a\n", 0, "latin1");
  png.writeUInt32BE(400, 16);
  png.writeUInt32BE(300, 20);
  const BREZ: Drevo = { okno: "Platno", kljuc: "202", elementi: [], brezDrevesa: true, okvir: [100, 50, 400, 300] };
  function okno(root: string) {
    const izvedi = async (program: string, args: string[]) => {
      const ime = path.basename(program), out = (b: string | Buffer) => ({ stdout: Buffer.from(b as string), stderr: Buffer.alloc(0) });
      if (ime === "xdotool") return out(args[0] === "getwindowname" ? "Platno" : args[0] === "getwindowpid" ? "5" : "");
      if (ime === "xprop") return out('WM_CLASS(STRING) = "x", "Slikar"');
      if (ime === "xwininfo" && args[0] === "-root") return out('\n  Root window id: 0x1\n     1 child:\n     0x300 "okvir": ()  410x340+95+30  +95+30\n        1 child:\n        0xca "Platno": ("slikar" "Slikar")  400x300+5+20  +100+50\n');
      if (ime === "xwininfo") return out("  Absolute upper-left X:  100\n  Absolute upper-left Y:  50\n  Width: 400\n  Height: 300\n  Map State: IsViewable\n");
      if (ime === "import") return out(png);
      if (ime === "python3") return out(JSON.stringify({ ok: false, koda: "brez_drevesa" }));
      throw new Error(ime);
    };
    return kontekstUpravljanja(root, { izvedi: izvedi as never, najdi: (i) => `/usr/bin/${i}`, okolje: { DISPLAY: ":47" }, windows: false, skripta: "/x/lina-atspi.py" });
  }

  for (const [status, zakaj, jezik, re] of [
    [402, "prazen racun", undefined, /model slike ni pogledal \(ni dobroimetja\)/i],
    [402, "prazen racun, anglesko", "en", /The model did not look at the picture \(no credit\)/],
    [404, "modela ni vec", undefined, /model o sliki ni odgovoril/i],
  ] as const) {
    it(`${zakaj}: po »Dovoli« ena sama zahteva navedenemu modelu, Lina pove, zakaj slika ni pregledana`, async () => {
      const { root } = await lastnik();
      const k = okno(root);
      const zahteve = omrezje(status, "[[tocka: 500 | 500 | krog]]", png.toString("base64"));
      const z = new ZankaZaslona({
        beriDrevo: async () => BREZ, model: async () => null, izvedi: async () => ({ ok: true, opis: "ok" }), premor: async () => undefined,
        nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: {}, jezik }),
        slika: { pripravi: (d) => pripraviSliko(k, d.kljuc), tocka: (s, cilj, signal) => vprasajZaTocko(k, s, cilj, signal), enaka: async () => true },
      });
      z.ukaz("Nariši krog", true);
      try {
        await dokler(() => z.stanje().faza === "caka_potrditev", "vprasanje za sliko");
        assert.match(z.stanje().opis, /OpenRouter anthropic\/claude-sonnet-4\.5/);
        assert.equal(zahteve.length, 0);
        z.predogled(z.stanje().zeton);
        assert.equal(z.odgovor("dovoli", z.stanje().zeton), true);
        await dokler(() => z.stanje().faza === "caka_tebe" || (z.stanje().faza === "caka_potrditev" && zahteve.length > 0), "po klicu");
        assert.deepEqual(zahteve.filter((x) => x.vsebina).map((x) => x.model), [PLACLJIV]);
        assert.match(`${z.stanje().opis}\n${z.stanje().vprasanje?.besedilo}`, re);
        assert.doesNotMatch(z.stanje().opis, /ni našel/, "model slike ni pogledal, zato mesta ni iskal");
      } finally {
        z.ustavi();
        await z.tek;
      }
    });
  }

  it("ponudnik modela ne pozna vec: slike ne dobi drug model istega ponudnika", async () => {
    const root = mkdtempSync(path.join(KOREN, "l-"));
    await K.saveBrain({ provider: "claude", model: "claude-sonnet-5-5", key: "sk-ant-lazen-preizkus-0264" }, await setupOwner("geslo-test-1234", root), root);
    const k = okno(root), slika = png.toString("base64"), modeli: string[] = [];
    const prejSlika = (await pripraviSliko(k, "202"))!;
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      const telo = init?.body ? (JSON.parse(String(init.body)) as { model: string }) : null;
      if (!telo) return Response.json({ data: [{ id: "claude-sonnet-5" }, { id: "claude-opus-5" }] });
      if (String(init!.body).includes(slika)) modeli.push(telo.model);
      if (telo.model === "claude-sonnet-5-5") return Response.json({ type: "error", error: { type: "not_found_error", message: "model: claude-sonnet-5-5" } }, { status: 404 });
      return Response.json({ type: "message", content: [{ type: "text", text: "[[tocka: 500 | 500 | krog]]" }], stop_reason: "end_turn", usage: {} });
    }) as typeof fetch;
    process.env.LINA_DATA = root;
    try {
      const t = await vprasajZaTocko(k, prejSlika, "cilj", new AbortController().signal).catch((e: unknown) => e);
      assert.deepEqual(modeli, ["claude-sonnet-5-5"]);
      assert.ok(t instanceof NapakaSlike);
    } finally { delete process.env.LINA_DATA; }
  });

  it("izbran brezplacni model: za sliko sploh ne vprasa", async () => {
    const { root } = await lastnik(BREZPLACEN);
    assert.equal((await K.pogovorBrain(root))?.model, BREZPLACEN);
    assert.equal(await pripraviSliko(okno(root), "202"), null);
  });
});

describe("vsebina oken Lininega zaslona ne gre brezplacnemu modelu", () => {
  const OKNO = "DREVO-OKNA: Ana, Račun za december";
  const klic = (root: string) => odvisnostiZanke(root).model("navodilo", OKNO, new AbortController().signal);

  it("placljiv model brez dobroimetja: jasna napaka, brezplacni model okna ne dobi", async () => {
    const { root } = await lastnik();
    const zahteve = omrezje(402, "[[korak: cakam | x]]", "DREVO-OKNA");
    const r = await klic(root).catch((e: unknown) => e);
    assert.deepEqual(zahteve, [{ model: PLACLJIV, vsebina: true }]);
    assert.ok(r instanceof NapakaPonudnika);
    assert.equal(r.razlog, "ni dobroimetja");
  });

  it("izbran brezplacni model: Lina ga ne poklice in pove, kaj izbrati", async () => {
    const { root } = await lastnik(BREZPLACEN);
    const zahteve = omrezje(200, "[[korak: cakam | x]]", "DREVO-OKNA");
    const r = await klic(root).catch((e: unknown) => e);
    assert.deepEqual(zahteve, []);
    assert.ok(r instanceof RazlogZanke);
    assert.match(r.message, /brezplačn.*Izberite plačljiv model/);
  });

  it("izbran brezplacni model in shranjen placljiv: dela placljivi", async () => {
    const { root, token } = await lastnik();
    await K.shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0264", model: BREZPLACEN, provider: "openrouter", soglasje: true }, token, root);
    await K.izberiModelPogovora({ provider: "openrouter", model: BREZPLACEN }, token, root);
    assert.equal((await K.pogovorBrain(root))?.model, BREZPLACEN);
    const zahteve = omrezje(200, "[[korak: cakam | x]]", "DREVO-OKNA");
    assert.equal(await klic(root), "[[korak: cakam | x]]");
    assert.deepEqual(zahteve, [{ model: PLACLJIV, vsebina: true }]);
  });
});

/* ------------------------------------------------------------------ bwrap */

const pozeni = promisify(execFile);
const BWRAP = "/usr/bin/bwrap";
const bwrapDela = (() => { try { execFileSync(BWRAP, ["--unshare-user", "--ro-bind", "/", "/", "/usr/bin/true"], { stdio: "ignore" }); return true; } catch { return false; } })();
/** Jedro bwrap res zavrne uporabniski imenski prostor (kot omejitev AppArmor na Ubuntu 24.04): ukaz tece v bwrap, ki naslednjega prepove. */
const zaprto = (p: string, a: string[], o?: { timeout?: number }) => pozeni(BWRAP, ["--unshare-user", "--disable-userns", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", p, ...a], { encoding: "buffer", timeout: o?.timeout ?? 15_000 });

describe("brez delujocega bwrap Lina pove razlog in navodilo", { skip: process.platform !== "linux" }, () => {
  const okolje = (o: Partial<OdvisnostiOkolja> = {}): OdvisnostiOkolja => ({ okolje: { DISPLAY: ":190" }, windows: false, najdiZaslon: (i) => `/usr/bin/${i}`, najdi: (i) => `/usr/bin/${i}`, obstaja: () => true, rsdo: async () => true, lokalni: async () => true, ...o });
  const pregled = (o: Partial<OdvisnostiOkolja>, samoObvezno = false) => (ponastaviOkolje(), preveriOkolje("d", { ...okolje(o), samoObvezno }, 0));

  it("pregled okolja: bwrap ni namescen -> ime paketa in ukaz, tudi na Domovu", async () => {
    const brez = { obstaja: (p: string) => p !== BWRAP, najdi: (i: string) => (i === "bwrap" ? null : `/usr/bin/${i}`) };
    const m = await pregled(brez);
    const p = porociloOkolja(m);
    assert.notDeepEqual(p.vrstice, [sl2.okoVse], "brez bwrap ne sme reci, da je vse namesceno");
    assert.equal(p.izhod, 1);
    assert.match(p.vrstice.join("\n"), /bwrap.*sudo apt install bubblewrap/);
    assert.match(porociloOkolja(m, true).vrstice.join("\n"), /bwrap.*not installed.*sudo apt install bubblewrap/);
    assert.deepEqual(await pregled(brez, true), m, "obvezen del: tudi na kartici");
  });

  it("pregled okolja: sistem bwrap ne pusti -> drug razlog in drugo navodilo; delujoc bwrap ne manjka", { skip: !bwrapDela }, async () => {
    const m = await pregled({ izvedi: zaprto } as Partial<OdvisnostiOkolja>);
    const p = porociloOkolja(m).vrstice.join("\n");
    assert.match(p, /bwrap.*AppArmor.*kernel\.apparmor_restrict_unprivileged_userns=0/);
    assert.doesNotMatch(p, /apt install/, "paket je namescen");
    assert.match(porociloOkolja(m, true).vrstice.join("\n"), /bwrap.*AppArmor.*kernel\.apparmor_restrict_unprivileged_userns=0/);
    assert.deepEqual(await pregled({ izvedi: zaprto } as Partial<OdvisnostiOkolja>, true), m);
    assert.deepEqual(await pregled({}), [], "pravi bwrap tega racunalnika");
    for (const b of [sl2, en2]) assert.notEqual(b.okoVse, p);
  });

  it("program na Lininem zaslonu: isti razlog v koraku zanke in pri »odpri«, z ukazom vred", { skip: !bwrapDela }, async () => {
    const root = mkdtempSync(path.join(KOREN, "b-")), prejPort = process.env.PORT;
    process.env.PORT = "8080"; // brez znanih vrat streznika je razlog drug
    const zagoni: string[] = [];
    const laz = { zaseden: () => false, najdi: (i: string) => `/usr/bin/${i}`, xauth: async () => undefined, zazeni: () => ({ pid: 4242, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), pripravljen: async () => true, vodilo: async () => null, okolje: { DISPLAY: ":190", HOME: root, PATH: "/usr/bin" } };
    await vklopiZaslon(root, "ozadje", laz as never);
    try {
      const primer = async (najdi: (i: string) => string | null, bwrap: (p: string, a: string[]) => Promise<unknown>) => {
        const izvedi = async (p: string, a: string[]) => (path.basename(p) === "bwrap" ? bwrap(p, a) : { stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) });
        const odv = { okolje: { DISPLAY: ":190", HOME: root, PATH: "/usr/bin" }, windows: false, najdi, izvedi: izvedi as never, zagonProcesa: async () => "77", skripta: "/x/lina-atspi.py", zajem: async () => null, realpath: async () => "/usr/bin/thunderbird", cakanjeOknaMs: 0, zazeni: async (p: string) => (zagoni.push(p), 6060) };
        const korak = await odvisnostiZanke(root, odv).izvedi({ vrsta: "odpri", kaj: "posta", program: "thunderbird" }, new AbortController().signal);
        const k = kontekstUpravljanja(root, odv);
        const ukaz = await zazeniNaZaslonu(k, { pozeni: async (p) => (zagoni.push(p), true) }, true, "/usr/bin/gtk-launch", ["x"], k.ozkoOkolje());
        assert.deepEqual([korak.ok, ukaz.ok], [false, false]);
        assert.equal(korak.opis, ukaz.razlog);
        assert.ok(korak.opis.length <= 200, `zanka lastniku pokaze 200 znakov: ${korak.opis.length}`);
        return korak.opis;
      };
      const vse = (i: string) => `/usr/bin/${i}`;
      assert.match(await primer((i) => (i === "bwrap" ? null : vse(i)), async () => assert.fail("bwrap ni namescen")), /bwrap.*sudo apt install bubblewrap/);
      const zap = await primer(vse, zaprto);
      assert.match(zap, /bwrap.*AppArmor.*sudo sysctl -w kernel\.apparmor_restrict_unprivileged_userns=0/);
      assert.doesNotMatch(zap, /apt install/);
      // bwrap sam dela, pade samo ta zagon: ne krivi paketa ali sistema
      const drugo = await primer(vse, async (_p, a) => { if (a.includes("/usr/bin/python3")) throw new Error("x"); });
      assert.match(drugo, /bwrap/);
      assert.doesNotMatch(drugo, /apt install|sysctl/);
      assert.deepEqual(zagoni, [], "brez peskovnika zagona ni");
      for (const j of ["sl", "en"] as const) for (const [k, v] of Object.entries(BESEDILA_PESKOVNIKA[j])) if (/peskovnik/.test(k)) assert.ok((v as string).length <= 200 && /bwrap/.test(v as string), `${j} ${k}: ${(v as string).length}`);
    } finally {
      if (prejPort === undefined) delete process.env.PORT;
      else process.env.PORT = prejPort;
      ustaviZaslon(root);
    }
  });
});

/* ------------------------------------------------------------------ paket */

describe("paket deb", () => {
  const beri = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
  const build = (JSON.parse(beri("lupina/package.json")) as { build: { extraResources: { from: string; to: string }[]; deb?: { depends?: string[]; recommends?: string[] } } }).build;

  it("licenca in obvestila Line so v paketu, CI ju preveri", () => {
    for (const f of ["LICENSE", "NOTICE"]) {
      assert.ok(existsSync(new URL(`../../../${f}`, import.meta.url)), f);
      assert.deepEqual(build.extraResources.filter((x) => x.from === `../${f}`), [{ from: `../${f}`, to: `lina/${f}` }]);
      assert.ok(beri(".github/workflows/racunalnik.yml").includes(`grep -q 'resources/lina/${f}$' vsebina-deb.txt`), `CI preveri ${f}`);
      assert.ok(beri(".github/workflows/windows.yml").includes(`test -f "$R/${f}"`), `CI za Windows preveri ${f}`);
    }
  });

  it("bubblewrap je priporocen paket; privzete odvisnosti electron-builder ostanejo", () => {
    // electron-builder 26.18.0 FpmTarget.js: nastavljen recommends zamenja privzetega (libappindicator3-1), nenastavljen depends ostane privzet
    assert.deepEqual(build.deb?.recommends, ["libappindicator3-1", "bubblewrap"]);
    assert.equal(build.deb?.depends, undefined);
  });
});
