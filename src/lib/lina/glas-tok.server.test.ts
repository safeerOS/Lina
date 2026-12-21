/**
 * F5 pretocni glas: delni prepis -> takojsnji ukaz enkrat, ne-ukaz caka konec, vrata (lastnik, varenZaGlas, stikalo), delni prepis
 * nikoli v dnevniku. RSDO in izvedba sta lazna; brez mikrofona in naprave.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setupOwner } from "./auth.server.ts";
import { HITROST, vInt16 } from "./glas-tok.ts";
import { kosToka, koncajTok, nastaviTok, zacniTok, type OdvisnostiToka } from "./glas-tok.server.ts";
import type { LokalniUkaz } from "./lokalni-ukazi.ts";

const mape: string[] = [];
after(async () => { for (const m of mape) await rm(m, { recursive: true, force: true }); });

async function lastnik(): Promise<{ d: string; z: string }> {
  const d = await mkdtemp(path.join(tmpdir(), "lina-tok-"));
  mape.push(d);
  return { d, z: await setupOwner("geslo-test-tok-1234", d) };
}

function kos(ms: number, govor: boolean): string {
  const n = (HITROST * ms) / 1000;
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) f[i] = govor ? 0.3 * Math.sin((2 * Math.PI * 300 * i) / HITROST) : 0.001 * Math.sin(i);
  const i16 = vInt16(f);
  return Buffer.from(i16.buffer, i16.byteOffset, i16.byteLength).toString("base64");
}

/** Izrek in premor 250 ms v enem kosu. */
const izrek = (ms: number) => Buffer.concat([kos(ms, true), kos(250, false)].map((x) => Buffer.from(x, "base64"))).toString("base64");

/** Lazne odvisnosti: delni prepisi po vrsti (zadnji ostane), zapis izvedb in dnevnika. */
function lazno(delni: Array<string | null>) {
  const izvedbe: LokalniUkaz[] = [];
  const zavrzeno: string[] = [];
  const dnevnik: string[] = [];
  const zapisano: string[] = [];
  let prepisov = 0;
  const odv: OdvisnostiToka = {
    rsdoPripravljen: async () => true,
    prepisi: async () => delni[Math.min(prepisov++, delni.length - 1)] ?? null,
    izvedi: async (_r, u) => (izvedbe.push(u), { ok: true, rezultat: "Pomaknila sem dol." }),
    zavrzi: (r) => void zavrzeno.push(r),
    zapisi: async (_r, _u, b, iz) => void zapisano.push(`${b} -> ${iz.ok ? iz.rezultat : iz.napaka}`),
    dnevnik: (s) => void dnevnik.push(s),
  };
  return { odv, izvedbe, zavrzeno, dnevnik, zapisano, prepisov: () => prepisov };
}

test("cel varen ukaz in premor: izvede se pred koncem poslusanja, samo enkrat, in se zapise", async () => {
  const { d, z } = await lastnik();
  const l = lazno(["pomakni dol"]);
  const s = await zacniTok(z, d);
  assert.ok(s.ok);
  const id = s.ok ? s.id : "";
  assert.deepEqual(await kosToka(id, 0, kos(250, false), z, d, l.odv), { ok: true, stanje: "poslusam" });
  const r = await kosToka(id, 1, izrek(500), z, d, l.odv);
  assert.deepEqual(r, { ok: true, stanje: "izvedeno", uspeh: true, sporocilo: "Pomaknila sem dol.", od: 14_400 });
  assert.deepEqual(l.zapisano, ["pomakni dol -> Pomaknila sem dol."]);
  assert.deepEqual(l.izvedbe, [{ vrsta: "drsi", dy: 600 }]);
  assert.deepEqual(l.zavrzeno, [d]);
  // tisina za ukazom istega ukaza ne izvede znova in ne prepisuje; konec izreka po TISINA_MS pride tudi za ukazom
  for (let i = 2; i < 5; i++) assert.deepEqual(await kosToka(id, i, kos(400, false), z, d, l.odv), { ok: true, stanje: "poslusam" });
  assert.deepEqual(await kosToka(id, 5, kos(400, false), z, d, l.odv), { ok: true, stanje: "konec" });
  assert.equal(l.izvedbe.length, 1);
  assert.equal(l.prepisov(), 1);
});

test("G1: vec varnih ukazov v enem posnetku - vsak enkrat, prepis dobi samo govor za prejsnjim, koncajTok vrne zadnjega", async () => {
  const { d, z } = await lastnik();
  const l = lazno(["pomakni dol", "pomakni gor", "kaj je novega"]);
  const dolzine: number[] = [];
  const prepisi = l.odv.prepisi!;
  l.odv.prepisi = (pcm) => (dolzine.push(pcm.length / 2), prepisi(pcm));
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  const a = await kosToka(id, 1, izrek(500), z, d, l.odv);
  const b = await kosToka(id, 2, izrek(500), z, d, l.odv);
  assert.ok(a.ok && a.stanje === "izvedeno" && a.od === 14_400);
  assert.ok(b.ok && b.stanje === "izvedeno" && b.od === 26_400, JSON.stringify(b));
  assert.deepEqual(l.izvedbe, [{ vrsta: "drsi", dy: 600 }, { vrsta: "drsi", dy: -600 }]);
  assert.deepEqual(dolzine, [16_000, 13_600], "drugi prepis se zacne 100 ms pred koncem prvega premora");
  // govor, ki ni ukaz, ostane za obicajno pot; zadnji izid pove, od kod
  assert.equal((await kosToka(id, 3, izrek(500), z, d, l.odv)).ok, true);
  assert.equal(l.izvedbe.length, 2);
  const k = await koncajTok(id, z, d);
  assert.equal(k.izveden?.od, 26_400);
});

test("G1: neuspel ukaz ustavi hitro pot - naslednji v istem posnetku ne stece sam", async () => {
  const { d, z } = await lastnik();
  const l = lazno(["pomakni dol"]);
  let klicev = 0;
  l.odv.izvedi = async () => (klicev++, { ok: false, napaka: "Zaslon je zaklenjen." });
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  for (let i = 1; i < 4; i++) await kosToka(id, i, izrek(500), z, d, l.odv);
  assert.equal(klicev, 1);
  assert.equal((await koncajTok(id, z, d)).izveden?.uspeh, false);
});

test("G1: govor, ki pride med izvajanjem prvega ukaza, se ne izgubi", async () => {
  const { d, z } = await lastnik();
  const l = lazno(["pomakni dol", "pomakni gor"]);
  const v = zapora<void>();
  const vstop = zapora<void>();
  const izvedi = l.odv.izvedi!;
  l.odv.izvedi = async (r, u) => { vstop.sprosti(); await v.p; return izvedi(r, u); };
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  const prvi = kosToka(id, 1, izrek(500), z, d, l.odv);
  await vstop.p;
  await kosToka(id, 2, kos(500, true), z, d, l.odv);
  v.sprosti();
  await prvi;
  const r = await kosToka(id, 3, kos(250, false), z, d, l.odv);
  assert.ok(r.ok && r.stanje === "izvedeno", JSON.stringify(r));
  assert.equal(l.izvedbe.length, 2);
});

test("G2: delni prepis pride v odgovor samo za prikaz (ne-ukaz), nikoli v dnevnik in v zapis pogovora", async () => {
  const { d, z } = await lastnik();
  const l = lazno(["kaj je novega v"]);
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  assert.deepEqual(await kosToka(id, 1, izrek(500), z, d, l.odv), { ok: true, stanje: "poslusam", delni: "kaj je novega v" });
  assert.equal(l.zapisano.length, 0);
  for (const v of l.dnevnik) assert.doesNotMatch(v, /novega/);
});

test("ne-ukaz caka konec govora (stanje konec), nic se ne izvede; delni prepis nikoli v dnevniku", async () => {
  const { d, z } = await lastnik();
  const l = lazno(["kaj je novega v", "kaj je novega v svetu danes"]);
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  let n = 0;
  for (const [ms, g] of [[250, false], [500, true], [500, true]] as const) assert.equal((await kosToka(id, n++, g ? izrek(ms) : kos(ms, false), z, d, l.odv)).ok, true);
  assert.ok(l.prepisov() >= 2);
  assert.deepEqual(await kosToka(id, n++, kos(1700, false), z, d, l.odv), { ok: true, stanje: "konec" });
  assert.equal(l.izvedbe.length, 0);
  assert.ok(l.dnevnik.length > 0);
  for (const v of l.dnevnik) assert.doesNotMatch(v, /kaj|novega|svetu/);
  // po koncu seje ni vec
  assert.deepEqual(await kosToka(id, n, kos(250, true), z, d, l.odv), { ok: false, razlog: "ni-seje" });
});

test("vrata: nevaren ukaz (klik, vpis) ne gre po hitri poti; brez RSDO ni delnega prepisa", async () => {
  const { d, z } = await lastnik();
  for (const besedilo of ["klikni 3", "vpiši geslo123"]) {
    const l = lazno([besedilo]);
    const s = await zacniTok(z, d);
    const id = s.ok ? s.id : "";
    await kosToka(id, 0, kos(250, false), z, d, l.odv);
    assert.equal((await kosToka(id, 1, izrek(500), z, d, l.odv)).ok, true);
    assert.equal(l.izvedbe.length, 0, besedilo);
  }
  const l = lazno(["pomakni dol"]);
  l.odv.rsdoPripravljen = async () => false;
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  await kosToka(id, 1, izrek(500), z, d, l.odv);
  assert.equal(l.prepisov(), 0);
  assert.equal(l.izvedbe.length, 0);
});

test("vrata: tuj zeton, tuja seja, napacno zaporedje in liha dolzina; stikalo izklopi tok", async () => {
  const { d, z } = await lastnik();
  const l = lazno(["pomakni dol"]);
  await assert.rejects(zacniTok("napacen", d));
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await assert.rejects(kosToka(id, 0, kos(250, true), "napacen", d, l.odv));
  assert.deepEqual(await kosToka("tuja", 0, kos(250, true), z, d, l.odv), { ok: false, razlog: "ni-seje" });
  assert.deepEqual(await kosToka(id, 5, kos(250, true), z, d, l.odv), { ok: false, razlog: "neveljavno" });
  const s2 = await zacniTok(z, d);
  const id2 = s2.ok ? s2.id : "";
  assert.deepEqual(await kosToka(id2, 0, Buffer.from([1, 2, 3]).toString("base64"), z, d, l.odv), { ok: false, razlog: "neveljavno" });
  // nov zacetek zamenja staro sejo
  const s3 = await zacniTok(z, d);
  const s4 = await zacniTok(z, d);
  assert.deepEqual(await kosToka(s3.ok ? s3.id : "", 0, kos(250, true), z, d, l.odv), { ok: false, razlog: "ni-seje" });
  await koncajTok(s4.ok ? s4.id : "", z, d);
  assert.deepEqual(await kosToka(s4.ok ? s4.id : "", 0, kos(250, true), z, d, l.odv), { ok: false, razlog: "ni-seje" });
  // privzeto vklopljeno; izklop
  assert.deepEqual(await nastaviTok(false, z, d), { vklop: false });
  assert.deepEqual(await zacniTok(z, d), { ok: false, razlog: "izklopljeno" });
  await nastaviTok(true, z, d);
  assert.equal((await zacniTok(z, d)).ok, true);
  assert.equal(l.izvedbe.length, 0);
});

/** Rocno sproscena obljuba: kos med potjo. */
function zapora<T>() {
  let sprosti!: (v: T) => void;
  const p = new Promise<T>((r) => (sprosti = r));
  return { p, sprosti };
}

test("dirka: ukaz sprozen, odgovor kosa se ni prisel - koncajTok pocaka in vrne izid (odjemalec ne prepise se enkrat)", async () => {
  const { d, z } = await lastnik();
  const l = lazno(["pomakni dol"]);
  const v = zapora<void>();
  const izvedi = l.odv.izvedi!;
  const vstop = zapora<void>();
  l.odv.izvedi = async (r, u) => { vstop.sprosti(); await v.p; return izvedi(r, u); };
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  const kosVTeku = kosToka(id, 1, izrek(500), z, d, l.odv);
  await vstop.p;
  const konec = koncajTok(id, z, d);
  v.sprosti();
  assert.deepEqual(await konec, { izveden: { uspeh: true, sporocilo: "Pomaknila sem dol.", od: 14_400 } });
  await kosVTeku;
  assert.equal(l.izvedbe.length, 1);
});

test("dirka: snemanje koncano med delnim prepisom - ukaz se ne izvede vec; socasna kosa ne sprozita dveh prepisov", async () => {
  const { d, z } = await lastnik();
  const l = lazno(["pomakni dol"]);
  const v = zapora<string>();
  let prepisov = 0;
  const vstop = zapora<void>();
  l.odv.prepisi = () => (prepisov++, vstop.sprosti(), v.p);
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  const a = kosToka(id, 1, izrek(500), z, d, l.odv);
  await vstop.p;
  // drugi kos se vrne takoj (prvi prepis se tece); z dvema prepisoma bi tu cakal na isto zaporo
  const b = await Promise.race([kosToka(id, 2, izrek(500), z, d, l.odv), new Promise((r) => setTimeout(r, 5_000, "visi"))]);
  assert.deepEqual(b, { ok: true, stanje: "poslusam" });
  assert.equal(prepisov, 1);
  assert.deepEqual(await koncajTok(id, z, d), { izveden: null });
  v.sprosti("pomakni dol");
  await a;
  assert.equal(l.izvedbe.length, 0);
});

test("zavrnitev vrat izvedbe in izjema sta neuspeh, ne ponovitev", async () => {
  const { d, z } = await lastnik();
  for (const [izvedi, sporocilo] of [
    [async () => ({ ok: false as const, napaka: "Zaslon je zaklenjen." }), "Zaslon je zaklenjen."],
    [async () => { throw new Error("x"); }, "Lokalni ukaz ni uspel."],
  ] as const) {
    const l = lazno(["pomakni dol"]);
    l.odv.izvedi = izvedi;
    const s = await zacniTok(z, d);
    const id = s.ok ? s.id : "";
    await kosToka(id, 0, kos(250, false), z, d, l.odv);
    assert.deepEqual(await kosToka(id, 1, izrek(500), z, d, l.odv), { ok: true, stanje: "izvedeno", uspeh: false, sporocilo, od: 14_400 });
    assert.deepEqual(l.zapisano, [`pomakni dol -> ${sporocilo}`]);
  }
});

test("zapis v pogovor: ukaz iz glasu pusti isti zapis kot natipkan ukaz (tu ga ugasnjeno stikalo zavrne)", async () => {
  const { nastaviUpravljanjeLastnik } = await import("./upravljanje-zaslona.server.ts");
  const { asistentPogovor, preberiZgodovino } = await import("./asistent-pogovor.server.ts");
  const brezCasa = <T extends object>(v: T[]) => v.map((x) => ({ ...x, cas: "" }));
  const tipkano = await lastnik();
  await nastaviUpravljanjeLastnik(false, tipkano.z, tipkano.d);
  await asistentPogovor("pomakni dol", tipkano.z, tipkano.d);
  const { d, z } = await lastnik();
  await nastaviUpravljanjeLastnik(false, z, d);
  // privzeta izvedba, vrata in zapis (samo prepis je lazen)
  const l = lazno(["pomakni dol"]);
  delete l.odv.izvedi;
  delete l.odv.zavrzi;
  delete l.odv.zapisi;
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  const r = await kosToka(id, 1, izrek(500), z, d, l.odv);
  assert.ok(r.ok && r.stanje === "izvedeno" && !r.uspeh, JSON.stringify(r));
  const glas = brezCasa(await preberiZgodovino(d));
  assert.deepEqual(glas, brezCasa(await preberiZgodovino(tipkano.d)));
  assert.equal(glas.length, 2);
  assert.equal(glas[0]!.besedilo, "pomakni dol");
});

test("skupni zapis: vpisano besedilo se ne shrani nikamor, besedilo tujega okna ima oznako izVirov", async () => {
  const { d } = await lastnik();
  const { preberiZgodovino, zapisiLokalniUkaz } = await import("./asistent-pogovor.server.ts");
  await zapisiLokalniUkaz(d, { vrsta: "vpisi", besedilo: "SkrivnostXYZ" }, "vpiši SkrivnostXYZ", { ok: true, rezultat: "Vpisala sem." });
  await zapisiLokalniUkaz(d, { vrsta: "stevilke" }, "pokaži številke", { ok: true, rezultat: "1 Tuje ime", izVirov: true });
  const zg = await preberiZgodovino(d);
  assert.equal(zg[0]!.besedilo, "vpiši: (12 znakov)");
  assert.deepEqual(zg.map((x) => x.izVirov === true), [false, false, false, true]);
  const { readdir, readFile } = await import("node:fs/promises");
  let spomin = "";
  for (const f of await readdir(d, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const b = await readFile(path.join(f.parentPath, f.name));
    assert.equal(b.includes("SkrivnostXYZ"), false, f.name);
    if (!f.name.startsWith("asistent")) spomin += b.toString("latin1");
  }
  assert.equal(spomin.includes("Tuje ime"), false);
});

/** Pravi odjemalec in pravi streznik na sinteticnem zvoku; lazen prepis pozna ukaz (do 700 ms govora) in cel stavek. */
async function posnetek(deli: Array<[ms: number, govor: boolean]>, kosMs: number, zamuda = 0) {
  const { ustvariTok } = await import("../../components/lina2/glas-tok-odjemalec.ts");
  const { d, z } = await lastnik();
  const l = lazno([]);
  let prepisov = 0;
  const govorMs = (v: Int16Array) => { let n = 0; for (const x of v) if (Math.abs(x) > 500) n++; return n / 16; };
  l.odv.prepisi = async (pcm) => (prepisov++, govorMs(new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length))) < 700 ? "pomakni dol" : "pomakni dol in odpri pošto");
  let vTeku: Promise<unknown> = Promise.resolve();
  const dogodki: string[] = [];
  const t = ustvariTok({
    zacni: () => zacniTok(z, d),
    poslji: (id, st, pcm) => { const o = kosToka(id, st, pcm, z, d, l.odv); vTeku = o; return o; },
    koncaj: (id) => koncajTok(id, z, d),
    obIzvedenem: () => void dogodki.push("izvedeno"),
    obKoncu: () => void dogodki.push("konec"),
  });
  await new Promise((r) => setTimeout(r, 50));
  const vse = Int16Array.from(deli.flatMap(([ms, g]) => { const b = Buffer.from(kos(ms, g), "base64"); return [...new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))]; }));
  const f = Float32Array.from(vse, (x) => x / 32768);
  for (let i = 0; i < f.length; i += kosMs * 16) {
    t.dodaj(f.subarray(i, i + kosMs * 16), 16_000);
    await vTeku;
    await new Promise((r) => setTimeout(r, zamuda));
  }
  const izid = await t.ustavi();
  return { l, izid, dogodki, prepisov, ostanekMs: izid?.ostanek ? govorMs(izid.ostanek) : 0 };
}

test("zvok: ukaz in premor - izveden enkrat, ostanka ni", async () => {
  for (const kosMs of [100, 250, 256]) {
    const p = await posnetek([[300, false], [600, true], [1_200, false]], kosMs);
    assert.equal(p.l.izvedbe.length, 1, String(kosMs));
    assert.ok(p.izid && p.izid.uspeh && p.izid.ostanek === null);
    assert.deepEqual(p.dogodki, ["izvedeno"]);
  }
});

test("zvok: »pomakni dol in odpri pošto« brez premora (vrzel 100 ms) - nic prezgodaj, cel posnetek gre po obicajni poti", async () => {
  for (const kosMs of [100, 250, 256]) {
    const p = await posnetek([[300, false], [600, true], [100, false], [900, true], [1_200, false]], kosMs);
    assert.equal(p.l.izvedbe.length, 0, String(kosMs));
    assert.equal(p.izid, null);
    assert.deepEqual(p.l.zapisano, []);
  }
});

test("zvok: premor se meri v zvoku, ne po prihodu: govor brez premora v zakasnelih kosih ne sprozi prepisa", async () => {
  const p = await posnetek([[300, false], [1_500, true]], 300, 260);
  assert.equal(p.prepisov, 0);
  assert.equal(p.izid, null);
});

test("zvok: ukaz, premor in nadaljevanje - ukaz najvec enkrat, govor za njim (ves in samo ta) ostane za obicajno pot", async () => {
  for (const premor of [200, 300, 500]) {
    for (const kosMs of [50, 100, 256]) {
      const p = await posnetek([[300, false], [600, true], [premor, false], [900, true], [1_200, false]], kosMs);
      const opis = `premor ${premor}, kos ${kosMs}`;
      // kratek premor lahko pade cez mejo kosa: govor se je ze nadaljeval, ukaz ne stece in cel posnetek gre po obicajni poti
      if (premor < 500 && p.l.izvedbe.length === 0) { assert.equal(p.izid, null, opis); continue; }
      assert.equal(p.l.izvedbe.length, 1, opis);
      assert.ok(p.ostanekMs > 850 && p.ostanekMs < 900, `${opis}: ${p.ostanekMs}`);
      assert.equal(p.l.zapisano.length, 1);
    }
  }
});

test("snemanje koncano med delnim prepisom, brez novega govora: ukaz ne stece (cel posnetek gre po obicajni poti)", async () => {
  const { d, z } = await lastnik();
  const l = lazno([]);
  const v = zapora<string>();
  const vstop = zapora<void>();
  l.odv.prepisi = () => (vstop.sprosti(), v.p);
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  const a = kosToka(id, 1, izrek(500), z, d, l.odv);
  await vstop.p;
  assert.deepEqual(await koncajTok(id, z, d), { izveden: null });
  v.sprosti("pomakni dol");
  assert.deepEqual(await a, { ok: true, stanje: "poslusam" });
  assert.equal(l.izvedbe.length, 0);
});

test("govor se nadaljuje med delnim prepisom: ukaz ne stece", async () => {
  const { d, z } = await lastnik();
  const l = lazno([]);
  const v = zapora<string>();
  const vstop = zapora<void>();
  l.odv.prepisi = () => (vstop.sprosti(), v.p);
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  const a = kosToka(id, 1, izrek(500), z, d, l.odv);
  await vstop.p;
  await kosToka(id, 2, kos(250, true), z, d, l.odv);
  v.sprosti("pomakni dol");
  assert.deepEqual(await a, { ok: true, stanje: "poslusam" });
  assert.equal(l.izvedbe.length, 0);
});

test("vezava: pogovor.tsx ob izvedenem ukazu ne klice prepisa, konec tise je enak odjemalcevemu", async () => {
  const { readFileSync } = await import("node:fs");
  const { TISINA_MS } = await import("./glas-tok.ts");
  const src = readFileSync(new URL("../../components/lina2/pogovor.tsx", import.meta.url), "utf8");
  const stop = src.slice(src.indexOf("rec.onstop = async"));
  assert.match(stop, /const konecToka = pretok\.ustavi\(\);[\s\S]*?const ukaz = await konecToka;[\s\S]*?if \(ukaz\) \{[\s\S]*?if \(!ukaz\.ostanek\) \{\s*naMirno\(\);[\s\S]*?return;\s*\}[\s\S]*?const blob = ukaz\?\.ostanek \? new Blob\(\[wav16k\(ukaz\.ostanek\)\], \{ type: "audio\/wav" \}\) : new Blob\(kosi[\s\S]*?prepisFn\(/);
  assert.equal(Number(/TISINA_PO_GOVORU_MS = ([\d_]+)/.exec(src)![1]!.replace("_", "")), TISINA_MS);
});

test("G2: po 4 s govora se ukaz ne izvede vec, prikaz pa tece do 15 s in ob vsakem premoru ne prepisuje znova", async () => {
  const { d, z } = await lastnik();
  const l = lazno(["pomakni dol"]);
  l.odv.prepisi = async () => (stevec++, stevec === 1 ? "beseda" : "pomakni dol");
  let stevec = 0;
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  await kosToka(id, 1, izrek(3_500), z, d, l.odv);
  const r = await kosToka(id, 2, izrek(1_500), z, d, l.odv);
  assert.deepEqual(r, { ok: true, stanje: "poslusam", delni: "pomakni dol" });
  assert.equal(l.izvedbe.length, 0);
  // kratek dodatek (500 ms) po 4 s se ne prepise znova
  assert.deepEqual(await kosToka(id, 3, izrek(500), z, d, l.odv), { ok: true, stanje: "poslusam" });
  for (let i = 4; i < 10; i++) await kosToka(id, i, izrek(1_600), z, d, l.odv);
  assert.equal(l.izvedbe.length, 0);
  const poMeji = stevec;
  for (let i = 10; i < 13; i++) await kosToka(id, i, izrek(1_600), z, d, l.odv);
  assert.equal(stevec, poMeji, "po 15 s govora ni vec prepisov");
});

test("meje: delni prepisi so omejeni; prevelik kos in vec kot 60 s koncata sejo", async () => {
  const { d, z } = await lastnik();
  const l = lazno(["kaj je novega"]);
  const s = await zacniTok(z, d);
  const id = s.ok ? s.id : "";
  await kosToka(id, 0, kos(250, false), z, d, l.odv);
  // govor s premori med besedami (kot pravi govor)
  for (let i = 1; i < 25; i++) await kosToka(id, i, kos(250, i % 4 !== 0), z, d, l.odv);
  const prej = l.prepisov();
  assert.ok(prej > 2 && prej < 12, String(prej));
  const s2 = await zacniTok(z, d);
  assert.deepEqual(await kosToka(s2.ok ? s2.id : "", 0, kos(4_250, false), z, d, l.odv), { ok: false, razlog: "neveljavno" });
  const s3 = await zacniTok(z, d);
  const id3 = s3.ok ? s3.id : "";
  for (let i = 0; i < 14; i++) assert.equal((await kosToka(id3, i, kos(4_000, false), z, d, l.odv)).ok, true);
  assert.deepEqual(await kosToka(id3, 14, kos(3_900, false), z, d, l.odv), { ok: true, stanje: "poslusam" });
  assert.deepEqual(await kosToka(id3, 15, kos(4_000, false), z, d, l.odv), { ok: false, razlog: "neveljavno" });
});

test("vezava: streznikove funkcije z zetonom seje, zajem zvoka v tok, nastavitve v zaslonu", async () => {
  const { readFileSync } = await import("node:fs");
  const beri = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  const f = beri("./functions.ts");
  for (const klic of ["zacniTok(await sessionToken())", 'kosToka(String(data?.id ?? ""), Number(data?.st), String(data?.pcm ?? ""), await sessionToken())', 'koncajTok(String(data?.id ?? ""), await sessionToken())', "nastaviTok(data?.vklop, await sessionToken())", "nastaviWhisper(data?.izbran, await sessionToken())"]) {
    assert.ok(f.includes(`return ${klic}`), klic);
  }
  const p = beri("../../components/lina2/pogovor.tsx");
  assert.match(p, /onaudioprocess = \(e\) => pretok\.dodaj\(e\.inputBuffer\.getChannelData\(0\), ctx\.sampleRate\)/);
  assert.match(p, /if \(ukazStekel \|\| govoril\) ustavi\(\)/);
  assert.match(beri("../../components/lina-desk.tsx"), /<GlasNastavitve razred=/);
});

test("stikalo takojsnjih ukazov in dodatek »slovenski« veljata tudi za delni prepis", async () => {
  const { mkdtemp, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { setupOwner } = await import("./auth.server.ts");
  const { savePravila } = await import("./pravila.server.ts");
  const { privzetoPripravljen } = await import("./glas-tok.server.ts");
  const root = await mkdtemp(join(tmpdir(), "lina-tok-stikalo-"));
  const token = await setupOwner("geslo-test-1234", root);
  assert.equal(await privzetoPripravljen(root, () => true), false, "brez dodatka slovenski");
  await savePravila({ dodatki: { paperclip: false, n8n: false, affine: false, programi: false, slovenski: true } }, token, root);
  assert.equal(await privzetoPripravljen(root, () => true), true);
  assert.equal(await privzetoPripravljen(root, () => false), false, "RSDO zaseden");
  await writeFile(join(root, "upravljanje-zaslona.json"), JSON.stringify({ takojsnjiUkazi: false }));
  assert.equal(await privzetoPripravljen(root, () => true), false, "stikalo izklopljeno");
});
