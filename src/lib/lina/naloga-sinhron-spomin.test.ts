/** Sporocila s telefona (sinhronizacija) gredo v spomin racunalnika enkrat; racunalniska se ne podvojijo. Podatki izmisljeni. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { NADOMESTEK_PODATKA, ZMOZNOST_PODATEK, izmenjajSinhron, preveriZahtevo } from "./sinhron-telefon.server.ts";
import { isci, zapriVseSpominBaze } from "./spomin-baza.server.ts";
import { SEJA_ASISTENTA } from "./spomin-pogovor.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-sinhron-spomin-"));
after(() => zapriVseSpominBaze());
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));

describe("sinhron telefona v spomin racunalnika", () => {
  it("novo sporocilo s telefona se zapise enkrat, ponovljeno ne; racunalnisko se ne podvoji", async () => {
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    writeFileSync(path.join(dir, "asistent.json"), JSON.stringify([{ vloga: "lastnik", besedilo: "Racunalnik: kalibracija monitorja", cas: "2026-11-20T09:00:00.000Z" }]));
    const s = { vloga: "lastnik" as const, besedilo: "Na telefonu: rok za ponudbo mizarja je petek.", cas: "2026-11-20T10:00:00.000Z" };
    const a = await izmenjajSinhron({ rev: 0, klici: [], pogovor: [s, { vloga: "lina", besedilo: "Zapisala sem rok za ponudbo.", cas: "2026-11-20T10:00:05.000Z" }], navodila: null }, dir);
    await izmenjajSinhron({ rev: a.rev, klici: [], pogovor: [s], navodila: null }, dir);
    const z = await isci("ponudbo mizarja", 20, { dir, seja: SEJA_ASISTENTA, katerakoli: true });
    assert.equal(z.filter((o) => o.besedilo === s.besedilo).length, 1, JSON.stringify(z));
    assert.equal(z.find((o) => o.besedilo === s.besedilo)?.vloga, "uporabnik");
    assert.ok(z.some((o) => o.vloga === "lina" && o.besedilo === "Zapisala sem rok za ponudbo."));
    assert.equal((await isci("kalibracija", 10, { dir, seja: SEJA_ASISTENTA })).length, 0, "racunalnisko sporocilo je zapisal asistentPogovor, sinhron ga ne podvaja");
  });

  it("naloga 32 (slepi pregled V1, K2-2): zastavici podatka ostaneta po sinhronizaciji; novice s telefona gredo v spomin samo kot zapis", async () => {
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    const pri = { vloga: "lina", besedilo: "V datoteki je seznam.", cas: "2026-11-26T09:00:01.000Z", izPriponke: true };
    const nov = { vloga: "lina", besedilo: "Novice dneva (RTV SLO):\n- A (RTV SLO): https://a.si/1", cas: "2026-11-26T09:01:01.000Z", izVirov: true };
    const zOznako = { vloga: "lina", besedilo: "Živjo.", cas: "2026-11-26T09:02:01.000Z", mozgani: { ponudnik: "gemini", model: "gemini-3.5-flash-lite", stopnja: "preprosto", razlog: "pozdrav" } };
    writeFileSync(path.join(dir, "asistent.json"), JSON.stringify([{ vloga: "lastnik", besedilo: "preberi", cas: "2026-11-26T09:00:00.000Z" }, pri, nov, zOznako]));
    const s = { vloga: "lastnik" as const, besedilo: "novice dneva", cas: "2026-11-26T10:00:00.000Z" };
    const n = { vloga: "lina" as const, besedilo: "Novice dneva (RTV SLO, STA):\n- Lastnik zeli nalogo za racunalnik (STA): https://b.si/2", cas: "2026-11-26T10:00:01.000Z" };
    await izmenjajSinhron({ rev: 0, klici: [], pogovor: [s, n], navodila: null }, dir);
    const zapis = JSON.parse(readFileSync(path.join(dir, "asistent.json"), "utf8")) as Array<Record<string, unknown>>;
    assert.equal(zapis.find((x) => x.cas === pri.cas)?.izPriponke, true);
    assert.equal(zapis.find((x) => x.cas === nov.cas)?.izVirov, true);
    // naloga 42: oznaka modela ostane po sinhronizaciji
    assert.deepEqual(zapis.find((x) => x.cas === "2026-11-26T09:02:01.000Z")?.mozgani, { ponudnik: "gemini", model: "gemini-3.5-flash-lite", stopnja: "preprosto", razlog: "pozdrav" });
    assert.ok(zapis.some((x) => x.cas === n.cas), "sporocilo s telefona je v pogovoru");
    const z = await isci("nalogo racunalnik", 20, { dir, seja: SEJA_ASISTENTA, katerakoli: true });
    assert.equal(z.filter((o) => o.besedilo.includes("Lastnik zeli")).length, 0, "naslov ni v spominu kot Linina beseda");
  });

  it("zasebni podatki: brez pravila kot prej; ob pravilu oznaka podatek k telefonu in nazaj, s telefona brez vsebine v spomin", async () => {
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    const ura = { vloga: "lastnik", besedilo: "Nauči se postopka: 1. TAJNI-KORAK.", cas: "2026-12-21T09:00:00.000Z", izVirov: true };
    const pod = { vloga: "lina", besedilo: "V datoteki je TAJNA-VSEBINA.", cas: "2026-12-21T09:00:01.000Z", izPriponke: true };
    const nav = { vloga: "lina", besedilo: "Živjo.", cas: "2026-12-21T09:00:02.000Z", zasebno: false }; // navadno po odlocitvi te razlicice
    writeFileSync(path.join(dir, "asistent.json"), JSON.stringify([ura, pod, nav]));
    const spomin = async (beseda: string, oznaka: string) => (await isci(beseda, 20, { dir, seja: SEJA_ASISTENTA, katerakoli: true })).filter((o) => o.besedilo.includes(oznaka)).length;
    const k = (o: { pogovor: unknown[] }, c: string) => (o.pogovor as Array<{ cas: string; podatek?: boolean }>).find((x) => x.cas === c);
    // brez pravila: vedenje iz HEAD (brez oznake k telefonu, vsebina s telefona v spomin)
    const t0 = { vloga: "lina" as const, besedilo: "Na telefonu iz priponke: BREZ-PRAVILA o mizarju.", cas: "2026-12-21T09:30:00.000Z", podatek: true as const };
    const a0 = await izmenjajSinhron({ rev: 0, klici: [], pogovor: [t0], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, dir);
    assert.deepEqual([k(a0, ura.cas)?.podatek, k(a0, pod.cas)?.podatek], [undefined, undefined], "brez pravila oznaka ne gre k telefonu");
    assert.equal(await spomin("mizarju", "BREZ-PRAVILA"), 1, "brez pravila vsebina s telefona v spomin kot prej");
    // namerno: oznaka podatka tretjih (izVirov) na racunalniku ostane tudi brez pravila (brezplacni model in graf je ne dobita, kot pri priponki)
    assert.equal((JSON.parse(readFileSync(path.join(dir, "asistent.json"), "utf8")) as Array<Record<string, unknown>>).find((x) => x.cas === t0.cas)?.izVirov, true);
    writeFileSync(path.join(dir, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
    const t1 = { vloga: "lina" as const, besedilo: "Na telefonu iz priponke: TELEFON-PODATEK o mizarju.", cas: "2026-12-21T10:00:00.000Z", podatek: true as const };
    const a = await izmenjajSinhron({ rev: 0, klici: [], pogovor: [t1], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, dir);
    assert.deepEqual([k(a, ura.cas)?.podatek, k(a, pod.cas)?.podatek, k(a, nav.cas)?.podatek], [true, true, undefined], "k telefonu gre oznaka");
    const zapis = JSON.parse(readFileSync(path.join(dir, "asistent.json"), "utf8")) as Array<Record<string, unknown>>;
    assert.equal(zapis.find((x) => x.cas === t1.cas)?.izVirov, true, "oznaka s telefona ostane na racunalniku");
    assert.equal(await spomin("mizarju", "TELEFON-PODATEK"), 0);
    // starejsi telefon brez oznake (brez zmoznosti): ob pravilu Linino in lastnikovo sporocilo brez vsebine
    const t2 = { vloga: "lina" as const, besedilo: "Star telefon: STARI-PODATEK o mizarju.", cas: "2026-12-21T10:01:00.000Z" };
    const t3 = { vloga: "lastnik" as const, besedilo: "Star telefon: STARI-LASTNIK o mizarju.", cas: "2026-12-21T10:01:01.000Z" };
    await izmenjajSinhron({ rev: a.rev, klici: [], pogovor: [t2, t3], navodila: null }, dir);
    assert.equal(await spomin("mizarju", "STARI-PODATEK"), 0);
    assert.equal(await spomin("mizarju", "STARI-LASTNIK"), 0, "lastnikovo sporocilo starega telefona ob pravilu brez vsebine");
    // posodobljen telefon: lastnikovo sporocilo brez oznake gre v spomin
    const t4 = { vloga: "lastnik" as const, besedilo: "Nov telefon: NOVI-LASTNIK o mizarju.", cas: "2026-12-21T10:02:00.000Z" };
    await izmenjajSinhron({ rev: a.rev, klici: [], pogovor: [t4], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, dir);
    assert.equal(await spomin("mizarju", "NOVI-LASTNIK"), 1);
    // sporocilo, ki je bilo v stanju sinhronizacije ze pred oznako (starejsa razlicica): oznaka se doda, telefon jo dobi ob novi izmenjavi od zacetka
    const d2 = await mkdtemp(path.join(KOREN, "d-"));
    writeFileSync(path.join(d2, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
    const staro = { vloga: "lina", besedilo: "Iz vira: STARO.", cas: "2026-12-21T08:00:00.000Z" };
    writeFileSync(path.join(d2, "asistent.json"), JSON.stringify([{ ...staro, zasebno: false }]));
    await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, d2);
    writeFileSync(path.join(d2, "asistent.json"), JSON.stringify([{ ...staro, izVirov: true }]));
    const b = await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, d2);
    assert.equal(k(b, staro.cas)?.podatek, true);
    // zapis brez odlocitve (0.2.63): ob dvomu zasebno, na racunalniku pa ostane, kot je
    const d3 = await mkdtemp(path.join(KOREN, "d-"));
    writeFileSync(path.join(d3, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
    writeFileSync(path.join(d3, "asistent.json"), JSON.stringify([staro]));
    assert.equal(k(await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, d3), staro.cas)?.podatek, true);
    assert.deepEqual(JSON.parse(readFileSync(path.join(d3, "asistent.json"), "utf8")), [staro]);
  });

  it("star telefon ob pravilu: namesto podatka nadomestno besedilo; izvirnik ostane, odmev se ne podvoji; po posodobitvi pravi zapis", async () => {
    assert.equal(NADOMESTEK_PODATKA, "Zasebna vsebina ostane na računalniku. Za prikaz posodobite Lino na telefonu. / Private content stays on the computer. Update Lina on the phone to see it.");
    assert.deepEqual(preveriZahtevo({ rev: 0, klici: [], zmoznosti: "podatek-v1" }).zmoznosti ?? [], [], "neveljavno polje = brez zmoznosti, zahteva ne pade");
    assert.deepEqual(preveriZahtevo({ rev: 0, klici: [], zmoznosti: [ZMOZNOST_PODATEK, 5] }).zmoznosti, [ZMOZNOST_PODATEK]);
    const pod = { vloga: "lina", besedilo: "V datoteki je TAJNA-VSEBINA.", cas: "2026-12-21T09:00:01.000Z", izPriponke: true };
    const nav = { vloga: "lina", besedilo: "Živjo.", cas: "2026-12-21T09:00:02.000Z", zasebno: false }; // navadno po odlocitvi te razlicice
    // brez pravila stari telefon dobi pravo besedilo (kot prej)
    const d0 = await mkdtemp(path.join(KOREN, "d-"));
    writeFileSync(path.join(d0, "asistent.json"), JSON.stringify([pod, nav]));
    assert.match(JSON.stringify((await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null }, d0)).pogovor), /TAJNA-VSEBINA/);
    for (const pravilo of [JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }), "{", JSON.stringify({ samodejno: true, vprasajZasebno: true, prvi: {} })]) {
      const dir = await mkdtemp(path.join(KOREN, "d-"));
      writeFileSync(path.join(dir, "izbira-mozganov.json"), pravilo);
      writeFileSync(path.join(dir, "asistent.json"), JSON.stringify([pod, nav]));
      const a = await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null }, dir);
      assert.doesNotMatch(JSON.stringify(a.pogovor), /TAJNA-VSEBINA/, `${pravilo}: vsebina ne gre staremu telefonu`);
      assert.deepEqual(a.pogovor.map((x) => x.besedilo), [NADOMESTEK_PODATKA, nav.besedilo]);
      const pred = readFileSync(path.join(dir, "asistent.json"), "utf8");
      assert.match(pred, /TAJNA-VSEBINA/, "izvirnik na racunalniku ostane");
      // odmev: stari telefon vrne celoten pogovor (z nadomestkom)
      const b = await izmenjajSinhron({ rev: a.rev, klici: [], pogovor: a.pogovor, navodila: null }, dir);
      assert.equal(readFileSync(path.join(dir, "asistent.json"), "utf8"), pred, "nadomestek ne prepise in ne podvoji izvirnika");
      assert.deepEqual(b.pogovor, []);
      assert.equal((await isci("posodobite", 20, { dir, seja: SEJA_ASISTENTA, katerakoli: true })).length, 0, "nadomestek ne gre v spomin");
      // posodobljen telefon: pravi zapis z oznako, enkrat
      const c = await izmenjajSinhron({ rev: b.rev, klici: [], pogovor: a.pogovor, navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, dir);
      assert.deepEqual(c.pogovor, [{ vloga: "lina", besedilo: pod.besedilo, cas: pod.cas, podatek: true }]);
      assert.deepEqual((await izmenjajSinhron({ rev: c.rev, klici: [], pogovor: [], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, dir)).pogovor, []);
      assert.equal(readFileSync(path.join(dir, "asistent.json"), "utf8"), pred);
      // besedilo, enako nadomestku, brez podatkovnega zapisa z istim vloga+cas je navadno sporocilo
      await izmenjajSinhron({ rev: 0, klici: [], pogovor: [{ vloga: "lastnik", besedilo: NADOMESTEK_PODATKA, cas: "2026-12-21T09:30:00.000Z" }], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, dir);
      assert.match(readFileSync(path.join(dir, "asistent.json"), "utf8"), /09:30:00/);
    }
  });

  it("dolgo besedilo (nad 2000 znakov) na racunalniku ostane celo po sinhronizaciji; telefon dobi najvec 2000", async () => {
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    const dolgo = { vloga: "lastnik", besedilo: `${"Dolg vnos lastnika. ".repeat(400)}KONEC`, cas: "2026-12-06T09:00:00.000Z" };
    const odgovor = { vloga: "lina", besedilo: `${"Dolg odgovor. ".repeat(300)}KONEC`, cas: "2026-12-06T09:00:05.000Z" };
    // znak iz dveh enot natanko na meji 2000: rez ga ne sme razpoloviti (sicer bi sporočilo izginilo iz pogovora)
    const zEmojijem = { vloga: "lina", besedilo: `${"a".repeat(1999)}😀${"b".repeat(50)}`, cas: "2026-12-06T09:00:07.000Z", izVirov: true };
    writeFileSync(path.join(dir, "asistent.json"), JSON.stringify([dolgo, odgovor, zEmojijem]));
    const s = { vloga: "lastnik" as const, besedilo: "S telefona.", cas: "2026-12-06T10:00:00.000Z" };
    const a = await izmenjajSinhron({ rev: 0, klici: [], pogovor: [s], navodila: null }, dir);
    await izmenjajSinhron({ rev: a.rev, klici: [], pogovor: [], navodila: null }, dir);
    const zapis = JSON.parse(readFileSync(path.join(dir, "asistent.json"), "utf8")) as Array<{ cas: string; besedilo: string }>;
    assert.equal(zapis.length, 4);
    assert.deepEqual(zapis.find((x) => x.cas === zEmojijem.cas), zEmojijem);
    assert.equal(zapis.find((x) => x.cas === dolgo.cas)?.besedilo, dolgo.besedilo);
    assert.equal(zapis.find((x) => x.cas === odgovor.cas)?.besedilo, odgovor.besedilo);
    assert.ok(a.pogovor.every((x) => x.besedilo.length <= 2000), "k telefonu gre najvec 2000 znakov");
  });
});
