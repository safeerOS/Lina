/** C2 in C4 na kartici naloge: človeški stavek in gumb »Dovoli branje za to nalogo« samo, ko ga strežnik ponudi. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NalogaOrk } from "../../components/lina2/orkestrator-kartica.tsx";
import { en2, sl2 } from "../../components/lina2/besedila.ts";

const naloga = (branje: boolean, odlozeno: boolean) => {
  const p = { vprasanjeId: "v1", zgostitev: "ab", predogled: '{"ukaz":["du","-sh","/home"]}', odrezano: false, branje };
  return {
    id: "o-0123456789abcdef", projekt: null, cilj: "Preglej disk", faza: odlozeno ? "tece" : "caka-potrditev", razlog: null, odgovor: null, koraki: 1, poraba: { vhod: 0, izhod: 0, klici: 0, ocenjeno: false },
    proracun: { najvecKorakov: 0 }, okuzeno: false, nepreverjeno: false, zacetek: "2026-12-06T10:00:00.000Z", posodobljeno: "2026-12-06T10:00:00.000Z", dogodki: [], casMs: 0, primerCaka: false,
    cakanje: odlozeno ? null : { orodje: "kernel_ukaz", argumenti: "", vprasanjeId: "v1", vprasanje: null, pomocnik: null, zasebno: false },
    potrditev: odlozeno ? null : p, odlozene: odlozeno ? [{ ...p, orodje: "kernel_ukaz" }] : [], dejanja: null, dejanjIzpuscenih: 0,
  } as never;
};
const izris = (branje: boolean, odlozeno: boolean) => renderToStaticMarkup(createElement(NalogaOrk, { n: naloga(branje, odlozeno), projekt: null, zaposlen: false, onUkaz: async () => true }));

describe("kartica naloge: branje", () => {
  for (const odlozeno of [false, true]) {
    it(`${odlozeno ? "odloženi" : "čakajoči"} korak: stavek je viden, gumb samo ob ponudbi strežnika`, () => {
      expect(izris(true, odlozeno)).toContain("Lina želi samo prebrati velikost map v /home.");
      expect(izris(true, odlozeno)).toContain(`>${sl2.orkDovoliBranje}</button>`);
      expect(izris(false, odlozeno)).not.toContain(sl2.orkDovoliBranje);
    });
  }
  it("besedili sta v obeh jezikih in povesta, kaj Lina še vedno vpraša", () => {
    expect(sl2.orkDovoliBranjeNamig).toMatch(/brisanje, pisanje, omrežje in sudo/);
    expect(en2.orkDovoliBranjeNamig).toMatch(/deleting, writing, network and sudo/);
  });
});

describe("kartica naloge: konec", () => {
  const konec = (razlog: string | null) =>
    renderToStaticMarkup(createElement(NalogaOrk, { n: { ...(naloga(false, true) as object), odlozene: [], faza: "koncano", razlog, odgovor: "Poročilo." } as never, projekt: null, zaposlen: false, onUkaz: async () => true }));
  it("kljukica samo ob opravljenem delu; neuspela naloga piše »ni narejeno«", () => {
    expect(konec("dosezeno")).toContain("✓");
    expect(konec("dosezeno")).not.toContain(sl2.dnevnikNiNarejeno);
    expect(konec("neuspeh")).toContain(sl2.dnevnikNiNarejeno);
    expect(konec("neuspeh")).not.toContain("✓");
  });
});
