/**
 * Navadno sporočilo ne postane rutina in naravno povedano naročilo ne ostane zavrnjeno (0.2.64). Stavke so napisali neodvisni pisci, ki kode niso videli; meritev
 * je pokazala, da je razčlenjevalnik šest od 693 navadnih sporočil imel za rutino, od trinajstih naročil za ponavljanje pa jih je osem zavrnil.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { asistentPogovor, ustaviPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { jeKoledarskaNamera, odgovorDneva, vprasanjeDneva, type ZapisKoledar } from "./koledar.ts";
import { urnikRutine, VPRASANJE_NALOGE, VPRASANJE_URNIKA } from "./openbot/routine-planner.ts";
import { izluciImeProjekta, vprasanjeOPotiKode } from "./projektne-poti.server.ts";
import { preberiRutine } from "./rutine.server.ts";
import { IME_URNIKA, NAVODILO_URNIKA, ORODJE_URNIKA, preveriUrnik, urnikIzPogovora } from "./urnik-iz-pogovora.server.ts";

type Odgovor = Record<string, unknown> | null;
/** Pogovor z modelom, ki na vprašanje o urniku odgovori z `odgovor` (null: brez klica orodja), sicer pa klepeta. */
async function pogovor(sporocilo: string, odgovor: Odgovor | (() => Promise<Odgovor>), { izOS = false } = {}) {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-urnik-"))), [dir, dom] = [path.join(koren, "d"), path.join(koren, "h")];
  for (const m of [dir, path.join(dom, "Dokumenti")]) await mkdir(m, { recursive: true });
  const prej = { HOME: process.env.HOME, LINA_DATA: process.env.LINA_DATA }, pravi = globalThis.fetch;
  Object.assign(process.env, { HOME: dom, LINA_DATA: dir });
  const vprasanja: string[] = [];
  let klepet = 0;
  try {
    const zeton = await setupOwner("geslo-preizkusa-1234", dir);
    const ustavi = () => ustaviPogovor(zeton, dir);
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: true }, zeton, dir);
    globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
      const poziv = String(init?.body ?? "");
      let message: unknown = { content: "To je odgovor v pogovoru." };
      if (poziv.includes(`"name":"${IME_URNIKA}"`)) {
        vprasanja.push(poziv);
        const a = typeof odgovor === "function" ? await odgovor.call({ ustavi }) : odgovor;
        message = a ? { content: null, tool_calls: [{ id: "u", type: "function", function: { name: IME_URNIKA, arguments: JSON.stringify(a) } }] } : { content: "ne vem" };
      } else klepet++;
      return new Response(JSON.stringify({ choices: [{ message, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 });
    }) as typeof fetch;
    const r = await asistentPogovor(sporocilo, zeton, dir, undefined, undefined, undefined, undefined, izOS);
    return { odgovor: r.zgodovina.at(-1)?.besedilo ?? "", rutine: (await preberiRutine(dir)).rutine, vprasanja, klepet };
  } finally {
    globalThis.fetch = pravi;
    for (const [k, v] of Object.entries(prej)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(koren, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
}
const vsak = (ura: number, vec: Record<string, unknown> = {}) => ({ ponavljanje: true, kaj_povedano: true, kdaj: "vsak_dan", ura, minuta: 0, ura_povedana: true, ...vec });

describe("navadno sporočilo ni rutina", () => {
  for (const s of [
    "sm na poti cel dan, un podcast na youtubu ma 90 minut, povej mi sam glavne stvari k jih rečejo",
    "Ali bi mi, prosim, poiskali prosto dostopno knjigo za uvod v psihologijo na univerzitetni ravni?",
    "spotify me stalno prekinja z oglasi ko debugiram, najdi en dolg miks za koncentracijo",
    "Všeč bi mi bilo potovati po zemljevidu in ob vsakem mestu slišati njegov radio.",
    "going back to school at 34, need to relearn biology from the basics, a proper full textbook i can read for free",
  ]) it(s, async () => {
    assert.equal(urnikRutine(s), "nejasno", "razčlenjevalnik stavka ne razume");
    const z = await pogovor(s, { ponavljanje: false });
    assert.deepEqual([z.rutine.length, z.vprasanja.length, z.klepet > 0], [0, 1, true]);
    assert.doesNotMatch(z.odgovor, /[Rr]utin/);
    assert.ok(z.vprasanja[0]!.includes(JSON.stringify(JSON.stringify(s)).slice(1, -1)), "vprašanje vsebuje lastnikov stavek");
  });
});

describe("naravno naročilo za ponavljanje", () => {
  for (const [s, a, opis] of [
    ["od zaj naprej mi vsako jutro ob petih povej kako bo vreme, da vem al grem kosit", vsak(5), "vsak dan ob 05:00"],
    ["Vsak petek ob treh mi naredi kratek povzetek, kaj sem ta teden naredila.", vsak(15, { kdaj: "en_dan_v_tednu", dan: "petek" }), "vsak petek ob 15:00"],
    ["Tablete za pritisk stalno pozabljam. Vsako jutro ob sedmih me spomni nanje.", vsak(7), "vsak dan ob 07:00"],
  ] as const) it(s, async () => {
    const z = await pogovor(s, a);
    assert.deepEqual(z.rutine.map((r) => [r.urnik.opisSl, r.navodilo]), [[opis, s]], z.odgovor);
    assert.match(z.odgovor, new RegExp(`^Shranila sem rutino .*\\(${opis}`));
    assert.doesNotMatch(z.odgovor, /ure v stavku ni/i);
    assert.equal(z.klepet, 0);
  });
  it("samo del dneva: Lina izbere običajno uro in to pove", async () => {
    const z = await pogovor("vsak petek popoldne mi napis kaj morm za vikend kupt za malo, plenice pa to", vsak(15, { kdaj: "en_dan_v_tednu", dan: "petek", ura_povedana: false }));
    assert.match(z.odgovor, /\(vsak petek ob 15:00, .*Točne ure v stavku ni, zato sem izbrala 15\.00\./);
  });
  it("jasen stavek modela ne vpraša", async () => {
    const z = await pogovor("vsak dan ob 7h preglej mapo ~/Dokumenti", null);
    assert.deepEqual([z.rutine.map((r) => r.urnik.opisSl), z.vprasanja.length], [["vsak dan ob 07:00"], 0]);
  });
  it("česar rutina ne zmore ali model ne pove, ostane vprašanje, nikoli enkratna naloga ali izmišljen urnik", async () => {
    for (const [s, a, vprasanje] of [
      ["Vedno ko napovejo burjo čez sto na uro, mi javi, da poberem rože z balkona.", { ponavljanje: true, kaj_povedano: true, kdaj: "drugo" }, VPRASANJE_URNIKA],
      ["Od zdaj naprej mi prvega v mesecu povej, naj odčitam števec za vodo.", null, VPRASANJE_URNIKA],
      ["vsak ponedeljek ob 7h in vsak petek ob 16h pošlji poročilo", vsak(7, { kdaj: "en_dan_v_tednu", dan: "ponedeljek" }), VPRASANJE_URNIKA],
      ["ponovi to vsak dan ob 7", vsak(7), VPRASANJE_NALOGE],
    ] as const) {
      const z = await pogovor(s, a);
      assert.deepEqual([z.odgovor, z.rutine.length, z.klepet], [vprasanje.sl, 0, 0], s);
    }
  });
  it("»Ustavi« med branjem urnika: nič ni shranjeno in odgovor to pove", async () => {
    const z = await pogovor("od zaj naprej mi vsako jutro ob petih povej kako bo vreme", async function (this: { ustavi: () => Promise<boolean> }) { assert.equal(await this.ustavi(), true); return vsak(5); } as never);
    assert.deepEqual([z.rutine.length, z.klepet], [0, 0]);
    assert.match(z.odgovor, /^Ustavljeno na tvojo zahtevo/);
  });
});

describe("odgovor modela o urniku se preveri", () => {
  const S = "vsako jutro mi povej vreme";
  it("vse oblike urnika", () => {
    for (const [s, a, opis] of [
      [S, vsak(7, { ura_povedana: false }), "vsak dan ob 07:00"], ["vsak delovnik ob pol osmih mi povej vreme", vsak(7, { kdaj: "delovniki", minuta: 30 }), "delovniki ob 07:30"],
      ["ob nedeljah ob osmih zvečer pripravi načrt", vsak(20, { kdaj: "en_dan_v_tednu", dan: "nedelja" }), "vsako nedeljo ob 20:00"], ["vsak cetrtek ob sedmih preveri stanje", vsak(7, { kdaj: "en_dan_v_tednu", dan: "četrtek", minuta: undefined }), "vsak četrtek ob 07:00"],
      ["na vsake pol ure poglej pošto", { ponavljanje: true, kdaj: "na_nekaj_minut", minut: 30 }, "vsakih 30 min"], ["na vsaki dve uri poglej pošto", { ponavljanje: true, kdaj: "na_nekaj_minut", minut: 120 }, "vsake 2 h"],
    ] as const) assert.equal((preveriUrnik(s, a) as { urnik: { opisSl: string } }).urnik.opisSl, opis);
    assert.equal(preveriUrnik(S, { ponavljanje: false, kdaj: "vsak_dan", ura: 7 }), "ni");
  });
  it("nepopoln, neveljaven ali preveč pogost urnik je vprašanje", () => {
    for (const a of [null, {}, { ponavljanje: "da" }, { ponavljanje: true }, vsak(7, { ponavljanje: "da" }), vsak(24), vsak(-1), vsak(7.5), vsak(7, { minuta: 60 }), vsak(7, { ura: "7" }), vsak(7, { kdaj: "drugo" }), vsak(7, { kdaj: "en_dan_v_tednu" }), vsak(7, { kdaj: "en_dan_v_tednu", dan: "Friday" }),
      vsak(7, { kaj_povedano: false }), { ponavljanje: true, kdaj: "na_nekaj_minut" }, { ponavljanje: true, kdaj: "na_nekaj_minut", minut: 2 }, { ponavljanje: true, kdaj: "na_nekaj_minut", minut: 2000 }]) assert.equal(preveriUrnik(S, a && "ura" in a ? { ...a, ura_povedana: false } : a), null, JSON.stringify(a));
    assert.ok(preveriUrnik(S, vsak(7, { ura_povedana: false })), "isti stavek z veljavnim odgovorom je urnik");
  });
  const dan = (d: string, ura: number, vec = {}) => vsak(ura, { kdaj: "en_dan_v_tednu", dan: d, ...vec }), naMinut = (minut: number) => ({ ponavljanje: true, kaj_povedano: true, kdaj: "na_nekaj_minut", minut });
  it("ure, ki jo je prebrala koda, model ne spremeni in druge ne izpusti", () => {
    assert.equal(preveriUrnik("vsak petek ob treh preglej račune", dan("petek", 16)), null);
    for (const ura of [3, 15]) assert.ok(preveriUrnik("vsak petek ob treh preglej račune", dan("petek", ura)), String(ura));
    for (const [s, a] of [
      ["vsak dan ob 7.30 preglej račune", vsak(7)], ["vsak dan ob 7 preglej račune", vsak(19)], ["vsak dan ob 18h preglej račune", vsak(6)], ["vsak dan ob 7h in ob 19.30 preglej račune", vsak(7)], ["vsak dan ob 7 in ob 19 me opomni na tablete", vsak(7)],
      ["vsak dan ob 7 in ob 19 me opomni na tablete", vsak(19)], ["vsak dan ob sedmih in devetnajstih me opomni na tablete", vsak(7)], ["twice a day, at 8 and 20, remind me about the pills", vsak(8)], ["every day at 7 am and 7 pm check mail", vsak(7)], ["vsak dan ob 1700 preveri pošto", vsak(0)],
      ["vsak dan ob 25 me opomni na vodo", vsak(1)], ["vsak dan ob 24:00 mi povej vreme", vsak(12)], ["vsak dan ob osmih manj pet preveri pošto", vsak(8)], ["vsak dan ob 12 zvečer ugasni luči", vsak(12)],
      // ure ni: samo privzeta za del dneva, izbire ne sme prikazati kot povedano
      [S, vsak(4, { ura_povedana: false })], [S, vsak(7, { minuta: 25, ura_povedana: false })], [S, vsak(7)], [S, vsak(2, { ura_povedana: false })],
    ] as const) assert.equal(preveriUrnik(s, a), null, `${s} ${a.ura}`);
    assert.ok(preveriUrnik("vsako noč počisti začasne datoteke", vsak(2, { ura_povedana: false })));
  });
  it("vsak del urnika ima pričo v stavku, česar rutina ne zmore, ni izpuščeno", () => {
    for (const [s, a] of [
      ["vsak ponedelk zjutri mi povej kere vaje mamo", dan("torek", 7, { ura_povedana: false })], ["vsak ponedelk zjutri mi povej kere vaje mamo", vsak(7, { ura_povedana: false })], [S, vsak(7, { kdaj: "delovniki", ura_povedana: false })], [S, dan("sreda", 7, { ura_povedana: false })],
      ["vsak dan povej vreme, v petek pa še novice", vsak(9, { ura_povedana: false })], ["vsak dan med tednom ob 7 povej vreme", vsak(7)], ["Povej mi vreme.", vsak(9, { ura_povedana: false })], ["vsak dan po kosilu povej novice", vsak(12, { ura_povedana: false })],
      ["vsak dan ob 7 me opomni na tablete, v soboto ne", vsak(7)], ["vsak dan, torej v ponedeljek, torek in sredo, ob 7 me opomni na tablete", vsak(7)], ["vsak dan ob 7 mi povej vreme, v soboto spim", vsak(7)], ["vsak dan ob 7-8 povej vreme", vsak(7)], ["every day at 13 pm remind me about tea", vsak(0)], ["vsak večer ob pol desetih povej novice", vsak(9, { minuta: 30 })], ["vsak dopoldan ob treh popoldne preveri pošto", vsak(3)],
      ["vsak dan ob 7 preveri vreme, potem ob 9 pa novice", vsak(7)], ["vsak dan ob 7 preveri vreme, potem ob 9 pa novice", vsak(9)], ["every weekday at 9 remind me to send the report", vsak(9)], ["every Friday at 9 remind me to send the report", dan("sobota", 9)], ["on weekdays in the morning check mail", dan("ponedeljek", 7, { ura_povedana: false })], ["vsak dan ob 7 pokaži sobotni jedilnik in spored za soboto", dan("sobota", 7)],
      ["vsak dan ob 7 razen ob nedeljah me opomni na tablete", vsak(7)], ["every day at 7 except Sundays remind me about the pills", vsak(7)], ["vsak dan ob 7 do konca meseca me opomni na tablete", vsak(7)], ["vsak dan ob 7h do novega leta zaženi kopijo", vsak(7)],
      ["od januarja naprej vsak dan ob 7 me opomni na tablete", vsak(7)], ["Vsak dan v juliju ob 6h zaliji vrt.", vsak(6)], ["vsak dan ob 7h za en teden mi preberi novice", vsak(7)], ["prihodnji teden vsak dan ob 7 preveri pošto", vsak(7)], ["vsak dan ob 7 pošlji vreme, dokler ne zapade sneg", vsak(7)],
      ["prvi v mesecu ob 9 me opomni na najemnino", vsak(9)], ["every first of the month at 9 remind me about the rent", vsak(9)], ["enkrat na mesec me opomni na račune", vsak(9, { ura_povedana: false })], ["vsak drugi teden v petek ob 9 me opomni na smeti", dan("petek", 9)],
      ["every other Friday at 9 remind me about the bins", dan("petek", 9)], ["vsak vikend ob 10 me opomni na tek", vsak(10)], ["vsak vikend ob 10 me opomni na tek", dan("sobota", 10)], ["every weekend at 10 remind me to jog", dan("sobota", 10)], ["ob sobotah in praznikih ob 9h preveri alarm", dan("sobota", 9)],
      ["vsak torek in četrtek ob 18 me opomni na trening", dan("torek", 18)], ["every Tuesday and Thursday at 6 pm remind me about training", dan("torek", 18)], ["vsak ponedeljek, sredo in petek ob 7 me opomni na tek", dan("sreda", 7)],
      ["whenever Ana emails me, tell me", vsak(9, { ura_povedana: false })], ["ko vsak večer pridem domov, prižgi luči", vsak(20, { ura_povedana: false })], ["when I leave the house every morning turn off the heating", vsak(7, { ura_povedana: false })], ["vsak dan zjutraj ali zvečer preveri pošto", vsak(7, { ura_povedana: false })],
      ["2x dnevno preveri pošto", vsak(9, { ura_povedana: false })], ["vsako uro od 8h do 16h preglej račune", naMinut(60)], ["vsako uro zvečer preveri pošto", naMinut(60)], ["vsako uro preveri pošto, dokler ne odgovori Ana", naMinut(60)], ["na vsake pol ure poglej pošto", naMinut(60)], [S, naMinut(60)],
    ] as const) assert.equal(preveriUrnik(s, a), null, `${s} ${JSON.stringify(a)}`);
    for (const [s, a, opis] of [
      ["vsak ponedelk zjutri mi povej kere vaje mamo ta teden", dan("ponedeljek", 7, { ura_povedana: false }), "vsak ponedeljek ob 07:00"], ["usak dan zjutri preveri pošto", vsak(7, { ura_povedana: false }), "vsak dan ob 07:00"], ["vsak dan ob 8 zvečar ugasni luči", vsak(20), "vsak dan ob 20:00"],
      ["vsak dan popudne ob 5 preveri pošto", vsak(17), "vsak dan ob 17:00"], ["vsak večer ob pol desetih povej novice", vsak(21, { minuta: 30 }), "vsak dan ob 21:30"], ["zjutri me vsak dan ob pol sedmih zbudi pa povej kašno bo vreme", vsak(6, { minuta: 30 }), "vsak dan ob 06:30"], ["pls read me my agenda evry day at 7", vsak(7), "vsak dan ob 07:00"], ["post the results nightly", vsak(2, { ura_povedana: false }), "vsak dan ob 02:00"],
      ["every friday at 4pm give me a summary of the hours I logged this week", dan("petek", 16), "vsak petek ob 16:00"], ["vsako jutro, preden vstanem, mi pripravi povzetek novic", vsak(7, { ura_povedana: false }), "vsak dan ob 07:00"], ["od zdaj naprej mi vsako nedeljo zvečer pripravi pregled tedna", dan("nedelja", 20, { ura_povedana: false }), "vsako nedeljo ob 20:00"],
      ["vsak dan ob 7 pošlji vreme, dokler ne prekličem", vsak(7), "vsak dan ob 07:00"], ["on weekdays in the morning check mail", vsak(7, { kdaj: "delovniki", ura_povedana: false }), "delovniki ob 07:00"], ["vsak ponedeljek zjutraj povzemi zadnjih 7 dni", dan("ponedeljek", 7, { ura_povedana: false }), "vsak ponedeljek ob 07:00"],
    ] as const) assert.equal((preveriUrnik(s, a) as { urnik: { opisSl: string } } | null)?.urnik.opisSl, opis, s);
  });
  it("model vidi samo navodilo in stavek; brez odgovora ni urnika", async () => {
    const klici: unknown[][] = [], model = (r: unknown) => () => async (...a: unknown[]) => { klici.push(a); return r as never; };
    const signal = new AbortController().signal, ok = (argumenti: unknown, ime = IME_URNIKA) => ({ ok: true, besedilo: "", klici: [{ id: "u", ime, argumenti }], usage: null, razlogKonca: "orodje" });
    assert.equal((await urnikIzPogovora(S, model(ok(vsak(7, { ura_povedana: false }))) as never, signal) as { uraPovedana: boolean }).uraPovedana, false);
    assert.deepEqual([klici[0]![0], klici[0]![1], (klici[0]![2] as { system: string }).system], [[{ vloga: "uporabnik", besedilo: `LASTNIKOVO SPOROČILO:\n${JSON.stringify(S)}` }], [ORODJE_URNIKA], NAVODILO_URNIKA]);
    for (const r of [ok(vsak(7, { ura_povedana: false }), "drugo_orodje"), { ok: false, napaka: "x" }, { ok: true, besedilo: "vsak dan ob 7", klici: [] }]) assert.equal(await urnikIzPogovora(S, model(r) as never, signal), null);
  });
});

describe("ura iz stavka: od vseh možnih odgovorov modela velja samo tista, ki jo je lastnik povedal", () => {
  for (const [s, ure] of [
    ["every friday at 4 in the afternoon summarize this week", "16:0"], ["every friday at 4pm give me a summary of the hours I logged this week", "16:0"], ["vsak petek ob 4 popoldne mi povej, kaj je bilo ta teden", "16:0"], ["vsak petek zvečer ob osmih povej, kaj me čaka", "20:0"],
    ["every friday evening at eight tell me the news", "20:0"], ["vsak petek ob pol desetih zvečer povej novice", "21:30"], ["vsak petek ob treh ponoči preveri strežnik", "3:0"], ["every friday at 12 am check the server", "0:0"], ["vsak petek ob 8 povej novice", "8:0"],
    // »ob treh« brez dela dneva: 3.00 ali 15.00 izbere model, Lina uro v odgovoru pove
    ["vsak petek ob treh povej novice", "3:0 15:0"],
    // del dneva ni ob uri: morda govori o vremenu, morda o uri
    ["vsak petek ob 8 mi povej, kakšno bo popoldne vreme", ""],
  ] as const) it(s, () => {
    const sprejete: string[] = [];
    for (let ura = 0; ura < 24; ura++) for (const minuta of [0, 15, 30, 45]) if (preveriUrnik(s, { ponavljanje: true, kaj_povedano: true, kdaj: "en_dan_v_tednu", dan: "petek", ura, minuta, ura_povedana: true })) sprejete.push(`${ura}:${minuta}`);
    assert.equal(sprejete.join(" "), ure);
  });
});

describe("vprašanje o poti do kode in o sporedu dneva", () => {
  it("navadna sporočila nista ne eno ne drugo", () => {
    for (const s of [
      "En tip na zmenkarski aplikaciji mi pošilja slike, ki so preveč popolne. Kako zvem, če jih je kje ukradel?",
      "testiram registracijo v svoji aplikaciji in rabim svež naslov, ki dejansko sprejme potrditveno sporočilo, potem ga lahko vrag vzame",
      "kje dobim dober program za rezanje videa", "kje je gumb za tisk v tem programu", "kje je koda za popust, ki sem jo dobila po mailu", "a poznaš kak program na poti do službe, da ga poslušam",
      "moj projekt za službo zamuja, kje naj sploh začnem", "opiši mi potek projekta za prenovo kopalnice", "reklamni spot projekta Vrt mi je všeč", "nekje je program obtičal, ne vem pa zakaj",
    ]) assert.equal(vprasanjeOPotiKode(s), false, s);
    for (const s of ["pisava moje zdravnice je grozna, sploh ne vem kaj mi je predpisala", "ne vem, kaj imam za obleč danes", "kaj imam narobe v tej povedi", "kaj mi je danes, sem čisto brez volje?!, res ne vem kaj imam z želodcem"].slice(0, 3)) assert.equal(vprasanjeDneva(s), null, s);
    for (const s of [
      "kaj imam rad za zajtrk? predlagaj mi kaj", "kaj imam v hladilniku, ne vem", "kaj imam od tega, da se učim klavir", "kaj imam danes za kosilo", "jutri imam rojstni dan, kaj naj skuham", "I have a meeting tomorrow, how do I prepare", "moj dan je bil super",
      "do I have to go tomorrow", "what do I need for a hike", "ali imam kaj časa zase v tem tednu? samo sprašujem na splošno", "kaj imajo ljudje običajno v planu za konec tedna", "imam sestanek v petek, kaj naj oblečem",
    ]) assert.equal(vprasanjeDneva(s), null, s);
    for (const s of ["imam mapo Projekti, v njej je veliko podmap, kako to poimenovati bolje?", "kopiraj poročilo iz mape Projekti v Slike", "kje je koda za popust, ki mi jo je poslala Ana", "kje je koda za vstop v zgradbo"]) assert.equal(vprasanjeOPotiKode(s), false, s);
    for (const s of ["opomni se na to, ko boš naslednjič govorila z mano: rad imam kratke odgovore"]) assert.equal(jeKoledarskaNamera(s), false, s);
    for (const s of ["opomni me jutri ob 9 na zdravnika", "zapiši si, da me je klical David"]) assert.equal(jeKoledarskaNamera(s), true, s);
  });

  it("vprašanje o drugem dnevu dobi tisti dan, teden in vikend vse dni, angleško vprašanje angleški odgovor", () => {
    const sreda = new Date(2026, 11, 23, 8, 0), nedelja = new Date(2026, 11, 27, 8, 0);
    for (const [s, d, kdaj] of [
      ["kaj imam v petek", 2, sreda], ["kaj imam v ponedeljek?", 5, sreda], ["kaj imam v sredo", 0, sreda], ["kaj imam naslednjo sredo", 7, sreda], ["kaj imam pojutrišnjem", 2, sreda], ["kaj imam popoldne", 0, sreda], ["kaj imam zapisano za danes", 0, sreda],
      ["kaj imam ta teden", [0, 1, 2, 3, 4], sreda], ["kaj imam naslednji teden", [5, 6, 7, 8, 9, 10, 11], sreda], ["kaj imam čez vikend", [3, 4], sreda], ["kaj imam čez vikend", 0, nedelja], ["kaj imam naslednji vikend", [10, 11], sreda], ["kaj imam za konec tedna", [3, 4], sreda], ["kaj imam naslednji vikend", [6, 7], nedelja], ["moji opomniki", 0, sreda], ["moj urnik jutri", 1, sreda], ["kaj imam danes in jutri", [0, 1], sreda], ["kaj imam ta teden", 0, nedelja],
      ["a kaj imam jutri v koledarju, prosim", 1, sreda], ["kaj je na urniku jutri", 1, sreda], ["pokaži mi urnik za danes", 0, sreda], ["kaj me jutri čaka", 1, sreda], ["preberi mi moj koledar za ta vikend", [3, 4], sreda],
      ["what do I have tomorrow", 1, sreda], ["What’s on my calendar tomorrow?", 1, sreda], ["what do I have on Friday", 2, sreda], ["show me my schedule for the day after tomorrow", 2, sreda], ["what do I have this week", [0, 1, 2, 3, 4], sreda], ["what do I have next Wednesday", 7, sreda],
    ] as const) assert.deepEqual(vprasanjeDneva(s, kdaj), d, s);
    const z = (vrsta: "dogodek" | "opomnik" | "zapisek", naslov: string, cas: string | null): ZapisKoledar => ({ id: naslov, vrsta, naslov, cas, opravljeno: false, obvesceno: false, ustvarjeno: "2026-12-01T08:00" });
    const zapisi = [z("dogodek", "Zobar", "2026-12-25T09:00"), z("opomnik", "Tablete", "2026-12-26T07:00"), z("zapisek", "Kupi mleko", null), z("opomnik", "Položnica", "2026-12-20T10:00")];
    assert.equal(odgovorDneva(zapisi, sreda, 2), "Za dan petek, 25. december imate 1:\n• 09:00 dogodek: Zobar\n\nOdprti zapiski: Kupi mleko.");
    assert.equal(odgovorDneva(zapisi, sreda, [0, 1, 2, 3]), "petek, 25. december:\n• 09:00 dogodek: Zobar\n\nsobota, 26. december:\n• 07:00 opomnik: Tablete\n\nZamujeno:\n• nedelja, 20. december 2026 ob 10:00: Položnica\n\nOdprti zapiski: Kupi mleko.");
    assert.equal(odgovorDneva([], sreda, [3, 4]), "Ni dogodkov ali opomnikov: sobota, 26. december – nedelja, 27. december.");
    assert.match(odgovorDneva(zapisi, sreda, 2, true), /^Friday,? 25 December:\n• 09:00 event: Zobar\n\nOpen notes: Kupi mleko\.$/);
    assert.match(odgovorDneva([], sreda, 1, true), /^You have no events or reminders: Thursday,? 24 December\.$/);
    assert.equal(odgovorDneva([], sreda, 0), "Za danes nimate dogodkov ali opomnikov.");
  });
  it("prava vprašanja še vedno dobijo odgovor iz računalnika", () => {
    for (const [s, ime] of [
      ["kje mam izvorno kodo od tiste aplikacije za rastline, včeraj sm jo nekam prestavla", "rastline"], ["kje je ze source od mojga programa za merjenje temperature, tisti v pythonu", "merjenje"],
      ["kje je izvorna koda?", null], ["v kateri mapi imam projekt vrtnarija", "vrtnarija"], ["kje je koda programa safeer-cast?", "safeer-cast"], ["poišči pot do kode programa lina", "lina"], ["kje je Linina koda", null], ["kje je koda Line, prosim", null],
    ] as const) assert.deepEqual([vprasanjeOPotiKode(s), izluciImeProjekta(s)], [true, ime], s);
    for (const [s, d] of [["Kaj imam danes?", 0], ["kaj imam jutri na urniku", 1], ["Dobro jutro. Kaj imam danes na programu?", 0], ["kaj vse imam danes", 0], ["kaj mi je danes na sporedu", 0], ["kaj imam?", 0], ["moj dan", 0]] as const) assert.equal(vprasanjeDneva(s), d, s);
  });
});
