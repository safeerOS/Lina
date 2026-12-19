/**
 * NALOGA-57, tocka 4: majhen lokalni model (logisticna regresija v cistem TS, samo CPU, brez odvisnosti): verjetnost uspeha naloge
 * za par (tip naloge, mozgani), naucen na lastnih izkusnjah. Izbira mozganov ga uporabi SAMO, ko na zadrzanih (novejsih) podatkih
 * premaga sedanja pravila (jePremagalPravila); sicer velja izbira-mozganov.ts kot doslej.
 */
import { najmanjsaMoc, oceniModel } from "./izbira-mozganov.ts";
import { stejeVAB } from "./izkusnje-analiza.ts";
import type { BrainProvider } from "./types.ts";
import type { ZapisIzkusnje } from "./izkusnje-zapis.server.ts";

const KOSI = 16;
export const DIM = 1 + KOSI + 2 + 3 + KOSI + KOSI;
/**
 * Vrata sprejema (slepi pregled 57 #4: 30 zadrzanih je v sumu): najmanj ucnih in zadrzanih zapisov, prednost natancnosti pred
 * VECJIM od pravil in vecinskega razreda, in McNemarjev z (model prav/pravila narobe proti obratno) >= Z_MCNEMAR.
 */
export const MIN_UCNIH = 300;
export const MIN_ZADRZANIH = 150;
export const PREDNOST = 0.05;
export const Z_MCNEMAR = 1.96;
/** Najvec zapisov za ucenje (meja casa na glavni niti: 2000 x 100 epoh x DIM ~ 10 M operacij). */
export const NAJVEC_ZA_UCENJE = 2000;

export type LokalniModel = { utezi: number[]; ucnih: number; zadrzanih: number; natancnostModela: number; natancnostPravil: number; natancnostVecine: number; mcnemarZ: number; sprejet: boolean; cas: number };
export type VhodModela = Pick<ZapisIzkusnje, "tip" | "stopnja" | "mozgani">;

function kos(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % KOSI;
}

export function mocMozganov(mozgani: string): number {
  const i = mozgani.indexOf("|");
  return i > 0 ? oceniModel(mozgani.slice(0, i) as BrainProvider, mozgani.slice(i + 1)).moc : 2;
}

/** Znacilke: odmik, tip (zgoscen), moc in cena, stopnja, mozgani (zgosceni), tip x moc (interakcija). */
export function znacilke(v: VhodModela): number[] {
  const x = new Array<number>(DIM).fill(0);
  const t = kos(v.tip);
  const i = v.mozgani.indexOf("|");
  const o = i > 0 ? oceniModel(v.mozgani.slice(0, i) as BrainProvider, v.mozgani.slice(i + 1)) : { moc: 2, cena: 2 };
  x[0] = 1;
  x[1 + t] = 1;
  x[1 + KOSI] = o.moc / 4;
  x[2 + KOSI] = o.cena / 4;
  x[3 + KOSI + ["preprosto", "srednje", "zahtevno"].indexOf(v.stopnja)] = 1;
  x[6 + KOSI + kos(v.mozgani)] = 1;
  x[6 + 2 * KOSI + t] = o.moc / 4;
  return x;
}

const sigmoida = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
export const napovej = (utezi: readonly number[], v: VhodModela): number => sigmoida(znacilke(v).reduce((s, xi, j) => s + xi * (utezi[j] ?? 0), 0));

/** Deterministicno ucenje (gradientni spust po vrsti, L2). Pomnilnik: DIM stevil + vhod. */
export function nauci(zapisi: readonly VhodModela[], izidi: readonly number[], o: { epoh?: number; korak?: number; l2?: number } = {}): number[] {
  const w = new Array<number>(DIM).fill(0);
  const epoh = o.epoh ?? 100, eta = o.korak ?? 0.2, l2 = o.l2 ?? 1e-3;
  const X = zapisi.map(znacilke);
  for (let e = 0; e < epoh; e++) {
    for (let i = 0; i < X.length; i++) {
      const xi = X[i]!;
      const g = sigmoida(xi.reduce((s, v, j) => s + v * w[j]!, 0)) - izidi[i]!;
      for (let j = 0; j < DIM; j++) w[j] = w[j]! - eta * (g * xi[j]! + l2 * w[j]!);
    }
  }
  return w;
}

/** Sedanja pravila kot napoved: naloga uspe, ce imajo mozgani vsaj najmanjso moc stopnje (izbira-mozganov.ts). */
export const napovedPravil = (v: VhodModela): number => (mocMozganov(v.mozgani) >= najmanjsaMoc[v.stopnja] ? 1 : 0);

/**
 * Nauci na starejsih 80 % (po casu), izmeri na novejsih 20 % (zadrzani) in primerja s pravili. sprejet = dovolj podatkov IN
 * natancnost modela >= pravila + PREDNOST. Okuzene, zunanje ustavljene in neznani mozgani izpusceni.
 */
export function naucIinPrimerjaj(zapisi: readonly ZapisIzkusnje[], zdaj: number): LokalniModel | null {
  const d = zapisi.filter((z) => stejeVAB(z) && z.mozgani !== "neznano").slice().sort((a, b) => a.cas - b.cas).slice(-NAJVEC_ZA_UCENJE);
  if (d.length < MIN_UCNIH + MIN_ZADRZANIH) return null;
  const meja = Math.floor(d.length * 0.8);
  const ucni = d.slice(0, meja), zadrzani = d.slice(meja);
  const y = (z: ZapisIzkusnje) => (z.izid === "uspeh" ? 1 : 0);
  const utezi = nauci(ucni, ucni.map(y));
  const prav = (f: (v: VhodModela) => number) => zadrzani.map((z) => (f(z) >= 0.5 ? 1 : 0) === y(z));
  const pm = prav((v) => napovej(utezi, v)), pp = prav(napovedPravil);
  const vecina = ucni.filter((z) => y(z) === 1).length * 2 >= ucni.length ? 1 : 0;
  const delez = (a: boolean[]) => a.filter(Boolean).length / a.length;
  const natancnostModela = delez(pm), natancnostPravil = delez(pp), natancnostVecine = delez(prav(() => vecina));
  const b = pm.filter((x, i) => x && !pp[i]).length, c = pm.filter((x, i) => !x && pp[i]).length;
  const mcnemarZ = b + c > 0 ? (b - c) / Math.sqrt(b + c) : 0;
  return {
    utezi, ucnih: ucni.length, zadrzanih: zadrzani.length, natancnostModela, natancnostPravil, natancnostVecine, mcnemarZ, cas: zdaj,
    sprejet: ucni.length >= MIN_UCNIH && zadrzani.length >= MIN_ZADRZANIH && natancnostModela >= Math.max(natancnostPravil, natancnostVecine) + PREDNOST && mcnemarZ >= Z_MCNEMAR,
  };
}

/** Najmanjsa prednost napovedi modela, da zamenja prvega po pravilih. */
export const PREDNOST_NAPOVEDI = 0.1;

/**
 * Vrstni red mozganov z naucenim (NALOGA-57). Samo PREUREDI ze filtriran red (dovoljeni ponudniki, zaupnost, brezplacni): nikoli ne doda
 * kandidata, nikoli ne izbere mozganov pod najmanjso mocjo stopnje in nic ne spremeni, ce je lastnik za stopnjo sam izbral prve.
 * Prednost: sprejeta/preizkusna vescina mozganov za tip, nato lokalni model (samo sprejet), sicer red pravil.
 */
export function preurediMozgane<K extends { provider: string; model: string }>(
  red: readonly K[],
  o: { stopnja: VhodModela["stopnja"]; tip: string; lastnikIzbral: boolean; prednost?: string; model?: LokalniModel | null },
): K[] {
  const r = [...red];
  if (o.lastnikIzbral || r.length < 2) return r;
  const id = (k: K) => `${k.provider}|${k.model}`;
  const dovoljen = (k: K) => mocMozganov(id(k)) >= najmanjsaMoc[o.stopnja];
  const naPrvo = (k: K) => [k, ...r.filter((x) => x !== k)];
  const p = o.prednost ? r.find((k) => id(k) === o.prednost && dovoljen(k)) : undefined;
  if (p) return naPrvo(p);
  if (o.model?.sprejet) {
    const ocena = (k: K) => napovej(o.model!.utezi, { tip: o.tip, stopnja: o.stopnja, mozgani: id(k) });
    const najboljsi = r.filter(dovoljen).sort((a, b) => ocena(b) - ocena(a))[0];
    if (najboljsi && najboljsi !== r[0] && ocena(najboljsi) - ocena(r[0]!) >= PREDNOST_NAPOVEDI) return naPrvo(najboljsi);
  }
  return r;
}
