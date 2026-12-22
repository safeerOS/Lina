/**
 * Zaprti svet ponavljanja (drugi pregled 22. 12. 2026): beseda ponavljanja, ki je ponavljanje-cas.ts ne prebere kot urnik, je v narocilu
 * vprasanje in nikoli enkratna izvedba. Nedolzne rabe so zaprt seznam: znana stvar ali predmet glagola (»preveri vsak račun«), lastnost
 * (»tabela za vsak mesec«, »napaka ob zagonu«, »tedensko poročilo« brez ure) in navodilo za slog (»odslej odgovarjaj krajše«).
 * Ali je stavek sploh narocilo, odloci ponavljanje.ts.
 */
import type { Bralnik, ClenP, Najden } from "./ponavljanje-cas.ts";
import {
  CAS_OMEJI, CAS_ZA_VSAK, dan, DELI, DELI_BESEDILA, DOGODEK_VSAK, DOGODKI_EN, ENOTE, MASILA, MESECI, NEDOVRSNI, NEDOVRSNI_OB_URI, NOVO, OB_DOGODKU, OB_DOGODKU_LASTNOST, oblika, PODREDNI, PREDLOGI, PRIHAJA, PRIHODNJE, PRISLOV, S_CASOM, SLOG, SLOG_KAKO, SVOJ_DAN, TRAJNO_STANJE, UKAZI_EN,
  UPRAVLJANJE, VPRASALNICE, ZNANE_STVARI, type Del,
} from "./ponavljanje-besede.ts";

/** Clen iz zaprtega sveta: ponavljanje je, urnika ni. obUri: steje samo, ce je v povedi ura (»tabela za vsak mesec ob 7h«). */
const sled = (r: Bralnik, i: number, k: number, se: Partial<ClenP> = {}): [ClenP, number] => [{ v: "P", p: { kaj: "neznano" }, sled: true, izvor: r.z.slice(i, k).map(({ b, s }) => ({ b, s })), ...se }, k];
const VEZNIK = /^(?:in|ter|pa|ali|and|or|then|potem|nato|zato|so)$/;
/** Za glagolom ni predmeta: »vsak zvezek shrani posebej«, »... kot PDF«. */
const NI_PREDMET = /^(?:kot|as|posebej|loceno|skupaj|separately|individually|back|off|out|up)$/;
const jeBeseda = (r: Bralnik, k: number): boolean => /^[\p{L}§]/u.test(r.b(k));
/** Za clenom je samostalnik: »every comment in the file translate ...«. */
const glagol = (r: Bralnik, k: number): string => (r.en ? (UKAZI_EN.has(r.b(k)) && !/^(?:the|an?|my|our|your|his|her|their|this)$/.test(r.b(k - 1)) ? "u" : "") : oblika(r.b(k), r.z[k]?.s ?? ""));
// ---------------------------------------------------------------- tipkarske napake (tretji pregled 22. 12. 2026)
/** Damerau-Levenshtein (zamenjava sosednjih crk je ena napaka); nad max vrne max + 1. */
export function razdalja(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  if (max === 1) {
    // brez skupnega zacetka in konca ostane najvec ena crka ali zamenjan par
    let [i, x, y] = [0, a.length, b.length];
    while (i < x && i < y && a[i] === b[i]) i++;
    while (x > i && y > i && a[x - 1] === b[y - 1]) (x--, y--);
    const n = Math.max(x, y) - i;
    return n < 2 ? n : n === 2 && x === y && a[i] === b[i + 1] && a[i + 1] === b[i] ? 1 : 2;
  }
  let [prej, zdaj]: [number[], number[]] = [[], Array.from({ length: b.length + 1 }, (_x, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const v = [i];
    for (let j = 1; j <= b.length; j++) {
      v[j] = Math.min(zdaj[j]! + 1, v[j - 1]! + 1, zdaj[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v[j] = Math.min(v[j]!, prej[j - 2]! + 1);
    }
    [prej, zdaj] = [zdaj, v];
  }
  return zdaj[b.length]!;
}
/** Ena napaka, pri besedah z 8 ali vec crkami dve. */
const blizu = (w: string, cilji: readonly string[]): boolean => cilji.some((c) => razdalja(w, c, c.length < 8 ? 1 : 2) <= (c.length < 8 ? 1 : 2));
const besede = (s: string): readonly string[] => s.split(" ");
const PONAVLJA_SL = besede("vsak vsaka vsako vsake vsaki vsakih vsakim vsakem vsakega vsakemu vsakic vsakokrat sleherni slehernih sleherno dnevno vsakodnevno vsakdan tedensko mesecno urno redno vedno stalno zmeraj odslej nenehno neprestano neprekinjeno periodicno obcasno pogosto");
const PONAVLJA_EN = besede("every each daily weekly monthly hourly nightly half-hourly everyday weekdays weekends workdays always regularly repeatedly periodically constantly continuously whenever often frequently occasionally");
/** Steje ob uri kjer koli v besedilu, delu dneva ali dogodku; sicer se beseda vrne. */
const NAPAKA: Partial<ClenP> = { obCasu: true, napaka: true };
/** Jezik je pri zatipkanem »every« lahko prebran narobe, zato obliki obeh jezikov. */
const VSAK_OBLIKE = [...PONAVLJA_SL.slice(0, 10), "every", "each"];
const KOLIKO = besede("tri stiri pet two three four five six seven eight nine ten several");
const OMEJI = besede("until except unless");
const DNEVI_OB = besede("ponedeljkih torkih sredah cetrtkih petkih sobotah nedeljah vikendih jutrih vecerih delavnikih delovnikih");
const DNEVI_EN = besede("mondays tuesdays wednesdays thursdays fridays saturdays sundays");
const ENOTE_CELE = besede("minut minute minuti minutes hours tednov tedna mesecev mesece weeks months");
const DAN_EDNINA = besede("ponedeljek ponedeljka torek torka sreda sredo srede cetrtek cetrtka petek petka sobota soboto sobote nedelja nedeljo nedelje monday tuesday wednesday thursday friday saturday sunday");
const KRAT_NA = besede("enkrat dvakrat trikrat stirikrat petkrat veckrat nekajkrat desetkrat once twice thrice");
/** Resnicne besede, ki so besedi ponavljanja tako blizu (slovarja sl in en, preizkus »čisti pari«). */
const PRAVA_BESEDA = new RegExp("^(?:" + [
  "vs[aeio]", "vsaj", "vsakdo", "vsakdan(?:[aeiu]|j\\p{L}*)", "vsad\\p{L}*", "vlak(?:[aeiu]|o[mv]|ih|c\\p{L}*|ec|oma)?", "svak(?:[aeiu]|o[mv]|ih|inj\\p{L}*)?", "sak(?:[eiou]|ih|r\\p{L}*|ura)?", "vsakrs\\p{L}*", "vsakokratn\\p{L}*", "slehernik\\p{L}*", "(?:lezern|severn|slemen|slecen|vecern)\\p{L}*",
  "(?:vsako)?dnevn(?:[aei]\\p{L}{0,3}|ik\\p{L}*|ost\\p{L}*)", "(?!t|et|ed|dt)\\p{L}{4,}sk[aeio]", "t(?!ed|de|en)\\p{L}{3,}sk[aeio]", "tedensk[aei]\\p{L}{0,3}", "mesecn[aei]\\p{L}{0,3}", "mesecin\\p{L}*", "mesec\\p{L}{0,3}", "mes(?:t)?no", "meseno",
  "ur[aeiou]", "urn(?:[aei]\\p{L}{0,3}|ik\\p{L}*)?", "ur(?:in|s)o", "(?:[abcegkostz]|cr|zr|br)?rno", "(?:um|uc|or|cr|zr|sr|ar|er|br|tr|run|jur|tur|bur|kr|gr)no", "run[aoei]",
  "redk[aeio]", "redn[aei]\\p{L}{0,3}", "red[aeiu]?", "(?:m|b|d|l|v|gr|kr|vr|cr)edno", "re(?:v|s|c|p)no", "r(?:o|u|a)dno", "sredn?j?o",
  "ved[oe]", "ved(?:r|l)o", "vedrno", "ve(?:j|r|c|z|s|l)no", "v(?:i|o)dno", "vest?no", "stal[aeio]?", "stal(?:n[aei]|en)\\p{L}{0,3}", "s(?:k|p)alno", "sta(?:v|b)no", "st(?:i|o)lno", "talno", "slano",
  "zmer(?:ja|jaj|i|no)?", "zmesaj", "do?slej", "poslej", "od(?:t|k)lej", "ods(?:l|t)e[jl]?", "od(?:s|t)el", "nenehn[aei]\\p{L}{0,3}", "prekinjen[aeio]?", "neprekinjen", "nepre(?:b|o|so|sp|ste|stan[aei]|kinjen[aei])\\p{L}*", "nepristn\\p{L}*", "(?:ne|a)?periodi(?:cn[aei]\\p{L}*|cen|k\\p{L}*|zac\\p{L}*)", "obcasn[aei]\\p{L}{0,3}", "pogost(?:[aei]\\p{L}{0,3}|nost\\p{L}*)?",
  "very", "ever", "event?s?", "emery", "averys?", "(?:b|l|m|p|r|t)each", "etch", "ech[ot]", "eac", "d(?:airy|aisy|ally|oily)", "gaily", "(?:w|m)ea?e?kly", "(?:d|s|p)ourly", "(?:kn|l|r|s|t|m|br)ightly", "month", "week(?:day|end)s?", "weekend(?:er|ers|ed|ing)", "workdays?", "work(?:a|b)\\p{L}*", "weaken\\p{L}*", "everyman", "everyway", "allays", "away", "(?:ir)?regular(?:s|ity|ities|i[sz]e\\p{L}*)?", "irregularly", "(?:ang|sec)ularly", "repeat(?:s|ed|er|ers|ing|able|ably)?", "re(?:por|pu)tedly", "constant[sa]?", "constanc[ey]", "(?:cons?|in|incon)\\p{L}*antly", "contently", "continu(?:e|ed|es|al|ally|ous|ing|um|ity)", "contiguously", "w(?:hat|her|ho|hom|hos|here)ever", "whee\\p{L}*er", "whensoever", "soften", "oaten", "frequen(?:t|ts|ted|ter|ters|ting|cy|cies)", "infrequently", "sequently", "occasion(?:s|al|ed)?",
].join("|") + ")$", "u");
/** Ob »ob« so blizu imen dni tudi druge besede (»ob gredah«, »ob delavnicah«, »ob petih«). */
const PRAVA_OB = /^(?:(?:dejavn|delezn|deliln|delovaln|delovodn|denarn|dezevn|drzavn|duhovn|geslovn|o?glavn|zglavn|slavn|polovn|redovn|telovn)ikih|delav(?:k(?:[aeio]|ah|am|ami)|sk(?:[aeio]|ih|em|im)|c(?:[aeiu]|ih|em|ev|ema))|delav?nic\p{L}*|delavn(?:ih|im|imi|em|[aeio])|delovni[hm]|(?:g|c|k|b)redah|srecah|[gtz]orkih|to(?:k|r|rn|rz)ih|trkih|turkih|pet(?:ih|nih|rih|akih)|pe(?:sk|c)ih|cetrt(?:ih|nih|in\p{L}*|i|ni|nim)|(?:cent|et|met|vet)r[sc]kih|cet(?:es|n)i?kih|deteljah|medaljah|nedelj(?:i|k\p{L}*)|vikendu?|vi(?:king|kont|den|sen|men)\p{L}*|jut?ri|[jlp][eu]trih|vecer(?:n\p{L}*|u|om|ij\p{L}*|j\p{L}*)?|sopotah)$/u;
/** »od ponedlejka do petka«, »v ponedeljek in čertek«: ime dneva z napako; prave besede (»petelin«, »tork«) niso tako blizu. */
export const blizuDneva = (w: string): boolean => w.length > 4 && !dan(w) && !/^(?:g?red(?:ah|[aeio])|sred(?:i|i[cn]\p{L}*|nj\p{L}*|en|stv\p{L}*)|sre(?:c|n)[aeo]|srecah|(?:cr|kr)edah|petelin|pet(?:er|ra|rih|ek|ih|je|jem|em|en|ka|n\p{L}*)|to(?:rej|ren|rn\p{L}*|cka)|tur(?:ek|ka)|pot(?:ek|ka)|(?:[kc]r|b?r|s?p?r)ed[aeo]|robot[ae]|(?:bor|nor|pev|tet|met|bet|zor)ka|sobot(?:n\p{L}*|en)|stu?rdy|sundry|suede|nedal?je|pe(?:cek|cka|cke|cko|ka|ko|ke|kla|rka|rke|rko|rje|rilo|sek|ska|sku|sem|smi|sti)|posoda|sobo|sobn\p{L}*|nedelo|nedolzn\p{L}*|cetrt(?:[aeio]|ih|im|em|ega|emu|imi|in\p{L}*|let\p{L}*|n\p{L}*|os\p{L}*|fin\p{L}*)?|tor(?:ba|bo|te|ta|to|ih|b\p{L}*)|[gt]orkih|tokih|podelj\p{L}*|(?:some|mid|holi|to|birth|noon|hey|pay|work|week)day|sunny|money)$/u.test(w) && blizu(w, [...DAN_EDNINA, ...DNEVI_OB.slice(0, 7), ...DNEVI_EN]);

/** V besedilu stoji »N minut« ali »N ur«. */
const trajanje = (r: Bralnik): boolean => r.z.some((_x, m) => (r.stevilo(m) !== null || r.je(m, /^(?:par|nekaj|few|couple|pol|half)$/)) && /^(?:min|ura)$/.test(r.enota(r.b(m + 1) === "of" ? m + 2 : m + 1) ?? ""));
/** »ob delavinkih«, »ob petikh«: za »ob« bi ju bralnik dogodkov vzel kot trenutek (»ob kosilu«). */
export function zatipkaniDnevi(r: Bralnik, i: number): Najden {
  const w = r.b(i + 1);
  return r.b(i) === "ob" && w.length > 4 && /^\p{L}+$/u.test(w) && !DELI[w] && r.ura(i + 1) === null && !DNEVI_OB.includes(w) && !PRAVA_OB.test(w) && blizu(w, DNEVI_OB) ? sled(r, i, i + 2, trajanje(r) ? {} : NAPAKA) : null;
}
/**
 * Beseda ponavljanja s tipkarsko napako (»dnenvo ob 7h«, »ob delavinkih«, »eevry 20 minutes«): ob uri, delu dneva ali »N minut« je vprasanje, brez casa
 * ostane beseda (opomba o enkratni izvedbi jo ujame). Klice se zadnja, ko besede ne prebere noben drug bralnik.
 */
export function zatipkano(r: Bralnik, i: number): Najden {
  const w = r.b(i);
  // »vsakih 20 mniut«, »na 20 mniut«; »od zadj naprej«, »form now on«, »from nwo on«
  if ((r.jeVsak(i) || w === "na") && r.stevilo(i + 1) !== null && !r.enota(i + 2) && blizu(r.b(i + 2), ENOTE_CELE)) return sled(r, i, i + 3);
  if (w === "od" && r.b(i + 2) === "naprej" && (blizu(r.b(i + 1), ["zdaj", "danes", "jutri", "sedaj"]) || blizuDneva(r.b(i + 1)))) return sled(r, i, i + 3, NAPAKA);
  if (r.en && r.b(i + 2) === "on" && ((/^(?:form|fro|fom|frm|rfom|frmo)$/.test(w) && /^(?:now|today|tomorrow)$/.test(r.b(i + 1))) || (w === "from" && (/^(?:nwo|onw|nw|noww)$/.test(r.b(i + 1)) || blizu(r.b(i + 1), ["today", "tomorrow"]) || blizuDneva(r.b(i + 1)))))) return sled(r, i, i + 3, NAPAKA);
  if (!/^[\p{L}-]{3,}$/u.test(w) || MASILA.has(w) || DELI[w] || ENOTE[w] || dan(w) || r.jeVsak(i) || PONAVLJA_SL.includes(w) || PONAVLJA_EN.includes(w)) return null;
  // tik pred »N minut«, enoto, dnevom ali delom dneva je »vsak« tudi »svakih« in »vaskih« (»počakaj vsaj 20 minut« in »vlak 20 minut« ne)
  const cas = (m: number): boolean => !!r.enota(m) || !!dan(r.b(m)) || !!DELI[r.b(m)] || r.delovniki(m) !== null;
  const red = /^(?:drug|prv|zadnj|tretj|cetrt|other|second|third|first|last|single)\p{L}*$/u.test(r.b(i + 1)) && cas(i + 2); // »vsk drugi dan«
  const doCasa = red ? i + 3 : r.delovniki(i + 1) ?? (cas(i + 1) ? i + 2 : (r.stevilo(i + 1) !== null && !!r.enota(i + 2)) || r.delEnote(i + 1) ? i + 3 : 0);
  if (doCasa && !/^(?:vs[aeio]|vsaj|vlak\p{L}*|znak\p{L}*|very|ever|(?:b|l|p|r|t)each|sake?)$/u.test(w) && blizu(w, VSAK_OBLIKE)) return sled(r, i, doCasa);
  if (r.je(i + 1, /^(?:na|v|a|per|an|each|every)$/) && r.enota(i + 2) && !KRAT_NA.includes(w) && blizu(w, KRAT_NA) && !/^(?:one|on|nice|since|twine|trice|ounce)$/.test(w)) return sled(r, i, i + 1);
  // »there times a day«; »every day utnil the end of the month« ni isti urnik brez konca
  if (r.je(i + 1, /^(?:times|krat)$/) && r.je(i + 2, /^(?:na|v|a|an|per|each|every)$/) && r.enota(i + 3) && !KOLIKO.includes(w) && blizu(w, KOLIKO)) return sled(r, i, i + 4);
  // »razen« ima prevec resnicnih sosed (bazen, prazen, kazen), zato samo zapisi, ki niso beseda
  const omeji = /^(?:rzaen|raezn|razeen|raazen|rrazen|razzen|razenn|rzen|razn|azen)$/.test(w) ? "razen" : w.length > 4 && !OMEJI.includes(w) && !/^(?:untie|unties|excerpts?|excepts)$/.test(w) && OMEJI.find((x) => razdalja(w, x, 1) < 2);
  if (omeji) {
    // prebere isto kot pravo besedo: »utnil the end of the month« je en izraz
    const z = r.z[i]!;
    z.b = omeji;
    const n = r.izven(i);
    z.b = w;
    return n ?? [{ v: "N", moc: 2 }, i + 1];
  }
  if (r.je(i + 1, /^(?:do|-|–|—|to|through|thru|till|until)$/) && blizuDneva(w) && r.danNa(i + 2, true)) return sled(r, i, i + 3); // »od ponedlejka do petka«
  if (r.je(i + 1, /^(?:dneh|dnevih|dni|days)$/) && blizu(w, ["delovnih", "working", "business"]) && !/^(?:deln|zadnj|naslednj)/.test(w)) return sled(r, i, i + 2, NAPAKA);
  if (w.length < 4 && !/^(?:vsk|vak)$/.test(w)) return null;
  if (/š/.test(r.z[i]!.s) && /^vask/.test(w)) return null; // »vaška stran«
  const ime = r.z[i]!.velika && i > 0 && !/^[.!?:;¶]$/.test(r.b(i - 1)); // »pokliči Vesno ob 7h«
  const zadetek = (!ime && !PRAVA_BESEDA.test(w) && blizu(w, r.en ? PONAVLJA_EN : [...PONAVLJA_SL, ...VSAK_OBLIKE])) || (r.en && !DAN_EDNINA.includes(w) && !/^(?:sundaes|moneys)$/.test(w) && DNEVI_EN.some((d) => razdalja(w, d, 2) <= (d.length < 8 ? 1 : 2) && razdalja(w, d.slice(0, -1), 2) >= razdalja(w, d, 2)));
  // »on evvery login at 10:30«: stvar za njo je del istega izraza
  const stvar = r.je(i + 2, /^(?:at|ob)$/) && jeBeseda(r, i + 1) && glagol(r, i + 1) === "" && blizu(w, VSAK_OBLIKE);
  return zadetek ? sled(r, i, i + (stvar ? 2 : 1), trajanje(r) ? {} : NAPAKA) : null;
}

/** Prva vsebinska beseda pred i (»pošlji mi natančno vsak ...« -> »pošlji«); -1 = zacetek stavka, vejica ali veznik. */
function vsebinaPred(r: Bralnik, i: number): number {
  let j = i - 1;
  while (j >= 0 && ((MASILA.has(r.b(j)) && !VEZNIK.test(r.b(j))) || PRISLOV.test(r.b(j)) || (r.en && /^(?:out|off|up|back|down)$/.test(r.b(j))))) j--; // »point out every mistake«
  return j >= 0 && /^[\p{L}\d§]/u.test(r.b(j)) && !VEZNIK.test(r.b(j)) ? j : -1;
}
/** Glagol na m ima svoj predmet (samostalnik, »me«, vprasalni stavek) ali ga nikoli nima (»odgovori na sporočila«): »vsak X« pred njim ni predmet. */
function imaPredmet(r: Bralnik, m: number): boolean {
  if (r.je(m, /^(?:odgovori|odgovarjaj|poskrbi|skrbi|pojdi|telovadi|porocaj|prisluhni)$/) || r.je(m - 1, /^(?:me|nas)$/)) return true;
  let k = m + 1;
  while ((MASILA.has(r.b(k)) && !VEZNIK.test(r.b(k))) || PRISLOV.test(r.b(k)) || /^(?:the|my|our|a|an|\d+)$/.test(r.b(k)) || (r.z[k]?.velika && jeBeseda(r, k))) k++; // »pošlji Ani«
  const w = r.b(k);
  if (w === "," && (VPRASALNICE.has(r.b(k + 1)) || /^(?:ali|ce|da|if|whether)$/.test(r.b(k + 1)))) return true;
  return jeBeseda(r, k) && ![MASILA, PREDLOGI, PODREDNI, VPRASALNICE].some((x) => x.has(w)) && !NI_PREDMET.test(w) && (r.en || /^n?$/.test(glagol(r, k))); // za velelnikom ni nedolocnika: »pošlji rezultat«, »run backup«
}

/** Obvescanje v vseh oblikah: »obvesti me«, »hočem biti obveščen«, »I want to be told about every ...«. */
const OBVESCA = /^(?:obvest|obvesc|opozor|opozar|javi$|javljaj|seznan|notif|alert|inform|warn|told$)/;

/**
 * Narocilo za vse, kar sele pride: »vsak nov mail«, »pri vsakem zagonu«, »obvesti me o vsakem klicu«, »vsako datoteko, ki pride v Prejeto«,
 * »vsaki stranki ob rojstnem dnevu«. »vsak račun v mapi«, »vsaka nova vrstica« in »vsak nov mail od včeraj« so obstojece stvari.
 */
function vsakDogodek(r: Bralnik, i: number): [ClenP, number] | null {
  const [pred, k] = [r.b(i - 1), i + 1];
  const nov = NOVO.test(r.b(k));
  const s = r.b(nov ? k + 1 : k);
  const v = (re: RegExp): boolean => r.z.slice(0, i).some((x) => re.test(x.b));
  const obdobje = r.z.some((x) => /^(?:danes|vceraj|letos|lani|zadnj\p{L}*|today|yesterday|since|last|this)$/u.test(x.b));
  const ki = r.z.slice(k, k + 5).findIndex((x) => /^(?:ki|that|which)$/.test(x.b));
  const pride = ki > 0 && r.z.slice(k + ki + 1, k + ki + 4).some((x) => /^(?:pride|pridejo|prispe|prispejo|prileti|pristane|prihaja|pojavi|dobim|dobimo|prejmem|prejmemo|arrives?|comes?|lands?|appears?|get|receive)$/.test(x.b));
  const svoj = r.z.some((x, m) => SVOJ_DAN.test(x.b) && /^(?:ob|za|on|for|their|his|her)$/.test(r.b(m - 1)));
  const dogodek = /^(?:pri|z|s|ob|with|upon|on|at)$/.test(pred) && (DOGODEK_VSAK.test(s) || (pred === "ob" && /^(?:vnos|zapis)/.test(s)));
  const najdeno = /^(?:napak|tezav|errors?$|mistake|typo|bugs?$)/.test(s) && r.je(k + 1, /^(?:v|na|iz|,|in|on|you)$/); // »opozori me na vsako napako v besedilu« je en pregled
  const obvesti = (/^(?:o|na|ob|za|pri|of|about|on|for|with)$/.test(pred) && !DELI_BESEDILA.test(s) && !najdeno && r.z.some((x) => OBVESCA.test(x.b)))
    || (PRIHAJA.test(s) && !PREDLOGI.has(pred) && (v(/^(?:javi|javljaj|sporoci|sporocaj)$/) || r.z.some((x) => /^(?:posnemi|zabelezi|belezi|record|log)$/.test(x.b))));
  const sproti = !PREDLOGI.has(pred) && r.je(k + 1, /^(?:takoj|sproti|immediately)$/); // »vsak račun takoj plačaj«
  const naj = !PREDLOGI.has(pred) && DOGODEK_VSAK.test(s) && /^(?:naj|mora|should|must|needs|triggers?)$/.test(r.b(k + 1)); // »vsaka prijava naj sproži opozorilo«
  return pride || svoj || dogodek || obvesti || sproti || naj || (nov && !obdobje && !DELI_BESEDILA.test(s)) ? sled(r, i, nov ? k + 2 : k + 1, { leUkaz: true }) : null;
}

/** »vsak niz mora obstajati«, »make sure every contract has a date«: »vsak« je del osebka. */
const OSEBEK_VSAK = /^(?:mora(?:jo|ta|mo|te|m|s)?|je|so|bo|bodo|must|should|is|are|has|needs?)$/;
/**
 * »vsak« ob samostalniku, ki ni znan cas: predmet (»preveri vsak zvezek«, »vsak zvezek preveri«) ali cas, ki ga ne poznam (»preveri stroj
 * vsako žetev«, »vsako žetev preveri stroj«: glagol predmet ze ima). Klice se, ko vsak drug bralnik odpove.
 */
export function vsakaStvar(r: Bralnik, i: number): Najden {
  if (!r.jeVsak(i) || r.vIzrazu(i) || r.posebej(i) || (/^vsakim$/.test(r.b(i)) && r.je(i - 1, /im$/))) return null;
  const [w, pred] = [r.b(i), r.b(i - 1)];
  const k = i + 1;
  const cas = r.poVsak(k);
  const neznanCas = DELI_BESEDILA.test(r.b(k)) ? undefined : [k, k + 1].find((x) => CAS_ZA_VSAK.test(r.b(x)) || CAS_OMEJI.test(r.b(x)));
  const dogodek = cas ? null : vsakDogodek(r, i);
  if (dogodek) return dogodek;
  if (r.en ? PREDLOGI.has(pred) : PREDLOGI.has(pred) && !/^(?:in|on|to|by|of|at)$/.test(pred)) {
    if (neznanCas !== undefined && /^(?:v|na|ob|med|z|s|in|on|at|during|with)$/.test(pred)) return sled(r, i, neznanCas + 1, /^(?:z|s|with)$/.test(pred) ? { leUkaz: true } : {}); // »z vsakim novim tednom«
    return cas || neznanCas !== undefined ? sled(r, i, cas ? cas[1] : neznanCas! + 1, { obrobno: true, obUri: true }) : null;
  }
  if (neznanCas !== undefined) return sled(r, i, neznanCas + 1);
  const stvar = r.stvar(k) || (r.en ? UKAZI_EN.has(r.b(k)) : w === "vsako" && /^[13n]$/.test(glagol(r, k))); // za »every« in »vsako« je samostalnik: »every audit«, »vsako dramo«
  const pride = PRIHAJA.test(r.b(k)); // »vsako naročilo mi pošlji obvestilo«: steje samo ob glagolu, ki predmet ze ima
  if (cas || !stvar || r.je(k, /^(?:sam[aoie]?|svoj\p{L}*|moj\p{L}*|njegov\p{L}*|zase|izmed)$/u) || (ZNANE_STVARI.test(r.b(k)) && !pride) || (r.stvar(k + 1) && ZNANE_STVARI.test(r.b(k + 1))) || /(?:ki|ke|kega|kemu|ni|ne|nega|nemu)$/.test(w)) return null; // »vsakemu kupcu«, »kopija vsake mape«
  // »vsako novo škatlo«: pridevnik se ujema s samostalnikom; »vsako žetev pošto preveri« pa ima predmet
  const kon = !r.en && r.stvar(k + 1) && (/o$/.test(w) ? /o$/.test(r.b(k)) : /[^aeio]$/.test(r.b(k + 1))) ? k + 2 : k + 1;
  const j = vsebinaPred(r, i);
  // neznan velelnik na zacetku (»zlufti vsako škatlo«, »confirm each action«) je glagol
  const pj = j < 0 ? -1 : vsebinaPred(r, j);
  // za velelnikom je predmet, tudi ce je zapisan kot glagol: »run backup every audit«, »pošlji rezultat vsako tekmo«
  const predmet = (r.en || glagol(r, j) === "n") && /[ud]/.test(glagol(r, pj)) && !/^(?:let|do|be|keep|pojdi|pridi|daj|pusti|pomagaj|poskusi)$/.test(r.b(pj));
  if (j >= 0) return (glagol(r, j) && !predmet) || (pride && r.z.slice(Math.max(0, j - 2), j + 1).some((x) => PREDLOGI.has(x.b))) || (pj < 0 && (r.en || /(?:i|ite)$/.test(r.b(j)))) || OSEBEK_VSAK.test(r.b(kon)) ? null : sled(r, i, kon, { leUkaz: true });
  for (let m = kon; m <= kon + 8 && r.z[m] && !(r.je(m, /^[.!?;:¶()]$/) && r.pika(m) === m); m++) {
    if (r.b(m) === "," && (m > kon || PODREDNI.has(r.b(m + 1)))) break; // »vsaka pot, ki jo sestaviš«
    if (!jeBeseda(r, m)) continue;
    if (OSEBEK_VSAK.test(r.b(m))) break;
    if (/^(?:bi|rada?|zelim|hocem|rabim|lahko)$/.test(r.b(m)) || (r.b(m) === "naj" && /o$/.test(w))) return sled(r, i, kon, { leUkaz: true });
    if (/[ud2n]/.test(glagol(r, m))) return r.z.slice(kon, m).some((_x, n) => r.stvar(kon + n) && !PREDLOGI.has(r.b(kon + n - 1))) || imaPredmet(r, m) ? sled(r, i, kon, { leUkaz: true }) : null;
  }
  return null;
}

/** »odslej«, »od zdaj naprej«, »v prihodnje«, »from now on«; »pokaži sestanke od jutri naprej« in »files from today« sta obdobje podatkov. */
function odZdaj(r: Bralnik, i: number): Najden {
  const w = r.b(i);
  const od = /^(?:od|from)$/.test(w);
  let k = 0;
  if (/^(?:odslej|odzdaj|odsedaj|poslej|henceforth)$/.test(w)) k = i + 1;
  else if (/^(?:starting|beginning|zacensi)$/.test(w)) {
    const m = r.je(i + 1, /^(?:s|z|on|from)$/) ? i + 2 : i + 1;
    if (/^(?:next|naslednj\p{L}*|prihodnj\p{L}*)$/u.test(r.b(m)) && r.enota(m + 1)) return sled(r, i, m + 2);
    return r.je(m, /^(?:zdaj|danes|jutri|jutrisnj\p{L}*|danasnj\p{L}*|now|today|tomorrow)$/u) || dan(r.b(m)) ? sled(r, i, r.je(m + 1, /^dne(?:m|va)$/) ? m + 2 : m + 1) : null;
  }
  else if (od && r.je(i + 1, /^(?:zdaj|sedaj|danes|jutri|now|today|tomorrow|tonight|here)$/) && !(r.enota(i - 1) && !r.je(i + 2, /^(?:naprej|dalje|on|onwards?)$/))) k = i + 2; // »two hours from now« ni zacetek
  else if (od && r.je(i + 1, /^(?:tega|this)$/) && r.je(i + 2, /^(?:dne|dneva|trenutka|day|point|moment)$/)) k = i + 3;
  else if ((w === "v" && r.je(i + 1, /^(?:prihodnje|bodoce)$/)) || (w === "going" && r.b(i + 1) === "forward")) return sled(r, i, i + 2, { obrobno: true, ...slog(r, i) });
  const j = vsebinaPred(r, i);
  if (!k && od) {
    // »od ponedeljka naprej«, »from January on«; brez »naprej« samo na zacetku ukaza (»od ponedeljka ob 7h preveri«)
    const datum = (x: number): boolean => !!dan(r.b(x)) || MESECI.has(r.b(x)) || /^(?:dan|teden|dalje)$/.test(r.enota(x) ?? "");
    const kon = [i + 2, i + 3, i + 4, i + 5].find((x) => r.je(x, /^(?:naprej|dalje|on|onwards?|forward)$/));
    if (kon !== undefined && r.z.slice(i + 1, kon).some((_x, n) => datum(i + 1 + n))) k = kon;
    else if (j < 0 && r.je(i + 1, /^(?:next|naslednj\p{L}*|prihodnj\p{L}*)$/u) && r.enota(i + 2)) return sled(r, i, i + 3);
    else if (j < 0 && (dan(r.b(i + 1)) || MESECI.has(r.b(i + 1))) && !r.je(i + 2, /^(?:do|to|until|till|through|-)$/)) return sled(r, i, i + 2);
  }
  if (!k && od && j >= 0 && MESECI.has(r.b(i + 1))) k = i + 2;
  if (!k) return null;
  const naprej = r.je(k, /^(?:naprej|dalje|on|onwards?|forward)$/);
  if (od && j >= 0) {
    // za predmetom: »računi od danes«, »sestanki od zdaj do petka« in »izpiši račune od januarja naprej« so podatki, »preštej račune od jutri naprej« pa ne more biti
    const danesNaprej = naprej && r.je(i + 1, /^(?:danes|today)$/) && !r.z.slice(0, i).some((x) => /^(?:pokazi|prikazi|izpisi|nastej|show|list|display)$/.test(x.b));
    const prihodnje = danesNaprej || r.je(i + 1, /^(?:zdaj|sedaj|jutri|now|tomorrow)$/);
    if (!naprej && !prihodnje && MESECI.has(r.b(i + 1)) && r.iz.some((c) => c.v === "P") && !S_CASOM.test(r.b(j))) return sled(r, i, i + 2); // »vsak dan ob 8h preveri zaloge od januarja«; »račune od januarja« so podatki
    if (!naprej && (!prihodnje || r.je(k, /^(?:do|to|until|till)$/) || (r.je(i + 1, /^(?:jutri|tomorrow)$/) && PRIHODNJE.test(r.b(j))))) return null;
    const [kaze, nacrt] = [/^(?:pokazi|prikazi|izpisi|nastej|prestej|sestej|najdi|poisci|show|list|find|count|sum|display)$/, /^(?:sestan|dogod|termin|rezervacij|opomnik|rok|koledar|urnik|napoved|vreme|meeting|appointment|event|reminder|booking|deadline|calendar|schedule|forecast|weather)/].map((re) => r.z.slice(0, i).some((x) => re.test(x.b)));
    if (kaze && (nacrt || !prihodnje)) return sled(r, i, naprej ? k + 1 : k, { obrobno: true, obUri: true });
  }
  if (!naprej && r.b(i + 1) === "here") return null;
  return sled(r, i, naprej ? k + 1 : k, r.je(i + 1, /^(?:zdaj|sedaj|danes|now|today|here|tega|this)$/) || !od ? { obrobno: true, ...slog(r, i) } : {}); // poznejsi zacetek je omejitev, ki je urnik ne zmore
}
/** Navodilo, kako naj Lina govori (»odslej odgovarjaj krajše«, »vsakič me vprašaj«), je naročilo za ponavljanje samo ob uri. */
export function slog(r: Bralnik, i: number): { obUri?: true } {
  const konec = r.z.findIndex((x, k) => k > i && /^[.!?;¶]$/.test(x.b));
  const kako = (k: number): boolean => r.je(k + 1, /^(?:v|in|po|z|s|brez|with|without|krajs\p{L}*|daljs\p{L}*|bolj|manj|jasn\p{L}*|slovensk\p{L}*|anglesk\p{L}*|shorter|short|brief\p{L}*|less|more|me|your)$/u) || r.b(k - 1) === "me";
  return r.z.some((x, k) => (konec < 0 || k < konec) && (SLOG.has(x.b) || (SLOG_KAKO.has(x.b) && kako(k)))) ? { obUri: true } : {};
}

/** »ob prijavi«, »ob zagonu računalnika«, »ob polni uri«, »on login«; napaka, obvestilo ali zvok ob zagonu je lastnost. */
function obDogodku(r: Bralnik, i: number): Najden {
  if (!r.je(i, r.en ? /^(?:on|at|upon|after)$/ : /^(?:ob|po)$/)) return null;
  const k = r.je(i + 1, /^(?:the|my|system|computer|windows|system's|user)$/) ? i + 2 : i + 1;
  const po = r.je(i, /^(?:po|after)$/);
  const j = vsebinaPred(r, i);
  if (!(po ? /^(?:prijavi|zagonu|vklopu|odklepu|prebujanju|login|logon|startup|boot|wakeup)$/.test(r.b(k)) : OB_DOGODKU.test(r.b(k)) || (r.en && j < 0 && r.b(i) === "on" && DOGODKI_EN.test(r.b(k))))) return null;
  if ((r.je(k, /^poln/) && !r.je(k + 1, /^ur(?:i|ah)$/)) || r.enota(k + 1) === "dan") return null; // »on launch day«
  return (j >= 0 && OB_DOGODKU_LASTNOST.test(r.b(j))) || OB_DOGODKU_LASTNOST.test(r.b(k + 1)) ? null : sled(r, i, r.je(k, /^poln/) || (!r.en && r.stvar(k + 1) && /(?:[aei]|ov|ih)$/.test(r.b(k + 1))) ? k + 2 : k + 1, { leUkaz: true }); // »ob zagonu računalnika«
}

const FRAZE = [
  /^(?:iz (?:dneva v dan|tedna v teden|meseca v mesec|leta v leto)|(?:dan|teden|mesec|leto|vecer|jutro|noc) za (?:dnem|tednom|mesecem|letom|vecerom|jutrom|nocjo)|jutr[oa] (?:in|pa|ter) vecere?|vecer (?:in|pa|ter) jutro|znova in znova|spet in spet|ob isti uri|kar se da pogosto|t[uo] (?:pa|in) tam|sem (?:ter|in|pa) tja)(?= |$)/,
  /^(?:(?:morning|noon) and (?:afternoon|evening|night)|now and (?:then|again)(?! (?:every|each))|from time to time|(?:every )?once in a while|(?:day|week|month|year|night) after (?:day|week|month|year|night)|day in (?:and )?day out|time and (?:time )?again|time after time|over and over|again and again|on the hour|at the top of the hour|on repeat|on (?:a|my) schedule|as an? (?:daily|weekly|monthly|hourly|nightly|recurring|repeating|regular) (?:task|job|routine|thing|habit|check)|as a routine|as often as possible)(?= |$)/,
];
/** Stalne zveze (»teden za tednom«, »now and then«) in »po urniku ob 7h«. */
function fraza(r: Bralnik, i: number): Najden {
  if (r.jeVsak(i - 1) && r.vIzrazu(i - 1)) return null; // »explain the phrase every now and then«
  const t = r.z.slice(i, i + 6).map((x) => x.b).join(" ");
  const m = FRAZE.map((re) => re.exec(t)).find((x) => x);
  if (m) return sled(r, i, i + m[0].split(" ").length);
  // »do nadaljnjega izklopi obvestila« je eno stanje; »po urniku« in »kot ponavadi« steje samo ob uri
  if (/^(?:do (?:nadaljnjega|preklica)|until further notice)(?= |$)/.test(t)) return r.z.some((x) => TRAJNO_STANJE.test(x.b)) ? null : sled(r, i, i + (r.en ? 3 : 2), { obrobno: true });
  if (/^(?:po (?:urniku|razporedu)|kot (?:obicajno|ponavadi|navadno|vedno|zmeraj)|as (?:usual|always|scheduled)|on schedule)(?= |$)/.test(t)) return sled(r, i, i + 2, { obrobno: true, obUri: true });
  if (/^se naprej(?= |$)/.test(t)) return sled(r, i, i + 2, { obrobno: true });
  // »ponavljajoč opomnik«; »pokaži ponavljajoče naloge« in »izbriši ponavljajoče vrstice« nista narocilo
  if (/^(?:ponavljajoc\S*|recurring|repeating) (?:\S+ )?(?:opomni|budilk|alarm|nalog|opravil|dogod|sestan|remind|task|job|event|meeting|check|alert)/.test(t) && !r.z.slice(0, i).some((x) => UPRAVLJANJE.has(x.b))) return sled(r, i, i + 1, { obrobno: true });
  // »anytime a file arrives, ...«, »check my email anytime I log in«; »call me anytime«
  return /^(?:any ?time) (?:i|we|he|she|it|they|the|an?|my|our|someone|somebody|there|new) /.test(`${t} `) ? sled(r, i, i + (t.startsWith("anytime") ? 1 : 2), { vsakic: true }) : null;
}
/** Izrazi, ki jih je treba prebrati pred uro in okvirom casa. */
export const predCasom = (r: Bralnik, i: number): Najden => odZdaj(r, i) ?? obDogodku(r, i) ?? fraza(r, i);

/** Drug del dneva v istem casovnem sklopu (»zjutraj in zvečer«) ali ponovitev (»ob 7h ... in zvečer še enkrat«): najmanj dve izvedbi. */
export function drugiDel(r: Bralnik, del: Del, k: number): boolean {
  const spet = /^(?:spet|znova|ponovno|again)$/;
  const prejCas = r.iz.some((c) => c.v === "U" || c.v === "D");
  let n = k;
  while (r.je(n, /^(?:pa|tudi|se|also)$/)) n++;
  if (prejCas && (spet.test(r.b(n)) || (r.je(n, /^(?:enkrat|once)$/) && r.je(n - 1, /^(?:se)$/)))) return true;
  for (let x = r.iz.length - 1; x >= 0; x--) {
    const c = r.iz[x]!;
    if (c.v === "D" || c.v === "U") return x < r.iz.length - 1 && c.del !== del;
    if (!(c.v === "loc" ? /^[,/+&]$/.test(c.b) : c.v === "b" && MASILA.has(c.b))) return false;
  }
  return false;
}

/** Nedovrsni velelnik (»preverjaj pošto«, »ponavljaj pregled«, »keep checking«) sam prosi za ponavljanje; drugi (»zapiraj rolete ob 22h«) ob uri. */
export function poGlagolu(r: Bralnik, i: number): ClenP | null {
  const w = r.b(i).replace(/jte$/, "j");
  if (r.en) return (/^(?:keep|continue)$/.test(w) && r.je(r.b(i + 1) === "to" ? i + 2 : i + 1, /^(?:check|monitor|watch|send|tell|remind|track|look|read)(?:ing)?$/)) || (w === "keep" && /^(?:me|us|an) (?:posted|updated|informed|eye)$/.test(`${r.b(i + 1)} ${r.b(i + 2)}`)) || (w === "monitor" && vsebinaPred(r, i) < 0 && r.je(i + 1, /^(?:the|my|our|this|that|these|all|for|if)$/)) ? sled(r, i, i, { obrobno: true })[0] : null;
  if (w === "imej" && r.z.slice(i, i + 6).some((x) => x.b === "oceh")) return sled(r, i, i, { obrobno: true })[0]; // »imej na očeh strežnik«
  if (/^(?:ponavljaj)$/.test(w)) return r.b(i + 1) === "za" && r.je(i + 2, /^(?:mano|menoj)$/) ? null : sled(r, i, i, { obrobno: true })[0];
  return NEDOVRSNI.has(w) ? sled(r, i, i, { obrobno: true, ...(r.je(i + 1, /^sproti$/) ? { obUri: true } : {}) })[0] : NEDOVRSNI_OB_URI.has(w) ? sled(r, i, i, { obrobno: true, obUri: true })[0] : null;
}

/** Casovni pas (»7 ET«, »7h (EST)«, »po newyorškem času«, »Pacific time«): urnik tece po domaci uri. Vrne mesto za njim ali 0. */
export function casovniPas(r: Bralnik, i: number): number {
  const w = r.b(i);
  if (/^(?:utc|gmt|bst|cet|cest|cst|cdt|mst|mdt|edt|pst|pdt)$/.test(w) || (r.z[i]?.velika && /^(?:sec|est|et|pt|ct|mt|z)$/.test(w))) return i + 1;
  if (w === "po" && r.b(i + 2) === "casu" && /(?:[sc]kem|vzhodnem|zahodnem|univerzalnem|svetovnem|tamkajsnjem|poletnem|zimskem)$/.test(r.b(i + 1)) && !r.je(i + 1, /^(?:slovensk|ljubljansk|srednjeevropsk|evropsk)/)) return i + 3;
  let k = /^(?:in|on)$/.test(w) ? i + 1 : i;
  const zacetek = k;
  while (k < zacetek + 3 && (r.z[k]?.velika || r.je(k, /^(?:eastern|pacific|central|mountain|atlantic|standard|daylight|greenwich)$/)) && r.b(k) !== "time") k++;
  if (k > zacetek && r.b(k) === "time") return k + 1;
  return k === zacetek + 1 && r.z[zacetek]!.velika && r.je(zacetek, /^(?:eastern|pacific|central|mountain)$/) ? k : 0;
}
