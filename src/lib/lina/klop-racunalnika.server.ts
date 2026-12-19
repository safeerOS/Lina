/**
 * F6: klop upravljanja racunalnika (scripts/lina-bench.mts). Stalen nabor nalog na Xvfb, ki ga zazene scripts/preizkus/zaslon-xvfb.sh;
 * meri cas in uspeh vsakega dejanja in vrne porocilo JSON (samo imena orodij, casi in uspeh; brez vsebine okna ali izidov).
 * Zavrne tek, ce DISPLAY ne kaze na Xvfb, ki ga je zagnal ta tek sam (nikoli pravi zaslon). Komentarji brez sumnikov.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { IzidOrodja } from "./orkestrator.ts";

export type DejstvaZaslona = {
  env: Readonly<Record<string, string | undefined>>;
  /** Stars(i) procesov »Xvfb :N« (PPID). */
  xvfbStarsi: (zaslon: string) => number[];
  /** Ta proces in vsi njegovi predniki. */
  predniki: readonly number[];
};

/** null = sme teci; sicer razlog zavrnitve. Vsak pogoj posebej (en napacen = zavrnjeno). */
export function razlogZavrnitveKlopi(d: DejstvaZaslona): string | null {
  const e = d.env;
  if (e.LINA_ZASLON_IZOLIRANO !== "1") return "Klop tece samo prek scripts/preizkus/zaslon-xvfb.sh (izoliran tek).";
  const n = e.LINA_ZASLON_ZASLON ?? "";
  if (!/^\d{2,4}$/.test(n) || Number(n) < 10) return "Stevilka zaslona mora biti 10 ali vec (pod 10 so pravi zasloni seje).";
  if (e.DISPLAY !== `:${n}`) return `DISPLAY (${e.DISPLAY ?? ""}) ni zaslon :${n}, ki ga je zagnal ta tek.`;
  if (e.WAYLAND_DISPLAY) return "WAYLAND_DISPLAY je nastavljen (pravi zaslon).";
  if (!e.XDG_RUNTIME_DIR || e.XDG_RUNTIME_DIR.startsWith("/run/user")) return "XDG_RUNTIME_DIR ni zasebna mapa teka.";
  const starsi = d.xvfbStarsi(`:${n}`);
  if (starsi.length !== 1 || !d.predniki.includes(starsi[0]!)) return `Xvfb :${n} ni zagnal ta tek.`;
  return null;
}

/** PPID iz /proc/<pid>/stat (ime procesa ima lahko presledke in oklepaje). */
export function ppidIzStat(stat: string): number | null {
  const m = /^\S (\d+)/.exec(stat.slice(stat.lastIndexOf(")") + 2));
  return m ? Number(m[1]) : null;
}

/** Prava dejstva z Linuxa (/proc). */
export function dejstvaIzProc(env: NodeJS.ProcessEnv = process.env, proc = "/proc"): DejstvaZaslona {
  const beri = (p: string) => {
    try {
      return readFileSync(p, "utf8");
    } catch {
      return "";
    }
  };
  const ppid = (pid: number) => ppidIzStat(beri(path.join(proc, String(pid), "stat")));
  const predniki: number[] = [];
  for (let p: number | null = process.pid; p && p > 1 && predniki.length < 64; p = ppid(p)) predniki.push(p);
  return {
    env,
    predniki,
    xvfbStarsi: (zaslon) => {
      const izid: number[] = [];
      for (const ime of (() => { try { return readdirSync(proc); } catch { return [] as string[]; } })()) {
        if (!/^\d+$/.test(ime)) continue;
        const a = beri(path.join(proc, ime, "cmdline")).split("\0");
        if (path.basename(a[0] ?? "") === "Xvfb" && a[1] === zaslon) {
          const s = ppid(Number(ime));
          if (s) izid.push(s);
        }
      }
      return izid;
    },
  };
}

/* ------------------------------------------------------------------ naloge */

export type KorakKlopi = {
  orodje: string;
  potrjeno?: boolean;
  argumenti: (k: Map<string, string>) => Record<string, unknown>;
  /** Uspeh: izid ok in (ce je) ujemanje; ujemanje lahko zapomni vrednosti za naslednje korake. */
  preveri?: (rezultat: string, k: Map<string, string>) => boolean;
};
export type NalogaKlopi = { ime: string; koraki: KorakKlopi[] };

/** Okno klopi: scripts/preizkus/okno-atspi.py --naslov NASLOV_OKNA_KLOPI (9 gumbov, polje, polje z geslom). Brez besede Lina: okna Line orodja zavrnejo. */
export const NASLOV_OKNA_KLOPI = "KLOP-UPRAVLJANJA";
export const NALOGA_KLOPI = "o-00000000000b0001";

const najdi = (ime: string | null, vloga: string): KorakKlopi => ({
  orodje: "najdi_v_oknu_racunalnika",
  argumenti: () => ({ ...(ime ? { ime } : {}), vloga }),
  preveri: (r, k) => {
    const m = /\[(.+?)\] "(.*?)" id=(\d+)/.exec(r);
    if (!m) return false;
    k.set("vloga", m[1]!).set("ime", m[2]!).set("id", m[3]!);
    return true;
  },
});
const dejanje = (vrsta: "klik" | "vnesi"): KorakKlopi => ({
  orodje: "dejanje_v_oknu_racunalnika",
  potrjeno: true,
  argumenti: (k) => ({ id: k.get("id"), vloga: k.get("vloga"), ime: k.get("ime"), dejanje: vrsta, ...(vrsta === "vnesi" ? { besedilo: "klop", zamenjaj: true } : {}), namen: "klop upravljanja" }),
  preveri: (r) => (vrsta === "klik" ? /Klik na/ : /Vnos v/).test(r),
});

/** Stalen nabor (vrstni red je del meritve: prva naloga dovoli okno za ostale). */
export const NALOGE_KLOPI: readonly NalogaKlopi[] = [
  {
    ime: "dovoli-okno",
    koraki: [
      {
        orodje: "okno_v_ospredju_racunalnika",
        argumenti: () => ({ namen: "klop upravljanja" }),
        preveri: (r, k) => {
          const m = /id (\d+), aplikacija »(.*)«, naslov »(.*)«\./.exec(r);
          if (!m) return false;
          k.set("okno", m[1]!).set("aplikacija", m[2]!).set("naslov", m[3]!);
          return true;
        },
      },
      {
        orodje: "dovoli_okno_racunalnika",
        potrjeno: true,
        argumenti: (k) => ({ okno: k.get("okno"), aplikacija: k.get("aplikacija"), naslov: k.get("naslov"), namen: "klop upravljanja" }),
        preveri: (r) => r.includes(`Dovoljeno okno: »${NASLOV_OKNA_KLOPI}«`),
      },
    ],
  },
  { ime: "drevo-okna", koraki: [{ orodje: "drevo_okna_racunalnika", argumenti: () => ({ namen: "klop upravljanja" }) }] },
  { ime: "klik-gumbov", koraki: [1, 2, 3].flatMap((i) => [najdi(`Gumb ${i}`, "push button"), dejanje("klik")]) },
  { ime: "vnos-v-polje", koraki: [najdi(null, "text"), dejanje("vnesi")] },
];

/* ------------------------------------------------------------------ tek in porocilo */

export type MeritevDejanja = { orodje: string; ms: number; ok: boolean };
export type PorociloKlopi = {
  verzija: 1;
  cas: string;
  naloge: Array<{ ime: string; uspeh: boolean; koraki: MeritevDejanja[] }>;
  povzetek: { nalog: number; uspesnih: number; dejanj: number; uspesnihDejanj: number; p50Ms: number; p95Ms: number; poOrodju: Record<string, { n: number; ok: number; p50Ms: number; p95Ms: number }> };
};

/** Percentil po metodi najblizjega ranga (prazno = 0). */
export function percentil(ms: readonly number[], p: number): number {
  if (!ms.length) return 0;
  const s = [...ms].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]!;
}

export type IzvediDejanje = (orodje: string, argumenti: Record<string, unknown>, potrjeno: boolean) => Promise<IzidOrodja>;

/** Naloge po vrsti; naloga se ustavi ob prvem neuspelem koraku. Izjema orodja = neuspeh koraka (tek se nadaljuje). */
export async function zazeniKlop(naloge: readonly NalogaKlopi[], izvedi: IzvediDejanje, ura: () => number = () => performance.now(), zdaj: () => number = Date.now): Promise<PorociloKlopi> {
  const kontekst = new Map<string, string>();
  const izid: PorociloKlopi["naloge"] = [];
  for (const n of naloge) {
    const koraki: MeritevDejanja[] = [];
    let uspeh = true;
    for (const k of n.koraki) {
      const t0 = ura();
      let r: IzidOrodja;
      try {
        r = await izvedi(k.orodje, k.argumenti(kontekst), k.potrjeno === true);
      } catch (e) {
        r = { ok: false, napaka: e instanceof Error ? e.message : "napaka" };
      }
      const ms = Math.max(0, Math.round((ura() - t0) * 10) / 10);
      const ok = "ok" in r && r.ok === true && (k.preveri ? k.preveri(r.rezultat, kontekst) : true);
      koraki.push({ orodje: k.orodje, ms, ok });
      if (!ok) {
        uspeh = false;
        break;
      }
    }
    izid.push({ ime: n.ime, uspeh, koraki });
  }
  const vsa = izid.flatMap((n) => n.koraki);
  const poOrodju: PorociloKlopi["povzetek"]["poOrodju"] = {};
  for (const ime of new Set(vsa.map((x) => x.orodje))) {
    const t = vsa.filter((x) => x.orodje === ime);
    const ms = t.map((x) => x.ms);
    poOrodju[ime] = { n: t.length, ok: t.filter((x) => x.ok).length, p50Ms: percentil(ms, 50), p95Ms: percentil(ms, 95) };
  }
  const ms = vsa.map((x) => x.ms);
  return {
    verzija: 1,
    cas: new Date(zdaj()).toISOString(),
    naloge: izid,
    povzetek: { nalog: izid.length, uspesnih: izid.filter((n) => n.uspeh).length, dejanj: vsa.length, uspesnihDejanj: vsa.filter((x) => x.ok).length, p50Ms: percentil(ms, 50), p95Ms: percentil(ms, 95), poOrodju },
  };
}
