import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MEJA_SPOROCILA_TWILIO,
  jeNiz,
  razberiTwilio,
  twilioClear,
  twilioMark,
  twilioMedia,
  type DogodekTwilio,
  type IzidTwilio,
  type TwilioIzhodClear,
  type TwilioIzhodMark,
  type TwilioIzhodMedia,
} from "./live/twilio-sporocila.ts";

describe("NALOGA-97c: live/twilio-sporocila.ts (tipi in razclenjevanje)", () => {
  it("razbere connected, stop in dtmf", () => {
    const c: IzidTwilio = razberiTwilio(JSON.stringify({ event: "connected" }));
    assert.deepEqual(c, { ok: true, dogodek: { event: "connected" } });

    const s = razberiTwilio(JSON.stringify({ event: "stop" }));
    assert.deepEqual(s, { ok: true, dogodek: { event: "stop" } });

    const d = razberiTwilio(JSON.stringify({ event: "dtmf" }));
    assert.deepEqual(d, { ok: true, dogodek: { event: "dtmf" } });
  });

  it("razbere start z mediaFormat audio/x-mulaw 8000 in zeton iz customParameters", () => {
    const r = razberiTwilio(
      JSON.stringify({
        event: "start",
        streamSid: "MZ1234567890",
        start: {
          callSid: "C" + "A1234567890",
          mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000 },
          customParameters: { zeton: "abc-123" },
        },
      }),
    );
    assert.equal(r.ok, true);
    if (r.ok && r.dogodek.event === "start") {
      assert.deepEqual(r.dogodek.start, {
        streamSid: "MZ1234567890",
        callSid: "C" + "A1234567890",
        zeton: "abc-123",
      });
    } else {
      assert.fail("pricakovan dogodek start");
    }
  });

  it("start zavrne napacen format zvoka ali neveljaven SID", () => {
    const slabFormat = razberiTwilio(
      JSON.stringify({
        event: "start",
        start: {
          streamSid: "MZ123",
          callSid: "CA123",
          mediaFormat: { encoding: "audio/pcm", sampleRate: 16000 },
        },
      }),
    );
    assert.deepEqual(slabFormat, { ok: false, razlog: "format" });

    const slabSid = razberiTwilio(
      JSON.stringify({
        event: "start",
        start: {
          streamSid: "!",
          callSid: "CA123",
          mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000 },
        },
      }),
    );
    assert.deepEqual(slabSid, { ok: false, razlog: "oblika" });
  });

  it("razbere media (tudi iz Uint8Array subview) in zavrne outbound ali prazen/slab base64", () => {
    const bajti = new Uint8Array([0xff, 0x80, 0x7f, 0x00]);
    const surovo = Buffer.from(
      JSON.stringify({
        event: "media",
        media: { track: "inbound", chunk: "7", payload: Buffer.from(bajti).toString("base64") },
      }),
      "utf8",
    );
    // Test z Uint8Array subarray (nenicen byteOffset)
    const vecji = new Uint8Array(surovo.length + 4);
    vecji.set(surovo, 2);
    const izsek = vecji.subarray(2, 2 + surovo.length);

    const r = razberiTwilio(izsek);
    assert.equal(r.ok, true);
    if (r.ok && r.dogodek.event === "media") {
      const dogodek: DogodekTwilio = r.dogodek;
      assert.equal(dogodek.event, "media");
      assert.deepEqual(r.dogodek.zvok, bajti);
      assert.equal(r.dogodek.sled, "7");
    } else {
      assert.fail("pricakovan dogodek media");
    }

    assert.deepEqual(
      razberiTwilio(JSON.stringify({ event: "media", media: { track: "outbound", payload: "AA==" } })),
      { ok: false, razlog: "dogodek" },
    );
    assert.deepEqual(
      razberiTwilio(JSON.stringify({ event: "media", media: { payload: "" } })),
      { ok: false, razlog: "oblika" },
    );
    assert.deepEqual(
      razberiTwilio(JSON.stringify({ event: "media", media: { payload: "ni-base64!!!" } })),
      { ok: false, razlog: "oblika" },
    );
  });

  it("razbere mark in zavrne predolgo ali manjkajoce ime", () => {
    assert.deepEqual(razberiTwilio(JSON.stringify({ event: "mark", mark: { name: "pozdrav-1" } })), {
      ok: true,
      dogodek: { event: "mark", ime: "pozdrav-1" },
    });
    assert.deepEqual(razberiTwilio(JSON.stringify({ event: "mark", mark: { name: "a".repeat(81) } })), {
      ok: false,
      razlog: "oblika",
    });
    assert.deepEqual(razberiTwilio(JSON.stringify({ event: "mark", mark: "ne-objekt" })), {
      ok: false,
      razlog: "oblika",
    });
  });

  it("zavrne preveliko sporocilo, slab JSON, polje in neznan dogodek", () => {
    assert.deepEqual(razberiTwilio("x".repeat(MEJA_SPOROCILA_TWILIO + 1)), { ok: false, razlog: "prevelik" });
    assert.deepEqual(razberiTwilio("{pokvarjen"), { ok: false, razlog: "oblika" });
    assert.deepEqual(razberiTwilio("[]"), { ok: false, razlog: "oblika" });
    assert.deepEqual(razberiTwilio(JSON.stringify({ event: "neznan" })), { ok: false, razlog: "dogodek" });
    assert.equal(jeNiz("abc", 3), true);
    assert.equal(jeNiz("abcd", 3), false);
    assert.equal(jeNiz(123, 3), false);
  });

  it("zgradi odhodna sporocila media, mark in clear", () => {
    const okvir = new Uint8Array([1, 2, 3, 4]);
    const media = JSON.parse(twilioMedia("MZ123", okvir.subarray(1, 3))) as TwilioIzhodMedia;
    assert.deepEqual(media, {
      event: "media",
      streamSid: "MZ123",
      media: { payload: Buffer.from([2, 3]).toString("base64") },
    });

    const mark = JSON.parse(twilioMark("MZ123", "konec-1")) as TwilioIzhodMark;
    assert.deepEqual(mark, { event: "mark", streamSid: "MZ123", mark: { name: "konec-1" } });

    const clear = JSON.parse(twilioClear("MZ123")) as TwilioIzhodClear;
    assert.deepEqual(clear, { event: "clear", streamSid: "MZ123" });
  });
});
