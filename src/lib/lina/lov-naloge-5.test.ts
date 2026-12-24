/** Premik, kopija, popravek globoko v mapi in popravek v veliki mapi so na disku opravljeni, Lina pa javi »V delovni mapi ni nobene nove ali spremenjene datoteke«. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { it } from "node:test";
import { mkdir, mkdtemp, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { asistentPogovor, asistentZgodovina } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { ukazClaudeNalog } from "./claude-naloge.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { orkestrator } from "./orkestrator.server.ts";
import { IME_ZAKLJUCKA } from "./orkestrator.ts";
import { IME_PRESOJE } from "./presoja-narocila.server.ts";
import { odpriProjekt, preberiProjekt, preveriMerilo } from "./projekt.server.ts";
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

/** Datoteka, kakrsna je pri lastniku: stara, zato je njen cas pred zacetkom naloge. */
const stara = async (f: string) => {
  await mkdir(path.dirname(f), { recursive: true });
  await writeFile(f, "vsebina\n");
  const prej = new Date(Date.now() - 40 * 24 * 3600_000);
  await utimes(f, prej, prej);
};
/** Orodja uspejo in izid je na disku: Lina mora oddati porocilo, ne »ni izpolnil vseh meril«. */
const opravljeno = (ime: string, narocilo: string, datoteke: string[], klic: (o: Okolje) => [string, Record<string, unknown>], nastane: string, odgovor: string) => it(ime, () =>
  vLini(["Prenosi", "Dokumenti", "Projekti"], (z, o) => (!z.izidov ? { klic: klic(o) } : z.poIzjavi ? { besedilo: odgovor } : { klic: [IME_ZAKLJUCKA, { izid: "opravljeno" }] }), async (o) => {
    for (const d of datoteke) await stara(o.v(d));
    const { lina, izid } = await naroci(o, narocilo);
    assert.ok(existsSync(o.v(nastane)), "predpogoj: delo je na disku res opravljeno");
    assert.ok(lina.at(-1)!.includes(odgovor), `na disku je opravljeno, projekt pa ${izid}; lastnik je dobil: ${JSON.stringify(lina.slice(1).map((x) => x.slice(0, 260)))}`);
    assert.match(izid, /^narejeno/);
  }));

opravljeno("premik v podmapo", "Naredi red v ~/Prenosi: vse račune premakni v podmapo Računi.", ["Prenosi/racun-elektrika.pdf", "Prenosi/racun-voda.pdf"],
  (o) => ["premakni_datoteke", { premiki: ["racun-elektrika.pdf", "racun-voda.pdf"].map((f) => ({ iz: o.v(`Prenosi/${f}`), v: o.v(`Prenosi/Računi/${f}`) })), ustvariMape: true }], "Prenosi/Računi/racun-voda.pdf", "Oba računa sem premaknila v ~/Prenosi/Računi.");
opravljeno("kopija datoteke", "Naredi kopijo datoteke pogodba.pdf v mapi Dokumenti, v podmapo Arhiv.", ["Dokumenti/pogodba.pdf"],
  (o) => ["kopiraj_datoteke", { viri: [o.v("Dokumenti/pogodba.pdf")], mapa: o.v("Dokumenti/Arhiv"), ustvariMape: true }], "Dokumenti/Arhiv/pogodba.pdf", "Kopija je v ~/Dokumenti/Arhiv/pogodba.pdf.");
opravljeno("popravek globoko v projektu", "Popravi v ~/Projekti/app naslov okna v Prijava.", ["Projekti/app/src/main/java/si/primer/app/Main.kt"],
  (o) => ["zapisi_datoteko", { pot: o.v("Projekti/app/src/main/java/si/primer/app/Main.kt"), vsebina: "naslov = Prijava\n", prepisi: true }], "Projekti/app/src/main/java/si/primer/app/Main.kt", "Naslov okna je zdaj Prijava.");

it("mapa z več kot 3000 datotekami: popravek v kateri koli podmapi je sprememba", () => vLini(["Dokumenti"], () => ({ besedilo: "" }), async (o) => {
  const podmape = ["2023", "2024", "2025", "2026"], prej = new Date(Date.now() - 40 * 24 * 3600_000);
  for (const m of podmape) for (let i = 0; i <= 1000; i++) await stara(o.v(`Dokumenti/${m}/${i ? `racun-${i}.pdf` : "zapisek.txt"}`));
  const p = await odpriProjekt(o.dir, "Popravi zapisek.txt v ~/Dokumenti", { delovnaMapa: o.v("Dokumenti"), potrdiTakoj: true });
  const merilo = p.merila.find((m) => m.vrsta === "sprememba")!;
  const neVidi: string[] = [];
  for (const m of podmape) {
    const f = o.v(`Dokumenti/${m}/zapisek.txt`);
    await writeFile(f, "popravljeno\n");
    if (!(await preveriMerilo(p, merilo, "k1", o.dir)).uspeh) neVidi.push(`${m}/zapisek.txt`);
    await utimes(f, prej, prej);
  }
  assert.deepEqual(neVidi, [], "popravljena datoteka po Linini presoji ni spremenjena");
}));
