/**
 * Ponudnisko neodvisna telefonija (spec Hybrid AI, razdelek 5; lastnik 19. 12. 2026 »Vse uporabi«): Twilio kot ponudnik z obstojeco
 * preverbo podpisa, LiveKit posteno »ni namesceno« (SDK je nova odvisnost: pregled dobavne verige in lastnikov »da«).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { livekitPonudnik, twilioPonudnik } from "./telefonija.ts";
import { twilioSignature } from "./twilio.server.ts";

const URL_KLICA = "https://lina.example/api/voice/dohodni";
const P = { CallSid: "CA1", From: "+38640000000" };

describe("telefonija: vmesnik ponudnika", () => {
  it("Twilio: pravi podpis velja, ponarejen ali brez zetona ne", () => {
    const t = twilioPonudnik(() => "zeton-twilio-1234");
    assert.equal(t.verifyRequest({ url: URL_KLICA, podpis: twilioSignature("zeton-twilio-1234", URL_KLICA, P), params: P }), true);
    assert.equal(t.verifyRequest({ url: URL_KLICA, podpis: twilioSignature("drug-zeton-0000", URL_KLICA, P), params: P }), false);
    assert.equal(t.verifyRequest({ url: URL_KLICA, podpis: twilioSignature("zeton-twilio-1234", URL_KLICA, { ...P, From: "+1" }), params: P }), false);
    assert.equal(twilioPonudnik(() => "").verifyRequest({ url: URL_KLICA, podpis: "", params: P }), false);
  });

  it("LiveKit brez SDK: ni na voljo, nobena metoda ne trdi uspeha", async () => {
    const l = livekitPonudnik();
    assert.equal(l.naVoljo, false);
    assert.match(l.razlog ?? "", /SDK/);
    assert.equal(l.verifyRequest({ url: URL_KLICA, podpis: "x", params: {} }), false);
    await assert.rejects(l.transferCall("c1", "+38640000000"), /ni na voljo/);
  });
});
