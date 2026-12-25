/**
 * A8 (pregled svetovalca): izid naloge je prej prišel v pogovor samo prek pomnilniškega `.then`; če je Lina vmes ugasnila, ga lastnik
 * nikoli ni videl. Zdaj se naloga ob zagonu zapiše na disk, izid se dostavi ob koncu ALI ob naslednjem branju pogovora (idempotentno).
 */
import { randomBytes } from "node:crypto";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

const DATOTEKA = "izidi-cakajoci.json";
const KONCNE = new Set(["koncano", "ustavljeno", "napaka"]);
const NAJVEC = 50;

/** mapa: zapis datotek iz pogovora (id p-…). Stanja za nadaljevanje nima, zato oznaka, ki prezivi zagon, pomeni prekinjeno delo. */
type Vnos = { naloga: string; en: boolean; cas: string; mapa?: string };
type Stanje = { faza: string; odgovor?: string | null; dogodki: ReadonlyArray<{ vrsta: string; besedilo?: string }> };

async function beri(root: string): Promise<Vnos[]> {
  const x = await readJsonFile<unknown>(resolveDataDir(root), DATOTEKA).catch(() => null);
  return Array.isArray(x) ? (x as Vnos[]).filter((v) => v && typeof v.naloga === "string" && /^(?:o|p)-[0-9a-f]{16}$/.test(v.naloga)) : [];
}

let vrsta: Promise<unknown> = Promise.resolve();
function vVrsti<T>(f: () => Promise<T>): Promise<T> {
  const n = vrsta.then(f, f);
  vrsta = n.catch(() => undefined);
  return n;
}

export function zabeleziCakajoci(root: string, naloga: string, en: boolean, mapa?: string): Promise<void> {
  return vVrsti(async () => {
    const d = resolveDataDir(root);
    const vsi = (await beri(d)).filter((v) => v.naloga !== naloga);
    vsi.push({ naloga, en, cas: new Date().toISOString(), ...(mapa ? { mapa } : {}) });
    await writeJson(d, DATOTEKA, vsi.slice(-NAJVEC));
  });
}

/**
 * Dostavi izide zaključenih nalog v pogovor in jih odstrani z diska. `preberi` vrne stanje naloge (null = naloge ni več: vnos se pobriše),
 * `objavi` zapiše sporočilo v pogovor, `sporocilo` ga sestavi (sporociloIzida). Nedokončane naloge ostanejo.
 */
export function dostaviZakljuceneIzide(
  root: string,
  preberi: (id: string) => Promise<Stanje | null>,
  objavi: (besedilo: string, naloga: string) => Promise<void>,
  sporocilo: (st: Stanje, en: boolean) => string,
): Promise<number> {
  return vVrsti(async () => {
    const d = resolveDataDir(root);
    const vsi = await beri(d);
    const ostanejo: Vnos[] = [];
    let dostavljenih = 0;
    for (const v of vsi) {
      if (v.mapa) {
        ostanejo.push(v);
        continue;
      }
      const st = await preberi(v.naloga).catch(() => null);
      if (st === null) continue;
      if (!KONCNE.has(st.faza)) {
        ostanejo.push(v);
        continue;
      }
      await objavi(sporocilo(st, v.en), v.naloga);
      dostavljenih++;
    }
    if (vsi.length !== ostanejo.length || dostavljenih) await writeJson(d, DATOTEKA, ostanejo);
    return dostavljenih;
  });
}

/** Zapisi datotek, ki tecejo v tem procesu (zagon jih ne razglasi za prekinjene). */
const ziva = new Set<string>();

/** Oznaka odprtega dela na disku; vrnjena funkcija jo zapre (vsak konec: uspeh, napaka, ustavitev). */
export async function odpriDelo(root: string, mapa: string, en: boolean): Promise<() => Promise<void>> {
  const naloga = `p-${randomBytes(8).toString("hex")}`;
  ziva.add(naloga);
  await zabeleziCakajoci(root, naloga, en, mapa);
  return () => vVrsti(() => zapri(resolveDataDir(root), naloga)).finally(() => ziva.delete(naloga));
}
const zapri = async (d: string, naloga: string) => writeJson(d, DATOTEKA, (await beri(d)).filter((v) => v.naloga !== naloga));

/** Ob zagonu Line: za vsako delo, ki ga je konec prejsnjega procesa prekinil, eno sporocilo v pogovor. Dela ne ponovi. */
export function javiPrekinjeno(root: string, objavi: (besedilo: string) => Promise<void>): Promise<number> {
  return vVrsti(async () => {
    const d = resolveDataDir(root);
    const prekinjena = (await beri(d)).filter((v) => v.mapa && !ziva.has(v.naloga));
    for (const v of prekinjena) {
      await objavi(v.en
        ? `The work in the folder ${v.mapa} was interrupted because Lina closed in the meantime, and it is not finished. The folder may contain some of the files. I will not repeat it on my own; if you still need it, send the task again.`
        : `Delo v mapi ${v.mapa} je bilo prekinjeno, ker se je Lina vmes zaprla, in ni končano. V mapi je lahko del datotek. Sama ga ne ponovim; če ga še potrebuješ, nalogo pošlji znova.`);
      await zapri(d, v.naloga);
    }
    return prekinjena.length;
  });
}
