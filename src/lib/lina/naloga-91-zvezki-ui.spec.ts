/**
 * NALOGA-91: zaslon Zvezki (levi meni, odgovor s citati, »ni v virih«, stikalo, napake). Vitest (node), izris brez nalaganja.
 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { besediloNapake, kliciZaVir, ZvezkiPogled } from "../../components/lina2/zvezki.tsx";
import type { CallSession } from "./types.ts";
import { menijStrani } from "../../components/lina2/okvir-meni.ts";
import { nastaviJezikVmesnika } from "./besedila.ts";
import { enZ, slZ } from "./besedila-zvezki.ts";
import type { OdgovorZvezka, StanjeZvezkov } from "./zvezki.server.ts";

const ni = () => undefined;
const S: StanjeZvezkov = {
  vklopljen: true,
  zvezki: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      ime: "Servis Primer d.o.o.",
      ustvarjen: "2026-11-30T00:00:00.000Z",
      viri: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          ime: "Pogoji servisa",
          vrsta: "besedilo",
          dodan: "2026-11-30T00:00:00.000Z",
          znakov: 180,
          odsekov: 3,
          delno: true,
          vKontekstu: true,
          preoblikovanja: { povzetek: { besedilo: "Garancija velja šest mesecev. [1]", citati: [{ vir: "2", ime: "Pogoji servisa", odsek: 2, izsek: "Garancija za popravila velja šest mesecev." }], delno: false, kdaj: "x" }, tocke: { niVVirih: true, kdaj: "x" } },
        },
      ],
    },
  ],
};
const izris = (stanje: StanjeZvezkov | null, odgovor: OdgovorZvezka | null = null, sporocilo = "") =>
  renderToStaticMarkup(
    createElement(ZvezkiPogled, { stanje, izbran: null, odgovor, zvok: null, zaposlen: false, sporocilo, onIzberi: ni, onDejanje: ni, onVprasaj: ni, onZvok: ni, onDatoteka: ni }),
  );

afterEach(() => nastaviJezikVmesnika("sl"));

describe("NALOGA-91: zaslon Zvezki", () => {
  it("odgovor s citati pokaze vir, odsek in izsek; »ni v virih« je svoje besedilo", () => {
    const h = izris(S, { niVVirih: false, besedilo: "Garancija velja šest mesecev. [1]", citati: [{ vir: "2", ime: "Pogoji servisa", odsek: 2, izsek: "Garancija za popravila velja šest mesecev." }] });
    expect(h).toContain(slZ.naslov);
    expect(h).toContain("Garancija velja šest mesecev. [1]");
    expect(h).toContain(`Pogoji servisa</span>, ${slZ.odsek} 2: »Garancija za popravila velja šest mesecev.«`);
    expect(izris(S, { niVVirih: true })).toContain(slZ.niVVirih);
  });

  it("vir: stikalo »Lina sme brati«, oznaka delno, trije shranjeni ukazi in shranjen izid (tudi »ni v virih«)", () => {
    const h = izris(S);
    expect(h).toContain(slZ.vKontekstu);
    expect(h).toContain(slZ.delno);
    for (const k of ["povzetek", "tocke", "vprasanja"] as const) expect(h).toContain(`${slZ.naredi}: ${slZ[k]}`);
    expect(h).toContain("Garancija velja šest mesecev. [1]");
    expect((h.match(new RegExp(slZ.niVVirih, "g")) ?? []).length).toBe(1);
  });

  it("slepi pregled 91 (7, 14): preoblikovanje iz zacetka vira je oznaceno; vprasanje ima mejo dolzine", () => {
    const v = S.zvezki[0]!.viri[0]!;
    const delno: StanjeZvezkov = { ...S, zvezki: [{ ...S.zvezki[0]!, viri: [{ ...v, preoblikovanja: { povzetek: { besedilo: "Garancija velja šest mesecev. [1]", citati: [], kdaj: "x", delno: true } } }] }] };
    expect(izris(delno)).toContain(slZ.delnoPreoblikovanje);
    expect(izris(S)).not.toContain(slZ.delnoPreoblikovanje);
    expect(izris(S)).toContain('maxLength="2000"');
  });

  it("prepis klica: izbira zadnjih zakljucenih klicev s prepisom (ID ni treba vpisati)", () => {
    const k = (callSid: string, startedAt: string, status: string, vrstic: number) =>
      ({ callSid, startedAt, status, transcript: Array.from({ length: vrstic }, () => ({ role: "stranka", text: "x" })), order: { customerName: "Ana Primer" } }) as unknown as CallSession;
    const izbor = kliciZaVir([k("CA1", "2026-11-28T10:00:00.000Z", "zakljucen", 2), k("CA2", "2026-11-29T10:00:00.000Z", "zakljucen", 1), k("CA3", "2026-11-30T10:00:00.000Z", "v-teku", 3), k("CA4", "2026-11-30T11:00:00.000Z", "zakljucen", 0)]);
    expect(izbor.map((x) => x.id)).toEqual(["CA2", "CA1"]);
    const h = renderToStaticMarkup(
      createElement(ZvezkiPogled, { stanje: S, klici: izbor, izbran: null, odgovor: null, zvok: null, zaposlen: false, sporocilo: "", onIzberi: ni, onDejanje: ni, onVprasaj: ni, onZvok: ni, onDatoteka: ni }),
    );
    expect(h).toContain('<option value="CA2">');
    expect(h).toContain("Ana Primer");
    expect(izris(S)).toContain(slZ.niKlicev);
  });

  it("izklopljeno: brez zvezkov in vprasanja, z razlogom; prazno: »Še ni zvezkov«", () => {
    const h = izris({ ...S, vklopljen: false });
    expect(h).toContain(slZ.izklopljeno);
    expect(h).not.toContain(slZ.vprasaj);
    expect(izris({ vklopljen: true, zvezki: [] })).toContain(slZ.ni);
  });

  it("napake v besedilu vmesnika (ne surova koda), napaka ponudnika dobesedno", () => {
    expect(besediloNapake({ napaka: "zasebno" })).toBe(slZ.e_zasebno);
    expect(besediloNapake({ napaka: "glas", koda: "samoMoje" })).toBe(slZ.e_samoMoje);
    expect(besediloNapake({ napaka: "model", sporocilo: "Ponudnik ne odgovarja." })).toBe("Ponudnik ne odgovarja.");
    expect(besediloNapake({ napaka: "dokument", razlog: "velik" })).toContain("15 MB");
    expect(izris(S, null, "Napaka X")).toContain('role="alert"');
  });

  it("anglescina: vsi kljuci prevedeni, napis v meniju; stran je v meniju in v okvirju", () => {
    expect(Object.keys(enZ).sort()).toEqual(Object.keys(slZ).sort());
    for (const [k, v] of Object.entries(enZ)) expect(v, k).not.toBe(slZ[k as keyof typeof slZ]);
    nastaviJezikVmesnika("en");
    expect(izris(S)).toContain(enZ.naslov);
    expect(menijStrani("podjetje", "en").find((v) => v.id === "zvezki")?.oznaka).toBe("Notebooks");
    expect(menijStrani("osebna", "sl").find((v) => v.id === "zvezki")?.oznaka).toBe("Zvezki");
    const okvir = readFileSync(new URL("../../components/lina2/okvir.tsx", import.meta.url), "utf8");
    expect(okvir).toMatch(/aktivnaStran === "zvezki" \? <ZvezkiPanel klici=\{props\.calls\} \/>/);
    expect(okvir).toMatch(/const LASTNI[^\n]*"zvezki"/);
    const ikone = readFileSync(new URL("../../components/lina2/domov.tsx", import.meta.url), "utf8");
    expect(ikone).toMatch(/\n  zvezki: <path/);
  });
});
