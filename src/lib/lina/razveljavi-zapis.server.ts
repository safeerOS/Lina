/**
 * »Razveljavi zadnje« (0.2.64): obnovi datoteko, ki jo je Lina v nalogi orkestratorja zadnjo zapisala. Kopijo pred prepisom in povrnitev
 * ze ima kopije-prepisov.server.ts; tu se samo dokaze, KATERI zapis je bil zadnji in da je na disku se tocno to, kar je zapisala Lina
 * (SHA-256 vsebine iz podpisanega stanja naloge). Karkoli drugega (lastnikova poznejsa sprememba, nejasno prejsnje stanje) = zavrnitev.
 * Datoteka, ki jo je Lina ustvarila, gre v smetnjak sistema (nikoli unlink), njena vsebina pred tem med prejsnje razlicice.
 * Premik vec datotek (premakni_datoteke) se vrne kot cel sklop po svojem dnevniku (premiki.server.ts), nikoli zapis pred njim namesto njega.
 * Ce je zadnje dejanje ukaz ali orodje brez kopije (rm, potisk, sporocilo), ga Lina ne zna vrniti in to pove; starejsi zapis samo ponudi z
 * izrecno potjo in ga razveljavi sele po »da«. Razveljavljen zapis si zapomni (razveljavljeno.json), da je naslednjic na vrsti dejanje pred njim.
 * Klicatelja sta samo lastnikov stavek v pogovoru in gumb na kartici naloge: to NI orodje modela (orkestrator-orodja) in ne lokalni ukaz,
 * ki bi ga smeli MCP, povezava OS, postopek ali ukazna vrstica. Komentarji brez sumnikov.
 */
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, readdir, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { ownerExists, requireOwner } from "./auth.server.ts";
import { besedeNaloge, mejeNaloge, zNarocilom } from "./dovoljenje-iz-narocila.server.ts";
import { zakrijSkrivnosti } from "./cilj-naloge.ts";
import { casKlica, cilj, cisto, dejanjaNaloge, izberiRazveljavitev, ORODJA_RAZVELJAVITVE, type VrnitveNaloge } from "./dnevnik-dejanj.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import { kanonicnaPot, kopijaPredPrepisom, NAJVEC_DATOTEKE, NAJVEC_KOPIJ, NAJVEC_MLADIH, NAJVEC_SKUPAJ, NAJVEC_SKUPAJ_MLADIH, povrniKopijo, seznamKopij } from "./kopije-prepisov.server.ts";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import { jeOvitekRutine } from "./openbot/routine-planner.ts";
import { jeZankaNalogeVTeku, orkestrator, type Orkestrator, type StanjeNaloge } from "./orkestrator.server.ts";
import { jeWindows } from "./platforma.server.ts";
import { znotrajPoti } from "./pot-znotraj.ts";
import { povrniSklop, sklopiNaloge, type RazlogPremika, type Sklop } from "./premiki.server.ts";
import { potPowershell } from "./pozarni-zid.server.ts";
import { zapisiRevizijo } from "./revizija.server.ts";
import type { KlicOrodja } from "./providers.ts";
import { readJsonFile, resolveDataDir, writeJson, zamenjajDatoteko } from "./store.server.ts";
import { datumInUra } from "./ui-videz.ts";
import { ustavljenoVse, vrataDejanja } from "./vrata-dejanj.server.ts";

export type IzidRazveljavitve = { ok: boolean; sporocilo: string };
export type OdvisnostiRazveljavitve = {
  naloge?: Pick<Orkestrator, "preberi" | "seznam"> & Partial<Pick<Orkestrator, "razredOrodja">>;
  /** Premik v smetnjak sistema; napaka = datoteka ostane (preizkus: lazno). */
  vSmetnjak?: (pot: string) => Promise<void>;
  povrni?: typeof povrniKopijo;
};

const BESEDILA = {
  sl: {
    niNaloge: "Ni naloge, katere zapis bi lahko razveljavila.",
    geslo: "Zapis datoteke razveljavim samo v oknu Line ali v seji z geslom lastnika; nič ni spremenjeno. Geslo nastavite v Nastavitvah.",
    staro: "Moj zadnji zapis je starejši od enega dne ({cas}), zato ga s stavkom ne razveljavim: {pot}. Uporabite gumb »Razveljavi zadnji zapis« na tisti nalogi.",
    tece: "Naloga »{cilj}« še ni končana. Najprej jo ustavite ali počakajte, da konča, nato zapis razveljavite.",
    niZapisa: "V zadnji nalogi nisem zapisala nobene datoteke, zato ni česa razveljaviti. Naloga: »{cilj}«",
    ukaz: "Zadnje dejanje naloge »{cilj}« je bil ukaz, ki ga ne znam razveljaviti, zato nisem spremenila ničesar: {pot}",
    drugoOrodje: "Zadnje dejanje naloge »{cilj}« je opravilo orodje {orodje}, ki ga ne znam razveljaviti, zato nisem spremenila ničesar: {pot}",
    starejsi: "Pred tem sem zapisala: {pot} ({cas}). {ponudba}",
    starejsiPremik: "Pred tem sem premaknila: {pot} ({cas}). {ponudba}",
    koncana: "Zadnja končana naloga je »{cilj}«. V njej sem nazadnje zapisala: {pot} ({cas}). {ponudba}",
    koncanaPremik: "Zadnja končana naloga je »{cilj}«. V njej sem nazadnje premaknila: {pot} ({cas}). {ponudba}",
    zadnja: "Razveljavim lahko samo datoteke. V nalogi »{cilj}« sem nazadnje zapisala: {pot} ({cas}). {ponudba}",
    zadnjaPremik: "Razveljavim lahko samo datoteke. V nalogi »{cilj}« sem nazadnje premaknila: {pot} ({cas}). {ponudba}",
    ponudba: "Ali naj to razveljavim? Odgovorite »da«.",
    naprej: "Gumb na nalogi odslej kaže dejanje pred tem.",
    ponudbaStara: "Stanje se je medtem spremenilo, zato nisem razveljavila ničesar. Napišite »razveljavi zadnje« znova.",
    zapisZe: "Ta zapis je že razveljavljen; ničesar nisem spremenila.",
    ustavljeno: "Vklopljeno je »Ustavi vse«, zato datotek ne spreminjam.",
    pot: "Datoteka ni v mapi, kamor smem pisati, ali pa pot vodi prek povezave. Nisem je spremenila: {pot}",
    niDatoteke: "Datoteke ni več na disku; morda je zapis že razveljavljen ali pa je bila datoteka pozneje premaknjena: {pot}",
    obe: "Datoteka se je po mojem zapisu spremenila, zato nisem ničesar odstranila. Ostali sta obe: {pot} in {razlog}.",
    drugoIme: "Datoteke nisem odstranila, je pa zdaj v isti mapi pod drugim imenom: {razlog}. Prej je bila: {pot}.",
    dolgoIme: "Ime datoteke je predolgo, da bi jo varno umaknila v smetnjak. Nisem je spremenila: {pot}",
    novaOstaja: "Razveljavljeno. Moja različica je v smetnjaku, vaša nova datoteka ostaja: {pot}",
    novaOstajaWin: "Razveljavljeno. Mojo različico sem odstranila, vaša nova datoteka ostaja: {pot}. Moja vsebina je shranjena v Nastavitvah pri »Prejšnje različice datotek«; če je koš v sistemu Windows vklopljen, je tudi v njem.",
    neberljiva: "Datoteke ne morem varno prebrati (povezava, mapa ali prevelika datoteka). Nisem je spremenila: {pot}",
    ze: "Datoteka je že v stanju pred mojim zapisom: {pot}",
    spremenjena: "Datoteka se je po mojem zapisu spremenila, zato je nisem povozila: {pot}. Prejšnje različice so v Nastavitvah pri »Prejšnje različice datotek«.",
    nejasno: "Prejšnjega stanja ne morem zanesljivo določiti, zato datoteke nisem spremenila: {pot}. Prejšnje različice so v Nastavitvah pri »Prejšnje različice datotek«.",
    niUspelo: "Razveljavitev ni uspela: {pot}. {razlog}",
    smetnjak: "Smetnjak za to datoteko ni na voljo, zato je nisem odstranila: {pot}",
    obnovljena: "Razveljavljeno. Datoteka je spet taka kot pred mojim zapisom ({cas}): {pot}. Tudi razveljavljeno vsebino lahko vrnete v Nastavitvah pri »Prejšnje različice datotek«.",
    vSmeteh: "Razveljavljeno. Datoteko, ki sem jo ustvarila ({cas}), sem premaknila v smetnjak: {pot}. Vrnete jo lahko tudi v Nastavitvah pri »Prejšnje različice datotek«.",
    premikNejasen: "Dnevnika premikov ne morem zanesljivo prebrati ali pa se ne ujema z nalogo, zato nisem spremenila ničesar.",
    premikIzpadel: "Tega premika ni več v dnevniku premikov (dnevnik hrani največ 1000 parov in starejše premike sproti zavrže), zato ga ne morem vrniti. Ničesar nisem spremenila.",
    premikZe: "Ta premik je že vrnjen ({cas}); ničesar nisem spremenila.",
    zapisDrug: "Gumb kaže dejanje, ki ni več zadnje vrnljivo dejanje te naloge. Ničesar nisem spremenila; ko se kartica osveži, kaže dejanje, ki je zdaj na vrsti.",
    premikNi: "Premik se ni izvedel: datoteke so na prejšnjih mestih ({cas}). Ničesar nisem spremenila.",
    premikStar: "Moj zadnji premik datotek je starejši od enega dne ({cas}), zato ga s stavkom ne vrnem. Uporabite gumb »Razveljavi zadnji premik datotek« na tisti nalogi.",
    premikVrnjen: "Razveljavljeno. Datoteke so spet na prejšnjih mestih ({stevilo}).{razlog}",
    premikDelno: "Vrnila sem {stevilo} datotek. Te so ostale, kjer so:{razlog}",
    prazneMape: "Prazne mape, ki sem jih ustvarila, ostanejo:",
    odstranjena: "Razveljavljeno. Datoteko, ki sem jo ustvarila ({cas}), sem odstranila: {pot}. Njena vsebina je shranjena v Nastavitvah pri »Prejšnje različice datotek«; če je koš v sistemu Windows vklopljen, je tudi v njem.",
  },
  en: {
    niNaloge: "There is no task whose write I could undo.",
    geslo: "I only undo a file write in Lina's window or in a session with the owner password; nothing was changed. Set the password in Settings.",
    staro: "My last write is more than a day old ({cas}), so I do not undo it from a chat message: {pot}. Use the \"Undo last file write\" button on that task.",
    tece: "The task \"{cilj}\" has not finished. Stop it or wait for it to finish, then undo the write.",
    niZapisa: "I did not write any file in the last task, so there is nothing to undo. Task: \"{cilj}\"",
    ukaz: "The last action of the task \"{cilj}\" was a command that I cannot undo, so I did not change anything: {pot}",
    drugoOrodje: "The last action of the task \"{cilj}\" was done by the tool {orodje}, which I cannot undo, so I did not change anything: {pot}",
    starejsi: "Before that I wrote: {pot} ({cas}). {ponudba}",
    starejsiPremik: "Before that I moved: {pot} ({cas}). {ponudba}",
    koncana: "The last finished task is \"{cilj}\". The last thing I wrote in it: {pot} ({cas}). {ponudba}",
    koncanaPremik: "The last finished task is \"{cilj}\". The last thing I moved in it: {pot} ({cas}). {ponudba}",
    zadnja: "I can only undo files. The last thing I wrote in the task \"{cilj}\": {pot} ({cas}). {ponudba}",
    zadnjaPremik: "I can only undo files. The last thing I moved in the task \"{cilj}\": {pot} ({cas}). {ponudba}",
    ponudba: "Shall I undo this? Reply \"yes\".",
    naprej: "The button on the task now shows the action before it.",
    ponudbaStara: "Things have changed in the meantime, so I did not undo anything. Write \"undo last\" again.",
    zapisZe: "This write is already undone; I did not change anything.",
    ustavljeno: "\"Stop everything\" is on, so I am not changing files.",
    pot: "The file is not in a folder I may write to, or its path goes through a link. I did not change it: {pot}",
    niDatoteke: "The file is no longer on the disk; the write may already be undone, or the file was moved later: {pot}",
    obe: "The file changed after my write, so I did not remove anything. Both are still there: {pot} and {razlog}.",
    drugoIme: "I did not remove the file, but it is now in the same folder under another name: {razlog}. It used to be: {pot}.",
    dolgoIme: "The file name is too long to move the file to the trash safely. I did not change it: {pot}",
    novaOstaja: "Undone. My version is in the trash, your new file stays: {pot}",
    novaOstajaWin: "Undone. I removed my version, your new file stays: {pot}. My content is saved in Settings under \"Previous file versions\"; if the Windows Recycle Bin is on, it is there too.",
    neberljiva: "I cannot read the file safely (a link, a folder or too large). I did not change it: {pot}",
    ze: "The file is already as it was before my write: {pot}",
    spremenjena: "The file changed after my write, so I did not overwrite it: {pot}. Earlier versions are in Settings under \"Previous file versions\".",
    nejasno: "I cannot reliably tell the previous state, so I did not change the file: {pot}. Earlier versions are in Settings under \"Previous file versions\".",
    niUspelo: "The undo failed: {pot}. {razlog}",
    smetnjak: "The trash is not available for this file, so I did not remove it: {pot}",
    obnovljena: "Undone. The file is again as it was before my write ({cas}): {pot}. You can also bring back the undone content in Settings under \"Previous file versions\".",
    vSmeteh: "Undone. I moved the file I had created ({cas}) to the trash: {pot}. You can also bring it back in Settings under \"Previous file versions\".",
    premikNejasen: "I cannot reliably read the move log, or it does not match the task, so I did not change anything.",
    premikIzpadel: "This move is no longer in the move log (the log keeps at most 1000 pairs and drops older moves as it goes), so I cannot undo it. I did not change anything.",
    premikZe: "This move is already undone ({cas}); I did not change anything.",
    zapisDrug: "The button shows an action that is no longer the last action of this task that can be undone. I did not change anything; once the card refreshes, it shows the action that is next.",
    premikNi: "The move did not happen: the files are in their previous places ({cas}). I did not change anything.",
    premikStar: "My last file move is more than a day old ({cas}), so I do not undo it from a chat message. Use the \"Undo last file move\" button on that task.",
    premikVrnjen: "Undone. The files are back in their previous places ({stevilo}).{razlog}",
    premikDelno: "I moved back {stevilo} files. These stayed where they are:{razlog}",
    prazneMape: "Empty folders I created stay:",
    odstranjena: "Undone. I removed the file I had created ({cas}): {pot}. Its content is saved in Settings under \"Previous file versions\"; if the Windows Recycle Bin is on, the file is there too.",
  },
} as const;

const RAZLOGI_PREMIKA: Record<"sl" | "en", Record<RazlogPremika | "zasedaMapa" | "skrito", string>> = {
  sl: {
    zaseden: "na prejšnjem mestu je že druga datoteka", spremenjen: "datoteka se je po premiku spremenila", niVec: "datoteke ni več tam",
    mapa: "mapa ni več dosegljiva ali dovoljena", kopija: "izvirnik je že na prejšnjem mestu, tu je morda ostala še kopija", prekinjeno: "prekinjeno",
    ustavljeno: "vklopljeno je »Ustavi vse«", vrata: "zavrnila varovala", napaka: "sistem premika ni dovolil",
    zasedaMapa: "na prejšnjem mestu je zdaj mapa", skrito: "izvirnik je pod skritim imenom",
  },
  en: {
    zaseden: "another file is already in the previous place", spremenjen: "the file changed after the move", niVec: "the file is no longer there",
    mapa: "the folder is no longer available or allowed", kopija: "the original is already in its previous place; a copy may still be here", prekinjeno: "interrupted",
    ustavljeno: "\"Stop everything\" is on", vrata: "refused by the safeguards", napaka: "the system did not allow the move",
    zasedaMapa: "a folder is now in the previous place", skrito: "the original is under the hidden name",
  },
};

const KONCNE_FAZE = ["koncano", "ustavljeno", "napaka"];
const DAN_MS = 24 * 60 * 60_000;

type Podatki = Partial<Record<"orodje" | "razlog" | "cas" | "stevilo" | "cilj" | "ponudba", string>>;
/** ze: dejanje nima vec cesa vrniti in se preskoci (mesta: samo, dokler se na disku kaj ne spremeni; pri zapisu velikost zapisane datoteke). nic: nic ni vrnjeno, ovira je lahko zacasna. */
type Izid = IzidRazveljavitve & { ze?: true; mesta?: string; nic?: true };
const sestaviIzid = (jezik: "sl" | "en") => (ok: boolean, k: keyof (typeof BESEDILA)["sl"], pot = "", dod: Podatki = {}): Izid => ({
  ok,
  sporocilo: BESEDILA[jezik][k].replace(/\{(pot|orodje|razlog|cas|stevilo|cilj|ponudba)\}/g, (_, i: "pot" | keyof Podatki) => (i === "pot" ? pot : dod[i] ?? "")).trim().replace(/:$/, "."),
});
/** Ali je to Linino vprasanje, na katero lastnikov »da« razveljavi ponujeni zapis. */
export const jePonudbaRazveljavitve = (besedilo: string): boolean => Object.values(BESEDILA).some((b) => besedilo.endsWith(b.ponudba));

/** Zapisi, ki jih je lastnik ze razveljavil. Brez datoteke (ali ob napaki branja) ne velja za razveljavljenega noben. */
const DATOTEKA_RAZVELJAVLJENIH = "razveljavljeno.json";
const NAJVEC_RAZVELJAVLJENIH = 2000;
type Razveljavljen = { naloga: string; klic: string; pot?: string; mesta?: string };
async function vsiRazveljavljeni(root: string, premakniPokvarjen = false): Promise<Razveljavljen[]> {
  const d = await readJsonFile<{ zapisi?: Array<Razveljavljen | null> }>(root, DATOTEKA_RAZVELJAVLJENIH, { premakniPokvarjen });
  return (Array.isArray(d?.zapisi) ? d.zapisi : []).filter((x) => typeof x?.naloga === "string" && typeof x.klic === "string") as Razveljavljen[];
}
let vrstaZapisov: Promise<unknown> = Promise.resolve();
/** Pokvarjena datoteka se pred zapisom umakne (razveljavljeno.json.pokvarjen); neberljiva ostane, kot je. Napaka zapisa razveljavitve ne podre. */
function popraviRazveljavljene(root: string, f: (x: Razveljavljen[]) => Razveljavljen[]): Promise<unknown> {
  return (vrstaZapisov = vrstaZapisov.then(async () => {
    const prej = await vsiRazveljavljeni(root, true);
    const novi = f(prej);
    if (novi.length !== prej.length || novi.at(-1) !== prej.at(-1)) await writeJson(root, DATOTEKA_RAZVELJAVLJENIH, { v: 1, zapisi: novi.slice(-NAJVEC_RAZVELJAVLJENIH) });
  }).catch(() => undefined));
}
const zapomniRazveljavljeno = (root: string, naloga: string, klic: string, pot: string, mesta?: string) =>
  popraviRazveljavljene(root, (x) => [...x.filter((y) => y.naloga !== naloga || y.klic !== klic), { naloga, klic, pot, ...(mesta === undefined ? {} : { mesta }) }]);
/** Lastnik je v Nastavitvah vrnil prejsnjo razlicico te datoteke: Linin zapis je lahko spet na disku, zato zanj »razveljavljen« ne velja vec. */
export const pozabiRazveljavljeno = (root: string, pot: string) => popraviRazveljavljene(root, (x) => x.filter((y) => !istaPot(y.pot ?? "", pot)));

/** Kaj je v teh nalogah ze vrnjeno (za gumb na karticah in za razveljavitev). Dnevnik premikov se bere samo za nalogo, ki je kaj premikala. */
export async function vrnitveNalog(root: string, naloge: ReadonlyArray<Pick<StanjeNaloge, "id" | "sporocila">>): Promise<Map<string, VrnitveNaloge>> {
  const vsi = await vsiRazveljavljeni(root).catch(() => []);
  return new Map(await Promise.all(naloge.map(async (s): Promise<[string, VrnitveNaloge]> => {
    const klici = s.sporocila.flatMap((x) => (x.vloga === "asistent" ? (x.klici ?? []) : []));
    const sklopi = klici.some((k) => k.ime === "premakni_datoteke") ? await sklopiNaloge(root, s.id).catch(() => null) : [];
    const razveljavljeni = new Set<string>();
    for (const x of vsi) if (x.naloga === s.id && !(x.mesta !== undefined && (await spetVrnljiv(x, sklopi)))) razveljavljeni.add(x.klic);
    return [s.id, { sklopi, razveljavljeni }];
  })));
}

/** Preskoceno dejanje spet steje, ko je na disku spet kaj vrnljivega (sproscena pot, datoteka, ki jo je vrnila druga razveljavitev). */
async function spetVrnljiv(x: Razveljavljen, sklopi: ReadonlyArray<Sklop> | null): Promise<boolean> {
  const premik = aktivniSklop(sklopi ?? [], x.klic);
  if (premik) return (await stanjeMest(premik)) !== x.mesta && (await ovirePremika(premik)).length < premik.pari.filter(jePremaknjen).length;
  // zapisana datoteka je spet tam (velikost, ki jo je zapisal klic); lastnikova nova datoteka z istim imenom ni nas zapis
  return String((await lstat(x.pot ?? "").catch(() => null))?.size) === x.mesta;
}
const jePremaknjen = (p: Sklop["pari"][number]) => p.stanje === "zacet" || p.stanje === "premaknjen";
/** Sklop klica, ki ima se kaj premaknjenega. */
const aktivniSklop = (sklopi: ReadonlyArray<Sklop>, klic: string) => sklopi.filter((x) => x.klic === klic && x.pari.some(jePremaknjen)).at(-1);
/** null = tam ni nicesar; undefined = ne vemo (npr. mapa brez pravic). */
const lstatN = (pot: string) => lstat(pot, { bigint: true }).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" || e.code === "ENOTDIR" ? null : undefined));
/** Odtis obeh mest vsakega para na disku. */
async function stanjeMest(x: Sklop): Promise<string> {
  const mesta = await Promise.all(x.pari.flatMap((p) => [p.v, p.iz]).map(lstatN));
  return sha(mesta.map((m) => (m ? `${m.dev}.${m.ino}.${m.size}.${m.mtimeNs}` : String(m))).join("|"));
}

/** Lastnikov cilj naloge za sporocilo: brez tehnicnih pripisov, skrajsan. */
function ciljNaloge(s: StanjeNaloge): string {
  const c = cisto(s.cilj.split("\n\n[Pripravljena delovna mapa:")[0]!.replace(/^PROJEKT p-[a-f0-9]+: /, ""), zakrijSkrivnosti);
  return c.length > 80 ? `${c.slice(0, 80).trimEnd()}…` : c;
}
/** Tek rutine v ozadju ni lastnikovo zadnje dejanje; njegov popravek takega teka pa je. */
const jeTekRutine = (cilj: string) => jeOvitekRutine(cilj) && !cilj.includes("\n\nPopravek lastnika po koncu naloge:\n");
/** Cela pot (ali prvi premik), da lastnik ve, kaj potrjuje. */
function potDejanja(k: KlicOrodja): string {
  const a = k.argumenti ?? {};
  const [p] = Array.isArray(a.premiki) ? (a.premiki as Array<{ iz?: unknown; v?: unknown } | null>) : [];
  const pot = p ? `${niz(p.iz)} → ${niz(p.v)}${(a.premiki as unknown[]).length > 1 ? ` (+${(a.premiki as unknown[]).length - 1})` : ""}` : niz(a.pot) || niz(a.ciljnaPot);
  return pot.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ");
}
/** Oznaka, s katero stisniStanjeNaloge skrajsa argumente starih klicev: zapisane vsebine v stanju ni vec. */
const SKRAJSANO = "[skrajsano zaradi dolzine]";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const niz = (v: unknown) => (typeof v === "string" ? v : "");

/** Meja branja, ker poznejši »ne spreminjaj ~/x« razveljavitve ne sme ustaviti; sicer ista meja kot dovoljenaPot(…, "pisi") v orkestrator-orodja (ta ni izvozena): dovoljena ali v naročilu naloge povedana mapa, brez skritih delov, podatkov Line in prepovedanih map. */
async function smePisati(root: string, s: StanjeNaloge, pot: string): Promise<boolean> {
  const m = await zNarocilom(() => besedeNaloge(root, s), () => mejeNaloge(root, "beri"));
  if (m.prepovedane.some((x) => znotrajPoti(x, pot, true))) return false;
  const seja = path.relative(path.join(m.podatki, "zunanja-koda"), pot).split(/[\\/]+/);
  if (/^zk-[0-9a-f]{16}$/.test(seja[0]!) && seja[1] === "delo") return !seja.some((d) => d.startsWith("."));
  const koren = m.dovoljene.find((k) => znotrajPoti(k, pot, true));
  return !!koren && !path.relative(koren, pot).split(/[\\/]+/).some((d) => d.startsWith(".")) && !znotrajPoti(m.podatki, pot, true);
}

/**
 * Ali je kopija kdaj lahko izpadla zaradi mej v kopije-prepisov.server.ts. Tudi stara kopija z enako vsebino, ki jo je zapis samo ponovno
 * uporabil, izpade po mejah starih. Po izpadu ostane seznam poln (mlade se postarajo med stare), zato seznam pod vsemi mejami = nic izpadlo.
 */
function lahkoIzrinjena(vse: ReadonlyArray<{ cas: string; velikost: number }>): boolean {
  const stare = vse.filter((x) => Date.now() - Date.parse(x.cas) >= DAN_MS);
  // izpade lahko tudi kopija, ki bi mejo velikosti sele presegla: rezerva ene najvecje datoteke
  const polno = (x: typeof stare, n: number, b: number) => x.length >= n || x.reduce((v, y) => v + y.velikost, NAJVEC_DATOTEKE) >= b;
  return polno([...vse], NAJVEC_MLADIH, NAJVEC_SKUPAJ_MLADIH) || polno(stare, NAJVEC_KOPIJ, NAJVEC_SKUPAJ);
}

/**
 * Ali izid TEGA klica pove, da je datoteko ustvaril (orodje je tik pred zapisom videlo, da je ni). Primerja se prva vrstica izpisa orodja z
 * natancno potjo in velikostjo; besedilo za njo (opomba o kodi) ne steje.
 */
function izidPraviNova(s: StanjeNaloge, k: { id: string; ime: string }, pot: string, vsebina: string): boolean {
  const prvi = k.ime === "uredi_kodo" ? "Koda uspesno posodobljena: " : "Zapisano: ";
  const obseg = k.ime === "uredi_kodo" ? `zapisano, ${vsebina.length} znakov, ${vsebina.split("\n").length} vrstic` : `${Buffer.byteLength(vsebina)} B`;
  return s.sporocila.some((x) => {
    const besedilo = x.vloga === "orodje" && x.id === k.id && !x.napaka && !x.odlozeno ? x.rezultat : x.vloga === "uporabnik" && x.izid?.id === k.id && !x.izid.napaka ? x.besedilo : null;
    return typeof besedilo === "string" && !!besedilo.split("\n").find((v) => v.startsWith(prvi))?.startsWith(`${prvi}${pot} (${obseg}, nova datoteka).`);
  });
}

/** Ista pot; Windows velikosti crk ne loci (realpath vrne »C:\\«, orodje je lahko dobilo »c:\\«). */
export const istaPot = (a: string, b: string): boolean => (jeWindows() ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Vsebina navadne datoteke brez sledenja povezavi; null = ni datoteke, false = ni varno berljiva. */
async function preberiNavadno(pot: string): Promise<Buffer | null | false> {
  try {
    const f = await odpriBrezPovezave(pot, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    try {
      const st = await f.stat();
      return st.isFile() && st.size <= NAJVEC_DATOTEKE ? await f.readFile() : false;
    } finally {
      await f.close();
    }
  } catch (e) {
    return (e as NodeJS.ErrnoException)?.code === "ENOENT" ? null : false;
  }
}

const obstaja = (pot: string) => lstat(pot).then(() => true, () => false);
/** Najdaljse ime umika v bajtih UTF-8: sistemska meja je 255, gio pa za ».trashinfo« in zacasno koncnico sprejme najvec 238 (izmerjeno). */
const NAJDALJSE_IME = 236;

/**
 * Ime, pod katerim datoteka caka na smetnjak: »ime (razveljavljeno <16 hex>).koncnica«, da jo lastnik prepozna v mapi in v smetnjaku.
 * Predolga osnova se skrajsa po celih znakih; prvih 8 hex je zgostitev izvirnega imena, da ostanek tudi takrat pripada pravi datoteki.
 * null = tudi en znak osnove ne gre zraven koncnice.
 */
function imeUmika(pot: string): { novo: () => string; je: (ime: string) => boolean } | null {
  const { base, name, ext } = path.parse(pot);
  const znaki = [...name];
  const dolzina = () => Buffer.byteLength(`${znaki.join("")} (razveljavljeno ${"0".repeat(16)})${ext}`);
  while (znaki.length && dolzina() > NAJDALJSE_IME) znaki.pop();
  if (!znaki.length) return null;
  const osnova = znaki.join("");
  const oznaka = sha(base).slice(0, 8);
  return {
    novo: () => `${osnova} (razveljavljeno ${oznaka}${randomBytes(4).toString("hex")})${ext}`,
    je: (ime) => {
      if (!ime.startsWith(osnova) || !ime.endsWith(ext)) return false;
      const vmes = ime.slice(osnova.length, ime.length - ext.length);
      return /^ \(razveljavljeno [0-9a-f]{16}\)$/.test(vmes) && vmes.includes(`(razveljavljeno ${oznaka}`);
    },
  };
}

/**
 * Umaknjeno datoteko vrne na izvirno ime SAMO, ce je to prosto: trda povezava odpove, ce ime obstaja (preimenovanje bi novo datoteko
 * prepisalo). Odstrani se le drugo ime iste datoteke. Disk brez trdih povezav (FAT) = ostane pod umaknjenim imenom.
 */
async function vrniIme(umik: string, pot: string): Promise<boolean> {
  try {
    await link(umik, pot);
  } catch {
    return false;
  }
  await unlink(umik).catch(() => undefined);
  return true;
}

/** Smetnjak sistema: gio (Linux) oziroma koš Windows. Omrezni pogon na Windows kosa nima (izbris bi bil dokoncen), zato napaka. */
function vSmetnjakSistema(pot: string): Promise<void> {
  const win = jeWindows();
  if (win && !/^[a-z]:\\/i.test(pot)) return Promise.reject(new Error("brez smetnjaka"));
  // pot gre v okolje, ne v besedilo skripte
  const skripta = "$ErrorActionPreference='Stop'; if ((New-Object IO.DriveInfo $env:LINA_POT.Substring(0,1)).DriveType -ne 'Fixed') { exit 3 }; Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:LINA_POT,'OnlyErrorDialogs','SendToRecycleBin')";
  const [program, args] = win ? [potPowershell(), ["-NoProfile", "-NonInteractive", "-Command", skripta]] : ["gio", ["trash", "--", pot]];
  return new Promise((res, rej) => execFile(program, args, { timeout: 30_000, windowsHide: true, env: { ...process.env, LINA_POT: pot } }, (e) => (e ? rej(e) : res())));
}

/**
 * Datoteke sklopa, ki jih povrnitev zdaj GOTOVO ne bi vrnila; brez branja vsebine. Samo ocena (za ponudbo in preskok): kar ni gotovo, presodi
 * sele povrniSklop, da ocena nikoli ne zavrne premika, ki ga je mogoce vrniti.
 */
async function ovirePremika(sklop: Sklop): Promise<Array<{ pot: string; razlog: RazlogPremika }>> {
  const ovire: Array<{ pot: string; razlog: RazlogPremika }> = [];
  for (const p of sklop.pari.filter((x) => x.stanje === "premaknjen")) {
    const [v, iz, umikV, umikIz] = await Promise.all([p.v, p.iz, path.join(path.dirname(p.v), p.umik), path.join(path.dirname(p.iz), p.umik)].map(lstatN));
    if (umikV !== null || umikIz !== null || v === undefined || iz === undefined) continue; // datoteka je lahko pod umaknjenim imenom (sesutje); mape ni mogoce pogledati
    const ista = !!v?.isFile() && String(v.size) === p.velikost && (p.sha !== undefined || (String(v.ino) === p.ino && String(v.dev) === p.dev && String(v.mtimeNs) === p.mtimeNs));
    const razlog = !v ? (String(iz?.size) === p.velikost ? null : (await obstaja(path.dirname(p.v))) ? "niVec" : "mapa") : iz ? (iz.size === v.size || String(iz.size) === p.velikost ? null : "zaseden") : ista ? null : "spremenjen";
    if (razlog) ovire.push({ pot: p.v, razlog });
  }
  return ovire;
}
/** Ovire, ki jih vidi odtis mest na disku; mapa, pravice in varovala so lahko zacasna ovira, zato zaradi njih premika ne preskocimo. */
const TRAJNE_OVIRE = new Set<RazlogPremika>(["zaseden", "spremenjen", "niVec", "kopija"]);

/** Vrstica za datoteko, ki ni vrnjena. podrobno je samo pot ali koda napake (enako v vseh jezikih); pot skritega imena je premiki.server.ts sam poimenoval. */
async function vrsticaOvire(jezik: "sl" | "en", sklop: Sklop, x: { pot: string; razlog: RazlogPremika; podrobno?: string }): Promise<string> {
  const b = RAZLOGI_PREMIKA[jezik];
  if (x.razlog === "spremenjen" && path.basename(x.podrobno ?? "").startsWith(".lina-premik-")) return `\n- ${x.pot}: ${b.skrito} ${x.podrobno}`;
  const mapa = x.razlog === "zaseden" && (await lstatN(sklop.pari.find((p) => p.v === x.pot)?.iz ?? ""))?.isDirectory();
  return `\n- ${x.pot}: ${b[mapa ? "zasedaMapa" : x.razlog]}${x.podrobno ? ` (${x.podrobno})` : ""}`;
}

/**
 * Razveljavi natanko ta zapis ali premik naloge. preveri: samo pove, ali bi zdaj uspelo (nic se ne spremeni). stavek: lastnik poti ni videl
 * (»razveljavi zadnje«), zato dejanja, starejsega od enega dne, ne vrne.
 */
async function razveljaviKlic(root: string, jezik: "sl" | "en", s: StanjeNaloge, k: KlicOrodja, sklopi: ReadonlyArray<Sklop>, odv: OdvisnostiRazveljavitve, { preveri = false, stavek = false }): Promise<Izid> {
  const b = BESEDILA[jezik];
  const izid = sestaviIzid(jezik);
  const a = k.argumenti ?? {};
  if (k.ime === "premakni_datoteke") {
    const sklop = aktivniSklop(sklopi, k.id);
    if (!sklop) return izid(false, "premikNejasen");
    const brezVrnitve = async (x: Izid, razlogi: RazlogPremika[]): Promise<Izid> => ({ ...x, nic: true, ...(razlogi.every((y) => TRAJNE_OVIRE.has(y)) ? { ze: true as const, mesta: await stanjeMest(sklop) } : {}) });
    const cas = datumInUra(new Date(sklop.cas), jezik);
    // dnevnik ni podpisan, stanje naloge je: vrne se samo par, ki ga je lastnik res potrdil
    const potrjeni = new Set((Array.isArray(a.premiki) ? a.premiki : []).map((x: { iz?: unknown; v?: unknown } | null) => JSON.stringify([x?.iz, x?.v])));
    if (!sklop.pari.every((p) => potrjeni.has(JSON.stringify([p.iz, p.v])))) return izid(false, "premikNejasen");
    if (stavek && Date.now() - Date.parse(sklop.cas) > DAN_MS) return izid(false, "premikStar", "", { cas });
    if (preveri) {
      const ovire = await ovirePremika(sklop);
      if (ovire.length < sklop.pari.filter(jePremaknjen).length) return izid(true, "premikVrnjen");
      const ostalo = (await Promise.all(ovire.map((x) => vrsticaOvire(jezik, sklop, x)))).join("");
      return brezVrnitve(izid(false, "premikDelno", "", { stevilo: `0 ${jezik === "en" ? "of" : "od"} ${ovire.length}`, razlog: ostalo }), ovire.map((x) => x.razlog));
    }
    const dovoli = async (p: string) => {
      const prava = await kanonicnaPot(p);
      return prava && (await smePisati(root, s, prava)) ? { pot: prava } : { napaka: "" };
    };
    const r = await povrniSklop(root, sklop, { dovoli }).catch(() => null);
    if (!r) return izid(false, "premikNejasen");
    // drugi hkratni klik: prvi je sklop vrnil, medtem ko je ta cakal v vrsti
    if (r.vseh === 0) return izid(false, "premikZe", "", { cas });
    // vrnjen ze prej (zapis dnevnika po povrnitvi ni uspel): to ni »premik se ni izvedel«
    if (!r.vrnjenih && !r.ostanek.length) return brezVrnitve(izid(false, r.zeVrnjenih ? "premikZe" : "premikNi", "", { cas }), []);
    await zapisiRevizijo(root, { vrsta: "razveljavitev", opis: "lastnik je razveljavil premik datotek", podatki: { naloga: s.id, vrnjenih: r.vrnjenih, ostalo: r.ostanek.length } }).catch(() => undefined);
    const mape = r.mape.length ? `\n${b.prazneMape}${r.mape.map((x) => `\n- ${x}`).join("")}` : "";
    const ostalo = (await Promise.all(r.ostanek.map((x) => vrsticaOvire(jezik, sklop, x)))).join("");
    const vseh = `${r.vrnjenih} ${jezik === "en" ? "of" : "od"} ${r.vseh - r.zeNaMestu - r.zeVrnjenih}`;
    if (!r.ostanek.length) return izid(true, "premikVrnjen", "", { stevilo: vseh, razlog: mape });
    const delno = izid(false, "premikDelno", "", { stevilo: vseh, razlog: ostalo + mape });
    return r.vrnjenih ? delno : brezVrnitve(delno, r.ostanek.map((x) => x.razlog));
  }
  const surova = niz(a.pot) || niz(a.ciljnaPot);
  const cas = casKlica(s, k.id);
  const opis = cas ? datumInUra(new Date(cas.do), jezik) : "";
  // stavek brez naloge ne pove, kateri zapis je misljen: star zapis samo z gumbom na nalogi, kjer lastnik vidi, kaj razveljavlja
  if (stavek && cas && Date.now() - Date.parse(cas.do) > DAN_MS) return izid(false, "staro", surova, { cas: opis });
  // razresena pot mora biti enaka zapisani: mapa, ki je medtem postala povezava, ne preusmeri razveljavitve
  const pot = await kanonicnaPot(surova);
  if (!pot || !istaPot(pot, path.normalize(surova)) || !(await smePisati(root, s, pot))) return izid(false, "pot", surova);
  // kopija, ki jo je naredil PRAV TA klic (po casu izvedbe): novejsa kopija iste poti je lahko iz druge naloge ali razveljavitve
  const vse = await seznamKopij(root).catch(() => null);
  const kopije = (vse ?? []).filter((x) => x.pot === pot);
  const kopija = cas ? kopije.find((x) => x.cas >= cas.od && x.cas <= cas.do) : undefined;
  let zapisano: string | null = k.ime === "uredi_kodo" ? niz(a.novaVsebina) : niz(a.vsebina);
  if (k.ime === "uredi_kodo" && a.vrsta !== "zapisi") {
    // zamenjan del: cela zapisana vsebina = kopija pred zapisom + ista zamenjava kot v orodju
    const prej = kopija ? await readFile(path.join(root, "kopije-prepisov", `${kopija.id}.kopija`)).catch(() => null) : null;
    zapisano = prej && sha(prej).startsWith(kopija!.odtis) ? prej.toString("utf8").replace(niz(a.staraVsebina), () => niz(a.novaVsebina)) : null;
  }
  const disk = await preberiNavadno(pot);
  if (disk === null) {
    // prejsnja razveljavitev se je prekinila po umiku: povej, kje je datoteka
    const mapa = path.dirname(pot);
    const ime = imeUmika(pot);
    const ostala = ime && (await readdir(mapa).catch(() => [])).find(ime.je);
    const r = ostala ? izid(false, "drugoIme", pot, { razlog: path.join(mapa, ostala) }) : izid(false, "niDatoteke", pot);
    // datoteke tu ni vec: zapis nima vec cesa vrniti, dokler ni tam spet datoteka zapisane velikosti
    return { ...r, ze: true, mesta: zapisano === null ? "" : String(Buffer.byteLength(zapisano)) };
  }
  if (disk === false) return izid(false, "neberljiva", pot);
  if (!vse || !cas) return izid(false, "nejasno", pot);
  const zgDiska = sha(disk);
  if (kopija && kopija.odtis === zgDiska.slice(0, kopija.odtis.length)) return { ...izid(false, "ze", pot), ze: true };

  if (zapisano === null || [a.vsebina, a.novaVsebina, a.staraVsebina].some((x) => niz(x).endsWith(SKRAJSANO))) return izid(false, "nejasno", pot);
  if (sha(zapisano) !== zgDiska) return izid(false, "spremenjena", pot);

  // brez kopije: ustvarjena samo z dokazom. zapisi_datoteko brez prepisi: true obstojece ne prepise; sicer (samo
  // svez zapis) kopije ni bilo NIKOLI in naloga prejsnjega stanja te poti ne pozna
  const ustvarjena = !kopija && ((k.ime === "zapisi_datoteko" && a.prepisi !== true) || izidPraviNova(s, k, pot, zapisano) || (Date.now() - Date.parse(cas.do) < DAN_MS && !lahkoIzrinjena(vse) && !kopije.length && !s.izhodiscaPrepisov?.[pot]));
  if (!kopija && !ustvarjena) return izid(false, "nejasno", pot);

  // »Ustavi vse« in zaveza (datoteke varoval, trda povezava) tik pred spremembo; lastnikov ukaz vprasanja vrat ne preskoci
  const v = await vrataDejanja(root, "orkestrator", "razveljavi_zapis", "", { pisePoti: [pot] });
  if (v.odlocitev !== "dovoli") return v.ustavljeno ? izid(false, "ustavljeno") : izid(false, "niUspelo", pot, { razlog: v.besedilo });
  if (preveri) return izid(true, "obnovljena", pot, { cas: opis });

  let novaOstaja = false;
  if (kopija) {
    // zgostitev preveri povrnitev se enkrat tik pred zamenjavo: kar je lastnik shranil vmes, ostane
    const r = await (odv.povrni ?? povrniKopijo)(root, kopija.id, zgDiska);
    if (!r.ok) return r.spremenjena ? izid(false, "spremenjena", pot) : izid(false, "niUspelo", pot, { razlog: r.napaka });
  } else {
    const ime = imeUmika(pot);
    if (!ime) return izid(false, "dolgoIme", pot);
    const nova = await kopijaPredPrepisom(root, pot, "pred-razveljavitvijo");
    if (!nova.ok) return izid(false, "niUspelo", pot, { razlog: nova.napaka });
    // shranjena mora biti natanko preverjena vsebina (datoteka se je lahko spremenila po branju zgoraj)
    if (!zgDiska.startsWith((await seznamKopij(root)).find((x) => x.id === nova.id)?.odtis ?? "-")) return izid(false, "spremenjena", pot);
    // najprej umik na enolicno ime v isti mapi: kar lastnik odslej shrani na izvirno pot, v smetnjak ne gre (zagon PowerShella traja ~1 s)
    const umik = path.join(path.dirname(pot), ime.novo());
    try {
      if (await obstaja(umik)) throw new Error("EEXIST");
      await zamenjajDatoteko(pot, umik); // povezavi ne sledi: preimenuje njo samo
    } catch (e) {
      return izid(false, "niUspelo", pot, { razlog: e instanceof Error ? e.message.slice(0, 120) : "" });
    }
    const nazaj = async (k: "spremenjena" | "smetnjak") => {
      if (await vrniIme(umik, pot)) return izid(false, k, pot);
      return izid(false, (await obstaja(pot)) ? "obe" : "drugoIme", pot, { razlog: umik });
    };
    const umaknjena = await preberiNavadno(umik);
    if (!umaknjena || sha(umaknjena) !== zgDiska) return nazaj("spremenjena");
    const premaknjena = await (odv.vSmetnjak ?? vSmetnjakSistema)(umik).then(() => true, () => false);
    if (await obstaja(umik)) return nazaj("smetnjak");
    if (!premaknjena) return izid(false, "niDatoteke", pot);
    // lastnik je medtem shranil novo: ta ostane, v smetnjaku je samo Linina
    novaOstaja = await obstaja(pot);
  }
  // Windows ob izklopljenem kosu izbrise brez napake: »v smetnjak« tam ni dokazano
  const koncno = kopija ? "obnovljena" : novaOstaja ? (jeWindows() ? "novaOstajaWin" : "novaOstaja") : jeWindows() ? "odstranjena" : "vSmeteh";
  await zapomniRazveljavljeno(root, s.id, k.id, pot);
  await zapisiRevizijo(root, { vrsta: "razveljavitev", opis: `lastnik je razveljavil zapis (${k.ime})`, podatki: { naloga: s.id, izid: koncno } }).catch(() => undefined);
  return izid(true, koncno, pot, { cas: opis });
}

/**
 * Razveljavi zadnje dejanje naloge `nalogaId` (gumb); brez id velja zadnja lastnikova naloga (stavek v pogovoru), teki rutin ne stejejo.
 * klic: dejanje, ki ga kaze gumb; razveljavi se samo, ce je se vedno na vrsti. Lastnika preveri razveljaviKotLastnik. Ne vrze: vsak izid je
 * stavek za lastnika.
 *
 * Kadar zadnjega dejanja ni mogoce vrniti (ukaz, orodje brez kopije, datoteka, ki jo je lastnik spremenil, naloga, ki se tece), Lina to pove
 * in stavku doda ponudbo: starejse dejanje z izrecno potjo in vprasanjem. potrjenaPonudba je to vprasanje, ko lastnik odgovori »da«; velja
 * samo za dejanje, ki ga imenuje (pot in cas), in samo, ce je v zadnji nalogi se med vrnljivimi, zato ne potrebuje shranjenega stanja.
 * Dejanje, ki nima vec cesa vrniti, se preskoci tako kot razveljavljeno: lastnik izve razlog in dobi na izbiro naslednje.
 * vmes: cas lastnikovega zadnjega drugega sporocila (ali konca prejsnjega pogovora). Ce je mlajse od dejanja, je lahko mislil dejanje iz pogovora (npr. zapis nalozb),
 * zato Lina tudi zadnji zapis najprej pokaze in vprasa. imenuje: vrsta, ki jo stavek imenuje (»razveljavi zadnji premik«); ce je zadnje dejanje
 * druge vrste, Lina vprasa za zadnje imenovane vrste, brez takega pa za zadnje dejanje.
 */
export async function razveljaviZadnjiZapis(dir?: string, nalogaId?: string, odv: OdvisnostiRazveljavitve = {}, klic?: string, potrjenaPonudba?: string, vmes?: string, imenuje?: "premik" | "zapis"): Promise<IzidRazveljavitve> {
  const root = resolveDataDir(dir);
  const jezik = await razresiJezikUporabnika(root);
  const izid = sestaviIzid(jezik);
  if (await ustavljenoVse(root)) return izid(false, "ustavljeno");
  const naloge = odv.naloge ?? orkestrator(dir);
  const stavek = nalogaId === undefined;
  const moje = (stavek ? await naloge.seznam() : [await naloge.preberi(nalogaId).catch(() => null)])
    .filter((x): x is StanjeNaloge => !!x && !x.nepreverjeno && !(stavek && jeTekRutine(x.cilj)))
    .sort((x, y) => y.posodobljeno.localeCompare(x.posodobljeno));
  const s = moje.find((x) => KONCNE_FAZE.includes(x.faza) && !jeZankaNalogeVTeku(x.id));
  const tece = moje[0] && moje[0] !== s ? izid(false, "tece", "", { cilj: ciljNaloge(moje[0]) }) : null;
  if (!s) return tece ?? izid(false, "niNaloge");
  const vrnitve = (await vrnitveNalog(root, [s])).get(s.id)!;
  const razred = (ime: string) => (odv.naloge?.razredOrodja ?? orkestrator(dir).razredOrodja)(ime);
  const izbira = izberiRazveljavitev(s, razred, vrnitve);
  if (izbira.nejasno) return tece ?? izid(false, izbira.izpadel ? "premikIzpadel" : "premikNejasen");
  const k = izbira.zadnje;
  const datum = (cas?: string) => (cas ? datumInUra(new Date(cas), jezik) : "");
  if (klic !== undefined && k?.id !== klic) {
    const vrnjen = vrnitve.sklopi!.filter((x) => x.klic === klic).at(-1);
    if (vrnjen?.pari.every((p) => p.stanje === "vrnjen" || p.stanje === "caka")) return izid(false, "premikZe", "", { cas: datum(vrnjen.cas) });
    return izid(false, !vrnjen && vrnitve.razveljavljeni.has(klic) ? "zapisZe" : "zapisDrug"); // preskocen premik ni razveljavljen
  }
  const casDejanja = (x: KlicOrodja) => (x.ime === "premakni_datoteke" ? vrnitve.sklopi!.filter((y) => y.klic === x.id).at(-1)?.cas : casKlica(s, x.id)?.do);
  const razveljavi = (x: KlicOrodja, o: { preveri?: boolean; stavek?: boolean } = {}) => razveljaviKlic(root, jezik, s, x, vrnitve.sklopi!, odv, o);

  const vrstica = (x: KlicOrodja, vrsta: "koncana" | "zadnja" | "starejsi") =>
    izid(false, `${vrsta}${x.ime === "premakni_datoteke" ? "Premik" : ""}` as "koncana", potDejanja(x), { cas: datum(casDejanja(x)), cilj: ciljNaloge(s), ponudba: stavek ? BESEDILA[jezik].ponudba : "" });
  const potrjeno = izbira.vrnljiva.find((x) => (["koncana", "zadnja", "starejsi"] as const).some((v) => `\n${potrjenaPonudba}`.endsWith(`\n${vrstica(x, v).sporocilo}`)));
  if (potrjenaPonudba !== undefined && !potrjeno) return izid(false, "ponudbaStara");

  const zakaj: Izid[] = [];
  let vrsta: "koncana" | "zadnja" | "starejsi" = "starejsi";
  const jeImenovana = (x: KlicOrodja) => !imenuje || (x.ime === "premakni_datoteke") === (imenuje === "premik");
  const imenovane = izbira.vrnljiva.filter(jeImenovana);
  let ostala = imenovane.length ? imenovane : izbira.vrnljiva;
  if (tece && !potrjeno) {
    vrsta = "koncana";
    zakaj.push(tece);
  }
  if (k && !potrjeno && !ORODJA_RAZVELJAVITVE.has(k.ime)) {
    const ukaz = Array.isArray(k.argumenti?.ukaz) ? `${k.ime === "kernel_adb" ? "adb " : ""}${k.argumenti.ukaz.join(" ")}` : null;
    vrsta = "starejsi";
    zakaj.push(izid(false, ukaz === null ? "drugoOrodje" : "ukaz", ukaz === null ? cilj(k.argumenti, zakrijSkrivnosti) ?? "" : cisto(ukaz, zakrijSkrivnosti), { cilj: ciljNaloge(s), orodje: k.ime }));
  } else if (!tece || potrjeno) {
    const x = potrjeno ?? ostala[0]; // brez imenovane vrste je to k
    if (!x) return izid(false, "niZapisa", "", { cilj: ciljNaloge(s) });
    const o = { stavek: stavek && !potrjeno };
    let poskus = await razveljavi(x, { ...o, preveri: true });
    const dvom = x !== k || !jeImenovana(x) || (!!vmes && !(vmes <= (casDejanja(x) ?? "")));
    if (poskus.ok && o.stavek && dvom) vrsta = "zadnja"; // samo ponudi
    else {
      if (poskus.ok) {
        poskus = await razveljavi(x, o);
        if (!poskus.ze && !poskus.nic) return poskus; // vrnjeno (vsaj del) ali napaka sredi zapisa
      }
      if (poskus.ze) await zapomniRazveljavljeno(root, s.id, x.id, potDejanja(x), poskus.mesta);
      if (!stavek) {
        const gumb = poskus.ze && dejanjaNaloge(s, razred, (v) => v, (await vrnitveNalog(root, [s])).get(s.id)).some((d) => d.razveljavljivo && d.klic !== x.id);
        return { ok: false, sporocilo: `${poskus.sporocilo}${gumb ? `\n${BESEDILA[jezik].naprej}` : ""}` };
      }
      if (o.stavek && Date.now() - Date.parse(casDejanja(x) ?? "") > DAN_MS) return poskus;
      zakaj.push(poskus);
      ostala = ostala.slice(ostala.indexOf(x) + 1);
    }
  }
  for (const x of ostala) {
    if (!(await razveljavi(x, { preveri: true })).ok) continue;
    zakaj.push(vrstica(x, vrsta));
    break;
  }
  return { ok: false, sporocilo: zakaj.map((x) => x.sporocilo).join("\n") };
}

/**
 * Edina vhodna pot za stavek v pogovoru in gumb: lastnikova seja IN (okno lupine ali nastavljeno geslo). Brez gesla lokalno sejo dobi vsak
 * lokalni proces, zato sama seja za spremembo datotek ne zadosca. Brez `nalogaId` velja zadnja naloga (stavek).
 */
export async function razveljaviKotLastnik(token: string | null, izLupine: boolean, nalogaId?: string, dir?: string, odv?: OdvisnostiRazveljavitve, klic?: string, potrjenaPonudba?: string, vmes?: string, imenuje?: "premik" | "zapis"): Promise<IzidRazveljavitve> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (!izLupine && !(await ownerExists(root))) return { ok: false, sporocilo: BESEDILA[await razresiJezikUporabnika(root)].geslo };
  return razveljaviZadnjiZapis(root, nalogaId, odv, klic, potrjenaPonudba, vmes, imenuje);
}
