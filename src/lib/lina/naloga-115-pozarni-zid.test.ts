import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  IME_PRAVILA,
  dovoliVDomacemOmrezju,
  jeLininProgram,
  potPowershell,
  presodiStanje,
  preveriVhodPravila,
  skriptaDodajPravilo,
  skriptaStanja,
  stanjePozarnegaZidu,
  type Izvajalec,
} from "./pozarni-zid.server.ts";
import { en, sl } from "./besedila.ts";

// NALOGA-115: pozarni zid Windows (simulirana platforma win32, vbrizgan izvajalec - nic se ne zazene).
const KOREN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PROG = "C:\\Users\\Ana O'Neil\\AppData\\Local\\Programs\\Lina\\Lina.exe";
const OKOLJE = { SystemRoot: "C:\\Windows" };
const PS = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";

const json = (o: unknown) => JSON.stringify(o);
const pravilo = (p: Record<string, unknown>) => ({ smer: "Inbound", dejanje: "Allow", profil: "Private", vklop: "True", protokol: "TCP", vrata: ["8446"], oddaljeni: ["LocalSubnet"], ...p });
const izpis = (pravila: unknown, o: { zid?: string; omrezja?: unknown } = {}) => json({ zid: o.zid ?? "True", omrezja: o.omrezja ?? ["Private"], pravila });

/** Parametri ukaza New-NetFirewallRule iz skripte: -Ime vrednost (vrednost v enojnih narekovajih s podvojenimi ' ali beseda). */
function parametri(skripta: string): Record<string, string> {
  const vrstica = skripta.split("\n").find((v) => v.startsWith("New-NetFirewallRule"));
  assert.ok(vrstica, "skripta mora vsebovati New-NetFirewallRule");
  const izid: Record<string, string> = {};
  for (const m of vrstica.matchAll(/\s-(\w+) ('(?:[^']|'')*'|[^\s|]+)/g)) izid[m[1]] = m[2].startsWith("'") ? m[2].slice(1, -1).replace(/''/g, "'") : m[2];
  return izid;
}

const odkodiraj = (args: string[]) => Buffer.from(args[args.indexOf("-EncodedCommand") + 1], "base64").toString("utf16le");

test("pravilo je ozko: samo Linin program, Private, LocalSubnet, TCP na vratih asistentke", () => {
  const p = parametri(skriptaDodajPravilo(PROG, 8446));
  assert.equal(p.Name, IME_PRAVILA);
  assert.equal(p.DisplayName, IME_PRAVILA); // netsh show rule name= isce po prikaznem imenu
  assert.equal(p.Direction, "Inbound");
  assert.equal(p.Action, "Allow");
  assert.equal(p.Program, PROG); // apostrof in presledki ostanejo cel niz
  assert.equal(p.Profile, "Private");
  assert.equal(p.RemoteAddress, "LocalSubnet");
  assert.equal(p.Protocol, "TCP");
  assert.equal(p.LocalPort, "8446");
  // slepi pregled 115: tocno ta nabor parametrov (dodan sirsi parameter, npr. -InterfaceType ali -EdgeTraversalPolicy, pade)
  assert.deepEqual(Object.keys(p).sort(), ["Action", "Description", "Direction", "DisplayName", "LocalPort", "Name", "Profile", "Program", "Protocol", "RemoteAddress"]);
  assert.match(IME_PRAVILA, /^[\x21-\x7e]+$/); // ASCII (NSIS, netsh)
});

test("kontrola merila: razclenitev ujame sirsi profil in drug naslov (mutacija)", () => {
  const mut = skriptaDodajPravilo(PROG, 8446).replace("-Profile Private", "-Profile Any").replace("-RemoteAddress LocalSubnet", "-RemoteAddress Any");
  const p = parametri(mut);
  assert.equal(p.Profile, "Any");
  assert.equal(p.RemoteAddress, "Any");
});

test("blokada se odstrani samo za ta program, samo ce velja SAMO za Private in zajame TCP na teh vratih; imena najprej zbrana", () => {
  const s = skriptaDodajPravilo(PROG, 8446);
  const vrstice = s.split("\n");
  const v = vrstice.find((x) => x.includes("Action -eq 'Block'"));
  assert.ok(v);
  assert.ok(v.startsWith("$blok = @("));
  assert.ok(v.includes("-eq 'C:\\Users\\Ana O''Neil\\AppData\\Local\\Programs\\Lina\\Lina.exe'"));
  assert.ok(v.includes("[string]$_.Profile -eq 'Private'"));
  assert.doesNotMatch(v, /Any'?\s*\}|'Private\|Any'|-match 'Private/); // blokada za vec profilov ostane
  assert.ok(v.includes("[string]$_ -eq '8446'") && v.includes("[int]$Matches[1] -le 8446"));
  assert.ok(v.includes("^(\\d+)-(\\d+)$"));
  assert.doesNotMatch(v, /Remove-NetFirewallRule/); // ne brise v cevovodu (prazen vhod)
  assert.ok(vrstice.includes("if ($blok.Count -gt 0) { $blok | Remove-NetFirewallRule }")); // predmeti, ne imena z nadomestnimi znaki
  // iste blokade, ki jih presodiStanje steje: vklopljene in za celo omrezje (krog 2 #2)
  assert.ok(v.includes("[string]$_.Enabled -eq 'True'"));
  assert.ok(v.includes("Get-NetFirewallAddressFilter") && v.includes("-match '^(Any|LocalSubnet[46]?)$'"));
  assert.ok(skriptaDodajPravilo(PROG, 18446).includes("[string]$_ -eq '18446'"));
  // ukazi, ki bi spremenili profil omrezja ali splosno stanje zidu, niso v skripti
  assert.doesNotMatch(s, /Set-NetConnectionProfile|Set-NetFirewallProfile|netsh/i);
});

test("vhod povisane skripte: zavrne nevarne poti in vrata", () => {
  for (const [p, v] of [
    ["Lina.exe", 8446],
    ["\\\\streznik\\deljeno\\Lina.exe", 8446],
    ["C:\\Lina\\Lina.cmd", 8446],
    ["C:\\Li\"na\\Lina.exe", 8446],
    ["C:\\Li$na\\Lina.exe", 8446],
    ["C:\\Li`na\\Lina.exe", 8446],
    ["C:\\Lina\r\nRemove-Item\\Lina.exe", 8446],
    [PROG, 80],
    [PROG, 70000],
    [PROG, 8446.5],
  ] as const) assert.throws(() => preveriVhodPravila(p, v), /Neveljavn/, `${p} ${v}`);
  assert.doesNotThrow(() => preveriVhodPravila(PROG, 18446));
});

test("unicode enojni narekovaji se podvojijo (PowerShell jih steje kot ')", () => {
  for (const z of ["'", "\u2018", "\u2019", "\u201A", "\u201B"]) {
    const pot = `C:\\Ana${z}s\\Lina.exe`;
    assert.ok(skriptaStanja(pot).includes(`$p = 'C:\\Ana${z}${z}s\\Lina.exe'`), z);
    assert.equal(parametri(skriptaDodajPravilo(pot, 8446)).Program, `C:\\Ana${z}${z}s\\Lina.exe`.replace(/''/g, "'"), z);
    assert.ok(skriptaDodajPravilo(pot, 8446).includes(`-Program 'C:\\Ana${z}${z}s\\Lina.exe'`), z);
  }
});

test("presoja stanja iz izpisa PowerShell", () => {
  assert.equal(presodiStanje(izpis([]), 8446), "manjka");
  assert.equal(presodiStanje(izpis(null), 8446), "manjka");
  assert.equal(presodiStanje(izpis([pravilo({})]), 8446), "dovoljeno");
  assert.equal(presodiStanje(izpis(pravilo({})), 8446), "dovoljeno"); // PS 5.1: en element brez seznama
  assert.equal(presodiStanje(izpis([pravilo({ profil: "Domain, Private" })]), 8446), "dovoljeno");
  assert.equal(presodiStanje(izpis([pravilo({ profil: "Any", vrata: "Any", protokol: "Any" })]), 8446), "dovoljeno");
  assert.equal(presodiStanje(izpis([pravilo({ vrata: ["8000-9000"] })]), 8446), "dovoljeno");
  assert.equal(presodiStanje(izpis([pravilo({ vrata: ["8447-9000"] })]), 8446), "manjka");
  assert.equal(presodiStanje(izpis([pravilo({ vrata: ["18446"] })]), 8446), "manjka");
  assert.equal(presodiStanje(izpis([pravilo({ profil: "Public" })]), 8446), "manjka");
  assert.equal(presodiStanje(izpis([pravilo({ vklop: "False" })]), 8446), "manjka");
  assert.equal(presodiStanje(izpis([pravilo({ smer: "Outbound" })]), 8446), "manjka");
  assert.equal(presodiStanje(izpis([pravilo({ protokol: "UDP" })]), 8446), "manjka");
  // dovoljenje za en sam tuj naslov ne pomaga telefonu (slepi pregled 115 #7)
  assert.equal(presodiStanje(izpis([pravilo({ oddaljeni: ["192.168.0.5"] })]), 8446), "manjka");
  assert.equal(presodiStanje(izpis([pravilo({ oddaljeni: "LocalSubnet4" })]), 8446), "dovoljeno");
  assert.equal(presodiStanje(izpis([pravilo({ oddaljeni: ["Any"] })]), 8446), "dovoljeno");
  // izmerjeno na pravem Windows 10 (dnevniki/n115/sonde/stanje-izdelka-3.json): pravilo, ki ga doda gumb
  assert.equal(presodiStanje('{"omrezja":["Private"],"zid":"True","pravila":[{"smer":"Inbound","dejanje":"Allow","profil":"Private","vklop":"True","protokol":"TCP","vrata":["18446"],"oddaljeni":["LocalSubnet"]}]}', 18446), "dovoljeno");
  assert.equal(presodiStanje('{"omrezja":["Private"],"zid":"True","pravila":[]}', 18446), "manjka");
  // izmerjeno (sonde/blok-preizkus.izid.txt): po gumbu ostane blokada Any (varuje javno omrezje) -> blokirano, lastnik jo uredi sam
  assert.equal(presodiStanje('{"omrezja":["Private"],"zid":"True","pravila":[{"smer":"Inbound","dejanje":"Block","profil":"Any","vklop":"True","protokol":"TCP","vrata":["18446"],"oddaljeni":["Any"]},{"smer":"Inbound","dejanje":"Allow","profil":"Private","vklop":"True","protokol":"TCP","vrata":["18446"],"oddaljeni":["LocalSubnet"]}]}', 18446), "blokirano-rocno");
  // blokada (Windows jo ustvari ob »Preklici«) ima prednost pred dovoljenjem
  assert.equal(presodiStanje(izpis([pravilo({}), pravilo({ dejanje: "Block", vrata: "Any", protokol: "Any" })]), 8446), "blokirano");
  // blokada za vec profilov: gumb je ne odstrani -> brez gumba (krog 2 #6); ena Private + ena Any = se vedno rocno
  assert.equal(presodiStanje(izpis([pravilo({ dejanje: "Block", profil: "Any" })]), 8446), "blokirano-rocno");
  assert.equal(presodiStanje(izpis([pravilo({ dejanje: "Block", profil: "Domain, Private" })]), 8446), "blokirano-rocno");
  assert.equal(presodiStanje(izpis([pravilo({ dejanje: "Block" }), pravilo({ dejanje: "Block", profil: "Any" })]), 8446), "blokirano-rocno");
  // blokada za en naslov ne blokira domacega omrezja; izklopljena ne velja
  assert.equal(presodiStanje(izpis([pravilo({}), pravilo({ dejanje: "Block", oddaljeni: ["192.168.0.50"] })]), 8446), "dovoljeno");
  assert.equal(presodiStanje(izpis([pravilo({}), pravilo({ dejanje: "Block", vklop: "False" })]), 8446), "dovoljeno");
  // izmerjeno (sonde/blok2-preizkus.izid.txt): po gumbu ostanejo blokada za en naslov, izklopljena in Any; razpon 18000-19000 odstranjen
  assert.equal(presodiStanje('{"omrezja":["Private"],"zid":"True","pravila":[{"smer":"Inbound","dejanje":"Block","profil":"Private","vklop":"True","protokol":"TCP","vrata":["18446"],"oddaljeni":["192.168.0.50"]},{"smer":"Inbound","dejanje":"Block","profil":"Private","vklop":"False","protokol":"TCP","vrata":["18446"],"oddaljeni":["Any"]},{"smer":"Inbound","dejanje":"Block","profil":"Any","vklop":"True","protokol":"TCP","vrata":["18446"],"oddaljeni":["Any"]},{"smer":"Inbound","dejanje":"Allow","profil":"Private","vklop":"True","protokol":"TCP","vrata":["18446"],"oddaljeni":["LocalSubnet"]}]}', 18446), "blokirano-rocno");
  assert.equal(presodiStanje(izpis([], { zid: "False" }), 8446), "zid-izklopljen");
  assert.equal(presodiStanje(izpis([], { zid: "NotConfigured" }), 8446), "manjka");
  assert.equal(presodiStanje(izpis([pravilo({})], { omrezja: ["Public"] }), 8446), "javno-omrezje");
  assert.equal(presodiStanje(izpis([], { omrezja: "Public" }), 8446), "javno-omrezje");
  assert.equal(presodiStanje(izpis([], { omrezja: ["Public", "Private"] }), 8446), "manjka");
  assert.equal(presodiStanje(izpis([], { omrezja: [] }), 8446), "neznano");
  assert.equal(presodiStanje("#< CLIXML", 8446), "neznano");
  assert.equal(presodiStanje("", 8446), "neznano");
});

test("Linux: nic se ne zazene", async () => {
  let klici = 0;
  const izv: Izvajalec = async () => { klici++; return { koda: 0, izhod: "" }; };
  assert.equal(await stanjePozarnegaZidu(PROG, 8446, { platforma: "linux", izvajalec: izv }), "ni-windows");
  assert.equal(await dovoliVDomacemOmrezju(PROG, 8446, { platforma: "linux", izvajalec: izv }), "ni-windows");
  assert.equal(klici, 0);
});

test("Windows: branje z absolutno potjo PowerShell, -EncodedCommand, brez povisanja", async () => {
  const klici: { ukaz: string; args: string[] }[] = [];
  const izv: Izvajalec = async (ukaz, args) => { klici.push({ ukaz, args }); return { koda: 0, izhod: izpis([]) + "\r\n" }; };
  assert.equal(await stanjePozarnegaZidu(PROG, 8446, { platforma: "win32", izvajalec: izv, okolje: OKOLJE }), "manjka");
  assert.equal(potPowershell(OKOLJE), PS);
  assert.equal(klici.length, 1);
  assert.equal(klici[0].ukaz, PS);
  const s = odkodiraj(klici[0].args);
  assert.ok(s.includes("Get-NetFirewallApplicationFilter"));
  assert.doesNotMatch(s, /RunAs|New-NetFirewallRule|Remove-NetFirewallRule/);
  // napaka ali rok: neznano, nikoli izmisljeno stanje
  assert.equal(await stanjePozarnegaZidu(PROG, 8446, { platforma: "win32", izvajalec: async () => ({ koda: -1, izhod: "" }), okolje: OKOLJE }), "neznano");
  assert.equal(await stanjePozarnegaZidu("Lina.exe", 8446, { platforma: "win32", izvajalec: izv, okolje: OKOLJE }), "neznano");
});

test("gumb: UAC (RunAs) z ozkim pravilom, nato stanje prebrano znova; dvojni klik = eno okno", async () => {
  let dodano = false;
  const povisani: string[] = [];
  const izv: Izvajalec = async (_u, args) => {
    const s = odkodiraj(args);
    if (s.includes("Start-Process")) {
      povisani.push(s);
      await new Promise((r) => setTimeout(r, 20));
      dodano = true;
      return { koda: 0, izhod: "" };
    }
    return { koda: 0, izhod: izpis(dodano ? [pravilo({})] : []) };
  };
  const [a, b] = await Promise.all([
    dovoliVDomacemOmrezju(PROG, 8446, { platforma: "win32", izvajalec: izv, okolje: OKOLJE }),
    dovoliVDomacemOmrezju(PROG, 8446, { platforma: "win32", izvajalec: izv, okolje: OKOLJE }),
  ]);
  assert.equal(a, "dovoljeno");
  assert.equal(b, "dovoljeno");
  assert.equal(povisani.length, 1);
  const zunanja = povisani[0];
  assert.ok(zunanja.includes(`-FilePath '${PS}' -Verb RunAs -Wait`));
  const notranja = Buffer.from(/'-EncodedCommand','([A-Za-z0-9+/=]+)'/.exec(zunanja)![1], "base64").toString("utf16le");
  assert.equal(notranja, skriptaDodajPravilo(PROG, 8446));
});

test("gumb: zavrnjen UAC pusti stanje; javno omrezje in izklopljen zid ne odpreta UAC", async () => {
  let povisano = 0;
  const izv = (stanje: string): Izvajalec => async (_u, args) => {
    if (odkodiraj(args).includes("Start-Process")) { povisano++; return { koda: 1223, izhod: "" }; }
    return { koda: 0, izhod: stanje };
  };
  assert.equal(await dovoliVDomacemOmrezju(PROG, 8446, { platforma: "win32", izvajalec: izv(izpis([])), okolje: OKOLJE }), "manjka");
  assert.equal(povisano, 1);
  assert.equal(await dovoliVDomacemOmrezju(PROG, 8446, { platforma: "win32", izvajalec: izv(izpis([], { omrezja: ["Public"] })), okolje: OKOLJE }), "javno-omrezje");
  assert.equal(await dovoliVDomacemOmrezju(PROG, 8446, { platforma: "win32", izvajalec: izv(izpis([], { zid: "False" })), okolje: OKOLJE }), "zid-izklopljen");
  assert.equal(await dovoliVDomacemOmrezju(PROG, 8446, { platforma: "win32", izvajalec: izv(izpis([pravilo({ dejanje: "Block", profil: "Any" })])), okolje: OKOLJE }), "blokirano-rocno");
  assert.equal(await dovoliVDomacemOmrezju(PROG, 8446, { platforma: "win32", izvajalec: izv(izpis([pravilo({})])), okolje: OKOLJE }), "dovoljeno");
  assert.equal(povisano, 1);
});

test("besedila sl in en za vsa stanja kartice", () => {
  for (const k of ["mrZid_manjka", "mrZid_blokirano", "mrZid_javnoOmrezje", "mrZid_gumb", "mrZid_uac", "mrZid_dovoljeno", "mrZid_neuspeh", "mrZid_blokiranoRocno", "mrZid_blokiranoRocnoOpis", "mrZid_samoLokalno", "mrNedosegljivNamig"] as const) {
    assert.ok(sl[k]?.length > 10, k);
    assert.ok(en[k]?.length > 10, k);
    assert.notEqual(sl[k], en[k], k);
  }
  assert.ok(sl.mrZid_manjka.includes("Windows požarni zid blokira Lino"));
  assert.equal(sl.mrZid_gumb, "Dovoli dostop v domačem omrežju");
});

test("kartica pokaze opozorilo z gumbom namesto golega »Ni dosegljiv«", () => {
  const k = readFileSync(path.join(KOREN, "src/components/lina2/moji-racunalniki.tsx"), "utf8");
  // izris po stanjih preverja naloga-115-pozarni-zid-ui.spec.ts; tu samo, da je v kartici in povezano z gumbom
  assert.ok(k.includes("<OpozoriloZidu zid={zid} zaposlen={zaposlen} onDovoli={() => void dovoliZid()} />"));
  assert.ok(k.includes("dovoliPozarniZidFn()"));
  assert.ok(k.includes('t("mrNedosegljivNamig")'));
});

test("streznik: program in vrata samo iz stanja streznika (brez vhoda zahteve)", () => {
  const f = readFileSync(path.join(KOREN, "src/lib/lina/functions.ts"), "utf8");
  const i = f.indexOf("export const dovoliPozarniZidFn");
  assert.ok(i > 0);
  const telo = f.slice(i, f.indexOf("\n});", i));
  assert.ok(telo.includes('createServerFn({ method: "POST" }).handler(async () =>'));
  // vrstni red: lastnik, nato samo lokalna zahteva, nato Linin program, sele nato UAC
  const i1 = telo.indexOf("await requireOwner(");
  const i2 = telo.indexOf("if (!jeLokalnaZahteva(izvor) || izvor.origin == null) return { stanje: null, samoLokalno: true as const };");
  const i3 = telo.indexOf("if (!jeLininProgram(process.execPath)) return { stanje: null };");
  const i4 = telo.indexOf("dovoliVDomacemOmrezju(process.execPath, a.vrata)");
  assert.ok(i1 > 0 && i2 > i1 && i3 > i2 && i4 > i3, `${i1} ${i2} ${i3} ${i4}`);
  assert.doesNotMatch(telo, /validator|data\b/);
  const j = f.indexOf("export const stanjePozarnegaZiduFn");
  const branje = f.slice(j, f.indexOf("\n});", j));
  assert.ok(branje.includes("await requireOwner(") && branje.includes("if (!jeLininProgram(process.execPath)) return { stanje: null };"));
});

test("Linin program je bela lista (Lina.exe), splosni izvajalci ne (krog 2 #1)", () => {
  for (const p of [PROG, "C:\\x\\LINA.EXE", "D:\\Programi\\node\\Lina.exe"]) assert.equal(jeLininProgram(p), true, p);
  for (const p of ["C:\\Program Files\\nodejs\\node.exe", "C:\\x\\NODE.EXE", "C:\\x\\bun.exe", "C:\\x\\electron.exe", "C:\\x\\NotLina.exe", "C:\\x\\Lina.exe.bak", "/usr/bin/node", "/opt/Lina/lina"]) {
    assert.equal(jeLininProgram(p), false, p);
  }
});

test("odstranitev Line izbrise pravilo (NSIS), pri posodobitvi ne; datoteka ni izkljucena iz gita", () => {
  const nsh = readFileSync(path.join(KOREN, "lupina/build/installer.nsh"), "utf8");
  // brisanje je ZNOTRAJ bloka ${ifNot} ${isUpdated} ... ${endIf} (zadnji endIf pred !macroend), ne kjerkoli v makru
  const makro = nsh.slice(nsh.indexOf("!macro customUnInstall"), nsh.indexOf("!macroend"));
  const zacetek = makro.indexOf("${ifNot} ${isUpdated}");
  const konec = makro.lastIndexOf("${endIf}");
  const brisanje = makro.indexOf("Remove-NetFirewallRule -Name 'Lina-domace-omrezje'");
  assert.ok(zacetek > 0 && brisanje > zacetek && konec > brisanje, `${zacetek} ${brisanje} ${konec}`);
  assert.equal(nsh.split(`'${IME_PRAVILA}'`).length - 1, 2); // branje in brisanje z istim imenom
  assert.match(nsh, /ExecShellWait "runas"[^\n]*Remove-NetFirewallRule -Name 'Lina-domace-omrezje'/);
  const pkg = JSON.parse(readFileSync(path.join(KOREN, "lupina/package.json"), "utf8"));
  // electron-builder vzame build/installer.nsh samo, ce ni drugacnega include ali buildResources
  assert.equal(pkg.build.nsis.include, undefined);
  assert.equal(pkg.build.directories.buildResources, undefined);
  assert.equal(pkg.build.nsis.perMachine, false);
  assert.ok(readFileSync(path.join(KOREN, ".gitignore"), "utf8").includes("!/lupina/build/"));
});
