// NALOGA-54: skupni del meritev (zacasna mapa podatkov Line, lastnik, kljuc Gemini iz datoteke lastnika).
// Kljuc se prebere v proces in se nikoli ne izpise; dnevniki gredo skozi skrij() (zakrije kljuc, ce bi ga kdo vrnil).
import { readFileSync, mkdirSync, existsSync, writeFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { userInfo } from "node:os";
/** Koren meritve brez imena uporabnika v kodi (os.userInfo: iz passwd, ne iz HOME, ki ga orkestrator meritve zamenja). */
export const KOREN = process.env.N54_KOREN ?? `/media/${userInfo().username}/PRENOS/safeer-delo`;
export const DOM_LASTNIKA = userInfo().homedir;
import { setupOwner, loginOwner } from "../src/lib/lina/auth.server.ts";
import { saveBrain } from "../src/lib/lina/keys.server.ts";
import { savePravila } from "../src/lib/lina/pravila.server.ts";
import { posnetekPorabe } from "../src/lib/lina/poraba-modelov.ts";

export const PODATKI_KOREN = path.join(KOREN, "n54-podatki");
export const IZIDI = path.join(path.dirname(new URL(import.meta.url).pathname), "izidi");
mkdirSync(IZIDI, { recursive: true });

function kljucGemini(): string {
  const t = readFileSync(path.join(DOM_LASTNIKA, ".config/safeer-kljuci/gemini.env"), "utf8");
  const m = /^export GEMINI_API_KEY=["']?([^"'\s]+)/m.exec(t);
  if (!m) throw new Error("GEMINI_API_KEY ni v datoteki");
  return m[1]!;
}
export const KLJUC = kljucGemini();
export const skrij = (s: string) => s.split(KLJUC).join("<KLJUC>");

/**
 * VBRIZGANO (porocilo, »kaj obide«): kljuc v gemini.env je omejen na Vertex - Gemini API vrne 403 API_KEY_SERVICE_BLOCKED, Linina pot
 * Vertex pa na tem racunalniku pade, ker je lastnikov ADC potekel (invalid_grant; sonda 29. 11. 2026). Zato v procesu meritve SAMO
 * naslov generativelanguage.googleapis.com/v1beta/models/<m>:<metoda> prepisemo na Vertex express (isti kljuc v glavi, isto telo).
 * Navodila, orodja, izbira modela, nadomestek in varovala ostanejo Linina koda.
 */
export const preusmeritve: { stevilo: number; vbrizganih503?: number } = { stevilo: 0 };
const pravFetch = globalThis.fetch;
globalThis.fetch = (async (vhod: string | URL | Request, init?: RequestInit) => {
  const naslov = String(vhod instanceof Request ? vhod.url : vhod);
  const m = /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/([^:/?]+):(generateContent|streamGenerateContent)(\?.*)?$/.exec(naslov);
  if (m) {
    // VBRIZGANO 3 (samo scenarij 4, oznaceno): N54_503=<model> -> ta model vrne 503 (izpad ponudnika), Linina koda odloci naprej
    if (process.env.N54_503 && m[1] === process.env.N54_503) {
      preusmeritve.vbrizganih503 = (preusmeritve.vbrizganih503 ?? 0) + 1;
      console.log("VBRIZGAN 503", m[1]);
      return new Response(JSON.stringify({ error: { code: 503, message: "vbrizgan izpad (meritev)", status: "UNAVAILABLE" } }), { status: 503, headers: { "content-type": "application/json" } });
    }
    preusmeritve.stevilo++;
    if (process.env.N54_RAZHROSCI) console.log("PREPIS", m[1], m[2], String(init?.body ?? "").length);
    const r = await pravFetch(`https://aiplatform.googleapis.com/v1beta1/publishers/google/models/${m[1]}:${m[2]}${m[3] ?? ""}`, init);
    if (process.env.N54_RAZHROSCI) console.log("STATUS", r.status);
    if (!r.ok && process.env.N54_RAZHROSCI) console.log("PREUSMERITEV", m[1], r.status, skrij((await r.clone().text()).slice(0, 300)), skrij(String(init?.body ?? "")).slice(0, 300));
    return r;
  }
  if (process.env.N54_RAZHROSCI) console.log("FETCH", skrij(naslov).slice(0, 160));
  return pravFetch(vhod as never, init);
}) as typeof fetch;

/** Modela meritve (sibek = najcenejsi v Lininem seznamu Gemini, mocan = pro). Brezplacni (:free) NISO merjeni - ni kljuca OpenRouter. */
export const SIBEK = process.env.N54_SIBEK ?? "gemini-3.5-flash-lite";
export const MOCAN = process.env.N54_MOCAN ?? "gemini-3.1-pro-preview";

const GESLO = "n54-meritev-geslo-2911";

/** Nova mapa podatkov z lastnikom in podanimi modeli Gemini (en kljuc). Vrne mapo in zeton lastnika. */
export async function pripraviMapo(ime: string, modeli: string[]): Promise<{ dir: string; token: string }> {
  const dir = path.join(PODATKI_KOREN, ime);
  const novo = !existsSync(path.join(dir, "auth.json")) && !existsSync(dir);
  mkdirSync(dir, { recursive: true });
  process.env.LINA_DATA = dir;
  let token: string;
  if (novo) {
    token = await setupOwner(GESLO, dir);
    await saveBrain({ provider: "gemini", model: modeli[0], key: KLJUC }, token, dir);
    for (const m of modeli.slice(1)) await saveBrain({ provider: "gemini", model: m }, token, dir);
    // VBRIZGANO 2 (transport): »tople povezave« (privzeto vklopljene) gredo prek lastnega bazena mimo globalThis.fetch naravnost na
    // generativelanguage (kljuc tam blokiran, 403) - zato v mapah meritve izklopljene (Linino stikalo, samo prenos).
    await savePravila({ toplePovezave: false }, token, dir);
  } else {
    token = await loginOwner(GESLO, dir);
  }
  return { dir, token };
}

export function zetoni(model?: string): { vhod: number; izhod: number } {
  const z = posnetekPorabe().poModelu.filter((x) => !model || x.model === model);
  return { vhod: z.reduce((s, x) => s + x.vhod, 0), izhod: z.reduce((s, x) => s + x.izhod, 0) };
}

/** Trda meja porabe na proces (zetoni vhod+izhod), da pobegla zanka ne porabi kredita. */
export const MEJA_ZETONOV = Number(process.env.N54_MEJA ?? 400_000);
export function preveriMejo(): void {
  const z = zetoni();
  if (z.vhod + z.izhod > MEJA_ZETONOV) throw new Error(`MEJA ZETONOV presezena: ${z.vhod + z.izhod} > ${MEJA_ZETONOV}`);
}

export function zapisi(datoteka: string, vrstica: unknown): void {
  appendFileSync(path.join(IZIDI, datoteka), skrij(typeof vrstica === "string" ? vrstica : JSON.stringify(vrstica)) + "\n");
}
export function zapisiCelo(datoteka: string, vsebina: string): void {
  writeFileSync(path.join(IZIDI, datoteka), skrij(vsebina));
}
