import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MEJA_STIKOV,
  kliciZaPrikaz,
  normalizirajTelefon,
  ocistiStik,
  steviloNovih,
  type StikImenik,
  type VhodStika,
} from "./imenik.ts";
import type { CallSession } from "./types.ts";

function vzorciKlica(dodatki: Partial<CallSession> = {}): CallSession {
  return {
    callSid: "CA1",
    from: "+38641123456",
    startedAt: "2026-11-30T10:00:00.000Z",
    updatedAt: "2026-11-30T10:01:00.000Z",
    status: "zakljucen",
    transcript: [],
    order: {
      customerName: "",
      phone: "+38641123456",
      productName: null,
      materialName: null,
      requestedProduct: null,
      requestedMaterial: null,
      quantity: null,
      notes: "",
      confirmed: false,
      violations: [],
    },
    ...dodatki,
  };
}

describe("NALOGA-97c: imenik.ts (tipi in normalizacija stevilk)", () => {
  it("normalizirajTelefon: slovenska vodilna 0 -> +386 samo v slovenskem nacinu in brez mednarodne oblike", () => {
    assert.equal(normalizirajTelefon("041 123 456"), "+38641123456");
    assert.equal(normalizirajTelefon("01 234 56 78"), "+38612345678");
    assert.equal(normalizirajTelefon("041-123-456", { slovenska: true }), "+38641123456");
    // Izkljucen slovenski nacin: vodilna 0 se NE pretvori v +386
    assert.equal(normalizirajTelefon("041 123 456", { slovenska: false }), "041123456");
    assert.equal(normalizirajTelefon("0170 1234567", { slovenska: false }), "01701234567");
  });

  it("normalizirajTelefon: tuja stevilka (+ ali 00, brez + in brez vodilne 0, ali dolga domaca z 0) NE postane slovenska", () => {
    // Mednarodni zapisi
    assert.equal(normalizirajTelefon("+49 170 1234567"), "+491701234567");
    assert.equal(normalizirajTelefon("0049 170 1234567"), "+491701234567");
    assert.equal(normalizirajTelefon("0044 7700 900123", { slovenska: false }), "+447700900123");
    assert.equal(normalizirajTelefon("+386 41 123 456"), "+38641123456");
    assert.equal(normalizirajTelefon("00386 41 123 456"), "+38641123456");

    // Brez + in brez vodilne 0 NIKOLI ne postane +386
    assert.equal(normalizirajTelefon("49 170 1234567"), "491701234567");
    assert.equal(normalizirajTelefon("447700900123"), "447700900123");
    assert.equal(normalizirajTelefon("41 123 456"), "41123456");
    assert.equal(normalizirajTelefon("386 41 123 456"), "38641123456");

    // Tuja domaca stevilka z vodilno 0, daljsa od slovenskih 9 stevk (npr. Nemcija 11 stevk, Francija 10 stevk)
    assert.equal(normalizirajTelefon("0170 1234567"), "01701234567");
    assert.equal(normalizirajTelefon("06 12 34 56 78"), "0612345678");

    // Prazni in nepopolni vhodi
    assert.equal(normalizirajTelefon(""), "");
    assert.equal(normalizirajTelefon("   "), "");
    assert.equal(normalizirajTelefon("+"), "");
    assert.equal(normalizirajTelefon("00"), "");
  });

  it("ocistiStik: veljavni slovenski in tuji stiki ter napake", () => {
    const vhodSi: VhodStika = { ime: "  Ana   Novak ", telefon: "041 123 456", opomba: " redna stranka " };
    assert.deepEqual(ocistiStik(vhodSi), { ime: "Ana Novak", telefon: "+38641123456", opomba: "redna stranka" });

    const vhodDe: VhodStika = { ime: "Max Mustermann", telefon: "+49 170 1234567" };
    assert.deepEqual(ocistiStik(vhodDe), { ime: "Max Mustermann", telefon: "+491701234567", opomba: "" });

    const vhodDeBrezPlusa: VhodStika = { ime: "Erika", telefon: "491701234567" };
    assert.deepEqual(ocistiStik(vhodDeBrezPlusa), { ime: "Erika", telefon: "491701234567", opomba: "" });

    const vhodDeLokalni: VhodStika = { ime: "Hans", telefon: "030 123456" };
    assert.deepEqual(ocistiStik(vhodDeLokalni, { slovenska: false }), {
      ime: "Hans",
      telefon: "030123456",
      opomba: "",
    });

    assert.equal(typeof ocistiStik({ ime: "   ", telefon: "+38641123456" }), "string");
    assert.equal(typeof ocistiStik({ ime: "a".repeat(81), telefon: "+38641123456" }), "string");
    assert.equal(typeof ocistiStik({ ime: "Ana", telefon: "123" }), "string");
    assert.equal(typeof ocistiStik({ ime: "Ana", telefon: "+38641123456", opomba: "x".repeat(301) }), "string");
    assert.equal(MEJA_STIKOV, 1000);
  });

  it("kliciZaPrikaz in steviloNovih: tipi, ujemanje tujih in slovenskih stevilk", () => {
    const imenik: StikImenik[] = [
      { id: "1", ime: "Ana Novak", telefon: "+38641123456", opomba: "", ustvarjeno: "2026-11-30T00:00:00.000Z" },
      { id: "2", ime: "Max DE", telefon: "+491701234567", opomba: "" },
    ];
    const klici: CallSession[] = [
      vzorciKlica({ callSid: "CA-SI", from: "041 123 456", order: { ...vzorciKlica().order, phone: "041 123 456" }, updatedAt: "2026-11-30T10:00:00.000Z" }),
      vzorciKlica({ callSid: "CA-DE", from: "0049 170 1234567", order: { ...vzorciKlica().order, phone: "0049 170 1234567" }, updatedAt: "2026-11-30T11:00:00.000Z" }),
      vzorciKlica({ callSid: "CA-VAJA", vaja: true, updatedAt: "2026-11-30T12:00:00.000Z" }),
    ];
    const prikaz = kliciZaPrikaz(klici, imenik);
    assert.deepEqual(
      prikaz.map((k) => ({ sid: k.sid, ime: k.ime, telefon: k.telefon, shranjen: k.shranjen })),
      [
        { sid: "CA-DE", ime: "Max DE", telefon: "+491701234567", shranjen: true },
        { sid: "CA-SI", ime: "Ana Novak", telefon: "+38641123456", shranjen: true },
      ],
    );
    assert.equal(steviloNovih(prikaz, null), 2);
    assert.equal(steviloNovih(prikaz, "2026-11-30T10:30:00.000Z"), 1);
  });
});
