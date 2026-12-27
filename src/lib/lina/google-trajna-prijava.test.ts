/**
 * Trajna prijava Google (lastnik 26. 12. 2026): racun storitve lina-vertex v uporabnikovem projektu.
 * Lazni Google v pomnilniku preveri podpis kljuca, vlogo in glavo x-goog-user-project tako kot pravi; brez omrezja, kljuci nastanejo
 * v preizkusu. Kaj na pravem Googlu ni dokazano, pove porocilo naloge. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import { inspect } from "node:util";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-trajna-"));
const PODATKI = path.join(KOREN, "podatki");
const DOM = path.join(KOREN, "dom");
mkdirSync(PODATKI, { recursive: true });
mkdirSync(DOM, { recursive: true });
process.env.HOME = DOM;
process.env.USERPROFILE = DOM;
process.env.APPDATA = path.join(DOM, "AppData");
process.env.LINA_DATA = PODATKI;
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
after(() => rmSync(KOREN, { recursive: true, force: true }));

const PROJEKT = "moj-projekt-12";
const DRUG_PROJEKT = "drug-projekt-34";
const RACUN = `lina-vertex@${PROJEKT}.iam.gserviceaccount.com`;
const VLOGA = "roles/aiplatform.user";
const MAPA = path.join(PODATKI, "google-prijava");
const ADC = path.join(MAPA, "application_default_credentials.json");
const TRAJNA = path.join(MAPA, "lina-service-account.json");
const CAKA = path.join(MAPA, "lina-service-account-caka.json");
/** Ena datoteka na nepreklican kljuc: <projekt>_<id>.json */
const OSTALI = path.join(PODATKI, "google-ostali-kljuci");
/** Imena brez pid in nakljucnega dela. */
const zapisiOstalih = () => readdirSync(OSTALI).map((i) => i.replace(/^neznan-\d+-[0-9a-f]+/, "neznan"));
const PISI_POLITIKO = `POST cloudresourcemanager.googleapis.com/v1/projects/${PROJEKT}:setIamPolicy`;
const RACUNI = `POST iam.googleapis.com/v1/projects/${PROJEKT}/serviceAccounts`;

type Odg = { status: number; json: unknown };
const napaka = (status: number, stanje: string, sporocilo: string, podrobnosti: unknown[] = []): Odg => ({ status, json: { error: { code: status, status: stanje, message: sporocilo, details: podrobnosti } } });
const razlog = (reason: string, metadata: Record<string, string> = {}) => ({ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason, metadata });

function novPar() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return { zasebni: privateKey.export({ type: "pkcs8", format: "pem" }) as string, javni: publicKey.export({ type: "spki", format: "pem" }) as string };
}

class LazniGoogle {
  klici: string[] = [];
  vklopljeni: string[] = [];
  racuni = new Set<string>();
  kljuci = new Map<string, { racun: string; javni: string }>();
  politika: Record<string, unknown> = {
    version: 3,
    etag: "BwX1",
    bindings: [
      { role: "roles/owner", members: ["user:lastnik@primer.si"] },
      { role: VLOGA, members: ["user:sodelavec@primer.si"], condition: { title: "samo podnevi", expression: "request.time.getHours() < 18" } },
    ],
    auditConfigs: [{ service: "allServices", auditLogConfigs: [{ logType: "DATA_READ" }] }],
  };
  /** Toliko preverb vloga se ni uveljavljena (Google: obicajno 2 min, lahko 7 ali vec). */
  zamikVloge = 0;
  izklopljeni = new Set<string>();
  uporabnikPotekel = false;
  brezOmrezja = false;
  /** Vsiljena napaka za klic, katerega opis se zacne z nizom. */
  vsili: { zacetek: string; odg: Odg; krat: number }[] = [];
  medPreverbo: (() => void) | null = null;
  /** Odgovor Vertex na uporabnikov zeton in zetoni, s katerimi je bil klican. */
  uporabnikovVertex: unknown = { candidates: [{ content: { parts: [{ text: "Pozdravljeni." }] }, finishReason: "STOP" }] };
  zetoniVertex: string[] = [];
  /** Zahteva za zeton obvisi, dokler je Google ne izpusti. */
  zetonCaka: Promise<void> | null = null;
  /** Zahteve za zeton uporabnika (osvezitve). */
  osvezitev = 0;
  /** Pravice racuna storitve prek skupine, mape ali organizacije: v politiki projekta jih ni. */
  prekSkupine: string[] = [];

  fetch = async (vhod: unknown, init: { method?: string; headers?: unknown; body?: unknown } = {}): Promise<Response> => {
    if (this.brezOmrezja) throw new TypeError("fetch failed");
    const url = new URL(typeof vhod === "string" ? vhod : vhod instanceof URL ? vhod.href : (vhod as { url: string }).url);
    if (url.host === "oauth2.googleapis.com") await this.zetonCaka;
    const glave = new Headers(init.headers as HeadersInit);
    const telo = init.body === undefined || init.body === null ? "" : String(init.body);
    const { status, json } = this.odgovori(init.method ?? "GET", url, glave, telo);
    return new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
  };

  private odgovori(metoda: string, url: URL, glave: Headers, telo: string): Odg {
    if (url.href === "https://oauth2.googleapis.com/token") return this.zeton(new URLSearchParams(telo));
    const opis = `${metoda} ${url.host}${url.pathname}`;
    this.klici.push(opis);
    const v = this.vsili.find((x) => opis.startsWith(x.zacetek) && x.krat > 0);
    if (v) {
      v.krat -= 1;
      return v.odg;
    }
    const nosilec = (glave.get("authorization") ?? "").replace(/^Bearer /, "");
    const kvota = glave.get("x-goog-user-project");
    const storitev = /^zeton-storitve-(.+)$/.exec(nosilec);
    if (url.host.endsWith("aiplatform.googleapis.com")) {
      this.zetoniVertex.push(storitev ? "storitev" : nosilec);
      if (nosilec === "zeton-uporabnika") return { status: 200, json: this.uporabnikovVertex };
      if (!storitev) return napaka(401, "UNAUTHENTICATED", "ni zeton racuna storitve");
      this.medPreverbo?.();
      if (this.izklopljeni.has(url.host)) return napaka(403, "PERMISSION_DENIED", "Vertex AI API has not been used", [razlog("SERVICE_DISABLED", { service: url.host })]);
      // vloga roles/aiplatform.user nima serviceusage.services.use (dokumentacija IAM, prebrano 26. 12. 2026)
      if (kvota) return napaka(403, "PERMISSION_DENIED", "Caller does not have required permission to use project", [razlog("USER_PROJECT_DENIED")]);
      const racun = this.kljuci.get(storitev[1]!)?.racun;
      if (!this.imaVlogo(`serviceAccount:${racun}`) || this.zamikVloge-- > 0) return napaka(403, "PERMISSION_DENIED", "Permission 'aiplatform.endpoints.predict' denied", [razlog("IAM_PERMISSION_DENIED")]);
      return { status: 200, json: { totalTokens: 1 } };
    }
    // projects.testIamPermissions ne zahteva pravic in pove dejanske pravice klicatelja (dokumentacija, prebrano 26. 12. 2026)
    if (storitev && opis.endsWith(`/projects/${PROJEKT}:testIamPermissions`)) {
      const { permissions } = JSON.parse(telo) as { permissions: string[] };
      const ima = permissions.filter((x) => this.prekSkupine.includes(x));
      return { status: 200, json: ima.length ? { permissions: ima } : {} };
    }
    if (nosilec !== "zeton-uporabnika") return napaka(401, "UNAUTHENTICATED", "ni zeton uporabnika");
    if (kvota !== PROJEKT) return napaka(403, "PERMISSION_DENIED", "requires a quota project", [razlog("SERVICE_DISABLED", { service: url.host })]);
    if (this.izklopljeni.has(url.host)) return napaka(403, "PERMISSION_DENIED", "API has not been used in project", [razlog("SERVICE_DISABLED", { service: url.host })]);
    if (url.host === "serviceusage.googleapis.com") {
      if (metoda === "GET") return { status: 200, json: { name: "operations/acf.1", done: true, response: {} } };
      // dokumentacija Service Usage (prebrano 26. 12. 2026): batchEnable je za vec vmesnikov, enega vklopi services.enable s praznim telesom
      const s = /\/services\/([a-z.]+):enable$/.exec(url.pathname)?.[1];
      if (!s || telo) return napaka(400, "INVALID_ARGUMENT", "Request contains an invalid argument.");
      this.vklopljeni.push(s);
      this.izklopljeni.delete(s);
      return { status: 200, json: { name: "operations/acf.1", done: false } };
    }
    if (url.host === "cloudresourcemanager.googleapis.com") {
      if (url.pathname.endsWith(":getIamPolicy")) {
        assert.equal((JSON.parse(telo) as { options?: { requestedPolicyVersion?: number } }).options?.requestedPolicyVersion, 3, "brez razlicice 3 Google pogojne vezave skrije");
        return { status: 200, json: structuredClone(this.politika) };
      }
      const nova = (JSON.parse(telo) as { policy: Record<string, unknown> }).policy;
      if (nova.etag !== this.politika.etag) return napaka(409, "ABORTED", "There were concurrent policy changes");
      this.politika = { ...nova, etag: `BwX${randomBytes(3).toString("hex")}` };
      return { status: 200, json: this.politika };
    }
    if (url.host === "iam.googleapis.com") {
      if (metoda === "POST" && opis === RACUNI) {
        const { accountId } = JSON.parse(telo) as { accountId: string };
        const racun = `${accountId}@${PROJEKT}.iam.gserviceaccount.com`;
        if (this.racuni.has(racun)) return napaka(409, "ALREADY_EXISTS", "Service account already exists");
        this.racuni.add(racun);
        return { status: 200, json: { email: racun } };
      }
      const m = /\/serviceAccounts\/([^/]+)\/keys(?:\/([^/]+))?$/.exec(url.pathname);
      const racun = m ? decodeURIComponent(m[1]!) : "";
      if (!m || !this.racuni.has(racun)) return napaka(404, "NOT_FOUND", "Unknown service account");
      if (metoda === "POST") {
        const id = randomBytes(20).toString("hex");
        const par = novPar();
        this.kljuci.set(id, { racun, javni: par.javni });
        return { status: 200, json: { name: `projects/${PROJEKT}/serviceAccounts/${racun}/keys/${id}`, privateKeyData: Buffer.from(JSON.stringify(datotekaKljuca(id, par.zasebni, racun))).toString("base64") } };
      }
      if (metoda === "DELETE") return this.kljuci.delete(m[2]!) ? { status: 200, json: {} } : napaka(404, "NOT_FOUND", "ni kljuca");
    }
    return napaka(404, "NOT_FOUND", opis);
  }

  private imaVlogo(clan: string): boolean {
    return (this.politika.bindings as { role: string; members: string[]; condition?: unknown }[]).some((b) => b.role === VLOGA && !b.condition && b.members.includes(clan));
  }

  private zeton(telo: URLSearchParams): Odg {
    const zavrnjen: Odg = { status: 400, json: { error: "invalid_grant", error_description: "zavrnjeno" } };
    const jwt = telo.get("assertion");
    if (!jwt) this.osvezitev += 1;
    if (!jwt) return this.uporabnikPotekel ? zavrnjen : { status: 200, json: { access_token: "zeton-uporabnika", expires_in: 3600, token_type: "Bearer" } };
    const [glava, vsebina, podpis] = jwt.split(".") as [string, string, string];
    const { iss } = JSON.parse(Buffer.from(vsebina, "base64url").toString("utf8")) as { iss: string };
    for (const [id, k] of this.kljuci) {
      if (k.racun === iss && verify("RSA-SHA256", Buffer.from(`${glava}.${vsebina}`), createPublicKey(k.javni), Buffer.from(podpis, "base64url"))) {
        return { status: 200, json: { access_token: `zeton-storitve-${id}`, expires_in: 3600, token_type: "Bearer" } };
      }
    }
    return zavrnjen;
  }
}

function datotekaKljuca(id: string, zasebni: string, racun: string, projekt = PROJEKT): Record<string, unknown> {
  return {
    type: "service_account",
    project_id: projekt,
    private_key_id: id,
    private_key: zasebni,
    client_email: racun,
    client_id: "123456789012345678901",
    auth_uri: "https://accounts.google.com/o/oauth2/auth",
    token_uri: "https://oauth2.googleapis.com/token",
    auth_provider_x509_cert_url: "https://www.googleapis.com/oauth2/v1/certs",
    client_x509_cert_url: "https://www.googleapis.com/robot/v1/metadata/x509/x",
    universe_domain: "googleapis.com",
  };
}

let google = new LazniGoogle();
// Topli bazen (povezave.server) si ob uvozu zapomni izvirni fetch in gre ob zamenjanem skozenj: zato uvoz PRED zamenjavo. Ogrevanje,
// ki se po preklopu prijave sprozi samo, odpira prave povezave do Googla: v preizkusu je izklopljeno.
await import("./povezave.server.ts");
writeFileSync(path.join(PODATKI, "pravila.json"), JSON.stringify({ toplePovezave: false }));
// gaxios (google-auth-library) vzame window.fetch, httpsFetch pa globalni fetch: oboje gre v laznega Googla
const preusmeri = (vhod: unknown, init?: never) => google.fetch(vhod, init);
Object.assign(globalThis, { fetch: preusmeri, window: { fetch: preusmeri } });

const poti = await import("./google-poti.server.ts");
const adc = await import("./adc.server.ts");
const stanje = await import("./google-prijava-stanje.ts");
const trajna = await import("./google-trajna-prijava.server.ts");
const racun = await import("./google-racun.server.ts");
const { setupOwner } = await import("./auth.server.ts");
const { callProvider, callProviderZOrodji, providerRequestZOrodji } = await import("./providers.ts");
const { googlePrevajalnik } = await import("./mediji-opis.server.ts");
const { checkBrain, saveBrain, slotiKljucev } = await import("./keys.server.ts");
const { aktivniKlici } = await import("./aktivni-klic.ts");

const lastnik = await setupOwner("geslo-preizkus-trajna", PODATKI);
let cakanj: number[] = [];
const takoj = async (ms: number) => {
  cakanj.push(ms);
  assert.ok(cakanj.length < 1000, "cakanje brez konca");
};
trajna.nastaviCakanjeZaPreizkus(takoj);

const zapisiAdc = () => {
  mkdirSync(MAPA, { recursive: true });
  writeFileSync(ADC, JSON.stringify({ type: "authorized_user", client_id: "izmisljen", client_secret: "izmisljen", refresh_token: "izmisljen" }));
};
const zapisiTrajno = (json: unknown) => {
  mkdirSync(MAPA, { recursive: true });
  writeFileSync(TRAJNA, JSON.stringify(json));
};
const shraniProjekt = (projekt: string | null) => {
  if (!projekt) return rmSync(path.join(PODATKI, "kljuci.json"), { force: true });
  writeFileSync(path.join(PODATKI, "kljuci.json"), JSON.stringify({ provider: "vertex", model: "gemini-3-flash-preview", project: projekt, location: "global" }));
};
/** Pravi kljuc, ki ga lazni Google pozna. */
const znanKljuc = (o: { projekt?: string; vloga?: boolean; racun?: string } = {}) => {
  const par = novPar();
  const id = randomBytes(20).toString("hex");
  const naslov = o.racun ?? `skrbnik@${o.projekt ?? PROJEKT}.iam.gserviceaccount.com`;
  google.kljuci.set(id, { racun: naslov, javni: par.javni });
  if (o.vloga !== false) (google.politika.bindings as unknown[]).push({ role: VLOGA, members: [`serviceAccount:${naslov}`] });
  return { id, json: datotekaKljuca(id, par.zasebni, naslov, o.projekt) };
};
const podatkiTrajne = () => JSON.parse(readFileSync(TRAJNA, "utf8")) as Record<string, string>;
const sOrodji = () => callProviderZOrodji({ provider: "vertex", model: "gemini-3-flash-preview", key: "", project: PROJEKT } as never, [{ vloga: "uporabnik", besedilo: "a" }] as never, []);
const vertex = () => callProvider({ provider: "vertex", model: "gemini-3-flash-preview", key: "", project: PROJEKT, location: "global", text: "Pozdrav" });
const naredi = async () => {
  const prvi = await racun.narediTrajnoPrijavo(lastnik, PODATKI);
  assert.ok(["tece", "caka", "uspeh", "napaka"].includes(prvi.trajna.faza));
  await trajna.konecTrajneZaPreizkus();
  return racun.stanjeGoogleRacuna(lastnik, PODATKI);
};

beforeEach(() => {
  google = new LazniGoogle();
  cakanj = [];
  rmSync(MAPA, { recursive: true, force: true });
  rmSync(path.join(PODATKI, "ponudniki.json"), { force: true });
  rmSync(OSTALI, { recursive: true, force: true });
  shraniProjekt(PROJEKT);
  adc.pozabiZeton();
  stanje.zabeleziZdravjePrijave("neznano");
  stanje.pozabiTrajnoStanje();
  trajna.ponastaviTrajnoZaPreizkus();
});

describe("izbira datoteke: trajna pred obicajno", () => {
  it("trajna ima prednost, brez nje obicajna, brez obeh nic", () => {
    assert.equal(poti.adcDatotekaLine(PODATKI), null);
    zapisiAdc();
    assert.equal(poti.adcDatotekaLine(PODATKI), ADC);
    zapisiTrajno(znanKljuc().json);
    assert.equal(poti.adcDatotekaLine(PODATKI), TRAJNA);
  });
  it("kljuc velja samo za svoj projekt: ob drugem shranjenem projektu dela obicajna prijava", () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    shraniProjekt(DRUG_PROJEKT);
    assert.equal(poti.adcDatotekaLine(PODATKI), ADC);
    shraniProjekt(PROJEKT);
    writeFileSync(path.join(PODATKI, "ponudniki.json"), JSON.stringify({ ponudniki: { vertex: { model: "m", project: DRUG_PROJEKT } } }));
    assert.equal(poti.adcDatotekaLine(PODATKI), ADC, "asistentka uporablja drug projekt");
  });
  it("brez shranjenega projekta (uvoz pred izbiro) trajna velja", () => {
    shraniProjekt(null);
    zapisiTrajno(znanKljuc().json);
    assert.equal(poti.adcDatotekaLine(PODATKI), TRAJNA);
  });
  it("pokvarjena datoteka ali povezava drugam se ne uporabi", { skip: process.platform === "win32" }, () => {
    zapisiAdc();
    writeFileSync(TRAJNA, "{ni json");
    assert.equal(poti.adcDatotekaLine(PODATKI), ADC);
    rmSync(TRAJNA);
    const drugje = path.join(KOREN, "drugje.json");
    writeFileSync(drugje, JSON.stringify(znanKljuc().json));
    symlinkSync(drugje, TRAJNA);
    assert.equal(poti.adcDatotekaLine(PODATKI), ADC);
  });
});

describe("zeton: glava projekta in rezerva", () => {
  it("s trajno prijavo gre klic Vertex brez x-goog-user-project, z obicajno z njo", async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    const storitve = await adc.vertexAccessToken();
    assert.match(storitve, /^zeton-storitve-/);
    assert.deepEqual(stanje.glavaProjekta(PROJEKT, storitve), {});
    const izid = await vertex();
    assert.ok(!("vzrok" in izid && izid.vzrok === "kljuc"), "glava bi dala 403 USER_PROJECT_DENIED");
    rmSync(TRAJNA);
    adc.pozabiZeton();
    assert.equal(await adc.vertexAccessToken(), "zeton-uporabnika");
    assert.deepEqual(stanje.glavaProjekta(PROJEKT, "zeton-uporabnika"), { "x-goog-user-project": PROJEKT });
  });
  it("preklican kljuc in veljavna obicajna prijava: Lina dela naprej z obicajno (brez zanke »prijava je potekla«)", async () => {
    zapisiAdc();
    const k = znanKljuc();
    zapisiTrajno(k.json);
    google.kljuci.delete(k.id);
    assert.equal(await adc.vertexAccessToken(), "zeton-uporabnika");
    assert.equal(stanje.zdravjePrijave(), "deluje");
    assert.deepEqual(stanje.glavaProjekta(PROJEKT, "zeton-uporabnika"), { "x-goog-user-project": PROJEKT });
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.equal(s.vrstaPrijave, "zacasna");
    assert.equal(s.trajna.razlog, "zavrnjen");
  });
  it("preklican kljuc brez obicajne prijave ali z obema potekloma: potekla", async () => {
    const k = znanKljuc();
    zapisiTrajno(k.json);
    google.kljuci.delete(k.id);
    await assert.rejects(adc.vertexAccessToken(), { message: stanje.PRIJAVA_POTEKLA });
    zapisiAdc();
    google.uporabnikPotekel = true;
    adc.pozabiZeton();
    await assert.rejects(adc.vertexAccessToken(), { message: stanje.PRIJAVA_POTEKLA });
  });
  it("brez omrezja se na obicajno prijavo ne preklopi in prijava ni potekla", async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    google.brezOmrezja = true;
    await assert.rejects(adc.vertexAccessToken(), (e: Error) => e.message !== stanje.PRIJAVA_POTEKLA);
    assert.equal(stanje.zdravjePrijave(), "neznano");
  });
  it("obicajna prijava potece, trajna dela naprej", async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    google.uporabnikPotekel = true;
    assert.match(await adc.vertexAccessToken(), /^zeton-storitve-/);
  });
});

describe("en gumb: vzpostavitev", () => {
  it("ustvari racun, doda natanko enega clana, naredi kljuc in preklopi sele, ko Vertex res sprejme kljuc", async () => {
    zapisiAdc();
    google.zamikVloge = 3;
    const prej = structuredClone(google.politika) as { bindings: unknown[] };
    let medCakanjem: string | null = "";
    google.medPreverbo = () => {
      medCakanjem = poti.adcDatotekaLine(PODATKI);
    };
    const s = await naredi();
    assert.equal(medCakanjem, ADC, "med uveljavljanjem dela obicajna prijava");
    assert.equal(s.trajna.faza, "uspeh");
    assert.equal(s.vrstaPrijave, "trajna");
    assert.equal(s.trajna.projekt, PROJEKT);
    assert.equal(s.zdravje, "deluje");
    assert.deepEqual(cakanj.slice(3), [250], "tri uveljavljanja, nato premor po zapisu");
    const zdaj = google.politika as { bindings: unknown[] };
    assert.deepEqual(zdaj.bindings.slice(0, 2), prej.bindings);
    assert.deepEqual(zdaj.bindings.slice(2), [{ role: VLOGA, members: [`serviceAccount:${RACUN}`] }]);
    assert.deepEqual({ ...google.politika, bindings: 0, etag: 0 }, { ...prej, bindings: 0, etag: 0 });
    assert.deepEqual(google.vklopljeni, [], "vklopljenih vmesnikov ne vklaplja znova");
    assert.ok(!existsSync(CAKA));
    if (process.platform !== "win32") assert.equal(statSync(TRAJNA).mode & 0o777, 0o600);
    assert.match(await adc.vertexAccessToken(), new RegExp(podatkiTrajne().private_key_id!));
  });
  it("racun in vloga ze obstajata: uporabi ju, politike ne pise znova", async () => {
    zapisiAdc();
    google.racuni.add(RACUN);
    (google.politika.bindings as unknown[]).push({ role: VLOGA, members: [`serviceAccount:${RACUN}`] });
    assert.equal((await naredi()).trajna.faza, "uspeh");
    assert.ok(!google.klici.includes(PISI_POLITIKO));
  });
  it("ponovna vzpostavitev preklice prejsnji Linin kljuc", async () => {
    zapisiAdc();
    await naredi();
    const prvi = podatkiTrajne().private_key_id!;
    assert.equal((await naredi()).trajna.faza, "uspeh");
    assert.ok(!google.kljuci.has(prvi));
    assert.equal(google.kljuci.size, 1);
  });
  it("hkratna sprememba politike (409) in racun, ki ga IAM se ne vidi (400): ponovi, tuje spremembe ostanejo", async () => {
    zapisiAdc();
    google.vsili = [
      { zacetek: PISI_POLITIKO, krat: 1, odg: napaka(409, "ABORTED", "There were concurrent policy changes") },
      { zacetek: PISI_POLITIKO, krat: 2, odg: napaka(400, "INVALID_ARGUMENT", `Service account ${RACUN} does not exist.`) },
      { zacetek: `${RACUNI}/`, krat: 1, odg: napaka(404, "NOT_FOUND", "Unknown service account") },
    ];
    assert.equal((await naredi()).trajna.faza, "uspeh");
    assert.equal((google.politika.bindings as unknown[]).length, 3);
  });
  it("politika brez etag se ne zapise (sicer bi lahko povozila tuje pravice)", async () => {
    zapisiAdc();
    delete google.politika.etag;
    assert.equal((await naredi()).trajna.faza, "napaka");
    assert.ok(!google.klici.includes(PISI_POLITIKO));
  });

  const zavrnitve: [string, string, Odg, string][] = [
    ["brez pravice za racun", RACUNI, napaka(403, "PERMISSION_DENIED", "Permission 'iam.serviceAccounts.create' denied", [razlog("IAM_PERMISSION_DENIED")]), "pravice"],
    ["brez pravice za vlogo", PISI_POLITIKO, napaka(403, "PERMISSION_DENIED", "Policy update access denied."), "pravice"],
    ["organizacija prepoveduje kljuce", `${RACUNI}/`, napaka(400, "FAILED_PRECONDITION", "Key creation is not allowed on this service account."), "organizacija"],
    ["organizacija prepoveduje racune", RACUNI, napaka(400, "FAILED_PRECONDITION", "Service account creation is not allowed on this project."), "organizacija"],
    ["nova oblika prepovedi", `${RACUNI}/`, napaka(400, "FAILED_PRECONDITION", 'Operation denied by org policy: ["constraints/iam.managed.disableServiceAccountKeyCreation"]'), "organizacija"],
    ["prevec kljucev", `${RACUNI}/`, napaka(400, "FAILED_PRECONDITION", "Precondition check failed."), "kljuci"],
    ["neznana napaka", RACUNI, napaka(500, "INTERNAL", "x"), "neznano"],
  ];
  for (const [ime, zacetek, odg, pricakovan] of zavrnitve) {
    it(`${ime}: obicajna prijava ostane, razlog je »${pricakovan}«`, async () => {
      zapisiAdc();
      google.vsili = [{ zacetek, odg, krat: 99 }];
      const s = await naredi();
      assert.equal(s.trajna.faza, "napaka");
      assert.equal(s.trajna.razlog, pricakovan);
      assert.equal(s.vrstaPrijave, "zacasna");
      assert.equal(s.prijavljen, true);
      assert.equal(google.kljuci.size, 0);
      assert.ok(!existsSync(TRAJNA) && !existsSync(CAKA));
      assert.equal(await adc.vertexAccessToken(), "zeton-uporabnika");
    });
  }
  it("vloga se v 10 minutah ne uveljavi: kljuc se preklice, obicajna prijava ostane", async () => {
    zapisiAdc();
    google.zamikVloge = 1000;
    const s = await naredi();
    assert.equal(s.trajna.razlog, "uveljavitev");
    assert.equal(cakanj.reduce((a, b) => a + b, 0), 10 * 60_000);
    assert.equal(google.kljuci.size, 0);
    assert.ok(!existsSync(CAKA) && !existsSync(TRAJNA));
  });
  it("potekla obicajna prijava, brez omrezja, brez projekta, dva projekta: razlog pove, kaj narediti", async () => {
    zapisiAdc();
    google.uporabnikPotekel = true;
    assert.equal((await naredi()).trajna.razlog, "prijava");
    google.uporabnikPotekel = false;
    google.brezOmrezja = true;
    adc.pozabiZeton();
    assert.equal((await naredi()).trajna.razlog, "omrezje");
    google.brezOmrezja = false;
    shraniProjekt(null);
    assert.equal((await naredi()).trajna.razlog, "projekt");
    shraniProjekt(PROJEKT);
    writeFileSync(path.join(PODATKI, "ponudniki.json"), JSON.stringify({ ponudniki: { vertex: { model: "m", project: DRUG_PROJEKT } } }));
    assert.equal((await naredi()).trajna.razlog, "projekt");
    assert.deepEqual(google.klici, []);
  });
  it("»Pozabi« med uveljavljanjem: kljuc se ne zapise in ne ostane pri Googlu", async () => {
    zapisiAdc();
    google.zamikVloge = 1000;
    let pozaba: Promise<unknown> | null = null;
    google.medPreverbo = () => {
      pozaba ??= racun.pozabiGoogleRacun(lastnik, PODATKI);
    };
    // premor 20 ms: odjava ima cas ustaviti cakanje, ki bi sicer trajalo vseh 60 krogov
    trajna.nastaviCakanjeZaPreizkus(async (ms) => {
      await takoj(ms);
      await new Promise((r) => setTimeout(r, 20));
    });
    try {
      await racun.narediTrajnoPrijavo(lastnik, PODATKI);
      await trajna.konecTrajneZaPreizkus();
      await pozaba;
    } finally {
      trajna.nastaviCakanjeZaPreizkus(takoj);
    }
    assert.ok(cakanj.length < 40, `odjava ne caka do konca 10 minut (krogov ${cakanj.length})`);
    assert.ok(!existsSync(TRAJNA) && !existsSync(CAKA));
    assert.equal(google.kljuci.size, 0);
  });
  it("Lina se med uveljavljanjem zapre: ob prvem branju stanja po zagonu preverbo nadaljuje", async () => {
    zapisiAdc();
    writeFileSync(CAKA, JSON.stringify({ ...znanKljuc().json, lina_ustvarila: true }));
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).trajna.faza, "caka");
    await trajna.konecTrajneZaPreizkus();
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).vrstaPrijave, "trajna");
  });
  it("dva hkratna klika naredita en kljuc", async () => {
    zapisiAdc();
    await Promise.all([racun.narediTrajnoPrijavo(lastnik, PODATKI), racun.narediTrajnoPrijavo(lastnik, PODATKI)]);
    await trajna.konecTrajneZaPreizkus();
    assert.equal(google.kljuci.size, 1);
    assert.equal(google.klici.filter((k) => /^POST .*\/keys$/.test(k)).length, 1, "tudi vmes ne nastane drug kljuc");
  });
  it("brez lastnikove prijave v Lino nic", async () => {
    zapisiAdc();
    await assert.rejects(racun.narediTrajnoPrijavo(null, PODATKI));
    await assert.rejects(racun.uvoziTrajnoPrijavo(JSON.stringify(znanKljuc().json), "napacen", PODATKI));
    await trajna.konecTrajneZaPreizkus();
    assert.deepEqual(google.klici, []);
    assert.ok(!existsSync(TRAJNA) && !existsSync(CAKA));
  });
});

describe("potrebne vmesnike vklopi Lina sama (lastnik 26. 12. 2026)", () => {
  for (const vmesnik of ["iam.googleapis.com", "cloudresourcemanager.googleapis.com", "aiplatform.googleapis.com"]) {
    it(`${vmesnik} je izklopljen: vklopi samo njega in nadaljuje`, async () => {
      zapisiAdc();
      google.izklopljeni.add(vmesnik);
      assert.equal((await naredi()).trajna.faza, "uspeh");
      assert.deepEqual(google.vklopljeni, [vmesnik]);
    });
  }
  it("uporabnik vmesnika ne sme vklopiti: razlog »vmesnik«, obicajna prijava ostane", async () => {
    zapisiAdc();
    google.izklopljeni.add("iam.googleapis.com");
    google.vsili = [{ zacetek: "POST serviceusage.googleapis.com", krat: 9, odg: napaka(403, "PERMISSION_DENIED", "Permission denied to enable service") }];
    const s = await naredi();
    assert.equal(s.trajna.razlog, "vmesnik");
    assert.equal(s.vrstaPrijave, "zacasna");
  });
  it("uvoz brez uporabnikove prijave: Vertex AI ni mogoce vklopiti, razlog »vmesnik«", async () => {
    google.izklopljeni.add("aiplatform.googleapis.com");
    await racun.uvoziTrajnoPrijavo(JSON.stringify(znanKljuc().json), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).trajna.razlog, "vmesnik");
    assert.ok(!existsSync(CAKA) && !existsSync(TRAJNA));
  });
});

describe("meje samodejnega vklopa", () => {
  it("Google imenuje drug vmesnik: Lina ga ne vklopi", async () => {
    zapisiAdc();
    google.vsili = [{ zacetek: RACUNI, krat: 99, odg: napaka(403, "PERMISSION_DENIED", "API has not been used", [razlog("SERVICE_DISABLED", { service: "compute.googleapis.com" })]) }];
    assert.equal((await naredi()).trajna.faza, "napaka");
    assert.deepEqual(google.vklopljeni, []);
    assert.ok(!google.klici.some((k) => k.includes("serviceusage")));
  });
});

/** Najdbe neodvisnih pregledov 26. 12. 2026 (varnost in koda). */
describe("najdbe pregledov", () => {
  const BREZ_PLACEVANJA = napaka(403, "PERMISSION_DENIED", "This API method requires billing to be enabled.", [razlog("BILLING_DISABLED", { service: "aiplatform.googleapis.com" })]);
  it("projekt brez placevanja: svoj razlog takoj, ne po 10 minutah kot »uveljavitev«", async () => {
    zapisiAdc();
    google.vsili = [{ zacetek: "POST aiplatform", krat: 99, odg: BREZ_PLACEVANJA }];
    const s = await naredi();
    assert.deepEqual([s.trajna.razlog, s.trajna.koda, cakanj.length], ["placevanje", "aiplatform 403 PERMISSION_DENIED", 0]);
    assert.equal(google.kljuci.size, 0);
  });
  it("vmesnika brez placevanja ni mogoce vklopiti: razlog je placevanje, ne pravice", async () => {
    zapisiAdc();
    google.izklopljeni.add("aiplatform.googleapis.com");
    google.vsili = [{ zacetek: "POST serviceusage", krat: 9, odg: napaka(400, "FAILED_PRECONDITION", "Billing account for project '1' is not found. Billing must be enabled for activation of service(s).") }];
    assert.equal((await naredi()).trajna.razlog, "placevanje");
    google.vsili = [{ zacetek: "POST serviceusage", krat: 9, odg: { status: 200, json: { name: "operations/acf.1", done: true, error: { code: 9, message: "Billing must be enabled for activation of service(s)." } } } }];
    assert.equal((await naredi()).trajna.razlog, "placevanje");
  });
  it("racun lina-vertex ima ze druge vloge: kljuca zanj Lina ne naredi in pravic ne spreminja", async () => {
    for (const tuja of [{ role: "roles/editor", members: ["user:x@primer.si", `serviceAccount:${RACUN}`] }, { role: "roles/owner", members: [`serviceAccount:${RACUN}`], condition: { title: "x", expression: "true" } }]) {
      google = new LazniGoogle();
      zapisiAdc();
      google.racuni.add(RACUN);
      (google.politika.bindings as unknown[]).push(tuja);
      const s = await naredi();
      assert.deepEqual([s.trajna.razlog, s.vrstaPrijave], ["vloge", "zacasna"]);
      assert.equal(google.kljuci.size, 0);
      assert.ok(!google.klici.includes(PISI_POLITIKO));
    }
  });
  it("Google kljuc naredi, odgovor pa ni veljaven: kljuc se preklice, sicer ga Lina pove", async () => {
    zapisiAdc();
    const prej = google.fetch;
    google.fetch = async (vhod, init) => {
      const o = await prej(vhod, init);
      if (init?.method !== "POST" || !String(vhod).endsWith("/keys")) return o;
      const j = (await o.json()) as Record<string, unknown>;
      return new Response(JSON.stringify({ ...j, privateKeyData: "pokvarjeno" }), { status: 200 });
    };
    assert.deepEqual((await naredi()).trajna.kljucOstal, []);
    assert.equal(google.kljuci.size, 0);
    google.vsili = [{ zacetek: "DELETE iam", krat: 9, odg: napaka(500, "INTERNAL", "x") }];
    assert.deepEqual((await naredi()).trajna.kljucOstal, [{ projekt: PROJEKT, racun: RACUN, id: [...google.kljuci.keys()][0] }]);
  });
  it("nepreklican kljuc ob novem poskusu ne izgine s seznama; ko Google spet dela, ga Lina preklice", async () => {
    zapisiAdc();
    google.vsili = [
      { zacetek: "POST aiplatform", krat: 2, odg: napaka(404, "NOT_FOUND", "Publisher Model was not found") },
      { zacetek: "DELETE iam", krat: 3, odg: napaka(500, "INTERNAL", "x") },
    ];
    assert.equal((await naredi()).trajna.kljucOstal.length, 1);
    assert.equal((await naredi()).trajna.kljucOstal.length, 2);
    const s = await naredi();
    assert.deepEqual([s.trajna.faza, s.trajna.kljucOstal.length, google.kljuci.size], ["uspeh", 0, 1]);
  });
  it("preklic med cakanjem: konec takoj, kljuca pri Googlu ni, obicajna prijava ostane", async () => {
    zapisiAdc();
    google.zamikVloge = 1000;
    const preklici: ReturnType<typeof racun.preklicTrajnePrijave>[] = [];
    google.medPreverbo = () => {
      if (!preklici.length) preklici.push(racun.preklicTrajnePrijave(lastnik, PODATKI));
    };
    trajna.nastaviCakanjeZaPreizkus(async (ms) => {
      await takoj(ms);
      await new Promise((r) => setTimeout(r, 20));
    });
    try {
      await racun.narediTrajnoPrijavo(lastnik, PODATKI);
      await trajna.konecTrajneZaPreizkus();
    } finally {
      trajna.nastaviCakanjeZaPreizkus(takoj);
    }
    const s = await preklici[0]!;
    assert.deepEqual([s.trajna.faza, s.vrstaPrijave, google.kljuci.size], ["mirno", "zacasna", 0]);
    assert.ok(cakanj.length < 40 && existsSync(ADC) && !existsSync(CAKA) && !existsSync(TRAJNA));
  });
  it("preklic brez lastnikove prijave zavrne in vzpostavitve ne ustavi", async () => {
    zapisiAdc();
    const tuji: Promise<string>[] = [];
    google.medPreverbo = () => {
      if (!tuji.length) tuji.push(racun.preklicTrajnePrijave(null, PODATKI).then(() => "sprejeto", () => "zavrnjeno"));
    };
    const s = await naredi();
    assert.deepEqual([await tuji[0], s.trajna.faza, google.kljuci.size], ["zavrnjeno", "uspeh", 1]);
  });
  it("pocasni odgovori Googla stejejo v rok 10 minut", async () => {
    zapisiAdc();
    google.zamikVloge = 1000;
    // monotona ura: spanje racunalnika in premik sistemske ure roka ne porabita
    const ura = performance.now.bind(performance);
    let zamik = 0;
    const lazna = mock.method(performance, "now", () => ura() + zamik);
    google.medPreverbo = () => {
      zamik += 20_000;
    };
    try {
      assert.equal((await naredi()).trajna.razlog, "uveljavitev");
      assert.ok(cakanj.length <= 31, `krogov ${cakanj.length}`);
    } finally {
      lazna.mock.restore();
    }
  });
  it("izgubljen konec klica preklopa ne ustavi za vedno", async () => {
    zapisiAdc();
    google.medPreverbo = () => aktivniKlici.set(PODATKI, {} as never);
    try {
      await racun.narediTrajnoPrijavo(lastnik, PODATKI);
      await trajna.konecTrajneZaPreizkus();
      assert.ok(existsSync(TRAJNA));
      assert.ok(cakanj.length >= 100, "med klicem se prijava najprej ne menja");
    } finally {
      aktivniKlici.delete(PODATKI);
    }
  });
  it("stara napaka za drug projekt ne ostane ob veljavni trajni prijavi", async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    shraniProjekt(DRUG_PROJEKT);
    assert.equal((await naredi()).trajna.faza, "napaka");
    shraniProjekt(PROJEKT);
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.vrstaPrijave, s.trajna.projekt, s.trajna.razlog, s.trajna.koda], ["trajna", PROJEKT, null, null]);
  });
  it("neuspel nov poskus ob veljavni trajni prijavi pove razlog in projekt", async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    google.vsili = [{ zacetek: RACUNI, krat: 9, odg: napaka(403, "PERMISSION_DENIED", "denied") }];
    const s = await naredi();
    assert.deepEqual([s.vrstaPrijave, s.trajna.projekt, s.trajna.razlog], ["trajna", PROJEKT, "pravice"]);
  });
  it("isti zeton v preverbi ne izrine zetona, ki je v rabi", () => {
    stanje.pozabiTrajnoStanje();
    stanje.zabeleziZetonStoritve("v-rabi");
    for (let i = 0; i < 6; i++) stanje.zabeleziZetonStoritve("nov");
    assert.deepEqual(stanje.glavaProjekta(PROJEKT, "v-rabi"), {});
    assert.deepEqual(stanje.glavaProjekta(PROJEKT, "nov"), {});
  });
  it("drug proces Line je isti kljuc ze vklopil: ta ga ne preklice in pove uspeh", async () => {
    const drugiProces = `./google-trajna-prijava.server.ts${"?drugi-proces"}`;
    const drug = (await import(drugiProces)) as typeof trajna;
    drug.nastaviCakanjeZaPreizkus(takoj);
    zapisiAdc();
    google.zamikVloge = 2;
    let tujTek: Promise<unknown> | null = null;
    trajna.nastaviCakanjeZaPreizkus(async (ms) => {
      await takoj(ms);
      tujTek ??= drug.stanjeTrajne(PODATKI).then(() => drug.konecTrajneZaPreizkus());
      await tujTek;
    });
    try {
      const s = await naredi();
      assert.ok(tujTek, "drugi proces je tekel");
      assert.equal(google.kljuci.size, 1, "kljuc v rabi ostane pri Googlu");
      assert.deepEqual([s.trajna.faza, s.vrstaPrijave, s.trajna.kljucOstal], ["uspeh", "trajna", []]);
    } finally {
      trajna.nastaviCakanjeZaPreizkus(takoj);
    }
  });
  it("nov poskus med odjavo ne zacne: po odjavi ni kljuca ne na disku ne pri Googlu", async () => {
    for (const vrsta of ["gumb", "uvoz"] as const) {
      zapisiAdc();
      await naredi();
      const pravi = google.fetch;
      const med: Promise<unknown>[] = [];
      const kljucSkrbnika = znanKljuc();
      google.fetch = async (vhod, init = {}) => {
        if (init.method === "DELETE" && !med.length) {
          med.push(vrsta === "gumb" ? racun.narediTrajnoPrijavo(lastnik, PODATKI) : racun.uvoziTrajnoPrijavo(JSON.stringify(kljucSkrbnika.json), lastnik, PODATKI));
          await med[0];
        }
        return pravi(vhod, init);
      };
      await racun.pozabiGoogleRacun(lastnik, PODATKI);
      await trajna.konecTrajneZaPreizkus();
      const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
      google.kljuci.delete(kljucSkrbnika.id);
      assert.deepEqual([med.length, existsSync(MAPA), google.kljuci.size, s.vrstaPrijave, s.trajna.faza, s.trajna.kljucOstal.length], [1, false, 0, "brez", "mirno", 0], vrsta);
      assert.equal((await naredi()).trajna.razlog, "prijava", "po odjavi vrata niso zaprta: samo prijave ni");
      trajna.ponastaviTrajnoZaPreizkus();
    }
  });
  it("odjava v drugem procesu Line: kljuc, ki nastaja tu, se ne vklopi in je na seznamu za uporabnika", async () => {
    zapisiAdc();
    google.medPreverbo = () => rmSync(MAPA, { recursive: true, force: true });
    const s = await naredi();
    assert.deepEqual([s.vrstaPrijave, existsSync(TRAJNA), existsSync(CAKA), s.trajna.razlog], ["brez", false, false, "prijava"]);
    assert.deepEqual(s.trajna.kljucOstal.map((k) => k.id), [...google.kljuci.keys()], "brez uporabnikove prijave ga ni mogoce preklicati");
  });
  it("odjava v drugem procesu Line, medtem ko Google dela kljuc: mapa prijave se ne vrne", async () => {
    zapisiAdc();
    const pravi = google.fetch;
    google.fetch = async (vhod, init = {}) => {
      const o = await pravi(vhod, init);
      if (init.method === "POST" && String(vhod).endsWith("/keys")) rmSync(MAPA, { recursive: true, force: true });
      return o;
    };
    const s = await naredi();
    assert.deepEqual([s.vrstaPrijave, existsSync(MAPA), s.trajna.razlog], ["brez", false, "prijava"]);
    assert.deepEqual(s.trajna.kljucOstal.map((k) => k.id), [...google.kljuci.keys()], "kljuc je preklican ali pa ga uporabnik vidi na seznamu");
  });
  it("dva procesa hkrati: vklopi se samo preverjeni kljuc, tuja cakajoca datoteka ostane, prej vklopljeni se preklice", async () => {
    zapisiAdc();
    google.racuni.add(RACUN);
    const drugi = znanKljuc({ racun: RACUN, vloga: false });
    const tretji = znanKljuc({ racun: RACUN, vloga: false });
    google.medPreverbo = () => {
      writeFileSync(CAKA, JSON.stringify({ ...drugi.json, lina_ustvarila: true }));
      writeFileSync(TRAJNA, JSON.stringify({ ...tretji.json, lina_ustvarila: true }));
      google.medPreverbo = null;
    };
    const s = await naredi();
    const vRabi = podatkiTrajne().private_key_id;
    assert.equal(s.vrstaPrijave, "trajna");
    assert.ok(vRabi !== drugi.id && vRabi !== tretji.id, "vklopljen je kljuc, ki ga je ta proces preveril");
    assert.deepEqual([...google.kljuci.keys()].sort(), [vRabi!, drugi.id].sort(), "kljuc, ki ga je drugi proces vklopil prej, ne ostane pri Googlu");
    assert.equal((JSON.parse(readFileSync(CAKA, "utf8")) as { private_key_id: string }).private_key_id, drugi.id);
    google.racuni.clear();
  });
  it("odgovor z novim kljucem se izgubi: uporabnik izve, da je pri Googlu lahko ostal kljuc", async () => {
    zapisiAdc();
    const pravi = google.fetch;
    google.fetch = async (vhod, init = {}) => {
      const o = await pravi(vhod, init);
      if (init.method === "POST" && String(vhod).endsWith("/keys")) throw new TypeError("fetch failed");
      return o;
    };
    const s = await naredi();
    assert.deepEqual([s.vrstaPrijave, s.trajna.faza, s.trajna.razlog, google.kljuci.size], ["zacasna", "napaka", "kljuc-neznan", 1]);
  });
  it("ponoven uvoz Lininega kljuca iz kopije: ob odjavi ga Lina se vedno preklice", async () => {
    zapisiAdc();
    await naredi();
    await racun.uvoziTrajnoPrijavo(readFileSync(TRAJNA, "utf8"), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.equal(google.kljuci.size, 0);
  });
  it("po preklopu Google odvzame dostop (403): Lina dela z obicajno prijavo, pove razlog in ponudi gumb; po popravku spet trajna", async () => {
    zapisiAdc();
    await naredi();
    const polna = structuredClone(google.politika);
    google.politika.bindings = [];
    await vertex();
    assert.equal(await adc.vertexAccessToken(), "zeton-uporabnika");
    let s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.vrstaPrijave, s.prijavljen, s.trajna.razlog], ["zacasna", true, "dostop"]);
    google.politika = polna;
    s = await naredi();
    assert.deepEqual([s.vrstaPrijave, s.trajna.razlog], ["trajna", null]);
    assert.match(await adc.vertexAccessToken(), /^zeton-storitve-/);
  });
  it("odvzet dostop brez obicajne prijave: ko Google spet dovoli, prijava spet velja; klic z orodji pove isto", async () => {
    zapisiTrajno(znanKljuc().json);
    const polna = google.politika;
    google.politika = { ...polna, bindings: [] };
    await sOrodji();
    await adc.vertexAccessToken();
    let s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.vrstaPrijave, s.trajniKljuc, s.trajna.razlog], ["brez", true, "dostop"]);
    google.politika = polna;
    await sOrodji();
    s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.vrstaPrijave, s.trajna.razlog], ["trajna", null]);
  });
  it("403 na zeton uporabnika trajne prijave ne oznaci kot zavrnjene", () => {
    stanje.pozabiTrajnoStanje();
    assert.equal(stanje.zabeleziOdgovorVertexa("zeton-uporabnika", 403), false);
    assert.equal(stanje.trajnaZavrnjena(), null);
  });
  it("ob trajni prijavi obicajna potece ali je ni: vmesnik ponudi obnovo, brez »Pozabi«", async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).obnoviObicajno, false);
    google.uporabnikPotekel = true;
    await assert.rejects(trajna.zetonUporabnika(PODATKI));
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).obnoviObicajno, true);
    google.uporabnikPotekel = false;
    await trajna.zetonUporabnika(PODATKI);
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).obnoviObicajno, false);
    const prej = google.fetch;
    google.fetch = async () => { throw new TypeError("fetch failed"); };
    await assert.rejects(trajna.zetonUporabnika(PODATKI));
    google.fetch = prej;
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).obnoviObicajno, false, "izpad omrezja ni potekla prijava");
    rmSync(ADC);
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).obnoviObicajno, true);
    rmSync(TRAJNA);
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).obnoviObicajno, false, "brez trajne prijave velja obicajna pot");
  });
  it("uspesna nova prijava pocisti staro napako in oznako potekle prijave", { skip: process.platform === "win32" }, async () => {
    const bin = path.join(PODATKI, "gcloud", "google-cloud-sdk", "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, "gcloud"), `#!/bin/sh\ncase "$*" in *login*) printf '{"type":"authorized_user","client_id":"i","client_secret":"i","refresh_token":"i"}' > "$CLOUDSDK_CONFIG/application_default_credentials.json";; *) echo zeton;; esac\n`, { mode: 0o755 });
    try {
      zapisiAdc();
      zapisiTrajno(znanKljuc().json);
      google.uporabnikPotekel = true;
      const padel = await naredi();
      assert.deepEqual([padel.trajna.razlog, padel.obnoviObicajno], ["prijava", true]);
      google.uporabnikPotekel = false;
      let s = await racun.zacniGooglePrijavo(lastnik, PODATKI);
      for (let i = 0; i < 200 && (s.prijava.faza === "caka" || s.preverba === "tece"); i++) {
        await new Promise((r) => setTimeout(r, 25));
        s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
      }
      assert.deepEqual([s.prijava.faza, s.trajna.faza, s.trajna.razlog, s.obnoviObicajno, s.vrstaPrijave], ["uspeh", "mirno", null, false, "trajna"]);
    } finally {
      rmSync(path.join(PODATKI, "gcloud"), { recursive: true, force: true });
    }
  });
  it("preklic ne caka na pocasen odgovor Googla", async () => {
    zapisiAdc();
    const pravi = google.fetch;
    google.fetch = (vhod, init = {}) => {
      if (!String(vhod).includes("aiplatform")) return pravi(vhod, init);
      return new Promise((_, zavrni) => {
        (init as RequestInit).signal?.addEventListener("abort", () => zavrni(new Error("prekinjeno")), { once: true });
        setTimeout(() => void racun.preklicTrajnePrijave(lastnik, PODATKI), 0);
      });
    };
    const zacetek = performance.now();
    await racun.narediTrajnoPrijavo(lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    assert.ok(performance.now() - zacetek < 5_000, "brez prekinitve bi cakal do roka 20 s");
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.trajna.faza, s.vrstaPrijave, google.kljuci.size], ["mirno", "zacasna", 0]);
  });
  it("preklic, medtem ko Google dela kljuc: odgovor pocakamo in kljuc preklicemo", async () => {
    zapisiAdc();
    const pravi = google.fetch;
    const preklici: Promise<unknown>[] = [];
    google.fetch = async (vhod, init = {}) => {
      const o = await pravi(vhod, init);
      if (init.method !== "POST" || !String(vhod).endsWith("/keys")) return o;
      preklici.push(racun.preklicTrajnePrijave(lastnik, PODATKI));
      await new Promise((r) => setTimeout(r, 50));
      (init as RequestInit).signal?.throwIfAborted();
      return o;
    };
    await racun.narediTrajnoPrijavo(lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    await Promise.all(preklici);
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([preklici.length, google.kljuci.size, s.trajna.faza, s.vrstaPrijave], [1, 0, "mirno", "zacasna"]);
  });
  it("uvozen kljuc skrbnika Lina nikoli ne preklice: ne ob zamenjavi ne po ponovnem uvozu", async () => {
    zapisiAdc();
    const k = znanKljuc();
    zapisiTrajno(k.json);
    await naredi();
    assert.ok(podatkiTrajne().private_key_id !== k.id && google.kljuci.has(k.id), "zamenjan");
    zapisiTrajno(k.json);
    await racun.uvoziTrajnoPrijavo(JSON.stringify(k.json), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.ok(google.kljuci.has(k.id), "po ponovnem uvozu in odjavi");
  });
  it("kljuc racuna lina-vertex, ki ga je naredil skrbnik sam: Lina ga ne preklice ne ob zamenjavi ne po ponovnem uvozu", async () => {
    zapisiAdc();
    google.racuni.add(RACUN);
    const k = znanKljuc({ racun: RACUN, vloga: false });
    zapisiTrajno(k.json);
    await naredi();
    assert.ok(podatkiTrajne().private_key_id !== k.id && google.kljuci.has(k.id), "zamenjan");
    zapisiTrajno(k.json);
    await racun.uvoziTrajnoPrijavo(JSON.stringify(k.json), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.ok(google.kljuci.has(k.id), "po ponovnem uvozu in odjavi");
  });
  it("projekt se med cakanjem zamenja: kljuc za stari projekt se ne vklopi, prejsnji ostane", async () => {
    zapisiAdc();
    google.medPreverbo = () => shraniProjekt(DRUG_PROJEKT);
    const s = await naredi();
    assert.deepEqual([s.vrstaPrijave, existsSync(TRAJNA), google.kljuci.size], ["zacasna", false, 0]);
    shraniProjekt(PROJEKT);
  });
  it("ponoven uvoz kljuca, ki ga je Google medtem preklical, ni uspeh", async () => {
    zapisiAdc();
    const k = znanKljuc();
    zapisiTrajno(k.json);
    google.kljuci.delete(k.id);
    await racun.uvoziTrajnoPrijavo(JSON.stringify(k.json), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.trajna.faza, s.trajna.razlog], ["napaka", "zavrnjen"]);
  });
  it("neuspel ali preklican ponovni uvoz Lininega kljuca, ki je v rabi: kljuc pri Googlu ostane in prijava dela naprej", async () => {
    zapisiAdc();
    await naredi();
    const prvotni = readFileSync(TRAJNA, "utf8");
    const { private_key_id: id } = podatkiTrajne();
    // preklic med preverbo kopije
    google.medPreverbo = () => void trajna.ustaviTrajno();
    await racun.uvoziTrajnoPrijavo(prvotni, lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    google.medPreverbo = null;
    assert.deepEqual([google.kljuci.has(id!), existsSync(CAKA)], [true, false], "preklic");
    // isti id, drug zasebni del: datoteka je zavrnjena, pravi kljuc ne
    await racun.uvoziTrajnoPrijavo(JSON.stringify({ ...JSON.parse(prvotni), private_key: novPar().zasebni }), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.vrstaPrijave, s.trajna.razlog, google.kljuci.has(id!), readFileSync(TRAJNA, "utf8")], ["trajna", "zavrnjen", true, prvotni], "tuj zasebni del");
  });
  it("Lina se zapre takoj po vklopu kljuca: preklic nadaljevane preverbe ga pri Googlu ne preklice", async () => {
    zapisiAdc();
    await naredi();
    const { private_key_id: id } = podatkiTrajne();
    writeFileSync(CAKA, readFileSync(TRAJNA));
    trajna.ponastaviTrajnoZaPreizkus();
    google.medPreverbo = () => void trajna.ustaviTrajno();
    await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    google.medPreverbo = null;
    assert.deepEqual([(await racun.stanjeGoogleRacuna(lastnik, PODATKI)).vrstaPrijave, google.kljuci.has(id!), existsSync(CAKA)], ["trajna", true, false]);
  });
  it("odjava v drugem procesu Line med preverbo uvozenega kljuca: prijava se ne vrne sama", async () => {
    zapisiAdc();
    google.medPreverbo = () => rmSync(MAPA, { recursive: true, force: true });
    await racun.uvoziTrajnoPrijavo(JSON.stringify(znanKljuc().json), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    google.medPreverbo = null;
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.vrstaPrijave, existsSync(TRAJNA), existsSync(CAKA), s.trajna.faza], ["brez", false, false, "napaka"]);
  });
  it("odgovor z novim kljucem se izgubi med preklicem ali odjavo: opozorilo ostane tudi po novi prijavi, do novega poskusa", async () => {
    for (const konec of [() => trajna.ustaviTrajno(), () => racun.pozabiGoogleRacun(lastnik, PODATKI)]) {
      zapisiAdc();
      const pravi = google.fetch;
      const med: Promise<unknown>[] = [];
      google.fetch = async (vhod, init = {}) => {
        const o = await pravi(vhod, init);
        if (init.method !== "POST" || !String(vhod).endsWith("/keys")) return o;
        med.push(konec());
        throw new TypeError("fetch failed");
      };
      await naredi();
      await Promise.all(med);
      google.fetch = pravi;
      trajna.poNoviPrijavi();
      shraniProjekt(DRUG_PROJEKT);
      const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
      shraniProjekt(PROJEKT);
      assert.deepEqual([med.length, s.trajna.faza, s.trajna.razlog], [1, "napaka", "kljuc-neznan"], String(konec));
      zapisiAdc();
      assert.equal((await naredi()).trajna.razlog, null, "nov poskus ga zamenja");
      await racun.pozabiGoogleRacun(lastnik, PODATKI);
    }
  });
  it("en 403, nato potekla obicajna prijava: Lina spet poskusi trajni kljuc in ob uspehu ostane pri njem", async () => {
    zapisiAdc();
    await naredi();
    const polna = google.politika;
    google.politika = { ...polna, bindings: [] };
    await vertex();
    assert.equal(await adc.vertexAccessToken(), "zeton-uporabnika");
    google.politika = polna;
    google.uporabnikPotekel = true;
    adc.pozabiZeton();
    await vertex();
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.vrstaPrijave, s.zdravje, s.trajna.razlog], ["trajna", "deluje", null]);
    // brez omrezja obicajna prijava ni potekla: na drugi kljuc se ne preskakuje
    stanje.zabeleziTrajnoZavrnjeno("dostop");
    adc.pozabiZeton();
    google.brezOmrezja = true;
    await assert.rejects(adc.vertexAccessToken(), (e: Error) => !/potekla/.test(e.message));
    google.brezOmrezja = false;
    assert.equal(stanje.trajnaZavrnjena(), "dostop");
  });
  it("zavrnjen uvozen kljuc brez obicajne prijave: racun ni prijavljen, datoteko pa se vedno je mogoce pozabiti", async () => {
    const k = znanKljuc();
    zapisiTrajno(k.json);
    google.kljuci.delete(k.id);
    await assert.rejects(adc.vertexAccessToken());
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.prijavljen, s.vrstaPrijave, s.trajniKljuc, s.trajna.razlog], [false, "brez", true, "zavrnjen"]);
    zapisiTrajno(znanKljuc().json);
    shraniProjekt(DRUG_PROJEKT);
    const drug = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([drug.prijavljen, drug.trajniKljuc], [false, true]);
    await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).trajniKljuc, false);
  });
});

describe("uvoz kljuca JSON", () => {
  const uvozi = async (vsebina: unknown) => {
    await racun.uvoziTrajnoPrijavo(vsebina, lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    return racun.stanjeGoogleRacuna(lastnik, PODATKI);
  };
  it("veljaven kljuc dela tudi brez obicajne prijave; shrani se samo znana polja", async () => {
    const s = await uvozi(JSON.stringify({ ...znanKljuc().json, neznano_polje: "x", quota_project_id: "tuj-projekt", lina_ustvarila: true }));
    assert.equal(s.trajna.faza, "uspeh");
    assert.equal(s.vrstaPrijave, "trajna");
    assert.equal(s.prijavljen, true);
    assert.deepEqual(Object.keys(podatkiTrajne()).sort(), ["client_email", "client_id", "private_key", "private_key_id", "project_id", "token_uri", "type"]);
  });
  it("neveljavna vsebina: zavrnjena brez klica Google in brez izpisa vsebine", async () => {
    const dober = znanKljuc().json;
    const slabi: unknown[] = [
      null,
      "",
      "{",
      "x".repeat(20_001),
      JSON.stringify({ ...dober, type: "authorized_user" }),
      JSON.stringify({ ...dober, type: "external_account" }),
      JSON.stringify({ ...dober, project_id: "../x" }),
      JSON.stringify({ ...dober, client_email: "nekdo@primer.si" }),
      JSON.stringify({ ...dober, client_email: "x@evil.com/.iam.gserviceaccount.com" }),
      JSON.stringify({ ...dober, private_key: "-----BEGIN PRIVATE KEY-----\nSKRIVNOST\n-----END PRIVATE KEY-----\n" }),
      JSON.stringify({ ...dober, private_key_id: "../../x" }),
      JSON.stringify({ ...dober, token_uri: "https://oauth2.googleapis.com.evil.si/token" }),
      JSON.stringify({ ...dober, universe_domain: "evil.si" }),
    ];
    for (const s of slabi) {
      const izid = await uvozi(s);
      assert.equal(izid.trajna.razlog, "neveljaven", String(s).slice(0, 60));
      assert.ok(!JSON.stringify(izid).includes("SKRIVNOST"));
    }
    assert.deepEqual(google.klici, []);
    assert.ok(!existsSync(TRAJNA) && !existsSync(CAKA));
  });
  it("kljuc drugega projekta, kot je shranjen: zavrnjen z razlogom »projekt-kljuca«", async () => {
    zapisiAdc();
    const s = await uvozi(JSON.stringify(znanKljuc({ projekt: DRUG_PROJEKT }).json));
    assert.equal(s.trajna.razlog, "projekt-kljuca");
    assert.ok(!existsSync(TRAJNA));
    assert.deepEqual(google.klici, [], "zavrnjen je pred klicem Google");
  });
  it("kljuc, ki ga je Google preklical: »zavrnjen«, prejsnja prijava ostane, tuj kljuc se ne preklicuje", async () => {
    zapisiAdc();
    const k = znanKljuc();
    google.kljuci.delete(k.id);
    const s = await uvozi(JSON.stringify(k.json));
    assert.equal(s.trajna.razlog, "zavrnjen");
    assert.equal(s.vrstaPrijave, "zacasna");
    assert.ok(!google.klici.some((x) => x.startsWith("DELETE")));
  });
});

describe("pozabi racun", () => {
  it("Linin kljuc se preklice pri Googlu, preden se odjavi uporabnik, in datoteka izgine", async () => {
    zapisiAdc();
    await naredi();
    const s = await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.equal(google.kljuci.size, 0);
    assert.ok(!existsSync(MAPA));
    assert.equal(s.vrstaPrijave, "brez");
    assert.equal(s.prijavljen, false);
    assert.deepEqual(s.trajna.kljucOstal, []);
    assert.equal(s.trajna.faza, "mirno");
  });
  it("obicajna prijava je potekla: datoteka izgine, Lina pove, kateri kljuc je ostal pri Googlu", async () => {
    zapisiAdc();
    await naredi();
    const id = podatkiTrajne().private_key_id!;
    google.uporabnikPotekel = true;
    const s = await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.ok(!existsSync(MAPA));
    assert.deepEqual(s.trajna.kljucOstal, [{ projekt: PROJEKT, racun: RACUN, id }]);
  });
  it("uvozen kljuc skrbnika se izbrise samo na tem racunalniku", async () => {
    zapisiAdc();
    const k = znanKljuc();
    await racun.uvoziTrajnoPrijavo(JSON.stringify(k.json), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.ok(google.kljuci.has(k.id));
    assert.ok(!google.klici.some((x) => x.startsWith("DELETE")), "tujega kljuca Lina niti ne poskusi preklicati");
    assert.ok(!existsSync(MAPA));
  });
  it("odjava z druge naprave (uskladitev) naredi enako", async () => {
    zapisiAdc();
    await naredi();
    assert.equal(await racun.pozabiGoogleIzUskladitve(PODATKI), true);
    assert.equal(google.kljuci.size, 0);
    assert.ok(!existsSync(MAPA));
  });
});

describe("zeton in glava ob napakah", () => {
  it("izpad omrezja pri kljucu ni zavrnjen kljuc: Lina ne preklopi na obicajno prijavo", async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    const prej = google.fetch;
    google.fetch = async (vhod, init) => {
      if (String(init?.body).includes("assertion=")) throw new TypeError("fetch failed");
      return prej(vhod, init);
    };
    await assert.rejects(adc.vertexAccessToken());
    assert.equal(stanje.trajnaZavrnjena(), null);
    google.fetch = prej;
    assert.match(await adc.vertexAccessToken(), /^zeton-storitve-/);
  });
  it("klic z orodji ima enako glavo projekta kot pogovor", async () => {
    zapisiAdc();
    const glava = (key: string) => new Headers(providerRequestZOrodji({ provider: "vertex", model: "gemini-3-flash-preview", key, project: PROJEKT }, [{ vloga: "uporabnik", besedilo: "a" }] as never, []).init.headers).get("x-goog-user-project");
    assert.equal(glava(await adc.vertexAccessToken()), PROJEKT);
    zapisiTrajno(znanKljuc().json);
    adc.pozabiZeton();
    assert.equal(glava(await adc.vertexAccessToken()), null);
  });
});

describe("menjava projekta v nastavitvah", () => {
  it("zeton, pridobljen med shranjevanjem drugega projekta, ne ostane v rabi", async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    let konec = false;
    const shranjevanje = saveBrain({ provider: "vertex", project: DRUG_PROJEKT }, lastnik, PODATKI).finally(() => {
      konec = true;
    });
    while (!konec) {
      await adc.vertexAccessToken();
      await new Promise((r) => setImmediate(r));
    }
    await shranjevanje;
    assert.equal(await adc.vertexAccessToken(), "zeton-uporabnika", "kljuc velja samo za prejsnji projekt");
  });
  it("»Preveri« z neshranjenim drugim projektom pove, da ga je treba najprej shraniti, in Googla ne klice", async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    const r = await checkBrain({ provider: "vertex", project: DRUG_PROJEKT }, lastnik, PODATKI);
    assert.equal(r.ok, false);
    assert.match(r.sporocilo, /najprej shranite/i);
    assert.deepEqual(google.klici, []);
    google.klici = [];
    await checkBrain({ provider: "vertex", project: PROJEKT }, lastnik, PODATKI);
    assert.equal(google.klici.length, 1);
  });
});

describe("robovi postopka", () => {
  it("po ponovnem zagonu Line stanje se vedno pove projekt; ob drugem shranjenem projektu pa razlog", async () => {
    zapisiTrajno(znanKljuc().json);
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.vrstaPrijave, s.trajna.faza, s.trajna.projekt, s.trajna.razlog], ["trajna", "mirno", PROJEKT, null]);
    shraniProjekt(DRUG_PROJEKT);
    const drug = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([drug.vrstaPrijave, drug.trajna.projekt, drug.trajna.razlog], ["brez", PROJEKT, "projekt-kljuca"]);
  });
  it("izpad omrezja med uveljavljanjem kljuca ne unici: po vrnitvi omrezja se preklop dokonca", async () => {
    zapisiAdc();
    google.zamikVloge = 2;
    google.medPreverbo = () => {
      google.medPreverbo = null;
      google.brezOmrezja = true;
    };
    trajna.nastaviCakanjeZaPreizkus(async (ms) => {
      cakanj.push(ms);
      if (cakanj.length === 4) google.brezOmrezja = false;
    });
    try {
      assert.equal((await naredi()).trajna.faza, "uspeh");
      assert.ok(cakanj.length > 4);
    } finally {
      trajna.nastaviCakanjeZaPreizkus(takoj);
    }
  });
  it("omrezja ni do konca: razlog »omrezje« in ime kljuca, ki ga pri Googlu ni bilo mogoce preklicati", async () => {
    zapisiAdc();
    google.zamikVloge = 1000;
    google.medPreverbo = () => {
      google.brezOmrezja = true;
    };
    const s = await naredi();
    assert.equal(s.trajna.razlog, "omrezje");
    assert.deepEqual(s.trajna.kljucOstal, [{ projekt: PROJEKT, racun: RACUN, id: [...google.kljuci.keys()][0] }]);
    assert.ok(!existsSync(CAKA) && !existsSync(TRAJNA));
  });
  it("izbranega modela Google ne najde: svoj razlog, brez 10 minut cakanja", async () => {
    zapisiAdc();
    google.vsili = [{ zacetek: "POST aiplatform", krat: 99, odg: napaka(404, "NOT_FOUND", "Publisher Model was not found") }];
    const s = await naredi();
    assert.equal(s.trajna.razlog, "model");
    assert.equal(cakanj.length, 0);
    assert.equal(s.trajna.koda, "aiplatform 404 NOT_FOUND");
  });
  it("polna kvota (429) pomeni, da je dostop potrjen", async () => {
    zapisiAdc();
    google.vsili = [{ zacetek: "POST aiplatform", krat: 99, odg: napaka(429, "RESOURCE_EXHAUSTED", "Quota exceeded") }];
    assert.equal((await naredi()).trajna.faza, "uspeh");
  });
  it("mapa prijave je povezava drugam: kljuc se tja ne zapise in ne ostane pri Googlu", { skip: process.platform === "win32" }, async () => {
    const drugje = path.join(KOREN, "tuja-mapa");
    mkdirSync(drugje, { recursive: true });
    symlinkSync(drugje, MAPA);
    zapisiAdc();
    const s = await naredi();
    assert.equal(s.trajna.faza, "napaka");
    assert.ok(!existsSync(TRAJNA) && !existsSync(CAKA));
    assert.equal(google.kljuci.size, 0);
  });
  it("stikalo »Samo moje naprave«: nic ne gre k Googlu, razlog to pove", async () => {
    zapisiAdc();
    writeFileSync(path.join(PODATKI, "samo-moje-naprave.json"), JSON.stringify({ vklop: true }));
    try {
      assert.equal((await naredi()).trajna.razlog, "moje-naprave");
      await racun.uvoziTrajnoPrijavo(JSON.stringify(znanKljuc().json), lastnik, PODATKI);
      assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).trajna.razlog, "moje-naprave");
      assert.deepEqual(google.klici, []);
    } finally {
      rmSync(path.join(PODATKI, "samo-moje-naprave.json"));
    }
  });
  it("500 nakljucnih politik: izid je vhod in natanko en nov clan, nikoli pri pogojni vezavi", () => {
    const n = (m: number) => randomBytes(1)[0]! % m;
    const clan = `serviceAccount:${RACUN}`;
    const vsi = (p: Record<string, unknown>) => (p.bindings as { role: string; members: string[]; condition?: unknown }[]).flatMap((b) => b.members.map((m) => JSON.stringify([b.role, b.condition ?? null, m])));
    for (let i = 0; i < 500; i++) {
      const vhod = {
        version: 3,
        etag: `e${i}`,
        bindings: Array.from({ length: n(5) }, () => ({
          role: [VLOGA, "roles/owner", "roles/viewer"][n(3)]!,
          members: Array.from({ length: n(4) }, () => [clan, "user:a@primer.si", "group:b@primer.si"][n(3)]!),
          ...(n(2) ? { condition: { title: "t", expression: "true" } } : {}),
        })),
      };
      const kopija = structuredClone(vhod);
      const izid = trajna.politikaZLino(vhod, clan);
      assert.deepEqual(vhod, kopija, "vhod ostane nespremenjen");
      const iskan = JSON.stringify([VLOGA, null, clan]);
      if (!izid) {
        assert.ok(vsi(vhod).includes(iskan));
        continue;
      }
      assert.equal(izid.etag, vhod.etag);
      const nova = vsi(izid);
      const k = nova.indexOf(iskan);
      assert.ok(k >= 0);
      nova.splice(k, 1);
      assert.deepEqual(nova.sort(), vsi(vhod).sort());
    }
  });
});

describe("kljuc nikoli ne uide", () => {
  it("izpis, JSON in niz kljuca pokazejo [zakrito]", () => {
    const o = trajna.preberiKljuc(JSON.stringify(znanKljuc().json));
    for (const b of [inspect(o, { depth: 9, showHidden: true }), JSON.stringify({ o }), String(o)]) {
      assert.match(b, /\[zakrito\]/);
      assert.ok(!b.includes("PRIVATE KEY"));
    }
  });
  it("uskladitev s telefonom vidi samo obicajno prijavo, kljuca storitve nikoli", async () => {
    zapisiAdc();
    const samoAdc = JSON.stringify((await slotiKljucev(PODATKI)).sloti);
    zapisiTrajno(znanKljuc().json);
    const zObema = JSON.stringify((await slotiKljucev(PODATKI)).sloti);
    assert.equal(zObema, samoAdc);
    assert.ok(!zObema.includes("PRIVATE KEY"));
  });
  it("stanje za vmesnik nima kljuca in ne zetona", async () => {
    zapisiAdc();
    assert.ok(!/PRIVATE KEY|zeton-storitve|zeton-uporabnika/.test(JSON.stringify(await naredi())));
  });
});

describe("klici, za katere minimalna vloga ne zadosca, gredo z uporabnikovo prijavo", () => {
  it("prevod opisa slike (Cloud Translation) in seznam projektov ne dobita zetona storitve", async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    await adc.vertexAccessToken();
    let nosilec = "";
    let kvota: string | null = "";
    const f = (async (_u: unknown, init: RequestInit) => {
      const g = new Headers(init.headers);
      nosilec = g.get("authorization") ?? "";
      kvota = g.get("x-goog-user-project");
      return new Response(JSON.stringify({ translations: [{ translatedText: "a cat" }] }));
    }) as typeof fetch;
    assert.equal(await googlePrevajalnik(PROJEKT, { fetch: f })("macka", PODATKI), "a cat");
    assert.equal(nosilec, "Bearer zeton-uporabnika");
    assert.equal(kvota, PROJEKT);
    assert.equal(await trajna.zetonUporabnika(PODATKI), "zeton-uporabnika");
  });
});

/** Zaprti tudi, ce trditev pade: odprt streznik je v CI 27. 12. 2026 proces drzal do roka in ustavil cel nabor. */
const lazniStrezniki: (() => void)[] = [];
afterEach(() => lazniStrezniki.splice(0).forEach((z) => z()));

/** Lazni Live: racun storitve zavrne ob povezavi (403) ali po njej (zapre pred setupComplete); uporabnika sprejme. */
const lazniLive = async (nacin: "povezava" | "po-povezavi" | "padec" | "molci" | "brez-priprave" | "zapre-1000" | "zapre-1005") => {
  const zetoni: string[] = [];
  const vticnice: { destroy(): void }[] = [];
  // vse povezave: vgrajeni WebSocket po prekinjenem povezovanju sam odpre se eno, prazno
  const streznik = createServer().on("connection", (v) => vticnice.push(v)).on("upgrade", (zahteva, v) => {
    const zeton = String(zahteva.headers.authorization).replace("Bearer ", "");
    zetoni.push(zeton.startsWith("zeton-storitve-") ? "storitev" : zeton);
    v.on("error", () => undefined);
    if (nacin === "molci") return;
    if (nacin === "povezava" && zeton !== "zeton-uporabnika") return v.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    const sprejem = createHash("sha1").update(`${String(zahteva.headers["sec-websocket-key"])}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    v.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${sprejem}\r\n\r\n`);
    const okvir = (koda: number, b: Buffer) => Buffer.concat([Buffer.from([0x80 | koda, b.length]), b]);
    v.once("data", () => (nacin === "brez-priprave" ? undefined : nacin === "padec" ? v.destroy() : nacin === "zapre-1000" ? v.end(okvir(8, Buffer.from([0x03, 0xe8]))) : nacin === "zapre-1005" ? v.end(okvir(8, Buffer.alloc(0))) : zeton === "zeton-uporabnika" ? v.write(okvir(1, Buffer.from('{"setupComplete":{}}'))) : v.end(okvir(8, Buffer.from([0x03, 0xf0])))));
  });
  await new Promise<void>((r) => streznik.listen(0, "127.0.0.1", r));
  const { odpriLiveWs } = await import("./live/odjemalec.server.ts");
  const odpri = async (odlozi = false) => {
    let konec: (izid: string) => void = () => undefined;
    const izid = new Promise<string>((r) => (konec = r));
    const seja = await odpriLiveWs({ naslov: `ws://127.0.0.1:${(streznik.address() as { port: number }).port}/` })({ setup: { setup: {} }, onSporocilo: () => konec("pripravljena"), onZaprto: konec } as never);
    if (odlozi) return seja.zapri(), new Promise<string>((r) => setTimeout(() => r("odlozeno"), 100));
    const i = await izid;
    seja.zapri();
    return i;
  };
  const zapri = () => (vticnice.forEach((v) => v.destroy()), streznik.close());
  lazniStrezniki.push(zapri);
  return { zetoni, odpri, zapri };
};

describe("najdbe tretjega pregleda", () => {
  it("prevec pravic: napotek pove, da so lahko tudi iz skupine, mape ali organizacije, in ne trdi, da kljuca ni", async () => {
    const { besedila } = await import("./besedila.ts");
    for (const [jezik, vzorec] of [["sl", /skupin.*map.*organizacij/], ["en", /group.*folder.*organi[sz]ation/]] as const) {
      const napotek = besedila[jezik].gtRazlogVloge;
      assert.match(napotek, vzorec);
      // Google je vlogo v konzoli preimenoval (dokumentacija IAM, prebrano 26. 12. 2026): vsako besedilo pove obe imeni
      for (const v of Object.values(besedila[jezik])) if (v.includes("Vertex AI User")) assert.match(v, /Agent Platform User/);
      assert.doesNotMatch(napotek, /ni naredila|did not create/);
    }
  });
  const odvzemi = () => {
    google.politika = { ...google.politika, bindings: [] };
  };
  const trajnaInObicajna = async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    assert.match(await adc.vertexAccessToken(), /^zeton-storitve-/);
    google.zetoniVertex = [];
  };
  for (const [ime, klici] of [["pogovor", vertex], ["klic z orodji", sOrodji]] as const) {
    it(`odvzet dostop, ${ime}: isti klic takoj uspe z obicajno prijavo, Google zato ne izpade iz verige modelov`, async () => {
      await trajnaInObicajna();
      odvzemi();
      const r = await klici();
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.deepEqual(google.zetoniVertex, ["storitev", "zeton-uporabnika"]);
      assert.equal(stanje.trajnaZavrnjena(), "dostop");
    });
    it(`odvzet dostop brez obicajne prijave, ${ime}: najvec ena ponovitev, potem nobene`, async () => {
      zapisiTrajno(znanKljuc().json);
      odvzemi();
      assert.equal((await klici()).ok, false);
      assert.equal(google.zetoniVertex.length, 2);
      assert.equal((await klici()).ok, false);
      assert.equal(google.zetoniVertex.length, 3);
    });
    it(`racun storitve izbrisan (401), ${ime}: isti klic uspe z obicajno prijavo`, async () => {
      await trajnaInObicajna();
      google.kljuci.clear();
      google.vsili = [{ zacetek: "POST aiplatform", odg: napaka(401, "UNAUTHENTICATED", "racun je izbrisan"), krat: 1 }];
      const r = await klici();
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(stanje.trajnaZavrnjena(), "zavrnjen");
    });
  }
  it("govor, slika in video: zavrnjena vloga racuna ne ustavi dela, trajna prijava za pogovor pa ostane", async () => {
    const { sintetizirajVertex } = await import("./glas.server.ts");
    const { ustvariSliko } = await import("./slike-generator.server.ts");
    const { generirajVideo } = await import("./video-generator.server.ts");
    await trajnaInObicajna();
    const zavrni = (krat: number) => {
      google.zetoniVertex = [];
      google.vsili = [{ zacetek: "POST ", odg: napaka(403, "PERMISSION_DENIED", "Permission denied"), krat }];
    };
    const lazni = google.fetch as unknown as typeof fetch;
    let poizvedb = 0;
    const videoCaka = async () => assert.ok(++poizvedb < 20, "poizvedba o videu brez konca");

    zavrni(1);
    google.uporabnikovVertex = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: Buffer.alloc(4800, 1).toString("base64") } }] } }] };
    assert.ok((await sintetizirajVertex("Dober dan.", PROJEKT, { fetch: lazni })).length > 0);

    zavrni(1);
    const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    google.uporabnikovVertex = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: PNG } }] }, finishReason: "STOP" }] };
    const prevedi = async () => "a dog";
    assert.equal((await ustvariSliko(PODATKI, "pes", { projekt: PROJEKT, fetch: lazni, prevedi })).slike.length, 1);

    zavrni(1);
    const operacija = `projects/${PROJEKT}/locations/us-central1/publishers/google/models/veo-3.1-fast-generate-001/operations/11111111-2222-3333-4444-555555555555`;
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42", "latin1"), Buffer.alloc(64, 1)]).toString("base64");
    google.uporabnikovVertex = { name: operacija, done: true, response: { videos: [{ bytesBase64Encoded: mp4, mimeType: "video/mp4" }] } };
    assert.equal((await generirajVideo("pes tece", lastnik, PODATKI, { projekt: PROJEKT, fetch: lazni, prevedi, cakaj: videoCaka })).vrsta, "video");
    assert.deepEqual(new Set(google.zetoniVertex), new Set(["zeton-uporabnika"]), "tudi poizvedba o videu gre s prijavo, ki je video narocila");

    assert.equal(stanje.trajnaZavrnjena(), null);
    assert.match(await adc.vertexAccessToken(), /^zeton-storitve-/);
  });
  it("zivi pogovor: racun storitve zavrnjen ob povezavi ali takoj po njej, seja tece z uporabnikovo prijavo", async () => {
    await trajnaInObicajna();
    const ob = await lazniLive("povezava");
    assert.equal(await ob.odpri(), "pripravljena");
    assert.deepEqual(ob.zetoni, ["storitev", "zeton-uporabnika"]);
    ob.zapri();
    const po = await lazniLive("po-povezavi");
    assert.equal(await po.odpri(), "koda-1008");
    assert.equal(await po.odpri(), "pripravljena");
    assert.deepEqual(po.zetoni, ["storitev", "zeton-uporabnika"]);
    po.zapri();
    assert.equal(stanje.trajnaZavrnjena(), null);
  });
  it("govor brez obicajne prijave: zavrnitev ostane zavrnitev", async () => {
    const { sintetizirajVertex } = await import("./glas.server.ts");
    zapisiTrajno(znanKljuc().json);
    google.vsili = [{ zacetek: "POST ", odg: napaka(403, "PERMISSION_DENIED", "Permission denied"), krat: 9 }];
    await assert.rejects(sintetizirajVertex("Dober dan.", PROJEKT, { fetch: google.fetch as unknown as typeof fetch }), (e: Error & { stanje?: number }) => /glasNapaka/.test(inspect(e)));
  });
  it("omrezje pade pred narocilom kljuca: razlog je omrezje, ne »morda je ostal kljuc«", async () => {
    zapisiAdc();
    const pred = google.fetch;
    let padlo = false;
    google.fetch = async (vhod, init) => {
      const url = String(vhod instanceof URL ? vhod.href : typeof vhod === "string" ? vhod : (vhod as { url: string }).url);
      if (url.includes(":setIamPolicy")) {
        const o = await pred(vhod, init);
        padlo = true;
        adc.pozabiZeton();
        return o;
      }
      if (padlo) throw new TypeError("fetch failed");
      return pred(vhod, init);
    };
    const s = await naredi();
    assert.equal(s.trajna.razlog, "omrezje");
    assert.ok(!google.klici.some((k) => k.endsWith("/keys")), "narocilo kljuca ni slo k Googlu");
    assert.ok(!zapisiOstalih().includes("neznan.json"), "zahteva ni sla: opozorila po ponovnem zagonu ne sme biti");
  });
  it("nepreklican kljuc ostane na seznamu tudi po odjavi in ponovnem zagonu; ko Google dela, ga Lina preklice in seznam pocisti", async () => {
    zapisiAdc();
    await naredi();
    const id = podatkiTrajne().private_key_id!;
    google.vsili = [{ zacetek: "DELETE ", odg: napaka(503, "UNAVAILABLE", "ne dela"), krat: 1 }];
    await racun.pozabiGoogleRacun(lastnik, PODATKI);
    trajna.ponastaviTrajnoZaPreizkus(); // nov proces: pomnilnika ni
    assert.deepEqual((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).trajna.kljucOstal, [{ projekt: PROJEKT, racun: RACUN, id }]);
    assert.deepEqual(readdirSync(OSTALI), [`${PROJEKT}_${id}.json`]);
    assert.deepEqual(JSON.parse(readFileSync(path.join(OSTALI, `${PROJEKT}_${id}.json`), "utf8")), { projekt: PROJEKT, racun: RACUN, id }, "samo oznaka, brez skrivnosti");
    zapisiAdc();
    const s = await naredi();
    assert.deepEqual([s.trajna.faza, s.trajna.kljucOstal, google.kljuci.has(id)], ["uspeh", [], false]);
  });
  it("pokvarjen ali podtaknjen seznam: Lina ne vrze, tujega naslova ne klice in odjava uspe", async () => {
    zapisiAdc();
    mkdirSync(path.join(OSTALI, `${PROJEKT}_mapa.json`), { recursive: true });
    const id = "a".repeat(40);
    for (const ime of [`${PROJEKT}_..json`, `..%2f..%2fv3_${id}.json`, `Velik_${id}.json`, `${PROJEKT}_${id}.json.tmp`, `${PROJEKT}_${id}%2f..json`, "x", `v3.x_${id}.json`]) writeFileSync(path.join(OSTALI, ime), '[{"projekt":{"toString":1}}]');
    const s = await naredi();
    assert.deepEqual([s.trajna.faza, s.trajna.kljucOstal], ["uspeh", []]);
    const po = await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.deepEqual([po.vrstaPrijave, google.kljuci.size], ["brez", 0]);
    assert.deepEqual(google.klici.filter((k) => k.startsWith("DELETE ") && !k.includes(`/projects/${PROJEKT}/serviceAccounts/${RACUN}/keys/`)), []);
    // seznam je datoteka namesto mape: nic ne vrze
    rmSync(OSTALI, { recursive: true });
    writeFileSync(OSTALI, "x");
    assert.deepEqual((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).trajna.kljucOstal, []);
  });
  it("preklic ne caka na zeton, ki ga Google ne vrne", async () => {
    zapisiAdc();
    let izpusti: () => void = () => undefined;
    google.zetonCaka = new Promise((r) => (izpusti = r));
    // premor med preverbami zdravja je mimo: tudi ta ne sme zadrzati odgovora z gumbom »Preklici«
    const pravaUra = Date.now;
    const ura = mock.method(Date, "now", () => pravaUra() + 24 * 60 * 60_000);
    const zacetek = performance.now();
    await racun.narediTrajnoPrijavo(lastnik, PODATKI);
    const po = await racun.preklicTrajnePrijave(lastnik, PODATKI);
    ura.mock.restore();
    const trajalo = performance.now() - zacetek;
    izpusti();
    assert.equal(po.trajna.faza, "mirno");
    assert.ok(trajalo < 1_000, `preklic je trajal ${Math.round(trajalo)} ms`);
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).trajna.faza, "mirno");
  });
  it("preklic med preverbo kljuca ne caka na zeton racuna storitve", async () => {
    zapisiAdc();
    let izpusti: () => void = () => undefined;
    const k = znanKljuc();
    google.zetonCaka = new Promise((r) => (izpusti = r));
    await racun.uvoziTrajnoPrijavo(JSON.stringify(k.json), lastnik, PODATKI);
    await new Promise((r) => setTimeout(r, 50));
    const zacetek = performance.now();
    await trajna.ustaviTrajno();
    const trajalo = performance.now() - zacetek;
    izpusti();
    assert.ok(trajalo < 1_000, `preklic je trajal ${Math.round(trajalo)} ms`);
  });
  it("zagon Line sam nadaljuje prekinjeno preverbo, brez odprtih Nastavitev", async () => {
    const zagon = readFileSync(new URL("./zagon.server.ts", import.meta.url), "utf8");
    assert.match(zagon, /import\("\.\/google-trajna-prijava\.server\.ts"\)\.then\(\(m\) => m\.nadaljujTrajno\(/);
    mkdirSync(MAPA, { recursive: true });
    writeFileSync(CAKA, JSON.stringify(znanKljuc().json));
    await trajna.nadaljujTrajno(PODATKI);
    await trajna.konecTrajneZaPreizkus();
    assert.ok(existsSync(TRAJNA) && !existsSync(CAKA));
    assert.match(await adc.vertexAccessToken(), /^zeton-storitve-/);
  });
});

describe("najdbe cetrtega pregleda", () => {
  const trajnaInObicajna = async () => {
    zapisiAdc();
    zapisiTrajno(znanKljuc().json);
    assert.match(await adc.vertexAccessToken(), /^zeton-storitve-/);
    google.zetoniVertex = [];
    google.osvezitev = 0;
  };
  const drugProces = async () => {
    const drug = (await import(`./google-trajna-prijava.server.ts${"?drugi-proces"}`)) as typeof trajna;
    drug.nastaviCakanjeZaPreizkus(takoj);
    return drug;
  };
  const NE_DELA = napaka(503, "UNAVAILABLE", "ne dela");

  for (const [ime, klic] of [["pogovor", vertex], ["klic z orodji", sOrodji]] as const) {
    it(`dva hkratna klica ob odvzemu dostopa (${ime}): oba uspeta z obicajno prijavo`, async () => {
      await trajnaInObicajna();
      google.politika = { ...google.politika, bindings: [] };
      const r = await Promise.all([klic(), klic()]);
      assert.deepEqual(r.map((x) => x.ok), [true, true], JSON.stringify(r));
      assert.deepEqual([...google.zetoniVertex].sort(), ["storitev", "storitev", "zeton-uporabnika", "zeton-uporabnika"]);
    });
  }
  it("odvzet dostop: Lina trajno prijavo cez pol ure sama poskusi znova in ob vrnjeni vlogi ostane pri njej", async () => {
    await trajnaInObicajna();
    const polna = google.politika;
    google.politika = { ...polna, bindings: [] };
    await vertex();
    adc.pozabiZeton();
    assert.equal(await adc.vertexAccessToken(), "zeton-uporabnika");
    google.politika = polna;
    const pravaUra = Date.now;
    const ura = mock.method(Date, "now", () => pravaUra() + 31 * 60_000);
    try {
      adc.pozabiZeton();
      assert.equal(stanje.trajnaZavrnjena(), "dostop", "brez dokaza vmesnik ne trdi, da je trajna");
      await vertex();
      assert.equal(stanje.trajnaZavrnjena(), null);
      assert.equal(google.zetoniVertex.at(-1), "storitev");
    } finally {
      ura.mock.restore();
    }
  });
  it("odvzet dostop, ki ga po pol ure se ni: trajna spet miruje pol ure, sicer bi bil vsak klic najprej zavrnjen", async () => {
    await trajnaInObicajna();
    google.politika = { ...google.politika, bindings: [] };
    await vertex();
    const pravaUra = Date.now;
    const ura = mock.method(Date, "now", () => pravaUra() + 31 * 60_000);
    try {
      adc.pozabiZeton();
      await vertex();
      assert.deepEqual(google.zetoniVertex, ["storitev", "zeton-uporabnika", "storitev", "zeton-uporabnika"]);
      adc.pozabiZeton();
      await vertex();
      assert.equal(google.zetoniVertex.at(-1), "zeton-uporabnika");
      assert.equal(google.zetoniVertex.length, 5, "brez novega poskusa s trajno");
    } finally {
      ura.mock.restore();
    }
  });
  it("govor, ki ga racun storitve ne sme: naslednji stavki gredo takoj z uporabnikovo prijavo, brez nove osvezitve; ko ta potece, dobi novo", async () => {
    const { sintetizirajVertex } = await import("./glas.server.ts");
    await trajnaInObicajna();
    google.uporabnikovVertex = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: Buffer.alloc(4800, 1).toString("base64") } }] } }] };
    google.vsili = [{ zacetek: "POST ", odg: napaka(403, "PERMISSION_DENIED", "Permission denied"), krat: 1 }];
    google.klici = [];
    const reci = async () => assert.ok((await sintetizirajVertex("Dober dan.", PROJEKT, { fetch: google.fetch as unknown as typeof fetch })).length > 0);
    await reci();
    await reci();
    await reci();
    assert.deepEqual([google.klici.length, google.osvezitev, google.zetoniVertex], [4, 1, ["zeton-uporabnika", "zeton-uporabnika", "zeton-uporabnika"]]);
    google.vsili = [{ zacetek: "POST ", odg: napaka(401, "UNAUTHENTICATED", "potekel"), krat: 1 }, { zacetek: "POST ", odg: napaka(403, "PERMISSION_DENIED", "Permission denied"), krat: 1 }];
    await reci();
    assert.equal(google.osvezitev, 2);
  });
  it("nova prijava in odjava pozabita uporabnikov zeton, ki si ga je zapomnil govor", () => {
    for (const pozabi of [trajna.poNoviPrijavi, stanje.pozabiTrajnoStanje]) {
      stanje.zabeleziNamesto("govor", "storitev", "uporabnik");
      assert.deepEqual([stanje.zetonNamesto("govor", "storitev"), stanje.zetonNamesto("govor", "drug"), stanje.zetonNamesto("slika", "storitev")], ["uporabnik", null, null]);
      pozabi();
      assert.equal(stanje.zetonNamesto("govor", "storitev"), null);
    }
  });
  it("rezerva: zavrnjena obicajna prijava se ne zapomni, zeton, ki ni od racuna storitve, je nima, ze preklican klic ne caka", async () => {
    const { zRezervoUporabnika, doPreklica } = await import("./google-rezerva.server.ts");
    await trajnaInObicajna();
    const poslani: string[] = [];
    const zavrni = async (zeton: string) => (poslani.push(zeton), new Response("{}", { status: 403 }));
    const klic = async (zeton: string) => {
      poslani.length = 0;
      assert.equal((await zRezervoUporabnika("govor", zeton, new AbortController().signal, zavrni)).status, 403);
      return [...poslani];
    };
    const storitev = await adc.vertexAccessToken();
    assert.deepEqual(await klic(storitev), [storitev, "zeton-uporabnika"]);
    assert.deepEqual(await klic(storitev), [storitev, "zeton-uporabnika"], "drugic ne zacne z ze zavrnjenim");
    stanje.zabeleziNamesto("govor", storitev, "zeton-uporabnika");
    assert.deepEqual(await klic(storitev), ["zeton-uporabnika", storitev, "zeton-uporabnika"], "zapomnjena prijava je pravkar izgubila dostop");
    assert.deepEqual(await klic(storitev), [storitev, "zeton-uporabnika"], "zavrnjena prijava ni vec zapomnjena");
    assert.deepEqual(await klic("drug-zeton"), ["drug-zeton"]);
    await assert.rejects(doPreklica(new Promise(() => undefined), AbortSignal.abort(new Error("preklicano"))), /preklicano/);
  });
  it("govor z obicajno prijavo ob 403 poslje natanko eno zahtevo", async () => {
    const { sintetizirajVertex } = await import("./glas.server.ts");
    zapisiAdc();
    await adc.vertexAccessToken();
    google.klici = [];
    google.osvezitev = 0;
    google.vsili = [{ zacetek: "POST ", odg: napaka(403, "PERMISSION_DENIED", "Permission denied"), krat: 9 }];
    await assert.rejects(sintetizirajVertex("Dober dan.", PROJEKT, { fetch: google.fetch as unknown as typeof fetch }));
    assert.deepEqual([google.klici.length, google.osvezitev], [1, 0]);
  });
  it("401 pri govoru: naslednji klic ne dobi istega zetona iz pomnilnika", async () => {
    const { sintetizirajVertex } = await import("./glas.server.ts");
    zapisiAdc();
    await adc.vertexAccessToken();
    google.osvezitev = 0;
    google.vsili = [{ zacetek: "POST ", odg: napaka(401, "UNAUTHENTICATED", "potekel"), krat: 1 }];
    await assert.rejects(sintetizirajVertex("Dober dan.", PROJEKT, { fetch: google.fetch as unknown as typeof fetch }));
    await adc.vertexAccessToken();
    assert.equal(google.osvezitev, 1);
  });
  it("preklic slike ne caka na zeton uporabnika, ki ga Google ne vrne", async () => {
    const { ustvariSliko } = await import("./slike-generator.server.ts");
    await trajnaInObicajna();
    google.vsili = [{ zacetek: "POST ", odg: napaka(403, "PERMISSION_DENIED", "Permission denied"), krat: 1 }];
    let izpusti: () => void = () => undefined;
    google.zetonCaka = new Promise((r) => (izpusti = r));
    const preklic = new AbortController();
    const zacetek = performance.now();
    const p = ustvariSliko(PODATKI, "pes", { projekt: PROJEKT, fetch: google.fetch as unknown as typeof fetch, prevedi: async () => "a dog", signal: preklic.signal });
    setTimeout(() => preklic.abort(), 100);
    await assert.rejects(p);
    const trajalo = performance.now() - zacetek;
    izpusti();
    assert.ok(trajalo < 3_000, `preklic je trajal ${Math.round(trajalo)} ms`);
  });
  it("zivi pogovor: odlozen klic in padla povezava nista zavrnitev, naslednja seja gre spet s trajno prijavo", async () => {
    await trajnaInObicajna();
    const l = await lazniLive("brez-priprave");
    await l.odpri(true);
    await l.odpri(true);
    assert.deepEqual(l.zetoni, ["storitev", "storitev"], "klicatelj je odlozil");
    l.zapri();
    // streznik na odlozen klic odgovori s kodo zavrnitve (1008): o prijavi ne pove nicesar
    const o = await lazniLive("po-povezavi");
    await o.odpri(true);
    await o.odpri(true);
    assert.deepEqual(o.zetoni, ["storitev", "storitev"], "zaprtje po odlozitvi");
    o.zapri();
    const p = await lazniLive("padec");
    // Node 24 (paket) prekinitev najprej javi kot napako, Node 22 samo kot zaprtje 1006
    for (let i = 0; i < 2; i++) assert.match(await p.odpri(), /^(?:napaka|koda-1006)$/);
    assert.deepEqual(p.zetoni, ["storitev", "storitev"], "povezava je padla");
    p.zapri();
    for (const koda of [1000, 1005] as const) {
      const z = await lazniLive(`zapre-${koda}`);
      assert.equal(await z.odpri(), `koda-${koda}`);
      assert.equal(await z.odpri(), `koda-${koda}`);
      assert.deepEqual(z.zetoni, ["storitev", "storitev"], "navadno zaprtje brez razloga");
      z.zapri();
    }
  });
  it("zivi pogovor ob izpadu omrezja: klicatelj napako izve takoj, ne sele ko odpove se obicajna prijava", async () => {
    await trajnaInObicajna();
    let izpusti: () => void = () => undefined;
    google.zetonCaka = new Promise((r) => (izpusti = r));
    const { odpriLiveWs } = await import("./live/odjemalec.server.ts");
    const pravi = AbortSignal.timeout.bind(AbortSignal);
    const rok = mock.method(AbortSignal, "timeout", (ms: number) => pravi(ms === 3_000 ? 50 : ms));
    try {
      const seja = odpriLiveWs({ naslov: "ws://127.0.0.1:1/" })({ setup: { setup: {} }, onSporocilo: () => undefined, onZaprto: () => undefined } as never);
      const izid = await Promise.race([seja.then(() => "odprta", (e: Error) => e.message), new Promise((r) => setTimeout(() => r("se caka"), 2_000))]);
      assert.match(String(izid), /povezava|zaprto/);
    } finally {
      rok.mock.restore();
      izpusti();
    }
  });
  it("zivi pogovor: ob izteku roka povezave Lina ne poskusa se z drugo prijavo", async () => {
    await trajnaInObicajna();
    const l = await lazniLive("molci");
    // samo rok 10 s je kratek
    const prava = globalThis.setTimeout;
    const ura = mock.method(globalThis, "setTimeout", ((f: () => void, ms?: number) => prava(f, ms === 10_000 ? 50 : ms)) as typeof setTimeout);
    try {
      await assert.rejects(l.odpri(), /rok/);
      await new Promise((r) => prava(r, 50));
      assert.deepEqual(l.zetoni, ["storitev"]);
    } finally {
      ura.mock.restore();
      l.zapri();
    }
  });
  it("racun lina-vertex ima vec pravic prek skupine ali organizacije: politika jih ne pokaze, kljuc se vseeno ne vklopi in se preklice", async () => {
    zapisiAdc();
    google.prekSkupine = ["storage.buckets.list"];
    const s = await naredi();
    assert.deepEqual([s.vrstaPrijave, s.trajna.razlog, google.kljuci.size, s.trajna.kljucOstal], ["zacasna", "vloge", 0, []]);
  });
  it("preverbe pravic Google ne dovoli: prijava vseeno uspe; kljuca od skrbnika Lina ne presoja", async () => {
    zapisiAdc();
    google.vsili = [{ zacetek: `POST cloudresourcemanager.googleapis.com/v1/projects/${PROJEKT}:testIamPermissions`, odg: napaka(403, "PERMISSION_DENIED", "denied"), krat: 9 }];
    assert.equal((await naredi()).vrstaPrijave, "trajna");
    google.vsili = [];
    google.prekSkupine = ["storage.buckets.list"];
    await racun.uvoziTrajnoPrijavo(JSON.stringify(znanKljuc().json), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    assert.equal((await racun.stanjeGoogleRacuna(lastnik, PODATKI)).trajna.faza, "uspeh");
  });
  it("uvozen kljuc brez prijave v Lino: prijave drugega orodja na racunalniku Lina ne uporabi", async () => {
    const tuja = path.join(PODATKI, "tuja-prijava.json");
    writeFileSync(tuja, JSON.stringify({ type: "authorized_user", client_id: "x.apps.googleusercontent.com", client_secret: "x", refresh_token: "tuj" }));
    process.env.GOOGLE_APPLICATION_CREDENTIALS = tuja;
    try {
      zapisiTrajno(znanKljuc().json);
      google.osvezitev = 0;
      await assert.rejects(trajna.zetonUporabnika(PODATKI), new Error(stanje.ADC_MANJKA));
      assert.equal(google.osvezitev, 0);
    } finally {
      delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
      rmSync(tuja, { force: true });
    }
  });
  it("podtaknjena oznaka »naredila Lina« na kljucu drugega racuna: Lina ga pri Googlu ne brise", async () => {
    zapisiAdc();
    const k = znanKljuc();
    google.racuni.add(`skrbnik@${PROJEKT}.iam.gserviceaccount.com`);
    writeFileSync(CAKA, JSON.stringify({ ...k.json, lina_ustvarila: true }));
    google.vsili = [{ zacetek: "POST aiplatform", odg: napaka(404, "NOT_FOUND", "ni modela"), krat: 9 }];
    await trajna.nadaljujTrajno(PODATKI);
    await trajna.konecTrajneZaPreizkus();
    await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.ok(google.kljuci.has(k.id));
    assert.deepEqual(google.klici.filter((x) => x.startsWith("DELETE")), []);
  });
  it("dva procesa Line hkrati ne moreta preklicati vsak svojega kljuca: na seznamu sta oba", async () => {
    const drug = await drugProces();
    zapisiAdc();
    google.racuni.add(RACUN);
    const [prvi, drugi] = [1, 2].map(() => znanKljuc({ racun: RACUN, vloga: false }));
    google.vsili = [{ zacetek: "DELETE ", odg: NE_DELA, krat: 9 }];
    const pred = google.fetch;
    let cakajoca = 0;
    let izpusti: () => void = () => undefined;
    const vrata = new Promise<void>((r) => (izpusti = r));
    google.fetch = async (vhod, init = {}) => {
      if (init.method === "DELETE" && ++cakajoca <= 2) {
        if (cakajoca === 2) izpusti();
        await vrata;
      }
      return pred(vhod, init);
    };
    zapisiTrajno({ ...prvi!.json, lina_ustvarila: true });
    const a = trajna.prekliciTrajno(PODATKI);
    while (cakajoca < 1) await new Promise((r) => setImmediate(r));
    zapisiTrajno({ ...drugi!.json, lina_ustvarila: true });
    await Promise.all([a, drug.prekliciTrajno(PODATKI)]);
    assert.deepEqual((await trajna.stanjeTrajne(PODATKI)).kljucOstal.map((k) => k.id).sort(), [prvi!.id, drugi!.id].sort());
  });
  it("zapisa o nepreklicanem kljucu ni mogoce narediti: dnevnik pove oznako brez projekta, postopek pa se vseeno konca z razlogom", async () => {
    zapisiAdc();
    writeFileSync(OSTALI, "ni mapa");
    google.vsili = [{ zacetek: "DELETE ", odg: NE_DELA, krat: 9 }];
    google.prekSkupine = ["storage.buckets.list"];
    const vrstice: string[] = [];
    const dnevnik = mock.method(console, "error", (v: unknown) => {
      vrstice.push(String(v));
      if (/ni preklican/.test(String(v))) throw new Error("tudi dnevnika ni");
    });
    try {
      const s = await naredi();
      assert.deepEqual([s.trajna.faza, s.trajna.razlog], ["napaka", "neznano"]);
    } finally {
      dnevnik.mock.restore();
    }
    const v = vrstice.find((x) => x.includes("ni preklican"));
    assert.ok(v?.includes([...google.kljuci.keys()][0]!), JSON.stringify(vrstice));
    assert.ok(!vrstice.join().includes(PROJEKT));
  });
  it("cakajoco datoteko odstrani druga Lina, obicajna prijava pa velja: razlog ni »prijava«, kljuc se preklice", async () => {
    zapisiAdc();
    google.medPreverbo = () => rmSync(CAKA, { force: true });
    const s = await naredi();
    assert.deepEqual([s.vrstaPrijave, s.trajna.faza, s.trajna.razlog, google.kljuci.size], ["zacasna", "napaka", "neznano", 0]);
  });
  it("druga Lina je kljuc ze vklopila, tukajsnja preverba pa pade: kljuc ostane in izid je uspeh", async () => {
    zapisiAdc();
    google.zamikVloge = 1;
    google.medPreverbo = () => {
      google.medPreverbo = null;
      writeFileSync(TRAJNA, readFileSync(CAKA));
      google.vsili = [{ zacetek: "POST aiplatform", odg: napaka(404, "NOT_FOUND", "ni modela"), krat: 1 }];
    };
    const s = await naredi();
    assert.deepEqual([s.vrstaPrijave, s.trajna.faza, google.kljuci.size], ["trajna", "uspeh", 1]);
  });
  it("odjava znova poskusi preklicati kljuce s seznama; ob nedosegljivem Googlu samo enega, sicer najvec 20 naenkrat", async () => {
    google.racuni.add(RACUN);
    const napolni = () => {
      zapisiAdc();
      mkdirSync(OSTALI, { recursive: true });
      for (let i = 0; i < 25; i++) writeFileSync(path.join(OSTALI, `${PROJEKT}_${String(i).padStart(16, "0")}.json`), "{}");
      google.klici = [];
    };
    const brisanj = () => google.klici.filter((k) => k.startsWith("DELETE ")).length;
    napolni();
    const pred = google.fetch;
    let poskusov = 0;
    google.fetch = async (vhod, init = {}) => {
      if (init.method !== "DELETE") return pred(vhod, init);
      poskusov += 1;
      throw new TypeError("fetch failed");
    };
    await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.deepEqual([poskusov, readdirSync(OSTALI).length], [1, 25]);
    google.fetch = pred;
    napolni();
    await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.deepEqual([brisanj(), readdirSync(OSTALI).length], [20, 5], "404 pomeni, da kljuca ni vec");
  });
});

describe("najdbe petega pregleda", () => {
  const PREVERBA_PRAVIC = `POST cloudresourcemanager.googleapis.com/v1/projects/${PROJEKT}:testIamPermissions`;
  const ne_dela = napaka(503, "UNAVAILABLE", "ne dela");

  it("preverba sirsih pravic za hip ne dela: Lina jo ponovi in kljuca s prevec pravicami ne vklopi", async () => {
    zapisiAdc();
    google.prekSkupine = ["storage.buckets.list"];
    google.vsili = [{ zacetek: PREVERBA_PRAVIC, odg: ne_dela, krat: 1 }];
    const s = await naredi();
    assert.deepEqual([s.vrstaPrijave, s.trajna.razlog, google.kljuci.size], ["zacasna", "vloge", 0]);
  });
  it("preverba sirsih pravic do konca ne odgovori: kljuc se ne vklopi, razlog je omrezje", async () => {
    zapisiAdc();
    google.vsili = [{ zacetek: PREVERBA_PRAVIC, odg: ne_dela, krat: 9_999 }];
    const s = await naredi();
    assert.deepEqual([s.vrstaPrijave, s.trajna.razlog, google.kljuci.size, existsSync(TRAJNA)], ["zacasna", "omrezje", 0, false]);
  });
  it("kljuc v rabi ima ob ponovni preverbi prevec pravic: Lina ga preklice in dela z obicajno prijavo", async () => {
    zapisiAdc();
    await naredi();
    assert.match(await adc.vertexAccessToken(), /^zeton-storitve-/);
    google.prekSkupine = ["storage.buckets.list"];
    await racun.uvoziTrajnoPrijavo(readFileSync(TRAJNA, "utf8"), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.vrstaPrijave, s.trajna.razlog, google.kljuci.size, existsSync(TRAJNA)], ["zacasna", "vloge", 0, false]);
    assert.equal(await adc.vertexAccessToken(), "zeton-uporabnika", "zeton preklicanega kljuca ne ostane v pomnilniku");
  });
  it("kljuc v rabi ima prevec pravic med klicem: prijava se zamenja sele po koncu klica", async () => {
    zapisiAdc();
    await naredi();
    google.prekSkupine = ["storage.buckets.list"];
    google.medPreverbo = () => aktivniKlici.set(PODATKI, {} as never);
    const medKlicem: [boolean, number][] = [];
    trajna.nastaviCakanjeZaPreizkus(async () => {
      if (!aktivniKlici.has(PODATKI)) return;
      medKlicem.push([existsSync(TRAJNA), google.kljuci.size]);
      if (medKlicem.length === 3) aktivniKlici.delete(PODATKI);
    });
    try {
      await racun.uvoziTrajnoPrijavo(readFileSync(TRAJNA, "utf8"), lastnik, PODATKI);
      await trajna.konecTrajneZaPreizkus();
    } finally {
      aktivniKlici.delete(PODATKI);
      trajna.nastaviCakanjeZaPreizkus(takoj);
    }
    assert.deepEqual([medKlicem, existsSync(TRAJNA), google.kljuci.size], [Array(3).fill([true, 1]), false, 0]);
  });
  it("kljuca s prevec pravicami ni mogoce izbrisati z diska: pri Googlu se vseeno preklice", { skip: process.getuid?.() === 0 }, async () => {
    zapisiAdc();
    await naredi();
    google.prekSkupine = ["storage.buckets.list"];
    google.medPreverbo = () => chmodSync(path.dirname(TRAJNA), 0o500);
    try {
      await racun.uvoziTrajnoPrijavo(readFileSync(TRAJNA, "utf8"), lastnik, PODATKI);
      await trajna.konecTrajneZaPreizkus();
      assert.deepEqual([google.kljuci.size, (await racun.stanjeGoogleRacuna(lastnik, PODATKI)).trajna.razlog], [0, "vloge"]);
    } finally {
      chmodSync(path.dirname(TRAJNA), 0o700);
    }
  });
  it("med cakanjem na konec klica drug proces zamenja kljuc: novi ostane", async () => {
    zapisiAdc();
    await naredi();
    const drugi = znanKljuc();
    google.prekSkupine = ["storage.buckets.list"];
    google.medPreverbo = () => aktivniKlici.set(PODATKI, {} as never);
    const stari = readFileSync(TRAJNA, "utf8");
    trajna.nastaviCakanjeZaPreizkus(async () => {
      if (!aktivniKlici.has(PODATKI)) return;
      zapisiTrajno(drugi.json);
      aktivniKlici.delete(PODATKI);
    });
    try {
      await racun.uvoziTrajnoPrijavo(stari, lastnik, PODATKI);
      await trajna.konecTrajneZaPreizkus();
    } finally {
      aktivniKlici.delete(PODATKI);
      trajna.nastaviCakanjeZaPreizkus(takoj);
    }
    assert.equal(JSON.parse(readFileSync(TRAJNA, "utf8")).private_key_id, drugi.json.private_key_id);
    assert.ok(!google.kljuci.has(JSON.parse(stari).private_key_id), "stari je pri Googlu preklican");
  });
  it("uporabnik preklice cakanje na konec klica: kljuc s prevec pravicami se odstrani in razlog ostane viden", async () => {
    zapisiAdc();
    await naredi();
    google.prekSkupine = ["storage.buckets.list"];
    google.medPreverbo = () => aktivniKlici.set(PODATKI, {} as never);
    let preklic: Promise<void> | null = null;
    trajna.nastaviCakanjeZaPreizkus(async (_ms, signal) => {
      if (aktivniKlici.has(PODATKI)) preklic ??= trajna.ustaviTrajno();
      signal?.throwIfAborted();
    });
    try {
      await racun.uvoziTrajnoPrijavo(readFileSync(TRAJNA, "utf8"), lastnik, PODATKI);
      await trajna.konecTrajneZaPreizkus();
      await preklic;
    } finally {
      aktivniKlici.delete(PODATKI);
      trajna.nastaviCakanjeZaPreizkus(takoj);
    }
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.trajna.razlog, existsSync(TRAJNA), google.kljuci.size], ["vloge", false, 0]);
  });
  it("opozorilo o neznanem kljucu: cas se vidi takoj tudi ob zavrnjeni prijavi, med preverbo ga ni, uporabnik ga potrdi", async () => {
    zapisiAdc();
    await naredi();
    let medPreverbo: string[] | null = null;
    google.medPreverbo = () => (medPreverbo = readdirSync(OSTALI));
    trajna.ponastaviTrajnoZaPreizkus();
    rmSync(TRAJNA);
    await naredi();
    google.medPreverbo = null;
    assert.deepEqual(medPreverbo, [], "kljuc je znan in na disku, zapisa ni vec");
    stanje.zabeleziTrajnoZavrnjeno("dostop");
    const pravi = google.fetch;
    google.fetch = async (vhod, init = {}) => {
      const o = await pravi(vhod, init);
      if (init.method === "POST" && String(vhod).endsWith("/keys")) throw new TypeError("fetch failed");
      return o;
    };
    const s = await naredi();
    google.fetch = pravi;
    assert.equal(s.trajna.razlog, "kljuc-neznan");
    assert.match(s.trajna.koda ?? "", new RegExp(`^${PROJEKT}, `));
    trajna.ponastaviTrajnoZaPreizkus();
    stanje.pozabiTrajnoStanje();
    const po = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([po.vrstaPrijave, po.trajna.razlog], ["trajna", "kljuc-neznan"]);
    await assert.rejects(racun.potrdiNeznanKljucGoogla("napacen", PODATKI));
    assert.deepEqual(zapisiOstalih(), ["neznan.json"], "brez lastnika ostane");
    const potrjeno = await racun.potrdiNeznanKljucGoogla(lastnik, PODATKI);
    assert.deepEqual([potrjeno.trajna.razlog, potrjeno.trajna.faza, readdirSync(OSTALI)], [null, "mirno", []]);
  });
  it("odjava v drugem procesu Line: zapomnjeni uporabnikov zeton se ne uporabi vec", async () => {
    const { zRezervoUporabnika } = await import("./google-rezerva.server.ts");
    zapisiAdc();
    await naredi();
    const storitev = await adc.vertexAccessToken();
    const poslani: string[] = [];
    const poslji = async (zeton: string) => (poslani.push(zeton), new Response("{}", { status: zeton === storitev ? 403 : 200 }));
    const klic = () => zRezervoUporabnika("govor", storitev, new AbortController().signal, poslji);
    await klic();
    await klic();
    assert.deepEqual(poslani, [storitev, "zeton-uporabnika", "zeton-uporabnika"]);
    poslani.length = 0;
    rmSync(ADC);
    assert.equal((await klic()).status, 403);
    assert.deepEqual(poslani, [storitev]);
  });
  it("zapisa o nepreklicanem kljucu ni mogoce narediti: uporabnik ga vseeno vidi, po uspelem preklicu izgine", async () => {
    zapisiAdc();
    writeFileSync(OSTALI, "ni mapa");
    google.vsili = [{ zacetek: "DELETE ", odg: ne_dela, krat: 1 }];
    google.prekSkupine = ["storage.buckets.list"];
    const dnevnik = mock.method(console, "error", () => undefined);
    try {
      const s = await naredi();
      assert.deepEqual(s.trajna.kljucOstal, [{ projekt: PROJEKT, racun: RACUN, id: [...google.kljuci.keys()][0] }]);
    } finally {
      dnevnik.mock.restore();
    }
    google.prekSkupine = [];
    assert.deepEqual([(await naredi()).trajna.kljucOstal, google.kljuci.size], [[], 1]);
  });
  it("odgovor z novim kljucem se izgubi: opozorilo s projektom in casom ostane po ponovnem zagonu, do novega poskusa", async () => {
    zapisiAdc();
    const pravi = google.fetch;
    google.fetch = async (vhod, init = {}) => {
      const o = await pravi(vhod, init);
      if (init.method === "POST" && String(vhod).endsWith("/keys")) throw new TypeError("fetch failed");
      return o;
    };
    const oblika = new RegExp(`^${PROJEKT}, \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d$`);
    const prej = await naredi();
    assert.deepEqual([prej.trajna.faza, prej.trajna.razlog], ["napaka", "kljuc-neznan"]);
    assert.match(prej.trajna.koda ?? "", oblika);
    google.fetch = pravi;
    trajna.ponastaviTrajnoZaPreizkus(); // nov proces: pomnilnika ni
    const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
    assert.deepEqual([s.trajna.faza, s.trajna.razlog, s.trajna.koda], ["napaka", "kljuc-neznan", prej.trajna.koda]);
    assert.deepEqual([(await naredi()).trajna.razlog, readdirSync(OSTALI)], [null, []], "nov poskus ga zamenja");
  });
  it("Google naredi kljuc in odgovori z napako ali brez kljuca: opozorilo ostane; ko odgovor pove id, ga Lina preklice", async () => {
    const pravi = google.fetch;
    const primeri: [string, () => Response, string, number, string[]][] = [
      ["504", () => Response.json(napaka(504, "DEADLINE_EXCEEDED", "prepozno").json, { status: 504 }), "kljuc-neznan", 1, ["neznan.json"]],
      ["403: kljuca ni", () => Response.json(napaka(403, "PERMISSION_DENIED", "ne").json, { status: 403 }), "pravice", 1, []],
      ["200 brez kljuca in id", () => Response.json({}), "kljuc-neznan", 1, ["neznan.json"]],
      ["200 brez kljuca, z id", () => Response.json({ name: `projects/x/serviceAccounts/y/keys/${[...google.kljuci.keys()][0]}` }), "neznano", 0, []],
    ];
    for (const [ime, odgovor, razlog, zivih, zapisi] of primeri) {
      zapisiAdc();
      google.kljuci.clear();
      rmSync(OSTALI, { recursive: true, force: true });
      google.fetch = async (vhod, init = {}) => {
        const o = await pravi(vhod, init);
        return init.method === "POST" && String(vhod).endsWith("/keys") ? odgovor() : o;
      };
      const s = await naredi();
      google.fetch = pravi;
      assert.deepEqual([s.trajna.razlog, google.kljuci.size, zapisiOstalih()], [razlog, zivih, zapisi], ime);
    }
    google.kljuci.clear();
    assert.deepEqual([(await naredi()).trajna.razlog, readdirSync(OSTALI)], [null, []]);
  });
  it("kljuca ni mogoce zapisati na disk: Lina ga preklice, opozorila o neznanem kljucu ni", async () => {
    zapisiAdc();
    mkdirSync(CAKA, { recursive: true });
    const s = await naredi();
    rmdirSync(CAKA);
    assert.deepEqual([s.trajna.razlog, google.kljuci.size, readdirSync(OSTALI)], ["neznano", 0, []]);
  });
  it("neuspel uvoz kopije Lininega kljuca ne izbrise opozorila o prejsnjem narocilu brez odgovora", async () => {
    zapisiAdc();
    await naredi();
    const kopija = { ...JSON.parse(readFileSync(TRAJNA, "utf8")), private_key: novPar().zasebni };
    const pravi = google.fetch;
    google.fetch = async (vhod, init = {}) => (init.method === "POST" && String(vhod).endsWith("/keys") ? Response.json({}, { status: 500 }) : pravi(vhod, init));
    try {
      assert.equal((await naredi()).trajna.razlog, "kljuc-neznan");
    } finally {
      google.fetch = pravi;
    }
    const pred = readdirSync(OSTALI);
    assert.equal(pred.length, 1);
    await racun.uvoziTrajnoPrijavo(JSON.stringify(kopija), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    assert.deepEqual(readdirSync(OSTALI).filter((i) => i.startsWith("neznan")), pred);
  });
  it("opozorilo o neznanem kljucu ne zakrije zavrnjene prijave; uspesen uvoz ga pocisti, odjava ne", async () => {
    zapisiAdc();
    await naredi();
    const kopija = readFileSync(TRAJNA, "utf8");
    const zapis = () => writeFileSync(path.join(OSTALI, "neznan.json"), '{"projekt":"moj-projekt-12","cas":"2026-12-26 14:30"}');
    const razlog = async () => (await racun.stanjeGoogleRacuna(lastnik, PODATKI)).trajna.razlog;
    trajna.ponastaviTrajnoZaPreizkus();
    zapis();
    assert.equal(await razlog(), "kljuc-neznan");
    stanje.zabeleziTrajnoZavrnjeno("dostop");
    assert.equal(await razlog(), "dostop");
    await racun.uvoziTrajnoPrijavo(kopija, lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    assert.deepEqual([await razlog(), readdirSync(OSTALI)], [null, []], "uvoz");
    zapis();
    await racun.uvoziTrajnoPrijavo(JSON.stringify(znanKljuc().json), lastnik, PODATKI);
    await trajna.konecTrajneZaPreizkus();
    assert.deepEqual([await razlog(), readdirSync(OSTALI)], [null, []], "uvoz kljuca od skrbnika");
    trajna.ponastaviTrajnoZaPreizkus();
    zapis();
    assert.equal(await razlog(), "kljuc-neznan");
    await racun.pozabiGoogleRacun(lastnik, PODATKI);
    assert.equal(await razlog(), "kljuc-neznan", "po odjavi mora uporabnik zanj se vedeti");
    zapisiAdc();
    assert.deepEqual([(await naredi()).trajna.razlog, readdirSync(OSTALI)], [null, []], "nov uspeh");
  });
  it("zavrnjeno drugo narocilo ne izbrise opozorila o prvem; zapisa zivega drugega procesa Line se ne pokaze in ne izbrise", async () => {
    const pravi = google.fetch;
    const narocilo = async (o: Response) => {
      google.fetch = async (vhod, init = {}) => (init.method === "POST" && String(vhod).endsWith("/keys") ? o : pravi(vhod, init));
      try {
        return (await naredi()).trajna.razlog;
      } finally {
        google.fetch = pravi;
      }
    };
    const razlog = async () => {
      trajna.ponastaviTrajnoZaPreizkus();
      return (await racun.stanjeGoogleRacuna(lastnik, PODATKI)).trajna.razlog;
    };
    zapisiAdc();
    assert.equal(await narocilo(Response.json({}, { status: 500 })), "kljuc-neznan");
    assert.equal(await narocilo(Response.json(napaka(429, "RESOURCE_EXHAUSTED", "prevec kljucev").json, { status: 429 })), "kljuci");
    assert.equal(await razlog(), "kljuc-neznan", "prvi kljuc je se vedno lahko pri Googlu");
    const tuj = `neznan-${process.ppid}-0a1b2c3d.json`;
    writeFileSync(path.join(OSTALI, tuj), "{}");
    await racun.potrdiNeznanKljucGoogla(lastnik, PODATKI);
    assert.deepEqual([await razlog(), readdirSync(OSTALI)], [null, [tuj]], "drug proces na odgovor morda se caka");
    assert.deepEqual([(await naredi()).trajna.razlog, readdirSync(OSTALI)], [null, [tuj]]);
    // proces drugega uporabnika (pid 1) ni Lina s to mapo: pid je po ponovnem zagonu dobil drug program
    if (process.platform === "linux" && process.getuid?.() !== 0) {
      renameSync(path.join(OSTALI, tuj), path.join(OSTALI, "neznan-1-0a1b2c3d.json"));
      assert.equal(await razlog(), "kljuc-neznan");
      renameSync(path.join(OSTALI, "neznan-1-0a1b2c3d.json"), path.join(OSTALI, tuj));
    }
    // procesa ni vec: narocilo je ostalo brez odgovora
    renameSync(path.join(OSTALI, tuj), path.join(OSTALI, "neznan-4194999-0a1b2c3d.json"));
    assert.equal(await razlog(), "kljuc-neznan");
  });
  it("kljuca ni mogoce ne shraniti ne preklicati ne zapisati na seznam: zapis o narocilu ostane", async () => {
    zapisiAdc();
    mkdirSync(CAKA, { recursive: true });
    const pravi = google.fetch;
    google.fetch = async (vhod, init = {}) => {
      if (init.method !== "DELETE") return pravi(vhod, init);
      for (const id of google.kljuci.keys()) mkdirSync(path.join(OSTALI, `${PROJEKT}_${id}.json`), { recursive: true });
      return Response.json({}, { status: 503 });
    };
    const dnevnik = mock.method(console, "error", () => undefined);
    try {
      await naredi();
      assert.equal(dnevnik.mock.callCount(), 1, "zapis na seznam ni uspel");
      assert.ok(zapisiOstalih().includes("neznan.json"));
    } finally {
      google.fetch = pravi;
      dnevnik.mock.restore();
      rmdirSync(CAKA);
      rmSync(OSTALI, { recursive: true });
    }
  });
  it("dva procesa zapiseta nov kljuc hkrati: kljuc, ki ni ostal v rabi, je pri Googlu preklican", async () => {
    zapisiAdc();
    const drugi = znanKljuc();
    let zapisano = false;
    trajna.nastaviCakanjeZaPreizkus(async (ms) => {
      await takoj(ms);
      // drug proces je stari kljuc prebral pred nasim zapisom, svojega pa zapise za njim
      if (ms === 250 && !zapisano) (zapisano = true), zapisiTrajno(drugi.json);
    });
    try {
      await naredi();
    } finally {
      trajna.nastaviCakanjeZaPreizkus(takoj);
    }
    assert.ok(zapisano);
    assert.deepEqual([podatkiTrajne().private_key_id, google.kljuci.has(String(drugi.json.private_key_id)), google.kljuci.size], [drugi.json.private_key_id, true, 1]);
  });
  it("kljuc s prevec pravicami, ki ga je medtem vklopil drug proces, se vseeno odstrani in preklice", async () => {
    zapisiAdc();
    google.prekSkupine = ["storage.buckets.list"];
    google.medPreverbo = () => existsSync(CAKA) && writeFileSync(TRAJNA, readFileSync(CAKA));
    try {
      const s = await naredi();
      assert.deepEqual([s.trajna.razlog, existsSync(TRAJNA), google.kljuci.size], ["vloge", false, 0]);
    } finally {
      google.medPreverbo = null;
      google.prekSkupine = [];
    }
  });
  it("Lina se zapre, medtem ko Google dela kljuc: po zagonu pove, da je kljuc lahko ostal; pokvarjen zapis ne vrze", async () => {
    zapisiAdc();
    const pravi = google.fetch;
    let ob = "";
    google.fetch = async (vhod, init = {}) => {
      if (init.method === "POST" && String(vhod).endsWith("/keys")) ob = zapisiOstalih().join();
      return pravi(vhod, init);
    };
    await naredi();
    assert.equal(ob, "neznan.json", "zapis je na disku pred zahtevo");
    assert.deepEqual(readdirSync(OSTALI), [], "Google je odgovoril: zapisa ni vec");
    for (const [vsebina, razlogZdaj] of [['{"projekt":"moj-projekt-12","cas":"2026-12-26 14:30"}', "kljuc-neznan"], ['{"projekt":["x"],"cas":5}', "kljuc-neznan"], ["ni json", "kljuc-neznan"]] as const) {
      trajna.ponastaviTrajnoZaPreizkus();
      writeFileSync(path.join(OSTALI, "neznan.json"), vsebina);
      const s = await racun.stanjeGoogleRacuna(lastnik, PODATKI);
      assert.deepEqual([s.trajna.razlog, s.trajna.koda], [razlogZdaj, vsebina.includes("cas\":\"2026") ? "moj-projekt-12, 2026-12-26 14:30" : null], vsebina);
    }
  });
  it("kljuci, ki jih Google trajno zavraca, ne zasedejo mesta drugim: na vrsto pridejo vsi", async () => {
    google.racuni.add(RACUN);
    zapisiAdc();
    mkdirSync(OSTALI, { recursive: true });
    const id = (i: number) => String(i).padStart(16, "0");
    for (let i = 0; i < 25; i++) {
      const pot = path.join(OSTALI, `${PROJEKT}_${id(i)}.json`);
      writeFileSync(pot, "{}");
      utimesSync(pot, 1_000 + i, 1_000 + i);
    }
    const pred = google.fetch;
    const brisani = new Set<string>();
    google.fetch = async (vhod, init = {}) => {
      if (init.method !== "DELETE") return pred(vhod, init);
      brisani.add(String(vhod).slice(-16));
      return new Response(JSON.stringify({ error: { code: 403, status: "PERMISSION_DENIED", message: "denied" } }), { status: 403 });
    };
    await trajna.prekliciTrajno(PODATKI);
    assert.equal(brisani.size, 20);
    await trajna.prekliciTrajno(PODATKI);
    assert.equal(brisani.size, 25);
  });
  it("Google na preklic odgovarja pocasi: odjava ne caka vseh 20 kljucev", async () => {
    google.racuni.add(RACUN);
    zapisiAdc();
    mkdirSync(OSTALI, { recursive: true });
    for (let i = 0; i < 20; i++) writeFileSync(path.join(OSTALI, `${PROJEKT}_${String(i).padStart(16, "0")}.json`), "{}");
    let zdaj = performance.now();
    const ura = mock.method(performance, "now", () => zdaj);
    const pred = google.fetch;
    let poskusov = 0;
    google.fetch = async (vhod, init = {}) => {
      if (init.method !== "DELETE") return pred(vhod, init);
      poskusov += 1;
      zdaj += 20_000;
      return new Response("{}", { status: 503 });
    };
    try {
      await trajna.prekliciTrajno(PODATKI);
    } finally {
      ura.mock.restore();
    }
    assert.ok(poskusov >= 2 && poskusov <= 4, String(poskusov));
  });
});
