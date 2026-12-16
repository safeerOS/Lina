/**
 * Naloga 34 (vec racunalnikov) in Naloga 35 (sinhronizacija kljucev med vsemi racunalniki):
 * Upravljanje seznanjenih racunalnikov uporabnika, merjenje obremenitve, predaja nalog in usklajevanje kljucev.
 */

import { resolveDataDir, readJsonFile, writeJson } from "./store.server.ts";
import { obremenitevRacunalnika, type ObremenitevRacunalnika } from "./obremenitev.server.ts";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { request as httpRequest } from "node:http";
import { connect as tlsConnect } from "node:tls";
import { isIP } from "node:net";
import { idIzKljuca, idPripadaKljucu, nizOdstranitveRacunalnika, nizPotrditveRacunalnika, nizSeznanitveRacunalnika, nizStanja, praviUnicode, preveriPodpisNaprave, veljavenKljucNaprave } from "./kanal-claude.ts";
import { kljucReleja, type KljucReleja } from "./rele-lina.server.ts";

export const DATOTEKA_MOJI_RACUNALNIKI = "moji-racunalniki.json";

export type SeznanjenRacunalnik = {
  id: string; // n-<16 hex>
  ime: string;
  odtis: string; // sha256 TLS cert fingerprint
  /**
   * NALOGA-102: javni kljuc drugega racunalnika (base64 SPKI, EC P-256), zapisan SAMO ob obojestranski seznanitvi s kodo. Z njim ta
   * racunalnik sprejme podpisano poizvedbo /stanje in prosnjo za odstranitev - nic drugega (ni na seznamu naprav telefona). Brez kljuca
   * je racunalnik »Ni seznanjen« (drug racunalnik tega ne pozna, zato bi bila vsaka preverba zavrnjena).
   */
  kljuc?: string;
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

// NALOGA-102: kot stanje asistentke (asistent-telefon.server.ts, Symbol.for na globalThis) - modul se lahko nalozi vec kot enkrat
// (strezniske funkcije prek dinamicnega uvoza, streznik asistentke staticno); vrsta in odprte kode morajo biti ene za proces
const SKUPNO = globalThis as { [k: symbol]: unknown };
const vrstaSeznama = (SKUPNO[Symbol.for("lina.racunalniki.vrsta")] ??= new Map<string, Promise<unknown>>()) as Map<string, Promise<unknown>>;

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
/** NALOGA-102: seznanitev in odstranitev med racunalniki (samo domace omrezje, ni v POTI_ODDALJENO). */
export const POT_SEZNANI_RACUNALNIK = "/api/asistent/v1/racunalnik/seznani";
export const POT_ODSTRANI_RACUNALNIK = "/api/asistent/v1/racunalnik/odstrani";
const NAJVEC_ODGOVOR_STANJA = 64 * 1024;

/**
 * Izid preverbe. `razlog` loci, kaj uporabnik vidi (naloga 96, R1-9a): prej je bila vsaka preverba »nedosegljiv«, ker je klic sel na
 * neobstojeco pot /stanje s sistemskimi korenskimi potrdili (samopodpisano potrdilo Line ni nikoli uspelo), odtis ni bil uporabljen.
 *  - ni-seznanjen (NALOGA-102): seznanitve s kodo ni (zapis brez kljuca) ali je drug racunalnik ta racunalnik odstranil (403 ni_seznanjen);
 *  - odtis: odtis ni veljaven ali se ne ujema s potrdilom (zahteva NI poslana);
 *  - ni-dovoljenja: racunalnik nas pozna, a je podpis zavrnil (ura se razlikuje za vec kot 2 min, ponovljen niz, podpis pred zagonom);
 *  - rele: samo prek Global Linka - preverba stanja prek releja med racunalniki ni izvedena, zato stanje ni znano (ne »nedosegljiv«).
 */
export type StanjeOddaljenega = {
  dosegljiv: boolean;
  razlog?: "brez-naslova" | "rele" | "odtis" | "nedosegljiv" | "ni-dovoljenja" | "ni-seznanjen" | "odgovor";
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

type IzidPripete = { status: number; data: unknown } | { napaka: "odtis" | "nedosegljiv" | "odgovor" };

/**
 * En zahtevek na streznik asistentke drugega racunalnika. TLS je pripet na odtis lista (samopodpisano potrdilo): potrdilo se primerja v
 * konstantnem casu PRED pisanjem zahteve, ob neujemanju ne odide nic. Odgovor najvec 64 KiB, rok skupaj za povezavo in odgovor.
 */
function pripetaZahteva(cilj: { naslov: string; vrata?: number }, odtis: string, metoda: "GET" | "POST", pot: string, telo: unknown, timeoutMs: number): Promise<IzidPripete> {
  return new Promise((ok) => {
    let konec = false;
    // Pripenjanje po odtisu (docs/VARNOSTNE-ODLOCITVE.md, tocka 1): odtis se preveri pred prvim write.
    const v = tlsConnect({ host: cilj.naslov.replace(/^\[|\]$/g, ""), port: cilj.vrata || 8446, rejectUnauthorized: false, minVersion: "TLSv1.2" });
    const koncaj = (izid: IzidPripete) => {
      if (konec) return;
      konec = true;
      clearTimeout(rok);
      v.destroy();
      ok(izid);
    };
    const rok = setTimeout(() => koncaj({ napaka: "nedosegljiv" }), timeoutMs);
    v.on("error", () => koncaj({ napaka: "nedosegljiv" }));
    v.once("secureConnect", () => {
      // samopodpisano potrdilo: zaupa se samo pripetemu odtisu lista (primerjava v konstantnem casu), sicer se nic ne poslje
      const a = Buffer.from(String(v.getPeerCertificate()?.fingerprint256 ?? "").replace(/:/g, "").toLowerCase());
      const b = Buffer.from(odtis);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return koncaj({ napaka: "odtis" });
      const vsebina = telo === undefined ? null : Buffer.from(JSON.stringify(telo), "utf8");
      const glave: Record<string, string | number> = { accept: "application/json", host: "lina" };
      if (vsebina) { glave["content-type"] = "application/json"; glave["content-length"] = vsebina.length; }
      const z = httpRequest({ createConnection: () => v, method: metoda, path: pot, headers: glave }, (res) => {
        const kosi: Buffer[] = [];
        let n = 0;
        res.on("data", (d: Buffer) => {
          n += d.length;
          if (n > NAJVEC_ODGOVOR_STANJA) return koncaj({ napaka: "odgovor" });
          kosi.push(d);
        });
        res.on("error", () => koncaj({ napaka: "nedosegljiv" }));
        res.on("end", () => {
          let data: unknown = null;
          try { data = JSON.parse(Buffer.concat(kosi).toString("utf8")); } catch { data = null; }
          koncaj({ status: res.statusCode ?? 0, data });
        });
      });
      z.on("error", () => koncaj({ napaka: "nedosegljiv" }));
      z.end(vsebina ?? undefined);
    });
  });
}

const kodaNapake = (data: unknown) => (data && typeof data === "object" ? (data as { napaka?: unknown }).napaka : undefined);

/**
 * Preveri obremenitev oddaljenega racunalnika prek podpisane poizvedbe POT_STANJA (kot telefon: niz nizStanja, podpis s kljucem tega
 * racunalnika - kljuc Line za rele, id iz kljuca). TLS je pripet na shranjeni odtis: potrdilo se preveri PRED pisanjem zahteve.
 * NALOGA-102: brez seznanitve (ni kljuca drugega racunalnika) ni omrezja - drug racunalnik nas ne pozna, izid je »ni-seznanjen«.
 */
export async function preveriStanjeOddaljenegaRacunalnika(
  r: SeznanjenRacunalnik,
  timeoutMs = 5000,
  odv: { dir?: string; kljuc?: KljucReleja } = {}
): Promise<StanjeOddaljenega> {
  if (!r.kljuc) return { dosegljiv: false, razlog: "ni-seznanjen" };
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
  const izid = await pripetaZahteva({ naslov: r.naslov, vrata: r.vrata }, odtis, "GET", `${POT_STANJA}?${poizvedba}`, undefined, timeoutMs);
  if ("napaka" in izid) return { dosegljiv: false, razlog: izid.napaka };
  if (izid.status === 403 && kodaNapake(izid.data) === "ni_seznanjen") return { dosegljiv: false, razlog: "ni-seznanjen" };
  if (izid.status === 401 || izid.status === 403) return { dosegljiv: false, razlog: "ni-dovoljenja" };
  if (izid.status !== 200 || !izid.data || typeof izid.data !== "object") return { dosegljiv: false, razlog: "odgovor" };
  const rac = (izid.data as { racunalnik?: { obremenitev5?: unknown; prostMb?: unknown; jedra?: unknown } }).racunalnik;
  const st = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
  return { dosegljiv: true, obremenitev5: st(rac?.obremenitev5), prostMb: st(rac?.prostMb), jedra: st(rac?.jedra) };
}

// ------------------------------------------------------------------ NALOGA-102: seznanitev racunalnik <-> racunalnik

/** Koda velja 10 min in samo enkrat; na mapo podatkov je odprta najvec ena (nova koda zamenja staro). */
export const ROK_KODE_RACUNALNIKA_MS = 10 * 60_000;
const PREDPONA_KODE = "lina-racunalnik-1.";
const KODA_RAC = /^[A-Za-z0-9_-]{22}$/;
const odprteKode = (SKUPNO[Symbol.for("lina.racunalniki.kode")] ??= new Map<string, { koda: string; do: number }>()) as Map<string, { koda: string; do: number }>;

export type PodatkiKode = { naslov: string; vrata: number; odtis: string; koda: string };

/** Naslov v kodi: ime gostitelja ali IP (kot dodajAliPosodobiRacunalnik), IPv6 v oglatih oklepajih. */
const NASLOV = /^(?:[A-Za-z0-9-]{1,63}\.)*[A-Za-z0-9-]{1,63}$|^\[[0-9A-Fa-f:.]+\]$/;

/**
 * NALOGA-112: IPv6 z zono (fe80::1%eth0, na Windows fe80::1%12) ali naslov na povezavi (fe80::/10, brez zone ga ni mogoce doseci).
 * Lina takih naslovov ne podpira (v URL in seznam gre samo ime ali IP); uporabnik dobi posteno sporocilo namesto »koda zavrnjena«.
 */
export function naslovZZono(naslov: unknown): boolean {
  if (typeof naslov !== "string") return false;
  const s = naslov.trim().replace(/^\[|\]$/g, "");
  return s.includes("%") || /^fe[89ab][0-9a-f]:/i.test(s);
}

/**
 * NALOGA-112: naslov v obliki seznama - IPv4, [IPv6] (male crke) ali ime gostitelja; drugo je null. Slepi pregled 112 #2: »192.168.1.5:8446«
 * ni IPv6 (prej so ga oklepaji spremenili v »[192.168.1.5:8446]«, ki ga je regex sprejel).
 */
export function normirajNaslov(naslov: string): string | null {
  const s = naslov.trim();
  const gol = s.startsWith("[") && s.endsWith("]") ? s.slice(1, -1) : s;
  if (isIP(gol) === 6) return gol === "::" ? null : `[${gol.toLowerCase()}]`;
  if (gol !== s) return null;
  // drugi krog 112 #5: ime iz samih stevilskih delov (010.0.0.1, 127.1, 2130706433, 0x7f.1) razresevalnik bere kot IPv4 - samo pravi IPv4
  // brez vodilnih nicel (kot zasebenNaslov); 0.0.0.0 ni naslov drugega racunalnika
  if (/^(?:0x[0-9a-f]*|\d+)(?:\.(?:0x[0-9a-f]*|\d+))*\.?$/i.test(s)) return isIP(s) === 4 && !s.split(".").some((d) => d.length > 1 && d.startsWith("0")) && s !== "0.0.0.0" ? s : null;
  return /^(?:[A-Za-z0-9-]{1,63}\.)*[A-Za-z0-9-]{1,63}$/.test(s) ? s : null;
}

/** NALOGA-112: razlog, zakaj naslov ni sprejet (null = sprejet): »zona« (glej naslovZZono) ali »naslov«. */
export function razlogNaslova(naslov: string): "zona" | "naslov" | null {
  if (naslovZZono(naslov)) return "zona";
  return normirajNaslov(naslov) ? null : "naslov";
}

const jeIp = (n: string) => isIP(n.replace(/^\[|\]$/g, "")) !== 0;
const preverbeNaslovov = (SKUPNO[Symbol.for("lina.racunalniki.preverbeNaslovov")] ??= new Set<string>()) as Set<string>;
/** Slepi pregled 112 #5: koncana preverba kandidata iz zahteve (uspela ali ne) se za isti par id + naslov ne ponovi 5 min. */
const nedavnePreverbe = (SKUPNO[Symbol.for("lina.racunalniki.nedavnePreverbe")] ??= new Map<string, number>()) as Map<string, number>;
export const PREMOR_PREVERBE_NASLOVA_MS = 5 * 60_000;

export type IzidNovegaNaslova = "posodobljeno" | "enak" | "zona" | "naslov" | "ni-seznanjen" | "v-teku" | Exclude<StanjeOddaljenega["razlog"], undefined>;

/**
 * NALOGA-112 (DHCP): seznanjen racunalnik je morda na novem naslovu. Zaupanje sta pripet odtis potrdila in kljuc, zapisana ob seznanitvi;
 * kandidat se zapise SAMO, ce na njem odgovori isti racunalnik (TLS pripet na shranjeni odtis IN podpisana poizvedba /stanje, ki jo drugi
 * racunalnik sprejme). Brez nove seznanitve.
 *  - vir »zahteva«: naslov vticnice podpisane zahteve /stanje tega racunalnika (asistent-streznik.server.ts). Slepi pregled 112 #1: odtis
 *    na kandidatu ne dokaze, da je racunalnik NA kandidatu - posrednik na poti ali kompromitiran seznanjen racunalnik lahko podpisano
 *    zahtevo ponovi s svojega naslova in promet prenese do pravega racunalnika. Zato se zapisan naslov zamenja samo, ce na STAREM naslovu
 *    isti racunalnik ne odgovori vec (DHCP: star naslov je mrtev). Samo IP; ime gostitelja, ki ga je izbral lastnik, in vnos brez naslova
 *    (samo rele) ostaneta. Najvec ena preverba hkrati na racunalnik in premor PREMOR_PREVERBE_NASLOVA_MS za isti kandidat.
 *  - vir »lastnik«: naslov, ki ga je vpisal lastnik (ime ali IP); preveri se vedno, tudi ce je enak zapisanemu.
 * Zapis gre skozi zaporedno vrsto in zamenja naslov samo, ce je vnos se tak, kot je bil ob preverbi (id, kljuc, odtis, naslov, vrata).
 */
export async function preveriNovNaslovRacunalnika(
  id: string,
  kandidat: string,
  odv: { dir?: string; kljuc?: KljucReleja; timeoutMs?: number; vir: "zahteva" | "lastnik"; zdaj?: () => number; dnevnik?: (s: string) => void }
): Promise<IzidNovegaNaslova> {
  const vhod = kandidat.trim().replace(/^::ffff:(?=\d+\.)/i, "");
  const razlog = razlogNaslova(vhod);
  if (razlog) return razlog;
  const n = normirajNaslov(vhod)!;
  const zahteva = odv.vir === "zahteva";
  if (zahteva && !jeIp(n)) return "naslov";
  const r = (await preberiSeznanjeneRacunalnike(odv.dir)).find((x) => x.id === id);
  if (!r?.kljuc) return "ni-seznanjen";
  const zdaj = odv.zdaj ?? Date.now;
  const kljucVrste = `${resolveDataDir(odv.dir)}\n${id}`;
  if (zahteva) {
    if (!r.naslov || r.naslov === n || !jeIp(r.naslov)) return "enak";
    const nedavno = nedavnePreverbe.get(`${kljucVrste}\n${n}`);
    if (nedavno !== undefined && zdaj() < nedavno) return "v-teku";
    if (preverbeNaslovov.has(kljucVrste)) return "v-teku";
    preverbeNaslovov.add(kljucVrste);
  }
  try {
    if (zahteva) {
      for (const [k, d] of nedavnePreverbe) if (d <= zdaj()) nedavnePreverbe.delete(k);
      if (nedavnePreverbe.size > 256) nedavnePreverbe.clear();
      nedavnePreverbe.set(`${kljucVrste}\n${n}`, zdaj() + PREMOR_PREVERBE_NASLOVA_MS);
      const staro = await preveriStanjeOddaljenegaRacunalnika(r, odv.timeoutMs ?? 5000, odv);
      if (staro.dosegljiv) return "enak";
    }
    const st = await preveriStanjeOddaljenegaRacunalnika({ ...r, naslov: n }, odv.timeoutMs ?? 5000, odv);
    if (!st.dosegljiv) return st.razlog ?? "nedosegljiv";
    const preverjenoOb = new Date(zdaj()).toISOString();
    let zapisan = false;
    let seSeznanjen = false;
    await posodobiRacunalnike((sez) => sez.map((x) => {
      if (x.id === r.id && x.kljuc) seSeznanjen = true;
      // slepi pregled 112 #3: vmes spremenjen naslov ali vrata (lastnik, druga preverba) ostane - preverjena je bila stara kombinacija
      if (x.id !== r.id || x.kljuc !== r.kljuc || x.odtis !== r.odtis || x.naslov !== r.naslov || x.vrata !== r.vrata) return x;
      zapisan = true;
      return { ...x, naslov: n, zadnjaObremenitev: { ...st, preverjenoOb } };
    }), odv.dir);
    if (zapisan && r.naslov !== n) odv.dnevnik?.(`racunalnik ${id}: nov naslov ${n} (prej ${r.naslov ?? "-"}, vir ${odv.vir}, isti odtis)`);
    // vnos se je vmes spremenil, racunalnik pa je se seznanjen (druga preverba je bila hitrejsa)
    return zapisan ? "posodobljeno" : seSeznanjen ? "v-teku" : "ni-seznanjen";
  } finally {
    if (zahteva) preverbeNaslovov.delete(kljucVrste);
  }
}

/**
 * Lastnik na racunalniku B odpre kodo za seznanitev drugega racunalnika: niz za kopiranje (naslov, vrata, odtis potrdila B, enkratna
 * koda 128 bitov). Kdor ima niz, se lahko v roku ENKRAT seznani - zato ga prikaze samo lastnik in velja 10 min.
 */
export function odpriKodoRacunalnika(root: string, streznik: { naslov: string; vrata: number; odtis: string }, zdaj = Date.now()): { niz: string; do: number } {
  const odtis = normirajOdtis(streznik.odtis);
  // NALOGA-112: naslov z zono gre v kodo samo, ce ga drug racunalnik lahko uporabi - ne more; posteno sporocilo namesto splosne napake
  if (naslovZZono(streznik.naslov)) throw new NapakaSeznanitveRacunalnika("zona", "Naslov z zono ni podprt.");
  const naslov = normirajNaslov(streznik.naslov);
  if (!odtis || !naslov || !Number.isInteger(streznik.vrata) || streznik.vrata < 1 || streznik.vrata > 65535) {
    throw new Error("Streznik asistentke na tem racunalniku ne tece ali nima veljavnega naslova.");
  }
  const koda = randomBytes(16).toString("base64url");
  const doCasa = zdaj + ROK_KODE_RACUNALNIKA_MS;
  odprteKode.set(resolveDataDir(root), { koda, do: doCasa });
  const niz = PREDPONA_KODE + Buffer.from(JSON.stringify({ n: naslov, v: streznik.vrata, o: odtis, k: koda }), "utf8").toString("base64url");
  return { niz, do: doCasa };
}

/** Razbere niz kode; vse, kar ni tocno take oblike, je null (niz pride od uporabnika, lahko je karkoli). */
export function razberiKodoRacunalnika(niz: unknown): PodatkiKode | null {
  if (typeof niz !== "string") return null;
  const s = niz.trim();
  if (!s.startsWith(PREDPONA_KODE) || s.length > 600) return null;
  let p: unknown;
  try { p = JSON.parse(Buffer.from(s.slice(PREDPONA_KODE.length), "base64url").toString("utf8")); } catch { return null; }
  const x = p as { n?: unknown; v?: unknown; o?: unknown; k?: unknown } | null;
  // drugi krog 112 #2: ista normizacija kot rocni vnos in nov naslov ([192.168.1.5], [::], velike crke IPv6)
  if (!x || typeof x !== "object" || typeof x.n !== "string" || !NASLOV.test(x.n) || normirajNaslov(x.n) !== x.n) return null;
  if (!Number.isInteger(x.v) || (x.v as number) < 1 || (x.v as number) > 65535) return null;
  const odtis = normirajOdtis(x.o);
  if (!odtis || typeof x.k !== "string" || !KODA_RAC.test(x.k)) return null;
  return { naslov: x.n, vrata: x.v as number, odtis, koda: x.k };
}

/** NALOGA-112: samo naslov iz niza kode (za sporocilo o zoni), brez preverb; vse drugo je null. */
function razberiNaslovKode(niz: unknown): string | null {
  if (typeof niz !== "string" || !niz.trim().startsWith(PREDPONA_KODE) || niz.length > 600) return null;
  try {
    const p = JSON.parse(Buffer.from(niz.trim().slice(PREDPONA_KODE.length), "base64url").toString("utf8")) as { n?: unknown } | null;
    return p && typeof p === "object" && typeof p.n === "string" ? p.n : null;
  } catch { return null; }
}

/** Drugi krog 102 #3: zapis po porabi ni uspel - ista koda (ce se ni nova) spet velja do svojega roka. */
export function vrniKodoRacunalnika(root: string, koda: string, doCasa: number): void {
  const kljuc = resolveDataDir(root);
  if (!odprteKode.has(kljuc)) odprteKode.set(kljuc, { koda, do: doCasa });
}

/** Rok odprte kode (za vrniKodoRacunalnika); null = ni odprte kode. */
export function rokKodeRacunalnika(root: string): number | null {
  return odprteKode.get(resolveDataDir(root))?.do ?? null;
}

/** Porabi kodo (konstanten cas, enkratno, v roku). Klice se SINHRONO takoj po preverbi podpisa - dve hkratni prijavi: uspe ena. */
export function porabiKodoRacunalnika(root: string, koda: unknown, zdaj = Date.now()): boolean {
  const kljuc = resolveDataDir(root);
  const o = odprteKode.get(kljuc);
  if (!o || typeof koda !== "string") return false;
  if (zdaj > o.do) { odprteKode.delete(kljuc); return false; }
  const a = Buffer.from(koda);
  const b = Buffer.from(o.koda);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  odprteKode.delete(kljuc);
  return true;
}

/** Ali je koda odprta (za sprejem: preverba pred podpisom ne porabi kode; porabi jo sele porabiKodoRacunalnika). */
export function kodaRacunalnikaOdprta(root: string, zdaj = Date.now()): boolean {
  const o = odprteKode.get(resolveDataDir(root));
  return !!o && zdaj <= o.do;
}

/** Kljuc seznanjenega racunalnika za id (streznik z njim preveri /stanje in /racunalnik/odstrani); samo zapis s kljucem, ki pripada id. */
export async function kljucSeznanjenegaRacunalnika(id: string, dir?: string): Promise<string | undefined> {
  // slepi pregled 102 #5: neberljiv ali pokvarjen seznam NI »ni seznanjen« (napaka gre naprej; streznik odgovori 503, ne 403)
  const data = await readJsonFile<{ racunalniki?: unknown }>(resolveDataDir(dir), DATOTEKA_MOJI_RACUNALNIKI);
  if (data !== null && (typeof data !== "object" || Array.isArray(data) || (data.racunalniki !== undefined && !Array.isArray(data.racunalniki)))) {
    throw new Error("Seznam racunalnikov ni v pricakovani obliki.");
  }
  const sez = (data?.racunalniki ?? []) as SeznanjenRacunalnik[];
  const r = sez.find((x) => x && x.id === id && typeof x.kljuc === "string");
  return r?.kljuc && idPripadaKljucu(id, r.kljuc) ? r.kljuc : undefined;
}

/**
 * Zapis racunalnika po seznanitvi s kodo (obe strani). Slepi pregled 102 #3: NE po odtisu kot dodajAliPosodobiRacunalnik - imetnik kode
 * bi z odtisom drugega seznanjenega racunalnika prepisal njegov vnos. Zamenja se samo vnos z istim id-jem in rocno dodan vnos BREZ kljuca
 * z istim odtisom (prej dodan isti racunalnik); stara meritev se ne prenese (nova seznanitev nima starega »razloga« ali obremenitve).
 */
export async function zapisiSeznanjenRacunalnik(
  r: Required<Pick<SeznanjenRacunalnik, "id" | "ime" | "odtis" | "naslov" | "vrata" | "kljuc">>,
  dir?: string
): Promise<SeznanjenRacunalnik[]> {
  if (!NASLOV.test(r.naslov) || normirajNaslov(r.naslov) !== r.naslov) throw new Error("Neveljaven naslov racunalnika.");
  return posodobiRacunalnike((obstojeci) => {
    const jeStari = (x: SeznanjenRacunalnik) => x.id === r.id || (!x.kljuc && normirajOdtis(x.odtis) === r.odtis);
    // drugi krog 102 #1: lastnikova izbira (predaja, id releja) zamenjanega vnosa ostane; meritev in sinhronizacija ne
    const stari = obstojeci.find((x) => x.id === r.id) ?? obstojeci.find(jeStari);
    const ostali = obstojeci.filter((x) => !jeStari(x));
    return [...ostali, { ...r, dovoliPredajo: stari?.dovoliPredajo !== false, ...(stari?.releId ? { releId: stari.releId } : {}) }];
  }, dir);
}

export class NapakaSeznanitveRacunalnika extends Error {
  readonly razlog: "koda" | "odtis" | "nedosegljiv" | "zavrnjeno" | "odgovor" | "kljuc" | "zona";
  constructor(razlog: NapakaSeznanitveRacunalnika["razlog"], sporocilo: string) {
    super(sporocilo);
    this.razlog = razlog;
  }
}

/**
 * Racunalnik A (lastnik je prilepil kodo B): podpisana prijava na B po pripetem TLS (odtis iz kode, nikoli iz povezave). B ob uspehu
 * zapise A s kljucem in vrne svoj kljuc s podpisom; A preveri, da kljuc pripada id-ju in da je podpis veljaven, nato zapise B.
 * `lastni`: odtis in vrata streznika asistentke TEGA racunalnika (B ju potrebuje za preverbo stanja A).
 */
export async function seznaniZRacunalnikom(
  niz: unknown,
  lastni: { odtis: string; vrata: number; ime: string },
  odv: { dir?: string; kljuc?: KljucReleja; timeoutMs?: number } = {}
): Promise<SeznanjenRacunalnik[]> {
  const k = razberiKodoRacunalnika(niz);
  if (!k) {
    // NALOGA-112: koda z naslovom z zono je oblikovno prava, a naslova Lina ne podpira - ne »koda ni prava«
    if (naslovZZono(razberiNaslovKode(niz))) throw new NapakaSeznanitveRacunalnika("zona", "Naslov z zono ni podprt.");
    throw new NapakaSeznanitveRacunalnika("koda", "Koda ni prava koda za seznanitev racunalnika.");
  }
  // slepi pregled 112 #6: naslov na povezavi brez zone ([fe80::1]) je oblikovno pravi, a ga ni mogoce doseci
  if (naslovZZono(k.naslov)) throw new NapakaSeznanitveRacunalnika("zona", "Naslov z zono ni podprt.");
  const lastniOdtis = normirajOdtis(lastni.odtis);
  if (!lastniOdtis) throw new NapakaSeznanitveRacunalnika("odtis", "Streznik asistentke na tem racunalniku ne tece.");
  if (lastniOdtis === k.odtis) throw new NapakaSeznanitveRacunalnika("koda", "To je koda tega racunalnika.");
  const kljuc = odv.kljuc ?? (await kljucReleja(resolveDataDir(odv.dir)));
  const cas = Date.now();
  const enkratni = randomBytes(16).toString("base64url");
  const ime = lastni.ime;
  const podpis = kljuc.podpisi(Buffer.from(nizSeznanitveRacunalnika(k.koda, kljuc.id, kljuc.javni, lastniOdtis, lastni.vrata, ime, cas, enkratni), "utf8"));
  const izid = await pripetaZahteva({ naslov: k.naslov, vrata: k.vrata }, k.odtis, "POST", POT_SEZNANI_RACUNALNIK,
    { koda: k.koda, id: kljuc.id, kljuc: kljuc.javni, odtis: lastniOdtis, vrata: lastni.vrata, ime, cas, enkratni, podpis }, odv.timeoutMs ?? 8000);
  if ("napaka" in izid) {
    throw new NapakaSeznanitveRacunalnika(izid.napaka, izid.napaka === "odtis" ? "Odtis potrdila drugega racunalnika se ne ujema s kodo." : "Drugi racunalnik ni dosegljiv.");
  }
  if (izid.status === 401 || izid.status === 403) throw new NapakaSeznanitveRacunalnika("zavrnjeno", "Drugi racunalnik je kodo zavrnil (napacna, ze uporabljena ali potekla koda).");
  const d = izid.data as { id?: unknown; kljuc?: unknown; ime?: unknown; podpis?: unknown } | null;
  if (izid.status !== 200 || !d || typeof d !== "object") throw new NapakaSeznanitveRacunalnika("odgovor", "Drugi racunalnik ni vrnil potrditve.");
  if (typeof d.id !== "string" || !veljavenKljucNaprave(d.kljuc) || !idPripadaKljucu(d.id, d.kljuc) || d.id !== idIzKljuca(d.kljuc)
    || typeof d.ime !== "string" || !d.ime.trim() || d.ime.length > 60 || !praviUnicode(d.ime) || /[\u0000-\u001f\u007f-\u009f]|\p{Cf}/u.test(d.ime)
    || !preveriPodpisNaprave(d.kljuc, nizPotrditveRacunalnika(k.koda, kljuc.id, d.id, d.kljuc, d.ime), d.podpis)) {
    throw new NapakaSeznanitveRacunalnika("kljuc", "Kljuc drugega racunalnika ni veljaven.");
  }
  return zapisiSeznanjenRacunalnik({ id: d.id, ime: d.ime.trim(), odtis: k.odtis, naslov: k.naslov, vrata: k.vrata, kljuc: d.kljuc }, odv.dir);
}

/**
 * Odstranitev seznanitve: najprej podpisana prosnja drugemu racunalniku (ta nas odstrani s svojega seznama), nato odstranitev tu - vedno,
 * tudi ce drugi ni dosegljiv (`obvescen: false`: tam ostanemo zapisani, a nas ta racunalnik ne sprejme vec; drugi nas vidi kot »Ni seznanjen«).
 */
export async function odstraniSeznanitevRacunalnika(
  id: string,
  odv: { dir?: string; kljuc?: KljucReleja; timeoutMs?: number } = {}
): Promise<{ racunalniki: SeznanjenRacunalnik[]; obvescen: boolean }> {
  const r = (await preberiSeznanjeneRacunalnike(odv.dir)).find((x) => x.id === id);
  let obvescen = false;
  const odtis = normirajOdtis(r?.odtis);
  if (r?.kljuc && r.naslov && odtis) {
    const kljuc = odv.kljuc ?? (await kljucReleja(resolveDataDir(odv.dir)).catch(() => null));
    if (kljuc) {
      const cas = Date.now();
      const enkratni = randomBytes(16).toString("base64url");
      const podpis = kljuc.podpisi(Buffer.from(nizOdstranitveRacunalnika(kljuc.id, r.id, cas, enkratni), "utf8"));
      const izid = await pripetaZahteva({ naslov: r.naslov, vrata: r.vrata }, odtis, "POST", POT_ODSTRANI_RACUNALNIK,
        { posiljatelj: kljuc.id, cas, enkratni, podpis }, odv.timeoutMs ?? 5000);
      obvescen = !("napaka" in izid) && izid.status === 200;
    }
  }
  return { racunalniki: await odstraniRacunalnik(id, odv.dir), obvescen };
}

/** Meritev, starejsa od tega, ni podlaga za izbiro (drug racunalnik je medtem lahko zaseden ali ugasnjen). */
export const NAJSTAREJSA_MERITEV_MS = 2 * 60_000;

/**
 * Razdelitev dela (Naloga 34, tocka 3 in 4; NALOGA-102 tocka 4):
 * Ce je lokalni racunalnik preobremenjen (load na jedro > 1.25 ali obremenitev5 >= 5), izbere najmanj obremenjen SEZNANJEN racunalnik
 * (s kljucem) z dovoljenjem za predajo in vsaj 1500 MB prostega RAM-a - iz shranjene zadnje meritve (preveriOddaljeneRacunalnikeFn),
 * brez novih omreznih klicev. Meritev brez obremenitve ali starejsa od NAJSTAREJSA_MERITEV_MS ne steje (ni »najmanj obremenjen«).
 */
export async function izberiRacunalnikZaNalogo(
  dir?: string,
  odv: { lokalnaObremenitev?: () => ObremenitevRacunalnika; zdaj?: number } = {}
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
  const kandidati = racunalniki.filter((r) => r.dovoliPredajo !== false && !!r.kljuc);

  if (kandidati.length === 0) {
    return { cilj: "lokalno", razlog: "Lokalni racunalnik je obremenjen, vendar ni drugih seznanjenih racunalnikov z dovoljenjem za predajo." };
  }

  const zdaj = odv.zdaj ?? Date.now();
  let najboljsi: SeznanjenRacunalnik | null = null;
  let najmanjsiLoadNaJedro = Infinity;

  for (const k of kandidati) {
    const st = k.zadnjaObremenitev;
    if (!st || !st.dosegljiv) continue;
    const ob = Date.parse(st.preverjenoOb);
    if (!Number.isFinite(ob) || ob > zdaj + 5_000 || zdaj - ob > NAJSTAREJSA_MERITEV_MS) continue;
    // naloga 96: brez izmerjene obremenitve racunalnik ni »najmanj obremenjen« (prej je manjkajoca vrednost stela kot 0)
    if (st.obremenitev5 === undefined) continue;
    if (st.prostMb !== undefined && st.prostMb < 1500) continue; // Premalo prostega RAM-a

    const kLoadNaJedro = st.obremenitev5 / (st.jedra ?? 1);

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

  return { cilj: "lokalno", razlog: "Vsi oddaljeni racunalniki so nedosegljivi, brez sveze meritve ali bolj obremenjeni kot lokalni." };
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

  const usklajeni = new Map<string, string>();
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
        usklajeni.set(r.id, new Date().toISOString());
      } else {
        neuspesni.push(r.ime || r.id);
      }
    } catch {
      neuspesni.push(r.ime || r.id);
    }
  }

  // slepi pregled 102 #1: zapis skozi zaporedno vrsto (seznanitev z omrezja med izmenjavo se ne izgubi)
  if (usklajeni.size) await posodobiRacunalnike((sez) => sez.map((r) => (usklajeni.has(r.id) ? { ...r, zadnjaSinhronizacija: usklajeni.get(r.id) } : r)), dir);
  return { uspesni, neuspesni };
}
