/** Naročilo z več točkami: Lina ga izvaja po korakih; v pogovor pride samo odgovor zadnjega koraka. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { asistentPogovor, asistentZgodovina } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { ukazClaudeNalog } from "./claude-naloge.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { orkestrator } from "./orkestrator.server.ts";
import { IME_ZAKLJUCKA } from "./orkestrator.ts";
import { IME_PRESOJE } from "./presoja-narocila.server.ts";
import { preberiProjekt } from "./projekt.server.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";

type Sporocilo = { role: string; content?: unknown };
type Zahteva = { vse: string; zadnje: string; izidov: number; /** po izjavi o izidu sledi koncni odgovor */ poIzjavi: boolean };
type Odgovor = { besedilo: string } | { klic: [string, Record<string, unknown>] };
type Okolje = { dir: string; zeton: string; v: (p: string) => string };

/** Prava Lina v zacasnem domu (pogovor, projekt, naloga, orodja, sodnik); izmisljen je samo ponudnik modela na ravni omrezja. */
async function vLini(mape: string[], model: (z: Zahteva, o: Okolje) => Odgovor | Promise<Odgovor>, fn: (o: Okolje) => Promise<void>): Promise<void> {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "naloge-")));
  const v = (p: string) => path.join(koren, "dom", p);
  const o: Okolje = { dir: path.join(koren, "podatki"), zeton: "", v };
  const prej = { HOME: process.env.HOME, LINA_DATA: process.env.LINA_DATA };
  const pravi = globalThis.fetch;
  const json = (message: unknown, finish_reason: string) => new Response(JSON.stringify({ choices: [{ message, finish_reason }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200, headers: { "Content-Type": "application/json" } });
  let st = 0;
  const klic = (ime: string, a: unknown) => json({ content: null, tool_calls: [{ id: `k${++st}`, type: "function", function: { name: ime, arguments: JSON.stringify(a) } }] }, "tool_calls");
  try {
    for (const m of [o.dir, ...mape.map(v)]) await mkdir(m, { recursive: true });
    Object.assign(process.env, { HOME: v(""), LINA_DATA: o.dir });
    o.zeton = await setupOwner("geslo-preizkusa-1234", o.dir);
    await ukazClaudeNalog(o.zeton, { ukaz: "mape", mape: mape.map(v) }, o.dir);
    await ukazClaudeNalog(o.zeton, { ukaz: "prepovedane", mape: [] }, o.dir);
    globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
      const d = JSON.parse(String(init?.body ?? "{}")) as { messages?: Sporocilo[]; tools?: Array<{ function: { name: string } }> };
      const orodja = (d.tools ?? []).map((x) => x.function.name), vse = d.messages ?? [];
      if (orodja.includes(IME_PRESOJE)) return klic(IME_PRESOJE, { zadrzek: false, naroceno: true });
      const zadnje = String(vse.at(-1)?.content ?? "");
      const r = await model({ vse: JSON.stringify(vse), zadnje, izidov: vse.filter((m) => m.role === "tool").length, poIzjavi: zadnje.includes("Izjava zapisana") }, o);
      return "klic" in r ? klic(...r.klic) : json({ content: r.besedilo }, "stop");
    }) as typeof fetch;
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: true } as never, o.zeton, o.dir);
    await fn(o);
  } finally {
    globalThis.fetch = pravi;
    for (const [k, x] of Object.entries(prej)) if (x === undefined) delete process.env[k]; else process.env[k] = x;
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

/** Lastnik napise narocilo, potrdi listino in vprasanja ter pocaka konec; vrne vse, kar v pogovoru vidi od Line, in stanje projekta. */
async function naroci(o: Okolje, narocilo: string): Promise<{ lina: string[]; izid: string }> {
  const r = await asistentPogovor(narocilo, o.zeton, o.dir);
  if (/odgovorite »da«/.test(r.zgodovina.at(-1)?.besedilo ?? "")) await asistentPogovor("da", o.zeton, o.dir);
  return pocakaj(o);
}
async function pocakaj(o: Okolje): Promise<{ lina: string[]; izid: string }> {
  const ork = orkestrator(o.dir);
  let mirno = 0;
  for (const k = Date.now() + 30_000; Date.now() < k && mirno < 20; await new Promise((x) => setTimeout(x, 50))) {
    for (const q of stanjeVprasanjZaRoot(o.dir).vprasanja.filter((x) => x.stanje === "caka")) await odgovoriNaVprasanje(o.dir, q.id, "dovoli", q.zgostitev, "lastnik");
    const vse = await ork.seznam();
    mirno = vse.length && vse.every((x) => ["koncano", "ustavljeno", "napaka"].includes(x.faza)) ? mirno + 1 : 0;
  }
  const projekt = (await ork.seznam()).find((x) => x.projekt)?.projekt;
  const p = projekt ? await preberiProjekt(o.dir, projekt) : null;
  return { lina: (await asistentZgodovina(o.zeton, o.dir)).filter((s) => s.vloga !== "lastnik").map((s) => s.besedilo), izid: `${p?.faza}/${p?.razlog}` };
}

/** Model dela samo tekoci korak, kot mu Lina naroci (»TEKOČI KORAK (delaj samo tega ...)«), izid pa izjavi ob zadnjem koraku. */
const poKorakih = (odgovori: string[]) => (z: Zahteva, o: Okolje): Odgovor => {
  if (!z.izidov) return { klic: ["preberi_datoteko", { pot: o.v("Dokumenti/racuni.txt") }] };
  const korak = Number(/TEKOČI KORAK \([^)]*\): k(\d)/.exec(z.vse)?.[1] ?? 1);
  return korak < odgovori.length || z.poIzjavi ? { besedilo: odgovori[korak - 1]! } : { klic: [IME_ZAKLJUCKA, { izid: "opravljeno" }] };
};

it("naročilo s tremi točkami: lastnik dobi odgovor na vsako točko, ne samo na zadnjo", () => {
  const odgovori = ["Imaš 3 račune.", "Najvišji je račun za elektriko.", "Skupaj znašajo 110,40 EUR."];
  return vLini(["Dokumenti"], poKorakih(odgovori), async (o) => {
    await writeFile(o.v("Dokumenti/racuni.txt"), "elektrika 62,40\nvoda 18,10\ninternet 29,90\n");
    const { lina } = await naroci(o, "Preglej ~/Dokumenti/racuni.txt:\n1. povej, koliko računov imam\n2. povej, kateri račun je najvišji\n3. povej, koliko znašajo skupaj");
    const manjka = odgovori.filter((x) => !lina.join("\n").includes(x));
    assert.deepEqual(manjka, [], `lastnik je dobil samo: ${JSON.stringify(lina.at(-1))}`);
  });
});

it("točka, ki ni uspela: lastnik to izve, čeprav naslednje uspejo", () => {
  const odgovori = ["Računa za plin nisem našla: v datoteki ga ni.", "Najvišji je račun za elektriko."];
  return vLini(["Dokumenti"], poKorakih(odgovori), async (o) => {
    await writeFile(o.v("Dokumenti/racuni.txt"), "elektrika 62,40\nvoda 18,10\ninternet 29,90\n");
    const { lina, izid } = await naroci(o, "Preglej ~/Dokumenti/racuni.txt:\n1. povej, koliko znaša račun za plin\n2. povej, kateri račun je najvišji");
    assert.ok(lina.join("\n").includes(odgovori[0]!), `projekt ${izid}; lastnik je dobil samo: ${JSON.stringify(lina.at(-1))}`);
  });
});
