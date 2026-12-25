/**
 * NALOGA-77 (lastnik 29. 11. 2026): lokalni AI mozgani - ocena racunalnika, pripeti viri prenosa in argumenti streznika.
 * CISTA enota (brez omrezja, diska in procesov), da jo preizkus preveri za Linux in Windows z laznimi dejstvi.
 *
 * Viri (preverjeno 29. 11. 2026, metapodatki API GitHub in Hugging Face; vsote so iz teh metapodatkov, izvajalnik za Linux CPU
 * je bil tudi prenesen in vsota izmerjena s sha256sum):
 * - izvajalnik: llama.cpp (MIT, github.com/ggml-org/llama.cpp), izdaja b12843, llama-server; samo 127.0.0.1;
 * - modeli: Qwen3 GGUF (Apache-2.0, huggingface.co/Qwen), pripeta revizija repozitorija in SHA-256 datoteke.
 * Nikoli »latest«: novejse vire prinese nova Lina z novimi vsotami. Komentarji so brez sumnikov.
 */
import { ALIAS_LOKALNIH } from "./izbira-mozganov.ts";

export const IZDAJA_LLAMA = "b12843";
const OSNOVA_LLAMA = `https://github.com/ggml-org/llama.cpp/releases/download/${IZDAJA_LLAMA}/`;

export type Pospesevanje = "cpu" | "vulkan";
export type Izvajalnik = { datoteka: string; sha256: string; velikost: number; url: string; arhiv: "tar.gz" | "zip"; pospesevanje: Pospesevanje };

const IZVAJALNIKI: Record<string, Omit<Izvajalnik, "url">> = {
  "linux-x64-cpu": { datoteka: `llama-${IZDAJA_LLAMA}-bin-ubuntu-x64.tar.gz`, sha256: "742c6c06c363a6f58812d3bef9862a98d3c204ee167cc22edfaa9b1b9e9d386f", velikost: 23_590_717, arhiv: "tar.gz", pospesevanje: "cpu" },
  "linux-x64-vulkan": { datoteka: `llama-${IZDAJA_LLAMA}-bin-ubuntu-vulkan-x64.tar.gz`, sha256: "b33a0a9de135c41e980dc9d4247dc4e556d98578b6eb9bbd5e72fa8bb3903252", velikost: 37_393_580, arhiv: "tar.gz", pospesevanje: "vulkan" },
  "win32-x64-cpu": { datoteka: `llama-${IZDAJA_LLAMA}-bin-win-cpu-x64.zip`, sha256: "53cc9a5e7a796398a86b0665ff07a360735ad070ee13e4fdd69f68950ff1b44c", velikost: 25_413_702, arhiv: "zip", pospesevanje: "cpu" },
  "win32-x64-vulkan": { datoteka: `llama-${IZDAJA_LLAMA}-bin-win-vulkan-x64.zip`, sha256: "36c21a6f74695b573a9099cc78073d2b880e01c71faf43414c2bc3c1dea90826", velikost: 39_399_534, arhiv: "zip", pospesevanje: "vulkan" },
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
  { id: "qwen3-0.6b", ime: "Qwen3 0.6B", parametri: 0.6, repo: "Qwen/Qwen3-0.6B-GGUF", revizija: "23749fefcc72300e3a2ad315e1317431b06b590a", datoteka: "Qwen3-0.6B-Q8_0.gguf", sha256: "9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031", velikost: 639_446_688, preizkusni: true },
  { id: "qwen3-4b", ime: "Qwen3 4B", parametri: 4, repo: "Qwen/Qwen3-4B-GGUF", revizija: "bc640142c66e1fdd12af0bd68f40445458f3869b", datoteka: "Qwen3-4B-Q4_K_M.gguf", sha256: "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5", velikost: 2_497_280_256 },
  { id: "qwen3-8b", ime: "Qwen3 8B", parametri: 8, repo: "Qwen/Qwen3-8B-GGUF", revizija: "7c41481f57cb95916b40956ab2f0b139b296d974", datoteka: "Qwen3-8B-Q4_K_M.gguf", sha256: "d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785", velikost: 5_027_783_488 },
  { id: "qwen3-14b", ime: "Qwen3 14B", parametri: 14, repo: "Qwen/Qwen3-14B-GGUF", revizija: "530227a7d994db8eca5ab5ced2fb692b614357fd", datoteka: "Qwen3-14B-Q4_K_M.gguf", sha256: "500a8806e85ee9c83f3ae08420295592451379b4f8cf2d0f41c15dffeb6b81f0", velikost: 9_001_752_960 },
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
/** Okno (zetoni), s katerim Lina zazene lokalni model; po njem se meri tudi meja konteksta naloge (kontekst.server.ts). */
export const OKNO_LOKALNIH = 8192;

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
    "-c", String(OKNO_LOKALNIH),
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
