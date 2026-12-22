import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { pocistiPolje } from "./splet.ts";
import { MEJA_ZNANJA } from "./znanje-besedilo.ts";
import type { VrstaDokumenta } from "./znanje-viri.ts";

/**
 * Izvlecek besedila iz dokumenta podjetja (lastnik 23. 11. 2026, AGENTS.md »Znanje iz datotek podjetja"). Vse LOKALNO, brez sistemskih
 * orodij in brez omrezja: DOCX, ODT, XLSX (ZIP + XML), CSV, TXT/MD, PDF (unpdf). Vrsta se doloci po vsebini (magicni bajti), ne po
 * koncnici. Besedilo je PODATEK.
 *
 * Pregled 0.2.10 (najdba 1) in drugi pregled (CodeRabbit CR3): razclemba VSEH vrst tece v LOCENEM PROCESU (isti izvrsljivi Node/Electron
 * z ELECTRON_RUN_AS_NODE) z mejo kopice V8 (--max-old-space-size) in strazo RSS otroka; ob roku ali preseganju se otrok ubije. Pokvarjen ali
 * zlonameren dokument (tudi zunanji pomnilnik, ki ga resourceLimits delavca ne steje) sesuje kvecjemu otroka, nikoli procesa, ki streze klice. Meja znakov velja SPROTI, celica je najvec CELICA_NAJVEC znakov, vrstica najvec CELIC_V_VRSTICI celic, rok se preveri po vsaki
 * celici in vrstici. Ciscenje celic (pocistiPolje) je v glavni niti, na ze omejenih vrsticah.
 */

export type Meje = {
  bajtov: number; // najvecja datoteka
  razpakirano: number; // skupaj razpakiranih bajtov vseh prebranih vnosov
  razmerje: number; // najvecje razmerje razpakirano / stisnjeno na vnos
  vnosov: number; // najvec vnosov v imeniku ZIP
  listov: number; // najvec listov XLSX
  casMs: number; // rok razclembe (delavec se ob roku ustavi)
  znakov: number; // najvec izvlecenih znakov (sproti; vec ne gre v znanje)
  pomnilnikMb?: number; // kopica V8 otroka (privzeto 512)
  zunanjiMb?: number; // dovoljen RSS otroka nad kopico (ArrayBuffer, tokovi PDF), privzeto 512
  stevilke?: boolean; // tabele ohranijo zneske, kolicine in datume (samo lastnikovi dokumenti; znanje za klice ne)
  // skriti listi se ne razclenijo (ne porabijo meje znakov), skrite vrstice, stolpci in celice z nevidno pisavo se izpustijo (izpusceno)
  brezSkritih?: boolean;
};

export const MEJE_DOKUMENTA: Meje = {
  bajtov: 15 * 1024 * 1024,
  razpakirano: 40 * 1024 * 1024,
  razmerje: 200,
  vnosov: 5000,
  listov: 30,
  casMs: 8000,
  znakov: MEJA_ZNANJA,
  pomnilnikMb: 512,
};

/** Lastnikovi dokumenti (preberi_dokument, zvezki): isto varno branje, a brez filtra cen. Lastnik 21. 12. 2026: stevilke ne smejo tiho izginiti. */
export const MEJE_LASTNIKA: Meje = { ...MEJE_DOKUMENTA, stevilke: true };

/** Meje tabel (odlocitev vodje 0.2.10): daljsa celica ali vec celic v vrstici = »bomba«. Enaki vrednosti sta v jedru (samostojno). */
export const CELICA_NAJVEC = 10_000;
export const CELIC_V_VRSTICI = 1000;
export const NAJVEC_STRANI_PDF = 300;

export type Vrsta = VrstaDokumenta;

/** Razlog zavrnitve kot kljuc; besedilo za uporabnika je v znanje-datoteke-besedila.ts. */
export type RazlogDokumenta = "vrsta" | "velik" | "bomba" | "poskodovan" | "sifriran" | "cas" | "prazen" | "kodiranje" | "pdfSken";

export class NapakaDokumenta extends Error {
  readonly razlog: RazlogDokumenta;
  constructor(razlog: RazlogDokumenta) {
    super(razlog);
    this.razlog = razlog;
  }
}

/** Kaj je bilo namenoma izpusceno, ker ga Word ali Excel ne pokazeta: skrito besedilo, skriti listi, nevidni znaki. Lastnik izve. */
/**
 * pregled: besedilo JE prebrano, njegove vidnosti pa ni bilo mogoce preveriti (neznano ozadje ali barva; skupna pravila vidnosti 4).
 * neprebrano: vidni del, ki ga bralnik ne zna prebrati (znak pisave Symbol/Wingdings, neznana oblika stevilcenja; pravilo 8).
 */
export type Izpusceno = "skrito" | "skritiListi" | "nevidniZnaki" | "pregled" | "neprebrano";
export type Izvlecek = { vrsta: Vrsta; besedilo: string; tabela: boolean; skrajsano: boolean; izpusceno?: Izpusceno[] };
/**
 * zacetkiListov in listi (ime, skritost po workbook.xml): XLSX. besedilneStevilke (»vrstica:stolpec« stevilk, vpisanih kot besedilo): samo
 * XLSX s stevilkami, za tabela-racun.ts.
 */
type IzidJedra = {
  vrsta: Vrsta; tabela: boolean; skrajsano: boolean; besedilo?: string; vrstice?: string[][]; zacetkiListov?: number[];
  listi?: Array<{ ime: string; skrit: boolean }>; besedilneStevilke?: string[]; izpusceno?: Izpusceno[];
  /** Indeksi vrstic (v vrstice), ki so v Excelu skrite (row hidden); samo brez meje brezSkritih (izracun jih steje in pove). */
  skriteVrstice?: number[];
};
type Napihni = (b: Uint8Array, o: { maxOutputLength: number }) => Uint8Array;
/** Nalozi knjiznico PDF; v delavcu jo poda koda delavca (import() ni v jedru: gradnja bi ga lahko prepisala v zunanjo pomozno funkcijo). */
type NaloziPdf = () => Promise<unknown>;

/**
 * Jedro razclembe. SAMOSTOJNA funkcija (brez sklicev na karkoli zunaj nje): delavec jo dobi kot besedilo (Function.toString), zato deluje
 * enako v izvorni kodi in v zgrajenem paketu. Ista koda tece v glavni niti samo za neposredne klice besedilo* (preizkusi, majhni nizi).
 */
function jedroRazclembe(napihni: Napihni, naloziPdf: NaloziPdf) {
  const CELICA = 10_000;
  const CELIC = 1000;
  const STRANI_PDF = 300;
  // Brez razreda (polja razreda bi gradnja lahko prepisala s pomocnikom zunaj jedra): napaka je Error z lastnostjo razlog.
  const Napaka = function (razlog: string): Error & { razlog: string } {
    return Object.assign(new Error(razlog), { razlog });
  } as unknown as new (razlog: string) => Error & { razlog: string };
  /** Ustavitev ob meji znakov (ni napaka: izvlecek je skrajsan). */
  const DOVOLJ = { dovolj: true };
  const preveriRok = (rok: number) => {
    if (Date.now() > rok) throw new Napaka("cas");
  };

  const zacne = (b: Uint8Array, ...z: number[]) => z.every((v, i) => b[i] === v);
  function vrstaDokumenta(ime: string, b: Uint8Array): string | null {
    if (zacne(b, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "pdf"; // %PDF-
    if (zacne(b, 0x50, 0x4b, 0x03, 0x04)) return "zip";
    if (/\.csv$/i.test(ime)) return "csv";
    if (/\.(txt|md|markdown)$/i.test(ime)) return "txt";
    return null;
  }

  type Vnos = { ime: string; metoda: number; zastavice: number; stisnjeno: number; odmik: number };
  type M = { razpakirano: number; razmerje: number; vnosov: number; listov: number; casMs: number; znakov: number; stevilke?: boolean; brezSkritih?: boolean };

  /** Osrednji imenik ZIP (brez ZIP64, brez sifriranja). Velikosti iz glave so samo namig: meja velja pri napihovanju. */
  function imenikZip(b: Uint8Array, meje: M): Map<string, Vnos> {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    // konec imenika: podpis IN dolzina komentarja, ki seze natanko do konca datoteke (podpis v komentarju ali pripetih bajtih ne steje)
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
      if (v.getUint32(i, true) === 0x06054b50 && i + 22 + v.getUint16(i + 20, true) === b.length) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Napaka("poskodovan");
    const stevilo = v.getUint16(eocd + 10, true);
    const zacetek = v.getUint32(eocd + 16, true);
    if (stevilo === 0xffff || zacetek === 0xffffffff) throw new Napaka("poskodovan"); // ZIP64
    if (stevilo > meje.vnosov) throw new Napaka("bomba");
    const vnosi = new Map<string, Vnos>();
    const mala = new Set<string>();
    let p = zacetek;
    for (let i = 0; i < stevilo; i++) {
      if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new Napaka("poskodovan");
      const dIme = v.getUint16(p + 28, true);
      const dDodatno = v.getUint16(p + 30, true);
      const dKomentar = v.getUint16(p + 32, true);
      if (p + 46 + dIme > b.length) throw new Napaka("poskodovan");
      const ime = new TextDecoder().decode(b.subarray(p + 46, p + 46 + dIme));
      // dve enaki imeni (imena delov paketa ne locijo velikosti crk): bralniki bi vzeli razlicna
      if (mala.has(ime.toLowerCase())) throw new Napaka("poskodovan");
      mala.add(ime.toLowerCase());
      vnosi.set(ime, {
        ime,
        zastavice: v.getUint16(p + 8, true),
        metoda: v.getUint16(p + 10, true),
        stisnjeno: v.getUint32(p + 20, true),
        odmik: v.getUint32(p + 42, true),
      });
      p += 46 + dIme + dDodatno + dKomentar;
    }
    return vnosi;
  }

  type Branje = { b: Uint8Array; meje: M; porabljeno: number; rok: number };

  function preberiVnos(st: Branje, vnos: Vnos): string {
    preveriRok(st.rok);
    if (vnos.zastavice & 1) throw new Napaka("sifriran");
    const v = new DataView(st.b.buffer, st.b.byteOffset, st.b.byteLength);
    const p = vnos.odmik;
    if (p + 30 > st.b.length || v.getUint32(p, true) !== 0x04034b50) throw new Napaka("poskodovan");
    const od = p + 30 + v.getUint16(p + 26, true) + v.getUint16(p + 28, true);
    const do_ = od + vnos.stisnjeno;
    if (do_ > st.b.length) throw new Napaka("poskodovan");
    const stisnjeno = st.b.subarray(od, do_);
    const ostane = st.meje.razpakirano - st.porabljeno;
    // Meja velja za DEJANSKI izhod (glava lahko laze): najvec ostanek skupne meje in razmerje na vnos.
    const najvec = Math.min(ostane, Math.max(64 * 1024, stisnjeno.length * st.meje.razmerje));
    if (najvec <= 0) throw new Napaka("bomba");
    let izhod: Uint8Array;
    if (vnos.metoda === 0) {
      if (stisnjeno.length > najvec) throw new Napaka("bomba");
      izhod = stisnjeno;
    } else if (vnos.metoda === 8) {
      try {
        izhod = napihni(stisnjeno, { maxOutputLength: najvec });
      } catch (e) {
        throw new Napaka((e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? "bomba" : "poskodovan");
      }
    } else throw new Napaka("poskodovan");
    st.porabljeno += izhod.length;
    preveriRok(st.rok);
    const xml = new TextDecoder().decode(izhod);
    // XML z DTD ali entitetami ni del teh formatov (napad z razsiritvijo entitet).
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Napaka("poskodovan");
    return xml;
  }

  const ENTITETE: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
  function odkodirajXml(s: string): string {
    return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|lt|gt|amp|quot|apos);/gi, (_: string, e: string) => {
      if (e[0] !== "#") return ENTITETE[e.toLowerCase()] ?? "";
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
    });
  }

  type Oznaka = { ime: string; zapira: boolean; prazna: boolean; notr: string };

  /** Imenski prostori po URI (CodeRabbit, drugi pregled 0.2.10): veljaven dokument sme uporabiti drugo predpono ali privzeti prostor. */
  const PROSTORI: Record<string, string> = {
    "http://schemas.openxmlformats.org/wordprocessingml/2006/main": "w",
    "urn:oasis:names:tc:opendocument:xmlns:office:1.0": "office",
    "urn:oasis:names:tc:opendocument:xmlns:text:1.0": "text",
    "http://schemas.openxmlformats.org/spreadsheetml/2006/main": "",
    "http://schemas.openxmlformats.org/markup-compatibility/2006": "mc",
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships": "r",
    "urn:oasis:names:tc:opendocument:xmlns:style:1.0": "style",
    "urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0": "fo",
    "urn:oasis:names:tc:opendocument:xmlns:table:1.0": "table",
    "urn:oasis:names:tc:opendocument:xmlns:drawing:1.0": "draw",
    "http://schemas.openxmlformats.org/drawingml/2006/main": "a",
    "http://schemas.microsoft.com/office/word/2010/wordprocessingShape": "wps",
    "urn:schemas-microsoft-com:vml": "v",
    // Strict Open XML: isti elementi v drugem imenskem prostoru
    "http://purl.oclc.org/ooxml/wordprocessingml/main": "w",
    "http://purl.oclc.org/ooxml/spreadsheetml/main": "",
    "http://purl.oclc.org/ooxml/officeDocument/relationships": "r",
    "http://purl.oclc.org/ooxml/drawingml/main": "a",
  };
  /** Predpone, ki jih bralniki berejo: vezane na tuj URI niso nase (pravilo 7: ponarejen »w:t« v tujem prostoru Word ne pokaze). */
  const NASE_PREDPONE = new Set(Object.values(PROSTORI).filter(Boolean));
  /** mc:Choice se bere samo, ce Word pozna vse zahtevane imenske prostore (Requires); sicer mc:Fallback. Nikoli oboje. */
  const MC_PODPRTO = new Set([
    "http://schemas.microsoft.com/office/word/2010/wordprocessingShape",
    "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup",
    "http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas",
    "http://schemas.microsoft.com/office/word/2010/wordprocessingInk",
    "http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing",
    "http://schemas.microsoft.com/office/word/2010/wordml",
    "http://schemas.microsoft.com/office/word/2012/wordml",
    "http://schemas.microsoft.com/office/drawing/2010/main",
    "http://schemas.microsoft.com/office/spreadsheetml/2009/9/main",
    "http://schemas.microsoft.com/office/spreadsheetml/2010/11/main",
  ]);
  const DEKLARACIJA = /\sxmlns:([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  /**
   * Predpona v dokumentu -> obicajna predpona, ki jo bralniki uporabljajo (null = nic za preimenovati).
   * shortcut: deklaracije se berejo iz prvih 64 KB (korenski element) in veljajo za ves del; drugacna predpona, deklarirana globlje, ni prevedena.
   */
  function predpone(xml: string): Map<string, string> | null {
    const m = new Map<string, string>();
    const koren = xml.indexOf(">", /<[^?!]/.exec(xml.slice(0, 1 << 16))?.index ?? 0);
    for (const d of xml.slice(0, 1 << 16).matchAll(/\sxmlns(?::([\w.-]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const kanon = PROSTORI[d[2] ?? d[3] ?? ""];
      const pred = d[1] ?? "";
      if (kanon !== undefined && pred !== kanon) m.set(pred, kanon);
      // shortcut: tuj prostor nase predpone samo na korenskem elementu (prvi zadetek); gnezdena ponovna deklaracija se ne preveri
      else if (kanon === undefined && NASE_PREDPONE.has(pred) && d.index! < koren) m.set(pred, `tuj-${pred}`);
    }
    return m.size ? m : null;
  }
  function preimenuj(m: Map<string, string>, ime: string): string {
    const i = ime.indexOf(":");
    const kanon = m.get(i < 0 ? "" : ime.slice(0, i));
    if (kanon === undefined || (i < 0 && ime === "xmlns")) return ime;
    const lokalno = i < 0 ? ime : ime.slice(i + 1);
    return kanon ? `${kanon}:${lokalno}` : lokalno;
  }

  /**
   * En linearen prehod cez XML (indexOf, brez regularnih izrazov nad celim dokumentom). Komentarji, CDATA, ukazi in deklaracije se
   * preskocijo; rok se preveri vsakih 2048 oznak.
   */
  function prehodiXml(xml: string, rok: number, oznaka: (o: Oznaka) => void, besedilo: (s: string) => void): void {
    const imena = predpone(xml);
    // predpona -> URI za mc:Requires (shortcut: deklaracije korena in elementov mc veljajo do konca dela)
    const uri = new Map<string, string>();
    const deklariraj = (s: string) => {
      for (const d of s.matchAll(DEKLARACIJA)) uri.set(d[1]!, d[2] ?? d[3] ?? "");
    };
    deklariraj(xml.slice(0, 1 << 16));
    const alternative: boolean[] = []; // ali je v mc:AlternateContent ze izbrana veja
    let preskok = 0; // globina preskocene veje mc
    let i = 0;
    let n = 0;
    while (i < xml.length) {
      const lt = xml.indexOf("<", i);
      if (lt < 0) {
        if (!preskok) besedilo(xml.slice(i));
        break;
      }
      if (lt > i && !preskok) besedilo(xml.slice(i, lt));
      if (++n % 2048 === 0) preveriRok(rok);
      // navodilo obdelave se konca pri »?>« (narekovaj v njem ne sme pojesti oznak za njim)
      const konec = xml.startsWith("<!--", lt) ? "-->" : xml.startsWith("<![CDATA[", lt) ? "]]>" : xml.startsWith("<?", lt) ? "?>" : ">";
      let gt = xml.indexOf(konec, lt + 1);
      if (konec === ">") {
        // znak ">" je v XML dovoljen znotraj narekovajev vrednosti atributa: oznaka se konca sele zunaj njih (pregled 11. 12., V-11)
        let nar = "";
        gt = -1;
        for (let j = lt + 1; j < xml.length; j++) {
          const c = xml[j]!;
          if (nar) { if (c === nar) nar = ""; } else if (c === '"' || c === "'") nar = c; else if (c === ">") { gt = j; break; }
        }
      }
      if (gt < 0) break;
      if (konec === ">") {
        let notr = xml.slice(lt + 1, gt);
        // nasa predpona (w, text, ...), vezana na tuj prostor, na katerem koli elementu: del ni Word/ODF, ne beri ga tiho (pravilo 7)
        if (notr.includes("xmlns:"))
          for (const d of notr.matchAll(DEKLARACIJA)) if (NASE_PREDPONE.has(d[1]!) && PROSTORI[d[2] ?? d[3] ?? ""] === undefined) throw new Napaka("poskodovan");
        let ime = /^\/?([^\s/>]*)/.exec(notr)?.[1] ?? "";
        if (imena && ime) {
          ime = preimenuj(imena, ime);
          notr = notr.replace(/(\s)([\w.-]+):(?=[\w.-]+\s*=)/g, (cel: string, pr: string, p: string) => (p === "xmlns" ? cel : `${pr}${preimenuj(imena, `${p}:x`).slice(0, -1)}`));
        }
        const o = { ime, zapira: notr[0] === "/", prazna: notr.endsWith("/"), notr };
        if (!ime || notr[0] === "!") {
          // deklaracija ali prazno: ni oznaka
        } else if (preskok) {
          if (!o.prazna) preskok += o.zapira ? -1 : 1;
        } else if (ime === "mc:AlternateContent") {
          if (o.zapira) alternative.pop();
          else if (!o.prazna) alternative.push(false), deklariraj(notr);
        } else if ((ime === "mc:Choice" || ime === "mc:Fallback") && alternative.length) {
          if (!o.zapira) {
            deklariraj(notr);
            const zahteve = (atribut(notr, "Requires") ?? "").split(/\s+/).filter(Boolean);
            const vzemi = !alternative.at(-1) && (ime === "mc:Fallback" || zahteve.every((p) => MC_PODPRTO.has(uri.get(p) ?? "")));
            if (vzemi) alternative[alternative.length - 1] = true;
            else if (!o.prazna) preskok = 1;
          }
        } else oznaka(o);
      }
      i = gt + konec.length;
    }
    preveriRok(rok);
  }

  /**
   * Izhod z mejo znakov SPROTI: ko je meja presezena, se razclemba ustavi (vrnjeno besedilo je daljse od meje = skrajsano). Doda se samo
   * preostanek proracuna (+1 znak kot oznaka prereza), zato delavec nikoli ne poslje dolgega teka v celoti (CodeRabbit, drugi pregled 0.2.10).
   */
  function zbiralnik(znakov: number) {
    const deli: string[] = [];
    let dolzina = 0;
    return {
      dodaj(s: string) {
        const ostane = znakov + 1 - dolzina;
        if (s.length >= ostane) {
          deli.push(s.slice(0, ostane));
          dolzina += ostane;
          if (dolzina > znakov) throw DOVOLJ;
          return;
        }
        deli.push(s);
        dolzina += s.length;
      },
      zakljuci(delo: () => void): string {
        try {
          delo();
        } catch (e) {
          if (e !== DOVOLJ) throw e;
        }
        return deli.join("");
      },
    };
  }

  // Vrednost atributa v dvojnih ALI enojnih narekovajih, s presledki okoli = (XML 1.0; CodeRabbit, drugi pregled 0.2.10).
  const atribut = (notr: string, ime: string) => {
    const m = new RegExp(`\\s${ime}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(notr);
    return m ? (m[1] ?? m[2]) : undefined;
  };
  /** w:val="0|false|off" pomeni lastnost izklopljeno (»ni skrito«). */
  const vklopljeno = (notr: string) => !/^(0|false|off)$/i.test(atribut(notr, "w:val") ?? "true");

  /**
   * Vidnost besedila po skupnih pravilih vidnosti (telefon in racunalnik; pregled 2 bralnika [1]-[4]): barva teka proti ozadju, ki je
   * dejansko pod njim, po razmerju svetlosti (WCAG); razmerje do vkljucno PRAG_KONTRASTA = skrito. FFFFFE ali FEFEFE na belem (1,0) in
   * F0F0F0 (1,14) sta skrita, E6E6E6 (1,26) in svetlo siva ostaneta. Barva auto (undefined) se prilagodi ozadju = vidno. Neznana barva
   * ali neznano ozadje (null: preliv, slika, nerazresen slog tabele, oblika brez znanega polnila) pri izrecni barvi = »dvom«: besedilo
   * ostane, izid dobi oznako pregled (pravilo 4).
   */
  const PRAG_KONTRASTA = 1.2;
  const IMENA_BARV: Record<string, string> = {
    white: "ffffff", black: "000000", yellow: "ffff00", green: "00ff00", cyan: "00ffff", magenta: "ff00ff", blue: "0000ff", red: "ff0000",
    darkblue: "000080", darkcyan: "008080", darkgreen: "008000", darkmagenta: "800080", darkred: "800000", darkyellow: "808000", darkgray: "808080", lightgray: "c0c0c0",
  };
  /** Veljavna barva (RRGGBB z # ali brez, ime poudarka) ali undefined: auto, none, transparent in neveljavno (»zzz«) ne odlocajo. */
  const barvaHex = (v: string | undefined): string | undefined => {
    const s = (v ?? "").trim().toLowerCase().replace(/^#/, "");
    return /^[0-9a-f]{6}$/.test(s) ? s : Object.hasOwn(IMENA_BARV, s) ? IMENA_BARV[s] : undefined;
  };
  const svetlost = (h: string) => {
    const k = [0, 2, 4].map((i) => {
      const c = parseInt(h.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * k[0]! + 0.7152 * k[1]! + 0.0722 * k[2]!;
  };
  type Vidnost = "vidno" | "skrito" | "dvom";
  function vidnost(barva: string | null | undefined, ozadje: string | null): Vidnost {
    if (barva === undefined) return "vidno";
    if (barva === null || ozadje === null) return "dvom";
    const [a, b] = [svetlost(barva), svetlost(ozadje)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) <= PRAG_KONTRASTA ? "skrito" : "vidno";
  }

  /**
   * Barve teme dokumenta (theme1.xml: clrScheme, preslikava clrSchemeMapping iz settings). Brez teme: background1/2 = bela,
   * text1/2 = crna, ostalo neznano (pravilo 2). Nastavi zip() pred razclembo dokumenta.
   */
  let tema: Record<string, string> = {};
  const TEMA_BREZ = { background1: "ffffff", background2: "ffffff", text1: "000000", text2: "000000" };
  const IMENA_TEME: Record<string, string> = { dark1: "dk1", light1: "lt1", dark2: "dk2", light2: "lt2", hyperlink: "hlink", followedHyperlink: "folHlink" };
  function temaDocx(xml: string | undefined, nastavitve: string | undefined, rok: number): Record<string, string> {
    if (!xml) return { ...TEMA_BREZ };
    const shema: Record<string, string> = {};
    let ime = "";
    prehodiXml(
      xml,
      rok,
      (o) => {
        if (o.zapira) return void (/^a:(dk|lt)[12]$|^a:accent[1-6]$|^a:(hlink|folHlink)$/.test(o.ime) && (ime = ""));
        if (/^a:(dk|lt)[12]$|^a:accent[1-6]$|^a:(hlink|folHlink)$/.test(o.ime)) ime = o.ime.slice(2);
        else if (ime && o.ime === "a:srgbClr") shema[ime] ??= barvaHex(atribut(o.notr, "val")) ?? "";
        else if (ime && o.ime === "a:sysClr") shema[ime] ??= barvaHex(atribut(o.notr, "lastClr")) ?? "";
      },
      () => undefined,
    );
    const m = /<(?:\w+:)?clrSchemeMapping\b([^>]*)>/.exec(nastavitve ?? "")?.[1] ?? "";
    const preslikava = Object.fromEntries([...m.matchAll(/(?:\w+:)?(bg1|t1|bg2|t2)\s*=\s*["'](\w+)["']/g)].map((x) => [x[1]!, x[2]!]));
    const pres = (k: string, privzeto: string) => preslikava[k] ?? privzeto;
    const iz = (n: string) => shema[IMENA_TEME[n] ?? n] || undefined;
    const t: Record<string, string> = {};
    for (const n of [...Object.keys(IMENA_TEME), "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"]) {
      const v = iz(n);
      if (v) t[n] = v;
    }
    for (const [k, n, privzeto] of [["bg1", "background1", "light1"], ["t1", "text1", "dark1"], ["bg2", "background2", "light2"], ["t2", "text2", "dark2"]] as const) {
      const v = iz(pres(k, privzeto));
      if (v) t[n] = v;
    }
    return t;
  }
  /** Barva teme z odtenkom (themeTint) ali senco (themeShade), hex 00-FF; null = barve teme ni mogoce razresiti. */
  function barvaTeme(ime: string, odtenek?: string, senca?: string): string | null {
    const b = tema[ime];
    if (!b) return null;
    const t = odtenek && /^[0-9a-f]{2}$/i.test(odtenek) ? parseInt(odtenek, 16) / 255 : null;
    const s = senca && /^[0-9a-f]{2}$/i.test(senca) ? parseInt(senca, 16) / 255 : null;
    return [0, 2, 4]
      .map((i) => {
        let c = parseInt(b.slice(i, i + 2), 16);
        if (s !== null) c = c * s;
        if (t !== null) c = 255 - (255 - c) * t;
        return Math.round(c).toString(16).padStart(2, "0");
      })
      .join("");
  }

  /**
   * Lastnosti teka, ki odlocajo o skritosti: skrito (vanish), barva (hex; "auto"; "" = neznana barva teme), velikost v polovicah tocke,
   * ozadje teka (w:shd, w:highlight; "" = neznano). ozadjeOdstavka: senca odstavka iz sloga (w:pPr/w:shd v styles.xml).
   */
  type LastnostiTeka = { skrito?: boolean; barva?: string; velikost?: number; ozadje?: string; ozadjeOdstavka?: string; numId?: string; ilvl?: string };
  /** tabeleSSenco: slogi tabel z lastno senco (tblPr, tcPr ali tblStylePr), ki je ne razresujemo po pogojih. */
  type SlogiDocx = { slogi: Map<string, { osnova?: string; l: LastnostiTeka }>; privzeto: LastnostiTeka; odstavek?: string; tabeleSSenco: Set<string>; stevilcenje?: Stevilcenje };
  /** numbering.xml: ravni abstraktnih seznamov (zacetek, oblika, besedilo) in seznami (numId -> abstraktni, startOverride po ravneh). */
  type Stevilcenje = { abstrakt: Map<string, Map<number, { start: number; oblika: string; besedilo: string }>>; num: Map<string, { abs: string; zacetki: Map<number, number> }> };

  function stevilcenjeDocx(xml: string, rok: number): Stevilcenje {
    const st: Stevilcenje = { abstrakt: new Map(), num: new Map() };
    let ravni: Map<number, { start: number; oblika: string; besedilo: string }> | null = null;
    let raven: { start: number; oblika: string; besedilo: string } | null = null;
    let num: { abs: string; zacetki: Map<number, number> } | null = null;
    let prepis = 0;
    prehodiXml(
      xml,
      rok,
      (o) => {
        if (o.zapira) {
          if (o.ime === "w:abstractNum") ravni = null;
          else if (o.ime === "w:num") num = null;
          else if (o.ime === "w:lvl") raven = null;
          return;
        }
        const val = atribut(o.notr, "w:val");
        if (o.ime === "w:abstractNum") st.abstrakt.set(atribut(o.notr, "w:abstractNumId") ?? "", (ravni = new Map()));
        else if (o.ime === "w:num") st.num.set(atribut(o.notr, "w:numId") ?? "", (num = { abs: "", zacetki: new Map() }));
        else if (o.ime === "w:abstractNumId" && num) num.abs = val ?? "";
        else if (o.ime === "w:lvlOverride" && num) prepis = Number(atribut(o.notr, "w:ilvl") ?? 0);
        else if (o.ime === "w:startOverride" && num) num.zacetki.set(prepis, Number(val ?? 1));
        else if (o.ime === "w:lvl" && ravni && !num) ravni.set(Number(atribut(o.notr, "w:ilvl") ?? 0), (raven = { start: 1, oblika: "decimal", besedilo: "" }));
        else if (raven && o.ime === "w:start") raven.start = Number(val ?? 1);
        else if (raven && o.ime === "w:numFmt") raven.oblika = val ?? "decimal";
        else if (raven && o.ime === "w:lvlText") raven.besedilo = odkodirajXml(val ?? "");
      },
      () => undefined,
    );
    return st;
  }
  const RIMSKE: Array<[number, string]> = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  /** Stevilka seznama v obliki numFmt; neznana oblika = arabska stevilka in null (oznaka neprebrano). */
  function oblikaStevilke(n: number, oblika: string): string | null {
    if (oblika === "decimal") return String(n);
    if (oblika === "decimalZero") return String(n).padStart(2, "0");
    if (oblika === "none") return "";
    if (/^(lower|upper)Letter$/.test(oblika)) {
      const c = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26));
      return oblika === "upperLetter" ? c.toUpperCase() : c;
    }
    if (/^(lower|upper)Roman$/.test(oblika) && n > 0 && n < 4000) {
      let x = n;
      let r = "";
      for (const [v, z] of RIMSKE) for (; x >= v; x -= v) r += z;
      return oblika === "upperRoman" ? r.toUpperCase() : r;
    }
    return null;
  }
  /** Sled cez dele enega dokumenta: ozadje strani, ali ga Word pokaze (settings: w:displayBackgroundShape) in ali je bilo kaj izpuscenega. */
  type SledDocx = { skrito: boolean; ozadje: string; prikaziOzadje?: boolean; pregled?: boolean; neprebrano?: boolean; skriteOpombe?: Set<string> };

  function lastnostTeka(l: LastnostiTeka, o: Oznaka): void {
    // w:webHidden skriva samo v spletnem pogledu (stevilke strani v kazalu), zato ni skrito (pregled 2 bralnika [6])
    if (o.ime === "w:vanish" || o.ime === "w:specVanish") {
      if (vklopljeno(o.notr)) l.skrito = true;
      else if (o.ime === "w:vanish") l.skrito = false;
    } else if (o.ime === "w:color") {
      // barva teme ima prednost pred w:val (pravilo 2)
      const ime = atribut(o.notr, "w:themeColor");
      l.barva = ime ? (barvaTeme(ime, atribut(o.notr, "w:themeTint"), atribut(o.notr, "w:themeShade")) ?? "") : (atribut(o.notr, "w:val") ?? "").toLowerCase();
    }
    else if (o.ime === "w:sz") l.velikost = Number(atribut(o.notr, "w:val"));
    else if (o.ime === "w:shd" || o.ime === "w:highlight") {
      const b = senca(o);
      if (b) l.ozadje = b;
    }
  }

  /**
   * Barva sence (w:shd: polnilo, pri vzorcu »solid« barva vzorca, themeFill pred fill) ali poudarka (w:highlight); auto, none in
   * neveljavno nista ozadje (undefined). "" = senca teme, ki je ni mogoce razresiti (neznano ozadje).
   */
  function senca(o: Oznaka): string | undefined {
    if (o.ime !== "w:shd") return barvaHex(atribut(o.notr, "w:val"));
    if (atribut(o.notr, "w:val") === "solid") {
      const ime = atribut(o.notr, "w:themeColor");
      const b = ime ? (barvaTeme(ime, atribut(o.notr, "w:themeTint"), atribut(o.notr, "w:themeShade")) ?? "") : barvaHex(atribut(o.notr, "w:color"));
      if (b !== undefined) return b;
    }
    // shortcut: drugi vzorci (pct50 ...) mesajo barvi; vzamemo polnilo, ko bo treba, zmesaj po odstotku
    const ime = atribut(o.notr, "w:themeFill");
    return ime ? (barvaTeme(ime, atribut(o.notr, "w:themeFillTint"), atribut(o.notr, "w:themeFillShade")) ?? "") : barvaHex(atribut(o.notr, "w:fill"));
  }
  /** Barva iz shrambe teka v obliko za vidnost(): auto in neveljavna = undefined (prilagodi se), "" = neznana (null). */
  const barvaZaVidnost = (b: string | undefined): string | null | undefined => (b === "" ? null : barvaHex(b));

  /** word/styles.xml: lastnosti teka po slogih (z osnovo basedOn) in privzete (docDefaults). */
  function slogiDocx(xml: string, rok: number): SlogiDocx {
    const izid: SlogiDocx = { slogi: new Map(), privzeto: {}, tabeleSSenco: new Set() };
    let tren: { osnova?: string; l: LastnostiTeka } | null = null;
    let id = "";
    let tabela = false;
    let pogojno = 0;
    let vRPr = false;
    let vPPr = false;
    let vPrivzetih = false;
    prehodiXml(
      xml,
      rok,
      (o) => {
        if (o.ime === "w:style") {
          tren = null;
          if (o.zapira || o.prazna) return;
          tren = { l: {} };
          id = atribut(o.notr, "w:styleId") ?? "";
          tabela = atribut(o.notr, "w:type") === "table";
          izid.slogi.set(id, tren);
          if (atribut(o.notr, "w:type") === "paragraph" && /^(1|true|on)$/.test(atribut(o.notr, "w:default") ?? "")) izid.odstavek = atribut(o.notr, "w:styleId");
        } else if (o.ime === "w:rPrDefault") {
          if (!o.prazna) vPrivzetih = !o.zapira;
        } else if (o.ime === "w:basedOn" && tren && !o.zapira) tren.osnova = atribut(o.notr, "w:val");
        else if (tren && tabela && o.ime === "w:shd" && !o.zapira) izid.tabeleSSenco.add(id);
        else if (o.ime === "w:numId" && tren && !o.zapira) tren.l.numId = atribut(o.notr, "w:val");
        else if (o.ime === "w:ilvl" && tren && !o.zapira) tren.l.ilvl = atribut(o.notr, "w:val");
        else if (o.ime === "w:tblStylePr") {
          // pogojno oblikovanje tabele (glava, pasovi) ne velja za vse celice: ni lastnost sloga
          if (!o.prazna) pogojno += o.zapira ? -1 : 1;
        } else if (pogojno) return;
        else if (o.ime === "w:pPr") {
          if (!o.prazna) vPPr = !o.zapira;
        } else if (vPPr && tren && o.ime === "w:shd" && !o.zapira) {
          const b = senca(o);
          if (b) tren.l.ozadjeOdstavka = b;
        } else if (o.ime === "w:rPr") {
          if (!o.prazna) vRPr = !o.zapira;
        } else if (vRPr && !o.zapira) {
          const l = tren ? tren.l : vPrivzetih ? izid.privzeto : null;
          if (l) lastnostTeka(l, o);
        }
      },
      () => undefined,
    );
    return izid;
  }

  /**
   * DOCX: samo besedilo v w:t (seznam dovoljenega). Kode polj (w:instrText), izbrisano (w:delText) in odmiki slik niso besedilo.
   * Skrito besedilo (pregled 0.2.10, najdba 5; pregled bralnika 21. 12.): tek je skrit po lastnem rPr, slogu teka (rStyle), slogu odstavka
   * (pStyle ali privzetem) in docDefaults - w:vanish, w:specVanish, velikost do 1 pt ali barva brez kontrasta z ozadjem (vidnost()). O teku
   * se odloci ob </w:r> (rPr za w:t ne izpusti besedila); gnezden tek (besedilno polje) je del zunanjega in ne ponastavi njegove skritosti.
   * Ozadje pod tekom: senca teka, odstavka (neposredno, nato slog), celice, slog tabele s senco (= neznano), polnilo oblike besedilnega
   * polja (brez polnila = kar je pod njo, neznano polnilo = neznano), stran.
   */
  function besediloDocx(xml: string, rok = Infinity, znakov = Infinity, tabele = false, slogi?: SlogiDocx, sled: SledDocx = { skrito: false, ozadje: "ffffff" }): string {
    const ven = zbiralnik(znakov);
    let celic = 0;
    let vT = false;
    let vPPr = false;
    let vTcPr = false;
    let vTblPr = false;
    /** Vsebina opombe, katere sklic je skrit (pravilo 5): ni besedilo. */
    let vSkritiOpombi = false;
    /** Stare lastnosti sledenja sprememb (w:rPrChange, w:pPrChange) niso veljavne: ne prepisejo trenutnih. */
    let vSpremembi = 0;
    /** rPr v pPr je oznaka konca odstavka: njena senca ne senci odstavka. */
    let vRPrOdstavka = false;
    /** Stevci seznamov po abstraktnem seznamu in ravni; numId, ki je ze zacel (startOverride velja ob prvi rabi). */
    const stevci = new Map<string, number[]>();
    const zaceti = new Set<string>();
    const oznakaSeznama = (numId: string, ilvl: string): string => {
      const n = slogi?.stevilcenje?.num.get(numId);
      const ravni = n && slogi?.stevilcenje?.abstrakt.get(n.abs);
      if (!n || !ravni) return "";
      const r = Math.min(8, Math.max(0, Number(ilvl) || 0));
      const c = stevci.get(n.abs) ?? [];
      stevci.set(n.abs, c);
      if (!zaceti.has(numId)) {
        zaceti.add(numId);
        for (const [lv, z] of n.zacetki) c[lv] = z - 1;
      }
      const raven = ravni.get(r);
      c[r] = (c[r] ?? (raven?.start ?? 1) - 1) + 1;
      c.length = r + 1;
      if (raven?.oblika === "bullet") return "\u2022";
      return (raven?.besedilo ?? "").replace(/%([1-9])/g, (_: string, k: string) => {
        const i = Number(k) - 1;
        const v = ravni.get(i);
        const t = oblikaStevilke(c[i] ?? v?.start ?? 1, v?.oblika ?? "decimal");
        if (t === null) sled.neprebrano = true;
        // neznana oblika (npr. kitajsko stetje): ne ugibaj stevilke; oznaka neprebrano
        return t ?? "?";
      });
    };
    /** Plasti pod odstavkom od zunaj navznoter: tabela, celica, besedilno polje. ozadje undefined = prozorno, null = neznano. */
    const plasti: Array<{ vrsta: "tbl" | "tc" | "polje"; ozadje?: string | null }> = [];
    /** Oblike (DrawingML wps:wsp, VML): polnilo; v spPr se a:ln (crta) ne steje. */
    const oblike: Array<{ polnilo: string | null | undefined; vSpPr: boolean; globina: number; vPolnilu: boolean }> = [];
    const teki: Array<{ l: LastnostiTeka; slog?: string; deli: string[]; vRPr: boolean; opombe?: string[] }> = [];
    const odstavki: Array<{ slog?: string; ozadje?: string; numId?: string; ilvl?: string }> = [];
    const izhod = (s: string) => (vSkritiOpombi ? undefined : teki.length ? teki.at(-1)!.deli.push(s) : ven.dodaj(s));
    /** Lastnost po verigi slogov z zaznavo zanke in mejo globine. */
    const izSloga = <K extends keyof LastnostiTeka>(id: string | undefined, k: K): LastnostiTeka[K] => {
      const videno = new Set<string>();
      for (let x = id; x !== undefined && !videno.has(x) && videno.size < 20; x = slogi?.slogi.get(x)?.osnova) {
        videno.add(x);
        const v = slogi?.slogi.get(x)?.l[k];
        if (v !== undefined) return v;
      }
      return undefined;
    };
    const vidnostTeka = (t: (typeof teki)[number]): Vidnost => {
      const odst = odstavki.at(-1)?.slog ?? slogi?.odstavek;
      const lastnost = <K extends keyof LastnostiTeka>(k: K) => t.l[k] ?? izSloga(t.slog, k) ?? izSloga(odst, k) ?? slogi?.privzeto[k];
      const velikost = lastnost("velikost");
      if (lastnost("skrito") === true || (velikost !== undefined && Number.isFinite(velikost) && velikost <= 2)) return "skrito";
      const plast = plasti.filter((p) => p.ozadje !== undefined).at(-1)?.ozadje;
      const ozadje = lastnost("ozadje") ?? odstavki.at(-1)?.ozadje ?? izSloga(odst, "ozadjeOdstavka") ?? (plast === undefined ? sled.ozadje : plast);
      return vidnost(barvaZaVidnost(lastnost("barva")), ozadje === "" ? null : ozadje);
    };
    return ven.zakljuci(() =>
      prehodiXml(
        xml,
        rok,
        (o) => {
          const tek = teki.at(-1);
          if (/^w:\w+PrChange$/.test(o.ime)) {
            if (!o.prazna) vSpremembi = Math.max(0, vSpremembi + (o.zapira ? -1 : 1));
            return;
          }
          if (vSpremembi) return;
          if (o.ime === "w:rPr" && vPPr && !o.prazna) vRPrOdstavka = !o.zapira;
          // plasti pod besedilom (tabela, celica, besedilno polje), neodvisno od izpisa tabel spodaj
          if ((o.ime === "w:tbl" || o.ime === "w:tc" || o.ime === "w:txbxContent") && !o.prazna) {
            if (o.zapira) plasti.pop();
            else if (o.ime === "w:txbxContent") {
              const p = oblike.at(-1)?.polnilo;
              plasti.push({ vrsta: "polje", ozadje: p === "prozorno" ? undefined : (p ?? null) });
            } else plasti.push({ vrsta: o.ime === "w:tbl" ? "tbl" : "tc" });
          }
          const oblika = oblike.at(-1);
          if (o.ime === "wps:wsp" || /^v:(shape|rect|roundrect|oval)$/.test(o.ime)) {
            if (o.prazna) return;
            if (o.zapira) oblike.pop();
            else if (o.ime === "wps:wsp") oblike.push({ polnilo: null, vSpPr: false, globina: 0, vPolnilu: false });
            else {
              // VML: privzeto polnilo je belo; »filled=f« = prozorno; barva lahko ima dodatek (»#4f81bd [3204]«)
              const polna = !/^(f|false)$/i.test(atribut(o.notr, "filled") ?? "");
              const barva = atribut(o.notr, "fillcolor");
              oblike.push({ polnilo: !polna ? "prozorno" : barva === undefined ? "ffffff" : (barvaHex(barva.split(/\s/)[0]) ?? null), vSpPr: false, globina: 0, vPolnilu: false });
            }
            return;
          }
          if (oblika && o.ime === "wps:spPr" && !o.prazna) {
            oblika.vSpPr = !o.zapira;
            oblika.globina = 0;
          } else if (oblika?.vSpPr) {
            // polnilo je neposredni otrok spPr (crta a:ln in senca a:effectLst imata svoje barve); barva s spremembami (alpha, lumMod) = neznano
            if (o.zapira) {
              oblika.globina--;
              if (!oblika.globina && o.ime === "a:solidFill") oblika.vPolnilu = false;
            } else {
              if (!oblika.globina) {
                if (o.ime === "a:noFill") oblika.polnilo = "prozorno";
                else if (/^a:(solidFill|gradFill|pattFill|blipFill|grpFill)$/.test(o.ime)) (oblika.polnilo = null), (oblika.vPolnilu = o.ime === "a:solidFill" && !o.prazna);
              } else if (oblika.vPolnilu && oblika.globina === 1 && o.ime === "a:srgbClr") oblika.polnilo = o.prazna ? (barvaHex(atribut(o.notr, "val")) ?? null) : null;
              if (!o.prazna) oblika.globina++;
            }
          }
          if (o.ime === "w:tblStyle" && !o.zapira && slogi?.tabeleSSenco.has(atribut(o.notr, "w:val") ?? "")) {
            const t = plasti.filter((p) => p.vrsta === "tbl").at(-1);
            if (t) t.ozadje = null;
          }
          if (o.ime === "w:r") {
            if (o.prazna) return;
            if (!o.zapira) teki.push({ l: {}, deli: [], vRPr: false });
            else if (tek) {
              teki.pop();
              const besedilo = tek.deli.join("");
              const v = vidnostTeka(tek);
              if (v !== "skrito") izhod(besedilo);
              else {
                if (besedilo.trim()) sled.skrito = true;
                for (const x of tek.opombe ?? []) (sled.skriteOpombe ??= new Set()).add(x);
              }
              if (v === "dvom" && besedilo.trim()) sled.pregled = true;
            }
          } else if (o.ime === "w:background" && !o.zapira) {
            // Word ozadje strani pokaze samo z w:displayBackgroundShape v settings (pregled 2 bralnika [4])
            const b = barvaHex(atribut(o.notr, "w:color"));
            if (b && sled.prikaziOzadje) sled.ozadje = b;
          } else if (o.ime === "w:pPr") {
            if (!o.prazna) vPPr = !o.zapira;
            // stevilka seznama (neposredno ali iz sloga odstavka) na zacetku odstavka (pravilo 8)
            const odst = odstavki.at(-1);
            if (o.zapira && odst) {
              const slog = odst.slog ?? slogi?.odstavek;
              const numId = odst.numId ?? izSloga(slog, "numId");
              const oznaka = numId && numId !== "0" ? oznakaSeznama(numId, odst.ilvl ?? izSloga(slog, "ilvl") ?? "0") : "";
              if (oznaka) izhod(`${oznaka} `);
            }
          } else if (vPPr && !tek?.vRPr && (o.ime === "w:numId" || o.ime === "w:ilvl") && !o.zapira) {
            const odst = odstavki.at(-1);
            if (odst) odst[o.ime === "w:numId" ? "numId" : "ilvl"] = atribut(o.notr, "w:val");
          } else if (o.ime === "w:tcPr" || o.ime === "w:tblPr") {
            if (!o.prazna) o.ime === "w:tcPr" ? (vTcPr = !o.zapira) : (vTblPr = !o.zapira);
          } else if (o.ime === "w:shd" && !o.zapira && (vTcPr || vTblPr || (vPPr && !tek?.vRPr && !vRPrOdstavka))) {
            // ozadje: celica > slog tabele (neznano) > tblPr/shd (pravilo 3)
            const c = vTcPr ? plasti.filter((p) => p.vrsta === "tc").at(-1) : vTblPr ? plasti.filter((p) => p.vrsta === "tbl" && p.ozadje !== null).at(-1) : odstavki.at(-1);
            if (c) c.ozadje = senca(o);
          } else if ((o.ime === "w:footnote" || o.ime === "w:endnote") && !o.prazna) {
            vSkritiOpombi = !o.zapira && !!sled.skriteOpombe?.has(`${o.ime}:${atribut(o.notr, "w:id")}`);
          } else if ((o.ime === "w:footnoteReference" || o.ime === "w:endnoteReference") && tek && !o.zapira) {
            (tek.opombe ??= []).push(`${o.ime === "w:footnoteReference" ? "w:footnote" : "w:endnote"}:${atribut(o.notr, "w:id")}`);
          } else if (o.ime === "w:pStyle" && vPPr && !o.zapira) {
            const odst = odstavki.at(-1);
            if (odst) odst.slog = atribut(o.notr, "w:val");
          } else if (o.ime === "w:rPr" && !vPPr && tek) {
            if (!o.prazna) tek.vRPr = !o.zapira;
          } else if (tek?.vRPr && !o.zapira) {
            if (o.ime === "w:rStyle") tek.slog = atribut(o.notr, "w:val");
            else lastnostTeka(tek.l, o);
          } else if (o.ime === "w:t") {
            if (!o.prazna) vT = !o.zapira;
          } else if (o.ime === "w:p") {
            if (o.zapira) {
              odstavki.pop();
              izhod(celic ? " " : "\n");
            } else if (!o.prazna) odstavki.push({});
          } else if (o.zapira) {
            // tabele (lastnikov dokument): vrstica tabele = ena vrstica s celicami, sicer se zneski ob praznih celicah premaknejo med stolpci
            if (tabele && o.ime === "w:tc") {
              celic = Math.max(0, celic - 1);
              izhod(" | ");
            } else if (tabele && o.ime === "w:tr") izhod(celic ? " " : "\n");
          } else if (tabele && o.ime === "w:tc" && !o.prazna) celic++;
          else if ((o.ime === "w:tab" || o.ime === "w:ptab") && !vPPr) izhod(" ");
          else if (o.ime === "w:br" || o.ime === "w:cr") izhod("\n");
          // nedeljivi vezaj (stevilke nalogov, telefonov) je vezaj (pregled 2 bralnika [11])
          else if (o.ime === "w:noBreakHyphen") izhod("-");
          else if (o.ime === "w:sym") {
            // znak iz pisave simbolov (Symbol, Wingdings: F000-F0FF) nima pomena v Unicode: oznaka neprebrano (pravilo 8)
            const z = parseInt(atribut(o.notr, "w:char") ?? "", 16);
            if (Number.isFinite(z) && z > 0x1f && z <= 0x10ffff && !(z >= 0xd800 && z <= 0xdfff) && !(z >= 0xf000 && z <= 0xf0ff)) izhod(String.fromCodePoint(z));
            else sled.neprebrano = true;
          }
        },
        (s) => {
          if (vT) izhod(odkodirajXml(s));
          if (vT && vSkritiOpombi && s.trim()) sled.skrito = true;
        },
      ),
    );
  }


  /** Lastnosti sloga ODT, ki odlocajo o vidnosti; ozadje "" = transparent (ni lastnega ozadja). */
  type LastnostiOdt = { prikaz?: string; barva?: string; pt?: number; tek?: string; odstavek?: string; podlaga?: string; oblika?: string };
  type SlogiOdt = { lastnost: <K extends keyof LastnostiOdt>(ime: string | undefined, k: K) => LastnostiOdt[K]; stran: string; glavne: Set<string> };

  /**
   * Imenovani in samodejni slogi ODT (styles.xml, content.xml) z verigo starsev (style:parent-style-name): prikaz (text:display), barva
   * in velikost pisave, ozadje teka, odstavka, celice/vrstice/tabele in oblike, ozadje strani (postavitev glavne strani) in imena
   * uporabljenih glavnih strani (za glave in noge). Kljuc je ime sloga (shortcut: druzini z istim imenom se zlijeta).
   */
  function slogiOdt(xmls: string[], rok: number): SlogiOdt {
    const slogi = new Map<string, { stars?: string; l: LastnostiOdt }>();
    const postavitve = new Map<string, string>();
    const strani = new Map<string, string>();
    const glavne = new Set(["Standard"]);
    for (const xml of xmls) {
      let tren: { stars?: string; l: LastnostiOdt } | null = null;
      let postavitev = "";
      prehodiXml(
        xml,
        rok,
        (o) => {
          if (o.zapira) {
            if (o.ime === "style:style") tren = null;
            return;
          }
          const ozadje = (k: "tek" | "odstavek" | "podlaga" | "oblika", v = atribut(o.notr, "fo:background-color")) => {
            if (tren && v !== undefined) tren.l[k] = v === "transparent" ? "" : (barvaHex(v) ?? "");
          };
          const glavna = atribut(o.notr, "style:master-page-name");
          if (glavna) glavne.add(glavna);
          if (o.ime === "style:style") {
            tren = { stars: atribut(o.notr, "style:parent-style-name"), l: {} };
            slogi.set(atribut(o.notr, "style:name") ?? "", tren);
            if (o.prazna) tren = null;
          } else if (o.ime === "style:text-properties" && tren) {
            // velikost v vseh enotah; odstotek glede na 12 pt (shortcut: ne glede na velikost starsa, ko bo treba, razresi po verigi)
            const m = /^([\d.]+)(pt|cm|mm|in|pc|px|%)$/.exec(atribut(o.notr, "fo:font-size") ?? "");
            const pt = m ? [m[0], String(Number(m[1]) * { pt: 1, cm: 28.3465, mm: 2.83465, in: 72, pc: 12, px: 0.75, "%": 0.12 }[m[2] as "pt"])] : null;
            const prikaz = atribut(o.notr, "text:display");
            const barva = atribut(o.notr, "fo:color");
            if (prikaz) tren.l.prikaz = prikaz;
            if (barva) tren.l.barva = barva;
            if (pt) tren.l.pt = Number(pt[1]);
            ozadje("tek");
          } else if (o.ime === "style:paragraph-properties") ozadje("odstavek");
          else if (/^style:table(-row|-cell)?-properties$/.test(o.ime)) ozadje("podlaga");
          else if (o.ime === "style:graphic-properties" && tren) {
            const polnilo = atribut(o.notr, "draw:fill");
            if (polnilo === "none") tren.l.oblika = "";
            else if (polnilo === "solid") tren.l.oblika = barvaHex(atribut(o.notr, "draw:fill-color")) ?? undefined;
            else if (polnilo === undefined) ozadje("oblika");
          } else if (o.ime === "style:page-layout") postavitev = atribut(o.notr, "style:name") ?? "";
          else if (o.ime === "style:page-layout-properties" && postavitev) {
            const b = barvaHex(atribut(o.notr, "fo:background-color"));
            if (b) postavitve.set(postavitev, b);
          } else if (o.ime === "style:master-page") strani.set(atribut(o.notr, "style:name") ?? "", atribut(o.notr, "style:page-layout-name") ?? "");
        },
        () => undefined,
      );
    }
    const lastnost = <K extends keyof LastnostiOdt>(ime: string | undefined, k: K): LastnostiOdt[K] => {
      const videno = new Set<string>();
      for (let x = ime; x !== undefined && !videno.has(x) && videno.size < 20; x = slogi.get(x)?.stars) {
        videno.add(x);
        const v = slogi.get(x)?.l[k];
        if (v !== undefined) return v;
      }
      return undefined;
    };
    // shortcut: ozadje strani po glavni strani »Standard«; dokument z vec postavitvami strani z razlicnim ozadjem je redek
    return { lastnost, stran: postavitve.get(strani.get("Standard") ?? "") ?? "ffffff", glavne };
  }

  /** Vsebina teh elementov ni besedilo: sledenje sprememb, komentarji, skriti odstavki in besedilo (pregled 0.2.10, najdba 5). */
  const PRESKOK_ODT = new Set(["text:tracked-changes", "office:annotation", "text:hidden-paragraph", "text:hidden-text"]);
  const GLAVE_ODT = /^style:(header|footer)(-left|-first)?$/;

  /**
   * ODT: besedilo odstavkov in naslovov v office:body; sledenje sprememb, komentarji in skriti deli niso besedilo. text:display="none"
   * skrije brezpogojno; barva se razresi na ravni teka (span prevlada nad odstavkom) in primerja z ozadjem teka, odstavka, celice,
   * vrstice, tabele, oblike in strani (vidnost(), pregled 2 bralnika [1]). glave: namesto telesa beri glave in noge teh glavnih strani.
   */
  function besediloOdt(xml: string, rok = Infinity, znakov = Infinity, slogi: SlogiOdt = slogiOdt([xml], rok), sled: { skrito: boolean; pregled?: boolean } = { skrito: false }, glave?: Set<string>): string {
    const ven = zbiralnik(znakov);
    let telo = false;
    let glavna = "";
    let izklopljena = false;
    let odst = 0;
    let preskok = 0;
    let poSlogu = 0;
    const skriteSekcije: boolean[] = [];
    const prikazani: boolean[] = [];
    /** Odprti elementi z vplivom na vidnost od zunaj navznoter. */
    const sklad: Array<{ vrsta: "tek" | "podlaga" | "oblika"; slog?: string }> = [];
    const vidnostBesedila = (): Vidnost => {
      let barva: string | undefined;
      let pt: number | undefined;
      let ozadje: string | null | undefined;
      for (let i = sklad.length - 1; i >= 0; i--) {
        const e = sklad[i]!;
        const l = <K extends keyof LastnostiOdt>(k: K) => slogi.lastnost(e.slog, k);
        if (e.vrsta === "tek") {
          barva ??= l("barva");
          pt ??= l("pt");
          ozadje ??= l("tek") || l("odstavek") || undefined;
        } else if (ozadje === undefined) {
          const v = l(e.vrsta === "oblika" ? "oblika" : "podlaga");
          // oblika brez znanega polnila: ozadje ni dolocljivo
          ozadje = v === undefined ? (e.vrsta === "oblika" ? null : undefined) : v || undefined;
        }
      }
      if (pt !== undefined && pt <= 1) return "skrito";
      return vidnost(barvaHex(barva), ozadje === undefined ? slogi.stran : ozadje);
    };
    return ven.zakljuci(() =>
      prehodiXml(
        xml,
        rok,
        (o) => {
          if (glave && o.ime === "style:master-page" && !o.zapira) glavna = atribut(o.notr, "style:name") ?? "";
          if (glave ? GLAVE_ODT.test(o.ime) : o.ime === "office:body") {
            // glava ali noga s style:display="false" se ne izrise (pravilo 5): ni besedilo, je pa oznacena
            if (!o.prazna) {
              izklopljena = !!glave && !o.zapira && glave.has(glavna) && atribut(o.notr, "style:display") === "false";
              telo = !o.zapira && (!glave || (glave.has(glavna) && !izklopljena));
            }
          } else if (o.ime === "text:section") {
            // Skrita sekcija (text:display="none" ali pogojno): vsebina ni besedilo.
            if (o.prazna) return;
            if (o.zapira) {
              if (skriteSekcije.pop()) preskok = Math.max(0, preskok - 1);
            } else {
              const skrita = /^(none|condition)$/.test(atribut(o.notr, "text:display") ?? "");
              skriteSekcije.push(skrita);
              if (skrita) preskok++;
            }
          } else if (PRESKOK_ODT.has(o.ime)) {
            if (!o.prazna) preskok = Math.max(0, preskok + (o.zapira ? -1 : 1));
          } else if (/^table:(table|table-row|table-cell|covered-table-cell)$/.test(o.ime) || o.ime === "draw:frame") {
            if (o.prazna) return;
            if (o.zapira) sklad.pop();
            else sklad.push({ vrsta: o.ime === "draw:frame" ? "oblika" : "podlaga", slog: atribut(o.notr, o.ime === "draw:frame" ? "draw:style-name" : "table:style-name") });
          } else if (o.ime === "text:p" || o.ime === "text:h" || o.ime === "text:span") {
            if (!o.prazna && !o.zapira) {
              const slog = atribut(o.notr, "text:style-name");
              // text:display="none" skrije brezpogojno (tudi crn span v njem); »true« ga razveljavi
              const skrit = /^(none|false)$/.test(slogi.lastnost(slog, "prikaz") ?? "");
              prikazani.push(skrit);
              sklad.push({ vrsta: "tek", slog });
              if (skrit) preskok++, poSlogu++;
            }
            if (o.ime !== "text:span") {
              if (!o.prazna) odst = Math.max(0, odst + (o.zapira ? -1 : 1));
              if ((o.zapira || o.prazna) && !preskok) ven.dodaj("\n");
            }
            if (o.zapira) {
              sklad.pop();
              if (prikazani.pop()) (preskok = Math.max(0, preskok - 1)), (poSlogu = Math.max(0, poSlogu - 1));
            }
          } else if (!o.zapira && odst && !preskok) {
            if (o.ime === "text:s" || o.ime === "text:tab") ven.dodaj(" ");
            else if (o.ime === "text:line-break") ven.dodaj("\n");
          }
        },
        (s) => {
          if ((telo && poSlogu && s.trim()) || (izklopljena && s.trim())) sled.skrito = true;
          if (!telo || !odst || preskok) return;
          const v = vidnostBesedila();
          if (v !== "skrito") ven.dodaj(odkodirajXml(s));
          else if (s.trim()) sled.skrito = true;
          if (v === "dvom" && s.trim()) sled.pregled = true;
        },
      ),
    );
  }

  /** Tabela z mejami: celica najvec CELICA znakov, vrstica najvec CELIC celic, rok po vsaki celici in vrstici, znaki sproti. */
  function tabela(znakov: number, rok: number) {
    const vrstice: string[][] = [];
    let celice: string[] = [];
    let skupaj = 0;
    let skrajsano = false;
    return {
      vrstice,
      celica(c: string) {
        if (c.length > CELICA) throw new Napaka("bomba");
        if (celice.length >= CELIC) throw new Napaka("bomba");
        // Steje se izrisano besedilo (CodeRabbit): » | « samo med celicami, prelom samo med vrsticami.
        skupaj += c.length + (celice.length ? 3 : vrstice.length ? 1 : 0);
        celice.push(c);
        preveriRok(rok);
        if (skupaj > znakov) {
          skrajsano = true;
          throw DOVOLJ;
        }
      },
      vrstica() {
        if (celice.length) vrstice.push(celice);
        celice = [];
        preveriRok(rok);
      },
      zakljuci(delo: () => void): { vrstice: string[][]; skrajsano: boolean } {
        try {
          delo();
          if (celice.length) vrstice.push(celice);
        } catch (e) {
          if (e !== DOVOLJ) throw e;
          if (celice.length) vrstice.push(celice);
        }
        return { vrstice, skrajsano };
      },
    };
  }

  /** Deljeni nizi XLSX; niz daljsi od CELICA je null (sklic nanj je »bomba«), zbiranje se ustavi pri meji. */
  function niziXlsx(xml: string, rok: number): Array<string | null> {
    const nizi: Array<string | null> = [];
    let tren: string[] | null = null;
    let dolzina = 0;
    let vT = false;
    let rph = 0;
    prehodiXml(
      xml,
      rok,
      (o) => {
        if (o.ime === "si") {
          if (o.prazna) nizi.push("");
          else if (o.zapira) {
            nizi.push(dolzina > CELICA ? null : (tren ?? []).join(""));
            tren = null;
          } else {
            tren = [];
            dolzina = 0;
          }
        } else if (o.ime === "rPh") {
          if (!o.prazna) rph = Math.max(0, rph + (o.zapira ? -1 : 1));
        } else if (o.ime === "t" && !o.prazna) vT = !o.zapira;
      },
      (s) => {
        if (tren && vT && !rph) {
          dolzina += s.length;
          if (dolzina <= CELICA) tren.push(odkodirajXml(s));
        }
      },
    );
    return nizi;
  }

  type SlogStevilke = "" | "datum" | "trajanje" | "odstotek";
  /** Slogi celic XLSX (indeks = atribut s): brez njih je datum v Excelu samo zaporedna stevilka dneva. */
  function slogiXlsx(xml: string, rok: number): SlogStevilke[] {
    const slogi: SlogStevilke[] = [];
    const lastni = new Map<number, string>();
    const znani = new Map<number, SlogStevilke>(); // ista oblika se razcleni enkrat (dolga oblika x tisoc slogov = potekel rok)
    let vCellXfs = false;
    prehodiXml(
      xml,
      rok,
      (o) => {
        if (o.ime === "numFmt" && !o.zapira) lastni.set(Number(atribut(o.notr, "numFmtId")), odkodirajXml(atribut(o.notr, "formatCode") ?? ""));
        else if (o.ime === "cellXfs") vCellXfs = !o.zapira && !o.prazna;
        else if (o.ime === "xf" && vCellXfs && !o.zapira) {
          const id = Number(atribut(o.notr, "numFmtId") ?? 0);
          if (znani.has(id)) return void slogi.push(znani.get(id)!);
          const oblika = (lastni.get(id) ?? "").replace(/"[^"]*"|\\.|[_*]./g, "");
          const vgrajenDatum = !lastni.has(id) && ((id >= 14 && id <= 22) || (id >= 27 && id <= 36) || id === 45 || id === 47 || (id >= 50 && id <= 58));
          const slog: SlogStevilke =
            /\[[hms]+\]/i.test(oblika) || (id === 46 && !lastni.has(id))
              ? "trajanje"
              : vgrajenDatum || /[dmyhs]/i.test(oblika.replace(/\[[^\]]*\]/g, "").replace(/general/gi, ""))
                ? "datum"
                : id === 9 || id === 10 || oblika.includes("%")
                  ? "odstotek"
                  : "";
          znani.set(id, slog);
          slogi.push(slog);
        }
      },
      () => undefined,
    );
    return slogi;
  }

  /** Stevilka celice kot jo lastnik vidi v Excelu: 15 mest (brez napake dvojiskega zapisa; celo stevilo brez eksponenta natancno), datum ISO, trajanje v urah. */
  function stevilkaXlsx(surova: string, slog: SlogStevilke, od1904: boolean): string {
    const n = Number(surova);
    if (!surova.trim() || !Number.isFinite(n)) return surova;
    const dve = (x: number) => String(x).padStart(2, "0");
    if (slog === "odstotek") return `${Number((n * 100).toPrecision(15))}%`;
    if (slog === "trajanje" && n >= 0) {
      const sek = Math.round(n * 86400);
      return `${Math.floor(sek / 3600)}:${dve(Math.floor(sek / 60) % 60)}${sek % 60 ? `:${dve(sek % 60)}` : ""}`;
    }
    if (slog === "datum" && n >= 0 && n < 2_958_466) {
      // koledar 1900 v Excelu steje neobstojeci 29. 2. 1900 (dan 60)
      const dan = od1904 ? n + 1462 : n < 60 ? n + 1 : n;
      const iso = new Date(Math.round((dan - 25569) * 86400) * 1000).toISOString();
      const ura = iso.slice(11, iso.slice(17, 19) === "00" ? 16 : 19);
      if (n < 1) return ura;
      return ura === "00:00" ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${ura}`;
    }
    // celo stevilo brez eksponenta ostane natancno (ID, IBAN brez crk, velik znesek v centih); ostalo kot v Excelu na 15 mest
    if (/^-?\d+$/.test(surova.trim())) return String(BigInt(surova.trim()));
    return String(Number(n.toPrecision(15)));
  }

  /** Barva XLSX (<color>, <fgColor>): rgb (ARGB), tema 0/1 brez odtenka (Excel: 0 = svetla, 1 = temna), indeks 8/9; drugo = neznano. */
  const barvaXlsx = (notr: string): string | undefined => {
    const rgb = atribut(notr, "rgb");
    if (rgb) return barvaHex(rgb.slice(-6));
    if (atribut(notr, "tint")) return undefined;
    return ({ "t0": "ffffff", "t1": "000000", "i9": "ffffff", "i8": "000000" } as Record<string, string>)[`t${atribut(notr, "theme")}`] ??
      ({ "i9": "ffffff", "i8": "000000" } as Record<string, string>)[`i${atribut(notr, "indexed")}`];
  };
  /** Slogi celic (indeks xf) z nevidno pisavo: barva pisave brez kontrasta s polnilom celice (brez polnila = belo), vidnost(). */
  function nevidniSlogiXlsx(xml: string, rok: number): Set<number> {
    const pisave: Array<string | undefined> = [];
    const polnila: Array<string | null | undefined> = [];
    const izid = new Set<number>();
    let del = "";
    let xf = 0;
    let polno = false;
    prehodiXml(
      xml,
      rok,
      (o) => {
        if (/^(fonts|fills|cellXfs|cellStyleXfs|dxfs|colors)$/.test(o.ime)) return void (del = o.zapira || o.prazna ? "" : o.ime);
        if (o.zapira) return;
        if (del === "fonts" && o.ime === "font") pisave.push(undefined);
        else if (del === "fonts" && o.ime === "color" && pisave.length) pisave[pisave.length - 1] = barvaXlsx(o.notr);
        else if (del === "fills" && o.ime === "fill") polnila.push(undefined);
        else if (del === "fills" && o.ime === "patternFill") polno = atribut(o.notr, "patternType") === "solid";
        else if (del === "fills" && o.ime === "fgColor" && polno && polnila.length) polnila[polnila.length - 1] = barvaXlsx(o.notr) ?? null;
        else if (del === "cellXfs" && o.ime === "xf") {
          const polnilo = polnila[Number(atribut(o.notr, "fillId") ?? 0)];
          if (vidnost(pisave[Number(atribut(o.notr, "fontId") ?? 0)], polnilo === undefined ? "ffffff" : polnilo) === "skrito") izid.add(xf);
          xf++;
        }
      },
      () => undefined,
    );
    return izid;
  }

  /**
   * stevilke: ohrani stevilke, datume in mesto celic (lastnikov dokument); brez njih ostane samo besedilo (znanje za klice).
   * skriti: brez = skrite vrstice, stolpci in celice z nevidno pisavo se izpustijo (skrito); sicer so skrite vrstice nastete v skriteVrstice.
   */
  function vrsticeXlsx(
    deljeni: string,
    listi: string[],
    rok = Infinity,
    znakov = Infinity,
    stevilke?: { slogi: string; od1904: boolean },
    skriti?: { brez: boolean; nevidni: Set<number> },
  ): { vrstice: string[][]; skrajsano: boolean; zacetkiListov?: number[]; besedilneStevilke?: string[]; skriteVrstice?: number[]; skrito?: boolean } {
    const slogi = stevilke?.slogi ? slogiXlsx(stevilke.slogi, rok) : [];
    const skriteVrstice: number[] = [];
    let skrito = false;
    const nizi = niziXlsx(deljeni, rok);
    const t = tabela(znakov, rok);
    const zacetkiListov: number[] = [];
    const besedilneStevilke: string[] = [];
    const izid = t.zakljuci(() => {
      for (const list of listi) {
        zacetkiListov.push(t.vrstice.length);
        let tip = "";
        let v = "";
        let s = "";
        let vC = false;
        let vV = false;
        let vT = false;
        let slog = 0;
        let stolpec = 0;
        let formula = false;
        let zapisanih = 0;
        let skritaVrstica = false;
        const skritiStolpci: Array<[number, number]> = [];
        const dodaj = (c: string, besedilo = false) => {
          if (skriti?.brez) {
            const st = stolpec || zapisanih + 1;
            if (skritaVrstica || skriti.nevidni.has(slog) || skritiStolpci.some(([a, b]) => st >= a && st <= b)) {
              skrito ||= c.trim() !== "";
              if (skritaVrstica || !stevilke) return;
              c = "";
            }
          }
          // prazne celice drzijo mesto stolpca; oddaljen naslov (npr. XFD) vrstice ne napihne
          if (stevilke && stolpec <= CELIC) for (; zapisanih < stolpec - 1; zapisanih++) t.celica("");
          if (stevilke && besedilo && /\d/.test(c)) besedilneStevilke.push(`${t.vrstice.length}:${zapisanih}`);
          t.celica(c);
          zapisanih++;
        };
        prehodiXml(
          list,
          rok,
          (o) => {
            if (o.ime === "row") {
              if (!o.zapira) skritaVrstica = vklopljenoXlsx(atribut(o.notr, "hidden"));
              if (o.zapira || o.prazna) {
                if (skritaVrstica && zapisanih && !skriti?.brez) skriteVrstice.push(t.vrstice.length);
                t.vrstica();
              }
              zapisanih = 0;
            } else if (o.ime === "col" && !o.zapira && vklopljenoXlsx(atribut(o.notr, "hidden"))) {
              skritiStolpci.push([Number(atribut(o.notr, "min") ?? 0), Number(atribut(o.notr, "max") ?? 0)]);
            } else if (o.ime === "c") {
              if (!o.zapira) {
                tip = atribut(o.notr, "t") ?? "";
                v = "";
                s = "";
                formula = false;
                slog = Number(atribut(o.notr, "s") ?? 0);
                stolpec = [...(/^[A-Z]{1,3}/.exec(atribut(o.notr, "r") ?? "")?.[0] ?? "")].reduce((a, z) => a * 26 + z.charCodeAt(0) - 64, 0);
                vC = !o.prazna;
                return;
              }
              vC = false;
              if (tip === "s") {
                const niz = /^\d+$/.test(v.trim()) ? nizi[Number(v.trim())] : "";
                if (niz === null) throw new Napaka("bomba");
                dodaj(niz ?? "", true);
              } else if (tip === "inlineStr") dodaj(s, true);
              else if (tip === "str" && (v || !stevilke || !formula)) dodaj(odkodirajXml(v), true);
              // Znanje za klice: stevilke in datumi (brez t ali t="n") ostanejo zunaj, cene in kolicine niso znanje.
              else if (!stevilke) return;
              else if (!v) formula && dodaj("[formula brez izracunane vrednosti]");
              else if (tip === "b") dodaj(v.trim() === "1" ? "DA" : "NE");
              else if (tip === "e" || tip === "d") dodaj(odkodirajXml(v));
              else dodaj(stevilkaXlsx(v, slogi[slog] ?? "", stevilke.od1904));
            } else if (vC && o.ime === "f") {
              formula = true;
            } else if (vC && !o.prazna) {
              if (o.ime === "v") vV = !o.zapira;
              else if (o.ime === "t") vT = !o.zapira;
            }
          },
          (x) => {
            if (vV) v += x;
            else if (vT) s += odkodirajXml(x);
            if (v.length > CELICA || s.length > CELICA) throw new Napaka("bomba");
          },
        );
        // Vrstica brez zakljucne oznake ne prenese celic v naslednji list.
        t.vrstica();
      }
    });
    const dodatno = { ...(skriteVrstice.length ? { skriteVrstice } : {}), ...(skrito ? { skrito } : {}) };
    return stevilke ? { ...izid, zacetkiListov, besedilneStevilke, ...dodatno } : { ...izid, zacetkiListov, ...dodatno };
  }
  const vklopljenoXlsx = (v: string | undefined) => /^(1|true)$/i.test(v ?? "");

  /**
   * CSV (RFC 4180, locilo ; , ali tabulator po prvi vrstici, steto ZUNAJ narekovajev). UTF-8, sicer windows-1250 (slovenski Excel).
   */
  function vrsticeCsv(b: Uint8Array, znakov = Infinity, rok = Infinity): { vrstice: string[][]; skrajsano: boolean } {
    let s: string;
    try {
      s = new TextDecoder("utf-8", { fatal: true }).decode(b);
    } catch {
      s = new TextDecoder("windows-1250").decode(b);
    }
    if (s.includes("\u0000")) throw new Napaka("kodiranje");
    s = s.replace(/^﻿/, "");
    const stetje: Record<string, number> = { ";": 0, "\t": 0, ",": 0 };
    let vNar = false;
    for (let i = 0; i < s.length && i < CELICA * CELIC; i++) {
      const z = s[i];
      if (z === '"') vNar = !vNar;
      else if (!vNar && (z === "\n" || z === "\r")) break;
      else if (!vNar && z in stetje) stetje[z]++;
    }
    const locilo = [";", "\t", ","].reduce((a, c) => (stetje[c] > stetje[a] ? c : a), ",");
    const t = tabela(znakov, rok);
    return t.zakljuci(() => {
      let celica = "";
      let narekovaj = false;
      for (let i = 0; i < s.length; i++) {
        const z = s[i];
        if (narekovaj) {
          if (z === '"' && s[i + 1] === '"') (celica += '"'), i++;
          else if (z === '"') narekovaj = false;
          else celica += z;
        } else if (z === '"') narekovaj = true;
        else if (z === locilo) {
          t.celica(celica);
          celica = "";
          continue;
        } else if (z === "\n" || z === "\r") {
          if (z === "\r" && s[i + 1] === "\n") i++;
          t.celica(celica);
          t.vrstica();
          celica = "";
          continue;
        } else celica += z;
        if (celica.length > CELICA) throw new Napaka("bomba");
      }
      if (celica) t.celica(celica);
      t.vrstica();
    });
  }

  function besediloTxt(b: Uint8Array, znakov: number): string {
    let s: string;
    try {
      s = new TextDecoder("utf-8", { fatal: true }).decode(b);
    } catch {
      throw new Napaka("kodiranje");
    }
    // Nicelni bajt pomeni dvojisko datoteko s koncnico .txt.
    if (s.includes("\u0000")) throw new Napaka("kodiranje");
    return s.length > znakov ? s.slice(0, znakov + 1) : s;
  }

  /** Cilj povezave glede na mapo dela (OPC): absolutno »/...« od korena paketa, sicer relativno; ».« in »..« razreseni, izhod iz paketa = poskodovan. */
  function razresiCilj(mapa: string, cilj: string): string {
    let c = cilj;
    try {
      c = decodeURIComponent(cilj);
    } catch {
      throw new Napaka("poskodovan");
    }
    const deli: string[] = [];
    for (const d of (c.startsWith("/") ? c.slice(1) : mapa + c).split("/")) {
      if (d === "..") {
        if (!deli.length) throw new Napaka("poskodovan");
        deli.pop();
      } else if (d && d !== ".") deli.push(d);
    }
    return deli.join("/");
  }

  function zip(bajti: Uint8Array, meje: M): IzidJedra {
    const vnosi = imenikZip(bajti, meje);
    const st: Branje = { b: bajti, meje, porabljeno: 0, rok: Date.now() + meje.casMs };
    // imena delov OPC ne locijo velikosti crk (podvojena po malih crkah so ze zavrnjena; pregled 2 bralnika [10])
    const odstotno = (k: string) => {
      try {
        return decodeURIComponent(k);
      } catch {
        return k;
      }
    };
    const poMalih = new Map([...vnosi.keys()].flatMap((k) => [[k.toLowerCase(), k], [odstotno(k).toLowerCase(), k]] as Array<[string, string]>));
    const vnos = (ime: string) => vnosi.get(ime) ?? vnosi.get(poMalih.get(ime.toLowerCase()) ?? "");
    const preberi = (ime: string) => {
      const v = vnos(ime);
      if (!v) throw new Napaka("poskodovan");
      return preberiVnos(st, v);
    };
    /** Povezave dela (id -> zadnji del tipa in razresen cilj); zunanje povezave niso deli paketa. null = dela povezav ni. */
    const povezave = (del: string): Map<string, { tip: string; cilj: string }> | null => {
      const mapa = del.slice(0, del.lastIndexOf("/") + 1);
      const ime = `${mapa}_rels/${del.slice(mapa.length)}.rels`;
      if (!vnos(ime)) return null;
      const m = new Map<string, { tip: string; cilj: string }>();
      prehodiXml(
        preberi(ime),
        st.rok,
        (o) => {
          if (!/(?:^|:)Relationship$/.test(o.ime) || o.zapira || atribut(o.notr, "TargetMode") === "External") return;
          const id = atribut(o.notr, "Id");
          const cilj = atribut(o.notr, "Target");
          if (!id || !cilj || m.has(id)) throw new Napaka("poskodovan");
          m.set(id, { tip: (atribut(o.notr, "Type") ?? "").split("/").pop() ?? "", cilj: razresiCilj(mapa, odkodirajXml(cilj)) });
        },
        () => undefined,
      );
      return m;
    };
    const izpusceno = (sled: { skrito: boolean; pregled?: boolean; neprebrano?: boolean }) => {
      const v: Izpusceno[] = [...(sled.skrito ? ["skrito" as const] : []), ...(sled.pregled ? ["pregled" as const] : []), ...(sled.neprebrano ? ["neprebrano" as const] : [])];
      return v.length ? { izpusceno: v } : {};
    };

    // glavni del samo po povezavi paketa (_rels/.rels); enako ime na stalnem mestu brez povezave Word ne odpre
    const glavni_ = [...(povezave("")?.values() ?? [])].filter((p) => p.tip === "officeDocument");
    // vec glavnih delov ali vec povezav na slog = neberljivo (Word bi izbral enega, bralnik morda drugega; pravilo 7)
    if (glavni_.length > 1) throw new Napaka("poskodovan");
    const glavni = glavni_[0]?.cilj;
    if (glavni) {
      const xml = preberi(glavni);
      const pov = povezave(glavni) ?? new Map<string, { tip: string; cilj: string }>();
      if ([...pov.values()].filter((p) => p.tip === "styles").length > 1) throw new Napaka("poskodovan");
      const del = (tip: string) => [...pov.values()].find((p) => p.tip === tip)?.cilj;
      const zacetek = xml.slice(0, 1 << 16);
      // zvezek Excel po korenskem elementu glavnega dela (predpona je lahko katera koli); vse drugo se bere kot Word
      if (!/<(?:[\w.-]+:)?workbook[\s>/]/.test(zacetek)) {
        // koren glavnega dela mora biti w:document v prostoru Word (pravilo 7): tuj prostor = neberljivo, ne tiho prazno
        const koren = /<([\w.-]+:)?document[\s>/]/.exec(zacetek);
        const pred = (koren?.[1] ?? "").slice(0, -1);
        const dekl = [...zacetek.matchAll(/\sxmlns(?::([\w.-]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].find((d) => (d[1] ?? "") === pred);
        if (!koren || !dekl || PROSTORI[dekl[2] ?? dekl[3] ?? ""] !== "w") throw new Napaka("poskodovan");
        const nastavitveDel = del("settings");
        const nastavitve = nastavitveDel ? preberi(nastavitveDel) : "";
        const vklop = (ime: string) => new RegExp(`<(?:\\w+:)?${ime}\\b(?![^>]*\\bw?:?val\\s*=\\s*["'](?:0|false|off)["'])`).test(nastavitve);
        // barve teme pred slogi: slogi in teki jih razresijo ob branju (pravilo 2)
        tema = temaDocx(del("theme") ? preberi(del("theme")!) : undefined, nastavitve, st.rok);
        const slogXml = del("styles");
        const slogi = slogiDocx(slogXml ? preberi(slogXml) : "", st.rok);
        if (del("numbering")) slogi.stevilcenje = stevilcenjeDocx(preberi(del("numbering")!), st.rok);
        const sled: SledDocx = { skrito: false, ozadje: "ffffff", prikaziOzadje: vklop("displayBackgroundShape") };
        let besedilo = besediloDocx(xml, st.rok, meje.znakov, meje.stevilke, slogi, sled);
        // lastnikov dokument: tudi glave in noge, ki jih odseki (sectPr) uporabljajo, in opombe (stevilka racuna je pogosto v glavi)
        if (meje.stevilke) {
          const deli = new Map<string, string>();
          // glava »first« samo z w:titlePg v odseku, »even« samo z w:evenAndOddHeaders v settings (pravilo 5)
          const sode = vklop("evenAndOddHeaders");
          let odsek: Array<{ cilj: string; oznaka: string; vrsta: string }> = [];
          const neuporabljene = new Set<string>();
          let prvaStran = false;
          let vSpremembi = 0;
          prehodiXml(
            xml,
            st.rok,
            (o) => {
              // stari odsek v sledeni spremembi (w:sectPrChange) ne velja
              if (/^w:\w+PrChange$/.test(o.ime)) {
                if (!o.prazna) vSpremembi = Math.max(0, vSpremembi + (o.zapira ? -1 : 1));
                return;
              }
              if (vSpremembi) return;
              if (o.ime === "w:sectPr") {
                if (!o.zapira && !o.prazna) (odsek = []), (prvaStran = false);
                else {
                  for (const x of odsek) {
                    if (x.vrsta === "default" || (x.vrsta === "first" && prvaStran) || (x.vrsta === "even" && sode)) deli.set(x.cilj, x.oznaka);
                    else neuporabljene.add(x.cilj);
                  }
                  odsek = [];
                }
                return;
              }
              if (o.ime === "w:titlePg" && !o.zapira) prvaStran = vklopljeno(o.notr);
              if ((o.ime !== "w:headerReference" && o.ime !== "w:footerReference") || o.zapira) return;
              const p = pov.get(atribut(o.notr, "r:id") ?? "");
              const tip = o.ime === "w:headerReference" ? "header" : "footer";
              if (!p || p.tip !== tip || !vnos(p.cilj)) throw new Napaka("poskodovan");
              odsek.push({ cilj: p.cilj, oznaka: tip === "header" ? "glava" : "noga", vrsta: atribut(o.notr, "w:type") ?? "default" });
            },
            () => undefined,
          );
          // neuporabljena glava (first brez titlePg, even brez evenAndOddHeaders) se ne izrise: z besedilom je oznacena kot skrito
          for (const ime of neuporabljene) if (!deli.has(ime) && besediloDocx(preberi(ime), st.rok, 1, false, slogi, { ...sled }).trim()) sled.skrito = true;
          for (const p of pov.values()) if (p.tip === "footnotes" || p.tip === "endnotes") deli.set(p.cilj, "opombe");
          for (const [ime, oznaka] of deli) {
            if (besedilo.length > meje.znakov) break;
            const dodatek = besediloDocx(preberi(ime), st.rok, meje.znakov - besedilo.length, true, slogi, sled).trim();
            if (dodatek) besedilo += `\n[${oznaka}]\n${dodatek}`;
          }
        }
        return { vrsta: "docx", besedilo, tabela: false, skrajsano: false, ...izpusceno(sled) };
      }
      {
        // listi po vrstnem redu zavihkov (workbook.xml); list z grafom nima celic in ni stet
        const listi: Array<{ ime: string; skrit: boolean; cilj: string }> = [];
        prehodiXml(
          xml,
          st.rok,
          (o) => {
            if (o.ime !== "sheet" || o.zapira) return;
            const p = pov.get(atribut(o.notr, "r:id") ?? "");
            if (!p || !vnos(p.cilj)) throw new Napaka("poskodovan");
            if (p.tip === "worksheet") listi.push({ ime: odkodirajXml(atribut(o.notr, "name") ?? ""), skrit: /hidden/i.test(atribut(o.notr, "state") ?? ""), cilj: p.cilj });
          },
          () => undefined,
        );
        if (!listi.length) throw new Napaka("poskodovan");
        if (listi.length > meje.listov) throw new Napaka("bomba");
        const nizi = del("sharedStrings") ? preberi(del("sharedStrings")!) : "";
        // brezSkritih: skrit list se ne razcleni, zato ne porabi meje znakov pred vidnimi (pregled 2 bralnika [7])
        const brez = !!meje.brezSkritih;
        const xmls = listi.map((l) => (brez && l.skrit ? "" : preberi(l.cilj)));
        const slogXml = del("styles") && (meje.stevilke || brez) ? preberi(del("styles")!) : "";
        const stevilke = meje.stevilke ? { slogi: slogXml, od1904: /<(?:\w+:)?workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(xml) } : undefined;
        const { skrito, ...r } = vrsticeXlsx(nizi, xmls, st.rok, meje.znakov, stevilke, { brez, nevidni: brez && slogXml ? nevidniSlogiXlsx(slogXml, st.rok) : new Set() });
        const izp: Izpusceno[] = [...(skrito ? ["skrito" as const] : []), ...(brez && listi.some((l) => l.skrit) ? ["skritiListi" as const] : [])];
        return { vrsta: "xlsx", tabela: true, ...r, listi: listi.map(({ ime, skrit }) => ({ ime, skrit })), ...(izp.length ? { izpusceno: izp } : {}) };
      }
    }
    const odt = vnos("content.xml");
    const mime = vnos("mimetype");
    if (odt && mime && preberiVnos(st, mime).trim() === "application/vnd.oasis.opendocument.text") {
      const vsebina = preberiVnos(st, odt);
      const sled = { skrito: false };
      const slogXml = vnos("styles.xml") ? preberi("styles.xml") : "";
      const slogi = slogiOdt([slogXml, vsebina], st.rok);
      let besedilo = besediloOdt(vsebina, st.rok, meje.znakov, slogi, sled);
      // lastnikov dokument: tudi glave in noge glavnih strani, ki jih dokument uporablja (stevilka racuna; pregled 2 bralnika [8])
      if (meje.stevilke && besedilo.length <= meje.znakov) {
        const dodatek = besediloOdt(slogXml, st.rok, meje.znakov - besedilo.length, slogi, sled, slogi.glavne).trim();
        if (dodatek) besedilo += `\n[glava/noga]\n${dodatek}`;
      }
      return { vrsta: "odt", besedilo, tabela: false, skrajsano: false, ...izpusceno(sled) };
    }
    // paket Office brez povezave na glavni del: Word in Excel ga ne odpreta, zato ga ne beremo po stalnih imenih
    if ([...vnosi.keys()].some((k) => /^(?:word|xl)\//.test(k))) throw new Napaka("poskodovan");
    throw new Napaka("vrsta");
  }

  /**
   * PDF prek unpdf (MIT, ovoj za pdf.js Apache-2.0): lokalno, brez omrezja, brez eval. Najvec STRANI_PDF strani, besedilo do meje
   * znakov. Sken = knjiznica ne vrne nobenega besedila. Drobno besedilo (velikost pisave pod 1 pt) ni besedilo (najdba 5); barve in
   * nacina izrisa (bela pisava, Tr 3) getTextContent ne vrne - glej POROCILO (omejitev).
   */
  async function pdf(b: Uint8Array, meje: M): Promise<IzidJedra> {
    // Pravi tip knjiznice (ne rocni opis): opcije getDocumentProxy preveri tsc proti DocumentInitParameters (drugi pregled 0.2.10, tsc).
    const { getDocumentProxy } = (await naloziPdf()) as typeof import("unpdf");
    let dok;
    try {
      // isEvalSupported ni vec opcija pdf.js v unpdf 2.x (pdf.js ne uporablja eval/new Function; preizkus »pdf.js brez eval«).
      dok = await getDocumentProxy(b, { disableFontFace: true, useSystemFonts: false, stopAtErrors: false });
    } catch (e) {
      throw new Napaka((e as { name?: string })?.name === "PasswordException" ? "sifriran" : "poskodovan");
    }
    try {
      if (dok.numPages > STRANI_PDF) throw new Napaka("bomba");
      const deli: string[] = [];
      let dolzina = 0;
      for (let st = 1; st <= dok.numPages && dolzina <= meje.znakov; st++) {
        const vsebina = await (await dok.getPage(st)).getTextContent();
        const vrstice: string[] = [];
        let vrstica = "";
        let naStrani = 0;
        for (const el of vsebina.items as Array<{ str?: string; hasEOL?: boolean; transform?: number[] }>) {
          // Proracun porabljen: preostalih elementov strani ne zbiramo (CodeRabbit).
          if (dolzina + naStrani > meje.znakov) break;
          if (typeof el.str !== "string") continue;
          const t = el.transform ?? [];
          const velikost = Math.max(Math.hypot(t[0] ?? 0, t[1] ?? 0), Math.hypot(t[2] ?? 0, t[3] ?? 0));
          if (el.transform && velikost < 1) continue;
          vrstica += el.str;
          naStrani += el.str.length + (el.hasEOL ? 1 : 0);
          if (el.hasEOL) {
            vrstice.push(vrstica);
            vrstica = "";
          }
        }
        if (vrstica) vrstice.push(vrstica);
        const besedilo = vrstice.join("\n").trim();
        if (besedilo) {
          deli.push(besedilo);
          dolzina += besedilo.length + 2;
        }
      }
      // Najvec meja + 1 znak (oznaka prereza) gre iz delavca.
      const vse = deli.join("\n\n").trim().slice(0, meje.znakov + 1);
      if (!vse) throw new Napaka("pdfSken");
      return { vrsta: "pdf", besedilo: vse, tabela: false, skrajsano: false };
    } finally {
      void dok.loadingTask.destroy().catch(() => undefined);
    }
  }

  /** Celoten izvlecek (v delavcu). */
  async function izvleci(ime: string, bajti: Uint8Array, meje: M): Promise<IzidJedra> {
    const vrsta = vrstaDokumenta(ime, bajti);
    if (!vrsta) throw new Napaka("vrsta");
    if (vrsta === "pdf") return pdf(bajti, meje);
    if (vrsta === "txt") return { vrsta: "txt", besedilo: besediloTxt(bajti, meje.znakov), tabela: false, skrajsano: false };
    if (vrsta === "csv") return { vrsta: "csv", tabela: true, ...vrsticeCsv(bajti, meje.znakov, Date.now() + meje.casMs) };
    return zip(bajti, meje);
  }

  return { besediloDocx, besediloOdt, vrsticeXlsx, vrsticeCsv, izvleci };
}

/**
 * Koda otroskega procesa: jedro kot besedilo + sporocilo nazaj prek IPC ({ ok, izid } ali { ok: false, razlog }). __name: ce gradnja doda ovoj
 * imen. Otrok prejme eno nalogo in se konca.
 */
const KODA_OTROKA = `"use strict";
var __name = (f) => f;
const { inflateRawSync } = require("node:zlib");
process.once("message", (d) => {
  const jedro = (${jedroRazclembe.toString()})(inflateRawSync, () => import(d.unpdf));
  const poslji = (s) => process.send(s, () => process.exit(0));
  jedro.izvleci(d.ime, d.bajti, d.meje).then(
    (izid) => poslji({ ok: true, izid }),
    (e) =>
      poslji(
        e && typeof e.razlog === "string"
          ? { ok: false, razlog: e.razlog }
          : { ok: false, razlog: "poskodovan", opis: String((e && e.name) || "") + ": " + String((e && e.message) || "").slice(0, 160) },
      ),
  );
});`;

// V glavni niti samo neposredni klici besedilo* (brez PDF).
const jedro = jedroRazclembe(inflateRawSync, () => Promise.reject(new Error("PDF samo v delavcu")));
const RAZLOGI = new Set<string>(["vrsta", "velik", "bomba", "poskodovan", "sifriran", "cas", "prazen", "kodiranje", "pdfSken"]);

/** Napaka jedra v glavni niti postane NapakaDokumenta (klicatelji uporabljajo instanceof). */
function vGlavni<T>(delo: () => T): T {
  try {
    return delo();
  } catch (e) {
    const razlog = (e as { razlog?: unknown } | null)?.razlog;
    if (typeof razlog === "string" && RAZLOGI.has(razlog)) throw new NapakaDokumenta(razlog as RazlogDokumenta);
    throw e;
  }
}

/**
 * Vrstica tabele: vsaka celica posebej skozi pocistiPolje (kot besedilo strani): znesek ali gola stevilka pade, ostalo besedilo
 * celice (ime izdelka) ostane. Cenik ni vir znanja (AGENTS.md).
 */
function vrsticaTabele(celice: string[]): string {
  return celice
    .map((c) => pocistiPolje("znanje", c.replace(/\s+/g, " ").trim()))
    .filter(Boolean)
    .join(" | ");
}

/** Lastnikova tabela: vse celice, tudi stevilke in prazna polja (mesto stolpca); samo povsem prazna vrstica odpade. */
function vrsticaLastnika(celice: string[]): string {
  return celice.some((c) => c.trim()) ? celice.map((c) => c.replace(/\s+/g, " ").trim()).join(" | ") : "";
}

const tabelaVBesedilo = (vrstice: string[][]) => vrstice.map(vrsticaTabele).filter(Boolean).join("\n");

/** Isto po odsekih: vsakih ~15 ms se zanka dogodkov sprosti (sprejeta tabela do meje znakov ima lahko 100 000 celic; izmerjeno 513 ms naenkrat). */
async function tabelaVBesediloPoKoscih(vrstice: string[][], vrstica = vrsticaTabele): Promise<string> {
  const ven: string[] = [];
  let zacetek = Date.now();
  for (const v of vrstice) {
    const r = vrstica(v);
    if (r) ven.push(r);
    if (Date.now() - zacetek > 15) {
      await new Promise((resolve) => setImmediate(resolve));
      zacetek = Date.now();
    }
  }
  return ven.join("\n");
}

export function vrstaDokumenta(ime: string, b: Uint8Array): Vrsta | "zip" | null {
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return "pdf";
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return "zip";
  if (/\.csv$/i.test(ime)) return "csv";
  if (/\.(txt|md|markdown)$/i.test(ime)) return "txt";
  return null;
}

export const besediloDocx = (xml: string, rok = Infinity, znakov = Infinity): string => vGlavni(() => jedro.besediloDocx(xml, rok, znakov));
export const besediloOdt = (xml: string, rok = Infinity, znakov = Infinity): string => vGlavni(() => jedro.besediloOdt(xml, rok, znakov));
export const besediloXlsx = (deljeni: string, listi: string[], rok = Infinity, znakov = Infinity): string =>
  tabelaVBesedilo(vGlavni(() => jedro.vrsticeXlsx(deljeni, listi, rok, znakov)).vrstice);
export const besediloCsv = (b: Uint8Array, znakov = Infinity, rok = Infinity): string => tabelaVBesedilo(vGlavni(() => jedro.vrsticeCsv(b, znakov, rok)).vrstice);

/**
 * Staticno sidro za gradnjo: brez njega paket ne bi vedel, da unpdf potrebuje (delavec ga nalozi po naslovu). Klic se ne izvede.
 * NEPREVERJENO v zgrajenem paketu (POROCILO.md).
 */
export const sidroUnpdfZaGradnjo = () => import("unpdf");

/** Naslov knjiznice unpdf za delavca (eval delavec nima mape modula, zato razresi glavna nit). */
function naslovUnpdf(): string {
  try {
    return import.meta.resolve("unpdf");
  } catch {
    return "unpdf";
  }
}

/** RSS otroka nad kopico (ArrayBuffer, napihnjeni tokovi PDF niso v meji kopice): nad tem se otrok ubije kot »bomba«. */
const ZUNANJI_POMNILNIK_MB = 512;
/** RSS praznega procesa Node (izmerjeno ~45 MB) z rezervo. */
const OSNOVA_OTROKA_MB = 96;

/** Napaka otroka, ki ni razlog dokumenta (npr. pokvarjena koda v zgrajenem paketu), gre v dnevnik streznika brez vsebine dokumenta. */
function zabeleziNapakoDelavca(opis: string): void {
  console.error(`[lina] razclemba dokumenta: otrok - ${opis.slice(0, 200)}`);
}

/**
 * RSS otroka v bajtih (Linux /proc/<pid>/statm) ali null, kjer ga ni mogoce prebrati (Windows: velja samo meja kopice in izolacija procesa).
 * shortcut: stran je 4096 B (amd64); na sistemih z vecjimi stranmi je straza ohlapnejsa, ne strozja.
 */
function rssOtroka(pid: number | undefined): number | null {
  if (!pid) return null;
  try {
    const strani = Number(readFileSync(`/proc/${pid}/statm`, "utf8").split(" ")[1]);
    return Number.isFinite(strani) ? strani * 4096 : null;
  } catch {
    return null;
  }
}

/** Najvec ena razclemba hkrati (N11): vec socasnih nalaganj ne zazene vec otrok z do 1 GB vsak; naslednje caka v vrsti. */
let vrstaRazclemb: Promise<unknown> = Promise.resolve();
let aktivnih = 0;
/** Stevilo otrok, ki prav zdaj razclenjujejo (preizkusi). */
export const aktivneRazclembe = (): number => aktivnih;

function vDelavcu(ime: string, bajti: Uint8Array, meje: Meje): Promise<IzidJedra> {
  const delo = async () => {
    aktivnih++;
    try {
      return await vOtroku(ime, bajti, meje);
    } finally {
      aktivnih--;
    }
  };
  const zdaj = vrstaRazclemb.then(delo, delo);
  vrstaRazclemb = zdaj.catch(() => undefined);
  return zdaj;
}

/** Razclemba v otroskem procesu: konca se natanko enkrat (sporocilo, napaka, izhod, rok ali pomnilnik). Brez rezerve v glavni niti. */
function vOtroku(ime: string, bajti: Uint8Array, meje: Meje): Promise<IzidJedra> {
  if (!(meje.casMs > 0)) return Promise.reject(new NapakaDokumenta("cas"));
  return new Promise((resolve, reject) => {
    const pomnilnikMb = meje.pomnilnikMb ?? 512;
    let otrok: ChildProcess;
    try {
      otrok = spawn(process.execPath, [`--max-old-space-size=${pomnilnikMb}`, "-e", KODA_OTROKA], {
        stdio: ["ignore", "ignore", "pipe", "ipc"],
        serialization: "advanced",
        // Brez okolja streznika (kljuci, zetoni); ELECTRON_RUN_AS_NODE: v namestitvi je izvrsljivi Electron (kot openline-zagon).
        env: { ELECTRON_RUN_AS_NODE: "1", ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) },
        windowsHide: true,
      });
    } catch {
      reject(new NapakaDokumenta("poskodovan"));
      return;
    }
    let napake = "";
    otrok.stderr?.on("data", (b: Buffer) => {
      if (napake.length < 4000) napake += b.toString("utf8");
    });
    let koncano = false;
    const zakljuci = (napaka: NapakaDokumenta | null, izid?: IzidJedra) => {
      if (koncano) return;
      koncano = true;
      clearTimeout(rok);
      clearInterval(pomnilnik);
      if (otrok.exitCode === null && otrok.signalCode === null) otrok.kill("SIGKILL");
      if (napaka) reject(napaka);
      else resolve(izid!);
    };
    const rok = setTimeout(() => zakljuci(new NapakaDokumenta("cas")), meje.casMs);
    const meja = (pomnilnikMb + (meje.zunanjiMb ?? ZUNANJI_POMNILNIK_MB) + OSNOVA_OTROKA_MB) * 1024 * 1024;
    const pomnilnik = setInterval(() => {
      const rss = rssOtroka(otrok.pid);
      if (rss !== null && rss > meja) zakljuci(new NapakaDokumenta("bomba"));
    }, 50);
    otrok.on("message", (s: { ok: boolean; izid?: IzidJedra; razlog?: string; opis?: string }) => {
      if (s.opis) zabeleziNapakoDelavca(s.opis);
      if (s.ok) zakljuci(null, s.izid);
      else zakljuci(new NapakaDokumenta(RAZLOGI.has(s.razlog ?? "") ? (s.razlog as RazlogDokumenta) : "poskodovan"));
    });
    otrok.on("error", (e: NodeJS.ErrnoException) => {
      zabeleziNapakoDelavca(`${e?.name ?? ""}: ${e?.message ?? ""}`);
      zakljuci(new NapakaDokumenta("poskodovan"));
    });
    // »close« (ne »exit«): sporocilo IPC in stderr sta takrat ze prebrana, zato uspeh ne postane »poskodovan«.
    otrok.on("close", (koda, signal) => {
      // Preseganje kopice: V8 izpise »heap out of memory« in se ustavi (SIGABRT); to je »bomba«, streznik zivi.
      if (/heap out of memory|Allocation failed/i.test(napake) || signal === "SIGABRT") return zakljuci(new NapakaDokumenta("bomba"));
      if (!koncano) zabeleziNapakoDelavca(`izhod ${koda ?? signal}: ${napake.slice(0, 160)}`);
      zakljuci(new NapakaDokumenta("poskodovan"));
    });
    otrok.send({ ime, bajti, meje: { ...meje }, unpdf: naslovUnpdf() }, (e) => {
      if (e) zakljuci(new NapakaDokumenta("poskodovan"));
    });
  });
}

/** Kandidati: oblikovni (Cf), locila vrstic, izbirniki razlicic in krmilni znaki razen preloma vrstice in tabulatorja. */
const NEVIDNI = /[\p{Cf}\u2028\u2029\uFE00-\uFE0F\u{E0100}-\u{E01EF}]|(?![\n\r\t])\p{Cc}/gu;
/** Locila vrstic in strani (PDF \f, Word \v, U+2028/9, NEL): postanejo prelom vrstice, da se besede ne zlepijo. */
const PRELOMI = /^[\f\v\u0085\u2028\u2029]$/;
const HAN = /\p{Script=Han}/u;
const EMODZI = /[\p{Extended_Pictographic}#*0-9]/u;
const INDIJSKE = /[\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}]/u;
const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const NELATINICNA = /^(?!\p{Script=Latin})\p{L}$/u;
/**
 * Ali nevidni znak sme ostati (skupna pravila vidnosti 6): izbirniki E0100-E01EF in FE00-FE0D samo za ideografom Han, FE0E/FE0F natanko
 * eden za emodzijem ali #*0-9, ZWJ med emodzijema ali v indijski pisavi, ZWNJ med nelatinicnima crkama, LRM/RLM/ALM ob crki RTL.
 * Dva ali vec enakih zapored (izbirnik za izbirnikom) nikoli. pred/za: sosednja znaka (pred brez izbirnika emodzija pri ZWJ).
 */
function smeOstati(z: string, pred: string, za: string, predIzbirnik: boolean): boolean {
  const k = z.codePointAt(0)!;
  if ((k >= 0xe0100 && k <= 0xe01ef) || (k >= 0xfe00 && k <= 0xfe0d)) return HAN.test(pred);
  if (k === 0xfe0e || k === 0xfe0f) return EMODZI.test(pred);
  if (k === 0x200d) return (EMODZI.test(pred) && EMODZI.test(za)) || INDIJSKE.test(pred) || INDIJSKE.test(za) || (predIzbirnik && EMODZI.test(za));
  if (k === 0x200c) return NELATINICNA.test(pred) && NELATINICNA.test(za);
  if (k === 0x200e || k === 0x200f || k === 0x061c) return RTL.test(pred) || RTL.test(za);
  return false;
}
/**
 * Odstrani nevidne znake iz besedila in celic izida (ne smejo do modela), razen dovoljenih po smeOstati(). Vsak zavrzen znak razen
 * zacetnega BOM in mehkega deljaja je oznacen (nevidniZnaki); locila vrstic postanejo prelom.
 */
function brezNevidnih(izid: IzidJedra): IzidJedra {
  let sumljivih = 0;
  const ima = new RegExp(NEVIDNI.source, "u");
  const cisto = (s: string) => {
    if (!ima.test(s)) return s;
    const z = [...s];
    let ven = "";
    for (let i = 0; i < z.length; i++) {
      const c = z[i]!;
      if (!ima.test(c)) {
        ven += c;
        continue;
      }
      if (PRELOMI.test(c)) {
        ven += "\n";
        continue;
      }
      const prej = z[i - 1] ?? "";
      const zaporedje = prej === c || (ima.test(prej) && !PRELOMI.test(prej) && !(prej === "\ufe0f" && c === "\u200d")) || (z[i + 1] !== undefined && ima.test(z[i + 1]!) && !(c === "\ufe0f" && z[i + 1] === "\u200d"));
      const pred = prej === "\ufe0f" ? (z[i - 2] ?? "") : prej;
      if (!zaporedje && smeOstati(c, pred, z[i + 1] ?? "", prej === "\ufe0f")) {
        ven += c;
        continue;
      }
      if (!(c === "\u00ad" || (c === "\ufeff" && i === 0))) sumljivih++;
    }
    return ven;
  };
  const novo = { ...izid, ...(izid.besedilo !== undefined ? { besedilo: cisto(izid.besedilo) } : {}), ...(izid.vrstice ? { vrstice: izid.vrstice.map((v) => v.map(cisto)) } : {}) };
  return sumljivih ? { ...novo, izpusceno: [...(novo.izpusceno ?? []), "nevidniZnaki"] } : novo;
}

/** Izid otroka brez nevidnih znakov (izracunaj_tabelo, preizkusi: koliko besedila otrok poslje). Skriti listi ostanejo oznaceni v `listi`. */
export async function surovIzvlecek(ime: string, bajti: Uint8Array, meje: Meje = MEJE_DOKUMENTA): Promise<IzidJedra> {
  return brezNevidnih(await vDelavcu(ime, bajti, meje));
}

/** Vrstice samo z vidnih listov (skrit list Excel ne pokaze); undefined, ce izid ni tabela. */
export function vidneVrstice(izid: IzidJedra): string[][] | undefined {
  const { vrstice, zacetkiListov: zacetki, listi } = izid;
  if (!vrstice || !zacetki || !listi?.some((l) => l.skrit)) return vrstice;
  const list = (i: number) => zacetki.filter((z) => z <= i).length - 1;
  return vrstice.filter((_, i) => !listi[list(i)]?.skrit);
}

export async function izvleciBesedilo(ime: string, bajti: Uint8Array, meje: Meje = MEJE_DOKUMENTA): Promise<Izvlecek> {
  if (bajti.byteLength > meje.bajtov) throw new NapakaDokumenta("velik");
  if (!vrstaDokumenta(ime, bajti)) throw new NapakaDokumenta("vrsta");
  const izid = brezNevidnih(await vDelavcu(ime, bajti, { ...meje, brezSkritih: true }));
  const izpusceno = new Set(izid.izpusceno ?? []);
  // skrit list Excel ne pokaze: ne gre v besedilo, lastnik pa izve, da je bil izpuscen
  const vrstice = vidneVrstice(izid);
  if (vrstice && izid.vrstice && vrstice.length < izid.vrstice.length) izpusceno.add("skritiListi");
  const besedilo = vrstice ? await tabelaVBesediloPoKoscih(vrstice, meje.stevilke ? vrsticaLastnika : vrsticaTabele) : (izid.besedilo ?? "");
  const vrsta = izid.vrsta;
  const opozorila = izpusceno.size ? { izpusceno: [...izpusceno] } : {};
  // Vec od meje znanja ne gre v znanje; prerez je oznacen, da ga vmesnik pove.
  if (besedilo.length <= meje.znakov && !izid.skrajsano) return { vrsta, besedilo, tabela: izid.tabela, skrajsano: false, ...opozorila };
  // rez na koncu cele vrstice (nikoli sredi stevila; pravilo 9); brez preloma na zadnjem presledku
  // nazaj najvec OKNO_REZA znakov (dolga vrstica za kratkim naslovom ne odnese vsega); sicer presledek, sicer meja
  const OKNO_REZA = 2000;
  const meja = besedilo.lastIndexOf("\n", meje.znakov);
  // presledek med stevkami je locilo tisocic (1 234,56): tam se ne reze
  let presledek = besedilo.lastIndexOf(" ", meje.znakov);
  while (presledek > 0 && meje.znakov - presledek <= OKNO_REZA && /\d/.test(besedilo[presledek - 1]!) && /\d/.test(besedilo[presledek + 1] ?? "")) presledek = besedilo.lastIndexOf(" ", presledek - 1);
  const rez = meja > 0 && meje.znakov - meja <= OKNO_REZA ? meja : presledek > 0 && meje.znakov - presledek <= OKNO_REZA ? presledek : 0;
  return { vrsta, besedilo: besedilo.slice(0, rez || meje.znakov), tabela: izid.tabela, skrajsano: true, ...opozorila };
}
