/**
 * Uporaba dodatka n8n v Lini (lastnik 19. 11. in 24. 11. 2026):
 * - priprava racuna/API kljuca ob prvem vklopu ali prvi uporabi (n8n-priprava.server.ts),
 * - seznam tokov (samo branje),
 * - predlog ustvarjanja ali zagona toka (SAMO predlog v stanju »caka«, nic se ne izvede),
 * - potrditev lastnika (vezana na id in zgostitev) -> izvedba v n8n (ustvarjen neaktiven ali zagon prek webhooka / `docker exec n8n execute --id`)
 *   -> rezultat gre v pogovor z Lino (dodajSporociloLine).
 * - podpora za namizje (pogovor + zavihek Racunalnik), telefon (podpis naprave) in kanal Claude Code (orodje dodatki).
 *
 * Vgradnja 0211 (skupni modul dovoljenj 02f): ZAGON istega toka (obseg = ID toka) sme brez novega vprasanja, ce je lastnik ob potrditvi
 * izbral »Velja tudi za vse podobne« (namizje, seja lastnika) ali ce naprava naloge kanala nosi podpisano dovoljenje za ta predogled.
 * USTVARJANJE toka se vedno vprasa. Predlog iz oznake modela (izvor »lina«) in s telefona je vedno samo predlog.
 */
import { napakaPredOddajo } from "./napaka-pred-oddajo.ts";
import { imaPosixDovoljenja } from "./platforma.server.ts";
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ownerExists, requireOwner } from "./auth.server.ts";
import { najdiDovoljenje, zapisiDovoljenje } from "./dovoljenja-podobne.server.ts";
import type { Jezik } from "./besedila.ts";
import { izvajalecDocker, type Izvajalec as Docker } from "./dodatki.server.ts";
import {
  CAKA_N8N_MS,
  N8N_IME_VSEBNIKA,
  N8N_PRIVZETI_NASLOV,
  NAJVEC_CAKAJOCIH_LINE_N8N,
  NAJVEC_CAKAJOCIH_N8N,
  NAJVEC_PREDLOGOV_N8N,
  NAJVEC_TOKOV_N8N,
  N8nNapaka,
  VRSTA_IMAP,
  VRSTA_SMTP,
  jePotPosiljanja,
  type PosiljanjeN8n,
  imaNevidneN8n,
  izluciOznakeN8n,
  jeKratkaPotrditev,
  jeLokalniN8nNaslov,
  jeSporociloPotrditveN8n,
  oblikujIzidN8n,
  oblikujPredlogPotrditveN8n,
  oblikujSeznamTokovN8n,
  ocistiBesediloN8n,
  opisRazlogaN8n,
  razberiNameroN8n,
  sestaviTokIzOpisa,
  varnaPotWebhooka,
  veljavenIdTokaN8n,
  zgostitevPredlogaN8n,
  type IzvorN8n,
  type PredlogN8n,
  type RazlogN8n,
  type TokN8n,
} from "./n8n.ts";
import { imaKljucN8n, preberiKljucN8n, pripraviRacunN8n } from "./n8n-priprava.server.ts";
import { loadPravila } from "./pravila.server.ts";
import { hideSecret } from "./providers.ts";
import { resolveDataDir, zamenjajDatoteko } from "./store.server.ts";

export const DATOTEKA_PREDLOGOV_N8N = "n8n-predlogi.json";
const ROK_API_MS = 12_000;
/** Najvec znakov odgovora API n8n, ki se razcleni (naloga 56: izvedbe z vsebino poste). */
const MEJA_TELESA_API = 2_000_000;
const ID_PREDLOGA = /^[a-f0-9]{16}$/;

type StanjeDatoteka = { v: 1; predlogi: PredlogN8n[] };

export type OdvisnostiN8n = {
  naslov?: string;
  fetchFn?: typeof fetch;
  docker?: Docker;
  zdaj?: () => Date;
  obvesti?: (root: string, besedilo: string) => Promise<void>;
  jezik?: Jezik;
};

let privzeteOdvisnosti: OdvisnostiN8n = {};
/** Za preizkuse: nastavi privzete odvisnosti n8n (lazni HTTP streznik na 127.0.0.1 in lazni Docker); vrne prejsnje. */
export function nastaviPrivzeteOdvisnostiN8n(o: OdvisnostiN8n): OdvisnostiN8n {
  const prej = privzeteOdvisnosti;
  privzeteOdvisnosti = o;
  return prej;
}

async function privzetoObvesti(root: string, besedilo: string): Promise<void> {
  const { dodajSporociloLine } = await import("./asistent-pogovor.server.ts");
  await dodajSporociloLine(root, besedilo);
}

function odv(o: OdvisnostiN8n = {}) {
  const zdruzeno = { ...privzeteOdvisnosti, ...o };
  const naslov = jeLokalniN8nNaslov(zdruzeno.naslov ?? N8N_PRIVZETI_NASLOV);
  if (!naslov) throw new N8nNapaka("neveljaven-naslov");
  return {
    naslov,
    fetchFn: zdruzeno.fetchFn ?? fetch,
    docker: zdruzeno.docker ?? izvajalecDocker,
    zdaj: zdruzeno.zdaj ?? (() => new Date()),
    obvesti: zdruzeno.obvesti ?? privzetoObvesti,
    jezik: (zdruzeno.jezik ?? "sl") as Jezik,
  };
}
type Odv = ReturnType<typeof odv>;

// ------------------------------------------------------------------ Stanje predlogov na disku (0600, zaporedno po korenu)

const vrste = new Map<string, Promise<unknown>>();
function vVrsti<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const prej = vrste.get(root) ?? Promise.resolve();
  const zdaj = prej.then(delo, delo);
  const rep = zdaj.catch(() => undefined);
  vrste.set(root, rep);
  void rep.then(() => {
    if (vrste.get(root) === rep) vrste.delete(root);
  });
  return zdaj;
}

async function preberiPredloge(root: string): Promise<StanjeDatoteka> {
  try {
    const s = JSON.parse(await readFile(path.join(root, DATOTEKA_PREDLOGOV_N8N), "utf8")) as Partial<StanjeDatoteka>;
    if (!s || typeof s !== "object" || !Array.isArray(s.predlogi)) return { v: 1, predlogi: [] };
    return {
      v: 1,
      predlogi: s.predlogi.filter((p): p is PredlogN8n => !!p && typeof p === "object" && ID_PREDLOGA.test(String(p.id))).slice(-NAJVEC_PREDLOGOV_N8N),
    };
  } catch {
    return { v: 1, predlogi: [] };
  }
}

async function zapisiPredloge(root: string, s: StanjeDatoteka): Promise<void> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const cilj = path.join(root, DATOTEKA_PREDLOGOV_N8N);
  const zacasna = `${cilj}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(zacasna, JSON.stringify({ v: 1, predlogi: s.predlogi.slice(-NAJVEC_PREDLOGOV_N8N) }, null, 2), { mode: 0o600, flag: "wx" });
  await zamenjajDatoteko(zacasna, cilj);
  if (imaPosixDovoljenja()) await chmod(cilj, 0o600).catch(() => undefined);
}

function jePotekel(p: PredlogN8n, zdaj: Date): boolean {
  const t = Date.parse(p.ustvarjeno);
  return p.stanje === "caka" && (!Number.isFinite(t) || zdaj.getTime() - t > CAKA_N8N_MS);
}

export async function jeN8nVklopljen(dir?: string): Promise<boolean> {
  const root = resolveDataDir(dir);
  const p = await loadPravila(root).catch(() => null);
  return p?.dodatki?.n8n === true;
}

async function zagotoviKljuc(root: string, o: Odv): Promise<string> {
  if (!(await jeN8nVklopljen(root))) throw new N8nNapaka("izklopljeno");
  let kljuc = await preberiKljucN8n(root);
  if (!kljuc) {
    const pr = await pripraviRacunN8n(root, { naslov: o.naslov, fetchFn: o.fetchFn, zdaj: o.zdaj });
    if (!pr.ok) throw new N8nNapaka(pr.razlog ?? "ni-kljuca");
    kljuc = await preberiKljucN8n(root);
  }
  if (!kljuc) throw new N8nNapaka("ni-kljuca");
  return kljuc;
}

/** Prebere telo do `meja` bajtov; daljse telo prekine in vrne null (pomnilnik ne raste z odgovorom). */
async function beriOmejeno(res: Response, meja: number): Promise<string | null> {
  if (!res.body) return "";
  const bralnik = res.body.getReader();
  const kosi: Uint8Array[] = [];
  let skupaj = 0;
  for (;;) {
    const { done, value } = await bralnik.read();
    if (done) break;
    skupaj += value.byteLength;
    if (skupaj > meja) {
      await bralnik.cancel().catch(() => undefined);
      return null;
    }
    kosi.push(value);
  }
  return Buffer.concat(kosi).toString("utf8");
}

async function klicApiN8n(
  root: string,
  o: Odv,
  metoda: "GET" | "POST",
  pot: string,
  telo?: unknown,
  /** Samo za izvedbe s posto: najvec znakov telesa; vec = napaka (drugi klici ostanejo brez meje kot prej). */
  mejaTelesa?: number,
): Promise<{ status: number; data: unknown; kljuc: string }> {
  const izvedi = async (kljuc: string) => {
    let res: Response;
    try {
      res = await o.fetchFn(`${o.naslov}${pot}`, {
        method: metoda,
        headers: {
          accept: "application/json",
          "x-n8n-api-key": kljuc,
          ...(telo !== undefined ? { "content-type": "application/json" } : {}),
        },
        body: telo !== undefined ? JSON.stringify(telo) : undefined,
        redirect: "manual",
        signal: AbortSignal.timeout(ROK_API_MS),
      });
    } catch {
      throw new N8nNapaka("ni-povezave");
    }
    let data: unknown = null;
    try {
      // naloga 56: izvedbe z vsebino poste so lahko velike - telo je omejeno, preden se razcleni (samo tam, kjer klicatelj poda mejo)
      const besedilo = await beriOmejeno(res, mejaTelesa ?? Number.MAX_SAFE_INTEGER);
      // slepi pregled 56 (13): prevelik odgovor je napaka, ne prazen seznam (posta bi se sicer pokazala kot prazen predal)
      if (besedilo === null) throw new N8nNapaka("oblika");
      data = JSON.parse(besedilo);
    } catch (e) {
      if (e instanceof N8nNapaka) throw e;
      data = null;
    }
    return { status: res.status, data, kljuc };
  };

  let kljuc = await zagotoviKljuc(root, o);
  let r = await izvedi(kljuc);
  // Ce kljuc ne velja vec (401/403), enkrat poskusi obnoviti prek pripraviRacunN8n
  if (r.status === 401 || r.status === 403) {
    const pr = await pripraviRacunN8n(root, { naslov: o.naslov, fetchFn: o.fetchFn, zdaj: o.zdaj });
    if (!pr.ok) throw new N8nNapaka(pr.razlog ?? "ni-kljuca");
    kljuc = (await preberiKljucN8n(root)) ?? "";
    if (!kljuc) throw new N8nNapaka("ni-kljuca");
    r = await izvedi(kljuc);
  }
  return r;
}

function razberiTok(surov: unknown): TokN8n | null {
  if (!surov || typeof surov !== "object") return null;
  const x = surov as Record<string, unknown>;
  const id = typeof x.id === "number" ? String(x.id) : typeof x.id === "string" ? x.id.trim() : "";
  if (!veljavenIdTokaN8n(id)) return null;
  const ime = ocistiBesediloN8n(x.name, 120) || `Tok ${id}`;
  const aktiven = x.active === true;
  const posodobljen = typeof x.updatedAt === "string" ? x.updatedAt.slice(0, 40) : null;
  let webhookPot: string | null = null;
  const vrste = Array.isArray(x.nodes) ? (x.nodes as Array<Record<string, unknown>>).map((n) => n?.type) : [];
  // »posiljanje« = SAMO Linin tok (Send Email + webhook z nakljucno Linino potjo, tudi ko je neaktiven); drugi tokovi s Send Email
  // ostanejo navadni tokovi kot prej (zagon s potrditvijo). Tok s Send Email nikoli ne velja za bralnega.
  const poti = Array.isArray(x.nodes)
    ? (x.nodes as Array<Record<string, unknown>>).filter((n) => n?.type === "n8n-nodes-base.webhook").map((n) => (n.parameters as Record<string, unknown> | undefined)?.path)
    : [];
  const posta = vrste.includes(VRSTA_SMTP)
    ? poti.some(jePotPosiljanja)
      ? ("posiljanje" as const)
      : null
    : vrste.includes(VRSTA_IMAP)
      ? ("branje" as const)
      : null;
  if (aktiven && Array.isArray(x.nodes)) {
    for (const n of x.nodes as Array<Record<string, unknown>>) {
      if (n?.type === "n8n-nodes-base.webhook" && n.parameters && typeof n.parameters === "object") {
        const p = varnaPotWebhooka((n.parameters as Record<string, unknown>).path);
        if (p) {
          webhookPot = p;
          break;
        }
      }
    }
  }
  return { id, ime, aktiven, posodobljen, ...(webhookPot ? { webhookPot } : {}), ...(posta ? { posta } : {}) };
}

/** Prebere seznam tokov iz lokalnega n8n (samo branje; ob prvi rabi pripravi racun in kljuc). */
export async function seznamTokovN8n(dir?: string, odvisnosti: OdvisnostiN8n = {}): Promise<TokN8n[]> {
  const root = resolveDataDir(dir);
  const o = odv(odvisnosti);
  const r = await klicApiN8n(root, o, "GET", `/api/v1/workflows?limit=${NAJVEC_TOKOV_N8N}`);
  if (r.status < 200 || r.status >= 300) throw new N8nNapaka("ni-povezave");
  const surovi = Array.isArray(r.data) ? r.data : Array.isArray((r.data as { data?: unknown })?.data) ? ((r.data as { data: unknown[] }).data) : [];
  return surovi.map(razberiTok).filter((t): t is TokN8n => t !== null).slice(0, NAJVEC_TOKOV_N8N);
}

async function najdiTok(root: string, o: Odv, cilj: string, samoId = false): Promise<TokN8n> {
  const c = ocistiBesediloN8n(cilj, 120);
  if (!c) throw new N8nNapaka("oblika");
  const tokovi = await seznamTokovN8n(root, o);
  const poId = tokovi.find((t) => t.id === c);
  if (poId) return poId;
  // zagon po dovoljenju za podobne: samo natancen ID (ime bi se lahko ujemalo z drugim tokom)
  if (samoId) throw new N8nNapaka("ni-najdeno");
  const nizko = c.toLowerCase();
  const natancno = tokovi.find((t) => t.ime.toLowerCase() === nizko);
  if (natancno) return natancno;
  const delno = tokovi.filter((t) => t.ime.toLowerCase().includes(nizko));
  if (delno.length === 1) return delno[0]!;
  throw new N8nNapaka("ni-najdeno");
}

function preveriMejoCakajocih(predlogi: PredlogN8n[], izvor: IzvorN8n, zdaj: Date): void {
  for (const p of predlogi) if (jePotekel(p, zdaj)) p.stanje = "poteklo";
  const jeLina = izvor === "lina";
  const st = predlogi.filter((p) => p.stanje === "caka" && (p.izvor === "lina") === jeLina).length;
  if (st >= (jeLina ? NAJVEC_CAKAJOCIH_LINE_N8N : NAJVEC_CAKAJOCIH_N8N)) throw new N8nNapaka("polno-cakajoce");
}

/** Pripravi PREDLOG za ustvarjanje toka iz opisa; v n8n se ne ustvari nic, dokler lastnik ne potrdi. */
export async function predlagajUstvarjanjeTokaN8n(
  dir: string | undefined,
  izvor: IzvorN8n,
  opis: string,
  ime?: string,
  odvisnosti: OdvisnostiN8n = {},
): Promise<PredlogN8n> {
  const root = resolveDataDir(dir);
  const o = odv(odvisnosti);
  if (!(await jeN8nVklopljen(root))) throw new N8nNapaka("izklopljeno");
  if (typeof opis !== "string" || imaNevidneN8n(opis) || (typeof ime === "string" && imaNevidneN8n(ime))) throw new N8nNapaka("oblika");
  const cistOpis = ocistiBesediloN8n(opis, 400);
  if (cistOpis.length < 3) throw new N8nNapaka("oblika");
  const { definicija, povzetek } = sestaviTokIzOpisa(cistOpis, ime, o.jezik);
  return vVrsti(root, async () => {
    const s = await preberiPredloge(root);
    const zdaj = o.zdaj();
    preveriMejoCakajocih(s.predlogi, izvor, zdaj);
    const p: PredlogN8n = {
      id: randomBytes(8).toString("hex"),
      vrsta: "ustvari",
      izvor,
      stanje: "caka",
      zgostitev: zgostitevPredlogaN8n({ vrsta: "ustvari", imeToka: definicija.name, opis: cistOpis, definicija }),
      ustvarjeno: zdaj.toISOString(),
      potrjeno: null,
      zakljuceno: null,
      tokId: null,
      imeToka: definicija.name,
      opis: cistOpis,
      definicija,
      povzetek,
      rezultat: null,
      izvedbaId: null,
      razlog: null,
    };
    s.predlogi.push(p);
    await zapisiPredloge(root, s);
    (await import("./n8n-vprasanja.server.ts")).premostiPredlogN8n(root, p, odvisnosti);
    return p;
  });
}

/** Pripravi PREDLOG za zagon obstojecega toka; v n8n se ne zazene nic, dokler lastnik ne potrdi. */
export async function predlagajZagonTokaN8n(
  dir: string | undefined,
  izvor: IzvorN8n,
  cilj: string,
  odvisnosti: OdvisnostiN8n = {},
  moznosti: { samoId?: boolean } = {},
): Promise<PredlogN8n> {
  const root = resolveDataDir(dir);
  const o = odv(odvisnosti);
  if (!(await jeN8nVklopljen(root))) throw new N8nNapaka("izklopljeno");
  if (typeof cilj !== "string" || imaNevidneN8n(cilj)) throw new N8nNapaka("oblika");
  const tok = await najdiTok(root, o, cilj, moznosti.samoId === true);
  // naloga 56: tok, ki posilja e-posto, se zazene SAMO prek predlagajPosiljanjeN8n (potrjen prejemnik, zadeva, besedilo) -
  // nikoli kot navaden zagon (lastnik, telefon, kanal, dovoljenje za podobne)
  if (tok.posta === "posiljanje") throw new N8nNapaka("oblika");
  const povzetek = o.jezik === "en" ? `Run workflow "${tok.ime}" (ID: ${tok.id}).` : `Zagon toka »${tok.ime}« (ID: ${tok.id}).`;
  return vVrsti(root, async () => {
    const s = await preberiPredloge(root);
    const zdaj = o.zdaj();
    preveriMejoCakajocih(s.predlogi, izvor, zdaj);
    const p: PredlogN8n = {
      id: randomBytes(8).toString("hex"),
      vrsta: "zazeni",
      izvor,
      stanje: "caka",
      zgostitev: zgostitevPredlogaN8n({ vrsta: "zazeni", tokId: tok.id, imeToka: tok.ime, opis: cilj.trim() }),
      ustvarjeno: zdaj.toISOString(),
      potrjeno: null,
      zakljuceno: null,
      tokId: tok.id,
      imeToka: tok.ime,
      opis: ocistiBesediloN8n(cilj, 120),
      definicija: null,
      povzetek,
      rezultat: null,
      izvedbaId: null,
      razlog: null,
    };
    s.predlogi.push(p);
    await zapisiPredloge(root, s);
    (await import("./n8n-vprasanja.server.ts")).premostiPredlogN8n(root, p, odvisnosti);
    return p;
  });
}

// ------------------------------------------------------------------ Naloga 56: e-posta prek n8n (IMAP branje, SMTP posiljanje)

/**
 * Krog 2 (3): tok posiljanja mora biti Linin: natanko eno vozlisce Send Email, ki prejemnika, zadevo in besedilo vzame iz webhooka
 * (prejemnik ni vpisan v tok), in nobeno drugo vozlisce, ki bi telo posredovalo drugam.
 */
const PARAMETRI_SMTP: Record<string, string> = { toEmail: "={{ $json.body.za }}", subject: "={{ $json.body.zadeva }}", text: "={{ $json.body.besedilo }}" };
const DOVOLJENE_VRSTE_POSILJANJA = new Set(["n8n-nodes-base.webhook", "n8n-nodes-base.set", VRSTA_SMTP]);
/**
 * Naloga 70 (Grokov slepi pregled #3): SMTP samo z dovoljenimi kljuci (html, priloge, cc/bcc, replyTo - na vrhu ali v options - zavrnjeni);
 * fromEmail vpise lastnik v n8n, a samo kot dobesedno besedilo (ne izraz). Set samo Linina predloga: imena iz PRIPRAVA_SET, dobesedne
 * vrednosti (ime »body.besedilo« ali izraz »={{…}}« bi pred SMTP prepisal potrjeno telo).
 */
const KLJUCI_SMTP = new Set([...Object.keys(PARAMETRI_SMTP), "fromEmail", "emailFormat", "options", "resource", "operation"]);
const IMENA_SET = new Set(["naloga", "kategorija", "urnik", "ustvarila"]);
const zapis = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const dobesedno = (v: unknown) => typeof v === "string" && !v.startsWith("=") && !v.includes("{{");

function jeLininSmtp(p: Record<string, unknown>): boolean {
  const options = p.options === undefined ? {} : zapis(p.options);
  return Object.keys(p).every((k) => KLJUCI_SMTP.has(k)) && Object.entries(PARAMETRI_SMTP).every(([k, v]) => p[k] === v)
    && (p.fromEmail === undefined || dobesedno(p.fromEmail)) && (p.emailFormat === undefined || p.emailFormat === "text")
    && (p.resource === undefined || p.resource === "email") && (p.operation === undefined || p.operation === "send")
    && !!options && Object.entries(options).every(([k, v]) => k === "appendAttribution" && typeof v === "boolean");
}

function jeLininSet(p: Record<string, unknown>): boolean {
  // includeOtherFields (Set 3.3+ sicer zavrze body pred SMTP; pravi n8n NEPREVERJEN): samo boolean in include »all«, imena ostanejo Linina
  if (!Object.keys(p).every((k) => ["assignments", "options", "includeOtherFields", "include"].includes(k))) return false;
  if ((p.includeOtherFields !== undefined && typeof p.includeOtherFields !== "boolean") || (p.include !== undefined && p.include !== "all")) return false;
  if (p.options !== undefined && Object.keys(zapis(p.options) ?? { x: 1 }).length) return false;
  const a = zapis(p.assignments);
  if (!a || Object.keys(a).some((k) => k !== "assignments") || !Array.isArray(a.assignments)) return false;
  return a.assignments.every((x) => {
    const d = zapis(x);
    return !!d && Object.keys(d).every((k) => ["id", "name", "value", "type"].includes(k)) && IMENA_SET.has(String(d.name))
      && dobesedno(d.value) && d.type === "string";
  });
}

export function jeLininTokPosiljanja(surov: unknown): boolean {
  const vozlisca = (surov as { nodes?: unknown })?.nodes;
  if (!Array.isArray(vozlisca)) return false;
  const smtp = vozlisca.filter((n) => (n as { type?: unknown })?.type === VRSTA_SMTP);
  if (smtp.length !== 1 || !vozlisca.every((n) => DOVOLJENE_VRSTE_POSILJANJA.has(String((n as { type?: unknown })?.type)))) return false;
  const params = (n: unknown) => zapis((n as { parameters?: unknown }).parameters ?? {});
  return vozlisca.every((n) => {
    const p = params(n);
    const vrsta = (n as { type?: unknown }).type;
    return !!p && (vrsta === VRSTA_SMTP ? jeLininSmtp(p) : vrsta === "n8n-nodes-base.set" ? jeLininSet(p) : true);
  });
}

export type PrejetaPosta = { id: string; od: string; naslov: string | null; zadeva: string; datum: string; besedilo: string };
export const NAJVEC_ZNAKOV_POSTE = 4000;
export const NAJVEC_ZNAKOV_ODGOVORA_POSTE = 1500;
const E_NASLOV = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+$/;

export function veljavenEnaslov(v: unknown): v is string {
  return typeof v === "string" && v.length <= 254 && E_NASLOV.test(v);
}

/** Besedilo iz nezaupanega vira za predlog: brez nevidnih znakov (vrstice ostanejo) in brez oznake potrditve »(n8n ID: …)«. */
export function ocistiBesediloPoste(v: unknown, meja: number): string {
  if (typeof v !== "string") return "";
  const s = v
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\p{Cf}\p{Zl}\p{Zp}\u{E0000}-\u{E007F}\u{FE00}-\u{FE0F}]/gu, " ")
    .replace(/\(\s*n8n\s+ID\s*:/gi, "(n8n-ID ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return Array.from(s).slice(0, meja).join("");
}

function besediloPolja(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") {
    const x = v as Record<string, unknown>;
    if (typeof x.text === "string") return x.text;
    if (Array.isArray(x.value)) return x.value.map((a) => (a && typeof a === "object" ? String((a as Record<string, unknown>).address ?? "") : "")).join(", ");
  }
  return "";
}

/**
 * Naslov posiljatelja: iz strukturiranega polja (value[0].address) ali iz <...> v besedilu; vec naslovov ali naslov samo v imenu
 * (»direktor@x« <napadalec@y>) - slepi pregled 56 (7) - da pravi naslov v <...> ali nic.
 */
function naslovPosiljatelja(v: unknown): string | null {
  if (v && typeof v === "object") {
    const x = v as Record<string, unknown>;
    const a = Array.isArray(x.value) && x.value.length === 1 ? (x.value[0] as Record<string, unknown> | undefined)?.address : undefined;
    return veljavenEnaslov(a) ? a : null;
  }
  if (typeof v !== "string") return null;
  const s = v.slice(0, 1000);
  const v_oklepaju = [...s.matchAll(/<([^<>\s]{3,254})>/g)].map((m) => m[1]!);
  if (v_oklepaju.length) return v_oklepaju.length === 1 && veljavenEnaslov(v_oklepaju[0]) ? v_oklepaju[0]! : null;
  const t = s.trim();
  return veljavenEnaslov(t) ? t : null;
}

/** Iz enega izdelka sprozilca IMAP (NEPREVERJENO s pravim n8n: polja from, subject, date, text/textPlain/textHtml). */
function razberiPosto(json: Record<string, unknown>, id: string): PrejetaPosta | null {
  // vsa polja so napadalceva: najprej skrajsana (pred regexi), brez oznake potrditve (lastnikov »da« po seznamu ne sme potrditi tujega predloga)
  const polje = (v: unknown, meja: number) => ocistiBesediloN8n(ocistiBesediloPoste(besediloPolja(v).slice(0, meja * 2), meja * 2), meja);
  const od = polje(json.from, 200);
  // slepi pregled 56 (1): HTML skrajsan PRED regexom, regex brez < v razredu je linearen
  const html = besediloPolja(json.textHtml).slice(0, NAJVEC_ZNAKOV_POSTE * 25).replace(/<[^<>]*>/g, " ");
  const surovo = (besediloPolja(json.text) || besediloPolja(json.textPlain) || html).slice(0, NAJVEC_ZNAKOV_POSTE * 4);
  const zadeva = polje(json.subject, 200);
  if (!od && !zadeva && !surovo) return null;
  return { id, od, naslov: naslovPosiljatelja(json.from), zadeva, datum: polje(json.date, 40), besedilo: ocistiBesediloPoste(surovo, NAJVEC_ZNAKOV_POSTE) };
}

/**
 * Prejeta posta iz izvedb toka z vozliscem Email Trigger (IMAP): samo BRANJE prek API n8n (izvedba toka se ne sprozi, gesla ostanejo v n8n).
 * Vsebina je NEZAUPAN podatek (klicatelj jo da modelu samo kot podatek).
 */
export async function prejetaPostaN8n(dir: string | undefined, odvisnosti: OdvisnostiN8n = {}, najvec = 10): Promise<PrejetaPosta[]> {
  const root = resolveDataDir(dir);
  const o = odv(odvisnosti);
  if (!(await jeN8nVklopljen(root))) throw new N8nNapaka("izklopljeno");
  const tok = (await seznamTokovN8n(root, o)).find((t) => t.posta === "branje");
  if (!tok) throw new N8nNapaka("ni-najdeno");
  const n = Math.min(Math.max(1, najvec), 20);
  const r = await klicApiN8n(root, o, "GET", `/api/v1/executions?workflowId=${encodeURIComponent(tok.id)}&includeData=true&limit=${n}`, undefined, MEJA_TELESA_API);
  if (r.status < 200 || r.status >= 300) throw new N8nNapaka("ni-povezave");
  const izvedbe = Array.isArray((r.data as { data?: unknown })?.data) ? ((r.data as { data: unknown[] }).data) : [];
  const posta: PrejetaPosta[] = [];
  for (const iz of izvedbe) {
    const e = iz as { id?: unknown; data?: { resultData?: { runData?: Record<string, unknown> } } };
    const tek = e?.data?.resultData?.runData;
    if (!tek || typeof tek !== "object") continue;
    const id = ocistiBesediloN8n(String(e.id ?? ""), 64);
    for (const teki of Object.values(tek)) {
      const izdelki = (teki as Array<{ data?: { main?: Array<Array<{ json?: unknown }>> } }>)?.[0]?.data?.main?.[0];
      if (!Array.isArray(izdelki)) continue;
      izdelki.forEach((iz2, i) => {
        if (posta.length >= n || !iz2?.json || typeof iz2.json !== "object") return;
        const p = razberiPosto(iz2.json as Record<string, unknown>, `${id}-${i}`);
        if (p) posta.push(p);
      });
      break; // prvo vozlisce (sprozilec IMAP) nosi posto
    }
    if (posta.length >= n) break;
  }
  return posta;
}

/**
 * Predlog POSILJANJA e-poste prek toka s Send Email (SMTP) in webhookom. Prejemnik in zadeva sta doloceni s kodo (iz prejete poste),
 * model da samo besedilo. Nic se ne poslje, dokler lastnik ne potrdi ENKRAT (zgostitev veze prejemnika, zadevo in besedilo);
 * dovoljenje za podobne za posiljanje ne velja.
 */
export async function predlagajPosiljanjeN8n(dir: string | undefined, izvor: IzvorN8n, vhod: PosiljanjeN8n, odvisnosti: OdvisnostiN8n = {}): Promise<PredlogN8n> {
  const root = resolveDataDir(dir);
  const o = odv(odvisnosti);
  if (!(await jeN8nVklopljen(root))) throw new N8nNapaka("izklopljeno");
  const za = typeof vhod?.za === "string" ? vhod.za.trim() : "";
  const zadeva = ocistiBesediloN8n(ocistiBesediloPoste(vhod?.zadeva, 200), 200);
  const besedilo = ocistiBesediloPoste(vhod?.besedilo, NAJVEC_ZNAKOV_ODGOVORA_POSTE);
  if (!veljavenEnaslov(za) || !zadeva || besedilo.length < 2) throw new N8nNapaka("oblika");
  // slepi pregled 56 (8): samo tok z Linino potjo webhooka (lina-posta-poslji-<nakljucno>), ne prvi tuj tok s Send Email
  const tok = (await seznamTokovN8n(root, o)).find((t) => t.posta === "posiljanje" && t.aktiven && jePotPosiljanja(t.webhookPot));
  if (!tok) throw new N8nNapaka("ni-najdeno");
  const v: PosiljanjeN8n = { za, zadeva, besedilo };
  // krog 2 (3): cas zadnje spremembe toka je v zgostitvi - tok, spremenjen med predlogom in »da«, se ne zazene
  const opis = `posiljanje|${tok.posodobljen ?? ""}`;
  const povzetek =
    o.jezik === "en"
      ? `Send email - To: ${za}; Subject: ${zadeva}; Text: «${besedilo}». It is sent only after your one-time confirmation (Allow once).`
      : `Pošljem e-pošto - Za: ${za}; Zadeva: ${zadeva}; Besedilo: «${besedilo}». Pošlje se samo po vaši enkratni potrditvi (Dovoli enkrat).`;
  return vVrsti(root, async () => {
    const s = await preberiPredloge(root);
    const zdaj = o.zdaj();
    preveriMejoCakajocih(s.predlogi, izvor, zdaj);
    const p: PredlogN8n = {
      id: randomBytes(8).toString("hex"),
      vrsta: "zazeni",
      izvor,
      stanje: "caka",
      zgostitev: zgostitevPredlogaN8n({ vrsta: "zazeni", tokId: tok.id, imeToka: tok.ime, opis, vhod: v }),
      ustvarjeno: zdaj.toISOString(),
      potrjeno: null,
      zakljuceno: null,
      tokId: tok.id,
      imeToka: tok.ime,
      opis,
      definicija: null,
      povzetek,
      rezultat: null,
      izvedbaId: null,
      razlog: null,
      vhod: v,
    };
    s.predlogi.push(p);
    await zapisiPredloge(root, s);
    (await import("./n8n-vprasanja.server.ts")).premostiPredlogN8n(root, p, odvisnosti);
    return p;
  });
}

/** Odkloni cakajoci predlog; v n8n se ne zgodi nic. */
export async function odkloniPredlogN8n(dir: string | undefined, id: string, odvisnosti: OdvisnostiN8n = {}): Promise<PredlogN8n> {
  const root = resolveDataDir(dir);
  const o = odv(odvisnosti);
  if (!ID_PREDLOGA.test(id)) throw new N8nNapaka("ni-najdeno");
  return vVrsti(root, async () => {
    const s = await preberiPredloge(root);
    const p = s.predlogi.find((x) => x.id === id);
    if (!p || p.stanje !== "caka") throw new N8nNapaka("ni-najdeno");
    p.stanje = "odklonjeno";
    p.zakljuceno = o.zdaj().toISOString();
    await zapisiPredloge(root, s);
    (await import("./n8n-vprasanja.server.ts")).zapriPremoscenPredlogN8n(p.id, false, "n8n");
    return p;
  });
}

/**
 * Potrdi cakajoci predlog (enkratno, vezano na id + zgostitev), izvede v lokalnem n8n in rezultat sporoci v pogovor.
 */
export async function potrdiPredlogN8n(
  dir: string | undefined,
  id: string,
  zgostitev: string,
  odvisnosti: OdvisnostiN8n = {},
): Promise<PredlogN8n> {
  const root = resolveDataDir(dir);
  const o = odv(odvisnosti);
  if (!(await jeN8nVklopljen(root))) throw new N8nNapaka("izklopljeno");
  if (!ID_PREDLOGA.test(id) || typeof zgostitev !== "string" || !/^[a-f0-9]{64}$/.test(zgostitev)) throw new N8nNapaka("zgostitev");

  // Atomarno prevzemi predlog (prepreci dvojno izvedbo ob hkratni potrditvi)
  const prevzet = await vVrsti(root, async () => {
    const s = await preberiPredloge(root);
    const zdaj = o.zdaj();
    const p = s.predlogi.find((x) => x.id === id);
    if (!p || p.stanje !== "caka") throw new N8nNapaka("ni-najdeno");
    if (jePotekel(p, zdaj)) {
      p.stanje = "poteklo";
      await zapisiPredloge(root, s);
      throw new N8nNapaka("poteklo");
    }
    if (p.zgostitev !== zgostitev) throw new N8nNapaka("zgostitev");
    // naloga 56: zgostitev posiljanja se izracuna znova iz vsebine (spremenjen prejemnik/besedilo v datoteki = neujemanje)
    if (p.vhod && zgostitevPredlogaN8n({ vrsta: p.vrsta, tokId: p.tokId, imeToka: p.imeToka, opis: p.opis, vhod: p.vhod }) !== zgostitev) throw new N8nNapaka("zgostitev");
    p.potrjeno = zdaj.toISOString();
    (await import("./n8n-vprasanja.server.ts")).zapriPremoscenPredlogN8n(p.id, true, "n8n");
    // Zacasno oznaci kot zakljucen/v obdelavi, da ponovna potrditev takoj pade
    p.stanje = "napaka";
    // posta: sesutje po oddaji pusti »izid ni znan«, ne »ni uspelo« (koncni zapis ga prepise)
    p.razlog = p.vrsta === "ustvari" ? "ustvari" : p.vhod ? "neznan-izid" : "zagon";
    await zapisiPredloge(root, s);
    return { ...p };
  });

  let koncni: PredlogN8n = prevzet;
  let skrivnost = "";
  try {
    if (prevzet.vrsta === "ustvari") {
      if (!prevzet.definicija) throw new N8nNapaka("oblika");
      const r = await klicApiN8n(root, o, "POST", "/api/v1/workflows", prevzet.definicija);
      skrivnost = r.kljuc;
      if (r.status < 200 || r.status >= 300) throw new N8nNapaka("ustvari");
      const tok = razberiTok((r.data as { data?: unknown })?.data ?? r.data);
      if (!tok) throw new N8nNapaka("ustvari");
      koncni = {
        ...prevzet,
        stanje: "koncano",
        tokId: tok.id,
        imeToka: tok.ime,
        razlog: null,
        zakljuceno: o.zdaj().toISOString(),
      };
      koncni.rezultat = oblikujIzidN8n(koncni, o.jezik);
    } else {
      if (!veljavenIdTokaN8n(prevzet.tokId)) throw new N8nNapaka("ni-najdeno");
      const rTok = await klicApiN8n(root, o, "GET", `/api/v1/workflows/${prevzet.tokId}`);
      skrivnost = rTok.kljuc;
      if (rTok.status < 200 || rTok.status >= 300) throw new N8nNapaka("ni-najdeno");
      const tok = razberiTok((rTok.data as { data?: unknown })?.data ?? rTok.data);
      if (!tok) throw new N8nNapaka("ni-najdeno");

      // naloga 56: tok posiljanja samo s potrjenim vhodom in samo prek webhooka; navaden zagon toka posiljanja ali vhod drugemu toku ne
      if ((tok.posta === "posiljanje") !== Boolean(prevzet.vhod) || (prevzet.vhod && !jePotPosiljanja(tok.webhookPot))) throw new N8nNapaka("oblika");
      if (prevzet.vhod && (prevzet.opis !== `posiljanje|${tok.posodobljen ?? ""}` || !jeLininTokPosiljanja((rTok.data as { data?: unknown })?.data ?? rTok.data))) throw new N8nNapaka("oblika");
      let ok = false;
      // Linger (15. 12. 2026): posta je bila oddana, odgovora ni - izid ni znan (ne »ni uspelo«, da lastnik ne poslje znova na slepo).
      let neznano = false;
      if (tok.webhookPot) {
        try {
          const wh = await o.fetchFn(`${o.naslov}/webhook/${tok.webhookPot}`, {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify(prevzet.vhod ? { izvor: "lina", za: prevzet.vhod.za, zadeva: prevzet.vhod.zadeva, besedilo: prevzet.vhod.besedilo } : { izvor: "lina" }),
            redirect: "manual",
            // krog 2 (8): posiljanje caka konec toka (lastNode, SMTP) - daljsi rok, da pocasen streznik ne javi napake ob poslani posti
            signal: AbortSignal.timeout(prevzet.vhod ? 60_000 : ROK_API_MS),
          });
          ok = wh.ok;
          neznano = Boolean(prevzet.vhod) && wh.status >= 500; // napaka prehoda ali vozlisca po SMTP: posta je morda odsla
        } catch (e) {
          ok = false;
          neznano = Boolean(prevzet.vhod) && !napakaPredOddajo(e);
        }
      } else {
        // Uradni ukaz n8n CLI v vsebniku (brez lupine, ID preverjen z veljavenIdTokaN8n)
        // Glavni n8n v vsebniku ze drzi vrata posrednika nalog 5679: »n8n execute« potrebuje druga (izmerjeno 24. 11. 2026, n8n 2.48.7).
        const iz = await o.docker(["exec", "-e", "N8N_RUNNERS_BROKER_PORT=5690", N8N_IME_VSEBNIKA, "n8n", "execute", "--id", tok.id]);
        ok = iz.koda === 0;
      }

      let izvedbaId: string | null = null;
      const rIzv = await klicApiN8n(root, o, "GET", `/api/v1/executions?workflowId=${encodeURIComponent(tok.id)}&limit=1`).catch(() => null);
      if (rIzv && rIzv.status >= 200 && rIzv.status < 300) {
        const seznam = Array.isArray(rIzv.data) ? rIzv.data : Array.isArray((rIzv.data as { data?: unknown })?.data) ? ((rIzv.data as { data: unknown[] }).data) : [];
        const zadnja = seznam[0] as Record<string, unknown> | undefined;
        if (zadnja && (typeof zadnja.id === "string" || typeof zadnja.id === "number")) {
          const cId = ocistiBesediloN8n(String(zadnja.id), 64);
          if (cId) izvedbaId = cId;
          // posta: uspesen webhook in izvedba z napako se ne izkljucujeta (zgodnji odgovor toka ali starejsa izvedba) - izid ni znan
          if (zadnja.status === "error") {
            if (prevzet.vhod && ok) neznano = true;
            ok = false;
          }
        }
      }

      koncni = {
        ...prevzet,
        stanje: ok ? "koncano" : "napaka",
        tokId: tok.id,
        imeToka: tok.ime,
        izvedbaId: neznano ? null : izvedbaId,
        razlog: ok ? null : neznano ? "neznan-izid" : "zagon",
        zakljuceno: o.zdaj().toISOString(),
      };
      koncni.rezultat = hideSecret(oblikujIzidN8n(koncni, o.jezik), skrivnost);
    }
  } catch (e) {
    const razlog: RazlogN8n = e instanceof N8nNapaka ? e.razlog : prevzet.vrsta === "ustvari" ? "ustvari" : "zagon";
    koncni = {
      ...prevzet,
      stanje: "napaka",
      razlog,
      zakljuceno: o.zdaj().toISOString(),
    };
    koncni.rezultat = hideSecret(oblikujIzidN8n(koncni, o.jezik), skrivnost);
  }

  await vVrsti(root, async () => {
    const s = await preberiPredloge(root);
    const i = s.predlogi.findIndex((x) => x.id === koncni.id);
    if (i >= 0) s.predlogi[i] = koncni;
    await zapisiPredloge(root, s);
  });

  if (koncni.rezultat) {
    await o.obvesti(root, hideSecret(koncni.rezultat, skrivnost)).catch(() => undefined);
  }
  return koncni;
}

// ------------------------------------------------------------------ Dovoljenje za podobne (02f): samo zagon istega toka

/**
 * Predlog zagona na pobudo LASTNIKA (namizje ali njegov ukaz v pogovoru): ce je lastnik za ta tok (ID) ze dal dovoljenje za podobne,
 * se predlog takoj potrdi; sicer caka. Dovoljenje seje lastnika (brez naprave); uporaba gre v dnevnik dovoljenj.
 */
async function predlagajZagonLastnika(root: string, cilj: string, o: Odv): Promise<PredlogN8n> {
  const p = await predlagajZagonTokaN8n(root, "lastnik", cilj, o);
  if (!veljavenIdTokaN8n(p.tokId) || !(await najdiDovoljenje(root, "n8n-zagon", { tok: p.tokId }, {}, o.zdaj()))) return p;
  return potrdiPredlogN8n(root, p.id, p.zgostitev, o);
}

/** Lastnikova izbira »Velja tudi za vse podobne« ob potrditvi ZAGONA (samo strogo true; ustvarjanje toka nikoli). */
async function dovoliPodobneZagone(root: string, p: PredlogN8n, podobne: unknown, o: Odv): Promise<void> {
  if (podobne !== true || p.vrsta !== "zazeni" || p.vhod || !veljavenIdTokaN8n(p.tokId)) return;
  await zapisiDovoljenje(root, "n8n-zagon", { tok: p.tokId }, { kdo: "lastnik" }, o.zdaj()).catch(() => undefined);
}

// ------------------------------------------------------------------ Javno stanje in ukazi (namizje z requireOwner)

export type JavnoStanjeN8n = {
  vklopljeno: boolean;
  geslo: boolean;
  pripravljen: boolean;
  povezan: boolean;
  tokovi: TokN8n[];
  predlogi: PredlogN8n[];
  napaka: RazlogN8n | null;
};

async function javnoStanje(root: string, o: Odv): Promise<JavnoStanjeN8n> {
  const vklopljeno = await jeN8nVklopljen(root);
  const geslo = await ownerExists(root);
  const pripravljen = await imaKljucN8n(root);
  const zdaj = o.zdaj();
  const s = await preberiPredloge(root);
  const predlogi = [...s.predlogi].reverse().map((p) => (jePotekel(p, zdaj) ? { ...p, stanje: "poteklo" as const } : p));
  if (!vklopljeno) return { vklopljeno: false, geslo, pripravljen, povezan: false, tokovi: [], predlogi, napaka: null };
  try {
    const tokovi = await seznamTokovN8n(root, o);
    return { vklopljeno: true, geslo, pripravljen: await imaKljucN8n(root), povezan: true, tokovi, predlogi, napaka: null };
  } catch (e) {
    const napaka: RazlogN8n = e instanceof N8nNapaka ? e.razlog : "ni-povezave";
    return { vklopljeno: true, geslo, pripravljen: await imaKljucN8n(root), povezan: false, tokovi: [], predlogi, napaka };
  }
}

export async function stanjeN8n(token: string | null, dir?: string, odvisnosti: OdvisnostiN8n = {}): Promise<JavnoStanjeN8n> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return javnoStanje(root, odv(odvisnosti));
}

export async function ukazN8n(token: string | null, ukaz: unknown, dir?: string, odvisnosti: OdvisnostiN8n = {}): Promise<JavnoStanjeN8n> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const o = odv(odvisnosti);
  const u = ukaz && typeof ukaz === "object" && !Array.isArray(ukaz) ? (ukaz as Record<string, unknown>) : {};
  switch (u.ukaz) {
    case "pripravi": {
      if (!(await jeN8nVklopljen(root))) throw new N8nNapaka("izklopljeno");
      const pr = await pripraviRacunN8n(root, { naslov: o.naslov, fetchFn: o.fetchFn, zdaj: o.zdaj });
      if (!pr.ok) throw new N8nNapaka(pr.razlog ?? "ni-kljuca");
      break;
    }
    case "seznam":
      await seznamTokovN8n(root, o);
      break;
    case "predlog_ustvari":
      await predlagajUstvarjanjeTokaN8n(root, "lastnik", String(u.opis ?? ""), typeof u.ime === "string" ? u.ime : undefined, o);
      break;
    case "predlog_zazeni":
      await predlagajZagonLastnika(root, String(u.cilj ?? ""), o);
      break;
    case "potrdi": {
      const p = await potrdiPredlogN8n(root, String(u.id ?? ""), String(u.zgostitev ?? ""), o);
      await dovoliPodobneZagone(root, p, u.podobne, o);
      break;
    }
    case "odkloni":
      await odkloniPredlogN8n(root, String(u.id ?? ""), o);
      break;
    default:
      throw new N8nNapaka("ukaz");
  }
  return javnoStanje(root, o);
}

// ------------------------------------------------------------------ Pogovor z Lino (neposredno + oznake modela)

async function zadnjiCakajoci(root: string, zdaj: Date, id?: string): Promise<PredlogN8n | null> {
  const s = await preberiPredloge(root);
  const cakajoci = s.predlogi.filter((p) => p.stanje === "caka" && !jePotekel(p, zdaj));
  if (id) return cakajoci.find((p) => p.id === id) ?? null;
  return cakajoci.at(-1) ?? null;
}

/**
 * Neposredni ukazi lastnika za n8n v pogovoru (seznam, predlog ustvarjanja/zagona, potrditev/odklonitev).
 * Vrne odgovor kode (ki ga asistentPogovor shrani v pogovor) ali null, ce sporocilo ni n8n ukaz.
 */
export async function obdelajNeposredniN8n(
  root: string,
  novo: string,
  zadnjiLinin: string,
  odvisnosti: OdvisnostiN8n = {},
): Promise<string | null> {
  const o = odv(odvisnosti);
  let namera = razberiNameroN8n(novo);
  if (!namera) {
    const kratka = jeKratkaPotrditev(novo);
    const idIzZadnjega = kratka ? jeSporociloPotrditveN8n(zadnjiLinin) : null;
    if (kratka && idIzZadnjega) namera = { vrsta: kratka, id: idIzZadnjega };
  }
  if (!namera) return null;

  if (!(await jeN8nVklopljen(root))) return opisRazlogaN8n("izklopljeno", o.jezik);

  try {
    if (namera.vrsta === "seznam") {
      return oblikujSeznamTokovN8n(await seznamTokovN8n(root, o), o.jezik);
    }
    if (namera.vrsta === "ustvari") {
      const p = await predlagajUstvarjanjeTokaN8n(root, "lastnik", namera.opis, namera.ime, o);
      return oblikujPredlogPotrditveN8n(p, o.jezik);
    }
    if (namera.vrsta === "zazeni") {
      const p = await predlagajZagonLastnika(root, namera.cilj, { ...o, obvesti: async () => {} });
      return p.stanje === "caka" ? oblikujPredlogPotrditveN8n(p, o.jezik) : (p.rezultat ?? oblikujIzidN8n(p, o.jezik));
    }
    if (namera.vrsta === "potrdi") {
      const c = await zadnjiCakajoci(root, o.zdaj(), namera.id);
      if (!c) return opisRazlogaN8n("ni-najdeno", o.jezik);
      // asistentPogovor ta odgovor sam zapise v asistent.json -> brez dvojnega obvestila
      const izid = await potrdiPredlogN8n(root, c.id, c.zgostitev, { ...o, obvesti: async () => {} });
      return izid.rezultat ?? oblikujIzidN8n(izid, o.jezik);
    }
    const c = await zadnjiCakajoci(root, o.zdaj(), namera.id);
    if (!c) return opisRazlogaN8n("ni-najdeno", o.jezik);
    await odkloniPredlogN8n(root, c.id, o);
    return o.jezik === "en" ? "n8n proposal cancelled; nothing was changed." : "Predlog za n8n je preklican; nič ni spremenjeno.";
  } catch (e) {
    const r: RazlogN8n = e instanceof N8nNapaka ? e.razlog : "ni-povezave";
    return opisRazlogaN8n(r, o.jezik);
  }
}

/**
 * Obdelava oznak modela ([[n8n-seznam]], [[n8n-zazeni: ...]], [[n8n-ustvari: ...]]).
 * Oznake se vedno odstranijo; pri priponkah (dovoliPredlog=false) ne naredijo nicesar.
 * Ustvarjanje/zagon nikoli ne izvedeta takoj - samo pripravita predlog za potrditev lastnika.
 */
export async function obdelajOznakeN8n(
  root: string,
  odgovor: string,
  dovoliPredlog: boolean,
  odvisnosti: OdvisnostiN8n = {},
): Promise<string> {
  const { besedilo, oznake } = izluciOznakeN8n(odgovor);
  if (!oznake.length) return odgovor;
  if (!dovoliPredlog) return besedilo;
  const o = odv(odvisnosti);
  if (!(await jeN8nVklopljen(root))) return `${besedilo}\n\n(${opisRazlogaN8n("izklopljeno", o.jezik)})`.trim();
  const oz = oznake[0]!;
  try {
    if (oz.vrsta === "seznam") {
      const seznam = oblikujSeznamTokovN8n(await seznamTokovN8n(root, o), o.jezik);
      return `${besedilo}\n\n${seznam}`.trim();
    }
    if (oz.vrsta === "ustvari") {
      const p = await predlagajUstvarjanjeTokaN8n(root, "lina", oz.opis, oz.ime, o);
      return `${besedilo}\n\n${oblikujPredlogPotrditveN8n(p, o.jezik)}`.trim();
    }
    const p = await predlagajZagonTokaN8n(root, "lina", oz.cilj, o);
    return `${besedilo}\n\n${oblikujPredlogPotrditveN8n(p, o.jezik)}`.trim();
  } catch (e) {
    const r: RazlogN8n = e instanceof N8nNapaka ? e.razlog : "ni-povezave";
    return `${besedilo}\n\n(${opisRazlogaN8n(r, o.jezik)})`.trim();
  }
}

// ------------------------------------------------------------------ Telefon (podpis naprave preveri AsistentStreznik)

export async function telefonStanjeN8n(dir: string, odvisnosti: OdvisnostiN8n = {}): Promise<JavnoStanjeN8n> {
  return javnoStanje(resolveDataDir(dir), odv(odvisnosti));
}

export async function telefonPredlogN8n(
  dir: string,
  vrsta: unknown,
  cilj: unknown,
  ime?: unknown,
  odvisnosti: OdvisnostiN8n = {},
): Promise<{ id: string; vrsta: "ustvari" | "zazeni"; zgostitev: string; povzetek: string }> {
  const root = resolveDataDir(dir);
  const o = odv(odvisnosti);
  if (vrsta === "ustvari") {
    const p = await predlagajUstvarjanjeTokaN8n(root, "telefon", String(cilj ?? ""), typeof ime === "string" ? ime : undefined, o);
    return { id: p.id, vrsta: p.vrsta, zgostitev: p.zgostitev, povzetek: p.povzetek };
  }
  if (vrsta === "zazeni") {
    const p = await predlagajZagonTokaN8n(root, "telefon", String(cilj ?? ""), o);
    return { id: p.id, vrsta: p.vrsta, zgostitev: p.zgostitev, povzetek: p.povzetek };
  }
  throw new N8nNapaka("ukaz");
}

export async function telefonPotrdiN8n(
  dir: string,
  id: unknown,
  zgostitev: unknown,
  dovoli: unknown,
  odvisnosti: OdvisnostiN8n = {},
): Promise<{ ok: boolean; id: string; stanje: string; sporocilo: string; tokId: string | null; izvedbaId: string | null }> {
  const root = resolveDataDir(dir);
  const o = odv(odvisnosti);
  if (typeof id !== "string" || typeof dovoli !== "boolean") throw new N8nNapaka("oblika");
  if (!dovoli) {
    const p = await odkloniPredlogN8n(root, id, o);
    return { ok: true, id: p.id, stanje: p.stanje, sporocilo: o.jezik === "en" ? "Cancelled." : "Preklicano.", tokId: p.tokId, izvedbaId: null };
  }
  const p = await potrdiPredlogN8n(root, id, String(zgostitev ?? ""), o);
  return {
    ok: p.stanje === "koncano",
    id: p.id,
    stanje: p.stanje,
    sporocilo: p.rezultat ?? oblikujIzidN8n(p, o.jezik),
    tokId: p.tokId,
    izvedbaId: p.izvedbaId,
  };
}

// ------------------------------------------------------------------ Kanal Claude Code (orodje dodatki; podpisano odobritev preveri kanal + asistent.server.ts)

export async function kanalSeznamN8n(dir: string, odvisnosti: OdvisnostiN8n = {}): Promise<string> {
  const o = odv(odvisnosti);
  return oblikujSeznamTokovN8n(await seznamTokovN8n(resolveDataDir(dir), o), o.jezik);
}

/**
 * Klicano SAMO po podpisani odobritvi lastnika na napravi za natanko ta predogled ali po podpisanem dovoljenju za podobne te naprave
 * (preveri asistent.server.ts dodatki, ne kanal). Pri dovoljenju za podobne `samoId`: tok samo po natancnem ID (obseg dovoljenja).
 */
export async function kanalZazeniN8n(dir: string, tok: string, odvisnosti: OdvisnostiN8n = {}, moznosti: { samoId?: boolean } = {}): Promise<string> {
  const root = resolveDataDir(dir);
  const o = odv(odvisnosti);
  const p = await predlagajZagonTokaN8n(root, "kanal", tok, o, { samoId: moznosti.samoId === true });
  const izid = await potrdiPredlogN8n(root, p.id, p.zgostitev, o);
  if (izid.stanje !== "koncano") throw new N8nNapaka(izid.razlog ?? "zagon", izid.rezultat ?? undefined);
  return izid.rezultat ?? oblikujIzidN8n(izid, o.jezik);
}

/** Klicano SAMO po podpisani odobritvi lastnika na napravi (kanal-claude.server.ts + asistent.server.ts). */
export async function kanalUstvariN8n(dir: string, opis: string, ime?: string, odvisnosti: OdvisnostiN8n = {}): Promise<string> {
  const root = resolveDataDir(dir);
  const o = odv(odvisnosti);
  const p = await predlagajUstvarjanjeTokaN8n(root, "kanal", opis, ime, o);
  const izid = await potrdiPredlogN8n(root, p.id, p.zgostitev, o);
  if (izid.stanje !== "koncano") throw new N8nNapaka(izid.razlog ?? "ustvari", izid.rezultat ?? undefined);
  return izid.rezultat ?? oblikujIzidN8n(izid, o.jezik);
}
