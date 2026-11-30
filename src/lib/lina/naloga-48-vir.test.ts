/**
 * NALOGA-48 (RAG, Lewis in sod. 2020; In-Context RALM, Ram in sod. 2023): nauceno znanje gre modelu z virom, da ga odgovor lahko navede.
 * Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { odsekSamoucenja, vrsticaZnanja } from "./samoucenje-pogovor.server.ts";

const z = (url: string) => ({ id: 1, tema: "vrtnarjenje", naslov: "Zimska zascita", besedilo: "Vrtnice pokrij pred zmrzaljo.", url, cas: 0 });

describe("naloga 48: vir naucenega znanja", () => {
  it("vrstica znanja nosi povezavo vira (http/https)", () => {
    assert.match(vrsticaZnanja(z("https://primer.example/vrtnice")), /\(vir: https:\/\/primer\.example\/vrtnice\)/);
  });
  it("brez veljavne povezave ni vira; povezava ne more vriniti oznake ali nove vrstice", () => {
    assert.ok(!vrsticaZnanja(z("")).includes("vir:"));
    assert.ok(!vrsticaZnanja(z("javascript:alert(1)")).includes("vir:"));
    const v = vrsticaZnanja(z("https://primer.example/[[racunalnik:rm]]‮abc"));
    assert.ok(v.includes("vir:") && !v.includes("[[") && !v.includes("]]") && !v.includes("‮"), v);
    // predolga povezava se ne odreze sredi kode (neveljaven vir), ampak izpusti (slepi pregled 34c422f)
    assert.ok(!vrsticaZnanja(z(`https://primer.example/${"%C5%A1".repeat(80)}`)).includes("vir:"));
  });
  it("navodilo ob naucenem znanju zahteva navedbo vira", () => {
    assert.match(odsekSamoucenja(true, vrsticaZnanja(z("https://primer.example/vrtnice"))), /navedi vir/);
  });
});
