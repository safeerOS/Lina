/**
 * NALOGA-105: vrstica tajnice v kartici »Kaj potrebuje vas« (Domov). Vitest (node), izris brez nalaganja.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { KajPotrebujeTebePogled } from "../../components/lina2/kaj-potrebuje-tebe.tsx";
import { nastaviJezikVmesnika } from "./besedila.ts";
import { slF, tF } from "./besedila-founderos.ts";
import type { IzidVira } from "./kaj-potrebuje-tebe.ts";

const izris = (viri: IzidVira[]) =>
  renderToStaticMarkup(createElement(KajPotrebujeTebePogled, { stanje: { vklop: true, viri }, nepregledaniKlici: 0, onOdpri: () => undefined }));

afterEach(() => nastaviJezikVmesnika("sl"));

describe("NALOGA-105: vrstica tajnice", () => {
  it("prek nadomestka: ime ponudnika, ni rdece pike, ni stevila; je gumb (odpre Nastavitve → Možgani)", () => {
    const h = izris([{ vir: "tajnica", stevilo: 1, najstarejse: null, pot: "nadomestek", prek: "gemini" }]);
    expect(h).toContain("Tajnica deluje prek nadomestka Gemini");
    expect(h).not.toContain("lina2-pika-slaba");
    expect(h).not.toMatch(/tabular-nums">1</);
    expect((h.match(/<button type="button"/g) ?? []).length).toBe(1);
  });

  it("brez delujoce poti: rdeca pika in besedilo s popravkom", () => {
    const h = izris([{ vir: "tajnica", stevilo: 1, najstarejse: null, pot: "brez" }]);
    expect(h).toContain(slF.tajnicaBrez);
    expect(h).toContain("lina2-pika-slaba");
  });

  it("neznan id ponudnika s streznika ne pride v besedilo", () => {
    const h = izris([{ vir: "tajnica", stevilo: 1, najstarejse: null, pot: "nadomestek", prek: "<img src=x>" }]);
    expect(h).not.toContain("img");
    expect(h).toContain("Tajnica deluje prek nadomestka<");
    expect(izris([{ vir: "tajnica", stevilo: 1, najstarejse: null, pot: "nadomestek", prek: "constructor" }])).not.toContain("function");
  });

  it("slepi pregled 105 (2): napaka branja vira ni trditev »brez delujoce poti«", () => {
    const h = izris([{ vir: "tajnica", napaka: true }]);
    expect(h).not.toContain(slF.tajnicaBrez);
    expect(h).toContain(`${slF.napaka}: ${slF.tajnica}`);
  });

  it("anglesko", () => {
    nastaviJezikVmesnika("en");
    expect(izris([{ vir: "tajnica", stevilo: 1, najstarejse: null, pot: "nadomestek", prek: "claude" }])).toContain("The receptionist is working through the fallback Claude");
    expect(izris([{ vir: "tajnica", stevilo: 1, najstarejse: null, pot: "brez" }])).toContain(tF("tajnicaBrez", "en"));
  });

  it("glavna pot dela (stevilo 0): vrstice ni", () => {
    expect(izris([{ vir: "tajnica", stevilo: 0, najstarejse: null }])).toContain(slF.prazno);
  });
});
