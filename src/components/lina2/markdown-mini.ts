/**
 * C1 (pregled svetovalca): varen mini markdown za odgovore Line, brez knjižnice in brez HTML-ja. Čist razčlenjevalnik (preizkušljiv);
 * izris je v markdown-mini.tsx iz React vozlišč (nikoli dangerouslySetInnerHTML). Povezave samo http/https. Surovi HTML ostane besedilo.
 */
export type Vrstica = { t: "b" | "i" | "k" | "a" | "x"; v: string; href?: string };
export type Blok =
  | { t: "odstavek"; vrstice: Vrstica[][] }
  | { t: "naslov"; stopnja: 1 | 2 | 3; vsebina: Vrstica[] }
  | { t: "seznam"; urejen: boolean; postavke: Vrstica[][] }
  | { t: "koda"; jezik: string; besedilo: string }
  | { t: "tabela"; glava: Vrstica[][]; vrstice: Vrstica[][][] };

// brez krmilnih, smernih in nevidnih znakov: naslov, ki ga bralec vidi drugacnega, kot je, ni povezava
const VARNA_POVEZAVA = /^https?:\/\/[^\s<>"'\p{C}\p{Default_Ignorable_Code_Point}]+$/iu;

/**
 * Konec naslova v povezavi [x](naslov): prvi zaklepaj, ki nima svojega oklepaja v naslovu (Wikipedia »X_(y)«, tudi gnezdeno).
 * -1: presledek, konec vrstice ali predolg naslov pred takim zaklepajem (oklepaj brez para) - to ni povezava [x](…).
 */
const NAJVEC_NASLOV = 2000;
/** Za vsak polozaj vrstice konec naslova, ki bi se tam zacel; en prehod od konca (poskus na vsak »[x](« posebej je pri 200.000 znakih trajal sekunde). */
function konciNaslovov(s: string): Int32Array {
  const k = new Int32Array(s.length + 1).fill(-1);
  for (let i = s.length - 1; i >= 0; i--) {
    const z = s[i]!;
    if (z === ")") k[i] = i;
    else if (z === "(") {
      const par = k[i + 1]!;
      k[i] = par < 0 ? -1 : k[par + 1]!;
    } else k[i] = /\s/.test(z) ? -1 : k[i + 1]!;
  }
  return k;
}

export function razclemiVrstico(s: string): Vrstica[] {
  const izhod: Vrstica[] = [];
  const re = /(\*\*([^*\n]+)\*\*|`([^`\n]+)`|\[([^\[\]\n]+)\]\((?=(https?:\/\/))|(?<![*\w])\*([^*\n]+)\*(?![*\w])|(?<![\w/@.])(https:\/\/(?:(?!\]\()[^\s<>"'`*|\u200B-\u200F\u202A-\u202E\u2060-\u2069])+))/g;
  let zadnji = 0;
  let konci: Int32Array | undefined;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    if (m.index > zadnji) izhod.push({ t: "x", v: s.slice(zadnji, m.index) });
    if (m[2] !== undefined) izhod.push({ t: "b", v: m[2] });
    else if (m[3] !== undefined) izhod.push({ t: "k", v: m[3] });
    else if (m[4] !== undefined && m[5] !== undefined) {
      const od = m.index + m[0].length;
      konci ??= konciNaslovov(s);
      const konec = konci[od]! - od > NAJVEC_NASLOV ? -1 : konci[od]!;
      const href = konec > od ? s.slice(od, konec) : "";
      if (href && VARNA_POVEZAVA.test(href)) {
        izhod.push({ t: "a", v: m[4], href });
        zadnji = re.lastIndex = konec + 1;
      } else if (konec > od) {
        // zaprta, a ne varna povezava (narekovaj, <>): cela ostane besedilo, kot prej
        izhod.push({ t: "x", v: s.slice(m.index, konec + 1) });
        zadnji = re.lastIndex = konec + 1;
      } else {
        // brez zaklepaja: »[« in »](« ostaneta besedilo, oznaka se razcleni ZASE (goli naslov v njej ostane klikljiv, njen * ali `
        // se ne spari z znakom za njo), naslov za »](« obdela veja golega naslova
        izhod.push({ t: "x", v: "[" });
        for (const del of razclemiVrstico(m[4])) izhod.push(del);
        izhod.push({ t: "x", v: "](" });
        zadnji = od;
      }
      continue;
    } else if (m[6] !== undefined) izhod.push({ t: "i", v: m[6] });
    else if (m[7] !== undefined) {
      // »](« sredi golega naslova je konec oznake okvarjene povezave [x](…), ne del naslova: vzorec se tam ustavi
      const goli = m[7];
      // goli naslov: locilo na koncu in zaklepaj brez para sta del stavka, ne naslova
      const stevilo = (z: string) => goli.split(z).length;
      // presezek zaklepajev je prestet enkrat (stetje ob vsakem odrezu je pri dolgem nizu zaklepajev zamrznilo izris)
      const presezek: Record<string, number> = { ")": stevilo(")") - stevilo("("), "]": stevilo("]") - stevilo("[") };
      let konec = goli.length;
      for (; konec > 0; konec--) {
        const k = goli[konec - 1]!;
        if (/[.,;:!?»“”…]/.test(k)) continue;
        if (!(presezek[k]! > 0)) break;
        presezek[k]!--;
      }
      const u = goli.slice(0, konec);
      const dober = u.length > "https://".length && VARNA_POVEZAVA.test(u);
      izhod.push(dober ? { t: "a", v: u, href: u } : { t: "x", v: goli });
      zadnji = re.lastIndex = dober ? m.index + u.length : m.index + goli.length;
      continue;
    }
    zadnji = m.index + m[0].length;
  }
  if (zadnji < s.length) izhod.push({ t: "x", v: s.slice(zadnji) });
  return izhod;
}

const jeCelicaTabele = (v: string) => /^\s*\|.*\|\s*$/.test(v);
const celice = (v: string) => v.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

export function razclemiMarkdown(besedilo: string): Blok[] {
  const vrstice = besedilo.replace(/\r\n/g, "\n").split("\n");
  const bloki: Blok[] = [];
  let i = 0;
  while (i < vrstice.length) {
    const v = vrstice[i]!;
    const ograja = /^```\s*([\w+-]*)$/.exec(v.trimEnd()); // trimEnd: dva \s* ob dolgi vrsti presledkov sta bila kvadratna
    if (ograja) {
      const koda: string[] = [];
      i++;
      while (i < vrstice.length && vrstice[i]!.trimEnd() !== "```") koda.push(vrstice[i++]!);
      i++; // zaključna ograja (ali konec besedila)
      bloki.push({ t: "koda", jezik: ograja[1] ?? "", besedilo: koda.join("\n") });
      continue;
    }
    if (!v.trim()) { i++; continue; }
    const naslov = /^(#{1,3})\s+(.+)$/.exec(v);
    if (naslov) { bloki.push({ t: "naslov", stopnja: naslov[1]!.length as 1 | 2 | 3, vsebina: razclemiVrstico(naslov[2]!) }); i++; continue; }
    if (jeCelicaTabele(v) && i + 1 < vrstice.length && /^\s*\|[\s:|-]+\|\s*$/.test(vrstice[i + 1]!)) {
      const glava = celice(v).map(razclemiVrstico);
      i += 2;
      const telo: Vrstica[][][] = [];
      while (i < vrstice.length && jeCelicaTabele(vrstice[i]!)) telo.push(celice(vrstice[i++]!).map(razclemiVrstico));
      bloki.push({ t: "tabela", glava, vrstice: telo });
      continue;
    }
    const ul = /^\s*[-*•]\s+(.+)$/.exec(v);
    const ol = /^\s*\d{1,3}[.)]\s+(.+)$/.exec(v);
    if (ul || ol) {
      const urejen = !!ol;
      const postavke: Vrstica[][] = [];
      while (i < vrstice.length) {
        const m = (urejen ? /^\s*\d{1,3}[.)]\s+(.+)$/ : /^\s*[-*•]\s+(.+)$/).exec(vrstice[i]!);
        if (!m) break;
        postavke.push(razclemiVrstico(m[1]!));
        i++;
      }
      bloki.push({ t: "seznam", urejen, postavke });
      continue;
    }
    const odstavek: Vrstica[][] = [];
    while (i < vrstice.length && vrstice[i]!.trim() && !/^```/.test(vrstice[i]!) && !/^(#{1,3}\s|\s*[-*•]\s|\s*\d{1,3}[.)]\s)/.test(vrstice[i]!) && !jeCelicaTabele(vrstice[i]!)) {
      odstavek.push(razclemiVrstico(vrstice[i++]!));
    }
    // vrstica s celicami brez locilne vrstice (tudi nedokoncana tabela med pretakanjem) je besedilo; prej je tiho izginila
    if (!odstavek.length) odstavek.push(razclemiVrstico(vrstice[i++]!));
    bloki.push({ t: "odstavek", vrstice: odstavek });
  }
  return bloki;
}
