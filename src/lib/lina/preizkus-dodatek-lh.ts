/**
 * Samo za preizkuse: pravi dodatek lina-ucenje-lh (lasten repozitorij) iz sosednje mape ali LINA_PREIZKUS_DODATEK_LH (mapa programa).
 * Kopija v zacasni mapi dobi nacine namescenega paketa, da gre skozi isto preverbo mape. Kjer dodatka ni (CI Line), se preizkusi z
 * njim vidno preskocijo; protokol tam varuje ucenje-lh-dodatek.test.ts z laznim dodatkom.
 */
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { jeLinux } from "./platforma.server.ts";
import { dodatekLH } from "./ucenje-lh-dodatek.server.ts";
import { nastaviNalagalnikZaPreizkus } from "./ucenje-lh-vrata.server.ts";

const TU = import.meta.dirname;
const IZVOR = process.env.LINA_PREIZKUS_DODATEK_LH ?? path.resolve(TU, "../../../../lina-ucenje-lh/program");

/** Vrednost za `skip`: razlog, ce pravega dodatka ni. */
export const BREZ_DODATKA_LH: string | false = jeLinux() && existsSync(path.join(IZVOR, "dodatek.mjs")) ? false : "pravega dodatka lina-ucenje-lh ni ob Lini";

let kopija: string | null = null;

/** Vrata odslej pozenejo pravi dodatek (do nastaviNalagalnikZaPreizkus(null)). */
export function uporabiPraviDodatekLH(): void {
  if (!kopija) {
    const nova = mkdtempSync(path.join(tmpdir(), "lina-pravi-lh-"));
    process.on("exit", () => rmSync(nova, { recursive: true, force: true }));
    for (const f of readdirSync(IZVOR)) {
      copyFileSync(path.join(IZVOR, f), path.join(nova, f));
      chmodSync(path.join(nova, f), 0o644);
    }
    kopija = nova;
  }
  const mapa = kopija;
  nastaviNalagalnikZaPreizkus(async () => ({ ucenjeLH: dodatekLH({ mapa, lastnik: process.getuid!(), odMape: mapa }) }));
}
