/**
 * Izvedba lokalnih ukazov lastnika (lokalni-ukazi.ts) brez modela, z istimi vrati kot orodja modela (upravljanje-zaslona.server.ts):
 * stikali »videti« in »upravljati«, nacin dry-run in ozadje, okolje (X11), zaklenjen zaslon, ena miska naenkrat.
 * Cilj: okno pod Lino (oknoVOspredju) ali okno pod kazalcem; nikoli okno Line ali zasebno okno (posta, klepet, gesla, banka).
 * Tipke in vpis gredo v okno s fokusom, zato Lina okno aktivira in TIK PRED tipkami preveri, da je v ospredju res to okno.
 * Ukaz lastnika je hkrati njegova potrditev (kot v OpenSkyju: vgrajeni ukazi se izvedejo takoj).
 * Klicatelj: asistent-pogovor.server.ts (samo lastnikovo besedilo po requireOwner, brez priponk).
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { IzidOrodja } from "./orkestrator.ts";

/** izVirov: rezultat nosi besedilo tujega okna (imena elementov, naslov) - v zgodovini je podatek, ne Linina izjava. */
export type IzidLokalnega = { ok: true; rezultat: string; izVirov?: true } | { ok: false; napaka: string; izVirov?: true };
/** Vrata vracajo samo ok/napaka; drugo (cakanje) pri lokalnem ukazu ne obstaja. */
const izVrat = (i: IzidOrodja): IzidLokalnega => ("ok" in i ? (i.ok ? { ok: true, rezultat: i.rezultat } : i) : { ok: false, napaka: "Lokalni ukaz ni mogoč." });
import { LokalniUkazi, MAPE, type CiljOdpiranja, type LokalniUkaz } from "./lokalni-ukazi.ts";
import { kontekstUpravljanja, orodjaUpravljanja, prepovedanoOkno, vezavaNaloge, zaporednoMiska, type OdvisnostiUpravljanja, type VezavaOkna } from "./upravljanje-zaslona.server.ts";
import { resolveDataDir } from "./store.server.ts";

export type OdvisnostiLokalnih = OdvisnostiUpravljanja & {
  /** Zagon programa v ozadju (preizkus: lazen); vrne true, ce je proces zagnan. */
  zazeni?: (program: string, args: string[], env: NodeJS.ProcessEnv) => Promise<boolean>;
};

/** Element okna za »klikni N« in »pokaži na« (iz drevesa dostopnosti, zaslonske koordinate). */
type Element = { id: string; vloga: string; ime: string; obseg: number[] | null };
export type UkazStreznika = LokalniUkaz | { vrsta: "potrdi_klik"; el: Element; okno: Okno };
/** Lokalni ukazi imajo svojo »nalogo« za vezavo okna, eno na mapo podatkov (vezava se ob vsakem ukazu naredi znova za okno pod Lino). */
const nalogaLokalnih = (root: string) => `o-${createHash("sha256").update(`lokalni:${root}`).digest("hex").slice(0, 16)}`;
/** Okno, iz katerega je seznam: klik po »da« samo, ce je vezano isto okno (isti id, PID in cas zagona procesa). */
type Okno = { xid: string; pid: number; zagon: string };
const KLIK = ["click", "press", "activate", "toggle", "jump"];
const ROK_STEVILK_MS = 5 * 60_000;
const ROK_POTRDITVE_MS = 60_000;
const stevilke = new Map<string, { cas: number; elementi: Element[]; okno: Okno }>();
/** vprasanje: besedilo »Kliknem N?«; »da« potrdi samo, ce je to zadnje Linino sporocilo v pogovoru. */
const cakajociKlik = new Map<string, { cas: number; el: Element; okno: Okno; vprasanje: string }>();
/** Sporocilo, ki ne gre skozi lokalne ukaze (priponka, ponovitev s sibkejsim), zavrze cakajoci klik. */
export function zavrziCakajociKlik(dir: string | undefined): void {
  cakajociKlik.delete(resolveDataDir(dir));
}

const stanja = new Map<string, LokalniUkazi>();
const stanje = (root: string) => {
  let s = stanja.get(root);
  if (!s) stanja.set(root, (s = new LokalniUkazi()));
  return s;
};
/** Razbere ukaz s stanjem »še malo« za to mapo podatkov (null = ni lokalni ukaz, gre modelu). zadnjiLinin: zadnje Linino sporocilo v pogovoru. */
export function lokalniUkazIzBesedila(dir: string | undefined, besedilo: string, zadnjiLinin?: string): UkazStreznika | null {
  const root = resolveDataDir(dir);
  // »da« velja samo za sporocilo takoj za vprasanjem »Kliknem N?« (zadnje Linino sporocilo, ne izid naloge vmes) in eno minuto; vsako drugo sporocilo ga zavrze
  const c = cakajociKlik.get(root);
  cakajociKlik.delete(root);
  if (c && Date.now() - c.cas < ROK_POTRDITVE_MS && zadnjiLinin === c.vprasanje && /^(?:da|ja|yes)[.!]?$/i.test(besedilo.trim())) return { vrsta: "potrdi_klik", el: c.el, okno: c.okno };
  return stanje(root).razberi(besedilo);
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

const OPIS: Record<UkazStreznika["vrsta"], string> = {
  stevilke: "številke elementov", klikni_st: "klik po številki", pokazi: "kazalec na element", potrdi_klik: "potrjen klik",
  drsi: "drsenje", tipke: "tipke", klik: "klik", vpisi: "vpis", oznaka: "oznaka na zaslonu", odpri: "odpiranje", posnetek: "posnetek zaslona", snemaj: "snemanje zaslona",
};

type Kontekst = ReturnType<typeof kontekstUpravljanja>;
type VOknu = Extract<LokalniUkaz, { vrsta: "drsi" | "tipke" | "klik" | "vpisi" }>;

/** Izvede lokalni ukaz; odgovor je kratek opis za pogovor (uspeh ali razlog z navodilom). */
export async function izvediLokalniUkaz(dir: string | undefined, u: UkazStreznika, odv: OdvisnostiLokalnih = {}): Promise<IzidLokalnega> {
  const k = kontekstUpravljanja(dir, odv);
  const r = k.okoljeRazlog();
  if (r) return { ok: false, napaka: r };
  // tudi »odpri«: v nacinu »Ozadje« brez Lininega zaslona bi se program odprl na lastnikovem zaslonu
  const off = await k.stikali(true);
  if (off) return izVrat(off);
  // vpisano besedilo (lahko geslo) ne gre v opis dry-run: ta pride v odgovor, zgodovino in spomin
  const namen = JSON.stringify(u.vrsta === "vpisi" ? { vrsta: u.vrsta, znakov: u.besedilo.length } : u);
  const suho = await k.suhoZagon(`lokalni ukaz (${OPIS[u.vrsta]})`, { namen }, true, true);
  if (suho) return izVrat(suho);
  if (await k.zaslonZaklenjen()) return { ok: false, napaka: k.ZAKLENJEN };
  if (u.vrsta === "odpri") return odpri(k, u.kaj, odv);
  if (u.vrsta === "klikni_st") return kliknemN(k.root, u.st);
  // izpis in napake teh ukazov nosijo besedilo tujega okna (imena, naslov): v zgodovini so podatek
  if (u.vrsta === "stevilke" || u.vrsta === "pokazi" || u.vrsta === "potrdi_klik") return { ...(await vDrevesu(k, u, odv)), izVirov: true };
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

/** Tik pred klikom gumba miske: kazalec je se vedno na (x, y) nad oknom xid (vmes se pojavi okno ali obvestilo, uporabnik premakne misko). */
async function seVedno(k: Kontekst, x: number, y: number, xid: string): Promise<boolean> {
  // naslov se lahko spremeni v istem oknu (zavihek brskalnika postane pošta ali banka): znova preverimo, nato položaj zadnji
  if (typeof (await dovoljeno(k, xid)) === "string") return false;
  const p = await podKazalcem(k);
  return !!p && p.xid === xid && p.x === x && p.y === y;
}
const DRUGO_OKNO = "Pod kazalcem je medtem drugo okno ali se kazalec premika: Lina ni kliknila.";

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
      if (!(await seVedno(k, p!.x, p!.y, p!.xid))) return { ok: false, napaka: DRUGO_OKNO };
      const ok = await k.xdotool(["click", "--repeat", String(u.krat), "--delay", "80", String(u.gumb)]);
      const kaj = u.krat === 2 ? "Dvokliknila" : u.gumb === 3 ? "Desno kliknila" : "Kliknila";
      return ok === null ? { ok: false, napaka: "Klik ni uspel (xdotool)." } : { ok: true, rezultat: `${kaj} sem na kazalcu.` };
    }
    // drsenje: pod kazalcem, ce je tam dovoljeno okno; sicer kazalec na sredino okna pod Lino
    let cilj = typeof pod === "string" ? null : p!;
    if (!cilj) {
      const o = await k.oknoVOspredju();
      if (typeof o === "string") return { ok: false, napaka: o };
      if (prepovedanoOkno(o.razred, o.naslov)) return { ok: false, napaka: "Okno pod Lino je zasebno (pošta, klepet, gesla, banka): Lina ga ne upravlja." };
      const g = await k.obsegOkna(o.xid);
      if (!g) return { ok: false, napaka: "Velikosti okna ni mogoče ugotoviti (xwininfo)." };
      cilj = { x: g.X + Math.floor(g.WIDTH / 2), y: g.Y + Math.floor(g.HEIGHT / 2), xid: o.xid };
      if ((await k.xdotool(["mousemove", "--sync", String(cilj.x), String(cilj.y)])) === null) return { ok: false, napaka: "Premik kazalca ni uspel." };
    }
    // sredina okna pod Lino je lahko pokrita (okno Line, zasebno okno): kolesce samo, ce je na tocki res to okno
    if (!(await seVedno(k, cilj.x, cilj.y, cilj.xid))) return { ok: false, napaka: DRUGO_OKNO };
    const koraki = Math.max(1, Math.round(Math.abs(u.dy) / 100));
    const ok = await k.xdotool(["click", "--repeat", String(koraki), "--delay", "15", u.dy < 0 ? "4" : "5"]);
    return ok === null ? { ok: false, napaka: "Drsenje ni uspelo (xdotool)." } : { ok: true, rezultat: `Pomaknila sem ${u.dy < 0 ? "gor" : "dol"} (lokalno, brez modela).` };
  }
  // tipke in vpis: okno pod Lino aktiviraj, preveri naslov in kot ZADNJI klic pred tipkami preveri, da je res v ospredju
  const o = await k.oknoVOspredju();
  if (typeof o === "string") return { ok: false, napaka: o };
  if (prepovedanoOkno(o.razred, o.naslov)) return { ok: false, napaka: "Okno pod Lino je zasebno (pošta, klepet, gesla, banka): Lina vanj ne tipka. Naredite to sami." };
  await k.xdotool(["windowactivate", "--sync", o.xid]);
  // zavihek ali naslov se je lahko med aktivacijo spremenil v zasebnega
  const zdaj = await k.podatkiOkna(o.xid);
  if (!zdaj.razred || prepovedanoOkno(zdaj.razred, zdaj.naslov)) return { ok: false, napaka: "Okno je medtem postalo zasebno ali neznano: Lina ni pritisnila ničesar." };
  // fokus zadnji (med branjem naslova ga lahko prevzame drugo okno, npr. okno za geslo); vmes ni nobenega klica vec
  if ((await k.xdotool(["getactivewindow"])) !== o.xid) return { ok: false, napaka: "Okno se ni postavilo v ospredje, zato Lina ni pritisnila ničesar (tipke bi šle v drugo okno)." };
  const ok = u.vrsta === "tipke"
    ? await k.xdotool(["key", "--clearmodifiers", u.tipke])
    // besedilo (lahko geslo) po standardnem vhodu, ne v argumentih: /proc/<pid>/cmdline vidi vsak proces uporabnika
    : await k.xdotool(["type", "--clearmodifiers", "--delay", "12", "--file", "-"], u.besedilo);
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
    // samo absolutna pot v domaci mapi (xdg-user-dir lahko vrne karkoli iz user-dirs.dirs); razresene povezave na obeh straneh (~/Prenosi -> /etc)
    const [pravaPot, pravDom] = pot && path.isAbsolute(pot) ? await Promise.all([realpath(pot), realpath(dom)]).catch(() => ["", ""]) : ["", ""];
    const rel = pravaPot && pravDom ? path.relative(pravDom, pravaPot) : "..";
    if (rel.startsWith("..") || path.isAbsolute(rel)) return { ok: false, napaka: `Mape »${kaj}« ni mogoče najti (xdg-user-dir).` };
    const xo = k.program("xdg-open");
    if (!xo || !(await zazeni(xo, [pravaPot], env))) return { ok: false, napaka: "Odpiranje mape ni uspelo (xdg-open)." };
    return { ok: true, rezultat: `Odprla sem mapo ${kaj}.` };
  }
  for (const [ime, ...args] of PROGRAMI[kaj as keyof typeof PROGRAMI]) {
    const prog = k.program(ime!);
    if (!prog) continue;
    if (await zazeni(prog, args.map((x) => (x === "~" ? dom : x)), env)) return { ok: true, rezultat: `Odprla sem ${kaj}.` };
  }
  return { ok: false, napaka: `Za »${kaj}« na tem računalniku ni nameščenega programa.` };
}

/** Okno pod Lino veze na nalogo lokalnih ukazov prek orodja dovoli_okno (iste preverbe: zasebno, PID, cas zagona, drevo). */
async function vezi(k: Kontekst, odv: OdvisnostiLokalnih): Promise<VezavaOkna | string> {
  const o = await k.oknoVOspredju();
  if (typeof o === "string") return o;
  // zasebno okno in okno Line zavrne dovoli_okno_racunalnika sam
  const dovoli = orodjaUpravljanja(k.root, odv).find((x) => x.definicija.ime === "dovoli_okno_racunalnika")!;
  // lastnikov ukaz je potrditev vezave (kot »Dovoli enkrat«), samo za okno, ki je zdaj pod Lino
  const iz = await dovoli.izvedi({ okno: o.xid, aplikacija: o.razred, naslov: o.naslov, namen: "lokalni ukaz lastnika" }, { nalogaId: nalogaLokalnih(k.root), signal: AbortSignal.timeout(20_000), potrjeno: true });
  if (!("ok" in iz) || !iz.ok) return "ok" in iz && !iz.ok ? iz.napaka : "Okna ni mogoče dovoliti.";
  const v = await k.vezava(nalogaLokalnih(k.root));
  if (typeof v === "string") return v;
  if (!v.bus || !v.okno) return "Aplikacija pod Lino nima drevesa dostopnosti, zato številk in »pokaži na« ni.";
  return v;
}

async function elementiOkna(k: Kontekst, v: VezavaOkna): Promise<Array<Element & { klik: boolean }> | string> {
  const h = await k.pomocnik("drevo", { ...k.argVezave(v), najvec: 300, rokMs: k.rokIskanja() });
  if (h.ok !== true || !Array.isArray(h.vozlisca)) return k.razlogPomocnika(h);
  return (h.vozlisca as Record<string, unknown>[])
    .filter((e) => e.vloga !== "geslo" && typeof e.id === "string")
    .map((e) => ({
      id: e.id as string,
      vloga: String(e.vloga ?? ""),
      ime: String(e.ime ?? ""),
      obseg: Array.isArray(e.obseg) && e.obseg.length === 4 ? e.obseg.map(Number) : null,
      klik: Array.isArray(e.dejanja) && e.dejanja.some((d) => KLIK.includes(String(d))),
    }));
}

const kratko = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);
const norm = (s: string) => s.toLowerCase().replace(/[čć]/g, "c").replace(/š/g, "s").replace(/ž/g, "z").replace(/\s+/g, " ").trim();
const BESEDE_VLOG = /^(?:gumb|gumbu|povezav[ao]|polje|meni|zavihek|button|link|field|menu|tab) | (?:gumb|povezava|polje|button|link|field)$/g;

async function vDrevesu(k: Kontekst, u: Extract<UkazStreznika, { vrsta: "stevilke" | "pokazi" | "potrdi_klik" }>, odv: OdvisnostiLokalnih): Promise<IzidLokalnega> {
  if (u.vrsta === "potrdi_klik") {
    stevilke.delete(k.root);
    const zdaj = vezavaNaloge(nalogaLokalnih(k.root));
    if (!zdaj || zdaj.xid !== u.okno.xid || zdaj.pid !== u.okno.pid || zdaj.zagon !== u.okno.zagon) return { ok: false, napaka: "Okno se je od seznama številk zamenjalo: Lina ni kliknila. Recite znova »pokaži številke«." };
    // dejanje dostopnosti (brez miske) prek orodja: znova preveri vezavo, vlogo in ime elementa
    const dej = orodjaUpravljanja(k.root, odv).find((x) => x.definicija.ime === "dejanje_v_oknu_racunalnika")!;
    const iz = await dej.izvedi({ id: u.el.id, vloga: u.el.vloga, ime: u.el.ime, dejanje: "klik", namen: "klikni N (lastnik potrdil z »da«)" }, { nalogaId: nalogaLokalnih(k.root), signal: AbortSignal.timeout(20_000), potrjeno: true });
    return "ok" in iz ? (iz.ok ? { ok: true, rezultat: iz.rezultat, izVirov: true } : iz) : { ok: false, napaka: "Klik ni uspel." };
  }
  const v = await vezi(k, odv);
  if (typeof v === "string") return { ok: false, napaka: v };
  // nova vezava (tudi »pokaži na«) razveljavi star seznam stevilk
  stevilke.delete(k.root);
  const el = await elementiOkna(k, v);
  if (typeof el === "string") return { ok: false, napaka: el };
  if (u.vrsta === "stevilke") {
    const klik = el.filter((e) => e.klik).slice(0, 60).map(({ id, vloga, ime, obseg }) => ({ id, vloga, ime, obseg }));
    if (!klik.length) return { ok: false, napaka: "V oknu pod Lino ni elementov, na katere bi lahko kliknila." };
    stevilke.set(k.root, { cas: Date.now(), elementi: klik, okno: { xid: v.xid, pid: v.pid, zagon: v.zagon } });
    const vrstice = klik.map((e, i) => `${i + 1}. [${kratko(e.vloga, 30)}] ${kratko(e.ime, 80) || "(brez imena)"}`);
    return { ok: true, izVirov: true, rezultat: `Elementi okna pod Lino (recite »klikni N«):\n${vrstice.join("\n")}` };
  }
  // pokazi: enako ime ali en sam element, katerega ime vsebuje iskano (brez besed vlog: »gumb Shrani« = »Shrani«); vec zadetkov = vprasaj
  const isci = norm(u.ime).replace(BESEDE_VLOG, "").trim();
  if (!isci) return { ok: false, napaka: "Povejte ime elementa." };
  const enaki = el.filter((e) => norm(e.ime) === isci);
  const zadetki = enaki.length ? enaki : el.filter((e) => e.ime && norm(e.ime).includes(isci));
  if (zadetki.length > 1) return { ok: false, napaka: `Več elementov ustreza »${kratko(u.ime, 80)}«: ${zadetki.slice(0, 10).map((e) => `[${kratko(e.vloga, 30)}] »${kratko(e.ime, 80)}«`).join(", ")}. Povejte celo ime.` };
  const z = zadetki[0];
  if (!z?.obseg) return { ok: false, napaka: `Elementa »${kratko(u.ime, 80)}« v oknu pod Lino ni.` };
  const g = await k.obsegOkna(v.xid);
  const [x, y, w, h] = z.obseg as [number, number, number, number];
  const cx = Math.round(x + w / 2), cy = Math.round(y + h / 2);
  // kazalec samo znotraj okna, ki ga je Lina vezala
  if (!g || cx < g.X || cy < g.Y || cx >= g.X + g.WIDTH || cy >= g.Y + g.HEIGHT) return { ok: false, napaka: "Element je zunaj okna (ni viden)." };
  const ok = await zaporednoMiska(() => k.xdotool(["mousemove", String(cx), String(cy)]));
  return ok === null ? { ok: false, napaka: "Premik kazalca ni uspel." } : { ok: true, izVirov: true, rezultat: `Kazalec je na [${kratko(z.vloga, 30)}] »${kratko(z.ime, 80)}«.` };
}

/** »klikni N«: samo vprasanje; klik sele po lastnikovem »da« v naslednjem sporocilu. */
function kliknemN(root: string, st: number): IzidLokalnega {
  const s = stevilke.get(root);
  if (!s || Date.now() - s.cas > ROK_STEVILK_MS) return { ok: false, napaka: "Najprej recite »pokaži številke« (seznam velja 5 minut)." };
  const el = s.elementi[st - 1];
  if (!el) return { ok: false, napaka: `Številke ${st} ni (seznam ima ${s.elementi.length} elementov).` };
  const vprasanje = `Kliknem ${st}: [${kratko(el.vloga, 30)}] »${kratko(el.ime, 80) || "(brez imena)"}«? Odgovorite »da« (velja 1 minuto).`;
  cakajociKlik.set(root, { cas: Date.now(), el, okno: s.okno, vprasanje });
  return { ok: true, izVirov: true, rezultat: vprasanje };
}
