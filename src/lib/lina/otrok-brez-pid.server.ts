import { ChildProcess } from "node:child_process";

const OZNAKA = Symbol.for("lina.kill.brez-pid");

/**
 * Program, ki se ni zagnal, nima številke procesa, Node pa v kill() signal vseeno pošlje: na neinicializirano številko. Izmerjeno 24. 12. 2026
 * (Node 22): naključen tuj proces ali 0, torej cela Linina procesna skupina - Lina je ustavila samo sebe. Popravek je na prototipu, ker kill()
 * kliče približno 50 mest in tudi Node sam (rok, preklic). Klic je izrecen: ob "sideEffects": false bi gradnja goli uvoz izpustila.
 */
export function brezSignalaNezagnanim(): void {
  const p = ChildProcess.prototype as ChildProcess & { [OZNAKA]?: true };
  if (p[OZNAKA]) return;
  p[OZNAKA] = true;
  const izvirni = p.kill;
  p.kill = function (this: ChildProcess, signal) {
    return this.pid === undefined ? false : izvirni.call(this, signal);
  };
}
