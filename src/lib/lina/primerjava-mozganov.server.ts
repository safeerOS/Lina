/**
 * NALOGA-86 (zamisel »Compare« iz Odysseus, koda napisana na novo, nic prevzetega): slepa primerjava dveh lastnikovih mozganov.
 * - Lastnik izbere DVA mozgana iz svojih kljucev (kandidatiAsistentke) in vprasanje; oba dobita isto vprasanje. Kateri odgovor je
 *   »Odgovor 1« in kateri »Odgovor 2«, odloci nakljucje na strezniku; pred glasom odjemalec ne dobi ponudnika ne modela.
 * - Po glasu streznik razkrije, kdo je kdo, in pristeje izid v tabelo (samo stevila: zmage, porazi, izenaceno). Vprasanje in
 *   odgovora se ne shranijo nikamor (samo v pomnilniku do glasu, najvec ROK_MS).
 * - Zasebnost: posilja samo po lastnikovem kliku. »Samo moje naprave« (NALOGA-77) zavrne CELO primerjavo, preden gre karkoli ven,
 *   ce kateri od obeh ni potrjena naprava. Klic gre skozi callProvider (psevdonimi, zagon lokalnih, meje kot pri asistentki).
 * - Ni orodje modela (samo lastnikov klik v Nastavitvah), zato ne gre skozi vrata-dejanj.server.ts.
 * - Stikalo »Slepa primerjava možganov« privzeto vklopljeno (lastnikovo pravilo); izklopljeno = primerjava zavrnjena.
 * Komentarji so brez sumnikov.
 */
import { randomInt, randomUUID } from "node:crypto";
import { requireOwner } from "./auth.server.ts";
import { idKandidata } from "./izbira-mozganov.ts";
import { kandidatiAsistentke } from "./keys.server.ts";
import { zavrnitevMojihNaprav } from "./moje-naprave.server.ts";
import { callProvider, PROVIDER_TIMEOUT_PRIPONKE_MS } from "./providers.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { IME_PONUDNIKA } from "./types.ts";

export const DATOTEKA_PRIMERJAVE = "primerjava-mozganov.json";
export const NAJVEC_ZNAKOV_VPRASANJA = 4000;
export const NAJVEC_ZNAKOV_ODGOVORA = 4000;
export const NAJVEC_ZETONOV = 1000;
/** Nedokoncana primerjava (brez glasu) velja 30 min, potem se pozabi. */
export const ROK_MS = 30 * 60_000;
const NAJVEC_ODPRTIH = 20;
const ROK_KLICA_MS = 90_000;

export type Izid = { zmage: number; porazi: number; izenaceno: number };
type Zapis = { vklop?: unknown; izidi?: Record<string, Izid> };
type Mozgan = { id: string; oznaka: string };
export type Glas = "1" | "2" | "enako";
type Odprta = { prvi: Mozgan; drugi: Mozgan; cas: number };

/** Odprte primerjave samo v pomnilniku (vprasanje in odgovora niso tu, samo kdo je kdo). */
const odprte = new Map<string, Odprta>();

export function oznakaMozgana(provider: string, model: string): string {
  return `${IME_PONUDNIKA[provider as keyof typeof IME_PONUDNIKA] ?? provider} · ${model}`;
}

async function preberi(root: string): Promise<Zapis> {
  const z = await readJsonFile<Zapis>(root, DATOTEKA_PRIMERJAVE).catch(() => null);
  return z && typeof z === "object" ? z : {};
}

/** Stikalo: manjkajoca datoteka = vklopljeno (privzeto), izklopi samo izrecen false. */
export async function jePrimerjavaVklopljena(dir?: string): Promise<boolean> {
  return (await preberi(resolveDataDir(dir))).vklop !== false;
}

function veljavniIzidi(z: Zapis): Record<string, Izid> {
  const out: Record<string, Izid> = {};
  for (const [k, v] of Object.entries(z.izidi ?? {})) {
    if (v && typeof v === "object" && [v.zmage, v.porazi, v.izenaceno].every((n) => Number.isInteger(n) && n >= 0)) out[k] = v;
  }
  return out;
}

export type StanjePrimerjave = { vklop: boolean; mozgani: Mozgan[]; izidi: Array<Mozgan & Izid> };

export async function stanjePrimerjave(token: string | null, dir?: string): Promise<StanjePrimerjave> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const z = await preberi(root);
  const { kandidati } = await kandidatiAsistentke(root);
  const mozgani = kandidati.map((k) => ({ id: idKandidata(k), oznaka: oznakaMozgana(k.provider, k.model) }));
  const izidi = Object.entries(veljavniIzidi(z)).map(([id, v]) => {
    const [p = "", m = ""] = id.split("|");
    return { id, oznaka: oznakaMozgana(p, m), ...v };
  });
  izidi.sort((a, b) => b.zmage - a.zmage || a.porazi - b.porazi);
  return { vklop: z.vklop !== false, mozgani, izidi };
}

export async function nastaviPrimerjavo(vklop: unknown, token: string | null, dir?: string): Promise<{ vklop: boolean }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const z = await preberi(root);
  const v = vklop !== false;
  await writeJson(root, DATOTEKA_PRIMERJAVE, { ...z, vklop: v });
  return { vklop: v };
}

function pocistiStare(zdaj: number): void {
  for (const [id, o] of odprte) if (zdaj - o.cas > ROK_MS) odprte.delete(id);
  while (odprte.size >= NAJVEC_ODPRTIH) odprte.delete(odprte.keys().next().value as string);
}

/**
 * Zacne slepo primerjavo. Vrne id in oba odgovora v nakljucnem vrstnem redu, BREZ imen. Napaka (Error) z razlogom, ce je stikalo
 * izklopljeno, mozgana nista lastnikova ali sta enaka, vprasanje je prazno ali predolgo, »Samo moje naprave« ali odgovor ni prisel.
 */
export async function zacniPrimerjavo(
  vhod: { vprasanje?: unknown; a?: unknown; b?: unknown },
  token: string | null,
  dir?: string,
  odv: { nakljucno?: () => number; klic?: typeof callProvider } = {},
): Promise<{ id: string; odgovori: [string, string] }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (!(await jePrimerjavaVklopljena(root))) throw new Error("Slepa primerjava je izklopljena (Nastavitve → Možgani).");
  const vprasanje = typeof vhod.vprasanje === "string" ? vhod.vprasanje.trim() : "";
  if (!vprasanje) throw new Error("Napišite vprašanje za primerjavo.");
  if (vprasanje.length > NAJVEC_ZNAKOV_VPRASANJA) throw new Error(`Vprašanje je predolgo (največ ${NAJVEC_ZNAKOV_VPRASANJA} znakov).`);
  if (typeof vhod.a !== "string" || typeof vhod.b !== "string" || vhod.a === vhod.b) throw new Error("Izberite dva različna možgana.");
  const { kandidati } = await kandidatiAsistentke(root);
  const ka = kandidati.find((k) => idKandidata(k) === vhod.a);
  const kb = kandidati.find((k) => idKandidata(k) === vhod.b);
  if (!ka || !kb) throw new Error("Izbrani možgani niso med vašimi ključi.");
  // Samo moje naprave: odloci se PRED prvim klicem, da ne gre ven niti ena polovica primerjave.
  for (const k of [ka, kb]) {
    const zavrnitev = await zavrnitevMojihNaprav({ provider: k.provider, naslov: k.naslov }, false, root);
    if (zavrnitev) throw new Error(zavrnitev);
  }
  const klic = (k: typeof ka) =>
    (odv.klic ?? callProvider)({
      ...k,
      text: vprasanje,
      vsebinaKlica: false,
      // slepi pregled 86 (1, 2): primerja se natanko izbrani model neposredno pri ponudniku - brez samodejne zamenjave modela
      // (ki bi novega tudi shranila) in brez shranjenega prehoda OmniRoute
      brezZamenjave: true,
      prehod: { vklop: false, naslov: "", klici: false, kljuc: "" },
      timeoutMs: ROK_KLICA_MS,
      zgornjiRokMs: Math.min(ROK_KLICA_MS, PROVIDER_TIMEOUT_PRIPONKE_MS),
      // kot glavni pogovor asistentke (asistent-pogovor.server.ts); privzetek callProvider je 32 zetonov (odrezan odgovor)
      maxTokens: NAJVEC_ZETONOV,
      najvecZnakov: NAJVEC_ZNAKOV_ODGOVORA,
    });
  const [ra, rb] = await Promise.all([klic(ka), klic(kb)]);
  const ma = { id: idKandidata(ka), oznaka: oznakaMozgana(ka.provider, ka.model) };
  const mb = { id: idKandidata(kb), oznaka: oznakaMozgana(kb.provider, kb.model) };
  const besedilo = (r: typeof ra, m: Mozgan): string => {
    if (!r.ok) throw new Error(`Primerjava ni uspela: ${m.oznaka} ni odgovoril (${r.sporocilo}).`);
    if (r.povratek) throw new Error(`Primerjava ni uspela: namesto ${m.oznaka} je odgovoril drug model (${r.povratek}).`);
    if (!r.text.trim()) throw new Error(`Primerjava ni uspela: ${m.oznaka} je vrnil prazen odgovor.`);
    return r.text.trim();
  };
  const ta = besedilo(ra, ma);
  const tb = besedilo(rb, mb);
  const zamenjaj = (odv.nakljucno ?? (() => randomInt(2)))() === 1;
  const [prvi, drugi] = zamenjaj ? [mb, ma] : [ma, mb];
  const [t1, t2] = zamenjaj ? [tb, ta] : [ta, tb];
  const zdaj = Date.now();
  pocistiStare(zdaj);
  const id = randomUUID();
  odprte.set(id, { prvi, drugi, cas: zdaj });
  return { id, odgovori: [t1, t2] };
}

/** Glas lastnika: razkrije, kdo je bil kdo, in pristeje izid. Primerjava velja za en glas. */
export async function glasujPrimerjavo(
  vhod: { id?: unknown; glas?: unknown },
  token: string | null,
  dir?: string,
): Promise<{ prvi: string; drugi: string; izidi: StanjePrimerjave["izidi"] }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (vhod.glas !== "1" && vhod.glas !== "2" && vhod.glas !== "enako") throw new Error("Neveljaven glas.");
  if (!(await jePrimerjavaVklopljena(root))) throw new Error("Slepa primerjava je izklopljena (Nastavitve → Možgani).");
  const o = typeof vhod.id === "string" ? odprte.get(vhod.id) : undefined;
  if (!o || Date.now() - o.cas > ROK_MS) throw new Error("Te primerjave ni več (potekla ali že ocenjena). Začnite novo.");
  odprte.delete(vhod.id as string);
  // branje in zapis tabele v vrsti: socasna glasova ne izgubita drug drugega
  const zapis = (vrsteGlasov.get(root) ?? Promise.resolve()).then(() => pristejGlas(root, o, vhod.glas as "1" | "2" | "enako"));
  vrsteGlasov.set(root, zapis.catch(() => undefined));
  await zapis;
  return { prvi: o.prvi.oznaka, drugi: o.drugi.oznaka, izidi: (await stanjePrimerjave(token, root)).izidi };
}

const vrsteGlasov = new Map<string, Promise<unknown>>();

async function pristejGlas(root: string, o: { prvi: Mozgan; drugi: Mozgan }, glas: "1" | "2" | "enako"): Promise<void> {
  const z = await preberi(root);
  const izidi = veljavniIzidi(z);
  const pristej = (m: Mozgan, polje: keyof Izid) => {
    const v = (izidi[m.id] ??= { zmage: 0, porazi: 0, izenaceno: 0 });
    v[polje] += 1;
  };
  if (glas === "enako") {
    pristej(o.prvi, "izenaceno");
    pristej(o.drugi, "izenaceno");
  } else {
    const [zmag, por] = glas === "1" ? [o.prvi, o.drugi] : [o.drugi, o.prvi];
    pristej(zmag, "zmage");
    pristej(por, "porazi");
  }
  await writeJson(root, DATOTEKA_PRIMERJAVE, { ...z, izidi });
}
