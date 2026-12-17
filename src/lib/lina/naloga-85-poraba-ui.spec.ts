/**
 * NALOGA-85: zaslon Poraba (danes, ta mesec, dnevna meja) in vnos v levem meniju. Vitest (node), izris PorabaPogled brez nalaganja.
 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { PorabaPogled } from "../../components/lina2/poraba.tsx";
import { menijStrani } from "../../components/lina2/okvir-meni.ts";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { nastaviJezikVmesnika } from "./besedila.ts";
import type { PovzetekPorabe } from "./meja-porabe.ts";

const ni = () => undefined;
const S: PovzetekPorabe = {
  vklop: true,
  dnevnaMejaZetonov: 100_000,
  dan: "2026-11-29",
  danes: { zetoni: 100_000, klici: 12, poPonudniku: { grok: 70_000, vertex: 30_000 } },
  mesec: { zetoni: 1_234_567, klici: 345 },
  meja: 100_000,
  odstotek: 100,
  stopnja: "dosezena",
};
const izris = (s: PovzetekPorabe) => renderToStaticMarkup(createElement(PorabaPogled, { s, onS: ni, zaposlen: false, onNadaljuj: ni, onOsvezi: ni }));

afterEach(() => nastaviJezikVmesnika("sl"));

describe("NALOGA-85: zaslon Poraba", () => {
  it("dosezena meja: vprasanje in gumb »Da, nadaljuj danes«, danes in ta mesec, po ponudniku, stikalo vklopljeno", () => {
    const h = izris(S);
    expect(h).toContain(sl2.porDosezena);
    expect(h).toContain(`>${sl2.porNadaljuj}</button>`);
    expect(h).toContain("1.234.567");
    expect(h).toContain("Grok");
    expect(h).toContain("Vertex AI");
    expect(h).toMatch(/<progress[^>]*max="100"[^>]*value="100"/);
    expect(h).toMatch(/type="checkbox" checked=""/);
  });

  it("pod mejo ni gumba; izklopljena meja pove, da Lina samo steje", () => {
    const pod = izris({ ...S, danes: { zetoni: 10, klici: 1, poPonudniku: {} }, odstotek: 0, stopnja: "pod" });
    expect(pod).not.toContain(sl2.porNadaljuj);
    const izkl = izris({ ...S, vklop: false, stopnja: "izklopljeno" });
    expect(izkl).toContain(sl2.porIzklopljeno);
    expect(izkl).not.toContain(sl2.porNadaljuj);
  });

  it("anglesko: vsi napisi iz en2, stevila v angleski obliki", () => {
    nastaviJezikVmesnika("en");
    const h = izris(S);
    expect(h).toContain(en2.porNadaljuj);
    expect(h).toContain("1,234,567");
    expect(h).not.toContain(sl2.porDosezena);
  });

  it("vnos Poraba v levem meniju (sl in en), ikona in izris strani v okvirju; vsa besedila por* v obeh jezikih in razlicna", () => {
    expect(menijStrani("podjetje").find((v) => v.id === "poraba")?.oznaka).toBe("Poraba");
    expect(menijStrani("osebna", "en").find((v) => v.id === "poraba")?.oznaka).toBe("Usage");
    const okvir = readFileSync(new URL("../../components/lina2/okvir.tsx", import.meta.url), "utf8");
    expect(okvir).toMatch(/aktivnaStran === "poraba" \? <PorabaPanel \/>/);
    expect(okvir).toMatch(/LASTNI: ReadonlyArray<Stran> = \[[^\]]*"poraba"/);
    expect(readFileSync(new URL("../../components/lina2/domov.tsx", import.meta.url), "utf8")).toMatch(/\n  poraba: <path /);
    const kljuci = Object.keys(sl2).filter((k) => k.startsWith("por") || k === "navPoraba" || k === "pogMejaNadaljujeno") as Array<keyof typeof sl2>;
    expect(kljuci.length).toBeGreaterThan(15);
    for (const k of kljuci) {
      expect(en2[k], k).toBeTruthy();
      expect(en2[k], k).not.toBe(sl2[k]);
    }
  });

  it("stikalo je tudi v Nastavitvah > Mozgani", () => {
    const desk = readFileSync(new URL("../../components/lina-desk.tsx", import.meta.url), "utf8");
    const i = desk.indexOf('"nast-mozgani": (');
    expect(i).toBeGreaterThan(0);
    const mozgani = desk.slice(i, desk.indexOf("</div>", i));
    expect(mozgani).toContain("<MejaPorabeKartica />");
  });
});
