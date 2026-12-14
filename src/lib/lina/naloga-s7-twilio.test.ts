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

async function dohodni(izbira: Record<string, unknown>): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-s7-twilio-"));
  mape.push(dir);
  await writeJson(dir, "line.json", { open: true, catalog: formaCatalog(), updatedAt: null });
  await writeJson(dir, "pravila.json", { ...defaultPravila(), prevzem: "vsi" });
  await writeFile(path.join(dir, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {}, ...izbira }));
  process.env.TWILIO_AUTH_TOKEN = SKRIVNOST;
  const pot = "/api/voice/incoming";
  // vsak klic svoj SID: voice.server za isti SID vrne shranjen odgovor (ponovitve Twilia)
  const params = { CallSid: `CA0123456789abcdef0123456789abcd${String(++zap).padStart(2, "0")}`, From: "+38640000000" };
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
  it("privzeto (pravilo vklopljeno) in brez pravila: klic sprejet kot doslej", async () => {
    for (const n of [{ zasebnoLokalno: true }, { sprejemTwilioObZasebnem: false }]) assert.doesNotMatch(await dohodni(n), /<Reject/, JSON.stringify(n));
  });
});
