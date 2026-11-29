/**
 * NALOGA-77 (lastnik 29. 11. 2026): »Samo moje naprave (nic na internet)« in lokalni mozgani za tajnico.
 * - Lasten strezik (»custom«) dobi vsebino klica SAMO, ce je naslov uporabnikova naprava: streznik, ki ga je namestila Lina
 *   (vir »lina«), ali naslov na tem racunalniku ali v domacem omrezju, ki ga je uporabnik IZRECNO potrdil (vir »potrdil«).
 *   Naslov 127.0.0.1 sam po sebi NI dovolj: freellmapi in OmniRoute tecata na 127.0.0.1, a posredujeta v oblak.
 * - Potrditev je vezana na tocen naslov; nov naslov lastnega streznika potrditev izbrise (shraniLastniStreznik).
 * - Ko je stikalo vklopljeno, callProvider in callProviderZOrodji zavrneta vsak drug ponudnik (tudi preklop na oblak).
 * Datoteke: moje-naprave.json (ena potrjena naprava) in samo-moje-naprave.json (stikalo); obe loceno od ponudniki.json, da ju
 * zapis ponudnikov ne izbrise. Komentarji so brez sumnikov.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { normirajNaslov } from "./lastni-streznik.ts";
import { MAPA_NAMESTITVE as MAPA_FREELLMAPI } from "./lastni-streznik-namestitev.ts";
import { OMNIROUTE_PRIVZETI_NASLOV } from "./omniroute.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

const DATOTEKA_NAPRAVE = "moje-naprave.json";
const DATOTEKA_STIKALA = "samo-moje-naprave.json";

export type VirNaprave = "lina" | "potrdil";
type ZapisNaprave = { naslov: string; vir: VirNaprave; potrjeno: string };

export const SPOROCILO_SAMO_MOJE =
  "Vklopljeno je »Samo moje naprave«: Lina ne pošlje ničesar ponudniku na internetu. Uporabite lokalne možgane ali izklopite stikalo v Nastavitve → Možgani.";
export const SPOROCILO_KLIC_NI_MOJA =
  "Lasten strežnik dobi klice samo, če je na tem računalniku ali na vaši potrjeni napravi v domačem omrežju.";

async function preberiNapravo(root: string): Promise<ZapisNaprave | null> {
  const z = await readJsonFile<ZapisNaprave>(root, DATOTEKA_NAPRAVE);
  if (!z || typeof z.naslov !== "string" || (z.vir !== "lina" && z.vir !== "potrdil")) return null;
  const n = normirajNaslov(z.naslov);
  return n.ok && n.lokalen && n.naslov === z.naslov ? z : null;
}

/** Ali je naslov potrjena uporabnikova naprava (tocno ta naslov, na tem racunalniku ali v domacem omrezju). */
export async function jeMojaNaprava(naslov: unknown, dir?: string): Promise<boolean> {
  const n = normirajNaslov(naslov);
  if (!n.ok || !n.lokalen) return false;
  const z = await preberiNapravo(resolveDataDir(dir));
  return z !== null && z.naslov === n.naslov;
}

/** Potrjena naprava za prikaz (naslov in vir) ali null. */
export async function mojaNaprava(dir?: string): Promise<{ naslov: string; vir: VirNaprave } | null> {
  const z = await preberiNapravo(resolveDataDir(dir));
  return z ? { naslov: z.naslov, vir: z.vir } : null;
}

/** Vrata prehodov na tem racunalniku, ki posredujejo v oblak (freellmapi, OmniRoute): tak naslov ni »moja naprava«. */
async function vrataPrehodov(root: string): Promise<number[]> {
  const vrata = [Number(new URL(OMNIROUTE_PRIVZETI_NASLOV).port)];
  try {
    const env = await readFile(path.join(root, MAPA_FREELLMAPI, ".env"), "utf8");
    const m = /^PORT=(\d{2,5})$/m.exec(env);
    if (m) vrata.push(Number(m[1]));
  } catch {
    /* freellmapi ni namescen */
  }
  return vrata;
}

/**
 * Zapise potrjeno napravo. vir »lina« sme podati samo namestitev lokalnih mozganov (streznik, ki ga je zagnala Lina);
 * vir »potrdil« je izrecen klik lastnika. Naslov prehoda v oblak (freellmapi, OmniRoute) se zavrne.
 */
export async function zapisiMojoNapravo(naslov: unknown, vir: VirNaprave, dir?: string): Promise<{ naslov: string }> {
  const root = resolveDataDir(dir);
  const n = normirajNaslov(naslov);
  if (!n.ok) throw new Error(n.razlog);
  if (!n.lokalen) throw new Error("Potrdite lahko samo napravo na tem računalniku ali v domačem omrežju (zasebni naslov).");
  const url = new URL(n.naslov);
  const vrata = Number(url.port || (url.protocol === "https:" ? 443 : 80));
  const zanka = url.hostname === "localhost" || url.hostname === "[::1]" || url.hostname.startsWith("127.");
  if (zanka && vir !== "lina" && (await vrataPrehodov(root)).includes(vrata)) {
    throw new Error("Ta naslov je prehod, ki pošilja v oblak (OmniRoute ali freellmapi), zato ni vaša naprava za lokalne možgane.");
  }
  await writeJson(root, DATOTEKA_NAPRAVE, { naslov: n.naslov, vir, potrjeno: new Date().toISOString() } satisfies ZapisNaprave);
  return { naslov: n.naslov };
}

/** Lastnik izrecno potrdi, da je naslov lastnega streznika njegova naprava. */
export async function potrdiMojoNapravo(naslov: unknown, token: string | null, dir?: string): Promise<{ naslov: string }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return zapisiMojoNapravo(naslov, "potrdil", root);
}

/** Potrditev ne velja vec (nov naslov lastnega streznika, odstranitev lokalnih mozganov). */
export async function pozabiMojoNapravo(dir?: string, moznosti: { samoNaslov?: string; razenNaslova?: string } = {}): Promise<void> {
  const root = resolveDataDir(dir);
  const z = await preberiNapravo(root);
  if (!z) return;
  if (moznosti.samoNaslov !== undefined && z.naslov !== moznosti.samoNaslov) return;
  if (moznosti.razenNaslova !== undefined && z.naslov === moznosti.razenNaslova) return;
  await writeJson(root, DATOTEKA_NAPRAVE, {});
}

/** Stikalo »Samo moje naprave«. Pokvarjena ali neberljiva datoteka = vklopljeno (zasebnost: ob dvomu nic na internet). */
export async function samoMojeNaprave(dir?: string): Promise<boolean> {
  try {
    const z = await readJsonFile<{ vklop?: unknown }>(resolveDataDir(dir), DATOTEKA_STIKALA);
    if (z === null) return false;
    return z.vklop !== false;
  } catch {
    return true;
  }
}

export async function nastaviSamoMojeNaprave(vklop: unknown, token: string | null, dir?: string): Promise<{ vklop: boolean }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const v = vklop === true;
  await writeJson(root, DATOTEKA_STIKALA, { vklop: v });
  return { vklop: v };
}

/**
 * Ena tocka odlocitve za vse klice modelov (callProvider, callProviderZOrodji): razlog zavrnitve ali null.
 * - custom z vsebino klica: samo potrjena naprava;
 * - stikalo vklopljeno: samo custom na potrjeni napravi, vse drugo (oblak, OmniRoute, preklop) zavrnjeno.
 */
export async function zavrnitevMojihNaprav(
  vhod: { provider: string; naslov?: string },
  vsebinaKlica: boolean,
  dir?: string,
): Promise<string | null> {
  const samo = await samoMojeNaprave(dir);
  if (vhod.provider === "custom") {
    if (!vsebinaKlica && !samo) return null;
    const moja = await jeMojaNaprava(vhod.naslov, dir).catch(() => false);
    if (moja) return null;
    return samo ? SPOROCILO_SAMO_MOJE : SPOROCILO_KLIC_NI_MOJA;
  }
  return samo ? SPOROCILO_SAMO_MOJE : null;
}
