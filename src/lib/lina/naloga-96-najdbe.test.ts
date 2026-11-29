// NALOGA-96: prave, a v nalogi 87 nepopravljene najdbe (POROCILO-87.md). Vsak preizkus pade brez popravka (rdeci tek v porocilu).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, it } from "node:test";
import { callProvider } from "./providers.ts";
import { lastniZahtevek } from "./lastni-streznik.ts";

const KOREN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const praviFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = praviFetch;
});

describe("R4-13: razlicica openline/android", () => {
  it("versionName je razlicica lupine (0.2.15), versionCode 218 kot telefon v nalogi 82", () => {
    const gradle = readFileSync(path.join(KOREN, "openline/android/app/build.gradle.kts"), "utf8");
    const lupina = JSON.parse(readFileSync(path.join(KOREN, "lupina/package.json"), "utf8")) as { version: string };
    assert.equal(gradle.match(/versionName = "([^"]+)"/)?.[1], lupina.version);
    assert.equal(lupina.version, "0.2.15");
    assert.equal(gradle.match(/versionCode = (\d+)/)?.[1], "218");
  });
});

describe("R3-16a: omniroute.ts se preverja s tsc", () => {
  it("brez @ts-nocheck in brez any", () => {
    const izvor = readFileSync(path.join(KOREN, "src/lib/lina/omniroute.ts"), "utf8");
    assert.doesNotMatch(izvor, /@ts-nocheck/);
    assert.doesNotMatch(izvor, /\bany\b/);
  });
});

describe("R3-16b: vhod lastnega streznika in prehoda ni tiho odrezan na 4000", () => {
  const dolgo = "a".repeat(9000);

  it("lastniZahtevek uposteva najvecVhoda; brez nje ostane 4000", () => {
    const vsebina = (r: { init: RequestInit }) => (JSON.parse(String(r.init.body)) as { messages: Array<{ role: string; content: string }> }).messages.at(-1)!.content;
    assert.equal(vsebina(lastniZahtevek({ naslov: "http://127.0.0.1:11434/v1", model: "m", key: "", text: dolgo, najvecVhoda: 9000 })).length, 9000);
    assert.equal(vsebina(lastniZahtevek({ naslov: "http://127.0.0.1:11434/v1", model: "m", key: "", text: dolgo })).length, 4000);
  });

  function zajemi(telesa: Array<Record<string, unknown>>): typeof fetch {
    return (async (_u: string | URL | Request, init?: RequestInit) => {
      telesa.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  }
  const zadnja = (t: Record<string, unknown>) => (t.messages as Array<{ content: string }>).at(-1)!.content;

  it("callProvider custom z najvecVhoda 9000 poslje vseh 9000 znakov (kontrola: brez meje 4000)", async () => {
    const telesa: Array<Record<string, unknown>> = [];
    globalThis.fetch = zajemi(telesa);
    const r = await callProvider({ provider: "custom", model: "lokalni", key: "", naslov: "http://127.0.0.1:11434/v1", vsebinaKlica: false, text: dolgo, najvecVhoda: 9000 });
    assert.equal(r.ok, true);
    const r2 = await callProvider({ provider: "custom", model: "lokalni", key: "", naslov: "http://127.0.0.1:11434/v1", vsebinaKlica: false, text: dolgo });
    assert.equal(r2.ok, true);
    assert.equal(telesa.length, 2, "oba klica sta sla skozi lazni fetch");
    assert.equal(zadnja(telesa[0]!).length, 9000);
    assert.equal(zadnja(telesa[1]!).length, 4000);
  });

  it("klic prek prehoda OmniRoute uposteva najvecVhoda", async () => {
    const telesa: Array<Record<string, unknown>> = [];
    globalThis.fetch = zajemi(telesa);
    const r = await callProvider({
      provider: "openai", model: "gpt-6-luna", key: "sk-1", vsebinaKlica: false, text: dolgo, najvecVhoda: 9000,
      prehod: { vklop: true, naslov: "http://127.0.0.1:20128/v1", klici: false, kljuc: "k-prehoda" },
    });
    assert.equal(r.ok, true);
    assert.equal(telesa.length, 1, "en klic, prek prehoda");
    assert.equal(zadnja(telesa[0]!).length, 9000);
  });
});
