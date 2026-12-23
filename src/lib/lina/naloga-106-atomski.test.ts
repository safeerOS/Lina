/**
 * NALOGA-106: atomski zapisi na Windows (isti razred kot NALOGA-97 a3/a4). Na pravem Windows rename cez datoteko, ki jo kdo bere, vrne
 * EPERM (sonda 97: ~70 % zapisov); ustvarjanje z O_EXCL/link cez ime v brisanju vrne EPERM. Preizkus gre skozi JAVNI vstop (orodje
 * orkestratorja, sifriranje skrivnosti) s simulirano platformo (platforma.server.ts) in laznim fs: rename/link iz node:fs/promises sta
 * zamenjana za vse module (syncBuiltinESMExports), zato pade tudi koda, ki klice rename neposredno.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { odsifrirajSkrivnost, sifrirajSkrivnost } from "./keys.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { simulacijaPlatforme, type Platforma } from "./platforma.server.ts";
import { zasedenoIme } from "./store.server.ts";

const fsp = createRequire(import.meta.url)("node:fs/promises") as typeof import("node:fs/promises");
const eperm = () => Object.assign(new Error("EPERM: operation not permitted (lazno, kot Windows)"), { code: "EPERM" });

/** Lazen fs in platforma samo med `fn`; vedno povrne izvirnik. */
async function zLaznim<T>(platforma: Platforma, zamenjave: Partial<Pick<typeof fsp, "rename" | "link">>, fn: () => Promise<T>): Promise<T> {
  const prej = { rename: fsp.rename, link: fsp.link };
  Object.assign(fsp, zamenjave);
  syncBuiltinESMExports();
  simulacijaPlatforme.platforma = platforma;
  try {
    return await fn();
  } finally {
    simulacijaPlatforme.platforma = null;
    Object.assign(fsp, prej);
    syncBuiltinESMExports();
  }
}

async function okolje() {
  const baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n106-")));
  const root = path.join(baza, "podatki");
  const proj = path.join(baza, "projekt");
  for (const m of [root, proj]) await mkdir(m, { recursive: true });
  const podpisi = { podpisMap: await podpisSeznama(root, "mape", [proj]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) };
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [proj], naloge: [], prepovedane: [], ...podpisi }));
  return { root, proj };
}

describe("NALOGA-106: zapis orkestratorja na Windows", () => {
  it("zapisi_datoteko (prepis) po dveh EPERM na rename uspe; vsebina je nova, lazni rename je bil res klican", async () => {
    const { root, proj } = await okolje();
    const cilj = path.join(proj, "opis.md");
    await writeFile(cilj, "stara vsebina\n");
    const orodje = orodjaLine(root).find((o) => o.definicija.ime === "zapisi_datoteko");
    assert.ok(orodje);
    const pravi = fsp.rename;
    let zavrnjeno = 0;
    const r = await zLaznim("win32", {
      rename: async (a, b) => {
        if (String(b) === cilj && zavrnjeno < 2) { zavrnjeno++; throw eperm(); }
        return pravi(a, b);
      },
    }, () => orodje.izvedi({ pot: cilj, vsebina: "nova vsebina\n", prepisi: true, celotna: true }, { nalogaId: "o-0000000000000000", signal: new AbortController().signal }));
    assert.equal("ok" in r && r.ok, true, JSON.stringify(r));
    assert.equal(zavrnjeno, 2, "lazni rename je bil klican za cilj");
    assert.equal(await readFile(cilj, "utf8"), "nova vsebina\n");
    assert.deepEqual(readdirSync(proj).filter((d) => d.includes(".lina-zapis")), [], "zacasna datoteka ne ostane");
  });
});

describe("NALOGA-106: kljuc sifriranja (keys.server), ko link vrne EPERM", () => {
  // drug proces je .kljuc ze ustvaril; nas link cez isto ime na Windows vrne EPERM (ne EEXIST)
  const zmagovalec = Buffer.alloc(32, 7);
  const link = async (_a: unknown, b: unknown) => {
    await writeFile(String(b), zmagovalec, { mode: 0o600 });
    throw eperm();
  };

  it("win32: EPERM pomeni »zasedeno« - uporabi se zmagovalni kljuc, sifra se odsifrira", async () => {
    const dir = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n106-k-")));
    const sifra = await zLaznim("win32", { link }, () => sifrirajSkrivnost("skrivnost-106", dir));
    assert.ok((await readFile(path.join(dir, ".kljuc"))).equals(zmagovalec), "kljuc na disku je zmagovalni");
    assert.equal(await odsifrirajSkrivnost(sifra, dir), "skrivnost-106");
  });

  it("linux: EPERM ostane napaka (vedenje nespremenjeno)", async () => {
    const dir = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n106-kl-")));
    await assert.rejects(zLaznim("linux", { link }, () => sifrirajSkrivnost("x", dir)), /EPERM/);
  });

  it("win32: EPERM, ko .kljuc NE obstaja (FAT brez trdih povezav), ostane prava napaka EPERM (slepi pregled 106)", async () => {
    const dir = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n106-kf-")));
    await assert.rejects(zLaznim("win32", { link: async () => { throw eperm(); } }, () => sifrirajSkrivnost("x", dir)), /EPERM/);
  });
});

describe("NALOGA-106: zasedenoIme (wx, link, mkdir)", () => {
  it("EEXIST vedno; EPERM samo na Windows in samo, ce ime obstaja; ENOENT/EACCES nikoli", async () => {
    const dir = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n106-z-")));
    const obstaja = path.join(dir, "a");
    await writeFile(obstaja, "x");
    const ni = path.join(dir, "b");
    assert.equal(await zasedenoIme("EEXIST", ni, "linux"), true);
    assert.equal(await zasedenoIme("EEXIST", ni, "win32"), true);
    assert.equal(await zasedenoIme("EPERM", obstaja, "win32"), true);
    assert.equal(await zasedenoIme("EPERM", ni, "win32"), false, "EPERM brez imena: prava napaka (zascitena mapa, FAT)");
    assert.equal(await zasedenoIme("EPERM", obstaja, "linux"), false, "Linux nespremenjen");
    assert.equal(await zasedenoIme("EACCES", obstaja, "win32"), false);
    assert.equal(await zasedenoIme("ENOENT", obstaja, "win32"), false);
  });
});

// Staticna preverba: nov neposreden rename v src/lib/lina mora skozi zamenjajDatoteko (store.server.ts). Izjeme s stevilom vrstic in razlogom.
const IZJEME: Record<string, { n: number; razlog: string }> = {
  "dovoljenje-iz-narocila.server.ts": { n: 2, razlog: "angleski glagol »rename« v seznamih besed (beseda, ne klic datotecnega sistema)" },
  "fs-stevec.ts": { n: 2, razlog: "pomocnik preizkusov: steje klice rename (ni zapis)" },
  "gcloud-namestitev.server.ts": { n: 2, razlog: "renameSync mape SDK ob namestitvi (sinhrona pot; NALOGA-106 odprto)" },
  "kazalec-zaslona.server.ts": { n: 2, razlog: "renameSync kazalca Linin zaslon v $XDG_RUNTIME_DIR (sinhrona pot ob zagonu zaslona, samo Linux; prehodne napake Windows ne obstajajo)" },
  "namen-cilja.ts": { n: 2, razlog: "angleski glagol »rename« v vzorcih narocil (beseda, ne klic datotecnega sistema)" },
  "mapa-po-rocaju.server.ts": { n: 2, razlog: "0.2.64: renameSync med odprtima mapama (deskriptorja, openat) peskovnika Lininega zaslona; po poti ne sme, ker program mapo lahko zamenja s povezavo (samo Linux)" },
  "neposredno.server.ts": { n: 2, razlog: "renameSync prenesenega programa Caddy (sinhrona pot; NALOGA-106 odprto)" },
  "ponavljanje-besede.ts": { n: 2, razlog: "angleski glagol »rename« v seznamih besed (beseda, ne klic datotecnega sistema)" },
  "ponavljanje-cas.ts": { n: 1, razlog: "angleski glagol »rename« v vzorcu ukazov (beseda, ne klic datotecnega sistema)" },
  "projekt.server.ts": { n: 1, razlog: "angleski glagol »rename« v vzorcu ukazov, ki spreminjajo datoteke (beseda, ne klic datotecnega sistema)" },
  "tunel.server.ts": { n: 3, razlog: "renameSync programa in zapisa (sinhrona pot; NALOGA-106 odprto)" },
  "zagon-lina.mjs": { n: 2, razlog: "renameSync zaklepa zagona (sinhrona pot, .mjs; NALOGA-106 odprto)" },
  "stevec-kod.server.ts": { n: 2, razlog: "renameSync stevca kod: sinhrono, O_EXCL, fsync datoteke in mape (zamenjajDatoteko je asinhron in brez fsync)" },
};
// beseda, ne klic: ujame tudi uvoz (rename kot vrednost, npr. .then(rename)) in klic cez vec vrstic
const RENAME = /\brename(?:Sync)?\b/;

describe("NALOGA-106: brez neposrednega rename zunaj store.server.ts", () => {
  it("vsak rename v src/lib/lina (brez preizkusov) gre skozi zamenjajDatoteko ali je na seznamu izjem", () => {
    const koren = path.dirname(fileURLToPath(import.meta.url));
    const dejansko: Record<string, number> = {};
    let pregledanih = 0;
    const obhodi = (mapa: string) => {
      for (const ime of readdirSync(mapa)) {
        const pot = path.join(mapa, ime);
        if (statSync(pot).isDirectory()) { if (ime !== "node_modules") obhodi(pot); continue; }
        if (!/\.(ts|tsx|mjs|js)$/.test(ime) || /\.test\.(ts|tsx|mjs|js)$/.test(ime) || ime === "store.server.ts") continue;
        pregledanih++;
        const n = readFileSync(pot, "utf8").split("\n").filter((v) => RENAME.test(v) && !/^\s*(\/\/|\*|\/\*)/.test(v)).length;
        if (n > 0) dejansko[path.relative(koren, pot).split(path.sep).join("/")] = n;
      }
    };
    obhodi(koren);
    // obs. 0204: preizkus, ki tiho ne pregleda nicesar, ni preizkus
    assert.ok(pregledanih > 200, `pregledanih datotek: ${pregledanih}`);
    const pricakovano = Object.fromEntries(Object.entries(IZJEME).map(([f, v]) => [f, v.n]));
    assert.deepEqual(dejansko, pricakovano, "neposreden rename: uporabi zamenjajDatoteko iz store.server.ts (ali izjema z razlogom)");
  });
});
