/**
 * S7, lastnik 14. 12. 2026: Twilio je ob zasebnem pravilu nujni operater (privzeto sprejet). Kdor tega ne sprejme, izklopi
 * sprejemTwilioObZasebnem: Lina klic Twilio zavrne (<Reject/>), preden se kaj izgovori ali razpozna. Brez omrezja.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { formaCatalog } from "./catalog.ts";
import { defaultPravila } from "./pravila.server.ts";
import { writeJson } from "./store.server.ts";
import { handleVoiceRequest, pocakajOzadjeKlicev, ustaviCiscenjeOpravil } from "./voice.server.ts";

const IZVOR = "https://lina.primer";
const SKRIVNOST = "twilio-zeton-preizkusa";
const mape: string[] = [];
let zap = 0;
afterEach(async () => {
  await pocakajOzadjeKlicev();
  ustaviCiscenjeOpravil();
  delete process.env.TWILIO_AUTH_TOKEN;
  while (mape.length) await rm(mape.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
});

async function dohodni(izbira: Record<string, unknown>, pravila: Record<string, unknown> = {}, pot = "/api/voice/incoming", dodatno: Record<string, string> = {}): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-s7-twilio-"));
  mape.push(dir);
  await writeJson(dir, "line.json", { open: true, catalog: formaCatalog(), updatedAt: null });
  await writeJson(dir, "pravila.json", { ...defaultPravila(), prevzem: "vsi", ...pravila });
  await writeFile(path.join(dir, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {}, ...izbira }));
  process.env.TWILIO_AUTH_TOKEN = SKRIVNOST;
  // vsak klic svoj SID: voice.server za isti SID vrne shranjen odgovor (ponovitve Twilia)
  const params = { CallSid: `CA${"c".repeat(30)}${String(++zap).padStart(2, "0")}`, From: "+38640000000", ...dodatno };
  const signed = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k as keyof typeof params], `${IZVOR}${pot}`);
  const r = await handleVoiceRequest(new Request(`${IZVOR}${pot}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": createHmac("sha1", SKRIVNOST).update(signed).digest("base64") },
    body: new URLSearchParams(params).toString(),
  }), dir);
  assert.equal(r.status, 200);
  return r.text();
}

describe("S7: sprejem klicev Twilio ob zasebnem pravilu", { concurrency: 1 }, () => {
  it("sprejem izklopljen: klic Twilio je zavrnjen brez govora in razpoznave", async () => {
    const telo = await dohodni({ zasebnoLokalno: true, sprejemTwilioObZasebnem: false });
    assert.match(telo, /<Reject/);
    assert.doesNotMatch(telo, /<Gather|<Say|<Play|<Connect/);
  });
  it("sprejem izklopljen: zavrnjen tudi v osebnem nacinu, s preusmeritvijo in z zaprto linijo (vse veje pred pogovorom)", async () => {
    for (const p of [{ nacinKlica: "osebna" }, { preusmeritev: "+38640000001", prevezaNaZahtevo: true }, { nacinKlica: "osebna", prevzem: "neodgovorjeni" }]) {
      const telo = await dohodni({ zasebnoLokalno: true, sprejemTwilioObZasebnem: false }, p);
      assert.match(telo, /<Reject/, JSON.stringify(p));
      assert.doesNotMatch(telo, /<Gather|<Say|<Play|<Connect|<Dial/, JSON.stringify(p));
    }
  });
  it("sprejem izklopljen sredi klica (obrat /turn z govorom): Hangup, brez novega zbiranja govora", async () => {
    const telo = await dohodni({ zasebnoLokalno: true, sprejemTwilioObZasebnem: false }, {}, "/api/voice/turn", { SpeechResult: "Dober dan, rad bi narocil vizitke." });
    assert.match(telo, /<Hangup/);
    assert.doesNotMatch(telo, /<Gather|<Say|<Play|<Connect|<Dial/);
  });
  it("privzeto (pravilo vklopljeno) in brez pravila: klic sprejet kot doslej", async () => {
    for (const n of [{ zasebnoLokalno: true }, { sprejemTwilioObZasebnem: false }]) assert.doesNotMatch(await dohodni(n), /<Reject/, JSON.stringify(n));
  });
});

describe("S7: napoved snemanja sledi pravilu (brez snemanja pri Twiliu ni napovedi snemanja)", { concurrency: 1 }, () => {
  it("pravilo vklopljeno: pozdrav ne napove snemanja; brez pravila (kontrola) ga napove", async () => {
    const { t } = await import("./besedila.ts");
    const koren = t("pozdravSnemaZapis").split("{dni}")[0].trim().slice(0, 25);
    const pravila = { nacinKlica: "podjetje", snemanjeVklop: true, snemanjeHrambaDni: 30 };
    assert.ok(koren.length > 5);
    assert.ok(!(await dohodni({ zasebnoLokalno: true }, pravila)).includes(koren), "ob pravilu brez napovedi snemanja");
    assert.ok((await dohodni({}, pravila)).includes(koren), "kontrola: brez pravila napoved snemanja je");
  });
});
