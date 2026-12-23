/**
 * Urnik iz pogovornega stavka (0.2.64). Razčlenjevalnik (ponavljanje.ts) naravnega govora pogosto ne razume: »vsako jutro ob petih, od zaj naprej« je zavrnil, »cel
 * dan sem na poti, povej mi samo glavno« pa imel za ponavljanje. Kadar bi zato Lina vprašala, stavek prebere model v LOČENEM vprašanju, v katerem je samo lastnikovo
 * sporočilo. Koda odgovor preveri; česar rutina ne zmore, in vse, kar ni jasno, ostane vprašanje.
 */
import { vUrnikRutine, type UrnikRutine } from "./openbot/routine-planner.ts";
import { dan, MESECI } from "./ponavljanje-besede.ts";
import { uraVDelu } from "./ponavljanje.ts";
import { brezStresic, casovniCleni, type ClenU } from "./ponavljanje-cas.ts";
import { vprasajZOrodjem } from "./presoja-narocila.server.ts";
import type { DefinicijaOrodja } from "./providers.ts";

export const IME_URNIKA = "razberi_urnik";
const DNEVI = ["nedelja", "ponedeljek", "torek", "sreda", "četrtek", "petek", "sobota"];

export const ORODJE_URNIKA: DefinicijaOrodja = {
  ime: IME_URNIKA,
  opis: "Vrne, ali lastnik naroča ponavljanje in po kakšnem urniku.",
  parametri: {
    type: "object",
    properties: {
      ponavljanje: { type: "boolean", description: "true samo, če lastnik naroča, naj Lina od zdaj naprej sama večkrat nekaj naredi, preveri, sporoči ali ga na kaj spomni" },
      kaj_povedano: { type: "boolean", description: "samo ob ponavljanje = true: false, če sporočilo ne pove, KAJ naj se ponavlja (»ponovi to vsak dan«, »ustvari rutino ob 7«)" },
      kdaj: { type: "string", enum: ["vsak_dan", "delovniki", "en_dan_v_tednu", "na_nekaj_minut", "drugo"], description: "samo ob ponavljanje = true; drugo = vse, česar prve štiri možnosti ne povedo natančno" },
      dan: { type: "string", enum: DNEVI, description: "samo ob en_dan_v_tednu" },
      ura: { type: "integer", minimum: 0, maximum: 23, description: "ob vsak_dan, delovniki in en_dan_v_tednu" },
      minuta: { type: "integer", minimum: 0, maximum: 59 },
      ura_povedana: { type: "boolean", description: "true, če je uro povedal lastnik; false, če si jo izbral po delu dneva" },
      minut: { type: "integer", description: "samo ob na_nekaj_minut: razmik v minutah (vsako uro = 60)" },
    },
    required: ["ponavljanje"],
    additionalProperties: false,
  },
};

export const NAVODILO_URNIKA = `Prebereš eno sporočilo, ki ga je lastnik računalnika poslal svoji pomočnici Lini, in poveš samo dvoje: ali z njim naroča PONAVLJANJE in po kakšnem urniku.

ponavljanje = true samo, kadar lastnik naroča, naj Lina od zdaj naprej sama večkrat nekaj naredi, preveri, sporoči ali ga na kaj spomni.
ponavljanje = false, kadar pripoveduje (»cel dan sem na poti«, »vedno pozabim ključe«), sprašuje, hoče nekaj enkrat ali zdaj, nekaj išče (program, članek, glasbo, knjigo), opisuje program, v katerem se kaj ponavlja, ali navaja tuje besedilo.

Ob true povej kdaj: vsak_dan, delovniki (od ponedeljka do petka), en_dan_v_tednu ali na_nekaj_minut. Izberi »drugo«, kadar je povedanih več ur ali več dni, enkrat na mesec ali leto, vsak drugi teden, ob dogodku (»ko pride pošta«), z začetkom pozneje, koncem, izjemo ali omejitvijo (»od januarja«, »do petka«, »razen ob praznikih«, »samo čez dan«), »vsak teden« brez dneva ali karkoli, česar prve možnosti ne povedo natančno.

ura: kot jo je povedal, v 24-urnem zapisu; kadar je lahko dopoldne ali popoldne (»ob treh«), izberi tisto, ki je za to opravilo običajna; ura_povedana = true. Če je povedal samo del dneva, izberi zjutraj 7, dopoldne 10, opoldne 12, popoldne 15, zvečer 20, ponoči 2, če ni povedal ničesar, pa 9; takrat je ura_povedana = false.

Odgovori samo s klicem orodja ${IME_URNIKA}.`;

const celo = (x: unknown, od: number, do_: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= od && x <= do_;

/** Beseda za »vsak«/»every«: dan ali del dneva pove vsakdanje ponavljanje, druga časovna enota (»vikend«, »drugi teden«, »prvi v mesecu«) pa tisto, česar rutina ne zmore. */
const VSAK = /(?<!\p{L})(?:[uv]sak(?:o|a|e|ega|i)?|ev(?:e)?ry|each)\s+(?:single\s+)?([\p{L}\d]+)/gu;
const DAN = /^(?:dan|dnev|jutr|vecer|popold|dopold|poldne|noc|day|morning|evening|afternoon|night|noon)/;
const ENOTA = /^(?:drug|tretj|cetrt(?:i|o|a|ega)?$|prv|zadnj|ted[en]|mesec|let[oau]$|vikend|konec|ur[aoe]$|minut|toliko|nekaj|par$|other|second|third|first|last|week(?!day)|month|year|hour|minute|few|couple|\d)/;
const VSAKDAN = /(?<!\p{L})(?:dnevno|vsakodnevn\p{L}*|vsakdan|dan za dnem|daily|nightly|(?:a|per) day)(?!\p{L})/u;
const DELOVNI = /(?<!\p{L})(?:delov\p{L}* (?:dan|dn[ei]\p{L}*)|del[oa]vnik\p{L}*|med tednom|(?:od )?pon\p{L}* do pet\p{L}*|(?:week|work)days?|(?:working|business) days?|monday (?:to|through|till) friday)(?!\p{L})/u;
/** »od zdaj naprej« in »from now on« nista omejitev. */
const OD_ZDAJ = /(?<!\p{L})(?:od (?:zdaj|zdej|zaj|sedaj|danes|jutri|jutr) (?:naprej|dalje)|odslej|from (?:now|today|tomorrow) on(?:wards?)?|starting (?:now|today|tomorrow)|dokler ne (?:preklic|rece)\p{L}*|until further notice)(?!\p{L})/gu;
/** Pogovorne oblike časovnih besed, ki jih razčlenjevalnik ne pozna. */
const NARECJE: ReadonlyArray<readonly [RegExp, string]> = [[/(?<!\p{L})zjutri(?!\p{L})/giu, "zjutraj"], [/(?<!\p{L})zve[cč]ar(?!\p{L})/giu, "zvečer"], [/(?<!\p{L})[uv]saki?(?= dan)/giu, "vsak"], [/(?<!\p{L})ponedelk(?!\p{L})/giu, "ponedeljek"], [/(?<!\p{L})(?:od zaj|od zdej)(?!\p{L})/giu, "od zdaj"], [/(?<!\p{L})p[ou]pudne(?!\p{L})/giu, "popoldne"]];
/** Česar rutina ne zmore: izjema, začetek pozneje, konec, trajanje, večkrat na dan, enkrat na mesec, ob dogodku. */
const OMEJENO = new RegExp(String.raw`(?<!\p{L})(?:${[
  "razen|except|but not|unless|praznik\\p{L}*|holidays?",
  "od \\p{L}+ (?:naprej|dalje)|do (?:konca|nov\\p{L}*|petka|nedelje|\\d+\\.|\\p{L}*(?:ja|ra|ca|la|sta))|dokler|until|till|starting|since",
  "(?<!(?:zadnj\\p{L}*|prihodnj\\p{L}*|naslednj\\p{L}*|last|past|next) )(?:en|dva|dve|tri|stiri|pet|sest|deset|\\d+|two|three|four|five|six|ten) (?:dni|dneva|ted\\p{L}*|mesec\\p{L}*|let[ia]?|days|weeks|months|years)",
  "(?:prihodnj|naslednj)\\p{L}* (?:teden|mesec)|next (?:week|month)",
  "ko (?:pride|prispe|dobim|bo|me|se)|kadar(?:koli)?|vsakic|whenever|every time",
  "(?:dva|tri|stiri|pet|\\d+)[ -]?krat|\\d ?x|enkrat na|twice|times? (?:a|per)|once (?:a|per) (?:week|month|year)|(?:v|na) mesec\\p{L}*|(?:a|per|of the|of every) month",
  "ob \\p{L}+ (?:manj|minus)|(?:ob|at) \\d(?:\\d\\d|e\\d)[\\de]*|(?:ob|at) 12 (?:zvec|ponoc|at night)\\p{L}*",
].join("|")})(?!\p{L})`, "u");
/** Več ur: »ob 7 in ob 19«, »at 8 and 20«, »7 am and 7 pm«. */
const VEC_UR = /(?<!\p{L})(?:ob|at)\s+[\p{L}\d.:]+(?:\s*[ap]\.?m\.?)?\s*(?:,|(?:in|ter|pa|and|ali|or)(?!\p{L})|&)\s*(?:(?:ob|at)\s+\p{L}+(?:ih|h)(?!\p{L})|(?:(?:ob|at)\s+)?\d{1,2}(?:[.:]\d{2})?(?!\p{L}|\s*(?:min|evr|eur|kos|%)))/u;
const DELI_DNEVA = [/(?<!\p{L})(?:zjutr\p{L}*|jutr[oa]|morning|\d ?am)(?!\p{L})/u, /(?<!\p{L})(?:popoldne\p{L}*|popoldan|afternoon)(?!\p{L})/u, /(?<!\p{L})(?:zvec\p{L}*|vecer\p{L}*|evening|tonight)(?!\p{L})/u];
/** Po delu dneva ali brez njega (navodilo modelu); druge ure, ki je lastnik ni povedal, si model ne sme izbrati. */
const PRIVZETE: ReadonlySet<number> = new Set([7, 9, 10, 12, 15, 20]);
const PONOCI = /(?<!\p{L})(?:v?noc|ponoci|night)/u, POPOLDNE = /(?<!\p{L})(?:pop[ou]|zvec|vecer|afternoon|evening)/u;
const dneviV = (t: string): Set<number> => new Set((t.match(/\p{L}+/gu) ?? []).flatMap((w) => dan(w)?.dan ?? []));

/**
 * Ali stavek res pove urnik, ki ga je vrnil model: vsak del urnika mora imeti pričo v lastnikovih besedah, česar rutina ne zmore (več dni, več ur, izjema, konec, vsak
 * drugi teden, ob dogodku), pa ne sme biti izpuščeno. Kar tu nima priče, ostane vprašanje.
 */
function imaPrico(t: string, kdaj: string, danVTednu: number | undefined, uraPovedana: boolean): boolean {
  const za = [...t.matchAll(VSAK)].map((m) => m[1]!), besede = t.match(/\p{L}+/gu) ?? [], dni = dneviV(t);
  if (OMEJENO.test(t) || VEC_UR.test(t) || za.some((w) => ENOTA.test(w)) || besede.some((w) => MESECI.has(w)) || DELI_DNEVA.filter((r) => r.test(t)).length > 1) return false;
  // »ko vsak večer pridem domov«: brez ure pove dogodek, ne čas
  if (!uraPovedana && besede.some((w) => w === "ko" || w === "when")) return false;
  if (kdaj === "delovniki") return DELOVNI.test(t);
  if (kdaj === "vsak_dan") return !dni.size && !DELOVNI.test(t) && (za.some((w) => DAN.test(w)) || VSAKDAN.test(t));
  return dni.size === 1 && dni.has(danVTednu!) && !DELOVNI.test(t) && !za.some((w) => /^(?:dan|day)$/.test(w));
}

/** Ponavljanje v času brez »vsak«: »tedensko«, »trikrat na teden«, »prvega v mesecu«, »ob petkih«. */
const V_CASU = /(?<!\p{L})(?:(?:dnevn|tedensk|mesecn|weekly|monthly|hourly)\p{L}*|(?:na|v|per) (?:dan|teden|mesec\p{L}*|day|week|month)|(?:once|twice|times) an? (?:day|week|month)|vsak\p{L}* (?:poln\p{L}* )?ur[oie]|(?:ponedeljk|tork|sred|cetrtk|petk|sobot|nedelj|vikend)ih|(?:mon|tues|wednes|thurs|fri|satur|sun)days)(?!\p{L})/u;
/** »preverjaj pošto kar naprej«: del povedi se začne z nedovršnim ukazom, stalnost je v istem delu; »spremljaj mi tlak, redno ga merim« ni. */
const STALNO = /(?:^|[,;:.!?\n])\s{0,3}(?:prosim )?(?:preverjaj|spremljaj|nadzoruj|opazuj)(?:te)?\s(?:[^,;:.!?\n]{0,80}\s)?(?:kar naprej|redno|stalno|nenehno|periodi\p{L}*)(?!\p{L})/u;
/** Ali stavek sam pove ponavljanje v času. »Od zdaj naprej« ali »ob vsakem mestu« ga ne: brez odgovora modela to ni jasno naročilo rutine. */
export function poveUrnik(besedilo: string): boolean {
  const t = brezStresic(NARECJE.reduce((b, [r, v]) => b.replace(r, v), besedilo));
  return V_CASU.test(t) || STALNO.test(t) || VSAKDAN.test(t) || DELOVNI.test(t) || [...t.matchAll(VSAK)].some((m) => DAN.test(m[1]!) || ENOTA.test(m[1]!) || dan(m[1]!));
}

/** Odgovor modela, preverjen ob lastnikovem stavku: "ni" = ponavljanja ne naroča, null = urnika ni mogoče zanesljivo povedati (Lina vpraša). */
export function preveriUrnik(sporocilo: string, a: Record<string, unknown> | null): { urnik: UrnikRutine; uraPovedana: boolean } | "ni" | null {
  if (a?.ponavljanje === false) return "ni";
  if (a?.ponavljanje !== true || a.kaj_povedano === false) return null;
  const besedilo = NARECJE.reduce((b, [r, v]) => b.replace(r, v), sporocilo), t = brezStresic(besedilo).replace(OD_ZDAJ, " ");
  // ure, ki jih je v stavku prebrala koda: model jih ne sme spremeniti ali izpustiti
  const { cl } = casovniCleni(besedilo), ure = cl.filter((c): c is ClenU => c.v === "U");
  if (a.kdaj === "na_nekaj_minut") {
    // »vsako uro od 8h do 16h«, »vsako uro zvečer«: omejitve na del dneva rutina ne zmore
    const razmik = cl.flatMap((c) => (c.v === "P" ? [c.p.kaj === "interval" ? c.p.minut : -1] : []));
    const u = !OMEJENO.test(t) && cl.every((c) => c.v === "P" || c.v === "b" || c.v === "loc") && razmik.length && razmik.every((m) => m === a.minut) ? vUrnikRutine({ vrsta: "interval", minut: a.minut as number }) : "nejasno";
    return u === "nejasno" ? null : { urnik: u, uraPovedana: true };
  }
  // omejitev, ki jo je prebral že razčlenjevalnik (»dva tedna«, »po kosilu«, »razen«); »ta teden« pove, o čem naj govori, ne kdaj
  if (cl.some((c) => c.v === "N" && c.trajno !== false)) return null;
  const kdaj = String(a.kdaj), minuta = a.minuta ?? 0, danVTednu = kdaj === "en_dan_v_tednu" ? DNEVI.indexOf(String(a.dan)) : undefined;
  if (!["vsak_dan", "delovniki", "en_dan_v_tednu"].includes(kdaj) || danVTednu === -1 || !celo(a.ura, 0, 23) || !celo(minuta, 0, 59) || !imaPrico(t, kdaj, danVTednu, ure.length > 0)) return null;
  const ura = a.ura;
  // Uro prevede isto pravilo kot v razčlenjevalniku (»ob 4 popoldne«, »every evening at eight«); samo »ob treh« brez dela dneva je lahko 3.00 ali 15.00. Del dneva, ki ni ob
  // uri (»popoldne, recimo ob 4«, »ob 8 povej, kakšno bo popoldne«), uro lahko spremeni ali pa ne: ostane vprašanje. Brez povedane ure velja samo tista iz navodila.
  const deli = new Set(cl.flatMap((c) => (c.v === "U" && c.del ? [c.del] : c.v === "P" && c.p.kaj === "del" ? [c.p.del] : []))), [del] = deli;
  const drugje = !del && POPOLDNE.test(t);
  const ista = (u: ClenU): boolean => u.minuta === minuta && u.jasna && (del ? uraVDelu(u.ura, del) === ura : u.dvoumna ? u.ura % 12 === ura % 12 && (ura >= 12 || !drugje) : u.ura === ura && (ura >= 12 || !drugje));
  if (deli.size > 1) return null;
  if (ure.length ? !ure.every(ista) : a.ura_povedana === true || minuta !== 0 || !(PRIVZETE.has(ura) || (ura === 2 && PONOCI.test(t)))) return null;
  const u = vUrnikRutine({ vrsta: "dnevno", ura, minuta, privzeta: false, samoDelovniki: kdaj === "delovniki", ...(danVTednu === undefined ? {} : { danVTednu }) });
  return u === "nejasno" ? null : { urnik: u, uraPovedana: ure.length > 0 };
}

/** null tudi, kadar model ne odgovori uporabno (napaka, rok, zasebni način). */
export const urnikIzPogovora = async (besedilo: string, model: Parameters<typeof vprasajZOrodjem>[0], signal: AbortSignal): Promise<ReturnType<typeof preveriUrnik>> =>
  preveriUrnik(besedilo, await vprasajZOrodjem(model, signal, { sistem: NAVODILO_URNIKA, orodje: ORODJE_URNIKA, vprasanje: `LASTNIKOVO SPOROČILO:\n${JSON.stringify(besedilo)}` }));
