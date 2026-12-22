/**
 * Enotni 1-klik cevovod izdaje (Lina 0.2.23):
 * CodeRabbit pregled -> testi -> git push (brez force) -> GitHub Actions CI -> gradnja/prenos paketa -> namestitev in zagon.
 * - Zahteva natanko ENO potrditev lastnika ("da" na računalniku ALI na telefonu prek LAN / Global Linka).
 * - Nikoli ne briše uporabnikovih podatkov (brez force-push, brez adb uninstall, brez brisanja vej).
 * - Strogo samo za asistentko (nikoli dostopno tajnici / telefonskim klicem in nikoli iz nezaupanih dokumentov/priponk).
 */

import { prosiZaPonavljanje } from "./ponavljanje.ts";

export type VrstaCiljaIzdaje = "racunalnik" | "android";

export type PredlogIzdaje = {
  id: string;
  mapa: string;
  veja: string;
  vrsta: VrstaCiljaIzdaje;
  ustvarjenoMs: number;
  poteceMs: number;
};

export type KorakIzida = {
  korak: string;
  ok: boolean;
  opis: string;
};

export type IzidCevovoda = {
  ok: boolean;
  koraki: KorakIzida[];
  povzetek: string;
};

export const ROK_PREDLOGA_IZDAJE_MS = 15 * 60_000;

const CEVOVOD_RE =
  /(?<![\p{L}\d])(?:cevovod\s+izdaj\p{L}*|objavi\s+in\s+namesti|daj\s+v\s+ci|po[zž]eni\s+ci|coderabbit.*(?:ci|paket|namesti|deb|apk)|(?:ci|github).*(?:coderabbit|paket|namesti|deb|apk)|naredi\s+namestitven\p{L}*\s+paket|release\s+pipeline)(?![\p{L}\d])/iu;

const POTRDITEV_DA_RE = /^\s*(?:da|ja|potrjujem|potrdi|dovoli(?:m)?|odobrim|odobri|ok|yes|approve)\s*[!.]*\s*$/iu;
const ZAVRNITEV_NE_RE = /^\s*(?:ne|prekli[cč]i|ustavi|zavrni|no|cancel)\s*[!.]*\s*$/iu;

export function jeZahtevaCevovodaIzdaje(besedilo: string): boolean {
  return CEVOVOD_RE.test(besedilo) && !prosiZaPonavljanje(besedilo);
}

export function jePotrditevIzdaje(besedilo: string): boolean {
  return POTRDITEV_DA_RE.test(besedilo);
}

export function jeZavrnitevIzdaje(besedilo: string): boolean {
  return ZAVRNITEV_NE_RE.test(besedilo);
}

export function zaznajVrstoCilja(besedilo: string): VrstaCiljaIzdaje {
  if (/(?<![\p{L}\d])(?:android|telefon|samsung|apk)(?![\p{L}\d])/iu.test(besedilo)) return "android";
  return "racunalnik";
}

export function vprasanjeZaPotrditevIzdaje(p: PredlogIzdaje, en = false): string {
  if (en) {
    return (
      `I prepared the full release pipeline for ${p.mapa} (branch ${p.veja}, target: ${p.vrsta}):\n` +
      "1. CodeRabbit review (stops if errors found)\n" +
      "2. git push (no force-push, no deletions)\n" +
      "3. GitHub Actions CI + package build/download (.deb / signed .apk)\n" +
      "Tests and install are not run: you install the package yourself.\n\n" +
      "Reply **yes** (here or on your phone) to allow the entire pipeline, or **no** to cancel."
    );
  }
  return (
    `Pripravila sem enoten cevovod izdaje za ${p.mapa} (veja ${p.veja}, cilj: ${p.vrsta === "android" ? "Android APK" : "Linux .deb"}):\n` +
    "1. CodeRabbit pregled kode (ustavi se, če najde napake)\n" +
    "2. Potisk na GitHub (brez force-push, brez brisanja)\n" +
    "3. GitHub Actions CI ter gradnja/prenos paketa (.deb ali podpisan .apk)\n" +
    "Preizkusov in namestitve cevovod ne izvede: paket namestiš sam.\n\n" +
    "Ali dovoliš izvedbo celotnega cevovoda? Odgovori z **»da«** (tukaj na računalniku ali na telefonu) ali **»ne«** za preklic."
  );
}

export function oblikujIzidCevovoda(izid: IzidCevovoda, en = false): string {
  const glava = izid.ok
    ? en
      ? "Release pipeline completed successfully:"
      : "Cevovod izdaje je uspešno zaključen:"
    : en
      ? "Release pipeline stopped before completion:"
      : "Cevovod izdaje se je ustavil pred zaključkom:";
  const vrstice = izid.koraki.map((k) => `${k.ok ? "✓" : "✗"} ${k.korak}: ${k.opis}`);
  return `${glava}\n${vrstice.join("\n")}${izid.povzetek ? `\n\n${izid.povzetek}` : ""}`;
}
