/**
 * Lastnik 27. 12. 2026 (»Mozgani bi se morali preko samsunga sinhronizirati«): racunalnik brez lastne prijave dela s prijavo Vertex,
 * prejeto s telefona. Brez omrezja: izdajatelj zetonov je lazni, privzeti ADC kaze na datoteko, ki je ni. Zetoni in projekti so izmisljeni.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { nastaviIzdajateljaZaPreizkus, pozabiZeton, vertexAccessToken, zetonJeShranjen } from "./adc.server.ts";
import { setupOwner } from "./auth.server.ts";
import { DATOTEKA_GOOGLE_NE_UPORABLJAM, nastaviGoogleNeUporabljam } from "./google-ne-uporabljam.server.ts";
import { ADC_MANJKA, googleTezava, jeNapakaPrijave, PRIJAVA_TELEFONA_POTEKLA, zabeleziZdravjePrijave, zdravjePrijave } from "./google-prijava-stanje.ts";
import { stanjeGoogleRacuna } from "./google-racun.server.ts";
import { zetonUporabnika } from "./google-trajna-prijava.server.ts";
import { activeBrain, prejetaPrijavaVertex, readBrain } from "./keys.server.ts";
import { javniKljucPara, kljucPara, noviParKljucev, sestaviVertex, zaZico, type ZapisKljuca } from "./kljuci-mozganov.ts";
import { izmenjajKljuce } from "./kljuci-mozganov.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-vertex-prejeta-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
// privzeti ADC (prijava drugih orodij) v preizkusu ne obstaja: knjiznica ne bere uporabnikove mape gcloud in ne gre v omrezje
process.env.GOOGLE_APPLICATION_CREDENTIALS = path.join(KOREN, "ni-datoteke.json");
const staro = process.env.LINA_DATA;

const TEL = "n-0123456789abcdef";
const ZETON = "1//0gTESTosvezitveni-zeton_izmisljen-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const ODJEMALEC = { id: "123456789012-abcdefghijklmnopqrstuvwx.apps.googleusercontent.com", skrivnost: "GOCSPX-izmisljena_skrivnost1" };
const TELEFON_ODJEMALEC = "292650165087-vqd78tu81h2o55i9vfa3uobs64m58hv4.apps.googleusercontent.com";
const VREDNOST = sestaviVertex("projekt-telefona-1", ZETON)!;
const idV = (v: string) => createHash("sha256").update(`lina-vertex-id-v1|${v}`, "utf8").digest("hex").slice(0, 16);
const zapis = (vrednost: string, cas: number, dodatno: Partial<ZapisKljuca> = {}): ZapisKljuca =>
  ({ id: vrednost ? idV(vrednost) : "00000000000000aa", ponudnik: "vertex", oznaka: "Google Cloud", cas, naprava: TEL, izbrisan: false, prej: "", vrednost, ...dodatno });

let klici: string[] = [];
let odgovor: { status: number; telo: unknown } = { status: 200, telo: { access_token: "ya29.izmisljen-dostopni", expires_in: 3600 } };
let lastnik = "";

beforeEach(() => {
  klici = [];
  odgovor = { status: 200, telo: { access_token: "ya29.izmisljen-dostopni", expires_in: 3600 } };
  nastaviIzdajateljaZaPreizkus(async (telo) => {
    klici.push(telo);
    return odgovor;
  });
  pozabiZeton();
  zabeleziZdravjePrijave("neznano");
});
afterEach(() => {
  nastaviIzdajateljaZaPreizkus(null);
  pozabiZeton();
  if (staro === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staro;
});

/** Racunalnik brez lastne prijave; [izbira] = ponudnik za klice, ki ga je izbral lastnik. Vrne telefon, ki zna poslati zapise. */
async function racunalnik(izbira: "vertex" | "grok" = "vertex") {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  lastnik = await setupOwner("geslo-test-1234", dir);
  await writeFile(path.join(dir, "kljuci.json"), JSON.stringify({ provider: izbira, model: "m", ...(izbira === "vertex" ? { project: "projekt-racunalnika", location: "global" } : {}) }), { mode: 0o600 });
  const par = noviParKljucev();
  let javniR: string | null = null;
  const poslji = async (zapisi: ZapisKljuca[], zdaj = Date.now()) => {
    const k = javniR ? kljucPara(par.zasebni, javniKljucPara(javniR)!, TEL) : null;
    const odg = await izmenjajKljuce(TEL, par.javni, k ? zapisi.map((z) => zaZico(z, k, "telefon-racunalnik")) : [], new Set([TEL]), dir, { zdaj: () => zdaj });
    javniR = odg.javni;
  };
  await poslji([]);
  return { dir, poslji };
}

/** Vse datoteke mape podatkov, rekurzivno, kot besedilo. */
function vseDatoteke(dir: string): Array<{ pot: string; vsebina: string }> {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const pot = path.join(dir, e.name);
    return e.isDirectory() ? vseDatoteke(pot) : [{ pot, vsebina: readFileSync(pot, "latin1") }];
  });
}

test("brez lastne prijave + prejeta in Vertex izbran: zeton pride iz prejete prijave, zdravje je »deluje«, kartica napake ne sveti", async () => {
  const { dir, poslji } = await racunalnik();
  await poslji([zapis(VREDNOST, Date.now())]);
  assert.equal(await vertexAccessToken(), "ya29.izmisljen-dostopni");
  assert.equal(klici.length, 1);
  const telo = new URLSearchParams(klici[0]);
  // prijava, narejena na telefonu, nima odjemalca v zapisu: velja javni odjemalec Line na telefonu, brez skrivnosti
  assert.deepEqual(Object.fromEntries(telo), { client_id: TELEFON_ODJEMALEC, refresh_token: ZETON, grant_type: "refresh_token" });
  assert.equal(zdravjePrijave(), "deluje");
  const s = await stanjeGoogleRacuna(lastnik, dir);
  assert.equal(s.prejeta, true);
  assert.equal(s.zdravje, "deluje");
  assert.equal(googleTezava(s), false);
  // projekt iz zapisa (zeton in projekt sta prisla skupaj), kljuci.json ostane nedotaknjen
  assert.equal((await activeBrain(dir))?.project, "projekt-telefona-1");
  assert.match(readFileSync(path.join(dir, "kljuci.json"), "utf8"), /projekt-racunalnika/);
});

test("prijava z racunalnika (zapis z odjemalcem): osvezitev poslje njegov odjemalec in skrivnost", async () => {
  const { poslji } = await racunalnik();
  await poslji([zapis(sestaviVertex("projekt-telefona-1", ZETON, ODJEMALEC)!, Date.now())]);
  await vertexAccessToken();
  assert.deepEqual(Object.fromEntries(new URLSearchParams(klici[0])), { client_id: ODJEMALEC.id, refresh_token: ZETON, grant_type: "refresh_token", client_secret: ODJEMALEC.skrivnost });
});

test("lastna prijava racunalnika ima prednost: prejeta se ne uporabi in projekt ostane lokalni", async () => {
  const { dir, poslji } = await racunalnik();
  await poslji([zapis(VREDNOST, Date.now())]);
  assert.notEqual(await prejetaPrijavaVertex(dir), null);
  await mkdir(path.join(dir, "google-prijava"), { recursive: true });
  await writeFile(path.join(dir, "google-prijava", "application_default_credentials.json"), JSON.stringify({ type: "authorized_user", client_id: ODJEMALEC.id, client_secret: ODJEMALEC.skrivnost, refresh_token: "1//lastni-zeton-racunalnika-izmisljen-0123456789" }), { mode: 0o600 });
  assert.equal(await prejetaPrijavaVertex(dir), null);
  assert.equal((await activeBrain(dir))?.project, "projekt-racunalnika");
});

test("nepotrjena se ne uporabi: lastnik na tem racunalniku ni izbral Vertexa -> prejete prijave Lina ne vzame", async () => {
  const { dir, poslji } = await racunalnik("grok");
  await poslji([zapis(VREDNOST, Date.now())]);
  assert.equal(await prejetaPrijavaVertex(dir), null);
  await assert.rejects(vertexAccessToken());
  assert.equal(klici.length, 0, "izdajatelj ne sme dobiti zetona telefona");
  assert.equal((await stanjeGoogleRacuna(lastnik, dir)).prejeta, false);
});

test("zastavica »Googla ne uporabljam«: prejeta se ne uporabi in kartica napake ne sveti, tudi ko je zdravje »potekla«", async () => {
  const { dir, poslji } = await racunalnik();
  await poslji([zapis(VREDNOST, Date.now())]);
  await writeFile(path.join(dir, DATOTEKA_GOOGLE_NE_UPORABLJAM), JSON.stringify({ ne: true }));
  assert.equal(await prejetaPrijavaVertex(dir), null);
  await assert.rejects(vertexAccessToken());
  assert.equal(klici.length, 0);
  zabeleziZdravjePrijave("potekla");
  const s = await stanjeGoogleRacuna(lastnik, dir);
  assert.equal(s.neUporabljam, true);
  assert.equal(googleTezava(s), false, "odlocitev lastnika 14. 12. 2026: to ni napaka");
  assert.equal(googleTezava({ ...s, neUporabljam: false }), true);
  // lastnik zastavico izklopi: prejeta prijava velja brez drugega koraka
  await writeFile(path.join(dir, DATOTEKA_GOOGLE_NE_UPORABLJAM), JSON.stringify({ ne: false }));
  zabeleziZdravjePrijave("neznano");
  assert.equal(await vertexAccessToken(), "ya29.izmisljen-dostopni");
});

test("prejeta prijava je samo za klice Vertex: trajne prijave (racun storitve, kljuci) Lina z zetonom telefona ne ureja", async () => {
  const { dir, poslji } = await racunalnik();
  await poslji([zapis(VREDNOST, Date.now())]);
  await assert.rejects(zetonUporabnika(dir), { message: ADC_MANJKA });
  assert.equal(klici.length, 0);
});

test("prikaz in preverba kazeta projekt, ki ga klici res uporabijo", async () => {
  const { dir, poslji } = await racunalnik();
  await poslji([zapis(VREDNOST, Date.now())]);
  assert.equal((await readBrain(lastnik, dir)).projekt, "projekt-telefona-1");
});

test("vklop zastavice »Googla ne uporabljam« pozabi zeton prejete prijave (odlocitvi se ne tepeta: zastavica zmaga takoj)", async () => {
  const { dir, poslji } = await racunalnik();
  await poslji([zapis(VREDNOST, Date.now())]);
  await vertexAccessToken();
  assert.equal(zetonJeShranjen(), true);
  await nastaviGoogleNeUporabljam(true, lastnik, dir);
  assert.equal(zetonJeShranjen(), false);
  assert.equal(await prejetaPrijavaVertex(dir), null);
});

test("odjava na telefonu (grob): racunalnik prejeto prijavo takoj neha uporabljati, zeton v pomnilniku je pozabljen", async () => {
  const { dir, poslji } = await racunalnik();
  const t0 = Date.now();
  await poslji([zapis(VREDNOST, t0)]);
  await vertexAccessToken();
  assert.equal(zetonJeShranjen(), true);
  await poslji([zapis("", t0 + 2, { id: idV(VREDNOST), izbrisan: true, prej: `${t0}/${TEL}` })], t0 + 3);
  assert.equal(zetonJeShranjen(), false, "zeton odjavljene prijave ne sme ostati v pomnilniku");
  assert.equal(await prejetaPrijavaVertex(dir), null);
  klici = [];
  await assert.rejects(vertexAccessToken());
  assert.equal(klici.length, 0);
});

test("Google prejeto prijavo zavrne (invalid_grant): sporocilo pove, da je potekla prijava S TELEFONA, brez ukaza za terminal in brez skrivnosti", async () => {
  const { dir, poslji } = await racunalnik();
  await poslji([zapis(sestaviVertex("projekt-telefona-1", ZETON, ODJEMALEC)!, Date.now())]);
  odgovor = { status: 400, telo: { error: "invalid_grant", error_description: `Token has been expired or revoked. ${ZETON}` } };
  const zajeto: string[] = [];
  const izvirni = { log: console.log, warn: console.warn, error: console.error };
  for (const k of ["log", "warn", "error"] as const) console[k] = (...a: unknown[]) => void zajeto.push(a.map(String).join(" "));
  let napaka: Error;
  try {
    napaka = await vertexAccessToken().then(() => assert.fail("mora pasti"), (e: Error) => e);
  } finally {
    Object.assign(console, izvirni);
  }
  assert.equal(napaka.message, PRIJAVA_TELEFONA_POTEKLA);
  assert.match(napaka.message, /s telefona/);
  assert.match(napaka.message, /Na telefonu/);
  assert.doesNotMatch(napaka.message, /gcloud|terminal|\$ /i);
  assert.equal(jeNapakaPrijave(napaka.message), true, "mozgani poskusijo drug kljuc");
  for (const besedilo of [napaka.message, String(napaka.stack), ...zajeto]) {
    assert.equal(besedilo.includes(ZETON) || besedilo.includes(ODJEMALEC.skrivnost), false);
  }
  assert.equal(zdravjePrijave(), "potekla");
  const s = await stanjeGoogleRacuna(lastnik, dir);
  assert.equal(s.prejeta && s.zdravje === "potekla" && googleTezava(s), true, "vmesnik pokaze besedilo za telefon");
  // zavrnjena prijava ne izprazni mesta in ne naredi groba (odjava povsod je samo izrecna)
  assert.notEqual(await prejetaPrijavaVertex(dir), null);
});

test("druga napaka izdajatelja (ne invalid_grant) ni potekla prijava in ne nosi telesa odgovora", async () => {
  const { poslji } = await racunalnik();
  await poslji([zapis(VREDNOST, Date.now())]);
  odgovor = { status: 500, telo: { error: "internal_failure", error_description: ZETON } };
  const napaka = await vertexAccessToken().then(() => assert.fail("mora pasti"), (e: Error) => e);
  assert.equal(napaka.message, "Prijava Google Cloud ni uspela.");
  assert.equal(zdravjePrijave(), "neznano");
});

test("skrivnost prejete prijave ni v nobeni datoteki v cistem besedilu; datoteka prijave je 0600 in datoteka ADC ne nastane", async () => {
  const { dir, poslji } = await racunalnik();
  await poslji([zapis(sestaviVertex("projekt-telefona-1", ZETON, ODJEMALEC)!, Date.now())]);
  await vertexAccessToken();
  await stanjeGoogleRacuna(lastnik, dir);
  for (const { pot, vsebina } of vseDatoteke(dir)) {
    assert.equal(vsebina.includes(ZETON) || vsebina.includes(ODJEMALEC.skrivnost) || vsebina.includes("ya29.izmisljen-dostopni"), false, pot);
    assert.equal(path.basename(pot) === "application_default_credentials.json", false, "prejeta prijava se ne zapise kot ADC");
  }
  if (process.platform !== "win32") assert.equal(statSync(path.join(dir, "vertex-sinhron.json")).mode & 0o777, 0o600);
});
