/**
 * Predlogi n8n na racunalniku sproti (lastnik 27. 12. 2026): cakajoci predlog gre tudi v shrambo vprasanj. Izvedba ostane pri n8n.
 * Telefon ze odloca po podpisani poti n8n, zato ga shramba na telefonu ne pokaze drugic. Lastnik na racunalniku sme dovoliti z geslom.
 */
import { odpriTekVLini, stanjeVprasanjZaRoot, zapriOdgovorjenoDrugje, zastaviVprasanjeVLini } from "./vprasanja-agentov.server.ts";
import { ROK_VPRASANJA_MS, VnosZaslona } from "./vprasanja-agentov.ts";
import { resolveDataDir } from "./store.server.ts";

const TEK = "n8n";
const odprta = new Map<string, { id: string; root: string; zgostitev: string; odvisnosti: unknown }>();

export function premostiPredlogN8n(root0: string, p: { id: string; zgostitev: string; povzetek: string }, odvisnosti: unknown = {}): void {
  const root = resolveDataDir(root0);
  if (odprta.has(p.id)) return;
  odpriTekVLini(root, TEK, "", true);
  const { id, odgovor } = zastaviVprasanjeVLini(root, TEK, "n8n", new VnosZaslona({ besedilo: p.povzetek, zeton: p.zgostitev, tvegano: true, samoZavrni: false }), ROK_VPRASANJA_MS, "n8n");
  if (!stanjeVprasanjZaRoot(root).vprasanja.some((v) => v.id === id && v.stanje === "caka")) return;
  odprta.set(p.id, { id, root, zgostitev: p.zgostitev, odvisnosti });
  void odgovor.then(async (r) => {
    const moje = odprta.get(p.id);
    if (!moje || moje.id !== id) return;
    odprta.delete(p.id);
    const n8n = await import("./n8n.server.ts");
    const odv = (moje.odvisnosti ?? {}) as Parameters<typeof n8n.potrdiPredlogN8n>[3];
    if (r.dovoli && r.kdo === "lastnik") await n8n.potrdiPredlogN8n(root, p.id, moje.zgostitev, odv).catch(() => undefined);
    else if (!r.dovoli) await n8n.odkloniPredlogN8n(root, p.id, odv).catch(() => undefined);
  });
}

export function zapriPremoscenPredlogN8n(predlogId: string, dovoli: boolean, kdo: string): void {
  const moje = odprta.get(predlogId);
  if (!moje) return;
  odprta.delete(predlogId);
  zapriOdgovorjenoDrugje(moje.root, moje.id, dovoli ? "dovoli" : "zavrni", kdo);
}
