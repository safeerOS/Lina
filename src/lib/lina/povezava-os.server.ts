/**
 * Povezava OS -> Lina (dogovor v1 s sejo Safeer OS, 17. 12. 2026): Safeer OS preda Lini izgovorjen ali natipkan ukaz lastnika.
 * Vticnica $XDG_RUNTIME_DIR/lina/ukazi.sock (AF_UNIX stream), mapa 0700, vticnica 0600.
 *
 * Kdo se lahko poveze: Node nima SO_PEERCRED; jamstvo je mapa lina 0700 z lastnikom = nas uid (mapa() v kazalec-zaslona.server.ts),
 * zato se povezejo samo procesi istega uporabnika (in root). Lastnik je 17. 12. 2026 izbral moznost A: ukaz z vticnice velja kot
 * lastnikovo sporocilo prek kratke seje v pomnilniku (sejaPovezaveOS, ena zahteva, rok 130 s, preklic v finally).
 *
 * Potrditev: besedilo z vticnice NIKOLI ni lastnikov »da«. Golo pritrdilo (da, ja, ok, potrdi ...) se zavrne vedno; ce Lina caka potrditev,
 * se zavrne tudi besedilo, ki se zacne s pritrdilom (»da, pošlji«); asistentPogovor z izPovezaveOS preskoci vse poti potrditve.
 * Dnevnik: samo vir, dolzina, koda in cas, nikoli vsebina.
 */
import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { sejaPovezaveOS } from "./auth.server.ts";
import { mapa } from "./kazalec-zaslona.server.ts";
import { razberiLokalniUkaz, varenZaGlas, type LokalniUkaz } from "./lokalni-ukazi.ts";
import { jePonudbaPotrditve, jePotrditevMcp, POTRDI_V_LINI } from "./ponudba-potrditve.ts";
import { resolveDataDir } from "./store.server.ts";

export const IME_VTICNICE = "ukazi.sock";
export const DATOTEKA_POVEZAVE = "povezava-os.json";
export const NAJVEC_BAJTOV = 8192;
export const NAJVEC_ZNAKOV = 2000;
export const NAJVEC_ODGOVORA = 4000;
export const ROK_VRSTICE_MS = 3_000;
export const ROK_ODGOVORA_MS = 120_000;
/** Trda meja zasedenosti (enako kot rok seje): zataknjeno delo ne zaklene povezave za vedno. */
export const ROK_TRDI_MS = 130_000;
export const NAJVEC_POVEZAV = 8;
export { POTRDI_V_LINI };

export type Koda = "ok" | "caka_potrditev" | "ni_dovoljeno" | "zavrnjeno" | "zasedeno" | "neveljavno" | "prevelik" | "cas" | "napaka";
export type Odgovor = { v: 1; id?: string; ok: boolean; koda: Koda; besedilo: string; potrebna_potrditev: boolean };
type Zahteva = { besedilo: string; vir: "glas" | "tipkovnica"; jezik: "sl" | "en"; id?: string };
type Sporocilo = { vloga: "lastnik" | "lina"; besedilo: string; cakaPotrditev?: true };
type IzidLokalnega = { ok: true; rezultat: string } | { ok: false; napaka: string };

export type OdvPovezaveOS = {
  /** Mapa podatkov Line (preizkus: zacasna). */
  root?: string;
  /** $XDG_RUNTIME_DIR; prazno = ni streznika. */
  run?: string;
  pogovor?: (besedilo: string, zeton: string, root: string) => Promise<{ ok: boolean; sporocilo: string; zgodovina: Sporocilo[] }>;
  izvedi?: (root: string, u: LokalniUkaz) => Promise<IzidLokalnega>;
  /** Zavrze cakajoci klik ali snemanje (privzeto zavrziCakajociKlik). */
  zavrziKlik?: (root: string) => Promise<void>;
  zgodovina?: (root: string) => Promise<Sporocilo[]>;
  dnevnik?: (vrstica: string) => void;
  /** Ob roku odgovora ustavi pogovor te zahteve (isto kot gumb »Ustavi«; tuj pogovor ostane). */
  prekini?: (root: string) => Promise<void>;
  rokVrsticeMs?: number;
  rokOdgovoraMs?: number;
  rokTrdiMs?: number;
};

/** Krmilni znaki (C0, DEL, C1) in locili vrstic: v besedilu niso dovoljeni (presledek je). */
const KRMILNI = /[\p{Cc}\u2028\u2029]/u;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const NAGOVOR = /^(?:(?:hej|hey|živjo|zivjo),?\s+)?(?:lina,?\s+)?/iu;
/** Unija pritrdil, ki jih Lina sprejme kot »da« (potrditevVPogovoru, cevovod izdaje, n8n, paket, klik). */
const PRITRDILO = "(?:da|ja|yes|yep|ok|okej|okay|potrdi|potrjujem|dovoli|dovolim|odobri|odobrim|approve|confirm|seveda|sure|v redu|lahko|kar daj|izvedi|nadaljuj|začni|zacni|shrani)";
const GOLO_PRITRDILO = new RegExp(`^${PRITRDILO}$`, "iu");
const ZACNE_S_PRITRDILOM = new RegExp(`^${PRITRDILO}(?![\\p{L}\\d])`, "iu");

const brezOkrasja = (s: string) => s.normalize("NFC").trim().replace(NAGOVOR, "").replace(/[\s.,!?…]+$/u, "").replace(/\s+/g, " ");
/** Celo sporocilo je pritrdilo (»da«, »Lina, ok!«, »Potrjujem.«). */
export function jeGoloPritrdilo(besedilo: string): boolean {
  return GOLO_PRITRDILO.test(brezOkrasja(besedilo));
}
const zacneSPritrdilom = (besedilo: string) => ZACNE_S_PRITRDILOM.test(brezOkrasja(besedilo));

const odgovor = (koda: Koda, besedilo = "", id?: string): Odgovor => ({
  v: 1,
  ...(id ? { id } : {}),
  ok: koda === "ok", // pogodba v1: caka_potrditev ima ok=false (ukaz se še ni izvedel)
  koda,
  besedilo: [...besedilo].slice(0, NAJVEC_ODGOVORA).join(""),
  potrebna_potrditev: koda === "caka_potrditev",
});

/** Stikalo povezave: brez datoteke vklopljeno; ce datoteka obstaja, samo {"povezavaOS": true} je vklop (vse drugo, tudi pokvarjeno, izklop). */
export async function povezavaOSVklopljena(root: string): Promise<boolean> {
  let surovo: string;
  try {
    surovo = await readFile(path.join(root, DATOTEKA_POVEZAVE), "utf8");
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT";
  }
  try {
    const j = JSON.parse(surovo) as unknown;
    return !!j && typeof j === "object" && !Array.isArray(j) && (j as { povezavaOS?: unknown }).povezavaOS === true;
  } catch {
    return false;
  }
}

/** Preveri vrstico po dogovoru v1 (neznana polja se prezrejo). */
export function razberiZahtevo(vrstica: string): Zahteva | { napaka: "neveljavno"; id?: string } {
  let j: unknown;
  try {
    j = JSON.parse(vrstica);
  } catch {
    return { napaka: "neveljavno" };
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return { napaka: "neveljavno" };
  const o = j as Record<string, unknown>;
  const id = typeof o.id === "string" && ID.test(o.id) ? o.id : undefined;
  const slabo = { napaka: "neveljavno" as const, ...(id ? { id } : {}) };
  if (o.id !== undefined && !id) return { napaka: "neveljavno" };
  if (o.v !== 1 || o.vrsta !== "ukaz") return slabo;
  if (o.vir !== "glas" && o.vir !== "tipkovnica") return slabo;
  if (o.jezik !== "sl" && o.jezik !== "en") return slabo;
  if (typeof o.besedilo !== "string" || KRMILNI.test(o.besedilo)) return slabo;
  const besedilo = o.besedilo.trim();
  const znakov = [...besedilo].length;
  if (znakov < 1 || znakov > NAJVEC_ZNAKOV) return slabo;
  return { besedilo, vir: o.vir, jezik: o.jezik, ...(id ? { id } : {}) };
}

const privzetPogovor: NonNullable<OdvPovezaveOS["pogovor"]> = async (b, zeton, root) =>
  (await import("./asistent-pogovor.server.ts")).asistentPogovor(b, zeton, root, undefined, undefined, undefined, undefined, true);
const privzetoIzvedi: NonNullable<OdvPovezaveOS["izvedi"]> = async (root, u) => (await import("./lokalni-ukazi.server.ts")).izvediLokalniUkaz(root, u);
const privzetoZavrzi = async (root: string) => (await import("./lokalni-ukazi.server.ts")).zavrziCakajociKlik(root);
const privzetoPrekini = async (root: string) => void (await import("./asistent-pogovor.server.ts")).ustaviPogovorPovezaveOS(root);
const privzetaZgodovina: NonNullable<OdvPovezaveOS["zgodovina"]> = async (root) => (await import("./asistent-pogovor.server.ts")).preberiZgodovino(root);

/** Obdela eno veljavno zahtevo (brez okvirjanja in roka). */
async function izvedi(z: Zahteva, root: string, odv: OdvPovezaveOS): Promise<Odgovor> {
  if (!(await povezavaOSVklopljena(root))) return odgovor("ni_dovoljeno", "Povezava OS je v Lini izklopljena.", z.id);
  const zgodovina = await (odv.zgodovina ?? privzetaZgodovina)(root).catch(() => [] as Sporocilo[]);
  const zadnja = [...zgodovina].reverse().find((s) => s.vloga === "lina");
  const caka = !!zadnja && (zadnja.cakaPotrditev === true || jePonudbaPotrditve(zadnja.besedilo));
  if (jeGoloPritrdilo(z.besedilo) || jePotrditevMcp(z.besedilo) || (caka && zacneSPritrdilom(z.besedilo))) return odgovor("zavrnjeno", POTRDI_V_LINI, z.id);
  const seja = await sejaPovezaveOS(root);
  if (!seja) return odgovor("ni_dovoljeno", "Lina nima nastavljenega lastnika (gesla).", z.id);
  try {
    if (z.vir === "glas") {
      const u = razberiLokalniUkaz(z.besedilo);
      // hitra glasovna pot: samo varni ukazi (drsenje, varne tipke, stevilke); vse drugo gre v pogovor
      if (u && varenZaGlas(u) && (await (await import("./lokalni-ukazi.server.ts")).brezModela(root, u))) {
        // kot vsako drugo sporocilo zavrze cakajoci »Kliknem N?«: lastnikov »da« v Lini potem ne klikne v pomaknjeno okno
        await (odv.zavrziKlik ?? privzetoZavrzi)(root);
        const iz = await (odv.izvedi ?? privzetoIzvedi)(root, u);
        // vrata (zasebno okno, zaklenjen zaslon, stikala) in odpoved orodja vrnejo isto obliko: oboje je zavrnjeno
        return iz.ok ? odgovor("ok", iz.rezultat, z.id) : odgovor("zavrnjeno", iz.napaka, z.id);
      }
    }
    const r = await (odv.pogovor ?? privzetPogovor)(z.besedilo, seja.zeton, root);
    const zadnji = r.zgodovina.at(-1);
    const besedilo = zadnji?.vloga === "lina" ? zadnji.besedilo : r.sporocilo;
    if (!r.ok) return odgovor("napaka", besedilo, z.id);
    // Lina je zavrnila potrditev z vticnice (npr. »potrdi n8n«)
    if (zadnji?.vloga === "lina" && zadnji.besedilo === POTRDI_V_LINI) return odgovor("zavrnjeno", POTRDI_V_LINI, z.id);
    const cakaPo = zadnji?.vloga === "lina" && (zadnji.cakaPotrditev === true || jePonudbaPotrditve(zadnji.besedilo));
    return odgovor(cakaPo ? "caka_potrditev" : "ok", besedilo, z.id);
  } finally {
    seja.preklici();
  }
}

/** zaseden: oznaka zahteve, ki dela (sprosti jo samo ista zahteva ali trda meja). */
type Stanje = { zaseden: object | null };

function obravnavaj(sock: net.Socket, root: string, odv: OdvPovezaveOS, st: Stanje): void {
  const zacetek = Date.now();
  const dnevnik = odv.dnevnik ?? ((s: string) => console.log(s));
  let koncano = false;
  let prejeto = false;
  let deli: Buffer[] = [];
  let dolzina = 0;
  const poslji = (o: Odgovor, meta: { vir?: string; znakov: number }) => {
    if (koncano) return;
    koncano = true;
    clearTimeout(rokVrstice);
    dnevnik(`lina povezava-os: vir=${meta.vir ?? "-"} znakov=${meta.znakov} koda=${o.koda} ms=${Date.now() - zacetek}`);
    if (sock.destroyed) return;
    // po izpisu zapri tudi branje (pol odprt odjemalec ne drzi deskriptorja); varovalka, ce izpis obvisi
    sock.end(`${JSON.stringify(o)}\n`, () => sock.destroy());
    setTimeout(() => sock.destroy(), 2_000).unref();
  };
  const rokVrstice = setTimeout(() => poslji(odgovor("cas"), { znakov: dolzina }), odv.rokVrsticeMs ?? ROK_VRSTICE_MS);
  sock.on("error", () => { koncano = true; clearTimeout(rokVrstice); });
  // odjemalec je zaprl pisanje brez »\n«: zahteva ni cela
  sock.on("end", () => { if (!prejeto) poslji(odgovor("neveljavno"), { znakov: dolzina }); });
  sock.on("data", (kos: Buffer) => {
    if (koncano) return;
    deli.push(kos);
    dolzina += kos.length;
    const buf = Buffer.concat(deli);
    deli = [buf];
    const nl = buf.indexOf(0x0a);
    if (nl < 0 ? buf.length > NAJVEC_BAJTOV : nl > NAJVEC_BAJTOV) return poslji(odgovor("prevelik"), { znakov: dolzina });
    if (nl < 0) return;
    prejeto = true;
    clearTimeout(rokVrstice);
    sock.pause();
    let vrstica: string;
    try {
      vrstica = new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(0, nl));
    } catch {
      return poslji(odgovor("neveljavno"), { znakov: nl });
    }
    const z = razberiZahtevo(vrstica);
    if ("napaka" in z) return poslji(odgovor("neveljavno", "", z.id), { znakov: nl });
    const meta = { vir: z.vir, znakov: [...z.besedilo].length };
    if (st.zaseden) return poslji(odgovor("zasedeno", "", z.id), meta);
    const moja = {};
    st.zaseden = moja;
    const sprosti = () => { clearTimeout(trdi); if (st.zaseden === moja) st.zaseden = null; };
    // delo v Lini tece naprej po roku odgovora (pogovor se ustavi kot z »Ustavi«); zasedeno najdlje do trde meje
    const trdi = setTimeout(sprosti, odv.rokTrdiMs ?? ROK_TRDI_MS);
    trdi.unref();
    const delo = izvedi(z, root, odv)
      .catch(() => odgovor("napaka", "", z.id))
      .finally(sprosti);
    const rok = setTimeout(() => {
      poslji(odgovor("cas", "", z.id), meta);
      void (odv.prekini ?? privzetoPrekini)(root).catch(() => undefined);
    }, odv.rokOdgovoraMs ?? ROK_ODGOVORA_MS);
    void delo.then((o) => { clearTimeout(rok); poslji(o, meta); });
  });
}

type Aktivni = { streznik: net.Server; pot: string; ino: number; dev: number; stanje: Stanje };
let aktivni: Aktivni | null = null;
let zaganjanje: Promise<string | null> | null = null;
let izhodPrijavljen = false;

const nasaVticnica = (a: Aktivni) => {
  try {
    const s = lstatSync(a.pot);
    return s.isSocket() && s.ino === a.ino && s.dev === a.dev;
  } catch {
    return false;
  }
};

/** Ali je vticnica ziva: ostanek je samo ob ECONNREFUSED/ENOENT; vsaka druga napaka ali rok pomeni ziva (ne zazeni). */
export const ziva = (pot: string, rokMs = 500) =>
  new Promise<boolean>((res) => {
    const c = net.connect(pot);
    const konec = (v: boolean) => { c.destroy(); res(v); };
    c.once("connect", () => konec(true));
    c.once("error", (e: NodeJS.ErrnoException) => konec(e.code !== "ECONNREFUSED" && e.code !== "ENOENT"));
    setTimeout(() => konec(true), rokMs).unref();
  });

/** Zazene streznik (idempotentno). Vrne pot vticnice ali null (ni XDG_RUNTIME_DIR, mapa ni varna, na poti je tuja datoteka). */
export function zazeniPovezavoOS(odv: OdvPovezaveOS = {}): Promise<string | null> {
  if (aktivni) return Promise.resolve(aktivni.pot);
  zaganjanje ??= zazeni(odv).finally(() => { zaganjanje = null; });
  return zaganjanje;
}

async function zazeni(odv: OdvPovezaveOS): Promise<string | null> {
  const dnevnik = odv.dnevnik ?? ((s: string) => console.log(s));
  const m = mapa("run" in odv ? odv.run : process.env.XDG_RUNTIME_DIR);
  if (!m) return null;
  const pot = path.join(m, IME_VTICNICE);
  try {
    const s = lstatSync(pot);
    const nasUid = typeof process.getuid !== "function" || s.uid === process.getuid();
    if (!s.isSocket() || !nasUid) {
      dnevnik("lina povezava-os: na poti vticnice je tuja datoteka, streznik se ne zazene");
      return null;
    }
    if (await ziva(pot)) {
      dnevnik("lina povezava-os: vticnica ze ima streznik, ta se ne zazene");
      return null;
    }
    unlinkSync(pot); // ostanek po sesutju
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") return null;
  }
  const root = resolveDataDir(odv.root);
  const stanje: Stanje = { zaseden: null };
  const streznik = net.createServer({ allowHalfOpen: true }, (sock) => obravnavaj(sock, root, odv, stanje));
  streznik.maxConnections = NAJVEC_POVEZAV;
  let poslusa = false;
  const ok = await new Promise<boolean>((res) => {
    // napaka streznika ves cas zivljenja: v dnevnik samo koda, proces Line nikoli ne pade
    streznik.on("error", (e: NodeJS.ErrnoException) => {
      dnevnik(`lina povezava-os: napaka streznika ${String(e?.code ?? "neznana").replace(/[^A-Z0-9_]/gi, "").slice(0, 32)}`);
      if (!poslusa) res(false);
    });
    // mapa je 0700: v casu med listen in chmod se povezejo samo procesi istega uid
    streznik.listen(pot, () => { poslusa = true; res(true); });
  });
  if (!ok) return null;
  streznik.unref(); // Lino drzi pri zivljenju njen streznik HTTP; sama vticnica procesa ne zadrzi (CI 17. 12. 2026: preizkus zagona se ni koncal)
  try {
    chmodSync(pot, 0o600);
    const s = lstatSync(pot);
    aktivni = { streznik, pot, ino: s.ino, dev: s.dev, stanje };
  } catch {
    streznik.close();
    return null;
  }
  if (!izhodPrijavljen) {
    izhodPrijavljen = true;
    process.once("exit", () => { if (aktivni && nasaVticnica(aktivni)) try { unlinkSync(aktivni.pot); } catch { /* ze odstranjena */ } });
  }
  return pot;
}

/** Ustavi streznik; vticnico odstrani samo, ce je se nasa (isti inode). */
export async function ustaviPovezavoOS(): Promise<void> {
  const a = aktivni;
  if (!a) return;
  aktivni = null;
  // Node ob close odstrani datoteko na poti, ne glede na to, cigava je: zamenjane poti ne zapremo (poslusalec brez poti je
  // nedosegljiv in gre s procesom). shortcut: med preverbo in close jo lahko zamenja proces istega uid (mapa 0700); Node ne ponuja
  // close brez unlink - nadgradi, ce Node doda tako moznost.
  if (!nasaVticnica(a)) {
    a.streznik.unref();
    return;
  }
  await new Promise<void>((res) => a.streznik.close(() => res()));
}

/** Samo za preizkus: aktivni streznik (dogodki napak). */
export const aktivniStreznikZaPreizkus = (): net.Server | null => aktivni?.streznik ?? null;
