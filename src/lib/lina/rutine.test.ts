/**
 * Rutina, ki ji je Lina med tekom ugasnila: na disku ostane »tece«. Naloga orkestratorja se po zagonu nadaljuje sama,
 * zato se rutina ne zazene znova; izid se uskladi iz stanja naloge (ali »napaka«, ce naloge ni vec).
 */
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { orkestrator } from "./orkestrator.server.ts";
import { izidNaloge, preberiRutine, preveriInPozeniRutine, RutinaNapaka, ukazRutin, type IzvediRutinoFn, type NalogaTeka } from "./rutine.server.ts";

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

describe("rutine: izid iz stanja naloge in varnost zapisa", () => {
  const rutina = async (dir: string) => (await preberiRutine(dir)).rutine[0]!;
  const PO_ZDAJ = new Date(ZDAJ + 1000).toISOString();

  it("naloga caka lastnika: rutina ostane »tece« s svojim nalogaId, brez sporocila; izid zapise uskladitev ob koncu naloge", async () => {
    const dir = await mapaZRutino({ ob: PRED, izid: "uspeh" });
    const token = await setupOwner("geslo-rutine-1234", dir);
    const caka: NalogaTeka = { faza: "caka-potrditev", razlog: null, odgovor: "Caka potrditev.", dogodki: [dogodek(PO_ZDAJ)] };
    const izid = await izidNaloge(dir, await rutina(dir), "o-7", caka);
    assert.equal(izid.caka, true);
    assert.equal(izid.sporocilo, undefined);
    let naloga = caka;
    let tekov = 0;
    const sporocila: string[] = [];
    const odv = { preberiNalogo: async () => naloga, sporoci: async (_r: string, b: string) => void sporocila.push(b) };
    const izvedi: IzvediRutinoFn = async (root, r, obZacetku) => {
      await obZacetku?.("o-7");
      tekov++;
      return izidNaloge(root, r, "o-7", naloga);
    };
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ, izvedi, odv), ["r-1"]);
    await dokler(async () => tekov === 1);
    await pocakaj();
    assert.deepEqual({ izid: (await zadnji(dir))?.izid, nalogaId: (await zadnji(dir))?.nalogaId }, { izid: "tece", nalogaId: "o-7" });
    assert.equal(sporocila.length, 0, "cakanje ni neuspeh");
    // naloga se caka: ne tik ne rocni zagon ne zazeneta druge naloge
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ + 86_400_000, izvedi, odv), []);
    await assert.rejects(ukazRutin(token, { vrsta: "zazeni", id: "r-1" }, dir, true, { izvedi, zdajMs: ZDAJ, odv }), (e) => e instanceof RutinaNapaka && e.koda === "tece");
    await pocakaj();
    assert.equal(tekov, 1);
    // lastnik potrdi, naloga se konca: izid zapise uskladitev ob naslednjem tiku
    naloga = { faza: "koncano", razlog: "dosezeno", odgovor: "Narejeno.", dogodki: [dogodek(PO_ZDAJ)], zacetek: new Date(ZDAJ).toISOString() };
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ + 86_460_000, izvedi, odv), []);
    assert.deepEqual({ izid: (await zadnji(dir))?.izid, povzetek: (await zadnji(dir))?.povzetek }, { izid: "uspeh", povzetek: "Narejeno." });
    assert.equal(sporocila.length, 1);
    assert.equal(tekov, 1);
  });

  it("koncano z razlogom »neuspeh« (NI NAREJENO) je neuspeh; koncano brez razloga ali »dosezeno« je uspeh", async () => {
    const dir = await mapaZRutino(null);
    const r = await rutina(dir);
    const ni = await izidNaloge(dir, r, "o-1", { faza: "koncano", razlog: "neuspeh", odgovor: "NI NAREJENO: preizkus ni uspel.", dogodki: [] });
    assert.equal(ni.ok, false);
    assert.match(ni.sporocilo ?? "", /ni uspela.*NI NAREJENO/s);
    for (const razlog of [null, "dosezeno"] as const) {
      assert.equal((await izidNaloge(dir, r, "o-1", { faza: "koncano", razlog, odgovor: "Vse je v redu.", dogodki: [] })).ok, true);
    }
  });

  it("ustavljeno ali napaka: v obvestilu je koncna napaka, ne star odgovor; ob uspehu odgovor", async () => {
    const dir = await mapaZRutino(null);
    const r = await rutina(dir);
    const dogodki = [dogodek(PO, "napaka", "vmesna napaka orodja"), dogodek(PO, "napaka", "Ustavljeno: preklic.")];
    for (const faza of ["ustavljeno", "napaka"] as const) {
      const izid = await izidNaloge(dir, r, "o-1", { faza, razlog: "preklic", odgovor: "Čakam potrditev.", dogodki });
      assert.equal(izid.povzetek, "Ustavljeno: preklic.");
    }
    assert.equal((await izidNaloge(dir, r, "o-1", { faza: "koncano", razlog: null, odgovor: "Vse je v redu.", dogodki })).povzetek, "Vse je v redu.");
  });

  it("privzeto branje naloge: prehodna napaka branja pusti »tece«, samo manjkajoca naloga je »prekinjeno«", async () => {
    const id = "o-0123456789abcdef";
    const o = okolje(null);
    const odv = { sporoci: o.odv.sporoci };
    const dir = await mapaZRutino({ ob: OB, izid: "tece", nalogaId: id, povzetek: "" });
    // mapa na mestu datoteke stanja: branje vrne EISDIR (deluje tudi kot root)
    await mkdir(path.join(dir, "orkestrator", `${id}.json`), { recursive: true });
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ, o.izvedi, odv), []);
    assert.equal((await zadnji(dir))?.izid, "tece");
    assert.equal(o.tekov(), 0);
    const dir2 = await mapaZRutino({ ob: OB, izid: "tece", nalogaId: id, povzetek: "" });
    assert.deepEqual(await preveriInPozeniRutine(dir2, ZDAJ, o.izvedi, odv), []);
    assert.deepEqual({ izid: (await zadnji(dir2))?.izid, povzetek: (await zadnji(dir2))?.povzetek }, { izid: "napaka", povzetek: "prekinjeno ob ponovnem zagonu" });
  });

  it("povezave z nalogo ni mogoce zapisati: naloga ne stece, tek je »napaka«", async (t) => {
    if (process.getuid?.() === 0 || process.platform === "win32") return t.skip("root obide pravice; na Windows chmod pisanja ne prepreci");
    const dir = await mapaZRutino({ ob: PRED, izid: "uspeh" });
    const o = okolje(null);
    let stekla = false;
    const izvedi: IzvediRutinoFn = async (_root, _r, obZacetku) => {
      await chmod(dir, 0o555);
      try {
        await obZacetku?.("o-5");
      } finally {
        await chmod(dir, 0o755);
      }
      stekla = true;
      return { ok: true, nalogaId: "o-5", povzetek: "opravljeno" };
    };
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ, izvedi, o.odv), ["r-1"]);
    await dokler(async () => (await zadnji(dir))?.izid !== "tece").catch(() => undefined);
    assert.equal(stekla, false, "brez zapisane povezave naloga ne sme steci");
    assert.equal((await zadnji(dir))?.izid, "napaka");
  });

  it("pokvarjen rutine.json: branje vrze, zapis ne povozi rutin, tik se ne sesuje nenadzorovano", async () => {
    for (const vsebina of ["{pokvarjeno", "{}"]) {
      const dir = await mapaZRutino(null);
      const token = await setupOwner("geslo-rutine-1234", dir);
      await writeFile(path.join(dir, "rutine.json"), vsebina);
      const o = okolje(null);
      await assert.rejects(ukazRutin(token, { vrsta: "nova", navodilo: "Vsak dan ob 8:00 preveri gradnjo" }, dir, true, { zdajMs: ZDAJ }));
      await assert.rejects(preveriInPozeniRutine(dir, ZDAJ, o.izvedi, o.odv));
      await assert.rejects(preberiRutine(dir));
      assert.equal(await readFile(path.join(dir, "rutine.json"), "utf8"), vsebina);
      assert.equal(o.tekov(), 0);
    }
    // manjkajoca datoteka je prazen seznam
    assert.deepEqual(await preberiRutine(await mkdtemp(path.join(tmpdir(), "lina-rutine-"))), { rutine: [] });
  });

  it("star zapis »tece« z nalogaId prejsnjega teka: naloga, zaceta pred tekom, ni njegov izid, tudi ce ima novejse dogodke", async () => {
    const dir = await mapaZRutino({ ob: OB, izid: "tece", nalogaId: "o-star", povzetek: "" });
    const o = okolje({ faza: "koncano", razlog: "dosezeno", odgovor: "odgovor prejsnjega teka", dogodki: [dogodek(PO)], zacetek: PRED });
    assert.deepEqual(await preveriInPozeniRutine(dir, ZDAJ, o.izvedi, o.odv), []);
    assert.deepEqual({ izid: (await zadnji(dir))?.izid, povzetek: (await zadnji(dir))?.povzetek }, { izid: "napaka", povzetek: "prekinjeno ob ponovnem zagonu" });
    assert.equal(o.sporocila.length, 0);
  });
});

describe("rutine: tip naloge (0.2.64, C7)", () => {
  it("pregled diska ni programiranje, popravek kode je", async () => {
    const tip = async (navodilo: string) => {
      const dir = await mkdtemp(path.join(tmpdir(), "lina-rutine-tip-"));
      const token = await setupOwner("geslo-test-1234", dir);
      const o = orkestrator(dir) as unknown as { nova: (v: { tip?: unknown }) => Promise<never> };
      const tipi: unknown[] = [];
      o.nova = async (v) => { tipi.push(v.tip); throw new Error("ustavljeno v preizkusu"); };
      const { rutine } = await ukazRutin(token, { vrsta: "nova", navodilo }, dir, true, { zdajMs: ZDAJ });
      await ukazRutin(token, { vrsta: "zazeni", id: rutine[0]!.id }, dir, true, { zdajMs: ZDAJ });
      await dokler(async () => (await zadnji(dir))?.izid === "napaka");
      return tipi;
    };
    assert.deepEqual(await tip("Preveri, kaj zaseda prostor na disku, in povej največje mape."), ["splosno"]);
    assert.deepEqual(await tip("Popravi funkcijo sestej v skripti, ki vrača napačen rezultat."), ["programiranje"]);
  });
});
