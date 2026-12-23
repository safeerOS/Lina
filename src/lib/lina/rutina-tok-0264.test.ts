/**
 * Prosnja za ponavljanje skozi cel tok (0.2.64): pogovor, naloga s telefona, ukaz »nova«, tok n8n in trditve modela. Povsod isto: rutina ali
 * vprasanje, nikoli enkratna izvedba; pripoved in enkratna naloga gresta po svoji obicajni poti. Lazen model (fetch), brez omrezja.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { access, mkdir, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { asistentPogovor, asistentZgodovina } from "./asistent-pogovor.server.ts";
import type { Dogodek, IzvajalecClaudeCode } from "./asistent.server.ts";
import { setupOwner } from "./auth.server.ts";
import { jeZahtevaCevovodaIzdaje } from "./cevovod-izdaje.ts";
import { ukazClaudeNalog } from "./claude-naloge.server.ts";
import { IzvajalecLina } from "./izvajalec-zdruzeni.server.ts";
import { IzvajalecOrkestrator } from "./izvajalec-orkestrator.server.ts";
import { shraniIzbiroJezika } from "./jezik.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { dodajZapis, koledarSeznam } from "./koledar.server.ts";
import { razberiLokalniUkaz } from "./lokalni-ukazi.ts";
import { sestaviTokIzOpisa } from "./n8n.ts";
import { zaznajOdpiranjePrograma } from "./odpri-program.server.ts";
import { vprasanjeRutine, VPRASANJE_NALOGE, VPRASANJE_URNIKA } from "./openbot/routine-planner.ts";
import { orkestrator, stanjeOrkestratorja, ukazOrkestratorja } from "./orkestrator.server.ts";
import { preberiProjekt, seznamProjektov, zapisiProjekt } from "./projekt.server.ts";
import { nastaviProgramerskoNalogoZaPreizkus, pocakajProgramerskoNalogo, zacniProgramerskoNalogo, zaznajDatotecnoNalogo, zaznajProgramerskoNalogo } from "./programerska-naloga.server.ts";
import { preberiRutine, preveriInPozeniRutine, rutinaIzBesed, ukazRutin } from "./rutine.server.ts";
import { trdiRutino } from "./trditve-dejanj.ts";

type Okolje = { dir: string; dom: string; token: string; klicev: () => number; povej: (stavek: string) => Promise<string>; rutine: () => Promise<string[]>; nalog: () => Promise<number> };
/** Lina v zacasni mapi z dovoljenima mapama in laznim modelom, ki vedno odgovori enako (klic: najprej poklice to orodje; klici: po vrsti vsako od teh). */
async function vOkolju(delo: (o: Okolje) => Promise<void>, { model = "V redu.", en = false, klic, klici }: { model?: string | (() => string | Promise<string>); en?: boolean; klic?: (dom: string) => [string, Record<string, unknown>]; klici?: (dom: string) => Array<[string, Record<string, unknown>]> } = {}): Promise<void> {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-tok-")));
  const [dir, dom] = [path.join(koren, "d"), path.join(koren, "h")];
  for (const m of [dir, path.join(dom, "Dokumenti"), path.join(dom, "Prejeto")]) await mkdir(m, { recursive: true });
  const prej = { HOME: process.env.HOME, LINA_DATA: process.env.LINA_DATA };
  const fetchPrej = globalThis.fetch;
  Object.assign(process.env, { HOME: dom, LINA_DATA: dir });
  let klicev = 0;
  try {
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniIzbiroJezika(en ? "en" : "sl", token, dir);
    await ukazClaudeNalog(token, { ukaz: "mape", mape: [path.join(dom, "Dokumenti"), path.join(dom, "Prejeto")] }, dir);
    await ukazClaudeNalog(token, { ukaz: "prepovedane", mape: [] }, dir);
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: true }, token, dir);
    globalThis.fetch = async (_: unknown, init?: RequestInit) => {
      // pogovorni urnik, spored in presoja naročila so ločena vprašanja modelu (urnik-iz-pogovora-0264, spored-iz-pogovora-0264, presoja-narocila-0264); ta jih ne zna, zato odloči koda ali lastnik
      if (/"name":"(?:razberi_urnik|presoja_narocila|vprasanje_o_sporedu)"/.test(String(init?.body ?? ""))) return new Response(JSON.stringify({ choices: [{ message: { content: "?" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 });
      const k = klici ? klici(dom)[klicev++] : klicev++ ? undefined : klic?.(dom);
      const message = k ? { content: null, tool_calls: [{ id: `k${klicev}`, type: "function", function: { name: k[0], arguments: JSON.stringify(k[1]) } }] } : { content: typeof model === "string" ? model : await model() };
      return new Response(JSON.stringify({ choices: [{ message, finish_reason: k ? "tool_calls" : "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 });
    };
    await delo({
      dir, dom, token, klicev: () => klicev,
      povej: async (stavek) => (await asistentPogovor(stavek, token, dir)).zgodovina.at(-1)?.besedilo ?? "",
      rutine: async () => (await preberiRutine(dir)).rutine.map((r) => r.urnik.opisSl),
      // projekt po neuspelem dokazu sam zazene popravek: to ni nova naloga
      nalog: async () => new Set((await orkestrator(dir).seznam()).map((s) => s.projekt ?? s.id)).size,
    });
  } finally {
    for (const n of await orkestrator(dir).seznam().catch(() => [])) await orkestrator(dir).ustavi(n.id).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 100));
    globalThis.fetch = fetchPrej;
    for (const [k, v] of Object.entries(prej)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(koren, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
}

const ENKRAT_POVE = /Nalogo izvedem enkrat\. Če naj se ponavlja, napiši/;
describe("pogovor: rutina ali vprasanje pred vsemi enkratnimi potmi", () => {
  for (const [stavek, urnik] of [
    ["vsak dan ob 22h ustvari kopijo mape ~/Dokumenti", "vsak dan ob 22:00"],
    ["posodobi programe v ~/Dokumenti vsak dan ob 7", "vsak dan ob 07:00"], // prej enkratna naloga: glagol ni bil na seznamu
    ["naredi kopijo mape ~/Dokumenti ob petkih ob 18h", "vsak petek ob 18:00"],
    ["vsak petek ob 18h poženi CI in namesti deb", "vsak petek ob 18:00"], // prej cevovod izdaje
    ["vsak dan ob 7h naredi delovno kopijo programa lina", "vsak dan ob 07:00"], // prej delovna kopija
    ["vsak dan ob 7h ustvari datoteko ~/Lina-naloge/porocilo.md", "vsak dan ob 07:00"], // prej programerska naloga
    ["odpri kalkulator vsak dan ob 7h", "vsak dan ob 07:00"], // prej se je program odprl takoj
    ["vsak dan ob 7 naj Claude Code preveri repozitorij", "vsak dan ob 07:00"],
    ["preveri mapo ~/Prejeto vsake dve uri", "vsake 2 h"],
  ] as const)
    it(`${stavek} -> ${urnik}`, () => vOkolju(async (o) => {
      const odgovor = await o.povej(stavek);
      assert.deepEqual([await o.rutine(), await o.nalog(), o.klicev()], [[urnik], 0, 0], odgovor);
      assert.match(odgovor, new RegExp(`Shranila sem rutino.*\\(${urnik}`));
    }));
  for (const stavek of ["vsak teden ustvari kopijo mape Dokumenti", "vsak ponedeljek ob 7h in vsak petek ob 16h pošlji poročilo", "vsak dan ob 7h preveri pošto. Ob vikendih ne.", "vsako jutro mi povej vreme"])
    it(`${stavek} -> vprasanje`, () => vOkolju(async (o) => {
      assert.equal(await o.povej(stavek), VPRASANJE_URNIKA.sl);
      assert.deepEqual([await o.rutine(), await o.nalog(), o.klicev()], [[], 0, 0]);
    }));
  it("bliznjica pred vrati (shranjen postopek, učna pot) prosnje za ponavljanje ne izvede enkrat", () => vOkolju(async (o) => {
    for (const s of ["zaženi postopek iskanje z Vozovnice vsak dan ob 7h", "pokaži učno pot za podatkovne strukture vsak dan ob 7h", "vsak dan ob 7h preveri, kje je moj paket"]) assert.match(await o.povej(s), /^Shranila sem rutino .*vsak dan ob 07:00/, s);
    assert.match(await o.povej("učna pot za podatkovne strukture po 5 ur tedensko"), /^Učna pot: .*pri 5 urah na teden/);
    assert.equal((await o.rutine()).length, 3);
  }));
  it("naročilo s ponavljanjem in priponko: Lina pove, da ga je opravila enkrat; izmišljena rutina odpade", () => vOkolju(async (o) => {
    const s = async (stavek: string) => (await asistentPogovor(stavek, o.token, o.dir, [{ ime: "zaloga.txt", mime: "text/plain", podatki: Buffer.from("1\n2\n3\n").toString("base64") }])).zgodovina.at(-1)!.besedilo;
    const r = await s("vsak dan ob 7h mi povej vsoto iz te tabele");
    assert.match(r, /^Vsota je 6\./);
    assert.doesNotMatch(r, /sem ustvarila rutino/);
    assert.match(r, /Priponko sem obdelala enkrat/);
    assert.deepEqual(await o.rutine(), []);
    assert.doesNotMatch(await s("preveri vsako vrstico in povej vsoto"), /Priponko sem obdelala enkrat/);
  }, { model: "Vsota je 6. Za vsak dan ob 7.00 sem ustvarila rutino." }));
  it("brez ure: 9.00, kar Lina pove; enak stavek ne naredi druge rutine", () => vOkolju(async (o) => {
    assert.match(await o.povej("vsak dan preveri pošto"), /Točne ure v stavku ni, zato sem izbrala 9\.00/);
    assert.doesNotMatch(await o.povej("vsak dan ob 9h preveri pošto"), /ure v stavku ni/i);
    await o.povej("vsak dan preveri pošto");
    assert.equal((await o.rutine()).length, 2);
  }));
  it("angleski lastnik dobi angleski odgovor in vprasanje", () => vOkolju(async (o) => {
    assert.match(await o.povej("every day at 7 check the folder"), /^Saved the routine .*every day at 07:00/);
    assert.equal(await o.povej("every month send the report"), VPRASANJE_URNIKA.en);
  }, { en: true }));
  it("vprašanje o drugem dnevu odgovori koda iz koledarja, v jeziku vprašanja", () => vOkolju(async (o) => {
    assert.match(await o.povej("kaj imam v petek?"), /^(?:Za (?:danes|jutri|dan petek, .*) nimate|Ni) dogodkov ali opomnikov/);
    assert.match(await o.povej("what do I have on Friday?"), /^You have no events or reminders: Friday/);
    assert.match(await o.povej("kaj imam ta teden"), /^(?:Ni|Za danes nimate) dogodkov ali opomnikov/);
    assert.equal(await o.nalog(), 0);
  }));
  it("vprašanje po sporedu v pogovornem jeziku: dan pove presoja, dogodke koda; navadno sporočilo gre v pogovor", () => vOkolju(async (o) => {
    const prej = globalThis.fetch, vprasana: string[] = [], j = new Date(), jutri = new Date(j.getFullYear(), j.getMonth(), j.getDate() + 1).toLocaleDateString("sv-SE");
    await dodajZapis(o.dir, { vrsta: "dogodek", naslov: "Zobar", cas: `${jutri}T09:00` });
    globalThis.fetch = async (u: RequestInfo | URL, init?: RequestInit) => {
      const b = String(init?.body ?? "");
      if (!b.includes('"name":"vprasanje_o_sporedu"')) return prej(u, init);
      assert.ok(!b.includes("Zobar"), "koledar ne gre k modelu");
      const da = b.includes("kva mam jutr");
      vprasana.push(da ? "da" : "ne");
      return new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [{ id: "s", type: "function", function: { name: "vprasanje_o_sporedu", arguments: JSON.stringify({ drugo: !da, spored: da, od: jutri, do: jutri }) } }] }, finish_reason: "tool_calls" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 });
    };
    assert.equal(await o.povej("ej lina kva mam jutr vse, da vem kdaj vstat"), "Za jutri imate 1:\n• 09:00 dogodek: Zobar");
    for (const s of ["a imam kakšen sestanek preveč? mislim, da delam preveč", "kaj imam jutri zvečer za večerjo"]) assert.equal(await o.povej(s), "V redu.", s);
    assert.deepEqual([vprasana, await o.nalog()], [["da", "ne", "ne"], 0]);
  }));
  it("ponavljajoc opomnik ne gre v koledar kot enkraten: opomni ga rutina, za vnos v koledar in nejasen urnik pa Lina to pove", () => vOkolju(async (o) => {
    for (const s of ["vpiši v koledar vsak dan ob 7 tablete", "opomni me vsak dan ob 7 na tablete v koledarju", "opomni me vsak mesec na položnice"]) assert.match(await o.povej(s), /Koledar zna samo enkraten opomnik, zato ponavljajočega nisem zapisala/, s);
    assert.deepEqual([await koledarSeznam(o.token, o.dir), await o.rutine(), await o.nalog()], [[], [], 0]);
    assert.match(await o.povej("opomni me vsak dan ob 7 na tablete"), /^Shranila sem rutino »opomni me vsak dan ob 7 na tablete« \(vsak dan ob 07:00/);
    assert.deepEqual([await koledarSeznam(o.token, o.dir), await o.nalog()], [[], 0]);
    // ob teku model izve, naj opomni v odgovoru in v koledar ne zapisuje
    await preveriInPozeniRutine(o.dir, Date.now() + 86_400_000 * 2);
    for (const konec = Date.now() + 20_000; Date.now() < konec && !(await orkestrator(o.dir).seznam()).length; ) await new Promise((r) => setTimeout(r, 20));
    const n = (await orkestrator(o.dir).seznam())[0]!;
    assert.match(n.cilj, /opomni me vsak dan ob 7 na tablete[\s\S]*v koledar ne zapisuj/);
  }));
  it("pripoved in odgovor brez naloge gresta v pogovor, brez vprasanja o urniku", () => vOkolju(async (o) => {
    for (const s of ["povej, koliko računov pride vsak mesec", "vsak mesec plačujem 50 EUR za elektriko, je to preveč?", "vsak mesec"]) assert.doesNotMatch(await o.povej(s), /urnika ne razumem|rutino/, s);
    assert.deepEqual([await o.rutine(), await o.nalog()], [[], 0]);
    assert.ok(o.klicev() >= 3);
  }));
  it("»zaženi enkrat: ...« je izhod iz vprasanja: ena naloga, rutine ni", () => vOkolju(async (o) => {
    await o.povej("zaženi enkrat: vsak teden preglej mapo ~/Prejeto");
    assert.deepEqual([await o.rutine(), await o.nalog()], [[], 1]);
  }));
  it("enkratna naloga iz stavka, ki omenja ponavljanje, to pove; navadna in »zaženi enkrat« ne", () => vOkolju(async (o) => {
    assert.match(await o.povej("zaženi nalogo: naredi tedensko poročilo iz mape ~/Prejeto"), ENKRAT_POVE);
    const listina = await o.povej("kaj praviš na tedensko poročilo"); // cilj napise model, ponavljanje je v lastnikovih besedah
    assert.match(listina, /^[^]*Pripravila sem projekt[^]*Ali pa kar tu odgovorite »da«/);
    assert.match(listina, ENKRAT_POVE);
    // ura brez ponavljanja in ostanek tipkarske napake prav tako nista tiha
    for (const [s, pove] of [["zaženi nalogo: ob 7h preglej mapo ~/Dokumenti", true], ["zaženi nalogo: preglej mapo ~/Dokumenti dnenvo", true], ["zaženi enkrat: vsak teden preglej mapo ~/Dokumenti", false], ["zaženi nalogo: naredi mapo za vsak račun v ~/Dokumenti", false]] as const) {
      for (const n of await orkestrator(o.dir).seznam()) await orkestrator(o.dir).ustavi(n.id).catch(() => undefined); // prejsnja naloga v isti mapi bi to upraviceno zavrnila
      const odgovor = await o.povej(s);
      assert.equal(ENKRAT_POVE.test(odgovor), pove, `${s}: ${odgovor}`);
    }
    assert.deepEqual([await o.rutine(), await o.nalog()], [[], 5]);
  }, { model: "Lotim se. [[orkestrator: naredi porocilo o posti]]" }));
  it("manjka naloga (»ponovi to vsak dan ob 7«): Lina vprasa, KAJ naj ponavlja, in ne toži nad urnikom", () => vOkolju(async (o) => {
    for (const s of ["ponovi to vsak dan ob 7", "vsak dan ob 8. in 20. uri", "isto naredi vsak dan", "vsak dan ob 7h"]) assert.equal(await o.povej(s), VPRASANJE_NALOGE.sl, s);
    assert.match(VPRASANJE_NALOGE.sl, /^Kaj naj ponavljam\?/);
    assert.deepEqual([await o.rutine(), await o.nalog(), o.klicev()], [[], 0, 0]);
  }));
  it("urnik je jasen, ukaz pa ne: Lina ne trdi, da urnika ne razume, in ponudi obliko, ki vedno velja", () => vOkolju(async (o) => {
    const s = "vsak dan ob 7 izdaj novo verzijo Line";
    const odgovor = await o.povej(s);
    assert.match(odgovor, /vsak dan ob 07:00[\s\S]*ustvari rutino: …[\s\S]*zaženi enkrat: …/);
    assert.doesNotMatch(odgovor, /urnika ne razumem/);
    assert.deepEqual([await o.rutine(), await o.nalog()], [[], 0]);
    await o.povej(`ustvari rutino: ${s}`);
    assert.deepEqual(await o.rutine(), ["vsak dan ob 07:00"]);
  }));
  it("vsako vprasanje ponudi en sam zagon", () => {
    for (const s of ["vsak dan ob 7h", "vsak teden preveri pošto", "vsak dan ob 7 izdaj novo verzijo Line"]) assert.match(vprasanjeRutine(s).sl + vprasanjeRutine(s).en, /zaženi enkrat: …[\s\S]*run once: …/, s);
  });
  it("»zdaj« ob ponavljanju: rutina se shrani, Lina pove, da je zdaj ni zagnala", () => vOkolju(async (o) => {
    for (const s of ["preveri pošto zdaj in nato vsak dan ob 7", "takoj in potem vsako uro preveri strežnik"]) assert.match(await o.povej(s), /Shranila sem rutino[\s\S]*Zdaj je nisem zagnala; za takojšen zagon napiši: »zaženi enkrat: …«/, s);
    for (const s of ["od zdaj naprej vsak dan ob 8 preveri pošto", "vsak dan ob 9 preveri pošto"]) assert.doesNotMatch(await o.povej(s), /Zdaj je nisem zagnala/, s);
    assert.equal(await o.nalog(), 0);
  }));
  it("»preglej ... in razvrsti« ni samo pregled; izrecno »samo povej« ali »brez spreminjanja« pa vedno", () => vOkolju(async (o) => {
    const samoPovej = async (s: string) => (await rutinaIzBesed(o.dir, s))?.rutina?.samoPovej;
    for (const s of ["vsak dan ob 7 preglej mapo ~/Prejeto in jo razvrsti", "vsako soboto ob 9h preglej mapo ~/Prejeto in izbriši podvojene", "vsak petek ob 16h povzemi pošto in povzetek pošlji Ani", "vsak dan ob 7 preglej mapo in jo pospravi", "vsak dan ob 7 preglej mapo in podvojene datoteke naj se izbrišejo", "vsak dan ob 7 preglej mapo in jo sprazni", "vsak dan ob 7 preglej mapo, dvojnike v smeti", "vsak dan ob 7 preglej mapo in znebi se dvojnikov", "vsak dan ob 7 preglej mapo in pusti samo nove", "vsak dan ob 7 pregled mape in brisanje dvojnikov", "vsak dan ob 7 preglej mapo in jo zlikaj"]) assert.equal(await samoPovej(s), false, s);
    for (const s of ["vsak dan ob 7 preglej mapo ~/Prejeto", "vsak dan ob 7 preglej mapo in povej, kaj je novega", "vsak dan ob 7 povzemi pošto", "vsak dan ob 7 preglej mapo in jo razvrsti, brez spreminjanja datotek", "vsak dan ob 7 preglej mapo, samo povej, kaj bi izbrisala"]) assert.equal(await samoPovej(s), true, s);
  }));
  it("rutina, ki spreminja datoteke, pred prvo spremembo caka lastnikovo potrditev", () => vOkolju(async (o) => {
    await o.povej("vsak dan ob 7h preglej mapo ~/Prejeto in jo razvrsti");
    await preveriInPozeniRutine(o.dir, Date.now() + 25 * 3_600_000);
    const faza = async () => (await orkestrator(o.dir).seznam())[0]?.faza;
    for (let i = 0; i < 200 && (await faza()) !== "caka-potrditev"; i++) await new Promise((r) => setTimeout(r, 25));
    assert.equal(await faza(), "caka-potrditev");
    await assert.rejects(access(path.join(o.dom, "Prejeto", "a.txt")));
  }, { klic: (dom) => ["zapisi_datoteko", { pot: path.join(dom, "Prejeto", "a.txt"), vsebina: "x" }] }));
  // tretji pregled, tocka 7: prej je preizkus prestal tudi z enojnaPotrditev: false (naloga bi vprasanja odlagala in delala naprej)
  it("rutina, ki spreminja datoteke, se ob zagonu ustavi na enem vprašanju; po »da« naredi natanko potrjeni korak", () => vOkolju(async (o) => {
    assert.match(await o.povej("vsak dan ob 7h preglej mapo ~/Prejeto in stare datoteke odloži v arhiv"), /Shranila sem rutino/);
    await preveriInPozeniRutine(o.dir, Date.now() + 25 * 3_600_000);
    const stanje = async () => (await stanjeOrkestratorja(o.token, o.dir)).naloge[0];
    const pocakaj = async (je: (s: NonNullable<Awaited<ReturnType<typeof stanje>>>) => boolean) => { for (let i = 0; i < 400; i++) { const s = await stanje(); if (s && je(s)) return s; await new Promise((r) => setTimeout(r, 25)); } return assert.fail("stanja ni bilo"); };
    const mapa = () => readdir(path.join(o.dom, "Prejeto"));
    const caka = await pocakaj((s) => !!s.potrditev || s.odlozene.length > 0);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual([caka.faza, caka.odlozene.length, await mapa(), o.klicev()], ["caka-potrditev", 0, [], 1], "brez »da« ni ne zapisa ne nadaljnjega dela");
    const { vprasanjeId, zgostitev } = caka.potrditev!;
    await ukazOrkestratorja(o.token, { vrsta: "potrdi", id: caka.id, vprasanjeId, zgostitev }, o.dir, true);
    await pocakaj((s) => !!s.potrditev && s.potrditev.vprasanjeId !== vprasanjeId);
    assert.deepEqual([await mapa(), await readFile(path.join(o.dom, "Prejeto", "a.txt"), "utf8")], [["a.txt"], "prva"], "naslednji zapis po izidu orodja vpraša znova");
  }, { klici: (dom) => [["zapisi_datoteko", { pot: path.join(dom, "Prejeto", "a.txt"), vsebina: "prva" }], ["zapisi_datoteko", { pot: path.join(dom, "Prejeto", "b.txt"), vsebina: "druga" }]] }));
  it("»Popravek: ...« gre v ucenje in pogovor, ne v rutine", () => vOkolju(async (o) => {
    assert.doesNotMatch(await o.povej("Popravek: ob jutrih najprej pokaži nujne opravke."), /urnika ne razumem/);
    assert.deepEqual([await o.rutine(), o.klicev() > 0], [[], true]);
  }));
  it("polno: Lina pove mejo in nicesar ne shrani", () => vOkolju(async (o) => {
    for (let i = 0; i < 30; i++) await ukazRutin(o.token, { vrsta: "nova", navodilo: `preveri mapo ${i}` }, o.dir);
    assert.match(await o.povej("vsak dan ob 7h preveri pošto"), /Rutine nisem mogla shraniti: shranjenih je že 30/);
    assert.equal((await o.rutine()).length, 30);
  }));
});

describe("okno Racunalnik", () => {
  it("ob nejasnem urniku je en sam zagon vedno na voljo, shranjevanje rutine pa ne", () => {
    const vir = readFileSync(new URL("../../components/lina2/racunalnik.tsx", import.meta.url), "utf8");
    assert.match(vir, /\{razclenjenUrnik \|\| nejasno \? \(\s*<button type="button" disabled=\{skatlaZaposlena \|\| !skatlaCilj\.trim\(\)\}[^>]*\s+onClick=\{\(\) => void zazeniSkatlo\(false\)\}/);
    assert.match(vir, /<button type="submit" disabled=\{skatlaZaposlena \|\| nejasno \|\| !skatlaCilj\.trim\(\)\}/);
  });
});

describe("trditve modela o rutinah", () => {
  it("»rutino sem ustvarila« brez rutine odpade, dejansko stanje pove koda", () => vOkolju(async (o) => {
    const odgovor = await o.povej("povzemi, kaj sva danes naredila");
    assert.doesNotMatch(odgovor, /Rutino sem ustvarila|bom preverila/);
    assert.match(odgovor, /Povzetek: nič posebnega\.[\s\S]*NISEM ustvarila ali spremenila nobene rutine\. Vklopljenih rutin ni\./);
  }, { model: "Rutino sem ustvarila. Vsaki dve uri bom preverila pošto. Povzetek: nič posebnega." }));
  it("vrstilna pika ni konec povedi: od trditve ne ostane ostanek", () => vOkolju(async (o) => {
    const odgovor = await o.povej("povzemi, kaj sva danes naredila");
    assert.doesNotMatch(odgovor, /Ob 7|rutino zagnala/);
    assert.match(odgovor, /Povzetek: nič posebnega\.[\s\S]*NISEM ustvarila/);
  }, { model: "Ob 7. uri bom rutino zagnala prvič. Povzetek: nič posebnega." }));
  it("resnicna rutina: trditev o stanju ostane, opomba jo imenuje", () => vOkolju(async (o) => {
    await o.povej("vsak dan ob 7h preveri pošto");
    const odgovor = await o.povej("kaj pa rutina?");
    assert.match(odgovor, /Rutina je nastavljena\.[\s\S]*Vklopljene rutine: »vsak dan ob 7h preveri pošto« \(vsak dan ob 07:00\)/);
  }, { model: "Rutina je nastavljena." }));
  it("oznaka modela s ponavljanjem ne zazene enkratne naloge", () => vOkolju(async (o) => {
    assert.match(await o.povej("kaj praviš na avtomatizacijo"), /Enkratne naloge nisem zagnala, ker gre za ponavljanje/);
    assert.deepEqual([await o.nalog(), await o.rutine()], [0, []]);
  }, { model: "Lotim se. [[orkestrator: vsak dan ob 7 počisti mapo Prejeto]]" }));
  for (const model of ["Lotim se. [[orkestrator: preglej mapo ~/Prejeto]]", "Zdaj zaganjam nalogo."])
    it(`ponavljanje je v lastnikovih besedah, model ga izpusti (${model}): enkratne naloge ni`, () => vOkolju(async (o) => {
      assert.match(await o.povej("vsak mesec"), /Enkratne naloge nisem zagnala/); // samo to: model odda enkratno nalogo
      assert.equal(await o.povej("vsak teden preglej mapo ~/Prejeto"), VPRASANJE_URNIKA.sl);
      assert.match(await o.povej("ja, ob 7h"), /Enkratne naloge nisem zagnala/); // odgovor na vprasanje o urniku
      assert.deepEqual([await o.nalog(), await o.rutine()], [0, []]);
    }, { model }));
  it("ko je vprasanje o urniku mimo, naloga modela spet stece", () => {
    let model = "Prosim.";
    return vOkolju(async (o) => {
      await o.povej("vsak teden preglej mapo ~/Prejeto");
      await o.povej("hvala, nič");
      model = "Lotim se. [[orkestrator: preglej mapo ~/Prejeto]]";
      assert.doesNotMatch(await o.povej("kaj praviš na avtomatizacijo"), /Enkratne naloge nisem zagnala/);
    }, { model: () => model });
  });
  it("»Popravek: vsak dan ...« ni rutina in tudi ne enkratna naloga", () => vOkolju(async (o) => {
    await o.povej("Popravek: vsak dan ob 7 preglej mapo ~/Prejeto");
    assert.deepEqual([await o.nalog(), await o.rutine()], [0, []]);
  }));
  it("vklopljena rutina: izmisljen izklop, izbris ali premik odpade, opomba pove dejansko stanje", async () => {
    for (const model of ["Rutina je ustavljena.", "Izklopila sem rutino.", "Prestavila sem rutino na 8.00.", "Rutina je prestavljena na 8. uro.", "The routine is paused.", "Rutina je izbrisana."]) await vOkolju(async (o) => {
      await o.povej("vsak dan ob 7h preveri pošto");
      const odgovor = await o.povej("kaj je z rutino");
      assert.ok(!odgovor.includes(model.slice(0, -1)), odgovor);
      assert.match(odgovor, /Vklopljene rutine: »vsak dan ob 7h preveri pošto«/);
    }, { model });
  });
  it("osnutek za drugega (»vsak dan ob 7 te bom poklical«) ostane cel", () => vOkolju(async (o) => {
    assert.match(await o.povej("napiši sporočilo Ani, da jo bom vsak dan poklical"), /Vsak dan ob 7 te bom poklical/);
  }, { model: "Draga Ana! Vsak dan ob 7 te bom poklical. Lep pozdrav" }));
  for (const s of ["Rutino sem ustvarila.", "Rutina je nastavljena: vsaki dve uri preverim pošto.", "Program je samodejno ustvaril rutino, ki vsaki dve uri preveri pošto.", "Uredila bom, vsak dan ob 7 dobiš vreme.", "Od zdaj naprej ti bom vsak petek ob 16h poslala poročilo.", "Ponavljajočo nalogo sem dodala.", "I've set up the routine for you.", "Every day at 7 I'll send you the weather.",
    "V redu, obvestila te bom o vsaki spremembi cene.", "Javila ti bom vsako novo prijavo.", "I will notify you about every price change.", "Vsakič, ko se cena spremeni, ti bom poslala sporočilo.",
    // preverjevalec drugega kroga (pr-12-v/trd.mts) in sorodne oblike
    "Ponavljajoča se naloga je dodana", "Naloga je načrtovana za vsak dan ob 7", "Razporedila sem nalogo za vsak dan", "Urnik sem nastavila na vsako uro", "Opravljeno, naloga je zdaj samodejna", "Tvoja rutina deluje", "Alarm je nastavljen za 7:00 vsak dan", "Scheduled: every day at 7", "Rutina je izbrisana", "Rutina je ustavljena", "Prestavila sem rutino na 8", "Izklopila sem rutino za vreme", "Rutina je izklopljena", "The routine is paused",
    "Vsak dan ob 7. uri bom preverila pošto.", "Uredila sem, vsak dan ob 8. in 20. uri bom preverila pošto.", "Pošto bom preverila vsak dan ob 7. uri.", "Urejeno, vsak dan ob 7.00 preverjam pošto.", "Nastavljeno: vsak dan ob 7.00 preverjanje pošte.", "Nastavila sem dnevno preverjanje pošte ob 7.00.", "Rutina teče.", "Rutina je v teku.", "Rutina se bo izvedla vsak dan ob 7.00.", "Rutina bo tekla vsak dan ob 7.00.", "Rutina dodana.", "Rutina ustvarjena.", "Ustvarjena je rutina.", "Shranjeno: rutina za vsak dan.", "Dodano v rutine.", "V redu, vsak dan ob 7.00 bo prišel povzetek.", "Vsako jutro dobiš povzetek pošte.", "Poročilo bo prihajalo vsak dan ob 7.00.",
    "I've scheduled the mail check for every day at 7.", "Your daily check is set for 7 am.", "The daily mail check is now active.", "I will check your email every day at 7:00 a.m. and send you a summary.", "Routine created.", "The routine has been deleted.", "I paused the routine.", "I've moved the routine to 8:00.", "Your schedule is set: every day at 7.", "Rutino sem prestavila na 8.00.", "Rutino sem izklopila.", "Rutina je odstranjena.", "Odstranila sem rutino."])
    it(`trditev: ${s}`, () => assert.ok(trdiRutino(s)));
  for (const s of ["Rutina ni ustvarjena.", "Rutine nisem ustvarila.", "Rutino lahko ustvariš sam: napiši »vsak dan ob 7.30 …«.", "Ko napišeš uro, bo rutina shranjena.", "Ali naj ustvarim rutino?", "Vsak dan pij dovolj vode.", "The routine is not saved yet.", "Preverila sem pošto.", "Kopija se naredi vsak dan ob 2.00.", "Ob vsakem zagonu se naložijo nastavitve.", "Če želiš, te bom obvestila o vsaki spremembi cene.",
    "Rutine ni.", "Rutino lahko izbrišeš v zavihku Računalnik.", "Rutina je opravilo, ki se ponavlja.", "Vsak dan ob 7. uri vstanem.", "Po shemi vzemi tableto vsak dan ob 8. uri.", "Trgovina je odprta vsak dan.", "Preverim lahko, če napišeš urnik.", "Če želiš, bom vsak dan preverila pošto.", "Alarm je nastavljen v telefonu.", "Vsak dan ti bom poslala vreme, če želiš.", "Poročilo je oddano vsak mesec do petega.", "Skladišče je urejeno vsak petek.", "Knjiga ima 300 strani, na dan jih prebereš 10.", "Banka te obvesti vsak mesec.", "Every day at 7 the shop is open.", "You can create a routine under Computer → Routines."])
    it(`ni trditev: ${s}`, () => assert.equal(trdiRutino(s), null));
});

describe("naloga s telefona: ista pot kot pogovor", () => {
  const poslji = async (o: Okolje, id: string, besedilo: string): Promise<Dogodek[]> => {
    const dogodki: Dogodek[] = [];
    await new IzvajalecOrkestrator({ root: o.dir, programi: async () => [] }).zacni({ id, posiljatelj: "telefon-1", besedilo } as Parameters<IzvajalecOrkestrator["zacni"]>[0], (d) => void dogodki.push(d));
    return dogodki;
  };
  it("rutina se shrani in telefon dobi izid; ponovno poslano sporocilo ne naredi druge", () => vOkolju(async (o) => {
    const [d] = await poslji(o, "n-1", "vsak dan ob 7h preglej mapo Prejeto");
    assert.ok(d?.vrsta === "izid" && d.ok && /Shranila sem rutino/.test(d.besedilo));
    await poslji(o, "n-2", "vsak dan ob 7h preglej mapo Prejeto");
    assert.deepEqual([await o.rutine(), await o.nalog()], [["vsak dan ob 07:00"], 0]);
  }));
  it("nejasen urnik in ponavljanje brez naloge: vprasanje, naloge ni", () => vOkolju(async (o) => {
    for (const [i, [s, vprasanje]] of ([["vsak teden preglej mapo Prejeto", VPRASANJE_URNIKA.sl], ["vsak mesec", VPRASANJE_NALOGE.sl]] as const).entries()) {
      const d = await poslji(o, `n-${i}`, s);
      assert.deepEqual(d.map((x) => x.vrsta === "izid" && x.besedilo), [vprasanje], s);
    }
    assert.deepEqual([await o.rutine(), await o.nalog()], [[], 0]);
  }));
  it("vsako ponavljanje brez znanega urnika je vprasanje, nikoli »prevzela sem nalogo« (stavki preverjevalca)", () => vOkolju(async (o) => {
    const urnik = ["from now on every day at 7 check the folder ~/Prejeto", "nastavi preverjanje pošte za vsak dan ob 7", "nastavi poročilo iz mape ~/Prejeto za vsak ponedeljek ob 8h", "set up a mail check for every day at 7", "sleherni dan ob 7 preveri pošto", "vsako urico preveri strežnik", "do it every day at 7: check the folder ~/Prejeto"];
    const vprasanje = ["vsak dan ob 8. in 20. uri preveri pošto", "zjutraj in zvečer preglej mapo ~/Prejeto", "ob 7 preglej mapo ~/Prejeto in zvečer še enkrat", "ob prijavi preglej mapo ~/Prejeto", "jutranje poročilo ob 7 iz mape ~/Prejeto", "od zdaj naprej ob 7 preveri pošto", "odslej ob 7h preglej mapo ~/Prejeto", "znova in znova preveri strežnik", "whenever a file arrives sort the folder ~/Prejeto", "check the folder ~/Prejeto on login", "do it every day at 7", "Popravek: vsak teden preglej mapo ~/Prejeto", "nauči se preveriti pošto vsak dan zjutraj"];
    for (const [i, s] of [...urnik, ...vprasanje].entries()) {
      const prej = (await o.rutine()).length;
      const d = await poslji(o, `v-${i}`, s);
      assert.ok(d.length === 1 && d[0]!.vrsta === "izid" && d[0]!.ok, s);
      assert.equal((await o.rutine()).length - prej, i < urnik.length ? 1 : 0, `${s}: ${d[0]!.vrsta === "izid" ? d[0]!.besedilo : ""}`);
      assert.equal(await o.nalog(), 0, s);
    }
  }));
  it("nov projekt z dvema mapama: telefon dobi vprasanje po mapi, naloge ni", () => vOkolju(async (o) => {
    const d = await poslji(o, "n-1", "naredi program v Prejeto in Dokumenti");
    assert.deepEqual(d.map((x) => x.vrsta === "izid" && x.ok && /^Nisem še začela: v katero mapo/.test(x.besedilo)), [true]);
    assert.equal(await o.nalog(), 0);
  }));
  it("navadna naloga tece kot doslej; ce stavek omenja ponavljanje, telefon izve, da je enkratna", () => vOkolju(async (o) => {
    assert.ok((await poslji(o, "n-1", "preglej mapo ~/Prejeto")).every((d) => d.vrsta !== "stanje" || !ENKRAT_POVE.test(d.besedilo)));
    assert.deepEqual([await o.rutine(), await o.nalog()], [[], 1]);
    assert.ok((await poslji(o, "n-2", "naredi tedensko poročilo iz mape ~/Dokumenti")).some((d) => d.vrsta === "stanje" && ENKRAT_POVE.test(d.besedilo)));
    for (const n of await orkestrator(o.dir).seznam()) await orkestrator(o.dir).ustavi(n.id).catch(() => undefined);
    assert.ok((await poslji(o, "n-3", "ob 7h preglej mapo ~/Prejeto")).some((d) => d.vrsta === "stanje" && ENKRAT_POVE.test(d.besedilo)), "ura brez ponavljanja");
    assert.deepEqual([await o.rutine(), await o.nalog()], [[], 3]);
  }));
  it("programerska naloga z uro ali »N minut« tudi pove, da je enkratna (pogovor in telefon klicita isto funkcijo)", () => vOkolju(async (o) => {
    let ura = Date.now(); // ime privzete mape je cas do sekunde
    const zacni = (cilj: string, en = false) => zacniProgramerskoNalogo(o.dir, cilj, { mapa: null }, { model: async () => ({ ok: false, sporocilo: "ni modela" }), dom: o.dom, en, ura: () => (ura += 60_000) }, async () => undefined);
    for (const [cilj, en, pove] of [["ob 7h napiši skripto, ki prešteje datoteke", false, true], ["write a script that checks the disk, wait 20 minutes", true, true], ["napiši skripto, ki prešteje datoteke", false, false], ["zaženi enkrat: ob 7h napiši skripto", false, false]] as const) {
      const odgovor = await zacni(cilj, en);
      await pocakajProgramerskoNalogo(o.dir);
      assert.equal(/Nalogo izvedem enkrat\.|I will do this once\./.test(odgovor), pove, `${cilj}: ${odgovor}`);
    }
  }));

  // model ne odgovori, zato prva naloga ves cas tece
  const visi = (delo: (o: Okolje) => Promise<void>) => async () => {
    let sprosti = (_: string) => {};
    const odgovor = new Promise<string>((r) => { sprosti = r; });
    await vOkolju(async (o) => { try { await delo(o); } finally { sprosti("V redu."); } }, { model: () => odgovor });
  };
  const ZASEDENO = /^V isti mapi že teče druga naloga \(»[^«]+«\)\. Počakaj, da se konča, ali jo ustavi\.$/;
  const izidi = (d: Dogodek[]) => d.map((x) => x.vrsta === "izid" && !x.ok && ZASEDENO.test(x.besedilo));
  it("druga naloga v isti mapi se ne začne: telefon dobi razlog, projekt ne ostane odprt", visi(async (o) => {
    await poslji(o, "g-1", "popravi napako v ~/Prejeto/a.py");
    assert.equal(await o.nalog(), 1);
    assert.deepEqual(izidi(await poslji(o, "g-2", "popravi napako v ~/Prejeto/c.py")), [true]);
    assert.equal(await o.nalog(), 1);
    assert.deepEqual((await seznamProjektov(o.dir, [])).map((p) => p.faza).sort(), ["izvajam", "ni-narejeno"]);
    assert.match(await o.povej("zaženi nalogo: popravi napako v ~/Prejeto/c.py"), /V isti mapi že teče druga naloga/);
    await poslji(o, "g-3", "popravi napako v ~/Dokumenti/a.py");
    assert.equal(await o.nalog(), 2, "druga mapa je prosta");
  }));
  it("ustavljena naloga mape ne zaseda, rutina brez povedane mape pa teče tudi ob drugi nalogi", visi(async (o) => {
    await poslji(o, "u-1", "popravi napako v ~/Prejeto/a.py");
    const prva = (await orkestrator(o.dir).seznam())[0]!;
    await orkestrator(o.dir).ustavi(prva.id);
    await zapisiProjekt(o.dir, { ...(await preberiProjekt(o.dir, prva.projekt!))!, faza: "izvajam" }); // zastarel zapis: velja stanje naloge
    await poslji(o, "u-2", "popravi napako v ~/Prejeto/c.py");
    assert.equal(await o.nalog(), 2);
    assert.match(await o.povej("vsak dan ob 7h preimenuj datoteke po datumu"), /07:00/);
    await preveriInPozeniRutine(o.dir, Date.now() + 25 * 3_600_000);
    for (let i = 0; i < 100 && (await o.nalog()) < 3; i++) await new Promise((r) => setTimeout(r, 25));
    assert.equal(await o.nalog(), 3);
  }));
  it("sočasna zagona v isto mapo (telefon in pogovor): začne se ena naloga", visi(async (o) => {
    await Promise.all([poslji(o, "s-1", "popravi napako v ~/Prejeto/a.py"), poslji(o, "s-2", "popravi napako v ~/Prejeto/b.py"), o.povej("zaženi nalogo: popravi napako v ~/Prejeto/c.py")]);
    assert.equal(await o.nalog(), 1);
  }));
  it("rutina, ki spreminja mapo, in naloga v njej ne tečeta hkrati; rutina to pove", visi(async (o) => {
    await o.povej("vsak dan ob 7h uredi datoteke v mapi ~/Prejeto");
    const pozeni = async () => { await preveriInPozeniRutine(o.dir, Date.now() + 25 * 3_600_000); await new Promise((r) => setTimeout(r, 400)); };
    await poslji(o, "r-1", "popravi napako v ~/Prejeto/a.py");
    await pozeni();
    assert.equal(await o.nalog(), 1);
    assert.match((await preberiRutine(o.dir)).rutine[0]!.zadnjiTek?.povzetek ?? "", ZASEDENO);
    assert.match((await asistentZgodovina(o.token, o.dir)).at(-1)!.besedilo, /^Rutina ni uspela .*V isti mapi že teče druga naloga/);
  }));
  it("med tekom rutine v mapi se naloga v njej ne začne", visi(async (o) => {
    await o.povej("vsak dan ob 7h uredi datoteke v mapi ~/Prejeto");
    await preveriInPozeniRutine(o.dir, Date.now() + 25 * 3_600_000);
    for (let i = 0; i < 100 && !(await o.nalog()); i++) await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(izidi(await poslji(o, "r-2", "popravi napako v ~/Prejeto/a.py")), [true]);
    assert.equal(await o.nalog(), 1);
  }));
  // program s preizkusi dela mimo orkestratorja (programerska-naloga.server.ts), a v isti lastnikovi mapi
  const PROGRAM = "napiši program za porabo v mapi Prejeto in preizkuse zanj";
  const programersko = (delo: (o: Okolje) => Promise<void>) => visi(async (o) => {
    nastaviProgramerskoNalogoZaPreizkus({ zazeni: async () => ({ koda: 0, izpis: "" }), preveriPeskovnik: async () => null, najvecObratov: 1 });
    try { await delo(o); } finally { nastaviProgramerskoNalogoZaPreizkus(null); }
  });
  it("programerska naloga v imenovani mapi: naloga, ki to mapo ureja, počaka; druga mapa je prosta", programersko(async (o) => {
    assert.ok((await o.povej(PROGRAM)).includes(`v omejeni mapi ${path.join(o.dom, "Prejeto", "napisi-program-za-porabo")}`));
    assert.deepEqual(izidi(await poslji(o, "p-1", "uredi datoteke v ~/Prejeto")), [true]);
    assert.equal(await o.nalog(), 0);
    await poslji(o, "p-2", "popravi napako v skripti");
    assert.equal(await o.nalog(), 1, "programerska naloga piše samo v svojo mapo");
  }));
  it("obratni vrstni red: v mapi, ki jo naloga ureja, programerska naloga ne nastane", programersko(async (o) => {
    await poslji(o, "p-3", "uredi datoteke v ~/Prejeto");
    assert.match(await o.povej(PROGRAM), ZASEDENO);
    assert.deepEqual(await readdir(path.join(o.dom, "Prejeto")), []);
    assert.match(await o.povej("napiši program za porabo in preizkuse zanj"), /v omejeni mapi .*Lina-naloge/, "zavrnitev ne pusti zasedene poti");
  }));
  it("»zazeni« iz predpone ni zagon preizkusov: program v imenovani mapi dela orkestrator", visi(async (o) => {
    await o.povej("zazeni nalogo: naredi program za porabo v mapi Prejeto");
    assert.equal(await o.nalog(), 1);
    assert.match((await readdir(path.join(o.dom, "Prejeto"))).join(), /^naredi-program-za-porabo/);
  }));
  it("stavek z besedo Claude: rutino shrani Linin izvajalec, ne seja Claude Code", async () => {
    const klici: string[] = [];
    const izvajalec = (ime: string) => ({ razpolozljiv: async () => true, zacni: async () => void klici.push(ime) });
    const lina = new IzvajalecLina({ orkestrator: izvajalec("lina") as unknown as IzvajalecOrkestrator, claude: izvajalec("claude") as unknown as IzvajalecClaudeCode });
    for (const [i, besedilo] of ["vsak dan ob 7h naj Claude Code preveri repozitorij", "naj Claude Code preveri repozitorij"].entries()) await lina.zacni({ id: `n-${i}`, posiljatelj: "telefon-1", besedilo } as Parameters<IzvajalecLina["zacni"]>[0], () => undefined);
    assert.deepEqual(klici, ["lina", "claude"]);
  });
  it("bliznjice, ki jih telefon klice pred izvajalcem, prosnje za ponavljanje ne vzamejo", () => {
    assert.ok(zaznajOdpiranjePrograma("odpri program Firefox") && zaznajDatotecnoNalogo("ustvari datoteko porocilo.md z vsebino test") !== undefined);
    for (const s of ["odpri program Firefox vsak dan", "odpri kalkulator vsako jutro", "open Firefox every day"]) assert.equal(zaznajOdpiranjePrograma(s), null, s);
    assert.ok(zaznajProgramerskoNalogo("napiši funkcijo sestej v TypeScriptu in preizkuse zanjo"));
    assert.equal(zaznajProgramerskoNalogo("vsak dan ob 7h napiši funkcijo sestej v TypeScriptu in preizkuse zanjo"), null);
    assert.equal(zaznajDatotecnoNalogo("vsak dan ob 7h ustvari datoteko ~/Lina-naloge/porocilo.md"), null);
    assert.deepEqual(["poženi CI in namesti deb", "vsak petek ob 18h poženi CI in namesti deb"].map(jeZahtevaCevovodaIzdaje), [true, false]);
    for (const [s, vrsta] of [["preklopi na Firefox", "preklopi_okno"], ["preklopi na okno Firefox", "preklopi_okno"], ["klikni gumb Shrani", "klikni_ime"], ["pokaži na gumb Shrani", "pokazi"], ["zaženi postopek iskanje z Vozovnice", "postopek"], ["izbriši postopek iskanje", "postopek"]]) {
      assert.equal(razberiLokalniUkaz(s!)?.vrsta, vrsta, s);
      for (const p of ["vsak dan ob 7h", "vsako uro", "vsak večer"]) assert.equal(razberiLokalniUkaz(`${s} ${p}`), null, `${s} ${p}`);
    }
    assert.equal(razberiLokalniUkaz("run workflow search with Tickets every day at 7"), null);
    // dobesedno besedilo ostane dobesedno
    for (const [s, vrsta] of [["vpiši: vsak dan ob 7h telovadba", "vpisi"], ["oznaka: vsak dan ob 7h", "oznaka"], ["shrani postopek jutro: odpri prenose; vpiši: vsak dan ob 7h", "postopek"]]) assert.equal(razberiLokalniUkaz(s!)?.vrsta, vrsta, s);
  });
});

describe("ukaz »nova« brez urnika in tok n8n", () => {
  it("nova: cas iz navodila, brez casa 9.00; nejasen urnik ali ura brez ponavljanja je napaka, nikoli tiho 9.00", () => vOkolju(async (o) => {
    for (const s of ["preveri pošto vsak dan ob 6.30", "preveri pošto"]) await ukazRutin(o.token, { vrsta: "nova", navodilo: s }, o.dir);
    assert.deepEqual(await o.rutine(), ["vsak dan ob 09:00", "vsak dan ob 06:30"]);
    for (const s of ["vsak teden preveri pošto", "preveri pošto ob 15h", "preveri pošto zvečer"]) await assert.rejects(ukazRutin(o.token, { vrsta: "nova", navodilo: s }, o.dir), /oblika/, s);
    assert.equal((await o.rutine()).length, 2);
  }));
  const tok = (opis: string) => {
    const { definicija, povzetek } = sestaviTokIzOpisa(opis);
    const pravila = definicija.nodes.map((n) => (n.parameters.rule as { interval: Record<string, unknown>[] } | undefined)?.interval[0]);
    return { pravilo: pravila.find((x) => x) ?? null, povzetek };
  };
  it("n8n: znesek in ura v vsebini nista urnik", () => {
    for (const s of ["ob prejemu pošte preveri račun za 12.50 EUR in pošlji sporočilo", "preveri, ali je sestanek ob 10h, in pošlji sporočilo"]) assert.equal(tok(s).pravilo, null, s);
  });
  it("n8n: delovniki so pet dni, dan v tednu eden, ura prava", () => {
    const d = tok("vsak delovnik ob 8.30 pošlji poročilo po pošti").pravilo;
    assert.deepEqual([d?.triggerAtDay, d?.triggerAtHour, d?.triggerAtMinute], [[1, 2, 3, 4, 5], 8, 30]);
    assert.deepEqual(tok("vsako sredo ob 7h pošlji poročilo").pravilo?.triggerAtDay, [3]);
  });
  it("n8n: nejasen urnik je rocni zagon, kar pove povzetek pred potrditvijo", () => {
    const { pravilo, povzetek } = tok("vsak dan ob 7h in 19h pošlji poročilo po pošti");
    assert.equal(pravilo, null);
    assert.match(povzetek, /ročni zagon, ker urnika v opisu ne razumem zanesljivo/);
  });
});
