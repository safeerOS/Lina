/**
 * Priklic iz spomina: iz daljsega sporocila mora model dobiti tisti del, zaradi katerega je bilo najdeno (ne vedno prvih 300 znakov), rez mora biti
 * viden, datum pa po ljubljanskem casu. Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { novPogovor } from "./pogovori-arhiv.server.ts";
import { pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { prikliciSpomin, zapisiIzmenjavo } from "./spomin-pogovor.server.ts";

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
const OBISK = "Danes sem bil z mojstrom na ogledu hiše. Najprej sva pregledala streho, kjer je treba zamenjati osem strešnikov in očistiti žleb, potem kopalnico, kjer pušča odtok pod umivalnikom, nato še klet, kjer je na severni steni vlaga in bo treba izkopati jarek. Dela trajajo dva tedna, material pripeljejo sami, odpadke odpeljejo sproti. Za fasado sva izbrala barvo z oznako Breza 214, podstavek pa bo v odtenku Skrilavec 87.";

it("podatek za 300. znakom sporocila: Lina ga v novem pogovoru dobi iz spomina", async () => {
  await vOkolju(() => "V redu.", async ({ dir, token, zahteve }) => {
    await asistentPogovor(OBISK, token, dir);
    await novPogovor(token, dir);
    await asistentPogovor("Katero barvo sva izbrala za fasado?", token, dir);
    const vhod = zahteve.find((t) => t.includes("Lastnik: Katero barvo")) ?? "";
    assert.match(vhod, /Danes sem bil z mojstrom|izbrala barvo/, "izhodisce: sporocilo je v priklicu");
    assert.match(vhod, /Breza 214/, "sporocilo je bilo najdeno zaradi barve in fasade, model pa dobi samo prvih 300 znakov, kjer tega ni: lastniku rece, da ne ve, ali si izmisli");
    assert.match(vhod, /Lastnik: …/, "rez je viden");
  });
});

it("»jutri« v sporocilu po polnoci: datum v priklicu je ljubljanski, ne dan prej", async () => {
  await vOkolju(() => "V redu.", async ({ dir }) => {
    await zapisiIzmenjavo(dir, "Zobozdravnik je jutri ob 10.00.", "V redu.", new Date("2026-12-24T00:30:00+01:00"), true);
    assert.match(await prikliciSpomin(dir, "Kdaj imam zobozdravnika?"), /^- 2026-12-24 Lastnik: Zobozdravnik je jutri/m, "napisano 24. 12. ob 0.30, torej je termin 25. 12.; po napacnem datumu Lina pove 24. 12.");
  });
});
