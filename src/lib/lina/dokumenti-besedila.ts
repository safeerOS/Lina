import { jezikVmesnika, type Jezik } from "./besedila.ts";
/** Besedila za iskanje po dokumentih podjetja (naloga 56; sl + en). Locena datoteka, da se ne prekriva z besedila.ts (vzporedno delo). */
const sl = {
  naslov: "Asistentka odgovarja iz vaših dokumentov",
  opis: "Lina v pogovoru poišče odgovor v znanju podjetja in v dokumentih iz izbrane mape (PDF, DOCX, ODT, XLSX, CSV, TXT, MD) ter navede dokument in odsek. Česar v dokumentih ni, ne ugiba. Mapa se ponovno prebere, ko se datoteka spremeni. Najdeni odseki gredo vašemu ponudniku modela skupaj z vprašanjem.",
  mapa: "Mapa z dokumenti (polna pot)",
  shrani: "Shrani mapo",
  odstrani: "Brez mape",
  datotek: "dokumentov v mapi",
  brezMape: "Mapa ni izbrana: Lina išče samo po znanju podjetja.",
  napaka: "Mape ni mogoče uporabiti: vpišite polno pot do obstoječe mape (ne povezave).",
  shranjeno: "Shranjeno.",
};
const en: Record<keyof typeof sl, string> = {
  naslov: "The assistant answers from your documents",
  opis: "In the conversation Lina looks for the answer in the company knowledge and in documents from the chosen folder (PDF, DOCX, ODT, XLSX, CSV, TXT, MD) and names the document and section. She does not guess what is not in the documents. The folder is read again when a file changes. Found sections go to your model provider together with the question.",
  mapa: "Folder with documents (full path)",
  shrani: "Save folder",
  odstrani: "No folder",
  datotek: "documents in the folder",
  brezMape: "No folder chosen: Lina searches only the company knowledge.",
  napaka: "The folder cannot be used: enter the full path to an existing folder (not a link).",
  shranjeno: "Saved.",
};
export type BesedaDokumentov = keyof typeof sl;
export const besedilaDokumentov = { sl, en };
export function besedaDokumentov(kljuc: BesedaDokumentov, jezik: Jezik = jezikVmesnika()): string {
  return besedilaDokumentov[jezik][kljuc];
}
