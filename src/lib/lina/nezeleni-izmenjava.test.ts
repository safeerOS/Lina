/** Skupen seznam blokiranih, stikalo tujine in zavrnjeni klici med telefonom in racunalnikom (0.2.64). Stevilke so izmisljene. */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { KLICNE_KODE } from "./filter-klicev.ts";
import { blokirajStevilko, preveriKlicatelja, zavrnjeniKlici } from "./filter-klicev.server.ts";
import { imenikShrani } from "./imenik.server.ts";
import { kliciZaPrikaz } from "./imenik.ts";
import { sprejemKlicaTelefona } from "./live/telefon-zagon.server.ts";
import { loadPravila, nastaviDodatekIzTelefona, savePravila } from "./pravila.server.ts";
import { steviloNepreverjenih } from "./preverjeni-klici.ts";
import { DATOTEKA_MAP, izmenjajSinhron, kliciTelefona, MEJA_ODGOVORA_B, preveriZahtevo } from "./sinhron-telefon.server.ts";

const mape: string[] = [];
afterEach(async () => { for (const m of mape.splice(0)) await rm(m, { recursive: true, force: true }); });
const NEMEC = "+4900000010";
const DOMACA = "+38640000181";

async function lina() {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-nezeleni-"));
  mape.push(dir);
  const token = await setupOwner("geslo-test-1234", dir);
  await savePravila({ mapaZapiskov: path.join(dir, "zapiski") } as never, token, dir).catch(() => undefined);
  return { dir, token };
}
const poslji = (dir: string, nezeleni?: unknown, vec: object = {}) => izmenjajSinhron(preveriZahtevo({ rev: 0, klici: [], ...(nezeleni === undefined ? {} : { nezeleni }), ...vec }), dir);
const vnos = (s: string, b: boolean, cas: number) => ({ s, b, cas });

describe("skupen seznam blokiranih s telefonom", () => {
  it("star telefon polja ne poslje in ga ne dobi; nic se ne spremeni", async () => {
    const { dir, token } = await lina();
    await blokirajStevilko(DOMACA, true, token, dir);
    const o = await poslji(dir);
    assert.equal("nezeleni" in o, false);
    assert.deepEqual((await loadPravila(dir)).blokirane, [DOMACA]);
  });
  it("blokada gre v obe smeri, izbris se ne vrne, zadnja sprememba zmaga", async () => {
    const { dir, token } = await lina();
    const t0 = Date.now();
    await blokirajStevilko(DOMACA, true, token, dir);
    const o = await poslji(dir, { stevilke: [vnos(NEMEC, true, t0)] });
    assert.deepEqual([...(await loadPravila(dir)).blokirane!].sort(), [DOMACA, NEMEC].sort());
    assert.deepEqual(o.nezeleni!.stevilke.map((x) => [x.s, x.b]), [[DOMACA, true]], "samo, cesar telefon se nima");
    assert.ok(o.nezeleni!.stevilke[0].cas >= t0);
    // odblokada na racunalniku: stara blokada telefona je ne vrne, telefon dobi izbris
    await blokirajStevilko(NEMEC, false, token, dir);
    const o2 = await poslji(dir, { stevilke: [vnos(NEMEC, true, t0), ...o.nezeleni!.stevilke] });
    assert.deepEqual((await loadPravila(dir)).blokirane, [DOMACA]);
    assert.deepEqual(o2.nezeleni!.stevilke.map((x) => [x.s, x.b]), [[NEMEC, false]]);
    // odblokada na telefonu
    const o3 = await poslji(dir, { stevilke: [vnos(DOMACA, false, Date.now() + 1000), ...o2.nezeleni!.stevilke] });
    assert.deepEqual((await loadPravila(dir)).blokirane, []);
    assert.deepEqual(o3.nezeleni!.stevilke, []);
  });
  it("seznam izpred posodobitve nima casa: izrecna sprememba telefona je novejsa; tudi zapis starejse Line se opazi", async () => {
    const { dir } = await lina();
    const p = JSON.parse(await readFile(path.join(dir, "pravila.json"), "utf8").catch(() => "{}"));
    await writeFile(path.join(dir, "pravila.json"), JSON.stringify({ ...p, blokirane: [DOMACA, NEMEC], zavrniTujino: true, tujinaIzjeme: "+43" }));
    await poslji(dir, { stevilke: [vnos(DOMACA, false, Date.now() - 60_000)], tujina: { vklop: false, izjeme: "", cas: Date.now() - 60_000 } });
    assert.deepEqual((await loadPravila(dir)).blokirane, [NEMEC]);
    assert.equal((await loadPravila(dir)).zavrniTujino, false);
    // starejsa Lina odblokira mimo casov
    const q = JSON.parse(await readFile(path.join(dir, "pravila.json"), "utf8"));
    await writeFile(path.join(dir, "pravila.json"), JSON.stringify({ ...q, blokirane: [] }));
    const o = await poslji(dir, { stevilke: [vnos(NEMEC, true, 1)] });
    assert.deepEqual(o.nezeleni!.stevilke.filter((x) => x.s === NEMEC).map((x) => x.b), [false]);
  });
  it("stikalo tujine in izjeme: privzeto stanje racunalnika ne prepise telefona, novejse zmaga; znane stevilke gredo samo ob vklopu", async () => {
    const { dir, token } = await lina();
    await imenikShrani({ ime: "Stik", telefon: NEMEC }, token, dir);
    await imenikShrani({ ime: "Domaci", telefon: DOMACA }, token, dir);
    await writeFile(path.join(dir, "obvestila.json"), JSON.stringify({ vip: ["+43 0000010"] }));
    const o = await poslji(dir, { stevilke: [] });
    assert.equal(o.nezeleni!.tujina, undefined);
    assert.deepEqual(o.nezeleni!.znane, []);
    const cas = Date.now() - 5000;
    const o2 = await poslji(dir, { stevilke: [], tujina: { vklop: true, izjeme: "+385, 0043", cas } });
    const p = await loadPravila(dir);
    assert.deepEqual([p.zavrniTujino, p.tujinaIzjeme], [true, "+385, +43"]);
    assert.deepEqual(o2.nezeleni!.znane, ["+430000010", NEMEC], "VIP prvi, samo tuje");
    await savePravila({ tujinaIzjeme: "+39" }, token, dir);
    const o3 = await poslji(dir, { stevilke: [], tujina: { vklop: true, izjeme: "+385, +43", cas } });
    assert.deepEqual([o3.nezeleni!.tujina!.vklop, o3.nezeleni!.tujina!.izjeme], [true, "+39"]);
    assert.ok(o3.nezeleni!.tujina!.cas > cas);
  });
  it("podatek telefona je nezaupan: napacni vnosi se preskocijo, zahteva uspe, ostala pravila ostanejo", async () => {
    const { dir, token } = await lina();
    await savePravila({ slog: "uradno" } as never, token, dir);
    const slabi = [null, 5, vnos("112", true, 5), vnos("040000181", true, 5), { s: DOMACA, b: "da", cas: 5 }, vnos(DOMACA, true, -1), vnos(DOMACA, true, 1.5), vnos(DOMACA, true, Date.now() + 2 * 86_400_000), vnos("__proto__", true, 5)];
    for (const n of [5, null, [], { stevilke: 5, tujina: 5 }, { stevilke: slabi, tujina: { vklop: "da", izjeme: "+43", cas: 5 } }, { stevilke: [], tujina: { vklop: true, izjeme: "Avstrija", cas: Date.now() + 2 * 86_400_000 } }]) await poslji(dir, n);
    const p = await loadPravila(dir);
    assert.deepEqual([p.blokirane, p.zavrniTujino, p.slog], [[], false, "uradno"]);
  });
  it("dolg seznam: odgovor ostane v mejah in pride do konca v vec krogih, na disku najvec 500", async () => {
    const { dir } = await lina();
    const vsi = Array.from({ length: 1200 }, (_, i) => vnos(`+4930${1_000_000 + i}`, true, i + 10));
    await poslji(dir, { stevilke: vsi });
    assert.equal((await loadPravila(dir)).blokirane!.length, 500);
    const znani: Array<{ s: string; b: boolean; cas: number }> = [];
    let krogi = 0;
    for (let se = true; se && krogi < 20; krogi++) {
      const o = await poslji(dir, { stevilke: znani });
      assert.ok(Buffer.byteLength(JSON.stringify(o)) < MEJA_ODGOVORA_B);
      znani.push(...o.nezeleni!.stevilke);
      se = o.nezeleni!.se === true;
    }
    assert.equal(znani.filter((x) => x.b).length, 500);
    assert.ok(krogi > 1 && krogi < 10);
  });
  it("pokvarjena pravila.json: nic se ne prepise, sinhronizacija klicev dela", async () => {
    const { dir } = await lina();
    await writeFile(path.join(dir, "pravila.json"), "{pokvarjeno");
    const o = await poslji(dir, { stevilke: [vnos(DOMACA, true, 5)] });
    assert.equal(o.nezeleni, undefined);
    assert.equal(await readFile(path.join(dir, "pravila.json"), "utf8"), "{pokvarjeno");
  });
});

describe("vrnitev na Lino 0.2.63 in ponovna posodobitev", () => {
  const DRUGA = "+38640000182";
  const ODBLOKIRANA = "+38640000183";
  /** 0.2.63 polj ne pozna: ob prvem shranjevanju katere koli nastavitve jih izpusti iz pravila.json, nezeleni-cas.json ostane. */
  async function poVrnitvi() {
    const l = await lina();
    await blokirajStevilko(DOMACA, true, l.token, l.dir);
    await blokirajStevilko(DRUGA, true, l.token, l.dir);
    // odblokirana ze pred vrnitvijo: tudi po njej ostane odblokirana
    await blokirajStevilko(ODBLOKIRANA, true, l.token, l.dir);
    await blokirajStevilko(ODBLOKIRANA, false, l.token, l.dir);
    await savePravila({ zavrniTujino: true, tujinaIzjeme: "+385" }, l.token, l.dir);
    const { nezeleni } = await poslji(l.dir, { stevilke: [] });
    const pot = path.join(l.dir, "pravila.json");
    const { blokirane: _b, zavrniTujino: _z, tujinaIzjeme: _t, ...stara } = JSON.parse(await readFile(pot, "utf8"));
    await writeFile(pot, JSON.stringify({ ...stara, cakanjeSekund: 20 }));
    return { ...l, pot, telefon: { stevilke: nezeleni!.stevilke, tujina: nezeleni!.tujina } };
  }
  const seznam = async (dir: string) => { const p = await loadPravila(dir); return [[...p.blokirane!].sort(), p.zavrniTujino, p.tujinaIzjeme]; };
  const VSE = [[DOMACA, DRUGA], true, "+385"];

  it("blokirana in tuja stevilka sta zavrnjeni takoj, brez zapisa ali izmenjave", async () => {
    const { dir } = await poVrnitvi();
    assert.equal(await preveriKlicatelja(DOMACA, dir), "blokirana");
    assert.equal(await preveriKlicatelja(NEMEC, dir), "tujina");
    assert.deepEqual(await seznam(dir), VSE);
  });
  it("izmenjava telefonu ne poslje izbrisa, tudi ce v istem krogu pride sprememba navodil ali dodatka", async () => {
    const { dir, telefon } = await poVrnitvi();
    await nastaviDodatekIzTelefona("n8n", true, dir, { namestiSlovenskega: () => undefined, uskladiRsdo: async () => undefined, uskladiDodatke: async () => undefined });
    const o = await poslji(dir, telefon, { navodila: { besedilo: "Govori kratko.", cas: Date.now() } });
    assert.deepEqual([o.nezeleni!.stevilke, o.nezeleni!.tujina], [[], undefined]);
    assert.deepEqual(await seznam(dir), VSE);
    assert.equal((await loadPravila(dir)).navodila, "Govori kratko.");
  });
  it("shranjena nastavitev in nova blokada ohranita seznam; odblokada odstrani samo svojo stevilko", async () => {
    const { dir, token } = await poVrnitvi();
    await savePravila({ slog: "uradno" } as never, token, dir);
    assert.deepEqual(await seznam(dir), VSE);
    const drugi = await poVrnitvi();
    await blokirajStevilko(NEMEC, true, drugi.token, drugi.dir);
    await blokirajStevilko(DRUGA, false, drugi.token, drugi.dir);
    assert.deepEqual((await seznam(drugi.dir))[0], [DOMACA, NEMEC]);
    const o = await poslji(drugi.dir, drugi.telefon);
    assert.deepEqual(o.nezeleni!.stevilke.map((x) => [x.s, x.b]).sort(), [[DRUGA, false], [NEMEC, true]].sort(), "telefon izve samo za pravi spremembi");
  });
  it("kar je telefon medtem spremenil, velja; izrecno prazen seznam ostane izbris", async () => {
    const { dir, telefon } = await poVrnitvi();
    await poslji(dir, { ...telefon, stevilke: [vnos(DOMACA, false, Date.now() + 1000), ...telefon.stevilke.filter((x) => x.s !== DOMACA)] });
    assert.deepEqual((await seznam(dir))[0], [DRUGA]);
    const pot = path.join(dir, "pravila.json");
    const { zavrniTujino: _z, tujinaIzjeme: _t, ...delno } = JSON.parse(await readFile(pot, "utf8"));
    await writeFile(pot, JSON.stringify({ ...delno, blokirane: [] }));
    assert.deepEqual(await seznam(dir), [[], true, "+385"], "vrne se samo, cesar v zapisu ni");
  });
  it("pokvarjena pravila.json: privzeta pravila ne izbrisejo blokiranih; brez casov se nic ne izmisli", async () => {
    const { dir, pot, telefon } = await poVrnitvi();
    await writeFile(pot, "{pokvarjeno");
    assert.deepEqual(await seznam(dir), VSE);
    const o = await poslji(dir, telefon);
    assert.deepEqual([o.nezeleni!.stevilke, o.nezeleni!.tujina], [[], undefined]);
    const nova = await lina();
    await writeFile(path.join(nova.dir, "pravila.json"), JSON.stringify({ prevzem: "vsi" }));
    assert.deepEqual(await seznam(nova.dir), [[], false, ""]);
  });
});

describe("zavrnjen klic telefona v seznamu", () => {
  const klic = (id: string, vec: object = {}) => ({ id, casZacetka: Date.now() - 1000, stevilka: NEMEC, trajanjeS: 0, nujno: false, povzetek: "Zavrnjen: tujina", nacin: "osebna", brezSporocilaRazlog: "Zavrnjen: tujina", ...vec });
  it("razlog je viden, klic ne prizge zvonca, ne dobi mape in ne gre med stike; neznan razlog se ne prenese", async () => {
    const { dir } = await lina();
    const o = await poslji(dir, undefined, { klici: [klic("a", { zavrnjen: "tujina" }), klic("b", { zavrnjen: "blokirana" }), klic("c", { zavrnjen: "<b>" })] });
    assert.deepEqual(o.klici.map((k) => k.zavrnjen), ["tujina", "blokirana", undefined]);
    const k = await kliciTelefona(dir);
    assert.deepEqual(k.map((x) => x.zavrnjen), ["tujina", "blokirana", undefined]);
    const samo = k.filter((x) => x.zavrnjen);
    assert.equal(steviloNepreverjenih(samo, { sidi: new Set(), zadnjiOgled: "" } as never), 0);
    assert.deepEqual(kliciZaPrikaz(samo, []), []);
    const m = JSON.parse(await readFile(path.join(dir, DATOTEKA_MAP), "utf8"));
    assert.deepEqual([m.a, m.b], ["", ""]);
  });
  it("mnozica zavrnjenih klicev ne izrine pravih", async () => {
    const { dir } = await lina();
    await poslji(dir, undefined, { klici: [klic("pravi")] });
    for (let i = 0; i < 5; i++) await poslji(dir, undefined, { klici: Array.from({ length: 220 }, (_, j) => klic(`z-${i}-${j}`, { zavrnjen: "blokirana" })) });
    const k = await kliciTelefona(dir);
    assert.ok(k.some((x) => x.callSid.endsWith("pravi")));
    assert.equal(k.filter((x) => x.zavrnjen).length, 200);
  });
  it("rezerva na racunalniku: klic je bil ze dvignjen, zapis je »prekinjen«", async () => {
    const { dir, token } = await lina();
    await blokirajStevilko(DOMACA, true, token, dir);
    assert.equal(await sprejemKlicaTelefona(dir, "tel-1", () => new Date(2026, 0, 6, 10, 0), DOMACA), "zavrnjen");
    assert.deepEqual((await zavrnjeniKlici(dir)).map((c) => [c.zavrnjen, c.prekinjen]), [["blokirana", true]]);
  });
});

it("tabela klicnih kod na telefonu je enaka", async () => {
  const kt = await readFile(new URL("../../../openline/android/protocol/src/main/kotlin/si/safeer/lina/protocol/FilterKlicev.kt", import.meta.url), "utf8");
  const tel = Object.fromEntries([...kt.matchAll(/"(\+\d{1,3})" to "([A-Z ]+)"/g)].map((m) => [m[1], m[2].split(" ")]));
  assert.deepEqual(tel, KLICNE_KODE);
});
