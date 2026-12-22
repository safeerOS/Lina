/**
 * EDINO mesto, kjer se zakrijejo skrivnosti v besedilu z zaslona (pregled 0.2.64, 22. 12. 2026). Drevo okna gre skozenj takoj, ko ga pomocnik
 * vrne (upravljanje-zaslona.server.ts pomocnik, varovalo-slike.server.ts), zato surovega besedila druga koda nima: model, vprasanje, potek,
 * telefon, dnevnik in orodja dobijo isto, zakrito obliko. Naslov okna (surov je potreben za prepoznavo) in drugo besedilo zakrije `kratko`.
 * Vzorci: varovala agentov (kljuci, kartice, IBAN, geslo:), dodano pa je, kar je na zaslonu pogosto: besede med oznako in
 * vrednostjo (»Geslo za WiFi: ...«), PIN, enkratne kode in vrednost v sosednjem elementu. Istost elementa z zakritim imenom ali vsebino pove
 * odtis (nikoli ne gre ven). Komentarji brez sumnikov.
 */
import { createHmac, randomBytes } from "node:crypto";
import { vidniZnaki } from "./claude-naloge.ts";
import { zakrijZaPosiljanje } from "./varovala-agentov.ts";

/** Oznake namesto skrivnosti; iste pozna pomocnik (ZAKRITO v scripts/lina-atspi.py). */
const OZNAKE = String.raw`\[(?:zakrito|zakrit zasebni kljuc|KLJUC|GESLO|KARTICA|IBAN)\]`;
/** Besedilo z oznako: skrivnosti model ne pozna, zato tega ne sme vpisati. */
export const imaZakrito = (s: string): boolean => new RegExp(OZNAKE).test(s);

/** Cirilske in grske crke, ki so na zaslonu enake latinskim (vsaka na svojem mestu). */
const PODOBNE = "аеорсухіјѕԁһӏкАВЕКМНОРСТУХІЈЅӀαοινκρυΑΒΕΖΗΙΚΜΝΟΡΤΥΧ", LATINSKE = "aeopcyxijsdhlkABEKMHOPCTYXIJSIaoivkpuABEZHIKMNOPTYX";
const DRUGA_PISAVA = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;
/** Besedilo za primerjavo z oznakami, enako dolgo: beseda, ki je samo videti latinska (»Geslo« s cirilicnim »e«), v latinici; ruske in grske ostanejo. */
export const poenoti = (s: string): string =>
  !DRUGA_PISAVA.test(s) ? s : s.replace(/\p{L}+/gu, (b) => ([...b].every((z) => !DRUGA_PISAVA.test(z) || PODOBNE.includes(z)) ? [...b].map((z) => LATINSKE[PODOBNE.indexOf(z)] ?? z).join("") : b));

const PRED = String.raw`(?<![\p{L}\p{N}_])`;
const GESLO = String.raw`(?:gesl\p{L}*|lozink\p{L}*|pass(?:word|phrase|code|wort|wd)s?|pwd|mot de passe|contrase[nñ]a|parol\p{L}{0,3}|kennwort|парол\p{L}{0,3}|wi-?fi key|pin|puk|cvv2?|cvc2?|otp|(?:obnovitven|licen[cč]n|aktivacijsk|zasebn|skrivn)\p{L}* klju[cč]\p{L}*|(?:recovery|product|licen[cs]e|activation|private|secret|api|access) key|(?:access |api |auth )?token|[zž]eton\p{L}{0,3})`;
const KODA = String.raw`(?:(?:varnostn|enkratn|potrditven|prijavn|aktivacijsk|preveritven|dostopn|vstopn|obnovitven)\p{L}* (?:kod\p{L}*|[sš]tevilk\p{L}*)|(?:security|verification|access|login|one-time|recovery|confirmation|authentication) code|(?:kod[ao]|code) (?:za|for) (?:prijav|potrd|prever|dostop|vstop|ponastav|aktiv|alarm|vrat|login|verif|sign|access|reset)\p{L}*(?: [^\s:=]{1,24}){0,3}|(?<=(?:^|[\n.;,:!?(]|(?:va[sš]a|tvoja|moja|nova|your|sms))[ \t]*)(?:kod[ao]|code))`; // »Postna koda«, »QR koda« nista skrivnost
const BESEDE = String.raw`(?:[ \t]+[^\s:=]{1,24}){0,5}`;
/** Besede, ki so oznaka skrivnosti samo tik pred »:« ali »=« (»Ključne besede: ...« in »Tajnica: ...« nista). */
const TIK_PRED = String.raw`(?:tajno|secret|klju[cč]|ключ)`;
const jeVrednost = (v: string) => (/\d/.test(v) && /\p{L}/u.test(v)) || (v.length >= 4 && (/\d/.test(v) || /[^\p{L}\p{N}_.-]/u.test(v.replace(/[.,;!?)]+$/, ""))));
/** Vzorec in koliko znakov zadetka ostane na zacetku (oznaka) in na koncu; med njima je skrivnost. null: zadetek ni skrivnost. */
const VZORCI: [RegExp, (...d: string[]) => [number, number] | null][] = [
  // »Geslo za WiFi: X«: prva beseda; ce sama ni videti kot geslo, je lahko geslo iz vec besed (do 4, do locila ali naslednje oznake)
  [new RegExp(`${PRED}((?:${GESLO}${BESEDE}|${TIK_PRED})[ \\t]*[:=][ \\t]*)(\\S+)((?:[ \\t]+[^\\s:]+(?![^\\s]*:)){0,3})`, "giu"), (oznaka, v, se) => [oznaka!.length, jeVrednost(v!) || /[.,;!?)]$/.test(v!) ? se!.length : 0]],
  [new RegExp(`${PRED}((?:${GESLO}${BESEDE}|tajno|secret)[ \\t]+(?:je|is)[ \\t]+)(\\S+)`, "giu"), (oznaka, v) => (jeVrednost(v!) ? [oznaka!.length, 0] : null)],
  // oznaka v svoji vrstici, vrednost v naslednji
  [new RegExp(`((?:^|\\n)[^\\n:]{0,30}?${PRED}(?:(?:${GESLO}|${KODA})[^\\n:]{0,30}:?|${TIK_PRED}[ \\t]*:)[ \\t]*\\n[ \\t]*)(\\S{4,64})(?=[ \\t]*(?:\\n|$))`, "giu"), (oznaka, v) => (jeVrednost(v!) ? [oznaka!.length, 0] : null)],
  // enkratna koda: »Koda: 991827«, »Vasa koda za prijavo je 991 827«, »991827 je vasa koda«; »Koda izdelka: 8812« ostane
  [new RegExp(`${PRED}(${KODA}[ \\t]*(?:[:=]|je|is)[ \\t]*)((?:[A-Z]-)?\\d(?:[ -]?\\d){3,7})(?![\\p{L}\\p{N}])`, "giu"), (oznaka) => [oznaka!.length, 0]],
  [/(?<![\p{L}\p{N}])\d(?:[ -]?\d){3,7}(?= (?:je|is) (?:va[sš]a|tvoja|your)[^.\n]{0,40}(?:kod|code|pin))/giu, () => [0, 0]],
];
/** Vzorec isce v poenoteni pisavi, zakrije pa izvirno besedilo (mesta so ista). */
const zakrijPoVzorcu = (s: string, [re, f]: (typeof VZORCI)[number]): string => {
  let ven = "", kje = 0;
  for (const m of poenoti(s).matchAll(re)) {
    const ostane = f(...m.slice(1));
    if (!ostane) continue;
    ven += `${s.slice(kje, m.index + ostane[0])}[zakrito]`;
    kje = m.index + m[0].length - ostane[1];
  }
  return ven + s.slice(kje);
};
const cisti = (s: string) => s.normalize("NFKC").replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}￼]/gu, "");
/** Besedilo z oznakami namesto skrivnosti; brez skrivnosti nespremenjeno (tudi znaki, ki bi jih ciscenje spremenilo). */
export function zakrijZaslon(s: string): { besedilo: string; zakrito: boolean } {
  const c = cisti(s), b = VZORCI.reduce(zakrijPoVzorcu, zakrijZaPosiljanje(c).besedilo);
  return b === c ? { besedilo: s, zakrito: false } : { besedilo: b, zakrito: true };
}

/** Besedilo z zaslona za izpis v eni vrstici: brez skrivnosti in nevidnih znakov, odrezano samo z oznako »…«. */
export function zaIzpis(s: unknown, n: number): string {
  const b = zakrijZaslon(vidniZnaki(String(s ?? ""))).besedilo.replace(/\s+/g, " ").trim();
  return b.length > n ? `${b.slice(0, n - 1)}…` : b;
}

/** Zakrit del [od, do) besedila `s`, ki ima okoli dela se okolico: rob, ki bi padel v skrivnost, se pomakne pred njo (oznaka ostane cela). */
function del(s: string, od: number, do_: number): { besedilo: string; zakrito: boolean } {
  const z = zakrijZaslon(s);
  if (!z.zakrito) return { besedilo: s.slice(od, do_), zakrito: false };
  const c = cisti(s);
  const rob = (kje: number): number => {
    for (let p = kje; p > 0; p--) {
      const a = zakrijZaslon(c.slice(0, p)).besedilo;
      if (z.besedilo.startsWith(a)) return a.length;
    }
    return 0;
  };
  return { besedilo: z.besedilo.slice(rob(cisti(s.slice(0, od)).length), rob(cisti(s.slice(0, do_)).length)), zakrito: true };
}

export type Vozlisce = Record<string, unknown>;
/** Del daljsega besedila: od katerega do katerega znaka in koliko je vseh. */
export type DelBesedila = { od: number; do: number; vseh: number };
const KLJUC = randomBytes(32);
const odtis = (x: unknown) => createHmac("sha256", KLJUC).update(JSON.stringify(x) ?? "").digest("hex").slice(0, 16);
/** Element, ki je samo oznaka (»Geslo:«, »PIN«): vrednost je v naslednjem elementu. */
const SAMO_OZNAKA = new RegExp(`^(?:[^\\s:]+ )?(?:(?:${GESLO}|${KODA})(?: [^\\s:?]+){0,4} ?:?|${TIK_PRED} ?:)$`, "iu");
/** Ime polja, ki je oznaka skrivnosti (»Parola«): vrednost je vsebina polja. */
const IME_SKRIVNOSTI = new RegExp(`^(?:[^\\s:]+ )?(?:${GESLO}(?: [^\\s:?]+){0,4}|${TIK_PRED}) ?:?$`, "iu");
const VLOGE_VREDNOSTI = /^(?:label|static|paragraph|section|heading|list item|table cell|description value|text|entry|block quote)$/;

/**
 * Vozlisca pomocnika brez skrivnosti: ime, besedilo in konec so deli za prikaz (imeDel in besediloDel pri daljsih), `zakrito` je odtis surovega
 * imena in besedila, kadar je kaj zakrito, `vsebina` pa odtis vsebine polja. Okolice in izrezi pomocnika ne gredo naprej.
 */
export function zakrijVozlisca(vozlisca: readonly Vozlisce[]): Vozlisce[] {
  let oznaka = false;
  return vozlisca.map((e) => {
    const { imeIzrez, besediloIzrez, ...n } = e;
    let zakrito = false;
    const daj = (kljuc: "ime" | "besedilo", izrez: unknown) => {
      const s = e[kljuc];
      if (typeof s !== "string") return;
      const [a, b, od, vseh] = Array.isArray(izrez) && izrez.length === 4 && izrez.every(Number.isInteger) ? (izrez as [number, number, number, number]) : [0, s.length, 0, s.length];
      const d = del(s, a, b);
      n[kljuc] = d.besedilo;
      zakrito ||= d.zakrito;
      if (b - a < vseh) n[`${kljuc}Del`] = { od, do: od + b - a, vseh } satisfies DelBesedila;
    };
    daj("ime", imeIzrez);
    daj("besedilo", besediloIzrez);
    if (typeof e.konec === "string") n.konec = del(e.konec, Math.max(0, e.konec.length - 60), e.konec.length).besedilo;
    const eno = (x: unknown) => String(x ?? "").replace(/\s+/g, " ").trim();
    const napis = eno((n.ime as string)?.trim() || n.besedilo), polje = Array.isArray(e.stanje) && e.stanje.includes("urejljivo");
    if (polje && n.besedilo && IME_SKRIVNOSTI.test(poenoti(eno(n.ime)))) {
      zakrito = true;
      n.besedilo = "[zakrito]";
      delete n.konec;
    } else if (oznaka && VLOGE_VREDNOSTI.test(String(e.vloga)) && !(Array.isArray(e.dejanja) && e.dejanja.length)) {
      const v = String((polje ? n.besedilo : napis) ?? "").trim();
      // kratko besedilo ob oznaki je lahko geslo iz vec besed: raje zakrito pojasnilo kot vidno geslo
      if (v && v.length <= 64 && !SAMO_OZNAKA.test(v)) {
        zakrito = true;
        if (polje) n.besedilo = "[zakrito]", delete n.konec;
        else if (String(n.ime ?? "").trim()) n.ime = "[zakrito]", delete n.besedilo;
        else n.besedilo = "[zakrito]";
      }
    }
    oznaka = SAMO_OZNAKA.test(poenoti(napis));
    return zakrito ? { ...n, zakrito: odtis([e.ime, e.besedilo, e.vsebina]) } : n;
  });
}

/**
 * Zacetek imena ali besedila elementa (najvec `n` znakov) in koliko znakov do konca celote manjka; `do` je mesto, od koder se bere naprej. Oznaka
 * ni dolga kot skrivnost, zato mesta reza v zakritem besedilu ni mogoce izracunati: bere se znova od zacetka dela (pogledan element ni odrezan).
 */
export function zacetekBesedila(e: { [k: string]: unknown }, kljuc: "ime" | "besedilo", n: number): { besedilo: string; manjka: number; do: number } {
  const s = String(e[kljuc] ?? ""), d = e[`${kljuc}Del`] as DelBesedila | undefined;
  const odrezano = Math.max(0, s.length - n), konec = odrezano && e.zakrito ? (d?.od ?? 0) : (d?.do ?? s.length) - odrezano;
  return { besedilo: odrezano ? s.slice(0, n) : s, manjka: Math.max(0, (d?.vseh ?? s.length) - konec), do: konec };
}

/** Odgovor pomocnika z zakritimi vozlisci in odlozisci; prvo in edino mesto, skozi katero pride besedilo okna v Lino. */
export function zakrijOdgovor<T extends Record<string, unknown>>(h: T): T {
  const seznam = (v: unknown) => (Array.isArray(v) ? zakrijVozlisca(v.filter((x): x is Vozlisce => !!x && typeof x === "object")) : v);
  return {
    ...h,
    ...("vozlisca" in h ? { vozlisca: seznam(h.vozlisca) } : {}),
    ...("seznam" in h ? { seznam: seznam(h.seznam) } : {}),
    ...(h.element && typeof h.element === "object" ? { element: zakrijVozlisca([h.element as Vozlisce])[0] } : {}),
    ...(typeof h.besedilo === "string" ? zakrijZaslon(h.besedilo) : {}),
  };
}
