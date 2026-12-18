import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { kopirajBesedilo } from "./odlozisca.ts";

describe("kopirajBesedilo", () => {
  it("vrne false za prazno besedilo", async () => {
    const r = await kopirajBesedilo("");
    assert.equal(r, false);
  });

  it("uspesno uporabi navigator.clipboard, ce je na voljo", async () => {
    let zapisano = "";
    Object.defineProperty(globalThis, "navigator", {
      value: {
        clipboard: {
          writeText: async (t: string) => {
            zapisano = t;
          },
        },
      },
      configurable: true,
      writable: true,
    });

    const uspeh = await kopirajBesedilo("Pozdravljena Lina");
    assert.equal(uspeh, true);
    assert.equal(zapisano, "Pozdravljena Lina");
  });

  it("uporabi rezervni mehanizem execCommand, ce navigator.clipboard vrze napako", async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {
        clipboard: {
          writeText: async () => {
            throw new Error("Dovoljenje zavrnjeno v Electronu");
          },
        },
      },
      configurable: true,
      writable: true,
    });

    let ukaz = "";
    const mockTextarea = {
      value: "",
      style: {} as Record<string, string>,
      setAttribute: () => {},
      focus: () => {},
      select: () => {},
      setSelectionRange: () => {},
    };

    Object.defineProperty(globalThis, "document", {
      value: {
        createElement: () => mockTextarea,
        body: {
          appendChild: () => {},
          removeChild: () => {},
        },
        execCommand: (u: string) => {
          ukaz = u;
          return true;
        },
      },
      configurable: true,
      writable: true,
    });

    const uspeh = await kopirajBesedilo("Rezervni tekst");
    assert.equal(uspeh, true);
    assert.equal(ukaz, "copy");
    assert.equal(mockTextarea.value, "Rezervni tekst");
  });

  it("Pregled 0250 N21: execCommand vrze napako -> textarea ne ostane v DOM", async () => {
    Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true, writable: true });
    const vDom = new Set<unknown>();
    const el = { value: "", style: {} as Record<string, string>, setAttribute: () => {}, focus: () => {}, select: () => {}, setSelectionRange: () => {} };
    Object.defineProperty(globalThis, "document", {
      value: {
        createElement: () => el,
        body: { appendChild: (x: unknown) => vDom.add(x), removeChild: (x: unknown) => vDom.delete(x) },
        execCommand: () => { throw new Error("ni podprto"); },
      },
      configurable: true,
      writable: true,
    });
    assert.equal(await kopirajBesedilo("Skrito besedilo"), false);
    assert.equal(vDom.size, 0);
  });
});
