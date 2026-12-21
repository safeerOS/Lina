/**
 * Lastnik 20. 12. 2026: »ko kliknem gumb pokaži linin zaslon me vrze na nalog namesto na linin navidezni zaslon«.
 * Vsi gumbi »Linin zaslon« (dok, kartica »Lina dela«, Kaj potrebuje vas) odprejo ogled zaslona, ne strani Naloge.
 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { GumbDovoli } from "../../components/lina2/nadzor-zanke.tsx";
import { OgledZaslonaVsebina } from "../../components/lina2/ogled-zaslona.tsx";

const vir = (f: string) => readFileSync(new URL(`../../components/lina2/${f}`, import.meta.url), "utf8");
const izris = (izid: Parameters<typeof OgledZaslonaVsebina>[0]["izid"]) => renderToStaticMarkup(createElement(OgledZaslonaVsebina, { izid }));

describe("gumbi »Linin zaslon« odprejo ogled", () => {
  it("dok in kartica »Lina dela« (okvir) ne vodita vec na Naloge", () => {
    const okvir = vir("okvir.tsx");
    expect(okvir).not.toMatch(/onZaslon=\{\(\) => pojdi\("racunalnik"\)\}/);
    expect(okvir).toMatch(/onZaslon=\{pokaziLininZaslon\}/);
    expect(okvir).toMatch(/<OgledZaslona \/>/);
  });
  it("Kaj potrebuje vas: »Pokaži Linin zaslon« odpre ogled", () => {
    const poz = vir("pozornost.tsx");
    expect(poz).not.toMatch(/onClick=\{\(\) => onOdpri\("racunalnik"\)\}>\{t2\("zankaPokaziZaslon"\)\}/);
    expect(poz).toMatch(/onClick=\{pokaziLininZaslon\}>\{t2\("zankaPokaziZaslon"\)\}/);
  });
});

describe("vsebina ogleda", () => {
  it("slika zaslona z opisom", () => {
    const h = izris({ slika: "data:image/jpeg;base64,eA==" });
    expect(h).toContain('src="data:image/jpeg;base64,eA=="');
    expect(h).toContain(`alt="${sl2.ogledAlt}"`);
  });
  it("izklopljen zaslon: pove to in ponudi vklop", () => {
    const h = izris({ slika: null, koda: "izklopljen" });
    expect(h).toContain(sl2.ogledIzklopljen);
    expect(h).not.toContain("<img");
  });
  it("napaka: opozorilo, brez slike", () => {
    const h = izris({ slika: null, koda: "napaka" });
    expect(h).toContain('role="alert"');
    expect(h).toContain(sl2.ogledNapaka);
  });
  it("manjka import: pove, kateri paket", () => {
    expect(izris({ slika: null, koda: "ni-import" })).toContain(sl2.ogledNiImport);
  });
  it("nalaganje: status", () => {
    expect(izris(null)).toContain(sl2.ogledNalagam);
  });
  it("besedila v sl in en", () => {
    for (const k of ["ogledAlt", "ogledIzklopljen", "ogledNapaka", "ogledNiImport", "ogledNalagam", "ogledZapri", "ogledOpis"] as const) {
      expect(sl2[k]).toBeTruthy();
      expect(en2[k]).toBeTruthy();
      expect(en2[k]).not.toBe(sl2[k]);
    }
  });
});

describe("0.2.64: ustavitev in tocka v ogledu", () => {
  it("L2b: ogled ima nadzor zanke (Ustavi, Dovoli, Zavrni) z istim zetonom, brez vnosa smeri", () => {
    expect(vir("ogled-zaslona.tsx")).toMatch(/<NadzorZanke zVnosom=\{false\} onTocka=\{/);
  });
  it("L1: slika je gumb za izbiro tocke samo, ko zanka tocko caka", () => {
    const slika = { slika: "data:image/jpeg;base64,eA==" };
    expect(izris(slika)).not.toContain("lina-ogled-tocka");
    const h = renderToStaticMarkup(createElement(OgledZaslonaVsebina, { izid: slika, onTocka: () => undefined }));
    expect(h).toMatch(/<button type="button" class="lina-ogled-tocka"/);
    expect(h).toContain(sl2.ogledTockaOpis);
    expect(h).toContain(`aria-label="${sl2.ogledTockaAria}"`);
  });
});

describe("0.2.64: »Dovoli« ne sprejme klika, namenjenega sliki", () => {
  afterEach(() => vi.useRealTimers());
  /** Gumb, kot ga izriše nadzor ob novem vprašanju; `klik` kliče njegov pravi onClick. */
  const vprasanje = () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const dovoli = vi.fn();
    const gumb = GumbDovoli({ zaposlen: false, prikazan: { current: performance.now() }, onDovoli: dovoli });
    return { dovoli, klik: (detail: number) => (gumb.props as { onClick: (e: { detail: number }) => void }).onClick({ detail }) };
  };
  it("drugi klik dvojnega klika na sliko ne dovoli dejanja; ne takoj ne pozneje", () => {
    const v = vprasanje();
    // prvi klik je izbral točko, vprašanje se je izrisalo pod kazalcem, drugi klik pade na »Dovoli«
    vi.advanceTimersByTime(120);
    v.klik(2);
    vi.advanceTimersByTime(600);
    v.klik(2);
    expect(v.dovoli).not.toHaveBeenCalled();
  });
  it("zaporedna klika: prvih 500 ms ne velja niti posamezen klik, potem velja", () => {
    const v = vprasanje();
    vi.advanceTimersByTime(499);
    v.klik(1);
    v.klik(0);
    expect(v.dovoli).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    v.klik(1);
    expect(v.dovoli).toHaveBeenCalledTimes(1);
  });
  it("tipkovnica (Enter, preslednica: detail 0) po 500 ms dela", () => {
    const v = vprasanje();
    vi.advanceTimersByTime(500);
    v.klik(0);
    expect(v.dovoli).toHaveBeenCalledTimes(1);
  });
  it("nadzor ima samo ta gumb »Dovoli« in čas šteje od vsakega novega vprašanja", () => {
    const n = vir("nadzor-zanke.tsx");
    expect(n.match(/ukaz: "dovoli"/g)).toHaveLength(1);
    expect(n).toMatch(/const gDovoli = <GumbDovoli [^\n]*prikazan=\{prikazan\}/);
    expect(n).toMatch(/useLayoutEffect\(\(\) => \{\s*prikazan\.current = performance\.now\(\);\s*\}, \[caka, st\?\.zeton\]\)/);
  });
});
