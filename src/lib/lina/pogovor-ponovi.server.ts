/**
 * F4: »Uredi in pošlji znova« zadnjega sporočila in »Ponovno generiraj« zadnjega odgovora.
 * Zadnja izmenjava (sporočilo lastnika + odgovori Line za njim) se umakne iz pogovora v `pogovor-zavrzeno.jsonl` (nič se ne izbriše),
 * odjemalec nato sporočilo pošlje znova kot običajno. Zavrnjeno, kadar bi ponovitev podvojila učinek: od sporočila je nastala naloga
 * orkestratorja, sporočilo je razveljavitev (»razveljavi zadnje« ali odgovor na Linino ponudbo) ali pa ima priponke (se ne shranijo).
 * Opomnikov in koledarja iz prejšnjega odgovora ne razveljavi (odjemalec to napiše).
 */
import { appendFile } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { jasenOdgovor, oznaciPonovitevOS, vVrstiPogovora, type SporociloAsistenta } from "./asistent-pogovor.server.ts";
import { jeRazveljaviZadnje } from "./lokalni-ukazi.ts";

export const DATOTEKA_ZAVRZENO = "pogovor-zavrzeno.jsonl";
export type IzidPonovitve = { ok: true; besedilo: string; zgodovina: SporociloAsistenta[] } | { ok: false; razlog: "ni-sporocila" | "naloga-nastala" | "priponke" | "prazno" | "caka-potrditev" | "razveljavitev"; zgodovina: SporociloAsistenta[] };

export async function pripraviPonovitev(token: string | null, dir?: string, novoBesedilo?: string): Promise<IzidPonovitve> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const naloge = await (await import("./orkestrator.server.ts")).orkestrator(root).seznam().catch(() => []);
  const { jePonudbaRazveljavitve } = await import("./razveljavi-zapis.server.ts");
  return vVrstiPogovora(root, async () => {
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
    await appendFile(path.join(root, DATOTEKA_ZAVRZENO), zg.slice(i).map((x) => JSON.stringify(x)).join("\n") + "\n", { mode: 0o600 });
    const ostane = zg.slice(0, i);
    await writeJson(root, "asistent.json", ostane);
    // sporocilo z vticnice OS ostane ob ponovitvi sporocilo z vticnice (ne lastnikova potrditev); spremenjeno besedilo je lastnikovo
    if (staro.izPovezaveOS) oznaciPonovitevOS(root, staro.besedilo);
    return { ok: true, besedilo, zgodovina: ostane };
  });
}
