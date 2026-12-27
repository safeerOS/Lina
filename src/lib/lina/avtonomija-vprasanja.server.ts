/**
 * Avtonomija na obeh napravah (lastnik 27. 12. 2026): cakajoce dejanje gre tudi v shrambo vprasanj. Izvedba ostane pri avtonomiji.
 * Telefon sme zavrniti, ne sme dovoliti (vrsta avtonomija). Lastnik na racunalniku sme dovoliti z geslom.
 * Rok shrambe je najvec 10 minut; ob poteku se cakajoce dejanje odkloni, da kartica in vrsta ostaneta usklajeni.
 */
import { odpriTekVLini, stanjeVprasanjZaRoot, zapriOdgovorjenoDrugje, zastaviVprasanjeVLini } from "./vprasanja-agentov.server.ts";
import { ROK_VPRASANJA_MS, VnosZaslona } from "./vprasanja-agentov.ts";
import { resolveDataDir } from "./store.server.ts";

const TEK = "avtonomija";
const odprta = new Map<string, { id: string; root: string }>();

async function predogled(root: string, cid: string): Promise<string> {
  try {
    const { preberiStanje } = await import("./avtonomija-stanje.server.ts");
    const s = (await preberiStanje(root)).stanje;
    const c = s?.cakajoca.find((x) => x.id === cid);
    if (!s || !c) return `Avtonomija: ${cid}`;
    const pov = s.povezave.find((p) => p.id === c.povezavaId);
    const predloga = s.predloge.find((p) => p.id === pov?.predlogaId)?.besedilo ?? "";
    const prejemnik = s.prejemniki.find((p) => p.id === pov?.prejemnikId)?.ime ?? "";
    return `Avtonomija (${c.vrsta})${prejemnik ? ` za ${prejemnik}` : ""}${predloga ? `: ${predloga}` : ""}`;
  } catch {
    return `Avtonomija: ${cid}`;
  }
}

export async function premostiAvtonomijo(root0: string, cid: string): Promise<void> {
  const root = resolveDataDir(root0);
  if (odprta.has(cid)) return;
  odpriTekVLini(root, TEK, "", true);
  const besedilo = await predogled(root, cid);
  const { id, odgovor } = zastaviVprasanjeVLini(root, TEK, "avtonomija", new VnosZaslona({ besedilo, zeton: cid, tvegano: true, samoZavrni: false }), ROK_VPRASANJA_MS, "avtonomija");
  if (!stanjeVprasanjZaRoot(root).vprasanja.some((v) => v.id === id && v.stanje === "caka")) return;
  odprta.set(cid, { id, root });
  void odgovor.then(async (r) => {
    const moje = odprta.get(cid);
    if (!moje || moje.id !== id) return;
    odprta.delete(cid);
    const izv = await import("./avtonomija-izvedba.server.ts");
    if (r.dovoli && r.kdo === "lastnik") await izv.odobriCakajoce(root, cid).catch(() => undefined);
    else if (!r.dovoli) await izv.odkloniCakajoce(root, cid).catch(() => undefined);
  });
}

export function zapriPremoscenoAvtonomijo(cid: string, dovoli: boolean, kdo: string): void {
  const moje = odprta.get(cid);
  if (!moje) return;
  odprta.delete(cid);
  zapriOdgovorjenoDrugje(moje.root, moje.id, dovoli ? "dovoli" : "zavrni", kdo);
}

export function zapriVsePremosceneAvtonomije(root0: string, kdo: string): void {
  const root = resolveDataDir(root0);
  for (const [cid, moje] of [...odprta]) {
    if (moje.root !== root) continue;
    odprta.delete(cid);
    zapriOdgovorjenoDrugje(root, moje.id, "zavrni", kdo);
  }
}
