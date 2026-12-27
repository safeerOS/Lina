/**
 * Lastnik 9. 12. 2026: nalogo, dano v pogovoru, potrdi v ISTEM pogovoru (»da« / »ne«), ne samo z gumbom v zavihku Računalnik.
 * Vezava je zapis programa (projekt, zgostitev listine, čas Linine ponudbe), nikoli besedilo modela: »da« velja samo kot odgovor na
 * zadnje Linino sporočilo, ki je ta ponudba, in samo v roku. Vmes drugo sporočilo (drug predlog) = ni ugibanja, zapis se zavrže.
 */
import { unlink } from "node:fs/promises";
import path from "node:path";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

export const CAKAJOCA_LISTINA = "cakajoca-listina.json";
export const ROK_LISTINE_V_POGOVORU_MS = 30 * 60_000;
const ID_PROJEKTA = /^p-[0-9a-f]{16}$/;

export type CakajocaListina = { projekt: string; zgostitev: string; linaCas: string };

export async function zapomniListino(root: string, z: CakajocaListina): Promise<void> {
  await writeJson(root, CAKAJOCA_LISTINA, z);
  await (await import("./listina-vprasanja.server.ts")).premostiListino(root, z).catch(() => undefined);
}

async function pozabi(root: string): Promise<void> {
  await unlink(path.join(resolveDataDir(root), CAKAJOCA_LISTINA)).catch(() => undefined);
}

function veljaven(x: unknown): x is CakajocaListina {
  const z = x as Partial<CakajocaListina> | null;
  return !!z && typeof z.projekt === "string" && ID_PROJEKTA.test(z.projekt) && typeof z.zgostitev === "string" && z.zgostitev.length > 0
    && typeof z.linaCas === "string" && Number.isFinite(Date.parse(z.linaCas));
}

/**
 * `odlocitev`: lastnikov kratek odgovor (»da« / »ne«) ali null. `zadnjiLininCas`: čas zadnjega Lininega sporočila v pogovoru.
 * `izvedi`: ukaz orkestratorja (projekt-potrdi / projekt-zavrni), ista vrata kot gumb na kartici. null = to ni odgovor na listino.
 */
export async function obdelajListinoVPogovoru(
  root: string,
  odlocitev: "da" | "ne" | null,
  zadnjiLininCas: string | undefined,
  izvedi: (ukaz: Record<string, unknown>) => Promise<unknown>,
  o: { en?: boolean; zdaj?: number } = {},
): Promise<string | null> {
  const z = await readJsonFile<unknown>(root, CAKAJOCA_LISTINA).catch(() => null);
  if (z === null) return null;
  if (!veljaven(z)) { await pozabi(root); return null; }
  const zdaj = o.zdaj ?? Date.now();
  // ponudba ni več zadnje Linino sporočilo ali je prestara: »da« ne velja zanjo (gumb na kartici ostane)
  if (z.linaCas !== zadnjiLininCas || zdaj - Date.parse(z.linaCas) > ROK_LISTINE_V_POGOVORU_MS) { await pozabi(root); return null; }
  if (odlocitev === null) return null;
  await pozabi(root);
  const en = o.en === true;
  const zapri = async (dovoli: boolean) => (await import("./listina-vprasanja.server.ts")).zapriPremoscenoListino(root, dovoli, "pogovor");
  try {
    if (odlocitev === "da") {
      await izvedi({ vrsta: "projekt-potrdi", projekt: z.projekt, zgostitev: z.zgostitev });
      await zapri(true);
      return en
        ? `Charter confirmed - I am working on project ${z.projekt} now. I will only ask again before pushing, installing, deleting or using the network.`
        : `Listino sem potrdila in začela delo na projektu ${z.projekt}. Ponovno vprašam samo pred potiskom, namestitvijo, brisanjem ali uporabo omrežja.`;
    }
    await izvedi({ vrsta: "projekt-zavrni", projekt: z.projekt });
    await zapri(false);
    return en ? `Cancelled - project ${z.projekt} will not start.` : `Preklicano - projekta ${z.projekt} ne začnem.`;
  } catch (e) {
    await zapri(false);
    const koda = String(e instanceof Error ? e.message : e).slice(0, 200);
    const razlog = koda === "faza" ? (en
      ? "another task may still be working in the same folder, or the project has already moved on. When that task ends, press “Resume” on the project card under Tasks."
      : "morda v isti mapi še dela druga naloga ali pa se je stanje projekta medtem spremenilo. Ko se ta konča, pritisni »Nadaljuj« na kartici projekta v zavihku Naloge.") : koda !== "geslo" ? koda : en
      ? "no owner password is set (Settings, “Set the owner password”). You can also use the button on the card under Tasks."
      : "geslo lastnika ni nastavljeno (Nastavitve, razdelek »Nastavitev gesla lastnika«). Lahko uporabite tudi gumb na kartici v zavihku Naloge.";
    return en ? `I could not ${odlocitev === "da" ? "start" : "cancel"} the project: ${razlog}` : `Projekta nisem mogla ${odlocitev === "da" ? "začeti" : "preklicati"}: ${razlog}`;
  }
}
