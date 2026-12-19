/**
 * Lastnik 19. 12. 2026: brez lokalnega modela in API kljuca morajo vse zmoci svetovalci. Povzetek klicatelja je prej brez kljuca vrnil
 * »ni mozganov«; zdaj ga pripravi vodja svetovalec. Sporocila klicateljev so podatek tretjih: ob zasebnem pravilu svetovalec nic ne dobi.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const LAZNI = (dnevnik: string) => `#!${process.execPath}
let v = ""; process.stdin.on("data", (d) => (v += d)); process.stdin.on("end", () => {
  require("node:fs").appendFileSync(${JSON.stringify(dnevnik)}, "klic\\n");
  console.log(v.includes("Potrebujem mizo") ? "Ana želi mizo; pokličite jo." : "brez");
});
`;

for (const zasebno of [false, true]) {
  test(`povzetek klicatelja prek svetovalca (zasebno pravilo: ${zasebno})`, { skip: process.platform !== "linux" }, async (t) => {
    const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-ozadje-")));
    const [dir, bin, dom] = await Promise.all(["d", "b", "h"].map((x) => mkdtemp(path.join(koren, x))));
    const dnevnik = path.join(koren, "klici.txt");
    const staro = [process.env.PATH, process.env.HOME, process.env.LINA_DATA];
    t.after(async () => {
      [process.env.PATH, process.env.HOME, process.env.LINA_DATA] = staro;
      await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });
    process.env.PATH = bin; process.env.HOME = dom; process.env.LINA_DATA = dir;
    await writeFile(path.join(bin!, "claude"), LAZNI(dnevnik), { mode: 0o755 });
    await writeFile(path.join(dir!, "svetovalec-narocnina"), "");
    await writeFile(path.join(dir!, "svetovalec.json"), JSON.stringify({ agenti: ["claude"] }));
    if (zasebno) await writeFile(path.join(dir!, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
    const { setupOwner } = await import("./auth.server.ts");
    const { freshCall } = await import("./brain.ts");
    const { povzetekKlicatelja, seznamZapiskov, zapisiZapisekKlica } = await import("./zapiski.server.ts");
    const token = await setupOwner("geslo-ozadje-12345", dir);
    const c = freshCall("sv-1", "+38640000001", new Date(2026, 10, 24, 8, 0).toISOString());
    c.order.customerName = "Ana Novak";
    c.status = "zakljucen";
    c.transcript.push({ role: "stranka", text: "Potrebujem mizo.", at: c.startedAt ?? new Date().toISOString() });
    await zapisiZapisekKlica(c, dir);
    const [z] = await seznamZapiskov(token, dir);
    const izid = await povzetekKlicatelja(z!.klicatelj, token, dir);
    const klicev = (await readFile(dnevnik, "utf8").catch(() => "")).split("\n").filter(Boolean).length;
    if (zasebno) {
      assert.equal(izid.ok, false);
      assert.match(izid.besedilo, /Zasebno pravilo/);
      assert.equal(klicev, 0, "sporocila klicatelja ne smejo do svetovalca");
    } else {
      assert.equal(izid.ok, true, izid.besedilo);
      assert.match(izid.besedilo, /Ana želi mizo/);
    }
  });
}

for (const zasebnoZ of [false, true]) test(`zvezek: vprasanje iz virov brez kljuca odgovori vodja svetovalec (zasebno pravilo: ${zasebnoZ})`, { skip: process.platform !== "linux" }, async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-zvezek-")));
  const [dir, bin, dom] = await Promise.all(["d", "b", "h"].map((x) => mkdtemp(path.join(koren, x))));
  const staro = [process.env.PATH, process.env.HOME, process.env.LINA_DATA];
  t.after(async () => {
    [process.env.PATH, process.env.HOME, process.env.LINA_DATA] = staro;
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  process.env.PATH = bin; process.env.HOME = dom; process.env.LINA_DATA = dir;
  // svetovalec citira odsek, ki ga je dobil (oznaka [V1-1] ali podobna iz zahteve)
  await writeFile(path.join(bin!, "claude"), `#!${process.execPath}
let v = ""; process.stdin.on("data", (d) => (v += d)); process.stdin.on("end", () => {
  const o = /\\[[A-Za-z0-9]+-?\\d*\\]/.exec(v.split("POGOVOR")[1] ?? "")?.[0] ?? "[1]";
  require("node:fs").appendFileSync(process.env.HOME + "/klici.txt", "klic\\n");
  console.log("Garancija za popravila velja šest mesecev od dneva popravila " + o + ".");
});
`, { mode: 0o755 });
  await writeFile(path.join(dir!, "svetovalec-narocnina"), "");
  await writeFile(path.join(dir!, "svetovalec.json"), JSON.stringify({ agenti: ["claude"] }));
  const { setupOwner } = await import("./auth.server.ts");
  const { ustvariZvezek, dodajVir, vprasajZvezek } = await import("./zvezki.server.ts");
  if (zasebnoZ) await writeFile(path.join(dir!, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
  const token = await setupOwner("geslo-zvezek-12345", dir);
  const s = await ustvariZvezek(token, "Servis", dir) as { zvezki: Array<{ id: string }> };
  await dodajVir(token, s.zvezki[0]!.id, { vrsta: "besedilo", ime: "Pogoji servisa", besedilo: "Garancija za popravila velja šest mesecev od dneva popravila.\n\nRok dobave rezervnih delov je 5 delovnih dni." }, dir);
  const r = await vprasajZvezek(token, s.zvezki[0]!.id, "Koliko časa velja garancija za popravila?", dir);
  const klicev = (await readFile(path.join(dom!, "klici.txt"), "utf8").catch(() => "")).split("\n").filter(Boolean).length;
  if (zasebnoZ) {
    assert.ok("napaka" in r, JSON.stringify(r));
    assert.equal(klicev, 0, "viri zvezka ne smejo do svetovalca");
  } else assert.ok(!("napaka" in r) && klicev === 1, JSON.stringify(r));
});
