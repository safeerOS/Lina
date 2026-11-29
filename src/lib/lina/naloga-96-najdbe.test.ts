// NALOGA-96: prave, a v nalogi 87 nepopravljene najdbe (POROCILO-87.md). Vsak preizkus pade brez popravka (rdeci tek v porocilu).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, realpath, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, it } from "node:test";
import { callProvider } from "./providers.ts";
import { lastniZahtevek } from "./lastni-streznik.ts";
import { HRAMBA_KOPIJE_MS, orodjaNaprav, pocistiStareKopije, type IzidLinka, type IzvajalecLinka } from "./naprave-link.server.ts";
import type { KontekstOrodja } from "./orkestrator.ts";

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

describe("R1-12b: zasebne kopije posiljanja (posiljanje/p-*)", () => {
  const NALOGA = "o-0123456789abcdef";
  const NAPRAVE = { ok: true, devices: [{ id: "tel-2", name: "Testni telefon", platform: "phone", kind: "screen", capabilities: ["text", "file"], this: false }] };
  const k: KontekstOrodja = { nalogaId: NALOGA, signal: new AbortController().signal, potrjeno: true };

  async function pripravi(send: IzidLinka) {
    const baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n96-")));
    const dovoljena = path.join(baza, "dovoljena");
    const posiljanje = path.join(baza, "posiljanje");
    await mkdir(dovoljena);
    await writeFile(path.join(dovoljena, "zapis.txt"), "navadno besedilo\n");
    const klici: string[][] = [];
    const izvedi: IzvajalecLinka = async (_p, args) => {
      klici.push(args);
      if (args[0] === "devices") return { koda: 0, stdout: JSON.stringify(NAPRAVE), potekel: false, ni: false };
      if (args[0] === "send") return send;
      throw new Error(`nepricakovan podukaz ${args[0]}`);
    };
    const dovoljenaPot = async (_r: string, p: unknown) => (typeof p === "string" && p.startsWith(dovoljena + path.sep) ? { pot: await realpath(p) } : { napaka: "ni" });
    const o = new Map(orodjaNaprav("/nikjer", dovoljenaPot, { najdi: () => "/lazni/safeerctl", izvedi, jeNalogaLastnika: async (id) => id === NALOGA, jezik: async () => "sl", mapaPosiljanja: () => posiljanje }).map((x) => [x.definicija.ime, x]));
    await o.get("naprave_seznam")!.izvedi({ namen: "seznam" }, { ...k, potrjeno: false });
    const poslji = () => o.get("naprava_poslji_datoteko")!.izvedi({ naprava: "tel-2", ime_naprave: "Testni telefon", pot: path.join(dovoljena, "zapis.txt") }, k) as Promise<{ ok: boolean; napaka?: string }>;
    const kopija = () => klici.filter((a) => a[0] === "send").at(-1)?.[5];
    return { baza, posiljanje, poslji, kopija };
  }

  it("dokoncna zavrnitev Controla (berljiv odgovor z napako): kopija se odstrani takoj", async () => {
    const p = await pripravi({ koda: 1, stdout: JSON.stringify({ ok: false, code: "ni_naprave" }), potekel: false, ni: false });
    assert.equal((await p.poslji()).ok, false);
    const kopija = p.kopija();
    assert.ok(kopija?.startsWith(p.posiljanje + path.sep), String(kopija));
    assert.equal(existsSync(kopija!), false, "kopija po dokoncni napaki ostala");
    assert.equal(existsSync(path.dirname(kopija!)), false);
  });

  it("kontrola: rok in neberljiv odgovor (Control jo morda se ima v vrsti) kopijo pustita", async () => {
    for (const send of [{ koda: null, stdout: "", potekel: true, ni: false }, { koda: 1, stdout: "Segmentation fault", potekel: false, ni: false }]) {
      const p = await pripravi(send);
      assert.equal((await p.poslji()).ok, false);
      assert.equal(existsSync(p.kopija()!), true, JSON.stringify(send));
    }
  });

  it("pocistiStareKopije odstrani samo lastne mape p-XXXXXX, starejse od 25 h; povezave, datoteke in tuja imena ostanejo", async () => {
    assert.equal(HRAMBA_KOPIJE_MS, 25 * 3600_000);
    const baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n96-c-")));
    const zdaj = Date.now();
    const staro = new Date(zdaj - 26 * 3600_000);
    const mlado = new Date(zdaj - 24 * 3600_000);
    const tarca = path.join(baza, "tarca");
    await mkdir(tarca);
    await writeFile(path.join(tarca, "lastnikova.txt"), "x");
    for (const [ime, cas] of [["p-Ab12Cd", staro], ["p-Ef34Gh", mlado], ["tuje", staro]] as const) {
      await mkdir(path.join(baza, ime));
      await writeFile(path.join(baza, ime, "a.txt"), "a");
      await utimes(path.join(baza, ime), cas, cas);
    }
    await writeFile(path.join(baza, "p-Ij56Kl"), "datoteka");
    await utimes(path.join(baza, "p-Ij56Kl"), staro, staro);
    await symlink(tarca, path.join(baza, "p-Mn78Op"));
    await utimes(tarca, staro, staro);
    assert.deepEqual(await pocistiStareKopije(baza, zdaj), ["p-Ab12Cd"]);
    for (const ostane of ["p-Ef34Gh", "tuje", "p-Ij56Kl", "p-Mn78Op", "tarca/lastnikova.txt"]) assert.equal(existsSync(path.join(baza, ostane)), true, ostane);
    assert.equal(existsSync(path.join(baza, "p-Ab12Cd")), false);
  });

  it("posiljanje samo pocisti stare lastne kopije prejsnjih neznanih izidov", async () => {
    const p = await pripravi({ koda: 0, stdout: JSON.stringify({ ok: true, id: "tel-2" }), potekel: false, ni: false });
    await mkdir(path.join(p.posiljanje, "p-Qr90St"), { recursive: true });
    const staro = new Date(Date.now() - 26 * 3600_000);
    await utimes(path.join(p.posiljanje, "p-Qr90St"), staro, staro);
    assert.equal((await p.poslji()).ok, true);
    assert.equal(existsSync(path.join(p.posiljanje, "p-Qr90St")), false);
  });
});
