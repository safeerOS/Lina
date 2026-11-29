// Naloga 88: viden preskok preizkusa funkcije, ki je produkcija na Windows NE ponudi (zapora je v kodi, ne v preizkusu). Vrne razlog
// (node:test ga izpise kot »# SKIP <razlog>«) samo na Windows; na Linuxu false - preizkus tece nespremenjen.
import { jeWindows } from "./platforma.server.ts";

export function samoLinux(razlog: string): string | false {
  return jeWindows() ? `samo Linux (na Windows ni na voljo): ${razlog}` : false;
}
