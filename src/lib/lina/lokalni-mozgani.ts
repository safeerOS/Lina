/**
 * NALOGA-77 (lastnik 29. 11. 2026): lokalni AI mozgani - ocena racunalnika, pripeti viri prenosa in argumenti streznika.
 * CISTA enota (brez omrezja, diska in procesov), da jo preizkus preveri za Linux in Windows z laznimi dejstvi.
 *
 * Viri (preverjeno 29. 11. 2026, metapodatki API GitHub in Hugging Face; vsote so iz teh metapodatkov, izvajalnik za Linux CPU
 * je bil tudi prenesen in vsota izmerjena s sha256sum):
 * - izvajalnik: llama.cpp (MIT, github.com/ggml-org/llama.cpp), izdaja b13077, llama-server; samo 127.0.0.1;
 * - modeli: Qwen3.5 GGUF (Apache-2.0; ggml-org = uradna organizacija llama.cpp, 9B od unsloth, ker ggml-org in Qwen 9B GGUF
 *   nimata), pripeta revizija repozitorija in SHA-256 datoteke (lastnik 8. 12. 2026: »Qwen3 je zastarel«; metapodatki HF 8. 12.).
 * shortcut: Qwen4-35B-A3B in Qwen3.6-35B-A3B (MoE) nista v seznamu: GGUF je razdeljen na vec datotek in ocena hitrosti
 *   racuna z gostim modelom; dodaj, ko prenos podpira vec delov in ocena aktivne parametre.
 * Nikoli »latest«: novejse vire prinese nova Lina z novimi vsotami. Komentarji so brez sumnikov.
 */
import { ALIAS_LOKALNIH } from "./izbira-mozganov.ts";

export const IZDAJA_LLAMA = "b13077";
const OSNOVA_LLAMA = `https://github.com/ggml-org/llama.cpp/releases/download/${IZDAJA_LLAMA}/`;

export type Pospesevanje = "cpu" | "vulkan";
export type Izvajalnik = { datoteka: string; sha256: string; velikost: number; url: string; arhiv: "tar.gz" | "zip"; pospesevanje: Pospesevanje };

const IZVAJALNIKI: Record<string, Omit<Izvajalnik, "url">> = {
  "linux-x64-cpu": { datoteka: `llama-${IZDAJA_LLAMA}-bin-ubuntu-x64.tar.gz`, sha256: "51ed6dd1371e96aaa678a8ed68cb182c30ff3ad26484110b75b21b1defe40033", velikost: 23_833_919, arhiv: "tar.gz", pospesevanje: "cpu" },
  "linux-x64-vulkan": { datoteka: `llama-${IZDAJA_LLAMA}-bin-ubuntu-vulkan-x64.tar.gz`, sha256: "d497baad093ff1ecffb89d0c31f4ac9d3620f8789fa3e7f9c9f8b7d7528e2f83", velikost: 36_643_404, arhiv: "tar.gz", pospesevanje: "vulkan" },
  "win32-x64-cpu": { datoteka: `llama-${IZDAJA_LLAMA}-bin-win-cpu-x64.zip`, sha256: "19dacdc381efc6791e5100e12ffa7708591a4c2ef22fac3149d135e0e036df26", velikost: 25_640_500, arhiv: "zip", pospesevanje: "cpu" },
  "win32-x64-vulkan": { datoteka: `llama-${IZDAJA_LLAMA}-bin-win-vulkan-x64.zip`, sha256: "fa068c7ffe6c52a3f4b1ecc91e169078f4790a0b171666e8f9990bd6078386ee", velikost: 38_722_530, arhiv: "zip", pospesevanje: "vulkan" },
};

/** Izvajalnik za platformo ali null (npr. macOS, ARM: Lina tam ne ponudi namestitve). Vulkan samo z namenskim GPU. */
export function izvajalnikZa(kljucPlatforme: string, pospesevanje: Pospesevanje): Izvajalnik | null {
  const z = IZVAJALNIKI[`${kljucPlatforme}-${pospesevanje}`];
  return z ? { ...z, url: OSNOVA_LLAMA + z.datoteka } : null;
}

export type ModelLokalni = {
  id: string;
  ime: string;
  /** Milijarde parametrov (za opis), ne za oceno moci: moc pride iz meritve. */
  parametri: number;
  repo: string;
  revizija: string;
  datoteka: string;
  sha256: string;
  velikost: number;
  /** Samo za preizkus od zacetka do konca (premajhen za Lino v vsakdanji rabi). */
  preizkusni?: true;
};

export const MODELI: readonly ModelLokalni[] = [
  { id: "qwen3.5-0.8b", ime: "Qwen3.5 0.8B", parametri: 0.8, repo: "ggml-org/Qwen3.5-0.8B-GGUF", revizija: "1c0b5292de5ccd62235595d1557c0d70d46c3d9d", datoteka: "Qwen3.5-0.8B-Q8_0.gguf", sha256: "49738991d8d1441056f9048043a518bf61ff8c83bb51eed9b621358f7797da30", velikost: 833_590_240, preizkusni: true },
  { id: "qwen3.5-4b", ime: "Qwen3.5 4B", parametri: 4, repo: "ggml-org/Qwen3.5-4B-GGUF", revizija: "8d43d974efc48399cb58957ad49c8b26bf5a109c", datoteka: "Qwen3.5-4B-Q4_K_M.gguf", sha256: "217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14", velikost: 3_032_091_584 },
  { id: "qwen3.5-9b", ime: "Qwen3.5 9B", parametri: 9, repo: "unsloth/Qwen3.5-9B-GGUF", revizija: "3885219b6810b007914f3a7950a8d1b469d598a5", datoteka: "Qwen3.5-9B-Q4_K_M.gguf", sha256: "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8", velikost: 5_680_522_464 },
];

export function urlModela(m: ModelLokalni): string {
  return `https://huggingface.co/${m.repo}/resolve/${m.revizija}/${m.datoteka}`;
}

/** Gostitelji prenosa: uradni vir in njegovi CDN (preusmeritve izmerjene 29. 11. 2026). Vsota SHA-256 je prava meja. */
const GOSTITELJI = ["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com", "huggingface.co"];
const PRIPONE = [".hf.co"];
export function jeDovoljenGostiteljPrenosa(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  const h = u.hostname.toLowerCase();
  return GOSTITELJI.includes(h) || PRIPONE.some((p) => h.endsWith(p) && h.length > p.length);
}

// ---- Ocena racunalnika -------------------------------------------------------------------------------------------------

export type VrstaGpu = "nvidia" | "amd" | "intel" | "drugo";
export type Gpu = { vrsta: VrstaGpu; ime: string; /** Namenski VRAM v bajtih; 0 = vgrajen (deli RAM). */ vram: number };
export type Dejstva = {
  /** Skupni in razpolozljivi RAM v bajtih. */
  ram: number;
  ramProst: number;
  disk: number;
  jedra: number;
  cpu: string;
  gpu: Gpu[];
};

/**
 * Ocena pasovne sirine pomnilnika (GB/s). shortcut: tabela namesto meritve, nadgradnja = meritev hitrosti po namestitvi
 * (meritevHitrosti) prepise oceno. CPU: dvokanalni DDR4/DDR5 v prenosnikih ~20-40 GB/s; namenski GPU srednjega razreda 200+.
 */
const PASOVNA_CPU = 25;
const PASOVNA_GPU = 200;
/** Del pasovne sirine, ki ga izvajalnik doseze v praksi pri generiranju (ocena). */
const IZKORISTEK = 0.5;
/** Slovenscina: povprecno ~2 zetona na besedo pri Qwen tokenizatorju (ocena), zato besed/s = zetonov/s / 2. */
const ZETONOV_NA_BESEDO = 2;
/** Najmanj besed na sekundo za pogovor v zivo (bere se kot pocasno branje). */
export const NAJMANJ_BESED_S = 4;
/** Lina potrebuje vsaj model razreda 4B za slovenscino in navodila (manjsi samo za preizkus). */
export const NAJMANJ_PARAMETROV = 4;
const REZERVA_RAM = 2 * 1024 ** 3;
const REZERVA_DISK = 2 * 1024 ** 3;
const REZERVA_VRAM = 1.2;

export type Ocena =
  | { zmore: true; model: ModelLokalni; pospesevanje: Pospesevanje; besedS: number; potrebnoDiska: number; besedilo: string }
  | { zmore: false; razlog: "presibak" | "ram" | "disk" | "platforma"; besedS: number; besedilo: string };

function besedNaSekundo(velikost: number, pasovna: number): number {
  const zetonov = (pasovna * 1e9 * IZKORISTEK) / velikost;
  return Math.round((zetonov / ZETONOV_NA_BESEDO) * 10) / 10;
}

function gb(b: number): string {
  return (b / 1024 ** 3).toFixed(1).replace(".", ",");
}

/** Najboljsi namenski GPU (najvec VRAM); vgrajen (vram 0) ne steje, ker deli pocasen RAM. */
export function namenskiGpu(gpu: readonly Gpu[]): Gpu | null {
  return [...gpu].filter((g) => g.vram > 0).sort((a, b) => b.vram - a.vram)[0] ?? null;
}

/**
 * Kaj ta racunalnik zmore. Izbere najvecji model razreda >= 4B, ki je dovolj hiter za pogovor in ima prostor; sicer posteno
 * »presibak« z razlogom. imaIzvajalnik = false (macOS, ARM) vrne razlog platforma.
 */
export function oceniRacunalnik(d: Dejstva, imaIzvajalnik = true): Ocena {
  const g = namenskiGpu(d.gpu);
  let najboljsaHitrost = 0;
  let razlog: "presibak" | "ram" | "disk" = "presibak";
  const kandidati = MODELI.filter((m) => !m.preizkusni && m.parametri >= NAJMANJ_PARAMETROV).sort((a, b) => b.velikost - a.velikost);
  for (const m of kandidati) {
    const naGpu = g !== null && g.vram >= m.velikost * REZERVA_VRAM;
    const besedS = besedNaSekundo(m.velikost, naGpu ? PASOVNA_GPU : PASOVNA_CPU);
    najboljsaHitrost = Math.max(najboljsaHitrost, besedS);
    if (besedS < NAJMANJ_BESED_S) continue;
    if (!naGpu && d.ramProst < m.velikost + REZERVA_RAM) {
      razlog = "ram";
      continue;
    }
    const potrebnoDiska = m.velikost + REZERVA_DISK;
    if (d.disk < potrebnoDiska) {
      razlog = "disk";
      continue;
    }
    if (!imaIzvajalnik) break;
    return {
      zmore: true,
      model: m,
      pospesevanje: naGpu ? "vulkan" : "cpu",
      besedS,
      potrebnoDiska,
      besedilo: `Ta računalnik zmore model ${m.ime} (prenos ${gb(m.velikost)} GB, ocenjena hitrost ~${String(besedS).replace(".", ",")} besed/s${naGpu ? `, grafična kartica ${g!.ime}` : ", samo procesor"}). Natančno hitrost izmerim po namestitvi.`,
    };
  }
  if (!imaIzvajalnik) {
    return { zmore: false, razlog: "platforma", besedS: 0, besedilo: "Za ta sistem Lina lokalnih možganov ne zna namestiti sama (podprta sta Linux in Windows na x64)." };
  }
  const besedila: Record<typeof razlog, string> = {
    presibak: `Ta računalnik je za lokalne možgane prešibak: brez dovolj zmogljive grafične kartice bi Lina odgovarjala s približno ${String(najboljsaHitrost).replace(".", ",")} besedami na sekundo, za pogovor potrebuje vsaj ${NAJMANJ_BESED_S}. Priporočam oblak ali računalnik z grafično kartico z vsaj 6 GB pomnilnika.`,
    ram: "Ta računalnik ima premalo prostega pomnilnika za lokalne možgane. Zaprite druge programe ali uporabite oblak.",
    disk: "Na disku ni dovolj prostora za lokalne možgane. Sprostite prostor ali uporabite oblak.",
  };
  return { zmore: false, razlog, besedS: najboljsaHitrost, besedilo: besedila[razlog] };
}

// ---- Streznik ------------------------------------------------------------------------------------------------------------

export const ALIAS_MODELA = ALIAS_LOKALNIH;
export const PRIVZETA_VRATA_LOKALNI = 18_480;

/**
 * Argumenti llama-server (zastavice preverjene z `llama-server --help` izdaje b12843): samo 127.0.0.1, brez spletnega vmesnika,
 * brez /slots (ne kaze pozivov), brez omrezja (--offline), kljuc API iz datoteke (ne v ukazni vrstici), razmislek izklopljen
 * (Qwen3 je sklepalni model: brez tega odgovor porabi zetone za razmislek, glej lastni-streznik.ts).
 */
export function argumentiStreznika(v: { model: string; vrata: number; datotekaKljuca: string; niti: number; gpu: boolean }): string[] {
  if (!Number.isInteger(v.vrata) || v.vrata < 1024 || v.vrata > 65535) throw new Error("Neveljavna vrata.");
  const args = [
    "--host", "127.0.0.1",
    "--port", String(v.vrata),
    "-m", v.model,
    "-a", ALIAS_MODELA,
    "-c", "8192",
    "-np", "1",
    "-t", String(Math.max(1, Math.min(32, Math.floor(v.niti)))),
    "--no-webui",
    "--no-slots",
    "--offline",
    "--api-key-file", v.datotekaKljuca,
    "--reasoning-budget", "0",
    // Izmerjeno 29. 11. 2026 (pravi tek, Qwen3 0.6B): sam --reasoning-budget 0 razmisljanja ni izklopil (odgovor z »</think>«).
    "--chat-template-kwargs", '{"enable_thinking":false}',
    ...(v.gpu ? ["-ngl", "999"] : ["-ngl", "0"]),
  ];
  // Varovalo: streznik nikoli na vseh vmesnikih.
  if (args.some((a) => a === "0.0.0.0" || a === "::" || a === "[::]")) throw new Error("Strežnik sme poslušati samo na 127.0.0.1.");
  return args;
}

export function naslovLokalnih(vrata: number): string {
  return `http://127.0.0.1:${vrata}/v1`;
}

// ---- Klic v zivo ali samo povzetek (dodatek 8) --------------------------------------------------------------------------

/** Cilj zakasnitve obrata: do prve besede odgovora modela (ms), kot pri sedanji oblacni poti klica (ROK obrata ~1,5 s). */
export const CILJ_OBRATA_MS = 1500;

export type NacinKlica = { zivo: boolean; besedilo: string };

/**
 * Iz izmerjene zakasnitve obrata (ms do odgovora na kratek stavek klica) pove, ali lokalni mozgani zmorejo klic v zivo.
 * Ce ne: posteno pove in ponudi dve poti (lokalno samo povzetek po klicu, ali oblak za pogovor v zivo).
 */
export function nacinKlica(obratMs: number | null): NacinKlica {
  if (obratMs !== null && Number.isFinite(obratMs) && obratMs <= CILJ_OBRATA_MS) {
    return { zivo: true, besedilo: `Lokalni možgani odgovorijo v ${Math.round(obratMs)} ms, kar zadošča za klic v živo.` };
  }
  const koliko = obratMs === null || !Number.isFinite(obratMs) ? "ni bilo mogoče izmeriti" : `je ${(obratMs / 1000).toFixed(1).replace(".", ",")} s`;
  return {
    zivo: false,
    besedilo: `Odziv lokalnih možganov ${koliko}; za klic v živo je potrebno največ ${(CILJ_OBRATA_MS / 1000).toFixed(1).replace(".", ",")} s. Izberite: lokalno samo za povzetek in zapis klica po koncu, ali oblak za pogovor v živo.`,
  };
}

// ---- Predlog za zasebne podatke (tocka 4) ---------------------------------------------------------------------------------

/** Ce je zasebne podatke obdelal ponudnik v oblaku in ima lastnik lokalne mozgane, en stavek predloga; sicer null. */
export function predlogLokalnihZaZasebno(provider: string, lokalniNamesceni: boolean, jezik: string): string | null {
  if (provider === "custom" || !lokalniNamesceni) return null;
  return jezik === "sl"
    ? "Namig: za zasebne podatke lahko izberete lokalne možgane (Nastavitve → Možgani), da nič ne gre v oblak."
    : "Tip: for private data you can choose local brains (Settings → AI) so nothing goes to the cloud.";
}
