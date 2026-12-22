/**
 * Odgovor na »Kdo me je danes klical« iz istih shramb kot zaslon Klici (klici-seznam.server.ts), prebranih neposredno: pogovor ne sme doseci poti
 * klica (service.server.ts, kanal-claude.test.ts 4.4). Prijavo lastnika je pogovor ze preveril. null = vprasanje ni o klicih.
 */
import { zavrnjeniKlici } from "./filter-klicev.server.ts";
import { preberi as preberiImenik } from "./imenik.server.ts";
import { razberiVprasanjeOKlicih, sestaviOdgovorOKlicih } from "./klici-odgovor.ts";
import { kliciTelefona } from "./sinhron-telefon.server.ts";
import { readJsonFile } from "./store.server.ts";
import type { CallSession } from "./types.ts";

export async function odgovorOKlicih(root: string, vprasanje: string, zdaj: Date, en: boolean): Promise<string | null> {
  const v = razberiVprasanjeOKlicih(vprasanje, zdaj);
  if (v === null) return null;
  try {
    const [knjiga, telefon, zavrnjeni, imenik] = await Promise.all([
      readJsonFile<Record<string, CallSession>>(root, "calls.json"), kliciTelefona(root), zavrnjeniKlici(root), preberiImenik(root).catch(() => []),
    ]);
    return sestaviOdgovorOKlicih(v, [...Object.values(knjiga ?? {}), ...telefon, ...zavrnjeni], imenik, zdaj, en);
  } catch {
    // ne null: model bi na vprasanje brez podatkov ugibal
    return en ? "I can't read the call list right now. Open the Calls page or try again in a few minutes." : "Seznama klicev zdaj ne morem prebrati. Odprite zaslon Klici ali poskusite čez nekaj minut.";
  }
}
