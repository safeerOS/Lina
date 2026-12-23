import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// lažni claude: v klepetu vrne oznako orkestratorja, v nalogi zapiše datoteko in konča
const LAZNI = `#!${process.execPath}
let v = ""; process.stdin.on("data", (d) => (v += d)); process.stdin.on("end", () => {
  const mapa = /Pripravljena delovna mapa: ([^\\]\\\\"]+)\\]/.exec(v)?.[1];
  if (v.includes(" NAVODILA\\n") && v.includes(" POGOVOR\\n")) return console.log("Uredim. [[orkestrator: Ustvari datoteko preizkus.txt s tremi vrsticami]]");
  if (mapa && !require("node:fs").existsSync(mapa + "/preizkus.txt"))
    return console.log(JSON.stringify({ klici: [{ ime: "zapisi_datoteko", argumenti: { pot: mapa + "/preizkus.txt", vsebina: "a\\nb\\nc\\n" } }] }));
  console.log("Datoteka ima tri vrstice.");
});
`;

const cakaj = async (f: () => Promise<boolean>) => { for (let i = 0; i < 100; i++) { if (await f()) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };

for (const [ime, stavek, zunaj] of [
  ["neposredno", "V ustvari svojo delovno mapo preizkus in v njej ustvari datoteko preizkus.txt s tremi vrsticami in mi povej, koliko jih ima.", false],
  // lastnik 22. 12. 2026: v svoji novi mapi Lina ne sprašuje; zapis drugam, ki ga izbere model in ga naročilo ne pove, vpraša
  ["z oznako iz klepeta", "Rabim preizkus.txt s tremi vrsticami", false],
  ["z oznako iz klepeta, zapis zunaj Linine mape", "Rabim preizkus.txt s tremi vrsticami", true],
] as const) {
  test(`vodja svetovalec: naloga (${ime}) naredi datoteko brez dovoljenih map in se da izbrisati`, { skip: process.platform !== "linux" }, async (t) => {
    const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-e2e-")));
    const [dir, bin, dom] = await Promise.all(["d", "b", "h"].map((x) => mkdtemp(path.join(koren, x))));
    const staro = [process.env.PATH, process.env.HOME, process.env.LINA_DATA];
    t.after(async () => {
      [process.env.PATH, process.env.HOME, process.env.LINA_DATA] = staro;
      await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });
    process.env.PATH = bin; process.env.HOME = dom; process.env.LINA_DATA = dir;
    const naloge = path.join(dom!, zunaj ? "Dokumenti" : "Lina-naloge");
    if (zunaj) await mkdir(naloge);
    await writeFile(path.join(bin!, "claude"), zunaj ? LAZNI.replaceAll('mapa + "/preizkus.txt"', JSON.stringify(path.join(naloge, "preizkus.txt"))) : LAZNI, { mode: 0o755 });
    await writeFile(path.join(dir!, "svetovalec-narocnina"), "");
    await writeFile(path.join(dir!, "svetovalec.json"), JSON.stringify({ agenti: ["claude"] }));
    const { setupOwner } = await import("./auth.server.ts");
    const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
    const { stanjeOrkestratorja, ukazOrkestratorja } = await import("./orkestrator.server.ts");
    const { sejeIzStanja } = await import("./seje.ts");
    const zeton = await setupOwner("geslo-e2e-12345", dir);
    const r = await asistentPogovor(stavek, zeton, dir!);
    const najdi = async () => (await readdir(naloge, { recursive: true }).catch(() => [])).find((x) => String(x).endsWith("preizkus.txt"));
    if (zunaj) {
      assert.ok(await cakaj(async () => (await stanjeOrkestratorja(zeton, dir)).naloge.some((n) => !!n.potrditev)), "oznaka modela mora vprašati");
      assert.equal(await najdi(), undefined, "pred odgovorom ni zapisano");
      const caka = (await stanjeOrkestratorja(zeton, dir)).naloge.find((n) => !!n.potrditev)!;
      await ukazOrkestratorja(zeton, { vrsta: "potrdi", id: caka.id, vprasanjeId: caka.potrditev!.vprasanjeId, zgostitev: caka.potrditev!.zgostitev }, dir, true);
    }
    const nastala = await cakaj(async () => !!(await najdi()));
    const st = await stanjeOrkestratorja(zeton, dir);
    assert.ok(nastala, `datoteke ni; odgovor: ${r.zgodovina?.at(-1)?.besedilo}; naloge: ${JSON.stringify(st.naloge.map((n) => [n.faza, n.potrditev, n.odlozene]))}`);
    assert.equal(await readFile(path.join(naloge, String(await najdi())), "utf8"), "a\nb\nc\n");
    if (!zunaj) assert.ok((await stanjeOrkestratorja(zeton, dir)).naloge.every((n) => !n.potrditev), "neposreden ukaz in Linina nova mapa ne smeta vprašati");
    // projekt, ki mu datoteka v njegovi mapi manjka, Lina sama nadaljuje do meje (samaNe pove, da ne bo več)
    assert.ok(await cakaj(async () => { const s = await stanjeOrkestratorja(zeton, dir); return s.naloge.every((n) => ["koncano", "ustavljeno", "napaka"].includes(n.faza)) && s.projekti.length === 1 && (s.projekti[0]!.faza === "narejeno" || (s.projekti[0]!.faza === "ni-narejeno" && s.projekti[0]!.samaNe !== null)); }), "naloga ni končana");
    const [seja] = sejeIzStanja(await stanjeOrkestratorja(zeton, dir));
    assert.ok(seja?.id.startsWith("p-"));
    const po = await ukazOrkestratorja(zeton, { vrsta: "projekt-izbrisi", projekt: seja.id }, dir, true);
    assert.deepEqual(sejeIzStanja(po), []);
  });
}
