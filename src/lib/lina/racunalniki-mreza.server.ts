/**
 * Naloga 34 (vec racunalnikov) in Naloga 35 (sinhronizacija kljucev med vsemi racunalniki):
 * Upravljanje seznanjenih racunalnikov uporabnika, merjenje obremenitve, predaja nalog in usklajevanje kljucev.
 */

import { resolveDataDir, readJsonFile, writeJson } from "./store.server.ts";
import { obremenitevRacunalnika, type ObremenitevRacunalnika } from "./obremenitev.server.ts";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { request as httpRequest } from "node:http";
import { connect as tlsConnect } from "node:tls";
import { nizStanja } from "./kanal-claude.ts";
import { kljucReleja, type KljucReleja } from "./rele-lina.server.ts";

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
    razlog?: StanjeOddaljenega["razlog"];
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
    // slepi pregled #8: isti odtis v drugi obliki (dvopicja, velike crke) je isti racunalnik
    const odtis = normirajOdtis(r.odtis);
    const index = obstojeci.findIndex((x) => x.id === r.id || (r.odtis && (x.odtis === r.odtis || (odtis !== null && normirajOdtis(x.odtis) === odtis))));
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

/** Pot podpisane poizvedbe stanja na strezniku asistentke (asistent-streznik.server.ts `${POT}/stanje`). */
export const POT_STANJA = "/api/asistent/v1/stanje";
const NAJVEC_ODGOVOR_STANJA = 64 * 1024;

/**
 * Izid preverbe. `razlog` loci, kaj uporabnik vidi (naloga 96, R1-9a): prej je bila vsaka preverba »nedosegljiv«, ker je klic sel na
 * neobstojeco pot /stanje s sistemskimi korenskimi potrdili (samopodpisano potrdilo Line ni nikoli uspelo), odtis ni bil uporabljen.
 *  - odtis: odtis ni veljaven ali se ne ujema s potrdilom (zahteva NI poslana);
 *  - ni-dovoljenja: racunalnik odgovori s pravim potrdilom, a tega racunalnika nima na svojem seznamu naprav (403);
 *  - rele: samo prek Global Linka - preverba stanja prek releja med racunalniki ni izvedena, zato stanje ni znano (ne »nedosegljiv«).
 */
export type StanjeOddaljenega = {
  dosegljiv: boolean;
  razlog?: "brez-naslova" | "rele" | "odtis" | "nedosegljiv" | "ni-dovoljenja" | "odgovor";
  obremenitev5?: number;
  prostMb?: number;
  jedra?: number;
};

/** SHA-256 odtis potrdila: 64 hex znakov, dvopicja in velike crke dovoljene; drugo = null. */
export function normirajOdtis(o: unknown): string | null {
  if (typeof o !== "string") return null;
  const h = o.trim().replace(/:/g, "").toLowerCase();
  return /^[0-9a-f]{64}$/.test(h) ? h : null;
}

/**
 * Preveri obremenitev oddaljenega racunalnika prek podpisane poizvedbe POT_STANJA (kot telefon: niz nizStanja, podpis s kljucem tega
 * racunalnika - kljuc Line za rele, id iz kljuca). TLS je pripet na shranjeni odtis: potrdilo se preveri PRED pisanjem zahteve.
 */
export async function preveriStanjeOddaljenegaRacunalnika(
  r: SeznanjenRacunalnik,
  timeoutMs = 5000,
  odv: { dir?: string; kljuc?: KljucReleja } = {}
): Promise<StanjeOddaljenega> {
  if (!r.naslov) return { dosegljiv: false, razlog: r.releId ? "rele" : "brez-naslova" };
  const odtis = normirajOdtis(r.odtis);
  if (!odtis) return { dosegljiv: false, razlog: "odtis" };
  // slepi pregled #5: napaka lokalnega kljuca ne podre preverbe vseh racunalnikov
  const kljuc = odv.kljuc ?? (await kljucReleja(resolveDataDir(odv.dir)).catch(() => null));
  if (!kljuc) return { dosegljiv: false, razlog: "nedosegljiv" };
  const cas = Date.now();
  const enkratni = randomBytes(16).toString("base64url");
  const podpis = kljuc.podpisi(Buffer.from(nizStanja(kljuc.id, cas, enkratni), "utf8"));
  const poizvedba = new URLSearchParams({ posiljatelj: kljuc.id, cas: String(cas), enkratni, podpis }).toString();

  return new Promise((ok) => {
    let konec = false;
    const v = tlsConnect({ host: r.naslov!.replace(/^\[|\]$/g, ""), port: r.vrata || 8446, rejectUnauthorized: false, minVersion: "TLSv1.2" });
    const koncaj = (izid: StanjeOddaljenega) => {
      if (konec) return;
      konec = true;
      clearTimeout(rok);
      v.destroy();
      ok(izid);
    };
    const rok = setTimeout(() => koncaj({ dosegljiv: false, razlog: "nedosegljiv" }), timeoutMs);
    v.on("error", () => koncaj({ dosegljiv: false, razlog: "nedosegljiv" }));
    v.once("secureConnect", () => {
      // samopodpisano potrdilo: zaupa se samo pripetemu odtisu lista (primerjava v konstantnem casu), sicer se nic ne poslje
      const a = Buffer.from(String(v.getPeerCertificate()?.fingerprint256 ?? "").replace(/:/g, "").toLowerCase());
      const b = Buffer.from(odtis);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return koncaj({ dosegljiv: false, razlog: "odtis" });
      const z = httpRequest({ createConnection: () => v, method: "GET", path: `${POT_STANJA}?${poizvedba}`, headers: { accept: "application/json", host: "lina" } }, (res) => {
        const kosi: Buffer[] = [];
        let n = 0;
        res.on("data", (d: Buffer) => {
          n += d.length;
          if (n > NAJVEC_ODGOVOR_STANJA) return koncaj({ dosegljiv: false, razlog: "odgovor" });
          kosi.push(d);
        });
        res.on("error", () => koncaj({ dosegljiv: false, razlog: "nedosegljiv" }));
        res.on("end", () => {
          if (res.statusCode === 401 || res.statusCode === 403) return koncaj({ dosegljiv: false, razlog: "ni-dovoljenja" });
          let data: unknown = null;
          try { data = JSON.parse(Buffer.concat(kosi).toString("utf8")); } catch { data = null; }
          if (res.statusCode !== 200 || !data || typeof data !== "object") return koncaj({ dosegljiv: false, razlog: "odgovor" });
          const rac = (data as { racunalnik?: { obremenitev5?: unknown; prostMb?: unknown; jedra?: unknown } }).racunalnik;
          const st = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
          koncaj({ dosegljiv: true, obremenitev5: st(rac?.obremenitev5), prostMb: st(rac?.prostMb), jedra: st(rac?.jedra) });
        });
      });
      z.on("error", () => koncaj({ dosegljiv: false, razlog: "nedosegljiv" }));
      z.end();
    });
  });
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
    const st = await preveri(k, 5000, { dir });
    if (!st.dosegljiv) continue;
    // naloga 96: brez izmerjene obremenitve racunalnik ni »najmanj obremenjen« (prej je manjkajoca vrednost stela kot 0)
    if (st.obremenitev5 === undefined) continue;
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
