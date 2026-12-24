/**
 * Merilo 20: peskovnik enega teka. Lina v njem vidi izmisljen dom, sistem in svojo kodo samo za branje; pise lahko samo v mapo teka. Merila
 * (presoj in pravih odgovorov) ne vidi: v drevesu je prekrito, kopijo prebere tek.mts in jo pri pravem modelu izbrise, preden Lina zacne.
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import type { Tek } from "./presoja.ts";

/** Kaj odgovarja namesto modela: skriptiran potek naloge ali most do pravega modela (ta imena naloge ne izve). */
export type Model = { vrsta: "lazni"; naloga: string; pokvari: string } | { vrsta: "most" };

const SKRITO = ["/home", "/root", "/mnt", "/media", "/tmp", "/run", "/opt/antigravity"]; // namizni program razvijalca: Lina ga ob iskanju »agy« zažene z --version in se sesuje
const node = realpathSync(process.execPath), skritNode = SKRITO.some((m) => node.startsWith(`${m}/`));
/** Node, kot ga vidi peskovnik: iz skrite mape (~/.nvm ...) dobi pot brez lastnikovega imena. */
export const NODE = skritNode ? "/mnt/node/bin/node" : node;

const { uid, gid, username } = userInfo();
/** Datoteke, ki povejo ime lastnika ali racunalnika: v peskovniku so izmisljene ali prazne. */
const ETC: Record<string, string> = {
  passwd: `root:x:0:0:root:/root:/bin/sh\nlastnik:x:${uid}:${gid}:Lastnik:/home/lastnik:/bin/bash\n`, group: `root:x:0:\nlastnik:x:${gid}:\n`,
  hostname: "racunalnik\n", hosts: "127.0.0.1 localhost racunalnik\n::1 localhost\n", "passwd-": "", "group-": "", subuid: "", "subuid-": "", subgid: "", "subgid-": "", fstab: "",
};
const IMENA = ([[hostname(), "racunalnik"], [username, "lastnik"]] as const).filter(([ime]) => ime && ime !== "root")
  .map(([ime, namesto]) => [new RegExp(`(?<![\\p{L}\\p{N}])${ime.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "gu"), namesto] as const);
/**
 * Lastnikovo ime in ime racunalnika lahko v peskovniku se vedno izpisejo priklopi (/media/<ime>) in sistemski zapisi; zato ne gresta ne
 * modelu (most.ts) ne v izid. Izmisljeni podatki nalog imen z malo zacetnico nimajo.
 */
export const brezImena = (b: string): string => IMENA.reduce((s, [ime, namesto]) => s.replace(ime, namesto), b);

/** Nova mapa teka: dom, podatki Line, kopija merila in program »claude«, ki ga najde Lina. */
export function pripraviMapo(koren: string, nadMapo: string, model: Model): string {
  const mapa = realpathSync(mkdtempSync(path.join(nadMapo, "m20-")));
  for (const m of ["d", "t", "h/.local/bin", "etc"]) mkdirSync(path.join(mapa, m), { recursive: true });
  cpSync(path.join(koren, "merilo-20"), path.join(mapa, "merilo"), { recursive: true });
  for (const [ime, vsebina] of Object.entries(ETC)) writeFileSync(path.join(mapa, "etc", ime), vsebina);
  writeFileSync(path.join(mapa, "model.json"), JSON.stringify(model));
  writeFileSync(path.join(mapa, "h/.local/bin/claude"), `#!/bin/sh\nexec '${NODE}' --no-warnings --experimental-strip-types /mnt/lina/merilo-20/claude.mts "$@"\n`, { mode: 0o755 });
  return mapa;
}

/**
 * Izid teka velja samo, ce se je tek.mts koncal s kodo 0 (sicer je lahko napol ali tuj). Mapo je pisal peskovnik: povezava bi v izid
 * prinesla lastnikovo datoteko (npr. prijavo), zato ni izid.
 */
export function preberiIzid(mapa: string, koda: number | null): Tek | null {
  const pot = path.join(mapa, "izid.json");
  try { return koda === 0 && lstatSync(pot).isFile() ? (JSON.parse(brezImena(readFileSync(pot, "utf8"))) as Tek) : null; } catch { return null; }
}

/** Zazene `ukaz` v peskovniku mape `mapa`. Argumenti gredo po cevi: v ukazni vrstici bi »ps« v peskovniku pokazal poti lastnikovega racunalnika. */
export function zazeniVPeskovniku(bwrap: string, koren: string, mapa: string, ukaz: string[]) {
  const p = spawn("nice", ["-n", "19", bwrap, "--args", "3", ...ukaz], { stdio: ["ignore", "pipe", "pipe", "pipe"], env: { PATH: "/usr/bin:/bin" } });
  (p.stdio[3] as Writable).on("error", () => undefined).end(vezave(koren, mapa).map((a) => `${a}\0`).join(""));
  return { proces: p, izpis: [p.stdout, p.stderr] as Readable[] };
}

function vezave(koren: string, mapa: string): string[] {
  const vez = (od: string, kam: string) => (existsSync(od) ? ["--ro-bind", od, kam] : []);
  const okolje = { HOME: "/home/lastnik", USER: "lastnik", LOGNAME: "lastnik", LANG: "sl_SI.UTF-8", TZ: "Europe/Ljubljana", TMPDIR: "/tmp/m/t", LINA_DATA: "/tmp/m/d",
    PORT: "3017", // vrata Lininega streznika, ki jih programom na svojem zaslonu zapre; brez njih programa ne zazene (streznika v merilu ni)
    PATH: `/home/lastnik/.local/bin:${path.dirname(NODE)}:/usr/local/bin:/usr/bin:/bin` };
  // iz drevesa vse razen .git in skritih map (podatki razvijalca), merila in node_modules (lahko je povezava drugam)
  const vnosi = readdirSync(koren).filter((x) => !x.startsWith(".") && x !== "node_modules" && x !== "merilo-20");
  const merilo = ["scripts/merilo-20.mts", ...readdirSync(path.join(koren, "src/lib/lina")).filter((x) => x.startsWith("merilo-20")).map((x) => `src/lib/lina/${x}`)];
  return [
    "--die-with-parent", "--new-session", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--unshare-net", "--hostname", "racunalnik",
    "--ro-bind", "/", "/", "--ro-bind-try", "/sys/kernel/security", "/sys/kernel/security", // dbus-daemon Lininega zaslona brez njega zavrne povezave (AppArmor)
    "--dev", "/dev", "--proc", "/proc", ...SKRITO.flatMap((m) => (existsSync(m) ? ["--tmpfs", m] : [])),
    ...Object.keys(ETC).flatMap((x) => (existsSync(`/etc/${x}`) ? vez(path.join(mapa, "etc", x), `/etc/${x}`) : [])),
    "--bind", mapa, "/tmp/m", "--bind", path.join(mapa, "h"), "/home/lastnik",
    ...vnosi.flatMap((x) => vez(path.join(koren, x), `/mnt/lina/${x}`)), ...vez(path.join(koren, "node_modules"), "/mnt/lina/node_modules"),
    ...merilo.flatMap((x) => (existsSync(path.join(koren, x)) ? vez(path.join(mapa, "etc/fstab"), `/mnt/lina/${x}`) : [])), // prazna datoteka
    "--bind", path.join(mapa, "merilo"), "/mnt/lina/merilo-20",
    ...(skritNode ? vez(path.dirname(path.dirname(node)), "/mnt/node") : []),
    "--clearenv", ...Object.entries(okolje).flatMap(([k, x]) => ["--setenv", k, x]),
    "--chdir", "/mnt/lina",
  ];
}
