/**
 * Skupna tabela primerov vidnosti telefona in racunalnika (vidnost-primeri.json, pravilo 15) kot dokumenti. Samo za preizkuse
 * (dokument-izvlecek-skrito.test.ts, android-bralnik.test.ts).
 */
import { readFileSync } from "node:fs";
import { ustvariZip } from "./zunanja-koda.ts";

const P = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
export const povezave = (p: Array<[string, string, string]>) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${p.map(([id, tip, cilj]) => `<Relationship Id="${id}" Type="${tip.includes("://") ? tip : `${P}/${tip}`}" Target="${cilj}"/>`).join("")}</Relationships>`;

export type Primer = { id: string; vrsta: string; deli: Record<string, string>; povezave?: string[][]; vsebuje?: string[]; neVsebuje?: string[]; oznake?: string[]; neberljiv?: boolean; razlog?: string; najvecZnakov?: number; kodiranje?: Record<string, "utf-16le" | "utf-16be" | "latin1"> };
export const TABELA = JSON.parse(readFileSync(new URL("../../../openline/android/samostojna/src/test/resources/dokumenti/vidnost-primeri.json", import.meta.url), "utf8")) as {
  prostori: Record<string, string>;
  primeri: Primer[];
  primeriTabel: Primer[];
  primeriVrednosti: Array<Omit<Primer, "vsebuje"> & { element: string; atribut: string; cisto: string[]; pregled: string[] }>;
};
/** Vrednosti tik na meji tabele dovoljenega (cisto) in tik zunaj nje (pregled): »@@« v delih je vrednost, besedilo »Vidno« ostane vedno. */
export const VREDNOSTI: Primer[] = TABELA.primeriVrednosti.flatMap((q) =>
  [...q.cisto.map((v) => [v, false] as const), ...q.pregled.map((v) => [v, true] as const)].map(([v, zunaj]) => ({
    ...q,
    id: `${q.id} = ${v}`,
    deli: Object.fromEntries(Object.entries(q.deli).map(([pot, x]) => [pot, x.replaceAll("@@", () => v)])),
    vsebuje: ["Vidno"],
    oznake: zunaj ? ["NEPREVERJENO"] : [],
  })),
);
const NS = Object.entries(TABELA.prostori).map(([k, v]) => ` xmlns:${k}="${v}"`).join("");
const KORENI: Array<[RegExp, string]> = [[/^word\/styles\d*\.xml$/, "w:styles"], [/^word\/settings\.xml$/, "w:settings"], [/^word\/header\d*\.xml$/i, "w:hdr"], [/^word\/footer\d*\.xml$/, "w:ftr"], [/^word\/footnotes\.xml$/, "w:footnotes"], [/^content\.xml$/, "office:document-content"], [/^styles\.xml$/, "office:document-styles"]];
const ovij = (ime: string, x: string): string => {
  if (/^(?:\ufeff|<\?xml)/.test(x)) return x; // cel del
  const koren = (k: string, notri: string) => (x.startsWith(`<${k}`) ? x : `<${k}${NS}>${notri}</${k}>`);
  if (ime === "word/document.xml") return koren("w:document", /^<w:(body|background)/.test(x) ? x : `<w:body>${x}</w:body>`);
  if (ime.startsWith("word/theme/")) return koren("a:theme", `<a:themeElements><a:clrScheme name="t">${x}</a:clrScheme></a:themeElements>`);
  const k = KORENI.find(([r]) => r.test(ime))?.[1];
  return k ? koren(k, x) : x;
};
/** Del v kodiranju iz primera (latin1: znak je bajt), sicer UTF-8. */
const bajti = (v: Primer, pot: string, x: string): Buffer => {
  const k = v.kodiranje?.[pot];
  return k === "utf-16be" ? Buffer.from(x, "utf16le").swap16() : Buffer.from(x, k === "utf-16le" ? "utf16le" : (k ?? "utf8"));
};
export const paket = (v: Primer): Uint8Array => {
  if (v.vrsta === "csv") return bajti(v, "a.csv", v.deli["a.csv"]!);
  const deli = Object.entries(v.deli).map(([pot, x]) => ({ pot, vsebina: bajti(v, pot, ovij(pot, x)) }));
  if (v.vrsta === "odt") return ustvariZip([{ pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" }, { pot: "META-INF/manifest.xml", vsebina: "<manifest/>" }, ...deli]);
  if (v.vrsta === "xlsx") return ustvariZip([{ pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "xl/workbook.xml"]]) }, ...deli]);
  const pov = v.povezave ?? deli.flatMap(({ pot }) => {
    const vrsta = pot.startsWith("word/theme/") ? "theme" : /^word\/(header|footer|footnotes|endnotes|styles|settings|comments)\d*\.xml$/.exec(pot)?.[1];
    return vrsta ? [[vrsta === "theme" ? vrsta : pot.slice(5, -4), vrsta, pot.slice(5)]] : [];
  });
  const privzeti = [
    { pot: "[Content_Types].xml", vsebina: "<Types/>" },
    { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "word/document.xml"]]) },
    { pot: "word/_rels/document.xml.rels", vsebina: povezave(pov as Array<[string, string, string]>) },
  ];
  return ustvariZip([...privzeti.filter(({ pot }) => !v.deli[pot]), ...deli]);
};
