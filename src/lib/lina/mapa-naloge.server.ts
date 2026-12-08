/**
 * Mapa naloge: gumb z mapo v seji naloge. Svoj modul, ker bere projekt in meje orodij asistentke; modul zapiskov je na poti
 * tajnice in teh ne sme uvažati.
 */
import { lstat, readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { ownerExists, requireOwner } from "./auth.server.ts";
import { t } from "./besedila.ts";
import { resolveDataDir } from "./store.server.ts";
import { privzetiZagon, zazeniUpravitelj, type IzidOdpiranja, type ZagonOdpiranja } from "./zapiski.server.ts";

/** Največ vnosov mape naloge, ki jih pokaže seja (ostale lastnik vidi v upravitelju datotek). */
export const NAJVEC_VNOSOV_MAPE_NALOGE = 40;

export type IzidMapeNaloge = IzidOdpiranja & { datoteke: Array<{ ime: string; mapa: boolean }>; vec: number };

/**
 * Gumb z mapo v seji naloge: odpre delovno mapo projekta in našteje, kaj je v njej. Pot je samo iz podpisanega zapisa projekta,
 * nikoli iz zahteve; odpre se samo, če je po razrešitvi povezav še vedno mapa (naloga jo lahko med delom zamenja z datoteko,
 * upravitelj pa bi za datoteko zagnal njen program).
 */
export async function odpriMapoProjekta(
  token: string | null,
  projektId: unknown,
  dir?: string,
  zagon: ZagonOdpiranja = privzetiZagon,
  platform?: NodeJS.Platform,
  env?: NodeJS.ProcessEnv,
  izLupine = false,
): Promise<IzidMapeNaloge> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  // brez gesla dobi lokalno sejo vsak lokalni proces: kot pri ukazih nalog velja samo okno lupine
  if (!izLupine && !(await ownerExists(root))) throw new Error("geslo");
  const ni: IzidMapeNaloge = { ok: false, mapa: "", razlog: t("mapaNalogeNi"), datoteke: [], vec: 0 };
  const { preberiProjekt } = await import("./projekt.server.ts");
  const p = typeof projektId === "string" ? await preberiProjekt(root, projektId) : null;
  if (!p?.delovnaMapa || !path.isAbsolute(p.delovnaMapa)) return ni;
  // zadnji del poti mora biti prava mapa, ne povezava: naloga, ki piše v nadrejeno mapo, bi jo sicer preusmerila kamor koli
  const jeMapa = async (pot: string) => (await lstat(pot).catch(() => null))?.isDirectory() === true;
  const mapa = await realpath(p.delovnaMapa).catch(() => null);
  if (!mapa) return ni;
  // naloga lahko svojo mapo zamenja s povezavo drugam: razrešena pot ne sme biti mapa podatkov Line, sistemska, skrita (~/.ssh) ali prepovedana
  const { mejeOrodijOrkestratorja, prepovedaneBrezPodpisa, razlogMape } = await import("./claude-naloge.server.ts");
  const meje = await mejeOrodijOrkestratorja(root);
  const dom = await realpath(homedir()).catch(() => homedir());
  const prepovedane = [...meje.prepovedane, ...(await prepovedaneBrezPodpisa(root))];
  const vDomu = path.relative(dom, mapa);
  const skrita = !vDomu.startsWith("..") && !path.isAbsolute(vDomu) && vDomu.split(path.sep).some((x) => x.startsWith("."));
  if (razlogMape(mapa, dom, meje.podatki) || skrita || prepovedane.some((k) => mapa === k || mapa.startsWith(k + path.sep))) return ni;
  const prebrano = await readdir(mapa, { withFileTypes: true }).catch(() => null);
  if (!prebrano) return ni;
  const vnosi = prebrano
    .map((v) => ({ ime: v.name, mapa: v.isDirectory() }))
    .sort((a, b) => Number(b.mapa) - Number(a.mapa) || a.ime.localeCompare(b.ime));
  // med preverbo in branjem je naloga pot lahko zamenjala s povezavo: seznam velja samo, če pot še vedno vodi v isto mapo
  if (!(await jeMapa(p.delovnaMapa)) || (await realpath(p.delovnaMapa).catch(() => null)) !== mapa) return ni;
  const izid = await zazeniUpravitelj(mapa, zagon, platform, env);
  return { ...izid, datoteke: vnosi.slice(0, NAJVEC_VNOSOV_MAPE_NALOGE), vec: Math.max(0, vnosi.length - NAJVEC_VNOSOV_MAPE_NALOGE) };
}
