/**
 * Lastnik 12. 12. 2026 14:12-14:14 (»to je napaka, da se naloga ni izvedla«): celoten pogovor z vodjo svetovalcem. Ukaz za delo ni smel
 * dati seznama poti, odgovor »Zdaj jo sprozam« brez ukaza pa mora nalogo res zagnati. Lazni claude, brez omrezja; brez popravka pade.
 */
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// lazni claude: vodja odgovori BREZ oznake [[orkestrator: ...]], a trdi, da nalogo sprozi (tako kot ob 13:14); v nalogi samo konca
const LAZNI = `#!${process.execPath}
let v = ""; process.stdin.on("data", (d) => (v += d)); process.stdin.on("end", () => {
  if (v.includes(" NAVODILA\\n") && v.includes(" POGOVOR\\n")) return console.log("Naloga se ni sprožila. Zdaj jo sprožam: osnutek bo nastal v mapi.");
  console.log("Končano.");
});
`;

const cakaj = async (f: () => Promise<boolean>) => { for (let i = 0; i < 100; i++) { if (await f()) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };

for (const [ime, sporocila] of [
  ["ukaz z besedami mapa, program in lina", ["v mapi linine ideje naredi se osnutek videza racunalniksega programa lina in skico izboljsav, napisi tudi besedilo nalog lazje berljivo"]],
  ["ukaz, nato pot in pritozba", ["v mapi linine ideje naredi se osnutek videza racunalniksega programa lina in skico izboljsav, napisi tudi besedilo nalog lazje berljivo", "• Lina-delovna-kopija: /home/lastnik/Lina-delovna-kopija", "tokrat ni prišlo do naloge zakaj"]],
] as const) {
  test(`vodja svetovalec: ${ime} ustvari nalogo (ne seznama poti in ne prazne obljube)`, { skip: process.platform !== "linux" }, async (t) => {
    const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-e2e-uk-")));
    const [dir, bin, dom] = await Promise.all(["d", "b", "h"].map((x) => mkdtemp(path.join(koren, x))));
    const staro = [process.env.PATH, process.env.HOME, process.env.LINA_DATA];
    t.after(async () => {
      [process.env.PATH, process.env.HOME, process.env.LINA_DATA] = staro;
      await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });
    process.env.PATH = bin; process.env.HOME = dom; process.env.LINA_DATA = dir;
    await writeFile(path.join(bin!, "claude"), LAZNI, { mode: 0o755 });
    await writeFile(path.join(dir!, "svetovalec-narocnina"), "");
    await writeFile(path.join(dir!, "svetovalec.json"), JSON.stringify({ agenti: ["claude"] }));
    const { setupOwner } = await import("./auth.server.ts");
    const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
    const { stanjeOrkestratorja } = await import("./orkestrator.server.ts");
    const zeton = await setupOwner("geslo-e2e-12345", dir);
    let zadnji = "";
    for (const s of sporocila) zadnji = (await asistentPogovor(s, zeton, dir!)).zgodovina?.at(-1)?.besedilo ?? "";
    assert.doesNotMatch(zadnji, /Našla sem kodo programa/, "ukaz ni vprašanje po poti");
    const nastala = await cakaj(async () => (await stanjeOrkestratorja(zeton, dir)).naloge.length > 0);
    assert.ok(nastala, `naloge ni; zadnji odgovor: ${zadnji}`);
  });
}
