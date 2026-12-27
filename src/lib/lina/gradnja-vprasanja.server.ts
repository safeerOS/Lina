/**
 * Predlogi gradenj na racunalniku sproti (lastnik 27. 12. 2026): cakajoci predlog gre tudi v shrambo vprasanj. Izvedba ostane pri gradnjah.
 * Telefon ze odloca po svoji podpisani poti gradenj, zato ga shramba na telefonu ne pokaze drugic. Lastnik na racunalniku sme dovoliti z geslom.
 */
import { odpriTekVLini, stanjeVprasanjZaRoot, zapriOdgovorjenoDrugje, zastaviVprasanjeVLini } from "./vprasanja-agentov.server.ts";
import { ROK_VPRASANJA_MS, VnosZaslona } from "./vprasanja-agentov.ts";
import { resolveDataDir } from "./store.server.ts";

const TEK = "gradnja";
type Izvedba = {
  potrdi: (dir: string, id: string, zgostitev: string, odvisnosti: unknown) => Promise<void>;
  odkloni: (dir: string, id: string) => Promise<void>;
};
const odprta = new Map<string, { id: string; root: string; zgostitev: string; odvisnosti: unknown; izvedba: Izvedba }>();

export function premostiGradnjo(root0: string, g: { id: string; zgostitev: string; tok: string; veja: string; commit: string | null }, odvisnosti: unknown, izvedba: Izvedba): void {
  const root = resolveDataDir(root0);
  if (odprta.has(g.id)) return;
  odpriTekVLini(root, TEK, "", true);
  const predogled = `Gradnja ${g.tok}, veja ${g.veja}${g.commit ? `, commit ${g.commit.slice(0, 12)}` : ""}.`;
  const { id, odgovor } = zastaviVprasanjeVLini(root, TEK, "gradnja", new VnosZaslona({ besedilo: predogled, zeton: g.zgostitev, tvegano: true, samoZavrni: false }), ROK_VPRASANJA_MS, "gradnja");
  if (!stanjeVprasanjZaRoot(root).vprasanja.some((v) => v.id === id && v.stanje === "caka")) return;
  odprta.set(g.id, { id, root, zgostitev: g.zgostitev, odvisnosti, izvedba });
  void odgovor.then(async (r) => {
    const moje = odprta.get(g.id);
    if (!moje || moje.id !== id) return;
    odprta.delete(g.id);
    if (r.dovoli && r.kdo === "lastnik") await moje.izvedba.potrdi(root, g.id, moje.zgostitev, moje.odvisnosti).catch(() => undefined);
    else if (!r.dovoli) await moje.izvedba.odkloni(root, g.id).catch(() => undefined);
  });
}

export function zapriPremoscenoGradnjo(gradnjaId: string, dovoli: boolean, kdo: string): void {
  const moje = odprta.get(gradnjaId);
  if (!moje) return;
  odprta.delete(gradnjaId);
  zapriOdgovorjenoDrugje(moje.root, moje.id, dovoli ? "dovoli" : "zavrni", kdo);
}
