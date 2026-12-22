/**
 * Pregled delte 3 (20. 12. 2026, VISOKO): vsako stanje streznika, ki sprejme goli »da / ja / ok / yes«, mora imeti svoje vprasanje kot
 * ZADNJE Linino sporocilo z oznako cakaPotrditev (odjemalec jo bere kot cakaNate: zanka poslusanja in vrsta takrat »da« ne posljeta
 * sami, kartica »Čaka tebe« pokaze potrditev). Stanja: listina, klik / snemanje, paket, vprasanje orkestratorja, predlog naloge,
 * cevovod izdaje, n8n. Brez omrezja in brez zagona programov (PATH je med »da« prazen).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { asistentPogovor, dodajSporociloLine, type SporociloAsistenta } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { en, sl } from "./besedila.ts";
import { cakajociPredlogIzdaje } from "./cevovod-izdaje.server.ts";
import { vprasanjeZaPotrditevIzdaje, type PredlogIzdaje } from "./cevovod-izdaje.ts";
import { predlagajClaudeNalogo, stanjeClaudeNalog } from "./claude-naloge.server.ts";
import { oblikujPredlogPotrditveN8n } from "./n8n.ts";
import { jePonudbaPotrditve } from "./ponudba-potrditve.ts";
import { loadPravila, savePravila } from "./pravila.server.ts";

const KOREN = realpathSync(mkdtempSync(path.join(tmpdir(), "lina-goli-da-")));
after(() => rmSync(KOREN, { recursive: true, force: true }));
const okolje = { ...process.env };
let stevec = 0;
beforeEach(() => undefined);
afterEach(() => {
  for (const k of ["LINA_DATA", "PATH", "HOME"] as const) {
    if (okolje[k] === undefined) delete process.env[k];
    else process.env[k] = okolje[k];
  }
});

async function pripravi(): Promise<{ dir: string; dom: string; token: string }> {
  const osnova = path.join(KOREN, `d${++stevec}`);
  const dir = path.join(osnova, "podatki");
  const dom = path.join(osnova, "dom");
  mkdirSync(dir, { recursive: true });
  mkdirSync(dom, { recursive: true });
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await savePravila({ nacinKlica: "osebna" }, token, dir);
  return { dir, dom, token };
}
/** Med golim »da« ni nobenega programa na poti: tudi brez popravka se nic ne zazene (git, coderabbit, terminal, agent). */
function brezProgramov(dom: string) {
  const prazna = path.join(dom, "prazna-pot");
  mkdirSync(prazna, { recursive: true });
  process.env.PATH = prazna;
  process.env.HOME = dom;
}
const zadnje = (z: { zgodovina: SporociloAsistenta[] }) => z.zgodovina[z.zgodovina.length - 1]!;
const VMES = "Naloga v ozadju je končana: 3 datoteke pregledane.";

describe("goli »da«: vprasanje je zadnje Linino sporocilo in nosi cakaPotrditev", { concurrency: 1 }, () => {
  it("cevovod izdaje: besedilo vprasanja prepozna tudi jePonudbaPotrditve (sl in en)", () => {
    const p: PredlogIzdaje = { id: "izd-1", mapa: "/home/x/lina-delo/a", veja: "v", vrsta: "racunalnik", ustvarjenoMs: 0, poteceMs: 1 };
    assert.equal(jePonudbaPotrditve(vprasanjeZaPotrditevIzdaje(p, false)), true, "sl");
    assert.equal(jePonudbaPotrditve(vprasanjeZaPotrditevIzdaje(p, true)), true, "en");
    assert.equal(jePonudbaPotrditve(vprasanjeZaPotrditevIzdaje({ ...p, vrsta: "android" }, false)), true, "sl android");
  });

  it("cevovod izdaje: vprasanje nosi oznako; po vmesnem Lininem sporocilu goli »da« cevovoda NE izvede, ampak vprasanje ponovi", async () => {
    const { dir, dom, token } = await pripravi();
    const kopija = path.join(dom, "kopija");
    mkdirSync(kopija);
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd: kopija, stdio: "ignore" });
    git("init", "-q", "-b", "veja-preizkusa");
    git("commit", "-q", "--allow-empty", "-m", "zacetek");
    const v = await asistentPogovor(`Cevovod izdaje za Linux iz ${kopija}`, token, dir);
    assert.match(zadnje(v).besedilo, /veja-preizkusa/);
    assert.equal(zadnje(v).cakaPotrditev, true, "vprasanje izdaje caka potrditev");
    // Lina sama zapise izid druge naloge: vprasanje izdaje ni vec zadnje sporocilo, odjemalec ne kaze potrditve
    await dodajSporociloLine(dir, VMES);
    brezProgramov(dom);
    const d = await asistentPogovor("ja", token, dir);
    assert.notEqual(await cakajociPredlogIzdaje(dir), null, "predlog se caka: »ja« ga ni porabil");
    assert.match(zadnje(d).besedilo, /veja-preizkusa[\s\S]*»da«/, "Lina vprasanje ponovi");
    assert.equal(zadnje(d).cakaPotrditev, true);
    // vprasanje je spet zadnje Linino sporocilo: »da« zdaj velja in predlog porabi (cevovod se brez programov ustavi pri prvem koraku)
    const k = await asistentPogovor("da", token, dir);
    assert.equal(await cakajociPredlogIzdaje(dir), null, "»da« na vidno vprasanje predlog porabi (ne sprasuje v neskoncnost)");
    assert.match(zadnje(k).besedilo, /Cevovod izdaje se je ustavil/);
    assert.equal(zadnje(k).cakaPotrditev, undefined);
  });

  it("cevovod izdaje: »ne« preklice tudi, ko vprasanje ni zadnje sporocilo (varna smer ostane takojsnja)", async () => {
    const { dir, token } = await pripravi();
    const { pripraviPredlogIzdaje } = await import("./cevovod-izdaje.server.ts");
    const r = await pripraviPredlogIzdaje(dir, "Cevovod izdaje", { mapa: dir, veja: "v", zazeni: async () => ({ ok: true, stdout: "", stderr: "", koda: 0 }) });
    await dodajSporociloLine(dir, r.vprasanje);
    assert.equal((await (await import("./asistent-pogovor.server.ts")).asistentZgodovina(token, dir)).at(-1)?.cakaPotrditev, true, "tudi vprasanje, ki ga zapise Lina sama, nosi oznako");
    await dodajSporociloLine(dir, VMES);
    const n = await asistentPogovor("ne", token, dir);
    assert.match(zadnje(n).besedilo, /preklican/);
    assert.equal(await cakajociPredlogIzdaje(dir), null);
  });

  it("predlog naloge: po vmesnem Lininem sporocilu goli »da« naloge NE potrdi, ampak pokaze vprasanje z oznako", async () => {
    const { dir, dom, token } = await pripravi();
    const projekt = path.join(dom, "projekt");
    mkdirSync(projekt);
    const z = await predlagajClaudeNalogo(dir, projekt, "Preglej README in popravi tipkarske napake.", { dom, najdi: (p) => (p === "claude" ? "/usr/bin/claude" : null), preveriZagon: async () => ({ koda: 0, izpis: "2.1.331 (Claude Code)", potekel: false }) });
    assert.equal(z?.stanje, "caka", "predlog caka");
    // kljuc vezave: mapa v javnem stanju je ista kot v zapisu, ki ga Lina izpise v opombi »Predlog naloge ... v mapi »...« čaka vašo potrditev.«
    assert.equal((await stanjeClaudeNalog(token, dir, { dom })).naloge[0]?.mapa, z!.mapa);
    assert.match(readFileSync(new URL("./asistent-pogovor.server.ts", import.meta.url), "utf8"), /v mapi »\$\{z\.mapa\}« čaka vašo potrditev\./);
    await dodajSporociloLine(dir, VMES);
    brezProgramov(dom);
    const d = await asistentPogovor("da", token, dir);
    const stanje = await stanjeClaudeNalog(token, dir, { dom });
    assert.deepEqual(stanje.naloge.map((n) => n.stanje), ["caka"], "naloga se caka: »da« je ni potrdil");
    assert.match(zadnje(d).besedilo, /Preglej README[\s\S]*»da«/, "lastnik vidi, kaj potrjuje");
    assert.equal(zadnje(d).cakaPotrditev, true);
    assert.ok(zadnje(d).besedilo.includes(`»${z!.mapa}« čaka vašo potrditev`));
    // vprasanje te naloge je zadnje Linino sporocilo (Linino vprasanje ali opomba ob odgovoru modela): »da« gre naprej v potrditev,
    // ne v ponovno vprasanje (brez programov potrditev pade, zato null ali besedilo napake, nikoli { vprasanje })
    const { obdelajPotrditevNaloge } = await import("./asistent-pogovor.server.ts");
    for (const vidno of [zadnje(d).besedilo, `Seveda. (Predlog naloge za Claude Code v mapi »${z!.mapa}« čaka vašo potrditev. Odgovorite z »da« ali kliknite spodnji gumb za zagon.)`]) {
      const r = await obdelajPotrditevNaloge(dir, token, "da", new Date(), { zadnjiLinin: vidno, en: false });
      assert.ok(r === null || typeof r === "string", JSON.stringify(r));
    }
    assert.deepEqual(await obdelajPotrditevNaloge(dir, token, "da", new Date(), { zadnjiLinin: VMES, en: true }).then((r) => (r && typeof r === "object" ? /is awaiting your confirmation[\s\S]*Reply "yes"/.test(r.vprasanje) : r)), true, "en");
    // »ne« ostane takojsen (varna smer)
    const n = await asistentPogovor("ne", token, dir);
    assert.match(zadnje(n).besedilo, /preklicala/);
    assert.deepEqual((await stanjeClaudeNalog(token, dir, { dom })).naloge.filter((x) => x.stanje === "caka"), []);
  });

  it("paket: vprasanje nosi oznako; po vmesnem Lininem sporocilu goli »da« navodila NE shrani", async () => {
    const { dir, token } = await pripravi();
    const p = await asistentPogovor("Pričakujem paket, naj ga pustijo pri sosedu.", token, dir);
    assert.ok(zadnje(p).besedilo.endsWith(sl.paketKlepetVprasanje));
    assert.equal(zadnje(p).cakaPotrditev, true);
    await dodajSporociloLine(dir, VMES);
    await asistentPogovor("da", token, dir).catch(() => undefined); // brez modela: odgovora ni, pomembno je, da se navodilo ne shrani
    assert.equal((await loadPravila(dir)).paketNavodilo ?? "", "", "»da« po vmesnem sporocilu ni potrditev paketa");
    assert.equal(jePonudbaPotrditve(`x ${en.paketKlepetVprasanje}`), true, "en");
  });

  it("vprasanje orkestratorja: predogled nosi oznako; po vmesnem Lininem sporocilu goli »da« dejanja NE potrdi", async () => {
    const { dir, token } = await pripravi();
    const va = await import("./vprasanja-agentov.server.ts");
    const naloga = "o-00000000000000b7";
    va.odpriTekVLini(dir, naloga, "", true);
    const v = va.zastaviVprasanjeVLini(dir, naloga, "kernel_ukaz", { ukaz: ["git", "commit"] });
    let odgovor: { dovoli: boolean } | null = null;
    void v.odgovor.then((o) => (odgovor = o));
    const p = await asistentPogovor("da", token, dir);
    assert.match(zadnje(p).besedilo, /Čaka potrditev dejanja »kernel_ukaz«/);
    assert.equal(zadnje(p).cakaPotrditev, true);
    await dodajSporociloLine(dir, VMES);
    const d = await asistentPogovor("da", token, dir);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(odgovor, null, "dejanje ni potrjeno: predogled ni bil vec zadnje sporocilo");
    assert.match(zadnje(d).besedilo, /Čaka potrditev dejanja »kernel_ukaz«/, "predogled se pokaze znova");
    // predogled je spet zadnje sporocilo: »da« zdaj velja
    const k = await asistentPogovor("da", token, dir);
    assert.match(zadnje(k).besedilo, /Potrdila sem »kernel_ukaz«/);
    assert.deepEqual(await v.odgovor, { dovoli: true, kdo: "lastnik", sporocilo: "" });
  });

  it("listina, klik, snemanje in n8n so ze vezani na zadnje Linino sporocilo: njihova vprasanja prepozna jePonudbaPotrditve", () => {
    const pogovor = readFileSync(new URL("./asistent-pogovor.server.ts", import.meta.url), "utf8");
    const vabili = [...pogovor.matchAll(/const vabilo = en \? `([^`]+)` : `([^`]+)`;/g)].flatMap((m) => [m[1]!, m[2]!]);
    assert.equal(vabili.length, 2, "vabilo listine (en, sl)");
    for (const b of vabili) assert.equal(jePonudbaPotrditve(b.replace(/\\n/g, "\n")), true, b);
    const ukazi = readFileSync(new URL("./lokalni-ukazi.server.ts", import.meta.url), "utf8");
    const vprasanja = [...ukazi.matchAll(/const vprasanje = `([^`]+)`;/g)].map((m) => m[1]!).filter((b) => !b.includes("PREDPONA_MCP")); // MCP potrdi samo fraza, ne goli »da«
    assert.equal(vprasanja.length, 3, "klikni N, klikni ime, snemaj");
    for (const b of vprasanja) assert.equal(jePonudbaPotrditve(b), true, b);
    // vedenje (potek, vmesno sporocilo, »ne«) meri pogovor-potrditve-0264.test.ts
    assert.match(ukazi, /if \(zadnjiLinin === vprasanje && seCaka\(nase\)\) return nase\.ukaz;/, "klik: »da« samo na zadnje Linino sporocilo");
    const n8n = { id: "n8n-1", vrsta: "zazeni" as const, imeToka: "Tok", povzetek: "Zagon toka." };
    assert.equal(jePonudbaPotrditve(oblikujPredlogPotrditveN8n(n8n, "sl")), true, "n8n sl");
    assert.equal(jePonudbaPotrditve(oblikujPredlogPotrditveN8n(n8n, "en")), true, "n8n en");
  });

  it("krog 5: n8n - Linino sporocilo, ki ID predloga ponovi BREZ fraze, nosi oznako (streznik bi goli »da« sprejel)", async () => {
    const { dir, token } = await pripravi();
    const { asistentZgodovina } = await import("./asistent-pogovor.server.ts");
    await dodajSporociloLine(dir, "Zagon toka Jutranji pregled je pripravljen in ga lahko izvedem (n8n ID: 0123456789abcdef).");
    assert.equal((await asistentZgodovina(token, dir)).at(-1)?.cakaPotrditev, true);
  });

  it("krog 5: cevovod izdaje - »yes« na ANGLESKO vprasanje predlog porabi (ne ponavlja vprasanja v neskoncnost) [A2]", async () => {
    const { dir, dom, token } = await pripravi();
    const { pripraviPredlogIzdaje } = await import("./cevovod-izdaje.server.ts");
    const r = await pripraviPredlogIzdaje(dir, "Cevovod izdaje", { mapa: dir, veja: "v", zazeni: async () => ({ ok: true, stdout: "", stderr: "", koda: 0 }) });
    assert.notEqual(r.predlog, null);
    await dodajSporociloLine(dir, vprasanjeZaPotrditevIzdaje(r.predlog!, true));
    brezProgramov(dom);
    const k = await asistentPogovor("yes", token, dir);
    assert.equal(await cakajociPredlogIzdaje(dir), null, "angleško vprasanje je zadnje Linino sporocilo: »yes« velja");
    assert.equal(zadnje(k).cakaPotrditev, undefined, "odgovor je izid cevovoda, ne ponovljeno vprasanje");
  });

  it("krog 5: predlog naloge - »da« velja samo ob vprasanju z MAPO te naloge, ne ob katerem koli »čaka vašo potrditev« [A4]", async () => {
    const { dir, dom, token } = await pripravi();
    const projekt = path.join(dom, "projekt");
    mkdirSync(projekt);
    const z = await predlagajClaudeNalogo(dir, projekt, "Preglej README.", { dom, najdi: (p) => (p === "claude" ? "/usr/bin/claude" : null), preveriZagon: async () => ({ koda: 0, izpis: "2.1.331 (Claude Code)", potekel: false }) });
    assert.equal(z?.stanje, "caka");
    brezProgramov(dom);
    const { obdelajPotrditevNaloge } = await import("./asistent-pogovor.server.ts");
    for (const tuje of [
      "Predlog gradnje za Linux čaka vašo potrditev v zavihku Računalnik.",
      `Predlog naloge za Claude Code v mapi »${z!.mapa}-druga« čaka vašo potrditev. Odgovorite z »da«.`,
      "The build proposal is awaiting your confirmation in the Computer tab.",
    ]) {
      const r = await obdelajPotrditevNaloge(dir, token, "da", new Date(), { zadnjiLinin: tuje, en: false });
      assert.ok(r !== null && typeof r === "object" && r.vprasanje.includes(`»${z!.mapa}« čaka vašo potrditev`), `tuje vprasanje ne potrdi naloge: ${tuje}`);
    }
    assert.deepEqual((await stanjeClaudeNalog(token, dir, { dom })).naloge.map((n) => n.stanje), ["caka"]);
  });

  it("navadno Linino sporocilo oznake ne dobi", async () => {
    const { dir, token } = await pripravi();
    await dodajSporociloLine(dir, VMES);
    const { asistentZgodovina } = await import("./asistent-pogovor.server.ts");
    assert.equal((await asistentZgodovina(token, dir)).at(-1)?.cakaPotrditev, undefined);
  });
});
