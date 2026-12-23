/**
 * Ponavljanje v lastnikovem stavku (sl, en): urnik, vprasanje ali nic. Isto branje za pogovor, okno Racunalnik, telefon, rutine in n8n.
 *
 * Zaprti svet (pregled 22. 12. 2026): prej je bil vsak zapis svoj vzorec, zato je vsak nov stavek nasel luknjo (tiho napacna ura, enkratna
 * izvedba). Zdaj se stavek razreze v casovne izraze in ostale besede; kar v delu o casu ostane neprebrano (se ena ura ali dan, »razen«,
 * »do«, datum), je vprasanje in nikoli izpust.
 *   1. casovniCleni() (ponavljanje-cas.ts): kaj v stavku je cas;
 *   2. odseki(): glavni in odvisni stavki (»kjer vsak teden pristanejo racuni« je vsebina naloge, ne urnik);
 *   3. narava: ukaz ali prosnja, pripoved ali vprasanje (Lina nic ne sprasuje), neznano (Lina vprasa);
 *   4. razberiUrnik(): eno ponavljanje in ena ura brez ostanka = urnik, sicer vprasanje.
 */
import { brezStresic, casovniCleni, type Clen, type ClenU, type Kaj } from "./ponavljanje-cas.ts";
import {
  BESEDILNI, CAS_PODATKOV, CASOVNI_VEZNIKI, dan, DEJANJA, DELI_BESEDILA, DOGODKI, ENOTE, MASILA, MESECI, NAVADA, NOSILCI_BESEDILA, OB_DOGODKU_LASTNOST, oblika, OPOMNI, OSEBKI, OSEBKI_EN, PODREDNI, PREDAJNI, PREDLOGI, PREKLIC, PRISLOV, RACUNSKI, RUTINA_UKAZI, S_CASOM, STEVILA, STVARI, UKAZI_EN, UPRAVLJANJE,
  TRETJA, VEZI, VPRASALNICE, Z_BESEDILOM, ZAHTEVE_DA, ZNANE_STVARI, type Del,
} from "./ponavljanje-besede.ts";
import { ciljIzUkazaZagona, UKAZ_ENKRAT_RE } from "./ukaz-zagona.ts";

export type Urnik =
  | { vrsta: "interval"; minut: number }
  /** privzeta: ure v stavku ni (9.00, kar Lina v odgovoru pove). */
  | { vrsta: "dnevno"; ura: number; minuta: number; privzeta: boolean; samoDelovniki: boolean; danVTednu?: number };
export type Razumevanje =
  | { izid: "urnik"; urnik: Urnik }
  /** brezNaloge: ponavljanje je povedano, KAJ naj se ponavlja, pa ne (»ponovi to vsak dan ob 7«); odlomek: niti ure ni (»vsak mesec« je v pogovoru odgovor). */
  | { izid: "vprasanje"; brezNaloge?: true; odlomek?: true; /** nejasno: stavek omenja ponavljanje, prepoznavnega ukaza pa v njem ni (lahko je pripoved). */ nejasno?: true }
  /** cas: stavek omenja uro ali datum (klicatelj brez ponavljanja ne sme tiho vzeti privzete ure). */
  | { izid: "ni"; cas: boolean };

type Beseda = Extract<Clen, { v: "b" }>;
type Odsek = {
  /** Beseda, ki uvaja odvisni stavek (»ki«, »ali«, »ko«); "" = glavni. */
  odvisni: string;
  poved: number;
  cl: Clen[];
  /** »želim, da ...«, »zanima me, če lahko ...« */
  prosnja: boolean;
  /** »važno je, da ...«, »rabim nekoga, ki ...«: odvisni stavek, ki je lahko naročilo (vprašanje, ne izpust) */
  morda?: boolean;
  /** Gradivo za ukazom (»sestavi urnik: ...«). */
  poDvopicju: boolean;
  /** Konca se z dvopicjem (»Prva stvar vsako jutro ob 6h: ...«). */
  naslov: boolean;
  /** Oblika prvega glagola v odseku. */
  glagol: string;
};
const beseda = (c: Clen | undefined): string => (c?.v === "b" ? c.b : "");
const besede = (o: Odsek): Beseda[] => o.cl.filter((c): c is Beseda => c.v === "b");
const ima = (o: Odsek, re: RegExp): boolean => o.cl.some((c) => re.test(beseda(c)));
const imaP = (o: Odsek): boolean => o.cl.some((c) => c.v === "P");
/** Oblike besed v odseku; beseda na -em/-am za predlogom ni glagol (»z mailom«, »po datotekam«). */
const oblike = (w: readonly Beseda[]): string[] => w.map((x, i) => { const f = oblika(x.b, x.s); return f === "1" && PREDLOGI.has(w[i - 1]?.b ?? "") && w[i - 1]!.b !== "to" ? "" : f; }); // »to delam vsak dan«: »to« je predlog samo v angleščini
const jeUkazna = (f: string): boolean => f === "u" || f === "d";
const oblikaClena = (c: Clen | undefined, en: boolean): string => (c?.v !== "b" ? "" : en ? (UKAZI_EN.has(c.b) ? "u" : "") : oblika(c.b, c.s));
const CAS_POGOJ_EN = /^(?:before|after|when|while|if|as|until|till|once|unless|because|since)$/;
const PRED_PREDMETOM = /^(?:the|my|our|me|us|an?|all|this|that|these|those|new|every|each|it|them)$/;
/** Beseda za temi ni velelnik, ampak glagol ali samostalnik odvisnega stavka (»when I order the ...«, »if my order ...«). */
const NI_VELELNIK_ZA = /^(?:to|and|or|not|don't|i|we|you|he|she|it|they|who|will|would|can|could|should|must|may|might|do|does|did|the|an?|my|our|your|his|her|their|its|this|that|these|those|for|of|in|on|at|with|by|from|about|is|are|was|were|be|been|being|i'll|we'll|you'll|never|always|also|just|then)$/;
/** Velelnik sredi angleske povedi. ohlapno (stavek omenja ponavljanje): zadosca katera koli beseda za njim, ker je zgresen ukaz huje kot odvecno vprasanje. */
function velelnikEn(cl: readonly Clen[], i: number, ohlapno = false): boolean {
  const za = /^(?:on|off|up|down|out|back)$/.test(beseda(cl[i + 1])) ? i + 2 : i + 1;
  return UKAZI_EN.has(beseda(cl[i])) && !NI_VELELNIK_ZA.test(beseda(cl[i - 1])) && (PRED_PREDMETOM.test(beseda(cl[za])) || (ohlapno && !!beseda(cl[za])));
}
const OZIRALNI = /^(?:ki|kjer|kamor|kater\p{L}*|that|which|who|whose|where)$/u;

function odseki(cl: readonly Clen[], en: boolean, rutina: boolean): { od: Odsek[]; vprasalne: ReadonlySet<number> } {
  let poved = 0;
  const vprasalne = new Set<number>();
  const nov = (odvisni = "", poDvopicju = false): Odsek => ({ odvisni, poved, cl: [], prosnja: false, poDvopicju, naslov: false, glagol: "" });
  let o = nov();
  const od = [o];
  const odpri = (odvisni = "", poDvopicju = false): void => { o = nov(odvisni, poDvopicju); od.push(o); };
  /** Prvi velelnik za i, ce ga locijo samo casovni izrazi in zaimki. */
  const vodi = (i: number): string => {
    for (let k = i; k < cl.length && cl[k]!.v !== "loc"; k++) {
      const f = oblikaClena(cl[k], en);
      if (jeUkazna(f)) return f;
      if (cl[k]!.v === "b" && !MASILA.has(beseda(cl[k]))) return "";
    }
    return "";
  };
  /** Do locila je samo ura ali del dneva (»..., ali pa raje ob 8h«). */
  const samoCas = (i: number): boolean => {
    const konec = cl.findIndex((x, k) => k >= i && x.v === "loc");
    const d = cl.slice(i, konec < 0 ? undefined : konec);
    return d.some((x) => x.v === "U" || x.v === "D") && d.every((x) => x.v !== "b" || MASILA.has(x.b));
  };
  for (let i = 0; i < cl.length; i++) {
    const c = cl[i]!;
    if (c.v === "loc") {
      if (/[.!?;¶]/.test(c.b)) {
        if (c.b === "?") vprasalne.add(poved);
        if (od.some((x) => x.poved === poved && x.cl.length)) poved++; // ».« in prelom vrstice sta en konec
        odpri();
      } else if (/[,:()–—-]/.test(c.b)) {
        // »prevedi: vsak dan ob 7h preveri pošto«, »naredi letak: odprto vsak dan«: za dvopicjem je gradivo
        if (c.b === ":" && !rutina && o.cl.some((x) => BESEDILNI.has(beseda(x)) || NOSILCI_BESEDILA.test(beseda(x)))) break;
        o.naslov = c.b === ":";
        odpri("", c.b === ":" && !!o.glagol);
      }
      continue;
    }
    if (c.v !== "b") {
      o.cl.push(c);
      continue;
    }
    const w = c.b;
    const naZacetku = !o.cl.some((x) => x.v === "b" && !MASILA.has(x.b)) && !od.some((x) => x !== o && x.poved === poved && x.cl.length > 0);
    if (!rutina) {
      // »naredi letak z napisom Odprto vsak dan od 8h do 20h«
      if ((Z_BESEDILOM.has(w) || /^(?:odpiraln|delovn|uradn)/.test(w)) && ima(o, /^(?:letak|plakat|tabl|oglas|napis|nalepk|vizitk|flyer|poster|sign)/)) break;
      const vladar = o.cl.length || od.at(-2)?.poved !== poved ? o : od.at(-2)!;
      const konec = cl.slice(i).find((x) => x.v === "loc" && /[.!?;¶]/.test(x.b));
      const vprasanje = konec?.v === "loc" && konec.b === "?";
      let podredni = w === "npr" || (w === "kadarkoli" ? !o.cl.length || naZacetku || /[13]/.test(oblikaClena(cl[i + 1], en)) : false) || w === "eg" || (VPRASALNICE.has(w) ? !naZacetku || (w === "when" && !vprasanje) : PODREDNI.has(w) && w !== "kadarkoli") || (w === "kar" && !o.cl.length && !naZacetku);
      // »before I get up«, ne »before lunch«; »as soon as«, »as we agreed«; »so I don't forget«, ne »so I want you to ...«
      if (en && /^(?:before|after|until|till|since|once|as)$/.test(w) && /^(?:(?:i|we|you|he|she|it|they|everyone|nobody|someone)(?:'\S+)?|long|soon|far)$/.test(beseda(cl[i + 1]))) podredni = true;
      if (en && w === "so" && /^(?:i|we|you)$/.test(beseda(cl[i + 1])) && /^(?:don't|won't|can|can't|never|know|remember|do)$/.test(beseda(cl[i + 2]))) podredni = true;
      // »tell Ana I'm free every Friday«: sporocilo drugemu; »tell me ...« ostane narocilo
      if (en && /^(?:i|i'm|i'll|i've|we|we're|he|he's|she|she's|they|they're|it's|there's)$/.test(w) && o.cl.length > 1 && ima(o, /^(?:tell|inform|message|text|email|write|reply|answer|say|warn|assure)$/) && !ima(o, /^(?:me|us|what|how|when|if)$/)) {
        odpri("that");
        o.cl.push(c);
        continue;
      }
      if (en && w === "that") podredni = /[^s]s$/.test(beseda(cl[i - 1])) || /s$|^(?:the|an?|my|our|i|you|he|she|it|we|they|ran|sent)$/.test(beseda(cl[i + 1]));
      if (!en && w === "ali" && !naZacetku) podredni = (!o.cl.length && !samoCas(i + 1)) || /^[13]$/.test(oblikaClena(cl[i + 1], en)) || /^(?:se|ga|jo|jih|mi|me|nam)$/.test(beseda(cl[i + 1]));
      if (!en && w === "naj") podredni = vladar.cl.some((x) => PREDAJNI.has(beseda(x)));
      if (!en && w === "da") {
        // »poskrbi, da vsak dan ...« je narocilo; »opomni me jutri, da vsak dan ...« in »napiši Ani, da vsak dan ...« je vsebina
        if (!vladar.odvisni && vladar.cl.some((x) => ZAHTEVE_DA.has(beseda(x))) && vladar.cl.every((x) => x.v === "b")) {
          o.prosnja = true;
          continue;
        }
        podredni = true;
      }
      // »write him a note asking him to be quiet every day«
      if (en && /^(?:asking|telling|saying|reminding)$/.test(w) && ima(o, NOSILCI_BESEDILA)) podredni = true;
      if (podredni) {
        if (o.cl.length) odpri(w);
        else o.odvisni = w;
        continue;
      }
      if (CASOVNI_VEZNIKI.has(w) && o.cl.length) {
        const f = vodi(i + 1);
        if (f && !(OZIRALNI.test(o.odvisni) && f === "d")) {
          odpri();
          continue;
        }
      }
    }
    const f = oblikaClena(c, en);
    // »every morning before I get up prepare a summary«: velelnik za odvisnim stavkom brez vejice
    if (en && f && CAS_POGOJ_EN.test(o.odvisni) && o.cl.some((x) => x.v === "b") && !imaP(o) && velelnikEn(cl, i, cl.some((x) => x.v === "P"))) odpri();
    if (!en && jeUkazna(f) && o.glagol && !(OZIRALNI.test(o.odvisni) && f === "d")) {
      // nov ukaz brez locila: »ko pridem domov vsak dan preveri pošto«; casovni izraz tik pred njim je njegov
      const rep: Clen[] = [];
      while ((o.odvisni || /[123]/.test(o.glagol)) && o.cl.length && (o.cl.at(-1)!.v !== "b" || MASILA.has(beseda(o.cl.at(-1))))) rep.unshift(o.cl.pop()!);
      const ne = o.cl.map((x, k) => k >= o.cl.length - 2 && /^(?:ne|nikar)$/.test(beseda(x))).lastIndexOf(true);
      if (ne >= 0) rep.unshift(...o.cl.splice(ne)); // »... pa ne pozabi«: nikalnica gre z glagolom
      odpri();
      o.cl.push(...rep);
    }
    o.cl.push(c);
    if (f && f !== "n" && !o.glagol && !(f === "1" && PREDLOGI.has(beseda(cl[i - 1])) && beseda(cl[i - 1]) !== "to")) o.glagol = f;
  }
  const vsi = od.filter((x) => x.cl.length);
  // vljudna prosnja v odvisnem stavku: »zanima me, če mi lahko vsak dan ob 7h pošlješ vreme«, »it would be great if you could ...«
  for (const [i, x] of vsi.entries()) {
    if (!x.odvisni || vsi[i - 1]?.cl.some((c) => PREDAJNI.has(beseda(c)))) continue;
    // »včeraj si mi rekla, da vsak dan ob 7h preveriš pošto« in »hvala, da vsak dan ...« sta pripoved; »rekel sem ti, da ...« ponovi narocilo
    const p = vsi[i - 1]?.poved === x.poved ? vsi[i - 1] : undefined;
    const preteklo = !!p && !ima(p, /^bi$/) && ima(p, /^(?:sem|smo|sva|si|je|so|ste)$/) && ima(p, /\p{L}{2}l[aio]?$/u);
    const lahkoBi = !en && ima(x, /^(?:bi|lahko)$/) && ima(x, /[aeiou]la$/); // »če bi lahko preverila«
    const uvod = !!p && !en && /^(?:ce|ko|da)$/.test(x.odvisni) && besede(p).every((c) => MASILA.has(c.b) || /^(?:kaj|pravis|mislis|menis)$/.test(c.b)) && (lahkoBi || oblike(besede(x)).includes("2")); // »prosim, če preveriš«, »kaj če bi preverila«
    if (uvod && ima(p!, /^kaj$/)) {
      [x.odvisni, x.morda] = ["", true];
      continue;
    }
    const poZahtevi = !!p && en && x.odvisni === "that" && THAT_ZAHTEVA.test(beseda(p.cl.filter((c) => c.v === "b").at(-1))); // »make sure that ...«, »it is important that you ...«
    if ((uvod && x.odvisni === "ce" && ima(p!, /^(?:prosim|hvala)$/)) || (x.odvisni === "ce" && lahkoBi && ima(x, /^lahko$/)) || poZahtevi) {
      [x.odvisni, x.prosnja] = ["", true];
      continue;
    }
    if (p && x.odvisni === "da" && !ima(p, /^(?:bi|rada?|zelim|hocem|prosim)$/) && (ima(p, VEM_DA) || (preteklo && !ima(p, /^(?:sem|smo|sva)$/)))) continue;
    const zelja = !en && /^(?:ce|da|ko)$/.test(x.odvisni) && !!vsi[i - 1] && ima(vsi[i - 1]!, /^bi$/) && ima(vsi[i - 1]!, ZELJA) && (oblike(besede(x)).includes("2") || ima(x, /[aeiou]la$/)); // »super bi bilo, če bi vsak dan preverila pošto«
    const druga = en ? /\byou (?:could|can|would|\S+ed)\b|\b(?:could|can|would) you\b/.test(x.cl.map(beseda).join(" ")) && (x.odvisni !== "if" || /\b(?:would|could|can|you)\b/.test(`${(vsi[i - 1]?.cl ?? []).map(beseda).join(" ")} ${x.cl.map(beseda).join(" ")}`)) : oblike(besede(x)).includes("2") && (ima(x, /^(?:lahko|bi)$/) || x.odvisni === "da");
    if (druga || zelja) [x.odvisni, x.prosnja] = ["", true];
    // zaprti svet: vladajoči stavek, za katerega ne vem, da je pripoved (»organiziraj, da se ...«, »važno je, da ...«), je lahko naročilo
    else if (p && !p.odvisni && ((x.odvisni === "da" && !preteklo && !p.cl.some((c) => ZAHTEVE_DA.has(beseda(c)) || /^(?:mogoce|mozno)$/.test(beseda(c)))) || (OZIRALNI.test(x.odvisni) && /^(?:nekoga|nekdo|someone|somebody)$/.test(beseda(p.cl.at(-1)))))) [x.odvisni, x.morda] = ["", true];
  }
  return { od: vsi, vprasalne };
}

/** Za temi »da ...« ni naročilo: vednost, mnenje, zahvala, preverba stanja. */
const VEM_DA = /^(?:hvala|vsec|vesela?|super|vem|ves|mislim|menim|zdi|pravis|pravi|pravijo|trdis|trdi|vidim|slisim|opazam|pise|kaze|izgleda|znano|skoda|zal|strah|bojim|verjamem|upam|sumim|ugotavljam|pomeni|res|zapomni|pomni|vedi|upostevaj|racunaj|predpostavi|predstavljaj|recimo|pomisli|razumi|povem|sporocam|preveri|poglej|ugotovi|dokazi|potrdi|pokazi)$/;
const THAT_ZAHTEVA = /^(?:sure|certain|see|it|ensure|guarantee|arrange|important|essential|crucial|vital|necessary|imperative|critical|best|better|insist|demand|request|require|suggest|prefer|wish|expect)$/;
const ZELJA = /^(?:vsec|super|lepo|fajn|dobro|bolje|najbolj|odlicno|krasno|vesel|hvalez|fino|kul|prav|koristno|idealno|zakon|top)/;

type Narava = "ukaz" | "ni" | "pripoved" | "prazen" | "neznano";
/** Okolica odseka: prvi v povedi, poved z vprasajem, poved z »lahko/prosim/could«, v povedi je jasna ura. */
type Okolica = { prvi: boolean; vprasalna: boolean; vljudna: boolean; ura: boolean; /** sledi »da ...« (»vsak večer rabim, da me zbudiš«) */ zDa: boolean };
/** Poklic v imenovalniku. */
const OSEBA = /^(?:postar|kurir|hisnik|zdravnik|direktor|serviser|mojster|vrtnar)$|telj$/;
const ODSTRANI = /^(?:ustavi|odstrani|izbrisi|zbrisi|izklopi|ugasni|odpovej|preklici|ukini|stop|delete|remove|disable|cancel|pause|off)$/;
const UREDI = /^(?:rabim|preveri|check|switch|change|spremeni|prestavi)$/;
const JE_RUTINA = /^(?:rutin|routin|avtomatizacij|automation)/;
const BREZ_NALOGE = /^(?:rutin|routin|nov[aeio]?$|new$|an?$|the$|ponavljajoc|avtomatsk|samodejn|recurring|repeating|scheduled|automated|nalog|opravil|task|job)/;

/**
 * Oblika, ki je lahko velelnik ali 3. oseba (»preveri«, »zbudi«), ima svoj neznan osebek: »Marko vsak dan ob 7h preveri pošto«, »Netflix objavi
 * novo serijo«, »hrup me zbudi«, »me zbudi sosed«, »pošto dostavi poštar«. Tak stavek ne sme postati ne rutina ne enkratna naloga.
 */
function tujOsebek(o: Odsek, w: readonly Beseda[], iu: number): boolean {
  if (ima(o, /^(?:naj|lahko)$/)) return false; // »naj Ana preveri«: osebek je del zelje
  const k = o.cl.indexOf(w[iu]!);
  // »za preizkus«, »brez napak«, »kot test« niso osebek
  const pred = w.slice(0, iu).filter((x, i) => !MASILA.has(x.b) && !PREDLOGI.has(x.b) && !PREDLOGI.has(w[i - 1]?.b ?? "") && !/^(?:kot|cim|nic)$/.test(w[i - 1]?.b ?? ""));
  const prva = pred[0];
  const tikPred = beseda(o.cl[k - 1]);
  const za = beseda(o.cl[k + 1]);
  const predmetZa = !!za && ![MASILA, PREDLOGI, PODREDNI].some((m) => m.has(za)) && !/^(?:naj|da|kaj|kdo)$/.test(za);
  // samostalnik moskega spola se konca na soglasnik; prislov (»temeljito«, »zares«) ni osebek
  const moski = (b: string): boolean => /[^aeiou]$/.test(b) && !PRISLOV.test(b);
  if (w.slice(0, iu).some((x, i) => /^(?:me|te|ga|jo|jih|nas|vas)$/.test(x.b) && w[i - 1]?.b !== "prosim")) return predmetZa || (pred.length > 0 && moski(pred.at(-1)!.b));
  if (/[^gl]a$/.test(prva?.b ?? "") && prva!.b.length > 3 && !/^(?:doma|lina|vsa|(?!dipl)\p{L}{4,}oma)$/u.test(prva!.b)) return true; // »popolnoma«, »postopoma«
  if (!pred.length) return false;
  // med osebkom in glagolom je lahko samo cas ali zaimek (»majhen korak danes naredi razliko«)
  const zadnja = pred.at(-1)!;
  if (predmetZa && zadnja.b.length > 2 && moski(zadnja.b) && o.cl.slice(o.cl.indexOf(zadnja) + 1, k).every((c) => c.v !== "b" || MASILA.has(c.b))) return true;
  if (!PRISLOV.test(tikPred) && ((OSEBKI.has(za) && !STVARI.has(za)) || OSEBA.test(za))) return true;
  if (pred.length > 1) return false;
  // osebek stoji pred casom ali je ime sredi povedi
  const predCasom = prva!.velika || o.cl.slice(o.cl.indexOf(prva!) + 1, k).some((c) => c.v === "P" || c.v === "U");
  return predmetZa && predCasom && /^\p{L}{3,}$/u.test(prva!.b) && !DEJANJA.has(prva!.b) && !PRISLOV.test(prva!.b);
}

function naravaSl(o: Odsek, { prvi, vprasalna, vljudna, ura, zDa }: Okolica): Narava {
  const w = besede(o);
  const vsebina = w.filter((x) => !MASILA.has(x.b));
  if (vsebina.every((x) => /^(?:lahko|bi|bos|boste)$/.test(x.b))) return "prazen"; // »lahko vsak dan, ko delam, preveriš pošto?«
  const obl = oblike(w);
  if (prvi && VPRASALNICE.has(vsebina[0]!.b)) return "pripoved";
  // »program naredi« in »kopija se naredi« sta pripoved, »preveri« je ukaz
  const navada = (x: Beseda, i: number): boolean => NAVADA.has(x.b) && w[i - 1]?.b !== "kot"; // »kot običajno preveri pošto«
  const osebek = (i: number): boolean => w.slice(0, i).some((x, k) => (OSEBKI.has(x.b) && !PREDLOGI.has(w[k - 1]?.b ?? "")) || navada(x, k));
  const seZa = (i: number): boolean => { const k = o.cl.indexOf(w[i]!); const pr = o.cl[PRISLOV.test(beseda(o.cl[k - 1])) ? k - 2 : k - 1]; return pr?.v === "b" && pr.s === "se"; }; // »se (samodejno) preveri«, ne »še (ob 19h) preveri«
  const iu = obl.findIndex((f, i) => f === "u" || (f === "d" && !osebek(i) && !(seZa(i) && !ima(o, /^naj$/))));
  if (iu >= 0) {
    const u = w[iu]!;
    // »ne preverjaj«; »ob 7h, ne ob 8h, preveri« pa popravlja uro (dve uri = vprasanje)
    const k = o.cl.indexOf(u);
    const zanikan = o.cl.slice(Math.max(0, k - 3), k).some((c, i, v) => /^(?:ne|nikar|nikoli)$/.test(beseda(c)) && v.slice(i).every((x) => x.v === "b") && !/[13]/.test(oblikaClena(v[i + 1], false))); // »da ne pozabim, me opomni«
    if (zanikan) return u.b === "pozabi" ? "ukaz" : "ni";
    if (PREKLIC.has(u.b) || (UPRAVLJANJE.has(u.b) && w.slice(iu + 1).some((x) => JE_RUTINA.test(x.b)))) return "ni";
    return obl[iu] === "d" && tujOsebek(o, w, iu) ? "neznano" : "ukaz";
  }
  if (ima(o, /^(?:nikoli|nikdar)$/) || o.cl.some((c, i) => beseda(c) === "ne" && /^sme(?:s|te|mo)?$/.test(beseda(o.cl[i + 1])) && !/^pozabi/.test(beseda(o.cl[i + 2])))) return "ni"; // »ne smeš«, »nikoli več«
  if (o.prosnja) return "ukaz";
  if (o.morda) return obl.includes("1") ? "pripoved" : "neznano"; // »važno je, da vsak dan pijem vodo«
  if (ima(o, /^tvoj[aei]?$/) && ima(o, /^(?:nalog|delo$|opravil|zadolzit|dolznost)/)) return "ukaz"; // »tvoja naloga je vsak dan preveriti pošto«
  if (ima(o, /^naj$/)) {
    // »(ali) naj preverim?« vpraša lastnik; »naj Lina strankam pošlje ...« je narocilo
    if (!obl.includes("1") || obl.includes("3") || ima(o, /^lina$/)) return "ukaz";
    return vprasalna || ima(o, /^ali$/) ? "pripoved" : "neznano";
  }
  // »rad bi dobil povzetek« je narocilo, »rad bi tekel« ne
  if (ima(o, /^(?:rada?|zelim|hocem|zelela?|hotela?|rabim|potrebujem|pricakujem|narocam|zahtevam)$/)) return zDa || ima(o, /^(?:dobi|prejem|prejel|vid|vede|ime[lt]|slis|obvesc|opozorj|seznanj|informiran)/) || w.some((x) => DEJANJA.has(x.b) || /^(?:budilk|alarm|opomnik|casovnik|kopij|analiz|statistik|kontrol|napoved|sinhronizacij)/.test(x.b)) ? "ukaz"
    : obl.includes("n") || w.some((x) => /[aeiou]l[aio]?$/.test(x.b)) || (!ura && ima(o, /^(?:rabim|potrebujem|narocam)$/)) ? "pripoved" : "neznano"; // »rad bi tekel« in »potrebujem 3 tablete« nista narocilo, »hočem svež kruh« je morda
  if (/\b(?:delovni|odpiralni) cas\b|\buradne ure\b/.test(w.map((x) => x.b).join(" "))) return "pripoved"; // »delovni čas: pon-pet 8-16«
  if (/^(?:znas|znate|ves|veste)$/.test(vsebina[0]!.b)) return "pripoved"; // »ali znaš ponavljati naloge vsako uro«
  const prosi = vljudna || ima(o, /^(?:bos|boste)$/);
  if (o.cl.some((c, i) => /^(?:ne|vec)$/.test(beseda(c)) && oblikaClena(o.cl[i + 1], false) === "2") && !prosi) return "ni"; // »od zdaj ne potrebuješ potrditve«
  if (obl.includes("2")) return vprasalna && !prosi ? "neznano" : "ukaz";
  if (prosi && !ima(o, /^(?:sem|smo|sva)$/) && (ima(o, /^(?!(?:malo|zelo|celo|delo|telo)$).*[aeiou]l[aio]?$/) || (obl.includes("d") && ima(o, /^se$/)))) return "ukaz"; // »bi mi preverila«, »se lahko preveri«
  if (ima(o, /^prosim$/) && ima(o, /^za$/)) return "ukaz";
  if (vprasalna) return "pripoved";
  // »nujno je vsak dan preveriti pošto«, »kopija je potrebna vsako noč«, »zanima me vreme vsak dan«
  if (w.some((x, i) => /^(?:nujn|potreb[en]n?|pomembn|vazn|obvezn|zazelen)/.test(x.b) && (w[i - 1]?.b === "je" || w[i + 1]?.b === "je" || w.some((y) => /^(?:so|sta|bo|bodo)$/.test(y.b)))) || (ima(o, /^zanima(?:jo|ta)?$/) && ima(o, /^me$/))) return ima(o, /^(?:bil[aio]?|bile)$/) ? "pripoved" : "neznano";
  // »jaz bi vsak dan en vic«, »treba je preveriti«, »preverimo«, »strežnik se mora preveriti«, »poročilo mora biti«
  if (ima(o, /^(?:treba|potrebno|bi)$/) || obl.includes("m") || (ima(o, /^mora(?:jo|ta)?$/) && ima(o, /^(?:se|biti)$/))) return "neznano";
  // pripoved samo z dokazom: znan glagol, osebek ali koncnica osebe na zacetku; sicer je koncnica lahko tudi samostalnik (»strankam«)
  const zacetek = new Set(vsebina.filter((x) => !PREDLOGI.has(x.b)).slice(0, 3));
  const [prva, druga] = vsebina as [Beseda, Beseda?];
  // »vsak dan ob 7h varnostna kopija«, »alarm vsak dan ob 7h«: brez glagola ni pripoved; »nadgradi sistem«: velelnik pred osebkom
  const velelnik = /[^s]i$/.test(prva.b) && !oblika(prva.b, prva.s) && !OSEBKI.has(prva.b) && !PREDLOGI.has(prva.b); // »pri« je predlog
  const imaGlagol = obl.some((f) => f) || w.some((x, i) => STVARI.has(w[i - 1]?.b ?? "") && /(?:[aei]va|ira|uje|[^i]ja)$/.test(x.b)); // »strežnik pobira podatke«
  if (w.some((x, i) => VEZI.has(x.b) || TRETJA.has(x.b) || (OSEBKI.has(x.b) && !velelnik && (imaGlagol || !STVARI.has(x.b))) || navada(x, i) || (x.b === "se" && !(i === 1 && /[^s]i$/.test(w[0]!.b))) || (zacetek.has(x) && /[13]/.test(obl[i]!) && !(velelnik && obl[i] === "1")))) return "pripoved"; // »prisluhni novicam«
  if (druga && /^(?:me|te|ga|jo|jih|nas|vas)$/.test(w[w.indexOf(prva) - 1]?.b ?? "")) return "neznano"; // »me skrbi vreme«
  if (oblika(prva.b, prva.s) === "n" || [prva, druga].some((x) => x && (DEJANJA.has(x.b) || /(?:[aeu]nje|itev)$/.test(x.b)))) return "ukaz"; // »pregled pošte«, »zalivanje vrta«
  return ura && /(?:i|ite|jte)$/.test(prva.b) ? "ukaz" : "neznano"; // neznan velelnik ob jasni uri (»ob 9h zaliji vrt«)
}

function naravaEn(o: Odsek, { vprasalna, vljudna, ura }: Okolica): Narava {
  // clen ali predlog pred casom je njegov (»the first Monday of every month send ...«)
  let w = o.cl.filter((c, i) => !(/^(?:the|on|at|in|of|for|from|by)$/.test(beseda(c)) && o.cl[i + 1] && o.cl[i + 1]!.v !== "b")).map(beseda).filter((x) => x);
  // »in the Downloads folder delete old files«, »for Ana prepare ...«: predlozna zveza pred ukazom
  const ukaz = /^(?:in|on|at|with|for|from|by|into|using|via|inside|under)$/.test(w[0] ?? "") ? w.findIndex((x, i) => i > 1 && UKAZI_EN.has(x)) : -1;
  if (ukaz > 0 && !w.slice(0, ukaz).some((x) => /^(?:i|we|he|she|they|it|you)$/.test(x))) w = w.slice(ukaz);
  while (w.length && MASILA.has(w[0]!) && w[0] !== "a") w.shift();
  if (!w.length) return "prazen";
  const [a, c = ""] = w as [string, string?];
  const t = w.join(" ");
  if (/^thank(?:s| you) for\b/.test(t)) return "pripoved"; // »thanks for checking my mail every day at 7«
  if (a === "do" && (/^(?:i|we|they|he|she)$/.test(c) || (c === "you" && w[2] !== "mind") || (c === "it" && vprasalna))) return "pripoved"; // »do you send me ... ?«, »do it every day«
  if (/^no more\b/.test(t)) return "ni"; // »no more daily reports«
  if (/^(?:don't|do not|never) /.test(t)) return /^\S+ (?:not )?forget/.test(t) ? "ukaz" : "ni";
  if (/^(?:stop|quit|cancel) \S+ing\b/.test(t) || (UPRAVLJANJE.has(a) && w.some((x) => JE_RUTINA.test(x)))) return "ni";
  if (/\byou (?:should|must|will|need to|have to|ought to)\b|^(?:it would|it'd) be (?:great|nice|good|helpful|lovely|awesome|useful|perfect|cool)$|^(?:it would|it'd) be (?:\S+ )?(?:if|to)\b|\bif you \S+ed\b/.test(t) && !vprasalna) return "ukaz";
  if (/^(?:(?:would|do) you mind|how about|what about|why don't (?:you|we)|why not|let's|you(?:'re| are) (?:to|supposed to|expected to|required to)|your (?:job|task|duty|role|mission|assignment) (?:is|will be)|have (?:my|the|our|an?|all|his|her|their|this|that|these|those|some|it|them|everything)|i(?:'m| am) (?:asking|telling|ordering|expecting|requesting)|i (?:wish|hope|expect|ask|request|require|demand) (?:that )?you)\b/.test(t)) return "ukaz";
  if (o.morda) return "neznano";
  if (o.prosnja || /^(?:i wanna |(?:can|could|would|will) you |i want you to |i need you to |i(?:'d| would) (?:like|love) (?:you to |an? |the |my |to (?:get|receive|see|have|know|hear) )|i (?:want|need) (?:an? |the |my |to (?:get|receive|see|have|know|hear) ))/.test(`${t} `)) return "ukaz";
  if (ura && /^i (?:want|need) \S/.test(t)) return "neznano"; // »i need fresh bread every day at 7«
  // »every time it rains close the windows«: ukaz se skriva za neznanim osebkom
  if (o.cl.some((c) => c.v === "P" && c.vsakic) && o.cl.some((_c, i) => i > 1 && velelnikEn(o.cl, i, true))) return "ukaz";
  // »the backup should run every night«: zahteva brez ukaza
  if (!vprasalna && /^(?:the|this|a|an|there|these|those|all|every|my|our|your|his|her|their|it|it's)$/.test(a) && (w.some((x) => /^(?:should|must|needs?|needed|required|important|essential|crucial|vital|necessary)$/.test(x)) || /\b(?:has|have|is|are|ought|supposed) to\b/.test(t))) return "neznano";
  if (/^(?:we(?:'d| would) (?:like|love|appreciate)|we (?:want|need)|i(?:'d| would) (?:appreciate|prefer|expect)|(?:i|we) (?:could use|expect|require|request|demand|prefer))\b/.test(t)) return "neznano";
  if (/^(?:the|my|our|an?) (?:[a-z-]+ ){0,3}[a-z]+ please$/.test(t)) return "ukaz"; // »a mail check every day at 7 please«
  if (/^(?:the|my|our|an?) \S+(?: please)?$/.test(t) && DEJANJA.has(c)) return "ukaz"; // »the weekly report at 8«
  if (/^i (?:want|need)\b/.test(t)) return "neznano"; // »I want nightly backups«
  if (/^(?:the|my|our|an?)$/.test(a) && w.length === 2) return vljudna ? "ukaz" : "neznano"; // »my agenda, every day at 7, please«
  if (VPRASALNICE.has(a.replace(/'(?:s|re|ll|d)$/, "")) || OSEBKI_EN.has(a) || w.some((x) => NAVADA.has(x))) return "pripoved";
  if (UKAZI_EN.has(a) || DEJANJA.has(a) || DEJANJA.has(c) || /^(?:the|my|all|an?|me|this|these|our|your|up)$/.test(c)) return "ukaz";
  return vprasalna || w.some((x, i) => /^(?:i|we|he|she|they|it|i'm|we're|they're)$/.test(x) || (i > 0 && /^(?:is|are|was|were|has|have|had)$/.test(x))) ? "pripoved" : "neznano";
}

/** Ura v delu dneva; null = protislovje (»ob 19 zjutraj«) ali dvoumje (»ob 12 zvečer«). */
export function uraVDelu(u: number, del: Del): number | null {
  if (del === "zjutraj" || del === "dopoldne") return u >= 1 && u <= 11 ? u : null;
  if (del === "popoldne") return u >= 1 && u <= 11 ? u + 12 : u >= 12 ? u : null;
  if (del === "zvecer") return u >= 4 && u <= 11 ? u + 12 : u >= 16 ? u : null;
  return u >= 8 && u <= 11 ? u + 12 : u === 12 ? 0 : u <= 6 || u >= 20 ? u : null;
}

const VPRASANJE: Razumevanje = { izid: "vprasanje" };
/** »kadar bo Ana doma«, »ko sem v pisarni«, »unless it is a holiday«: pogoj, ki ga urnik ne zmore; »ko pridem v službo« namesto ure. */
const POGOJ = /^(?:kadar|kadarkoli|unless|dokler|until|till|while|as|medtem)$/;
const TRAJANJE = /^(?:dokler|until|till|while|as)$/;
const TRENUTEK = /^(?:ko|when|preden|before|after|while|medtem|odkar)$/;
/** »ko je končano«, »when you're done«, »ko pride kaj novega« nadaljuje isti ukaz in ni drug cas. */
const ZAPOREDJE = /^(?:konc|narejen|gotov|opravljen|uspe|kaj$|karkoli$|done$|finish|complete|ready$|you|there|anything$|something$)/;
const VABILA = /^(?:vabil|letak|plakat|oglas|flyer|poster|banner|invit|advert|ad$)/;
const PROST_DAN = /^(?:praznik|vikend|dopust|prost[aio]?$|sobot|nedelj|del[ao]vn|holiday|weekend|vacation|weekday|workday|working)/;

/** »danes«, »jutri«, »tri dni« kot cas ukaza; »danes prejeta pošta«, »5 dni prometa«, »5 dni vnaprej« je vsebina. */
function omejuje(o: Odsek, i: number): boolean {
  const c = o.cl[i]!;
  const za = beseda(o.cl[i + 1]);
  return c.v === "N" && c.moc === 0 && (c.enkrat ? !/(?:[aei]n|et|at|it|ut)[aoei]?$|ed$/.test(za) : !!c.trajanje && !/(?:ov|ev|ih|a)$|^(?:vnaprej|naprej|nazaj|ahead|back|ago|of|old)$/.test(za));
}

const CASOVNA_ZVEZA = /^(?:the|an?|my|our|this|that|than|kot|ta|tega|cel\p{L}*|ves|lep|dober|rojstn\p{L}*|good|nice)$/u;
/**
 * Dan, teden, mesec ali ime dneva, ki ga ni prebral noben clen (»..., odd days only«, »..., petek prosto«), je neprebran cas. Vsebina je samo v
 * znani zvezi: za predlogom, obdobjem ali clenom (»za teden«, »zadnjih 5 dni«, »plan the week«), v rodilniku (»povzetek tedna«) ali kot ime.
 */
function neprebranCas(o: Odsek, en: boolean): boolean {
  return o.cl.some((c, i) => {
    if (c.v !== "b" || !(dan(c.b) || (MESECI.has(c.b) && c.b !== "may") || /^(?:dan|teden|dalje)$/.test(ENOTE[c.b] ?? "")) || (en ? c.b === "let" : c.velika)) return false;
    const pred: string[] = []; // do tri besede tik pred njo, najblizja prva
    for (let k = i - 1; k >= i - 3 && o.cl[k]?.v === "b"; k--) pred.push(beseda(o.cl[k]));
    if (pred[0] === "of" && pred[1] === "as") return true; // »as of Monday«
    const rodilnik = !!pred[0] && !MASILA.has(pred[0]) && /^(?:tedna|dneva|meseca|leta|vikenda)$/.test(c.b);
    return !rodilnik && !pred.some((x) => PREDLOGI.has(x) || CAS_PODATKOV.test(x) || CASOVNA_ZVEZA.test(x));
  });
}

/** Pred stevilko, ki ni ura: mera (»na 21«, »manj kot 5«) ali ostevilcena stvar (»avtobus 7«, »iphone 15«; »stran 7« je znana stvar). */
const NI_URA = /^(?:(?:na|od|do|za|po|x|kot|than|nad|pod|over|under|above|below|vsaj|najvec|najmanj|least|most|to|of|for|between|med|no|st|psalm|windows|android|iphone|python|level|bus|peron|tir|gate|track|unit|lesson|episode|season|channel|part|option)$|(?:kanal|avtobus|lini|stevilk|epizod|sezon|enot|vaj|lekcij|postaj|disk|moznost))/;
/**
 * Stevilka do 24, ki je nihce ne prebere in ne steje nicesar (»... preveri pošto, 7«, »ura naj bo 7«, »če je sedem«), je lahko ura: privzeta
 * 9.00 bi jo tiho izpustila. »7 mailov«, »stran 7«, »na 21« in »manj kot 5« so vsebina, za »ura« pa je vsaka.
 */
function neprebranaUra(o: Odsek): boolean {
  return o.cl.some((c, i) => {
    if (c.v !== "b" || /^(?:en[ao]?|one)$/.test(c.b) || !((/^\d{1,2}$/.test(c.b) ? Number(c.b) : STEVILA[c.b] ?? 99) <= 24)) return false;
    if (o.cl.slice(Math.max(0, i - 4), i).some((x) => /^(?:ur[aieo]|time|clock|past)$/.test(beseda(x)))) return true;
    const [pred, za] = [beseda(o.cl[i - 1]), beseda(o.cl[i + 1])];
    if (/^[\p{L}§]/u.test(za) && ![MASILA, PREDLOGI, PODREDNI].some((x) => x.has(za))) return false;
    return !NI_URA.test(pred) && (!ZNANE_STVARI.test(pred) || /^(?:e?mail|e?post|sporocil|message)/.test(pred));
  });
}

/** Eno ponavljanje in ena ura brez ostanka; vse drugo je vprasanje. */
function razberiUrnik(zona: readonly Odsek[], vsi: readonly Odsek[], narava: (o: Odsek) => Narava): Razumevanje {
  /** Clen je v istem casovnem sklopu kot ponavljanje (vmes samo vejice, vezniki in zaimki). */
  const tikOb = (o: Odsek, i: number): boolean => {
    if (narava(o) === "prazen") return true;
    for (const korak of [-1, 1]) for (let k = i + korak; k >= 0 && k < o.cl.length; k += korak) {
      if (o.cl[k]!.v === "P") return true;
      if (o.cl[k]!.v === "b" && !MASILA.has(beseda(o.cl[k]))) break;
    }
    return false;
  };
  const p: Kaj[] = [];
  const deli = new Set<Del>();
  const ure: ClenU[] = [];
  let sibek = false;
  const pLocen = zona.some((o) => narava(o) === "prazen" && imaP(o));
  const drugP = zona.some((o) => o.cl.some((c) => c.v === "P" && !c.obrobno));
  for (const o of zona) for (const [i, c] of o.cl.entries()) {
    if (c.v === "P") {
      if (c.obrobno && drugP) continue;
      if (c.p.kaj === "neznano" || c.preteklo) return VPRASANJE;
      // »napiši vabilo na trening vsako sredo ob 19h«: ponavlja se dogodek ali pisanje
      if (DOGODKI.test(beseda(o.cl[i - 1])) && ima(o, VABILA)) return VPRASANJE;
      // »vsak dan ob 7h preveri pošto in vsak večer ugasni luč«: del dneva drugega ukaza ne sme premakniti ure prvega
      if ((c.p.kaj === "del" || c.del) && narava(o) === "ukaz" && zona.slice(0, zona.indexOf(o)).some(imaP)) return VPRASANJE;
      if (c.p.kaj === "del") deli.add(c.p.del);
      if (c.del) deli.add(c.del);
      p.push(c.p);
    } else if (c.v === "D") {
      if (!tikOb(o, i)) return VPRASANJE; // »ob 8h preveri pošto in zvečer še enkrat«
      deli.add(c.del);
    } else if (c.v === "N") {
      // »danes preveri pošto vsako uro«, »preverjaj tri dni vrata vsako uro« je omejitev; »danes prejeta pošta«, »5 dni prometa«, »5 dni vnaprej« vsebina
      if (c.moc === 2 || (c.moc === 0 && (omejuje(o, i) || tikOb(o, i)))) return VPRASANJE;
      // »... ob 7h preveri pošto in pred spanjem ugasni luč«: drugi ukaz ima svoj cas
      if (c.moc === 1 && !tikOb(o, i) && (i ? CASOVNI_VEZNIKI.has(beseda(o.cl[i - 1])) : zona.slice(0, zona.indexOf(o)).some((x) => x.poved === o.poved && narava(x) === "ukaz"))) return VPRASANJE;
      sibek ||= c.moc === 1;
    } else if (c.v === "U") {
      const prej = o.cl[i - 1];
      // ura mora biti v istem ukazu kot ponavljanje in ne za dogodkom (»preveri vlak ob 15.20«)
      if ((!pLocen && narava(o) !== "prazen" && !imaP(o)) || DOGODKI.test(beseda(o.cl[i - 1])) || (prej?.v === "N" && prej.dogodek)) return VPRASANJE;
      ure.push(c);
      if (c.del) deli.add(c.del);
    }
  }
  const povedi = new Set(zona.map((o) => o.poved));
  const odvisni = vsi.filter((o) => o.odvisni && povedi.has(o.poved));
  if (odvisni.some((o) => POGOJ.test(o.odvisni) || (/^(?:ko|when)$/.test(o.odvisni) && ima(o, /^(?:sem|smo|i'm|we're|am)$/) && !ima(o, /[aeiou]l[aio]?$/)) || (/^(?:ce|if|ko|when)$/.test(o.odvisni) && (ima(o, PROST_DAN) || (vsi.indexOf(o) < vsi.findIndex((x) => zona.includes(x) && narava(x) === "ukaz") && o.cl.some((c) => c.v === "P" || (c.v === "N" && c.moc === 2))))))) return VPRASANJE;

  const intervali = p.filter((x) => x.kaj === "interval");
  // »vsakih 20 minut preveri, ali strežnik dela ob 7 in 8«: ura kjer koli v isti povedi lahko omejuje interval
  if (intervali.length) return p.length > 1 || ure.length || deli.size || sibek || vsi.some((o) => povedi.has(o.poved) && o.cl.some((c) => c.v === "U" || (c.v === "P" && c.sled && !c.izvor))) ? VPRASANJE : { izid: "urnik", urnik: { vrsta: "interval", minut: intervali[0]!.minut } };
  const dnevi = new Set(p.flatMap((x) => (x.kaj === "vtednu" ? [x.dan] : [])));
  const kaj = new Set(p.map((x) => (x.kaj === "del" ? "dan" : x.kaj)));
  // »vsak dan ... vsak petek«, »delovniki ... petek«, »vsak teden« brez dneva; »vsak dan od ponedeljka do petka« in »vsak teden v petek« sta jasna
  if (dnevi.size > 1 || (dnevi.size && (kaj.has("dan") || kaj.has("delovniki"))) || (kaj.has("teden") && !dnevi.size)) return VPRASANJE;
  if (deli.has("ponoci") && deli.has("zjutraj") && (ure[0]?.ura ?? 9) <= 5) deli.delete("ponoci"); // »vsako noč ob treh zjutraj«
  if (deli.size > 1 || new Set(ure.map((u) => `${u.ura}:${u.minuta}`)).size > 1 || ure.some((u) => !u.jasna)) return VPRASANJE;
  const samoDelovniki = kaj.has("delovniki");
  const dan = dnevi.size ? { danVTednu: [...dnevi][0]! } : {};
  if (!ure.length) {
    // privzeta ura samo, kadar v celem stavku ni sledi casa
    const sled = deli.size || sibek || odvisni.some((o) => TRENUTEK.test(o.odvisni)) || vsi.some((o) => o.cl.some((c) => c.v === "U" || c.v === "D" || (c.v === "N" && c.moc > 0)) || neprebranaUra(o));
    return sled ? VPRASANJE : { izid: "urnik", urnik: { vrsta: "dnevno", ura: 9, minuta: 0, privzeta: true, samoDelovniki, ...dan } };
  }
  const { ura, minuta, dvoumna } = ure[0]!;
  const del = [...deli][0];
  const prava = del ? uraVDelu(ura, del) : dvoumna ? null : ura;
  return prava === null ? VPRASANJE : { izid: "urnik", urnik: { vrsta: "dnevno", ura: prava, minuta, privzeta: false, samoDelovniki, ...dan } };
}

/** Stavek prosi za ponavljanje (rutina ali vprasanje): enkratne bliznjice (odpiranje programa, izdaja, programerska naloga) ga ne smejo vzeti. */
export function prosiZaPonavljanje(besedilo: string): boolean {
  const r = razumiPonavljanje(besedilo);
  return r.izid === "urnik" || (r.izid === "vprasanje" && !r.odlomek);
}

/** »preimenuj slike po datumu, vsak dan štej od 01 naprej«: »vsak dan« deli stvari, ki se štejejo, in ni urnik; »vsak dan začni z 1 uro branja« je. */
const STETJE = /(?<!\p{L})(?:za\s+)?vsak\p{L}*\s+(?:dan|teden|mesec|leto)\s+(?:[sš]tej|o?[sš]tevil[cč]i|za[cč]ni)(?:te)?(?:\s+(?:znova|spet|[sš]tevilke|[sš]teti))*\s+(?:od|z|s|pri)\s+0*[01](?:\s+naprej)?(?=\s*(?:$|[,.;!?]|(?:in|ter|pa)(?!\p{L})))|(?<!\p{L})(?:count|number|start|restart|begin)\s+(?:each|every)\s+(?:day|week|month|year)\s+(?:from|at|with)\s+0*[01](?:\s+(?:onwards?|on|up))?(?=\s*(?:$|[,.;!?]|and(?!\p{L})))/giu;
/** Ob drugi uri v stavku (»vsak dan štej od 01, ob 8 mi povej«) ni jasno, kaj se ponavlja: besedilo ostane celo in Lina vpraša. */
const brezStetja = (s: string): string => {
  const b = s.replace(STETJE, " ");
  return b === s || casovniCleni(b).cl.some((c) => c.v === "U") ? s : b;
};

const OMEMBA = /(?<!\p{L})(?:vsak(?:ic|okrat|dan|o?(?:dnevn|letn|mesecn)\p{L}*)|(?:pol|stirinajst)?(?:dnevn|tedensk|mesecn|urn)(?!ik)\p{L}*|(?:nocn|jutranj|vecern)\p{L}*|redno|stalno|vedno|zmeraj|odslej|poslej|kadar(?:koli)?|ponavlja\p{L}*|daily|weekly|monthly|hourly|nightly|yearly|everyday|regularly|constantly|always|whenever|recurring|repeat\p{L}*|routinely|keep|maintain|monitor)(?!\p{L})/u;
/** »javi mi, ko pade cena«: enkratna naloga na dogodek ne caka; »povej, ko bo končano« je samo zaporedje. */
const CAKA_DOGODEK = /(?<!\p{L})(?:obvesti|opozori|sporoci|javi|povej|alert|notify|tell|warn|let me know)(?!\p{L}).{0,40}?(?<!\p{L})(?:ko|when|once|as soon as)(?!\p{L})(?!.{0,30}(?:konc|narejen|gotov|done|finish|complete|ready))/u;
/** Neodvisna mreza pod razclenjevalnikom: v stavku je kjer koli ponavljanje, tudi v pripovedi ali kot lastnost (»tedensko poročilo«), ne pa »za vsak račun«. */
export function omenjaPonavljanje(celo: string): boolean {
  const besedilo = brezStetja(celo);
  const b = brezStresic(besedilo).replace(/\s+/g, " ");
  return OMEMBA.test(b) || CAKA_DOGODEK.test(b) || [...b.matchAll(/(?<!\p{L})(?:vsak|slehern|every|each)\p{L}* ([\p{L}\d]+)/gu)].some((m) => !ZNANE_STVARI.test(m[1]!) && !DELI_BESEDILA.test(m[1]!)) || casovniCleni(besedilo).cl.some((c) => c.v === "P");
}

const TRAJA = /(?<![\p{L}\p{N}.,])\d+ ?(?:min(?:ut\p{L}*|utes?|s)?|ur[aei]?|h(?:ours?|rs?)?)(?!\p{L})/u;
/** Ura ali »N minut« v nalogi, ki stece takoj: tudi kadar ponavljanja ne prepoznam, lastnik izve, da je zagon enkraten. */
export const omenjaUro = (besedilo: string): boolean => TRAJA.test(brezStresic(besedilo)) || casovniCleni(besedilo).cl.some((c) => c.v === "U");

/** »ustvari rutino ...«, »create a routine that ...«: vse, kar sledi, opisuje rutino. */
function narocaRutino(cl: readonly Clen[]): boolean {
  const w = cl.map(beseda);
  const r = w.findIndex((x, i) => JE_RUTINA.test(x) || (/^(?:nalog|opravil|opomnik|task$|job$|reminder|alert)/.test(x) && /^(?:ki|that|which)$/.test(w.slice(i + 1).find((y) => y) ?? "")) || (/^(?:ponavljajoc|avtomatsk|samodejn|recurring|repeating|scheduled|automated)/.test(x) && /^(?:nalog|opravil|opomnik|budilk|alarm|task|job|check|reminder|alert)/.test(w[i + 1] ?? "")));
  return r > 0 && w.slice(Math.max(0, r - 5), r).some((x) => RUTINA_UKAZI.has(x)) && !w.slice(0, r).some((x) => VPRASALNICE.has(x) || /^(?:ne|don't|never)$/.test(x));
}

/**
 * Obdobje kot predmet racunanja: »seštej vsak mesec iz tabele«, »povzemi klice od ponedeljka do petka«, »preštej klice vsak dan v novembru«.
 * Odstrani ga iz odseka, ker ni urnik; ob uri ali delu dneva (»vsak dan ob 7h seštej ...«) ostane.
 */
function brezPredmeta(o: Odsek): void {
  if (o.cl.some((c) => c.v === "U")) return;
  const zDelom = o.cl.some((c) => c.v === "D" || (c.v === "N" && c.moc > 0));
  const iv = o.cl.findIndex((c) => RACUNSKI.has(beseda(c)));
  // »naredi kopijo od ponedeljka do petka«: razpon dni za predmetom je lahko urnik ali obdobje predmeta
  const zaPredmetom = (i: number): boolean => o.cl.slice(0, i).filter((x) => x.v === "b" && !MASILA.has(x.b)).length > 1;
  const podatki = iv >= 0 && o.cl.some((c, i) => i > iv && S_CASOM.test(beseda(c)));
  o.cl = o.cl.map((c, i) => (c.v === "P" && c.obseg && zaPredmetom(i) && (zDelom || !podatki) ? { v: "P", p: { kaj: "neznano" } } : c));
  if (iv < 0) return;
  const strogo = /^(?:sestej|prestej|izracunaj|primerjaj|nastej|sum|count|compare|total)$/.test(beseda(o.cl[iv]));
  o.cl = o.cl.filter((c, i) => {
    if (c.v !== "P" || i < iv) return true;
    const tik = o.cl.slice(iv + 1, i).every((x) => x.v !== "b" || MASILA.has(x.b));
    const naprej = o.cl[i + 1];
    const predmet = strogo && tik && c.p.kaj !== "interval" && (!naprej || /^(?:iz|v|na|za|po|posebej|from|in|of|for|separately)$/.test(beseda(naprej)));
    return !((c.obseg && !tik) || c.preteklo || predmet);
  });
}

/**
 * Ponavljanje na koncu odvisnega stavka: »povej, koliko porabim vsak dan« je pripoved, »preveri, ali je strežnik dosegljiv vsak dan ob 7h«
 * pa je lahko urnik. Glagol navade odloci za pripoved, »je« ali preteklik ob ukazu je vprasanje; besedilo za drugega (»sporoči, da ...«) ni nikoli.
 */
function repOdvisnega(o: Odsek, prej: Odsek | undefined, en: boolean): boolean {
  const i = o.cl.map((c) => c.v === "P").lastIndexOf(true);
  const p = o.cl[i];
  if (p?.v !== "P" || p.preteklo || p.obUri || (p.sled && !(/^(?:ali|ce|if|whether)$/.test(o.odvisni) && ima(o, /^(?:je|deluje|dela|tece|is|works)$/))) || ((p.obseg || p.vObdobju) && !o.cl.some((c) => c.v === "U" || c.v === "D" || (c.v === "N" && c.moc > 0))) || /^(?:da|naj|npr|eg|asking|telling|saying|reminding)$/.test(o.odvisni) || (!(p.vsakic && /^(?:ali|ce|if|whether)$/.test(o.odvisni)) && o.cl.slice(i + 1).some((c) => c.v === "b" && !MASILA.has(c.b) && !/^(?:\d.*|or)$/.test(c.b)))) return false;
  if (o.odvisni === "that" && prej && ima(prej, /^(?:message|mail|email|note|text|sms|tell|say|write|inform|announce|know|reply|answer|respond|confirm|mention|explain)$/)) return false;
  if (OZIRALNI.test(o.odvisni) && (!o.cl.some((c) => c.v === "U") || ima(o, /^(?:open|closed|available|odprt\p{L}*|zaprt\p{L}*)$/u))) return false; // »gym that is open every day at 7«
  const w = besede(o);
  if (en) return w.some((x) => /^(?:is|are|was|were|did|has|have|had)$|[^e]ed$/.test(x.b));
  const obl = oblike(w);
  if (VPRASALNICE.has(o.odvisni) && w.some((x) => VEZI.has(x.b)) && w.some((x) => /[aeiou]l[aio]?$/.test(x.b))) return false; // »kdaj sem vstal vsak dan«
  // stanje (»deluje«) je lahko preverba po urniku, navada (»se naredi«) pa ne
  const stanje = (b: string): boolean => /^(?:ali|ce)$/.test(o.odvisni) && /^(?:deluje|dela|tece|obstaja|manjka|odziva|odgovarja)$/.test(b);
  return !w.some((x, k) => !VEZI.has(x.b) && !stanje(x.b) && /[13d]/.test(obl[k]!));
}

/** Ukazi, ki berejo in porocajo lastniku; seznam je zaprt: vsak drug glagol, tudi neznan, je sprememba. */
const BERE = /^(?:pregle|povz|preber|beri(?:te)?$|prever|pogle|glej|pove|poroca|sporoc|obvest|opozor|opomn|prestej|sestej|izracunaj|primerjaj|najd|poisc|isci|pokaz|prikaz|izpis|nastej|ocen|analizir|spremlja|nadzir|razlozi|opis|izmer|javi)/;
const BERE_EN = /^(?:check|review|read|summari[sz]e|tell|report|list|show|count|compare|find|search|look|scan|analy[sz]e|inspect|monitor|watch|notify|alert|remind|warn|inform|let|give|say|describe|explain|see|verify|calculate|compute|sum|estimate|track|examine|measure|ping)$/;
/** Naslov brez glagola: »pregled pošte«, »summary of my inbox«. */
const BERE_IME = /^(?:pregled|povzet|porocil|seznam|obvestil|opomnik|preverb|preverjanj|analiz|stanj|summary|overview|digest|briefing|list|report|reminder|status|news)/;
/** »v smeti«, »v arhiv« (tozilnik), »proč«: premik tudi brez glagola. */
const PREMIK = /(?<!\p{L})(?:v|na|med)\s+(?:smeti|kos|arhiv|smetnjak|odpad)(?!\p{L})|(?<!\p{L})(?:to|into|in)\s+(?:the\s+)?(?:trash|bin|archive|garbage)(?!\p{L})/u;
/** Samostalniki, ki imajo koncnico velelnika (»novosti«, »stvari«, »poti«) ali dejanja (»stanje«, »vprašanja«). */
const NI_UKAZ = /(?:osti|stvari|strani|poti|vesti|luci|reci|noci|misli|napovedi|zadevi|pisemi)$|^(?:maili?|emaili?|dnevi|meseci|zneski|racuni|dokumenti|projekti|stroski|podatki|izpiski|sestanki|dogodki|clanki|dopisi|pdfi)$/;
const NI_DEJANJE = /^(?:stanj|vprasanj|mnenj|srecanj|predavanj|znanj|zivljenj|zdravj|vremen|podjetj|dogajanj|gibanj|izobrazevanj|narocanj|preverjanj|branj|stetj|iskanj|spremljanj|obvescanj|opozarjanj|primerjanj|porocanj|povzemanj|merjenj|nadzorovanj|tveganj|naslednj|zadnj|prednj|danasnj|jutranj|sosednj|manj|vecj|sprednj|notranj|zunanj|srednj|posojil)/;
/** Beseda za neznanim angleskim glagolom (»purge it«, »declutter my desktop«). */
const PREDMET_EN = /^(?:it|them|the|my|our|all|any|old|up|out|away|off|down|this|that|these|those|every|each|unused|duplicates?|empty|stale|temp\p{L}*)$/u;
/**
 * Stavek samo bere in poroca lastniku. Zaprti svet: vsi ukazi so z zgornjih seznamov; drug ali neznan glagol (»sprazni«, »odloži v arhiv«, »znebi se«,
 * »purge it«), dejanje (»brisanje dvojnikov«) in premik v smeti so sprememba, sporocilo komu drugemu (»sporoči Ani«) pa zunanje delo.
 */
export function samoBere(besedilo: string): boolean {
  const cilj = ciljIzUkazaZagona(besedilo);
  const { cl, en } = casovniCleni(cilj);
  if (PREMIK.test(brezStresic(cilj))) return false;
  const bere = en ? BERE_EN : BERE;
  const jeNaj = cl.findIndex((c) => beseda(c) === "naj");
  let bral = false;
  /** Deli med vejicami, vezniki in cenom casa: v vsakem je lahko nov ukaz. */
  const deli: Beseda[][] = [[]];
  for (const c of cl) {
    if (c.v !== "b") { if (deli.at(-1)!.length) deli.push([]); continue; }
    if (/^(?:in|ter|pa|ali|nato|potem|and|then|or|but|plus)$/.test(c.b)) { deli.push([]); continue; }
    deli.at(-1)!.push(c);
  }
  for (const [d, del] of deli.entries()) {
    const w = del.filter((x) => !(MASILA.has(x.b) && x.b !== "ne") && !/^(?:§|please|also|just|me|us|only|naj|se|si)$/.test(x.b) && !(PRISLOV.test(x.b) && !(/^(?:u|d)$/.test(oblika(x.b, x.s)))));
    for (const [i, x] of w.entries()) {
      const [prej, za] = [w[i - 1]?.b ?? "", w[i + 1]?.b ?? ""];
      const f = en ? "" : oblika(x.b, x.s);
      const poNaj = jeNaj >= 0 && cl.indexOf(x) > jeNaj && f === "3";
      const zaPredlogom = [prej, w[i - 2]?.b ?? ""].some((p) => PREDLOGI.has(p));
      if (bere.test(x.b) || (i === 0 && BERE_IME.test(x.b))) {
        if (!en && (jeUkazna(f) || poNaj) && PREDAJNI.has(x.b) && w[i + 1]?.velika) return false; // »sporoči Ani«
        bral = true;
        continue;
      }
      if (en) {
        if (UKAZI_EN.has(x.b) && (i === 0 || /^(?:to|not)$/.test(prej))) return false;
        if (i === 0 && !x.velika && !PREDLOGI.has(x.b) && !PODREDNI.has(x.b) && !VPRASALNICE.has(x.b) && (PREDMET_EN.test(za) || (d === 0 && !bral)) && !PREDMET_EN.test(x.b) && !/^(?:new|if|is|are|there|what|how|with|its|his|her|their|your)$/.test(x.b)) return false;
        continue;
      }
      if (jeUkazna(f) || poNaj) return false;
      if (/(?:[aeiu]nj[aeiu]|itev|itv[aeio]|brisanj\p{L}*)$/u.test(x.b) && !NI_DEJANJE.test(x.b) && !zaPredlogom) return false; // »in brisanje dvojnikov«
      // neznana beseda s koncnico velelnika na zacetku ali koncu dela (»počedi mapo«, »stare datoteke počedi«)
      if (!f && !x.velika && (i === 0 || i === w.length - 1) && /(?:[^aeiou]i|ite|[aeu]j|jte)$/.test(x.b) && x.b.length > 3 && !NI_UKAZ.test(x.b) && !zaPredlogom) return false;
    }
  }
  return bral;
}

const ZAIMEK = /^(?:to|tole|tega|isto|enako|this|it|that|same)$/;
/** Ukaz, ki predmeta ne pove (»ponovi to vsak dan ob 7«, »zdaj pa to naredi ti«): na kaj se zaimek nanasa, rutina ne ve. */
function samoZaimek(cl: readonly Clen[], en: boolean): boolean {
  const w = cl.filter((c): c is Beseda => c.v === "b" && /^[\p{L}\d§]/u.test(c.b));
  const ukaz = (x: Beseda | undefined): boolean => !!x && !!(en ? UKAZI_EN.has(x.b) : oblika(x.b, x.s));
  return w.some((x) => ZAIMEK.test(x.b)) && w.every((x, i) => ZAIMEK.test(x.b) || MASILA.has(x.b) || PREDLOGI.has(x.b) || PRISLOV.test(x.b) || /^(?:the|want|to|you|i)$/.test(x.b) || (ukaz(x) && !(en && ukaz(w[i - 1])))); // »check mail« ima predmet
}

/**
 * Kaj lastnik hoce ponavljati. narocilo: besedilo je ze samo po sebi opis ponavljanja (tok n8n, obrazec rutine), zato ni treba, da je ukaz.
 */
export function razumiPonavljanje(besedilo: string, { narocilo = false }: { narocilo?: boolean } = {}): Razumevanje {
  if (UKAZ_ENKRAT_RE.test(besedilo)) return { izid: "ni", cas: false };
  const { cl, en } = casovniCleni(brezStetja(ciljIzUkazaZagona(besedilo)));
  const ni: Razumevanje = { izid: "ni", cas: cl.some((c) => c.v === "U" || c.v === "D" || c.v === "N") };
  const rutina = narocaRutino(cl);
  // »ustvari rutino vsak dan ob 7h«: KAJ naj se ponavlja, ni povedano (shranjena bi vsak dan ustvarjala rutino)
  const imaNalogo = cl.some((c) => c.v === "b" && /^[\p{L}\d]/u.test(c.b) && ![MASILA, PREDLOGI, RUTINA_UKAZI].some((m) => m.has(c.b)) && !BREZ_NALOGE.test(c.b));
  if (rutina && !imaNalogo) return VPRASANJE;
  const { od, vprasalne } = odseki(cl, en, rutina);
  if (narocilo && od[0] && OZIRALNI.test(od[0].odvisni)) od[0].odvisni = ""; // »ustvari n8n tok, ki vsak dan ...«
  const glavni = od.filter((o) => !o.odvisni);
  // »tedensko poročilo« brez ure ni ponavljanje, »jutri zjutraj in zvečer« pa dve enkratni izvedbi
  const vPovedi = (o: Odsek, je: (c: Clen) => boolean): boolean => glavni.some((x) => x.poved === o.poved && x.cl.some(je));
  const druga = (o: Odsek): boolean => oblike(besede(o)).includes("2") || ima(o, /^(?:bos|boste|si|ste|you)$/);
  const obDogodku = (o: Odsek): boolean => od.some((x) => x.poved === o.poved && (/^(?:ko|kadar|kadarkoli|preden|when|before|after)$/.test(x.odvisni) || (/^(?:ce|if)$/.test(x.odvisni) && od.indexOf(x) < od.indexOf(o))) && !druga(x)); // »če strežnik pade, me vedno obvesti«
  const brez = new Map(glavni.map((o) => [o, { ure: !vPovedi(o, (c) => c.v === "U"), casa: !vPovedi(o, (c) => c.v === "U" || c.v === "D" || c.v === "N") && !obDogodku(o), enkrat: vPovedi(o, (c) => c.v === "N" && !!c.enkrat) }]));
  const uraKjerKoli = od.some((x) => x.cl.some((c) => c.v === "U"));
  for (const o of glavni) o.cl = o.cl.flatMap((c): Clen[] => (c.v === "P" && ((c.obUri && brez.get(o)!.ure) || (c.obCasu && brez.get(o)!.casa && !(c.napaka && uraKjerKoli)) || (c.sled && brez.get(o)!.enkrat)) ? (c.izvor ?? []).map(({ b, s }) => ({ v: "b", b, s })) : [c]));
  if (!rutina) for (const o of glavni) brezPredmeta(o);
  const narave = new Map(glavni.map((o): [Odsek, Narava] => {
    const poved = od.filter((x) => x.poved === o.poved);
    if (!vprasalne.has(o.poved) && o.cl.some((c) => c.v === "P" && c.naroceno) && !ima(o, /^(?:ne|nikar|nikoli|don't|not|never|no)$/)) return [o, "ukaz"];
    return [o, (en ? naravaEn : naravaSl)(o, {
      prvi: poved[0] === o, vprasalna: vprasalne.has(o.poved), vljudna: poved.some((x) => ima(x, /^(?:lahko|prosim|bi|please)$/)), ura: poved.some((x) => x.cl.some((c) => (c.v === "U" && c.jasna) || (c.v === "P" && c.p.kaj === "interval"))),
      zDa: poved[poved.indexOf(o) + 1]?.prosnja === true && !imaP(poved[poved.indexOf(o) + 1]!),
    })];
  }));
  const narava = (o: Odsek): Narava => {
    const n = narave.get(o) ?? "neznano";
    return (narocilo || rutina) && n !== "prazen" ? "ukaz" : n;
  };

  // »ustavi vsakodnevni opomnik«: pridevnik imenuje obstojece ponavljanje
  const obstojece = (o: Odsek): boolean => {
    const i = o.cl.findIndex((c, k) => /^(?:opomnik|budilk|rutin|reminder|routine)/.test(beseda(c)) && o.cl.slice(0, k).some((x) => ODSTRANI.test(beseda(x))));
    return o.cl.every((c, k) => c.v !== "P" || (c.obrobno && !c.sled) || (i >= 0 && k > i)); // »izklopi opomnik ob petkih ob 8h«
  };
  // angleski »check« je lahko tudi samostalnik (»a daily mail check«)
  const ureja = (o: Odsek): boolean => (en ? UREDI.test(besede(o).find((x) => !MASILA.has(x.b))?.b ?? "") : ima(o, UREDI));
  const sP = glavni.filter((o) => imaP(o) && !((ima(o, ODSTRANI) && obstojece(o)) || (ureja(o) && o.cl.every((c) => c.v !== "P" || (c.obrobno && !c.sled)))));
  /** Ponavljanje, ki ga pove odvisni stavek ali pripoved pred ukazom: »kadar pride račun, me obvesti«, »..., zdaj pa to naredi ti«. */
  const izOkolice = (): boolean => {
    const ukazi = glavni.filter((o) => narava(o) === "ukaz");
    const velelnik = (o: Odsek): boolean => en || o.prosnja || oblike(besede(o)).some((f) => jeUkazna(f) || f === "2"); // »lahko, kadar dežuje, preveriš pošto?«
    const sUro = (o: Odsek): boolean => o.cl.some((c) => c.v === "U");
    // »if it rains every day at 7 check the folder«: velelnik tik za casom v pogojnem stavku; »while I am away water the plants at 7«
    if (en && !ukazi.length && od.some((o) => o.odvisni && o.cl.some((c, i) => c.v !== "b" && o.cl.slice(0, i + 1).some((x) => x.v === "P") && UKAZI_EN.has(beseda(o.cl[i + 1]))))) return true;
    if (en && !ukazi.length && od.some((o) => TRAJANJE.test(o.odvisni) && sUro(o) && besede(o).slice(2).some((x) => UKAZI_EN.has(x.b)))) return true;
    return ukazi.some((u) => vPovedi(u, (c) => c.v === "N" && !!c.trajno) && vPovedi(u, (c) => c.v === "U")) || ukazi.some((u) => od.some((o, i) => {
      if (o.poved === u.poved && TRAJANJE.test(o.odvisni) && (sUro(u) || sUro(o))) return true; // »ob 7h zalij rože, dokler sem na dopustu«
      if (o.odvisni && (repOdvisnega(o, od[i - 1], en) || (o.poved === u.poved && /^(?:ko|kadar|preden|when|before|after)$/.test(o.odvisni) && velelnik(u) && imaP(o) && !druga(o)))) return true; // »ko se vsako jutro usedem za mizo, mi preberi koledar«
      if (o.poved === u.poved && velelnik(u) && (/^kadar(?:koli)?$/.test(o.odvisni) || (narava(o) === "pripoved" && o.cl.some((c) => c.v === "P" && c.vsakic)))) return !druga(o);
      return imaP(o) && i < od.indexOf(u) && o.poved >= u.poved - 1 && samoZaimek(u.cl, en);
    }));
  };
  if (!sP.length) return rutina || izOkolice() ? VPRASANJE : ni; // »ustvari rutino za preverjanje pošte«: urnik manjka
  const ukazni: Odsek[] = [];
  let neznano = false;
  let brezNaloge = false;
  for (const o of sP) {
    const n = narava(o);
    const sosedje = glavni.filter((x) => x !== o && x.poved === o.poved && narava(x) !== "prazen");
    const naslov = n === "neznano" && o.naslov && !ima(o, DOGODKI); // »Prva stvar vsako jutro ob 6h: preveri strežnik«
    if (n === "ukaz") ukazni.push(o);
    else if (n === "prazen" || (naslov && sosedje.some((x) => narava(x) === "ukaz"))) {
      if (naslov) narave.set(o, "prazen");
      const ukaz = sosedje.find((x) => narava(x) === "ukaz") ?? (sosedje.length ? undefined : [o.poved - 1, o.poved + 1].map((n) => glavni.find((x) => x.poved === n && narava(x) === "ukaz")).find((x) => x)); // »Preveri pošto. Vsak dan ob 7h.«
      if (ukaz) ukazni.push(o, ukaz);
      // »every Friday at 3 pm unless it is a holiday send ...«: ukaz se skriva v odvisnem stavku
      else if (!sosedje.length && !o.cl.some((c) => c.v === "P" && c.vsakic)) od.some((x) => x.poved === o.poved && x.odvisni) && o.cl.some((c) => c.v === "U") ? (neznano = true) : (brezNaloge = true);
      else neznano ||= sosedje.some((x) => narava(x) === "neznano");
    } else if (n === "neznano" && !o.poDvopicju && !(o.cl.every((c) => c.v !== "P" || c.sled) && (ima(o, OB_DOGODKU_LASTNOST) || (!en && o.cl.some((c) => c.v === "P" && c.leUkaz) && !sosedje.some((x) => narava(x) === "ukaz") && !besede(o).some((x) => /[^s]i(?:te)?$/.test(x.b) && !PREDLOGI.has(x.b) && !oblika(x.b, x.s))) || (brez.get(o)!.ure && o.cl.every((c) => c.v !== "P" || c.obrobno))))) { // »ob zagonu napaka 403«
      // »preveri pošto, koledar in vreme vsak dan ob 7h«: nastevanje za ukazom je njegov del
      const prej = glavni.slice(0, glavni.indexOf(o)).filter((x) => x.poved === o.poved && narava(x) !== "neznano").at(-1);
      if (prej && narava(prej) === "ukaz" && !DOGODKI.test(beseda(o.cl[o.cl.findIndex((c) => c.v === "P") - 1]))) ukazni.push(prej, o);
      else neznano = true;
    }
  }
  // »vsak dan ob 7h gremo na sprehod, opomni me ob 6.45« (ali »uro prej«): opomnik za dogodek, ki se ponavlja; »opomni me jutri« je enkraten
  const opomni = glavni.find((o) => o.cl.some((c) => OPOMNI.has(beseda(c))) && narava(o) === "ukaz" && !o.cl.some((c) => c.v === "N" && c.moc !== 1 && !c.odmik));
  if (!ukazni.length && opomni && sP.some((o) => !o.poDvopicju && o.poved <= opomni.poved && o.poved >= opomni.poved - 1)) return VPRASANJE;
  if (!ukazni.length) return neznano || izOkolice() ? { izid: "vprasanje", nejasno: true } : brezNaloge ? { izid: "vprasanje", brezNaloge, ...(cl.some((c) => c.v === "U") ? {} : { odlomek: true }) } : ni;
  if (samoZaimek(cl, en)) return { izid: "vprasanje", brezNaloge: true };
  // »dodaj v urnik matematiko ob ponedeljkih ob 7h«: ponavlja se vnos, ne delo
  if (ukazni.some((o) => ima(o, /^(?:dodaj|vpisi|vnesi|vstavi|zapisi|add|put|enter|insert)$/) && ima(o, /^(?:koledar|urnik|rokovnik|calendar|timetable|planner)/))) return VPRASANJE;
  const povedi = new Set(ukazni.map((o) => o.poved));
  if (glavni.some((o) => povedi.has(o.poved) && narava(o) === "ni" && ima(o, /^(?:pozabi|preklici)$/))) return VPRASANJE; // »... zdaj ga pozabi«
  // vsak cas zunaj ukaza je drug urnik, izjema ali omejitev (»Ob vikendih ne.«, »Vsak petek ob 9h.«, »Ob 8h pa preberi novice.«); iz pripovedi
  // stejeta samo ponavljanje in omejitev, ki sledita ukazu (»..., začenši z jutrišnjim dnem«, »V petek grem na dopust.«)
  const zona = glavni.filter((o) => povedi.has(o.poved) && narava(o) !== "pripoved" && narava(o) !== "ni");
  const prvi = Math.min(...ukazni.map((o) => glavni.indexOf(o)));
  const izven = (o: Odsek): boolean => o.cl.some((c, i) => (narava(o) !== "pripoved" ? c.v !== "b" && !(c.v === "N" && c.moc === 0 && !(narava(o) === "ukaz" && omejuje(o, i))) && !(c.v === "P" && c.sled && c.obrobno) : glavni.indexOf(o) > prvi && (c.v === "P" || (c.v === "N" && c.moc === 2))));
  if (glavni.some((o) => !zona.includes(o) && !o.poDvopicju && izven(o))) return VPRASANJE;
  // drugi ukaz s svojim trenutkom: »... in ko pridem domov prižgi luč«, »... . Preden grem spat, ugasni luč«; »ko končaš, mi pošlji povzetek« je zaporedje
  const ukazi = od.filter((o) => !o.odvisni && narava(o) === "ukaz");
  const mesto = (o: Odsek): number => od.indexOf(o);
  if (od.some((t) => TRENUTEK.test(t.odvisni) && mesto(t) > mesto(ukazi[0]!) && !druga(t) && !ima(t, ZAPOREDJE) && ukazi.slice(1).some((u) => u.poved === t.poved && (mesto(u) > mesto(t) || !u.cl.some((c) => PREDAJNI.has(beseda(c))))))) return VPRASANJE;
  const r = razberiUrnik(zona, od, narava);
  return r.izid === "urnik" && zona.some((o) => neprebranCas(o, en)) ? VPRASANJE : r;
}
