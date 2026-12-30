import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pocakaj } from "node:timers/promises";
import { GoogleAuth } from "google-auth-library";
import { obnoviOsvezevanjePoMenjavi, pozabiZeton, vertexAccessToken } from "./adc.server.ts";
import { klicTece } from "./aktivni-klic.ts";
import { beriKljuc, KljucStoritve, preberiKljuc } from "./google-kljuc-storitve.server.ts";
import { adcDatotekaLine, adcUporabnika, mapaPrijave, nastavitveVertex, potTrajne, shranjeniProjekti } from "./google-poti.server.ts";
import { ADC_MANJKA, jeNapakaPrijave, pozabiNamesto, trajnaZavrnjena, vrstaNapakePrijave, zabeleziTrajnoZavrnjeno, zabeleziZdravjePrijave, zabeleziZetonStoritve } from "./google-prijava-stanje.ts";
import { doPreklica } from "./google-rezerva.server.ts";
import { teloZMejo } from "./mediji-opis.server.ts";
import { samoMojeNaprave } from "./moje-naprave.server.ts";
import { gcpProject, httpsFetch, providerRequest } from "./providers.ts";
import { writeJson } from "./store.server.ts";
import { DEFAULT_BRAIN_MODELS } from "./types.ts";

export { preberiKljuc };

/**
 * Trajna prijava Google (lastnik 26. 12. 2026): en klik, Lina v uporabnikovem projektu naredi racun storitve lina-vertex s samo eno
 * vlogo (Vertex AI User) in njegov kljuc, ki ne potece kot uporabnikova prijava. Klici gredo prek REST z uporabnikovim zetonom.
 * - Potrebne vmesnike (samo VMESNIKI) vklopi Lina sama, ko Google pove, da so izklopljeni (lastnik 26. 12. 2026).
 * - Preklop sele, ko Vertex s tem kljucem res odgovori: vloga se pri Googlu uveljavlja obicajno 2 minuti, lahko 7 ali vec.
 * - Ob vsaki napaki ostane prejsnja prijava, novi kljuc pa Lina pri Googlu preklice. Kljuca racunu s sirsimi pravicami ne naredi.
 * - Kljuc nikoli ne gre v napako, dnevnik, stanje za vmesnik ali uskladitev naprav; v vmesnik gre samo koda razloga.
 */
export const RACUN_LINE = "lina-vertex";
export const VLOGA_LINE = "roles/aiplatform.user";
const VMESNIKI = ["iam.googleapis.com", "cloudresourcemanager.googleapis.com", "aiplatform.googleapis.com"];
const OBSEG = "https://www.googleapis.com/auth/cloud-platform";
const PREMOR_MS = 10_000;
const ROK_UVELJAVITVE_MS = 10 * 60_000;
/** Preklop pocaka na konec klica; ce se konec klica izgubi, po tem casu preklopi vseeno (nov zeton klic samo upocasni). */
const NAJDALJSI_KLIC_MS = 60 * 60_000;
/** Nov kljuc Google sprejme sele cez cas (dokumentacija: minuta ali vec); do takrat zavrnitev ni dokoncna. */
const ROK_NOVEGA_KLJUCA_MS = 2 * 60_000;
const ROK_ZETONA_MS = 15_000;
const ROK_KLICA_MS = 20_000;
const NAJVEC_BAJTOV_ODGOVORA = 1024 * 1024;

export type RazlogTrajne =
  | "pravice" | "vloge" | "organizacija" | "placevanje" | "kljuci" | "vmesnik" | "uveljavitev" | "model"
  | "prijava" | "omrezje" | "projekt" | "projekt-kljuca" | "kljuc-neznan" | "neveljaven" | "zavrnjen" | "dostop" | "moje-naprave" | "neznano";

/** Kljuc pri Googlu, brez skrivnosti. */
type OznakaKljuca = { projekt: string; racun: string; id: string };

export type StanjeTrajne = {
  /** tece = ureja pri Googlu; caka = kljuc je narejen, Google ga se ni sprejel. */
  faza: "mirno" | "tece" | "caka" | "uspeh" | "napaka";
  razlog: RazlogTrajne | null;
  /** Kje je Google klic zavrnil (storitev in koda), za iskanje vzroka; brez Googlovega besedila. Pri kljuc-neznan projekt in cas. */
  koda: string | null;
  projekt: string | null;
  /** Kljuci, ki jih pri Googlu ni bilo mogoce preklicati: Lina poskusi znova ob naslednji vzpostavitvi ali odjavi, sicer jih izbrise uporabnik. */
  kljucOstal: OznakaKljuca[];
};

type Potek = Omit<StanjeTrajne, "kljucOstal">;
const MIRNO: Potek = { faza: "mirno", razlog: null, koda: null, projekt: null };
let stanje: Potek = MIRNO;
/** Shranjeni projekti, pri katerih je nastala napaka: ob drugih ne pove vec nicesar. */
let napakaZa = "";
/** Google je uporabnikovo prijavo zavrnil, medtem ko klici tecejo s trajno: brez te oznake uporabnik ne bi izvedel, zakaj ni projektov. */
let uporabnikPotekel = false;
let tek: { prekinitev: AbortController; p: Promise<void> } | null = null;

type Cakanje = (ms: number, signal?: AbortSignal) => Promise<void>;
let cakaj: Cakanje = (ms, signal) => pocakaj(ms, undefined, { signal, ref: false });

class NapakaTrajne extends Error {
  readonly razlog: RazlogTrajne;
  readonly koda: string | null;
  /** Zahteva je morda ze prisla do Googla. */
  poslano = false;
  constructor(razlog: RazlogTrajne, koda: string | null = null) {
    super(`Trajna prijava: ${razlog}`);
    this.razlog = razlog;
    this.koda = koda;
  }
}

type OdgovorGoogla = { status: number; json: Record<string, unknown> };
type NapakaJson = { status?: unknown; message?: unknown; details?: unknown };

const napakaGoogla = (o: OdgovorGoogla): NapakaJson => (o.json.error && typeof o.json.error === "object" ? (o.json.error as NapakaJson) : {});
const podrobnosti = (o: OdgovorGoogla): { reason?: unknown; metadata?: { service?: unknown } }[] => {
  const d = napakaGoogla(o).details;
  return Array.isArray(d) ? d.filter((x) => x && typeof x === "object") : [];
};
const jeIzklopljen = (o: OdgovorGoogla): boolean => podrobnosti(o).some((d) => d.reason === "SERVICE_DISABLED");
/** Ime izklopljenega vmesnika, ce ga Lina sme vklopiti; drugih nikoli. */
const izklopljenVmesnik = (o: OdgovorGoogla): string | null => {
  const s = podrobnosti(o).find((d) => d.reason === "SERVICE_DISABLED")?.metadata?.service;
  return typeof s === "string" && VMESNIKI.includes(s) ? s : null;
};

/** Projekt brez placevanja: ErrorInfo BILLING_DISABLED (google/api/error_reason.proto), pri vklopu vmesnika samo besedilo. */
const jeBrezPlacevanja = (o: OdgovorGoogla, besedilo: string): boolean =>
  podrobnosti(o).some((d) => d.reason === "BILLING_DISABLED") || /billing (must|to) be enabled|billing account for project/i.test(besedilo);

/** Zavrnitev v razlog za uporabnika. Prepoved organizacije in polna kvota kljucev imata isto kodo (FAILED_PRECONDITION): loci ju besedilo. */
function zavrnitev(o: OdgovorGoogla, url: string): NapakaTrajne {
  const { status, message } = napakaGoogla(o);
  const besedilo = typeof message === "string" ? message : "";
  const koda = `${new URL(url).host.split(".")[0]} ${o.status}${typeof status === "string" && /^[A-Z_]{1,40}$/.test(status) ? ` ${status}` : ""}`;
  const organizacija = /is not allowed on this|org(anization)? policy|constraints\/iam\./i.test(besedilo);
  let razlog: RazlogTrajne = "neznano";
  if (o.status === 401) razlog = "prijava";
  else if (jeBrezPlacevanja(o, besedilo)) razlog = "placevanje";
  else if (jeIzklopljen(o)) razlog = "vmesnik";
  else if ((o.status === 400 || o.status === 403) && organizacija) razlog = "organizacija";
  else if (o.status === 403) razlog = "pravice";
  else if (status === "FAILED_PRECONDITION" || status === "RESOURCE_EXHAUSTED") razlog = url.endsWith("/keys") ? "kljuci" : "neznano";
  return new NapakaTrajne(razlog, koda);
}

async function poslji(url: string, init: RequestInit, signal?: AbortSignal): Promise<OdgovorGoogla> {
  try {
    const odg = await httpsFetch(url, { ...init, signal }, ROK_KLICA_MS);
    const besedilo = await teloZMejo(odg, NAJVEC_BAJTOV_ODGOVORA, "Odgovor je prevelik.");
    let json: unknown = null;
    try {
      json = JSON.parse(besedilo);
    } catch {
      // odgovor brez JSON (posrednik, prazno telo): odloca koda HTTP
    }
    return { status: odg.status, json: json && typeof json === "object" ? (json as Record<string, unknown>) : {} };
  } catch {
    throw Object.assign(new NapakaTrajne("omrezje"), { poslano: true });
  }
}

/** Zeton prijave z rokom: knjiznica svojega nima, visec klic pa bi obesil postopek in odjavo. */
async function zeton(auth: GoogleAuth): Promise<string> {
  const rok = new AbortController();
  try {
    const dobljen = await Promise.race([
      auth.getAccessToken(),
      pocakaj(ROK_ZETONA_MS, undefined, { signal: rok.signal, ref: false }).then(() => {
        throw new Error("Rok prijave Google Cloud je potekel.");
      }),
    ]);
    if (!dobljen) throw new Error("Could not load the default credentials.");
    return dobljen;
  } finally {
    rok.abort();
  }
}

/**
 * Zeton UPORABNIKA, tudi ko klici Vertex tecejo s trajno prijavo: za IAM, seznam projektov in prevajanje opisov, za katere minimalna
 * vloga racuna storitve ne zadosca. shortcut: ob trajni prijavi brez predpomnjenja (redki klici), ce bo klicev vec, ga dodaj.
 */
export async function zetonUporabnika(root: string): Promise<string> {
  // prijava, prejeta s telefona, je samo za klice Vertex: racuna storitve, kljucev in projektov Lina z njo ne ureja
  if (!adcDatotekaLine(root) && (await (await import("./keys.server.ts")).prejetaPrijavaVertex(root).catch(() => null))) throw new Error(ADC_MANJKA);
  if (adcDatotekaLine(root) !== potTrajne(root)) return vertexAccessToken();
  const obicajna = adcUporabnika(root);
  // prijava drugega orodja na racunalniku ni prijava v Lino: brez Linine tu ni nikogar
  if (!obicajna) throw new Error(ADC_MANJKA);
  try {
    const dobljen = await zeton(new GoogleAuth({ scopes: [OBSEG], keyFilename: obicajna }));
    uporabnikPotekel = false;
    return dobljen;
  } catch (e) {
    if (vrstaNapakePrijave(e)) uporabnikPotekel = true;
    throw e;
  }
}

/** Klici tecejo s trajno prijavo, uporabnikove pa ni ali ne velja: obnova je potrebna za projekte, prevajanje opisov in preklic kljuca. */
export const obnoviObicajno = (root: string): boolean => vrstaPrijave(root) === "trajna" && (uporabnikPotekel || !adcUporabnika(root));

/** Nova uspesna prijava: razlog, ki je nastal s staro, ne velja vec. */
export function poNoviPrijavi(): void {
  uporabnikPotekel = false;
  pozabiNamesto();
  if (stanje.faza === "napaka") stanje = MIRNO;
}

type Uporabnik = { root: string; projekt: string; signal?: AbortSignal };

/** signal null: poslane zahteve preklic ne prekine (cakanje na zeton pred njo pa se). */
async function zahteva(u: Uporabnik, metoda: "GET" | "POST" | "DELETE", url: string, telo?: unknown, signal: AbortSignal | null = u.signal ?? null): Promise<OdgovorGoogla> {
  const nosilec = await doPreklica(zetonUporabnika(u.root), u.signal).catch((e: unknown) => {
    throw new NapakaTrajne(jeNapakaPrijave((e as Error).message) || vrstaNapakePrijave(e) ? "prijava" : "omrezje");
  });
  // brez glave projekta uporabnikova prijava za te vmesnike ne velja (dokumentacija ADC)
  const headers = { authorization: `Bearer ${nosilec}`, "x-goog-user-project": u.projekt, "content-type": "application/json" };
  return poslji(url, { method: metoda, headers, ...(telo === undefined ? {} : { body: JSON.stringify(telo) }) }, signal ?? undefined);
}

/** Klic z uporabnikovo prijavo; izklopljen vmesnik Lina enkrat vklopi in pocaka, da ga Google uveljavi (najvec 5 minut). */
async function klic(u: Uporabnik, metoda: "GET" | "POST", url: string, telo?: unknown): Promise<Record<string, unknown>> {
  for (let i = 0; ; i++) {
    u.signal?.throwIfAborted();
    const o = await zahteva(u, metoda, url, telo);
    if (o.status >= 200 && o.status < 300) return o.json;
    const vmesnik = izklopljenVmesnik(o);
    if (!vmesnik || i >= 30) throw zavrnitev(o, url);
    if (i === 0) await vklopi(u, vmesnik);
    else await cakaj(PREMOR_MS, u.signal);
  }
}

async function vklopi(u: Uporabnik, vmesnik: string): Promise<void> {
  const osnova = "https://serviceusage.googleapis.com/v1/";
  // en vmesnik vklopi services.enable s praznim telesom; batchEnable je za vec vmesnikov hkrati (dokumentacija Service Usage)
  let o = await zahteva(u, "POST", `${osnova}projects/${u.projekt}/services/${vmesnik}:enable`).catch((e: unknown) => {
    // uvoz kljuca brez uporabnikove prijave: vmesnika nima kdo vklopiti
    throw e instanceof NapakaTrajne && e.razlog === "prijava" ? new NapakaTrajne("vmesnik") : e;
  });
  for (let i = 0; i < 40; i++) {
    if (o.status !== 200 || o.json.error) {
      const { razlog, koda } = zavrnitev(o, osnova);
      throw new NapakaTrajne(razlog === "placevanje" ? razlog : "vmesnik", koda);
    }
    if (o.json.done === true) return;
    if (typeof o.json.name !== "string" || !/^operations\/[\w.-]{1,200}$/.test(o.json.name)) break;
    await cakaj(3_000, u.signal);
    o = await zahteva(u, "GET", osnova + o.json.name);
  }
  throw new NapakaTrajne("vmesnik");
}

const naslovRacunov = (projekt: string) => `https://iam.googleapis.com/v1/projects/${projekt}/serviceAccounts`;

const racunLine = (projekt: string) => `${RACUN_LINE}@${projekt}.iam.gserviceaccount.com`;

type Vezava = { role?: unknown; members?: unknown; condition?: unknown };

/** Ista politika z natanko enim novim clanom; null, ce ga ze ima. Pogojne in tuje vezave ostanejo nedotaknjene. */
export function politikaZLino(politika: Record<string, unknown>, clan: string): Record<string, unknown> | null {
  const vezave = Array.isArray(politika.bindings) ? (politika.bindings as Vezava[]) : [];
  const i = vezave.findIndex((v) => v.role === VLOGA_LINE && !v.condition && Array.isArray(v.members));
  if (i < 0) return { ...politika, bindings: [...vezave, { role: VLOGA_LINE, members: [clan] }] };
  const clani = vezave[i]!.members as unknown[];
  if (clani.includes(clan)) return null;
  return { ...politika, bindings: vezave.map((v, n) => (n === i ? { ...v, members: [...clani, clan] } : v)) };
}

/** Racun s tem imenom je lahko naredil kdo drug in mu dal vec: njegov kljuc na disku bi odpiral vec kot Vertex AI. Vloge skupin, mape in organizacije preveri imaSirsePravice. */
const imaDrugeVloge = (politika: Record<string, unknown>, clan: string): boolean =>
  Array.isArray(politika.bindings) && (politika.bindings as Vezava[]).some((v) => v.role !== VLOGA_LINE && Array.isArray(v.members) && v.members.includes(clan));

async function dodajVlogo(u: Uporabnik, racun: string): Promise<void> {
  const osnova = `https://cloudresourcemanager.googleapis.com/v1/projects/${u.projekt}`;
  for (let i = 0; ; i++) {
    const politika = await klic(u, "POST", `${osnova}:getIamPolicy`, { options: { requestedPolicyVersion: 3 } });
    // brez etag Google ne preveri hkratnih sprememb: zapis bi lahko povozil pravice, ki jih je medtem dodal kdo drug
    if (typeof politika.etag !== "string" || !politika.etag) throw new NapakaTrajne("neznano", "cloudresourcemanager brez etag");
    if (imaDrugeVloge(politika, `serviceAccount:${racun}`)) throw new NapakaTrajne("vloge");
    const nova = politikaZLino(politika, `serviceAccount:${racun}`);
    if (!nova) return;
    u.signal?.throwIfAborted();
    const url = `${osnova}:setIamPolicy`;
    const o = await zahteva(u, "POST", url, { policy: nova });
    if (o.status === 200) return;
    // 409: politiko je medtem spremenil kdo drug; 400 »does not exist«: nov racun se ni viden povsod
    const prehodno = o.status === 409 || (o.status === 400 && /does not exist/i.test(String(napakaGoogla(o).message)));
    if (!prehodno || i >= 12) throw zavrnitev(o, url);
    await cakaj(5_000, u.signal);
  }
}

async function ustvariKljuc(root: string, signal: AbortSignal): Promise<KljucStoritve> {
  const projekti = shranjeniProjekti(root);
  if (projekti.length !== 1) throw new NapakaTrajne("projekt");
  const u: Uporabnik = { root, projekt: gcpProject(projekti[0]), signal };
  const racun = racunLine(u.projekt);
  await prekliciOstale(root);
  await klic(u, "POST", naslovRacunov(u.projekt), { accountId: RACUN_LINE, serviceAccount: { displayName: "Lina (Vertex AI)" } }).catch((e: unknown) => {
    if (!(e instanceof NapakaTrajne && e.koda?.startsWith("iam 409"))) throw e;
  });
  await dodajVlogo(u, racun);
  const url = `${naslovRacunov(u.projekt)}/${racun}/keys`;
  for (let i = 0; ; i++) {
    signal.throwIfAborted();
    // brez prekinitve: preklic pocaka odgovor, sicer bi kljuc ostal pri Googlu, Lina pa ga ne bi poznala
    await zapisiNeznan(root, u.projekt);
    const o = await zahteva(u, "POST", url, { privateKeyType: "TYPE_GOOGLE_CREDENTIALS_FILE", keyAlgorithm: "KEY_ALG_RSA_2048" }, null).catch(async (e: unknown) => {
      // odgovor se je izgubil: Google je kljuc lahko ze naredil, njegovega id pa Lina ne pozna
      if (e instanceof NapakaTrajne && e.poslano) throw new NapakaTrajne("kljuc-neznan");
      await pobrisiNeznan(root);
      throw e;
    });
    // 5xx: kljuc je lahko nastal, preden je Google odgovoril z napako
    if (o.status >= 500) throw new NapakaTrajne("kljuc-neznan");
    if (o.status !== 200) await pobrisiNeznan(root);
    if (o.status === 404 && i < 12) {
      await cakaj(5_000, signal);
      continue;
    }
    if (o.status !== 200) throw zavrnitev(o, url);
    const kljuc = typeof o.json.privateKeyData === "string" ? preberiKljuc(Buffer.from(o.json.privateKeyData, "base64").toString("utf8")) : null;
    if (!kljuc || kljuc.racun !== racun || kljuc.projekt !== u.projekt) {
      const id = /\/keys\/([a-f0-9]{16,64})$/.exec(String(o.json.name))?.[1];
      if (!id) throw new NapakaTrajne("kljuc-neznan");
      await preklici(root, { projekt: u.projekt, racun, id });
      await pobrisiNeznan(root);
      throw new NapakaTrajne("neznano", "iam neveljaven odgovor");
    }
    // zapis o neznanem kljucu pobrise izvedi, ko je kljuc na disku ali preklican: Lina se lahko zapre tudi vmes
    return new KljucStoritve({ ...kljuc.izdaj(), lina_ustvarila: true });
  }
}

/**
 * Oznake kljucev (brez skrivnosti), ki so morda ostali pri Googlu. Zunaj mape prijave: odjava jo izbrise, uporabnik pa mora zanje se vedeti.
 * Ena datoteka na kljuc (<projekt>_<id>.json): dva procesa Line si vpisa ne moreta povoziti, pokvarjena datoteka pa ne izbrise drugih.
 */
const MAPA_OSTALI = "google-ostali-kljuci";
const datotekaOstalega = (projekt: string, id: string): string => `${projekt}_${id}.json`;
/** Najvec toliko starih kljucev na poskus, da vzpostavitev in odjava ne cakata v nedogled; ostali pridejo na vrsto naslednjic. */
const NAJVEC_OSTALIH = 20;
/** Pocasen Google: po tem casu se nov preklic s seznama ne zacne vec. */
const ROK_OSTALIH_MS = 45_000;
/** Kljuci, ki jih ni bilo mogoce zapisati na disk: uporabnik jih vidi vsaj do konca programa. */
const nezapisani = new Map<string, OznakaKljuca>();

/**
 * Zahteva za nov kljuc je na poti: ce se odgovor izgubi ali se Lina zapre, kljuc morda obstaja, njegovega id pa Lina ne pozna. Zapis
 * ostane do naslednje uspesne prijave ali uvoza (tudi po odjavi, kot nepreklicani kljuci), zato prezivi ponovni zagon. Ena datoteka na
 * narocilo (neznan-<pid>-<nakljucno>.json): zavrnjeno drugo narocilo ne izbrise opozorila o prvem, drug proces Line pa ne narocila na poti.
 */
let mojNeznan: string | null = null;
function zapisiNeznanih(root: string): string[] {
  try {
    return readdirSync(path.join(root, MAPA_OSTALI)).filter((ime) => {
      const [vse, pid] = /^neznan(?:-(\d{1,10})-[0-9a-f]+)?\.json$/.exec(ime) ?? [];
      if (!vse || !pid || Number(pid) === process.pid) return Boolean(vse);
      // zivega drugega procesa: odgovora morda se caka, neuspeh pa pokaze sam; proces drugega uporabnika (EPERM) ni Lina s to mapo
      try {
        process.kill(Number(pid), 0);
        return false;
      } catch {
        return true;
      }
    });
  } catch {
    return [];
  }
}
async function zapisiNeznan(root: string, projekt: string): Promise<void> {
  const d = new Date();
  const cas = new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace("T", " ");
  mojNeznan = `neznan-${process.pid}-${randomBytes(4).toString("hex")}.json`;
  await writeJson(path.join(root, MAPA_OSTALI), mojNeznan, { projekt, cas }).catch(() => undefined);
}
async function pobrisiNeznane(root: string, imena: string[]): Promise<void> {
  for (const ime of imena) await rm(path.join(root, MAPA_OSTALI, ime), { force: true }).catch(() => undefined);
}
/** Samo zapis zadnjega narocila tega procesa. */
async function pobrisiNeznan(root: string): Promise<void> {
  if (mojNeznan) await pobrisiNeznane(root, [mojNeznan]);
  mojNeznan = null;
}
/** Projekt in cas vsakega neznanega kljuca (null, ce ga ni); iz datoteke samo v natancni obliki. */
function neznanKljuc(root: string): { koda: string | null } | null {
  const imena = zapisiNeznanih(root);
  if (!imena.length) return null;
  const opisi = imena.flatMap((ime) => {
    let vsebina = "";
    try {
      vsebina = readFileSync(path.join(root, MAPA_OSTALI, ime), "utf8");
    } catch {
      // neberljiv zapis: kljuc je vseeno lahko ostal
    }
    const [, projekt, cas] = /^\s*\{\s*"projekt":\s*"([a-z][a-z0-9-]{4,28}[a-z0-9])",\s*"cas":\s*"(\d{4}-\d\d-\d\d \d\d:\d\d)"\s*\}\s*$/.exec(vsebina) ?? [];
    return projekt ? [`${projekt}, ${cas}`] : [];
  });
  return { koda: [...new Set(opisi)].sort().join("; ") || null };
}

/** Preklic pri Googlu z uporabnikovo prijavo; kljuc, ki ga ni bilo mogoce preklicati, ostane na seznamu za uporabnika. false = Googla ni dosegel. */
async function preklici(root: string, { projekt, racun, id }: OznakaKljuca): Promise<boolean> {
  // oznaka »naredila Lina« v datoteki ni dokaz: Lina brise samo kljuce svojega racuna
  if (racun !== racunLine(projekt)) return true;
  const o = await zahteva({ root, projekt }, "DELETE", `${naslovRacunov(projekt)}/${racun}/keys/${id}`).catch(() => null);
  const mapa = path.join(root, MAPA_OSTALI);
  const ime = datotekaOstalega(projekt, id);
  if (o?.status === 200 || o?.status === 404) {
    nezapisani.delete(ime);
    await rm(path.join(mapa, ime), { force: true }).catch(() => undefined);
  } else {
    await writeJson(mapa, ime, { projekt, racun, id }).catch(() => {
      nezapisani.set(ime, { projekt, racun, id });
      console.error(`lina: kljuc Google ${id} ni preklican, zapis o tem pa ni uspel`);
    });
  }
  return o !== null;
}

const casDatoteke = (pot: string): number => statSync(pot, { throwIfNoEntry: false })?.mtimeMs ?? 0;

/** Samo ime datoteke, vsebina je za cloveka: oznaki gresta v naslov zahteve DELETE, zato samo natancna oblika. */
function ostaliKljuci(root: string): OznakaKljuca[] {
  const mapa = path.join(root, MAPA_OSTALI);
  let imena: string[] = [];
  try {
    imena = readdirSync(mapa);
  } catch {
    // mape ni: nobenega nepreklicanega kljuca
  }
  const zapisani = imena.flatMap((ime) => {
    const [, projekt, id] = /^([a-z][a-z0-9-]{4,28}[a-z0-9])_([a-f0-9]{16,64})\.json$/.exec(ime) ?? [];
    return projekt && id ? [{ cas: casDatoteke(path.join(mapa, ime)), kljuc: { projekt, racun: racunLine(projekt), id } }] : [];
  });
  // neuspel preklic datoteko zapise znova: najprej tisti, ki najdlje niso bili na vrsti
  zapisani.sort((a, b) => a.cas - b.cas);
  return [...[...nezapisani].flatMap(([ime, k]) => (imena.includes(ime) ? [] : [k])), ...zapisani.map((z) => z.kljuc)];
}
async function prekliciOstale(root: string): Promise<void> {
  const zacetek = performance.now();
  for (const k of ostaliKljuci(root).slice(0, NAJVEC_OSTALIH)) if (performance.now() - zacetek > ROK_OSTALIH_MS || !(await preklici(root, k))) return;
}

/** Po eno dovoljenje iz sirokih vlog (Owner, Editor, Viewer, Service Account User), ki jih Vertex AI User nima (seznam vloge v dokumentaciji IAM, 26. 12. 2026). */
const ODVECNA_DOVOLJENJA = ["resourcemanager.projects.setIamPolicy", "iam.serviceAccounts.actAs", "storage.buckets.list", "compute.instances.list"];

/**
 * Vlog, ki jih racun dobi prek skupine, mape ali organizacije, politika projekta ne pokaze. testIamPermissions pove dejanske pravice
 * klicatelja in sam ne zahteva nobene (dokumentacija, prebrano 26. 12. 2026). Prehodna napaka se ponovi kot vsaka druga (kljuc se brez
 * odgovora ne vklopi); ce Google preverbo zavrne, velja preverba politike.
 */
async function imaSirsePravice(projekt: string, nosilec: string, signal: AbortSignal): Promise<boolean> {
  const init = { method: "POST", headers: { authorization: `Bearer ${nosilec}`, "content-type": "application/json" }, body: JSON.stringify({ permissions: ODVECNA_DOVOLJENJA }) };
  const o = await poslji(`https://cloudresourcemanager.googleapis.com/v1/projects/${projekt}:testIamPermissions`, init, signal);
  if (o.status === 429 || o.status >= 500) throw new NapakaTrajne("omrezje");
  return o.status === 200 && Array.isArray(o.json.permissions) && o.json.permissions.length > 0;
}

/** Pravi klic Vertex s kljucem (isti kot v pogovoru): sam zeton se ne pove, ali ima racun dovoljenje. */
async function pocakajDostop(root: string, kljuc: KljucStoritve, signal: AbortSignal): Promise<void> {
  const izbira = nastavitveVertex(root)[0];
  const auth = new GoogleAuth({ scopes: [OBSEG], credentials: kljuc.izdaj() });
  let vklopljen = false;
  for (let cakano = 0; ; ) {
    const zacetek = performance.now();
    signal.throwIfAborted();
    let napaka: NapakaTrajne;
    let dokoncna = false;
    try {
      const nosilec = await doPreklica(zeton(auth), signal);
      zabeleziZetonStoritve(nosilec);
      const { url, init } = providerRequest({
        provider: "vertex",
        model: typeof izbira?.model === "string" && izbira.model ? izbira.model : DEFAULT_BRAIN_MODELS.vertex,
        key: nosilec,
        project: kljuc.projekt,
        location: typeof izbira?.location === "string" ? izbira.location : undefined,
        text: "Odgovori samo z besedo: da.",
        maxTokens: 8,
      });
      const o = await poslji(url, init, signal);
      // 429: dostop je potrjen, samo kvota je trenutno polna
      if (o.status === 200 || o.status === 429) {
        if (kljuc.linin && (await imaSirsePravice(kljuc.projekt, nosilec, signal))) throw new NapakaTrajne("vloge");
        return;
      }
      const { razlog, koda } = zavrnitev(o, url);
      const vmesnik = izklopljenVmesnik(o);
      if (vmesnik && !vklopljen) {
        await vklopi({ root, projekt: kljuc.projekt, signal }, vmesnik);
        vklopljen = true;
      }
      napaka = new NapakaTrajne(o.status === 401 ? "zavrnjen" : o.status === 404 ? "model" : razlog === "pravice" ? "uveljavitev" : razlog, koda);
      dokoncna = o.status === 404 || o.status === 400 || razlog === "placevanje";
    } catch (e) {
      if (signal.aborted || (e instanceof NapakaTrajne && e.razlog !== "omrezje")) throw e;
      const zavrnjen = !(e instanceof NapakaTrajne) && vrstaNapakePrijave(e) === "potekla";
      napaka = new NapakaTrajne(zavrnjen ? "zavrnjen" : "omrezje");
      dokoncna = zavrnjen && cakano >= ROK_NOVEGA_KLJUCA_MS;
    }
    if (dokoncna || cakano >= ROK_UVELJAVITVE_MS) throw napaka;
    await cakaj(PREMOR_MS, signal);
    // v rok steje tudi pocasen odgovor, ne samo premor
    cakano += Math.max(PREMOR_MS, performance.now() - zacetek);
  }
}

const DATOTEKA_CAKA = "lina-service-account-caka.json";
const potCaka = (root: string): string => path.join(mapaPrijave(root), DATOTEKA_CAKA);

/** Med branjem starega kljuca in zapisom novega mine nekaj milisekund; toliko pocakamo, da se pokaze socasen zapis drugega procesa. */
const PREMOR_PO_ZAPISU_MS = 250;

/** Samo svojo: drug proces Line nad isto mapo tam lahko hrani kljuc, ki ga sele preverja. */
async function pobrisiCaka(root: string, id: string): Promise<void> {
  if (beriKljuc(potCaka(root))?.id === id) await rm(potCaka(root), { force: true }).catch(() => undefined);
}

/** Linin kljuc brez uporabnikove prijave: drug proces Line je uporabnika medtem odjavil, zato ga ne vklopimo. */
function seJePrijavljen(root: string, kljuc: KljucStoritve): void {
  if (kljuc.linin && !adcUporabnika(root)) throw new NapakaTrajne("prijava");
}

async function kljucVRabi(root: string, projekt: string): Promise<void> {
  await pobrisiNeznane(root, zapisiNeznanih(root));
  pozabiZeton();
  zabeleziTrajnoZavrnjeno(null);
  zabeleziZdravjePrijave("deluje");
  obnoviOsvezevanjePoMenjavi(root);
  stanje = { ...MIRNO, faza: "uspeh", projekt };
}

/** Med klicem prijave ne menjamo (isto pravilo kot za racun): nov zeton bi klic upocasnil. */
async function pocakajKonecKlica(root: string, signal: AbortSignal): Promise<void> {
  for (let cakano = 0; klicTece(root) && cakano < NAJDALJSI_KLIC_MS; cakano += PREMOR_MS) await cakaj(PREMOR_MS, signal);
}

async function izvedi(root: string, pridobi: (signal: AbortSignal) => Promise<KljucStoritve>, signal: AbortSignal): Promise<void> {
  let kljuc: KljucStoritve | null = null;
  const prejsnji = beriKljuc(potTrajne(root));
  try {
    kljuc = await pridobi(signal);
    const mapa = mapaPrijave(root);
    if (existsSync(mapa) && !lstatSync(mapa).isDirectory()) throw new NapakaTrajne("neznano", "mapa prijave je povezava");
    seJePrijavljen(root, kljuc);
    // Datoteka na disku pred cakanjem: ce se Lina medtem zapre, preverbo nadaljuje in kljuc pri Googlu ne ostane pozabljen.
    await writeJson(mapa, DATOTEKA_CAKA, kljuc.izdaj());
    if (kljuc.linin) await pobrisiNeznan(root);
    stanje = { ...stanje, faza: "caka", projekt: kljuc.projekt };
    await pocakajDostop(root, kljuc, signal);
    await pocakajKonecKlica(root, signal);
    signal.throwIfAborted();
    // Mapo (odjava) ali samo cakajoco datoteko je medtem izbrisal drug proces Line: zapis bi prijavo tiho vrnil.
    if (!existsSync(potCaka(root)) && beriKljuc(potTrajne(root))?.id !== kljuc.id) throw new NapakaTrajne(adcUporabnika(root) ? "neznano" : "prijava");
    if (shranjeniProjekti(root).some((p) => p !== kljuc?.projekt)) throw new NapakaTrajne("projekt-kljuca");
    // Zapis preverjenega kljuca, ne preimenovanje cakajoce datoteke: to je medtem lahko prepisal drug proces s kljucem, ki ga ta ni preveril.
    const zamenjan = beriKljuc(potTrajne(root));
    await writeJson(mapa, path.basename(potTrajne(root)), kljuc.izdaj());
    await pobrisiCaka(root, kljuc.id);
    if (zamenjan?.linin && zamenjan.id !== kljuc.id) await preklici(root, zamenjan);
    if (kljuc.linin) {
      // Drug proces Line je svoj kljuc zapisal hkrati in tega na disku ni videl: preklice ga lahko samo ta proces.
      await cakaj(PREMOR_PO_ZAPISU_MS);
      const zdaj = beriKljuc(potTrajne(root));
      if (zdaj && zdaj.id !== kljuc.id) await preklici(root, kljuc);
    }
    await kljucVRabi(root, kljuc.projekt);
  } catch (e) {
    // Drug proces Line nad isto mapo je isti kljuc medtem ze vklopil: v rabi je, preklic bi prijavo podrl.
    // S prevec pravicami pa ne sme ostati, kdorkoli ga je vklopil.
    const napaka = e instanceof NapakaTrajne ? e : new NapakaTrajne("neznano");
    if (kljuc && kljuc.id !== prejsnji?.id && napaka.razlog !== "vloge" && beriKljuc(potTrajne(root))?.id === kljuc.id) return kljucVRabi(root, kljuc.projekt);
    const vRabi = kljuc !== null && beriKljuc(potTrajne(root))?.id === kljuc.id;
    // Kljuc v rabi ostane tudi, ko njegova ponovna preverba ne uspe (uvoz kopije, Lina zaprta takoj po vklopu); s prevec pravicami ne.
    if (kljuc?.linin && vRabi && napaka.razlog === "vloge") {
      await pocakajKonecKlica(root, signal).catch(() => undefined);
      // Datoteke morda ni mogoce izbrisati: preklic pri Googlu je pomembnejsi, preklican kljuc pa nadomesti obicajna prijava.
      // Med cakanjem jo je lahko zamenjal drug proces Line: njegov kljuc ostane.
      if (beriKljuc(potTrajne(root))?.id === kljuc.id) await rm(potTrajne(root), { force: true }).catch(() => undefined);
      pozabiZeton();
      obnoviOsvezevanjePoMenjavi(root);
    }
    if (kljuc?.linin && (!vRabi || napaka.razlog === "vloge")) await preklici(root, kljuc);
    // kljuca ni bilo mogoce ne preklicati ne zapisati na seznam: zapis o narocilu je edina sled po ponovnem zagonu
    if (kljuc?.linin && !nezapisani.has(datotekaOstalega(kljuc.projekt, kljuc.id))) await pobrisiNeznan(root);
    if (kljuc) await pobrisiCaka(root, kljuc.id);
    if (signal.aborted && napaka.razlog !== "kljuc-neznan" && !(vRabi && napaka.razlog === "vloge")) stanje = MIRNO;
    else zavrni(root, napaka);
  }
}

/** Odjave, ki tecejo: dokler se kljuc preklicuje in mapa brise, se nova vzpostavitev ne zacne (drug zavihek, druga naprava). */
let odjav = 0;
export async function medOdjavo<T>(delo: () => Promise<T>): Promise<T> {
  odjav += 1;
  try {
    return await delo();
  } finally {
    odjav -= 1;
  }
}

function zazeni(root: string, faza: "tece" | "caka", pridobi: (signal: AbortSignal) => Promise<KljucStoritve>): void {
  if (odjav) return;
  mojNeznan = null; // zapis prejsnjega narocila ostane, dokler ga lastnik ne potrdi
  const prekinitev = new AbortController();
  stanje = { ...MIRNO, faza };
  const p = izvedi(root, pridobi, prekinitev.signal).catch(() => zavrni(root, { razlog: "neznano" })).finally(() => {
    tek = null;
  });
  tek = { prekinitev, p };
}

function zavrni(root: string, { razlog, koda }: { razlog: RazlogTrajne; koda?: string | null }): void {
  stanje = { ...MIRNO, faza: "napaka", razlog, koda: koda ?? null };
  napakaZa = shranjeniProjekti(root).join();
}

/** En gumb: racun, vloga, kljuc, preizkus, preklop. Klic se vrne takoj; napredek pove stanje. */
export async function vzpostaviTrajno(root: string): Promise<void> {
  const samoMoje = await samoMojeNaprave(root);
  if (tek) return;
  if (samoMoje) return zavrni(root, { razlog: "moje-naprave" });
  zazeni(root, "tece", (signal) => ustvariKljuc(root, signal));
}

/** Uvoz kljuca, ki ga je pripravil skrbnik: vsebina datoteke (nikoli pot). Kljuca Lina pri Googlu ne preklicuje, ker ni njen. */
export async function uvoziTrajno(root: string, vsebina: unknown): Promise<void> {
  const samoMoje = await samoMojeNaprave(root);
  if (tek) return;
  const kljuc = preberiKljuc(vsebina);
  if (!kljuc) return zavrni(root, { razlog: "neveljaven" });
  if (samoMoje) return zavrni(root, { razlog: "moje-naprave" });
  if (shranjeniProjekti(root).some((p) => p !== kljuc.projekt)) return zavrni(root, { razlog: "projekt-kljuca" });
  // kopija kljuca, ki ga je naredila Lina, ostane njena: ob odjavi ga mora preklicati
  const zdajsnji = beriKljuc(potTrajne(root));
  const linin = zdajsnji?.linin && zdajsnji.id === kljuc.id ? true : undefined;
  zazeni(root, "caka", async () => new KljucStoritve({ ...kljuc.izdaj(), lina_ustvarila: linin }));
}

export const trajnaTece = (): boolean => tek !== null;

/** Uporabnik prekine cakanje: novi kljuc se preklice, prejsnja prijava ostane. */
export async function ustaviTrajno(): Promise<void> {
  tek?.prekinitev.abort();
  await tek?.p;
}

/** Uporabnik je opozorilo o neznanem kljucu prebral. */
export async function potrdiNeznanKljuc(root: string): Promise<void> {
  if (tek) return;
  await pobrisiNeznane(root, zapisiNeznanih(root));
  if (stanje.razlog === "kljuc-neznan") stanje = MIRNO;
}

/** Preverba, ki jo je prekinilo zaprtje Line, se nadaljuje ob zagonu in ob branju stanja. */
export async function nadaljujTrajno(root: string): Promise<void> {
  if (tek || stanje.faza !== "mirno" || !existsSync(potCaka(root)) || (await samoMojeNaprave(root)) || tek) return;
  const kljuc = beriKljuc(potCaka(root));
  if (kljuc) zazeni(root, "caka", async () => kljuc);
  else await rm(potCaka(root), { force: true }).catch(() => undefined);
}

/** Stanje za vmesnik (brez kljuca in zetona). */
export async function stanjeTrajne(root: string): Promise<StanjeTrajne> {
  await nadaljujTrajno(root);
  if (stanje.faza === "napaka" && napakaZa !== shranjeniProjekti(root).join()) stanje = MIRNO;
  const kljuc = tek ? null : beriKljuc(potTrajne(root));
  const vRabi = kljuc ? (trajnaZavrnjena() ?? (adcDatotekaLine(root) === potTrajne(root) ? null : "projekt-kljuca")) : null;
  // zapis s prejsnjega poskusa ne sme zakriti, zakaj trajna prijava zdaj ne dela
  const neznan = !tek && (stanje.razlog === "kljuc-neznan" || (!vRabi && stanje.faza === "mirno")) ? neznanKljuc(root) : null;
  const zdaj: Potek = neznan ? { faza: "napaka", razlog: "kljuc-neznan", koda: neznan.koda, projekt: stanje.projekt } : stanje;
  const izid: StanjeTrajne = { ...zdaj, projekt: kljuc?.projekt ?? zdaj.projekt, kljucOstal: ostaliKljuci(root) };
  return izid.razlog ? izid : { ...izid, razlog: vRabi };
}

export function vrstaPrijave(root: string): "trajna" | "zacasna" | "brez" {
  if (adcDatotekaLine(root) === potTrajne(root) && !trajnaZavrnjena()) return "trajna";
  return adcUporabnika(root) ? "zacasna" : "brez";
}

/** Pred odjavo uporabnika (preklic rabi njegov zeton): ustavi postopek in Linin kljuc preklice pri Googlu. Datoteke izbrise klicatelj. */
export async function prekliciTrajno(root: string): Promise<void> {
  await ustaviTrajno();
  await prekliciOstale(root);
  for (const pot of [potTrajne(root), potCaka(root)]) {
    const kljuc = beriKljuc(pot);
    if (kljuc?.linin) await preklici(root, kljuc);
  }
  stanje = MIRNO;
}

/** Samo za preizkuse. */
export function nastaviCakanjeZaPreizkus(c: Cakanje): void {
  cakaj = c;
}
export async function konecTrajneZaPreizkus(): Promise<void> {
  await tek?.p;
}
export function ponastaviTrajnoZaPreizkus(): void {
  stanje = MIRNO;
  nezapisani.clear();
  uporabnikPotekel = false;
}
