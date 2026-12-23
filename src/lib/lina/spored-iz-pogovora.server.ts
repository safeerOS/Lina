/**
 * Vprašanje po sporedu v pogovornem jeziku (0.2.64): »kva mam jutr«, »sem v petek dopoldne prosta?«. Vzorci iz besed so navadna sporočila (»imam kakšno obveznost, ki jo
 * lahko odložim?«) imeli za vprašanje, narečja pa niso razumeli. Koda (koledar.ts) zato sama odgovori le na nedvoumno vprašanje (»kaj imam v petek«); za drugo LOČENO
 * vprašanje modelu, v katerem je samo lastnikovo sporočilo, pove, ali sprašuje po sporedu in za kateri dan. Dogodke vedno prebere koda, model koledarja ne vidi.
 */
import { fold } from "./guards.ts";
import { povedaniDnevi } from "./koledar.ts";
import { vprasajZOrodjem } from "./presoja-narocila.server.ts";
import type { DefinicijaOrodja } from "./providers.ts";

export const IME_SPOREDA = "vprasanje_o_sporedu";

export const ORODJE_SPOREDA: DefinicijaOrodja = {
  ime: IME_SPOREDA,
  opis: "Vrne, ali lastnik sprašuje po svojem sporedu in za katere dneve.",
  parametri: {
    type: "object",
    properties: {
      drugo: { type: "boolean", description: "true, če hoče karkoli drugega kot slišati, kaj ima v svojem koledarju, ali samo pripoveduje" },
      spored: { type: "boolean", description: "true, če sprašuje samo, kaj ima v svojem koledarju" },
      od: { type: "string", description: "samo ob spored = true: prvi dan, LLLL-MM-DD" },
      do: { type: "string", description: "samo ob spored = true: zadnji dan, LLLL-MM-DD (en dan: enako kot od)" },
    },
    required: ["drugo", "spored"],
    additionalProperties: false,
  },
};

export const NAVODILO_SPOREDA = `Prebereš eno sporočilo, ki ga je lastnik računalnika poslal svoji pomočnici Lini. Lina ima njegov koledar (dogodki, sestanki, opomniki, zapiski). Odgovoriš na dve ločeni vprašanji.

1. drugo: ali hoče karkoli drugega kot slišati, kaj ima v svojem koledarju? true, kadar velja karkoli od tega:
- hoče nasvet, predlog ali pomoč (kaj obleči, skuhati, reči, kako se pripraviti, ali ima preveč sestankov), tudi kadar pri tem omeni svoj sestanek ali dan; ali sprašuje po hrani in stvareh (»kaj imam jutri za večerjo«);
- sprašuje po tujem ali splošnem urniku (trgovina, vlak, šola, televizija, prazniki), po vremenu, novicah ali po tem, kako deluje program ali koledar;
- hoče koledar spremeniti ali kaj narediti (vpiši, prestavi, izbriši, opomni, pošlji);
- samo pripoveduje, se pritožuje ali razmišlja.
2. spored: ali sprašuje, kaj ima sam v koledarju za neki dan ali obdobje? true tudi, kadar vpraša, ali je takrat prost ali zaseden, koliko sestankov ima, kdaj je prvi, ali kadar prosi, naj mu Lina koledar prebere ali povzame; razlog, zakaj ga to zanima, ni »drugo«.

Ob spored = true povej še od in do: dneva, po katerih sprašuje, izračunana iz današnjega datuma. Teden se začne v ponedeljek in konča v nedeljo; vikend sta sobota in nedelja. Če dneva ni povedal, je danes.
Tipkarske napake in narečje niso ovira. Odgovori samo s klicem orodja ${IME_SPOREDA}.`;

const CAS = /(?<![a-z])(?:da?n[ea]?s|dons|nocoj|drevi|jutr[a-z]*|pojutr[a-z]*|zjutr[a-z]*|dopold[a-z]*|popold[a-z]*|zvec[a-z]*|vecer[a-z]*|(?:nedel|poned|pond|sobot|cet?rt)[a-z]*|tor(?:ek|k[a-z]*)|sred[aeo]|pet(?:e?k|k[a-z]+)|vikend[a-z]*|ted(?:en|n[a-z]*)|mesec[a-z]*|\d{1,2}(?:\. ?(?:\d{1,2}\.|[a-z]{3,}|in )|st|nd|rd|th)|silvest[a-z]*|bozic[a-z]*|novo leto|new years?|christmas|to(?:day|night|nite|mor+ow)|(?:mon|tues|wednes|thurs|fri|satur|sun)day|week[a-z]*|month|morning|evening|afternoon|(?:january|february|march|april|may|june|july|august|september|october|november|december))(?![a-z])/;
const KOLEDAR = /(?<![a-z])(?:koledar|spored|urnik|raz?pored|rokovnik|obve?z|sestan|sestn|termin|dogod|opomnik|zaseden|natrpan|vpisan|zmenjen|plan(?:u|ned)?(?![a-z])|na vrsti|programu|calendar|schedul|agenda|meeting|app?oint?me?n?t|event|plate|busy|diary|got on|on tomorrow|on today|(?:tomorrow|week|day) look)[a-z]*/;
const LASTEN = /(?<![a-z])(?:i?mam|i?mamo|se?m|me|mi|men[ei]?|moj[a-z]*|nas[a-z]*|my|i|i'm|i've|me|we|our)(?![a-z])/;
const SPRASUJE = /\?|(?<![a-z])(?:kaj|kej|kva|kaks[a-z]*|kater[a-z]*|ker(?:[aei]|ih|im)|kol?i?ko?|kdaj|when|kako|how|kk|kok|ali|a(?= (?:i?mam|je|se?m|bo|me)\b)|po(?:ve|vz|roc)[a-z]*|sporoc[a-z]*|poka[a-z]*|pre[bg][a-z]*|pogle[a-z]*|nast?ej[a-z]*|koledar|what[a-z']*|wats?|which|any[a-z]*|list of)(?![a-z])|^(?:moj|my) |(?:^|[,.!:;] ?)(?:am|are|do|does|have|is|show|run|read|quick|list|tell|give|schedule|agenda|calendar|spored|urnik)(?![a-z])/;
/** Kot 0.2.63: velja samo, kadar presoje ni (model ne odgovori), da vprašanje brez modela ne ostane brez odgovora. */
const PREJ = /\b(?:kaj imam|kaj me caka|kaj je na sporedu|kaj je v koledarju|moj dan|pregled dneva|moj urnik|moji opomniki|kaj mi je)\b/;

/** Ali je vredno vprašati presojo: vprašanje, ki pove čas ali koledar in lastnika. */
export function omenjaSpored(besedilo: string): boolean {
  const f = fold(besedilo).replace(/[’`]/g, "'");
  return f.length <= 200 && (PREJ.test(f) || (SPRASUJE.test(f) && (KOLEDAR.test(f) ? CAS.test(f) || LASTEN.test(f) : CAS.test(f) && LASTEN.test(f))));
}

const DAN_MS = 86_400_000, DANES = /\b(?:danes|nocoj|today|tonight)\b/;
const DATUM = /\d|\bcez\b|\b(?:jan|feb|mar|apr|maj|jun|jul|avg|aug|sep|okt|oct|nov|dec)[a-z]*\b/;
/** Odgovor modela, preverjen ob lastnikovih besedah: odmiki dni od danes, "ni" = ne sprašuje po sporedu, null = uporabnega odgovora ni. */
export function preveriSpored(besedilo: string, a: Record<string, unknown> | null, zdaj: Date): readonly number[] | "ni" | null {
  if (typeof a?.spored !== "boolean" || typeof a.drugo !== "boolean" || a.spored === a.drugo) return null;
  if (!a.spored) return "ni";
  const danes = Date.UTC(zdaj.getFullYear(), zdaj.getMonth(), zdaj.getDate());
  const odmik = (x: unknown): number => (Date.parse(`${x}T00:00:00Z`) - danes) / DAN_MS;
  // »ta teden« se je lahko že začel; preteklosti koledar ne kaže
  const zadnji = odmik(a.do), prvi = Math.max(0, odmik(a.od));
  if (!(prvi <= zadnji && zadnji - prvi <= 31 && zadnji <= 366)) return null;
  const dnevi = Array.from({ length: zadnji - prvi + 1 }, (_, k) => prvi + k), povedani = povedaniDnevi(besedilo, zdaj);
  if (!povedani) return dnevi;
  // Dneva, ki ga je koda v stavku prebrala, model ne sme zamenjati. »Naslednji petek« in v sredo rečeno »v sredo« sta lahko tudi čez en teden, »v soboto, 2. januarja« pa katerakoli sobota.
  const f = fold(besedilo), naslednji = /\b(?:nasledn|prihodn|next )/.test(f), datum = DATUM.test(f);
  const mogoc = (d: number): boolean => povedani.some((p) => d === p || (d === p + 7 && (naslednji || (p === 0 && !DANES.test(f)))) || (datum && d > p && (d - p) % 7 === 0));
  return dnevi.every(mogoc) || povedani.every((d) => dnevi.includes(d)) || (mogoc(prvi) && mogoc(zadnji)) ? dnevi : null;
}

/** Odmiki dni, po katerih lastnik sprašuje; null = sporočilo ni vprašanje po sporedu in gre naprej. */
export async function sporedIzPogovora(besedilo: string, zdaj: Date, model: Parameters<typeof vprasajZOrodjem>[0], signal: AbortSignal): Promise<readonly number[] | null> {
  if (!omenjaSpored(besedilo)) return null;
  const danes = `${zdaj.toLocaleDateString("sl-SI", { weekday: "long" })}, ${zdaj.toLocaleDateString("sv-SE")}`;
  const izid = preveriSpored(besedilo, await vprasajZOrodjem(model, signal, { sistem: NAVODILO_SPOREDA, orodje: ORODJE_SPOREDA, vprasanje: `DANES JE ${danes}.\nLASTNIKOVO SPOROČILO:\n${JSON.stringify(besedilo)}` }), zdaj);
  return izid === "ni" ? null : (izid ?? (PREJ.test(fold(besedilo)) ? (povedaniDnevi(besedilo, zdaj) ?? [0]) : null));
}
