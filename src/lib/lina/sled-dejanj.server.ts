/**
 * F6 (nacrt Freefall, vrstica 28): sled dejanj - ena vrstica JSONL na izvedeno orodje orkestratorja (tudi dejanje v oknu): cas,
 * naloga, korak, orodje, razred, trajanje, koda izida, nacin upravljanja. NIKOLI argumentov, vnesenega besedila, besedila napake
 * ali vsebine zaslona; pri dejanju v oknu samo vrsta dejanja in indeks elementa.
 * Datoteka <podatki>/sled-dejanj/sled.jsonl (0600, brez sledenja povezavam); pri 5 MB ali enem dnevu zamenjava v sled-<ms prve
 * vrstice>.jsonl, zato nobena vrstica ne prezivi 7 dni (ob naslednjem zapisu); najvec NAJVEC_STARIH starih datotek. Dolg tek (6 h): vrsta zapisov je omejena, utrip (pomnilnik, velikost sledi) vsakih 10 min.
 * Privzeto vklopljeno; izklop: "sledDejanj": false v orkestrator-nastavitve.json. Zapis nikoli ne zrusi orodja.
 * Komentarji brez sumnikov (slog projekta).
 */
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, unlink } from "node:fs/promises";
import path from "node:path";
import type { IzidOrodja, RazredTveganja } from "./orkestrator.ts";
import { readJsonFile, zamenjajDatoteko } from "./store.server.ts";

export const MAPA_SLEDI = "sled-dejanj";
export const DATOTEKA_SLEDI = "sled.jsonl";
export const MEJA_SLEDI_B = 5 * 1024 * 1024;
export const HRAMBA_SLEDI_MS = 7 * 86_400_000;
/** Datoteka pokriva najvec en dan: redka raba (nikoli 5 MB) sicer hrani vrstice brez meje. */
export const DAN_SLEDI_MS = 86_400_000;
/** 10 x 5 MB: sled ne raste brez meje niti v 7 dneh. */
export const NAJVEC_STARIH = 10;
export const UTRIP_MS = 10 * 60_000;
/** Utrip se ustavi po uri brez dejanja (naslednje dejanje ga znova zazene); ne drzi procesa. */
export const MIRUJE_MS = 60 * 60_000;
/** Zapisi, ki cakajo na disk; vec = izpuscen zapis (steje se v utripu), pomnilnik ostane omejen. */
export const NAJVEC_CAKAJOCIH = 1000;
const RE_STARA = /^sled-\d{13}\.jsonl$/;
const RE_IME = /^[a-z0-9_]{1,64}$/;
const RE_ELEMENT = /^\d{1,20}$/;

export const NACINI_SLEDI = ["vodenje", "dry-run", "ozadje"] as const;
export type NacinSledi = (typeof NACINI_SLEDI)[number];
export const KODE_IZIDA = ["ok", "napaka", "rok", "prekinjeno", "caka", "vmesno"] as const;
export type KodaIzida = (typeof KODE_IZIDA)[number];

/** Orodja za okna (upravljanje-zaslona.server.ts), za katera veljajo stikala zaslona in nacin upravljanja. */
export const ORODJA_OKNA: ReadonlySet<string> = new Set([
  "okno_v_ospredju_racunalnika",
  "dovoli_okno_racunalnika",
  "vklopi_linin_zaslon",
  "drevo_okna_racunalnika",
  "najdi_v_oknu_racunalnika",
  "dejanje_v_oknu_racunalnika",
  "element_na_tocki_okna",
  "klik_v_oknu_racunalnika",
]);

export type VrsticaSledi = {
  v: 1;
  ts: string;
  naloga: string;
  korak: number;
  orodje: string;
  razred: RazredTveganja;
  ms: number;
  izid: KodaIzida;
  nacin: NacinSledi;
  potrjeno: boolean;
  okno?: { vrsta: "klik" | "vnesi" | "klik-tocka"; element?: string };
};

/** Zaprt nabor kod: besedilo napake (ime elementa, naslov okna) ne gre v sled. Besedili sta iz orkestrator.server.ts (izvediOrodje). */
export function kodaIzida(izid: IzidOrodja): KodaIzida {
  if ("vmesno" in izid) return "vmesno";
  if ("caka" in izid) return "caka";
  if (izid.ok) return "ok";
  if (izid.napaka.startsWith("Orodje ni koncalo v roku.")) return "rok";
  if (izid.napaka.startsWith("Orodje je bilo prekinjeno")) return "prekinjeno";
  return "napaka";
}

/** Iz argumentov samo vrsta dejanja v oknu in stevilcni indeks elementa (beli seznam); vse drugo (besedilo, namen, ime, x/y) ostane zunaj. */
function okno(orodje: string, a: Record<string, unknown>): VrsticaSledi["okno"] {
  if (orodje === "klik_v_oknu_racunalnika") return { vrsta: "klik-tocka" };
  if (orodje !== "dejanje_v_oknu_racunalnika") return undefined;
  const vrsta = a?.dejanje === "klik" || a?.dejanje === "vnesi" ? a.dejanje : null;
  if (!vrsta) return undefined;
  return typeof a.id === "string" && RE_ELEMENT.test(a.id) ? { vrsta, element: a.id } : { vrsta };
}

/** Cista sestava vrstice: samo polja z belega seznama. */
export function vrsticaSledi(x: {
  ts: number;
  naloga: string;
  korak: number;
  orodje: string;
  razred: RazredTveganja;
  ms: number;
  izid: IzidOrodja;
  nacin: NacinSledi;
  potrjeno: boolean;
  argumenti: Record<string, unknown>;
}): VrsticaSledi {
  const orodje = RE_IME.test(x.orodje) ? x.orodje : "neznano";
  const o = okno(orodje, x.argumenti);
  return {
    v: 1,
    ts: new Date(x.ts).toISOString(),
    naloga: /^[A-Za-z0-9-]{1,64}$/.test(x.naloga) ? x.naloga : "neznana",
    korak: Number.isSafeInteger(x.korak) && x.korak >= 0 ? x.korak : 0,
    orodje,
    razred: x.razred,
    ms: Math.max(0, Math.round(x.ms)),
    izid: kodaIzida(x.izid),
    nacin: x.nacin,
    potrjeno: x.potrjeno === true,
    ...(o ? { okno: o } : {}),
  };
}

export type OdvisnostiSledi = {
  zdaj?: () => number;
  nacin?: () => Promise<NacinSledi>;
  vklopljeno?: () => Promise<boolean>;
  pomnilnik?: () => { rss: number; heapUsed: number };
  mejaB?: number;
};

export type Sled = {
  /** Postavi zapis v vrsto (nikoli ne vrze); vrne takoj. */
  zapisi(s: { id: string; koraki: number }, k: { ime: string; argumenti: Record<string, unknown> }, razred: RazredTveganja, potrjeno: boolean, ms: number, izid: IzidOrodja): void;
  /** Za preizkuse in zaustavitev: pocaka, da so vsi zapisi na disku. */
  pocakaj(): Promise<void>;
  ustavi(): void;
  stanje(): { cakajocih: number; izpusceno: number; zapisov: number; utripTece: boolean };
};

/** Branje nastavitve izklopa: samo izrecni false izklopi (pokvarjena ali manjkajoca datoteka = vklopljeno). */
async function sledVklopljena(root: string): Promise<boolean> {
  const n = await readJsonFile<{ sledDejanj?: unknown }>(root, "orkestrator-nastavitve.json").catch(() => null);
  return n?.sledDejanj !== false;
}

async function privzetNacin(root: string): Promise<NacinSledi> {
  return (await import("./upravljanje-zaslona.server.ts")).nacinUpravljanja(root);
}

export function ustvariSled(root: string, o: OdvisnostiSledi = {}): Sled {
  const mapa = path.join(root, MAPA_SLEDI);
  const pot = path.join(mapa, DATOTEKA_SLEDI);
  const zdaj = o.zdaj ?? Date.now;
  const meja = o.mejaB ?? MEJA_SLEDI_B;
  const nacin = o.nacin ?? (() => privzetNacin(root));
  const vklopljeno = o.vklopljeno ?? (() => sledVklopljena(root));
  const pomnilnik = o.pomnilnik ?? (() => process.memoryUsage());
  let veriga: Promise<void> = Promise.resolve();
  let cakajocih = 0;
  let izpusceno = 0;
  let zapisov = 0;
  let pometeno = false;
  let zadnjeDejanje = 0;
  let utrip: ReturnType<typeof setInterval> | null = null;

  const pometi = async () => {
    const imena = (await readdir(mapa).catch(() => [] as string[])).filter((x) => RE_STARA.test(x)).sort();
    const meja7 = zdaj() - HRAMBA_SLEDI_MS;
    const ostanejo: string[] = [];
    for (const ime of imena) {
      const st = await lstat(path.join(mapa, ime)).catch(() => null);
      if (!st?.isFile()) continue;
      if (Number(ime.slice(5, 18)) <= meja7) await unlink(path.join(mapa, ime)).catch(() => undefined);
      else ostanejo.push(ime);
    }
    for (const ime of ostanejo.slice(0, Math.max(0, ostanejo.length - NAJVEC_STARIH))) await unlink(path.join(mapa, ime)).catch(() => undefined);
  };

  /** Cas prve vrstice trenutne datoteke (necitljiv = zdaj); z diska, da velja tudi po ponovnem zagonu. */
  const casPrveVrstice = async (): Promise<number> => {
    const h = await open(pot, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const b = Buffer.alloc(200);
      const { bytesRead } = await h.read(b, 0, b.length, 0);
      const ms = Date.parse(/"ts":"([^"]+)"/.exec(b.toString("utf8", 0, bytesRead))?.[1] ?? "");
      return Number.isFinite(ms) && ms >= 0 ? ms : zdaj();
    } finally {
      await h.close();
    }
  };

  const dodaj = async (vrstica: string) => {
    // brez recursive: pozen zapis ne sme znova ustvariti izbrisane ali preseljene mape podatkov
    await mkdir(mapa, { mode: 0o700 }).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "EEXIST") throw e;
    });
    const st = await lstat(pot).catch(() => null);
    if (st && !st.isFile()) await unlink(pot); // povezava namesto datoteke: odstrani povezavo, cilja se ne dotakne
    else if (st?.size) {
      const zacetek = await casPrveVrstice();
      if (st.size + Buffer.byteLength(vrstica) > meja || zdaj() - zacetek >= DAN_SLEDI_MS) {
        await zamenjajDatoteko(pot, path.join(mapa, `sled-${String(zacetek).padStart(13, "0")}.jsonl`));
        pometeno = false;
      }
    }
    if (!pometeno) {
      pometeno = true;
      await pometi();
    }
    const h = await open(pot, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o600);
    try {
      await h.write(vrstica);
    } finally {
      await h.close();
    }
  };

  const vVrsto = (naredi: () => Promise<string | null>) => {
    if (cakajocih >= NAJVEC_CAKAJOCIH) {
      izpusceno++;
      return;
    }
    cakajocih++;
    veriga = veriga
      .then(async () => {
        const v = await naredi();
        if (v !== null) {
          await dodaj(v);
          zapisov++;
        }
      })
      .catch(() => undefined)
      .finally(() => {
        cakajocih--;
      });
  };

  const ustaviUtrip = () => {
    if (utrip) clearInterval(utrip);
    utrip = null;
  };

  const utripni = () => {
    if (zdaj() - zadnjeDejanje > MIRUJE_MS) return ustaviUtrip();
    vVrsto(async () => {
      if (!(await vklopljeno())) return null;
      const m = pomnilnik();
      const bajtov = (await lstat(pot).catch(() => null))?.size ?? 0;
      return `${JSON.stringify({ v: 1, ts: new Date(zdaj()).toISOString(), vrsta: "utrip", rss: m.rss, heap: m.heapUsed, zapisov, izpusceno, bajtov })}\n`;
    });
  };

  return {
    zapisi(s, k, razred, potrjeno, ms, izid) {
      try {
        const ts = zdaj();
        zadnjeDejanje = ts;
        if (!utrip) {
          utrip = setInterval(utripni, UTRIP_MS);
          utrip.unref?.();
        }
        // vrstica (samo beli seznam) nastane takoj: vrsta ne drzi argumentov ali izida
        const brez = vrsticaSledi({ ts, naloga: s.id, korak: s.koraki, orodje: k.ime, razred, ms, izid, potrjeno, argumenti: k.argumenti, nacin: "vodenje" });
        vVrsto(async () => {
          if (!(await vklopljeno())) return null;
          const n = await nacin().catch(() => "vodenje" as const);
          return `${JSON.stringify({ ...brez, nacin: (NACINI_SLEDI as readonly string[]).includes(n) ? n : "vodenje" })}\n`;
        });
      } catch {
        // sled ne sme nikoli ustaviti orodja
      }
    },
    pocakaj: () => veriga,
    ustavi: ustaviUtrip,
    stanje: () => ({ cakajocih, izpusceno, zapisov, utripTece: utrip !== null }),
  };
}
