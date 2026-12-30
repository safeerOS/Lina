/**
 * Zahteva za odobritev kanala Claude na racunalniku (lastnik 30. 12. 2026): odobritve brez podpisa kanal ne sprejme vec (program z
 * zetonom kanala bi si lahko dovolil sam), zato racunalnik ne ponuja gumbov, ki ne bi delovali; pove, kje se odloci. Besedilo je stalno:
 * iz zahteve gre vanj samo ze preverjeno ime orodja.
 */
import { razresiJezikUporabnika } from "./jezik.server.ts";
import { ORODJE_DODATKI } from "./kanal-claude.ts";

type Zapisovalec = (root: string, besedilo: string) => Promise<void>;
// zapisovalca prijavi pogovor ob nalaganju: ta modul je na poti asistenta, ki pogovora (in z njim GitHuba) ne sme uvazati
let zapisovalec: Zapisovalec | undefined;
const cakajoca: Array<[root: string, besedilo: string]> = [];
export function nastaviZapisovalcaOdobritev(z: Zapisovalec): void {
  zapisovalec = z;
  for (const [root, besedilo] of cakajoca.splice(0)) void z(root, besedilo).catch(() => undefined);
}

export async function sporociOdobritevKanala(root: string, orodje: string): Promise<void> {
  const en = (await razresiJezikUporabnika(root)) === "en";
  // zahtevo za dodatke odpre kanal sam: terminal Claude Code zanjo nima svojega vprasanja
  const terminal = orodje !== ORODJE_DODATKI;
  const besedilo = en
    ? `Claude Code is asking for your permission (tool ${orodje}). It can no longer be allowed or denied on this computer: decide on your phone${terminal ? " or in the Claude Code terminal" : ""}.`
    : `Claude Code čaka na tvoje dovoljenje (orodje ${orodje}). Na računalniku ga ni več mogoče dovoliti ali zavrniti: odloči na telefonu${terminal ? " ali v terminalu Claude Code" : ""}.`;
  if (zapisovalec) await zapisovalec(root, besedilo);
  else cakajoca.push([root, besedilo]);
}
