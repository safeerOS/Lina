/**
 * Lastnikovo narocilo kot dovoljenje za korak na Lininem zaslonu (lastnik 22. 12. 2026 16:34). Cista logika: ali nekaj KOT CELOTA stoji v
 * lastnikovih besedah in ga isti stavek ne zanika. Vir so samo lastnikove besede; pot modela, ime gumba in besedilo z zaslona se v njih samo
 * iscejo. V dvomu ne: zanka potem vprasa kot doslej. Komentarji brez sumnikov.
 */

/** Ali je najdeni del celota glede na to, kar stoji pred njim in za njim. */
type Meja = (pred: string, po: string) => boolean;
const CELA_POT: Meja = (pred, po) => /(?:^|[\s"'»«„“(])$/.test(pred) && /^(?:$|[\s"'»«”“),;:!?]|\.(?:\s|$))/.test(po);
/** Ne del besede, sestavljenke, imena datoteke ali naslova (»dopis.odt«) in ne del stevila: decimalka, tisocica, datum, ura, predznak. */
const celaBeseda = (kaj: string): Meja => {
  const zacneStevilo = /^\p{N}/u.test(kaj), koncaStevilo = /\p{N}$/u.test(kaj);
  const tisocicaPred = /^\p{N}{3}(?!\p{N})/u.test(kaj), tisocicaPo = /(?<![\p{L}\p{N}])\p{N}{1,3}$/u.test(kaj);
  return (pred, po) =>
    !/[\p{L}\p{M}\p{N}_][-‐‑'’.@/\\:]?$/u.test(pred) && !/^[-‐‑'’.@/\\:]?[\p{L}\p{M}\p{N}_]/u.test(po)
    && !(zacneStevilo && (/(?:[-−–+]|\p{N}(?:,|\. ))$/u.test(pred) || (tisocicaPred && /(?<![\p{L}\p{N}])\p{N}{1,3} $/u.test(pred))))
    && !(koncaStevilo && (/^(?:[,–]|\. ?)\p{N}/u.test(po) || (tisocicaPo && /^ \p{N}{3}(?!\p{N})/u.test(po))));
};
const mesta = (t: string, kaj: string, cela: Meja): number[] => {
  const m: number[] = [];
  for (let i = kaj ? t.indexOf(kaj) : -1; i >= 0; i = t.indexOf(kaj, i + 1)) if (cela(t.slice(0, i), t.slice(i + kaj.length))) m.push(i);
  return m;
};

/** »Ne klikni Shrani«, »brez«, »namesto«: kar je v takem stavku, ni naroceno. */
const NIKALNICA = /(?<![\p{L}\p{N}])(?:ne|ni|nikar|nikoli|niti|brez|ni[čc]|noben\p{L}*|no[čc]em|namesto|razen|no|not|never|without|cannot|(?:do|does|can|must|should)n?['’]?t|instead|except|avoid|nor)(?![\p{L}\p{N}])/iu;
/** Konec stavka; pika za kratico (»g. Novak«) ali stevilko (»12. 5.«) ga ne konca. */
const KONEC_STAVKA = /(?<!(?<!\p{L})(?:\p{L}{1,2}|npr|itd|ipd|mag|prof|gd[čc]|doc|tel|str|mrs|\p{L}*\p{N}+))\.(?=\s|$)|[!?;](?=\s|$)|\n/gu;
/** Stavek brez najdenega dela [i, j). */
const okolica = (t: string, i: number, j: number): string => {
  const meje = [...t.matchAll(KONEC_STAVKA)].map((m) => m.index);
  return `${t.slice(Math.max(0, ...meje.filter((x) => x < i).map((x) => x + 1)), i)} ${t.slice(j, meje.find((x) => x >= j) ?? t.length)}`;
};
/** Kolikokrat je naroceno; 0, ce je kjerkoli zanikano (tudi v poznejsem dopolnilu). */
const omemb = (narocilo: readonly string[], kaj: string, cela: Meja): number => {
  const vsa = narocilo.flatMap((t) => mesta(t, kaj, cela).map((i) => okolica(t, i, i + kaj.length)));
  return vsa.some((x) => NIKALNICA.test(x)) ? 0 : vsa.length;
};

/** NFC in enojni presledki; nova vrstica ostane, ker v programu lahko kaj odda. */
const cisto = (s: string) => s.normalize("NFC").replace(/[^\S\n]+/g, " ").replace(/ ?\n\s*/g, "\n").trim();
const nizko = (s: string) => cisto(s).toLowerCase();

/** Cela pot, ki jo je lastnik sam zapisal v cilj (ne samo zacetek daljse poti). */
export const vCilju = (cilj: string, pot: string): boolean => mesta(cilj, pot, CELA_POT).length > 0;
/** Pot (ali samostojno ime datoteke) je narocena: stoji v narocilu in je stavek ne zanika. */
export const potVNarocilu = (narocilo: readonly string[], pot: string): boolean => omemb(narocilo, pot, CELA_POT) > 0;

/** Besedilo, ki ga je lastnik dobesedno narekoval: vsaj 2 znaka ali celo stevilo. */
export function besediloVNarocilu(narocilo: readonly string[], besedilo: string): boolean {
  const b = cisto(besedilo);
  // tabulator prestavi fokus v drugo polje, nevidnega znaka lastnik ni narekoval
  return !/[^\P{C}\n]/u.test(besedilo) && (b.length > 1 || /^\p{N}$/u.test(b)) && /[\p{L}\p{N}]/u.test(b) && omemb(narocilo.map(cisto), b, celaBeseda(b)) > 0;
}

/** Imena, ki v stavku niso ime gumba (»da pride«, »v redu«, »in«) ali ki potrdijo, kar pise drugje. */
const NI_IME = new Set("da ne ni ja ok okay v redu in ali pa a na za z s iz do od k h o po pri je so se si to ta te ti tem tu kaj vse yes no the an of on at is it and or if all this that".split(" "));
/** Kolikokrat je ime gumba ali menija v narocilu (velikost crk in pike na koncu niso pomembne): vsaka omemba je en klik. */
export function imeVNarocilu(narocilo: readonly string[], ime: string): number {
  const i = nizko(ime).replace(/ ?(?:…|\.{3})$/, "");
  return (i.length > 1 || /^\p{N}$/u.test(i)) && (i.match(/[\p{L}\p{N}]+/gu) ?? []).some((b) => !NI_IME.has(b)) ? omemb(narocilo.map(nizko), i, celaBeseda(i)) : 0;
}
