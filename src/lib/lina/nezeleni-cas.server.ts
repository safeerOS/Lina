/**
 * Casi sprememb crne liste in stikala tujine (0.2.64), da pri izmenjavi s telefonom zmaga zadnja sprememba in se izbris ne vrne. Locena
 * datoteka: pravila.json ostane v obliki, ki jo bere tudi starejsa Lina; njene spremembe mimo casov se opazijo ob naslednji uskladitvi.
 * Klic samo v vrsti vVrstiPravil.
 */
import { jeBlokirljiva, NAJVEC_BLOKIRANIH } from "./filter-klicev.ts";
import { vE164 } from "./plast.ts";
import { readJsonFile, writeJson } from "./store.server.ts";
import type { Pravila } from "./types.ts";

export const DATOTEKA_CASOV = "nezeleni-cas.json";
/** s = stevilka E.164, b = blokirana (false je zapisan izbris), cas = ura spremembe v ms. */
export type VnosNezelenih = { s: string; b: boolean; cas: number };
export type TujinaNezelenih = { vklop: boolean; izjeme: string; cas: number };
/** telefon: ura zadnje izmenjave s telefonom, na katerem Linin filter klicev res deluje (na dan natancno). */
export type CasiNezelenih = { stevilke: VnosNezelenih[]; tujina: TujinaNezelenih; telefon?: number };
type Filter = Pick<Pravila, "blokirane" | "zavrniTujino" | "tujinaIzjeme">;

export const DAN_MS = 86_400_000;
const jeCas = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

/** Nezaupan vnos (telefon ali datoteka); null = neveljaven. */
export function vnosNezelenih(v: unknown): VnosNezelenih | null {
  const o = v as Partial<VnosNezelenih> | null;
  if (!o || typeof o !== "object" || typeof o.s !== "string" || o.s.length > 16 || typeof o.b !== "boolean" || !jeCas(o.cas)) return null;
  return vE164(o.s) === o.s && jeBlokirljiva(o.s) ? { s: o.s, b: o.b, cas: o.cas } : null;
}

export function tujinaNezelenih(v: unknown): TujinaNezelenih | null {
  const o = v as Partial<TujinaNezelenih> | null;
  if (!o || typeof o !== "object" || typeof o.vklop !== "boolean" || typeof o.izjeme !== "string" || o.izjeme.length > 4000 || !jeCas(o.cas)) return null;
  return { vklop: o.vklop, izjeme: o.izjeme, cas: o.cas };
}

/** Najnovejsih 500 blokiranih in 500 izbrisov, najnovejsi prvi. */
export function omejiNezelene(v: Iterable<VnosNezelenih>): VnosNezelenih[] {
  const vsi = [...v].sort((a, b) => b.cas - a.cas || (a.s < b.s ? -1 : 1));
  return [...vsi.filter((x) => x.b).slice(0, NAJVEC_BLOKIRANIH), ...vsi.filter((x) => !x.b).slice(0, NAJVEC_BLOKIRANIH)];
}

/**
 * Lina 0.2.63 polj crne liste in tujine ne pozna in jih ob shranjevanju izpusti iz pravila.json. Manjkajoc kljuc zato ni izbris: vrednost se
 * vrne iz casov, da je naslednji zapis ali izmenjava ne razume kot odblokado. Izrecno prazen seznam ostane prazen.
 */
export async function dopolniNezelene<T extends Filter | null>(root: string, surova: T): Promise<T> {
  if (!surova || typeof surova !== "object" || Array.isArray(surova) || ("blokirane" in surova && "zavrniTujino" in surova && "tujinaIzjeme" in surova)) return surova;
  const casi = await readJsonFile<Partial<CasiNezelenih>>(root, DATOTEKA_CASOV).catch(() => null);
  if (!casi || !Array.isArray(casi.stevilke)) return surova;
  const blokirane = omejiNezelene(casi.stevilke.flatMap((x) => vnosNezelenih(x) ?? [])).filter((v) => v.b).map((v) => v.s).reverse();
  const tujina = tujinaNezelenih(casi.tujina);
  return { blokirane, ...(tujina ? { zavrniTujino: tujina.vklop, tujinaIzjeme: tujina.izjeme } : {}), ...surova };
}

/** Case uskladi s tem, kar je v pravilih. Stanje izpred prve uskladitve dobi cas 1: vsaka izrecna sprememba je novejsa. */
export async function uskladiCaseNezelenih(root: string, p: Filter, zdaj = Date.now()): Promise<CasiNezelenih> {
  const surovo = (await readJsonFile<Partial<CasiNezelenih>>(root, DATOTEKA_CASOV).catch(() => null)) ?? null;
  const znano = !!surovo && typeof surovo === "object" && Array.isArray(surovo.stevilke);
  const novCas = (prej: number) => (znano ? Math.max(zdaj, prej + 1) : 1);
  const m = new Map((znano ? surovo.stevilke! : []).flatMap((x) => { const v = vnosNezelenih(x); return v ? [[v.s, v] as const] : []; }));
  const blokirane = new Set(p.blokirane ?? []);
  for (const s of blokirane) if (!m.get(s)?.b) m.set(s, { s, b: true, cas: novCas(m.get(s)?.cas ?? 0) });
  for (const v of [...m.values()]) if (v.b && !blokirane.has(v.s)) m.set(v.s, { s: v.s, b: false, cas: novCas(v.cas) });
  const zapisana = znano ? tujinaNezelenih(surovo.tujina) : null;
  let tujina: TujinaNezelenih = zapisana ?? { vklop: false, izjeme: "", cas: 0 };
  const vklop = p.zavrniTujino === true;
  const izjeme = p.tujinaIzjeme ?? "";
  if (tujina.vklop !== vklop || tujina.izjeme !== izjeme) tujina = { vklop, izjeme, cas: novCas(tujina.cas) };
  const casi: CasiNezelenih = { stevilke: omejiNezelene(m.values()), tujina, ...(jeCas(surovo?.telefon) ? { telefon: surovo.telefon } : {}) };
  if (JSON.stringify(casi) !== JSON.stringify(surovo)) await writeJson(root, DATOTEKA_CASOV, casi);
  return casi;
}

/** Ali klice, preden jih operater preusmeri na Lino, presoja telefon z Lininim filtrom (potrdil ga je v zadnjih 7 dneh). */
export async function telefonFiltrira(root: string, zdaj = Date.now()): Promise<boolean> {
  const t = (await readJsonFile<Partial<CasiNezelenih>>(root, DATOTEKA_CASOV))?.telefon;
  return jeCas(t) && zdaj - t < 7 * DAN_MS;
}
