/**
 * »Odpri program X« s telefona (lastnik 20. 12. 2026, »odpri program photocraft«: naloga je sla v programerski cikel s tremi
 * vprasanji za ukazno vrstico in obticala, programa pa ni bilo). Kratka pot: program se poisce po imenu med namescenimi (.desktop),
 * odpre se SAMO ob istem izgovorjenem imenu (gtk-launch, brez lupine); sicer Lina pove, da ga ni, in predlaga do tri podobne.
 */
import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export type Program = { id: string; ime: string };

// »odpri X« velja tudi brez besede program; »zaženi/poženi/start« samo z njo (»poženi preizkuse« je naloga, ne program)
const BESEDA = String.raw`(?:program|aplikacijo|aplikacija|app|application)\b`;
const GLAGOL = new RegExp(String.raw`^(?:lina[,\s]+)?(?:(?:odpri|open)\s+(?:mi\s+)?(?:(${BESEDA})\s+)?|(?:zaženi|zazeni|poženi|pozeni|launch|start)\s+(?:mi\s+)?(${BESEDA})\s+)(.+?)[\s.!?]*$`, "iu");
const NI_PROGRAM = /^(?:datoteko|datoteka|stran|spletno|mapo|mapa|povezavo|naslov|file|page|folder|link|url|website)\b/i;

/** Ime programa iz ukaza ali null (datoteka, stran, stavek z »in«/»and«); izrecno = ukaz ima besedo program/aplikacijo/app. */
export function zaznajOdpiranjePrograma(besedilo: string): { ime: string; izrecno: boolean } | null {
  const m = GLAGOL.exec(besedilo.trim());
  const ime = m?.[3]?.trim();
  if (!ime || ime.length > 40 || ime.split(/\s+/).length > 3 || NI_PROGRAM.test(ime) || /[/\\]|\.[a-z]{2,4}$/i.test(ime)) return null;
  if (/\b(?:in|and|potem|then|ter)\b/i.test(ime) || new RegExp(`^${BESEDA}$`, "i").test(ime)) return null;
  return { ime, izrecno: Boolean(m?.[1] || m?.[2]) };
}

/** Ime, kot se izgovori: brez šumnikov in ločil, ph=f, c/ck=k, w=v, y=i (prepoznava govora zapiše »Photocraft« kot »Fotokraft«). */
export function izIzgovorjave(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/c/g, "k")
    .replace(/w/g, "v")
    .replace(/y/g, "i");
}

function razdalja(a: string, b: string): number {
  let prej = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const zdaj = [i];
    for (let j = 1; j <= b.length; j++) zdaj[j] = Math.min(prej[j] + 1, zdaj[j - 1] + 1, prej[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prej = zdaj;
  }
  return prej[b.length];
}

/** Najden ob istem izgovorjenem celem imenu ali id; po prvi besedi imena (»firefox«) samo, ce je enolicna. Sicer do 3 predlogi. */
export function najdiProgram(ime: string, programi: readonly Program[]): { najden: Program | null; predlogi: string[] } {
  const q = izIzgovorjave(ime);
  if (!q) return { najden: null, predlogi: [] };
  const prva = (p: Program) => izIzgovorjave(p.ime.split(/\s+/)[0] ?? "");
  const celo = programi.find((p) => izIzgovorjave(p.ime) === q || izIzgovorjave(p.id) === q);
  const poPrvi = programi.filter((p) => prva(p) === q);
  const najden = celo ?? (poPrvi.length === 1 ? poPrvi[0] : null);
  if (najden) return { najden, predlogi: [] };
  const meja = Math.max(2, Math.floor(q.length / 3));
  const predlogi = [...new Set(programi
    .map((p) => ({ p, d: Math.min(razdalja(q, izIzgovorjave(p.ime)), razdalja(q, prva(p))) }))
    .filter((x) => x.d <= meja)
    .sort((a, b) => a.d - b.d || a.p.ime.localeCompare(b.p.ime))
    .map((x) => x.p.ime))].slice(0, 3);
  return { najden: null, predlogi };
}

/** Mape z vnosi .desktop; uporabnikova prva (njen vnos istega id ima prednost). */
export function mapeProgramov(dom = homedir()): string[] {
  return [
    path.join(dom, ".local/share/applications"),
    path.join(dom, ".local/share/flatpak/exports/share/applications"),
    "/usr/local/share/applications",
    "/usr/share/applications",
    "/var/lib/flatpak/exports/share/applications",
    "/var/lib/snapd/desktop/applications",
  ];
}

/** Programi iz .desktop (Type=Application, brez NoDisplay/Hidden); manjkajoča ali neberljiva mapa se preskoči. */
export async function preberiPrograme(mape: readonly string[] = mapeProgramov()): Promise<Program[]> {
  const ven = new Map<string, Program>();
  for (const mapa of mape) {
    const imena = await readdir(mapa).catch(() => [] as string[]);
    for (const f of imena.filter((x) => x.endsWith(".desktop")).sort()) {
      const id = f.slice(0, -".desktop".length);
      if (ven.has(id)) continue;
      const vsebina = await readFile(path.join(mapa, f), "utf8").catch(() => "");
      const vnos = vsebina.split(/^\[/m).find((d) => d.startsWith("Desktop Entry]")) ?? "";
      const polje = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(vnos)?.[1]?.trim();
      const ime = polje("Name");
      if (!ime || polje("NoDisplay") === "true" || polje("Hidden") === "true" || (polje("Type") ?? "Application") !== "Application") continue;
      ven.set(id, { id, ime });
    }
  }
  return [...ven.values()];
}

type Zagon = (program: string, args: string[]) => Promise<void>;
const privzetZagon: Zagon = (program, args) =>
  new Promise((res, rej) => execFile(program, args, { timeout: 15_000 }, (e) => (e ? rej(e) : res())));

/** gtk-launch <id> v lastnikovi seji (okolje strežnika Line), brez lupine; false ob napaki. */
export async function odpriProgram(id: string, zagon: Zagon = privzetZagon): Promise<boolean> {
  if (id.startsWith("-")) return false;
  return zagon("/usr/bin/gtk-launch", [id]).then(() => true, () => false);
}

/** Celotna pot za nalogo s telefona: besedilo izida za lastnika. */
/** null = ni programa ne podobnega: ukaz ni bil za program (npr. »odpri poročilo«), naloga gre po običajni poti. */
export async function odpriProgramPoImenu(
  ime: string,
  odv: { programi?: () => Promise<Program[]>; zagon?: Zagon; izrecno?: boolean; lahko?: () => boolean } = {},
): Promise<{ ok: boolean; besedilo: string } | null> {
  const { najden, predlogi } = najdiProgram(ime, await (odv.programi ?? preberiPrograme)());
  if (najden) {
    if (odv.lahko && !odv.lahko()) return null;
    return (await odpriProgram(najden.id, odv.zagon))
      ? { ok: true, besedilo: `Odprla sem ${najden.ime}.` }
      : { ok: false, besedilo: `${najden.ime} je nameščen, a se ni odprl.` };
  }
  // brez besede »program« (samo »odpri X«) predlogov ni: »odpri porocilo« je naloga, ne program
  if (!predlogi.length || !odv.izrecno || /\s/.test(ime.trim())) return null;
  return { ok: false, besedilo: `Programa »${ime}« na računalniku ni. Podobni: ${predlogi.join(", ")}. Recite na primer »odpri ${predlogi[0]}«.` };
}
