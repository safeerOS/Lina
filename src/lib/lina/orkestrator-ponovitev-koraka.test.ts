/**
 * Kratka ponovitev koraka ob motnji ponudnika skozi PRAVI privzeti klic modela orkestratorja (brez omrezja: nadomestni fetch, izmisljen
 * kljuc; premor je vstavljen, da preizkus ne caka). Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { nastaviPridobitevZaPreizkus, pozabiZeton } from "./adc.server.ts";
import { setupOwner } from "./auth.server.ts";
import { NASTAVITVE_IZBIRE, nastaviPonovitevZaPreizkus, pocistiDnevnikIzbire } from "./izbira-mozganov.server.ts";
import { DATOTEKA_JEZIKA } from "./jezik.server.ts";
import { saveBrain } from "./keys.server.ts";
import { pocistiStanjaPorabe, pristejDnevniPorabi, shraniMejoPorabe } from "./meja-porabe.server.ts";
import { nastaviSamoMojeNaprave } from "./moje-naprave.server.ts";
import { nastaviOgrevanjeModelaZaPreizkus, nastaviOgrevanjeZaPreizkus, ogrejZaKlic } from "./ogrevanje-klica.server.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { nastaviMozganeProgramiranja, type OdvisnostiOrkestratorja, type StanjeNaloge, ustaviVseNaloge, ustvariOrkestrator } from "./orkestrator.server.ts";
import { casCakanja } from "./ponovitev-koraka.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { nastaviMapoPorabeZaPreizkus } from "./providers.ts";
import { odpriProjekt, pripniNalogo, samodejnoNadaljuj } from "./projekt.server.ts";
import { izberiSvetovalce } from "./svetovalec.server.ts";

const praviFetch = globalThis.fetch;
const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;
let staroOkolje: string | undefined;
let dir = "";
let zeton = "";
let telesa: string[] = [];
let naslovi: string[] = [];
let premori: number[] = [];
let prebrano: string[] = [];

const orodjeKlic = () => Response.json({ candidates: [{ content: { parts: [{ functionCall: { name: "beri", args: { pot: "a" } } }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 140 } });
const konec = () => Response.json({ candidates: [{ content: { parts: [{ text: "Koncano: a prebran." }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 140 } });
const napaka = (status: number, error: object = {}, headers: Record<string, string> = {}) => () => Response.json({ error: { code: status, ...error } }, { status, headers });
/** Odgovori ponudnika po vrsti; zadnji se ponavlja. */
function odgovori(...r: Array<() => Response>) {
  globalThis.fetch = (async (u: unknown, init?: RequestInit) => {
    naslovi.push(String(u));
    telesa.push(String(init?.body ?? ""));
    return r[Math.min(telesa.length, r.length) - 1]!();
  }) as typeof fetch;
}
const beri: OrodjeOrkestratorja = {
  razred: "branje",
  definicija: { ime: "beri", opis: "beri", parametri: { type: "object", properties: { pot: { type: "string" } } } },
  izvedi: async (a) => (prebrano.push(String(a.pot)), { ok: true, rezultat: `vsebina ${a.pot}` }),
};
const naredi = (dod: OdvisnostiOrkestratorja = {}) => ustvariOrkestrator(dir, { ...brez, orodja: [beri], premor: async (ms) => void premori.push(ms), ...dod });
const tek = async (dod: OdvisnostiOrkestratorja = {}, proracun?: object) => {
  const o = naredi(dod);
  return o.teci((await o.nova({ cilj: "Preberi a.", ...(proracun ? { proracun } : {}) })).id);
};

/** Dogodek za lastnika in zapis na disku povesta isti konec. */
function enakKonec(s: StanjeNaloge, besedilo: string) {
  const disk = JSON.parse(readFileSync(path.join(dir, "orkestrator", `${s.id}.json`), "utf8")) as StanjeNaloge;
  assert.deepEqual([disk.faza, disk.razlog, disk.dogodki.at(-1)!.besedilo, s.dogodki.at(-1)!.besedilo], [s.faza, s.razlog, besedilo, besedilo]);
}

beforeEach(async () => {
  staroOkolje = process.env.LINA_DATA;
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  pocistiDnevnikIzbire();
  pocistiIzlocitve();
  pocistiStanjaPorabe();
  nastaviPonovitevZaPreizkus(0);
  dir = await mkdtemp(path.join(tmpdir(), "lina-ponovitev-koraka-"));
  process.env.LINA_DATA = dir;
  zeton = await setupOwner("geslo-test-1234", dir);
  await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucPonovitev1" }, zeton, dir);
  await writeFile(path.join(dir, NASTAVITVE_IZBIRE), JSON.stringify({ samodejno: true, prvi: {} }));
  telesa = [];
  naslovi = [];
  premori = [];
  prebrano = [];
});
afterEach(async () => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  nastaviPonovitevZaPreizkus(null);
  nastaviMapoPorabeZaPreizkus(null);
  pocistiIzlocitve();
  pocistiStanjaPorabe();
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
});

describe("orkestrator: kratka ponovitev koraka ob motnji ponudnika", { concurrency: 1 }, () => {
  it("503 v drugem krogu, nato uspeh: ista zahteva, premor 2 s, orodje enkrat, naloga koncana", async () => {
    odgovori(orodjeKlic, napaka(503), konec);
    const s = await tek();
    assert.equal(s.faza, "koncano", `${s.razlog}; ${s.odgovor}`);
    assert.deepEqual(premori, [2_000]);
    assert.equal(telesa.length, 3);
    assert.equal(telesa[2], telesa[1], "ponovitev poslje isto zahtevo");
    assert.deepEqual(prebrano, ["a"]);
    assert.equal(s.poraba.klici, 3, "neuspeli poskus je klic modela");
    assert.equal(s.koraki, 2, "ponovitev ni nov korak");
  });

  it("ponovi isti model, ceprav je shranjen drug enako mocan ponudnik", async () => {
    nastaviPridobitevZaPreizkus(async () => ({ token: "ya29.izmisljen-zeton-ponovitev", pretece: Date.now() + 600_000 }));
    try {
      await saveBrain({ provider: "vertex", model: "gemini-3-pro", project: "izmisljen-projekt" }, zeton, dir);
      naslovi = [];
      telesa = [];
      odgovori(orodjeKlic, napaka(503));
      const s = await tek();
      assert.equal(s.faza, "napaka");
      assert.deepEqual([naslovi.length, new Set(naslovi).size], [4, 1], naslovi.join("\n"));
    } finally {
      nastaviPridobitevZaPreizkus(null);
      pozabiZeton();
    }
  });

  it("nadomestek ogrevanja zajame tudi ogrevanje modela: brez njega je klic v ozadju obcasno padel v stevec zgornjega preizkusa", async () => {
    nastaviPridobitevZaPreizkus(async () => ({ token: "ya29.izmisljen-zeton-ponovitev", pretece: Date.now() + 600_000 }));
    let ogrevanj = 0;
    nastaviOgrevanjeModelaZaPreizkus(async () => {
      ogrevanj += 1;
      throw new Error("ogrevanje modela v preizkusu");
    }, true);
    try {
      await saveBrain({ provider: "vertex", model: "gemini-3-pro", project: "izmisljen-projekt" }, zeton, dir);
      await ogrejZaKlic(dir);
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(ogrevanj, 0);
    } finally {
      nastaviOgrevanjeModelaZaPreizkus(null, true);
      nastaviPridobitevZaPreizkus(null);
      pozabiZeton();
    }
  });

  it("dve napaki: premora 2 s in 6 s; tretja napaka konca nalogo brez novega klica", async () => {
    odgovori(orodjeKlic, napaka(502), napaka(429), konec);
    assert.equal((await tek()).faza, "koncano");
    assert.deepEqual(premori, [2_000, 6_000]);
    telesa = [];
    premori = [];
    odgovori(orodjeKlic, napaka(503));
    const s = await tek();
    assert.equal(s.faza, "napaka");
    assert.deepEqual(premori, [2_000, 6_000]);
    assert.equal(telesa.length, 4);
    assert.equal(s.poraba.klici, 4);
  });

  for (const [jezik, vzorec] of [["sl", /Počakam 2 s in poskusim znova \(1 od 2\)/], ["en", /Waiting 2 s, then trying again \(1 of 2\)/]] as const) {
    it(`lastnik med premorom vidi cakanje (${jezik})`, async () => {
      await writeFile(path.join(dir, DATOTEKA_JEZIKA), JSON.stringify({ izbira: jezik }));
      odgovori(orodjeKlic, napaka(503), konec);
      let vidno = "";
      const o = naredi({ premor: async () => { vidno = JSON.stringify((await o.seznam())[0]!.dogodki.filter((d) => d.vrsta === "vmesno")); } });
      await o.teci((await o.nova({ cilj: "Preberi a." })).id);
      assert.match(vidno, vzorec);
    });
  }

  it("cas cakanja ponudnika: kratek velja, predolg ali dnevna kvota pomeni konec brez cakanja", async () => {
    const podrobnosti = { status: "RESOURCE_EXHAUSTED", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "20s" }] };
    odgovori(orodjeKlic, napaka(429, podrobnosti), napaka(503, {}, { "retry-after": "9" }), konec);
    assert.equal((await tek()).faza, "koncano");
    assert.deepEqual(premori, [20_000, 9_000]);
    for (const slaba of [
      napaka(429, {}, { "retry-after": "3600" }),
      napaka(503, {}, { "retry-after": new Date(Date.now() + 3_600_000).toUTCString() }),
      napaka(429, { status: "RESOURCE_EXHAUSTED", details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel" }] }, { retryDelay: "5s" }] }),
    ]) {
      telesa = [];
      premori = [];
      odgovori(orodjeKlic, slaba, konec);
      const s = await tek();
      // kvota ponudnika: konec, ki se samodejno ne nadaljuje (dva zagona ob isti kvoti bi bila zapravljena)
      assert.deepEqual([s.faza, s.razlog, premori, telesa.length], ["ustavljeno", "dnevna-meja", [], 2]);
    }
    assert.equal(casCakanja(new Headers(), "{}"), undefined);
    assert.equal(casCakanja(new Headers({ "retry-after": "kmalu" }), "ni json"), undefined);
  });

  for (const [ime, slaba] of [
    ["potek roka", () => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); }],
    ["dostop", napaka(403)],
    ["dobroimetje", napaka(429, { message: "billing hard limit" })],
    ["prevelik vhod", napaka(413, { message: "context_length_exceeded" })],
    ["napacen model", napaka(404, { status: "NOT_FOUND" })],
    ["napacna zahteva", napaka(400)],
  ] as Array<[string, () => Response]>) {
    it(`brez ponovitve: ${ime}`, async () => {
      odgovori(orodjeKlic, slaba, konec);
      const s = await tek();
      assert.equal(s.faza, "napaka");
      assert.deepEqual([premori, telesa.length], [[], 2]);
    });
  }

  it("prvi krog (zgodovina brez odgovora modela) te ponovitve nima", async () => {
    odgovori(napaka(503));
    assert.equal((await tek()).faza, "napaka");
    assert.deepEqual(premori, []);
  });

  // »Ustavi« s pravim casovnikom; »Ustavi vse« s premorom, ki signala ne uposteva in se nikoli ne konca
  for (const vse of [false, true]) {
    it(`${vse ? "»Ustavi vse«" : "»Ustavi«"} med premorom takoj konca nalogo in noben klic ne gre ven`, { timeout: 20_000 }, async () => {
      odgovori(orodjeKlic, napaka(503), konec);
      const o = naredi({ premor: vse ? () => new Promise<void>(() => undefined) : undefined });
      const id = (await o.nova({ cilj: "Preberi a." })).id;
      const t = o.teci(id);
      const caka = async () => JSON.stringify((await o.seznam())[0]?.dogodki ?? []).includes("poskusim znova");
      for (const rok = Date.now() + 15_000; !(await caka()); await new Promise((r) => setTimeout(r, 5))) assert.ok(Date.now() < rok && (await o.seznam())[0]?.faza !== "napaka", "naloga ne caka na ponovitev");
      const zacetek = Date.now();
      if (vse) assert.equal(await ustaviVseNaloge(dir, o), 1);
      else await o.ustavi(id);
      assert.ok(Date.now() - zacetek < 1_500, "premor se prekine takoj");
      await t;
      const s = (await o.seznam())[0]!;
      assert.deepEqual([s.faza, s.razlog, telesa.length], ["ustavljeno", "preklic", 2]);
    });
  }

  it("izklop izvajanja nalog med premorom: nobenega novega klica", async () => {
    odgovori(orodjeKlic, napaka(503), konec);
    const s = await tek({ premor: async () => writeFile(path.join(dir, "orkestrator-nastavitve.json"), JSON.stringify({ vklopljen: false })) });
    assert.deepEqual([s.faza, s.razlog, telesa.length], ["ustavljeno", "izklopljeno", 2]);
    enakKonec(s, "Ustavljeno: izvajanje nalog je izklopljeno v Nastavitvah.");
    // izklop med zadnjim poskusom (premora ni vec)
    await rm(path.join(dir, "orkestrator-nastavitve.json"));
    telesa = [];
    odgovori(orodjeKlic, napaka(503), napaka(503), () => { writeFileSync(path.join(dir, "orkestrator-nastavitve.json"), JSON.stringify({ vklopljen: false })); return napaka(503)(); });
    const z = await tek();
    assert.deepEqual([z.faza, z.razlog, telesa.length], ["ustavljeno", "izklopljeno", 4]);
  });

  it("dnevna meja, dosezena med premorom, ustavi nalogo pred klicem", async () => {
    nastaviMapoPorabeZaPreizkus(dir);
    await shraniMejoPorabe({ vklop: true, dnevnaMejaZetonov: 100_000 }, zeton, dir);
    odgovori(orodjeKlic, napaka(503), konec);
    const s = await tek({ premor: () => pristejDnevniPorabi("gemini", "gemini-3-pro", 100_000, { dir }) });
    assert.deepEqual([s.razlog, telesa.length], ["dnevna-meja", 2]);
  });

  it("cas naloge: premor, ki ga presega, se ne zacne; po premoru se meja preveri znova", async () => {
    for (const [predNapako, medPremorom, premorov] of [[3 * 60_000 - 1_000, 0, 0], [0, 3 * 60_000, 1]] as const) {
      let ura = 1_800_000_000_000;
      telesa = [];
      premori = [];
      odgovori(orodjeKlic, () => { ura += predNapako; return napaka(503)(); }, konec);
      const s = await tek({ zdaj: () => ura, premor: async (ms) => { premori.push(ms); ura += medPremorom; } }, { rokMs: 60_000 });
      assert.deepEqual([s.faza, s.razlog], ["ustavljeno", "cas"]);
      enakKonec(s, "Ustavljeno: dosezena meja (cas). Ponudnik modela je javil kratko motnjo (napaka 503); za ponovni poskus v meji naloge ni bilo več prostora.");
      assert.deepEqual([premori.length, telesa.length], [premorov, 2]);
      assert.ok(s.casMs >= predNapako + medPremorom, "cas premora steje v cas naloge");
    }
  });

  it("zadnji dovoljeni korak in zetoni: po motnji naloga konca zaradi meje, ne zaradi modela", async () => {
    odgovori(orodjeKlic, orodjeKlic, napaka(503));
    const k = await tek({}, { najvecKorakov: 1 }); // trije krogi po en korak
    assert.deepEqual([k.faza, k.razlog, k.koraki, telesa.length], ["ustavljeno", "koraki", 3, 5]);
    enakKonec(k, "Ustavljeno: dosezena meja (koraki). Ponudnik modela je javil kratko motnjo (napaka 503); meja naloge je bila dosežena ob zadnjem neuspelem poskusu.");
    // zavrzen placan poskus istega koraka porabi zadnje zetone (hitri korak), model naloge nato ni na voljo
    const z = await tek({ klicModela: async () => ({ ok: false, sporocilo: "Ponudnik je zavrnil klic (503).", zavrzeno: [{ vhod: 50_000, izhod: 10, predpomnjeni: 0 }] }) }, { najvecZetonov: 10_000 });
    assert.deepEqual([z.faza, z.razlog], ["ustavljeno", "zetoni"]);
    enakKonec(z, "Ustavljeno: dosezena meja (zetoni). Ponudnik modela je javil kratko motnjo (napaka 503); meja naloge je bila dosežena ob zadnjem neuspelem poskusu.");
    // angleski lastnik: celotno sporocilo v njegovem jeziku
    await writeFile(path.join(dir, DATOTEKA_JEZIKA), JSON.stringify({ izbira: "en" }));
    telesa = [];
    odgovori(orodjeKlic, orodjeKlic, napaka(503));
    enakKonec(await tek({}, { najvecKorakov: 1 }), "Stopped: limit reached (koraki). The model provider reported a short disruption (error 503); the task limit was reached at the last failed attempt.");
  });

  for (const [jezik, odg, vzorec] of [
    ["sl", napaka(429, {}, { "retry-after": "3600" }), /^Ustavljeno: ponudnik modela je dosegel svojo omejitev zahtevkov \(napaka 429\)\. Po njegovem podatku bo spet na voljo čez približno 60 min; takrat nalogo zaženite znova\.$/],
    ["en", napaka(429, {}, { "retry-after": "3600" }), /^Stopped: the model provider hit its request limit \(error 429\)\. It says it will be available again in about 60 min; start the task again then\.$/],
    ["sl", napaka(429, { details: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel" }] }), /^Ustavljeno: ponudnik modela je dosegel svojo omejitev zahtevkov \(napaka 429\)\. Dnevna kvota je porabljena; običajno je spet na voljo naslednji dan\.$/],
    ["en", napaka(429, { details: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel" }] }), /^Stopped: the model provider hit its request limit \(error 429\)\. The daily quota is used up; it is usually available again the next day\.$/],
    ["sl", napaka(503, {}, { "retry-after": String(3 * 24 * 3600) }), /^Ustavljeno: ponudnik modela je dosegel svojo omejitev zahtevkov \(napaka 503\)\. Po njegovem podatku bo spet na voljo šele čez več kot dan; takrat nalogo zaženite znova\.$/],
    ["en", napaka(503, {}, { "retry-after": String(3 * 24 * 3600) }), /^Stopped: the model provider hit its request limit \(error 503\)\. It says it will not be available again for more than a day; start the task again then\.$/],
  ] as const) {
    it(`kvota ponudnika: lastnik izve, kdaj bo spet na voljo (${jezik})`, async () => {
      await writeFile(path.join(dir, DATOTEKA_JEZIKA), JSON.stringify({ izbira: jezik }));
      odgovori(orodjeKlic, odg);
      const s = await tek();
      assert.equal(s.razlog, "dnevna-meja");
      assert.match(s.dogodki.at(-1)!.besedilo, vzorec);
      enakKonec(s, s.dogodki.at(-1)!.besedilo);
    });
  }

  it("kratko cakanje ponudnika ali napaka dostopa z Retry-After nista kvota", async () => {
    const kratko = napaka(503, {}, { "retry-after": "9" });
    odgovori(orodjeKlic, kratko, kratko, kratko);
    let s = await tek();
    assert.deepEqual([s.faza, s.razlog, premori], ["napaka", "napaka", [9_000, 9_000]]);
    premori = [];
    odgovori(orodjeKlic, napaka(403, {}, { "retry-after": "3600" }));
    s = await tek();
    assert.deepEqual([s.faza, s.razlog, premori], ["napaka", "napaka", []]);
  });

  it("napaka dostopa na zadnjem koraku ostane napaka z navodilom za kljuc", async () => {
    odgovori(orodjeKlic, orodjeKlic, napaka(403));
    const s = await tek({}, { najvecKorakov: 1 });
    assert.deepEqual([s.faza, s.razlog], ["napaka", "napaka"]);
    assert.match(s.dogodki.at(-1)!.besedilo, /ključ/);
  });

  it("projekt se po meji ali izklopu ne nadaljuje sam, po porabljenih ponovitvah pa kot doslej", async () => {
    let ura = 1_800_000_000_000;
    const trije = 3 * 60_000;
    for (const [ime, odg, dod, proracun, pricakovano] of [
      ["cas pred premorom", [orodjeKlic, () => { ura += trije - 1_000; return napaka(503)(); }, konec], {}, { rokMs: 60_000 }, { nadaljuj: false, zakaj: "meja" }],
      ["cas med premorom", [orodjeKlic, napaka(503), konec], { premor: async () => { ura += trije; } }, { rokMs: 60_000 }, { nadaljuj: false, zakaj: "meja" }],
      ["koraki", [orodjeKlic, orodjeKlic, napaka(503)], {}, { najvecKorakov: 1 }, { nadaljuj: false, zakaj: "meja" }],
      ["izklop", [orodjeKlic, napaka(503), konec], { premor: async () => writeFile(path.join(dir, "orkestrator-nastavitve.json"), JSON.stringify({ vklopljen: false })) }, {}, { nadaljuj: false, zakaj: "izklopljeno" }],
      ["dnevna kvota ponudnika", [orodjeKlic, napaka(429, { status: "RESOURCE_EXHAUSTED", details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel" }] }] })], {}, {}, { nadaljuj: false, zakaj: "meja" }],
      ["dolgo cakanje ponudnika", [orodjeKlic, napaka(503, {}, { "retry-after": "7200" })], {}, {}, { nadaljuj: false, zakaj: "meja" }],
      ["napaka modela", [orodjeKlic, napaka(503)], {}, {}, { nadaljuj: true, vzrok: "napaka-modela" }],
    ] as Array<[string, Array<() => Response>, OdvisnostiOrkestratorja, object, object]>) {
      await rm(path.join(dir, "orkestrator-nastavitve.json"), { force: true });
      const delo = path.join(dir, `delo-${ime.replaceAll(" ", "-")}`);
      await mkdir(delo);
      telesa = [];
      odgovori(...odg);
      const o = naredi({ zdaj: () => ura, ...dod });
      const p = await odpriProjekt(dir, "Popravi napako v programu", { delovnaMapa: delo, potrdiTakoj: true });
      const { naloga } = await pripniNalogo(dir, p.id, (cilj, projekt) => o.nova({ cilj, projekt, proracun }));
      await o.teci(naloga.id);
      let zagnano = 0;
      const izid = await samodejnoNadaljuj(dir, p.id, { naloge: () => o.seznam(), dovoljeno: async () => true, povej: async () => undefined, zazeni: async () => void zagnano++ });
      assert.deepEqual([izid, zagnano], [pricakovano, ime === "napaka modela" ? 1 : 0], `${ime}: ${(await o.preberi(naloga.id))?.razlog}`);
    }
  });

  it("»Samo moje naprave« in zasebni nacin, vklopljena med premorom, ponovitev ustavita pred omrezjem", async () => {
    for (const vklopi of [
      async () => writeFile(path.join(dir, NASTAVITVE_IZBIRE), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} })),
      async () => { await nastaviSamoMojeNaprave(true, zeton, dir); },
    ]) {
      await writeFile(path.join(dir, NASTAVITVE_IZBIRE), JSON.stringify({ samodejno: true, prvi: {} }));
      telesa = [];
      odgovori(orodjeKlic, napaka(503), konec);
      const s = await tek({ premor: vklopi });
      assert.notEqual(s.faza, "koncano");
      assert.equal(telesa.length, 2);
    }
  });

  it("napaka dostopa ob ponovitvi: nalogo prevzame svetovalec", { skip: process.platform !== "linux" }, async () => {
    const bin = path.join(dir, "bin");
    const pot = process.env.PATH;
    try {
      await mkdir(bin);
      process.env.PATH = bin;
      await writeFile(path.join(bin, "claude"), "#!/bin/sh\necho 'Svetovalec prevzel'\n", { mode: 0o755 });
      await writeFile(path.join(dir, "svetovalec-narocnina"), "");
      await izberiSvetovalce(["claude"], dir);
      await nastaviMozganeProgramiranja("gemini", dir);
      odgovori(orodjeKlic, napaka(503), napaka(401));
      const s = await tek();
      assert.equal(s.faza, "koncano", `${s.razlog}; ${s.odgovor}`);
      assert.match(s.odgovor ?? "", /Svetovalec prevzel/);
      assert.deepEqual([premori, telesa.length], [[2_000], 3]);
    } finally {
      process.env.PATH = pot;
    }
  });

  it("bralno orodje (branje) dobi preusmeritev pred ustavitvijo: 4. klic prebere, 5. ustavi", async () => {
    // preberi_datoteko je razred "branje"; po popravku dobi preusmeritev kot vsa druga orodja
    const beriVec: OrodjeOrkestratorja = {
      razred: "branje",
      definicija: { ime: "beriVec", opis: "beri", parametri: { type: "object", properties: { pot: { type: "string" } } } },
      izvedi: async (a) => (prebrano.push(String(a.pot)), { ok: true, rezultat: `vsebina ${a.pot}` }),
    };
    odgovori(
      () => Response.json({ candidates: [{ content: { parts: [{ functionCall: { name: "beriVec", args: { pot: "x" } } }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 140 } }),
      // 4. klic: preusmeritev strategije (ne ustavi)
      () => Response.json({ candidates: [{ content: { parts: [{ functionCall: { name: "beriVec", args: { pot: "x" } } }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 140 } }),
      // 5. klic: preusmeritev
      () => Response.json({ candidates: [{ content: { parts: [{ functionCall: { name: "beriVec", args: { pot: "x" } } }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 140 } }),
      // 6. klic: preusmeritev
      () => Response.json({ candidates: [{ content: { parts: [{ functionCall: { name: "beriVec", args: { pot: "x" } } }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 140 } }),
      // 7. klic: ustavitev (presekeno)
      () => Response.json({ candidates: [{ content: { parts: [{ functionCall: { name: "beriVec", args: { pot: "x" } } }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 140 } }),
    );
    const o = ustvariOrkestrator(dir, { ...brez, orodja: [beriVec], premor: async (ms) => void premori.push(ms) });
    const s = await o.teci((await o.nova({ cilj: "Preberi x." })).id);
    // preveri, da je bila preusmeritev poslana (ne da bi takoj ustavili)
    const preusmeritve = s.dogodki.filter((d) => d.besedilo.includes("PREUSMERITEV STRATEGIJE"));
    assert.ok(preusmeritve.length >= 1, "preusmeritev mora biti poslana pred ustavitvijo");
    // preveri, da je naloga koncana z razlogom "ponovitev"
    assert.equal(s.faza, "ustavljeno");
    assert.equal(s.razlog, "ponovitev");
  });
});
