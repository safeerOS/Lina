/**
 * »Ponovno generiraj« (ali »Uredi«) in novega odgovora ni: ponudnik ne odgovori, dnevna meja, zavrnjena privolitev ali lastnikov »Ustavi«.
 * Prejsnje vprasanje in odgovor morata ostati v pogovoru. Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { asistentPogovor, asistentZgodovina, ustaviPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { pripraviPonovitev } from "./pogovor-ponovi.server.ts";
import { isciPogovore, novPogovor } from "./pogovori-arhiv.server.ts";
import { pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { izmenjajSinhron } from "./sinhron-telefon.server.ts";
import { prikliciSpomin } from "./spomin-pogovor.server.ts";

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
const VPRASANJE = "Sestavi ponudbo za kavarno Pri mlinu s cenikom.";
const PRVI = "Ponudba za kavarno Pri mlinu: 12 stolov po 85 EUR, dostava v torek.";
const telefon = (dir: string) => izmenjajSinhron({ rev: 0, klici: [], navodila: null, zmoznosti: ["podatek-v1"], pogovor: [] }, dir);

it("ponudnik med »Ponovno generiraj« ne odgovori: prejsnje vprasanje in odgovor ostaneta v pogovoru, iskanju in spominu", async () => {
  let nedosegljiv = false;
  await vOkolju(() => { if (nedosegljiv) throw new TypeError("fetch failed"); return PRVI; }, async ({ dir, token }) => {
    await telefon(dir); // seznanjen telefon
    await asistentPogovor(VPRASANJE, token, dir);
    await telefon(dir);
    nedosegljiv = true;
    const r = await pripraviPonovitev(token, dir);
    assert.ok(r.ok);
    const izid = await asistentPogovor(r.besedilo, token, dir); // kot gumb »Ponovno generiraj« v pogovor.tsx
    assert.equal(izid.ok, false);
    assert.deepEqual(besedila(izid.zgodovina), [VPRASANJE, PRVI], "lastnik po napaki vidi prazen pogovor: vprasanja in prejsnjega odgovora ni vec");
    await telefon(dir);
    assert.deepEqual(besedila(await asistentZgodovina(token, dir)), [VPRASANJE, PRVI], "po sinhronizaciji s telefonom");
    assert.match(await prikliciSpomin(dir, "ponudba kavarna mlin"), /12 stolov/, "Lina se odgovora spomni");
    // ponudnik spet dela: nov odgovor zamenja starega, dvojnikov ni
    nedosegljiv = false;
    pocistiIzlocitve();
    const drugic = await pripraviPonovitev(token, dir);
    assert.ok(drugic.ok);
    assert.deepEqual(besedila((await asistentPogovor(drugic.besedilo, token, dir)).zgodovina), [VPRASANJE, PRVI]);
    nedosegljiv = true;
    assert.deepEqual(besedila((await asistentPogovor("Kaj pa dostava?", token, dir)).zgodovina), [VPRASANJE, PRVI], "poznejsa napaka stare izmenjave ne podvoji");
    await novPogovor(token, dir);
    assert.equal((await isciPogovore(token, "pri mlinu", dir)).length, 1);
  });
});

it("»Ustavi« med »Ponovno generiraj«: prejsnji odgovor ostane", async () => {
  let klican = () => undefined as void;
  const zacel = new Promise<void>((r) => { klican = r; });
  let molci = false;
  await vOkolju(async (_telo, signal) => {
    if (!molci) return PRVI;
    klican();
    return new Promise<string>((_r, ne) => signal?.addEventListener("abort", () => ne(new DOMException("aborted", "AbortError"))));
  }, async ({ dir, token }) => {
    await asistentPogovor(VPRASANJE, token, dir);
    molci = true;
    const r = await pripraviPonovitev(token, dir);
    assert.ok(r.ok);
    const tece = asistentPogovor(r.besedilo, token, dir);
    await zacel;
    assert.equal(await ustaviPogovor(token, dir), true);
    assert.ok(besedila((await tece).zgodovina).includes(PRVI), "lastnik po »Ustavi« nima ne novega ne prejsnjega odgovora");
  });
});
