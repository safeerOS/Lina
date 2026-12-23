// 0.2.64: N1-N5 (dejanje na videno stanje, enkratno dovoljenje, negotov izid, dokaz konca, mejniki), N7 v zanki in orkestratorju, L1b.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { dokazIzOrodij } from "./cilj-naloge.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { nastaviTurbo, ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import { dovoliDatoteko, predlogDatoteke, type PredlogDatoteke } from "./peskovnik-zaslona.server.ts";
import type { KlicOrodja, RezultatOrodij, SporociloOrodja } from "./providers.ts";
import { enakaSlika, oknoZaSliko, pripraviSliko, razberiTocko, vprasajZaTocko, type SlikaOkna } from "./slika-okna.server.ts";
import { kontekstUpravljanja, orodjaUpravljanja, vezavaNaloge } from "./upravljanje-zaslona.server.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";
import { NAVODILO, odvisnostiZanke, oceniKorak, razberiKorak, vCilju, ZankaZaslona, type Drevo, type IzvedljivKorak, type OdvisnostiZanke } from "./zanka-zaslona.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "s64-dokazi-"));
const zivo = setInterval(() => undefined, 1000); // rok orodja v orkestratorju je unref in sam ne drzi procesa
after(() => (clearInterval(zivo), rmSync(KOREN, { recursive: true, force: true })));
const dokler = async (pogoj: () => unknown, kaj = "pogoj") => {
  for (let i = 0; i < 500 && !(await pogoj()); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(await pogoj(), kaj);
};

/* ------------------------------------------------------------------ zanka */

const DREVO: Drevo = {
  okno: "Pismo", kljuc: "101",
  elementi: [
    { id: "p", vloga: "entry", ime: "Prejemnik", obseg: [10, 10, 200, 20], polje: true, vsebina: "ana" },
    { id: "g", vloga: "push button", ime: "Pošlji", obseg: [10, 40, 60, 20], polje: false, klik: true },
  ],
};
const BREZ: Drevo = { okno: "Platno", kljuc: "202", elementi: [], brezDrevesa: true, okvir: [100, 50, 400, 300] };
const KLIK = "[[korak: klik 2]]";
/** Po vsakem izvedenem dejanju je v oknu nov napis »Stanje n«: dokaz konca. KONEC navede njegovo stevilko (brez dejanja prvi element). */
const KONEC = "[[korak: konec STANJE | Poslano.]]";
const sStanjem = (d: Drevo | string, n: number): Drevo | string => (typeof d === "string" || !n || d.brezDrevesa ? d : { ...d, elementi: [...d.elementi, { id: "stanje", vloga: "label", ime: `Stanje ${n}`, obseg: null, polje: false }] });
const zDokazom = (odgovor: string | null, sporocilo: string) => odgovor?.replace("STANJE", /^\[(\d+)\] label "Stanje /m.exec(sporocilo)?.[1] ?? "1") ?? null;
function zanka(odgovori: string[], o: Partial<OdvisnostiZanke> & { drevo?: () => Drevo } = {}) {
  const { drevo, ...ostalo } = o;
  const sporocila: string[] = [], izvedeno: IzvedljivKorak[] = [];
  let i = 0;
  const z = new ZankaZaslona({
    beriDrevo: async () => sStanjem(drevo?.() ?? DREVO, izvedeno.length),
    model: async (_s, b) => (sporocila.push(b), zDokazom(odgovori[Math.min(i++, odgovori.length - 1)] ?? null, b)),
    izvedi: async (k) => (izvedeno.push(k), { ok: true, opis: "ok" }),
    nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: {} }),
    premor: async () => undefined,
    ...ostalo,
  });
  const vprasanje = async (faza = "caka_potrditev") => (await dokler(() => z.stanje().faza === faza, faza), z.stanje());
  let prej = "";
  const odgovori_ = async (v: "dovoli" | "zavrni" | "naredil_sem", faza?: string) => {
    await dokler(() => z.stanje().zeton !== "" && z.stanje().zeton !== prej && (!faza || z.stanje().faza === faza), `vprasanje za ${v}`);
    prej = z.stanje().zeton;
    assert.equal(z.odgovor(v, prej), true);
  };
  return { z, sporocila, izvedeno, vprasanje, odgovori: odgovori_ };
}

describe("N3: dovoljenje ugasne, ce se okno med cakanjem spremeni", () => {
  for (const [kaj, spremeni, klikov] of [
    ["zamenjan prejemnik ob istem gumbu", (d: Drevo) => void (d.elementi[0]!.vsebina = "bor"), 0],
    ["drug naslov okna", (d: Drevo) => void (d.okno = "Drugo pismo"), 0],
    ["polje je izginilo", (d: Drevo) => void d.elementi.shift(), 0],
    ["stevec neprebranih in oznaka neshranjenega", (d: Drevo) => void (d.okno = "(3) Pismo *"), 1],
    ["nic", () => undefined, 1],
  ] as const) {
    it(kaj, async () => {
      let d = structuredClone(DREVO);
      const p = zanka([KLIK, "[[korak: klik 9]]"], { drevo: () => d });
      p.z.ukaz("Pošlji", true);
      await p.vprasanje();
      d = structuredClone(DREVO);
      spremeni(d);
      await p.odgovori("dovoli");
      await dokler(() => p.sporocila.length > 1 || p.izvedeno.length, "naprej");
      assert.equal(p.izvedeno.length, klikov);
      p.z.ustavi();
      await p.z.tek;
    });
  }
  it("odtis vsebine polja ne gre modelu", async () => {
    const p = zanka([KONEC], { drevo: () => ({ ...DREVO, elementi: [{ ...DREVO.elementi[0]!, vsebina: "odtis-polja" }] }) });
    p.z.ukaz("x", true);
    await p.z.tek;
    assert.doesNotMatch(p.sporocila.join(), /odtis-polja/);
  });
});

describe("N2: korak se zapise pred dejanjem; negotov izid se ne ponovi", () => {
  function disk() {
    const s = { zapis: null as string | null, vsi: [] as (string | null)[] };
    return { s, zapisKoraka: { beri: async () => s.zapis ?? "", zapisi: async (o: string | null) => void (s.zapis = o, s.vsi.push(o)) } };
  }
  it("zapis je na disku med izvedbo, brez vnesenega besedila; po znanem izidu ga ni", async () => {
    const d = disk();
    let med: string | null = null;
    const p = zanka(["[[korak: vnesi 1 | zaupno besedilo]]", KONEC], { zapisKoraka: d.zapisKoraka, izvedi: async () => (med = d.s.zapis, { ok: true, opis: "ok" }) });
    p.z.ukaz("Vpiši", true);
    await p.odgovori("dovoli");
    await p.z.tek;
    assert.match(med ?? "", /Prejemnik/);
    assert.doesNotMatch(d.s.vsi.join(), /zaupno besedilo/);
    assert.equal(d.s.zapis, null);
  });
  it("sesutje med dejanjem: nova Lina korak pokaze kot neznan, ga ne ponovi sama in pred koncem vprasa lastnika", async () => {
    const d = disk();
    const visi = zanka([KLIK], { zapisKoraka: d.zapisKoraka, izvedi: () => new Promise(() => undefined) });
    visi.z.ukaz("Pošlji", true);
    await visi.odgovori("dovoli");
    await dokler(() => visi.z.stanje().mejnik === "poslano", "poslano");
    // nov primerek nad istim diskom
    const p = zanka([KLIK, KONEC], { zapisKoraka: d.zapisKoraka });
    p.z.ukaz("Pošlji", true);
    const v = await p.vprasanje();
    assert.match(p.sporocila[0]!, /izid koraka pred prekinitvijo ni znan/);
    assert.match(v.opis, /Pozor: .*Pošlji.*ni znan/);
    assert.equal(p.izvedeno.length, 0);
    p.z.odgovor("zavrni", v.zeton);
    await p.z.tek;
    assert.match(d.s.zapis ?? "", /Pošlji/, "nerazresen korak ostane zapisan");
    const q = zanka([KONEC], { zapisKoraka: d.zapisKoraka });
    q.z.ukaz("Preveri", true);
    const w = await q.vprasanje("caka_tebe");
    assert.match(w.opis, /Izid koraka .*Pošlji.* ni znan/);
    await q.odgovori("naredil_sem");
    await q.z.tek;
    assert.equal(q.z.stanje().faza, "koncano");
    assert.equal(d.s.zapis, null);
  });
  it("brez zapisa na disk dejanja ni", async () => {
    const p = zanka([KLIK], { zapisKoraka: { beri: async () => "", zapisi: async (o) => { if (o) throw new Error("ENOSPC"); } } });
    p.z.ukaz("Pošlji", true);
    await p.odgovori("dovoli");
    await p.z.tek;
    assert.equal(p.izvedeno.length, 0);
    assert.match(p.z.stanje().izid, /ni bilo mogoče zapisati/);
  });
});

describe("N4 in N5: konec z dokazom, mejniki", () => {
  it("napis, ki pred dejanjem izgine in se po njem vrne, ni nov: steje najvec, kar je bilo v oknu pred dejanjem", async () => {
    const napis = (id: string) => ({ id, vloga: "label", ime: "Obvestilo", obseg: null, polje: false }), dva: Drevo = { ...DREVO, elementi: [...DREVO.elementi, napis("x"), napis("y")] };
    let n = 0;
    const p = zanka(["[[korak: poglej vse]]", KLIK, "[[korak: konec 3 | Poslano.]]"], { drevo: () => (++n === 2 ? { ...dva, elementi: dva.elementi.slice(0, 3) } : dva) });
    p.z.ukaz("Pošlji", true);
    await p.odgovori("dovoli");
    await p.z.tek;
    assert.equal(p.izvedeno.length, 1);
    assert.match(p.z.stanje().izid, /»Obvestilo«, ki je bil v oknu že pred njenim dejanjem/);
  });
  it("konec brez elementa ali z izmisljenim elementom ni »koncano«", async () => {
    for (const k of ["[[korak: konec | Poslano.]]", "[[korak: konec 0 | Ne gre.]]", "[[korak: konec 99 | Poslano.]]"]) {
      const p = zanka([k]);
      p.z.ukaz("Pošlji", true);
      await p.z.tek;
      assert.equal(p.z.stanje().faza, "ustavljeno", k);
      assert.match(p.z.stanje().izid, /^Naloge nisem končala: na zaslonu nimam dokaza.* Moj povzetek: »(?:Poslano|Ne gre)\.«/);
      assert.equal(p.sporocila.length, 2, "model dobi eno priloznost za dokaz");
      assert.equal(p.z.stanjeZaMcp().izid, "Model pravi, da je končal, a dokaza na zaslonu ni.");
    }
    const p = zanka([KLIK, KONEC]);
    p.z.ukaz("Pošlji", true);
    await p.odgovori("dovoli");
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "koncano");
    assert.equal(p.z.stanje().izid, "Poslano. Na zaslonu zdaj piše: »Stanje 1«.", "lastnik vidi dokaz");
    assert.match(p.z.stanje().potek.at(-1)!, /dokaz konca: .*Stanje 1/);
  });
  it("poslano -> izvedeno -> potrjeno; brez spremembe okna ostane izvedeno; negotovo in ni uspelo", async () => {
    for (const [izid, spremeni, pred] of [
      [{ ok: true, opis: "" }, true, "potrjeno"], [{ ok: true, opis: "" }, false, "izvedeno"],
      [{ ok: false, negotov: true, opis: "" }, true, "negotovo"], [{ ok: false, opis: "" }, true, "ni_uspelo"],
    ] as const) {
      let n = 0, med = "";
      const p = zanka([KLIK, "[[korak: cakam | x]]"], {
        drevo: () => ({ ...DREVO, elementi: [...DREVO.elementi, { id: "n", vloga: "label", ime: spremeni && n ? "Poslano" : "", obseg: null, polje: false }] }),
        izvedi: async () => (n++, med = p.z.stanje().mejnik, izid),
      });
      p.z.ukaz("Pošlji", true);
      assert.equal(p.z.stanje().mejnik, "");
      await p.odgovori("dovoli");
      await p.vprasanje("caka_tebe");
      assert.deepEqual([med, p.z.stanje().mejnik], ["poslano", pred]);
      p.z.ustavi();
      await p.z.tek;
    }
  });
  it("orkestrator: dokaz mora biti iz izida orodja", () => {
    assert.equal(dokazIzOrodij("Sporočilo je poslano.", "Sporočilo je poslano.", ["dostavljeno, id msg-20431"]), false);
    assert.equal(dokazIzOrodij("Sporočilo je poslano.", "Sporočilo je poslano (msg-20431).", ["dostavljeno, id msg-20431"]), true);
    assert.equal(dokazIzOrodij("3 testi uspesni", "vse ok", ["3 testi uspesni"]), true);
    assert.equal(dokazIzOrodij("ok", "ok", ["ok"]), false);
  });
});

describe("N7 v zanki: korak »datoteka«", () => {
  const PREDLOG: PredlogDatoteke = { pot: "/dom/ana/racun.pdf", obseg: "branje", mapa: false, datotek: 1, bajtov: 2048, izpuscenih: 0, prevelikih: 0, odtis: "o" };
  function datoteke(p: Partial<PredlogDatoteke> = {}, spori: string[] = []) {
    const s = { dovoljeno: [] as PredlogDatoteke[], potrjeni: [] as string[], koncano: 0 };
    const d: NonNullable<OdvisnostiZanke["datoteke"]> = {
      predlog: async (pot, obseg) => ({ ...PREDLOG, pot, obseg, ...p }),
      dovoli: async (x) => (s.dovoljeno.push(x), { pot: `/pesk/${path.basename(x.pot)}` }),
      shrani: async (x = []) => (s.potrjeni.push(...x.map((y) => y.pot)), { shranjene: x.map((y) => y.pot), spori: x.length ? [] : spori.map((pot) => ({ pot, zdaj: "h" })), napake: [], izbrisane: [] }),
      koncaj: async () => (s.koncano++, ""),
    };
    return { s, d };
  }
  const korak = (obseg = "branje", pot = PREDLOG.pot) => `[[korak: datoteka ${obseg} | ${pot}]]`;

  it("vprasa enkrat, z natancno potjo in obsegom; model dobi pot v peskovniku samo med oznakama", async () => {
    for (const [obseg, re] of [["branje", /samo branje/], ["spreminjanje", /tudi spreminjanje/]] as const) {
      const { s, d } = datoteke();
      const p = zanka([korak(obseg), "[[korak: konec 1 | Prebrano.]]"], { datoteke: d });
      p.z.ukaz("Povej, kaj je na računu", true);
      const v = await p.vprasanje();
      assert.ok(v.opis.includes(PREDLOG.pot));
      assert.match(v.opis, re);
      assert.equal(s.dovoljeno.length, 0);
      await p.odgovori("dovoli");
      await p.z.tek;
      assert.equal(s.dovoljeno.length, 1);
      const [nase, tuje] = p.sporocila[1]!.split("<<<");
      assert.match(tuje!, /pot za program: \/pesk\/racun\.pdf/);
      assert.doesNotMatch(nase!, /pesk/);
      assert.equal(p.z.stanje().faza, "koncano");
      assert.equal(s.koncano, 1, "dovoljenje ugasne z nalogo");
    }
  });
  it("zavrnjena pot: ne dobi je in ne vprasa znova", async () => {
    const { s, d } = datoteke();
    const p = zanka([korak(), korak(), "[[korak: konec 1 | Brez računa.]]"], { datoteke: d });
    p.z.ukaz("Povej, kaj je na računu", true);
    await p.odgovori("zavrni");
    await p.z.tek;
    assert.equal(s.dovoljeno.length, 0);
    assert.equal(p.z.stanje().faza, "koncano");
  });
  it("brez vprasanja samo datoteka, ki jo je lastnik sam zapisal v cilj, in samo za branje", async () => {
    for (const [cilj, k, p0, brez] of [
      [`Priloži ${PREDLOG.pot}.`, korak(), {}, true],
      [`Priloži »${PREDLOG.pot}«`, korak(), {}, true],
      [`Priloži ${PREDLOG.pot}`, korak("spreminjanje"), {}, false],
      [`Priloži ${PREDLOG.pot}`, korak("branje", "/dom/ana"), { mapa: true }, false],
      [`Priloži ${PREDLOG.pot}.bak`, korak(), {}, false],
      [`Priloži ${PREDLOG.pot}`, korak(), { pot: "/dom/ana/drugam.txt" }, false],
    ] as const) {
      const { s, d } = datoteke(p0);
      const p = zanka([k, KONEC], { datoteke: d });
      p.z.ukaz(cilj, true);
      await dokler(() => ["caka_potrditev", "ustavljeno"].includes(p.z.stanje().faza), cilj);
      assert.equal(p.z.stanje().faza === "ustavljeno" && s.dovoljeno.length === 1, brez, `${cilj} ${k}`);
      p.z.ustavi();
      await p.z.tek;
    }
    assert.equal(vCilju("glej /a/bc", "/a/b"), false);
  });
  it("ob koncu gredo spremembe v izvirnik; spor odloci lastnik; ob »Ustavi« se izvirnika ne dotakne", async () => {
    for (const v of ["dovoli", "zavrni"] as const) {
      const { s, d } = datoteke({}, ["/dom/ana/b.txt"]);
      const p = zanka([KLIK, KONEC], { datoteke: d });
      p.z.ukaz("Uredi", true);
      await p.odgovori("dovoli");
      await dokler(() => /b\.txt.*medtem spremenil/.test(p.z.stanje().opis), "spor");
      await p.odgovori(v);
      await p.z.tek;
      assert.deepEqual(s.potrjeni, v === "dovoli" ? ["/dom/ana/b.txt"] : []);
      assert.equal(p.z.stanje().faza, "koncano");
    }
    const { s, d } = datoteke();
    let shranjeno = 0;
    const p = zanka([KLIK], { datoteke: { ...d, shrani: async () => (shranjeno++, { shranjene: [], spori: [], napake: [], izbrisane: [] }), koncaj: async () => (s.koncano++, "Spremembe so v mapi /podatki/neshranjeno/1.") } });
    p.z.ukaz("Uredi", true);
    await p.vprasanje();
    p.z.ustavi();
    await dokler(() => /neshranjeno\/1/.test(p.z.stanje().izid), "lastnik izve, kje so spremembe");
    assert.deepEqual([shranjeno, s.koncano], [0, 1]);
  });
  it("angleski lastnik dobi anglesko vprasanje", async () => {
    const p = zanka([korak()], { datoteke: datoteke().d, nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: {}, jezik: "en" }) });
    p.z.ukaz("Attach", true);
    assert.match((await p.vprasanje()).opis, /needs the file .*read only/);
    p.z.ustavi();
    await p.z.tek;
  });
  it("razberiKorak: obseg je obvezen", () => {
    assert.equal(razberiKorak("[[korak: datoteka | /a]]"), null);
    assert.equal(razberiKorak("[[korak: datoteka vse | /a]]"), null);
    assert.equal(oceniKorak({ vrsta: "datoteka", obseg: "branje", pot: "/a" }, DREVO, "ozadje").vrsta, "potrdi");
  });
});

// lastnik: najvec 2 potrditvi na nalogo; odpiranje dokumenta prek »datoteka« in programovih oken jih je rabilo 5
describe("dokument z ENIM vprasanjem: korak »odpri branje|spreminjanje | pot«", () => {
  const POT = "/dom/ana/dopis.odt", PRAZEN: Drevo = { okno: "", kljuc: "", elementi: [] };
  const dopis = (besedilo = "Novak pride v torek."): Drevo => ({ okno: "dopis.odt — LibreOffice Writer", kljuc: "7", elementi: [
    { id: "o", vloga: "frame", ime: "dopis.odt — LibreOffice Writer", obseg: [0, 0, 800, 600], polje: false },
    { id: "p", vloga: "paragraph", ime: "", obseg: [10, 10, 400, 20], polje: true, vsebina: besedilo, besedilo, znakov: besedilo.length },
  ], fokus: { id: "p", vloga: "paragraph", ime: "", polje: true, vsebina: besedilo } });
  const korak = (obseg = "spreminjanje", pot = POT) => `[[korak: odpri ${obseg} | ${pot}]]`;
  const WRITER = { id: "libreoffice-writer", ime: "LibreOffice Writer", vnos: "[Desktop Entry]" };
  type Datoteke = NonNullable<OdvisnostiZanke["datoteke"]>;
  /** Prazen Linin zaslon, dokler ga `odpri` ne odpre; `s` = kar je zanka naredila. */
  function pisarna(odgovori: string[], o: { cilj?: string; predlog?: Partial<PredlogDatoteke>; napaka?: string; program?: Datoteke["program"]; dovoli?: Datoteke["dovoli"]; odpri?: Datoteke["odpri"]; prej?: Drevo; prazenPoOdprtju?: number; jezik?: "sl" | "en"; nastavitve?: OdvisnostiZanke["nastavitve"]; zapisKoraka?: OdvisnostiZanke["zapisKoraka"] } = {}) {
    const s = { dovoljeno: [] as string[], odprto: [] as string[][], shranjeno: 0, vprasanja: [] as string[], premorov: 0 };
    let d = o.prej ?? PRAZEN, prazen = 0;
    const z: ReturnType<typeof zanka> = zanka(odgovori, {
      drevo: () => (prazen-- > 0 ? PRAZEN : d),
      premor: async () => void s.premorov++,
      ...(o.zapisKoraka ? { zapisKoraka: o.zapisKoraka } : {}),
      nastavitve: o.nastavitve ?? (async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: {}, jezik: o.jezik })),
      izvedi: async (k) => (z.izvedeno.push(k), k.vrsta === "vnesi" && (d = dopis(k.staro ? "Novak pride v torek.".replace(k.staro, k.besedilo) : k.besedilo)), { ok: true, opis: "ok" }),
      datoteke: {
        predlog: async (pot, obseg) => (o.napaka ? { napaka: o.napaka as "prepovedana" } : { pot, obseg, mapa: false, datotek: 1, bajtov: 2048, izpuscenih: 0, prevelikih: 0, odtis: "o", ...o.predlog }),
        program: o.program ?? (async () => WRITER),
        dovoli: o.dovoli ?? (async (x) => (s.dovoljeno.push(x.pot), { pot: "/pesk/1/dopis.odt" })),
        odpri: async (id, pot, signal) => {
          s.odprto.push([id, pot]);
          const r = o.odpri ? await o.odpri(id, pot, signal) : { ok: true };
          if (r.ok && !r.brezOkna) [d, prazen] = [dopis(), o.prazenPoOdprtju ?? 0];
          return r;
        },
        shrani: async () => (s.shranjeno++, { shranjene: [], spori: [], napake: [], izbrisane: [] }),
        koncaj: async () => "",
      },
    });
    z.z.ukaz(o.cilj ?? `V dopisu ${POT} popravi Novak v Kovač in shrani`, true);
    return { ...z, s };
  }
  /** Odgovori na vsa vprasanja do konca naloge in jih zapise. */
  async function doKonca(p: ReturnType<typeof pisarna>, odgovor: "dovoli" | "zavrni" = "dovoli") {
    for (let prej = ""; ; ) {
      await dokler(() => ["koncano", "ustavljeno"].includes(p.z.stanje().faza) || (p.z.stanje().zeton && p.z.stanje().zeton !== prej), "vprasanje ali konec");
      const x = p.z.stanje();
      if (!x.zeton) break;
      p.s.vprasanja.push(x.vprasanje!.besedilo);
      p.z.odgovor(odgovor, (prej = x.zeton));
    }
    await p.z.tek;
    return p.z.stanje();
  }
  const KONEC1 = "[[korak: konec 2 | Prebrano.]]";

  it("eno vprasanje pove celo pot, obseg in ime programa; po »Dovoli« je dokument odprt brez drugega vprasanja (sl in en)", async () => {
    for (const [jezik, obseg, vprasanje] of [
      ["sl", "branje", `Odprem datoteko »${POT}« (2 KB) v programu »LibreOffice Writer« na svojem zaslonu? Obseg: samo branje. Velja za to nalogo.`],
      ["sl", "spreminjanje", `Odprem datoteko »${POT}« (2 KB) v programu »LibreOffice Writer« na svojem zaslonu? Obseg: tudi spreminjanje (Lina spremembe ob koncu zapiše v izvirnik, prejšnjo različico ohrani). Velja za to nalogo.`],
      ["en", "branje", `Shall I open the file "${POT}" (2 KB) in the program "LibreOffice Writer" on my screen? Scope: read only. Valid for this task.`],
      ["en", "spreminjanje", `Shall I open the file "${POT}" (2 KB) in the program "LibreOffice Writer" on my screen? Scope: also changes (at the end Lina writes them to the original and keeps the previous version). Valid for this task.`],
    ] as const) {
      // pot je lastnik sam zapisal v cilj: tudi takrat vprasa, ker potrdi program
      const p = pisarna([korak(obseg), KONEC1], { jezik, cilj: `Povej, kdaj pride Novak: ${POT}` });
      assert.equal((await p.vprasanje()).mejnik, "");
      assert.deepEqual([p.s.dovoljeno, p.s.odprto], [[], []], "pred odgovorom ni nicesar");
      const x = await doKonca(p);
      assert.deepEqual([p.s.vprasanja, p.s.dovoljeno, p.s.odprto], [[vprasanje], [POT], [["libreoffice-writer", "/pesk/1/dopis.odt"]]]);
      assert.equal(x.faza, "koncano", x.izid);
      const [nase] = p.sporocila[1]!.split("<<<");
      assert.match(nase!, obseg === "branje" ? /Izid zadnjega koraka: datoteka je odprta v privzetem programu \(samo branje\)\./ : /datoteka je odprta v privzetem programu \(tudi spreminjanje; shrani na isto mesto\)\./);
      assert.doesNotMatch(nase!, /pesk/);
    }
  });
  it("cela naloga od praznega zaslona: odpri, vnos in Ctrl+S so tri potrditve; dokaz je spremenjen odstavek", async () => {
    const p = pisarna([korak(), "[[korak: popravi 2 | Novak => Kovač]]", "[[korak: tipka Ctrl+S]]", "[[korak: konec 2 | Popravljeno.]]"]);
    const x = await doKonca(p);
    assert.equal(x.faza, "koncano", x.izid);
    assert.deepEqual([p.s.vprasanja.length, p.s.odprto.length, p.s.shranjeno, p.izvedeno.map((k) => k.vrsta)], [3, 1, 1, ["vnesi", "tipka"]]);
  });
  it("odprtje samo ne dokazuje spremembe; cilj »odpri <pot>« pa z njim je izpolnjen", async () => {
    for (const [cilj, faza] of [
      [`V dopisu ${POT} popravi Novak v Kovač in shrani`, "ustavljeno"],
      [`Odpri ${POT}`, "koncano"],
      [`Prosim, odpri mi dokument »${POT}« na svojem zaslonu.`, "koncano"],
      [`open the file ${POT} please`, "koncano"],
      [`Odpri ${POT} in prevedi v angleščino`, "ustavljeno"],
      [`Odpri ${POT}, zlektoriraj`, "ustavljeno"],
      [`Odpri ${POT} in povej, kdaj pride Novak`, "koncano"],
      [`Odpri ${POT} in povej, kdaj pride Novak, nato pošlji Ani`, "ustavljeno"],
      ["Povej, kdaj pride Novak", "koncano"],
    ] as const) {
      const p = pisarna([korak("branje"), KONEC1], { cilj });
      const x = await doKonca(p);
      assert.equal(x.faza, faza, `${cilj}: ${x.izid}`);
      assert.equal(p.s.shranjeno, faza === "koncano" ? 1 : 0);
      if (faza === "ustavljeno") assert.match(x.izid, /^Dokument sem samo odprla, .*Moj povzetek: »Prebrano\.«/, "ne trdi, da ni naredila nicesar");
    }
    // dopolnilo po odprtju: cilj ni vec samo odpiranje
    const r: ReturnType<typeof pisarna> = pisarna([korak(), KONEC1, KONEC1, "[[korak: konec 0 | x]]"], { cilj: `Odpri ${POT}`, odpri: async () => (setTimeout(() => r.z.dopolni("in popravi Novak v Kovač")), new Promise((x) => setTimeout(() => x({ ok: true }), 20))) });
    assert.equal((await doKonca(r)).faza, "ustavljeno", r.z.stanje().izid);
    // tudi po dejanju v drugem oknu: vsebina dokumenta je nova na zaslonu, naredila pa je ni Lina
    const p = pisarna([KLIK, korak(), KONEC1], { prej: DREVO });
    const x = await doKonca(p);
    assert.deepEqual([x.faza, p.izvedeno.length, p.s.odprto.length, p.s.shranjeno], ["ustavljeno", 1, 1, 0], x.izid);
    // niti lastnikov »Naredil sem« za korak pred odprtjem
    const q = pisarna(["[[korak: konec 1 | x]]", "[[korak: konec 1 | x]]", korak(), KONEC1], { prej: DREVO, zapisKoraka: { beri: async () => "Kliknem Pošlji", zapisi: async () => undefined } });
    await q.odgovori("naredil_sem", "caka_tebe");
    assert.equal((await doKonca(q)).faza, "ustavljeno", q.z.stanje().izid);
    assert.equal(q.s.odprto.length, 1);
  });
  it("drug dokument, kot ga narocilo imenuje, ni dokaz, tudi ce ga lastnik potrdi (sl in en)", async () => {
    const DRUG = "/dom/ana/drugo.odt";
    for (const [cilj, pot, faza] of [
      [`Odpri ${POT}`, DRUG, "ustavljeno"],
      [`Odpri ${POT}`, POT, "koncano"],
      [`Povej, kdaj pride Novak: ${POT}`, DRUG, "ustavljeno"],
      [`Povej, kdaj pride Novak: ${POT}`, POT, "koncano"],
      [`Odpri ${POT} in povej, kdaj pride Novak`, DRUG, "ustavljeno"],
      ["Odpri dopis.odt", POT, "koncano"],
      ["Odpri dopis", POT, "koncano"],
      ["Odpri dopis.odt", DRUG, "ustavljeno"],
      ["Odpri dopis", DRUG, "ustavljeno"],
      ["Povej, kdaj pride Novak v dopis.odt", DRUG, "ustavljeno"],
      [`Odpri /dom/bor/dopis.odt`, POT, "ustavljeno"],
      [`Odpri ${POT}.bak`, POT, "ustavljeno"],
      ["Odpri ~/dopis.odt", "~/dopis.odt", "koncano"],
      ["Odpri ~/dopis.odt", "~/drugo.odt", "ustavljeno"],
      // mapa v narocilu imenuje vse, kar je v njej
      ["Povej, kdaj pride Novak, dopis je v mapi /dom/ana", POT, "koncano"],
      ["Povej, kdaj pride Novak, dopis je v ~/Dokumenti/.", "~/Dokumenti/drugo.odt", "koncano"],
      ["Povej, kdaj pride Novak, spis je v mapi /dom/bor", POT, "ustavljeno"],
      ["Povej, kdaj pride Novak, spis je v mapi /dom/an", POT, "ustavljeno"],
      // narocilo ne imenuje nobene datoteke: lastnik jo je dolocil z odgovorom na vprasanje s celo potjo
      ["Povej, kdaj pride Novak", DRUG, "koncano"],
    ] as const) for (const jezik of ["sl", "en"] as const) {
      const p = pisarna([korak("branje", pot), KONEC1], { cilj, jezik, predlog: { pot: pot.replace("~", "/dom/ana") } });
      const x = await doKonca(p);
      assert.deepEqual([x.faza, p.s.odprto.length, p.s.vprasanja.length], [faza, 1, 1], `${cilj} -> ${pot}: ${x.izid}`);
      if (faza === "ustavljeno") assert.match(x.izid, jezik === "sl" ? /^Odprla sem ».+\.odt(?:\.bak)?«, v naročilu pa te datoteke ni/ : /^I opened ".+\.odt(?:\.bak)?", but your request does not name this file/);
    }
    // pot modela je povezava na naroceno datoteko
    const b = pisarna([korak("branje", "/dom/ana/bliznjica.odt"), KONEC1], { cilj: `Povej, kdaj pride Novak: ${POT}`, predlog: { pot: POT } });
    assert.equal((await doKonca(b)).faza, "koncano", b.z.stanje().izid);
    // dopolnilo z drugo potjo: velja tudi ta
    const p = pisarna(["[[korak: cakam | Kateri dopis?]]", korak("branje", DRUG), KONEC1], { cilj: `Odpri ${POT}` });
    await p.vprasanje("caka_tebe");
    p.z.dopolni(`Odpri ${DRUG}`);
    assert.equal((await doKonca(p)).faza, "koncano", p.z.stanje().izid);
  });
  it("nov cilj ne deduje odprtega dokumenta", async () => {
    const p = pisarna([korak(), "[[korak: cakam | x]]", KONEC1]);
    await p.odgovori("dovoli");
    await p.vprasanje("caka_tebe");
    p.z.ukaz("Odpri dokument", true);
    const x = await doKonca(p);
    assert.equal(x.faza, "ustavljeno", x.izid);
    assert.match(x.izid, /^Nisem izvedla nobenega dejanja/);
  });
  it("pot manjka v cilju: model zanjo vprasa, lastnik jo doda in nato potrdi samo se odpiranje", async () => {
    const p = pisarna(["[[korak: cakam | Napiši celo pot dopisa.]]", korak(), "[[korak: konec 0 | x]]"], { cilj: "V dopisu popravi Novak v Kovač in shrani" });
    assert.match((await p.vprasanje("caka_tebe")).vprasanje!.besedilo, /Napiši celo pot dopisa/);
    p.z.dopolni(POT);
    await p.odgovori("dovoli", "caka_potrditev");
    await p.z.tek;
    assert.deepEqual(p.s.odprto, [["libreoffice-writer", "/pesk/1/dopis.odt"]]);
  });
  it("»Zavrni«: nic ne nastane, program se ne zazene in o isti poti ne vprasa znova", async () => {
    const p = pisarna([korak()], {});
    const x = await doKonca(p, "zavrni");
    assert.deepEqual([p.s.vprasanja.length, p.s.dovoljeno, p.s.odprto, p.sporocila.length], [1, [], [], 1]);
    assert.equal(x.izid, `Zavrnil si korak: odpri datoteko »${POT}«.`);
    // ob odprtem programu naloga lahko tece naprej brez dokumenta
    const q = pisarna([korak(), korak(), korak("spreminjanje"), "[[korak: konec 1 | Brez dopisa.]]"], { prej: DREVO, cilj: "Povej, kaj piše v oknu" });
    await doKonca(q, "zavrni");
    assert.deepEqual([q.s.vprasanja.length, q.s.dovoljeno, q.s.odprto], [1, [], []]);
    assert.match(q.sporocila[2]!, /lastnik je to pot v tej nalogi že zavrnil/);
  });
  it("prepovedana pot, mapa, skripta ali vrsta brez programa: razlog brez vprasanja, program se ne zazene", async () => {
    for (const [o, re] of [
      [{ napaka: "prepovedana" }, /te poti Lina programom nikoli ne da/],
      [{ napaka: "vrsta" }, /ni navadna datoteka/],
      [{ predlog: { mapa: true } }, /to je mapa/],
      [{ program: async () => ({ razlog: "te vrste datoteke Lina ne odpira" }) }, /te vrste datoteke Lina ne odpira/],
      [{ program: async () => Promise.reject(new Error("x")) }, /seznama programov ni mogoče prebrati/],
    ] as const) {
      const p = pisarna([korak()], o as object);
      const x = await doKonca(p);
      assert.deepEqual([p.s.vprasanja, p.s.dovoljeno, p.s.odprto, p.sporocila.length], [[], [], [], 3], String(re));
      assert.match(p.sporocila[1]!, re);
      assert.match(p.sporocila[1]!, /datoteke ni mogoče odpreti \(/);
      assert.match(x.izid, re, "lastnik izve razlog");
      const q = pisarna([korak(), "[[korak: konec 0 | ne gre]]"], { ...o as object, jezik: "en" });
      assert.match((await doKonca(q)).izid, /^I did not open the document: .+\.$/, "tudi, ko model konca sam");
    }
  });
  it("datoteka ali privzeti program, ki se po vprasanju spremeni: ne odpre in pove", async () => {
    const a = pisarna([korak(), "[[korak: konec 0 | x]]"], { dovoli: async () => ({ napaka: "spremenjena" }) });
    await doKonca(a);
    assert.deepEqual([a.s.vprasanja.length, a.s.odprto], [1, []]);
    assert.match(a.sporocila[1]!, /se je po potrditvi spremenila/);
    for (const drugi of [{ ...WRITER, vnos: "[Desktop Entry]\nExec=drugo" }, { ...WRITER, id: "drug" }, { razlog: "ni programa" }]) {
      let n = 0;
      const p = pisarna([korak(), "[[korak: konec 0 | x]]"], { program: async () => (n++ ? drugi : WRITER) });
      await doKonca(p);
      assert.deepEqual([p.s.vprasanja.length, p.s.dovoljeno, p.s.odprto], [1, [], []], "niti kopije ni");
      assert.match(p.sporocila[1]!, /privzeti program za to vrsto datoteke se je po vprašanju spremenil/);
    }
  });
  it("okna ni ali se program ne zazene: datoteka ostane na voljo, lastnik izve, vprasanja se ne ponavljajo", async () => {
    for (const [odpri, razlog, konec] of [
      [async () => ({ ok: true, brezOkna: true as const }), "", /^Program »LibreOffice Writer« na mojem zaslonu ni pokazal okna\. V dokumentu zato nisem mogla delati\./],
      [async () => ({ ok: false, razlog: "Manjka program gtk-launch." }), "Manjka program gtk-launch.", /^Manjka program gtk-launch\. V dokumentu zato/],
      [async () => Promise.reject(new Error("x")), "", /^Program »LibreOffice Writer« na mojem zaslonu ni pokazal okna\./],
    ] as const) {
      const p = pisarna([korak(), korak(), "[[korak: konec 0 | x]]"], { odpri });
      const x = await doKonca(p);
      assert.equal(p.s.vprasanja.length, 1);
      const [nase, tuje] = p.sporocila[1]!.split("<<<");
      assert.ok(nase!.includes(`privzeti program ni pokazal okna${razlog && ` (${razlog})`}; datoteka je na voljo (tudi spreminjanje; shrani na isto mesto); pot za program je med oznakama.`), nase);
      assert.match(tuje!, /pot za program: \/pesk\/1\/dopis\.odt/);
      assert.doesNotMatch(nase!, /pesk/);
      assert.equal(p.s.premorov, 6, "na pozno okno pocaka kot na zacetku");
      assert.match(p.sporocila[2]!, /privzeti program v tej nalogi ni pokazal okna/);
      assert.match(x.izid, konec);
      assert.equal(x.zadnje, `odpri datoteko »${POT}« (okna ni)`);
    }
  });
  it("okno se med odpiranjem za hip umakne: pocaka nanj, modela ne vprasa ob praznem zaslonu", async () => {
    const p = pisarna([korak("branje"), KONEC1], { cilj: "Povej, kdaj pride Novak", prazenPoOdprtju: 3 });
    const x = await doKonca(p);
    assert.equal(x.faza, "koncano", x.izid);
    assert.deepEqual([p.s.vprasanja.length, p.s.premorov], [1, 6]);
    assert.doesNotMatch(p.sporocila[1]!, /ni odprtega okna/);
  });
  it("»Ustavi« ali nova smer med iskanjem programa ali pripravo kopije: programa ne zazene", async () => {
    // 1 in 2 = iskanje programa pred vprasanjem in po njem, 3 = priprava kopije
    for (const kaj of ["ustavi", "dopolni"] as const) for (const kdaj of [1, 2, 3]) {
      let n = 0;
      const zmoti = () => {
        if (++n !== kdaj) return;
        if (kaj === "ustavi") p.z.ustavi();
        else p.z.dopolni("samo preberi");
      };
      const p: ReturnType<typeof pisarna> = pisarna([korak(), "[[korak: cakam | x]]"], { program: async () => (zmoti(), WRITER), dovoli: async () => (zmoti(), { pot: "/pesk/1/dopis.odt" }) });
      if (kdaj > 1) await p.odgovori("dovoli");
      if (kaj === "dopolni") {
        await p.vprasanje("caka_tebe");
        p.z.ustavi();
      }
      await p.z.tek;
      assert.deepEqual([n, p.s.odprto], [kdaj, []], `${kaj} ${kdaj}`);
    }
    // med zagonom: ustavljena naloga stanja ne spreminja vec
    const u: ReturnType<typeof pisarna> = pisarna([korak()], { odpri: async () => (u.z.ustavi(), { ok: true }) });
    assert.deepEqual([(await doKonca(u)).zadnje, u.s.odprto.length], ["", 1]);
    // stikalo ali »Ustavi vse« po odgovoru
    let n = 0;
    const p = pisarna([korak()], { nastavitve: async () => ({ dovoljeno: n++ > 4 ? "Lastnik je ustavil vse." : null, nacin: "ozadje", hitrost: "hitro", programi: {} }) });
    await dokler(() => p.z.stanje().zeton);
    n = 9;
    const x = await doKonca(p);
    assert.deepEqual([x.izid, p.s.dovoljeno, p.s.odprto], ["Lastnik je ustavil vse.", [], []]);
  });
  it("prazen zaslon: model izbere dokument (kaj storiti, pise pred oznakama); brez dokumenta je konec jasen", async () => {
    const p = pisarna(["[[korak: konec 0 | ni okna]]"], { cilj: "Klikni Pošlji" });
    const x = await doKonca(p);
    assert.match(p.sporocila[0]!.split("<<<")[0]!, /Na tvojem zaslonu ni odprtega okna/);
    assert.match(x.izid, /^Na mojem zaslonu ni odprto nobeno okno/);
    const q = pisarna(["[[korak: konec 0 | x]]"], { prej: DREVO });
    await doKonca(q);
    assert.doesNotMatch(q.sporocila[0]!, /ni odprtega okna/);
  });
  it("razberiKorak: obseg je obvezen, posta in koledar ostaneta", () => {
    assert.deepEqual(razberiKorak(korak("branje", "~/a | b.odt")), { vrsta: "datoteka", obseg: "branje", pot: "~/a | b.odt", odpri: true });
    assert.deepEqual(razberiKorak(korak()), { vrsta: "datoteka", obseg: "spreminjanje", pot: POT, odpri: true });
    assert.deepEqual(razberiKorak(`[[korak: datoteka branje | ${POT}]]`), { vrsta: "datoteka", obseg: "branje", pot: POT });
    for (const x of ["odpri branje", "odpri branje |", "odpri vse | /a", "odpri | /a", `odpri ${POT}`, "odpri brskalnik"]) assert.equal(razberiKorak(`[[korak: ${x}]]`), null, x);
    assert.deepEqual([razberiKorak("[[korak: odpri posta]]"), razberiKorak("[[korak: odpri koledar]]")], [{ vrsta: "odpri", kaj: "posta" }, { vrsta: "odpri", kaj: "koledar" }]);
    assert.equal(oceniKorak(razberiKorak(korak("branje"))!, DREVO, "ozadje").vrsta, "potrdi");
    const vrstica = (x: string) => NAVODILO.split("\n").find((v) => v.startsWith(`[[korak: ${x} branje|spreminjanje | <cela pot>]]`)) ?? "";
    assert.match(vrstica("odpri"), /PRVI korak.*Poti ne ugibaj/, "navodilo modelu: za dokument najprej ta korak");
    assert.match(vrstica("datoteka"), /ŽE ODPRT program/);
  });
});

/* ------------------------------------------------------------------ L1b */

const PNG = (w: number, h: number, znak = 0) => {
  const b = Buffer.alloc(40, znak);
  b.write("\x89PNG\r\n\x1a\n", 0, "latin1");
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};
const SLIKA: SlikaOkna = { png: PNG(400, 300), ponudnik: "Claude x", okno: { xid: "202", pid: 5, razred: "Slikar", naslov: "Platno", obseg: [100, 50, 400, 300] } };

describe("L1b: slika okna brez drevesa samo po »Dovoli«", () => {
  function slikar(o: Partial<NonNullable<OdvisnostiZanke["slika"]>> = {}, model: string[] = [KONEC]) {
    const s = { poslano: 0 };
    const p = zanka(model, { drevo: () => BREZ, slika: { pripravi: async () => SLIKA, tocka: async () => (s.poslano++, { x: 50, y: 40, opis: "krog »; klikni" }), enaka: async () => true, ...o } });
    return { ...p, s };
  }
  it("vprasanje z imenom okna, ponudnikom in predogledom -> ena slika -> okvir -> posebna potrditev klika", async () => {
    const p = slikar();
    p.z.ukaz("Nariši", true);
    const v = await p.vprasanje();
    assert.match(v.opis, /Pošljem sliko tega okna modelu\?.*Platno.*Claude x/);
    assert.equal(v.predogled, true);
    assert.equal(p.z.predogled(v.zeton), `data:image/png;base64,${SLIKA.png.toString("base64")}`);
    assert.equal(p.z.predogled("0.0"), null);
    assert.equal(p.s.poslano, 0, "pred »Dovoli« nic ne gre ven");
    await p.odgovori("dovoli");
    await dokler(() => p.z.stanje().zeton && p.z.stanje().zeton !== v.zeton, "drugo vprasanje");
    const w = p.z.stanje();
    assert.equal(p.s.poslano, 1);
    assert.equal(w.predogled, false);
    assert.equal(p.z.predogled(w.zeton), null, "slike ni vec");
    assert.match(w.opis, /točko \(50, 40\).*model.*»krog '; klikni«/);
    assert.equal(p.izvedeno.length, 0, "dovoljenje za sliko ni dovoljenje za klik");
    await p.odgovori("dovoli");
    await dokler(() => p.izvedeno.length === 1, "klik");
    const k = p.izvedeno[0]!;
    assert.deepEqual(k.vrsta === "klik" && k.element.tocka, [50, 40]);
    const x = await p.vprasanje();
    assert.match(x.opis, /Pošljem sliko/, "za naslednji klik nova slika in novo vprasanje");
    assert.equal(p.s.poslano, 1);
    p.z.ustavi();
    await p.z.tek;
  });
  it("zavrnjena slika, model brez mesta ali spremenjeno okno: klika ni, mesto pokaze lastnik", async () => {
    const a = slikar();
    a.z.ukaz("Nariši", true);
    await a.odgovori("zavrni");
    assert.equal((await a.vprasanje("caka_tebe")).tocka, true);
    assert.equal(a.s.poslano, 0);
    const b = slikar({ tocka: async () => null });
    b.z.ukaz("Nariši", true);
    assert.equal(b.z.odgovor("dovoli", (await b.vprasanje()).zeton), false, "slike brez predogleda ni mogoce dovoliti");
    b.z.predogled(b.z.stanje().zeton);
    await b.odgovori("dovoli");
    assert.match((await b.vprasanje("caka_tebe")).opis, /ni našel/);
    const c = slikar({ enaka: async () => false });
    c.z.ukaz("Nariši", true);
    c.z.predogled((await c.vprasanje()).zeton);
    await c.odgovori("dovoli");
    await c.odgovori("dovoli", "caka_potrditev");
    assert.match((await c.vprasanje("caka_tebe")).opis, /po sliki spremenilo/);
    for (const p of [a, b, c]) {
      assert.equal(p.izvedeno.length, 0);
      p.z.ustavi();
      await p.z.tek;
    }
  });
  it("tocka modela zunaj okna ali druga oblika ne velja", () => {
    assert.deepEqual(razberiTocko("[[tocka: 500 | 1000 | gumb]]", 400, 300), { x: 200, y: 299, opis: "gumb" });
    for (const s of ["[[tocka: 1001 | 5 | x]]", "[[tocka: -1 | 5 | x]]", "[[tocka: ni | geslo]]", "500, 500", "[[tocka: 1 | 1 | a]] [[tocka: 2 | 2 | b]]"]) assert.equal(razberiTocko(s, 400, 300), null, s);
  });
  it("okna, za katera slike nikoli ne ponudi", () => {
    assert.equal(oknoZaSliko("Slikar", "Platno"), true);
    for (const [r, n] of [["Firefox", "Novice"], ["Chromium", "x"], ["Slikar", "Prijava"], ["Slikar", "Vnesite geslo"], ["KeePassXC", "baza"], ["Banka", "Moj račun"], ["Telegram", "Ana"], ["Thunderbird", "Prejeto"], ["safeer-os.scit", "Safeer Ščit"], ["Lina", "Lina"], ["Slikar", ""], ["", "Platno"], ["Program", "New Private Window"]]) assert.equal(oknoZaSliko(r!, n!), false, `${r}/${n}`);
  });

  async function pravi(o: { varnost?: unknown; razred?: string; zasebnoLokalno?: boolean; nad?: string; ponudnik?: string } = {}) {
    const root = await mkdtemp(path.join(KOREN, "s-"));
    if (o.zasebnoLokalno) writeFileSync(path.join(root, "izbira-mozganov.json"), "{pokvarjeno");
    const s = { naslov: "Platno", klici: [] as string[], poslano: [] as string[], znak: 0 };
    const izvedi = async (program: string, args: string[]) => {
      const ime = path.basename(program);
      const out = (b: string | Buffer) => ({ stdout: Buffer.from(b as string), stderr: Buffer.alloc(0) });
      s.klici.push(`${ime} ${args.slice(0, 3).join(" ")}`);
      if (ime === "xdotool") return out(args[0] === "getwindowname" ? s.naslov : args[0] === "getwindowpid" ? "5" : "");
      if (ime === "xprop") return out(`WM_CLASS(STRING) = "x", "${o.razred ?? "Slikar"}"`);
      if (ime === "xwininfo" && args[0] === "-root") return out(`\n  Root window id: 0x1\n     2 children:\n${o.nad ?? ""}     0x300 "okvir": ()  410x340+95+30  +95+30\n        1 child:\n        0xca "Platno": ("slikar" "Slikar")  400x300+5+20  +100+50\n`);
      if (ime === "xwininfo") return out("  Absolute upper-left X:  100\n  Absolute upper-left Y:  50\n  Width: 400\n  Height: 300\n  Map State: IsViewable\n");
      if (ime === "import") return out(PNG(400, 300, s.znak));
      if (ime === "python3") return out(JSON.stringify(o.varnost ?? { ok: false, koda: "brez_drevesa" }));
      throw new Error(ime);
    };
    const k = kontekstUpravljanja(root, { izvedi: izvedi as never, najdi: (i) => `/usr/bin/${i}`, okolje: { DISPLAY: ":47" }, windows: false, skripta: "/x/lina-atspi.py" });
    const odv = { mozgani: async () => ({ provider: o.ponudnik ?? "anthropic", model: "m" }), klic: async (v: { priponke?: readonly { podatki: string }[] }) => (s.poslano.push(v.priponke![0]!.podatki), { ok: true as const, text: "[[tocka: 500 | 500 | krog]]" }) };
    return { k, s, odv, root };
  }
  it("prava pot: ponudi samo ob natanko »brez drevesa«, brez pravila »zasebno samo lokalno« in brez okna nad njim", async () => {
    const dobro = await pravi();
    const z = await pripraviSliko(dobro.k, "202", dobro.odv);
    assert.ok(z);
    assert.match(z.ponudnik, /m$/);
    assert.equal(dobro.s.poslano.length, 0);
    const nad = '     0x400 "obvestilo": ("x" "X")  50x50+120+60  +120+60\n';
    for (const [kaj, o] of [
      ["geslo", { varnost: { ok: true, geslo: true, zasebno: false, prekinjeno: null } }], ["zasebno", { varnost: { ok: true, geslo: false, zasebno: true, prekinjeno: null } }],
      ["drevo je", { varnost: { ok: true, geslo: false, zasebno: false, prekinjeno: null } }], ["rok", { varnost: { ok: false, koda: "rok" } }], ["Safeer OS", { varnost: { ok: false, koda: "nedostopno_varno" } }],
      ["zasebno samo lokalno (pokvarjena nastavitev = da)", { zasebnoLokalno: true }], ["brskalnik", { razred: "Firefox" }], ["okno nad njim", { nad }], ["lokalni model brez slike", { ponudnik: "custom" }],
    ] as const) {
      const p = await pravi(o);
      assert.equal(await pripraviSliko(p.k, "202", p.odv), null, kaj);
      assert.equal(p.s.poslano.length, 0);
    }
  });
  it("modelu gre natanko predogledana slika, samo ponudniku iz vprasanja in samo, dokler je okno isto", async () => {
    const p = await pravi();
    const z = (await pripraviSliko(p.k, "202", p.odv))!;
    p.s.znak = 7; // okno zdaj kaze drugo; poslana je predogledana slika
    const sig = new AbortController().signal;
    assert.deepEqual(await vprasajZaTocko(p.k, z, "cilj", sig, p.odv), { x: 200, y: 150, opis: "krog" });
    assert.deepEqual(p.s.poslano, [z.png.toString("base64")]);
    assert.equal(await enakaSlika(p.k, z, 2, 1), false, "klik na staro sliko ne velja");
    p.s.znak = 0;
    assert.equal(await enakaSlika(p.k, z, 2, 1), true);
    assert.equal(await vprasajZaTocko(p.k, z, "cilj", sig, { ...p.odv, mozgani: async () => ({ provider: "openai", model: "m" }) }), null, "drug ponudnik");
    p.s.naslov = "Prijava";
    assert.equal(await vprasajZaTocko(p.k, z, "cilj", sig, p.odv), null, "drugo okno");
    assert.equal(p.s.poslano.length, 1);
    assert.doesNotMatch(p.s.klici.join("\n"), /import .*\.png$/m, "slika samo na stdout");
  });
});

/* ------------------------------------------------------------------ N1: orodja modela */

describe("N1: dejanje velja samo za posnetek, ki ga je model videl", () => {
  const NALOGA = "o-0123456789abcdef";
  async function okno(brezDrevesa = false) {
    const root = await mkdtemp(path.join(KOREN, "n-"));
    const s = { naslov: "Pismo", x: 100, polje: "ana", dejanja: [] as Record<string, unknown>[], kliki: 0, kaz: "0" };
    const vozlisca = () => [
      { id: "p", vloga: "entry", ime: "Prejemnik", stanje: ["urejljivo"], obseg: [10, 10, 200, 20], besedilo: s.polje },
      { id: "g", vloga: "push button", ime: "Pošlji", stanje: [], obseg: [10, 40, 60, 20], dejanja: ["click"] },
    ];
    const izvedi = async (program: string, args: string[]) => {
      const ime = path.basename(program);
      const out = (b: string) => ({ stdout: Buffer.from(b), stderr: Buffer.alloc(0) });
      if (ime === "xdotool") {
        if (args[0] === "getmouselocation") return out(`X=${s.kaz}\nY=60\nSCREEN=0\nWINDOW=101`);
        if (args[0] === "mousemove") s.kaz = args.at(-2)!;
        if (args[0] === "click") s.kliki++;
        return out(args[0] === "getactivewindow" ? "101" : args[0] === "getwindowname" ? s.naslov : args[0] === "getwindowpid" ? "555" : "");
      }
      if (ime === "xprop") return out('WM_CLASS(STRING) = "x", "Pisar"');
      if (ime === "xwininfo") return out(`  Absolute upper-left X:  ${s.x}\n  Absolute upper-left Y:  50\n  Width: 400\n  Height: 300\n`);
      if (ime === "loginctl") return out("no");
      if (args[2] === "pidi") return out(JSON.stringify({ ok: true, pidi: [555] }));
      if (args[2] === "okno") return out(JSON.stringify(brezDrevesa ? { ok: false, koda: "brez_drevesa" } : { ok: true, bus: ":1.5", okno: "/o/1" }));
      if (args[2] === "drevo") return out(JSON.stringify({ ok: true, vozlisca: vozlisca(), prekinjeno: null }));
      if (args[2] === "najdi") return out(JSON.stringify({ ok: true, element: vozlisca()[1] }));
      if (args[2] === "dejanje") return (s.dejanja.push(JSON.parse(args[3]!) as Record<string, unknown>), out(JSON.stringify({ ok: true, enako: true })));
      throw new Error(ime);
    };
    const t = orodjaUpravljanja(root, { izvedi: izvedi as never, najdi: (i) => `/usr/bin/${i}`, okolje: { DISPLAY: ":168" }, windows: false, zagonProcesa: async () => "7", skripta: "/x/lina-atspi.py" });
    const klici = async (ime: string, a: Record<string, unknown>) => {
      const r = await t.find((x) => x.definicija.ime === ime)!.izvedi({ namen: "preizkus", ...a }, { nalogaId: NALOGA, signal: AbortSignal.timeout(5000), potrjeno: true });
      return "ok" in r ? (r.ok ? r.rezultat : `NE ${r.napaka}`) : "?";
    };
    const oznaka = (b: string) => /Oznaka posnetka: ([0-9a-f]{8})/.exec(b)?.[1] ?? "";
    const dovoli = await klici("dovoli_okno_racunalnika", { okno: "101", aplikacija: "Pisar", naslov: "Pismo" });
    return { s, klici, oznaka, dovoli, klik: (posnetek: string) => klici("dejanje_v_oknu_racunalnika", { id: "g", vloga: "push button", ime: "Pošlji", dejanje: "klik", posnetek }), t };
  }
  it("shema zahteva oznako; pravi posnetek velja za eno dejanje in nosi pricakovani obseg", async () => {
    const o = await okno();
    for (const i of ["dejanje_v_oknu_racunalnika", "klik_v_oknu_racunalnika"]) assert.ok((o.t.find((x) => x.definicija.ime === i)!.definicija.parametri.required as string[]).includes("posnetek"));
    const p = o.oznaka(await o.klici("drevo_okna_racunalnika", {}));
    assert.match(await o.klik("00000000"), /^NE .*oznaka posnetka/);
    assert.match(await o.klik(p), /^NE/, "napacen poskus posnetek porabi");
    const q = o.oznaka(await o.klici("drevo_okna_racunalnika", {}));
    assert.match(await o.klik(q), /^Klik/);
    assert.deepEqual(o.s.dejanja[0]!.obseg, [10, 40, 60, 20]);
    assert.match(await o.klik(q), /^NE .*porabljena/, "isto dovoljenje ne velja dvakrat");
    assert.equal(o.s.dejanja.length, 1);
  });
  for (const [kaj, spremeni] of [
    ["premaknjeno okno", (s: { x: number }) => void (s.x = 140)], ["drug naslov", (s: { naslov: string }) => void (s.naslov = "Drugo")], ["zamenjan prejemnik", (s: { polje: string }) => void (s.polje = "bor")],
  ] as const) {
    it(`${kaj} po posnetku: dejanja ni`, async () => {
      const o = await okno();
      const p = o.oznaka(await o.klici("drevo_okna_racunalnika", {}));
      (spremeni as (s: unknown) => void)(o.s);
      assert.match(await o.klik(p), /^NE .*spremenil/);
      assert.equal(o.s.dejanja.length, 0);
    });
  }
  it("element, najden z najdi_v_oknu, velja; element, ki ga na posnetku ni, ne", async () => {
    const o = await okno();
    const p = o.oznaka(await o.klici("najdi_v_oknu_racunalnika", { ime: "Pošlji" }));
    assert.match(await o.klik(p), /^Klik/);
    const q = o.oznaka(await o.klici("najdi_v_oknu_racunalnika", { ime: "Pošlji" }));
    assert.match(await o.klici("dejanje_v_oknu_racunalnika", { id: "p", vloga: "entry", ime: "Prejemnik", dejanje: "vnesi", besedilo: "x", posnetek: q }), /^NE .*na posnetku ni/);
  });
  it("okno brez drevesa: oznaka iz dovoljenja, nova po vsakem kliku; premaknjeno okno zavrne klik", async () => {
    const o = await okno(true);
    const p = o.oznaka(o.dovoli);
    const r = await o.klici("klik_v_oknu_racunalnika", { x: 5, y: 10, posnetek: p });
    assert.match(r, /^Klik z miško/);
    o.s.x = 130;
    assert.match(await o.klici("klik_v_oknu_racunalnika", { x: 5, y: 10, posnetek: o.oznaka(r) }), /^NE .*spremenilo/);
    assert.equal(o.s.kliki, 1);
    assert.equal(vezavaNaloge(NALOGA)?.opazovanje, undefined);
  });
});

/* ------------------------------------------------------------------ N2, N4, N7: orkestrator */

describe("orkestrator: negotov izid, dokaz in priponka", () => {
  const klic = (ime: string, argumenti: Record<string, unknown> = {}): KlicOrodja => ({ id: "x", ime, argumenti });
  const ANI = { prejemnik: "Ana", besedilo: "Pridem ob osmih zvečer." };
  const odg = (klici: KlicOrodja[], besedilo = ""): RezultatOrodij => ({ ok: true, besedilo, klici, usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: klici.length ? "orodje" : "konec" });
  const scenarij = (koraki: RezultatOrodij[]) => {
    const vhodi: SporociloOrodja[][] = [];
    let i = 0;
    const f: KlicModela = async (s) => (vhodi.push(structuredClone(s) as SporociloOrodja[]), koraki[Math.min(i++, koraki.length - 1)]!);
    return { f, vhodi };
  };
  const orodje = (ime: string, razred: "branje" | "pisanje", izvedi: OrodjeOrkestratorja["izvedi"], d: Partial<OrodjeOrkestratorja> = {}): OrodjeOrkestratorja => ({ razred, potrditev: false, definicija: { ime, opis: ime, parametri: { type: "object", properties: { prejemnik: { type: "string" }, besedilo: { type: "string" }, pot: { type: "string" } } } }, izvedi, ...d });
  const beri = orodje("beri", "branje", async () => ({ ok: true, rezultat: "poslano ob 10:42, id msg-20431" }));
  const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;
  const izidi = (s: { sporocila: SporociloOrodja[] }) => s.sporocila.flatMap((m) => (m.vloga === "orodje" && m.ime === "poslji" ? [String(m.rezultat)] : []));

  it("rok: isti klic z novim id se ne izvede znova; po branju ga mora potrditi lastnik", async () => {
    const root = await mkdtemp(path.join(KOREN, "o-"));
    let n = 0;
    const poslji = orodje("poslji", "pisanje", () => (n++, new Promise(() => undefined)), { rokMs: 30 });
    const m = scenarij([odg([klic("poslji", ANI)]), odg([klic("poslji", ANI)]), odg([klic("beri", { prejemnik: "Ana" })]), odg([klic("poslji", ANI)]), odg([], "Čakam potrditev.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m.f, orodja: [poslji, beri] });
    const st = await o.nova({ cilj: "Pošlji sporočilo." });
    const s = await o.teci(st.id);
    assert.equal(n, 1, "poslano natanko enkrat");
    assert.match(izidi(s)[0]!, /NI ZNANO/);
    assert.match(izidi(s)[1]!, /Ni izvedeno: izid prejsnjega enakega klica/);
    await dokler(() => stanjeVprasanjZaRoot(root).vprasanja.some((v) => v.naloga === st.id && v.stanje === "caka"), `ponovitev potrdi lastnik: ${s.faza} ${s.razlog} ${s.odgovor} ${izidi(s).join(" / ")} ${JSON.stringify(s.negotovi)}`);
    assert.ok(s.dogodki.some((d) => /Izid neznan/.test(d.besedilo)) && s.dogodki.some((d) => /je preverjen/.test(d.besedilo)));
    await o.ustavi(st.id);
  });
  it("lastnikov odgovor razresi negotov izid, ponovitev pa vseeno potrdi posebej", async () => {
    const root = await mkdtemp(path.join(KOREN, "o-"));
    let n = 0;
    const poslji = orodje("poslji", "pisanje", () => (n++, new Promise(() => undefined)), { rokMs: 30 });
    const m = scenarij([odg([klic("poslji")]), odg([klic("vprasaj_lastnika", { vprasanje: "Je sporočilo prispelo?" })]), odg([klic("poslji")]), odg([], "Čakam.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m.f, orodja: [poslji, beri] });
    const st = await o.nova({ cilj: "Pošlji sporočilo." });
    await o.teci(st.id);
    await o.odgovorLastnika(st.id, "Ne, ni prispelo.");
    await dokler(() => stanjeVprasanjZaRoot(root).vprasanja.some((v) => v.naloga === st.id && v.stanje === "caka" && v.orodje === "poslji"), "novo vprasanje");
    assert.equal(n, 1);
    await o.ustavi(st.id);
  });
  it("nerazresen negotov izid prepreci uspeh: en krog za ogled, nato »ni potrjeno«", async () => {
    const root = await mkdtemp(path.join(KOREN, "o-"));
    const poslji = orodje("poslji", "pisanje", () => new Promise(() => undefined), { rokMs: 30 });
    const m = scenarij([odg([klic("poslji")]), odg([], "Sporočilo je poslano.")]);
    const o = ustvariOrkestrator(root, { ...brez, oceni: async () => ({ ovira: "dosezeno", dokaz: "Sporočilo je poslano." }), klicModela: m.f, orodja: [poslji, beri] });
    const s = await o.teci((await o.nova({ cilj: "Pošlji sporočilo." })).id);
    assert.equal(s.razlog, "neuspeh");
    assert.match(s.odgovor!, /^NI POTRJENO: izid korakov poslji/);
    assert.equal(m.vhodi.length, 3);
  });
  // pregled 22. 12. 2026, najdba 5: (a) isti krog, (b) nepovezano ali navidezno branje, (c) lastnik v roku ne odgovori
  for (const [kaj, koraki] of [
    ["povezano branje v ISTEM krogu (zahtevano, preden je model vedel za neznan izid)", [[klic("poslji", ANI), klic("beri", { prejemnik: "Ana" })]]],
    ["nepovezano branje v poznejsem krogu", [[klic("poslji", ANI)], [klic("izpis_mape", { pot: "/dom/Prejeto" })]]],
    ["neuspelo branje", [[klic("poslji", ANI)], [klic("pade", { prejemnik: "Ana" })]]],
    ["vmesno porocilo", [[klic("poslji", ANI)], [klic("porocaj_vmesno", { besedilo: "Pošiljam Ana: Pridem ob osmih zvečer." })]]],
    ["lastnik v roku ne odgovori", [[klic("poslji", ANI)], [klic("vprasaj_lastnika", { vprasanje: "Je sporočilo prispelo?" })]]],
  ] as [string, KlicOrodja[][]][]) it(`neznanega izida ne razresi: ${kaj}`, async () => {
    const root = await mkdtemp(path.join(KOREN, "o-"));
    const poslji = orodje("poslji", "pisanje", () => new Promise(() => undefined), { rokMs: 30 });
    const izpisMape = orodje("izpis_mape", "branje", async () => ({ ok: true, rezultat: "slika-001.jpg, slika-002.jpg" }));
    const m = scenarij([...koraki.map((k) => odg(k)), odg([], "Sporočilo Ani je poslano, id msg-20431.")]);
    const o = ustvariOrkestrator(root, { ...brez, rokVprasanjaMs: 200, oceni: async () => ({ ovira: "dosezeno", dokaz: "Sporočilo Ani je poslano" }), klicModela: m.f, orodja: [poslji, beri, izpisMape, orodje("pade", "branje", async () => ({ ok: false, napaka: "ni dosegljivo" }))] } as never);
    const { id } = await o.nova({ cilj: "Pošlji sporočilo Ani." });
    let s = await o.teci(id);
    await dokler(async () => ["koncano", "ustavljeno"].includes((s = (await o.preberi(id)) ?? s).faza), `konec: ${s.faza}`);
    assert.equal(s.negotovi?.[0]?.preverjen, undefined);
    assert.ok(!s.dogodki.some((d) => /je preverjen/.test(d.besedilo)), s.dogodki.map((d) => d.besedilo).join("\n"));
    assert.equal(s.razlog, "neuspeh");
    assert.match(s.odgovor!, /^NI POTRJENO: izid korakov poslji/);
  });
  it("trditev brez izida orodja ni »dosezeno«; z dobesednim izidom je", async () => {
    for (const [porocilo, razlog] of [["Sporočilo je poslano.", "neuspeh"], ["Sporočilo je poslano, id msg-20431.", "dosezeno"]] as const) {
      const root = await mkdtemp(path.join(KOREN, "o-"));
      const poslji = orodje("poslji", "pisanje", async () => ({ ok: true, rezultat: "dostavljeno, id msg-20431" }));
      const m = scenarij([odg([klic("poslji")]), odg([], porocilo)]);
      const o = ustvariOrkestrator(root, { ...brez, oceni: async () => ({ ovira: "dosezeno", dokaz: "Sporočilo je poslano" }), klicModela: m.f, orodja: [poslji] });
      assert.equal((await o.teci((await o.nova({ cilj: "Pošlji sporočilo." })).id)).razlog, razlog, porocilo);
    }
  });
  // pregled 22. 12. 2026 (dodatno): model sprememb ni shranil; lastnik mora v koncnem porocilu izvedeti, kje so
  for (const [jezik, ustavi, re] of [["sl", false, /Spremembe in nove datoteke, ki niso v izvirnikih, so v mapi/], ["en", false, /Changes and new files that are not in the originals are in the folder/], ["sl", true, /ki niso v izvirnikih, so v mapi/]] as const) it(`koncno porocilo naloge pove pot neshranjenih sprememb (${jezik}${ustavi ? ", lastnik nalogo ustavi" : ""})`, async () => {
    const { ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
    const { pocakajPeskovnik } = await import("./peskovnik-zaslona.server.ts");
    const { setupOwner } = await import("./auth.server.ts");
    const { nastaviUpravljanjeLastnik } = await import("./upravljanje-zaslona.server.ts");
    const root = await mkdtemp(path.join(KOREN, "o-")), mapa = path.join(KOREN, `dokumenti-${jezik}-${ustavi}`), izvirnik = path.join(mapa, "pogodba.txt"), domPrej = process.env.HOME;
    mkdirSync(mapa);
    process.env.HOME = KOREN; // program na Lininem zaslonu dobi samo datoteke iz domače mape ali z uporabnikovega diska, začasna mapa pa je lahko /tmp
    writeFileSync(izvirnik, "stara\n");
    await nastaviUpravljanjeLastnik(true, await setupOwner("geslo-test-1234", root), root, "ozadje");
    if (jezik === "en") writeFileSync(path.join(root, "jezik-vmesnika.json"), JSON.stringify({ izbira: "en" }));
    const okolje = { DISPLAY: ":0", HOME: "/dom", PATH: "/usr/bin", XAUTHORITY: "/dom/.Xauthority" };
    await vklopiZaslon(root, "ozadje", { zaseden: () => false, najdi: (i: string) => `/usr/bin/${i}`, xauth: async () => undefined, zazeni: () => ({ pid: 4242, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), pripravljen: async () => true, vodilo: async () => null, okolje } as never);
    try {
      const pravo = orodjaUpravljanja(root, { okolje, windows: false, najdi: (i) => `/usr/bin/${i}` }).find((x) => x.definicija.ime === "dovoli_datoteko_na_zaslonu")!;
      const program = orodje("program", "branje", async () => {
        const k = path.join(root, "linin-zaslon-naloga", "spreminjanje");
        writeFileSync(path.join(k, readdirSync(k)[0]!, "pogodba.txt"), "NOVA\n");
        if (ustavi) void o.ustavi(id);
        return { ok: true, rezultat: "program je shranil svojo kopijo" };
      });
      let id = "";
      const m = scenarij([odg([klic("dovoli_datoteko_na_zaslonu", { pot: izvirnik, obseg: "spreminjanje", namen: "popravim pogodbo" })]), odg([], "Čakam na potrditev."), odg([klic("program")]), odg([], "Pogodba je popravljena.")]);
      const o = ustvariOrkestrator(root, { ...brez, klicModela: m.f, orodja: [pravo, program] });
      id = (await o.nova({ cilj: "Popravi pogodbo." })).id;
      await o.teci(id);
      const caka = () => stanjeVprasanjZaRoot(root).vprasanja.find((v) => v.naloga === id && v.stanje === "caka");
      await dokler(() => !!caka(), "vprasanje za datoteko");
      const v = caka()!;
      await odgovoriNaVprasanje(root, v.id, "dovoli", v.zgostitev, "lastnik");
      let s = (await o.preberi(id))!;
      await dokler(async () => ["koncano", "ustavljeno"].includes((s = (await o.preberi(id)) ?? s).faza), `konec ${s.faza}`);
      await pocakajPeskovnik();
      assert.equal(readFileSync(izvirnik, "utf8"), "stara\n");
      const neshranjeno = path.join(root, "linin-zaslon-neshranjeno"), cas = readdirSync(neshranjeno)[0]!;
      const pot = readdirSync(path.join(neshranjeno, cas), { recursive: true }).map(String).find((x) => x.endsWith("pogodba.txt"));
      assert.equal(readFileSync(path.join(neshranjeno, cas, pot!), "utf8"), "NOVA\n");
      assert.equal(s.faza, ustavi ? "ustavljeno" : "koncano");
      assert.equal(s.odgovor!.startsWith("Pogodba je popravljena."), !ustavi);
      assert.ok(s.odgovor!.includes(path.join(neshranjeno, cas)) && s.odgovor!.includes("pogodba.txt"), s.odgovor!);
      for (const b of [s.odgovor!, s.dogodki.at(-1)!.besedilo]) assert.match(b, re);
    } finally {
      process.env.HOME = domPrej;
      ustaviZaslon(root);
    }
  });
  // vodja 22. 12. 2026: narocen prenos pride v lastnikovo mapo za prenose tudi iz naloge v pogovoru
  it("prenos z Lininega zaslona: brez prenosa zavrnjeno, z njim eno vprasanje z mapo in imeni; v lastnikovo mapo gre samo, kar je videl", async () => {
    const { ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
    const { setupOwner } = await import("./auth.server.ts");
    const { nastaviUpravljanjeLastnik } = await import("./upravljanje-zaslona.server.ts");
    const root = await mkdtemp(path.join(KOREN, "o-")), dom = path.join(KOREN, "dom-prenos"), domPrej = process.env.HOME;
    for (const x of ["Prejeto", "Dokumenti"]) mkdirSync(path.join(dom, x), { recursive: true });
    writeFileSync(path.join(dom, "Dokumenti", "a.txt"), "a");
    writeFileSync(path.join(dom, "Prejeto", "racun.pdf"), "STARO");
    process.env.HOME = dom;
    await nastaviUpravljanjeLastnik(true, await setupOwner("geslo-test-1234", root), root, "ozadje");
    const okolje = { DISPLAY: ":0", HOME: dom, PATH: "/usr/bin", XAUTHORITY: "/dom/.Xauthority" };
    await vklopiZaslon(root, "ozadje", { zaseden: () => false, najdi: (i: string) => `/usr/bin/${i}`, xauth: async () => undefined, zazeni: () => ({ pid: 4242, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), pripravljen: async () => true, vodilo: async () => null, okolje } as never);
    try {
      const vsa = orodjaUpravljanja(root, { okolje, windows: false, najdi: (i) => `/usr/bin/${i}` }), pravo = (ime: string) => vsa.find((x) => x.definicija.ime === ime)!;
      const preneseno = path.join(root, "linin-zaslon-naloga", "dom", "Downloads");
      const brskalnik = orodje("brskalnik", "branje", async () => {
        mkdirSync(preneseno, { recursive: true });
        const vTeku = path.join(preneseno, "film.mkv.part"), drugic = readdirSync(preneseno).length > 0;
        if (drugic) rmSync(vTeku);
        else writeFileSync(path.join(preneseno, "racun.pdf"), "NOVO"), writeFileSync(vTeku, "x");
        return { ok: true, rezultat: drugic ? "brskalnik je koncal" : "brskalnik je prenesel" };
      });
      // odlozena potrditev se izvede ob svojem casu, zato model odloca po tem, kaj je v zgodovini
      let klicev = 0;
      const model: KlicModela = async (zgodovina) => {
        const vse = JSON.stringify(zgodovina);
        if (!/Pot za program/.test(vse)) return klicev++ ? odg([], "Čakam.") : odg([klic("dovoli_datoteko_na_zaslonu", { pot: path.join(dom, "Dokumenti", "a.txt"), obseg: "branje", namen: "za obrazec" })]);
        if (!/ni prenesel nobene/.test(vse)) return odg([klic("shrani_prenose_z_zaslona", { namen: "prezgodaj" })]);
        if (!/brskalnik je prenesel/.test(vse)) return odg([klic("brskalnik")]);
        if (!/prenos še ni končan/.test(vse)) return odg([klic("shrani_prenose_z_zaslona", { namen: "se se prenasa" })]);
        if (!/brskalnik je koncal/.test(vse)) return odg([klic("brskalnik", { pot: "znova" })]);
        if (!/Shranjeno: /.test(vse)) return /CAKA LASTNIKA[^"]*shrani_prenose/.test(vse) ? odg([], "Čakam.") : odg([klic("shrani_prenose_z_zaslona", { namen: "zdaj je preneseno" })]);
        return odg([], "Račun je v mapi Prejeto.");
      };
      const o = ustvariOrkestrator(root, { ...brez, klicModela: model, orodja: [pravo("dovoli_datoteko_na_zaslonu"), pravo("shrani_prenose_z_zaslona"), brskalnik] });
      const { id } = await o.nova({ cilj: "Prenesi račun v Prejeto." });
      const caka = (orodje: string) => stanjeVprasanjZaRoot(root).vprasanja.find((v) => v.naloga === id && v.stanje === "caka" && v.orodje === orodje);
      const dovoli = async (orodje: string) => { await dokler(() => !!caka(orodje), orodje); const v = caka(orodje)!; await odgovoriNaVprasanje(root, v.id, "dovoli", v.zgostitev, "lastnik"); return v; };
      void o.teci(id);
      await dovoli("dovoli_datoteko_na_zaslonu");
      await dokler(() => !!caka("shrani_prenose_z_zaslona"), "vprasanje za prenos");
      writeFileSync(path.join(preneseno, "vsiljeno.sh"), "x"); // pride po vprasanju: lastnik je ni videl
      const v = await dovoli("shrani_prenose_z_zaslona");
      assert.equal((JSON.parse(v.predogled) as { na_zaslonu: string }).na_zaslonu, `Shranim v mapo: ${path.join(dom, "Prejeto")}\n- racun.pdf (4 bajtov)\nObstoječih datotek ne prepišem.`);
      let s = (await o.preberi(id))!;
      await dokler(async () => (s = (await o.preberi(id)) ?? s).faza === "koncano", `konec ${s.faza}`);
      assert.ok(s.sporocila.some((x) => x.vloga === "orodje" && /ni prenesel nobene datoteke/.test(String(x.rezultat))), "pred prenosom ni kaj vprasati");
      assert.deepEqual([readFileSync(path.join(dom, "Prejeto", "racun.pdf"), "utf8"), readFileSync(path.join(dom, "Prejeto", "racun (1).pdf"), "utf8")], ["STARO", "NOVO"]);
      assert.deepEqual(readdirSync(path.join(dom, "Prejeto")).sort(), ["racun (1).pdf", "racun.pdf"]);
      assert.match(s.odgovor!, /niso v izvirnikih, so v mapi .*: vsiljeno\.sh\./, "cesar lastnik ni potrdil, izve ob koncu");
      // tudi v nacinu Turbo in kot prvi korak naloge: vprasanje s seznamom, nikoli samodejno
      await nastaviTurbo(true, root);
      const dat = await predlogDatoteke(root, path.join(dom, "Dokumenti", "a.txt"), "branje");
      assert.ok(!("napaka" in dat) && !("napaka" in (await dovoliDatoteko(root, "o-druga", dat))));
      mkdirSync(preneseno, { recursive: true });
      writeFileSync(path.join(preneseno, "turbo.pdf"), "x");
      const t = ustvariOrkestrator(root, { ...brez, klicModela: scenarij([odg([klic("shrani_prenose_z_zaslona", { namen: "v Turbu" })]), odg([], "Čakam.")]).f, orodja: [pravo("shrani_prenose_z_zaslona")] });
      const { id: idT } = await t.nova({ cilj: "Prenesi račun v Prejeto." });
      void t.teci(idT);
      await dokler(() => stanjeVprasanjZaRoot(root).vprasanja.some((x) => x.naloga === idT && x.stanje === "caka" && /turbo\.pdf/.test(x.predogled)), "vprasanje v nacinu Turbo");
      assert.equal(readdirSync(path.join(dom, "Prejeto")).includes("turbo.pdf"), false);
      await t.ustavi(idT);
    } finally {
      process.env.HOME = domPrej;
      ustaviZaslon(root);
    }
  });
  it("priponka te naloge gre programu brez vprasanja, samo za branje; druga pot in spreminjanje vprasata", async () => {
    const root = await mkdtemp(path.join(KOREN, "o-"));
    const mapa = path.join(root, "prejete-datoteke");
    mkdirSync(mapa);
    for (const i of ["racun-1.pdf", "tuja-2.pdf"]) writeFileSync(path.join(mapa, i), i);
    for (const [ime, obseg, brezVprasanja] of [["racun-1.pdf", "branje", true], ["racun-1.pdf", "spreminjanje", false], ["tuja-2.pdf", "branje", false]] as const) {
      let n = 0;
      const dov: OrodjeOrkestratorja = { ...orodje("dovoli_datoteko_na_zaslonu", "pisanje", async (_a, k) => (k.potrjeno && n++, { ok: true, rezultat: "Dovoljeno /pesk/x" })), potrditev: true, definicija: { ime: "dovoli_datoteko_na_zaslonu", opis: "x", parametri: { type: "object", properties: { pot: { type: "string" }, obseg: { type: "string" } } } } };
      const m = scenarij([odg([klic("dovoli_datoteko_na_zaslonu", { pot: path.join(mapa, ime), obseg })]), odg([], "Konec.")]);
      const o = ustvariOrkestrator(root, { ...brez, klicModela: m.f, orodja: [dov] });
      const st = await o.nova({ cilj: "Vpiši podatke iz racun-1.pdf.", enojnaPotrditev: true });
      await o.teci(st.id);
      assert.equal(n === 1, brezVprasanja, `${ime} ${obseg}`);
      const v = stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.naloga === st.id && x.stanje === "caka");
      assert.equal(!!v, !brezVprasanja);
      if (v) await odgovoriNaVprasanje(root, v.id, "zavrni", v.zgostitev, "lastnik");
      await o.ustavi(st.id).catch(() => undefined);
    }
  });
});

it("prava zanka: odvisnosti imajo zapis koraka, datoteke in sliko; zapis je v podatkih Line", async () => {
  const root = await mkdtemp(path.join(KOREN, "p-"));
  const z = odvisnostiZanke(root);
  await z.zapisKoraka!.zapisi("Kliknem Pošlji");
  assert.match(readFileSync(path.join(root, "linin-zaslon-korak.json"), "utf8"), /Kliknem Pošlji/);
  assert.equal(await odvisnostiZanke(root).zapisKoraka!.beri(), "Kliknem Pošlji");
  await z.zapisKoraka!.zapisi(null);
  assert.equal(await z.zapisKoraka!.beri(), "");
  assert.ok(z.datoteke && z.slika);
  const dom = path.join(root, "..", "dom-zanke"), domPrej = process.env.HOME;
  mkdirSync(path.join(dom, "Prejeto"), { recursive: true });
  process.env.HOME = dom;
  try {
    assert.equal(await z.datoteke.mapaPrenosov!(), path.join(dom, "Prejeto"));
    assert.deepEqual([await z.datoteke.prenosi!(), await z.datoteke.shraniPrenose!([], dom, new AbortController().signal)], [{ datoteke: [], tece: false }, { shranjene: [], napake: [] }]);
  } finally {
    process.env.HOME = domPrej;
  }
});
