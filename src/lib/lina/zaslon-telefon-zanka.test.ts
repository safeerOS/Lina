/**
 * Most do telefona s PRAVO zanko (naZanko, ukazZanke; lazna so samo okno, model in klik): kar telefon dovoli, se izvede enkrat; kar ugasne,
 * zavrne ali dopolni, se ne izvede. Zanka brez dogovorjenega vmesnika = preskok z razlogom (veja pred zdruzitvijo).
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { telefonOdgovor, telefonVprasanja } from "./vprasanja-agentov.server.ts";
import { poveziZaslonSTelefonom, priklopiKanal, slikaVprasanja, ukazSKanala, ustaviKanal, type StanjeZaslona, type VmesnikZanke } from "./zaslon-telefon.server.ts";

type PravaZanka = VmesnikZanke & { zankaZa: (root: string, odv: unknown) => { stanje: () => StanjeZaslona; tek: Promise<void> } };
const zanka = (await import("./zanka-zaslona.server.ts")) as unknown as Partial<PravaZanka>;
const skip = typeof zanka.naZanko === "function" && typeof zanka.ukazZanke === "function" ? false : "zanka-zaslona.server.ts se nima naZanko in ukazZanke";

const skipNacrt = skip || ("NAJVEC_KLIKOV_NACRTA" in zanka ? false : "zanka se nima nacrta klikov");

const ANA = "n-0123456789abcdef";
const DREVO = { okno: "Pismo", kljuc: "101", elementi: [{ id: "g", vloga: "push button", ime: "Pošlji", obseg: null, polje: false, klik: true }] };
/** Napis, ki se spremeni z vsakim izvedenim dejanjem: brez njega zanka konca nima za dokazanega. */
const stanjeOkna = (n: number) => ({ id: "s", vloga: "label", ime: `Stanje ${n}`, obseg: null, polje: false });
const KLIK = "[[korak: klik 1]]", KONEC = "[[korak: konec 2 | Narejeno.]]";

async function zZanko(odgovori: Array<string | (() => Promise<string>)>, delo: (o: {
  root: string; stanje: () => StanjeZaslona; tek: () => Promise<void>; okno: (u: Omit<Parameters<VmesnikZanke["ukazZanke"]>[1], "kdo">) => ReturnType<VmesnikZanke["ukazZanke"]>;
  izvedeno: unknown[]; sporocila: string[]; odprta: () => ReturnType<typeof telefonVprasanja>["vprasanja"]; vprasanje: (razen?: string) => Promise<ReturnType<typeof telefonVprasanja>["vprasanja"][number]>;
  dokler: (pogoj: () => unknown, kaj: string) => Promise<void>; kanal: () => string;
}) => Promise<void>, { drevo = DREVO, ...odv }: Record<string, unknown> & { drevo?: Record<string, unknown> & { elementi: object[] } } = {}): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), "lina-ztz-"));
  const izvedeno: unknown[] = [], sporocila: string[] = [];
  let i = 0;
  const z = zanka.zankaZa!(root, {
    beriDrevo: async () => ({ ...drevo, elementi: [...drevo.elementi, stanjeOkna(izvedeno.length)] }),
    model: async (_s: string, b: string) => {
      sporocila.push(b);
      const o = odgovori[Math.min(i++, odgovori.length - 1)]!;
      return typeof o === "string" ? o : o();
    },
    izvedi: async (k: unknown) => (izvedeno.push(k), { ok: true, opis: "ok" }),
    nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: {} }),
    premor: async () => undefined,
    ...odv,
  });
  const odklopi = poveziZaslonSTelefonom(root, { naZanko: zanka.naZanko!, ukazZanke: zanka.ukazZanke!, predogledZanke: zanka.predogledZanke! });
  const dokler = async (pogoj: () => unknown, kaj: string) => {
    for (let n = 0; n < 800; n++) {
      if (pogoj()) return;
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.fail(`${kaj}; faza ${z.stanje().faza}`);
  };
  const odprta = () => telefonVprasanja(root).vprasanja.filter((v) => v.stanje === "caka");
  try {
    await delo({
      root, izvedeno, sporocila, odprta, dokler, stanje: () => z.stanje(), tek: () => z.tek, okno: (u) => zanka.ukazZanke!(root, { ...u, kdo: "okno" }),
      vprasanje: async (razen = "") => {
        await dokler(() => odprta().some((v) => v.id !== razen), "vprasanje na telefonu");
        return odprta().find((v) => v.id !== razen)!;
      },
      kanal: () => {
        const id = `zaslon-${z.stanje().koda}-${"a".repeat(24)}`;
        assert.equal(priklopiKanal(root, id, ANA, () => undefined), true);
        return id;
      },
    });
  } finally {
    await zanka.ukazZanke!(root, { vrsta: "ustavi", kdo: "okno" });
    odklopi();
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}

test("prava zanka: »Dovoli« s telefona izvede natanko en korak in naloga se konca", { skip }, () => zZanko([KLIK, KONEC], async (o) => {
  await o.okno({ vrsta: "cilj", besedilo: "Pošlji pismo" });
  const v = await o.vprasanje();
  for (const x of ["Pošlji pismo", "gumb »Pošlji«", "»Pismo«"]) assert.ok(v.predogled.includes(x), `manjka ${x}: ${v.predogled}`);
  assert.deepEqual([v.odrezano, v.nevarno, v.razlogi], [false, true, []]);
  assert.equal(o.izvedeno.length, 0);
  await telefonOdgovor(o.root, v.id, "dovoli", v.zgostitev, ANA);
  await o.dokler(() => o.stanje().faza === "koncano", "naloga se konca");
  assert.equal(o.izvedeno.length, 1);
  await o.dokler(() => !telefonVprasanja(o.root).teki.some((t) => t.stanje === "tece"), "telefon vidi konec");
}));

test("prava zanka: okno odgovori prvo -> vprasanje na telefonu ugasne, pozen odgovor je zavrnjen, korak izveden enkrat", { skip }, () => zZanko([KLIK, KONEC], async (o) => {
  await o.okno({ vrsta: "cilj", besedilo: "Pošlji pismo" });
  const v = await o.vprasanje();
  const izid = await o.okno({ vrsta: "odgovor", odgovor: "dovoli", zeton: o.stanje().vprasanje!.zeton });
  assert.equal(izid.izid, "sprejeto");
  await o.dokler(() => !o.odprta().some((x) => x.id === v.id), "vprasanje ugasne");
  await assert.rejects(telefonOdgovor(o.root, v.id, "zavrni", v.zgostitev, ANA), /ni-vprasanja/);
  await o.dokler(() => o.stanje().faza === "koncano", "naloga se konca");
  assert.equal(o.izvedeno.length, 1);
}));

test("prava zanka: »Zavrni« s telefona in potek roka koraka ne izvedeta", { skip }, async () => {
  await zZanko([KLIK, KONEC], async (o) => {
    await o.okno({ vrsta: "cilj", besedilo: "Pošlji pismo" });
    const v = await o.vprasanje();
    await telefonOdgovor(o.root, v.id, "zavrni", v.zgostitev, ANA);
    await o.dokler(() => o.stanje().faza === "ustavljeno", "zavrnjen korak konca nalogo");
    assert.equal(o.izvedeno.length, 0);
  });
  await zZanko([KLIK, KONEC], async (o) => {
    await o.okno({ vrsta: "cilj", besedilo: "Pošlji pismo" });
    const v = await o.vprasanje();
    await o.dokler(() => o.stanje().faza === "ustavljeno", "rok ustavi nalogo");
    await o.dokler(() => o.odprta().length === 0, "vprasanje ugasne");
    await assert.rejects(telefonOdgovor(o.root, v.id, "dovoli", v.zgostitev, ANA), /ni-vprasanja/);
    assert.equal(o.izvedeno.length, 0);
  }, { najvecCakanjaMs: 60 });
});

test("prava zanka: dopolni in spremeni s telefona med potrditvijo - korak ni izveden, dopolnilo pride do modela, naloga dobi novo kodo", { skip }, () => zZanko([KLIK, KLIK, KLIK, KONEC], async (o) => {
  await o.okno({ vrsta: "cilj", besedilo: "Pošlji pismo" });
  const prvo = await o.vprasanje();
  await ukazSKanala(o.root, o.kanal(), "[zaslon:dopolni]\nnaslovnik je Ana", ANA, "tipkano");
  const drugo = await o.vprasanje(prvo.id);
  assert.notEqual(drugo.id, prvo.id);
  assert.equal(o.izvedeno.length, 0, "dopolnilo ni »Dovoli«");
  assert.match(o.sporocila.at(-1)!, /naslovnik je Ana/);
  await assert.rejects(telefonOdgovor(o.root, prvo.id, "dovoli", prvo.zgostitev, ANA), /ni-vprasanja/);
  const koda = o.stanje().koda, kanal = o.kanal();
  await assert.rejects(ukazSKanala(o.root, kanal, `[zaslon:dopolni]\n${"x".repeat(301)}`, ANA, "tipkano"), /neveljavno/, "predolgo dopolnilo ni tiho odrezano");
  await ukazSKanala(o.root, kanal, "[zaslon:spremeni]\nPreberi pismo", ANA, "glas");
  const tretje = await o.vprasanje(drugo.id);
  assert.notEqual(o.stanje().koda, koda);
  assert.match(tretje.predogled, /Preberi pismo/);
  assert.equal(o.izvedeno.length, 0);
  await assert.rejects(ustaviKanal(o.root, kanal), /druga naloga/, "staro obvestilo ne ustavi nove naloge in ne trdi, da jo je");
  assert.equal(o.stanje().faza, "caka_potrditev");
  const novi = o.kanal();
  await ustaviKanal(o.root, novi);
  assert.equal(o.stanje().faza, "ustavljeno");
  await assert.rejects(ukazSKanala(o.root, novi, "[zaslon:spremeni]\nNova", ANA, "tipkano"));
  assert.equal(o.stanje().faza, "ustavljeno", "po koncu ukaz ne zacne nove naloge");
}));

test("prava zanka: nacrt klikov - telefon vidi vse klike; »Dovoli« izvede vse, »Samo prvi korak« samo prvega in vprasa znova", { skip: skipNacrt }, async () => {
  const gumb = (id: string, ime: string, vloga = "push button") => ({ id, vloga, ime, obseg: [10, 10, 40, 20], polje: false, klik: true });
  const koledar = { drevo: { okno: "Koledar", kljuc: "7", pid: 70, elementi: [gumb("a", "Naslednji"), gumb("b", "Teden", "page tab"), gumb("c", "Danes")] } };
  const NACRT = "[[korak: kliki 1, 2, 3]]";
  const imena = (x: unknown[]) => x.map((k) => (k as { element: { ime: string } }).element.ime);
  await zZanko([NACRT, KONEC.replace("2", "4")], async (o) => {
    await o.okno({ vrsta: "cilj", besedilo: "Pokaži teden" });
    const v = await o.vprasanje();
    assert.deepEqual([v.orodje, v.odrezano], ["zaslon_nacrt_prvi", false]);
    for (const x of ["»Koledar«", "1. gumb »Naslednji«", "2. zavihek »Teden«", "3. gumb »Danes«"]) assert.ok(v.predogled.includes(x), `manjka ${x}: ${v.predogled}`);
    assert.equal(o.izvedeno.length, 0);
    await telefonOdgovor(o.root, v.id, "dovoli", v.zgostitev, ANA);
    await o.dokler(() => o.stanje().faza === "koncano", "nacrt se izvede");
    assert.deepEqual(imena(o.izvedeno), ["Naslednji", "Teden", "Danes"]);
  }, koledar);
  await zZanko([NACRT], async (o) => {
    await o.okno({ vrsta: "cilj", besedilo: "Pokaži teden" });
    const v = await o.vprasanje();
    await ukazSKanala(o.root, o.kanal(), `[zaslon:samo_prvi]\n${v.id}\n${v.zgostitev}`, ANA, "tipkano");
    const drugo = await o.vprasanje(v.id);
    assert.notEqual(drugo.id, v.id);
    assert.deepEqual(imena(o.izvedeno), ["Naslednji"], "drugih klikov brez novega dovoljenja ni");
  }, koledar);
  // obrazec je ista vrsta vprasanja: telefon vidi vsa polja in celo besedilo
  const polje = (id: string, ime: string) => ({ id, vloga: "entry", ime, obseg: [10, 10, 40, 20], polje: true, znakov: 0, besedilo: "", klik: true });
  if ("NAJVEC_POLJ" in zanka) await zZanko(["[[korak: obrazec 1 | Miha Vzorec || 2 | Rabim omaro]]"], async (o) => {
    await o.okno({ vrsta: "cilj", besedilo: "Izpolni povpraševanje" });
    const v = await o.vprasanje();
    assert.deepEqual([v.orodje, v.odrezano], ["zaslon_nacrt_prvi", false]);
    for (const x of ["»Povpraševanje«", "polje »Ime in priimek«: »Miha Vzorec«", "polje »Sporočilo«: »Rabim omaro«"]) assert.ok(v.predogled.includes(x), `manjka ${x}: ${v.predogled}`);
    await telefonOdgovor(o.root, v.id, "dovoli", v.zgostitev, ANA);
    await o.dokler(() => o.izvedeno.length === 2, "obe polji sta izpolnjeni");
  }, { drevo: { okno: "Povpraševanje", kljuc: "9", pid: 90, elementi: [polje("i", "Ime in priimek"), polje("s", "Sporočilo")] } });
});

test("prava zanka: slika okna gre modelu sele, ko jo telefon dobi in dovoli; besedilo pove prejemnika", { skip: skip || (typeof zanka.predogledZanke === "function" ? false : "zanka nima predogledZanke") }, async () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUg==", "base64");
  const poslano: unknown[] = [];
  const okno = { xid: "101", pid: 7, razred: "LibreCAD", naslov: "Načrt", obseg: [0, 0, 100, 80] };
  const slika = { pripravi: async () => ({ png, okno, ponudnik: "Gemini 2.5 Flash" }), tocka: async (s: unknown) => (poslano.push(s), { x: 10, y: 10, opis: "gumb" }), enaka: async () => true };
  const beriDrevo = async () => ({ okno: "Načrt", kljuc: "101", pid: 7, razred: "LibreCAD", brezDrevesa: true, elementi: [] });
  await zZanko([KLIK], async (o) => {
    await o.okno({ vrsta: "cilj", besedilo: "Odpri načrt" });
    const v = await o.vprasanje();
    assert.equal(v.orodje, "zaslon_slika");
    assert.match(v.predogled, /Prejemnik: Gemini 2\.5 Flash/);
    const dovoli = () => ukazSKanala(o.root, o.kanal(), `[zaslon:dovoli_sliko]\n${v.id}\n${v.zgostitev}\n${createHash("sha256").update(png).digest("hex")}`, ANA, "tipkano");
    await assert.rejects(dovoli(), Error, "slike telefon se ni dobil");
    const s = slikaVprasanja(o.root, v.id, ANA);
    assert.ok("png" in s);
    s.konec();
    assert.deepEqual([s.png, poslano.length], [png, 0]);
    await dovoli();
    await o.dokler(() => poslano.length === 1, "slika gre modelu enkrat");
    assert.deepEqual(slikaVprasanja(o.root, v.id, ANA), { napaka: "ni" });
    const zapis = (await readFile(path.join(o.root, "vprasanja-agentov-odlocitve.jsonl"), "utf8")).trim().split("\n").map((x) => JSON.parse(x) as { odlocitev: string; kdo: string });
    assert.deepEqual(zapis.filter((x) => x.odlocitev === "dovoli").map((x) => x.kdo), [`naprava:${ANA}`]);
  }, { slika, beriDrevo });
  // dovoljenja ni mogoce zapisati: slika ne gre modelu
  poslano.length = 0;
  await zZanko([KLIK], async (o) => {
    await mkdir(path.join(o.root, "vprasanja-agentov-odlocitve.jsonl"));
    await o.okno({ vrsta: "cilj", besedilo: "Odpri načrt" });
    const v = await o.vprasanje();
    const s = slikaVprasanja(o.root, v.id, ANA);
    assert.ok("png" in s);
    s.konec();
    await assert.rejects(ukazSKanala(o.root, o.kanal(), `[zaslon:dovoli_sliko]\n${v.id}\n${v.zgostitev}\n${createHash("sha256").update(png).digest("hex")}`, ANA, "tipkano"), /ni sprejela/);
    const znova = await o.vprasanje(v.id);
    assert.deepEqual([poslano.length, znova.orodje, o.stanje().faza], [0, "zaslon_slika", "caka_potrditev"]);
  }, { slika, beriDrevo });
});

test("prava zanka: ustavi s telefona med razmislekom modela", { skip }, () => {
  let spusti: (v: string) => void = () => undefined;
  return zZanko([() => new Promise<string>((r) => (spusti = r)), KONEC], async (o) => {
    await o.okno({ vrsta: "cilj", besedilo: "Pošlji pismo" });
    await o.dokler(() => o.sporocila.length === 1, "model razmislja");
    await ustaviKanal(o.root, o.kanal());
    spusti(KLIK);
    await o.tek();
    assert.equal(o.stanje().faza, "ustavljeno");
    assert.equal(o.izvedeno.length, 0);
    assert.equal(o.odprta().length, 0);
  });
});

test("zagon.server.ts priklopi most natanko enkrat in pred telefonom; napaka zagona ne ustavi", async () => {
  const vir = await readFile(new URL("./zagon.server.ts", import.meta.url), "utf8");
  assert.equal(vir.split("poveziZaslonSTelefonom(").length - 1, 1);
  assert.ok(vir.indexOf("poveziZaslonSTelefonom(") < vir.indexOf("await uskladiAsistenta(dir)"));
  assert.match(vir, /poveziZaslonSTelefonom\(resolveDataDir\(dir\), z\)\)\n\s*\.catch\(/);
});
