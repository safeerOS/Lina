/**
 * NALOGA-76: stikalo »Ustavi vse« (lastnik: »en gumb, ki takoj ustavi vse agente, Kernel, Groka v ozadju, naloge; deluje tudi, ko model ne
 * odgovarja«). Brez modela, brez omrezja, brez zaveze (stikalo ne sme biti odvisno od modula, ki ga ustavlja). Vsak del posebej: napaka
 * enega ne ustavi ostalih. Trajnost: stanje »ustavljeno« v avtonomija.json (vrata-dejanj.server.ts ga bere pred vsakim dejanjem), zato po
 * ustavitvi nobena pot ne zacne novega dejanja, dokler lastnik ne izbere »Nadaljuj« (samo seja lastnika).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { DATOTEKA_STANJA, ponastaviStanje, preberiStanje, spremeniStanje, zapisiDnevnik } from "./avtonomija-stanje.server.ts";

export type IzidUstavitve = { agenti: number; grok: number; kernel: number; naloge: number; napake: string[] };

/** Rok za preklic nalog (cakanje v vrsti naloge): po roku gre stikalo naprej, napaka je v izidu. */
const ROK_PREKLICA_MS = 5000;

/**
 * Ustavi vse tekoce: najprej procese (agenti, ki jih je zagnala Lina, Grok v ozadju, Kernel - takoj, brez cakanja na model), nato
 * preklice naloge orkestratorja in naloge agentov (vsak del z rokom), nato procese se enkrat (zagon, ki je bil ze cez vrata).
 * `orkestrator`: dodaten primerek (preizkusi); privzeto primerek Line za to mapo podatkov.
 */
export async function ustaviVsePoteke(
  root: string, m: { orkestrator?: import("./orkestrator.server.ts").Orkestrator; rokMs?: number } = {},
): Promise<IzidUstavitve> {
  const izid: IzidUstavitve = { agenti: 0, grok: 0, kernel: 0, naloge: 0, napake: [] };
  const rok = m.rokMs ?? ROK_PREKLICA_MS;
  const del = async (ime: string, f: () => Promise<number> | number) => {
    let casovnik: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        Promise.resolve().then(f),
        new Promise<number>((_, z) => {
          casovnik = setTimeout(() => z(new Error("rok")), rok);
          casovnik.unref?.();
        }),
      ]);
    } catch {
      izid.napake.push(ime);
      return 0;
    } finally {
      clearTimeout(casovnik);
    }
  };
  const procesi = async () => {
    izid.agenti += await del("agenti", async () => {
      const { ustaviVseVLini } = await import("./vprasanja-agentov.server.ts");
      ustaviVseVLini();
      return 1;
    });
    izid.grok += await del("grok", async () => (await import("./grok-ozadje.server.ts")).ustaviVseGroke());
    izid.kernel += await del("kernel", async () => (await import("./lina-kernel.server.ts")).ustaviVseKernele());
  };
  await procesi();
  izid.naloge += await del("orkestrator", async () => (await import("./orkestrator.server.ts")).ustaviVseNaloge(root, m.orkestrator));
  izid.naloge += await del("naloge-agentov", async () => (await import("./claude-naloge.server.ts")).prekliciVseNaloge(root));
  await procesi();
  return izid;
}

/**
 * »Ustavi vse« z naprave ozjega kroga (podpis naprave preveri asistent-streznik.server.ts): isto kot gumb na racunalniku. Najprej trajno
 * stanje (vrata od tega trenutka zavrnejo vsako novo dejanje), nato ustavitev tekocih - tudi ce zapis stanja ne uspe; takrat napaka gre
 * napravi (500). Nadaljuj z naprave NI mogoc (samo lastnik na racunalniku).
 */
export async function ustaviVseZNaprave(root: string, naprava: string, zdaj: Date = new Date()): Promise<IzidUstavitve> {
  let napakaZapisa: unknown = null;
  try {
    await spremeniStanje(root, (s) => {
      s.ustavljeno = true;
      s.ustavljenoOd = zdaj.toISOString();
      s.cakajoca = [];
    });
  } catch (e) {
    // ponastavitev samo, ce so PREBRANI bajti neveljavni (ne ob napaki branja: EACCES, EIO bi sicer prepisal zdravo datoteko s pravili)
    const surovo = await readFile(path.join(root, DATOTEKA_STANJA), "utf8").catch(() => null);
    if (surovo !== null && (await preberiStanje(root)).pokvarjeno) await ponastaviStanje(root, zdaj).catch((e2) => (napakaZapisa = e2));
    else napakaZapisa = e;
  }
  const izid = await ustaviVsePoteke(root);
  await zapisiDnevnik(root, { opravilo: "sistem", izid: "nastavitev", razlog: "ustavi-vse" }, zdaj).catch(() => undefined);
  const { zapisiRevizijo } = await import("./revizija.server.ts");
  await zapisiRevizijo(root, { vrsta: "zaveza", opis: "ustavi-vse z naprave ozjega kroga", podatki: { naprava: naprava.slice(0, 64) } }).catch(() => undefined);
  if (napakaZapisa) throw napakaZapisa;
  return izid;
}
