/**
 * Naloga 87 (slepi pregled 0.2.15, R3-4, R3-5, R3-17): kdo posluša na vratih tega računalnika. Lina pošlje ključ ali geslo na
 * 127.0.0.1:<vrata> (lokalni možgani, OmniRoute) šele, ko vrata ne drži drug uporabnik; po zagonu OmniRoute preveri, da posluša samo
 * na zanki. Linux: /proc/net/tcp in tcp6 (stolpec uid, stanje 0A = LISTEN). Druge platforme: null (neznano, vedenje kot prej).
 * Komentarji brez sumnikov.
 */
import { readFile } from "node:fs/promises";
import { jeLinux } from "./platforma.server.ts";

/** zanka = 127.0.0.0/8 ali ::1; vse = 0.0.0.0 ali :: (sprejme tudi povezave na zanko). */
export type Poslusalec = { zanka: boolean; vse: boolean; uid: number };
type Beri = (pot: string) => Promise<string>;

const privzetoBeri: Beri = (pot) => readFile(pot, "utf8");

/** Naslov iz /proc/net/tcp(6) (hex, besede v vrstnem redu gostitelja) -> ali je zanka (127.0.0.0/8, ::1, ::ffff:127.x). */
function jeZanka(hex: string): boolean {
  if (hex.length === 8) return hex.slice(6, 8).toUpperCase() === "7F";
  if (hex.length !== 32) return false;
  const h = hex.toUpperCase();
  if (h === "00000000000000000000000001000000") return true;
  return h.startsWith("0000000000000000FFFF0000") && h.slice(30, 32) === "7F";
}

/** Poslusalci na vratih (LISTEN); null = /proc/net ni na voljo (ne Linux). */
export async function poslusalciVrat(vrata: number, beri: Beri = privzetoBeri): Promise<Poslusalec[] | null> {
  if (!jeLinux() && beri === privzetoBeri) return null;
  const cilj = vrata.toString(16).toUpperCase().padStart(4, "0");
  const izid: Poslusalec[] = [];
  let prebrano = 0;
  for (const datoteka of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    const vsebina = await beri(datoteka).catch(() => null);
    if (vsebina === null) continue;
    prebrano++;
    for (const vrstica of vsebina.split("\n").slice(1)) {
      const s = vrstica.trim().split(/\s+/);
      if (s.length < 8 || s[3] !== "0A") continue;
      const [naslov, v] = s[1].split(":");
      if (v?.toUpperCase() !== cilj) continue;
      const uid = Number(s[7]);
      if (Number.isInteger(uid)) izid.push({ zanka: jeZanka(naslov), vse: /^0+$/.test(naslov) || naslov.toUpperCase() === "0000000000000000FFFF000000000000", uid });
    }
  }
  return prebrano ? izid : null;
}

const mojUid = () => (typeof process.getuid === "function" ? process.getuid() : -1);

/**
 * Povezavo na 127.0.0.1:<vrata> lahko sprejme vticnica drugega uporabnika (true) - Lina ji ne pošlje ključa ali gesla. Steje samo
 * poslusalec na zanki ali na vseh naslovih (tisti na naslovu LAN povezave na zanko ne dobi); root ni tuj (docker-proxy, sistemska
 * storitev - root lahko vse ze sam). Neznano (ne Linux) = false.
 */
export async function tujPoslusalec(vrata: number, beri?: Beri, uid = mojUid()): Promise<boolean> {
  const p = await poslusalciVrat(vrata, beri);
  return !!p && p.some((x) => (x.zanka || x.vse) && x.uid !== uid && x.uid !== 0);
}

/** Na vratih posluša vticnica zunaj zanke (0.0.0.0, LAN naslov) - OmniRoute bi bil dosegljiv v omrežju. */
export async function poslusaZunajZanke(vrata: number, beri?: Beri): Promise<boolean> {
  const p = await poslusalciVrat(vrata, beri);
  return !!p && p.some((x) => !x.zanka);
}
