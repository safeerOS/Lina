/**
 * S7 (a), lastnik 14. 12. 2026: zasebno pravilo velja tudi za zive klice tajnice. Ob vklopljenem pravilu besedilo klica ne gre v
 * oblak (parafraza in razumevanje prek klicKlica, stavek narocila, govor xAI); izjema je samo izrecna nastavitev klicTajniceVOblak.
 * Lazen fetch, izmisljeni kljuci, brez omrezja. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { NASTAVITVE_IZBIRE } from "./izbira-mozganov.server.ts";
import { saveBrain } from "./keys.server.ts";
import { speakAudio } from "./llm.server.ts";
import { glasNaVoljo, nastaviSintezoZaPreizkus, sintezaZaBranje } from "./glas.server.ts";
import { govorZaBesedilo } from "./glas-pogovor.server.ts";
import { pravaOdvisnost } from "./live/vstop.server.ts";
import { pocistiStavkeNarocila } from "./narocilo-stavek.ts";
import { pocistiZavrnjeneStavke, pripraviStavekNarocila } from "./narocilo-stavek.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { klicKlica } from "./preklop-ponudnikov.server.ts";
import type { CallSession } from "./types.ts";

const praviFetch = globalThis.fetch;
let zahtevki: string[] = [];
let mape: string[] = [];
const okolje = { xai: process.env.XAI_API_KEY, data: process.env.LINA_DATA };

beforeEach(() => {
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  zahtevki = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = new URL(String(url instanceof Request ? url.url : url));
    zahtevki.push(u.hostname);
    if (u.hostname === "api.x.ai") return new Response(new Uint8Array(64), { headers: { "content-type": "audio/mpeg" } });
    return Response.json({ candidates: [{ content: { parts: [{ text: "Naročate dve mizi iz materiala hrast." }] }, finishReason: "STOP" }] });
  }) as typeof fetch;
});
afterEach(async () => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  nastaviSintezoZaPreizkus(null);
  pocistiStavkeNarocila();
  pocistiZavrnjeneStavke();
  for (const [k, v] of [["XAI_API_KEY", okolje.xai], ["LINA_DATA", okolje.data]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  for (const m of mape) await rm(m, { recursive: true, force: true });
  mape = [];
});

async function pripravi(nastavitve: Record<string, unknown>): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-s7-klici-"));
  mape.push(dir);
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await saveBrain({ provider: "gemini", model: "gemini-3-flash", key: "AIzaIzmisljenKljucGemini0714" }, token, dir);
  await writeFile(path.join(dir, NASTAVITVE_IZBIRE), JSON.stringify({ samodejno: true, prvi: {}, ...nastavitve }));
  zahtevki = [];
  return dir;
}

const klicMize = { order: { customerName: "ni podatka", phone: "", productName: null, materialName: null, requestedProduct: "miza", requestedMaterial: "hrast", quantity: 2, notes: "", deadline: "petka" }, stik: { ime: "Ana Primer" } } as unknown as CallSession;

describe("S7 (a): zivi klici tajnice ob zasebnem pravilu", () => {
  it("klicKlica (parafraza, razumevanje): 0 zahtevkov v oblak, posten razlog", async () => {
    const dir = await pripravi({ zasebnoLokalno: true });
    const r = await klicKlica(dir, { text: "Klicatelj Ana Primer naroca dve mizi.", system: "s", maxTokens: 60 });
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.sporocilo, /Zasebno pravilo/);
    assert.deepEqual(zahtevki, []);
  });
  it("stavek narocila: model se ne poklice, ostane oblika iz kode", async () => {
    const dir = await pripravi({ zasebnoLokalno: true });
    const izid = await pripraviStavekNarocila(klicMize, dir);
    assert.notEqual(izid, "uporabljen");
    assert.deepEqual(zahtevki, []);
  });
  it("govor xAI: besedilo ne gre v oblak (ostane lokalni glas)", async () => {
    const dir = await pripravi({ zasebnoLokalno: true });
    process.env.XAI_API_KEY = "xai-izmisljen-kljuc-0714";
    assert.equal(await speakAudio("Naročate dve mizi.", dir), null);
    assert.deepEqual(zahtevki, []);
  });
  it("brez pravila, z izrecno izjemo klicTajniceVOblak in v nacinu »vprasaj« (klicev ne zadeva) gre klic kot doslej", async () => {
    for (const n of [{}, { zasebnoLokalno: true, klicTajniceVOblak: true }, { vprasajZasebno: true }]) {
      const dir = await pripravi(n);
      process.env.XAI_API_KEY = "xai-izmisljen-kljuc-0714";
      assert.equal((await klicKlica(dir, { text: "x", system: "s", maxTokens: 60 })).ok, true, JSON.stringify(n));
      assert.notEqual(await speakAudio("Naročate dve mizi.", dir), null, JSON.stringify(n));
      assert.deepEqual(zahtevki, ["generativelanguage.googleapis.com", "api.x.ai"], JSON.stringify(n));
    }
  });
});

describe("S7 (a): klicni motor (Vertex Live, glas Vertex) ob zasebnem pravilu", () => {
  async function zVertex(nastavitve: Record<string, unknown>): Promise<{ dir: string; token: string }> {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-s7-live-"));
    mape.push(dir);
    process.env.LINA_DATA = dir;
    const token = await setupOwner("geslo-test-1234", dir);
    await saveBrain({ provider: "vertex", model: "gemini-3-flash-preview", project: "izmisljen-projekt" }, token, dir);
    await writeFile(path.join(dir, NASTAVITVE_IZBIRE), JSON.stringify({ samodejno: true, prvi: {}, ...nastavitve }));
    zahtevki = [];
    return { dir, token };
  }
  it("glas za klic ni na voljo (klic ne gre v Live, ampak po poti kode); izjema klicTajniceVOblak ga vrne", async () => {
    nastaviSintezoZaPreizkus(async () => Buffer.alloc(4));
    assert.equal(await glasNaVoljo((await zVertex({ zasebnoLokalno: true })).dir), false);
    assert.equal(await glasNaVoljo((await zVertex({})).dir), true);
    assert.equal(await glasNaVoljo((await zVertex({ zasebnoLokalno: true, klicTajniceVOblak: true })).dir), true);
    assert.equal(await glasNaVoljo((await zVertex({ vprasajZasebno: true })).dir), true, "»vprasaj« klicev ne zadeva");
    // branje zvezka ni klic: izjema za klice ga ne odpre
    assert.equal(typeof (await sintezaZaBranje((await zVertex({ zasebnoLokalno: true, klicTajniceVOblak: true })).dir)), "string");
  });
  it("most Live: nalozi zavrne pred odprtjem povezave", async () => {
    const { dir } = await zVertex({ zasebnoLokalno: true });
    const odv = pravaOdvisnost(dir, { osvezi: async () => true, sprosti: async () => {} } as never, () => {});
    await assert.rejects(odv.nalozi(), /Zasebno pravilo/);
  });
  it("glas odgovora asistentke ne gre v Vertex (ostane glas sistema)", async () => {
    const { dir, token } = await zVertex({ zasebnoLokalno: true });
    assert.deepEqual(await govorZaBesedilo("Termin pri zdravniku je jutri.", token, dir), { ok: false, razlog: "brez-glasu" });
    assert.deepEqual(zahtevki, []);
  });
});

describe("S7: pokvarjena datoteka nastavitev zapre varovala (fail-closed)", () => {
  it("neveljaven JSON, polje ali niz: oblak, klic in Twilio so blokirani; manjkajoča datoteka ne", async () => {
    const { zasebnoBlokiraOblak, zasebnoBlokiraKlic, zavrniTwilioObPravilu } = await import("./izbira-mozganov.server.ts");
    const { mkdtemp, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    for (const vsebina of ["{ne json", "[]", "\"niz\""]) {
      const d = await mkdtemp(path.join(tmpdir(), "lina-s7-pok-"));
      await writeFile(path.join(d, "izbira-mozganov.json"), vsebina);
      assert.deepEqual([await zasebnoBlokiraOblak(d, "gemini"), await zasebnoBlokiraKlic(d, "gemini"), await zavrniTwilioObPravilu(d)], [true, true, true], vsebina);
    }
    const prazna = await mkdtemp(path.join(tmpdir(), "lina-s7-pok-"));
    assert.deepEqual([await zasebnoBlokiraOblak(prazna, "gemini"), await zasebnoBlokiraKlic(prazna, "gemini"), await zavrniTwilioObPravilu(prazna)], [false, false, false]);
  });
});
