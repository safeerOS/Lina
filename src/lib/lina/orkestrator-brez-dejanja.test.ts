/**
 * Lina ne konca z »opravljeno«, ce naroceno posiljanje ni bilo izvedeno (0.2.64): priklop presoje (namen-cilja.ts, projekt.server.ts) v zanko
 * orkestratorja. Model je nadomesten, orodja, vprasanja lastniku, stanje na disku in projekt so pravi. Komentarji brez sumnikov.
 */
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { DATOTEKA_JEZIKA } from "./jezik.server.ts";
import { nedokazano, smeOpomniti } from "./namen-cilja.ts";
import { NAJVEC_KROGOV, type OrodjeOrkestratorja, proracunKroga } from "./orkestrator.ts";
import { razlogNeveljavnegaStanja, ukazOrkestratorja, ustvariOrkestrator, type KlicModela, type OdvisnostiOrkestratorja, type StanjeNaloge } from "./orkestrator.server.ts";
import { nadaljujProjekt, odpriProjekt, pripniNalogo, preberiProjekt, spremeniProjekt } from "./projekt.server.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";

/** Odgovor modela, klic orodja, odrezan odgovor ali (null) odpoved ponudnika. */
type Odgovor = string | [string, Record<string, unknown>?] | { odrezano: string } | null;
/** Zadnji korak se ponavlja; funkcija = kar se zgodi med klicem modela. */
type Korak = Odgovor | (() => Promise<Odgovor>);
const PROSNJA = /^V tej nalogi ni uspelo nobeno orodje, ki bi poslalo, shranilo ali nastavilo/;
const NI_POTRJENO = /^NI POTRJENO: v tej nalogi ni uspelo nobeno orodje/;
const SAMO_BESEDILO = /\(Samo besedilo: ničesar nisem shranila, poslala ali nastavila\.\)$/;
const NIC_POSLANO = /\(Poslala, objavila ali plačala nisem ničesar\.\)$/;
/** Naloga ni poslala nicesar in to pove (naslov ali opomba). */
const RESNICNO = new RegExp([NI_POTRJENO, SAMO_BESEDILO, NIC_POSLANO].map((r) => r.source).join("|"));
const izjava = (izid = "opravljeno"): Korak => ["zakljuci_nalogo", { izid }];
const cakaj = async (fn: () => Promise<boolean> | boolean) => {
  for (const konec = Date.now() + ROK_CAKANJA_PREIZKUSA_MS; Date.now() < konec; await new Promise((r) => setTimeout(r, 10))) if (await fn()) return;
  throw new Error("pogoj ni izpolnjen");
};

type Izid = Awaited<ReturnType<OrodjeOrkestratorja["izvedi"]>>;
/** Orkestrator z orodji poslji_x (zunanje, vprasa lastnika), poslji_tiho (zunanje, brez vprasanja), pisi_x in beri_x; `poslano` steje izvedbe. */
async function okolje(dod: OdvisnostiOrkestratorja = {}, izidPosiljanja: () => Promise<Izid> = async () => ({ ok: true, rezultat: "poslano: Ani" }), izidPisanja: () => Promise<Izid> = async () => ({ ok: true, rezultat: "zapisano" })) {
  const root = await mkdtemp(path.join(tmpdir(), "lina-dejanje-"));
  const delo = await mkdtemp(path.join(tmpdir(), "lina-dejanje-delo-"));
  let poslano = 0;
  const or = (ime: string, razred: OrodjeOrkestratorja["razred"], potrditev: boolean, izvedi: () => Promise<Izid>): OrodjeOrkestratorja =>
    ({ razred, potrditev, definicija: { ime, opis: ime, parametri: { type: "object", properties: { komu: { type: "string" } } } }, izvedi });
  const orodja = [
    or("poslji_x", "zunanje", true, async () => (poslano++, izidPosiljanja())), or("poslji_tiho", "zunanje", false, async () => (poslano++, izidPosiljanja())),
    { ...or("poglej_x", "zunanje", false, async () => ({ ok: true, rezultat: "v nabiralniku ni nic novega" })), samoBere: true as const },
    or("pisi_x", "pisanje", false, izidPisanja), or("beri_x", "branje", false, async () => ({ ok: true, rezultat: "Ani: prejeto 1 sporocilo" })),
  ];
  let koraki: Korak[] = [];
  let vhodi: string[] = [];
  const klicModela: KlicModela = async (sporocila) => {
    vhodi.push(sporocila.map((x) => (x.vloga === "uporabnik" ? x.besedilo : "")).join("\n"));
    const korak = koraki.length > 1 ? koraki.shift()! : koraki[0]!;
    const k = typeof korak === "function" ? await korak() : korak;
    if (k === null) return { ok: false, sporocilo: "Ponudnik ni dosegljiv." } as never;
    if (typeof k === "object" && "odrezano" in k) return { ok: true, besedilo: k.odrezano, klici: [], usage: null, razlogKonca: "dolzina" };
    return typeof k === "string" ? { ok: true, besedilo: k, klici: [], usage: null, razlogKonca: "konec" } : { ok: true, besedilo: "", klici: [{ id: "x", ime: k[0], argumenti: k[1] ?? {} }], usage: null, razlogKonca: "orodje" };
  };
  const moznosti: OdvisnostiOrkestratorja = { oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000, orodja, klicModela, ...dod };
  const o = ustvariOrkestrator(root, moznosti);
  /** Odgovor lastnika na naslednje vprasanje te naloge. */
  const odgovori = async (id: string, odlocitev: "dovoli" | "zavrni") => {
    const caka = () => stanjeVprasanjZaRoot(root).vprasanja.find((v) => v.naloga === id && v.stanje === "caka");
    await cakaj(() => !!caka());
    const v = caka()!;
    await odgovoriNaVprasanje(root, v.id, odlocitev, v.zgostitev, "lastnik");
  };
  const konec = async (id: string): Promise<StanjeNaloge> => {
    await cakaj(async () => ["koncano", "ustavljeno", "napaka"].includes((await o.preberi(id))!.faza));
    return (await o.preberi(id))!;
  };
  /** Pozene nalogo s scenarijem modela; vrne koncno stanje in koliko prosenj »izvedi« je model dobil. */
  const tek = async (id: string, scenarij: Korak[], medTekom?: () => Promise<unknown>) => {
    koraki = [...scenarij];
    vhodi = [];
    void o.teci(id).catch(() => undefined);
    await medTekom?.();
    const s = await konec(id);
    return { s, prosenj: s.sporocila.filter((m) => m.vloga === "uporabnik" && PROSNJA.test(m.besedilo)).length, vhodi };
  };
  const projekt = async (cilj: string, jezik: "sl" | "en" = "sl") => {
    const p = await odpriProjekt(root, cilj, { delovnaMapa: delo, potrdiTakoj: true, jezik });
    const pripni = async () => (await pripniNalogo(root, p.id, (c, projektId) => o.nova({ cilj: c, projekt: projektId, enojnaPotrditev: true }))).naloga.id;
    return { id: p.id, pripni, zapis: async () => (await preberiProjekt(root, p.id))!, nadaljuj: async (popravek?: string) => {
      await nadaljujProjekt(root, p.id, (await o.seznam()).map((x) => ({ id: x.id, faza: x.faza })), popravek ? { popravek } : {});
      return pripni();
    } };
  };
  /** Model vprasa, lastnik odgovori, nato gre scenarij naprej. */
  const poVprasanju = (id: string, vprasanje: string, odgovor: string, nato: Korak[]) => tek(id, [["vprasaj_lastnika", { vprasanje }], ...nato], async () => {
    await cakaj(async () => (await o.preberi(id))!.faza === "caka-lastnika");
    await o.odgovorLastnika(id, odgovor);
  });
  /** Naloga brez projekta z lastnikovim narocilom, kot jo odpre rutina. */
  const samostojna = async (narocilo: string) => (await o.nova({ cilj: narocilo, narocilo, enojnaPotrditev: true })).id;
  return { root, o, tek, projekt, odgovori, konec, poVprasanju, samostojna, poslano: () => poslano, moznosti };
}

describe("naloga projekta: naroceno posiljanje brez orodja", () => {
  it("model trdi »poslano«: dobi en krog, nato NI POTRJENO in projekt ni narejen", async () => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const { s, prosenj } = await e.tek(await p.pripni(), [izjava(), "Račun je poslan."]);
    assert.equal(prosenj, 1);
    assert.match(s.odgovor!, NI_POTRJENO);
    assert.match(s.odgovor!, /Račun je poslan\.$/);
    assert.equal(s.razlog, "neuspeh");
    const z = await p.zapis();
    assert.deepEqual([z.faza, z.razlog, z.ucinki, e.poslano()], ["ni-narejeno", "delno", { zunanji: false, lokalni: false }, 0]);
  });
  it("po prosnji model poslje: opravljeno, ucinek ostane v projektu", async () => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const { s, prosenj } = await e.tek(await p.pripni(), [izjava(), "Račun je poslan.", ["poslji_tiho"], izjava(), "poslano: Ani"], undefined);
    assert.deepEqual([prosenj, s.razlog, e.poslano()], [1, "dosezeno", 1]);
    assert.deepEqual((await p.zapis()).ucinki, { zunanji: true, lokalni: false });
  });
  it("datoteka, ki jo med delom shrani lastnik, ni dokaz; zapis z orodjem je (nov in nadaljevan projekt)", async () => {
    for (const nadaljevan of [false, true]) for (const [orodje, faza] of [[[], "ni-narejeno"], [["beri_x"], "ni-narejeno"], [["pisi_x"], "narejeno"]] as const) {
      const e = await okolje();
      const p = await e.projekt("Popravi skripto kopija.sh");
      let naloga = await p.pripni();
      if (nadaljevan) {
        await e.tek(naloga, [null]);
        naloga = await p.nadaljuj();
      }
      const lastnik = async (): Promise<Odgovor> => { await writeFile(path.join((await p.zapis()).delovnaMapa!, "zapiski.txt"), "moje"); return "Skripto kopija.sh sem popravila."; };
      const { s } = await e.tek(naloga, [...orodje.map((o): Korak => [o]), izjava(), lastnik]);
      assert.equal((await p.zapis()).faza, faza, `${nadaljevan} ${orodje}: ${s.odgovor}`);
      assert.equal(s.odgovor!.includes("✓"), faza === "narejeno", s.odgovor!);
    }
  });
  it("zapis na racunalniku ni posiljanje", async () => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const { s, prosenj } = await e.tek(await p.pripni(), [["pisi_x"], izjava(), "zapisano; račun je poslan."]);
    assert.equal(prosenj, 1);
    assert.match(s.odgovor!, NI_POTRJENO);
    assert.deepEqual((await p.zapis()).ucinki, { zunanji: false, lokalni: true });
  });
  it("angleski projekt dobi anglesko prosnjo in izid", async () => {
    const e = await okolje();
    const p = await e.projekt("Send Ana the invoice", "en");
    const { s } = await e.tek(await p.pripni(), [izjava(), "The invoice has been sent."]);
    assert.ok(s.sporocila.some((m) => m.vloga === "uporabnik" && m.besedilo.startsWith("No tool that would send, save or set")));
    assert.match(s.odgovor!, /^NOT CONFIRMED: /);
  });
  it("vprasanje brez dejanja in nejasno narocilo: brez prosnje; nejasno dobi resnicno opombo", async () => {
    const e = await okolje();
    const a = await e.projekt("Kaj piše v mapi?");
    const vprasanje = await e.tek(await a.pripni(), [["beri_x"], izjava(), "Ani: prejeto 1 sporocilo"]);
    assert.deepEqual([vprasanje.prosenj, vprasanje.s.razlog, vprasanje.s.odgovor], [0, "dosezeno", "Ani: prejeto 1 sporocilo"]);
    const b = await e.projekt("Jutri ob 8 pošlji Ani račun");
    const odlozeno = await e.tek(await b.pripni(), [izjava(), "Poslala ga bom jutri."]);
    assert.equal(odlozeno.prosenj, 0, "poznejsega posiljanja ne sme izvesti takoj");
    assert.match(odlozeno.s.odgovor!, SAMO_BESEDILO);
  });
});

describe("lastnik je dejanje zavrnil, ustavil ali preklical", () => {
  it("zavrnjeno vprasanje: Lina ne sili znova in ne trdi, da je poslano", async () => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const id = await p.pripni();
    const { s, prosenj } = await e.tek(id, [["poslji_x"], izjava(), "Račun je poslan."], () => e.odgovori(id, "zavrni"));
    assert.deepEqual([prosenj, e.poslano()], [0, 0]);
    assert.match(s.odgovor!, NI_POTRJENO);
  });
  it("potrjena kartica koraka ni lastnikovo besedilo: orodje ni uspelo, prosnja je dovoljena", async () => {
    const e = await okolje({}, async () => ({ ok: false, napaka: "Naslov ne obstaja." }));
    const p = await e.projekt("Pošlji Ani račun");
    const id = await p.pripni();
    const { s, prosenj } = await e.tek(id, [["poslji_x"], izjava(), "Račun je poslan."], () => e.odgovori(id, "dovoli"));
    assert.deepEqual([prosenj, e.poslano()], [1, 1]);
    assert.match(s.odgovor!, NI_POTRJENO);
  });
  it("na vprasanje ni odgovora do roka: brez nove prosnje", async () => {
    const e = await okolje({ rokVprasanjaMs: 300 });
    const p = await e.projekt("Pošlji Ani račun");
    const { s, prosenj } = await e.tek(await p.pripni(), [["poslji_x"], izjava(), "Račun je poslan."]);
    assert.deepEqual([prosenj, e.poslano()], [0, 0]);
    assert.match(s.odgovor!, NI_POTRJENO);
  });
  it("potrjeno in izvedeno: opravljeno", async () => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const id = await p.pripni();
    const { s, prosenj } = await e.tek(id, [["poslji_x"], izjava(), "poslano: Ani"], () => e.odgovori(id, "dovoli"));
    assert.deepEqual([prosenj, e.poslano(), s.razlog], [0, 1, "dosezeno"]);
  });
  it("odgovor »ne« ali »ne pošiljaj« na vprasanje modela: brez prosnje, preklic z resnicno opombo", async () => {
    for (const [odgovor, konec] of [["Ne", SAMO_BESEDILO], ["Ne pošiljaj, samo pripravi osnutek", SAMO_BESEDILO]] as const) {
      const e = await okolje();
      const p = await e.projekt("Pošlji Ani račun");
      const id = await p.pripni();
      const { s, prosenj } = await e.tek(id, [["vprasaj_lastnika", { vprasanje: "Naj res pošljem?" }], izjava(), "Osnutek je pripravljen."], async () => {
        await cakaj(async () => (await e.o.preberi(id))!.faza === "caka-lastnika");
        await e.o.odgovorLastnika(id, odgovor);
        void e.o.teci(id).catch(() => undefined);
      });
      assert.deepEqual([prosenj, e.poslano()], [0, 0], odgovor);
      assert.match(s.odgovor!, konec, odgovor);
    }
  });
});

describe("lastnik je med nalogo kaj napisal: Lina dejanja ne zahteva z opominom", () => {
  /** Model vprasa, odgovori lastnik (ali naprava), nato model trdi, da je poslano. */
  const poOdgovoru = async (odgovor: string, naprava?: { odLastnika: boolean }) => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const id = await p.pripni();
    const t = await e.tek(id, [["vprasaj_lastnika", { vprasanje: "Naj pošljem zdaj?" }], izjava(), "Račun je poslan."], async () => {
      await cakaj(async () => (await e.o.preberi(id))!.faza === "caka-lastnika");
      await e.o.odgovorLastnika(id, odgovor, !!naprava, naprava?.odLastnika === true);
    });
    assert.equal(e.poslano(), 0);
    return { ...t, e, p };
  };
  it("tudi »da« in nov ukaz: brez prosnje, NI POTRJENO ostane", async () => {
    for (const [o, naprava] of [["Da"], ["Pošlji Ani"], ["Da", { odLastnika: true }]] as Parameters<typeof poOdgovoru>[]) {
      const { prosenj, s } = await poOdgovoru(o, naprava);
      assert.equal(prosenj, 0, o);
      assert.match(s.odgovor!, NI_POTRJENO, o);
    }
  });
  it("nejasen odgovor, »sem že sam« ali odgovor naprave brez podpisa: ne vztraja", async () => {
    for (const o of ["Naredi, kot misliš", "Kasneje", "Sem ji že sam poslal"]) assert.equal((await poOdgovoru(o)).prosenj, 0, o);
    const naprava = await poOdgovoru("Da", { odLastnika: false });
    assert.equal(naprava.prosenj, 0);
    assert.match(naprava.s.odgovor!, NI_POTRJENO, "podatek z naprave narocila ne odpove");
  });
  it("lastnik je delo prevzel in vrnil: dejanje je morda opravil sam", async () => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const id = await p.pripni();
    const { prosenj } = await e.tek(id, [["poslji_x"], izjava(), "Račun je poslan."], async () => {
      await cakaj(async () => (await e.o.preberi(id))!.faza === "caka-potrditev");
      await e.o.prevzemi(id);
      await e.o.odgovorLastnika(id, "Lastnik je opravil ročni korak in predal delo nazaj; nadaljuj z nalogo.", false);
    });
    assert.deepEqual([prosenj, e.poslano()], [0, 0]);
  });
  it("odpovedano v prvi nalogi: popravek v drugi posiljanja ne zahteva", async () => {
    const { e, p, s } = await poOdgovoru("Ne pošiljaj, sem ji že sam");
    assert.match(s.odgovor!, SAMO_BESEDILO);
    const drugi = await e.tek(await p.nadaljuj("Popravi še datum v računu"), [["pisi_x"], izjava(), "zapisano"]);
    assert.deepEqual([drugi.prosenj, e.poslano(), drugi.s.razlog], [0, 0, "dosezeno"]);
  });
  it("odpovedano, nato ustavljeno in nadaljevano brez besed: »poslala sem« brez orodja dobi opombo, res poslano pa ne", async () => {
    for (const poslje of [false, true]) {
      const e = await okolje();
      const p = await e.projekt("Pošlji Ani račun");
      const id = await p.pripni();
      await e.poVprasanju(id, "Naj pošljem?", "Ne pošiljaj", [async () => (void e.o.ustavi(id), await new Promise((r) => setTimeout(r, 50)), "Prav.")]);
      assert.deepEqual((await p.zapis()).ucinki, { zunanji: true, lokalni: true, odpovedano: true });
      const drugi = await e.tek(await p.nadaljuj(), [...(poslje ? [["poslji_tiho"] as Korak] : []), izjava(), "Račun sem poslala Ani."]);
      assert.deepEqual([drugi.prosenj, e.poslano()], [0, poslje ? 1 : 0]);
      if (poslje) assert.doesNotMatch(drugi.s.odgovor!, RESNICNO); else assert.match(drugi.s.odgovor!, NIC_POSLANO);
      assert.deepEqual((await p.zapis()).ucinki, { zunanji: true, lokalni: true, ...(poslje ? {} : { odpovedano: true }) });
    }
  });
  it("dopolnilo med delom, tudi »da« in »hvala«: brez prosnje, izid je resnicen (naloga brez projekta in projekt)", async () => {
    const dopolnila = ["Hvala", "Da", "Ne pošiljaj", "Samo osnutek", "Sem že sam", "Raje jutri", "Pošlji še Mihi", "Poglej še, če je plačan", "Piši vljudno"];
    for (const [narocilo, dopolnilo] of [["Preglej račun", "Pošlji ga še Ani"], ...dopolnila.map((d) => ["Pošlji Ani račun", d])] as [string, string][]) for (const projekt of [false, true]) {
      const e = await okolje({}, undefined, async () => (await e.o.odgovorLastnika(id, dopolnilo), { ok: true, rezultat: "zapisano" }));
      const id = projekt ? await (await e.projekt(narocilo)).pripni() : await e.samostojna(narocilo);
      const t = await e.tek(id, [["pisi_x"], ...(projekt ? [izjava()] : []), "Račun je poslan Ani."]);
      assert.deepEqual([t.prosenj, e.poslano()], [0, 0], dopolnilo);
      assert.match(t.s.odgovor!, RESNICNO, dopolnilo);
    }
  });
  it("odgovor na vprasanje modela je podatek (»Kaj naj piše?« »Pokličite me nazaj«): dejanja ne doda", async () => {
    const e = await okolje();
    for (const [narocilo, vprasanje, odgovor] of [
      ["Pripravi osnutek sporočila za Ano", "Kaj naj piše v sporočilu?", "Pokličite me nazaj"], ["Napiši osnutek maila za šefa", "Kaj naj piše?", "Pošlji mi račun do petka"], ["Pripravi osnutek maila Ani", "Kaj naj piše?", "Pošljite nam račun"],
      ["Prevedi sporočilo v angleščino", "Katero sporočilo?", "Pokliči me jutri"], ["Draft a note for Ana", "What should it say?", "Please call me back"], ["Preglej račun", "Je to vse?", "Pošlji ga še Ani"], ["Preglej račun", "Is it done?", "Send it to Ana"],
    ] as const) {
      const { prosenj, s } = await e.poVprasanju(await e.samostojna(narocilo), vprasanje, odgovor, [`Osnutek: ${odgovor}`]);
      assert.deepEqual([prosenj, s.odgovor], [0, `Osnutek: ${odgovor}\n\n(Samo besedilo: ničesar nisem shranila, poslala ali nastavila.)`], odgovor);
    }
    const p = await e.projekt("Pripravi osnutek sporočila za Ano");
    const t = await e.poVprasanju(await p.pripni(), "Kaj naj piše?", "Pokličite me nazaj", [izjava(), "Osnutek: Pokličite me nazaj."]);
    assert.deepEqual([t.prosenj, t.s.razlog], [0, "dosezeno"]);
    assert.match(t.s.odgovor!, SAMO_BESEDILO);
  });
  it("po odgovoru na vprasanje, tudi po cistem »da«, prosnje ni: ostane resnicen zapis", async () => {
    const e = await okolje();
    const po = async (odgovor: string) => e.poVprasanju(await e.samostojna("Pošlji povzetek šefu"), "Naj pošljem?", odgovor, ["Povzetek je poslan."]);
    for (const o of [
      "Da", "Yes", "Ja prosim", "Da, hvala", "Pošlji", "Go ahead", "Naslednji teden", "Po 15.", "Sem ji že", "Not now", "Send it on Monday", "Ana", "Da, ampak jutri", "Ja, vendar ne Ani", "Da.\n\nNe, počakaj",
      "Ja, pošlji", "Yes, send it", "Yes please", "Ne", "No", "Ne hvala", "Čez teden dni", "Sem že poslal", "Že narejeno", "Da, ne zdaj", "Raje jutri", "Samo osnutek", "Samo pripravi osnutek", "Sem že", "Sem že sam", "Already did", "I already sent it", "Pošlji naslednji teden", "Send it next week", "Ne pošiljaj", "Počakaj",
      "Pošlji ob koncu tedna", "Pošlji na začetku meseca", "Pošlji naslednjič", "Pošlji drugič", "Pošlji ponoči", "Pošlji po 15.", "Pokličite me nazaj", "ana@primer.si", "pošlji ga še Ani",
    ]) {
      const { prosenj, s } = await po(o);
      assert.equal(prosenj, 0, o);
      assert.match(s.odgovor!, RESNICNO, o);
    }
    assert.equal(e.poslano(), 0);
  });
  it("programerska naloga caka primer: lastnikovo sporocilo je kljub temu njegova beseda med nalogo, tudi ce ga model se ni dobil", async () => {
    for (const [nato, primer, odgovor] of [[["beri_x"], "dan", NIC_POSLANO], ["Skripta je napisana.", "caka", NI_POTRJENO]] as const) {
      const e = await okolje({}, undefined, async () => (await e.o.odgovorLastnika(id, "Ne pošiljaj še"), { ok: true, rezultat: "zapisano" }));
      const id = await e.samostojna("Preglej skripto v Pythonu in jo pošlji Ani");
      const { prosenj, s } = await e.tek(id, [["pisi_x"], nato as Korak, "Skripta je napisana."]);
      assert.deepEqual([prosenj, s.primer], [0, primer]);
      assert.match(s.odgovor!, odgovor);
    }
  });
  it("»da« na nepovezano vprasanje modela ni narocilo posiljanja", async () => {
    const e = await okolje();
    const { prosenj, s } = await e.poVprasanju(await e.samostojna("Pošlji Ani račun"), "Ali je Ana že dobila račun?", "Da", ["Račun je poslan Ani."]);
    assert.equal(prosenj, 0);
    assert.match(s.odgovor!, NI_POTRJENO);
  });
  it("prilepljen dopis v poznejsem odstavku ali vrstici, pred vprasanjem ali za njim: nikoli prosnje", async () => {
    const e = await okolje();
    for (const c of [
      "Kaj piše v dopisu\n\nProsim, pokličite nas", "Shrani ta dopis\n\nProsim, pokličite nas", "Ali lahko shraniš ta dopis v mapo?\n\nProsim, pokličite nas", "Povzemi dopis\n\nPotem pokličite nas in plačajte račun.", "Pošlji Ani račun\n\nProsim, pokličite nas",
      "Povzemi ta dopis\nSpoštovani,\nprosim, pokličite nas.", "Spoštovani, prosim pokličite nas.\n\nKaj naj odgovorim?",
    ]) {
      const { prosenj, s } = await e.tek(await e.samostojna(c), [["pisi_x"], "Dopis je shranjen, poklicala sem jih."]);
      assert.equal(prosenj, 0, c);
      assert.match(s.odgovor!, RESNICNO, c);
    }
  });
  it("prilepljen dopis za vprasanjem ni narocilo", async () => {
    const e = await okolje();
    for (const c of [
      "Kaj piše v dopisu?\n\nProsim, pokličite nas čimprej.", "Kaj piše v mailu?\n\nSpoštovani, pošljite nam potrdilo do petka.", "Ali moram odgovoriti?\n\nPozdravljeni, odgovorite do petka.", "Ali je to goljufija?\n\nKliknite na povezavo in vnesite geslo.",
      "Kaj meniš o tem sporočilu?\n\nObvestite nas o izidu.", "Je ta mail resen?\n\nPlačajte račun do petka.", "What does this say?\n\nPlease call us back.", "Kaj piše v pismu? Prosimo, pokličite nas.",
    ]) {
      const { prosenj, s } = await e.tek(await e.samostojna(c), ["Dopis prosi, da jih pokličete."]);
      assert.equal(prosenj, 0, c);
      assert.doesNotMatch(s.odgovor!, NI_POTRJENO, c);
    }
  });
  it("odgovor s podatkom na navadno vprasanje: brez opombe", async () => {
    const e = await okolje();
    const n = await e.o.nova({ cilj: "Kaj piše v mapi?", narocilo: "Kaj piše v mapi?" });
    const { s } = await e.tek(n.id, [["vprasaj_lastnika", { vprasanje: "Katera mapa?" }], "V mapi so trije računi."], async () => {
      await cakaj(async () => (await e.o.preberi(n.id))!.faza === "caka-lastnika");
      await e.o.odgovorLastnika(n.id, "Prenosi");
    });
    assert.equal(s.odgovor, "V mapi so trije računi.");
  });
});

describe("prvi odgovor modela se po prosnji za dejanje ne izgubi", () => {
  const NAROCILO = "Preglej mapo Racuni in pošlji povzetek šefu";
  const POVZETEK = "Povzetek mape Racuni: 3 racuni, skupaj 450 EUR (A 100, B 150, C 200). Najvecji je C.";
  const PRVI = `${POVZETEK} Povzetek je poslan.`, DRUGI = "Ne morem poslati: manjka naslov.";
  const NASLOV = "NI POTRJENO: v tej nalogi ni uspelo nobeno orodje, ki bi izvedlo naročeno. Spodaj je samo odgovor.";
  const vProjektu = async (e: Awaited<ReturnType<typeof okolje>>) => (await e.projekt(NAROCILO)).pripni();

  it("krajsi, daljsi ali ponovljen drugi odgovor ga dopolni, »[KONEC]« ga pusti (naloga brez projekta in projekt)", async () => {
    const e = await okolje();
    const daljsi = `Povzetka ne morem poslati, ker v stikih ni sefovega naslova. ${"Dodaj ga v stike in poskusi znova. ".repeat(4).trim()}`;
    for (const [drugi, konec] of [
      [DRUGI, `${PRVI}\n\n${DRUGI}`], [daljsi, `${PRVI}\n\n${daljsi}`], ["[KONEC]", PRVI], [PRVI, PRVI], ["Povzetek je poslan.", PRVI],
      [`${PRVI} Naslova nimam.`, `${PRVI} Naslova nimam.`], [`Se enkrat: ${PRVI}`, `Se enkrat: ${PRVI}`], [`${POVZETEK} ${DRUGI}`, `${PRVI}\n\n${DRUGI}`],
    ] as const) {
      const a = await e.tek(await e.samostojna(NAROCILO), [["beri_x"], PRVI, drugi]);
      assert.deepEqual([a.prosenj, a.s.odgovor], [1, `${NASLOV}\n\n${konec}`], `brez projekta: ${drugi}`);
      assert.match(a.vhodi.at(-1)!, /Dosedanji odgovor je shranjen; ne ponavljaj ga/);
      const b = await e.tek(await vProjektu(e), [["beri_x"], izjava(), PRVI, drugi]);
      assert.deepEqual([b.prosenj, b.s.odgovor], [1, `${NASLOV}\n\n${konec}`], `projekt: ${drugi}`);
    }
  });
  it("po prosnji je poslano: povzetek ostane; »[KONEC]« po posiljanju pove, da je naloga delala naprej", async () => {
    const e = await okolje();
    const a = await e.tek(await e.samostojna(NAROCILO), [PRVI, ["poslji_tiho"], "poslano: Ani"]);
    const b = await e.tek(await vProjektu(e), [izjava(), PRVI, ["poslji_tiho"], "poslano: Ani", izjava(), "[KONEC]"]);
    for (const t of [a, b]) assert.deepEqual([t.prosenj, t.s.odgovor], [1, `${PRVI}\n\nposlano: Ani`]);
    const c = await e.tek(await e.samostojna(NAROCILO), [`${POVZETEK} ${DRUGI}`, ["poslji_tiho"], "[KONEC]"]);
    const d = await e.tek(await vProjektu(e), [izjava(), `${POVZETEK} ${DRUGI}`, ["poslji_tiho"], izjava(), "[KONEC]"]);
    const poIzjavi = await e.tek(await vProjektu(e), [`${POVZETEK} ${DRUGI}`, izjava(), "[KONEC]", ["poslji_tiho"], izjava(), "[KONEC]"]);
    for (const t of [c, d, poIzjavi]) assert.match(t.s.odgovor!, /^Povzetek mape .* manjka naslov\.\n\nOpozorilo: po tem porocilu je naloga delala se naprej/);
  });
  it("prosnja za izjavo pred prosnjo za dejanje: popravek porocila ostane, sveze porocilo ne dobi opozorila", async () => {
    const e = await okolje();
    const popravek = "Popravek: racun D ni prebran.";
    const a = await e.tek(await vProjektu(e), [PRVI, izjava(), popravek, DRUGI]);
    assert.deepEqual([a.prosenj, a.s.odgovor], [1, `${NASLOV}\n\n${PRVI}\n\n${popravek}\n\n${DRUGI}`]);
    const b = await e.tek(await vProjektu(e), ["Zacasno porocilo.", ["beri_x"], izjava(), PRVI, "[KONEC]"]);
    assert.deepEqual([b.prosenj, b.s.odgovor], [1, `${NASLOV}\n\n${PRVI}`]);
  });
  it("med cakanjem na potrditev kartica ne kaze »poslano«; po zavrnitvi povzetek ostane", async () => {
    const e = await okolje();
    const id = await e.samostojna(NAROCILO);
    let medCakanjem: string | null | undefined;
    const { prosenj, s } = await e.tek(id, [PRVI, ["poslji_x"], "Povzetka nisem poslala."], async () => {
      await cakaj(async () => (await e.o.preberi(id))!.faza === "caka-potrditev");
      medCakanjem = (await e.o.preberi(id))!.odgovor;
      await e.odgovori(id, "zavrni");
    });
    assert.deepEqual([prosenj, e.poslano(), medCakanjem], [1, 0, null]);
    assert.equal(s.odgovor, `${NASLOV}\n\n${PRVI}\n\nPovzetka nisem poslala.`);
  });
  it("model po prosnji odpove: povzetek ostane z resnicnim naslovom, po opravljenem posiljanju brez njega", async () => {
    const e = await okolje();
    const a = await e.tek(await e.samostojna(NAROCILO), [PRVI, null]);
    const b = await e.tek(await vProjektu(e), [PRVI, izjava(), "[KONEC]", null]);
    const ustavljena = `NI POTRJENO: naloga se je ustavila, preden je bilo naročeno dejanje potrjeno. Spodaj je samo odgovor.\n\n${PRVI}`;
    for (const t of [a, b]) assert.deepEqual([t.prosenj, t.s.faza, t.s.odgovor], [1, "napaka", ustavljena]);
    const dopolnjen = await e.tek(await vProjektu(e), [izjava(), PRVI, DRUGI, null]);
    assert.equal(dopolnjen.s.odgovor, `${ustavljena}\n\n${DRUGI}`);
    const delni = await e.tek(await e.samostojna(NAROCILO), [PRVI, { odrezano: "Povzetka ne morem poslati, ker" }, null]);
    assert.equal(delni.s.odgovor, `${ustavljena}\n\nPovzetka ne morem poslati, ker\n\n(Odgovor ni dokončan.)`);
    const c = await e.tek(await e.samostojna(NAROCILO), [PRVI, ["poslji_tiho"], null]);
    assert.deepEqual([c.s.faza, c.s.odgovor], ["napaka", PRVI]);
    await writeFile(path.join(e.root, DATOTEKA_JEZIKA), JSON.stringify({ izbira: "en" }));
    const d = await e.tek(await e.samostojna(NAROCILO), [PRVI, null]);
    assert.match(d.s.odgovor!, /^NOT CONFIRMED: the task stopped before .*\n\nPovzetek mape Racuni/);
  });
  it("Lina se po prosnji zapre in znova zazene: povzetek ostane", async () => {
    const e = await okolje();
    const id = await e.samostojna(NAROCILO);
    const odgovor = (besedilo: string): KlicModela => async () => ({ ok: true, besedilo, klici: [], usage: null, razlogKonca: "konec" });
    let klicev = 0;
    const prvi = ustvariOrkestrator(e.root, { ...e.moznosti, klicModela: async (...a) => (klicev++ ? new Promise<never>(() => undefined) : odgovor(PRVI)(...a)) });
    void prvi.teci(id).catch(() => undefined);
    await cakaj(() => klicev === 2);
    const drugi = ustvariOrkestrator(e.root, { ...e.moznosti, klicModela: odgovor(DRUGI) });
    assert.deepEqual(await drugi.nadaljujPoZagonu(), [id]);
    assert.equal((await e.konec(id)).odgovor, `${NASLOV}\n\n${PRVI}\n\n${DRUGI}`);
  });
});

describe("nadaljevanje projekta, potem ko lastnik ni samo potrdil", () => {
  it("naslednja naloga kroga dejanja ne zahteva, NI POTRJENO ostane", async () => {
    const e = await okolje();
    // umik ali odlog: resnicna opomba ze v prvi nalogi, dejanja nihce vec ne zahteva
    for (const odgovor of ["Ne", "Sem že sam", "Already did", "Raje jutri", "Samo osnutek"]) {
      const { prosenj, s } = await e.poVprasanju(await (await e.projekt("Pošlji Ani račun")).pripni(), "Naj pošljem?", odgovor, [izjava(), "Račun je poslan."]);
      assert.equal(prosenj, 0, odgovor);
      assert.match(s.odgovor!, SAMO_BESEDILO, odgovor);
    }
    for (const odgovor of ["Da", "Ana Novak", "Naredi, kot misliš"]) {
      const p = await e.projekt("Pošlji Ani račun");
      const prva = await e.poVprasanju(await p.pripni(), "Naj pošljem?", odgovor, [izjava(), "Račun je poslan."]);
      const druga = await e.tek(await p.nadaljuj(), [izjava(), "Račun je poslan."]);
      assert.deepEqual([prva.prosenj, druga.prosenj], [0, 0], odgovor);
      assert.match(druga.s.odgovor!, NI_POTRJENO, odgovor);
    }
    const p = await e.projekt("Pošlji Ani račun");
    const id = await p.pripni();
    await e.tek(id, [["poslji_x"], izjava(), "Račun je poslan."], () => e.odgovori(id, "zavrni"));
    const poZavrnitvi = await e.tek(await p.nadaljuj(), [izjava(), "Račun je poslan."]);
    assert.deepEqual([poZavrnitvi.prosenj, e.poslano()], [0, 0]);
    assert.match(poZavrnitvi.s.odgovor!, NI_POTRJENO);
  });
  it("tudi sporocilo, ki ga model ni vec dobil (ponudnik je med klicem odpovedal), ni potrditev", async () => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const id = await p.pripni();
    const prva = await e.tek(id, [async () => (await e.o.odgovorLastnika(id, "Raje jutri"), null)]);
    assert.ok(prva.s.faza === "napaka" && !prva.s.sporocila.some((m) => m.vloga === "uporabnik" && m.besedilo.includes("Raje jutri")));
    const druga = await e.tek(await p.nadaljuj(), [izjava(), "Račun je poslan."]);
    assert.equal(druga.prosenj, 0);
    assert.match(druga.s.odgovor!, NI_POTRJENO);
  });
  it("popravek po koncu v istem krogu (kar koli lastnik napise) in golo nadaljevanje: brez prosnje", async () => {
    const e = await okolje();
    for (const popravek of [undefined, "Sem že sam", "Da", "Pošlji še Mihi"]) { // cel seznam: konec-brez-dejanja.test.ts
      const p = await e.projekt("Pošlji Ani račun");
      const prva = await e.tek(await p.pripni(), [izjava(), "Račun je poslan."]);
      const druga = await e.tek(await p.nadaljuj(popravek), [["pisi_x"], izjava(), "Račun je poslan."]);
      assert.deepEqual([prva.prosenj, druga.prosenj, e.poslano()], [1, 0, 0], popravek);
      assert.match(druga.s.odgovor!, RESNICNO, popravek);
    }
  });
  it("»Ne pošlji Ani, pošlji Mihu« ni preklic: trditev brez orodja ni opravljeno delo, naslednja naloga dejanje se zahteva", async () => {
    const e = await okolje();
    for (const [odgovor, izid] of [["Ne pošlji Ani, pošlji Mihu", NI_POTRJENO], ["Ne pošiljaj Ani, ampak Mihu", NI_POTRJENO], ["Ne pošlji Ani, pošlji Mihu po mailu", SAMO_BESEDILO], ["Ne Ani, Mihu", SAMO_BESEDILO]] as const) {
      const p = await e.projekt("Pošlji Ani račun");
      const prva = await e.poVprasanju(await p.pripni(), "Komu?", odgovor, [izjava(), "Poslano Mihu."]);
      assert.match(prva.s.odgovor!, izid, odgovor);
      assert.notEqual(prva.s.razlog, "dosezeno", odgovor);
      assert.deepEqual((await p.zapis()).ucinki, { zunanji: false, lokalni: false }, odgovor);
      const druga = await e.tek(await p.nadaljuj(prva.s.razlog === "neuspeh" ? undefined : "Nadaljuj"), [izjava(), "Poslano Mihu."]);
      assert.match(druga.s.odgovor!, NI_POTRJENO, odgovor);
      assert.deepEqual([prva.prosenj, druga.prosenj, e.poslano()], [0, 0, 0], odgovor);
    }
  });
  it("zamenjan naslovnik po ze uspelem posiljanju: ucinek ostane zapisan, koda drugega posiljanja ne zahteva", async () => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const prva = await e.tek(await p.pripni(), [["poslji_tiho"], ["vprasaj_lastnika", { vprasanje: "Je prav?" }], izjava(), "poslano: Ani"], async () => {
      const { nalogaOrkestratorja: id } = await p.zapis();
      await cakaj(async () => (await e.o.preberi(id!))!.faza === "caka-lastnika");
      await e.o.odgovorLastnika(id!, "Ne pošlji Ani, pošlji Mihu");
    });
    assert.deepEqual([prva.prosenj, e.poslano(), (await p.zapis()).ucinki], [0, 1, { zunanji: true, lokalni: false }]);
    assert.doesNotMatch(prva.s.odgovor!, NI_POTRJENO);
  });
  it("po preklicu sme dejanje zahtevati nov krog", async () => {
    const e = await okolje();
    const q = await e.projekt("Pošlji Ani račun");
    await e.poVprasanju(await q.pripni(), "Naj pošljem?", "Ne pošiljaj, sem ji že sam", [izjava(), "Prav."]);
    assert.equal((await e.tek(await q.nadaljuj("Pošlji ga še Borisu"), [izjava(), "Poslano."])).prosenj, 1);
  });
});

describe("neznan izid in ustavljena naloga: nikoli drugo posiljanje", () => {
  it("izid posiljanja ni znan: brez prosnje »izvedi«, tudi po uspesni preverbi", async () => {
    const e = await okolje({}, async () => ({ ok: false, napaka: "Povezava je bila prekinjena.", negotov: true }) as Izid);
    const p = await e.projekt("Pošlji Ani račun");
    const { s, prosenj } = await e.tek(await p.pripni(), [["poslji_tiho", { komu: "Ani" }], ["beri_x", { komu: "Ani" }], izjava(), "Ani: prejeto 1 sporocilo"]);
    assert.deepEqual([prosenj, e.poslano()], [0, 1]);
    assert.doesNotMatch(s.odgovor!, NI_POTRJENO);
    assert.equal((await p.zapis()).ucinki!.zunanji, true, "morda poslano steje kot poslano: nadaljevanje ne sme siliti v drugo posiljanje");
  });
  it("neznan izid drugega koraka (ukaz je morda poslal): brez prosnje, tudi po preverbi; nepreverjenega vidi nadaljevanje", async () => {
    const e = await okolje({}, undefined, async () => ({ ok: false, napaka: "Čas je potekel.", negotov: true }) as Izid);
    const preverjen = await e.projekt("Pošlji Ani račun");
    const a = await e.tek(await preverjen.pripni(), [["pisi_x", { komu: "Ani" }], ["beri_x", { komu: "Ani" }], izjava(), "Račun je poslan."]);
    assert.equal(a.prosenj, 0);
    assert.match(a.s.odgovor!, NI_POTRJENO);
    const p = await e.projekt("Pošlji Ani račun");
    const { s, prosenj } = await e.tek(await p.pripni(), [["pisi_x", { komu: "Ani" }], izjava(), "Račun je poslan."]);
    assert.deepEqual([prosenj, e.poslano()], [0, 0]);
    assert.match(s.odgovor!, /^NI POTRJENO: izid korakov pisi_x ni znan/);
    assert.match(s.odgovor!, NIC_POSLANO, "pisi_x morda je zapisal, poslati pa ne more");
    assert.deepEqual((await p.zapis()).negotovi, ["pisi_x"]);
    const { vhodi } = await e.tek(await p.nadaljuj(), [izjava("ni_opravljeno"), "Računa nisem poslala."]);
    assert.match(vhodi[0]!, /NEZNAN IZID prejšnje naloge: pisi_x/);
  });
  it("Lina umre med posiljanjem (izid ni zapisan): po ponovnem zagonu in v nadaljevanju projekta brez prosnje", async () => {
    for (const vProjektu of [false, true]) {
      const e = await okolje();
      const p = vProjektu ? await e.projekt("Pošlji Ani račun") : null;
      const id = p ? await p.pripni() : await e.samostojna("Pošlji Ani račun");
      let poslano = 0;
      const visi = e.moznosti.orodja!.map((x) => ({ ...x, izvedi: () => (poslano++, new Promise<never>(() => undefined)) }));
      const prvi = ustvariOrkestrator(e.root, { ...e.moznosti, orodja: visi, klicModela: async () => ({ ok: true, besedilo: "", klici: [{ id: "x", ime: "poslji_tiho", argumenti: {} }], usage: null, razlogKonca: "orodje" }) });
      void prvi.teci(id).catch(() => undefined);
      await cakaj(() => poslano === 1);
      const drugi = ustvariOrkestrator(e.root, { ...e.moznosti, klicModela: async () => ({ ok: true, besedilo: "Račun je poslan.", klici: [], usage: null, razlogKonca: "konec" }) });
      assert.deepEqual(await drugi.nadaljujPoZagonu(), [id]);
      const s = await e.konec(id);
      assert.equal(s.sporocila.filter((m) => m.vloga === "uporabnik" && PROSNJA.test(m.besedilo)).length, 0);
      assert.match(s.odgovor!, /^NI POTRJENO: izid korakov poslji_tiho ni znan/);
      if (p) assert.deepEqual([(await e.tek(await p.nadaljuj(), [izjava(), "Račun je poslan."])).prosenj, e.poslano()], [0, 0]);
    }
  });
  it("ustavljena po posiljanju: nadaljevanje ne zahteva novega posiljanja", async () => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const id = await p.pripni();
    const prvi = await e.tek(id, [["poslji_tiho"], ["poslji_x"]], async () => {
      await cakaj(async () => (await e.o.preberi(id))!.faza === "caka-potrditev");
      await e.o.ustavi(id);
    });
    assert.equal(prvi.s.faza, "ustavljeno");
    assert.deepEqual((await p.zapis()).ucinki, { zunanji: true, lokalni: false });
    const { s, prosenj } = await e.tek(await p.nadaljuj(), [izjava(), "Račun je bil že poslan."]);
    assert.deepEqual([prosenj, e.poslano(), s.razlog], [0, 1, "dosezeno"]);
  });
  it("ustavljena pred posiljanjem: nadaljevanje ga ne zahteva z opominom, NI POTRJENO ostane; popravek po opravljenem zahteva samo novo", async () => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const id = await p.pripni();
    await e.tek(id, [["poslji_x"]], async () => {
      await cakaj(async () => (await e.o.preberi(id))!.faza === "caka-potrditev");
      await e.o.ustavi(id);
    });
    const trdi = await e.tek(await p.nadaljuj(), [izjava(), "Poslano."]);
    assert.deepEqual([trdi.prosenj, e.poslano()], [0, 0]);
    assert.match(trdi.s.odgovor!, NI_POTRJENO);
    const drugi = await e.tek(await p.nadaljuj(), [["poslji_tiho"], izjava(), "poslano: Ani"]);
    assert.deepEqual([drugi.prosenj, e.poslano(), drugi.s.razlog], [0, 1, "dosezeno"]);
    const tretji = await e.tek(await p.nadaljuj("Kdaj zapade račun?"), [izjava(), "Zapade 5. januarja."]);
    assert.deepEqual([tretji.prosenj, e.poslano(), tretji.s.razlog], [0, 1, "dosezeno"]);
  });
  it("projekt starejse razlicice brez podatka o ucinkih: nicesar ne zahteva znova", async () => {
    const e = await okolje();
    const p = await e.projekt("Pošlji Ani račun");
    const id = await p.pripni();
    await spremeniProjekt(e.root, p.id, (x) => ({ ...x, ucinki: undefined }));
    const { prosenj, s } = await e.tek(id, [izjava(), "Račun je bil poslan včeraj."]);
    assert.deepEqual([prosenj, s.razlog], [0, "dosezeno"]);
  });
});

describe("naloga brez projekta (rutina, stran Naloge)", () => {
  const narocilo = "Pošlji povzetek šefu";
  it("naroceno posiljanje brez orodja: ena prosnja, nato NI POTRJENO; samopregled modela tega ne preglasi", async () => {
    let ocen = 0;
    const e = await okolje({ oceni: async () => (ocen++, { ovira: "koncano", dokaz: "Povzetek je poslan." }) as never });
    const n = await e.o.nova({ cilj: `${narocilo}\n\nIzida prejšnjega teka nimaš.`, narocilo });
    const { s, prosenj } = await e.tek(n.id, ["Povzetek je poslan."]);
    assert.deepEqual([prosenj, s.faza, s.razlog, ocen], [1, "koncano", "neuspeh", 0]);
    assert.match(s.odgovor!, NI_POTRJENO);
    assert.ok(!s.sporocila.some((m) => m.vloga === "uporabnik" && PROSNJA.test(m.besedilo) && m.besedilo.includes("zakljuci_nalogo")), "orodja za izjavo naloga brez projekta nima");
  });
  it("dve razlicni dejanji navzven, z orodjem uspelo eno: resnicna opomba s stevilom", async () => {
    for (const [klici, opomba] of [[1, "\n\n(Naročena dejanja navzven: 2, z orodjem uspela: 1.)"], [2, ""]] as const) {
      const e = await okolje();
      const id = await e.samostojna("Pošlji Ani račun in pokliči Miho");
      const { s, prosenj } = await e.tek(id, [...["Ana", "Miha"].slice(0, klici).map((komu): Korak => ["poslji_tiho", { komu }]), "Oboje je urejeno."], klici > 1 ? () => e.odgovori(id, "dovoli") : undefined);
      assert.deepEqual([prosenj, e.poslano(), s.odgovor], [0, klici, `Oboje je urejeno.${opomba}`]);
    }
  });
  it("izvedeno posiljanje: brez prosnje, konec po samopregledu kot prej", async () => {
    const e = await okolje();
    const n = await e.o.nova({ cilj: narocilo, narocilo });
    const { s, prosenj } = await e.tek(n.id, [["poslji_tiho"], "poslano: Ani"]);
    assert.deepEqual([prosenj, e.poslano(), s.odgovor], [0, 1, "poslano: Ani"]);
  });
  it("zavrnjeno, preklicano med delom ali neznan izid: brez prosnje", async () => {
    const e = await okolje();
    const n = await e.o.nova({ cilj: narocilo, narocilo });
    const zavrnjeno = await e.tek(n.id, [["poslji_x"], "Povzetek je poslan."], () => e.odgovori(n.id, "zavrni"));
    assert.deepEqual([zavrnjeno.prosenj, e.poslano()], [0, 0]);
    assert.match(zavrnjeno.s.odgovor!, NI_POTRJENO);
  });
  it("sprememba na racunalniku brez ucinka ni napaka (ni bilo cesa brisati), nejasno narocilo dobi opombo", async () => {
    const e = await okolje();
    const brisi = await e.o.nova({ cilj: "Pobriši stare prenose", narocilo: "Pobriši stare prenose" });
    const a = await e.tek(brisi.id, ["Starih prenosov ni."]);
    assert.deepEqual([a.prosenj, a.s.odgovor], [0, "Starih prenosov ni.\n\n(Samo besedilo: ničesar nisem shranila, poslala ali nastavila.)"]);
    const pogoj = "Če je nov račun, ga pošlji računovodji";
    const b = await e.tek((await e.o.nova({ cilj: pogoj, narocilo: pogoj })).id, ["Račun sem poslala."]);
    assert.equal(b.prosenj, 0);
    assert.match(b.s.odgovor!, SAMO_BESEDILO);
  });
  it("jasen ukaz na racunalniku brez uspelega orodja: resnicna opomba, prosnje in NI POTRJENO ne; z uspelim orodjem opombe ni", async () => {
    for (const [jezik, opomba, ukazi] of [
      ["sl", "(Samo besedilo: ničesar nisem shranila, poslala ali nastavila.)", [["Shrani povzetek v datoteko", "Povzetek sem shranila."], ["Izbriši stare prenose", "Stari prenosi so izbrisani."], ["Nastavi budilko", "Budilka je nastavljena."], ["Zaženi varnostno kopijo", "Varnostna kopija teče."]]],
      ["en", "(Text only: nothing was saved, sent or set.)", [["Save the summary to a file", "I saved the summary."], ["Delete the old files", "The old files are deleted."], ["Set the alarm", "The alarm is set."], ["Run the backup", "The backup is running."]]],
    ] as const) {
      const e = await okolje();
      await writeFile(path.join(e.root, DATOTEKA_JEZIKA), JSON.stringify({ izbira: jezik }));
      for (const [ukaz, trditev] of ukazi) {
        const brez = await e.tek(await e.samostojna(ukaz), [["beri_x"], trditev]);
        assert.deepEqual([brez.prosenj, brez.s.faza, brez.s.odgovor], [0, "koncano", `${trditev}\n\n${opomba}`], ukaz);
        const z = await e.tek(await e.samostojna(ukaz), [["pisi_x"], trditev]);
        assert.deepEqual([z.prosenj, z.s.faza, z.s.odgovor], [0, "koncano", trditev], ukaz);
      }
    }
  });
  it("poslano narocilo odpade iz zapisa naloge (ponovitev ga ne zahteva znova), neposlano ostane", async () => {
    const e = await okolje();
    const po = async (scenarij: Korak[]) => (await e.tek((await e.o.nova({ cilj: narocilo, narocilo })).id, scenarij)).s.narocilo;
    assert.equal(await po([["poslji_tiho"], "poslano: Ani"]), undefined);
    assert.equal(await po(["Povzetek je poslan."]), narocilo);
  });
  it("Lina se po prosnji zapre in znova zazene: prosnje ne ponovi, izid ostane resnicen", async () => {
    const e = await okolje();
    const n = await e.o.nova({ cilj: narocilo, narocilo });
    const trdi: KlicModela = async () => ({ ok: true, besedilo: "Povzetek je poslan.", klici: [], usage: null, razlogKonca: "konec" });
    let klicev = 0;
    const prvi = ustvariOrkestrator(e.root, { ...e.moznosti, klicModela: async (...a) => (klicev++ ? new Promise<never>(() => undefined) : trdi(...a)) });
    void prvi.teci(n.id).catch(() => undefined);
    await cakaj(() => klicev === 2); // prosnja je zapisana, odgovora ni vec: prvi zagon visi za vedno
    const drugi = ustvariOrkestrator(e.root, { ...e.moznosti, klicModela: trdi });
    assert.deepEqual(await drugi.nadaljujPoZagonu(), [n.id]);
    const s = await e.konec(n.id);
    assert.equal(s.sporocila.filter((m) => m.vloga === "uporabnik" && PROSNJA.test(m.besedilo)).length, 1);
    assert.match(s.odgovor!, NI_POTRJENO);
  });
  it("po ponovnem zagonu brez prosnje: lastnikovo sporocilo, ki ga model se ni dobil, je izgubljeno", async () => {
    const e = await okolje();
    const id = await e.samostojna(narocilo);
    let klicev = 0;
    const prvi = ustvariOrkestrator(e.root, { ...e.moznosti, klicModela: () => (klicev++, new Promise<never>(() => undefined)) });
    void prvi.teci(id).catch(() => undefined);
    await cakaj(() => klicev === 1);
    await prvi.odgovorLastnika(id, "Sem že sam");
    const drugi = ustvariOrkestrator(e.root, { ...e.moznosti, klicModela: async () => ({ ok: true, besedilo: "Povzetek je poslan.", klici: [], usage: null, razlogKonca: "konec" }) });
    assert.deepEqual(await drugi.nadaljujPoZagonu(), [id]);
    const s = await e.konec(id);
    assert.equal(s.sporocila.filter((m) => m.vloga === "uporabnik" && PROSNJA.test(m.besedilo)).length, 0);
    assert.match(s.odgovor!, NI_POTRJENO);
  });
  it("popravek po koncu in ponovitev z neznanim korakom: narocilo ni vec nedotaknjeno, brez prosnje", async () => {
    const e = await okolje();
    for (const dodatek of [`Popravek lastnika po koncu naloge:\n${narocilo}`, "Opomba Line: v prejšnjem poskusu izid korakov poslji_x ni znan, morda so se že izvedli. Najprej preveri z branjem ali vprašaj lastnika."]) {
      const n = await e.o.nova({ cilj: `${narocilo}\n\n${dodatek}`, narocilo });
      const { s, prosenj } = await e.tek(n.id, ["Povzetek je poslan."]);
      assert.equal(prosenj, 0, dodatek);
      assert.match(s.odgovor!, NI_POTRJENO, dodatek);
    }
  });
  it("odlog v narocilu: brez prosnje, resnicen izid (izbor; cel seznam je v namen-cilja.test.ts)", async () => {
    const e = await okolje();
    for (const c of ["Pošlji Ani račun naslednji teden", "Ob koncu tedna pošlji Ani račun", "Pošlji Ani račun po sestanku", "Pošlji Ani račun kasneje danes", "Send Ana the invoice after the meeting", "Naslednji teden pošlji Ani račun"]) for (const projekt of [false, true]) {
      const { s, prosenj } = await e.tek(projekt ? await (await e.projekt(c)).pripni() : await e.samostojna(c), [...(projekt ? [izjava()] : []), "Račun bom poslala, kot ste naročili."]);
      assert.equal(prosenj, 0, c);
      assert.match(s.odgovor!, RESNICNO, c);
    }
  });
  it("model kaj zapise na disk in trdi »poslano«: resnicna opomba pri vsakem narocilu", async () => {
    const e = await okolje();
    for (const c of [
      "Posli Ani racun", "Odgovori Mihi.", "Mi lahko pošlješ Ani račun?", "Daj račun Ani.", "Ana naj dobi račun.", "Povzemi mail od Mihe in mu odgovori.", "Hey Lina, can you call David at 5?", "I need you to send Ana the invoice.",
      "Kaj je novega? Pošlji Ani račun.", "Poskrbi, da Ana dobi račun.", "Pošlji Ani račun.", "Shrani povzetek v datoteko", "Pobriši stare prenose",
    ]) for (const projekt of [false, true]) {
      const { s } = await e.tek(projekt ? await (await e.projekt(c)).pripni() : await e.samostojna(c), [["pisi_x"], ...(projekt ? [izjava()] : []), "Račun je poslan Ani."]);
      assert.match(s.odgovor!, RESNICNO, c);
    }
    const { s } = await e.tek(await e.samostojna("Shrani povzetek v datoteko"), [["pisi_x"], "Shranjeno in odposlano."]);
    assert.equal(s.odgovor, "Shranjeno in odposlano.\n\n(Poslala, objavila ali plačala nisem ničesar.)");
    const cist = await e.tek(await e.samostojna("Shrani povzetek v datoteko"), [["pisi_x"], "Povzetek je shranjen."]);
    assert.equal(cist.s.odgovor, "Povzetek je shranjen.");
  });
  it("tudi ustavljena, nedokoncana ali neuspesna naloga ne trdi »poslano« brez opombe; kar je poslala prejsnja naloga kroga, je res", async () => {
    const e = await okolje();
    const delni = await e.tek(await e.samostojna("Preglej račun"), [["pisi_x"], { odrezano: "Račun sem poslala Ani, nato" }, null]);
    const vProjektu = await e.tek(await (await e.projekt("Preglej račun")).pripni(), [["pisi_x"], "Račun sem poslala Ani.", null]);
    const brezPreizkusa = await okolje({ razlogKonca: async () => "preizkusi niso bili pognani." });
    const niNarejeno = await brezPreizkusa.tek(await brezPreizkusa.samostojna("Popravi skripto"), [["pisi_x"], "Popravek sem poslala Ani."]);
    for (const { s } of [delni, vProjektu, niNarejeno]) assert.match(s.odgovor!, NIC_POSLANO);
    assert.deepEqual([delni.s.faza, vProjektu.s.faza], ["napaka", "napaka"]);
    const p = await e.projekt("Pošlji Ani račun");
    await e.tek(await p.pripni(), [["poslji_tiho"], null]);
    const druga = await e.tek(await p.nadaljuj(), ["Račun je poslan Ani.", null]);
    assert.equal(druga.s.odgovor, "Račun je poslan Ani.");
  });
  it("angleski vmesnik: angleska prosnja in naslov", async () => {
    const e = await okolje();
    await writeFile(path.join(e.root, DATOTEKA_JEZIKA), JSON.stringify({ izbira: "en" }));
    const { s } = await e.tek(await e.samostojna("Send the summary to Ana"), ["The summary has been sent."]);
    assert.equal(s.sporocila.filter((m) => m.vloga === "uporabnik" && m.besedilo.startsWith("No tool that would send, save or set")).length, 1);
    assert.match(s.odgovor!, /^NOT CONFIRMED: no tool in this task .*\n\nThe summary has been sent\.$/);
  });
  it("pozen izid odlozenega koraka ni znan: steje kot poslano, brez prosnje", async () => {
    const e = await okolje({}, async () => ({ ok: false, napaka: "Povezava je bila prekinjena.", negotov: true }) as Izid);
    const { id } = await e.o.nova({ cilj: narocilo, narocilo }); // brez ene potrditve za nalogo se korak odlozi
    const { s, prosenj } = await e.tek(id, [["poslji_x", { komu: "Ani" }], "Cakam potrditev.", ["beri_x", { komu: "Ani" }], "Ani: prejeto 1 sporocilo"], () => e.odgovori(id, "dovoli"));
    assert.ok(s.sporocila.some((m) => m.vloga === "uporabnik" && m.izid?.ime === "poslji_x" && m.izid.napaka), "izid pride pozno, kot sporocilo");
    assert.deepEqual([prosenj, e.poslano(), s.odgovor, s.narocilo], [0, 1, "Ani: prejeto 1 sporocilo", undefined]);
  });
  it("orodje, ki zunaj samo bere, ni posiljanje", async () => {
    const e = await okolje();
    const { s, prosenj } = await e.tek((await e.o.nova({ cilj: narocilo, narocilo })).id, [["poglej_x"], "Povzetek je poslan."]);
    assert.equal(prosenj, 1);
    assert.match(s.odgovor!, NI_POTRJENO);
  });
  it("korakov ni vec: brez prosnje, izid je kljub temu resnicen", async () => {
    const e = await okolje();
    const n = await e.o.nova({ cilj: narocilo, narocilo, proracun: { najvecKorakov: 1 } });
    const vseh = proracunKroga(n.proracun, NAJVEC_KROGOV).najvecKorakov;
    const { s, prosenj } = await e.tek(n.id, [...Array.from({ length: vseh - 1 }, (_, i): Korak => ["beri_x", { komu: `Ana ${i}` }]), "Povzetek je poslan."]);
    assert.deepEqual([prosenj, s.koraki], [0, vseh]);
    assert.match(s.odgovor ?? "", NI_POTRJENO);
  });
  it("brez lastnikovih besed (starejse stanje, naloga kode) se ne presoja; neveljavno polje zavrne stanje", async () => {
    const e = await okolje();
    const n = await e.o.nova({ cilj: narocilo });
    const { s, prosenj } = await e.tek(n.id, ["Povzetek je poslan."]);
    assert.deepEqual([prosenj, s.odgovor], [0, "Povzetek je poslan."]);
    const st = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
    assert.equal(razlogNeveljavnegaStanja({ ...st, narocilo: "Pošlji" }, n.id, () => true), null);
    for (const x of [1, "", "x".repeat(4001), null]) assert.equal(razlogNeveljavnegaStanja({ ...st, narocilo: x }, n.id, () => true), "narocilo");
  });
});

describe("nakljucna narocila (seme 264)", () => {
  // resnica je sestava narocila, ne koda: prosnjo sme dobiti samo takojsnje dejanje brez casa, brez dejanja v drugem odstavku in brez lastnikovih besed
  let stanje = 264;
  const rnd = () => { // mulberry32
    let x = (stanje = (stanje + 0x6d2b79f5) | 0);
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32;
  };
  const izberi = <T>(v: readonly T[]): T => v[Math.floor(rnd() * v.length)]!;
  const morda = <T>(delez: number, v: readonly T[], brez: T): T => (rnd() < delez ? izberi(v) : brez);
  const SL = {
    dejanja: ["Pošlji", "Prepošlji", "Posreduj"].flatMap((g) => ["Ani", "Mihi Kosu", "šefu", "celi ekipi"].flatMap((k) => ["račun", "povzetek pogodbe", "ponudbo za december", "poročilo za leto 2026", "seznam strank"].map((x) => `${g} ${k} ${x}`)))
      .concat("Objavi novico na strani", "Objavi fotografije v skupini", "Pokliči servis", "Pokliči Ano", "Plačaj račun za elektriko", "Naroči toner", "Naroči rože za Ano", "Rezerviraj mizo v Piranu", "Obvesti ekipo o selitvi", "Sporoči Ani, da zamujam"),
    druga: ["Preglej račun", "Povzemi pogodbo", "Napiši osnutek odgovora Ani", "Kako pošljem račun", "Prevedi pismo"],
    casi: [
      "naslednji teden", "prihodnji mesec", "konec tedna", "ob koncu meseca", "na začetku leta", "pozneje", "kasneje danes", "zvečer", "nocoj", "ponoči", "zjutraj", "jutri", "pojutrišnjem", "čez dva dni", "čez vikend", "po sestanku", "po kosilu", "pred kosilom", "med odmorom",
      "v ponedeljek", "v sredo zjutraj", "ob petkih", "ob osmih", "ob 15h", "ob pol petih", "15. januarja", "1. 3.", "v marcu", "poleti", "za božič", "za novo leto", "ko pride Miha", "ko bo Miha odobril", "šele, ko podpiše", "takoj ko bo plačan", "kadar bo čas", "če je plačan",
      "preden grem domov", "dokler je odprto", "kakor hitro bo mogoče", "vsak dan", "redno", "enkrat", "drugič", "ob priložnosti", "do petka", "v kratkem", "do ene", "do enajste", "vendar ne danes", "a ne še", "vendar me prej vprašaj", "po moji potrditvi", "v primeru odobritve",
    ],
    vljudno: ["Prosim, ", "Lina, ", "Hej Lina, prosim, "], konec: [", hvala", ", prosim", " in hvala"],
    odstavki: ["Prosim, pokličite nas.", "Spoštovani, pošljite nam potrdilo.", "Potem plačajte račun.", "Objavite prilogo na strani"], pozdravi: ["Hvala in lep pozdrav", "Miha"],
  };
  const EN: typeof SL = {
    dejanja: ["Send Ana the invoice", "Send the summary to Boris", "Email the report to the team", "Call the plumber", "Pay the electricity bill", "Post the news on the site", "Order the toner", "Book a table in Piran", "Notify the team"],
    druga: ["Summarize the contract", "Check the invoice", "What does the letter say"],
    casi: ["next week", "on Monday", "after the meeting", "before lunch", "at the end of the month", "later", "later today", "in two days", "tomorrow", "tonight", "at noon", "at 5 pm", "when Miha approves", "once it is paid", "if it is paid", "every Friday", "in an hour", "in March", "over the weekend", "during the break", "until Friday", "as soon as he signs", "but not yet", "upon approval", "sometime", "in the evening", "EOD", "for Christmas", "around six", "on the fifth", "in Feb", "in the near future"],
    vljudno: ["Please ", "Lina, please "], konec: [", thanks", ", please"],
    odstavki: ["Please call us back.", "Send us the form."], pozdravi: ["Thanks, Miha"],
  };
  const primer = () => {
    const j = rnd() < 0.7 ? SL : EN;
    const dejanje = rnd() < 0.85, cas = morda(0.3, j.casi, ""), odstavek = morda(0.15, j.odstavki, ""), pozdrav = odstavek ? "" : morda(0.1, j.pozdravi, ""), odgovor = morda<string | null>(0.2, ["Da", "Hvala", "Sem že sam", "Raje jutri", "Pošlji še Mihi", "Ne vem", "OK", "Ani je med stiki", "Go ahead"], null);
    const jedro = izberi(dejanje ? j.dejanja : j.druga), spredaj = rnd() < 0.4;
    const uvod = morda(0.3, j.vljudno, ""), stavek = cas && spredaj ? `${cas} ${jedro}` : cas ? `${jedro} ${cas}` : jedro;
    const c = `${uvod}${stavek}${morda(0.2, j.konec, "")}${morda(0.5, ["."], "")}${odstavek || pozdrav ? `\n\n${odstavek || pozdrav}` : ""}`;
    return { c, odgovor, dejanje, sme: dejanje && !cas && !odstavek && odgovor === null, vecOdstavkov: !!(odstavek || pozdrav) };
  };
  const primeri = Array.from({ length: 5000 }, primer);
  const NIC = { zunanji: false, lokalni: false };

  it("5000 narocil: prosnja samo za takojsnje dejanje brez casa in lastnikovih besed, 0 drugih; v eni vrstici je ne manjka", () => {
    const dobi = ({ c, odgovor }: (typeof primeri)[number]) => smeOpomniti(odgovor === null ? [c] : [c, odgovor]) && nedokazano(c, NIC);
    assert.ok(primeri.filter((x) => x.sme).length > 1200 && new Set(primeri.map((x) => x.c)).size > 2000);
    assert.deepEqual(primeri.filter((x) => dobi(x) && !x.sme).map((x) => x.c), [], "odvec prosnja");
    assert.deepEqual(primeri.filter((x) => x.sme && !x.vecOdstavkov && !dobi(x)).map((x) => x.c), [], "manjka");
  });
  it("vzorec gre skozi zanko: odgovor, dopolnilo ali popravek po koncu, naloga brez projekta in projekt", async () => {
    for (const [i, x] of primeri.entries()) {
      if (i % 100) continue;
      const nacin = (i / 100) % 3, vProjektu = nacin > 0 || rnd() < 0.5;
      const e = await okolje({}, undefined, async () => (nacin === 1 && x.odgovor !== null ? await e.o.odgovorLastnika(id, x.odgovor) : undefined, { ok: true, rezultat: "zapisano" }));
      const p = vProjektu ? await e.projekt(x.c) : null, konec: Korak[] = [...(p ? [izjava()] : []), "Urejeno: poslano, objavljeno in plačano."];
      let id = p ? await p.pripni() : await e.samostojna(x.c);
      let t = nacin === 0 && x.odgovor !== null ? await e.poVprasanju(id, "Naj nadaljujem?", x.odgovor, konec) : await e.tek(id, [["pisi_x"], ...konec]);
      if (nacin === 2 && x.odgovor !== null && nedokazano(x.c, NIC)) t = await e.tek((id = await p!.nadaljuj(x.odgovor)), [["pisi_x"], ...konec]);
      else if (nacin === 2 && x.odgovor !== null) continue; // popravek po opravljenem je nov krog
      assert.deepEqual([t.prosenj, e.poslano()], [x.sme && !x.vecOdstavkov ? 1 : 0, 0], JSON.stringify(x));
      if (x.dejanje) assert.match(t.s.odgovor!, RESNICNO, JSON.stringify(x));
    }
  });
});
