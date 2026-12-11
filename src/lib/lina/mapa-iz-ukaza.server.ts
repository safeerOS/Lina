import { mkdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

/**
 * Lastnik 11. 12. 2026: »ji uporabnik s tem, da pove katere mape in kaj mora narediti, da ustrezna dovoljenja«.
 * Mapa je imenovana samo v lastnikovih besedah (cilj naloge z odobrenim načrtom, nikoli izid orodja ali besedilo modela):
 * s celo potjo ali kot »mapa <ime>«. Vrne izvor (za branje) in cilj kopije v ~/Lina-naloge; skrite, tuje in domača mapa ne.
 */
export async function mapaIzUkaza(root: string, nalogaId: string | undefined, zahtevana: string): Promise<{ izvor: string; cilj: string } | null> {
  if (!nalogaId || !zahtevana) return null;
  const { orkestrator } = await import("./orkestrator.server.ts");
  const s = await orkestrator(root).preberi(nalogaId).catch(() => null);
  if (!s || s.odobrenNacrt !== true || s.okuzeno) return null;
  const ukaz = s.cilj.split("\n\n[Pripravljena delovna mapa:")[0]!;
  const dom = await realpath(homedir()).catch(() => homedir());
  const surova = zahtevana.startsWith("~/") ? path.join(dom, zahtevana.slice(2)) : path.isAbsolute(zahtevana) ? zahtevana : path.join(dom, zahtevana);
  const izvor = await realpath(surova).catch(() => null);
  if (!izvor || izvor === dom || !izvor.startsWith(`${dom}${path.sep}`)) return null;
  const rel = path.relative(dom, izvor);
  if (rel.split(path.sep).some((d) => d.startsWith("."))) return null;
  if (!(await stat(izvor).catch(() => null))?.isDirectory()) return null;
  const ime = path.basename(izvor).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const imenovana = [izvor, `~/${rel}`].some((p) => ukaz.includes(p)) || new RegExp(`(?:^|\\s)(?:map\\p{L}{0,2}|folder|directory)\\s+[»"']?${ime}(?![\\p{L}\\p{N}_-])`, "iu").test(ukaz);
  if (!imenovana) return null;
  const koren = path.join(dom, "Lina-naloge");
  await mkdir(koren, { recursive: true, mode: 0o700 });
  return { izvor, cilj: path.join(koren, `${path.basename(izvor)}-kopija-${Date.now().toString(36)}`) };
}
