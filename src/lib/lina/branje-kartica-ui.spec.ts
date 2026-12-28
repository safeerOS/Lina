/** C2 in C4 na kartici naloge: človeški stavek in gumb »Dovoli branje za to nalogo« samo, ko ga strežnik ponudi. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NalogaOrk } from "../../components/lina2/orkestrator-kartica.tsx";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { sl } from "./besedila.ts";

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

/** Isto vprasanje je hkrati na kartici vprasanj (racunalnik.tsx) in tu: gumb brez vrat bi pravilo tam zaobsel. */
describe("kartica naloge: »Dovoli« sele po prebranem predogledu", () => {
  const VNOS = JSON.stringify({ pot: "/home/u/Dokumenti/a.txt", vsebina: `${"vrstica ".repeat(400)}KONEC` });
  const kos = (x: object = {}) => ({ vprasanjeId: "v1", zgostitev: "ab", predogled: VNOS, odrezano: false, branje: true, ...x });
  const kartica = (x: object) => renderToStaticMarkup(createElement(NalogaOrk, { n: { ...(naloga(true, false) as object), ...x } as never, projekt: null, zaposlen: false, onUkaz: async () => true }));
  const VRATA = /<span class="lina-potrditev-dovoli" inert="">([\s\S]*?)<\/span>/g;
  const zaVrati = (h: string) => [...h.matchAll(VRATA)].map((m) => m[1]!);
  const gumbi = (h: string) => [...h.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]!);
  const DOVOLI: string[] = [sl2.orkDovoliEnkrat, sl2.orkDovoliBranje, sl2.orkZaToNalogo, sl2.orkVednoVMapi, sl.vaDovoli];
  const cakajoci = kartica({ potrditev: kos(), cakanje: { orodje: "zapisi_datoteko", argumenti: "", vprasanjeId: "v1", vprasanje: null, pomocnik: null, zasebno: false } });

  it("cakajoci korak: vsi gumbi, ki dovolijo, so za vrati; »Zavrni« in »Prevzemi« sta prosta", () => {
    expect(zaVrati(cakajoci).map(gumbi)).toEqual([[sl2.orkDovoliEnkrat, sl2.orkDovoliBranje, sl2.orkZaToNalogo, sl2.orkVednoVMapi]]);
    const prosti = gumbi(cakajoci.replace(VRATA, ""));
    expect(prosti.filter((g) => DOVOLI.includes(g))).toEqual([]);
    expect(prosti).toEqual(expect.arrayContaining([sl.orkZavrni, sl2.orkPrevzemiSam]));
    expect(cakajoci).toContain(sl2.potrNajprejCelo);
  });
  it("berljiv povzetek in cel vnos sta v istem okvirju, ki se pomika; drugega drsnika v bloku ni", () => {
    const blok = cakajoci.slice(cakajoci.indexOf('id="ork-odl-'), cakajoci.indexOf("lina-potrditev-vrstica"));
    expect(blok.match(/overflow-auto/g)).toHaveLength(1);
    expect(blok).toMatch(/role="group" tabindex="0"[^>]*><div[^>]*><span><span[^>]*>Pot: \/home\/u\/Dokumenti\/a\.txt[^<]*<\/span>\{&quot;pot[^<]*KONEC&quot;\}<\/span><\/div><\/div>/);
  });
  it("vsak odlozeni korak ima svoja vrata in svoje branje", () => {
    const h = kartica({ faza: "tece", cakanje: null, potrditev: null, odlozene: [{ ...kos(), orodje: "zapisi_datoteko" }, { ...kos({ vprasanjeId: "v2", zgostitev: "cd", branje: false }), orodje: "kernel_zapisi" }] });
    expect(zaVrati(h).map(gumbi)).toEqual([[sl.vaDovoli, sl2.orkDovoliBranje], [sl.vaDovoli]]);
    expect(gumbi(h.replace(VRATA, "")).filter((g) => DOVOLI.includes(g))).toEqual([]);
    expect(h.split(`>${sl.orkZavrni}</button>`)).toHaveLength(3);
    expect(h.split("KONEC&quot;}")).toHaveLength(3);
    expect(h.split(sl2.potrNajprejCelo), "branje nekdo meri: sicer bi vrata ostala zaprta").toHaveLength(3);
  });
  it("odlozen korak pove isto kot trenutni: ukaz in mapo, v kateri se izvede", () => {
    const p = kos({ predogled: JSON.stringify({ ukaz: ["rm", "-r", "build"], mapa: "/home/u/projekt" }) });
    const povzetek = (x: object) => /<span class="mb-1[^>]*>([^<]*)<\/span>/.exec(kartica(x))?.[1];
    expect(povzetek({ faza: "tece", cakanje: null, potrditev: null, odlozene: [{ ...p, orodje: "kernel_ukaz" }] })).toBe("Pot: /home/u/projekt\nUkaz: rm -r build");
    expect(povzetek({ potrditev: p })).toBe("Pot: /home/u/projekt\nUkaz: rm -r build");
  });
  it("kjer ni kaj dovoliti (odrezan predogled, nepreverjena naloga, vprasanje lastniku), ni vrat in ni poziva k branju", () => {
    for (const x of [{ potrditev: kos({ odrezano: true }) }, { potrditev: kos(), nepreverjeno: true }, { potrditev: kos(), faza: "caka-lastnika" }, { faza: "tece", potrditev: null, odlozene: [{ ...kos({ odrezano: true }), orodje: "zapisi_datoteko" }] }]) {
      const h = kartica(x);
      expect(gumbi(h).filter((g) => DOVOLI.includes(g)), JSON.stringify(x).slice(0, 60)).toEqual([]);
      expect(h).not.toContain(sl2.potrNajprejCelo);
      expect(h).toContain("KONEC&quot;}");
    }
  });
  it("gumbi odlocitve so visoki najmanj 44 px", () => {
    const h = cakajoci + kartica({ faza: "tece", cakanje: null, potrditev: null, odlozene: [{ ...kos(), orodje: "zapisi_datoteko" }] });
    for (const g of [...DOVOLI, sl.orkZavrni, sl2.orkPrevzemiSam]) {
      const oznake = [...h.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].filter((m) => m[2] === g);
      expect(oznake.length, g).toBeGreaterThan(0);
      if (g !== sl2.orkPrevzemiSam) for (const m of oznake) expect(m[1], g).toContain("min-h-[44px]");
    }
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
