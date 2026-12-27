/**
 * Vprasanja in dnevnik dela agenta v Lini (naloga 23, del 1; cisti del v vprasanja-agentov.ts).
 *
 * zazeniVLini: Claude Code brez okna (-p, stream-json) v delovni mapi, okolje agenta (okoljeZaAgenta), stdin zaprt, lastna skupina procesov.
 * Za vsak zagon: mapa <podatki>/vpr (0700), vticnica <id>.s, MCP konfiguracija in pomocnik (0600, »wx«), nakljucen zeton (32 bajtov).
 * Po vticnici pride SAMO vprasanje (z zetonom); odgovor da lastnik: racunalnik (seja + geslo za »dovoli«) ali telefon (podpis naprave preveri
 * asistent-streznik.server.ts). Rok, konec agenta in ponovni zagon Line vprasanje zavrnejo; pozen odgovor ne velja (vprasanje ni vec odprto).
 * Dnevnik odlocitev: <podatki>/vprasanja-agentov-odlocitve.jsonl (0600), predogled omejen + zgostitev vnosa.
 * shortcut: stanje zagonov je v pomnilniku procesa Line (en proces); po ponovnem zagonu Line ostane samo dnevnik odlocitev.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, chmod, lstat, appendFile, writeFile, unlink } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import path from "node:path";
import { ownerExists, requireOwner } from "./auth.server.ts";
import { resolveDataDir } from "./store.server.ts";
import {
  DNEVNIK_ODLOCITEV,
  IME_STREZNIKA_VPRASANJ,
  NAJVEC_AGENTOVIH_POTI,
  MAPA_VPRASANJ,
  NAJVEC_ODPRTIH_VPRASANJ,
  NAJVEC_PREMOSCENIH,
  NAJVEC_PREDOGLED_TELEFON,
  NAJVEC_VRSTIC_DNEVNIKA,
  PROGRAM_POMOCNIKA,
  ROK_ORODJA_MCP_MS,
  ROK_VPRASANJA_MS,
  VprasanjeNapaka,
  argvClaudeVLini,
  cisto,
  jeOdgovarjalec,
  jeOrodjeZapisa,
  jePremoscena,
  jeTekZaslona,
  korakAgentoveDatoteke,
  NAJVEC_PREDOGLED, predogledVnosa,
  predogledZaDnevnik,
  razvrstiDejanje,
  rokVrste,
  smeTelefonDovoliti,
  vrsticaDnevnika,
  zapisanaPot,
  zgostitevVnosa,
  zgostitevVprasanja,
  type Odlocitev,
  type RazlogNevarnosti,
  type VrstaVprasanja,
} from "./vprasanja-agentov.ts";

export type JavnoVprasanje = {
  id: string;
  naloga: string;
  orodje: string;
  predogled: string;
  /** Celoten vnos ni viden v predogledu: »dovoli« ni mogoc (samo zavrni). */
  odrezano: boolean;
  razlogi: RazlogNevarnosti[];
  nevarno: boolean;
  /** Razlog »agentova-datoteka«: pred koliko vprasanji te naloge je agent to datoteko zapisal (samo prikaz). */
  agentovaPredKoraki?: number;
  cas: string;
  rok: string;
  zgostitev: string;
  stanje: "caka" | "dovoljeno" | "zavrnjeno";
  kdo: string | null;
  /** Vrsta vprasanja in ali ga sme podpisana naprava dovoliti (PRAVILA_VRST); »zavrni« sme vedno. */
  vrsta: VrstaVprasanja;
  telefonDovoli: boolean;
};

export type JavniTek = {
  naloga: string;
  mapa: string;
  stanje: "tece" | "koncano" | "napaka";
  zacetek: string;
  konec: string | null;
  vrstice: string[];
  /** Pot vticnice (samo za preizkuse in diagnozo na racunalniku; telefon je ne dobi). */
  vticnica: string | null;
};

export type StanjeVprasanj = { teki: JavniTek[]; vprasanja: JavnoVprasanje[] };

type Vprasanje = JavnoVprasanje & { vnos: Record<string, unknown>; odgovori: (o: { behavior: "allow"; updatedInput: Record<string, unknown> } | { behavior: "deny"; message: string }) => void; casovnik: ReturnType<typeof setTimeout> };
/** gesloObZagonu: lastnik je imel geslo ze ob zagonu (geslo, ki ga nastavi sele agent sam, ne odobri nicesar - pregled 25. 11., V1). */
/** korak = stevec vprasanj naloge; zapisane = pot -> korak odobrenega zapisa (izvor datoteke; samo v pomnilniku, omejeno). */
type Tek = Omit<JavniTek, "vrstice"> & { vrstice: string[]; proces: ChildProcess | null; streznik: Server | null; datoteke: string[]; gesloObZagonu: boolean; korak: number; zapisane: Map<string, number> };

/** Najvec zapomnjenih zagonov in zaprtih vprasanj na mapo podatkov (koncani se pozabijo najprej). */
const NAJVEC_TEKOV = 20;
const NAJVEC_ZAPRTIH = 50;
const NAJVEC_VRSTICA_VTICNICE = 256 * 1024;
const NAJVEC_VRSTICA_IZPISA = 256 * 1024;
const NAJVEC_POT_VTICNICE = 100;

/**
 * Dogodek shrambe (lastnik 27. 12. 2026: potrditev sproti na obeh napravah). Brez vsebine vprasanja: samo id, naloga, vrsta, izid in kdo.
 * zap = zaporedna stevilka sprememb te mape podatkov v tem procesu (samo raste; po ponovnem zagonu Line se zacne znova).
 */
export type DogodekVprasanja =
  | { zap: number; vrsta: "nastalo"; id: string; naloga: string; vrstaVprasanja: VrstaVprasanja }
  | { zap: number; vrsta: "zaprto"; id: string; naloga: string; vrstaVprasanja: VrstaVprasanja; izid: "dovoljeno" | "zavrnjeno"; kdo: string }
  | { zap: number; vrsta: "tek"; naloga: string };
type BrezZap<T> = T extends unknown ? Omit<T, "zap"> : never;
type Cakalec = { kljuc: string; konec: () => void };
type Shramba = { teki: Map<string, Tek>; vprasanja: Map<string, Vprasanje>; zap: number; narocniki: Set<(d: DogodekVprasanja) => void>; cakalci: Set<Cakalec> };
const shrambe = new Map<string, Shramba>();
function shramba(root: string): Shramba {
  let s = shrambe.get(root);
  if (!s) shrambe.set(root, (s = { teki: new Map(), vprasanja: new Map(), zap: 0, narocniki: new Set(), cakalci: new Set() }));
  return s;
}

/** EDINA tocka, skozi katero gredo nastanek, vsako zaprtje vprasanja in sprememba teka: stevec, narocniki, cakalci. */
function javi(s: Shramba, d: BrezZap<DogodekVprasanja>): void {
  const dogodek = { ...d, zap: ++s.zap } as DogodekVprasanja;
  for (const ob of [...s.narocniki]) {
    try {
      void Promise.resolve(ob(dogodek) as unknown).catch(() => undefined);
    } catch {
      /* narocnikova napaka ne ustavi shrambe */
    }
  }
  for (const c of [...s.cakalci]) c.konec();
}

/** Narocnina na dogodke shrambe (vzorec naZanko); vrne odjavo. Klicejo jo samo deli Line v istem procesu. */
export function naVprasanja(root0: string, ob: (d: DogodekVprasanja) => void): () => void {
  const s = shramba(path.resolve(root0));
  const moja = (d: DogodekVprasanja) => ob(d);
  s.narocniki.add(moja);
  return () => void s.narocniki.delete(moja);
}

export const zapVprasanj = (root0: string): number => shramba(path.resolve(root0)).zap;
export const steviloCakalcev = (root0: string): number => shramba(path.resolve(root0)).cakalci.size;
/** Cakajocih povezav na mapo podatkov skupaj in na kljuc (naprava ali okno); odvecna dobi takojsen odgovor (cakal: false). */
export const NAJVEC_CAKALCEV_SKUPAJ = 8;
export const NAJVEC_CAKALCEV_NA_KLJUC = 2;
export const NAJVEC_CAKANJA_SPREMEMBE_MS = 25_000;

/**
 * Dolgo poizvedovanje: vrne takoj, ce se stevec razlikuje od `odkar`, sicer ob prvem dogodku, po roku, ob prekinitvi (signal: odklop
 * odjemalca) ali ob prekiniCakanja. Roka vprasanj ne bere in ne spreminja. cakal: false = odgovor brez cakanja (tudi zaradi meje).
 */
export function cakajSpremembo(root0: string, odkar: number, ms: number, m: { kljuc?: string; signal?: AbortSignal } = {}): Promise<{ zap: number; cakal: boolean }> {
  const s = shramba(path.resolve(root0));
  const kljuc = m.kljuc ?? "";
  if (s.zap !== odkar || m.signal?.aborted || s.cakalci.size >= NAJVEC_CAKALCEV_SKUPAJ || [...s.cakalci].filter((c) => c.kljuc === kljuc).length >= NAJVEC_CAKALCEV_NA_KLJUC) {
    return Promise.resolve({ zap: s.zap, cakal: false });
  }
  return new Promise((r) => {
    const c: Cakalec = {
      kljuc,
      konec: () => {
        clearTimeout(t);
        m.signal?.removeEventListener("abort", c.konec);
        s.cakalci.delete(c);
        r({ zap: s.zap, cakal: true });
      },
    };
    const t = setTimeout(c.konec, Math.min(Math.max(Number.isFinite(ms) ? ms : 0, 1), NAJVEC_CAKANJA_SPREMEMBE_MS));
    m.signal?.addEventListener("abort", c.konec, { once: true });
    s.cakalci.add(c);
  });
}

/** Konca vsa cakanja te mape (izklop streznika, »Ustavi vse«): brez visecih casovnikov. */
export function prekiniCakanja(root0: string): void {
  for (const c of [...shramba(path.resolve(root0)).cakalci]) c.konec();
}

/** Ali na racunalniku kaj tece ali caka lastnika (lastnikova izbira 5: telefon drzi povezavo samo takrat). */
export function delaAliCaka(root0: string): boolean {
  const s = shramba(path.resolve(root0));
  return [...s.teki.values()].some((t) => t.stanje === "tece") || [...s.vprasanja.values()].some((v) => v.stanje === "caka");
}

/** Meja odprtih: vprasanja agentov na nalogo, premoscena skupaj na mapo podatkov - loceno, da premoscena agentov ne izrinejo (in obratno). */
function jePolno(s: Shramba, naloga: string, vrsta: VrstaVprasanja): boolean {
  const caka = [...s.vprasanja.values()].filter((x) => x.stanje === "caka");
  return jePremoscena(vrsta)
    ? caka.filter((x) => jePremoscena(x.vrsta)).length >= NAJVEC_PREMOSCENIH
    : caka.filter((x) => x.naloga === naloga && !jePremoscena(x.vrsta)).length >= NAJVEC_ODPRTIH_VPRASANJ;
}

/** Vpis novega vprasanja (edina tocka nastanka). */
function vpisi(s: Shramba, v: Vprasanje): void {
  s.vprasanja.set(v.id, v);
  javi(s, { vrsta: "nastalo", id: v.id, naloga: v.naloga, vrstaVprasanja: v.vrsta });
}

function javno(v: Vprasanje): JavnoVprasanje {
  const { vnos: _v, odgovori: _o, casovnik: _c, ...j } = v;
  return j;
}

/** Stanje brez preverbe seje (klicejo ga samo preverjene poti: seja lastnika, podpis naprave, preizkusi). */
export function stanjeVprasanjZaRoot(root: string): StanjeVprasanj {
  const s = shramba(path.resolve(root));
  return {
    teki: [...s.teki.values()].map(({ proces: _p, streznik: _s, datoteke: _d, gesloObZagonu: _g, korak: _k, zapisane: _z, ...t }) => ({ ...t, vrstice: [...t.vrstice] })),
    vprasanja: [...s.vprasanja.values()].map(javno),
  };
}

/**
 * Izvor datoteke (ideja: OpenWorker (MIT), coworker/provenance.py): razvrstitvi DODA razlog, ce dejanje imenuje datoteko, ki jo je v tej
 * nalogi zapisal agent. Obstojeci razlogi ostanejo; vprasanje caka lastnika kot vsako drugo.
 */
function zIzvorom(t: Tek, orodje: string, vnos: Record<string, unknown>, r: { nevarno: boolean; razlogi: RazlogNevarnosti[] }): { nevarno: boolean; razlogi: RazlogNevarnosti[]; agentovaPredKoraki?: number } {
  t.korak++;
  const k = korakAgentoveDatoteke(vnos, t.mapa, t.zapisane);
  // pisanje (Edit/Write) lastne datoteke: oznaka je samo informacija, nevarno ostane, kot ga dolocijo drugi razlogi (sicer bi se lastnik
  // navadil na opozorila); izvedba, branje in vsa druga orodja: nevarno. Nikoli manj nevarno kot brez oznake.
  return k === null ? r : { nevarno: r.nevarno || !jeOrodjeZapisa(orodje), razlogi: [...r.razlogi, "agentova-datoteka"], agentovaPredKoraki: t.korak - k };
}

async function zapisiOdlocitev(root: string, v: Vprasanje): Promise<void> {
  const zapis = {
    cas: new Date().toISOString(), naloga: v.naloga, id: v.id, orodje: v.orodje, razlogi: v.razlogi, nevarno: v.nevarno,
    predogled: predogledZaDnevnik(v.predogled), zgostitevVnosa: zgostitevVnosa(v.vnos),
    odlocitev: v.stanje === "dovoljeno" ? "dovoli" : "zavrni", kdo: v.kdo,
  };
  const p = path.join(root, DNEVNIK_ODLOCITEV);
  await appendFile(p, JSON.stringify(zapis) + "\n", { mode: 0o600 });
  await chmod(p, 0o600);
}

/**
 * Zapre vprasanje (stanje se spremeni takoj, da drugi odgovor ne velja). »Dovoli« gre agentu SELE po zapisu v dnevnik odlocitev; ce zapis ne
 * uspe, je dejanje zavrnjeno (odobritev brez sledi ni mogoca - pregled 25. 11., S3).
 */
async function zapriVprasanje(root: string, v: Vprasanje, odlocitev: Odlocitev, kdo: string, sporocilo: string, drugje = false): Promise<void> {
  if (v.stanje !== "caka") return;
  clearTimeout(v.casovnik);
  v.stanje = odlocitev === "dovoli" ? "dovoljeno" : "zavrnjeno";
  v.kdo = kdo;
  try {
    await zapisiOdlocitev(root, v);
  } catch {
    if (odlocitev === "dovoli" && !drugje) {
      v.stanje = "zavrnjeno";
      v.kdo = "dnevnik";
      odlocitev = "zavrni";
      sporocilo = "Dnevnik odlocitev ni zapisljiv; dejanje je zavrnjeno.";
    }
  }
  const s = shramba(root);
  // drugje: odlocitev je sprejelo in izvedlo drugo mesto (okno zanke, kanal); stanje, dnevnik in dogodek nosijo resnicni izid, cakajoci
  // pa dobi zavrnitev - po tej poti dejanje nikoli ne stece se enkrat
  const izid = v.stanje;
  if (drugje) odlocitev = "zavrni";
  // izvor datoteke: odobren zapis si naloga zapomni (pred odgovorom agentu, da ga naslednje vprasanje ze vidi)
  const t = odlocitev === "dovoli" ? s.teki.get(v.naloga) : undefined;
  const zapisana = t ? zapisanaPot(v.orodje, v.vnos, t.mapa) : null;
  if (t && zapisana) {
    t.zapisane.delete(zapisana);
    t.zapisane.set(zapisana, t.korak);
    if (t.zapisane.size > NAJVEC_AGENTOVIH_POTI) t.zapisane.delete(t.zapisane.keys().next().value as string);
  }
  v.odgovori(odlocitev === "dovoli" ? { behavior: "allow", updatedInput: v.vnos } : { behavior: "deny", message: sporocilo });
  javi(s, { vrsta: "zaprto", id: v.id, naloga: v.naloga, vrstaVprasanja: v.vrsta, izid: izid === "dovoljeno" ? "dovoljeno" : "zavrnjeno", kdo: v.kdo ?? kdo });
  const zaprta = [...s.vprasanja.values()].filter((x) => x.stanje !== "caka");
  for (const x of zaprta.slice(0, Math.max(0, zaprta.length - NAJVEC_ZAPRTIH))) s.vprasanja.delete(x.id);
}

/**
 * Odgovor lastnika ali naprave. Velja enkrat, samo za odprto vprasanje in samo, ce se zgostitev ujema s prikazanim (zgostitevVprasanja).
 * Stanje se preveri tik pred dejanjem (rok ali konec agenta ga je morda ze zaprl).
 */
export async function odgovoriNaVprasanje(root: string, id: unknown, odlocitev: unknown, zgostitev: unknown, kdo: string): Promise<void> {
  if (typeof id !== "string" || (odlocitev !== "dovoli" && odlocitev !== "zavrni") || typeof zgostitev !== "string") throw new VprasanjeNapaka("oblika");
  // odgovori samo lastnik (seja racunalnika) ali podpisana naprava; odjemalec MCP, agent ali most po tej poti ne more
  if (!jeOdgovarjalec(kdo)) throw new VprasanjeNapaka("kdo");
  const r = path.resolve(root);
  const v = shramba(r).vprasanja.get(id);
  if (!v || v.stanje !== "caka") throw new VprasanjeNapaka("ni-vprasanja");
  const a = Buffer.from(v.zgostitev);
  const b = Buffer.from(zgostitev);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new VprasanjeNapaka("zgostitev");
  if (odlocitev === "dovoli" && v.odrezano) throw new VprasanjeNapaka("odrezano");
  // kar na racunalniku zahteva geslo, telefon ne zniza: vrste brez lastnikovega »da« naprava samo zavrne (vprasanje ostane odprto)
  if (odlocitev === "dovoli" && kdo !== "lastnik" && !smeTelefonDovoliti(v.vrsta)) throw new VprasanjeNapaka("telefon-ne-dovoli");
  await zapriVprasanje(r, v, odlocitev, kdo, odlocitev === "zavrni" ? "Lastnik je zavrnil." : "");
}

function dodajVrstico(t: Tek, v: string | null): void {
  if (!v) return;
  t.vrstice.push(v);
  if (t.vrstice.length > NAJVEC_VRSTIC_DNEVNIKA) t.vrstice.splice(0, t.vrstice.length - NAJVEC_VRSTIC_DNEVNIKA);
}

/** Bere vrstice toka z mejo dolzine; predolga vrstica se zavrze. */
function poVrsticah(tok: NodeJS.ReadableStream | null | undefined, meja: number, fn: (v: string) => void): void {
  if (!tok) return;
  let b = "";
  let zavrzi = false;
  tok.setEncoding("utf8");
  tok.on("data", (d: string) => {
    b += d;
    let i: number;
    while ((i = b.indexOf("\n")) >= 0) {
      const v = b.slice(0, i);
      b = b.slice(i + 1);
      if (!zavrzi) fn(v);
      zavrzi = false;
    }
    if (b.length > meja) {
      b = "";
      zavrzi = true;
    }
  });
}

function sprejmiVprasanje(root: string, t: Tek, zeton: Buffer, delovna: string, rokMs: number, sock: Socket): void {
  let b = "";
  let prebrano = false;
  sock.setEncoding("utf8");
  const rokPrijave = setTimeout(() => sock.destroy(), 5000);
  sock.on("error", () => undefined);
  sock.on("data", (d: string) => {
    if (prebrano) return;
    b += d;
    if (b.length > NAJVEC_VRSTICA_VTICNICE) return sock.destroy();
    const i = b.indexOf("\n");
    if (i < 0) return;
    prebrano = true;
    clearTimeout(rokPrijave);
    let z: { zeton?: unknown; orodje?: unknown; vnos?: unknown };
    try {
      z = JSON.parse(b.slice(0, i)) as typeof z;
    } catch {
      return sock.destroy();
    }
    const dobljen = Buffer.from(typeof z.zeton === "string" ? z.zeton : "");
    if (dobljen.length !== zeton.length || !timingSafeEqual(dobljen, zeton)) return sock.destroy();
    const poslji = (o: unknown) => {
      if (!sock.destroyed) sock.end(JSON.stringify(o) + "\n");
    };
    const s = shramba(root);
    const orodje = typeof z.orodje === "string" ? cisto(z.orodje, 100) : "";
    const vnos = z.vnos && typeof z.vnos === "object" && !Array.isArray(z.vnos) ? (z.vnos as Record<string, unknown>) : null;
    if (!orodje || !vnos || t.stanje !== "tece") return poslji({ behavior: "deny", message: "Neveljavno vprasanje." });
    // meja na nalogo: zeton je berljiv istemu uporabniku; tuja naloga s ponarejenimi vprasanji ne zasede mest drugih nalog
    if (jePolno(s, t.naloga, "agent")) {
      return poslji({ behavior: "deny", message: "Prevec odprtih vprasanj; dejanje je zavrnjeno." });
    }
    const id = randomBytes(8).toString("hex");
    const { predogled, odrezano } = predogledVnosa(vnos);
    const { nevarno, razlogi, agentovaPredKoraki } = zIzvorom(t, orodje, vnos, razvrstiDejanje(orodje, vnos, delovna));
    const zdaj = Date.now();
    const v: Vprasanje = {
      id, naloga: t.naloga, orodje, predogled, odrezano, razlogi, nevarno, ...(agentovaPredKoraki === undefined ? {} : { agentovaPredKoraki }), cas: new Date(zdaj).toISOString(), rok: new Date(zdaj + rokMs).toISOString(),
      zgostitev: zgostitevVprasanja({ id, naloga: t.naloga, orodje, predogled, vnos: zgostitevVnosa(vnos) }), stanje: "caka", kdo: null, vrsta: "agent", telefonDovoli: true, vnos,
      odgovori: poslji, casovnik: setTimeout(() => void zapriVprasanje(root, v, "zavrni", "rok", "Rok za odgovor lastnika je potekel; dejanje je zavrnjeno."), rokMs),
    };
    vpisi(s, v);
    dodajVrstico(t, `Vprasanje: ${orodje}${nevarno ? ` (${razlogi.join(", ")})` : ""}`);
    // pomocnik je prekinil (agent ustavljen): vprasanje se zapre kot zavrnjeno, ne visi
    sock.on("close", () => void zapriVprasanje(root, v, "zavrni", "prekinjeno", "Povezava je prekinjena."));
  });
}

/** Zivi agenti tega procesa: ob izhodu Line se ustavijo (cela skupina), da ne delajo naprej brez nadzora (pregled 25. 11., S1). */
const zivi = new Set<ChildProcess>();
let izhodPrijavljen = false;
export function ustaviVseVLini(): void {
  // »Ustavi vse« in izhod Line: nobena povezava ne caka vec na spremembo (naslednja zahteva dobi takojsen odgovor)
  for (const s of shrambe.values()) for (const c of [...s.cakalci]) c.konec();
  for (const p of zivi) {
    try {
      process.kill(-(p.pid as number), "SIGTERM");
    } catch {
      p.kill("SIGTERM");
    }
  }
}

/**
 * Lina se ustavi s signalom (systemd, Ctrl+C, zaprtje okna): agenti se ustavijo, nato signal velja naprej kot privzeto (izhod), razen ce
 * ga obravnava se kdo drug. shortcut: SIGKILL Line ne doseze nicesar - agent tece naprej, vprasanja pa so zavrnjena (vticnice ni vec).
 */
function obSignalu(sig: NodeJS.Signals): void {
  ustaviVseVLini();
  if (process.listenerCount(sig) === 0) process.kill(process.pid, sig);
}

/** Agent, ki ga je zagnala Lina (vodja svoje skupine procesov): »Ustavi vse« in izhod Line ga ustavita. */
export function prijaviAgenta(otrok: ChildProcess): void {
  zivi.add(otrok);
  otrok.once("close", () => zivi.delete(otrok));
  if (!izhodPrijavljen) {
    izhodPrijavljen = true;
    process.once("exit", ustaviVseVLini);
    for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.once(sig, obSignalu);
  }
}

export type MoznostiVLini = { rokMs?: number; node?: string };

/**
 * Zagon Claude Code v Lini (Linux). Vrne PID (proces je vodja svoje skupine: ustavitev ubije tudi otroke). Napaka zagona = izjema.
 * `okolje` je ze okolje agenta (okoljeZaAgenta); doda se samo MCP_TOOL_TIMEOUT, da Claude Code ne prekine cakanja na lastnika pred rokom Line.
 */
export async function zazeniVLini(
  root0: string, naloga: string, program: string, poziv: string, delovna: string, okolje: NodeJS.ProcessEnv, m: MoznostiVLini = {},
): Promise<number> {
  const root = path.resolve(root0);
  const s = shramba(root);
  const prejsnji = s.teki.get(naloga);
  if (prejsnji?.stanje === "tece") throw new Error("naloga ze tece");
  const mapa = path.join(root, MAPA_VPRASANJ);
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  const st = await lstat(mapa);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error("mapa vprasanj ni mapa");
  await chmod(mapa, 0o700);
  const ime = randomBytes(8).toString("hex");
  const vticnica = path.join(mapa, `${ime}.s`);
  if (Buffer.byteLength(vticnica) > NAJVEC_POT_VTICNICE) throw new Error("pot vticnice je predolga");
  const pomocnik = path.join(mapa, `${ime}.mjs`);
  const konfig = path.join(mapa, `${ime}.json`);
  const zeton = randomBytes(32).toString("hex");
  await writeFile(pomocnik, PROGRAM_POMOCNIKA, { mode: 0o600, flag: "wx" });
  await writeFile(konfig, JSON.stringify({
    mcpServers: {
      [IME_STREZNIKA_VPRASANJ]: {
        command: m.node ?? process.execPath,
        args: ["--no-warnings", pomocnik],
        // V-6: v namescenem paketu je execPath Electron; brez tega bi Claude Code zagnal drugo okno namesto pomocnika MCP.
        env: { LINA_VPRASANJA_VTICNICA: vticnica, LINA_VPRASANJA_ZETON: zeton, ELECTRON_RUN_AS_NODE: "1" },
      },
    },
  }), { mode: 0o600, flag: "wx" });

  const t: Tek = {
    naloga, mapa: delovna, stanje: "tece", zacetek: new Date().toISOString(), konec: null, vrstice: [], vticnica, proces: null, streznik: null,
    datoteke: [vticnica, pomocnik, konfig], gesloObZagonu: await ownerExists(root),
    // ponovni zagon iste naloge obdrzi sled izvora datotek
    korak: prejsnji?.korak ?? 0, zapisane: prejsnji?.zapisane ?? new Map(),
  };
  const rokMs = m.rokMs ?? ROK_VPRASANJA_MS;
  const streznik = createServer((sock) => sprejmiVprasanje(root, t, Buffer.from(zeton), delovna, rokMs, sock));
  streznik.maxConnections = NAJVEC_ODPRTIH_VPRASANJ + 4;
  // brisanje samo lastnih datotek tega zagona (vticnica, pomocnik, konfiguracija z zetonom), nikoli drugih
  const pocisti = () => {
    streznik.close();
    for (const p of t.datoteke) void unlink(p).catch(() => undefined);
  };
  let otrok: ChildProcess;
  try {
    await new Promise<void>((r, z) => {
      streznik.once("error", z);
      streznik.listen(vticnica, () => r());
    });
    await chmod(vticnica, 0o600);
    t.streznik = streznik;
    otrok = spawn(program, argvClaudeVLini(poziv, konfig), {
      cwd: delovna, env: { ...okolje, MCP_TOOL_TIMEOUT: String(ROK_ORODJA_MCP_MS) }, detached: true, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, shell: false,
    });
    await new Promise<void>((r, z) => {
      otrok.once("spawn", () => r());
      otrok.once("error", z);
    });
  } catch (e) {
    pocisti();
    throw e;
  }
  t.proces = otrok;
  poVrsticah(otrok.stdout, NAJVEC_VRSTICA_IZPISA, (v) => dodajVrstico(t, vrsticaDnevnika(v)));
  poVrsticah(otrok.stderr, NAJVEC_VRSTICA_IZPISA, (v) => dodajVrstico(t, cisto(v).trim() || null));
  otrok.once("close", (koda) => {
    t.stanje = koda === 0 ? "koncano" : "napaka";
    t.konec = new Date().toISOString();
    t.proces = null;
    for (const v of s.vprasanja.values()) if (v.naloga === naloga) void zapriVprasanje(root, v, "zavrni", "konec", "Agent je koncal.");
    pocisti();
    javi(s, { vrsta: "tek", naloga });
  });
  s.teki.set(naloga, t);
  javi(s, { vrsta: "tek", naloga });
  prijaviAgenta(otrok);
  const koncani = [...s.teki.values()].filter((x) => x.stanje !== "tece");
  for (const x of koncani.slice(0, Math.max(0, s.teki.size - NAJVEC_TEKOV))) s.teki.delete(x.naloga);
  return otrok.pid as number;
}

// ------------------------------------------------------------------ orkestrator v istem procesu (Lina sama)

/**
 * Tek brez podprocesa: orkestrator (orkestrator.server.ts) pokaze vrstice dela in vprasanja po ISTI poti kot Claude Code v Lini, zato jih
 * vidita znacka na Racunalniku, obvestilo namizja (B7) in telefon (/agent-vprasanja, /agent-vprasanje/odgovor) brez nove poti omrezja.
 * gesloObZagonu je zapisan ob nastanku naloge (preziviti mora ponovni zagon Line), »Dovoli« pa velja samo, ce geslo obstaja tudi zdaj.
 */
export function odpriTekVLini(root0: string, naloga: string, mapa: string, gesloObZagonu: boolean): void {
  const root = path.resolve(root0);
  const s = shramba(root);
  const t = s.teki.get(naloga);
  if (t) {
    t.stanje = "tece";
    t.konec = null;
    javi(s, { vrsta: "tek", naloga });
    return;
  }
  javi(s, { vrsta: "tek", naloga });
  s.teki.set(naloga, { naloga, mapa, stanje: "tece", zacetek: new Date().toISOString(), konec: null, vrstice: [], vticnica: null, proces: null, streznik: null, datoteke: [], gesloObZagonu, korak: 0, zapisane: new Map() });
  const koncani = [...s.teki.values()].filter((x) => x.stanje !== "tece");
  for (const x of koncani.slice(0, Math.max(0, s.teki.size - NAJVEC_TEKOV))) s.teki.delete(x.naloga);
}

export function vrsticaTekaVLini(root0: string, naloga: string, besedilo: string): void {
  const t = shramba(path.resolve(root0)).teki.get(naloga);
  if (t) dodajVrstico(t, cisto(besedilo, 500).trim() || null);
}

/** Konec teka zapre tudi njegova odprta vprasanja (kot ob koncu agenta). */
export function koncajTekVLini(root0: string, naloga: string, ok: boolean): void {
  const root = path.resolve(root0);
  const s = shramba(root);
  const t = s.teki.get(naloga);
  if (!t || t.stanje !== "tece") return;
  t.stanje = ok ? "koncano" : "napaka";
  t.konec = new Date().toISOString();
  for (const v of s.vprasanja.values()) if (v.naloga === naloga) void zapriVprasanje(root, v, "zavrni", "konec", "Naloga je koncana.");
  javi(s, { vrsta: "tek", naloga });
}

export type OdgovorVLini = { dovoli: boolean; kdo: string; sporocilo: string };

/**
 * Vprasanje orkestratorja: enaka razvrstitev, predogled, zgostitev, rok (= zavrnitev) in dnevnik odlocitev kot pri Claude Code v Lini.
 * Vrne id (za vezavo v vmesniku) in obljubo odgovora. Brez odprtega teka ali nad mejo odprtih vprasanj = takojsnja zavrnitev.
 */
export function zastaviVprasanjeVLini(root0: string, naloga: string, orodje0: string, vnos: Record<string, unknown>, rokMs0?: number, vrsta0?: VrstaVprasanja): { id: string; odgovor: Promise<OdgovorVLini> } {
  // vrsta: privzeto po imenu teka (zanka zaslona ali agent); premoscene vrste jo podajo izrecno in dobijo svoj rok in svojo mejo
  const vrsta: VrstaVprasanja = vrsta0 ?? (jeTekZaslona(naloga) ? "zaslon" : "agent");
  const rokMs = rokVrste(vrsta, rokMs0);
  const root = path.resolve(root0);
  const s = shramba(root);
  const t = s.teki.get(naloga);
  const orodje = cisto(orodje0, 100);
  const id = randomBytes(8).toString("hex");
  if (!t || t.stanje !== "tece" || !orodje || jePolno(s, naloga, vrsta)) {
    return { id, odgovor: Promise.resolve({ dovoli: false, kdo: "lina", sporocilo: "Vprasanja ni mogoce zastaviti." }) };
  }
  let razresi!: (o: OdgovorVLini) => void;
  const odgovor = new Promise<OdgovorVLini>((r) => (razresi = r));
  // Linino vprašanje ni dejanje: pokaže se besedilo vprašanja, brez razvrstitve tveganja
  const jeVprasanje = orodje === "vprasaj_lastnika" && typeof vnos.vprasanje === "string";
  const surovo = jeVprasanje ? cisto(vnos.vprasanje as string, NAJVEC_PREDOGLED) : "";
  const { predogled, odrezano } = jeVprasanje ? { predogled: surovo, odrezano: surovo !== vnos.vprasanje } : predogledVnosa(vnos);
  const { nevarno, razlogi, agentovaPredKoraki }: ReturnType<typeof zIzvorom> = jeVprasanje ? { nevarno: false, razlogi: [] } : zIzvorom(t, orodje, vnos, razvrstiDejanje(orodje, vnos, t.mapa));
  const zdaj = Date.now();
  const v: Vprasanje = {
    id, naloga, orodje, predogled, odrezano, razlogi, nevarno, ...(agentovaPredKoraki === undefined ? {} : { agentovaPredKoraki }), cas: new Date(zdaj).toISOString(), rok: new Date(zdaj + rokMs).toISOString(),
    zgostitev: zgostitevVprasanja({ id, naloga, orodje, predogled, vnos: zgostitevVnosa(vnos) }), stanje: "caka", kdo: null, vrsta, telefonDovoli: smeTelefonDovoliti(vrsta), vnos,
    odgovori: (o) => razresi(o.behavior === "allow" ? { dovoli: true, kdo: v.kdo ?? "", sporocilo: "" } : { dovoli: false, kdo: v.kdo ?? "", sporocilo: o.message }),
    casovnik: setTimeout(() => void zapriVprasanje(root, v, "zavrni", "rok", "Rok za odgovor lastnika je potekel; dejanje je zavrnjeno."), rokMs),
  };
  v.casovnik.unref?.();
  vpisi(s, v);
  dodajVrstico(t, `Vprasanje: ${orodje}${nevarno ? ` (${razlogi.join(", ")})` : ""}`);
  return { id, odgovor };
}

/** Preklic (ustavitev naloge): odprto vprasanje se zapre kot zavrnjeno. */
export function prekliciVprasanjeVLini(root0: string, id: string): void {
  const root = path.resolve(root0);
  const v = shramba(root).vprasanja.get(id);
  if (v) void zapriVprasanje(root, v, "zavrni", "preklic", "Naloga je ustavljena.");
}

/**
 * Na vprasanje je lastnik odgovoril DRUGJE (okno zanke zaslona, kanal) in tam je odgovor ze veljal: shramba zapise resnicni izid in mesto
 * (stanje, dnevnik odlocitev, dogodek), cakajoci v shrambi pa dobi zavrnitev - dejanje je ze izvedlo mesto, ki je odgovor sprejelo.
 * Klice jo samo most, ki izid pozna iz svojega vira (zaslon-telefon.server.ts: zadnjiUkaz zanke); brez dokaza ostane prekliciVprasanjeVLini.
 */
export function zapriOdgovorjenoDrugje(root0: string, id: string, odlocitev: Odlocitev, kdo: string): void {
  const root = path.resolve(root0);
  const v = shramba(root).vprasanja.get(id);
  if (v) void zapriVprasanje(root, v, odlocitev, kdo, "Na vprasanje je bilo odgovorjeno drugje.", true);
}

// ------------------------------------------------------------------ racunalnik (seja lastnika)

export type CakajocaVprasanja = { zap: number; cakal: boolean; caka: Array<{ id: string; zaslon: boolean }>; tiho: boolean };
const ROK_CAKANJA_OKNA_MS = 20_000;

/**
 * Okno racunalnika sproti (namesto 10-sekundnega povprasevanja): pocaka na spremembo shrambe in vrne ID-je cakajocih vprasanj VSEH vrst
 * (tudi zanke zaslona) brez vsebine - za sistemsko obvestilo na ID. tiho: »Ne moti« ali ure miru (obvestilo brez zvoka).
 */
export async function cakajVprasanja(token: string | null, odkar: unknown, dir?: string): Promise<CakajocaVprasanja> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const { zap, cakal } = await cakajSpremembo(root, typeof odkar === "number" ? odkar : -1, ROK_CAKANJA_OKNA_MS, { kljuc: "okno" });
  const [{ obvestilaBeri }, { vUrahMiru }] = await Promise.all([import("./obvestila.server.ts"), import("./obvestila-odlocitev.ts")]);
  const n = await obvestilaBeri(root);
  return {
    zap, cakal, tiho: n.neMoti || vUrahMiru(n.ureMiru, new Date().getHours()),
    caka: [...shramba(root).vprasanja.values()].filter((v) => v.stanje === "caka").map((v) => ({ id: v.id, zaslon: jeTekZaslona(v.naloga) })),
  };
}

export async function stanjeVprasanj(token: string | null, dir?: string): Promise<StanjeVprasanj> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return stanjeVprasanjZaRoot(root);
}

/**
 * Odgovor z racunalnika. »Dovoli« samo z geslom lastnika: brez gesla ima vsak lokalni proces (tudi agent sam) sejo lastnika in bi si dejanje
 * odobril sam. »Zavrni« je vedno dovoljen.
 */
export async function odgovorVprasanja(token: string | null, vnos: { id?: unknown; odlocitev?: unknown; zgostitev?: unknown }, dir?: string): Promise<StanjeVprasanj> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (vnos?.odlocitev === "dovoli") {
    const v = typeof vnos.id === "string" ? shramba(root).vprasanja.get(vnos.id) : undefined;
    const t = v ? shramba(root).teki.get(v.naloga) : undefined;
    if (!(await ownerExists(root)) || (t && !t.gesloObZagonu)) throw new VprasanjeNapaka("geslo");
  }
  await odgovoriNaVprasanje(root, vnos?.id, vnos?.odlocitev, vnos?.zgostitev, "lastnik");
  return stanjeVprasanjZaRoot(root);
}

// ------------------------------------------------------------------ telefon (podpis naprave preveri asistent-streznik.server.ts)

/** Za telefon: odprta vprasanja (predogled do NAJVEC_PREDOGLED_TELEFON; daljsi = odrezano) in zadnje vrstice dela, brez poti vticnice. */
export function telefonVprasanja(dir?: string): StanjeVprasanj {
  const st = stanjeVprasanjZaRoot(resolveDataDir(dir));
  return {
    teki: st.teki.map((t) => ({ ...t, vrstice: t.vrstice.slice(-30), vticnica: null })),
    // kanal, n8n in gradnja: telefon ze dobi isto zahtevo po svoji podpisani poti; dvojni prikaz bi dovolil drugo pot
    vprasanja: st.vprasanja.filter((v) => v.vrsta !== "kanal" && v.vrsta !== "n8n" && v.vrsta !== "gradnja").map((v) => (v.predogled.length > NAJVEC_PREDOGLED_TELEFON ? { ...v, predogled: v.predogled.slice(0, NAJVEC_PREDOGLED_TELEFON), odrezano: true } : v)),
  };
}

/**
 * Dolgo poizvedovanje telefona (klice ga streznik PO preverbi podpisa naprave). Povezavo drzi samo, dokler na racunalniku kaj tece ali caka
 * (lastnikova izbira 5) in ni »Ustavi vse« - sicer odgovori takoj. Meja: NAJVEC_CAKALCEV_NA_KLJUC na napravo, NAJVEC_CAKALCEV_SKUPAJ skupaj.
 */
export async function cakajZaTelefon(dir: string | undefined, odkar: number, naprava: string, signal?: AbortSignal): Promise<{ zap: number; cakal: boolean }> {
  const root = resolveDataDir(dir);
  const ustavljeno = await import("./vrata-dejanj.server.ts").then((m) => m.ustavljenoVse(root)).catch(() => true);
  if (ustavljeno || !delaAliCaka(root)) return { zap: zapVprasanj(root), cakal: false };
  return cakajSpremembo(root, odkar, NAJVEC_CAKANJA_SPREMEMBE_MS, { kljuc: `naprava:${naprava}`, signal });
}

export async function telefonOdgovor(dir: string | undefined, id: unknown, odlocitev: unknown, zgostitev: unknown, naprava: string): Promise<void> {
  const root = resolveDataDir(dir);
  // telefon ni videl celega vnosa: samo zavrnitev
  const v = typeof id === "string" ? shramba(root).vprasanja.get(id) : undefined;
  if (odlocitev === "dovoli" && v && v.predogled.length > NAJVEC_PREDOGLED_TELEFON) throw new VprasanjeNapaka("odrezano");
  await odgovoriNaVprasanje(root, id, odlocitev, zgostitev, `naprava:${naprava}`);
}
