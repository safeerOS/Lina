/**
 * F4 vrstica 25 (NACRT-LINA-FREEFALL-NAVIDEZNI-ZASLON.md): neprekinjen tok SPREMEMB Lininega zaslona za njeno lastno zaznavo.
 * Med nalogo upravljanja Lina najvec ~2x na sekundo zajame pomanjsano sivo sliko SVOJEGA zaslona (Xvfb/Xephyr iz navidezni-zaslon),
 * primerja bloke s prejsnjo in ob pomembni spremembi (z zamikom) javi samo okvirje spremenjenih obmocij. Postopek po dejanju caka,
 * da se zaslon umiri (brez spremembe N ms, z rokom), namesto fiksnega premora.
 * Varovala: nikoli lastnikov zaslon (zaslon samo iz okoljeLininegaZaslona, preverjen pred vsako sliko; F2 nacini neprekinjenega zajema
 * uporabnikovega zaslona ne dovolijo), ne v dry-runu, ne ob stikalu »videti« = Nikoli. Slike samo v pomnilniku: nic na disk, nic
 * naprej (dogodek nosi samo okvirje). Izklop: LINA_SPREMEMBE_ZASLONA=0.
 */
import { execFile } from "node:child_process";
import { okoljeLininegaZaslona } from "./navidezni-zaslon.server.ts";

export type Slicica = { w: number; h: number; px: Uint8Array };
export type Okvir = { x: number; y: number; w: number; h: number };
export type DogodekSpremembe = { okvirji: Okvir[]; cas: number };
export type IzidMiru = "mir" | "rok" | "ustavljeno";
export type ZaslonZajema = { DISPLAY: string; XAUTHORITY: string };
export type Zajem = (z: ZaslonZajema, signal: AbortSignal) => Promise<Slicica | null>;

export const SIR = 160;
export const VIS = 90;
export const BLOK = 10;
/** Povprecna absolutna razlika v bloku 10x10 (0-255): utripajoc kazalec besedila (~1 piksel pri 160x90) ostane pod pragom. */
export const PRAG_BLOKA = 6;
export const RAZMIK_MS = 500; // najvec ~2 sliki na sekundo
/** H2 (0.2.64): takt, dokler dejanje caka na mir (najmanj 2x trajanje zajema); sicer RAZMIK_MS. */
const RAZMIK_CAKANJA_MS = 150;
export const ZAMIK_MS = 250;
export const ROK_ZAJEMA_MS = 2000;
const NAJVEC_OKVIRJEV = 16;
const NAJVEC_NAPAK = 3;

/** Argumenti ImageMagick import: pomanjsana siva slika na stdout (gray:-), brez poti do datoteke; -silent: brez piska ob vsaki sliki;
 *  -limit disk/map 0: ob pomanjkanju pomnilnika raje napaka kot predpomnilnik slike v datoteki. */
export function argumentiZajema(w = SIR, h = VIS): string[] {
  return ["-silent", "-limit", "disk", "0", "-limit", "map", "0", "-window", "root", "-resize", `${w}x${h}!`, "-depth", "8", "gray:-"];
}

/** Okolje zajema: samo PATH in zaslon Line (nikoli process.env: brez zaslona bi zajem padel na uporabnikov :0). */
export const okoljeZajema = (z: ZaslonZajema): NodeJS.ProcessEnv => ({ PATH: "/usr/bin:/bin", DISPLAY: z.DISPLAY, XAUTHORITY: z.XAUTHORITY });

export const privzetZajem: Zajem = (z, signal) =>
  new Promise((ok) => {
    execFile("/usr/bin/import", argumentiZajema(), { env: okoljeZajema(z), encoding: "buffer", maxBuffer: SIR * VIS + 1024, timeout: ROK_ZAJEMA_MS, signal }, (n, out) => {
      ok(!n && out.length === SIR * VIS ? { w: SIR, h: VIS, px: new Uint8Array(out) } : null);
    });
  });

/**
 * Bloki, ki se razlikujejo za vec kot prag, zdruzeni v povezana obmocja (4 sosedje); okvirji v koordinatah zaslona (sirina x visina).
 * null = slicici nista primerljivi (velikost).
 */
export function razlikeSlicic(a: Slicica, b: Slicica, zaslon = { w: 1920, h: 1080 }, blok = BLOK, prag = PRAG_BLOKA): Okvir[] | null {
  if (a.w !== b.w || a.h !== b.h || a.px.length !== a.w * a.h || b.px.length !== b.w * b.h) return null;
  const bx = Math.ceil(a.w / blok);
  const by = Math.ceil(a.h / blok);
  const sprem = new Uint8Array(bx * by);
  for (let j = 0; j < by; j++) {
    for (let i = 0; i < bx; i++) {
      let vsota = 0;
      let n = 0;
      for (let y = j * blok; y < Math.min((j + 1) * blok, a.h); y++) {
        for (let x = i * blok; x < Math.min((i + 1) * blok, a.w); x++) { vsota += Math.abs(a.px[y * a.w + x] - b.px[y * a.w + x]); n++; }
      }
      if (vsota / n >= prag) sprem[j * bx + i] = 1;
    }
  }
  const sx = zaslon.w / a.w;
  const sy = zaslon.h / a.h;
  const okvirji: Okvir[] = [];
  for (let k = 0; k < sprem.length; k++) {
    if (sprem[k] !== 1) continue;
    let [x0, y0, x1, y1] = [bx, by, -1, -1];
    const sklad = [k];
    sprem[k] = 2;
    while (sklad.length) {
      const t = sklad.pop()!;
      const i = t % bx;
      const j = (t - i) / bx;
      x0 = Math.min(x0, i); y0 = Math.min(y0, j); x1 = Math.max(x1, i); y1 = Math.max(y1, j);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di;
        const nj = j + dj;
        if (ni >= 0 && ni < bx && nj >= 0 && nj < by && sprem[nj * bx + ni] === 1) { sprem[nj * bx + ni] = 2; sklad.push(nj * bx + ni); }
      }
    }
    const px0 = x0 * blok;
    const py0 = y0 * blok;
    const px1 = Math.min((x1 + 1) * blok, a.w);
    const py1 = Math.min((y1 + 1) * blok, a.h);
    okvirji.push({ x: Math.round(px0 * sx), y: Math.round(py0 * sy), w: Math.round((px1 - px0) * sx), h: Math.round((py1 - py0) * sy) });
  }
  return okvirji;
}

/** Ovojnica okvirjev (prevec okvirjev v enem dogodku se zdruzi v enega). */
const ovojnica = (o: Okvir[]): Okvir => {
  const x = Math.min(...o.map((v) => v.x));
  const y = Math.min(...o.map((v) => v.y));
  return { x, y, w: Math.max(...o.map((v) => v.x + v.w)) - x, h: Math.max(...o.map((v) => v.y + v.h)) - y };
};

export type Opazovalec = {
  /** Brez spremembe mirMs (od zacetka cakanja, vsaj ena sveza slika), sicer »rok«; »ustavljeno« = opazovalec ne tece vec (uporabi stari premor). */
  pocakajMir: (mirMs: number, rokMs: number, signal?: AbortSignal) => Promise<IzidMiru>;
  ustavi: () => void;
  readonly ustavljen: boolean;
};
export type OpcijeOpazovanja = {
  zajem?: Zajem;
  /** Linin zaslon (privzeto okoljeLininegaZaslona); null = ni vec, opazovalec se ustavi. */
  zaslon?: () => ZaslonZajema | null;
  obSpremembi?: (d: DogodekSpremembe) => void;
  signal?: AbortSignal;
  okolje?: NodeJS.ProcessEnv;
  /** F2: dry-run in stikalo »videti« (klicatelj ju prebere iz nastavitev). */
  dryRun?: boolean;
  videti?: boolean;
  /** Stikala, prebrana znova pred VSAKO sliko (opazovalec, ki prezivi eno dejanje): false = ustavi. */
  dovoljeno?: () => Promise<boolean>;
  razmikMs?: number;
  zamikMs?: number;
  velikostZaslona?: { w: number; h: number };
};
export type ZacetekOpazovanja = { ok: true; opazovalec: Opazovalec } | { ok: false; koda: "izklopljeno" | "ni-lininega-zaslona" | "dry-run" | "videti" | "prekinjeno" };

/** Zacne opazovanje Lininega zaslona; zavrne vse, kar ni njen zaslon ali kar nastavitve ne dovolijo. */
export function opazujSpremembe(o: OpcijeOpazovanja = {}): ZacetekOpazovanja {
  if ((o.okolje ?? process.env).LINA_SPREMEMBE_ZASLONA === "0") return { ok: false, koda: "izklopljeno" };
  if (o.dryRun) return { ok: false, koda: "dry-run" };
  if (o.videti === false) return { ok: false, koda: "videti" };
  const zaslon = o.zaslon ?? okoljeLininegaZaslona;
  const z0 = zaslon();
  // samo Linin zaslon (:47-:99 iz navidezni-zaslon); uporabnikovega DISPLAY ta modul nikoli ne bere
  if (!z0 || !/^:\d+$/.test(z0.DISPLAY)) return { ok: false, koda: "ni-lininega-zaslona" };
  if (o.signal?.aborted) return { ok: false, koda: "prekinjeno" };
  const zajem = o.zajem ?? privzetZajem;
  const razmik = o.razmikMs ?? RAZMIK_MS;
  const zamik = o.zamikMs ?? ZAMIK_MS;
  let ustavljen = false;
  let prejsnja: Slicica | null = null;
  let napake = 0;
  let zadnjaSprememba = 0;
  let cakajoci: DogodekSpremembe["okvirji"] = [];
  let tZamik: ReturnType<typeof setTimeout> | undefined;
  let tZanka: ReturnType<typeof setTimeout> | undefined;
  let ac: AbortController | null = null;
  const cakalci = new Set<{ zacetek: number; mir: number; konec: (i: IzidMiru) => void }>();

  const ustavi = () => {
    if (ustavljen) return;
    ustavljen = true;
    clearTimeout(tZanka);
    clearTimeout(tZamik);
    ac?.abort();
    prejsnja = null; // slika ne ostane v pomnilniku dlje od naloge
    for (const c of [...cakalci]) c.konec("ustavljeno");
    o.signal?.removeEventListener("abort", ustavi);
  };
  o.signal?.addEventListener("abort", ustavi, { once: true });

  const javi = () => {
    tZamik = undefined;
    if (!cakajoci.length) return;
    const okvirji = cakajoci.length > NAJVEC_OKVIRJEV ? [ovojnica(cakajoci)] : cakajoci;
    cakajoci = [];
    try { o.obSpremembi?.({ okvirji, cas: Date.now() }); } catch { /* poslusalec ne ustavi opazovanja */ }
  };

  /** zajetoOd: zacetek zajema te slike; slika, zacela pred cakanjem, se ne steje (lahko je pred dejanjem). */
  const preveriCakalce = (zajetoOd: number) => {
    const zdaj = Date.now();
    for (const c of [...cakalci]) if (zajetoOd >= c.zacetek && zdaj - Math.max(c.zacetek, zadnjaSprememba) >= c.mir) c.konec("mir");
  };

  const tik = async () => {
    if (o.dovoljeno && (!(await o.dovoljeno().catch(() => false)) || ustavljen)) return ustavi();
    const z = zaslon();
    // Linin zaslon je ustavljen ali zamenjan: nikoli ne nadaljuj na drugem (npr. uporabnikovem) zaslonu
    if (!z || z.DISPLAY !== z0.DISPLAY) return ustavi();
    const zacetek = Date.now();
    ac = new AbortController();
    const rok = setTimeout(() => ac?.abort(), ROK_ZAJEMA_MS);
    let s: Slicica | null = null;
    try { s = await zajem(z, ac.signal); } catch { s = null; } finally { clearTimeout(rok); }
    if (ustavljen) return;
    if (!s) {
      if (++napake >= NAJVEC_NAPAK) return ustavi(); // klicatelj pade na stari premor
    } else {
      napake = 0;
      const okvirji = prejsnja ? razlikeSlicic(prejsnja, s, o.velikostZaslona) : [];
      if (okvirji === null) prejsnja = null; // druga velikost: nova osnova, brez dogodka
      else {
        prejsnja = s;
        if (okvirji.length) {
          zadnjaSprememba = Date.now();
          cakajoci.push(...okvirji);
          tZamik ??= setTimeout(javi, zamik);
        }
        preveriCakalce(zacetek);
      }
    }
    // zaseden racunalnik (pocasen zajem): naslednja slika kasneje, ne kopicenje
    const konec = Date.now();
    najprej = konec + Math.max(Math.min(razmik, RAZMIK_CAKANJA_MS), 2 * (konec - zacetek));
    nacrtuj(cakalci.size ? najprej - konec : Math.max(razmik, 2 * (konec - zacetek)));
  };
  /** Najzgodnejsi cas naslednje slike, ce kdo caka na mir; 0 = zajem je v teku (naslednjo sliko nacrtuje sam). */
  let najprej = 0;
  const nacrtuj = (ms: number) => {
    clearTimeout(tZanka);
    tZanka = setTimeout(() => {
      najprej = 0;
      void tik().catch(ustavi);
    }, ms);
    tZanka.unref?.();
  };
  nacrtuj(0);

  const pocakajMir = (mirMs: number, rokMs: number, signal?: AbortSignal) =>
    new Promise<IzidMiru>((ok) => {
      if (ustavljen) return ok("ustavljeno");
      let t: ReturnType<typeof setTimeout> | undefined;
      const c = {
        zacetek: Date.now(),
        mir: mirMs,
        konec: (i: IzidMiru) => { cakalci.delete(c); clearTimeout(t); signal?.removeEventListener("abort", obPrekinitvi); ok(i); },
      };
      const obPrekinitvi = () => c.konec("ustavljeno");
      if (signal?.aborted) return ok("ustavljeno");
      signal?.addEventListener("abort", obPrekinitvi, { once: true });
      t = setTimeout(() => c.konec("rok"), rokMs);
      cakalci.add(c);
      // H2: naslednja slika je ze nacrtovana na pocasni takt - za cakajocega prej
      if (najprej) nacrtuj(Math.max(0, najprej - Date.now()));
    });

  return { ok: true, opazovalec: { pocakajMir, ustavi, get ustavljen() { return ustavljen; } } };
}

export const MIR_DEJANJA_MS = 300;
export const ROK_DEJANJA_MS = 1500;
/** Po toliko casa brez dejanj se skupni opazovalec ustavi (v mirovanju se nic ne zajema). */
export const MIROVANJE_MS = 30_000;
let skupni: { opazovalec: Opazovalec; display: string; tMirovanje?: ReturnType<typeof setTimeout> } | null = null;
/** Konec zadnje naloge z dovoljenim oknom: zajem se ustavi takoj, ne sele po MIROVANJE_MS. */
export function ustaviSkupnegaOpazovalca(): void {
  clearTimeout(skupni?.tMirovanje);
  skupni?.opazovalec.ustavi();
  skupni = null;
}

/**
 * Po uspelem dejanju orodja na Lininem zaslonu pocaka, da se zaslon umiri. Opazovalec je en sam za vsa dejanja: zacne se s prvim,
 * ustavi ob izklopu zaslona ali stikal in po MIROVANJE_MS. Nikoli ne vrze: izid dejanja ostane, kot je.
 */
export async function pocakajPoDejanju(signal: AbortSignal | undefined, o: Omit<OpcijeOpazovanja, "signal"> = {}): Promise<IzidMiru> {
  try {
    if (o.dovoljeno && !(await o.dovoljeno())) return "ustavljeno";
    const z = (o.zaslon ?? okoljeLininegaZaslona)();
    if (!z || signal?.aborted) return "ustavljeno";
    if (!skupni || skupni.opazovalec.ustavljen || skupni.display !== z.DISPLAY) {
      ustaviSkupnegaOpazovalca();
      const zac = opazujSpremembe(o);
      if (!zac.ok) return "ustavljeno";
      skupni = { opazovalec: zac.opazovalec, display: z.DISPLAY };
    }
    const s = skupni;
    clearTimeout(s.tMirovanje);
    s.tMirovanje = setTimeout(s.opazovalec.ustavi, MIROVANJE_MS);
    s.tMirovanje.unref?.();
    return await s.opazovalec.pocakajMir(MIR_DEJANJA_MS, ROK_DEJANJA_MS, signal);
  } catch {
    return "ustavljeno";
  }
}
