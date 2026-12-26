/** F2 pretakanje: osnutek je varen (skrivnost/oznaka cez delce), rep je zadrzan, osnutek nikoli ne ostane kot odgovor. */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { OsnutekPretoka, varenOsnutek } from "./osnutek-pretoka.ts";
import { lastniIzToka } from "./providers.ts";

// topliFetch si zapomni prvi fetch: ena stalna lazna mreza, ki jo vsak test usmeri po svoje (sicer drugi test govori z lazjo prvega)
type Obravnava = (u: string | URL | Request, init?: RequestInit) => Promise<Response>;
let obravnava: Obravnava = async () => { throw new Error("brez obravnave"); };
globalThis.fetch = ((u: string | URL | Request, init?: RequestInit) => obravnava(u, init)) as typeof fetch;
// kljuc ponudnika brez znane oblike: ujame ga samo izrecno skrivanje (ne vzorec)
const KLJUC_PONUDNIKA = "tajni-niz-ponudnika-0042";
const KLJUC = "AIzaSyA1234567890abcdefghijklmnopqrstuv";
const OZNAKA = "[[nic:skrivna-navodila-123]]";
const dolgo = (n: number) => "Lina razlaga in razlaga. ".repeat(n);

describe("osnutek: filter na zbranem besedilu, rep, oznake", () => {
  it("skrivnost, razdeljena na kateri koli tocki, se nikoli ne pokaze (ne cela, ne predpona kljuca)", () => {
    const besedilo = `${dolgo(6)}moj kljuc je ${KLJUC} in to je vse. ${dolgo(6)}`;
    for (let rez = 1; rez < besedilo.length; rez += 1) {
      const o = new OsnutekPretoka();
      const vidno = [o.dodaj(besedilo.slice(0, rez)), o.dodaj(besedilo.slice(rez))];
      for (const v of vidno) assert.doesNotMatch(v, /AIza/, `rez ${rez}`);
    }
  });

  it("skrivnost v majhnih delcih (po 3 znake): na zaslonu nikoli ne AIza, niti ne dela kljuca", () => {
    const besedilo = `${dolgo(5)}kljuc ${KLJUC} ${dolgo(5)}`;
    const o = new OsnutekPretoka();
    for (let i = 0; i < besedilo.length; i += 3) {
      const v = o.dodaj(besedilo.slice(i, i + 3));
      assert.ok(!v.includes("AIza") && !v.includes("1234567890abcdef"), v.slice(-120));
    }
  });

  it("kljuc ponudnika (tocen niz, tudi brez znane oblike) se skrije cez delce", () => {
    const tajno = "tajni-niz-ponudnika-0042";
    const besedilo = `${dolgo(6)}${tajno} ${dolgo(6)}`;
    const o = new OsnutekPretoka([tajno]);
    for (let i = 0; i < besedilo.length; i += 4) assert.ok(!o.dodaj(besedilo.slice(i, i + 4)).includes("tajni-niz"));
  });

  it("oznaka naloge: ne pokaze se niti za trenutek, razdeljena kjer koli; nezakljucena skrije vse od [[", () => {
    const besedilo = `${dolgo(6)}${OZNAKA}${dolgo(6)}`;
    for (let rez = 1; rez < besedilo.length; rez += 1) {
      const o = new OsnutekPretoka();
      for (const v of [o.dodaj(besedilo.slice(0, rez)), o.dodaj(besedilo.slice(rez))]) assert.ok(!v.includes("[[") && !v.includes("skrivna"), `rez ${rez}: ${v.slice(-60)}`);
    }
    assert.ok(!varenOsnutek(`${dolgo(8)}[[nic:nedokoncano`).includes("nedokon"));
  });

  it("Pregled 0250 N14: predpona skrivnosti, daljse od 160 znakov, ne pride v osnutek", () => {
    const skrivnost = Array.from({ length: 300 }, (_, i) => "qwzx"[i % 4]).join("");
    const besedilo = "Tu je odgovor modela. ".repeat(10);
    for (const del of [40, 120, 200, 299]) {
      const v = varenOsnutek(besedilo + skrivnost.slice(0, del), [skrivnost]);
      assert.ok(!v.includes(skrivnost.slice(0, 10)), `predpona ${del}: ${v.slice(-30)}`);
    }
  });

  it("rep je zadrzan (>= 80 znakov), kratek odgovor se se ne pokaze, osnutek raste ko pride vec besedila", () => {
    const o = new OsnutekPretoka();
    assert.equal(o.dodaj("Kratek odgovor."), "");
    const v = o.dodaj(dolgo(20));
    assert.ok(v.length > 0 && v.length <= ("Kratek odgovor." + dolgo(20)).length - 80);
  });
});

describe("lastni streznik: tok se sestavi v navaden odgovor", () => {
  it("delci gredo sproti, sestavljen JSON ima besedilo, konec in porabo", async () => {
    const kosi = [
      'data: {"choices":[{"delta":{"content":"Pozdrav"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"ljen svet"},"finish_reason":"stop"}],"usage":{"total_tokens":7}}\n\n',
      "data: [DONE]\n\n",
    ];
    const tok = new ReadableStream<Uint8Array>({ start(c) { for (const k of kosi) c.enqueue(new TextEncoder().encode(k)); c.close(); } });
    const delci: string[] = [];
    const raw = JSON.parse(await lastniIzToka(new Response(tok), (d) => delci.push(d)));
    assert.deepEqual(delci, ["Pozdrav", "ljen svet"]);
    assert.equal(raw.choices[0].message.content, "Pozdravljen svet");
    assert.equal(raw.choices[0].finish_reason, "stop");
    assert.equal(raw.usage.total_tokens, 7);
  });
});

describe("pogovor s pretakanjem (Gemini, lazen tok)", () => {
  const zagon = async (opravi: (o: { dir: string; token: string; asistentPogovor: typeof import("./asistent-pogovor.server.ts").asistentPogovor; ustaviPogovor: typeof import("./asistent-pogovor.server.ts").ustaviPogovor; osnutekOdgovora: (r: string) => string }) => Promise<void>) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lina-pretok-"));
    const staroDom = process.env.HOME;
    const staroOkolje = process.env.LINA_DATA;
    process.env.HOME = dir;
    try {
      const { setupOwner } = await import("./auth.server.ts");
      const m = await import("./asistent-pogovor.server.ts");
      const { saveBrain } = await import("./keys.server.ts");
      const token = await setupOwner("geslo-pretok-1234", dir);
      process.env.LINA_DATA = dir;
      await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: KLJUC_PONUDNIKA }, token, dir);
      (await import("./povezave.server.ts")).nastaviToplePovezave(false); // topli bazen ima lasten transport: v preizkusu brez njega
      await opravi({ dir, token, asistentPogovor: m.asistentPogovor, ustaviPogovor: m.ustaviPogovor, osnutekOdgovora: m.osnutekOdgovora });
    } finally {
      await new Promise((r) => setTimeout(r, 300)); // ozadna opravila (spomin, ucenje) se dokoncajo na lazni mrezi
      obravnava = async () => { throw new Error("brez omrezja"); };
      process.env.HOME = staroDom;
      if (staroOkolje === undefined) delete process.env.LINA_DATA;
      else process.env.LINA_DATA = staroOkolje;
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  };
  const hitriOdgovor = () => Response.json({ candidates: [{ content: { parts: [{ text: "{}" }] }, finishReason: "STOP" }] });
  const jeTok = (u: string | URL | Request) => String(u instanceof Request ? u.url : u).includes("streamGenerateContent");
  const tikni = () => new Promise<void>((r) => setTimeout(r, 15));
  const dogodek = (besedilo: string, konec = false) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: besedilo }], role: "model" }, ...(konec ? { finishReason: "STOP" } : {}) }] })}\n\n`;
  const lazenTok = (delci: string[], naKoncu: "konec" | "zastoj" | "napaka", kdaj: { zacel: () => void; poDelcu?: (i: number) => void }, signal?: AbortSignal | null) => {
    const enc = new TextEncoder();
    let i = 0;
    return new Response(new ReadableStream<Uint8Array>({
      start(c) {
        const prekini = () => c.error(new DOMException("aborted", "AbortError"));
        if (signal?.aborted) prekini(); else signal?.addEventListener("abort", prekini);
      },
      async pull(c) {
        kdaj.zacel();
        if (i < delci.length) { c.enqueue(enc.encode(dogodek(delci[i]!, naKoncu === "konec" && i === delci.length - 1))); i += 1; await tikni(); kdaj.poDelcu?.(i); return; }
        if (naKoncu === "konec") { c.close(); return; }
        if (naKoncu === "napaka") { c.error(new Error("tok se je prekinil")); return; }
        await new Promise(() => undefined); // zastoj: konca se po prekinitvi
      },
    }), { status: 200, headers: { "content-type": "text/event-stream" } });
  };

  it("med tokom je osnutek viden brez skrivnosti in oznake; po koncu ga ni, odgovor je koncna razlicica", async () => {
    await zagon(async ({ dir, token, asistentPogovor, osnutekOdgovora }) => {
      const besedilo = `${dolgo(8)}kljuc ${KLJUC} ${OZNAKA} ${KLJUC_PONUDNIKA} ${dolgo(8)}`;
      const delci = besedilo.match(/[\s\S]{1,7}/g)!;
      const videni: string[] = [];
      let url = "";
      obravnava = (async (u: string | URL | Request) => {
        if (!jeTok(u)) return hitriOdgovor();
        url = String(u instanceof Request ? u.url : u);
        return lazenTok(delci, "konec", { zacel: () => undefined, poDelcu: () => videni.push(osnutekOdgovora(dir)) });
      }) as Obravnava;
      const izid = await asistentPogovor("Povej nekaj dolgega o Sloveniji", token, dir);
      assert.match(url, /:streamGenerateContent\?alt=sse/);
      assert.ok(videni.some((v) => v.length > 0), "osnutek je tekel sproti");
      for (const v of videni) assert.ok(!v.includes("AIza") && !v.includes("[[") && !v.includes("skrivna-navodila") && !v.includes("tajni-niz"), v.slice(-80));
      assert.equal(osnutekOdgovora(dir), "", "osnutek po koncu ne ostane");
      const { readFile } = await import("node:fs/promises");
      const meritev = JSON.parse((await readFile(path.join(dir, "pretok-meritve.jsonl"), "utf8")).trim().split("\n")[0]!);
      assert.ok(meritev.prviZnakMs >= 0 && meritev.skupajMs >= meritev.prviZnakMs && meritev.znakov > 100 && meritev.provider === "gemini", "meritev casa do prvega znaka");
      assert.deepEqual(Object.keys(meritev).sort(), ["cas", "model", "prekinjeno", "provider", "prviZnakMs", "skupajMs", "znakov"], "brez vsebine");
      assert.equal(izid.zgodovina.at(-1)?.vloga, "lina");
      // clen 2: dnevnik odlocitev razvrstitve (namera + pravilo + dolzina, nikoli vsebina)
      const odl = JSON.parse((await readFile(path.join(dir, "odlocitve-namere.jsonl"), "utf8")).trim().split("\n")[0]!);
      assert.deepEqual(Object.keys(odl).sort(), ["cas", "dolzina", "namera", "pravilo"]);
      assert.equal(odl.namera, "pogovor");
      assert.equal(typeof odl.pravilo, "string");
      assert.equal(odl.dolzina, "Povej nekaj dolgega o Sloveniji".length);
    });
  });

  it("ponudnik ne odgovori s tokom (navaden JSON): odgovor vseeno pride, brez osnutka", async () => {
    await zagon(async ({ dir, token, asistentPogovor, osnutekOdgovora }) => {
      obravnava = (async () => Response.json({ candidates: [{ content: { parts: [{ text: "Navaden odgovor brez toka." }] }, finishReason: "STOP" }] })) as Obravnava;
      const izid = await asistentPogovor("Kratko vprasanje", token, dir);
      assert.match(izid.zgodovina.at(-1)!.besedilo, /Navaden odgovor brez toka\./);
      assert.equal(osnutekOdgovora(dir), "");
    });
  });

  it("prekinitev sredi toka: osnutek izgine, v pogovoru je obvestilo, ne surov osnutek", async () => {
    await zagon(async ({ dir, token, asistentPogovor, ustaviPogovor, osnutekOdgovora }) => {
      let zacel!: () => void;
      const zacetek = new Promise<void>((r) => { zacel = r; });
      obravnava = (async (_u: string | URL | Request, init?: RequestInit) => {
        if (!jeTok(_u)) return hitriOdgovor();
        return lazenTok(Array.from({ length: 30 }, () => "Lina razlaga dolgo in dolgo zdaj. "), "zastoj", { zacel }, init?.signal);
      }) as Obravnava;
      const { pocistiPorabo, posnetekPorabe } = await import("./poraba-modelov.ts");
      pocistiPorabo();
      const delo = asistentPogovor("Povej dolgo zgodbo", token, dir);
      await zacetek;
      for (let i = 0; i < 60 && !osnutekOdgovora(dir); i += 1) await tikni();
      assert.ok(osnutekOdgovora(dir).length > 0, "osnutek je viden pred prekinitvijo");
      await ustaviPogovor(token, dir);
      const izid = await delo;
      // ponudnik zaracuna vhod in prejeti del: prekinjen klic se steje kot ocena (4 znaki = 1 zeton)
      const prekinjen = posnetekPorabe().poModelu.find((z) => z.provider === "gemini" && z.nacin === "pogovor");
      assert.ok(prekinjen && prekinjen.izhod > 0 && prekinjen.vhod > 0, `prekinjen klic ni v porabi: ${JSON.stringify(posnetekPorabe().poModelu)}`);
      assert.equal(osnutekOdgovora(dir), "");
      assert.match(izid.zgodovina.at(-1)!.besedilo, /Ustavljeno|Stopped/);
      const zadnje = izid.zgodovina.at(-1)!.besedilo;
      assert.match(zadnje, /^Lina razl/, "kar je prislo, ostane (brez zadrzanega repa)");
      assert.match(zadnje, /odgovor ni dokončan/, "z opombo, da je nedokoncan");
      assert.doesNotMatch(zadnje, /AIza|\[\[/, "delni odgovor je filtriran");
    });
  });

  it("najdba pregleda 26. 12. 2026: ustavljen osnutek dobi isto preverbo virov kot dokoncan odgovor (prejsnji lastnikov naslov, oznaka brez virov)", async () => {
    await zagon(async ({ dir, token, asistentPogovor, ustaviPogovor, osnutekOdgovora }) => {
      const { klikljiviNaslovi } = await import("./preverba-virov.ts");
      obravnava = (async (u: string | URL | Request) => (jeTok(u) ? lazenTok([dolgo(8)], "konec", { zacel: () => undefined }) : hitriOdgovor())) as Obravnava;
      await asistentPogovor("Moja stran je https://moja-stran.example/a", token, dir);
      const ustavi = async (uvod: string) => {
        obravnava = (async (u: string | URL | Request, init?: RequestInit) => (jeTok(u) ? lazenTok([uvod, ...Array.from({ length: 20 }, () => dolgo(1))], "zastoj", { zacel: () => undefined }, init?.signal) : hitriOdgovor())) as Obravnava;
        const delo = asistentPogovor("Povej dolgo zgodbo", token, dir);
        for (let i = 0; i < 400 && osnutekOdgovora(dir).length < uvod.length + 20; i += 1) await tikni();
        await ustaviPogovor(token, dir);
        return (await delo).zgodovina.at(-1)!;
      };
      const moj = await ustavi("Glej https://moja-stran.example/a in beri. ");
      assert.match(moj.besedilo, /^Glej .*odgovor ni dokončan/s);
      assert.deepEqual(klikljiviNaslovi(moj.besedilo), ["https://moja-stran.example/a"]);
      assert.equal(moj.brezPreverjenihVirov, undefined);
      const izmisljen = await ustavi("Glej https://izmisljeno.example/a in beri. ");
      assert.deepEqual(klikljiviNaslovi(izmisljen.besedilo), []);
      assert.equal(izmisljen.brezPreverjenihVirov, true);
    });
  });

  it("napaka toka sredi odgovora: osnutek ne ostane (ne kot odgovor, ne kot osnutek)", async () => {
    await zagon(async ({ dir, token, asistentPogovor, osnutekOdgovora }) => {
      obravnava = (async (u: string | URL | Request) => !jeTok(u) ? hitriOdgovor() : lazenTok(Array.from({ length: 12 }, () => "Lina razlaga dolgo in dolgo zdaj. "), "napaka", { zacel: () => undefined })) as typeof fetch;
      const izid = await asistentPogovor("Povej nekaj", token, dir).catch(() => null);
      assert.equal(osnutekOdgovora(dir), "");
      const besediloIzida = (izid?.zgodovina?.at(-1)?.besedilo ?? izid?.sporocilo ?? "") as string;
      assert.ok(!besediloIzida.includes("Lina razlaga dolgo in dolgo zdaj. Lina razlaga dolgo in dolgo zdaj. Lina razlaga"), "nepopoln tok ni odgovor");
    });
  });
});
