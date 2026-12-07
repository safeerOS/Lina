/**
 * Ponudnik NVIDIA (build.nvidia.com; lastnik 7. 12. 2026): samo za asistentko, nikoli za klice tajnice
 * (»Trenutno samo asistenka ker tajnica še ni preverjeno razumevanjem slovenščine«). Lazni ponudnik, brez omrezja.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { activeBrain, checkBrain, kljucLastnika, odstraniKljucAsistentke, preveriAsistentko, saveBrain, shraniKljucAsistentke } from "./keys.server.ts";
import { shraniOmniroute } from "./omniroute.server.ts";
import { verigaKlica } from "./preklop-ponudnikov.server.ts";
import { callProvider, callProviderZOrodji, preizkusiModel, providerRequest, providerRequestZOrodji } from "./providers.ts";
import { zahtevaSeznama } from "./samodejni-model.server.ts";
import { DEFAULT_BRAIN_MODELS, IME_PONUDNIKA, NVIDIA_SAMO_ASISTENTKA, type BrainProvider } from "./types.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-nvidia-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
const KLJUC = "nvapi-izmisljen-test-kljuc-0001";
const OKOLJE = ["OPENROUTER_API_KEY", "XAI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "NVIDIA_API_KEY", "LINA_DATA"];
const shranjeno: Record<string, string | undefined> = {};

async function nova(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  return { dir, token: await setupOwner("geslo-test-1234", dir) };
}

let zahteve: Array<{ url: string; glave: Headers }> = [];
beforeEach(() => {
  zahteve = [];
  for (const ime of OKOLJE) {
    shranjeno[ime] = process.env[ime];
    if (ime !== "LINA_DATA") delete process.env[ime];
  }
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    zahteve.push({ url: String(url), glave: new Headers(init?.headers) });
    return new Response(JSON.stringify({ choices: [{ message: { content: "da" }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  for (const ime of OKOLJE) {
    if (shranjeno[ime] === undefined) delete process.env[ime];
    else process.env[ime] = shranjeno[ime];
  }
});

const GOSTITELJ: Record<Exclude<BrainProvider, "custom">, string> = {
  gemini: "generativelanguage.googleapis.com",
  vertex: "aiplatform.googleapis.com",
  openai: "api.openai.com",
  claude: "api.anthropic.com",
  grok: "api.x.ai",
  openrouter: "openrouter.ai",
  omniroute: "127.0.0.1",
  nvidia: "integrate.api.nvidia.com",
};

describe("NVIDIA: ključ gre samo na integrate.api.nvidia.com", () => {
  it("vsak ponudnik kliče svojega gostitelja (navaden klic in klic z orodji)", () => {
    for (const [p, gostitelj] of Object.entries(GOSTITELJ) as Array<[Exclude<BrainProvider, "custom">, string]>) {
      const skupno = { provider: p, model: "", key: KLJUC, project: "moj-projekt-1" };
      assert.equal(new URL(providerRequest({ ...skupno, text: "zdravo", vsebinaKlica: false }).url).hostname, gostitelj, p);
      assert.equal(new URL(providerRequestZOrodji(skupno, [{ vloga: "uporabnik", besedilo: "zdravo" }], []).url).hostname, gostitelj, `${p} z orodji`);
    }
  });

  it("zahteva NVIDIA: oblika OpenAI, glava Bearer, privzeti model iz lastnikovega primera", () => {
    assert.equal(DEFAULT_BRAIN_MODELS.nvidia, "moonshotai/kimi-k3.1-pro");
    assert.equal(IME_PONUDNIKA.nvidia, "NVIDIA");
    for (const z of [
      providerRequest({ provider: "nvidia", model: "", key: KLJUC, text: "zdravo", vsebinaKlica: false }),
      providerRequestZOrodji({ provider: "nvidia", model: "", key: KLJUC }, [{ vloga: "uporabnik", besedilo: "zdravo" }], []),
    ]) {
      assert.equal(z.url, "https://integrate.api.nvidia.com/v1/chat/completions");
      const glave = new Headers(z.init.headers);
      assert.equal(glave.get("authorization"), `Bearer ${KLJUC}`);
      assert.equal(glave.get("x-api-key"), null);
      const telo = JSON.parse(String(z.init.body)) as { model: string; provider?: unknown };
      assert.equal(telo.model, "moonshotai/kimi-k3.1-pro");
      assert.equal(telo.provider, undefined);
      // lastnikov primer izrecno nastavi stream; Lina bere en odgovor JSON
      assert.equal((telo as { stream?: unknown }).stream, false);
    }
  });

  it("seznam modelov NVIDIA je javen: ključa ne pošljemo", () => {
    assert.deepEqual(zahtevaSeznama("nvidia", KLJUC), { url: "https://integrate.api.nvidia.com/v1/models", headers: {} });
  });
});

describe("NVIDIA: samo asistentka, nikoli klic tajnice", () => {
  it("vsebina klica ne gre v omrežje (privzeto, zvok, preizkus modela, orodja)", async () => {
    await nova();
    const osnova = { provider: "nvidia" as const, model: "", key: KLJUC, text: "zdravo" };
    for (const r of [
      await callProvider(osnova),
      await callProvider({ ...osnova, vsebinaKlica: true }),
      await callProvider({ ...osnova, vsebinaKlica: false, audio: { mime: "audio/wav", data: "AAAA" } as never }),
      await preizkusiModel(osnova),
      await callProviderZOrodji({ provider: "nvidia", model: "", key: KLJUC }, [{ vloga: "uporabnik", besedilo: "zdravo" }], [], { vsebinaKlica: true }),
    ]) {
      assert.deepEqual(r, { ok: false, sporocilo: NVIDIA_SAMO_ASISTENTKA });
    }
    assert.equal(zahteve.length, 0);
  });

  it("pogovor z asistentko gre na NVIDIA", async () => {
    await nova();
    const r = await callProvider({ provider: "nvidia", model: "", key: KLJUC, text: "zdravo", vsebinaKlica: false });
    assert.equal(r.ok, true);
    assert.equal(zahteve.length, 1);
    assert.equal(new URL(zahteve[0].url).hostname, "integrate.api.nvidia.com");
  });

  it("saveBrain (možgani za klice) NVIDIA zavrne; ključ iz okolja se ne uporabi", async () => {
    const { dir, token } = await nova();
    await assert.rejects(saveBrain({ provider: "nvidia", key: KLJUC }, token, dir), new RegExp(NVIDIA_SAMO_ASISTENTKA));
    process.env.NVIDIA_API_KEY = KLJUC;
    assert.equal(await activeBrain(dir), null);
    assert.equal(await kljucLastnika(dir), null);
    // kljuc drugega ponudnika iz okolja ne sme k NVIDIA (veriga envKey se konca z xAI)
    process.env.XAI_API_KEY = "xai-izmisljen-test-kljuc-0003";
    assert.deepEqual(await checkBrain({ provider: "nvidia" }, token, dir), { ok: false, sporocilo: "Ključ ni nastavljen." });
    assert.equal(zahteve.length, 0);
  });

  it("ključ asistentke: zapis samoAsistentka v ponudniki.json, kljuci.json in veriga klica brez NVIDIA", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "openai", key: "sk-izmisljen-test-kljuc-0002" }, token, dir);
    const kliciPrej = await readFile(path.join(dir, "kljuci.json"), "utf8");
    const b = await shraniKljucAsistentke({ provider: "nvidia", key: KLJUC }, token, dir);
    assert.deepEqual(b.pogovor, { provider: "nvidia", model: "moonshotai/kimi-k3.1-pro" });
    assert.equal(b.provider, "openai");
    assert.equal(b.shranjeni?.find((p) => p.provider === "nvidia")?.samoAsistentka, true);
    assert.equal(await readFile(path.join(dir, "kljuci.json"), "utf8"), kliciPrej);
    assert.ok(!(await readFile(path.join(dir, "ponudniki.json"), "utf8")).includes(KLJUC));
    assert.deepEqual((await verigaKlica(dir)).map((m) => m.provider), ["openai"]);
    assert.equal((await activeBrain(dir))?.provider, "openai");
    // odstranitev vrne asistentko na privzeto, OpenRouterjevega zapisa se ne dotakne
    const po = await odstraniKljucAsistentke(token, dir, "nvidia");
    assert.equal(po.pogovor, null);
    assert.equal(po.shranjeni?.some((p) => p.provider === "nvidia"), false);
  });

  it("slepi pregled: soglasje za brezplačne modele OpenRouter se s ključem NVIDIA ne vklopi", async () => {
    const { dir, token } = await nova();
    const b = await shraniKljucAsistentke({ provider: "nvidia", key: KLJUC, soglasje: true }, token, dir);
    assert.notEqual(b.brezplacniModeli, true);
    // model :free pri NVIDIA ne more delovati (stikalo velja samo za OpenRouter): zavrnjen tudi z vklopljenim stikalom
    await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0005", soglasje: true }, token, dir);
    await assert.rejects(shraniKljucAsistentke({ provider: "nvidia", key: KLJUC, model: "google/gemma-4-31b-it:free" }, token, dir), /NVIDIA/);
    // lasten strežnik ali OmniRoute z naslovom NVIDIA ostane lastnikova izbira (pripetje velja za vgrajene ponudnike)
    assert.equal(new URL(providerRequestZOrodji({ provider: "custom", model: "m", key: "", naslov: "https://integrate.api.nvidia.com/v1" }, [{ vloga: "uporabnik", besedilo: "zdravo" }], []).url).hostname, "integrate.api.nvidia.com");
  });

  it("slepi pregled: ročno vpisan nvidia v kljuci.json ne postane možgani za klice", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "openai", key: "sk-izmisljen-test-kljuc-0002" }, token, dir);
    const pot = path.join(dir, "kljuci.json");
    const zapis = JSON.parse(await readFile(pot, "utf8")) as Record<string, unknown>;
    await chmod(pot, 0o600);
    await writeFile(pot, JSON.stringify({ ...zapis, provider: "nvidia", model: "moonshotai/kimi-k3.1-pro" }));
    assert.equal(await activeBrain(dir), null);
  });

  it("slepi pregled: preverba ključa NVIDIA gre naravnost k NVIDIA, ne prek prehoda", async () => {
    const { dir, token } = await nova();
    await shraniOmniroute(token, { vklop: true, naslov: "http://127.0.0.1:20128/v1", klici: false, kljuc: "om-izmisljen-test-kljuc-0004" }, dir);
    zahteve = [];
    const r = await checkBrain({ provider: "nvidia", key: KLJUC }, token, dir);
    assert.equal(r.ok, true);
    assert.deepEqual(zahteve.map((z) => new URL(z.url).hostname), ["integrate.api.nvidia.com"]);
  });

  it("svetovalec: gumb »Preveri« (preveriAsistentko) ob prehodu preveri ključ pri NVIDIA; veriga klica NVIDIA nima tudi brez oznake", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "openai", key: "sk-izmisljen-test-kljuc-0002" }, token, dir);
    await shraniKljucAsistentke({ provider: "nvidia", key: KLJUC }, token, dir);
    await shraniOmniroute(token, { vklop: true, naslov: "http://127.0.0.1:20128/v1", klici: false, kljuc: "om-izmisljen-test-kljuc-0004" }, dir);
    zahteve = [];
    assert.equal((await preveriAsistentko(token, dir)).ok, true);
    assert.deepEqual(zahteve.map((z) => new URL(z.url).hostname), ["integrate.api.nvidia.com"]);
    // zapis brez oznake samoAsistentka (npr. po ročnem posegu) ne sme v verigo klica
    const pot = path.join(dir, "ponudniki.json");
    const p = JSON.parse(await readFile(pot, "utf8")) as { ponudniki: Record<string, Record<string, unknown>> };
    delete p.ponudniki.nvidia.samoAsistentka;
    await chmod(pot, 0o600);
    await writeFile(pot, JSON.stringify(p));
    assert.deepEqual((await verigaKlica(dir)).map((m) => m.provider), ["openai"]);
  });

  it("brez ključa NVIDIA shranjevanje pove, kaj manjka", async () => {
    const { dir, token } = await nova();
    await assert.rejects(shraniKljucAsistentke({ provider: "nvidia" }, token, dir), /Vpišite ključ NVIDIA/);
  });
});
