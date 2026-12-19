import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setupOwner } from "./auth.server.ts";
import { jeVeljavenVnosSlack, poveziSlack, posljiSlack, preberiSlack, stanjeSlack, pozabiSlack, type ZahtevaSlack } from "./slack.server.ts";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";

const BOT = "xoxb-1234567890-abcdefghij";
const HOOK = "https://hooks.slack.com/services/T000/B000/abcdefghijkl";

function lazni(): { z: ZahtevaSlack; klici: Array<{ url: string; body?: string }> } {
  const klici: Array<{ url: string; body?: string }> = [];
  const z: ZahtevaSlack = async (url, init) => {
    klici.push({ url, body: init.body });
    if (url.includes("auth.test")) return { status: 200, json: { ok: true, team: "Safeer" } };
    if (url.includes("conversations.list")) return { status: 200, json: { ok: true, channels: [{ id: "C0123456789", name: "splosno" }] } };
    if (url.includes("conversations.history")) return { status: 200, json: { ok: true, messages: [{ ts: "1733400001.000100", user: "U1", text: "novejse" }, { ts: "1733400000.000100", user: "U2", text: `kljuc ${BOT}` }] } };
    if (url.includes("chat.postMessage")) return { status: 200, json: { ok: true, ts: "1733400002.000200" } };
    if (url.startsWith("https://hooks.slack.com/")) return { status: 200, json: null, text: "ok" };
    return { status: 404, json: null };
  };
  return { z, klici };
}

describe("Slack", () => {
  it("prepozna Bot Token in Webhook, zavrne drugo", () => {
    assert.equal(jeVeljavenVnosSlack(BOT)?.nacin, "bot");
    assert.equal(jeVeljavenVnosSlack(HOOK)?.nacin, "webhook");
    assert.equal(jeVeljavenVnosSlack("https://evil.example/services/T/B/x"), null);
    assert.equal(jeVeljavenVnosSlack("nekaj"), null);
  });

  it("poveze, bere (zakrije skrivnosti), poslje in odklopi", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-slack-"));
    try {
      const token = await setupOwner("geslo-slack-1234", dir);
      const { z, klici } = lazni();
      await assert.rejects(stanjeSlack(null, dir));
      assert.equal((await stanjeSlack(token, dir)).povezan, false);
      const s = await poveziSlack(token, BOT, dir, z);
      assert.deepEqual(s, { povezan: true, nacin: "bot", ekipa: "Safeer" });
      const r = await preberiSlack({ kanal: "#splosno" }, dir, z);
      assert.ok(r.ok);
      if (r.ok) {
        assert.match(r.besedilo, /novejse/);
        assert.ok(!r.besedilo.includes(BOT), "zeton v sporocilu zakrit");
      }
      const p = await posljiSlack({ besedilo: "Pozdrav", kanal: "#splosno" }, dir, z);
      assert.ok(p.ok);
      assert.ok(klici.some((k) => k.url.includes("chat.postMessage") && k.body?.includes("C0123456789")));
      assert.equal((await pozabiSlack(token, dir)).povezan, false);
      assert.equal((await posljiSlack({ besedilo: "x", kanal: "#a" }, dir, z)).ok, false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("webhook poslje, ne bere; naslov webhooka se zakrije v izidih", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-slack-wh-"));
    try {
      const token = await setupOwner("geslo-slack-1234", dir);
      const { z, klici } = lazni();
      await poveziSlack(token, HOOK, dir, z);
      assert.ok((await posljiSlack({ besedilo: "Pozdrav" }, dir, z)).ok);
      assert.ok(klici.some((k) => k.url === HOOK));
      assert.equal((await preberiSlack({ kanal: "#a" }, dir, z)).ok, false);
      assert.ok(!zakrijZnaneSkrivnosti(`url ${HOOK}`).includes("abcdefghijkl"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("prekinitev med posiljanjem: izid ni znan, Lina ne rece »ni uspelo« (Linger: neznan izid se pove, ne ponovi)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-slack-neznano-"));
    try {
      const token = await setupOwner("geslo-slack-1234", dir);
      const { z } = lazni();
      await poveziSlack(token, BOT, dir, z);
      const prekinjeno: ZahtevaSlack = async (url, init) => {
        if (url.includes("chat.postMessage")) throw new Error("fetch failed");
        return z(url, init);
      };
      const r = await posljiSlack({ besedilo: "Pozdrav", kanal: "#splosno" }, dir, prekinjeno);
      if (!r.ok) assert.match(r.napaka, /morda že poslano/);
      else assert.fail("prekinjeno ne sme vrniti ok");
      // glave prejete, telo okrnjeno (json null) ali prehod 502: izid ni znan
      for (const odgovor of [{ status: 200, json: null }, { status: 502, json: null }, { status: 502, json: { ok: false, error: "bad_gateway" } }]) {
        const okrnjeno: ZahtevaSlack = async (url, init) => (url.includes("chat.postMessage") ? odgovor : z(url, init));
        const ro = await posljiSlack({ besedilo: "Pozdrav", kanal: "#splosno" }, dir, okrnjeno);
        if (!ro.ok) assert.match(ro.napaka, /morda že poslano/, `odgovor ${odgovor.status}`);
        else assert.fail("okrnjeno ne sme vrniti ok");
      }
      // povezava zavrnjena PRED oddajo (ECONNREFUSED): znano, nic ni odslo
      const zavrnjenaPovezava: ZahtevaSlack = async (url, init) => {
        if (url.includes("chat.postMessage")) throw new Error("fetch failed", { cause: { code: "ECONNREFUSED" } });
        return z(url, init);
      };
      const rz = await posljiSlack({ besedilo: "Pozdrav", kanal: "#splosno" }, dir, zavrnjenaPovezava);
      if (!rz.ok) assert.doesNotMatch(rz.napaka, /morda že poslano/);
      else assert.fail("zavrnjena povezava ne sme vrniti ok");
      // omrezje nedosegljivo, koda v AggregateError (Node »happy eyeballs«): znano
      const nedosegljivo: ZahtevaSlack = async (url, init) => {
        if (url.includes("chat.postMessage")) throw new Error("fetch failed", { cause: new AggregateError([Object.assign(new Error("x"), { code: "ENETUNREACH" })]) });
        return z(url, init);
      };
      const rn = await posljiSlack({ besedilo: "Pozdrav", kanal: "#splosno" }, dir, nedosegljivo);
      if (!rn.ok) assert.doesNotMatch(rn.napaka, /morda že poslano/);
      else assert.fail("nedosegljivo ne sme vrniti ok");
      // napaka PRED posiljanjem (kanal) je znana: nic ni odslo
      const pred: ZahtevaSlack = async (url, init) => {
        if (url.includes("conversations.list")) throw new Error("fetch failed");
        return z(url, init);
      };
      const r2 = await posljiSlack({ besedilo: "Pozdrav", kanal: "#splosno" }, dir, pred);
      assert.equal(r2.ok, false);
      if (!r2.ok) assert.doesNotMatch(r2.napaka, /morda že poslano/);
      // Slack je odgovoril z napako: izid znan, nic ni odslo
      const zavrnjeno: ZahtevaSlack = async (url, init) =>
        url.includes("chat.postMessage") ? { status: 200, json: { ok: false, error: "channel_not_found" } } : z(url, init);
      const r4 = await posljiSlack({ besedilo: "Pozdrav", kanal: "#splosno" }, dir, zavrnjeno);
      if (!r4.ok) assert.match(r4.napaka, /channel_not_found/);
      else assert.fail("zavrnjeno ne sme vrniti ok");
      await poveziSlack(token, HOOK, dir, z);
      const whPrekinjen: ZahtevaSlack = async (url, init) => {
        if (url === HOOK && init.method === "POST" && init.body?.includes("Pozdrav")) throw new Error("fetch failed");
        return z(url, init);
      };
      const r3 = await posljiSlack({ besedilo: "Pozdrav" }, dir, whPrekinjen);
      if (!r3.ok) assert.match(r3.napaka, /morda že poslano/);
      else assert.fail("webhook prekinjen ne sme vrniti ok");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
