/**
 * Pogovor z Lino tece vec dni, vhod modela pa ima samo trenutni cas: pri sporocilu z drugega dne mora biti tudi njegov datum, sicer model »jutri« od
 * vceraj bere, kot da je napisano danes. Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { asistentPogovor, dodajVPogovorZaPreizkus } from "./asistent-pogovor.server.ts";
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
it("»jutri« od vceraj: model dobi datum sporocila", async () => {
  await vOkolju(() => "V redu.", async ({ dir, token, zahteve }) => {
    const vceraj = new Date(Date.now() - 86_400_000);
    // izmenjava, kot jo je vceraj zapisal pogovor (isti zapis, samo cas je vcerajsnji)
    await dodajVPogovorZaPreizkus(dir, [{ vloga: "lastnik", besedilo: "Jutri imam ob 9.00 vodovodarja, zato pridem v pisarno šele popoldne.", cas: vceraj.toISOString() }, { vloga: "lina", besedilo: "V redu.", cas: vceraj.toISOString() }], false, null);
    await asistentPogovor("Kdaj pride vodovodar?", token, dir);
    const vhod = (JSON.parse(zahteve.at(-1)!) as { messages: { content: string }[] }).messages.at(-1)!.content;
    const [casZdaj, ...pogovor] = vhod.split("\n");
    assert.match(casZdaj!, /Trenutni čas po sistemu/);
    const pred = pogovor.join("\n").split("Jutri imam ob 9.00")[0]!;
    const [leto, mesec, dan] = vceraj.toLocaleDateString("sv-SE", { timeZone: "Europe/Ljubljana" }).split("-").map(Number);
    assert.match(pred, new RegExp(`${leto}-${String(mesec).padStart(2, "0")}-${String(dan).padStart(2, "0")}|${dan}\\. ?${mesec}\\.`), `vodovodar pride DANES, model pa dobi samo »${pred}Jutri imam ob 9.00 vodovodarja«, zato Lina rece, da pride jutri`);
  });
});
