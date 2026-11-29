/**
 * Naloga 44 (29. 11. 2026): Lina sama uporabi delovno kopijo, poln preizkus na testnem PC, obvezen pregled kode pred gradnjo, gradnja
 * na GitHubu (ne lokalni Gradle), potisk samo z lastnikovim »da« in po pregledu zasebnosti. Pravi git v zacasni mapi; gh, ssh, coderabbit
 * in model slepega pregleda so nadomestki. Vsak preizkus brez popravka pade (rdeci tek na 2215dd7: dnevniki/n44-rdece.log).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { orodjaLine, type OdvisnostiOrodij } from "./orkestrator-orodja.server.ts";
import type { IzidOrodja, KontekstOrodja, OrodjeOrkestratorja } from "./orkestrator.ts";

const NALOGA = "o-00000000000000a1";
const kontekst = (potrjeno = false): KontekstOrodja => ({ nalogaId: NALOGA, signal: new AbortController().signal, potrjeno });
const AVTOR = { GIT_AUTHOR_NAME: "Safeer", GIT_AUTHOR_EMAIL: "info@safeer.si", GIT_COMMITTER_NAME: "Safeer", GIT_COMMITTER_EMAIL: "info@safeer.si" };
const g = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: { ...process.env, ...AVTOR }, encoding: "utf8" }).trim();
const besedilo = (i: IzidOrodja) => ("ok" in i ? (i.ok ? i.rezultat : i.napaka) : JSON.stringify(i));

type Okolje = Awaited<ReturnType<typeof okolje>>;

async function okolje(dodatno: Partial<OdvisnostiOrodij> = {}) {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n44-")));
  const root = path.join(baza, "podatki");
  const delo = path.join(baza, "delo");
  const proj = path.join(delo, "projekt");
  await mkdir(proj, { recursive: true });
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [delo], naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", [delo]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) }));
  g(proj, "init", "-q", "-b", "main");
  await writeFile(path.join(proj, "a.ts"), "export const a = 1;\n");
  g(proj, "add", "-A");
  g(proj, "commit", "-q", "-m", "zacetek");
  const izid = { koda: 0 };
  const klici: string[][] = [];
  const odv: OdvisnostiOrodij = { preizkus: async () => ({ koda: izid.koda, izpis: `koda ${izid.koda}` }), ...dodatno };
  const orodja = new Map(orodjaLine(root, odv).map((o) => [o.definicija.ime, o]));
  const o = (ime: string): OrodjeOrkestratorja => orodja.get(ime) ?? assert.fail(ime);
  return { baza, root, delo, proj, izid, klici, odv, o };
}

async function kopija(e: Okolje): Promise<string> {
  const r = await e.o("ustvari_delovno_kopijo").izvedi({ izvornaPot: e.proj, imeKopije: "projekt-delo-1" }, kontekst(true));
  assert.ok("ok" in r && r.ok, besedilo(r));
  return path.join(e.delo, "projekt-delo-1");
}

async function urediInPreizkusi(e: Okolje, k: string, vsebina = "export const a = 2;\n", sporocilo = "sprememba a"): Promise<string> {
  const u = await e.o("uredi_kodo").izvedi({ pot: path.join(k, "a.ts"), vrsta: "zapisi", novaVsebina: vsebina }, kontekst());
  assert.ok("ok" in u && u.ok, besedilo(u));
  const t = await e.o("zazeni_preizkuse").izvedi({ mapa: k }, kontekst(true));
  assert.ok("ok" in t && t.ok, besedilo(t));
  const c = await e.o("shrani_commit").izvedi({ mapa: k, sporocilo }, kontekst());
  assert.ok("ok" in c && c.ok, besedilo(c));
  return g(k, "rev-parse", "HEAD");
}

describe("naloga 44: delovna kopija je obvezna", () => {
  it("urejanje v glavnem drevesu repozitorija zavrnjeno (uredi_kodo, zapisi_datoteko); v kopiji dovoljeno; datoteka zunaj repozitorija ostane", async () => {
    const e = await okolje();
    const glavna = path.join(e.proj, "a.ts");
    const r1 = await e.o("uredi_kodo").izvedi({ pot: glavna, vrsta: "zapisi", novaVsebina: "x" }, kontekst(true));
    assert.ok("ok" in r1 && !r1.ok && /ni Linina delovna kopija/.test(r1.napaka), besedilo(r1));
    const r2 = await e.o("zapisi_datoteko").izvedi({ pot: path.join(e.proj, "nova.ts"), vsebina: "x" }, kontekst(true));
    assert.ok("ok" in r2 && !r2.ok && /ni Linina delovna kopija/.test(r2.napaka), besedilo(r2));
    assert.equal(await readFile(glavna, "utf8"), "export const a = 1;\n", "glavno drevo nespremenjeno");
    const k = await kopija(e);
    const r3 = await e.o("uredi_kodo").izvedi({ pot: path.join(k, "a.ts"), vrsta: "zapisi", novaVsebina: "export const a = 3;\n" }, kontekst(true));
    assert.ok("ok" in r3 && r3.ok, besedilo(r3));
    await mkdir(path.join(e.delo, "zapiski"), { recursive: true });
    const r4 = await e.o("zapisi_datoteko").izvedi({ pot: path.join(e.delo, "zapiski", "z.txt"), vsebina: "zapisek" }, kontekst(true));
    assert.ok("ok" in r4 && r4.ok, besedilo(r4));
  });

  it("kopija nastane v dovoljeni mapi, ima osnovo (commit izvora) in jo lahko pospravi samo, ce nima neshranjenih sprememb", async () => {
    const e = await okolje();
    const k = await kopija(e);
    const rt = await import("./razvojni-tok.server.ts");
    const z = (await rt.seznamKopij(e.root)).find((x) => x.pot === k);
    assert.ok(z);
    assert.equal(z.osnova, g(e.proj, "rev-parse", "HEAD"));
    assert.equal(z.naloga, NALOGA);
    await writeFile(path.join(k, "b.ts"), "neshranjeno\n");
    const r = await e.o("odstrani_delovno_kopijo").izvedi({ delovnaPot: k }, kontekst(true));
    assert.ok("ok" in r && !r.ok && /neshranjene/.test(r.napaka), besedilo(r));
  });
});

describe("naloga 44: »narejeno« sele z izidom preizkusa", () => {
  it("sprememba v kopiji brez uspelega preizkusa: razlog; po kodi 0 ni razloga; nova sprememba spet razlog; padel preizkus ni uspeh", async () => {
    const e = await okolje();
    const k = await kopija(e);
    const rt = await import("./razvojni-tok.server.ts");
    await e.o("uredi_kodo").izvedi({ pot: path.join(k, "a.ts"), vrsta: "zapisi", novaVsebina: "export const a = 2;\n" }, kontekst());
    assert.match(String(await rt.razlogProtiKoncu(e.root, NALOGA)), /ni uspesnega preizkusa/);
    e.izid.koda = 1;
    await e.o("zazeni_preizkuse").izvedi({ mapa: k }, kontekst(true));
    assert.ok(await rt.razlogProtiKoncu(e.root, NALOGA), "padel preizkus ni dokaz");
    e.izid.koda = 0;
    await e.o("zazeni_preizkuse").izvedi({ mapa: k }, kontekst(true));
    assert.equal(await rt.razlogProtiKoncu(e.root, NALOGA), null);
    await e.o("uredi_kodo").izvedi({ pot: path.join(k, "a.ts"), vrsta: "zapisi", novaVsebina: "export const a = 5;\n" }, kontekst());
    assert.ok(await rt.razlogProtiKoncu(e.root, NALOGA), "sprememba po preizkusu razveljavi dokaz");
    const c = await e.o("shrani_commit").izvedi({ mapa: k, sporocilo: "brez preizkusa" }, kontekst());
    assert.ok("ok" in c && !c.ok && /preizkus/.test(c.napaka), besedilo(c));
  });

  it("orkestrator: koncni odgovor brez dokaza preizkusa se ne konca kot narejeno", async () => {
    const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
    const root = await mkdtemp(path.join(os.tmpdir(), "lina-n44-o-"));
    const o = ustvariOrkestrator(root, {
      oceni: null, ucenje: null, imaGeslo: async () => true,
      klicModela: async () => ({ ok: true, besedilo: "Narejeno.", klici: [], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "konec" }),
      razlogKonca: async () => "V delovni kopiji /x po zadnji spremembi ni uspesnega preizkusa.",
    });
    const n = await o.nova({ cilj: "Uredi kodo." });
    const s = await o.teci(n.id);
    assert.equal(s.faza, "koncano");
    assert.equal(s.razlog, "neuspeh");
    assert.match(String(s.odgovor), /^NI NAREJENO/);
  });
});

describe("naloga 44: pregled kode pred gradnjo", () => {
  it("brez pregleda gradnja zavrnjena; slepi pregled dobi samo diff (brez sporocila commita); neveljaven odgovor ni pregled; najdba blokira do oznake", async () => {
    const vhodi: string[] = [];
    let odgovor = "To ni JSON.";
    const e = await okolje({ razvoj: { coderabbit: () => null, slepi: async (kos) => (vhodi.push(kos), odgovor) } });
    const k = await kopija(e);
    const head = await urediInPreizkusi(e, k, "export const a = 2;\n", "skrivno-sporocilo-commita");
    const r1 = await e.o("zgradi_apk").izvedi({ mapa: k }, kontekst(true));
    assert.ok("ok" in r1 && !r1.ok && /ni pregleda kode/.test(r1.napaka), besedilo(r1));
    const r2 = await e.o("preglej_kodo").izvedi({ mapa: k }, kontekst());
    assert.ok("ok" in r2 && !r2.ok && /NI opravljen/.test(r2.napaka), besedilo(r2));
    assert.ok(vhodi[0]!.includes("diff --git") && vhodi[0]!.includes("+export const a = 2;"));
    assert.ok(!vhodi.some((v) => v.includes("skrivno-sporocilo-commita")), "sporocilo commita ne gre pregledovalcu");
    odgovor = JSON.stringify([{ resnost: "visoka", datoteka: "a.ts", vrstica: 1, opis: "Vrednost a ni preverjena.", scenarij: "1. napadalec ..." }]);
    const r3 = await e.o("preglej_kodo").izvedi({ mapa: k }, kontekst());
    assert.ok("ok" in r3 && r3.ok && /Najdb: 1/.test(r3.rezultat) && /CodeRabbit ni na voljo/.test(r3.rezultat), besedilo(r3));
    const rt = await import("./razvojni-tok.server.ts");
    assert.match(String(await rt.razlogPregleda(e.root, head)), /neoznacenih najdb/);
    const oz = e.o("oznaci_najdbo");
    assert.equal(await oz.potrditevZa!({ izid: "zavrnjeno" }, { nalogaId: NALOGA, imaPodatke: true }), true, "zavrnitev caka lastnika");
    const r4 = await oz.izvedi({ mapa: k, commit: head, id: "S1", izid: "zavrnjeno", razlog: "Vrednost je konstanta, ni vhoda." }, kontekst(false));
    assert.ok("ok" in r4 && !r4.ok && /lastnik/.test(r4.napaka), besedilo(r4));
    const r5 = await oz.izvedi({ mapa: k, commit: head, id: "S1", izid: "popravljeno", razlog: "Popravek v istem commitu ne velja." }, kontekst(true));
    assert.ok("ok" in r5 && !r5.ok && /novejsem commitu/.test(r5.napaka), besedilo(r5));
    const r6 = await oz.izvedi({ mapa: k, commit: head, id: "S1", izid: "zavrnjeno", razlog: "Vrednost je konstanta, ni vhoda." }, kontekst(true));
    assert.ok("ok" in r6 && r6.ok, besedilo(r6));
    assert.equal(await rt.razlogPregleda(e.root, head), null);
    // nov commit = nov pregled (stari ne velja)
    const head2 = await urediInPreizkusi(e, k, "export const a = 7;\n", "druga sprememba");
    assert.match(String(await rt.razlogPregleda(e.root, head2)), /ni pregleda kode/);
  });

  it("CodeRabbit: namescen in prijavljen (koda 0) -> najdbe; koda != 0 -> »ni na voljo«; prazen izpis -> pregled NI opravljen", async () => {
    const rt = await import("./razvojni-tok.server.ts");
    let cr = { koda: 0, izpis: "File: a.ts\nLine: 1\nMajor: missing check\n" };
    const zazeni: import("./razvojni-tok.server.ts").Zazeni = (p, a, m) => (p === "/lazno/coderabbit" ? Promise.resolve({ ...cr, napaka: "" }) : rt.privzetoZazeni(p, a, m));
    const e = await okolje({ razvoj: { zazeni, coderabbit: () => "/lazno/coderabbit", slepi: async () => "[]" } });
    const k = await kopija(e);
    await urediInPreizkusi(e, k);
    const r1 = await e.o("preglej_kodo").izvedi({ mapa: k }, kontekst());
    assert.ok("ok" in r1 && r1.ok && /CodeRabbit opravljen/.test(r1.rezultat) && /C1/.test(r1.rezultat), besedilo(r1));
    cr = { koda: 1, izpis: "" };
    const r2 = await e.o("preglej_kodo").izvedi({ mapa: k }, kontekst());
    assert.ok("ok" in r2 && r2.ok && /CodeRabbit ni na voljo \(izhod 1/.test(r2.rezultat), besedilo(r2));
    cr = { koda: 0, izpis: "  \n" };
    const r3 = await e.o("preglej_kodo").izvedi({ mapa: k }, kontekst());
    assert.ok("ok" in r3 && !r3.ok && /prazen izpis/.test(r3.napaka), besedilo(r3));
  });
});

describe("naloga 44: poln tek na testnem PC, potisk in gradnja na GitHubu", () => {
  async function pripravi(ssh: (args: readonly string[]) => { koda: number; izpis: string }, gh?: (args: readonly string[]) => string) {
    const rt = await import("./razvojni-tok.server.ts");
    const sshKlici: string[][] = [];
    const ghKlici: string[] = [];
    const potiski: string[][] = [];
    const zazeni: import("./razvojni-tok.server.ts").Zazeni = async (p, a, m) => {
      if (p === "ssh") {
        sshKlici.push([...a]);
        const r = ssh(a);
        if (m.izhodDatoteka) await writeFile(m.izhodDatoteka, r.izpis);
        return { koda: r.koda, izpis: m.izhodDatoteka ? "" : r.izpis, napaka: "" };
      }
      if (p === "git" && a.includes("push")) {
        potiski.push([...a]);
        return { koda: 0, izpis: "", napaka: "" };
      }
      return rt.privzetoZazeni(p, a, m);
    };
    const e = await okolje({
      razvoj: {
        zazeni, coderabbit: () => null, slepi: async () => "[]", dom: "/home/lastnik-preizkus", uporabnik: "lastnikpreizkus",
        gradnje: {
          spremljaj: false,
          najdi: (p) => (p === "gh" ? "/opt/gh/bin/gh" : null),
          izvedi: async (_p, args) => {
            const a = args.join(" ");
            ghKlici.push(a);
            return gh ? gh(args) : "";
          },
        },
      },
    });
    const k = await kopija(e);
    g(k, "remote", "add", "origin", "https://github.com/safeerOS/Lina.git");
    return { e, k, rt, sshKlici, ghKlici, potiski };
  }

  it("testni PC ni nastavljen ali ni dosegljiv: ni uspeha, potisk zavrnjen; uspel tek zapise dnevnike lokalno", async () => {
    let dosegljiv = false;
    const { e, k, rt, sshKlici } = await pripravi((a) => {
      if (!dosegljiv) return { koda: 255, izpis: "" };
      const ukaz = a.at(-1)!;
      if (ukaz.includes("IZID")) return { koda: 0, izpis: "npm ...\nIZID 0 0 0\n" };
      if (ukaz.startsWith("cat ")) return { koda: 0, izpis: `dnevnik ${ukaz}\n` };
      return { koda: 0, izpis: "" };
    });
    const head = await urediInPreizkusi(e, k);
    await e.o("preglej_kodo").izvedi({ mapa: k }, kontekst());
    const r0 = await e.o("poln_preizkus").izvedi({ mapa: k }, kontekst());
    assert.ok("ok" in r0 && !r0.ok && /ni nastavljen/.test(r0.napaka), besedilo(r0));
    await rt.nastaviTestniPc(e.root, { cilj: "preizkus@testni-pc.local", nodeBin: "/opt/node/bin", npm: "/opt/npm/bin/npm-cli.js", nodeModules: "/opt/lina/node_modules" });
    const r1 = await e.o("poln_preizkus").izvedi({ mapa: k }, kontekst());
    assert.ok("ok" in r1 && !r1.ok && /ni dosegljiv/.test(r1.napaka) && /NEDOKAZAN/.test(r1.napaka), besedilo(r1));
    const p1 = await e.o("potisni_vejo").izvedi({ mapa: k, commit: head }, kontekst(true));
    assert.ok("ok" in p1 && !p1.ok && /testnem PC/.test(p1.napaka), besedilo(p1));
    dosegljiv = true;
    const r2 = await e.o("poln_preizkus").izvedi({ mapa: k }, kontekst());
    assert.ok("ok" in r2 && r2.ok && /typecheck 0, test 0, build 0/.test(r2.rezultat), besedilo(r2));
    const ukaz = sshKlici.find((a) => a.at(-1)!.includes("IZID"))!.at(-1)!;
    assert.match(ukaz, /MemoryMax=3G/);
    assert.match(ukaz, /LINA_PODROBNI_POTEK=1/);
    const mapaTeka = /dnevniki: (\S+)\./.exec(r2.rezultat)![1]!;
    assert.match(await readFile(path.join(mapaTeka, "test.log"), "utf8"), /test\.log/);
    assert.ok(sshKlici.every((a) => a.includes("BatchMode=yes")));
  });

  it("izid testnega PC samo iz zadnje vrstice; padec dobi VZROK: NEDOKAZAN", async () => {
    const { razberiIzidTestnegaPc } = await import("./razvojni-tok.ts");
    assert.deepEqual(razberiIzidTestnegaPc("IZID 0 0 0\nnapaka po izidu"), { t: 91, p: 91, b: 91 });
    assert.deepEqual(razberiIzidTestnegaPc(""), { t: 91, p: 91, b: 91 });
    assert.deepEqual(razberiIzidTestnegaPc("x\nIZID 0 1 0\n\n"), { t: 0, p: 1, b: 0 });
    const { e, k, rt } = await pripravi((a) => (a.at(-1)!.includes("IZID") ? { koda: 0, izpis: "IZID 0 1 0\n" } : { koda: 0, izpis: "" }));
    await urediInPreizkusi(e, k);
    await e.o("preglej_kodo").izvedi({ mapa: k }, kontekst());
    await rt.nastaviTestniPc(e.root, { cilj: "preizkus@testni-pc.local", nodeBin: "/opt/node/bin", npm: "/opt/npm/bin/npm-cli.js", nodeModules: "/opt/lina/node_modules" });
    const r = await e.o("poln_preizkus").izvedi({ mapa: k }, kontekst());
    assert.ok("ok" in r && !r.ok, besedilo(r));
    const mapaTeka = /dnevniki: (\S+)\./.exec(r.napaka)![1]!;
    assert.match(await readFile(path.join(mapaTeka, "VZROK.md"), "utf8"), /## test izhod 1[\s\S]*VZROK: NEDOKAZAN/);
  });

  it("potisk brez lastnikovega »da« zavrnjen; zasebni zadetek (IP naprave) ustavi potisk; cist commit se potisne brez --force", async () => {
    const { e, k, rt, potiski } = await pripravi((a) => (a.at(-1)!.includes("IZID") ? { koda: 0, izpis: "IZID 0 0 0\n" } : { koda: 0, izpis: "" }));
    await rt.nastaviTestniPc(e.root, { cilj: "preizkus@testni-pc.local", nodeBin: "/opt/node/bin", npm: "/opt/npm/bin/npm-cli.js", nodeModules: "/opt/lina/node_modules" });
    const pot = e.o("potisni_vejo");
    assert.equal(pot.potrditev, true);
    const head = await urediInPreizkusi(e, k, "export const streznik = \"192.168.1.20\";\n");
    await e.o("preglej_kodo").izvedi({ mapa: k }, kontekst());
    await e.o("poln_preizkus").izvedi({ mapa: k }, kontekst());
    const r1 = await pot.izvedi({ mapa: k, commit: head }, kontekst(false));
    assert.ok("ok" in r1 && !r1.ok && /lastnik/i.test(r1.napaka), besedilo(r1));
    const r2 = await pot.izvedi({ mapa: k, commit: head }, kontekst(true));
    assert.ok("ok" in r2 && !r2.ok && /zasebnosti/.test(r2.napaka) && /IP naprave/.test(r2.napaka), besedilo(r2));
    assert.ok(!r2.napaka.includes("192.168"), "zadetek brez vrednosti");
    const head2 = await urediInPreizkusi(e, k, "export const streznik = process.env.NASLOV;\n", "brez naslova");
    // prejsnji commit z naslovom je se vedno med novimi (ni na GitHubu): zasebnost pregleda VSE commite, ne samo vrh
    await e.o("preglej_kodo").izvedi({ mapa: k }, kontekst());
    await e.o("poln_preizkus").izvedi({ mapa: k }, kontekst());
    const r3 = await pot.izvedi({ mapa: k, commit: head2 }, kontekst(true));
    assert.ok("ok" in r3 && !r3.ok && /IP naprave/.test(r3.napaka), besedilo(r3));
    assert.equal(potiski.length, 0);
  });

  it("zgradi_apk sprozi GitHub Actions (gradnja.yml) za potisnjen, pregledan in preizkusen commit - nikoli lokalnega Gradla; potrdi brez pregleda zavrne", async () => {
    let vrhNaGithubu = "";
    let veja = "";
    const { e, k, rt, ghKlici, potiski } = await pripravi(
      (a) => (a.at(-1)!.includes("IZID") ? { koda: 0, izpis: "IZID 0 0 0\n" } : { koda: 0, izpis: "" }),
      (args) => {
        const a = args.join(" ");
        if (a.startsWith("api --paginate repos/safeerOS/Lina/branches")) return `main\n${veja}\n`;
        if (a.startsWith(`api repos/safeerOS/Lina/branches/${veja}`)) return `${vrhNaGithubu}\n`;
        if (a.startsWith("api repos/safeerOS/Lina/branches/main")) return `${"c".repeat(40)}\n`;
        if (a === "api repos/safeerOS/Lina --jq .default_branch") return "main\n";
        if (a.startsWith("run list")) return JSON.stringify([{ databaseId: 400 }]);
        return "";
      },
    );
    const { setupOwner } = await import("./auth.server.ts");
    const token = await setupOwner("geslo-test-1234", e.root);
    veja = (await rt.seznamKopij(e.root))[0]!.veja;
    await rt.nastaviTestniPc(e.root, { cilj: "preizkus@testni-pc.local", nodeBin: "/opt/node/bin", npm: "/opt/npm/bin/npm-cli.js", nodeModules: "/opt/lina/node_modules" });
    const apk = e.o("zgradi_apk");
    assert.deepEqual(Object.keys((apk.definicija.parametri as { properties: object }).properties), ["mapa"], "brez lokalnih moznosti Gradla");
    const head = await urediInPreizkusi(e, k);
    await e.o("preglej_kodo").izvedi({ mapa: k }, kontekst());
    await e.o("poln_preizkus").izvedi({ mapa: k }, kontekst());
    vrhNaGithubu = "e".repeat(40);
    const r0 = await apk.izvedi({ mapa: k }, kontekst(true));
    assert.ok("ok" in r0 && !r0.ok && /drugem commitu/.test(r0.napaka), besedilo(r0));
    await e.o("potisni_vejo").izvedi({ mapa: k, commit: head }, kontekst(true));
    assert.equal(potiski.length, 1);
    assert.ok(!potiski[0]!.includes("--force") && potiski[0]!.includes(`${head}:refs/heads/${veja}`), potiski[0]!.join(" "));
    vrhNaGithubu = head;
    const r1 = await apk.izvedi({ mapa: k }, kontekst(true));
    assert.ok("ok" in r1 && r1.ok && /GitHubu \(gradnja\.yml/.test(r1.rezultat), besedilo(r1));
    assert.ok(!ghKlici.some((a) => /gradlew|assemble/.test(a)));
    // potrditev v zavihku: pregledan commit -> workflow run; commit brez pregleda -> razlog »pregled«
    const { stanjeGradenj, ukazGradenj } = await import("./gradnje-github.server.ts");
    const o = e.odv.razvoj!.gradnje!;
    const z = (await stanjeGradenj(token, e.root, o)).gradnje.find((x) => x.commit === head)!;
    await ukazGradenj(token, { ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev }, e.root, o);
    assert.ok(ghKlici.some((a) => a.startsWith(`workflow run gradnja.yml -R safeerOS/Lina --ref ${veja}`)));
    const { predlagajGradnjo } = await import("./gradnje-github.server.ts");
    vrhNaGithubu = "f".repeat(40);
    const brez = (await predlagajGradnjo(e.root, "gradnja.yml", veja, o, "lastnik", true))!;
    await assert.rejects(ukazGradenj(token, { ukaz: "potrdi", id: brez.id, zgostitev: brez.zgostitev }, e.root, o), { razlog: "pregled" });
  });
});

describe("naloga 44: opozorila CI in zasebnost (cista logika)", () => {
  it("opozorila razvrscena po resnosti (samo stevila, brez besedila anotacij)", async () => {
    const { opozorilaCi } = await import("./gradnje-github.ts");
    const t = opozorilaCi([
      { raven: "notice", sporocilo: "obvestilo", pot: "" },
      { raven: "warning", sporocilo: "zastarelo", pot: "a.kt" },
      { raven: "failure", sporocilo: "padlo", pot: "b.kt" },
    ]);
    assert.equal(t, "Opozoril: 3. Po resnosti: napak 1, opozoril 1, obvestil 1.");
    assert.doesNotMatch(t, /padlo|zastarelo/, "besedilo anotacij (izpis GitHuba) ne gre v pogovor");
    assert.equal(opozorilaCi([]), "Opozoril: 0.");
  });

  it("pregled dodanih vrstic: IP domacega omrezja, domaca pot, uporabnisko ime, skrivnost; dokumentacijski naslovi in odstranjene vrstice niso zadetek", async () => {
    const { preglejDodaneVrstice } = await import("./razvojni-tok.ts");
    const o = { dom: "/home/ana", uporabnik: "ana" };
    const diff = (v: string) => `+++ b/x.ts\n${v}\n`;
    assert.deepEqual(preglejDodaneVrstice("c", diff("+const ip = \"10.0.0.7\";"), o).map((z) => z.vrsta), ["IP naprave"]);
    assert.deepEqual(preglejDodaneVrstice("c", diff("+const p = \"/home/ana/Projekti\";"), o).map((z) => z.vrsta), ["domaca pot ali ime"]);
    assert.deepEqual(preglejDodaneVrstice("c", diff("+// avtor ana"), o).map((z) => z.vrsta), ["domaca pot ali ime"]);
    assert.ok(preglejDodaneVrstice("c", diff("+const k = \"ghp_ABCDEFGHIJKLMNOPQRSTuvwx0123456789\";"), o).some((z) => z.vrsta === "skrivnost"));
    assert.deepEqual(preglejDodaneVrstice("c", diff("+const ip = \"192.0.2.10\"; // banana"), o), []);
    assert.deepEqual(preglejDodaneVrstice("c", diff("-const ip = \"10.0.0.7\";"), o), []);
  });
});

describe("naloga 44 (tocka 11): varovalo po nezaupanem besedilu ne ohromi Kernela nad delovno kopijo naloge", () => {
  const orodje = (ime: string, razred: OrodjeOrkestratorja["razred"], izvedi: OrodjeOrkestratorja["izvedi"], dodatno: Partial<OrodjeOrkestratorja> = {}): OrodjeOrkestratorja =>
    ({ razred, ...dodatno, definicija: { ime, opis: ime, parametri: { type: "object", properties: { q: { type: "string" } } } }, izvedi });
  const potek = async (zaupno: boolean) => {
    const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
    const root = await mkdtemp(path.join(os.tmpdir(), "lina-n44-k-"));
    const izvedeno: string[] = [];
    const beri = orodje("kernel_preberi", "pisanje", async () => ({ ok: true, rezultat: "vsebina datoteke" }), { samoBere: true, potrditevZa: async () => false, zaupenIzid: async () => zaupno });
    const ukaz = orodje("kernel_ukaz", "pisanje", async () => (izvedeno.push("ukaz"), { ok: true, rezultat: "ok" }), { potrditevZa: async () => false });
    let i = 0;
    const koraki = [
      { klici: [{ id: "a", ime: "kernel_preberi", argumenti: { q: "a" } }], besedilo: "" },
      { klici: [{ id: "b", ime: "kernel_ukaz", argumenti: { q: "git status" } }], besedilo: "" },
      { klici: [], besedilo: "Koncano." },
    ];
    const o = ustvariOrkestrator(root, {
      oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, orodja: [beri, ukaz],
      klicModela: async () => ({ ok: true, ...koraki[Math.min(i++, koraki.length - 1)]!, usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "konec" }),
    });
    const n = await o.nova({ cilj: "Preglej kopijo." });
    return { s: await o.teci(n.id), izvedeno };
  };
  it("izid nad delovno kopijo naloge (zaupen): naslednji kernel_ukaz tece brez vprasanja", async () => {
    const { s, izvedeno } = await potek(true);
    assert.deepEqual(izvedeno, ["ukaz"]);
    assert.equal(s.faza, "koncano");
  });
  it("izid iz zunanjega vira (nezaupan): naslednji kernel_ukaz caka lastnika", async () => {
    const { s, izvedeno } = await potek(false);
    assert.deepEqual(izvedeno, []);
    assert.equal(s.faza, "caka-potrditev");
  });
  it("prava orodja: preberi_datoteko je zaupen samo nad kopijo TE naloge", async () => {
    const e = await okolje();
    const k = await kopija(e);
    const pd = e.o("preberi_datoteko");
    assert.equal(await pd.zaupenIzid!({ pot: path.join(k, "a.ts") }, { nalogaId: NALOGA }), true);
    assert.equal(await pd.zaupenIzid!({ pot: path.join(k, "a.ts") }, { nalogaId: "o-00000000000000b2" }), false, "kopija druge naloge");
    assert.equal(await pd.zaupenIzid!({ pot: path.join(e.proj, "a.ts") }, { nalogaId: NALOGA }), false, "glavno drevo");
    assert.equal(e.o("isci_splet").zaupenIzid, undefined, "splet nikoli zaupen");
  });
});

describe("naloga 44 (tocka 9): obvestilo o ugasnitvi orodij", () => {
  it("ugasnitev zaradi mirovanja javi »Orodja računalnika sem ugasnila.«", async () => {
    const { UpraviteljKernela, SPOROCILO_UGASNILA } = await import("./lina-kernel.server.ts");
    const obvestila: string[] = [];
    const h: { sprozi: (() => void) | null } = { sprozi: null };
    const u = new UpraviteljKernela({ obvesti: (b) => void obvestila.push(b), casovnik: { nastavi: (fn) => (h.sprozi = fn), pocisti: () => undefined } });
    // brez zagnanega procesa: uporabi Kernel lazno »tece« (zagotovi in ustavi nadomestena)
    let tece = true;
    Object.assign(u, { zagotovi: async () => ({ ok: true, zagnan: false }), tece: () => tece, ustavi: async () => { const b = tece; tece = false; return b; } });
    await u.uporabi("o-00000000000000a1", async () => 1);
    assert.ok(h.sprozi, "mirovanje nastavljeno");
    h.sprozi();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(obvestila, [SPOROCILO_UGASNILA]);
  });
});

describe("naloga 44 (tocka 8): »da« v namiznem pogovoru na vprasanje orkestratorja", () => {
  const priprava = async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const va = await import("./vprasanja-agentov.server.ts");
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n44-da-")));
    const token = await setupOwner("geslo-test-1234", root);
    const naloga = `o-${Math.random().toString(16).slice(2, 10).padEnd(16, "0")}`;
    va.odpriTekVLini(root, naloga, "", true);
    return { root, token, naloga, va };
  };
  it("en cakajoc klic: »da« ga potrdi (en klic), »ne« zavrne; brez vprasanja »da« ni potrditev", async () => {
    const { obdelajPotrditevOrkestratorja } = await import("./asistent-pogovor.server.ts");
    const { root, token, naloga, va } = await priprava();
    assert.equal(await obdelajPotrditevOrkestratorja(root, token, "da"), null, "nic ne caka");
    const v1 = va.zastaviVprasanjeVLini(root, naloga, "kernel_ukaz", { ukaz: ["git", "commit"] });
    assert.match(String(await obdelajPotrditevOrkestratorja(root, token, "da")), /Potrdila sem »kernel_ukaz« \(en klic\)/);
    assert.deepEqual(await v1.odgovor, { dovoli: true, kdo: "lastnik", sporocilo: "" });
    assert.equal(await obdelajPotrditevOrkestratorja(root, token, "da"), null, "drugi »da« nima vec vprasanja");
    const v2 = va.zastaviVprasanjeVLini(root, naloga, "zapisi_datoteko", { pot: "/x" });
    assert.match(String(await obdelajPotrditevOrkestratorja(root, token, "ne")), /ne izvedem/);
    assert.equal((await v2.odgovor).dovoli, false);
  });
  it("dve cakajoci vprasanji: »da« ni enoznacen in ne potrdi nicesar; navadno besedilo ni potrditev", async () => {
    const { obdelajPotrditevOrkestratorja } = await import("./asistent-pogovor.server.ts");
    const { root, token, naloga, va } = await priprava();
    va.zastaviVprasanjeVLini(root, naloga, "kernel_ukaz", { ukaz: ["rm", "x"] });
    va.zastaviVprasanjeVLini(root, naloga, "potisni_vejo", { mapa: "/k", commit: "a".repeat(40) });
    assert.match(String(await obdelajPotrditevOrkestratorja(root, token, "da")), /ni enoznačen/);
    assert.equal(va.stanjeVprasanjZaRoot(root).vprasanja.filter((v) => v.stanje === "caka").length, 2);
    assert.equal(await obdelajPotrditevOrkestratorja(root, token, "Kaj delaš?"), null);
  });
});

describe("naloga 44 (tocki 14 in 15): naloga tece naprej sama; ustavi samo izbrano", () => {
  const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null } as const;
  const beri = (izvedeno: string[]): OrodjeOrkestratorja => ({ razred: "branje", definicija: { ime: "beri", opis: "beri", parametri: { type: "object", properties: { q: { type: "string" } } } }, izvedi: async (a) => (izvedeno.push(String(a.q)), { ok: true, rezultat: "x" }) });
  it("iztek meje kroga: vmesno porocilo in nadaljevanje brez lastnika; po zadnjem krogu ustavljeno", async () => {
    const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
    const { NAJVEC_KROGOV } = await import("./orkestrator.ts");
    const root = await mkdtemp(path.join(os.tmpdir(), "lina-n44-krog-"));
    const izvedeno: string[] = [];
    let i = 0;
    const o = ustvariOrkestrator(root, { ...brez, orodja: [beri(izvedeno)], klicModela: async () => ({ ok: true, besedilo: "", klici: [{ id: "x", ime: "beri", argumenti: { q: `k${++i}` } }], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "orodje" }) });
    const n = await o.nova({ cilj: "Dolga naloga.", proracun: { najvecKorakov: 2 } });
    const s = await o.teci(n.id);
    assert.equal(s.faza, "ustavljeno");
    assert.equal(s.razlog, "koraki");
    assert.equal(s.koraki, 2 * (NAJVEC_KROGOV + 1), "vsak krog ima svojo mejo");
    assert.equal(s.dogodki.filter((d) => d.vrsta === "vmesno" && /Vmesno poročilo/.test(d.besedilo)).length, NAJVEC_KROGOV);
  });
  it("dve nalogi: ustavi prvo, druga konca; vsaka ima svoje stanje", async () => {
    const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
    const root = await mkdtemp(path.join(os.tmpdir(), "lina-n44-dve-"));
    const o = ustvariOrkestrator(root, { ...brez, orodja: [beri([])], klicModela: async () => ({ ok: true, besedilo: "Koncano.", klici: [], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "konec" }) });
    const a = await o.nova({ cilj: "Prva." });
    const b = await o.nova({ cilj: "Druga." });
    await o.ustavi(a.id);
    const sb = await o.teci(b.id);
    assert.equal((await o.preberi(a.id))?.faza, "ustavljeno");
    assert.equal(sb.faza, "koncano");
  });
});
