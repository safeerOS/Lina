// Seje na strani Pogovor: vsaka naloga ali projekt je ena vrstica; kar čaka lastnika, je na vrhu z eno odločitvijo.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { izidDela, nadaljevanjeSeje, odlocitevSeje, sejaPoId, sejeIzStanja } from "./seje.ts";

type St = Parameters<typeof sejeIzStanja>[0];
const naloga = (id: string, faza: string, d: Record<string, unknown> = {}) => ({
  id, cilj: `Cilj ${id}`, faza, projekt: null, nepreverjeno: false, zacetek: "2026-12-06T10:00:00.000Z", posodobljeno: "2026-12-06T10:00:00.000Z",
  potrditev: null, odlozene: [], cakanje: null, primerCaka: false, dogodki: [], casMs: 0, ...d,
});
const projekt = (id: string, faza: string, d: Record<string, unknown> = {}) => ({
  id, cilj: `Projekt ${id}`, faza, razlog: null, naloga: null, zastal: false, listina: { potrjeno: "2026-12-06T10:00:00.000Z" }, posodobljeno: "2026-12-06T09:00:00.000Z", ...d,
});
const st = (naloge: unknown[], projekti: unknown[] = []) => ({ naloge, projekti }) as unknown as St;

describe("seje: ena odločitev na sejo", () => {
  it("listina, odobritev, vprašanje in nadaljevanje so vsaka svoja odločitev; delo v teku je nima", () => {
    assert.equal(odlocitevSeje(null, projekt("p1", "cakam-listino", { listina: { potrjeno: null } }) as never), "listina");
    assert.equal(odlocitevSeje(naloga("o1", "caka-potrditev", { potrditev: { vprasanjeId: "v" } }) as never, null), "odobritev");
    assert.equal(odlocitevSeje(naloga("o1", "tece", { odlozene: [{ orodje: "x" }] }) as never, null), "odobritev");
    assert.equal(odlocitevSeje(naloga("o1", "caka-lastnika") as never, null), "vprasanje");
    assert.equal(odlocitevSeje(naloga("o1", "tece", { primerCaka: true }) as never, null), "vprasanje");
    assert.equal(odlocitevSeje(naloga("o1", "ustavljeno") as never, projekt("p1", "ni-narejeno", { razlog: "meja" }) as never), "nadaljuj");
    assert.equal(odlocitevSeje(null, projekt("p1", "izvajam", { zastal: true }) as never), "nadaljuj");
    assert.equal(odlocitevSeje(naloga("o1", "tece") as never, null), null);
    assert.equal(odlocitevSeje(naloga("o1", "koncano") as never, projekt("p1", "narejeno") as never), null);
  });

  it("zavrnjena listina in nepreverjena naloga ne ponujata odločitve", () => {
    assert.equal(odlocitevSeje(naloga("o1", "ustavljeno") as never, projekt("p1", "ni-narejeno", { razlog: "listina" }) as never), null);
    assert.equal(odlocitevSeje(naloga("o1", "caka-lastnika", { nepreverjeno: true }) as never, null), null);
  });
});

describe("seje: seznam", () => {
  it("»Zdaj«: živa seja pove, kaj dela ali sprašuje in koliko časa dela; končana in nepreverjena tega nimata", () => {
    const cas = "2026-12-06T10:00:00.000Z";
    const korak = (vrsta: string, besedilo: string, x = {}) => ({ st: 1, cas, vrsta, besedilo, ...x });
    const d = { dogodki: [korak("korak-zacet", "Klic modela 3"), korak("korak-zacet", "beri_datoteko\n  poročilo.txt", { klicId: "k" })], casMs: 125_000 };
    const s = sejeIzStanja(st([
      naloga("o-dela", "tece", d),
      naloga("o-vprasa", "caka-lastnika", { ...d, cakanje: { orodje: "vprasaj_lastnika", vprasanje: "Katero barvo?" } }),
      naloga("o-potrdi", "caka-potrditev", { ...d, cakanje: { orodje: "poslji" }, potrditev: { vprasanjeId: "v", predogled: "Ana" } }),
      naloga("o-konec", "koncano", d),
      naloga("o-tuja", "tece", { ...d, nepreverjeno: true }),
      naloga("o-proj", "tece", { ...d, projekt: "p1" }),
      naloga("o-vrsta", "tece", { dogodki: [korak("korak-zacet", "Naloga sprejeta.")] }),
      naloga("o-med", "tece", { ...d, dogodki: [...d.dogodki, korak("korak-koncan", "beri_datoteko", { klicId: "k" })] }),
      naloga("o-prihodnost", "tece", { ...d, dogodki: [korak("korak-zacet", "Klic modela 4", { cas: "2027-01-01T00:00:00.000Z" })] }),
      // klic modela je koncan in njegov cas ze zapisan, naslednjega dogodka pa se ni
      naloga("o-zapisan", "tece", { ...d, posodobljeno: "2026-12-06T10:00:50.000Z" }),
      naloga("o-listina", "tece", { ...d, projekt: "p2" }),
    ], [projekt("p1", "izvajam", { naloga: "o-proj" }), projekt("p2", "cakam-listino", { naloga: "o-listina", listina: { potrjeno: null } })]), (orodje, predogled) => `${orodje} -> ${predogled}`, Date.parse("2026-12-06T10:01:00.000Z"));
    const po = Object.fromEntries(s.map((x) => [x.id, [x.zdaj, x.delaMs]]));
    assert.deepEqual(po, {
      // v vrsti in med korakoma se cas ne pristeva, ura nazaj ga ne zmanjsa
      "o-vrsta": ["Naloga sprejeta.", 0], "o-med": ["beri_datoteko", 125_000], "o-prihodnost": ["Klic modela 4", 125_000],
      // minuta od zacetka koraka se pristeje; seja, ki caka lastnika, ne »dela«
      "o-dela": ["beri_datoteko poročilo.txt", 185_000], p1: ["beri_datoteko poročilo.txt", 185_000],
      "o-zapisan": ["beri_datoteko poročilo.txt", 135_000],
      "o-vprasa": ["Katero barvo?", undefined], "o-potrdi": ["poslji -> Ana", undefined], p2: [undefined, undefined],
      "o-konec": [undefined, undefined], "o-tuja": [undefined, undefined],
    });
  });

  it("čakajoče so prve, nato delo v teku, nato končane; znotraj skupine novejše prej", () => {
    const s = sejeIzStanja(st([
      naloga("o-konec", "koncano", { posodobljeno: "2026-12-06T12:00:00.000Z" }),
      naloga("o-dela", "tece", { posodobljeno: "2026-12-06T11:00:00.000Z" }),
      naloga("o-caka", "caka-lastnika", { posodobljeno: "2026-12-06T08:00:00.000Z" }),
      naloga("o-dela2", "tece", { posodobljeno: "2026-12-06T11:30:00.000Z" }),
      naloga("o-padla", "napaka"),
    ]));
    assert.deepEqual(s.map((x) => x.id), ["o-caka", "o-dela2", "o-dela", "o-konec", "o-padla"]);
    assert.deepEqual(s.map((x) => x.stanje), ["caka", "dela", "dela", "narejeno", "ustavljeno"]);
    assert.equal(s[0]!.naslov, "Cilj o-caka");
  });

  it("projekt z nalogo je ena seja (projekt); projekt brez žive naloge dobi svojo vrstico", () => {
    const s = sejeIzStanja(st(
      [naloga("o1", "tece", { projekt: "p1" })],
      [projekt("p1", "izvajam", { naloga: "o1" }), projekt("p2", "cakam-listino", { listina: { potrjeno: null } }), projekt("p3", "narejeno", { naloga: "o-ni-vec" })],
    ));
    assert.deepEqual(s.map((x) => [x.id, x.stanje, x.odlocitev]), [["p2", "caka", "listina"], ["p1", "dela", null]]);
  });

  it("končana naloga s projektom, ki ni dokazan, ni prikazana kot narejena", () => {
    const s = sejeIzStanja(st([naloga("o1", "koncano", { projekt: "p1" })], [projekt("p1", "ni-narejeno", { razlog: "ni-dokaza", naloga: "o1" })]));
    assert.equal(s[0]!.stanje, "caka");
    assert.equal(s[0]!.odlocitev, "nadaljuj");
  });

  it("zastal projekt s končano nalogo je ena seja, ne dve; zavrnjena listina ni prikazana kot narejena", () => {
    const s = sejeIzStanja(st([naloga("o1", "ustavljeno", { projekt: "p1" })], [projekt("p1", "izvajam", { zastal: true, naloga: null })]));
    assert.deepEqual(s.map((x) => [x.id, x.odlocitev]), [["p1", "nadaljuj"]]);
    const z = sejeIzStanja(st([naloga("o1", "koncano", { projekt: "p1" })], [projekt("p1", "ni-narejeno", { razlog: "listina", naloga: "o1" })]));
    assert.deepEqual(z.map((x) => [x.stanje, x.odlocitev]), [["ustavljeno", null]]);
  });

  it("projekt z več nalogami (po nadaljevanjih in popravkih) je ena sama seja, ki kaže zadnjo nalogo", () => {
    const s = sejeIzStanja(st(
      [naloga("o1", "napaka", { projekt: "p1", posodobljeno: "2026-12-06T09:00:00.000Z" }), naloga("o2", "napaka", { projekt: "p1", posodobljeno: "2026-12-06T10:00:00.000Z" })],
      [projekt("p1", "ni-narejeno", { razlog: "napaka", naloga: "o2" })],
    ));
    assert.deepEqual(s.map((x) => [x.id, x.stanje, x.odlocitev, x.cas]), [["p1", "caka", "nadaljuj", "2026-12-06T10:00:00.000Z"]]);
    const stanje = st(
      [naloga("o1", "koncano", { projekt: "p1", posodobljeno: "2026-12-06T09:00:00.000Z" }), naloga("o2", "tece", { projekt: "p1", posodobljeno: "2026-12-06T10:00:00.000Z" }), naloga("o3", "koncano")],
      [projekt("p1", "izvajam", { naloga: "o2" })],
    )!;
    // po popravku končanega projekta teče nova naloga: ista seja je spet med tistimi, ki delajo
    assert.deepEqual(sejeIzStanja(stanje).map((x) => [x.id, x.stanje]), [["p1", "dela"], ["o3", "narejeno"]]);
    assert.equal(sejaPoId(stanje, "p1").n?.id, "o2");
    assert.equal(sejaPoId(stanje, "o1").n?.id, "o2", "stara naloga projekta vodi v sejo projekta z zadnjo nalogo");
    assert.equal(sejaPoId(stanje, "o1").p?.id, "p1");
    assert.deepEqual([sejaPoId(stanje, "o3").n?.id, sejaPoId(stanje, "o3").p], ["o3", null]);
    assert.deepEqual(sejaPoId(stanje, "ni-je"), { n: null, p: null });
    // seja kaže nalogo, ki je pripeta projektu, tudi če je bila starejša naloga zadnja posodobljena (npr. izbris dnevnika)
    const pripeta = st(
      [naloga("o1", "koncano", { projekt: "p1", posodobljeno: "2026-12-06T11:00:00.000Z" }), naloga("o2", "tece", { projekt: "p1", posodobljeno: "2026-12-06T10:00:00.000Z" })],
      [projekt("p1", "izvajam", { naloga: "o2" })],
    )!;
    assert.equal(sejaPoId(pripeta, "p1").n?.id, "o2");
  });

  it("naloga, ki se je sama končala kot neuspela, ni med narejenimi; nepreverjena naloga ne predstavlja projekta", () => {
    assert.deepEqual(sejeIzStanja(st([naloga("o1", "koncano", { razlog: "neuspeh" }), naloga("o2", "koncano", { razlog: "dosezeno" })])).map((x) => [x.id, x.stanje]), [["o1", "ustavljeno"], ["o2", "narejeno"]]);
    const podtaknjena = st(
      [naloga("o-lazna", "koncano", { projekt: "p1", nepreverjeno: true, posodobljeno: "2026-12-06T12:00:00.000Z" })],
      [projekt("p1", "cakam-listino", { listina: { potrjeno: null } })],
    )!;
    assert.equal(sejaPoId(podtaknjena, "p1").n, null);
    assert.deepEqual([sejaPoId(podtaknjena, "o-lazna").p, sejaPoId(podtaknjena, "o-lazna").n?.id], [null, "o-lazna"]);
    assert.deepEqual(sejeIzStanja(podtaknjena).map((x) => [x.id, x.odlocitev]), [["p1", "listina"], ["o-lazna", null]]);
  });

  it("naslov seje projekta je lastnikov cilj brez pripisa o mapi", () => {
    const s = sejeIzStanja(st([naloga("o1", "tece", { projekt: "p1" })], [projekt("p1", "izvajam", { naloga: "o1", cilj: "Naredi stran\n\n[Pripravljena delovna mapa: /tmp/x]" })]));
    assert.equal(s[0]!.naslov, "Naredi stran");
  });

  it("prazno ali manjkajoče stanje da prazen seznam", () => {
    assert.deepEqual(sejeIzStanja(null), []);
    assert.deepEqual(sejeIzStanja(st([])), []);
  });
});

describe("seje: popravek po koncu", () => {
  const potrjen = { listina: { potrjeno: "2026-12-06T10:00:00.000Z" } };
  it("končan ali ustavljen projekt s potrjeno listino se nadaljuje kot projekt, končana naloga brez projekta kot nova naloga", () => {
    assert.equal(nadaljevanjeSeje(naloga("o1", "koncano", { projekt: "p1" }) as never, projekt("p1", "narejeno", potrjen) as never), "projekt");
    assert.equal(nadaljevanjeSeje(naloga("o1", "napaka", { projekt: "p1" }) as never, projekt("p1", "ni-narejeno", { ...potrjen, razlog: "napaka" }) as never), "projekt");
    assert.equal(nadaljevanjeSeje(null, projekt("p1", "izvajam", { ...potrjen, zastal: true }) as never), "projekt");
    assert.equal(nadaljevanjeSeje(naloga("o1", "koncano") as never, null), "naloga");
    assert.equal(nadaljevanjeSeje(naloga("o1", "ustavljeno") as never, null), "naloga");
  });

  it("med delom, pred potrditvijo listine, po zavrnitvi in pri nepreverjeni nalogi polja ni", () => {
    assert.equal(nadaljevanjeSeje(naloga("o1", "tece", { projekt: "p1" }) as never, projekt("p1", "izvajam", potrjen) as never), null);
    assert.equal(nadaljevanjeSeje(naloga("o1", "caka-lastnika") as never, null), null);
    assert.equal(nadaljevanjeSeje(null, projekt("p1", "cakam-listino", { listina: { potrjeno: null } }) as never), null);
    assert.equal(nadaljevanjeSeje(naloga("o1", "koncano", { projekt: "p1" }) as never, projekt("p1", "ni-narejeno", { razlog: "listina", listina: { potrjeno: null } }) as never), null);
    assert.equal(nadaljevanjeSeje(naloga("o1", "koncano", { projekt: "p1" }) as never, projekt("p1", "ni-narejeno", { ...potrjen, razlog: "listina" }) as never), null);
    assert.equal(nadaljevanjeSeje(naloga("o1", "koncano", { nepreverjeno: true }) as never, null), null);
    assert.equal(nadaljevanjeSeje(null, projekt("p1", "narejeno", { listina: { potrjeno: null } }) as never), null);
    assert.equal(nadaljevanjeSeje(naloga("o1", "koncano", { projekt: "p-ni-na-seznamu" }) as never, null), null);
    assert.equal(nadaljevanjeSeje(naloga("o1", "koncano", { projekt: "p1" }) as never, projekt("p1", "cakam-lastnika", potrjen) as never), null);
    assert.equal(nadaljevanjeSeje(null, null), null);
  });
});

it("izid v dnevniku dela: »narejeno« samo, ko je delo res opravljeno", () => {
  const izidi = ([["koncano", "dosezeno"], ["koncano", null], ["koncano", "neuspeh"], ["ustavljeno", "preklic"], ["ustavljeno", "zetoni"], ["napaka", "napaka"]] as const).map(([faza, razlog]) => izidDela({ faza, razlog }));
  assert.deepEqual(izidi, ["dnevnikNarejeno", "dnevnikNarejeno", "dnevnikNiNarejeno", "dnevnikUstavljeno", "dnevnikMeja", "dnevnikNiNarejeno"]);
});
