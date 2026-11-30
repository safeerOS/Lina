// NALOGA-112: IPv6 z zono (posteno sporocilo namesto »koda zavrnjena«) in nov naslov seznanjenega racunalnika po DHCP (zapis samo,
// ce na novem naslovu odgovori isti racunalnik: pripet odtis + podpisano /stanje). Pravi strezniki asistentke na 127.0.0.x.
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import type { Server } from "node:https";
import { connect as netConnect, createServer as createNetServer } from "node:net";
import path from "node:path";
import { after, describe, it } from "node:test";
import { AsistentStreznik } from "./asistent-streznik.server.ts";
import { pripraviKanal } from "./kanal-claude.server.ts";
import { kljucReleja, type KljucReleja } from "./rele-lina.server.ts";
import type { Izvajalec } from "./asistent.server.ts";
import * as mreza from "./racunalniki-mreza.server.ts";
import { posodobiRacunalnike, preberiSeznanjeneRacunalnike, preveriStanjeOddaljenegaRacunalnika, seznaniZRacunalnikom, NapakaSeznanitveRacunalnika, odpriKodoRacunalnika } from "./racunalniki-mreza.server.ts";

const IZVAJALEC: Izvajalec = { ime: "lazni", razpolozljiv: async () => true, zacni: async () => {}, odobri: async () => {}, ustavi: async () => {} };

type Rac = { dir: string; s: AsistentStreznik; vrata: number; odtis: string; kljuc: KljucReleja; zahtev: () => number };
const vsi: Rac[] = [];
const drugi: Array<{ close: () => void }> = [];
after(async () => {
  for (const r of vsi) await r.s.ustavi().catch(() => undefined);
  for (const d of drugi) d.close();
});

async function racunalnik(ime: string, naslov?: string): Promise<Rac> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-n112-"));
  await pripraviKanal([], dir);
  const s = new AsistentStreznik({ root: dir, izvajalec: IZVAJALEC, dnevnik: () => {}, obremenitev: () => ({ ime, jedra: 4, obremenitev5: 1, prostMb: 6000 }), ...(naslov ? { naslov } : {}) });
  const z = await s.zazeni();
  let n = 0;
  (s as unknown as { streznik: Server }).streznik.on("request", () => n++);
  const r: Rac = { dir, s, vrata: z.vrata, odtis: z.odtis, kljuc: await kljucReleja(dir), zahtev: () => n };
  vsi.push(r);
  return r;
}
const koda = (r: Rac, naslov = "127.0.0.1") => odpriKodoRacunalnika(r.dir, { naslov, vrata: r.vrata, odtis: r.odtis }).niz;
async function razlog(p: Promise<unknown>): Promise<string> {
  try { await p; } catch (e) { if (e instanceof NapakaSeznanitveRacunalnika) return e.razlog; throw e; }
  return "brez-napake";
}
async function zapisB(a: Rac, b: Rac) {
  return (await preberiSeznanjeneRacunalnike(b.dir)).find((x) => x.id === a.kljuc.id);
}
/** Caka (najvec 5 s), da pogoj velja - preverba novega naslova tece za odgovorom /stanje. */
async function pocakaj(pogoj: () => Promise<boolean>, ms = 5000): Promise<boolean> {
  const konec = Date.now() + ms;
  while (Date.now() < konec) {
    if (await pogoj()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return pogoj();
}
const nov = (mreza as Record<string, unknown>).preveriNovNaslovRacunalnika as
  | ((id: string, k: string, o: { dir?: string; vir: "zahteva" | "lastnik"; timeoutMs?: number }) => Promise<string>)
  | undefined;

describe("NALOGA-112: IPv6 z zono", () => {
  it("kontrola: streznik asistentke se ne veze na naslov na povezavi - zahteva z zono do njega ne pride (zona je samo na vnosu)", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n112-"));
    for (const n of ["fe80::1%eth0", "fe80::1"]) {
      const s = new AsistentStreznik({ root: dir, izvajalec: IZVAJALEC, dnevnik: () => {}, naslov: n });
      await assert.rejects(s.zazeni(), /127\.0\.0\.1 ali zasebnem/, n);
    }
  });

  it("koda z naslovom z zono: razlog »zona«, ne »koda« (nic ne odide)", async () => {
    const a = await racunalnik("A");
    const niz = "lina-racunalnik-1." + Buffer.from(JSON.stringify({ n: "[fe80::1%eth0]", v: 8446, o: "a".repeat(64), k: "A".repeat(22) })).toString("base64url");
    assert.equal(await razlog(seznaniZRacunalnikom(niz, { odtis: a.odtis, vrata: a.vrata, ime: "A" }, { dir: a.dir })), "zona");
    const win = "lina-racunalnik-1." + Buffer.from(JSON.stringify({ n: "[fe80::1%12]", v: 8446, o: "a".repeat(64), k: "A".repeat(22) })).toString("base64url");
    assert.equal(await razlog(seznaniZRacunalnikom(win, { odtis: a.odtis, vrata: a.vrata, ime: "A" }, { dir: a.dir })), "zona");
    // slepi pregled 112 #6: naslov na povezavi brez zone
    const ll = "lina-racunalnik-1." + Buffer.from(JSON.stringify({ n: "[fe80::1]", v: 8446, o: "a".repeat(64), k: "A".repeat(22) })).toString("base64url");
    assert.equal(await razlog(seznaniZRacunalnikom(ll, { odtis: a.odtis, vrata: a.vrata, ime: "A" }, { dir: a.dir })), "zona");
    // kontrola: pokvarjena koda brez zone ostane »koda«
    const slaba = "lina-racunalnik-1." + Buffer.from(JSON.stringify({ n: "a/b", v: 8446, o: "a".repeat(64), k: "A".repeat(22) })).toString("base64url");
    assert.equal(await razlog(seznaniZRacunalnikom(slaba, { odtis: a.odtis, vrata: a.vrata, ime: "A" }, { dir: a.dir })), "koda");
  });

  it("odpri kodo na naslovu z zono: razlog »zona« (NapakaSeznanitveRacunalnika), ne splosna napaka", async () => {
    const b = await racunalnik("B");
    for (const n of ["fe80::1%eth0", "fe80::1%12", "[fe80::1%eth0]"]) {
      assert.equal(await razlog(Promise.resolve().then(() => koda(b, n))), "zona", n);
    }
    // kontrola: navaden IPv4 in ULA odpreta kodo
    assert.match(koda(b, "192.168.1.5"), /^lina-racunalnik-1\./);
    assert.match(koda(b, "fd00::5"), /^lina-racunalnik-1\./);
  });

  it("naslovZZono / razlogNaslova: zona in naslov na povezavi da »zona«, ime in IP sta sprejeta", () => {
    const { naslovZZono, razlogNaslova } = mreza as unknown as { naslovZZono: (x: unknown) => boolean; razlogNaslova: (x: string) => string | null };
    for (const x of ["fe80::1%eth0", "[fe80::1%eth0]", "fe80::1%12", "FE80::abcd", "febf::1", "fd00::1%eth0"]) assert.equal(naslovZZono(x), true, x);
    for (const x of ["192.168.1.5", "[fd00::1]", "fd00::1", "fe80", "fe80.local", "racunalnik", "fec0::1", 5]) assert.equal(naslovZZono(x), false, String(x));
    assert.equal(razlogNaslova("fe80::1%eth0"), "zona");
    assert.equal(razlogNaslova("a/b"), "naslov");
    assert.equal(razlogNaslova("fd00::1"), null);
    assert.equal(razlogNaslova("pc.local"), null);
    // slepi pregled 112 #2: ip:vrata ni IPv6
    for (const x of ["192.168.1.5:8446", "[192.168.1.5:8446]", "[192.168.1.5]", "a:b", "[:::]", "[pc.local]"]) assert.equal(razlogNaslova(x), "naslov", x);
    // drugi krog 112 #5: stevilske oblike, ki jih razresevalnik bere kot IPv4, in nedoloceni naslovi
    for (const x of ["010.0.0.1", "127.1", "2130706433", "0x7f.1", "0.0.0.0", "[::]", "::", "999.1.1.1"]) assert.equal(razlogNaslova(x), "naslov", x);
    const { normirajNaslov } = mreza as unknown as { normirajNaslov: (x: string) => string | null };
    assert.equal(normirajNaslov("FD00::1"), "[fd00::1]");
    assert.equal(normirajNaslov(" 192.168.1.5 "), "192.168.1.5");
  });
});

describe("NALOGA-112: nov naslov po DHCP (isti racunalnik po odtisu, brez nove seznanitve)", () => {
  /** A in B seznanjena prek 127.0.0.1, nato B misli, da je A na starem (mrtvem) naslovu 127.0.0.9. */
  async function parStarNaslov() {
    const a = await racunalnik("A");
    const b = await racunalnik("B");
    const [zB] = await seznaniZRacunalnikom(koda(b), { odtis: a.odtis, vrata: a.vrata, ime: "A" }, { dir: a.dir });
    await posodobiRacunalnike((sez) => sez.map((x) => (x.id === a.kljuc.id ? { ...x, naslov: "127.0.0.9" } : x)), b.dir);
    const staro = (await zapisB(a, b))!;
    assert.equal((await preveriStanjeOddaljenegaRacunalnika(staro, 1500, { dir: b.dir })).dosegljiv, false, "kontrola: star naslov je mrtev");
    return { a, b, zB: zB! };
  }

  it("A (nov naslov) preveri B: B zapise naslov vticnice sele, ko na njem odgovori isti A; nato je A spet Dosegljiv", async () => {
    const { a, b, zB } = await parStarNaslov();
    assert.equal((await preveriStanjeOddaljenegaRacunalnika(zB, 5000, { dir: a.dir })).dosegljiv, true);
    assert.ok(await pocakaj(async () => (await zapisB(a, b))?.naslov === "127.0.0.1"), "B je zapisal novi naslov A");
    const z = (await zapisB(a, b))!;
    assert.equal(z.kljuc, a.kljuc.javni);
    assert.equal(z.odtis, a.odtis);
    assert.equal(z.zadnjaObremenitev?.dosegljiv, true);
    assert.equal((await preveriStanjeOddaljenegaRacunalnika(z, 5000, { dir: b.dir })).dosegljiv, true);
  });

  it("posrednik prenese veljavno podpisano zahtevo A do B in promet do pravega A: naslov ostane, dokler star naslov odgovarja", { skip: process.platform === "darwin" ? "127.0.0.3 na macOS ni" : false }, async () => {
    assert.ok(nov, "preveriNovNaslovRacunalnika obstaja");
    const a = await racunalnik("A");
    const b = await racunalnik("B");
    const [zB] = await seznaniZRacunalnikom(koda(b), { odtis: a.odtis, vrata: a.vrata, ime: "A" }, { dir: a.dir });
    assert.equal((await zapisB(a, b))?.naslov, "127.0.0.1", "kontrola: B ima delujoc naslov A");
    // napadalec M na 127.0.0.3: na vratih A prenasa TCP do pravega A (odtis se na kandidatu UJEMA), drug posrednik nese zahtevo A do B
    let doA = 0;
    const doPravegaA = createNetServer((c) => {
      doA++;
      const d = netConnect({ host: "127.0.0.1", port: a.vrata });
      c.pipe(d).pipe(c);
      c.on("error", () => d.destroy());
      d.on("error", () => c.destroy());
    });
    await new Promise<void>((ok, ne) => { doPravegaA.once("error", ne); doPravegaA.listen(a.vrata, "127.0.0.3", () => ok()); });
    drugi.push(doPravegaA);
    const posrednik = createNetServer((c) => {
      const d = netConnect({ host: "127.0.0.1", port: b.vrata, localAddress: "127.0.0.3" });
      c.pipe(d).pipe(c);
      c.on("error", () => d.destroy());
      d.on("error", () => c.destroy());
    });
    await new Promise<void>((ok) => posrednik.listen(0, "127.0.0.1", () => ok()));
    drugi.push(posrednik);
    const vrataP = (posrednik.address() as { port: number }).port;
    // kontrola: kandidat 127.0.0.3 bi preverbo po odtisu PRESTAL (posrednik do pravega A)
    assert.equal((await preveriStanjeOddaljenegaRacunalnika({ ...(await zapisB(a, b))!, naslov: "127.0.0.3" }, 5000, { dir: b.dir })).dosegljiv, true);
    assert.ok(doA >= 1, "kontrola: posrednik do A deluje");
    const doAPrej = doA;
    const zahtevAPrej = a.zahtev();
    assert.equal((await preveriStanjeOddaljenegaRacunalnika({ ...zB!, vrata: vrataP }, 5000, { dir: a.dir })).dosegljiv, true, "kontrola: zahteva prek posrednika je veljavna");
    // B se odzove s preverbo (stari naslov ali kandidat) - obe pripeljeta do A; pocakaj nanjo, nato se kratko na odlocitev
    assert.ok(await pocakaj(async () => a.zahtev() > zahtevAPrej), "kontrola: B je ob zahtevi prek posrednika preverjal A");
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(doA, doAPrej, "B ni preverjal kandidata posrednika (star naslov odgovarja)");
    assert.equal((await zapisB(a, b))?.naslov, "127.0.0.1", "naslov se ne zamenja s posrednikovim");
    // neposredno (brez premora): vir zahteva s kandidatom posrednika -> star naslov odgovarja -> »enak«
    assert.equal(await nov!(a.kljuc.id, "127.0.0.4", { dir: b.dir, vir: "zahteva", timeoutMs: 3000 }), "enak");
    assert.equal((await zapisB(a, b))?.naslov, "127.0.0.1");
  });

  it("lastnik vpise nov naslov: zapis samo, ce odgovori isti racunalnik; drug racunalnik ali mrtev naslov ne spremeni nicesar", async () => {
    assert.ok(nov, "preveriNovNaslovRacunalnika obstaja");
    const { a, b } = await parStarNaslov();
    const c = await racunalnik("C");
    // C na 127.0.0.1 z drugimi vrati: isti naslov, drug racunalnik -> odtis se ne ujema
    await posodobiRacunalnike((sez) => sez.map((x) => (x.id === a.kljuc.id ? { ...x, vrata: c.vrata } : x)), b.dir);
    assert.equal(await nov!(a.kljuc.id, "127.0.0.1", { dir: b.dir, vir: "lastnik", timeoutMs: 3000 }), "odtis");
    assert.equal((await zapisB(a, b))?.naslov, "127.0.0.9");
    await posodobiRacunalnike((sez) => sez.map((x) => (x.id === a.kljuc.id ? { ...x, vrata: a.vrata } : x)), b.dir);
    assert.equal(await nov!(a.kljuc.id, "127.0.0.8", { dir: b.dir, vir: "lastnik", timeoutMs: 1500 }), "nedosegljiv");
    assert.equal(await nov!(a.kljuc.id, "fe80::1%eth0", { dir: b.dir, vir: "lastnik" }), "zona");
    assert.equal(await nov!(a.kljuc.id, "a/b", { dir: b.dir, vir: "lastnik" }), "naslov");
    assert.equal(await nov!("n-0000000000000000", "127.0.0.1", { dir: b.dir, vir: "lastnik" }), "ni-seznanjen");
    assert.equal((await zapisB(a, b))?.naslov, "127.0.0.9");
    assert.equal(await nov!(a.kljuc.id, "127.0.0.1", { dir: b.dir, vir: "lastnik", timeoutMs: 3000 }), "posodobljeno");
    assert.equal((await zapisB(a, b))?.naslov, "127.0.0.1");
    // lastnik vpise isti naslov: preveri se znova (ne lazni »odgovoril je«)
    assert.equal(await nov!(a.kljuc.id, "127.0.0.1", { dir: b.dir, vir: "lastnik", timeoutMs: 3000 }), "posodobljeno");
    assert.equal(await nov!(a.kljuc.id, "192.168.1.5:8446", { dir: b.dir, vir: "lastnik" }), "naslov");
  });

  it("vir zahteva ne zamenja imena gostitelja, ki ga je izbral lastnik, in ne sprejme imena", async () => {
    assert.ok(nov);
    const { a, b } = await parStarNaslov();
    await posodobiRacunalnike((sez) => sez.map((x) => (x.id === a.kljuc.id ? { ...x, naslov: "racunalnik-a.local" } : x)), b.dir);
    assert.equal(await nov!(a.kljuc.id, "127.0.0.1", { dir: b.dir, vir: "zahteva" }), "enak");
    assert.equal(await nov!(a.kljuc.id, "localhost", { dir: b.dir, vir: "zahteva" }), "naslov");
    assert.equal((await zapisB(a, b))?.naslov, "racunalnik-a.local");
  });

  it("koda z naslovom v nenormirani obliki ([192.168.1.5], [FD00::1], [::]) ni prava koda", async () => {
    const { razberiKodoRacunalnika } = mreza as unknown as { razberiKodoRacunalnika: (x: string) => unknown };
    for (const n of ["[192.168.1.5]", "[FD00::1]", "[::]", "010.0.0.1"]) {
      const niz = "lina-racunalnik-1." + Buffer.from(JSON.stringify({ n, v: 8446, o: "a".repeat(64), k: "A".repeat(22) })).toString("base64url");
      assert.equal(razberiKodoRacunalnika(niz), null, n);
    }
    const ok = "lina-racunalnik-1." + Buffer.from(JSON.stringify({ n: "[fd00::1]", v: 8446, o: "a".repeat(64), k: "A".repeat(22) })).toString("base64url");
    assert.notEqual(razberiKodoRacunalnika(ok), null, "kontrola: normirana oblika je sprejeta");
  });

  it("vrata, spremenjena med preverbo, ostanejo (zapis samo nespremenjenega vnosa)", async () => {
    assert.ok(nov);
    const { a, b } = await parStarNaslov();
    const p = nov!(a.kljuc.id, "127.0.0.1", { dir: b.dir, vir: "lastnik", timeoutMs: 3000 });
    await posodobiRacunalnike((sez) => sez.map((x) => (x.id === a.kljuc.id ? { ...x, vrata: 4444 } : x)), b.dir);
    const izid = await p;
    const z = (await zapisB(a, b))!;
    assert.equal(z.vrata, 4444);
    assert.equal(z.naslov, "127.0.0.9", `izid ${izid}: preverjena kombinacija ni vec zapisana, zato se naslov ne zamenja`);
  });

  it("zapis med preverbo odstranjenega racunalnika ne vrne (vnos ostane odstranjen)", async () => {
    assert.ok(nov);
    const { a, b } = await parStarNaslov();
    const p = nov!(a.kljuc.id, "127.0.0.1", { dir: b.dir, vir: "lastnik", timeoutMs: 3000 });
    // med preverbo lastnik odstrani A na B
    await posodobiRacunalnike((sez) => sez.filter((x) => x.id !== a.kljuc.id), b.dir);
    assert.equal(await p, "ni-seznanjen");
    assert.equal(await zapisB(a, b), undefined);
    const json = JSON.parse(await readFile(path.join(b.dir, "moji-racunalniki.json"), "utf8")) as { racunalniki: unknown[] };
    assert.equal(json.racunalniki.length, 0);
  });
});
