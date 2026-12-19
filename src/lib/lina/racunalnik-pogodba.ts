/**
 * Pogodba Computer Use iz specifikacije »Hybrid AI« (razdelek 4; lastnik 19. 12. 2026 »Vse uporabi«): getDisplays, captureScreen,
 * inspectScreen, click, typeText, pressKey, scroll, openApplication, stopTask. Izvedba ze obstaja (lina-mcp.ts, lina-mcp-izvedba.server.ts):
 * ta modul samo prevede ime v orodje in vse preverjanje (razberiKlic) ter vrata in potrditev (izvediKlicMcp) prepusti obstojeci kodi.
 * Vrstni red iz specifikacije: najprej dostopnost (inspectScreen = ostevilceni elementi), koordinatni klik ni podprt.
 */
import { razberiKlic, type IzidMcp, type KlicMcp } from "./lina-mcp.ts";

export type DejanjePogodbe =
  | { vrsta: "getDisplays" }
  | { vrsta: "captureScreen" }
  | { vrsta: "inspectScreen" }
  | { vrsta: "click"; element?: number; x?: number; y?: number; button?: "left" | "right" }
  | { vrsta: "typeText"; text: string }
  | { vrsta: "pressKey"; key: string }
  | { vrsta: "scroll"; deltaY: number }
  | { vrsta: "openApplication"; name: string }
  | { vrsta: "stopTask"; taskId: string };

const TIPKA = /^[a-z0-9]+(?:\+[a-z0-9]+){0,3}$/i;
const IME_PROGRAMA = /^[\p{L}\p{N} ._-]{1,60}$/u;

/** Ime iz pogodbe -> preverjen klic obstojecega orodja, ali razlog (niz), zakaj ga ni. */
export function vKlicMcp(d: DejanjePogodbe): KlicMcp | string {
  switch (d.vrsta) {
    case "getDisplays":
      return razberiKlic("stanje_naloge", {});
    case "captureScreen":
      return razberiKlic("posnetek_zaslona", {});
    case "inspectScreen":
      return razberiKlic("stevilke_elementov", {});
    case "click":
      if (d.element === undefined) return "Klik po koordinatah ni podprt: najprej inspectScreen (elementi iz dostopnosti), nato click z element.";
      return d.button === "right" ? "Desni klik ni podprt." : razberiKlic("klikni_element", { stevilka: d.element });
    case "typeText":
      return razberiKlic("vpisi_besedilo", { besedilo: d.text });
    case "pressKey":
      return typeof d.key === "string" && TIPKA.test(d.key) ? razberiKlic("takojsnji_ukaz", { ukaz: `pritisni ${d.key.toLowerCase()}` }) : "key: tipka ali kombinacija (npr. ctrl+t).";
    case "scroll":
      return Number.isFinite(d.deltaY) && d.deltaY !== 0 ? razberiKlic("takojsnji_ukaz", { ukaz: d.deltaY > 0 ? "pomakni dol" : "pomakni gor" }) : "deltaY: stevilo, ne 0.";
    case "openApplication":
      if (typeof d.name !== "string") return "name: ime programa ali naslov https://.";
      if (/^https?:/i.test(d.name)) return razberiKlic("odpri_naslov", { url: d.name });
      return IME_PROGRAMA.test(d.name) ? razberiKlic("takojsnji_ukaz", { ukaz: `odpri ${d.name}` }) : "name: ime programa (crke, stevilke, presledek).";
    case "stopTask":
      return "Ustavitev je »Ustavi vse« v Lini ali preklic naloge (API tasks/:id/cancel); pogodba je ne izvaja.";
  }
  return "Neznano dejanje.";
}

type Izvajalec = (dir: string | undefined, klic: KlicMcp) => Promise<IzidMcp>;

/** Izvede dejanje pogodbe skozi ista vrata kot MCP (privzeto izvediKlicMcp); zavrnjeno se ne izvede. */
export async function izvediPogodbo(dir: string | undefined, d: DejanjePogodbe, izvajalec?: Izvajalec): Promise<IzidMcp> {
  const klic = vKlicMcp(d);
  if (typeof klic === "string") return { koda: "zavrnjeno", besedilo: klic };
  const izv = izvajalec ?? (await import("./lina-mcp-izvedba.server.ts")).izvediKlicMcp;
  return izv(dir, klic);
}
