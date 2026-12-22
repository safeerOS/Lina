/**
 * NALOGA-91: zvezki virov po projektu (zamisel Open Notebook, MIT; koda ni prevzeta). Samo lastnik (seja).
 *
 * Pravila:
 * - Stikalo privzeto VKLOPLJENO; samo izrecni false v zvezki.json izklopi (takrat Lina zvezkov ne bere in ne poslje modelu).
 * - Viri ostanejo na napravi: besedilo vira je v zvezki-viri/<id>.json (0600), izbris vira izbrise datoteko.
 * - Modelu gre samo izbrani del: odseki, ki jih najde iskanje, in samo iz virov zvezka z vKontekstu (fine-grained context control).
 * - Iskanje: FTS5 (unicode61 remove_diacritics 2) z istimi izrazi in pragom kot dokumenti podjetja (izraziVprasanja); brez kodirnika.
 * - Brez zadetkov: »ni v virih« BREZ klica modela. Odgovor modela gre skozi preveriOdgovorZvezka (citat obvezen).
 * - Vir prepis klica nosi vsebino klica (vsebinaKlica), brezplacni modeli so vedno izkljuceni (podatek tretjih v oknu, naloga 81).
 * - »Samo moje naprave« (NALOGA-77) velja: callProvider zavrne oblak; zvok se pred sintezo preveri posebej.
 * - Ni orodij modela z ucinkom: vsako dejanje je klik lastnika (requireOwner), zato vrata-dejanj tu nimajo vhoda.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readdir, unlink } from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { requireOwner } from "./auth.server.ts";
import { izvleciBesedilo, MEJE_LASTNIKA, NapakaDokumenta, type RazlogDokumenta } from "./dokument-izvlecek.server.ts";
import { izraziVprasanja } from "./dokumenti-podjetja.server.ts";
import { cistoIme } from "./dokumenti-viri.ts";
import { razdeliZaGlas } from "./glas.ts";
import { pogovorBrain } from "./keys.server.ts";
import { samoMojeNaprave, SPOROCILO_SAMO_MOJE, zavrniCeSamoMojeNaprave } from "./moje-naprave.server.ts";
import { prenesiBesedilo, type NoviceOdv } from "./novice.server.ts";
import { callProvider } from "./providers.ts";
import { razresiDns, poveziHttps } from "./splet-povezava.server.ts";
import { MEJA_BAJTOV } from "./splet.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import type { KodaGlasu } from "./types.ts";
import { razdeliNaOdseke } from "./znanje-odseki.ts";
import {
  besediloIzHtml,
  besediloPrepisa,
  NAJVEC_ODSEKOV_ODGOVORA,
  navodiloPreoblikovanja,
  navodiloVprasanja,
  odsekiZaPreoblikovanje,
  preveriOdgovorZvezka,
  VRSTE_PREOBLIKOVANJA,
  zahtevaPreoblikovanja,
  zahtevaVprasanja,
  type Citat,
  MEJA_ZNAKOV_PREOBLIKOVANJA,
  type OdsekVira,
  type VrstaPreoblikovanja,
  type VrstaVira,
} from "./zvezki.ts";

export const DATOTEKA_ZVEZKOV = "zvezki.json";
export const MAPA_VIROV = "zvezki-viri";
export const NAJVEC_ZVEZKOV = 50;
export const NAJVEC_VIROV = 40;
/** Najvec znakov besedila enega vira (vec se ne shrani; vir dobi oznako »delno«). */
export const MEJA_ZNAKOV_VIRA = 300_000;
export const MEJA_ZNAKOV_ZAPISKA = 100_000;
/** Zvocni povzetek: najvec znakov in kosov sinteze (6 x 600 znakov ~ 4 min govora). */
export const MEJA_ZNAKOV_ZVOKA = 3600;
export const NAJVEC_KOSOV_ZVOKA = 6;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type IzidPreoblikovanja = { besedilo: string; citati: Citat[]; delno: boolean; kdaj: string } | { niVVirih: true; kdaj: string };
export type VirZvezka = {
  id: string;
  ime: string;
  vrsta: VrstaVira;
  dodan: string;
  znakov: number;
  odsekov: number;
  delno: boolean;
  /** Vir je prebran do konca, skrita vsebina (skrito besedilo, skriti listi, nevidni znaki) pa ni shranjena (pregled 2 bralnika [9]). */
  izpusceno?: true;
  /** Del vira ni preverjen (vidnost besedila) ali ga bralnik ne zna prebrati (znaki pisav simbolov, stevilke seznamov). */
  nepreverjeno?: true;
  vKontekstu: boolean;
  preoblikovanja: Partial<Record<VrstaPreoblikovanja, IzidPreoblikovanja>>;
};
export type Zvezek = { id: string; ime: string; ustvarjen: string; viri: VirZvezka[] };
export type StanjeZvezkov = { vklopljen: boolean; zvezki: Zvezek[] };

export type NapakaZvezka =
  | { napaka: "izklopljeno" | "ni" | "izkljucen" | "samoMoje" | "oblika" | "dolgo" | "meja" | "prazno" | "brezMozganov" | "brezPovzetka" | "naslov" | "zasebno" | "omrezje" | "klic" }
  | { napaka: "dokument"; razlog: RazlogDokumenta }
  | { napaka: "model"; sporocilo: string }
  | { napaka: "glas"; koda: KodaGlasu | "samoMoje" };

export type OdgovorZvezka = { niVVirih: true } | { niVVirih: false; besedilo: string; citati: Citat[] } | NapakaZvezka;

/** Vbrizgane odvisnosti (preizkusi): splet, mozgani, sinteza, ura. */
export type OdvZvezkov = {
  splet?: Pick<NoviceOdv, "razresi" | "povezava" | "rokMs">;
  sinteza?: (besedilo: string) => Promise<Buffer>;
  zdaj?: () => Date;
};

// ------------------------------------------------------------------ Shramba

let vrsta: Promise<unknown> = Promise.resolve();
function vVrsti<T>(f: () => Promise<T>): Promise<T> {
  const n = vrsta.then(f, f);
  vrsta = n.catch(() => undefined);
  return n;
}

const niz = (v: unknown, n: number) => (typeof v === "string" ? cistoIme(v).slice(0, n) : "");

function normirajVir(v: unknown): VirZvezka | null {
  const x = v as Partial<VirZvezka> | null;
  if (!x || typeof x !== "object" || typeof x.id !== "string" || !ID.test(x.id)) return null;
  if (!(["datoteka", "splet", "besedilo", "klic"] as const).includes(x.vrsta as VrstaVira)) return null;
  const pre: VirZvezka["preoblikovanja"] = {};
  for (const k of VRSTE_PREOBLIKOVANJA) {
    const p = (x.preoblikovanja as Record<string, unknown> | undefined)?.[k] as IzidPreoblikovanja | undefined;
    if (p && typeof p === "object" && typeof p.kdaj === "string" && ("niVVirih" in p || (typeof p.besedilo === "string" && Array.isArray(p.citati)))) pre[k] = p;
  }
  return {
    id: x.id,
    ime: niz(x.ime, 160) || "Vir",
    vrsta: x.vrsta as VrstaVira,
    dodan: typeof x.dodan === "string" ? x.dodan : "",
    znakov: Number.isFinite(x.znakov) ? Number(x.znakov) : 0,
    odsekov: Number.isFinite(x.odsekov) ? Number(x.odsekov) : 0,
    delno: x.delno === true,
    ...(x.izpusceno === true ? { izpusceno: true as const } : {}),
    ...(x.nepreverjeno === true ? { nepreverjeno: true as const } : {}),
    vKontekstu: x.vKontekstu !== false,
    preoblikovanja: pre,
  };
}

type Shramba = {
  vklopljen: boolean;
  zvezki: Zvezek[];
  /** vnosi, ki jih branje ni prepoznalo (npr. novejsa razlicica): takrat ni ciscenja sirot */
  zavrzenih: number;
  /** neprepoznani vnosi se ob zapisu pripnejo nazaj nespremenjeni (slepi pregled 91-3, 5.1: sicer bi jih prvi zapis izbrisal) */
  neznaniZvezki: unknown[];
  neznaniViri: Record<string, unknown[]>;
};

async function preberi(root: string): Promise<Shramba> {
  const j = await readJsonFile<{ vklopljen?: unknown; zvezki?: unknown }>(root, DATOTEKA_ZVEZKOV).catch(() => null);
  const zvezki: Zvezek[] = [];
  const neznaniZvezki: unknown[] = [];
  const neznaniViri: Record<string, unknown[]> = {};
  let zavrzenih = 0;
  for (const z of Array.isArray(j?.zvezki) ? j.zvezki : []) {
    const x = z as Partial<Zvezek> | null;
    if (!x || typeof x.id !== "string" || !ID.test(x.id) || zvezki.some((y) => y.id === x.id)) {
      zavrzenih++;
      neznaniZvezki.push(z);
      continue;
    }
    const viri: VirZvezka[] = [];
    for (const v of Array.isArray(x.viri) ? x.viri : []) {
      const n = normirajVir(v);
      if (n) viri.push(n);
      else {
        zavrzenih++;
        (neznaniViri[x.id] ??= []).push(v);
      }
    }
    zvezki.push({ id: x.id, ime: niz(x.ime, 120) || "Zvezek", ustvarjen: typeof x.ustvarjen === "string" ? x.ustvarjen : "", viri });
  }
  return { vklopljen: j?.vklopljen !== false, zvezki, zavrzenih, neznaniZvezki, neznaniViri };
}

const zapisi = (root: string, s: Shramba) =>
  writeJson(root, DATOTEKA_ZVEZKOV, {
    vklopljen: s.vklopljen,
    zvezki: [...s.zvezki.map((z) => ({ ...z, viri: [...z.viri, ...(s.neznaniViri[z.id] ?? [])] })), ...s.neznaniZvezki],
  });
const mapaVirov = (root: string) => path.join(root, MAPA_VIROV);

async function odsekiVira(root: string, vir: Pick<VirZvezka, "id" | "ime">): Promise<OdsekVira[]> {
  if (!ID.test(vir.id)) return [];
  const j = await readJsonFile<{ odseki?: unknown }>(mapaVirov(root), `${vir.id}.json`).catch(() => null);
  const odseki = Array.isArray(j?.odseki) ? j.odseki.filter((o): o is string => typeof o === "string") : [];
  return odseki.map((besedilo, i) => ({ vir: vir.id, ime: vir.ime, st: i + 1, besedilo }));
}

async function izbrisiBesedilo(root: string, id: string): Promise<void> {
  if (!ID.test(id)) return;
  await unlink(path.join(mapaVirov(root), `${id}.json`)).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? undefined : Promise.reject(e)));
}

/** Datoteke virov (veljaven id), ki jih noben zvezek ne navaja: po neuspelem zapisu ali izbrisu (slepi pregled 91, 10). Drugih datotek ne dotakne. */
async function pocistiSirote(root: string, s: Shramba): Promise<void> {
  // slepi pregled 91-2, 17: ce branje kaj zavrze (pokvarjen ali novejsi zapis), datoteke ostanejo (lastnik jih lahko se obnovi)
  if (s.zavrzenih > 0) return;
  const znani = new Set(s.zvezki.flatMap((z) => z.viri.map((v) => v.id)));
  const imena = await readdir(mapaVirov(root)).catch(() => [] as string[]);
  for (const ime of imena) {
    const id = ime.endsWith(".json") ? ime.slice(0, -5) : "";
    if (ID.test(id) && !znani.has(id)) await izbrisiBesedilo(root, id).catch(() => undefined);
  }
}

async function lastnik(token: string | null, dir?: string): Promise<string> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return root;
}

const javno = (s: { vklopljen: boolean; zvezki: Zvezek[] }): StanjeZvezkov => ({ vklopljen: s.vklopljen, zvezki: s.zvezki });

export async function stanjeZvezkov(token: string | null, dir?: string): Promise<StanjeZvezkov> {
  return javno(await preberi(await lastnik(token, dir)));
}

export async function nastaviZvezke(token: string | null, vnos: { vklop?: unknown }, dir?: string): Promise<StanjeZvezkov> {
  const root = await lastnik(token, dir);
  return vVrsti(async () => {
    const s = await preberi(root);
    if (typeof vnos?.vklop === "boolean") s.vklopljen = vnos.vklop;
    await zapisi(root, s);
    return javno(s);
  });
}

/** Sprememba shrambe v vrsti; ob izklopu ali neznanem zvezku vrne napako brez zapisa. */
async function spremeni<T>(root: string, zvezekId: unknown, f: (s: Shramba, z: Zvezek) => Promise<T | NapakaZvezka>): Promise<T | NapakaZvezka> {
  return vVrsti(async () => {
    const s = await preberi(root);
    if (!s.vklopljen) return { napaka: "izklopljeno" };
    const z = s.zvezki.find((x) => x.id === zvezekId);
    if (!z) return { napaka: "ni" };
    return f(s, z);
  });
}

export async function ustvariZvezek(token: string | null, ime: unknown, dir?: string, odv: OdvZvezkov = {}): Promise<StanjeZvezkov | NapakaZvezka> {
  const root = await lastnik(token, dir);
  return vVrsti(async () => {
    const s = await preberi(root);
    if (!s.vklopljen) return { napaka: "izklopljeno" };
    const cisto = niz(ime, 120);
    if (!cisto) return { napaka: "prazno" };
    if (s.zvezki.length >= NAJVEC_ZVEZKOV) return { napaka: "meja" };
    s.zvezki.push({ id: randomUUID(), ime: cisto, ustvarjen: (odv.zdaj?.() ?? new Date()).toISOString(), viri: [] });
    await zapisi(root, s);
    return javno(s);
  });
}

/** Izbris zvezka izbrise tudi besedila vseh njegovih virov. */
export async function izbrisiZvezek(token: string | null, zvezekId: unknown, dir?: string): Promise<StanjeZvezkov | NapakaZvezka> {
  const root = await lastnik(token, dir);
  return vVrsti(async () => {
    const s = await preberi(root);
    const z = s.zvezki.find((x) => x.id === zvezekId);
    if (!z) return { napaka: "ni" };
    // najprej besedila (ob napaki ostane zapis in lastnik lahko ponovi), nato zapis, nato sirote
    for (const v of z.viri) await izbrisiBesedilo(root, v.id);
    s.zvezki = s.zvezki.filter((x) => x.id !== z.id);
    await zapisi(root, s);
    await pocistiSirote(root, s);
    return javno(s);
  });
}

// ------------------------------------------------------------------ Viri

export type VnosVira =
  | { vrsta: "datoteka"; ime?: unknown; podatki?: unknown }
  | { vrsta: "splet"; naslov?: unknown }
  | { vrsta: "besedilo"; ime?: unknown; besedilo?: unknown }
  | { vrsta: "klic"; klic?: unknown };

async function besediloVnosa(root: string, vnos: VnosVira, odv: OdvZvezkov): Promise<{ ime: string; besedilo: string; skrajsano?: boolean; izpusceno?: boolean; nepreverjeno?: boolean } | NapakaZvezka> {
  switch (vnos?.vrsta) {
    case "datoteka": {
      const ime = niz(vnos.ime, 160);
      if (!ime || typeof vnos.podatki !== "string" || !vnos.podatki) return { napaka: "prazno" };
      // base64 do 15 MB datoteke (izvleciBesedilo ima svoje meje vrste, velikosti in bomb)
      if (vnos.podatki.length > Math.ceil((15 * 1024 * 1024 * 4) / 3) + 4) return { napaka: "dokument", razlog: "velik" };
      try {
        const iz = await izvleciBesedilo(ime, new Uint8Array(Buffer.from(vnos.podatki, "base64")), MEJE_LASTNIKA);
        const izp = iz.izpusceno ?? [];
        return { ime, besedilo: iz.besedilo, skrajsano: iz.skrajsano, izpusceno: izp.some((x) => x !== "pregled" && x !== "neprebrano"), nepreverjeno: izp.some((x) => x === "pregled" || x === "neprebrano") };
      } catch (e) {
        return { napaka: "dokument", razlog: e instanceof NapakaDokumenta ? e.razlog : "poskodovan" };
      }
    }
    case "splet": {
      if (typeof vnos.naslov !== "string" || !vnos.naslov.trim() || vnos.naslov.length > 2000) return { napaka: "naslov" };
      // »Samo moje naprave (nic na internet)« velja tudi za branje strani (slepi pregled 91, 1)
      if (await samoMojeNaprave(root).catch(() => true)) return { napaka: "samoMoje" };
      try {
        const { besedilo, url } = await prenesiBesedilo(vnos.naslov.trim(), odv.splet ?? { razresi: razresiDns, povezava: poveziHttps });
        // binarna vsebina (PDF, slika) ni stran: NUL ali veliko nadomestnih znakov (slepi pregled 91, 8)
        // slepi pregled 91-2, 13: prag 25 % (stara stran v windows-1250 brez oznake ima ~5 % nadomestnih znakov), znane glave datotek
        const zacetek = besedilo.slice(0, 4096);
        if (/^\s*(?:%PDF-|GIF8|\uFFFDPNG|PK\u0003\u0004)/.test(zacetek) || zacetek.includes("\u0000") || (zacetek.match(/\uFFFD/g) ?? []).length > zacetek.length / 4)
          return { napaka: "oblika" };
        // telo, prebrano do meje branja, je odrezano
        return { ime: niz(url, 160), besedilo: besediloIzHtml(besedilo), skrajsano: Buffer.byteLength(besedilo, "utf8") >= MEJA_BAJTOV - 4 };
      } catch (e) {
        // NapakaPrenosa (novice.server.ts) nosi kodo v sporocilu
        const r = e instanceof Error ? e.message : "omrezje";
        return { napaka: r === "zasebno" ? "zasebno" : r === "naslov" ? "naslov" : "omrezje" };
      }
    }
    case "besedilo": {
      const ime = niz(vnos.ime, 160);
      if (!ime || typeof vnos.besedilo !== "string" || !vnos.besedilo.trim()) return { napaka: "prazno" };
      return { ime, besedilo: vnos.besedilo.slice(0, MEJA_ZNAKOV_ZAPISKA) };
    }
    case "klic": {
      if (typeof vnos.klic !== "string" || !vnos.klic) return { napaka: "klic" };
      const knjiga = await readJsonFile<Record<string, { startedAt?: unknown; transcript?: unknown }>>(root, "calls.json").catch(() => null);
      const k = knjiga && Object.hasOwn(knjiga, vnos.klic) ? knjiga[vnos.klic] : null;
      if (!k || !Array.isArray(k.transcript)) return { napaka: "klic" };
      // cas v Ljubljani (ne UTC)
      const d = typeof k.startedAt === "string" ? new Date(k.startedAt) : null;
      const zacetek = d && Number.isFinite(d.getTime()) ? d.toLocaleString("sl-SI", { timeZone: "Europe/Ljubljana", dateStyle: "short", timeStyle: "short" }) : "";
      return { ime: `Prepis klica ${zacetek}`.trim(), besedilo: besediloPrepisa(k.transcript) };
    }
    default:
      return { napaka: "prazno" };
  }
}

/** Doda vir v zvezek: besedilo se izlusci na napravi, razdeli na odseke in shrani; modelu se nic ne poslje. */
export async function dodajVir(token: string | null, zvezekId: unknown, vnos: VnosVira, dir?: string, odv: OdvZvezkov = {}): Promise<StanjeZvezkov | NapakaZvezka> {
  const root = await lastnik(token, dir);
  const prej = await preberi(root);
  if (!prej.vklopljen) return { napaka: "izklopljeno" };
  const zp = prej.zvezki.find((x) => x.id === zvezekId);
  if (!zp) return { napaka: "ni" };
  if (zp.viri.length >= NAJVEC_VIROV) return { napaka: "meja" };
  // branje (datoteka, splet) je zunaj vrste, da pocasna stran ne zadrzi drugih sprememb
  const iz = await besediloVnosa(root, vnos, odv);
  if ("napaka" in iz) return iz;
  // delno = shranjen samo zacetek; izpusceno = vir je cel, skrita vsebina pa ni shranjena (loceni oznaki za lastnika)
  const delno = iz.besedilo.length > MEJA_ZNAKOV_VIRA || iz.skrajsano === true;
  const izpusceno = "izpusceno" in iz && iz.izpusceno === true;
  const nepreverjeno = "nepreverjeno" in iz && iz.nepreverjeno === true;
  const odseki = razdeliNaOdseke(iz.besedilo.slice(0, MEJA_ZNAKOV_VIRA));
  if (!odseki.length) return { napaka: "prazno" };
  return spremeni(root, zvezekId, async (s, z) => {
    if (z.viri.length >= NAJVEC_VIROV) return { napaka: "meja" };
    const id = randomUUID();
    await mkdir(mapaVirov(root), { recursive: true, mode: 0o700 });
    await writeJson(mapaVirov(root), `${id}.json`, { odseki });
    z.viri.push({
      id,
      ime: iz.ime,
      vrsta: vnos.vrsta,
      dodan: (odv.zdaj?.() ?? new Date()).toISOString(),
      znakov: Math.min(iz.besedilo.length, MEJA_ZNAKOV_VIRA),
      odsekov: odseki.length,
      delno,
      ...(izpusceno ? { izpusceno: true as const } : {}),
      ...(nepreverjeno ? { nepreverjeno: true as const } : {}),
      vKontekstu: true,
      preoblikovanja: {},
    });
    await zapisi(root, s);
    return javno(s);
  });
}

export async function izbrisiVir(token: string | null, zvezekId: unknown, virId: unknown, dir?: string): Promise<StanjeZvezkov | NapakaZvezka> {
  const root = await lastnik(token, dir);
  return vVrsti(async () => {
    const s = await preberi(root);
    const z = s.zvezki.find((x) => x.id === zvezekId);
    const v = z?.viri.find((x) => x.id === virId);
    if (!z || !v) return { napaka: "ni" };
    await izbrisiBesedilo(root, v.id);
    z.viri = z.viri.filter((x) => x.id !== v.id);
    await zapisi(root, s);
    await pocistiSirote(root, s);
    return javno(s);
  });
}

/** Ali gre vir modelu (vKontekstu); izkljucen vir ostane v zvezku, a ga iskanje in preoblikovanja ne berejo. */
export async function nastaviVir(token: string | null, zvezekId: unknown, virId: unknown, vnos: { vKontekstu?: unknown }, dir?: string): Promise<StanjeZvezkov | NapakaZvezka> {
  const root = await lastnik(token, dir);
  return spremeni(root, zvezekId, async (s, z) => {
    const v = z.viri.find((x) => x.id === virId);
    if (!v) return { napaka: "ni" };
    if (typeof vnos?.vKontekstu === "boolean") v.vKontekstu = vnos.vKontekstu;
    await zapisi(root, s);
    return javno(s);
  });
}

// ------------------------------------------------------------------ Iskanje (FTS5 v pomnilniku nad viri zvezka)

type SqliteModul = { DatabaseSync: new (location: string) => DatabaseSync };
let sqlite: Promise<SqliteModul> | null = null;
const naloziSqlite = () => (sqlite ??= import("node:sqlite") as unknown as Promise<SqliteModul>);
const zaIskanje = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Najboljsi odseki za vprasanje (BM25), samo med podanimi odseki. Prag kot dokumenti podjetja: odsek mora vsebovati vsaj dva
 * razlicna izraza vprasanja (ali edinega) in vsaj 60 % izrazov, sicer iskanje OR vrne nakljucne odseke.
 * strogo=false: brez praga, samo odseki z vsaj enim izrazom vprasanja po BM25 (NALOGA-111: parafraza in vprasanje v drugem jeziku).
 * shortcut: kazalo se zgradi ob vsakem vprasanju (zvezek ima najvec 40 virov x 300 000 znakov); ob vecjih zvezkih trajno kazalo kot dokumenti.sqlite.
 */
export async function zadetkiZvezka(odseki: readonly OdsekVira[], vprasanje: string, najvec = NAJVEC_ODSEKOV_ODGOVORA, strogo = true): Promise<OdsekVira[]> {
  const izrazi = izraziVprasanja(String(vprasanje ?? ""));
  // kandidati po PREDPONAH izrazov (ista obdelava kot prag spodaj: »dimnikov« najde »dimnika«); izrazi so samo crke in stevke
  const q = izrazi.filter((i) => /^[\p{L}\p{N}]+$/u.test(i)).map((i) => `"${i}"*`).join(" OR ");
  if (!q || !odseki.length) return [];
  const { DatabaseSync } = await naloziSqlite();
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE VIRTUAL TABLE o USING fts5(besedilo, tokenize='unicode61 remove_diacritics 2')");
    const ins = db.prepare("INSERT INTO o (rowid, besedilo) VALUES (?, ?)");
    db.exec("BEGIN");
    odseki.forEach((x, i) => ins.run(i + 1, x.besedilo));
    db.exec("COMMIT");
    const vrstice = db.prepare("SELECT rowid AS r FROM o WHERE o MATCH ? ORDER BY bm25(o) LIMIT 40").all(q) as Array<{ r: number }>;
    const prag = Math.max(Math.min(2, izrazi.length), Math.ceil(0.6 * izrazi.length));
    return vrstice
      .map((v) => odseki[Number(v.r) - 1]!)
      .filter((o) => {
        if (!strogo) return true;
        const besede = zaIskanje(o.besedilo).match(/[\p{L}\p{N}]+/gu) ?? [];
        return izrazi.filter((i) => besede.some((b) => b.startsWith(i))).length >= prag;
      })
      .slice(0, najvec);
  } finally {
    db.close();
  }
}

// ------------------------------------------------------------------ Model

/**
 * Meja zvezka za lasten streznik (»custom«) ostaja 4000 znakov (naloga 91, ko je lastniZahtevek rezal vhod na 4000 ne glede na
 * najvecVhoda). Od NALOGE-96 lastniZahtevek spostuje najvecVhoda (dokaz: naloga-109-meja-vhoda.test.ts), zato je 4000 zdaj meja zvezka, ne streznika.
 */
export const MEJA_VHODA_LASTNI = 4000;
export const MEJA_VHODA_ZVEZKA = 40_000;

type Mozgani = NonNullable<Awaited<ReturnType<typeof pogovorBrain>>> | { provider: "svetovalec" };
const mejaVhoda = (b: Mozgani) => (b.provider === "custom" ? MEJA_VHODA_LASTNI : MEJA_VHODA_ZVEZKA);
/** Lastnik 19. 12. 2026: brez modela odgovarja vodja svetovalec (viri so podatek tretjih: S7 v besediloPrekSvetovalca). */
async function mozganiZvezka(root: string): Promise<Mozgani | null> {
  const b = await pogovorBrain(root).catch(() => null);
  if (b) return b;
  return (await (await import("./svetovalec-vodja.server.ts")).vodjaSvetovalec(root).catch(() => null)) ? { provider: "svetovalec" } : null;
}
/** Zahteva se zgradi do 95 % meje: izhodni filter ponudnika lahko besedilo podaljsa pred rezom (slepi pregled 91-3, 4.1). */
const mejaZgradbe = (b: Mozgani) => Math.floor(mejaVhoda(b) * 0.95);

async function poklici(b: Mozgani, system: string, text: string, vsebinaKlica: boolean, root: string): Promise<{ ok: true; text: string } | NapakaZvezka> {
  // S7: viri zvezka so lastnikovi dokumenti in zapiski klicev; ob zasebnem pravilu ne gredo oblaku
  if (b.provider === "svetovalec") {
    const { besediloPrekSvetovalca } = await import("./besedilo-svetovalca.server.ts");
    const r = await besediloPrekSvetovalca(root, system, text, { podatkiTretjih: true, kaj: "virov zvezka" });
    return r?.ok ? { ok: true, text: r.besedilo } : { napaka: "model", sporocilo: r?.razlog ?? "Svetovalec ni na voljo." };
  }
  if (await (await import("./zasebno-varovala.server.ts")).zasebnoBlokiraOblak(root, b.provider)) return { napaka: "model", sporocilo: await (await import("./zasebno-varovala.server.ts")).razlogZasebno(root, "virov zvezka") };
  // polja izrecno (ne razsiritev zapisa mozganov); brezplacni modeli izkljuceni, ker je v oknu podatek tretjih (naloga 81)
  const r = await callProvider({
    provider: b.provider,
    model: b.model,
    key: b.key,
    project: b.project,
    location: b.location,
    naslov: b.naslov,
    system,
    text,
    natancno: true,
    maxTokens: 1500,
    najvecZnakov: 6000,
    najvecVhoda: mejaVhoda(b),
    vsebinaKlica,
    brezplacniDovoljeni: false,
    brezplacniZaradiPodatka: true,
    timeoutMs: 60_000,
    zgornjiRokMs: 60_000,
    // brez prehoda OmniRoute (slepi pregled 91-2, 11: takrat je klicPrekPrehoda rezal vhod na 4000); od NALOGE-96 prehod spostuje najvecVhoda
    // (naloga-96-najdbe.test.ts »klic prek prehoda OmniRoute uposteva najvecVhoda«), izklop ostaja do lastne odlocitve
    prehod: { vklop: false, naslov: "", klici: false, kljuc: "" },
  }).catch((e: unknown) => ({ ok: false as const, sporocilo: e instanceof Error ? e.message : "napaka" }));
  return r.ok ? { ok: true, text: r.text } : { napaka: "model", sporocilo: r.sporocilo };
}

/** Odgovor na vprasanje SAMO iz virov zvezka (vKontekstu); vsaka poved ima citat, sicer »ni v virih«. */
export async function vprasajZvezek(token: string | null, zvezekId: unknown, vprasanje: unknown, dir?: string): Promise<OdgovorZvezka> {
  const root = await lastnik(token, dir);
  const s = await preberi(root);
  if (!s.vklopljen) return { napaka: "izklopljeno" };
  const z = s.zvezki.find((x) => x.id === zvezekId);
  if (!z) return { napaka: "ni" };
  if (typeof vprasanje !== "string" || !vprasanje.trim()) return { napaka: "prazno" };
  const q = vprasanje.slice(0, 2000);
  const viri = z.viri.filter((v) => v.vKontekstu);
  const vsi: OdsekVira[] = [];
  for (const v of viri) vsi.push(...(await odsekiVira(root, v)));
  // NALOGA-111 (meritev s pravim modelom): strog prag je zavrnil 90 % parafraz; brez strogega zadetka odloci model nad odseki z vsaj
  // enim izrazom vprasanja, preverjalnik citatov ostane enak. Brez skupne besede ostane »ni v virih« brez klica modela.
  const strogi = await zadetkiZvezka(vsi, q);
  // shortcut: brez strogega zadetka se kazalo FTS5 zgradi drugic (slepi pregled 111, 4); ob velikih zvezkih eno kazalo za obe iskanji.
  const zadetki = strogi.length ? strogi : await zadetkiZvezka(vsi, q, NAJVEC_ODSEKOV_ODGOVORA, false);
  if (!zadetki.length) return { niVVirih: true };
  const klic = viri.some((v) => v.vrsta === "klic" && zadetki.some((o) => o.vir === v.id));
  const b = await mozganiZvezka(root);
  if (!b) return { napaka: "brezMozganov" };
  // zahteva mora biti v meji vhoda ponudnika (sicer bi bilo vprasanje na koncu odrezano): manj odsekov, nikoli odrezano
  let poslani = zadetki;
  while (poslani.length > 1 && zahtevaVprasanja(poslani, q).length > mejaZgradbe(b)) poslani = poslani.slice(0, -1);
  if (zahtevaVprasanja(poslani, q).length > mejaZgradbe(b)) return { napaka: "dolgo" };
  const r = await poklici(b, navodiloVprasanja(z.ime), zahtevaVprasanja(poslani, q), klic, root);
  if ("napaka" in r) return r;
  const p = preveriOdgovorZvezka(r.text, poslani);
  return p.niVVirih ? { niVVirih: true } : { niVVirih: false, besedilo: p.besedilo, citati: p.citati };
}

/** Shranjen ukaz na vir (povzetek, kljucne tocke, vprasanja za ucenje); izid s citati odsekov se shrani na vir. */
export async function preoblikujVir(token: string | null, zvezekId: unknown, virId: unknown, vrstaP: unknown, dir?: string, odv: OdvZvezkov = {}): Promise<StanjeZvezkov | NapakaZvezka> {
  const root = await lastnik(token, dir);
  if (!VRSTE_PREOBLIKOVANJA.includes(vrstaP as VrstaPreoblikovanja)) return { napaka: "prazno" };
  const vrstaO = vrstaP as VrstaPreoblikovanja;
  const s = await preberi(root);
  if (!s.vklopljen) return { napaka: "izklopljeno" };
  const v = s.zvezki.find((x) => x.id === zvezekId)?.viri.find((x) => x.id === virId);
  if (!v) return { napaka: "ni" };
  if (!v.vKontekstu) return { napaka: "izkljucen" };
  const vsi = await odsekiVira(root, v);
  if (!vsi.length) return { napaka: "prazno" };
  const b = await mozganiZvezka(root);
  if (!b) return { napaka: "brezMozganov" };
  // blok odsekov v meji vhoda ponudnika (24 000 ali manj pri lastnem strezniku), z rezervo za glavo zahteve
  const { odseki, delno } = odsekiZaPreoblikovanje(vsi, Math.min(MEJA_ZNAKOV_PREOBLIKOVANJA, mejaZgradbe(b) - 100));
  if (!odseki.length) return { napaka: "dolgo" };
  const r = await poklici(b, navodiloPreoblikovanja(vrstaO), zahtevaPreoblikovanja(odseki), v.vrsta === "klic", root);
  if ("napaka" in r) return r;
  const p = preveriOdgovorZvezka(r.text, odseki, { dovoliVprasanja: vrstaO === "vprasanja" });
  const kdaj = (odv.zdaj?.() ?? new Date()).toISOString();
  const izid: IzidPreoblikovanja = p.niVVirih ? { niVVirih: true, kdaj } : { besedilo: p.besedilo, citati: p.citati, delno: delno || v.delno, kdaj };
  // zapis samo, ce vir se obstaja (izbris med cakanjem na model)
  return spremeni(root, zvezekId, async (s2, z2) => {
    const v2 = z2.viri.find((x) => x.id === v.id);
    if (!v2) return { napaka: "ni" };
    v2.preoblikovanja[vrstaO] = izid;
    await zapisi(root, s2);
    return javno(s2);
  });
}

// ------------------------------------------------------------------ Zvocni povzetek (Linin glas, en glas)

/** Besedilo za branje: samo ze preverjeni povzetki virov v kontekstu (brez nove generacije), oznake citatov odstranjene. */
export function besediloZvoka(z: Zvezek): string {
  const deli: string[] = [];
  for (const v of z.viri) {
    const p = v.preoblikovanja.povzetek;
    if (!v.vKontekstu || !p || "niVVirih" in p) continue;
    deli.push(`${v.ime}. ${p.besedilo.replace(/\s*\[\d{1,3}\]/g, "")}`);
  }
  return deli.join("\n\n").slice(0, MEJA_ZNAKOV_ZVOKA);
}

/** WAV 16-bit mono 24 kHz (Gemini TTS vrne PCM 24 kHz). */
export function wav24(pcm: Buffer): Buffer {
  const g = Buffer.alloc(44);
  g.write("RIFF", 0, "ascii");
  g.writeUInt32LE(36 + pcm.length, 4);
  g.write("WAVEfmt ", 8, "ascii");
  g.writeUInt32LE(16, 16);
  g.writeUInt16LE(1, 20);
  g.writeUInt16LE(1, 22);
  g.writeUInt32LE(24_000, 24);
  g.writeUInt32LE(48_000, 28);
  g.writeUInt16LE(2, 32);
  g.writeUInt16LE(16, 34);
  g.write("data", 36, "ascii");
  g.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([g, pcm]);
}

export async function zvokZvezka(token: string | null, zvezekId: unknown, dir?: string, odv: OdvZvezkov = {}): Promise<{ wavBase64: string; mime: "audio/wav"; znakov: number } | NapakaZvezka> {
  const root = await lastnik(token, dir);
  const s = await preberi(root);
  if (!s.vklopljen) return { napaka: "izklopljeno" };
  const z = s.zvezki.find((x) => x.id === zvezekId);
  if (!z) return { napaka: "ni" };
  const besedilo = besediloZvoka(z);
  if (!besedilo) return { napaka: "brezPovzetka" };
  try {
    await zavrniCeSamoMojeNaprave(root);
  } catch (e) {
    if (e instanceof Error && e.message === SPOROCILO_SAMO_MOJE) return { napaka: "glas", koda: "samoMoje" };
    throw e;
  }
  const { sintezaZaBranje, razlogNapakeGlasu } = await import("./glas.server.ts");
  const izv = odv.sinteza ?? (await sintezaZaBranje(root));
  if (typeof izv === "string") return { napaka: "glas", koda: izv };
  const sinteza = (b: string) => (odv.sinteza ? odv.sinteza(b) : (izv as (b: string, r: string) => Promise<Buffer>)(b, root));
  const kosi = razdeliZaGlas(besedilo).slice(0, NAJVEC_KOSOV_ZVOKA);
  const pcm: Buffer[] = [];
  try {
    // zaporedno: vzporedni kosi hitro dosezejo omejitev 429 ponudnika
    for (const k of kosi) pcm.push(await sinteza(k));
  } catch (e) {
    return { napaka: "glas", koda: razlogNapakeGlasu(e).razlog };
  }
  return { wavBase64: wav24(Buffer.concat(pcm)).toString("base64"), mime: "audio/wav", znakov: kosi.reduce((n, k) => n + k.length, 0) };
}
