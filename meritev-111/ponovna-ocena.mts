// NALOGA-111 (1): ponovna ocena pravilnosti brez novih klicev (svetovalec): prva ocena je iskala kljuc kot podniz v besedilu s citati,
// zato je »1« ujel »[1]«, »ne«/»ni« pa notranjost besed. Tu: oznake [n] odstranjene, kratki kljuci (do 3 znake) in stevilke samo kot
// cela beseda, daljsi kot zacetek besede. argv[2] = jsonl; argv[3] = "izpis" izpise vse odgovorjene B, C, D za rocni pregled.
import { readFileSync } from "node:fs";
import { wilson } from "./statistika.mts";

const nabor = JSON.parse(readFileSync(new URL("./vprasanja.json", import.meta.url), "utf8")) as {
  dejstva: Array<{ id: number; kljuc: string[][] }>;
  nikalna: Array<{ id: number; kljuc: string[][] }>;
};
const kljuci = new Map<number, string[][]>([...nabor.dejstva, ...nabor.nikalna].map((d) => [d.id, d.kljuc]));
const zlozi = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/(\d),(\d)/g, "$1.$2");
export function besede(s: string): string[] {
  return (zlozi(s.replace(/\[\d{1,3}\]/g, " ")).match(/[\p{L}\p{N}]+(?:\.\d+)?/gu) ?? []);
}
export function ujema(besedilo: string, kljuc: string[][]): boolean {
  const b = besede(besedilo);
  return kljuc.length > 0 && kljuc.every((alt) => alt.some((k) => (k.length <= 3 || /\d/.test(k) ? b.includes(k) : b.some((w) => w.startsWith(k)))));
}
// samopreverba
if (ujema("Velja ena ura. [1]", [["1"]]) || !ujema("Je 1 paket. [1]", [["1"]]) || ujema("Nekaj je. [1]", [["ne"]]) || !ujema("Ne, ni. [1]", [["ne"]]) || !ujema("beta 0,7 [1]", [["0.7"]])) throw new Error("samopreverba ocene");

type Z = { id: number; skupina: string; niVVirih: boolean; napaka: unknown; besedilo: string; vprasanje: string };
const zapisi = readFileSync(process.argv[2]!, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Z);
for (const g of ["A", "B", "C", "D"]) {
  const s = zapisi.filter((z) => z.skupina === g && !z.napaka);
  const odg = s.filter((z) => !z.niVVirih);
  const ok = odg.filter((z) => ujema(z.besedilo, kljuci.get(z.id)!));
  const [a, b] = wilson(ok.length, s.length);
  console.log(`${g}: odgovorjenih ${odg.length}/${s.length}, kljuc ujet ${ok.length}/${s.length} = ${((100 * ok.length) / s.length).toFixed(1)} % [${(100 * a).toFixed(1)}-${(100 * b).toFixed(1)}]; kljuc NI ujet: ${odg.filter((z) => !ok.includes(z)).map((z) => z.id).join(", ") || "-"}`);
  if (process.argv[3] === "izpis") for (const z of odg) console.log(`  ${g}${z.id} [${ok.includes(z) ? "K" : "-"}] ${z.vprasanje} => ${z.besedilo.slice(0, 260)}`);
}
