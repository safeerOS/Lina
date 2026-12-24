import { appendFile, readFile, statfs } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { zakrijSkrivnosti } from "./cilj-naloge.ts";
import { dejanjaNaloge } from "./dnevnik-dejanj.ts";
import { preveriKopije } from "./kopije-prepisov.server.ts";
import { OZNAKA_NEPREVERJENO } from "./orkestrator.ts";
import { nalogaNarejena } from "./seje.ts";
import { resolveDataDir } from "./store.server.ts";

/**
 * Dnevnik dela (Linin predlog 1, lastnik 11. 12. 2026): ob koncu vsake naloge koda (ne model) zapiše cilj, izid, spremembe in kaj
 * je ostalo. V mapi podatkov Line, ne v ~/Lina-naloge (tja pišejo naloge). Zapis ostane tudi po izbrisu naloge.
 */
const DATOTEKA = "dnevnik-dela.jsonl";
export type ZapisDela = { cas: string; id: string; cilj: string; faza: string; razlog: string | null; spremembe: string[]; porocilo: string | null; nepreverjene?: number };

const skrajsaj = (b: string, n: number) => zakrijSkrivnosti(b).replace(/\s+/g, " ").trim().slice(0, n);

export async function zabeleziDelo(
  dir: string,
  s: Parameters<typeof dejanjaNaloge>[0] & { id: string; cilj: string; faza: string; razlog?: string | null; odgovor?: string | null; okuzeno?: unknown },
  razred: Parameters<typeof dejanjaNaloge>[1],
): Promise<void> {
  const spremembe = dejanjaNaloge(s, razred, zakrijSkrivnosti)
    .filter((d) => d.skupina !== "dostop" && d.stanje === "izvedeno")
    .map((d) => `${d.orodje}${d.cilj ? ` ${d.cilj}` : ""}`);
  const zapis: ZapisDela = {
    cas: new Date().toISOString(),
    id: s.id,
    cilj: skrajsaj(s.cilj.split("\n\n[Pripravljena delovna mapa:")[0]!.replace(/^PROJEKT p-[a-f0-9]+: /, ""), 200),
    faza: s.faza,
    razlog: s.razlog ?? null,
    spremembe: spremembe.slice(0, 20),
    // štejemo v celem odgovoru, pred skrajšanjem
    nepreverjene: (s.odgovor ?? "").split(OZNAKA_NEPREVERJENO).length - 1,
    // po branju nezaupane vsebine besedila modela ne prepisujemo
    porocilo: s.okuzeno || !s.odgovor ? null : skrajsaj(s.odgovor, 500),
  };
  await appendFile(path.join(resolveDataDir(dir), DATOTEKA), `${JSON.stringify(zapis)}\n`, { mode: 0o600 });
}

/** Zadnji zapisi (najnovejši prvi) in števec zadnjih sedmih dni; samo lastnik. */
export async function dnevnikDela(token: string | null, dir?: string, zdaj = Date.now()) {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const vsi = (await readFile(path.join(root, DATOTEKA), "utf8").catch(() => "")).split("\n").flatMap((v) => {
    try {
      return v ? [JSON.parse(v) as ZapisDela] : [];
    } catch {
      return [];
    }
  });
  // ista naloga se lahko konča večkrat (nadaljevanje): velja zadnji zapis
  const poId = new Map<string, ZapisDela>();
  for (const z of vsi) {
    poId.delete(z.id);
    poId.set(z.id, z);
  }
  const zadnji = [...poId.values()];
  const teden = zadnji.filter((z) => zdaj - Date.parse(z.cas) < 7 * 86_400_000);
  const disk = await statfs(root).catch(() => null);
  const gb = (b: number) => Math.round(b / 1e9);
  return {
    zapisi: zadnji.slice(-30).reverse(),
    teden: { vse: teden.length, uspele: teden.filter(nalogaNarejena).length },
    racunalnik: {
      diskProsto: disk ? gb(disk.bavail * disk.bsize) : null,
      pomnilnikProsto: gb(os.freemem()),
      obremenitev: Math.round((os.loadavg()[0]! / Math.max(1, os.cpus().length)) * 100),
    },
    kopije: await preveriKopije(root).catch(() => ({ vse: 0, pokvarjene: ["kopije-prepisov.json"] })),
  };
}
