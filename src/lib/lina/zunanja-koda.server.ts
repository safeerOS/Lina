/**
 * Varna strezniska obravnava zunanje kode (ZIP arhivi in GitHub repozitoriji).
 *
 * Pravila:
 * - Izvirni zip ali repozitorij se hrani v izvirnik/ nespremenjen (read-only).
 * - Delo poteka v delo/.
 * - Razlike (diff) se izracunajo pred shranjevanjem.
 * - Nov zip se shrani samo z ujemanje potrjene sha256 zgostitve razlik (primerjaj in shrani).
 * - Zastavica wx: obstojece datoteke se nikoli ne prepišejo.
 * - Vsebina se obravnava izkljucno kot podatek.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { resolveDataDir, writeJson } from "./store.server.ts";
import {
  izracunajRazlike,
  PRIVZETE_MEJE_ZIPA,
  razclenGithubPovezavo,
  razcleniVarenZip,
  ustvariZip,
  type MejeZipa,
  type RazlikeIzid,
} from "./zunanja-koda.ts";
import { zetonZaPrenosGithub } from "./github-dostop.server.ts";
import { GithubKodaNapaka, GOSTITELJI_ZIPA, githubGet } from "./github-koda.server.ts";

export const MAPA_ZUNANJE_KODE = "zunanja-koda";
export const MAPA_IZDELKOV = "izdelki";

export type InformacijeSeje = {
  id: string;
  vir: "zip" | "github";
  izvirnaPot?: string;
  githubUrl?: string;
  repozitorij?: string;
  veja?: string;
  cas: string;
  sha256Izvirnika: string;
  steviloDatotek: number;
  skupnaVelikost: number;
  delovnaMapa: string;
  izvirnaMapa: string;
};

export class ZunanjaKodaNapaka extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZunanjaKodaNapaka";
  }
}

function ustvariIdSeje(): string {
  return "zk-" + randomBytes(8).toString("hex");
}

/**
 * Odpre lokalno ZIP datoteko, preveri varnostne meje in pripravi delovno okolje.
 */
export async function odpriZipDatoteko(
  potDoZipa: string,
  dir?: string,
  meje?: MejeZipa,
): Promise<InformacijeSeje> {
  const root = resolveDataDir(dir);
  const normPot = path.resolve(potDoZipa);

  const st = await stat(normPot).catch(() => null);
  if (!st || !st.isFile()) {
    throw new ZunanjaKodaNapaka("ZIP datoteka ne obstaja ali ni navadna datoteka: " + normPot);
  }

  const maxVelikost = meje?.najvecBajtovZip ?? PRIVZETE_MEJE_ZIPA.najvecBajtovZip;
  if (st.size > maxVelikost) {
    throw new ZunanjaKodaNapaka(`ZIP datoteka presega največjo dovoljeno velikost (${st.size} > ${maxVelikost} B).`);
  }

  const buf = await readFile(normPot);
  const sha256Izvirnika = createHash("sha256").update(buf).digest("hex");

  const razclenjeno = razcleniVarenZip(buf, meje);
  if (!razclenjeno.ok) {
    throw new ZunanjaKodaNapaka(razclenjeno.napaka);
  }

  const id = ustvariIdSeje();
  const mapaSeje = path.join(root, MAPA_ZUNANJE_KODE, id);
  const izvirnaMapa = path.join(mapaSeje, "izvirnik");
  const delovnaMapa = path.join(mapaSeje, "delo");

  await mkdir(izvirnaMapa, { recursive: true, mode: 0o700 });
  await mkdir(delovnaMapa, { recursive: true, mode: 0o700 });

  for (const vnos of razclenjeno.vnosi) {
    const ciljIzv = path.join(izvirnaMapa, vnos.pot);
    const ciljDelo = path.join(delovnaMapa, vnos.pot);

    if (vnos.jeMapa) {
      await mkdir(ciljIzv, { recursive: true, mode: 0o700 });
      await mkdir(ciljDelo, { recursive: true, mode: 0o700 });
      continue;
    }

    await mkdir(path.dirname(ciljIzv), { recursive: true, mode: 0o700 });
    await mkdir(path.dirname(ciljDelo), { recursive: true, mode: 0o700 });

    await writeFile(ciljIzv, vnos.vsebina, { mode: 0o400 }); // Samo za branje
    await writeFile(ciljDelo, vnos.vsebina, { mode: 0o600 });
  }

  const info: InformacijeSeje = {
    id,
    vir: "zip",
    izvirnaPot: normPot,
    cas: new Date().toISOString(),
    sha256Izvirnika,
    steviloDatotek: razclenjeno.steviloDatotek,
    skupnaVelikost: razclenjeno.skupnaVelikost,
    delovnaMapa,
    izvirnaMapa,
  };

  await writeJson(mapaSeje, "info.json", info);
  return info;
}

/**
 * Prenese javni ali zasebni GitHub repozitorij v obliki zipballa in pripravi delovno okolje.
 */
export async function odpriGithubRepozitorij(
  url: string,
  moznosti: {
    dir?: string;
    zeton?: string;
    fetchOdv?: typeof fetch;
    meje?: MejeZipa;
  } = {},
): Promise<InformacijeSeje> {
  const root = resolveDataDir(moznosti.dir);
  const pregled = razclenGithubPovezavo(url);
  if (!pregled.ok) {
    throw new ZunanjaKodaNapaka(pregled.napaka);
  }

  const { owner, repo, ref } = pregled;

  // Pridobi zeton za zasebne repozitorije, ce je na voljo
  let authZeton = moznosti.zeton;
  if (!authZeton) {
    authZeton = (await zetonZaPrenosGithub(moznosti.dir).catch(() => null)) ?? undefined;
  }

  const apiUrl = "https://api.github.com/repos/" + owner + "/" + repo + "/zipball" + (ref ? "/" + encodeURIComponent(ref) : "");
  const maxVelikost = moznosti.meje?.najvecBajtovZip ?? PRIVZETE_MEJE_ZIPA.najvecBajtovZip;
  // naloga 46: isti prenos kot branje kode v pogovoru (githubGet): preusmeritve rocno, vsak skok na api.github.com ali
  // codeload.github.com PREDEN gre zahteva tja, zeton samo za api.github.com, telo z mejo med branjem
  let odziv: Awaited<ReturnType<typeof githubGet>>;
  try {
    odziv = await githubGet(apiUrl, { dovoljeni: GOSTITELJI_ZIPA, najvecBajtov: maxVelikost, rokMs: 120_000, ...(authZeton ? { zeton: authZeton } : {}), ...(moznosti.fetchOdv ? { fetch: moznosti.fetchOdv } : {}) });
  } catch (e) {
    if (e instanceof GithubKodaNapaka) throw new ZunanjaKodaNapaka(e.message);
    throw new ZunanjaKodaNapaka("Napaka pri prenosu GitHub repozitorija (omrezje).");
  }
  if (odziv.status < 200 || odziv.status > 299) {
    throw new ZunanjaKodaNapaka("Napaka pri prenosu GitHub repozitorija: HTTP " + odziv.status);
  }
  const buf = odziv.bajti;

  const sha256Izvirnika = createHash("sha256").update(buf).digest("hex");

  const razclenjeno = razcleniVarenZip(buf, moznosti.meje);
  if (!razclenjeno.ok) {
    throw new ZunanjaKodaNapaka(razclenjeno.napaka);
  }

  // GitHub zipball ima eno vrhnjo mapo oblike: owner-repo-commit/
  // Poiscimo skupno vrhnjo predpono in jo odstranimo
  const prvaPot = razclenjeno.vnosi[0]?.pot ?? "";
  const prefix = prvaPot.includes("/") ? prvaPot.split("/")[0] + "/" : "";
  const jeSkupnaPredpona = prefix !== "" && razclenjeno.vnosi.every((v) => v.pot.startsWith(prefix) || v.pot === prefix.slice(0, -1));

  const ocisceniVnosi = razclenjeno.vnosi
    .map((v) => {
      const novaPot = jeSkupnaPredpona ? v.pot.slice(prefix.length) : v.pot;
      return { ...v, pot: novaPot };
    })
    .filter((v) => v.pot !== "");

  const id = ustvariIdSeje();
  const mapaSeje = path.join(root, MAPA_ZUNANJE_KODE, id);
  const izvirnaMapa = path.join(mapaSeje, "izvirnik");
  const delovnaMapa = path.join(mapaSeje, "delo");

  await mkdir(izvirnaMapa, { recursive: true, mode: 0o700 });
  await mkdir(delovnaMapa, { recursive: true, mode: 0o700 });

  for (const vnos of ocisceniVnosi) {
    const ciljIzv = path.join(izvirnaMapa, vnos.pot);
    const ciljDelo = path.join(delovnaMapa, vnos.pot);

    if (vnos.jeMapa) {
      await mkdir(ciljIzv, { recursive: true, mode: 0o700 });
      await mkdir(ciljDelo, { recursive: true, mode: 0o700 });
      continue;
    }

    await mkdir(path.dirname(ciljIzv), { recursive: true, mode: 0o700 });
    await mkdir(path.dirname(ciljDelo), { recursive: true, mode: 0o700 });

    await writeFile(ciljIzv, vnos.vsebina, { mode: 0o400 });
    await writeFile(ciljDelo, vnos.vsebina, { mode: 0o600 });
  }

  const info: InformacijeSeje = {
    id,
    vir: "github",
    githubUrl: url,
    repozitorij: owner + "/" + repo,
    veja: ref,
    cas: new Date().toISOString(),
    sha256Izvirnika,
    steviloDatotek: ocisceniVnosi.filter((v) => !v.jeMapa).length,
    skupnaVelikost: razclenjeno.skupnaVelikost,
    delovnaMapa,
    izvirnaMapa,
  };

  await writeJson(mapaSeje, "info.json", info);
  return info;
}

/** Naloga 87 (R2-8): bajti (prej utf8 - binarne datoteke so se v novem zipu pokvarile). */
async function preberiVseDatotekeVMapi(koren: string, podmapa = ""): Promise<Map<string, Buffer>> {
  const mapa = path.join(koren, podmapa);
  const rezultati = new Map<string, Buffer>();
  const elementi = await readdir(mapa, { withFileTypes: true }).catch(() => []);

  for (const el of elementi) {
    const relPot = podmapa ? podmapa + "/" + el.name : el.name;
    const polnaPot = path.join(koren, relPot);
    if (el.isDirectory()) {
      const pod = await preberiVseDatotekeVMapi(koren, relPot);
      for (const [p, v] of pod) rezultati.set(p, v);
    } else if (el.isFile()) {
      // drugi krog #3: neberljiva datoteka ni prazna (diff in zip bi jo tiho izpraznila)
      const vsebina = await readFile(polnaPot).catch(() => {
        throw new ZunanjaKodaNapaka("Datoteke v delovni kopiji ni mogoce prebrati: " + relPot);
      });
      rezultati.set(relPot, vsebina);
    }
  }

  return rezultati;
}

/**
 * Izracuna aktualne razlike med izvirno kodo in delovno mapo.
 */
/** Naloga 38: id seje je samo ustvariIdSeje (zk- + 16 hex); drugo ime (../, absolutna pot) bi bralo ali pisalo zunaj mape seje. */
function preveriIdSeje(sejaId: string): void {
  if (!/^zk-[0-9a-f]{16}$/.test(sejaId)) throw new ZunanjaKodaNapaka("Neveljaven id seje zunanje kode.");
}

/** Najvec bajtov datoteke, ki ni cisto besedilo, prikazanih v diffu (vecja = ena vrstica; vsebina ne utone v sumu). */
const NAJVEC_PRIKAZA_NECISTE = 256 * 1024;

/**
 * Besedilo za diff (lastnik ga potrdi). Cist UTF-8 kot je, BOM ohranjen (ignoreBOM: dodan ali odstranjen BOM je sprememba). Datoteka z NUL
 * ali neveljavnim UTF-8: do NAJVEC_PRIKAZA_NECISTE izgubno dekodirana vsebina + vrstica s sha256, vecja samo vrstica s sha256 (slepi
 * pregled popravkov #1, drugi krog #1/#2): en slab bajt ne skrije vsebine, sprememba bajtov vedno spremeni zgostitev.
 */
function kotBesedilo(b: Buffer): string {
  if (!b.includes(0)) {
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b);
    } catch {
      /* spodaj */
    }
  }
  const vrstica = `[ni cisto besedilo (NUL ali neveljaven UTF-8), ${b.length} B, sha256 ${createHash("sha256").update(b).digest("hex")}]`;
  return b.length > NAJVEC_PRIKAZA_NECISTE ? vrstica : `${b.toString("utf8")}\n${vrstica}`;
}

const besedila = (m: Map<string, Buffer>) => new Map([...m].map(([p, b]) => [p, kotBesedilo(b)] as const));

async function razlikeSeje(mapaSeje: string, delovneDat?: Map<string, Buffer>): Promise<RazlikeIzid> {
  const izvirneDat = await preberiVseDatotekeVMapi(path.join(mapaSeje, "izvirnik"));
  return izracunajRazlike(besedila(izvirneDat), besedila(delovneDat ?? (await preberiVseDatotekeVMapi(path.join(mapaSeje, "delo")))));
}

export async function preglejRazlike(sejaId: string, dir?: string): Promise<RazlikeIzid> {
  preveriIdSeje(sejaId);
  const root = resolveDataDir(dir);
  return razlikeSeje(path.join(root, MAPA_ZUNANJE_KODE, sejaId));
}

/**
 * Zapise spremenjeno delovno kopijo v nov ZIP arhiv.
 * Pred tem preveri ujemanje sha256 zgostitve razlik s potrjeno.
 * Zastavica wx zagotavlja, da ne prepiše obstojece datoteke.
 */
export async function shraniNovZip(
  sejaId: string,
  potrjenaZgostitev: string,
  moznosti: { ciljnaPot?: string; dir?: string } = {},
): Promise<{ ciljnaPot: string; velikost: number; sha256Diff: string }> {
  preveriIdSeje(sejaId);
  const root = resolveDataDir(moznosti.dir);
  const mapaSeje = path.join(root, MAPA_ZUNANJE_KODE, sejaId);

  const rawInfo = await readFile(path.join(mapaSeje, "info.json"), "utf8").catch(() => null);
  if (!rawInfo) {
    throw new ZunanjaKodaNapaka("Seja zunanje kode ni bila najdena: " + sejaId);
  }
  const info = JSON.parse(rawInfo) as InformacijeSeje;

  // naloga 87 (R2-8): delo/ preberemo ENKRAT - zgostitev in zip sta iz istih bajtov (agent ne more zamenjati vsebine po potrditvi)
  const datotekeMap = await preberiVseDatotekeVMapi(path.join(mapaSeje, "delo"));
  // Preverimo, da se aktualne razlike ujemajo s potrjenimi
  const aktualneRazlike = await razlikeSeje(mapaSeje, datotekeMap);

  const b1 = Buffer.from(aktualneRazlike.sha256, "utf8");
  const b2 = Buffer.from(potrjenaZgostitev.trim(), "utf8");
  if (b1.length !== b2.length || !timingSafeEqual(b1, b2)) {
    throw new ZunanjaKodaNapaka(
      "Zgostitev razlik se ne ujema s potrjeno (koda je bila medtem spremenjena ali potrditev ni veljavna)."
    );
  }

  const vnosiZaZip: Array<{ pot: string; vsebina: Buffer }> = [];

  for (const [potRel, vsebina] of datotekeMap) {
    vnosiZaZip.push({ pot: potRel, vsebina });
  }

  const noviZipBuf = ustvariZip(vnosiZaZip);

  // Dolocimo ciljno pot
  let ciljna: string;
  const casZapis = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15).replace("T", "-");

  if (moznosti.ciljnaPot) {
    ciljna = path.resolve(moznosti.ciljnaPot);
  } else if (info.vir === "zip" && info.izvirnaPot) {
    const dir = path.dirname(info.izvirnaPot);
    const base = path.basename(info.izvirnaPot, ".zip");
    ciljna = path.join(dir, base + "-lina-" + casZapis + ".zip");
  } else {
    const ime = info.repozitorij ? info.repozitorij.replace("/", "-") : "projekt";
    const izdelkiMapa = path.join(root, MAPA_IZDELKOV);
    await mkdir(izdelkiMapa, { recursive: true, mode: 0o700 });
    ciljna = path.join(izdelkiMapa, ime + "-lina-" + casZapis + ".zip");
  }

  // Preverimo, da ne prepisemo izvirnika
  if (info.izvirnaPot && path.resolve(ciljna) === path.resolve(info.izvirnaPot)) {
    throw new ZunanjaKodaNapaka("Prepis izvirne ZIP datoteke je strogo prepovedan.");
  }

  // Zapis z zastavico wx: prepreci prepis kakrsnekoli obstojece datoteke
  await writeFile(ciljna, noviZipBuf, { flag: "wx", mode: 0o644 });

  return { ciljnaPot: ciljna, velikost: noviZipBuf.length, sha256Diff: aktualneRazlike.sha256 };
}
