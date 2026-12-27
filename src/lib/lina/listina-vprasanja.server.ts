/**
 * Listina projekta na obeh napravah (lastnik 27. 12. 2026): ponudba gre tudi v shrambo vprasanj. Izvedba ostane pri projektu.
 * Telefon sme zavrniti, ne sme dovoliti (vrsta listina). Lastnik na racunalniku sme dovoliti z geslom. Pogovor in kartica ostaneta.
 */
import { unlink } from "node:fs/promises";
import path from "node:path";
import { odpriTekVLini, stanjeVprasanjZaRoot, zapriOdgovorjenoDrugje, zastaviVprasanjeVLini } from "./vprasanja-agentov.server.ts";
import { ROK_VPRASANJA_MS, VnosZaslona } from "./vprasanja-agentov.ts";
import { resolveDataDir } from "./store.server.ts";

const TEK_LISTINE = "listina";
const CAKAJOCA = "cakajoca-listina.json";
const odprta = new Map<string, { id: string; projekt: string; zgostitev: string }>();

async function pozabiZapis(root: string): Promise<void> {
  await unlink(path.join(resolveDataDir(root), CAKAJOCA)).catch(() => undefined);
}

async function izvediListino(root: string, projekt: string, zgostitev: string, dovoli: boolean): Promise<void> {
  const pr = await import("./projekt.server.ts");
  await pr.vVrstiProjekta(projekt, async () => {
    if (!dovoli) {
      await pr.zavrniListino(root, projekt);
      return;
    }
    if (await (await import("./vrata-dejanj.server.ts")).ustavljenoVse(root)) throw new Error("izklopljeno");
    await pr.potrdiListino(root, projekt, zgostitev);
    await pr.zazeniProjekt(root, projekt, { vPogovor: true, odobrenNacrt: true });
  });
}

export async function premostiListino(root0: string, z: { projekt: string; zgostitev: string }): Promise<void> {
  const root = resolveDataDir(root0);
  const prej = odprta.get(root);
  if (prej) {
    odprta.delete(root);
    zapriOdgovorjenoDrugje(root, prej.id, "zavrni", "listina");
  }
  let besedilo = `Listina projekta ${z.projekt}`;
  try {
    const p = await (await import("./projekt.server.ts")).preberiProjekt(root, z.projekt);
    if (p?.listina) besedilo = `${p.ciljLastnika}\n${p.listina.povzetek}\nNe bom: ${p.listina.neBom.join("; ") || "-"}\nVprašala bom za: ${p.listina.vprasalBomZa.join("; ") || "-"}`;
  } catch {
    /* predogled ostane kratek */
  }
  odpriTekVLini(root, TEK_LISTINE, "", true);
  const { id, odgovor } = zastaviVprasanjeVLini(root, TEK_LISTINE, "listina", new VnosZaslona({ besedilo, zeton: z.zgostitev, tvegano: true, samoZavrni: false }), ROK_VPRASANJA_MS, "listina");
  if (!stanjeVprasanjZaRoot(root).vprasanja.some((v) => v.id === id && v.stanje === "caka")) return;
  odprta.set(root, { id, projekt: z.projekt, zgostitev: z.zgostitev });
  void odgovor.then(async (r) => {
    const moje = odprta.get(root);
    if (!moje || moje.id !== id) return;
    odprta.delete(root);
    if (r.dovoli && r.kdo !== "lastnik") return;
    await pozabiZapis(root);
    if (r.kdo === "lastnik" || r.kdo.startsWith("naprava:")) await izvediListino(root, moje.projekt, moje.zgostitev, r.dovoli).catch(() => undefined);
    else if (!r.dovoli) await izvediListino(root, moje.projekt, moje.zgostitev, false).catch(() => undefined);
  });
}

/** Pogovor ali kartica sta ze odlocila: shramba zapise izid, most projekta ne klice znova. */
export function zapriPremoscenoListino(root0: string, dovoli: boolean, kdo: string): void {
  const root = resolveDataDir(root0);
  const moje = odprta.get(root);
  if (!moje) return;
  odprta.delete(root);
  zapriOdgovorjenoDrugje(root, moje.id, dovoli ? "dovoli" : "zavrni", kdo);
}
