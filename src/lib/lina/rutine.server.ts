/**
 * Rutine in proaktivni pregledi (Check-ins) za Lino na racunalniku (po vzoru CopilotKit/OpenBot in OpenDuet).
 *
 * Shranjeno v `<LINA_DATA>/rutine.json` (0600, atomicno). Zagon rutin gre skozi Linin orkestrator z okvirjem
 * `ovijNavodiloRutine`, koncni povzetek pa se po potrebi sporoci v Pogovor.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { readJsonFile, resolveDataDir, zamenjajDatoteko } from "./store.server.ts";
import {
  naslednjiZagonRutine,
  ovijNavodiloRutine,
  razcleniUrnikRutine,
  type UrnikRutine,
} from "./openbot/routine-planner.ts";
import { jeProgramerskaNaloga } from "./orkestrator.ts";
import type { StanjeNaloge } from "./orkestrator.server.ts";

const DATOTEKA = "rutine.json";
const NAJVEC_RUTIN = 30;
const OBDOBJE_MS = 60_000;

export type ZadnjiTekRutine = {
  ob: string;
  izid: "tece" | "uspeh" | "napaka";
  nalogaId?: string;
  povzetek?: string;
};

export type Rutina = {
  id: string;
  ime: string;
  navodilo: string;
  urnik: UrnikRutine;
  /** OpenDuet Check-in: samo preveri in sporoci, ko kaj potrebuje lastnika. */
  samoPovej: boolean;
  vklopljena: boolean;
  naslednjiTek: number;
  zadnjiTek: ZadnjiTekRutine | null;
  ustvarjeno: string;
};

export type StanjeRutin = {
  rutine: Rutina[];
};

export class RutinaNapaka extends Error {
  /** »tece«: rocni zagon rutine, ki ze tece (drugega teka ni). */
  readonly koda: "geslo" | "oblika" | "polno" | "ni-rutine" | "tece";
  constructor(koda: "geslo" | "oblika" | "polno" | "ni-rutine" | "tece") {
    super(koda);
    this.koda = koda;
  }
}

async function preberiDatoteko(root: string): Promise<Rutina[]> {
  // samo manjkajoca datoteka (null) je prazen seznam; napaka branja ali razclenitve se vrze, da naslednji zapis ne povozi rutin
  const surovo = await readJsonFile<{ rutine?: unknown }>(root, DATOTEKA);
  if (surovo === null) return [];
  if (typeof surovo !== "object" || !Array.isArray(surovo.rutine)) throw new Error("rutine.json nima seznama rutin");
  return surovo.rutine.filter(
    (r): r is Rutina =>
      !!r &&
      typeof r === "object" &&
      typeof (r as Rutina).id === "string" &&
      typeof (r as Rutina).navodilo === "string" &&
      !!(r as Rutina).urnik,
  );
}

async function zapisiDatoteko(root: string, rutine: readonly Rutina[]): Promise<void> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const zacasna = path.join(root, `.rutine-${randomBytes(6).toString("hex")}.tmp`);
  await writeFile(zacasna, JSON.stringify({ rutine }, null, 2), { mode: 0o600, flag: "wx" });
  await zamenjajDatoteko(zacasna, path.join(root, DATOTEKA));
}

/** Ena veriga obljub na mapo podatkov: spremembe rutine.json v tem procesu tecejo zaporedno. */
const vrste = new Map<string, Promise<unknown>>();

/**
 * Beri-spremeni-zapisi kot en kriticni odsek: `fn` dobi SVEZ seznam in vrne nov seznam (brez polja `seznam` se nic ne
 * zapise). `fn` je sinhrona, da odsek nikoli ne caka na tek rutine, orkestrator ali Pogovor.
 */
function spremeni<T>(root: string, fn: (seznam: Rutina[]) => { seznam?: readonly Rutina[]; vrni: T }): Promise<T> {
  const korak = async (): Promise<T> => {
    const izid = fn(await preberiDatoteko(root));
    if (izid.seznam) await zapisiDatoteko(root, izid.seznam);
    return izid.vrni;
  };
  const p = (vrste.get(root) ?? Promise.resolve()).then(korak, korak);
  vrste.set(root, p.catch(() => undefined));
  return p;
}

function naslovIzNavodila(navodilo: string, podanoIme?: unknown): string {
  if (typeof podanoIme === "string" && podanoIme.trim()) return podanoIme.trim().slice(0, 100);
  const prva = navodilo.trim().split(/\r?\n/)[0] ?? "";
  return prva.length <= 72 ? prva : `${prva.slice(0, 71)}…`;
}

export async function preberiRutine(dir?: string): Promise<StanjeRutin> {
  const root = resolveDataDir(dir);
  return { rutine: await preberiDatoteko(root) };
}

export async function stanjeRutin(token: string | null, dir?: string): Promise<StanjeRutin> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return { rutine: await preberiDatoteko(root) };
}

/** sporocilo: besedilo za Pogovor; poslje se sele po zapisanem izidu, da se ob napaki zapisa ne ponavlja. */
/** caka: naloga se ni v koncni fazi (caka lastnika ali se tece); izid se ne zapise, rutina ostane »tece« do uskladitve. */
export type IzidTeka = { ok: boolean; nalogaId?: string; povzetek?: string; sporocilo?: string; caka?: true };

/** obZacetku: izvajalec sporoci id naloge TEGA teka, takoj ko naloga obstaja (pred tekom), da se zapise ob »tece«. */
export type IzvediRutinoFn = (
  root: string,
  rutina: Rutina,
  obZacetku?: (nalogaId: string) => Promise<void>,
) => Promise<IzidTeka>;

/** Del stanja naloge orkestratorja, iz katerega nastane izid teka rutine. */
export type NalogaTeka = Pick<StanjeNaloge, "faza" | "odgovor" | "dogodki" | "nepreverjeno"> & Partial<Pick<StanjeNaloge, "razlog" | "zacetek">>;

export type OdvisnostiRutin = {
  preberiNalogo?: (root: string, nalogaId: string) => Promise<NalogaTeka | null>;
  sporoci?: (root: string, besedilo: string) => Promise<void>;
};

const KONCNE_FAZE: ReadonlySet<StanjeNaloge["faza"]> = new Set(["koncano", "ustavljeno", "napaka"]);
const PREKINJENO = "prekinjeno ob ponovnem zagonu";

/**
 * Teki rutin, ki jih vodi TA proces (kljuc: mapa podatkov + id rutine).
 * Ideja: OpenWorker (MIT), coworker/automation/scheduler.py - varovalo prekrivanja je tam samo v pomnilniku.
 * Tukaj je »tece« tudi na disku in prezivi sesutje, zato ga po zagonu razresi uskladiPrekinjeneTeke; zapisov iz tega
 * nabora se uskladitev ne dotakne.
 */
const vTeku = new Set<string>();
const kljucTeka = (root: string, id: string) => `${root}\0${id}`;

const jezikRutin = async (root: string): Promise<"sl" | "en"> => {
  const { razresiJezikUporabnika } = await import("./jezik.server.ts");
  return (await razresiJezikUporabnika(root).catch(() => "sl")) === "en" ? "en" : "sl";
};

const privzetoSporoci = async (root: string, besedilo: string): Promise<void> => {
  const { dodajSporociloLine } = await import("./asistent-pogovor.server.ts");
  await dodajSporociloLine(root, besedilo, { izVirov: true });
};

/** Izid teka iz stanja naloge (ob rednem koncu in ob uskladitvi); v Pogovor ne poslje nicesar. Nekoncna faza: `caka`. */
export async function izidNaloge(root: string, r: Rutina, nalogaId: string, koncno: NalogaTeka): Promise<IzidTeka> {
  if (!KONCNE_FAZE.has(koncno.faza)) return { ok: false, nalogaId, caka: true };
  const jezik = await jezikRutin(root);
  const zadnjaNapaka = [...koncno.dogodki].reverse().find((d) => d.vrsta === "napaka" && d.besedilo)?.besedilo;
  // koncano z razlogom »neuspeh« je porocilo NI NAREJENO, ne uspeh
  const ok = koncno.faza === "koncano" && koncno.razlog !== "neuspeh";
  // ustavljeno/napaka: odgovor je lahko se star (»caka potrditev«), konec opise zadnji dogodek napake
  const povzetek = ((koncno.faza === "koncano" ? koncno.odgovor || zadnjaNapaka : zadnjaNapaka || koncno.odgovor) || koncno.faza).slice(0, 600);
  const besediloPogovora = ok
    ? `${jezik === "en" ? "Routine" : "Rutina"} »${r.ime}«:\n${povzetek}`
    : `${jezik === "en" ? "Routine failed" : "Rutina ni uspela"} »${r.ime}«: ${povzetek}`;
  const povej = !r.samoPovej || !ok || !/brez novosti|ni novosti|nič novega|nothing new/i.test(povzetek);
  return { ok, nalogaId, povzetek, ...(povej ? { sporocilo: besediloPogovora } : {}) };
}

const zapisIzida = (res: IzidTeka): ZadnjiTekRutine => ({
  ob: new Date().toISOString(),
  izid: res.ok ? "uspeh" : "napaka",
  ...(res.nalogaId ? { nalogaId: res.nalogaId } : {}),
  ...(res.povzetek ? { povzetek: res.povzetek.slice(0, 400) } : {}),
});

/** Spremeni zadnji tek ENE rutine nad svezim seznamom; `nov` vrne null = brez spremembe. Vrne, ali je zapisano. */
function zapisiZadnjiTek(root: string, id: string, nov: (prej: ZadnjiTekRutine | null) => ZadnjiTekRutine | null): Promise<boolean> {
  return spremeni(root, (seznam) => {
    const pos = seznam.findIndex((x) => x.id === id);
    const zadnjiTek = pos < 0 ? null : nov(seznam[pos]!.zadnjiTek);
    if (!zadnjiTek) return { vrni: false };
    seznam[pos] = { ...seznam[pos]!, zadnjiTek };
    return { seznam, vrni: true };
  });
}

async function privzetoIzvediRutino(
  root: string,
  r: Rutina,
  obZacetku?: (nalogaId: string) => Promise<void>,
): Promise<IzidTeka> {
  const { orkestrator } = await import("./orkestrator.server.ts");
  const jezik = await jezikRutin(root);
  const cilj = ovijNavodiloRutine(
    r.samoPovej
      ? jezik === "en"
        ? `CHECK-IN ONLY (do not make changes without asking): ${r.navodilo}`
        : `PREGLED (Check-in — ne spreminjaj datotek brez potrditve, samo preveri in poročaj): ${r.navodilo}`
      : r.navodilo,
    jezik,
  );
  const o = orkestrator(root);
  const s = await o.nova({ cilj, tip: jeProgramerskaNaloga(r.navodilo, "") ? "programiranje" : "splosno", enojnaPotrditev: !r.samoPovej });
  // shortcut: sesutje med nova() in zapisom povezave pusti nalogo brez rutine (po zagonu se nadaljuje, rutina pa je »prekinjeno«);
  // zapre se, ko nova() sprejme vnaprej dolocen id naloge
  try {
    await obZacetku?.(s.id);
  } catch (e) {
    // brez zapisane povezave naloga ne stece; ustavljena je, da je po ponovnem zagonu nihce ne nadaljuje
    await o.ustavi(s.id).catch(() => undefined);
    throw e;
  }
  return izidNaloge(root, r, s.id, await o.teci(s.id));
}

/**
 * preberi() orkestratorja vrne null tudi ob napaki branja. »Naloge ni« je samo manjkajoca datoteka (ali neveljavno stanje, ki se
 * nikoli ne nadaljuje); druga napaka branja (EACCES, EIO, EISDIR) se vrze, da rutina ostane »tece« do naslednje uskladitve.
 */
async function privzetoPreberiNalogo(root: string, nalogaId: string): Promise<NalogaTeka | null> {
  const { MAPA_ORKESTRATORJA, orkestrator } = await import("./orkestrator.server.ts");
  const o = orkestrator(root);
  const s = await o.preberi(nalogaId);
  if (s) return s;
  // shortcut: pot datoteke stanja je tu ponovljena; odpade, ko preberi() loci »ni naloge« od napake branja
  const berljiva = await readFile(path.join(root, MAPA_ORKESTRATORJA, `${nalogaId}.json`)).then(() => true, (e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
    return false;
  });
  // datoteka se bere: prvo branje je padlo prehodno (drugo jo vrne) ali pa je stanje neveljavno (null)
  return berljiva ? o.preberi(nalogaId) : null;
}

/**
 * Rutine z »tece«, ki jih ta proces ne vodi (Lina se je med tekom ugasnila). Naloga orkestratorja se po zagonu nadaljuje
 * sama, zato se rutina tukaj NIKOLI ne zazene znova: koncana naloga da izid, ziva pusti »tece«, manjkajoca da »napaka«.
 */
async function uskladiPrekinjeneTeke(root: string, odv: OdvisnostiRutin): Promise<Set<string>> {
  const preberiNalogo = odv.preberiNalogo ?? privzetoPreberiNalogo;
  const usklajene = new Set<string>();
  for (const r of await preberiDatoteko(root)) {
    const kljuc = kljucTeka(root, r.id);
    const prej = r.zadnjiTek;
    if (prej?.izid !== "tece" || vTeku.has(kljuc)) continue;
    vTeku.add(kljuc);
    try {
      const { nalogaId, ob } = prej;
      const s = nalogaId ? await preberiNalogo(root, nalogaId) : null;
      // stari zapisi so ob »tece« nosili id PREJSNJEGA teka: naloga, zaceta pred tem tekom (ali brez dogodka po njegovem zacetku),
      // ni njegova - prejsnja naloga, ki je se cakala lastnika, dobi dogodke tudi po zacetku tega teka
      const zadnjiDogodek = s?.dogodki.at(-1)?.cas;
      const starejsa = (cas?: string) => !!cas && Date.parse(cas) < Date.parse(ob);
      const naloga = s && !s.nepreverjeno && !starejsa(s.zacetek) && !starejsa(zadnjiDogodek) ? s : null;
      // Naloga se zivi: »tece« ostane. Da rutina tu ne obtici, je odvisno od tega, da nedokoncano nalogo po zagonu nadaljuje
      // (ali ob izklopljenem stikalu ustavi) nadaljujPoZagonu v orkestrator.server.ts, klicana iz zazeniOrkestrator v
      // zagon.server.ts pred zazeniUrnikRutin; ko naloga pride v koncno fazo, naslednji prehod zapise izid.
      if (naloga && !KONCNE_FAZE.has(naloga.faza)) continue;
      const res = naloga && nalogaId ? await izidNaloge(root, r, nalogaId, naloga) : null;
      // samo, ce je zapis se isti »tece« (vmes ga je lahko spremenil rocni ukaz)
      const zapisano = await zapisiZadnjiTek(root, r.id, (zdaj) =>
        zdaj?.izid === "tece" && zdaj.ob === ob && zdaj.nalogaId === nalogaId
          ? res
            ? zapisIzida(res)
            : { ob: new Date().toISOString(), izid: "napaka", povzetek: PREKINJENO }
          : null,
      );
      if (!zapisano) continue;
      usklajene.add(r.id);
      if (res?.sporocilo) await (odv.sporoci ?? privzetoSporoci)(root, res.sporocilo).catch(() => undefined);
    } catch {
      // stanja naloge ni mogoce prebrati ali izida zapisati: zapis ostane, naslednji prehod poskusi znova (brez sporocila)
    } finally {
      vTeku.delete(kljuc);
    }
  }
  return usklajene;
}

/** Tek v ozadju (brez await): zavrnitev se ujame in zabelezi s kodo napake, brez poti in vsebine. */
function pozeni(root: string, id: string, izvedi: IzvediRutinoFn, odv: OdvisnostiRutin): void {
  void zazeniEnoRutino(root, id, izvedi, odv).catch((e: unknown) => {
    const koda = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "neznano";
    console.warn(`[rutine] izid teka rutine ${id} ni zapisan (${koda}); uskladi ga naslednji prehod urnika`);
  });
}

/** Tek rutine, ki je na disku ze oznacena »tece« in ima kljuc v vTeku (oboje naredi klicatelj v kriticnem odseku). */
async function zazeniEnoRutino(root: string, id: string, izvedi: IzvediRutinoFn, odv: OdvisnostiRutin): Promise<void> {
  try {
    const r = (await preberiDatoteko(root)).find((x) => x.id === id);
    if (!r) return;
    let res: IzidTeka;
    try {
      // nalogaId TEGA teka ob »tece«; brez zapisane povezave (napaka zapisa, rutina izbrisana) izvajalec naloge ne sme zagnati
      res = await izvedi(root, r, async (nalogaId) => {
        const zapisano = await zapisiZadnjiTek(root, id, (prej) => ({ ob: prej?.ob ?? new Date().toISOString(), izid: "tece", nalogaId, povzetek: "" })).catch(() => false);
        // stalno besedilo: sporocilo napake zapisa nosi pot datoteke, ta ne sme v povzetek
        if (!zapisano) throw new Error("Povezave rutine z nalogo ni bilo mogoce zapisati");
      });
    } catch (e) {
      res = { ok: false, povzetek: e instanceof Error ? e.message.slice(0, 200) : "Napaka izvedbe rutine" };
    }
    // naloga caka lastnika ali se tece: zapis ostane »tece« z nalogaId, koncni izid zapise uskladitev ob tiku urnika
    if (res.caka) return;
    // napaka zapisa vrze pred sporocilom; rutina, izbrisana med tekom, izid vseeno sporoci
    await zapisiZadnjiTek(root, id, () => zapisIzida(res));
    if (res.sporocilo) await (odv.sporoci ?? privzetoSporoci)(root, res.sporocilo).catch(() => undefined);
  } finally {
    // tudi ob napaki zapisa: rutina ne ostane »tece« v pomnilniku, zapis na disku razresi uskladitev
    vTeku.delete(kljucTeka(root, id));
  }
}

export async function preveriInPozeniRutine(
  dir?: string,
  zdajMs = Date.now(),
  izvedi: IzvediRutinoFn = privzetoIzvediRutino,
  odv: OdvisnostiRutin = {},
): Promise<string[]> {
  const root = resolveDataDir(dir);
  const obstaja = await stat(path.join(root, DATOTEKA)).catch(() => null);
  if (!obstaja) return [];
  // pravkar usklajena rutina se v istem prehodu ne zazene; naslednji tek pride po urniku
  const usklajene = await uskladiPrekinjeneTeke(root, odv);
  const oznacene: string[] = [];
  const sprozene = await spremeni(root, (seznam) => {
    const posodobljen = seznam.map((r) => {
      const kljuc = kljucTeka(root, r.id);
      if (!r.vklopljena || zdajMs < r.naslednjiTek || r.zadnjiTek?.izid === "tece" || usklajene.has(r.id) || vTeku.has(kljuc)) return r;
      // kljuc ze pred zapisom, da socasna uskladitev zapisa ne razglasi za prekinjenega
      vTeku.add(kljuc);
      oznacene.push(r.id);
      return {
        ...r,
        naslednjiTek: naslednjiZagonRutine(r.urnik, zdajMs),
        zadnjiTek: { ob: new Date(zdajMs).toISOString(), izid: "tece" as const },
      };
    });
    return oznacene.length ? { seznam: posodobljen, vrni: [...oznacene] } : { vrni: [] };
  }).catch((e: unknown) => {
    for (const id of oznacene) vTeku.delete(kljucTeka(root, id));
    throw e;
  });
  for (const id of sprozene) pozeni(root, id, izvedi, odv);
  return sprozene;
}

export async function ukazRutin(
  token: string | null,
  ukaz: unknown,
  dir?: string,
  izLupine = false,
  opcije: { izvedi?: IzvediRutinoFn; zdajMs?: number; odv?: OdvisnostiRutin } = {},
): Promise<StanjeRutin> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (!izLupine && !(await (await import("./auth.server.ts")).ownerExists(root))) {
    throw new RutinaNapaka("geslo");
  }
  const u = ukaz && typeof ukaz === "object" && !Array.isArray(ukaz) ? (ukaz as Record<string, unknown>) : {};
  const vrsta = typeof u.vrsta === "string" ? u.vrsta : "";
  const id = typeof u.id === "string" ? u.id : "";
  const zdajMs = opcije.zdajMs ?? Date.now();
  const izvedi = opcije.izvedi ?? privzetoIzvediRutino;
  const odv = opcije.odv ?? {};

  if (vrsta === "nova") {
    const navodilo = typeof u.navodilo === "string" ? u.navodilo.normalize("NFC").trim() : "";
    if (!navodilo || navodilo.length > 4000) throw new RutinaNapaka("oblika");
    const razclenjen =
      u.urnik && typeof u.urnik === "object"
        ? (u.urnik as UrnikRutine)
        : razcleniUrnikRutine(navodilo) ?? {
            vrsta: "dnevno" as const,
            ura: 9,
            minuta: 0,
            samoDelovniki: false,
            opisSl: "vsak dan ob 09:00",
            opisEn: "every day at 09:00",
          };
    const r: Rutina = {
      id: `r-${randomBytes(6).toString("hex")}`,
      ime: naslovIzNavodila(navodilo, u.ime),
      navodilo,
      urnik: razclenjen,
      samoPovej: u.samoPovej === true,
      vklopljena: true,
      naslednjiTek: naslednjiZagonRutine(razclenjen, zdajMs),
      zadnjiTek: null,
      ustvarjeno: new Date(zdajMs).toISOString(),
    };
    return spremeni(root, (seznam) => {
      if (seznam.length >= NAJVEC_RUTIN) throw new RutinaNapaka("polno");
      const novo = [r, ...seznam];
      return { seznam: novo, vrni: { rutine: novo } };
    });
  }

  const zazeni = vrsta === "zazeni-zdaj" || vrsta === "zazeni";
  if (!zazeni && vrsta !== "preklopi" && vrsta !== "izbrisi") {
    throw new RutinaNapaka((await preberiDatoteko(root)).some((x) => x.id === id) ? "oblika" : "ni-rutine");
  }

  const kljuc = kljucTeka(root, id);
  if (zazeni && !vTeku.has(kljuc)) {
    // »tece« z diska, ki ga ta proces ne vodi: najprej uskladitev (koncana ali izginula naloga sprosti rutino, ziva ne)
    const tr = (await preberiDatoteko(root)).find((x) => x.id === id);
    if (tr?.zadnjiTek?.izid === "tece") await uskladiPrekinjeneTeke(root, odv);
  }
  let oznacen = false;
  const stanje = await spremeni(root, (seznam): { seznam: readonly Rutina[]; vrni: StanjeRutin } => {
    const idx = seznam.findIndex((x) => x.id === id);
    if (idx < 0) throw new RutinaNapaka("ni-rutine");
    const tr = seznam[idx]!;
    if (vrsta === "izbrisi") {
      const novo = seznam.filter((x) => x.id !== id);
      return { seznam: novo, vrni: { rutine: novo } };
    }
    if (vrsta === "preklopi") {
      const vklopljena = typeof u.vklopljena === "boolean" ? u.vklopljena : !tr.vklopljena;
      seznam[idx] = {
        ...tr,
        vklopljena,
        naslednjiTek: vklopljena && tr.naslednjiTek <= zdajMs ? naslednjiZagonRutine(tr.urnik, zdajMs) : tr.naslednjiTek,
      };
      return { seznam, vrni: { rutine: seznam } };
    }
    // rocni zagon rutine, ki ze tece (v tem procesu ali z zivo nalogo po zagonu): drugega teka ni
    if (tr.zadnjiTek?.izid === "tece" || vTeku.has(kljuc)) throw new RutinaNapaka("tece");
    vTeku.add(kljuc);
    oznacen = true;
    seznam[idx] = {
      ...tr,
      naslednjiTek: naslednjiZagonRutine(tr.urnik, zdajMs),
      zadnjiTek: { ob: new Date(zdajMs).toISOString(), izid: "tece" },
    };
    return { seznam, vrni: { rutine: seznam } };
  }).catch((e: unknown) => {
    if (oznacen) vTeku.delete(kljuc);
    throw e;
  });
  if (oznacen) pozeni(root, id, izvedi, odv);
  return stanje;
}

const casovniki = new Map<string, ReturnType<typeof setInterval>>();

/** Zazene 60-sekundni urnik za redne rutine in proaktivne preglede ob zagonu Line. */
export function zazeniUrnikRutin(dir?: string): void {
  const root = resolveDataDir(dir);
  if (casovniki.has(root)) return;
  const c = setInterval(() => {
    void preveriInPozeniRutine(root).catch(() => undefined);
  }, OBDOBJE_MS);
  if (typeof c.unref === "function") c.unref();
  casovniki.set(root, c);
}
