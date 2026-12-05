/**
 * Rutine in proaktivni pregledi (Check-ins) za Lino na racunalniku (po vzoru CopilotKit/OpenBot in OpenDuet).
 *
 * Shranjeno v `<LINA_DATA>/rutine.json` (0600, atomicno). Zagon rutin gre skozi Linin orkestrator z okvirjem
 * `ovijNavodiloRutine`, koncni povzetek pa se po potrebi sporoci v Pogovor.
 */
import { randomBytes } from "node:crypto";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { readJsonFile, resolveDataDir, zamenjajDatoteko } from "./store.server.ts";
import {
  naslednjiZagonRutine,
  ovijNavodiloRutine,
  razcleniUrnikRutine,
  type UrnikRutine,
} from "./openbot/routine-planner.ts";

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
  readonly koda: "geslo" | "oblika" | "polno" | "ni-rutine";
  constructor(koda: "geslo" | "oblika" | "polno" | "ni-rutine") {
    super(koda);
    this.koda = koda;
  }
}

async function preberiDatoteko(root: string): Promise<Rutina[]> {
  const surovo = await readJsonFile<{ rutine?: unknown }>(root, DATOTEKA).catch(() => null);
  if (!surovo || !Array.isArray(surovo.rutine)) return [];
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

export type IzvediRutinoFn = (
  root: string,
  rutina: Rutina,
) => Promise<{ ok: boolean; nalogaId?: string; povzetek?: string }>;

async function privzetoIzvediRutino(
  root: string,
  r: Rutina,
): Promise<{ ok: boolean; nalogaId?: string; povzetek?: string }> {
  const { orkestrator } = await import("./orkestrator.server.ts");
  const { razresiJezikUporabnika } = await import("./jezik.server.ts");
  const { dodajSporociloLine } = await import("./asistent-pogovor.server.ts");
  const jezik = (await razresiJezikUporabnika(root).catch(() => "sl")) === "en" ? "en" : "sl";
  const cilj = ovijNavodiloRutine(
    r.samoPovej
      ? jezik === "en"
        ? `CHECK-IN ONLY (do not make changes without asking): ${r.navodilo}`
        : `PREGLED (Check-in — ne spreminjaj datotek brez potrditve, samo preveri in poročaj): ${r.navodilo}`
      : r.navodilo,
    jezik,
  );
  const o = orkestrator(root);
  const s = await o.nova({ cilj, tip: "programiranje", enojnaPotrditev: !r.samoPovej });
  const koncno = await o.teci(s.id);
  const zadnjaNapaka = [...koncno.dogodki].reverse().find((d) => d.vrsta === "napaka" && d.besedilo)?.besedilo;
  const ok = koncno.faza === "koncano";
  const povzetek = (koncno.odgovor || zadnjaNapaka || koncno.faza).slice(0, 600);
  const besediloPogovora = ok
    ? `${jezik === "en" ? "Routine" : "Rutina"} »${r.ime}«:\n${povzetek}`
    : `${jezik === "en" ? "Routine failed" : "Rutina ni uspela"} »${r.ime}«: ${povzetek}`;
  if (!r.samoPovej || !ok || !/brez novosti|ni novosti|nič novega|nothing new/i.test(povzetek)) {
    await dodajSporociloLine(root, besediloPogovora, { izVirov: true }).catch(() => undefined);
  }
  return { ok, nalogaId: s.id, povzetek };
}

async function zazeniEnoRutino(
  root: string,
  id: string,
  izvedi: IzvediRutinoFn,
): Promise<void> {
  const seznam = await preberiDatoteko(root);
  const r = seznam.find((x) => x.id === id);
  if (!r) return;
  const idx = seznam.indexOf(r);
  const zdaj = new Date().toISOString();
  seznam[idx] = {
    ...r,
    zadnjiTek: { ob: zdaj, izid: "tece", nalogaId: r.zadnjiTek?.nalogaId, povzetek: "" },
  };
  await zapisiDatoteko(root, seznam);
  try {
    const res = await izvedi(root, r);
    const sveze = await preberiDatoteko(root);
    const pos = sveze.findIndex((x) => x.id === id);
    if (pos >= 0) {
      sveze[pos] = {
        ...sveze[pos]!,
        zadnjiTek: {
          ob: new Date().toISOString(),
          izid: res.ok ? "uspeh" : "napaka",
          ...(res.nalogaId ? { nalogaId: res.nalogaId } : {}),
          ...(res.povzetek ? { povzetek: res.povzetek.slice(0, 400) } : {}),
        },
      };
      await zapisiDatoteko(root, sveze);
    }
  } catch (e) {
    const sveze = await preberiDatoteko(root);
    const pos = sveze.findIndex((x) => x.id === id);
    if (pos >= 0) {
      sveze[pos] = {
        ...sveze[pos]!,
        zadnjiTek: {
          ob: new Date().toISOString(),
          izid: "napaka",
          povzetek: e instanceof Error ? e.message.slice(0, 200) : "Napaka izvedbe rutine",
        },
      };
      await zapisiDatoteko(root, sveze);
    }
  }
}

export async function preveriInPozeniRutine(
  dir?: string,
  zdajMs = Date.now(),
  izvedi: IzvediRutinoFn = privzetoIzvediRutino,
): Promise<string[]> {
  const root = resolveDataDir(dir);
  const obstaja = await stat(path.join(root, DATOTEKA)).catch(() => null);
  if (!obstaja) return [];
  const seznam = await preberiDatoteko(root);
  if (!seznam.length) return [];
  const sprozene: string[] = [];
  let spremenjeno = false;
  const posodobljen = seznam.map((r) => {
    if (!r.vklopljena || zdajMs < r.naslednjiTek || r.zadnjiTek?.izid === "tece") return r;
    sprozene.push(r.id);
    spremenjeno = true;
    return {
      ...r,
      naslednjiTek: naslednjiZagonRutine(r.urnik, zdajMs),
      zadnjiTek: { ob: new Date(zdajMs).toISOString(), izid: "tece" as const },
    };
  });
  if (spremenjeno) await zapisiDatoteko(root, posodobljen);
  for (const id of sprozene) {
    void zazeniEnoRutino(root, id, izvedi);
  }
  return sprozene;
}

export async function ukazRutin(
  token: string | null,
  ukaz: unknown,
  dir?: string,
  izLupine = false,
  opcije: { izvedi?: IzvediRutinoFn; zdajMs?: number } = {},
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
  const seznam = await preberiDatoteko(root);

  if (vrsta === "nova") {
    const navodilo = typeof u.navodilo === "string" ? u.navodilo.normalize("NFC").trim() : "";
    if (!navodilo || navodilo.length > 4000) throw new RutinaNapaka("oblika");
    if (seznam.length >= NAJVEC_RUTIN) throw new RutinaNapaka("polno");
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
    const novo = [r, ...seznam];
    await zapisiDatoteko(root, novo);
    return { rutine: novo };
  }

  const idx = seznam.findIndex((x) => x.id === id);
  if (idx < 0) throw new RutinaNapaka("ni-rutine");

  if (vrsta === "preklopi") {
    const vklopljena = typeof u.vklopljena === "boolean" ? u.vklopljena : !seznam[idx]!.vklopljena;
    const tr = seznam[idx]!;
    seznam[idx] = {
      ...tr,
      vklopljena,
      naslednjiTek: vklopljena && tr.naslednjiTek <= zdajMs ? naslednjiZagonRutine(tr.urnik, zdajMs) : tr.naslednjiTek,
    };
    await zapisiDatoteko(root, seznam);
    return { rutine: seznam };
  }

  if (vrsta === "izbrisi") {
    const novo = seznam.filter((x) => x.id !== id);
    await zapisiDatoteko(root, novo);
    return { rutine: novo };
  }

  if (vrsta === "zazeni-zdaj" || vrsta === "zazeni") {
    const tr = seznam[idx]!;
    seznam[idx] = {
      ...tr,
      naslednjiTek: naslednjiZagonRutine(tr.urnik, zdajMs),
      zadnjiTek: { ob: new Date(zdajMs).toISOString(), izid: "tece" },
    };
    await zapisiDatoteko(root, seznam);
    void zazeniEnoRutino(root, id, izvedi);
    return { rutine: seznam };
  }

  throw new RutinaNapaka("oblika");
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
