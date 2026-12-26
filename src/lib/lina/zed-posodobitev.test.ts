import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { chmodSync, closeSync, constants, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync, utimesSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { casZagonaProcesa } from "./tunel.server.ts";
import { javiPrekinjenoOZedu, jeNovejsa, najnovejsiZed, odgovorOZedu, odgovorOZeduKmalu, posodobiZed, stanjeZeda, ukazPosodobitveZeda, zedTece, type OdvisnostiPosodobitveZeda } from "./zed-posodobitev.server.ts";

// pravi tar in lupinska skripta namesto Zeda; Lina Zed posodablja samo na Linuxu
const linux = { skip: process.platform !== "linux" };
const API = "https://api.github.com/repos/zed-industries/zed/releases/latest";
const IME = "zed-linux-x86_64.tar.gz";
const PRENOS = `https://github.com/zed-industries/zed/releases/download/v1.33.0/${IME}`;
const STREZNIK = "https://release-assets.githubusercontent.com/zed?podpis=1";

function napisiZed(mapa: string, razlicica: string) {
  for (const m of ["bin", "libexec", "share"]) mkdirSync(path.join(mapa, m), { recursive: true });
  writeFileSync(path.join(mapa, "bin", "zed"), `#!/bin/sh\necho "Zed ${razlicica} abc123  – $0"\n`, { mode: 0o755 });
  writeFileSync(path.join(mapa, "libexec", "zed-editor"), razlicica, { mode: 0o755 });
}

type Zahteva = { url: string; init: RequestInit };
type Moznosti = { namescena?: string; nova?: string; pripravi?: (zed: string) => void; tar?: string[]; izdaja?: (i: any) => void; prenos?: (z: Zahteva) => Response };
/** Zacasni dom z namescenim Zedom, arhiv nove izdaje, lazno omrezje in lazna mapa procesov. Prave namestitve se preizkus ne dotakne. */
function priprava(t: { after: (f: () => void) => void }, m: Moznosti = {}) {
  const dom = mkdtempSync(path.join(realpathSync(tmpdir()), "zed-pos-"));
  t.after(() => rmSync(dom, { recursive: true, force: true }));
  const mesto = path.join(dom, "local");
  const mapa = path.join(mesto, "zed.app");
  napisiZed(mapa, m.namescena ?? "1.32.0");
  mkdirSync(path.join(dom, "bin"));
  const povezava = path.join(dom, "bin", "zed");
  symlinkSync(path.join(mapa, "bin", "zed"), povezava);
  const proc = path.join(dom, "proc");
  const proces = (pid: number, exe: string) => {
    mkdirSync(path.join(proc, String(pid)), { recursive: true });
    symlinkSync(exe, path.join(proc, String(pid), "exe"));
  };
  proces(1, "/usr/lib/systemd/systemd");
  // proces drugega uporabnika: exe ni berljiv
  mkdirSync(path.join(proc, "2"));

  const vir = path.join(dom, "vir");
  napisiZed(path.join(vir, "zed.app"), m.nova ?? "1.33.0");
  m.pripravi?.(path.join(vir, "zed.app"));
  execFileSync("tar", ["-czPf", path.join(dom, "arhiv.tgz"), "-C", vir, ...(m.tar ?? []), "zed.app"]);
  const arhiv = readFileSync(path.join(dom, "arhiv.tgz"));
  const izdaja = {
    tag_name: "v1.33.0", prerelease: false, draft: false, body: "opombe",
    assets: [{ name: "zed-linux-aarch64.tar.gz", size: 5 }, { name: IME, size: arhiv.length, digest: `sha256:${createHash("sha256").update(arhiv).digest("hex")}`, browser_download_url: PRENOS }],
  };
  m.izdaja?.(izdaja);
  const zahteve: Zahteva[] = [];
  const omrezje = (async (vhod: unknown, init: RequestInit = {}) => {
    const z = { url: String(vhod), init };
    zahteve.push(z);
    if (z.url === API) return new Response(JSON.stringify(izdaja));
    if (m.prenos) return m.prenos(z);
    return z.url === PRENOS ? new Response(null, { status: 302, headers: { location: STREZNIK } }) : new Response(new Uint8Array(arhiv));
  }) as typeof fetch;
  const klici: string[][] = [];
  const izvedi = (program: string, args: string[]) =>
    new Promise<string>((ok, ne) => {
      klici.push([program, ...args]);
      execFile(program, args, { env: { PATH: "/usr/bin:/bin", LC_ALL: "C" } }, (e, izpis) => (e ? ne(e) : ok(izpis)));
    });
  const odv: OdvisnostiPosodobitveZeda = { okolje: { HOME: dom, PATH: "" }, najdi: () => povezava, fetch: omrezje, izvedi, proc, platforma: "linux-x64" };
  const vsebina = (ime: string) => readFileSync(path.join(mesto, ime, "libexec", "zed-editor"), "utf8");
  const nespremenjeno = (kaj = "") => {
    assert.equal(vsebina("zed.app"), m.namescena ?? "1.32.0", kaj);
    assert.deepEqual(readdirSync(mesto).filter((x) => x !== "zed.app.lina-prej"), ["zed.app"], `zacasna mapa je pocisceno ${kaj}`);
  };
  const root = path.join(dom, "podatki");
  mkdirSync(root);
  return { root, dom, mesto, mapa, povezava, proces, arhiv, izdaja, zahteve, klici, izvedi, odv, nespremenjeno, vsebina };
}
type Priprava = ReturnType<typeof priprava>;
const koda = async (odv: OdvisnostiPosodobitveZeda) => {
  const i = await posodobiZed(odv);
  return i.ok ? i : i.koda;
};
const presodi = (p: Promise<unknown>) => p.then(() => "sprejeto", (e: { koda?: string }) => e.koda);
const klicanTar = (p: Priprava, zastavica: string) => p.klici.some((k) => k.includes(zastavica));
const USPEH = { ok: true, prej: "1.32.0", zdaj: "1.33.0" };

test("posodobitev: nova na mestu, stara kot zed.app.lina-prej, povezava ista, zacasna mapa pocisceno", linux, async (t) => {
  const p = priprava(t);
  let pravice: number[] = [];
  const izvedi: typeof p.izvedi = (program, args) => {
    if (args.includes("-tzvf")) {
      const arhiv = args.at(-1)!;
      assert.equal(path.dirname(path.dirname(arhiv)), p.mesto, "zacasna mapa je ob zed.app (isti datotecni sistem)");
      pravice = [statSync(path.dirname(arhiv)).mode & 0o777, statSync(arhiv).mode & 0o777];
    }
    return p.izvedi(program, args);
  };
  assert.deepEqual(await posodobiZed({ ...p.odv, izvedi }), USPEH);
  assert.deepEqual(pravice, [0o700, 0o600]);
  assert.deepEqual([p.vsebina("zed.app"), p.vsebina("zed.app.lina-prej")], ["1.33.0", "1.32.0"]);
  assert.deepEqual(readdirSync(p.mesto).sort(), ["zed.app", "zed.app.lina-prej"]);
  assert.equal(readlinkSync(p.povezava), path.join(p.mapa, "bin", "zed"));
  assert.match(execFileSync(p.povezava, { encoding: "utf8" }), /^Zed 1\.33\.0 /);
  assert.ok(p.klici.some((k) => k.includes("-xzf") && k.includes("--no-same-owner")));
  assert.deepEqual(p.zahteve.map((z) => [z.url, z.init.redirect]), [[API, "error"], [PRENOS, "manual"], [STREZNIK, "manual"]]);
  for (const z of p.zahteve) {
    const glave = z.init.headers as Record<string, string>;
    assert.equal(glave["user-agent"], "lina");
    assert.ok(Object.keys(glave).every((g) => ["user-agent", "accept"].includes(g)), "zahteva ne nosi podatkov o uporabniku");
    assert.ok(z.init.signal, "vsaka zahteva ima rok");
  }
  // znova: ista razlicica, brez prenosa
  p.zahteve.length = 0;
  assert.deepEqual(await posodobiZed(p.odv), { ok: true, enaka: true, razlicica: "1.33.0" });
  assert.deepEqual(p.zahteve.map((z) => z.url), [API]);
});

test("privzeti zagon tar in zed ter privzeto iskanje Zeda", linux, async (t) => {
  const p = priprava(t);
  assert.deepEqual(await posodobiZed({ ...p.odv, izvedi: undefined }), USPEH);
  mkdirSync(path.join(p.dom, ".local", "bin"), { recursive: true });
  symlinkSync(path.join(p.mapa, "bin", "zed"), path.join(p.dom, ".local", "bin", "zed"));
  // racunalnik s paketom zeditor v sistemu: privzeto iskanje vrne njega
  if (!existsSync("/usr/bin/zeditor") && !existsSync("/usr/local/bin/zeditor")) assert.deepEqual(await stanjeZeda({ okolje: p.odv.okolje }), { vrsta: "arhiv", mapa: p.mapa, razlicica: "1.33.0" });
});

test("starejsa zed.app.lina-prej se umakne sele, ko je nova na mestu", linux, async (t) => {
  const p = priprava(t);
  napisiZed(path.join(p.mesto, "zed.app.lina-prej"), "1.31.0");
  assert.deepEqual(await posodobiZed(p.odv), USPEH);
  assert.deepEqual([p.vsebina("zed.app"), p.vsebina("zed.app.lina-prej")], ["1.33.0", "1.32.0"]);
  assert.deepEqual(readdirSync(p.mesto).sort(), ["zed.app", "zed.app.lina-prej"]);
});

test("nikoli na starejso razlicico; primerjava je stevilcna", linux, async (t) => {
  const pari: Array<[string, string, boolean]> = [["1.10.0", "1.9.0", true], ["2.0.0", "1.99.99", true], ["1.33.1", "1.33.0", true], ["1.33.0", "1.33.0", false], ["1.9.0", "1.10.0", false], ["1.99.0", "2.0.0", false]];
  for (const [nova, stara, izid] of pari) assert.equal(jeNovejsa(nova, stara), izid, `${nova} ${stara}`);
  const p = priprava(t, { namescena: "1.100.0" });
  assert.deepEqual(await posodobiZed(p.odv), { ok: true, enaka: true, razlicica: "1.100.0" });
  assert.equal(p.zahteve.length, 1);
  p.nespremenjeno();
});

test("odprt Zed: brez prenosa in brez spremembe", linux, async (t) => {
  for (const exe of ["zed.app/libexec/zed-editor", "zed.app/libexec/zed-editor (deleted)", "zed.app.lina-prej/libexec/zed-editor"]) {
    const p = priprava(t);
    p.proces(77, path.join(p.mesto, exe));
    assert.equal(await koda(p.odv), "odprt", exe);
    assert.deepEqual(p.zahteve.map((z) => z.url), [API], "nic preneseno");
    p.nespremenjeno(exe);
  }
  // program iz druge mape s podobnim imenom te namestitve ne drzi
  const p = priprava(t);
  p.proces(77, path.join(p.mesto, "zed.app2/libexec/zed-editor"));
  assert.equal(zedTece(p.mapa, p.odv.proc), false);
  // brez seznama procesov preverbe ni: brez posodobitve
  assert.equal(await koda({ ...p.odv, proc: path.join(p.dom, "ni") }), "preverba");
  mkdirSync(path.join(p.dom, "prazna"));
  assert.equal(await koda({ ...p.odv, proc: path.join(p.dom, "prazna") }), "preverba");
  p.nespremenjeno();
});

test("Zed, odprt med prenosom: zamenjave ni", linux, async (t) => {
  const p = priprava(t);
  const izvedi: typeof p.izvedi = async (program, args) => {
    if (args.includes("-xzf")) p.proces(78, path.join(p.mapa, "libexec", "zed-editor"));
    return p.izvedi(program, args);
  };
  assert.equal(await koda({ ...p.odv, izvedi }), "odprt");
  assert.equal(existsSync(path.join(p.mesto, "zed.app.lina-prej")), false);
  p.nespremenjeno();
});

test("napaka zamenjave: prejsnja in njena predhodnica se vrneta na mesto", linux, async (t) => {
  for (const [padeNa, kdaj] of [[/izhod\/zed\.app$/, "nova na mesto"], [/local\/zed\.app$/, "stara na stran"]] as const) {
    const p = priprava(t);
    napisiZed(path.join(p.mesto, "zed.app.lina-prej"), "1.31.0");
    let padlo = false;
    const preimenuj = async (a: string, b: string) => {
      if (!padlo && padeNa.test(a)) {
        padlo = true;
        throw new Error("EIO");
      }
      renameSync(a, b);
    };
    assert.equal(await koda({ ...p.odv, preimenuj }), "zamenjava", kdaj);
    assert.equal(p.vsebina("zed.app.lina-prej"), "1.31.0", kdaj);
    p.nespremenjeno(kdaj);
  }
  // tudi vrnitev ne uspe: stara razlicica ostane v lina-prej in Lina to pove
  const p = priprava(t);
  const r = await posodobiZed({ ...p.odv, preimenuj: async (a, b) => {
    if (b === p.mapa) throw new Error("EIO");
    renameSync(a, b);
  } });
  assert.ok(!r.ok && r.koda === "povratek" && r.sporocilo.includes("zed.app.lina-prej"));
  assert.equal(p.vsebina("zed.app.lina-prej"), "1.32.0");
});

test("prenos: najvec en skok in samo na streznika datotek GitHuba", linux, async (t) => {
  const kam = (location: string) => new Response(null, { status: 302, headers: { location } });
  const primeri: Array<[string, (z: Zahteva, vsebina: () => Response) => Response]> = [
    ["tuj gostitelj", (z, v) => (z.url === PRENOS ? kam("https://example.com/zed") : v())],
    ["nazaj na github.com", (z, v) => (z.url === PRENOS ? kam("https://github.com/x/y") : v())],
    ["http", (z, v) => (z.url === PRENOS ? kam(STREZNIK.replace("https", "http")) : v())],
    ["drugi skok", (z, v) => (z.url === PRENOS ? kam(STREZNIK) : z.url === STREZNIK ? kam("https://objects.githubusercontent.com/zed") : v())],
    ["stran z napako", (z) => (z.url === PRENOS ? kam(STREZNIK) : new Response("ne", { status: 404 }))],
  ];
  for (const [ime, odgovori] of primeri) {
    const p: Priprava = priprava(t, { prenos: (z) => odgovori(z, () => new Response(new Uint8Array(p.arhiv))) });
    assert.equal(await koda(p.odv), "prenos", ime);
    assert.equal(klicanTar(p, "-tzvf"), false, ime);
    p.nespremenjeno(ime);
  }
  const p: Priprava = priprava(t, { prenos: (z) => (z.url === PRENOS ? kam("https://objects.githubusercontent.com/zed") : new Response(new Uint8Array(p.arhiv))) });
  assert.deepEqual(await posodobiZed(p.odv), USPEH);
});

test("prenos: natancna velikost, meja in rok", linux, async (t) => {
  // vsota se ujema, velikost ne: manj bajtov, kot je objavljeno
  const manj = priprava(t, { izdaja: (i) => { i.assets[1].size++; } });
  assert.equal(await koda(manj.odv), "prenos");
  manj.nespremenjeno();
  // dolg tok se ustavi pri objavljeni velikosti
  let poslano = 0;
  const tok = () => new ReadableStream({ pull: (c) => {
    if (poslano > 50_000_000) return c.close();
    poslano += 65_536;
    c.enqueue(new Uint8Array(65_536));
  } });
  const dolg = priprava(t, { prenos: () => new Response(tok()) });
  assert.equal(await koda(dolg.odv), "prenos");
  assert.ok(poslano < 5_000_000, `ustavljeno pri ${poslano}`);
  dolg.nespremenjeno();
  // tok, ki obstane: rok ga prekine (kot pravi fetch prekine telo s signalom zahteve); 5 s brez roka = padec
  const obstane = priprava(t, { prenos: (z) => new Response(new ReadableStream({ start: (c) => z.init.signal!.addEventListener("abort", () => c.error(new Error("rok"))) })) });
  let cakanje: NodeJS.Timeout | undefined;
  const predolgo = new Promise<string>((ok) => { cakanje = setTimeout(ok, 5_000, "brez roka"); });
  assert.equal(await Promise.race([koda({ ...obstane.odv, rokPrenosaMs: 100 }), predolgo]), "prenos");
  clearTimeout(cakanje);
  obstane.nespremenjeno();
});

test("napacna vsota: arhiv se ne odpre", linux, async (t) => {
  const p = priprava(t, { izdaja: (i) => { i.assets[1].digest = `sha256:${"0".repeat(64)}`; } });
  assert.equal(await koda(p.odv), "vsota");
  assert.equal(klicanTar(p, "-tzvf"), false);
  p.nespremenjeno();
});

test("arhiv z vnosom zunaj zed.app ali povezavo ven se ne razpakira", linux, async (t) => {
  const zlo = (zed: string) => writeFileSync(path.join(zed, "zlo"), "x");
  const primeri: Array<[string, Moznosti]> = [
    ["vnos ob mapi", { pripravi: zlo, tar: ["--transform=s,^zed.app/zlo$,zlo,"] }],
    ["podobno ime mape", { pripravi: zlo, tar: ["--transform=s,^zed.app/zlo$,zed.app2/zlo,"] }],
    ["absolutna pot", { pripravi: zlo, tar: ["--transform=s,^zed.app/zlo$,/tmp/zlo-lina-preizkus,"] }],
    ["..", { pripravi: zlo, tar: ["--transform=s,^zed.app/zlo$,zed.app/../../zlo,"] }],
    ["simbolna ven", { pripravi: (z) => symlinkSync("../../zlo", path.join(z, "l")) }],
    ["simbolna absolutna", { pripravi: (z) => symlinkSync("/etc/passwd", path.join(z, "l")) }],
    // R in S: spremeni se samo cilj trde povezave, ne ime vnosa
    ["trda ven", { pripravi: (z) => { zlo(z); linkSync(path.join(z, "zlo"), path.join(z, "zlo2")); }, tar: ["--transform=s,^zed.app/zlo2*$,../zlo,RSh"] }],
    ["cev", { pripravi: (z) => void execFileSync("mkfifo", [path.join(z, "cev")]) }],
    ["nova vrstica v imenu", { pripravi: (z) => writeFileSync(path.join(z, "a\nb"), "x") }],
  ];
  for (const [ime, m] of primeri) {
    const p = priprava(t, m);
    assert.equal(await koda(p.odv), "arhiv", ime);
    assert.deepEqual([klicanTar(p, "-tzvf"), klicanTar(p, "-xzf")], [true, false], ime);
    p.nespremenjeno(ime);
  }
});

test("povezave znotraj zed.app so dovoljene, veriga, ki pride ven, ne", linux, async (t) => {
  const dobra = priprava(t, { pripravi: (z) => {
    symlinkSync("../libexec/zed-editor", path.join(z, "bin", "urejevalnik -> x"));
    linkSync(path.join(z, "bin", "zed"), path.join(z, "bin", "zed2"));
  } });
  assert.deepEqual(await posodobiZed(dobra.odv), USPEH);
  assert.equal(readlinkSync(path.join(dobra.mapa, "bin", "urejevalnik -> x")), "../libexec/zed-editor");
  // a/b/c/l je zed.app, zato m po besedilu kaze v zed.app/a/b, v resnici pa dve mapi nad zed.app
  const veriga = priprava(t, { pripravi: (z) => {
    mkdirSync(path.join(z, "a", "b", "c"), { recursive: true });
    symlinkSync("../../..", path.join(z, "a", "b", "c", "l"));
    symlinkSync("a/b/c/l/../..", path.join(z, "m"));
  } });
  assert.equal(await koda(veriga.odv), "arhiv");
  assert.equal(klicanTar(veriga, "-xzf"), true, "ujame jo sele preverba po razpakiranju");
  veriga.nespremenjeno();
});

test("vnos skozi verigo povezav: tar ga ne zapise nikamor (GNU tar povezave z .. ustvari sele na koncu)", linux, async (t) => {
  // datoteka v mapi, na katero kaze povezava, in datoteka z istim imenom kot povezava, ki kaze na se neobstojeco datoteko zunaj
  for (const [cilj, ime] of [["a/b/c/l/../..", "zed.app/m/zlo"], ["a/b/c/l/../../zlo", "zed.app/m"]] as const) {
    const p = priprava(t, {
      pripravi: (z) => {
        mkdirSync(path.join(z, "a", "b", "c"), { recursive: true });
        symlinkSync("../../..", path.join(z, "a", "b", "c", "l"));
        symlinkSync(cilj, path.join(z, "m"));
        mkdirSync(path.join(z, "zz"));
        writeFileSync(path.join(z, "zz", "zlo"), "zlo");
      },
      // vrstni red v arhivu: najprej veriga, nato datoteka
      tar: [`--transform=s,^zed.app/zz/zlo$,${ime},`, "zed.app/a", "zed.app/m", "zed.app/zz/zlo"],
    });
    let najdeno: string | null = null;
    const izvedi: typeof p.izvedi = async (program, args) => {
      if (args.includes("-tzvf")) assert.match(await p.izvedi(program, args), new RegExp(`^-.* "${ime}"$`, "m"));
      if (!args.includes("-xzf")) return p.izvedi(program, args);
      try {
        return await p.izvedi(program, args);
      } finally {
        // pred ciscenjem zacasne mape: kje je datoteka pristala (readdirSync recursive bi povezavam sledil v krogu)
        najdeno = execFileSync("find", [p.mesto, "-name", "zlo", "-o", "-name", "m", "-type", "f"], { encoding: "utf8" });
      }
    };
    assert.equal(await koda({ ...p.odv, izvedi }), "arhiv", ime);
    assert.equal(najdeno, "", ime);
    p.nespremenjeno(ime);
  }
});

test("nepopoln arhiv ali napacna razlicica v njem: stara ostane", linux, async (t) => {
  for (const manjka of ["bin/zed", "libexec/zed-editor"]) {
    const p = priprava(t, { pripravi: (z) => rmSync(path.join(z, manjka)) });
    assert.equal(await koda(p.odv), "arhiv", manjka);
    p.nespremenjeno(manjka);
  }
  for (const nova of ["1.32.5", "1.33.0-pre"]) {
    const p = priprava(t, { nova });
    assert.equal(await koda(p.odv), "nova", nova);
    p.nespremenjeno(nova);
  }
});

test("odgovor GitHuba: samo natanko pricakovana oblika", linux, async (t) => {
  const dobra = priprava(t);
  assert.deepEqual(await najnovejsiZed(dobra.odv), { razlicica: "1.33.0", ime: IME, url: PRENOS, velikost: dobra.arhiv.length, sha256: createHash("sha256").update(dobra.arhiv).digest("hex") });
  const slabe: Array<[string, (i: any) => void]> = [
    ["oznaka", (i) => { i.tag_name = "v1.33.0-pre"; i.assets[1].browser_download_url = PRENOS.replace("v1.33.0", "v1.33.0-pre"); }],
    ["oznaka s potjo", (i) => { i.tag_name = "v1.33.0/../x"; i.assets[1].browser_download_url = PRENOS.replace("v1.33.0", "v1.33.0/../x"); }],
    ["predizdaja", (i) => { i.prerelease = true; }],
    ["brez podatka o predizdaji", (i) => { delete i.prerelease; }],
    ["osnutek", (i) => { i.draft = true; }],
    ["brez datoteke", (i) => { i.assets.pop(); }],
    ["dve datoteki", (i) => { i.assets.push(i.assets[1]); }],
    ["brez vsote", (i) => { delete i.assets[1].digest; }],
    ["druga vsota", (i) => { i.assets[1].digest = `sha512:${"a".repeat(64)}`; }],
    ["kratka vsota", (i) => { i.assets[1].digest = "sha256:abc"; }],
    ["velikost 0", (i) => { i.assets[1].size = 0; }],
    ["velikost nad mejo", (i) => { i.assets[1].size = 400_000_001; }],
    ["velikost kot besedilo", (i) => { i.assets[1].size = "100"; }],
    ["drug gostitelj", (i) => { i.assets[1].browser_download_url = PRENOS.replace("github.com", "example.com"); }],
    ["druga izdaja", (i) => { i.assets[1].browser_download_url = PRENOS.replace("1.33.0", "1.31.0"); }],
    ["assets ni seznam", (i) => { i.assets = {}; }],
  ];
  for (const [ime, izdaja] of slabe) {
    const p = priprava(t, { izdaja });
    assert.equal(await koda(p.odv), "oblika", ime);
    assert.equal(p.zahteve.length, 1, ime);
    p.nespremenjeno(ime);
  }
  const z = (odgovor: () => Response) => presodi(najnovejsiZed({ platforma: "linux-x64", fetch: async () => odgovor() }));
  assert.equal(await z(() => new Response("null")), "oblika");
  assert.equal(await z(() => new Response("<html>")), "oblika");
  assert.equal(await z(() => new Response(JSON.stringify(dobra.izdaja), { status: 403 })), "vir");
  assert.equal(await z(() => { throw new TypeError("fetch failed"); }), "vir");
  // prevelik, a sicer veljaven odgovor
  assert.equal(await z(() => new Response(JSON.stringify({ ...dobra.izdaja, body: "x".repeat(2_000_001) }))), "vir");
  assert.equal(await presodi(najnovejsiZed({ ...dobra.odv, platforma: "win32-x64" })), "platforma");
  assert.equal(await presodi(najnovejsiZed({ ...dobra.odv, platforma: "linux-arm64" })), "oblika", "za arm64 velja samo njegova datoteka");
});

test("stanje: ni, sistem, arhiv", linux, async (t) => {
  const p = priprava(t);
  assert.deepEqual(await stanjeZeda({ ...p.odv, najdi: () => null }), { vrsta: "ni" });
  assert.deepEqual(await stanjeZeda(p.odv), { vrsta: "arhiv", mapa: p.mapa, razlicica: "1.32.0" });
  // zunaj domace mape
  const drugDom = path.join(p.dom, "drug");
  mkdirSync(drugDom);
  assert.deepEqual(await stanjeZeda({ ...p.odv, okolje: { HOME: drugDom } }), { vrsta: "sistem", program: p.povezava });
  // paket distribucije in druga izdaja (Zed Preview)
  const preview = path.join(p.mesto, "zed-preview.app", "bin", "zed");
  napisiZed(path.dirname(path.dirname(preview)), "1.34.0");
  for (const program of ["/usr/bin/env", preview]) assert.deepEqual(await stanjeZeda({ ...p.odv, najdi: () => program }), { vrsta: "sistem", program });
  assert.equal(await koda({ ...p.odv, najdi: () => preview }), "sistem");
  assert.equal(await koda({ ...p.odv, najdi: () => null }), "ni");
  assert.equal(p.zahteve.length, 0, "brez posodobljivega Zeda ni nobene zahteve");
  // Zed, ki razlicice ne pove
  writeFileSync(path.join(p.mapa, "bin", "zed"), "#!/bin/sh\nexit 1\n");
  assert.deepEqual(await stanjeZeda(p.odv), { vrsta: "arhiv", mapa: p.mapa, razlicica: null });
  assert.equal(await koda(p.odv), "razlicica");
});

test("stanje: mapa brez pravice pisanja je sistemska", { skip: process.platform !== "linux" || process.getuid?.() === 0 }, async (t) => {
  const p = priprava(t);
  for (const mapa of [p.mesto, p.mapa]) {
    chmodSync(mapa, 0o555);
    try {
      assert.equal((await stanjeZeda(p.odv)).vrsta, "sistem", mapa);
    } finally {
      chmodSync(mapa, 0o755);
    }
  }
});

test("hkraten drugi klic v istem procesu", linux, async (t) => {
  const p = priprava(t);
  const [prvi, drugi] = await Promise.all([posodobiZed(p.odv), posodobiZed(p.odv)]);
  assert.deepEqual(prvi, USPEH);
  assert.deepEqual(drugi, { ok: false, koda: "ze_tece", sporocilo: "Posodobitev Zeda že teče." });
  assert.deepEqual(await posodobiZed(p.odv), { ok: true, enaka: true, razlicica: "1.33.0" }, "zapor se sprosti");
});

test("dva procesa Line z istim Zedom: drugi ne poseze v posodobitev, ki tece; prekinjen zaklep je ne ustavi za vedno", { ...linux, timeout: 60_000 }, async (t) => {
  const p = priprava(t);
  /** Drug proces Line: ob prosnji za podatke o izdaji izpise »klic« in obvisi, izid izpise ob koncu. */
  const drug = () => {
    const vhod = JSON.stringify({ okolje: { HOME: p.dom, PATH: "" }, proc: p.odv.proc, platforma: "linux-x64" });
    const skripta = `const { posodobiZed } = await import(${JSON.stringify(new URL("./zed-posodobitev.server.ts", import.meta.url).href)});
      const fetch = () => new Promise(() => { process.stdout.write("klic"); setInterval(() => undefined, 1000); });
      process.stdout.write((await posodobiZed({ ...${vhod}, najdi: () => ${JSON.stringify(p.povezava)}, fetch })).koda);`;
    const otrok = spawn(process.execPath, ["--no-warnings", "--experimental-strip-types", "--input-type=module", "-e", skripta], { stdio: ["ignore", "pipe", "inherit"] });
    t.after(() => otrok.kill("SIGKILL"));
    return otrok;
  };
  const prviIzpis = async (o: ReturnType<typeof drug>) => String((await once(o.stdout!, "data"))[0]);

  // ta proces posodablja in caka na omrezje
  let spusti = () => undefined as void;
  const cakaOmrezje = new Promise<void>((r) => void (spusti = r));
  let zaprosen = () => undefined as void;
  const prosnja = new Promise<void>((r) => void (zaprosen = r));
  const nasa = posodobiZed({ ...p.odv, fetch: (async (u: string, i: RequestInit) => (zaprosen(), await cakaOmrezje, p.odv.fetch!(u, i))) as typeof fetch });
  await prosnja;
  assert.equal(await prviIzpis(drug()), "ze_tece");
  spusti();
  assert.deepEqual(await nasa, USPEH);

  // drug proces posodablja, nato umre brez pospravljanja
  napisiZed(p.mapa, "1.32.0");
  const otrok = drug();
  assert.equal(await prviIzpis(otrok), "klic");
  const zaklep = path.join(p.mesto, readdirSync(p.mesto).find((x) => x.startsWith("."))!);
  assert.equal(statSync(zaklep).mode & 0o777, 0o600);
  assert.equal(await koda(p.odv), "ze_tece");
  otrok.kill("SIGKILL");
  await once(otrok, "exit");
  assert.ok(existsSync(zaklep));
  assert.deepEqual(await posodobiZed(p.odv), USPEH);
  assert.deepEqual(readdirSync(p.mesto).sort(), ["zed.app", "zed.app.lina-prej"]);

  const enaka = { ok: true, enaka: true, razlicica: "1.33.0" };
  const predDvema = () => new Date(Date.now() - 120_000);
  // PID ima zdaj drug proces (racunalnik se je vmes znova zagnal)
  writeFileSync(zaklep, `${process.pid} 1`);
  assert.deepEqual(await koda(p.odv), enaka);
  // konec Line med ustvarjanjem zaklepa: brez lastnika velja se minuto
  writeFileSync(zaklep, "");
  assert.equal(await koda(p.odv), "ze_tece");
  utimesSync(zaklep, predDvema(), predDvema());
  // prevzem ze tece drugje; prekinjen prevzem se pocisti
  const znacka = `${zaklep}.prekinitev`;
  writeFileSync(znacka, "");
  assert.equal(await koda(p.odv), "ze_tece");
  assert.ok(existsSync(zaklep) && existsSync(znacka));
  utimesSync(znacka, predDvema(), predDvema());
  assert.equal(await koda(p.odv), "ze_tece");
  assert.deepEqual(await koda(p.odv), enaka);
  assert.deepEqual(readdirSync(p.mesto).sort(), ["zed.app", "zed.app.lina-prej"]);
});

test("prekinjen zaklep je tik pred nami prevzel drug proces: svezega Lina ne odstrani", { ...linux, timeout: 30_000 }, async (t) => {
  const p = priprava(t);
  // namesto datoteke cev: vsako branje zaklepa dobi vsebino, ki je takrat na vrsti
  const zaklep = path.join(p.mesto, ".zed-lina.zaklep");
  execFileSync("mkfifo", [zaklep]);
  const bralcuDaj = async (vsebina: string) => {
    for (let i = 0; i < 400; i++) {
      try {
        const f = openSync(zaklep, constants.O_WRONLY | constants.O_NONBLOCK); // brez bralca vrze
        writeSync(f, vsebina);
        closeSync(f);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 5));
      }
    }
  };
  const izid = koda(p.odv);
  await bralcuDaj("999999999 1");
  for (let i = 0; i < 400 && !existsSync(`${zaklep}.prekinitev`); i++) await new Promise((r) => setTimeout(r, 5));
  await bralcuDaj(`${process.pid} ${casZagonaProcesa(process.pid)}`);
  assert.equal(await izid, "ze_tece");
  assert.ok(lstatSync(zaklep).isFIFO());
  rmSync(zaklep);
  p.nespremenjeno();
});

test("drug proces je posodobitev koncal tik pred zaklepom: iste izdaje Lina ne namesti dvakrat", linux, async (t) => {
  const p = priprava(t);
  let branj = 0;
  const izvedi: typeof p.izvedi = async (program, args) => {
    const izpis = await p.izvedi(program, args);
    if (args[0] === "--version" && !branj++) napisiZed(p.mapa, "1.33.0");
    return izpis;
  };
  assert.deepEqual(await koda({ ...p.odv, izvedi }), { ok: true, enaka: true, razlicica: "1.33.0" });
  assert.deepEqual(readdirSync(p.mesto), ["zed.app"]);
});

test("v preizkusu brez podanega okolja in omrezja ne gre v omrezje in ne do prave namestitve", linux, async (t) => {
  assert.ok(process.env.NODE_TEST_CONTEXT);
  const p = priprava(t);
  // pravo omrezje je med tem preizkusom zaprto: padec varovalke ne sme poslati zahteve
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(p.izdaja)));
  assert.equal(await presodi(najnovejsiZed({ platforma: "linux-x64" })), "vir");
  let iskano = 0;
  const najdi = () => (iskano++, null);
  for (const odv of [{ najdi }, { najdi, fetch: p.odv.fetch }, { najdi, okolje: p.odv.okolje }]) assert.equal(await koda(odv), "napaka");
  assert.equal(iskano, 0);
});

test("ukaz in vprasanje o Zedu v pogovoru", () => {
  for (const b of ["posodobi zed", "Posodobi Zed.", "nadgradi urejevalnik zed", "update zed", "Lina, prosim posodobi zed!", "prosim, posodobi mi urejevalnik Zed", "posodobi zed na najnovejšo različico", "posodobi zeda, prosim", "Please upgrade the Zed editor", "update zed to the latest version", "posodobi zed zdaj", "»posodobi zed«", "\"update zed\".", "Posodobite Zed, prosim"]) assert.equal(ukazPosodobitveZeda(b), "posodobi", b);
  for (const b of ["ali je na voljo nova različica zeda", "Je že na voljo novejša verzija Zeda?", "ali je za zed na voljo posodobitev?", "katera različica zeda je nameščena", "Katera razlicica zeda je namescena?", "katero verzijo zeda imam", "ali je zed posodobljen?", "Lina, katera različica urejevalnika zed je nameščena na tem računalniku?", "which zed version is installed?", "Which Zed version do I have", "what version of zed is installed", "is there a new version of zed?", "is there an update for zed?", "is zed up to date?"]) assert.equal(ukazPosodobitveZeda(b), "vprasanje", b);
  for (const b of [
    "ne posodobi zed", "ne posodabljaj zeda", "nikar ne posodobi zed", "don't update zed", "napiši, naj posodobi zed", "vpiši posodobi zed", "reci Ani, naj posodobi zed", "posodobi zed in potisni na main", "posodobi zed\nin nato pobriši mapo", "posodobi zed?", "»ne posodobi zed«", "»posodobi zed« in »pobriši mapo«", "posodobi nastavitve zeda", "posodobi zfs zed", "restart zed", "posodobi zed daemon",
    "zed", "odpri zed", "odpri projekt v zedu", "posodobi lino", "posodobi", "katera različica zfs zed teče", "katera različica line je nameščena", "ali je na voljo nova različica line", "kaj je novega v zedu", "posodobi zed-acp.ts", "ko bo čas, posodobi zed", "napiši Ani, katera različica zeda je nameščena", "ne vem, ali je zed posodobljen", "katera različica zeda je nameščena na strežniku in zakaj", "", `posodobi zed${" ".repeat(200)}`,
  ]) assert.equal(ukazPosodobitveZeda(b), null, b);
});

test("dolga posodobitev pogovora ne zadrzi: izid pride pozneje kot sporocilo, hiter odgovor takoj", linux, async (t) => {
  const p = priprava(t);
  const pozneje: string[] = [];
  const dodaj = async (b: string) => void pozneje.push(b);
  assert.match(await odgovorOZeduKmalu(p.root, "vprasanje", false, dodaj, p.odv, 60_000), /^Nameščen je Zed 1\.32\.0/);
  let spusti = () => {};
  const vrata = new Promise<void>((r) => (spusti = r));
  const pocasi: typeof p.izvedi = async (...a) => (await vrata, p.izvedi(...a));
  assert.equal(await odgovorOZeduKmalu(p.root, "posodobi", false, dodaj, { ...p.odv, izvedi: pocasi }, 20), "Posodabljam Zed. Ko bo končano, napišem tukaj.");
  assert.deepEqual(pozneje, []);
  spusti();
  for (let i = 0; i < 400 && !pozneje.length; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(pozneje.length, 1);
  assert.match(pozneje[0]!, /^Zed je posodobljen z različice 1\.32\.0 na 1\.33\.0/);
});

/** Oznaka procesa, ki ga ni vec: PID 1 z drugim casom zagona. */
const MRTEV = "1 0";

test("dve Lini na isti mapi podatkov: dokler prva posodablja Zed, druga ob zagonu ne rece nicesar; po koncu prve pove enkrat", linux, async (t) => {
  const p = priprava(t);
  const oznaka = path.join(p.root, "zed-posodobi-v-teku");
  // prva Lina je pravi drug proces, ki na odgovor caka
  const koda = `const { odgovorOZeduKmalu } = await import(${JSON.stringify(new URL("./zed-posodobitev.server.ts", import.meta.url).href)});
    setInterval(() => undefined, 1000);
    await odgovorOZeduKmalu(${JSON.stringify(p.root)}, "posodobi", false, async () => undefined, { okolje: ${JSON.stringify(p.odv.okolje)}, najdi: () => ${JSON.stringify(p.odv.najdi!())}, izvedi: () => new Promise(() => undefined), fetch: () => new Promise(() => undefined) }, 5);
    process.stdout.write("obljubljeno");`;
  const prva = spawn(process.execPath, ["--no-warnings", "--experimental-strip-types", "--input-type=module", "-e", koda], { stdio: ["ignore", "pipe", "inherit"] });
  const konec = new Promise((r) => prva.once("exit", r));
  t.after(() => prva.kill("SIGKILL"));
  await new Promise<void>((r, zavrni) => (prva.stdout.once("data", () => r()), prva.once("exit", () => zavrni(new Error("prva Lina se je koncala")))));
  const rekla: string[] = [];
  const zagon = () => javiPrekinjenoOZedu(p.root, false, async (b) => void rekla.push(b), p.odv);
  await zagon();
  assert.deepEqual([rekla, existsSync(oznaka)], [[], true]);
  prva.kill("SIGKILL");
  await konec;
  await zagon();
  await zagon();
  assert.deepEqual([rekla.length, existsSync(oznaka)], [1, false]);
  assert.match(rekla[0]!, /^Med posodabljanjem Zeda sem se znova zagnala\./);
  // med pripravo sporocila o stari obljubi je ziv proces zapisal svojo: ta ostane
  writeFileSync(oznaka, MRTEV);
  await javiPrekinjenoOZedu(p.root, false, async () => writeFileSync(oznaka, `${process.pid} ${casZagonaProcesa(process.pid)}`), p.odv);
  assert.equal(existsSync(oznaka), true);
});

test("»Posodabljam Zed« prezivi ponovni zagon: Lina pove izmerjeno stanje, enkrat; brez obljube ne pogleda nicesar", linux, async (t) => {
  const p = priprava(t);
  const oznake = () => readdirSync(p.root).sort();
  const dokler = async (f: () => boolean) => {
    for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(f());
  };
  let iskano = 0;
  const steje = { ...p.odv, najdi: () => (iskano++, null) };
  const rekla: string[] = [];
  const reci = async (b: string) => void rekla.push(b);
  await javiPrekinjenoOZedu(p.root, false, reci, steje);
  assert.deepEqual([iskano, rekla], [0, []]);
  // hiter odgovor in odgovor, ki pride pozneje v istem procesu, oznake ne pustita; med pripravo zagon ne govori
  await odgovorOZeduKmalu(p.root, "vprasanje", false, reci, p.odv, 60_000);
  assert.deepEqual(oznake(), []);
  let spusti = () => {};
  const vrata = new Promise<void>((r) => (spusti = r));
  const pocasi: typeof p.izvedi = async (...a) => (await vrata, p.izvedi(...a));
  await odgovorOZeduKmalu(p.root, "posodobi", false, reci, { ...p.odv, izvedi: pocasi }, 5);
  assert.deepEqual(oznake(), ["zed-posodobi-v-teku"]);
  await javiPrekinjenoOZedu(p.root, false, reci, steje);
  assert.deepEqual([iskano, rekla], [0, []]);
  spusti();
  await dokler(() => rekla.length === 1 && !oznake().length);
  // sporocila ni bilo mogoce zapisati v pogovor: oznaka ostane in naslednji zagon pove stanje, enkrat
  rekla.length = 0;
  let neuspelo = 0;
  await odgovorOZeduKmalu(p.root, "posodobi", false, async () => (neuspelo++, Promise.reject(new Error("disk"))), { ...p.odv, izvedi: async (program, args) => (await new Promise((r) => setTimeout(r, 30)), p.izvedi(program, args)) }, 5);
  await dokler(() => neuspelo === 1);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(oznake(), ["zed-posodobi-v-teku"]);
  // isti proces zivi: obljuba ni prekinjena; po njegovem koncu (mrtev PID) jo pove naslednji zagon
  await javiPrekinjenoOZedu(p.root, false, reci, p.odv);
  assert.deepEqual([rekla, readFileSync(path.join(p.root, "zed-posodobi-v-teku"), "utf8").split(" ")[0]], [[], String(process.pid)]);
  writeFileSync(path.join(p.root, "zed-posodobi-v-teku"), MRTEV);
  await assert.rejects(javiPrekinjenoOZedu(p.root, false, async () => Promise.reject(new Error("disk")), p.odv));
  assert.deepEqual(oznake(), ["zed-posodobi-v-teku"]);
  await javiPrekinjenoOZedu(p.root, false, reci, p.odv);
  await javiPrekinjenoOZedu(p.root, false, reci, p.odv);
  assert.deepEqual([rekla, oznake()], [["Med posodabljanjem Zeda sem se znova zagnala. Zdaj je nameščen Zed 1.33.0. Za preverbo ali dokončanje posodobitve recite »posodobi zed«."], []]);
  // konec Line med premikoma map: Zeda ni na mestu, prejsnja razlicica je v zed.app.lina-prej
  const po = async (vrsta: string, en: boolean, odv: OdvisnostiPosodobitveZeda) => {
    rekla.length = 0;
    writeFileSync(path.join(p.root, `zed-${vrsta}-v-teku`), MRTEV);
    await javiPrekinjenoOZedu(p.root, en, reci, odv);
    assert.deepEqual(oznake(), []);
    return rekla.join("|");
  };
  mkdirSync(path.join(p.dom, ".local", "zed.app.lina-prej"), { recursive: true });
  assert.match(await po("posodobi", true, { ...p.odv, najdi: () => null }), /^I was restarted while updating Zed\. Replacing Zed failed .* zed\.app\.lina-prej/);
  assert.match(await po("vprasanje", false, { ...p.odv, najdi: () => null }), /^Med preverjanjem Zeda sem se znova zagnala\. Zed na tem računalniku ni nameščen\. Za novejšo/);
  rmSync(path.join(p.dom, ".local"), { recursive: true });
  assert.match(await po("posodobi", false, { ...p.odv, najdi: () => null }), /Zed na tem računalniku ni nameščen/);
  assert.match(await po("posodobi", false, { ...p.odv, izvedi: async () => "" }), /Različice nameščenega Zeda ne morem prebrati\./);
});

test("zagon Line izpolni obljubo o Zedu prek pravega pogovora", linux, async (t) => {
  const p = priprava(t);
  const { setupOwner } = await import("./auth.server.ts");
  const { asistentPogovor, dodajSporociloLine } = await import("./asistent-pogovor.server.ts");
  const token = await setupOwner("geslo-zed-pos-1", p.root);
  writeFileSync(path.join(p.root, "zed-posodobi-v-teku"), MRTEV);
  await javiPrekinjenoOZedu(p.root, false, (b) => dodajSporociloLine(p.root, b, { zasebno: false }), p.odv);
  const z = (await asistentPogovor("koliko je 2 + 2", token, p.root)).zgodovina;
  assert.ok(z.some((s) => s.besedilo.startsWith("Med posodabljanjem Zeda sem se znova zagnala. Zdaj je nameščen Zed 1.32.0.")), JSON.stringify(z));
  // vezava v zagonu: jezik lastnika, brez cakanja, napaka v dnevnik
  const vir = readFileSync(new URL("./zagon.server.ts", import.meta.url), "utf8");
  assert.match(vir, /void Promise\.all\(\[import\("\.\/zed-posodobitev\.server\.ts"\)[^;]*javiPrekinjenoOZedu\(resolveDataDir\(dir\), [^;]*dodajSporociloLine\(resolveDataDir\(dir\), b[^;]*console\.error/);
});

test("ostanek prekinjene posodobitve se pobrise po enem dnevu; sveze in tuje mape ostanejo", linux, async (t) => {
  const p = priprava(t);
  for (const ime of [".zed-lina-AAAAAA", ".zed-lina-BBBBBB", ".zed-lina-prevec1", "moje"]) mkdirSync(path.join(p.mesto, ime));
  const vceraj = new Date(Date.now() - 25 * 60 * 60_000);
  for (const ime of [".zed-lina-AAAAAA", ".zed-lina-prevec1", "moje"]) utimesSync(path.join(p.mesto, ime), vceraj, vceraj);
  assert.deepEqual(await posodobiZed(p.odv), USPEH);
  assert.deepEqual(readdirSync(p.mesto).sort(), [".zed-lina-BBBBBB", ".zed-lina-prevec1", "moje", "zed.app", "zed.app.lina-prej"]);
});

test("odgovor v pogovoru: slovensko in anglesko", linux, async (t) => {
  const p = priprava(t);
  assert.equal(await odgovorOZedu("vprasanje", false, p.odv), "Nameščen je Zed 1.32.0. Na voljo je različica 1.33.0; recite »posodobi zed« in ga posodobim.");
  assert.equal(await odgovorOZedu("vprasanje", true, p.odv), "Zed 1.32.0 is installed. Version 1.33.0 is available; say \"update zed\" and I'll update it.");
  assert.match(await odgovorOZedu("vprasanje", false, { ...p.odv, fetch: async () => { throw new TypeError("ni omrezja"); } }), /^Nameščen je Zed 1\.32\.0\. Ali je na voljo novejša/);
  p.nespremenjeno();
  assert.equal(await odgovorOZedu("posodobi", false, p.odv), "Zed je posodobljen z različice 1.32.0 na 1.33.0. Prejšnja ostane ob njem v mapi zed.app.lina-prej.");
  assert.equal(await odgovorOZedu("posodobi", true, p.odv), "Zed 1.33.0 is already the latest version.");
  assert.equal(await odgovorOZedu("vprasanje", false, p.odv), "Nameščen je Zed 1.33.0. To je najnovejša različica.");
  assert.equal(await odgovorOZedu("vprasanje", false, { ...p.odv, najdi: () => null }), "Zed na tem računalniku ni nameščen.");
  assert.match(await odgovorOZedu("posodobi", true, { ...p.odv, najdi: () => "/usr/bin/env" }), /package manager/);
  assert.equal(lstatSync(p.povezava).isSymbolicLink(), true);
});

test("pogovor: »posodobi zed« izvede samo lastnik v oknu Line, ne sporočilo z vtičnice OS", async (t) => {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), "zed-pog-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { setupOwner } = await import("./auth.server.ts");
  const { asistentPogovor, POTRDI_V_LINI } = await import("./asistent-pogovor.server.ts");
  const token = await setupOwner("geslo-zed-pos-1", root);
  const reci = async (b: string, izOS = false) => (await asistentPogovor(b, token, root, undefined, undefined, undefined, undefined, izOS)).zgodovina.at(-1)!.besedilo;
  // brez podanih odvisnosti posodobitev v preizkusu nicesar ne naredi in to pove
  assert.equal(await reci("posodobi zed"), "Posodobitev Zeda ni uspela. Nameščena različica je nespremenjena.");
  assert.equal(await reci("posodobi zed", true), POTRDI_V_LINI);
});
