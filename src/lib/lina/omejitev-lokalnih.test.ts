/** Centralna omejitev hkratnih zahtevkov na lasten strežnik (Basalt), dinamična meja 1/2/3, viri VRAM in trajne meritve (lažni strežnik). */
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { potrdiMojoNapravo } from "./moje-naprave.server.ts";
import { callProvider, callProviderZOrodji } from "./providers.ts";
import {
  izberiMejo, meritveIzDatoteke, nastaviDajalcaVirov, nastaviMapoZaPreizkus, nastaviMejoZaPreizkus, nastaviNajvecSocasnih,
  nastaviRokDrzanjaZaPreizkus, nvidiaSmiDajalec, pocakajZapis, potrdiMeritve, pozabiPomnilnik, pridobiMesto, razberiNvidiaSmi,
  stanjeOmejitve, zavijTelo, type Meritev, type Viri, type ZapisMeritve,
} from "./omejitev-lokalnih.server.ts";

const m = (k: number, n: number, hitrost: number): Meritev[] => Array.from({ length: n }, () => ({ socasnost: k, ms: 1000, znakov: hitrost * 1000 }));
const VIRI: Viri = { vramProstoMb: 8000, ramProstoMb: 16000 };
const zapis = (k: number, hitrost: number, i: number): ZapisMeritve => ({
  cas: new Date(1_800_000_000_000 + i).toISOString(), model: "x", izvajalnik: "http://127.0.0.1:1", socasnost: k, vramProstoMb: 9000, vramSkupajMb: 16000,
  zetoni: hitrost, znakov: hitrost * 4, hitrostZetonovNaS: hitrost, prviBajtMs: 10, trajanjeMs: 1000, izid: "ok", koda: 200,
});
/** Izmerjena korist: 1 → 10, 2 → 2x7 = 14 (1,4x), 3 → 3x6 = 18 (1,29x proti 2). */
const KORIST = [...[1, 2, 3, 4, 5, 6].map((i) => zapis(1, 10, i)), ...[1, 2, 3, 4, 5, 6].map((i) => zapis(2, 7, 10 + i)), ...[1, 2, 3, 4, 5, 6].map((i) => zapis(3, 6, 20 + i))];

async function novaMapa(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-omejitev-"));
  nastaviMapoZaPreizkus(dir);
  pozabiPomnilnik();
  return dir;
}
const napisiMeritve = (dir: string, z: ZapisMeritve[]) => writeFile(path.join(dir, "omejitev-meritve.jsonl"), z.map((x) => JSON.stringify(x)).join("\n") + "\n");
const meja = async (naslov: string) => { const s = await pridobiMesto(naslov); const meja = stanjeOmejitve(naslov).meja; s.sprosti({ izid: "ok" }); return meja; };

type Scenarij = "ok" | "prekini" | "pocasen";
function streznik(trajanjeMs: number) {
  const st = { aktivnih: 0, najvec: 0, skupaj: 0, scenarij: "ok" as Scenarij };
  const s = http.createServer((q, r) => {
    q.resume();
    st.aktivnih++; st.skupaj++; st.najvec = Math.max(st.najvec, st.aktivnih);
    if (st.scenarij === "prekini") { st.aktivnih--; q.socket.destroy(); return; }
    const t = setTimeout(() => {
      st.aktivnih--;
      r.setHeader("content-type", "application/json");
      r.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 7 } }));
    }, st.scenarij === "pocasen" ? 600 : trajanjeMs);
    r.on("close", () => { clearTimeout(t); if (!r.writableEnded) st.aktivnih--; });
  });
  return new Promise<{ st: typeof st; naslov: string; zapri: () => Promise<void> }>((res) =>
    s.listen(0, "127.0.0.1", () => res({ st, naslov: `http://127.0.0.1:${(s.address() as { port: number }).port}/v1`, zapri: () => new Promise((z) => { s.closeAllConnections(); s.close(() => z()); }) })));
}
const klic = (naslov: string, signal?: AbortSignal) => callProvider({ provider: "custom", naslov, model: "x", key: "", text: "pozdravljen", ...(signal ? { signal } : {}) } as never);
const klicZOrodji = (naslov: string) => callProviderZOrodji({ provider: "custom", naslov, model: "x", key: "" } as never, [{ vloga: "uporabnik", besedilo: "pozdravljen" }], []);

async function zMojimStreznikom<T>(trajanjeMs: number, delo: (s: Awaited<ReturnType<typeof streznik>>, dir: string) => Promise<T>): Promise<T> {
  const dir = await novaMapa();
  const staro = process.env.LINA_DATA;
  process.env.LINA_DATA = dir;
  const s = await streznik(trajanjeMs);
  try {
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniLastniStreznik({ naslov: s.naslov, model: "x" }, token, dir);
    await potrdiMojoNapravo(s.naslov, token, dir);
    return await delo(s, dir);
  } finally {
    await s.zapri();
    if (staro === undefined) delete process.env.LINA_DATA; else process.env.LINA_DATA = staro;
  }
}

describe("izberiMejo (dinamicna vzporednost)", () => {
  it("brez meritev ali virov je meja 1", () => {
    assert.equal(izberiMejo({ najvec: 3, meritve: [], viri: VIRI }), 1);
    assert.equal(izberiMejo({ najvec: 3, meritve: [...m(1, 6, 10), ...m(2, 6, 9)], viri: { vramProstoMb: null, ramProstoMb: null } }), 1);
  });
  it("2 samo ob izmerjeni koristi (>= 1,3x) in dovolj VRAM", () => {
    assert.equal(izberiMejo({ najvec: 3, meritve: [...m(1, 6, 10), ...m(2, 6, 7)], viri: VIRI }), 2);
    assert.equal(izberiMejo({ najvec: 3, meritve: [...m(1, 6, 10), ...m(2, 6, 6)], viri: VIRI }), 1, "samo 1,2x");
    assert.equal(izberiMejo({ najvec: 3, meritve: [...m(1, 6, 10), ...m(2, 6, 7)], viri: { vramProstoMb: 1000, ramProstoMb: 16000 } }), 1, "premalo VRAM");
  });
  it("3 samo ob koristi tretjega zahtevka in zadostnih virih; lastnikov strop velja", () => {
    const vse = [...m(1, 6, 10), ...m(2, 6, 7), ...m(3, 6, 6)];
    assert.equal(izberiMejo({ najvec: 3, meritve: vse, viri: VIRI }), 3);
    assert.equal(izberiMejo({ najvec: 2, meritve: vse, viri: VIRI }), 2);
    assert.equal(izberiMejo({ najvec: 3, meritve: vse, viri: { vramProstoMb: 3000, ramProstoMb: 16000 } }), 2);
    assert.equal(izberiMejo({ najvec: 1, meritve: vse, viri: VIRI }), 1);
  });
});

describe("vir VRAM (nvidia-smi)", () => {
  it("razbere izpis; pri vec GPU vzame najmanjsi prosti; neveljavno = null", () => {
    assert.deepEqual(razberiNvidiaSmi("15234, 16303\n"), { vramProstoMb: 15234, vramSkupajMb: 16303 });
    assert.deepEqual(razberiNvidiaSmi("9000, 16303\n2000, 16303\n"), { vramProstoMb: 2000, vramSkupajMb: 16303 });
    for (const slab of ["", "N/A, 16303", "20000, 16303", "abc", "1,2,3", "-5, 100"]) assert.equal(razberiNvidiaSmi(slab), null, slab);
  });
  it("dajalec uporabi izpis gonilnika (ne racuna iz porabe procesa) in zavrne neveljaven izpis", async () => {
    const klici: string[][] = [];
    const v = await nvidiaSmiDajalec(async (u, a) => { klici.push([u, ...a]); return "3100, 16303\n"; })();
    assert.equal(v.vramProstoMb, 3100);
    assert.equal(v.vramSkupajMb, 16303);
    assert.ok(typeof v.cas === "number" && Date.now() - v.cas < 2000);
    assert.deepEqual(klici[0]!.slice(0, 2), ["nvidia-smi", "--query-gpu=memory.free,memory.total"]);
    await assert.rejects(nvidiaSmiDajalec(async () => "garbage")());
    await assert.rejects(nvidiaSmiDajalec(async () => { throw new Error("ni gonilnika"); })());
  });
});

describe("strop, potrditev meritev in svezi viri", () => {
  afterEach(async () => { await pocakajZapis(); nastaviMejoZaPreizkus(null); nastaviDajalcaVirov(null); nastaviRokDrzanjaZaPreizkus(10 * 60_000); pozabiPomnilnik(); nastaviMapoZaPreizkus(null); });
  const NASLOV = "http://127.0.0.1:9/v1";
  const sveze = (v: Partial<Viri>) => async (): Promise<Viri> => ({ vramProstoMb: 9000, ramProstoMb: 16000, vramSkupajMb: 16000, cas: Date.now(), ...v });

  it("privzeto je meja 1, tudi ob odlicnih meritvah in virih", async () => {
    const dir = await novaMapa();
    await napisiMeritve(dir, KORIST);
    nastaviDajalcaVirov(sveze({}));
    assert.equal(await meja(NASLOV), 1);
  });
  it("strop 2/3 je shranjen, a NEDOSTOPEN do potrditve meritev; nato velja", async () => {
    const dir = await novaMapa();
    await napisiMeritve(dir, KORIST);
    nastaviDajalcaVirov(sveze({}));
    await nastaviNajvecSocasnih(3);
    assert.equal(await meja(NASLOV), 1, "brez potrditve");
    await potrdiMeritve(true);
    pozabiPomnilnik();
    assert.equal(await meja(NASLOV), 3, "s potrditvijo in svezimi viri");
    await nastaviNajvecSocasnih(2);
    assert.equal(await meja("http://127.0.0.1:10/v1"), 2, "strop 2");
    await potrdiMeritve(false);
    assert.equal(await meja("http://127.0.0.1:11/v1"), 1, "preklic potrditve");
    await assert.rejects(nastaviNajvecSocasnih(4));
    await assert.rejects(nastaviNajvecSocasnih(0));
  });
  it("brez vira, odpoved, zastarel ali neveljaven vir: meja ne naraste", async () => {
    const dir = await novaMapa();
    await napisiMeritve(dir, KORIST);
    await nastaviNajvecSocasnih(3);
    await potrdiMeritve(true);
    const primeri: Array<[string, (() => Promise<Viri>) | null]> = [
      ["brez vira", null],
      ["odpoved", async () => { throw new Error("nvidia-smi odpovedal"); }],
      ["zastarel", sveze({ cas: Date.now() - 60_000 })],
      ["brez casa", async () => ({ vramProstoMb: 9000, ramProstoMb: 16000 })],
      ["cas v prihodnosti", sveze({ cas: Date.now() + 60_000 })],
      ["VRAM neznan", sveze({ vramProstoMb: null })],
      ["VRAM negativen", sveze({ vramProstoMb: -5 })],
      ["VRAM NaN", sveze({ vramProstoMb: Number.NaN })],
      ["premalo VRAM", sveze({ vramProstoMb: 1500 })],
    ];
    for (const [ime, f] of primeri) {
      nastaviDajalcaVirov(f);
      pozabiPomnilnik();
      assert.equal(await meja(`http://127.0.0.1:${20 + primeri.findIndex((p) => p[0] === ime)}/v1`), 1, ime);
    }
    nastaviDajalcaVirov(sveze({ vramProstoMb: 3000 }));
    pozabiPomnilnik();
    assert.equal(await meja("http://127.0.0.1:40/v1"), 2, "3000 MB prostega zadostuje za 2, ne za 3");
  });
  it("varovalni rok sprosti zadrzano mesto (telo nikoli ne prebrano)", async () => {
    await novaMapa();
    nastaviMejoZaPreizkus(() => 1);
    nastaviRokDrzanjaZaPreizkus(50);
    const a = await pridobiMesto(NASLOV);
    const b = await Promise.race([pridobiMesto(NASLOV), new Promise<null>((r) => setTimeout(() => r(null), 1000))]);
    assert.ok(b, "po varovalnem roku se mesto sprosti (b je null)");
    b.sprosti({ izid: "ok" });
    a.sprosti({ izid: "ok" });
    await pocakajZapis();
    const vse = await meritveIzDatoteke();
    assert.ok(vse.some((z) => z.izid === "napaka" && /v roku/.test(z.opis ?? "")), JSON.stringify(vse));
  });
});

describe("vrsta, preklic, napake in trajne meritve (lazni streznik)", () => {
  afterEach(async () => { await pocakajZapis(); nastaviMejoZaPreizkus(null); nastaviDajalcaVirov(null); pozabiPomnilnik(); nastaviMapoZaPreizkus(null); });

  it("meja 1 (privzeto): stirje hkratni klici (pogovor in orodja) pridejo na streznik po enega", async () => {
    await zMojimStreznikom(60, async (s) => {
      const r = await Promise.all([klic(s.naslov), klicZOrodji(s.naslov), klic(s.naslov), klicZOrodji(s.naslov)]);
      assert.ok(r.every((x) => x.ok), JSON.stringify(r));
      assert.equal(s.st.skupaj, 4);
      assert.equal(s.st.najvec, 1, "streznik je videl vec hkratnih zahtevkov");
      assert.equal(stanjeOmejitve(s.naslov).dejavnih, 0);
    });
  });
  it("meja 2: najvec dva hkrati", async () => {
    nastaviMejoZaPreizkus(() => 2);
    await zMojimStreznikom(60, async (s) => {
      const r = await Promise.all([1, 2, 3, 4, 5].map(() => klic(s.naslov)));
      assert.ok(r.every((x) => x.ok));
      assert.equal(s.st.najvec, 2);
    });
  });
  it("napaka strežnika (prekinjena povezava) sprosti mesto; naslednji klic uspe", async () => {
    await zMojimStreznikom(30, async (s) => {
      s.st.scenarij = "prekini";
      const slab = await klic(s.naslov);
      assert.equal(slab.ok, false);
      assert.equal(stanjeOmejitve(s.naslov).dejavnih, 0, "mesto ostalo zasedeno po napaki");
      s.st.scenarij = "ok";
      assert.equal((await klic(s.naslov)).ok, true);
      await pocakajZapis();
      const z = await meritveIzDatoteke();
      assert.deepEqual(z.map((x) => x.izid), ["napaka", "ok"]);
    });
  });
  it("preklic klica med izvajanjem sprosti mesto in je zabelezen kot preklic", async () => {
    await zMojimStreznikom(30, async (s) => {
      s.st.scenarij = "pocasen";
      const ac = new AbortController();
      const p = klic(s.naslov, ac.signal);
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(stanjeOmejitve(s.naslov).dejavnih, 1);
      ac.abort();
      assert.equal((await p).ok, false);
      assert.equal(stanjeOmejitve(s.naslov).dejavnih, 0);
      s.st.scenarij = "ok";
      assert.equal((await klic(s.naslov)).ok, true);
      await pocakajZapis();
      assert.equal((await meritveIzDatoteke())[0]!.izid, "preklic");
    });
  });
  it("prekinjen klic v vrsti zapusti vrsto in ne zasede mesta", async () => {
    await novaMapa();
    nastaviMejoZaPreizkus(() => 1);
    const naslov = "http://127.0.0.1:9/v1";
    const a = await pridobiMesto(naslov);
    const ac = new AbortController();
    const caka = pridobiMesto(naslov, { signal: ac.signal });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(stanjeOmejitve(naslov).cakajo, 1);
    ac.abort(new Error("stop"));
    await assert.rejects(caka, /stop/);
    assert.equal(stanjeOmejitve(naslov).cakajo, 0);
    a.sprosti({ izid: "preklic" });
    assert.equal(stanjeOmejitve(naslov).dejavnih, 0);
  });
  it("razlicna streznika se ne blokirata", async () => {
    await novaMapa();
    nastaviMejoZaPreizkus(() => 1);
    const a = await pridobiMesto("http://127.0.0.1:9001/v1");
    const b = await Promise.race([pridobiMesto("http://127.0.0.1:9002/v1"), new Promise<null>((r) => setTimeout(() => r(null), 200))]);
    assert.ok(b);
    a.sprosti({ izid: "ok" }); b?.sprosti({ izid: "ok" });
  });
  it("meritve se trajno zapisejo (polja), so 0600, preživijo ponovni zagon in pokvarjena vrstica jih ne podre", async () => {
    await zMojimStreznikom(40, async (s, dir) => {
      assert.equal((await klic(s.naslov)).ok, true);
      await pocakajZapis();
      const pot = path.join(dir, "omejitev-meritve.jsonl");
      assert.equal((await stat(pot)).mode & 0o777, 0o600);
      const z = JSON.parse((await readFile(pot, "utf8")).trim().split("\n")[0]!) as ZapisMeritve;
      assert.equal(z.model, "x", JSON.stringify(z));
      assert.equal(z.izvajalnik, new URL(s.naslov).origin);
      assert.equal(z.socasnost, 1);
      assert.equal(z.izid, "ok");
      assert.equal(z.koda, 200);
      assert.equal(z.zetoni, 7, "usage.completion_tokens");
      assert.ok(z.trajanjeMs >= 30 && z.prviBajtMs !== null && z.prviBajtMs >= 0);
      assert.ok(z.hitrostZetonovNaS !== null && z.hitrostZetonovNaS > 0);
      assert.ok(!Number.isNaN(Date.parse(z.cas)));
      assert.ok("vramProstoMb" in z && "vramSkupajMb" in z);
      await writeFile(pot, (await readFile(pot, "utf8")) + "{pokvarjeno\n");
      pozabiPomnilnik();
      const po = await meritveIzDatoteke();
      assert.equal(po.length, 1, "pokvarjena vrstica se preskoci, veljavna ostane");
      assert.equal(po[0]!.zetoni, 7);
    });
  });
  it("zapisana meritev vpliva na mejo po ponovnem zagonu (viri svezi, strop potrjen)", async () => {
    const dir = await novaMapa();
    await napisiMeritve(dir, KORIST);
    await nastaviNajvecSocasnih(2);
    await potrdiMeritve(true);
    nastaviDajalcaVirov(async () => ({ vramProstoMb: 9000, ramProstoMb: 16000, vramSkupajMb: 16000, cas: Date.now() }));
    pozabiPomnilnik();
    assert.equal(await (async () => { const s = await pridobiMesto("http://127.0.0.1:77/v1"); const j = stanjeOmejitve("http://127.0.0.1:77/v1").meja; s.sprosti({ izid: "ok" }); return j; })(), 2);
  });
  it("preklic branja telesa (cancel) sprosti mesto in je zabelezen kot preklic", async () => {
    await novaMapa();
    nastaviMejoZaPreizkus(() => 1);
    const naslov = "http://127.0.0.1:55/v1";
    const mesto = await pridobiMesto(naslov);
    let zaprto = false;
    const neskoncno = new ReadableStream<Uint8Array>({ pull: (c) => new Promise<void>((r) => setTimeout(() => { if (!zaprto) c.enqueue(new TextEncoder().encode("x")); r(); }, 5)), cancel: () => { zaprto = true; } });
    const odg = zavijTelo(new Response(neskoncno, { status: 200 }), mesto);
    const bralnik = odg.body!.getReader();
    await bralnik.read();
    assert.equal(stanjeOmejitve(naslov).dejavnih, 1);
    await bralnik.cancel();
    assert.equal(stanjeOmejitve(naslov).dejavnih, 0, "mesto ostalo zasedeno po preklicu branja");
    await pocakajZapis();
    assert.equal((await meritveIzDatoteke()).at(-1)!.izid, "preklic");
  });
});
