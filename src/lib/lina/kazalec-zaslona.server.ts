/**
 * Kazalec $XDG_RUNTIME_DIR/lina/linin-zaslon.pot: ena vrstica z absolutno potjo mape podatkov Line. Safeer Link (Safeer Control) po njem
 * najde linin-zaslon.okolje, ko je mapa izbrana (readChosenDir) in ne LINA_DATA ali privzeta. Dogovor s sejo Linux 17. 12. 2026.
 * Po sesutju lahko ostane: Safeer zapis vseeno zavrne s preverbo pid + zagon.
 */
import { chmodSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const IME = "linin-zaslon.pot";

/** $XDG_RUNTIME_DIR/lina: ustvari 0700, sprejme samo pravo mapo istega uid (ne simbolne povezave); uporablja jo tudi povezava-os.server.ts. */
export function mapa(run: string | undefined): string | null {
  if (!run || !path.isAbsolute(run)) return null;
  const m = path.join(run, "lina");
  try {
    mkdirSync(m, { mode: 0o700 });
  } catch { /* že obstaja */ }
  try {
    const s = lstatSync(m);
    // simbolna povezava ali tuja mapa: kazalec bi pisal drugam ali ga bral kdo drug
    if (!s.isDirectory() || (typeof process.getuid === "function" && s.uid !== process.getuid())) return null;
    if ((s.mode & 0o777) !== 0o700) chmodSync(m, 0o700);
    return m;
  } catch {
    return null;
  }
}

/** Zapiše kazalec atomarno (začasna datoteka + rename). false = ni XDG_RUNTIME_DIR, pot ni absolutna ali mapa ni varna. */
export function zapisiKazalecZaslona(root: string, run = process.env.XDG_RUNTIME_DIR): boolean {
  if (!path.isAbsolute(root) || /[\r\n]/.test(root)) return false;
  const m = mapa(run);
  if (!m) return false;
  const zac = path.join(m, `.${IME}.${process.pid}`);
  try {
    rmSync(zac, { force: true }); // ostanek po sesutju z istim pid: nova datoteka vedno 600
    writeFileSync(zac, `${root}\n`, { mode: 0o600, flag: "wx" });
    renameSync(zac, path.join(m, IME));
    return true;
  } catch {
    rmSync(zac, { force: true });
    return false;
  }
}

/** Odstrani kazalec samo, če kaže na to mapo (druga Lina z drugo mapo ostane). */
export function odstraniKazalecZaslona(root: string, run = process.env.XDG_RUNTIME_DIR): void {
  if (!run || !path.isAbsolute(run)) return;
  const f = path.join(run, "lina", IME);
  try {
    if (readFileSync(f, "utf8").trim() === root) rmSync(f, { force: true });
  } catch { /* ni kazalca */ }
}
