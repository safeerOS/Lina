/**
 * Spomin pogovorov asistentke (Lina Memory Engine, korak 1 in 2; lastnik 22. 11. 2026: »More biti vklopljeno da si lina zapomni
 * pogovore«, brez potrjevanja). Vsaka izmenjava lastnik-Lina gre v spomin.sqlite (spomin-baza.server.ts: FTS5, 0600, meja 50 MB,
 * brez skrivnosti); pred odgovorom Lina poisce sorodne STAREJSE obrate in jih modelu da kot podatek (ne navodilo). Spomin je locen od
 * modela (isti za vse ponudnike). Klici tajnice ga ne dobijo (seja »asistent«). Napaka spomina nikoli ne podre pogovora.
 * V dnevnik gredo samo stevila. Komentarji so brez sumnikov.
 */
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { predponaIskanja } from "./iskanje-predpona.ts";
import { kljucDneva } from "./motivacija.ts";
import { isci, izbrisiObrate, izbrisiVse, jeSpominBazeVklopljen, nastaviSpominBaze, sledeciObrati, zapisiObrat, type ObratZapis } from "./spomin-baza.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

export const SEJA_ASISTENTA = "asistent";

/**
 * Trajni arhiv pogovora (faza 3, 9. 12. 2026): sporocila, ki jih rez na MEJA_SPOROCIL odstrani iz asistent.json, gredo PRED rezom sem
 * (samo dopisovanje, 0600). Dogovor se ne izgubi, ce povzetek ne nastane. Izbris spomina ga pocisti.
 */
export const ARHIV_POGOVORA = "asistent-arhiv.jsonl";
/** Izmenjave, umaknjene z »Uredi in pošlji znova« (pogovor-ponovi.server.ts). */
export const DATOTEKA_ZAVRZENO = "pogovor-zavrzeno.jsonl";
/** { cas, id }: cas zadnjega sporocila pred »Nov pogovor« (mejaPogovora v pogovori-arhiv.server.ts) in id trenutnega pogovora. */
export const MEJA_POGOVORA = "pogovor-meja.json";
export type VrsticaPogovora = { vloga: string; cas: string; besedilo?: string };

/**
 * Id trenutnega pogovora (isti dobi njegova datoteka arhiva): nosijo ga vrstice ARHIV_POGOVORA in DATOTEKA_ZAVRZENO, da izbris pogovora najde
 * natanko svoje. `novi`: nadaljevan pogovor obdrzi svojega. Klice se v vVrstiPogovora.
 */
export async function idTrenutnegaPogovora(root: string, novi?: string): Promise<string> {
  const m = await readJsonFile<{ cas?: unknown; id?: unknown }>(root, MEJA_POGOVORA).catch(() => null);
  if (!novi && typeof m?.id === "string" && /^[a-f0-9]{16}$/.test(m.id)) return m.id;
  const id = novi ?? randomBytes(8).toString("hex");
  await writeJson(root, MEJA_POGOVORA, { ...m, id });
  return id;
}
/** Besedilo, kot ga vidi telefon (sinhron-telefon.server.ts: zaTelefon, MEJA_BESEDILA = 2000): prvih 2000 znakov, brez razpolovljenega
 * znaka. Skrajsano besedilo s telefona in celo besedilo na racunalniku se tako se vedno ujemata (N8). */
const besediloZaTelefon = (b: unknown): string => {
  const r = String(b ?? "").slice(0, 2000);
  return /[\uD800-\uDBFF]$/.test(r) ? r.slice(0, -1) : r;
};
const kljucVrstice = (s: VrsticaPogovora) => `${s.vloga}\n${s.cas}\n${besediloZaTelefon(s.besedilo)}`;

/** Arhivira sporocila iz `prej`, ki jih v `potem` ni (primerjava po vlogi in casu; besedilo je lahko skrajsano za telefon). */
export async function arhivirajIzpadla(root: string, prej: readonly VrsticaPogovora[], potem: readonly VrsticaPogovora[]): Promise<number> {
  // Stejemo po veckratnosti (dve sporocili v isti milisekundi imata isti kljuc) in od najnovejsega: odpadejo najstarejsa.
  const ostala = new Map<string, number>();
  for (const s of potem) ostala.set(kljucVrstice(s), (ostala.get(kljucVrstice(s)) ?? 0) + 1);
  const izpadla: VrsticaPogovora[] = [];
  for (let i = prej.length - 1; i >= 0; i--) {
    const s = prej[i]!;
    if (!s || typeof s.cas !== "string") continue;
    const k = kljucVrstice(s);
    const n = ostala.get(k) ?? 0;
    if (n > 0) ostala.set(k, n - 1);
    else izpadla.unshift(s);
  }
  if (!izpadla.length) return 0;
  const mapa = resolveDataDir(root);
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  const pogovor = await idTrenutnegaPogovora(mapa);
  const pot = path.join(mapa, ARHIV_POGOVORA);
  // O_NOFOLLOW: podtaknjena simbolna povezava na mestu arhiva ne preusmeri zapisa in chmod v tujo datoteko
  const fh = await open(pot, constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0), 0o600);
  try {
    await fh.appendFile(izpadla.map((s) => JSON.stringify({ ...s, pogovor })).join("\n") + "\n");
    await fh.chmod(0o600).catch(() => undefined);
  } finally {
    await fh.close();
  }
  return izpadla.length;
}
export const NAJVEC_PRIKLICANIH = 6;
/** NALOGA-100: najvec obratov, ki sledijo zadetkom (popravki), poleg NAJVEC_PRIKLICANIH. */
const NAJVEC_SLEDECIH = 4;
const NAJVEC_ZNAKOV_OBRATA = 300;

/**
 * Zapise izmenjavo (najprej lastnik, nato Lina). cas: casa obeh sporocil v pogovoru, po njiju ju najde pozabiIzmenjave. navadno: glej ObratVnos.
 * Vrne stevilo zapisanih obratov; napaka = 0.
 */
export async function zapisiIzmenjavo(root: string, lastnik: string, lina: string, cas: Date | readonly [lastnik: string, lina: string] = new Date(), navadno?: boolean): Promise<number> {
  const [casLastnika, casLine] = cas instanceof Date ? [cas, cas] : cas;
  let zapisanih = 0;
  try {
    for (const [vloga, besedilo, casObrata] of [["uporabnik", lastnik, casLastnika], ["lina", lina, casLine]] as const) {
      const r = await zapisiObrat({ seja: SEJA_ASISTENTA, vloga, besedilo, cas: casObrata, ...(navadno === undefined ? {} : { navadno }) }, { dir: root });
      if (r.zapisano) zapisanih += 1;
    }
  } catch {
    console.warn(`lina spomin-pogovor: zapis ni uspel (zapisanih=${zapisanih})`);
  }
  return zapisanih;
}

const zaSpomin = (v: readonly VrsticaPogovora[]) => v.map((s) => ({ vloga: s.vloga === "lina" ? "lina" : "uporabnik", cas: Date.parse(s.cas), besedilo: s.besedilo ?? "" }));

/** Izbrisan pogovor ali umaknjena izmenjava ne sme vec v priklic. `druga`: sporocila, ki ostanejo (v dvomu ostane tudi njihov zapis). Napaka vrze. */
export function pozabiIzmenjave(root: string, sporocila: readonly VrsticaPogovora[], druga: readonly VrsticaPogovora[]): Promise<number> {
  return izbrisiObrate(SEJA_ASISTENTA, zaSpomin(sporocila), zaSpomin(druga), { dir: root });
}

/** Del daljsega obrata z najvec besedami vprasanja (zadetek je lahko dalec od zacetka); brez zadetka zacetek. Rez je viden z »…«. */
function izsekObrata(celo: string, vprasanje: string): string {
  if (celo.length <= NAJVEC_ZNAKOV_OBRATA) return celo;
  const besede = (s: string) => [...s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().matchAll(/[\p{L}\p{N}]{3,}/gu)];
  const iskane = [...new Set(besede(vprasanje).map((m) => predponaIskanja(m[0])))];
  const zadetki = besede(celo).flatMap((m) => iskane.filter((b) => m[0].startsWith(b)).map((b) => ({ b, i: m.index })));
  let od = 0, najvec = 0;
  for (const { i } of zadetki) {
    const zacetek = i <= 60 ? 0 : celo.indexOf(" ", i - 60) + 1;
    const razlicnih = new Set(zadetki.filter((x) => x.i >= zacetek && x.i < zacetek + NAJVEC_ZNAKOV_OBRATA).map((x) => x.b)).size;
    if (razlicnih > najvec) [od, najvec] = [zacetek, razlicnih];
  }
  const del = celo.slice(od, od + NAJVEC_ZNAKOV_OBRATA);
  return `${od > 0 ? "…" : ""}${od + del.length < celo.length ? del.replace(/ \S*$/, "…") : del}`;
}

/** Ena vrstica za model: datum (ljubljanski), kdo, besedilo (ena vrstica, omejena dolzina). */
export function vrsticaSpomina(o: ObratZapis, vprasanje = ""): string {
  const datum = Number.isFinite(o.cas) ? kljucDneva(new Date(o.cas)) : "";
  const kdo = o.vloga === "lina" ? "Lina" : "Lastnik";
  return `- ${datum} ${kdo}: ${izsekObrata(o.besedilo.replace(/\s+/g, " ").trim(), vprasanje)}`;
}

/**
 * Priklic: sorodni obrati iz preteklih pogovorov, ki NISO ze v zadnjih sporocilih (te model dobi tako ali tako).
 * Prazen niz, ce ni zadetkov ali je spomin izklopljen ali je prislo do napake.
 * samoNavadno: priklic za oblak, kadar zasebno tja ne sme - brez zasebnih obratov in brez zapisov, za katere tega ne vemo (Lina 0.2.63).
 */
export async function prikliciSpomin(root: string, vprasanje: string, zeVKontekstu: Iterable<string> = [], samoNavadno = false): Promise<string> {
  try {
    const ze = new Set([...zeVKontekstu].map((s) => s.replace(/\s+/g, " ").trim()));
    const zadetki = await isci(vprasanje, NAJVEC_PRIKLICANIH * 3, { dir: root, seja: SEJA_ASISTENTA, katerakoli: true, samoNavadno });
    const izbrani = zadetki.filter((o) => !ze.has(o.besedilo.replace(/\s+/g, " ").trim())).slice(0, NAJVEC_PRIKLICANIH);
    if (izbrani.length === 0) return "";
    // NALOGA-100: naslednja izmenjava (do 2 obrata, v 30 min) za zadetkom - tam je pogosto popravek istega dejstva
    const ids = new Set(izbrani.map((o) => o.id));
    const sledeci = (await sledeciObrati(izbrani, 2, 30 * 60_000, { dir: root, samoNavadno }).catch(() => []))
      .filter((o) => !ids.has(o.id) && !ze.has(o.besedilo.replace(/\s+/g, " ").trim()))
      .sort((a, b) => b.cas - a.cas || b.id - a.id) // slepi pregled 100 #8: obdrzi najnovejse (popravek), ne prvih po bm25
      .slice(0, NAJVEC_SLEDECIH);
    const vsi = [...izbrani, ...sledeci];
    // od najstarejsega k najnovejsemu; enak cas (zapis v isti minuti) uredi zaporedje zapisa (id)
    vsi.sort((a, b) => a.cas - b.cas || a.id - b.id);
    return vsi.map((o) => vrsticaSpomina(o, vprasanje)).join("\n");
  } catch {
    console.warn("lina spomin-pogovor: priklic ni uspel");
    return "";
  }
}

/** Stikalo v Nastavitvah (samo lastnik): privzeto vklopljeno. */
export async function stanjeSpominaPogovorov(token: string | null, dir?: string): Promise<{ vklopljen: boolean }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return { vklopljen: await jeSpominBazeVklopljen(root) };
}

export async function nastaviSpominPogovorov(vklop: unknown, token: string | null, dir?: string): Promise<{ vklopljen: boolean }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (typeof vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
  return { vklopljen: await nastaviSpominBaze(vklop, root) };
}

/** Stevec izbrisov na koren: povzemanje v ozadju (asistent-pogovor.server.ts) po izbrisu, umiku ali »Nov pogovor« ne zapise starega povzetka (N10). */
const izbrisi = new Map<string, number>();
export function stevecIzbrisaSpomina(root: string): number {
  return izbrisi.get(root) ?? 0;
}
export function zavrziPovzemanje(root: string): void {
  izbrisi.set(root, stevecIzbrisaSpomina(root) + 1);
}

/** »Izbriši vse pogovore iz spomina« (gumb uporabnika v Nastavitvah, s potrditvijo v vmesniku). Stikalo ostane, kot je. */
export async function izbrisiSpominPogovorov(token: string | null, dir?: string): Promise<{ izbrisanih: number }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  zavrziPovzemanje(root);
  const seznam = readdir(root);
  const arhivi = (await seznam.catch(() => [])).filter((ime) => /^pogovor-arhiv-[a-f0-9]{16}\.json$/.test(ime));
  const baza = izbrisiVse({ dir: root });
  // en del, ki ga ni mogoce izbrisati (zaklenjena datoteka), ne zadrzi drugih; napaka se javi sele, ko je izbrisano vse ostalo
  const izidi = await Promise.allSettled([
    seznam,
    baza,
    // zapisi dolgih nalog (kontekst.sqlite); naloga, ki se tece, svoje zgradi znova iz podpisanega stanja
    import("./kontekst.server.ts").then((k) => k.izbrisiVesKontekst(root)),
    // povzetek starejsega pogovora (asistent-pogovor.server.ts) je izpeljan iz pogovorov: ob izbrisu spomina gre tudi on
    // F3: tudi arhivirani pogovori (pogovori-arhiv.server.ts) so pogovori v spominu
    ...["asistent-povzetek.json", ARHIV_POGOVORA, DATOTEKA_ZAVRZENO, ...arhivi].map((ime) => rm(path.join(root, ime), { force: true })),
  ]);
  const napaka = izidi.find((x) => x.status === "rejected");
  if (napaka) throw napaka.reason;
  return { izbrisanih: (await baza).izbrisanihDatotek };
}
