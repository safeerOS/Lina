// NALOGA-111 (2a): cas obrata asistentke (asistentPogovor) z delujocim glavnim ponudnikom proti simuliranemu 401 glavnega.
// Roki izmenicno (A, B1, B2 na ponovitev), 1 ogrevanje zavrzeno, N111_PONOVITEV (privzeto 20) ponovitev.
//  A  = rocno izbran Vertex (pravi klic).
//  B1 = rocno izbran Gemini z izmisljenim kljucem: vbrizgan 401 po N111_ZAMIK_401 ms (privzeto 150), preklop na Vertex; izlocitve pred
//       vsako ponovitvijo pociscene (prvi obrat po 401).
//  B2 = kot B1, izlocitve NE pociscene (kljuc je ze izlocen; stalno stanje do 30 min).
// Asistentka ne pretaka (callProvider vrne celo besedilo), zato je TTFT = celoten cas; locimo cas zahteve Vertex in ostanek.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { MAPA, MODEL, PROJEKT, LOKACIJA, nastaviVbrizg, skrij, zahteve, zapisi } from "./skupno.mts";
import { kvantil } from "./statistika.mts";
import { setupOwner } from "../src/lib/lina/auth.server.ts";
import { izberiModelPogovora, saveBrain } from "../src/lib/lina/keys.server.ts";
import { savePravila } from "../src/lib/lina/pravila.server.ts";
import { asistentPogovor } from "../src/lib/lina/asistent-pogovor.server.ts";
import { pocistiIzlocitve } from "../src/lib/lina/preklop-ponudnikov.ts";

const IZID = process.env.N111_IZID ?? "";
if (!IZID) throw new Error("manjka N111_IZID");
const N = Number(process.env.N111_PONOVITEV ?? 20);
const ZAMIK = Number(process.env.N111_ZAMIK_401 ?? 150);
const PREMOR = Number(process.env.N111_PREMOR ?? 4000);
const GESLO = "n111-meritev-geslo-3011";
const IZMISLJEN_GEMINI = "AIzaIzmisljenKljucMeritve111xxxxxxxxxxx";

async function mapa(ime: string, glavni: "vertex" | "gemini"): Promise<{ dir: string; token: string }> {
  const dir = path.join(MAPA, ime);
  mkdirSync(dir, { recursive: true });
  const token = await setupOwner(GESLO, dir);
  await savePravila({ toplePovezave: false }, token, dir);
  if (glavni === "gemini") await saveBrain({ provider: "gemini", model: "gemini-3-flash-preview", key: IZMISLJEN_GEMINI }, token, dir);
  await saveBrain({ provider: "vertex", model: MODEL, project: PROJEKT, location: LOKACIJA }, token, dir);
  await izberiModelPogovora({ provider: glavni, model: glavni === "vertex" ? MODEL : "gemini-3-flash-preview" }, token, dir);
  return { dir, token };
}

nastaviVbrizg((url) => (url.includes("generativelanguage.googleapis.com") ? { status: 401, zamikMs: ZAMIK } : null));
const a = await mapa("a", "vertex");
const b = await mapa("b", "gemini");
const VPRASANJE = "Kaj misliš, ali naj delavnico jutri odpremo eno uro prej, ker je veliko naročil? Odgovori v dveh stavkih.";

async function obrat(rok: "A" | "B1" | "B2", ponovitev: number): Promise<void> {
  const m = rok === "A" ? a : b;
  if (rok === "B1") pocistiIzlocitve();
  const n0 = zahteve.length;
  const t0 = performance.now();
  const r = await asistentPogovor(VPRASANJE, m.token, m.dir);
  const ms = performance.now() - t0;
  const z = zahteve.slice(n0);
  const vertexMs = z.filter((x) => x.gostitelj.includes("aiplatform")).reduce((s, x) => s + x.ms, 0);
  const zadnja = r.zgodovina.at(-1)?.besedilo ?? "";
  // stranski klici po odgovoru (povzetek, spomin) tecejo v ozadju: premor, nato jih zapisemo loceno od obrata
  const n1 = zahteve.length;
  await new Promise((res) => setTimeout(res, PREMOR));
  const ozadje = zahteve.slice(n1).map((x) => `${x.gostitelj}:${x.status}`);
  zapisi(IZID, { rok, ponovitev, ok: r.ok, ms: Math.round(ms), vertexMs: Math.round(vertexMs), zahteve: z.map((x) => `${x.gostitelj}:${x.status}`), ozadje, preklopOznaka: /Lina dela prek/.test(zadnja), sporocilo: r.ok ? "" : r.sporocilo, odgovor: zadnja.slice(0, 160) });
  console.log(skrij(`${rok} ${ponovitev} ok=${r.ok} ${Math.round(ms)}ms zahteve=${z.map((x) => x.status).join(",")} ozadje=${ozadje.join(",")}`));
}

// saveBrain sprozi ogrevanje klica po 1 s (adc.server.ts obnoviOsvezevanjePoMenjavi): pocakamo, da ne tece med meritvijo
await new Promise((r) => setTimeout(r, 6000));
console.log(skrij(`zahteve med pripravo: ${zahteve.map((x) => `${x.gostitelj}:${x.status}`).join(" ")}`));
for (let i = 0; i <= N; i++) for (const rok of ["A", "B1", "B2"] as const) await obrat(rok, i); // i = 0 je ogrevanje
console.log("ASISTENTKA-KONEC", JSON.stringify({ N, ZAMIK }));
void kvantil;
