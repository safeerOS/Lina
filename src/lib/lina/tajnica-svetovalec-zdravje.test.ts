/**
 * Lastnik 12. 12. 2026 (»ni logicno«): nastavitve pravijo »Tudi tajnica (klici) uporablja svetovalca« z izbranim Claudom,
 * Domov pa je kazal »Tajnica brez delujoce poti«. Klic z lokalnim glasom in stikalom gre mimo verige modelov
 * (telefon-zagon.server.ts), zato kartica brez verige ne sme trditi, da poti ni. Izmisljeni podatki, brez omrezja.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { kajPotrebujeTebe } from "./kaj-potrebuje-tebe.server.ts";
import { saveBrain } from "./keys.server.ts";
import { izloci, jeIzlocen, pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { verigaKlica } from "./preklop-ponudnikov.server.ts";
import { zabeleziZdravjePrijave } from "./google-prijava-stanje.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-tsz-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const okolje: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const ime of ["LINA_DATA", "LINA_GLAS", "PATH", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) okolje[ime] = process.env[ime];
  pocistiIzlocitve();
  zabeleziZdravjePrijave("neznano");
});
afterEach(() => {
  pocistiIzlocitve();
  for (const [ime, v] of Object.entries(okolje)) {
    if (v === undefined) delete process.env[ime];
    else process.env[ime] = v;
  }
});

/** Lastnik z izlocenim edinim modelom klica, lokalnim glasom in po zelji svetovalcem. */
async function postavi(o: { stikalo: boolean; glas: boolean; svetovalec: boolean }): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  // 0.2.44 S1(a): vrstica tajnice je samo, ce racunalnik streze klicem (tu glas telefona)
  writeFileSync(path.join(dir, "glas-telefon.json"), JSON.stringify({ vklop: true }));
  await saveBrain({ provider: "gemini", model: "gemini-3.8-flash", key: "AIzaIzmisljenKljucGemini0105xxxxxxxxxx" }, token, dir);
  for (const m of await verigaKlica(dir)) if (!jeIzlocen(m)) izloci(m, "kljuc");
  const glas = path.join(dir, "glas");
  if (o.glas) {
    mkdirSync(path.join(glas, "venv/bin"), { recursive: true });
    writeFileSync(path.join(glas, "venv/bin/python"), "");
    writeFileSync(path.join(glas, "sl_SI-artur-medium.onnx"), "");
  }
  process.env.LINA_GLAS = glas;
  if (o.svetovalec) {
    writeFileSync(path.join(dir, "svetovalec-narocnina"), "");
    writeFileSync(path.join(dir, "svetovalec.json"), JSON.stringify({ agenti: ["claude"], tajnica: o.stikalo }));
    const bin = path.join(dir, "bin");
    mkdirSync(bin);
    writeFileSync(path.join(bin, "claude"), "#!/bin/sh\nexit 0\n");
    chmodSync(path.join(bin, "claude"), 0o755);
    process.env.PATH = `${process.env.PATH}${path.delimiter}${bin}`;
  }
  return { dir, token };
}

const tajnica = async (dir: string, token: string) => (await kajPotrebujeTebe(token, dir)).viri.find((v) => v.vir === "tajnica");

describe("kartica »Kaj potrebuje vas«: svetovalec je pot tajnice", () => {
  it("stikalo vklopljeno + lokalni glas + izbran Claude: model klica izlocen, a klic gre prek svetovalca -> brez vrstice", async () => {
    const { dir, token } = await postavi({ stikalo: true, glas: true, svetovalec: true });
    assert.deepEqual(await tajnica(dir, token), { vir: "tajnica", stevilo: 0, najstarejse: null });
  });
  it("stikalo izklopljeno -> prava pot je veriga modelov, izlocena -> »brez delujoce poti«", async () => {
    const { dir, token } = await postavi({ stikalo: false, glas: true, svetovalec: true });
    assert.deepEqual(await tajnica(dir, token), { vir: "tajnica", stevilo: 1, najstarejse: null, pot: "brez" });
  });
  it("brez lokalnega glasu klic ne gre prek svetovalca -> »brez delujoce poti«", async () => {
    const { dir, token } = await postavi({ stikalo: true, glas: false, svetovalec: true });
    assert.deepEqual(await tajnica(dir, token), { vir: "tajnica", stevilo: 1, najstarejse: null, pot: "brez" });
  });
  it("brez izbranega svetovalca -> »brez delujoce poti«", async () => {
    const { dir, token } = await postavi({ stikalo: true, glas: true, svetovalec: false });
    assert.deepEqual(await tajnica(dir, token), { vir: "tajnica", stevilo: 1, najstarejse: null, pot: "brez" });
  });
});
