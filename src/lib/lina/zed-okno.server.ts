/**
 * Okno Zeda, ki ga je odprla Lina, za seboj tudi zapre (lastnik 26. 12. 2026: »Lina more znati za seboj zapreti zed ko ga ne potrebuje
 * in odpreti ko ga potrebuje«). Vsa okna Zeda so en proces in lastnikova so med njimi, zato Lina zapre samo okno, ki ga pred njenim
 * zagonom ni bilo in ga lastnik se ni uporabil: naslov je se vedno golo ime mape (odprta datoteka naslov spremeni), v mapi ni pogovora z
 * kateremukoli agentu ne odprtega terminala in okno ni v ospredju (ali je racunalnik vsaj 2 min pri miru). Okna si ne zapomni, ce ima Zed odprto
 * drugo mapo z istim imenom (naslov ju ne loci). Okno, ki si ga deli vec nalog v isti mapi, zapre zadnja. V dvomu okno ostane in
 * je odtlej lastnikovo. Zapre ga »wmctrl -ic« (prosnja oknu; Zed neshranjeno in sejo shrani sam, izmerjeno na 1.33.0); xdotool windowclose
 * in windowkill okno unicita, zato ju ni niti kot rezerve. Zapis o oknu je samo v pomnilniku: po ponovnem zagonu Line okno ostane.
 * Komentarji brez sumnikov.
 */
import { lstat, readdir, readFile, readlink } from "node:fs/promises";
import path from "node:path";
import { kontekstUpravljanja, zaporednoMiska } from "./upravljanje-zaslona.server.ts";
import { ustavljenoVse } from "./vrata-dejanj.server.ts";
import { preberiDelo } from "./zed-delo.server.ts";
import { drugaMapaZImenom, pogovorVBaziZeda, pravaPot } from "./zed-zaupanje.server.ts";

type Kontekst = ReturnType<typeof kontekstUpravljanja>;
type Zapis = { xid: string; pid: number; mapa: string; naslov: string; root: string; od: number; dom?: string };
/** Okno je obljuba, ker se naloga lahko konca, preden je najdeno; [nalog] = koliko nalog ga se rabi, [zapira] = koliko zapiranj se tece. */
type Vnos = { iskanje: Promise<Zapis | null>; nalog: number; zapira: number };
/** ni = Lininega okna ni (vec); pusceno = okno ostane odprto ali izid ni znan. */
export type IzidZaprtja = "zaprto" | "pusceno" | "ni";
export type OdvOkna = {
  k?: Kontekst;
  /** Domaca mapa, iz katere Zed bere bazo. */
  dom?: string;
  cakaj?: (ms: number) => Promise<void>;
  /** V mapi po odprtju okna tece ali je tekel pogovor z agentom v Zedu; privzeto iz <root>/zed-delo (Lina) in Zedove baze (vsi agenti). */
  agentDela?: (mapa: string) => Promise<boolean>;
  pogovorVBazi?: (mapa: string, od: number, dom?: string) => Promise<boolean>;
  /** Zed ima odprto drugo mapo z istim imenom; privzeto iz Zedove baze. */
  drugaMapa?: (mapa: string, dom?: string) => Promise<boolean>;
  /** V Zedovem terminalu je odprta lupina v tej mapi. */
  terminal?: (pid: number, mapa: string) => Promise<boolean>;
};

const RAZRED = "dev.zed.Zed";
const ROK_OKNA_MS = 20_000;
const ROK_ZAPRTJA_MS = 5_000;
const PONOVI_MS = 30_000;
const ROK_AKTIVNEGA_MS = 30 * 60_000;
const MIRUJE_MS = 2 * 60_000;
const ROK_NALOGE_MS = 24 * 60 * 60_000;

/** Linina okna po pravi poti mape. */
const odprta = new Map<string, Vnos>();

const privzetoCakaj = (ms: number) => new Promise<void>((r) => void setTimeout(r, ms).unref());

/** Vsa okna zaslona, tudi skrita; null = xdotool ne dela (iskanje samo po razredu bi brez Zeda prav tako vrnilo napako). */
async function vsaOkna(k: Kontekst): Promise<Set<string> | null> {
  const izpis = await k.xdotool(["search", "--name", ".*"]);
  return izpis ? new Set(izpis.split(/\s+/)) : null;
}

/**
 * Pred zagonom Zeda: posnetek oken in funkcija, ki po zagonu v ozadju najde novo okno (true = najdeno). null = okna si Lina ne bo
 * zapomnila (ni X11, opazovanje »Nikoli«, xdotool ne dela: brez posnetka bi bilo lastnikovo okno videti novo).
 */
export async function pripraviOkno(root: string, podana: string, odv: OdvOkna = {}): Promise<(() => Promise<boolean>) | null> {
  const mapa = await pravaPot(podana).catch(() => null); // Zed v naslovu pokaze ime prave mape
  if (mapa === null) return null;
  const k = odv.k ?? kontekstUpravljanja(root);
  const cakaj = odv.cakaj ?? privzetoCakaj;
  if (k.okoljeRazlog() || (await k.stikali(false))) return null;
  const prej = await vsaOkna(k);
  if (!prej) return null;
  // ura datotek zaostaja za Date.now() (izmerjeno 1 ms); v dvomu je pogovor nov in okno ostane
  const od = Date.now() - 2_000;
  const naslov = path.basename(mapa);
  const isci = async (): Promise<Zapis | null> => {
    let prejsnje = "";
    for (let t = 0; t < ROK_OKNA_MS; t += 500) {
      await cakaj(500);
      const nova = ((await k.xdotool(["search", "--class", "^dev\\.zed\\.Zed$"])) ?? "").split(/\s+/).filter((x) => /^\d{1,12}$/.test(x) && !prej.has(x));
      const podatki = await k.podatkiOken(nova);
      const nasa = nova.map((xid, i) => ({ xid, ...podatki[i]! })).filter((o) => o.razred === RAZRED && o.naslov === naslov && o.pid);
      if (nasa.length > 1) return null;
      const okno = nasa[0];
      // dvakrat zapored edino: drugo enako okno (obnovljena seja, lastnikov klik) lahko pride tik za prvim
      if (okno && okno.xid === prejsnje) return (await (odv.drugaMapa ?? drugaMapaZImenom)(mapa, odv.dom)) ? null : { xid: okno.xid, pid: okno.pid, mapa, naslov, root, od, dom: odv.dom };
      prejsnje = okno?.xid ?? "";
    }
    return null;
  };
  return async () => {
    const iskanje = isci().catch(() => null);
    odprta.set(mapa, { iskanje, nalog: 0, zapira: 0 });
    return (await iskanje) !== null;
  };
}

/** Koliko ms lastnik ni uporabil miske ali tipkovnice; 0 = ni mogoce izmeriti. shortcut: samo Cinnamon (Mint); GNOME, ko bo preizkusen. */
async function mirovanje(k: Kontekst): Promise<number> {
  const busctl = k.program("busctl");
  const ime = "org.cinnamon.Muffin.IdleMonitor";
  const izpis = busctl
    ? await k.izvedi(busctl, ["--user", "--auto-start=no", "--timeout=2", "call", ime, "/org/cinnamon/Muffin/IdleMonitor/Core", ime, "GetIdletime"], { timeout: 3000, env: k.ozkoOkolje() }).then((r) => k.besedilo(r.stdout), () => "")
    : "";
  return Number(/^t (\d{1,15})\s*$/.exec(izpis)?.[1] ?? 0);
}

/**
 * Lupina v Zedovem terminalu: otrok procesa Zeda s terminalom (tty) in delovno mapo v tej mapi. Streznik jezika in agent terminala nimata.
 * shortcut: lupine, ki je presla v drugo mapo, ne prepozna; ce bo Zed povedal, kateremu oknu pripada, uporabi to.
 */
export async function terminalVMapi(pid: number, mapa: string, proc = "/proc"): Promise<boolean> {
  for (const p of (await readdir(proc)).filter((x) => /^\d+$/.test(x))) {
    const vrstica = await readFile(path.join(proc, p, "stat"), "utf8").catch(() => "");
    // ime programa v oklepajih ima lahko presledke in oklepaje; za njim so stanje, ppid, pgrp, seja, tty
    const polja = vrstica.slice(vrstica.lastIndexOf(")") + 2).split(" ");
    if (Number(polja[1]) !== pid || !Number(polja[4])) continue;
    const kje = await readlink(path.join(proc, p, "cwd")).catch(() => mapa);
    if (kje === mapa || kje.startsWith(`${mapa}/`)) return true;
  }
  return false;
}

/** Zapis pogovora se ob vsakem utripu prepise, zato cas datoteke pove, ali je nastal ali utripnil po odprtju okna. Neberljivo = vrze. */
async function pogovorVZedu(root: string, mapa: string, od: number): Promise<boolean> {
  const delo = path.join(root, "zed-delo");
  const imena = await readdir(delo).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
  for (const ime of imena.filter((i) => i.endsWith(".json"))) {
    const pot = path.join(delo, ime);
    if ((await lstat(pot)).mtimeMs < od) continue;
    // isto omejeno branje kot za telefon: povezava, cev ali prevelika datoteka Line ne ustavi
    const d = await preberiDelo(pot, ime.slice(0, -".json".length));
    if (!d) throw new Error("zapisa pogovora ni mogoce razbrati");
    if ((await pravaPot(d.cwd)) === mapa) return true;
  }
  return false;
}

/**
 * Zapre okno, ki ga je Lina odprla za to mapo. Nikoli ne vrze; ce je okno v ospredju, traja do 30 min (ne cakaj nanjo v nalogi).
 * Vrata: lastnikova stikala (upravljanje, opazovanje, nacin »Ozadje«), dry-run in »Ustavi vse« veljajo, ker je zapiranje dejanje na
 * lastnikovem namizju. Zaklep zaslona ne velja: varuje pred tipkami in kliki, ki bi sli v okno zaklepa, tu pa gre prosnja enemu
 * znanemu oknu in izid se izmeri; naloga, narocena s telefona, se praviloma konca pri zaklenjenem racunalniku. Tudi prepovedanoOkno
 * (posta, gesla, Lina) ne velja: razred je preverjeno Zed, naslov pa samo ime mape, ki je lahko »lina-...« ali »mail-...«.
 */
async function zapriOkno(v: Vnos, odv: OdvOkna): Promise<IzidZaprtja> {
  try {
    const z = await v.iskanje;
    if (!z) return "ni";
    const { mapa } = z;
    const k = odv.k ?? kontekstUpravljanja(z.root);
    const cakaj = odv.cakaj ?? privzetoCakaj;
    const agentDela = odv.agentDela ?? (async (m: string) => (await pogovorVZedu(z.root, m, z.od)) || (await (odv.pogovorVBazi ?? pogovorVBaziZeda)(m, z.od, z.dom)));
    const wmctrl = k.program("wmctrl");
    if (!wmctrl) return "pusceno";
    const poskus = async (): Promise<IzidZaprtja | "aktivno" | "oddano"> => {
      if (v.nalog > 0 || k.okoljeRazlog() || (await k.stikali(true)) || (await k.suhoZagon("zapiranje okna Zeda", {})) || (await ustavljenoVse(z.root)) || (await agentDela(mapa)) || (await (odv.terminal ?? terminalVMapi)(z.pid, mapa))) return "pusceno";
      const okna = await vsaOkna(k);
      if (!okna) return "pusceno";
      if (!okna.has(z.xid)) return "ni";
      const d = await k.podatkiOkna(z.xid);
      if (d.pid !== z.pid || d.razred !== RAZRED || d.naslov !== z.naslov) return "pusceno";
      // zadnja preverba pred zaprtjem; neznano okno v ospredju velja za nase
      const vOspredju = (await k.xdotool(["getactivewindow"])) ?? "";
      if ((!/^\d{1,12}$/.test(vOspredju) || vOspredju === z.xid) && (await mirovanje(k)) < MIRUJE_MS) return "aktivno";
      await k.izvedi(wmctrl, ["-ic", z.xid], { timeout: 5000, env: k.ozkoOkolje() }).catch(() => undefined);
      return "oddano";
    };
    // v vrsti z drugimi dejanji na zaslonu: med Linino tipko (npr. potrditev mape v Zedu) se okno v ospredju ne sme zamenjati
    let izid = await zaporednoMiska(poskus);
    for (let t = 0; izid === "aktivno" && t < ROK_AKTIVNEGA_MS; t += PONOVI_MS) {
      await cakaj(PONOVI_MS);
      izid = await zaporednoMiska(poskus);
    }
    for (let t = 0; izid === "oddano" && t < ROK_ZAPRTJA_MS; t += 500) {
      await cakaj(500);
      const okna = await vsaOkna(k);
      if (okna && !okna.has(z.xid)) izid = "zaprto";
    }
    return izid === "zaprto" || izid === "ni" ? izid : "pusceno";
  } catch {
    return "pusceno";
  }
}

/** Klic tik po odprtju okna: ko se naloga konca (uspeh ali napaka), zapre njeno okno. Nikoli ne vrze; klicatelj je ne caka (void). */
export async function zapriKoKoncano(podana: string, konec: Promise<unknown>, odv: OdvOkna = {}): Promise<IzidZaprtja> {
  const konecNaloge = konec.catch(() => undefined);
  const mapa = await pravaPot(podana).catch(() => null);
  if (mapa === null) return "pusceno";
  const v = odprta.get(mapa);
  if (!v) return "ni";
  v.nalog++;
  await konecNaloge;
  v.nalog--;
  v.zapira++;
  const izid = await zapriOkno(v, odv);
  v.zapira--;
  // zaprto ali prepusceno lastniku: poznejsa naloga ga nima vec za svojega; dokler drugo zapiranje se caka, mora novo nalogo videti
  if (!v.nalog && !v.zapira && odprta.get(mapa) === v) odprta.delete(mapa);
  return izid;
}

/** Zapre takoj: naloga je ze koncana. */
export const zapriVZedu = (mapa: string, odv: OdvOkna = {}): Promise<IzidZaprtja> => zapriKoKoncano(mapa, Promise.resolve(), odv);

/** Konec naloge orkestratorja ali projekta (za zapriKoKoncano): koncna faza ali dvakrat zapored null (ni je vec). Neuspelo branje ni konec; naloga, ki po 24 h se ni koncana, ga nima (okno ostane). */
export async function cakajKonecNaloge(preberiFazo: () => Promise<string | null>, odv: Pick<OdvOkna, "cakaj"> = {}): Promise<void> {
  const cakaj = odv.cakaj ?? privzetoCakaj;
  let prej: string | null = "";
  for (let t = 0; t < ROK_NALOGE_MS; t += 15_000) {
    const faza = await preberiFazo().catch(() => "");
    // preberiProjekt vrne null tudi, ko datoteke za hip ni mogoce prebrati
    if (faza === null && prej === null) return;
    prej = faza;
    if (faza !== null && ["koncano", "ustavljeno", "napaka", "narejeno", "ni-narejeno"].includes(faza)) return;
    await cakaj(15_000);
  }
  await new Promise<never>(() => undefined);
}
