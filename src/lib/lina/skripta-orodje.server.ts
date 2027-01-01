/**
 * Orodje pozeni_skripto (lastnik 22. 12. 2026: »Lina more znati pisati in tudi poganjati skripte po navodilu uporabnika«).
 * - Skripta teče v peskovniku bwrap: brez omrežja, doma, ključev, Lininih podatkov in drugih procesov; vidi samo svojo mapo in naštete poti.
 * - spreminja in ustvarja: skripta dela na vaji (kopija v <podatki>/vaja-skript, vezana na izvirno pot), nikoli na izvirniku. K lastniku gre
 *   samo razlika in samo po izhodni kodi 0: nova datoteka brez prepisa, sprememba s kopijo pred prepisom, premik prek dnevnika premikov.
 *   Izbrisano ni nikoli nič; želeno brisanje je v izidu.
 * - Brez vprašanja (naročilo zadošča) lastnik skripte ni videl: datoteka, ki bi izgubila polovico vsebine ali več, ostane, kakršna je.
 * - Izid pove, kar je na disku res narejeno: vsaka neprenesena stvar je našteta z razlogom, tudi po prekinitvi sredi prenosa.
 * Kaj sme biti pot, povesta klicateljeva dovoljenaPot in smePremik (ista pravila kot druga orodja).
 */
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import { chmod, copyFile, lstat, mkdir, readdir, readFile, readlink, realpath, rm, statfs, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import { constants as sistem, homedir } from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import { promisify } from "node:util";
import { vidniZnaki } from "./claude-naloge.ts";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { ZAGONSKA } from "./dovoljenje-iz-narocila.server.ts";
import { kopijaPredPrepisom, NAJVEC_MLADIH, NAJVEC_SKUPAJ_MLADIH, seznamKopij } from "./kopije-prepisov.server.ts";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import type { KontekstOrodja, OrodjeOrkestratorja } from "./orkestrator.ts";
import { jeWindows, type Platforma } from "./platforma.server.ts";
import { znotrajPoti } from "./pot-znotraj.ts";
import { NAJVEC_PAROV, NAJVEC_PAROV_DNEVNIKA, premakni, premakniEno, preveriPremike, zgostitev, type OdvPremikov, type Par } from "./premiki.server.ts";
import { zamenjajDatoteko } from "./store.server.ts";
import { sumljivZapis } from "./sumljiva-vsebina.ts";
import { NAJVEC_PREDOGLED } from "./vprasanja-agentov.ts";
import { presodiSPotmi, ustavljenoVse } from "./vrata-dejanj.server.ts";
import { besediloPresoje } from "./zaveza.ts";

type PreveriPot = (root: string, surova: unknown, nacin: "beri" | "pisi", moznosti?: { ustvariMape?: boolean }) => Promise<{ pot: string } | { napaka: string }>;

export type OdvisnostiSkript = {
  /** Pravila klicatelja: imena datotek s skrivnostmi in pot, ki se sme spremeniti. Brez njiju orodje ne požene ničesar. */
  skrivnostno?: RegExp;
  smePremik?: OdvPremikov["dovoli"];
  /** Preizkus: platforma, iskanje programov, prost disk in pomnilnik računalnika (B), tek brez obsega systemd in meje. */
  platforma?: Platforma;
  najdi?: (ime: string) => string | null;
  prosto?: (mapa: string) => Promise<number>;
  naVoljo?: () => Promise<number>;
  mejaKopij?: number;
  najvecVnosov?: number;
  najvecPreimenovanj?: number;
  najvecSpremenjenih?: number;
  pomnilnikProcesa?: number;
  pomnilnikSkupaj?: number;
  najvecProcesov?: number;
  najvecDatotek?: number;
  brezObsega?: boolean;
  cakanjePospravljanja?: number;
};

const PROGRAMI: Readonly<Record<string, string>> = { ".py": "python3", ".sh": "bash", ".js": "node", ".mjs": "node", ".cjs": "node" };
const GB = 1024 ** 3;
/** Cela skripta mora biti vidna v vprašanju (meja predogleda je 200 000 znakov, JSON vsebino podaljša). */
const NAJVEC_SKRIPTE = 100_000;
const NAJVEC_VNOSOV = 20_000;
/** bwrap sprejme 9000 argumentov, maska so trije; čas priprave raste s kvadratom (izmerjeno 1500 mask = 2,7 s, 2500 = 7,4 s). */
const NAJVEC_MASK = 2000;
const MEJA_KOPIJ = GB;
/** Pod toliko prostega (ali ob rasti nad NAJVEC_RASTI) se skripta ustavi: tudi 7 GB/s med dvema preverbama (0,5 s) diska ne napolni. */
const NAJMANJ_PROSTO = 4 * GB;
/** Toliko mora biti prostega pred zagonom in ostati po kopijah. */
const REZERVA = NAJMANJ_PROSTO + GB;
const NAJVEC_RASTI = 10 * GB;
/** Toliko novih datotek in map sme med tekom nastati na disku: poplava praznih datotek prostora ne porabi, porabi pa inode. */
const NAJVEC_DATOTEK = 200_000;
/** Toliko pospravljanje največ zadrži odgovor (ms), nato teče v ozadju: 200 000 datotek se briše več sekund. */
const CAKANJE_POSPRAVLJANJA = 2000;
/** Meje jedra za vsak proces (RLIMIT_DATA, ker Node rezervira več naslovov, kot jih porabi) in za vse procese skupaj (obseg systemd in Lina). */
const POMNILNIK_PROCESA = 2 * GB;
const POMNILNIK_SKUPAJ = 3 * GB;
/** Pod toliko prostega pomnilnika na računalniku se skripta ustavi: brez obsega ujame tudi, česar v procesih ni videti (memfd, cevi, vtičnice, svoj tmpfs). */
const NAJMANJ_POMNILNIKA = GB / 2;
const NAJVEC_PROCESOV = 256;
const NAJVEC_DATOTEKE = 2 * GB;
/** Kar običajni programi iz /usr potrebujejo iz /etc: awk in knjižnice prek alternatives, pisave, vrste datotek, LibreOffice (brez tega se ne zažene). */
const NASTAVITVE_PROGRAMOV = ["/etc/alternatives", "/etc/fonts", "/etc/mime.types", "/etc/libreoffice", "/etc/ImageMagick-6", "/etc/ImageMagick-7"];
const NAJVEC_IZPISA = 5 * 1024 * 1024;
const ZNAKOV_IZPISA = 20_000;
/** Vse prejšnje različice enega teka morajo ostati v shrambi kopij: meja je, kolikor jih ta drži za zadnjih 24 ur. */
const NAJVEC_SPREMENJENIH = Math.min(1000, NAJVEC_MLADIH);
const NAJVEC_SPREMENJENIH_B = NAJVEC_SKUPAJ_MLADIH;
/** Do te velikosti se ob prepisu brez vprašanja primerja vsebina, nad njo samo velikost. */
const NAJVEC_PRIMERJAVE = 4 * 1024 * 1024;
const NAJVEC_NOVIH = 5000;
const NAJVEC_POTI_V_IZIDU = 100;
const DAN = 24 * 60 * 60_000;
const VAJE = "vaja-skript";
/** Vprašanje čaka največ 24 ur in se po zagonu Line zastavi znova. */
const HRAMBA_VIDENIH_DNI = 90;
const IZVIRNIKI = "/run/lina-izvirnik";

class Zavrnitev extends Error {}
const zavrni = (razlog: string): never => {
  throw new Zavrnitev(razlog);
};

type Vrsta = "mapa" | "datoteka" | "povezava" | "posebna";
type Vnos = { st: BigIntStats; vrsta: Vrsta; cilj?: string };
type Pregled = { vnosi: Map<string, Vnos>; skriti: Map<string, Vnos>; tuja: Array<{ pot: string; mapa: boolean }> };

const stanje = (p: string) => lstat(p, { bigint: true }).catch(() => null);
const enakoStanje = (a: BigIntStats | null, b: BigIntStats) => !!a && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs;
const vKateri = (koreni: Iterable<string>, p: string): boolean => [...koreni].some((x) => znotrajPoti(x, p, true));
/** Brez poti, ki so že znotraj druge poti seznama. */
const najmanjse = (poti: string[]): string[] => [...new Set(poti)].sort((a, b) => a.length - b.length).filter((p, i, vse) => !vKateri(vse.slice(0, i), p));

/**
 * Vsi vnosi pod `koren` (brez njega) po absolutni poti; povezavam ne sledi. V `tuja` je, česar ni mogoče pregledati: ime, ki ni veljaven UTF-8
 * (kot niz se ne vrne v isto datoteko; `mapa` = njena vsebina je neznana), predolga pot in mapa brez pravice branja (tudi skripta je ne bere).
 * `nasa`: vaja po teku, kjer je skripta pravice lahko odvzela.
 */
async function preglej(koren: string, meja: number, o: { izpusti?: (p: string) => boolean; skrij?: (p: string, v: Vnos) => boolean; nasa?: boolean } = {}): Promise<Pregled> {
  const r: Pregled = { vnosi: new Map(), skriti: new Map(), tuja: [] };
  const mape = [koren];
  let stevilo = 0;
  for (const m of mape) {
    if (o.nasa) await chmod(m, 0o700);
    const imena = await readdir(m, { encoding: "buffer" }).catch(() => null);
    if (!imena) r.tuja.push({ pot: m, mapa: false });
    for (const b of imena ?? []) {
      const ime = b.toString("utf8"), pot = path.join(m, ime);
      if (o.izpusti?.(pot)) continue;
      if (++stevilo > meja) zavrni(`${koren} ima več kot ${meja} datotek in map; za varen pregled je to preveč. Podaj ožjo podmapo.`);
      if (!Buffer.from(ime, "utf8").equals(b)) {
        r.tuja.push({ pot, mapa: (await lstat(Buffer.concat([Buffer.from(`${m}/`), b])).catch(() => null))?.isDirectory() ?? true });
        continue;
      }
      const st = await lstat(pot, { bigint: true }).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? null : undefined));
      if (st === undefined) r.tuja.push({ pot, mapa: false });
      if (!st) continue; // null: medtem je izginila
      const v: Vnos = { st, vrsta: st.isDirectory() ? "mapa" : st.isFile() ? "datoteka" : st.isSymbolicLink() ? "povezava" : "posebna", ...(st.isSymbolicLink() ? { cilj: await readlink(pot) } : {}) };
      if (o.skrij?.(pot, v)) {
        r.skriti.set(pot, v);
        continue;
      }
      if (o.nasa && v.vrsta === "datoteka" && !(st.mode & 0o400n)) await chmod(pot, 0o600);
      r.vnosi.set(pot, v);
      if (v.vrsta === "mapa") mape.push(pot);
    }
  }
  return r;
}

/** Odstrani vajo; false = na disku je ostala. Mape, ki jim je skripta vzela pravice, in pot nad 4096 bajtov zmoreta samo sistemska programa. */
async function pospravi(mapa: string): Promise<boolean> {
  try {
    await rm(mapa, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    const program = promisify(execFile);
    await program("chmod", ["-R", "u+rwx", "--", mapa]).catch(() => undefined);
    await program("rm", ["--recursive", "--force", "--one-file-system", "--", mapa]).catch(() => undefined);
  }
  return !(await stanje(mapa));
}

type Nacrt = {
  skripta: string; vsebina: Buffer; sha: string; mapa: string; linina: boolean; dom: string;
  program: string; prlimit: string; ovoj: string[]; prepovedane: string[];
  argumenti: string[]; bere: string[]; spreminja: string[]; ustvarja: string[]; rokS: number; skrajsa: boolean;
};

type Vaja = {
  koreni: Array<{ pot: string; vaja: string }>;
  /** Kar je skripta videla pred tekom, po izvirni poti; `kopija` = stanje datoteke v vaji. */
  prej: Map<string, Vnos & { kopija?: BigIntStats }>;
  /** Cilj povezave v peskovniku → izvirna pot velike datoteke. */
  velike: Map<string, string>;
  /** Mape iz `ustvarja` z nadmapami, ki jih pri lastniku še ni; naredi jih vaja, ne skripta. */
  nove: Set<string>;
  skriti: Map<string, Vnos>;
  /** Mapa skripte v Linini mapi pred tekom (vanjo skripta piše neposredno). */
  linina: Map<string, Vnos> | null;
  neberljivih: number;
  /** Datoteke, ki jih v domu vaje naredi bwrap kot mesta vezav. */
  mesta: Set<string>;
  ukaz: string[];
};

/** Ukaz bwrap in vaja: kopije vsega, kar sme skripta spremeniti, brez skritih datotek, skrivnosti in prepovedanih map. */
async function pripraviVajo(n: Nacrt, vaja: string, prosto: number, odv: OdvisnostiSkript & { skrivnostno: RegExp }): Promise<Vaja> {
  const v = (...d: string[]) => path.join(vaja, ...d);
  for (const m of ["tmp", "dom", "shm", "prazna"]) await mkdir(v(m), { mode: 0o700 });
  await writeFile(v("nic"), "", { mode: 0o400 });
  await writeFile(v("skripta"), n.vsebina, { mode: 0o400 });
  // brez svojega uporabnika odpovedo Path.owner(), whoami in LibreOffice; drugih uporabnikov sistema skripta ne vidi
  await writeFile(v("passwd"), `${path.basename(n.dom)}:x:${process.getuid!()}:${process.getgid!()}::${n.dom}:/bin/bash\n`, { mode: 0o444 });

  // mapa skripte v Linini mapi je vezana neposredno: kar je v njej, ne potrebuje vaje
  const zunaj = (p: string) => !(n.linina && znotrajPoti(n.mapa, p, true));
  const [spreminja, ustvarja] = [n.spreminja.filter(zunaj), n.ustvarja.filter(zunaj)];
  for (const p of n.ustvarja) if (!zunaj(p)) await mkdir(p, { recursive: true });
  const bere = najmanjse([...n.bere.filter(zunaj), ...(n.linina ? [] : [n.mapa])]);
  const korenPoti: string[] = [];
  // posamezna datoteka: vaja je njena mapa z edino to datoteko, sicer je skripta kot mesta vezave ne bi mogla zamenjati ali preimenovati
  for (const p of spreminja) korenPoti.push((await lstat(p)).isDirectory() ? p : path.dirname(p));
  const nove = new Set<string>();
  for (const p of ustvarja) {
    let k = p;
    for (; !(await stanje(k)); k = path.dirname(k)) nove.add(k);
    // v mapi samo za branje bwrap ne more narediti mesta vezave: vaja se začne pri najbližji obstoječi mapi
    korenPoti.push(vKateri(bere, p) ? k : p);
  }
  const koreni = najmanjse(korenPoti).map((pot, i) => ({ pot, vaja: v(`k${i}`) }));
  if (koreni.some((k) => znotrajPoti(k.pot, n.dom, true))) zavrni(`${n.dom}: domače mape v celoti ne odpiram; podaj podmapo.`);
  const samoBere = bere.filter((p) => !vKateri(koreni.map((k) => k.pot), p));
  const cilji = [
    ...koreni.map((k) => ({ pot: k.pot, vezava: ["--bind", k.vaja, k.pot] })),
    ...samoBere.map((p) => ({ pot: p, vezava: ["--ro-bind", p, p] })),
    ...(n.linina ? [{ pot: n.mapa, vezava: ["--bind", n.mapa, n.mapa] }] : []),
  ].sort((a, b) => a.pot.length - b.pot.length);

  const skrivno = (p: string) => path.basename(p).startsWith(".") || odv.skrivnostno.test(path.basename(p));
  const skrij = (p: string, x: Vnos) => skrivno(p) || x.vrsta === "posebna" || vKateri(n.prepovedane, p);
  const jeCilj = new Set(cilji.map((c) => c.pot));
  const meja = odv.najvecVnosov ?? NAJVEC_VNOSOV;
  const r: Vaja = { koreni, prej: new Map(), velike: new Map(), nove, skriti: new Map(), linina: null, neberljivih: 0, mesta: new Set([...samoBere, ...n.prepovedane, n.program]), ukaz: [] };
  const maske: string[] = [];
  /** Vse, česar skripta v neposredno vezani mapi ne sme videti, prekrije; povezave ni treba (njen cilj je viden ali prekrit po svoji poti). */
  const prekrij = (skriti: Iterable<[string, Vnos]>, tuja: Pregled["tuja"], od: string, na: string) => {
    const slab = tuja.find((x) => znotrajPoti(od, x.pot, true) && x.pot !== od && (x.mapa || skrivno(x.pot)));
    if (slab) zavrni(`${vidniZnaki(slab.pot)}: imena ali vsebine ne morem prebrati, zato ne vem, ali je v njej kaj skritega. Podaj ožjo podmapo.`);
    for (const [p, x] of skriti) if (x.vrsta !== "povezava" && znotrajPoti(od, p, false)) maske.push("--ro-bind", v(x.vrsta === "mapa" ? "prazna" : "nic"), na + p.slice(od.length));
  };

  for (const c of [...samoBere, ...(n.linina ? [n.mapa] : [])]) {
    if (!(await lstat(c)).isDirectory()) continue;
    const p = await preglej(c, meja, { izpusti: (x) => jeCilj.has(x), skrij });
    prekrij(p.skriti, p.tuja, c, c);
    for (const [x, y] of p.skriti) r.skriti.set(x, y);
    r.neberljivih += p.tuja.length;
    if (n.linina && c === n.mapa) r.linina = p.vnosi;
  }

  // --- kopije
  const zahtevane = [...spreminja, ...ustvarja, ...bere];
  const vidno = (p: string) => zahtevane.some((q) => znotrajPoti(q, p, true) || znotrajPoti(p, q, false));
  const datoteke: Array<{ pot: string; vnos: Vnos; cilj: string; koren: string }> = [];
  const mape: Array<{ cilj: string; st: BigIntStats }> = [];
  const tuja: Pregled["tuja"] = [];
  for (const k of koreni) {
    await mkdir(k.vaja, { mode: 0o700 });
    const p: Pregled = (await stanje(k.pot)) ? await preglej(k.pot, meja, { izpusti: (x) => jeCilj.has(x) || !vidno(x), skrij }) : { vnosi: new Map(), skriti: new Map(), tuja: [] };
    for (const [x, y] of p.skriti) r.skriti.set(x, y);
    tuja.push(...p.tuja);
    r.neberljivih += p.tuja.length;
    for (const [x, y] of p.vnosi) {
      const cilj = k.vaja + x.slice(k.pot.length);
      if (y.vrsta === "datoteka") {
        datoteke.push({ pot: x, vnos: y, cilj, koren: k.pot });
        continue;
      }
      if (y.vrsta === "mapa") {
        await mkdir(cilj, { mode: Number(y.st.mode & 0o777n) | 0o700 });
        mape.push({ cilj, st: y.st });
      } else await symlink(y.cilj!, cilj);
      r.prej.set(x, y);
    }
  }
  const izvirniki: string[] = [];
  let ostane = Math.min(odv.mejaKopij ?? MEJA_KOPIJ, prosto - REZERVA);
  datoteke.sort((a, b) => Number(a.vnos.st.size - b.vnos.st.size));
  const zaKopijo = datoteke.filter((d) => (ostane -= Number(d.vnos.st.size)) >= 0);
  for (let i = 0; i < zaKopijo.length; i += 16) {
    await Promise.all(zaKopijo.slice(i, i + 16).map(async (d) => {
      const kopija = await kopirajVVajo(d.pot, d.vnos.st, d.cilj);
      if (kopija) r.prej.set(d.pot, { ...d.vnos, kopija });
      else r.neberljivih++;
    }));
  }
  for (const d of datoteke.slice(zaKopijo.length)) {
    const q = najmanjse(zahtevane.map((x) => (znotrajPoti(x, d.koren, true) ? d.koren : x))).find((x) => znotrajPoti(x, d.pot, true))!;
    if (!izvirniki.includes(q)) izvirniki.push(q);
    const cilj = `${IZVIRNIKI}/${izvirniki.indexOf(q)}${d.pot.slice(q.length)}`;
    await symlink(cilj, d.cilj);
    r.prej.set(d.pot, d.vnos);
    r.velike.set(cilj, d.pot);
  }
  for (const [i, q] of izvirniki.entries()) {
    prekrij(r.skriti, tuja, q, `${IZVIRNIKI}/${i}`);
    for (const c of cilji) if (znotrajPoti(q, c.pot, false)) maske.push("--ro-bind", v("prazna"), `${IZVIRNIKI}/${i}${c.pot.slice(q.length)}`);
  }
  for (const p of ustvarja) {
    const k = koreni.find((x) => znotrajPoti(x.pot, p, true))!;
    await mkdir(k.vaja + p.slice(k.pot.length), { recursive: true });
  }
  for (const m of mape.reverse()) await utimes(m.cilj, Number(m.st.atimeNs) / 1e9, Number(m.st.mtimeNs) / 1e9);
  if (maske.length > 3 * NAJVEC_MASK) zavrni(`V naštetih mapah je ${maske.length / 3} skritih datotek ali datotek s skrivnostmi (največ ${NAJVEC_MASK}); podaj ožje podmape.`);

  // --- ukaz: ovoj naloge, v njem pa namesto mape skripte moje vezave (kar je v ovoju za njo, npr. prepovedane mape, jih prekrije)
  const [mesto, rep] = [mestoMape(n.ovoj, n.mapa), n.ovoj.lastIndexOf("--chdir")];
  const [glava, zadaj] = [n.ovoj.slice(0, mesto), n.ovoj.slice(mesto + 3, rep)];
  const prazne = (a: string[]) => a.flatMap((x, i) => (x === "--tmpfs" ? [a[i + 1]!] : []));
  const paketi = path.join(n.dom, ".local", "lib");
  const pythonovi = (await readdir(paketi).catch(() => [])).filter((x) => /^python3(?:\.\d+)?$/.test(x)).map((x) => path.join(paketi, x, "site-packages"));
  // /dev/shm na disku: datoteke v tmpfs bi zasedle pomnilnik mimo vseh mej
  const moje: string[][] = [["--bind", v("tmp"), "/tmp"], ["--bind", v("dom"), n.dom], ["--bind", v("shm"), "/dev/shm"], ["--ro-bind", v("passwd"), "/etc/passwd"], ...NASTAVITVE_PROGRAMOV.map((p) => ["--ro-bind-try", p, p])];
  for (const p of pythonovi) if ((await realpath(p).catch(() => "")) === p) moje.push(["--ro-bind", p, p]);
  // Node zunaj sistema (/opt, ~/.nvm): samo program, nikoli njegova mapa
  for (const p of [n.program, n.prlimit]) if (!znotrajPoti("/usr", p, true)) moje.push(["--ro-bind", p, p]);
  moje.push(...cilji.map((c) => c.vezava), ...izvirniki.map((q, i) => ["--ro-bind", q, `${IZVIRNIKI}/${i}`]), maske, ["--ro-bind", v("skripta"), n.skripta]);
  // zapis zunaj naštetih map naj odpove, ne pa tiho izgine (ali polni pomnilnik): prazne mape peskovnika so samo za branje
  const pokrito = ["/tmp", n.dom, ...jeCilj];
  // v gnezdenem uporabniškem prostoru bi skripta priklopila svoj tmpfs (pomnilnik mimo mej); bwrap ga zapre od različice 0.8
  const zapri = ["--unshare-user", "--disable-userns"];
  const zaprt = await promisify(execFile)(glava[0]!, [...zapri, "--ro-bind", "/", "/", "/usr/bin/true"]).then(() => zapri, () => []);
  r.ukaz = [
    ...glava, ...zaprt, ...moje.flat(), ...zadaj,
    ...[...prazne(glava).filter((p) => !vKateri(pokrito, p)), ...prazne(zadaj), "/dev", "/"].flatMap((p) => ["--remount-ro", p]),
    // skripta je prvi proces prostora: ko konca, jedro ustavi vse njene otroke, preden se konča bwrap (nihče ne piše več v vajo)
    "--as-pid-1", "--chdir", n.mapa, "--",
    // nproc: jedro (od 5.14) šteje samo procese tega uporabniškega prostora, lastnikovih zunaj ne
    n.prlimit, `--data=${odv.pomnilnikProcesa ?? POMNILNIK_PROCESA}`, `--nproc=${odv.najvecProcesov ?? NAJVEC_PROCESOV}`, `--fsize=${NAJVEC_DATOTEKE}`, "--core=0",
    n.program, n.skripta, ...n.argumenti,
  ];
  return r;
}

/** Mesto vezave [mapa] v ovoju; brez nje je oblika ovoja neznana in skripta ne teče. */
function mestoMape(ovoj: string[], mapa: string): number {
  for (let i = ovoj.lastIndexOf("--chdir") - 3; i > 0; i--) if (/^--(?:ro-)?bind$/.test(ovoj[i]!) && ovoj[i + 1] === mapa && ovoj[i + 2] === mapa) return i;
  return zavrni("Peskovnika ni bilo mogoče pripraviti (neznan ovoj).");
}

/** Kopija natanko te datoteke (isti inode kot ob pregledu, brez povezave), z istim časom in pravicami; null = je ni mogoče prebrati. */
async function kopirajVVajo(pot: string, st: BigIntStats, cilj: string): Promise<BigIntStats | null> {
  const f = await odpriBrezPovezave(pot, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => null);
  if (!f) return null;
  try {
    const s = await f.stat({ bigint: true });
    if (s.dev !== st.dev || s.ino !== st.ino) return null;
    await copyFile(`/proc/self/fd/${f.fd}`, cilj, constants.COPYFILE_FICLONE);
    await chmod(cilj, Number(st.mode & 0o777n));
    await utimes(cilj, Number(st.atimeNs) / 1e9, Number(st.mtimeNs) / 1e9);
    return await lstat(cilj, { bigint: true });
  } finally {
    await f.close();
  }
}

/**
 * Pomnilnik procesa in vseh njegovih potomcev (B), tudi izmenjan na disk; Pss šteje skupne strani enkrat, preslikanih datotek (te jedro samo
 * sprosti) ne štejemo. Osirotele otroke prevzame prvi proces prostora, zato v drevesu nobeden ne manjka.
 * shortcut: vsebina memfd in cevi ni vidna (zanjo velja NAJMANJ_POMNILNIKA) in poraba med dvema preverbama lahko mejo preseže; to ujame obseg
 * systemd, brez njega (vsebnik, Linux brez systemd) ostane samo ta preverba.
 */
async function pomnilnik(pid: number): Promise<number> {
  const opravila = await readdir(`/proc/${pid}/task`).catch(() => []);
  const otroci = (await Promise.all(opravila.map((t) => readFile(`/proc/${pid}/task/${t}/children`, "utf8").catch(() => "")))).join(" ");
  const svoj = [...(await readFile(`/proc/${pid}/smaps_rollup`, "utf8").catch(() => "")).matchAll(/^(?:Pss_Anon|Pss_Shmem|SwapPss):\s+(\d+) kB/gm)];
  const tuji = await Promise.all(otroci.split(" ").filter(Boolean).map((x) => pomnilnik(Number(x))));
  return svoj.reduce((s, x) => s + 1024 * Number(x[1]), 0) + tuji.reduce((a, b) => a + b, 0);
}

/**
 * Teče v obsegu, a zunaj peskovnika: na fd 3 pove pot do memory.events in po koncu prepiše njeno vsebino (obseg izgine z zadnjim procesom,
 * pozneje tega ni več kje prebrati).
 */
const STRAZAR = 'IFS=: read -r _ _ c < /proc/self/cgroup; d="/sys/fs/cgroup$c/memory.events"; echo "$d" >&3; "$@" 3>&-; k=$?; while read -r v; do echo "$v"; done < "$d" >&3; exit $k';
/** Jedro je koga ustavilo zaradi meje tega obsega (`oom`); samo oom_kill pomeni, da je pomnilnika zmanjkalo računalniku. */
const nadMejo = (dogodki: string) => /^oom [1-9]/m.test(dogodki) && /^oom_kill [1-9]/m.test(dogodki);
type Meje = { pomnilnik: number; procesov: number };
/** Lasten obseg uporabniškega systemd z mejami za vse procese skupaj. Teče zunaj peskovnika, zato samo sistemski programi, ne PATH; setpriv: umre z Lino. */
const ukazObsega = (m: Meje, rokMs: number) => [
  "/usr/bin/setpriv", "--pdeathsig", "KILL", "/usr/bin/systemd-run", "--user", "--scope", "--quiet", "--collect", "--description=Lina: skripta",
  // Delegate: systemd ob prekoračitvi obsega ne ustavlja sam (privzeti OOMPolicy=stop ob drugi prekoračitvi s SIGKILL ustavi tudi stražarja)
  "-p", "Delegate=yes",
  // rezerva procesov: lupina in bwrap
  "-p", `MemoryMax=${m.pomnilnik}`, "-p", "MemorySwapMax=0", "-p", `TasksMax=${m.procesov + 16}`,
  // Varovalka pred zombie scope-i: ko procesna skupina umre s SIGKILL (rok/preklic/tek), scope pogosto ostane zataknen »active«
  // (prazen, cgroup.procs=0) in se ne poseke (--collect seka samo neaktivne); RuntimeMaxSec ga po roku+rezervi sam ustavi, da se ne kopiči.
  "-p", `RuntimeMaxSec=${Math.ceil(rokMs / 1000) + 30}`, "/bin/sh", "-c", STRAZAR, "lina",
];
let poskusObsega: { izid: Promise<boolean>; cas: number } | null = null;
/** Ali obseg z mejo pomnilnika tu zares deluje. Uspeh velja do konca procesa, neuspeh minuto (poskus lahko zamudi zaradi obremenitve, kot omejitevEnote). */
async function obsegDeluje(): Promise<boolean> {
  if (!poskusObsega || (!(await poskusObsega.izid) && Date.now() - poskusObsega.cas > 60_000))
    poskusObsega = { cas: Date.now(), izid: pozeniVPeskovniku(["/usr/bin/true"], "/", 2000, new AbortController().signal, async () => null, { pomnilnik: GB, procesov: 1 }).then((t) => t.koda === 0 && /^oom_kill 0$/m.test(t.dogodki)) };
  return poskusObsega.izid;
}

type Prekoracitev = "disk" | "datoteke" | "pomnilnik" | "racunalnik";
type Tek = { koda: number | null; signal: string | null; ustavil: "rok" | "preklic" | "izpis" | Prekoracitev | null; napaka: string; ms: number; izpis: string; napake: string; /** Kar je sporočil STRAZAR; prazno = obsega ni bilo. */ dogodki: string };

function pozeniVPeskovniku(ukaz: string[], dom: string, rokMs: number, signal: AbortSignal, nadzor: (pid: number) => Promise<Prekoracitev | null>, obseg: Meje | null): Promise<Tek> {
  return new Promise((koncaj) => {
    const zacetek = Date.now();
    const kosi: [Buffer[], Buffer[], Buffer[]] = [[], [], []];
    let ustavil: Tek["ustavil"] = null, bajtov = 0, napaka = "";
    const okolje = { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: dom, LANG: "C.UTF-8", PYTHONDONTWRITEBYTECODE: "1", PYTHONUNBUFFERED: "1" };
    // vodilo seje potrebuje samo systemd-run: od obsega naprej je okolje natanko isto kot brez njega
    const cel = obseg ? [...ukazObsega(obseg, rokMs), "/usr/bin/env", "-i", ...Object.entries(okolje).map((x) => x.join("=")), ...ukaz] : ukaz;
    const { XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env;
    const p = spawn(cel[0]!, cel.slice(1), {
      cwd: "/", detached: true, stdio: ["ignore", "pipe", "pipe", ...(obseg ? ["pipe" as const] : [])],
      env: obseg ? { ...okolje, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } : okolje,
    });
    // cela skupina: --die-with-parent z bwrap ustavi prvi proces prostora, jedro pa vse druge
    const ustavi = (zakaj: NonNullable<Tek["ustavil"]>) => {
      ustavil ??= zakaj;
      if (p.pid) try { process.kill(-p.pid, "SIGKILL"); } catch { /* je že končal */ }
    };
    const preklic = () => ustavi("preklic");
    const rok = setTimeout(() => ustavi("rok"), rokMs);
    let preverjam = false;
    const preverba = setInterval(() => {
      if (preverjam) return;
      preverjam = true;
      // ustavljen je morda samo otrok, skripta pa dela naprej
      const pot = /^(.+)\n/.exec(Buffer.concat(kosi[2]).toString("utf8"))?.[1];
      const prekoracen = pot ? readFile(pot, "utf8").then(nadMejo, () => false) : Promise.resolve(false);
      void prekoracen.then((x) => (x ? "pomnilnik" : nadzor(p.pid ?? 0))).then((x) => x && ustavi(x), () => undefined).finally(() => (preverjam = false));
    }, 500);
    signal.addEventListener("abort", preklic);
    if (signal.aborted) preklic();
    for (const [i, tok] of (p.stdio.slice(1) as Readable[]).entries()) {
      tok.on("data", (b: Buffer) => {
        if ((bajtov += b.length) > NAJVEC_IZPISA) ustavi("izpis");
        else kosi[i]!.push(b);
      });
    }
    p.on("error", (e: NodeJS.ErrnoException) => (napaka = e.code ?? "napaka"));
    p.on("close", (koda, sig) => {
      clearTimeout(rok);
      clearInterval(preverba);
      signal.removeEventListener("abort", preklic);
      const [izpis, napake, dogodki] = kosi.map((x) => Buffer.concat(x).toString("utf8")) as [string, string, string];
      if (nadMejo(dogodki)) ustavil ??= "pomnilnik";
      if (obseg && !dogodki && !sig) napaka ||= "obseg systemd";
      koncaj({ koda, signal: sig, ustavil, napaka, ms: Date.now() - zacetek, izpis, napake, dogodki });
    });
  });
}

/** Kar je skripta v vaji spremenila; pri lastniku od tega še ni nič. Poti so izvirne, vrednosti v `nove` in `spremenjene` so datoteke v vaji. */
type Razlike = { pari: Par[]; mape: string[]; nove: Map<string, Vnos & { vaja: string }>; spremenjene: Map<string, Vnos & { vaja: string }>; brisanja: string[]; ne: string[]; samoPodatki: number };

async function poisciRazlike(v: Vaja, meja: number, smeSpremeniti: (p: string) => boolean): Promise<Razlike> {
  const r: Razlike = { pari: [], mape: [], nove: new Map(), spremenjene: new Map(), brisanja: [], ne: [], samoPodatki: 0 };
  const zdaj = new Map<string, Vnos & { vaja: string }>();
  for (const k of v.koreni) {
    const p = await preglej(k.vaja, 2 * meja, { nasa: true });
    for (const [x, y] of p.vnosi) zdaj.set(k.pot + x.slice(k.vaja.length), { ...y, vaja: x });
    for (const x of p.tuja) r.ne.push(`${k.pot + x.pot.slice(k.vaja.length)}: ime ni veljaven UTF-8 ali je pot predolga`);
  }
  const poIno = new Map<bigint, string>();
  for (const [p, x] of v.prej) if (x.kopija) poIno.set(x.kopija.ino, p);
  const izvor = (x: Vnos) => (x.vrsta === "datoteka" ? poIno.get(x.st.ino) : x.vrsta === "povezava" ? v.velike.get(x.cilj!) : undefined);
  const naMestu = (p: string) => {
    const z = zdaj.get(p);
    return !!z && izvor(z) === p;
  };
  const zgostitve = new Map<string, Promise<string>>();
  const zg = (p: string) => zgostitve.get(p) ?? zgostitve.set(p, zgostitev(p)).get(p)!;
  // inode ni dovolj (sproščenega dobi druga datoteka, datum pa skripta lahko vrne): odloča vsebina
  const enaki = async (z: Vnos & { vaja: string }, p: string) => z.st.size === v.prej.get(p)?.st.size && (await Promise.all([zg(z.vaja), zg(p)]).then(([a, b]) => a === b, () => false));

  const drugiPodatki = (z: Vnos, prej: Vnos & { kopija?: BigIntStats }) => Number(!!prej.kopija && (z.st.mtimeNs !== prej.kopija.mtimeNs || z.st.mode !== prej.kopija.mode));

  const premaknjeni = new Map<string, string>();
  let ostale: string[] = [];
  for (const [p, z] of zdaj) {
    if (z.vrsta === "mapa") {
      if (!v.nove.has(p) && !(await stanje(p))) r.mape.push(p);
      continue;
    }
    // mesto maske, ki ga je v vaji naredil bwrap
    if (z.vrsta === "datoteka" && !z.st.size && v.skriti.has(p)) continue;
    const od = izvor(z), prej = v.prej.get(p);
    if (od === p && (z.vrsta === "povezava" || z.st.ctimeNs === prej!.kopija!.ctimeNs)) continue;
    if (od !== undefined && od !== p && !naMestu(od) && !premaknjeni.has(od) && smeSpremeniti(od) && (z.vrsta === "povezava" || (await enaki(z, od)))) premaknjeni.set(od, p);
    else if (z.vrsta === "datoteka") ostale.push(p);
    else if (z.vrsta === "posebna") r.ne.push(`${p}: posebna datoteka (cev, vtičnica)`);
    else if (od !== undefined) r.ne.push(`${p}: velika datoteka je v vaji samo povezava; prenese se le premik izvirnika iz mape v spreminja`);
    else if (prej?.vrsta !== "povezava" || prej.cilj !== z.cilj) r.ne.push(`${p}: simbolna povezava`);
  }
  // premik med mapama je v peskovniku kopija in izbris: ista vsebina pod novim imenom, stare poti ni več (najprej isto ime)
  const manjkajo = new Map<bigint, string[]>();
  for (const [p, x] of v.prej) if (x.vrsta === "datoteka" && !zdaj.has(p) && !premaknjeni.has(p) && smeSpremeniti(p)) manjkajo.set(x.st.size, [...(manjkajo.get(x.st.size) ?? []), p]);
  const neznane: string[] = [];
  for (const p of ostale) {
    const kandidati = (manjkajo.get(zdaj.get(p)!.st.size) ?? []).filter((x) => !premaknjeni.has(x)).sort((a, b) => Number(path.basename(b) === path.basename(p)) - Number(path.basename(a) === path.basename(p)));
    let od: string | undefined;
    for (const x of kandidati) if (await enaki(zdaj.get(p)!, x)) { od = x; break; }
    if (od) premaknjeni.set(od, p);
    else neznane.push(p);
  }
  ostale = neznane;
  // cilj, na katerem ostane druga izvirna datoteka, ni premik, ampak sprememba njene vsebine (izvirnik ostane kot želeno brisanje)
  for (let znova = true; znova; ) {
    znova = false;
    for (const [od, p] of premaknjeni) {
      if (!v.prej.has(p) || premaknjeni.has(p)) continue;
      premaknjeni.delete(od);
      ostale.push(p);
      znova = true;
    }
  }
  for (const p of ostale) {
    const z = zdaj.get(p)!, prej = v.prej.get(p);
    if (z.vrsta !== "datoteka") r.ne.push(`${p}: velika datoteka je v vaji samo povezava in ne more zamenjati druge`);
    else if (!prej || premaknjeni.has(p)) r.nove.set(p, z);
    else if (prej.vrsta !== "datoteka") r.ne.push(`${p}: na tem mestu je ${prej.vrsta}`);
    else if (await enaki(z, p)) r.samoPodatki += drugiPodatki(z, prej);
    else r.spremenjene.set(p, z);
  }
  for (const [p, x] of v.prej) if (!zdaj.has(p) && !premaknjeni.has(p)) r.brisanja.push(x.vrsta === "mapa" ? `${p}/` : p);
  for (const [iz, na] of premaknjeni) {
    r.pari.push({ iz, v: na });
    r.samoPodatki += drugiPodatki(zdaj.get(na)!, v.prej.get(iz)!);
  }
  return r;
}

type Prenos = { premaknjene: string[]; nove: string[]; spremenjene: string[]; mape: string[]; ne: string[]; odvzetih: number; pravic: number; okrnjenih: number; kopij: number; izrinjenih: number };

/**
 * Česa bi datoteka z novo vsebino izgubila vsaj polovico (null = ničesar). Nad 4 MB in pri binarni datoteki odloča samo velikost.
 * Vrstice štejejo po številu, vsebina po besedah: sprememba v vsaki vrstici (ločilo, zamik, nov stolpec) ni izguba, tuja vsebina enake
 * velikosti pa je. V besedah štejejo samo znaki ASCII: tudi drugo kodiranje (podnapisi iz windows-1250 v UTF-8) ni izguba.
 */
async function izguba(stara: string, nova: string): Promise<string | null> {
  const [a, b] = await Promise.all([lstat(stara), lstat(nova)]);
  if (!a.size) return null;
  if (2 * b.size <= a.size) return "bajtov";
  if (Math.max(a.size, b.size) > NAJVEC_PRIMERJAVE) return null;
  const [s, n] = await Promise.all([readFile(stara), readFile(nova)]);
  if (s.includes(0)) return null;
  const [prej, zdaj] = [s, n].map((x) => x.toString("utf8").toLowerCase()) as [string, string];
  const vrstic = (x: string) => x.split(/[\r\n]+/).filter((v) => v.trim()).length;
  if (vrstic(prej) && 2 * vrstic(zdaj) <= vrstic(prej)) return "vrstic";
  const besede = (x: string): string[] => x.match(/[a-z0-9]+/g) ?? [];
  const prejsnje = besede(prej), ostanek = new Map<string, number>();
  for (const x of besede(zdaj)) ostanek.set(x, (ostanek.get(x) ?? 0) + 1);
  let manjka = 0;
  for (const x of prejsnje) {
    const kolikokrat = ostanek.get(x) ?? 0;
    if (kolikokrat) ostanek.set(x, kolikokrat - 1);
    else manjka++;
  }
  // ena sama beseda je vrednost (števec, ime): nova je sprememba, ne izguba
  return prejsnje.length > 1 && 2 * manjka > prejsnje.length ? "besed" : null;
}

const POKAZI = "lastnik mora skripto prej videti: če je to naročeno, pokliči orodje znova s skrajsa: true";
/**
 * Kar neposredni zapis vedno vpraša: datoteka, ki jo sistem zažene sam ali ob kliku, in vsebina, ki prenese in požene tujo kodo. null = običajna.
 * `prej`: datoteka je že bila tam; če je bila sumljiva, šteje samo, kar je v njej novega.
 */
async function zagonska(p: string, vaja: string, prej?: string): Promise<string | null> {
  if (ZAGONSKA.test(p)) return `zagonska datoteka; ${POKAZI}`;
  // shortcut: kosa se prekrivata za 2000 bajtov; prenos in zagon, ki sta dlje narazen kot en kos, nista prepoznana. Nadgradi, ko bo podpis bral tok.
  async function* kosi(pot: string): AsyncGenerator<string> {
    const f = await odpriBrezPovezave(pot, constants.O_RDONLY | constants.O_NONBLOCK), b = Buffer.alloc(1_000_000);
    try {
      for (let od = 0, n = b.length; n === b.length; od += n - 2_000) {
        n = (await f.read(b, 0, b.length, od)).bytesRead;
        // ničelni bajti (tudi UTF-16) besedila ne skrijejo: lupina ga izvede kljub njim
        yield b.toString("utf8", 0, n).replaceAll("\0", "");
      }
    } finally { await f.close(); }
  }
  const sumljiva = async (pot: string, stare?: Set<string>): Promise<boolean> => {
    for await (const kos of kosi(pot)) if (sumljivZapis({ vsebina: stare ? kos.split("\n").filter((x) => !stare.has(x)).join("\n") : kos }, p).length) return true;
    return false;
  };
  if (!(await sumljiva(vaja))) return null;
  if (prej && (await sumljiva(prej))) {
    const stare = new Set<string>();
    for await (const kos of kosi(prej)) for (const x of kos.split("\n")) stare.add(x);
    if (!(await sumljiva(vaja, stare))) return null;
  }
  return `vsebina prenese in požene tujo kodo ali je zakrita; ${POKAZI}`;
}

/** Razlika gre k lastniku: najprej premiki (sprostijo imena), nato nove mape in datoteke, na koncu spremembe. Vsaka stvar zase; razlog neuspeha je v `ne`. */
async function prenesi(root: string, v: Vaja, r: Razlike, vaja: string, n: Nacrt, k: KontekstOrodja, dovoli: OdvPremikov["dovoli"], videl: boolean): Promise<Prenos> {
  const o: Prenos = { premaknjene: [], nove: [], spremenjene: [], mape: [], ne: [...r.ne], odvzetih: 0, pravic: 0, okrnjenih: 0, kopij: 0, izrinjenih: 0 };
  const hex = randomBytes(8).toString("hex");
  const smeNovo = (p: string) => vKateri([...n.spreminja, ...n.ustvarja], p);
  const vNalogah = path.join(n.dom, "Lina-naloge");
  const zakaj = (e: unknown) => ((e as NodeJS.ErrnoException)?.code ? `ni uspelo (${(e as NodeJS.ErrnoException).code})` : e instanceof Error ? e.message : "ni uspelo");
  const ustavljeno = async (): Promise<string | null> => (k.signal.aborted ? "naloga je bila prekinjena" : (await ustavljenoVse(root)) ? "lastnik je ustavil vse (»Ustavi vse«)" : null);
  /** Presoja tik pred vsakim zapisom, kot v premiki.server.ts; null = sme. */
  const ovira = async (p: string): Promise<string | null> => {
    const u = await ustavljeno();
    if (u) return u;
    if (!smeNovo(p)) return "ni v mapah iz spreminja ali ustvarja";
    const d = await dovoli(p, true);
    if ("napaka" in d) return d.napaka;
    if (d.pot !== p) return `pot vodi prek povezave; prava pot je ${d.pot}`;
    const z = await presodiSPotmi(root, "pozeni_skripto", "", { pisePoti: [p] });
    return z.odlocitev === "dovoli" ? null : besediloPresoje(z);
  };

  // --- premiki izvirnikov
  const cakajo = new Map<string, Par>(); // trenutna pot → par
  const cilji = new Set<string>();
  for (const x of r.pari) {
    if (!smeNovo(x.v)) o.ne.push(`${x.iz} → ${x.v}: cilj ni v mapah iz spreminja ali ustvarja`);
    else if (!videl && ZAGONSKA.test(x.v) && !ZAGONSKA.test(x.iz)) o.ne.push(`${x.iz} → ${x.v}: zagonska datoteka; ${POKAZI}`);
    else if (!enakoStanje(await stanje(x.iz), v.prej.get(x.iz)!.st)) o.ne.push(`${x.iz} → ${x.v}: izvirnik se je med tekom spremenil`);
    else cakajo.set(x.iz, x);
  }
  const ni = (iz: string, razlog: string) => {
    const x = cakajo.get(iz)!;
    o.ne.push(`${x.iz} → ${x.v}: ${razlog}${iz === x.iz ? "" : `; datoteka je zdaj ${iz}`}`);
    cakajo.delete(iz);
  };
  let zaman = 0, zadnji = "";
  for (let krog = 0; cakajo.size; krog++) {
    // dva sklopa brez enega samega premika: ne gre za posamezen par (npr. dnevnika ni mogoče zapisati)
    const u = (await ustavljeno()) ?? (zaman > 1 ? zadnji : null);
    if (u) {
      for (const iz of [...cakajo.keys()]) ni(iz, u);
      break;
    }
    // najprej pari s prostim ciljem; sami krogi (a ↔ b): prva datoteka se umakne na začasno ime, ki ga lastnik vidi
    let sklop: Par[] = [...cakajo].filter(([, x]) => !cakajo.has(x.v)).slice(0, NAJVEC_PAROV).map(([iz, x]) => ({ iz, v: x.v }));
    const umik = !sklop.length;
    if (umik) {
      const iz = cakajo.keys().next().value!;
      sklop = [{ iz, v: path.join(path.dirname(iz), `lina-zamenjava-${hex}-${krog}${path.extname(iz)}`) }];
    }
    const dobri: Par[] = [];
    for (const x of sklop) {
      const p = await preveriPremike(root, [x], true, dovoli);
      if ("napaka" in p) ni(x.iz, p.napaka.replace(/^Par 1: | Nic ni premaknjeno\.$/g, ""));
      else dobri.push(x);
    }
    if (!dobri.length) continue;
    const izid = await premakni(root, dobri, { nalogaId: k.nalogaId, klicId: k.klicId ?? "", ustvariMape: true, signal: k.signal }, { dovoli });
    let padel = false, premaknjenih = 0;
    for (const x of dobri) {
      // resnica je na disku: premaknjena je, ko je na cilju in je na stari poti ni več
      if ((await stanje(x.v)) && !(await stanje(x.iz))) {
        const par = cakajo.get(x.iz)!;
        premaknjenih++;
        cakajo.delete(x.iz);
        if (umik) cakajo.set(x.v, par);
        else o.premaknjene.push(`${par.iz} → ${par.v}`);
      } else if (!padel) {
        padel = true;
        zadnji = izid.ok ? "ni na cilju" : izid.napaka.split("\n")[0]!.replace(/^(?:DELNO PREMAKNJENO: \d+ od \d+\.|Nic ni premaknjeno\.) /, "");
        ni(x.iz, zadnji);
      }
    }
    zaman = premaknjenih ? 0 : zaman + 1;
  }

  // --- nove mape in datoteke
  for (const p of r.mape) {
    if (await stanje(p)) continue; // naredil jo je premik
    const razlog = await ovira(p);
    if (razlog) o.ne.push(`${p}/: ${razlog}`);
    else await mkdir(p, { recursive: true }).catch((e) => o.ne.push(`${p}/: ${zakaj(e)}`));
  }
  const naMestuJe = async (p: string) => {
    if ((await realpath(path.dirname(p))) !== path.dirname(p)) throw new Error("mapa je medtem postala povezava");
  };
  for (const [i, [p, z]] of [...r.nove].entries()) {
    try {
      const razlog = (await ovira(p)) ?? (videl ? null : await zagonska(p, z.vaja));
      if (razlog) throw new Error(razlog);
      await mkdir(path.dirname(p), { recursive: true });
      await naMestuJe(p);
      let vir = z.vaja;
      // dve imeni ene datoteke bi bili tudi pri lastniku ena datoteka: vsako ime dobi svojo
      if (z.st.nlink > 1n) await copyFile(z.vaja, (vir = path.join(vaja, `n${i}`)));
      const izvrsna = !!(z.st.mode & 0o111n) && !znotrajPoti(vNalogah, p, false);
      await chmod(vir, (Number(z.st.mode) & (izvrsna ? 0o666 : 0o777)) | 0o600);
      await utimes(vir, Number(z.st.atimeNs) / 1e9, Number(z.st.mtimeNs) / 1e9);
      await premakniEno(vir, p, path.join(path.dirname(vir), `.lina-premik-${hex}-${i}`), await lstat(vir, { bigint: true }), {}, k.signal);
      o.nove.push(p);
      if (izvrsna) o.odvzetih++;
    } catch (e) {
      o.ne.push(`${p}: ${zakaj(e)}`);
    }
  }
  for (const p of [...v.nove, ...r.mape].sort()) if (await stanje(p)) o.mape.push(`${p}/`);

  // --- spremembe obstoječih
  const vShrambi = async () => new Set(r.spremenjene.size ? (await seznamKopij(root).catch(() => [])).map((x) => x.id) : []);
  const prejsnje = await vShrambi(), kopije: string[] = [];
  for (const [p, z] of r.spremenjene) {
    const zac = path.join(path.dirname(p), `.lina-zapis.${randomBytes(6).toString("hex")}`);
    const izvirnik = v.prej.get(p)!.st;
    try {
      if (!vKateri(n.spreminja, p)) throw new Error("obstoječa datoteka ni v spreminja; ustvarja dovoli samo nove");
      const razlog = await ovira(p);
      if (razlog) throw new Error(razlog);
      const spremenjen = "izvirnik se je med tekom spremenil in ostane, kakršen je";
      if (!enakoStanje(await stanje(p), izvirnik)) throw new Error(spremenjen);
      // že prej zagonska ali sumljiva vsebina ni nova: takrat vpraša samo sprememba zagonske datoteke
      const nova = videl ? null : await zagonska(p, z.vaja, p);
      if (nova) throw new Error(nova);
      const manj = videl ? null : await izguba(p, z.vaja);
      if (manj) {
        o.okrnjenih++;
        throw new Error(`izgubila bi vsaj polovico ${manj}`);
      }
      const kopija = await kopijaPredPrepisom(root, p, "pozeni_skripto");
      if (!kopija.ok || !kopija.id) throw new Error(`brez kopije prejšnje različice ni prepisa: ${kopija.ok ? "datoteke ni več" : kopija.napaka}`);
      await naMestuJe(p);
      await chmod(z.vaja, 0o600); // kopija dobi pravice vira: do zadnjega koraka je ne bere nihče drug
      await copyFile(z.vaja, zac, constants.COPYFILE_EXCL);
      const f = await odpriBrezPovezave(zac, constants.O_RDONLY);
      await f.sync().finally(() => f.close());
      await chmod(zac, Number(izvirnik.mode & 0o7777n));
      await utimes(zac, Number(z.st.atimeNs) / 1e9, Number(z.st.mtimeNs) / 1e9);
      if (k.signal.aborted) throw new Error("naloga je bila prekinjena");
      if (!enakoStanje(await stanje(p), izvirnik)) throw new Error(spremenjen);
      // shortcut: med preverbo in rename ostane okno ene operacije; nadgradi z renameat2(EXCHANGE), ko ga ima Node (kopija prejšnje je shranjena)
      await zamenjajDatoteko(zac, p);
      o.spremenjene.push(p);
      kopije.push(kopija.id);
      if (z.st.mode !== (v.prej.get(p)!.kopija ?? izvirnik).mode) o.pravic++;
    } catch (e) {
      await unlink(zac).catch(() => undefined);
      o.ne.push(`${p}: ${zakaj(e)}`);
    }
  }
  const potem = await vShrambi();
  o.kopij = kopije.filter((x) => potem.has(x)).length;
  o.izrinjenih = [...prejsnje].filter((x) => !potem.has(x)).length;
  return o;
}

const vrstica = (p: string) => vidniZnaki(p).replace(/[\n\t]/g, (c) => (c === "\n" ? "\\n" : "\\t"));
const seznam = (naslov: string, poti: string[]): string[] =>
  poti.length ? [`${naslov}: ${poti.length}\n${poti.slice(0, NAJVEC_POTI_V_IZIDU).map((p) => `- ${vrstica(p)}`).join("\n")}${poti.length > NAJVEC_POTI_V_IZIDU ? `\n(in še ${poti.length - NAJVEC_POTI_V_IZIDU})` : ""}`] : [];
/** Začetek in konec izpisa; skrivnosti se zakrijejo pred rezanjem, da rez ne pusti polovice žetona. */
function kratko(s: string, meja: number): string {
  if (s.length <= meja) return zakrijZnaneSkrivnosti(s).slice(0, meja);
  const pol = Math.floor(meja / 2);
  return `${zakrijZnaneSkrivnosti(s.slice(0, 3 * pol)).slice(0, pol)}\n[… izpuščeno, cel izpis ima ${s.length} znakov …]\n${zakrijZnaneSkrivnosti(s.slice(-3 * pol)).slice(-pol)}`;
}

/** En resničen stavek o koncu skripte; `null` v drugem polju = uspeh. */
function stavekKonca(t: Tek, rokS: number): { uspeh: boolean; stavek: string } {
  const cas = `${(t.ms / 1000).toFixed(1).replace(".", ",")} s`;
  const ne = (stavek: string) => ({ uspeh: false, stavek });
  if (t.napaka) return ne(`Peskovnika ni bilo mogoče zagnati (${t.napaka}); skripta ni tekla.`);
  if (t.ustavil === "rok") return ne(`Skripta je bila ustavljena, ker je presegla rok ${rokS} s.`);
  if (t.ustavil === "preklic") return ne(`Naloga je bila prekinjena, zato je skripta ustavljena po ${cas}.`);
  if (t.ustavil === "izpis") return ne(`Skripta je bila ustavljena po ${cas}, ker je izpisala več kot 5 MB.`);
  if (t.ustavil === "disk") return ne(`Skripta je bila ustavljena po ${cas}, ker je na disku zmanjkovalo prostora (manj kot ${NAJMANJ_PROSTO / GB} GB prostega ali več kot ${NAJVEC_RASTI / GB} GB nove porabe).`);
  if (t.ustavil === "datoteke") return ne(`Skripta je bila ustavljena po ${cas}, ker je med tekom na disku nastalo več kot ${NAJVEC_DATOTEK} novih datotek in map.`);
  if (t.ustavil === "pomnilnik") return ne(`Skripta je bila ustavljena po ${cas}, ker je porabila preveč pomnilnika (vsi njeni procesi skupaj več kot ${POMNILNIK_SKUPAJ / GB} GB).`);
  if (t.ustavil === "racunalnik") return ne(`Skripta je bila ustavljena po ${cas}, ker je računalniku zmanjkalo pomnilnika (na voljo manj kot ${NAJMANJ_POMNILNIKA / 1024 ** 2} MB).`);
  if (t.signal) return ne(`Peskovnik skripte je bil ubit (${t.signal}) po ${cas}.`);
  if (t.koda === 0) return { uspeh: true, stavek: `Skripta je končala z izhodno kodo 0 (${cas}).` };
  const sig = Object.entries(sistem.signals).find(([, s]) => 128 + s === t.koda)?.[0];
  if (sig) return ne(`Skripta NI uspela: izhodna koda ${t.koda} (${cas}), kar pomeni ubit proces (${sig}${sig === "SIGXFSZ" ? `: datoteka nad ${NAJVEC_DATOTEKE / GB} GB` : ""}).`);
  if (/^bwrap: /.test(t.napake)) return ne(`Peskovnik je javil napako in skripta najbrž ni tekla (izhodna koda ${t.koda}). Ali zaščita bwrap na tem računalniku deluje, pokaže Domov.`);
  return ne(`Skripta NI uspela: izhodna koda ${t.koda} (${cas}).`);
}

export function orodjaSkript(root: string, dovoljenaPot: PreveriPot, odv: OdvisnostiSkript = {}): OrodjeOrkestratorja[] {
  const prosto = odv.prosto ?? (async (m: string) => statfs(m).then((s) => s.bavail * s.bsize));
  const naVoljo = odv.naVoljo ?? (async () => 1024 * Number(/^MemAvailable:\s+(\d+) kB/m.exec(await readFile("/proc/meminfo", "utf8"))![1]));
  /** Zgostitev skripte, ki jo je lastnik videl v vprašanju (prazna = predogleda ni bilo). Na disku: vprašanje preživi ponovni zagon Line. */
  const videnaPot = async (k: { nalogaId: string; klicId?: string }) =>
    path.join(await realpath(root), VAJE, `videna-${createHash("sha256").update(`${k.nalogaId}/${k.klicId ?? ""}`).digest("hex").slice(0, 32)}`);

  /** Kar lastnik vidi v vprašanju. */
  const prikaz = (n: Nacrt): string => {
    const poti = (naslov: string, p: string[]) => `${naslov}: ${p.length ? p.map(vrstica).join(", ") : "nič"}`;
    return [
      `Skripta: ${vrstica(n.skripta)}`,
      `Argumenti: ${n.argumenti.length ? n.argumenti.map((x) => vrstica(JSON.stringify(x))).join(" ") : "brez"}`,
      poti("Bere", n.bere), poti("Sme spremeniti", n.spreminja), poti("Nove datoteke v", n.ustvarja),
      n.linina ? `Neposredno piše v svojo mapo: ${vrstica(n.mapa)}` : `Svojo mapo samo bere: ${vrstica(n.mapa)}`,
      `Rok: ${n.rokS} s, brez omrežja; v lastnikovih mapah se nič ne izbriše.`,
      ...(n.skrajsa ? ["Krajšanje: datoteke smejo izgubiti več kot polovico vsebine (prejšnje različice ostanejo shranjene)."] : []),
      `Vsebina skripte:\n${vidniZnaki(n.vsebina.toString("utf8"))}`,
    ].join("\n");
  };

  /** Cela preverba pred vprašanjem in pred zagonom; vrže Zavrnitev z razlogom in potjo. */
  const nacrt = async (a: Record<string, unknown>): Promise<Nacrt> => {
    if (jeWindows(odv.platforma)) zavrni("Skripte tečejo samo v peskovniku (bubblewrap), ki ga na Windows ni.");
    if (!odv.skrivnostno || !odv.smePremik) zavrni("Orodje nima pravil za poti (napaka registracije).");
    const nizi = (ime: string, najvec: number, dolzina: number): string[] => {
      const v = a[ime] ?? [];
      return Array.isArray(v) && v.length <= najvec && v.every((x) => typeof x === "string" && x.length <= dolzina && !x.includes("\0")) ? (v as string[]) : zavrni(`${ime}: seznam največ ${najvec} nizov, vsak do ${dolzina} znakov in brez znaka NUL.`);
    };
    const argumenti = nizi("argumenti", 20, 500);
    const rokS = a.rok_s ?? 120;
    if (typeof rokS !== "number" || !Number.isInteger(rokS) || rokS < 1 || rokS > 600) return zavrni("rok_s: celo število od 1 do 600.");
    const dom = await realpath(homedir());
    const pot = async (surova: unknown, nacin: "beri" | "pisi"): Promise<string> => {
      const p = typeof surova === "string" && surova.length > 1 ? surova.replace(/\/+$/, "") : surova;
      const d = await dovoljenaPot(root, p, nacin, { ustvariMape: true });
      if ("napaka" in d) return zavrni(`${vrstica(String(surova)).slice(0, 600)}: ${d.napaka}`);
      // skripta uporabi zapisano pot, zato mora biti enaka razrešeni
      if (d.pot !== p) return zavrni(`${vrstica(String(surova)).slice(0, 600)}: pot vodi prek povezave ali ni zapisana natančno; prava pot je ${d.pot} (uporabi jo tudi v skripti).`);
      if (znotrajPoti(d.pot, dom, true)) return zavrni(`${d.pot}: domače mape v celoti ne odpiram; naštej podmape.`);
      if (nacin === "beri") return d.pot;
      const s = await odv.smePremik!(d.pot, true);
      return "napaka" in s ? zavrni(`${d.pot}: ${s.napaka}`) : d.pot;
    };
    const skripta = await pot(a.pot, "beri");
    const ime = PROGRAMI[path.extname(skripta).toLowerCase()];
    if (!ime) return zavrni(`${skripta}: poganjam samo ${Object.keys(PROGRAMI).join(", ")}.`);
    const podatki = await realpath(root);
    if (znotrajPoti(podatki, skripta, true)) return zavrni(`${skripta}: skripta v mapi podatkov Line ali iz zunanje kode se ne požene.`);
    const mapa = await pot(path.dirname(skripta), "beri");
    const poti = async (kateri: string, nacin: "beri" | "pisi") => {
      const r: string[] = [];
      for (const x of nizi(kateri, 10, 4096)) r.push(await pot(x, nacin));
      return r;
    };
    const [bere, spreminja, ustvarja] = [await poti("bere", "beri"), await poti("spreminja", "pisi"), await poti("ustvarja", "pisi")];
    for (const p of spreminja) {
      const s = await stanje(p);
      if (!s) return zavrni(`${p}: ne obstaja. Za nove datoteke podaj mapo v ustvarja.`);
      if (!s.isFile() && !s.isDirectory()) return zavrni(`${p}: ni navadna datoteka ali mapa.`);
    }
    for (const p of ustvarja) {
      const s = await stanje(p);
      if (s ? !s.isDirectory() : /\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,5}$/i.test(p)) return zavrni(`${p}: ustvarja sprejme mapo, ne datoteke; podaj ${path.dirname(p)}.`);
    }
    const f = await odpriBrezPovezave(skripta, constants.O_RDONLY | constants.O_NONBLOCK).catch((e: NodeJS.ErrnoException) => zavrni(`${skripta}: skripte ni mogoče prebrati (${e.code}).`));
    let vsebina: Buffer;
    try {
      const s = await f.stat();
      if (!s.isFile() || s.size > NAJVEC_SKRIPTE) return zavrni(`${skripta}: skripta mora biti navadna datoteka do ${NAJVEC_SKRIPTE} bajtov (lastnik vidi celo).`);
      vsebina = await f.readFile();
    } finally {
      await f.close();
    }
    const { najdiNaPoti, ovojPeskovnikaZaMapo } = await import("./claude-naloge.server.ts");
    const lokacija = mapa.startsWith(path.join(dom, "Lina-naloge") + path.sep);
    const ovoj = await ovojPeskovnikaZaMapo(root, { najdi: odv.najdi, platforma: odv.platforma }, mapa, { skrijDom: dom, samoBranje: !lokacija, minimalno: true });
    if (!ovoj) return zavrni("Peskovnik (bubblewrap, bwrap) ni na voljo, zato se skripta ne požene. Na Linuxu ga lastnik namesti z ukazom: sudo apt install bubblewrap");
    const najdi = async (kaj: string): Promise<string> => {
      const najden = (odv.najdi ?? najdiNaPoti)(kaj);
      return (najden && (await realpath(najden).catch(() => null))) || zavrni(`Programa ${kaj} na tem računalniku ni.`);
    };
    const [program, prlimit] = [await najdi(ime), await najdi("prlimit")];
    const zadaj = ovoj.slice(mestoMape(ovoj, mapa) + 3, ovoj.lastIndexOf("--chdir"));
    const n: Nacrt = {
      skripta, vsebina, sha: createHash("sha256").update(vsebina).digest("hex"), mapa, linina: lokacija, dom, program, prlimit, ovoj,
      // za mapo ovoj prekrije prepovedane mape in ključe, ki jih je Lina predala lastniku: v vaji jih ne sme biti
      prepovedane: zadaj.flatMap((x, i) => (x === "--tmpfs" ? [zadaj[i + 1]!] : x === "--ro-bind" ? [zadaj[i + 2]!] : [])),
      argumenti, bere, spreminja, ustvarja, rokS, skrajsa: a.skrajsa === true,
    };
    // odrezanega vprašanja lastnik ne more potrditi (predogledVnosa); vnos nosi predogled in argumente klica
    if (JSON.stringify({ ...a, na_zaslonu: prikaz(n) }).length > NAJVEC_PREDOGLED - 1000) return zavrni(`${skripta}: skripta s seznami je predolga, da bi jo lastnik v vprašanju videl celo; razdeli jo.`);
    return n;
  };
  const poskusi = async <T,>(delo: () => Promise<T>): Promise<T | { napaka: string }> =>
    delo().catch((e: unknown) => ({ napaka: `${e instanceof Zavrnitev ? e.message : `Priprava ni uspela (${(e as NodeJS.ErrnoException)?.code ?? "napaka"}).`} Nič ni pognano.` }));

  const izvedi = async (a: Record<string, unknown>, k: KontekstOrodja): Promise<{ ok: true; rezultat: string } | { ok: false; napaka: string }> => {
    const n = await poskusi(() => nacrt(a));
    if ("napaka" in n) return { ok: false, napaka: n.napaka };
    const zapis = await videnaPot(k);
    const videna = await readFile(zapis, "utf8").catch(() => null);
    await unlink(zapis).catch(() => undefined); // eno vprašanje = en zagon (ponudnik modela lahko oznako klica ponovi)
    if (videna !== null && videna !== n.sha) return { ok: false, napaka: `Skripta ${n.skripta} se je po vprašanju lastniku spremenila. Nič ni pognano; pokliči orodje znova, da lastnik vidi novo.` };
    if (n.skrajsa && videna === null) return { ok: false, napaka: "skrajsa: true velja samo, kadar lastnik skripto vidi in potrdi; zapisa o takem vprašanju ni. Nič ni pognano." };
    if (k.signal.aborted) return { ok: false, napaka: "Naloga je bila prekinjena. Nič ni pognano." };

    const vaje = path.join(await realpath(root), VAJE);
    await mkdir(vaje, { recursive: true, mode: 0o700 });
    // null = še traja; konča se v ozadju
    const kmalu = <T,>(delo: Promise<T>) => Promise.race([delo, new Promise<null>((r) => setTimeout(r, odv.cakanjePospravljanja ?? CAKANJE_POSPRAVLJANJA, null).unref())]);
    await kmalu(Promise.all((await readdir(vaje)).map(async (x) => {
      const dni = /^[0-9a-f]{16}$/.test(x) ? 1 : /^videna-[0-9a-f]{32}$/.test(x) ? HRAMBA_VIDENIH_DNI : Infinity;
      const s = await stanje(path.join(vaje, x));
      if (s && Date.now() - Number(s.mtimeMs) > dni * DAN) await pospravi(path.join(vaje, x));
    })));
    const vaja = path.join(vaje, randomBytes(8).toString("hex"));
    await mkdir(vaja, { mode: 0o700 });
    let izid: { ok: boolean; besedilo: string };
    let pospravljeno: boolean | null = false;
    try {
      izid = await vVaji(n, vaja, k, videna !== null);
    } finally {
      pospravljeno = await kmalu(pospravi(vaja));
    }
    const besedilo = izid.besedilo + (pospravljeno ? "" : pospravljeno === null ? "\nZačasne kopije se še pospravljajo (v ozadju)." : `\nZačasne kopije ni bilo mogoče pospraviti: ${vaja}`);
    // ob prekinitvi izid orodja ne pride več do naloge: kaj je (ni) narejeno, ostane v dogodkih
    if (k.signal.aborted) k.obvesti?.(besedilo);
    return izid.ok ? { ok: true, rezultat: besedilo } : { ok: false, napaka: besedilo };
  };

  const vVaji = async (n: Nacrt, vaja: string, k: KontekstOrodja, videl: boolean): Promise<{ ok: boolean; besedilo: string }> => {
    const zacetno = await prosto(vaja);
    const v = await poskusi(async () => {
      if (zacetno < REZERVA) zavrni(`Na disku je manj kot ${REZERVA / GB} GB prostora.`);
      return pripraviVajo(n, vaja, zacetno, { ...odv, skrivnostno: odv.skrivnostno! });
    });
    if ("napaka" in v) return { ok: false, besedilo: v.napaka };
    // shortcut: btrfs zasedenih inodov ne šteje (vedno 0), tam poplavo ustavi šele meja diska; nadgradi s štetjem v vaji, če bo Lina tekla na btrfs
    const datotek = async () => statfs(vaja).then((s) => s.files - s.ffree);
    const zacetnih = await datotek();
    const skupaj = odv.pomnilnikSkupaj ?? POMNILNIK_SKUPAJ;
    const obseg = !odv.brezObsega && (await obsegDeluje()) ? { pomnilnik: skupaj, procesov: odv.najvecProcesov ?? NAJVEC_PROCESOV } : null;
    const t = await pozeniVPeskovniku(v.ukaz, n.dom, n.rokS * 1000, k.signal, async (pid) => {
      const zdaj = await prosto(vaja);
      if (zdaj < NAJMANJ_PROSTO || zacetno - zdaj > NAJVEC_RASTI) return "disk";
      if ((await datotek()) - zacetnih > (odv.najvecDatotek ?? NAJVEC_DATOTEK)) return "datoteke";
      if ((await pomnilnik(pid)) > skupaj) return "pomnilnik";
      return (await naVoljo()) < NAJMANJ_POMNILNIKA ? "racunalnik" : null;
    }, obseg);
    if (obseg && t.napaka) poskusObsega = null; // systemd se je medtem ustavil: naslednji zagon to preveri znova
    let { uspeh, stavek } = stavekKonca(t, n.rokS);
    let r: Razlike | null = null, o: Prenos | null = null;
    const meja = odv.najvecVnosov ?? NAJVEC_VNOSOV;
    if (uspeh) {
      const razlike = await poisciRazlike(v, meja, (p) => vKateri(n.spreminja, p)).catch((e: unknown) => (e instanceof Zavrnitev ? e.message : `primerjava ni uspela (${(e as NodeJS.ErrnoException)?.code ?? "napaka"})`));
      const [najPre, najSpr] = [odv.najvecPreimenovanj ?? NAJVEC_PAROV_DNEVNIKA, odv.najvecSpremenjenih ?? NAJVEC_SPREMENJENIH];
      const cez = typeof razlike === "string" ? razlike
        : razlike.pari.length > najPre ? `${razlike.pari.length} preimenovanj ali premikov je preveč (največ ${najPre} naenkrat); poženi jo po delih`
        : razlike.spremenjene.size > najSpr ? `${razlike.spremenjene.size} spremenjenih datotek je preveč (največ ${najSpr} naenkrat, ker shramba prejšnjih različic ne drži več); poženi jo po delih`
        : [...razlike.spremenjene.keys()].reduce((s, p) => s + Number(v.prej.get(p)!.st.size), 0) > NAJVEC_SPREMENJENIH_B ? `spremenjene datoteke imajo skupaj več kot ${NAJVEC_SPREMENJENIH_B / 1024 ** 2} MB; poženi jo po delih`
        : [...razlike.nove.values()].reduce((s, x) => s + Number(x.st.size), 0) > NAJVEC_RASTI ? `nove datoteke imajo skupaj več kot ${NAJVEC_RASTI / GB} GB`
        : razlike.nove.size > NAJVEC_NOVIH ? `${razlike.nove.size} novih datotek je preveč (največ ${NAJVEC_NOVIH} naenkrat); poženi jo po delih` : "";
      if (cez) {
        uspeh = false;
        stavek += ` V lastnikove mape ni preneseno NIČ: ${cez}.`;
      } else {
        r = razlike as Razlike;
        o = await prenesi(root, v, r, vaja, n, k, odv.smePremik!, videl);
      }
    } else stavek += " V lastnikove mape ni preneseno NIČ.";

    // zapis v (prazni) dom ali /tmp z vajo vred izgine; skripta je morda izpisala, da je shranjen
    const ostanki = async (m: string, kot: string) => [...(await preglej(path.join(vaja, m), meja, { nasa: true, izpusti: (p) => path.basename(p).startsWith(".") }).catch(() => null))?.vnosi ?? []]
      .filter(([, x]) => x.vrsta !== "mapa").map(([p]) => kot + p.slice(path.join(vaja, m).length)).filter((p) => !v.mesta.has(p));
    const zavrzeno = await ostanki("dom", n.dom), zacasne = await ostanki("tmp", "/tmp");
    // v svojo mapo skripta piše neposredno, tudi kadar pade
    const neposredno: string[] = [];
    if (v.linina) {
      const zdaj = await preglej(n.mapa, 2 * meja, { izpusti: (p) => v.skriti.has(p) }).then((p) => p.vnosi, () => null);
      for (const [p, x] of zdaj ?? []) {
        const prej = v.linina.get(p);
        if (!prej) neposredno.push(`nova: ${p}${x.vrsta === "mapa" ? "/" : ""}`);
        else if (x.vrsta !== "mapa" && !enakoStanje(x.st, prej.st)) neposredno.push(`spremenjena: ${p}`);
      }
      for (const p of v.linina.keys()) if (zdaj && !zdaj.has(p)) neposredno.push(`izbrisana: ${p}`);
      if (!zdaj) neposredno.push(`${n.mapa}: sprememb ni bilo mogoče pregledati`);
    }
    const stevilo = o ? o.nove.length + o.spremenjene.length + o.premaknjene.length + o.mape.length : 0;
    const ok = uspeh && !!o && !o.ne.length && !zavrzeno.length;
    const napake = kratko(t.napake.trimEnd(), 6000);
    const izpis = kratko(t.izpis.trimEnd(), ZNAKOV_IZPISA - napake.length);
    const deli = [
      stavek,
      ...(o && r ? [
        `${o.ne.length && stevilo ? "DELNO. " : ""}${stevilo ? `Preneseno: novih datotek ${o.nove.length}, spremenjenih ${o.spremenjene.length}, preimenovanih ali premaknjenih ${o.premaknjene.length}, novih map ${o.mape.length}.` : "V lastnikovih mapah nobena datoteka ni spremenjena."}`,
        ...(o.okrnjenih ? [`Datoteke, ki bi izgubile vsaj polovico vsebine (${o.okrnjenih}), niso prenesene, ker lastnik skripte ni videl: če je to naročeno, pokliči orodje znova s skrajsa: true; lastnik bo videl skripto in potrdil.${stevilo ? " Prenesene spremembe ostanejo, zato naj skripta takrat dela samo s temi datotekami." : ""}`] : []),
        ...seznam("NI preneseno", o.ne),
        ...seznam("Skripta je hotela izbrisati (NIČ ni izbrisano; vprašaj lastnika, ali naj gre v smeti)", r.brisanja),
        ...(r.samoPodatki ? [`Datum ali pravice (vsebina je enaka) niso prenesene: ${r.samoPodatki}.`] : []),
        ...(o.odvzetih ? [`Novim datotekam je odvzet izvršni bit: ${o.odvzetih}.`] : []),
        ...(o.pravic ? [`Pravice spremenjenih datotek so ostale prejšnje, čeprav jih je skripta spremenila: ${o.pravic}.`] : []),
        ...(o.spremenjene.length ? [`Prejšnjih različic spremenjenih datotek je shranjenih ${o.kopij} od ${o.spremenjene.length} (»Povrni prejšnjo različico«).${o.izrinjenih ? ` Shramba je omejena (${NAJVEC_MLADIH} različic in ${NAJVEC_SKUPAJ_MLADIH / 1024 ** 2} MB za zadnjih 24 ur), zato je izrinjenih starejših: ${o.izrinjenih}.` : ""}`] : []),
      ] : []),
      ...seznam("Zavrženo, ker je zunaj naštetih map (mapo dodaj v ustvarja)", zavrzeno),
      ...(zacasne.length ? [`V /tmp peskovnika je ostalo datotek: ${zacasne.length}; zavržene so, lastnik jih nima.`] : []),
      ...(v.velike.size ? [`Velike datoteke: ${v.velike.size} jih je bilo v vaji samo povezava na izvirnik za branje; find -type f in Node dirent.isFile() jih ne vidita, Python jih.`] : []),
      ...(v.skriti.size ? [`Skritih datotek in map ter datotek s skrivnostmi je ${v.skriti.size}; njihove vsebine skripta ni videla.`] : []),
      ...(v.neberljivih ? [`Neberljivih ali z neveljavnim imenom: ${v.neberljivih}; skripta jih morda ni videla.`] : []),
      `Izpis skripte:\n${izpis || "(prazen)"}`,
      ...(napake ? [`Napake (stderr):\n${napake}`] : []),
      ...seznam("V mapi skripte (neposredno)", neposredno),
      ...(o ? [...seznam("Nove datoteke", o.nove), ...seznam("Spremenjene", o.spremenjene), ...seznam("Preimenovane ali premaknjene", o.premaknjene), ...seznam("Nove mape", o.mape)] : []),
    ];
    return { ok, besedilo: deli.join("\n") };
  };

  const seznamPoti = (opis: string) => ({ type: "array", maxItems: 10, items: { type: "string", maxLength: 4096 }, description: opis });
  return [
    {
      razred: "peskovnik",
      potrditev: true,
      // true ustavi tudi Turbo, enojno potrditev in potrjen načrt: brez vprašanja teče samo po naročilu (dovoljenaSkripta)
      potrditevZa: async () => true,
      zasebniIzid: true,
      // kopije, tek do 600 s in prenos; privzetih 10 minut je premalo
      rokMs: 30 * 60_000,
      definicija: {
        ime: "pozeni_skripto",
        opis:
          "Požene skripto (.py, .sh, .js, .mjs, .cjs), ki si jo prej zapisala, v peskovniku brez omrežja. Piši v Pythonu; poti v skripti so prave absolutne poti, datume beri iz st_mtime. " +
          "Skripta vidi samo svojo mapo in naštete poti: bere = samo branje; spreminja = obstoječe datoteke ali mape sme spremeniti, preimenovati in premakniti; ustvarja = mape samo za NOVE datoteke (v peskovniku že obstajajo). " +
          "V spreminja in ustvarja dela na kopiji: razlika gre v prave mape šele po izhodni kodi 0, ob napaki ali prekinitvi se ne prenese nič, zasedenih imen ne prepiše. " +
          "Brisanj orodje ne izvede: izid jih našteje, ti vprašaj lastnika. Vsebine skritih datotek in ključev ne vidi. Skripta naj izpiše povzetek; lastniku povej samo, kar izid potrdi. " +
          `Meje enega zagona: ${NAJVEC_SPREMENJENIH} spremenjenih, ${NAJVEC_PAROV_DNEVNIKA} preimenovanih datotek (več: po delih), datoteka in pomnilnik do 2 GB.`,
        parametri: {
          type: "object",
          properties: {
            pot: { type: "string", maxLength: 4096, description: "Absolutna pot skripte." },
            argumenti: { type: "array", maxItems: 20, items: { type: "string", maxLength: 500 }, description: "Argumenti skripte (brez lupine)." },
            bere: seznamPoti("Mape ali datoteke, ki jih skripta samo bere."),
            spreminja: seznamPoti("Obstoječe mape ali datoteke, ki jih sme spremeniti, preimenovati ali premakniti."),
            ustvarja: seznamPoti("Mape (tudi še neobstoječe), kamor da nove datoteke."),
            skrajsa: { type: "boolean", description: "true, kadar naj skripta datotekam odvzame več kot polovico vsebine ali naredi zagonsko datoteko (.desktop, .service); takrat lastnik vedno potrdi." },
            rok_s: { type: "integer", minimum: 1, maximum: 600, description: "Rok v sekundah (privzeto 120)." },
          },
          required: ["pot"],
        },
      },
      zavrnitevZa: async (a) => {
        const n = await poskusi(() => nacrt(a));
        return "napaka" in n ? n.napaka : null;
      },
      predogledZa: async (a, k) => {
        const n = await poskusi(() => nacrt(a));
        const videna = await videnaPot(k);
        await mkdir(path.dirname(videna), { recursive: true, mode: 0o700 });
        await writeFile(videna, "napaka" in n ? "" : n.sha, { mode: 0o600 });
        return "napaka" in n ? n.napaka : prikaz(n);
      },
      izvedi,
    },
  ];
}
