import { execFile } from "node:child_process";
import { zaznajVbrizg } from "./vbrizg.ts";
import { NAJVEC_SAMODEJNIH_NADALJEVANJ, odlocitevSamopopravila, type OdlocitevSamopopravila, type VzrokZastoja, type ZakajNeSama } from "./samopopravilo.ts";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { lstat, mkdir, readdir, readFile, stat, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { namenCilja, naslovBrezDejanja, nedokazano, opombaBrezUcinka, prosnjaZaDejanje, smeOpomniti, ucinkiZaNaprej, zOdgovori, type SporociloLastnika, type UcinkiNaloge } from "./namen-cilja.ts";
import { IME_ZAKLJUCKA, jeProgramerskaNaloga, PRIVZETI_PRORACUN, type IzjavaDelavca, type Proracun } from "./orkestrator.ts";
import { podpisStanja, type StanjeNaloge } from "./orkestrator.server.ts";
import { samoBere } from "./ponavljanje.ts";
import { oblika } from "./ponavljanje-besede.ts";
import { brezStresic } from "./ponavljanje-cas.ts";
import { znotrajPoti } from "./pot-znotraj.ts";
import { jeKorenNalog } from "./pregled-projekta.server.ts";
import { POTRDITEV_RE } from "./ukaz-zagona.ts";
import {
  ID_PROJEKTA_RE,
  NAJVEC_NAROCILA,
  NAJVEC_DOKAZOV,
  NAJVEC_IZPISA_DOKAZA,
  jedroPadca,
  padliPreizkusi,
  skrajsajIzpis,
  vzrokPadcaUkaza,
  NAJVEC_MERIL,
  NAJVEC_POSKUSOV_KORAKA,
  NAJVEC_SPOROCIL_LASTNIKA,
  jeVarenUkazPreverjanja,
  jeVarnaRelativnaPot,
  jeVeljavnoPreverjanje,
  opisPreverjanja,
  razcleniDokazPreizkusa,
  razlogNeveljavnegaProjekta,
  sestaviKontekstProjekta,
  zgostitevListine,
  type Dokaz,
  type Korak,
  type Listina,
  type FazaProjekta,
  type Merilo,
  type Preverjanje,
  type Projekt,
  type StanjeMerila,
  type VrstaMerila,
  type RazlogProjekta,
  razclemiCiljNaKorake,
  odprtiDel,
  dodajBesede,
  dodajDopolnilo,
  narocilaKroga,
  razdeliBesedilo,
  razdeliNarocilo,
  izidZaprtegaKoraka,
  predajaKoraka,
} from "./projekt.ts";
import { resolveDataDir, writeJson, zamenjajDatoteko } from "./store.server.ts";
import { vDelu } from "./claude-naloge-vodja.server.ts";

const execFileAsync = promisify(execFile);
const ROK_PREVERJANJA_MS = 90_000;

/** Zadnja znana verzija projekta v tem procesu (prepreci vrnitev stare podpisane datoteke). */
const zadnjeVerzije = new Map<string, number>();

function mapaProjektov(root: string): string {
  return path.join(root, "projekti");
}

function potProjekta(root: string, id: string): string {
  if (!ID_PROJEKTA_RE.test(id)) throw new Error("Neveljaven id projekta.");
  return path.join(mapaProjektov(root), `${id}.json`);
}

function novIdProjekta(): string {
  return `p-${randomBytes(8).toString("hex")}`;
}

function novIdDokaza(): string {
  return `d-${randomBytes(4).toString("hex")}`;
}

const vrsteZapisov = new Map<string, Promise<unknown>>();

/** D2: dela nad istim projektom tecejo eno za drugim (verzija in »preberi-popravi-zapisi« se zgodita v vrsti). */
function vVrstiZapisa<T>(root: string, id: string, delo: () => Promise<T>): Promise<T> {
  const kljuc = `${resolveDataDir(root)}|${id}`;
  const naslednji = (vrsteZapisov.get(kljuc) ?? Promise.resolve()).then(delo);
  const rep = naslednji.catch(() => undefined);
  vrsteZapisov.set(kljuc, rep);
  void rep.then(() => {
    if (vrsteZapisov.get(kljuc) === rep) vrsteZapisov.delete(kljuc);
  });
  return naslednji;
}

/** Zapis celega projekta (klicatelj je ze imel pravo stanje, na primer nov projekt). Za popravke obstojecega glej spremeniProjekt. */
export function zapisiProjekt(root: string, p: Projekt): Promise<Projekt> {
  return vVrstiZapisa(root, p.id, () => zapisiProjektNotranje(root, p));
}

/**
 * D2: popravek obstojecega projekta: SVEZE stanje se prebere sele v vrsti zapisov in `spremeni` vrne novo; polja, ki jih je medtem
 * spremenil kdo drug (sporocila lastnika, stanje korakov, samodejno ...), se ne povozijo. `spremeni` je sinhrona (brez cakanja v vrsti);
 * vrne null = brez zapisa. Brez projekta ali s pokvarjenim podpisom vrne null.
 */
export function spremeniProjekt(root: string, id: string, spremeni: (sveze: Projekt) => Projekt | null): Promise<Projekt | null> {
  return vVrstiZapisa(root, id, async () => {
    const sveze = await preberiProjekt(root, id);
    if (!sveze) return null;
    const novo = spremeni(sveze);
    return novo ? zapisiProjektNotranje(root, novo) : null;
  });
}

async function zapisiProjektNotranje(root: string, p: Projekt): Promise<Projekt> {
  const dir = resolveDataDir(root);
  // D2: verzija nikoli ne pade pod ze zapisano (zastarel klicatelj ne naredi projekta »vrnjen nazaj« in neberljiv)
  const naslednji: Projekt = {
    ...p,
    verzija: Math.max(p.verzija, zadnjeVerzije.get(`${dir}|${p.id}`) ?? 0) + 1,
    posodobljeno: new Date().toISOString(),
  };
  const podpis = await podpisStanja(dir, naslednji, "projekt");
  // A-3: preverba id-ja ostane (potProjekta vrze), zapis je atomaren (tmp + rename) z mapo 0700 in datoteko 0600.
  potProjekta(dir, naslednji.id);
  await writeJson(mapaProjektov(dir), `${naslednji.id}.json`, { ...naslednji, podpis });
  zadnjeVerzije.set(`${dir}|${naslednji.id}`, naslednji.verzija);
  return naslednji;
}

export async function preberiProjekt(root: string, id: string): Promise<Projekt | null> {
  if (!ID_PROJEKTA_RE.test(id)) return null;
  const dir = resolveDataDir(root);
  const kljuc = `${dir}|${id}`;
  // pred branjem: zapis, ki se konca med preverbo podpisa, ni vrnitev na starejso razlicico (projekt bi za hip »izginil«)
  const znana = zadnjeVerzije.get(kljuc);
  let surovo: string;
  try {
    surovo = await readFile(potProjekta(dir, id), "utf8");
  } catch {
    return null;
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(surovo) as Record<string, unknown>;
  } catch {
    return null;
  }
  const podpis = typeof parsed.podpis === "string" ? parsed.podpis : "";
  const { podpis: _, ...brez } = parsed;
  const pricakovan = await podpisStanja(dir, brez, "projekt");
  if (!podpis || podpis.length !== pricakovan.length) return null;
  if (!timingSafeEqual(Buffer.from(podpis), Buffer.from(pricakovan))) return null;
  if (razlogNeveljavnegaProjekta(brez, id) !== null) return null;

  const p = brez as Projekt;
  if (znana !== undefined && p.verzija < znana) return null;
  zadnjeVerzije.set(kljuc, Math.max(p.verzija, zadnjeVerzije.get(kljuc) ?? 0));
  return p;
}

/** Izbris s seznama: zapis projekta gre v projekti/arhiv (nič se ne uniči). */
export async function arhivirajProjekt(root: string, id: string): Promise<void> {
  if (!ID_PROJEKTA_RE.test(id)) throw new Error("neveljaven projekt");
  const dir = resolveDataDir(root);
  const arhiv = path.join(mapaProjektov(dir), "arhiv");
  await mkdir(arhiv, { recursive: true, mode: 0o700 });
  await zamenjajDatoteko(potProjekta(dir, id), path.join(arhiv, `${id}.json`));
}

/** Vrne zadnji živi projekt (v fazi razumem / cakam-listino / izvajam / preverjam / cakam-lastnika). */
export async function preberiAktivniProjekt(root: string): Promise<Projekt | null> {
  const dir = resolveDataDir(root);
  let imena: string[];
  try {
    imena = await readdir(mapaProjektov(dir));
  } catch {
    return null;
  }
  const aktivni: Projekt[] = [];
  for (const ime of imena) {
    if (!ime.endsWith(".json")) continue;
    const id = ime.slice(0, -5);
    const p = await preberiProjekt(dir, id);
    if (p && p.faza !== "narejeno" && p.faza !== "ni-narejeno") aktivni.push(p);
  }
  aktivni.sort((a, b) => b.posodobljeno.localeCompare(a.posodobljeno));
  return aktivni[0] ?? null;
}

/** Naloga, kot jo vidi G4: cilj in delovna mapa (null = v cilju ni ene same). */
type DeloVMapi = { cilj: string; mapa: string | null };
/** Neznan glagol je sprememba (samoBere je zaprt seznam); spreminjaDatoteke pozna tudi angleške. */
export const pise = (cilj: string): boolean => spreminjaDatoteke(cilj) || !samoBere(cilj);
/** Brez povedane mape steje delo na datotekah: »znebi se starih datotek« ga pove tudi z neznanim glagolom, »izračunaj 5+6« in »povej vic« ne. */
const OMENJA_DATOTEKE = /(?<!\p{L})(?:datotek|map(?:a|e|i|o|ah)(?!\p{L})|dokument|slik|fot(?:k|ograf)|posnet|video|glasb|arhiv|dvojnik|ko[sš](?!\p{L})|smeti|namizj|disk|files?(?!\p{L})|folder|director(?:y|ies)|pictures?(?!\p{L})|photo|images?(?!\p{L})|document|music(?!\p{L})|downloads?(?!\p{L})|desktop|trash|duplicate|zapisk|bele[zž]k|(?:notes?|logs?|backups?)(?!\p{L}))|\p{L}\.(?:pdf|docx?|xlsx?|csv|txt|md|jpe?g|png|zip|mp[34]|py|sh|js|ts|html?|json)(?!\p{L})/iu;
const NAGOVOR = /^(?:(?:lina|prosim|please)[\s,!]{1,3}){1,2}/iu;
const VPRASA_SL = /^(?:(?:v|na|iz|od|pod|pri|s|z)\s{1,3})?(?:kater\p{L}*|ker[aeio]|koli?k\p{L}*|kak[sš]\p{L}*|kaj|kva|kako|kdaj|kdo|kje|kam|zakaj|ali)(?!\p{L}|\s{1,3}(?:[cč]e|ko|pa)(?!\p{L}))/iu;
const VPRASA_EN = /^(?:(?:in|from|on)\s{1,3})?(?:what|which|who|where|when|why|how|is|are|was|were|does|(?:do|did|have)\s{1,3}(?:i|we))(?!\p{L}|\s{1,3}(?:about|if)(?!\p{L}))/iu;
const ODPRE = /^(?:odpri(?:te)?|(open))(?!\p{L})(?!.*(?<!\p{L})(?:nov(?:a|e|i|o|ega|em|im|ih)?(?!\p{L})|new(?!\p{L})|arhiv|archive))(?!.*\.zip)/iu;
/** Prošnja v vprašanju (»Ali lahko preimenuješ«, »Kaj če pobrišemo«, »Bi izbrisala«) je ukaz: 2. oseba, nedoločnik, velelnik, -mo, dvojina, pogojnik; dvom = prošnja. */
const prosi = (beseda: string): boolean => {
  const b = brezStresic(beseda), o = oblika(b, beseda.toLowerCase());
  if ((o === "3" && !/^(?:bo|nis)/.test(b)) || /pis$|^(?:danes|imas|ves|vidis)$/.test(b)) return false;
  return /^[2mn]$/.test(o) || (o === "1" && b.endsWith("mo")) || /^(?:bi|naj|bo(?:mo|va|sta|s|ste)|nisi|niste)$|[ei]va$|..[aei]s$/.test(b) || (b.endsWith("te") && oblika(b.slice(0, -2), "") === "3");
};
/** Neznan velelnik v dodanem delu (»… in vanjo dopiši datum«, »…, počedi jo«); del, ki je sam vprašanje, ni ukaz. */
const DODAN_UKAZ = /(?:[,;–-]|(?<!\p{L})(?:in|ter|nato|potem|pa))\s{1,3}(?!(?:kater|kaj|kako|kdaj|kdo|kje|kam|koli?k|zakaj|ali|ki(?!\p{L})))(?:(?!(?:v|na|iz|o|pri|od|do|z|s|po|ob|med|za)\s)\p{L}+\s{1,3})?\p{Ll}{2,}[ij](?:te)?(?!\p{L})/u;
/** samoBere (skupen z rutinami) pozna samo velelnike, zato vprašalnica postane »povej, kaj«, »odpri« pa »pokaži«. */
const bereStavek = (stavek: string): boolean => {
  if (samoBere(stavek)) return true;
  const s = stavek.replace(NAGOVOR, "");
  if (DODAN_UKAZ.test(s)) return false;
  if (ODPRE.test(s)) return samoBere(s.replace(ODPRE, (_, en) => (en ? "show" : "pokaži")));
  if (VPRASA_SL.test(s)) return !(s.match(/\p{L}+/gu) ?? []).some(prosi) && samoBere(s.replace(VPRASA_SL, "povej, kaj").replace(/(?<!\p{L})(?:kdaj|zakaj)(?!\p{L})/giu, "kaj"));
  return VPRASA_EN.test(s) && !/(?<!\p{L})(?:you|let'?s|should|could|would|shall)(?!\p{L})/iu.test(s) && samoBere(s.replace(VPRASA_EN, "tell me what"));
};
/** Branje je tudi vprašanje o datoteki; vsak stavek mora biti branje, vprašanje, potrditev ali zahvala. */
const bere = (cilj: string): boolean => cilj.split("\n\n").every((odstavek) => {
  if (samoBere(odstavek)) return true;
  const stavki = odstavek.split(/(?<=[.?!;])\s+|\n+/u);
  // toliko stavkov ni vprašanje; meja omeji tudi čas presoje
  return stavki.length <= 50 && stavki.every((s) => !/\p{L}/u.test(s) || POTRDITEV_RE.test(s) || /^\s*(?:hvala|thanks?)(?:\s+(?:lepa|ti|you))?[\s.!]*$/iu.test(s) || bereStavek(s.trim()));
});
/** Linin pripis o mapi ni lastnikova beseda. */
const brezPripisa = (cilj: string): string => cilj.replace(/\n\n\[Pripravljena delovna mapa: [^\n]*\]/g, "");
const pisePoDatotekah = (cilj: string): boolean => spreminjaDatoteke(cilj) || (OMENJA_DATOTEKE.test(cilj) && !bere(cilj));
/** Ustvarjanje nove datoteke podmap ne zadene, popravljanje, premikanje in brisanje jih. */
const popravlja = (cilj: string): boolean => pise(cilj.replace(/(?<!\p{L})(?:naredi|ustvari|zgradi|napi[sš]i|shrani|zapi[sš]i|kopiraj|create|build|make|write|save|copy)(?!\p{L})/giu, " "));

/**
 * G4: ali bi nova in živa naloga hkrati spreminjali iste datoteke; trk je samo, kadar pišeta obe. Štejeta delovna mapa in mape iz cilja (tudi podmapa
 * in nadmapa). Nova brez povedane mape lahko piše kamor koli, zato trči z vsako živo pisalko (»neznana«); izhod je, da lastnik mapo napiše.
 */
async function trkMap(root: string): Promise<(nova: DeloVMapi, ziva: DeloVMapi) => "mapa" | "neznana" | null> {
  const [{ kanonicno, mapeCilja, vpisaneMape }, { mejeOrodijOrkestratorja }] = await Promise.all([import("./delovna-mapa.server.ts"), import("./claude-naloge.server.ts")]);
  const [dovoljene, vpisane] = await Promise.all([mejeOrodijOrkestratorja(root).then((m) => m.dovoljene).catch(() => [] as string[]), vpisaneMape(root)]);
  const mape = (d: DeloVMapi) => (d.mapa ? [kanonicno(d.mapa)] : mapeCilja(d.cilj, dovoljene, homedir(), vpisane));
  // edino dovoljeno mapo dobi vsaka naloga (»Izračunaj 5+6«), zato pisanja ne dokaže; povedana ali zanjo narejena mapa ga
  const pisec = ({ cilj, mapa }: DeloVMapi): boolean => pisePoDatotekah(cilj)
    || (!bere(cilj) && (!!mapeCilja(cilj, dovoljene, homedir(), vpisane) || (!!mapa && !dovoljene.some((d) => kanonicno(d) === kanonicno(mapa)))));
  return (...par) => {
    const [nova, ziva] = par.map((d) => ({ ...d, cilj: brezPripisa(d.cilj) })) as [DeloVMapi, DeloVMapi];
    const [n, z] = [mape(nova), mape(ziva)];
    if (!n) return pisePoDatotekah(nova.cilj) && pisePoDatotekah(ziva.cilj) ? "neznana" : null;
    const trk = pisec(nova) && pisec(ziva) && z?.some((b) => n.some((a) => a === b || (znotrajPoti(a, b, false) && popravlja(nova.cilj)) || (znotrajPoti(b, a, false) && popravlja(ziva.cilj))));
    return trk ? "mapa" : null;
  };
}

/** Vsa lastnikova naročila projekta: popravek »Izbriši dvojnike« iz branja naredi pisanje. */
const vsaNarocila = (p: Projekt): string => narocilaKroga({ ...p, vKrogu: undefined }).join("\n\n");

/** G4: drug živ projekt (izvajam/preverjam z nalogo), ki bi z danim projektom hkrati spreminjal iste datoteke. */
export async function drugiAktivniVMapi(root: string, projektId: string, mapa: string | null, ziva: (nalogaId: string) => Promise<boolean> = async () => true): Promise<Projekt | null> {
  const dir = resolveDataDir(root);
  const p = await preberiProjekt(dir, projektId);
  const nova = { cilj: p ? vsaNarocila(p) : "", mapa };
  return drugiProjekt(dir, projektId, nova, await trkMap(dir), ziva);
}

async function drugiProjekt(dir: string, projektId: string | undefined, nova: DeloVMapi, trk: Awaited<ReturnType<typeof trkMap>>, ziva: (nalogaId: string) => Promise<boolean>): Promise<Projekt | null> {
  const imena = await readdir(mapaProjektov(dir)).catch(() => [] as string[]);
  for (const ime of imena) {
    if (!ime.endsWith(".json") || ime === `${projektId}.json`) continue;
    const p = await preberiProjekt(dir, ime.slice(0, -5));
    if (p?.nalogaOrkestratorja && (p.faza === "izvajam" || p.faza === "preverjam") && trk(nova, { cilj: vsaNarocila(p), mapa: p.delovnaMapa ?? null }) && (await ziva(p.nalogaOrkestratorja))) return p;
  }
  return null;
}

/** Naloga se ni začela, ker bi pisala v mapo, v kateri že dela druga; besedilo je za lastnika. */
export class MapaZasedena extends Error {}

/**
 * G4 za pogovor, kartico, telefon in rutino: preverba in nastanek naloge sta v vrsti eno dejanje, sicer bi sočasna zagona oba videla prosto mapo.
 * Živa je tudi naloga brez projekta (rutina, stari ukaz »nova«). rutina: brez povedane mape se ne ustavi (lastnika ob uri teka ni zraven).
 */
export function vProstoMapo<T>(root: string, nova: DeloVMapi & { projektId?: string; rutina?: true }, ustvari: () => Promise<T>): Promise<T> {
  const dir = resolveDataDir(root);
  return vVrstiProjekta(`mapa:${dir}`, async () => {
    const [{ orkestrator }, { izluciNavodiloRutine }, { tekocaProgramerskaNaloga }, trk, svoja] = await Promise.all([import("./orkestrator.server.ts"), import("./openbot/routine-planner.ts"), import("./programerska-naloga.server.ts"), trkMap(dir), svezaMapaLine(nova.mapa)]);
    const ork = orkestrator(root);
    const ziva = async (id: string): Promise<boolean> => {
      const st = await ork.preberi(id).catch(() => null);
      return !!st && !NE_PISE.has(st.faza);
    };
    const brezProjekta = async (): Promise<string | undefined> => (await ork.seznam())
      .filter((s) => !s.projekt && !s.nepreverjeno && !NE_PISE.has(s.faza)).map((s) => izluciNavodiloRutine(s.cilj))
      .find((cilj) => !/^(?:PREGLED|CHECK-IN ONLY) \(/.test(cilj) && trk(nova, { cilj, mapa: null }));
    // programerska naloga pise samo v svojo mapo, zato naloge brez povedane mape ne ustavi
    const programerska = (): string | undefined => { const t = tekocaProgramerskaNaloga(root); return t && trk(nova, t) === "mapa" ? t.cilj : undefined; };
    // naloga trci sama s seboj kot »neznana«, ko cilj ne pove ene same mape
    const neznana = trk(nova, { cilj: nova.cilj, mapa: null }) === "neznana";
    const druga = svoja || (neznana && nova.rutina) ? undefined : (await drugiProjekt(dir, nova.projektId, nova, trk, ziva))?.ciljLastnika ?? (await brezProjekta()) ?? programerska();
    if (druga === undefined) return ustvari();
    const katera = `»${brezPripisa(druga).slice(0, 60)}«`;
    throw new MapaZasedena(neznana
      ? `Datoteke že spreminja druga naloga (${katera}), tvoj ukaz pa ne pove ene same mape, zato bi se lahko prepisovali. Počakaj, da se konča, jo ustavi ali v ukazu napiši mapo.`
      : `V isti mapi že teče druga naloga (${katera}). Počakaj, da se konča, ali jo ustavi.`);
  });
}

/** Pravkar ustvarjena prazna mapa pod ~/Lina-naloge: v njej ne dela nobena druga naloga. */
const svezaMapaLine = async (mapa: string | null): Promise<boolean> =>
  !!mapa && path.dirname(mapa) === path.join(homedir(), "Lina-naloge") && (await readdir(mapa).then((v) => !v.length, () => false));

/** Pripne nalogo projektu, ko je njegova mapa prosta (MapaZasedena, ko ni). */
export async function pripniVProstoMapo(root: string, projektId: string, ustvariNalogo: Parameters<typeof pripniNalogo>[2]): ReturnType<typeof pripniNalogo> {
  const p = await preberiProjekt(root, projektId);
  return vProstoMapo(root, { cilj: p ? vsaNarocila(p) : "", mapa: p?.delovnaMapa ?? null, projektId }, () => pripniNalogo(root, projektId, ustvariNalogo));
}

const KONCNE_FAZE_NALOGE = new Set(["koncano", "ustavljeno", "napaka"]);
/** Za G4: naloga, ki čaka lastnika, ne piše; pozabljeno vprašanje ne sme ustaviti vsakega novega ukaza. */
const NE_PISE = new Set([...KONCNE_FAZE_NALOGE, "caka-lastnika", "caka-potrditev"]);
const PRESKOCI_MAPE = new Set(["node_modules", "dist", "build", "out", "target", "__pycache__", "venv"]);

/** Navadne datoteke delovne mape (brez skritih map in odvisnosti), omejeno po globini in številu. */
async function datotekeMape(mapa: string, globina = 4, meja = 3000): Promise<string[]> {
  const izhod: string[] = [];
  const hodi = async (m: string, g: number): Promise<void> => {
    let vnosi;
    try {
      vnosi = await readdir(m, { withFileTypes: true });
    } catch {
      return;
    }
    for (const v of vnosi) {
      if (izhod.length >= meja) return;
      if (v.name.startsWith(".") || PRESKOCI_MAPE.has(v.name)) continue;
      const pot = path.join(m, v.name);
      if (v.isDirectory()) {
        if (g > 0) await hodi(pot, g - 1);
      } else if (v.isFile()) izhod.push(pot);
    }
  };
  await hodi(mapa, globina);
  return izhod;
}

/** Ali je mapa projekt ali del projekta (package.json ali .git v njej ali v nadmapi pod domom); mapa Linine naloge je projekt. */
async function jeVProjektu(mapa: string): Promise<boolean> {
  const [tu, dom] = await Promise.all([mapa, homedir()].map((p) => realpath(p).catch(() => path.resolve(p)))) as [string, string];
  for (let m = tu; m !== dom && m !== path.dirname(m); m = path.dirname(m)) {
    if (await jeKorenNalog(path.dirname(m))) return true;
    for (const ime of ["package.json", ".git"]) if (await stat(path.join(m, ime)).catch(() => null)) return true;
  }
  return false;
}

/** Ali ima mapa preizkuse, ki jih `node --test` najde sam (brez nastavitev). Zunaj projekta (npr. v Dokumentih) so tisti v podmapah od drugih projektov. */
async function imaNodePreizkuse(mapa: string): Promise<boolean> {
  const preizkusi = (await datotekeMape(mapa)).map((d) => path.relative(mapa, d)).filter((d) => /(?:\.test|(?:^|[\\/])test[\\/][^\\/]+)\.(?:js|mjs|cjs)$/.test(d));
  return preizkusi.length > 0 && (preizkusi.every((d) => /^(?:test[\\/])?[^\\/]+$/.test(d)) || (await jeVProjektu(mapa)));
}

const SPREMINJA_RE = /(?:^|[\s,.;:(])(?:naredi|ustvari|zgradi|napi[sš]i|popravi|implementiraj|refaktoriraj|posodobi|dodaj|spremeni|odpravi|create|build|make|write|fix|implement|refactor|update|add|change)(?=$|[\s,.;:)])/iu;
/** Naloga lahko piše v mapo: ustvarjanje in popravljanje ter premik, preimenovanje, brisanje in shranjevanje (za G4 in vprašanje po mapi). */
export const spreminjaDatoteke = (cilj: string): boolean =>
  SPREMINJA_RE.test(cilj) || /(?<!\p{L})(?:(?:iz|z|po)bri[sš]i|odstrani|premakni|prestavi|preimenuj|zamenjaj|zdru[zž]i|razdeli|razvrsti|razporedi|zlo[zž]i|pretvori|stisni|razpakiraj|izprazni|po[cč]isti|o[cč]isti|arhiviraj|kopiraj|shrani|zapi[sš]i|uredi|spakiraj|delete|remove|move|rename|replace|merge|split|convert|compress|extract|sort|clean|archive|copy|save)(?!\p{L})/iu.test(cilj);
/** T-2: ti glagoli pomenijo spremembo samo ob datoteki (»zapiši mi, kaj predlagaš« in »uredi seznam po abecedi« sta odgovor). */
const ZAPISE_DATOTEKO_RE = /(?:^|[\s,.;:(])(?:zapi[sš]i|shrani|save)(?=$|[\s,.;:)])/iu;
/** Vprasanje o datoteki: vprasalnica kjerkoli pred njo; »kar« in »ali« samo takoj za glagolom (»shrani seznam ali povzetek« je zapis).
 *  V dvomu brez merila: lazno merilo bi opravljeno branje koncalo kot nenarejeno. */
const VPRASALNICA_RE = /^\s*(?:(?:mi|nam)\s+)?(?:kar|ali)(?=\s)|(?:^|\s)(?:kaj|kako|kdo|kje|kdaj|zakaj|koliko|kater\p{L}*|what|which|how|who|where|when|why|whether)(?=\s|$)/iu;
/** Isti stavek pove, kam (»zapiši povzetek v notes.txt«, »shrani notes.txt«): sprememba je merilo tudi, ko datoteka že obstaja. */
function zapisujeVDatoteko(cilj: string, delovnaMapa?: string): boolean {
  return cilj.split(/[,;!?\n]|\.(?=\s|$)/).some((del) => {
    const g = ZAPISE_DATOTEKO_RE.exec(del);
    if (!g) return false;
    const rep = del.slice(g.index + g[0].length);
    return [...rep.matchAll(/(?:\s(?:v|to|into|in|datoteko|file)|^)(?=\s+(\S+))/giu)]
      .some((m) => datotekeIzCilja(m[1]!, delovnaMapa).length > 0 && !VPRASALNICA_RE.test(rep.slice(0, m.index)));
  });
}
/** »Napiši, koliko je vse skupaj« je odgovor, »napiši Ani v Slack« pa sporočilo: v delovni mapi ne nastane nič, zato to ni sprememba datotek. */
const NAPISE_BREZ_DATOTEKE_RE = /(?<!\p{L})(?:napi[sš]i|write)(?=,?\s+(?:(?:mi|nam|me|us),?\s+)?(?:kaj|kako|kdo|kje|kdaj|zakaj|koliko|kater\p{L}*|ali|what|which|how|who|where|when|why|whether)(?![\p{L}-])|(?!\s+(?:skript|program|kod|bot|script|code|app))(?:\s+[^\s,;:.]+){0,3}\s+(?:v|na|po|prek|in|on|to|via)\s+slack)/giu;
const UREJA_DATOTEKO_RE = /(?:^|[\s,.;:(])(?:uredi|dopolni|izbolj[sš]aj|edit|improve)(?=$|[\s,.;:)])/iu;

function besediloMerila(p: Preverjanje): string {
  switch (p.vrsta) {
    case "datoteka": return `Datoteka ${p.pot} obstaja in ni prazna`;
    case "besedilo": return `Datoteka ${p.pot} vsebuje zahtevano besedilo`;
    case "preizkus": return `Preizkusi uspejo (${p.ukaz.join(" ")})`;
    case "gradnja": return `Gradnja uspe (${p.ukaz.join(" ")})`;
    case "drevo": return "Stanje drevesa Git ustreza";
    case "rocno": return p.vprasanje.slice(0, 280);
    case "sprememba": return "V delovni mapi je nastala ali se spremenila vsaj ena datoteka";
  }
}

function novoMerilo(st: number, p: Preverjanje): Merilo {
  return { id: `m${st}`, besedilo: besediloMerila(p).slice(0, 300), vrsta: p.vrsta as VrstaMerila, preverjanje: p, stanje: "odprto", dokazId: null, zadnjiPoskus: null };
}

/**
 * Začetna merila: najprej iz cilja lastnika, nato privzeta iz delovne mape (da naloga nima praznega sodnika):
 * `node --test`, če mapa preizkuse že ima, sicer vsaj »v mapi je nastala datoteka«. Lastnik jih na kartici popravi pred potrditvijo.
 */
/** Zadnji padli izpis; splošno »ni spremembe na disku« ne zakrije konkretnega padca (preizkus, datoteka) istega kroga. */
function zadnjiPadecDokazov(dokazi: Dokaz[], meril: number): string | null {
  const padli = [...dokazi].reverse().filter((d) => !d.uspeh);
  // zadnji krog preverjanj: največ toliko dokazov, kolikor je meril (starejši padec ne zakrije novejšega)
  const krog = dokazi.slice(-Math.max(1, meril)).filter((d) => !d.uspeh).reverse();
  return (krog.find((d) => d.vrsta !== "sprememba") ?? padli[0])?.izpis ?? null;
}

export function izpeljiZacetnaMerila(cilj: string, mapa?: { imaPreizkuse: boolean; tujiPreizkusi?: boolean; od: string; pot?: string; obstojece?: ReadonlyArray<string> } | null): Merilo[] {
  // brez delovne mape meril ni mogoče izmeriti (vsako bi padlo z »nima delovne mape«): projekt se konča kot brez-meril
  if (!mapa) return [];
  // branje nima izdelka: beseda (»krvnih testov«, »tipe pogodb«) ali ime iskane datoteke ni merilo, opravljeno branje bi končalo kot nenarejeno
  const merila = pise(cilj) ? izpeljiIzCilja(cilj, mapa) : [];
  // privzeta merila samo za nalogo, ki nekaj ustvari ali spremeni; pregled ali vprašanje (»preveri mapo«) ne sme pasti, ker ni nič zapisal
  const spreminja = SPREMINJA_RE.test(cilj.replace(NAPISE_BREZ_DATOTEKE_RE, " "))
    || (ZAPISE_DATOTEKO_RE.test(cilj) && (merila.some((m) => m.vrsta === "datoteka") || zapisujeVDatoteko(cilj, mapa.pot)))
    || (UREJA_DATOTEKO_RE.test(cilj) && datotekeIzCilja(cilj, mapa.pot).length > 0);
  if (spreminja) {
    if (mapa.imaPreizkuse && !merila.some((m) => m.vrsta === "preizkus")) merila.push(novoMerilo(merila.length + 1, { vrsta: "preizkus", ukaz: ["node", "--test"], parser: "tap" }));
    // lastnik 9. 12. 2026: »končana šele s preizkusi s kodo 0 in diffom na disku« - sprememba je merilo tudi ob preizkusih
    if (!merila.some((m) => m.vrsta === "sprememba")) merila.push(novoMerilo(merila.length + 1, { vrsta: "sprememba", od: mapa.od }));
  }
  return merila;
}

/**
 * T-3: poti datotek, ki jih cilj omenja, s podmapo vred in relativno na delovno mapo (preveriMerilo jih razreši proti njej).
 * Pot zunaj delovne mape in naslov URL nista merili. shortcut: pot s presledki ni podprta; dodaj narekovaje, ko bo potrebno.
 */
function datotekeIzCilja(cilj: string, delovnaMapa?: string): string[] {
  const poti = [...cilj.replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, " ").matchAll(/(?<![\p{L}\p{N}_.\\/-])(?:~[\\/]|[A-Za-z]:[\\/])?[\p{L}\p{N}_.\\/-]+\.(?:html|css|js|mjs|ts|tsx|py|kt|json|md|txt)(?![\p{L}\p{N}_\\/-])/gu)].map(([m]) => {
    const pot = /^~[\\/]/.test(m) ? path.join(homedir(), m.slice(2)) : m;
    if (!path.isAbsolute(pot)) return path.posix.normalize(pot);
    return delovnaMapa ? path.relative(delovnaMapa, pot).split(path.sep).join("/") : pot;
  });
  return [...new Set(poti)].filter(jeVarnaRelativnaPot);
}

/** T-2: tiste omenjene datoteke, ki že obstajajo in niso prazne; »obstaja in ni prazna« zanje ne bi dokazalo ničesar. */
async function obstojeceDatoteke(cilj: string, delovnaMapa: string): Promise<string[]> {
  const poti = datotekeIzCilja(cilj, delovnaMapa);
  const st = await Promise.all(poti.map((pot) => stat(path.resolve(delovnaMapa, pot)).catch(() => null)));
  return poti.filter((_, i) => st[i]?.isFile() && st[i]!.size > 0);
}

export function izpeljiIzCilja(cilj: string, mapa?: { tujiPreizkusi?: boolean; pot?: string; obstojece?: ReadonlyArray<string> }): Merilo[] {
  // poti ne štejejo kot omemba preizkusov (»~/Lina-naloge/test« ni zahteva po testih)
  // brez poti, imen datotek in map: »preizkus.txt« ali »mapo preizkus« ni zahteva po preizkusih
  const c = cilj.toLowerCase().replace(/\S*\/\S*/g, " ").replace(/(?<![\p{L}])map[aoi]\s+(?:test|preizkus)[\p{L}]*/gu, " ").replace(/[\p{L}\p{N}_.-]+\.(?:html|css|js|mjs|ts|tsx|py|kt|json|md|txt)(?![\p{L}\p{N}])/gu, " ");
  const merila: Merilo[] = [];
  let idx = 1;

  // Če lastnik omenja konkretno datoteko (npr. index.html, app.ts, main.py, notes.txt)
  const datoteke = datotekeIzCilja(cilj, mapa?.pot).filter((pot) => !mapa?.obstojece?.includes(pot)).slice(0, 3);
  for (const pot of datoteke) {
    merila.push({
      id: `m${idx++}`,
      besedilo: `Datoteka ${pot} obstaja in ni prazna`,
      vrsta: "datoteka",
      preverjanje: { vrsta: "datoteka", pot, minBajtov: 1 },
      stanje: "odprto",
      dokazId: null,
      zadnjiPoskus: null,
    });
  }

  if (mapa?.tujiPreizkusi) {
    // koren ~/Lina-naloge: preizkusi v podmapah niso od te naloge, z njimi ne bi bila nikoli koncana
  } else if (/\b(?:pytest|python)\b/i.test(c) && /\b(?:test|preizkus)/i.test(c)) {
    merila.push({
      id: `m${idx++}`,
      besedilo: "Pytest preizkusi so uspešni",
      vrsta: "preizkus",
      preverjanje: { vrsta: "preizkus", ukaz: ["pytest"], parser: "pytest" },
      stanje: "odprto",
      dokazId: null,
      zadnjiPoskus: null,
    });
  } else if (/\b(?:gradle|kotlin|android)\b/i.test(c) && /\b(?:test|preizkus|gradnj|build)/i.test(c)) {
    // D4: Gradle merila se ne ustvari samodejno (peskovnik nima ~/.gradle in omrežja, lastnik lokalnega Gradla ne uporablja; preizkusi Androida tečejo v CI)
  } else if (/\b(?:node\s+--test|test\w*|preizkus\w*)\b/i.test(c)) {
    merila.push({
      id: `m${idx++}`,
      besedilo: "Node preizkusi (TAP) so uspešni",
      vrsta: "preizkus",
      preverjanje: { vrsta: "preizkus", ukaz: ["node", "--test"], parser: "tap" },
      stanje: "odprto",
      dokazId: null,
      zadnjiPoskus: null,
    });
  }

  if (/\b(?:tsc|typecheck|tip[ie]|npm\s+run\s+build)\b/i.test(c)) {
    merila.push({
      id: `m${idx++}`,
      besedilo: "Gradnja / preverjanje tipov uspe z 0",
      vrsta: "gradnja",
      preverjanje: { vrsta: "gradnja", ukaz: ["npm", "run", "typecheck"] },
      stanje: "odprto",
      dokazId: null,
      zadnjiPoskus: null,
    });
  }

  return merila;
}

/**
 * Odpre nov podpisan Projekt z začetnimi merili, listino in korakom.
 * Ko je `potrdiTakoj: true` (npr. neposreden izvršni ukaz lastnika), se listina podpiše z zgostitvijo takoj.
 */
export async function odpriProjekt(
  root: string,
  ciljLastnika: string,
  moznosti: {
    jezik?: "sl" | "en";
    delovnaMapa?: string | null;
    svezaMapa?: boolean;
    izvornaMapa?: string | null;
    merila?: Merilo[];
    neBom?: string[];
    potrdiTakoj?: boolean;
    proracun?: Partial<Proracun>;
    /** Cela lastnikova sporočila, iz katerih sme nastati dovoljenje; brez njih vpraša vse kot prej. */
    besede?: readonly string[];
  } = {},
): Promise<Projekt> {
  const dir = resolveDataDir(root);
  const narocilo = ciljLastnika.normalize("NFC").trim();
  if (!narocilo) throw new Error("Cilj projekta je prazen.");
  // 500 znakov rezerve za pripis delovne mape (asistent-pogovor.server.ts)
  if (narocilo.length > NAJVEC_NAROCILA + 500) throw new Error(`Naročilo je daljše od ${NAJVEC_NAROCILA} znakov.`);
  // merila in koraki iz celega narocila, da nacrt nikoli nima samo dela tock; odkljukane so opravljene, zato ne dajo ne merila ne koraka
  const { cilj: cistCilj, nadaljevanje } = razdeliNarocilo(narocilo, moznosti.jezik === "en"), { odprto } = odprtiDel(narocilo);

  const id = novIdProjekta();
  const zdaj = new Date().toISOString();
  const tujiPreizkusi = !!moznosti.delovnaMapa && (await jeKorenNalog(moznosti.delovnaMapa));
  const merila = moznosti.merila ?? izpeljiZacetnaMerila(
    odprto,
    moznosti.delovnaMapa ? { imaPreizkuse: !tujiPreizkusi && (await imaNodePreizkuse(moznosti.delovnaMapa)), tujiPreizkusi, od: zdaj, pot: moznosti.delovnaMapa, obstojece: await obstojeceDatoteke(narocilo, moznosti.delovnaMapa) } : null,
  );
  const neBom = moznosti.neBom ?? ["git push brez potrditve", "brisanje zunaj delovne mape"];
  const vprasalBomZa = ["git push", "brisanje zunaj kopije", "zunanje pošiljanje"];
  const osnutekListine = {
    povzetek: cistCilj.slice(0, 480),
    merila: merila.map((m) => m.id),
    neBom,
    vprasalBomZa,
  };
  const listina: Listina = {
    ...osnutekListine,
    zgostitev: zgostitevListine(id, osnutekListine, merila),
    potrjeno: moznosti.potrdiTakoj ? zdaj : null,
  };

  const tockeCilja = razclemiCiljNaKorake(narocilo);
  const koraki: Korak[] = tockeCilja
    ? tockeCilja.map((t, i) => ({
        id: `k${i + 1}`,
        naslov: t.slice(0, 80),
        navodilo: t.slice(0, 1900),
        izvajalec: "lina" as const,
        agent: null,
        zapisId: null,
        kopija: null,
        // G1/G7 (1. rez): vsa merila se merijo ob zadnjem koraku; vmesni koraki nimajo strojnega merila (model trdi, da je korak končan)
        // G7: vmesni korak nosi merila datotek, ki jih sam omenja (ob koncu koraka se izmerijo); zadnji korak vsa
        merila: i === tockeCilja.length - 1 ? merila.map((m) => m.id) : merila.filter((m) => m.preverjanje.vrsta === "datoteka" && t.includes(m.preverjanje.pot)).map((m) => m.id),
        odvisnosti: i === 0 ? [] : [`k${i}`],
        stanje: i === 0 ? (moznosti.potrdiTakoj ? ("tece" as const) : ("pripravljen" as const)) : ("cakam" as const),
        poskusi: 0,
        zadnjiIzid: null,
        ustvarjen: "listina" as const,
      }))
    : [
    {
      id: "k1",
      naslov: "Izvedba cilja in preverjanje",
      navodilo: cistCilj.slice(0, 1900),
      izvajalec: "lina",
      agent: null,
      zapisId: null,
      kopija: null,
      merila: merila.map((m) => m.id),
      odvisnosti: [],
      stanje: moznosti.potrdiTakoj ? "tece" : "pripravljen",
      poskusi: 0,
      zadnjiIzid: null,
      ustvarjen: "listina",
    },
  ];

  // G5: lastnik potrdi tudi korake, zato so v zgostitvi listine
  listina.zgostitev = zgostitevListine(id, osnutekListine, merila, koraki);

  const projekt: Projekt = {
    id,
    verzija: 0,
    ciljLastnika: cistCilj,
    jezik: moznosti.jezik ?? "sl",
    faza: moznosti.potrdiTakoj ? "izvajam" : "cakam-listino",
    // lastnik 6. 12. 2026: tudi naloge brez klika na načrt (pogovor v sveži mapi, telefon) tečejo brez stropa
    ...(moznosti.potrdiTakoj ? { ocenaPotrjena: true } : {}),
    razlog: null,
    listina,
    merila,
    koraki,
    dokazi: [],
    delovnaMapa: moznosti.delovnaMapa ?? null,
    ...(moznosti.svezaMapa && moznosti.delovnaMapa ? { svezaMapa: true } : {}),
    izvornaMapa: moznosti.izvornaMapa ?? null,
    nalogaOrkestratorja: null,
    agenti: [],
    sporocilaLastnika: nadaljevanje,
    ...(nadaljevanje.length ? { nadaljevanj: nadaljevanje.length } : {}),
    ...(moznosti.besede?.length ? { besede: moznosti.besede.reduce<string[]>((v, b) => dodajBesede(v, b), []) } : {}),
    // zapis brez tega polja je iz starejse razlicice (glej ucinkiProjekta)
    ucinki: { zunanji: false, lokalni: false },
    poraba: { korakiModela: 0, zetoni: 0, casMs: 0 },
    proracun: { ...PRIVZETI_PRORACUN, ...moznosti.proracun },
    zacetek: zdaj,
    posodobljeno: zdaj,
  };

  return zapisiProjekt(dir, projekt);
}

/** Lastnik potrdi listino z ujemajočo SHA-256 zgostitvijo. */
async function potrdiListinoNotranje(root: string, projektId: string, zgostitev: string): Promise<Projekt> {
  const p = await preberiProjekt(root, projektId);
  if (!p || !p.listina) throw new Error("Projekt ali listina ne obstaja.");
  if (p.faza !== "cakam-listino" || p.listina.potrjeno) throw new Error("Listina ne čaka potrditve.");
  if (p.listina.zgostitev !== zgostitev) throw new Error("Zgostitev listine se ne ujema (listina se je spremenila).");
  const zdaj = new Date().toISOString();
  return zapisiProjektNotranje(root, {
    ...p,
    faza: "izvajam",
    ocenaPotrjena: true,
    listina: { ...p.listina, potrjeno: zdaj },
    koraki: p.koraki.map((k, i) => (i === 0 && k.stanje === "pripravljen" ? { ...k, stanje: "tece" } : k)),
  });
}

export function potrdiListino(root: string, projektId: string, zgostitev: string): Promise<Projekt> {
  return vVrstiZapisa(root, projektId, () => potrdiListinoNotranje(root, projektId, zgostitev));
}

/**
 * 1/4: Pripne natanko eno živo StanjeNaloge k Projektu (najprej kazalec na Projekt, nato nova() naloge; ob napaki povrne kazalec).
 */
export async function pripniNalogo(
  root: string,
  projektId: string,
  ustvariNalogo: (ciljZaNalogo: string, projektId: string) => Promise<StanjeNaloge>,
): Promise<{ projekt: Projekt; naloga: StanjeNaloge }> {
  const p = await preberiProjekt(root, projektId);
  if (!p) throw new Error(`Projekt ${projektId} ne obstaja.`);
  // delavec ne dobi naloge, dokler lastnik (ali izrecni potrdiTakoj) listine ni podpisal
  if (!p.listina?.potrjeno) throw new Error("Listina projekta še ni potrjena.");
  if (p.faza === "narejeno" || p.faza === "ni-narejeno") throw new Error("Projekt je že končan.");
  // Cel lastnikov cilj brez predpone: projekt ima naloga v svojem polju, model pa v kontekstu projekta. Tako velja ena meja (4000 znakov) za novo
  // nalogo, »Poskusi znova« in vrnitev na 0.2.63. Rez sredi para znakov (npr. emoji) ob odprtju projekta bi bil neveljaven niz.
  const ciljZaNalogo = p.ciljLastnika.replace(/[\uD800-\uDBFF]$/, "");
  const naloga = await ustvariNalogo(ciljZaNalogo, p.id);
  // D2: ustvariNalogo je lahko trajala; zapis se naredi na SVEZEM stanju (sporocila lastnika, ki so prisla vmes, se ne povozijo)
  const posodobljen = (await spremeniProjekt(root, p.id, (sv) => ({ ...sv, faza: "izvajam", nalogaOrkestratorja: naloga.id }))) ?? p;
  return { projekt: posodobljen, naloga };
}

/** Lastnik pred potrditvijo popravi merila na kartici; nova merila pomenijo novo zgostitev (stari »da« ne velja več). */
async function nastaviMerilaNotranje(root: string, projektId: string, preverjanja: unknown): Promise<Projekt> {
  const p = await preberiProjekt(root, projektId);
  if (!p || !p.listina) throw new Error("Projekt ali listina ne obstaja.");
  if (p.faza !== "cakam-listino" || p.listina.potrjeno) throw new Error("Merila se popravijo samo pred potrditvijo listine.");
  if (!Array.isArray(preverjanja) || preverjanja.length > NAJVEC_MERIL) throw new Error("Neveljaven seznam meril.");
  const merila = preverjanja.map((x, i) => {
    if (!jeVeljavnoPreverjanje(x)) throw new Error(`Merilo ${i + 1} ni veljavno ali ni varno.`);
    // sprememba vedno meri od začetka projekta, ne od časa, ki ga pošlje vmesnik
    return novoMerilo(i + 1, x.vrsta === "sprememba" ? { vrsta: "sprememba", od: p.zacetek } : x);
  });
  const osnutek = { ...p.listina, merila: merila.map((m) => m.id) };
  return zapisiProjektNotranje(root, {
    ...p,
    brezOpomina: true,
    merila,
    listina: { ...osnutek, zgostitev: zgostitevListine(p.id, osnutek, merila, p.koraki), potrjeno: null },
    // G1: merila se merijo ob zadnjem koraku (pri enem koraku je to prvi)
    koraki: p.koraki.map((k, i) => (i === p.koraki.length - 1 ? { ...k, merila: merila.map((m) => m.id) } : k)),
  });
}

export function nastaviMerila(root: string, projektId: string, preverjanja: unknown): Promise<Projekt> {
  return vVrstiZapisa(root, projektId, () => nastaviMerilaNotranje(root, projektId, preverjanja));
}

/**
 * G5: lastnik pred potrditvijo uredi nacrt: pove, KATERI koraki ostanejo, v KAKSNEM vrstnem redu, lahko jim spremeni besedilo
 * ali doda novega (najvec 6, daljsega nacrta ne podaljsa). Besedilo je njegovo (ne modelovo); nov ali urejen korak dobi navodilo iz tega besedila. Odvisnosti se zgradijo po novem vrstnem redu,
 * merila zadnjega koraka so vsa, vmesni nosijo samo datoteke, ki jih omenjajo (kot G7). Zgostitev se spremeni: stari »da« ne velja.
 */
async function nastaviKorakeNotranje(root: string, projektId: string, vrstniRed: unknown): Promise<Projekt> {
  const p = await preberiProjekt(root, projektId);
  if (!p || !p.listina) throw new Error("Projekt ali listina ne obstaja.");
  if (p.faza !== "cakam-listino" || p.listina.potrjeno) throw new Error("Koraki se popravijo samo pred potrditvijo listine.");
  // vnos: id obstojecega koraka (nespremenjen) ali { id?, besedilo } (urejen obstojeci ali nov korak, besedilo je lastnikovo)
  type Vnos = string | { id?: string; besedilo: string };
  const NAJVEC_KORAKOV_NACRTA = Math.max(6, p.koraki.length);
  if (!Array.isArray(vrstniRed) || vrstniRed.length < 1 || vrstniRed.length > NAJVEC_KORAKOV_NACRTA) throw new Error("Neveljaven seznam korakov.");
  const vnosi = vrstniRed as Vnos[];
  const idVnosa = (v: Vnos) => (typeof v === "string" ? v : v?.id);
  for (const v of vnosi) {
    const veljaven = typeof v === "string" || (!!v && typeof v === "object" && typeof v.besedilo === "string" && v.besedilo.trim().length >= 3 && v.besedilo.length <= 300 && (v.id === undefined || typeof v.id === "string"));
    if (!veljaven) throw new Error("Neveljaven seznam korakov.");
  }
  const navedeni = vnosi.map(idVnosa).filter((x): x is string => typeof x === "string");
  if (new Set(navedeni).size !== navedeni.length) throw new Error("Korak je naveden dvakrat.");
  const poId = new Map(p.koraki.map((k) => [k.id, k]));
  if (navedeni.some((id) => !poId.has(id))) throw new Error("Neznan korak.");
  let naslednjaStevilka = Math.max(0, ...p.koraki.map((k) => Number(/^k(\d+)$/.exec(k.id)?.[1] ?? 0))) + 1;
  const izbrani: Korak[] = vnosi.map((v) => {
    const id = idVnosa(v);
    const stari = id ? poId.get(id)! : null;
    if (typeof v === "string") return stari!;
    const besedilo = v.besedilo.replace(/\s+/g, " ").trim();
    if (stari) return { ...stari, naslov: besedilo.slice(0, 80), navodilo: besedilo.slice(0, 1900) };
    return {
      id: `k${naslednjaStevilka++}`, naslov: besedilo.slice(0, 80), navodilo: besedilo.slice(0, 1900), izvajalec: "lina" as const, agent: null,
      zapisId: null, kopija: null, merila: [], odvisnosti: [], stanje: "cakam" as const, poskusi: 0, zadnjiIzid: null, ustvarjen: "listina" as const,
    };
  });
  const zadnji = izbrani.length - 1;
  const koraki: Korak[] = izbrani.map((k, i) => ({
    ...k,
    odvisnosti: i === 0 ? [] : [izbrani[i - 1]!.id],
    merila: i === zadnji
      ? p.merila.map((m) => m.id)
      : p.merila.filter((m) => m.preverjanje.vrsta === "datoteka" && k.navodilo.includes(m.preverjanje.pot)).map((m) => m.id),
    stanje: i === 0 ? ("pripravljen" as const) : ("cakam" as const),
  }));
  return zapisiProjektNotranje(root, {
    ...p,
    brezOpomina: true,
    koraki,
    listina: { ...p.listina, zgostitev: zgostitevListine(p.id, p.listina, p.merila, koraki), potrjeno: null },
  });
}

export function nastaviKorake(root: string, projektId: string, vrstniRed: unknown): Promise<Projekt> {
  return vVrstiZapisa(root, projektId, () => nastaviKorakeNotranje(root, projektId, vrstniRed));
}

/** Lastnik listine ne potrdi: projekt se zapre brez dela. */
async function zavrniListinoNotranje(root: string, projektId: string): Promise<void> {
  const p = await preberiProjekt(root, projektId);
  if (!p || p.faza !== "cakam-listino") throw new Error("Listina ne čaka potrditve.");
  await zapisiProjektNotranje(root, { ...p, faza: "ni-narejeno", razlog: "listina" });
}

export function zavrniListino(root: string, projektId: string): Promise<void> {
  return vVrstiZapisa(root, projektId, () => zavrniListinoNotranje(root, projektId));
}

const vrsteProjektov = new Map<string, Promise<unknown>>();

/** Ukazi nad istim projektom (potrdi, nadaljuj, popravi merila) tečejo eden za drugim: dvojni klik ali drugo okno ne zažene dveh nalog. */
export function vVrstiProjekta<T>(projektId: string, delo: () => Promise<T>): Promise<T> {
  const naslednji = (vrsteProjektov.get(projektId) ?? Promise.resolve()).then(delo, delo);
  const rep = naslednji.catch(() => undefined);
  vrsteProjektov.set(projektId, rep);
  void rep.then(() => {
    if (vrsteProjektov.get(projektId) === rep) vrsteProjektov.delete(projektId);
  });
  return naslednji;
}

/** A8: kratke vrstice »Lina dela …« za pogovor (samo lastnik; brez poti in vsebine, le cilj in števila meril). */
export async function napredekNalog(token: string | null, dir?: string): Promise<string[]> {
  const root = resolveDataDir(dir);
  const { requireOwner } = await import("./auth.server.ts");
  await requireOwner(token, root);
  const { orkestrator } = await import("./orkestrator.server.ts");
  const { vrsticeNapredka } = await import("./ponudba-naloge.ts");
  const naloge = (await orkestrator(dir).seznam()).filter((x) => !x.nepreverjeno);
  const projekti = await seznamProjektov(root, naloge);
  return vrsticeNapredka(projekti, false, Date.now()).slice(0, 5);
}

/** Kaj Lina zapiše v pogovor, ko zagon obstane: čakanje na lastnika ni zaključek. */
export function sporociloIzida(st: { faza: string; odgovor?: string | null; dogodki: ReadonlyArray<{ vrsta: string; besedilo?: string }> }, en: boolean): string {
  if (st.faza === "caka-potrditev" || st.faza === "caka-lastnika")
    return en ? "The task is waiting for you: open Tasks to answer or approve." : "Naloga čaka nate: v zavihku Naloge odgovori ali potrdi.";
  const zadnjaNapaka = [...st.dogodki].reverse().find((d) => d.vrsta === "napaka" && d.besedilo)?.besedilo;
  return st.odgovor || zadnjaNapaka || (en ? `Autonomous task (${st.faza}).` : `Avtonomna naloga zaključena (${st.faza}).`);
}

/** Programiranje je samo naloga, ki kaj spremeni ali preizkusi ali jo lastnik opiše s kodo; pregled ne sprašuje za primer vhod/izhod. */
export const tipNalogeProjekta = (p: Pick<Projekt, "merila" | "ciljLastnika">): "programiranje" | "splosno" =>
  p.merila.some((m) => m.vrsta === "sprememba" || m.vrsta === "preizkus") || jeProgramerskaNaloga(odprtiDel(p.ciljLastnika).odprto, "") ? "programiranje" : "splosno";

/**
 * En sam zagon potrjenega projekta (pogovor, gumb na kartici, telefon): pripne nalogo orkestratorja in jo požene v ozadju.
 * `vPogovor`: izid se po koncu zapiše v pogovor asistentke.
 */
export async function zazeniProjekt(root: string, projektId: string, o: { vPogovor?: boolean; odobrenNacrt?: boolean } = {}): Promise<{ projekt: Projekt; naloga: StanjeNaloge }> {
  const { orkestrator } = await import("./orkestrator.server.ts");
  const ork = orkestrator(root);
  const trenutni = await preberiProjekt(root, projektId);
  // okvirno oceno je lastnik potrdil samo, če je listino potrdil s klikom
  const brezStropa = trenutni?.ocenaPotrjena === true;
  const tip = trenutni ? tipNalogeProjekta(trenutni) : "splosno";
  // G4: ena živa naloga na delovno mapo (vzporedno prepisovanje datotek in zmeden sodnik)
  const izid = await pripniVProstoMapo(root, projektId, (cilj, pid) => ork.nova({ cilj, tip, enojnaPotrditev: true, projekt: pid, brezStropa, ...(trenutni?.nalogaOrkestratorja ? { nadaljuje: trenutni.nalogaOrkestratorja } : {}), ...(o.odobrenNacrt ? { odobrenNacrt: true } : {}) }));
  const en = izid.projekt.jezik === "en";
  // A8: zapis na disku (preživi ugasnitev Line); dostava ob koncu ali ob naslednjem branju pogovora
  const iz = await import("./izidi-cakajoci.server.ts");
  if (o.vPogovor) await iz.zabeleziCakajoci(root, izid.naloga.id, en).catch(() => undefined);
  void ork.teci(izid.naloga.id).then(async () => {
    if (!o.vPogovor) return;
    const { dodajIzidNaloge } = await import("./asistent-pogovor.server.ts");
    await iz.dostaviZakljuceneIzide(root, (id) => ork.preberi(id), (b, id) => dodajIzidNaloge(root, b, id), sporociloIzida);
  }).catch(() => undefined);
  return izid;
}

/**
 * Naloga na projekt: »Nadaljuj« je prišel med zapisom njenega konca in zaprtjem projekta, zato ga njen pozni konec ne sme zapreti.
 * `razlog` je zapisan, ko pozni konec medtem pride. Zapis velja samo za zadnji »Nadaljuj«.
 */
const prehiteniKonci = new Map<string, { naloga: string; razlog?: RazlogProjekta }>();
const kljucKonca = (root: string, projektId: string) => `${root}\n${projektId}`;

/** Nadaljevanje se ni zagnalo: pozni konec stare naloge spet velja; če je medtem že prišel, projekt zapre zdaj (narejen ostane narejen). */
function konecPoNeuspelemZagonu(root: string, prej: Projekt): Partial<Projekt> {
  const konec = prehiteniKonci.get(kljucKonca(root, prej.id));
  prehiteniKonci.delete(kljucKonca(root, prej.id));
  return konec?.razlog && prej.faza !== "narejeno" ? { faza: "ni-narejeno", razlog: konec.razlog } : {};
}

/**
 * Nadaljevanje ustavljenega projekta z isto potrjeno listino (vsaka ustavitev je nadaljevalna in ima viden razlog):
 * zastal projekt brez žive naloge ali projekt, ki se je končal kot ni-narejeno. Zavrnjena listina se ne nadaljuje.
 * Z `popravek` (lastnikovo besedilo po koncu naloge) se nadaljuje tudi narejen projekt.
 */
async function nadaljujProjektNotranje(root: string, projektId: string, naloge: ReadonlyArray<{ id: string; faza: string }>, o: { samodejno?: boolean; popravek?: string } = {}): Promise<Projekt> {
  const p = await preberiProjekt(root, projektId);
  if (!p || !p.listina?.potrjeno) throw new Error("Projekt nima potrjene listine.");
  // popravek po koncu: lastnikovo besedilo (kaj popraviti, dodelati) gre med njegova sporočila in s tem v navodilo delavcu
  const popravek = "popravek" in o ? (typeof o.popravek === "string" ? ocistiPopravek(o.popravek) : "") : null;
  if (popravek === "") throw new Error("Popravek je prazen.");
  const naloga = p.nalogaOrkestratorja ? naloge.find((n) => n.id === p.nalogaOrkestratorja) : undefined;
  const ziva = !!naloga && !KONCNE_FAZE_NALOGE.has(naloga.faza);
  // narejen projekt se odpre samo z lastnikovim popravkom; navaden »Nadaljuj« dokončanega dela ne začne znova
  const sme = !ziva && (p.faza === "izvajam" || p.faza === "preverjam" || (p.faza === "ni-narejeno" && p.razlog !== "listina") || (p.faza === "narejeno" && popravek !== null));
  if (!sme) throw new Error("Projekta ni mogoče nadaljevati.");
  // zapis 0.2.35 (zgostitev listine brez preverjanj) velja samo za končan projekt: znova odprt bi postal neberljiv
  if (p.listina.zgostitev !== zgostitevListine(p.id, p.listina, p.merila, p.koraki)) throw new Error("Listina starejše različice: začni novo nalogo.");
  // projekt »ni-narejeno« je njen konec že zaprl; »narejeno« ga je zaprl sodnik, konec naloge lahko še pride
  if (naloga && p.faza !== "ni-narejeno") prehiteniKonci.set(kljucKonca(root, projektId), { naloga: naloga.id });
  else prehiteniKonci.delete(kljucKonca(root, projektId));
  const ucinki = ucinkiProjekta(p);
  // popravek po opravljenem delu je nov krog z novim dokazom; dokler prvotno narocilo ni opravljeno, velja celo
  const novKrog = popravek !== null && !nedokazano(narocilaKroga(p), ucinki);
  return zapisiProjektNotranje(root, {
    ...p,
    // nadaljevanje istega kroga (popravek, »Nadaljuj«, samodejno, po ponovnem zagonu) dejanja ne zahteva z opominom
    brezOpomina: !novKrog,
    ...(novKrog ? { ucinki: { zunanji: false, lokalni: false }, vKrogu: razdeliBesedilo(popravek!).length } : { ucinki: p.ucinki && ucinki, ...(popravek && p.vKrogu ? { vKrogu: p.vKrogu + razdeliBesedilo(popravek).length } : {}) }),
    faza: "izvajam",
    razlog: null,
    sporocilaLastnika: popravek ? dodajDopolnilo(p, popravek) : p.sporocilaLastnika,
    ...(popravek ? { besede: dodajBesede(p.besede, o.popravek!) } : {}),
    // lastnikov »Nadaljuj« je nova odločitev (števec od začetka); samodejno nadaljevanje šteje do meje
    samodejno: o.samodejno ? (p.samodejno ?? 0) + 1 : 0,
    // tudi že dokazana merila se izmerijo znova: nadaljevanje lahko podre, kar je prej delovalo
    merila: p.merila.map((m) => ({ ...m, stanje: "odprto" as const, dokazId: null })),
    // G1: znova tece prvi se nedokazan korak (ne vedno k1: sicer bi bila dva koraka hkrati v teku)
    // odgovori korakov, ki jih je lastnik ze dobil s koncnim porocilom, se ne ponovijo
    koraki: ((prvi) => p.koraki.map((k, i) => ({ ...k, ...(p.faza === "narejeno" || p.razlog === "delno" ? { porocilo: undefined } : {}), ...(i === prvi ? { stanje: "tece" as const, poskusi: 0 } : {}) })))(
      Math.max(0, p.koraki.findIndex((k) => k.stanje !== "dokazan") >= 0 ? p.koraki.findIndex((k) => k.stanje !== "dokazan") : p.koraki.length - 1),
    ),
  });
}

/**
 * D2: nadaljevanje se ni zagnalo (nobena naloga ni bila pripeta): vrne samo polja, ki jih je spremenil `nadaljujProjekt`, na stanje
 * `prej`. Kar je medtem zapisal kdo drug (na primer novo lastnikovo sporočilo), ostane. Če je medtem pripeta naloga, ne naredi nič.
 */
/** Oblika, v kateri se popravek shrani med lastnikova sporocila (povrnitev ga mora iskati v isti obliki). */
function ocistiPopravek(b: string): string {
  return b.normalize("NFC").trim().slice(0, 2000);
}

export function povrniNadaljevanje(root: string, prej: Projekt, popravek?: string): Promise<Projekt | null> {
  return spremeniProjekt(root, prej.id, (sveze) => {
    if (sveze.nalogaOrkestratorja !== prej.nalogaOrkestratorja) return null;
    const sporocila = [...sveze.sporocilaLastnika];
    // brise se samo besedilo, ki ga je dodalo to nadaljevanje (popravek); navaden »Nadaljuj« ne doda nicesar.
    // shortcut: ob polni meji NAJVEC_SPOROCIL_LASTNIKA odrezano najstarejse sporocilo ni povrnjeno; nadgradi, ce meja postane majhna
    const i = popravek ? sporocila.lastIndexOf(ocistiPopravek(popravek)) : -1;
    if (i >= 0) sporocila.splice(i, 1);
    const j = popravek ? (sveze.besede ?? []).lastIndexOf(dodajBesede([], popravek)[0]!) : -1;
    return { ...sveze, faza: prej.faza, razlog: prej.razlog, samodejno: prej.samodejno, ucinki: prej.ucinki, brezOpomina: prej.brezOpomina, vKrogu: prej.vKrogu, besede: sveze.besede?.filter((_, n) => n !== j), merila: prej.merila, koraki: prej.koraki, sporocilaLastnika: sporocila, ...konecPoNeuspelemZagonu(root, prej) };
  });
}

export function nadaljujProjekt(root: string, projektId: string, naloge: ReadonlyArray<{ id: string; faza: string }>, o: { samodejno?: boolean; popravek?: string } = {}): Promise<Projekt> {
  return vVrstiZapisa(root, projektId, () => nadaljujProjektNotranje(root, projektId, naloge, o));
}

type NalogaZaProjekt = { id: string; faza: string; razlog?: string | null; okuzeno?: boolean };

/** Ali se ustavljen projekt lahko nadaljuje brez lastnika; razlog konca in oznaka nezaupane vsebine sta iz zapisa njegove naloge. */
function odlocitevZa(p: Projekt, naloga: NalogaZaProjekt | undefined, zastal: boolean): OdlocitevSamopopravila {
  const zadnjiPadec = zadnjiPadecDokazov(p.dokazi, p.merila.length);
  return odlocitevSamopopravila({
    zastal,
    faza: p.faza,
    razlogProjekta: p.razlog,
    listinaPotrjena: !!p.listina?.potrjeno,
    samodejno: p.samodejno ?? 0,
    // T-11: po izjavi »delno« je naloga že enkrat nadaljevala; o novi nalogi odloči lastnik
    razlogKonca: p.razlog === "delno" ? "neznano" : naloga ? (naloga.razlog ?? "neznano") : null,
    // izpis preverjanja pride iz delovne mape (nezaupano) in gre v navodilo nove naloge: vbrizg v njem šteje kot nezaupana vsebina
    // v navodilo gre tudi izpis zadnjega dokaza (uspelega ali padlega)
    okuzeno: !!naloga?.okuzeno || [zadnjiPadec, p.dokazi.at(-1)?.izpis].some((i) => !!i && zaznajVbrizg(i).nezaupano),
    zadnjiPadec,
  });
}

const VZROK_SL: Record<VzrokZastoja, string> = { prekinitev: "delo se je prekinilo", "napaka-modela": "klic modela ni uspel", zanka: "isti korak se je ponavljal brez napredka", merila: "merila še niso izpolnjena" };
const VZROK_EN: Record<VzrokZastoja, string> = { prekinitev: "the work was interrupted", "napaka-modela": "the model call failed", zanka: "the same step kept repeating without progress", merila: "the criteria are not met yet" };

/**
 * Samodejna odprava zastoja: če je vzrok ustavitve tak, da ga Lina lahko odpravi (samopopravilo.ts), projekt z isto potrjeno
 * listino nadaljuje sama in to pove v pogovoru; sicer ostane vprašanje lastniku. Teče pod istim zaklepom kot lastnikov
 * »Nadaljuj«, zato dva sprožilca ne pripneta dveh nalog. `o` je za preizkuse (brez pravega orkestratorja).
 */
export async function samodejnoNadaljuj(
  root: string,
  projektId: string,
  o: { naloge?: () => Promise<Array<NalogaZaProjekt & { nepreverjeno?: boolean }>>; zazeni?: (projektId: string) => Promise<unknown>; dovoljeno?: () => Promise<boolean>; povej?: (besedilo: string) => Promise<void> } = {},
): Promise<OdlocitevSamopopravila> {
  const dovoljeno = o.dovoljeno ?? (async () => {
    const { jeOrkestratorVklopljen } = await import("./orkestrator.server.ts");
    const { ustavljenoVse } = await import("./vrata-dejanj.server.ts");
    return (await jeOrkestratorVklopljen(root)) && !(await ustavljenoVse(root));
  });
  const beriNaloge = o.naloge ?? (async () => (await import("./orkestrator.server.ts")).orkestrator(root).seznam());
  return vVrstiProjekta(projektId, async (): Promise<OdlocitevSamopopravila> => {
    if (!(await dovoljeno())) return { nadaljuj: false, zakaj: "izklopljeno" };
    const p = await preberiProjekt(root, projektId);
    if (!p) return { nadaljuj: false, zakaj: "neznano" };
    const vse = await beriNaloge();
    const naloga = p.nalogaOrkestratorja ? vse.find((n) => n.id === p.nalogaOrkestratorja) : undefined;
    // naloga brez podpisa (zapis starejše izdaje) ni preverjena: o njej ne sklepamo
    if (naloga?.nepreverjeno) return { nadaljuj: false, zakaj: "neznano" };
    // projekt kaže na nalogo, ki je ni več (zapis izbrisan ali neveljaven): ali je brala nezaupano vsebino, se ne da več ugotoviti
    if (p.nalogaOrkestratorja && !naloga) return { nadaljuj: false, zakaj: "neznano" };
    const zastal = (p.faza === "izvajam" || p.faza === "preverjam") && (!naloga || KONCNE_FAZE_NALOGE.has(naloga.faza));
    const odl = odlocitevZa(p, naloga, zastal);
    if (!odl.nadaljuj) return odl;
    // »Ustavi vse« med odločanjem: preverba tik pred zagonom (nova() sama tega stikala ne bere)
    if (!(await dovoljeno())) return { nadaljuj: false, zakaj: "izklopljeno" };
    const n = await nadaljujProjekt(root, projektId, vse.filter((x) => !x.nepreverjeno), { samodejno: true });
    try {
      await (o.zazeni ? o.zazeni(projektId) : zazeniProjekt(root, projektId, { vPogovor: true }));
    } catch {
      // zagon ni uspel (na primer izklop med zagonom): projekt se vrne v prejšnje stanje, poskus se ne šteje, lastnik vidi vprašanje
      const zdaj = await preberiProjekt(root, projektId);
      // če je naloga kljub napaki nastala in teče, zapis projekta ostane pri njej
      const tece = (await beriNaloge().catch(() => [])).some((x) => x.id === zdaj?.nalogaOrkestratorja && x.id !== p.nalogaOrkestratorja && !KONCNE_FAZE_NALOGE.has(x.faza));
      if (zdaj && !tece) await spremeniProjekt(root, projektId, (sv) => ({ ...sv, faza: p.faza, razlog: p.razlog, samodejno: p.samodejno ?? 0, merila: p.merila, koraki: p.koraki, ...konecPoNeuspelemZagonu(root, p) }));
      return { nadaljuj: false, zakaj: "neznano" };
    }
    const besedilo = n.jezik === "en"
      ? `Work on "${n.ciljLastnika.slice(0, 80)}" stopped: ${VZROK_EN[odl.vzrok]}. I am fixing the cause and continuing (${n.samodejno}/${NAJVEC_SAMODEJNIH_NADALJEVANJ}).`
      : `Delo »${n.ciljLastnika.slice(0, 80)}« se je ustavilo: ${VZROK_SL[odl.vzrok]}. Odpravljam vzrok in nadaljujem sama (${n.samodejno}/${NAJVEC_SAMODEJNIH_NADALJEVANJ}).`;
    await (o.povej ? o.povej(besedilo) : (await import("./asistent-pogovor.server.ts")).dodajSporociloLine(root, besedilo, { izVirov: true })).catch(() => undefined);
    return odl;
  });
}

/**
 * Naloga projekta je dosegla okvirno oceno, ki jo je lastnik potrdil z listino, in teče naprej (lastnik 6. 12. 2026): obvestilo v pogovor,
 * poraba do zdaj (iz zapisa naloge, ne iz besedila modela) in nova ocena; vmesno poročilo o narejenem je v seji naloge. Lastnik lahko delo kadarkoli ustavi.
 */
export async function obvestiOMeji(
  root: string,
  projektId: string,
  d: { koraki: number; zetoni: number; minut: number; seMinut: number; seZetonov: number },
  povej?: (besedilo: string) => Promise<unknown>,
): Promise<void> {
  const p = await preberiProjekt(root, projektId);
  if (!p) return;
  const besedilo = p.jezik === "en"
    ? `Work on "${p.ciljLastnika.slice(0, 80)}" has reached the estimate you confirmed. So far: ${d.koraki} steps, ${d.minut} min, ${d.zetoni} tokens; what is done is in the task's session. I am continuing; new estimate: up to ${d.seMinut} more min and ${d.seZetonov} tokens. You can stop the work at any time; what is done stays.`
    : `Delo »${p.ciljLastnika.slice(0, 80)}« je doseglo okvirno oceno, ki si jo potrdil. Do zdaj: ${d.koraki} korakov, ${d.minut} min, ${d.zetoni} žetonov; kaj je narejeno, je v seji naloge. Nadaljujem; nova ocena: še do ${d.seMinut} min in ${d.seZetonov} žetonov. Delo lahko kadarkoli ustaviš; narejeno ostane.`;
  await (povej ? povej(besedilo) : (await import("./asistent-pogovor.server.ts")).dodajSporociloLine(root, besedilo, { izVirov: true }));
}

/** Pogled projekta za kartico v zavihku Računalnik (brez surovih dokazov; izpis je že zakrit ob merjenju). */
export type JavniProjekt = {
  id: string;
  cilj: string;
  faza: FazaProjekta;
  razlog: RazlogProjekta;
  listina: { povzetek: string; neBom: string[]; vprasalBomZa: string[]; zgostitev: string; potrjeno: string | null } | null;
  merila: Array<{ id: string; besedilo: string; vrsta: VrstaMerila; stanje: StanjeMerila; opis: string; preverjanje: Preverjanje }>;
  /** G5: nacrt (vec kot en korak se lahko pred potrditvijo brise in preureja) */
  koraki: Array<{ id: string; naslov: string }>;
  poskusi: number;
  najvecPoskusov: number;
  zadnjiPadec: string | null;
  delovnaMapa: string | null;
  naloga: string | null;
  /** Potrjen projekt brez žive naloge (ponovni zagon Line, prekinjen delavec): ne teče, čaka »Nadaljuj«. */
  zastal: boolean;
  /** kolikokrat zapored je Lina po ustavitvi nadaljevala sama */
  samodejno: number;
  /** ustavljen projekt, ki ga Lina ne nadaljuje sama: zakaj ne (lastnik to vidi ob vprašanju »Nadaljujem?«) */
  samaNe: ZakajNeSama | null;
  cakaLastnika: boolean;
  /** Okvirna ocena, s katero naloga res teče (meja enega kroga): lastnik jo potrdi skupaj z listino. */
  ocena: { minut: number; zetonov: number };
  zacetek: string;
  posodobljeno: string;
};

const HRANI_KONCANE_PROJEKTE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Živi projekti in končani zadnjih 7 dni, najnovejši najprej (največ 20).
 * shortcut: vsak klic prebere in preveri podpis vseh datotek v projekti/; ob več sto projektih dodaj indeks.
 */
export async function seznamProjektov(root: string, naloge: ReadonlyArray<NalogaZaProjekt>): Promise<JavniProjekt[]> {
  const dir = resolveDataDir(root);
  const imena = await readdir(mapaProjektov(dir)).catch(() => [] as string[]);
  const zdaj = Date.now();
  const izhod: JavniProjekt[] = [];
  for (const ime of imena) {
    if (!ime.endsWith(".json")) continue;
    const p = await preberiProjekt(dir, ime.slice(0, -5));
    if (!p) continue;
    // končani in nikoli potrjeni projekti po 7 dneh ne zasedajo več seznama
    const miruje = p.faza === "narejeno" || p.faza === "ni-narejeno" || p.faza === "cakam-listino";
    if (miruje && zdaj - Date.parse(p.posodobljeno) > HRANI_KONCANE_PROJEKTE_MS) continue;
    const naloga = p.nalogaOrkestratorja ? naloge.find((n) => n.id === p.nalogaOrkestratorja) : undefined;
    const zastal = (p.faza === "izvajam" || p.faza === "preverjam") && (!naloga || KONCNE_FAZE_NALOGE.has(naloga.faza));
    const padlo = p.merila.some((m) => m.stanje === "padlo");
    izhod.push({
      id: p.id,
      cilj: p.ciljLastnika,
      faza: p.faza,
      razlog: p.razlog,
      listina: p.listina ? { povzetek: p.listina.povzetek, neBom: p.listina.neBom, vprasalBomZa: p.listina.vprasalBomZa, zgostitev: p.listina.zgostitev, potrjeno: p.listina.potrjeno } : null,
      merila: p.merila.map((m) => ({ id: m.id, besedilo: m.besedilo, vrsta: m.vrsta, stanje: m.stanje, opis: opisPreverjanja(m.preverjanje), preverjanje: m.preverjanje })),
      koraki: p.koraki.map((k) => ({ id: k.id, naslov: k.naslov })),
      poskusi: Math.max(0, ...p.koraki.map((k) => k.poskusi)),
      najvecPoskusov: NAJVEC_POSKUSOV_KORAKA,
      zadnjiPadec: padlo ? zadnjiPadecDokazov(p.dokazi, p.merila.length) : null,
      delovnaMapa: p.delovnaMapa,
      naloga: p.nalogaOrkestratorja,
      zastal,
      samodejno: p.samodejno ?? 0,
      samaNe: zastal || p.faza === "ni-narejeno" ? ((odl) => (odl.nadaljuj ? null : odl.zakaj))(odlocitevZa(p, naloga, zastal)) : null,
      cakaLastnika: p.faza === "cakam-listino" || p.faza === "cakam-lastnika" || zastal,
      ocena: { minut: Math.round(PRIVZETI_PRORACUN.rokMs / 60_000), zetonov: PRIVZETI_PRORACUN.najvecZetonov },
      zacetek: p.zacetek,
      posodobljeno: p.posodobljeno,
    });
  }
  return izhod.sort((a, b) => b.posodobljeno.localeCompare(a.posodobljeno)).slice(0, 20);
}

/** Lastnikova sporocila, kot jih je delavec videl ob zadnjem klicu modela (samo v pomnilniku: po ponovnem zagonu jih prvi klic dobi vsa). */
const videnaSporocila = new Map<string, string>();

/**
 * 2/4: Zgradi svež kontekstni blok iz podpisanega Projekta na disku (za vbrizg pred `km(...)` v orkestratorju).
 */
export async function kontekstZaModel(root: string, stanje: Pick<StanjeNaloge, "projekt">): Promise<string | null> {
  if (!stanje.projekt) return null;
  const p = await preberiProjekt(root, stanje.projekt);
  if (!p) return null;
  videnaSporocila.set(kljucKonca(root, p.id), JSON.stringify(p.sporocilaLastnika));
  return sestaviKontekstProjekta(p);
}

/**
 * Preizkus in gradnja izvajata kodo iz delovne mape (lahko jo je napisal model): samo v peskovniku brez omrežja, s skritim domom in
 * čistim okoljem. Brez bwrap, brez programa ali z mapo, ki zajema ves dom: null (ni dokaza).
 * shortcut: gradle v peskovniku brez ~/.gradle in omrežja ne uspe - gradnje Androida preverja CI.
 */
async function peskovnikZaPreverbo(root: string, mapa: string, prog: string, platforma?: NodeJS.Platform, samoBranje = false) {
  const { najdiNaPoti, ovojPeskovnikaZaMapo } = await import("./claude-naloge.server.ts");
  const dom = homedir();
  const prava = await realpath(mapa).catch(() => null);
  const pravDom = await realpath(dom).catch(() => dom);
  if (!prava || prava === pravDom || pravDom.startsWith(prava === "/" ? "/" : `${prava}/`)) return null;
  // vez mape pride za skritimi: mapa s podatki Line ali skrita mapa v domu bi jih spet odkrila (delovne kopije Line so izjema)
  const podatki = await realpath(resolveDataDir(root)).catch(() => path.resolve(resolveDataDir(root)));
  const pod = (a: string, b: string) => a === b || a.startsWith(`${b}/`);
  const vDomu = path.relative(pravDom, prava);
  if (!vDelu(podatki, prava) && (pod(podatki, prava) || pod(prava, podatki) || (!vDomu.startsWith("..") && vDomu.split("/").some((d) => d.startsWith("."))))) return null;
  const program = prog.startsWith("./") ? prog : najdiNaPoti(prog);
  if (!program) return null;
  const mapaPrograma = path.isAbsolute(program) ? path.dirname(program) : null;
  const ovoj = await ovojPeskovnikaZaMapo(root, { platforma }, prava, { skrijDom: dom, samoBranje, beri: [...(mapaPrograma ? [mapaPrograma, path.dirname(mapaPrograma)] : []), ...(await izIzvoraKopije(root, prava, samoBranje))] });
  if (!ovoj) return null;
  const env: NodeJS.ProcessEnv = { HOME: dom, LANG: process.env.LANG ?? "C.UTF-8", PATH: [...(mapaPrograma ? [mapaPrograma] : []), "/usr/local/bin", "/usr/bin", "/bin"].join(":") };
  return { ovoj, program, env };
}

/**
 * Delovna kopija ima node_modules kot povezavo v izvorni projekt (in .git kot kazalec nanj), ta pa je pod skritim domom: samo za branje
 * se doda iz izvora v PODPISANEM stanju kopije (nikoli po povezavi iz kopije - koda bi jo preusmerila). .git samo za preverbo drevesa.
 */
async function izIzvoraKopije(root: string, mapa: string, zGit: boolean): Promise<string[]> {
  const { kopijaZaPot } = await import("./razvojni-tok.server.ts");
  const k = await kopijaZaPot(root, mapa).catch(() => null);
  return k ? [path.join(k.izvor, "node_modules"), ...(zGit ? [path.join(k.izvor, ".git")] : [])] : [];
}

/** Izmeri eno merilo s kodo (brez lupine, stroga dovoljena lista ukazov, zakrite skrivnosti). */
export async function preveriMerilo(
  projekt: Projekt,
  merilo: Merilo,
  korakId: string,
  root: string = process.cwd(),
  odv: { platforma?: NodeJS.Platform; /** orodje naloge je na tem racunalniku uspelo kaj spremeniti */ ucinek?: boolean } = {},
): Promise<Dokaz> {
  const cas = new Date().toISOString();
  const baseDir = projekt.delovnaMapa;
  const prev = merilo.preverjanje;

  if (prev.vrsta === "rocno") {
    return {
      id: novIdDokaza(),
      meriloId: merilo.id,
      korakId,
      vrsta: "rocno",
      uspeh: merilo.stanje === "dokazano",
      izpis: prev.vprasanje.slice(0, NAJVEC_IZPISA_DOKAZA),
      koda: null,
      sha256: null,
      pot: null,
      cas,
      vir: "lastnik",
    };
  }

  if (!baseDir) {
    return {
      id: novIdDokaza(),
      meriloId: merilo.id,
      korakId,
      vrsta: merilo.vrsta,
      uspeh: false,
      izpis: "Projekt nima nastavljene delovne mape za preverjanje.",
      koda: null,
      sha256: null,
      pot: null,
      cas,
      vir: "orodje",
    };
  }

  if (prev.vrsta === "sprememba") {
    // jedro pise mtime z grobo uro (nekaj ms za Date.now), FAT/exFAT na 2 s: datoteka tik po odprtju mora steti kot sprememba
    const od = Date.parse(prev.od) - 2000;
    const spremenjene: string[] = [];
    const datoteke = await datotekeMape(baseDir, 12, 50_000);
    for (const d of datoteke) {
      const st = await stat(d).catch(() => null);
      if (st && st.mtimeMs >= od) spremenjene.push(path.relative(baseDir, d));
    }
    // premik, preimenovanje in kopija ohranijo cas datoteke, spremenijo pa cas mape; steje samo ob uspelem orodju te naloge in brez
    // zgornjega odbitka (prazno mapo je lahko tik pred odprtjem pripravila Lina)
    if (odv.ucinek) for (const m of new Set([baseDir, ...datoteke.map((d) => path.dirname(d))])) {
      const st = await stat(m).catch(() => null);
      if (st && st.mtimeMs >= Date.parse(prev.od) + 1) spremenjene.push(path.relative(baseDir, m) || ".");
    }
    const uspeh = spremenjene.length > 0;
    const seznam = spremenjene.sort().slice(0, 20).join(", ");
    return {
      id: novIdDokaza(),
      meriloId: merilo.id,
      korakId,
      vrsta: "sprememba",
      uspeh,
      izpis: uspeh ? `Nove ali spremenjene datoteke (${spremenjene.length}): ${seznam}` : "V delovni mapi ni nobene nove ali spremenjene datoteke.",
      koda: null,
      sha256: uspeh ? createHash("sha256").update(spremenjene.sort().join("\n")).digest("hex") : null,
      pot: null,
      cas,
      vir: "orodje",
    };
  }

  if (prev.vrsta === "datoteka" || prev.vrsta === "besedilo") {
    if (!jeVarnaRelativnaPot(prev.pot)) {
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: false,
        izpis: `Nevarna relativna pot: ${prev.pot}`,
        koda: null,
        sha256: null,
        pot: null,
        cas,
        vir: "orodje",
      };
    }
    const polna = path.resolve(baseDir, prev.pot);
    if (!polna.startsWith(path.resolve(baseDir) + path.sep)) {
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: false,
        izpis: "Pot beži izven delovne mape.",
        koda: null,
        sha256: null,
        pot: prev.pot,
        cas,
        vir: "orodje",
      };
    }
    try {
      const ls = await lstat(polna);
      if (ls.isSymbolicLink() || !ls.isFile()) {
        return {
          id: novIdDokaza(),
          meriloId: merilo.id,
          korakId,
          vrsta: merilo.vrsta,
          uspeh: false,
          izpis: `Pot ${prev.pot} ni navadna datoteka.`,
          koda: null,
          sha256: null,
          pot: prev.pot,
          cas,
          vir: "orodje",
        };
      }
      const st = await stat(polna);
      const vsebina = await readFile(polna);
      const sha256 = createHash("sha256").update(vsebina).digest("hex");
      if (prev.vrsta === "datoteka") {
        const uspeh = st.size >= prev.minBajtov;
        return {
          id: novIdDokaza(),
          meriloId: merilo.id,
          korakId,
          vrsta: "datoteka",
          uspeh,
          izpis: uspeh ? `Datoteka ${prev.pot} obstaja (${st.size} B).` : `Datoteka ${prev.pot} je premajhna (${st.size} B < ${prev.minBajtov} B).`,
          koda: null,
          sha256,
          pot: prev.pot,
          cas,
          vir: "orodje",
        };
      }
      const txt = vsebina.toString("utf8");
      const uspeh = txt.includes(prev.vsebuje);
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: "besedilo",
        uspeh,
        izpis: uspeh
          ? `Datoteka ${prev.pot} vsebuje zahtevani niz.`
          : `Datoteka ${prev.pot} ne vsebuje pričakovanega niza »${prev.vsebuje.slice(0, 80)}«.`,
        koda: null,
        sha256,
        pot: prev.pot,
        cas,
        vir: "orodje",
      };
    } catch {
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: false,
        izpis: `Datoteka ${prev.pot} ne obstaja.`,
        koda: null,
        sha256: null,
        pot: prev.pot,
        cas,
        vir: "orodje",
      };
    }
  }

  if (prev.vrsta === "preizkus" || prev.vrsta === "gradnja") {
    if (!jeVarenUkazPreverjanja(prev.ukaz)) {
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: false,
        izpis: `Nedovoljen ukaz preverjanja: ${prev.ukaz[0] ?? ""}`,
        koda: null,
        sha256: null,
        pot: null,
        cas,
        vir: "preizkus",
      };
    }
    const [prog, ...args] = prev.ukaz;
    const parser = prev.vrsta === "preizkus" ? prev.parser : "koda-0";
    const peskovnik = await peskovnikZaPreverbo(root, baseDir, prog!, odv.platforma);
    if (!peskovnik) {
      return {
        id: novIdDokaza(), meriloId: merilo.id, korakId, vrsta: merilo.vrsta, uspeh: false,
        izpis: "Peskovnik (bwrap) za preverbo ni na voljo, zato preizkus ni pognan in uspeha ni mogoče potrditi.",
        koda: null, sha256: null, pot: null, cas, vir: "preizkus",
      };
    }
    try {
      const { stdout, stderr } = await execFileAsync(peskovnik.ovoj[0]!, [...peskovnik.ovoj.slice(1), peskovnik.program, ...args], {
        cwd: baseDir,
        timeout: ROK_PREVERJANJA_MS,
        env: peskovnik.env,
        maxBuffer: 512 * 1024,
      });
      // razčleni se cel izpis (seštevek TAP je na koncu), shrani pa glava in rep
      const zdruzen = zakrijZnaneSkrivnosti(`${stdout}\n${stderr}`.trim());
      const izid = razcleniDokazPreizkusa(parser, zdruzen, 0);
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: izid.uspeh,
        izpis: skrajsajIzpis(`${izid.povzetek}\n${zdruzen}`.trim()),
        koda: 0,
        sha256: createHash("sha256").update(zdruzen).digest("hex"),
        pot: null,
        cas,
        vir: "preizkus",
      };
    } catch (err: unknown) {
      const e = err as { code?: number | string | null; killed?: boolean; signal?: string | null; stdout?: string; stderr?: string; message?: string };
      const { koda, namig } = vzrokPadcaUkaza(e, ROK_PREVERJANJA_MS / 1000);
      const zdruzen = zakrijZnaneSkrivnosti(`${e.stdout ?? ""}\n${e.stderr ?? ""}\n${e.message ?? ""}`.trim());
      const izid = razcleniDokazPreizkusa(parser, zdruzen, koda);
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: false,
        izpis: skrajsajIzpis(`${namig ? `${namig}\n` : ""}${izid.povzetek}\n${zdruzen}`.trim()),
        koda,
        sha256: createHash("sha256").update(zdruzen).digest("hex"),
        pot: null,
        cas,
        vir: "preizkus",
      };
    }
  }

  // drevo: preveri git status. Nastavitve repozitorija v mapi so nezaupne (fsmonitor, filtri izvajajo programe): isti peskovnik, samo branje
  try {
    const peskovnik = await peskovnikZaPreverbo(root, baseDir, "git", odv.platforma, true);
    if (!peskovnik) throw new Error("peskovnik (bwrap) ni na voljo");
    const { stdout } = await execFileAsync(peskovnik.ovoj[0]!, [...peskovnik.ovoj.slice(1), peskovnik.program, "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "status", "--porcelain"],
      { cwd: baseDir, timeout: 15_000, env: { ...peskovnik.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ATTR_NOSYSTEM: "1" } });
    const spremenjene = stdout
      .split("\n")
      .map((l) => l.slice(3).trim())
      .filter(Boolean);
    const uspeh = prev.morajoBitiSpremenjene
      ? prev.poti.every((p) => spremenjene.some((s) => s === p || s.endsWith(`/${p}`)))
      : prev.poti.every((p) => !spremenjene.some((s) => s === p || s.endsWith(`/${p}`)));
    return {
      id: novIdDokaza(),
      meriloId: merilo.id,
      korakId,
      vrsta: "drevo",
      uspeh,
      izpis: uspeh ? "Stanje drevesa Git ustreza merilu." : `Stanje drevesa Git ne ustreza (spremenjene: ${spremenjene.join(", ") || "nobena"}).`,
      koda: 0,
      sha256: createHash("sha256").update(stdout).digest("hex"),
      pot: null,
      cas,
      vir: "git",
    };
  } catch (err) {
    return {
      id: novIdDokaza(),
      meriloId: merilo.id,
      korakId,
      vrsta: "drevo",
      uspeh: false,
      izpis: `Git status ni uspel: ${err instanceof Error ? err.message : "napaka"}`,
      koda: 1,
      sha256: null,
      pot: null,
      cas,
      vir: "git",
    };
  }
}

/** Ucinki dosedanjih nalog kroga z `se` vred. Zapis brez podatka (starejsa razlicica): raje nicesar ne zahtevamo znova, kot da bi Lina dvakrat poslala. */
function ucinkiProjekta(p: Pick<Projekt, "ucinki">, se?: UcinkiNaloge): UcinkiNaloge {
  const prej = p.ucinki ?? { zunanji: true, lokalni: true };
  return { zunanji: prej.zunanji || !!se?.zunanji, lokalni: prej.lokalni || !!se?.lokalni, ...(p.ucinki?.odpovedano && !se?.zunanji ? { odpovedano: true as const } : {}) };
}

/** Vsak konec naloge (tudi ustavitev, meja, napaka) zapise v projekt, kaj je ze za njo in izid katerih korakov ni znan: nadaljevanje je nova naloga. */
export function zapomniKonecNaloge(root: string, projektId: string, k: { ucinki: UcinkiNaloge; odgovori: SporociloLastnika[]; neznani: string[] }): Promise<Projekt | null> {
  return spremeniProjekt(root, projektId, (p) => {
    // zapis brez podatka (0.2.63) ostane brez njega, dokler Lina res česa ne spremeni
    const ucinki = p.ucinki ? ucinkiZaNaprej(narocilaKroga(p), k.odgovori, ucinkiProjekta(p, k.ucinki)) : k.ucinki.lokalni ? ucinkiProjekta(p) : undefined;
    const novi = !!ucinki && (ucinki.zunanji !== p.ucinki?.zunanji || ucinki.lokalni !== p.ucinki?.lokalni || ucinki.odpovedano !== p.ucinki?.odpovedano);
    const negotovi = k.neznani.length > 0 || !!p.negotovi?.length;
    return novi || negotovi ? { ...p, ...(novi ? { ucinki } : {}), ...(negotovi ? { negotovi: k.neznani } : {}) } : null;
  });
}

/** Porocilo z resnicnim stavkom (opombaBrezUcinka) po narocilih in ucinkih vseh nalog kroga; `merjeno` = izpolnjena merila dokazejo ucinek na racunalniku. */
function zOpombo(p: Projekt, porocilo: string, ucinki: UcinkiNaloge, odgovori: SporociloLastnika[], merjeno = false): string {
  // stevilo klicev je znano samo za to nalogo: ce je kaj navzven storila ze prejsnja, se ne primerja
  const u = { ...ucinkiProjekta(p, ucinki), ...(p.ucinki?.zunanji === false && ucinki.klicev !== undefined ? { klicev: ucinki.klicev } : {}) };
  const narocila = zOdgovori(narocilaKroga(p), odgovori);
  // jasno lokalno narocilo projekta presodijo merila ali NI POTRJENO, ne opomba
  const opomba = opombaBrezUcinka(narocila, merjeno || namenCilja(narocila).lokalno ? { ...u, lokalni: true } : u, p.jezik === "en", porocilo);
  return opomba ? `${porocilo}\n\n${opomba}` : porocilo;
}
/** Enako za nalogo projekta, ki se je ustavila mimo sodnika. */
export async function zOpomboKroga(root: string, projektId: string, porocilo: string, ucinki: UcinkiNaloge, odgovori: SporociloLastnika[]): Promise<string> {
  const p = await preberiProjekt(root, projektId);
  return p ? zOpombo(p, porocilo, ucinki, odgovori) : porocilo;
}

export type IzidKoncaDelavca =
  | { odlocitev: "nadaljuj"; sporocilo: string; /** T-11: enkratna prošnja, ki jo orkestrator šteje */ prosnja?: "delno" | "izjava" | "dejanje" }
  // null: končano brez meril in brez izjave delavca (konec, a ne uspeh v učenju)
  | { odlocitev: "koncaj"; razlog: "dosezeno" | "neuspeh" | null; porocilo: string };

/** T-11: izjava delavca o izidu naloge in katera enkratna prošnja je še dovoljena. */
export type ZakljucekDelavca = { izjava?: IzjavaDelavca; smeNadaljevati?: boolean; smeVprasati?: boolean;
  /** 0.2.64: kaj so uspela orodja naloge pustila za seboj (dnevnik-dejanj.ts ucinkiNaloge); brez tega podatka se dejanje ne presoja. */
  ucinki?: UcinkiNaloge; /** delavec sme dobiti še en krog, da naročeno dejanje izvede */ smeIzvesti?: boolean;
  /** 0.2.64: lastnikove besede iz te naloge, po vrsti: dopolnilo lahko dejanje doda ali odpove, odgovor na vprašanje ga samo odpove. */
  odgovori?: SporociloLastnika[];
  /** N4: naloga je kaj izvedla, porocilo pa ne navaja izida nobenega orodja (cilj-naloge.ts dokazIzOrodij). */
  brezIzidaOrodij?: boolean };

/**
 * 3/4: Sodnik ob koncu delavca orkestratorja.
 * - Če ima projekt preverljiva merila, jih požene s kodo; brez dokaza nikoli ne postavi `narejeno`.
 * - Če katero merilo pade in so še poskusi (< 3), vrne zanko v `tece` z izpisom padlega dokaza.
 * - Če projekt nima nobenih strojnih meril (čista raziskovalna/izvedbena naloga), zaključi z odgovorom delavca.
 * - T-11: izjava »delno« ali »ni_opravljeno« prevlada nad izpolnjenimi merili; »opravljeno« padlega merila nikoli ne nadomesti.
 * - 0.2.64: naročilo, ki hoče dejanje (»pošlji Ani«), brez uspelega orodja s takim učinkom ni opravljeno, tudi če delavec to trdi.
 */
export async function obKoncuDelavca(
  root: string,
  stanje: Pick<StanjeNaloge, "id" | "projekt" | "odgovor">,
  odgovorModela: string,
  zakljucek: ZakljucekDelavca = {},
): Promise<IzidKoncaDelavca> {
  if (!stanje.projekt) {
    return { odlocitev: "koncaj", razlog: "dosezeno", porocilo: odgovorModela };
  }
  let p = await preberiProjekt(root, stanje.projekt);
  if (!p) {
    return { odlocitev: "koncaj", razlog: "neuspeh", porocilo: "Podpisani zapis projekta ni dosegljiv." };
  }
  // dopolnilo, ki je prislo med zadnjim klicem modela: naloga se ne konca brez njega (enako kot popravkiMedDelom v orkestratorju)
  const kljuc = kljucKonca(root, p.id), videna = videnaSporocila.get(kljuc);
  videnaSporocila.delete(kljuc);
  if (videna !== undefined && videna !== JSON.stringify(p.sporocilaLastnika)) {
    return {
      odlocitev: "nadaljuj",
      sporocilo: p.jezik === "en"
        ? "Meanwhile the owner sent a new message (DODATNA SPOROČILA LASTNIKA in the project block). Take it into account, then give the complete final report."
        : "Lastnik je medtem poslal novo sporočilo (DODATNA SPOROČILA LASTNIKA v bloku projekta). Upoštevaj ga, nato podaj celotno končno poročilo.",
    };
  }

  const tekoci = p.koraki.find((k) => k.stanje === "tece") ?? p.koraki[0];
  const korakId = tekoci?.id ?? "k1";

  // G1: vmesni korak (sledi mu še nepotrjen korak) se zapre in delavec dobi naslednjega; vsa merila se merijo šele ob zadnjem
  const idxTekoci = p.koraki.findIndex((k) => k.id === korakId);
  const naslednji = idxTekoci >= 0 ? p.koraki[idxTekoci + 1] : undefined;
  if (naslednji && naslednji.stanje === "cakam") {
    const en = p.jezik === "en";
    // G7: korak se zapre sele, ko so izmerjena njegova merila (datoteke, ki jih omenja); po 3 neuspehih odloci polno merjenje spodaj
    const koraknaMerila = p.merila.filter((m) => (tekoci?.merila ?? []).includes(m.id));
    const padliVmesni: string[] = [];
    for (const m of koraknaMerila) if (!(await preveriMerilo(p, m, korakId, root)).uspeh) padliVmesni.push(m.besedilo);
    if (padliVmesni.length && (tekoci?.poskusi ?? 0) < 3) {
      await spremeniProjekt(root, p!.id, (sv) => ({ ...sv, koraki: sv.koraki.map((k) => (k.id === korakId ? { ...k, poskusi: k.poskusi + 1 } : k)) }));
      return {
        odlocitev: "nadaljuj",
        sporocilo: en ? `STEP ${korakId} is not done yet: ${padliVmesni.join("; ")}. Finish it first.` : `KORAK ${korakId} še ni končan: ${padliVmesni.join("; ")}. Najprej ga dokončaj.`,
      };
    }
    p = (await spremeniProjekt(root, p!.id, (sv) => ({
      ...sv,
      faza: "izvajam",
      koraki: sv.koraki.map((k) => (k.id === korakId ? { ...k, stanje: "dokazan" as const, zadnjiIzid: izidZaprtegaKoraka(koraknaMerila.length, padliVmesni.length), predaja: predajaKoraka(odgovorModela), porocilo: odgovorModela } : k.id === naslednji.id ? { ...k, stanje: "tece" as const } : k)),
    }))) ?? p;
    return {
      odlocitev: "nadaljuj",
      sporocilo: en
        ? `STEP ${korakId} is done. Now do ONLY the next step ${naslednji.id}: ${naslednji.navodilo}`
        : `KORAK ${korakId} je končan. Zdaj izvedi SAMO naslednji korak ${naslednji.id}: ${naslednji.navodilo}`,
    };
  }

  // v pogovor gre samo konec naloge: porocilo prinese tudi odgovore prejsnjih korakov, sicer jih lastnik nikoli ne vidi
  odgovorModela = [...p.koraki.flatMap((k) => (k.id !== korakId && k.porocilo && !odgovorModela.includes(k.porocilo) ? [k.porocilo] : [])), odgovorModela].join("\n\n");
  const { izjava } = zakljucek;
  const en = p.jezik === "en";
  const porociloModela = (merjeno: boolean): string => (zakljucek.ucinki ? zOpombo(p!, odgovorModela, zakljucek.ucinki, zakljucek.odgovori ?? [], merjeno) : odgovorModela);
  const koncajDelno = async (meritve: Partial<Projekt> = {}): Promise<IzidKoncaDelavca> => {
    const ostalo = izjava?.ostalo?.length ? izjava.ostalo.join("; ") : "";
    if (zakljucek.smeNadaljevati) {
      return {
        odlocitev: "nadaljuj",
        prosnja: "delno",
        sporocilo: en
          ? `By your own statement the task is not fully done${ostalo ? `: ${ostalo}` : ""}. Finish what you can without the owner, declare the outcome again with ${IME_ZAKLJUCKA}, then give the complete final report.`
          : `Naloga po tvoji izjavi še ni v celoti opravljena${ostalo ? `: ${ostalo}` : ""}. Dokončaj, kar lahko brez lastnika, nato izid znova izjavi z ${IME_ZAKLJUCKA} in podaj celotno končno poročilo.`,
      };
    }
    await spremeniProjekt(root, p!.id, (sv) => ({ ...sv, ...meritve, faza: "ni-narejeno", razlog: "delno", koraki: sv.koraki.map((k) => (k.id === korakId ? { ...k, stanje: "padel" as const } : k)) }));
    const naslov = izjava?.izid === "ni_opravljeno" ? (en ? "NOT DONE." : "NI NAREJENO.") : en ? "NOT FULLY DONE." : "NI V CELOTI NAREJENO.";
    return { odlocitev: "koncaj", razlog: "neuspeh", porocilo: `${naslov}${ostalo ? ` ${en ? "Remaining" : "Manjka"}: ${ostalo}` : ""}\n\n${porociloModela(!!meritve.merila)}` };
  };
  const prosiIzjavo: IzidKoncaDelavca = {
    odlocitev: "nadaljuj",
    prosnja: "izjava",
    sporocilo: en
      ? `Before the end, declare the outcome of the task with ${IME_ZAKLJUCKA} (opravljeno = done, delno = partly, ni_opravljeno = not done). Your report is saved; do not repeat it, then answer only [KONEC].`
      : `Pred koncem izjavi izid naloge z ${IME_ZAKLJUCKA} (opravljeno, delno ali ni_opravljeno). Poročilo je shranjeno; ne ponavljaj ga, nato odgovori samo [KONEC].`,
  };
  const niVsega = izjava !== undefined && izjava.izid !== "opravljeno";
  /** null = naročenega dejanja ne manjka. Izpolnjena merila dokažejo učinek na računalniku, pošiljanja in objave ne. */
  const narocila = zOdgovori(narocilaKroga(p), zakljucek.odgovori ?? []);
  const u = zakljucek.ucinki && ucinkiProjekta(p, zakljucek.ucinki);
  const brezDejanja = async (meritve?: Partial<Projekt>): Promise<IzidKoncaDelavca | null> => {
    if (!u || !nedokazano(narocila, meritve ? { ...u, lokalni: true } : u)) return null;
    if (zakljucek.smeIzvesti && !p!.brezOpomina && smeOpomniti(narocilaKroga(p!))) {
      return {
        odlocitev: "nadaljuj",
        prosnja: "dejanje",
        sporocilo: prosnjaZaDejanje(en, IME_ZAKLJUCKA),
      };
    }
    // razlog »delno«: o novem poskusu odloči lastnik (samodejno nadaljevanje bi dejanje lahko ponovilo)
    await spremeniProjekt(root, p!.id, (sv) => ({ ...sv, ...meritve, faza: "ni-narejeno", razlog: "delno", koraki: sv.koraki.map((k) => (k.id === korakId ? { ...k, stanje: "padel" as const } : k)) }));
    return { odlocitev: "koncaj", razlog: "neuspeh", porocilo: `${naslovBrezDejanja(en)}\n\n${namenCilja(narocila).zunanje ? odgovorModela : porociloModela(false)}` };
  };

  // Če ni nobenih formalnih meril (npr. splošno preverjanje), zaključimo čisto
  if (p.merila.length === 0) {
    if (zakljucek.smeVprasati) return prosiIzjavo;
    if (niVsega) return koncajDelno();
    const manjka = await brezDejanja();
    if (manjka) return manjka;
    await spremeniProjekt(root, p!.id, (sv) => ({
      ...sv,
      faza: "narejeno",
      // brez meril ni strojnega dokaza: kartica to pove, ne pokaže zelenega dokaza
      razlog: "brez-meril",
      koraki: sv.koraki.map((k) => (k.id === korakId ? { ...k, stanje: "dokazan" } : k)),
    }));
    // N4 (0.2.64): naloga, ki je kaj izvedla in v porocilu ne navaja izida nobenega orodja, samo z izjavo ni »dosezeno«; enako naroceno dejanje
    // brez ucinka, ki ga je lastnikov odgovor zameglil (»Ne Ani, Mihu«)
    const manjkaDejanje = !!u && nedokazano(narocilaKroga(p), u);
    return { odlocitev: "koncaj", razlog: izjava && !zakljucek.brezIzidaOrodij && !manjkaDejanje ? "dosezeno" : null, porocilo: porociloModela(false) };
  }

  const noviDokazi: Dokaz[] = [...p.dokazi];
  const novaMerila: Merilo[] = [];
  const padla: Array<{ merilo: Merilo; dokaz: Dokaz }> = [];
  // merilo »sprememba« dokaže samo Linina sprememba, ne datoteka, ki jo je shranil lastnik. Popravek, ki po dokazani spremembi samo pošlje ali
  // bere, nove ne potrebuje; zunanji izvajalec učinkov ne šteje, zato zanj velja merilo samo.
  const krog = narocilaKroga(p), namen = namenCilja(krog);
  const brezNove = !!p.vKrogu && p.dokazi.some((d) => d.vrsta === "sprememba" && d.uspeh) && ((namen.zunanje && !namen.lokalno) || bere(krog.join("\n\n")));
  const brezUcinka = !!zakljucek.ucinki && !zakljucek.ucinki.lokalni && !p.ucinki?.lokalni && !brezNove;
  let tuja = false;

  for (const m of p.merila) {
    // D3: ob vsakem koncu delavca se izmerijo VSA merila (popravek merila B ne sme tiho zlomiti dokazanega A)
    let d = await preveriMerilo(p, m, korakId, root, { ucinek: !!zakljucek.ucinki?.lokalni || !!p.ucinki?.lokalni });
    if (brezUcinka && d.vrsta === "sprememba" && d.uspeh) {
      tuja = true;
      d = { ...d, uspeh: false, sha256: null, izpis: "Nobeno orodje te naloge ni spremenilo ničesar; datoteke, ki jih je v mapi spremenil kdo drug, niso dokaz." };
    }
    // dokaz se vedno shrani (najstarejši izpade), da merilo nikoli ne kaže na dokaz, ki ga ni
    noviDokazi.push(d);
    if (noviDokazi.length > NAJVEC_DOKAZOV) noviDokazi.splice(0, noviDokazi.length - NAJVEC_DOKAZOV);
    if (d.uspeh) {
      novaMerila.push({ ...m, stanje: "dokazano", dokazId: d.id, zadnjiPoskus: d.cas });
    } else {
      const posod = { ...m, stanje: "padlo" as const, dokazId: null, zadnjiPoskus: d.cas };
      novaMerila.push(posod);
      padla.push({ merilo: posod, dokaz: d });
    }
  }

  // poštena izjava »delno« velja tudi, kadar je v mapi samo lastnikova sprememba: ponavljanje je ne popravi
  if (padla.length === 0 || (niVsega && tuja && padla.length === 1)) {
    // merila so izpolnjena, po »delno« pa ni nove izjave: enkrat vprašaj, ne ugibaj
    if (niVsega && zakljucek.smeVprasati) return prosiIzjavo;
    if (niVsega) return koncajDelno({ merila: novaMerila, dokazi: noviDokazi });
    const manjka = await brezDejanja({ merila: novaMerila, dokazi: noviDokazi });
    if (manjka) return manjka;
    await spremeniProjekt(root, p!.id, (sv) => ({
      ...sv,
      faza: "narejeno",
      razlog: null,
      merila: novaMerila,
      dokazi: noviDokazi,
      koraki: sv.koraki.map((k) => (k.id === korakId ? { ...k, stanje: "dokazan" } : k)),
    }));
    const povzetekDokazov = novaMerila.map((m) => `✓ ${m.besedilo} (${m.dokazId})`).join("\n");
    return {
      odlocitev: "koncaj",
      razlog: "dosezeno",
      porocilo: `${porociloModela(true)}\n\nPreverjena merila projekta (${p.id}):\n${povzetekDokazov}`.trim(),
    };
  }

  const poskusi = (tekoci?.poskusi ?? 0) + 1;
  const izpisPadcev = padla.map((x) => `${x.merilo.id} (${x.merilo.besedilo}): ${padliPreizkusi(x.dokaz.izpis).length ? `Padli preizkusi: ${padliPreizkusi(x.dokaz.izpis).join("; ")}\n` : ""}${skrajsajIzpis(x.dokaz.izpis, 600)}`).join("\n");
  // enak padec kot v prejšnjem poskusu: tretji enak poskus ne pomaga, model mora zamenjati pristop
  const istiPadec = padla.some((x) => jedroPadca([...p!.dokazi].reverse().find((d) => d.meriloId === x.merilo.id && !d.uspeh)?.izpis ?? "") === jedroPadca(x.dokaz.izpis));

  if (poskusi < NAJVEC_POSKUSOV_KORAKA) {
    p = (await spremeniProjekt(root, p!.id, (sv) => ({
      ...sv,
      faza: "izvajam",
      merila: novaMerila,
      dokazi: noviDokazi,
      koraki: sv.koraki.map((k) =>
        k.id === korakId ? { ...k, poskusi, zadnjiIzid: padla[0]!.dokaz.izpis.slice(0, 280) } : k,
      ),
    }))) ?? p;
    return {
      odlocitev: "nadaljuj",
      sporocilo: `PREVERJANJE PROJEKTA (${p.id}, poskus ${poskusi}/${NAJVEC_POSKUSOV_KORAKA}) NI USPELO — odpravi naslednja padla merila in poskusi znova:\n${izpisPadcev}${istiPadec ? "\nISTI PADEC kot v prejšnjem poskusu: ne ponavljaj istega pristopa. Najprej preglej dejansko stanje delovne mape, navedi vzrok in izberi drug pristop." : ""}`,
    };
  }

  await spremeniProjekt(root, p!.id, (sv) => ({
    ...sv,
    faza: "ni-narejeno",
    razlog: "ni-dokaza",
    merila: novaMerila,
    dokazi: noviDokazi,
    koraki: sv.koraki.map((k) =>
      k.id === korakId ? { ...k, stanje: "padel", poskusi, zadnjiIzid: padla[0]!.dokaz.izpis.slice(0, 280) } : k,
    ),
  }));
  return {
    odlocitev: "koncaj",
    razlog: "neuspeh",
    porocilo: `Projekt ${p.id} ni izpolnil vseh meril po ${poskusi} poskusih:\n${izpisPadcev}`,
  };
}

/** Označi projekt kot `ni-narejeno`, ko se delavec ustavi zaradi napake, meje ali preklica. */
async function oznacNiNarejenoNotranje(root: string, projektId: string, razlog: RazlogProjekta, nalogaId?: string): Promise<void> {
  const p = await preberiProjekt(root, projektId);
  if (!p || p.faza === "narejeno" || p.faza === "ni-narejeno") return;
  // pozen konec stare naloge ne sme zapreti projekta, ki ga po »Nadaljuj« že izvaja nova naloga
  if (nalogaId && p.nalogaOrkestratorja !== nalogaId) return;
  const prehiten = prehiteniKonci.get(kljucKonca(root, projektId));
  if (nalogaId && prehiten?.naloga === nalogaId) {
    prehiten.razlog = razlog ?? "napaka";
    return;
  }
  await zapisiProjektNotranje(root, {
    ...p,
    faza: "ni-narejeno",
    razlog: razlog ?? "napaka",
  });
}

export function oznacNiNarejeno(root: string, projektId: string, razlog: RazlogProjekta, nalogaId?: string): Promise<void> {
  return vVrstiZapisa(root, projektId, () => oznacNiNarejenoNotranje(root, projektId, razlog, nalogaId));
}

/**
 * 4/4: Nadaljnje sporočilo lastnika med tekom projekta pripne tekočemu projektu (ne odpre ločenega klepeta).
 */
async function odgovorVProjektNotranje(root: string, projektId: string, besedilo: string, odLastnika: boolean): Promise<Projekt | null> {
  const p = await preberiProjekt(root, projektId);
  if (!p || p.faza === "narejeno" || p.faza === "ni-narejeno") return null;
  const cist = besedilo.normalize("NFC").trim();
  if (!cist) return p;
  return zapisiProjektNotranje(root, {
    ...p,
    sporocilaLastnika: dodajDopolnilo(p, cist),
    besede: dodajBesede(p.besede, besedilo, odLastnika),
    ...(p.vKrogu ? { vKrogu: p.vKrogu + razdeliBesedilo(cist).length } : {}),
  });
}

/** odLastnika: sporočilo je dokazano lastnikovo (ne s sistemske vtičnice); drugačno dovoljenja ne da in zapis spet vpraša. */
export function odgovorVProjekt(root: string, projektId: string, besedilo: string, odLastnika = false): Promise<Projekt | null> {
  return vVrstiZapisa(root, projektId, () => odgovorVProjektNotranje(root, projektId, besedilo, odLastnika));
}
/** Lastnikov odgovor nalogi projekta: velja tudi za naloge, ki projekt nadaljujejo. */
export const dodajBesedeProjektu = (root: string, projektId: string, beseda: string, dokazano: boolean | "iskanje"): Promise<Projekt | null> => spremeniProjekt(root, projektId, (p) => ({ ...p, besede: dodajBesede(p.besede, beseda, dokazano) }));
