/** T1, T2, T3 (0.2.64): VIP zvoni uporabniku, crna lista in tujina se zavrneta pred sprejemom. Stevilke so izmisljene. */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { formaCatalog } from "./catalog.ts";
import { dodajIzjemo, drzaveZaIzbiro, jeKlicVSili, odlocitevFiltra, ocistiBlokirane, razberiIzjemeTujine } from "./filter-klicev.ts";
import { blokirajStevilko, preveriKlicatelja, zavrnjeniKlici, NAJVEC_ZAVRNJENIH, zapisiZavrnjenKlic } from "./filter-klicev.server.ts";
import { imenikShrani } from "./imenik.server.ts";
import { seznamKlicev } from "./klici-seznam.server.ts";
import { potrdiOpozorilo } from "./opozorilo.server.ts";
import { loadPravila, savePravila } from "./pravila.server.ts";
import { zaShranjevanje } from "./pravila-shranjevanje.ts";
import { steviloNepreverjenih } from "./preverjeni-klici.ts";
import { klicevDanes } from "../../components/lina2/domov-povzetek.ts";
import { kliciZaPrikaz } from "./imenik.ts";
import { delezKratkih } from "./povzetek.ts";
import { listCalls, publishLine } from "./service.server.ts";
import { izmenjajSinhron, preveriZahtevo } from "./sinhron-telefon.server.ts";
import { sprejemKlicaTelefona } from "./live/telefon-zagon.server.ts";
import { pravaOdvisnostSluzbe, SipSluzba } from "./sip/sluzba-sip.server.ts";
import { sprostiAktivniKlic, handleVoiceRequest } from "./voice.server.ts";

process.env.LINA_LLM = "0";
const mape: string[] = [];
afterEach(async () => {
  delete process.env.TWILIO_AUTH_TOKEN;
  for (const m of mape.splice(0)) await rm(m, { recursive: true, force: true });
});

const NEMEC = "+4900000555";
const DOMACA = "+38640000181";
const PREUSMERITEV = "+38640000199";

async function linija(prevzem: "vsi" | "izven" | "neodgovorjeni" = "vsi"): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-filter-"));
  mape.push(dir);
  const token = await setupOwner("geslo-test-1234", dir);
  await publishLine({ open: true, brezGlasu: true, catalog: formaCatalog() }, { token }, dir);
  await savePravila({ prevzem, preusmeritev: PREUSMERITEV }, token, dir);
  return { dir, token };
}

async function voice(dir: string, params: Record<string, string>, pot = "/api/voice/incoming", now?: Date): Promise<string> {
  const skrivnost = "twilio-zeton-preizkusa";
  process.env.TWILIO_AUTH_TOKEN = skrivnost;
  const url = `https://lina.primer${pot}`;
  const podpis = createHmac("sha1", skrivnost).update(Object.keys(params).sort().reduce((a, k) => a + k + params[k], url)).digest("base64");
  const r = await handleVoiceRequest(new Request(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": podpis }, body: new URLSearchParams(params).toString() }), dir, now);
  return r.text();
}

describe("filter klicev: cista pravila", () => {
  const p = (x: object = {}) => ({ blokirane: [], zavrniTujino: true, tujinaIzjeme: "", ...x });
  it("stevilke v sili niso nikoli blokirane in ne gredo na seznam", () => {
    for (const s of ["112", "113", "+386112", "00386113", "0112", "911", "999"]) {
      assert.equal(jeKlicVSili(s), true, s);
      assert.equal(odlocitevFiltra(s, p({ blokirane: ["112", "+386112", s] }), []), null, s);
      assert.deepEqual(ocistiBlokirane([s]), []);
    }
    assert.equal(jeKlicVSili(DOMACA), false);
  });
  it("crna lista v vsaki obliki; velja tudi za stik", () => {
    for (const s of [DOMACA, "040 000 181", "0038640000181"]) assert.equal(odlocitevFiltra(s, p({ blokirane: [DOMACA], zavrniTujino: false }), [DOMACA]), "blokirana", s);
    assert.deepEqual(ocistiBlokirane(["040 000 181", DOMACA, 5, "abc", null]), [DOMACA]);
  });
  it("tujina: samo E.164 brez +386; izjeme po drzavi, stevilki in znanih; skrita ali nejasna stevilka ni tujina", () => {
    assert.equal(odlocitevFiltra(NEMEC, p(), []), "tujina");
    assert.equal(odlocitevFiltra("004900000555", p(), []), "tujina");
    assert.equal(odlocitevFiltra(NEMEC, p({ zavrniTujino: false }), []), null);
    assert.equal(odlocitevFiltra(NEMEC, p({ tujinaIzjeme: "+385, +49" }), []), null);
    assert.equal(odlocitevFiltra(NEMEC, p({ tujinaIzjeme: NEMEC }), []), null);
    assert.equal(odlocitevFiltra(NEMEC, p(), ["0049 00 000555"]), null);
    // »41...« brez + je lahko slovenska 041 brez nicle: ne ugibamo
    for (const s of [DOMACA, "040000181", "41000181", "4900000555", "", "anonymous", "+anonymous"]) assert.equal(odlocitevFiltra(s, p(), []), null, s);
  });
  it("skrita stevilka v obliki, kot jo poslje Twilio, ni tujina in je ni mogoce blokirati", async () => {
    for (const s of ["+266696687", "+7378742833", "+2562533", "+8566696", "+86282452253"]) assert.equal(odlocitevFiltra(s, p(), []), null, s);
    const { dir, token } = await linija();
    assert.equal((await blokirajStevilko("+266696687", true, token, dir)).ok, false);
  });
  it("izjeme: napacen vnos je viden, ne tiho izpuscen", () => {
    assert.deepEqual(razberiIzjemeTujine("+385; 0043\n+39 02 555"), { izjeme: ["+385", "+43", "+3902555"], napacne: [] });
    assert.deepEqual(razberiIzjemeTujine("Hrvaška").napacne, ["Hrvaška"]);
  });
});

describe("filter klicev: nastavitve", () => {
  it("privzeto izklopljeno; shranjevanje, zavrnitev napacne izjeme", async () => {
    const { dir, token } = await linija();
    const p = await loadPravila(dir);
    assert.equal(p.zavrniTujino, false);
    assert.deepEqual(p.blokirane, []);
    assert.equal(p.tujinaIzjeme, "");
    await savePravila({ zavrniTujino: true, tujinaIzjeme: "0043,+385" }, token, dir);
    assert.equal((await loadPravila(dir)).tujinaIzjeme, "+43, +385");
    await assert.rejects(savePravila({ tujinaIzjeme: "Avstrija" }, token, dir), /Avstrija/);
    await assert.rejects(savePravila({ zavrniTujino: "da" as never }, token, dir));
  });
  it("Blokiraj in Odblokiraj: samo lastnik, brez podvojitev, stevilka v sili zavrnjena; zastarelo shranjevanje nastavitev je ne izbrise", async () => {
    const { dir, token } = await linija();
    await assert.rejects(blokirajStevilko(DOMACA, true, "tuj", dir));
    const prejsnja = await loadPravila(dir);
    await Promise.all([blokirajStevilko("040 000 181", true, token, dir), blokirajStevilko(NEMEC, true, token, dir), blokirajStevilko(DOMACA, true, token, dir)]);
    assert.deepEqual([...(await loadPravila(dir)).blokirane!].sort(), [DOMACA, NEMEC].sort());
    assert.equal((await blokirajStevilko("112", true, token, dir)).ok, false);
    assert.equal((await blokirajStevilko("anonymous", true, token, dir)).ok, false);
    await savePravila(zaShranjevanje(prejsnja, { ...prejsnja, slog: "uradno" }), token, dir);
    assert.equal((await loadPravila(dir)).blokirane!.length, 2);
    // tudi klicatelj, ki poslje cela stara pravila, seznama ne spremeni
    await savePravila({ blokirane: [] }, token, dir);
    assert.equal((await loadPravila(dir)).blokirane!.length, 2);
    const r = await blokirajStevilko("+386 40 000 181", false, token, dir);
    assert.deepEqual(r, { ok: true, blokirane: [NEMEC] });
  });
});

describe("filter klicev: Twilio", { concurrency: 1 }, () => {
  it("blokirana in tuja stevilka dobita Reject, brez zapisa v knjigi klicev; v seznamu je zavrnjen klic", async () => {
    const { dir, token } = await linija();
    await blokirajStevilko(DOMACA, true, token, dir);
    assert.match(await voice(dir, { CallSid: "CA-F1", From: DOMACA, To: "+38615550123" }), /<Response><Reject\s*\/><\/Response>/);
    assert.doesNotMatch(await voice(dir, { CallSid: "CA-F2", From: NEMEC, To: "+38615550123" }), /Reject/, "stikalo je privzeto izklopljeno");
    await voice(dir, { CallSid: "CA-F2", From: NEMEC, To: "+38615550123", CallStatus: "completed" }, "/api/voice/status");
    await savePravila({ zavrniTujino: true }, token, dir);
    assert.match(await voice(dir, { CallSid: "CA-F3", From: NEMEC, To: "+38615550123" }), /<Reject\s*\/>/);
    assert.doesNotMatch(await voice(dir, { CallSid: "CA-F4", From: "+38640000182", To: "+38615550123" }), /Reject/);
    const knjiga = await listCalls({ token }, dir);
    assert.deepEqual(knjiga.map((c) => c.callSid).filter((s) => s === "CA-F1" || s === "CA-F3"), []);
    const vsi = await seznamKlicev({ token }, dir);
    const z = vsi.filter((c) => c.zavrnjen).map((c) => [c.callSid, c.from, c.zavrnjen, c.status, c.transcript.length]);
    assert.deepEqual(z.sort(), [["CA-F1", DOMACA, "blokirana", "zakljucen", 0], ["CA-F3", NEMEC, "tujina", "zakljucen", 0]]);
    // zavrnjen klic ne prizge zvonca in ne steje med prevzete
    const samo = vsi.filter((c) => c.zavrnjen);
    assert.equal(steviloNepreverjenih(samo, { sidi: new Set(), zadnjiOgled: "" } as never), 0);
    assert.equal(klicevDanes(samo, new Date()), 0);
    assert.deepEqual(kliciZaPrikaz(samo, []), []);
    assert.equal(delezKratkih(samo).koncani, 0);
  });
  it("klic iz tujine, ki ga preusmeri telefon z Lino, gre naprej (telefon pozna stike); vse drugo iz tujine je zavrnjeno", async () => {
    const { dir, token } = await linija();
    await savePravila({ zavrniTujino: true }, token, dir);
    let n = 0;
    const klic = (preusmeril?: string) => voice(dir, { CallSid: `CA-P${++n}`, From: NEMEC, To: "+38615550123", ...(preusmeril ? { ForwardedFrom: preusmeril } : {}) });
    const konec = () => voice(dir, { CallSid: `CA-P${n}`, From: NEMEC, To: "+38615550123", CallStatus: "completed" }, "/api/voice/status");
    assert.match(await klic(PREUSMERITEV), /<Reject/, "telefona z Lininim filtrom ni: stikalo velja tudi za preusmerjene");
    await izmenjajSinhron(preveriZahtevo({ rev: 0, klici: [], nezeleni: { stevilke: [], dejaven: false } }), dir);
    assert.match(await klic(PREUSMERITEV), /<Reject/, "telefon se usklajuje, a klicev ne presoja (Lina ni privzeta aplikacija za klice)");
    await izmenjajSinhron(preveriZahtevo({ rev: 0, klici: [], nezeleni: { stevilke: [], dejaven: true } }), dir);
    assert.doesNotMatch(await klic(PREUSMERITEV), /<Reject/);
    await konec();
    await izmenjajSinhron(preveriZahtevo({ rev: 0, klici: [], nezeleni: { stevilke: [], dejaven: false } }), dir);
    assert.doesNotMatch(await klic(PREUSMERITEV), /<Reject/, "druga naprava brez filtra (tablica) znaka telefona ne ugasne");
    await konec();
    assert.match(await klic(), /<Reject/, "klic naravnost na Linino stevilko");
    assert.match(await klic("+38615550123"), /<Reject/, "ForwardedFrom je Linina stevilka: ni preusmerjen");
    assert.match(await klic("+38615550199"), /<Reject/, "preusmerila je druga stevilka, ne lastnikov telefon");
    await savePravila({ preusmeritev: "" }, token, dir);
    assert.match(await klic(PREUSMERITEV), /<Reject/, "brez vpisane stevilke lastnikovega telefona ne vemo, kdo je preusmeril");
    await blokirajStevilko(NEMEC, true, token, dir);
    assert.match(await klic(PREUSMERITEV), /<Reject/, "rocna blokada velja vedno");
  });
  it("telefon, ki se teden dni ni oglasil, ne presoja vec", async () => {
    const { dir, token } = await linija();
    await savePravila({ zavrniTujino: true }, token, dir);
    const zdaj = Date.now();
    await izmenjajSinhron(preveriZahtevo({ rev: 0, klici: [], nezeleni: { stevilke: [], dejaven: true } }), dir);
    assert.equal(await preveriKlicatelja(NEMEC, dir, PREUSMERITEV, zdaj + 6 * 86_400_000), null);
    assert.equal(await preveriKlicatelja(NEMEC, dir, PREUSMERITEV, zdaj + 8 * 86_400_000), "tujina");
    // sprememba na racunalniku znaka telefona ne izgubi
    await savePravila({ tujinaIzjeme: "+43" }, token, dir);
    assert.equal(await preveriKlicatelja(NEMEC, dir, PREUSMERITEV, zdaj), null);
  });
  it("SIP: glava Diversion pove, da je klic preusmeril telefon", async () => {
    const { dir, token } = await linija();
    await savePravila({ zavrniTujino: true }, token, dir);
    await izmenjajSinhron(preveriZahtevo({ rev: 0, klici: [], nezeleni: { stevilke: [], dejaven: true } }), dir);
    await potrdiOpozorilo(dir);
    const { sprejem } = pravaOdvisnostSluzbe(dir);
    assert.equal((await sprejem("SIP1", NEMEC, PREUSMERITEV)).ok, false);
    const razlogi = (await zavrnjeniKlici(dir)).map((k) => k.callSid);
    assert.deepEqual(razlogi, [], "ni zavrnjen kot tujina (ustavi ga sele kasnejsi pogoj)");
    await sprejem("SIP2", NEMEC, "");
    assert.deepEqual((await zavrnjeniKlici(dir)).map((k) => k.callSid), ["SIP2"]);
  });
  it("stik iz imenika in VIP iz tujine nista zavrnjena; blokiran stik je", async () => {
    const { dir, token } = await linija();
    await savePravila({ zavrniTujino: true }, token, dir);
    assert.equal(await preveriKlicatelja(NEMEC, dir), "tujina");
    await imenikShrani({ ime: "Stik", telefon: NEMEC }, token, dir);
    assert.equal(await preveriKlicatelja(NEMEC, dir), null);
    await writeFile(path.join(dir, "obvestila.json"), JSON.stringify({ vip: ["+43 1 555010"] }));
    assert.equal(await preveriKlicatelja("+431555010", dir), null);
    await blokirajStevilko(NEMEC, true, token, dir);
    assert.equal(await preveriKlicatelja(NEMEC, dir), "blokirana");
  });
  it("seznam zavrnjenih je omejen, ponovljen klic se zapise enkrat", async () => {
    const { dir } = await linija();
    for (let i = 0; i < NAJVEC_ZAVRNJENIH + 5; i++) await zapisiZavrnjenKlic({ callSid: `CA-${i}`, from: NEMEC, razlog: "tujina" }, dir);
    await zapisiZavrnjenKlic({ callSid: `CA-${NAJVEC_ZAVRNJENIH + 4}`, from: NEMEC, razlog: "tujina" }, dir);
    const z = await zavrnjeniKlici(dir);
    assert.equal(z.length, NAJVEC_ZAVRNJENIH);
    assert.equal(z.at(-1)!.callSid, `CA-${NAJVEC_ZAVRNJENIH + 4}`);
  });
  it("T1: VIP najprej zvoni uporabniku (vsi, izven), po neodgovoru prevzame Lina, brez drugega Dial", async () => {
    for (const prevzem of ["vsi", "izven"] as const) {
      const { dir } = await linija(prevzem);
      await writeFile(path.join(dir, "obvestila.json"), JSON.stringify({ vip: ["040 000 181"] }));
      const nocjo = new Date(2026, 0, 6, 23, 0);
      const vip = { CallSid: `CA-VIP-${prevzem}`, From: DOMACA, To: "+38615550123" };
      const prvi = await voice(dir, vip, "/api/voice/incoming", nocjo);
      assert.match(prvi, /<Dial/, prevzem);
      assert.match(prvi, /38640000199/);
      const drugi = await voice(dir, { ...vip, DialCallStatus: "no-answer" }, "/api/voice/turn", nocjo);
      assert.doesNotMatch(drugi, /<Dial/);
      assert.match(drugi, /<Gather/);
      assert.match(await voice(dir, { ...vip, CallSid: `${vip.CallSid}-B`, DialCallStatus: "completed" }, "/api/voice/turn", nocjo), /<Hangup/);
      sprostiAktivniKlic(dir, vip.CallSid);
      assert.doesNotMatch(await voice(dir, { CallSid: `CA-NE-${prevzem}`, From: "+38640000182", To: "+38615550123" }, "/api/voice/incoming", nocjo), /<Dial/, "drug klicatelj kot doslej");
    }
  });
});

describe("filter klicev: SIP in telefon", () => {
  it("SIP: blokiran klic dobi 603 pred vsako drugo preverbo", async () => {
    const { dir, token } = await linija();
    await blokirajStevilko(DOMACA, true, token, dir);
    await potrdiOpozorilo(dir);
    const s = new SipSluzba(pravaOdvisnostSluzbe(dir));
    const zavrnitve: unknown[] = [];
    const klic = (klicatelj: string) => ({ klicatelj, stanje: "zvoni", zavrni: (a: number, b: string) => zavrnitve.push([a, b]) });
    await (s as unknown as { naKlic(k: unknown): Promise<void> }).naKlic(klic("040000181"));
    assert.deepEqual(zavrnitve, [[603, "Decline"]]);
    assert.equal((await zavrnjeniKlici(dir)).length, 1);
    await (s as unknown as { naKlic(k: unknown): Promise<void> }).naKlic(klic("040000182"));
    assert.notDeepEqual(zavrnitve[1], [603, "Decline"]);
  });
  it("telefon: blokirana stevilka ne pride do pogovora; tujine tu ne zavrnemo (stiki telefona racunalniku niso znani)", async () => {
    const { dir, token } = await linija();
    const cas = () => new Date(2026, 0, 6, 10, 0);
    await savePravila({ zavrniTujino: true }, token, dir);
    await blokirajStevilko(DOMACA, true, token, dir);
    assert.equal(await sprejemKlicaTelefona(dir, "tel-1", cas, DOMACA), "zavrnjen");
    assert.equal(await sprejemKlicaTelefona(dir, "tel-2", cas, NEMEC), null);
    sprostiAktivniKlic(dir, "tel-2");
  });
  it("vezava G4: posnetek izreka gre v lokalni prepis skozi ocistiZaPrepis", async () => {
    assert.match(await readFile(new URL("./live/telefon-zagon.server.ts", import.meta.url), "utf8"), /prepisi: async \(pcm\) => prepisiLokalno\(await ocistiZaPrepis\(root, pcm\)\)/);
  });
  it("vezava: stevilka klicatelja pride do sprejema na obeh poteh telefona, ogrevanje klica preveri filter", async () => {
    const b = (p: string) => readFile(new URL(p, import.meta.url), "utf8");
    assert.equal((await b("./live/telefon-zagon.server.ts")).match(/sprejem: \(sid, od\) => sprejemTelefonaZOpozorilom\(root, sid, undefined, od\)/g)?.length, 2);
    assert.match(await b("./live/telefon-prikljucek.ts"), /o\.sprejem\(sid, klic\.remoteNumber\)/);
    assert.match(await b("./live/telefon-lokalni.ts"), /o\.sprejem\(k\.sid, k\.od\)/);
    assert.match(await b("./voice.server.ts"), /if \(await preveriKlicatelja\(params\.From \?\? "", r, preusmeril\(params\)\)\) return;/);
  });
});

it("izbira drzave po imenu: dovoljena drzava klice, ostala tujina je zavrnjena; vpisano ostane, brez podvojenih", () => {
  const sl = drzaveZaIzbiro("sl");
  assert.ok(sl.some((d) => d.koda === "+43" && d.ime === "Avstrija (+43)"), JSON.stringify(sl.slice(0, 3)));
  assert.ok(sl.every((d) => /^\+[1-9]\d{0,2}$/.test(d.koda) && d.koda !== "+386"));
  assert.match(sl.find((d) => d.koda === "+1")!.ime, /, … \(\+1\)$/, "skupna koda ne obljublja samo dveh drzav");
  assert.equal(dodajIzjemo("", "+43"), "+43");
  assert.equal(dodajIzjemo("+385, ", "+43"), "+385, +43");
  assert.equal(dodajIzjemo("+385, +43", "+43"), "+385, +43");
  const p = { zavrniTujino: true, tujinaIzjeme: dodajIzjemo("+385", "+43") };
  assert.equal(odlocitevFiltra("+431234567", p, []), null);
  assert.equal(odlocitevFiltra("+3851234567", p, []), null);
  assert.equal(odlocitevFiltra("+491234567", p, []), "tujina");
  assert.equal(odlocitevFiltra("+38640000000", p, []), null);
});
