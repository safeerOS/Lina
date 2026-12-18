/**
 * NALOGA-67 (dodatek NALOGE-58, lastnik 29. 11. 2026): osebni predlogi iz uporabe v Lini. Samo lastni dogodki Line (kateri zaslon je
 * uporabnik odprl), samo stevila po dnevih, samo na tem racunalniku (predlogi-profil.json, 0600). Ni analitike za tretje, ni oglasov.
 * Predlog: ploscica na Domovu za zaslon, ki ga uporabnik pogosto odpre, pa je nima na Domovu; vsak predlog ima razlog (»Ta predlog,
 * ker ...«), »Manj takih« (visji prag za vse predloge) in »Ne predlagaj vec« (ta ploscica nikoli vec).
 * Ta modul je cist (odjemalec in streznik). Komentarji brez sumnikov.
 */
import { STRAN_PLOSCICE, VSE_PLOSCICE, type IdPloscice } from "../../components/lina2/domov-izbira.ts";

export const DATOTEKA_PREDLOGOV = "predlogi-profil.json";
export const RAZLICICA_PREDLOGOV = 1;
/** Okno stetja (dni) in osnovni prag obiskov; vsak »Manj takih« prag podvoji (do NAJVEC_MANJ). */
export const DNI_OKNA = 14;
export const OSNOVNI_PRAG = 5;
export const NAJVEC_MANJ = 3;
const NAJVEC_NA_DAN = 500;
const DAN = /^\d{4}-\d{2}-\d{2}$/;

/** Zasloni (strani menija), ki jih odpre kaka ploscica; drugih zaslonov profil ne steje. */
export const STEVNE_STRANI: ReadonlySet<string> = new Set(Object.values(STRAN_PLOSCICE).filter((s) => s !== "domov"));

export type ProfilPredlogov = {
  v: typeof RAZLICICA_PREDLOGOV;
  /** Kategorija »Osebni predlogi iz uporabe v Lini«: privzeto vklopljeno (lastnik). */
  vklop: boolean;
  /** stran -> dan (YYYY-MM-DD) -> stevilo odprtij. */
  obiski: Record<string, Record<string, number>>;
  /** Stevilo pritiskov »Manj takih« (0..NAJVEC_MANJ). */
  manj: number;
  /** Ploscice z »Ne predlagaj vec«. */
  nikoli: IdPloscice[];
};

export type Predlog = { ploscica: IdPloscice; stran: string; obiskov: number; dni: number };

export function prazenProfil(vklop = true): ProfilPredlogov {
  return { v: RAZLICICA_PREDLOGOV, vklop, obiski: {}, manj: 0, nikoli: [] };
}

const jePloscica = (v: unknown): v is IdPloscice => typeof v === "string" && (VSE_PLOSCICE as readonly string[]).includes(v);

/** Bel seznam polj in meje; pokvarjen zapis nikoli ne vrze. Ne-objekt ali `vklop` ni boolean = izklopljeno (nikoli tihi vklop). */
export function razberiProfil(z: unknown): ProfilPredlogov {
  if (!z || typeof z !== "object" || Array.isArray(z)) return prazenProfil(false);
  const o = z as Record<string, unknown>;
  const p = prazenProfil(o.vklop === true);
  if (typeof o.vklop !== "boolean") return p;
  if (Number.isInteger(o.manj)) p.manj = Math.min(NAJVEC_MANJ, Math.max(0, o.manj as number));
  if (Array.isArray(o.nikoli)) p.nikoli = o.nikoli.filter(jePloscica).filter((x, i, a) => a.indexOf(x) === i);
  if (o.obiski && typeof o.obiski === "object" && !Array.isArray(o.obiski)) {
    for (const [stran, dnevi] of Object.entries(o.obiski as Record<string, unknown>)) {
      if (!STEVNE_STRANI.has(stran) || !dnevi || typeof dnevi !== "object" || Array.isArray(dnevi)) continue;
      const d: Record<string, number> = {};
      for (const [dan, n] of Object.entries(dnevi as Record<string, unknown>).slice(0, DNI_OKNA + 2)) {
        if (DAN.test(dan) && Number.isInteger(n) && (n as number) > 0) d[dan] = Math.min(NAJVEC_NA_DAN, n as number);
      }
      if (Object.keys(d).length) p.obiski[stran] = d;
    }
  }
  return p;
}

/** Lokalni datum (YYYY-MM-DD) uporabnika, ne UTC: obisk ob 00:30 sodi v nov dan. */
export const danIso = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Dnevi v oknu stetja (vkljucno z danasnjim); korak po koledarju, ker ima dan ob premiku ure 23 ali 25 ur. */
function dniOkna(zdaj: number): Set<string> {
  const s = new Set<string>();
  const d = new Date(zdaj);
  for (let i = 0; i < DNI_OKNA; i++) s.add(danIso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i, 12).getTime()));
  return s;
}

/** En obisk zaslona; izklopljeno ali nestevna stran = brez spremembe. Stari dnevi zunaj okna se zavrzejo. */
export function zabeleziObisk(p: ProfilPredlogov, stran: unknown, zdaj: number): ProfilPredlogov {
  if (!p.vklop || typeof stran !== "string" || !STEVNE_STRANI.has(stran)) return p;
  const okno = dniOkna(zdaj);
  const obiski: ProfilPredlogov["obiski"] = {};
  for (const [s, dnevi] of Object.entries(p.obiski)) {
    const d = Object.fromEntries(Object.entries(dnevi).filter(([dan]) => okno.has(dan)));
    if (Object.keys(d).length) obiski[s] = d;
  }
  const dan = danIso(zdaj);
  const d = { ...(obiski[stran] ?? {}) };
  d[dan] = Math.min(NAJVEC_NA_DAN, (d[dan] ?? 0) + 1);
  obiski[stran] = d;
  return { ...p, obiski };
}

export const pragPredloga = (p: ProfilPredlogov): number => OSNOVNI_PRAG * 2 ** p.manj;

/**
 * Najvec en predlog: ploscica, ki je uporabnik nima na Domovu (pripete), ni »Ne predlagaj vec« in je njen zaslon v zadnjih DNI_OKNA
 * dneh odprl vsaj pragPredloga-krat. Vec kandidatov: najvec obiskov, nato vrstni red ploscic.
 */
export function izracunajPredlog(p: ProfilPredlogov, pripete: ReadonlyArray<unknown>, zdaj: number, dovoljene?: ReadonlyArray<unknown>): Predlog | null {
  if (!p.vklop) return null;
  // zasloni, skriti v tem nacinu, se ne predlagajo (naslednji dovoljeni kandidat pride na vrsto)
  const dovoljeno = dovoljene ? new Set(dovoljene.filter(jePloscica)) : null;
  const okno = dniOkna(zdaj);
  const pripeteStrani = new Set(pripete.filter(jePloscica).map((id) => STRAN_PLOSCICE[id]));
  let naj: Predlog | null = null;
  for (const id of VSE_PLOSCICE) {
    const stran = STRAN_PLOSCICE[id];
    if (p.nikoli.includes(id) || pripeteStrani.has(stran) || !STEVNE_STRANI.has(stran) || (dovoljeno && !dovoljeno.has(id))) continue;
    const dnevi = Object.entries(p.obiski[stran] ?? {}).filter(([dan]) => okno.has(dan));
    const obiskov = dnevi.reduce((s, [, n]) => s + n, 0);
    if (obiskov >= pragPredloga(p) && (!naj || obiskov > naj.obiskov)) naj = { ploscica: id, stran, obiskov, dni: DNI_OKNA };
  }
  return naj;
}

/** »Manj takih« (prag x2) ali »Ne predlagaj vec« (ta ploscica nikoli). */
export function odzivNaPredlog(p: ProfilPredlogov, odziv: unknown, ploscica: unknown): ProfilPredlogov {
  if (odziv === "manj") return { ...p, manj: Math.min(NAJVEC_MANJ, p.manj + 1) };
  if (odziv === "nikoli" && jePloscica(ploscica)) return p.nikoli.includes(ploscica) ? p : { ...p, nikoli: [...p.nikoli, ploscica] };
  throw new Error("Neveljaven odziv na predlog.");
}

/**
 * »Pozabi« izbrise profil (obiske). Stikalo, »Manj takih« in »Ne predlagaj vec« ostanejo: to so uporabnikove izrecne odlocitve
 * (umik), ne profil uporabe.
 */
export function pozabiObiske(p: ProfilPredlogov): ProfilPredlogov {
  return { ...p, obiski: {} };
}

/** Izklop kategorije: ustavi stetje in izbrise profil. */
export function nastaviVklop(p: ProfilPredlogov, vklop: unknown): ProfilPredlogov {
  if (typeof vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
  return vklop ? { ...p, vklop } : { ...pozabiObiske(p), vklop };
}

/**
 * Odjemalec: obiski, »Pozabi« in izklop gredo po vrsti v ENI verigi (zapis na poti ne pristane za brisanjem, obisk po »Pozabi« pa
 * se steje sele za njim). Napaka enega koraka ne ustavi verige.
 */
export const ROK_OBISKA_MS = 10_000;

export function ustvariVerigoObiskov(poslji: (stran: string) => Promise<unknown>, rokMs = ROK_OBISKA_MS) {
  let veriga: Promise<unknown> = Promise.resolve();
  const vVerigi = <T,>(delo: () => Promise<T>): Promise<T> => {
    const p = veriga.then(delo, delo);
    veriga = p.catch(() => undefined);
    return p;
  };
  return {
    obisk(stran: string): void {
      // obvisel obisk ne sme za vedno ustaviti »Pozabi« in izklopa (pozni zapis je najvec en obisk)
      void vVerigi(
        () =>
          new Promise<void>((res) => {
            const t = setTimeout(res, rokMs);
            poslji(stran).then(() => res(), () => res()).finally(() => clearTimeout(t));
          }),
      ).catch(() => undefined);
    },
    vVerigi,
  };
}
