/**
 * Zagon samostojnega dodatka lina-ucenje-lh (AGPL-3.0, lasten paket in repozitorij; lastnik 21. 12. 2026). Lastna koda Safeer: Lina
 * iz dodatka ne uvozi nicesar, z njim si izmenja samo vrstice JSON prek stdin/stdout (protokol: README dodatka).
 *
 * - En klic = en proces: brez lupine, brez okolja streznika (kljuci, zetoni), z istim izvajalnikom kot streznik (Electron kot Node).
 * - Pozene se samo iz sistemske mape, ki je uporabnik ne more prepisati (vsa pot in vse datoteke: root, brez pisanja skupine in drugih,
 *   brez povezav). Druga mapa je samo vbrizg v preizkusih, nikoli okoljska spremenljivka.
 * - Odgovor je nezaupan podatek: meje casa, izhoda in stevila klicev modela, preverjena oblika, ociscena besedila.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { constants, lstatSync, readdirSync, unlinkSync } from "node:fs";
import { lstat, open } from "node:fs/promises";
import path from "node:path";
import { platformaZdaj, type Platforma } from "./platforma.server.ts";
import { UCENJE_LH_DATOTEKA, type KlicModela, type ModulLH, type Pregled, type VzrokBrezDodatka } from "./ucenje-lh-vrata.server.ts";

const MAPA_DODATKA = "/usr/lib/lina-ucenje-lh";
const PROTOKOL = 1;
/** Cas dodatka brez cakanja na model; po vsakem odgovoru modela tece znova. */
const ROK_MS = 10_000;
/** Zgornja meja za en klic modela (callProvider ima svoj rok 30 s). */
const ROK_MODELA_MS = 45_000;
const NAJVEC_KLICEV_MODELA = 3;
/** Datoteka ucenje-lh.json ima najvec 1 MiB, zato je pregled enot manjsi od te meje. */
const NAJVEC_VRSTICE_B = 1_310_720;
const NAJVEC_IZHODA_B = 1_572_864;
const NAJVEC_BESEDILA = 8000;
/** Po okvari ali roku pogovor in orkestrator dodatka toliko casa ne kliceta (sicer bi vsako sporocilo cakalo na rok). */
const PREMOR_MS = 3 * 60_000;
const NAJVEC_DATOTEKE_B = 1024 * 1024;

export type MoznostiDodatka = {
  mapa: string;
  /** Pricakovani lastnik mape in datotek (uid). */
  lastnik: number;
  /** Od te mape navzdol se preverja pot. */
  odMape: string;
  rokMs?: number;
  premorMs?: number;
  platforma?: Platforma;
};
const PRIVZETO: MoznostiDodatka = { mapa: MAPA_DODATKA, lastnik: 0, odMape: "/" };

/** null = mape ni; false = mapa ali datoteka, ki jo lahko spremeni kdo drug kot lastnik. Sinhrono (nekaj lstat), da vrsta zahtev ohrani vrstni red klicev. */
function varnaMapa({ mapa, lastnik, odMape }: MoznostiDodatka): boolean | null {
  const varno = (pot: string, vrsta: "isFile" | "isDirectory") => {
    const st = lstatSync(pot);
    return st[vrsta]() && st.uid === lastnik && (st.mode & 0o022) === 0;
  };
  try {
    let pot = path.resolve(odMape);
    if (!varno(pot, "isDirectory")) return false;
    for (const del of path.relative(pot, mapa).split(path.sep).filter(Boolean)) {
      pot = path.join(pot, del);
      if (!varno(pot, "isDirectory")) return false;
    }
    const imena = readdirSync(mapa);
    for (const ime of imena) if (!varno(path.join(mapa, ime), "isFile")) return false;
    return imena.includes("dodatek.mjs");
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? null : false;
  }
}

/** Vzrok za kartico: sistem ni podprt ali pa je dodatek namescen, a mapa ali datoteke niso samo v lasti sistema. */
export function vzrokBrezDodatkaLH(o: MoznostiDodatka = PRIVZETO): VzrokBrezDodatka | undefined {
  if ((o.platforma ?? platformaZdaj()) !== "linux") return "ni-podprto";
  return varnaMapa(o) === false ? "nevarna-mapa" : undefined;
}

type KratkoStanje = { vklopljen: boolean; /** Stevilo ucnih enot (vsebine Lina ne bere). */ enote: number; /** Do kdaj traja odprta ura (ms), 0 = je ni. */ uraDo: number };
/** Ura brez odziva 2 h se v dodatku konca sama (README dodatka). */
const ROK_URE_MS = 2 * 60 * 60_000;
const stanja = new Map<string, { kljuc: string; stanje: KratkoStanje }>();

/**
 * Ali je ucenje vklopljeno, koliko enot ima in odprto uro: samo tri polja iz ucenje-lh.json, nikoli vsebina enot (oblika: README
 * dodatka), brez zagona dodatka. Zapomnjeno, dokler je datoteka ista (cas, velikost, inode); ni datoteke = vklopljeno in prazno;
 * nepricakovana datoteka = izklopljeno, enako kot v dodatku.
 */
export async function kratkoStanje(root: string): Promise<KratkoStanje> {
  const zaprto = { vklopljen: false, enote: 0, uraDo: 0 };
  const pot = path.join(root, UCENJE_LH_DATOTEKA);
  try {
    const st = await lstat(pot);
    if (!st.isFile() || st.size > NAJVEC_DATOTEKE_B) return zaprto;
    const kljuc = `${st.mtimeMs}:${st.size}:${st.ino}`;
    const znano = stanja.get(root);
    if (znano?.kljuc === kljuc) return znano.stanje;
    const h = await open(pot, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    let stanje = zaprto;
    try {
      const st2 = await h.stat();
      const buf = Buffer.alloc(st2.isFile() ? Math.min(st2.size, NAJVEC_DATOTEKE_B) : 0);
      const { bytesRead } = await h.read(buf, 0, buf.length, 0);
      const s = JSON.parse(buf.toString("utf8", 0, bytesRead)) as { vklopljen?: unknown; enote?: unknown; seja?: { zadnjic?: unknown } | null } | null;
      if (s && typeof s === "object" && !Array.isArray(s)) stanje = { vklopljen: s.vklopljen !== false, enote: Array.isArray(s.enote) ? s.enote.length : 0, uraDo: s.vklopljen === false ? 0 : (Date.parse(String(s.seja?.zadnjic)) || -ROK_URE_MS) + ROK_URE_MS };
    } catch {
      /* pokvarjena: zaprto */
    } finally {
      await h.close();
    }
    stanja.set(root, { kljuc, stanje });
    return stanje;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? { vklopljen: true, enote: 0, uraDo: 0 } : zaprto;
  }
}

/** Navadno sporocilo pozene dodatek samo, kadar ima ta kaj storiti: obstaja enota ali pa ima sporocilo vsaj dve vrstici, ki se ne zacneta s crko (seznam). */
async function imaKajStoriti(root: string, besedilo: string): Promise<boolean> {
  const s = await kratkoStanje(root);
  return s.vklopljen && (s.enote > 0 || (besedilo.match(/^\s*[^\p{L}\s]/gmu)?.length ?? 0) >= 2);
}

class NapakaDodatka extends Error {
  /** Lastnik je ustavil obdelavo, a so bili ucni podatki pred tem ze zapisani. */
  zapisano?: true;
}

/** Istovetnost datoteke stanja: spremeni se ob vsakem zapisu dodatka (nova datoteka, rename). */
function odtisDatoteke(root: string): string {
  try {
    const st = lstatSync(path.join(root, UCENJE_LH_DATOTEKA));
    return `${st.mtimeMs}:${st.size}:${st.ino}`;
  } catch {
    return "";
  }
}

/** Nedokoncan zapis pravkar ustavljenega procesa: samo zacasne datoteke z njegovo stevilko. */
function pocistiZacasne(root: string, pid: number): void {
  try {
    const vzorec = new RegExp(String.raw`^\.ucenje-lh\.json\.${pid}\.[0-9a-f]{8}\.tmp$`);
    for (const ime of readdirSync(root)) {
      const pot = path.join(root, ime);
      if (vzorec.test(ime) && lstatSync(pot).isFile()) unlinkSync(pot);
    }
  } catch {
    /* dodatek jih pocisti ob poznejsem zapisu */
  }
}

type Sporocilo = Record<string, unknown>;

/** Zahteva modelu iz dodatka: samo znana polja v mejah, ki jih potrebuje (najdaljse navodilo ima pod 2000 znakov). */
function zahtevaModela(s: Sporocilo): Parameters<KlicModela>[0] | null {
  const besedilo = (x: unknown): x is string => typeof x === "string" && x.length <= NAJVEC_BESEDILA;
  const stevilo = (x: unknown, najvec: number): x is number => Number.isInteger(x) && (x as number) > 0 && (x as number) <= najvec;
  const { system, text, maxTokens, najvecZnakov } = s;
  if (!besedilo(system) || !besedilo(text) || !stevilo(maxTokens, 2000) || !stevilo(najvecZnakov, 6000)) return null;
  return { system, text, maxTokens, najvecZnakov };
}

/** Ena zahteva dodatku. Vrne surov izid ali vrze NapakaDodatka; ob vrnitvi je proces dodatka ze koncan. */
function poklici(o: MoznostiDodatka, dejanje: string, podatki: { root?: string; [polje: string]: unknown }, klic?: KlicModela, signal?: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new NapakaDodatka("ustavljeno"));
    let otrok: ChildProcess;
    try {
      otrok = spawn(process.execPath, ["--max-old-space-size=128", path.join(o.mapa, "dodatek.mjs")], {
        cwd: o.mapa,
        env: { ELECTRON_RUN_AS_NODE: "1" },
        stdio: ["pipe", "pipe", "ignore"],
        detached: true, // lastna skupina: ob koncu se ustavijo tudi morebitni otroci
        shell: false,
      });
    } catch {
      reject(new NapakaDodatka("zagon"));
      return;
    }
    const vhod = otrok.stdin!;
    const izhod = otrok.stdout!;
    let koncano = false;
    let caka = false;
    let klicev = 0;
    let bajtov = 0;
    let ostanek = "";
    let rok: NodeJS.Timeout | undefined;

    const ubijSkupino = () => {
      try {
        if (otrok.pid) process.kill(-otrok.pid, "SIGKILL");
      } catch {
        /* ze koncana */
      }
    };
    const koncaj = (napaka: string | null, izid?: unknown) => {
      if (koncano) return;
      koncano = true;
      clearTimeout(rok);
      signal?.removeEventListener("abort", ustavi);
      izhod.destroy();
      vhod.destroy();
      ubijSkupino();
      const vrni = () => {
        if (napaka === null) return resolve(izid);
        if (podatki.root && otrok.pid) pocistiZacasne(podatki.root, otrok.pid);
        reject(new NapakaDodatka(napaka));
      };
      // sele po koncu procesa: naslednja zahteva iz vrste ne sme prehiteti zapisa te
      if (!otrok.pid || otrok.exitCode !== null || otrok.signalCode !== null) vrni();
      else otrok.once("exit", vrni);
    };
    const ustavi = () => koncaj("ustavljeno");
    const zazeniRok = () => {
      rok = setTimeout(() => koncaj("rok"), o.rokMs ?? ROK_MS);
    };
    const poslji = (s: object) => vhod.write(`${JSON.stringify({ v: PROTOKOL, ...s })}\n`);

    const odgovoriModel = async (s: Sporocilo) => {
      const z = zahtevaModela(s);
      if (!klic || !z || s.id !== klicev + 1 || klicev >= NAJVEC_KLICEV_MODELA) return koncaj("model");
      klicev++;
      caka = true;
      clearTimeout(rok);
      let rokModela: NodeJS.Timeout | undefined;
      const besedilo = await Promise.race([
        klic(z).catch(() => null),
        new Promise<null>((r) => {
          rokModela = setTimeout(() => r(null), ROK_MODELA_MS);
        }),
      ]);
      clearTimeout(rokModela);
      if (koncano) return;
      caka = false;
      zazeniRok();
      poslji({ vrsta: "model-odgovor", id: s.id, besedilo });
    };
    const obdelaj = (vrstica: string) => {
      let s: Sporocilo | null;
      try {
        s = JSON.parse(vrstica) as Sporocilo | null;
      } catch {
        return koncaj("oblika");
      }
      if (!s || typeof s !== "object" || caka) return koncaj("oblika");
      if (s.v !== PROTOKOL) return koncaj("razlicica");
      if (s.vrsta === "model") return void odgovoriModel(s);
      if (s.vrsta === "odgovor") return koncaj(null, s.izid);
      if (s.vrsta === "napaka") return koncaj(`napaka-${typeof s.koda === "string" && /^[a-z-]{1,40}$/.test(s.koda) ? s.koda : "neznana"}`);
      koncaj("oblika");
    };

    otrok.on("error", () => koncaj("zagon"));
    vhod.on("error", () => undefined); // EPIPE: dodatek je koncal, vzrok pove »close« ali rok
    izhod.on("error", () => koncaj("konec"));
    otrok.on("exit", ubijSkupino); // otroci dodatka ne smejo drzati cevi odprte
    otrok.on("close", () => koncaj("konec")); // po izpraznjenem izhodu; po odgovoru brez ucinka
    izhod.setEncoding("utf8");
    izhod.on("data", (kos: string) => {
      bajtov += Buffer.byteLength(kos);
      if (bajtov > NAJVEC_IZHODA_B) return koncaj("prevec-izhoda");
      const vrstice = kos.split("\n");
      vrstice[0] = ostanek + vrstice[0]!;
      ostanek = vrstice.pop()!;
      for (const v of vrstice) {
        if (koncano) return;
        if (Buffer.byteLength(v) > NAJVEC_VRSTICE_B) return koncaj("prevec-izhoda");
        obdelaj(v);
      }
      if (!koncano && ostanek.length > NAJVEC_VRSTICE_B) koncaj("prevec-izhoda");
    });
    signal?.addEventListener("abort", ustavi, { once: true });
    zazeniRok();
    poslji({ vrsta: "zahteva", dejanje, podatki });
  });
}

// --- oblika izidov: kar ni po pogodbi, je napaka -----------------------------------------------------------------------------------

function niz(x: unknown, najvec: number): string {
  if (typeof x !== "string" || x.length > najvec) throw new NapakaDodatka("izid");
  // krmilni in smerni znaki ter oznake Line [[ ]] iz dodatka ne pridejo v pogovor ali navodilo modela
  // eslint-disable-next-line no-control-regex
  return x.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2028\u2029\u2060-\u2069\ufeff]|\[\[|\]\]/g, " ");
}

function seznam<T>(x: unknown, najvec: number, clen: (y: unknown) => T): T[] {
  if (!Array.isArray(x) || x.length > najvec) throw new NapakaDodatka("izid");
  return x.map(clen);
}

function logicna(x: unknown): boolean {
  if (typeof x !== "boolean") throw new NapakaDodatka("izid");
  return x;
}

function stevilo(x: unknown, najvec: number): number {
  if (!Number.isInteger(x) || (x as number) < 0 || (x as number) > najvec) throw new NapakaDodatka("izid");
  return x as number;
}

function pregled(x: unknown): Pregled {
  const p = (x ?? {}) as Record<string, unknown>;
  return {
    vklopljen: logicna(p.vklopljen),
    enote: seznam(p.enote, 50, (y) => {
      const e = (y ?? {}) as Record<string, unknown>;
      const koraki = seznam(e.koraki, 20, (k) => niz(k, 400));
      const id = niz(e.id, 40);
      if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new NapakaDodatka("izid");
      return { id, naslov: niz(e.naslov, 120), korakov: koraki.length, znanih: stevilo(e.znanih, koraki.length), ustvarjeno: niz(e.ustvarjeno, 40), koraki };
    }),
    izkusenj: stevilo(p.izkusenj, 200),
    // starejsi dodatek teh dveh polj nima
    ...(p.ostankov === undefined ? {} : { ostankov: stevilo(p.ostankov, 9999) }),
    ...(p.neberljivo === undefined ? {} : { neberljivo: logicna(p.neberljivo) }),
  };
}

const vrste = new Map<string, Promise<unknown>>();
/** Zahteve, ki pisejo v isto mapo podatkov, ena za drugo (dodatek datoteke ne zaklepa); velja tudi med klicem modela. */
function vVrsti<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const zdaj = (vrste.get(root) ?? Promise.resolve()).then(delo, delo);
  const rep = zdaj.catch(() => undefined);
  vrste.set(root, rep);
  void rep.then(() => {
    if (vrste.get(root) === rep) vrste.delete(root);
  });
  return zdaj;
}

let opozorjeno = false;
/** Mapa dodatka -> do kdaj ga ne klicemo (performance.now). */
const premori = new Map<string, number>();
/** Mapa podatkov -> premor, za katerega je lastnik ze izvedel, da njegova ura stoji. */
const povedaniPremori = new Map<string, number>();

/** Dodatek kot modul za vrata, ali null, kadar ni namescen (ali mapa ni varna, ali je Windows). Preveri se ob vsakem klicu vrat. */
export function dodatekLH(o: MoznostiDodatka = PRIVZETO): ModulLH | null {
  // Windows: paketa in preverbe lastnistva (ACL) se ni, zato dodatek tam ni na voljo
  if ((o.platforma ?? platformaZdaj()) !== "linux") return null;
  const varna = varnaMapa(o);
  if (varna === false && !opozorjeno) {
    opozorjeno = true;
    console.warn("lina ucenje-lh: dodatek ni pognan, ker mapa ali datoteke niso samo v lasti sistema");
  }
  if (!varna) return null;

  const vPremoru = () => performance.now() < (premori.get(o.mapa) ?? 0);
  const zahteva = async <T>(dejanje: string, podatki: { root?: string; [polje: string]: unknown }, oblika: (izid: unknown) => T, klic?: KlicModela, signal?: AbortSignal): Promise<T> => {
    const prej = signal && podatki.root ? odtisDatoteke(podatki.root) : "";
    try {
      const izid = oblika(await poklici(o, dejanje, podatki, klic, signal));
      premori.delete(o.mapa);
      return izid;
    } catch (e) {
      // lastnikov »Ustavi« ni okvara: brez premora in opozorila
      if (e instanceof NapakaDodatka && e.message === "ustavljeno") {
        if (podatki.root && odtisDatoteke(podatki.root) !== prej) e.zapisano = true;
        throw e;
      }
      premori.set(o.mapa, performance.now() + (o.premorMs ?? PREMOR_MS));
      console.warn(`lina ucenje-lh: dodatek ni opravil zahteve ${dejanje} (${e instanceof NapakaDodatka ? e.message : "notranja"})`);
      throw e;
    }
  };
  /** Klic iz pogovora ali naloge (ne iz Nastavitev): med premorom po okvari ne pozene nicesar. */
  const vOzadju: typeof zahteva = async (...a) => {
    if (vPremoru()) throw new NapakaDodatka("premor");
    return zahteva(...a);
  };
  const odgovorAliNic = (x: unknown) => (x === null ? null : niz(x, NAJVEC_BESEDILA));
  return {
    naVoljo: async (root) => !vPremoru() && (await kratkoStanje(root)).vklopljen,
    uraStoji: async (root) => {
      const premor = premori.get(o.mapa) ?? 0;
      if (!vPremoru() || povedaniPremori.get(root) === premor || (await kratkoStanje(root)).uraDo <= Date.now()) return false;
      povedaniPremori.set(root, premor);
      return true;
    },
    pripravljen: () => vOzadju("predstavi", {}, (x) => (x as { dodatek?: unknown } | null)?.dodatek === "lina-ucenje-lh"),
    pogovor: (root, besedilo, klic, zdaj = new Date(), odrezano = false, koledar = false, signal) =>
      vVrsti(root, async () => {
        if (!(await imaKajStoriti(root, besedilo))) return { odgovor: null, odsek: "" };
        return vOzadju("pogovor", { root, besedilo, zdaj: zdaj.toISOString(), odrezano, koledar }, (x) => {
          const p = (x ?? {}) as Record<string, unknown>;
          return { odgovor: odgovorAliNic(p.odgovor), odsek: niz(p.odsek, NAJVEC_BESEDILA) };
        }, klic, signal);
      }),
    obdelajSporocilo: (root, besedilo, klic, zdaj = new Date(), odrezano = false, koledar = false, signal) =>
      vVrsti(root, async () =>
        (await imaKajStoriti(root, besedilo)) ? vOzadju("obdelajSporocilo", { root, besedilo, zdaj: zdaj.toISOString(), odrezano, koledar }, odgovorAliNic, klic, signal) : null),
    odsekPogovora: async (root, besedilo) => {
      const s = await kratkoStanje(root);
      return s.vklopljen && s.enote ? vOzadju("odsekPogovora", { root, besedilo }, (x) => niz(x, NAJVEC_BESEDILA)) : "";
    },
    zaNalogo: (root, tip, cilj) =>
      vOzadju("zaNalogo", { root, tip, cilj }, (x) =>
        seznam(x, 7, (y) => {
          const e = (y ?? {}) as Record<string, unknown>;
          return { naslov: niz(e.naslov, 200), besedilo: niz(e.besedilo, 1500) };
        }),
      ),
    zapisiIzkusnjo: (root, i) => vVrsti(root, () => vOzadju("zapisiIzkusnjo", { root, tip: i.tip, naslov: i.naslov, besedilo: i.besedilo }, logicna)),
    stanje: (root) => zahteva("stanje", { root }, pregled),
    nastavi: (root, vklop) => vVrsti(root, () => zahteva("nastavi", { root, vklop }, pregled)),
    izbrisi: (root, id) => vVrsti(root, () => zahteva("izbrisi", { root, id }, pregled)),
    izbrisiVse: (root) => vVrsti(root, () => zahteva("izbrisiVse", { root }, pregled)),
  };
}
