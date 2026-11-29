// NALOGA-42, tocka 7: prava meritev izbire mozganov z lastnikovimi kljuci (15 nalog, 5 na stopnjo, brez osebnih podatkov).
// Primerja usmerjanje po zahtevnosti, vedno najmocnejsi in vedno najcenejsi: cas, zetoni, uspesnost (preverba v kodi).
// Zagon (vodja, z lastnikovim »da«: 45 klicev, stanejo zetone):
//   LINA_DATA=<mapa podatkov Line> node --experimental-strip-types scripts/meri-izbiro-mozganov.mts > meritev.tsv
// Bere samo shranjene kljuce (nic ne zapise v nastavitve Line). Izpise ponudnika/model, ms, zetone in uspeh; nikoli kljuca ali vsebine.
import { izmeri, povzemi } from "../src/lib/lina/izbira-mozganov-meritev.ts";
import { kandidatiAsistentke } from "../src/lib/lina/keys.server.ts";
import { posnetekPorabe } from "../src/lib/lina/poraba-modelov.ts";
import { callProvider } from "../src/lib/lina/providers.ts";
import { jeBrezplacenModel } from "../src/lib/lina/types.ts";

const dir = process.env.LINA_DATA;
if (!dir) {
  console.error("Nastavite LINA_DATA.");
  process.exit(2);
}
const { kandidati } = await kandidatiAsistentke(dir);
// meritev ne uporablja brezplacnih modelov (pogoji ponudnikov) - tudi ce je stikalo vklopljeno
const placljivi = kandidati.filter((k) => !jeBrezplacenModel(k.model));
if (placljivi.length < 2) {
  console.error(`Za primerjavo sta potrebna vsaj dva shranjena modela (najdenih: ${placljivi.length}).`);
  process.exit(2);
}
const zetoni = (provider: string, model: string) => {
  const z = posnetekPorabe().poModelu.filter((x) => x.provider === provider && x.model === model);
  return { vhod: z.reduce((s, x) => s + x.vhod, 0), izhod: z.reduce((s, x) => s + x.izhod, 0) };
};
const vrstice = await izmeri(placljivi, async (k, besedilo) => {
  const prej = zetoni(k.provider, k.model);
  const r = await callProvider({ ...k, text: besedilo, system: "Si Lina, asistentka. Odgovori kratko in v jeziku vprasanja.", maxTokens: 600, najvecZnakov: 3000, vsebinaKlica: false, timeoutMs: 60_000, brezZamenjave: true });
  const po = zetoni(k.provider, k.model);
  return { ok: r.ok, besedilo: r.ok ? r.text : "", vhod: po.vhod - prej.vhod, izhod: po.izhod - prej.izhod };
});
console.log(["naloga", "stopnja", "strategija", "model", "ms", "vhod", "izhod", "uspeh"].join("\t"));
for (const v of vrstice) console.log([v.naloga, v.stopnja, v.strategija, v.model, v.ms, v.vhod, v.izhod, v.uspeh ? 1 : 0].join("\t"));
const p = povzemi(vrstice);
for (const [s, x] of Object.entries(p)) console.log(`# ${s}\tms=${x.ms}\tvhod=${x.vhod}\tizhod=${x.izhod}\tuspesnih=${x.uspesnih}/${x.nalog}`);
