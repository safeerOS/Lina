/**
 * Najdbe pregleda 0.2.64 v pogovoru, po celi poti asistentPogovor z lažnim omrežjem: stranska vprašanja o lastnikovem sporočilu gredo modelu pogovora in ne zadržujejo
 * odgovora, navadna sporočila niso rutina ali naloga, »Ustavi« ohrani lastnikovo sporočilo.
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { asistentPogovor, asistentZgodovina, BESEDILO_USTAVLJENO, ustaviPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { ukazClaudeNalog } from "./claude-naloge.server.ts";
import { izberiModelPogovora, shraniKljucAsistentke, shraniLastniStreznik } from "./keys.server.ts";
import { razberiVprasanjeOKlicih } from "./klici-odgovor.ts";
import { VPRASANJE_URNIKA } from "./openbot/routine-planner.ts";
import { nastaviMozganeProgramiranja, orkestrator } from "./orkestrator.server.ts";
import { pripraviPonovitev } from "./pogovor-ponovi.server.ts";
import { pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { odpriProjekt, preberiProjekt, zapisiProjekt } from "./projekt.server.ts";
import { preberiRutine, rutinaIzBesed } from "./rutine.server.ts";

const ODGOVOR = "NAVADEN ODGOVOR";
const MODEL = "anthropic/claude-sonnet-4.5";
type Zahteva = { oblak: boolean; kaj: string; telo: string };
/** Kaj vrne lažni model: argumenti orodja, navadno besedilo, stanje HTTP ali »visi« (sprejme zahtevo in ne odgovori). */
type Izid = Record<string, unknown> | string | number;
type Lina = { dir: string; dom: string; token: string; zahteve: Zahteva[]; povej: (stavek: string) => Promise<string>; nalog: () => Promise<number> };

async function vOkolju(delo: (l: Lina) => Promise<void>, { pogovor = "custom", model = MODEL, programiranje, izid = () => ODGOVOR }: { pogovor?: "custom" | "openrouter"; model?: string; programiranje?: "openrouter" | "custom"; izid?: (z: Zahteva) => Izid | Promise<Izid> } = {}): Promise<void> {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-najdbe-"))), [dir, dom] = [path.join(koren, "d"), path.join(koren, "h")];
  for (const m of ["Dokumenti/Računi", "Glasba", "Namizje", "Slike"]) await mkdir(path.join(dom, m), { recursive: true });
  await mkdir(dir);
  await writeFile(path.join(dom, "Dokumenti", "pismo.txt"), "Pozdrav, Ana\n");
  const prej = { HOME: process.env.HOME, LINA_DATA: process.env.LINA_DATA }, pravi = globalThis.fetch, zahteve: Zahteva[] = [];
  const vticnica = setInterval(() => undefined, 1000); // pravo omrežje drži proces, dokler rok ne poteče
  Object.assign(process.env, { HOME: dom, LINA_DATA: dir });
  pocistiIzlocitve(); // zdravje modelov je skupno procesu
  try {
    const token = await setupOwner("geslo-test-1234", dir);
    await ukazClaudeNalog(token, { ukaz: "mape", mape: [path.join(dom, "Dokumenti")] }, dir);
    await ukazClaudeNalog(token, { ukaz: "prepovedane", mape: [] }, dir);
    if (pogovor === "openrouter" || programiranje === "openrouter") await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model, provider: "openrouter", soglasje: true }, token, dir);
    if (pogovor === "openrouter") await izberiModelPogovora({ provider: "openrouter", model }, token, dir);
    if (pogovor === "custom" || programiranje === "custom") await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: pogovor === "custom" }, token, dir);
    if (programiranje) await nastaviMozganeProgramiranja(programiranje, dir);
    globalThis.fetch = (async (u: unknown, init?: RequestInit) => {
      const telo = String(init?.body ?? ""), z = { oblak: !String(u).includes("127.0.0.1"), kaj: /"name":"(presoja_narocila|razberi_urnik|vprasanje_o_sporedu)"/.exec(telo)?.[1] ?? "pogovor", telo };
      zahteve.push(z);
      const rok = init!.signal!, potekel = new Promise<never>((_, ne) => { if (rok.aborted) ne(rok.reason); else rok.addEventListener("abort", () => ne(rok.reason), { once: true }); });
      const r = await Promise.race([Promise.resolve(izid(z)).then((x) => (x === "visi" ? potekel : x)), potekel]);
      if (typeof r === "number") return new Response(JSON.stringify({ error: { message: "x" } }), { status: r });
      const message = typeof r === "string" ? { content: r } : { content: null, tool_calls: [{ id: "k", type: "function", function: { name: z.kaj, arguments: JSON.stringify(r) } }] };
      return new Response(JSON.stringify({ choices: [{ message, finish_reason: typeof r === "string" ? "stop" : "tool_calls" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 });
    }) as typeof fetch;
    await delo({
      dir, dom, token, zahteve,
      povej: async (stavek) => { const r = await asistentPogovor(stavek, token, dir); return r.sporocilo || (r.zgodovina.at(-1)?.besedilo ?? ""); },
      nalog: async () => (await orkestrator(dir).seznam()).length,
    });
  } finally {
    clearInterval(vticnica);
    for (const n of await orkestrator(dir).seznam().catch(() => [])) await orkestrator(dir).ustavi(n.id).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 100));
    globalThis.fetch = pravi;
    for (const [k, v] of Object.entries(prej)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(koren, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
}
const NI_DELO = { zadrzek: true, naroceno: false }, NI_SPORED = { drugo: true, spored: false };
const navadno = (z: Zahteva): Izid => (z.kaj === "razberi_urnik" ? { ponavljanje: false } : z.kaj === "vprasanje_o_sporedu" ? NI_SPORED : z.kaj === "presoja_narocila" ? NI_DELO : ODGOVOR);

describe("stranska vprašanja gredo modelu, ki je izbran za pogovor", () => {
  const stavki = [
    ["kva mam jutr zvečer z ZASEBNO-ANA?", "vprasanje_o_sporedu"], ["poglej na netu kere tablete so za ZASEBNO-BOLEZEN", "presoja_narocila"],
    ["cel dan vsak dan mislm na ZASEBNO-LOCITEV, povej mi kaj lepega", "razberi_urnik"], ["copy pismo.txt from ~/Dokumenti to ~/Slike asap", "presoja_narocila"],
  ] as const;
  for (const [ime, izid] of [["odgovarja", navadno], ["vrača 503", () => 503]] as const) it(`lasten strežnik (${ime}), za programiranje OpenRouter: v oblak ne gre nobena zahteva`, () => vOkolju(async (l) => {
    for (const [s, orodje] of stavki) {
      l.zahteve.length = 0;
      await l.povej(s);
      assert.deepEqual(l.zahteve.filter((z) => z.oblak).map((z) => z.kaj), [], s);
      if (izid === navadno) assert.ok(l.zahteve.some((z) => z.kaj === orodje), `${orodje} je bil vprašan: ${s}`);
    }
  }, { programiranje: "openrouter", izid }));
  it("OpenRouter za pogovor, lasten strežnik za programiranje: vpraša se model pogovora", () => vOkolju(async (l) => {
    for (const [s] of stavki.slice(0, 3)) await l.povej(s);
    assert.deepEqual(l.zahteve.filter((z) => !z.oblak).map((z) => z.kaj), []);
    assert.deepEqual(new Set(l.zahteve.map((z) => (JSON.parse(z.telo) as { model: string }).model)), new Set([MODEL]));
  }, { pogovor: "openrouter", programiranje: "custom", izid: navadno }));
});

describe("branje urnika ne odgovori", () => {
  const navadna = [
    "cel dan vsak dan mislm na ZASEBNO-LOCITEV, povej mi kaj lepega", "od zdaj naprej mi reci šef",
    "sm na poti cel dan, un podcast na youtubu ma 90 minut, povej mi sam glavne stvari k jih rečejo",
    "Ali bi mi, prosim, poiskali prosto dostopno knjigo za uvod v psihologijo na univerzitetni ravni?",
    "spotify me stalno prekinja z oglasi ko debugiram, najdi en dolg miks za koncentracijo",
    "Všeč bi mi bilo potovati po zemljevidu in ob vsakem mestu slišati njegov radio.",
    "going back to school at 34, need to relearn biology from the basics, a proper full textbook i can read for free",
  ];
  const narocila = ["ob vsaki polni uri preveri pošto", "twice a week check my mail", "preverjaj pošto kar naprej", "vsak teden ustvari kopijo mape Dokumenti", "vsak ponedeljek ob 7h in vsak petek ob 16h pošlji poročilo", "vsako jutro mi povej vreme", "vsak mesec mi pošlji poročilo", "vsak dan preveri pošto ob 8 in ob 16"];
  for (const [ime, r] of [["navadno besedilo", "ne vem"], ["429", 429], ["500", 500]] as const) it(`${ime}: navadno sporočilo dobi odgovor modela, jasno naročilo vprašanje`, () => vOkolju(async (l) => {
    for (const s of navadna) assert.equal(await l.povej(s), ODGOVOR, s);
    l.zahteve.length = 0;
    for (const s of narocila) {
      const o = await l.povej(s);
      assert.match(o, /^Rutine še nisem shranila, /, s);
      // modela ni bilo: Lina ne trdi, da urnika ne razume
      if (typeof r === "number") { assert.doesNotMatch(o, /ne razumem/, s); assert.match(o, /model.* ne odgovarja/, s); } else assert.equal(o, VPRASANJE_URNIKA.sl, s);
    }
    assert.deepEqual([l.zahteve.filter((z) => z.kaj === "pogovor").length, (await preberiRutine(l.dir)).rutine.length, await l.nalog()], [0, 0, 0]);
  }, { izid: (z) => (z.kaj === "razberi_urnik" ? r : navadno(z)) }));
  it("prislov v drugem delu povedi in »vsak urnik« nista ponavljanje; nedovršni ukaz s stalnostjo v istem delu je", () => vOkolju(async (l) => {
    for (const s of ["spremljaj mi tlak, redno ga merim", "opazuj vreme, kar naprej dežuje", "preverjaj, ali sem prav napisal, kar naprej delam napake", "preverjaj, ali sem zaklenil, redno pozabim", "spremljaj nogomet, kar naprej igrajo", "pošiljaj mi vsak urnik", "spremljaj vsako urejanje v mapi", "preveri vsako urno postajo"]) assert.equal(await l.povej(s), ODGOVOR, s);
    for (const s of ["Lina, prosim preverjaj mi pošto kar naprej", "danes nimam časa, spremljaj ceno moke redno", "ob vsaki uri mi povej vreme"]) assert.match(await l.povej(s), /rutin/i, s);
  }, { izid: (z) => (z.kaj === "razberi_urnik" ? "ne vem" : navadno(z)) }));
});

describe("model, ki sprejme zahtevo in ne odgovori", () => {
  const izmeri = async (l: Lina, s: string): Promise<[string, number]> => { const od = Date.now(), o = await l.povej(s); return [o, (Date.now() - od) / 1000]; };
  it("kar koda zna sama, odgovori koda po 10 s; stavek brez jasnega urnika dobi model", () => vOkolju(async (l) => {
    const [spored, a] = await izmeri(l, "moj dan danes");
    assert.ok(a < 15, `moj dan danes: ${a} s`);
    assert.match(spored, /danes/i);
    const [odgovor, b] = await izmeri(l, "od zdaj naprej mi reci šef");
    assert.ok(b < 15, `od zdaj naprej mi reci šef: ${b} s`);
    assert.equal(odgovor, ODGOVOR);
  }, { izid: (z) => (z.kaj === "pogovor" ? ODGOVOR : "visi") }));
  it("v istem sporočilu ne dobi drugega stranskega vprašanja in ne še enega polnega čakanja", () => vOkolju(async (l) => {
    // spored in splet sta dve stranski vprašanji; rok odgovora tega modela je 25 s
    const [, t] = await izmeri(l, "kva mam jutr zvečer, poglej na netu");
    assert.deepEqual(l.zahteve.map((z) => z.kaj), ["vprasanje_o_sporedu", "pogovor"]);
    assert.ok(t < 28, `${t} s`);
  }, { pogovor: "openrouter", model: "meta-llama/llama-3.1-8b-instruct", izid: () => "visi" }));
  it("lasten strežnik je lahko samo počasen in nadomestka nima: za odgovor ima cel rok kot v 0.2.63", () => vOkolju(async (l) => {
    assert.equal(await l.povej("kva mam jutr zvečer?"), ODGOVOR);
  }, { izid: async () => { await new Promise((r) => setTimeout(r, 17_000)); return ODGOVOR; } }));
});

describe("rutina, ki sprašuje samo po novostih, je tiha", () => {
  it("oglasi se ob spremembi; poročilo in dejanje ostaneta glasna", () => vOkolju(async (l) => {
    const tiha = async (s: string) => { const r = await rutinaIzBesed(l.dir, s); assert.ok(r?.rutina, `${s}: ${r?.besedilo}`); return r.rutina.samoPovej; };
    for (const s of ["vsak dan ob 9 preveri, ali je na strani https://primer.si kaj novega", "vsak dan ob 8 preveri ceno karte in mi vedno povej, če se spremeni", "vsak dan ob 9 mi sporoči, če se cena na https://primer.si spremeni", "vsak dan ob 9 povej, če se cena moke spremeni", "vsak dan ob 8 preveri, ali se je cena karte spremenila", "vsak petek ob 7 preveri, če so nove objave na https://primer.si", "vsak dan ob 7 javi, ko bo cena na https://primer.si nižja", "every day at 9 check if there is anything new on https://primer.si", "every day at 9 tell me if the price on https://primer.si changes"]) assert.equal(await tiha(s), true, s);
    for (const s of ["od zdaj naprej mi vsako jutro ob petih povej vreme", "vsak ponedeljek ob 8h preveri ceno moke na spletu", "vsak dan ob 7 preveri, ali je kaj novega na strani https://primer.si, in mi vsak dan povej, kaj piše", "vsak dan ob 7 preveri, ali je kaj novega na https://primer.si, in mi vedno povej rezultat", "vsak dan ob 7 povej ceno moke, tudi če se ne spremeni", "vsak dan ob 7 preveri, ali se je cena karte spremenila, in mi vedno povej ceno", "vsak dan ob 7 povej novice", "vsak dan ob 7 preveri, ali je kaj novega, in pošlji Ani", "vsak dan ob 9 preveri, ali je kaj novega v ~/Dokumenti, in to izbriši", "vsak dan ob 7 spremeni ceno v ~/Dokumenti/cenik.csv", "vsak dan ob 7 ustvari nov dokument v ~/Dokumenti", "vsak dan ob 7, če se cena spremeni spremeni ~/Dokumenti/cenik.csv", "vsak dan ob 7 povej kaj novega", "every day at 7 tell me the weather"]) assert.equal(await tiha(s), false, s);
  }));
  it("urnik ali »vsak« ob samostalniku za pogojem je ne naredi glasne; glasna je le z novim ukazom poročanja ali »tudi če se ne«", () => vOkolju(async (l) => {
    const tiha = async (s: string) => { const r = await rutinaIzBesed(l.dir, s); assert.ok(r?.rutina, `${s}: ${r?.besedilo}`); return r.rutina.samoPovej; };
    for (const s of ["povej mi, če se cena spremeni, vsak dan ob 8", "javi mi, ko bo cena nižja, vsak dan ob 7", "če se cena spremeni, mi povej vsako jutro ob 8", "vsak dan ob 9 povej, če se cena spremeni v vsaki trgovini", "vsak dan ob 9 povej, če se kaj spremeni na vsaki strani", "vsak dan ob 9 povej, če se cena spremeni pri vsakem izdelku", "every day at 9 tell me if the price changes in every store", "vsak dan ob 9 mi povej, če se cena spremeni, tudi če se samo malo", "vsak dan ob 9 mi povej, če se cena spremeni, tudi če malo", "vsak dan ob 9 mi povej, tudi če se cena le malo spremeni"]) assert.equal(await tiha(s), true, s);
    for (const s of ["vsak dan ob 7 preveri, ali se je cena spremenila, in mi zmeraj povej ceno", "every day at 7 check if the price changed and always tell me the price", "vsak dan ob 7 preveri, ali je kaj novega, in povej, tudi če ni nič novega", "vsak dan ob 7 povej ceno moke, tudi če je enaka, in ali se bo spremenila", "vsak dan ob 7 povej ceno moke, ne glede na to, ali se spremeni", "every day at 7 tell me the price even if it doesn't change"]) assert.equal(await tiha(s), false, s);
  }));
});

describe("ime mape kot navadna beseda", () => {
  const navadna = [
    "kaj je novega v glasbi?", "kaj mora biti v dokumentih za poroko?", "kateri instrument v glasbi je najstarejši?", "na namizju imam preveč ikon, kaj svetuješ?", "kaj piše v dokumentih za vizum?", "is there anything in music that moves you?",
    "kaj pomeni tempo v glasbi?", "kdo je bil najboljši v glasbi v osemdesetih?", "kaj moram imeti v dokumentih za najem stanovanja?", "kje v glasbi se uporablja sinkopa?", "what is the most common key in music?", "povej mi, kaj je novega v glasbi", "a imam lahko v dokumentih za vizum kopijo potnega lista?",
    "kaj lahko dam na namizje, da bo lepše?", "kaj naredi dober akord v glasbi?", "koliko davka mora biti na računih?", "kdo je na slikah iz druge svetovne vojne?", "kaj misliš, katera pesem v glasbi najbolj pomiri?", "do I need documents for a trip to Bosnia?",
  ];
  const narocila = [
    "poglej, kateri računi so v Dokumentih", "koliko slik imam v mapi Slike?", "kateri računi so v mapi Dokumenti?", "preveri, kaj je na namizju", "kaj piše v ~/Dokumenti/pismo.txt?", "kaj piše v pismo.txt v Dokumentih?", "poišči račun za elektriko v dokumentih", "preštej slike na namizju",
    "naredi seznam pesmi iz glasbe", "kopiraj račune iz dokumentov na namizje", "uredi slike na namizju po datumu", "preberi pisma v dokumentih in povej, kdo jih je poslal", "sestej račune v dokumentih", "pokaži mi, kaj je v glasbi", "check which invoices are in Documents",
    "how many files are in the folder ~/Slike?", "lahko pogledaš, kateri računi so v dokumentih?", "koliko datotek je na namizju?", "povzemi pisma v dokumentih", "kaj je v dokumentih, preveri",
    "koliko računov imam v dokumentih?", "katere slike imam na namizju", "kaj vse je v dokumentih?", "a imam kak račun v dokumentih?", "what is in my documents?", "do I have invoices in my documents?",
    "povej mi, koliko pisem je v mojih dokumentih?", "kaj imam na namizju?", "what's in my documents?", "how many songs do I have in my music?", "how many invoices are in my documents?",
  ];
  it("navadno vprašanje brez odgovora presoje ostane pogovor, tudi med tekočo nalogo", () => vOkolju(async (l) => {
    const p = await odpriProjekt(l.dir, "Popravi napako v skripti ~/Dokumenti/zazeni.py", { delovnaMapa: path.join(l.dom, "Dokumenti"), potrdiTakoj: true });
    for (const tece of [false, true]) {
      if (tece) await zapisiProjekt(l.dir, { ...(await preberiProjekt(l.dir, p.id))!, faza: "izvajam", nalogaOrkestratorja: "o-0123456789abcdef" });
      for (const s of navadna) assert.equal(await l.povej(s), ODGOVOR, `${tece ? "med nalogo: " : ""}${s}`);
    }
    assert.deepEqual([(await preberiProjekt(l.dir, p.id))!.sporocilaLastnika, await l.nalog()], [[], 0]);
  }));
  it("vprašanje, ki le omenja mapo, ostane pogovor, ko presoja reče, da ni delo", () => vOkolju(async (l) => {
    for (const s of [
      "koliko prijateljev imam v glasbi?", "koliko znanja imam v glasbi?", "koliko let imam v dokumentih?", "kaj imam skupnega z Ano v glasbi?", "kaj imam za narediti na namizju?", "what is the best way to organize things in my documents?",
      "what do you think is the best song in my music?", "what is the point of everything in my pictures?", "which one do you think is the nicest in my pictures?", "kaj je v glasbi?", "koliko pesmi moram imeti v glasbi?", "imam slike na namizju.",
    ]) assert.equal(await l.povej(s), ODGOVOR, s);
    assert.equal(await l.nalog(), 0);
  }, { izid: navadno }));
  it("naročilo je naloga tudi brez presoje, vprašanje po mapi pa, kadar presoja to potrdi", () => vOkolju(async (l) => {
    for (const s of narocila) {
      assert.notEqual(await l.povej(s), ODGOVOR, s);
      assert.deepEqual(l.zahteve.filter((z) => z.kaj === "presoja_narocila" && JSON.stringify(z.telo).includes(s)).length, 0, `presoja ni potrebna: ${s}`);
    }
  }));
  it("presoja potrdi: »kateri računi so v dokumentih?« je naloga", () => vOkolju(async (l) => {
    assert.match(await l.povej("kateri računi so v dokumentih?"), /^Začela sem samostojno nalogo/);
  }, { izid: (z) => (z.kaj === "presoja_narocila" ? { zadrzek: false, naroceno: true } : ODGOVOR) }));
});

describe("ukaz brez predmeta", () => {
  for (const s of ["test", "test test", "Test.", "zaženi testiranje", "run tests"]) it(`${s}: nič se ne začne brez vprašanja`, () => vOkolju(async (l) => {
    const o = await l.povej(s);
    assert.equal(await l.nalog(), 0, o);
    assert.doesNotMatch(o, /Začela sem|I started/);
  }));
});

describe("»Ustavi«", () => {
  it("lastnikovo sporočilo ostane v pogovoru in »Ponovno generiraj« velja zanj", async () => {
    let ustavi = async (): Promise<unknown> => undefined;
    await vOkolju(async (l) => {
      const prvo = "prvo vprašanje: kaj je fotosinteza?", drugo = "drugo vprašanje: napiši dolgo pismo Ani";
      await l.povej(prvo);
      ustavi = () => ustaviPogovor(l.token, l.dir);
      for (const izOS of [false, true]) {
        await asistentPogovor(drugo, l.token, l.dir, undefined, undefined, undefined, undefined, izOS);
        const z = await asistentZgodovina(l.token, l.dir);
        assert.deepEqual(z.map((x) => [x.vloga, x.besedilo]), [["lastnik", prvo], ["lina", ODGOVOR], ["lastnik", drugo], ["lina", BESEDILO_USTAVLJENO.sl]]);
        assert.equal(z.at(-2)!.izPovezaveOS === true, izOS, "oznaka vtičnice OS");
        const p = await pripraviPonovitev(l.token, l.dir);
        assert.deepEqual([p.ok && p.besedilo, p.zgodovina.map((x) => x.besedilo)], [drugo, [prvo, ODGOVOR]]);
      }
    }, { izid: async (z) => { if (z.telo.includes("drugo vpra")) { await ustavi(); return "visi"; } return ODGOVOR; } });
  });
});

describe("zgrešeni klici", () => {
  const ZDAJ = new Date("2026-12-23T12:00:00+01:00");
  it("odgovori koda iz dnevnika klicev", () => vOkolju(async (l) => {
    for (const s of ["zgrešeni klici", "imam kakšen zgrešen klic?", "kateri klici so danes prišli?"]) assert.match(await l.povej(s), /ni zapisanih klicev/, s);
    assert.equal(l.zahteve.length, 0);
  }));
  it("isto vprašanje z drugimi besedami da, navadni stavki o klicih ne", () => {
    for (const s of ["koliko zgrešenih klicev imam", "pokaži zgrešene klice", "imam zgrešene klice?", "kdaj je prišel zadnji klic", "so danes prišli kakšni klici", "zgrešil sem klic", "zgreseni klici od včeraj"]) assert.ok(razberiVprasanjeOKlicih(s, ZDAJ), s);
    for (const s of ["pokliči Ano", "zgrešil sem avtobus", "zgrešil sem klic, pokliči nazaj", "zgrešen naslov na računu", "prišel sem domov", "kdaj pride Ana", "zgrešeni klici so nadloga, kaj naj naredim"]) assert.equal(razberiVprasanjeOKlicih(s, ZDAJ), null, s);
  });
});

describe("poln disk", () => {
  it("začasna datoteka rutin ne ostane, prejšnje rutine pa", { skip: process.platform === "win32" }, () => vOkolju(async (l) => {
    await rutinaIzBesed(l.dir, "vsak dan ob 7 preveri pošto");
    const datoteka = path.join(l.dir, "rutine.json"), ena = (JSON.parse(await readFile(datoteka, "utf8")) as { rutine: Array<Record<string, unknown>> }).rutine[0]!;
    const polno = JSON.stringify({ rutine: Array.from({ length: 15 }, (_, i) => ({ ...ena, id: `r-${i}`, navodilo: `${i} ${"x".repeat(500)}` })) });
    await writeFile(datoteka, polno);
    // omejena velikost datoteke: zapis sredi vsebine pade tako kot na polnem disku
    const koda = `import { rutinaIzBesed } from ${JSON.stringify(pathToFileURL(path.join(import.meta.dirname, "rutine.server.ts")).href)}; console.log((await rutinaIzBesed(${JSON.stringify(l.dir)}, "vsak dan ob 8 preveri novice")).besedilo);`;
    const { stdout } = await promisify(execFile)("bash", ["-c", `trap '' XFSZ; ulimit -f 4; exec "$0" --no-warnings --experimental-strip-types --input-type=module -e "$1"`, process.execPath, koda]);
    assert.match(stdout, /^Rutine nisem mogla shraniti: /);
    assert.deepEqual((await readdir(l.dir)).filter((f) => f.endsWith(".tmp")), []);
    assert.equal(await readFile(datoteka, "utf8"), polno);
  }));
});
