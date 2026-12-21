import { lstat, mkdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { ZANIKANJE } from "./hiter-zagon-orkestratorja.server.ts";
import { NAJVEC_CILJ_PROJEKTA } from "./projekt.ts";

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
  // navedeni stavki niso lastnikov ukaz (navedena imena brez presledkov ostanejo)
  const ukaz = s.cilj.split("\n\n[Pripravljena delovna mapa:")[0]!.replace(/["»“„][^"»«“”„]*\s[^"»«“”„]*["«”“]/gu, " ");
  // zanikan ukaz ne daje dovoljenja
  if (ZANIKANJE.test(ukaz)) return null;
  const dom = await realpath(homedir()).catch(() => homedir());
  const surova = zahtevana.startsWith("~/") ? path.join(dom, zahtevana.slice(2)) : path.isAbsolute(zahtevana) ? zahtevana : path.join(dom, zahtevana);
  const izvor = await realpath(surova).catch(() => null);
  if (!izvor || izvor === dom || !izvor.startsWith(`${dom}${path.sep}`)) return null;
  const rel = path.relative(dom, izvor);
  if (rel.split(path.sep).some((d) => d.startsWith("."))) return null;
  if (!(await stat(izvor).catch(() => null))?.isDirectory()) return null;
  const ubezi = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // za imenom sme biti samo presledek, konec ali ločilo; konec odrezanega cilja ne šteje (meja 4000; do 0.2.63 natanko 240)
  const dolzina = s.cilj.replace(/^PROJEKT p-[a-f0-9]+: /, "").length;
  const odrezan = dolzina >= NAJVEC_CILJ_PROJEKTA - 1 || dolzina === 240;
  const meja = odrezan ? "(?=\\s|[.,;!)](?:\\s|$))" : "(?=$|\\s|[.,;!)](?:\\s|$))";
  // cela pot: nadmapa ali začetek imena ne šteje
  const potjo = [izvor, `~/${rel}`].some((p) => new RegExp(`(?<![\\p{L}\\p{N}_~/.-])${ubezi(p)}/?${meja}`, "u").test(ukaz));
  // samo ime velja le za mapo neposredno v domači mapi
  const imenom = path.dirname(izvor) === dom && new RegExp(`(?:^|\\s)(?:map\\p{L}{0,2}|folder|directory)\\s+${ubezi(path.basename(izvor))}${meja}`, "iu").test(ukaz);
  const imenovana = potjo || imenom;
  if (!imenovana) return null;
  const koren = path.join(dom, "Lina-naloge");
  await mkdir(koren, { recursive: true, mode: 0o700 });
  if (!(await lstat(koren)).isDirectory()) return null;
  return { izvor, cilj: path.join(koren, `${path.basename(izvor)}-kopija-${Date.now().toString(36)}`) };
}
