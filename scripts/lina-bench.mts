// F6: klop upravljanja racunalnika na Xvfb: node --experimental-strip-types scripts/lina-bench.mts [porocilo.json]
// Zunanji tek se zazene znova prek scripts/preizkus/zaslon-xvfb.sh (lasten Xvfb, vodilo seje in AT-SPI); notranji tek zavrne vsak
// zaslon, ki ga ni zagnal ta tek (nikoli pravi zaslon), odpre okno scripts/preizkus/okno-atspi.py, izvede stalni nabor nalog z
// orodji upravljanja in zapise porocilo JSON (casi in uspeh dejanj). Potrebuje Xvfb, metacity, xdotool, python3-gi (CI: namesti jih korak).
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NALOGA_KLOPI, NALOGE_KLOPI, NASLOV_OKNA_KLOPI, dejstvaIzProc, razlogZavrnitveKlopi, zazeniKlop } from "../src/lib/lina/klop-racunalnika.server.ts";

const KOREN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const izhodArg = process.argv[2];

if (process.env.LINA_ZASLON_IZOLIRANO !== "1") {
  // zunanji tek: env -i v zaslon-xvfb.sh pobrise okolje, zato gre pot porocila kot argument (absolutna)
  const izhod = path.resolve(izhodArg ?? `klop-racunalnika-${Date.now()}.json`);
  const r = spawnSync("bash", [path.join(KOREN, "scripts", "preizkus", "zaslon-xvfb.sh"), process.execPath, "--experimental-strip-types", fileURLToPath(import.meta.url), izhod], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}

const razlog = razlogZavrnitveKlopi(dejstvaIzProc());
if (razlog) {
  process.stderr.write(`ZAVRNJENO: ${razlog}\n`);
  process.exit(3);
}
if (!izhodArg || !path.isAbsolute(izhodArg)) {
  process.stderr.write("ZAVRNJENO: notranji tek potrebuje absolutno pot porocila\n");
  process.exit(2);
}

const { orodjaUpravljanja } = await import("../src/lib/lina/upravljanje-zaslona.server.ts");
const otroci: ChildProcess[] = [];
const pocakaj = (ms: number) => new Promise((r) => setTimeout(r, ms));
let koda = 1;
const zazeni = (ukaz: string, argumenti: string[]) => {
  const p = spawn(ukaz, argumenti, { stdio: "ignore" });
  p.on("error", (e) => process.stderr.write(`${ukaz}: ${e.message}\n`)); // manjkajoc program: brez tega bi node padel mimo finally
  otroci.push(p);
};
// prekinitev preskoci finally: otroke ustavi tudi tu
for (const [signal, izhodnaKoda] of [["SIGINT", 130], ["SIGTERM", 143]] as const)
  process.once(signal, () => {
    for (const p of otroci) p.kill("SIGKILL");
    process.exit(izhodnaKoda);
  });
try {
  const mapa = await mkdtemp(path.join(process.env.HOME!, "klop-"));
  const root = path.join(mapa, "lina");
  await mkdir(root, { recursive: true });
  zazeni("metacity", ["--replace"]);
  await pocakaj(1500);
  zazeni("/usr/bin/python3", [path.join(KOREN, "scripts", "preizkus", "okno-atspi.py"), "--dnevnik", path.join(mapa, "okno.jsonl"), "--trajanje", "600", "--naslov", NASLOV_OKNA_KLOPI]);
  const id = spawnSync("xdotool", ["search", "--sync", "--name", `^${NASLOV_OKNA_KLOPI}$`], { encoding: "utf8", timeout: 30_000 }).stdout.trim().split("\n")[0] ?? "";
  if (!/^\d+$/.test(id)) throw new Error("okno klopi se ni odprlo");
  spawnSync("xdotool", ["windowactivate", "--sync", id], { timeout: 10_000 });
  await pocakaj(800);
  const orodja = new Map(orodjaUpravljanja(root).map((o) => [o.definicija.ime, o]));
  const porocilo = await zazeniKlop(NALOGE_KLOPI, async (ime, argumenti, potrjeno) => {
    const o = orodja.get(ime);
    if (!o) return { ok: false, napaka: "ni orodja" };
    const r = await o.izvedi(argumenti, { nalogaId: NALOGA_KLOPI, signal: AbortSignal.timeout(30_000), potrjeno });
    if ("ok" in r && !r.ok) process.stderr.write(`${ime}: ${r.napaka}\n`); // samo izpis (preizkusno okno); v porocilo ne gre
    return r;
  });
  await writeFile(izhodArg, `${JSON.stringify(porocilo, null, 2)}\n`);
  process.stdout.write(`klop: ${porocilo.povzetek.uspesnih}/${porocilo.povzetek.nalog} nalog, p50 ${porocilo.povzetek.p50Ms} ms, p95 ${porocilo.povzetek.p95Ms} ms -> ${izhodArg}\n`);
  koda = porocilo.povzetek.uspesnih === porocilo.povzetek.nalog ? 0 : 1;
} catch (e) {
  process.stderr.write(`klop ni uspel: ${e instanceof Error ? e.message : "napaka"}\n`);
} finally {
  for (const p of otroci.reverse()) if (p.exitCode === null && p.signalCode === null) p.kill("SIGTERM");
  await pocakaj(500);
  for (const p of otroci) if (p.exitCode === null && p.signalCode === null) p.kill("SIGKILL");
}
process.exit(koda);
