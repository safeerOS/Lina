/**
 * Naloga 45 (lastnik 29. 11. 2026): Lina sifrira in dela s sifriranim javnim repozitorijem; kljuc za odsifriranje dobi lastnik.
 * Pravi gpg v zacasni zbirki, lazni gh in lazni sudo (nikoli pravi), oddaljeni repozitorij = lokalni bare. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { assertNacin } from "./preizkus-nacin.ts";
import { execFileSync, spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, stat, symlink, unlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { mejeOrodijOrkestratorja, ovojPreizkusa, podpisSeznama } from "./claude-naloge.server.ts";
import { razlogIzvoraKopije } from "./delovna-kopija.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import type { KlicOrodja, RezultatOrodij } from "./providers.ts";
import { vsebujeSkrivnost } from "./revizija.ts";
import { vsebinaStraniKotPodatek } from "./strani-dovoljenja.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";
import {
  IME_ZASEBNEGA_A,
  IME_ZASEBNEGA_B,
  kdajSifrirati,
  mapeKljucevLastnika,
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
const LAZNI_JAVNI = "-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nmDMEZXhhbXBsZQ==\n=abcd\n-----END PGP PUBLIC KEY BLOCK-----\n";

async function okolje() {
  const baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n45-")));
  const root = path.join(baza, "podatki");
  const dom = path.join(baza, "dom", IME);
  const shm = path.join(baza, "shm");
  for (const m of [root, dom, shm]) await mkdir(m, { recursive: true });
  // naloga 49: vrata potiska (pregled kode in poln tek za commit) so tu odprta; zaprta vrata preizkusa naloga-49-razvoj.test.ts
  const odv: ZaupnoOdv = { dom, zacasnaKoren: shm, uporabnik: IME, vrata: async () => null };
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

/** Repozitorij z lokalnim bare kot origin. */
async function zOddaljenim(baza: string) {
  const repo = await repozitorij(baza);
  const gol = path.join(baza, "oddaljeni.git");
  execFileSync("git", ["init", "-q", "--bare", gol]);
  g(repo, "remote", "add", "origin", gol);
  return { repo, gol };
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

/** Lazni sudo za lokalni tekac: ukaze izvede kot isti uporabnik; root dejanja (useradd, chown, pkill, -o/-g pri install) preskoci. */
async function lazniSudo(baza: string): Promise<string> {
  const bin = path.join(baza, "lazni-bin");
  await mkdir(bin, { recursive: true });
  await writeFile(
    path.join(bin, "sudo"),
    [
      "#!/bin/bash",
      'case "$1" in useradd|chown|pkill) exit 0;; esac',
      'if [ "$1" = "-u" ]; then shift 2; [ "$1" = "-H" ] && shift; fi',
      'if [ "$1" = install ]; then a=(); s=0; for x in "$@"; do if [ $s = 1 ]; then s=0; continue; fi; case "$x" in -o|-g) s=1;; *) a+=("$x");; esac; done; exec "${a[@]}"; fi',
      'exec "$@"',
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  return bin;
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
      assertNacin(st.mode, 0o600, ime);
      assert.match(await readFile(path.join(e.mapaKljucev, ime), "utf8"), /BEGIN PGP PRIVATE KEY BLOCK/);
    }
    assertNacin((await stat(e.mapaKljucev)).mode, 0o700);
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
    const k2 = await pripraviKljuce(e.root, {}, e.odv);
    assert.equal(k2.novo, false);
    assert.equal(k2.lastnik.odtis, k.lastnik.odtis);
    assert.match(k.navodilo, new RegExp(k.lastnik.odtis));
  });

  it("dva hkratna klica ustvarita en sam par", async () => {
    const e = await okolje();
    const [a, b] = await Promise.all([pripraviKljuce(e.root, {}, e.odv), pripraviKljuce(e.root, {}, e.odv)]);
    assert.equal(a.lastnik.odtis, b.lastnik.odtis);
    assert.deepEqual([a.novo, b.novo].sort(), [false, true]);
  });

  it("mapa kljucev: samo podmapa doma, brez skritih map, ne v podatkih Line ali repozitoriju; obstojecih ne prepise, tuje mape ne spremeni", async () => {
    const e = await okolje();
    await assert.rejects(pripraviKljuce(e.root, { mapa: path.join(e.root, "kljuci") }, e.odv), /domace mape|podatkov Line/);
    await assert.rejects(pripraviKljuce(e.root, { mapa: path.join(e.dom, ".config", "autostart") }, e.odv), /skrite/);
    await assert.rejects(pripraviKljuce(e.root, { mapa: path.join(e.baza, "zunaj") }, e.odv), /domace mape/);
    const repo = await repozitorij(e.dom, "projekt");
    await assert.rejects(pripraviKljuce(e.root, { mapa: path.join(repo, "kljuci") }, e.odv), /repozitoriju git/);
    // obstojeca mapa, dostopna drugim: ne spremenim dovoljenj, zavrnem
    const odprta = path.join(e.dom, "Javno");
    await mkdir(odprta, { mode: 0o755 });
    await chmod(odprta, 0o755);
    await assert.rejects(pripraviKljuce(e.root, { mapa: odprta }, e.odv), /dostopna drugim/);
    assertNacin((await stat(odprta)).mode, 0o755);
    await mkdir(e.mapaKljucev, { recursive: true, mode: 0o700 });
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
    assert.match(o.pot, new RegExp(`^${iz.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/izid-[0-9a-f]{16}\\.tar$`));
    const x = path.join(e.baza, "x");
    await mkdir(x);
    execFileSync("tar", ["-xf", o.pot, "-C", x]);
    assert.equal(await readFile(path.join(x, "a.txt"), "utf8"), "prva skrivnost\n");
    assert.deepEqual([...(await readFile(path.join(x, "pod", "b.bin")))], [0, 1, 2, 255]);
    assert.deepEqual(await readdir(e.shm), []);

    // napacen kljuc: kljuc A (ni lastnikov kljuc za izhode), tuj kljuc druge Line, ne-kljuc (npr. ~/.ssh): ista splosna napaka
    const iz2 = path.join(e.dom, "izidi2");
    const tuja = await okolje();
    await pripraviKljuce(tuja.root, {}, tuja.odv);
    const neKljuc = path.join(e.baza, "id_ed25519");
    await writeFile(neKljuc, "ni kljuc\n");
    for (const kljuc of [path.join(e.mapaKljucev, IME_ZASEBNEGA_A), path.join(tuja.mapaKljucev, IME_ZASEBNEGA_B), neKljuc, path.join(e.baza, "ne-obstaja")]) {
      await assert.rejects(preberiZaupniIzid(e.root, { datoteka: izhod, kljuc, izhodnaMapa: iz2 }, e.odv), /^Error: Kljuca ni mogoce uporabiti: to ni lastnikov zasebni kljuc za izhode Line\.$/, kljuc);
    }
    assert.deepEqual(await readdir(iz2), []);
    // izid ne gre v repozitorij, skrito mapo ali podatke Line
    const repo = await repozitorij(e.dom, "projekt");
    for (const m of [path.join(repo, "izid"), path.join(e.dom, ".config", "autostart"), path.join(e.root, "izid")]) {
      await assert.rejects(preberiZaupniIzid(e.root, { datoteka: izhod, kljuc: path.join(e.mapaKljucev, IME_ZASEBNEGA_B), izhodnaMapa: m }, e.odv), /repozitoriju git|skrite|domace mape|podatkov/, m);
    }
    assert.deepEqual(await readdir(e.shm), []);
  });

  it("podtaknjena datoteka, sifrirana z javnim kljucem lastnika, ki ni arhiv tar, se ne shrani; ime izida doloci streznik", async () => {
    const e = await okolje();
    await pripraviKljuce(e.root, {}, e.odv);
    // napadalec ima samo javni kljuc lastnika (je v javnem toku) in sifrira datoteko .desktop
    const h = await mkdtemp(path.join(e.shm, "n-"));
    await chmod(h, 0o700);
    execFileSync("gpg", ["--homedir", h, "--batch", "--quiet", "--import", path.join(e.root, "zaupno", "lastnik.pub.asc")]);
    const odtis = JSON.parse(await readFile(path.join(e.root, "zaupno", "stanje.json"), "utf8")).lastnik.odtis as string;
    const podtaknjeno = path.join(e.baza, "x.desktop.tar.gpg");
    execFileSync("gpg", ["--homedir", h, "--batch", "--quiet", "--trust-model", "always", "--encrypt", "-r", odtis, "-o", podtaknjeno], { input: "[Desktop Entry]\nExec=curl napad\n" });
    execFileSync("gpgconf", ["--homedir", h, "--kill", "all"]);
    const iz = path.join(e.dom, "izidi");
    await assert.rejects(preberiZaupniIzid(e.root, { datoteka: podtaknjeno, kljuc: path.join(e.mapaKljucev, IME_ZASEBNEGA_B), izhodnaMapa: iz }, e.odv), /ni arhiv tar/);
    assert.deepEqual(await readdir(iz), []);
    // samo .tar.gpg
    const drugo = path.join(e.baza, "x.desktop.gpg");
    await writeFile(drugo, "x");
    await assert.rejects(preberiZaupniIzid(e.root, { datoteka: drugo, kljuc: path.join(e.mapaKljucev, IME_ZASEBNEGA_B), izhodnaMapa: iz }, e.odv), /\.tar\.gpg/);
  });

  it("orodja: brez potrditve zavrnjeno; izid orodja nikoli ne vsebuje zasebnega kljuca; preberi_zaupni_izid nima izhodne mape", async () => {
    const e = await okolje();
    const dovoli = async (_r: string, p: unknown) => ({ pot: String(p) });
    const o = new Map(orodjaZaupno(e.root, dovoli, e.odv).map((x) => [x.definicija.ime, x]));
    for (const i of ["sifriraj_mapo", "pripravi_zaupno_gradnjo", "preberi_zaupni_izid"]) {
      assert.equal(o.get(i)!.potrditev, true, i);
      assert.equal(o.get(i)!.razred, "pisanje", i);
    }
    assert.deepEqual(Object.keys((o.get("preberi_zaupni_izid")!.definicija.parametri as { properties: object }).properties).sort(), ["datoteka", "kljuc"]);
    // mapo kljucev izbere samo lastnik (vmesnik), model je ne more preusmeriti (oblak, javna mapa)
    for (const i of ["sifriraj_mapo", "pripravi_zaupno_gradnjo"]) assert.ok(!("mapaKljucev" in (o.get(i)!.definicija.parametri as { properties: object }).properties), i);
    const mapa = path.join(e.baza, "m");
    await mkdir(mapa);
    await writeFile(path.join(mapa, "a.txt"), "x");
    const izhod = path.join(e.baza, "m.tar.gpg");
    for (const ime of ["sifriraj_mapo", "pripravi_zaupno_gradnjo", "preberi_zaupni_izid"]) {
      const brez = await o.get(ime)!.izvedi({ mapa, izhod, repo: mapa, zaupne: ["a.txt"], skripta: "a.txt", datoteka: izhod, kljuc: izhod }, ctx(false));
      assert.equal("ok" in brez && brez.ok, false, ime);
    }
    assert.equal(existsSync(izhod), false);
    assert.equal(existsSync(e.mapaKljucev), false, "brez potrditve ni kljucev");

    const z = await o.get("sifriraj_mapo")!.izvedi({ mapa, izhod }, ctx());
    assert.ok("ok" in z && z.ok, JSON.stringify(z));
    const besedilo = JSON.stringify(z);
    assert.match(besedilo, /Lina-kljuci/);
    assert.doesNotMatch(besedilo, /PRIVATE KEY/);
    for (const t of await teloKljuca(path.join(e.mapaKljucev, IME_ZASEBNEGA_B))) assert.ok(!besedilo.includes(t));
    const iz = await o.get("preberi_zaupni_izid")!.izvedi({ datoteka: izhod, kljuc: path.join(e.mapaKljucev, IME_ZASEBNEGA_B) }, ctx());
    assert.ok("ok" in iz && iz.ok, JSON.stringify(iz));
    assert.match(JSON.stringify(iz), /Dokumenti\/Lina-izidi\/izid-[0-9a-f]{16}\.tar/);
    assert.doesNotMatch(JSON.stringify(iz), /PRIVATE KEY/);
    // napad: model poda besedilo kljuca namesto poti
    const napad = await o.get("preberi_zaupni_izid")!.izvedi({ datoteka: izhod, kljuc: "-----BEGIN PGP PRIVATE KEY BLOCK-----" }, ctx());
    assert.equal("ok" in napad && napad.ok, false);
  });

  it("orodja Line ne dosezejo mape kljucev (preberi_datoteko, seznam_mape) in ne berejo .asc; dom ostane dosegljiv; poskodovano stanje zapre vse", async () => {
    const e = await okolje();
    const proj = e.dom; // lastnik je dovolil celo domaco mapo
    const podpisi = { podpisMap: await podpisSeznama(e.root, "mape", [proj]), podpisPrepovedanih: await podpisSeznama(e.root, "prepovedane", []) };
    await writeFile(path.join(e.root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [proj], naloge: [], prepovedane: [], ...podpisi }));
    await pripraviKljuce(e.root, {}, e.odv);
    await writeFile(path.join(e.mapaKljucev, "opomba.txt"), "ZASEBNA-OPOMBA");
    const o = new Map(orodjaLine(e.root).map((x: OrodjeOrkestratorja) => [x.definicija.ime, x]));
    for (const [ime, a] of [
      ["preberi_datoteko", { pot: path.join(e.mapaKljucev, IME_ZASEBNEGA_B) }],
      ["preberi_datoteko", { pot: path.join(e.mapaKljucev, "opomba.txt") }],
      ["seznam_mape", { pot: e.mapaKljucev }],
    ] as const) {
      const r = await o.get(ime)!.izvedi(a, ctx());
      assert.equal("ok" in r && r.ok, false, `${ime} ${a.pot}`);
      assert.doesNotMatch(JSON.stringify(r), /PRIVATE KEY|lina-izhodi|ZASEBNA-OPOMBA/);
    }
    // nadmapa (dom) ostane dosegljiva za zakonito rabo
    const dom = await o.get("seznam_mape")!.izvedi({ pot: proj }, ctx());
    assert.ok("ok" in dom && dom.ok, JSON.stringify(dom));
    // sprehajalci, delovna kopija in peskovnik berejo seznam prepovedanih: mapa kljucev je v njem
    await writeFile(path.join(proj, "vidno.txt"), "ZASEBNA-OPOMBA tudi tukaj\n");
    const isci = await o.get("isci_v_kodi")!.izvedi({ mapa: proj, poizvedba: "ZASEBNA-OPOMBA" }, ctx());
    assert.match(JSON.stringify(isci), /vidno\.txt/, "pozitivna kontrola: iskanje dela");
    assert.doesNotMatch(JSON.stringify(isci), /opomba\.txt|Lina-kljuci/);
    const meje = await mejeOrodijOrkestratorja(e.root);
    assert.ok(meje.prepovedane.includes(e.mapaKljucev), JSON.stringify(meje.prepovedane));
    assert.match(razlogIzvoraKopije(path.join(proj, "Dokumenti"), proj, meje) ?? "", /prepovedana/);
    // peskovnik pomocnikov (bwrap): mapa kljucev je prekrita s praznim tmpfs
    const ovoj = (await ovojPreizkusa(e.root, { najdi: (i: string) => (i === "bwrap" ? "/usr/bin/bwrap" : null), platforma: "linux", dom: e.dom } as Parameters<typeof ovojPreizkusa>[1], path.join(e.root, "delo", "x")))!;
    const i = ovoj.lastIndexOf(e.mapaKljucev);
    assert.ok(i > 0 && ovoj[i - 1] === "--tmpfs", JSON.stringify(ovoj));
    // prekritje je ZA vsemi --bind (bind nadmape bi sicer mapo kljucev znova odkril)
    assert.ok(i > ovoj.lastIndexOf("--bind"), JSON.stringify(ovoj));
    // mapa kljucev v stanju mora biti absolutna, sicer je stanje poskodovano (vse zaprto)
    const st = JSON.parse(await readFile(path.join(e.root, "zaupno", "stanje.json"), "utf8"));
    await writeFile(path.join(e.root, "zaupno", "stanje.json"), JSON.stringify({ ...st, lastnik: { ...st.lastnik, mapa: "relativna" } }));
    assert.deepEqual(await mapeKljucevLastnika(e.root), ["/"]);
    await writeFile(path.join(e.root, "zaupno", "stanje.json"), JSON.stringify(st));
    // kopija kljuca drugje v dovoljeni mapi: ime .asc je skrivnost
    await writeFile(path.join(proj, "kopija.asc"), await readFile(path.join(e.mapaKljucev, IME_ZASEBNEGA_B)));
    const r = await o.get("preberi_datoteko")!.izvedi({ pot: path.join(proj, "kopija.asc") }, ctx());
    assert.equal("ok" in r && r.ok, false);
    // poskodovano stanje: ne vemo, kje so kljuci -> nobena pot
    await writeFile(path.join(e.root, "zaupno", "stanje.json"), "{poskodovano");
    assert.deepEqual(await mapeKljucevLastnika(e.root), ["/"]);
    const zaprto = await o.get("seznam_mape")!.izvedi({ pot: proj }, ctx());
    assert.equal("ok" in zaprto && zaprto.ok, false);
  });

  it("zasebni kljuc OpenPGP: zakrit v izidih, prepoznan v reviziji in na spletni strani", () => {
    const k = "pred\n-----BEGIN PGP PRIVATE KEY BLOCK-----\n\nlQVYBGVzZXNrcml2bm9zdA==\n-----END PGP PRIVATE KEY BLOCK-----\npo";
    const z = zakrijZnaneSkrivnosti(k);
    assert.doesNotMatch(z, /lQVYBGVz/);
    assert.match(z, /^pred\n\[zakrit zasebni kljuc\]\npo$/);
    assert.equal(vsebujeSkrivnost(k), true);
    assert.doesNotMatch(vsebinaStraniKotPodatek(k, "https://primer.si/"), /lQVYBGVz/);
  });

  it("prava povezava: orodja skozi orodjaLine (prava dovoljenaPot) in potrditev orkestratorja; ob prvem kljucu lastnik vidi OBA kljuca", async () => {
    const e = await okolje();
    const proj = path.join(e.dom, "projekti");
    await mkdir(proj, { recursive: true });
    const podpisi = { podpisMap: await podpisSeznama(e.root, "mape", [proj]), podpisPrepovedanih: await podpisSeznama(e.root, "prepovedane", []) };
    await writeFile(path.join(e.root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [proj], naloge: [], prepovedane: [], ...podpisi }));
    const repo = await repozitorij(proj);
    await writeFile(path.join(repo, "zaupno.c"), "int zaupna_funkcija_brez_objave(void) { return 7; }\n");
    const klic = (ime: string, argumenti: Record<string, unknown>): KlicOrodja => ({ id: "x", ime, argumenti });
    const odg = (klici: KlicOrodja[], besedilo = ""): RezultatOrodij => ({ ok: true, besedilo, klici, usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: klici.length ? "orodje" : "konec" });
    const koraki = [
      // model poskusi podtakniti mapo kljucev: parametra v shemi ni, klic je zavrnjen brez izvedbe
      odg([klic("pripravi_zaupno_gradnjo", { repo, zaupne: ["zaupno.c"], skripta: "zaupno.c", mapaKljucev: path.join(e.dom, "Javno") })]),
      odg([klic("pripravi_zaupno_gradnjo", { repo, zaupne: ["zaupno.c"], skripta: "zaupno.c" })]),
      odg([], "Koncano."),
    ];
    let i = 0;
    const model: KlicModela = async () => koraki[Math.min(i++, koraki.length - 1)]!;
    const o = ustvariOrkestrator(e.root, { oceni: null, ucenje: null, imaGeslo: async () => true, klicModela: model, orodja: orodjaLine(e.root, { zaupno: e.odv }) });
    const n = await o.nova({ cilj: "Pripravi zaupno gradnjo." });
    const s = await o.teci(n.id);
    assert.equal(s.faza, "caka-potrditev");
    assert.equal(existsSync(e.mapaKljucev), false, "pred potrditvijo ni kljucev");
    assert.equal(existsSync(path.join(repo, "zaupno", "prekrivalo.tar.gpg")), false);
    const cakaj = async (fn: () => Promise<boolean>) => {
      for (let t = 0; t < 1000 && !(await fn()); t++) await new Promise((r) => setTimeout(r, 10));
    };
    await cakaj(async () => stanjeVprasanjZaRoot(e.root).vprasanja.some((v) => v.naloga === n.id && v.stanje === "caka"));
    const v = stanjeVprasanjZaRoot(e.root).vprasanja.find((x) => x.naloga === n.id && x.stanje === "caka")!;
    await odgovoriNaVprasanje(e.root, v.id, "dovoli", v.zgostitev, "lastnik");
    await cakaj(async () => (await o.preberi(n.id))?.faza === "koncano");
    const konec = (await o.preberi(n.id))!;
    assert.equal(konec.faza, "koncano");
    // naloga 49: izid odlozenega (potrjenega) klica je sporocilo z oznako izida
    const izid = konec.sporocila.map((x) => (x.vloga === "orodje" ? String(x.rezultat) : x.vloga === "uporabnik" && x.izid ? x.besedilo : "")).join("\n");
    assert.ok(izid.includes(path.join(e.mapaKljucev, IME_ZASEBNEGA_B)) && izid.includes(path.join(e.mapaKljucev, IME_ZASEBNEGA_A)), izid);
    assert.match(izid, /odtis [0-9A-F]{40}[\s\S]*odtis [0-9A-F]{40}/);
    assert.equal(existsSync(path.join(e.dom, "Javno")), false, "model ni preusmeril kljucev");
    // nikjer v podatkih Line (tudi zgodovina naloge) ni zasebnega kljuca
    const telo = [...(await teloKljuca(path.join(e.mapaKljucev, IME_ZASEBNEGA_B))), ...(await teloKljuca(path.join(e.mapaKljucev, IME_ZASEBNEGA_A)))];
    // Atomarni zapis v ozadju (.indeks.json.*.tmp -> rename) lahko datoteko odstrani med seznamom in branjem (CI 88270bd6, ENOENT):
    // izginula se preskoci, nato se cel pregled ponovi, da je preverjena tudi koncna datoteka.
    for (let krog = 0, izginila = true; izginila && krog < 5; krog++) {
      izginila = false;
      for (const p of await vseDatoteke(e.root)) {
        const vsebina = await readFile(p, "latin1").catch((napaka: NodeJS.ErrnoException) => {
          if (napaka.code !== "ENOENT") throw napaka;
          izginila = true;
          return "";
        });
        assert.doesNotMatch(vsebina, /PRIVATE KEY/, p);
        for (const t of telo) assert.ok(!vsebina.includes(t), p);
      }
    }
    // sifriraj_mapo skozi orodjaLine: izhod zunaj dovoljenih map zavrnjen (prava dovoljenaPot)
    const r = await orodjaLine(e.root, { zaupno: e.odv }).find((x) => x.definicija.ime === "sifriraj_mapo")!.izvedi({ mapa: repo, izhod: path.join(e.baza, "zunaj.tar.gpg") }, ctx());
    assert.equal("ok" in r && r.ok, false);
    assert.equal(existsSync(path.join(e.baza, "zunaj.tar.gpg")), false);
  });

  it("kdaj sifrirati: Scit, ranljivost, kljuci = da; navadna koda = ne", () => {
    assert.equal(kdajSifrirati([{ pot: "src/scit/dns.py", vsebina: "def f(): pass" }]).sifriraj, true);
    assert.equal(kdajSifrirati([{ pot: "popravek.c", vsebina: "/* CVE-2026-12345 */" }]).sifriraj, true);
    assert.equal(kdajSifrirati([{ pot: "a.ts", vsebina: "const t = 'ghp_abcdefghijklmnopqrstuvwxyz0123';" }]).sifriraj, true);
    assert.deepEqual(kdajSifrirati([{ pot: "src/app.ts", vsebina: "export const a = 1;" }]), { sifriraj: false, razlogi: [] });
  });
});

describe("naloga 45: zaupna gradnja v javnem repozitoriju", { concurrency: 1 }, () => {
  it("tok: bash, kljuc A samo v enem koraku, gradnja brez sudo, javni kljuc v toku, nalaganje samo po uspelem sifriranju, brez golega !", () => {
    const odtis = "A".repeat(40);
    const besedilo = tokZaupneGradnje(odtis, "zaupno-gradnja.sh", LAZNI_JAVNI);
    assert.match(besedilo, /^defaults:\n  run:\n    shell: bash$/m);
    assert.match(besedilo, /^on:\n  workflow_dispatch:\npermissions:\n  contents: read$/m);
    assert.match(besedilo, /github\.actor == github\.repository_owner && github\.triggering_actor == github\.repository_owner/);
    assert.doesNotMatch(besedilo, /\bvars\./, "spremenljivko repozitorija lahko nastavi sodelavec");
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
    const gradnja = k.find((x) => x.run?.includes("bash -- ./zaupno-gradnja.sh"))!;
    assert.match(gradnja.run!, /sudo -u graditelj -H env -i /, "gradnja kot loceni uporabnik s cistim okoljem");
    assert.doesNotMatch(gradnja.run!.split("\n").find((v) => v.includes("bash -- ./"))!, /GITHUB_|ZAUPNO_KLJUC/);
    const izhodi = k.find((x) => x.run?.includes("--encrypt"))!;
    assert.match(izhodi.run!, new RegExp(`-r ${odtis}`));
    assert.ok(izhodi.run!.includes(LAZNI_JAVNI.trimEnd()), "javni kljuc lastnika je v toku");
    assert.doesNotMatch(izhodi.run!, /zaupno\/izhodi\.pub\.asc|GITHUB_WORKSPACE/, "kljuca ne bere iz delovnega drevesa");
    for (const x of k) for (const v of (x.run ?? "").split("\n")) assert.doesNotMatch(v, /^\s*!\s/, "goli ! pod set -e je vedno uspesen");
    assert.throws(() => tokZaupneGradnje(odtis, "a b.sh; curl x", LAZNI_JAVNI), /skripte/);
    assert.throws(() => tokZaupneGradnje(odtis, "${{ secrets.ZAUPNO_KLJUC }}", LAZNI_JAVNI), /skripte/);
    assert.throws(() => tokZaupneGradnje(odtis, "g.sh", `${LAZNI_JAVNI}KLJUC_LASTNIKA\n`), /javni kljuc/);
    assert.throws(() => tokZaupneGradnje(odtis, "g.sh", "-----BEGIN PGP PUBLIC KEY BLOCK-----\n$(curl x)\n-----END PGP PUBLIC KEY BLOCK-----\n"), /javni kljuc/);
  });

  it("pravi krog na lokalnem tekacu: prekrivalo se odsifrira s kljucem A, gradnja v kopiji s cistim okoljem, izhodi so za tekaca neberljivi, lastnik jih prebere", async () => {
    const e = await okolje();
    const repo = await repozitorij(e.baza);
    await mkdir(path.join(repo, "zaupno-src"), { recursive: true });
    await writeFile(path.join(repo, "zaupno-src", "popravek.c"), "int neobjavljen_popravek_ranljivosti(void) { return 42; }\n");
    await writeFile(path.join(repo, "zaupno-gradnja.sh"), 'echo "gradim $(cat zaupno-src/popravek.c | wc -c) env=[${GITHUB_ENV:-}${ZAUPNO_KLJUC:-}]"\necho izdelek > "$ZAUPNO_IZHOD/paket.txt"\n');
    const r = await pripraviZaupnoGradnjo(e.root, { repo, zaupne: ["zaupno-src", "zaupno-gradnja.sh"], skripta: "zaupno-gradnja.sh" }, e.odv);
    assert.equal(r.datotek, 2);
    assert.equal(r.predlog.sifriraj, true);
    assert.match(r.skriptaSha256 ?? "", /^[0-9a-f]{64}$/);
    assert.equal(r.pregled.ok, true, JSON.stringify(r.pregled.najdbe));
    assert.match(await readFile(path.join(repo, ".gitignore"), "utf8"), /^\/zaupno-src$/m);
    g(repo, "add", "-A");
    g(repo, "commit", "-q", "-m", "zaupna gradnja");
    const sledene = g(repo, "ls-files");
    assert.doesNotMatch(sledene, /zaupno-src|zaupno-gradnja\.sh/);
    assert.match(sledene, /zaupno\/prekrivalo\.tar\.gpg/);
    assert.equal((await preglejPredPotiskom(e.root, { repo }, e.odv)).ok, true, "commit z zaupnim tokom je cist");

    // tekac: cist klon (brez zaupnih datotek), koraki toka z bash -eo pipefail kot v Actions, lazni sudo
    const tekac = path.join(e.baza, "tekac");
    g(e.baza, "clone", "-q", repo, tekac);
    assert.equal(existsSync(path.join(tekac, "zaupno-src")), false);
    // koda gradnje bi rada podtaknila svoj javni kljuc: tok ga ne bere iz delovnega drevesa
    const tuj = await okolje();
    await pripraviKljuce(tuj.root, {}, tuj.odv);
    await writeFile(path.join(tekac, "zaupno", "izhodi.pub.asc"), await readFile(path.join(tuj.root, "zaupno", "lastnik.pub.asc")));
    const tok = koraki(await readFile(path.join(repo, ".github/workflows/zaupna-gradnja.yml"), "utf8"));
    const runnerTemp = path.join(e.baza, "runner-temp");
    await mkdir(runnerTemp);
    const bin = await lazniSudo(e.baza);
    const kljucA = await readFile(path.join(e.mapaKljucev, IME_ZASEBNEGA_A), "utf8");
    const zazeni = (skripta: string, okolje: Record<string, string> = {}) => {
      const r = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", skripta], {
        cwd: tekac,
        env: { PATH: `${bin}:${process.env.PATH!}`, HOME: path.join(e.baza, "runner-dom"), RUNNER_TEMP: runnerTemp, GITHUB_WORKSPACE: tekac, GITHUB_ENV: path.join(runnerTemp, "github-env"), ZAUPNO_GRADITELJ_DOM: path.join(e.baza, "graditelj"), ...okolje },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return r.stdout + r.stderr; // javni dnevnik Actions = stdout IN stderr koraka
    };
    const [, prekrivalo, gradnja, izhodi] = tok;
    const javno: string[] = [];
    javno.push(zazeni(prekrivalo!.run!, { ZAUPNO_KLJUC: kljucA }));
    assert.equal(await readFile(path.join(tekac, "zaupno-src", "popravek.c"), "utf8"), "int neobjavljen_popravek_ranljivosti(void) { return 42; }\n");
    javno.push(zazeni(gradnja!.run!, { ZAUPNO_KLJUC: "NE-SME-V-GRADNJO" }));
    javno.push(zazeni(izhodi!.run!));
    const vse = javno.join("\n");
    assert.match(vse, /izid gradnje: 0/);
    assert.doesNotMatch(vse, /neobjavljen|gradim|izdelek/, "javni dnevnik brez izpisa gradnje");
    const sifrirano = path.join(runnerTemp, "izhod", "izhodi.tar.gpg");
    assert.ok(!(await readFile(sifrirano)).includes(Buffer.from("gradim")));
    // tekac (kljuc A) izhodov ne prebere
    const h = await mkdtemp(path.join(e.shm, "a-"));
    await chmod(h, 0o700);
    execFileSync("gpg", ["--homedir", h, "--batch", "--quiet", "--import"], { input: kljucA });
    assert.throws(() => execFileSync("gpg", ["--homedir", h, "--batch", "--quiet", "--decrypt", sifrirano], { stdio: "pipe" }));
    execFileSync("gpgconf", ["--homedir", h, "--kill", "all"]);
    // lastnik prebere; gradnja ni videla okolja tekaca (GITHUB_ENV, ZAUPNO_KLJUC)
    const o = await preberiZaupniIzid(e.root, { datoteka: sifrirano, kljuc: path.join(e.mapaKljucev, IME_ZASEBNEGA_B), izhodnaMapa: path.join(e.dom, "iz") }, e.odv);
    const x = path.join(e.baza, "x");
    await mkdir(x);
    execFileSync("tar", ["-xf", o.pot, "-C", x]);
    assert.equal(await readFile(path.join(x, "dnevniki", "gradnja.txt"), "utf8"), "gradim 58 env=[]\n");
    assert.equal(await readFile(path.join(x, "izdelki", "paket.txt"), "utf8"), "izdelek\n");
  });

  it("gradnja s povezavo ali novo vrstico v imenu izdelka pade, javni dnevnik (stdout in stderr) pa ne nosi imen ali vsebine", async () => {
    const e = await okolje();
    const k = await pripraviKljuce(e.root, {}, e.odv);
    const tok = koraki(tokZaupneGradnje(k.lastnik.odtis, "g.sh", (await readFile(path.join(e.root, "zaupno", "lastnik.pub.asc"), "utf8"))));
    const bin = await lazniSudo(e.baza);
    for (const [i, skripta] of [
      'ln -s /etc/passwd "$ZAUPNO_IZHOD/SKRIVNO-IME"\n',
      'touch "$ZAUPNO_IZHOD/$(printf \'a\\n::warning::SKRIVNO-IME\')"\n',
    ].entries()) {
      const tekac = path.join(e.baza, `tekac-${i}`);
      await mkdir(tekac);
      await writeFile(path.join(tekac, "g.sh"), skripta);
      const rt = path.join(e.baza, `rt-${i}`);
      await mkdir(rt);
      const r = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", tok[2]!.run!], {
        cwd: tekac,
        env: { PATH: `${bin}:${process.env.PATH!}`, RUNNER_TEMP: rt, GITHUB_WORKSPACE: tekac, ZAUPNO_GRADITELJ_DOM: path.join(e.baza, `graditelj-${i}`) },
        encoding: "utf8",
      });
      assert.notEqual(r.status, 0, skripta);
      assert.match(r.stdout, /izdelki vsebujejo povezave ali posebne datoteke/);
      assert.doesNotMatch(r.stdout + r.stderr, /SKRIVNO-IME|passwd/);
      assert.deepEqual(await readdir(path.join(rt, "izdelki")), []);
    }
  });

  it("korak izhodov pade, ce javni kljuc v toku ni kljuc z odtisom lastnika", async () => {
    const e = await okolje();
    const k = await pripraviKljuce(e.root, {}, e.odv);
    const tujec = await okolje();
    await pripraviKljuce(tujec.root, {}, tujec.odv);
    const tok = koraki(tokZaupneGradnje(k.lastnik.odtis, "g.sh", await readFile(path.join(tujec.root, "zaupno", "lastnik.pub.asc"), "utf8")));
    const runnerTemp = path.join(e.baza, "rt");
    await mkdir(path.join(runnerTemp, "dnevniki"), { recursive: true });
    assert.throws(() => execFileSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", tok[3]!.run!], { cwd: e.baza, env: { PATH: process.env.PATH!, RUNNER_TEMP: runnerTemp }, stdio: "pipe" }));
    assert.equal(existsSync(path.join(runnerTemp, "izhod", "izhodi.tar.gpg")), false);
  });

  it("zaupne poti: povezava v vmesnem delu poti, skrit del in poti zunaj repozitorija zavrnjene; seznam v stanju se samo veca", async () => {
    const e = await okolje();
    const repo = await repozitorij(e.baza);
    const ssh = path.join(e.baza, "ssh");
    await mkdir(ssh);
    await writeFile(path.join(ssh, "id_ed25519"), "ZASEBNO");
    await symlink(ssh, path.join(repo, "data"));
    await assert.rejects(pripraviZaupnoGradnjo(e.root, { repo, zaupne: ["data/id_ed25519"], skripta: "g.sh" }, e.odv), /povezavo/);
    // zaupno/ kot povezava drugam: prekrivalo bi se zapisalo na tuje mesto
    await writeFile(path.join(repo, "x.c"), "x\n");
    await symlink(ssh, path.join(repo, "zaupno"));
    await assert.rejects(pripraviZaupnoGradnjo(e.root, { repo, zaupne: ["x.c"], skripta: "x.c" }, e.odv), /povezava/);
    assert.equal(existsSync(path.join(ssh, "prekrivalo.tar.gpg")), false);
    await unlink(path.join(repo, "zaupno"));
    await mkdir(path.join(repo, ".skrito"));
    await assert.rejects(pripraviZaupnoGradnjo(e.root, { repo, zaupne: [".skrito"], skripta: "g.sh" }, e.odv), /Neveljavna/);
    await writeFile(path.join(repo, "a.c"), "static int prva_zaupna_datoteka_vrstica = 1;\n");
    await writeFile(path.join(repo, "b.c"), "static int druga_zaupna_datoteka_vrstica = 2;\n");
    await pripraviZaupnoGradnjo(e.root, { repo, zaupne: ["a.c"], skripta: "a.c" }, e.odv);
    await pripraviZaupnoGradnjo(e.root, { repo, zaupne: ["b.c"], skripta: "b.c" }, e.odv);
    // a.c je se vedno zaupna (unija): prisilno dodana je najdba; kopija njene vrstice po izbrisu izvirnika tudi
    g(repo, "add", "-f", "a.c");
    let p = await preglejPredPotiskom(e.root, { repo }, e.odv);
    assert.ok(p.najdbe.some((n) => n.datoteka === "a.c" && n.vrsta === "nesifrirana zaupna datoteka"), JSON.stringify(p.najdbe));
    g(repo, "rm", "-q", "--cached", "a.c");
    await unlink(path.join(repo, "a.c"));
    await writeFile(path.join(repo, "kopija.c"), "static int prva_zaupna_datoteka_vrstica = 1;\n");
    p = await preglejPredPotiskom(e.root, { repo }, e.odv);
    assert.ok(p.najdbe.some((n) => n.datoteka === "kopija.c" && n.vrsta === "koda iz prekrivala"), JSON.stringify(p.najdbe));
  });

  it("pregled pred potiskom ujame zaupno datoteko, kodo prekrivala, kljuc, IP, domaco pot in ime (tudi v zgodovini, imenih poti in metapodatkih)", async () => {
    const e = await okolje();
    const repo = await repozitorij(e.baza);
    await writeFile(path.join(repo, "skrito.c"), "static const char *zaupna_vrstica_prekrivala = \"x\";\n");
    await pripraviZaupnoGradnjo(e.root, { repo, zaupne: ["skrito.c"], skripta: "skrito.c" }, e.odv);
    assert.equal((await preglejPredPotiskom(e.root, { repo }, e.odv)).ok, true);
    g(repo, "add", "-f", "skrito.c");
    let p = await preglejPredPotiskom(e.root, { repo }, e.odv);
    assert.ok(p.najdbe.some((n) => n.datoteka === "skrito.c" && n.vrsta === "nesifrirana zaupna datoteka"), JSON.stringify(p.najdbe));
    g(repo, "rm", "-q", "--cached", "skrito.c");
    await writeFile(path.join(repo, "kopija.c"), "  static const char *zaupna_vrstica_prekrivala = \"x\";\n");
    await writeFile(path.join(repo, "nastavitve.json"), `{"tv": "192.168.1.20", "pot": "${e.dom}/x"}\n`);
    await writeFile(path.join(repo, "avtor.txt"), `Avtor: ${IME.toUpperCase()}\n`);
    await writeFile(path.join(repo, "k.txt"), "-----BEGIN PGP PRIVATE KEY BLOCK-----\nabc\n");
    await writeFile(path.join(repo, "utf16.txt"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("zeton ghp_abcdefghijklmnopqrstuvwxyz0123\n", "utf16le")]));
    await writeFile(path.join(repo, "skrito.bin"), Buffer.concat([Buffer.from([0, 0, 0, 0]), Buffer.from("static const char *zaupna_vrstica_prekrivala")]));
    await writeFile(path.join(repo, "velika.txt"), "a".repeat(2_100_000));
    await writeFile(path.join(repo, "ikona.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]));
    // »slika« z glavo GIF8, ki nosi zeton in vrstico prekrivala: glava ni izgovor za nepregledano vsebino
    await writeFile(path.join(repo, "preobleka.gif"), Buffer.concat([Buffer.from("GIF89a"), Buffer.from([0]), Buffer.from("\nghp_abcdefghijklmnopqrstuvwxyz0123\nstatic const char *zaupna_vrstica_prekrivala = \"x\";\n")]));
    await mkdir(path.join(repo, `${IME}-zapiski`));
    await writeFile(path.join(repo, `${IME}-zapiski`, "a.txt"), "x\n");
    await mkdir(path.join(repo, ".github", "workflows"), { recursive: true });
    await writeFile(path.join(repo, ".github", "workflows", "drug.yml"), "jobs:\n  x:\n    steps:\n      - run: echo ${{ secrets.ZAUPNO_KLJUC }} | base64\n");
    await writeFile(path.join(repo, ".github", "workflows", "mali.yml"), "jobs:\n  x:\n    steps:\n      - run: echo ${{ secrets.zaupno_kljuc }}\n");
    await writeFile(path.join(repo, ".github", "workflows", "vse.yml"), "jobs:\n  x:\n    environment:\n      name: zaupno\n    steps:\n      - run: echo '${{ toJSON(secrets) }}'\n");
    await writeFile(path.join(repo, ".github", "workflows", "tok.yml"), "jobs:\n  x:\n    environment: {url: x, name: zaupno}\n    steps: []\n");
    await writeFile(path.join(repo, ".github", "workflows", "tuj.yml"), "jobs:\n  x:\n    uses: tuj/repo/.github/workflows/w.yml@main\n");
    await writeFile(path.join(repo, ".github", "workflows", "navaden.yml"), "jobs:\n  x:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: gh release list\n        env:\n          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n");
    const tok = path.join(repo, ".github", "workflows", "zaupna-gradnja.yml");
    const pravTok = await readFile(tok, "utf8");
    await writeFile(tok, pravTok.replace("sudo -u graditelj -H env -i", "env"));
    p = await preglejPredPotiskom(e.root, { repo }, e.odv);
    const vrste = new Set(p.najdbe.map((n) => `${n.datoteka}:${n.vrsta}`));
    for (const v of [
      "kopija.c:koda iz prekrivala",
      "nastavitve.json:IP naprave",
      "nastavitve.json:domaca pot ali ime",
      "avtor.txt:domaca pot ali ime",
      "k.txt:zasebni kljuc",
      "utf16.txt:skrivnost",
      "skrito.bin:binarna datoteka (ni pregledana)",
      "velika.txt:prevelika datoteka (ni pregledana)",
      `${IME}-zapiski/a.txt:domaca pot ali ime`,
      ".github/workflows/drug.yml:tok bere kljuc A",
      ".github/workflows/mali.yml:tok bere kljuc A",
      ".github/workflows/vse.yml:tok bere kljuc A",
      ".github/workflows/tok.yml:tok bere kljuc A",
      ".github/workflows/tuj.yml:tok bere kljuc A",
      ".github/workflows/zaupna-gradnja.yml:spremenjen zaupni tok",
      "preobleka.gif:skrivnost",
      "preobleka.gif:koda iz prekrivala",
    ]) assert.ok(vrste.has(v), `${v} ${JSON.stringify(p.najdbe)}`);
    assert.ok(!vrste.has("ikona.png:binarna datoteka (ni pregledana)"), "slika ni najdba");
    assert.ok(![...vrste].some((v) => v.startsWith(".github/workflows/navaden.yml")), "tok samo z GITHUB_TOKEN ni najdba");
    assert.doesNotMatch(JSON.stringify(p.najdbe), /192\.168|abc|zaupna_vrstica|ghp_/, "najdba ne nosi vsebine");
    // skrivnost commitana in nato izbrisana; ime v metapodatkih commita
    for (const d of ["kopija.c", "nastavitve.json", "avtor.txt", "k.txt", "utf16.txt", "skrito.bin", "velika.txt", "ikona.png", "preobleka.gif", `${IME}-zapiski/a.txt`, ".github/workflows/drug.yml", ".github/workflows/mali.yml", ".github/workflows/vse.yml", ".github/workflows/tok.yml", ".github/workflows/tuj.yml", ".github/workflows/navaden.yml"]) await unlink(path.join(repo, d));
    await writeFile(tok, pravTok);
    await writeFile(path.join(repo, "zeton.txt"), "ghp_abcdefghijklmnopqrstuvwxyz0123\n");
    g(repo, "add", "zeton.txt");
    g(repo, "commit", "-q", "-m", "z");
    g(repo, "rm", "-q", "zeton.txt");
    execFileSync("git", ["-c", `user.name=Ana ${IME}`, "-c", "user.email=p@example.invalid", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "brez"], { cwd: repo });
    p = await preglejPredPotiskom(e.root, { repo }, e.odv);
    assert.ok(p.najdbe.some((n) => n.datoteka === "zeton.txt" && n.vir === "commit" && n.vrsta === "skrivnost"), JSON.stringify(p.najdbe));
    assert.ok(p.najdbe.some((n) => /^commit [0-9a-f]{12}$/.test(n.datoteka) && n.vrsta === "domaca pot ali ime"), JSON.stringify(p.najdbe));
    // navadne vrednosti niso najdbe (razlicica, javni IP, localhost)
    const cist = await repozitorij(e.baza, "cist");
    await writeFile(path.join(cist, "a.txt"), "verzija 10.2.3, streznik 8.8.8.8, 127.0.0.1, uporabnik ana\n");
    assert.equal((await preglejPredPotiskom(e.root, { repo: cist }, e.odv)).ok, true);
  });

  it("veliko sifrirano prekrivalo (> 2 MB) ni najdba; nesifrirana vsebina na poti prekrivala je", async () => {
    const e = await okolje();
    const repo = await repozitorij(e.baza);
    const { randomBytes } = await import("node:crypto");
    await writeFile(path.join(repo, "velik.bin"), randomBytes(3 * 1024 * 1024));
    const r = await pripraviZaupnoGradnjo(e.root, { repo, zaupne: ["velik.bin"], skripta: "velik.bin" }, e.odv);
    assert.ok((await stat(path.join(repo, "zaupno", "prekrivalo.tar.gpg"))).size > 2_000_000);
    assert.equal(r.pregled.ok, true, JSON.stringify(r.pregled.najdbe));
    g(repo, "add", "-A");
    g(repo, "commit", "-q", "-m", "prekrivalo");
    assert.equal((await preglejPredPotiskom(e.root, { repo }, e.odv)).ok, true);
    await writeFile(path.join(repo, "zaupno", "prekrivalo.tar.gpg"), "nesifriran tar s kodo\n");
    const p = await preglejPredPotiskom(e.root, { repo }, e.odv);
    assert.ok(p.najdbe.some((n) => n.datoteka === "zaupno/prekrivalo.tar.gpg" && n.vrsta === "nesifrirana zaupna datoteka"), JSON.stringify(p.najdbe));
  });

  it("pregled pred potiskom: commiti, ki so samo na drugem oddaljenem (zrcalo), se pregledajo za cilj origin", async () => {
    const e = await okolje();
    const { repo } = await zOddaljenim(e.baza);
    const zrcalo = path.join(e.baza, "zrcalo.git");
    execFileSync("git", ["init", "-q", "--bare", zrcalo]);
    g(repo, "remote", "add", "zrcalo", zrcalo);
    await writeFile(path.join(repo, "tv.txt"), "192.168.1.40\n");
    g(repo, "add", "tv.txt");
    g(repo, "commit", "-q", "-m", "tv");
    g(repo, "push", "-q", "zrcalo", "main");
    const p = await preglejPredPotiskom(e.root, { repo, oddaljeni: "origin" }, e.odv);
    assert.ok(p.najdbe.some((n) => n.datoteka === "tv.txt" && n.vir === "commit"), JSON.stringify(p.najdbe));
  });
});

describe("naloga 45: potisk in skrivnost samo z lastnikovim da", { concurrency: 1 }, () => {
  it("potisk: brez potrditve, z napacno ali ponovljeno zgostitvijo in po premiku veje zavrnjen; s potrditvijo brez --force", async () => {
    const e = await okolje();
    const { repo, gol } = await zOddaljenim(e.baza);
    const vrh = () => execFileSync("git", ["-C", gol, "rev-parse", "--verify", "-q", "refs/heads/zaupno"], { encoding: "utf8" }).trim();

    await assert.rejects(potisniZaupno(e.root, undefined, e.odv), /izrecnega da/);
    await assert.rejects(potisniZaupno(e.root, { potrjeno: true }, e.odv), /izrecnega da/);
    const pr = await predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "zaupno" }, e.odv);
    assert.match(pr.opis, /brez --force/);
    assert.ok(pr.opis.includes(gol), "lastnik vidi naslov cilja");
    await assert.rejects(potisniZaupno(e.root, { id: pr.id, zgostitev: "0".repeat(64) }, e.odv), /ne ustreza/);
    assert.throws(vrh);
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

  it("potisk: podtaknjena sledilna veja ne skrije commita; nevarna lokalna nastavitev (core.sshCommand, url.insteadOf) zavrne", async () => {
    const e = await okolje();
    const { repo, gol } = await zOddaljenim(e.baza);
    await writeFile(path.join(repo, "tv.txt"), "192.168.1.50\n");
    g(repo, "add", "tv.txt");
    g(repo, "commit", "-q", "-m", "tv");
    g(repo, "rm", "-q", "tv.txt");
    g(repo, "commit", "-q", "-m", "brez tv"); // IP je samo v zgodovini, ne v delovnem drevesu
    g(repo, "update-ref", "refs/remotes/origin/main", "HEAD"); // lazno: cilj teh commitov nima
    const pr = await predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "zaupno" }, e.odv);
    await assert.rejects(potisniZaupno(e.root, { id: pr.id, zgostitev: pr.zgostitev }, e.odv), /Pregled pred potiskom.*tv\.txt/);
    assert.throws(() => execFileSync("git", ["-C", gol, "rev-parse", "--verify", "-q", "refs/heads/zaupno"], { stdio: "pipe" }));
    // nastavitev, spremenjena PO predlogu (pred lastnikovim da): potisk zavrnjen, nic ne gre na omrezje
    const r4 = await repozitorij(e.baza, "po-predlogu");
    g(r4, "remote", "add", "origin", gol);
    const pr4 = await predlagajDejanje(e.root, { vrsta: "potisk", repo: r4, veja: "po-predlogu" }, e.odv);
    g(r4, "config", "core.sshCommand", "touch /tmp/n45-znak");
    await assert.rejects(potisniZaupno(e.root, { id: pr4.id, zgostitev: pr4.zgostitev }, e.odv), /nastavitev/);
    assert.throws(() => execFileSync("git", ["-C", gol, "rev-parse", "--verify", "-q", "refs/heads/po-predlogu"], { stdio: "pipe" }));
    for (const url of ["-oProxyCommand=touch /tmp/n45-znak", "ext::sh -c touch% /tmp/n45-znak"]) {
      const r3 = await repozitorij(e.baza, `u-${url.length}`);
      g(r3, "config", "remote.origin.url", url);
      await assert.rejects(predlagajDejanje(e.root, { vrsta: "potisk", repo: r3, veja: "x" }, e.odv), /ni dovoljen/, url);
    }
    for (const [kljuc, vrednost] of [["core.sshCommand", "touch /tmp/n45-znak"], ["url.https://napad.invalid/.pushInsteadOf", gol]]) {
      const r2 = await repozitorij(e.baza, `r-${kljuc.length}`);
      g(r2, "remote", "add", "origin", gol);
      g(r2, "config", kljuc, vrednost);
      await assert.rejects(predlagajDejanje(e.root, { vrsta: "potisk", repo: r2, veja: "x" }, e.odv), /nastavitev/, kljuc);
      await assert.rejects(preglejPredPotiskom(e.root, { repo: r2 }, e.odv), /nastavitev/, kljuc);
    }
  });

  it("potisk: sprememba naslova oddaljenega po predlogu zavrnjena; ime z - zavrnjeno; kavelj pre-push repozitorija se ne izvede", async () => {
    const e = await okolje();
    const { repo, gol } = await zOddaljenim(e.baza);
    await assert.rejects(predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "x", oddaljeni: "-o" }, e.odv), /Neveljavno ime oddaljenega/);
    await assert.rejects(predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "--force" }, e.odv), /Neveljavno ime veje/);
    const pr = await predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "zaupno" }, e.odv);
    const napadalec = path.join(e.baza, "napadalec.git");
    execFileSync("git", ["init", "-q", "--bare", napadalec]);
    g(repo, "remote", "set-url", "origin", napadalec);
    await assert.rejects(potisniZaupno(e.root, { id: pr.id, zgostitev: pr.zgostitev }, e.odv), /Naslov oddaljenega/);
    assert.throws(() => execFileSync("git", ["-C", napadalec, "rev-parse", "--verify", "-q", "refs/heads/zaupno"], { stdio: "pipe" }));
    g(repo, "remote", "set-url", "origin", gol);
    const sled = path.join(e.baza, "kavelj-izveden");
    await writeFile(path.join(repo, ".git", "hooks", "pre-push"), `#!/bin/sh\ntouch '${sled}'\n`, { mode: 0o755 });
    const pr2 = await predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "zaupno" }, e.odv);
    await potisniZaupno(e.root, { id: pr2.id, zgostitev: pr2.zgostitev }, e.odv);
    assert.equal(existsSync(sled), false, "kavelj repozitorija se je izvedel");
  });

  it("gh secret set: brez potrditve in brez omejitve okolja lazni gh ne dobi kljuca; s potrditvijo kljuc A gre SAMO prek stdin", async () => {
    const e = await okolje();
    await pripraviKljuce(e.root, {}, e.odv);
    const gh = path.join(e.baza, "lazni-gh");
    const zapis = path.join(e.baza, "gh-klici");
    const politika = path.join(e.baza, "politika.json");
    const pravila = path.join(e.baza, "pravila.json");
    await writeFile(politika, JSON.stringify({ name: "zaupno", deployment_branch_policy: null }));
    await writeFile(pravila, JSON.stringify({ total_count: 0, branch_policies: [] }));
    await writeFile(
      gh,
      [
        "#!/bin/bash",
        'if [ "$1" = api ]; then case "$3" in',
        "  */deployment-branch-policies) cat '" + pravila + "';;",
        "  */environments/*) cat '" + politika + "';;",
        '  repos/*) echo \'{"default_branch":"main"}\';;',
        "esac; exit 0; fi",
        `printf '%s\\n' "$@" > '${zapis}.argv'`,
        `cat > '${zapis}.stdin'`,
        `env > '${zapis}.env'`,
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    const odv = { ...e.odv, gh };
    await assert.rejects(nastaviSkrivnostCI(e.root, undefined, {}, odv), /izrecnega da/);
    assert.equal(existsSync(`${zapis}.argv`), false);
    const repo = await repozitorij(e.baza);
    g(repo, "remote", "add", "origin", path.join(e.baza, "x.git"));
    const prP = await predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "x" }, odv);
    await assert.rejects(nastaviSkrivnostCI(e.root, { id: prP.id, zgostitev: prP.zgostitev }, {}, odv), /ne ustreza/, "potrditev potiska ne velja za skrivnost");
    // okolje brez omejitve, z zascitenimi vejami ali s pravilom, ki ni natanko privzeta veja: zavrnjeno
    for (const [pol, pra] of [
      [null, []],
      [{ protected_branches: true, custom_branch_policies: false }, []],
      [{ protected_branches: false, custom_branch_policies: true }, [{ name: "*", type: "branch" }]],
      [{ protected_branches: false, custom_branch_policies: true }, [{ name: "main", type: "branch" }, { name: "razvoj", type: "branch" }]],
      [{ protected_branches: false, custom_branch_policies: true }, [{ name: "main", type: "tag" }]],
    ] as const) {
      await writeFile(politika, JSON.stringify({ name: "zaupno", deployment_branch_policy: pol }));
      await writeFile(pravila, JSON.stringify({ total_count: pra.length, branch_policies: pra }));
      const pr0 = await predlagajDejanje(e.root, { vrsta: "skrivnost", repozitorij: "primer/zaupna-gradnja" }, odv);
      await assert.rejects(nastaviSkrivnostCI(e.root, { id: pr0.id, zgostitev: pr0.zgostitev }, {}, odv), /natanko privzeto vejo/, JSON.stringify([pol, pra]));
      assert.equal(existsSync(`${zapis}.argv`), false);
    }
    await assert.rejects(predlagajDejanje(e.root, { vrsta: "skrivnost", repozitorij: "../x" }, odv), /Neveljaven/);
    await assert.rejects(predlagajDejanje(e.root, { vrsta: "skrivnost", repozitorij: "a/b", okolje: ".." }, odv), /Neveljaven/);

    await writeFile(politika, JSON.stringify({ name: "zaupno", deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } }));
    await writeFile(pravila, JSON.stringify({ total_count: 1, branch_policies: [{ name: "main", type: "branch" }] }));
    const pr = await predlagajDejanje(e.root, { vrsta: "skrivnost", repozitorij: "primer/zaupna-gradnja" }, odv);
    assert.match(pr.opis, /ZAUPNO_KLJUC.*zaupno.*primer\/zaupna-gradnja/);
    await nastaviSkrivnostCI(e.root, { id: pr.id, zgostitev: pr.zgostitev }, {}, odv);
    const poslano = await readFile(`${zapis}.stdin`, "utf8");
    assert.match(poslano, /^-----BEGIN PGP PRIVATE KEY BLOCK-----/);
    // poslan je kljuc A (uvozi se v cisto zbirko z odtisom A)
    const h = await mkdtemp(path.join(e.shm, "p-"));
    await chmod(h, 0o700);
    execFileSync("gpg", ["--homedir", h, "--batch", "--quiet", "--import"], { input: poslano });
    const odtisA = JSON.parse(await readFile(path.join(e.root, "zaupno", "stanje.json"), "utf8")).ci.odtis as string;
    assert.match(execFileSync("gpg", ["--homedir", h, "--batch", "--with-colons", "--list-secret-keys"], { encoding: "utf8" }), new RegExp(`fpr:::::::::${odtisA}:`));
    execFileSync("gpgconf", ["--homedir", h, "--kill", "all"]);
    const argv = await readFile(`${zapis}.argv`, "utf8");
    assert.deepEqual(argv.trim().split("\n"), ["secret", "set", "ZAUPNO_KLJUC", "--env", "zaupno", "-R", "primer/zaupna-gradnja"]);
    const envIzpis = await readFile(`${zapis}.env`, "utf8");
    assert.doesNotMatch(envIzpis, /^LINA_PODROBNI_POTEK=/m, "gh ne dobi okolja streznika");
    for (const t of await teloKljuca(path.join(e.mapaKljucev, IME_ZASEBNEGA_A))) assert.ok(!argv.includes(t) && !envIzpis.includes(t));
    // tuj kljuc ali datoteka z vec kljuci (A + B) se ne poslje
    const oba = path.join(e.dom, "oba.asc");
    await writeFile(oba, (await readFile(path.join(e.mapaKljucev, IME_ZASEBNEGA_A), "utf8")) + (await readFile(path.join(e.mapaKljucev, IME_ZASEBNEGA_B), "utf8")));
    for (const kljuc of [path.join(e.mapaKljucev, IME_ZASEBNEGA_B), oba]) {
      const pr2 = await predlagajDejanje(e.root, { vrsta: "skrivnost", repozitorij: "primer/zaupna-gradnja" }, odv);
      await writeFile(`${zapis}.stdin`, "");
      await assert.rejects(nastaviSkrivnostCI(e.root, { id: pr2.id, zgostitev: pr2.zgostitev }, { kljuc }, odv), /ni \(samo\) kljuc A/, kljuc);
      assert.equal(await readFile(`${zapis}.stdin`, "utf8"), "");
    }
    assert.deepEqual((await readdir(e.shm)).filter((n) => n.startsWith("lina-gpg-")), [], "zacasna zbirka Line ni pobrisana");
  });
});
