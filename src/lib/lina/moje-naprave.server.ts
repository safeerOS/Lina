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
import os from "node:os";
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
  const root = resolveDataDir(dir);
  const z = await preberiNapravo(root);
  if (z === null || z.naslov !== n.naslov) return false;
  // Slepi pregled 77 #4: prehod v oblak se preveri tudi ob uporabi (npr. freellmapi, namescen po potrditvi na istih vratih).
  return z.vir === "lina" || (await razlogPrehoda(n.naslov, root)) === null;
}

/** Potrjena naprava za prikaz (naslov in vir) ali null. */
export async function mojaNaprava(dir?: string): Promise<{ naslov: string; vir: VirNaprave } | null> {
  const z = await preberiNapravo(resolveDataDir(dir));
  return z ? { naslov: z.naslov, vir: z.vir } : null;
}

/** Vrata prehodov na tem racunalniku, ki posredujejo v oblak (freellmapi, OmniRoute): tak naslov ni »moja naprava«. */
async function vrataPrehodov(root: string): Promise<number[]> {
  const vrata = [Number(new URL(OMNIROUTE_PRIVZETI_NASLOV).port)];
  // OmniRoute na drugih vratih (shranjen naslov prehoda ali ponudnika)
  for (const ime of ["ponudniki.json", "kljuci.json"]) {
    const f = await readJsonFile<{ provider?: unknown; naslov?: unknown; ponudniki?: { omniroute?: { naslov?: unknown } } }>(root, ime).catch(() => null);
    for (const x of [f?.ponudniki?.omniroute?.naslov, ime === "kljuci.json" && f?.provider === "omniroute" ? f?.naslov : undefined]) {
      try {
        if (typeof x === "string" && new URL(x).port) vrata.push(Number(new URL(x).port));
      } catch {
        /* neveljaven naslov */
      }
    }
  }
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
/** Razlog, zakaj naslov na tem racunalniku ni »moja naprava« (prehod v oblak), ali null. Vsi naslovi tega racunalnika, ne samo 127.x. */
async function razlogPrehoda(naslov: string, root: string): Promise<string | null> {
  const url = new URL(naslov);
  const vrata = Number(url.port || (url.protocol === "https:" ? 443 : 80));
  const h = url.hostname.replace(/^\[|\]$/g, "");
  const tega = h === "localhost" || h === "::1" || h.startsWith("127.") || Object.values(os.networkInterfaces()).flat().some((i) => i?.address === h);
  if (tega && (await vrataPrehodov(root)).includes(vrata)) {
    return "Ta naslov je prehod, ki pošilja v oblak (OmniRoute ali freellmapi), zato ni vaša naprava za lokalne možgane.";
  }
  return null;
}

/** Suha preverba pred shranjevanjem (slepi pregled 77 #6): normiran naslov ali napaka, nic se ne zapise. */
export async function preveriMojoNapravo(naslov: unknown, vir: VirNaprave, dir?: string): Promise<string> {
  const root = resolveDataDir(dir);
  const n = normirajNaslov(naslov);
  if (!n.ok) throw new Error(n.razlog);
  if (!n.lokalen) throw new Error("Potrdite lahko samo napravo na tem računalniku ali v domačem omrežju (zasebni naslov).");
  const razlog = vir === "lina" ? null : await razlogPrehoda(n.naslov, root);
  if (razlog) throw new Error(razlog);
  return n.naslov;
}

export async function zapisiMojoNapravo(naslov: unknown, vir: VirNaprave, dir?: string): Promise<{ naslov: string }> {
  const root = resolveDataDir(dir);
  const n = { naslov: await preveriMojoNapravo(naslov, vir, root) };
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

/** Gumb »Pozabi to napravo«: lastnik prekliče potrditev; lastni strežnik na tem naslovu (in njegov ključ) se odstrani, da je naslov spet prost. */
export async function pozabiPotrjenoNapravo(token: string | null, dir?: string): Promise<void> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if ((await preberiNapravo(root))?.vir !== "potrdil") return;
  const { odstraniLastniStreznik } = await import("./keys.server.ts");
  // vsaka sprememba naslova lastnega strežnika potrditev že pobriše, zato potrjeni naslov pomeni prav ta strežnik
  await odstraniLastniStreznik(token, root);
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

/** Za poti na internet zunaj klica modela (slike, video, prevod): napaka z razlogom, ce je stikalo vklopljeno. */
export async function zavrniCeSamoMojeNaprave(dir?: string): Promise<void> {
  if (await samoMojeNaprave(dir)) throw new Error(SPOROCILO_SAMO_MOJE);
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
