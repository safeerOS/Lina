/**
 * Rutina, ki ji je Lina med tekom ugasnila: na disku ostane »tece«. Naloga orkestratorja se po zagonu nadaljuje sama,
 * zato se rutina ne zazene znova; izid se uskladi iz stanja naloge (ali »napaka«, ce naloge ni vec).
 */
import assert from "node:assert/strict";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { preberiRutine, preveriInPozeniRutine, RutinaNapaka, ukazRutin, type IzvediRutinoFn, type NalogaTeka } from "./rutine.server.ts";

const ZDAJ = Date.UTC(2026, 11, 7, 12, 0, 0);
const OB = new Date(ZDAJ - 7_200_000).toISOString();
const PO = new Date(ZDAJ - 3_600_000).toISOString();
const PRED = new Date(ZDAJ - 9_000_000).toISOString();

/** Rutine r-1 ... r-n, vse zapadle; vsaka s svojim zadnjim tekom. */
async function mapaZRutinami(zadnjiTeki: unknown[]): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-rutine-"));
  await writeFile(path.join(dir, "rutine.json"), JSON.stringify({ rutine: zadnjiTeki.map((zadnjiTek, i) => ({
    id: `r-${i + 1}`, ime: "Pregled", navodilo: "Preveri napake", samoPovej: false, vklopljena: true,
    urnik: { vrsta: "dnevno", ura: 9, minuta: 0, samoDelovniki: false, opisSl: "vsak dan ob 09:00", opisEn: "every day at 09:00" },
    naslednjiTek: ZDAJ - 3_600_000, zadnjiTek, ustvarjeno: PRED,
  })) }));
  return dir;
}
const mapaZRutino = (zadnjiTek: unknown) => mapaZRutinami([zadnjiTek]);

function zapora() {
  let spusti!: () => void;
  const obljuba = new Promise<void>((r) => { spusti = r; });
  return { obljuba, spusti };
}

async function dokler(pogoj: () => Promise<boolean>, ms = 3000): Promise<void> {
  const konec = Date.now() + ms;
  while (Date.now() < konec) {
    if (await pogoj()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("pogoj ni izpolnjen");
}

function okolje(naloga: NalogaTeka | null) {
  const sporocila: string[] = [];
  let tekov = 0;
  const izvedi: IzvediRutinoFn = async () => (tekov++, { ok: true, nalogaId: "o-nov", povzetek: "nov tek" });
  const odv = {
    preberiNalogo: async () => naloga,
    sporoci: async (_root: string, besedilo: string) => void sporocila.push(besedilo),
  };
  return { sporocila, tekov: () => tekov, izvedi, odv };
}

const dogodek = (cas: string, vrsta: "napaka" | "vmesno" = "vmesno", besedilo = "korak") => ({ st: 1, cas, vrsta, besedilo });
const zadnji = async (dir: string) => (await preberiRutine(dir)).rutine[0]!.zadnjiTek;
const pocakaj = () => new Promise((r) => setTimeout(r, 30));

describe("rutine: »tece« po ponovnem zagonu", () => {
  it("koncana naloga: izid in povzetek se zapiseta, v Pogovor enkrat, naslednji tek po urniku", async () => {
    const dir = await mapaZRutino({ ob: OB, izid: "tece", nalogaId: "o-1", povzetek: "" });
    const o = okolje({ faza: "koncano", odgovor: "Vse je v redu.", dogodki: [dogodek(PO)] });
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ, o.izvedi, o.odv), [], "v prehodu uskladitve se ne zazene");
    const z = await zadnji(dir);
    assert.equal(z?.izid, "uspeh");
    assert.equal(z?.nalogaId, "o-1");
    assert.equal(z?.povzetek, "Vse je v redu.");
    assert.equal(o.sporocila.length, 1);
    assert.equal(o.tekov(), 0);
    // rutina ni vec zataknjena: zapadel urnik jo v naslednjem prehodu spet sprozi
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ + 60_000, o.izvedi, o.odv), ["r-1"]);
    await pocakaj();
    assert.equal(o.tekov(), 1);
    assert.equal(o.sporocila.length, 1, "povzetek prekinjenega teka gre v Pogovor samo enkrat");
  });

  it("neuspesno koncana naloga: »napaka« z zadnjo napako naloge", async () => {
    const dir = await mapaZRutino({ ob: OB, izid: "tece", nalogaId: "o-1", povzetek: "" });
    const o = okolje({ faza: "ustavljeno", odgovor: null, dogodki: [dogodek(PO, "napaka", "Ustavljeno ob zagonu.")] });
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ, o.izvedi, o.odv), []);
    const z = await zadnji(dir);
    assert.equal(z?.izid, "napaka");
    assert.equal(z?.povzetek, "Ustavljeno ob zagonu.");
  });

  it("naloga se tece ali caka: ostane »tece«, drugega teka ni", async () => {
    for (const faza of ["tece", "caka-potrditev"] as const) {
      const dir = await mapaZRutino({ ob: OB, izid: "tece", nalogaId: "o-1", povzetek: "" });
      const o = okolje({ faza, odgovor: null, dogodki: [dogodek(PO)] });
      assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ, o.izvedi, o.odv), []);
      assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ + 60_000, o.izvedi, o.odv), []);
      await pocakaj();
      assert.equal((await zadnji(dir))?.izid, "tece");
      assert.equal(o.tekov(), 0);
      assert.equal(o.sporocila.length, 0);
    }
  });

  it("naloge ni vec, stari zapis brez nalogaId ali nalogaId prejsnjega teka: »napaka«, brez ponovnega zagona v tem prehodu", async () => {
    const primeri: Array<[unknown, NalogaTeka | null]> = [
      [{ ob: OB, izid: "tece", nalogaId: "o-1", povzetek: "" }, null],
      [{ ob: OB, izid: "tece" }, { faza: "koncano", odgovor: "tuj odgovor", dogodki: [] }],
      // stari zapisi so ob »tece« nosili nalogaId PREJSNJEGA teka: naloga, koncana pred zacetkom tega teka, ni njegov izid
      [{ ob: OB, izid: "tece", nalogaId: "o-star", povzetek: "" }, { faza: "koncano", odgovor: "stari odgovor", dogodki: [dogodek(PRED)] }],
      [{ ob: OB, izid: "tece", nalogaId: "o-1", povzetek: "" }, { faza: "koncano", odgovor: "nepreverjeno", dogodki: [dogodek(PO)], nepreverjeno: true }],
    ];
    for (const [zapis, naloga] of primeri) {
      const dir = await mapaZRutino(zapis);
      const o = okolje(naloga);
      assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ, o.izvedi, o.odv), []);
      const z = await zadnji(dir);
      assert.equal(z?.izid, "napaka");
      assert.equal(z?.povzetek, "prekinjeno ob ponovnem zagonu");
      assert.equal(o.tekov(), 0);
      assert.equal(o.sporocila.length, 0);
    }
  });

  it("zacetek teka zapise nalogaId TEGA teka; tek v tem procesu se ne usklajuje", async () => {
    const dir = await mapaZRutino({ ob: PRED, izid: "uspeh", nalogaId: "o-prejsnji", povzetek: "prej" });
    let spusti!: () => void;
    const zapora = new Promise<void>((r) => { spusti = r; });
    const o = okolje({ faza: "koncano", odgovor: "prezgodaj", dogodki: [] });
    const izvedi: IzvediRutinoFn = async (_root, _r, obZacetku) => {
      await obZacetku?.("o-9");
      await zapora;
      return { ok: true, nalogaId: "o-9", povzetek: "opravljeno" };
    };
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ, izvedi, o.odv), ["r-1"]);
    await pocakaj();
    assert.deepEqual({ izid: (await zadnji(dir))?.izid, nalogaId: (await zadnji(dir))?.nalogaId }, { izid: "tece", nalogaId: "o-9" });
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ + 60_000, izvedi, o.odv), []);
    assert.equal(o.sporocila.length, 0, "zivega teka uskladitev ne zakljuci");
    assert.equal((await zadnji(dir))?.izid, "tece");
    spusti();
    await pocakaj();
    assert.deepEqual({ izid: (await zadnji(dir))?.izid, povzetek: (await zadnji(dir))?.povzetek }, { izid: "uspeh", povzetek: "opravljeno" });
  });

  it("socasni teki: vsaka rutina ohrani svoj nalogaId, konec ene ne povozi zapisa druge", async () => {
    const dir = await mapaZRutinami(Array.from({ length: 8 }, () => null));
    const z = zapora();
    const o = okolje(null);
    const sodi = (id: string) => Number(id.slice(2)) % 2 === 0;
    const izvedi: IzvediRutinoFn = async (_root, r, obZacetku) => {
      await obZacetku?.(`o-${r.id}`);
      if (!sodi(r.id)) await z.obljuba;
      return { ok: true, nalogaId: `o-${r.id}`, povzetek: "opravljeno" };
    };
    assert.equal((await preveriInPozeniRutine(dir, ZDAJ, izvedi, o.odv)).length, 8);
    const stanje = async () => (await preberiRutine(dir)).rutine.map((r) => `${r.id}:${r.zadnjiTek?.izid}:${r.zadnjiTek?.nalogaId}`).sort();
    const pricakovano = (lihi: string) => Array.from({ length: 8 }, (_, i) => `r-${i + 1}`).map((id) => `${id}:${sodi(id) ? "uspeh" : lihi}:o-${id}`).sort();
    await dokler(async () => (await stanje()).filter((x) => x.includes(":uspeh:")).length >= 4).catch(() => undefined);
    await pocakaj();
    assert.deepEqual(await stanje(), pricakovano("tece"));
    z.spusti();
    await dokler(async () => (await stanje()).every((x) => x.includes(":uspeh:"))).catch(() => undefined);
    assert.deepEqual(await stanje(), pricakovano("uspeh"));
  });

  it("rocni »zazeni« rutine, ki ze tece: napaka »tece«, drugega teka ni", async () => {
    const jeTece = (e: unknown) => e instanceof RutinaNapaka && e.koda === "tece";
    // tek vodi ta proces
    const dir = await mapaZRutino({ ob: PRED, izid: "uspeh" });
    const token = await setupOwner("geslo-rutine-1234", dir);
    const z = zapora();
    let tekov = 0;
    const izvedi: IzvediRutinoFn = async () => (tekov++, await z.obljuba, { ok: true });
    await ukazRutin(token, { vrsta: "zazeni", id: "r-1" }, dir, true, { izvedi, zdajMs: ZDAJ });
    await assert.rejects(ukazRutin(token, { vrsta: "zazeni", id: "r-1" }, dir, true, { izvedi, zdajMs: ZDAJ }), jeTece);
    await pocakaj();
    assert.equal(tekov, 1);
    z.spusti();
    await dokler(async () => (await zadnji(dir))?.izid === "uspeh");
    // »tece« z diska, naloga po ponovnem zagonu se zivi
    const dir2 = await mapaZRutino({ ob: OB, izid: "tece", nalogaId: "o-1", povzetek: "" });
    const token2 = await setupOwner("geslo-rutine-1234", dir2);
    const ziva = okolje({ faza: "tece", odgovor: null, dogodki: [dogodek(PO)] });
    await assert.rejects(ukazRutin(token2, { vrsta: "zazeni", id: "r-1" }, dir2, true, { izvedi: ziva.izvedi, zdajMs: ZDAJ, odv: ziva.odv }), jeTece);
    assert.equal(ziva.tekov(), 0);
    // »tece« z diska brez naloge: najprej uskladitev (prekinjeno), nato rocni tek
    const dir3 = await mapaZRutino({ ob: OB, izid: "tece", nalogaId: "o-1", povzetek: "" });
    const token3 = await setupOwner("geslo-rutine-1234", dir3);
    const mrtva = okolje(null);
    await ukazRutin(token3, { vrsta: "zazeni", id: "r-1" }, dir3, true, { izvedi: mrtva.izvedi, zdajMs: ZDAJ, odv: mrtva.odv });
    await dokler(async () => (await zadnji(dir3))?.povzetek === "nov tek");
    assert.equal(mrtva.tekov(), 1);
  });

  it("napaka zapisa ob koncu teka: zavrnitev je ujeta in zabelezena, rutina ne ostane zaklenjena v pomnilniku", async (t) => {
    if (process.getuid?.() === 0 || process.platform === "win32") return t.skip("root obide pravice; na Windows chmod pisanja ne prepreci");
    const dir = await mapaZRutino({ ob: PRED, izid: "uspeh" });
    const opozorila = t.mock.method(console, "warn", () => undefined);
    const o = okolje({ faza: "koncano", odgovor: "Koncano po zagonu.", dogodki: [dogodek(new Date(ZDAJ + 1000).toISOString())] });
    const izvedi: IzvediRutinoFn = async (_root, _r, obZacetku) => {
      await obZacetku?.("o-3");
      await chmod(dir, 0o555);
      return { ok: true, nalogaId: "o-3", povzetek: "opravljeno", sporocilo: "Rutina »Pregled«:\nopravljeno" };
    };
    try {
      assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ, izvedi, o.odv), ["r-1"]);
      await dokler(async () => opozorila.mock.callCount() > 0).catch(() => undefined);
      assert.equal(opozorila.mock.callCount(), 1);
      assert.equal(o.sporocila.length, 0, "brez zapisanega izida ni sporocila");
      assert.deepEqual({ izid: (await zadnji(dir))?.izid, nalogaId: (await zadnji(dir))?.nalogaId }, { izid: "tece", nalogaId: "o-3" });
    } finally {
      await chmod(dir, 0o755);
    }
    // kljuc teka ni ostal v pomnilniku: naslednji prehod zapis uskladi iz stanja naloge
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ + 60_000, izvedi, o.odv), []);
    assert.equal((await zadnji(dir))?.izid, "uspeh");
    assert.equal(o.sporocila.length, 1);
  });

  it("uskladitev: sporocilo v Pogovor sele po zapisanem izidu (napaka zapisa ga ne ponavlja)", async (t) => {
    if (process.getuid?.() === 0 || process.platform === "win32") return t.skip("root obide pravice; na Windows chmod pisanja ne prepreci");
    const dir = await mapaZRutino({ ob: OB, izid: "tece", nalogaId: "o-1", povzetek: "" });
    const o = okolje({ faza: "koncano", odgovor: "Vse je v redu.", dogodki: [dogodek(PO)] });
    await chmod(dir, 0o555);
    try {
      await preveriInPozeniRutine(dir, ZDAJ, o.izvedi, o.odv);
      await preveriInPozeniRutine(dir, ZDAJ + 60_000, o.izvedi, o.odv);
      assert.equal(o.sporocila.length, 0);
      assert.equal((await zadnji(dir))?.izid, "tece");
    } finally {
      await chmod(dir, 0o755);
    }
    await preveriInPozeniRutine(dir, ZDAJ + 120_000, o.izvedi, o.odv);
    await preveriInPozeniRutine(dir, ZDAJ + 180_000, o.izvedi, o.odv);
    await pocakaj();
    assert.equal((await zadnji(dir))?.izid, "uspeh");
    assert.equal(o.sporocila.length, 1);
  });
});
