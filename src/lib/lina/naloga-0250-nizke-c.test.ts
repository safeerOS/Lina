// Nizke najdbe pred izdajo 0.2.50 (kos C, kos A, delta): vsak preizkus pade brez popravka in uspe z njim. Komentarji brez sumnikov.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { freshCall } from "./brain.ts";
import { setupOwner } from "./auth.server.ts";
import { cakajociPredlogIzdaje, potrdiInIzvediIzdajo, pripraviPredlogIzdaje } from "./cevovod-izdaje.server.ts";
import { zakrijSkrivnosti } from "./cilj-naloge.ts";
import { telefonJeVViru } from "./citat.ts";
import { arhivZaPlatformo, namestiGcloud } from "./gcloud-namestitev.server.ts";
import { filtrirajIzhod } from "./izhodni-filter.ts";
import { idVescine, posodobiVescine, statistike, TIP_SPLOSNO, type Vescina } from "./izkusnje-analiza.ts";
import { DIM } from "./izkusnje-model.ts";
import { dodajIzkusnjo, dodajUporabe, type ZapisIzkusnje } from "./izkusnje-zapis.server.ts";
import { razberiOdgovorZOrodji, razlogVzroka } from "./providers.ts";
import { RtpSeja } from "./sip/rtp-seja.server.ts";
import { ARHIV_POGOVORA, arhivirajIzpadla } from "./spomin-pogovor.server.ts";
import { jeSumljivBot, pozabiSumKlicev } from "./sum-klicatelja.ts";
import { povezi } from "./twilio-racun.server.ts";
import { vklopiPodpisSharedKey } from "./twilio-podpis.server.ts";
import { analiziraj, NASTAVITVE_UCENJA_IZKUSENJ, predogledAnalize } from "./ucenje-izkusenj.server.ts";
import { jeLinijaZasedena } from "./zasedenost.ts";
import { vsebinaZapiska } from "./zapiski.ts";

const zacasna = (ime: string) => mkdtemp(path.join(tmpdir(), `lina-0250c-${ime}-`));

test("C4: arhiv pogovora ne sledi simbolni povezavi (tuja datoteka ostane nedotaknjena)", async () => {
  const dir = await zacasna("c4");
  try {
    const tuja = path.join(dir, "tuja.txt");
    await writeFile(tuja, "tuje\n");
    await symlink(tuja, path.join(dir, ARHIV_POGOVORA));
    const s = { vloga: "lina", cas: "2026-12-09T10:00:00.000Z", besedilo: "dogovor" };
    await assert.rejects(arhivirajIzpadla(dir, [s], []));
    assert.equal(readFileSync(tuja, "utf8"), "tuje\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("C11: besedilo napake ponudnika ne pride v odgovor", () => {
  const r = razberiOdgovorZOrodji("openai", JSON.stringify({ error: { message: "Invalid request: user ana@primer.si prompt 'skrivnost'" } }));
  assert.equal(r.ok, false);
  assert.doesNotMatch(r.ok ? "" : r.sporocilo, /ana@primer|skrivnost/);
});

test("C19: meja porabe, nepodprto in privolitev imajo svoje besedilo, ne »model ni na voljo«", () => {
  const vsi = (["meja-porabe", "nepodprto", "zasebno-vprasaj"] as const).map((v) => razlogVzroka("openai", v));
  for (const b of vsi) assert.doesNotMatch(b, /ni na voljo/, b);
  assert.equal(new Set(vsi).size, 3);
});

test("C21: zapisek s pokvarjenim casom zacetka ne vrze izjeme", () => {
  const c = freshCall("c21", "+38640000000", "ni-cas");
  assert.doesNotThrow(() => vsebinaZapiska(c));
});

test("I4: neuspesno poslan paket RTP ne steje kot poslan", () => {
  const vticnica = Object.assign(new EventEmitter(), {
    send: (_p: Uint8Array, _v: number, _n: string, cb: (e: Error | null) => void) => cb(new Error("ENETUNREACH")),
  });
  const s = new RtpSeja(vticnica as never, { lokalniNaslov: "127.0.0.1", oddaljeno: { naslov: "127.0.0.1", vrata: 40000 }, kodek: "PCMU", tipKodeka: 0, tipDtmf: null });
  (s as unknown as { oddajPaket(): void }).oddajPaket();
  assert.equal(s.statistika.poslano, 0);
});

test("I6: napaka po ustvarjenem SharedKey pobrise kljuc na Twilio", async () => {
  const dir = await zacasna("i6");
  try {
    const token = await setupOwner("geslo-i6-123456", dir);
    await povezi(token, { sid: `AC${"a".repeat(32)}`, kljucSid: `SK${"b".repeat(32)}`, skrivnost: "c".repeat(32) }, dir, async () => ({ status: 200, json: {} }));
    const klici: string[] = [];
    const zahteva = async (url: string, init: { method: string }) => {
      klici.push(`${init.method} ${url}`);
      if (url.endsWith("/SharedKeys") && init.method === "POST") return { status: 201, json: { id: "KK1", secret: "s".repeat(40) } };
      return { status: 500, json: {} };
    };
    await assert.rejects(vklopiPodpisSharedKey(token, "https://lina.primer.si/api", dir, zahteva));
    assert.ok(klici.includes("DELETE https://webhooks.twilio.com/v1/Webhooks/SharedKeys/KK1"), klici.join("\n"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("I11: ura, premaknjena nazaj, ne pomeni zasedene linije", () => {
  const vhod = { aktivni: { sid: "CA1", zadnji: 10_000 }, sid: "CA2", aktivniZakljucen: false, now: 5_000 };
  assert.equal(jeLinijaZasedena(vhod as Parameters<typeof jeLinijaZasedena>[0]), false);
  assert.equal(jeLinijaZasedena({ ...vhod, now: 10_500 } as Parameters<typeof jeLinijaZasedena>[0]), true);
});

test("I12: polna tabela sumljivih klicev odvrze najstarejsega, ne vseh", () => {
  pozabiSumKlicev();
  try {
    jeSumljivBot("k0", "", "zdravo", 1);
    assert.equal(jeSumljivBot("a", "", "", 1), false); // prva tisina
    for (let i = 1; i < 299; i++) jeSumljivBot(`k${i}`, "", "zdravo", 1);
    jeSumljivBot("x", "", "zdravo", 1); // tabela je polna: odpade k0
    assert.equal(jeSumljivBot("a", "", "", 1), true, "druga zaporedna tisina istega klica");
  } finally {
    pozabiSumKlicev();
  }
});

test("A-K3: brez izrecne mape ni predloga izdaje (ni stare privzete agy-0216); pot iz zahteve velja", async () => {
  const dir = await zacasna("ak3");
  try {
    const ok = async (_u: string, a: string[]) => ({ ok: true, stdout: a.includes("--show-toplevel") ? `${realpathSync(dir)}\n` : "veja-x\n", stderr: "", koda: 0 });
    const r = await pripraviPredlogIzdaje(dir, "Cevovod izdaje za Linux", { zazeni: ok });
    assert.equal(r.predlog, null);
    assert.doesNotMatch(r.vprasanje, /agy-0216/);
    assert.equal(await cakajociPredlogIzdaje(dir), null);
    const r2 = await pripraviPredlogIzdaje(dir, `Cevovod izdaje za Linux iz ${dir}.`, { zazeni: ok });
    assert.equal(r2.predlog?.mapa, dir);
    assert.equal(r2.predlog?.veja, "veja-x");
    // pregled C: podmapa tujega repozitorija ni koren -> ni predloga, star cakajoci predlog se pocisti
    const pod = path.join(dir, "pod");
    await mkdir(pod);
    const r3 = await pripraviPredlogIzdaje(dir, `Cevovod izdaje za Linux iz ${pod}`, { zazeni: ok });
    assert.equal(r3.predlog, null);
    assert.equal(await cakajociPredlogIzdaje(dir), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("A-K4: dva hkratna »da« izvedeta cevovod enkrat", async () => {
  const dir = await zacasna("ak4");
  try {
    let pregledov = 0;
    const zazeni = async (u: string) => {
      if (u === "coderabbit") pregledov++;
      return { ok: true, stdout: "0 findings", stderr: "", koda: 0 };
    };
    await pripraviPredlogIzdaje(dir, "Cevovod izdaje za Linux", { mapa: dir, veja: "v", zazeni });
    const [a, b] = await Promise.all([potrdiInIzvediIzdajo(dir, { zazeni }), potrdiInIzvediIzdajo(dir, { zazeni })]);
    assert.equal(pregledov, 1);
    assert.equal([a, b].filter((x) => /Ni čakajočega predloga/.test(x.besedilo)).length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("A-K6: »geslo je X« / »password is X« se zakrije; »geslo je napacno« ostane", () => {
  assert.equal(filtrirajIzhod("Geslo je Sonce123.", { vsebinaKlica: true }).besedilo, "Geslo je [GESLO].");
  assert.equal(filtrirajIzhod("password is hunter2!", { vsebinaKlica: true }).besedilo, "password is [GESLO]");
  assert.equal(filtrirajIzhod("Geslo je napačno.", { vsebinaKlica: true }).besedilo, "Geslo je napačno.");
  assert.equal(filtrirajIzhod("password is required", { vsebinaKlica: true }).besedilo, "password is required");
  assert.equal(zakrijSkrivnosti("geslo je Lina-2026, prosim"), "geslo je [zakrito], prosim");
  assert.equal(zakrijSkrivnosti("Geslo je napačno."), "Geslo je napačno.");
  assert.equal(zakrijSkrivnosti("the pass is slow"), "the pass is slow");
  for (const s of ["Geslo je napačno!", "geslo je pravilno?", "password is case-sensitive"]) {
    assert.equal(filtrirajIzhod(s, { vsebinaKlica: true }).besedilo, s);
    assert.equal(zakrijSkrivnosti(s), s);
  }
});

test("A-K9: arhiv brez mape google-cloud-sdk ne pobrise delujoce namestitve", async () => {
  const dir = await zacasna("ak9");
  try {
    const arhiv = arhivZaPlatformo("linux", "x64")!;
    await mkdir(path.join(dir, "google-cloud-sdk"), { recursive: true });
    await writeFile(path.join(dir, "google-cloud-sdk", "oznaka"), "staro");
    const r = await namestiGcloud(dir, "linux", "x64", {
      prenesi: async (_u: string, cilj: string) => (await writeFile(cilj, "x"), arhiv.sha256),
      razpakiraj: async () => true,
    });
    assert.equal(r.uspeh, false);
    assert.equal(existsSync(path.join(dir, "google-cloud-sdk", "oznaka")), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("A-KI1: telefon se ujema od konca, ne kot podniz daljse stevilke", () => {
  assert.equal(telefonJeVViru("412345", "Telefon 041234567."), false);
  assert.equal(telefonJeVViru("041234567", "Telefon +386 41 234 567."), true);
  assert.equal(telefonJeVViru("+386 41 234 567", "Telefon 041 234 567."), true);
  // dve stevilki, loceni s posevnico: prepoznani obe
  assert.equal(telefonJeVViru("01 234 56 78", "Tel. 01 234 56 78 / 041 234 567"), true);
  assert.equal(telefonJeVViru("041 234 567", "Tel. 01 234 56 78 / 041 234 567"), true);
  assert.equal(telefonJeVViru("01 234 56 78", "Tel. 01/234-56-78"), true);
});

const zapis = (p: Partial<ZapisIzkusnje> = {}): ZapisIzkusnje => ({
  cas: 1, naloga: "", tip: "programiranje", stopnja: "zahtevno", mozgani: "neznano", veriga: ["isci", "beri"], izid: "uspeh",
  razlog: "dosezeno", koraki: 3, ms: 1, zetoni: 1, cena: 1, jezik: "sl", znanje: 0, okuzeno: 0, kandidat: "", krak: "", ...p,
});
const O = { register: new Set(["isci", "beri", "pisi"]), zahtevaPotrditev: new Set<string>() };

test("D3: predogled pokaze samodejni izklop moteče vescine", async () => {
  const dir = await zacasna("d3");
  try {
    const id = idVescine("veriga", "programiranje", "isci>beri");
    await writeFile(path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({ vklopljen: true, vescine: [{ id, vrsta: "veriga", tip: "programiranje", veriga: ["isci", "beri"], stanje: "sprejeta", ustvarjena: 1, odkritje: { n: 20, uspehov: 18, nPrimerjava: 20, uspehovPrimerjava: 6 } }] }));
    const uporabe = Array.from({ length: 20 }, (_, i) => ({ cas: 1_700_000_000_000 + i, vir: "orkestrator" as const, skil: id, razlicica: 1, naloga: "", izid: "uspeh" as const, popravek: 1 as const, razveljavitev: 0 as const, krak: "" as const, razlog: "dosezeno" }));
    assert.equal(await dodajUporabe(uporabe, { dir }), true);
    const p = await predogledAnalize(dir, O, 1_800_000_000_000);
    assert.equal(p.stanje.vescine.find((v) => v.id === id)?.izklop, true, "analiza bi vescino izklopila");
    assert.ok(p.spremembe.some((x) => x.id === id && x.izklop), JSON.stringify(p.spremembe));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("DI1: splosni kandidat dobi zadnje prosto mesto pred novo verigo", () => {
  const sprejeta = (tip: string): Vescina => ({
    id: idVescine("veriga", tip, "isci>beri"), vrsta: "veriga", tip, veriga: ["isci", "beri"], stanje: "sprejeta", ustvarjena: 1,
    odkritje: { n: 20, uspehov: 18, nPrimerjava: 20, uspehovPrimerjava: 6 }, razlicica: 2, opozorilo: "koraki",
    abRazlicice: { stara: 20, staraUspehov: 10, nova: 20, novaUspehov: 17 }, zakaj: { sprememba: "opozorilo", razlog: "koraki", n: 10, neuspehov: 5 },
  });
  const polnilo = Array.from({ length: 37 }, (_, i): Vescina => ({
    id: idVescine("mozgani", "t", `m${i}`), vrsta: "mozgani", tip: "t", mozgani: `m${i}`, stanje: "sprejeta", ustvarjena: 1, odkritje: { n: 1, uspehov: 1, nPrimerjava: 1, uspehovPrimerjava: 0 },
  }));
  // izhodisce tipa prevajanje: veriga isci>beri vedno uspe, pisi nikoli - najdiKandidate predlaga novo verigo
  const zapisi = [...Array.from({ length: 30 }, () => zapis({ tip: "prevajanje" })), ...Array.from({ length: 30 }, () => zapis({ tip: "prevajanje", veriga: ["pisi"], izid: "neuspeh", razlog: "koraki" }))];
  const nove = posodobiVescine([sprejeta("programiranje"), sprejeta("pisanje"), ...polnilo], zapisi, { ...O, zdaj: 7 }).slice(39);
  assert.equal(nove.length, 1);
  assert.equal(nove[0]!.tip, TIP_SPLOSNO);
});

test("DI3: statistike ne stejejo zunanjih ustavitev", () => {
  const s = statistike([zapis(), zapis({ izid: "nepopolno", razlog: "nadgradnja" })]);
  assert.equal(s.izpusceno, 1);
  assert.deepEqual(s.vzrokiNeuspeha, []);
});

test("DI4: ce analiza modela ne more nauciti, star model ne ostane", async () => {
  const dir = await zacasna("di4");
  try {
    const model = { utezi: Array(DIM).fill(0), ucnih: 400, zadrzanih: 100, natancnostModela: 0.9, natancnostPravil: 0.5, natancnostVecine: 0.5, mcnemarZ: 5, sprejet: true, cas: 1 };
    await writeFile(path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({ vklopljen: true, vescine: [], model }));
    await dodajIzkusnjo(zapis({ razlog: "nadgradnja", izid: "nepopolno" }), { dir });
    const s = await analiziraj(dir, O, 2);
    assert.equal(s.model, null);
    assert.equal(JSON.parse(await readFile(path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ), "utf8")).model ?? null, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
