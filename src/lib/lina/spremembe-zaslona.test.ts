/**
 * F4 vrstica 25: opazovalec sprememb Lininega zaslona (spremembe-zaslona.server.ts) - razlika blokov na sinteticnih slicicah,
 * zamik dogodkov in »zaslon miren« z laznimi casovniki, zavrnitev uporabnikovega zaslona, ustavitev ob prekinitvi, nic na disk.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { argumentiZajema, okoljeZajema, opazujSpremembe, pocakajPoDejanju, razlikeSlicic, type DogodekSpremembe, type OpcijeOpazovanja, type Slicica, type ZaslonZajema } from "./spremembe-zaslona.server.ts";

const W = 160;
const H = 90;
const ravna = (v = 100): Slicica => ({ w: W, h: H, px: new Uint8Array(W * H).fill(v) });
/** Kopija s pravokotnikom vrednosti v (koordinate slicice). */
function zBlokom(s: Slicica, x: number, y: number, w: number, h: number, v = 200): Slicica {
  const px = new Uint8Array(s.px);
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) px[j * W + i] = v;
  return { w: W, h: H, px };
}
const LINA: ZaslonZajema = { DISPLAY: ":48", XAUTHORITY: "/p/linin-zaslon.auth" };

describe("razlikeSlicic", () => {
  it("enaki slicici: brez okvirjev", () => {
    assert.deepEqual(razlikeSlicic(ravna(), ravna()), []);
  });
  it("spremenjen blok: en okvir v koordinatah zaslona 1920x1080 (faktor 12)", () => {
    assert.deepEqual(razlikeSlicic(ravna(), zBlokom(ravna(), 30, 20, 10, 10)), [{ x: 360, y: 240, w: 120, h: 120 }]);
  });
  it("utripajoc kazalec (1 piksel) ni pomembna sprememba", () => {
    assert.deepEqual(razlikeSlicic(ravna(), zBlokom(ravna(), 55, 33, 1, 2, 255)), []);
  });
  it("tik nad pragom (povprecje 6 v bloku) je sprememba, tik pod njim ni", () => {
    // 6 pikslov z razliko 100 v bloku 10x10 = povprecje 6; 5 pikslov = 5
    assert.equal(razlikeSlicic(ravna(), zBlokom(ravna(), 0, 0, 6, 1, 200))!.length, 1);
    assert.equal(razlikeSlicic(ravna(), zBlokom(ravna(), 0, 0, 5, 1, 200))!.length, 0);
  });
  it("sosednji bloki v en okvir, locena obmocja v dva", () => {
    const s = zBlokom(zBlokom(ravna(), 0, 0, 20, 10), 100, 50, 10, 20);
    assert.deepEqual(razlikeSlicic(ravna(), s), [
      { x: 0, y: 0, w: 240, h: 120 },
      { x: 1200, y: 600, w: 120, h: 240 },
    ]);
  });
  it("povezava cez vec vrstic (oblika L) je en okvir", () => {
    const s = zBlokom(zBlokom(ravna(), 0, 0, 10, 30), 10, 20, 20, 10);
    assert.deepEqual(razlikeSlicic(ravna(), s), [{ x: 0, y: 0, w: 360, h: 360 }]);
  });
  it("razlicni velikosti ali kratek medpomnilnik: null (ni primerljivo)", () => {
    assert.equal(razlikeSlicic(ravna(), { w: 80, h: 45, px: new Uint8Array(80 * 45) }), null);
    assert.equal(razlikeSlicic(ravna(), { w: W, h: H, px: new Uint8Array(10) }), null);
  });
});

describe("zajem brez diska in samo na Lininem zaslonu", () => {
  it("import pise na stdout (gray:-), brez poti do datoteke", () => {
    const a = argumentiZajema();
    assert.equal(a.at(-1), "gray:-");
    assert.ok(!a.some((x) => x.includes("/") || /\.(png|xwd|gray|miff)$/.test(x)), a.join(" "));
    assert.ok(a.includes("160x90!"));
    assert.ok(a.includes("-silent"), "brez piska dvakrat na sekundo");
    assert.match(a.join(" "), /-limit disk 0 -limit map 0/, "ImageMagick slike ne sme odloziti na disk");
  });
  it("okolje zajema: samo PATH in Linin zaslon (nic iz okolja Line)", () => {
    assert.deepEqual(okoljeZajema(LINA), { PATH: "/usr/bin:/bin", DISPLAY: ":48", XAUTHORITY: "/p/linin-zaslon.auth" });
  });
  it("modul ne uvaza zapisovanja datotek (slike samo v pomnilniku)", () => {
    const src = readFileSync(new URL("./spremembe-zaslona.server.ts", import.meta.url), "utf8");
    assert.ok(!/from "node:fs|from "fs|require\("fs|writeFile|createWriteStream|node:net|node:http|fetch\(/.test(src));
  });
});

describe("opazujSpremembe: zavrnitve", () => {
  const zajem = mock.fn(async () => ravna());
  beforeEach(() => zajem.mock.resetCalls());
  it("brez Lininega zaslona (privzeto okoljeLininegaZaslona = null) zavrne in nic ne zajame", async () => {
    const z = opazujSpremembe({ zajem, okolje: {} });
    assert.deepEqual(z, { ok: false, koda: "ni-lininega-zaslona" });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(zajem.mock.callCount(), 0);
  });
  it("uporabnikov zaslon v okolju Line ne steje: zaslon pride samo iz navideznega zaslona", () => {
    assert.equal(opazujSpremembe({ zajem, okolje: { DISPLAY: ":0" } }).ok, false);
  });
  it("neveljaven DISPLAY (oddaljen gostitelj) zavrne", () => {
    assert.equal(opazujSpremembe({ zajem, okolje: {}, zaslon: () => ({ DISPLAY: "gostitelj:0", XAUTHORITY: "/x" }) }).ok, false);
  });
  it("izklop LINA_SPREMEMBE_ZASLONA=0, dry-run, »videti« = Nikoli, ze prekinjen", () => {
    const zaslon = () => LINA;
    assert.deepEqual(opazujSpremembe({ zajem, zaslon, okolje: { LINA_SPREMEMBE_ZASLONA: "0" } }), { ok: false, koda: "izklopljeno" });
    assert.deepEqual(opazujSpremembe({ zajem, zaslon, okolje: {}, dryRun: true }), { ok: false, koda: "dry-run" });
    assert.deepEqual(opazujSpremembe({ zajem, zaslon, okolje: {}, videti: false }), { ok: false, koda: "videti" });
    assert.deepEqual(opazujSpremembe({ zajem, zaslon, okolje: {}, signal: AbortSignal.abort() }), { ok: false, koda: "prekinjeno" });
  });
  it("privzeto vklopljeno: brez stikala se opazovanje zacne", () => {
    const z = opazujSpremembe({ zajem, zaslon: () => LINA, okolje: {} });
    assert.equal(z.ok, true);
    if (z.ok) z.opazovalec.ustavi();
  });
});

/** Lazni casovniki: tick + izpraznitev mikroopravil (zajem je async). */
const tok = async (ms: number) => {
  for (let i = 0; i < ms; i += 50) {
    mock.timers.tick(50);
    for (let k = 0; k < 5; k++) await new Promise((r) => setImmediate(r));
  }
};

describe("opazujSpremembe: tok, zamik, mir (lazni casovniki)", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 }));
  afterEach(() => mock.timers.reset());

  /** Zajem vraca slicico po casu: f(t). */
  function postavi(f: (t: number) => Slicica | null, o: Partial<OpcijeOpazovanja> = {}) {
    const dogodki: DogodekSpremembe[] = [];
    const zasloni: string[] = [];
    const zajem = mock.fn(async (z: ZaslonZajema) => { zasloni.push(z.DISPLAY); return f(Date.now()); });
    const z = opazujSpremembe({ zajem, zaslon: () => LINA, okolje: {}, obSpremembi: (d) => dogodki.push(d), ...o });
    assert.equal(z.ok, true);
    if (!z.ok) throw new Error();
    return { o: z.opazovalec, dogodki, zajem, zasloni };
  }

  it("najvec 2 sliki na sekundo", async () => {
    const { o, zajem } = postavi(() => ravna());
    await tok(2000);
    assert.ok(zajem.mock.callCount() <= 5 && zajem.mock.callCount() >= 4, String(zajem.mock.callCount()));
    o.ustavi();
  });

  it("dogodek samo ob spremembi, z zamikom, samo okvirji (brez slike)", async () => {
    const { o, dogodki } = postavi((t) => (t >= 500 ? zBlokom(ravna(), 30, 20, 10, 10) : ravna()));
    await tok(600);
    assert.equal(dogodki.length, 0, "pred iztekom zamika ni dogodka");
    await tok(400);
    assert.equal(dogodki.length, 1);
    assert.deepEqual(Object.keys(dogodki[0]).sort(), ["cas", "okvirji"]);
    assert.deepEqual(dogodki[0].okvirji, [{ x: 360, y: 240, w: 120, h: 120 }]);
    await tok(2000);
    assert.equal(dogodki.length, 1, "staticen zaslon ne javlja vec");
    o.ustavi();
  });

  it("spremembe v oknu zamika gredo v en dogodek", async () => {
    const { o, dogodki } = postavi((t) => (t >= 1000 ? zBlokom(zBlokom(ravna(), 0, 0, 10, 10), 100, 50, 10, 10) : t >= 500 ? zBlokom(ravna(), 0, 0, 10, 10) : ravna()), { zamikMs: 800 });
    await tok(1250);
    assert.equal(dogodki.length, 0);
    await tok(200);
    assert.equal(dogodki.length, 1);
    assert.equal(dogodki[0].okvirji.length, 2);
    o.ustavi();
  });

  it("pocakajMir: »mir« sele, ko ni spremembe mirMs in je prisla sveza slika", async () => {
    // spremembe do t=1500 (vsaka slika drugacna), nato miruje
    const { o } = postavi((t) => (t <= 1500 ? zBlokom(ravna(), (t / 500) * 10, 0, 10, 10) : zBlokom(ravna(), 30, 0, 10, 10)));
    let izid: string | null = null;
    let kdaj = -1;
    void o.pocakajMir(300, 5000).then((i) => { izid = i; kdaj = Date.now(); });
    await tok(1750); // H2: med cakanjem so slike na 150 ms, zato je mir potrjen takoj po 300 ms (prej sele ob naslednji sliki)
    assert.equal(izid, null, "zaslon se se spreminja");
    await tok(450);
    assert.equal(izid, "mir");
    assert.ok(kdaj >= 1800 && kdaj <= 2100, String(kdaj));
    o.ustavi();
  });

  it("pocakajMir na mirnem zaslonu ne konca pred mirMs in brez nove slike", async () => {
    const { o } = postavi(() => ravna());
    await tok(600);
    let izid: string | null = null;
    void o.pocakajMir(800, 5000).then((i) => { izid = i; });
    await tok(700);
    assert.equal(izid, null);
    await tok(500);
    assert.equal(izid, "mir");
    o.ustavi();
  });

  it("H2 (0.2.64): dokler kdo caka, so slike na 150 ms; mir je potrjen kmalu po 300 ms, brez cakajocih ostane 500 ms", async () => {
    const { o, zajem } = postavi(() => ravna());
    await tok(550); // slike pri 0 in 500; naslednja bi bila sele pri 1000
    let kdaj = -1;
    void o.pocakajMir(300, 5000).then(() => { kdaj = Date.now(); });
    await tok(500);
    assert.ok(kdaj >= 850 && kdaj <= 900, `mir ob ${kdaj} ms (cakanje od 550)`);
    const pred = zajem.mock.callCount();
    await tok(2000);
    assert.ok(zajem.mock.callCount() - pred <= 4, "brez cakajocih spet najvec 2 sliki na sekundo");
    o.ustavi();
  });

  it("H2 (0.2.64): pocasen zajem razredci slike tudi med cakanjem", async () => {
    const zajem = mock.fn(() => new Promise<Slicica>((r) => setTimeout(() => r(ravna()), 400)));
    const z = opazujSpremembe({ zajem, zaslon: () => LINA, okolje: {} });
    assert.ok(z.ok);
    if (!z.ok) return;
    void z.opazovalec.pocakajMir(60_000, 60_000);
    await tok(4000);
    assert.equal(zajem.mock.callCount(), 4, "zajem 400 ms + premor 800 ms");
    z.opazovalec.ustavi();
  });

  it("pocakajMir: slika, katere zajem se je zacel pred cakanjem, ne steje", async () => {
    const zajem = mock.fn(() => new Promise<Slicica>((r) => setTimeout(() => r(ravna()), 300)));
    const z = opazujSpremembe({ zajem, zaslon: () => LINA, okolje: {} });
    assert.ok(z.ok);
    if (!z.ok) return;
    await tok(100); // prvi zajem (zacet pri 0) je v teku
    let izid: string | null = null;
    let kdaj = -1;
    void z.opazovalec.pocakajMir(0, 5000).then((i) => { izid = i; kdaj = Date.now(); });
    await tok(400);
    assert.equal(izid, null, "slika iz zajema pred cakanjem");
    await tok(1000);
    assert.equal(izid, "mir");
    assert.ok(kdaj >= 1100, String(kdaj));
    z.opazovalec.ustavi();
  });

  it("pocakajMir: »rok«, ce se zaslon ves cas spreminja", async () => {
    let n = 0;
    const { o } = postavi(() => zBlokom(ravna(), (n++ % 2) * 50, 0, 10, 10));
    let izid: string | null = null;
    void o.pocakajMir(300, 3000).then((i) => { izid = i; });
    await tok(2900);
    assert.equal(izid, null);
    await tok(200);
    assert.equal(izid, "rok");
    o.ustavi();
  });

  it("prekinitev (signal) ustavi zajem, prekine zajem v teku in caka se konca z »ustavljeno«", async () => {
    const ac = new AbortController();
    let signalZajema: AbortSignal | null = null;
    const dogodki: DogodekSpremembe[] = [];
    const zajem = mock.fn((_z: ZaslonZajema, s: AbortSignal) => { signalZajema = s; return new Promise<Slicica | null>(() => {}); });
    const z = opazujSpremembe({ zajem, zaslon: () => LINA, okolje: {}, signal: ac.signal, obSpremembi: (d) => dogodki.push(d) });
    assert.ok(z.ok);
    if (!z.ok) return;
    await tok(100);
    let izid: string | null = null;
    void z.opazovalec.pocakajMir(300, 3000).then((i) => { izid = i; });
    ac.abort();
    await tok(50);
    assert.equal(izid, "ustavljeno");
    assert.equal(z.opazovalec.ustavljen, true);
    assert.equal(signalZajema!.aborted, true);
    const pred = zajem.mock.callCount();
    await tok(3000);
    assert.equal(zajem.mock.callCount(), pred);
    assert.equal(await z.opazovalec.pocakajMir(1, 1), "ustavljeno");
  });

  it("ustavi() med zamikom: dogodek ne pride vec", async () => {
    const { o, dogodki, zajem } = postavi((t) => (t >= 500 ? zBlokom(ravna(), 30, 20, 10, 10) : ravna()));
    await tok(550);
    o.ustavi();
    const pred = zajem.mock.callCount();
    await tok(2000);
    assert.equal(dogodki.length, 0);
    assert.equal(zajem.mock.callCount(), pred);
  });

  it("Linin zaslon ustavljen ali zamenjan: opazovalec se ustavi in nikoli ne zajame drugega zaslona", async () => {
    let zaslon: ZaslonZajema | null = LINA;
    const zasloni: string[] = [];
    const z = opazujSpremembe({ zajem: async (d) => { zasloni.push(d.DISPLAY); return ravna(); }, zaslon: () => zaslon, okolje: {} });
    assert.ok(z.ok);
    if (!z.ok) return;
    await tok(600);
    zaslon = { DISPLAY: ":0", XAUTHORITY: "/dom/.Xauthority" };
    await tok(1500);
    assert.equal(z.opazovalec.ustavljen, true);
    assert.ok(zasloni.length > 0 && zasloni.every((d) => d === ":48"), zasloni.join());
  });

  it("zaseden racunalnik: pocasen zajem razredci slike (brez kopicenja)", async () => {
    const zajem = mock.fn(() => new Promise<Slicica>((r) => setTimeout(() => r(ravna()), 800)));
    const z = opazujSpremembe({ zajem, zaslon: () => LINA, okolje: {} });
    assert.ok(z.ok);
    if (!z.ok) return;
    await tok(4000);
    // zajem 800 ms + premor 1600 ms = 2400 ms na sliko -> 2 zajema v 4 s (brez razredcenja bi bili 4)
    assert.equal(zajem.mock.callCount(), 2);
    z.opazovalec.ustavi();
  });

  it("zajem visi: po roku 2 s se prekine", async () => {
    const signali: AbortSignal[] = [];
    const zajem = mock.fn((_z: ZaslonZajema, s: AbortSignal) => { signali.push(s); return new Promise<Slicica | null>((r) => s.addEventListener("abort", () => r(null))); });
    const z = opazujSpremembe({ zajem, zaslon: () => LINA, okolje: {} });
    assert.ok(z.ok);
    if (!z.ok) return;
    await tok(2100);
    assert.equal(signali[0]?.aborted, true);
    z.opazovalec.ustavi();
  });

  it("trikrat zapored brez slike: opazovalec se ustavi (klicatelj pade na stari premor)", async () => {
    const { o } = postavi(() => null);
    await tok(1600);
    assert.equal(o.ustavljen, true);
    assert.equal(await o.pocakajMir(300, 3000), "ustavljeno");
  });
});

describe("pocakajPoDejanju: en opazovalec za vsa dejanja (lazni casovniki)", () => {
  let zaslon: ZaslonZajema | null;
  beforeEach(() => { mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 }); zaslon = LINA; });
  afterEach(async () => { zaslon = null; await tok(31_000); mock.timers.reset(); });
  const priprava = (o: Partial<OpcijeOpazovanja> = {}) => {
    const zajem = mock.fn(async () => ravna());
    return { zajem, o: { zajem, zaslon: () => zaslon, okolje: {}, ...o } };
  };

  it("zacne se sele s prvim dejanjem, drugo dejanje uporabi istega; po 30 s brez dejanj se zajem ustavi", async () => {
    const { zajem, o } = priprava();
    await tok(1000);
    assert.equal(zajem.mock.callCount(), 0, "pred prvim dejanjem ni zajema");
    let izid = "";
    void pocakajPoDejanju(undefined, o).then((i) => { izid = i; });
    await tok(1000);
    assert.equal(izid, "mir");
    await tok(19_000);
    void pocakajPoDejanju(undefined, o);
    const pred = zajem.mock.callCount();
    await tok(5000);
    assert.ok(zajem.mock.callCount() - pred <= 13, "drugo dejanje ne zacne drugega toka");
    await tok(10_000);
    const prej = zajem.mock.callCount();
    await tok(5000);
    assert.ok(zajem.mock.callCount() > prej, "drugo dejanje podaljsa mirovanje (35-40 s od prvega)");
    await tok(12_000);
    const konec = zajem.mock.callCount();
    await tok(10_000);
    assert.equal(zajem.mock.callCount(), konec, "v mirovanju ni zajema");
  });

  it("socasni dejanji dveh nalog: druga ne prekine cakanja prve", async () => {
    const { o } = priprava();
    const izidi: string[] = [];
    void pocakajPoDejanju(undefined, o).then((i) => izidi.push(i));
    await tok(100);
    void pocakajPoDejanju(undefined, o).then((i) => izidi.push(i));
    await tok(1200);
    assert.deepEqual(izidi, ["mir", "mir"]);
  });

  it("rok 1,5 s na zaslonu, ki se ves cas spreminja", async () => {
    let n = 0;
    const { o } = priprava({ zajem: async () => zBlokom(ravna(), (n++ % 2) * 50, 0, 10, 10) });
    let izid = "";
    void pocakajPoDejanju(undefined, o).then((i) => { izid = i; });
    await tok(1400);
    assert.equal(izid, "");
    await tok(200);
    assert.equal(izid, "rok");
  });

  it("prekinitev naloge konca cakanje takoj; ze prekinjena opazovanja ne zacne", async () => {
    const { zajem, o } = priprava();
    assert.equal(await pocakajPoDejanju(AbortSignal.abort(), o), "ustavljeno");
    await tok(600);
    assert.equal(zajem.mock.callCount(), 0);
    const ac = new AbortController();
    let izid = "";
    void pocakajPoDejanju(ac.signal, o).then((i) => { izid = i; });
    await tok(100);
    ac.abort();
    await new Promise((r) => setImmediate(r));
    assert.equal(izid, "ustavljeno");
  });

  it("izklop Lininega zaslona ustavi zajem", async () => {
    const { zajem, o } = priprava();
    void pocakajPoDejanju(undefined, o);
    await tok(1000);
    zaslon = null;
    const pred = zajem.mock.callCount();
    assert.ok(pred > 0);
    await tok(3000);
    zaslon = LINA; // ponovni vklop brez dejanja ne obudi zajema
    await tok(3000);
    assert.equal(zajem.mock.callCount(), pred);
  });

  it("stikalo, izklopljeno med mirovanjem (»Nikoli«, dry-run), ustavi zajem pred naslednjo sliko", async () => {
    let da = true;
    const { zajem, o } = priprava({ dovoljeno: async () => da });
    void pocakajPoDejanju(undefined, o);
    await tok(1000);
    da = false;
    const pred = zajem.mock.callCount();
    assert.ok(pred > 0);
    await tok(3000);
    assert.equal(zajem.mock.callCount(), pred);
  });

  it("ustavitev med branjem stikal: slike ni vec", async () => {
    const zajem = mock.fn(async () => ravna());
    let sprosti = (_: boolean) => {};
    const z = opazujSpremembe({ zajem, zaslon: () => LINA, okolje: {}, dovoljeno: () => new Promise<boolean>((r) => { sprosti = r; }) });
    assert.ok(z.ok);
    await tok(50);
    if (z.ok) z.opazovalec.ustavi();
    sprosti(true);
    await tok(1000);
    assert.equal(zajem.mock.callCount(), 0);
  });

  it("napaka pri branju stikal ne vrze", async () => {
    const { o } = priprava({ dovoljeno: async () => { throw new Error("EACCES"); } });
    assert.equal(await pocakajPoDejanju(undefined, o), "ustavljeno");
  });
});
