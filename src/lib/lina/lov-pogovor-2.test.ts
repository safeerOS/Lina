/**
 * »Uredi« in »Ponovno generiraj« (gumb je pod ZADNJIM sporocilom, tudi pod porocilom rutine): umakne se samo vprasanje z odgovorom. Porocilo rutine
 * ali izid naloge, ki je prisel pozneje, ni odgovor na to vprasanje in ostane v pogovoru. Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { asistentPogovor, asistentZgodovina, dodajSporociloLine } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { pripraviPonovitev } from "./pogovor-ponovi.server.ts";
import { isciPogovore, novPogovor } from "./pogovori-arhiv.server.ts";
import { pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { izmenjajSinhron } from "./sinhron-telefon.server.ts";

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
const VPRASANJE = "Koliko gramov moke gre v testo za dve pici?";
const ODGOVOR = "Za dve pici 500 g moke.";
const POROCILO = "Rutina »Jutranji pregled«: mlekarna Breza je potrdila dostavo ob 6.30, zaloge kave je za tri dni.";

it("porocilo rutine za odgovorom ostane v pogovoru, na telefonu in v iskanju; ponovi se samo vprasanje", async () => {
  await vOkolju(() => ODGOVOR, async ({ dir, token }) => {
    const telefon = () => izmenjajSinhron({ rev: 0, klici: [], navodila: null, zmoznosti: ["podatek-v1"], pogovor: [] }, dir);
    await telefon();
    await asistentPogovor(VPRASANJE, token, dir);
    await dodajSporociloLine(dir, POROCILO, { izVirov: true }); // natanko tako pisejo rutine.server.ts in izidi nalog (projekt.server.ts)
    await telefon();
    const r = await pripraviPonovitev(token, dir);
    assert.ok(r.ok);
    assert.equal(r.besedilo, VPRASANJE);
    assert.deepEqual(besedila(r.zgodovina), [POROCILO], "z vprasanjem je izginilo tudi porocilo rutine");
    const izid = await asistentPogovor(r.besedilo, token, dir);
    assert.deepEqual(besedila(izid.zgodovina), [POROCILO, VPRASANJE, ODGOVOR]);
    await telefon();
    assert.deepEqual(besedila(await asistentZgodovina(token, dir)), [POROCILO, VPRASANJE, ODGOVOR], "po sinhronizaciji s telefonom");
    await novPogovor(token, dir);
    assert.equal((await isciPogovore(token, "mlekarna Breza", dir)).length, 1, "iskanje po prejsnjih pogovorih");
  });
});
