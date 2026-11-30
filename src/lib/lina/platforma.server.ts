import { realpathSync } from "node:fs";
import path from "node:path";
// Eno jedro za Windows in Linux (lastnik, 21. 11. 2026): platformne razlike so na ENEM mestu, z vbrizgljivo platformo,
// da jih preizkus preveri za obe. Nova koda NE sme brati process.platform ali primerjati z "win32" drugje (glej platforma-ena.test.ts).
// Windows brez prave naprave je NEPREVERJENO: pomocniki so preizkusljivi z lazno platformo, vedenje na pravem Windows se ne trdi.

export type Platforma = NodeJS.Platform;

/**
 * Samo za preizkuse (NALOGA-106): simulirana platforma za kodo, ki platforme ne sprejme kot parameter (javni vstop, npr. zapis
 * orkestratorja). Produkcija je nikoli ne nastavi; null = dejanska platforma procesa.
 */
export const simulacijaPlatforme: { platforma: Platforma | null } = { platforma: null };

export function platformaZdaj(): Platforma {
  return simulacijaPlatforme.platforma ?? process.platform;
}

/** Linux (npr. branje GPU iz sysfs); edino mesto za to vejitev (platforma-ena.test.ts). */
export function jeLinux(platforma: Platforma = platformaZdaj()): boolean {
  return platforma === "linux";
}

export function jeWindows(platforma: Platforma = platformaZdaj()): boolean {
  return platforma === "win32";
}

/** Linux na amd64: edina platforma, za katero obstaja paket lina-lupina_<razlicica>_amd64.deb (posodobitev.server.ts). */
export function jeLinuxAmd64(platforma: Platforma = platformaZdaj(), arh: string = process.arch): boolean {
  return platforma === "linux" && arh === "x64";
}

/** Zagon ob prijavi prek uporabniskega vnosa XDG (~/.config/autostart): samo Linux (samodejni-zagon.server.ts). */
export function imaXdgSamodejniZagon(platforma: Platforma = platformaZdaj()): boolean {
  return platforma === "linux";
}

/** Slovenski govorni modul (RSDO) se namesti z orodjem za Linux Mint (cli-anything-linuxmint): samo Linux; drugje se ne ponudi. */
export function imaSlovenskiModul(platforma: Platforma = platformaZdaj()): boolean {
  return platforma === "linux";
}

/** POSIX dovoljenja (chmod, uid, mode) imajo pomen samo zunaj Windows; tam jih ne uporabljaj kot varnostno mejo. */
export function imaPosixDovoljenja(platforma: Platforma = platformaZdaj()): boolean {
  return !jeWindows(platforma);
}

/** Koncnica izvedljive datoteke: ".exe" na Windows, sicer prazno. */
export function koncnicaIzvedljive(platforma: Platforma = platformaZdaj()): string {
  return jeWindows(platforma) ? ".exe" : "";
}

/**
 * Peskovnik za agente z omejenimi mapami (najdba A4): samo Linux z bubblewrap. Drugje (Windows, macOS) null - tak agent tam ni na voljo,
 * nikoli brez peskovnika.
 */
export function programPeskovnika(najdi: (ime: string) => string | null, platforma: Platforma = platformaZdaj()): string | null {
  return platforma === "linux" ? najdi("bwrap") : null;
}

/** Terminali za zagon Claude Code (claude-naloge.server.ts), po vrsti; predpona je zastavica pred ukazom in njegovimi argumenti. */
const TERMINALI: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["x-terminal-emulator", ["-e"]],
  // N5: --wait (gnome-terminal >= 3.28) in --disable-server: terminal ne preda okna strezniku in se ne konca takoj, PID ostane znan
  ["gnome-terminal", ["--wait", "--"]],
  ["konsole", ["-e"]],
  ["xfce4-terminal", ["--disable-server", "-x"]],
  ["xterm", ["-e"]],
];

export type UkazTerminala = { program: string; predpona: readonly string[] } | { razlog: "ni-na-voljo" | "ni-terminala" };

/**
 * Terminal za zagon programa v novem oknu. Na Windows zagon iz Line NI NA VOLJO (ni preverjeno na pravi napravi; jasno sporocilo
 * namesto ugibanja). `najdi` vrne polno pot programa na PATH ali null (vbrizgljivo, da preizkus ne zazene nicesar).
 */
export function ukazTerminala(
  najdi: (ime: string) => string | null,
  platforma: Platforma = platformaZdaj(),
  razresi: (pot: string) => string = razresiPot,
): UkazTerminala {
  if (jeWindows(platforma)) return { razlog: "ni-na-voljo" };
  for (const [ime, predpona] of TERMINALI) {
    const program = najdi(ime);
    if (!program) continue;
    if (ime !== "x-terminal-emulator") return { program, predpona };
    // x-terminal-emulator je alternativa (N7, drugi pregled 0.2.10): pomen -e ni enoten (terminator, lxterminal, qterminal vzamejo en niz).
    // Uporabi se samo, ce kaze na terminal, ki -e razume kot argv; sicer naslednji terminal s seznama.
    const pravi = PRAVI_E.get(razresi(program).split(/[\\/]/).pop() ?? "");
    if (pravi) return { program, predpona: pravi };
  }
  return { razlog: "ni-terminala" };
}

/** Terminali, kamor sme kazati x-terminal-emulator, in njihova predpona za ukaz z argumenti. */
const PRAVI_E: ReadonlyMap<string, readonly string[]> = new Map([
  ["xterm", ["-e"]],
  ["uxterm", ["-e"]],
  ["konsole", ["-e"]],
  ["xfce4-terminal", ["--disable-server", "-x"]],
  ["xfce4-terminal.wrapper", ["--disable-server", "-x"]],
]);

function razresiPot(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

/**
 * Naloga 83: zagon programa brez lupine. Paketne skripte Windows (.cmd/.bat, npr. gcloud.cmd) Node od 20.12.2 brez lupine zavrne
 * (spawn EINVAL, CVE-2024-27980), zato jih zazene cmd.exe z absolutno potjo, kot Node pri shell: true (/d /s /c "..." dobesedno),
 * z /v:off (zakasnjena razsiritev !...! iz registra ne sme pojesti dela poti).
 * Vsak del je v narekovajih; znaki, ki jih cmd tudi v narekovajih tolmaci (%, "), in prelomi vrstic so zavrnjeni (izjema).
 * Drugod (in za .exe) nespremenjeno. Na pravem Windows NEPREVERJENO (samo preizkus s simulirano platformo).
 */
export type UkazZagona = { ukaz: string; args: string[]; windowsVerbatimArguments?: true };
export function ukazZagona(program: string, args: readonly string[], platforma: Platforma = platformaZdaj(), okolje: NodeJS.ProcessEnv = process.env): UkazZagona {
  if (!jeWindows(platforma) || !/\.(cmd|bat)$/i.test(program)) return { ukaz: program, args: [...args] };
  const deli = [program, ...args];
  if (deli.some((d) => /["%\r\n\0]/.test(d))) throw new Error("Pot ali argument skripte vsebuje znak, ki ga cmd.exe ne sprejme varno.");
  const cmd = path.win32.join(okolje.SystemRoot || okolje.SYSTEMROOT || "C:\\Windows", "System32", "cmd.exe");
  return { ukaz: cmd, args: ["/d", "/v:off", "/s", "/c", `"${deli.map((d) => `"${d}"`).join(" ")}"`], windowsVerbatimArguments: true };
}

/**
 * Naloga 88 (preverjeno na pravem Windows 29. 11. 2026): prisilna ustavitev CELEGA drevesa procesov. Na Windows process.kill(-pid) ne
 * deluje, otrok.kill() pa ustavi samo neposrednega otroka (cmd.exe agenta .cmd) - potomec ostane ziv in drzi cevi odprte. Windows:
 * taskkill /T /F z absolutno potjo; drugod null = SIGKILL skupini procesov (otrok zagnan z detached).
 */
export function ukazUstavitveDrevesa(pid: number, platforma: Platforma = platformaZdaj(), okolje: NodeJS.ProcessEnv = process.env): { ukaz: string; args: string[] } | null {
  if (!jeWindows(platforma)) return null;
  return { ukaz: path.win32.join(okolje.SystemRoot || okolje.SYSTEMROOT || "C:\\Windows", "System32", "taskkill.exe"), args: ["/pid", String(pid), "/T", "/F"] };
}

/** Prazna naprava za datoteke v nastavitvah gita (prazen globalni config, atributi): "NUL" na Windows, sicer /dev/null. */
export function praznaNaprava(platforma: Platforma = platformaZdaj()): string {
  return jeWindows(platforma) ? "NUL" : "/dev/null";
}

/**
 * Mapa kljuk gita brez kljuk. Linux: /dev/null (ni mapa, pisati ne more nihce). Windows: »/dev/null« bi bila mapa \dev\null na disku C:
 * (vanjo lahko pise vsak uporabnik), relativni »NUL« pa mapa v delovnem drevesu (slepi pregled 83 #2) - zato absolutna pot v Linini
 * mapi podatkov, ki je Lina nikoli ne ustvari.
 */
export function mapaBrezKljukGita(podatki: string, platforma: Platforma = platformaZdaj()): string {
  return jeWindows(platforma) ? path.win32.join(podatki, "git-brez-kljuk") : "/dev/null";
}

/**
 * Spremenljivke, brez katerih programi na Windows ne delujejo (SystemRoot: omrezje in kripto; Path s tem zapisom; TEMP; profil).
 * Seznam dovoljenih okolja (git, gh) jih doda samo na Windows; na Linuxu je izid nespremenjen. Kljuci na Windows niso obcutljivi na velikost.
 */
const SISTEMSKO_WINDOWS = /^(PATH|SYSTEMROOT|WINDIR|SYSTEMDRIVE|COMSPEC|PATHEXT|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|TEMP|TMP|USERNAME)$/i;
export function sistemskoOkoljeWindows(okolje: NodeJS.ProcessEnv, platforma: Platforma = platformaZdaj()): NodeJS.ProcessEnv {
  if (!jeWindows(platforma)) return {};
  return Object.fromEntries(Object.entries(okolje).filter(([k, v]) => typeof v === "string" && SISTEMSKO_WINDOWS.test(k)));
}

/** Kljuc tabele arhivov, npr. "linux-x64" ali "win32-x64" (tabele so podatki, ne vejitve po platformi). */
export function kljucPlatforme(platforma: Platforma = platformaZdaj(), arh: string = process.arch): string {
  return `${platforma}-${arh}`;
}

/**
 * NALOGA-97 (izmerjeno na pravem Windows, dnevniki/n97/sonda-rename*): rename cez datoteko, ki jo nekdo ravno bere (drug proces ALI isti
 * proces z odprtim rocajem), vrne EPERM - v sondi 3973 od 5610 zapisov; EACCES/EBUSY ob protivirusnem pregledu. Prehodno: ponovi.
 * Na Linuxu rename cez odprto datoteko uspe, zato se tam nic ne ponavlja (napaka ostane napaka).
 */
export function jePrehodnaNapakaZamenjave(koda: string | undefined, platforma: Platforma = platformaZdaj()): boolean {
  return jeWindows(platforma) && (koda === "EPERM" || koda === "EACCES" || koda === "EBUSY");
}

/**
 * NALOGA-97: ustvarjanje datoteke z O_EXCL (»wx«, kljucavnica) na Windows vrne EPERM, ko je datoteka z istim imenom pravkar izbrisana v
 * drugem procesu in brisanje caka na zaprtje rocaja (sonda N2: otrok je padel z EPERM na avtonomija.lock). To je »zasedeno«, kot EEXIST.
 */
export function jeZasedenoUstvarjanje(koda: string | undefined, platforma: Platforma = platformaZdaj()): boolean {
  return koda === "EEXIST" || (jeWindows(platforma) && koda === "EPERM");
}
