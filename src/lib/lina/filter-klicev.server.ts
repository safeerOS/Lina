/**
 * T2/T3 (0.2.64): preverba klicatelja pred sprejemom, gumb »Blokiraj« in seznam zavrnjenih klicev (zavrnjeni-klici.json, loceno od
 * calls.json: zavrnjen klic ni pogovor in ne gre v povzetke, zapiske ali nujne klice). Napaka branja nikoli ne zavrne klica.
 */
import { requireOwner } from "./auth.server.ts";
import { t } from "./besedila.ts";
import { freshCall } from "./brain.ts";
import { jeBlokirljiva, jeKlicVSili, ocistiBlokirane, odlocitevFiltra, type RazlogZavrnitve } from "./filter-klicev.ts";
import { preberi as preberiImenik } from "./imenik.server.ts";
import { obvestilaBeri } from "./obvestila.server.ts";
import { telefonFiltrira, uskladiCaseNezelenih } from "./nezeleni-cas.server.ts";
import { enakaStevilka, vE164 } from "./plast.ts";
import { loadPravila, normalizePravila, vVrstiPravil } from "./pravila.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import type { CallSession, Pravila } from "./types.ts";

const DATOTEKA = "zavrnjeni-klici.json";
export const NAJVEC_ZAVRNJENIH = 200;

/**
 * Ali klic zavrnemo pred sprejemom; null = klic gre naprej kot doslej. preusmeril: stevilka, ki je klic preusmerila na Lino. Klica iz tujine,
 * ki pride prek lastnikovega telefona (vpisana stevilka za preusmeritev) z dejavnim Lininim filtrom, ne zavrnemo: stike pozna telefon. Ko je
 * telefon izklopljen, klica ni presodil nihce; tudi takrat gre naprej, ker je izgubljen klic stika slabsi od nezelenega.
 */
export async function preveriKlicatelja(od: string, dir?: string, preusmeril = "", zdaj = Date.now()): Promise<RazlogZavrnitve | null> {
  const root = resolveDataDir(dir);
  try {
    const p = await loadPravila(root);
    // brez diska za imenik in VIP, dokler ju pravilo ne potrebuje
    if (odlocitevFiltra(od, p, []) !== "tujina") return odlocitevFiltra(od, p, []);
    if (enakaStevilka(preusmeril, p.preusmeritev) && (await telefonFiltrira(root, zdaj))) return null;
    const [stiki, obvestila] = await Promise.all([preberiImenik(root), obvestilaBeri(root)]);
    return odlocitevFiltra(od, p, [...stiki.map((s) => s.telefon), ...obvestila.vip]);
  } catch {
    return null;
  }
}

/** prekinjen: telefon je klic ze dvignil, preden ga je racunalnik zavrnil (rezervna pot). */
type Zapis = { callSid: string; from: string; cas: string; razlog: RazlogZavrnitve; prekinjen?: boolean };

async function beriZapise(root: string): Promise<Zapis[]> {
  const v = await readJsonFile<unknown>(root, DATOTEKA).catch(() => null);
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is Zapis => !!x && ["callSid", "from", "cas"].every((k) => typeof x[k] === "string") && (x.razlog === "blokirana" || x.razlog === "tujina"));
}

let veriga: Promise<unknown> = Promise.resolve();

/** Zapis zavrnjenega klica (stevilka, cas, razlog); napaka zapisa ne sme spremeniti zavrnitve. */
export function zapisiZavrnjenKlic(vnos: { callSid: string; from: string; razlog: RazlogZavrnitve; prekinjen?: true }, dir?: string): Promise<void> {
  const root = resolveDataDir(dir);
  const delo = async () => {
    const zapisi = await beriZapise(root);
    if (zapisi.some((z) => z.callSid === vnos.callSid)) return;
    const nov: Zapis = { callSid: vnos.callSid.slice(0, 80), from: vnos.from.slice(0, 40), cas: new Date().toISOString(), razlog: vnos.razlog, ...(vnos.prekinjen ? { prekinjen: true } : {}) };
    await writeJson(root, DATOTEKA, [...zapisi, nov].slice(-NAJVEC_ZAVRNJENIH));
  };
  const tek = veriga.then(delo, delo).catch(() => undefined);
  veriga = tek;
  return tek;
}

/** Zavrnjeni klici v obliki klica za zaslon Klici. */
export async function zavrnjeniKlici(dir?: string): Promise<CallSession[]> {
  return (await beriZapise(resolveDataDir(dir))).map((z) => ({ ...freshCall(z.callSid, z.from, z.cas), status: "zakljucen", zavrnjen: z.razlog, ...(z.prekinjen === true ? { prekinjen: true as const } : {}) }));
}

/** Gumb »Blokiraj to stevilko« in razveljavitev: branje in zapis v isti vrsti kot vsi pisci pravila.json. */
export async function blokirajStevilko(stevilka: unknown, blokiraj: unknown, token: string | null, dir?: string): Promise<{ ok: true; blokirane: string[] } | { ok: false; sporocilo: string }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const cela = typeof stevilka === "string" ? vE164(stevilka) : null;
  if (typeof stevilka !== "string" || jeKlicVSili(stevilka)) return { ok: false, sporocilo: t("blokadaVSili") };
  if (!cela || !jeBlokirljiva(stevilka) || typeof blokiraj !== "boolean") return { ok: false, sporocilo: t("blokadaNiStevilke") };
  return vVrstiPravil(root, async () => {
    const surova = await readJsonFile<Partial<Pravila>>(root, "pravila.json");
    // brez datoteke zapisemo cela pravila: sama »blokirane« bi veljala za staro namestitev (obvestilo o urniku)
    const prej = surova ?? normalizePravila(null);
    const brez = ocistiBlokirane(prej.blokirane).filter((b) => !enakaStevilka(b, cela));
    const blokirane = ocistiBlokirane(blokiraj ? [...brez, cela] : brez);
    // casa pred zapisom in po njem: sprememba dobi zdajsnji cas tudi ob prvi uskladitvi (izmenjava s telefonom)
    await uskladiCaseNezelenih(root, normalizePravila(prej)).catch(() => undefined);
    const next = { ...prej, blokirane };
    await writeJson(root, "pravila.json", next);
    await uskladiCaseNezelenih(root, normalizePravila(next)).catch(() => undefined);
    return { ok: true as const, blokirane };
  });
}
