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
 * »python« jih obide), zato brez peskovnika ali kopije zagon ni mogoc (fail-closed). Naloga 70: omrezje samo do GROK_GOSTITELJI prek
 * Lininega posrednika (brez TCP loopbacka gostitelja in Lininega streznika). Ostane: kar je berljivo pod --ro-bind / (iz ~/.grok samo
 * GROK_DOVOLJENO, tudi prijavni zeton - naloga 97d/7, Grok brez njega ne dela), lahko gre
 * na streznike xAI; vticnice Unix gostitelja, vezane PO zagonu peskovnika (ob zagonu so prekrite: naloga 81, maskeVticnic v
 * claude-naloge.server.ts); namestitev paketov (npm, pip) v peskovniku ne deluje.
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

/**
 * Naloga 70 (Grokov slepi pregled #1): Grok v ozadju tece BREZ omrezja gostitelja (bwrap --unshare-net, tudi ce pasta obstaja - pasta da
 * ves splet). Edina pot ven je Linin posrednik CONNECT na vticnici Unix (grok-ozadje.server.ts zazeniPosrednikGroka), ki pusti samo
 * GROK_GOSTITELJI na vratih 443. Grok (reqwest) vticnice Unix kot posrednika ne zna (izmerjeno 29. 11. 2026: 60 s brez povezave), zato v
 * peskovniku tece KODA_POSREDOVALNIKA (Linin node -e): 127.0.0.1:VRATA_POSREDNIKA -> vticnica, nato grok s HTTPS_PROXY.
 * Gostitelji izmerjeni s pravim tekom grok 1.0.13 -p (n70-poskus/posrednik.log): api.x.ai, cli-chat-proxy.grok.com, grok.com; zavrnjena sta
 * bila api.mixpanel.com (telemetrija) in registry.npmjs.org, tek je kljub temu uspel (koda 0).
 * shortcut: osvezitev prijave (auth.x.ai) ni izmerjena; ce bo potrebna, Grok javi napako prijave (fail-closed), dodaj gostitelja z meritvijo.
 */
export const GROK_GOSTITELJI = ["api.x.ai", "cli-chat-proxy.grok.com", "grok.com"] as const;
/** Mapa vticnice v peskovniku (prazen tmpfs /tmp peskovnika) in vrata posredovalnika na loopbacku lastnega imenskega prostora omrezja. */
export const MAPA_OMREZJA_V_PESKOVNIKU = "/tmp/lina-omrezje";
export const VTICNICA_POSREDNIKA = "p.sock";
export const VRATA_POSREDNIKA = 18443;
export const NAJVEC_BAJTOV_GLAVE = 8192;

/** Prva vrstica zahteve posredniku: samo »CONNECT <gostitelj s seznama>:443 HTTP/1.x«; IP, druga vrata in druge metode = null. */
export function ciljPosrednika(glava: string): { gostitelj: string; vrata: 443 } | null {
  const m = /^CONNECT ([A-Za-z0-9.-]{1,253}):(\d{1,5}) HTTP\/1\.[01]\r?$/.exec(glava.split("\n")[0] ?? "");
  if (!m || m[2] !== "443") return null;
  const g = m[1]!.toLowerCase();
  return (GROK_GOSTITELJI as readonly string[]).includes(g) ? { gostitelj: g, vrata: 443 } : null;
}

/** Osvezitev prijave prek posrednika ne gre: agent ima prijavo samo za branje in bi nov zeton, ki starega razveljavi, izgubil. */
const PRIJAVNI_STREZNIK = /^(?:auth|oauth2?|login|accounts|sso|id)\./;
/** OpenCode zna vec deset ponudnikov, zato seznama gostiteljev ni: javno ime na vratih 443 (zasebne naslove zavrne poveziJavno). */
export function ciljJavni(glava: string): { gostitelj: string; vrata: 443 } | null {
  const m = /^CONNECT ((?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z][A-Za-z0-9-]{1,62}):443 HTTP\/1\.[01]\r?$/.exec(glava.split("\n")[0] ?? "");
  const g = m?.[1]!.toLowerCase();
  return g && !PRIJAVNI_STREZNIK.test(g) ? { gostitelj: g, vrata: 443 } : null;
}

/**
 * Posredovalnik v peskovniku (node -e; argv: <vticnica> <program> <argumenti...>). Ne odloca nicesar: vse povezave gredo na vticnico, kjer
 * seznam preveri Lina zunaj peskovnika. Koda izhoda = koda Groka (signal -> 128 + st.); SIGTERM/SIGINT/SIGHUP gre otroku.
 */
export const KODA_POSREDOVALNIKA = `
const net = require("node:net"); const { spawn } = require("node:child_process"); const os = require("node:os");
const [vticnica, program, ...args] = process.argv.slice(1);
const s = net.createServer((c) => { const u = net.connect(vticnica); c.pipe(u); u.pipe(c); u.on("error", () => c.destroy()); c.on("error", () => u.destroy()); });
s.on("error", (e) => { console.error("Lina: posredovalnik omrezja ni zagnan: " + e.code); process.exit(126); });
s.listen(${VRATA_POSREDNIKA}, "127.0.0.1", () => {
  const p = "http://127.0.0.1:${VRATA_POSREDNIKA}";
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: undefined, HTTPS_PROXY: p, HTTP_PROXY: p, ALL_PROXY: p, https_proxy: p, http_proxy: p, all_proxy: p, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };
  const o = spawn(program, args, { stdio: "inherit", env });
  for (const g of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(g, () => o.kill(g));
  o.on("error", () => process.exit(127));
  o.on("exit", (k, g) => process.exit(k ?? 128 + (os.constants.signals[g] ?? 1)));
});
`;

/** Ukaz za »--« peskovnika: node posredovalnik, nato grok z argv. */
export function ukazZPosredovalnikom(node: string, program: string, argv: readonly string[]): string[] {
  return [node, "-e", KODA_POSREDOVALNIKA, "--", `${MAPA_OMREZJA_V_PESKOVNIKU}/${VTICNICA_POSREDNIKA}`, program, ...argv];
}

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

/**
 * Naloga 97d/7: kar Grok v ozadju vidi iz ~/.grok (ostalo je prazen tmpfs; mapa programa se doda iz realpath programa). Meritev
 * 30. 11. 2026 (grok 1.0.13 -p v bwrap --unshare-net, brez klica xAI, dnevnik n97d-dnevniki/meritev-grok): brez auth.json takoj »Not signed
 * in« - zeton MORA biti v peskovniku (XAI_API_KEY bi bil agentu enako viden); s tem seznamom tek pride do omrezja kot pred spremembo.
 * Skrito: agent_id, worktrees.db (poti drugih projektov), grove, active_sessions.json, seje drugih map, dnevniki.
 * shortcut: tek z odgovorom modela ni izmerjen (Grok do 6. 12. brez nalog); pred zdruzitvijo en pravi tek, manjkajoco datoteko dodaj z meritvijo.
 */
export const GROK_DOVOLJENO = ["auth.json", "config.toml", ".metadata_version", "models_cache.json", "bin", "bundled", "vendor"] as const;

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

/** Ukazi terminala (barve): brez tega bi za izbrisanim znakom ESC ostal »[31m«. */
const BARVE = /\u001b\[[0-9;?]*[A-Za-z]/g;
/** Vrstica izpisa agenta za prikaz ali model: brez nadzornih znakov in oznak z ucinkom ([[ -> [), skrivnosti zakrite, z mejo dolzine. */
export function ocistiIzpis(v: string, dom?: string, meja = NAJVEC_ZNAKOV_ZADNJE): { besedilo: string; zadetki: ZadetekSkrivnosti[] } {
  const brez = v.replace(BARVE, "").replace(NADZORNI, "").replace(/\[\[+/g, "[").replace(/\]\]+/g, "]").trim();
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
