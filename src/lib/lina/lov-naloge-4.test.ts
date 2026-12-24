/** Samodejno merilo iz besede v naročilu (»testov«, »napiši«, ime datoteke): opravljena naloga se konča kot »ni izpolnil vseh meril«, odgovor pa izgine. */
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
import { poveziSlack } from "./slack.server.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";

type Sporocilo = { role: string; content?: unknown };
type Zahteva = { vse: string; zadnje: string; izidov: number; /** po izjavi o izidu sledi koncni odgovor */ poIzjavi: boolean };
type Odgovor = { besedilo: string } | { klic: [string, Record<string, unknown>] };
type Okolje = { dir: string; zeton: string; v: (p: string) => string };

/** Sporocila, ki so res sla v (izmisljen) Slack. */
const poslano: string[] = [];

/** Prava Lina v zacasnem domu (pogovor, projekt, naloga, orodja, sodnik); izmisljena sta samo ponudnik modela in Slack na ravni omrezja. */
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
    globalThis.fetch = (async (naslov: unknown, init?: RequestInit) => {
      const u = String(naslov);
      if (u.includes("slack.com/")) {
        if (u.includes("chat.postMessage")) poslano.push(String(init?.body));
        return Response.json(u.includes("auth.test") ? { ok: true, team: "Ekipa" } : u.includes("conversations.list") ? { ok: true, channels: [{ id: "C0123456789", name: "ana" }] } : { ok: true, ts: "1733400002.000200" });
      }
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

/** Narocilo je opravljeno (orodja uspejo, model to pove): odgovor mora priti do lastnika, projekt pa ne sme biti »ni narejeno«. */
const opravljeno = (narocilo: string, datoteka: string, klici: (o: Okolje) => Array<[string, Record<string, unknown>]>, odgovor: string) => it(narocilo, () => {
  poslano.length = 0;
  return vLini(["Dokumenti", "Lina-naloge"], (z, o) => (z.izidov < klici(o).length ? { klic: klici(o)[z.izidov]! } : z.poIzjavi ? { besedilo: odgovor } : { klic: [IME_ZAKLJUCKA, { izid: "opravljeno" }] }), async (o) => {
    await mkdir(path.dirname(o.v(datoteka)), { recursive: true });
    await writeFile(o.v(datoteka), "Hemoglobin 142. Elektrika 62,40, voda 18,10.\n");
    await poveziSlack(o.zeton, "xoxb-1234567890-abcdefghij", o.dir);
    const { lina, izid } = await naroci(o, narocilo);
    assert.ok(lina.at(-1)!.includes(odgovor), `projekt ${izid}, poslano v Slack: ${poslano.length}; lastnik je dobil: ${JSON.stringify(lina.slice(1).map((x) => x.slice(0, 230)))}`);
    assert.match(izid, /^narejeno/);
  });
});
const beri = (f: string) => (o: Okolje): Array<[string, Record<string, unknown>]> => [["preberi_datoteko", { pot: o.v(f) }]];

opravljeno("Napiši Ani v Slack, da pridem ob petih.", "Dokumenti/a.txt", () => [["poisci_orodja", { poizvedba: "slack pošlji sporočilo" }], ["poslji_slack", { kanal: "#ana", besedilo: "Pridem ob petih." }]], "Ani sem v Slacku napisala, da prideš ob petih.");
opravljeno("Poišči v mapi Dokumenti rezultate krvnih testov in jih povzemi.", "Dokumenti/izvid.txt", beri("Dokumenti/izvid.txt"), "Hemoglobin je 142.");
opravljeno("Poišči porocilo.md v mapi Dokumenti in povej, kaj piše.", "Dokumenti/Sluzba/porocilo.md", beri("Dokumenti/Sluzba/porocilo.md"), "V poročilu sta elektrika in voda.");
opravljeno("Preberi ~/Dokumenti/racuni.txt in napiši, koliko je vse skupaj.", "Dokumenti/racuni.txt", beri("Dokumenti/racuni.txt"), "Skupaj je 80,50 EUR.");
