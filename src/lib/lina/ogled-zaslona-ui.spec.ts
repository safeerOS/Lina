/**
 * Lastnik 20. 12. 2026: »ko kliknem gumb pokaži linin zaslon me vrze na nalog namesto na linin navidezni zaslon«.
 * Vsi gumbi »Linin zaslon« (dok, kartica »Lina dela«, Kaj potrebuje vas) odprejo ogled zaslona, ne strani Naloge.
 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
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
