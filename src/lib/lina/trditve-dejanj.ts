/**
 * Naloga 69 (N54-3): Lina nikoli ne trdi dejanja, ki ga ni izvedla. V pogovoru model nima orodij: zapis v koledar, posiljanje in
 * opomnike izvede samo koda (koledarska namera, oznake s potrditvijo), ki svoje potrditve doda sama. Zato je trditev o opravljenem
 * dejanju ali obljuba opomnika v BESEDILU MODELA vedno neizvedena - koda jo oznaci (ne model).
 * shortcut: vzorci za pogoste oblike (SL in EN, prva oseba, preteklik in obljuba opomnika); nova oblika ostane neoznacena - ob novi
 * najdbi dopolni vzorce, za vse jezike bi bil potreben klasifikator.
 */
import { fold } from "./guards.ts";

const TRDITVE = [
  // SL: preteklik prve osebe zenskega spola z dejanjem (zapisala, dodala, nastavila, poslala, shranila, zabelezila, vpisala, ustvarila)
  /\b(sem\s+(ze\s+)?(ga|jo|ju|jih|to|vam|ti)?\s*(zapisala|dodala|nastavila|poslala|shranila|zabelezila|vpisala|ustvarila|razporedila))\b/,
  /\b(zapisala|dodala|nastavila|poslala|shranila|zabelezila|vpisala|ustvarila|razporedila)\s+sem\b/,
  /^\s*(zabelezeno|zapisano|dodano|poslano|shranjeno)\b/,
  /\b(opomnila|obvestila)\s+(vas|te)\s+bom\b|\b(vas|te)\s+bom\s+(\S+\s+){0,6}?(opomnila|obvestila)\b|\bte\s+opomnim\b/,
  // EN
  /\bi(?:'ve|\s+have)\s+(?:\w+\s+)?(noted|added|set|scheduled|sent|saved|created|booked|put)\b/,
  /\b(noted (it |that )?down|added (it )?to your calendar|reminder (is|has been) set|you will (receive|get) a reminder|i'?ll remind you)\b/,
];

/** Ali besedilo modela trdi opravljeno dejanje ali obljublja opomnik. */
export function trdiDejanje(besedilo: string): boolean {
  const f = fold(besedilo.replace(/[’]/g, "'"));
  return TRDITVE.some((v) => v.test(f));
}

/** Oznaka, ki jo koda doda odgovoru s trditvijo neizvedenega dejanja. */
export function opombaNeizvedenega(jezik: string): string {
  return jezik === "en"
    ? "(Lina's note: I did NOT do this - nothing was saved, added to the calendar or sent in this conversation. For a reminder, say for example: \"Remind me tomorrow at 9:00 to call the supplier\".)"
    : "(Opomba Line: tega NISEM izvedla - v tem pogovoru ni bilo nič zapisano, dodano v koledar ali poslano. Za opomnik recite na primer: »Opomni me jutri ob 9.00, da pokličem dobavitelja«.)";
}
