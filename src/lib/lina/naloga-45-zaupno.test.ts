/**
 * Naloga 45 (lastnik 29. 11. 2026): Lina sifrira in dela s sifriranim javnim repozitorijem; kljuc za odsifriranje dobi lastnik.
 * Pravi gpg v zacasni zbirki, lazni gh (nikoli pravi), oddaljeni repozitorij = lokalni bare. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, stat, unlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import {
  IME_ZASEBNEGA_A,
  IME_ZASEBNEGA_B,
  kdajSifrirati,
  nastaviSkrivnostCI,
  orodjaZaupno,
  potisniZaupno,
  predlagajDejanje,
  preberiZaupniIzid,
  preglejPredPotiskom,
  pripraviKljuce,
  pripraviZaupnoGradnjo,
  sifrirajMapo,
  tokZaupneGradnje,
  type ZaupnoOdv,
} from "./zaupno.server.ts";

const IME = "anaprimer"; // izmisljen uporabnik (nikoli ime iz okolja)

async function okolje() {
  const baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n45-")));
  const root = path.join(baza, "podatki");
  const dom = path.join(baza, "dom", IME);
  const shm = path.join(baza, "shm");
  for (const m of [root, dom, shm]) await mkdir(m, { recursive: true });
  const odv: ZaupnoOdv = { dom, zacasnaKoren: shm, uporabnik: IME };
  return { baza, root, dom, shm, odv, mapaKljucev: path.join(dom, "Dokumenti", "Lina-kljuci") };
}

async function vseDatoteke(m: string): Promise<string[]> {
  const izid: string[] = [];
  for (const v of await readdir(m, { withFileTypes: true })) {
    const p = path.join(m, v.name);
    if (v.isDirectory()) izid.push(...(await vseDatoteke(p)));
    else if (v.isFile()) izid.push(p);
  }
  return izid;
}

/** Znacilne vrstice zasebnega kljuca (telo base64), po katerih ga najdem tudi brez glave. */
async function teloKljuca(pot: string): Promise<string[]> {
  return (await readFile(pot, "utf8")).split("\n").filter((v) => /^[A-Za-z0-9+/=]{40,}$/.test(v)).slice(0, 4);
}

function g(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=Preizkus", "-c", "user.email=p@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
}

async function repozitorij(baza: string, ime = "repo") {
  const repo = path.join(baza, ime);
  await mkdir(repo, { recursive: true });
  g(repo, "init", "-q", "-b", "main");
  await writeFile(path.join(repo, "README.md"), "Javni del projekta.\n");
  g(repo, "add", "README.md");
  g(repo, "commit", "-q", "-m", "zacetek");
  return repo;
}

type Korak = { besedilo: string; uses?: string; if?: string; env: string[]; run?: string; pot?: string };

/** Koraki toka, ki ga generira Lina (znana oblika; brez knjiznice YAML, ki ni odvisnost projekta). */
function koraki(tok: string): Korak[] {
  const vrstice = tok.split("\n");
  const zacetek = vrstice.indexOf("    steps:");
  assert.ok(zacetek > 0, "tok nima korakov");
  const bloki: string[][] = [];
  for (const v of vrstice.slice(zacetek + 1)) {
    if (/^      - /.test(v)) bloki.push([v.replace(/^      - /, "        ")]);
    else if (bloki.length && (v.startsWith("        ") || v === "")) bloki.at(-1)!.push(v);
    else if (v.trim()) break;
  }
  return bloki.map((b) => {
    const k: Korak = { besedilo: b.join("\n"), env: [] };
    for (let i = 0; i < b.length; i++) {
      const v = b[i]!;
      const blok = () => {
        const izid: string[] = [];
        const zamik = /^(\s*)/.exec(v)![1]!.length + 2;
        while (i + 1 < b.length && (b[i + 1]!.startsWith(" ".repeat(zamik)) || b[i + 1] === "")) izid.push(b[++i]!.slice(zamik));
        return izid.join("\n");
      };
      if (/^        uses: /.test(v)) k.uses = v.slice(14);
      else if (/^        if: /.test(v)) k.if = v.slice(12);
      else if (v === "        env:") while (i + 1 < b.length && /^          [A-Z_]+: /.test(b[i + 1]!)) k.env.push(/^          ([A-Z_]+):/.exec(b[++i]!)![1]!);
      else if (v === "        run: |") k.run = blok();
      else if (v === "          path: |") k.pot = blok();
    }
    return k;
  });
}

const ctx = (potrjeno = true) => ({ nalogaId: "o-0000000000000045", signal: new AbortController().signal, potrjeno });

describe("naloga 45: kljuci lastnika", { concurrency: 1 }, () => {
  it("par nastane, zasebni del je SAMO v lastnikovi mapi (600), v podatkih Line in zacasni zbirki ga ni", async () => {
    const e = await okolje();
    const k = await pripraviKljuce(e.root, {}, e.odv);
    assert.equal(k.novo, true);
    assert.match(k.lastnik.odtis, /^[0-9A-F]{40}$/);
    assert.match(k.ci.odtis, /^[0-9A-F]{40}$/);
    assert.notEqual(k.lastnik.odtis, k.ci.odtis);
    assert.equal(k.mapa, e.mapaKljucev);
    for (const ime of [IME_ZASEBNEGA_B, IME_ZASEBNEGA_A]) {
      const st = await stat(path.join(e.mapaKljucev, ime));
      assert.equal(st.mode & 0o777, 0o600, ime);
      assert.match(await readFile(path.join(e.mapaKljucev, ime), "utf8"), /BEGIN PGP PRIVATE KEY BLOCK/);
    }
    assert.equal((await stat(e.mapaKljucev)).mode & 0o777, 0o700);
    const telo = [...(await teloKljuca(k.lastnik.pot)), ...(await teloKljuca(k.ci.pot))];
    assert.ok(telo.length >= 4);
    const podatki = await vseDatoteke(e.root);
    assert.ok(podatki.some((p) => p.endsWith("lastnik.pub.asc")) && podatki.some((p) => p.endsWith("ci-kljuc-A.asc.gpg")));
    for (const p of podatki) {
      const v = await readFile(p, "latin1");
      assert.doesNotMatch(v, /PRIVATE KEY/, p);
      for (const t of telo) assert.ok(!v.includes(t), `zasebni kljuc v ${p}`);
    }
    assert.deepEqual(await readdir(e.shm), [], "zacasna zbirka gpg ni pobrisana");
    // drugi klic: isti kljuci, nic novega
    const k2 = await pripraviKljuce(e.root, {}, e.odv);
    assert.equal(k2.novo, false);
    assert.equal(k2.lastnik.odtis, k.lastnik.odtis);
    assert.match(k.navodilo, new RegExp(k.lastnik.odtis));
  });

  it("mapa kljucev ne sme biti v podatkih Line ali v repozitoriju git; obstojecih kljucev ne prepise", async () => {
    const e = await okolje();
    await assert.rejects(pripraviKljuce(e.root, { mapa: path.join(e.root, "kljuci") }, e.odv), /mapi podatkov Line/);
    const repo = await repozitorij(e.baza);
    await assert.rejects(pripraviKljuce(e.root, { mapa: path.join(repo, "kljuci") }, e.odv), /repozitoriju git/);
    await mkdir(e.mapaKljucev, { recursive: true });
    await writeFile(path.join(e.mapaKljucev, IME_ZASEBNEGA_B), "lastnikova datoteka");
    await assert.rejects(pripraviKljuce(e.root, {}, e.odv), /ne prepisem|drugo mapo/);
    assert.equal(await readFile(path.join(e.mapaKljucev, IME_ZASEBNEGA_B), "utf8"), "lastnikova datoteka");
  });
});

describe("naloga 45: sifriranje in odsifriranje", { concurrency: 1 }, () => {
  it("krog: sifriraj_mapo -> preberi_zaupni_izid z lastnikovim kljucem vrne iste datoteke; napacen kljuc zavrne", async () => {
    const e = await okolje();
    const mapa = path.join(e.baza, "skrivno");
    await mkdir(path.join(mapa, "pod"), { recursive: true });
    await writeFile(path.join(mapa, "a.txt"), "prva skrivnost\n");
    await writeFile(path.join(mapa, "pod", "b.bin"), Buffer.from([0, 1, 2, 255]));
    const izhod = path.join(e.baza, "skrivno.tar.gpg");
    const r = await sifrirajMapo(e.root, { mapa, izhod }, e.odv);
    assert.equal(r.datotek, 2);
    assert.ok(!(await readFile(izhod)).includes(Buffer.from("prva skrivnost")));
    await assert.rejects(sifrirajMapo(e.root, { mapa, izhod }, e.odv), /ne prepisem/);

    const iz = path.join(e.dom, "izidi");
    const o = await preberiZaupniIzid(e.root, { datoteka: izhod, kljuc: path.join(e.mapaKljucev, IME_ZASEBNEGA_B), izhodnaMapa: iz }, e.odv);
    assert.equal(o.pot, path.join(iz, "skrivno.tar"));
    const x = path.join(e.baza, "x");
    await mkdir(x);
    execFileSync("tar", ["-xf", o.pot, "-C", x]);
    assert.equal(await readFile(path.join(x, "a.txt"), "utf8"), "prva skrivnost\n");
    assert.deepEqual([...(await readFile(path.join(x, "pod", "b.bin")))], [0, 1, 2, 255]);
    assert.deepEqual(await readdir(e.shm), []);

    // napacen kljuc: kljuc A (ni lastnikov kljuc za izhode) in tuj kljuc druge Line
    const iz2 = path.join(e.dom, "izidi2");
    await assert.rejects(preberiZaupniIzid(e.root, { datoteka: izhod, kljuc: path.join(e.mapaKljucev, IME_ZASEBNEGA_A), izhodnaMapa: iz2 }, e.odv), /odtis se ne ujema/);
    const tuja = await okolje();
    await pripraviKljuce(tuja.root, {}, tuja.odv);
    await assert.rejects(preberiZaupniIzid(e.root, { datoteka: izhod, kljuc: path.join(tuja.mapaKljucev, IME_ZASEBNEGA_B), izhodnaMapa: iz2 }, e.odv), /odtis se ne ujema/);
    assert.deepEqual(await readdir(iz2), []);
    // izid ne gre v repozitorij ali podatke Line
    const repo = await repozitorij(e.baza);
    await assert.rejects(preberiZaupniIzid(e.root, { datoteka: izhod, kljuc: path.join(e.mapaKljucev, IME_ZASEBNEGA_B), izhodnaMapa: path.join(repo, "izid") }, e.odv), /repozitoriju git/);
    assert.deepEqual(await readdir(e.shm), []);
  });

  it("orodja: brez potrditve zavrnjeno; izid orodja nikoli ne vsebuje zasebnega kljuca", async () => {
    const e = await okolje();
    const dovoli = async (_r: string, p: unknown) => ({ pot: String(p) });
    const o = new Map(orodjaZaupno(e.root, dovoli, e.odv).map((x) => [x.definicija.ime, x]));
    for (const i of ["sifriraj_mapo", "pripravi_zaupno_gradnjo", "preberi_zaupni_izid"]) {
      assert.equal(o.get(i)!.potrditev, true, i);
      assert.equal(o.get(i)!.razred, "pisanje", i);
    }
    const mapa = path.join(e.baza, "m");
    await mkdir(mapa);
    await writeFile(path.join(mapa, "a.txt"), "x");
    const izhod = path.join(e.baza, "m.tar.gpg");
    const brez = await o.get("sifriraj_mapo")!.izvedi({ mapa, izhod }, ctx(false));
    assert.equal("ok" in brez && brez.ok, false);
    assert.equal(existsSync(izhod), false);
    assert.equal(existsSync(e.mapaKljucev), false, "brez potrditve ni kljucev");

    const z = await o.get("sifriraj_mapo")!.izvedi({ mapa, izhod }, ctx());
    assert.ok("ok" in z && z.ok, JSON.stringify(z));
    const besedilo = JSON.stringify(z);
    assert.match(besedilo, /Lina-kljuci/);
    assert.doesNotMatch(besedilo, /PRIVATE KEY/);
    for (const t of await teloKljuca(path.join(e.mapaKljucev, IME_ZASEBNEGA_B))) assert.ok(!besedilo.includes(t));
    const iz = await o.get("preberi_zaupni_izid")!.izvedi({ datoteka: izhod, kljuc: path.join(e.mapaKljucev, IME_ZASEBNEGA_B), izhodnaMapa: path.join(e.dom, "iz") }, ctx());
    assert.ok("ok" in iz && iz.ok, JSON.stringify(iz));
    assert.doesNotMatch(JSON.stringify(iz), /PRIVATE KEY/);
    // napad: model poda besedilo kljuca namesto poti
    const napad = await o.get("preberi_zaupni_izid")!.izvedi({ datoteka: izhod, kljuc: "-----BEGIN PGP PRIVATE KEY BLOCK-----" }, ctx());
    assert.equal("ok" in napad && napad.ok, false);
  });

  it("orodja Line ne dosezejo mape kljucev (preberi_datoteko, seznam_mape) in ne berejo .asc", async () => {
    const e = await okolje();
    const proj = e.dom; // lastnik je dovolil celo domaco mapo
    const podpisi = { podpisMap: await podpisSeznama(e.root, "mape", [proj]), podpisPrepovedanih: await podpisSeznama(e.root, "prepovedane", []) };
    await writeFile(path.join(e.root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [proj], naloge: [], prepovedane: [], ...podpisi }));
    await pripraviKljuce(e.root, {}, e.odv);
    const o = new Map(orodjaLine(e.root).map((x: OrodjeOrkestratorja) => [x.definicija.ime, x]));
    for (const [ime, a] of [
      ["preberi_datoteko", { pot: path.join(e.mapaKljucev, IME_ZASEBNEGA_B) }],
      ["seznam_mape", { pot: e.mapaKljucev }],
    ] as const) {
      const r = await o.get(ime)!.izvedi(a, ctx());
      assert.equal("ok" in r && r.ok, false, ime);
      assert.doesNotMatch(JSON.stringify(r), /PRIVATE KEY|lina-izhodi/);
    }
    // kopija kljuca drugje v dovoljeni mapi: ime .asc je skrivnost
    await writeFile(path.join(proj, "kopija.asc"), await readFile(path.join(e.mapaKljucev, IME_ZASEBNEGA_B)));
    const r = await o.get("preberi_datoteko")!.izvedi({ pot: path.join(proj, "kopija.asc") }, ctx());
    assert.equal("ok" in r && r.ok, false);
  });

  it("zakrijZnaneSkrivnosti zakrije tudi zasebni kljuc OpenPGP", () => {
    const k = "pred\n-----BEGIN PGP PRIVATE KEY BLOCK-----\n\nlQVYBGVzZXNrcml2bm9zdA==\n-----END PGP PRIVATE KEY BLOCK-----\npo";
    const z = zakrijZnaneSkrivnosti(k);
    assert.doesNotMatch(z, /lQVYBGVz/);
    assert.match(z, /^pred\n\[zakrit zasebni kljuc\]\npo$/);
  });

  it("kdaj sifrirati: Scit, ranljivost, kljuci = da; navadna koda = ne", () => {
    assert.equal(kdajSifrirati([{ pot: "src/scit/dns.py", vsebina: "def f(): pass" }]).sifriraj, true);
    assert.equal(kdajSifrirati([{ pot: "popravek.c", vsebina: "/* CVE-2026-12345 */" }]).sifriraj, true);
    assert.equal(kdajSifrirati([{ pot: "a.ts", vsebina: "const t = 'ghp_abcdefghijklmnopqrstuvwxyz0123';" }]).sifriraj, true);
    assert.deepEqual(kdajSifrirati([{ pot: "src/app.ts", vsebina: "export const a = 1;" }]), { sifriraj: false, razlogi: [] });
  });
});

describe("naloga 45: zaupna gradnja v javnem repozitoriju", { concurrency: 1 }, () => {
  it("tok: bash, kljuc A samo v enem koraku, sifrirani dnevniki, nalaganje samo po uspelem sifriranju, brez golega !", () => {
    const odtis = "A".repeat(40);
    const besedilo = tokZaupneGradnje(odtis, "zaupno-gradnja.sh");
    assert.match(besedilo, /^defaults:\n  run:\n    shell: bash$/m);
    assert.match(besedilo, /^on:\n  workflow_dispatch:\npermissions:\n  contents: read$/m);
    const k = koraki(besedilo);
    assert.ok(k.length >= 5);
    const sSkrivnostjo = k.filter((x) => x.besedilo.includes("secrets."));
    assert.equal(sSkrivnostjo.length, 1);
    assert.deepEqual(sSkrivnostjo[0]!.env, ["ZAUPNO_KLJUC"]);
    const nalaganje = k.filter((x) => x.uses?.startsWith("actions/upload-artifact@"));
    assert.equal(nalaganje.length, 1);
    assert.match(nalaganje[0]!.if!, /always\(\) && steps\.izhodi\.outcome == 'success'/);
    assert.match(nalaganje[0]!.pot!, /izhodi\.tar\.gpg/);
    assert.ok(!/\.txt|dnevniki/.test(nalaganje[0]!.pot!), "nesifriran dnevnik se ne nalozi");
    const izhodi = k.find((x) => x.run?.includes("--encrypt"))!;
    assert.match(izhodi.run!, new RegExp(`-r ${odtis}`));
    for (const x of k) for (const v of (x.run ?? "").split("\n")) assert.doesNotMatch(v, /^\s*!\s/, "goli ! pod set -e je vedno uspesen");
    assert.throws(() => tokZaupneGradnje(odtis, "a b.sh; curl x"), /skripte/);
    assert.throws(() => tokZaupneGradnje(odtis, "${{ secrets.ZAUPNO_KLJUC }}"), /skripte/);
  });

  it("pravi krog na lokalnem tekacu: prekrivalo se odsifrira s kljucem A, izhodi so za tekaca neberljivi, lastnik jih prebere", async () => {
    const e = await okolje();
    const repo = await repozitorij(e.baza);
    await mkdir(path.join(repo, "zaupno-src"), { recursive: true });
    await writeFile(path.join(repo, "zaupno-src", "popravek.c"), "int neobjavljen_popravek_ranljivosti(void) { return 42; }\n");
    await writeFile(path.join(repo, "zaupno-gradnja.sh"), 'echo "gradim $(cat zaupno-src/popravek.c | wc -c)"\necho izdelek > "$ZAUPNO_IZHOD/paket.txt"\n');
    const r = await pripraviZaupnoGradnjo(e.root, { repo, zaupne: ["zaupno-src", "zaupno-gradnja.sh"], skripta: "zaupno-gradnja.sh" }, e.odv);
    assert.equal(r.datotek, 2);
    assert.equal(r.predlog.sifriraj, true);
    assert.equal(r.pregled.ok, true, JSON.stringify(r.pregled.najdbe));
    assert.match(await readFile(path.join(repo, ".gitignore"), "utf8"), /^\/zaupno-src$/m);
    // commit javnega dela: zaupne datoteke so prezrte
    g(repo, "add", "-A");
    g(repo, "commit", "-q", "-m", "zaupna gradnja");
    const sledene = g(repo, "ls-files");
    assert.doesNotMatch(sledene, /zaupno-src|zaupno-gradnja\.sh/);
    assert.match(sledene, /zaupno\/prekrivalo\.tar\.gpg/);

    // tekac: cist klon (brez zaupnih datotek), koraki toka z bash -eo pipefail kot v Actions
    const tekac = path.join(e.baza, "tekac");
    g(e.baza, "clone", "-q", repo, tekac);
    assert.equal(existsSync(path.join(tekac, "zaupno-src")), false);
    const tok = koraki(await readFile(path.join(repo, ".github/workflows/zaupna-gradnja.yml"), "utf8"));
    const runnerTemp = path.join(e.baza, "runner-temp");
    await mkdir(runnerTemp);
    const kljucA = await readFile(path.join(e.mapaKljucev, IME_ZASEBNEGA_A), "utf8");
    const zazeni = (skripta: string, okolje: Record<string, string> = {}) =>
      execFileSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", skripta], { cwd: tekac, env: { PATH: process.env.PATH!, HOME: path.join(e.baza, "runner-dom"), RUNNER_TEMP: runnerTemp, ...okolje }, encoding: "utf8" });
    const [, prekrivalo, gradnja, izhodi] = tok;
    const javno: string[] = [];
    javno.push(zazeni(prekrivalo!.run!, { ZAUPNO_KLJUC: kljucA }));
    assert.equal(await readFile(path.join(tekac, "zaupno-src", "popravek.c"), "utf8"), "int neobjavljen_popravek_ranljivosti(void) { return 42; }\n");
    javno.push(zazeni(gradnja!.run!));
    javno.push(zazeni(izhodi!.run!));
    // javni dnevnik: samo izidi, nobene vrstice prekrivala
    const vse = javno.join("\n");
    assert.match(vse, /izid gradnje: 0/);
    assert.doesNotMatch(vse, /neobjavljen|gradim|izdelek/);
    const sifrirano = path.join(runnerTemp, "izhod", "izhodi.tar.gpg");
    assert.ok(!(await readFile(sifrirano)).includes(Buffer.from("gradim")));
    // tekac (kljuc A) izhodov ne prebere
    const h = await mkdtemp(path.join(e.shm, "a-"));
    await chmod(h, 0o700);
    execFileSync("gpg", ["--homedir", h, "--batch", "--quiet", "--import"], { input: kljucA });
    assert.throws(() => execFileSync("gpg", ["--homedir", h, "--batch", "--quiet", "--decrypt", sifrirano], { stdio: "pipe" }));
    execFileSync("gpgconf", ["--homedir", h, "--kill", "all"]);
    // lastnik prebere
    const o = await preberiZaupniIzid(e.root, { datoteka: sifrirano, kljuc: path.join(e.mapaKljucev, IME_ZASEBNEGA_B), izhodnaMapa: path.join(e.dom, "iz") }, e.odv);
    const x = path.join(e.baza, "x");
    await mkdir(x);
    execFileSync("tar", ["-xf", o.pot, "-C", x]);
    assert.match(await readFile(path.join(x, "dnevniki", "gradnja.txt"), "utf8"), /gradim 58/);
    assert.equal(await readFile(path.join(x, "izdelki", "paket.txt"), "utf8"), "izdelek\n");
  });

  it("korak izhodov pade, ce v repozitoriju ni lastnikov javni kljuc (podtaknjen kljuc)", async () => {
    const e = await okolje();
    const k = await pripraviKljuce(e.root, {}, e.odv);
    const tujec = await okolje();
    await pripraviKljuce(tujec.root, {}, tujec.odv);
    const tekac = path.join(e.baza, "tekac");
    await mkdir(path.join(tekac, "zaupno"), { recursive: true });
    await writeFile(path.join(tekac, "zaupno", "izhodi.pub.asc"), await readFile(path.join(tujec.root, "zaupno", "lastnik.pub.asc")));
    const tok = koraki(tokZaupneGradnje(k.lastnik.odtis, "g.sh"));
    const runnerTemp = path.join(e.baza, "rt");
    await mkdir(path.join(runnerTemp, "dnevniki"), { recursive: true });
    assert.throws(
      () => execFileSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", tok[3]!.run!], { cwd: tekac, env: { PATH: process.env.PATH!, RUNNER_TEMP: runnerTemp }, stdio: "pipe" }),
    );
    assert.equal(existsSync(path.join(runnerTemp, "izhod", "izhodi.tar.gpg")), false);
  });

  it("pregled pred potiskom ujame nesifrirano zaupno datoteko, kodo prekrivala, kljuc, IP naprave, domaco pot in ime (tudi v zgodovini)", async () => {
    const e = await okolje();
    const repo = await repozitorij(e.baza);
    await writeFile(path.join(repo, "skrito.c"), "static const char *zaupna_vrstica_prekrivala = \"x\";\n");
    await pripraviZaupnoGradnjo(e.root, { repo, zaupne: ["skrito.c"], skripta: "skrito.c" }, e.odv);
    assert.equal((await preglejPredPotiskom(e.root, { repo }, e.odv)).ok, true);
    // 1) zaupna datoteka prisilno dodana
    g(repo, "add", "-f", "skrito.c");
    let p = await preglejPredPotiskom(e.root, { repo }, e.odv);
    assert.ok(p.najdbe.some((n) => n.datoteka === "skrito.c" && n.vrsta === "nesifrirana zaupna datoteka"), JSON.stringify(p.najdbe));
    g(repo, "rm", "-q", "--cached", "skrito.c");
    // 2) vrstica prekrivala, IP, domaca pot, ime, kljuc v drugih datotekah
    await writeFile(path.join(repo, "kopija.c"), "  static const char *zaupna_vrstica_prekrivala = \"x\";\n");
    await writeFile(path.join(repo, "nastavitve.json"), `{"tv": "192.168.1.20", "pot": "${e.dom}/x"}\n`);
    await writeFile(path.join(repo, "avtor.txt"), `Avtor: ${IME.toUpperCase()}\n`);
    await writeFile(path.join(repo, "k.txt"), "-----BEGIN PGP PRIVATE KEY BLOCK-----\nabc\n");
    p = await preglejPredPotiskom(e.root, { repo }, e.odv);
    const vrste = new Set(p.najdbe.map((n) => `${n.datoteka}:${n.vrsta}`));
    for (const v of ["kopija.c:koda iz prekrivala", "nastavitve.json:IP naprave", "nastavitve.json:domaca pot ali ime", "avtor.txt:domaca pot ali ime", "k.txt:zasebni kljuc"]) assert.ok(vrste.has(v), `${v} ${JSON.stringify(p.najdbe)}`);
    assert.doesNotMatch(JSON.stringify(p.najdbe), /192\.168|abc|zaupna_vrstica/, "najdba ne nosi vsebine");
    // 3) skrivnost commitana in nato izbrisana: ostane v zgodovini, ki bi sla s potiskom
    for (const d of ["kopija.c", "nastavitve.json", "avtor.txt", "k.txt"]) await unlink(path.join(repo, d));
    await writeFile(path.join(repo, "zeton.txt"), "ghp_abcdefghijklmnopqrstuvwxyz0123\n");
    g(repo, "add", "zeton.txt");
    g(repo, "commit", "-q", "-m", "z");
    g(repo, "rm", "-q", "zeton.txt");
    g(repo, "commit", "-q", "-m", "brez");
    p = await preglejPredPotiskom(e.root, { repo }, e.odv);
    assert.ok(p.najdbe.some((n) => n.datoteka === "zeton.txt" && n.vir === "commit" && n.vrsta === "skrivnost"), JSON.stringify(p.najdbe));
    // navadne vrednosti niso najdbe (razlicica, javni IP, localhost)
    const cist = await repozitorij(e.baza, "cist");
    await writeFile(path.join(cist, "a.txt"), "verzija 10.2.3, streznik 8.8.8.8, 127.0.0.1, uporabnik ana\n");
    assert.equal((await preglejPredPotiskom(e.root, { repo: cist }, e.odv)).ok, true);
  });
});

describe("naloga 45: potisk in skrivnost samo z lastnikovim da", { concurrency: 1 }, () => {
  it("potisk: brez potrditve, z napacno ali ponovljeno zgostitvijo in po premiku veje zavrnjen; s potrditvijo brez --force", async () => {
    const e = await okolje();
    const repo = await repozitorij(e.baza);
    const gol = path.join(e.baza, "oddaljeni.git");
    execFileSync("git", ["init", "-q", "--bare", gol]);
    g(repo, "remote", "add", "origin", gol);
    const vrh = () => execFileSync("git", ["-C", gol, "rev-parse", "--verify", "-q", "refs/heads/zaupno"], { encoding: "utf8" }).trim();

    await assert.rejects(potisniZaupno(e.root, undefined, e.odv), /izrecnega da/);
    await assert.rejects(potisniZaupno(e.root, { potrjeno: true }, e.odv), /izrecnega da/);
    const pr = await predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "zaupno" }, e.odv);
    assert.match(pr.opis, /brez --force/);
    await assert.rejects(potisniZaupno(e.root, { id: pr.id, zgostitev: "0".repeat(64) }, e.odv), /ne ustreza/);
    assert.throws(vrh);
    // napacen poskus porabi predlog? ne: predlog ostane za pravo potrditev
    const izid = await potisniZaupno(e.root, { id: pr.id, zgostitev: pr.zgostitev }, e.odv);
    assert.equal(vrh(), izid.commit);
    await assert.rejects(potisniZaupno(e.root, { id: pr.id, zgostitev: pr.zgostitev }, e.odv), /ne ustreza/, "enkratna");
    // premik veje po predlogu
    const pr2 = await predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "zaupno" }, e.odv);
    await writeFile(path.join(repo, "b.txt"), "b\n");
    g(repo, "add", "b.txt");
    g(repo, "commit", "-q", "-m", "b");
    await assert.rejects(potisniZaupno(e.root, { id: pr2.id, zgostitev: pr2.zgostitev }, e.odv), /premaknila/);
    // potek
    const pr3 = await predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "zaupno" }, e.odv);
    await assert.rejects(potisniZaupno(e.root, { id: pr3.id, zgostitev: pr3.zgostitev }, { ...e.odv, zdaj: () => Date.now() + 11 * 60_000 }), /ne ustreza/);
    // pregled pred potiskom ustavi potisk
    await writeFile(path.join(repo, "tv.txt"), "192.168.1.30\n");
    g(repo, "add", "tv.txt");
    g(repo, "commit", "-q", "-m", "tv");
    const pr4 = await predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "zaupno" }, e.odv);
    await assert.rejects(potisniZaupno(e.root, { id: pr4.id, zgostitev: pr4.zgostitev }, e.odv), /Pregled pred potiskom/);
    assert.equal(vrh(), izid.commit);
    // ni --force: oddaljena veja naprej, lokalna zgodovina drugacna -> zavrnjeno
    const drugi = path.join(e.baza, "drugi");
    g(e.baza, "clone", "-q", "-b", "zaupno", gol, drugi);
    await writeFile(path.join(drugi, "c.txt"), "c\n");
    g(drugi, "add", "c.txt");
    g(drugi, "commit", "-q", "-m", "c");
    g(drugi, "push", "-q", "origin", "zaupno");
    g(repo, "reset", "-q", "--hard", izid.commit);
    await writeFile(path.join(repo, "d.txt"), "d\n");
    g(repo, "add", "d.txt");
    g(repo, "commit", "-q", "-m", "d");
    const pr5 = await predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "zaupno" }, e.odv);
    await assert.rejects(potisniZaupno(e.root, { id: pr5.id, zgostitev: pr5.zgostitev }, e.odv), /brez --force/);
  });

  it("gh secret set: brez potrditve lazni gh ni poklican; s potrditvijo kljuc A gre SAMO prek stdin (ne v argumente)", async () => {
    const e = await okolje();
    await pripraviKljuce(e.root, {}, e.odv);
    const gh = path.join(e.baza, "lazni-gh");
    const zapis = path.join(e.baza, "gh-klici");
    await writeFile(gh, `#!/bin/bash\nprintf '%s\\n' "$@" > '${zapis}.argv'\ncat > '${zapis}.stdin'\nenv > '${zapis}.env'\n`, { mode: 0o755 });
    const odv = { ...e.odv, gh };
    await assert.rejects(nastaviSkrivnostCI(e.root, undefined, {}, odv), /izrecnega da/);
    assert.equal(existsSync(`${zapis}.argv`), false);
    // potrditev potiska ne velja za skrivnost
    const repo = await repozitorij(e.baza);
    const prP = await predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "x" }, odv);
    await assert.rejects(nastaviSkrivnostCI(e.root, { id: prP.id, zgostitev: prP.zgostitev }, {}, odv), /ne ustreza/);
    assert.equal(existsSync(`${zapis}.argv`), false);

    const pr = await predlagajDejanje(e.root, { vrsta: "skrivnost", repozitorij: "primer/zaupna-gradnja" }, odv);
    assert.match(pr.opis, /ZAUPNO_KLJUC.*zaupno.*primer\/zaupna-gradnja/);
    await nastaviSkrivnostCI(e.root, { id: pr.id, zgostitev: pr.zgostitev }, {}, odv);
    const kljuc = await readFile(path.join(e.mapaKljucev, IME_ZASEBNEGA_A), "utf8");
    assert.equal(await readFile(`${zapis}.stdin`, "utf8"), kljuc);
    const argv = await readFile(`${zapis}.argv`, "utf8");
    assert.deepEqual(argv.trim().split("\n"), ["secret", "set", "ZAUPNO_KLJUC", "--env", "zaupno", "-R", "primer/zaupna-gradnja"]);
    const envIzpis = await readFile(`${zapis}.env`, "utf8");
    for (const t of await teloKljuca(path.join(e.mapaKljucev, IME_ZASEBNEGA_A))) assert.ok(!argv.includes(t) && !envIzpis.includes(t));
    // tuj kljuc (ne A te Line) se ne poslje
    const pr2 = await predlagajDejanje(e.root, { vrsta: "skrivnost", repozitorij: "primer/zaupna-gradnja" }, odv);
    await writeFile(`${zapis}.stdin`, "");
    await assert.rejects(nastaviSkrivnostCI(e.root, { id: pr2.id, zgostitev: pr2.zgostitev }, { kljuc: path.join(e.mapaKljucev, IME_ZASEBNEGA_B) }, odv), /ni kljuc A/);
    assert.equal(await readFile(`${zapis}.stdin`, "utf8"), "");
    assert.deepEqual(await readdir(e.shm), []);
  });
});
