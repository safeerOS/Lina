/**
 * NALOGA-90: kartica »Kaj potrebuje vas« (Domov) in »Stanje povezav« (Nastavitve → Dodatki). Vitest (node), izris brez nalaganja.
 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { KajPotrebujeTebePogled, StanjePovezavSeznam, odpriVir } from "../../components/lina2/kaj-potrebuje-tebe.tsx";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { nastaviJezikVmesnika } from "./besedila.ts";
import { slF, tF } from "./besedila-founderos.ts";
import { SIDRO_VIRA, STRAN_VIRA, type KajPotrebujeTebe } from "./kaj-potrebuje-tebe.ts";
import { NASTAVITVE, ZNANJE, podoknoZaRazdelek } from "./podokna-definicije.ts";
import { jeStran } from "../../components/lina2/okvir-meni.ts";

const ni = () => undefined;
const S: KajPotrebujeTebe = {
  vklop: true,
  viri: [
    { vir: "vprasanja", stevilo: 2, najstarejse: null },
    { vir: "n8n", stevilo: 0, najstarejse: null },
    { vir: "posta", stevilo: 1, najstarejse: "2026-11-29T19:30:00.000Z" },
    { vir: "poraba", stevilo: 1, najstarejse: null, stopnja: "dosezena" },
    { vir: "avtonomija", napaka: true },
  ],
};
const izris = (stanje: KajPotrebujeTebe | "napaka" | null, klici = 0) =>
  renderToStaticMarkup(createElement(KajPotrebujeTebePogled, { stanje, nepregledaniKlici: klici, onOdpri: ni, kdaj: () => "danes, 20.30" }));

afterEach(() => nastaviJezikVmesnika("sl"));

describe("NALOGA-90: kartica Kaj potrebuje vas", () => {
  it("vrstice v stalnem vrstnem redu, napaka branja vidna, skupaj brez napak, starost poste", () => {
    const h = izris(S, 3);
    expect(h).toContain(slF.naslov);
    const i = (b: string) => h.indexOf(b);
    expect(i(slF.vprasanja)).toBeGreaterThan(-1);
    expect(i(slF.vprasanja)).toBeLessThan(i(`${slF.napaka}: ${slF.avtonomija}`));
    expect(i(`${slF.napaka}: ${slF.avtonomija}`)).toBeLessThan(i(slF.posta));
    expect(i(slF.posta)).toBeLessThan(i(slF.porabaDosezena));
    expect(i(slF.porabaDosezena)).toBeLessThan(i(slF.klici));
    expect(h).not.toContain(slF.n8n);
    expect(h).toContain("seznam prebran danes, 20.30");
    expect(h).toMatch(/<span class="lina-znacka">7<\/span>/);
    expect(h).toContain("lina2-pika-slaba");
    expect((h.match(/<button type="button"/g) ?? []).length).toBe(5);
  });

  it("F6 doctor: vrstica okolja pove vsak manjkajoci del v jeziku vmesnika, brez neznanih id-jev", () => {
    const o: KajPotrebujeTebe = { vklop: true, viri: [{ vir: "okolje", stevilo: 2, najstarejse: null, manjka: ["xvfb", "atspi", "constructor" as never] }] };
    const h = izris(o);
    for (const b of [sl2.okoNaslov, sl2.okoXvfb, sl2.okoAtspi]) expect(h).toContain(b);
    expect(h).not.toContain(sl2.okoXdotool);
    expect((h.match(/data-okolje=/g) ?? []).length).toBe(2);
    expect(h).toMatch(/<button type="button" class="[^"]*min-h-11/);
    nastaviJezikVmesnika("en");
    expect(izris(o)).toContain(en2.okoXvfb);
  });

  it("prazno: besedilo »Nič ne čaka«; izklopljeno ali se nalaga: kartice ni; napaka celote je vidna (slepi pregled 90, 4)", () => {
    expect(izris({ vklop: true, viri: [] })).toContain(slF.prazno);
    expect(izris({ vklop: false, viri: [] })).toBe("");
    expect(izris(null)).toBe("");
    expect(izris("napaka")).toContain(slF.napakaCelote);
  });

  it("sidra vodijo v obstojece podokno (slepi pregled 90, 2); strani virov so v meniju", () => {
    expect(podoknoZaRazdelek(ZNANJE, `#${SIDRO_VIRA.avtonomija}`)).toBe("avtonomija");
    expect(podoknoZaRazdelek(NASTAVITVE, `#${SIDRO_VIRA.povezave}`)).toBe("dodatki");
    // stran vira je v meniju ali pa je veljaven naslov brez vnosa (Računalnik = pogled Naloge na strani Pogovor)
    for (const st of Object.values(STRAN_VIRA)) expect(jeStran(st, undefined), st).toBe(true);
  });

  it("sidro pride PO strani: pojdi() nastavi #stran, nato sidro podokna (slepi pregled 90, krog 2)", () => {
    const prej = (globalThis as { window?: unknown }).window;
    const okno = { location: { hash: "" } };
    (globalThis as { window?: unknown }).window = okno;
    try {
      const odprte: string[] = [];
      odpriVir("avtonomija", (st) => { odprte.push(st); okno.location.hash = st; });
      expect(odprte).toEqual(["znanje"]);
      expect(okno.location.hash).toBe("zn-avtonomija");
      odpriVir("vprasanja", (st) => { okno.location.hash = st; });
      expect(okno.location.hash).toBe("racunalnik");
    } finally {
      (globalThis as { window?: unknown }).window = prej;
    }
  });

  it("stran ni v meniju (osebni nacin brez Znanja): vrstica ostane, a ni gumb", () => {
    const h = renderToStaticMarkup(createElement(KajPotrebujeTebePogled, {
      stanje: { vklop: true, viri: [{ vir: "avtonomija", stevilo: 2, najstarejse: null }] },
      nepregledaniKlici: 0, onOdpri: ni, strani: ["domov", "klic", "nastavitve"],
    }));
    expect(h).toContain(slF.avtonomija);
    expect(h).not.toContain("<button");
  });

  it("anglesko", () => {
    nastaviJezikVmesnika("en");
    const h = izris(S);
    expect(h).toContain(tF("naslov", "en"));
    expect(h).toContain(tF("vprasanja", "en"));
    expect(h).not.toContain(slF.vprasanja);
  });

  // Lastnik 20. 12. 2026: na Domovu »Kaj potrebuje vas« ni vec velika kartica; isti viri (kajPotrebujeTebeFn, nepregledani klici) so
  // vrstice plosce »Potrebuje tvojo pozornost« pod oknom pogovora (pozornost.tsx), ne v desnem stolpcu. Stikalo ostane v Nastavitvah.
  // Skica lastnika 20. 12. 2026: plosca je kartica »Čaka tebe«, prva v mrezi kartic (pred »Zadnjimi klici«).
  it("viri kartice so na Domovu v kartici »Čaka tebe« (prva v mrezi kartic) in dobijo nepregledane klice", () => {
    const d = readFileSync(new URL("../../components/lina2/domov.tsx", import.meta.url), "utf8");
    const plosca = d.indexOf("<PozornostPlosca nepregledaniKlici={novih} onOdpri={onOdpri} strani={strani}");
    expect(plosca).toBeGreaterThan(d.indexOf('<div className="lina-domov-kartice">'));
    expect(plosca).toBeLessThan(d.indexOf('className="lina-karta lina-zadnji-klici"'));
    const p = readFileSync(new URL("../../components/lina2/pozornost.tsx", import.meta.url), "utf8");
    expect(p).toContain("kajPotrebujeTebeFn()");
    // pregled delte 20. 12. 2026: izracun je v cisti funkciji (pozornost.ts viriZaPlosco, preizkus v pozornost.test.ts)
    expect(p).toContain("viriZaPlosco(viri, nepregledaniKlici)");
    expect(readFileSync(new URL("../../components/lina2/pozornost.ts", import.meta.url), "utf8")).toContain("zKlici(viri.viri, nepregledaniKlici)");
    const nast = readFileSync(new URL("../../components/lina-desk.tsx", import.meta.url), "utf8");
    expect(nast).toContain("<KajPotrebujeStikalo busy={busy} onError={onError} />");
    expect(nast).toContain("<StanjePovezavPregled />");
  });
});

describe("NALOGA-90: stanje povezav", () => {
  it("zelena samo za deluje; nastavljeno ni zelena; napaka rdeca", () => {
    const h = renderToStaticMarkup(createElement(StanjePovezavSeznam, {
      napaka: false,
      povezave: [
        { id: "google", stanje: "deluje" },
        { id: "twilio", stanje: "nastavljeno" },
        { id: "sip", stanje: "napaka" },
        { id: "brave", stanje: "ni_nastavljeno" },
      ],
    }));
    const vrstica = (id: string) => h.match(new RegExp(`<li[^>]*data-povezava="${id}"[^>]*>.*?</li>`))?.[0] ?? "";
    expect(vrstica("google")).toContain("lina2-pika-ok");
    expect(vrstica("twilio")).not.toContain("lina2-pika-ok");
    expect(vrstica("twilio")).toContain(slF.nastavljeno);
    expect(vrstica("sip")).toContain("lina2-pika-slaba");
    expect(vrstica("brave")).toContain(slF.ni_nastavljeno);
    expect((h.match(/lina2-pika-ok/g) ?? []).length).toBe(1);
  });

  it("napaka branja povezav ima svoje besedilo (brez obljube ponovitve)", () => {
    const h = renderToStaticMarkup(createElement(StanjePovezavSeznam, { povezave: null, napaka: true }));
    expect(h).toContain(slF.napakaPovezav);
    expect(h).toContain('role="alert"');
  });

  it("vsi kljuci besedil imajo sl in en", () => {
    for (const k of Object.keys(slF) as Array<keyof typeof slF>) {
      expect(tF(k, "en").length).toBeGreaterThan(0);
    }
  });
});
