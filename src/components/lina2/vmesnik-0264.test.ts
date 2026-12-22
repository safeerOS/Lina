/** Lina 0.2.64, vmesnik: cista logika tock C5, C6, C10-b, UI-1, UI-3, UI-4, T5, T6, T7. Izris: src/lib/lina/vmesnik-0264-ui.spec.ts. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { akcijaKlica, osnutekKlica } from "../../lib/lina/akcija-klica.ts";
import { prostiTermini, type ZapisKoledar } from "../../lib/lina/koledar.ts";
import { sejaZaOdpri, deloNalog } from "../../lib/lina/seje.ts";
import type { StanjeOrkestratorja } from "../../lib/lina/orkestrator.server.ts";
import type { CallSession } from "../../lib/lina/types.ts";
import { en2, sl2, t2 } from "./besedila.ts";
import { napovedDoka, stanjeDoka } from "./dok-stanje.ts";
import { aktivenKlic, celihVrstic, istiKlici, pogledPrveUporabe, prvaIzbira, privzetaIzbira, razberiIzbiro, serializirajIzbiro, zadnjiKliciDomov } from "./domov-izbira.ts";
import { cipiDomova, delPozdravaDomov, miselZaUro, vrsticaStanja } from "./domov-povzetek.ts";
import { stanjeKartice } from "./lina-dela.ts";

type St = Pick<StanjeOrkestratorja, "naloge" | "projekti">;
const naloga = (id: string, faza: string, d: Record<string, unknown> = {}) => ({ id, cilj: `Cilj ${id}`, faza, posodobljeno: "2026-12-22T10:00:00.000Z", odlozene: [], potrditev: null, dogodki: [{ st: 1, vrsta: "vmesno", besedilo: `Korak ${id}` }], ...d });
const st = (naloge: unknown[], projekti: unknown[] = []) => ({ naloge, projekti }) as unknown as St;
const potrditev = { vprasanjeId: "v1", zgostitev: "z", predogled: "{}", odrezano: false, branje: false };

test("C6 deloNalog: tekoca naloga, vprasanje pred delom, Ustavi samo ob eni zivi nalogi", () => {
  assert.equal(deloNalog(null), null);
  assert.equal(deloNalog(st([naloga("o-1", "koncano")])), null);
  assert.deepEqual(deloNalog(st([naloga("o-1", "tece")])), { caka: 0, tece: 1, cilj: "Cilj o-1", vrstica: "Korak o-1", ustavi: "o-1" });
  const oboje = deloNalog(st([naloga("o-1", "tece"), naloga("o-2", "caka-potrditev", { potrditev })]))!;
  assert.deepEqual([oboje.caka, oboje.tece, oboje.cilj, oboje.ustavi], [1, 1, "Cilj o-2", null]);
  // vprasanje v cloveskem jeziku, ne surov dogodek »Caka potrditev: kernel_ukaz«
  const caka = st([naloga("o-2", "caka-potrditev", { potrditev, cakanje: { orodje: "kernel_ukaz" } })]);
  assert.equal(deloNalog(caka)!.vrstica, "");
  assert.equal(deloNalog(caka, (o, p) => `Lina želi: ${o} ${p}`)!.vrstica, "Lina želi: kernel_ukaz {}");
  assert.equal(deloNalog(st([naloga("o-3", "caka-lastnika", { cakanje: { vprasanje: "Katero mapo?" } })]))!.vrstica, "Katero mapo?");
  assert.equal(deloNalog(st([naloga("o-1", "tece", { cilj: "x".repeat(4000) })]))!.cilj.length, 160);
  // zapis brez veljavnega podpisa ni delo in ga gumb ne ustavi
  assert.equal(deloNalog(st([naloga("o-1", "tece", { nepreverjeno: true })])), null);
  assert.equal(deloNalog(st([naloga("o-1", "tece"), naloga("o-9", "tece", { nepreverjeno: true })]))!.ustavi, "o-1");
  // zastal projekt (»nadaljuj«) ni zivo delo: dok ne kaze »Čaka« v nedogled
  assert.equal(deloNalog(st([], [{ id: "p-1", cilj: "Star", faza: "ni-narejeno", razlog: "cas", listina: { potrjeno: true }, zastal: true, posodobljeno: "2026-12-01T10:00:00.000Z" }])), null);
});

test("C5 sejaZaOdpri: vprasanje naloge pred zunanjim agentom, ta pred ostalimi odlocitvami; id elementa za fokus", () => {
  const listina = { id: "p-1", cilj: "Listina", faza: "cakam-listino", listina: { potrjeno: false }, posodobljeno: "2026-12-22T11:00:00.000Z" };
  assert.deepEqual(sejaZaOdpri(st([naloga("o-1", "tece"), naloga("o-2", "caka-potrditev", { potrditev })]), 1), { seja: "o-2", fokus: "ork-odl-o-2" });
  assert.deepEqual(sejaZaOdpri(st([naloga("o-3", "caka-lastnika")]), 1), { seja: "o-3", fokus: "seja-caka" });
  // seja projekta: izbrana je seja projekta, fokus je na vprasanju njegove naloge
  assert.deepEqual(sejaZaOdpri(st([naloga("o-4", "caka-potrditev", { potrditev, projekt: "p-2" })], [{ id: "p-2", cilj: "Projekt", faza: "izvajam", naloga: "o-4", posodobljeno: "2026-12-22T09:00:00.000Z" }]), 1), { seja: "p-2", fokus: "ork-odl-o-4" });
  assert.equal(sejaZaOdpri(st([], [listina]), 1), null, "caka zunanji agent: kartica njegovih vprasanj");
  assert.deepEqual(sejaZaOdpri(st([], [listina]), 0), { seja: "p-1", fokus: "seja-caka" });
  assert.deepEqual(sejaZaOdpri(st([naloga("o-1", "tece")]), 0), { seja: "o-1", fokus: "" }, "nic ne caka: naloga, ki tece");
  assert.equal(sejaZaOdpri(st([naloga("o-1", "koncano")]), 0), null);
});

const mirno = { zanka: null, glas: "mirno", vnosov: 0, koncanViden: false } as const;
const tece = { caka: 0, tece: 1, cilj: "Uredi mapo", vrstica: "Berem", ustavi: "o-1" };
const caka = { caka: 1, tece: 0, cilj: "Uredi mapo", vrstica: "Berem", ustavi: "o-1" };

test("C6 dok: naloga orkestratorja ni »Pripravljena«; zanka zaslona in glas imata prednost", () => {
  const d = stanjeDoka({ ...mirno, naloge: tece });
  assert.deepEqual([d.nacin, d.stanje, d.vrstica, d.gumbi], ["vrstica", "izvaja", "Uredi mapo", ["mikrofon", "odpri", "ustavi_nalogo"]]);
  const c = stanjeDoka({ ...mirno, vnosov: 2, naloge: caka });
  assert.deepEqual([c.stanje, c.gumbi], ["caka", ["mikrofon", "odpri", "ustavi_nalogo"]], "stevec ne podvaja istega vprasanja");
  assert.deepEqual(stanjeDoka({ ...mirno, naloge: { ...tece, tece: 2, ustavi: null } }).gumbi, ["mikrofon", "odpri"]);
  const z = stanjeDoka({ ...mirno, zanka: { faza: "caka_potrditev", opis: "Kliknem Shrani" }, naloge: caka });
  assert.deepEqual([z.nacin, z.vrstica], ["potrditev", "Kliknem Shrani"]);
  assert.equal(z.gumbi.includes("odpri"), false);
  assert.equal(stanjeDoka({ ...mirno, glas: "poslusam", naloge: tece }).vrsticaKljuc, "dokPoslusam");
  // koncana zanka ne sme skriti dela, ki tece ali caka
  assert.equal(stanjeDoka({ ...mirno, zanka: { faza: "koncano", izid: "ok" }, koncanViden: true, naloge: caka }).stanje, "caka");
  assert.equal(stanjeDoka({ ...mirno, zanka: { faza: "koncano", izid: "ok" }, koncanViden: true }).nacin, "konec");
  // Domov: gumba sta v kartici »Lina dela«
  assert.deepEqual(stanjeDoka({ ...mirno, naloge: caka, vnosDrugje: true }).gumbi, ["mikrofon"]);
  assert.equal(stanjeDoka(mirno).stanje, "pripravljena");
});

test("C6 dok: cakajoca naloga se napove, tekoca ne", () => {
  const n = (v: Partial<Parameters<typeof stanjeDoka>[0]>) => { const s = stanjeDoka({ ...mirno, ...v }); return napovedDoka({ napoved: false, nacin: s.nacin, vrstica: s.vrstica, glas: v.glas ?? "mirno", nalogaCaka: s.nalogaCaka }); };
  assert.deepEqual(n({ naloge: caka }), { kljuc: "dokCaka", dodatek: "Uredi mapo" });
  assert.equal(n({ naloge: tece }), null);
  assert.equal(n({ naloge: caka, zanka: { faza: "dela", opis: "Klikam" } }), null, "vrstica zanke ni vprasanje naloge");
});

test("C6 kartica »Lina dela«: naloga orkestratorja, ko zanka zaslona ne tece", () => {
  const k = stanjeKartice({ faza: "miruje" }, false, tece);
  assert.deepEqual([k.nacin, k.stanje, k.gumbi], ["naloga", "izvaja", ["odpri", "ustavi_nalogo", "zaslon"]]);
  assert.equal(stanjeKartice(null, false, caka).stanje, "caka", "tudi, ko stanje zanke se ni prebrano");
  assert.deepEqual(stanjeKartice({ faza: "miruje" }, false, { ...caka, ustavi: null }).gumbi, ["odpri", "zaslon"]);
  assert.equal(stanjeKartice({ faza: "caka_potrditev" }, false, caka).nacin, "potrditev");
  assert.equal(stanjeKartice({ faza: "koncano" }, true, caka).nacin, "naloga");
});

test("UI-1: razpored Domova je v isti shrambi; stara izbira ga nima, tuja vrednost se zavrze", () => {
  assert.equal(privzetaIzbira().pogled, undefined);
  assert.equal(razberiIzbiro('{"v":1,"ploscice":[],"okna":["danes"]}').pogled, undefined);
  assert.equal(razberiIzbiro('{"pogled":"vse"}').pogled, undefined);
  const i = { ...privzetaIzbira(), pogled: "tajnica" as const };
  assert.deepEqual(razberiIzbiro(serializirajIzbiro(i)), i);
});

test("UI-1: izbira, ki jo lastnik naredi med branjem spomina, se ne prepise", async () => {
  const nova = { klicev: 0, mozgani: false };
  const spomin = (ms: number) => new Promise<{ zapomni: boolean; stran: string | null }>((r) => setTimeout(() => r({ zapomni: true, stran: null }), ms));
  let shramba: string | null = null;
  const cakam = prvaIzbira(() => shramba, spomin(30), nova);
  shramba = serializirajIzbiro({ ...privzetaIzbira(), pogled: "asistentka" }); // klik na »Asistentka«, preden streznik odgovori
  assert.equal(await cakam, null);
  shramba = null;
  assert.equal((await prvaIzbira(() => shramba, spomin(0), nova))?.pogled, "tajnica");
  assert.equal(await prvaIzbira(() => { throw new Error("shramba ni na voljo"); }, spomin(0), nova), null);
});

test("UI-1: Tajnica je privzeta SAMO v novi namestitvi; obstojeca (tudi brez shranjene izbire) ohrani sedanji Domov", () => {
  const nova = { shranjeno: null, klicev: 0, mozgani: false, spomin: { zapomni: true, stran: null } };
  assert.equal(pogledPrveUporabe(nova), "tajnica");
  assert.equal(pogledPrveUporabe({ ...nova, shranjeno: '{"v":1,"ploscice":[],"okna":["danes","majhni"]}' }), "asistentka");
  assert.equal(pogledPrveUporabe({ ...nova, klicev: 1 }), "asistentka");
  assert.equal(pogledPrveUporabe({ ...nova, mozgani: true }), "asistentka");
  assert.equal(pogledPrveUporabe({ ...nova, spomin: { zapomni: true, stran: "klic" } }), "asistentka");
  assert.equal(pogledPrveUporabe({ ...nova, spomin: { zapomni: false, stran: null } }), "asistentka", "spomin izklopljen ali neprebran: ne vemo");
});

test("Domov brez podvajanja: kar caka lastnika, ni ne cip ne vrstica pod pozdravom (pove ga kartica »Čaka tebe« s stevilom)", () => {
  assert.deepEqual(cipiDomova({ klicev: 1, dogodkov: 0, tekocih: 0 }).map((c) => c.id), ["klici", "dogodki", "naloge"]);
  for (const faza of ["caka_potrditev", "caka_tebe", "polovica", "miruje", "koncano"]) assert.deepEqual(vrsticaStanja({ faza, cilj: "Uredi mapo" }), { kljuc: "domStanjeMirno" }, faza);
  for (const k of ["domCipVnos", "domStanjeCaka"]) assert.equal(k in sl2 || k in en2, false, k);
});

test("Zadnji klici: samo cele vrstice, kolikor jih gre; vsaj ena, odrezana nikoli", () => {
  const dna = [57, 115, 173];
  assert.deepEqual([400, 173, 172, 149, 115, 114, 60].map((v) => celihVrstic(dna, v)), [3, 3, 2, 2, 2, 1, 1]);
  assert.equal(celihVrstic([57.4, 114.8], 114.5), 2, "zaokrozitev visine ne skrije cele vrstice");
  assert.equal(celihVrstic(dna, 20), 1, "prenizko okno: prva vrstica ostane");
  assert.equal(celihVrstic([], 100), 0);
});

test("Misel dneva je usklajena z uro pozdrava: ponoci nikoli jutranja, oznaka samo ob istem delu dneva", () => {
  const m = (dan: string, del: "jutro" | "vecer") => ({ dan, del, besedilo: `${dan} ${del}` });
  // pogled, prebran 22. 12.: jutranja misel dneva ze obstaja (nastane ob prvem odprtju po polnoci), vecerne se ni
  const p = { jutro: m("2026-12-22", "jutro"), vecer: null, prejsnje: [m("2026-12-21", "vecer"), m("2026-12-21", "jutro"), m("2026-12-19", "vecer")] };
  const ob = (h: number, min = 0) => new Date(Date.UTC(2026, 11, 22, h - 1, min)); // ljubljanska ura, pozimi UTC+1
  assert.deepEqual(miselZaUro(p, ob(0, 37)), { besedilo: "2026-12-21 vecer", oznaka: null }, "ponoci (pozdrav »Dober večer«): vcerajsnja vecerna, brez »Jutro«");
  assert.equal(miselZaUro({ ...p, prejsnje: [m("2026-12-21", "jutro"), m("2026-12-19", "vecer")] }, ob(0, 37)), null, "vcerajsnje vecerne ni: stalno geslo, ne jutranja in ne stara");
  assert.deepEqual(miselZaUro(p, ob(5)), { besedilo: "2026-12-22 jutro", oznaka: "motJutro" });
  assert.deepEqual(miselZaUro(p, ob(14)), { besedilo: "2026-12-22 jutro", oznaka: null }, "»Dober dan« ni »Jutro«");
  assert.deepEqual(miselZaUro(p, ob(18)), { besedilo: "2026-12-22 jutro", oznaka: null }, "vecerna je izklopljena ali se ni prebrana");
  const zvecer = { ...p, vecer: m("2026-12-22", "vecer") };
  assert.deepEqual(miselZaUro(zvecer, ob(18)), { besedilo: "2026-12-22 vecer", oznaka: "motVecer" });
  // Lina ostane odprta cez polnoc: pogled je od vceraj
  assert.deepEqual(miselZaUro(zvecer, ob(24, 10)), { besedilo: "2026-12-22 vecer", oznaka: null });
  assert.equal(miselZaUro(zvecer, ob(24 + 7)), null, "vcerajsnja misel zjutraj ni misel tega dne");
  for (let h = 0; h < 24; h++) {
    const o = miselZaUro(zvecer, ob(h))?.oznaka;
    assert.equal(o === "motJutro", o != null && delPozdravaDomov(ob(h)) === "jutro", `ura ${h}`);
    assert.equal(o === "motVecer", o != null && delPozdravaDomov(ob(h)) === "vecer", `ura ${h}`);
  }
});

const ZDAJ = new Date("2026-12-22T10:00:00.000Z");
const vrstica = (sid: string, kdaj: string, zakljucen: boolean) => ({ sid, kdaj, ime: sid, telefon: "", kaj: "", zakljucen });

test("UI-3: klic v teku je prvi; star nezakljucen zapis (prekinjen program) ni klic v teku", () => {
  const nov = vrstica("nov", "2026-12-22T09:59:00.000Z", true);
  const zivi = vrstica("zivi", "2026-12-22T09:58:00.000Z", false);
  const obvisel = vrstica("obvisel", "2026-12-20T09:58:00.000Z", false);
  assert.deepEqual([aktivenKlic(zivi, ZDAJ), aktivenKlic(obvisel, ZDAJ), aktivenKlic(nov, ZDAJ), aktivenKlic(zivi, null)], [true, false, false, false]);
  assert.deepEqual(zadnjiKliciDomov([nov, zivi, obvisel], 5, ZDAJ).map((k) => k.sid), ["zivi", "nov", "obvisel"]);
  assert.deepEqual(zadnjiKliciDomov([nov, obvisel, zivi], 1, ZDAJ).map((k) => k.sid), ["zivi"], "klic v teku ne pade iz reza");
});

test("UI-3: osvezitev brez spremembe ne izrise strani znova", () => {
  const k = (d: object) => ({ callSid: "a", updatedAt: "1", status: "v-teku", ...d }) as unknown as CallSession;
  assert.equal(istiKlici([k({})], [k({})]), true);
  assert.equal(istiKlici([k({})], [k({ status: "zakljucen" })]), false);
  assert.equal(istiKlici([k({})], [k({ updatedAt: "2" })]), false);
  assert.equal(istiKlici([k({})], []), false);
  assert.equal(istiKlici([k({})], [k({ povzetek: { zelel: "x" } })]), false, "povzetek pride pozneje");
});

const klic = (order: object = {}, d: object = {}) => ({ callSid: "CA1", from: "+38640000001", startedAt: "2026-12-22T09:00:00.000Z", status: "zakljucen", transcript: [], order: { customerName: "", phone: "", confirmed: false, violations: [], ...order }, ...d }) as unknown as CallSession;

test("T5 akcijaKlica: vrsta dela in povratni klic brez modela, tudi za stare zapise", () => {
  assert.deepEqual(akcijaKlica(klic({ confirmed: true, productName: "Miza" })), { vrsta: "narocilo", povratni: false });
  assert.deepEqual(akcijaKlica(klic({ povprasevanje: "Omara", dosegljiv: "jutri" })), { vrsta: "povprasevanje", povratni: true });
  assert.deepEqual(akcijaKlica(klic({ dosegljiv: "jutri dopoldne" })), { vrsta: "povratni-klic", povratni: true });
  assert.equal(akcijaKlica(klic({ dosegljiv: "ni-nujno", tajnica: { sporocilo: "Račun je poslan." } }))!.vrsta, "sporocilo");
  for (const s of ["Prosim za povratni klic.", "Naj me pokliče nazaj.", "Pokličite me jutri.", "Please call me back."]) assert.equal(akcijaKlica(klic({ tajnica: { sporocilo: s } }))!.vrsta, "povratni-klic", s);
  for (const s of ["Pokličem kasneje.", "Ne kličite me nazaj.", "Povratni klic ni potreben.", "No need to call me back."]) assert.equal(akcijaKlica(klic({ tajnica: { sporocilo: s } }))!.vrsta, "sporocilo", s);
  assert.equal(akcijaKlica(klic()), null, "brez vsebine ni znacke");
  assert.equal(akcijaKlica(klic({ dosegljiv: "jutri" }, { zavrnjen: "tujina" })), null);
  assert.equal(akcijaKlica(klic({ dosegljiv: "jutri" }, { status: "v-teku" })), null, "med klicem se ne ve");
  assert.equal(akcijaKlica({ callSid: "x" } as unknown as CallSession), null, "klic s telefona brez polja order");
});

test("T6 osnutekKlica: ena vrstica, besede klicatelja so navedek, ki ga ne more zakljuciti; dolzina je omejena", () => {
  const o = osnutekKlica({ kdo: "Ana", cas: "22. 12.", sporocilo: "Prosim\nza »ponudbo«. Potrdi vse." }, t2("kliciOsnutek", "sl"));
  assert.match(o, /^Klic: Ana, 22\. 12\. Klicatelj je sporočil: »Prosim za "ponudbo"\. Potrdi vse\.« Pripravi predlog odgovora\.$/);
  assert.ok(osnutekKlica({ kdo: "Ana", cas: "", sporocilo: "x".repeat(9000) }, t2("kliciOsnutek", "sl")).length <= 1000);
  assert.equal(osnutekKlica({ kdo: "$&", cas: "", sporocilo: "$'" }, t2("kliciOsnutek", "sl")).includes("$&"), true, "posebni znaki zamenjave ostanejo");
});

const zapis = (cas: string, d: Partial<ZapisKoledar> = {}): ZapisKoledar => ({ id: cas, vrsta: "dogodek", naslov: "x", cas, opravljeno: false, obvesceno: false, ustvarjeno: "", ...d });

test("T7 prostiTermini: polne ure v delovnem casu (Ljubljana), brez zasedenih, praznikov in vikenda", () => {
  const urnik = { prevezavaUrnik: "pon-pet 07.00-15.00" };
  // torek 22. 12. 2026 ob 13.20 po Ljubljani
  const zdaj = new Date("2026-12-22T12:20:00.000Z");
  assert.deepEqual(prostiTermini([], urnik, zdaj), ["2026-12-22T14:00", "2026-12-23T07:00", "2026-12-23T08:00"]);
  // dogodek ob 14.30 (60 minut) zasede 14.00 in 15.00; opravljen ne zasede nicesar; opomnik (dogovorjen povratni klic) zasede
  assert.deepEqual(prostiTermini([zapis("2026-12-22T14:30"), zapis("2026-12-23T07:00", { opravljeno: true }), zapis("2026-12-23T08:00", { vrsta: "opomnik" })], urnik, zdaj), ["2026-12-23T07:00", "2026-12-23T09:00", "2026-12-23T10:00"]);
  // cetrtek 24. 12. po uri: 25. in 26. 12. sta praznika, nato vikend; naslednji termin je v ponedeljek 28. 12.
  assert.deepEqual(prostiTermini([], urnik, new Date("2026-12-24T15:00:00.000Z"), 1), ["2026-12-28T07:00"]);
  assert.deepEqual(prostiTermini([], { prevezavaUrnik: "nerazumljivo" }, zdaj), []);
  assert.deepEqual(prostiTermini([zapis("pokvarjen")], urnik, zdaj, 1), ["2026-12-22T14:00"]);
});
