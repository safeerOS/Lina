/**
 * Naloga 69 (N54-3): Lina nikoli ne trdi dejanja, ki ga ni izvedla. V pogovoru model nima orodij: zapis v koledar, posiljanje in
 * opomnike izvede samo koda (koledarska namera, oznake s potrditvijo), ki svoje potrditve doda sama. Zato je trditev o opravljenem
 * zapisu opomnika, dogodka ali sporocila ali obljuba opomnika v BESEDILU MODELA neizvedena - koda jo oznaci (ne model).
 * shortcut: vzorci za pogoste oblike (SL in EN, prva oseba, glagol dejanja z opomnikom/dogodkom/koledarjem/sporocilom v blizini) iz
 * meritve 54; nova oblika ostane neoznacena, porocilo o dejanju, ki ga je koda izvedla v PREJSNJEM odgovoru, pa se oznaci - za vse jezike
 * in dejanja bi bil potreben klasifikator.
 */
import { fold } from "./guards.ts";

/** Glagol opravljenega dejanja (prva oseba, SL zenski spol; EN have + deleznik). */
const GLAGOL = /\b(?:(?:sem\s+(?:ze\s+)?(?:ga|jo|ju|jih|to|vam|ti)?\s*)?(?:zapisala|dodala|nastavila|poslala|shranila|zabelezila|vpisala|razporedila)(?:\s+sem)?|zabelezeno|zapisano|dodano|poslano|i(?:'ve|\s+have)\s+(?:\w+\s+)?(?:noted|added|set|scheduled|sent|saved|booked|put))\b/g;
/** Predmet dejanja, ki ga v pogovoru izvede samo koda. */
const PREDMET = /\b(opomni\w*|dogod\w*|sestan\w*|koledar\w*|sporocil\w*|e-?post\w*|mail\w*|sms|termin\w*|reminder\w*|event\w*|meeting\w*|calendar\w*|appointment\w*|message\w*|email\w*|note[ds]?\s+down|noted|it\s+down|that\s+down)\b/;
/** Obljuba opomnika ali obvestila, za katero v pogovoru ni mehanizma. */
const OBLJUBA = /\b(opomnila|obvestila)\s+(vas|te)\s+bom\b|\b(vas|te)\s+bom\s+(\S+\s+){0,6}?(opomnila|obvestila)\b|\bte\s+opomnim\b|\byou will (receive|get) a reminder\b|\bi'?ll remind you\b|\breminder (is|has been) set\b/;

/** Ali besedilo modela trdi opravljen zapis/posiljanje ali obljublja opomnik. */
export function trdiDejanje(besedilo: string): boolean {
  // slepi pregled #5: en presledek (brez kvadratnega iskanja pri dolgih vrstah presledkov), najvec 8000 znakov
  const f = fold(besedilo.slice(0, 8000).replace(/\u2019/g, "'").replace(/\s+/g, " "));
  if (OBLJUBA.test(f)) return true;
  for (const m of f.matchAll(GLAGOL)) {
    const i = m.index ?? 0;
    if (PREDMET.test(f.slice(Math.max(0, i - 50), i + m[0].length + 60))) return true;
  }
  return false;
}

/** Oznaka, ki jo koda doda odgovoru s trditvijo neizvedenega dejanja (velja za TA odgovor). */
export function opombaNeizvedenega(jezik: string): string {
  return jezik === "en"
    ? "(Lina's note: I did NOT do this in this reply - nothing was saved to the calendar, set as a reminder or sent. For a reminder, say for example: \"Remind me tomorrow at 9:00 to call the supplier\".)"
    : "(Opomba Line: tega v tem odgovoru NISEM izvedla - nič ni zapisano v koledar, nastavljeno kot opomnik ali poslano. Za opomnik recite na primer: »Opomni me jutri ob 9.00, da pokličem dobavitelja«.)";
}
