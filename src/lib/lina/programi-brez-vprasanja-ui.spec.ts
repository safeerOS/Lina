/**
 * Nastavitve > Dovoljenja, razdelek »Programi brez vprašanja« (lastnik 21. 12. 2026). Vitest (node), izris brez nalaganja.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { ProgramiBrezVprasanja } from "../../components/dovoljenja-nastavitve.tsx";
import { nastaviJezikVmesnika } from "./besedila.ts";
import { enD, slD } from "./besedila-dovoljenja.ts";
import type { DovoljenProgram } from "./dovoljeni-programi.server.ts";

const izris = (programi: DovoljenProgram[]) =>
  renderToStaticMarkup(createElement(ProgramiBrezVprasanja, { programi, zaposlen: false, cas: () => "21. 12. 2026", onPreklici: () => undefined }));
const DOLG = `sh -c 'XAPP_FORCE_GTKWINDOW_ICON=x firefox <a href="x">&amp; *krepko* ${"/dolga/pot".repeat(30)}'`;
const VNOS: DovoljenProgram = { id: "org.primer.Slikar", ime: "Slikar <b>&", potrditev: DOLG, cas: "2026-12-21T00:00:00.000Z" };

afterEach(() => nastaviJezikVmesnika("sl"));

describe("Programi brez vprašanja", () => {
  it("prazen seznam: besedilo brez gumba (sl in en)", () => {
    expect(izris([])).toBe(`<p>${slD.programiPrazno}</p>`);
    nastaviJezikVmesnika("en");
    expect(izris([])).toBe(`<p>${enD.programiPrazno}</p>`);
  });
  it("en vnos: dolg ukaz z < > & * kot besedilo, gumb z dostopnim imenom (sl in en)", () => {
    const h = izris([VNOS]);
    expect(h).not.toContain("<b>");
    expect(h).not.toContain('<a href');
    expect(h).toContain("Slikar &lt;b&gt;&amp;");
    expect(h).toContain("&lt;a href=&quot;x&quot;&gt;&amp;amp; *krepko*");
    expect(h).toContain("/dolga/pot".repeat(30));
    expect(h).toContain(`aria-label="${slD.preklici}: Slikar &lt;b&gt;&amp;"`);
    expect((h.match(/<button /g) ?? []).length).toBe(1);
    expect(h).toContain('type="button"');
    nastaviJezikVmesnika("en");
    expect(izris([VNOS])).toContain(`aria-label="${enD.preklici}: Slikar &lt;b&gt;&amp;"`);
  });
});
