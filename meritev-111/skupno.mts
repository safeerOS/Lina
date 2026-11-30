// NALOGA-111: skupni del meritev s pravim ponudnikom (Vertex prek Linine prijave Google).
// - Mapa podatkov je vedno NOVA (N111_MAPA, ki je se ni), nikoli lastnikova; LINA_DATA in HOME nastavi klicatelj (ovoj z mejo pomnilnika).
// - Prijava: GOOGLE_APPLICATION_CREDENTIALS kaze na Linino datoteko ADC NA MESTU (ne kopira se); zeton se nikoli ne izpise.
// - ID projekta se prebere ob teku iz lastnikovih nastavitev Line (N111_PONUDNIKI) in se v vsakem izpisu zakrije (skrij()).
import { existsSync, mkdirSync, readFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { setupOwner } from "../src/lib/lina/auth.server.ts";
import { saveBrain } from "../src/lib/lina/keys.server.ts";
import { savePravila } from "../src/lib/lina/pravila.server.ts";

function obvezno(ime: string): string {
  const v = process.env[ime];
  if (!v) throw new Error(`manjka okolje ${ime}`);
  return v;
}

export const MAPA = obvezno("N111_MAPA");
if (path.resolve(obvezno("LINA_DATA")) !== path.resolve(MAPA)) throw new Error("LINA_DATA mora biti enak N111_MAPA");
if (existsSync(path.join(MAPA, "auth.json"))) throw new Error("mapa meritve ni nova (auth.json obstaja)");
mkdirSync(MAPA, { recursive: true });
obvezno("GOOGLE_APPLICATION_CREDENTIALS");

const nastavitve = JSON.parse(readFileSync(obvezno("N111_PONUDNIKI"), "utf8")) as { ponudniki?: { vertex?: { project?: string; location?: string } } };
export const PROJEKT = nastavitve.ponudniki?.vertex?.project ?? "";
export const LOKACIJA = nastavitve.ponudniki?.vertex?.location ?? "global";
if (!PROJEKT) throw new Error("v nastavitvah ni projekta Vertex");
export const MODEL = process.env.N111_MODEL ?? "gemini-3-flash-preview";

/** Zakrije ID projekta in vse, kar je videti kot zeton (ya29., dolgi nizi base64). */
export const skrij = (s: string) =>
  String(s).split(PROJEKT).join("<PROJEKT>").replace(/ya29\.[A-Za-z0-9._-]+/g, "<ZETON>").replace(/[A-Za-z0-9_-]{60,}/g, "<DOLGO>");

/** Stevec odhodnih zahtev (gostitelj, status, ms). Ce Lina gre mimo globalThis.fetch, stevec ostane 0 in meritev se ustavi. */
export const zahteve: Array<{ gostitelj: string; status: number; ms: number }> = [];
/** Surova besedila odgovorov Vertex po vrsti (za analizo stopnje, na kateri nastane »ni v virih«). */
export const surovi: string[] = [];
const praviFetch = globalThis.fetch;
/** Vbrizgan odgovor za gostitelja (npr. 401 glavnega ponudnika); null = prava zahteva. */
export let vbrizgaj: ((url: string) => { status: number; zamikMs: number } | null) | null = null;
export const nastaviVbrizg = (f: typeof vbrizgaj) => { vbrizgaj = f; };
globalThis.fetch = (async (vhod: string | URL | Request, init?: RequestInit) => {
  const url = String(vhod instanceof Request ? vhod.url : vhod);
  const t0 = performance.now();
  const v = vbrizgaj?.(url) ?? null;
  if (v) {
    await new Promise((r) => setTimeout(r, v.zamikMs));
    zahteve.push({ gostitelj: new URL(url).host, status: v.status, ms: performance.now() - t0 });
    return new Response(JSON.stringify({ error: { code: v.status, message: "vbrizgano (meritev 111)", status: "UNAUTHENTICATED" } }), {
      status: v.status,
      headers: { "content-type": "application/json" },
    });
  }
  const r = await praviFetch(vhod as never, init);
  zahteve.push({ gostitelj: new URL(url).host, status: r.status, ms: performance.now() - t0 });
  if (url.includes("aiplatform.googleapis.com") && r.ok) {
    // surov odgovor modela (pred Lininim preverjalnikom); deli z »thought« niso odgovor
    const j = (await r.clone().json().catch(() => null)) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> } | null;
    surovi.push((j?.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join(""));
  }
  return r;
}) as typeof fetch;

const GESLO = "n111-meritev-geslo-3011";

/** Lastnik in mozgani Vertex v novi mapi; tople povezave izklopljene (gredo mimo globalThis.fetch, opazanje 0003). */
export async function pripravi(): Promise<string> {
  const token = await setupOwner(GESLO, MAPA);
  await savePravila({ toplePovezave: false }, token, MAPA);
  await saveBrain({ provider: "vertex", model: MODEL, project: PROJEKT, location: LOKACIJA }, token, MAPA);
  return token;
}

export function zapisi(datoteka: string, zapis: unknown): void {
  appendFileSync(datoteka, skrij(JSON.stringify(zapis)) + "\n");
}

/** Wilsonov 95-% interval za delez k/n. */
export function wilson(k: number, n: number): [number, number] {
  if (!n) return [0, 1];
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

export function kvantil(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return NaN;
  const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo]! + (s[hi]! - s[lo]!) * (i - lo);
}
