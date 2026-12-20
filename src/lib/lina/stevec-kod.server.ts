/**
 * Stevec kod nalog na Lininem zaslonu (»N-0012«; lastnik 20. 12. 2026): koda, ki jo je Lina kdaj izdala, se ne izda vec, tudi po
 * ponovnem zagonu ali sesutju. Zadnja stevilka je v majhni datoteki v mapi podatkov in se zapise, PREDEN je koda izdana: zacasna
 * datoteka z nakljucnim imenom (O_EXCL, 0600) in fsync, rename, nato fsync mape (sele z njim je preimenovanje trajno tudi ob izpadu
 * napajanja). Zato sesutje stevilko kvecjemu preskoci, nikoli ponovi. Bere se enkrat (ob prvi kodi), pise ob vsaki novi nalogi.
 *
 * Varno ob napaki:
 * - datoteke ni (nova mapa): steje od 1;
 * - datoteka je pokvarjena ali neberljiva: prejsnja stevilka ni znana, zato je naslednja iz ure (sekunde od EPOHA_KOD_MS), ki je nad
 *   vsem, kar je stevec z majhnimi stevilkami kdaj izdal, in se zapise;
 * - datoteka je pokvarjena ali neberljiva IN ura je pred EPOHA_KOD_MS (ali ni stevilo): kode ni, klic vrze napako. Stevilka iz take ure
 *   bi bila 1 in bi ponovila ze izdano kodo;
 * - zapis ne uspe (poln disk, mapa samo za branje, napaka fsync): kode ni, klic vrze napako (lastnikov ukaz se ne zacne). Koda gre ven
 *   samo, ce je na disku: nezapisane stevilke naslednji zagon ne bi poznal in bi jo izdal znova. Izjema je samo fsync MAPE na datotecnem
 *   sistemu, ki ga ne podpira (NI_FSYNC_MAPE): tam je datoteka zapisana in preimenovana, trajnost vnosa v mapi pa prepuscena sistemu.
 * shortcut: en proces Line na mapo; ce bo Lino poganjalo vec procesov nad isto mapo, potrebuje zaklep datoteke.
 * shortcut: ura, ki po okvari datoteke kaze PREJ kot ob prejsnji okvari (a po 1. 1. 2026), lahko ponovi kodo; resitev bi bila druga kopija stevca.
 * Sinhrono, ker lastnikov ukaz (ZankaZaslona.ukaz) kodo vrne takoj. Komentarji brez sumnikov.
 */
import { randomBytes } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import path from "node:path";

export const DATOTEKA_KOD = "zanka-kode.json";
/** 1. 1. 2026 UTC: sekunde od tod imajo do leta 2342 najvec 10 stevk (meja kode v orodju MCP). */
export const EPOHA_KOD_MS = Date.UTC(2026, 0, 1);
const NAJVEC_STEVILKA = 9_999_999_999;

/** Zadnja zapisana stevilka; 0 = datoteke ni, null = pokvarjena ali neberljiva. */
function preberi(pot: string): number | null {
  let vsebina: string;
  try {
    vsebina = readFileSync(pot, "utf8");
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? 0 : null;
  }
  try {
    const n = (JSON.parse(vsebina) as { zadnja?: unknown } | null)?.zadnja;
    return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n < NAJVEC_STEVILKA ? n : null;
  } catch {
    return null;
  }
}

/** Kode napak, s katerimi datotecni sistem pove, da fsync mape ni podprt (EISDIR: odpiranje mape na Windows). */
const NI_FSYNC_MAPE = new Set(["EINVAL", "EPERM", "ENOTSUP", "EISDIR"]);
const nepodprto = (e: unknown) => NI_FSYNC_MAPE.has((e as NodeJS.ErrnoException)?.code ?? "");

/** fsync mape: vnos v mapi po rename je na disku. Nepodprt fsync mape ni napaka; vsaka druga napaka (EIO, ENOSPC) je. */
function mapaNaDisk(root: string): void {
  let fd: number;
  try {
    fd = openSync(root, "r");
  } catch (e) {
    if (nepodprto(e)) return;
    throw e;
  }
  try {
    fsyncSync(fd);
  } catch (e) {
    if (!nepodprto(e)) throw e;
  } finally {
    closeSync(fd);
  }
}

/** Atomarno (zacasna datoteka z nakljucnim imenom + rename) in na disk (fsync datoteke in mape); false = ni zapisano. */
function zapisi(root: string, pot: string, n: number): boolean {
  /** zacasna datoteka, ki jo je ustvaril TA klic (tuje ob napaki ne brise) */
  let tmp = "";
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const ime = `${pot}.${randomBytes(8).toString("hex")}.tmp`;
    // wx (O_EXCL): obstojece datoteke ali simbolne povezave s tem imenom ne odpre in ne prepise
    const fd = openSync(ime, "wx", 0o600);
    tmp = ime;
    try {
      writeSync(fd, JSON.stringify({ zadnja: n }));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(ime, pot);
    tmp = "";
    mapaNaDisk(root);
    return true;
  } catch {
    if (tmp) try { unlinkSync(tmp); } catch { /* ni je */ }
    return false;
  }
}

/** Vir stevilk za kode nalog ene mape podatkov (ena zanka = en vir). Vsak klic vrne stevilko, ki je ta mapa se ni izdala. */
export function stevecKod(root: string, odv: { zdaj?: () => number } = {}): () => number {
  const pot = path.join(root, DATOTEKA_KOD);
  const sekunde = () => Math.min(NAJVEC_STEVILKA, Math.floor(((odv.zdaj ?? Date.now)() - EPOHA_KOD_MS) / 1000));
  let prebrano = false;
  /** zadnja stevilka z diska (null = neznana) */
  let zadnja: number | null = null;
  return () => {
    if (!prebrano) {
      zadnja = preberi(pot);
      prebrano = true;
    }
    const naslednja = zadnja === null ? sekunde() : zadnja + 1;
    // neznana zadnja stevilka in ura pred epoho (ali NaN): stevilka iz ure bi ponovila ze izdano kodo
    if (!(naslednja >= 1)) throw new Error("Kode naloge ni mogoče izdati: datoteka števca kod je pokvarjena, ura računalnika pa je pred 1. 1. 2026. Nastavite pravilno uro.");
    if (!zapisi(root, pot, naslednja)) throw new Error("Kode naloge ni mogoče izdati: mapa s podatki Line ni zapisljiva (poln disk ali mapa samo za branje).");
    return (zadnja = naslednja);
  };
}
