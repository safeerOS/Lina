/**
 * Vitki nacin orodij (ideja: aartiq/servicenow-mcp »lean mode«, ELv2, samo ideja): modelu gre jedro orodij, ostala nalozi s
 * poisci_orodja. Nadomestni model brez omrezja, zacasna mapa podatkov. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import { IME_ISKANJA_ORODIJ, JEDRO_ORODIJ, ovijPodatek, poisciOrodja, type OrodjeOrkestratorja } from "./orkestrator.ts";
import { NASTAVITVE_ORKESTRATORJA, ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { orodjaKernela } from "./lina-kernel.server.ts";
import type { DefinicijaOrodja, KlicOrodja, RezultatOrodij, SporociloOrodja } from "./providers.ts";
import { stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";

const mapa = async (t: TestContext) => {
  const d = await mkdtemp(path.join(tmpdir(), "lina-vitka-"));
  // zapis izpisa (izpisi-orodij) lahko po koncu preizkusa se tece v ozadju
  t.after(() => rm(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return d;
};
const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;
let st = 0;
const klic = (ime: string, argumenti: Record<string, unknown> = {}): KlicOrodja => ({ id: `k${++st}`, ime, argumenti });
const odg = (klici: KlicOrodja[], besedilo = ""): RezultatOrodij =>
  ({ ok: true, besedilo, klici, usage: { vhod: 100, izhod: 20, predpomnjeni: 0 }, razlogKonca: klici.length ? "orodje" : "konec" });

/** Nadomestni model: zabelezi sporocila in definicije orodij vsakega klica. */
function scenarij(koraki: RezultatOrodij[]) {
  const vhodi: SporociloOrodja[][] = [];
  const orodja: DefinicijaOrodja[][] = [];
  const sistemi: string[] = [];
  let i = 0;
  const f: KlicModela = async (s, o, m) => {
    vhodi.push(s.map((x) => ({ ...x })) as SporociloOrodja[]);
    orodja.push([...o]);
    sistemi.push(m.system ?? "");
    return koraki[Math.min(i++, koraki.length - 1)]!;
  };
  return { f, vhodi, orodja, sistemi };
}

function orodje(ime: string, razred: OrodjeOrkestratorja["razred"], izvedi: OrodjeOrkestratorja["izvedi"], opis = ime): OrodjeOrkestratorja {
  return { razred, definicija: { ime, opis, parametri: { type: "object", properties: { pot: { type: "string" } } } }, izvedi };
}

async function cakaj(fn: () => Promise<boolean> | boolean, ms = ROK_CAKANJA_PREIZKUSA_MS): Promise<void> {
  const konec = Date.now() + ms;
  while (Date.now() < konec) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("pogoj ni izpolnjen");
}

const imena = (d: DefinicijaOrodja[]) => d.map((x) => x.ime);
const izid = (vhod: SporociloOrodja[], ime: string) =>
  vhod.filter((x): x is Extract<SporociloOrodja, { vloga: "orodje" }> => x.vloga === "orodje" && x.ime === ime).map((x) => String(x.rezultat));

describe("vitka orodja: iskanje po registru", () => {
  it("najde orodje po slovenski besedi (brez sumnikov, sklon) in pravo ime najprej", async (t) => {
    const d = await mapa(t);
    const vsa = [...orodjaLine(d), ...orodjaKernela(d)].map((x) => x.definicija);
    assert.ok(imena(poisciOrodja(vsa, "zgradi apk")).includes("zgradi_apk"));
    assert.ok(imena(poisciOrodja(vsa, "namesti APK na telefon")).includes("namesti_apk_na_telefon"));
    assert.ok(imena(poisciOrodja(vsa, "pošlji sporočilo v Slack")).includes("poslji_slack"));
    assert.ok(imena(poisciOrodja(vsa, "posnetek zaslona naprave")).includes("posnetek_zaslona_naprave"));
    assert.ok(imena(poisciOrodja(vsa, "datoteke")).some((i) => i.includes("datotek")));
    assert.deepEqual(imena(poisciOrodja(vsa, "shrani_commit")), ["shrani_commit"]);
    assert.deepEqual(poisciOrodja(vsa, "qqqzzz"), []);
    assert.ok(poisciOrodja(vsa, "preberi").length <= 5);
  });

  it("vsa imena jedra so v produkcijskem registru; nobena vrstica izida iskanja ne sprozi zaznave vbrizga", async (t) => {
    const d = await mapa(t);
    const vsa = [...orodjaLine(d), ...orodjaKernela(d)].map((x) => x.definicija);
    const reg = new Set([...vsa.map((x) => x.ime), "porocaj_vmesno", "vprasaj_lastnika", "dodeli_pomocniku", "vprasaj_svetovalca", "isci_v_izpisu", "poglej_v_kontekst", IME_ISKANJA_ORODIJ]); // vgrajena (register orkestratorja)
    for (const i of JEDRO_ORODIJ) assert.ok(reg.has(i), `jedro: ${i} ni v registru`);
    const o = ustvariOrkestrator(d, { ...brez, klicModela: scenarij([]).f, orodja: [...orodjaLine(d), ...orodjaKernela(d)], jedroOrodij: JEDRO_ORODIJ });
    for (const i of JEDRO_ORODIJ) assert.ok(o.imenaOrodij().includes(i), `jedro: ${i} ni v registru orkestratorja`);
    // enako oblikovanje kot izid poisci_orodja v orkestratorju
    for (const x of vsa.filter((x) => !JEDRO_ORODIJ.includes(x.ime))) {
      const v = ovijPodatek(IME_ISKANJA_ORODIJ, `Nalozena orodja (na voljo od naslednjega koraka):\n- ${x.ime}: ${x.opis.slice(0, 160)}`);
      assert.deepEqual(v.vbrizg, [], x.ime);
    }
  });
});

describe("vitka orodja: orkestrator", () => {
  it("prvi klic dobi samo jedro (manj bajtov), najdeno orodje je v naslednjem klicu, vrstni red je stalna predpona", async (t) => {
    const d = await mapa(t);
    const vsa = [...orodjaLine(d), ...orodjaKernela(d)];
    const m = scenarij([odg([klic(IME_ISKANJA_ORODIJ, { poizvedba: "zgradi apk" })]), odg([klic(IME_ISKANJA_ORODIJ, { poizvedba: "pošlji slack" })]), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(d, { ...brez, klicModela: m.f, orodja: vsa, jedroOrodij: JEDRO_ORODIJ });
    const n = await o.nova({ cilj: "Zgradi APK." });
    assert.deepEqual(n.nalozenaOrodja, []);
    const s = await o.teci(n.id);
    assert.equal(s.faza, "koncano", s.razlog ?? "");

    // primerjava z istim registrom brez vitkega nacina
    const d2 = await mapa(t);
    const polno = scenarij([odg([], "Koncano.")]);
    const op = ustvariOrkestrator(d2, { ...brez, klicModela: polno.f, orodja: [...orodjaLine(d2), ...orodjaKernela(d2)] });
    await op.teci((await op.nova({ cilj: "Zgradi APK." })).id);
    const bajtiPolno = JSON.stringify(polno.orodja[0]).length;
    const bajtiVitko = JSON.stringify(m.orodja[0]).length;
    console.log(`vitka orodja: polno ${polno.orodja[0]!.length} orodij / ${bajtiPolno} B, jedro ${m.orodja[0]!.length} orodij / ${bajtiVitko} B`);
    assert.ok(bajtiVitko * 3 < bajtiPolno, `${bajtiVitko} B ni pod tretjino od ${bajtiPolno} B`);
    assert.ok(!imena(polno.orodja[0]!).includes(IME_ISKANJA_ORODIJ), "brez vitkega nacina iskanja ni");
    assert.ok(imena(m.orodja[0]!).includes(IME_ISKANJA_ORODIJ));
    assert.ok(!imena(m.orodja[0]!).includes("zgradi_apk"));
    assert.ok(m.sistemi[0]!.includes(IME_ISKANJA_ORODIJ) && !polno.sistemi[0]!.includes("Vitki nacin"));

    // drugi klic: zgradi_apk je nalozen; tretji: se poslji_slack; prejsnji seznam je predpona naslednjega
    assert.ok(imena(m.orodja[1]!).includes("zgradi_apk"));
    assert.ok(imena(m.orodja[2]!).includes("poslji_slack"));
    assert.deepEqual(imena(m.orodja[1]!).slice(0, m.orodja[0]!.length), imena(m.orodja[0]!));
    assert.deepEqual(imena(m.orodja[2]!).slice(0, m.orodja[1]!.length), imena(m.orodja[1]!));
    assert.ok(s.nalozenaOrodja!.includes("zgradi_apk") && s.nalozenaOrodja!.includes("poslji_slack"));
    // izid iskanja (besedilo registra) ne okuzi naloge
    assert.equal(s.okuzeno, false);
    assert.match(izid(m.vhodi[1]!, IME_ISKANJA_ORODIJ)[0]!, /zgradi_apk/);
  });

  it("iskanje po vseh opisih realnega registra ne okuzi naloge", async (t) => {
    const d = await mapa(t);
    const vsa = [...orodjaLine(d), ...orodjaKernela(d)];
    const poizvedbe = ["apk", "naprava", "okno racunalnika", "slack", "commit potisk", "zaupna gradnja", "kernel adb", "orca terminal", "slika", "github novice", "preglej kodo", "deb paket"];
    const m = scenarij([...poizvedbe.map((p) => odg([klic(IME_ISKANJA_ORODIJ, { poizvedba: p })])), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(d, { ...brez, klicModela: m.f, orodja: vsa, jedroOrodij: JEDRO_ORODIJ });
    const s = await o.teci((await o.nova({ cilj: "Poisci orodja.", proracun: { najvecKorakov: 40 } })).id);
    assert.equal(s.okuzeno, false);
    assert.ok(s.nalozenaOrodja!.length > 10);
  });

  it("klic nenalozenega orodja se ne izvede (in ne vprasa); po nalaganju gre skozi ista vrata", async (t) => {
    const d = await mapa(t);
    let pisano = 0;
    const pisi = orodje("pisi", "pisanje", async () => (pisano++, { ok: true, rezultat: "zapisano" }), "zapisi datoteko");
    const beri = orodje("beri", "branje", async () => ({ ok: true, rezultat: "x" }));
    const m = scenarij([odg([klic("pisi", { pot: "a" })]), odg([klic("pisi", { pot: "a" })]), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(d, { ...brez, klicModela: m.f, orodja: [beri, pisi], jedroOrodij: ["beri"] });
    const s = await o.teci((await o.nova({ cilj: "Zapisi a." })).id);
    assert.equal(s.faza, "koncano", s.razlog ?? "");
    assert.equal(pisano, 1, "prvi klic (nenalozeno) ni izveden, drugi je");
    assert.match(izid(m.vhodi[1]!, "pisi")[0]!, /ni bilo nalozeno/);
    assert.ok(!imena(m.orodja[0]!).includes("pisi") && imena(m.orodja[1]!).includes("pisi"));
  });

  it("nalozeno orodje s potrditvijo caka lastnika; nenalozeno ne zastavi vprasanja", async (t) => {
    const d = await mapa(t);
    const poslano: unknown[] = [];
    const poslji = orodje("poslji", "zunanje", async (a) => (poslano.push(a), { ok: true, rezultat: "poslano" }), "poslji sporocilo");
    const m = scenarij([odg([klic("poslji", { pot: "A" })]), odg([klic(IME_ISKANJA_ORODIJ, { poizvedba: "pošlji" })]), odg([klic("poslji", { pot: "A" })]), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(d, { ...brez, klicModela: m.f, orodja: [poslji], jedroOrodij: [] });
    const n = await o.nova({ cilj: "Poslji A." });
    const s = await o.teci(n.id);
    assert.equal(s.faza, "caka-potrditev");
    assert.equal(poslano.length, 0);
    assert.equal(stanjeVprasanjZaRoot(d).vprasanja.filter((v) => v.naloga === n.id).length, 1, "samo nalozen klic vprasa");
    assert.match(izid(m.vhodi[1]!, "poslji")[0]!, /ni bilo nalozeno/);
  });

  it("nadaljevanje po ponovnem zagonu ohrani nalozena orodja (podpisano stanje); podtaknjen seznam je zavrnjen", async (t) => {
    const d = await mapa(t);
    const poslano: unknown[] = [];
    const tvorba = () => [orodje("poslji", "zunanje", async (a) => (poslano.push(a), { ok: true, rezultat: "poslano" }), "poslji sporocilo"), orodje("beri", "branje", async () => ({ ok: true, rezultat: "x" }), "beri")];
    const visi = new Promise<never>(() => undefined);
    let klicev1 = 0;
    // prvi zagon: iskanje nalozi poslji, nato klic modela visi (»ugasnjena« Lina)
    const m1: KlicModela = async () => (++klicev1 === 1 ? odg([klic(IME_ISKANJA_ORODIJ, { poizvedba: "poslji" })]) : visi);
    const o1 = ustvariOrkestrator(d, { ...brez, klicModela: m1, orodja: tvorba(), jedroOrodij: [] });
    const n = await o1.nova({ cilj: "Poslji A." });
    void o1.teci(n.id);
    await cakaj(() => klicev1 === 2);

    const m2 = scenarij([odg([klic("poslji", { pot: "A" })]), odg([], "Koncano.")]);
    const o2 = ustvariOrkestrator(d, { ...brez, klicModela: m2.f, orodja: tvorba(), jedroOrodij: [] });
    const p = await o2.preberi(n.id);
    assert.deepEqual(p?.nalozenaOrodja, ["poslji"]);
    assert.ok(!p?.nepreverjeno);
    assert.deepEqual(await o2.nadaljujPoZagonu(), [n.id]);
    await cakaj(async () => m2.orodja.length >= 2);
    assert.deepEqual(imena(m2.orodja[0]!), [IME_ISKANJA_ORODIJ, "poslji"], "po zagonu je nalozeno orodje se v definicijah");
    // nalozeno zunanje orodje po zagonu se vedno caka lastnika
    assert.equal(poslano.length, 0);
    await cakaj(() => stanjeVprasanjZaRoot(d).vprasanja.some((v) => v.naloga === n.id && v.stanje === "caka"));

    // pocakaj zadnji zapis o2, sicer pod obremenitvijo prepise podtaknjeno datoteko z veljavno
    await cakaj(async () => (await o2.preberi(n.id))?.faza === "caka-potrditev");
    // podtaknjen seznam (brez novega podpisa) naloge ne nalozi
    const datoteka = path.join(d, "orkestrator", `${n.id}.json`);
    const x = JSON.parse(await readFile(datoteka, "utf8"));
    x.nalozenaOrodja = ["poslji", "beri"];
    await writeFile(datoteka, JSON.stringify(x));
    const o3 = ustvariOrkestrator(d, { ...brez, klicModela: m2.f, orodja: tvorba(), jedroOrodij: [] });
    assert.equal(await o3.preberi(n.id), null);
  });

  it("izklop v nastavitvah in starejse stanje brez polja: vsa orodja, klic brez nalaganja deluje", async (t) => {
    const d = await mapa(t);
    await writeFile(path.join(d, NASTAVITVE_ORKESTRATORJA), JSON.stringify({ vitkaOrodja: false }));
    let pisano = 0;
    const pisi = orodje("pisi", "pisanje", async () => (pisano++, { ok: true, rezultat: "ok" }));
    const m = scenarij([odg([klic("pisi", { pot: "a" })]), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(d, { ...brez, klicModela: m.f, orodja: [orodje("beri", "branje", async () => ({ ok: true, rezultat: "" })), pisi], jedroOrodij: ["beri"] });
    const n = await o.nova({ cilj: "Zapisi a." });
    assert.equal(n.nalozenaOrodja, undefined);
    const s = await o.teci(n.id);
    assert.equal(s.faza, "koncano", s.razlog ?? "");
    assert.equal(pisano, 1);
    assert.ok(imena(m.orodja[0]!).includes("pisi") && !imena(m.orodja[0]!).includes(IME_ISKANJA_ORODIJ));
  });
});
