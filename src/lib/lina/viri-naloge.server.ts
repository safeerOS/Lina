/**
 * Register virov naloge (lastnik 25. 12. 2026): vsak izid spletnega orodja (Brave, TinyFish, branje strani) dobi na strezniku oznako
 * [Vn] z naslovom, ki je bil res prebran, in besedilom. Ob dostavi izida naloge v pogovor preverba virov (preverba-virov.ts) dovoli
 * samo te naslove. Na disku, ker se izid lahko dostavi sele po ponovnem zagonu Line; ob dostavi se zapis naloge pobrise.
 * Besedilo vira je podatek tretjih: nikoli v dnevnik, nikoli modelu kot navodilo.
 *
 * Binarna datoteka (lastnik 25. 12. 2026: »register naj živi v binarni datoteki«), cela stevila big-endian:
 *   "LVR1" | u16 stevilo nalog | naloga* ;  naloga = 8 bajtov id (sestnajstiski del »o-…«) | u8 stevilo virov | vir*
 *   vir = u16 dolzina + naslov | u16 dolzina + ime (0 = brez) | u32 dolzina + besedilo ; nizi UTF-8, oznaka vira = V(mesto + 1)
 * Pokvarjena datoteka gre v karanteno (viri-nalog.bin.pokvarjen) in register zacne prazen; prazen register ob dostavi pomeni zaprti svet.
 * Spremembe so pod medprocesnim zaklepom (viri-nalog.zaklep/lina.lock): nad isto mapo podatkov lahko teceta namescena Lina in npm start.
 */
import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { zakleni } from "../../../scripts/zagon-lina.mjs";
import { cistNaslov } from "./novice-pogovor.ts";
import { klikljiviNaslovi, type Vir } from "./preverba-virov.ts";
import { resolveDataDir, zamenjajDatoteko } from "./store.server.ts";

const DATOTEKA = "viri-nalog.bin";
const ZAKLEP = "viri-nalog.zaklep";
const ROK_ZAKLEPA_MS = 5_000;
const GLAVA = Buffer.from("LVR1", "latin1");
// 60: tri iskanja po 8 zadetkov ne smejo izriniti pozneje prebrane strani; 20_000 = toliko besedila strani vidi model (preberi_stran)
export const NAJVEC_VIROV_NALOGE = 60;
export const NAJVEC_ZNAKOV_VIRA = 20_000;
/** Odrez na mejo brez polovice nadomestnega para (sicer bi UTF-8 zapisal U+FFFD). */
const odrezi = (s: string, n: number) => s.slice(0, n).replace(/[\uD800-\uDBFF]$/, "");
/** Naslov za register: https, brez uporabniskega imena pred gostiteljem, brez presledkov, kontrolnih in smernih znakov, brez osamljenih nadomestkov, brez [[ (oznaka z ucinkom). */
export function veljavenNaslov(n: string): boolean {
  if (n.length > 2000 || n.includes("[[") || !/^https:\/\/\S+$/.test(n) || /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(n) || n !== Buffer.from(n, "utf8").toString("utf8")) return false;
  const u = URL.canParse(n) ? new URL(n) : null;
  if (!u || u.username || u.password) return false;
  // izrisovalnik mora narediti povezavo natanko na ta naslov, gol in v obliki [x](naslov): naslov, ki ga skrajsa (»…/5).«, oklepaj brez para),
  // bi ob preverbi zaprl vse povezave odgovora
  return [n, `[x](${n})`].every((b) => {
    const k = klikljiviNaslovi(b);
    return k.length === 1 && k[0] === n;
  });
}
const NAJVEC_NALOG = 20;
const ID_NALOGE = /^o-[0-9a-f]{16}$/;

type Zapis = Record<string, Vir[]>;

export function vBajte(zapis: Zapis): Buffer {
  const deli: Buffer[] = [GLAVA];
  const stevilo = (bajtov: 1 | 2 | 4, n: number) => {
    const b = Buffer.alloc(bajtov);
    b.writeUIntBE(n, 0, bajtov);
    deli.push(b);
  };
  const niz = (bajtov: 2 | 4, s: string) => {
    const b = Buffer.from(s, "utf8");
    stevilo(bajtov, b.length);
    deli.push(b);
  };
  const naloge = Object.entries(zapis);
  stevilo(2, naloge.length);
  for (const [id, viri] of naloge) {
    deli.push(Buffer.from(id.slice(2), "hex"));
    stevilo(1, viri.length);
    for (const v of viri) {
      niz(2, v.naslov);
      niz(2, v.ime ?? "");
      niz(4, v.besedilo);
    }
  }
  return Buffer.concat(deli);
}

export function izBajtov(b: Buffer): Zapis {
  if (b.length < 6 || !b.subarray(0, 4).equals(GLAVA)) throw new Error("viri-nalog.bin: neznana glava");
  let i = 4;
  const stevilo = (bajtov: 1 | 2 | 4) => {
    const n = b.readUIntBE(i, bajtov); // zunaj meja vrze RangeError
    i += bajtov;
    return n;
  };
  const niz = (bajtov: 2 | 4) => {
    const n = stevilo(bajtov);
    if (i + n > b.length) throw new Error("viri-nalog.bin: odrezana datoteka");
    const s = b.toString("utf8", i, i + n);
    i += n;
    return s;
  };
  const ven: Zapis = {};
  for (let n = stevilo(2); n > 0; n--) {
    if (i + 8 > b.length) throw new Error("viri-nalog.bin: odrezana datoteka");
    const id = `o-${b.toString("hex", i, i + 8)}`;
    i += 8;
    const viri: Vir[] = [];
    for (let m = stevilo(1), k = 1; k <= m; k++) {
      const naslov = niz(2);
      const ime = niz(2);
      viri.push({ id: `V${k}`, naslov, ...(ime ? { ime } : {}), besedilo: niz(4) });
    }
    ven[id] = viri;
  }
  if (i !== b.length) throw new Error("viri-nalog.bin: odvecni bajti");
  return ven;
}

async function beri(root: string, pokvarjena = () => karantena(root)): Promise<Zapis> {
  const b = await readFile(path.join(root, DATOTEKA)).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? null : Promise.reject(e)));
  if (!b) return {};
  try {
    return izBajtov(b);
  } catch {
    return pokvarjena();
  }
}

/** Pokvarjen register ne sme za vedno ustaviti vpisov; prazen register je varen (dostava velja zaprti svet). Samo pod zaklepom. */
async function karantena(root: string): Promise<Zapis> {
  await zamenjajDatoteko(path.join(root, DATOTEKA), path.join(root, `${DATOTEKA}.pokvarjen`));
  console.warn("[lina] viri-nalog.bin je pokvarjen: premaknjen v viri-nalog.bin.pokvarjen, register zacne prazen");
  return {};
}

/** Atomarno kot writeJson: zacasna datoteka v isti mapi, nato rename. */
async function pisi(root: string, zapis: Zapis): Promise<void> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const tmp = path.join(root, `.${DATOTEKA}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
  try {
    const f = await open(tmp, "w", 0o600);
    try {
      await f.writeFile(vBajte(zapis));
      await f.sync();
    } finally {
      await f.close();
    }
    await zamenjajDatoteko(tmp, path.join(root, DATOTEKA));
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw e;
  }
}

let vrsta: Promise<unknown> = Promise.resolve();
function vVrsti<T>(f: () => Promise<T>): Promise<T> {
  const n = vrsta.then(f, f);
  vrsta = n.catch(() => undefined);
  return n;
}

/** Preberi-spremeni-zapisi enega procesa naenkrat (isti zaklep kot lina.lock, v svoji mapi; ostanek ubitega procesa se prevzame). Po roku napaka, nikoli brez zaklepa. */
async function zaklenjeno<T>(dir: string, f: (root: string) => Promise<T>): Promise<T> {
  const root = resolveDataDir(dir);
  const rok = performance.now() + ROK_ZAKLEPA_MS;
  let zaklep = zakleni(path.join(root, ZAKLEP));
  while (!zaklep.ok) {
    if (performance.now() > rok) throw new Error("register virov naloge je zaseden");
    await new Promise((r) => setTimeout(r, 20));
    zaklep = zakleni(path.join(root, ZAKLEP));
  }
  try {
    return await f(root);
  } finally {
    zaklep.sprosti();
  }
}

/**
 * Vpise vir in vrne njegovo oznako (isti naslov = ista oznaka, besedilo se dopise do meje). null: ni naloge, naslov ni https ali je
 * register naloge poln; orodje tedaj vrne izid brez oznake in naslov ob dostavi ni klikljiv.
 */
export function dodajVirNaloge(dir: string, nalogaId: string | undefined, naslov: string, besedilo: string, ime?: string): Promise<string | null> {
  const cist = naslov.trim();
  if (!nalogaId || !ID_NALOGE.test(nalogaId) || !veljavenNaslov(cist)) return Promise.resolve(null);
  const cistoIme = odrezi(cistNaslov(ime ?? ""), 200);
  return vVrsti(() => zaklenjeno(dir, async (root) => {
    const vse = await beri(root);
    const viri = vse[nalogaId] ?? [];
    let vir = viri.find((v) => v.naslov === cist);
    if (vir) vir.besedilo = odrezi(`${vir.besedilo}\n\n${besedilo}`, NAJVEC_ZNAKOV_VIRA);
    else {
      if (viri.length >= NAJVEC_VIROV_NALOGE) return null;
      vir = { id: `V${viri.length + 1}`, naslov: cist, ...(cistoIme ? { ime: cistoIme } : {}), besedilo: odrezi(besedilo, NAJVEC_ZNAKOV_VIRA) };
      viri.push(vir);
    }
    // zapis naloge gre na konec; najstarejse naloge odpadejo
    const { [nalogaId]: _stara, ...ostale } = vse;
    await pisi(root, Object.fromEntries([...Object.entries(ostale).slice(-(NAJVEC_NALOG - 1)), [nalogaId, viri]]));
    return vir.id;
  }));
}

export function viriNaloge(dir: string, nalogaId: string): Promise<Vir[]> {
  // branje zaklepa ne potrebuje (zapis je atomaren); karantena ga, ker je drug proces datoteko medtem lahko ze zamenjal
  return vVrsti(async () => (await beri(resolveDataDir(dir), () => zaklenjeno(dir, (root) => beri(root))))[nalogaId] ?? []);
}

export function pozabiVireNaloge(dir: string, nalogaId: string): Promise<void> {
  return vVrsti(() => zaklenjeno(dir, async (root) => {
    const { [nalogaId]: stara, ...ostale } = await beri(root);
    if (stara) await pisi(root, ostale);
  }));
}
