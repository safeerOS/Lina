/**
 * Naloga 34 (vec racunalnikov) in Naloga 35 (sinhronizacija kljucev med vsemi racunalniki):
 * Upravljanje seznanjenih racunalnikov uporabnika, merjenje obremenitve, predaja nalog in usklajevanje kljucev.
 */

import { resolveDataDir, readJsonFile, writeJson } from "./store.server.ts";
import { obremenitevRacunalnika, type ObremenitevRacunalnika } from "./obremenitev.server.ts";

export const DATOTEKA_MOJI_RACUNALNIKI = "moji-racunalniki.json";

export type SeznanjenRacunalnik = {
  id: string; // n-<16 hex>
  ime: string;
  odtis: string; // sha256 TLS cert fingerprint
  naslov?: string;
  vrata?: number;
  releId?: string;
  dovoliPredajo?: boolean;
  zadnjaSinhronizacija?: string;
  zadnjaObremenitev?: {
    obremenitev5?: number;
    prostMb?: number;
    jedra?: number;
    dosegljiv: boolean;
    preverjenoOb: string;
  };
};

export type StanjeMreze = {
  lokalni: ObremenitevRacunalnika;
  racunalniki: SeznanjenRacunalnik[];
};

export async function preberiSeznanjeneRacunalnike(dir?: string): Promise<SeznanjenRacunalnik[]> {
  const root = resolveDataDir(dir);
  const data = await readJsonFile<{ racunalniki?: SeznanjenRacunalnik[] }>(root, DATOTEKA_MOJI_RACUNALNIKI).catch(() => null);
  return Array.isArray(data?.racunalniki) ? data!.racunalniki : [];
}

export async function shraniSeznanjeneRacunalnike(racunalniki: SeznanjenRacunalnik[], dir?: string): Promise<void> {
  const root = resolveDataDir(dir);
  await writeJson(root, DATOTEKA_MOJI_RACUNALNIKI, { racunalniki });
}

const vrstaSeznama = new Map<string, Promise<unknown>>();

/**
 * Naloga 87 (R1-9b): branje-sprememba-zapis seznama zaporedno na mapo podatkov (dodaj, odstrani, zapis preverbe stanja). Prej je preverba
 * prebrala seznam, cakala do N x 5 s in prepisala celoto - hkrati dodan ali odstranjen racunalnik se je izgubil.
 */
export function posodobiRacunalnike(sprememba: (r: SeznanjenRacunalnik[]) => SeznanjenRacunalnik[], dir?: string): Promise<SeznanjenRacunalnik[]> {
  const root = resolveDataDir(dir);
  const delo = (vrstaSeznama.get(root) ?? Promise.resolve()).then(async () => {
    // slepi pregled popravkov #6: neberljiv ali pokvarjen seznam se pred zapisom NE bere kot prazen (zapis bi izbrisal vse racunalnike)
    const data = await readJsonFile<{ racunalniki?: SeznanjenRacunalnik[] }>(root, DATOTEKA_MOJI_RACUNALNIKI).catch(() => {
      throw new Error("Seznama racunalnikov ni mogoce prebrati; Lina ga ne prepise.");
    });
    // drugi krog #11: veljaven JSON napacne oblike ni prazen seznam
    if (data !== null && (typeof data !== "object" || Array.isArray(data) || (data.racunalniki !== undefined && !Array.isArray(data.racunalniki)))) {
      throw new Error("Seznam racunalnikov ni v pricakovani obliki; Lina ga ne prepise.");
    }
    const nov = sprememba(data?.racunalniki ?? []);
    await shraniSeznanjeneRacunalnike(nov, root);
    return nov;
  });
  vrstaSeznama.set(root, delo.catch(() => undefined));
  return delo;
}

export async function dodajAliPosodobiRacunalnik(
  r: Omit<SeznanjenRacunalnik, "zadnjaSinhronizacija" | "zadnjaObremenitev">,
  dir?: string
): Promise<SeznanjenRacunalnik[]> {
  // naloga 38: naslov gre v URL https://<naslov>:<vrata>/ - samo ime gostitelja ali IP (brez /, @, ?, #, presledkov), releId samo znaki id
  if (r.naslov !== undefined && r.naslov !== "" && !/^(?:[A-Za-z0-9-]{1,63}\.)*[A-Za-z0-9-]{1,63}$|^\[[0-9A-Fa-f:.]+\]$/.test(r.naslov)) {
    throw new Error("Neveljaven naslov racunalnika (dovoljeno: ime gostitelja ali IP).");
  }
  if (r.releId !== undefined && r.releId !== "" && !/^[A-Za-z0-9_-]{4,128}$/.test(r.releId)) throw new Error("Neveljaven id releja.");
  return posodobiRacunalnike((obstojeci) => {
    const index = obstojeci.findIndex((x) => x.id === r.id || (r.odtis && x.odtis === r.odtis));
    const posodobljen: SeznanjenRacunalnik = {
      ...r,
      vrata: r.vrata && r.vrata >= 1024 && r.vrata <= 65535 ? r.vrata : 8446,
      dovoliPredajo: r.dovoliPredajo !== false,
    };

    if (index >= 0) {
      obstojeci[index] = { ...obstojeci[index], ...posodobljen };
    } else {
      obstojeci.push(posodobljen);
    }
    return obstojeci;
  }, dir);
}

export async function odstraniRacunalnik(id: string, dir?: string): Promise<SeznanjenRacunalnik[]> {
  return posodobiRacunalnike((obstojeci) => obstojeci.filter((x) => x.id !== id && x.odtis !== id), dir);
}

/**
 * Preveri obremenitev oddaljenega racunalnika prek podpisanega /stanje.
 */
export async function preveriStanjeOddaljenegaRacunalnika(
  r: SeznanjenRacunalnik,
  timeoutMs = 5000
): Promise<{ dosegljiv: boolean; obremenitev5?: number; prostMb?: number; jedra?: number }> {
  if (!r.naslov && !r.releId) return { dosegljiv: false };
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = r.naslov ? `https://${r.naslov}:${r.vrata || 8446}/stanje` : `https://link.safeer.si/rele/${r.releId}/stanje`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    }).catch(() => null);

    if (!res || !res.ok) return { dosegljiv: false };
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return { dosegljiv: false };

    const rac = (data as { racunalnik?: { obremenitev5?: number; prostMb?: number; jedra?: number } }).racunalnik;
    return {
      dosegljiv: true,
      obremenitev5: typeof rac?.obremenitev5 === "number" ? rac.obremenitev5 : undefined,
      prostMb: typeof rac?.prostMb === "number" ? rac.prostMb : undefined,
      jedra: typeof rac?.jedra === "number" ? rac.jedra : undefined,
    };
  } catch {
    return { dosegljiv: false };
  } finally {
    clearTimeout(t);
  }
}

/**
 * Razdelitev dela (Naloga 34, tocka 3 in 4):
 * Ce je lokalni racunalnik preobremenjen (load na jedro > 1.25 ali obremenitev5 >= 5),
 * poisce najmanj obremenjen oddaljen racunalnik z dovoljenjem za predajo in vsaj 1500 MB prostega RAM-a.
 */
export async function izberiRacunalnikZaNalogo(
  dir?: string,
  odv: {
    lokalnaObremenitev?: () => ObremenitevRacunalnika;
    preveriOddaljenega?: typeof preveriStanjeOddaljenegaRacunalnika;
  } = {}
): Promise<{ cilj: "lokalno" | "oddaljeno"; racunalnik?: SeznanjenRacunalnik; razlog: string }> {
  const lokalni = (odv.lokalnaObremenitev ?? obremenitevRacunalnika)();
  const jedra = lokalni.jedra ?? 1;
  const load = lokalni.obremenitev5 ?? 0;
  const loadNaJedro = load / jedra;

  // Prag: 1.25 na jedro ali >= 5
  const preobremenjen = loadNaJedro > 1.25 || load >= 5.0;

  if (!preobremenjen) {
    return { cilj: "lokalno", razlog: `Lokalni racunalnik je primerno razbremenjen (obremenitev ${load} na ${jedra} jeder).` };
  }

  const racunalniki = await preberiSeznanjeneRacunalnike(dir);
  const kandidati = racunalniki.filter((r) => r.dovoliPredajo !== false);

  if (kandidati.length === 0) {
    return { cilj: "lokalno", razlog: "Lokalni racunalnik je obremenjen, vendar ni drugih seznanjenih racunalnikov z dovoljenjem za predajo." };
  }

  let najboljsi: SeznanjenRacunalnik | null = null;
  let najmanjsiLoadNaJedro = Infinity;

  const preveri = odv.preveriOddaljenega ?? preveriStanjeOddaljenegaRacunalnika;

  for (const k of kandidati) {
    const st = await preveri(k);
    if (!st.dosegljiv) continue;
    if (st.prostMb !== undefined && st.prostMb < 1500) continue; // Premalo prostega RAM-a

    const kJedra = st.jedra ?? 1;
    const kLoad = st.obremenitev5 ?? 0;
    const kLoadNaJedro = kLoad / kJedra;

    if (kLoadNaJedro < najmanjsiLoadNaJedro && kLoadNaJedro < loadNaJedro) {
      najmanjsiLoadNaJedro = kLoadNaJedro;
      najboljsi = k;
    }
  }

  if (najboljsi) {
    return {
      cilj: "oddaljeno",
      racunalnik: najboljsi,
      razlog: `Predaja naloge na razbremenjen racunalnik ${najboljsi.ime} (obremenitev ${najmanjsiLoadNaJedro.toFixed(2)}/jedro).`,
    };
  }

  return { cilj: "lokalno", razlog: "Vsi oddaljeni racunalniki so nedosegljivi ali bolj obremenjeni kot lokalni." };
}

/**
 * Usklajevanje kljucev med racunalniki (Naloga 35, tocka 4).
 * Poveze se z vsakim seznanjenim racunalnikom in izvede varno izmenjavo kljucev.
 */
export async function uskladiKljuceZDrugimiRacunalniki(
  dir?: string,
  odv: {
    izmenjava?: (r: SeznanjenRacunalnik) => Promise<boolean>;
  } = {}
): Promise<{ uspesni: string[]; neuspesni: string[] }> {
  const racunalniki = await preberiSeznanjeneRacunalnike(dir);
  const uspesni: string[] = [];
  const neuspesni: string[] = [];

  for (const r of racunalniki) {
    try {
      let ok = false;
      if (odv.izmenjava) {
        ok = await odv.izmenjava(r);
      } else {
        // naloga 38: prava izmenjava kljucev (podpisana, z odtisom) tu ni izvedena - odgovor streznika (tudi 404) NI uskladitev;
        // brez izmenjave ne trdimo uspeha (prej ok = !!res in zadnjaSinhronizacija = zdaj)
        ok = false;
      }

      if (ok) {
        uspesni.push(r.ime || r.id);
        r.zadnjaSinhronizacija = new Date().toISOString();
      } else {
        neuspesni.push(r.ime || r.id);
      }
    } catch {
      neuspesni.push(r.ime || r.id);
    }
  }

  await shraniSeznanjeneRacunalnike(racunalniki, dir);
  return { uspesni, neuspesni };
}
