// NALOGA-102: obojestranska seznanitev racunalnik <-> racunalnik s kodo, posteno stanje (Dosegljiv / Ni dosegljiv / Ni seznanjen),
// odstranitev v obe smeri in izbira racunalnika po shranjeni obremenitvi. Dva prava streznika asistentke na 127.0.0.1.
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import type { Server } from "node:https";
import { connect as tlsConnect } from "node:tls";
import { request as httpRequest } from "node:http";
import path from "node:path";
import { after, describe, it } from "node:test";
import { AsistentStreznik, POT, POTI_ODDALJENO } from "./asistent-streznik.server.ts";
import { pripraviKanal, preberiKanal } from "./kanal-claude.server.ts";
import { nizNaloge, nizSeznanitveRacunalnika } from "./kanal-claude.ts";
import { kljucReleja, type KljucReleja } from "./rele-lina.server.ts";
import type { Izvajalec } from "./asistent.server.ts";
import {
  NAJSTAREJSA_MERITEV_MS,
  NapakaSeznanitveRacunalnika,
  POT_ODSTRANI_RACUNALNIK,
  POT_SEZNANI_RACUNALNIK,
  dodajAliPosodobiRacunalnik,
  izberiRacunalnikZaNalogo,
  odpriKodoRacunalnika,
  odstraniSeznanitevRacunalnika,
  posodobiRacunalnike,
  preberiSeznanjeneRacunalnike,
  preveriStanjeOddaljenegaRacunalnika,
  razberiKodoRacunalnika,
  seznaniZRacunalnikom,
} from "./racunalniki-mreza.server.ts";

const IZVAJALEC: Izvajalec = { ime: "lazni", razpolozljiv: async () => true, zacni: async () => {}, odobri: async () => {}, ustavi: async () => {} };

type Rac = { dir: string; s: AsistentStreznik; vrata: number; odtis: string; kljuc: KljucReleja; zahtev: () => number; ustavljen: boolean };
const vsi: Rac[] = [];
after(async () => { for (const r of vsi) if (!r.ustavljen) await r.s.ustavi(); });

async function racunalnik(ime: string, obremenitev5: number, zdaj?: () => number): Promise<Rac> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-n102-"));
  await pripraviKanal([], dir);
  const s = new AsistentStreznik({ root: dir, izvajalec: IZVAJALEC, dnevnik: () => {}, obremenitev: () => ({ ime, jedra: 4, obremenitev5, prostMb: 6000 }), ...(zdaj ? { zdaj } : {}) });
  const z = await s.zazeni();
  let n = 0;
  (s as unknown as { streznik: Server }).streznik.on("request", () => n++);
  const r: Rac = { dir, s, vrata: z.vrata, odtis: z.odtis, kljuc: await kljucReleja(dir), zahtev: () => n, ustavljen: false };
  vsi.push(r);
  return r;
}
const koda = (r: Rac) => odpriKodoRacunalnika(r.dir, { naslov: "127.0.0.1", vrata: r.vrata, odtis: r.odtis }).niz;
const lastni = (r: Rac, ime: string) => ({ odtis: r.odtis, vrata: r.vrata, ime });
async function seznani(a: Rac, b: Rac) {
  return seznaniZRacunalnikom(koda(b), lastni(a, "Racunalnik A"), { dir: a.dir });
}
async function napaka(p: Promise<unknown>): Promise<string> {
  try { await p; } catch (e) { if (e instanceof NapakaSeznanitveRacunalnika) return e.razlog; throw e; }
  return "brez-napake";
}
/** Surov POST na streznik (pripet odtis ni pomemben: preizkus meri, kaj streznik sprejme). */
function post(r: Rac, pot: string, telo: unknown): Promise<{ status: number; data: { napaka?: string } }> {
  return new Promise((ok, ne) => {
    const b = Buffer.from(JSON.stringify(telo));
    const v = tlsConnect({ host: "127.0.0.1", port: r.vrata, rejectUnauthorized: false });
    v.once("secureConnect", () => {
      const z = httpRequest({ createConnection: () => v, method: "POST", path: pot, headers: { "content-type": "application/json", "content-length": b.length, host: "lina" } }, (res) => {
        let s = "";
        res.on("data", (d) => (s += d));
        res.on("end", () => { v.destroy(); ok({ status: res.statusCode ?? 0, data: JSON.parse(s || "{}") }); });
      });
      z.on("error", ne);
      z.end(b);
    });
    v.on("error", ne);
  });
}

describe("NALOGA-102: seznanitev racunalnik <-> racunalnik", () => {
  it("koda: niz se razbere nazaj, tuj ali pokvarjen niz je null", async () => {
    const b = await racunalnik("B", 1);
    const niz = koda(b);
    assert.deepEqual({ ...razberiKodoRacunalnika(niz), koda: "x" }, { naslov: "127.0.0.1", vrata: b.vrata, odtis: b.odtis, koda: "x" });
    for (const x of ["", "lina-racunalnik-1.", niz.slice(0, -3), "httpgateway://pair?x", 5, null, "lina-racunalnik-1." + Buffer.from('{"n":"a/b","v":1,"o":"' + "a".repeat(64) + '","k":"' + "A".repeat(22) + '"}').toString("base64url")]) {
      assert.equal(razberiKodoRacunalnika(x), null, String(x));
    }
  });

  it("obojestransko: ena koda zapise oba racunalnika s kljucem, stanje v obe smeri je Dosegljiv z obremenitvijo", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 2);
    const sezA = await seznani(a, b);
    assert.equal(sezA.length, 1);
    assert.equal(sezA[0]!.id, b.kljuc.id);
    assert.equal(sezA[0]!.kljuc, b.kljuc.javni);
    assert.equal(sezA[0]!.odtis, b.odtis);
    assert.equal(sezA[0]!.ime, "B");
    const sezB = await preberiSeznanjeneRacunalnike(b.dir);
    assert.equal(sezB.length, 1);
    assert.deepEqual({ id: sezB[0]!.id, kljuc: sezB[0]!.kljuc, odtis: sezB[0]!.odtis, vrata: sezB[0]!.vrata, naslov: sezB[0]!.naslov, ime: sezB[0]!.ime },
      { id: a.kljuc.id, kljuc: a.kljuc.javni, odtis: a.odtis, vrata: a.vrata, naslov: "127.0.0.1", ime: "Racunalnik A" });
    assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika(sezA[0]!, 5000, { dir: a.dir }), { dosegljiv: true, obremenitev5: 2, prostMb: 6000, jedra: 4 });
    assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika(sezB[0]!, 5000, { dir: b.dir }), { dosegljiv: true, obremenitev5: 0.5, prostMb: 6000, jedra: 4 });
    // racunalnik NI na seznamu naprav telefona (ne dobi pravic telefona)
    assert.equal((await preberiKanal(b.dir)).dovoljene.has(a.kljuc.id), false);
  });

  it("Ni seznanjen: zapis brez kljuca (rocno dodan) brez omrezja; drug racunalnik, ki nas ne pozna, vrne ni-seznanjen (ne Dostop zavrnjen)", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    const rocno = { id: "n-" + b.odtis.slice(0, 16), ime: "B", odtis: b.odtis, naslov: "127.0.0.1", vrata: b.vrata };
    assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika(rocno, 2000, { dir: a.dir }), { dosegljiv: false, razlog: "ni-seznanjen" });
    assert.equal(b.zahtev(), 0);
    // z (lazno) shranjenim kljucem: B nas ne pozna -> 403 ni_seznanjen
    assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika({ ...rocno, kljuc: b.kljuc.javni }, 2000, { dir: a.dir }), { dosegljiv: false, razlog: "ni-seznanjen" });
    assert.equal(b.zahtev(), 1);
  });

  it("Ni dosegljiv: ugasnjen racunalnik je nedosegljiv; napacen odtis: nic ne odide", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    const [r] = await seznani(a, b);
    assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika({ ...r!, odtis: "ab".repeat(32) }, 2000, { dir: a.dir }), { dosegljiv: false, razlog: "odtis" });
    const pred = b.zahtev();
    await b.s.ustavi();
    b.ustavljen = true;
    assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika(r!, 2000, { dir: a.dir }), { dosegljiv: false, razlog: "nedosegljiv" });
    assert.equal(b.zahtev(), pred);
  });

  it("legacy zapis z istim odtisom se ob seznanitvi zamenja (en racunalnik, id iz kljuca)", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    await dodajAliPosodobiRacunalnik({ id: "n-" + b.odtis.slice(0, 16), ime: "Rocno", odtis: b.odtis.toUpperCase(), naslov: "127.0.0.1", vrata: b.vrata }, a.dir);
    // stara meritev rocnega vnosa (»ni seznanjen«) ne sme ostati na novem vnosu (slepi pregled 102 #6: lazno stanje v vmesniku)
    await posodobiRacunalnike((sez) => sez.map((r) => ({ ...r, zadnjaObremenitev: { dosegljiv: false, razlog: "ni-seznanjen", preverjenoOb: new Date().toISOString() } })), a.dir);
    const sez = await seznani(a, b);
    assert.equal(sez.length, 1);
    assert.equal(sez[0]!.id, b.kljuc.id);
    assert.equal(sez[0]!.kljuc, b.kljuc.javni);
    assert.equal(sez[0]!.zadnjaObremenitev, undefined);
  });

  it("koda velja enkrat: ponovna uporaba, napacna koda, koda drugega racunalnika in potekla koda so zavrnjeni", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    const niz = koda(b);
    await seznaniZRacunalnikom(niz, lastni(a, "A"), { dir: a.dir });
    assert.equal(await napaka(seznaniZRacunalnikom(niz, lastni(a, "A"), { dir: a.dir })), "zavrnjeno");
    // nova koda na B, A poskusi s ponarejeno kodo (isti naslov in odtis, druga koda)
    koda(b);
    const p = razberiKodoRacunalnika(niz)!;
    const ponarejena = "lina-racunalnik-1." + Buffer.from(JSON.stringify({ n: p.naslov, v: p.vrata, o: p.odtis, k: randomBytes(16).toString("base64url") })).toString("base64url");
    assert.equal(await napaka(seznaniZRacunalnikom(ponarejena, lastni(a, "A"), { dir: a.dir })), "zavrnjeno");
    // koda tega racunalnika
    assert.equal(await napaka(seznaniZRacunalnikom(koda(a), lastni(a, "A"), { dir: a.dir })), "koda");
    // potekla koda (11 min)
    const c = await racunalnik("C", 1);
    const stara = odpriKodoRacunalnika(c.dir, { naslov: "127.0.0.1", vrata: c.vrata, odtis: c.odtis }, Date.now() - 11 * 60_000).niz;
    assert.equal(await napaka(seznaniZRacunalnikom(stara, lastni(a, "A"), { dir: a.dir })), "zavrnjeno");
    assert.equal((await preberiSeznanjeneRacunalnike(c.dir)).length, 0);
  });

  it("dve hkratni prijavi z isto kodo: uspe ena", async () => {
    const a1 = await racunalnik("A1", 0.5);
    const a2 = await racunalnik("A2", 0.5);
    const b = await racunalnik("B", 1);
    const niz = koda(b);
    const izidi = await Promise.all([
      napaka(seznaniZRacunalnikom(niz, lastni(a1, "A1"), { dir: a1.dir })),
      napaka(seznaniZRacunalnikom(niz, lastni(a2, "A2"), { dir: a2.dir })),
    ]);
    assert.deepEqual(izidi.sort(), ["brez-napake", "zavrnjeno"]);
    assert.equal((await preberiSeznanjeneRacunalnike(b.dir)).length, 1);
  });

  it("odtis v kodi se ne ujema: prijava ne odide (podpis in kljuc A ne prideta do napacnega streznika)", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    const p = razberiKodoRacunalnika(koda(b))!;
    const napacna = "lina-racunalnik-1." + Buffer.from(JSON.stringify({ n: p.naslov, v: p.vrata, o: "cd".repeat(32), k: p.koda })).toString("base64url");
    assert.equal(await napaka(seznaniZRacunalnikom(napacna, lastni(a, "A"), { dir: a.dir })), "odtis");
    assert.equal(b.zahtev(), 0);
  });

  it("streznik zavrne: id, ki ne pripada kljucu, podpis s tujim kljucem, odprta koda brez pravega podpisa", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    const k = razberiKodoRacunalnika(koda(b))!.koda;
    const cas = Date.now();
    const enkratni = randomBytes(16).toString("base64url");
    const telo = { koda: k, id: a.kljuc.id, kljuc: a.kljuc.javni, odtis: a.odtis, vrata: a.vrata, ime: "A", cas, enkratni };
    const podpis = a.kljuc.podpisi(Buffer.from(nizSeznanitveRacunalnika(k, a.kljuc.id, a.kljuc.javni, a.odtis, a.vrata, "A", cas, enkratni)));
    assert.equal((await post(b, POT_SEZNANI_RACUNALNIK, { ...telo, id: b.kljuc.id, podpis })).status, 400);
    const c = await racunalnik("C", 1);
    const tuj = c.kljuc.podpisi(Buffer.from(nizSeznanitveRacunalnika(k, a.kljuc.id, a.kljuc.javni, a.odtis, a.vrata, "A", cas, enkratni)));
    assert.equal((await post(b, POT_SEZNANI_RACUNALNIK, { ...telo, podpis: tuj })).status, 403);
    // drugo ime ali vrata kot podpisano
    assert.equal((await post(b, POT_SEZNANI_RACUNALNIK, { ...telo, vrata: a.vrata + 1, podpis, enkratni: randomBytes(16).toString("base64url") })).status, 403);
    assert.equal((await preberiSeznanjeneRacunalnike(b.dir)).length, 0);
    // koda se z zavrnjenimi poskusi ni porabila: pravi podpis uspe
    assert.equal((await post(b, POT_SEZNANI_RACUNALNIK, { ...telo, podpis })).status, 200);
    assert.equal((await preberiSeznanjeneRacunalnike(b.dir)).length, 1);
  });

  it("seznanjen racunalnik ima samo /stanje: naloga s podpisom racunalnika je zavrnjena; poti seznanitve niso na oddaljeni poti", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    await seznani(a, b);
    const cas = Date.now();
    const enkratni = randomBytes(16).toString("base64url");
    const id = randomBytes(16).toString("base64url");
    const podpis = a.kljuc.podpisi(Buffer.from(nizNaloge(id, a.kljuc.id, "zbrisi vse", cas, enkratni)));
    assert.equal((await post(b, `${POT}/naloga`, { id, posiljatelj: a.kljuc.id, besedilo: "zbrisi vse", cas, enkratni, podpis })).status, 403);
    assert.equal(POTI_ODDALJENO.has(POT_SEZNANI_RACUNALNIK), false);
    assert.equal(POTI_ODDALJENO.has(POT_ODSTRANI_RACUNALNIK), false);
  });

  it("odstranitev v obe smeri; drugi nedosegljiv: odstranjeno tu, drugi nas vidi kot Ni seznanjen", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    await seznani(a, b);
    const izid = await odstraniSeznanitevRacunalnika(b.kljuc.id, { dir: a.dir });
    assert.equal(izid.obvescen, true);
    assert.equal(izid.racunalniki.length, 0);
    assert.equal((await preberiSeznanjeneRacunalnike(b.dir)).length, 0);

    const c = await racunalnik("C", 1);
    await seznani(a, c);
    const [rC] = await preberiSeznanjeneRacunalnike(c.dir);
    await c.s.ustavi();
    c.ustavljen = true;
    const izid2 = await odstraniSeznanitevRacunalnika(c.kljuc.id, { dir: a.dir, timeoutMs: 1000 });
    assert.equal(izid2.obvescen, false);
    assert.equal(izid2.racunalniki.length, 0);
    // C ima A se zapisanega, A C-ja ne pozna vec: preverba s C pokaze »Ni seznanjen« (ne lazna zelena)
    assert.equal(rC!.id, a.kljuc.id);
    assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika(rC!, 3000, { dir: c.dir }), { dosegljiv: false, razlog: "ni-seznanjen" });
  });

  it("prosnja za odstranitev s tujim kljucem ne odstrani nicesar", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    await seznani(a, b);
    const c = await racunalnik("C", 1);
    const cas = Date.now();
    const enkratni = randomBytes(16).toString("base64url");
    const { nizOdstranitveRacunalnika } = await import("./kanal-claude.ts");
    const podpis = c.kljuc.podpisi(Buffer.from(nizOdstranitveRacunalnika(a.kljuc.id, b.kljuc.id, cas, enkratni)));
    assert.equal((await post(b, POT_ODSTRANI_RACUNALNIK, { posiljatelj: a.kljuc.id, cas, enkratni, podpis })).status, 403);
    assert.equal((await preberiSeznanjeneRacunalnike(b.dir)).length, 1);
  });

  it("slepi pregled 102 #2: prosnje za odstranitev, poslane enemu racunalniku, ta ne more ponoviti pri tretjem", async () => {
    const a = await racunalnik("A", 0.5);
    const m = await racunalnik("M", 1);
    const c = await racunalnik("C", 1);
    await seznani(a, m);
    await seznani(a, c);
    const cas = Date.now();
    const enkratni = randomBytes(16).toString("base64url");
    const { nizOdstranitveRacunalnika } = await import("./kanal-claude.ts");
    // podpis, ki ga A poslje M-ju (prejemnik M); M ga posreduje C-ju
    const podpis = a.kljuc.podpisi(Buffer.from(nizOdstranitveRacunalnika(a.kljuc.id, m.kljuc.id, cas, enkratni)));
    assert.equal((await post(c, POT_ODSTRANI_RACUNALNIK, { posiljatelj: a.kljuc.id, cas, enkratni, podpis })).status, 403);
    assert.equal((await preberiSeznanjeneRacunalnike(c.dir)).length, 1);
    assert.equal((await post(m, POT_ODSTRANI_RACUNALNIK, { posiljatelj: a.kljuc.id, cas, enkratni, podpis })).status, 200);
    assert.equal((await preberiSeznanjeneRacunalnike(m.dir)).length, 0);
  });

  it("slepi pregled 102 #3: imetnik kode z odtisom drugega seznanjenega racunalnika ne prepise njegovega vnosa", async () => {
    const b = await racunalnik("B", 1);
    const d = await racunalnik("D", 1);
    const e = await racunalnik("E", 1);
    await seznani(d, b);
    await seznaniZRacunalnikom(koda(b), { odtis: d.odtis, vrata: e.vrata, ime: "E" }, { dir: e.dir });
    const sez = await preberiSeznanjeneRacunalnike(b.dir);
    assert.equal(sez.length, 2);
    const vD = sez.find((x) => x.id === d.kljuc.id);
    assert.equal(vD?.kljuc, d.kljuc.javni);
    assert.equal(vD?.vrata, d.vrata);
  });

  it("slepi pregled 102 #5: neberljiv seznam na drugem racunalniku ni »Ni seznanjen« (503 -> odgovor)", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    const [r] = await seznani(a, b);
    const { writeFile } = await import("node:fs/promises");
    await writeFile(path.join(b.dir, "moji-racunalniki.json"), "{pokvarjen");
    assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika(r!, 3000, { dir: a.dir }), { dosegljiv: false, razlog: "odgovor" });
  });

  it("drugi krog 102 #1: zamenjan rocni vnos obdrzi lastnikovo prepoved predaje in id releja", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    await dodajAliPosodobiRacunalnik({ id: "n-" + b.odtis.slice(0, 16), ime: "Rocno", odtis: b.odtis, naslov: "127.0.0.1", vrata: b.vrata, releId: "rele-12345", dovoliPredajo: false }, a.dir);
    const [r] = await seznani(a, b);
    assert.equal(r!.dovoliPredajo, false);
    assert.equal(r!.releId, "rele-12345");
  });

  it("drugi krog 102 #3: zapis na B ne uspe - koda ni izgubljena, po popravku seznama ista koda uspe", async () => {
    const a = await racunalnik("A", 0.5);
    const b = await racunalnik("B", 1);
    const { mkdir, rmdir } = await import("node:fs/promises");
    const pot = path.join(b.dir, "moji-racunalniki.json");
    await mkdir(pot);
    const niz = koda(b);
    assert.equal(await napaka(seznaniZRacunalnikom(niz, lastni(a, "A"), { dir: a.dir })), "odgovor");
    await rmdir(pot);
    assert.equal(await napaka(seznaniZRacunalnikom(niz, lastni(a, "A"), { dir: a.dir })), "brez-napake");
    assert.equal((await preberiSeznanjeneRacunalnike(b.dir)).length, 1);
  });

  it("slepi pregled 102 #1: uskladitev kljucev ne prepise racunalnika, seznanjenega med izmenjavo", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n102-usk-"));
    await dodajAliPosodobiRacunalnik({ id: "n-prvi", ime: "Prvi", odtis: "ab".repeat(32), naslov: "192.168.1.5" }, dir);
    const { uskladiKljuceZDrugimiRacunalniki, zapisiSeznanjenRacunalnik } = await import("./racunalniki-mreza.server.ts");
    await uskladiKljuceZDrugimiRacunalniki(dir, {
      izmenjava: async () => {
        await zapisiSeznanjenRacunalnik({ id: "n-0123456789abcdef", ime: "Nov", odtis: "cd".repeat(32), naslov: "192.168.1.6", vrata: 8446, kljuc: "k" }, dir);
        return true;
      },
    });
    const sez = await preberiSeznanjeneRacunalnike(dir);
    assert.deepEqual(sez.map((x) => x.id).sort(), ["n-0123456789abcdef", "n-prvi"]);
    assert.ok(sez.find((x) => x.id === "n-prvi")?.zadnjaSinhronizacija);
  });
});

describe("NALOGA-102: odprte kode in vrsta so ene za proces", () => {
  it("koda, odprta prek ene kopije modula, velja v drugi (strezniske funkcije in streznik asistentke)", async () => {
    const drugi = await import("./racunalniki-mreza.server.ts?kopija=" + Date.now()) as typeof import("./racunalniki-mreza.server.ts");
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n102-kop-"));
    const { niz } = drugi.odpriKodoRacunalnika(dir, { naslov: "192.168.1.5", vrata: 8446, odtis: "ab".repeat(32) });
    const { kodaRacunalnikaOdprta, porabiKodoRacunalnika } = await import("./racunalniki-mreza.server.ts");
    assert.equal(kodaRacunalnikaOdprta(dir), true);
    assert.equal(porabiKodoRacunalnika(dir, razberiKodoRacunalnika(niz)!.koda), true);
  });
});

describe("NALOGA-102: razporeditev dela po shranjeni obremenitvi (brez omrezja)", () => {
  const lokalno = () => ({ ime: "Ta", jedra: 4, obremenitev5: 6, prostMb: 4000 });
  async function seznam(vnosi: Array<{ id: string; kljuc?: string; ob5?: number; starost?: number; dosegljiv?: boolean }>, zdaj: number) {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n102-izb-"));
    await posodobiRacunalnike(() => vnosi.map((v) => ({
      id: v.id, ime: v.id, odtis: "ab".repeat(32), naslov: "192.168.1.9", vrata: 8446, kljuc: v.kljuc, dovoliPredajo: true,
      zadnjaObremenitev: { dosegljiv: v.dosegljiv ?? true, jedra: 4, obremenitev5: v.ob5, prostMb: 6000, preverjenoOb: new Date(zdaj - (v.starost ?? 0)).toISOString() },
    })), dir);
    return dir;
  }
  const zdaj = Date.parse("2026-11-30T10:00:00Z");

  it("izbere najmanj obremenjenega seznanjenega s svezo meritvijo", async () => {
    const dir = await seznam([{ id: "n-a", kljuc: "k", ob5: 3 }, { id: "n-b", kljuc: "k", ob5: 1 }], zdaj);
    const iz = await izberiRacunalnikZaNalogo(dir, { lokalnaObremenitev: lokalno, zdaj });
    assert.equal(iz.cilj, "oddaljeno");
    assert.equal(iz.racunalnik?.id, "n-b");
  });

  it("nesezanjen (brez kljuca), stara meritev, meritev iz prihodnosti in nedosegljiv niso izbrani", async () => {
    const dir = await seznam([
      { id: "n-brez-kljuca", ob5: 0.1 },
      { id: "n-stara", kljuc: "k", ob5: 0.1, starost: NAJSTAREJSA_MERITEV_MS + 1 },
      { id: "n-prihodnost", kljuc: "k", ob5: 0.1, starost: -60_000 },
      { id: "n-nedosegljiv", kljuc: "k", ob5: 0.1, dosegljiv: false },
    ], zdaj);
    const iz = await izberiRacunalnikZaNalogo(dir, { lokalnaObremenitev: lokalno, zdaj });
    assert.equal(iz.cilj, "lokalno");
  });
});
