/**
 * Z1 (posvet zasnove 19. 12. 2026): Domov ima en glavni ukrep. Brez Imenika, brez podvojene kartice »Prevzeti klici« in kartice
 * »Hitre informacije«; najvec 3 zadnji klici; privzeto brez ploscic (dvojnikov menija). Izris iz podanega stanja (brez brskalnika).
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DomovPanel } from "../../components/lina2/domov.tsx";
import { UkaznaVrstica } from "../../components/lina2/ukazna-vrstica.tsx";
import { KajPotrebujeTebePogled } from "../../components/lina2/kaj-potrebuje-tebe.tsx";
import { sl2 } from "../../components/lina2/besedila.ts";
import { sl } from "./besedila.ts";
import type { BrainPublic, CallSession } from "./types.ts";

const klic = (i: number) =>
  ({
    callSid: `CA${i}`,
    updatedAt: `2026-12-1${i}T10:00:00.000Z`,
    order: { phone: `+3864011110${i}`, customerName: `Stranka ${i}` },
    from: `+3864011110${i}`,
    status: "zakljucen",
    transcript: [],
  }) as unknown as CallSession;

const domov = () =>
  renderToStaticMarkup(
    createElement(DomovPanel, {
      calls: [1, 2, 3, 4, 5, 6].map(klic),
      podjetje: "",
      linija: { kljuc: "linOznaka_odprta", ton: "ok", odpreLinijo: false } as never,
      onOdpri: () => undefined,
      brain: { nastavljen: false } as unknown as BrainPublic,
      strani: ["domov", "pogovor", "koledar", "imenik", "klic", "nastavitve"],
    }),
  );

describe("Domov: en glavni ukrep", () => {
  it("ni Imenika, ni podvojene kartice klicev in ni Hitrih informacij", () => {
    const h = domov();
    expect(h).not.toContain(`> ${sl.d2Imenik}<`);
    expect(h).not.toContain(sl2.d2BliznicaPrevzetiKlici);
    expect(h).not.toContain(sl2.d2OdpriOddelekKlicev);
    expect(h).not.toContain(sl.d2Hitre);
  });

  it("najvec 3 zadnji klici, povezava na vse klice ostane", () => {
    const h = domov();
    expect(h.match(/class="lina-zadnji-klic"/g)?.length).toBe(3);
    expect(h).toContain(sl.d2VsiKlici);
  });

  it("privzeto brez ploscic (dvojnikov menija); pozdrav je ena vrstica (h2)", () => {
    const h = domov();
    expect(h).not.toContain('class="lina-plosca"');
    expect(h).not.toContain("lina-priljubljeno");
    expect(h.match(/<h2/g)?.length).toBe(1);
  });
});

describe("Domov: ukazna vrstica je sidro (Z1, Z4, Z8)", () => {
  const vrstica = (vrednost: string) =>
    renderToStaticMarkup(createElement(UkaznaVrstica, { vrednost, onVrednost: () => undefined, onPoslji: () => undefined, onMikrofon: () => undefined }));

  it("polje ukaza in Mikrofon sta prisotna; brez gumba tipkovnice, odjave in izbirnika modela", () => {
    const h = vrstica("");
    expect(h).toMatch(new RegExp(`<input[^>]*aria-label="${sl2.iskanjeAria}"`));
    expect(h).toContain(`aria-label="${sl2.mikAria}"`);
    expect(h).not.toContain(sl2.tipkanjeAria);
    expect(h).not.toContain(sl2.navOdjava);
    expect(h).not.toContain("<select");
    expect(h).not.toContain(`aria-label="${sl2.iskanjePosli}"`);
  });

  it("Poslji se pokaze, ko je besedilo; polje ima bliznjici / in Ctrl+K", () => {
    const h = vrstica("koledar");
    expect(h).toContain(`aria-label="${sl2.iskanjePosli}"`);
    expect(h).toMatch(/<input[^>]*aria-keyshortcuts="\/ Control\+K Meta\+K"[^>]*data-ukazno-polje=""/);
  });

  it("»Kaj potrebuje tebe« na Domovu samo, ko kaj caka", () => {
    const prazno = renderToStaticMarkup(createElement(KajPotrebujeTebePogled, { stanje: { vklop: true, viri: [] } as never, nepregledaniKlici: 0, onOdpri: () => undefined, skrijPrazno: true }));
    expect(prazno).toBe("");
    const klici = renderToStaticMarkup(createElement(KajPotrebujeTebePogled, { stanje: { vklop: true, viri: [] } as never, nepregledaniKlici: 2, onOdpri: () => undefined, skrijPrazno: true }));
    expect(klici).toContain("data-kaj-potrebuje");
  });
});
