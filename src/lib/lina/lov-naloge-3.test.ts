/** Datotečna naloga iz pogovora: odgovor modela je odrezan sredi zadnje zahtevane datoteke, Lina pa javi »Datoteke sem zapisala«. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { asistentPogovor, asistentZgodovina } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { ukazClaudeNalog } from "./claude-naloge.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { IME_PRESOJE } from "./presoja-narocila.server.ts";
import { pocakajProgramerskoNalogo } from "./programerska-naloga.server.ts";

type Sporocilo = { role: string; content?: unknown };
type Zahteva = { vse: string; zadnje: string; izidov: number; /** po izjavi o izidu sledi koncni odgovor */ poIzjavi: boolean };
type Odgovor = { besedilo: string; odrezan?: boolean } | { klic: [string, Record<string, unknown>] };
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
      return "klic" in r ? klic(...r.klic) : json({ content: r.besedilo }, r.odrezan ? "length" : "stop");
    }) as typeof fetch;
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: true } as never, o.zeton, o.dir);
    await fn(o);
  } finally {
    globalThis.fetch = pravi;
    for (const [k, x] of Object.entries(prej)) if (x === undefined) delete process.env[k]; else process.env[k] = x;
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

const blok = (ime: string, vsebina: string) => `=== DATOTEKA: ${ime} ===\n${vsebina}\n=== KONEC ===\n`;
// odgovor modela ima mejo 4000 zetonov: tretja datoteka je odrezana sredi stavka
const ODREZAN: Odgovor = { besedilo: `${blok("index.html", "<!doctype html><title>Kavarna</title><h1>Kavarna</h1>")}${blok("slog.css", "body { font: 16px sans-serif }")}=== DATOTEKA: kontakt.html ===\n<!doctype html><title>Kontakt</title><p>Odprti smo od`, odrezan: true };
const NAROCILO = "Naredi mi spletno stran za kavarno v mapi ~/Lina-naloge/stran: index.html, slog.css in kontakt.html.";
const jePisanje = (z: Zahteva) => z.vse.includes("=== DATOTEKA: ime.ext ===");
const izid = async (o: Okolje) => {
  await asistentPogovor(NAROCILO, o.zeton, o.dir);
  await pocakajProgramerskoNalogo(o.dir);
  return { lina: (await asistentZgodovina(o.zeton, o.dir)).at(-1)!.besedilo, naDisku: (await readdir(o.v("Lina-naloge/stran"))).sort() };
};

it("tri datoteke, odgovor odrezan pri tretji: Lina jo dobi v naslednjem obratu", () => {
  let obrat = 0;
  return vLini(["Lina-naloge"], (z) => (!jePisanje(z) ? { besedilo: "V redu." } : obrat++ === 0 ? ODREZAN : { besedilo: blok("kontakt.html", "<!doctype html><title>Kontakt</title><p>Odprti smo od 7. do 15. ure.</p>") }), async (o) => {
    const { lina, naDisku } = await izid(o);
    assert.deepEqual(naDisku, ["index.html", "kontakt.html", "slog.css"], `Lina je lastniku rekla: ${JSON.stringify(lina)}`);
  });
});

it("vsak odgovor je odrezan: Lina pove, da naloge ni dokončala", () =>
  vLini(["Lina-naloge"], (z) => (jePisanje(z) ? ODREZAN : { besedilo: "V redu." }), async (o) => {
    const { lina, naDisku } = await izid(o);
    assert.equal(naDisku.includes("kontakt.html"), false);
    assert.match(lina, /nisem dokončala/, "kontakt.html manjka");
  }));
