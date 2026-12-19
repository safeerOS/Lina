/**
 * Lastnik 19. 12. 2026: brez lokalnega modela in brez API kljuca morajo vse zmoci svetovalci. Koledarski ukaz je prej brez kljuca
 * koncal brez zapisa (izluscenje je zahtevalo pravi model); zdaj cas in naslov razbere svetovalec, zapis in potrditev pa koda.
 */
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const LAZNI = `#!${process.execPath}
let v = ""; process.stdin.on("data", (d) => (v += d)); process.stdin.on("end", () => {
  if (v.includes("Iz besedila lastnika razberi opomnik")) return console.log(JSON.stringify({ vrsta: "opomnik", naslov: "poklici dobavitelja", cas: "2027-03-04T09:00" }));
  console.log("V redu.");
});
`;

test("vodja svetovalec: koledarski ukaz brez API kljuca zapise opomnik (cas do 2 let naprej)", { skip: process.platform !== "linux" }, async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-kol-")));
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
  const { koledarSeznam } = await import("./koledar.server.ts");
  const zeton = await setupOwner("geslo-kol-12345", dir);
  const r = await asistentPogovor("Opomni me 4. 3. 2027 ob 9.00, da pokličem dobavitelja", zeton, dir!);
  const zapisi = await koledarSeznam(zeton, dir!);
  assert.equal(zapisi.length, 1, `odgovor: ${r.zgodovina?.at(-1)?.besedilo ?? r.sporocilo}`);
  assert.equal(zapisi[0]!.naslov, "poklici dobavitelja");
  assert.match(r.zgodovina?.at(-1)?.besedilo ?? "", /opomnik/);
});

// lastnik 19. 12. 2026: z Vertexom brez veljavne prijave je odgovor bil »Prijava v Google je potekla … Nič ni zapisano.«; zdaj razbere svetovalec
test("vodja svetovalec: Vertex s potekla prijavo, koledarski ukaz vseeno zapise opomnik", { skip: process.platform !== "linux" }, async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-kol-")));
  const [dir, bin, dom] = await Promise.all(["d", "b", "h"].map((x) => mkdtemp(path.join(koren, x))));
  const staro = [process.env.PATH, process.env.HOME, process.env.LINA_DATA];
  const adc = await import("./adc.server.ts");
  const prejFetch = globalThis.fetch;
  t.after(async () => {
    [process.env.PATH, process.env.HOME, process.env.LINA_DATA] = staro;
    globalThis.fetch = prejFetch;
    adc.nastaviPridobitevZaPreizkus(null);
    adc.pozabiZeton();
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  process.env.PATH = bin; process.env.HOME = dom; process.env.LINA_DATA = dir;
  adc.pozabiZeton();
  adc.nastaviPridobitevZaPreizkus(async () => Promise.reject(Object.assign(new Error("invalid_grant"), { response: { data: { error: "invalid_grant" } } })));
  globalThis.fetch = (async () => { throw new Error("omrezje v preizkusu ni dovoljeno"); }) as typeof fetch;
  await writeFile(path.join(bin!, "claude"), LAZNI, { mode: 0o755 });
  await writeFile(path.join(dir!, "svetovalec-narocnina"), "");
  await writeFile(path.join(dir!, "svetovalec.json"), JSON.stringify({ agenti: ["claude"] }));
  const { setupOwner } = await import("./auth.server.ts");
  const { saveBrain } = await import("./keys.server.ts");
  const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
  const { koledarSeznam } = await import("./koledar.server.ts");
  const zeton = await setupOwner("geslo-kol-12345", dir);
  await saveBrain({ provider: "vertex", model: "gemini-3-flash-preview", project: "izmisljen-projekt" }, zeton, dir);
  const r = await asistentPogovor("Opomni me 4. 3. 2027 ob 9.00, da pokličem dobavitelja", zeton, dir!);
  const zapisi = await koledarSeznam(zeton, dir!);
  assert.equal(zapisi.length, 1, `odgovor: ${r.zgodovina?.at(-1)?.besedilo ?? r.sporocilo}`);
  assert.doesNotMatch(r.zgodovina?.at(-1)?.besedilo ?? "", /Prijava v Google/);
});
