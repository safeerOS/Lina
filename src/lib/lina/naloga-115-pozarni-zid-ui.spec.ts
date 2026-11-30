/**
 * NALOGA-115: opozorilo o pozarnem zidu Windows v kartici Moji racunalniki. Vitest (node), izris brez nalaganja.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { OpozoriloZidu } from "../../components/lina2/moji-racunalniki.tsx";
import { en, nastaviJezikVmesnika, sl } from "./besedila.ts";
import type { StanjeZidu } from "./pozarni-zid.server.ts";

const izris = (zid: StanjeZidu | null, zaposlen = false) => renderToStaticMarkup(createElement(OpozoriloZidu, { zid, zaposlen, onDovoli: () => undefined }));
const gumbi = (h: string) => (h.match(/<button /g) ?? []).length;

afterEach(() => nastaviJezikVmesnika("sl"));

describe("NALOGA-115: opozorilo o pozarnem zidu", () => {
  it("manjka: razlog, razlaga UAC in gumb", () => {
    const h = izris("manjka");
    expect(h).toContain('role="alert"');
    expect(h).toContain(sl.mrZid_manjka);
    expect(h).toContain(sl.mrZid_uac);
    expect(h).toContain(`>${sl.mrZid_gumb}</button>`);
    expect(gumbi(h)).toBe(1);
  });

  it("blokirano: svoje besedilo in gumb", () => {
    const h = izris("blokirano");
    expect(h).toContain(sl.mrZid_blokirano);
    expect(h).not.toContain(sl.mrZid_manjka);
    expect(gumbi(h)).toBe(1);
  });

  it("blokada za vec profilov: besedilo brez gumba (UAC ne bi nic spremenil)", () => {
    const h = izris("blokirano-rocno");
    expect(h).toContain(sl.mrZid_blokiranoRocnoOpis);
    expect(h).toContain('role="alert"');
    expect(gumbi(h)).toBe(0);
  });

  it("javno omrezje: besedilo brez gumba (pravila se ne siri)", () => {
    const h = izris("javno-omrezje");
    expect(h).toContain(sl.mrZid_javnoOmrezje);
    expect(gumbi(h)).toBe(0);
    expect(h).not.toContain(sl.mrZid_uac);
  });

  it("dovoljeno, izklopljen zid, neznano, Linux, brez asistentke: nic", () => {
    for (const z of ["dovoljeno", "zid-izklopljen", "neznano", "ni-windows", null] as const) expect(izris(z)).toBe("");
  });

  it("med delom je gumb onemogocen", () => {
    expect(izris("manjka", true)).toMatch(/<button [^>]*disabled=""/);
    expect(izris("manjka", false)).not.toContain("disabled");
  });

  it("anglesko", () => {
    nastaviJezikVmesnika("en");
    const h = izris("manjka");
    expect(h).toContain(en.mrZid_manjka);
    expect(h).toContain(`>${en.mrZid_gumb}</button>`);
    expect(h).not.toContain(sl.mrZid_manjka);
    expect(izris("javno-omrezje")).toContain(en.mrZid_javnoOmrezje);
  });
});
