/**
 * Faza 3, proaktivnost (9. 12. 2026): naloga, ki caka lastnikovo odobritev ali odgovor vec kot 15 minut, sproži en opomnik v pogovoru
 * (ne tiho cakanje). Cista logika: kdaj in kaj; pošiljanje je v orkestrator.server.ts. Komentarji so brez sumnikov.
 */
export const OPOMNIK_PO_MS = 15 * 60_000;
const CAKA = new Set(["caka-potrditev", "caka-lastnika"]);

export type NalogaZaOpomnik = { id: string; faza: string; cilj: string; posodobljeno: string; cakanje?: { klicId?: string; vprasanje?: string } | null };
export type Opomnik = { kljuc: string; besedilo: string };

/** Kljuc je naloga + klic, na katerega caka: nova odobritev iste naloge dobi nov opomnik, ista ne drugega. */
export function opomnikiZaCakajoce(naloge: readonly NalogaZaOpomnik[], zdaj: number, ze: ReadonlySet<string>, jezik: "sl" | "en" = "sl", poMs = OPOMNIK_PO_MS): Opomnik[] {
  const izhod: Opomnik[] = [];
  for (const n of naloge) {
    if (!CAKA.has(n.faza)) continue;
    const od = Date.parse(n.posodobljeno);
    if (!Number.isFinite(od) || zdaj - od < poMs) continue;
    const kljuc = `${n.id}:${n.cakanje?.klicId ?? n.faza}`;
    if (ze.has(kljuc)) continue;
    const minut = Math.floor((zdaj - od) / 60_000);
    const cilj = n.cilj.replace(/\s+/g, " ").trim().slice(0, 80);
    const vprasanje = n.cakanje?.vprasanje ? ` ${n.cakanje.vprasanje.replace(/\s+/g, " ").trim().slice(0, 160)}` : "";
    izhod.push({
      kljuc,
      besedilo: jezik === "en"
        ? `A task has been waiting for your answer for ${minut} minutes: "${cilj}".${vprasanje} Open Computer to approve or cancel.`
        : `Naloga že ${minut} minut čaka tvojo odobritev ali odgovor: »${cilj}«.${vprasanje} V zavihku Računalnik jo odobri ali prekliči.`,
    });
  }
  return izhod;
}
