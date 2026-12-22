/**
 * Lina nikoli ne javi »koncano« za dejanje, ki ga ni izvedla (0.2.64, merilo 20 nalog). Naloga brez strojnih meril se je koncala z odgovorom
 * modela, tudi ce narocilo hoce dejanje (»poslji Ani …«), orodja z ucinkom pa ni uspelo nobeno. Koda zato iz lastnikovega narocila prebere,
 * kaj mora ostati za njim, in to primerja z dejanji naloge. Seznama glagolov sta zaprta: cesar ne poznata, ni ne dejanje ne besedilo, ampak
 * nejasno in dobi resnicno opombo namesto trditve.
 */
import { fold } from "./guards.ts";

/** zunanje: poslano, objavljeno, narocen klic; lokalno: sprememba ali nastavitev na racunalniku; besedilo: dovolj je odgovor. Nic od tega = nejasno. */
export type NamenCilja = { zunanje: boolean; lokalno: boolean; besedilo: boolean };
export type UcinkiNaloge = { zunanji: boolean; lokalni: boolean };

// velelnik in 2. oseba (»poslji«, »posljite«, »lahko posljes«); 1. in 3. oseba (»kako posljem«, »se odpre«) nista narocilo
const ZUNANJE = /\b(?:(?:od)?poslj(?:i|ite|es|ete)|posl|sporoc(?:i|ite|is)|obvest(?:i|ite|is)|(?:po)?klic(?:i|ite|es)|objav(?:i|ite|is)|(?:pre)?naroc(?:i|ite|is)|kup(?:i|ite|is)|plac(?:aj|ajte|as)|nakaz(?:i|ite|es)|prijav(?:i|ite|is)|odjav(?:i|ite|is)|registrir(?:aj|ajte|as)|rezervir(?:aj|ajte|as)|prenaroc(?:i|ite|is)|odpovej(?:te)?)\b/;
const LOKALNO = /\b(?:nastav(?:i|ite|is)|(?:v|iz)klop(?:i|ite|is)|prizg(?:i|ite|es)|ugasn(?:i|ite|es)|(?:za|od)klen(?:i|ite|es)|(?:iz|z|po)?bris(?:i|ite|es)|odstran(?:i|ite|is)|po(?:cist|sprav)(?:i|ite|is)|premakn(?:i|ite|es)|prestav(?:i|ite|is)|preimenuj(?:te|es)?|kopir(?:aj|ajte|as)|(?:na|od)mest(?:i|ite|is)|posodob(?:i|ite|is)|(?:za|po)zen(?:i|ite|es)|ustav(?:i|ite|is)|zapr(?:i|ite|es)|odpr(?:i|ite|es)|natisn(?:i|ite|es)|prenes(?:i|ite|es)|naloz(?:i|ite|is)|shran(?:i|ite|is)|v(?:pis|nes)(?:i|ite|es)|izpoln(?:i|ite|is)|klikn(?:i|ite|es)|(?:o|s)pomn(?:i|ite|is)|(?:od)?blokir(?:aj|ajte|as)|arhivir(?:aj|ajte|as)|predvaj(?:aj|ajte|as)|utis(?:aj|ajte|as)|(?:zmanjs|povec)(?:aj|ajte|as)|daj(?:te)? (?:(?:mi|ga|jo|jih|to) ){0,2}(?:v|na)(?! (?:kratko|hitro)))\b/;
// anglesko: samo na zacetku ukaza (»open issues«, »the call« niso ukaz)
const ZACETEK_EN = "(?:^|\\b(?:and|then|please|also)\\s+|\\b(?:can|could|would|will)\\s+you\\s+(?:please\\s+)?)";
const ZUNANJE_EN = new RegExp(`${ZACETEK_EN}(?:send|e-?mail|call|phone|publish|post|order|buy|pay|transfer|register|sign\\s+(?:me|us)\\s+up|book|reserve|notify|cancel)\\b`);
const LOKALNO_EN = new RegExp(`${ZACETEK_EN}(?:set|turn\\s+(?:on|off)|switch\\s+(?:on|off)|enable|disable|delete|remove|erase|move|rename|copy|install|uninstall|update|run|start|stop|close|open|print|download|upload|save|fill|enter|click|remind|block|unblock|archive|lock|unlock)\\b`);
const NAGOVOR = String.raw`(?:(?:lina|prosim|please|hej|hey|zdaj|najprej|samo|mi|nam|se|in|ter|nato|potem|and|then|but|just|ali|a|pa)[\s,]+)*`;
/**
 * Del narocila, ki je izpolnjen z odgovorom: branje, iskanje, razlaga, racun, vprasalnica. »povej« in »tell« samo, ce je naslovnik lastnik
 * (»povej Ani, da zamujam« je sporocilo).
 */
const BERE = new RegExp(`^${NAGOVOR}(?:(?:razloz|pojasn|opis|povzem|primerj|nastej|prever|pogle|pregle|preber|beri|poisc|najd|izracunaj|sestej|ocen|analizir|preved|svetuj|pokaz|ugotov|razisc|poslusaj|zanima|kolik|kolk|kater|ker[aei]|kaksn|cigav|explain|describe|summari[sz]|compar|check|look|review|find|calculat|estimat|analy[sz]|translat|advis|show|research)\\w*`
  + "|povej(?=$| (?:mi|nam|kaj|kako|kdo|kje|kdaj|zakaj|kolik\\w*|kolk|kater\\w*|ker[aei]|ali|o|na|v|iz|po|se)\\b)|tell (?:me|us)|(?:kaj|kdo|kako|kje|kdaj|zakaj|kam|je|so|ima|sem|si|list|read|what|who|how|where|when|why|which|whose|is|are|was|were|does|do(?! not)|did|has|have|should)\\b)");
/** »bi poslala …?«, »mi lahko rezervirate …?«: prosnja, ceprav je zapisana kot vprasanje. */
const PROSI = new RegExp(`^${NAGOVOR}(?:(?:bi|lahko|si lahko|bi lahko|can|could|would|will)\\b)`);
/** Vljudna oblika brez »mi« in z najvec eno besedo za glagolom (»can you send mail?«) je lahko vprasanje o zmoznosti: nejasno, z resnicno opombo. */
const ZMOZNOST = /^(?:(?!mi |nam |me |us )\S+\s+){0,3}?(?:lahko|can you|could you|would you|will you)\s+(?!mi |nam |prosim |please )\S+(?:\s+\S+)?$/;
/** »ničesar ne pošlji«, »do not delete anything«: prepoved ne zahteva dejanja. »ali moram …« je vprasanje tudi brez vprasaja. */
const NEGIRANO = new RegExp(`^${NAGOVOR}(?:(?:ga|jo|jih|ju|to|mu|ji|jim|it|them)\\s+)?(?:do not|don'?t|never|without|ne|nikar|nikoli|nicesar|nic|brez)\\b`);
const ALI = /^(?:(?:lina|hej|hey)[\s,]+)?ali\s+(?!(?:mi |nam )?(?:lahko|bi)\b)/;
/** Dopolnilo brez ukaza (»na kratko«, »hvala«, »z ddv«): slovenski velelnik se konca na -i ali -j(te), prva oseba (»in odpišem«) na -am, -em, -im. */
const JE_VELELNIK = /(?:[^\W\d_](?:i|j)|(?:i|j)te|\w{3,}[aei]m)$/;
const NI_VELELNIK = /^(?:danes|jutri|vceraj|zdaj|ti|ji|mi|vi|oni|vsi|ki|si|bi|ni|tudi|kaj|pri|proti|najbolj|manj|vec|zadnji|prvi|drugi|moji|tvoji|njeni|vseeno|hvala|prosim|program|sistem|problem|telegram|najem|prevzem|vsem|njim|katerim)$/;
const ZACETEK_ANGLESKI = /^(?:\S+\s+){0,2}?(?:tell|explain|describe|summari[sz]\w*|compare|list|check|look|review|read|find|calculate|estimate|analy[sz]e|translate|advise|show|research|what|who|how|where|when|why|which|is|are|does|do|did|has|have)\b/;
const DOPOLNILO_EN = /^(?:(?:the|a|an|my|our|your|its|their|all|any|some|both|to|for|in|of|with|from|by)\b.*|today|tomorrow|please|thanks|thank you|briefly|too|also)$/;
const ZANIKANO = /\b(?:ne|nikar|nikoli|nic|nicesar|brez|don'?t|do not|never|without|not)\s+(?:\S+\s+){0,2}$/;
/** »zakaj se ustavi«, »kako se izklopi«, »ki poslje«: velelnik in 3. oseba sta enaka, za vprasalnico ali veznikom pa ni ukaza. */
const ODVISNO = /\b(?:kaj|kako|kdo|kje|kdaj|zakaj|kam|kolik\w*|kater\w*|kaksn\w*|cigav\w*|ki|ko|ce|ker|da|ali(?!(?: \w+)? lahko)|what|how|who|where|when|why|which|whether|if|that)\b/;
/** »Zelim, da poklices Ano«: 2. oseba za »da« je prosnja. */
const PROSNJA = /(?:^|\s)da (?:\S+\s+){0,4}\w+(?:s|te)$/;

/** Deli narocila: brez navedkov (tuje besedilo ni ukaz), po povedih in vezniku. */
function deli(cilj: string): string[] {
  const cisto = fold(cilj.replace(/»[^»«]*«|«[^»«]*»|“[^“”]*”|„[^„“”]*[“”]|"[^"\n]*"/g, " ")).replace(/[ \t]+/g, " ");
  return cisto.split(/[.!?;\n]+\s*/).flatMap((poved) => {
    // »prevedi: poslji racun Ani«: za dvopicjem je besedilo, ki ga lastnik daje v branje
    const j = poved.indexOf(":");
    return (j > 0 && BERE.test(poved.slice(0, j).trim()) ? poved.slice(0, j) : poved).split(/:\s*|,\s*|\s+(?:in|ter|nato|potem|pa|ampak|temvec|and|then|but)\s+(?=\S)/);
  }).map((d) => d.trim()).filter(Boolean);
}

export function namenCilja(cilj: string): NamenCilja {
  const vsi = deli(cilj);
  const ima = (d: string, re: RegExp): boolean => {
    const m = re.exec(d);
    if (!m) return false;
    const pred = d.slice(0, m.index);
    return !ZANIKANO.test(pred) && (!ODVISNO.test(pred) || PROSNJA.test(pred + m[0])) && !(PROSI.test(d) && ZMOZNOST.test(d));
  };
  const zunanje = vsi.some((d) => ima(d, ZUNANJE) || ima(d, ZUNANJE_EN));
  const lokalno = vsi.some((d) => ima(d, LOKALNO) || ima(d, LOKALNO_EN));
  if (zunanje || lokalno || !vsi.length) return { zunanje, lokalno, besedilo: false };
  // besedilo je samo, kar je v CELOTI branje, vprasanje, prepoved ali dopolnilo: en sam neznan ukaz (»preberi mail in odgovori«) pomeni nejasno
  const beseda = (d: string) => BERE.test(d) || NEGIRANO.test(d) || ALI.test(d);
  const anglesko = ZACETEK_ANGLESKI.test(vsi[0]!);
  const dopolnilo = (d: string) => (anglesko ? DOPOLNILO_EN.test(d) : d.split(" ").every((b) => NI_VELELNIK.test(b) || !JE_VELELNIK.test(b)));
  const prvi = !PROSI.test(vsi[0]!) && (beseda(vsi[0]!) || /\?\s*$/.test(cilj));
  return { zunanje, lokalno, besedilo: prvi && vsi.slice(1).every((d) => beseda(d) || dopolnilo(d)) };
}

/** Narocilo hoce dejanje, nalogi pa manjka uspelo orodje s takim ucinkom: »opravljeno« je samo trditev modela. */
export function nedokazano(cilj: string, u: UcinkiNaloge): boolean {
  const { zunanje, lokalno } = namenCilja(cilj);
  return (zunanje && !u.zunanji) || (lokalno && !u.zunanji && !u.lokalni);
}

/** Nejasno narocilo brez vsakega ucinka: resnicen stavek pod odgovorom (osnutek ni poslan, seznam ni shranjen). */
export function opombaBrezUcinka(cilj: string, u: UcinkiNaloge, en: boolean): string {
  const n = namenCilja(cilj);
  if (u.zunanji || u.lokalni || n.zunanje || n.lokalno || n.besedilo) return "";
  return en ? "(Text only: nothing was saved, sent or set.)" : "(Samo besedilo: ničesar nisem shranila, poslala ali nastavila.)";
}
