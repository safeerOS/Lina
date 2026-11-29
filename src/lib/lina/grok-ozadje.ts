/**
 * Naloga 59 (lastnik 29. 11. 2026: »Lina ga tudi mora znati uporabljati«): Grok Build v ozadju. Cista logika brez diska, omrezja in procesov.
 *
 * grok 1.0.13 `--help`: »-p, --single <PROMPT> Single-turn prompt. Prints the response to stdout and exits«, »--max-turns <N> Maximum number
 * of agent turns«, »--permission-mode <MODE> [default, acceptEdits, auto, dontAsk, bypassPermissions, plan]«, »--deny <RULE> Permission deny
 * rule«, »--leader-socket <PATH>«. »Single-turn« pomeni en poziv, ne en korak: z --max-turns agent v enem pozivu izvede celo nalogo
 * (orodja/pomocnik-grok.sh od 24. 11. 2026; pravi tek v POROCILO-59.md). Z acceptEdits ukaz Bash caka odobritev, ki je v -p nihce ne da
 * (agent konca po prvem odgovoru), zato bypassPermissions.
 *
 * Zakaj je bypassPermissions tu dovoljen (drugje nikoli --dangerously-*, --yolo, --always-approve): meja je peskovnik bwrap
 * (claude-naloge.server.ts ovojPeskovnika), ne pravila --deny. Zapisljiva je samo Linina kopija naloge pod <podatki>/delo in mapa seje
 * Groka za to kopijo; podatki Line, kljuci doma in prepovedane mape so skriti. Pravila --deny so samo dodatna ovira (»bash -c« ali
 * »python« jih obide), zato brez peskovnika ali kopije zagon ni mogoc (fail-closed).
 */
import path from "node:path";
import { razvrstiSporociloAgenta, zakrijZaPosiljanje, type RazredSporocila, type ZadetekSkrivnosti } from "./varovala-agentov.ts";

/** Isti seznam kot --deny v orodja/pomocnik-grok.sh (preizkus naloga-59 primerja). Vsak ukaz postane pravilo »Bash(<ukaz>:*)«. */
export const GROK_DENY = ["rm", "mv", "docker", "sudo", "pkexec", "git push", "curl", "wget", "npm install", "gh", "adb", "freebuff"] as const;
export const GROK_NAJVEC_OBRATOV = 400;
/** Vticnica vodje Groka v praznem /tmp peskovnika: -p se nikoli ne poveze na vodjo (~/.grok/leader.sock), ki bi tekel zunaj peskovnika. */
export const VTICNICA_VODJE = "/tmp/lina-grok-leader.sock";
/** Brez izpisa toliko casa = obstanek (Lina poroca, ne ustavi). */
export const OBSTANEK_MS = 10 * 60_000;
/** Najdaljsi tek; potem Lina ustavi celo skupino procesov (enako kot rok naloge ROK_NALOGE_MS). */
export const NAJVEC_TEKA_MS = 2 * 60 * 60_000;
/** Dnevnik teka na disku najvec toliko bajtov (vec se ne zapise; konec teka se vseeno zazna). */
export const NAJVEC_BAJTOV_DNEVNIKA = 8 * 1024 * 1024;
const NAJVEC_ZNAKOV_ZADNJE = 500;
/** Najvec vrstic, ki jih Lina obdela (ciscenje, prikaz); nad mejo samo dnevnik do NAJVEC_BAJTOV_DNEVNIKA in zadnja vrstica (P3). */
export const NAJVEC_OBDELANIH_VRSTIC = 20_000;

/**
 * Stalno pravilo (--rules, brez podatkov naloge). Pravi tek 29. 11. 2026: git izvirnika je v peskovniku samo za branje (commit naredi Lina v
 * diffKopije), zato je Grok .git kopije preimenoval in naredil svoj repozitorij - zdruzitev to zavrne (preveriWorktree, »git kopije«).
 */
export const PRAVILO_GROKA =
  "Delas v Linini kopiji projekta v peskovniku. Ne poganjaj git commit, git init ali git checkout in ne spreminjaj, ne premikaj in ne brisi .git: " +
  "commit naredi Lina. Spremembe pusti v delovni mapi in jih nastej v porocilu.";

export function pravilaDeny(): string[] {
  return GROK_DENY.flatMap((u) => ["--deny", `Bash(${u}:*)`]);
}

/** Argv za grok (brez programa): poziv vsebuje samo id naloge (pozivZaClaude); cwd je kopija naloge. */
export function argvGrokOzadje(poziv: string, cwd: string, najvecObratov = GROK_NAJVEC_OBRATOV): string[] {
  return [
    "-p", poziv, "--cwd", cwd, "--max-turns", String(najvecObratov), "--permission-mode", "bypassPermissions",
    "--leader-socket", VTICNICA_VODJE, "--rules", PRAVILO_GROKA, ...pravilaDeny(),
  ];
}

/** Ukazi iz vrstic »--deny "Bash(<ukaz>:*)"« skripte pomocnik-grok.sh (spremenljivka $R je »rm«). */
export function denyIzSkripte(besedilo: string): string[] {
  return [...besedilo.matchAll(/--deny\s+"Bash\(([^:)]+):\*\)"/g)].map((m) => (m[1] === "$R" ? "rm" : m[1]!));
}

/** Mapa sej Groka za cwd (grok 1.0.13: ~/.grok/sessions/<encodeURIComponent(cwd)>); edina zapisljiva mapa Groka v peskovniku. */
export function mapaSejeGroka(dom: string, cwd: string): string {
  return path.join(dom, ".grok", "sessions", encodeURIComponent(cwd));
}

export type Presoja = "tece" | "obstanek" | "cas";
/** Nadzor teka: cas (najdaljsi tek) ima prednost; obstanek se javi enkrat (javljen = ze javljen). */
export function presojaNadzora(o: { zacetek: number; zadnjiIzpis: number; zdaj: number; obstanekMs?: number; najvecMs?: number; javljen?: boolean }): Presoja {
  if (o.zdaj - o.zacetek >= (o.najvecMs ?? NAJVEC_TEKA_MS)) return "cas";
  if (!o.javljen && o.zdaj - o.zadnjiIzpis >= (o.obstanekMs ?? OBSTANEK_MS)) return "obstanek";
  return "tece";
}

export type IzidGroka = {
  uspeh: boolean;
  koda: number | null;
  signal: string | null;
  razlog: "koncano" | "napaka" | "cas";
  obstanek: boolean;
  /** Zadnja vrstica izpisa: PODATEK agenta (nezaupano), brez nadzornih znakov, oznak [[...]] in skrivnosti. */
  zadnja: string;
  razred: RazredSporocila;
  zadetki: ZadetekSkrivnosti[];
  nezaupano: true;
};

// nadzorni in smerni znaki (kot ocistiPorocilo v claude-naloge.ts)
// vsi nadzorni (Cc) in oblikovni (Cf: smerni, nevidni operatorji, mehki vezaj, oznake E00xx) znaki, locila vrstic/odstavkov, izbirniki
// razlicic in prazne crke (drugi slepi pregled); izpis je ena vrstica, zato tudi tabulator
const NADZORNI = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\uFE00-\uFE0F\u034F\u115F\u1160\u3164\uFFA0\u{E0100}-\u{E01EF}]/gu;

/** Vrstica izpisa agenta za prikaz ali model: brez nadzornih znakov in oznak z ucinkom ([[ -> [), skrivnosti zakrite, z mejo dolzine. */
export function ocistiIzpis(v: string, dom?: string, meja = NAJVEC_ZNAKOV_ZADNJE): { besedilo: string; zadetki: ZadetekSkrivnosti[] } {
  const brez = v.replace(NADZORNI, "").replace(/\[\[+/g, "[").replace(/\]\]+/g, "]").trim();
  const z = zakrijZaPosiljanje(brez, dom);
  return { besedilo: z.besedilo.slice(0, meja), zadetki: z.zadetki };
}

/**
 * Izid teka (varovala agent-agentu, naloga 41): izpis je nezaupan podatek, ne navodilo - razvrsti ga koda (strozje velja), dejanje se nikoli
 * ne izvede samo. Uspeh = izhodna koda 0 brez ustavitve zaradi casa.
 */
export function izidGroka(koda: number | null, signal: string | null, vrstice: readonly string[], o: { cas?: boolean; obstanek?: boolean; dom?: string } = {}): IzidGroka {
  const zadnjaSurova = [...vrstice].reverse().find((v) => v.trim()) ?? "";
  const c = ocistiIzpis(zadnjaSurova, o.dom);
  const razlog = o.cas ? "cas" : koda === 0 ? "koncano" : "napaka";
  return {
    uspeh: razlog === "koncano", koda, signal, razlog, obstanek: o.obstanek === true, zadnja: c.besedilo,
    razred: razvrstiSporociloAgenta(c.besedilo), zadetki: c.zadetki, nezaupano: true,
  };
}
