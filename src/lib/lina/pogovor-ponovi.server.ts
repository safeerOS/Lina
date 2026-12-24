/**
 * F4: »Uredi in pošlji znova« zadnjega sporočila in »Ponovno generiraj« zadnjega odgovora.
 * Zadnja izmenjava (sporočilo lastnika + odgovori Line za njim) se umakne iz pogovora v `pogovor-zavrzeno.jsonl` (izbriše se šele s pogovorom),
 * iz trajnega spomina, povzetka in sinhronizacije pa gre, da je Lina ne navaja več;
 * odjemalec nato sporočilo pošlje znova kot običajno. Zavrnjeno, kadar bi ponovitev podvojila učinek: od sporočila je nastala naloga
 * orkestratorja, sporočilo je razveljavitev (»razveljavi zadnje« ali odgovor na Linino ponudbo) ali pa ima priponke (se ne shranijo).
 * Opomnikov in koledarja iz prejšnjega odgovora ne razveljavi (odjemalec to napiše).
 */
import { appendFile, rm } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { jasenOdgovor, oznaciPonovitevOS, vVrstiPogovora, type SporociloAsistenta } from "./asistent-pogovor.server.ts";
import { jeRazveljaviZadnje } from "./lokalni-ukazi.ts";
import { POVZETEK, vsiArhivi } from "./pogovori-arhiv.server.ts";
import { pozabiVSinhronu, zaporedno } from "./sinhron-telefon.server.ts";
import { jeNeberljivSpomin } from "./spomin-baza.server.ts";
import { DATOTEKA_ZAVRZENO, idTrenutnegaPogovora, pozabiIzmenjave, zavrziPovzemanje } from "./spomin-pogovor.server.ts";

export { DATOTEKA_ZAVRZENO };
export type IzidPonovitve = { ok: true; besedilo: string; zgodovina: SporociloAsistenta[] } | { ok: false; razlog: "ni-sporocila" | "naloga-nastala" | "priponke" | "prazno" | "caka-potrditev" | "razveljavitev" | "spomin"; zgodovina: SporociloAsistenta[] };

export async function pripraviPonovitev(token: string | null, dir?: string, novoBesedilo?: string): Promise<IzidPonovitve> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const naloge = await (await import("./orkestrator.server.ts")).orkestrator(root).seznam().catch(() => []);
  const { jePonudbaRazveljavitve } = await import("./razveljavi-zapis.server.ts");
  return zaporedno(() => vVrstiPogovora(root, async () => {
    const zg = (await readJsonFile<SporociloAsistenta[]>(root, "asistent.json").catch(() => null)) ?? [];
    const i = zg.map((x) => x.vloga).lastIndexOf("lastnik");
    const zaVrnitev = (razlog: Extract<IzidPonovitve, { ok: false }>["razlog"]): IzidPonovitve => ({ ok: false, razlog, zgodovina: zg });
    if (i < 0) return zaVrnitev("ni-sporocila");
    const staro = zg[i]!;
    if (staro.besedilo.includes("📎")) return zaVrnitev("priponke");
    if (zg.slice(i + 1).some((x) => x.cakaPotrditev)) return zaVrnitev("caka-potrditev");
    // ponovljen stavek bi razveljavil se eno dejanje, ponovljen »da« pa skril odgovor, kaj je ze razveljavljeno
    if (jeRazveljaviZadnje(staro.besedilo) || jasenOdgovor(zg.slice(0, i), staro.besedilo, jePonudbaRazveljavitve)) return zaVrnitev("razveljavitev");
    const t = Date.parse(staro.cas);
    if (naloge.some((n) => Date.parse(n.zacetek) >= t - 1000)) return zaVrnitev("naloga-nastala");
    const besedilo = (novoBesedilo ?? staro.besedilo).trim();
    if (!besedilo) return zaVrnitev("prazno");
    const umaknjena = zg.slice(i);
    const ostane = zg.slice(0, i);
    // najprej spomin: ce izbris ne uspe, pogovor ostane nespremenjen. Neberljiv spomin umika ne ustavi, ker priklica iz njega ni.
    try {
      await pozabiIzmenjave(root, umaknjena, [...ostane, ...(await vsiArhivi(root)).flatMap((a) => a.sporocila)]);
    } catch (e) {
      if (!jeNeberljivSpomin(e)) return zaVrnitev("spomin");
    }
    const pogovor = await idTrenutnegaPogovora(root);
    await appendFile(path.join(root, DATOTEKA_ZAVRZENO), umaknjena.map((x) => JSON.stringify({ ...x, pogovor })).join("\n") + "\n", { mode: 0o600 });
    // povzetek, ki sega do umaknjenega sporocila ali tega ne pove, naredi naslednji odgovor znova iz preostalih sporocil
    zavrziPovzemanje(root);
    const povzetek = await readJsonFile<{ do?: unknown }>(root, POVZETEK).catch(() => null);
    if (!(Date.parse(String(povzetek?.do)) < t)) await rm(path.join(root, POVZETEK), { force: true });
    await writeJson(root, "asistent.json", ostane);
    // pogovor je ze zapisan brez umaknjene izmenjave: neuspel zapis stanja sinhronizacije lastniku ne sme vzeti besedila
    await pozabiVSinhronu(root, umaknjena).catch(() => console.warn("lina pogovor-ponovi: stanje sinhronizacije ni zapisano"));
    // sporocilo z vticnice OS ostane ob ponovitvi sporocilo z vticnice (ne lastnikova potrditev); spremenjeno besedilo je lastnikovo
    if (staro.izPovezaveOS) oznaciPonovitevOS(root, staro.besedilo);
    return { ok: true, besedilo, zgodovina: ostane };
  }));
}
