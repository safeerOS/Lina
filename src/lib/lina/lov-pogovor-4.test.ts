/**
 * Kratko nadaljevanje (»prevedi to«, »kdo je manjkal?«) po dolgem odgovoru ali po dolgem prilepljenem besedilu: model mora zadnjo izmenjavo videti celo.
 * Povzetek starejsega pogovora (do 800 znakov) je ne nadomesti. Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { asistentPogovor, preberiPovzetek } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { pocistiIzlocitve } from "./preklop-ponudnikov.ts";

type L = { dir: string; token: string; zahteve: string[] };
type Lazni = (telo: string, signal: AbortSignal | null | undefined) => Promise<string> | string;
/** Prava Lina v zacasni mapi; laziran je samo model (fetch). Napaka v `odgovori` je nedosegljiv ponudnik. */
async function vOkolju(odgovori: Lazni, delo: (l: L) => Promise<void>): Promise<void> {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-pogovor-")));
  const [dir, dom] = [path.join(koren, "d"), path.join(koren, "h")];
  await mkdir(dir);
  await mkdir(dom);
  const prej = { HOME: process.env.HOME, LINA_DATA: process.env.LINA_DATA };
  const praviFetch = globalThis.fetch;
  const zahteve: string[] = [];
  Object.assign(process.env, { HOME: dom, LINA_DATA: dir });
  pocistiIzlocitve();
  const drzi = setInterval(() => undefined, 1000);
  try {
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: true }, token, dir);
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      const telo = String(init?.body ?? "");
      zahteve.push(telo);
      const content = await odgovori(telo, init?.signal);
      return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 });
    }) as typeof fetch;
    await delo({ dir, token, zahteve });
  } finally {
    clearInterval(drzi);
    await new Promise((r) => setTimeout(r, 150)); // povzetek v ozadju
    globalThis.fetch = praviFetch;
    for (const [k, v] of Object.entries(prej)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(koren, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
}
const besedila = (z: readonly { besedilo: string }[]) => z.map((x) => x.besedilo);
const POGODBA = Array.from({ length: 12 }, (_, i) => `${i + 1}. člen: Najemnik prevzame prostor številka ${i + 1} v stanju, kot je ob podpisu, in ga vrne očiščenega. Najemnina zanj je ${400 + i} evrov na mesec in se plača do petega v mesecu. Za vsak dan zamude se obračunajo zakonske obresti, po dveh neplačanih mesecih pa lahko najemodajalec pogodbo odpove. Popravila do 50 evrov plača najemnik, večja najemodajalec.`).join("\n");
const ZAPISNIK = `Preberi zapisnik in si zapomni podrobnosti.\n${Array.from({ length: 24 }, (_, i) => `Točka ${i + 1}: Obravnavali smo predlog številka ${i + 1} za prenovo dvorane, preverili tri ponudbe, primerjali cene in roke ter sklenili, da izvajalec do petka pošlje popravljen načrt, svet pa ga potrdi na naslednji seji. Pripombe članov so v prilogi.`).join("\n")}\nOpravičeno odsotna je bila Mojca Izmišljena.`;

/** Pocaka povzetek, ki ga Lina naredi v ozadju po odgovoru: tudi z njim model besedila ne vidi. */
async function povzeto(dir: string) {
  for (let i = 0; i < 60 && !(await preberiPovzetek(dir, true)); i++) await new Promise((r) => setTimeout(r, 50));
}
async function vhodNadaljevanja(prvo: string, odgovor: string, nadaljevanje: string, povzetek = "Lastnik in Lina sta delala z daljšim besedilom."): Promise<string> {
  let vhod = "";
  await vOkolju((telo) => (telo.includes("Povzemi starejši del pogovora") ? povzetek : telo.includes(prvo.slice(0, 40)) && !telo.includes(nadaljevanje) ? odgovor : "V redu."), async (l) => {
    assert.equal((await asistentPogovor(prvo, l.token, l.dir)).ok, true);
    await povzeto(l.dir);
    assert.equal((await asistentPogovor(nadaljevanje, l.token, l.dir)).ok, true);
    vhod = l.zahteve.find((t) => t.includes(`Lastnik: ${nadaljevanje}`)) ?? "";
  });
  assert.notEqual(vhod, "", "nadaljevanje ni prislo do modela");
  return vhod;
}

it("»Prevedi to« po dolgem odgovoru: model vidi celo besedilo, ki ga je pravkar napisal", async () => {
  const vhod = await vhodNadaljevanja("Napiši osnutek najemne pogodbe za dvanajst prostorov.", POGODBA, "Prevedi to v angleščino.");
  assert.ok(vhod.includes("12. člen: Najemnik"), `pogodba (${POGODBA.length} znakov) ni v vhodu: model nima česa prevesti in besedilo si izmisli ali vpraša »kaj naj prevedem«`);
});

it("pojasnilo odkljukanih tock in najdaljsi povzetek ne izrineta zadnje izmenjave", async () => {
  const povzetek = "Povzetek dela. ".repeat(54).slice(0, 799), dolg = `${POGODBA}\n${POGODBA.replaceAll("člen", "odstavek")}`;
  const vhod = await vhodNadaljevanja("Napiši osnutek najemne pogodbe za dvanajst prostorov.", dolg, "- [x] Popravi glavo strani", povzetek);
  assert.match(vhod, /je že opravljena/);
  assert.ok(vhod.includes(povzetek), "predpogoj: cel povzetek je v vhodu");
  assert.deepEqual([vhod.includes("Lastnik: Napiši osnutek najemne pogodbe"), vhod.includes("12. člen: Najemnik")], [true, true]);
});

it("vprasanje o besedilu, ki ga je lastnik pravkar prilepil: model ga se vidi", async () => {
  const vhod = await vhodNadaljevanja(ZAPISNIK, "Zapisnik sem prebrala.", "Kdo je manjkal?");
  assert.ok(vhod.includes("odsotna je bila Mojca Izmišljena"), `prilepljeni zapisnik (${ZAPISNIK.length} znakov) ni v vhodu, zato Lina ne more odgovoriti`);
});
