/** Lastnik poslje dopolnilo, ko model naloge ze pise koncni odgovor: Lina potrdi »Sporočilo sem dodala v nalogo«, naloga pa se konca brez njega. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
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

it("dopolnilo med zadnjim klicem modela: Lina ga ne izgubi, ko pravi, da ga je dodala v nalogo", () => {
  let zacel = () => {}, spusti = () => {};
  const pise = new Promise<void>((r) => { zacel = r; }), vrata = new Promise<void>((r) => { spusti = r; });
  let drzano = false;
  const model = async (z: Zahteva, o: Okolje): Promise<Odgovor> => {
    const f = o.v("Dokumenti/seznam.txt"), kruh = z.vse.includes("kruh");
    if (!z.izidov) return { klic: ["zapisi_datoteko", { pot: f, vsebina: "seznam\nmleko\n", prepisi: true }] };
    // vesten model: ko dopolnilo vidi, ga izvede
    if (kruh && !(await readFile(f, "utf8")).includes("kruh")) return { klic: ["zapisi_datoteko", { pot: f, vsebina: "seznam\nmleko\nkruh\n", prepisi: true }] };
    if (!z.poIzjavi) return { klic: [IME_ZAKLJUCKA, { izid: "opravljeno" }] };
    // koncni odgovor nastaja nekaj sekund; v tem casu lastnik poslje dopolnilo
    if (!drzano) { drzano = true; zacel(); await vrata; }
    return { besedilo: kruh ? "V seznam sem dodala mleko in kruh." : "V seznam sem dodala mleko." };
  };
  return vLini(["Dokumenti"], model, async (o) => {
    await writeFile(o.v("Dokumenti/seznam.txt"), "seznam\n");
    await asistentPogovor("Popravi datoteko ~/Dokumenti/seznam.txt: dodaj vrstico mleko.", o.zeton, o.dir);
    await pise;
    const d = (await asistentPogovor("Popravi datoteko ~/Dokumenti/seznam.txt: dodaj še vrstico kruh.", o.zeton, o.dir)).zgodovina.at(-1)!.besedilo;
    assert.match(d, /Sporočilo sem dodala v nalogo, ki že teče/);
    spusti();
    const { lina, izid } = await pocakaj(o);
    assert.equal(await readFile(o.v("Dokumenti/seznam.txt"), "utf8"), "seznam\nmleko\nkruh\n", `projekt ${izid}; Lina je rekla »${d.slice(0, 44)}…« in koncala z: ${JSON.stringify(lina.at(-1))}`);
  });
});
