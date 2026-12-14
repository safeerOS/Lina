/**
 * Lina 0.2.44 S1 (lastnik 14. 12. 2026: »Trenutno se ne zelim prijaviti v google ampak deliti z pomocjo svetovalca; to ne bi smela biti napaka,
 * ce mozgni delujejo«): (a) vrstica tajnice samo, ce racunalnik streze klicem (SIP, Twilio ali glas telefona); (b) Google brez veljavne prijave,
 * ki ga uporabnik ne uporablja, je »ni v uporabi« (odlocitev se shrani, Vertex izven verige in stetja); (c) »Ponudnik ne deluje« steje samo
 * ponudnike v uporabi. Izmisljeni kljuci, brez omrezja.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { zabeleziZdravjePrijave } from "./google-prijava-stanje.ts";
import { stanjeGoogla } from "./kaj-potrebuje-tebe.ts";
import { kajPotrebujeTebe, stanjePovezav } from "./kaj-potrebuje-tebe.server.ts";
import { saveBrain } from "./keys.server.ts";
import { pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { verigaKlica } from "./preklop-ponudnikov.server.ts";
import { nastaviGoogleNeUporabljam } from "./google-ne-uporabljam.server.ts";
import { writeJson } from "./store.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-s1-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const okolje: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const ime of ["LINA_DATA", "OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) okolje[ime] = process.env[ime];
  for (const ime of ["OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) delete process.env[ime];
  pocistiIzlocitve();
  zabeleziZdravjePrijave("neznano");
});
afterEach(() => {
  pocistiIzlocitve();
  zabeleziZdravjePrijave("neznano");
  for (const [ime, v] of Object.entries(okolje)) {
    if (v === undefined) delete process.env[ime];
    else process.env[ime] = v;
  }
});

async function lastnikZVertexom(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await saveBrain({ provider: "gemini", model: "gemini-3.8-flash", key: "AIzaIzmisljenKljucGemini0105xxxxxxxxxx" }, token, dir);
  await saveBrain({ provider: "vertex", model: "gemini-3-flash-preview", project: "izmisljen-projekt" }, token, dir);
  return { dir, token };
}
const vir = async (dir: string, token: string, ime: string) => (await kajPotrebujeTebe(token, dir)).viri.find((v) => v.vir === ime);

describe("S1(a): vrstica tajnice samo, ce racunalnik streze klicem", () => {
  it("brez linije za klice (SIP, Twilio, glas telefona) ni vrstice, tudi ce je Google potekel", async () => {
    const { dir, token } = await lastnikZVertexom();
    zabeleziZdravjePrijave("potekla");
    assert.equal(await vir(dir, token, "tajnica"), undefined);
  });

  it("z vklopljenim glasom telefona ali z Twiliom vrstica je", async () => {
    const { dir, token } = await lastnikZVertexom();
    zabeleziZdravjePrijave("potekla");
    await writeJson(dir, "glas-telefon.json", { vklop: true });
    assert.ok(await vir(dir, token, "tajnica"), "glas telefona vklopljen: tajnica streze klicem");
    await writeJson(dir, "glas-telefon.json", { vklop: false });
    assert.equal(await vir(dir, token, "tajnica"), undefined);
    await writeJson(dir, "twilio.json", { sid: "ACizmisljen", kljucSid: "SKizmisljen" });
    assert.ok(await vir(dir, token, "tajnica"), "Twilio nastavljen");
  });
});

describe("S1(b): Google, ki ga uporabnik ne uporablja", () => {
  it("cista logika: potekla prijava + »ne uporabljam« = ni v uporabi; brez odlocitve ostane napaka", () => {
    assert.equal(stanjeGoogla("potekla", true, true), "ni_v_uporabi");
    assert.equal(stanjeGoogla("manjka", false, true), "ni_v_uporabi");
    assert.equal(stanjeGoogla("potekla", true), "napaka");
    assert.equal(stanjeGoogla("potekla", true, false), "napaka");
  });

  it("odlocitev se shrani; Povezave pokazejo »ni v uporabi«, Vertex je izven verige klica", async () => {
    const { dir, token } = await lastnikZVertexom();
    zabeleziZdravjePrijave("potekla");
    assert.equal((await stanjePovezav(token, dir)).povezave.find((p) => p.id === "google")?.stanje, "napaka");
    assert.ok((await verigaKlica(dir)).some((m) => m.provider === "vertex"));
    await nastaviGoogleNeUporabljam(true, token, dir);
    assert.equal((await stanjePovezav(token, dir)).povezave.find((p) => p.id === "google")?.stanje, "ni_v_uporabi");
    assert.ok(!(await verigaKlica(dir)).some((m) => m.provider === "vertex"), "Vertex ostal v verigi");
    await nastaviGoogleNeUporabljam(false, token, dir);
    assert.equal((await stanjePovezav(token, dir)).povezave.find((p) => p.id === "google")?.stanje, "napaka");
  });

  it("odlocitev ne more nastaviti nihce brez lastnika", async () => {
    const { dir } = await lastnikZVertexom();
    await assert.rejects(() => nastaviGoogleNeUporabljam(true, null, dir));
  });
});

describe("S1(c): »Ponudnik ne deluje« steje samo ponudnike v uporabi", () => {
  it("potekel Google se steje, dokler ga uporabnik ne oznaci kot neuporabljenega; potem vrstica izgine", async () => {
    const { dir, token } = await lastnikZVertexom();
    zabeleziZdravjePrijave("potekla");
    const prej = await vir(dir, token, "preklop");
    assert.ok(prej && "stevilo" in prej && prej.stevilo >= 1, JSON.stringify(prej));
    await nastaviGoogleNeUporabljam(true, token, dir);
    const potem = await vir(dir, token, "preklop");
    assert.ok(potem && "stevilo" in potem && potem.stevilo === 0, JSON.stringify(potem));
    const pov = await vir(dir, token, "povezave");
    assert.ok(pov && "stevilo" in pov && pov.stevilo === 0, "ni_v_uporabi ni napaka povezave: " + JSON.stringify(pov));
  });
});
