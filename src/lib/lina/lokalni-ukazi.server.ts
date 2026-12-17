/**
 * Izvedba lokalnih ukazov lastnika (lokalni-ukazi.ts) brez modela, z istimi vrati kot orodja modela (upravljanje-zaslona.server.ts):
 * stikali »videti« in »upravljati«, nacin dry-run in ozadje, okolje (X11), zaklenjen zaslon, ena miska naenkrat.
 * Cilj: okno pod Lino (oknoVOspredju) ali okno pod kazalcem; nikoli okno Line ali zasebno okno (posta, klepet, gesla, banka).
 * Tipke in vpis gredo v okno s fokusom, zato Lina okno aktivira in TIK PRED tipkami preveri, da je v ospredju res to okno.
 * Ukaz lastnika je hkrati njegova potrditev (kot v OpenSkyju: vgrajeni ukazi se izvedejo takoj).
 * Klicatelj: asistent-pogovor.server.ts (samo lastnikovo besedilo po requireOwner, brez priponk).
 */
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import type { IzidOrodja } from "./orkestrator.ts";

export type IzidLokalnega = { ok: true; rezultat: string } | { ok: false; napaka: string };
/** Vrata vracajo samo ok/napaka; drugo (cakanje) pri lokalnem ukazu ne obstaja. */
const izVrat = (i: IzidOrodja): IzidLokalnega => ("ok" in i ? (i.ok ? { ok: true, rezultat: i.rezultat } : i) : { ok: false, napaka: "Lokalni ukaz ni mogoč." });
import { LokalniUkazi, MAPE, type CiljOdpiranja, type LokalniUkaz } from "./lokalni-ukazi.ts";
import { kontekstUpravljanja, prepovedanoOkno, zaporednoMiska, type OdvisnostiUpravljanja } from "./upravljanje-zaslona.server.ts";
import { resolveDataDir } from "./store.server.ts";

export type OdvisnostiLokalnih = OdvisnostiUpravljanja & {
  /** Zagon programa v ozadju (preizkus: lazen); vrne true, ce je proces zagnan. */
  zazeni?: (program: string, args: string[], env: NodeJS.ProcessEnv) => Promise<boolean>;
};

const stanja = new Map<string, LokalniUkazi>();
const stanje = (root: string) => {
  let s = stanja.get(root);
  if (!s) stanja.set(root, (s = new LokalniUkazi()));
  return s;
};
/** Razbere ukaz s stanjem »še malo« za to mapo podatkov (null = ni lokalni ukaz, gre modelu). */
export function lokalniUkazIzBesedila(dir: string | undefined, besedilo: string): LokalniUkaz | null {
  return stanje(resolveDataDir(dir)).razberi(besedilo);
}

const XDG_MAPA: Record<(typeof MAPE)[number], string> = { prenosi: "DOWNLOAD", dokumenti: "DOCUMENTS", slike: "PICTURES", videi: "VIDEOS", namizje: "DESKTOP" };
/** Programi (Linux Mint/Cinnamon najprej, nato GNOME); brez lupine, brez argumentov iz besedila. */
const PROGRAMI: Record<Exclude<CiljOdpiranja, (typeof MAPE)[number]>, string[][]> = {
  brskalnik: [["x-www-browser"], ["xdg-open", "about:blank"]],
  datoteke: [["nemo"], ["nautilus"], ["xdg-open", "~"]],
  kalkulator: [["gnome-calculator"], ["mate-calc"], ["galculator"]],
  urejevalnik: [["xed"], ["gnome-text-editor"], ["gedit"]],
  nastavitve: [["cinnamon-settings"], ["gnome-control-center"]],
};

const privzetZagon = (program: string, args: string[], env: NodeJS.ProcessEnv) =>
  new Promise<boolean>((res) => {
    const p = spawn(program, args, { env, stdio: "ignore", detached: true });
    p.once("error", () => res(false));
    p.once("spawn", () => { p.unref(); res(true); });
  });

const OPIS: Record<LokalniUkaz["vrsta"], string> = {
  drsi: "drsenje", tipke: "tipke", klik: "klik", vpisi: "vpis", oznaka: "oznaka na zaslonu", odpri: "odpiranje", posnetek: "posnetek zaslona", snemaj: "snemanje zaslona",
};

type Kontekst = ReturnType<typeof kontekstUpravljanja>;
type VOknu = Extract<LokalniUkaz, { vrsta: "drsi" | "tipke" | "klik" | "vpisi" }>;

/** Izvede lokalni ukaz; odgovor je kratek opis za pogovor (uspeh ali razlog z navodilom). */
export async function izvediLokalniUkaz(dir: string | undefined, u: LokalniUkaz, odv: OdvisnostiLokalnih = {}): Promise<IzidLokalnega> {
  const k = kontekstUpravljanja(dir, odv);
  const r = k.okoljeRazlog();
  if (r) return { ok: false, napaka: r };
  const off = await k.stikali(true, u.vrsta !== "odpri");
  if (off) return izVrat(off);
  const suho = await k.suhoZagon(`lokalni ukaz (${OPIS[u.vrsta]})`, { namen: JSON.stringify(u) }, true, true);
  if (suho) return izVrat(suho);
  if (await k.zaslonZaklenjen()) return { ok: false, napaka: k.ZAKLENJEN };
  if (u.vrsta === "odpri") return odpri(k, u.kaj, odv);
  if (u.vrsta === "oznaka" || u.vrsta === "posnetek" || u.vrsta === "snemaj") {
    return { ok: false, napaka: `Lokalni ukaz »${OPIS[u.vrsta]}« v tej različici Line še ni na voljo.` };
  }
  if (!k.program("xdotool")) return { ok: false, napaka: "Manjka program xdotool. Namestite ga sami: sudo apt install xdotool (Lina ne namešča paketov)." };
  const izid = await zaporednoMiska(() => vOknu(k, u));
  if (izid.ok) stanje(k.root).izvedeno(u);
  return izid;
}

/** Okno pod kazalcem (xdotool getmouselocation); null = ni ga mogoce ugotoviti. */
async function podKazalcem(k: Kontekst): Promise<{ x: number; y: number; xid: string } | null> {
  const s = (await k.xdotool(["getmouselocation", "--shell"])) ?? "";
  const v = (ime: string) => new RegExp(`^${ime}=(\\d{1,12})$`, "m").exec(s)?.[1];
  const [x, y, xid] = [v("X"), v("Y"), v("WINDOW")];
  return x && y && xid ? { x: Number(x), y: Number(y), xid } : null;
}

async function dovoljeno(k: Kontekst, xid: string): Promise<{ razred: string; naslov: string } | string> {
  const d = await k.podatkiOkna(xid);
  // okno brez razreda (otrok okna, koren, namizje) je neznano: zaprto, saj ne vemo, ali je Linino ali zasebno
  if (!d.razred) return "Okna pod kazalcem ni mogoče prepoznati.";
  if (prepovedanoOkno(d.razred, d.naslov)) return "To okno je Linino ali zasebno (pošta, klepet, gesla, banka): Lina ga ne upravlja.";
  return d;
}

async function vOknu(k: Kontekst, u: VOknu): Promise<IzidLokalnega> {
  if (u.vrsta === "klik" || u.vrsta === "drsi") {
    const p = await podKazalcem(k);
    const pod = p ? await dovoljeno(k, p.xid) : "Položaja kazalca ni mogoče ugotoviti.";
    if (u.vrsta === "klik") {
      // klik je vedno na kazalcu (kot v OpenSkyju): kazalec mora biti nad dovoljenim oknom, ne nad Lino
      if (typeof pod === "string") return { ok: false, napaka: `${pod} Za klik postavite kazalec nad okno, kamor naj Lina klikne.` };
      const ok = await k.xdotool(["click", "--repeat", String(u.krat), "--delay", "80", String(u.gumb)]);
      const kaj = u.krat === 2 ? "Dvokliknila" : u.gumb === 3 ? "Desno kliknila" : "Kliknila";
      return ok === null ? { ok: false, napaka: "Klik ni uspel (xdotool)." } : { ok: true, rezultat: `${kaj} sem na kazalcu.` };
    }
    // drsenje: pod kazalcem, ce je tam dovoljeno okno; sicer kazalec na sredino okna pod Lino
    if (typeof pod === "string") {
      const o = await k.oknoVOspredju();
      if (typeof o === "string") return { ok: false, napaka: o };
      if (prepovedanoOkno(o.razred, o.naslov)) return { ok: false, napaka: "Okno pod Lino je zasebno (pošta, klepet, gesla, banka): Lina ga ne upravlja." };
      const g = await k.obsegOkna(o.xid);
      if (!g) return { ok: false, napaka: "Velikosti okna ni mogoče ugotoviti (xwininfo)." };
      if ((await k.xdotool(["mousemove", String(g.X + Math.floor(g.WIDTH / 2)), String(g.Y + Math.floor(g.HEIGHT / 2))])) === null) return { ok: false, napaka: "Premik kazalca ni uspel." };
    }
    const koraki = Math.max(1, Math.round(Math.abs(u.dy) / 100));
    const ok = await k.xdotool(["click", "--repeat", String(koraki), "--delay", "15", u.dy < 0 ? "4" : "5"]);
    return ok === null ? { ok: false, napaka: "Drsenje ni uspelo (xdotool)." } : { ok: true, rezultat: `Pomaknila sem ${u.dy < 0 ? "gor" : "dol"} (lokalno, brez modela).` };
  }
  // tipke in vpis: okno pod Lino aktiviraj in TIK pred tipkami preveri, da je res v ospredju
  const o = await k.oknoVOspredju();
  if (typeof o === "string") return { ok: false, napaka: o };
  if (prepovedanoOkno(o.razred, o.naslov)) return { ok: false, napaka: "Okno pod Lino je zasebno (pošta, klepet, gesla, banka): Lina vanj ne tipka. Naredite to sami." };
  await k.xdotool(["windowactivate", "--sync", o.xid]);
  if ((await k.xdotool(["getactivewindow"])) !== o.xid) return { ok: false, napaka: "Okno se ni postavilo v ospredje, zato Lina ni pritisnila ničesar (tipke bi šle v drugo okno)." };
  // tik pred tipkami znova: zavihek ali naslov se je lahko med aktivacijo spremenil v zasebnega
  const zdaj = await k.podatkiOkna(o.xid);
  if (!zdaj.razred || prepovedanoOkno(zdaj.razred, zdaj.naslov)) return { ok: false, napaka: "Okno je medtem postalo zasebno ali neznano: Lina ni pritisnila ničesar." };
  const ok = u.vrsta === "tipke"
    ? await k.xdotool(["key", "--clearmodifiers", u.tipke])
    : await k.xdotool(["type", "--clearmodifiers", "--delay", "12", "--", u.besedilo]);
  if (ok === null) return { ok: false, napaka: "Pošiljanje tipk ni uspelo (xdotool)." };
  return { ok: true, rezultat: u.vrsta === "tipke" ? `Pritisnila sem ${u.tipke} v oknu pod Lino.` : `Vpisala sem ${u.besedilo.length} znakov v okno pod Lino.` };
}

async function odpri(k: Kontekst, kaj: CiljOdpiranja, odv: OdvisnostiLokalnih): Promise<IzidLokalnega> {
  const zazeni = odv.zazeni ?? privzetZagon;
  const env = k.ozkoOkolje();
  const dom = env.HOME || homedir();
  if ((MAPE as readonly string[]).includes(kaj)) {
    const xdg = k.program("xdg-user-dir");
    const pot = xdg ? await k.izvedi(xdg, [XDG_MAPA[kaj as (typeof MAPE)[number]]], { timeout: 3000, env }).then((r) => k.besedilo(r.stdout).trim()).catch(() => "") : "";
    // samo absolutna pot v domaci mapi (xdg-user-dir lahko vrne karkoli iz user-dirs.dirs)
    const rel = pot && path.isAbsolute(pot) ? path.relative(path.resolve(dom), path.resolve(pot)) : "..";
    if (rel.startsWith("..") || path.isAbsolute(rel)) return { ok: false, napaka: `Mape »${kaj}« ni mogoče najti (xdg-user-dir).` };
    const xo = k.program("xdg-open");
    if (!xo || !(await zazeni(xo, [pot], env))) return { ok: false, napaka: "Odpiranje mape ni uspelo (xdg-open)." };
    return { ok: true, rezultat: `Odprla sem mapo ${kaj}.` };
  }
  for (const [ime, ...args] of PROGRAMI[kaj as keyof typeof PROGRAMI]) {
    const prog = k.program(ime!);
    if (!prog) continue;
    if (await zazeni(prog, args.map((x) => (x === "~" ? dom : x)), env)) return { ok: true, rezultat: `Odprla sem ${kaj}.` };
  }
  return { ok: false, napaka: `Za »${kaj}« na tem računalniku ni nameščenega programa.` };
}
