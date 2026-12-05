/**
 * Nacrtovanje rutin, okvir prozenja in preverjanje vec-stopenjskih korakov (po vzoru CopilotKit/OpenBot).
 *
 * Adapted from CopilotKit/OpenBot (`shared/routine-firing.ts`, `shared/routine-checklist.ts`,
 * `app/src/lib/routines/words.ts`), MIT License, Copyright (c) 2026 CopilotKit.
 */

export const OKVIR_PROZENJA_SL = [
  "Pravkar se je po urniku sprožila tvoja redna rutina na računalniku.",
  "Izvedi spodnje navodilo v tem teku: opravi delo zdaj z orodji in poročaj o izidu.",
  "Ne ustvarjaj in ne spreminjaj rutine same, razen če navodilo to izrecno zahteva.",
] as const;

export const OKVIR_PROZENJA_EN = [
  "One of your routines is firing right now, on its schedule, and this is that firing.",
  "Carry out the instruction below in this turn: do the work now with your tools and report what happened.",
  "Do not create, list or change any routine unless the instruction itself asks you to.",
] as const;

const PREDPONA_SL = [...OKVIR_PROZENJA_SL, "", ""].join("\n");
const PREDPONA_EN = [...OKVIR_PROZENJA_EN, "", ""].join("\n");

/** Ovije shranjeno navodilo rutine, da model razume takojšnjo izvedbo in ne nastavljanja urnika. */
export function ovijNavodiloRutine(navodilo: string, jezik: "sl" | "en" = "sl"): string {
  const cisto = navodilo.trim();
  if (jeOvitekRutine(cisto)) return cisto;
  return `${jezik === "en" ? PREDPONA_EN : PREDPONA_SL}${cisto}`;
}

/** Preveri ali gre za ze ovito navodilo prozenja rutine. */
export function jeOvitekRutine(besedilo: string): boolean {
  return besedilo.startsWith(OKVIR_PROZENJA_SL[0]) || besedilo.startsWith(OKVIR_PROZENJA_EN[0]);
}

/** Izluci izvirno navodilo brez okvirja prozenja. */
export function izluciNavodiloRutine(besedilo: string): string {
  if (besedilo.startsWith(PREDPONA_SL)) return besedilo.slice(PREDPONA_SL.length).trim();
  if (besedilo.startsWith(PREDPONA_EN)) return besedilo.slice(PREDPONA_EN.length).trim();
  return besedilo;
}

export const NAJVEC_DELOV = 10;
const PRIKAZ_DELA = 80;
const ELEMENT_SEZNAMA = /^(\s*)(?:[-*•+]|\d{1,2}[.)]|[a-z][.)])\s+(\S.*)$/i;
const KORAK_V_BESEDILU = /(?:^|\s)(\d{1,2})[.)]\s+/g;
const STATUS_DELA = /\b(?:done|blocked|skipped|opravljeno|blokirano|preskoceno|preskočeno)\b/i;
const STEVILKA_VRSTICE = /^(?:part|item|step|korak|del)?\s*#?(\d{1,2})\s*(?:[.):|\]–—-]|\s(?=done|blocked|skipped|opravljeno|blokirano|preskoceno|preskočeno))/i;

function skrajsaj(besedilo: string): string {
  const znaki = Array.from(besedilo);
  return znaki.length <= PRIKAZ_DELA ? besedilo : `${znaki.slice(0, PRIKAZ_DELA - 1).join("")}…`;
}

function normaliziraj(besedilo: string): string {
  return besedilo.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function korakiVBesedilu(navodilo: string): string[] {
  const besedilo = navodilo.replace(/\s+/g, " ");
  const koraki: { na: number; od: number }[] = [];
  for (const m of besedilo.matchAll(KORAK_V_BESEDILU)) {
    if (Number(m[1]) !== koraki.length + 1) continue;
    koraki.push({ na: m.index ?? 0, od: (m.index ?? 0) + m[0].length });
  }
  if (koraki.length < 2 || koraki.length > NAJVEC_DELOV) return [];
  return koraki.map((k, i) => skrajsaj(besedilo.slice(k.od, koraki[i + 1]?.na ?? besedilo.length).trim()));
}

/** Razcleni stevilcen ali oznacen seznam podnalog v navodilu rutine (2..10 delov). */
export function deliRutine(navodilo: string): string[] {
  const vnosi: { zamik: number; besedilo: string }[] = [];
  for (const vrstica of navodilo.split(/\r?\n/)) {
    const m = ELEMENT_SEZNAMA.exec(vrstica);
    if (!m) continue;
    vnosi.push({
      zamik: (m[1] ?? "").replace(/\t/g, "    ").length,
      besedilo: (m[2] ?? "").replace(/\s+/g, " ").trim(),
    });
  }
  if (vnosi.length === 0) return korakiVBesedilu(navodilo);
  const zunanji = Math.min(...vnosi.map((v) => v.zamik));
  const deli = vnosi.filter((v) => v.zamik === zunanji && v.besedilo.length > 0).map((v) => skrajsaj(v.besedilo));
  return deli.length >= 2 && deli.length <= NAJVEC_DELOV ? deli : [];
}

/** Vrne se nezaprte podkorake vec-stopenjske rutine glede na izpisani odgovor. */
export function odprtiDeli(deli: readonly string[], odgovor: string): Array<{ stevilka: number; besedilo: string }> {
  const zaprti = new Set<number>();
  for (const surova of odgovor.split(/\r?\n/)) {
    if (!STATUS_DELA.test(surova)) continue;
    const vrstica = surova.replace(/^[^\p{L}\p{N}]+/u, "");
    const m = STEVILKA_VRSTICE.exec(vrstica);
    if (m) {
      zaprti.add(Number(m[1]));
      continue;
    }
    const besede = normaliziraj(vrstica);
    deli.forEach((del, idx) => {
      const zacetek = normaliziraj(del).slice(0, 30);
      if (zacetek.length >= 8 && besede.includes(zacetek)) zaprti.add(idx + 1);
    });
  }
  return deli.map((besedilo, idx) => ({ stevilka: idx + 1, besedilo })).filter((d) => !zaprti.has(d.stevilka));
}

export type UrnikRutine =
  | { vrsta: "interval"; minut: number; opisSl: string; opisEn: string }
  | { vrsta: "dnevno"; ura: number; minuta: number; samoDelovniki: boolean; danVTednu?: number; opisSl: string; opisEn: string };

const DNEVI_SL: Record<string, { dan: number; sl: string; en: string }> = {
  ponedelj: { dan: 1, sl: "vsak ponedeljek", en: "every Monday" },
  tork: { dan: 2, sl: "vsak torek", en: "every Tuesday" },
  sred: { dan: 3, sl: "vsako sredo", en: "every Wednesday" },
  cetrt: { dan: 4, sl: "vsak četrtek", en: "every Thursday" },
  petk: { dan: 5, sl: "vsak petek", en: "every Friday" },
  sobot: { dan: 6, sl: "vsako soboto", en: "every Saturday" },
  nedelj: { dan: 0, sl: "vsako nedeljo", en: "every Sunday" },
  monday: { dan: 1, sl: "vsak ponedeljek", en: "every Monday" },
  tuesday: { dan: 2, sl: "vsak torek", en: "every Tuesday" },
  wednesday: { dan: 3, sl: "vsako sredo", en: "every Wednesday" },
  thursday: { dan: 4, sl: "vsak četrtek", en: "every Thursday" },
  friday: { dan: 5, sl: "vsak petek", en: "every Friday" },
  saturday: { dan: 6, sl: "vsako soboto", en: "every Saturday" },
  sunday: { dan: 0, sl: "vsako nedeljo", en: "every Sunday" },
};

function izlociUro(besedilo: string): { ura: number; minuta: number } {
  const m = /\b(?:ob|at)\s+(\d{1,2})(?:[:.](\d{2}))?\b/i.exec(besedilo);
  if (!m) return { ura: 9, minuta: 0 };
  const ura = Math.min(23, Math.max(0, Number(m[1])));
  const minuta = Math.min(59, Math.max(0, Number(m[2] ?? 0)));
  return { ura, minuta };
}

function oblikujUro(ura: number, minuta: number): string {
  return `${String(ura).padStart(2, "0")}:${String(minuta).padStart(2, "0")}`;
}

/**
 * Iz naravnega stavka (sl/en) prepozna ponavljajoci urnik rutine; vrne null, ce je navodilo enkratno.
 * Primeri: "Vsakih 30 minut ...", "Vsako uro ...", "Vsak dan ob 09:00 ...", "Vsak ponedeljek ob 8:30 ...".
 */
export function razcleniUrnikRutine(besedilo: string): UrnikRutine | null {
  const b = besedilo.trim();
  if (!b) return null;

  const minM = /\b(?:vsak(?:ih|o|i)?|every)\s+(\d+)\s*(?:min(?:ut[aeo]?|utes?)?)\b/i.exec(b);
  if (minM) {
    const minut = Math.max(5, Math.min(24 * 60, Number(minM[1])));
    return {
      vrsta: "interval",
      minut,
      opisSl: `vsakih ${minut} min`,
      opisEn: `every ${minut} min`,
    };
  }

  const urM = /\b(?:vsak(?:ih|o|i)?|every)\s+(?:(\d+)\s+)?(?:ur[aeio]?|hours?)\b/i.exec(b);
  if (urM || /\b(?:vsako uro|every hour)\b/i.test(b)) {
    const ur = Math.max(1, Math.min(24, Number(urM?.[1] ?? 1)));
    const minut = ur * 60;
    return {
      vrsta: "interval",
      minut,
      opisSl: ur === 1 ? "vsako uro" : `vsake ${ur} h`,
      opisEn: ur === 1 ? "every hour" : `every ${ur} h`,
    };
  }

  const cist = b.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  for (const [koren, info] of Object.entries(DNEVI_SL)) {
    if (new RegExp(`\\b(?:vsak[ao]?|every)\\s+${koren}\\w*\\b`, "i").test(cist)) {
      const { ura, minuta } = izlociUro(b);
      const cas = oblikujUro(ura, minuta);
      return {
        vrsta: "dnevno",
        ura,
        minuta,
        samoDelovniki: false,
        danVTednu: info.dan,
        opisSl: `${info.sl} ob ${cas}`,
        opisEn: `${info.en} at ${cas}`,
      };
    }
  }

  if (/\b(?:vsak\s+delovnik|delovnike|every\s+weekday|weekdays)\b/i.test(cist)) {
    const { ura, minuta } = izlociUro(b);
    const cas = oblikujUro(ura, minuta);
    return {
      vrsta: "dnevno",
      ura,
      minuta,
      samoDelovniki: true,
      opisSl: `delovniki ob ${cas}`,
      opisEn: `weekdays at ${cas}`,
    };
  }

  if (/\b(?:vsak\s+dan|vsakodnevno|dnevno\s+(?:ob|at)\s+\d|every\s+day|daily\s+at\s+\d)\b/i.test(cist)) {
    const { ura, minuta } = izlociUro(b);
    const cas = oblikujUro(ura, minuta);
    return {
      vrsta: "dnevno",
      ura,
      minuta,
      samoDelovniki: false,
      opisSl: `vsak dan ob ${cas}`,
      opisEn: `every day at ${cas}`,
    };
  }

  return null;
}

/** Izracuna naslednji cas zagona (epoch ms) za podan urnik. */
export function naslednjiZagonRutine(urnik: UrnikRutine, odMs = Date.now()): number {
  if (urnik.vrsta === "interval") return odMs + urnik.minut * 60_000;
  const d = new Date(odMs);
  d.setSeconds(0, 0);
  d.setHours(urnik.ura, urnik.minuta, 0, 0);
  if (d.getTime() <= odMs) d.setDate(d.getDate() + 1);
  for (let i = 0; i < 8; i++) {
    const dan = d.getDay();
    const ustrezaDan = urnik.danVTednu !== undefined ? dan === urnik.danVTednu : true;
    const ustrezaDelovnik = !urnik.samoDelovniki || (dan >= 1 && dan <= 5);
    if (ustrezaDan && ustrezaDelovnik) return d.getTime();
    d.setDate(d.getDate() + 1);
  }
  return d.getTime();
}
