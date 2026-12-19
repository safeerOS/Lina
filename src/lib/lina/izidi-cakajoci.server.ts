/**
 * A8 (pregled svetovalca): izid naloge je prej prišel v pogovor samo prek pomnilniškega `.then`; če je Lina vmes ugasnila, ga lastnik
 * nikoli ni videl. Zdaj se naloga ob zagonu zapiše na disk, izid se dostavi ob koncu ALI ob naslednjem branju pogovora (idempotentno).
 */
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

const DATOTEKA = "izidi-cakajoci.json";
const KONCNE = new Set(["koncano", "ustavljeno", "napaka"]);
const NAJVEC = 50;

type Vnos = { naloga: string; en: boolean; cas: string };
type Stanje = { faza: string; odgovor?: string | null; dogodki: ReadonlyArray<{ vrsta: string; besedilo?: string }> };

async function beri(root: string): Promise<Vnos[]> {
  const x = await readJsonFile<unknown>(resolveDataDir(root), DATOTEKA).catch(() => null);
  return Array.isArray(x) ? (x as Vnos[]).filter((v) => v && typeof v.naloga === "string" && /^o-[0-9a-f]{16}$/.test(v.naloga)) : [];
}

let vrsta: Promise<unknown> = Promise.resolve();
function vVrsti<T>(f: () => Promise<T>): Promise<T> {
  const n = vrsta.then(f, f);
  vrsta = n.catch(() => undefined);
  return n;
}

export function zabeleziCakajoci(root: string, naloga: string, en: boolean): Promise<void> {
  return vVrsti(async () => {
    const d = resolveDataDir(root);
    const vsi = (await beri(d)).filter((v) => v.naloga !== naloga);
    vsi.push({ naloga, en, cas: new Date().toISOString() });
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
  objavi: (besedilo: string) => Promise<void>,
  sporocilo: (st: Stanje, en: boolean) => string,
): Promise<number> {
  return vVrsti(async () => {
    const d = resolveDataDir(root);
    const vsi = await beri(d);
    const ostanejo: Vnos[] = [];
    let dostavljenih = 0;
    for (const v of vsi) {
      const st = await preberi(v.naloga).catch(() => null);
      if (st === null) continue;
      if (!KONCNE.has(st.faza)) {
        ostanejo.push(v);
        continue;
      }
      await objavi(sporocilo(st, v.en));
      dostavljenih++;
    }
    if (vsi.length !== ostanejo.length || dostavljenih) await writeJson(d, DATOTEKA, ostanejo);
    return dostavljenih;
  });
}
