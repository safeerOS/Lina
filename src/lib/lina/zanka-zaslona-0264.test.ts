/**
 * 0.2.64, sklop zaslon (H1, H2, H3, L1, L2c, L5): hitrejsa zanka z istimi preverbami, klik na tocko, ki jo pokaze lastnik, premor ob
 * premiku kazalca in napis ob okvirju. Ponarejen model, drevo, xdotool in AT-SPI; pravi zaslon se ne uporablja.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { ZankaZaslona, oceniKorak, type Drevo, type IzvedljivKorak, type OdvisnostiZanke } from "./zanka-zaslona.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-zanka-0264-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));

const DREVO: Drevo = {
  okno: "Urejevalnik",
  kljuc: "101",
  elementi: [
    { id: "a1", vloga: "scroll bar", ime: "Drsnik", obseg: [10, 10, 40, 20], polje: false },
    { id: "a2", vloga: "text", ime: "Naslov", obseg: [10, 40, 200, 20], polje: true },
    { id: "a3", vloga: "push button", ime: "Pošlji", obseg: [10, 70, 40, 20], polje: false },
  ],
};
const BREZ: Drevo = { okno: "Platno", kljuc: "202", elementi: [], brezDrevesa: true, okvir: [100, 50, 400, 300] };
const KONEC = "[[korak: konec | ok]]";
const tik = () => new Promise((r) => setTimeout(r, 0));
async function dokler(pogoj: () => boolean, kaj = "pogoj", n = 300) {
  for (let i = 0; i < n && !pogoj(); i++) await tik();
  assert.ok(pogoj(), `${kaj} ni izpolnjen`);
}

function ponaredek(odgovori: string[], o: Partial<OdvisnostiZanke> & { drevo?: () => Drevo | string; hitrost?: "hitro" | "uravnotezeno" } = {}) {
  const red: string[] = [];
  const izvedeno: IzvedljivKorak[] = [];
  const sporocila: string[] = [];
  const kazalec = { x: 0, y: 0 };
  let i = 0;
  const { drevo, hitrost, ...ostalo } = o;
  const odv: OdvisnostiZanke = {
    beriDrevo: async () => (red.push("branje"), drevo ? drevo() : DREVO),
    model: async (_s, b) => (red.push("model"), sporocila.push(b), odgovori[Math.min(i++, odgovori.length - 1)] ?? null),
    izvedi: async (k) => (red.push("izvedi"), izvedeno.push(k), { ok: true, opis: "ok" }),
    oznaci: async (_ob, _ms, _s) => void red.push("okvir"),
    kazalec: { premakni: async (x, y) => (red.push("premik"), (kazalec.x = x), (kazalec.y = y), true), polozaj: async () => (red.push("polozaj"), { ...kazalec }) },
    nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: hitrost ?? "uravnotezeno", programi: {} }),
    premor: async (ms) => void (ms < 1000 && red.push(`premor ${ms}`)),
    ...ostalo,
  };
  return { odv, red, izvedeno, sporocila, kazalec, z: new ZankaZaslona(odv) };
}

describe("H2: premori pred klikom", () => {
  it("po izrecnem »dovoli« ni drugega okvirja in premora; branje, kazalec in nastavitve se preverijo kot prej", async () => {
    const p = ponaredek(["[[korak: klik 3]]", KONEC]);
    p.z.ukaz("Pošlji", true);
    await dokler(() => p.z.stanje().faza === "caka_potrditev");
    p.red.length = 0;
    p.z.odgovor("dovoli", p.z.stanje().zeton);
    await dokler(() => p.izvedeno.length === 1);
    const doKlika = p.red.slice(0, p.red.indexOf("izvedi") + 1);
    assert.deepEqual(doKlika, ["branje", "premik", "polozaj", "izvedi"], "okno se prebere znova, kazalec preveri tik pred dejanjem, premora ni");
    await p.z.tek;
  });

  it("nepotrjen korak: okvir in premor ostaneta, okvir se umakne tik pred dejanjem", async () => {
    let s: AbortSignal | undefined;
    let obKliku: boolean | undefined;
    const p = ponaredek(["[[korak: klik 1]]", KONEC], {
      oznaci: async (_ob, _ms, signal) => void (s = signal),
      izvedi: async () => ((obKliku = s?.aborted), { ok: true, opis: "ok" }),
    });
    p.z.ukaz("Premakni drsnik", true);
    await p.z.tek;
    assert.ok(p.red.includes("premor 350"), "zakasnitev pred klikom ostane");
    assert.equal(obKliku, true, "okvir je med dejanjem ze umaknjen (sicer bi ugasnitev okvirja stela kot sprememba zaslona)");
  });
});

describe("H3: faze koraka", () => {
  it("branje (tudi ponovno) in priprava pred klikom sta izmerjena z uro zanke", async () => {
    let t = 1000;
    const p = ponaredek(["[[korak: klik 3]]", KONEC], {
      zdaj: () => t,
      beriDrevo: async () => ((t += 30), DREVO),
      kazalec: { premakni: async () => ((t += 7), true), polozaj: async () => ({ x: 30, y: 80 }) },
      izvedi: async () => ((t += 400), { ok: true, opis: "ok" }),
    });
    p.z.ukaz("Pošlji", true);
    await dokler(() => p.z.stanje().faza === "caka_potrditev");
    t += 5000;
    p.z.odgovor("dovoli", p.z.stanje().zeton);
    await p.z.tek;
    assert.deepEqual(p.z.stanje().trajanje, { korak: 1, branje: 60, model: 0, lastnik: 5000, priprava: 7, izvedba: 400 });
  });
});

describe("L2c: premik kazalca je premor, ne konec", () => {
  it("zanka caka lastnika, koraka ne izvede in po »naredil sem« nadaljuje z novim branjem okna", async () => {
    const p = ponaredek(["[[korak: klik 1]]", "[[korak: klik 1]]", KONEC]);
    const izvedi = p.odv.izvedi;
    p.odv.izvedi = async (k, s) => {
      const r = await izvedi(k, s);
      if (p.izvedeno.length === 1) p.kazalec.x += 50; // lastnik je premaknil misko
      return r;
    };
    p.z.ukaz("Premakni drsnik", true);
    await dokler(() => p.z.stanje().faza === "caka_tebe", "premor");
    assert.match(p.z.stanje().opis, /Premaknil si kazalec/);
    for (let i = 0; i < 20; i++) await tik();
    assert.equal(p.izvedeno.length, 1, "tisina ne nadaljuje");
    p.red.length = 0;
    assert.equal(p.z.odgovor("naredil_sem", p.z.stanje().zeton), true);
    await p.z.tek;
    assert.equal(p.red[0], "branje", "okno se prebere znova, stari korak se ne izvede");
    assert.equal(p.z.stanje().faza, "koncano");
    assert.equal(p.izvedeno.length, 2);
  });

  it("premik med razmislekom modela: izbrani korak odpade; Ustavi med premorom konca", async () => {
    const p = ponaredek(["[[korak: klik 1]]"]);
    const model = p.odv.model;
    p.odv.model = async (...a) => {
      if (p.izvedeno.length === 1) p.kazalec.x += 50;
      return model(...a);
    };
    p.z.ukaz("Premakni drsnik", true);
    await dokler(() => p.z.stanje().faza === "caka_tebe", "premor");
    assert.equal(p.izvedeno.length, 1);
    p.z.ustavi();
    await p.z.tek;
    assert.equal(p.z.stanje().izid, "Ustavil si Lino.");
    assert.equal(p.izvedeno.length, 1);
  });

  it("»naredil sem« po prijavi: lastnik je pri tem premaknil misko, Lina zato ne vprasa se enkrat", async () => {
    let geslo = false;
    const p = ponaredek(["[[korak: klik 1]]", KONEC], { drevo: () => (geslo ? { ...DREVO, elementi: [...DREVO.elementi, { id: "g", vloga: "geslo", ime: "", obseg: null, polje: true }] } : DREVO) });
    const izvedi = p.odv.izvedi;
    p.odv.izvedi = async (...a) => ((geslo = true), izvedi(...a));
    p.z.ukaz("Premakni drsnik", true);
    await dokler(() => p.z.stanje().faza === "caka_tebe", "prijava");
    assert.match(p.z.stanje().opis, /prijava/);
    p.kazalec.x += 50;
    p.z.odgovor("naredil_sem", p.z.stanje().zeton);
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "koncano");
  });
});

describe("L5: napis ob okvirju", () => {
  it("napis pove dejanje in ime elementa, nikoli besedila, ki se vpisuje", async () => {
    const napisi: unknown[] = [];
    const p = ponaredek(["[[korak: vnesi 2 | Skrivno besedilo]]", "[[korak: klik 1]]", KONEC], { oznaci: async (...a) => void napisi.push(a[3]) });
    p.z.ukaz("Vpiši naslov", true);
    await dokler(() => p.z.stanje().faza === "caka_potrditev");
    p.z.odgovor("dovoli", p.z.stanje().zeton);
    await p.z.tek;
    assert.deepEqual([...new Set(napisi)], ["Vpisujem v Naslov", "Kliknem Drsnik"]);
  });
});

describe("L1: okno brez drevesa - tocko pokaze lastnik", () => {
  it("caka tocko, jo vprasa z »Dovoli enkrat« in klikne; model med tem ne dobi nicesar", async () => {
    const p = ponaredek([KONEC], { drevo: () => BREZ });
    p.z.ukaz("Nariši krog", true);
    await dokler(() => p.z.stanje().faza === "caka_tebe", "cakanje na tocko");
    assert.equal(p.z.stanje().tocka, true);
    assert.equal(p.z.tocka(150, 90, "0.0"), false, "tuj zeton");
    assert.equal(p.z.tocka(1.5, 90, p.z.stanje().zeton), false, "samo cela stevila");
    assert.equal(p.z.odgovor("tocka" as never, p.z.stanje().zeton), false, "tocka brez koordinat ni odgovor");
    assert.equal(p.z.tocka(150, 90, p.z.stanje().zeton), true);
    await dokler(() => p.z.stanje().faza === "caka_potrditev", "potrditev");
    assert.equal(p.z.stanje().tocka, false);
    assert.match(p.z.stanje().opis, /točk.*50, 40/, "lastnik vidi tocko v oknu");
    assert.equal(p.izvedeno.length, 0, "brez potrditve ni klika");
    assert.equal(p.sporocila.length, 0, "model ni bil klican");
    p.z.odgovor("dovoli", p.z.stanje().zeton);
    await dokler(() => p.izvedeno.length === 1, "klik");
    const k = p.izvedeno[0]!;
    assert.ok(k.vrsta === "klik");
    assert.deepEqual([k.element.tocka, k.element.obseg], [[50, 40], [138, 78, 24, 24]]);
    await dokler(() => p.z.stanje().faza === "caka_tebe", "vsaka tocka posebej");
    p.z.odgovor("naredil_sem", p.z.stanje().zeton);
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "koncano", "po »Naredil sem« odloci model z besedilom, brez slike");
    assert.match(p.sporocila[0]!, /nima drevesa/);
    assert.doesNotMatch(p.sporocila.join(), /data:image/);
  });

  it("tocka zunaj okna: vprasa znova; zavrnitev: vprasa znova, brez klika", async () => {
    const p = ponaredek([KONEC], { drevo: () => BREZ });
    p.z.ukaz("Nariši krog", true);
    await dokler(() => p.z.stanje().tocka);
    const prvi = p.z.stanje().zeton;
    p.z.tocka(99, 90, prvi);
    await dokler(() => p.z.stanje().tocka && p.z.stanje().zeton !== prvi, "novo vprasanje");
    assert.match(p.z.stanje().opis, /zunaj okna/);
    p.z.tocka(150, 90, p.z.stanje().zeton);
    await dokler(() => p.z.stanje().faza === "caka_potrditev");
    p.z.odgovor("zavrni", p.z.stanje().zeton);
    await dokler(() => p.z.stanje().tocka, "po zavrnitvi nova tocka");
    assert.equal(p.izvedeno.length, 0);
    p.z.ustavi();
    await p.z.tek;
  });

  for (const [kaj, sprememba] of [["premaknjeno okno", { okvir: [120, 50, 400, 300] }], ["drug naslov", { okno: "Drugo" }], ["drugo okno", { kljuc: "303" }], ["okno zdaj ima drevo", { brezDrevesa: undefined }]] as const) {
    it(`po potrditvi ${kaj}: klika ni`, async () => {
      let d: Drevo = BREZ;
      const p = ponaredek([KONEC], { drevo: () => d });
      p.z.ukaz("Nariši krog", true);
      await dokler(() => p.z.stanje().tocka);
      p.z.tocka(150, 90, p.z.stanje().zeton);
      await dokler(() => p.z.stanje().faza === "caka_potrditev");
      d = { ...BREZ, ...sprememba } as Drevo;
      p.z.odgovor("dovoli", p.z.stanje().zeton);
      await p.z.tek;
      assert.equal(p.izvedeno.length, 0);
      assert.match(p.z.stanje().izid, /po potrditvi spremenilo/);
    });
  }

  it("med cakanjem na tocko se odpre pogovorno okno: tocka velja za okno, ki je zdaj v ospredju", async () => {
    let d: Drevo = BREZ;
    const p = ponaredek([KONEC], { drevo: () => d });
    p.z.ukaz("Nariši krog", true);
    await dokler(() => p.z.stanje().tocka);
    d = { okno: "Shrani kot", kljuc: "303", elementi: [], brezDrevesa: true, okvir: [600, 400, 200, 100] };
    p.z.tocka(610, 420, p.z.stanje().zeton);
    await dokler(() => p.z.stanje().faza === "caka_potrditev", "potrditev");
    assert.match(p.z.stanje().opis, /\(10, 20\) v oknu »Shrani kot«/);
    p.z.odgovor("dovoli", p.z.stanje().zeton);
    await dokler(() => p.izvedeno.length === 1, "klik");
    p.z.ustavi();
    await p.z.tek;
  });

  it("klik na tocko vedno potrdi lastnik, tudi v Ozadju in tudi z vlogo drsnika", () => {
    const d: Drevo = { ...BREZ, elementi: [{ id: "", vloga: "scroll bar", ime: "x", obseg: [1, 1, 24, 24], polje: false, tocka: [1, 1] }] };
    assert.equal(oceniKorak({ vrsta: "klik", st: 1 }, d, "ozadje").vrsta, "potrdi");
    assert.equal(oceniKorak({ vrsta: "vnesi", st: 1, besedilo: "a" }, d, "ozadje").vrsta, "zavrni");
  });
});

/** Lazen Linin zaslon in lazni programi: prave odvisnosti zanke, steje zagnane programe. */
async function pravaZanka(o: { drevesa?: boolean } = {}) {
  const { ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
  const { setupOwner } = await import("./auth.server.ts");
  const { nastaviUpravljanjeLastnik, orodjaUpravljanja } = await import("./upravljanje-zaslona.server.ts");
  const { odvisnostiZanke } = await import("./zanka-zaslona.server.ts");
  const root = await mkdtemp(path.join(KOREN, "d-"));
  const token = await setupOwner("geslo-test-1234", root);
  await nastaviUpravljanjeLastnik(true, token, root);
  const s = { naslov: "Dokument", razred: "Gedit", pid: "555", aktivno: "101", zagon: "77", zastarelo: 0, x: 0 };
  const klici: string[] = [];
  const izvedi = async (program: string, args: string[]) => {
    const ime = path.basename(program);
    const out = (b: string) => ({ stdout: Buffer.from(b), stderr: Buffer.alloc(0) });
    klici.push(ime === "python3" ? `python3 ${args[2]}` : ime === "xdotool" ? `xdotool ${args.join(" ")}` : ime);
    if (ime === "xdotool") {
      if (args[0] === "getactivewindow") return out(s.aktivno);
      if (args[0] === "getwindowname") return out(s.naslov);
      if (args[0] === "getwindowpid") return out(s.pid);
      if (args[0] === "mousemove") s.x = Number(args.at(-2));
      if (args[0] === "getmouselocation") return out(`X=${s.x}\nY=90\nSCREEN=0\nWINDOW=101`);
      return out("");
    }
    if (ime === "xprop") return out(`WM_CLASS(STRING) = "gedit", "${s.razred}"`);
    if (ime === "xwininfo") return out("  Absolute upper-left X:  100\n  Absolute upper-left Y:  50\n  Width: 400\n  Height: 300\n");
    if (ime === "loginctl") return out("no");
    if (args[2] === "okno") return out(JSON.stringify(o.drevesa === false ? { ok: false, koda: "brez_drevesa" } : { ok: true, bus: ":1.5", okno: "/o/1" }));
    if (args[2] === "drevo") return out(JSON.stringify(s.zastarelo-- > 0 ? { ok: false, koda: "zastarelo", napaka: "okna ni" } : { ok: true, vozlisca: [{ id: "e1", vloga: "push button", ime: "Novo", obseg: [10, 10, 40, 20], dejanja: ["click"], stanje: [] }] }));
    return Promise.reject(new Error(`nepricakovan ${ime}`));
  };
  const odv = { okolje: { DISPLAY: ":0", HOME: "/dom", PATH: "/usr/bin" }, windows: false, najdi: (i: string) => `/usr/bin/${i}`, izvedi: izvedi as never, zagonProcesa: async () => s.zagon, skripta: "/x/lina-atspi.py", zajem: async () => null };
  await vklopiZaslon(root, "ozadje", {
    zaseden: (n: number) => n === 47, najdi: (i: string) => `/usr/bin/${i}`, xauth: async () => undefined,
    zazeni: () => ({ pid: 4242, ustavi: () => undefined, konec: new Promise<void>(() => {}) }),
    pripravljen: async () => true, vodilo: async () => null, okolje: { DISPLAY: ":0", HOME: "/dom", PATH: "/usr/bin" },
  } as never);
  const signal = new AbortController().signal;
  return { z: odvisnostiZanke(root, odv), s, klici, signal, token, root, orodjaUpravljanja, konec: () => ustaviZaslon(root) };
}

describe("H1: ista vezava se ne dela znova", () => {
  it("isto okno: drugo branje brez »dovoli_okno« (brez pomocnika okno); zagon procesa, PID in naslov se preverijo", async () => {
    const p = await pravaZanka();
    try {
      const prvo = await p.z.beriDrevo(p.signal);
      assert.ok(typeof prvo !== "string", String(prvo));
      const nPrvo = p.klici.splice(0).length;
      assert.deepEqual(await p.z.beriDrevo(p.signal), prvo);
      assert.ok(!p.klici.includes("python3 okno"), "vezava se ne dela znova");
      assert.ok(!p.klici.includes("xwininfo"));
      assert.ok(p.klici.length < nPrvo, `${p.klici.length} < ${nPrvo}`);
      assert.equal(p.klici.filter((k) => k.startsWith("xdotool getwindowpid")).length, 2, "okno v ospredju in ponovna preverba vezave");
    } finally { p.konec(); }
  });

  it("spremenjen naslov, PID, zagon procesa ali okno: polna vezava; zasebno okno se zavrne", async () => {
    const p = await pravaZanka();
    try {
      for (const sprememba of [{ naslov: "Drug dokument" }, { pid: "556" }, { zagon: "78" }, { aktivno: "102" }]) {
        await p.z.beriDrevo(p.signal);
        p.klici.length = 0;
        Object.assign(p.s, sprememba);
        const d = await p.z.beriDrevo(p.signal);
        assert.ok(typeof d !== "string", String(d));
        assert.ok(p.klici.includes("python3 okno"), JSON.stringify(sprememba));
      }
      p.s.naslov = "Prejeto - Pošta";
      assert.match(String(await p.z.beriDrevo(p.signal)), /zasebno/);
    } finally { p.konec(); }
  });

  it("vezava na vodilu je zastarela (program je okno ustvaril znova): enkrat polna vezava, nato drevo", async () => {
    const p = await pravaZanka();
    try {
      await p.z.beriDrevo(p.signal);
      p.klici.length = 0;
      p.s.zastarelo = 1;
      const d = await p.z.beriDrevo(p.signal);
      assert.ok(typeof d !== "string", String(d));
      assert.deepEqual(p.klici.filter((k) => k.startsWith("python3")), ["python3 drevo", "python3 okno", "python3 drevo"]);
    } finally { p.konec(); }
  });

  it("izklopljeno stikalo velja tudi na kratki poti", async () => {
    const { nastaviUpravljanjeLastnik } = await import("./upravljanje-zaslona.server.ts");
    const p = await pravaZanka();
    try {
      await p.z.beriDrevo(p.signal);
      await nastaviUpravljanjeLastnik(false, p.token, p.root);
      p.klici.length = 0;
      assert.match(String(await p.z.beriDrevo(p.signal)), /ne sme upravljati/);
      assert.ok(!p.klici.includes("python3 drevo"));
    } finally { p.konec(); }
  });
});

describe("L1: prave odvisnosti", () => {
  it("okno brez drevesa vrne okvir vsebine; klik gre z misko na tocko v oknu", async () => {
    const p = await pravaZanka({ drevesa: false });
    try {
      const d = await p.z.beriDrevo(p.signal);
      assert.deepEqual(d, { okno: "Dokument", kljuc: "101", elementi: [], brezDrevesa: true, okvir: [100, 50, 400, 300] });
      p.klici.length = 0;
      const r = await p.z.izvedi({ vrsta: "klik", element: { id: "", vloga: "točka", ime: "x", obseg: [138, 78, 24, 24], polje: false, tocka: [50, 40] } }, p.signal);
      assert.equal(r.ok, true, r.opis);
      const m = p.klici.filter((k) => /mousemove|click/.test(k));
      assert.deepEqual(m.slice(0, 2), ["xdotool mousemove --sync 150 90", "xdotool click 1"]);
    } finally { p.konec(); }
  });
});

describe("kazalec je ze na cilju (zivi tek 21. 12.: »xdotool mousemove --sync« na isto mesto caka premik in visi do roka 5 s)", () => {
  it("klik na tocko: brez premika in brez vracanja, klik je izveden", async () => {
    const p = await pravaZanka({ drevesa: false });
    try {
      await p.z.beriDrevo(p.signal);
      p.s.x = 150;
      p.klici.length = 0;
      const r = await p.z.izvedi({ vrsta: "klik", element: { id: "", vloga: "točka", ime: "x", obseg: [138, 78, 24, 24], polje: false, tocka: [50, 40] } }, p.signal);
      assert.equal(r.ok, true, r.opis);
      assert.deepEqual(p.klici.filter((k) => /mousemove|click/.test(k)), ["xdotool click 1"]);
    } finally { p.konec(); }
  });
  it("prava odvisnost: premik na mesto, kjer kazalec ze je (tudi ko ga zanka ne pozna), uspe brez xdotool mousemove", async () => {
    const p = await pravaZanka();
    try {
      p.s.x = 150;
      p.klici.length = 0;
      assert.equal(await p.z.kazalec!.premakni(150, 90), true);
      assert.ok(!p.klici.some((k) => k.includes("mousemove")));
      assert.equal(await p.z.kazalec!.premakni(151, 90), true);
      assert.ok(p.klici.includes("xdotool mousemove --sync 151 90"));
    } finally { p.konec(); }
  });
});

describe("L1: ukaz lastnika »tocka«", () => {
  it("koordinate morajo biti cela stevila; brez zanke nima ucinka", async () => {
    const { ukazZankeLastnik } = await import("./zanka-zaslona.server.ts");
    const { setupOwner } = await import("./auth.server.ts");
    const root = await mkdtemp(path.join(KOREN, "u-"));
    const token = await setupOwner("geslo-test-1234", root);
    await assert.rejects(ukazZankeLastnik({ ukaz: "tocka", x: 1, y: 2, zeton: "1.1" }, null, root));
    await assert.rejects(ukazZankeLastnik({ ukaz: "tocka", x: "1", y: 2, zeton: "1.1" }, token, root), /Neveljaven/);
    assert.equal((await ukazZankeLastnik({ ukaz: "tocka", x: 1, y: 2, zeton: "1.1" }, token, root)).tocka, false);
  });
});
