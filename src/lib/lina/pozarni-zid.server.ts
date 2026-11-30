import { execFile } from "node:child_process";
import path from "node:path";
import { jeWindows, type Platforma, platformaZdaj } from "./platforma.server.ts";

/**
 * NALOGA-115: vhodno pravilo pozarnega zidu Windows za Lino (izmerjeno v NALOGA-112: zid je vklopljen, privzeto vhodno Block, zato drug
 * racunalnik in telefon Windows ne dosezeta). Pravilo je OZKO: samo Linin program (pot izvrsljive datoteke procesa streznika), samo
 * profil Private, samo oddaljeni naslovi LocalSubnet, samo TCP na vratih asistentke. Nikoli Public ali Any. Namestitev NSIS tece brez
 * skrbniskih pravic, zato pravilo doda lastnik z gumbom (UAC); odstranitev Line ga izbrise (lupina/build/installer.nsh).
 * Vzorec: Safeer windows/install.ps1 (New-NetFirewallRule, Get-NetFirewallRule po imenu) in uninstall.ps1 - tam je bil profil Any, tu ne.
 * Na Linuxu nic ne zazene (»ni-windows«).
 */

/** Isti niz za -Name in -DisplayName: `netsh advfirewall firewall show rule name=...` isce po prikaznem imenu. Samo ASCII (NSIS, netsh). */
export const IME_PRAVILA = "Lina-domace-omrezje";

export type StanjeZidu =
  | "ni-windows"
  | "dovoljeno"
  | "manjka"
  | "blokirano"
  | "blokirano-rocno"
  | "javno-omrezje"
  | "zid-izklopljen"
  | "neznano";

export type Izvajalec = (ukaz: string, args: string[], rokMs: number) => Promise<{ koda: number; izhod: string }>;

const ROK_BRANJA_MS = 15_000;
// lastnik mora potrditi okno UAC; dlje ne cakamo (stanje se po tem znova prebere)
const ROK_DODAJANJA_MS = 120_000;

/** Absolutna pot do Windows PowerShell 5.1 (nikoli iskanje po PATH: povisan zagon). */
export function potPowershell(okolje: NodeJS.ProcessEnv = process.env): string {
  return path.win32.join(okolje.SystemRoot || okolje.SYSTEMROOT || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

/** Niz PowerShell v enojnih narekovajih. PowerShell steje kot enojni narekovaj tudi ‘ ’ ‚ ‛ - vse podvoji. */
function psNiz(s: string): string {
  return `'${s.replace(/['\u2018\u2019\u201A\u201B]/g, (z) => z + z)}'`;
}

/** Preverba vhoda pred skripto (vrednosti pridejo iz stanja streznika, a povisan zagon ne sme sprejeti nicesar cudnega). */
export function preveriVhodPravila(program: string, vrata: number): void {
  if (!Number.isInteger(vrata) || vrata < 1024 || vrata > 65535) throw new Error("Neveljavna vrata za pravilo pozarnega zidu.");
  if (!/^[A-Za-z]:\\[^\0\r\n"`$]+\.exe$/i.test(program) || program.length > 260) throw new Error("Neveljavna pot programa za pravilo pozarnega zidu.");
}

/** Skripta (tece povisano): odstrani staro pravilo z istim imenom, doda ozko pravilo; blokado ZA TA PROGRAM odstrani (gumb = lastnikova volja). */
export function skriptaDodajPravilo(program: string, vrata: number): string {
  preveriVhodPravila(program, vrata);
  const p = psNiz(program);
  return [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    `Get-NetFirewallRule -Name ${psNiz(IME_PRAVILA)} -ErrorAction SilentlyContinue | Remove-NetFirewallRule`,
    // blokado, ki jo je Windows ustvaril ob »Preklici« v svojem oknu, ima prednost pred vsakim Allow: sicer gumb ne bi nic spremenil
    // samo vklopljene blokade za celo omrezje (Any/LocalSubnet), SAMO za Private, ki zajamejo TCP na teh vratih - iste, ki jih presodiStanje
    // steje kot »blokirano« (slepi pregled 115 #2, krog 2 #2); blokada za vec profilov (tudi Any) varuje se javno omrezje in ostane
    // (»blokirano-rocno«). Pravila najprej zberemo in brisemo kot predmete (prazen vhod, imena z nadomestnimi znaki).
    `$blok = @(Get-NetFirewallApplicationFilter | Where-Object { [Environment]::ExpandEnvironmentVariables([string]$_.Program) -eq ${p} } | Get-NetFirewallRule | Where-Object { [string]$_.Direction -eq 'Inbound' -and [string]$_.Action -eq 'Block' -and [string]$_.Profile -eq 'Private' -and [string]$_.Enabled -eq 'True' } | Where-Object { $a = @(($_ | Get-NetFirewallAddressFilter).RemoteAddress | ForEach-Object { [string]$_ }); @($a | Where-Object { $_ -match '^(Any|LocalSubnet[46]?)$' }).Count -gt 0 } | Where-Object { $f = $_ | Get-NetFirewallPortFilter; ([string]$f.Protocol -eq 'TCP' -or [string]$f.Protocol -eq 'Any') -and @($f.LocalPort | Where-Object { [string]$_ -eq 'Any' -or [string]$_ -eq '${vrata}' -or ([string]$_ -match '^(\\d+)-(\\d+)$' -and [int]$Matches[1] -le ${vrata} -and ${vrata} -le [int]$Matches[2]) }).Count -gt 0 })`,
    "if ($blok.Count -gt 0) { $blok | Remove-NetFirewallRule }",
    `New-NetFirewallRule -Name ${psNiz(IME_PRAVILA)} -DisplayName ${psNiz(IME_PRAVILA)} -Description 'Lina: drugi racunalniki in telefon v domacem omrezju' -Direction Inbound -Action Allow -Program ${p} -Profile Private -RemoteAddress LocalSubnet -Protocol TCP -LocalPort ${vrata} | Out-Null`,
  ].join("\n");
}

/** Skripta (brez povisanja, samo branje): JSON s stanjem zidu za profil Private, kategorijami omrezij in pravili za ta program. */
export function skriptaStanja(program: string): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    `$p = ${psNiz(program)}`,
    "$zid = [string](Get-NetFirewallProfile -Name Private).Enabled",
    "$omrezja = @(Get-NetConnectionProfile | ForEach-Object { [string]$_.NetworkCategory })",
    "$pravila = @(Get-NetFirewallApplicationFilter | Where-Object { [Environment]::ExpandEnvironmentVariables([string]$_.Program) -eq $p } | ForEach-Object {",
    "  $r = $_ | Get-NetFirewallRule; $pf = $r | Get-NetFirewallPortFilter; $af = $r | Get-NetFirewallAddressFilter",
    "  [pscustomobject]@{ smer = [string]$r.Direction; dejanje = [string]$r.Action; profil = [string]$r.Profile; vklop = [string]$r.Enabled;",
    "    protokol = [string]$pf.Protocol; vrata = @($pf.LocalPort | ForEach-Object { [string]$_ }); oddaljeni = @($af.RemoteAddress | ForEach-Object { [string]$_ }) } })",
    "ConvertTo-Json -Compress -Depth 4 @{ zid = $zid; omrezja = $omrezja; pravila = $pravila }",
  ].join("\n");
}

type Pravilo = { smer?: unknown; dejanje?: unknown; profil?: unknown; vklop?: unknown; protokol?: unknown; vrata?: unknown; oddaljeni?: unknown };

/** PowerShell 5.1 ConvertTo-Json: seznam z enim elementom je lahko kar objekt, prazen pa null. */
function seznam(v: unknown): unknown[] {
  return Array.isArray(v) ? v : v == null ? [] : [v];
}

function pokrivaVrata(vrata: unknown, n: number): boolean {
  return seznam(vrata).some((v) => {
    const s = String(v);
    if (s === "Any" || s === String(n)) return true;
    const m = /^(\d+)-(\d+)$/.exec(s);
    return !!m && Number(m[1]) <= n && n <= Number(m[2]);
  });
}

/** Cista presoja izpisa skriptaStanja (preizkus brez Windows). Blokada ima prednost pred dovoljenjem (tako dela pozarni zid Windows). */
export function presodiStanje(izpis: string, vrata: number): StanjeZidu {
  let j: { zid?: unknown; omrezja?: unknown; pravila?: unknown };
  try {
    j = JSON.parse(izpis);
  } catch {
    return "neznano";
  }
  if (!j || typeof j !== "object") return "neznano";
  // NotConfigured = privzeto (vklopljen); samo izrecen False je izklop
  if (j.zid === "False") return "zid-izklopljen";
  const omrezja = seznam(j.omrezja).map(String);
  // shortcut: ne ve, na katerem vmesniku poslusa asistentka; z vec omrezji (npr. VPN) steje katerokoli zasebno
  if (!omrezja.includes("Private")) return omrezja.includes("Public") ? "javno-omrezje" : "neznano";
  const velja = (r: Pravilo) =>
    r.vklop === "True" && r.smer === "Inbound" &&
    (r.profil === "Any" || String(r.profil).split(/,\s*/).includes("Private")) &&
    (r.protokol === "TCP" || r.protokol === "Any") && pokrivaVrata(r.vrata, vrata);
  const pravila = seznam(j.pravila).filter((r): r is Pravilo => !!r && typeof r === "object").filter(velja);
  // pravilo za en tuj naslov ne zadeva celega domacega omrezja (slepi pregled 115 #7, krog 2 #2) - ne steje ne kot blokada ne kot dovoljenje
  const siroko = (r: Pravilo) => seznam(r.oddaljeni).some((a) => /^(Any|LocalSubnet[46]?)$/.test(String(a)));
  const blokade = pravila.filter((r) => r.dejanje === "Block" && siroko(r));
  // blokade za vec profilov gumb ne odstrani (varujejo se javno omrezje): brez gumba, da UAC ne odpira okna brez ucinka (krog 2 #6)
  if (blokade.some((r) => r.profil !== "Private")) return "blokirano-rocno";
  if (blokade.length > 0) return "blokirano";
  if (pravila.some((r) => r.dejanje === "Allow" && siroko(r))) return "dovoljeno";
  return "manjka";
}

/**
 * Linin program iz paketa (slepi pregled 115 krog 2 #1): bela lista, ne crni seznam - splosen izvajalec (node, bun, electron v razvoju)
 * bi s pravilom lahko v domacem omrezju streglo poljubno skripto. Ime iz lupina/package.json productName (Lina.exe).
 */
export function jeLininProgram(execPath: string): boolean {
  return /(^|[\\/])Lina\.exe$/i.test(execPath);
}

/** -EncodedCommand: UTF-16LE base64 (brez sestavljanja ukazne vrstice iz poti s presledki in narekovaji). */
function kodiraj(skripta: string): string {
  return Buffer.from(skripta, "utf16le").toString("base64");
}

const privzetiIzvajalec: Izvajalec = (ukaz, args, rokMs) =>
  new Promise((resolve) => {
    execFile(ukaz, args, { timeout: rokMs, windowsHide: true, shell: false, maxBuffer: 2_000_000, encoding: "utf8" }, (e, stdout) => {
      const koda = e ? (typeof (e as { code?: unknown }).code === "number" ? (e as { code: number }).code : -1) : 0;
      resolve({ koda, izhod: String(stdout ?? "") });
    });
  });

export type MoznostiZidu = { platforma?: Platforma; izvajalec?: Izvajalec; okolje?: NodeJS.ProcessEnv };

/** Stanje pozarnega zidu za Linin program in vrata. Na Linuxu nic ne zazene. Napaka ali rok = »neznano« (kartica ne obstane). */
// slepi pregled 115 #9: GET ne zazene PowerShell ob vsakem osvezevanju (15 s); dodajanje predpomnilnik pocisti
const PREDPOMNILNIK_MS = 15_000;
let zadnje: { kljuc: string; do: number; stanje: Promise<StanjeZidu> } | null = null;

export async function stanjePozarnegaZidu(program: string, vrata: number, o: MoznostiZidu = {}): Promise<StanjeZidu> {
  if (!jeWindows(o.platforma ?? platformaZdaj())) return "ni-windows";
  try {
    preveriVhodPravila(program, vrata);
  } catch {
    return "neznano";
  }
  const kljuc = `${program}\n${vrata}`;
  if (!o.izvajalec && zadnje?.kljuc === kljuc && zadnje.do > Date.now()) return zadnje.stanje;
  const stanje = (async () => {
    const izid = await (o.izvajalec ?? privzetiIzvajalec)(potPowershell(o.okolje), ["-NoProfile", "-NonInteractive", "-EncodedCommand", kodiraj(skriptaStanja(program))], ROK_BRANJA_MS);
    return izid.koda === 0 ? presodiStanje(izid.izhod.trim(), vrata) : "neznano";
  })();
  if (!o.izvajalec) {
    const vnos = { kljuc, do: Date.now() + PREDPOMNILNIK_MS, stanje };
    zadnje = vnos;
    // »neznano« (rok, napaka) se ne obdrzi: naslednje osvezevanje poskusi znova (krog 2 #5)
    void stanje.then((s) => { if (s === "neznano" && zadnje === vnos) zadnje = null; });
  }
  return stanje;
}

/**
 * Doda pravilo s potrditvijo UAC (Start-Process -Verb RunAs) in nato stanje PREBERE znova (izhodni kodi ne zaupa). Javno omrezje ali
 * izklopljen zid: nic ne zazene. Zavrnjen UAC: stanje ostane, kot je bilo.
 */
let dodajanje: Promise<StanjeZidu> | null = null;
export function dovoliVDomacemOmrezju(program: string, vrata: number, o: MoznostiZidu = {}): Promise<StanjeZidu> {
  // dvojni klik ne odpre dveh oken UAC: drugi klic dobi izid prvega
  dodajanje ??= dodaj(program, vrata, o).finally(() => { dodajanje = null; });
  return dodajanje;
}

async function dodaj(program: string, vrata: number, o: MoznostiZidu): Promise<StanjeZidu> {
  zadnje = null; // pred UAC sveze stanje, ne do 15 s staro (krog 2 #5)
  const pred = await stanjePozarnegaZidu(program, vrata, o);
  if (pred !== "manjka" && pred !== "blokirano") return pred;
  const ps = potPowershell(o.okolje);
  const notranja = kodiraj(skriptaDodajPravilo(program, vrata));
  const zunanja = [
    "$ProgressPreference = 'SilentlyContinue'",
    `try { $p = Start-Process -FilePath ${psNiz(ps)} -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${notranja}'; exit $p.ExitCode } catch { exit 1223 }`,
  ].join("\n");
  await (o.izvajalec ?? privzetiIzvajalec)(ps, ["-NoProfile", "-NonInteractive", "-EncodedCommand", kodiraj(zunanja)], ROK_DODAJANJA_MS);
  zadnje = null;
  return stanjePozarnegaZidu(program, vrata, o);
}
