/**
 * Premik in preimenovanje vec datotek z eno potrditvijo (orodje premakni_datoteke) in povrnitev celega sklopa (»Razveljavi zadnje«).
 * - Cel seznam se preveri pred prvim premikom; en slab par = nic se ne premakne.
 * - Nikoli prepis: ime nastane s trdo povezavo (odpove, ce cilj obstaja), brez nje na istem disku s preimenovanjem (zgostitev je v dnevniku
 *   prej), med diski s kopijo »wx« in preverjeno zgostitvijo. Izvirno ime se odstrani sele, ko ima umaknjeni izvirnik zgostitev kopije in je
 *   na cilju se nasa datoteka.
 * - Istost datoteke presoja ena funkcija (istaDatoteka): zgostitev ali inode, nikoli samo velikost in cas.
 * - Dnevnik <podatki>/premiki/ je na disku pred vsakim premikom; mapo podatkov orodja in Kernel zavrnejo (dovoljenaPot, lina-kernel.py).
 * - »Ustavi vse« in zaveza veljata pred vsakim premikom posebej, tudi pri povrnitvi.
 * Kaj sme biti vir ali cilj, pove klicatelj (OdvPremikov.dovoli): ista pravila kot druga orodja zapisa. Komentarji brez sumnikov.
 */
import { createHash, randomBytes } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import { type FileHandle, link, lstat, mkdir, open, readdir, readFile, realpath, rmdir, unlink } from "node:fs/promises";
import path from "node:path";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import { jeWindows } from "./platforma.server.ts";
import { writeJson, zamenjajDatoteko } from "./store.server.ts";
import { presodiSPotmi, ustavljenoVse, vrataDejanja } from "./vrata-dejanj.server.ts";
import { besediloPresoje } from "./zaveza.ts";

/** Dnevnik premikov: ena datoteka v korenu podatkov, shramba varoval (IMENA_SHRAMB v zaveza.ts), da je orodja in ukazi ne morejo spremeniti. */
export const DATOTEKA_PREMIKOV = "premiki.json";
/** Toliko parov lastnik se pregleda v eni potrditvi; predogled jih pokaze vse (meja predogleda je 200 000 znakov). */
export const NAJVEC_PAROV = 100;
const NAJDALJSA_POT = 512;
const KOS = 1024 * 1024;

export type Par = { iz: string; v: string };
export type OdvPremikov = {
  /** Ali sme biti pot vir ali cilj; vrne razreseno pot. */
  dovoli: (pot: string, ustvariMape: boolean) => Promise<{ pot: string } | { napaka: string }>;
  /** Preizkus: trda povezava (drug disk, dirka) in poseg po kopiranju. */
  link?: (iz: string, v: string) => Promise<void>;
  poKopiji?: (cilj: string) => Promise<void>;
  /** Tik pred premikom para (dnevnik ze drzi »zacet«): sled urejanja kopije; neuspel par jo pusti, kot pri zapisu datoteke. */
  zacni?: (p: Par) => Promise<void>;
  /** Preizkus: povezava nazaj na izvirno ime (P5: disk brez trdih povezav). */
  linkNazaj?: (iz: string, v: string) => Promise<void>;
  /** Preizkus: sinhronizacija mape cilja po kopiji (P4). */
  syncMapo?: (mapa: string) => Promise<void>;
};
/** velikost, mtimeNs, ino/dev cilja in pri kopiji sha: po njih povrnitev ve, da datoteke po premiku ni spremenil ali zamenjal nihce.
 * »zacet« ima ino/dev izvirnika, tudi ko je sha kopije ze v dnevniku (preden izvirnik izgine): umaknjen izvirnik povrnitev prepozna po
 * inode; »premaknjen« ima ino/dev cilja. Par s sha istost presoja samo po velikosti in zgostitvi. */
type ParDnevnika = Par & { stanje: "caka" | "zacet" | "premaknjen" | "vrnjen"; umik: string; velikost: string; mtimeNs: string; ino?: string; dev?: string; sha?: string };
export type Sklop = { v: 1; id: string; naloga: string; klic: string; cas: string; mape: string[]; pari: ParDnevnika[] };
export type RazlogPremika = "zaseden" | "spremenjen" | "niVec" | "mapa" | "kopija" | "prekinjeno" | "ustavljeno" | "vrata" | "napaka";
/** zeNaMestu: pari, ki se niso nikoli premaknili (sesutje pred premikom); niso vrnjeni, so pa na izvirnem mestu. zeVrnjenih: pari, ki so
 * bili premaknjeni, zdaj pa so ze na izvirnem mestu (prejsnja povrnitev, katere zapisa v dnevnik ni bilo mogoce shraniti, ali poznejsi
 * premik; tak par ostane »premaknjen« in se ob naslednjem kliku presodi znova). */
export type IzidPovrnitve = { vrnjenih: number; zeNaMestu: number; zeVrnjenih: number; vseh: number; ostanek: Array<{ pot: string; razlog: RazlogPremika; podrobno: string }>; mape: string[] };

class NapakaPremika extends Error {
  readonly razlog: RazlogPremika;
  /** Pot za izpis v katerem koli jeziku (sporocilo je slovensko). */
  readonly pot: string;
  constructor(razlog: RazlogPremika, sporocilo: string, pot?: string) {
    super(sporocilo);
    this.razlog = razlog;
    this.pot = pot ?? (path.isAbsolute(sporocilo) ? sporocilo : "");
  }
}

let vrsta: Promise<unknown> = Promise.resolve();
/** En sklop naenkrat: povrnitev pocaka premik, ki se tece po prekinitvi naloge. */
function zaporedno<T>(delo: () => Promise<T>): Promise<T> {
  const p = vrsta.then(delo, delo);
  vrsta = p.catch(() => undefined);
  return p;
}

const st = (p: string): Promise<BigIntStats | null> =>
  lstat(p, { bigint: true }).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
const ista = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino;
const nespremenjena = (a: BigIntStats, b: BigIntStats) => ista(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs;
const primerjalna = (p: string) => (jeWindows() ? p.toLowerCase() : p);
/** Istost iz dnevnika: ino/dev, velikost, cas in pri kopiji zgostitev vsebine. */
type Istost = Pick<ParDnevnika, "ino" | "dev" | "velikost" | "mtimeNs" | "sha">;
const istostOd = (s: BigIntStats, sha?: string): Istost => ({ ino: String(s.ino), dev: String(s.dev), velikost: String(s.size), mtimeNs: String(s.mtimeNs), ...(sha ? { sha } : {}) });
/**
 * Ena presoja istosti za vse veje (umik, povrnitev, »ze na mestu«, »kopija«): zgostitev, ce je zapisana (inode kopije se spremeni ob
 * povrnitvi poznejsega premika ali ponovnem priklopu diska), sicer isti inode z enako velikostjo in casom; vzor je datoteka, s katero
 * se sme primerjati vsebina. Nikoli samo velikost in cas.
 */
async function istaDatoteka(pot: string, s: BigIntStats | null, z: Istost, vzor?: string): Promise<boolean> {
  if (!s?.isFile() || String(s.size) !== z.velikost) return false;
  if (z.sha !== undefined) return (await zgostitev(pot)) === z.sha;
  // shortcut: par brez zgostitve (trda povezava) po ponovnem priklopu zunanjega diska (nov dev) ni vec prepoznan in ostane kot »spremenila«;
  // ko bo to potrebno, na isti poti primerjaj ino brez dev
  if (z.ino !== undefined && String(s.ino) === z.ino && String(s.dev) === z.dev && String(s.mtimeNs) === z.mtimeNs) return true;
  return vzor !== undefined && (await zgostitev(vzor)) === (await zgostitev(pot));
}
/** Kopija dobi nov inode: vsak par (katera koli naloga), ki vir prepozna po inode, dobi zgostitev in prepozna tudi kopijo. */
const poVsebini = (vir: BigIntStats, sha: string) => (x: Sklop) => {
  const z = istostOd(vir);
  for (const q of x.pari) if (q.sha === undefined && (q.stanje === "premaknjen" || q.stanje === "zacet") && q.ino === z.ino && q.dev === z.dev && q.velikost === z.velikost && q.mtimeNs === z.mtimeNs) q.sha = sha;
};

/** Ime, ki ga Windows ne sprejme ali ga tiho spremeni (naprava, tok NTFS, koncna pika ali presledek). */
const slaboImeWindows = (p: string) =>
  p.slice(path.parse(p).root.length).split(/[\\/]+/).some((d) => /[<>:"|?*]|[. ]$/.test(d) || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i.test(d));

/** Preveri cel seznam brez spremembe diska. Napaka imenuje par (steje od 1). */
export async function preveriPremike(root: string, surovi: unknown, ustvariMape: boolean, dovoli: OdvPremikov["dovoli"]): Promise<{ napaka: string } | { pari: Array<Par & { st: BigIntStats }> }> {
  if (!Array.isArray(surovi) || !surovi.length) return { napaka: "Podaj seznam premikov: [{ iz, v }]." };
  if (surovi.length > NAJVEC_PAROV) return { napaka: `Prevec premikov naenkrat (${surovi.length}, najvec ${NAJVEC_PAROV}). Razdeli jih na vec klicev; lastnik potrdi vsakega.` };
  const pari: Array<Par & { st: BigIntStats }> = [];
  const vsiIzvori = new Map(surovi.map((x, i) => [primerjalna(String((x as Partial<Par> | null)?.iz)), i + 1]));
  for (const [i, x] of surovi.entries()) {
    const ne = (razlog: string) => ({ napaka: `Par ${i + 1}: ${razlog} Nic ni premaknjeno.` });
    const { iz, v } = (x ?? {}) as Partial<Par>;
    if (typeof iz !== "string" || typeof v !== "string") return ne("manjka iz ali v.");
    for (const p of [iz, v]) {
      if (p.length > NAJDALJSA_POT || Buffer.byteLength(path.basename(p)) > 255) return ne("pot ali ime je predolgo.");
      // tudi znaki brez sirine ali prazni (U+3164, U+034F, izbirniki, Braillov presledek, NBSP): lastnik jih v potrditvi ne vidi
      if (/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]|(?! )\p{Zs}/u.test(p)) return ne("pot vsebuje nevidne znake, ki jih lastnik v potrditvi ne bi videl.");
      if (jeWindows() && slaboImeWindows(p)) return ne(`imena na Windows ni mogoce uporabiti: ${p}.`);
      const d = await dovoli(p, p === v && ustvariMape);
      if ("napaka" in d) return ne(`${p}: ${d.napaka}`);
      if (path.normalize(p) !== p || /[\\/]$/.test(p)) return ne(`poti ${p} zapisi natancno (brez dvojnih in koncnih posevnic).`);
      // lastnik potrdi zapisano pot, zato mora biti enaka razreseni
      if (primerjalna(d.pot) !== primerjalna(p)) return ne(`pot ${p} vodi prek povezave; prava pot je ${d.pot}.`);
    }
    if (iz === v) return ne("izvor in cilj sta enaka.");
    if (primerjalna(iz) === primerjalna(v)) return ne("imeni se locita samo po velikosti crk; na Windows preimenuj v dveh klicih prek vmesnega imena.");
    const veriga = vsiIzvori.get(primerjalna(v));
    if (veriga) return ne(`cilj je izvor para ${veriga} (veriga ali zamenjava imen). Naredi v dveh klicih: najprej umakni ${v} na prosto ime.`);
    let s: BigIntStats | null;
    try {
      s = await st(iz);
      if (await st(v)) return ne(`cilj ze obstaja: ${v}. Datotek ne prepisujem.`);
    } catch (e) {
      return ne(`poti ni mogoce preveriti (${(e as NodeJS.ErrnoException).code ?? "napaka"}).`);
    }
    if (!s) return ne(`datoteka ne obstaja: ${iz}.`);
    if (!s.isFile()) return ne(`${iz} ni navadna datoteka (map in povezav ne premikam).`);
    if (s.nlink > 1n) return ne(`${iz} ima vec imen (trda povezava).`);
    // zaveza po paru: vrata sprejmejo najvec 160 poti naenkrat
    const z = await presodiSPotmi(root, "premakni_datoteke", "", { pisePoti: [iz, v] });
    if (z.odlocitev !== "dovoli") return ne(besediloPresoje(z));
    pari.push({ iz, v, st: s });
  }
  const izvori = new Map<string, number>();
  const cilji = new Map<string, number>();
  for (const [i, x] of pari.entries()) {
    const [iz, v] = [primerjalna(x.iz), primerjalna(x.v)];
    if (izvori.has(iz)) return { napaka: `Par ${i + 1}: ista datoteka je v seznamu dvakrat (tudi par ${izvori.get(iz)}). Nic ni premaknjeno.` };
    if (cilji.has(v)) return { napaka: `Par ${i + 1}: isti cilj kot par ${cilji.get(v)}. Nic ni premaknjeno.` };
    izvori.set(iz, i + 1);
    cilji.set(v, i + 1);
  }
  for (const [i, x] of pari.entries()) {
    for (let d = path.dirname(x.v); d !== path.dirname(d); d = path.dirname(d)) {
      if (cilji.has(primerjalna(d))) return { napaka: `Par ${i + 1}: cilj je v poti, ki je hkrati mapa drugega cilja (par ${cilji.get(primerjalna(d))}). Nic ni premaknjeno.` };
    }
  }
  return { pari };
}

/** Odstrani ime samo, ce je na njem se vedno pricakovana datoteka; preimenovanje na enolicno ime ujame zamenjavo tik pred odstranitvijo.
 * preveri: zadnja presoja umaknjene datoteke pred odstranitvijo (zgostitev kopije, cilj je se nas); napaka presoje pomeni »ne«. */
async function odstraniIme(
  pot: string, prava: BigIntStats, umik: string, povezi: (a: string, b: string) => Promise<void> = link, preveri?: (umik: string) => Promise<boolean>,
  enaka: (a: BigIntStats, b: BigIntStats) => boolean = nespremenjena,
): Promise<boolean> {
  if (await st(umik)) return false;
  await zamenjajDatoteko(pot, umik);
  const s = await st(umik);
  let ovira = "";
  if (s && enaka(s, prava) && (!preveri || (await preveri(umik).catch((e: NodeJS.ErrnoException) => ((ovira = e?.code ?? "napaka"), false))))) {
    await unlink(umik);
    return true;
  }
  // medtem je na tem imenu nekdo shranil nekaj drugega ali pa se je spremenil cilj: nazaj, ce je ime prosto (sicer ostane pod umaknjenim
  // imenom in to povemo)
  try {
    await povezi(umik, pot);
    await unlink(umik);
  } catch {
    // disk brez trdih povezav (FAT) nima preimenovanja brez prepisa: datoteka ostane pod umaknjenim imenom in to povemo; preverba, ki je
    // padla zaradi napake sistema, ne dokazuje spremembe
    throw ovira
      ? new NapakaPremika("napaka", `Datoteka ${pot} ni odstranjena, ker preverba ni uspela (${ovira}); ostala je pod imenom ${umik}.`, umik)
      : new NapakaPremika("spremenjen", `Datoteka ${pot} ni odstranjena, ker se je med premikom spremenila ona ali cilj; ostala je pod imenom ${umik}.`, umik);
  }
  // shortcut: preverba, ki pade zaradi napake sistema, po uspesni vrnitvi imena vrne samo false; umakniCilj in vrniPar (zgostitev kopije)
  // to sporocita kot spremembo, glavni klic jo loci (napakaPreverbe). Nadgradi z napako po vrnitvi imena, ce merjenje najde lazno »spremenil«.
  return false;
}

/** Zacasno ime kopije v mapi cilja: okrnjena kopija nikoli ni pod koncnim imenom; po sesutju jo povrnitev najde po imenu iz dnevnika. */
const imeKopije = (v: string, umik: string) => path.join(path.dirname(v), `${path.basename(umik)}.tmp`);

/** Pred objavo kopije: vir, kopija pod zacasnim imenom in zgostitev gredo v dnevnik; napaka ustavi premik, kopija se zavrze. */
type ZapisiKopijo = (vir: BigIntStats, kopija: BigIntStats, sha: string) => Promise<void>;

/** vir: odprt izvirnik; odpre in zapre ga premakniEno, da inode izvirnika do odlocitve o njem ostane njegov. */
export async function kopiraj(vir: FileHandle, iz: string, v: string, umik: string, prava: BigIntStats, odv: Pick<OdvPremikov, "poKopiji">, signal?: AbortSignal, zapisi?: ZapisiKopijo): Promise<{ st: BigIntStats; sha: string }> {
  const tmp = imeKopije(v, umik);
  let nasa: BigIntStats | null = null;
  let koncna = false;
  let sha = "";
  try {
    if (!nespremenjena(await vir.stat({ bigint: true }), prava)) throw new NapakaPremika("spremenjen", `Datoteka ${iz} se je med premikom spremenila.`);
    // shortcut: razsirjeni atributi in ACL se med diski ne prenesejo; ko jih lastnik potrebuje, kopiraj s sistemskim orodjem
    const cilj = await open(tmp, "wx+", 0o600);
    try {
      nasa = await cilj.stat({ bigint: true });
      const zg = createHash("sha256");
      const buf = Buffer.allocUnsafe(KOS);
      let od = 0;
      for (;;) {
        if (signal?.aborted) throw new NapakaPremika("prekinjeno", "Naloga je bila prekinjena.");
        const { bytesRead } = await vir.read(buf, 0, KOS, od);
        if (!bytesRead) break;
        zg.update(buf.subarray(0, bytesRead));
        for (let p = 0; p < bytesRead; ) p += (await cilj.write(buf, p, bytesRead - p, od + p)).bytesWritten;
        od += bytesRead;
      }
      await cilj.chmod(Number(prava.mode & 0o777n)).catch(() => undefined);
      await cilj.sync();
      await odv.poKopiji?.(tmp);
      const preverba = createHash("sha256");
      for (let p = 0; ; ) {
        const { bytesRead } = await cilj.read(buf, 0, KOS, p);
        if (!bytesRead) break;
        preverba.update(buf.subarray(0, bytesRead));
        p += bytesRead;
      }
      sha = zg.digest("hex");
      if (sha !== preverba.digest("hex")) throw new NapakaPremika("kopija", `Kopija ${v} ni enaka izvirniku.`, v);
      const zdaj = await st(iz);
      if (!zdaj || !nespremenjena(zdaj, prava)) throw new NapakaPremika("spremenjen", `Datoteka ${iz} se je med premikom spremenila.`);
      await cilj.utimes(Number(prava.atimeNs) / 1e9, Number(prava.mtimeNs) / 1e9);
      nasa = await cilj.stat({ bigint: true });
    } finally {
      await cilj.close();
    }
    // istost kopije je v dnevniku, preden dobi koncno ime: po sesutju jo povrnitev prepozna po vsebini
    await zapisi?.(prava, nasa, sha);
    try {
      // koncno ime nastane sele iz preverjene kopije; link odpove, ce ime medtem obstaja
      await link(tmp, v);
    } catch (e) {
      if (!BREZ_POVEZAVE.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
      // shortcut: cilj brez trdih povezav (FAT) dobi ime s preimenovanjem; med preverbo in njim ostane drobno okno prepisa. Nadgradi z renameat2(NOREPLACE), ko ga ima Node.
      if (await st(v)) throw Object.assign(new Error("EEXIST"), { code: "EEXIST" });
      await zamenjajDatoteko(tmp, v);
    }
    koncna = true;
    await unlink(tmp).catch(() => undefined);
    return { st: nasa, sha };
  } catch (e) {
    // izvirnik je nedotaknjen; odstrani se samo zacasna kopija, ki smo jo pravkar ustvarili mi
    const s = nasa && !koncna && (await st(tmp).catch(() => null));
    if (nasa && s && ista(s, nasa)) await unlink(tmp).catch(() => undefined);
    throw e;
  }
}

/** Datotecni sistem brez trdih povezav ali drug disk. */
const BREZ_POVEZAVE = new Set(["EXDEV", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EMLINK", "EACCES", "EISDIR", "UNKNOWN"]);

type OdvEnega = Pick<OdvPremikov, "link" | "poKopiji" | "linkNazaj" | "syncMapo">;
/** Premik ene datoteke; ob napaki ostane na izvirnem mestu. Nikoli ne prepise. Odprt vir kopije se zapre sele na koncu: inode izvirnika
 * se do odlocitve ne sprosti, zato ga ne more dobiti druga datoteka in ista(izvirnik) dokazuje izvirnik, ne lastnikove nove datoteke. */
export async function premakniEno(iz: string, v: string, umik: string, prava: BigIntStats, odv: OdvEnega, signal?: AbortSignal, zapisi?: ZapisiKopijo): Promise<{ st: BigIntStats; sha?: string }> {
  const odprti: FileHandle[] = [];
  try {
    return await premakniOdprto(iz, v, umik, prava, odv, odprti, signal, zapisi);
  } finally {
    for (const f of odprti) await f.close().catch(() => undefined);
  }
}

async function premakniOdprto(
  iz: string, v: string, umik: string, prava: BigIntStats, odv: OdvEnega, odprti: FileHandle[], signal?: AbortSignal, zapisi?: ZapisiKopijo,
): Promise<{ st: BigIntStats; sha?: string }> {
  let cilj: BigIntStats;
  let sha: string | undefined;
  // kopija ali izvirnik se odstrani samo z zapisano zgostitvijo (velikost, cas in ctime ne zadoscajo: mmap, FAT, touch -r)
  const vsebina = async (u: string) => sha === undefined || (await zgostitev(u)) === sha;
  // nas cilj sme izginiti samo, ce je se nasa nespremenjena datoteka (preverba in umik s preverbo po preimenovanju); kopija, ki jo je kdo po
  // objavi spremenil, ostane in jo imenujemo
  // kopije (ali drugega imena), ki je zaradi napake sistema ni mogoce preveriti ali odstraniti, ne razglasimo za spremenjeno: ostane in
  // sporocilo to pove
  const ovira = (e: unknown, kje = ""): never => {
    if (e instanceof NapakaPremika) throw e;
    const koda = (e as NodeJS.ErrnoException)?.code ?? "napaka";
    throw new NapakaPremika("napaka", `Izvirnik ${iz} ostane na svojem mestu; na mestu ${v}${kje} je morda ostala moja kopija, ki je nisem mogla preveriti ali odstraniti (${koda}).`, koda);
  };
  const umakniCilj = async () => {
    const skrito = path.join(path.dirname(v), path.basename(umik));
    const zdaj = await st(v).catch((e) => ovira(e));
    const nas = !!zdaj && (await istaDatoteka(v, zdaj, istostOd(cilj, sha)).catch((e) => ovira(e)));
    if (!(nas && (await odstraniIme(v, cilj, skrito, link, vsebina).catch((e) => ovira(e, ` ali pod imenom ${skrito}`)))) && (await st(v).catch((e) => ovira(e)))) {
      throw new NapakaPremika("zaseden", `Datoteka na mestu ${v} se je medtem spremenila in ostane; izvirnik ${iz} ostane na svojem mestu.`, v);
    }
  };
  try {
    let povezana = true;
    let koda = "";
    try {
      await (odv.link ?? link)(iz, v);
    } catch (e) {
      koda = (e as NodeJS.ErrnoException).code ?? "";
      if (!BREZ_POVEZAVE.has(koda)) throw e;
      povezana = false;
    }
    if (povezana) {
      const s = await st(v).catch((e) => ovira(e));
      if (!s?.isFile() || !ista(s, prava)) {
        // izvirnik je ostal (isti inode): spremenil se je cilj (lastnik je takoj po povezavi zamenjal ali odnesel datoteko ali mapo cilja);
        // tuje datoteke ne odstranjujemo, nase drugo ime je ostalo tam, kamor je slo
        const a = await st(iz).catch(() => undefined);
        if (a && ista(a, prava)) {
          throw new NapakaPremika("zaseden", `Mesto ${v} se je med premikom spremenilo; izvirnik ${iz} ostane na svojem mestu${a.nlink > prava.nlink ? `, drugo ime, ki sem ga ustvarila na mestu ${v}, pa je zdaj drugje (datoteka ima dve imeni)` : ""}.`, v);
        }
        // na izvirnem imenu je bila ze druga datoteka: odstrani samo dodatno ime, ce to ni njeno edino
        if (s && s.nlink > 1n) await unlink(v);
        throw new NapakaPremika("spremenjen", `Datoteka ${iz} se je med premikom spremenila.`);
      }
      cilj = s;
    } else if (koda !== "EXDEV" && (await st(path.dirname(v)))?.dev === prava.dev) {
      // isti disk brez trdih povezav (FAT): preimenovanje ohrani inode, cas, pravice in vsebino, brez kopije in brez okna, v katerem bi
      // lastnikov zapis ostal samo v izvirniku. Zgostitev gre v dnevnik prej: inode na FAT se po ponovnem priklopu spremeni, povrnitev pa
      // datoteko prepozna po vsebini.
      sha = await zgostitev(iz);
      await zapisi?.(prava, prava, sha);
      const zdaj = await st(iz);
      if (!zdaj || !nespremenjena(zdaj, prava)) throw new NapakaPremika("spremenjen", `Datoteka ${iz} se je med premikom spremenila.`);
      // shortcut: med preverbo cilja in preimenovanjem ostane enako drobno okno prepisa kot pri objavi kopije (kopiraj); nadgradi z renameat2(NOREPLACE)
      if (await st(v)) throw Object.assign(new Error("EEXIST"), { code: "EEXIST" });
      await zamenjajDatoteko(iz, v);
      return { st: prava, sha };
    } else {
      const vir = await odpriBrezPovezave(iz, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
      odprti.push(vir);
      ({ st: cilj, sha } = await kopiraj(vir, iz, v, umik, prava, odv, signal, zapisi));
      // ime kopije mora biti trajno, preden izvirnik izgine (izpad napajanja); Windows map ne sinhronizira
      if (!jeWindows()) {
        try {
          await (odv.syncMapo ?? syncMapo)(path.dirname(v));
        } catch (e) {
          // shortcut: mapa, ki je ni mogoce odpreti ali je sistem ne sinhronizira (omrezni pogon), ostane brez fsync; kopija je ze cela
          if (!MAPA_BREZ_SYNC.has((e as NodeJS.ErrnoException).code ?? "")) {
            // prava napaka (EIO): nasa kopija ne sme ostati pod koncnim imenom, izvirnik je nedotaknjen
            await umakniCilj();
            throw e;
          }
        }
      }
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new NapakaPremika("zaseden", `Cilj ${v} je medtem nastal; ne prepisujem ga.`);
    throw e;
  }
  let odstranjena = false;
  let napakaPreverbe = "";
  try {
    // pred odstranitvijo izvirnika: umaknjeni izvirnik ima se vsebino kopije in na cilju je se nasa datoteka (zamenjan ali izbrisan cilj =
    // izvirnik ostane)
    // shortcut: med zadnjo preverbo cilja (lstat) in unlink umaknjenega izvirnika ostane okno ene sistemske operacije; lastnikova zamenjava
    // ali izbris cilja v njem ima isti izid kot takoj po atomskem preimenovanju. Nadgradi s preverbo po unlink in vrnitvijo izvirnika iz
    // odprtega vira (pot kopije), ce bo merjenje pokazalo zadetke zunaj generatorja.
    odstranjena = await odstraniIme(iz, prava, umik, odv.linkNazaj, (u) =>
      (async () => (await vsebina(u)) && !!(await st(v).then((c) => c && nespremenjena(c, cilj))))().catch((e: NodeJS.ErrnoException) => {
        napakaPreverbe = e?.code ?? "napaka";
        throw e;
      }));
  } catch (e) {
    // izvirnega imena ni mogoce umakniti (npr. odprta datoteka na Windows): cilj gre samo, ce izvirnik dokazano stoji; mapa izvora, ki je
    // ni mogoce pogledati (pravice), ne dokazuje nicesar
    const a = await st(iz).catch(() => undefined);
    if (a && nespremenjena(a, prava)) {
      await umakniCilj();
      throw e;
    }
    if (e instanceof NapakaPremika) throw e;
    throw new NapakaPremika("kopija", `Datoteka je na mestu ${v}, izvirnega imena ${iz} pa ni bilo mogoce urediti (${(e as NodeJS.ErrnoException).code ?? "napaka"}); ostala je morda tudi tam ali pod imenom ${umik}.`, v);
  }
  if (!odstranjena) {
    // ista datoteka (trda povezava), spremenjena na mestu: nase dodatno ime gre z umikom in preverbo, ker ga lahko lastnik tik pred tem
    // zamenja s svojo datoteko (ta ostane) ali izbrise izvirnik (potem ostane kot zadnje ime); sporocilo pove, kje je datoteka
    // cilj, ki ga ni mogoce pogledati (pravice), ne dokazuje nicesar: undefined
    const [a, b] = [await st(iz), await st(v).catch(() => undefined)];
    if (a && b && ista(a, b)) {
      // shortcut: med preverbo nlink in unlink ostane okno ene operacije (lastnik izvirnik izbrise: izid je enak izbrisu po koncani
      // vrnitvi); nadgradi skupaj z oknom zgoraj
      // dodatno ime iste datoteke: dovolj je istost inode (vsebina je pod obema imenoma ista), lastnikov dopis ga ne zadrzi
      await odstraniIme(v, b, path.join(path.dirname(v), path.basename(umik)), link, async (u) => ((await st(u))?.nlink ?? 0n) > 1n, ista);
      const [x, y] = [await st(iz).catch(() => null), await st(v).catch(() => null)];
      const [naIz, naV] = [!!x && ista(x, a), !!y && ista(y, a)];
      throw new NapakaPremika("spremenjen", `Datoteka ${iz} se je med premikom spremenila${naIz ? "; ostane na izvirnem mestu" : ""}${naV ? `${naIz ? " in je tudi" : "; zdaj je"} na mestu ${v}` : ""}.`);
    }
    // izvirnik (isti inode, ki ga drzi odprt vir) se je po kopiji spremenil ali pa cilja ni vec: izvirnik ostane, zastarela kopija gre
    // (umakniCilj odstrani samo dokazano naso)
    if (a && ista(a, prava)) {
      await umakniCilj();
      // preverba, ki je padla zaradi napake sistema, ali cilj, ki ga ni bilo mogoce pogledati, ne dokazujeta spremembe
      if (napakaPreverbe || b === undefined) {
        throw new NapakaPremika("napaka", `Izvirnik ${iz} ostane na svojem mestu; premika nisem dokoncala${napakaPreverbe ? `, ker preverba pred odstranitvijo izvirnika ni uspela (${napakaPreverbe})` : ""}.`, napakaPreverbe || "napaka");
      }
      throw new NapakaPremika("spremenjen", b ? `Datoteka ${iz} se je med premikom spremenila; ostane na izvirnem mestu.` : `Datoteka na mestu ${v} je med premikom izginila; izvirnik ${iz} ostane na svojem mestu.`);
    }
    throw new NapakaPremika("spremenjen", `Na mestu ${iz} je medtem nastala nova datoteka in ostane tam; prejsnja je na ${v}.`);
  }
  return { st: cilj, sha };
}

// shortcut: sklopi se ne brisejo (nekaj kB na sklop); ce jih je kdaj na tisoce, dodaj obrezovanje starih, ze vrnjenih
/** Surovi zapisi dnevnika (preverjeni so samo zapisi naloge, da pokvarjen tuj zapis ne ustavi vseh nalog). */
async function vsiSklopi(root: string): Promise<unknown[]> {
  const surovo = await readFile(path.join(root, DATOTEKA_PREMIKOV), "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (surovo === null) return [];
  const d = JSON.parse(surovo) as { v?: unknown; sklopi?: unknown };
  if (d?.v !== 1 || !Array.isArray(d.sklopi)) throw new Error("Dnevnik premikov je pokvarjen.");
  return d.sklopi;
}
/** Meja dnevnika: cel dnevnik se zapise ob vsakem paru (100 parov = 100 zapisov), zato mora ostati majhen (~0,4 MB). */
export const NAJVEC_PAROV_DNEVNIKA = 1000;
const ZADNJIH_NALOG = 10;
/**
 * Obreze dnevnik nad mejo: najprej najstarejse sklope brez cesar koli za vrniti, nato najstarejse sklope starejsih nalog. Nikoli sklopa
 * z nedokoncanim parom (»zacet«: dokaz sesutja) in nikoli vrnljivega sklopa zadnjih ZADNJIH_NALOG nalog (po zadnjem dejanju); pokvarjen
 * zapis ostane.
 */
function obrezi(vsi: unknown[], ohrani: string): unknown[] {
  const pari = (x: unknown) => (jeSklop(x) ? x.pari.length : 0);
  let skupaj = vsi.reduce((a: number, x) => a + pari(x), 0);
  if (skupaj <= NAJVEC_PAROV_DNEVNIKA) return vsi;
  const naloge = [...new Set(vsi.filter(jeSklop).map((x) => x.naloga).reverse())].slice(0, ZADNJIH_NALOG);
  const vrnljiv = (x: Sklop) => x.pari.some((p) => p.stanje === "premaknjen");
  // vrstni red nalog je cas zadnjega dejanja: najnovejsi sklop naloge ostane, dokler ima kaj za vrniti (sicer bi jo naslednje obrezovanje stelo za staro)
  const zadnji = new Map(vsi.filter(jeSklop).map((x) => [x.naloga, x]));
  const casNaloge = (x: Sklop) => zadnji.get(x.naloga) === x && naloge.includes(x.naloga) && vsi.some((y) => jeSklop(y) && y !== x && y.naloga === x.naloga && vrnljiv(y));
  const ven = new Set<unknown>();
  for (const smeVen of [(x: Sklop) => !vrnljiv(x) && !casNaloge(x), (x: Sklop) => !naloge.includes(x.naloga)]) {
    for (const x of vsi) {
      if (skupaj <= NAJVEC_PAROV_DNEVNIKA) break;
      if (!jeSklop(x) || ven.has(x) || x.id === ohrani || x.pari.some((p) => p.stanje === "zacet") || !smeVen(x)) continue;
      ven.add(x);
      skupaj -= x.pari.length;
    }
  }
  return vsi.filter((x) => !ven.has(x));
}
/** Zapis sklopa (atomicno, cel dnevnik); klicano samo v zaporedno(), zato brez izgubljenih sprememb. popravi velja za vse sklope. */
const shrani = async (root: string, s: Sklop, popravi?: (x: Sklop) => void) => {
  const vsi = await vsiSklopi(root);
  if (popravi) for (const x of [s, ...vsi]) if (x === s || (jeSklop(x) && x.id !== s.id)) popravi(x as Sklop);
  const i = vsi.findIndex((x) => (x as Sklop | null)?.id === s.id);
  if (i < 0) vsi.push(s);
  else vsi[i] = s;
  await writeJson(root, DATOTEKA_PREMIKOV, { v: 1, sklopi: obrezi(vsi, s.id) });
};
const jeSklop = (x: unknown): x is Sklop => {
  const s = x as Sklop;
  const niz = (...v: unknown[]) => v.every((y) => typeof y === "string");
  return !!s && s.v === 1 && niz(s.id, s.naloga, s.klic, s.cas) && Array.isArray(s.mape) && niz(...s.mape) && Array.isArray(s.pari) &&
    s.pari.every((p) => niz(p?.iz, p?.v, p?.umik) && [p.ino, p.dev].every((x) => x === undefined || /^\d+$/.test(x)) && (p.sha === undefined || /^[0-9a-f]{64}$/.test(p.sha)) && /^\d+$/.test(p.velikost) && /^\d+$/.test(p.mtimeNs) && ["caka", "zacet", "premaknjen", "vrnjen"].includes(p.stanje) && /^\.lina-premik-[0-9a-f]+-\d+$/.test(p.umik));
};

/** Sklopi naloge od najstarejsega. Vrze ob pokvarjenem zapisu: klicatelj ne sme sklepati, da premika ni bilo. */
export async function sklopiNaloge(root: string, naloga: string): Promise<Sklop[]> {
  const moji = (await vsiSklopi(root)).filter((s) => (s as Sklop | null)?.naloga === naloga);
  if (!moji.every((s) => jeSklop(s) && s.id.startsWith(`${naloga}_`))) throw new Error("Dnevnik premikov je pokvarjen.");
  return (moji as Sklop[]).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const vrataPara = async (root: string, p: Par) => {
  const v = await vrataDejanja(root, "orkestrator", "premakni_datoteke", "", { pisePoti: [p.iz, p.v] });
  if (v.odlocitev !== "dovoli") throw new NapakaPremika(v.ustavljeno ? "ustavljeno" : "vrata", v.besedilo);
};
const zakaj = (e: unknown) => (e instanceof NapakaPremika ? e.message : `Premik ni uspel (${(e as NodeJS.ErrnoException)?.code ?? "napaka"}).`);
/** Seznam za izid orodja: do meje ovojnice, ostanek je prestet (dnevnik ima vse). */
const seznam = (x: Par[]) => {
  let n = 0;
  const gre = x.findIndex((p) => (n += p.iz.length + p.v.length + 6) > 3000);
  return (gre < 0 ? x : x.slice(0, gre)).map((p) => `- ${p.iz} → ${p.v}`).join("\n") + (gre >= 0 ? `\n(in se ${x.length - gre} drugih)` : "");
};

/** Izvede potrjen seznam. Ob napaki se ustavi in pove, kaj je premaknjeno; premaknjeno ostane v dnevniku za povrnitev sklopa. */
export function premakni(
  root: string,
  surovi: unknown,
  k: { nalogaId: string; klicId: string; ustvariMape: boolean; signal?: AbortSignal },
  odv: OdvPremikov,
): Promise<{ ok: true; rezultat: string } | { ok: false; napaka: string }> {
  return zaporedno(async () => {
    const pred = await preveriPremike(root, surovi, k.ustvariMape, odv.dovoli);
    if ("napaka" in pred) return { ok: false, napaka: pred.napaka };
    if (!/^[\w-]{1,64}$/.test(k.nalogaId)) return { ok: false, napaka: "Premik je mogoc samo v nalogi." };
    const hex = randomBytes(8).toString("hex");
    const cas = new Date().toISOString();
    const sklop: Sklop = {
      v: 1, id: `${k.nalogaId}_${cas.replace(/\D/g, "")}_${hex}`, naloga: k.nalogaId, klic: k.klicId, cas, mape: [],
      pari: pred.pari.map((p, i) => ({ iz: p.iz, v: p.v, stanje: "caka", umik: `.lina-premik-${hex}-${i}`, velikost: String(p.st.size), mtimeNs: String(p.st.mtimeNs) })),
    };
    let vzrok: string | null = null;
    let zapisan = false;
    for (const [i, p] of sklop.pari.entries()) {
      try {
        if (k.signal?.aborted) throw new NapakaPremika("prekinjeno", "Naloga je bila prekinjena.");
        for (const pot of [p.iz, p.v]) {
          const d = await odv.dovoli(pot, pot === p.v && k.ustvariMape);
          if ("napaka" in d || primerjalna(d.pot) !== primerjalna(pot)) throw new NapakaPremika("mapa", `Pot ${pot} ni vec dovoljena${"napaka" in d ? `: ${d.napaka}` : "."}`);
        }
        await vrataPara(root, p);
        const vir = pred.pari[i]!.st;
        Object.assign(p, istostOd(vir)); // »zacet« po sesutju prepozna izvirnik po inode
        p.stanje = "zacet";
        await shrani(root, sklop); // dnevnik pred premikom; brez njega premika ni
        zapisan = true;
        await odv.zacni?.(p);
        if (k.ustvariMape) {
          const prva = await mkdir(path.dirname(p.v), { recursive: true, mode: 0o755 });
          if (prva) for (let d = path.dirname(p.v); ; d = path.dirname(d)) { sklop.mape.push(d); if (primerjalna(d) === primerjalna(prva) || d === path.dirname(d)) break; }
        }
        if (primerjalna(await realpath(path.dirname(p.v))) !== primerjalna(path.dirname(p.v))) throw new NapakaPremika("mapa", `Mapa cilja ${p.v} je medtem postala povezava.`);
        // »zacet« obdrzi ino/dev izvirnika (po njem povrnitev loci umaknjen spremenjen izvirnik od druge datoteke), kopijo prepozna po sha
        const cilj = await premakniEno(p.iz, p.v, path.join(path.dirname(p.iz), p.umik), vir, odv, k.signal, async (izvor, _kopija, sha) => {
          p.sha = sha;
          await shrani(root, sklop, poVsebini(izvor, sha));
        });
        p.stanje = "premaknjen";
        Object.assign(p, istostOd(cilj.st, cilj.sha));
      } catch (e) {
        vzrok = zakaj(e);
        // »zacet« ostane, dokler disk ne pokaze, da se ta par ni premaknil: cilja ni (izvirnik izgine sele po objavi cilja) ali pa izvirnik
        // stoji in na cilju ni nase datoteke. Pot, ki je ni mogoce pogledati (undefined), ne dokazuje nicesar; izvirnika, ki ga dokazano ni
        // na mestu, povrnitev isce pod umaknjenim imenom.
        // Umaknjeno ime iz dnevnika (izvirnik ali kopija pod skritim imenom) je dokaz, da par ni samo »caka«.
        // shortcut: ce je Lina izvirnik ze umaknila, mape izvora ni mogoce pogledati in je lastnik cilj vmes izbrisal, ostane izvirnik pod
        // skritim imenom brez povrnitve (trojna napaka); nadgradi, ko premakniEno sporoci, ali je izvirnik ze umaknila
        const [a, b] = await Promise.all([st(p.iz).catch(() => undefined), st(p.v).catch(() => undefined)]);
        const skrit = (await Promise.all([p.iz, p.v].map((x) => st(path.join(path.dirname(x), p.umik)).catch(() => undefined)))).some(Boolean);
        if (p.stanje === "zacet" && a !== null && !skrit && (b === null || (a && b && !(ista(b, pred.pari[i]!.st) || (await istaDatoteka(p.v, b, p).catch(() => true)))))) p.stanje = "caka";
        break;
      }
    }
    const narejeni = sklop.pari.filter((p) => p.stanje === "premaknjen");
    // konec sklopa (tudi ko je vsak par padel nazaj na »caka«: na disku je sicer ostal »zacet«); ce zapis ne uspe, povrnitev presodi po disku
    if (zapisan || sklop.mape.length) await shrani(root, sklop).catch(() => undefined);
    if (!vzrok) return { ok: true, rezultat: `Premaknjenih datotek: ${narejeni.length}.\n${seznam(narejeni)}` };
    // nove mape, ki so ostale prazne (tudi mapa s samimi praznimi novimi mapami), lastnik vidi v izidu; Lina jih ne odstranjuje
    const prazne: string[] = [];
    for (const m of [...sklop.mape].sort((x, y) => y.length - x.length)) if ((await readdir(m).catch(() => ["?"])).every((e) => prazne.includes(path.join(m, e)))) prazne.push(m);
    const mape = prazne.length ? `\nPrazne mape, ki sem jih ustvarila, ostanejo:\n${prazne.map((m) => `- ${m}`).join("\n")}` : "";
    if (!sklop.pari.some((p) => p.stanje !== "caka")) return { ok: false, napaka: `Nic ni premaknjeno. ${vzrok}${mape}` };
    // »zacet« ostane samo, ce disk ne dokazuje, da se par ni premaknil (izvirnika morda ni vec na izvirnem imenu): ni »Ni premaknjeno«
    const [zaceti, ostali] = [sklop.pari.filter((p) => p.stanje === "zacet"), sklop.pari.filter((p) => p.stanje === "caka")];
    return {
      ok: false,
      napaka: `${DELNO_PREMAKNJENO}: ${narejeni.length} od ${sklop.pari.length}. ${vzrok}${zaceti.length ? `\nNedokoncano (»Razveljavi zadnje« po disku presodi, kaj vrne):\n${seznam(zaceti)}` : ""}` +
        `${narejeni.length ? `\nPremaknjeno:\n${seznam(narejeni)}` : ""}${ostali.length ? `\nNi premaknjeno:\n${seznam(ostali)}` : ""}${mape}\nLastnik lahko premaknjeno vrne z »Razveljavi zadnje«.`,
    };
  });
}
export const DELNO_PREMAKNJENO = "DELNO PREMAKNJENO";

/** Zgostitev navadne datoteke brez sledenja povezavi (povezava ali cev namesto datoteke vrze, nikoli ni »enaka«). */
export const zgostitev = async (pot: string) => {
  const f = await odpriBrezPovezave(pot, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    if (!(await f.stat()).isFile()) throw Object.assign(new Error(`${pot} ni navadna datoteka`), { code: "EINVAL" });
    const h = createHash("sha256");
    for await (const kos of f.createReadStream({ autoClose: false })) h.update(kos as Buffer);
    return h.digest("hex");
  } finally {
    await f.close();
  }
};
const MAPA_BREZ_SYNC = new Set(["EINVAL", "ENOTSUP", "EOPNOTSUPP", "EACCES", "EPERM", "EISDIR"]);
async function syncMapo(mapa: string): Promise<void> {
  const m = await open(mapa, "r");
  await m.sync().finally(() => m.close());
}

/** Vrne en par po stanju na disku (dnevnik po sesutju ve samo, da se je premik zacel). false = par se ni premaknil ali je ze na izvirnem mestu. */
async function vrniPar(root: string, p: ParDnevnika, odv: OdvPremikov, zapisi: ZapisiKopijo): Promise<boolean> {
  for (const pot of [p.v, p.iz]) {
    const d = await odv.dovoli(pot, false);
    if ("napaka" in d || primerjalna(d.pot) !== primerjalna(pot)) throw new NapakaPremika("mapa", "napaka" in d ? d.napaka : "");
  }
  // pospravljanje dodatnih imen po sesutju: samo »Ustavi vse« (zaveza bi dve imeni iste datoteke zavrnila); premik gre spodaj skozi polna vrata
  if (await ustavljenoVse(root)) throw new NapakaPremika("ustavljeno", "");
  const [umikIz, umikV] = [path.join(path.dirname(p.iz), p.umik), path.join(path.dirname(p.v), p.umik)];
  // sesutje med kopiranjem: okrnjena kopija pod nasim zacasnim imenom (samo nase ime iz dnevnika)
  for (const tmp of new Set([imeKopije(p.v, p.umik), imeKopije(p.iz, p.umik)])) if ((await st(tmp))?.isFile()) await unlink(tmp);
  let [iz, v] = [await st(p.iz), await st(p.v)];
  // sesutje med odstranitvijo imena: umaknjeno ime je drugo ime iste datoteke ali izvirnik ze preverjene kopije
  for (const umik of new Set([umikIz, umikV])) {
    const u = await st(umik);
    if (!u) continue;
    const druga = v ? p.v : iz ? p.iz : null;
    if (!druga) {
      await vrataPara(root, { iz: umik, v: p.iz });
      await izvornaMapa(p.iz);
      await premakniEno(umik, p.iz, `${umik}0`, u, odv, undefined, zapisi);
      return true;
    }
    // druga datoteka se tik pred odstranitvijo umaknjenega imena preveri znova (lastnik jo je lahko vmes zamenjal: potem umaknjeno ime ni
    // odvec); ostane okno ene operacije kot pri premiku (shortcut zgoraj)
    if ((await istaDatoteka(umik, u, istostOd((v ?? iz)!), druga)) && (await st(druga).then((d) => !!d && nespremenjena(d, (v ?? iz)!), () => false))) {
      await unlink(umik);
      continue;
    }
    // umaknjena datoteka (spremenjena ali druga) se vrne na svoje prosto ime: z izvora na izvor, s cilja na cilj; v skupni mapi na cilj
    // samo dokazano premaknjena datoteka (isti inode); sicer ostane in jo imenujemo
    const ime = !iz && umik === umikIz ? p.iz
      : !v && umik === umikV && (umikIz !== umikV || (p.stanje === "premaknjen" && String(u.ino) === p.ino && String(u.dev) === p.dev)) ? p.v : null;
    if (!ime) throw new NapakaPremika("spremenjen", umik);
    await vrataPara(root, { iz: umik, v: ime });
    await premakniEno(umik, ime, `${umik}0`, u, odv, undefined, zapisi);
    // zastarela kopija na drugem mestu gre samo pri paru z zgostitvijo, ce je umaknjena datoteka tista iz dnevnika (isti inode, spremenjena)
    // in je kopija dokazano nasa; pri trdi povezavi ali drugi (lastnikovi) datoteki je tam lahko edina prejsnja vsebina
    const drugo = ime === p.iz ? p.v : p.iz;
    const k = await st(drugo);
    if (p.sha !== undefined && String(u.ino) === p.ino && String(u.dev) === p.dev && k && (await istaDatoteka(drugo, k, p))) {
      if (!(await odstraniIme(drugo, k, path.join(path.dirname(drugo), p.umik), link, async (x) => (await zgostitev(x)) === p.sha))) throw new NapakaPremika("spremenjen", "");
      if (ime === p.iz) return true;
      throw new NapakaPremika("spremenjen", "");
    }
    [iz, v] = [await st(p.iz), await st(p.v)];
  }
  [iz, v] = [await st(p.iz), await st(p.v)];
  // prazna mapa, ki jo je ustvarila Lina (mape sklopov), na izvirnem imenu povrnitve ne zapre: rmdir odstrani samo prazno
  if (iz?.isDirectory() && (await vsiSklopi(root)).some((x) => jeSklop(x) && x.mape.some((m) => primerjalna(m) === primerjalna(p.iz))) && (await rmdir(p.iz).then(() => true, () => false))) iz = await st(p.iz);
  const nasa = async (pot: string, s: BigIntStats | null) => !!s && (await istaDatoteka(pot, s, p));
  if (!v) {
    // ze na izvirnem mestu; par, ki se ni premaknil (»zacet« po sesutju pred premikom), tudi ce ga je lastnik vmes urejal ali na njegovo
    // ime postavil povezavo
    if (iz && (p.stanje === "zacet" ? !iz.isDirectory() : iz.isFile() && (await nasa(p.iz, iz)))) return false;
    throw new NapakaPremika("niVec", "");
  }
  if (iz && ista(iz, v)) {
    if (!(await odstraniIme(p.v, v, umikV))) throw new NapakaPremika("spremenjen", "");
    return true;
  }
  const nasV = await nasa(p.v, v);
  if (!iz) {
    if (!nasV) throw new NapakaPremika("spremenjen", "");
    await vrataPara(root, p);
    await izvornaMapa(p.iz);
    await premakniEno(p.v, p.iz, umikV, v, odv, undefined, zapisi);
    return true;
  }
  const nasIz = await nasa(p.iz, iz);
  // na obeh mestih je dokazano enaka vsebina in ena od datotek je nasa (sesutje med diskoma): odvecna kopija na cilju gre, izvirnik ostane
  if ((nasV || nasIz) && (await istaDatoteka(p.v, v, istostOd(iz), p.iz))) {
    await vrataPara(root, p);
    if (!(await odstraniIme(p.v, v, umikV))) throw new NapakaPremika("spremenjen", "");
    return true;
  }
  // »zacet« s kopijo na cilju in izvirnikom (inode iz dnevnika), ki ga je lastnik po sesutju urejal naprej: izvirnik je na mestu, tu je kopija.
  // shortcut: po sesutju zastarela kopija ostane, ker inode brez odprtega vira ni dokaz (po izbrisu ga dobi lahko nova datoteka); nadgradi z
  // rojstnim casom (birthtimeNs) v dnevniku, kjer ga disk hrani
  if (nasIz || (p.stanje === "zacet" && nasV && String(iz.ino) === p.ino && String(iz.dev) === p.dev)) throw new NapakaPremika("kopija", p.iz);
  throw new NapakaPremika("zaseden", p.iz);
}

/** Izvorna mapa, ki jo je lastnik po premiku izbrisal, nastane znova; najglobji obstojeci prednik mora biti mapa brez povezave na poti
 * (lstat in realpath), sicer razlog »mapa« s potjo. */
async function izvornaMapa(pot: string): Promise<void> {
  const m = path.dirname(pot);
  let d = m;
  while (!(await st(d)) && d !== path.dirname(d)) d = path.dirname(d);
  if (d === m) return;
  // povezava na poti (tudi d sam) da drugo realno pot; datoteka namesto mape ustavi mkdir (ENOTDIR)
  if (primerjalna(await realpath(d)) !== primerjalna(d)) throw new NapakaPremika("mapa", m, m);
  await mkdir(m, { recursive: true, mode: 0o755 });
  if (primerjalna(await realpath(m)) !== primerjalna(m)) throw new NapakaPremika("mapa", m, m);
}

/** Datoteko na p.iz je tja premaknil poznejsi premik (sklop za s v dnevniku), ki se ni vrnjen: par s je tam le slucajno. */
async function poznejsiNaMestu(root: string, s: Sklop, p: ParDnevnika): Promise<boolean> {
  const vsi = (await vsiSklopi(root)).filter(jeSklop);
  const zdaj = await st(p.iz);
  for (const x of vsi.slice(vsi.findIndex((y) => y.id === s.id) + 1)) {
    for (const q of x.pari) if (primerjalna(q.v) === primerjalna(p.iz) && (q.stanje === "premaknjen" || q.stanje === "zacet") && (await istaDatoteka(p.iz, zdaj, q))) return true;
  }
  return false;
}

/** Vrne premaknjene datoteke sklopa v obratnem redu; vsako, ki je ne sme ali ne more, pusti in nasteje. */
export function povrniSklop(root: string, sklop: Pick<Sklop, "id" | "naloga">, odv: OdvPremikov): Promise<IzidPovrnitve> {
  return zaporedno(async () => {
    const s = (await sklopiNaloge(root, sklop.naloga)).find((x) => x.id === sklop.id);
    if (!s) throw new Error("Dnevnika premika ni.");
    const pari = s.pari.filter((p) => p.stanje !== "caka" && p.stanje !== "vrnjen");
    const izid: IzidPovrnitve = { vrnjenih: 0, zeNaMestu: 0, zeVrnjenih: 0, vseh: pari.length, ostanek: [], mape: [] };
    const zapisi: ZapisiKopijo = (vir, _kopija, sha) => shrani(root, s, poVsebini(vir, sha));
    for (const p of [...pari].reverse()) {
      try {
        const bil = p.stanje;
        const vrnjen = await vrniPar(root, p, odv, zapisi);
        if (vrnjen) izid.vrnjenih++;
        else if (bil === "premaknjen") izid.zeVrnjenih++;
        else izid.zeNaMestu++;
        // slucajno ze na mestu ni trajno »vrnjen«: par ostane vrnljiv in naslednji klik ga presodi znova po disku
        if (!vrnjen && bil === "premaknjen" && (await poznejsiNaMestu(root, s, p).catch(() => false))) continue;
        p.stanje = "vrnjen";
        await shrani(root, s).catch(() => undefined);
      } catch (e) {
        const n = e as NodeJS.ErrnoException;
        izid.ostanek.unshift({ pot: p.v, razlog: e instanceof NapakaPremika ? e.razlog : "napaka", podrobno: e instanceof NapakaPremika ? e.pot : (n.code ?? "") });
      }
    }
    // map ne odstranjujem (brez brisanja); prazne, ki jih je ustvaril premik, samo imenujem. Izjema je prazna Linina mapa na izvirnem imenu
    // para, ki bi povrnitev sicer zaprla (vrniPar).
    for (const m of s.mape) if (!(await readdir(m).catch(() => ["x"])).length) izid.mape.push(m);
    return izid;
  });
}
