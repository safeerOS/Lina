/**
 * Zedovo okno »Unrecognized Project« (lastnik 25. 12. 2026: »Lina more znati klikniti če je prepričana da je mapa prava trust in
 * continue«). Prepricana je samo za mapo, ki jo je za nalogo ustvarila sama ali je bila ob prevzemu prazna (pove klicatelj): zaupanje
 * dovoli Zedu zagon nastavitev, opravil in streznikov iz mape, pri tuji vsebini bi bilo to izvajanje tuje kode. Zed za eno mapo nima
 * nastavitve ali zastavice (zed.dev/docs/worktree-trust), zato Lina pritisne privzeti gumb okna (Enter = »Trust and Continue«, samo ta
 * mapa); »Trust all projects in« ostane prazno. Zedova baza se samo BERE: Enter gre v okno samo, ce Zed o mapi se ni odlocil (sicer okna
 * ni in bi tipka sla v urejevalnik), po njem pa mora biti mapa med zaupanimi. Uporabnikove izbire »Restricted Mode« ne spremeni.
 * Vrata so ista kot pri drugih dejanjih na zaslonu (stikalo, nacin, dry-run, zaklep, »Ustavi vse«). Komentarji brez sumnikov.
 */
import { lstat, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pritisniTipke } from "./lokalni-ukazi.server.ts";
import { kontekstUpravljanja, zaporednoMiska } from "./upravljanje-zaslona.server.ts";
import { ustavljenoVse } from "./vrata-dejanj.server.ts";
import { potNastavitevZeda } from "./zed-acp.server.ts";

/** »neznana« = Zed bo vprasal; null = stanja ni mogoce ugotoviti (Lina ne pritisne nicesar). */
export type StanjeZaupanja = "neznana" | "zaupana" | "omejena" | null;

const ROK_OKNA_MS = 15_000;
const ROK_POTRDITVE_MS = 6_000;

/** Kaj je Zed (stabilna izdaja) o mapi ze odlocil; baza je odprta samo za branje. */
export async function stanjeZaupanja(mapa: string, dom: string = homedir()): Promise<StanjeZaupanja> {
  try {
    // zaupanje vsem mapam: okna ni (tudi v komentarju: Lina raje ne pritisne)
    if (/"trust_all_worktrees"\s*:\s*true/.test(await readFile(potNastavitevZeda(dom), "utf8").catch(() => ""))) return null;
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(path.join(dom, ".local", "share", "zed", "db", "0-stable", "db.sqlite"), { readOnly: true });
    try {
      const poti = (tabela: "trusted_worktrees" | "restricted_worktrees") =>
        db.prepare(`SELECT absolute_path AS p FROM ${tabela} WHERE host IS NULL`).all().map((v) => (v.p instanceof Uint8Array ? Buffer.from(v.p).toString("utf8") : String(v.p)));
      // zaupanje nadrejeni mapi velja tudi za podmape
      if (poti("trusted_worktrees").some((p) => mapa === p || mapa.startsWith(p.endsWith("/") ? p : `${p}/`))) return "zaupana";
      return poti("restricted_worktrees").includes(mapa) ? "omejena" : "neznana";
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export type OdvZaupanja = {
  k?: ReturnType<typeof kontekstUpravljanja>;
  stanje?: (mapa: string) => Promise<StanjeZaupanja>;
  ustavljeno?: () => Promise<boolean>;
  cakaj?: (ms: number) => Promise<void>;
};

/**
 * Pred odpiranjem mape: funkcija, ki po odpiranju enkrat potrdi »Trust and Continue«, ali null, ce Lina ni prepricana (vrata zaprta,
 * Zed se je o mapi ze odlocil, mapa ima ze Zedove nastavitve, okno z istim imenom je ze odprto: Enter bi lahko sel v drug projekt).
 */
export async function pripraviZaupanjeZed(root: string, podana: string, odv: OdvZaupanja = {}): Promise<(() => Promise<boolean>) | null> {
  // Zed zapise pravo pot: prek simbolne povezave bi bila ze zaupana mapa videti neznana
  const mapa = await realpath(podana).catch(() => podana);
  const k = odv.k ?? kontekstUpravljanja(root);
  const stanje = odv.stanje ?? ((m: string) => stanjeZaupanja(m));
  const ustavljeno = odv.ustavljeno ?? (() => ustavljenoVse(root));
  const cakaj = odv.cakaj ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const neznana = async () => !(await lstat(path.join(mapa, ".zed")).catch(() => null)) && (await stanje(mapa)) === "neznana";
  // naslov Zedovega okna je ime mape (razred izbere iskanje spodaj)
  const ime = path.basename(mapa);
  const jeNase = async (xid: string) => (await k.podatkiOkna(xid)).naslov === ime;
  const okna = async (vidno: string[], ustreza: (xid: string) => Promise<boolean>): Promise<string[] | null> => {
    const izpis = await k.xdotool(["search", ...vidno, "--name", ".*"]);
    if (izpis === null) return null;
    const nasa: string[] = [];
    for (const x of ((await k.xdotool(["search", ...vidno, "--class", "^dev\\.zed\\.Zed$"])) ?? "").split(/\s+/)) if (/^\d{1,12}$/.test(x) && (await ustreza(x))) nasa.push(x);
    return nasa;
  };
  // ista vrata pred odpiranjem in tik pred tipko (vmes jih lahko lastnik zapre)
  const zaprto = async () => !!(k.okoljeRazlog() || (await k.stikali(true)) || (await k.suhoZagon("potrditev mape v Zedu", {}, true, true)) || (await k.zaklep()) || (await ustavljeno()));
  if (!k.program("xdotool") || (await zaprto()) || !(await neznana())) return null;
  // search brez zadetka vrne napako: poizvedba po vseh oknih loci »ni Zeda« od »xdotool ne dela«
  // zaprto pravilo: ime kjerkoli v naslovu katerega koli okna Zeda (pomanjsano, »ime — datoteka«, vec korenov) = Lina ne potrdi
  if ((await okna([], async (x) => (await k.podatkiOkna(x)).naslov.includes(ime)))?.length !== 0) return null;
  return async () => {
    let xid: string | undefined;
    for (let t = 0; t < ROK_OKNA_MS && !xid; t += 500) {
      await cakaj(500);
      const o = await okna(["--onlyvisible"], jeNase);
      if (o?.length === 1) xid = o[0];
    }
    if (!xid) return false;
    const okno = xid;
    await cakaj(2000); // vprasanje se narise po naslovu
    const oddano = await zaporednoMiska(async () => {
      if (await zaprto()) return false;
      return (await pritisniTipke(k, okno, "Return", async () => ((await ustavljeno()) || !(await jeNase(okno)) || !(await neznana()) ? "ni okna za potrditev" : null))) === null;
    });
    if (!oddano) return false;
    for (let t = 0; t < ROK_POTRDITVE_MS; t += 500) {
      await cakaj(500);
      if ((await stanje(mapa)) === "zaupana") return true;
    }
    return false;
  };
}
