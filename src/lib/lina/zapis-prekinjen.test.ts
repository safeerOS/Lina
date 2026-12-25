/**
 * 0.2.64: zapis datotek iz pogovora ob ponovnem zagonu Line ni izginil samo z diska, ampak tudi iz pogovora, ceprav je Lina obljubila izid.
 * Cela pot v dveh pravih procesih: pogovor -> naloga -> SIGKILL med klicem modela -> zagon (handleZagonRequest) -> pogovor. Model je lazen.
 * Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { dostaviZakljuceneIzide } from "./izidi-cakajoci.server.ts";
import { nastaviProgramerskoNalogoZaPreizkus, pocakajProgramerskoNalogo, zacniProgramerskoNalogo } from "./programerska-naloga.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-prekinjen-"));
after(() => rmSync(KOREN, { recursive: true, force: true }));
const STAVEK = "ustvari mapo ~/Lina-naloge/a in vanjo zapiši datoteko b.txt z besedilom živjo";
const DATOTEKA = "izidi-cakajoci.json";

const okolje = (ime: string) => {
  const dom = path.join(KOREN, ime, "dom"), dir = path.join(KOREN, ime, "podatki"), tek = path.join(KOREN, ime, "tek");
  for (const m of [dom, dir, tek]) mkdirSync(m, { recursive: true, mode: 0o700 });
  return { dom, dir, tek };
};

/** Koda v svojem procesu: L uvozi modul Line, klicev steje klice modela (odgovor ne pride nikoli). */
function proces(o: ReturnType<typeof okolje>, koda: string) {
  const uvod = `const L = (m) => import(${JSON.stringify(new URL("./", import.meta.url).href)} + m); const dir = process.env.LINA_DATA; let klicev = 0;
    globalThis.fetch = (_u, i) => { klicev++; return new Promise((_r, z) => i?.signal?.addEventListener("abort", () => z(i.signal.reason))); }; setInterval(() => {}, 1000);`;
  const { NODE_TEST_CONTEXT: _t, ...env } = process.env;
  return spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", "--input-type=module", "-e", `${uvod}\n${koda}`], {
    encoding: "utf8", timeout: 90_000,
    // brez zaslona: otrok nima NODE_TEST_CONTEXT, programerska naloga pa bi sicer odprla pravo okno urejevalnika
    env: { ...env, DISPLAY: "", WAYLAND_DISPLAY: "", HOME: o.dom, LINA_DATA: o.dir, XDG_RUNTIME_DIR: o.tek, XDG_CONFIG_HOME: path.join(o.dom, ".config"), XDG_DATA_HOME: path.join(o.dom, ".local/share"), XDG_CACHE_HOME: path.join(o.dom, ".cache"), DBUS_SESSION_BUS_ADDRESS: "" },
  });
}
const pogovor = (dir: string) => (JSON.parse(readFileSync(path.join(dir, "asistent.json"), "utf8")) as Array<{ vloga: string; besedilo: string }>);
const oznake = (dir: string) => JSON.parse(readFileSync(path.join(dir, DATOTEKA), "utf8")) as Array<{ naloga: string; mapa?: string }>;

const ZAGON = `const { GLAVA_ZAGONA, handleZagonRequest, novZetonZagona, POT_ZAGONA } = await L("zagon.server.ts");
  const r = await handleZagonRequest(new Request("http://127.0.0.1" + POT_ZAGONA, { method: "POST", headers: { [GLAVA_ZAGONA]: novZetonZagona() } }), dir);
  console.log("ZAGON", r.status, "KLICEV", klicev); process.exit(0);`;

test("SIGKILL med zapisom datotek: po zagonu Lina enkrat pove, da delo ni koncano, in ga ne ponovi", () => {
  const o = okolje("ubit");
  const prvi = proces(o, `
    const { setupOwner } = await L("auth.server.ts"); const token = await setupOwner("geslo-test-1234", dir);
    await (await L("keys.server.ts")).shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: true }, token, dir);
    const z = await (await L("asistent-pogovor.server.ts")).asistentPogovor(${JSON.stringify(STAVEK)}, token, dir);
    console.log("OBLJUBA", z.zgodovina.at(-1).besedilo);
    while (!klicev) await new Promise((r) => setTimeout(r, 20));
    process.kill(process.pid, "SIGKILL");`);
  assert.equal(prvi.signal, "SIGKILL", prvi.stderr);
  assert.match(prvi.stdout, /OBLJUBA .*sporočim tukaj, ko bo končano/, prvi.stdout + prvi.stderr);
  const prej = pogovor(o.dir).length;

  const drugi = proces(o, ZAGON);
  assert.match(drugi.stdout, /ZAGON 200 KLICEV 0/, drugi.stdout + drugi.stderr);
  const novo = pogovor(o.dir).slice(prej);
  assert.equal(novo.length, 1, `po zagonu natanko eno sporocilo: ${JSON.stringify(novo)}`);
  assert.equal(novo[0]!.vloga, "lina");
  assert.match(novo[0]!.besedilo, /Lina-naloge\/a\b.*prekinjeno.*ni končano/s);
  assert.deepEqual(oznake(o.dir), [], "oznaka je zaprta");

  assert.match(proces(o, ZAGON).stdout, /ZAGON 200/);
  assert.equal(pogovor(o.dir).length, prej + 1, "naslednji zagon ne ponovi sporocila");
});

test("oznaka je na disku med delom (0600), ziva naloga ni prekinjena; konec, napaka in neuspela dostava jo zaprejo", async () => {
  const o = okolje("konec");
  const { dodajSporociloLine } = await import("./asistent-pogovor.server.ts");
  const { javiPrekinjeno } = await import("./izidi-cakajoci.server.ts");
  nastaviProgramerskoNalogoZaPreizkus({ dom: o.dom, meje: async () => ({ prepovedane: [], podatki: o.dir }), zamikiDostave: [0] });
  try {
    const izidi: Array<[ime: string, model: () => Promise<{ ok: true; text: string } | { ok: false; sporocilo: string }>, dodaj: (b: string) => Promise<void>]> = [
      ["uspeh", async () => ({ ok: true, text: "=== DATOTEKA: b.txt ===\nživjo\n=== KONEC ===" }), (b) => dodajSporociloLine(o.dir, b)],
      ["model ne odgovori", async () => ({ ok: false, sporocilo: "ni modela" }), (b) => dodajSporociloLine(o.dir, b)],
      ["notranja napaka", async () => { throw new Error("pade"); }, (b) => dodajSporociloLine(o.dir, b)],
      ["dostava pade", async () => ({ ok: false, sporocilo: "ni modela" }), async () => { throw new Error("disk poln"); }],
    ];
    for (const [i, [ime, model, dodaj]] of izidi.entries()) {
      let spusti!: () => void;
      const zadrzan = new Promise<void>((r) => { spusti = r; });
      const zacetek = await zacniProgramerskoNalogo(o.dir, STAVEK.replace("/a ", `/m${i} `), { mapa: `~/Lina-naloge/m${i}`, brezTestov: true }, { model: async () => (await zadrzan, model()) }, dodaj);
      assert.match(zacetek, /Pripravljam in zapisujem/, ime);
      assert.equal(oznake(o.dir).length, 1, ime);
      assert.equal(statSync(path.join(o.dir, DATOTEKA)).mode & 0o777, 0o600);
      // izid nalog orkestratorja (branje pogovora med delom) oznake ne izgubi; ponovljena zahteva zagona zivega dela ne razglasi za prekinjeno
      await dostaviZakljuceneIzide(o.dir, async () => null, async () => undefined, () => "");
      assert.equal(await javiPrekinjeno(o.dir, async () => assert.fail("delo tece")), 0, ime);
      assert.equal(oznake(o.dir).length, 1, ime);
      spusti();
      await pocakajProgramerskoNalogo(o.dir);
      assert.deepEqual(oznake(o.dir), [], ime);
    }
  } finally {
    nastaviProgramerskoNalogoZaPreizkus(null);
  }
});
