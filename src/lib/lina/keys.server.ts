import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { chmod, link, lstat, mkdir, open, readFile, unlink, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { obnoviOsvezevanjePoMenjavi, pozabiZeton } from "./adc.server.ts";
import { requireOwner } from "./auth.server.ts";
import { callProvider, gcpLocation, gcpProject, hideSecret, PRAZEN_ODGOVOR, razlogVzroka, type RezultatPonudnika } from "./providers.ts";
import { PONUDNIKI_KLJUCEV, razberiVertex, sestaviVertex, type PonudnikKljuca, type PrijavaVertex, type Sloti } from "./kljuci-mozganov.ts";
import { zabeleziZdravjePrijave } from "./google-prijava-stanje.ts";
import { normirajNaslov } from "./lastni-streznik.ts";
import { OMNIROUTE_NE_TECE, OMNIROUTE_PRIVZETI_NASLOV, veljavenNaslovOmniroute } from "./omniroute.ts";
import { imaPosixDovoljenja } from "./platforma.server.ts";
import { readJsonFile, resolveDataDir, writeJson, zasedenoIme } from "./store.server.ts";
import {
  BREZPLACNI_SAMO_ASISTENTKA,
  DEFAULT_BRAIN_MODELS,
  jeBrezplacenModel,
  jeTocnoBrezplacen,
  naslednikUmaknjenegaClaude,
  PRIVZETI_BREZPLACNI,
  type BrainProvider,
  type BrainPublic,
  type ShranjenPonudnik,
  IME_PONUDNIKA,
} from "./types.ts";

const PROVIDERS = new Set<BrainProvider>(["gemini", "openai", "claude", "grok", "vertex", "openrouter", "omniroute", "nvidia", "custom"]);

type KeyFile = {
  provider: BrainProvider;
  model: string;
  iv?: string;
  tag?: string;
  ciphertext?: string;
  project?: string;
  location?: string;
  /** Naslov prehoda (»omniroute«) ali lokalnega strežnika za klice (»custom«, NALOGA-77: vezava izbire na naslov). */
  naslov?: string;
  /** OmniRoute je za klice izbran IZRECNO (AGENTS.md »OmniRoute kot ponudnik mozganov«); brez tega klici nimajo mozganov. */
  klici?: boolean;
  /** NALOGA-77: mozgani za klice pred izbiro lokalnih (custom); obnovijo se ob odstranitvi lokalnih (sifra ostane sifrirana). */
  prej?: KeyFile;
};

function isProvider(value: string): value is BrainProvider {
  return PROVIDERS.has(value as BrainProvider);
}

/**
 * M4 (slepi pregled mozganov): branje-sprememba-zapis kljuci.json in ponudniki.json v tem procesu zaporedno, da zamenjava modela
 * med klicem ne prepise hkratnega lastnikovega shranjevanja (in obratno). Omrezni preizkusi so zunaj zaporedja.
 * shortcut: samo en proces (streznik Line); ce bi datoteki pisal se drug proces, potrebna zaklepna datoteka.
 */
const zaporedja = new Map<string, Promise<unknown>>();
function zaporedno<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const izid = (zaporedja.get(root) ?? Promise.resolve()).then(delo, delo);
  const rep = izid.catch(() => undefined);
  zaporedja.set(root, rep);
  void rep.then(() => {
    if (zaporedja.get(root) === rep) zaporedja.delete(root);
  });
  return izid;
}

/**
 * Pravice 0600 na sifriranih datotekah (kljuci.json, ponudniki.json). Naloga 14 N1: ista preverba platforme kot preberiKljuc
 * (imaPosixDovoljenja iz platforma.server.ts); FS brez pravic (EPERM, ENOTSUP, EROFS) ni trda napaka - vsebina ostane sifrirana.
 */
async function lock(file: string): Promise<void> {
  if (!imaPosixDovoljenja()) return;
  await chmod(file, 0o600).catch((e: NodeJS.ErrnoException) => {
    if (!["EPERM", "ENOTSUP", "EOPNOTSUPP", "EROFS"].includes(e.code ?? "")) throw e;
  });
}

async function zapisiKljuc(file: string, key: Buffer, flags: "w" | "wx"): Promise<void> {
  const handle = await open(file, flags, 0o600);
  try {
    await handle.writeFile(key);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Naloga 14 N1: popravek pravic na odprtem rocaju (fchmod, brez TOCTOU). Zamenljivo samo v preizkusu (FS brez pravic brez root ni mogoc). */
export const praviceKljuca = { popravi: (h: FileHandle): Promise<void> => h.chmod(0o600) };

/** Mape podatkov, kjer .kljuc po popravku ostane berljiv drugim (FS brez POSIX pravic): Lina deluje, vmesnik opozori. */
const brezPravic = new Set<string>();

/** Naloga 14 N1: ali je bil .kljuc v tej mapi ob zadnjem branju berljiv drugim, ker datotecni sistem pravic ne podpira. */
export function kljucBrezPravic(dir?: string): boolean {
  return brezPravic.has(resolveDataDir(dir));
}

/**
 * Naloga 12 #1: .kljuc se prebere samo, ce je prava datoteka (O_NOFOLLOW: simbolna povezava se ne odpre) in na POSIX last procesa;
 * sicer napaka z opozorilom. Napaka ni ENOENT, zato masterKey kljuca NE ustvari znova (izguba vseh sifriranih kljucev API).
 * Naloga 14 N1 (edina preverba pravic, tudi po zapisu): pravice skupine/drugih na lastnem kljucu se popravijo na rocaju na 0600; ce
 * ostanejo (NTFS, exFAT, vfat, drvfs: fchmod brez ucinka ali EPERM), se kljuc uporabi in mapa dobi opozorilo v vmesniku - nikoli trda
 * napaka, ki Lini vzame mozgane. Windows: samo simbolna povezava (uid in mode tam nista meja). Meja: TOCTOU med preverbo mape in
 * odprtjem ni pokrit; kdor sme pisati v mapo podatkov kot isti uporabnik, je zunaj tega modela.
 */
async function preberiKljuc(file: string): Promise<Buffer> {
  const nevaren = (zakaj: string) => {
    const e = new Error(`Datoteka .kljuc v mapi podatkov ni varna (${zakaj}), zato je Lina ne uporabi. .kljuc mora biti navadna datoteka uporabnika, ki poganja Lino, s pravicami 600 (samo lastnik).`);
    console.error(`lina: ${e.message}`);
    return e;
  };
  const posix = imaPosixDovoljenja();
  if (!posix && (await lstat(file)).isSymbolicLink()) throw nevaren("simbolna povezava");
  const h = await open(file, constants.O_RDONLY | (posix ? constants.O_NOFOLLOW : 0)).catch((e: NodeJS.ErrnoException) => {
    throw e.code === "ELOOP" ? nevaren("simbolna povezava") : e;
  });
  try {
    const st = await h.stat();
    if (!st.isFile()) throw nevaren("ni navadna datoteka");
    if (posix && typeof process.getuid === "function" && st.uid !== process.getuid()) throw nevaren("drug lastnik");
    if (posix) {
      const mapa = path.dirname(file);
      let odprto = (st.mode & 0o077) !== 0;
      if (odprto) {
        await praviceKljuca.popravi(h).catch(() => undefined);
        odprto = ((await h.stat()).mode & 0o077) !== 0;
      }
      if (odprto && !brezPravic.has(mapa)) console.error("lina: .kljuc je berljiv drugim, datotecni sistem mape podatkov pravic ne podpira; premaknite mapo podatkov.");
      if (odprto) brezPravic.add(mapa);
      else brezPravic.delete(mapa);
    }
    return await h.readFile();
  } finally {
    await h.close();
  }
}

/** Ustvarjanje kljuca v teku po poti: hkratni klici v istem procesu dobijo isti kljuc. */
const kljuciVTeku = new Map<string, Promise<Buffer>>();

/**
 * Nov kljuc atomarno (NAP10, 22. 11. 2026: preizkus 20 hkratnih sifriranj je padel, ker je vsak klic prepisal .kljuc z drugim
 * kljucem in prej sifrirane skrivnosti so bile izgubljene). Kljuc se zapise v zacasno datoteko in poveze z link(), ki ne prepise:
 * drugi proces, ki izgubi tekmo, prebere zmagovalni kljuc. Pokvarjen obstojec kljuc (ne 32 bajtov) se prepise kot prej.
 */
async function ustvariKljuc(file: string): Promise<Buffer> {
  // naloga 12 #4: nov kljuc v tej mapi - izpeljani podkljuci celovitosti ne veljajo vec
  for (const k of celovitost.keys()) if (k.startsWith(`${path.dirname(file)}\0`)) celovitost.delete(k);
  const key = randomBytes(32);
  const zacasna = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.nov`;
  await zapisiKljuc(zacasna, key, "wx");
  try {
    await link(zacasna, file);
  } catch (error) {
    if (!(await zasedenoIme((error as NodeJS.ErrnoException).code, file))) throw error; // NALOGA-106: na Windows tudi EPERM, ce ime obstaja ali je v brisanju (NALOGA-97 a4)
  } finally {
    await unlink(zacasna).catch(() => undefined);
  }
  const koncni = await preberiKljuc(file);
  if (koncni.length === 32) return koncni;
  await zapisiKljuc(file, key, "w");
  await preberiKljuc(file); // pravice prepisane datoteke: ista preverba in popravek kot ob branju (naloga 14 N1)
  return key;
}

/** Naključen ključ za šifriranje, samo na disku, pravice 0600. */
async function masterKey(dir: string): Promise<Buffer> {
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, ".kljuc");
  try {
    const existing = await preberiKljuc(file);
    if (existing.length === 32) return existing;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  let vTeku = kljuciVTeku.get(file);
  if (!vTeku) {
    vTeku = ustvariKljuc(file).finally(() => kljuciVTeku.delete(file));
    kljuciVTeku.set(file, vTeku);
  }
  return vTeku;
}

/** Naloga 12 #4: podkljuci celovitosti po mapi in namenu (en izracun; zavrnitev se ne shrani). Pozabi jih ustvariKljuc za svojo mapo. */
const celovitost = new Map<string, Promise<Buffer>>();

/**
 * Naloga 11 N1: podkljuc za celovitost podatkov na disku (HMAC), izpeljan iz glavnega kljuca po namenu (glavni se ne uporabi neposredno).
 * Naloga 12 #4: v pomnilniku po prvem branju - seznam nalog ga sicer bere za vsako stanje (branje .kljuc, chmod).
 */
export function kljucCelovitosti(namen: string, dir?: string): Promise<Buffer> {
  const root = resolveDataDir(dir);
  const k = `${root}\0${namen}`;
  let p = celovitost.get(k);
  if (!p) {
    p = masterKey(root).then((glavni) => createHmac("sha256", glavni).update(`lina-celovitost:${namen}`).digest());
    celovitost.set(k, p);
    p.catch(() => { if (celovitost.get(k) === p) celovitost.delete(k); });
  }
  return p;
}

function encrypt(secret: string, key: Buffer, aad?: string): Pick<KeyFile, "iv" | "tag" | "ciphertext"> {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  if (aad !== undefined) cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

function decrypt(file: KeyFile, key: Buffer, aad?: string): string | null {
  if (!file.iv || !file.tag || !file.ciphertext) return null;
  try {
    // Suricode L8: samo polna 16-bajtna oznaka; brez authTagLength Node sprejme tudi skrajsano (4 bajte), ki jo je lazje ponarediti.
    const tag = Buffer.from(file.tag, "base64");
    if (tag.length !== 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(file.iv, "base64"), { authTagLength: 16 });
    if (aad !== undefined) decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([
      decipher.update(Buffer.from(file.ciphertext, "base64")),
      decipher.final(),
    ]);
    return plain.toString("utf8");
  } catch {
    return null;
  }
}

/** Splosno sifriranje skrivnosti z isto glavno kljuco (Twilio API kljuc ipd.): samo na disku, pravice 0600. */
export async function sifrirajSkrivnost(secret: string, dir?: string, aad?: string): Promise<{ iv: string; tag: string; ciphertext: string }> {
  const root = resolveDataDir(dir);
  const sifra = encrypt(secret, await masterKey(root), aad);
  return { iv: sifra.iv ?? "", tag: sifra.tag ?? "", ciphertext: sifra.ciphertext ?? "" };
}

export async function odsifrirajSkrivnost(
  sifra: { iv?: string; tag?: string; ciphertext?: string },
  dir?: string,
  aad?: string,
): Promise<string | null> {
  const root = resolveDataDir(dir);
  return decrypt({ provider: "gemini", model: "", ...sifra }, await masterKey(root), aad);
}

function hint(secret: string | null): string | null {
  if (!secret) return null;
  return secret.slice(-4);
}

async function readFileState(dir: string): Promise<KeyFile | null> {
  return readJsonFile<KeyFile>(dir, "kljuci.json");
}

// ---- Vec ponudnikov hkrati (ponudniki.json) ---------------------------------------------------------------
// Vsak ponudnik ima svoj sifriran kljuc (ista glavna kljuc in sifra kot kljuci.json) in seznam modelov. kljuci.json ostane
// »aktivni ponudnik za klice«; izbira modela za pogovor z asistentko je locena (pogovor) in ne vpliva na klice.

type PonudnikZapis = {
  model: string;
  modeli?: string[];
  iv?: string;
  tag?: string;
  ciphertext?: string;
  project?: string;
  location?: string;
  /** Naslov lastnega streznika (»custom«) ali prehoda OmniRoute (»omniroute«). */
  naslov?: string;
  /** Kljuc za asistentko (lastnik 24. 11. 2026, C1): samo v ponudniki.json, klici ga nikoli ne dobijo (ne prek saveBrain). */
  samoAsistentka?: boolean;
};

type PonudnikiFile = {
  ponudniki?: Partial<Record<BrainProvider, PonudnikZapis>>;
  pogovor?: { provider: BrainProvider; model: string } | null;
  /** B1: stikalo »brezplacni modeli (samo asistentka)«, privzeto izklopljeno. NIKOLI v kljuci.json. */
  brezplacniModeli?: boolean;
  /**
   * Zadnja samodejna zamenjava modela (ena vrstica za lastnika).
   * shortcut: izgine ob naslednjem zapisu ponudnikov (ne podajo ga), ce bi lastnik zelel zgodovino zamenjav - dnevnik.
   */
  zamenjavaModela?: string;
};

const PONUDNIKI_DATOTEKA = "ponudniki.json";
const NAJVEC_MODELOV = 12;
const VELJAVEN_MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,79}$/;
const RED_PONUDNIKOV: BrainProvider[] = ["gemini", "vertex", "openai", "claude", "grok", "openrouter", "omniroute", "nvidia", "custom"];

function skrivnostZapisa(provider: BrainProvider, zapis: PonudnikZapis, kljuc: Buffer): string | null {
  return decrypt({ provider, model: zapis.model, iv: zapis.iv, tag: zapis.tag, ciphertext: zapis.ciphertext }, kljuc);
}

function modeliZapisa(provider: BrainProvider, zapis: PonudnikZapis): string[] {
  const seznam = zapis.modeli && zapis.modeli.length > 0 ? zapis.modeli : [zapis.model || DEFAULT_BRAIN_MODELS[provider]];
  return [...new Set(seznam)];
}

/** Starejsa namestitev ima samo kljuci.json: aktivni ponudnik velja, dokler ga ni v novi shrambi. */
async function preberiPonudnike(root: string): Promise<{
  ponudniki: Partial<Record<BrainProvider, PonudnikZapis>>;
  pogovor: { provider: BrainProvider; model: string } | null;
  brezplacniModeli: boolean;
  zamenjavaModela?: string;
}> {
  const datoteka = (await readJsonFile<PonudnikiFile>(root, PONUDNIKI_DATOTEKA).catch(() => null)) ?? {};
  const ponudniki = { ...(datoteka.ponudniki ?? {}) };
  const aktivni = await readFileState(root);
  if (aktivni && isProvider(aktivni.provider) && aktivni.provider !== "custom" && !ponudniki[aktivni.provider]) {
    const { provider: _ponudnik, ...zapis } = aktivni;
    ponudniki[aktivni.provider] = zapis;
  }
  const p = datoteka.pogovor;
  const pogovor = p && isProvider(String(p.provider)) && typeof p.model === "string" ? { provider: p.provider, model: p.model } : null;
  const zamenjava = typeof datoteka.zamenjavaModela === "string" ? { zamenjavaModela: datoteka.zamenjavaModela.slice(0, 300) } : {};
  return { ponudniki, pogovor, brezplacniModeli: datoteka.brezplacniModeli === true, ...zamenjava };
}

async function zapisiPonudnike(root: string, datoteka: PonudnikiFile): Promise<void> {
  // naloga 87 (R3-2): klicatelji so stanje prebrali s preberiPonudnike, ki neberljivo datoteko vidi kot prazno; prepis bi izbrisal
  // sifrirane kljuce vseh drugih ponudnikov. Obstojeca datoteka mora biti berljiv JSON, sicer zapis zavrnemo in datoteka ostane.
  await readJsonFile<PonudnikiFile>(root, PONUDNIKI_DATOTEKA).catch(() => {
    throw new Error("Datoteke ponudniki.json ni mogoce prebrati; Lina je ne prepise (kljuci drugih ponudnikov bi se izgubili).");
  });
  // Klicatelji sestavijo samo {ponudniki, pogovor}: stikalo brezplacnih modelov se ohrani z diska, ce ga ne podajo izrecno.
  const brezplacniModeli = datoteka.brezplacniModeli ?? (await preberiPonudnike(root)).brezplacniModeli;
  await writeJson(root, PONUDNIKI_DATOTEKA, { ...datoteka, brezplacniModeli });
  await lock(path.join(root, PONUDNIKI_DATOTEKA));
}

/** Shrani (ali posodobi) ponudnika; model gre na zacetek seznama modelov (najvec 12, brez dvojnikov). */
async function vpisiPonudnika(root: string, provider: BrainProvider, zapis: PonudnikZapis): Promise<void> {
  const trenutno = await preberiPonudnike(root);
  const prej = trenutno.ponudniki[provider];
  const modeli = [zapis.model, ...(zapis.modeli ?? []), ...(prej ? modeliZapisa(provider, prej) : [])].filter((m) => VELJAVEN_MODEL.test(m));
  const edinstveni = [...new Set(modeli)].slice(0, NAJVEC_MODELOV);
  await zapisiPonudnike(root, {
    ponudniki: { ...trenutno.ponudniki, [provider]: { ...zapis, modeli: edinstveni } },
    pogovor: trenutno.pogovor,
  });
}

/** Javni pogled: samo ponudniki z uporabnim kljucem (ali projektom Vertex); ključ ostane zunaj, vidni so zadnji stirje znaki. */
async function pogledPonudnikov(root: string): Promise<{
  shranjeni: ShranjenPonudnik[];
  pogovor: { provider: BrainProvider; model: string } | null;
  brezplacniModeli: boolean;
  zamenjavaModela?: string;
}> {
  const { ponudniki, pogovor, brezplacniModeli, zamenjavaModela } = await preberiPonudnike(root);
  const kljuc = await masterKey(root);
  const shranjeni: ShranjenPonudnik[] = [];
  for (const provider of RED_PONUDNIKOV) {
    const zapis = ponudniki[provider];
    if (!zapis) continue;
    const modeli = modeliZapisa(provider, zapis);
    const model = zapis.model || DEFAULT_BRAIN_MODELS[provider];
    if (provider === "custom") {
      // Kljuc je neobvezen; ponudnik je viden samo z veljavnim naslovom.
      const n = normirajNaslov(zapis.naslov);
      if (n.ok) shranjeni.push({ provider, namig: hint(skrivnostZapisa(provider, zapis, kljuc)), model, modeli, naslov: n.naslov });
      continue;
    }
    if (provider === "omniroute") {
      const naslov = veljavenNaslovOmniroute(zapis.naslov);
      const skrivnost = skrivnostZapisa(provider, zapis, kljuc);
      if (naslov && skrivnost) shranjeni.push({ provider, namig: hint(skrivnost), model, modeli, naslov, ...(zapis.samoAsistentka ? { samoAsistentka: true } : {}) });
      continue;
    }
    if (provider === "vertex") {
      // prikaz kaze projekt, ki ga klici res uporabijo (ob prejeti prijavi projekt zapisa)
      if (zapis.project) shranjeni.push({ provider, namig: null, model, modeli, projekt: (await prejetaPrijavaVertex(root).catch(() => null))?.projekt ?? zapis.project });
      continue;
    }
    const skrivnost = skrivnostZapisa(provider, zapis, kljuc);
    if (skrivnost) shranjeni.push({ provider, namig: hint(skrivnost), model, modeli, ...(zapis.samoAsistentka ? { samoAsistentka: true } : {}) });
  }
  const veljavna = pogovor && shranjeni.some((p) => p.provider === pogovor.provider && p.modeli.includes(pogovor.model)) ? pogovor : null;
  return { shranjeni, pogovor: veljavna, brezplacniModeli, ...(zamenjavaModela ? { zamenjavaModela } : {}) };
}

/**
 * Lastnik 24. 11. 2026: model, ki ga ponudnik ne pozna vec, Lina med delovanjem zamenja z delujocim ISTEGA ponudnika in ga shrani.
 * Zamenja samo zapise, ki se uporabljajo model »staro« (klici v kljuci.json, ponudnik in izbira asistentke v ponudniki.json).
 * Brezplacen model nikoli v kljuci.json (B3). Klicatelj je strezniski del (callProvider), zato brez preverbe lastnika.
 */
/** Ali je model shranjen za klice, kot model ponudnika ali kot izbira asistentke (samo take Lina sama zamenja). */
export async function jeShranjenModel(provider: BrainProvider, model: string, dir?: string): Promise<boolean> {
  const root = resolveDataDir(dir);
  const saved = await readFileState(root);
  if (saved && saved.provider === provider && (saved.model || DEFAULT_BRAIN_MODELS[provider]) === model) return true;
  const t = await preberiPonudnike(root);
  const z = t.ponudniki[provider];
  if (z && (z.model || DEFAULT_BRAIN_MODELS[provider]) === model) return true;
  return t.pogovor?.provider === provider && t.pogovor.model === model;
}

export async function zamenjajModel(
  provider: BrainProvider,
  staro: string,
  novo: string,
  obvestilo: string,
  dir?: string,
  /**
   * Slepi pregled M2/M3: zaKlice false = zamenjava iz pogovora z asistentko; kljuc = kljuc racuna, s katerim je zamenjava izbrana.
   * Mozgani za klice (kljuci.json) se zamenjajo samo za isti racun (isti kljuc) in nikoli iz asistentke pri OmniRoute.
   */
  o: { zaKlice?: boolean; kljuc?: string } = {},
): Promise<boolean> {
  if (provider === "custom" || !VELJAVEN_MODEL.test(novo) || staro === novo) return false;
  const root = resolveDataDir(dir);
  return zaporedno(root, () => zamenjajModelZdaj(root, provider, staro, novo, obvestilo, o));
}

async function zamenjajModelZdaj(
  root: string,
  provider: BrainProvider,
  staro: string,
  novo: string,
  obvestilo: string,
  o: { zaKlice?: boolean; kljuc?: string },
): Promise<boolean> {
  const saved = await readFileState(root);
  let spremenjeno = false;
  const vlogaDovoli = o.zaKlice !== false || provider !== "omniroute";
  const istiRacun = o.kljuc === undefined || !saved?.ciphertext || decrypt(saved, await masterKey(root)) === o.kljuc;
  if (vlogaDovoli && istiRacun && saved && saved.provider === provider && (saved.model || DEFAULT_BRAIN_MODELS[provider]) === staro && !jeBrezplacenModel(novo)) {
    await writeJson(root, "kljuci.json", { ...saved, model: novo });
    await lock(path.join(root, "kljuci.json"));
    spremenjeno = true;
  }
  const t = await preberiPonudnike(root);
  const zapis = t.ponudniki[provider];
  const pogovorStar = t.pogovor?.provider === provider && t.pogovor.model === staro;
  let ponudniki = t.ponudniki;
  if (zapis && ((zapis.model || DEFAULT_BRAIN_MODELS[provider]) === staro || pogovorStar)) {
    const prej = modeliZapisa(provider, zapis);
    const modeli = (prej.includes(staro) ? prej.map((m) => (m === staro ? novo : m)) : [novo, ...prej]).filter((m) => VELJAVEN_MODEL.test(m));
    const model = (zapis.model || DEFAULT_BRAIN_MODELS[provider]) === staro ? novo : zapis.model;
    ponudniki = { ...ponudniki, [provider]: { ...zapis, model, modeli: [...new Set(modeli)].slice(0, NAJVEC_MODELOV) } };
    spremenjeno = true;
  }
  const pogovor = pogovorStar ? { provider, model: novo } : t.pogovor;
  // Obvestilo samo, ce je bil res zamenjan shranjen zapis.
  if (spremenjeno || pogovorStar) await zapisiPonudnike(root, { ponudniki, pogovor, zamenjavaModela: obvestilo.slice(0, 300) });
  return spremenjeno || pogovorStar;
}

/**
 * Ob zagonu (naloga 29): shranjen model Claude, ki ga je Anthropic ze umaknil, se brez omrezja preslika na naslednika iz
 * UMAKNJENI_MODELI_CLAUDE (klici, ponudnik, izbira asistentke) in lastnik dobi eno vrstico (zamenjavaModela). Vrne zamenjane.
 */
export async function preslikajUmaknjeneModele(dir?: string, danes = new Date().toISOString().slice(0, 10)): Promise<string[]> {
  const root = resolveDataDir(dir);
  // N3: pokvarjen ponudniki.json bi preberiPonudnike prebral kot prazen in zamenjava bi ga prepisala brez drugih kljucev
  const surovo = await readJsonFile<unknown>(root, PONUDNIKI_DATOTEKA).then(
    (v) => v,
    () => false as const,
  );
  const jePredmet = (v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (surovo === false || (surovo !== null && (!jePredmet(surovo) || ((surovo as PonudnikiFile).ponudniki !== undefined && !jePredmet((surovo as PonudnikiFile).ponudniki))))) {
    return [];
  }
  const saved = await readFileState(root);
  const t = await preberiPonudnike(root);
  const shranjeni = [
    saved?.provider === "claude" ? saved.model || DEFAULT_BRAIN_MODELS.claude : "",
    t.ponudniki.claude ? t.ponudniki.claude.model || DEFAULT_BRAIN_MODELS.claude : "",
    t.pogovor?.provider === "claude" ? t.pogovor.model : "",
  ];
  const pari = [...new Set(shranjeni.filter(Boolean))].flatMap((staro) => {
    const novo = naslednikUmaknjenegaClaude(staro, danes);
    return novo ? [[staro, novo] as const] : [];
  });
  // N4: eno obvestilo za vse zamenjave (vsak zapis zamenjave prepise prejsnjega)
  const obvestilo = `Anthropic umika ali je umaknil model ${pari.map(([s, n]) => `${s} (zdaj ${n})`).join(", ")}; Lina uporablja naslednika.`;
  const zamenjani: string[] = [];
  for (const [staro, novo] of pari) if (await zamenjajModel("claude", staro, novo, obvestilo, root)) zamenjani.push(staro);
  return zamenjani;
}

/** Preverba z 8 zetoni: prazna OVOJNICA s 200 (model je porabil zetone za razmislek) pomeni, da kljuc in model delata (N1); {error} in drug JSON ne. */
function prazenJeOdziv(r: RezultatPonudnika): RezultatPonudnika {
  return !r.ok && r.sporocilo === PRAZEN_ODGOVOR ? { ok: true, text: "" } : r;
}

/** Samo kljuc, ki ga je lastnik shranil. Kljuc iz okolja se ne uporabi. */
export async function kljucLastnika(
  dir?: string,
): Promise<{ provider: BrainProvider; model: string; key: string } | null> {
  const root = resolveDataDir(dir);
  const saved = await readFileState(root);
  if (!saved || !isProvider(saved.provider) || saved.provider === "vertex" || saved.provider === "custom") return null;
  if (saved.provider === "omniroute" && saved.klici !== true) return null;
  const key = decrypt(saved, await masterKey(root));
  if (!key) return null;
  return { provider: saved.provider, model: saved.model || DEFAULT_BRAIN_MODELS[saved.provider], key };
}

export function emptyBrain(): BrainPublic {
  return { provider: null, model: "", nastavljen: false, namig: null, projekt: null, lokacija: null };
}

/** Zaslon kaze placljivi privzeti model, ce je v zapisu shranjen brezplacni (klici ga ne uporabljajo). */
function modelZaZaslon(provider: BrainProvider, model: string | undefined): string {
  const izbran = model || DEFAULT_BRAIN_MODELS[provider];
  return jeBrezplacenModel(izbran) ? DEFAULT_BRAIN_MODELS[provider] : izbran;
}

function publicVertex(saved: KeyFile): BrainPublic {
  return {
    provider: "vertex",
    model: modelZaZaslon("vertex", saved.model),
    nastavljen: Boolean(saved.project),
    namig: null,
    projekt: saved.project ?? null,
    lokacija: saved.location || "global",
  };
}

/** Javni pogled: ponudnik, model in zadnji štirje znaki. Cel ključ in žeton ostaneta zunaj brskalnika. */
export async function readBrain(token: string | null, dir?: string): Promise<BrainPublic> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return { ...(await readBrainOsnova(root)), ...(await pogledPonudnikov(root)) };
}

async function readBrainOsnova(root: string): Promise<BrainPublic> {
  const saved = await readFileState(root);
  if (saved?.provider === "custom") {
    const lokalni = await lokalniZaKlice(root, { naslov: saved.naslov });
    return lokalni ? { provider: "custom", model: lokalni.model, nastavljen: true, namig: null, projekt: null, lokacija: null } : emptyBrain();
  }
  if (!saved || !isProvider(saved.provider)) return emptyBrain();
  if (saved.provider === "omniroute" && saved.klici !== true) return emptyBrain();
  if (saved.provider === "vertex") return publicVertex({ ...saved, project: (await prejetaPrijavaVertex(root).catch(() => null))?.projekt ?? saved.project });
  const secret = decrypt(saved, await masterKey(root));
  return {
    provider: saved.provider,
    model: modelZaZaslon(saved.provider, saved.model),
    nastavljen: Boolean(secret),
    namig: hint(secret),
    projekt: null,
    lokacija: null,
  };
}

function parseProvider(value: unknown): BrainProvider {
  if (typeof value !== "string" || !isProvider(value)) throw new Error("Izberite ponudnika.");
  return value;
}

/**
 * Samodejna izbira ob shranjevanju (lastnik 24. 11. 2026). Odlocitev: kljuc, ki ga ponudnik zavrne (kljuc, dobroimetje, omejitev,
 * noben model), se NE shrani - prejsnja delujoca nastavitev klicev ostane, uporabnik vidi pravi vzrok. Ce ponudnik ni dosegljiv
 * (omrezje), se shrani privzeti model z opozorilom; med delovanjem ga Lina po potrebi zamenja sama (callProvider).
 */
async function samodejniModel(o: { provider: BrainProvider; key: string; project?: string; location?: string; naslov?: string }): Promise<{ model: string; sporocilo: string } | null> {
  const { izberiDelujocModel } = await import("./samodejni-model.server.ts");
  const izid = await izberiDelujocModel({ ...o, zaKlice: true });
  if (izid.ok) return { model: izid.model, sporocilo: `Lina je izbrala model ${izid.model} (preizkusni klic je uspel).` };
  if (izid.vzrok) throw new Error(izid.sporocilo);
  return { model: DEFAULT_BRAIN_MODELS[o.provider], sporocilo: `Modela ni bilo mogoče preveriti (${izid.sporocilo.slice(0, 120)}); shranjen je privzeti ${DEFAULT_BRAIN_MODELS[o.provider]}.` };
}

export async function saveBrain(
  input: { provider?: unknown; model?: unknown; key?: unknown; project?: unknown; location?: unknown; samodejno?: unknown; naslov?: unknown; zaKlice?: unknown },
  token: string | null,
  dir?: string,
): Promise<BrainPublic> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  // Menjava mozganov ali projekta: zeton prejsnjega racuna ne sme veljati se do izteka (pregled G2, S3).
  pozabiZeton();
  obnoviOsvezevanjePoMenjavi(root);
  const provider = parseProvider(input.provider);
  // Lastnik 21. 11. 2026: lasten streznik je samo za pogovor; kljuci.json (mozgani za klice) ga ne sme vsebovati.
  if (provider === "custom") throw new Error("Lasten strežnik se nastavi v svojem razdelku (samo za pogovor).");
  // Lastnik 1. 1. 2027: NVIDIA je legitimen ponudnik možganov za klice (častna odgovornost); glas (TTS) je odvisen od Google prijave, ne od možganov.
  const rocni = typeof input.model === "string" && input.model.trim() ? input.model.trim().slice(0, 80) : "";
  // Samodejno samo, ce uporabnik modela ni vpisal sam (Napredno); saveBrain brez zastavice ostane brez omrezja.
  const samodejno = input.samodejno === true && !rocni;
  let model = rocni || DEFAULT_BRAIN_MODELS[provider];
  // B3 (lastnik 24. 11. 2026): kljuci.json doloca mozgane za KLICE; brezplacen model (lahko uci na pozivih) tja ne sme.
  if (jeBrezplacenModel(model)) throw new Error(BREZPLACNI_SAMO_ASISTENTKA);
  let sporociloModela: string | undefined;
  if (provider === "omniroute") return shraniOmniroute(root, { ...input, model: rocni, samodejno });
  if (provider === "vertex") {
    const project = gcpProject(input.project);
    if (!project) throw new Error("Vpišite ID projekta Google Cloud.");
    const location = gcpLocation(input.location);
    // Vertex: samodejne izbire ob shranjevanju NI (prijava Google shrani projekt tudi, ce API se ni vklopljen); med delovanjem velja zamenjava.
    const next: KeyFile = { provider, model, project, location };
    await zaporedno(root, async () => {
      await writeJson(root, "kljuci.json", next);
      await lock(path.join(root, "kljuci.json"));
      await vpisiPonudnika(root, provider, { model, project, location });
    });
    // Se enkrat po zapisu: trajna prijava velja za en projekt, zeton, pridobljen med shranjevanjem, pa je lahko se od prejsnjega.
    pozabiZeton();
    return { ...publicVertex(next), ...(await pogledPonudnikov(root)), ...(sporociloModela ? { sporociloModela } : {}) };
  }
  // Kljuc velja samo za ponudnika, ki mu pripada: stari kljuc drugega ponudnika se NE prenese (xAI kljuc ne sme k OpenAI).
  // Kljuc za asistentko (samoAsistentka) se za klice NIKOLI ne podeduje iz praznega polja: velja kljuc klicev iz kljuci.json.
  const prejsnji = (await preberiPonudnike(root)).ponudniki[provider];
  const zaKlice = await readFileState(root);
  const previous =
    prejsnji && !prejsnji.samoAsistentka
      ? skrivnostZapisa(provider, prejsnji, await masterKey(root))
      : zaKlice && zaKlice.provider === provider
        ? decrypt(zaKlice, await masterKey(root))
        : null;
  const typed = typeof input.key === "string" ? input.key.trim() : "";
  if (typed && (typed.length < 8 || typed.length > 400)) {
    throw new Error("Ključ mora imeti med 8 in 400 znakov.");
  }
  const secret = typed || previous;
  // Brez ključa ne prepiši delujočih možganov z zapisom brez šifre (CodeRabbit S2); enak vzorec kot izrecna napaka OmniRoute.
  if (!secret && !envKey(provider)) throw new Error(`Vpišite ključ za ${IME_PONUDNIKA[provider]}.`);
  if (samodejno && secret) {
    const izbira = await samodejniModel({ provider, key: secret });
    if (izbira) ({ model, sporocilo: sporociloModela } = izbira);
  }
  const next: KeyFile = {
    provider,
    model,
    ...(secret ? encrypt(secret, await masterKey(root)) : {}),
  };
  await zaporedno(root, async () => {
    await writeJson(root, "kljuci.json", next);
    await lock(path.join(root, "kljuci.json"));
    // Zapis asistentke ostane nedotaknjen (svoj kljuc); kljuc klicev je v kljuci.json.
    if (next.ciphertext && !prejsnji?.samoAsistentka) await vpisiPonudnika(root, provider, { model, iv: next.iv, tag: next.tag, ciphertext: next.ciphertext });
  });
  return {
    provider,
    model,
    nastavljen: Boolean(secret),
    namig: hint(secret),
    projekt: null,
    lokacija: null,
    ...(await pogledPonudnikov(root)),
    ...(sporociloModela ? { sporociloModela } : {}),
  };
}

/**
 * OmniRoute v Mozganih (AGENTS.md »OmniRoute kot ponudnik mozganov«, B9). Kljuc velja samo za naslov, ki mu pripada (ob novem
 * naslovu se ne prenese). Za KLICE (kljuci.json) samo z izrecno izbiro (zaKlice: true); sicer samo za asistentko (samoAsistentka).
 * Seznam modelov iz <naslov>/models gre v izbiro modelov; model privzeto »auto« ali samodejno izbran delujoc model.
 */
async function shraniOmniroute(
  root: string,
  input: { key?: unknown; naslov?: unknown; zaKlice?: unknown; model: string; samodejno: boolean },
): Promise<BrainPublic> {
  const naslov = veljavenNaslovOmniroute(typeof input.naslov === "string" && input.naslov.trim() ? input.naslov.trim() : OMNIROUTE_PRIVZETI_NASLOV);
  if (!naslov) throw new Error("Naslov OmniRoute ni veljaven: http samo za 127.0.0.1 ali localhost, sicer https (brez gesla in parametrov).");
  // Naloga 31: pred vsakim zapisom; nedosegljiv OmniRoute ne postane ponudnik (klici ostanejo na prejsnjem), vmesnik vprasa za namestitev.
  if (!(await teceOmniroute(naslov))) throw new Error(OMNIROUTE_NE_TECE);
  const typed = typeof input.key === "string" ? input.key.trim() : "";
  if (typed && (typed.length < 8 || typed.length > 400)) throw new Error("Ključ mora imeti med 8 in 400 znakov.");
  const glavni = await masterKey(root);
  const prejsnji = (await preberiPonudnike(root)).ponudniki.omniroute;
  const zaKliceZapis = await readFileState(root);
  const previous =
    (prejsnji && veljavenNaslovOmniroute(prejsnji.naslov) === naslov ? skrivnostZapisa("omniroute", prejsnji, glavni) : null) ??
    (zaKliceZapis?.provider === "omniroute" && veljavenNaslovOmniroute(zaKliceZapis.naslov) === naslov ? decrypt(zaKliceZapis, glavni) : null);
  const secret = typed || previous;
  if (!secret) throw new Error("Vpišite ključ OmniRoute (nadzorna plošča OmniRoute → Endpoints).");
  let model = input.model || DEFAULT_BRAIN_MODELS.omniroute;
  if (jeBrezplacenModel(model)) throw new Error(BREZPLACNI_SAMO_ASISTENTKA);
  let sporociloModela: string | undefined;
  if (input.samodejno) {
    const izbira = await samodejniModel({ provider: "omniroute", key: secret, naslov });
    if (izbira) ({ model, sporocilo: sporociloModela } = izbira);
  }
  const { seznamModelov, NI_ZA_POGOVOR } = await import("./samodejni-model.server.ts");
  // Za izbiro samo modeli za pogovor; brezplacni (:free) ne (za klice prepovedani, B3).
  const modeli = ((await seznamModelov("omniroute", secret, undefined, naslov)) ?? [])
    .filter((m) => !jeBrezplacenModel(m) && !NI_ZA_POGOVOR.test(m))
    .slice(0, NAJVEC_MODELOV - 1);
  const zaKlice = input.zaKlice === true;
  const sifra = encrypt(secret, glavni);
  // kljuci.json (mozgani za klice) samo ob izrecni izbiri; ce je bil OmniRoute ze za klice, se posodobi (brez izbire: klici izklopljeni).
  await zaporedno(root, async () => {
    if (zaKlice || zaKliceZapis?.provider === "omniroute") {
      await writeJson(root, "kljuci.json", { provider: "omniroute", model, naslov, klici: zaKlice, ...sifra } satisfies KeyFile);
      await lock(path.join(root, "kljuci.json"));
    }
    await vpisiPonudnika(root, "omniroute", { model, modeli, naslov, ...(zaKlice ? {} : { samoAsistentka: true }), ...sifra });
    // Brez izbire za klice: asistentka dobi OmniRoute, ce zanjo se ni izbran noben model (izbirnik je ob enem ponudniku zaklenjen).
    const po = await preberiPonudnike(root);
    if (!zaKlice && !po.pogovor) await zapisiPonudnike(root, { ponudniki: po.ponudniki, pogovor: { provider: "omniroute", model } });
  });
  const opomba = zaKlice ? "" : "OmniRoute je shranjen samo za asistentko; za klice ga izrecno izberite.";
  const skupaj = [sporociloModela, opomba].filter(Boolean).join(" ");
  return { ...(await readBrainOsnova(root)), ...(await pogledPonudnikov(root)), ...(skupaj ? { sporociloModela: skupaj } : {}) };
}

/** Naloga 31: ali na naslovu tece OmniRoute (2xx, 401 ali 403 na /models); rok 2 s, brez preusmeritev. */
export async function teceOmniroute(naslov: string): Promise<boolean> {
  const { omnirouteFetch } = await import("./providers.ts");
  try {
    const r = await omnirouteFetch(`${naslov.replace(/\/+$/, "")}/models`, { method: "GET" }, 2000, 2000);
    await r.body?.cancel();
    // Slepi pregled #8: 404/500 tujega programa na teh vratih ni OmniRoute; 401/403 je OmniRoute, ki zahteva kljuc.
    return r.ok || r.status === 401 || r.status === 403;
  } catch {
    return false;
  }
}

/** Shranjen naslov OmniRoute (najprej mozgani za klice, nato zapis ponudnika); null = ni nastavljen. */
export async function naslovOmniroute(dir?: string): Promise<string | null> {
  const root = resolveDataDir(dir);
  const saved = await readFileState(root);
  if (saved?.provider === "omniroute" && saved.klici === true) return veljavenNaslovOmniroute(saved.naslov);
  return veljavenNaslovOmniroute((await preberiPonudnike(root)).ponudniki.omniroute?.naslov);
}

/**
 * NALOGA-35: kljuci za mozgane, kot jih vidi uskladitev med napravami (en »slot« na ponudnika = zapis v ponudniki.json oz. kljuci.json).
 * Samo ponudniki s kljucem API (PONUDNIKI_KLJUCEV); naslov, projekt in OmniRoute ostanejo lokalni.
 */
/** Prijava Vertex, prejeta z uskladitvijo (sifrirana z glavnim kljucem, 0600). Racunalnik jo hrani, daje telefonom in jo brez lastne prijave uporablja sam (prejetaPrijavaVertex). */
export const DATOTEKA_VERTEX_SINHRON = "vertex-sinhron.json";

/**
 * Lastnik 27. 12. 2026 (»Mozgani bi se morali preko samsunga sinhronizirati«): prejeta prijava, ki jo ta racunalnik uporablja za klice
 * Vertex, sicer null. Samo branje; odsifrirana vrednost zivi le v vrnjenem predmetu. Pogoji (vsi):
 * - racunalnik nima lastne prijave (ta ima prednost),
 * - lastnik je NA TEM racunalniku izbral Vertex za klice ali asistentko (uskladitev te izbire nikoli ne nastavi, B9) - prazno mesto
 *   se s prijavo telefona zapolni samo (zaUporabo), zato samo zapis v datoteki ni lastnikova potrditev,
 * - odlocitev »Googla ne uporabljam« ni vklopljena.
 * Odjava na telefonu (grob) datoteko izprazni (uporabiSlote) in prijava tu takoj neha veljati.
 */
export async function prejetaPrijavaVertex(dir?: string): Promise<PrijavaVertex | null> {
  const root = resolveDataDir(dir);
  return (await vertexIzbran(root)) ? beriPrejetoPrijavo(root) : null;
}

/**
 * Prejeta prijava SAMO za glas (lastnik 1. 1. 2027, stikalo glas-s-telefona.server.ts): lastnik Vertexa ni izbral, stikalo pa je vklopil.
 * null tudi, ko je Vertex izbran (takrat velja skupna pot, prejetaPrijavaVertex). Lastna prijava in »Googla ne uporabljam« imata prednost.
 */
export async function prijavaSamoZaGlas(dir?: string): Promise<PrijavaVertex | null> {
  const root = resolveDataDir(dir);
  if (!(await (await import("./glas-s-telefona.server.ts")).glasSTelefona(root)) || (await vertexIzbran(root))) return null;
  return beriPrejetoPrijavo(root);
}

async function vertexIzbran(root: string): Promise<boolean> {
  const izbira = [(await readFileState(root).catch(() => null))?.provider, (await readJsonFile<PonudnikiFile>(root, PONUDNIKI_DATOTEKA).catch(() => null))?.pogovor?.provider];
  return izbira.includes("vertex");
}

/** Zapis prejete prijave brez pogoja izbire; klicatelja zgoraj preverita lastnikovo privolitev. */
async function beriPrejetoPrijavo(root: string): Promise<PrijavaVertex | null> {
  const zapis = await readJsonFile<KeyFile>(root, DATOTEKA_VERTEX_SINHRON).catch(() => null);
  if (!zapis?.ciphertext) return null;
  const { adcDatotekaLine } = await import("./google-poti.server.ts");
  if (adcDatotekaLine(root) !== null) return null;
  if (await (await import("./google-ne-uporabljam.server.ts")).googleNeUporabljam(root)) return null;
  return razberiVertex(decrypt(zapis, await masterKey(root)));
}

/** Projekt za klic Vertex: ob prejeti prijavi njen projekt (zeton in projekt sta prisla skupaj in na telefonu delujeta), sicer shranjeni. */
async function projektVertex(root: string, shranjen: string | undefined): Promise<string> {
  const projekt = (await prejetaPrijavaVertex(root))?.projekt ?? shranjen;
  return projekt ? gcpProject(projekt) : "";
}

/**
 * Google Cloud projekt za glas (TTS), neodvisen od aktivnih možganov (lastnik 1. 1. 2027: možgani in glas sta ločena sistema).
 * Vrh: sinhronizirana prijava (telefon), nato shranjeni vertex projekt (ponudniki.json), nato vertex možgani (nazaj združljivo).
 * "" = projekta ni oziroma »Googla ne uporabljam«, glas ni na voljo.
 */
export async function projektZaGlas(root: string): Promise<string> {
  if (await (await import("./google-ne-uporabljam.server.ts")).googleNeUporabljam(root)) return "";
  const prejeta = (await prejetaPrijavaVertex(root).catch(() => null))?.projekt;
  if (prejeta) return prejeta;
  const { ponudniki } = await preberiPonudnike(root);
  if (ponudniki.vertex?.project) return ponudniki.vertex.project;
  const brain = await activeBrain(root);
  return brain?.provider === "vertex" && brain.project ? brain.project : "";
}

/**
 * Ali je žeton za Vertex TTS dosegljiv brez omrežja (CodeRabbit V2, lastnik 1. 1. 2027): lastna ADC prijava te naprave
 * (adcDatotekaLine pokriva Linin ADC in uporabnikov ADC) ali sinhronizirana prijava (B9). Brez nje sinteza zagotovo pade,
 * zato glas ne sme trditi razpoložljivosti samo na podlagi projekta (lažna razpoložljivost → glasNiVertex).
 */
export async function virZetonaZaGlas(root: string): Promise<boolean> {
  const { adcDatotekaLine, privzetiAdcObstaja } = await import("./google-poti.server.ts");
  if (adcDatotekaLine(root) !== null || privzetiAdcObstaja()) return true;
  if ((await prejetaPrijavaVertex(root).catch(() => null)) !== null) return true;
  // zeton je ta proces ze dobil (npr. streznik metapodatkov Google Cloud, kjer datoteke ni)
  return (await import("./google-prijava-stanje.ts")).zdravjePrijave() === "deluje";
}

/** Lastna prijava Google te naprave (datoteka ADC v mapi Line) kot vrednost zapisa za uskladitev. */
async function lastnaPrijavaVertex(root: string, projekt: string | undefined): Promise<{ stanje: "ni" | "neznana" } | { stanje: "je"; vrednost: string }> {
  const { potAdc } = await import("./prijava-google.server.ts");
  const { mapaPrijave } = await import("./google-poti.server.ts");
  let surovo: string;
  try {
    surovo = await readFile(potAdc(mapaPrijave(root)), "utf8");
  } catch (e) {
    return { stanje: (e as NodeJS.ErrnoException).code === "ENOENT" ? "ni" : "neznana" };
  }
  try {
    const j = JSON.parse(surovo) as { type?: unknown; client_id?: unknown; client_secret?: unknown; refresh_token?: unknown };
    if (j.type !== "authorized_user" || typeof j.client_id !== "string" || typeof j.client_secret !== "string" || typeof j.refresh_token !== "string" || !projekt) return { stanje: "neznana" };
    const vrednost = sestaviVertex(projekt, j.refresh_token, { id: j.client_id, skrivnost: j.client_secret });
    return vrednost ? { stanje: "je", vrednost } : { stanje: "neznana" };
  } catch {
    return { stanje: "neznana" };
  }
}

export async function slotiKljucev(dir?: string): Promise<{ sloti: Sloti; neznani: Set<PonudnikKljuca> }> {
  const root = resolveDataDir(dir);
  return zaporedno(root, async () => {
    const { ponudniki } = await preberiPonudnike(root);
    const kljuc = await masterKey(root);
    const sloti: Sloti = {};
    // zapis s sifro, ki se ne odpre (zamenjan .kljuc): »neznan«, ne prazen - sicer bi uskladitev kljuc izbrisala na vseh napravah
    const neznani = new Set<PonudnikKljuca>();
    for (const p of PONUDNIKI_KLJUCEV) {
      // prijava Vertex s telefona ima svojo datoteko: ponudniki.json in kljuci.json (izbira, projekt, lastna prijava) ostanejo nedotaknjeni
      if (p === "vertex") {
        // lastna prijava racunalnika ima prednost pred prejeto; prijava brez projekta ali neberljiva je »neznana«, ne prazna
        const lastna = await lastnaPrijavaVertex(root, ponudniki.vertex?.project);
        if (lastna.stanje === "je") {
          sloti.vertex = lastna.vrednost;
          // shranjena prijava telefona je zdaj zasencena in je ne vidi nobena odjava: pocisti jo, sicer se po odjavi racunalnika obudi
          const zasencena = await readJsonFile<KeyFile>(root, DATOTEKA_VERTEX_SINHRON).catch(() => null);
          if (zasencena?.ciphertext) await writeJson(root, DATOTEKA_VERTEX_SINHRON, {});
        }
        if (lastna.stanje === "neznana") neznani.add("vertex");
        if (lastna.stanje !== "ni") continue;
      }
      const z = p === "vertex" ? ((await readJsonFile<KeyFile>(root, DATOTEKA_VERTEX_SINHRON).catch(() => ({ ciphertext: "?" }) as KeyFile)) ?? undefined) : ponudniki[p];
      const v = z ? skrivnostZapisa(p, z, kljuc) : null;
      if (v) sloti[p] = v;
      else if (z?.ciphertext) neznani.add(p);
    }
    return { sloti, neznani };
  });
}

/**
 * Prejet kljuc v slot (NALOGA-35). Pise SAMO, ce je v slotu se vedno [prej] (lastnik ga medtem ni spremenil); vrne ponudnike, ki
 * niso bili zapisani. Nov ponudnik dobi privzeti model; izbira za klice in asistentko (kljuci.json, pogovor) se ne spremeni - kljuci.json
 * dobi nov kljuc samo, ce je imel ravno [prej]. null = odstrani (oddaljen izbris): asistentka/klici s tem kljucem ostanejo brez kljuca.
 */
export async function uporabiSlote(spremembe: Partial<Record<PonudnikKljuca, { prej: string; novo: string | null }>>, dir?: string): Promise<PonudnikKljuca[]> {
  const root = resolveDataDir(dir);
  return zaporedno(root, async () => {
    const kljuc = await masterKey(root);
    const trenutno = await preberiPonudnike(root);
    const ponudniki = { ...trenutno.ponudniki };
    const zaKlice = await readFileState(root);
    let noviKlici: KeyFile | null = null;
    const preskoceni: PonudnikKljuca[] = [];
    let zapisanVertex = false;
    for (const [p, s] of Object.entries(spremembe) as Array<[PonudnikKljuca, { prej: string; novo: string | null }]>) {
      if (p === "vertex") {
        const lastna = await lastnaPrijavaVertex(root, ponudniki.vertex?.project);
        if (lastna.stanje !== "ni") {
          // lastne prijave prejet zapis ne zamenja; odstrani jo samo oddaljen izbris prav tega zapisa (lastnik 7. 12. 2026: odjava povsod)
          if (lastna.stanje !== "je" || lastna.vrednost !== s.prej || s.novo !== null) {
            preskoceni.push(p);
            continue;
          }
          // ista varovala kot lastnikova odjava v vmesniku (ne med klicem, stanje zdravja prijave se ponastavi)
          // neuspelo brisanje (pravice, zasedena datoteka) ne sme podreti izmenjave vseh kljucev: odjava caka in se ponovi
          if (await (await import("./google-racun.server.ts")).pozabiGoogleIzUskladitve(root).catch(() => false)) zapisanVertex = true;
          else preskoceni.push(p);
          continue;
        }
        const stara = await readJsonFile<KeyFile>(root, DATOTEKA_VERTEX_SINHRON).catch(() => null);
        if (((stara ? skrivnostZapisa(p, stara, kljuc) : null) ?? "") !== s.prej) {
          preskoceni.push(p);
          continue;
        }
        await writeJson(root, DATOTEKA_VERTEX_SINHRON, s.novo === null ? {} : encrypt(s.novo, kljuc));
        await lock(path.join(root, DATOTEKA_VERTEX_SINHRON));
        // odjava na telefonu ali druga prijava: zeton stare prijave v pomnilniku in veriga osvezitev ne smeta ziveti naprej
        pozabiZeton();
        zabeleziZdravjePrijave("neznano");
        zapisanVertex = true;
        continue;
      }
      const z = ponudniki[p];
      const zdaj = (z ? skrivnostZapisa(p, z, kljuc) : null) ?? "";
      if (zdaj !== s.prej) {
        preskoceni.push(p);
        continue;
      }
      // klici z istim kljucem: ob praznem slotu tudi klici brez kljuca istega ponudnika (»Uporabi« po oddaljenem izbrisu vrne mozgane)
      const klicSTem = zaKlice && zaKlice.provider === p && (s.prej !== "" ? decrypt(zaKlice, kljuc) === s.prej : !zaKlice.ciphertext);
      if (s.novo === null) {
        // samo sifra: model, seznam modelov in izbira asistentke ostanejo za ponovno uporabo
        if (z) {
          const { iv: _i, tag: _t, ciphertext: _c, ...brezSifre } = z;
          ponudniki[p] = brezSifre;
        }
        if (klicSTem) {
          const { iv: _i, tag: _t, ciphertext: _c, ...brez } = zaKlice;
          noviKlici = brez;
        }
        continue;
      }
      const sifra = encrypt(s.novo, kljuc);
      ponudniki[p] = z ? { ...z, ...sifra } : { model: DEFAULT_BRAIN_MODELS[p], ...(p === "openrouter" ? { samoAsistentka: true } : {}), ...sifra };
      if (klicSTem) noviKlici = { ...zaKlice, ...sifra };
    }
    if (preskoceni.length + (zapisanVertex ? 1 : 0) === Object.keys(spremembe).length) return preskoceni;
    if (noviKlici) {
      await writeJson(root, "kljuci.json", noviKlici);
      await lock(path.join(root, "kljuci.json"));
    }
    await zapisiPonudnike(root, { ponudniki, pogovor: trenutno.pogovor });
    return preskoceni;
  });
}

/** Rezerva, če lastnik ključa ni vpisal. Vrednosti ne zapisuje. Vertex nima ključa v okolju. */
export function envKey(provider: BrainProvider): string | null {
  // OmniRoute nikoli iz okolja (B9: samo izrecna izbira lastnika).
  // NVIDIA: samo kljuc, ki ga lastnik shrani za asistentko (brez te vrstice bi veriga spodaj vrnila kljuc xAI).
  if (provider === "vertex" || provider === "custom" || provider === "omniroute" || provider === "nvidia") return null;
  const value =
    provider === "gemini"
      ? process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
      : provider === "openai"
        ? process.env.OPENAI_API_KEY
        : provider === "claude"
          ? process.env.ANTHROPIC_API_KEY
          : provider === "openrouter"
            ? process.env.OPENROUTER_API_KEY
            : process.env.XAI_API_KEY;
  const trimmed = value?.trim();
  return trimmed || null;
}

export async function activeBrain(
  dir?: string,
): Promise<{ provider: BrainProvider; model: string; key: string; project?: string; location?: string; naslov?: string } | null> {
  const root = resolveDataDir(dir);
  const saved = await readFileState(root);
  // NALOGA-77 (lastnik 29. 11. 2026): custom za klice samo, ce je naslov uporabnikova naprava (moje-naprave.server.ts);
  // sicer brez mozganov za klice, nikoli ponudnik iz okolja.
  if (saved && isProvider(saved.provider) && saved.provider === "custom") return lokalniZaKlice(root, { naslov: saved.naslov });
  // OmniRoute za klice samo z izrecno izbiro (klici: true) in veljavnim naslovom; sicer brez mozganov (ne drug ponudnik).
  if (saved && saved.provider === "omniroute") {
    const naslov = veljavenNaslovOmniroute(saved.naslov);
    const key = saved.klici === true && naslov ? decrypt(saved, await masterKey(root)) : null;
    if (!key || !naslov) return null;
    const model = saved.model && !jeBrezplacenModel(saved.model) ? saved.model : DEFAULT_BRAIN_MODELS.omniroute;
    return { provider: "omniroute", model, key, naslov };
  }
  if (saved && isProvider(saved.provider)) {
    // Brezplacen zapis: samo kljuc istega ponudnika in placljivi privzeti model. Tuj kljuc iz okolja ne pride v postev.
    if (jeBrezplacenModel(saved.model || "")) {
      if (saved.provider === "vertex") {
        const project = await projektVertex(root, saved.project);
        if (!project) return null;
        return {
          provider: "vertex",
          model: DEFAULT_BRAIN_MODELS.vertex,
          key: "",
          project,
          location: gcpLocation(saved.location),
        };
      }
      const stored = decrypt(saved, await masterKey(root));
      const key = stored || envKey(saved.provider);
      if (!key) return null;
      return { provider: saved.provider, model: DEFAULT_BRAIN_MODELS[saved.provider], key };
    }
    if (saved.provider === "vertex") {
      const project = await projektVertex(root, saved.project);
      if (!project) return null;
      return {
        provider: "vertex",
        model: saved.model || DEFAULT_BRAIN_MODELS.vertex,
        key: "",
        project,
        location: gcpLocation(saved.location),
      };
    }
    const stored = decrypt(saved, await masterKey(root));
    const key = stored || envKey(saved.provider);
    // B9: lastnik je izbral ponudnika za klice; brez njegovega kljuca ni mozganov (nikoli drug ponudnik iz okolja).
    return key ? { provider: saved.provider, model: saved.model || DEFAULT_BRAIN_MODELS[saved.provider], key } : null;
  }
  // Zanka po okolju samo, ce lastnik v kljuci.json ni izbral ponudnika.
  const order: BrainProvider[] = ["grok", "openai", "claude", "gemini", "openrouter"];
  for (const provider of order) {
    const key = envKey(provider);
    if (key) return { provider, model: DEFAULT_BRAIN_MODELS[provider], key };
  }
  return null;
}

export async function checkBrain(
  input: { provider?: unknown; model?: unknown; key?: unknown; project?: unknown; location?: unknown; naslov?: unknown },
  token: string | null,
  dir?: string,
): Promise<{ ok: boolean; sporocilo: string }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const provider = parseProvider(input.provider);
  const model = typeof input.model === "string" && input.model.trim() ? input.model.trim().slice(0, 80) : DEFAULT_BRAIN_MODELS[provider];
  if (provider === "custom") return { ok: false, sporocilo: "Lasten strežnik preverite v njegovem razdelku." };
  const saved = await readFileState(root);
  // Preverba prijave Google Cloud je trenutek (ponovne) prijave: stari zeton ne sme odgovoriti namesto novega racuna.
  if (provider === "vertex") pozabiZeton();
  if (provider === "vertex") {
    // ob prejeti prijavi velja projekt zapisa (kot pri klicih): preverba z drugim projektom bi preverjala nekaj, cesar klici ne uporabijo
    const vnesen = input.project ?? saved?.project;
    const project = await projektVertex(root, typeof vnesen === "string" ? vnesen : undefined);
    const location = gcpLocation(input.location ?? saved?.location);
    if (!project) return { ok: false, sporocilo: "Vpišite ID projekta Google Cloud." };
    // Trajna prijava je vezana na shranjeni projekt; z drugim bi Google klic zavrnil in lastnik bi iskal napako v pravicah.
    const { adcDatotekaLine, potTrajne, shranjeniProjekti } = await import("./google-poti.server.ts");
    if (adcDatotekaLine(root) === potTrajne(root) && shranjeniProjekti(root).some((p) => p !== project)) {
      return { ok: false, sporocilo: "Projekt je spremenjen: najprej shranite možgane, nato preverite. Trajna prijava velja samo za shranjeni projekt." };
    }
    const result = prazenJeOdziv(
      await callProvider({
        provider,
        model,
        key: "",
        project,
        location,
        text: "Odgovori samo z besedo: da.",
        maxTokens: 8,
        brezZamenjave: true,
      }),
    );
    if (!result.ok) return { ok: false, sporocilo: result.sporocilo };
    return { ok: true, sporocilo: "Prijava Google Cloud deluje." };
  }
  const typed = typeof input.key === "string" ? input.key.trim() : "";
  if (provider === "omniroute") {
    const naslov = veljavenNaslovOmniroute(typeof input.naslov === "string" && input.naslov.trim() ? input.naslov.trim() : ((await naslovOmniroute(root)) ?? OMNIROUTE_PRIVZETI_NASLOV));
    if (!naslov) return { ok: false, sporocilo: "Naslov OmniRoute ni veljaven: http samo za 127.0.0.1 ali localhost, sicer https." };
    const zapis = (await preberiPonudnike(root)).ponudniki.omniroute;
    const shranjen = zapis && veljavenNaslovOmniroute(zapis.naslov) === naslov ? skrivnostZapisa("omniroute", zapis, await masterKey(root)) : null;
    const kljuc = typed || shranjen;
    if (!kljuc) return { ok: false, sporocilo: "Ključ ni nastavljen." };
    const r = prazenJeOdziv(await callProvider({ provider, model, key: kljuc, naslov, text: "Odgovori samo z besedo: da.", maxTokens: 8, brezZamenjave: true, vsebinaKlica: false }));
    if (!r.ok) return { ok: false, sporocilo: r.vzrok === "model" ? razlogVzroka(provider, "model") : r.sporocilo };
    return { ok: true, sporocilo: "OmniRoute deluje." };
  }
  // Preverba možganov za klice: ključ iz kljuci.json (ko je NVIDIA možgan za klice), šele nato zapis asistentke —
  // sicer bi »Preveri« preverjal ključ asistentke in lažno potrdil, medtem ko klici padejo na preklican ključ klicev (CodeRabbit S1).
  const zapisNvidia = provider === "nvidia" ? (await preberiPonudnike(root)).ponudniki.nvidia : undefined;
  const stored =
    saved && saved.provider === provider
      ? decrypt(saved, await masterKey(root))
      : zapisNvidia
        ? skrivnostZapisa("nvidia", zapisNvidia, await masterKey(root))
        : null;
  const key = typed || stored || envKey(provider);
  if (!key) return { ok: false, sporocilo: "Ključ ni nastavljen." };
  const result = prazenJeOdziv(
    await callProvider({
      provider,
      model,
      key,
      text: "Odgovori samo z besedo: da.",
      maxTokens: 8,
      // Preverba ne zamenja shranjenega modela; vzrok pove razumljivo (model, kljuc, dobroimetje, omejitev).
      brezZamenjave: true,
      // NVIDIA: brez vsebine klica in naravnost k ponudniku (prek prehoda bi preverba uspela, ne da bi kljuc sploh videl NVIDIA)
      ...(provider === "nvidia" ? { vsebinaKlica: false, prehod: { vklop: false, naslov: "", klici: false, kljuc: "" } } : {}),
    }),
  );
  // Samo »model ni na voljo« dobi novo besedilo; ostala sporocila (in podrobna OpenRouter) ostanejo kot prej.
  if (!result.ok) return { ok: false, sporocilo: result.vzrok === "model" ? razlogVzroka(provider, "model") : result.sporocilo };
  return { ok: true, sporocilo: "Ključ deluje." };
}

/**
 * Izbira modela za pogovor z asistentko (kot izbirnik modela pri Claudu ali ChatGPT): samo med shranjenimi ponudniki in njihovimi
 * modeli. Prazen ponudnik pomeni »privzeto« (isti model kot za klice). Klice (telefonska tajnica) izbira ne spremeni.
 */
export async function izberiModelPogovora(
  input: { provider?: unknown; model?: unknown },
  token: string | null,
  dir?: string,
): Promise<BrainPublic> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return zaporedno(root, async () => {
    const trenutno = await preberiPonudnike(root);
    let pogovor: { provider: BrainProvider; model: string } | null = null;
    const zeljen = typeof input.provider === "string" ? input.provider.trim() : "";
    if (zeljen) {
      const provider = parseProvider(zeljen);
      const model = typeof input.model === "string" ? input.model.trim() : "";
      const pogled = (await pogledPonudnikov(root)).shranjeni.find((p) => p.provider === provider);
      if (!pogled) throw new Error("Za tega ponudnika še ni shranjenega ključa.");
      if (!pogled.modeli.includes(model)) throw new Error("Izberite model s seznama shranjenih modelov.");
      pogovor = { provider, model };
    }
    await zapisiPonudnike(root, { ponudniki: trenutno.ponudniki, pogovor });
    return readBrain(token, dir);
  });
}

/**
 * Možgani za pogovor z asistentko. B9: ce je asistentka izrecno izbrana (ponudniki.json -> pogovor), samo ta ponudnik; ce ni
 * uporaben (brez placljivega modela po izklopu stikala, neberljiv kljuc, neveljaven naslov ali projekt) null, nikoli drug ponudnik.
 * Na mozgane za klice (activeBrain) pade SAMO, ce asistentka ni posebej izbrana (privzeto = isti kot klici).
 */
/**
 * Shranjen lasten streznik (»custom«), ne glede na to, kateri ponudnik je izbran za pogovor: pot /lokalni-model (telefon vprasa
 * lokalni model na racunalniku) klice samo njega. null = ni nastavljen ali naslov ne velja.
 */
export async function lastniStreznik(dir?: string): Promise<{ provider: "custom"; model: string; key: string; naslov: string } | null> {
  const root = resolveDataDir(dir);
  const zapis = (await preberiPonudnike(root)).ponudniki.custom;
  const n = zapis ? normirajNaslov(zapis.naslov) : null;
  if (!zapis || !n?.ok) return null;
  try {
    return { provider: "custom", model: zapis.model || DEFAULT_BRAIN_MODELS.custom, key: skrivnostZapisa("custom", zapis, await masterKey(root)) ?? "", naslov: n.naslov };
  } catch {
    return null;
  }
}

export async function pogovorBrain(
  dir?: string,
): Promise<{
  provider: BrainProvider;
  model: string;
  key: string;
  project?: string;
  location?: string;
  naslov?: string;
  brezplacniDovoljeni?: boolean;
  rezervniBrezplacni?: string;
} | null> {
  const root = resolveDataDir(dir);
  const { ponudniki, pogovor, brezplacniModeli } = await preberiPonudnike(root);
  // B2 in C6: stikalo brezplacnih modelov velja samo za OpenRouter in samo prek te poti (asistentka); klici (activeBrain) ga ne dobijo.
  const zastavice = (provider: BrainProvider): { brezplacniDovoljeni?: boolean; rezervniBrezplacni?: string } => {
    if (provider !== "openrouter" || !brezplacniModeli) return {};
    const z = ponudniki.openrouter;
    const rezerva = (z ? modeliZapisa("openrouter", z) : []).find(jeTocnoBrezplacen) ?? PRIVZETI_BREZPLACNI;
    return { brezplacniDovoljeni: true, rezervniBrezplacni: rezerva };
  };
  if (!pogovor) {
    const aktivni = await activeBrain(root);
    return aktivni ? { ...aktivni, ...zastavice(aktivni.provider) } : null;
  }
  const zapis = ponudniki[pogovor.provider];
  if (!zapis || !modeliZapisa(pogovor.provider, zapis).includes(pogovor.model)) return null;
  // Izklop stikala: ne vrni :free. Prejsnji placljivi model istega ponudnika, sicer null (B9).
  const prostoInIzklopljeno = jeBrezplacenModel(pogovor.model) && !brezplacniModeli;
  const model = prostoInIzklopljeno ? modeliZapisa(pogovor.provider, zapis).find((m) => !jeBrezplacenModel(m)) : pogovor.model;
  if (!model) return null;
  try {
    if (pogovor.provider === "vertex") {
      const project = await projektVertex(root, zapis.project);
      return project ? { provider: "vertex", model, key: "", project, location: gcpLocation(zapis.location) } : null;
    }
    if (pogovor.provider === "omniroute") {
      const naslov = veljavenNaslovOmniroute(zapis.naslov);
      const kljuc = naslov ? skrivnostZapisa("omniroute", zapis, await masterKey(root)) : null;
      return naslov && kljuc ? { provider: "omniroute", model, key: kljuc, naslov } : null;
    }
    if (pogovor.provider === "custom") {
      const n = normirajNaslov(zapis.naslov);
      if (!n.ok) return null;
      const kljuc = skrivnostZapisa("custom", zapis, await masterKey(root)) ?? "";
      return { provider: "custom", model, key: kljuc, naslov: n.naslov };
    }
    const key = skrivnostZapisa(pogovor.provider, zapis, await masterKey(root));
    return key ? { provider: pogovor.provider, model, key, ...zastavice(pogovor.provider) } : null;
  } catch {
    return null; // neveljaven projekt ali shramba: izbran ponudnik ni na voljo (B9: brez padca na drugega)
  }
}

/**
 * NALOGA-42 (izbira-mozganov.server.ts): vsi lastnikovi shranjeni ponudniki in modeli za samodejno izbiro asistentke. Samo
 * ponudniki.json (nikoli kljuc iz okolja), brezplacni samo s stikalom. rocni = lastnik drzi izbiro modela za pogovor (ima prednost).
 */
export async function kandidatiAsistentke(dir?: string): Promise<{ rocni: boolean; kandidati: Array<NonNullable<Awaited<ReturnType<typeof pogovorBrain>>>> }> {
  const root = resolveDataDir(dir);
  const { ponudniki, pogovor, brezplacniModeli } = await preberiPonudnike(root);
  const kandidati: Array<NonNullable<Awaited<ReturnType<typeof pogovorBrain>>>> = [];
  if (!Object.keys(ponudniki).length) return { rocni: Boolean(pogovor), kandidati };
  const mk = await masterKey(root);
  for (const provider of RED_PONUDNIKOV) {
    const zapis = ponudniki[provider];
    if (!zapis) continue;
    try {
      let osnova: { key: string; project?: string; location?: string; naslov?: string } | null = null;
      if (provider === "vertex") {
        const project = await projektVertex(root, zapis.project);
        osnova = project ? { key: "", project, location: gcpLocation(zapis.location) } : null;
      } else if (provider === "omniroute" || provider === "custom") {
        const n = provider === "omniroute" ? veljavenNaslovOmniroute(zapis.naslov) : normirajNaslov(zapis.naslov);
        const naslov = typeof n === "string" ? n : n && n.ok ? n.naslov : null;
        const k = naslov ? skrivnostZapisa(provider, zapis, mk) : null;
        osnova = naslov && (k || provider === "custom") ? { key: k ?? "", naslov } : null;
      } else {
        const k = skrivnostZapisa(provider, zapis, mk);
        osnova = k ? { key: k } : null;
      }
      if (!osnova) continue;
      const prosti = provider === "openrouter" && brezplacniModeli;
      for (const model of modeliZapisa(provider, zapis)) {
        const brezplacen = jeBrezplacenModel(model);
        if (brezplacen && !prosti) continue;
        // slepi pregled 42 (1): placljiv kandidat brez rezervnega brezplacnega (C6 ob 402) - tak preklop naredi izbira-mozganov z oznako
        kandidati.push({ provider, model, ...osnova, ...(brezplacen ? { brezplacniDovoljeni: true } : {}) });
      }
    } catch {
      /* neveljaven projekt ali naslov: ponudnik ni kandidat */
    }
  }
  return { rocni: Boolean(pogovor), kandidati };
}

/** Razlog, zakaj asistentka nima mozganov (pogovorBrain je vrnil null), v besedilu za lastnika. */
export async function razlogBrezAsistentke(dir?: string): Promise<string> {
  const stanje = await preberiPonudnike(resolveDataDir(dir));
  if (!stanje.pogovor) return "Lina še nima možganov. Izberite ponudnika v Nastavitve → Možgani.";
  if (jeBrezplacenModel(stanje.pogovor.model) && !stanje.brezplacniModeli) {
    return "OpenRouter: vklopite stikalo za brezplačne modele.";
  }
  return "Izbrani ponudnik asistentke ni na voljo (ključ ali nastavitev ni veljavna). Shranite ključ znova ali izberite drug model v Nastavitve → Možgani.";
}

// ---- Lasten OpenAI-zdruzljiv streznik (freellmapi, LM Studio, Ollama, lokalni mozgani Line; naloga #43 in NALOGA-77) -----
// Naslov in kljuc sta samo v ponudniki.json. Za klice kljuci.json nosi samo {provider: custom, model} (uporabiLokalneZaKlice) in
// tajnica ga dobi samo na uporabnikovi napravi (moje-naprave.server.ts); callProvider to preveri ob vsakem klicu.

function modelLastnega(vhod: unknown): string {
  const model = typeof vhod === "string" && vhod.trim() ? vhod.trim().slice(0, 80) : DEFAULT_BRAIN_MODELS.custom;
  if (!VELJAVEN_MODEL.test(model)) throw new Error("Ime modela ni veljavno.");
  return model;
}

/** NALOGA-77: lasten streznik za klice - samo na potrjeni uporabnikovi napravi (vir lina ali potrdil), sicer null. */
async function lokalniZaKlice(root: string, vezava?: { naslov: unknown }): Promise<{ provider: "custom"; model: string; key: string; naslov: string } | null> {
  const zapis = (await preberiPonudnike(root)).ponudniki.custom;
  const n = zapis ? normirajNaslov(zapis.naslov) : null;
  if (!zapis || !n?.ok) return null;
  // Slepi pregled 77 #5: izbira za klice velja za TOCNO ta naslov; pozneje potrjena druga naprava klicev ne dobi sama.
  if (vezava && vezava.naslov !== n.naslov) return null;
  const { jeMojaNaprava } = await import("./moje-naprave.server.ts");
  if (!(await jeMojaNaprava(n.naslov, root).catch(() => false))) return null;
  const kljuc = skrivnostZapisa("custom", zapis, await masterKey(root)) ?? "";
  return { provider: "custom", model: zapis.model || DEFAULT_BRAIN_MODELS.custom, key: kljuc, naslov: n.naslov };
}

/**
 * NALOGA-77 (dodatek 7): lastnik izbere lokalne mozgane tudi za tajnico. kljuci.json dobi samo {provider: custom, model};
 * naslov in kljuc ostaneta v ponudniki.json. Brez potrjene naprave napaka (oddaljen tuj streznik klicev ne dobi).
 */
export async function uporabiLokalneZaKlice(token: string | null, dir?: string): Promise<BrainPublic> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return zaporedno(root, async () => {
    const lokalni = await lokalniZaKlice(root);
    if (!lokalni) throw new Error("Lokalni možgani za klice potrebujejo strežnik na tem računalniku ali potrjeno napravo v domačem omrežju.");
    pozabiZeton();
    const trenutni = await readFileState(root);
    const prej = trenutni && trenutni.provider !== "custom" ? trenutni : trenutni?.prej;
    await writeJson(root, "kljuci.json", { provider: "custom", model: lokalni.model, naslov: lokalni.naslov, ...(prej ? { prej } : {}) } satisfies KeyFile);
    await lock(path.join(root, "kljuci.json"));
    return readBrain(token, root);
  });
}

/**
 * NALOGA-77: ob odstranitvi lokalnih mozganov klici dobijo nazaj mozgane, ki so jih imeli pred izbiro lokalnih (ce so bili).
 * Velja samo, ce kljuci.json kaze na ta naslov; sicer nic.
 */
export async function obnoviKliceZaLokalnimi(naslov: string, dir?: string): Promise<void> {
  const root = resolveDataDir(dir);
  await zaporedno(root, async () => {
    const saved = await readFileState(root);
    if (saved?.provider !== "custom" || saved.naslov !== naslov) return;
    await writeJson(root, "kljuci.json", saved.prej ?? ({} as KeyFile));
    await lock(path.join(root, "kljuci.json"));
  });
}

/**
 * Shrani lasten streznik. Kljuc je neobvezen in velja SAMO za streznik, ki mu pripada: ob spremembi naslova se stari kljuc
 * NE prenese (ne sme k drugemu gostitelju) in seznam modelov se zacne znova.
 */
/** Obrazec »Shrani s ključem«: samo strežnik na tem računalniku ali v domačem omrežju, naprave ne potrdi in drugega ne prepiše brez izrecne zamenjave. */
export async function shraniStreznikSKljucem(
  input: { naslov?: unknown; model?: unknown; key?: unknown; zamenjaj?: unknown },
  token: string | null,
  dir?: string,
): Promise<BrainPublic> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const n = normirajNaslov(input.naslov);
  if (!n.ok) throw new Error(n.razlog);
  // telefonska pot in pogovor strežnik uporabita, kjerkoli je: javni naslov bi poslal besedila na internet
  if (!n.lokalen) throw new Error("S ključem lahko shranite samo strežnik na tem računalniku ali v domačem omrežju (zasebni naslov).");
  if (typeof input.key !== "string" || !input.key.trim()) throw new Error("Vpišite ključ strežnika.");
  const prej = (await preberiPonudnike(root)).ponudniki.custom;
  if (prej && prej.naslov !== n.naslov && input.zamenjaj !== true) {
    throw new Error(`Shranjen je že lasten strežnik (${prej.naslov}). Za zamenjavo obkljukajte »Zamenjaj prejšnjega«.`);
  }
  return shraniLastniStreznik({ naslov: n.naslov, model: input.model, key: input.key }, token, dir);
}

/** Lasten strežnik na potrjeni napravi (telefonska pot »lokalni model«): nepotrjen strežnik ni »lokalni model«. */
export async function lastniStreznikNaMojiNapravi(dir?: string): Promise<{ provider: "custom"; model: string; key: string; naslov: string } | null> {
  return lokalniZaKlice(resolveDataDir(dir));
}

export async function shraniLastniStreznik(
  input: { naslov?: unknown; model?: unknown; key?: unknown; uporabiZaPogovor?: unknown },
  token: string | null,
  dir?: string,
): Promise<BrainPublic> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return zaporedno(root, async () => {
    const n = normirajNaslov(input.naslov);
    if (!n.ok) throw new Error(n.razlog);
    const model = modelLastnega(input.model);
    const typed = typeof input.key === "string" ? input.key.trim() : "";
    if (typed && (typed.length < 8 || typed.length > 400)) throw new Error("Ključ mora imeti med 8 in 400 znakov.");
    const trenutno = await preberiPonudnike(root);
    const prejsnji = trenutno.ponudniki.custom;
    const istiStreznik = Boolean(prejsnji) && prejsnji?.naslov === n.naslov;
    const previous = prejsnji && istiStreznik ? skrivnostZapisa("custom", prejsnji, await masterKey(root)) : null;
    const secret = typed || previous;
    if (!istiStreznik) {
      // NALOGA-77: potrditev naprave je vezana na naslov; nov naslov je nova (nepotrjena) naprava.
      const { pozabiMojoNapravo } = await import("./moje-naprave.server.ts");
      await pozabiMojoNapravo(root, { razenNaslova: n.naslov });
    }
    if (prejsnji && !istiStreznik) {
      const { custom: _stari, ...drugi } = trenutno.ponudniki;
      await zapisiPonudnike(root, { ponudniki: drugi, pogovor: trenutno.pogovor?.provider === "custom" ? null : trenutno.pogovor });
    }
    await vpisiPonudnika(root, "custom", { model, naslov: n.naslov, ...(secret ? encrypt(secret, await masterKey(root)) : {}) });
    if (input.uporabiZaPogovor === true) {
      const po = await preberiPonudnike(root);
      await zapisiPonudnike(root, { ponudniki: po.ponudniki, pogovor: { provider: "custom", model } });
    }
    return readBrain(token, dir);
  });
}

/** Preveri lasten streznik z enim kratkim pogovorom (ne za klice). */
export async function preveriLastniStreznik(
  input: { naslov?: unknown; model?: unknown; key?: unknown },
  token: string | null,
  dir?: string,
): Promise<{ ok: boolean; sporocilo: string }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const n = normirajNaslov(input.naslov);
  if (!n.ok) return { ok: false, sporocilo: n.razlog };
  const model = modelLastnega(input.model);
  const typed = typeof input.key === "string" ? input.key.trim() : "";
  const prejsnji = (await preberiPonudnike(root)).ponudniki.custom;
  const stored = prejsnji && prejsnji.naslov === n.naslov ? skrivnostZapisa("custom", prejsnji, await masterKey(root)) : null;
  const result = await callProvider({
    provider: "custom",
    model,
    key: typed || stored || "",
    naslov: n.naslov,
    text: "Odgovori samo z besedo: da.",
    maxTokens: 8,
    vsebinaKlica: false,
    timeoutMs: 20_000,
  });
  if (!result.ok) return { ok: false, sporocilo: result.sporocilo };
  return { ok: true, sporocilo: "Strežnik deluje." };
}

/** Odstrani lasten streznik iz nastavitev (ne brise datotek namestitve); izbira pogovora se vrne na privzeto. */
/** Naloga 31 (slepi pregled #4): ob odstranitvi OmniRoute, ki ga je namestila Lina, iz Mozganov samo zapis S TEM naslovom (in izbira asistentke). */
export async function odstraniOmnirouteNaslova(token: string | null, naslov: string, dir?: string): Promise<void> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  await zaporedno(root, async () => {
    const trenutno = await preberiPonudnike(root);
    const zapis = trenutno.ponudniki.omniroute;
    if (!zapis || veljavenNaslovOmniroute(zapis.naslov) !== veljavenNaslovOmniroute(naslov)) return;
    const { omniroute: _stari, ...drugi } = trenutno.ponudniki;
    await zapisiPonudnike(root, { ponudniki: drugi, pogovor: trenutno.pogovor?.provider === "omniroute" ? null : trenutno.pogovor });
  });
}

export async function odstraniLastniStreznik(token: string | null, dir?: string): Promise<BrainPublic> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return zaporedno(root, async () => {
    const trenutno = await preberiPonudnike(root);
    const { custom: _stari, ...drugi } = trenutno.ponudniki;
    await zapisiPonudnike(root, { ponudniki: drugi, pogovor: trenutno.pogovor?.provider === "custom" ? null : trenutno.pogovor });
    // Slepi pregled 77 #4: odstranjen strežnik ni vec potrjena naprava.
    const { pozabiMojoNapravo } = await import("./moje-naprave.server.ts");
    await pozabiMojoNapravo(root);
    return readBrain(token, dir);
  });
}

// ---- Kljuc OpenRouter ali NVIDIA SAMO za asistentko (lastnik 24. 11. 2026, naloga C; NVIDIA 7. 12. 2026) ---------------------------------------------------------
// Zapis je samo v ponudniki.json z oznako samoAsistentka, nikoli v kljuci.json: ponudnik za klice ostane, kot ga je izbral uporabnik.

/** Ponudnika s kljucem samo za asistentko; brez izbire OpenRouter (kot pred NVIDIA). */
function ponudnikAsistentke(v: unknown): "openrouter" | "nvidia" {
  if (v === undefined || v === null || v === "openrouter") return "openrouter";
  if (v === "nvidia") return "nvidia";
  throw new Error("Izberite ponudnika.");
}

export const SOGLASJE_BREZPLACNI = "Za brezplačne modele potrdite obvestilo (ponudnik lahko sporočila uporabi za učenje).";

/**
 * C1, C2, C4: shrani kljuc za asistentko in nastavi pogovor na OpenRouter (privzeto prvi preverjeni brezplacni model).
 * Prazen kljuc ohrani ze shranjen kljuc asistentke (menjava modela). Brezplacen model brez potrditve (ali prej dane) ni sprejet;
 * potrditev vklopi stikalo brezplacnih modelov (B1). Placljiv model deluje tudi brez potrditve, vedno z deny.
 */
export async function shraniKljucAsistentke(
  input: { key?: unknown; model?: unknown; soglasje?: unknown; provider?: unknown },
  token: string | null,
  dir?: string,
): Promise<BrainPublic> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const p = ponudnikAsistentke(input.provider);
  return zaporedno(root, async () => {
    const model = typeof input.model === "string" && input.model.trim() ? input.model.trim().slice(0, 80) : p === "nvidia" ? DEFAULT_BRAIN_MODELS.nvidia : PRIVZETI_BREZPLACNI;
    if (!VELJAVEN_MODEL.test(model)) throw new Error("Ime modela ni veljavno.");
    // stikalo brezplacnih velja samo za OpenRouter: model :free bi pri NVIDIA ostal brez odgovora
    if (p === "nvidia" && jeBrezplacenModel(model)) throw new Error("Za NVIDIA izberite model brez oznake :free.");
    const trenutno = await preberiPonudnike(root);
    const prejsnji = trenutno.ponudniki[p];
    const typed = typeof input.key === "string" ? input.key.trim() : "";
    if (typed && (typed.length < 8 || typed.length > 400)) throw new Error("Ključ mora imeti med 8 in 400 znakov.");
    // Prazno polje: ze shranjen kljuc OpenRouter (asistentke ali, ce ga ni, klicev) - uporabnik z obstojecim kljucem ga ne vpisuje znova.
    // kljuci.json se ne spremeni; zapis za asistentko dobi svojo kopijo (samoAsistentka), klici ostanejo na svojem.
    const zaKlice = await readFileState(root);
    const previous =
      (prejsnji ? skrivnostZapisa(p, prejsnji, await masterKey(root)) : null) ??
      (p === "openrouter" && zaKlice?.provider === "openrouter" ? decrypt(zaKlice, await masterKey(root)) : null);
    const secret = typed || previous;
    if (!secret) throw new Error(`Vpišite ključ ${IME_PONUDNIKA[p]}.`);
    // soglasje velja samo za brezplacne modele OpenRouter (slepi pregled: skrito polje vmesnika ga ne sme vklopiti ob kljucu NVIDIA)
    const soglasje = p === "openrouter" && input.soglasje === true;
    if (jeBrezplacenModel(model) && !soglasje && !trenutno.brezplacniModeli) throw new Error(SOGLASJE_BREZPLACNI);
    await vpisiPonudnika(root, p, { model, samoAsistentka: true, ...encrypt(secret, await masterKey(root)) });
    const po = await preberiPonudnike(root);
    await zapisiPonudnike(root, {
      ponudniki: po.ponudniki,
      pogovor: { provider: p, model },
      brezplacniModeli: soglasje || po.brezplacniModeli,
    });
    return readBrain(token, dir);
  });
}

/** A3, C2: odstranitev kljuca za asistentko vrne asistentko na privzeto (isti kot klici). Klicev ne spremeni. */
export async function odstraniKljucAsistentke(token: string | null, dir?: string, ponudnik?: unknown): Promise<BrainPublic> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const p = ponudnikAsistentke(ponudnik);
  return zaporedno(root, async () => {
    const trenutno = await preberiPonudnike(root);
    if (trenutno.ponudniki[p]?.samoAsistentka) {
      const { [p]: _asistentka, ...drugi } = trenutno.ponudniki;
      await zapisiPonudnike(root, { ponudniki: drugi, pogovor: trenutno.pogovor?.provider === p ? null : trenutno.pogovor });
    }
    return readBrain(token, dir);
  });
}

/** B1, B5: stikalo »Dovoli brezplacne modele (samo asistentka)«. Hrani se v ponudniki.json, nikoli v kljuci.json. */
export async function nastaviBrezplacneModele(vklop: unknown, token: string | null, dir?: string): Promise<BrainPublic> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (typeof vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
  return zaporedno(root, async () => {
    const trenutno = await preberiPonudnike(root);
    await zapisiPonudnike(root, { ponudniki: trenutno.ponudniki, pogovor: trenutno.pogovor, brezplacniModeli: vklop });
    return readBrain(token, dir);
  });
}

/** Preverba asistentke (pot pogovora, vsebinaKlica false): kot checkBrain, a z modelom in kljucem asistentke. */
export async function preveriAsistentko(token: string | null, dir?: string): Promise<{ ok: boolean; sporocilo: string; opozorilo?: string }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const brain = await pogovorBrain(root);
  if (!brain) {
    const stanje = await preberiPonudnike(root);
    return { ok: false, sporocilo: stanje.pogovor ? await razlogBrezAsistentke(root) : "Ključ ni nastavljen." };
  }
  // NVIDIA naravnost k ponudniku: prek prehoda bi preverba uspela, ne da bi kljuc sploh videl NVIDIA.
  const brezPrehoda = brain.provider === "nvidia" ? { prehod: { vklop: false, naslov: "", klici: false, kljuc: "" } } : {};
  const result = prazenJeOdziv(await callProvider({ ...brain, ...brezPrehoda, text: "Odgovori samo z besedo: da.", maxTokens: 8, vsebinaKlica: false, timeoutMs: 20_000 }));
  if (!result.ok) return { ok: false, sporocilo: hideSecret(result.sporocilo, brain.key) };
  return { ok: true, sporocilo: `Asistentka deluje (${brain.model}).`, ...(result.povratek ? { opozorilo: result.povratek } : {}) };
}

/**
 * C3, C8: stanje racuna za kljuc asistentke (GET /api/v1/key) in seznam modelov: brez dobroimetja samo brezplacni z orodji,
 * z dobroimetjem vsi (javni GET /api/v1/models). Kljuc ostane na strezniku.
 */
export async function stanjeAsistentkeOpenRouter(
  token: string | null,
  dir?: string,
): Promise<{ ok: boolean; sporocilo: string; brezplacniRacun: boolean | null; dnevnoPreostalo: number | null; dnevnoMeja: number | null; modeli: string[] }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const { stanjeOpenRouter, modeliOpenRouter } = await import("./openrouter.server.ts");
  const zapis = (await preberiPonudnike(root)).ponudniki.openrouter;
  const kljuc = zapis ? skrivnostZapisa("openrouter", zapis, await masterKey(root)) : null;
  if (!kljuc) return { ok: false, sporocilo: "Ključ ni nastavljen.", brezplacniRacun: null, dnevnoPreostalo: null, dnevnoMeja: null, modeli: [] };
  const st = await stanjeOpenRouter(kljuc);
  const brezplacniRacun = st.ok ? st.stanje.brezplacniRacun : null;
  // Neznano stanje = previdno: samo brezplacni (placljiv model brez dobroimetja vrne 402).
  const seznam = await modeliOpenRouter(brezplacniRacun !== false);
  return {
    ok: st.ok,
    sporocilo: hideSecret(st.ok ? "" : st.sporocilo, kljuc),
    brezplacniRacun,
    dnevnoPreostalo: st.ok ? (st.stanje.dnevno?.preostalo ?? null) : null,
    dnevnoMeja: st.ok ? (st.stanje.dnevno?.meja ?? null) : null,
    modeli: seznam.ok ? seznam.modeli : [],
  };
}
