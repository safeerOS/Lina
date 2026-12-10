/**
 * Svetovalec: lokalni model dela nalogo in po nasvet sam vpraša oblačnega agenta, ki je na tem računalniku že nameščen in
 * prijavljen (claude, agy, grok). Brez ključev, strežnika in terminala. Agent dobi samo vprašanje, teče v prazni mapi brez orodij.
 * Povezava z naročnino ni del javne različice: na voljo je samo, kadar je v mapi podatkov datoteka »svetovalec-narocnina«.
 */
import { spawn } from "node:child_process";
import { access, appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { samoMojeNaprave } from "./moje-naprave.server.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

export const IME_ORODJA_SVETOVALCA = "vprasaj_svetovalca";
export const SVETOVALCI = ["claude", "agy", "grok"] as const;
export type Svetovalec = (typeof SVETOVALCI)[number];
const ZASTAVICA = "svetovalec-narocnina";
const NASTAVITEV = "svetovalec.json";
const NAJVEC_VPRASANJE = 4000;
const NAJVEC_NASVET = 12_000;

const ARGUMENTI: Record<Svetovalec, (v: string) => string[]> = {
  claude: (v) => ["-p", "--tools", "", "--strict-mcp-config", "--disallowedTools", "mcp__*", "--disable-slash-commands", "--", v],
  agy: (v) => ["--mode", "plan", "--sandbox", "--print-timeout", "150s", "-p", v],
  grok: (v) => ["--tools", "", "--disable-web-search", "--no-subagents", "--no-plan", "--permission-mode", "dontAsk", "--deny", "*", "--max-turns", "1", "-p", v],
};

export type Zagon = (ukaz: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) => Promise<string>;

const zazeni: Zagon = (ukaz, args, cwd, env) =>
  new Promise((ok, no) => {
    const p = spawn(ukaz, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], timeout: 180_000, killSignal: "SIGKILL" });
    let izhod = "";
    p.stdout.on("data", (d) => { if (izhod.length < NAJVEC_NASVET * 2) izhod += d; });
    p.stderr.resume();
    p.on("error", no);
    p.on("close", (koda) => (koda === 0 && izhod.trim() ? ok(izhod.trim()) : no(new Error(`svetovalec ni odgovoril (koda ${koda ?? "prekinjeno"})`))));
  });

async function imaProgram(ime: string): Promise<boolean> {
  for (const mapa of (process.env.PATH ?? "").split(path.delimiter).concat(path.join(process.env.HOME ?? "", ".local/bin"))) {
    if (mapa && (await access(path.join(mapa, ime), 1).then(() => true, () => false))) return true;
  }
  return false;
}

export async function stanjeSvetovalca(dir?: string): Promise<{ naVoljo: Svetovalec[]; izbran: Svetovalec | null }> {
  const root = resolveDataDir(dir);
  if (!(await access(path.join(root, ZASTAVICA)).then(() => true, () => false))) return { naVoljo: [], izbran: null };
  const naVoljo: Svetovalec[] = [];
  for (const s of SVETOVALCI) if (await imaProgram(s)) naVoljo.push(s);
  const z = await readJsonFile<{ agent?: unknown }>(root, NASTAVITEV).catch(() => null);
  return { naVoljo, izbran: naVoljo.find((s) => s === z?.agent) ?? null };
}

export async function izberiSvetovalca(agent: unknown, dir?: string): Promise<void> {
  const izbran = SVETOVALCI.find((s) => s === agent) ?? null;
  await writeJson(resolveDataDir(dir), NASTAVITEV, { agent: izbran });
}

export async function svetovalecLastnik(token: string | null, nov?: { agent?: unknown }, dir?: string) {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (nov) await izberiSvetovalca(nov.agent, root);
  return stanjeSvetovalca(root);
}

export async function vprasajSvetovalca(vprasanje: string, dir?: string, zagon: Zagon = zazeni): Promise<{ ok: true; nasvet: string; kdo: Svetovalec } | { ok: false; napaka: string }> {
  const root = resolveDataDir(dir);
  const { izbran } = await stanjeSvetovalca(root);
  if (!izbran) return { ok: false, napaka: "Svetovalec ni izbran." };
  if (await samoMojeNaprave(root).catch(() => true)) return { ok: false, napaka: "Vklopljeno je »Samo moje naprave«: vprašanje ne gre v oblak." };
  const v = vprasanje.trim().slice(0, NAJVEC_VPRASANJE);
  if (!v) return { ok: false, napaka: "Prazno vprašanje." };
  // ključi API iz okolja ne smejo preglasiti prijave programa (in iti v račun po porabi)
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CODE_DISABLE_FILE_MENTIONS: "1" };
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "XAI_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY"]) delete env[k];
  const cwd = await mkdtemp(path.join(tmpdir(), "lina-svetovalec-"));
  let izid: { ok: true; nasvet: string; kdo: Svetovalec } | { ok: false; napaka: string };
  try {
    const nasvet = await zagon(izbran, ARGUMENTI[izbran](`Odgovori kot svetovalec, kratko in konkretno, brez uporabe orodij.\n\n${v}`), cwd, env);
    izid = { ok: true, nasvet: nasvet.slice(0, NAJVEC_NASVET), kdo: izbran };
  } catch (e) {
    izid = { ok: false, napaka: e instanceof Error ? e.message : "svetovalec ni odgovoril" };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
  // lastnik vidi, kaj je šlo v oblak
  await appendFile(path.join(root, "svetovanja.jsonl"), `${JSON.stringify({ cas: new Date().toISOString(), kdo: izbran, vprasanje: v, ok: izid.ok })}\n`, { mode: 0o600 });
  return izid;
}

export const orodjeSvetovalca = (root: string): OrodjeOrkestratorja => ({
  razred: "branje",
  definicija: {
    ime: IME_ORODJA_SVETOVALCA,
    opis: "Vprasaj zmogljivejsi model za nasvet, kadar se ti zatakne ali nisi prepričan (nacrt, napaka, presoja). Vidi SAMO tvoje vprasanje, zato napisi vse potrebno; skrivnosti in osebnih podatkov ne pošiljaj.",
    parametri: { type: "object", properties: { vprasanje: { type: "string" } }, required: ["vprasanje"] },
  },
  izvedi: async (a) => {
    const r = await vprasajSvetovalca(String(a.vprasanje ?? ""), root);
    return r.ok ? { ok: true, rezultat: `Nasvet (${r.kdo}), preveri ga:\n${r.nasvet}` } : { ok: false, napaka: r.napaka };
  },
});
