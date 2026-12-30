/**
 * Prijava Google za Vertex v uskladitvi kljucev (lastnik 7. 12. 2026: »sinhronizira tudi Vertex, zelim«). Racunalnik je zvezdisce:
 * zapis telefona sprejme, sifriranega hrani in ga da drugim seznanjenim telefonom. Svoje izbire mozganov in lastne prijave NE spremeni.
 * Brez omrezja; zetoni in projekti so izmisljeni.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { activeBrain, slotiKljucev } from "./keys.server.ts";
import { javniKljucPara, kljucPara, noviParKljucev, razberiVertex, sestaviVertex, veljavenZapis, zZice, zaZico, type ZapisKljuca, type ZapisNaZici } from "./kljuci-mozganov.ts";
import { izmenjajKljuce } from "./kljuci-mozganov.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-vertex-sinhron-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const staro = process.env.LINA_DATA;
beforeEach(() => { delete process.env.LINA_DATA; });
afterEach(() => { if (staro === undefined) delete process.env.LINA_DATA; else process.env.LINA_DATA = staro; });

const TEL = "n-0123456789abcdef";
const TEL2 = "n-fedcba9876543210";
const ZETON = "1//0gTESTosvezitveni-zeton_izmisljen-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const VREDNOST = sestaviVertex("projekt-telefona-1", ZETON)!;
const KLICI = JSON.stringify({ provider: "vertex", model: "gemini-3-flash-preview", project: "projekt-racunalnika", location: "global" });

async function nova() {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  await setupOwner("geslo-test-1234", dir);
  // racunalnik z lastno prijavo: Vertex je izbran za klice, v kljuci.json ni sifre (prijava je v datoteki ADC)
  await writeFile(path.join(dir, "kljuci.json"), KLICI, { mode: 0o600 });
  return dir;
}
function telefon(id: string) {
  const par = noviParKljucev();
  return async (dir: string, zapisi: ZapisKljuca[], javniR: string | null, zdaj = Date.now()) => {
    const k = javniR ? kljucPara(par.zasebni, javniKljucPara(javniR)!, id) : null;
    const naZici: ZapisNaZici[] = k ? zapisi.map((z) => zaZico(z, k, "telefon-racunalnik")) : [];
    const odg = await izmenjajKljuce(id, par.javni, naZici, new Set([TEL, TEL2]), dir, { zdaj: () => zdaj });
    const kk = kljucPara(par.zasebni, javniKljucPara(odg.javni)!, id);
    return { javni: odg.javni, zapisi: odg.zapisi.map((z) => zZice(z, kk, "racunalnik-telefon")).filter((z): z is ZapisKljuca => z !== null) };
  };
}
// zapis prijave ima id izpeljan iz vrednosti (idVertex); grob (prazna vrednost) dobi id prijave, ki jo odjavlja, prek [dodatno]
const idV = (v: string) => createHash("sha256").update(`lina-vertex-id-v1|${v}`, "utf8").digest("hex").slice(0, 16);
const zapis = (vrednost: string, cas: number, dodatno: Partial<ZapisKljuca> = {}): ZapisKljuca =>
  ({ id: razberiVertex(vrednost) ? idV(vrednost) : "00000000000000aa", ponudnik: "vertex", oznaka: "Google Cloud", cas, naprava: TEL, izbrisan: false, prej: "", vrednost, ...dodatno });
const ID1 = idV(VREDNOST);

test("vertex: vrednost zapisa je projekt + osvezitveni zeton; vse drugo se zavrne (nikoli ne postane »prazno«)", () => {
  assert.deepEqual(razberiVertex(VREDNOST), { projekt: "projekt-telefona-1", osvezitveni: ZETON });
  for (const slab of ["", ZETON, "AIzaTEST-telefon-2222", `lina-vertex-v1|projekt-telefona-1|`, `lina-vertex-v1||${ZETON}`, `lina-vertex-v2|projekt-telefona-1|${ZETON}`,
    `lina-vertex-v1|Projekt|${ZETON}`, `lina-vertex-v1|projekt-telefona-1|${ZETON}|x`, `lina-vertex-v1|projekt-telefona-1|kratek`]) {
    assert.equal(razberiVertex(slab), null, slab);
  }
  assert.equal(sestaviVertex("projekt-telefona-1", "z presledkom v zetonu-0123456789"), null);
  assert.equal(sestaviVertex("p", ZETON), null);
  // predolga vrednost (Google dovoli zeton do 512 bajtov, zapis kljuca 400 znakov) se ne uskladi; sestaviVertex to pove z null
  assert.equal(sestaviVertex("projekt-telefona-1", "a".repeat(390)), null);
  const zdaj = 1_800_000_000_000;
  assert.equal(veljavenZapis(zapis(VREDNOST, zdaj), zdaj), true);
  assert.equal(veljavenZapis(zapis("AIzaTEST-telefon-2222", zdaj), zdaj), false, "kljuc API ni prijava Vertex");
  assert.equal(veljavenZapis(zapis("", zdaj, { izbrisan: true }), zdaj), true);
});

test("vertex: zapis telefona gre drugemu telefonu; izbira za klice, projekt in lastna prijava racunalnika ostanejo nedotaknjeni", async () => {
  const dir = await nova();
  const a = telefon(TEL);
  const b = telefon(TEL2);
  const prvi = await a(dir, [], null);
  const pred = await activeBrain(dir);
  await a(dir, [zapis(VREDNOST, Date.now())], prvi.javni);
  const drugi = await b(dir, [], null);
  assert.deepEqual(drugi.zapisi.filter((z) => z.ponudnik === "vertex").map((z) => z.vrednost), [VREDNOST]);
  assert.equal(await readFile(path.join(dir, "kljuci.json"), "utf8"), KLICI, "kljuci.json se ne sme spremeniti");
  // lastnik 27. 12. 2026: racunalnik brez lastne prijave, na katerem je lastnik izbral Vertex, prejeto prijavo uporablja - s projektom iz
  // zapisa (zeton in projekt sta prisla skupaj). Izbira, model in kljuci.json ostanejo nedotaknjeni (vertex-prejeta.test.ts).
  assert.deepEqual(await activeBrain(dir), { ...pred, project: "projekt-telefona-1" });
  assert.equal((await slotiKljucev(dir)).sloti.vertex, VREDNOST);
  // na disku ni zetona v cistem besedilu; datoteki sta 0600
  for (const ime of ["kljuci-mozganov.json", "vertex-sinhron.json"]) {
    const vsebina = await readFile(path.join(dir, ime), "utf8");
    assert.equal(vsebina.includes(ZETON) || vsebina.includes("projekt-telefona-1"), false, ime);
    if (process.platform !== "win32") assert.equal(statSync(path.join(dir, ime)).mode & 0o777, 0o600, ime);
  }
  const ponudniki = await readFile(path.join(dir, "ponudniki.json"), "utf8").catch(() => "");
  assert.equal(ponudniki.includes("ciphertext"), false, "prijava Vertex ne sme postati kljuc ponudnika v ponudniki.json");
});

test("vertex: pokvarjena vrednost s telefona se prezre; odjava na telefonu (grob) pozabi prijavo tudi na racunalniku", async () => {
  const dir = await nova();
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  const t0 = Date.now();
  const slab = await a(dir, [zapis("AIzaTEST-telefon-2222", t0)], prvi.javni);
  assert.equal(slab.zapisi.some((z) => z.ponudnik === "vertex"), false);
  await a(dir, [zapis(VREDNOST, t0 + 1)], prvi.javni);
  assert.equal((await slotiKljucev(dir)).sloti.vertex, VREDNOST);
  const po = await a(dir, [zapis("", t0 + 2, { id: ID1, izbrisan: true, prej: `${t0 + 1}/${TEL}` })], prvi.javni);
  assert.equal(po.zapisi.find((z) => z.id === ID1)?.izbrisan, true);
  assert.equal((await slotiKljucev(dir)).sloti.vertex, undefined);
  assert.equal(await readFile(path.join(dir, "kljuci.json"), "utf8"), KLICI);
});

test("vertex: neberljiva shranjena prijava ni izbris - telefon zapisa ne dobi kot grob", async () => {
  const dir = await nova();
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  await a(dir, [zapis(VREDNOST, Date.now())], prvi.javni);
  const pot = path.join(dir, "vertex-sinhron.json");
  const j = JSON.parse(await readFile(pot, "utf8"));
  await writeFile(pot, JSON.stringify({ ...j, tag: Buffer.alloc(16).toString("base64") }), { mode: 0o600 });
  assert.equal((await slotiKljucev(dir)).neznani.has("vertex"), true);
  const po = await a(dir, [], prvi.javni);
  assert.equal(po.zapisi.find((z) => z.ponudnik === "vertex")?.izbrisan, false);
});

test("vertex: v vmesniku racunalnika se prijave Vertex ne da dodati kot kljuc (nastane samo s prijavo na telefonu)", async () => {
  const dir = await nova();
  const { dodajKljucMozganov } = await import("./kljuci-mozganov.server.ts");
  await assert.rejects(dodajKljucMozganov({ ponudnik: "vertex", oznaka: "Moj", kljuc: "AIzaTEST-telefon-2222" }, dir), /nima ključa/);
  await assert.rejects(dodajKljucMozganov({ ponudnik: "vertex", oznaka: "Moj", kljuc: VREDNOST }, dir), /nima ključa/);
  await assert.rejects(dodajKljucMozganov({ ponudnik: "openai", oznaka: "Moj", kljuc: VREDNOST }, dir), /Ključ mora/, "prijava Vertex ni kljuc drugega ponudnika");
});

test("vertex: prijava Vertex ni rezervni kljuc - ob dveh prijavah (dva telefona) nobena ne gre v verigo modelov", async () => {
  const dir = await nova();
  const { rezervniKljuci } = await import("./kljuci-mozganov.server.ts");
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  const t0 = Date.now();
  await a(dir, [zapis(VREDNOST, t0), zapis(sestaviVertex("projekt-telefona-2", ZETON + "x")!, t0, { id: "00000000000000bb" })], prvi.javni);
  assert.deepEqual((await rezervniKljuci(dir)).filter((r) => r.ponudnik === "vertex"), []);
});

// ---- lastna prijava racunalnika (lastnik 7. 12. 2026: »tudi z racunalnika«, odjava »da povsod«) -------------------------------
const ODJEMALEC = { id: "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com", skrivnost: "d-TESTskrivnost_odjemalca" };
const ZETON_R = "1//09TESTracunalnik-osvezitveni_zeton-ABCDEFGHIJKLMNOPQRSTUVWXYZ";

async function zLastnoPrijavo(projekt: string | null = "projekt-racunalnika") {
  const dir = await mkdtemp(path.join(KOREN, "r-"));
  process.env.LINA_DATA = dir;
  await setupOwner("geslo-test-1234", dir);
  const { mkdir } = await import("node:fs/promises");
  await mkdir(path.join(dir, "google-prijava"), { recursive: true });
  await writeFile(path.join(dir, "google-prijava", "application_default_credentials.json"),
    JSON.stringify({ type: "authorized_user", client_id: ODJEMALEC.id, client_secret: ODJEMALEC.skrivnost, refresh_token: ZETON_R, account: "" }), { mode: 0o600 });
  await writeFile(path.join(dir, "ponudniki.json"), JSON.stringify({ ponudniki: { vertex: { model: "gemini-3-flash-preview", location: "global", ...(projekt ? { project: projekt } : {}) } } }), { mode: 0o600 });
  return dir;
}

test("vertex: vrednost lahko nosi odjemalca OAuth (prijava racunalnika); odjemalec brez skrivnosti ali napacne oblike se zavrne", () => {
  const v = sestaviVertex("projekt-racunalnika", ZETON_R, ODJEMALEC)!;
  assert.deepEqual(razberiVertex(v), { projekt: "projekt-racunalnika", osvezitveni: ZETON_R, odjemalec: ODJEMALEC });
  assert.equal(razberiVertex(VREDNOST)?.odjemalec, undefined);
  assert.equal(razberiVertex(`${VREDNOST}|${ODJEMALEC.id}`), null);
  assert.equal(razberiVertex(`${VREDNOST}|https://napadalec.example/x|${ODJEMALEC.skrivnost}`), null);
  assert.equal(sestaviVertex("projekt-racunalnika", ZETON_R, { id: "ni-odjemalec", skrivnost: ODJEMALEC.skrivnost }), null);
});

test("vertex: racunalnik z lastno prijavo jo da telefonu (projekt, zeton, odjemalec); datoteka prijave ostane nedotaknjena", async () => {
  const dir = await zLastnoPrijavo();
  const pot = path.join(dir, "google-prijava", "application_default_credentials.json");
  const pred = await readFile(pot, "utf8");
  const { zapisi } = await telefon(TEL)(dir, [], null);
  const v = zapisi.filter((z) => z.ponudnik === "vertex" && !z.izbrisan);
  assert.equal(v.length, 1);
  assert.deepEqual(razberiVertex(v[0].vrednost), { projekt: "projekt-racunalnika", osvezitveni: ZETON_R, odjemalec: ODJEMALEC });
  assert.equal(await readFile(pot, "utf8"), pred);
  assert.equal((await readFile(path.join(dir, "kljuci-mozganov.json"), "utf8")).includes(ZETON_R), false);
});

test("vertex: prijava brez izbranega projekta ni ne zapis ne izbris (neznano), dokler projekta ni", async () => {
  const dir = await zLastnoPrijavo(null);
  assert.equal((await slotiKljucev(dir)).neznani.has("vertex"), true);
  const { zapisi } = await telefon(TEL)(dir, [], null);
  assert.deepEqual(zapisi.filter((z) => z.ponudnik === "vertex"), []);
});

test("vertex: prijava s telefona ne prepise lastne prijave racunalnika (obe ostaneta, vsaka naprava uporablja svojo)", async () => {
  const dir = await zLastnoPrijavo();
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  const po = await a(dir, [zapis(VREDNOST, Date.now())], prvi.javni);
  assert.equal(po.zapisi.filter((z) => z.ponudnik === "vertex" && !z.izbrisan).length, 2);
  assert.equal(razberiVertex((await slotiKljucev(dir)).sloti.vertex)?.osvezitveni, ZETON_R);
});

test("vertex: odjava povsod - izbris zapisa racunalnika s telefona pozabi lastno prijavo racunalnika; odjava na racunalniku da telefonu grob", async () => {
  const { existsSync } = await import("node:fs");
  const dir = await zLastnoPrijavo();
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  const r = prvi.zapisi.find((z) => z.ponudnik === "vertex")!;
  const po = await a(dir, [{ ...r, cas: r.cas + 1000, naprava: TEL, izbrisan: true, prej: `${r.cas}/${r.naprava}`, vrednost: "" }], prvi.javni, r.cas + 2000);
  assert.equal(po.zapisi.find((z) => z.id === r.id)?.izbrisan, true);
  assert.equal(existsSync(path.join(dir, "google-prijava", "application_default_credentials.json")), false, "lastna prijava racunalnika mora biti pozabljena");
  assert.equal(po.zapisi.filter((z) => z.ponudnik === "vertex" && !z.izbrisan).length, 0, "prijava se ne sme obuditi kot nov zapis");

  const dir2 = await zLastnoPrijavo();
  const b = telefon(TEL);
  const p2 = await b(dir2, [], null);
  const { rm } = await import("node:fs/promises");
  // izginula datoteka prijave (napaka diska, gcloud jo ravno prepisuje) NI odjava: grob bi odjavil vse naprave
  await rm(path.join(dir2, "google-prijava"), { recursive: true });
  const po2 = await b(dir2, [], p2.javni);
  assert.equal(po2.zapisi.find((z) => z.ponudnik === "vertex")?.izbrisan, false, "prazno mesto brez lastnikove odjave ni grob");
  // izrecna odjava lastnika na racunalniku je grob
  const { odjaviVertex } = await import("./kljuci-mozganov.server.ts");
  await odjaviVertex(dir2);
  const po3 = await b(dir2, [], p2.javni);
  assert.equal(po3.zapisi.find((z) => z.ponudnik === "vertex")?.izbrisan, true);
  assert.equal(po3.zapisi.filter((z) => z.ponudnik === "vertex" && !z.izbrisan).length, 0);
});

test("vertex: druga prijava na napravi je NOV zapis, ne popravek skupnega (sicer bi racunalnik telefonu vsilil svojo prijavo nazaj)", async () => {
  const { lokalneSpremembe } = await import("./kljuci-mozganov.ts");
  const r = zapis(sestaviVertex("projekt-racunalnika", ZETON_R, ODJEMALEC)!, 1000, { naprava: "racunalnik" });
  const l = lokalneSpremembe([r], { vertex: r.id }, { vertex: VREDNOST }, TEL, 5000, false, () => "Google Cloud");
  assert.deepEqual(l.zapisi.find((z) => z.id === r.id), r, "zapis racunalnika ostane nespremenjen");
  // tudi svoj zapis se ne popravi na mestu: zapis je ena prijava (id iz vrednosti), druga prijava je drug zapis
  const svoj = { ...r, naprava: TEL };
  const ls = lokalneSpremembe([svoj], { vertex: svoj.id }, { vertex: VREDNOST }, TEL, 5000, false, () => "Google Cloud");
  assert.equal(ls.zapisi.length, 2);
  assert.deepEqual(ls.zapisi.find((z) => z.id === svoj.id), svoj);
  assert.equal(ls.aktivni.vertex, ID1);
  const nov = l.zapisi.find((z) => z.id !== r.id)!;
  assert.equal(nov.vrednost, VREDNOST);
  assert.equal(l.aktivni.vertex, nov.id);
  // kljuc API se se vedno popravi na mestu (ena oznaka, nova vrednost)
  const k = { ...r, ponudnik: "openai" as const, vrednost: "sk-stari-kljuc-1234" };
  const lk = lokalneSpremembe([k], { openai: k.id }, { openai: "sk-novi-kljuc-5678" }, TEL, 5000, false, () => "OpenAI");
  assert.equal(lk.zapisi.length, 1);

  // tudi ce telefon vseeno popravi zapis racunalnika na mestu: racunalnik obdrzi svojo prijavo in je telefonu ne vsili nazaj
  const dir = await zLastnoPrijavo();
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  const rr = prvi.zapisi.find((z) => z.ponudnik === "vertex")!;
  const t = rr.cas + 1000;
  await a(dir, [{ ...rr, cas: t, naprava: TEL, prej: `${rr.cas}/${rr.naprava}`, vrednost: VREDNOST }], prvi.javni, t + 1000);
  const po = await a(dir, [], prvi.javni, t + 5000);
  assert.equal(razberiVertex(po.zapisi.find((z) => z.id === rr.id)!.vrednost)?.osvezitveni, ZETON_R, "telefon ne more zamenjati prijave v zapisu, ki ga ni napisal");
  assert.equal(razberiVertex((await slotiKljucev(dir)).sloti.vertex)?.osvezitveni, ZETON_R);
});

test("vertex: skupni vektor oblike vrednosti (isti primeri kot na telefonu, KljuciMozganovTest.kt)", async () => {
  const { createHash } = await import("node:crypto");
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const surovo = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "openline", "android", "skupni-vektorji", "vertex-prijava-v1.json"));
  assert.equal(createHash("sha256").update(surovo).digest("hex"), "43729aa9fcd2bc29b2539b1c1570384257569ae4fdd379197e5c4fcd8b2078f5", "vektor se je spremenil: posodobi vsoto tukaj in v preizkusu telefona");
  const v = JSON.parse(surovo.toString("utf8")) as { primeri: Array<{ ime: string; vrednost: string; projekt: string | null; shranjeno: string | null }> };
  assert.ok(v.primeri.filter((p) => p.projekt !== null).length >= 4 && v.primeri.filter((p) => p.projekt === null).length >= 10);
  for (const p of v.primeri) {
    const r = razberiVertex(p.vrednost);
    if (p.projekt === null) { assert.equal(r, null, p.ime); continue; }
    assert.ok(r, p.ime);
    assert.equal(r.projekt, p.projekt, p.ime);
    assert.equal(r.osvezitveni + (r.odjemalec ? `|${r.odjemalec.id}|${r.odjemalec.skrivnost}` : ""), p.shranjeno, p.ime);
    assert.equal(sestaviVertex(r.projekt, r.osvezitveni, r.odjemalec), p.vrednost, p.ime);
  }
});

test("vertex: prazno mesto ni odjava (grob samo ob izrecni odjavi) in se ne polni nazaj z zavrnjeno prijavo", async () => {
  const { lokalneSpremembe, zaUporabo } = await import("./kljuci-mozganov.ts");
  const r = zapis(VREDNOST, 1000);
  const l = lokalneSpremembe([r], { vertex: r.id }, {}, TEL, 5000, false, () => "Google Cloud");
  assert.deepEqual(l.zapisi, [r]);
  assert.deepEqual(l.spremenjeni, []);
  assert.deepEqual(zaUporabo([r], { vertex: r.id }, {}).sloti, {}, "po samodejni odjavi (zavrnjen zeton) uskladitev istega zetona ne vpise nazaj");
  // kljuc API ohrani staro pravilo: prazno mesto ob zivem zapisu je odstranitev povsod
  const k = { ...r, ponudnik: "openai" as const, vrednost: "sk-stari-kljuc-1234" };
  assert.equal(lokalneSpremembe([k], { openai: k.id }, {}, TEL, 5000, false, () => "OpenAI").zapisi[0].izbrisan, true);
  // naprava brez prijave jo se vedno prevzame (prazno mesto brez izbranega zapisa)
  assert.equal(zaUporabo([r], {}, {}).sloti.vertex, VREDNOST);
});

test("vertex: sprejem - prijavo v zapisu zamenja samo naprava, ki ga je napisala; grob ne ozivi; spor ne naredi kopije", async () => {
  const { zdruzi } = await import("./kljuci-mozganov.ts");
  const r = zapis(VREDNOST, 1000);
  const druga = sestaviVertex("projekt-napadalca", ZETON_R)!;
  const tuj = zdruzi([r], [{ ...r, cas: 2000, naprava: TEL2, prej: `1000/${TEL}`, vrednost: druga }], 5000, true);
  assert.equal(tuj.zapisi.length, 1);
  assert.equal(tuj.zapisi[0].vrednost, VREDNOST, "druga naprava ne zamenja prijave");
  const svoj = zdruzi([r], [{ ...r, cas: 2000, prej: `1000/${TEL}`, vrednost: druga }], 5000, true);
  assert.equal(svoj.zapisi[0].vrednost, VREDNOST, "tudi lastnik zapisa prijave v njem ne zamenja (druga prijava je drug zapis)");
  assert.equal(zdruzi([r], [{ ...r, cas: 2000, prej: `1000/${TEL}`, oznaka: "Doma" }], 5000, true).zapisi[0].oznaka, "Doma", "lastnik sme preimenovati");
  const preimenovan = zdruzi([r], [{ ...r, cas: 2000, naprava: TEL2, prej: `1000/${TEL}`, oznaka: "Sluzba" }], 5000, true);
  assert.equal(preimenovan.zapisi[0].oznaka, "Google Cloud", "tuje preimenovanje bi preneslo lastnistvo zapisa (naprava) in odprlo zamenjavo prijave");
  const grob = { ...r, cas: 2000, naprava: TEL2, izbrisan: true, prej: `1000/${TEL}`, vrednost: "" };
  assert.equal(zdruzi([r], [grob], 5000, true).zapisi[0].izbrisan, true, "odjava z druge naprave velja");
  const ozivljen = zdruzi([grob], [{ ...r, cas: 3000, naprava: TEL2, prej: `2000/${TEL2}` }], 5000, true); // ista naprava kot grob
  assert.equal(ozivljen.zapisi[0].izbrisan, true, "odjavljena prijava se z istim id ne vrne");
  // hkratno preimenovanje in odjava: brez zive kopije »(spor)« z istim zetonom
  const spor = zdruzi([{ ...r, cas: 1500, oznaka: "Doma", prej: `1000/${TEL}` }], [{ ...grob, prej: `1000/${TEL}` }], 5000, true);
  assert.equal(spor.zapisi.filter((z) => !z.izbrisan).length, 0);
});

test("vertex: vrednost prijave ni kljuc drugega ponudnika; projekt ima enako obliko kot pri klicih (brez domene)", async () => {
  const { veljavnaVrednostZa } = await import("./kljuci-mozganov.ts");
  assert.equal(veljavnaVrednostZa("openai", VREDNOST), false);
  assert.equal(veljavenZapis({ ...zapis(VREDNOST, 1000), ponudnik: "openai" }, 5000), false);
  assert.equal(veljavnaVrednostZa("openai", "sk-navaden-kljuc-1234567890"), true);
  assert.equal(sestaviVertex("example.com:moj-projekt", ZETON), null);
});

test("vertex: prijava telefona, ki jo zasenci lastna prijava racunalnika, se po odjavi racunalnika ne vrne", async () => {
  const dir = await nova();
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  const t = Date.now();
  await a(dir, [zapis(VREDNOST, t)], prvi.javni, t + 1000);
  assert.equal((await slotiKljucev(dir)).sloti.vertex, VREDNOST);
  // lastnik se prijavi na racunalniku: lastna prijava ima prednost, shranjena prijava telefona se pocisti
  const { mkdir } = await import("node:fs/promises");
  await mkdir(path.join(dir, "google-prijava"), { recursive: true });
  await writeFile(path.join(dir, "google-prijava", "application_default_credentials.json"),
    JSON.stringify({ type: "authorized_user", client_id: ODJEMALEC.id, client_secret: ODJEMALEC.skrivnost, refresh_token: ZETON_R }), { mode: 0o600 });
  await writeFile(path.join(dir, "ponudniki.json"), JSON.stringify({ ponudniki: { vertex: { model: "gemini-3-flash-preview", location: "global", project: "projekt-racunalnika" } } }), { mode: 0o600 });
  await a(dir, [], prvi.javni, t + 2000);
  // telefon se odjavi (grob svojega zapisa), nato se odjavi se racunalnik
  await a(dir, [{ ...zapis("", t + 3000), id: ID1, izbrisan: true, prej: `${t}/${TEL}` }], prvi.javni, t + 4000);
  const { odjaviVertex } = await import("./kljuci-mozganov.server.ts");
  await odjaviVertex(dir, { zdaj: () => t + 5000 });
  const { rm } = await import("node:fs/promises");
  await rm(path.join(dir, "google-prijava"), { recursive: true });
  const po = await a(dir, [], prvi.javni, t + 6000);
  assert.deepEqual(po.zapisi.filter((z) => z.ponudnik === "vertex" && !z.izbrisan), [], "nobena odjavljena prijava se ne obudi");
  assert.equal((await slotiKljucev(dir)).sloti.vertex ?? "", "");
});

test("vertex: neznano mesto Vertex ne ustavi uvoza kljucev drugih ponudnikov", async () => {
  const { korakRacunalnika } = await import("./kljuci-mozganov.ts");
  const k = korakRacunalnika({ zapisi: [], aktivni: {}, uvozeno: false }, { openai: "sk-navaden-kljuc-1234567890" }, [], "r-racunalnik", 5000, (p) => p, new Set(["vertex" as const]));
  assert.equal(k.stanje.uvozeno, true);
  const k2 = korakRacunalnika({ zapisi: [], aktivni: {}, uvozeno: false }, {}, [], "r-racunalnik", 5000, (p) => p, new Set(["openai" as const]));
  assert.equal(k2.stanje.uvozeno, false, "neberljiv kljuc API uvoz se vedno zadrzi");
});

test("vertex: med klicem racunalnik oddaljene odjave ne izvede (pocaka na naslednjo izmenjavo)", async () => {
  const { existsSync } = await import("node:fs");
  await import("./voice.server.ts");
  const klici = (globalThis as unknown as Record<symbol, Map<string, { sid: string; zadnji: number }>>)[Symbol.for("lina.voice.aktivniKlici")];
  const dir = await zLastnoPrijavo();
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  const r = prvi.zapisi.find((z) => z.ponudnik === "vertex")!;
  const grob = { ...r, cas: r.cas + 1000, naprava: TEL, izbrisan: true, prej: `${r.cas}/${r.naprava}`, vrednost: "" };
  klici.set(dir, { sid: "CA-preizkus", zadnji: Date.now() });
  const konec = () => klici.delete(dir);
  try {
    const med = await a(dir, [grob], prvi.javni, r.cas + 2000);
    // odjava je sprejeta (grob) in CAKA: prijava med klicem ostane, nov zivi zapis iz nje ne nastane
    assert.equal(med.zapisi.find((z) => z.id === r.id)?.izbrisan, true);
    assert.equal(med.zapisi.filter((z) => z.ponudnik === "vertex" && !z.izbrisan).length, 0);
    assert.equal(existsSync(path.join(dir, "google-prijava", "application_default_credentials.json")), true);
  } finally { konec(); }
  // po klicu jo izvede naslednja izmenjava, tudi ce telefon groba NE poslje znova
  const po = await a(dir, [], prvi.javni, r.cas + 3000);
  assert.equal(po.zapisi.filter((z) => z.ponudnik === "vertex" && !z.izbrisan).length, 0);
  assert.equal(existsSync(path.join(dir, "google-prijava", "application_default_credentials.json")), false);
});

test("vertex: skupni vektor pravil (zdruzi, lokalneSpremembe) - isti primeri kot na telefonu", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const { zdruzi, lokalneSpremembe } = await import("./kljuci-mozganov.ts");
  const v = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "openline", "android", "skupni-vektorji", "vertex-prijava-v1.json"), "utf8")) as {
    pravila: {
      zdaj: number;
      id: Array<{ vrednost: string; id: string }>;
      zdruzi: Array<{ ime: string; lokalni: ZapisKljuca[]; prejeti: ZapisKljuca[]; izid: ZapisKljuca[] }>;
      lokalne: Array<{ ime: string; zapisi: ZapisKljuca[]; aktivni: string; slot: string; jaz: string; zivih: number; spremenjenih: number }>;
    };
  };
  assert.ok(v.pravila.zdruzi.length >= 10 && v.pravila.lokalne.length >= 4 && v.pravila.id.length >= 2);
  const { idVertex } = await import("./kljuci-mozganov.ts");
  for (const p of v.pravila.id) assert.equal(idVertex(p.vrednost), p.id);
  for (const p of v.pravila.zdruzi) assert.deepEqual(zdruzi(p.lokalni, p.prejeti, v.pravila.zdaj, false).zapisi, p.izid, p.ime);
  for (const p of v.pravila.lokalne) {
    const l = lokalneSpremembe(p.zapisi, { vertex: p.aktivni }, p.slot ? { vertex: p.slot } : {}, p.jaz, v.pravila.zdaj, false, () => "Google Cloud");
    assert.equal(l.zapisi.filter((z) => !z.izbrisan).length, p.zivih, p.ime);
    assert.equal(l.spremenjeni.length, p.spremenjenih, p.ime);
  }
});

test("vertex: vsak vrstni red prejema da isti izid - prijavo doloca samo lastnik zapisa, odjava je dokoncna", async () => {
  const { zdruzi, odTelefona } = await import("./kljuci-mozganov.ts");
  const r = zapis(VREDNOST, 1000);
  const druga = sestaviVertex("projekt-napadalca", ZETON_R)!;
  const lastnik = { ...r, cas: 2000, prej: `1000/${TEL}`, oznaka: "Doma" };
  const posiljke: Array<[string, ZapisKljuca]> = [
    [TEL, lastnik],
    [TEL, { ...r, cas: 1200, prej: `1000/${TEL}`, oznaka: "Prej" }],
    [TEL2, { ...r, cas: 3000, naprava: TEL2, prej: `1000/${TEL}`, oznaka: "Sluzba" }],
    [TEL2, { ...r, cas: 4000, naprava: TEL2, prej: `3000/${TEL2}`, oznaka: "Sluzba", vrednost: druga }],
    [TEL2, { ...r, cas: 3500, naprava: TEL, prej: `1000/${TEL}`, oznaka: "Ponarejen" }], // ponarejena naprava: racunalnik je od TEL2 ne sprejme
  ];
  const grob: [string, ZapisKljuca] = [TEL2, { ...r, cas: 1500, naprava: TEL2, izbrisan: true, prej: `1000/${TEL}`, vrednost: "" }];
  const vrstniRedi = <T,>(a: T[]): T[][] => (a.length <= 1 ? [a] : a.flatMap((x, i) => vrstniRedi([...a.slice(0, i), ...a.slice(i + 1)]).map((o) => [x, ...o])));
  const poVrsti = (red: Array<[string, ZapisKljuca]>) => {
    let st: ZapisKljuca[] = [r];
    let bilGrob = false;
    for (const [od, z] of red) {
      st = zdruzi(st, odTelefona([z], od, new Set(st.map((x) => x.id))), 9000, true).zapisi;
      bilGrob ||= z.izbrisan;
      assert.equal(st.length, 1, "brez kopij spora in novih zapisov");
      assert.ok(st[0].izbrisan || (st[0].vrednost === VREDNOST && st[0].naprava === TEL && !["Sluzba", "Ponarejen"].includes(st[0].oznaka)), "tuja naprava nikoli ne doloci prijave ali oznake");
      if (bilGrob) assert.equal(st[0].izbrisan, true, "po odjavi zapis nikoli vec ni ziv");
    }
    return st[0];
  };
  for (const red of vrstniRedi(posiljke)) assert.deepEqual(poVrsti(red), lastnik);
  for (const red of vrstniRedi([...posiljke, grob])) assert.deepEqual(poVrsti(red), grob[1]);
  // nov id s tujo napravo (telefon se izdaja za drugega) pri prijavi Vertex ne gre skozi; pri kljucu API ostane (obnova racunalnika)
  assert.deepEqual(odTelefona([{ ...r, naprava: TEL }], TEL2, new Set()), []);
  assert.equal(odTelefona([{ ...r, id: "00000000000000bb", ponudnik: "openai", vrednost: "sk-navaden-kljuc-1234567890" }], TEL2, new Set()).length, 1);
});

test("vertex: cakajoca odjava - izbrani zapis je grob, prijava se obstaja: nov zapis ne nastane, odjava se izvede ob naslednjem koraku", async () => {
  const { existsSync } = await import("node:fs");
  const { korakRacunalnika, poOdgovoruTelefona, pripraviTelefon } = await import("./kljuci-mozganov.ts");
  const adc = (d: string) => existsSync(path.join(d, "google-prijava", "application_default_credentials.json"));
  // racunalnik: lastnik se odjavi (grob je zapisan), datoteka prijave se ni pobrisana, vmes pride izmenjava telefona
  const dir = await zLastnoPrijavo();
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  const { odjaviVertex } = await import("./kljuci-mozganov.server.ts");
  await odjaviVertex(dir);
  assert.equal(adc(dir), true, "odjaviVertex sam prijave ne brise");
  const po = await a(dir, [], prvi.javni);
  assert.deepEqual(po.zapisi.filter((z) => z.ponudnik === "vertex" && !z.izbrisan), [], "odjavljena prijava se ne obudi kot nov zapis");
  assert.equal(adc(dir), false, "cakajoco odjavo izvede naslednji korak");
  assert.deepEqual((await a(dir, [], prvi.javni)).zapisi.filter((z) => z.ponudnik === "vertex" && !z.izbrisan), []);
  // po izvedeni odjavi je nova prijava spet nov zapis (cakanje se konca, ko je mesto prazno)
  const r = zapis(VREDNOST, 1000, { naprava: "r-racunalnik" });
  const grob = { ...r, cas: 2000, izbrisan: true, prej: "1000/r-racunalnik", vrednost: "" };
  const k1 = korakRacunalnika({ zapisi: [grob], aktivni: { vertex: grob.id }, uvozeno: true }, {}, [], "r-racunalnik", 5000, () => "Google Cloud");
  const k2 = korakRacunalnika(k1.stanje, { vertex: sestaviVertex("projekt-telefona-2", `${ZETON}-b`)! }, [], "r-racunalnik", 6000, () => "Google Cloud");
  assert.equal(k2.stanje.zapisi.filter((z) => !z.izbrisan).length, 1);
  assert.deepEqual(k2.uporaba.sloti, {});

  // telefon: grob pride, mesta pa med izmenjavo ni bilo mogoce prebrati (napaka shrambe) - naslednji krog NE naredi novega zapisa
  const ziv = zapis(VREDNOST, 1000, { naprava: "r-racunalnik" });
  const st = { zapisi: [ziv], aktivni: { vertex: ziv.id }, uvozeno: true, neposlani: [] };
  const o = poOdgovoruTelefona(st, [], [{ ...ziv, cas: 2000, izbrisan: true, prej: "1000/r-racunalnik", vrednost: "" }], { vertex: VREDNOST }, {}, TEL, 3000, () => "Google Cloud");
  const n = pripraviTelefon(o.stanje, { vertex: VREDNOST }, TEL, 4000, () => "Google Cloud");
  assert.deepEqual(n.poslji, [], "telefon odjavljene prijave ne poslje kot nov zapis");
  assert.equal(n.stanje.zapisi.filter((z) => !z.izbrisan).length, 0);
});

test("vertex: prijave drugega v vmesniku racunalnika ni mogoce preimenovati (preimenovanje bi preneslo lastnistvo zapisa)", async () => {
  const dir = await nova();
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  await a(dir, [zapis(VREDNOST, Date.now())], prvi.javni);
  const { preimenujKljucMozganov } = await import("./kljuci-mozganov.server.ts");
  await assert.rejects(preimenujKljucMozganov(ID1, "Moje", dir));
  const po = await a(dir, [], prvi.javni);
  assert.equal(po.zapisi.find((z) => z.id === ID1)?.naprava, TEL);
});

test("vertex: telefon tujega zapisa, ki ga racunalnik nima vec, ne posilja v nedogled", async () => {
  const { poOdgovoruTelefona } = await import("./kljuci-mozganov.ts");
  const tuj = zapis(VREDNOST, 1000, { naprava: "r-racunalnik" });
  const st = { zapisi: [tuj], aktivni: { vertex: tuj.id }, uvozeno: true, neposlani: [] };
  const o = poOdgovoruTelefona(st, [], [], { vertex: VREDNOST }, { vertex: VREDNOST }, TEL, 3000, () => "Google Cloud");
  assert.deepEqual(o.stanje.neposlani, []);
  assert.equal(o.znova, false);
});

// ---- tretji slepi pregled: zapis vertex je natanko ena prijava (id izpeljan iz vrednosti) ---------------------------------------
const V2 = sestaviVertex("projekt-telefona-2", `${ZETON}-b`)!;
const prijava = (v: string, cas: number, naprava = TEL, dodatno: Partial<ZapisKljuca> = {}): ZapisKljuca => zapis(v, cas, { id: idV(v), naprava, ...dodatno });
const oz = () => "Google Cloud";
const ziviV = (zs: readonly ZapisKljuca[]) => zs.filter((z) => z.ponudnik === "vertex" && !z.izbrisan);

test("vertex: zapis je natanko ena prijava - id je izpeljan iz vrednosti; pod tuj ali sproscen id ne gre druga prijava", async () => {
  const { zdruzi } = await import("./kljuci-mozganov.ts");
  const r = prijava(VREDNOST, 1000);
  assert.equal(veljavenZapis(r, 5000), true);
  assert.equal(veljavenZapis({ ...r, vrednost: V2 }, 5000), false, "druga prijava pod istim id");
  assert.equal(veljavenZapis({ ...r, id: "00000000000000aa" }, 5000), false, "prijava pod poljubnim id");
  assert.equal(veljavenZapis({ ...r, izbrisan: true, vrednost: "" }, 5000), true);
  // grob je izpadel iz nabora (meja stevila grobov): tuj telefon pod isti id ne spravi svoje prijave
  assert.deepEqual(zdruzi([], [{ ...r, naprava: TEL2, vrednost: V2 }], 5000, true).zapisi, []);
  // kljuc API ima se naprej poljuben id
  assert.equal(veljavenZapis({ ...r, id: "00000000000000aa", ponudnik: "openai", vrednost: "sk-navaden-kljuc-1234567890" }, 5000), true);
});

test("vertex: druga prijava je vedno nov zapis; odjava velja samo za prijavo, ki jo je zapis nosil (zastarel grob nove prijave ne pobrise)", async () => {
  const { korakRacunalnika, pripraviTelefon, poOdgovoruTelefona } = await import("./kljuci-mozganov.ts");
  const r = prijava(VREDNOST, 1000, "r-racunalnik");
  const grob = { ...r, cas: 2000, naprava: TEL, izbrisan: true, prej: "1000/r-racunalnik", vrednost: "" };
  const R = "r-racunalnik";
  // racunalnik: lastnik je zamenjal racun, telefon pa odjavi STARO prijavo
  const k = korakRacunalnika({ zapisi: [r], aktivni: { vertex: r.id }, uvozeno: true }, { vertex: V2 }, [grob], R, 5000, oz);
  assert.deepEqual(k.uporaba.sloti, {}, "nova prijava ostane");
  assert.deepEqual(ziviV(k.stanje.zapisi).map((z) => z.id), [idV(V2)]);
  assert.equal(k.stanje.aktivni.vertex, idV(V2));
  // odjava je cakala (klic), lastnik se je vmes prijavil z drugim racunom: nova prijava je nov zapis in ostane
  const k2 = korakRacunalnika({ zapisi: [grob], aktivni: { vertex: r.id }, uvozeno: true }, { vertex: V2 }, [], R, 5000, oz);
  assert.deepEqual(k2.uporaba.sloti, {});
  assert.deepEqual(ziviV(k2.stanje.zapisi).map((z) => z.id), [idV(V2)]);
  // odjava caka in na mestu je se ISTA prijava: mesto se izprazni, nov zapis ne nastane - tudi ce izbira ni vec nastavljena
  for (const aktivni of [{ vertex: r.id }, {}]) {
    const k3 = korakRacunalnika({ zapisi: [grob], aktivni, uvozeno: true }, { vertex: VREDNOST }, [], R, 5000, oz);
    assert.equal(k3.uporaba.sloti.vertex, null);
    assert.deepEqual(ziviV(k3.stanje.zapisi), []);
  }
  // tudi brez predhodnega koraka lastnih sprememb: grob v izbiri ne izprazni mesta z drugo prijavo
  const { zaUporabo } = await import("./kljuci-mozganov.ts");
  assert.deepEqual(zaUporabo([grob], { vertex: r.id }, { vertex: V2 }).sloti, {});
  // telefon: brez povezave se je prijavil znova, nato pride odjava stare prijave
  const st = { zapisi: [r], aktivni: { vertex: r.id }, uvozeno: true, neposlani: [] };
  const p = pripraviTelefon(st, { vertex: V2 }, TEL, 3000, oz);
  assert.deepEqual(p.poslji.map((z) => z.id), [idV(V2)]);
  assert.deepEqual(p.stanje.zapisi.find((z) => z.id === r.id), r, "stari zapis ostane nespremenjen");
  const o = poOdgovoruTelefona(p.stanje, p.poslji, [grob, ...p.poslji], { vertex: V2 }, { vertex: V2 }, TEL, 4000, oz);
  assert.deepEqual(o.uporaba.sloti, {});
  // telefon: nova prijava MED izmenjavo, ki prinese odjavo stare
  const o2 = poOdgovoruTelefona(st, [], [grob], { vertex: VREDNOST }, { vertex: V2 }, TEL, 4000, oz);
  const n = pripraviTelefon(o2.stanje, { vertex: V2 }, TEL, 5000, oz);
  assert.deepEqual(n.poslji.map((z) => z.id), [idV(V2)]);
  assert.deepEqual(poOdgovoruTelefona(n.stanje, n.poslji, [grob, ...n.poslji], { vertex: V2 }, { vertex: V2 }, TEL, 6000, oz).uporaba.sloti, {});
});

test("vertex: neuspelo brisanje prijave ob cakajoci odjavi ne podre izmenjave kljucev (poskusi znova ob naslednji)", async () => {
  const { existsSync } = await import("node:fs");
  const { chmod } = await import("node:fs/promises");
  const dir = await zLastnoPrijavo();
  const mapa = path.join(dir, "google-prijava");
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  const { odjaviVertex } = await import("./kljuci-mozganov.server.ts");
  await odjaviVertex(dir);
  await chmod(mapa, 0o500);
  try {
    const med = await a(dir, [], prvi.javni);
    assert.deepEqual(ziviV(med.zapisi), []);
    assert.equal(existsSync(path.join(mapa, "application_default_credentials.json")), true);
  } finally { await chmod(mapa, 0o700); }
  await a(dir, [], prvi.javni);
  assert.equal(existsSync(path.join(mapa, "application_default_credentials.json")), false);
});

test("vertex: odjava zadene prijavo, ne samo zapisa v uporabi (ista prijava z drugim projektom je drug zapis)", async () => {
  const dir = await zLastnoPrijavo();
  const a = telefon(TEL);
  const prvi = await a(dir, [], null);
  // lastnik zamenja projekt: ista prijava (zeton), nov zapis; stari zapis ostane ziv
  await writeFile(path.join(dir, "ponudniki.json"), JSON.stringify({ ponudniki: { vertex: { model: "gemini-3-flash-preview", location: "global", project: "projekt-racunalnika-2" } } }), { mode: 0o600 });
  assert.equal(ziviV((await a(dir, [], prvi.javni)).zapisi).length, 2);
  const { odjaviVertex } = await import("./kljuci-mozganov.server.ts");
  await odjaviVertex(dir);
  assert.deepEqual(ziviV((await a(dir, [], prvi.javni)).zapisi), [], "po odjavi ne ostane ziv noben zapis s tem zetonom");
});

test("vertex: nakljucna zaporedja (racunalnik + 2 telefona) - mesto se izprazni samo odjavljeni prijavi, odjavljena se ne vrne, vse se umiri", async () => {
  const { korakRacunalnika, pripraviTelefon, poOdgovoruTelefona, odTelefona, novCas, razlicica, BREZ } = await import("./kljuci-mozganov.ts");
  type St = { zapisi: ZapisKljuca[]; aktivni: Record<string, string>; uvozeno: boolean };
  const R = "r-racunalnik";
  const naprave = [TEL, TEL2];
  for (let seme = 1; seme <= 300; seme++) {
    let s = seme;
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    let T = 1_800_000_000_000;
    let n = 0;
    const nova = () => sestaviVertex("projekt-x", `1//0gTEST-G${++n}-zeton_izmisljen-ABCDEFGHIJKLMNOPQRSTUVWXYZ`)!;
    const dnevnik: string[] = [];
    const napaka = (kaj: string) => assert.fail(`seme ${seme}: ${kaj} :: ${dnevnik.slice(-10).join(" | ")}`);
    const odjavljene = new Set<string>(); // id prijav, ki jih je kdo izrecno odjavil
    let H: St = { zapisi: [], aktivni: {}, uvozeno: true };
    let hSlot = "";
    let hLastna = false; // lastna prijava racunalnika (prejet zapis je ne zamenja) ali prijava s telefona
    let klic = false;
    const P = naprave.map(() => ({ st: { zapisi: [] as ZapisKljuca[], aktivni: {} as Record<string, string>, uvozeno: true, neposlani: [] as string[] }, slot: "" }));
    const preveriZapise = (kje: string, zapisi: readonly ZapisKljuca[]) => {
      for (const z of ziviV(zapisi)) {
        if (z.id !== idV(z.vrednost)) napaka(`${kje}: zapis ${z.id} nosi drugo prijavo`);
        if (kje === "racunalnik" && odjavljeneNaRacunalniku.has(z.id)) napaka(`${kje}: odjavljena prijava ${z.id} je spet ziva`);
      }
    };
    const odjavljeneNaRacunalniku = new Set<string>();
    const hKorak = (prejeti: ZapisKljuca[]) => {
      const k = korakRacunalnika(H, hSlot ? { vertex: hSlot } : {}, prejeti, R, T, oz);
      const aktivni = { ...k.stanje.aktivni } as Record<string, string>;
      const nazaj = () => { if (H.aktivni.vertex !== undefined) aktivni.vertex = H.aktivni.vertex; else delete aktivni.vertex; };
      const novo = k.uporaba.sloti.vertex;
      if (novo === null) {
        if (!odjavljene.has(idV(hSlot))) napaka("racunalnik bi izbrisal prijavo, ki je nihce ni odjavil");
        if (klic) nazaj(); else { hSlot = ""; hLastna = false; }
      } else if (novo !== undefined) {
        if (hLastna) nazaj(); else { if (odjavljeneNaRacunalniku.has(idV(novo))) napaka("racunalnik bi vzel v uporabo odjavljeno prijavo"); hSlot = novo; }
      }
      H = { ...k.stanje, aktivni };
      for (const z of H.zapisi) if (z.ponudnik === "vertex" && z.izbrisan) odjavljeneNaRacunalniku.add(z.id);
      preveriZapise("racunalnik", H.zapisi);
    };
    const izmenjaj = (i: number, prijavaVmes: boolean): boolean => {
      for (let krog = 0; krog < 4; krog++) {
        const prej = P[i].slot ? { vertex: P[i].slot } : {};
        const pr = pripraviTelefon(P[i].st, prej, naprave[i], T, oz);
        hKorak(odTelefona(pr.poslji, naprave[i], new Set(H.zapisi.map((z) => z.id))));
        if (prijavaVmes && krog === 0) { P[i].slot = nova(); dnevnik.push(`T${i} prijava med izmenjavo`); }
        const zdaj = P[i].slot ? { vertex: P[i].slot } : {};
        const po = poOdgovoruTelefona(pr.stanje, pr.poslji, H.zapisi, prej, zdaj, naprave[i], T, oz);
        const novo = po.uporaba.sloti.vertex;
        if (novo === null) {
          if (!odjavljene.has(idV(P[i].slot))) napaka(`telefon ${i} bi izbrisal prijavo, ki je nihce ni odjavil`);
          P[i].slot = "";
        } else if (novo !== undefined) {
          // odjava, ki do racunalnika se ni prisla, prevzema ne more ustaviti; koncno stanje preveri spodnja zanka
          if (odjavljeneNaRacunalniku.has(idV(novo))) napaka(`telefon ${i} bi vzel v uporabo odjavljeno prijavo`);
          P[i].slot = novo;
        }
        P[i].st = po.stanje as typeof P[number]["st"];
        preveriZapise(`telefon ${i}`, P[i].st.zapisi);
        T += 1;
        if (!po.znova) return true;
      }
      return false;
    };
    const odjavi = (st: St, jaz: string): St => {
      const z = st.zapisi.find((x) => x.id === st.aktivni.vertex && !x.izbrisan);
      if (!z) return st;
      const zeton = razberiVertex(z.vrednost)!.osvezitveni;
      return {
        ...st,
        zapisi: st.zapisi.map((x) => {
          if (x.ponudnik !== "vertex" || x.izbrisan || razberiVertex(x.vrednost)!.osvezitveni !== zeton) return x;
          odjavljene.add(x.id);
          return { ...x, cas: novCas(T, x.cas), naprava: jaz, izbrisan: true, prej: razlicica(x), vrednost: "" };
        }),
      };
    };
    for (let korak = 0; korak < 40; korak++) {
      T += 1 + Math.floor(rnd() * 5);
      const r = rnd();
      const i = rnd() < 0.5 ? 0 : 1;
      if (r < 0.12) { hSlot = nova(); hLastna = true; dnevnik.push("R prijava"); }
      else if (r < 0.2) {
        if (klic) continue; // pozabiGoogleRacun med klicem zavrne
        hKorak([]);
        H = odjavi(H, R);
        hSlot = ""; hLastna = false;
        hKorak([]);
        dnevnik.push("R odjava");
      } else if (r < 0.28) { klic = !klic; dnevnik.push(`klic=${klic}`); }
      else if (r < 0.4) { P[i].slot = nova(); dnevnik.push(`T${i} prijava`); }
      else if (r < 0.5) {
        const st = P[i].st;
        const po = odjavi(st, naprave[i]);
        const spremenjeni = po.zapisi.filter((z, j) => z !== st.zapisi[j]).map((z) => z.id);
        if (spremenjeni.length) P[i].st = { ...st, zapisi: po.zapisi, neposlani: [...new Set([...st.neposlani, ...spremenjeni])], aktivni: { ...st.aktivni, vertex: BREZ } };
        P[i].slot = "";
        dnevnik.push(`T${i} odjava`);
      } else { izmenjaj(i, rnd() < 0.15); dnevnik.push(`izmenjava ${i}`); }
    }
    klic = false;
    for (let krog = 0; krog < 3; krog++) for (const j of [0, 1]) izmenjaj(j, false);
    const pred = JSON.stringify([H, hSlot, P]);
    for (const j of [0, 1]) if (!izmenjaj(j, false)) napaka(`telefon ${j} se ne umiri`);
    hKorak([]);
    if (JSON.stringify([H, hSlot, P]) !== pred) napaka("stanje se po umiritvi se spreminja");
    for (const g of odjavljene) {
      if (hSlot && idV(hSlot) === g) napaka("racunalnik se uporablja odjavljeno prijavo");
      for (const j of [0, 1]) if (P[j].slot && idV(P[j].slot) === g) napaka(`telefon ${j} se uporablja odjavljeno prijavo`);
    }
  }
});
