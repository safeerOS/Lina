// F6: klop upravljanja racunalnika na Xvfb: node --experimental-strip-types scripts/lina-bench.mts [porocilo.json]
// Zunanji tek se zazene znova prek scripts/preizkus/zaslon-xvfb.sh (lasten Xvfb, vodilo seje in AT-SPI); notranji tek zavrne vsak
// zaslon, ki ga ni zagnal ta tek (nikoli pravi zaslon), odpre okno scripts/preizkus/okno-atspi.py, izvede stalni nabor nalog z
// orodji upravljanja in zapise porocilo JSON (casi in uspeh dejanj). Nato vklopi se Linin zaslon (Xvfb :47-:99, znotraj istega izoliranega
// teka), na njem odpre isto okno in izmeri nalogo »zanka« (cel korak zanke z laznim modelom; polje `zanka` v porocilu). Potrebuje Xvfb, metacity, xdotool, python3-gi (CI: namesti jih korak).
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NALOGA_KLOPI, NALOGE_KLOPI, NASLOV_OKNA_KLOPI, dejstvaIzProc, razlogZavrnitveKlopi, zazeniKlop, zazeniKlopZanke } from "../src/lib/lina/klop-racunalnika.server.ts";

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

const { orodjaUpravljanja, privzetiIzvajalec } = await import("../src/lib/lina/upravljanje-zaslona.server.ts");
const { okoljeLininegaZaslona, ustaviZaslon, vklopiZaslon, zOkoljemLininegaZaslona } = await import("../src/lib/lina/navidezni-zaslon.server.ts");
const { odvisnostiZanke, ZankaZaslona } = await import("../src/lib/lina/zanka-zaslona.server.ts");
const otroci: ChildProcess[] = [];
const pocakaj = (ms: number) => new Promise((r) => setTimeout(r, ms));
let koda = 1;
const zazeni = (ukaz: string, argumenti: string[], env: NodeJS.ProcessEnv = process.env) => {
  const p = spawn(ukaz, argumenti, { stdio: "ignore", env });
  p.on("error", (e) => process.stderr.write(`${ukaz}: ${e.message}\n`)); // manjkajoc program: brez tega bi node padel mimo finally
  otroci.push(p);
};
/** Pocasen upravljalnik oken aktiviranje brez napake prezre: ponavljaj, dokler okno res ni v ospredju (sicer merilo pade brez krivde Line). */
const aktiviraj = async (id: string, env: NodeJS.ProcessEnv = process.env) => {
  for (let i = 0; i < 40; i++) {
    spawnSync("xdotool", ["windowactivate", id], { env, timeout: 5000 });
    await pocakaj(500);
    if (spawnSync("xdotool", ["getactivewindow"], { env, encoding: "utf8", timeout: 5000 }).stdout?.trim() === id) return pocakaj(800);
  }
  throw new Error("okno klopi ni v ospredju (upravljalnik oken)");
};
// prekinitev preskoci finally: otroke ustavi tudi tu
for (const [signal, izhodnaKoda] of [["SIGINT", 130], ["SIGTERM", 143]] as const)
  process.once(signal, () => {
    ustaviZaslon();
    for (const p of otroci) p.kill("SIGKILL");
    process.exit(izhodnaKoda);
  });
try {
  const mapa = await mkdtemp(path.join(process.env.HOME!, "klop-"));
  const root = path.join(mapa, "lina");
  // vticnik vodila Lininega zaslona sme imeti 107 znakov (sun_path); v globokem drevesu zanka sicer pade z 0/10 brez pravega vzroka
  if (Buffer.byteLength(path.join(root, "linin-zaslon-run", "at-spi", "bus_99")) > 107) throw new Error("pot je predolga za vticnik vodila; nastavi LINA_ZASLON_TMP na krajso mapo");
  await mkdir(root, { recursive: true });
  zazeni("metacity", ["--replace"]);
  await pocakaj(1500);
  zazeni("/usr/bin/python3", [path.join(KOREN, "scripts", "preizkus", "okno-atspi.py"), "--dnevnik", path.join(mapa, "okno.jsonl"), "--trajanje", "600", "--naslov", NASLOV_OKNA_KLOPI]);
  const id = spawnSync("xdotool", ["search", "--sync", "--name", `^${NASLOV_OKNA_KLOPI}$`], { encoding: "utf8", timeout: 30_000 }).stdout.trim().split("\n")[0] ?? "";
  if (!/^\d+$/.test(id)) throw new Error("okno klopi se ni odprlo");
  await aktiviraj(id);
  const orodja = new Map(orodjaUpravljanja(root).map((o) => [o.definicija.ime, o]));
  const porocilo = await zazeniKlop(NALOGE_KLOPI, async (ime, argumenti, potrjeno) => {
    const o = orodja.get(ime);
    if (!o) return { ok: false, napaka: "ni orodja" };
    const r = await o.izvedi(argumenti, { nalogaId: NALOGA_KLOPI, signal: AbortSignal.timeout(30_000), potrjeno });
    if ("ok" in r && !r.ok) process.stderr.write(`${ime}: ${r.napaka}\n`); // samo izpis (preizkusno okno); v porocilo ne gre
    return r;
  });
  // naloga »zanka«: svoj Linin zaslon tega teka, isto okno, prava zanka z njenimi pravimi odvisnostmi in laznim modelom
  await writeFile(path.join(root, "upravljanje-zaslona.json"), JSON.stringify({ vklopljen: true, nacin: "ozadje" }), { mode: 0o600 });
  const zaslon = await vklopiZaslon(root, "ozadje");
  if (!zaslon.ok) throw new Error(`Linin zaslon: ${zaslon.koda}`);
  await pocakaj(1500); // upravljalnik oken
  const dnevnikZanke = path.join(mapa, "okno-zanka.jsonl");
  zazeni("/usr/bin/python3", [path.join(KOREN, "scripts", "preizkus", "okno-atspi.py"), "--dnevnik", dnevnikZanke, "--trajanje", "600", "--stevec", "--naslov", NASLOV_OKNA_KLOPI], zOkoljemLininegaZaslona(process.env));
  const xz = { env: { ...process.env, ...okoljeLininegaZaslona() }, encoding: "utf8", timeout: 30_000 } as const;
  const idz = spawnSync("xdotool", ["search", "--sync", "--name", `^${NASLOV_OKNA_KLOPI}$`], xz).stdout.trim().split("\n")[0] ?? "";
  if (!/^\d+$/.test(idz)) throw new Error("okno klopi se na Lininem zaslonu ni odprlo");
  await aktiviraj(idz, xz.env);
  let procesov = 0;
  const odvZ = odvisnostiZanke(root, { izvedi: (...a) => (procesov++, privzetiIzvajalec(...a)) });
  let zadnja: InstanceType<typeof ZankaZaslona> | undefined;
  const zanka = await zazeniKlopZanke({ odv: odvZ, ustvari: (o) => (zadnja = new ZankaZaslona(o)), procesi: () => procesov });
  const klikov = (await readFile(dnevnikZanke, "utf8")).split("\n").filter((v) => v.includes('"klik"')).length;
  const zankaOk = zanka.faza === "koncano" && zanka.izvedenih === zanka.korakov && klikov === zanka.korakov;
  if (!zankaOk) process.stderr.write(`zanka: ${zadnja?.stanje().izid} (izvedenih ${zanka.izvedenih}, klikov v oknu ${klikov})\n`);
  await writeFile(izhodArg, `${JSON.stringify({ ...porocilo, zanka: { uspeh: zankaOk, ...zanka } }, null, 2)}\n`);
  process.stdout.write(`klop: ${porocilo.povzetek.uspesnih}/${porocilo.povzetek.nalog} nalog, p50 ${porocilo.povzetek.p50Ms} ms, p95 ${porocilo.povzetek.p95Ms} ms -> ${izhodArg}\n`);
  process.stdout.write(`zanka: ${zanka.izvedenih}/${zanka.korakov} korakov, p50 ${zanka.povzetek.p50Ms} ms, p95 ${zanka.povzetek.p95Ms} ms, programov na korak ${zanka.povzetek.procesovNaKorak}, faze ${JSON.stringify(zanka.povzetek.faze)}\n`);
  koda = porocilo.povzetek.uspesnih === porocilo.povzetek.nalog && zankaOk ? 0 : 1;
} catch (e) {
  process.stderr.write(`klop ni uspel: ${e instanceof Error ? e.message : "napaka"}\n`);
} finally {
  ustaviZaslon();
  for (const p of otroci.reverse()) if (p.exitCode === null && p.signalCode === null) p.kill("SIGTERM");
  await pocakaj(500);
  for (const p of otroci) if (p.exitCode === null && p.signalCode === null) p.kill("SIGKILL");
}
process.exit(koda);
