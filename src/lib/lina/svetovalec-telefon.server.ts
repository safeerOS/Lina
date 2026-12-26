/**
 * Svetovalec z racunalnika tudi na telefonu (lastnik 26. 12. 2026: »da se prijava od svetovalca na računalniku šteje tudi za prijavo v
 * svetovalca na androidu«). Prijava v Claude, ChatGPT, Grok ali Gemini ostane na racunalniku in se nikoli ne kopira: telefon po podpisani poti
 * naloge (dogodki, nadaljuj, ustavi) poslje vprasanje, odgovor pride kot izid. Podpis naprave je pred tem ze preveril AsistentStreznik.
 * En id = eno vprasanje. Samo besedilo: dejanj na telefonu ali racunalniku ta pot nima.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import type { Dogodek } from "./asistent.server.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import { jeLastnikovVir, praviUnicode, type VirNadaljevanja } from "./kanal-claude.ts";
import { resolveDataDir } from "./store.server.ts";
import { NAJVEC_POZIVA, ROK_MOZGANOV_MS, odgovorSvetovalcev, pozivZaSvetovalce } from "./svetovalec-mozgani.server.ts";
import { stanjeSvetovalca } from "./svetovalec.server.ts";
import { ustavljenoVse } from "./vrata-dejanj.server.ts";

/** Ista mapa kot MAPA_DNEVNIKA_NALOG v asistent-streznik.server.ts; uvoz tega modula sem ni dovoljen (T1-S2, kanal-claude.test.ts). */
const MAPA_DNEVNIKA = "asistent-naloge-telefona";

const KANAL = /^svet-[A-Za-z0-9_-]{20,48}$/;
export const jeKanalSvetovalca = (id: string): boolean => KANAL.test(id);

type Vrstica = { vloga: "lastnik" | "lina"; besedilo: string };
type Kanal = { posiljatelj: string; naDogodek: (d: Dogodek) => void; prekini: AbortController | null; ura?: NodeJS.Timeout };
const kanali = new Map<string, Kanal>();
/** Vsako vprasanje zazene program na lastnikovem racunalniku. */
const NAJVEC_HKRATI = 2;
/** Vsak priklop zasede uro dolgo mesto v skupni tabeli nalog streznika: kanali, ki vprasanja niso dobili, po napravi in uri. */
const NAJVEC_BREZ_VPRASANJA = 20;
const brezVprasanja = new Map<string, Map<string, number>>();
let rokVprasanjaMs = 60_000;

const BESEDILA = {
  sl: {
    sprejeto: "Vprašanje je pri svetovalcu na računalniku.",
    niPrislo: "Vprašanje ni prišlo do svetovalca ali se je Lina na računalniku medtem znova zagnala. Vprašajte znova.",
    predolgo: "Vprašanje je predolgo za svetovalca. Skrajšajte ga in pošljite znova.",
    zaseden: "Svetovalec še odgovarja na prejšnji vprašanji. Počakajte ali katero ustavite.",
    ustavljeno: "Vprašanje svetovalcu je ustavljeno.",
    ustavljenoVse: "Lastnik je ustavil vse (»Ustavi vse«), zato svetovalec ni odgovoril.",
    napaka: "Svetovalec na računalniku ni odgovoril zaradi napake. Poskusite znova.",
  },
  en: {
    sprejeto: "The question is with the advisor on the computer.",
    niPrislo: "The question did not reach the advisor, or Lina on the computer restarted in the meantime. Ask again.",
    predolgo: "The question is too long for the advisor. Shorten it and send it again.",
    zaseden: "The advisor is still answering two earlier questions. Wait or stop one of them.",
    ustavljeno: "The question to the advisor was stopped.",
    ustavljenoVse: "The owner stopped everything (“Stop everything”), so the advisor did not answer.",
    napaka: "The advisor on the computer did not answer because of an error. Try again.",
  },
} as const;
type Besedila = (typeof BESEDILA)["sl" | "en"];
/** Kode, ki jih telefon pozna (SvetovalecTelefon.kt RAZLOGI). */
type Razlog = Exclude<keyof Besedila, "sprejeto">;
const besedila = async (root: string): Promise<Besedila> => BESEDILA[(await razresiJezikUporabnika(root)) === "en" ? "en" : "sl"];

/** JSON lahko skrije nicelni znak ali osamljen surogat, ki ju zunanje besedilo nima; program svetovalca besedilo dobi tudi kot argument. */
const jeBesedilo = (x: unknown): x is string => typeof x === "string" && praviUnicode(x) && !x.includes("\0");
const jeVrstica = (x: unknown): x is Vrstica => {
  const v = x as Partial<Vrstica> | null;
  return (v?.vloga === "lastnik" || v?.vloga === "lina") && jeBesedilo(v.besedilo);
};

/** Podpisano besedilo telefona: {"novo": "...", "zgodovina": [{"vloga": "lastnik"|"lina", "besedilo": "..."}]}. */
function razberi(besedilo: string): { novo: string; zgodovina: Vrstica[] } {
  let v: { novo?: unknown; zgodovina?: unknown } | null;
  try {
    v = JSON.parse(besedilo) as typeof v;
  } catch {
    // napaka razclenjevalnika nosi zacetek vprasanja, streznik pa jo zapise v dnevnik
    v = null;
  }
  const zgodovina = v?.zgodovina ?? [];
  if (!jeBesedilo(v?.novo) || !v.novo.trim() || !Array.isArray(zgodovina) || !zgodovina.every(jeVrstica)) throw new Error("Vprašanje svetovalcu nima prave oblike.");
  return { novo: v.novo, zgodovina };
}

function koncaj(kljuc: string, k: Kanal, ok: boolean, besedilo: string, koda?: Razlog): void {
  clearTimeout(k.ura);
  if (kanali.get(kljuc) !== k) return;
  kanali.delete(kljuc);
  k.naDogodek({ vrsta: "izid", ok, besedilo, ...(koda && { koda }) });
}
const neuspeh = (kljuc: string, k: Kanal, b: Besedila, koda: Razlog): void => koncaj(kljuc, k, false, b[koda], koda);

/** false = na tem racunalniku ni oznacenega svetovalca ali kanal ni od te naprave (telefon dobi 404, enako kot od starejse Line). */
export async function priklopiSvetovalca(dir: string, id: string, posiljatelj: string, naDogodek: (d: Dogodek) => void): Promise<boolean> {
  const root = resolveDataDir(dir);
  if (!jeKanalSvetovalca(id)) return false;
  const kljuc = `${root}\n${id}`;
  // odprti kanal velja tudi brez svetovalca: vprasanje je lahko se pri njem, ko ga lastnik odznaci
  if (!kanali.has(kljuc) && !(await stanjeSvetovalca(root)).izbrani.length) {
    // kanal izpred ponovnega zagona ima dnevnik: telefon izve, da vprasanje ni odgovorjeno (ponovitev nato dobi 404)
    if (!existsSync(path.join(root, MAPA_DNEVNIKA, `${id}.jsonl`))) return false;
    naDogodek({ vrsta: "izid", ok: false, besedilo: (await besedila(root)).niPrislo, koda: "niPrislo" });
    return true;
  }
  // od tu do vpisa ni await: hkraten priklop druge naprave najde kanal ze zaseden
  const ziv = kanali.get(kljuc);
  if (ziv) {
    if (ziv.posiljatelj !== posiljatelj) return false;
    ziv.naDogodek = naDogodek;
    return true;
  }
  const naprava = `${root}\n${posiljatelj}`;
  const zdaj = Date.now();
  const odprti = new Map([...(brezVprasanja.get(naprava) ?? [])].filter(([, cas]) => zdaj - cas < 3600_000));
  // napaka in ne false: telefon poskusi pozneje, false bi pomenil, da svetovalca ni
  if (odprti.size >= NAJVEC_BREZ_VPRASANJA) throw new Error("Prevec odprtih kanalov svetovalca brez vprasanja.");
  brezVprasanja.set(naprava, odprti.set(id, zdaj));
  const k: Kanal = { posiljatelj, naDogodek, prekini: null };
  // Kanal je samo v pomnilniku. Po ponovnem zagonu Line ga telefon odpre znova, vprasanja pa ne ponovi: brez roka bi cakal v nedogled.
  k.ura = setTimeout(() => void besedila(root).then((b) => k.prekini || neuspeh(kljuc, k, b, "niPrislo")), rokVprasanjaMs);
  k.ura.unref?.();
  kanali.set(kljuc, k);
  return true;
}

/** Sprejme vprasanje in se vrne takoj (telefon na oddajo caka najvec 35 s); odgovor ali razlog pride kot izid. */
export async function vprasajSTelefona(dir: string, id: string, besedilo: string, posiljatelj: string, vir: VirNadaljevanja | undefined): Promise<void> {
  const root = resolveDataDir(dir);
  const kljuc = `${root}\n${id}`;
  const k = kanali.get(kljuc);
  if (!k || k.posiljatelj !== posiljatelj || !jeLastnikovVir(vir)) throw new Error("Kanal svetovalca ni odprt za to napravo in lastnikovo besedilo.");
  const v = razberi(besedilo);
  const ustavljeno = await ustavljenoVse(root);
  const b = await besedila(root);
  // od tu do oznake ni await: ponovljena oddaja istega vprasanja najde kanal ze zaseden
  if (k.prekini || kanali.get(kljuc) !== k) throw new Error("Vprašanje na tem kanalu je že oddano.");
  const zaseden = [...kanali.values()].filter((x) => x.prekini).length >= NAJVEC_HKRATI;
  k.prekini = new AbortController();
  brezVprasanja.get(`${root}\n${posiljatelj}`)?.delete(id);
  k.naDogodek({ vrsta: "stanje", besedilo: b.sprejeto });
  // sele po vrnitvi: streznik po uspesnem nadaljevanju nalogo oznaci kot tekoco in prehiter izid bi povozil
  setImmediate(() => {
    if (ustavljeno || zaseden) return neuspeh(kljuc, k, b, ustavljeno ? "ustavljenoVse" : "zaseden");
    odgovori(root, kljuc, k, k.prekini!, v, b).catch((e: Error) => {
      // samo vrsta: sporocilo napake programa lahko nosi argumente, torej vprasanje
      console.error(`lina: svetovalec za telefon ni odgovoril (${e.name})`);
      neuspeh(kljuc, k, b, "napaka");
    });
  });
}

async function odgovori(root: string, kljuc: string, k: Kanal, prekini: AbortController, v: { novo: string; zgodovina: Vrstica[] }, b: Besedila): Promise<void> {
  const en = b === BESEDILA.en;
  // predolg poziv se reze na koncu, torej pri vprasanju: telefon bi dobil odgovor na drugo vprasanje
  if (pozivZaSvetovalce([], v.novo, en).length > NAJVEC_POZIVA) return neuspeh(kljuc, k, b, "predolgo");
  const straza = setInterval(() => {
    void ustavljenoVse(root).then((u) => {
      if (!u) return;
      neuspeh(kljuc, k, b, "ustavljenoVse");
      prekini.abort();
    });
  }, 1_000);
  straza.unref?.();
  try {
    // Svetovalci so oblak: ista pravila kot za pogovor na racunalniku. Telefon ne pove, kaj je zasebno, zato ob nacinu »nikoli« ali »vprasaj«
    // zgodovina ne gre; privolitev s telefona ni mogoca (trajno).
    const p = await import("./asistent-pogovor.server.ts");
    const zgodovina = (await p.zgodovinaZaOblak(root, v.zgodovina.map(({ vloga, besedilo }) => ({ vloga, besedilo, cas: "" })), true)).filter((s) => !p.jePodatek(s));
    // rok velja tudi pri »brez omejitve«: telefon caka najvec 9 minut, ugasnjen pa vprasanja ne ustavi in bi mesto ostalo zasedeno
    const iz = await odgovorSvetovalcev(root, zgodovina, v.novo, en, { signal: prekini.signal, rokMs: ROK_MOZGANOV_MS });
    if (await ustavljenoVse(root)) return neuspeh(kljuc, k, b, "ustavljenoVse");
    // oznake dejanj ([[ime: ...]]) so ukaz telefonu, povezava, ki je lastnik ni napisal, pa lahko odnese podatek; filtra sta ista kot v pogovoru.
    koncaj(kljuc, k, iz.ok, iz.ok ? p.ocistiOdgovorSvetovalca(iz.besedilo, p.naslovaLastnika(zgodovina, v.novo)).besedilo : iz.sporocilo);
  } finally {
    clearInterval(straza);
    // program, ki ga rok posveta ni ustavil, ne sme teci naprej: ne steje vec med hkratne
    prekini.abort();
  }
}

export async function ustaviSvetovalca(dir: string, id: string): Promise<void> {
  const root = resolveDataDir(dir);
  const kljuc = `${root}\n${id}`;
  const b = await besedila(root);
  const k = kanali.get(kljuc);
  if (!k) return;
  neuspeh(kljuc, k, b, "ustavljeno");
  k.prekini?.abort();
}

/** Samo za preizkuse. */
export function nastaviRokVprasanjaZaPreizkus(ms: number): void {
  rokVprasanjaMs = ms;
}
/** Samo za preizkuse: kot ponovni zagon Line, kanali izginejo brez konca za telefon. */
export function ponastaviZaPreizkus(): void {
  for (const k of kanali.values()) {
    clearTimeout(k.ura);
    k.prekini?.abort();
  }
  kanali.clear();
  brezVprasanja.clear();
  rokVprasanjaMs = 60_000;
}
