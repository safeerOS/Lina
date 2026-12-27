/** Bralni ukazi Lina-Kernel in vprašanje lastniku v človeškem jeziku. Brez uvozov: bere ga tudi vmesnik. */

/** Samo podatki o datotekah, mapah in diskih (nikoli vsebina datotek). */
const MERILNI = new Set(["ls", "du", "df", "stat", "find", "lsblk", "findmnt", "pwd", "whoami", "id", "uname", "realpath", "readlink"]);
/** Enako kot BRALNI_PROGRAMI v scripts/lina-kernel.py, brez git (zažene lahko programe iz nastavitev repozitorija). */
const BRALNI = new Set([...MERILNI, "cat", "head", "tail", "wc", "sha256sum"]);
/** find: izvedba, brisanje ali zapis (enako kot FIND_NEBRALNE v scripts/lina-kernel.py). */
const FIND_NEBRALNE = new Set(["-exec", "-execdir", "-ok", "-okdir", "-delete", "-fprint", "-fprint0", "-fprintf", "-fls"]);
/** Enako kot ZASTAVICE_DISKOV v scripts/lina-kernel.py: kratke, kratke z vrednostjo, dolge točno po imenu (skupni primeri v naloge-0264-branje.test.ts). */
const ZASTAVICE_DISKOV: Record<string, readonly [string, string, ReadonlySet<string>]> = {
  lsblk: ["AabDdfiJlMmNnOPprSstvz", "eEIoTwx",
    new Set(["--noempty", "--all", "--bytes", "--discard", "--nodeps", "--fs", "--ascii", "--json", "--list", "--merge", "--perms", "--nvme",
      "--noheadings", "--output-all", "--pairs", "--paths", "--raw", "--scsi", "--inverse", "--topology", "--virtio", "--zoned",
      "--exclude", "--dedup", "--include", "--output", "--tree", "--width", "--sort", "--help", "--version"])],
  findmnt: ["AabCcDefiJklmnPRrUuv", "dOoSTMt",
    new Set(["--all", "--ascii", "--bytes", "--nocanonicalize", "--canonicalize", "--df", "--evaluate", "--first-only", "--invert", "--json",
      "--kernel", "--list", "--mtab", "--noheadings", "--output-all", "--pairs", "--pseudo", "--shadowed", "--submounts", "--raw",
      "--real", "--tree", "--uniq", "--notruncate", "--nofsroot", "--vfs-all", "--direction", "--options", "--output", "--source",
      "--target", "--mountpoint", "--types", "--help", "--version"])],
};
const jeDiskovni = (program: string) => Object.hasOwn(ZASTAVICE_DISKOV, program);

/** Enako kot varne_zastavice_diskov v scripts/lina-kernel.py. */
function varneZastaviceDiskov(program: string, argumenti: readonly string[]): boolean {
  const [kratke, zVrednostjo, dolge] = ZASTAVICE_DISKOV[program]!;
  return argumenti.every((a) => {
    if (!a.startsWith("-")) return true;
    if (a.startsWith("--")) return dolge.has(a.split("=", 1)[0]!);
    for (const znak of a.slice(1)) {
      if (zVrednostjo.includes(znak)) return true; // preostanek je vrednost
      if (!kratke.includes(znak)) return false;
    }
    return a !== "-";
  });
}

const jeSeznam = (u: unknown): u is string[] => Array.isArray(u) && u.length > 0 && u.every((x) => typeof x === "string");

/** Ukaz samo bere: golo ime programa s seznama in brez zastavic, ki izvedejo, brišejo ali pišejo. */
export const jeBralniUkaz = (ukaz: unknown): ukaz is string[] =>
  jeSeznam(ukaz) && BRALNI.has(ukaz[0]!) && !(ukaz[0] === "find" && ukaz.some((a) => FIND_NEBRALNE.has(a))) &&
  (!jeDiskovni(ukaz[0]!) || varneZastaviceDiskov(ukaz[0]!, ukaz.slice(1)));

/** Ožji nabor za »Dovoli branje za to nalogo«; seznam poti iz datoteke (--files0-from, tudi okrajšan) bi izpisal njeno vsebino. */
export const jeMerilniUkaz = (ukaz: unknown): ukaz is string[] =>
  jeBralniUkaz(ukaz) && MERILNI.has(ukaz[0]!) && !((ukaz[0] === "du" || ukaz[0] === "find") && ukaz.some((a) => /^(?:--f|-files0)/.test(a)));

/** Vprašanja z Lininega zaslona (zaslon-telefon.server.ts): vrsta vprašanja zanke -> ime orodja, po katerem telefon izbere gumba. */
export const ORODJA_ZASLONA = { potrditev: "zaslon_potrditev", nacrt: "zaslon_nacrt", cakam: "zaslon_cakam", polovica: "zaslon_polovica" } as const;
/** Nacrt, pri katerem zanka sprejme tudi dovoljenje samo za prvi korak. */
export const ORODJE_SAMO_PRVI = "zaslon_nacrt_prvi";
/** L1b: potrditev o sliki okna; telefon, ki to ime pozna, sliko pokaze in jo sme potem dovoliti. */
export const ORODJE_SLIKA = "zaslon_slika";
export type VrstaVprasanjaZaslona = keyof typeof ORODJA_ZASLONA;
/** [stavek, kaj pomenita gumba na telefonu, ki ima samo Dovoli in Zavrni]; prazno = pomenita natanko to. */
const VPRASANJA_ZASLONA: Record<VrstaVprasanjaZaslona, Record<"sl" | "en", readonly [string, string]>> = {
  potrditev: {
    sl: ["Lina na svojem zaslonu prosi za dovoljenje za en korak.", ""],
    en: ["Lina asks for your permission for one step on her own screen.", ""],
  },
  nacrt: {
    sl: ["Lina na svojem zaslonu prosi za dovoljenje za vse naštete korake.", ""],
    en: ["Lina asks for your permission for all the listed steps on her own screen.", ""],
  },
  cakam: {
    sl: ["Lina na svojem zaslonu čaka, da nekaj naredite vi.", "Če ima telefon samo gumba Dovoli in Zavrni: Dovoli pomeni »Naredil sem, nadaljuj«, Zavrni ustavi nalogo."],
    en: ["Lina is waiting on her own screen for you to do something.", "If the phone has only the buttons Allow and Deny: Allow means \"Done, continue\", Deny stops the task."],
  },
  polovica: {
    sl: ["Lina na svojem zaslonu sprašuje, ali naj nadaljuje.", "Če ima telefon samo gumba Dovoli in Zavrni: Dovoli pomeni »Nadaljuj«, Zavrni ustavi nalogo."],
    en: ["Lina asks on her own screen whether to continue.", "If the phone has only the buttons Allow and Deny: Allow means \"Continue\", Deny stops the task."],
  },
};
export const stavekZaslona = (vrsta: VrstaVprasanjaZaslona, jezik: "sl" | "en"): readonly [string, string] => VPRASANJA_ZASLONA[vrsta][jezik];

/** Kaj vse dovoli »da« na vprašanje o iskanju po spletu; natanko to upošteva dovoljenje-iz-narocila.server.ts. */
export const OBSEG_ISKANJA = {
  sl: "Z »da« dovoliš iskanje po spletu v tej nalogi, tudi ko jo nadaljuješ ali ponoviš, in z besedami iz datotek, ki jih je Lina prebrala: največ 40 iskanj, v vsakem največ štiri take besede. Za gesla, dolge številke in povsem nove besede Lina vpraša posebej.",
  en: "\"Yes\" allows web searches in this task, also when you continue or repeat it, and with words from the files Lina has read: up to 40 searches with up to four such words each. Lina still asks separately about passwords, long numbers and entirely new words.",
} as const;
/** Izbire s seznama orodja in ključi strežnika niso besedilo poizvedbe. */
const NI_POIZVEDBA = new Set(["dejanje", "jezik", "razmerje", "kakovost", "na_zaslonu", "opozorilo_line", "sumljiva_vsebina"]);
/** Besedilo iskanja, kot piše ob vprašanju; »da« sprosti natanko te besede (dovoljenje-iz-narocila.server.ts). Nevidni znak je □, nenavaden presledek ␣, dolgo se odreže za celo besedo. */
export const prikazanoIskanje = (a: Readonly<Record<string, unknown>>): string => {
  const c = Object.keys(a).sort().filter((k) => !NI_POIZVEDBA.has(k)).flatMap((k) => a[k]).filter((x) => typeof x === "string" && x).join(" ")
    .replace(/^\s+|\s+$|\s{2,}|[^\S ]/gu, (m) => "␣".repeat(m.length)).replace(/[\p{C}\p{Default_Ignorable_Code_Point}\u2800]/gu, "□");
  return c.length > 200 ? `${c.slice(0, 200).replace(/\s\S*$/, "")} …` : c;
};

const kratko = (x: string) => { const c = x.replace(/\s+/g, " ").trim(); return c.length > 200 ? `${c.slice(0, 200)}…` : c; };

/** Ključi ukaza v JSON vnosu (Agent HUD request-text.ts, Apache-2.0). Prikaz DODA berljiv ukaz; predogled ostane cel, ker lastnik odobri tisto, kar je videl. */
const KLJUCI_UKAZA = ["command", "CommandLine", "commandLine", "cmd", "script"] as const;

/**
 * Berljiv ukaz iz predogleda za kartico potrditve. `null` = ni JSON ukaza (kartica ostane pri imenu orodja).
 * Ne nadomesti predogleda: zgostitev veze cel predogled, odrezanega lastnik ne sme dovoliti.
 */
export function ukazIzPredogleda(predogled: string): string | null {
  let v: unknown;
  try {
    v = JSON.parse(predogled) as unknown;
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  for (const k of KLJUCI_UKAZA) {
    const x = o[k];
    if (typeof x === "string") {
      const c = kratko(x);
      if (c) return c;
    }
  }
  if (jeSeznam(o.ukaz)) {
    const c = kratko(o.ukaz.join(" "));
    return c || null;
  }
  return null;
}

/** Kaj Lina želi, v enem stavku; `null` = drugo orodje ali neberljiv predogled (kartica pokaže obstoječi predogled). */
export function stavekDejanja(orodje: string, predogled: string, jezik: "sl" | "en"): string | null {
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(predogled) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const en = jezik === "en";
  const bere = (sl: string, eng: string) => (en ? `Lina only wants to read ${eng}.` : `Lina želi samo prebrati ${sl}.`);
  if (orodje === "kernel_preberi" && typeof v.pot === "string") return en ? `Lina wants to read the contents of the file ${kratko(v.pot)}.` : `Lina želi prebrati vsebino datoteke ${kratko(v.pot)}.`;
  if (orodje === "kernel_zapisi" && typeof v.pot === "string") return en ? `Lina wants to write the file ${kratko(v.pot)}.` : `Lina želi zapisati datoteko ${kratko(v.pot)}.`;
  if (orodje === "premakni_datoteke" && Array.isArray(v.premiki)) return en ? `Lina wants to move files or give them new names: ${v.premiki.length}. The whole list is below; nothing is overwritten.` : `Lina želi premakniti ali preimenovati datoteke: ${v.premiki.length}. Cel seznam je spodaj; nič ne bo prepisano.`;
  if (orodje === "kopiraj_datoteke" && Array.isArray(v.viri)) return en ? `Lina wants to copy files: ${v.viri.length}. The originals stay; nothing is overwritten.` : `Lina želi kopirati datoteke: ${v.viri.length}. Izvirniki ostanejo, nič se ne prepiše.`;
  if (orodje === "pozeni_skripto" && typeof v.pot === "string") return en ? `Lina wants to run the script ${kratko(v.pot)}. It is shown below; it has no internet and deletes nothing in your folders.` : `Lina želi pognati skripto ${kratko(v.pot)}. Vidiš jo spodaj; nima interneta in v tvojih mapah ničesar ne izbriše.`;
  if (v.na_zaslonu === OBSEG_ISKANJA.sl || v.na_zaslonu === OBSEG_ISKANJA.en) {
    const kaj = prikazanoIskanje(v);
    return `${en ? "Lina wants to search the web" : "Lina želi iskati po spletu"}${kaj ? `: ${kaj}` : ""}. ${OBSEG_ISKANJA[jezik]}`;
  }
  if (orodje !== "kernel_ukaz" || !jeSeznam(v.ukaz)) return null;
  const ukaz = v.ukaz;
  const [bralni, merilni]: boolean[] = [jeBralniUkaz(ukaz), jeMerilniUkaz(ukaz)];
  if (!bralni && jeDiskovni(ukaz[0]!)) return null; // zastavica ni na seznamu bralnih: kartica pokaže predogled
  if (!bralni) return `${en ? "Lina wants to run" : "Lina želi zagnati"}: ${kratko(ukaz.join(" "))}`;
  const poti = kratko(ukaz.slice(1).filter((a) => !a.startsWith("-") && /[/~]/.test(a)).join(", "));
  const kje = poti ? ` ${en ? "in" : "v"} ${poti}` : "";
  if (!merilni) return en ? `Lina wants to read file contents${kje}.` : `Lina želi prebrati vsebino datotek${kje}.`;
  switch (ukaz[0]) {
    case "du": return bere(`velikost map${kje}`, `the folder sizes${kje}`);
    case "ls": case "find": return bere(`seznam datotek${kje}`, `the list of files${kje}`);
    case "df": case "lsblk": case "findmnt": return bere("podatke o diskih", "disk information");
    case "stat": case "realpath": case "readlink": return bere(`podatke o datotekah${kje}`, `file details${kje}`);
    default: return bere("podatke o računalniku", "computer information");
  }
}
