/**
 * Knjige (lastnik 17. 12. 2026): Lina poisce knjige, jih priporoci, prenese in se iz njih uci. Samo zakoniti viri:
 * - gutendex.com: iskanje po katalogu Project Gutenberg (JSON);
 * - www.gutenberg.org: prenos golega besedila, samo za knjige, ki so v Gutendexu oznacene copyright: false;
 * - openlibrary.org: iskanje, metapodatki in priporocila po temah (BREZ prenosov).
 * Sencnih knjiznic (Z-Library, LibGen, Anna's Archive ipd.) Lina ne uporablja: zakonska meja lastnika, ni poti kode do njih.
 * Samo https, preusmeritve se preverijo na vsakem skoku (nikoli izven seznama), rok, meja velikosti. Vsebina knjige je nezaupan
 * podatek: krmilni znaki se odstranijo (ocistiBesedilo), navodil iz nje Lina ne izvaja; v samoucenje gre kot podatek.
 * Komentarji brez sumnikov.
 */
import { jeSamoucenjeVklopljeno, naucilSeJe, ocistiBesedilo, trenutniRodPozabljanja, type PoglavjeVnos } from "./samoucenje-baza.server.ts";
import { varnoEnaVrstica } from "./samoucenje-pogovor.server.ts";

export type KnjigeOdv = { fetch?: typeof fetch; signal?: AbortSignal };

export type Knjiga = { id: string; naslov: string; avtor: string; leto: number | null; vir: "gutenberg" | "openlibrary"; prostoDostopna: boolean };

export type NaucIzKnjigeRezultat =
  | { ok: true; naslov: string; tema: string; shranjenih: number; preskocenih: number }
  | { ok: false; razlog: string; naslov?: string; shranjenih: 0; preskocenih: number };

/** Edini dovoljeni gostitelji (tocno ujemanje imena). */
export const DOVOLJENI_GOSTITELJI = new Set(["gutendex.com", "www.gutenberg.org", "openlibrary.org"]);
const GOSTITELJ_PRENOSA = "www.gutenberg.org";
export const NAJVEC_BAJTOV_KNJIGE = 3 * 1024 * 1024;
const NAJVEC_BAJTOV_JSON = 2 * 1024 * 1024;
const ROK_MS = 60_000;
const NAJVEC_PRESKOKOV = 3;
export const NAJVEC_SHRANJENIH = 12;
const VELIKOST_KOSA = 3000;
const NAJMANJ_ZNAKOV_KOSA = 200;

/** Dovoljen naslov: https, gostitelj s seznama, brez uporabnika/gesla in brez posebnih vrat. */
export function dovoljenNaslov(u: string | URL, gostitelji: ReadonlySet<string> = DOVOLJENI_GOSTITELJI): URL | null {
  let p: URL;
  try {
    p = new URL(String(u));
  } catch {
    return null;
  }
  if (p.protocol !== "https:" || p.username || p.password || p.port || !gostitelji.has(p.hostname)) return null;
  return p;
}

/** Branje telesa z mejo bajtov (tok; Content-Length se ne uposteva kot dokaz). */
async function beriZMejo(res: Response, meja: number): Promise<string> {
  if (!res.body) return "";
  const r = res.body.getReader();
  const deli: Uint8Array[] = [];
  let skupaj = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    skupaj += value.byteLength;
    if (skupaj > meja) {
      await r.cancel().catch(() => undefined);
      throw new Error("prevelik odgovor");
    }
    deli.push(value);
  }
  return Buffer.concat(deli).toString("utf8");
}

/** GET z rocnimi preusmeritvami: vsak skok mora ostati na dovoljenem gostitelju. Naložbe (nalozbe.server.ts) ga uporabijo s svojimi gostitelji in rokom. */
export async function varenGet(naslov: string, meja: number, odv: KnjigeOdv, gostitelji: ReadonlySet<string> = DOVOLJENI_GOSTITELJI, rokMs = ROK_MS, glave: Record<string, string> = {}): Promise<string> {
  const f = odv.fetch ?? fetch;
  const signal = odv.signal ? AbortSignal.any([odv.signal, AbortSignal.timeout(rokMs)]) : AbortSignal.timeout(rokMs);
  let url = dovoljenNaslov(naslov, gostitelji);
  for (let skok = 0; url && skok <= NAJVEC_PRESKOKOV; skok++) {
    const res = await f(url.toString(), { redirect: "manual", signal, headers: { accept: "application/json, text/plain", ...glave } });
    if (res.status >= 300 && res.status < 400) {
      const kam = res.headers.get("location");
      await res.body?.cancel().catch(() => undefined);
      url = kam ? dovoljenNaslov(new URL(kam, url), gostitelji) : null;
      continue;
    }
    // koncni naslov se preveri se enkrat (fetch brez rocnih preusmeritev bi ga lahko spremenil)
    if (res.url && !dovoljenNaslov(res.url, gostitelji)) throw new Error("preusmeritev izven dovoljenih virov");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return beriZMejo(res, meja);
  }
  throw new Error("naslov ali preusmeritev izven dovoljenih virov");
}

async function varenJson(naslov: string, odv: KnjigeOdv): Promise<unknown> {
  return JSON.parse(await varenGet(naslov, NAJVEC_BAJTOV_JSON, odv));
}

const niz = (v: unknown, n = 300) => (typeof v === "string" ? varnoEnaVrstica(v, n) : "");
const leto = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : null);

type GutendexKnjiga = { id?: unknown; title?: unknown; authors?: unknown; copyright?: unknown; formats?: unknown };

/** Javna domena v Sloveniji in EU: 70 let po koncu leta smrti zadnjega avtorja (copyright: false velja samo za ZDA).
 *  Brez avtorjev ali brez letnice smrti = ni dokazano prosto (ne prenesemo). */
export function prostoVEU(avtorji: unknown, leto = new Date().getFullYear()): boolean {
  if (!Array.isArray(avtorji) || avtorji.length === 0) return false;
  return avtorji.every((a) => {
    const s = (a as { death_year?: unknown } | null)?.death_year;
    return typeof s === "number" && Number.isInteger(s) && s + 70 < leto;
  });
}

function izGutendexa(b: GutendexKnjiga): Knjiga | null {
  if (typeof b.id !== "number" || !Number.isInteger(b.id) || b.id <= 0) return null;
  const avtorji = Array.isArray(b.authors) ? b.authors : [];
  const a0 = avtorji[0] as { name?: unknown; birth_year?: unknown } | undefined;
  return { id: String(b.id), naslov: niz(b.title), avtor: niz(a0?.name, 120), leto: null, vir: "gutenberg", prostoDostopna: b.copyright === false && prostoVEU(b.authors) };
}

/** Iskanje v Gutendexu in Open Library; zdruzen seznam (Gutenberg prvi, podvojeni naslovi izpusceni). Napaka enega vira ne podre drugega. */
export async function isciKnjige(poizvedba: string, odv: KnjigeOdv = {}): Promise<Knjiga[]> {
  const q = encodeURIComponent(ocistiBesedilo(poizvedba, 200));
  if (!q) return [];
  const [g, o] = await Promise.allSettled([
    varenJson(`https://gutendex.com/books/?search=${q}`, odv),
    varenJson(`https://openlibrary.org/search.json?q=${q}&limit=10&fields=key,title,author_name,first_publish_year`, odv),
  ]);
  const izG = g.status === "fulfilled" ? (((g.value as { results?: unknown }).results as GutendexKnjiga[] | undefined) ?? []) : [];
  const izO = o.status === "fulfilled" ? (((o.value as { docs?: unknown }).docs as Array<Record<string, unknown>> | undefined) ?? []) : [];
  const vse: Knjiga[] = [];
  for (const b of Array.isArray(izG) ? izG.slice(0, 10) : []) {
    const k = izGutendexa(b);
    if (k?.naslov) vse.push(k);
  }
  for (const d of Array.isArray(izO) ? izO.slice(0, 10) : []) {
    const naslov = niz(d.title);
    if (!naslov) continue;
    // Open Library samo metapodatki: prostoDostopna = false pomeni, da se Lina iz nje ne more uciti (prenosov od tam ni)
    vse.push({ id: niz(d.key, 80), naslov, avtor: niz(Array.isArray(d.author_name) ? d.author_name[0] : "", 120), leto: leto(d.first_publish_year), vir: "openlibrary", prostoDostopna: false });
  }
  const videno = new Set<string>();
  return vse.filter((k) => {
    const kljuc = k.naslov.toLowerCase();
    if (videno.has(kljuc)) return false;
    videno.add(kljuc);
    return true;
  });
}

/** Priporocila po temah (Open Library subjects). */
export async function priporociKnjige(teme: string[], odv: KnjigeOdv = {}): Promise<Knjiga[]> {
  const out: Knjiga[] = [];
  for (const t of teme.slice(0, 3)) {
    const slug = t.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
    if (!slug) continue;
    const j = (await varenJson(`https://openlibrary.org/subjects/${slug}.json?limit=8`, odv).catch(() => null)) as { works?: unknown } | null;
    for (const w of Array.isArray(j?.works) ? (j!.works as Array<Record<string, unknown>>) : []) {
      const avt = Array.isArray(w.authors) ? (w.authors[0] as { name?: unknown } | undefined) : undefined;
      const naslov = niz(w.title);
      if (naslov) out.push({ id: niz(w.key, 80), naslov, avtor: niz(avt?.name, 120), leto: leto(w.first_publish_year), vir: "openlibrary", prostoDostopna: false });
    }
  }
  return out;
}

/** Odstrani glavo in nogo Project Gutenberg (licenca, metapodatki). */
export function odstraniGlavoInNogo(t: string): string {
  const z = /^\s*\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG E-?BOOK[^\n]*$/im.exec(t);
  if (z) t = t.slice(z.index + z[0].length);
  const k = /^\s*\*{3}\s*END OF (?:THE|THIS) PROJECT GUTENBERG E-?BOOK/im.exec(t);
  if (k) t = t.slice(0, k.index);
  return t.trim();
}

const NASLOV_POGLAVJA = /^[ \t]*(?:CHAPTER|Chapter|BOOK|Book|PART|Part|POGLAVJE|Poglavje)[ \t]+(?:[0-9]+|[IVXLCDM]+)\b[^\n]{0,80}$/gm;

/** Razdeli besedilo na kose ~VELIKOST_KOSA znakov: najprej po naslovih poglavij (ce so), nato po odstavkih. */
export function razdeliNaKose(t: string): Array<{ naslov: string; besedilo: string }> {
  const meje = [...t.matchAll(NASLOV_POGLAVJA)].map((m) => ({ i: m.index!, naslov: m[0].trim() }));
  const deli = meje.length >= 2
    ? [{ i: 0, naslov: "Uvod" }, ...meje].map((m, j, arr) => ({ naslov: m.naslov, besedilo: t.slice(m.i, arr[j + 1]?.i ?? t.length) }))
    : [{ naslov: "", besedilo: t }];
  const kosi: Array<{ naslov: string; besedilo: string }> = [];
  for (const d of deli) {
    let trenutni = "";
    let st = 1;
    const dodaj = () => {
      if (trenutni.trim().length >= NAJMANJ_ZNAKOV_KOSA) kosi.push({ naslov: d.naslov ? `${d.naslov}${st > 1 ? ` (${st})` : ""}` : `del ${kosi.length + 1}`, besedilo: trenutni.trim() });
      st++;
      trenutni = "";
    };
    for (const odst of d.besedilo.split(/\n\s*\n/)) {
      if (trenutni && trenutni.length + odst.length > VELIKOST_KOSA) dodaj();
      trenutni += (trenutni ? "\n\n" : "") + odst.slice(0, VELIKOST_KOSA * 2);
    }
    dodaj();
  }
  return kosi;
}

const MASILNICE = new Set((
  "the and for that with this from have was were are but not you your they them their what which when where who how about into than then there these those " +
  "would could should will just also only very more most some such other been being does did can its our out all any one two lina " +
  "kaj kako kje kdo ker ali tudi zelo samo smo sem bil bila bilo biti bom bodo kot pri pod nad med brez tega temu tem tisto tako lahko mora " +
  "naj imam ima imajo nas vas jaz njo njega ste sta sva knjiga knjigo knjige book books"
).split(" "));

/** Kljucne besede: male crke, brez masilnic, krajse od 4 znakov izpuscene; poenostavljeno korenjenje = prvih 5 znakov (sl in en). */
export function kljucneBesede(t: string): string[] {
  return (t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").match(/\p{L}+/gu) ?? [])
    .filter((w) => w.length >= 4 && !MASILNICE.has(w))
    .map((w) => w.slice(0, 5));
}

/** Uporabnost kosa za pogovor: stevilo razlicnih kljucnih besed pogovora v kosu (+ delez zadetkov za razvrscanje enakih). */
export function ocenaKosa(kos: string, pogovor: ReadonlySet<string>): { razlicnih: number; ocena: number } {
  const besede = kljucneBesede(kos);
  const najdene = new Set<string>();
  let zadetkov = 0;
  for (const b of besede) if (pogovor.has(b)) {
    najdene.add(b);
    zadetkov++;
  }
  return { razlicnih: najdene.size, ocena: najdene.size + zadetkov / Math.max(1, besede.length) };
}

/** Izbor: kosi z vsaj `prag` razlicnimi kljucnimi besedami, najboljsih `najvec`, v vrstnem redu knjige. */
export function izberiKose<T extends { besedilo: string }>(kosi: T[], pogovor: string, najvec = NAJVEC_SHRANJENIH): T[] {
  const kljuc = new Set(kljucneBesede(pogovor));
  const prag = kljuc.size >= 3 ? 2 : 1;
  return kosi
    .map((k, i) => ({ k, i, o: ocenaKosa(k.besedilo, kljuc) }))
    .filter((x) => x.o.razlicnih >= prag)
    .sort((a, b) => b.o.ocena - a.o.ocena)
    .slice(0, najvec)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.k);
}

/** Tema v samoucenju: ascii kljuc (naucilSeJe sprejme samo [A-Za-z0-9-]); id loci knjige z enakim naslovom. */
function temaKnjige(id: number, naslov: string): string {
  const slug = naslov.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `knjiga-${id}${slug ? `-${slug}` : ""}`.slice(0, 81).replace(/-+$/, "");
}

/**
 * Nauci se iz knjige Project Gutenberg: zapis v Gutendexu (copyright mora biti false), golo besedilo z www.gutenberg.org, brez
 * glave/noge, kosi, ocena uporabnosti glede na pogovor, najboljsi kosi v samoucenje.sqlite. Pogovor ostane lokalen (nikoli v naslovu).
 */
export async function naucSeIzKnjige(root: string, gutenbergId: unknown, pogovor: string, odv: KnjigeOdv = {}): Promise<NaucIzKnjigeRezultat> {
  const ni = (razlog: string, naslov?: string, preskocenih = 0): NaucIzKnjigeRezultat => ({ ok: false, razlog, naslov, shranjenih: 0, preskocenih });
  if (typeof gutenbergId !== "number" || !Number.isInteger(gutenbergId) || gutenbergId <= 0 || gutenbergId > 10_000_000) return ni("Neveljaven id Gutenberg (pozitivno celo stevilo).");
  // brez kljucnih besed ni ocene uporabnosti: nic se ne prenese
  if (kljucneBesede(pogovor).length === 0) return ni("Kontekst nima kljucnih besed: podaj lastnikove besede in kljucne izraze v jeziku knjige.");
  if (!(await jeSamoucenjeVklopljeno(root))) return ni("Samoucenje je izklopljeno (Nastavitve): knjige se ne prenese in nic ne zapise.");
  const rod = trenutniRodPozabljanja();
  let zapis: GutendexKnjiga;
  try {
    zapis = (await varenJson(`https://gutendex.com/books/${gutenbergId}/`, odv)) as GutendexKnjiga;
  } catch (e) {
    return ni(`Zapisa knjige ni mogoce prebrati: ${e instanceof Error ? e.message.slice(0, 120) : "napaka"}`);
  }
  const k = izGutendexa(zapis ?? {});
  if (!k || k.id !== String(gutenbergId)) return ni("Gutendex ni vrnil te knjige.");
  // samo izrecni copyright: false (null ali true = ne prenesemo)
  if (zapis.copyright !== false) return ni("Knjiga ni oznacena kot prosto dostopna (copyright), zato je Lina ne prenese.", k.naslov);
  if (!prostoVEU(zapis.authors)) return ni("Avtor ni umrl vsaj 70 let pred tem letom (ali letnica smrti ni znana), zato knjiga v EU morda ni prosta in je Lina ne prenese.", k.naslov);
  const formati = zapis.formats && typeof zapis.formats === "object" ? (zapis.formats as Record<string, unknown>) : {};
  const url = Object.entries(formati)
    .filter(([tip, u]) => tip.startsWith("text/plain") && typeof u === "string" && !/\.zip$/i.test(u) && dovoljenNaslov(u, new Set([GOSTITELJ_PRENOSA])))
    .map(([, u]) => u as string)[0];
  if (!url) return ni("Knjiga nima golega besedila na www.gutenberg.org.", k.naslov);
  let besedilo: string;
  try {
    besedilo = await varenGet(url, NAJVEC_BAJTOV_KNJIGE, odv, new Set([GOSTITELJ_PRENOSA]));
  } catch (e) {
    return ni(`Prenos ni uspel: ${e instanceof Error ? e.message.slice(0, 120) : "napaka"}`, k.naslov);
  }
  const kosi = razdeliNaKose(odstraniGlavoInNogo(ocistiBesedilo(besedilo, NAJVEC_BAJTOV_KNJIGE)));
  const izbrani = izberiKose(kosi, pogovor);
  const preskocenih = kosi.length - izbrani.length;
  if (izbrani.length === 0) return ni("V knjigi ni delov, ki bi bili uporabni za ta pogovor.", k.naslov, preskocenih);
  const vir = `https://www.gutenberg.org/ebooks/${gutenbergId}`;
  const poglavja: PoglavjeVnos[] = izbrani.map((x) => ({ naslov: `knjiga: ${k.naslov}${k.avtor ? ` (${k.avtor})` : ""} - ${varnoEnaVrstica(x.naslov, 80)}`, besedilo: x.besedilo, url: vir }));
  const tema = temaKnjige(gutenbergId, k.naslov);
  const r = await naucilSeJe(tema, poglavja, { dir: root, rod });
  if (!r.zapisano) return ni(r.razlog === "izklopljeno" ? "Samoucenje je izklopljeno ali je bilo vmes pozabljeno." : `Zapis ni uspel (${r.razlog}).`, k.naslov, preskocenih);
  return { ok: true, naslov: k.naslov, tema, shranjenih: r.poglavij, preskocenih };
}
