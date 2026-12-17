/**
 * Dodatek Programi (CLI-Anything): ko ga lastnik vklopi, model v nalogi Claude Code dobi imena nameščenih cli-anything-<program>
 * (asistent.server.ts besediloZPrograni). Vsako dejanje programa še vedno gre skozi podpisano odobritev na telefonu.
 * Revizija dodatkov 17. 12. 2026: stikalo je bilo mrtvo (izvajalec ni dobil seznama).
 */
import { access, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const IME = /^cli-anything-([a-z0-9][a-z0-9_.-]{0,60})$/;
const NAJVEC = 40;

/** Imena (brez predpone) izvršljivih cli-anything-<ime> v PATH in ~/.local/bin; relativne mape se preskočijo. */
export async function nameceniProgrami(mape = (process.env.PATH ?? "").split(path.delimiter).concat(path.join(homedir(), ".local", "bin"))): Promise<string[]> {
  const imena = new Set<string>();
  for (const mapa of mape) {
    if (!mapa || !path.isAbsolute(mapa)) continue;
    for (const ime of await readdir(mapa).catch(() => [] as string[])) {
      const m = IME.exec(ime);
      if (m && !imena.has(m[1]!) && (await stat(path.join(mapa, ime)).then((s) => s.isFile(), () => false)) && (await access(path.join(mapa, ime), 1).then(() => true, () => false))) imena.add(m[1]!);
    }
  }
  return [...imena].sort().slice(0, NAJVEC);
}

/** Seznam za model samo, ko je stikalo Programi vklopljeno; napaka pri branju pravil = izklopljeno. */
export async function programiZaModel(pravila: () => Promise<{ dodatki?: { programi?: boolean } }>, najdi = nameceniProgrami): Promise<string[]> {
  const vklopljen = await pravila().then((p) => p.dodatki?.programi === true, () => false);
  return vklopljen ? najdi() : [];
}
