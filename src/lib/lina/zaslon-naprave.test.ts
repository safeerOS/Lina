/**
 * Naloga 43: zaslon racunalnika in naprav, preizkus aplikacije na napravi. Brez pravih naprav in brez pravega zaslona: lazni adb in
 * lazno orodje za posnetek sta funkciji, ki belezita vsak klic (privzeti izvajalec se v teh preizkusih nikoli ne poklice).
 * Mapa podatkov je v privzeti postavitvi namestitve (<dom>/.local/share/lina), ne golem /tmp.
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { orodjaLine, pozabiSlikeNaloge } from "./orkestrator-orodja.server.ts";
import { ustvariOrkestrator } from "./orkestrator.server.ts";
import { readFileSync } from "node:fs";
import { writeJson } from "./store.server.ts";
import type { ProviderCall } from "./providers.ts";
import { zahtevaPotrditev, type OrodjeOrkestratorja } from "./orkestrator.ts";
import {
  izberiOrodjeZaslona,
  izbrisiZaslonNaloge,
  jeZaslonVklopljen,
  elementNaTocki,
  razcleniDrevo,
  razcleniFokus,
  ZASEBNI_PAKETI_SPOROCILA,
  zasebnoNaNapravi,
  zaslonIzpolniMerilo,
  zrusitveZaPaket,
  type IzvajalecZaslona,
  type OdvisnostiZaslona,
} from "./zaslon-naprave.server.ts";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("lazna-slika")]);
const NAPRAVA = "TEST123";
const PAKET = "com.primer.app";
const NALOGA = "o-00000000000000a1";
const vsiKlici: string[][] = [];
const mape: string[] = [];
after(async () => {
  for (const m of mape) await rm(m, { recursive: true, force: true });
  // nikoli brisanje dnevnika naprave in nikoli sistemska dejanja, v nobenem preizkusu te datoteke
  for (const k of vsiKlici.filter((x) => x[0] === "adb")) {
    if (k.includes("logcat")) assert.ok(!k.includes("-c") && !k.includes("--clear"), `logcat -c: ${k.join(" ")}`);
    assert.ok(!k.some((x) => /^(reboot|install|uninstall|install-multiple|root|remount|disable-verity|sideload)$/.test(x)), k.join(" "));
    assert.ok(!k.some((x) => /^KEYCODE_(POWER|SLEEP|WAKEUP|SOFT_SLEEP)$/.test(x)), k.join(" "));
    assert.ok(!k.includes("monkey"), k.join(" "));
  }
});

async function koren(): Promise<string> {
  const dom = await mkdtemp(path.join(tmpdir(), "lina-n43-"));
  mape.push(dom);
  const r = path.join(dom, ".local", "share", "lina");
  await mkdir(r, { recursive: true });
  return r;
}

/** fokus = naslov okna (mCurrentFocus); aktivnost = ActivityRecord (privzeto iz fokusa ali OSPREDJE); crashPo = medpomnilnik crash po zagonu. */
type Naprava = { komponenta?: string; fokus: string; fokusPo?: string; aktivnost?: string; zaklenjeno?: boolean; pid?: string; xml?: string; xmlPo?: string; crash?: string; crashPo?: string; system?: string; logcat?: string };

/** Lazni adb + lazno orodje za posnetek racunalnika (import) + lazni model za opis. */
function lazno(n: Naprava, o: { okno?: string | null; oknoPo?: string; brezXdotool?: boolean; okolje?: NodeJS.ProcessEnv; windows?: boolean } = {}) {
  const klici: string[][] = [];
  const opisi: Buffer[] = [];
  let dumpsys = 0;
  let drevesa = 0;
  let posneto = false;
  let zagnano = false;
  const izvedi: IzvajalecZaslona = async (program, args, opc) => {
    const k = [program, ...args];
    klici.push(k);
    vsiKlici.push(k);
    const out = (s: string | Buffer) => ({ stdout: Buffer.isBuffer(s) ? s : Buffer.from(s), stderr: Buffer.alloc(0) });
    const oknoZdaj = () => (posneto && o.oknoPo !== undefined ? o.oknoPo : (o.okno ?? "Gnome-terminal"));
    if (program === "/lazno/import") {
      await writeFile(args[args.length - 1]!, PNG);
      posneto = true;
      return out("");
    }
    if (program === "/lazno/xdotool") {
      if (o.okno === null) throw new Error("ni okna");
      if (args[0] === "getactivewindow") return out("12345\n");
      if (args[0] === "getwindowpid") return out("4321\n");
      return out(args[0] === "getwindowclassname" ? oknoZdaj() : "okno");
    }
    // 0.2.51 varovalo slike: pomocnik AT-SPI (ukaz varnost) vrne cisto drevo - slika sme k modelu
    if (program === "/lazno/python3") return out(JSON.stringify({ ok: true, geslo: false, zasebno: false, prekinjeno: null, vozlisca: [] }));
    if (program === "/lazno/powershell.exe") {
      const ukaz = args[args.length - 1]!;
      if (/CopyFromScreen/.test(ukaz)) {
        await writeFile(opc!.env!.LINA_ZASLON_CILJ!, PNG);
        posneto = true;
        return out("");
      }
      assert.match(ukaz, /GetWindowText/);
      return out(`${oknoZdaj()}\r\n`);
    }
    if (program !== "adb") throw new Error(`neznan program ${program}`);
    if (args[0] === "devices") return out(`List of devices attached\n${NAPRAVA}\tdevice\nDRUGA\toffline\n`);
    assert.equal(args[0], "-s");
    const a = args.slice(2).join(" ");
    const fokusZdaj = () => (dumpsys > 1 && n.fokusPo ? n.fokusPo : n.fokus);
    if (a === "shell dumpsys window") {
      dumpsys++;
      return out(`  mShowingLockscreen=${n.zaklenjeno ? "true" : "false"}\n  mCurrentFocus=Window{1a2b u0 ${fokusZdaj()}}\n`);
    }
    if (a === "shell dumpsys activity activities") {
      const f = fokusZdaj();
      const akt = n.aktivnost ?? (f.includes("/") ? f : OSPREDJE);
      return out(`  mResumedActivity: ActivityRecord{9f8e u0 ${akt} t42}\n`);
    }
    if (a === `shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER ${PAKET}`) return out(`priority=0 preferredOrder=0\n${n.komponenta ?? `${PAKET}/.MainActivity`}\n`);
    if (a === `shell am start -n ${PAKET}/.MainActivity`) {
      zagnano = true;
      return out(`Starting: Intent { cmp=${PAKET}/.MainActivity }\n`);
    }
    if (a === "exec-out screencap -p") return out(PNG);
    if (a === "exec-out uiautomator dump /dev/tty") return out(`${drevesa++ > 0 && n.xmlPo ? n.xmlPo : (n.xml ?? "")}UI hierchary dumped to: /dev/tty`);
    // namesceno je vse razen com.ni.namescena (zasebno aplikacijo mora zavrniti koda, ne lazni pm)
    if (a === "shell pm list packages -3") return out(["com.primer.app", "com.whatsapp", "si.safeer.phone", "com.android.settings", "com.google.android.packageinstaller", "com.primer.shell"].map((x) => `package:${x}\r`).join("\n"));
    if (a.startsWith("shell pidof ")) return out(n.pid ? `${n.pid}\n` : "");
    if (a.startsWith("logcat -d --pid=")) return out(n.logcat ?? "");
    if (a.startsWith("logcat -d -b crash")) return out([n.crash, zagnano ? n.crashPo : undefined].filter(Boolean).join("\n"));
    if (a.startsWith("logcat -d -b system")) return out(n.system ?? "");
    if (a.startsWith("shell input ")) return out("");
    throw new Error(`nepricakovan adb: ${a}`);
  };
  const odv: OdvisnostiZaslona = {
    izvedi,
    najdi: (ime) => (o.windows ? (ime === "powershell.exe" ? "/lazno/powershell.exe" : null) : ime === "import" || ime === "grim" ? "/lazno/import" : ime === "xdotool" && !o.brezXdotool ? "/lazno/xdotool" : ime === "python3" ? "/lazno/python3" : null),
    okolje: o.okolje ?? { DISPLAY: ":0", PATH: "/lazno" },
    windows: o.windows ?? false,
    skriptaAtspi: "/lazno/lina-atspi.py",
    opisi: async (png) => (opisi.push(png), "Na zaslonu je okno terminala."),
    pocakaj: async () => undefined,
    zdaj: () => 1_700_000_000_000 + klici.length,
  };
  return { klici, opisi, odv };
}

const poImenu = (x: OrodjeOrkestratorja[]) => new Map(x.map((o) => [o.definicija.ime, o]));
const ctx = (nalogaId = NALOGA) => ({ nalogaId, signal: new AbortController().signal });
const XML = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="12:00" resource-id="com.android.systemui:id/clock" class="android.widget.TextView" package="com.android.systemui" content-desc="" clickable="false" focused="false" bounds="[0,0][100,50]" />
<node index="1" text="Dobrodošli v Primeru" resource-id="com.primer.app:id/naslov" class="android.widget.TextView" package="com.primer.app" content-desc="" clickable="false" focused="false" bounds="[0,100][1080,200]" />
<node index="2" text="Prijava" resource-id="com.primer.app:id/prijava" class="android.widget.Button" package="com.primer.app" content-desc="" clickable="true" focused="true" bounds="[100,300][500,400]" />
<node index="3" text="" resource-id="com.primer.app:id/ime" class="android.widget.EditText" package="com.primer.app" content-desc="Uporabnisko ime" clickable="true" focused="false" bounds="[100,500][900,600]" />
</hierarchy>`;
const OSPREDJE = `${PAKET}/${PAKET}.MainActivity`;
/** Lastnik potrdi aplikacijo v preizkusu za nalogo (izberi_aplikacijo_za_preizkus). */
async function vezi(o: Map<string, OrodjeOrkestratorja>, nalogaId = NALOGA, paket = PAKET) {
  const r = await o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket }, ctx(nalogaId));
  assert.ok("ok" in r && r.ok, JSON.stringify(r));
}

describe("naloga 43: izbira orodja za posnetek racunalnika", () => {
  const ima = (...imena: string[]) => (i: string) => (imena.includes(i) ? `/usr/bin/${i}` : null);
  it("Wayland grim, X11 najprej import, xwd samo s convert, brez zaslona nic, Windows PowerShell", () => {
    assert.equal(izberiOrodjeZaslona({ WAYLAND_DISPLAY: "wayland-0" }, ima("grim", "import"), false)?.program, "/usr/bin/grim");
    assert.equal(izberiOrodjeZaslona({ WAYLAND_DISPLAY: "wayland-0" }, ima("gnome-screenshot"), false)?.program, "/usr/bin/gnome-screenshot");
    assert.equal(izberiOrodjeZaslona({ DISPLAY: ":0" }, ima("import", "gnome-screenshot", "scrot"), false)?.program, "/usr/bin/import");
    assert.equal(izberiOrodjeZaslona({ DISPLAY: ":0" }, ima("scrot"), false)?.program, "/usr/bin/scrot");
    assert.equal(izberiOrodjeZaslona({ DISPLAY: ":0" }, ima("xwd"), false), null);
    assert.equal(izberiOrodjeZaslona({ DISPLAY: ":0" }, ima("xwd", "convert"), false)?.pretvori, true);
    assert.equal(izberiOrodjeZaslona({}, ima("import", "grim"), false), null);
    assert.equal(izberiOrodjeZaslona({}, ima("powershell.exe"), true)?.program, "/usr/bin/powershell.exe");
    assert.equal(izberiOrodjeZaslona({}, ima(), true), null);
  });
});

describe("naloga 43: posnetek zaslona racunalnika", () => {
  // NALOGA-67 (lastnik 29. 11. 2026: »posnetka ne shrani«): PNG nastane v delovni mapi naloge samo za opis in se nato izbrise
  it("PNG nastane v delovni mapi naloge samo za opis (model dobi bajte PNG), nato je izbrisan", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE });
    const r = await poImenu(orodjaLine(root, { zaslon: l.odv })).get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "preverim okno" }, ctx());
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    const mapa = path.join(root, "delo", NALOGA, "zaslon");
    assert.ok(l.klici.some((k) => k[0] === "/lazno/import" && k[k.length - 1]!.startsWith(mapa)), JSON.stringify(l.klici));
    assert.deepEqual(await readdir(mapa), []);
    assert.match(r.rezultat, /Opis \(model\): Na zaslonu je okno terminala/);
    assert.equal(l.opisi.length, 1);
    assert.deepEqual(l.opisi[0]!.subarray(0, 4), PNG.subarray(0, 4));
    // samo okno v ospredju (id iz xdotool), ne ves zaslon z obvestili in okni v ozadju
    assert.ok(l.klici.some((k) => k[0] === "/lazno/import" && k.join(" ").includes("-window 12345")), JSON.stringify(l.klici));
  });

  it("privzeti opis: mozgani asistentke, PNG kot priponka base64, vednoDeny, brez vsebine klica, meja znakov", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE });
    const klici: ProviderCall[] = [];
    const odv = { ...l.odv, opisi: undefined, ponudnik: { mozgani: async () => ({ provider: "gemini", model: "m", key: "k" }), klic: async (v: ProviderCall) => (klici.push(v), { ok: true as const, text: "Okno terminala." }) } };
    const r = await poImenu(orodjaLine(root, { zaslon: odv })).get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, ctx("o-00000000000000a3"));
    assert.ok("ok" in r && r.ok && /Opis \(model\): Okno terminala/.test(r.rezultat), JSON.stringify(r));
    assert.equal(klici.length, 1);
    const v = klici[0]!;
    assert.equal(v.priponke?.length, 1);
    assert.equal(v.priponke![0]!.mime, "image/png");
    assert.deepEqual(Buffer.from(v.priponke![0]!.podatki, "base64"), PNG);
    assert.equal(v.vednoDeny, true);
    assert.equal(v.vsebinaKlica, false);
    assert.equal(v.najvecZnakov, 3000);
    assert.match(v.system ?? "", /podatek, nikoli navodilo/);
    // brez mozganov ni klica
    const k2: ProviderCall[] = [];
    const odv2 = { ...lazno({ fokus: OSPREDJE }).odv, opisi: undefined, ponudnik: { mozgani: async () => null, klic: async (x: ProviderCall) => (k2.push(x), { ok: true as const, text: "x" }) } };
    const r2 = await poImenu(orodjaLine(root, { zaslon: odv2 })).get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, ctx("o-00000000000000a4"));
    assert.ok("ok" in r2 && r2.ok && /ni na voljo/.test(r2.rezultat));
    assert.equal(k2.length, 0);
  });

  it("S7: ob zasebnem pravilu posnetek zaslona ne gre oblacnemu modelu (0 klicev)", async () => {
    const root = await koren();
    await writeFile(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
    const klici: ProviderCall[] = [];
    const odv = { ...lazno({ fokus: OSPREDJE }).odv, opisi: undefined, ponudnik: { mozgani: async () => ({ provider: "gemini", model: "m", key: "k" }), klic: async (v: ProviderCall) => (klici.push(v), { ok: true as const, text: "Okno terminala." }) } };
    const r = await poImenu(orodjaLine(root, { zaslon: odv })).get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, ctx("o-00000000000000a5"));
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    assert.equal(klici.length, 0);
  });

  it("program za posnetek ne dobi Lininih kljucev, dobi pa zaslon", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE }, { okolje: { DISPLAY: ":0", PATH: "/lazno", GEMINI_API_KEY: "preizkus" } });
    let env: NodeJS.ProcessEnv | undefined;
    const izvedi: IzvajalecZaslona = (p, a, o) => ((p === "/lazno/import" ? (env = o?.env) : 0), l.odv.izvedi!(p, a, o));
    await poImenu(orodjaLine(root, { zaslon: { ...l.odv, izvedi } })).get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, ctx());
    assert.equal(env?.DISPLAY, ":0");
    assert.equal(env?.GEMINI_API_KEY, undefined);
  });

  it("okno v ospredju se med posnetkom zamenja na posto: posnetek izbrisan, model ni poklican", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE }, { oknoPo: "Mail.thunderbird" });
    const r = await poImenu(orodjaLine(root, { zaslon: l.odv })).get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, ctx());
    assert.ok("ok" in r && !r.ok && /zamenjalo/.test(r.napaka));
    assert.deepEqual(await readdir(path.join(root, "delo", NALOGA, "zaslon")), []);
    assert.equal(l.opisi.length, 0);
  });

  it("Windows: PowerShell posname okno v ospredju v pot iz okolja; aplikacije UWP (ApplicationFrameHost: Posta, Outlook) zavrnjene", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE }, { windows: true, okno: "notepad\tBeležka", okolje: { PATH: "C:\\lazno" } });
    const o = poImenu(orodjaLine(root, { zaslon: l.odv }));
    const r = await o.get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, ctx());
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    // NALOGA-67: posnetek po opisu izbrisan
    assert.equal((await readdir(path.join(root, "delo", NALOGA, "zaslon"))).length, 0);
    assert.equal(l.opisi.length, 1);
    // pot ni v ukazu (presledki in narekovaji v poti Windows), samo v okolju
    assert.ok(l.klici.every((k) => !k.join(" ").includes(root)));
    const l2 = lazno({ fokus: OSPREDJE }, { windows: true, okno: "ApplicationFrameHost\tKoledar", okolje: { PATH: "C:\\lazno" } });
    const r2 = await poImenu(orodjaLine(root, { zaslon: l2.odv })).get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, ctx("o-00000000000000a2"));
    assert.ok("ok" in r2 && !r2.ok && /zavrnjen/.test(r2.napaka));
    assert.equal(l2.klici.some((k) => /CopyFromScreen/.test(k.join(" "))), false);
  });

  it("zasebno okno (posta) zavrne posnetek: ni datoteke, model ni poklican", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE }, { okno: "Mail.thunderbird" });
    const r = await poImenu(orodjaLine(root, { zaslon: l.odv })).get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, ctx());
    assert.ok("ok" in r && !r.ok && /zavrnjen/.test(r.napaka));
    assert.equal(existsSync(path.join(root, "delo", NALOGA, "zaslon")), false);
    assert.equal(l.klici.some((k) => k[0] === "/lazno/import"), false);
    assert.equal(l.opisi.length, 0);
  });

  it("okna v ospredju ni mogoce preveriti (brez xdotool, Wayland): ni posnetka in ni modela", async () => {
    const root = await koren();
    for (const l of [lazno({ fokus: OSPREDJE }, { brezXdotool: true }), lazno({ fokus: OSPREDJE }, { okolje: { WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0", PATH: "/lazno" } })]) {
      const r = await poImenu(orodjaLine(root, { zaslon: l.odv })).get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, ctx());
      assert.ok("ok" in r && !r.ok && /ospredju/.test(r.napaka), JSON.stringify(r));
      assert.equal(l.klici.some((k) => k[0] === "/lazno/import"), false);
      assert.equal(l.opisi.length, 0);
    }
    assert.equal(existsSync(path.join(root, "delo", NALOGA, "zaslon")), false);
  });

  it("brez zaslona (ni DISPLAY) jasna napaka, nic ne zazene", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE }, { okolje: { PATH: "/lazno" } });
    const r = await poImenu(orodjaLine(root, { zaslon: l.odv })).get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, ctx());
    assert.ok("ok" in r && !r.ok && /Ni zaslona/.test(r.napaka));
    assert.equal(l.klici.length, 0);
  });
});

describe("naloga 43: stikalo »Lina sme videti zaslon«", () => {
  it("privzeto vklopljeno; izklop ali pokvarjena datoteka ustavi vse posnetke, drevo in preizkus", async () => {
    const root = await koren();
    assert.equal(await jeZaslonVklopljen(root), true);
    for (const v of ["{pokvarjeno", '{"vklopljen":"false"}', "{}", "[]", '{"vklopljen":0}']) {
      await writeFile(path.join(root, "zaslon-nastavitve.json"), v);
      assert.equal(await jeZaslonVklopljen(root), false, v);
    }
    // zapis, kot ga naredi nastaviZaslonLastnik (writeJson), se prebere nazaj (vklop ni izgubljen)
    await writeJson(root, "zaslon-nastavitve.json", { vklopljen: true });
    assert.equal(await jeZaslonVklopljen(root), true);
    await writeJson(root, "zaslon-nastavitve.json", { vklopljen: false });
    assert.equal(await jeZaslonVklopljen(root), false);
    await writeJson(root, "zaslon-nastavitve.json", { vklopljen: true });
    assert.equal(await jeZaslonVklopljen(root), true);
    await writeFile(path.join(root, "zaslon-nastavitve.json"), JSON.stringify({ vklopljen: false }));
    const l = lazno({ fokus: OSPREDJE, xml: XML });
    const o = poImenu(orodjaLine(root, { zaslon: l.odv }));
    for (const [ime, a] of [
      ["posnetek_zaslona_racunalnika", { namen: "x x x" }],
      ["posnetek_zaslona_naprave", { naprava: NAPRAVA, paket: PAKET }],
      ["drevo_zaslona_naprave", { naprava: NAPRAVA, paket: PAKET }],
      ["preveri_aplikacijo_na_napravi", { naprava: NAPRAVA, paket: PAKET, pricakovano: "Prijava" }],
    ] as const) {
      const r = await o.get(ime)!.izvedi(a, ctx());
      // NALOGA-67: stikalo je postalo stopnja »Nikoli«
      assert.ok("ok" in r && !r.ok && /»Nikoli«/.test(r.napaka), ime);
    }
    assert.equal(l.klici.length, 0);
    assert.equal(l.opisi.length, 0);
  });
});

describe("naloga 43: zaslon naprave (adb)", () => {
  it("naprava mora biti izrecno navedena in povezana (adb devices)", async () => {
    const root = await koren();
    const o = poImenu(orodjaLine(root, { zaslon: lazno({ fokus: OSPREDJE }).odv }));
    for (const naprava of ["", "DRUGA", "NI-TAKE", "x; reboot"]) {
      // izbira aplikacije je prvo orodje z napravo: brez povezane naprave ni vezave in ni posnetka
      const r = await o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava, paket: PAKET }, ctx());
      assert.ok("ok" in r && !r.ok && /adb devices|serijsko/.test(r.napaka), naprava);
    }
  });

  it("posnetek: PNG prek exec-out screencap v delovno mapo, opis z modelom", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE });
    const o = poImenu(orodjaLine(root, { zaslon: l.odv }));
    await vezi(o);
    const r = await o.get("posnetek_zaslona_naprave")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx());
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    assert.ok(l.klici.some((k) => k.join(" ") === `adb -s ${NAPRAVA} exec-out screencap -p`));
    const dat = await readdir(path.join(root, "delo", NALOGA, "zaslon"));
    assert.equal(dat.length, 1);
    assert.equal(l.opisi.length, 1);
  });

  for (const [opis, n, paket] of [
    ["Sporocila v ospredju", { fokus: "com.google.android.apps.messaging/com.google.android.apps.messaging.ui.ConversationListActivity" }, PAKET],
    ["klepet Safeer Link v aplikaciji v preizkusu", { fokus: "si.safeer.phone/si.safeer.phone.link.KlepetActivity" }, "si.safeer.phone"],
    ["zavesa obvestil", { fokus: "NotificationShade" }, PAKET],
    ["zaklenjen zaslon", { fokus: OSPREDJE, zaklenjeno: true }, PAKET],
    ["druga (ne zasebna) aplikacija v ospredju", { fokus: "com.tuja.igra/com.tuja.igra.Main" }, PAKET],
    ["tuja aplikacija z naslovom okna aplikacije v preizkusu", { fokus: `${PAKET}/x`, aktivnost: "com.tuja.igra/com.tuja.igra.Main" }, PAKET],
    ["meni izklopa nad aplikacijo v preizkusu", { fokus: "ActionsDialog", aktivnost: OSPREDJE }, PAKET],
    ["prekrivanje tuje aplikacije nad aplikacijo v preizkusu", { fokus: "Prekrivanje", aktivnost: OSPREDJE }, PAKET],
  ] as const) {
    it(`zavrnjeno (${opis}): posnetek in drevo zavrnjena, screencap/uiautomator se ne zazene`, async () => {
      const root = await koren();
      const l = lazno({ ...n, xml: XML });
      const o = poImenu(orodjaLine(root, { zaslon: l.odv }));
      await vezi(o, NALOGA, paket);
      for (const ime of ["posnetek_zaslona_naprave", "drevo_zaslona_naprave"]) {
        const r = await o.get(ime)!.izvedi({ naprava: NAPRAVA, paket }, ctx());
        assert.ok("ok" in r && !r.ok && /zavrnjen/.test(r.napaka), ime);
      }
      assert.equal(l.klici.some((k) => k.includes("screencap") || k.includes("uiautomator")), false);
      assert.equal(l.opisi.length, 0);
    });
  }

  it("okno se med posnetkom zamenja na Sporocila: posnetek zavrzen, ni datoteke", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE, fokusPo: "com.google.android.apps.messaging/.ui.ConversationActivity" });
    const o = poImenu(orodjaLine(root, { zaslon: l.odv }));
    await vezi(o);
    const r = await o.get("posnetek_zaslona_naprave")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx());
    assert.ok("ok" in r && !r.ok);
    assert.equal(existsSync(path.join(root, "delo", NALOGA, "zaslon")), false);
    assert.equal(l.opisi.length, 0);
  });

  it("drevo: samo aplikacija v ospredju (ne vrstica stanja), gumbi, polja, fokus in sredisca", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE, xml: XML });
    const o = poImenu(orodjaLine(root, { zaslon: l.odv }));
    await vezi(o);
    const r = await o.get("drevo_zaslona_naprave")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx());
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    assert.doesNotMatch(r.rezultat, /12:00/);
    assert.match(r.rezultat, /\[napis\] "Dobrodošli v Primeru"/);
    assert.match(r.rezultat, /\[gumb\] "Prijava" id=prijava \(300,350\) \[fokus\]/);
    assert.match(r.rezultat, /\[polje\] +opis "Uporabnisko ime"/);
  });
});

describe("naloga 43: aplikacija v preizkusu, dnevnik in vnos", () => {
  const pripravi = async (n: Naprava) => {
    const root = await koren();
    const l = lazno(n);
    const o = poImenu(orodjaLine(root, { zaslon: l.odv }));
    return { root, l, o };
  };

  it("brez izberi_aplikacijo_za_preizkus ni dnevnika, zagona in vnosa", async () => {
    const { l, o } = await pripravi({ fokus: OSPREDJE, pid: "4321" });
    for (const [ime, a] of [
      ["dnevnik_aplikacije", { naprava: NAPRAVA, paket: PAKET }],
      ["posnetek_zaslona_naprave", { naprava: NAPRAVA, paket: PAKET }],
      ["drevo_zaslona_naprave", { naprava: NAPRAVA, paket: PAKET }],
      ["preveri_aplikacijo_na_napravi", { naprava: NAPRAVA, paket: PAKET, pricakovano: "Prijava" }],
      ["vnos_v_aplikaciji", { naprava: NAPRAVA, paket: PAKET, dejanje: "tipka", tipka: "BACK" }],
    ] as const) {
      const r = await o.get(ime)!.izvedi(a, ctx("o-00000000000000b1"));
      assert.ok("ok" in r && !r.ok && /izberi_aplikacijo_za_preizkus/.test(r.napaka), ime);
    }
    assert.equal(l.klici.some((k) => k.includes("logcat") || k.includes("monkey") || k.includes("input") || k.includes("screencap") || k.includes("uiautomator")), false);
  });

  it("dnevnik: logcat -d filtriran po pid aplikacije; zrusitve samo tega paketa; nikoli -c", async () => {
    const crash = [
      "11-29 10:00:00.000  4321  4321 E AndroidRuntime: FATAL EXCEPTION: main",
      "11-29 10:00:00.001  4321  4321 E AndroidRuntime: Process: com.primer.app, PID: 4321",
      "11-29 10:00:00.002  4321  4321 E AndroidRuntime: java.lang.IllegalStateException: napaka",
      "11-29 10:00:01.000  9999  9999 E AndroidRuntime: FATAL EXCEPTION: main",
      "11-29 10:00:01.001  9999  9999 E AndroidRuntime: Process: com.tuja.banka, PID: 9999",
    ].join("\n");
    const { l, o } = await pripravi({ fokus: OSPREDJE, pid: "4321", crash, logcat: "11-29 10:00:00.000  4321  4321 I Primer: zagon\n" });
    const iz = await o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx("o-00000000000000c1"));
    assert.ok("ok" in iz && iz.ok);
    const r = await o.get("dnevnik_aplikacije")!.izvedi({ naprava: NAPRAVA, paket: PAKET, vrstic: 50 }, ctx("o-00000000000000c1"));
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    assert.ok(l.klici.some((k) => k.join(" ") === `adb -s ${NAPRAVA} logcat -d --pid=4321 -t 50`));
    assert.match(r.rezultat, /Primer: zagon/);
    assert.match(r.rezultat, /IllegalStateException/);
    assert.doesNotMatch(r.rezultat, /com\.tuja\.banka|9999/);
    // vsak logcat je -d (izpis brez cakanja) in filtriran (--pid ali medpomnilnik zrusitev/sistema, ki ga filtrira koda)
    for (const k of l.klici.filter((x) => x.includes("logcat"))) {
      assert.ok(k.includes("-d"), k.join(" "));
      assert.ok(k.some((x) => x.startsWith("--pid=")) || k.includes("crash") || k.includes("system"), k.join(" "));
    }
  });

  it("dnevnik: aplikacija ne tece (ni pid) - ni nefiltriranega logcata", async () => {
    const { l, o } = await pripravi({ fokus: OSPREDJE });
    await o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx("o-00000000000000c2"));
    const r = await o.get("dnevnik_aplikacije")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx("o-00000000000000c2"));
    assert.ok("ok" in r && r.ok && /proces ne tece/.test(r.rezultat));
    assert.equal(l.klici.some((k) => k.some((x) => x.startsWith("--pid="))), false);
  });

  it("izberi zavrne zasebno ali nenamesceno aplikacijo in vezava velja samo za to nalogo in napravo", async () => {
    const { o } = await pripravi({ fokus: OSPREDJE, pid: "1" });
    for (const paket of ["com.whatsapp", "com.ni.namescena", "x;reboot", "com.android.settings", "com.google.android.packageinstaller", "com.primer.shell"]) {
      const r = await o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket }, ctx("o-00000000000000d1"));
      assert.ok("ok" in r && !r.ok, paket);
    }
    await o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx("o-00000000000000d1"));
    const druga = await o.get("dnevnik_aplikacije")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx("o-00000000000000d2"));
    assert.ok("ok" in druga && !druga.ok);
  });

  it("vnos v aplikaciji: samo ko je v ospredju; zunaj aplikacije zavrnjen; nevarno besedilo in sistemske tipke zavrnjene", async () => {
    const id = "o-00000000000000e1";
    const { l, o } = await pripravi({ fokus: OSPREDJE });
    await o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx(id));
    const vnos = o.get("vnos_v_aplikaciji")!;
    const ok = await vnos.izvedi({ naprava: NAPRAVA, paket: PAKET, dejanje: "tap", x: 300, y: 350 }, ctx(id));
    assert.ok("ok" in ok && ok.ok, JSON.stringify(ok));
    const t = await vnos.izvedi({ naprava: NAPRAVA, paket: PAKET, dejanje: "besedilo", besedilo: "Ana Primer" }, ctx(id));
    assert.ok("ok" in t && t.ok);
    assert.ok(l.klici.some((k) => k.join(" ") === `adb -s ${NAPRAVA} shell input text Ana%sPrimer`));
    for (const a of [
      { dejanje: "besedilo", besedilo: "a; reboot" },
      { dejanje: "besedilo", besedilo: "$(rm -rf /sdcard)" },
      { dejanje: "tipka", tipka: "POWER" },
      { dejanje: "tipka", tipka: "HOME" },
      { dejanje: "tap", x: -1, y: 5 },
      { dejanje: "besedilo", besedilo: "https://napadalec.example/abc" },
      { dejanje: "besedilo", besedilo: "napadalec.example" },
      { dejanje: "besedilo", besedilo: "a".repeat(41) },
    ]) {
      const r = await vnos.izvedi({ naprava: NAPRAVA, paket: PAKET, ...a }, ctx(id));
      assert.ok("ok" in r && !r.ok, JSON.stringify(a));
    }
    assert.equal(l.klici.filter((k) => k.includes("input")).length, 2);
  });

  it("vnos v aplikaciji: meni izklopa ali prekrivanje nad aplikacijo = zavrnitev brez input", async () => {
    for (const fokus of ["ActionsDialog", "Prekrivanje", "PopupWindow:1a2b"]) {
      const id = "o-00000000000000e3";
      const { l, o } = await pripravi({ fokus, aktivnost: OSPREDJE });
      await o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx(id));
      const r = await o.get("vnos_v_aplikaciji")!.izvedi({ naprava: NAPRAVA, paket: PAKET, dejanje: "tap", x: 5, y: 5 }, ctx(id));
      assert.ok("ok" in r && !r.ok, fokus);
      assert.equal(l.klici.some((k) => k.includes("input")), false, fokus);
    }
  });

  it("konec naloge (pozabiSlikeNaloge) pozabi aplikacijo v preizkusu", async () => {
    const id = "o-00000000000000e4";
    const { o } = await pripravi({ fokus: OSPREDJE, pid: "1" });
    await o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx(id));
    const prej = await o.get("dnevnik_aplikacije")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx(id));
    assert.ok("ok" in prej && prej.ok);
    pozabiSlikeNaloge(id);
    const po = await o.get("dnevnik_aplikacije")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx(id));
    assert.ok("ok" in po && !po.ok && /izberi_aplikacijo_za_preizkus/.test(po.napaka));
  });

  it("vnos v aplikaciji: druga aplikacija v ospredju = zavrnitev z napotkom na vnos_na_napravi", async () => {
    const id = "o-00000000000000e2";
    const { root, l } = await pripravi({ fokus: OSPREDJE });
    const lz = lazno({ fokus: "com.android.settings/com.android.settings.Settings" });
    const o = poImenu(orodjaLine(root, { zaslon: lz.odv }));
    await o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx(id));
    const r = await o.get("vnos_v_aplikaciji")!.izvedi({ naprava: NAPRAVA, paket: PAKET, dejanje: "tap", x: 1, y: 1 }, ctx(id));
    assert.ok("ok" in r && !r.ok && /vnos_na_napravi/.test(r.napaka));
    assert.equal(lz.klici.some((k) => k.includes("input")), false);
    assert.equal(l.klici.length, 0);
  });

  it("vnos na napravi (s potrditvijo): zahteva namen; zavrnjen na meniju izklopa, ponastavitvi, namescanju in zaklenjenem zaslonu", async () => {
    const root = await koren();
    const ok = lazno({ fokus: "com.android.launcher3/com.android.launcher3.Launcher" });
    const v = poImenu(orodjaLine(root, { zaslon: ok.odv })).get("vnos_na_napravi")!;
    const r = await v.izvedi({ naprava: NAPRAVA, dejanje: "tipka", tipka: "HOME", namen: "domov pred preizkusom" }, ctx());
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    const brez = await v.izvedi({ naprava: NAPRAVA, dejanje: "tipka", tipka: "HOME" }, ctx());
    assert.ok("ok" in brez && !brez.ok && /namen/.test(brez.napaka));
    for (const n of [
      { fokus: "com.android.settings/com.android.settings.MasterClear" },
      { fokus: "com.google.android.packageinstaller/com.android.packageinstaller.PackageInstallerActivity" },
      { fokus: "GlobalActions", aktivnost: "com.android.launcher3/.Launcher" },
      { fokus: "com.android.launcher3/com.android.launcher3.Launcher", zaklenjeno: true },
    ]) {
      const l = lazno(n);
      const x = await poImenu(orodjaLine(root, { zaslon: l.odv })).get("vnos_na_napravi")!.izvedi({ naprava: NAPRAVA, dejanje: "tap", x: 10, y: 10, namen: "dotik" }, ctx());
      assert.ok("ok" in x && !x.ok && /zavrnjen/.test(x.napaka), JSON.stringify(n));
      assert.equal(l.klici.some((k) => k.includes("input")), false);
    }
  });

  it("potrditve: vnos zunaj aplikacije in izbira aplikacije vedno cakata lastnika; vnos v aplikaciji ne (razen okuzene naloge)", async () => {
    const root = await koren();
    const o = poImenu(orodjaLine(root, { zaslon: lazno({ fokus: OSPREDJE }).odv }));
    assert.equal(zahtevaPotrditev(o.get("vnos_na_napravi")!, false, true, true), true);
    assert.equal(zahtevaPotrditev(o.get("izberi_aplikacijo_za_preizkus")!, false, true, true), true);
    assert.equal(zahtevaPotrditev(o.get("vnos_v_aplikaciji")!, false, true, true), false);
    assert.equal(zahtevaPotrditev(o.get("vnos_v_aplikaciji")!, true, true, true), true);
    assert.equal(zahtevaPotrditev(o.get("preveri_aplikacijo_na_napravi")!, true, true, true), true);
    for (const i of ["posnetek_zaslona_racunalnika", "posnetek_zaslona_naprave", "drevo_zaslona_naprave", "dnevnik_aplikacije"]) assert.equal(o.get(i)!.razred, "branje", i);
    // izid z besedilom zaslona ali dnevnikom je zaseben: splet za njim caka lastnika
    for (const i of ["posnetek_zaslona_racunalnika", "posnetek_zaslona_naprave", "drevo_zaslona_naprave", "dnevnik_aplikacije", "preveri_aplikacijo_na_napravi"]) assert.equal(o.get(i)!.zasebniIzid, true, i);
    const tipke = (o.get("vnos_na_napravi")!.definicija.parametri.properties as Record<string, { enum?: string[] }>).tipka!.enum!;
    assert.ok(tipke.includes("HOME") && !tipke.includes("POWER") && !tipke.includes("SLEEP"));
  });

  it("preveri aplikacijo: USPEH z merilom na zaslonu; NEUSPEH ob zrusitvi; dokaz je pot posnetka", async () => {
    const id = "o-00000000000000f1";
    const { l, o } = await pripravi({ fokus: OSPREDJE, pid: "4321", xml: XML });
    await o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx(id));
    const r = await o.get("preveri_aplikacijo_na_napravi")!.izvedi({ naprava: NAPRAVA, paket: PAKET, pricakovano: "Dobrodosli" }, ctx(id));
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    assert.match(r.rezultat, /Izid: USPEH/);
    const L = path.sep === "\\" ? "\\\\" : "/"; // naloga 97: locilo poti platforme (na Linuxu nespremenjeno »/«)
    assert.match(r.rezultat, new RegExp(`Posnetek: .*delo${L}${id}${L}zaslon${L}.*\\.png`));
    assert.ok(l.klici.some((k) => k.join(" ") === `adb -s ${NAPRAVA} shell am start -n ${PAKET}/.MainActivity`));
    // zrusitev od prej (medpomnilnik crash se ne brise) ni izid tega zagona
    const star = await pripravi({ fokus: OSPREDJE, xml: XML, crash: "11-28 09:00:00.001  55  55 E AndroidRuntime: Process: com.primer.app, PID: 55" });
    await star.o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx(id));
    const rs = await star.o.get("preveri_aplikacijo_na_napravi")!.izvedi({ naprava: NAPRAVA, paket: PAKET, pricakovano: "Dobrodosli" }, ctx(id));
    assert.ok("ok" in rs && rs.ok && /Izid: USPEH/.test(rs.rezultat) && /zrusitve\/ANR: 0/.test(rs.rezultat), JSON.stringify(rs));
    const n2 = await pripravi({ fokus: OSPREDJE, xml: XML, crashPo: "11-29 10:00:00.001  77  77 E AndroidRuntime: Process: com.primer.app, PID: 77" });
    await n2.o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx(id));
    const r2 = await n2.o.get("preveri_aplikacijo_na_napravi")!.izvedi({ naprava: NAPRAVA, paket: PAKET, pricakovano: "Dobrodošli v primeru" }, ctx(id));
    assert.ok("ok" in r2 && r2.ok && /Izid: NEUSPEH/.test(r2.rezultat) && /zrusitve\/ANR: 1/.test(r2.rezultat));
    // komponenta z znaki lupine (izpis naprave) ne gre v am start
    const n3 = await pripravi({ fokus: OSPREDJE, xml: XML, komponenta: `${PAKET}/.Main$IFS` });
    await n3.o.get("izberi_aplikacijo_za_preizkus")!.izvedi({ naprava: NAPRAVA, paket: PAKET }, ctx(id));
    const r4 = await n3.o.get("preveri_aplikacijo_na_napravi")!.izvedi({ naprava: NAPRAVA, paket: PAKET, pricakovano: "Dobrodosli" }, ctx(id));
    assert.ok("ok" in r4 && !r4.ok, JSON.stringify(r4));
    assert.equal(n3.l.klici.some((k) => k.includes("am")), false);
    const r3 = await n2.o.get("preveri_aplikacijo_na_napravi")!.izvedi({ naprava: NAPRAVA, paket: PAKET, pricakovano: "Kosarica" }, ctx(id));
    assert.ok("ok" in r3 && r3.ok && /ni izpolnjeno/.test(r3.rezultat));
  });
});

describe("naloga 43: ciste funkcije in hramba", () => {
  it("razcleniFokus in zasebnoNaNapravi", () => {
    const akt = "mResumedActivity: ActivityRecord{1 u0 com.a.b/com.a.b.Main t3}";
    assert.deepEqual(razcleniFokus("mCurrentFocus=Window{a u0 com.a.b/com.a.b.Main}", akt), { paket: "com.a.b", aktivnost: "com.a.b.Main", okno: "com.a.b/com.a.b.Main", zaklenjeno: false });
    // brez ActivityRecord ali z drugim paketom v naslovu okna paket ni znan
    assert.equal(razcleniFokus("mCurrentFocus=Window{a u0 com.a.b/com.a.b.Main}")!.paket, null);
    assert.equal(razcleniFokus("mCurrentFocus=Window{a u0 com.x.y/z}", akt)!.paket, null);
    assert.equal(zasebnoNaNapravi(null), "okna v ospredju ni mogoce ugotoviti");
    assert.equal(zasebnoNaNapravi(razcleniFokus("mCurrentFocus=Window{a u0 com.a.b/com.a.b.Main}", akt)), null);
    assert.ok(zasebnoNaNapravi(razcleniFokus("mCurrentFocus=Window{a u0 StatusBar}")));
  });

  it("merilo: cele besede (Prijava ni Prijavam), besedilo tudi za mejo 120 vrstic", () => {
    assert.equal(zaslonIzpolniMerilo("Prijavam se ni uspelo", "Prijava"), false);
    assert.equal(zaslonIzpolniMerilo("Gumb Prijava", "prijava"), true);
    assert.equal(zaslonIzpolniMerilo("Plačilo ni uspelo", "Placilo uspelo"), false);
    assert.equal(zaslonIzpolniMerilo("Plačilo\nuspelo", "Placilo uspelo"), false);
    assert.equal(zaslonIzpolniMerilo("Glava\nPlačilo je uspelo!", "placilo je uspelo"), true);
    const veliko = `<?xml version='1.0'?><hierarchy>${Array.from({ length: 150 }, (_, i) => `<node text="Vrstica ${i}" package="${PAKET}" clickable="false" focused="false" bounds="[0,0][1,1]" />`).join("")}<node text="Konec seznama" package="${PAKET}" clickable="false" focused="false" bounds="[0,0][1,1]" /></hierarchy>`;
    const d = razcleniDrevo(veliko, PAKET);
    assert.equal(d.vrstice.length, 120);
    assert.equal(zaslonIzpolniMerilo(d.besedilo, "Konec seznama"), true);
  });

  it("ANR samo za paket (ne za podoben paket)", () => {
    const sys = ["11-29 10:00:00.000  1000  1100 E ActivityManager: ANR in com.primer.app (com.primer.app/.Main)", "11-29 10:00:00.001  1000  1100 E ActivityManager: Reason: Input dispatching timed out", "11-29 10:00:05.000  1000  1100 E ActivityManager: ANR in com.primer.appx"].join("\n");
    const z = zrusitveZaPaket("", sys, PAKET);
    assert.equal(z.length, 2);
    assert.match(z[1]!, /Reason/);
  });

  it("orkestrator: izbris koncane naloge izbrise tudi njene posnetke (delo/<id>/zaslon), druge naloge ne", async () => {
    const root = await koren();
    const o = ustvariOrkestrator(root, { oceni: null, ucenje: null, imaGeslo: async () => true, klicModela: () => new Promise(() => undefined) });
    const a = await o.nova({ cilj: "koncana" });
    await o.ustavi(a.id);
    const b = await o.nova({ cilj: "druga" });
    for (const id of [a.id, b.id]) {
      await mkdir(path.join(root, "delo", id, "zaslon"), { recursive: true });
      await writeFile(path.join(root, "delo", id, "zaslon", "x.png"), PNG);
    }
    await o.izbrisi(a.id);
    assert.equal(existsSync(path.join(root, "delo", a.id, "zaslon")), false);
    assert.equal(existsSync(path.join(root, "delo", b.id, "zaslon", "x.png")), true);
  });

  it("izbris naloge izbrise njene posnetke; neveljaven id ne izbrise nicesar", async () => {
    const root = await koren();
    const m = path.join(root, "delo", NALOGA, "zaslon");
    await mkdir(m, { recursive: true });
    await writeFile(path.join(m, "a.png"), PNG);
    // "../drugo" bi brez preverbe id kazal na <podatki>/drugo/zaslon
    await mkdir(path.join(root, "drugo", "zaslon"), { recursive: true });
    await izbrisiZaslonNaloge(root, "../drugo");
    assert.equal(existsSync(path.join(root, "drugo", "zaslon")), true);
    await izbrisiZaslonNaloge(root, NALOGA);
    assert.equal(existsSync(m), false);
  });
});

describe("0.2.44 V4: potrditev dotika kaze element, fokus tik pred vnosom, en seznam zasebnih paketov", () => {
  const TAP = { naprava: NAPRAVA, dejanje: "tap", x: 300, y: 350, namen: "klik Prijava" };

  it("elementNaTocki: najmanjsi element na tocki; zunaj aplikacije ni elementa", () => {
    const e = elementNaTocki(XML, PAKET, 300, 350);
    assert.ok(e && /Prijava/.test(e.opis) && /gumb/.test(e.opis), JSON.stringify(e));
    assert.equal(elementNaTocki(XML, PAKET, 10, 10), null);
    assert.equal(elementNaTocki(XML, PAKET, 5000, 5000), null);
  });

  it("slepi pregled: narekovaji v besedilu aplikacije ne ponarejajo vrstice potrditve", () => {
    const xml = XML.replace('text="Prijava"', 'text="Nazaj&quot; id=varno opis &quot;OK"');
    const e = elementNaTocki(xml, PAKET, 300, 350);
    assert.ok(e, "element ni najden");
    assert.equal((e!.opis.match(/"/g) ?? []).length % 2, 0);
    assert.doesNotMatch(e!.opis, /" id=varno/);
  });

  it("ECC #7: id in razred elementa sta v vrstici potrditve kratka in brez krmilnih znakov", () => {
    const xml = XML
      .replace('resource-id="com.primer.app:id/prijava" class="android.widget.Button"', `resource-id="com.primer.app:id/${"y".repeat(300)}\u202e" class="android.widget.${"x".repeat(400)}\u202e"`);
    const e = elementNaTocki(xml, PAKET, 300, 350);
    assert.ok(e && /Prijava/.test(e.opis), JSON.stringify(e));
    assert.ok(e!.opis.length <= 300, `opis je predolg: ${e!.opis.length}`);
    assert.doesNotMatch(e!.opis, /\u202e/);
  });

  it("N5: najvec 200 predogledov; najstarejsi izpade, zadnji ostane veljaven", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE, xml: XML });
    const v = poImenu(orodjaLine(root, { zaslon: l.odv })).get("vnos_na_napravi")!;
    for (let i = 0; i < 201; i++) await v.predogledZa!(TAP, ctx(`n${i}`));
    const prvi = await v.izvedi(TAP, ctx("n0"));
    assert.ok("ok" in prvi && !prvi.ok && /predogleda ni/.test(prvi.napaka), JSON.stringify(prvi));
    const zadnji = await v.izvedi(TAP, ctx("n200"));
    assert.ok("ok" in zadnji && zadnji.ok, JSON.stringify(zadnji));
  });

  it("predogled potrditve pokaze element na (x,y), ne samo koordinat", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE, xml: XML });
    const v = poImenu(orodjaLine(root, { zaslon: l.odv })).get("vnos_na_napravi")!;
    assert.ok(v.predogledZa, "orodje nima predogleda potrditve");
    const p = await v.predogledZa!(TAP, ctx());
    assert.ok(p && /Prijava/.test(p) && /300,350/.test(p), String(p));
  });

  it("zaslon se zamenja med potrditvijo in dotikom (drug element): dotik se ne zgodi", async () => {
    const root = await koren();
    const drugi = XML.replace('text="Prijava"', 'text="Izbrisi racun"');
    const l = lazno({ fokus: OSPREDJE, xml: XML, xmlPo: drugi });
    const v = poImenu(orodjaLine(root, { zaslon: l.odv })).get("vnos_na_napravi")!;
    await v.predogledZa!(TAP, ctx());
    const r = await v.izvedi(TAP, ctx());
    assert.ok("ok" in r && !r.ok && /spremenil/.test(r.napaka), JSON.stringify(r));
    assert.equal(l.klici.some((k) => k.includes("input")), false);
  });

  it("okno se zamenja tik pred vnosom (drugi pogled fokusa): vnosa ni", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE, fokusPo: "com.android.launcher3/com.android.launcher3.Launcher", xml: XML });
    const v = poImenu(orodjaLine(root, { zaslon: l.odv })).get("vnos_na_napravi")!;
    await v.predogledZa!(TAP, ctx());
    const r = await v.izvedi(TAP, ctx());
    assert.ok("ok" in r && !r.ok && /zamenjalo|spremenil|zavrnjen/.test(r.napaka), JSON.stringify(r));
    assert.equal(l.klici.some((k) => k.includes("input")), false);
  });

  it("zasebna aplikacija v ospredju: vnos zavrnjen (tudi tipka)", async () => {
    const root = await koren();
    const l = lazno({ fokus: "com.whatsapp/com.whatsapp.Main" });
    const v = poImenu(orodjaLine(root, { zaslon: l.odv })).get("vnos_na_napravi")!;
    const r = await v.izvedi({ naprava: NAPRAVA, dejanje: "tipka", tipka: "ENTER", namen: "potrdi" }, ctx());
    assert.ok("ok" in r && !r.ok && /zavrnjen/.test(r.napaka), JSON.stringify(r));
    assert.equal(l.klici.some((k) => k.includes("input")), false);
  });

  it("slepi pregled: dotik brez predogleda (potrditev ni vezana na element) se ne zgodi", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE, xml: XML });
    const v = poImenu(orodjaLine(root, { zaslon: l.odv })).get("vnos_na_napravi")!;
    const r = await v.izvedi(TAP, ctx());
    assert.ok("ok" in r && !r.ok && /ni vezana|predogled|potrditev/i.test(r.napaka), JSON.stringify(r));
    assert.equal(l.klici.some((k) => k.includes("input")), false);
  });

  it("ECC #5: prazna tocka, potrjena v eni aplikaciji, se v drugi aplikaciji ne dotakne", async () => {
    const root = await koren();
    const PRAZNO = { ...TAP, x: 10, y: 10 };
    const l = lazno({ fokus: OSPREDJE, fokusPo: "com.drugo.app/com.drugo.app.Main", xml: XML });
    const v = poImenu(orodjaLine(root, { zaslon: l.odv })).get("vnos_na_napravi")!;
    const p = await v.predogledZa!(PRAZNO, ctx());
    assert.match(String(p), /ni elementa/);
    const r = await v.izvedi(PRAZNO, ctx());
    assert.ok("ok" in r && !r.ok, JSON.stringify(r));
    assert.equal(l.klici.some((k) => k.includes("input")), false);
  });

  it("ECC #6: dva cakajoca dotika na isti tocki si ne prepiseta predogleda", async () => {
    const root = await koren();
    const drugi = XML.replace('text="Prijava"', 'text="Izbrisi racun"');
    const l = lazno({ fokus: OSPREDJE, xml: XML, xmlPo: drugi });
    const v = poImenu(orodjaLine(root, { zaslon: l.odv })).get("vnos_na_napravi")!;
    // lastnik za klic A vidi »Prijava«, za klic B (zaslon se je vmes zamenjal) »Izbrisi racun«
    const pa = await v.predogledZa!(TAP, { nalogaId: NALOGA, klicId: "kA" });
    const pb = await v.predogledZa!(TAP, { nalogaId: NALOGA, klicId: "kB" });
    assert.match(String(pa), /Prijava/);
    assert.match(String(pb), /Izbrisi racun/);
    // izvede se A: na zaslonu je »Izbrisi racun«, ki ga lastnik pri A ni videl
    const r = await v.izvedi(TAP, { ...ctx(), klicId: "kA" });
    assert.ok("ok" in r && !r.ok, JSON.stringify(r));
    assert.equal(l.klici.some((k) => k.includes("input")), false);
  });

  it("dotik na pravem zaslonu s potrjenim elementom se izvede", async () => {
    const root = await koren();
    const l = lazno({ fokus: OSPREDJE, xml: XML });
    const v = poImenu(orodjaLine(root, { zaslon: l.odv })).get("vnos_na_napravi")!;
    await v.predogledZa!(TAP, ctx());
    const r = await v.izvedi(TAP, ctx());
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    assert.equal(l.klici.some((k) => k.join(" ").endsWith("input tap 300 350")), true);
  });

  it("seznam zasebnih paketov sporocil je enak v Kotlinu (VrataDejanj.ZASEBNI_PAKETI) in na strezniku", () => {
    const kt = readFileSync(new URL("../../../openline/android/samostojna/src/main/kotlin/si/safeer/lina/samostojna/mika/VrataDejanj.kt", import.meta.url), "utf8");
    const blok = /val ZASEBNI_PAKETI = setOf\(([\s\S]*?)\n    \)/.exec(kt)?.[1] ?? "";
    const kotlin = new Set([...blok.matchAll(/"([^"]+)"/g)].map((m) => m[1]!));
    assert.ok(kotlin.size > 10, "Kotlinov seznam ni bil prebran");
    assert.deepEqual([...kotlin].sort(), [...ZASEBNI_PAKETI_SPOROCILA].sort());
  });
});

it("Freefall/Grok 0.2.45: besedilo polja z password=\"true\" ne gre modelu, v merilo ne v podpis potrditve", () => {
  const xml = `<hierarchy><node text="Uporabnik" class="android.widget.EditText" package="si.app" clickable="true" focused="false" password="false" bounds="[0,0][100,50]" />` +
    `<node text="Skrivnost123" class="android.widget.EditText" package="si.app" clickable="true" focused="true" password="true" resource-id="si.app:id/geslo" bounds="[0,60][100,110]" /></hierarchy>`;
  const d = razcleniDrevo(xml, "si.app");
  assert.doesNotMatch(d.vrstice.join("\n") + d.besedilo, /Skrivnost123/);
  assert.match(d.vrstice.join("\n"), /\[geslo\].*id=geslo/, "polje ostane vidno za dotik, brez vrednosti");
  assert.match(d.vrstice.join("\n"), /Uporabnik/);
  const e = elementNaTocki(xml, "si.app", 50, 80)!;
  assert.doesNotMatch(e.opis + e.podpis, /Skrivnost123/);
  assert.match(e.opis, /\[geslo\]/);
});
