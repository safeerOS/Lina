/**
 * »Razveljavi zadnje« (0.2.64): obnovi datoteko, ki jo je Lina v nalogi orkestratorja zadnjo zapisala. Kopijo pred prepisom in povrnitev
 * ze ima kopije-prepisov.server.ts; tu se samo dokaze, KATERI zapis je bil zadnji in da je na disku se tocno to, kar je zapisala Lina
 * (SHA-256 vsebine iz podpisanega stanja naloge). Karkoli drugega (lastnikova poznejsa sprememba, nejasno prejsnje stanje) = zavrnitev.
 * Datoteka, ki jo je Lina ustvarila, gre v smetnjak sistema (nikoli unlink), njena vsebina pred tem med prejsnje razlicice.
 * Premik vec datotek (premakni_datoteke) se vrne kot cel sklop po svojem dnevniku (premiki.server.ts), nikoli zapis pred njim namesto njega.
 * Klicatelja sta samo lastnikov stavek v pogovoru in gumb na kartici naloge: to NI orodje modela (orkestrator-orodja) in ne lokalni ukaz,
 * ki bi ga smeli MCP, povezava OS, postopek ali ukazna vrstica. Komentarji brez sumnikov.
 */
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, readdir, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { ownerExists, requireOwner } from "./auth.server.ts";
import { mejeOrodijOrkestratorja } from "./claude-naloge.server.ts";
import { ORODJA_RAZVELJAVITVE, zadnjiZapis } from "./dnevnik-dejanj.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import { kanonicnaPot, kopijaPredPrepisom, NAJVEC_DATOTEKE, NAJVEC_KOPIJ, NAJVEC_MLADIH, NAJVEC_SKUPAJ, NAJVEC_SKUPAJ_MLADIH, povrniKopijo, seznamKopij } from "./kopije-prepisov.server.ts";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import { jeZankaNalogeVTeku, orkestrator, type Orkestrator, type StanjeNaloge } from "./orkestrator.server.ts";
import { jeWindows } from "./platforma.server.ts";
import { znotrajPoti } from "./pot-znotraj.ts";
import { povrniSklop, sklopiNaloge, type RazlogPremika, type Sklop } from "./premiki.server.ts";
import { potPowershell } from "./pozarni-zid.server.ts";
import { zapisiRevizijo } from "./revizija.server.ts";
import { resolveDataDir, zamenjajDatoteko } from "./store.server.ts";
import { datumInUra } from "./ui-videz.ts";
import { ustavljenoVse, vrataDejanja } from "./vrata-dejanj.server.ts";

export type IzidRazveljavitve = { ok: boolean; sporocilo: string };
export type OdvisnostiRazveljavitve = {
  naloge?: Pick<Orkestrator, "preberi" | "seznam">;
  /** Premik v smetnjak sistema; napaka = datoteka ostane (preizkus: lazno). */
  vSmetnjak?: (pot: string) => Promise<void>;
  povrni?: typeof povrniKopijo;
};

const BESEDILA = {
  sl: {
    niNaloge: "Ni naloge, katere zapis bi lahko razveljavila.",
    geslo: "Zapis datoteke razveljavim samo v oknu Line ali v seji z geslom lastnika; nič ni spremenjeno. Geslo nastavite v Nastavitvah.",
    staro: "Moj zadnji zapis je starejši od enega dne ({cas}), zato ga s stavkom ne razveljavim: {pot}. Uporabite gumb »Razveljavi zadnji zapis« na tisti nalogi.",
    tece: "Naloga še ni končana. Najprej jo ustavite ali počakajte, da konča, nato zapis razveljavite.",
    niZapisa: "V zadnji nalogi nisem zapisala nobene datoteke, zato ni česa razveljaviti.",
    niPodprto: "Zadnjo datoteko je zapisalo orodje {orodje}; zanj prejšnjega stanja nimam, zato je nisem spremenila: {pot}",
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
    premikZe: "Ta premik je že vrnjen ({cas}); ničesar nisem spremenila.",
    zapisDrug: "Gumb kaže dejanje, ki ni več zadnje vrnljivo dejanje te naloge (morda je že razveljavljeno). Ničesar nisem spremenila; prejšnje dejanje razveljavite v pogovoru z »razveljavi«.",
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
    tece: "The task has not finished. Stop it or wait for it to finish, then undo the write.",
    niZapisa: "I did not write any file in the last task, so there is nothing to undo.",
    niPodprto: "The last file was written by the tool {orodje}; I have no previous state for it, so I did not change it: {pot}",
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
    premikZe: "This move is already undone ({cas}); I did not change anything.",
    zapisDrug: "The button shows an action that is no longer the last action of this task that can be undone (it may already be undone). I did not change anything; undo the earlier action in the chat with »undo«.",
    premikNi: "The move did not happen: the files are in their previous places ({cas}). I did not change anything.",
    premikStar: "My last file move is more than a day old ({cas}), so I do not undo it from a chat message. Use the \"Undo last file move\" button on that task.",
    premikVrnjen: "Undone. The files are back in their previous places ({stevilo}).{razlog}",
    premikDelno: "I moved back {stevilo} files. These stayed where they are:{razlog}",
    prazneMape: "Empty folders I created stay:",
    odstranjena: "Undone. I removed the file I had created ({cas}): {pot}. Its content is saved in Settings under \"Previous file versions\"; if the Windows Recycle Bin is on, the file is there too.",
  },
} as const;

const RAZLOGI_PREMIKA: Record<"sl" | "en", Record<RazlogPremika, string>> = {
  sl: {
    zaseden: "na prejšnjem mestu je že druga datoteka", spremenjen: "datoteka se je po premiku spremenila", niVec: "datoteke ni več tam",
    mapa: "mapa ni več dosegljiva ali dovoljena", kopija: "izvirnik je že na prejšnjem mestu, tu je ostala druga kopija", prekinjeno: "prekinjeno",
    ustavljeno: "vklopljeno je »Ustavi vse«", vrata: "zavrnila varovala", napaka: "sistem premika ni dovolil",
  },
  en: {
    zaseden: "another file is already in the previous place", spremenjen: "the file changed after the move", niVec: "the file is no longer there",
    mapa: "the folder is no longer available or allowed", kopija: "the original is already in its previous place, a second copy stayed here", prekinjeno: "interrupted",
    ustavljeno: "\"Stop everything\" is on", vrata: "refused by the safeguards", napaka: "the system did not allow the move",
  },
};

const KONCNE_FAZE = ["koncano", "ustavljeno", "napaka"];
const DAN_MS = 24 * 60 * 60_000;
/** Oznaka, s katero stisniStanjeNaloge skrajsa argumente starih klicev: zapisane vsebine v stanju ni vec. */
const SKRAJSANO = "[skrajsano zaradi dolzine]";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const niz = (v: unknown) => (typeof v === "string" ? v : "");

/** Cas izvedbe klica iz dogodkov naloge (ISO); brez obeh = null (dogodki so omejeni, star zapis ju lahko izgubi). */
function casKlica(s: StanjeNaloge, id: string): { od: string; do: string } | null {
  const moji = s.dogodki.filter((d) => d.klicId === id).reverse();
  const konec = moji.find((d) => d.vrsta === "izid-orodja");
  const zacetek = konec && moji.find((d) => d.vrsta === "korak-zacet" && d.st < konec.st);
  return konec && zacetek ? { od: zacetek.cas, do: konec.cas } : null;
}

/** Ista meja kot dovoljenaPot(…, "pisi") v orkestrator-orodja (ta ni izvozena): dovoljena mapa, brez skritih delov, podatkov Line in prepovedanih map. */
async function smePisati(root: string, pot: string): Promise<boolean> {
  const m = await mejeOrodijOrkestratorja(root);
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
 * Razveljavi zadnji zapis naloge `nalogaId`; brez id velja nazadnje spremenjena preverjena naloga. Lastnika preveri razveljaviKotLastnik.
 * Ne vrze: vsak izid je stavek za lastnika.
 */
/** klic: id dejanja, ki ga kaze gumb; strezik razveljavi samo, ce je to se vedno zadnji zapis (gumb ne ve za dnevnik premikov). */
export async function razveljaviZadnjiZapis(dir?: string, nalogaId?: string, odv: OdvisnostiRazveljavitve = {}, klic?: string): Promise<IzidRazveljavitve> {
  const root = resolveDataDir(dir);
  const jezik = await razresiJezikUporabnika(root);
  const b = BESEDILA[jezik];
  const izid = (ok: boolean, k: keyof typeof b, pot = "", dod: { orodje?: string; razlog?: string; cas?: string; stevilo?: string } = {}): IzidRazveljavitve => ({
    ok,
    sporocilo: b[k].replace(/\{(pot|orodje|razlog|cas|stevilo)\}/g, (_, i: "pot" | "orodje" | "razlog" | "cas" | "stevilo") => (i === "pot" ? pot : dod[i] ?? "")).trim(),
  });
  if (await ustavljenoVse(root)) return izid(false, "ustavljeno");
  const naloge = odv.naloge ?? orkestrator(dir);
  const s = nalogaId !== undefined
    ? await naloge.preberi(nalogaId).catch(() => null)
    : (await naloge.seznam()).filter((x) => !x.nepreverjeno).sort((x, y) => y.posodobljeno.localeCompare(x.posodobljeno))[0] ?? null;
  if (!s || s.nepreverjeno) return izid(false, "niNaloge");
  if (!KONCNE_FAZE.includes(s.faza) || jeZankaNalogeVTeku(s.id)) return izid(false, "tece");

  // dnevnik premikov ve vec kot izid klica: prekinjen ali delen premik je tudi premik
  // samo sklopi, ki imajo se kaj premaknjenega: v celoti vrnjen premik ne steje vec, na vrsto pride zapis pred njim
  let sklopi: Sklop[];
  let vsiSklopi: Sklop[];
  try {
    vsiSklopi = await sklopiNaloge(root, s.id);
    sklopi = vsiSklopi.filter((x) => x.pari.some((p) => p.stanje === "zacet" || p.stanje === "premaknjen"));
  } catch {
    return izid(false, "premikNejasen");
  }
  // premik brez zapisa v dnevniku (obrezan star dnevnik): brez njega ne vemo, ali je vrnjen, zato zapisa pred njim ne razveljavimo
  const poBesedilu = zadnjiZapis(s);
  const uspel = (id: string) => s.sporocila.some((x) => (x.vloga === "orodje" && !x.odlozeno && x.id === id && !x.napaka) || (x.vloga === "uporabnik" && x.izid?.id === id && !x.izid.napaka));
  if (poBesedilu?.ime === "premakni_datoteke" && uspel(poBesedilu.id) && !vsiSklopi.some((x) => x.klic === poBesedilu.id)) return izid(false, "premikNejasen");
  let k = zadnjiZapis(s, new Set(sklopi.map((x) => x.klic)));
  // sesutje sredi premika: klic nima izida v sporocilih, dnevnik pa ve, da se je zacel; velja, ce zapis ni dokazano poznejsi
  const zIzidom = new Set(s.sporocila.map((x) => (x.vloga === "orodje" && !x.odlozeno ? x.id : x.vloga === "uporabnik" ? x.izid?.id : undefined)));
  const brezIzida = sklopi.filter((x) => !zIzidom.has(x.klic)).at(-1);
  if (brezIzida && k?.id !== brezIzida.klic) {
    // cas izbranega zapisa neznan (dogodki izgubljeni): ne vemo, kaj je poznejse
    const c = k && casKlica(s, k.id);
    if (k && !c) return izid(false, "premikNejasen");
    if (!(c && c.do > brezIzida.cas)) {
      k = s.sporocila.flatMap((x) => (x.vloga === "asistent" ? (x.klici ?? []) : [])).find((x) => x.id === brezIzida.klic) ?? null;
      if (!k) return izid(false, "premikNejasen");
    }
  }
  if (klic !== undefined && k?.id !== klic) {
    const vrnjen = vsiSklopi.filter((x) => x.klic === klic).at(-1);
    return vrnjen && vrnjen.pari.every((p) => p.stanje === "vrnjen" || p.stanje === "caka") ? izid(false, "premikZe", "", { cas: datumInUra(new Date(vrnjen.cas), jezik) }) : izid(false, "zapisDrug");
  }
  if (!k) return izid(false, sklopi.length ? "premikNejasen" : "niZapisa");
  const a = k.argumenti ?? {};
  if (k.ime === "premakni_datoteke") {
    const sklop = sklopi.filter((x) => x.klic === k.id).at(-1);
    if (!sklop) return izid(false, "premikNejasen");
    const cas = datumInUra(new Date(sklop.cas), jezik);
    // dnevnik ni podpisan, stanje naloge je: vrne se samo par, ki ga je lastnik res potrdil
    const potrjeni = new Set((Array.isArray(a.premiki) ? a.premiki : []).map((x: { iz?: unknown; v?: unknown } | null) => JSON.stringify([x?.iz, x?.v])));
    if (!sklop.pari.every((p) => potrjeni.has(JSON.stringify([p.iz, p.v])))) return izid(false, "premikNejasen");
    if (nalogaId === undefined && Date.now() - Date.parse(sklop.cas) > DAN_MS) return izid(false, "premikStar", "", { cas });
    const dovoli = async (p: string) => {
      const prava = await kanonicnaPot(p);
      return prava && (await smePisati(root, prava)) ? { pot: prava } : { napaka: "" };
    };
    const r = await povrniSklop(root, sklop, { dovoli }).catch(() => null);
    if (!r) return izid(false, "premikNejasen");
    // drugi hkratni klik: prvi je sklop vrnil, medtem ko je ta cakal v vrsti
    if (r.vseh === 0) return izid(false, "premikZe", "", { cas });
    // vrnjen ze prej (zapis dnevnika po povrnitvi ni uspel): to ni »premik se ni izvedel«
    if (!r.vrnjenih && !r.ostanek.length) return izid(false, r.zeVrnjenih ? "premikZe" : "premikNi", "", { cas });
    await zapisiRevizijo(root, { vrsta: "razveljavitev", opis: "lastnik je razveljavil premik datotek", podatki: { naloga: s.id, vrnjenih: r.vrnjenih, ostalo: r.ostanek.length } }).catch(() => undefined);
    const mape = r.mape.length ? `\n${b.prazneMape}${r.mape.map((x) => `\n- ${x}`).join("")}` : "";
    // podrobno je samo pot ali koda napake (enako v vseh jezikih)
    const ostalo = r.ostanek.map((x) => `\n- ${x.pot}: ${RAZLOGI_PREMIKA[jezik][x.razlog]}${x.podrobno ? ` (${x.podrobno})` : ""}`).join("");
    const vseh = `${r.vrnjenih} ${jezik === "en" ? "of" : "od"} ${r.vseh - r.zeNaMestu}`;
    return r.ostanek.length ? izid(false, "premikDelno", "", { stevilo: vseh, razlog: ostalo + mape }) : izid(true, "premikVrnjen", "", { stevilo: vseh, razlog: mape });
  }
  const surova = niz(a.pot) || niz(a.ciljnaPot);
  if (!ORODJA_RAZVELJAVITVE.has(k.ime)) return izid(false, "niPodprto", surova, { orodje: k.ime });
  const cas = casKlica(s, k.id);
  const opis = cas ? datumInUra(new Date(cas.do), jezik) : "";
  // stavek brez naloge ne pove, kateri zapis je misljen: star zapis samo z gumbom na nalogi, kjer lastnik vidi, kaj razveljavlja
  if (nalogaId === undefined && cas && Date.now() - Date.parse(cas.do) > DAN_MS) return izid(false, "staro", surova, { cas: opis });
  // razresena pot mora biti enaka zapisani: mapa, ki je medtem postala povezava, ne preusmeri razveljavitve
  const pot = await kanonicnaPot(surova);
  if (!pot || !istaPot(pot, path.normalize(surova)) || !(await smePisati(root, pot))) return izid(false, "pot", surova);
  const disk = await preberiNavadno(pot);
  if (disk === null) {
    // prejsnja razveljavitev se je prekinila po umiku: povej, kje je datoteka
    const mapa = path.dirname(pot);
    const ime = imeUmika(pot);
    const ostala = ime && (await readdir(mapa).catch(() => [])).find(ime.je);
    return ostala ? izid(false, "drugoIme", pot, { razlog: path.join(mapa, ostala) }) : izid(false, "niDatoteke", pot);
  }
  if (disk === false) return izid(false, "neberljiva", pot);

  // kopija, ki jo je naredil PRAV TA klic (po casu izvedbe): novejsa kopija iste poti je lahko iz druge naloge ali razveljavitve
  const vse = await seznamKopij(root).catch(() => null);
  if (!vse || !cas) return izid(false, "nejasno", pot);
  const kopije = vse.filter((x) => x.pot === pot);
  const kopija = kopije.find((x) => x.cas >= cas.od && x.cas <= cas.do);
  const zgDiska = sha(disk);
  if (kopija && kopija.odtis === zgDiska.slice(0, kopija.odtis.length)) return izid(false, "ze", pot);

  let zapisano: string | null = k.ime === "uredi_kodo" ? niz(a.novaVsebina) : niz(a.vsebina);
  if (k.ime === "uredi_kodo" && a.vrsta !== "zapisi") {
    // zamenjan del: cela zapisana vsebina = kopija pred zapisom + ista zamenjava kot v orodju
    const prej = kopija ? await readFile(path.join(root, "kopije-prepisov", `${kopija.id}.kopija`)).catch(() => null) : null;
    zapisano = prej && sha(prej).startsWith(kopija!.odtis) ? prej.toString("utf8").replace(niz(a.staraVsebina), () => niz(a.novaVsebina)) : null;
  }
  if (zapisano === null || [a.vsebina, a.novaVsebina, a.staraVsebina].some((x) => niz(x).endsWith(SKRAJSANO))) return izid(false, "nejasno", pot);
  if (sha(zapisano) !== zgDiska) return izid(false, "spremenjena", pot);

  // brez kopije: ustvarjena samo z dokazom. zapisi_datoteko brez prepisi: true obstojece ne prepise; sicer (samo
  // svez zapis) kopije ni bilo NIKOLI in naloga prejsnjega stanja te poti ne pozna
  const ustvarjena = !kopija && ((k.ime === "zapisi_datoteko" && a.prepisi !== true) || izidPraviNova(s, k, pot, zapisano) || (Date.now() - Date.parse(cas.do) < DAN_MS && !lahkoIzrinjena(vse) && !kopije.length && !s.izhodiscaPrepisov?.[pot]));
  if (!kopija && !ustvarjena) return izid(false, "nejasno", pot);

  // »Ustavi vse« in zaveza (datoteke varoval, trda povezava) tik pred spremembo; lastnikov ukaz vprasanja vrat ne preskoci
  const v = await vrataDejanja(root, "orkestrator", "razveljavi_zapis", "", { pisePoti: [pot] });
  if (v.odlocitev !== "dovoli") return v.ustavljeno ? izid(false, "ustavljeno") : izid(false, "niUspelo", pot, { razlog: v.besedilo });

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
  await zapisiRevizijo(root, { vrsta: "razveljavitev", opis: `lastnik je razveljavil zapis (${k.ime})`, podatki: { naloga: s.id, izid: koncno } }).catch(() => undefined);
  return izid(true, koncno, pot, { cas: opis });
}

/**
 * Edina vhodna pot za stavek v pogovoru in gumb: lastnikova seja IN (okno lupine ali nastavljeno geslo). Brez gesla lokalno sejo dobi vsak
 * lokalni proces, zato sama seja za spremembo datotek ne zadosca. Brez `nalogaId` velja zadnja naloga (stavek).
 */
export async function razveljaviKotLastnik(token: string | null, izLupine: boolean, nalogaId?: string, dir?: string, odv?: OdvisnostiRazveljavitve, klic?: string): Promise<IzidRazveljavitve> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (!izLupine && !(await ownerExists(root))) return { ok: false, sporocilo: BESEDILA[await razresiJezikUporabnika(root)].geslo };
  return razveljaviZadnjiZapis(root, nalogaId, odv, klic);
}
