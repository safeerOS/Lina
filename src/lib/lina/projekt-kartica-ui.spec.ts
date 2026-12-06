/**
 * Kartica projekta v zavihku Računalnik: izris iz podanega stanja (renderToStaticMarkup ne požene učinkov).
 * Lastnik pred potrditvijo vidi merila, česa Lina ne bo naredila in gumb »Potrdi listino«; padlo merilo pokaže izpis;
 * ustavljen projekt pove razlog in ponudi »Nadaljuj«; konec brez meril ni prikazan kot dokazan.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProjektBlok, ProjektKartica, seLahkoNadaljuje } from "../../components/lina2/projekt-kartica.tsx";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import type { JavniProjekt } from "./projekt.server.ts";

const osnova: JavniProjekt = {
  id: "p-0123456789abcdef",
  cilj: "Naredi index.html",
  faza: "cakam-listino",
  razlog: null,
  listina: { povzetek: "Naredi index.html", neBom: ["git push brez potrditve"], vprasalBomZa: ["zunanje pošiljanje"], zgostitev: "ab".repeat(32), potrjeno: null },
  merila: [{ id: "m1", besedilo: "Datoteka index.html obstaja in ni prazna", vrsta: "datoteka", stanje: "odprto", opis: "index.html", preverjanje: { vrsta: "datoteka", pot: "index.html", minBajtov: 1 } }],
  poskusi: 0,
  najvecPoskusov: 3,
  zadnjiPadec: null,
  delovnaMapa: "/tmp/delo",
  naloga: null,
  zastal: false,
  cakaLastnika: true,
  zacetek: "2026-12-06T10:00:00.000Z",
  posodobljeno: "2026-12-06T10:00:00.000Z",
};
const ukaz = async () => true;
const kartica = (p: JavniProjekt) => renderToStaticMarkup(createElement(ProjektKartica, { p, zaposlen: false, onUkaz: ukaz }));
const blok = (p: JavniProjekt) => renderToStaticMarkup(createElement(ProjektBlok, { p, zaposlen: false, onUkaz: ukaz }));

describe("kartica projekta", () => {
  it("listina pred potrditvijo: merila, »Ne bom«, zgostitev, Potrdi in Zavrni", () => {
    const h = kartica(osnova);
    for (const del of ["Naredi index.html", "Datoteka index.html obstaja", "git push brez potrditve", "zunanje pošiljanje", "abababababab", sl2.prPotrdi, sl2.prZavrni, sl2.prFCakaListino, sl2.prDodaj]) {
      expect(h).toContain(del);
    }
    expect(h).not.toContain(sl2.prNadaljuj);
  });

  it("med izvajanjem ukaza gumbi »Odstrani« ostanejo na mestu in so onemogočeni (fokus tipkovnice se ne izgubi)", () => {
    const h = renderToStaticMarkup(createElement(ProjektKartica, { p: osnova, zaposlen: true, onUkaz: ukaz }));
    expect(h).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-label="${sl2.prOdstrani}: `));
    expect(kartica(osnova)).not.toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-label="${sl2.prOdstrani}: `));
  });

  it("pri 12 merilih kartica pove, zakaj se novo ne da dodati; stanje bere bralnik zaslona samo iz vrstice stanja", () => {
    const dvanajst = Array.from({ length: 12 }, (_, i) => ({ ...osnova.merila[0]!, id: `m${i + 1}` }));
    expect(kartica({ ...osnova, merila: dvanajst })).toContain(sl2.prMerilNajvec);
    expect(kartica(osnova)).not.toContain(sl2.prMerilNajvec);
    expect(en2.prMerilNajvec).toBeTruthy();
    const b = blok({ ...osnova, faza: "izvajam", listina: { ...osnova.listina!, potrjeno: "2026-12-06T10:01:00.000Z" } });
    expect(b.match(/role="status"/g)?.length).toBe(1);
    expect(b).not.toMatch(/<div[^>]*(aria-live|role="status")/);
    expect(sl2.prZavrniVprasanje && en2.prZavrniVprasanje).toBeTruthy();
  });

  it("listina brez meril opozori, da konec ne bo dokazan", () => {
    expect(kartica({ ...osnova, merila: [] })).toContain(sl2.prBrezMeril);
  });

  it("delo: stanje meril z besedo (ne samo znak), poskus in zadnji padli izpis", () => {
    const h = blok({ ...osnova, faza: "izvajam", cakaLastnika: false, naloga: "o-0123456789abcdef", poskusi: 2, listina: { ...osnova.listina!, potrjeno: "2026-12-06T10:01:00.000Z" }, merila: [{ ...osnova.merila[0]!, stanje: "padlo" }], zadnjiPadec: "Datoteka index.html ne obstaja." });
    expect(h).toContain(sl2.prSPadlo);
    expect(h).toContain("poskus 2 od 3");
    expect(h).toContain("Datoteka index.html ne obstaja.");
    expect(h).toContain(sl2.prFDela);
    expect(h).not.toContain(sl2.prPotrdi);
  });

  it("ustavljen projekt pove razlog in ponudi Nadaljuj; zavrnjena listina ne", () => {
    const potrjena = { ...osnova.listina!, potrjeno: "2026-12-06T10:01:00.000Z" };
    const zastal = { ...osnova, faza: "izvajam" as const, zastal: true, listina: potrjena };
    expect(kartica(zastal)).toContain(sl2.prRZastal);
    expect(kartica(zastal)).toContain(sl2.prNadaljuj);
    const meja = { ...osnova, faza: "ni-narejeno" as const, razlog: "meja" as const, cakaLastnika: false, listina: potrjena };
    expect(blok(meja)).toContain(sl2.prRMeja);
    expect(seLahkoNadaljuje(meja)).toBe(true);
    const zavrnjen = { ...osnova, faza: "ni-narejeno" as const, razlog: "listina" as const, cakaLastnika: false };
    expect(seLahkoNadaljuje(zavrnjen)).toBe(false);
    expect(blok(zavrnjen)).not.toContain(sl2.prNadaljuj);
  });

  it("konec brez meril ni »Narejeno in dokazano«", () => {
    const h = blok({ ...osnova, faza: "narejeno", razlog: "brez-meril", cakaLastnika: false, merila: [] });
    expect(h).toContain(sl2.prFBrezMeril);
    expect(h).not.toContain(sl2.prFNarejeno);
  });

  it("besedila kartice so v obeh jezikih", () => {
    for (const k of Object.keys(sl2).filter((x) => x.startsWith("pr") && /^pr[A-Z]/.test(x)) as Array<keyof typeof sl2>) {
      expect(en2[k], k).toBeTruthy();
      expect(en2[k], k).not.toBe(sl2[k]);
    }
  });
});
