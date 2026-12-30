/**
 * Potrditve na obeh napravah (lastnik 27. 12. 2026): dogodek shrambe vprasanj (nastalo/zaprto), cakanje na spremembo, pravilo vrst
 * (telefon mcp/listine/avtonomije ne dovoli), rok vrste, locena meja premoscenih vrst, tekma dveh naprav, resnicni izid »odgovorjeno drugje«.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as S from "./vprasanja-agentov.server.ts";
import * as V from "./vprasanja-agentov.ts";

type Dogodek = { zap: number; vrsta: string; id?: string; naloga: string; izid?: string; kdo?: string; vrstaVprasanja?: string };

async function zRoot(delo: (root: string, dogodki: Dogodek[]) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), "lina-vd-"));
  const dogodki: Dogodek[] = [];
  const odjavi = S.naVprasanja(root, (d: Dogodek) => void dogodki.push(d));
  S.odpriTekVLini(root, "o-1", "", true);
  const ziv = setInterval(() => undefined, 1000); // casovnik roka vprasanja je unref: brez tega bi se preizkus roka koncal prej
  try {
    await delo(root, dogodki);
  } finally {
    clearInterval(ziv);
    odjavi();
    S.koncajTekVLini(root, "o-1", true);
    S.prekiniCakanja(root);
    await rm(root, { recursive: true, force: true });
  }
}
const odprta = (root: string) => S.stanjeVprasanjZaRoot(root).vprasanja.filter((v) => v.stanje === "caka");
const javno = (root: string, id: string) => S.stanjeVprasanjZaRoot(root).vprasanja.find((v) => v.id === id)!;
const dnevnik = async (root: string) => (await readFile(path.join(root, V.DNEVNIK_ODLOCITEV), "utf8").catch(() => "")).split("\n").filter(Boolean).map((v) => JSON.parse(v) as { id: string; odlocitev: string; kdo: string });
const vprasanj = (d: Dogodek[]) => d.filter((x) => x.vrsta !== "tek");

test("A: nastanek in vsako zaprtje (odgovor, rok, preklic, konec teka) javita dogodek natanko enkrat, brez vsebine", async () => {
  await zRoot(async (root, dogodki) => {
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "skrivnost-123" });
    assert.deepEqual(vprasanj(dogodki).map((d) => [d.vrsta, d.id]), [["nastalo", a.id]]);
    assert.ok(!JSON.stringify(dogodki).includes("skrivnost-123"), "dogodek ne nosi vsebine vprasanja");
    await S.odgovoriNaVprasanje(root, a.id, "dovoli", javno(root, a.id).zgostitev, "lastnik");
    const b = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "b" }, 15);
    assert.equal((await b.odgovor).kdo, "rok");
    const c = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "c" });
    S.prekliciVprasanjeVLini(root, c.id);
    await c.odgovor;
    const d = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "d" });
    S.koncajTekVLini(root, "o-1", true);
    await d.odgovor;
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(vprasanj(dogodki).filter((x) => x.vrsta === "zaprto").map((x) => [x.id, x.izid, x.kdo]), [
      [a.id, "dovoljeno", "lastnik"], [b.id, "zavrnjeno", "rok"], [c.id, "zavrnjeno", "preklic"], [d.id, "zavrnjeno", "konec"],
    ]);
    const zap = dogodki.map((x) => x.zap);
    assert.deepEqual(zap, [...zap].sort((x, y) => x - y), "zaporedna stevilka samo raste");
    assert.equal(new Set(zap).size, zap.length);
  });
});

test("A: napaka narocnika ne ustavi zaprtja; odjava velja", async () => {
  await zRoot(async (root) => {
    let klicev = 0;
    const odjavi = S.naVprasanja(root, () => { klicev++; throw new Error("narocnik"); });
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "a" });
    await S.odgovoriNaVprasanje(root, a.id, "zavrni", javno(root, a.id).zgostitev, "lastnik");
    assert.equal((await a.odgovor).dovoli, false);
    assert.equal(klicev, 2);
    odjavi();
    S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "b" });
    assert.equal(klicev, 2);
  });
});

test("A/B/E: cakanje na spremembo - takoj ob razliki, ob dogodku, po roku brez spremembe, ob prekinitvi; meja cakalcev zavrne varno", async () => {
  await zRoot(async (root) => {
    const zdaj = S.zapVprasanj(root);
    assert.deepEqual(await S.cakajSpremembo(root, zdaj - 1, 5000), { zap: zdaj, cakal: false });
    const t0 = Date.now();
    const cakanje = S.cakajSpremembo(root, zdaj, 5000);
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "a" });
    const r = await cakanje;
    assert.ok(r.zap > zdaj && Date.now() - t0 < 1000, "odgovor takoj ob nastanku");
    assert.deepEqual(await S.cakajSpremembo(root, r.zap, 30), { zap: r.zap, cakal: true });
    const ac = new AbortController();
    const prekinjeno = S.cakajSpremembo(root, r.zap, 5000, { signal: ac.signal });
    ac.abort();
    assert.equal((await prekinjeno).zap, r.zap);
    // meja na kljuc (naprava) in skupaj: odvecni dobi takojsen odgovor, cakajoci ostanejo
    const cakalci = Array.from({ length: S.NAJVEC_CAKALCEV_NA_KLJUC }, () => S.cakajSpremembo(root, r.zap, 5000, { kljuc: "naprava:a" }));
    assert.deepEqual(await S.cakajSpremembo(root, r.zap, 5000, { kljuc: "naprava:a" }), { zap: r.zap, cakal: false });
    const drugi = Array.from({ length: S.NAJVEC_CAKALCEV_SKUPAJ - S.NAJVEC_CAKALCEV_NA_KLJUC }, (_x, i) => S.cakajSpremembo(root, r.zap, 5000, { kljuc: `naprava:n${i}` }));
    assert.deepEqual(await S.cakajSpremembo(root, r.zap, 5000, { kljuc: "naprava:nova" }), { zap: r.zap, cakal: false });
    assert.equal(S.steviloCakalcev(root), S.NAJVEC_CAKALCEV_SKUPAJ);
    S.prekiniCakanja(root);
    await Promise.all([...cakalci, ...drugi]);
    assert.equal(S.steviloCakalcev(root), 0, "po prekinitvi ni cakalcev in casovnikov");
    S.prekliciVprasanjeVLini(root, a.id);
  });
});

test("Grok 9: ogled, cakanje in narocnina ne premaknejo roka", async () => {
  await zRoot(async (root) => {
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "a" }, 80);
    const rok = javno(root, a.id).rok;
    for (let i = 0; i < 100; i++) {
      S.telefonVprasanja(root);
      S.naVprasanja(root, () => undefined)();
      await S.cakajSpremembo(root, -1, 1);
    }
    assert.equal(javno(root, a.id).rok, rok);
    assert.equal((await a.odgovor).kdo, "rok");
    await assert.rejects(S.odgovoriNaVprasanje(root, a.id, "dovoli", javno(root, a.id).zgostitev, "lastnik"), { razlog: "ni-vprasanja" });
  });
});

test("D: vrsta nosi oznako telefonDovoli; telefon mcp, listine in avtonomije ne dovoli, zavrne pa lahko", async () => {
  await zRoot(async (root) => {
    for (const vrsta of ["mcp", "listina", "avtonomija"] as const) {
      assert.equal(V.smeTelefonDovoliti(vrsta), false);
      const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: vrsta }, undefined, vrsta);
      const j = javno(root, a.id);
      assert.deepEqual([j.vrsta, j.telefonDovoli], [vrsta, false]);
      await assert.rejects(S.telefonOdgovor(root, a.id, "dovoli", j.zgostitev, "tel-1"), { razlog: "telefon-ne-dovoli" });
      // tudi mimo telefonOdgovor (izvajalec-orkestrator klice odgovoriNaVprasanje neposredno)
      await assert.rejects(S.odgovoriNaVprasanje(root, a.id, "dovoli", j.zgostitev, "naprava:tel-1"), { razlog: "telefon-ne-dovoli" });
      assert.equal(javno(root, a.id).stanje, "caka", "zavrnjen poskus vprasanja ne zapre");
      await S.telefonOdgovor(root, a.id, "zavrni", j.zgostitev, "tel-1");
      assert.deepEqual(await a.odgovor, { dovoli: false, kdo: "naprava:tel-1", sporocilo: "Lastnik je zavrnil." });
    }
    assert.equal(V.smeTelefonDovoliti("neznana"), false, "neznana vrsta: telefon ne dovoli");
    // obstojece vrste ostanejo: telefon agentovo vprasanje dovoli kot doslej
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "agent" });
    assert.deepEqual([javno(root, a.id).vrsta, javno(root, a.id).telefonDovoli], ["agent", true]);
    await S.telefonOdgovor(root, a.id, "dovoli", javno(root, a.id).zgostitev, "tel-1");
    assert.equal((await a.odgovor).dovoli, true);
    // racunalnik (lastnik) premosceno vrsto dovoli
    const m = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "m" }, undefined, "mcp");
    await S.odgovoriNaVprasanje(root, m.id, "dovoli", javno(root, m.id).zgostitev, "lastnik");
    assert.equal((await m.odgovor).dovoli, true);
  });
});

test("D: rok premoscene vrste je krajsi od roka vrste, shrambe in zahtevanega; obstojece vrste ostanejo", () => {
  assert.equal(V.rokVrste("mcp", undefined), 60_000);
  assert.equal(V.rokVrste("mcp", 24 * 3600_000), 60_000);
  assert.equal(V.rokVrste("mcp", 5000), 5000);
  assert.equal(V.rokVrste("listina", 24 * 3600_000), V.ROK_VPRASANJA_MS);
  assert.equal(V.rokVrste("avtonomija", undefined), V.ROK_VPRASANJA_MS);
  assert.equal(V.rokVrste("kanal", 24 * 3600_000), V.ROK_VPRASANJA_MS);
  assert.equal(V.rokVrste("agent", undefined), V.ROK_VPRASANJA_MS);
  assert.equal(V.rokVrste("zaslon", 24 * 3600_000), 24 * 3600_000, "zanka zaslona ima svoj rok kot doslej");
  for (const vrsta of ["mcp", "listina", "avtonomija", "kanal"] as const) for (const z of [1, 999, 60_000, 1e9, Number.NaN, -5]) assert.ok(V.rokVrste(vrsta, z) <= V.ROK_VPRASANJA_MS && V.rokVrste(vrsta, z) >= 1);
});

test("D: rok vprasanja v shrambi sledi pravilu vrste", async () => {
  await zRoot(async (root) => {
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "m" }, 24 * 3600_000, "mcp");
    const j = javno(root, a.id);
    assert.ok(Date.parse(j.rok) - Date.parse(j.cas) <= 60_000);
    S.prekliciVprasanjeVLini(root, a.id);
  });
});

test("D: premoscene vrste imajo svojo mejo in ne zasedejo mest vprasanj agentov", async () => {
  await zRoot(async (root) => {
    const premoscena = Array.from({ length: V.NAJVEC_PREMOSCENIH }, (_x, i) => S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { i }, undefined, "mcp"));
    assert.equal(odprta(root).length, V.NAJVEC_PREMOSCENIH);
    const prevec = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { i: "prevec" }, undefined, "listina");
    assert.deepEqual(await prevec.odgovor, { dovoli: false, kdo: "lina", sporocilo: "Vprasanja ni mogoce zastaviti." });
    const agenti = Array.from({ length: V.NAJVEC_ODPRTIH_VPRASANJ }, (_x, i) => S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { a: i }));
    assert.equal(odprta(root).length, V.NAJVEC_PREMOSCENIH + V.NAJVEC_ODPRTIH_VPRASANJ, "agent dobi vseh svojih mest kljub premoscenim");
    assert.equal((await S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { a: "21" }).odgovor).dovoli, false);
    for (const x of [...premoscena, ...agenti]) S.prekliciVprasanjeVLini(root, x.id);
  });
});

test("D/Grok 3: tekma dveh naprav - en zmagovalec, ena odlocitev, en zapis, en dogodek; pozni dobi ni-vprasanja", async () => {
  await zRoot(async (root, dogodki) => {
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "a" });
    let odgovorov = 0;
    void a.odgovor.then(() => odgovorov++);
    const z = javno(root, a.id).zgostitev;
    const izida = await Promise.allSettled([S.odgovoriNaVprasanje(root, a.id, "zavrni", z, "naprava:tel-1"), S.odgovoriNaVprasanje(root, a.id, "dovoli", z, "lastnik")]);
    assert.deepEqual(izida.map((i) => i.status), ["fulfilled", "rejected"]);
    assert.equal((izida[1] as PromiseRejectedResult).reason.razlog, "ni-vprasanja");
    assert.deepEqual(await a.odgovor, { dovoli: false, kdo: "naprava:tel-1", sporocilo: "Lastnik je zavrnil." });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(odgovorov, 1);
    assert.deepEqual((await dnevnik(root)).map((x) => [x.id, x.odlocitev, x.kdo]), [[a.id, "zavrni", "naprava:tel-1"]]);
    assert.deepEqual(dogodki.filter((d) => d.vrsta === "zaprto").map((d) => [d.id, d.izid, d.kdo]), [[a.id, "zavrnjeno", "naprava:tel-1"]]);
    assert.deepEqual([javno(root, a.id).stanje, javno(root, a.id).kdo], ["zavrnjeno", "naprava:tel-1"], "obe napravi vidita istega zmagovalca");
  });
});

test("D: odgovori samo lastnik ali podpisana naprava - odjemalec MCP prek shrambe ne more", async () => {
  await zRoot(async (root) => {
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "a" }, undefined, "mcp");
    const z = javno(root, a.id).zgostitev;
    for (const kdo of ["mcp", "mcp:kljuc", "", "naprava:", "lastnik ", "okno", "rok"]) {
      await assert.rejects(S.odgovoriNaVprasanje(root, a.id, "dovoli", z, kdo), { razlog: "kdo" });
      await assert.rejects(S.odgovoriNaVprasanje(root, a.id, "zavrni", z, kdo), { razlog: "kdo" });
    }
    assert.equal(javno(root, a.id).stanje, "caka");
    S.prekliciVprasanjeVLini(root, a.id);
  });
  // varuh uvozov: streznik MCP in njegova izvedba ne poznata poti odgovora
  const mapa = path.dirname(fileURLToPath(import.meta.url));
  const mcp = (await readdir(mapa)).filter((d) => /^lina-mcp.*\.ts$/.test(d) && !d.includes(".test."));
  assert.ok(mcp.length > 0);
  for (const d of mcp) assert.doesNotMatch(await readFile(path.join(mapa, d), "utf8"), /odgovoriNaVprasanje|odgovorVprasanja|telefonOdgovor|zapriOdgovorjenoDrugje/, d);
});

test("Grok 2/7: odlocitev veze id in odtis prikazanega; id se ne ponovi, stara odlocitev ne velja za novo enako vprasanje", async () => {
  await zRoot(async (root) => {
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "enako" });
    const za = javno(root, a.id).zgostitev;
    S.prekliciVprasanjeVLini(root, a.id);
    await a.odgovor;
    const b = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "enako" });
    assert.notEqual(b.id, a.id);
    assert.notEqual(javno(root, b.id).zgostitev, za);
    await assert.rejects(S.odgovoriNaVprasanje(root, a.id, "dovoli", za, "lastnik"), { razlog: "ni-vprasanja" });
    await assert.rejects(S.odgovoriNaVprasanje(root, b.id, "dovoli", za, "lastnik"), { razlog: "zgostitev" });
    const c = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "drugo" });
    await assert.rejects(S.odgovoriNaVprasanje(root, b.id, "dovoli", javno(root, c.id).zgostitev, "lastnik"), { razlog: "zgostitev" });
    assert.equal(odprta(root).length, 2);
    S.prekliciVprasanjeVLini(root, b.id);
    S.prekliciVprasanjeVLini(root, c.id);
  });
});

test("C (shramba): odgovor drugje zapise resnicni izid in napravo, cakajoci pa nikoli ne dobi »dovoli« po tej poti", async () => {
  await zRoot(async (root, dogodki) => {
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "a" });
    S.zapriOdgovorjenoDrugje(root, a.id, "dovoli", "okno");
    assert.equal((await a.odgovor).dovoli, false, "dejanje izvede mesto, ki je odgovor sprejelo, ne shramba se enkrat");
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual([javno(root, a.id).stanje, javno(root, a.id).kdo], ["dovoljeno", "okno"]);
    assert.deepEqual((await dnevnik(root)).map((x) => [x.id, x.odlocitev, x.kdo]), [[a.id, "dovoli", "okno"]]);
    assert.deepEqual(dogodki.filter((d) => d.vrsta === "zaprto").map((d) => [d.id, d.izid, d.kdo]), [[a.id, "dovoljeno", "okno"]]);
    // zaprtega ne spremeni vec nic
    S.zapriOdgovorjenoDrugje(root, a.id, "zavrni", "okno");
    assert.equal(javno(root, a.id).stanje, "dovoljeno");
  });
});

test("B (streznik): okno dobi ID-je cakajocih VSEH vrst (tudi zanke zaslona) brez vsebine, samo z lastnikovo sejo; »Ne moti« = tiho", async () => {
  await zRoot(async (root) => {
    const { setupOwner } = await import("./auth.server.ts");
    const { shraniNastavitveObvestil } = await import("./obvestila.server.ts");
    const token = await setupOwner("geslo-test-1234", root);
    await assert.rejects(S.cakajVprasanja(null, -1, root));
    assert.equal(S.steviloCakalcev(root), 0, "brez seje se cakanje ne zacne");
    S.odpriTekVLini(root, V.tekZaslona("N-1234"), "", false);
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "skrivnost-xyz" });
    const z = S.zastaviVprasanjeVLini(root, V.tekZaslona("N-1234"), "zaslon_klik", new V.VnosZaslona({ besedilo: "Klik na gumb", zeton: "z", tvegano: false, samoZavrni: false }));
    const st = await S.cakajVprasanja(token, -1, root);
    assert.deepEqual(st.caka, [{ id: a.id, zaslon: false }, { id: z.id, zaslon: true }]);
    assert.deepEqual([st.cakal, st.tiho], [false, false]);
    assert.ok(!JSON.stringify(st).includes("skrivnost-xyz") && !JSON.stringify(st).includes("Klik na gumb"));
    // zaprtje na drugi napravi zbudi cakajoce okno takoj
    const t0 = Date.now();
    const cakanje = S.cakajVprasanja(token, st.zap, root);
    await new Promise((r) => setTimeout(r, 30));
    await S.telefonOdgovor(root, a.id, "zavrni", javno(root, a.id).zgostitev, "tel-1");
    const po = await cakanje;
    assert.ok(Date.now() - t0 < 2000 && po.cakal);
    assert.deepEqual(po.caka, [{ id: z.id, zaslon: true }]);
    await shraniNastavitveObvestil({ neMoti: true }, token, root);
    assert.equal((await S.cakajVprasanja(token, -1, root)).tiho, true);
    S.koncajTekVLini(root, V.tekZaslona("N-1234"), true);
  });
});

test("Grok 11: dostava potrditev ne gre skozi pravilo »racunalnik aktiven -> samo tja« (odlociObvestilo)", async () => {
  const mapa = path.dirname(fileURLToPath(import.meta.url));
  for (const d of ["vprasanja-agentov.server.ts", "vprasanja-agentov.ts", "zaslon-telefon.server.ts"]) assert.doesNotMatch(await readFile(path.join(mapa, d), "utf8"), /odlociObvestilo|racunalnikAktiven/, d);
  // telefon caka in dobi vprasanje ne glede na to, ali okno racunalnika hkrati caka (oba sta zbujena z istim dogodkom)
  await zRoot(async (root) => {
    const zap = S.zapVprasanj(root);
    const okno = S.cakajSpremembo(root, zap, 5000, { kljuc: "okno" });
    const telefon = S.cakajZaTelefon(root, zap, "tel-1");
    for (let i = 0; i < 400 && S.steviloCakalcev(root) < 2; i++) await new Promise((r) => setTimeout(r, 5));
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "a" });
    assert.deepEqual([(await okno).cakal, (await telefon).cakal], [true, true]);
    assert.ok(S.telefonVprasanja(root).vprasanja.some((v) => v.id === a.id && v.stanje === "caka"));
    S.prekliciVprasanjeVLini(root, a.id);
  });
});
