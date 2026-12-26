/**
 * Pogovori z Lino v Zedu na disku (lastnik 26. 12. 2026: »svoje delo v Zed varno shraniti in nadaljevati prejsnje naloge«) in trajna
 * dovoljenja za orodja MCP po projektu. Pogovori: <podatki>/zed-seje/<id>.json, mapa 0700, datoteka 0600, zapis atomaren; brez vrstic s
 * skrivnostmi. Stikalo je isto kot za spomin nalog; brisanje pogovora je v Zedu. Vsebina datotek in razlike se ne shranijo.
 * shortcut: isti pogovor, odprt v dveh procesih hkrati, ohrani zadnji zapis (med potezo ga drug proces ne nalozi); ce bo to pogosto, zdruzi.
 * shortcut: seznam prebere vse shranjene pogovore (najvec NAJVEC_SEJ, vsak do ~200.000 znakov); ce bo pocasen, dodaj kazalo.
 * Komentarji brez sumnikov.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chmod, lstat, mkdir, readdir, readFile, unlink, utimes } from "node:fs/promises";
import path from "node:path";
import { imaPosixDovoljenja } from "./platforma.server.ts";
import { filtrirajSkrivnosti } from "./spomin-nalog.ts";
import { jeSpominNalogVklopljen } from "./spomin-nalog.server.ts";
import { readJsonFile, writeJson } from "./store.server.ts";
import { ID_SEJE_ACP, type DovoljenjaAcp, type SejeAcp, type ShranjenaSejaAcp, type VnosPogovoraAcp } from "./zed-acp.ts";

const MAPA = "zed-seje";
const NAJVEC_SEJ = 1000;
const NAJVEC_ZNAKOV_ZGODOVINE = 200_000;
const NAJVEC_BAJTOV = 2 * 1024 * 1024;
/** Brez casa zagona procesa (Windows): poteza, za katero je drug ziv proces dal znak pred manj kot toliko, se tece; starejsa je prekinjena (pid je lahko ze od drugega programa). */
const ZASEDENA_MS = 10 * 60_000;
/** Znak zivljenja med potezo (cas datoteke): dovoljenje v Zedu lahko caka dlje od ZASEDENA_MS. */
const UTRIP_MS = 60_000;
/** Mapa z 0700, tudi ce je ze obstajala z ohlapnejsimi pravicami. */
const zasebna = async (mapa: string): Promise<void> => {
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  if (imaPosixDovoljenja()) await chmod(mapa, 0o700);
};
const ziv = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};
/** Cas zagona procesa (polje 22 v /proc/<pid>/stat): isti pid z drugim casom je drug program. null = ni /proc ali procesa. */
const zagon = (pid: number): string | null => {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? null;
  } catch {
    return null;
  }
};
const jeZapis = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nizi = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const jeVnos = (v: unknown): v is VnosPogovoraAcp => jeZapis(v) && (v.vloga === "uporabnik" || v.vloga === "agent") && typeof v.besedilo === "string";

export function sejeAcp(root: string, utripMs = UTRIP_MS): SejeAcp {
  const mapa = path.join(root, MAPA);
  const imena = async (): Promise<string[]> => (await readdir(mapa).catch(() => [] as string[])).filter((i) => i.endsWith(".json") && ID_SEJE_ACP.test(i.slice(0, -5)));
  const beri = async (id: string): Promise<(ShranjenaSejaAcp & { pid: unknown; zagon: unknown; utrip: number }) | null> => {
    try {
      const pot = path.join(mapa, `${id}.json`);
      const st = await lstat(pot);
      if (!st.isFile() || st.size > NAJVEC_BAJTOV) return null;
      const s: unknown = JSON.parse(await readFile(pot, "utf8"));
      if (!jeZapis(s) || s.v !== 1 || s.id !== id || typeof s.cwd !== "string" || typeof s.naslov !== "string" || typeof s.cas !== "string" || !Number.isFinite(Date.parse(s.cas))) return null;
      if (!nizi(s.potek) || !nizi(s.zadnje) || !Number.isSafeInteger(s.stevilka) || !Array.isArray(s.zgodovina) || !s.zgodovina.every(jeVnos)) return null;
      return { id, cwd: s.cwd, naslov: s.naslov, cas: s.cas, potek: s.potek, zadnje: s.zadnje, stevilka: s.stevilka as number, zgodovina: s.zgodovina.map(({ vloga, besedilo }) => ({ vloga, besedilo })), prekinjeno: s.prekinjeno === true, pid: s.pid, zagon: s.zagon, utrip: st.mtimeMs };
    } catch {
      return null; // ni ga ali je poskodovan: Zed dobi »ni med shranjenimi«
    }
  };
  /** Zapisi po vrsti: kasnejse stanje pogovora ne sme prehiteti prejsnjega, brisanje ne zapisa. */
  let vrsta: Promise<unknown> = Promise.resolve();
  const vVrsti = <T>(delo: () => Promise<T>): Promise<T> => {
    const zdaj = vrsta.then(delo, delo);
    vrsta = zdaj.catch(() => undefined);
    return zdaj;
  };
  /** Pogovori, ki jih je ta proces zapisal ali nalozil: ce datoteke ni vec, jih je uporabnik izbrisal. */
  const znani = new Set<string>();
  /** Pogovori, v katerih ta proces zdaj dela. */
  const vDelu = new Set<string>();
  /** Koncani pogovori, ki jih disk ni sprejel: na njem se pise »prekinjeno« in drugo okno jih ne odpre, zato zapis ob utripu ponovimo. */
  const dolg = new Map<string, ShranjenaSejaAcp>();
  setInterval(() => {
    const zdaj = new Date();
    for (const s of dolg.values()) void vVrsti(async () => (dolg.get(s.id) === s ? zapisiSejo(s) : undefined)).catch(() => undefined);
    // tudi dolg: brez utripa bi ga drugo okno (Windows) po ZASEDENA_MS odprlo, pozen zapis pa bi mu delo prepisal
    for (const id of new Set([...vDelu, ...dolg.keys()])) void utimes(path.join(mapa, `${id}.json`), zdaj, zdaj).catch(() => undefined);
  }, utripMs).unref();
  /** Zapisal ga je drug proces, ki se tece. */
  const vDrugem = (s: { pid: unknown; zagon: unknown; utrip: number }): boolean =>
    typeof s.pid === "number" && s.pid !== process.pid && ziv(s.pid) && (typeof s.zagon === "string" ? zagon(s.pid) === s.zagon : Date.now() - s.utrip < ZASEDENA_MS);
  const zapisi = async (s: ShranjenaSejaAcp): Promise<void> => {
    if (!ID_SEJE_ACP.test(s.id)) return;
    if (s.prekinjeno) vDelu.add(s.id);
    else vDelu.delete(s.id);
    if (!(await jeSpominNalogVklopljen(root))) {
      // spomin je bil izklopljen med potezo: nove vsebine ni, ze shranjen pogovor pa ne sme ostati oznacen kot prekinjen
      const stara = !s.prekinjeno && znani.has(s.id) ? await beri(s.id) : null;
      if (!stara?.prekinjeno) return;
      const { utrip: _, ...zapis } = stara;
      return writeJson(mapa, `${s.id}.json`, { v: 1, ...zapis, prekinjeno: false });
    }
    // vnos ostane tudi, ko je v njem sama skrivnost: sicer bi se kot prekinjena nadaljevala prejsnja, ze koncana naloga
    const zgodovina = s.zgodovina.map((v) => ({ vloga: v.vloga, besedilo: filtrirajSkrivnosti(v.besedilo) || "(sporočilo ni shranjeno)" }));
    for (let znakov = zgodovina.reduce((n, v) => n + v.besedilo.length, 0); znakov > NAJVEC_ZNAKOV_ZGODOVINE && zgodovina.length > 1; ) znakov -= zgodovina.shift()!.besedilo.length;
    if (zgodovina.length === 1 && zgodovina[0]!.besedilo.length > NAJVEC_ZNAKOV_ZGODOVINE) zgodovina[0]!.besedilo = zgodovina[0]!.besedilo.slice(0, NAJVEC_ZNAKOV_ZGODOVINE).replace(/[\uD800-\uDBFF]$/, "");
    await zasebna(mapa);
    // uporabnik ga je izbrisal (tudi v drugem oknu): v se odprtem pogovoru dela naprej, na disk se ne vrne
    if (znani.has(s.id) && !(await lstat(path.join(mapa, `${s.id}.json`)).catch(() => null))) return;
    await writeJson(mapa, `${s.id}.json`, { v: 1, pid: process.pid, zagon: zagon(process.pid), ...s, naslov: filtrirajSkrivnosti(s.naslov), potek: s.potek.map(filtrirajSkrivnosti).filter(Boolean), zadnje: s.zadnje.filter((p) => filtrirajSkrivnosti(p) === p), zgodovina });
    znani.add(s.id);
    const vsa = await imena();
    if (vsa.length <= NAJVEC_SEJ) return;
    const casi = await Promise.all(vsa.map(async (i) => ({ i, t: await lstat(path.join(mapa, i)).then((x) => x.mtimeMs, () => 0) })));
    for (const { i, t } of casi.sort((a, b) => b.t - a.t).slice(NAJVEC_SEJ)) {
      // medtem zapisan ali odprt v drugem oknu: brisanje bi mu tiho vzelo pogovor, naslednji zapis pa ga ne vrne (znani)
      const z = await beri(i.slice(0, -5));
      if (z && (z.utrip !== t || vDrugem(z))) continue;
      znani.delete(i.slice(0, -5));
      await unlink(path.join(mapa, i)).catch(() => undefined);
    }
  };
  const zapisiSejo = async (s: ShranjenaSejaAcp): Promise<void> => {
    dolg.delete(s.id);
    try {
      await zapisi(s);
    } catch (e) {
      if (!s.prekinjeno) dolg.set(s.id, s);
      throw e;
    }
  };
  return {
    shrani: (s) => vVrsti(() => zapisiSejo(s)),
    async nalozi(id) {
      const s = ID_SEJE_ACP.test(id) ? await beri(id) : null;
      if (!s) return null;
      znani.add(id);
      const { pid: _p, zagon: _z, utrip: _u, ...seja } = s;
      if (s.prekinjeno) return vDrugem(s) ? "zasedena" : seja;
      // odprt pogovor ni najstarejsi: meja NAJVEC_SEJ ga ne sme izbrisati, medtem ko ga uporabnik gleda
      const zdaj = new Date();
      await utimes(path.join(mapa, `${id}.json`), zdaj, zdaj).catch(() => undefined);
      return seja;
    },
    async seznam() {
      const vse = await Promise.all((await imena()).map((i) => beri(i.slice(0, -5))));
      return vse.filter((s) => s !== null).sort((a, b) => Date.parse(b.cas) - Date.parse(a.cas)).map(({ id, cwd, naslov, cas }) => ({ id, cwd, naslov, cas }));
    },
    izbrisi: (id) => vVrsti(async () => {
      if (!ID_SEJE_ACP.test(id)) return;
      vDelu.delete(id);
      dolg.delete(id);
      await unlink(path.join(mapa, `${id}.json`)).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== "ENOENT") throw e;
      });
      znani.delete(id);
    }),
  };
}

const MAPA_DOVOLJENJ = "zed-dovoljenja";

/**
 * Uporabnikov »vedno« za orodje MCP: velja za natanko to mapo in ta odtis orodja. Eno dovoljenje = ena datoteka: preklic v enem procesu se
 * ne more izgubiti, ker drug proces hkrati zapisuje svoje dovoljenje. Neberljiva ali tuja datoteka = ni dovoljenja.
 */
export function dovoljenjaAcp(root: string): DovoljenjaAcp {
  const mapa = path.join(root, MAPA_DOVOLJENJ);
  const ime = (cwd: string, kljuc: string) => `${createHash("sha256").update(JSON.stringify([cwd, kljuc])).digest("hex")}.json`;
  const beri = async (i: string): Promise<Record<string, unknown> | null> => {
    const z: unknown = await readJsonFile<unknown>(mapa, i).catch(() => null);
    return jeZapis(z) && z.v === 1 ? z : null;
  };
  let vrsta: Promise<unknown> = Promise.resolve();
  const vVrsti = <T>(delo: () => Promise<T>): Promise<T> => {
    const zdaj = vrsta.then(delo, delo);
    vrsta = zdaj.catch(() => undefined);
    return zdaj;
  };
  return {
    async je(cwd, kljuc) {
      const z = await beri(ime(cwd, kljuc));
      return z?.cwd === cwd && z.kljuc === kljuc;
    },
    zapomni: (cwd, kljuc) => vVrsti(async () => {
      await zasebna(mapa);
      await writeJson(mapa, ime(cwd, kljuc), { v: 1, cwd, kljuc });
    }),
    pozabi: (cwd) => vVrsti(async () => {
      const vsa = await readdir(mapa).catch((e: NodeJS.ErrnoException) => {
        if (e.code === "ENOENT") return [] as string[];
        throw e;
      });
      for (const i of vsa.filter((x) => /^[0-9a-f]{64}\.json$/.test(x))) if ((await beri(i))?.cwd === cwd) await unlink(path.join(mapa, i));
    }),
  };
}
