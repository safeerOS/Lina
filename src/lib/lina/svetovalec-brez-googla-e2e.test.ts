/**
 * Lastnik (stalni ukaz, 19. 12. 2026): potekla ali manjkajoča prijava Google ni odgovor - odgovori svetovalec, prijava je samo majhno
 * obvestilo pod odgovorom. Koledar in mikrofon: 4fa2d79c. Tu: priponke (besedilne) in programerska bližnjica; pošta prek n8n je v naloga-56-posta.test.ts (tam je nadomestni n8n).
 * Obvestilo je enkrat na obdobje (obvestiloEnkrat), zato ga zahteva samo prvi preizkus datoteke.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";

const lazni = (dnevnik: string) => `#!${process.execPath}
let v = ""; process.stdin.on("data", (d) => (v += d)); process.stdin.on("end", () => {
  require("node:fs").appendFileSync(${JSON.stringify(dnevnik)}, "k");
  if (v.includes("skrivnost-priponke-7781")) return console.log("V priponki je skrivnost-priponke-7781.");
  console.log("V redu.");
});
`;

async function okolje(t: TestContext) {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-bg-")));
  const [dir, bin, dom] = await Promise.all(["d", "b", "h"].map((x) => mkdtemp(path.join(koren, x))));
  const staro = [process.env.PATH, process.env.HOME, process.env.LINA_DATA];
  const adc = await import("./adc.server.ts");
  const prejFetch = globalThis.fetch;
  t.after(async () => {
    [process.env.PATH, process.env.HOME, process.env.LINA_DATA] = staro;
    globalThis.fetch = prejFetch;
    adc.nastaviPridobitevZaPreizkus(null);
    adc.pozabiZeton();
    (await import("./programerska-naloga.server.ts")).nastaviProgramerskoNalogoZaPreizkus(null);
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  process.env.PATH = bin; process.env.HOME = dom; process.env.LINA_DATA = dir;
  adc.pozabiZeton();
  adc.nastaviPridobitevZaPreizkus(async () => Promise.reject(Object.assign(new Error("invalid_grant"), { response: { data: { error: "invalid_grant" } } })));
  globalThis.fetch = (async () => { throw new Error("omrezje v preizkusu ni dovoljeno"); }) as typeof fetch;
  const dnevnik = path.join(koren, "klici-svetovalca.log");
  await writeFile(path.join(bin!, "claude"), lazni(dnevnik), { mode: 0o755 });
  await writeFile(path.join(dir!, "svetovalec-narocnina"), "");
  await writeFile(path.join(dir!, "svetovalec.json"), JSON.stringify({ agenti: ["claude"] }));
  const { setupOwner } = await import("./auth.server.ts");
  const { saveBrain } = await import("./keys.server.ts");
  const zeton = await setupOwner("geslo-bg-12345", dir);
  await saveBrain({ provider: "vertex", model: "gemini-3-flash-preview", project: "izmisljen-projekt" }, zeton, dir);
  /** Stevilo klicev laznega svetovalca (vsak zagon programa pripise en znak). */
  const klicev = async () => (await readFile(dnevnik, "utf8").catch(() => "")).length;
  return { dir: dir!, zeton, klicev, adc };
}
const BESEDILNA = { ime: "zapis.txt", vrsta: "text/plain", podatki: Buffer.from("V datoteki je skrivnost-priponke-7781.").toString("base64") };
// 1x1 PNG
const SLIKA = { ime: "slika.png", vrsta: "image/png", podatki: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" };
const zadnji = (r: { zgodovina?: Array<{ besedilo: string }>; sporocilo?: string }) => r.zgodovina?.at(-1)?.besedilo ?? r.sporocilo ?? "";

test("priponka (besedilo) s poteklo prijavo Vertex: odgovori svetovalec, prijava je samo obvestilo pod odgovorom", { skip: process.platform !== "linux" }, async (t) => {
  const { dir, zeton } = await okolje(t);
  const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
  const r = await asistentPogovor("Kaj je v priponki?", zeton, dir, [BESEDILNA]);
  const b = zadnji(r);
  assert.equal(r.ok, true, `${r.sporocilo} ${b}`);
  assert.match(b, /skrivnost-priponke-7781/);
  assert.doesNotMatch(`${b} ${r.sporocilo}`, /Prijava v Google|Na tem računalniku ni prijave/);
  assert.match(b, /\(Google prijava je potekla – odgovarja svetovalec claude\)/, "obvestilo enkrat na obdobje");
});

// Pregled 20. 12. 2026: vsak pogoj vrat pred svetovalcem (vrstica »brezPrijave«) ima svoj preizkus; svetovalec je oblak.
// Ta primer ustavi ze zgornja vrata (brezZasebnegaVOblak, pred vsakim klicem modela): pogoja zasebnosti v vrstici »brezPrijave« sta
// druga varovalka, ki je ta preizkus ne doseze (odstranitev pogoja ga ne podre; izmerjeno 20. 12. 2026 v vseh nacinih zasebnega).
test("priponka + potekla prijava + zasebno pravilo: svetovalec dobi 0 klicev, vsebina ne gre ven", { skip: process.platform !== "linux" }, async (t) => {
  const { dir, zeton, klicev } = await okolje(t);
  const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
  await writeFile(path.join(dir, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
  const r = await asistentPogovor("Kaj je v priponki?", zeton, dir, [BESEDILNA]);
  assert.equal(await klicev(), 0, zadnji(r));
  assert.equal(r.ok, false);
  assert.doesNotMatch(`${zadnji(r)} ${r.sporocilo}`, /skrivnost-priponke-7781/);
});

test("binarna priponka (slika) + potekla prijava: svetovalec dobi 0 klicev, lastnik izve napako prijave", { skip: process.platform !== "linux" }, async (t) => {
  const { dir, zeton, klicev } = await okolje(t);
  const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
  const r = await asistentPogovor("Kaj je na sliki?", zeton, dir, [SLIKA]);
  assert.equal(await klicev(), 0, zadnji(r));
  assert.equal(r.ok, false);
  assert.match(r.sporocilo ?? "", /Prijava v Google je potekla/);
});

test("priponka + napaka Vertexa, ki ni prijava (kvota 429): svetovalec dobi 0 klicev", { skip: process.platform !== "linux" }, async (t) => {
  const { dir, zeton, klicev, adc } = await okolje(t);
  const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
  adc.pozabiZeton();
  adc.nastaviPridobitevZaPreizkus(async () => ({ token: "izmisljen-zeton-preizkusa", pretece: Date.now() + 3_600_000 }));
  let zahtevkov = 0;
  globalThis.fetch = (async () => { zahtevkov += 1; return new Response(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "kvota" } }), { status: 429, headers: { "content-type": "application/json" } }); }) as typeof fetch;
  const r = await asistentPogovor("Kaj je v priponki?", zeton, dir, [BESEDILNA]);
  assert.ok(zahtevkov > 0, "predpogoj: Vertex je bil klican");
  assert.equal(await klicev(), 0, zadnji(r));
  assert.equal(r.ok, false);
  assert.doesNotMatch(`${zadnji(r)} ${r.sporocilo}`, /Prijava v Google|skrivnost-priponke-7781/);
});

test("programerska naloga s poteklo prijavo Vertex: ne gre po bližnjici z Vertexom, vodi jo svetovalec (orkestrator)", { skip: process.platform !== "linux" }, async (t) => {
  const { dir, zeton } = await okolje(t);
  const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
  const { stanjeOrkestratorja, ukazOrkestratorja } = await import("./orkestrator.server.ts");
  let blizjnica = 0;
  (await import("./programerska-naloga.server.ts")).nastaviProgramerskoNalogoZaPreizkus({ model: async () => { blizjnica += 1; return { ok: false, sporocilo: "bližnjica ne sme teči" }; } });
  const ukaz = "Naredi majhen program v JavaScriptu, ki sešteje števila iz datoteke stevila.txt, dodaj preizkus zanj, preizkus poženi in mi povej rezultat.";
  for (const krog of [1, 2]) {
    const r = await asistentPogovor(ukaz, zeton, dir);
    const b = zadnji(r);
    assert.doesNotMatch(b, /Prijava v Google|prijava v Google ni veljavna|Programerske naloge zdaj ne začnem/, `krog ${krog}: ${b}`);
    const naloge = (await stanjeOrkestratorja(zeton, dir)).naloge;
    assert.equal(naloge.length, krog, `krog ${krog}: ${b}`);
    await ukazOrkestratorja(zeton, { vrsta: "ustavi", id: naloge.at(-1)!.id }, dir, true).catch(() => undefined);
  }
  assert.equal(blizjnica, 0);
});
