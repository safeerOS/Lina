/**
 * »Nov pogovor« ali »Nadaljuj« med odgovorom: vprasanje z odgovorom sodi v pogovor, v katerem je lastnik vprasal, ne v novega ali v starega, ki ga je
 * odprl vmes. Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { asistentPogovor, asistentZgodovina } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { nadaljujArhiviranPogovor, novPogovor, preberiArhiviranPogovor, seznamPogovorov } from "./pogovori-arhiv.server.ts";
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
const VRT = ["Kako naredim visoko gredo?", "Iz macesnovih desk in zemlje."], GOBE = ["Kako posušim jurčke?", "Na 45 stopinjah, šest ur."];
const DOPUST = ["Kam naj grem na dopust oktobra?", "V Istro, morje je še toplo."];
const ODGOVORI: Record<string, string> = Object.fromEntries([VRT, GOBE, DOPUST]);

/** Lastnik v pogovoru o vrtu vprasa o gobah in med odgovorom naredi `med`; vrne trenutni pogovor in arhiv po naslovih. */
async function menjavaMedOdgovorom(l: L, model: { zacel: Promise<void>; spusti: () => void }, med: () => Promise<unknown>) {
  await asistentPogovor(VRT[0]!, l.token, l.dir);
  const tece = asistentPogovor(GOBE[0]!, l.token, l.dir);
  await model.zacel;
  const menjava = med();
  await new Promise((r) => setTimeout(r, 200)); // klik je obdelan, model se se odgovarja
  model.spusti();
  await Promise.all([tece, menjava]);
  const arhiv: Record<string, string[]> = {};
  for (const v of await seznamPogovorov(l.token, l.dir)) arhiv[v.naslov] = besedila((await preberiArhiviranPogovor(l.token, v.id, l.dir))!.sporocila);
  return { trenutni: besedila(await asistentZgodovina(l.token, l.dir)), arhiv };
}
function pocasenModel() {
  let spusti = () => undefined as void, zacelo = () => undefined as void;
  const cakaj = new Promise<void>((r) => { spusti = r; }), zacel = new Promise<void>((r) => { zacelo = r; });
  const odgovori: Lazni = async (telo) => {
    const vprasanje = Object.keys(ODGOVORI).filter((v) => telo.includes(`Lastnik: ${v}\\nLina:`)).at(-1);
    if (vprasanje === GOBE[0]) { zacelo(); await cakaj; }
    return ODGOVORI[vprasanje ?? ""] ?? "V redu.";
  };
  return { odgovori, zacel, spusti };
}

it("»Nov pogovor« med odgovorom: nov pogovor je prazen, stari ima vprasanje in odgovor", async () => {
  const m = pocasenModel();
  await vOkolju(m.odgovori, async (l) => {
    const r = await menjavaMedOdgovorom(l, m, () => novPogovor(l.token, l.dir));
    assert.deepEqual(r, { trenutni: [], arhiv: { [VRT[0]!]: [...VRT, ...GOBE] } }, "vprasanje iz starega pogovora je v novem, v starem ga ni");
  });
});

it("»Nadaljuj« drug pogovor med odgovorom: vanj ne pride tuje vprasanje", async () => {
  const m = pocasenModel();
  await vOkolju(m.odgovori, async (l) => {
    await asistentPogovor(DOPUST[0]!, l.token, l.dir);
    const { id } = await novPogovor(l.token, l.dir);
    const r = await menjavaMedOdgovorom(l, m, () => nadaljujArhiviranPogovor(l.token, id, l.dir));
    assert.deepEqual(r, { trenutni: DOPUST, arhiv: { [VRT[0]!]: [...VRT, ...GOBE] } }, "vprasanje o gobah je v pogovoru o dopustu, v pogovoru o vrtu ga ni");
  });
});
