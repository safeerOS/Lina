/**
 * »Kdo me je danes klical in kaj je hotel?« (merilo 20 nalog, 22. 12. 2026): odgovor sestavi koda iz istega seznama kot zaslon Klici. Modela ne
 * potrebuje, zato besede klicateljev ne gredo v oblak in nic ni izmisljeno.
 * ZAPRTI SVET: prestreze samo poved, v kateri je VSAKA beseda znana (BESEDE) ali je ime v vprasanju »ali je klicala Ana«. Ena neznana beseda (drugo
 * opravilo, cena, zmoznost Line) = null: vprasanje gre po pogovoru naprej in noben del se tiho ne izgubi.
 */
import { kliciZaPrikaz, type StikImenik } from "./imenik.ts";
import type { CallSession } from "./types.ts";
import { vLjubljani } from "./ui-videz.ts";

type Obdobje = { od: number; do: number; sl: string; en: string };
export type VprasanjeOKlicih = { obdobje: Obdobje | null; ime: string | null; zadnji: boolean; stevilo: boolean; zavrnjeni: boolean };

const NAJVEC_VRSTIC = 10;
const DAN_MS = 86_400_000;
const brezStresic = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Vse besede, ki smejo stati v vprasanju o klicih. Nova beseda gre sem samo, ce ne more pomeniti drugega opravila ali vprasanja o Lini. */
const BESEDE: ReadonlySet<string> = new Set(`
lina hej ej no torej prosim mi me mene meni nam nas moj moja moje moji mojo povej poves poglej pogledas pokazi nastej izpisi dej ves zanima lahko
kdo kdor kaj kateri katera katere katerih kdaj koliko kaksen kaksna kaksni kaksne kaksnih kak ali a je so sem smo si bil bila bili bile bilo imam imamo imel imela imeli ni niso nisem
klical klicala klicali klicalo poklical poklicala poklicali poklicalo telefoniral telefonirala klic klica klici klice klicev klicatelj klicatelja klicatelji klicateljev klicateljica
zamudil zamudila zamujen zamujene zamujeni zamujenih zgresil zgresila zgresen zgresena zgresene zgreseni zgresenih prisel prisla prisli prislo neodgovorjen neodgovorjene neodgovorjeni neodgovorjenih dvignil dvignila zavrnjen zavrnjeni zavrnjene zavrnjenih blokiran blokirani blokirane blokiranih
seznam ljudi nekdo kdorkoli telefon telefonu hotel hotela hoteli zelel zelela zeleli rekel rekla rekli povedal povedala povedali potreboval potrebovala sporocil sporocila
in pa ter ki ko da se ze tudi tisti tista tiste ta te to tega vsi vse vseh od v na ob za do med odsotnosti odsotnostjo doma
danes danasnji danasnja danasnje danasnjih danasnjega vceraj vcerajsnji vcerajsnja vcerajsnje vcerajsnjih vcerajsnjega predvcerajsnjim predvcerajsnji sinoci davi zjutraj jutro dopoldne popoldne zvecer ponoci
teden tedna tednu mesec meseca mesecu vikend vikendu vikendom dan dnevu dni dneh zdaj doslej zadnji zadnja zadnje zadnjih zadnjega zadnjem zadnjic nazadnje prejsnji prejsnja prejsnje prejsnjega prejsnjem prejsnjih prejsni pretekli preteklega preteklem minuli minulega
ponedeljek ponedeljka torek torka sredo srede cetrtek cetrtka petek petka soboto sobote nedeljo nedelje
who what which when how many did has have had was were is there any anyone anybody someone somebody been call calls called calling caller callers rang rung ring phoned phone missed miss rejected blocked
us my i the an get got want wanted say said need needed list show tell please and can could you days day yesterday today this last week month weekend morning afternoon evening night on from before recent latest received receive
monday tuesday wednesday thursday friday saturday sunday
`.trim().split(/\s+/));

const DNEVI: ReadonlyArray<readonly [RegExp, number, string, string]> = [
  [/\bnedelj[oe]\b|\bsunday\b/, 0, "v nedeljo", "on Sunday"], [/\bponedelje?k[a]?\b|\bmonday\b/, 1, "v ponedeljek", "on Monday"],
  [/\btor(?:ek|ka)\b|\btuesday\b/, 2, "v torek", "on Tuesday"], [/\bsred[oe]\b|\bwednesday\b/, 3, "v sredo", "on Wednesday"],
  [/\bcetrt(?:ek|ka)\b|\bthursday\b/, 4, "v četrtek", "on Thursday"], [/\bpet(?:ek|ka)\b|\bfriday\b/, 5, "v petek", "on Friday"],
  [/\bsobot[oe]\b|\bsaturday\b/, 6, "v soboto", "on Saturday"],
];
const STEVILA: Readonly<Record<string, number>> = { dva: 2, dve: 2, tri: 3, stiri: 4, pet: 5, sest: 6, sedem: 7, osem: 8, devet: 9, deset: 10, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const DATUM = /\b(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}))?/;
const ZADNJIH_DNI = new RegExp(`\\b(zadnj\\w*|last)\\s+(\\d{1,2}|${Object.keys(STEVILA).join("|")})\\s+(dni|dneh|days)\\b`);

/** Dan v ljubljanski uri kot zaporedna stevilka (primerjava dni ne sme biti odvisna od poletnega casa). */
const danSt = (d: Date): number => { const l = vLjubljani(d); return Math.round(Date.UTC(l.getFullYear(), l.getMonth(), l.getDate()) / DAN_MS); };

/** undefined = zapisan datum ali stevilo dni ne obstaja (»32. 1.«): vprasanja ne prestrezi. */
function obdobje(b: string, zdaj: Date): Obdobje | null | undefined {
  const danes = danSt(zdaj);
  const l = vLjubljani(zdaj);
  const danVTednu = (l.getDay() + 6) % 7; // ponedeljek = 0
  const mesec = (odmik: number) => Math.round(Date.UTC(l.getFullYear(), l.getMonth() + odmik, 1) / DAN_MS);
  const datum = DATUM.exec(b);
  if (datum) {
    const leto = Number(datum[3] ?? l.getFullYear());
    const cas = Date.UTC(leto, Number(datum[2]) - 1, Number(datum[1]));
    if (new Date(cas).getUTCDate() !== Number(datum[1]) || new Date(cas).getUTCMonth() !== Number(datum[2]) - 1) return undefined;
    // brez leta: najblizji pretekli
    const dan = Math.round((cas / DAN_MS > danes && !datum[3] ? Date.UTC(leto - 1, Number(datum[2]) - 1, Number(datum[1])) : cas) / DAN_MS);
    return { od: dan, do: dan, sl: `${datum[1]}. ${datum[2]}.`, en: `on ${datum[1]}/${datum[2]}` };
  }
  const dni = ZADNJIH_DNI.exec(b);
  if (dni) {
    const n = STEVILA[dni[2]!] ?? Number(dni[2]);
    return n > 0 ? { od: danes - n + 1, do: danes, sl: `zadnjih ${n} dni`, en: `in the last ${n} days` } : undefined;
  }
  if (/\bpredvceraj\w*|\bday before yesterday\b/.test(b)) return { od: danes - 2, do: danes - 2, sl: "predvčerajšnjim", en: "the day before yesterday" };
  if (/\bvceraj\w*|\bsinoci\b|\byesterday\b|\blast night\b/.test(b)) return { od: danes - 1, do: danes - 1, sl: "včeraj", en: "yesterday" };
  if (/\b(?:danes|danasnj\w*|davi|today|this (?:morning|afternoon|evening))\b|\b(?:to|ta) jutro\b/.test(b)) return { od: danes, do: danes, sl: "danes", en: "today" };
  if (/\b(?:ta|tega|tem)\s+ted(?:en|na|nu)\b|\bthis week\b/.test(b)) return { od: danes - danVTednu, do: danes, sl: "ta teden", en: "this week" };
  if (/\b(?:prejsnj?\w*|pretekl\w*|minul\w*)\s+ted(?:en|na|nu)\b|\blast week\b/.test(b)) return { od: danes - danVTednu - 7, do: danes - danVTednu - 1, sl: "prejšnji teden", en: "last week" };
  if (/\bzadnj\w*\s+ted(?:en|na|nu)\b/.test(b)) return { od: danes - 6, do: danes, sl: "zadnjih 7 dni", en: "in the last 7 days" };
  if (/\b(?:ta|tega|tem)\s+mesec\w*\b|\bthis month\b/.test(b)) return { od: mesec(0), do: danes, sl: "ta mesec", en: "this month" };
  if (/\b(?:prejsnj?\w*|pretekl\w*|minul\w*)\s+mesec\w*\b|\blast month\b/.test(b)) return { od: mesec(-1), do: mesec(0) - 1, sl: "prejšnji mesec", en: "last month" };
  if (/\bzadnj\w*\s+mesec\w*\b/.test(b)) return { od: danes - 29, do: danes, sl: "zadnjih 30 dni", en: "in the last 30 days" };
  if (/\bvikend\w*\b|\bweekend\b/.test(b)) {
    const sobota = danes - ((danVTednu + 2) % 7); // zadnja sobota (danes, ce je sobota)
    return { od: sobota, do: Math.min(sobota + 1, danes), sl: "za vikend", en: "at the weekend" };
  }
  for (const [vzorec, dan, sl, en] of DNEVI)
    if (vzorec.test(b)) { const nazaj = ((l.getDay() - dan + 7) % 7) || 7; return { od: danes - nazaj, do: danes - nazaj, sl, en }; }
  return null;
}

const KLICAL = String.raw`(?:po)?klical[aio]?`;
const JEDRO: readonly RegExp[] = [
  new RegExp(String.raw`\bkdo\b.*\b(?:${KLICAL}|telefoniral)\b|\b${KLICAL}\b.*\bkdo\b|\b(?:so|koliko)\b.*\b${KLICAL}\b`),
  // seznam: beseda za seznam in mnozina (»koliko je klic« je cena, »imam klic« pripoved)
  /\b(?:pokazi|nastej|izpisi|kateri|katere|katerih|koliko|kaksn\w+|seznam|danasnj\w*|vcerajsnj\w*|zadnj\w*|moji|moje|imam|imamo|imel\w*|bil[aio]?|zamujen\w*|zgresen\w*|neodgovorjen\w*|zavrnjen\w*|blokiran\w*)\b.*\bklic(?:i|e|ev)\b|^klici\b|\bklicev\b.*\b(?:bilo|imel\w*)\b/,
  /\b(?:zadnj\w*|kak|zamujen|zgresen|kateri)\b.*\bklic\b|\b(?:zamudil|zgresil)[ao]?\b.*\bklic(?:a|e|ev)?\b/,
  /\b(?:hotel|zelel|rekel|rekl|povedal|potreboval|sporocil)[aio]?\b.*\b(?:klicatelj\w*|ki\b.*\bklical[ao]?)\b|\bklicatelj\w*\b.*\b(?:hotel|zelel|rekel|rekl|povedal|potreboval|sporocil)[aio]?\b/,
  /\bwho\b.*\b(?:called|rang|phoned|been calling)\b|\b(?:did|has|have)\b.*\b(?:any|some)(?:one|body)\b.*\b(?:call|called|ring|rung|phone|phoned)\b/,
  /\b(?:show|list|which|how many|any|my|recent|latest|missed|rejected|blocked|last|yesterday|today)\b.*\bcalls?\b|\b(?:was there|miss)\b.*\bcalls?\b|\bwhat did\b.*\bcaller\b|\blast caller\b/,
];
const NAGOVOR = "(?:(?:lina|hej|ej|prosim|povej|poves|poglej|ali|a|ves|mi|me|nam|nas|lahko|kdaj|please|when|can|could|you|tell)\\s+)*";
const IME_SL = new RegExp(`^${NAGOVOR}je\\s+(.+)$`);
const IME_EN = new RegExp(`^${NAGOVOR}did\\s+(.+?)\\s+(?:call|ring|phone)\\b(.*)$`);

/** »ali je danes klicala Ana Zgled«: kar po odstranitvi znanih besed ostane skupaj, je ime (najvec dve besedi, tri samo z veliko zacetnico). */
function imeVVprasanju(b: string, izvirno: string): string | null {
  const sl = new RegExp(`\\b${KLICAL}\\b`).test(b) ? IME_SL.exec(b) : null;
  const en = sl ? null : IME_EN.exec(b);
  if (!sl && !en) return null;
  const neznane = (del: string) => del.split(/[^\p{L}\p{N}'-]+/u).filter((x) => x && !BESEDE.has(x));
  const ime = sl ? neznane(sl[1]!) : neznane(en![1]!);
  if (!ime.length || ime.length > 3 || ime.some((x) => x.length < 2 || /\d/.test(x)) || (en && neznane(en[2]!).length)) return null;
  if (/\bkdo\b/.test(b) || !b.includes(ime.join(" ")) || (en && en[1]!.trim() !== ime.join(" "))) return null;
  const besede = [...izvirno.matchAll(/[\p{L}\p{M}'-]+/gu)];
  const i = besede.findIndex((_, k) => ime.every((x, n) => besede[k + n] !== undefined && brezStresic(besede[k + n]![0]) === x));
  if (i < 0) return null;
  const kot = besede.slice(i, i + ime.length).map((x) => x[0]);
  // ime je v eni potezi (»klicala Ana. Napiši« ni ime); brez velikih zacetnic je druga beseda lahko ukaz (»klicala ana odgovori«)
  const zadnja = besede[i + ime.length - 1]!;
  if (!/^[\p{L}\p{M}'\s-]+$/u.test(izvirno.slice(besede[i]!.index, zadnja.index + zadnja[0].length))) return null;
  const velike = kot.every((x) => /^\p{Lu}/u.test(x));
  return !velike && (ime.length === 3 || (ime.length === 2 && /(?:[ij]|[ij]te)$/.test(ime[1]!))) ? null : kot.join(" ");
}

export function razberiVprasanjeOKlicih(besedilo: string, zdaj: Date): VprasanjeOKlicih | null {
  if (besedilo.length > 160) return null;
  // »kliči«, »kličem«, »pokliče«: sedanjik ali ukaz, nikoli vprasanje o preteklih klicih
  if (/klič/iu.test(besedilo.normalize("NFC"))) return null;
  const b = brezStresic(besedilo).replace(/\s+/g, " ").trim();
  const kdaj = obdobje(b, zdaj);
  // »sem klical« je lastnikov klic, »call the last caller« ukaz
  if (!b || kdaj === undefined || /\b(?:sem|smo|si)\s+(?:\S+\s+)?(?:po)?klical|^(?:(?:please|can|could|you|lina)\W+)*(?:call|phone|ring)\b/.test(b)) return null;
  const brezCasa = b.replace(DATUM, " ").replace(ZADNJIH_DNI, " danes ").replace(/[?!.,:;»«"„“”()…-]+/g, " ").replace(/\s+/g, " ").trim();
  const besede = brezCasa.split(" ").filter(Boolean);
  // »koliko klicev lahko imam na dan« je vprasanje o zmogljivosti, »what did I say to the caller« o lastnikovih besedah
  if (/\b(?:koliko|how many)\b.*\b(?:lahko|can|could|na (?:dan|teden|mesec)|v (?:mesecu|tednu)|a (?:day|week|month))\b|\bwhat did i\b/.test(brezCasa)) return null;
  const skupno = { obdobje: kdaj, stevilo: /\bkoliko\b|\bhow many\b/.test(b), zavrnjeni: /\b(?:zavrnjen|blokiran)|\b(?:rejected|blocked)\b/.test(b) };
  const zadnji = /\bzadnj(?:i|a|ega)\s+(?:klic(?:a|atelj\w*)?\b|(?:me\s+|je\s+)*(?:po)?klical)|\b(?:nazadnje|zadnjic)\b|\bklical\w*\s+zadnj\w+$|\bkdo je bil zadnji\b|\blast call(?:er)?\b/.test(brezCasa);
  if (besede.every((x) => BESEDE.has(x))) return JEDRO.some((r) => r.test(brezCasa)) ? { ...skupno, ime: null, zadnji } : null;
  const ime = imeVVprasanju(brezCasa, besedilo);
  return ime ? { ...skupno, ime, zadnji } : null;
}

const dve = (n: number) => String(n).padStart(2, "0");
/** Ime in besede klicatelja so tuje besedilo: ena vrstica brez oznak, da ne ponaredijo vrstice seznama ali ukaza. */
const cisto = (s: string, najvec: number) => { const c = s.replace(/\[\[|\]\]|[`*_#<>|]/g, "").replace(/\s+/g, " ").trim(); return c.length > najvec ? `${c.slice(0, najvec - 1)}…` : c; };
const delci = (s: string) => brezStresic(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Besedilo odgovora: samo zapisani klici; cas je ljubljanski zacetek klica. Klic s pokvarjenim casom se izpusti. */
export function sestaviOdgovorOKlicih(v: VprasanjeOKlicih, klici: readonly CallSession[], imenik: readonly StikImenik[], zdaj: Date, en: boolean): string {
  const zacetek = (c: CallSession) => Date.parse(c.startedAt || c.updatedAt);
  const vsi = klici.filter((c) => !c.vaja && Number.isFinite(zacetek(c))).sort((a, b) => zacetek(b) - zacetek(a));
  const o = v.obdobje;
  const vObdobju = (c: CallSession): boolean => {
    if (!o) return true;
    // groba meja najprej (pretvorba v ljubljansko uro je draga); klic, ki se je zacel prej in se tece, sodi v danes
    const d = zacetek(c) / DAN_MS;
    if (d < o.od - 2 || d > o.do + 2) return false;
    const dan = danSt(new Date(zacetek(c)));
    return (dan >= o.od || (c.status !== "zakljucen" && !c.zavrnjen && danSt(zdaj) >= o.od)) && dan <= o.do;
  };
  const poSid = new Map(vsi.map((c) => [c.callSid, c]));
  // zavrnjene bi seznam za zaslon izpustil; ime iz imenika potrebujejo tudi oni
  const prikaz = (kk: readonly CallSession[]) => kliciZaPrikaz(kk.map((c) => (c.zavrnjen ? { ...c, zavrnjen: undefined } : c)), imenik, Number.MAX_SAFE_INTEGER)
    .map((k) => ({ ...k, c: poSid.get(k.sid)! })).sort((a, b) => zacetek(b.c) - zacetek(a.c));
  const vrstica = (k: ReturnType<typeof prikaz>[number], zDnem: boolean) => {
    const l = vLjubljani(new Date(zacetek(k.c)));
    const cas = `${zDnem ? `${l.getDate()}. ${l.getMonth() + 1}. ` : ""}${en ? `${dve(l.getHours())}:${dve(l.getMinutes())}` : `${l.getHours()}.${dve(l.getMinutes())}`}`;
    const ime = cisto(k.ime, 60);
    const kdo = ime && k.telefon && ime !== k.telefon ? `${ime} (${k.telefon})` : ime || k.telefon || (en ? "hidden number" : "skrita številka");
    if (k.c.zavrnjen) return `${cas} ${kdo}: ${en ? `rejected (${k.c.zavrnjen === "tujina" ? "foreign number" : "blocked number"})` : `zavrnjen (${k.c.zavrnjen === "tujina" ? "tujina" : "blokirana številka"})`}`;
    return `${cas} ${kdo}: ${k.zakljucen ? "" : en ? "call in progress, " : "klic še teče, "}${cisto(k.kaj, 160) || (en ? "no message" : "brez sporočila")}`;
  };
  const kdaj = o ? (en ? o.en : o.sl) : "";
  const zacni = (s: string) => `${s[0]!.toUpperCase()}${s.slice(1)}`;
  const vCasu = vsi.filter(vObdobju);
  const imena = v.ime ? delci(v.ime) : [];
  const poImenu = (k: ReturnType<typeof prikaz>[number]) => {
    const d = new Set(delci([k.ime, k.c.stik?.ime, k.c.order?.customerName, k.c.povzetek?.kdo].filter(Boolean).join(" ")));
    return imena.every((x) => d.has(x));
  };
  const zadetki = v.ime ? prikaz(vCasu).filter(poImenu) : prikaz(vCasu.filter((c) => Boolean(c.zavrnjen) === v.zavrnjeni));
  const zavrnjenih = v.ime || v.zavrnjeni ? 0 : vCasu.filter((c) => c.zavrnjen).length;
  const repZavrnjenih = zavrnjenih ? (en ? `\nRejected calls (blocked or foreign): ${zavrnjenih}.` : `\nZavrnjeni klici (blokirana številka ali tujina): ${zavrnjenih}.`) : "";
  if (!zadetki.length) {
    const zadnji = vsi.find((c) => !c.zavrnjen);
    const ni = v.ime
      ? en ? `I have no recorded call from “${v.ime}”${kdaj ? ` ${kdaj}` : ""}.` : `Klica osebe »${v.ime}«${kdaj ? ` ${kdaj}` : ""} med zapisanimi klici ne najdem.`
      : v.zavrnjeni ? (en ? `There were no rejected calls${kdaj ? ` ${kdaj}` : ""}.` : `${kdaj ? zacni(kdaj) : "Do zdaj"} ni zavrnjenih klicev.`)
      : en ? `There were no recorded calls${kdaj ? ` ${kdaj}` : ""}.` : `${kdaj ? zacni(kdaj) : "Do zdaj"} ni zapisanih klicev.`;
    return ni + repZavrnjenih + (zadnji && !v.zavrnjeni ? `\n${en ? "Last recorded call" : "Zadnji zapisani klic"}: ${vrstica(prikaz([zadnji])[0]!, true)}` : "");
  }
  const izbrani = zadetki.slice(0, v.zadnji ? 1 : NAJVEC_VRSTIC);
  const kaj = v.zavrnjeni ? (en ? "Rejected calls" : "Zavrnjeni klici") : en ? "Calls" : "Klici";
  const glava = v.zadnji ? (en ? "Last call" : "Zadnji klic")
    : o ? `${kaj} ${kdaj}: ${zadetki.length}`
    : v.stevilo || v.zavrnjeni ? `${kaj}${en ? " recorded so far" : ", zapisani do zdaj"}: ${zadetki.length}`
    : en ? "Latest calls" : "Zadnji klici";
  const zDnem = !o || o.od !== o.do;
  const vec = !v.zadnji && zadetki.length > izbrani.length && (o || v.stevilo || v.zavrnjeni) ? (en ? `\nAnd ${zadetki.length - izbrani.length} more on the Calls page.` : `\nIn še ${zadetki.length - izbrani.length} na strani Klici.`) : "";
  return `${glava}\n${izbrani.map((k) => `- ${vrstica(k, zDnem)}`).join("\n")}${vec}${v.zadnji ? "" : repZavrnjenih}`;
}
