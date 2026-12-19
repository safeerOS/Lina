/**
 * Topla seja svetovalca za telefon (lastnik 19. 12. 2026: »ta čas se svetovalec pripravi in se začne pripravljati že ko klic pride,
 * še preden ga Lina prevzame«). Ob prihodu klica se zažene en proces claude (iste zastavice in isto okolje kot klic v
 * svetovalec.server.ts: brez orodij, brez MCP, brez branja datotek) v načinu stream-json; medtem teče posneti pozdrav z razkritjem.
 * Vsak obrat klica je ena vrstica JSON skozi isti proces: izmerjeno 1,0-1,1 s namesto 2,1 s hladnega zagona, seja si zapomni klic.
 * Varovala ostanejo pri klicatelju (tajnica-svetovalec.server.ts): smeSvetovalec, oznake podatkov, preverba odgovora, rok.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { resolveDataDir } from "./store.server.ts";
import { okoljeSvetovalca, ukazTopleSeje } from "./svetovalec.server.ts";
import { zakrijZaPosiljanje } from "./varovala-agentov.ts";

// seja se zapre ob koncu klica (voice.server.ts: /status, odlozitev, prekinitev, bot), po 3 min mirovanja in ob roku odgovora
const MIROVANJE_MS = 3 * 60_000;

/** Klic (CallSid), ki mu pripada tekoca obdelava zahteve: obrat gre samo v sejo istega klica (pregled ECC 19. 12., najdba 1). */
const klicTajnice = new AsyncLocalStorage<string>();
export const vKlicuTajnice = <T>(klic: string, fn: () => T): T => klicTajnice.run(klic, fn);
/** Za obdelavo zahteve klica (voice.server.ts): od te tocke naprej je obdelava vezana na CallSid. */
export const vstopiVKlicTajnice = (klic: string): void => klicTajnice.enterWith(klic);

type Seja = { klic: string; p: ChildProcess; cwd: string; cakajoci: ((v: string | null) => void) | null; vrsta: Promise<unknown>; mirovanje: NodeJS.Timeout | null };
const seje = new Map<string, Seja>();
const zaganjanje = new Map<string, Promise<void>>();
/** Koncani klici (root\nCallSid) in stevec »Ustavi vse« na root: zagon, ki se konca po koncu klica, seje ne objavi (pregled agy/Grok 19. 12.). */
const koncaniKlici = new Set<string>();
const ustavitve = new Map<string, number>();

function zapri(root: string, s: Seja): void {
  if (seje.get(root) === s) seje.delete(root);
  if (s.mirovanje) clearTimeout(s.mirovanje);
  s.cakajoci?.(null);
  s.cakajoci = null;
  s.p.kill("SIGKILL");
  void rm(s.cwd, { recursive: true, force: true }).catch(() => undefined);
}

function ponastaviMirovanje(root: string, s: Seja): void {
  if (s.mirovanje) clearTimeout(s.mirovanje);
  s.mirovanje = setTimeout(() => zapri(root, s), MIROVANJE_MS);
  s.mirovanje.unref();
}

/**
 * Ob vsaki preverjeni zahtevi klica (CallSid). Seja pripada natanko enemu klicu: drug klic vedno zapre staro sejo, da noben klicatelj
 * ne podeduje spomina prejsnjega. Napaka nikoli ne zavre klica: brez seje tajnica uporabi dosedanji hladni klic.
 */
export function zacniToploTajnico(dir: string | undefined, klic: string): Promise<void> {
  const root = resolveDataDir(dir);
  if (koncaniKlici.has(`${root}\n${klic}`)) return Promise.resolve(); // pozen webhook koncanega klica
  const obstojeca = seje.get(root);
  if (obstojeca?.klic === klic) return Promise.resolve();
  if (obstojeca) zapri(root, obstojeca);
  const tece = zaganjanje.get(root);
  // hkraten zagon za drug klic: pocaka prvega in ga nato zamenja (seja vedno pripada klicu, ki jo je zahteval)
  if (tece) return tece.then(() => (seje.get(root)?.klic === klic ? undefined : zacniToploTajnico(root, klic)));
  const ustavitev = ustavitve.get(root) ?? 0;
  const preklican = () => koncaniKlici.has(`${root}\n${klic}`) || (ustavitve.get(root) ?? 0) !== ustavitev;
  const zagon = (async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "lina-tajnica-"));
    const u = await ukazTopleSeje(cwd).catch(() => null);
    if (!u || preklican()) return void (await rm(cwd, { recursive: true, force: true }));
    const p = spawn(u[0], u[1], { cwd, env: okoljeSvetovalca("claude"), stdio: ["pipe", "pipe", "ignore"] });
    const s: Seja = { klic, p, cwd, cakajoci: null, vrsta: Promise.resolve(), mirovanje: null };
    p.on("error", () => zapri(root, s));
    p.on("exit", () => zapri(root, s));
    p.stdin?.on("error", () => zapri(root, s));
    createInterface({ input: p.stdout! }).on("line", (vrstica) => {
      let j: { type?: unknown; result?: unknown };
      try {
        j = JSON.parse(vrstica) as typeof j;
      } catch {
        return;
      }
      if (j.type !== "result" || !s.cakajoci) return;
      const ok = s.cakajoci;
      s.cakajoci = null;
      // napaka programa (is_error) ni odgovor klicatelju; meja odgovora je pri klicatelju (enaka kot hladna pot)
      ok(typeof j.result === "string" && (j as { is_error?: unknown }).is_error !== true ? j.result.trim() || null : null);
    });
    seje.set(root, s);
    ponastaviMirovanje(root, s);
  })()
    .catch(() => undefined)
    .finally(() => zaganjanje.delete(root));
  zaganjanje.set(root, zagon);
  return zagon;
}

/** En obrat skozi toplo sejo. null = seje ni, rok ali napaka: klicatelj nadaljuje po dosedanji poti. */
export async function vprasajToplo(dir: string | undefined, poziv: string, signal: AbortSignal, najvec: number): Promise<string | null> {
  const klic = klicTajnice.getStore();
  if (!klic) return null;
  const root = resolveDataDir(dir);
  await zaganjanje.get(root);
  const s = seje.get(root);
  if (!s || s.klic !== klic || signal.aborted) return null;
  const obrat = s.vrsta.then(
    () =>
      new Promise<string | null>((ok) => {
        if (seje.get(root) !== s || signal.aborted) return ok(null);
        ponastaviMirovanje(root, s);
        // rok: nepopoln odgovor ne sme priti v naslednji obrat, zato se seja zapre (naslednji obrat gre po hladni poti);
        // po odgovoru se poslusalec odstrani, sicer bi poznejsi rok tega obrata ubil toplo sejo (pregled ECC, najdba 2)
        const obRoku = () => zapri(root, s);
        signal.addEventListener("abort", obRoku, { once: true });
        s.cakajoci = (v) => {
          signal.removeEventListener("abort", obRoku);
          ok(v === null ? null : v.slice(0, najvec));
        };
        const besedilo = zakrijZaPosiljanje(poziv).besedilo;
        s.p.stdin?.write(`${JSON.stringify({ type: "user", message: { role: "user", content: besedilo } })}\n`);
      }),
  );
  s.vrsta = obrat.catch(() => null);
  return obrat;
}

/** Konec klica (samo seja tega klica) ali »Ustavi vse« (brez klica: vsaka seja). */
export function koncajToploTajnico(dir?: string, klic?: string): void {
  const root = resolveDataDir(dir);
  if (klic) {
    const kljuc = `${root}\n${klic}`;
    koncaniKlici.add(kljuc);
    setTimeout(() => koncaniKlici.delete(kljuc), 2 * MIROVANJE_MS).unref(); // omejen spomin; webhooki klica pridejo v sekundah
  } else ustavitve.set(root, (ustavitve.get(root) ?? 0) + 1);
  const s = seje.get(root);
  if (s && (!klic || s.klic === klic)) zapri(root, s);
}
