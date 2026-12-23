/**
 * Merilo 20: most med peskovnikom in modelom. Svetovalcev CLI tece ZUNAJ peskovnika, v lastnikovem okolju in s prijavo, ki jo ima tam;
 * po vticnici gresta samo vprasanje in odgovor. Merilo datotek s prijavo ne odpre, ne kopira in jih v peskovnik ne poveze.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { okoljeSvetovalca } from "../src/lib/lina/svetovalec.server.ts";
import { brezImena } from "./peskovnik.ts";

/** Natanko zastavice, s katerimi Lina klice Claude (svetovalec.server.ts, ARGUMENTI.claude): brez orodij, brez MCP, brez seje. */
export const ZASTAVICE_CLAUDE = ["-p", "--safe-mode", "--no-session-persistence", "--tools", "", "--strict-mcp-config", "--disallowedTools", "mcp__*", "--disable-slash-commands"];
/** --safe-mode nastavitev delovne mape ne izklopi (iz nje je CLI zagnal apiKeyHelper, 22. 12. 2026): beri samo lastnikove. */
const SAMO_LASTNIKOVE = ["--setting-sources", "user"];
/** Varovalka narocnine: toliko klicev modela na en tek naloge, potem most odgovarja z napako. */
export const NAJVEC_KLICEV = 80;
export type Most = { zapri: () => void };
/**
 * Program pravega modela, po imenu datoteke ali mape namestitve in tudi za povezavo (claude -> ~/.local/share/claude/versions/2.1.341).
 * Kje je zacasna mapa racunalnika (TMPDIR), o programu v njej ne pove nic.
 * shortcut: kopije pod drugim imenom ne prepozna; pred njo preizkus varuje PATH samo s sistemskimi mapami
 */
export const praviProgram = (pot: string): boolean => [path.resolve(pot), existsSync(pot) ? realpathSync(pot) : ""]
  .map((p) => [tmpdir(), existsSync(tmpdir()) ? realpathSync(tmpdir()) : ""].filter(Boolean).reduce((x, t) => (x.startsWith(path.resolve(t) + path.sep) ? x.slice(path.resolve(t).length) : x), p))
  .some((p) => /(?:^|\/)\.?(?:claude|codex|grok|kimi|opencode|gemini|agy|aider|chatgpt)(?:(?:-(?:cli|code|ai))?\/|(?![a-z])[^/]*$)|\/pi$/i.test(p));

const naprej = (vticnica: string, allowHalfOpen: boolean, obZvezi: (c: Socket) => void, obKoncu: () => void) => new Promise<Most>((r, x) => {
  const zveze = new Set<Socket>();
  const s = createServer({ allowHalfOpen }, (c) => { zveze.add(c); c.on("close", () => zveze.delete(c)); obZvezi(c); });
  s.once("error", x).listen(vticnica, () => r({ zapri: () => { s.close(); for (const c of zveze) c.destroy(); obKoncu(); } }));
});

/**
 * Sprejme samo Linin klic brez orodij (in --version). Vse drugo zavrne: vticnico vidi tudi ukaz, ki ga model zazene v peskovniku, in
 * CLI z orodji bi zanj delal zunaj njega. Vsak klic tece v svoji novi prazni mapi zunaj mape teka: vanjo peskovnik ne more nicesar
 * podtakniti (nastavitev, kavljev, CLAUDE.md). obNapaki pove, da je CLI sam padel (npr. potekla prijava) ali da je dosezena meja klicev:
 * tak tek ne meri Line. `poraba` steje klice naloge; ponovitev cez polnoc dobi isto, zato nove meje ne odpre.
 */
export function mostSvetovalca(vticnica: string, program: string, poraba: { klicev: number }, obNapaki: (opis: string) => void): Promise<Most> {
  const zivi = new Set<ChildProcess>();
  return naprej(vticnica, true, (c) => {
    const kosi: Buffer[] = [];
    const odgovori = (koda: number, izhod: string, napaka: string) => c.end(JSON.stringify({ koda, izhod, napaka }));
    c.on("error", () => undefined);
    c.on("data", (d) => kosi.push(d));
    c.on("end", () => {
      let z: { args?: unknown; vhod?: unknown };
      try { z = JSON.parse(Buffer.concat(kosi).toString("utf8")) as typeof z; } catch { return odgovori(2, "", "neveljavna zahteva"); }
      const args = JSON.stringify(z?.args), razlicica = args === '["--version"]';
      if ((!razlicica && args !== JSON.stringify(ZASTAVICE_CLAUDE)) || typeof z.vhod !== "string") return odgovori(2, "", `most sprejme samo Linin klic svetovalca brez orodij, dobil je ${String(args).slice(0, 200)}`);
      if (!razlicica && ++poraba.klicev > NAJVEC_KLICEV) {
        if (poraba.klicev === NAJVEC_KLICEV + 1) obNapaki(`dosezena je meja ${NAJVEC_KLICEV} klicev modela na nalogo, naslednje je merilo zavrnilo`);
        return odgovori(2, "", `vec kot ${NAJVEC_KLICEV} klicev modela v eni nalogi`);
      }
      const cwd = mkdtempSync(path.join(tmpdir(), "m20-cli-"));
      const p = spawn(program, razlicica ? ["--version"] : [...ZASTAVICE_CLAUDE, ...SAMO_LASTNIKOVE], { cwd, env: okoljeSvetovalca("claude"), stdio: ["pipe", "pipe", "pipe"] });
      zivi.add(p);
      const izhod: Buffer[] = [], napaka: Buffer[] = [];
      p.stdout.on("data", (d: Buffer) => izhod.push(d));
      p.stderr.on("data", (d: Buffer) => napaka.push(d));
      p.stdin.on("error", () => undefined);
      p.on("error", (e) => void napaka.push(Buffer.from(e.message))); // programa ni mogoce zagnati; »close« pride tudi takrat
      p.on("close", (koda, signal) => {
        zivi.delete(p);
        rmSync(cwd, { recursive: true, force: true });
        const n = Buffer.concat(napaka).toString("utf8").slice(0, 2000), ven = Buffer.concat(izhod).toString("utf8");
        if (koda) obNapaki(`svetovalcev program je padel, preveri prijavo (koda ${koda} ${(n.trim() || ven.trim()).slice(0, 300)})`); // »Not logged in« pise CLI na navadni izhod
        odgovori(koda ?? 1, ven, signal ? `prekinjeno (${signal})` : n);
      });
      c.on("close", () => p.kill("SIGKILL")); // Lina je klic prekinila ali pa je merilo ustavljeno
      p.stdin.end(brezImena(z.vhod));
    });
  }, () => { for (const p of zivi) p.kill("SIGKILL"); });
}

/** Lasten streznik OpenAI na 127.0.0.1 tega racunalnika: peskovnik omrezja nima, bajte prenese vticnica. */
export const mostStreznika = (vticnica: string, naslov: URL): Promise<Most> => naprej(vticnica, false, (c) => {
  const s = connect(Number(naslov.port || 80), naslov.hostname);
  s.on("error", () => c.destroy());
  c.on("error", () => s.destroy());
  c.pipe(s).pipe(c);
}, () => undefined);
