/**
 * NALOGA-76: stikalo »Ustavi vse« (lastnik: »en gumb, ki takoj ustavi vse agente, Kernel, Groka v ozadju, naloge; deluje tudi, ko model ne
 * odgovarja«). Brez modela, brez omrezja, brez zaveze (stikalo ne sme biti odvisno od modula, ki ga ustavlja). Vsak del posebej: napaka
 * enega ne ustavi ostalih. Trajnost: stanje »ustavljeno« v avtonomija.json (vrata-dejanj.server.ts ga bere pred vsakim dejanjem), zato po
 * ustavitvi nobena pot ne zacne novega dejanja, dokler lastnik ne izbere »Nadaljuj« (samo seja lastnika).
 */
import { ponastaviStanje, preberiStanje, spremeniStanje, zapisiDnevnik } from "./avtonomija-stanje.server.ts";

export type IzidUstavitve = { agenti: number; grok: number; kernel: number; naloge: number; napake: string[] };

/** Ustavi vse tekoce: agente (Lina jih je zagnala), Groka v ozadju, Kernel, naloge orkestratorja in naloge agentov. */
export async function ustaviVsePoteke(root: string): Promise<IzidUstavitve> {
  const izid: IzidUstavitve = { agenti: 0, grok: 0, kernel: 0, naloge: 0, napake: [] };
  const del = async (ime: string, f: () => Promise<number> | number) => {
    try {
      return await f();
    } catch {
      izid.napake.push(ime);
      return 0;
    }
  };
  izid.agenti = await del("agenti", async () => {
    const { ustaviVseVLini } = await import("./vprasanja-agentov.server.ts");
    ustaviVseVLini();
    return 1;
  });
  izid.grok = await del("grok", async () => (await import("./grok-ozadje.server.ts")).ustaviVseGroke());
  izid.kernel = await del("kernel", async () => (await import("./lina-kernel.server.ts")).ustaviVseKernele());
  izid.naloge = await del("orkestrator", async () => (await import("./orkestrator.server.ts")).ustaviVseNaloge(root));
  izid.naloge += await del("naloge-agentov", async () => (await import("./claude-naloge.server.ts")).prekliciVseNaloge(root));
  return izid;
}

/**
 * »Ustavi vse« z naprave ozjega kroga (podpis naprave preveri asistent-streznik.server.ts): isto kot gumb na racunalniku - stanje
 * ustavljeno in ustavitev tekocih. Nadaljuj z naprave NI mogoc (samo lastnik na racunalniku). Pokvarjena datoteka: zapise ustavljeno.
 */
export async function ustaviVseZNaprave(root: string, naprava: string, zdaj: Date = new Date()): Promise<IzidUstavitve> {
  // tekoce najprej (ne cakajo na disk); trajno stanje mora uspeti, sicer napaka (500), da naprava ne pokaze »ustavljeno« brez trajnosti
  const izid = await ustaviVsePoteke(root);
  try {
    await spremeniStanje(root, (s) => {
      s.ustavljeno = true;
      s.ustavljenoOd = zdaj.toISOString();
      s.cakajoca = [];
    });
  } catch (e) {
    // samo pokvarjena datoteka se ponastavi v ustavljeno (kot gumb na racunalniku); zdrava datoteka z drugo napako (zaklep, disk) se ne
    // prepise s privzetim (izguba pravil) - napaka gre napravi (500), ustavitev tekocih je ze opravljena
    if (!(await preberiStanje(root)).pokvarjeno) throw e;
    await ponastaviStanje(root, zdaj);
  }
  await zapisiDnevnik(root, { opravilo: "sistem", izid: "nastavitev", razlog: "ustavi-vse" }, zdaj).catch(() => undefined);
  const { zapisiRevizijo } = await import("./revizija.server.ts");
  await zapisiRevizijo(root, { vrsta: "zaveza", opis: "ustavi-vse z naprave ozjega kroga", podatki: { naprava: naprava.slice(0, 64) } }).catch(() => undefined);
  return izid;
}
