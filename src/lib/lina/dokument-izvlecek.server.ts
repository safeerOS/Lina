import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { jedroDocx, type JedroDocx, type SledDocx } from "./dokument-docx.ts";
import { jedroSlogovDocx, type JedroSlogovDocx } from "./dokument-docx-slogi.ts";
import DOVOLJENO from "./dokument-dovoljeno.json" with { type: "json" };
import { jedroOdt, type JedroOdt } from "./dokument-odt.ts";
import { jedroSlogovOdt, type JedroSlogovOdt } from "./dokument-odt-slogi.ts";
import { jedroPostavitve } from "./dokument-postavitev.ts";
import { jedroSveta, type JedroSveta } from "./dokument-svet.ts";
import { jedroTabel, type JedroTabel, type ListXlsx } from "./dokument-tabele.ts";
import { jedroVidnosti, type JedroVidnosti } from "./dokument-vidnost.ts";
import { jedroXml, type Xml } from "./dokument-xml.ts";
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
  // XLSX: vrednosti, kot jih pokaze Excel (valuta, enota, vodilne nicle), z imeni listov in oznakami praznih vrstic; sicer surove za izracun
  prikaz?: boolean;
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
 * neprebrano: vidni del, ki ga bralnik ne prebere ali ne prebere zanesljivo: znak pisave Symbol/Wingdings, neznan element, zgradba enacbe,
 * grafikon, komentar, sledena sprememba, stevilka seznama, ki je v Wordu in LibreOffice razlicna (v besedilu »?«); pravila 8, 10 in 12.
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
  /** Stevilka vrstice v Excelu (row r; brez nje prejsnja + 1) za vsako vrstico v vrstice: prazne vrstice Excela v vrstice niso. */
  stevilkeVrstic?: number[];
  /** Celice, zdruzene cez vec vrstic: [prva, zadnja vrstica (indeksa v vrstice), prvi stolpec od 0]; vrednost je samo v prvi vrstici. */
  zdruzene?: Array<[number, number, number]>;
};
type Napihni = (b: Uint8Array, o: { maxOutputLength: number }) => Uint8Array;
/** Nalozi knjiznico PDF; v delavcu jo poda koda delavca (import() ni v jedru: gradnja bi ga lahko prepisala v zunanjo pomozno funkcijo). */
type NaloziPdf = () => Promise<unknown>;

/**
 * Jedro razclembe. SAMOSTOJNA funkcija (brez sklicev na karkoli zunaj nje; druga jedra dobi kot parametre): delavec jo dobi kot besedilo
 * (Function.toString), zato deluje enako v izvorni kodi in v zgrajenem paketu. Ista koda tece v glavni niti samo za neposredne klice
 * besedilo* (preizkusi, majhni nizi). XML, vidnost, zaprti svet, postavitev, DOCX, ODT in tabele so v svojih datotekah (dokument-xml, -vidnost,
 * -svet z dokument-dovoljeno.json, -postavitev, -docx-slogi, -docx, -odt-slogi, -odt, -tabele).
 */
export function jedroRazclembe(napihni: Napihni, naloziPdf: NaloziPdf, xml_: Xml, vid: JedroVidnosti, svet: JedroSveta, slogiDocx: JedroSlogovDocx, slogiOdt: JedroSlogovOdt, docx: JedroDocx, odt: JedroOdt, tabele: JedroTabel) {
  const STRANI_PDF = 300;
  const { Napaka, preveriRok, atribut, atributi, vklopljeno, odkodirajXml, besediloDela, prehodiXml, korenXml } = xml_;

  const zacne = (b: Uint8Array, ...z: number[]) => z.every((v, i) => b[i] === v);
  /** Office z geslom: vsebnik CFB s tokom EncryptedPackage (stari .doc in .xls ga nimata). */
  function sifriran(b: Uint8Array): boolean {
    if (!zacne(b, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return false;
    const iskano = [..."EncryptedPackage"].flatMap((c) => [c.charCodeAt(0), 0]);
    for (let i = 512; i + iskano.length <= b.length; i += 2) if (b[i] === iskano[0] && iskano.every((v, k) => b[i + k] === v)) return true;
    return false;
  }
  function vrstaDokumenta(ime: string, b: Uint8Array): Vrsta | "zip" | null {
    if (zacne(b, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "pdf"; // %PDF-
    if (zacne(b, 0x50, 0x4b, 0x03, 0x04) || sifriran(b)) return "zip";
    if (/\.csv$/i.test(ime)) return "csv";
    if (/\.(txt|md|markdown)$/i.test(ime)) return "txt";
    return null;
  }

  type Vnos = { ime: string; metoda: number; zastavice: number; stisnjeno: number; odmik: number };
  type M = { razpakirano: number; razmerje: number; vnosov: number; listov: number; casMs: number; znakov: number; stevilke?: boolean; brezSkritih?: boolean; prikaz?: boolean };

  /** Osrednji imenik ZIP (brez ZIP64, brez sifriranja). Velikosti iz glave so samo namig: meja velja pri napihovanju. */
  function imenikZip(b: Uint8Array, meje: M): Map<string, Vnos> {
    if (sifriran(b)) throw new Napaka("sifriran");
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    // prenos ali posta lahko pripne nicle ali prelom vrstice; drugih pripetih bajtov ni
    let konec = b.length;
    while (konec > 22 && (b[konec - 1] === 0 || b[konec - 1] === 10 || b[konec - 1] === 13)) konec--;
    // konec imenika: podpis IN dolzina komentarja, ki seze natanko do konca datoteke (podpis v komentarju ali pripetih bajtih ne steje)
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, konec - 22 - 0xffff); i--) {
      const doKonca = i + 22 + v.getUint16(i + 20, true);
      if (v.getUint32(i, true) === 0x06054b50 && doKonca >= konec && doKonca <= b.length) {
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
    return besediloDela(izhod);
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

  type Povezave = Map<string, { tip: string; cilj: string }>;
  /** Vrsta povezave je cel URI: »http://drugje/settings« ni povezava na nastavitve (Word in LibreOffice jo prezreta). */
  const VRSTA_POVEZAVE = /^http:\/\/(?:schemas\.openxmlformats\.org\/(?:officeDocument|package)\/2006|purl\.oclc\.org\/ooxml\/officeDocument)\/relationships\/((?:metadata\/)?[\w-]+)$/;

  function zip(ime: string, bajti: Uint8Array, meje: M): IzidJedra {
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
    const vnos = (del: string) => vnosi.get(del) ?? vnosi.get(poMalih.get(del.toLowerCase()) ?? "");
    const preberi = (del: string) => {
      const v = vnos(del);
      if (!v) throw new Napaka("poskodovan");
      const xml = preberiVnos(st, v);
      // predpone brez ene same deklaracije prostora: Word dela ne odpre
      if (!xml.includes("xmlns")) prehodiXml(xml, st.rok, (o) => { if (o.ime.includes(":")) throw new Napaka("poskodovan"); }, () => undefined);
      return xml;
    };
    /** Povezave dela (id -> vrsta in razresen cilj); zunanje povezave niso deli paketa. */
    const povezave = (del: string): Povezave => {
      const mapa = del.slice(0, del.lastIndexOf("/") + 1);
      const ime = `${mapa}_rels/${del.slice(mapa.length)}.rels`;
      const m: Povezave = new Map();
      if (!vnos(ime)) return m;
      prehodiXml(
        preberi(ime),
        st.rok,
        (o) => {
          if (!/^(?:rel:)?Relationship$/.test(o.ime) || o.zapira || atribut(o.notr, "TargetMode") === "External") return;
          const id = atribut(o.notr, "Id");
          const cilj = atribut(o.notr, "Target");
          if (!id || !cilj || m.has(id)) throw new Napaka("poskodovan");
          // LibreOffice lastnosti dokumenta poveze z malim »officedocument«
          const tip = (atribut(o.notr, "Type") ?? "").replace("/officedocument/2006/relationships/metadata/", "/package/2006/relationships/metadata/");
          m.set(id, { tip: VRSTA_POVEZAVE.exec(tip)?.[1] ?? "", cilj: razresiCilj(mapa, cilj) });
        },
        () => undefined,
      );
      return m;
    };
    /** Edini del te vrste; dva pomenita, da bi Word izbral enega, bralnik morda drugega (pravilo 7). */
    const edini = (pov: Povezave, tip: string): string | undefined => {
      const vsi = [...pov.values()].filter((p) => p.tip === tip);
      if (vsi.length > 1) throw new Napaka("poskodovan");
      return vsi[0]?.cilj;
    };
    /** Neposredni otroci korena po krajevnem imenu (docProps/core.xml, office:meta v meta.xml), lastnosti uporabnika kot user-defined:ime -> besedilo. */
    const lastnosti = (xml: string, mesto: string): Map<string, string> => {
      const m = new Map<string, string>();
      let ime = "";
      prehodiXml(
        xml,
        st.rok,
        (o, sklad) => void (ime = !o.zapira && sklad[sklad.length - 1] === mesto ? o.ime.slice(o.ime.indexOf(":") + 1) + (o.ime === "meta:user-defined" ? `:${atribut(o.notr, "meta:name")}` : "") : o.zapira ? "" : ime),
        (t) => void (ime && m.set(ime, (m.get(ime) ?? "") + odkodirajXml(t))),
      );
      return m;
    };
    /** Vrednost na preprosti poti XPath (/a:b[1]/c/@d); undefined = cilja ni, null = poti ne znamo brati. */
    const poPoti = (xml: string, pot: string): string | null | undefined => {
      const koraki = pot.split("/").slice(1).map((k) => /^(@?)(?:[\w.-]+:)?([\w.-]+)(?:\[(\d+)\])?$/.exec(k));
      if (!pot.startsWith("/") || koraki.some((k) => !k)) return null;
      const krajevno = (ime: string) => ime.slice(ime.indexOf(":") + 1);
      const stevci: number[] = [];
      let ujetih = 0; // toliko korakov poti je odprtih
      let izid: string | undefined;
      prehodiXml(
        xml,
        st.rok,
        (o, sklad) => {
          const d = sklad.length;
          if (o.zapira) return void (ujetih = Math.min(ujetih, d));
          const [korak, naslednji] = [koraki[d], koraki[d + 1]];
          if (d !== ujetih || !korak || korak[1] || krajevno(o.ime) !== korak[2]) return;
          stevci[d] = (stevci[d] ?? 0) + 1;
          if (stevci[d] !== Number(korak[3] ?? 1)) return;
          stevci.length = d + 1;
          if (naslednji?.[1]) izid ??= atributi(o.notr).filter(([a]) => krajevno(a) === naslednji[2]).map(([, v]) => odkodirajXml(v))[0];
          else if (!naslednji) izid ??= "";
          if (!o.prazna) ujetih = d + 1;
        },
        (t) => void (ujetih === koraki.length && (izid += odkodirajXml(t))),
      );
      return izid;
    };
    const izpusceno = (sled: { skrito?: boolean; pregled?: boolean; neprebrano?: boolean }, dodatno: Izpusceno[] = []) => {
      const v: Izpusceno[] = [...(["skrito", "pregled", "neprebrano"] as const).filter((k) => sled[k]), ...dodatno];
      return v.length ? { izpusceno: v } : {};
    };

    // glavni del samo po povezavi paketa (_rels/.rels); enako ime na stalnem mestu brez povezave Word ne odpre
    const paketne = povezave("");
    const glavni = edini(paketne, "officeDocument");
    if (glavni) {
      const xml = preberi(glavni);
      const koren = korenXml(xml, st.rok);
      if (koren === "workbook") return zvezek(xml, povezave(glavni));
      // koren glavnega dela mora biti w:document v prostoru Word (pravilo 7): tuj prostor = neberljivo, ne tiho prazno
      if (koren !== "w:document") throw new Napaka("poskodovan");
      return word(xml, povezave(glavni));
    }
    if (vnos("META-INF/manifest.xml")) {
      let geslo = false;
      prehodiXml(preberi("META-INF/manifest.xml"), st.rok, (o) => void (geslo ||= o.ime === "manifest:encryption-data"), () => undefined);
      if (geslo) throw new Napaka("sifriran");
    }
    const [vsebinaOdt, mime] = [vnos("content.xml"), vnos("mimetype")];
    if (vsebinaOdt && mime && preberiVnos(st, mime).trim() === "application/vnd.oasis.opendocument.text") {
      const vsebina = preberi("content.xml");
      let meta: Map<string, string> | undefined;
      const sled = { ...odt.novaSledOdt(), lastnost: (l: string) => (meta ??= vnos("meta.xml") ? lastnosti(preberi("meta.xml"), "office:meta") : new Map<string, string>()).get(l), ime };
      const slogXml = vnos("styles.xml") ? preberi("styles.xml") : "";
      const slogi = slogiOdt.slogiOdt(slogXml, vsebina, st.rok);
      if (slogi.neznano) sled.pregled = true; // element zunaj tabele dovoljenega, ki velja za cel dokument (tocka 17)
      const telo = odt.besediloOdt(vsebina, st.rok, meje.znakov, slogi, sled, undefined, meje.stevilke);
      let besedilo = telo;
      // lastnikov dokument: tudi glave in noge glavnih strani, ki jih dokument uporablja, z naslednicami (stevilka racuna; pregled 2 bralnika [8])
      if (meje.stevilke && slogXml && besedilo.length <= meje.znakov) {
        const dodatek = odt.besediloOdt(slogXml, st.rok, meje.znakov - besedilo.length, slogi, sled, sled.uporabljene, true).trim();
        if (dodatek) besedilo += `\n[glava/noga]\n${dodatek}`;
        const dokazano = [telo, ...sled.glave.filter((g) => !g.dvom).map((g) => g.besedilo)].join("\n");
        if (sled.glave.some((g) => g.dvom && svet.povejNovo(g.besedilo, dokazano))) sled.pregled = true;
      }
      if (svet.neujemanje(besedilo, sled.polja)) sled.pregled = true;
      samoSlika(telo, besedilo, sled, sled.slika);
      return { vrsta: "odt", besedilo, tabela: false, skrajsano: false, ...izpusceno(sled) };
    }
    // paket Office brez povezave na glavni del: Word in Excel ga ne odpreta, zato ga ne beremo po stalnih imenih
    if ([...vnosi.keys()].some((k) => /^(?:word|xl)\//.test(k))) throw new Napaka("poskodovan");
    throw new Napaka("vrsta");

    /** Dokument brez besedila, samo s sliko, je sken: lastnik mora izvedeti, da je potreben OCR, ne da je dokument prazen. */
    function samoSlika(telo: string, besedilo: string, sled: { skrito: boolean; neprebrano?: boolean }, slika?: boolean): void {
      if (telo.trim() || !slika || sled.skrito || sled.neprebrano) return;
      if (!besedilo.trim()) throw new Napaka("pdfSken");
      sled.neprebrano = true; // besedilo je samo v glavi ali nogi
    }

    function word(xml: string, pov: Povezave): IzidJedra {
      const del = (tip: string) => {
        const cilj = edini(pov, tip);
        return cilj === undefined ? undefined : preberi(cilj);
      };
      const nastavitve = slogiDocx.nastavitveDocx(del("settings"), st.rok);
      const jedrne = [...paketne.values()].find((p) => p.tip === "metadata/core-properties")?.cilj;
      let lastnostiJedra: Map<string, string> | undefined;
      const sled: SledDocx = {
        ...docx.novaSled(),
        prikaziOzadje: nastavitve.prikaziOzadje,
        sodeStrani: nastavitve.sodeStrani,
        lastnost: (l) => (lastnostiJedra ??= jedrne && vnos(jedrne) ? lastnosti(preberi(jedrne), "cp:coreProperties") : new Map<string, string>()).get(l),
        ime,
        vezava: vezave(pov),
      };
      // barve teme pred slogi: slogi in teki jih razresijo ob branju (pravilo 2)
      const tema = vid.preberiTemo(del("theme"), nastavitve.preslikava, st.rok, svet.svet("docx").presojevalec());
      const slogi = slogiDocx.slogiDocx(del("styles") ?? "", tema, st.rok);
      const [ostevilcenje, pisave] = [del("numbering"), del("fontTable")];
      const stevilcenje = ostevilcenje === undefined ? undefined : slogiDocx.stevilcenjeDocx(ostevilcenje, tema, st.rok);
      // element zunaj tabele dovoljenega, ki velja za cel dokument (tocka 17)
      const neznano = nastavitve.neznano || tema.has("neznano") || slogi.neznano || !!stevilcenje?.neznano || (pisave !== undefined && slogiDocx.pisaveDocx(pisave, st.rok));
      const beri = (vsebina: string, znakov: number, lastnik: boolean | undefined, sl = sled) => docx.besediloDocx(vsebina, st.rok, znakov, lastnik, slogi, tema, stevilcenje, sl);
      // opombe pred telesom: besedilo opombe stoji na mestu sklica (kot v ODT)
      if (meje.stevilke) for (const tip of ["footnotes", "endnotes"]) {
        const opombe = del(tip);
        if (opombe === undefined) continue;
        const izven = { ...sled, vOpombah: true };
        beri(opombe, Infinity, true, izven);
        if (izven.neprebrano) sled.neprebrano = true; // besedilo zunaj opomb
        if (izven.pregled) sled.pregled = true;
      }
      const telo = beri(xml, meje.znakov, meje.stevilke);
      const slika = sled.slika;
      let besedilo = telo;
      // lastnikov dokument: tudi glave in noge, ki jih odseki (sectPr) uporabljajo (stevilka racuna je pogosto v glavi)
      if (meje.stevilke) {
        // opomba brez vidnega sklica se ne pokaze (pravilo 5)
        if (telo.length <= meje.znakov && [...sled.opombe.values()].some((o) => !o.rabljena && (o.besedilo.trim() || o.oznake.skrito || o.oznake.neprebrano))) sled.skrito = true;
        const deli = new Map<string, { oznaka: string; dvom: boolean; stran: SledDocx["stran"] }>();
        const neuporabljene = new Set<string>();
        for (const [id, g] of sled.glave) {
          const p = pov.get(id);
          if (!p || p.tip !== g.tip || !vnos(p.cilj)) throw new Napaka("poskodovan");
          // glava »first« samo z w:titlePg v odseku, »even« samo z w:evenAndOddHeaders v settings (pravilo 5)
          if (g.vidna === "skrito") neuporabljene.add(p.cilj);
          else deli.set(p.cilj, { oznaka: g.tip === "header" ? "glava" : "noga", dvom: g.vidna === "dvom" && (deli.get(p.cilj)?.dvom ?? true), stran: g.stran });
        }
        const prikazane = new Set<string>();
        const negotove: string[] = [];
        for (const [ime, { oznaka, dvom, stran }] of deli) {
          if (besedilo.length > meje.znakov) break;
          sled.stran = stran;
          const dodatek = beri(preberi(ime), meje.znakov - besedilo.length, true).trim();
          if (dodatek) besedilo += `\n[${oznaka}]\n${dodatek}`;
          if (dvom) negotove.push(dodatek);
          else prikazane.add(dodatek);
        }
        sled.stran = undefined;
        // glava, ki se pokaze sele na drugi strani, te pa besedilo ne dokaze: kar pove novega, je prebrano z oznako
        if (negotove.some((g) => g && svet.povejNovo(g, [telo, ...prikazane].join("\n")))) sled.pregled = true;
        // neuporabljena glava se ne izrise: z drugim besedilom je oznacena kot skrito (LibreOffice in Word shranita tudi enake kopije za sode strani)
        for (const ime of neuporabljene) {
          if (deli.has(ime) || besedilo.length > meje.znakov) continue;
          const poskus: SledDocx = { ...sled, skrito: false, neprebrano: false, opombe: new Map(), polja: svet.novaSledPolj() };
          const glava = beri(preberi(ime), meje.znakov, true, poskus).trim();
          if (glava ? !prikazane.has(glava) : poskus.skrito || poskus.neprebrano) sled.skrito = true;
        }
      }
      // komentarji so v Wordu vidni ob robu, bralnik jih ne bere (pravilo 10: nikoli tiho)
      const komentarji = del("comments");
      if (komentarji !== undefined)
        prehodiXml(
          komentarji,
          st.rok,
          (o) => void (o.ime === "w:sym" && (sled.neprebrano = true)),
          (t, stars) => void (stars === "w:t" && t.trim() && (sled.neprebrano = true)),
        );
      if ((neznano && besedilo.trim()) || (besedilo.length <= meje.znakov && svet.neujemanje(besedilo, sled.polja))) sled.pregled = true;
      samoSlika(telo, besedilo, sled, slika);
      return { vrsta: "docx", besedilo, tabela: false, skrajsano: false, ...izpusceno(sled) };
    }

    /** Vrednost vezanega kontrolnega polja (w:dataBinding) iz customXml ali lastnosti dokumenta; deli se odprejo sele ob prvi vezavi. */
    function vezave(pov: Povezave): NonNullable<SledDocx["vezava"]> {
      let deli: Map<string, string> | undefined;
      const cilj = (tip: string, p = paketne) => [...p.values()].find((y) => y.tip === tip && vnos(y.cilj))?.cilj;
      return (id, pot) => {
        if (!deli) {
          deli = new Map();
          const [jedrne, razsirjene] = [cilj("metadata/core-properties"), cilj("extended-properties")];
          if (jedrne) deli.set("{6c3c8bc8-f283-45ae-878a-bab7291924a1}", jedrne);
          if (razsirjene) deli.set("{6668398d-a668-4e3e-a5eb-62b293d839f1}", razsirjene);
          for (const { tip, cilj: del } of pov.values()) {
            if (tip !== "customXml" || !vnos(del)) continue;
            const lastno = cilj("customXmlProps", povezave(del));
            if (lastno) prehodiXml(preberi(lastno), st.rok, (o) => void (o.ime === "ds:datastoreItem" && !o.zapira && deli!.set((atribut(o.notr, "ds:itemID") ?? "").toLowerCase(), del)), () => undefined);
          }
        }
        const iskani = id ? [deli.get(id.toLowerCase())].filter((d) => d !== undefined) : [...deli.values()];
        for (const d of iskani) {
          const v = poPoti(preberi(d), pot);
          if (v !== undefined) return v;
        }
        return undefined;
      };
    }

    function zvezek(xml: string, pov: Povezave): IzidJedra {
      // listi po vrstnem redu zavihkov (workbook.xml); list z grafom ali makrom nima celic
      const listi: Array<{ ime: string; skrit: boolean; cilj: string }> = [];
      let [od1904, brezCelic, drugih] = [false, false, 0];
      prehodiXml(
        xml,
        st.rok,
        (o, sklad) => {
          if (o.zapira) return;
          if (o.ime === "workbookPr" && sklad.length === 1) od1904 = atribut(o.notr, "date1904") !== undefined && vklopljeno(o.notr, "date1904");
          if (o.ime !== "sheet" || sklad[sklad.length - 1] !== "sheets") return;
          const p = pov.get(atribut(o.notr, "r:id") ?? "");
          if (!p || !vnos(p.cilj)) throw new Napaka("poskodovan");
          const skrit = /hidden/i.test(atribut(o.notr, "state") ?? "");
          if (p.tip === "worksheet") listi.push({ ime: atribut(o.notr, "name") ?? "", skrit, cilj: p.cilj });
          else drugih++, (brezCelic ||= !skrit);
        },
        () => undefined,
      );
      if (!listi.length && !drugih) throw new Napaka("poskodovan");
      if (listi.length > meje.listov) throw new Napaka("bomba");
      const del = (tip: string) => {
        const cilj = edini(pov, tip);
        return cilj === undefined ? undefined : preberi(cilj);
      };
      // brezSkritih: skrit list se ne razcleni, zato ne porabi meje znakov pred vidnimi (pregled 2 bralnika [7])
      const brez = !!meje.brezSkritih;
      const nizi = del("sharedStrings") ?? "";
      const slogi = meje.stevilke || brez ? (del("styles") ?? "") : "";
      const tema = brez ? vid.preberiTemo(del("theme"), undefined, st.rok) : undefined;
      const { skrito, pregled, neprebrano, ...r } = tabele.vrsticeXlsx(
        listi.map((l): ListXlsx => (brez && l.skrit ? { ime: l.ime, xml: "" } : { ime: l.ime, xml: preberi(l.cilj), ...(brez ? zunajCelic(povezave(l.cilj)) : {}) })),
        { nizi, slogi, tema, rok: st.rok, znakov: meje.znakov, stevilke: !!meje.stevilke, od1904, brez, prikaz: !!meje.prikaz },
      );
      return { vrsta: "xlsx", tabela: true, ...r, listi: listi.map(({ ime, skrit }) => ({ ime, skrit })), ...izpusceno({ skrito, pregled, neprebrano: neprebrano || (brez && brezCelic) }, brez && listi.some((l) => l.skrit) ? ["skritiListi"] : []) };
    }
    /** Kar je na listu zunaj celic: besedilna polja, grafikoni, komentarji in predmeti (neprebrano), obmocja tabel s slogom. Sama slika ne. */
    function zunajCelic(pov: Povezave): Pick<ListXlsx, "neprebrano" | "tabele"> {
      let neprebrano = false;
      const obmocja: NonNullable<ListXlsx["tabele"]> = [];
      for (const { tip, cilj } of pov.values()) {
        if (!vnos(cilj)) continue;
        if (tip === "oleObject" || tip === "package" || tip === "control") neprebrano = true;
        else if (tip === "drawing" || tip === "comments" || tip === "vmlDrawing") neprebrano ||= tabele.delImaVsebino(tip, () => preberi(cilj), st.rok);
        else if (tip === "table" || tip === "pivotTable") obmocja.push(...tabele.obmocjeTabele(preberi(cilj), st.rok));
      }
      return { neprebrano, tabele: obmocja };
    }
  }

  /**
   * PDF prek unpdf (MIT, ovoj za pdf.js Apache-2.0): lokalno, brez omrezja, brez eval. Najvec STRANI_PDF strani, besedilo do meje
   * znakov. Sken = knjiznica ne vrne nobenega besedila; stran brez besedila v dokumentu s slikami je lahko sken, zato je izid »neprebrano«.
   * Drobno besedilo (velikost pisave pod 1 pt) ni besedilo (najdba 5); barve in nacina izrisa (bela pisava, Tr 3) getTextContent ne vrne -
   * glej POROCILO (omejitev).
   */
  async function pdf(b: Uint8Array, meje: M): Promise<IzidJedra> {
    // slovar slike je vedno nestisnjen; pred odpiranjem, ker knjiznica bajte prevzame (getOperatorList bi skene razpakiral, do 6 s na stran)
    const imaSlike = /\/Subtype\s*\/Image\b/.test(new TextDecoder("latin1").decode(b));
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
      let izpusceno: Izpusceno[] = [];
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
        } else if (imaSlike) izpusceno = ["neprebrano"];
      }
      // Najvec meja + 1 znak (oznaka prereza) gre iz delavca.
      const vse = deli.join("\n\n").trim().slice(0, meje.znakov + 1);
      if (!vse) throw new Napaka("pdfSken");
      return { vrsta: "pdf", besedilo: vse, tabela: false, skrajsano: false, ...(izpusceno.length ? { izpusceno } : {}) };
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
    if (vrsta === "csv") return { vrsta: "csv", tabela: true, ...tabele.vrsticeCsv(bajti, meje.znakov, Date.now() + meje.casMs) };
    return zip(ime, bajti, meje);
  }

  return { vrstaDokumenta, besediloDocx: docx.besediloDocx, besediloOdt: odt.besediloOdt, vrsticeXlsx: tabele.vrsticeXlsx, vrsticeCsv: tabele.vrsticeCsv, izvleci };
}

/**
 * Prebere lastna vzorca (navaden dokument Word in Writer), da V8 prevede bralne funkcije: prvi otrok s tem naredi predpomnilnik kode za
 * naslednje, preden vidi tuj dokument. SAMOSTOJNA funkcija kot jedra.
 */
export function ogrejBralnik(vid: JedroVidnosti, slogiDocx: JedroSlogovDocx, slogiOdt: JedroSlogovOdt, docx: JedroDocx, odt: JedroOdt): string[] {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const O = ["office", "text", "style", "table"].map((x) => `xmlns:${x}="urn:oasis:names:tc:opendocument:xmlns:${x}:1.0"`).join(" ") + ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
  const tema = vid.preberiTemo(undefined, undefined, Infinity);
  const lastnosti = '<w:rPr><w:rFonts w:ascii="Calibri"/><w:b/><w:color w:val="1F3864"/><w:sz w:val="22"/></w:rPr>';
  const senca = '<w:shd w:val="clear" w:color="auto" w:fill="D9E2F3"/>';
  const p = (t: string, o = "") => `<w:p><w:pPr>${o}</w:pPr><w:r>${lastnosti}<w:t xml:space="preserve">${t} </w:t></w:r><w:r><w:tab/></w:r></w:p>`;
  const tabela = `<w:tbl><w:tblPr><w:tblStyle w:val="T"/><w:tblLook w:val="04A0"/></w:tblPr><w:tr><w:tc><w:tcPr>${senca}</w:tcPr>${p("celica 1")}</w:tc><w:tc>${p("celica 2")}</w:tc></w:tr></w:tbl>`;
  const slogi = slogiDocx.slogiDocx(
    `<w:styles ${W}><w:docDefaults><w:rPrDefault>${lastnosti}</w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="N"/><w:style w:type="paragraph" w:styleId="H"><w:basedOn w:val="N"/><w:pPr>${senca}<w:numPr><w:numId w:val="1"/></w:numPr></w:pPr>${lastnosti}</w:style><w:style w:type="table" w:styleId="T"><w:tblStylePr w:type="firstRow">${lastnosti}<w:tcPr>${senca}</w:tcPr></w:tblStylePr></w:style></w:styles>`,
    tema,
    Infinity,
  );
  const stevilcenje = slogiDocx.stevilcenjeDocx(
    `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    tema,
    Infinity,
  );
  const word = `<w:document ${W}><w:body>${p("naslov", '<w:pStyle w:val="H"/>')}${p("besedilo")}${tabela}<w:sectPr/></w:body></w:document>`;
  const slogiPisarne = `<office:document-styles ${O}><office:styles><style:default-style style:family="paragraph"><style:text-properties fo:color="#000000"/></style:default-style><style:style style:name="Standard" style:family="paragraph"/></office:styles><office:master-styles><style:master-page style:name="Standard"/></office:master-styles></office:document-styles>`;
  const op = (t: string) => `<text:p text:style-name="P"><text:span text:style-name="S">${t}</text:span> <text:s/>1</text:p>`;
  const writer = `<office:document-content ${O}><office:automatic-styles><style:style style:name="P" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:background-color="#d9e2f3"/></style:style><style:style style:name="S" style:family="text"><style:text-properties fo:color="#1f3864" fo:font-size="11pt"/></style:style><text:list-style style:name="L"><text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="."/></text:list-style></office:automatic-styles><office:body><office:text><text:list text:style-name="L"><text:list-item>${op("tocka")}</text:list-item></text:list><table:table><table:table-row><table:table-cell>${op("celica")}</table:table-cell></table:table-row></table:table></office:text></office:body></office:document-content>`;
  return [docx.besediloDocx(word, Infinity, Infinity, true, slogi, tema, stevilcenje), odt.besediloOdt(writer, Infinity, Infinity, slogiOdt.slogiOdt(slogiPisarne, writer), undefined, undefined, true)];
}

/**
 * Zagon otroka: kodo dobi v prvem sporocilu IPC. V argumentu -e bi presegla mejo operacijskega sistema (Linux 128 KB na argument, Windows
 * 32 KB za vso ukazno vrstico). import() ostane tu, ker ga koda, prevedena z vm, ne sme klicati.
 */
const ZAGON_OTROKA = `process.once("message", (d) => { const s = new (require("node:vm").Script)(d.koda, d.prevod ? { cachedData: d.prevod } : {}); s.runInThisContext()(d, require, (u) => import(u), s); });`;
/**
 * Jedra bralnika kot besedilo: ISTI kos dobita otroski proces in telefon (scripts/android-bralnik.mts). Okolje mu da samo napihni in naloziPdf.
 * __name: ce gradnja doda ovoj imen.
 */
export const KODA_JEDER = `var __name = (f) => f;
  const xml = (${jedroXml.toString()})();
  const vid = (${jedroVidnosti.toString()})(xml);
  const svet = (${jedroSveta.toString()})(xml, ${JSON.stringify(DOVOLJENO)});
  const post = (${jedroPostavitve.toString()})();
  const slogiDocx = (${jedroSlogovDocx.toString()})(xml, vid, svet);
  const docx = (${jedroDocx.toString()})(xml, vid, svet, post, slogiDocx);
  const slogiOdt = (${jedroSlogovOdt.toString()})(xml, vid, svet);
  const odt = (${jedroOdt.toString()})(xml, vid, svet, post, slogiOdt);
  const tabele = (${jedroTabel.toString()})(xml, vid);
  const jedro = (${jedroRazclembe.toString()})(napihni, naloziPdf, xml, vid, svet, slogiDocx, slogiOdt, docx, odt, tabele);`;
/** Koda otroskega procesa: jedra + sporocilo nazaj prek IPC ({ ok, izid } ali { ok: false, razlog }). Otrok prejme eno nalogo in se konca. */
const KODA_OTROKA = `((d, require, uvozi, skripta) => { "use strict";
  const { inflateRawSync: napihni } = require("node:zlib");
  const naloziPdf = () => uvozi(d.unpdf);
  ${KODA_JEDER}
  if (!d.prevod) (${ogrejBralnik.toString()})(vid, slogiDocx, slogiOdt, docx, odt), process.send({ prevod: skripta.createCachedData() });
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
})`;

// V glavni niti samo neposredni klici besedilo* (brez PDF).
const xmlJedro = jedroXml();
const vidJedro = jedroVidnosti(xmlJedro);
const svetJedro = jedroSveta(xmlJedro, DOVOLJENO);
const postJedro = jedroPostavitve();
const slogiJedro = jedroSlogovDocx(xmlJedro, vidJedro, svetJedro);
const slogiPisarne = jedroSlogovOdt(xmlJedro, vidJedro, svetJedro);
const jedro = jedroRazclembe(inflateRawSync, () => Promise.reject(new Error("PDF samo v delavcu")), xmlJedro, vidJedro, svetJedro, slogiJedro, slogiPisarne, jedroDocx(xmlJedro, vidJedro, svetJedro, postJedro, slogiJedro), jedroOdt(xmlJedro, vidJedro, svetJedro, postJedro, slogiPisarne), jedroTabel(xmlJedro, vidJedro));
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

/** Vrsta po vsebini (»zip« = paket Office ali ODT, tudi z geslom). */
export const vrstaDokumenta = (ime: string, b: Uint8Array): Vrsta | "zip" | null => jedro.vrstaDokumenta(ime, b);

export const besediloDocx = (xml: string, rok = Infinity, znakov = Infinity): string => vGlavni(() => jedro.besediloDocx(xml, rok, znakov));
export const besediloOdt = (xml: string, rok = Infinity, znakov = Infinity): string => vGlavni(() => jedro.besediloOdt(xml, rok, znakov));
export const besediloXlsx = (deljeni: string, listi: string[], rok = Infinity, znakov = Infinity): string =>
  tabelaVBesedilo(vGlavni(() => jedro.vrsticeXlsx(listi.map((xml) => ({ xml })), { nizi: deljeni, rok, znakov })).vrstice);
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

/** Predpomnilnik V8 za kodo otroka: prvi otrok ga vrne, naslednjim kode ni treba znova prevesti (okrog 12 ms na dokument). */
let prevodKode: Uint8Array | undefined;

/** Razclemba v otroskem procesu: konca se natanko enkrat (sporocilo, napaka, izhod, rok ali pomnilnik). Brez rezerve v glavni niti. */
function vOtroku(ime: string, bajti: Uint8Array, meje: Meje): Promise<IzidJedra> {
  if (!(meje.casMs > 0)) return Promise.reject(new NapakaDokumenta("cas"));
  return new Promise((resolve, reject) => {
    const pomnilnikMb = meje.pomnilnikMb ?? 512;
    let otrok: ChildProcess;
    try {
      otrok = spawn(process.execPath, [`--max-old-space-size=${pomnilnikMb}`, "-e", ZAGON_OTROKA], {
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
    const poslan = prevodKode;
    otrok.on("message", (s: { ok: boolean; izid?: IzidJedra; razlog?: string; opis?: string; prevod?: Uint8Array }) => {
      // prevod kode pride pred branjem dokumenta; od otroka, ki ga je ze dobil, ga ne sprejmemo
      if (s.prevod) return void (poslan ?? (prevodKode ??= s.prevod));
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
    otrok.send({ ime, bajti, meje: { ...meje }, unpdf: naslovUnpdf(), koda: KODA_OTROKA, prevod: poslan }, (e) => {
      if (e) zakljuci(new NapakaDokumenta("poskodovan"));
    });
  });
}

/** Pravilo 6 (nevidni znaki) za racunalnik in telefon. SAMOSTOJNA funkcija kot jedra. */
export function jedroNevidnih() {
  /** Kandidati: oblikovni (Cf), locila vrstic, izbirniki razlicic in krmilni znaki razen preloma vrstice in tabulatorja. */
  const NEVIDNI = /[\p{Cf}\u2028\u2029\uFE00-\uFE0F\u{E0100}-\u{E01EF}]|(?![\n\r\t])\p{Cc}/gu;
  /** Locila vrstic in strani (PDF \f, Word \v, U+2028/9, NEL): postanejo prelom vrstice, da se besede ne zlepijo. */
  const PRELOMI = /^[\f\v\u0085\u2028\u2029]$/;
  const HAN = /\p{Script=Han}/u;
  // RegExp iz niza: v /…/u bi Extended_Pictographic (ES2019) ustavil branje vira v starem WebView
  const EMODZI = new RegExp("[\\p{Extended_Pictographic}#*0-9]", "u");
  /** Za ZWJ: slika ali odtenek koze; stevka ni del zaporedja emodzijev (»1<ZWJ>200« je znesek s skritim znakom). */
  const SLIKOVNI = new RegExp("[\\p{Extended_Pictographic}\\p{Emoji_Modifier}]", "u");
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
    if (k === 0x200d) return (SLIKOVNI.test(pred) && SLIKOVNI.test(za)) || INDIJSKE.test(pred) || INDIJSKE.test(za) || (predIzbirnik && SLIKOVNI.test(za));
    if (k === 0x200c) return NELATINICNA.test(pred) && NELATINICNA.test(za);
    if (k === 0x200e || k === 0x200f || k === 0x061c) return RTL.test(pred) || RTL.test(za);
    return false;
  }
  /**
   * Odstrani nevidne znake iz besedila in celic izida (ne smejo do modela), razen dovoljenih po smeOstati(). Vsak zavrzen znak razen
   * zacetnega BOM in mehkega deljaja je oznacen (nevidniZnaki); locila vrstic postanejo prelom.
   */
  return function brezNevidnih(izid: IzidJedra): IzidJedra {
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
  };
}
const brezNevidnih = jedroNevidnih();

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
  const izid = brezNevidnih(await vDelavcu(ime, bajti, { ...meje, brezSkritih: true, prikaz: !!meje.stevilke }));
  const izpusceno = new Set(izid.izpusceno ?? []);
  // skrit list Excel ne pokaze: ne gre v besedilo; oznako skritiListi da ze jedro (brezSkritih)
  const vrstice = vidneVrstice(izid);
  const besedilo = vrstice ? await tabelaVBesediloPoKoscih(vrstice, meje.stevilke ? vrsticaLastnika : vrsticaTabele) : (izid.besedilo ?? "");
  const vrsta = izid.vrsta;
  const opozorila = izpusceno.size ? { izpusceno: [...izpusceno] } : {};
  // Vec od meje znanja ne gre v znanje; prerez je oznacen, da ga vmesnik pove.
  if (besedilo.length <= meje.znakov && !izid.skrajsano) return { vrsta, besedilo, tabela: izid.tabela, skrajsano: false, ...opozorila };
  return { vrsta, besedilo: besedilo.slice(0, mestoReza(besedilo, Math.min(meje.znakov, besedilo.length))), tabela: izid.tabela, skrajsano: true, ...opozorila };
}

/**
 * Mesto reza predolgega besedila (pravilo 9): konec zadnje cele vrstice, sicer tabulator ali presledek, ki ne loci tisocic (1 234,56), a najvec
 * OKNO_REZA znakov nazaj (dolga vrstica za kratkim naslovom ne odnese vsega). Brez takega mesta tik pred stevilom: nikoli sredi zneska.
 */
function mestoReza(s: string, meja: number): number {
  const OKNO_REZA = 2000;
  const vrstica = s.lastIndexOf("\n", meja);
  if (vrstica > 0 && meja - vrstica <= OKNO_REZA) return vrstica;
  const stevka = (i: number) => /\d/.test(s[i] ?? "0"); // za koncem prejetega besedila je lahko stevka
  for (let i = meja; i > 0 && meja - i <= OKNO_REZA; i--) if (s[i] === "\t" || (s[i] === " " && !(stevka(i - 1) && stevka(i + 1)))) return i;
  let i = meja;
  if (/[\d.,\s]/.test(s[meja] ?? "0")) while (i > 0 && /[\d.,\s]/.test(s[i - 1]!)) i--;
  return i;
}
