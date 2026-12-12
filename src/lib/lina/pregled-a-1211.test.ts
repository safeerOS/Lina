/** Pregled 11. 12. 2026 (agent A): preizkusi popravkov K-2, A-2, V-4, V-17 ter vrstni preizkusi G-7, A-8, V-8, K-1. Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { OglasMdns, type Vticnica } from "./mdns-oglas.server.ts";
import { jeLokalnaZahteva } from "./origin.ts";
import { znotrajPoti } from "./pot-znotraj.ts";
import { formParams, NapakaPrevelikoTelo } from "./twilio.server.ts";

const vir = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("K-2: omejeno telo webhooka", () => {
  const zahteva = (telo: BodyInit, glave: Record<string, string> = {}) =>
    new Request("http://127.0.0.1/api/voice/x", { method: "POST", body: telo, headers: { "content-type": "application/x-www-form-urlencoded", ...glave } });
  it("majhno telo se razclenji", async () => {
    assert.deepEqual(await formParams(zahteva("CallSid=CA1&From=%2B386")), { CallSid: "CA1", From: "+386" });
  });
  it("telo brez Content-Length (pretok) nad mejo se zavrne", async () => {
    const pretok = new ReadableStream<Uint8Array>({
      pull(c) { c.enqueue(new Uint8Array(40 * 1024).fill(97)); },
    });
    const z = new Request("http://127.0.0.1/api/voice/x", { method: "POST", body: pretok, duplex: "half", headers: { "content-type": "application/x-www-form-urlencoded" } } as RequestInit);
    await assert.rejects(formParams(z), NapakaPrevelikoTelo);
  });
  it("prevelik Content-Length se zavrne brez branja", async () => {
    const z = zahteva("a=b", { "content-length": "100000" });
    await assert.rejects(formParams(z), NapakaPrevelikoTelo);
  });
});

describe("A-2: znotrajPoti", () => {
  it("ime z dvema piconama je znotraj, .. in ../x sta zunaj", () => {
    assert.equal(znotrajPoti("/pre", "/pre/..data", true), true);
    assert.equal(znotrajPoti("/pre", "/pre/..x/y", false), true);
    assert.equal(znotrajPoti("/pre", "/", true), false);
    assert.equal(znotrajPoti("/pre/a", "/pre", true), false);
    assert.equal(znotrajPoti("/pre", "/pre/../drugo", true), false);
  });
  it("rel === '' sledi vkljuciKoren", () => {
    assert.equal(znotrajPoti("/pre", "/pre", true), true);
    assert.equal(znotrajPoti("/pre", "/pre", false), false);
  });
});

describe("V-4: jeLokalnaZahteva (utrditev)", () => {
  const z = (o: Partial<Parameters<typeof jeLokalnaZahteva>[0]>) => ({ address: "127.0.0.1", host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", fetchSite: "same-origin", ...o });
  it("obicajna lokalna zahteva velja", () => {
    assert.equal(jeLokalnaZahteva(z({})), true);
    assert.equal(jeLokalnaZahteva(z({ host: "localhost:3000", origin: "http://localhost:3000" })), true);
    assert.equal(jeLokalnaZahteva(z({ origin: null })), true);
  });
  it("@ v Host in Origin, poti, tuja shema in druga vrata ne veljajo", () => {
    assert.equal(jeLokalnaZahteva(z({ host: "evil.com@127.0.0.1:3000" })), false);
    assert.equal(jeLokalnaZahteva(z({ host: "127.0.0.1:3000/x" })), false);
    assert.equal(jeLokalnaZahteva(z({ origin: "http://evil.com@127.0.0.1:3000" })), false);
    assert.equal(jeLokalnaZahteva(z({ origin: "file://127.0.0.1:3000" })), false);
    assert.equal(jeLokalnaZahteva(z({ origin: "http://127.0.0.1:8080" })), false);
    assert.equal(jeLokalnaZahteva(z({ origin: "http://127.0.0.1:3000/pot" })), false);
  });
});

describe("V-17: OglasMdns", () => {
  const lazna = (opombe: { zaprta: number; poslano: number }, bindNapaka = false, naBind?: () => void): Vticnica => ({
    on() { return this as never; },
    bind(_o: unknown, cb: () => void) { naBind?.(); if (!bindNapaka) cb(); return this; },
    addMembership() { if (bindNapaka) throw new Error("clanstvo"); },
    setMulticastInterface() {},
    setMulticastTTL() {},
    send() { opombe.poslano++; },
    close() { opombe.zaprta++; },
  } as unknown as Vticnica);
  it("javni naslov IPv4 se zavrne", () => {
    assert.throws(() => new OglasMdns({ naslov: "8.8.8.8", vrata: 1, maska: "255.255.255.0" }));
  });
  it("napaka pri clanstvu zapre vticnico", async () => {
    const s2 = { zaprta: 0, poslano: 0 };
    const m2 = new OglasMdns({ naslov: "192.168.1.5", vrata: 1, maska: "255.255.255.0", platforma: "win32", vticnica: () => ({ ...lazna(s2), addMembership() { throw new Error("clanstvo"); } }) as Vticnica });
    await assert.rejects(m2.zacni(), /clanstvo/);
    assert.equal(s2.zaprta, 1);
  });
  it("ustavi med bind: vticnica se zapre in nic se ne odda", async () => {
    const o = { zaprta: 0, poslano: 0 };
    const oglas: OglasMdns = new OglasMdns({ naslov: "192.168.1.5", vrata: 1, maska: "255.255.255.0", platforma: "win32", vticnica: () => lazna(o, false, () => oglas.ustavi()) });
    await oglas.zacni();
    assert.equal(o.zaprta, 1);
    assert.equal(o.poslano, 0);
  });
});

describe("vrstni preizkusi (G-7, A-8, V-8, K-1)", () => {
  it("G-7: neuspeh zapisa varovalke kode se zabelezi", () => {
    assert.match(vir("./asistent-telefon.server.ts"), /zapis varovalke kode ni uspel/);
  });
  it("A-8: dnevnik ne vsebuje izida naloge", () => {
    const s = vir("./programerska-naloga.server.ts");
    assert.doesNotMatch(s, /Izid: \$\{b\}/);
    assert.match(s, /Dolzina izida: \$\{b\.length\}/);
  });
  it("V-8: kopirajGradnjo ima mejo velikosti in zanko delnega zapisa", () => {
    const s = vir("./posodobitev.server.ts");
    assert.match(s, /st\.size > NAJVEC_PAKETA/);
    assert.match(s, /mesto \+ bytesRead > NAJVEC_PAKETA/);
    assert.match(s, /bytesWritten/);
  });
  it("K-1: RTP se v sprejmiKlic ne zacne brez ACK", () => {
    const s = vir("./sip/odjemalec.server.ts");
    const telo = s.slice(s.indexOf("async sprejmiKlic"), s.indexOf("zavrniKlic(klic: DohodniKlic"));
    assert.doesNotMatch(telo, /^\s*rtp\.zacni\(\);/m);
    const ack = s.slice(s.indexOf("private ack("), s.indexOf("private ackBrezDialoga"));
    assert.match(ack, /klic\.rtp\?\.zacni\(\)/);
  });
});
