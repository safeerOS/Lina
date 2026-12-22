/**
 * Vrata do dodatka lina-ucenje-lh (samostojen program pod AGPL-3.0, prirejeno po LearnHarness). Lastna koda Safeer, ni prevzeta iz
 * LearnHarness.
 *
 * - Lina kode dodatka NE uvozi: ob klicu ga pozene kot locen proces (ucenje-lh-dodatek.server.ts); preizkus ucenje-lh.test.ts to varuje.
 * - Brez dodatka ali ob njegovi napaki Lina deluje: obicajen pogovor, prazen odsek, nastavitve povedo naVoljo: false.
 * - Model za dodatek klice Lina prek callProvider s svojim ponudnikom (vsebinaKlica: false); dodatek kljuca in omrezja nima.
 * - Nastavitve samo lastnik (requireOwner). Odgovor dodatka gre skozi hideSecret.
 */
import { lstat, readdir, unlink } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { callProvider, hideSecret, type ProviderCall } from "./providers.ts";
import { resolveDataDir } from "./store.server.ts";
import { dodatekLH, kratkoStanje, vzrokBrezDodatkaLH } from "./ucenje-lh-dodatek.server.ts";
import { zasebnoVOblakDovoljeno } from "./zasebno-varovala.server.ts";

export const UCENJE_LH_DATOTEKA = "ucenje-lh.json";

type PregledEnote = { id: string; naslov: string; korakov: number; znanih: number; ustvarjeno: string; koraki: string[] };
/** neberljivo: stanja (tudi stikala) ni bilo mogoce prebrati, zato velja izklopljeno.
 *  ostankov: rezervne kopije, zacasne in neberljive datoteke z ucnimi podatki; nad 0 po izbrisu vsega = izbris ni popoln. */
export type Pregled = { vklopljen: boolean; enote: PregledEnote[]; izkusenj: number; ostankov?: number; neberljivo?: boolean };
/** Zakaj dodatka ni, kadar vzrok ni »ni namescen«: nevarna mapa ali sistem, ki ga dodatek se ne podpira. */
export type VzrokBrezDodatka = "nevarna-mapa" | "ni-podprto";
/** Dodatka ni, ucni podatki pa so na disku: shranjeno = stevilo enot in datoteka (vsebine Lina ne bere), mapa = kje so rezervne kopije (ostankov). */
export type StanjeUcenjaLH = Pregled & { naVoljo: boolean; vzrok?: VzrokBrezDodatka; shranjeno?: { enot: number; pot: string }; mapa?: string };
export type KlicModela = (z: { system: string; text: string; maxTokens: number; najvecZnakov: number }) => Promise<string | null>;
type IzidPogovora = { odgovor: string | null; odsek: string };
/** odsek null = ni znan; zapisano = obdelava je ustavljena, a so bili podatki ze zapisani. */
type IzidVrat = { odgovor: string | null; odsek: string | null; zapisano?: true };
export type ModulLH = {
  /** obdelajSporocilo in odsekPogovora v enem klicu. */
  pogovor?(root: string, besedilo: string, klic: KlicModela, zdaj?: Date, odrezano?: boolean, koledar?: boolean, signal?: AbortSignal): Promise<IzidPogovora>;
  /** Brez zagona dodatka: ali je ucenje vklopljeno in dodatek ni v premoru po okvari. */
  naVoljo?(root: string): Promise<boolean>;
  /** Odprta ura caka na dodatek v premoru po okvari; za isti premor samo prvic true. */
  uraStoji?(root: string): Promise<boolean>;
  obdelajSporocilo(root: string, besedilo: string, klic: KlicModela, zdaj?: Date, odrezano?: boolean, koledar?: boolean, signal?: AbortSignal): Promise<string | null>;
  odsekPogovora(root: string, besedilo: string): Promise<string>;
  stanje(root: string): Promise<Pregled>;
  nastavi(root: string, vklop: boolean): Promise<Pregled>;
  izbrisi(root: string, id: string): Promise<Pregled>;
  izbrisiVse(root: string): Promise<Pregled>;
  zaNalogo?(root: string, tip: string, cilj: string): Promise<Array<{ naslov: string; besedilo: string }>>;
  zapisiIzkusnjo?(root: string, i: { tip: string; naslov: string; besedilo: string }): Promise<boolean>;
  /** Ali se dodatek res odzove (namescen, a pokvarjen dodatek velja za orkestrator kot odsoten). */
  pripravljen?(): Promise<boolean>;
};

type Nalagalnik = () => Promise<{ ucenjeLH: ModulLH | null; vzrok?: VzrokBrezDodatka }>;
const privzetiNalagalnik: Nalagalnik = async () => ({ ucenjeLH: dodatekLH(), vzrok: vzrokBrezDodatkaLH() });
let nalagalnik: Nalagalnik = privzetiNalagalnik;

/** Samo za preizkuse: nadomestek ali modul, ki se ne nalozi (null = privzeto). */
export function nastaviNalagalnikZaPreizkus(n: Nalagalnik | null): void {
  nalagalnik = n ?? privzetiNalagalnik;
}

async function modul(): Promise<ModulLH | null> {
  try {
    return (await nalagalnik()).ucenjeLH ?? null;
  } catch {
    return null;
  }
}

type Mozgani = Pick<ProviderCall, "provider" | "model" | "key"> & Partial<ProviderCall>;

/** Sporocilo lastnika v pogovoru (ne priponke, ne klici). Vrne odgovor modula ali null (obicajen pogovor). Nikoli ne vrze.
 *  odrezano: lastnikovo sporocilo je bilo daljse od meje pogovora (modul na to opozori, da ne izgubi korakov tiho).
 *  koledar: koledarska namera (koda Line); med uro gre izrecen ukaz koledarju, ura ostane. */
export async function ucenjeLHSporocilo(root: string, besedilo: string, brain: Mozgani, zdaj: Date = new Date(), odrezano = false, koledar = false): Promise<string | null> {
  return (await ucenjeLHPogovor(root, besedilo, brain, zdaj, odrezano, koledar, false)).odgovor;
}

/** signal: lastnikov »Ustavi«. Kot ucenjeLHSporocilo, a z istim klicem dodatka vrne tudi odsek za navodilo. odsek null = ni znan, klicatelj ga vprasa z ucenjeLHOdsek. */
export async function ucenjeLHPogovor(root: string, besedilo: string, brain: Mozgani | KlicModela, zdaj: Date = new Date(), odrezano = false, koledar = false, zOdsekom = true, signal?: AbortSignal): Promise<IzidVrat> {
  const m = await modul();
  if (!m) return { odgovor: null, odsek: "" };
  // brez pravega modela (vodi svetovalec) klicatelj poda svoj klic
  const klic: KlicModela = typeof brain === "function" ? brain : async (z) => {
    const r = await callProvider({ ...brain, text: z.text, system: z.system, maxTokens: z.maxTokens, najvecZnakov: z.najvecZnakov, najvecVhoda: 4000, timeoutMs: 30_000, vsebinaKlica: false, ...(signal ? { signal } : {}) });
    return r.ok ? r.text : null;
  };
  try {
    const r = zOdsekom && m.pogovor
      ? await m.pogovor(root, besedilo, klic, zdaj, odrezano, koledar, signal)
      : { odgovor: await m.obdelajSporocilo(root, besedilo, klic, zdaj, odrezano, koledar, signal), odsek: null };
    return { odgovor: r.odgovor === null ? null : typeof brain === "function" ? r.odgovor : hideSecret(r.odgovor, brain.key), odsek: r.odsek };
  } catch (e) {
    // vzrok je ze v dnevniku (ucenje-lh-dodatek); premor po okvari ni nova napaka
    return { odgovor: null, odsek: "", ...((e as { zapisano?: unknown }).zapisano === true ? { zapisano: true as const } : {}) };
  }
}

/** Odsek ucnih enot za sistemsko navodilo (podatek). Prazno brez modula, ob izklopu ali napaki. */
export async function ucenjeLHOdsek(root: string, besedilo: string): Promise<string> {
  const m = await modul();
  if (!m) return "";
  try {
    return await m.odsekPogovora(root, besedilo);
  } catch {
    return "";
  }
}

/** Splosen znak, da gre za postopek ali vajo: predmet pogovora in ukaza, ki ju Lina sama izpise v Nastavitvah (lhOpis). Namero razbere samo dodatek. */
const O_UCENJU = /postop|navodil|korak|kviz|znanj|u[cč]n\p{L}* enot|nau[cč]i (se|me)|preveri me|ponoviva|learn|quiz|procedure|steps/iu;

/**
 * Stavek v navodilu, kadar ucnih enot ni na voljo (dodatka ni, Windows, nevarna mapa, premor po okvari, izklop) in sporocilo govori o
 * ucenju ali je odprta ura: brez njega bi model lahko trdil, da je enoto shranil. Sicer prazno. Dodatka ne pozene.
 */
export async function ucenjeLHOpozorilo(root: string, besedilo: string): Promise<string> {
  if (!O_UCENJU.test(besedilo) && (await kratkoStanje(root)).uraDo <= Date.now()) return "";
  const m = await modul();
  if (m && (!m.naVoljo || (await m.naVoljo(root)))) return "";
  return "\n\nUčne enote postopkov zdaj niso na voljo (dodatek ni nameščen ali podprt, ne deluje ali je izklopljen). Če lastnik želi, da se postopek shrani kot učna enota ali da ga iz njega preveriš, to na kratko povej; ne trdi, da si učno enoto shranila ali da preverjaš znanje iz nje.";
}

/** Odprta ura, ki jo dodatek zdaj vodi (vklopljen, ne v premoru po okvari): lastnikovo sporocilo je najprej odgovor v uri, ne ukaz. */
export async function ucenjeLHUraOdprta(root: string): Promise<boolean> {
  if ((await kratkoStanje(root)).uraDo <= Date.now()) return false;
  const m = await modul();
  return !!m && (!m.naVoljo || (await m.naVoljo(root)));
}
/** Celo sporocilo, s katerim lastnik uro izrecno konca; dodatek sam pozna »konec«, zato ga dobi v tej obliki. */
export const jeKonecUre = (besedilo: string): boolean =>
  /^\s*(?:lina[,:]?\s+)?(?:ustavi|(?:kon[cč]aj|prekini|ustavi|zaklju[cč]i)\s+(?:to\s+|u[cč]no\s+)?uro|(?:end|stop|finish)\s+(?:the\s+|this\s+)?lesson)\s*[.!]?\s*$/iu.test(besedilo);

/** Odprta ura med premorom po okvari: »ja« je odgovor na vajo, zato lastnik (enkrat na premor) izve, da dodatek ne sliši. null = ni kaj povedati. */
export async function ucenjeLHUraStoji(root: string, en: boolean): Promise<string | null> {
  const m = await modul();
  if (!(await m?.uraStoji?.(root))) return null;
  return en
    ? "The lesson is paused: the learning add-on is not responding right now. This answer was not checked; earlier progress is saved. Answer again in a few minutes, or carry on with a normal conversation."
    : "Učna ura je začasno ustavljena: dodatek za učenje se zdaj ne odziva. Tega odgovora nisem preverila, prejšnji napredek je shranjen. Odgovorite znova čez nekaj minut ali nadaljujte običajen pogovor.";
}

const ENOTE_BREZ_DODATKA = {
  sl: "Shranjene učne enote postopkov brez dodatka za učenje zdaj niso na voljo; na tem računalniku ostanejo shranjene.",
  en: "Saved learning units are not available without the learning add-on; they stay saved on this computer.",
};
/**
 * Enote obstajajo, dodatka pa ni: enkrat na pogovor (ze povedano = je v zgodovini) opomba pod odgovorom. Vsebine enot Lina ne bere, zato
 * zadetka ne pozna; pove ob prvem vprasanju »kako« ali o postopku in vaji (ali ob odprti uri), ne ob navadnem sporocilu.
 */
export async function ucenjeLHEnoteBrezDodatka(root: string, besedilo: string, zgodovina: ReadonlyArray<{ vloga: string; besedilo: string }>, en: boolean): Promise<string | null> {
  if (await modul()) return null;
  const s = await kratkoStanje(root);
  if (!s.vklopljen || !s.enote || !(O_UCENJU.test(besedilo) || /(?<!\p{L})(kako|how)(?!\p{L})/iu.test(besedilo) || s.uraDo > Date.now())) return null;
  if (zgodovina.some((z) => z.vloga === "lina" && Object.values(ENOTE_BREZ_DODATKA).some((o) => z.besedilo.includes(o)))) return null;
  return ENOTE_BREZ_DODATKA[en ? "en" : "sl"];
}

/**
 * Orkestrator (naloga 8, orkestrator-ucenje.ts): ucne enote in izkusnje za nalogo. null = dodatka ni - orkestrator takrat uporabi privzeto samoucenje. Ob napaki modula prazno.
 * Vrata ne uvazajo orkestratorja (brez kroga, pot klica ostane locena).
 */
export async function ucenjeLHZaNalogo(dir: string | undefined, tip: string, cilj: string): Promise<Array<{ naslov: string; besedilo: string }> | null> {
  const m = await modul();
  if (!m?.zaNalogo) return null;
  // »zasebno samo lokalno«: ucna snov velja kot zasebna, orkestrator pa jo lahko da modelu v oblaku (brez privolitve nikoli)
  if (!(await zasebnoVOblakDovoljeno(dir).catch(() => false))) return [];
  return m.zaNalogo(resolveDataDir(dir), tip, cilj).catch(() => []);
}

export async function ucenjeLHZapisiIzkusnjo(dir: string | undefined, i: { tip: string; naslov: string; besedilo: string }): Promise<boolean | null> {
  const m = await modul();
  if (!m?.zapisiIzkusnjo) return null;
  return m.zapisiIzkusnjo(resolveDataDir(dir), i).catch(() => false);
}

/** Ali se dodatek odzove in zna delati z orkestratorjem (izbira ucenja ob prvem koraku). */
export async function ucenjeLHZaOrkestrator(): Promise<boolean> {
  const m = await modul();
  if (typeof m?.zaNalogo !== "function" || typeof m.zapisiIzkusnjo !== "function") return false;
  return m.pripravljen ? m.pripravljen().catch(() => false) : true;
}

const jeDatoteka = (pot: string) => lstat(pot).then((st) => st.isFile(), () => false);
/** Rezervne kopije in zacasne datoteke dodatka (imena: README dodatka) imajo isto ucno snov kot ucenje-lh.json. */
const OSTANEK = /^(?:ucenje-lh\.json\.kopija-|\.ucenje-lh\.json\.)/;
const prestejOstanke = async (root: string) => (await readdir(root).catch(() => [])).filter((ime) => OSTANEK.test(ime)).length;

async function brezModula(root: string): Promise<StanjeUcenjaLH> {
  const vzrok = await nalagalnik().then((n) => n.vzrok, () => undefined);
  const pot = path.join(root, UCENJE_LH_DATOTEKA);
  const shranjeno = (await jeDatoteka(pot)) ? { shranjeno: { enot: (await kratkoStanje(root)).enote, pot } } : {};
  const ostankov = await prestejOstanke(root);
  return { naVoljo: false, vklopljen: false, enote: [], izkusenj: 0, ...(vzrok ? { vzrok } : {}), ...shranjeno, ...(ostankov ? { ostankov, mapa: root } : {}) };
}

/**
 * Izbris brez dodatka (tudi v sistemu Windows, kjer ga ni): lastnik izbrise SAMO datoteko ucenje-lh.json. Kopij se Lina ne dotakne, ampak jih
 * presteje (ostankov), da kartica izbrisa ne pokaze kot popolnega.
 */
async function izbrisiBrezModula(root: string): Promise<StanjeUcenjaLH> {
  const pot = path.join(root, UCENJE_LH_DATOTEKA);
  if (await jeDatoteka(pot)) await unlink(pot);
  return { ostankov: 0, ...(await brezModula(root)) };
}

export async function stanjeUcenjaLH(token: string | null, dir?: string): Promise<StanjeUcenjaLH> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const m = await modul();
  return m ? { naVoljo: true, ...(await m.stanje(root)) } : brezModula(root);
}

export async function nastaviUcenjeLH(vklop: unknown, token: string | null, dir?: string): Promise<StanjeUcenjaLH> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (typeof vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
  const m = await modul();
  return m ? { naVoljo: true, ...(await m.nastavi(root, vklop)) } : brezModula(root);
}

export async function izbrisiEnotoLH(id: unknown, token: string | null, dir?: string): Promise<StanjeUcenjaLH> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (typeof id !== "string" || !/^[a-z0-9-]{1,40}$/.test(id)) throw new Error("Neveljavna enota.");
  const m = await modul();
  if (!m) throw new Error("Dodatek za učenje ni na voljo, zato posamezne enote ni mogoče izbrisati.");
  return { naVoljo: true, ...(await m.izbrisi(root, id)) };
}

export async function izbrisiVseLH(token: string | null, dir?: string): Promise<StanjeUcenjaLH> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const m = await modul();
  return m ? { naVoljo: true, ...(await m.izbrisiVse(root)) } : izbrisiBrezModula(root);
}
