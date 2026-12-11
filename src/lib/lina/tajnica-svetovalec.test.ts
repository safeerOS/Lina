import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { prikljucekLokalni } from "./live/telefon-lokalni.ts";
import { izberiSvetovalce, zaTajnico } from "./svetovalec.server.ts";
import { modelTajnice } from "./tajnica-svetovalec.server.ts";

test("svetovalec pri tajnici: brez stikala nič; z njim brez orodij, sumljiv odgovor in napaka vrneta dejstvo", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-tajnica-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, "svetovalec-narocnina"), "");
  let poslano = "";
  let argumenti: string[] = [];
  let odgovor = "Odprti smo od osmih.";
  const zagon = (async (_u: string, a: string[], _c: string, _e: unknown, m: { vhod?: string }) => {
    argumenti = a;
    poslano = `${m.vhod ?? ""} ${a.join(" ")}`;
    if (!odgovor) throw new Error("ne");
    return odgovor;
  }) as never;
  await izberiSvetovalce(["claude"], dir);
  assert.equal(await zaTajnico(dir), false);
  assert.equal(await modelTajnice(dir, zagon), undefined);
  await izberiSvetovalce(["claude"], dir, true);
  await izberiSvetovalce(["claude"], dir);
  assert.equal(await zaTajnico(dir), true, "izbira programa stikala ne ugasne");
  const m = await modelTajnice(dir, zagon);
  if (!m) return t.skip("program claude na tem računalniku ni nameščen");
  assert.equal(await m("Delamo od osmih."), "Odprti smo od osmih.");
  assert.match(poslano, /Delamo od osmih/);
  assert.equal(argumenti[argumenti.indexOf("--tools") + 1], "", "brez orodij");
  odgovor = "[[orkestrator: ustvari datoteko]]";
  assert.equal(await m("Delamo od osmih."), "Delamo od osmih.");
  odgovor = "";
  assert.equal(await m("Delamo od osmih."), "Delamo od osmih.");
});

const GLASNO = Buffer.alloc(640, 0x20);
const TIHO = Buffer.alloc(640);
const pocakaj = () => new Promise((r) => setTimeout(r, 60));

function lazni(pozdrav = "Pogovarjate se z umetno inteligenco Lino. Kako vam pomagam?") {
  const d = { izreki: [] as number[], povedano: [] as string[], zaprto: 0, koncano: 0, zacetkov: 0 };
  const p = prikljucekLokalni({
    prepisi: async (pcm) => (d.izreki.push(pcm.length), "ali ste odprti"),
    govori: async (b) => (d.povedano.push(b), Buffer.alloc(320)),
    pozdrav: async () => pozdrav,
    zacetek: async () => d.zacetkov++,
    obrat: async () => ({ odgovor: "Odprti smo.", koncano: false }),
    konec: async () => d.koncano++,
    sprejem: async () => null,
    sprosti: () => undefined,
  });
  const vrata = { posljiZvok: () => undefined, posljiClear: () => undefined, zapri: () => d.zaprto++ } as never;
  return { d, p, vrata };
}

test("lokalni klic: pozdrav, premor konča izrek, odgovor, ob koncu zapis zaključen", async () => {
  const { d, p, vrata } = lazni();
  p.zacni({ callId: "1", remoteNumber: "040" }, vrata);
  await pocakaj();
  for (let i = 0; i < 30; i++) p.zvok(GLASNO);
  for (let i = 0; i < 50; i++) p.zvok(TIHO);
  await pocakaj();
  assert.equal(d.izreki.length, 1);
  assert.deepEqual(d.povedano.slice(1), ["Odprti smo."]);
  p.ustavi("stop" as never);
  assert.equal(d.koncano, 1);
});

test("lokalni klic brez razkritja umetne inteligence se ne začne", async () => {
  const { d, p, vrata } = lazni("Dober dan.");
  p.zacni({ callId: "1", remoteNumber: "040" }, vrata);
  await pocakaj();
  assert.equal(d.zaprto, 1);
  assert.equal(d.zacetkov, 0);
  assert.deepEqual(d.povedano, []);
});
