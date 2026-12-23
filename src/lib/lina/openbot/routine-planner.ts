/**
 * Nacrtovanje rutin, okvir prozenja in preverjanje vec-stopenjskih korakov (po vzoru CopilotKit/OpenBot).
 *
 * Adapted from CopilotKit/OpenBot (`shared/routine-firing.ts`, `shared/routine-checklist.ts`,
 * `app/src/lib/routines/words.ts`), MIT License, Copyright (c) 2026 CopilotKit.
 */
import { omenjaPonavljanje, omenjaUro, razumiPonavljanje, type Urnik } from "../ponavljanje.ts";
import { UKAZ_ENKRAT_RE } from "../ukaz-zagona.ts";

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

const DNEVI_SL = ["vsako nedeljo", "vsak ponedeljek", "vsak torek", "vsako sredo", "vsak četrtek", "vsak petek", "vsako soboto"];
const DNEVI_EN = ["every Sunday", "every Monday", "every Tuesday", "every Wednesday", "every Thursday", "every Friday", "every Saturday"];
/** Interval, ki ga urnik rutin (preverba vsakih 60 s) zmore; manjsega ali vecjega ne odreze na mejo, ampak vprasa. */
const NAJMANJ_MINUT = 5;
const NAJVEC_MINUT = 24 * 60;

function oblikujUro(ura: number, minuta: number): string {
  return `${String(ura).padStart(2, "0")}:${String(minuta).padStart(2, "0")}`;
}

/** Besedilo dneva ali dni (»vsak torek«, »delovniki«); isto za rutine in tokove n8n. */
export function opisDni(u: { samoDelovniki: boolean; danVTednu?: number }): { sl: string; en: string } {
  if (u.samoDelovniki) return { sl: "delovniki", en: "weekdays" };
  return u.danVTednu === undefined ? { sl: "vsak dan", en: "every day" } : { sl: DNEVI_SL[u.danVTednu]!, en: DNEVI_EN[u.danVTednu]! };
}

/**
 * Urnik rutine iz lastnikovega stavka (razclenitev: ponavljanje.ts). "nejasno": hoce ponavljanje, urnika pa ne razumem ali ga rutina ne
 * zmore, zato Lina vprasa; "brez-naloge": ne pove, KAJ naj se ponavlja (»ponovi to vsak dan ob 7«); "odlomek": tudi ure ni (»vsak mesec«),
 * kar je v pogovoru lahko odgovor; null: ni prosnja za ponavljanje.
 */
export function urnikRutine(besedilo: string): UrnikRutine | "nejasno" | "brez-naloge" | "odlomek" | null {
  const r = razumiPonavljanje(besedilo);
  if (r.izid === "ni") return null;
  if (r.izid === "vprasanje") return r.odlomek ? "odlomek" : r.brezNaloge ? "brez-naloge" : "nejasno";
  return vUrnikRutine(r.urnik);
}

/**
 * Urnik za navodilo, ki JE rutina (ukaz »nova« brez urnika): stavek brez casa je vsak dan ob 9.00; nejasen urnik ali ura brez ponavljanja
 * (»preveri pošto ob 15h«) je null, da 9.00 nikoli ne prevlada nad zapisano uro.
 */
export function urnikNarocila(navodilo: string): UrnikRutine | null {
  const r = razumiPonavljanje(navodilo, { narocilo: true });
  if (r.izid === "ni") return r.cas ? null : (vUrnikRutine({ vrsta: "dnevno", ura: 9, minuta: 0, privzeta: true, samoDelovniki: false }) as UrnikRutine);
  const u = r.izid === "urnik" ? vUrnikRutine(r.urnik) : null;
  return u === "nejasno" ? null : u;
}

export function vUrnikRutine(u: Urnik): UrnikRutine | "nejasno" {
  if (u.vrsta === "interval") {
    const { minut } = u;
    if (minut < NAJMANJ_MINUT || minut > NAJVEC_MINUT) return "nejasno";
    const ur = minut / 60;
    return Number.isInteger(ur)
      ? { vrsta: "interval", minut, opisSl: ur === 1 ? "vsako uro" : `vsake ${ur} h`, opisEn: ur === 1 ? "every hour" : `every ${ur} h` }
      : { vrsta: "interval", minut, opisSl: `vsakih ${minut} min`, opisEn: `every ${minut} min` };
  }
  const cas = oblikujUro(u.ura, u.minuta);
  const dni = opisDni(u);
  return { vrsta: "dnevno", ura: u.ura, minuta: u.minuta, samoDelovniki: u.samoDelovniki, ...(u.danVTednu === undefined ? {} : { danVTednu: u.danVTednu }), opisSl: `${dni.sl} ob ${cas}`, opisEn: `${dni.en} at ${cas}` };
}

/** Urnik ali null (navodilo je enkratno, ali pa je urnik nejasen: nejasenUrnik). */
export function razcleniUrnikRutine(besedilo: string): UrnikRutine | null {
  const u = urnikRutine(besedilo);
  return typeof u === "string" ? null : u;
}

/** Lastnik hoce ponavljanje, urnika pa ne razumem zanesljivo: Lina vprasa; nicesar ne ugiba in naloge ne izvede enkratno. */
export const nejasenUrnik = (besedilo: string): boolean => typeof urnikRutine(besedilo) === "string";
export const VPRASANJE_URNIKA = {
  sl: "Rutine še nisem shranila, ker urnika ne razumem zanesljivo. Znam vsak dan, delovnike ali en dan v tednu ob eni uri ter ponavljanje na minute ali ure (od 5 minut do 24 ur). Napiši v enem stavku, na primer: »vsak dan ob 7.30 …«, »vsak petek ob 18h …« ali »vsakih 30 minut …«. Za več ur ali dni napiši vsako rutino posebej. Če želiš samo en zagon, napiši: »zaženi enkrat: …«.",
  en: "The routine is not saved yet, because I am not sure about its schedule. I can do every day, weekdays or one day of the week at one time, or repeat every few minutes or hours (from 5 minutes to 24 hours). Write it in one sentence, for example: “every day at 7:30 …”, “every Friday at 18:00 …” or “every 30 minutes …”. For several times or days, write each routine separately. To run it only once, write: “run once: …”.",
};
/** Isto, kadar model, ki bi urnik prebral, ne odgovori: Lina ne trdi, da urnika ne razume. */
export const VPRASANJE_BREZ_MODELA = {
  sl: VPRASANJE_URNIKA.sl.replace("ker urnika ne razumem zanesljivo", "ker model, ki naj prebere urnik, zdaj ne odgovarja"),
  en: VPRASANJE_URNIKA.en.replace("because I am not sure about its schedule", "because the model that reads its schedule is not responding right now"),
};
export const VPRASANJE_NALOGE = {
  sl: "Kaj naj ponavljam? Rutine še nisem shranila, ker v stavku ni naloge; rutina ob zagonu prejšnjega pogovora ne vidi, zato »to« ali »isto« ni dovolj. Napiši oboje v enem stavku, na primer: »vsak dan ob 7.30 preglej pošto«. Če želiš samo en zagon, napiši: »zaženi enkrat: …«.",
  en: "What should I repeat? The routine is not saved yet, because the sentence does not name a task; a routine does not see this conversation when it runs, so “this” or “the same” is not enough. Write both in one sentence, for example: “every day at 7:30 check my mail”. To run it only once, write: “run once: …”.",
};

/** Vprasanje po razlogu: manjka naloga, urnik je jasen (stavek pa ni razumljiv ukaz) ali urnika ne razumem. */
export function vprasanjeRutine(besedilo: string): { sl: string; en: string } {
  const u = urnikRutine(besedilo);
  if (u === "brez-naloge" || u === "odlomek") return VPRASANJE_NALOGE;
  const r = razumiPonavljanje(besedilo, { narocilo: true });
  const znan = r.izid === "urnik" && !(r.urnik.vrsta === "dnevno" && r.urnik.privzeta) ? vUrnikRutine(r.urnik) : "nejasno";
  if (znan === "nejasno") return VPRASANJE_URNIKA;
  return {
    sl: `Rutine še nisem shranila: urnik berem kot »${znan.opisSl}«, nisem pa prepričana, ali naj to res ponavljam. Če da, napiši: »ustvari rutino: …«. Če želiš samo en zagon, napiši: »zaženi enkrat: …«.`,
    en: `The routine is not saved yet: I read the schedule as “${znan.opisEn}”, but I am not sure that you want me to repeat this. If you do, write: “create a routine: …”. To run it only once, write: “run once: …”.`,
  };
}
export const NI_ENKRATNO = {
  sl: "Enkratne naloge nisem zagnala, ker gre za ponavljanje. Shranjene rutine so v zavihku Računalnik → Rutine; novo narediš z enim stavkom, na primer »vsak dan ob 7.30 …«. Če želiš samo en zagon, napiši: »zaženi enkrat: …«.",
  en: "I did not start a one-time task, because this is about something that repeats. Saved routines are under Computer → Routines; create a new one with one sentence, for example “every day at 7:30 …”. To run it only once, write: “run once: …”.",
};
/** Narocilo s ponavljanjem in priponko: rutina priponke ob teku nima, zato je delo opravljeno enkrat in lastnik to izve. */
export const PRIPONKA_ENKRAT = {
  sl: "Priponko sem obdelala enkrat in rutine nisem shranila, ker je ob naslednjem teku ne bi videla. Če naj se ponavlja, shrani datoteko v svojo mapo in napiši na primer »vsak dan ob 7.30 preglej ~/Dokumenti/ime.csv …«.",
  en: "I processed the attachment once and saved no routine, because a later run would not see it. To repeat this, save the file in one of your folders and write for example “every day at 7:30 check ~/Documents/name.csv …”.",
};
/** Nikoli tiho: enkratni zagon stavka, ki kjer koli omenja ponavljanje, uro ali »N minut«, pove, da je enkraten; "" brez omembe ali ob izrecnem »zaženi enkrat: ...«. */
export const opombaEnkrat = (besedila: readonly string[], en: boolean): string => besedila.some((b) => UKAZ_ENKRAT_RE.test(b)) || !besedila.some((b) => omenjaPonavljanje(b) || omenjaUro(b)) ? ""
  : en ? "I will do this once. If it should repeat, write for example “every day at 7:30 …”." : "Nalogo izvedem enkrat. Če naj se ponavlja, napiši na primer »vsak dan ob 7.30 …«.";
/** Linino sporocilo o urniku: naslednji lastnikov stavek (»ob 7h«) je odgovor nanj, ponavljanje pa nosi stavek pred njim. */
export const jeVprasanjeRutine = (besedilo: string): boolean => /^(?:Kaj naj ponavljam\?|Rutine še nisem shranila[,:]|What should I repeat\?|The routine is not saved yet[,:])/.test(besedilo) || besedilo.includes(NI_ENKRATNO.sl) || besedilo.includes(NI_ENKRATNO.en);

/** Izracuna naslednji cas zagona (epoch ms) za podan urnik. */
export function naslednjiZagonRutine(urnik: UrnikRutine, odMs = Date.now()): number {
  if (urnik.vrsta === "interval") return odMs + urnik.minut * 60_000;
  const d = new Date(odMs);
  d.setSeconds(0, 0);
  d.setHours(urnik.ura, urnik.minuta, 0, 0);
  // ura znova po vsakem premiku dneva: 2.30 na dan spomladanskega premika postane 3.30 in ne sme ostati 3.30 naslednji dan
  const naslednjiDan = (): void => { d.setDate(d.getDate() + 1); d.setHours(urnik.ura, urnik.minuta, 0, 0); };
  if (d.getTime() <= odMs) naslednjiDan();
  for (let i = 0; i < 8; i++) {
    const dan = d.getDay();
    const ustrezaDan = urnik.danVTednu !== undefined ? dan === urnik.danVTednu : true;
    const ustrezaDelovnik = !urnik.samoDelovniki || (dan >= 1 && dan <= 5);
    if (ustrezaDan && ustrezaDelovnik) return d.getTime();
    naslednjiDan();
  }
  return d.getTime();
}
