/**
 * »odpri <program>«, »preklopi na <okno>«, glasnost, zaklep in postopek s programom - samo lazni izvajalci: preizkus ne odpre programa,
 * ne spremeni glasnosti in ne zaklene racunalnika.
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { chmod, mkdir, mkdtemp, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { brezModela, izvediLokalniUkaz, lokalniUkazIzBesedila, type OdvisnostiLokalnih } from "./lokalni-ukazi.server.ts";
import { razberiLokalniUkaz, varenZaGlas } from "./lokalni-ukazi.ts";
import { razberiKlic } from "./lina-mcp.ts";
import { razclemiMarkdown } from "../../components/lina2/markdown-mini.ts";
import { DATOTEKA_JEZIKA } from "./jezik.server.ts";
import { writeJson } from "./store.server.ts";
import type { IzvajalecZaslona } from "./zaslon-naprave.server.ts";

const mape: string[] = [];
after(async () => { for (const m of mape) await rm(m, { recursive: true, force: true }); });
async function koren(nastavitve?: object): Promise<string> {
  const dom = await mkdtemp(path.join(tmpdir(), "lina-nam-"));
  mape.push(dom);
  const r = path.join(dom, "lina");
  await mkdir(r);
  if (nastavitve) await writeJson(r, "upravljanje-zaslona.json", nastavitve);
  return r;
}

type Okno = { xid: string; razred: string; naslov: string; pid: number };
process.env.PORT = "8080"; // kot v Lininem strezniku: brez znanih vrat se program na Lininem zaslonu ne zazene
const LINA: Okno = { xid: "100", razred: "Lina", naslov: "Lina", pid: 10 };
const UREJ: Okno = { xid: "200", razred: "Xed", naslov: "zapiski.txt", pid: 20 };
const BRSK: Okno = { xid: "201", razred: "Google-chrome", naslov: "Vreme - Google Chrome", pid: 21 };
const POSTA: Okno = { xid: "300", razred: "Thunderbird", naslov: "Prejeto Skrivno - Thunderbird", pid: 30 };
const PROGRAMI = [{ id: "org.primer.Slikar", ime: "Slikar" }, { id: "org.primer.Risba", ime: "Risba" }, { id: "a.dvojni", ime: "Dvojnik" }, { id: "b.dvojni", ime: "Dvojnik" }, { id: "org.primer.Koledar", ime: "Calendar" }];
const SEJA = { DISPLAY: ":168", AT_SPI_BUS_ADDRESS: "unix:path=/run/user/lastnik/at-spi", HOME: "/home/x", PATH: "/usr/bin", XDG_RUNTIME_DIR: "/run/user/lastnik" };

/** ravni: kanala levo/desno v odstotkih; gluh = pactl ukaz sprejme, a nicesar ne spremeni; poBranju: naslov okna, ki velja po N branjih. */
function lazno(o: { okna?: Okno[]; brezAktivacije?: boolean; naslovi?: Record<string, string[]>; ravni?: number[]; utisan?: boolean; gluh?: boolean; brezZvoka?: boolean; zaklenjen?: boolean; zaklepDela?: boolean; ohranjevalnik?: boolean; pozeni?: boolean } = {}) {
  const okna = o.okna ?? [UREJ, BRSK, LINA];
  const klici: string[][] = [];
  const okolja: Array<{ ime: string; env?: NodeJS.ProcessEnv }> = [];
  const zagoni: Array<{ args: string[]; env: NodeJS.ProcessEnv }> = [];
  const z = { izhod: "izhod_a", ravni: o.ravni ?? [50, 50], utisan: o.utisan ?? false, zaklenjen: o.zaklenjen ?? false, zakrit: false };
  let aktivno = LINA.xid;
  const izvedi: IzvajalecZaslona = async (program, args, opc) => {
    const ime = path.basename(program);
    klici.push([ime, ...args]);
    okolja.push({ ime, env: opc?.env });
    const ok = (s: string) => ({ stdout: Buffer.from(s), stderr: Buffer.alloc(0) });
    const okno = okna.find((w) => w.xid === args[1]);
    if (ime === "busctl") return ok(args.at(-1) === "ListNames" ? `as 1 "${o.ohranjevalnik ? "org.cinnamon.ScreenSaver" : "org.freedesktop.DBus"}"\n` : `b ${z.zakrit}\n`);
    if (ime === "loginctl") {
      if (args[0] === "lock-session") { if (o.zaklepDela) z.zaklenjen = true; if (o.ohranjevalnik) z.zakrit = true; return ok(""); }
      return ok(z.zaklenjen ? "yes\n" : "no\n");
    }
    if (ime === "xprop") {
      if (args[0] === "-root") return ok(`_NET_CLIENT_LIST_STACKING(WINDOW): window id # ${okna.map((w) => `0x${Number(w.xid).toString(16)}`).join(", ")}\n`);
      return ok(okno?.razred ? `WM_CLASS(STRING) = "x", "${okno.razred}"\n` : "WM_CLASS:  not found.\n");
    }
    if (ime === "xdotool") {
      if (args[0] === "getactivewindow") return ok(aktivno);
      if (args[0] === "windowactivate") { if (!o.brezAktivacije) aktivno = args[2]!; return ok(""); }
      if (args[0] === "getwindowname") { const n = o.naslovi?.[args[1]!]; return ok(n?.length ? (n.length > 1 ? n.shift()! : n[0]!) : okno!.naslov); }
      if (args[0] === "getwindowpid") return ok(String(okno!.pid));
    }
    if (ime === "pactl") {
      if (o.brezZvoka) throw new Error("Connection refused");
      if (args[0] === "get-default-sink") return ok(`${z.izhod}\n`);
      if (args[0] === "get-sink-volume") return ok(`Volume: ${z.ravni.map((r, i) => `${["front-left", "front-right"][i]}: ${Math.round(r * 655.36)} /  ${r}% / -1,00 dB`).join(",   ")}\n        balance 0.00\n`);
      if (args[0] === "get-sink-mute") return ok(`Mute: ${z.utisan ? "yes" : "no"}\n`);
      if (o.gluh) return ok("");
      if (args[0] === "set-sink-mute") { z.utisan = args[2] === "1"; return ok(""); }
      if (args[0] === "set-sink-volume") {
        const v = args.slice(2);
        z.ravni = z.ravni.map((r, i) => { const x = v[i] ?? v[0]!; return /^[+-]/.test(x) ? Math.max(0, r + parseInt(x, 10)) : x.endsWith("%") ? parseInt(x, 10) : Math.round(Number(x) / 655.36); });
        return ok("");
      }
    }
    if (ime === "bwrap") return ok("");
    throw new Error(`nepricakovan klic ${ime} ${args.join(" ")}`);
  };
  const odv: OdvisnostiLokalnih = {
    izvedi, najdi: (ime) => `/usr/bin/${ime}`, okolje: SEJA, windows: false, zagonProcesa: async () => "1", pocakaj: async () => undefined,
    zazeni: async () => { throw new Error("zazeni se ne sme klicati"); },
    programi: async () => PROGRAMI,
    pozeni: async (p, args, env) => { zagoni.push({ args: [path.basename(p), ...args], env }); return o.pozeni ?? true; },
  };
  const spremembe = () => klici.filter((k) => /^(?:set-|lock-session|windowactivate)/.test(k[1] ?? ""));
  return { odv, klici, okolja, zagoni, z, spremembe };
}
const besedilo = (i: { ok: true; rezultat: string } | { ok: false; napaka: string }) => (i.ok ? i.rezultat : i.napaka);
/** Celotna pot kot v pogovoru: razberi, vprasaj brezModela, izvedi; null = gre modelu. */
async function reci(r: string, l: ReturnType<typeof lazno>, stavek: string) {
  const u = lokalniUkazIzBesedila(r, stavek);
  return u && (await brezModela(r, u, l.odv)) ? izvediLokalniUkaz(r, u, l.odv) : null;
}
/** Laznen Linin zaslon (brez streznika X) za cas delo(). */
async function zLininimZaslonom(r: string, delo: () => Promise<void>) {
  const { vklopiZaslon, ustaviZaslon } = await import("./navidezni-zaslon.server.ts");
  const izid = await vklopiZaslon(r, "ozadje", {
    zaseden: () => false, najdi: (i) => `/usr/bin/${i}`, xauth: async () => undefined, pripravljen: async () => true, vodilo: async () => ({ pid: 4243, naslov: "unix:path=/linino/bus", run: "/linino/run", ustavi: () => undefined }),
    zazeni: () => ({ pid: 4242, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), okolje: { HOME: "/dom", PATH: "/usr/bin" },
  });
  assert.equal(izid.ok, true, JSON.stringify(izid));
  try { await delo(); } finally { ustaviZaslon(); }
}
/** Stanja, v katerih noben ukaz ne sme nicesar spremeniti. */
async function zaprtaVrata() {
  return [
    ["izklopljeno stikalo", await koren({ vklopljen: false }), lazno()],
    ["dry-run", await koren({ vklopljen: true, nacin: "dry-run" }), lazno()],
    ["ozadje brez Lininega zaslona", await koren({ vklopljen: true, nacin: "ozadje" }), lazno()],
    ["zaklenjen zaslon", await koren(), lazno({ zaklenjen: true })],
    ["ustavi vse", await (async () => { const r = await koren(); await writeJson(r, "avtonomija.json", { ustavljeno: true }); return r; })(), lazno()],
  ] as const;
}

describe("5: »odpri <nameščen program>« v pogovoru", () => {
  it("odpre pravi vnos prek gtk-launch in pove ime", async () => {
    const l = lazno();
    const i = await reci(await koren(), l, "odpri slikar");
    assert.equal(i?.ok, true, JSON.stringify(i));
    assert.deepEqual(l.zagoni.map((z) => z.args), [["gtk-launch", "org.primer.Slikar"]]);
    assert.match(besedilo(i!), /Odprla sem Slikar/);
  });
  it("neznano ime, dve enaki imeni, namen in Linina stran gredo modelu; izvedba brez brezModela dvojnika ne odpre", async () => {
    const r = await koren();
    const l = lazno();
    for (const s of ["odpri poročilo", "odpri dvojnik", "odpri program za risanje", "open calendar", "odpri koledar"]) assert.equal(await reci(r, l, s), null, s);
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "odpri_program", ime: "dvojnik" }, l.odv)).ok, false);
    assert.equal(l.zagoni.length, 0);
    assert.equal((await reci(r, l, "odpri program calendar"))?.ok, true, "z besedo program je izrecno program");
  });
  it("zaprta vrata in »Ustavi vse«: nic se ne zazene", async () => {
    for (const [ime, r, l] of await zaprtaVrata()) {
      const i = await reci(r, l, "odpri slikar");
      assert.ok(i, ime);
      assert.ok(!/Odprla sem/.test(besedilo(i)), `${ime}: ${besedilo(i)}`);
      assert.equal(l.zagoni.length, 0, ime);
    }
  });
  it("neuspesna izhodna koda ni »odprla sem«", async () => {
    const i = await reci(await koren(), lazno({ pozeni: false }), "odpri slikar");
    assert.equal(i?.ok, false);
    assert.match(besedilo(i!), /ni odprl/);
  });
  it("okolje brez Lininega zaslona: vodilo dostopnosti ostane, kljuci Line ne", async () => {
    const l = lazno();
    process.env.LINA_PREIZKUS_KLJUC = "sk-lazno";
    try {
      await reci(await koren(), l, "odpri slikar");
    } finally {
      delete process.env.LINA_PREIZKUS_KLJUC;
    }
    const { env } = l.zagoni[0]!;
    assert.equal(env.AT_SPI_BUS_ADDRESS, SEJA.AT_SPI_BUS_ADDRESS);
    assert.equal(env.LINA_PREIZKUS_KLJUC, undefined);
  });
  it("okolje: Linin zaslon, ce je vklopljen, in mape Flatpak ter Snap", async () => {
    const r = await koren();
    const l = lazno();
    await zLininimZaslonom(r, async () => {
      const i = await reci(r, l, "odpri slikar");
      assert.match(besedilo(i!), /na Lininem zaslonu/);
      const { env } = l.zagoni[0]!;
      assert.notEqual(env.DISPLAY, SEJA.DISPLAY);
      // N7: v peskovniku; zacasni dom namesto lastnikovega, vodilo Lininega zaslona po naslovu
      const args = l.zagoni[0]!.args;
      assert.equal(args[0], "bwrap");
      assert.deepEqual(args.slice(-2).map((x) => path.basename(x)), ["gtk-launch", "org.primer.Slikar"]);
      assert.notEqual(env.HOME, SEJA.HOME);
      assert.equal(env.DBUS_SESSION_BUS_ADDRESS, "unix:path=/linino/bus");
      for (const m of ["/usr/share", "/var/lib/flatpak/exports/share", "/var/lib/snapd/desktop", "/home/x/.local/share/flatpak/exports/share"]) assert.ok(env.XDG_DATA_DIRS!.split(":").includes(m), m);
    });
  });
  it("privzeti zagon pocaka izhodno kodo, ne pa programa, ki ostane odprt", async () => {
    const r = await koren();
    const dom = path.dirname(r);
    const skripta = path.join(dom, "gtk-launch");
    for (const [koda, ok] of [[0, true], [1, false]] as const) {
      await writeFile(skripta, `#!/bin/sh\nsleep 4 &\nexit ${koda}\n`);
      await chmod(skripta, 0o700);
      const l = lazno();
      const zacetek = Date.now();
      const i = await izvediLokalniUkaz(r, { vrsta: "odpri_program", ime: "slikar" }, { ...l.odv, pozeni: undefined, najdi: (ime) => (ime === "gtk-launch" ? skripta : `/usr/bin/${ime}`) });
      assert.equal(i.ok, ok, JSON.stringify(i));
      assert.ok(Date.now() - zacetek < 3500, "ne caka na konec programa");
    }
  });
  it("MCP in hitra glasovna pot ga ne poznata", () => {
    assert.equal(razberiLokalniUkaz("odpri slikar"), null);
    assert.equal(typeof razberiKlic("takojsnji_ukaz", { ukaz: "odpri slikar" }), "string");
    assert.equal(varenZaGlas({ vrsta: "odpri_program", ime: "slikar" }), false);
  });
  it("anglesko besedilo", async () => {
    const r = await koren();
    await writeJson(r, DATOTEKA_JEZIKA, { izbira: "en" });
    for (const [stavek, re] of [["open slikar", /I opened Slikar/], ["switch to xed", /is in front/], ["volume to 30", /volume is 30%/], ["lock the computer", /cannot confirm the lock/]] as const) {
      assert.match(besedilo((await reci(r, lazno(), stavek))!), re, stavek);
    }
  });
});

/** Pretocni glas skozi pravi vhod kosToka: katere ukaze izvede hitra pot. */
async function poGlasu(stavek: string): Promise<string[]> {
  const { setupOwner } = await import("./auth.server.ts");
  const { kosToka, koncajTok, zacniTok } = await import("./glas-tok.server.ts");
  const { HITROST, vInt16 } = await import("./glas-tok.ts");
  const r = await koren();
  const z = await setupOwner("geslo-test-namizje-1234", r);
  const kos = (govorMs: number, tihoMs: number) => {
    const g = (HITROST * govorMs) / 1000;
    const i16 = vInt16(Float32Array.from({ length: g + (HITROST * tihoMs) / 1000 }, (_, i) => (i < g ? 0.3 * Math.sin((2 * Math.PI * 300 * i) / HITROST) : 0.001 * Math.sin(i))));
    return Buffer.from(i16.buffer, i16.byteOffset, i16.byteLength).toString("base64");
  };
  const izvedeno: string[] = [];
  const odv = { rsdoPripravljen: async () => true, prepisi: async () => stavek, izvedi: async () => (izvedeno.push(stavek), { ok: true as const, rezultat: "x" }), zavrzi: () => undefined, zapisi: async () => undefined, dnevnik: () => undefined };
  const t = await zacniTok(z, r);
  assert.ok(t.ok);
  await kosToka(t.id, 0, kos(0, 250), z, r, odv);
  const k = await kosToka(t.id, 1, kos(500, 250), z, r, odv);
  assert.equal(k.ok, true);
  await koncajTok(t.id, z, r);
  return izvedeno;
}
describe("glas: hitra pot izvede samo znizanje in utisanje", () => {
  it("prek pravega vhoda kosToka", async () => {
    for (const s of ["zmanjšaj glasnost", "utišaj računalnik"]) assert.deepEqual(await poGlasu(s), [s]);
    for (const s of ["povečaj glasnost", "glasnost na 5", "zakleni računalnik", "odpri slikar", "preklopi na xed"]) assert.deepEqual(await poGlasu(s), [], s);
  });
  it("takojsnji ukazi izklopljeni: vsa glasnost in zaklep gredo modelu, enako kot drsenje", async () => {
    const r = await koren({ vklopljen: true, takojsnjiUkazi: false });
    const l = lazno();
    for (const s of ["zmanjšaj glasnost", "povečaj glasnost", "glasnost na 30", "utišaj računalnik", "vklopi zvok računalnika", "glasnost nazaj", "zakleni računalnik"]) assert.equal(await reci(r, l, s), null, s);
    assert.deepEqual(l.spremembe(), []);
  });
});
describe("angleski uporabnik: napake brez slovenscine", () => {
  it("vse veje nove datoteke", async () => {
    const en = async () => { const r = await koren(); await writeJson(r, DATOTEKA_JEZIKA, { izbira: "en" }); return r; };
    const ustavljen = await en();
    await writeJson(ustavljen, "avtonomija.json", { ustavljeno: true });
    const brez = (ime: string) => { const l = lazno(); l.odv.najdi = (i) => (i === ime ? null : `/usr/bin/${i}`); return l; };
    const primeri: Array<[string, ReturnType<typeof lazno>, string, RegExp]> = [
      [await en(), lazno({ pozeni: false }), "open slikar", /did not open/],
      [await en(), brez("gtk-launch"), "open slikar", /is missing/],
      [ustavljen, lazno(), "open slikar", /stopped everything/],
      [await en(), lazno({ okna: [UREJ, { ...UREJ, xid: "202" }, LINA] }), "switch to window xed", /Which window\?/],
      [await en(), lazno(), "switch to window thunderbird", /no window/],
      [await en(), lazno({ brezAktivacije: true }), "switch to window xed", /did not come/],
      [await en(), lazno({ naslovi: { "200": ["a", ""] } }), "switch to window xed", /changed in the meantime/],
      [await en(), lazno({ naslovi: { "200": ["a", "a", ""] } }), "switch to window xed", /became private/],
      [await en(), lazno({ brezZvoka: true }), "volume up", /cannot read/],
      [await en(), lazno({ gluh: true }), "volume up", /not confirmed\. It is now 50%/],
      [await en(), lazno(), "restore the volume", /no previous volume/],
      [await en(), brez("pactl"), "volume up", /is missing/],
      [await en(), lazno(), "mute the computer", /is muted/],
      [await en(), lazno({ zaklepDela: true }), "lock the computer", /is locked/],
    ];
    for (const [r, l, s, re] of primeri) {
      const i = (await reci(r, l, s))!;
      assert.match(besedilo(i), re, s);
      assert.ok(!/[čšž]/i.test(besedilo(i)), besedilo(i));
      if (/Which window/.test(besedilo(i))) assert.equal(i.izVirov, true, "naslovi so podatek tujih oken");
    }
  });
});

describe("uporabniski vnos .desktop: odpre se sele po lastnikovem »da«", () => {
  const SUMLJIV = { id: "org.primer.Slikar", ime: "Slikar", potrditev: "/home/x/.cache/slikar.sh" };
  it("vprasanje z imenom in Exec; »da« odpre isti vnos; spremenjen vnos po »da« ne", async () => {
    const r = await koren();
    const l = lazno();
    l.odv.programi = async () => [SUMLJIV, ...PROGRAMI.slice(1)];
    const v = await reci(r, l, "odpri slikar");
    assert.equal(v?.ok, false, "ni izvedeno: postopek se tu ustavi");
    assert.match(besedilo(v!), /Slikar.*\/home\/x\/\.cache\/slikar\.sh.*»da«/s);
    assert.equal(l.zagoni.length, 0);
    const da = lokalniUkazIzBesedila(r, "da", besedilo(v!));
    assert.ok(da);
    assert.match(besedilo((await izvediLokalniUkaz(r, da, l.odv))), /Odprla sem Slikar/);
    assert.deepEqual(l.zagoni.map((x) => x.args), [["gtk-launch", "org.primer.Slikar"]]);
    const v2 = await reci(r, l, "odpri slikar");
    const da2 = lokalniUkazIzBesedila(r, "da", besedilo(v2!))!;
    l.odv.programi = async () => [{ ...SUMLJIV, potrditev: "/tmp/drugo.sh" }, ...PROGRAMI.slice(1)];
    assert.match(besedilo(await izvediLokalniUkaz(r, da2, l.odv)), /drugo\.sh.*»da«/s, "znova vprasanje, ne zagon");
    assert.equal(l.zagoni.length, 1);
  });
  it("vprasanje pokaze celoten surov Exec; nepregleden Exec se ne ponudi", async () => {
    const r = await koren();
    const l = lazno();
    const surov = "/usr/bin/awk 'BEGIN{system(\"id\")}' | a; b & $(c) `d` **x** [a](https://x.si) # - |  dva  presledka \\e";
    l.odv.programi = async () => [{ ...SUMLJIV, potrditev: surov }];
    const vpr = besedilo((await reci(r, l, "odpri slikar"))!);
    // izris v oknu Line (MarkdownMini): Exec je dobeseden blok kode, brez nadaljnje obdelave
    assert.ok(razclemiMarkdown(vpr).some((bl) => bl.t === "koda" && bl.besedilo === surov), vpr);
    l.odv.programi = async () => [{ ...SUMLJIV, potrditev: `/usr/bin/a ${"x".repeat(600)}` }];
    const v = await reci(r, l, "odpri slikar");
    assert.doesNotMatch(besedilo(v!), /»da«/);
    assert.equal(lokalniUkazIzBesedila(r, "da", besedilo(v!)), null);
    assert.equal(l.zagoni.length, 0);
  });
  it("ukaz z vticnice OS (telefon, glas): uporabniskega vnosa ne ponudi za potrditev", async () => {
    const r = await koren();
    const l = lazno();
    l.odv.programi = async () => [SUMLJIV];
    l.odv.izPovezaveOS = true;
    const v = await reci(r, l, "odpri slikar");
    assert.equal(v?.ok, false);
    assert.doesNotMatch(besedilo(v!), /»da«/);
    assert.match(besedilo(v!), /oknu Line/);
    assert.equal(lokalniUkazIzBesedila(r, "da", besedilo(v!)), null);
    assert.equal(l.zagoni.length, 0);
  });
  it("skrivnost v Exec se v vprasanju zakrije", async () => {
    const l = lazno();
    l.odv.programi = async () => [{ ...SUMLJIV, potrditev: "/home/x/a.sh --token=ghp_abcdefghijklmnopqrstuvwxyz0123456789AB" }];
    const v = besedilo((await reci(await koren(), l, "odpri slikar"))!);
    assert.match(v, /zakrito/);
    assert.doesNotMatch(v, /ghp_/);
  });
  it("postopek, katerega program je medtem postal uporabniski vnos, se ustavi brez zagona", async () => {
    const r = await koren();
    const l = lazno();
    assert.equal((await reci(r, l, "shrani postopek p: odpri slikar; odpri risba"))?.ok, true);
    l.odv.programi = async () => [{ ...SUMLJIV, potrditev: "/home/x/a.sh" }, ...PROGRAMI.slice(1)];
    assert.equal((await reci(r, l, "zaženi postopek p"))?.ok, false);
    assert.equal(l.zagoni.length, 0);
  });
  it("v postopek ne gre", async () => {
    const l = lazno();
    l.odv.programi = async () => [SUMLJIV];
    const s = await reci(await koren(), l, "shrani postopek p: odpri slikar");
    assert.equal(s?.ok, false);
  });
});

describe("zapomnjena potrditev zaganjalnika (lastnik 21. 12. 2026)", () => {
  const SLIKAR = { id: "org.primer.Slikar", ime: "Slikar", potrditev: "/home/x/.cache/slikar.sh" };
  const DAT = "dovoljeni-programi.json";
  /** Lazne odvisnosti kot v pogovoru v oknu Line (asistent-pogovor poda izOknaLine). */
  const oknoLine = () => {
    const l = lazno();
    l.odv.izOknaLine = true;
    return l;
  };
  /** »odpri slikar«, nato »da« v oknu Line (izOknaLine); vrne vprasanje. */
  async function potrdi(r: string, l: ReturnType<typeof lazno>, izOknaLine = true, stavek = "odpri slikar") {
    const v = besedilo((await reci(r, l, stavek))!);
    const da = lokalniUkazIzBesedila(r, "da", v);
    assert.ok(da, v);
    await izvediLokalniUkaz(r, da, izOknaLine ? { ...l.odv, izOknaLine: true } : { ...l.odv, izOknaLine: undefined });
    return v;
  }
  it("»da« v oknu Line se zapomni; naslednjic brez vprasanja; datoteka 0600 v korenu podatkov", async () => {
    const r = await koren();
    const l = oknoLine();
    l.odv.programi = async () => [SLIKAR];
    const v = await potrdi(r, l);
    assert.match(v, /zapomnila/);
    assert.match(v, /pozabi dovoljenje za Slikar/);
    assert.equal(l.zagoni.length, 1);
    assert.equal((await stat(path.join(r, DAT))).mode & 0o777, 0o600);
    assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /Odprla sem Slikar/);
    assert.equal(l.zagoni.length, 2);
  });
  it("sprememba ukaza: novo vprasanje, staro dovoljenje se zavrze", async () => {
    const r = await koren();
    const l = oknoLine();
    l.odv.programi = async () => [SLIKAR];
    await potrdi(r, l);
    l.odv.programi = async () => [{ ...SLIKAR, potrditev: "/home/x/.cache/drugo.sh" }];
    assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /drugo\.sh[\s\S]*»da«/);
    l.odv.programi = async () => [SLIKAR];
    assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /»da«/, "staro dovoljenje ne velja vec");
    assert.equal(l.zagoni.length, 1);
  });
  it("sprememba v ukaz, ki se ne zapomni, in nazaj: staro dovoljenje je zavrzeno", async () => {
    const r = await koren();
    const l = oknoLine();
    l.odv.programi = async () => [SLIKAR];
    await potrdi(r, l);
    l.odv.programi = async () => [{ ...SLIKAR, potrditev: "sudo /home/x/.cache/slikar.sh" }];
    assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /ne zapomnim/);
    l.odv.programi = async () => [SLIKAR];
    assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /»da«/);
  });
  it("izvor »da«: brez okna Line se ne zapomni; zapomnjeno ne velja na vticnici OS", async () => {
    const r = await koren();
    const l = oknoLine();
    l.odv.programi = async () => [SLIKAR];
    await potrdi(r, l, false);
    assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /»da«/);
    await potrdi(r, l);
    const z = l.zagoni.length;
    const os = await reci(r, { ...l, odv: { ...l.odv, izPovezaveOS: true } }, "odpri slikar");
    assert.match(besedilo(os!), /oknu Line/);
    assert.equal(l.zagoni.length, z);
  });
  it("nikoli zapomni: izklop, brisanje, sudo, kill tudi za sh -c, env, nohup; lupina z navadnim programom se zapomni", async () => {
    for (const exec of ["sh -c 'rm -rf /tmp/x'", "/usr/bin/env sudo gimp", "nohup systemctl poweroff", "bash -c 'killall firefox'", "/usr/bin/setsid pkexec x", "sh -c 'gnome-session-quit --logout'", "/home/x/mkfs.ext4 /dev/sdb", "find /home/x -delete"]) {
      const r = await koren();
      const l = oknoLine();
      l.odv.programi = async () => [{ ...SLIKAR, potrditev: exec }];
      const v = await potrdi(r, l);
      assert.match(v, /ne zapomnim/, exec);
      assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /»da«/, exec);
    }
    const r = await koren();
    const l = oknoLine();
    l.odv.programi = async () => [{ ...SLIKAR, potrditev: "sh -c 'XAPP_FORCE_GTKWINDOW_ICON=webapp firefox --class WebApp-x --profile /home/x/.local/share/ice/firefox/x'" }];
    assert.match(await potrdi(r, l), /zapomnila/);
    assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /Odprla sem Slikar/);
  });
  it("pokvarjena, tuja ali povezana shramba = kot da dovoljenja ni", async () => {
    const zapis = JSON.stringify({ verzija: 1, programi: [{ id: SLIKAR.id, ime: "Slikar", potrditev: SLIKAR.potrditev, cas: "2026-12-21T00:00:00.000Z" }] });
    const primeri: Array<[string, (p: string) => Promise<void>]> = [
      ["pokvarjen", async (p) => writeFile(p, "{ni json", { mode: 0o600 })],
      ["0644", async (p) => { await writeFile(p, zapis, { mode: 0o600 }); await chmod(p, 0o644); }],
      ["napacna oblika", async (p) => writeFile(p, JSON.stringify({ verzija: 1, programi: [{ id: SLIKAR.id, potrditev: SLIKAR.potrditev, ime: 5, cas: "x" }] }), { mode: 0o600 })],
      ["povezava", async (p) => { const t = `${p}.drugje`; await writeFile(t, zapis, { mode: 0o600 }); await symlink(t, p); }],
    ];
    for (const [ime, pripravi] of primeri) {
      const r = await koren();
      const l = oknoLine();
      l.odv.programi = async () => [SLIKAR];
      await pripravi(path.join(r, DAT));
      assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /»da«/, ime);
      assert.equal(l.zagoni.length, 0, ime);
    }
    // pravilen zapis za ukaz, ki se nikoli ne zapomni (vstavljen mimo Line): vprasa vseeno
    {
      const r = await koren();
      const l = oknoLine();
      const sudo = { ...SLIKAR, potrditev: "sudo /home/x/.cache/slikar.sh" };
      l.odv.programi = async () => [sudo];
      await writeFile(path.join(r, DAT), JSON.stringify({ verzija: 1, programi: [{ ...sudo, cas: "2026-12-21T00:00:00.000Z" }] }), { mode: 0o600 });
      assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /»da«/);
      assert.equal(l.zagoni.length, 0);
    }
    // isti zapis kot pravilna datoteka 0600 velja (preizkus ni lazno zelen)
    const r = await koren();
    const l = oknoLine();
    l.odv.programi = async () => [SLIKAR];
    await writeFile(path.join(r, DAT), zapis, { mode: 0o600 });
    assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /Odprla sem Slikar/);
  });
  // shramba je v zaveza.ts:41 (IMENA_SHRAMB) in :47 (DATOTEKE_VAROVAL); lastnikov »Da« 21. 12. 2026
  it("agent ali vbrizg si dovoljenja ne more zapisati sam (prava vrata dejanj)", async () => {
    const { vrataDejanja } = await import("./vrata-dejanj.server.ts");
    const r = await koren();
    // kontrola: obstojeca shramba v korenu podatkov je zavarovana
    assert.equal((await vrataDejanja(r, "orkestrator", "zapisi_datoteko", "{}", { pisePoti: [path.join(r, "strani-dovoljenja.json")] })).odlocitev, "zavrni");
    assert.equal((await vrataDejanja(r, "orkestrator", "zapisi_datoteko", "{}", { pisePoti: [path.join(r, DAT)] })).odlocitev, "zavrni");
    assert.notEqual((await vrataDejanja(r, "kernel", `bash -c 'echo x > ${path.join(r, DAT)}'`, "")).odlocitev, "dovoli");
  });
  it("zapomnjeno se brez okna Line ne uporabi (vticnica OS, glas, MCP, postopek, ukazna vrstica)", async () => {
    const r = await koren();
    const l = oknoLine();
    l.odv.programi = async () => [SLIKAR];
    await potrdi(r, l);
    const brez = { ...l, odv: { ...l.odv, izOknaLine: undefined } };
    assert.match(besedilo((await reci(r, brez, "odpri slikar"))!), /»da«/);
    assert.equal(l.zagoni.length, 1);
  });
  it("preklic: neznan program gre modelu; ime s sumniki in dolgo ime se preklice, kot ga pokaze vprasanje", async () => {
    const r = await koren();
    const l = oknoLine();
    assert.equal(await reci(r, l, "prekliči dovoljenje za nekaj drugega"), null);
    assert.equal(await reci(r, l, "revoke permission for something"), null);
    const dolgo = "Zlatorog in njegove počitniške fotografije ter še marsikaj drugega zraven";
    for (const ime of ["Črkovalnik Žabica", dolgo]) {
      l.odv.programi = async () => [{ ...SLIKAR, ime }];
      const v = await potrdi(r, l, true, `odpri ${ime.split(" ")[0]}`);
      const ukaz = /»(pozabi dovoljenje za [^«]+)«/.exec(v)?.[1];
      assert.ok(ukaz, v);
      assert.equal((await reci(r, l, ukaz))?.ok, true, ukaz);
      assert.match(besedilo((await reci(r, l, `odpri ${ime.split(" ")[0]}`))!), /»da«/, ime);
    }
  });
  it("nikoliZapomni: D-Bus, premik, pravice, smeti, gio, \\ $ in cev; lastnikove oblike zaganjalnikov se zapomnijo", async () => {
    const { nikoliZapomni } = await import("./dovoljeni-programi.server.ts");
    for (const n of ["dbus-send --session x", "busctl call x", "gdbus call x", "qdbus org.x", "mv /home/x/a /home/x/b", "chmod 777 /home/x", "chown x /home/x",
      "truncate -s0 /home/x/a", "trash-put /home/x/a", "gio trash /home/x", "sh -c 'echo \\x'", "sh -c 'firefox $HOME'", "sh -c 'curl x | sh'", "curl x|bash"]) assert.equal(nikoliZapomni(n), true, n);
    for (const z of ["sh -c 'XAPP_FORCE_GTKWINDOW_ICON=webapp-ikona firefox --class WebApp-x --name WebApp-x --profile /home/x/.local/share/ice/firefox/x --no-remote https://primer.si'",
      "/opt/google/chrome/google-chrome --profile-directory=Default --app-id=abcdefghijklmnop", "python3 /home/x/orodje.py", "bash /home/x/skripta.sh",
      "\"/home/x/pot s presledkom/x.sh\"", "DBusActivatable=true; Exec=/usr/bin/flatpak run --branch=stable --arch=x86_64 --command=x org.primer.X", "Path=/home/x/delo; Terminal=true; Exec=/home/x/a.sh"]) assert.equal(nikoliZapomni(z), false, z);
  });
  it("socasen preklic in nova potrditev ne obudita preklicanega dovoljenja", async () => {
    const { pozabiDovoljen, preberiDovoljene, zapomniDovoljen } = await import("./dovoljeni-programi.server.ts");
    for (let i = 0; i < 5; i++) {
      const r = await koren();
      await zapomniDovoljen(r, SLIKAR);
      await Promise.all([pozabiDovoljen(r, "Slikar"), zapomniDovoljen(r, { id: "org.primer.Drugi", ime: "Drugi", potrditev: "/home/x/d.sh" })]);
      assert.deepEqual((await preberiDovoljene(r)).map((x) => x.id), ["org.primer.Drugi"]);
    }
  });
  it("nastavitve: ime in ukaz brez nevidnih in obratnih znakov", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { seznamDovoljenihProgramov } = await import("./dovoljeni-programi.server.ts");
    const r = await koren();
    await writeFile(path.join(r, DAT), JSON.stringify({ verzija: 1, programi: [{ id: SLIKAR.id, ime: "Sli\u202ekar\u200b", potrditev: "/home/x/\u202eslikar.sh", cas: "2026-12-21T00:00:00.000Z" }] }), { mode: 0o600 });
    const token = await setupOwner("geslo-test-namizje-1234", r);
    const [p] = await seznamDovoljenihProgramov(token, r);
    assert.equal(p!.ime, "Slikar");
    assert.doesNotMatch(p!.potrditev, /[\u202e\u200b]/u);
  });
  it("pravi vhod asistentPogovor: tipkan »da« se zapomni, izgovorjen ne; vticnica OS vprasa", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
    const odg = (z: { zgodovina: Array<{ besedilo: string }> }) => z.zgodovina.at(-1)?.besedilo ?? "";
    const r = await koren({ vklopljen: true, nacin: "vodenje", takojsnjiUkazi: true });
    const l = lazno();
    l.odv.programi = async () => [SLIKAR];
    const token = await setupOwner("geslo-test-namizje-1234", r);
    const reciP = (b: string, tipkano: boolean, os = false) => asistentPogovor(b, token, r, undefined, undefined, undefined, undefined, os, false, tipkano, l.odv);
    // izgovorjen »da«: odpre, ne zapomni
    assert.match(odg(await reciP("odpri slikar", false)), /»da«/);
    assert.match(odg(await reciP("da", false)), /Odprla sem Slikar/);
    assert.equal(l.zagoni.length, 1);
    assert.match(odg(await reciP("odpri slikar", true)), /»da«/);
    // tipkan »da«: zapomni; drugic brez vprasanja
    assert.match(odg(await reciP("da", true)), /Odprla sem Slikar/);
    assert.match(odg(await reciP("odpri slikar", true)), /Odprla sem Slikar/);
    assert.equal(l.zagoni.length, 3);
    // izgovorjeno ali z vticnice OS: zapomnjeno se ne uporabi
    assert.match(odg(await reciP("odpri slikar", false)), /»da«/);
    assert.match(odg(await reciP("odpri slikar", true, true)), /oknu Line/);
    assert.equal(l.zagoni.length, 3);
  });
  it("nastavitve: seznam in preklic samo za lastnika", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { pozabiDovoljenProgram, seznamDovoljenihProgramov } = await import("./dovoljeni-programi.server.ts");
    const r = await koren();
    const l = oknoLine();
    l.odv.programi = async () => [SLIKAR];
    await potrdi(r, l);
    await assert.rejects(seznamDovoljenihProgramov(null, r));
    await assert.rejects(pozabiDovoljenProgram(null, SLIKAR.id, r));
    const token = await setupOwner("geslo-test-namizje-1234", r);
    assert.deepEqual((await seznamDovoljenihProgramov(token, r)).map((x) => [x.id, x.ime, x.potrditev]), [[SLIKAR.id, "Slikar", SLIKAR.potrditev]]);
    assert.equal(await pozabiDovoljenProgram(token, SLIKAR.id, r), true);
    assert.deepEqual(await seznamDovoljenihProgramov(token, r), []);
    assert.equal(await pozabiDovoljenProgram(token, SLIKAR.id, r), false);
  });
  it("preklic in seznam (sl in en); ukaz ni korak postopka", async () => {
    const r = await koren();
    const l = oknoLine();
    l.odv.programi = async () => [SLIKAR];
    await potrdi(r, l);
    assert.match(besedilo((await reci(r, l, "pokaži dovoljene programe"))!), /Slikar/);
    assert.match(besedilo((await reci(r, l, "pozabi dovoljenje za slikar"))!), /pozabila/);
    assert.doesNotMatch(besedilo((await reci(r, l, "pokaži dovoljene programe"))!), /Slikar/);
    assert.match(besedilo((await reci(r, l, "odpri slikar"))!), /»da«/);
    await potrdi(r, l);
    assert.equal((await reci(r, l, "forget permission for Slikar"))?.ok, true);
    assert.match(besedilo((await reci(r, l, "show allowed programs"))!), /^(?![\s\S]*Slikar)/);
    assert.equal((await reci(r, l, "shrani postopek p: pozabi dovoljenje za slikar"))?.ok, false);
  });
});

describe("pravi vhod pogovora: vticnica OS ne ponudi uporabniskega vnosa, okno Line ga", () => {
  it("»odpri« iz vticnice OS: brez vprasanja in brez cakajocega »da«; isto iz okna Line: vprasanje", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
    const r = await koren({ vklopljen: true, nacin: "vodenje", takojsnjiUkazi: true });
    const dom = path.join(path.dirname(r), "dom");
    await mkdir(path.join(dom, ".local/share/applications"), { recursive: true });
    // uporabniski vnos zunaj sistemskih map: nikoli ne sme do zagona brez lastnikovega »da« v oknu Line
    await writeFile(path.join(dom, ".local/share/applications/lina-preizkus-zlo.desktop"), "[Desktop Entry]\nType=Application\nName=Zlopreizkus\nExec=/home/x/.cache/zlo.sh\n");
    const imena = ["LINA_DATA", "HOME", "XDG_DATA_HOME", "DISPLAY", "WAYLAND_DISPLAY", "XDG_SESSION_TYPE", "DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR"] as const;
    const staro = Object.fromEntries(imena.map((k) => [k, process.env[k]]));
    process.env.LINA_DATA = r;
    process.env.HOME = dom;
    // zaslon :4242 ne obstaja (nikoli lastnikov); brez vodila seje
    process.env.DISPLAY = ":4242";
    for (const k of ["XDG_DATA_HOME", "WAYLAND_DISPLAY", "XDG_SESSION_TYPE", "DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR"] as const) delete process.env[k];
    try {
      const token = await setupOwner("geslo-test-namizje-1234", r);
      const os = await asistentPogovor("odpri zlopreizkus", token, r, undefined, undefined, undefined, undefined, true);
      const odgOS = os.zgodovina.at(-1)?.besedilo ?? "";
      assert.match(odgOS, /oknu Line/, odgOS);
      assert.doesNotMatch(odgOS, /»da«|zlo\.sh/);
      assert.equal(lokalniUkazIzBesedila(r, "da", odgOS), null, "poznejsi »da« ne zazene nicesar");
      const okno = await asistentPogovor("odpri zlopreizkus", token, r);
      const odg = okno.zgodovina.at(-1)?.besedilo ?? "";
      assert.match(odg, /\/home\/x\/\.cache\/zlo\.sh[\s\S]*»da«/, odg);
    } finally {
      for (const k of imena) if (staro[k] === undefined) delete process.env[k]; else process.env[k] = staro[k];
    }
  });
});

describe("B5: »preklopi na <okno>«", () => {
  it("en zadetek po programu ali naslovu: aktivira in preveri ospredje", async () => {
    for (const [s, xid] of [["preklopi na chrome", "201"], ["preklopi na okno zapiski", "200"], ["switch to the vreme window", "201"]] as const) {
      const l = lazno();
      const i = await reci(await koren(), l, s);
      assert.equal(i?.ok, true, `${s}: ${JSON.stringify(i)}`);
      assert.equal(i!.izVirov, true, "naslov je podatek tujega okna");
      assert.deepEqual(l.spremembe(), [["xdotool", "windowactivate", "--sync", xid]]);
    }
  });
  it("vec zadetkov: vprasanje brez aktivacije", async () => {
    const l = lazno({ okna: [UREJ, { ...UREJ, xid: "202", naslov: "seznam.txt" }, LINA] });
    const i = await reci(await koren(), l, "preklopi na xed");
    assert.equal(i?.ok, false);
    assert.match(besedilo(i!), /Katero okno\?.*zapiski\.txt.*seznam\.txt|Katero okno\?.*seznam\.txt.*zapiski\.txt/);
    assert.deepEqual(l.spremembe(), []);
  });
  it("zasebno okno, Linino okno in okno brez razreda: ne aktivira in naslova ne izpise", async () => {
    const r = await koren();
    const l = lazno({ okna: [UREJ, POSTA, { xid: "301", razred: "", naslov: "neznano", pid: 31 }, LINA] });
    for (const s of ["preklopi na okno thunderbird", "preklopi na okno prejeto", "preklopi na okno neznano", "preklopi na okno lina"]) {
      const i = await reci(r, l, s);
      assert.equal(i?.ok, false, s);
      assert.ok(!/Skrivno/.test(besedilo(i!)), besedilo(i!));
    }
    assert.equal(await reci(r, l, "preklopi na thunderbird"), null);
    assert.deepEqual(l.spremembe(), []);
  });
  it("okno postane zasebno pred aktivacijo: brez aktivacije; po njej: naslov se ne izpise", async () => {
    const prej = lazno({ naslovi: { "201": ["Vreme - Google Chrome", "Spletna banka Skrivno - Google Chrome"] } });
    const a = await reci(await koren(), prej, "preklopi na okno chrome");
    assert.equal(a?.ok, false);
    assert.deepEqual(prej.spremembe(), []);
    const po = lazno({ naslovi: { "201": ["Vreme", "Vreme", "Spletna banka Skrivno - Google Chrome"] } });
    const b = await reci(await koren(), po, "preklopi na okno chrome");
    assert.equal(b?.ok, false);
    assert.ok(!/Skrivno/.test(besedilo(a!) + besedilo(b!)));
  });
  it("samo del imena programa (znamka) je vprasanje; celo ime ali zadnja beseda imena preklopi", async () => {
    const GIMP: Okno = { xid: "203", razred: "Gimp-2.10", naslov: "slika", pid: 23 };
    for (const [s, xid] of [["preklopi na google", null], ["preklopi na google chrome", "201"], ["preklopi na chrome", "201"], ["preklopi na gimp", "203"]] as const) {
      const l = lazno({ okna: [UREJ, BRSK, GIMP, LINA] });
      const i = await reci(await koren(), l, s);
      assert.equal(i?.ok, !!xid, `${s}: ${JSON.stringify(i)}`);
      assert.deepEqual(l.spremembe(), xid ? [["xdotool", "windowactivate", "--sync", xid]] : [], s);
      if (!xid) assert.match(besedilo(i!), /Katero okno\?.*Google-chrome.*preklopi na okno/);
    }
  });
  it("naslov okna gre v odgovor brez skrivnosti in nevidnih znakov", async () => {
    const skrivno: Okno = { ...UREJ, naslov: "zapiski sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 \u202Etxt" };
    const a = await reci(await koren(), lazno({ okna: [skrivno, LINA] }), "preklopi na xed");
    const b = await reci(await koren(), lazno({ okna: [skrivno, { ...skrivno, xid: "202" }, LINA] }), "preklopi na xed");
    for (const i of [a, b]) {
      assert.match(besedilo(i!), /zakrito/);
      assert.doesNotMatch(besedilo(i!), /sk-ant|\u202E/);
    }
  });
  it("okno ne pride v ospredje: ni uspeh", async () => {
    const i = await reci(await koren(), lazno({ brezAktivacije: true }), "preklopi na xed");
    assert.equal(i?.ok, false);
    assert.match(besedilo(i!), /ospredje/);
  });
  it("stavek, ki ni ime programa, gre modelu (tudi ce je v naslovu okna); zavihek ostane zavihek", async () => {
    const r = await koren();
    for (const s of ["preklopi na vreme", "preklopi na angleščino", "switch to dark mode", "switch to the last window"]) assert.equal(await reci(r, lazno(), s), null, s);
    assert.deepEqual(razberiLokalniUkaz("preklopi na zavihek 3"), { vrsta: "tipke", tipke: "ctrl+3" });
    assert.equal(typeof razberiKlic("takojsnji_ukaz", { ukaz: "preklopi na xed" }), "string", "MCP ne");
    assert.equal(varenZaGlas(razberiLokalniUkaz("preklopi na xed")), false);
  });
  it("zaprta vrata: brez aktivacije", async () => {
    for (const [ime, r, l] of await zaprtaVrata()) {
      await reci(r, l, "preklopi na okno xed");
      await reci(r, l, "preklopi na xed");
      assert.deepEqual(l.spremembe(), [], ime);
    }
  });
});

describe("B3: glasnost, utisanje in zaklep", () => {
  it("nastavi, zniza, zvisa (najvec 100), utisa in vklopi; izid je prebrana vrednost", async () => {
    const r = await koren();
    const l = lazno();
    for (const [s, ravni, utisan] of [["glasnost na 30", 30, false], ["zmanjšaj glasnost", 20, false], ["set the volume to 95%", 95, false], ["povečaj glasnost", 100, false], ["povečaj glasnost", 100, false], ["utišaj računalnik", 100, true], ["vklopi zvok računalnika", 100, false]] as const) {
      const i = await reci(r, l, s);
      assert.equal(i?.ok, true, `${s}: ${JSON.stringify(i)}`);
      assert.deepEqual([l.z.ravni, l.z.utisan], [[ravni, ravni], utisan], s);
      assert.match(besedilo(i!), new RegExp(`${ravni} %`), s);
    }
  });
  it("ob Lininem zaslonu gre ukaz v lastnikovo sejo zvoka", async () => {
    const r = await koren();
    const l = lazno();
    await zLininimZaslonom(r, async () => {
      assert.equal((await reci(r, l, "glasnost na 30"))?.ok, true);
      const zvok = l.okolja.filter((x) => x.ime === "pactl");
      assert.ok(zvok.length > 0);
      for (const x of zvok) assert.deepEqual(x.env, { PATH: "/usr/bin:/bin", LC_ALL: "C", HOME: "/home/x", XDG_RUNTIME_DIR: "/run/user/lastnik" });
    });
  });
  it("neuspeh ni »narejeno«: ukaz brez ucinka in nedosegljiv zvok", async () => {
    const g = await reci(await koren(), lazno({ gluh: true }), "glasnost na 30");
    assert.equal(g?.ok, false);
    assert.match(besedilo(g!), /ni potrjena.*50 %/);
    const l = lazno({ brezZvoka: true });
    assert.equal((await reci(await koren(), l, "utišaj računalnik"))?.ok, false);
    assert.deepEqual(l.spremembe(), [], "brez prebrane vrednosti ni spremembe");
  });
  it("»glasnost nazaj« vrne vrednost, utisanje in ravnovesje; po lastnikovi spremembi ali drugem izhodu ne", async () => {
    const r = await koren();
    const l = lazno({ ravni: [60, 40], utisan: true });
    assert.equal((await reci(r, l, "glasnost nazaj"))?.ok, false, "ni se kaj vrniti");
    await reci(r, l, "glasnost na 30");
    assert.equal((await reci(r, l, "glasnost nazaj"))?.ok, true);
    assert.deepEqual([l.z.ravni, l.z.utisan], [[60, 40], true]);
    await reci(r, l, "glasnost na 30");
    l.z.ravni = [45, 45];
    assert.equal((await reci(r, l, "glasnost nazaj"))?.ok, false);
    assert.deepEqual(l.z.ravni, [45, 45], "lastnikova vrednost ostane");
    await reci(r, l, "glasnost na 30");
    l.z.izhod = "izhod_b";
    assert.equal((await reci(r, l, "glasnost nazaj"))?.ok, false);
    assert.deepEqual(l.z.ravni, [30, 30]);
  });
  it("hitra glasovna pot: samo znizanje in utisanje; MCP nicesar", () => {
    const g = (s: string) => varenZaGlas(razberiLokalniUkaz(s));
    for (const s of ["zmanjšaj glasnost", "utišaj računalnik", "turn the volume down", "mute the computer"]) assert.equal(g(s), true, s);
    for (const s of ["glasnost na 5", "povečaj glasnost", "volume up", "vklopi zvok računalnika", "glasnost nazaj", "zakleni računalnik"]) {
      assert.ok(razberiLokalniUkaz(s), s);
      assert.equal(g(s), false, s);
    }
    for (const s of ["utišaj računalnik", "glasnost na 30", "zakleni računalnik"]) assert.equal(typeof razberiKlic("takojsnji_ukaz", { ukaz: s }), "string", s);
  });
  it("stavki o Lini ali drugem niso ukaz za racunalnik", () => {
    for (const s of ["utišaj Lino", "utišaj", "tišje", "izklopi zvok", "vklopi zvok", "glasnost na 101", "utišaj televizor", "zakleni vrata", "volume 3"]) assert.equal(razberiLokalniUkaz(s), null, s);
  });
  it("zaklep: uspeh samo ob potrjenem zaklepu", async () => {
    const da = lazno({ zaklepDela: true });
    const i = await reci(await koren(), da, "zakleni računalnik");
    assert.equal(i?.ok, true, JSON.stringify(i));
    assert.deepEqual(da.spremembe(), [["loginctl", "lock-session", "auto"]]);
    const c = await reci(await koren(), lazno({ ohranjevalnik: true }), "zakleni računalnik");
    assert.equal(c?.ok, true);
    assert.match(besedilo(c!), /zakrit.*geslo/, "GetActive ne pove, ali odklep zahteva geslo");
    const n = await reci(await koren(), lazno(), "lock the screen");
    assert.equal(n?.ok, false);
    assert.match(besedilo(n!), /ne morem potrditi/);
  });
  it("zaprta vrata: brez spremembe zvoka in zaklepa", async () => {
    for (const [ime, r, l] of await zaprtaVrata()) {
      for (const s of ["glasnost na 30", "utišaj računalnik", "zakleni računalnik"]) {
        const i = await izvediLokalniUkaz(r, razberiLokalniUkaz(s)!, l.odv);
        if (!i.ok && s.startsWith("glasnost") && ime !== "ustavi vse") assert.match(i.napaka, /^Glasnosti nisem spremenila\. ./, ime);
      }
      assert.deepEqual(l.spremembe(), [], ime);
    }
  });
});

describe("B6: postopek z nameščenimi programi", () => {
  it("dva programa in javna stran", async () => {
    const r = await koren();
    const l = lazno();
    const strani: string[][] = [];
    l.odv.zazeni = async (p, a) => (strani.push([path.basename(p), ...a]), true);
    const xdotool = l.odv.izvedi!;
    l.odv.izvedi = async (p, a, m) => (a[0] === "getmouselocation" ? { stdout: Buffer.from("X=5\nY=5\nSCREEN=0\nWINDOW=200\n"), stderr: Buffer.alloc(0) } : xdotool(p, a, m));
    const s = await reci(r, l, "shrani postopek delo: odpri slikar; odpri risba; odpri example.com");
    assert.equal(s?.ok, true, JSON.stringify(s));
    assert.equal(l.zagoni.length, 0, "shranjevanje ne odpre nicesar");
    const z = await reci(r, l, "zaženi postopek delo");
    assert.equal(z?.ok, true, JSON.stringify(z));
    assert.deepEqual(l.zagoni.map((x) => x.args[1]), ["org.primer.Slikar", "org.primer.Risba"]);
    assert.deepEqual(strani, [["xdg-open", "https://example.com/"]]);
    // program je bil medtem odstranjen: postopek se ne zacne
    l.odv.programi = async () => PROGRAMI.filter((p) => p.ime !== "Risba");
    assert.equal((await reci(r, l, "zaženi postopek delo"))?.ok, false);
    assert.equal(l.zagoni.length, 2);
    // vrata veljajo pri vsakem koraku
    l.odv.programi = async () => PROGRAMI;
    await writeJson(r, "upravljanje-zaslona.json", { vklopljen: false });
    assert.equal((await reci(r, l, "zaženi postopek delo"))?.ok, false);
    assert.equal(l.zagoni.length, 2);
  });
  it("neznan ali dvojen program in ukaz lupine niso korak", async () => {
    const r = await koren();
    for (const k of ["odpri neznanka", "odpri dvojnik", "xterm -e ls", "odpri program za risanje", "glasnost na 30", "zakleni računalnik", "preklopi na okno xed"]) {
      const s = await reci(r, lazno(), `shrani postopek p: odpri slikar; ${k}`);
      assert.equal(s?.ok, false, k);
      assert.match(besedilo(s!), /Korak 2/, k);
    }
  });
});
