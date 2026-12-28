/** Lina 0.2.64, vmesnik: izris tock C6, C10-b, UI-1, UI-4 do UI-8, T5, T6 in cistega Domova iz podanega stanja (brez brskalnika) ter vezave, ki jih izris ne pokaze. */
import { readFileSync } from "node:fs";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { DejanjaKlica } from "../../components/lina2/dejanja-klica.tsx";
import { DokIzris } from "../../components/lina2/dok.tsx";
import { DomovPanel } from "../../components/lina2/domov.tsx";
import { LinaDela } from "../../components/lina2/lina-dela.tsx";
import { StanjeGlave } from "../../components/lina2/okvir.tsx";
import { menijStrani, skupineMenija } from "../../components/lina2/okvir-meni.ts";
import { PozornostPlosca } from "../../components/lina2/pozornost.tsx";
import { PrevzetiKliciPanel } from "../../components/lina2/prevzeti-klici.tsx";
import { UkaznaVrstica } from "../../components/lina2/ukazna-vrstica.tsx";
import { oznakaLinije } from "./oznaka-linije.ts";
import { razlogVzroka } from "./providers.ts";
import type { BrainPublic, CallSession } from "./types.ts";

const nic = () => undefined;
const beri = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const klic = (i: number, d: object = {}, order: object = {}) =>
  ({ callSid: `CA${i}`, updatedAt: `2026-12-1${i}T10:00:00.000Z`, startedAt: `2026-12-1${i}T09:58:00.000Z`, order: { phone: "", customerName: `Stranka ${i}`, confirmed: false, violations: [], ...order }, from: `+3864011110${i}`, status: "zakljucen", transcript: [{ role: "stranka", text: `Besede ${i}`, at: "" }], ...d }) as unknown as CallSession;
const domov = (d: Partial<ComponentProps<typeof DomovPanel>> = {}) =>
  renderToStaticMarkup(createElement(DomovPanel, { calls: [], linija: oznakaLinije(false, "ne"), telefonLinije: "ne", onOdpri: nic, brain: { nastavljen: false } as unknown as BrainPublic, strani: ["domov", "klic", "linija", "telefon", "nastavitve"], ...d }));

describe("Domov", () => {
  it("UI-1: preklop razporeda je skupina dveh gumbov; brez izbire velja sedanji Domov", () => {
    const h = domov();
    expect(h).toContain('data-pogled="asistentka"');
    expect(h).toMatch(new RegExp(`role="group" aria-label="${sl2.domPogled}"><button type="button" aria-pressed="false">${sl2.pozTajnica}</button><button type="button" aria-pressed="true">${sl2.domPogledAsistentka}</button>`));
    // kar caka lastnika in delo Line sta v DOM obeh razporedov (Tajnica skrije samo mirujoco kartico)
    expect(h).toContain("data-pozornost");
    const css = beri("../../components/lina2/lina2.css");
    expect(css).toMatch(/\[data-pogled="tajnica"\] \.lina-dela-karta:not\(:has\(\.lina-dela:not\(\[data-nacin="miruje"\], \[data-nacin="neznano"\]\)\)\) \{ display: none; \}/);
    expect(css).not.toMatch(/data-pogled="tajnica"\][^{]*\.lina-pozornost[^{]*\{[^}]*display: none/);
  });

  it("UI-6: prazna kartica klicev pokaze tri korake; urejen korak nima gumba, neznano stanje telefona ga ne ponudi", () => {
    const h = domov();
    const koraki = h.slice(h.indexOf('<ol class="lina-uvod">'), h.indexOf("</ol>", h.indexOf('<ol class="lina-uvod">')));
    expect(koraki.match(/<li>/g)?.length).toBe(3);
    expect(koraki).toContain("<select");
    expect(koraki).toContain(`>${sl2.navTelefon}</button>`);
    expect(koraki).toContain(`>${sl2.uvodIzberiMozgane}</button>`);
    const t = domov({ telefonLinije: "seznanjen" });
    expect(t).not.toContain(`>${sl2.navTelefon}</button>`);
    expect(t).toContain(sl2.uvodKoncano);
    expect(domov({ telefonLinije: null })).not.toContain(`>${sl2.navTelefon}</button>`);
    // vse urejeno: brez uvoda, obstojeci naslednji korak
    const vse = domov({ telefonLinije: "povezan", mozgani: true });
    expect(vse).not.toContain("lina-uvod");
    expect(vse).toContain(sl2.domPreveriLinijo);
  });

  it("isto sporocilo enkrat: da nekaj caka, pove samo naslov kartice s stevilom; vrstice so brez predpone", () => {
    const besedilo = (h: string) => h.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    const caka = besedilo(domov({ zanka: { faza: "caka_potrditev", cilj: "Uredi mapo" }, calls: [klic(1)] }));
    expect(caka.match(/Čaka (?:vas|tebe|na vas)|Potrebuje vnos/g)).toEqual([sl2.domCakaTebe]);
    expect(caka).toContain(`${sl2.domCakaTebe} 1 `);
    // druge skupine ostanejo stevci in njihove vrstice povedo svoje stanje (niso »kar caka«)
    const plosca = renderToStaticMarkup(createElement(PozornostPlosca, { nepregledaniKlici: 0, onOdpri: nic, vrstice: ["ni narejeno: izvoz"], zanka: { faza: "caka_tebe", cilj: "Prijava" }, potrditev: null, onPotrdi: nic }));
    expect(plosca.match(/aria-expanded="false"[^>]*>Neuspešno <strong>1<\/strong>/g)?.length).toBe(1);
    expect(plosca.match(/lina-pozornost-stevec/g)?.length).toBe(1);
    expect(plosca.match(/lina-znacka-stanja"/g)?.length).toBe(1);
    expect(plosca).toMatch(new RegExp(`data-stanje="napaka"[^>]*>(?:(?!</li>).)*${sl2.sdNapaka}`));
    // seznam brez svojega stevca poimenuje naslov kartice in ga ni mogoce zapreti
    const naslov = /<ul id="[^"]*-vnos"(?![^>]*hidden)[^>]*aria-labelledby="([^"]+)"/.exec(plosca)?.[1];
    expect(naslov).toBeTruthy();
    expect(plosca).toContain(`id="${naslov}"`);
    expect(plosca).not.toContain(sl2.zankaNaslov);
  });

  it("Tajnica: brez cipov, »Klici danes« je v glavi kartice klicev, velik gumb telefona samo tam; kartice so visoke po vsebini", () => {
    const d = beri("../../components/lina2/domov.tsx");
    expect(d).toMatch(/\{pogled === "tajnica" \? null : \(\s*<ul className="lina-domov-cipi"/);
    expect(d).toMatch(/pogled === "tajnica" \? <span className="lina-karta-stevilo">\{t2\("domCipKlici"\)\}: \{stevilo\(klicevZdaj\)\}<\/span> : null/);
    expect(d).toMatch(/ponudiTelefon && pogled === "tajnica" \? <button type="button" className="lina-gumb-glavni/);
    const css = beri("../../components/lina2/lina2.css");
    expect(css).toMatch(/\[data-pogled="tajnica"\] \.lina-domov-kartice \{ display: flex; flex-direction: column;/);
    expect(css).toMatch(/\[data-pogled="tajnica"\] \.lina-domov-kartice > \* \{ flex: none;/);
  });

  it("misel dneva dobi isto uro kot pozdrav", () => {
    expect(beri("../../components/lina2/domov.tsx")).toContain('<MotivacijaBesedilo rezerva={t("d2MajhniKoraki")} zdaj={zdaj} />');
    const m = beri("../../components/lina2/mediji.tsx");
    const telo = m.slice(m.indexOf("export function MotivacijaBesedilo"), m.indexOf("\n}\n", m.indexOf("export function MotivacijaBesedilo")));
    expect(telo).toContain("miselZaUro(pogled, zdaj)");
    expect(telo).toContain('{t2("motNaslov")}{m.oznaka ? ` · ${t2(m.oznaka)}` : ""}');
    expect(telo).toMatch(/slovensko && !noc \? dnevnaMotivacijaFn\(\) : motivacijaStanjeFn\(\)/);
    expect(telo).toContain("[slovensko, noc, delDneva]");
  });

  it("Zadnji klici v Asistentki: gumb telefona je majhen v glavi kartice; klici so v oknu, ki pokaze samo cele vrstice", () => {
    const h = domov({ calls: [1, 2, 3, 4].map((i) => klic(i)) });
    const kartica = h.slice(h.indexOf('class="lina-karta lina-zadnji-klici"'));
    const glava = kartica.slice(0, kartica.indexOf("</h3>"));
    expect(glava).toMatch(new RegExp(`<button type="button" class="lina-gumb-majhen[^"]*">${sl2.navTelefon}</button>`));
    expect(kartica).not.toContain("lina-gumb-glavni");
    expect(kartica).toMatch(/<div class="lina-zadnji-okno"><ul class="lina-zadnji-seznam">/);
    const css = beri("../../components/lina2/lina2.css");
    // skrita vrstica ohrani visino (meritev) in nima fokusa; okno je ne pokaze na pol
    expect(css).toMatch(/\.lina-zadnji-seznam > li\[data-skrit\] \{ visibility: hidden; \}/);
    expect(css).toMatch(/\.lina-zadnji-okno \{[^}]*min-height: 0;[^}]*overflow: hidden;/);
    expect(beri("../../components/lina2/domov.tsx")).toMatch(/data-skrit=\{i >= vidnih \? "" : undefined\}/);
  });

  it("UI-5: ob klicih »Poveži telefon« samo, ko telefona ni IN linija racunalnika ne sprejema", () => {
    const gumb = new RegExp(`>${sl2.navTelefon}</button>`);
    expect(domov({ calls: [klic(1)] })).toMatch(gumb);
    expect(domov({ calls: [klic(1)], linija: oznakaLinije(true, "ne") })).not.toMatch(gumb);
    expect(domov({ calls: [klic(1)], telefonLinije: null })).not.toMatch(gumb);
    expect(domov({ calls: [klic(1)], telefonLinije: "povezan" })).not.toMatch(gumb);
  });
});

it("C10-b: ukazno polje je vecvrsticno in ne odreze prilepljene naloge pri 500 znakih", () => {
  const h = renderToStaticMarkup(createElement(UkaznaVrstica, { vrednost: "prva\ndruga", onVrednost: nic, onPoslji: nic, onMikrofon: nic }));
  expect(h).toMatch(/<textarea[^>]*rows="1"[^>]*maxLength="4000"[^>]*>prva\ndruga<\/textarea>/);
  expect(beri("../../components/lina2/ukazna-vrstica.tsx")).toMatch(/e\.key !== "Enter" \|\| e\.shiftKey \|\| e\.nativeEvent\.isComposing/);
});

describe("C6: naloga orkestratorja v doku in kartici", () => {
  const naloge = { caka: 1, tece: 0, cilj: "Preglej disk", vrstica: "Berem velikosti", ustavi: "o-1" };
  const dok = (d: object) => renderToStaticMarkup(createElement(DokIzris, { d: null, glas: "mirno", vnosov: 0, nadzorDrugje: false, napoved: true, onMikrofon: nic, onPozornost: nic, onZaslon: nic, naloge, ...d }));
  it("dok pove, kaj caka, z Odpri in Ustavi; napove se enkrat; neuspela ustavitev je vidna", () => {
    const h = dok({});
    expect(h).toContain('data-stanje="caka"');
    expect(h).toContain(`>${sl2.pozOdpri}</button>`);
    expect(h).toContain(`>${sl2.zankaUstavi}</button>`);
    expect(h).toContain(`${sl2.dokCaka}: Preglej disk</p>`);
    expect(h).not.toContain(sl2.sdPripravljena);
    expect(dok({ napakaNaloge: sl2.dokUstaviNapaka })).toMatch(new RegExp(`role="alert"[^>]*>.*${sl2.dokUstaviNapaka}`));
  });
  it("Domov: dok brez podvojenih gumbov, kartica ima cilj, zadnjo vrstico in gumba", () => {
    expect(dok({ vnosDrugje: true })).not.toContain(`>${sl2.pozOdpri}</button>`);
    const k = renderToStaticMarkup(createElement(LinaDela, { d: null, onZaslon: nic, naloge }));
    expect(k).toContain('data-nacin="naloga"');
    for (const b of ["Preglej disk", "Berem velikosti", `>${sl2.pozOdpri}</button>`, `>${sl2.zankaUstavi}</button>`]) expect(k).toContain(b);
    expect(renderToStaticMarkup(createElement(LinaDela, { d: null, onZaslon: nic, naloge: { ...naloge, ustavi: null } }))).not.toContain(`>${sl2.zankaUstavi}</button>`);
  });
});

describe("Klici", () => {
  it("T5, T6: naslednji korak po klicu; brez vsebine ni gumbov", () => {
    const d = { kdo: "Ana", telefon: "+38640000001", cas: "22. 12.", sporocilo: "Prosim za klic", povratni: true, pravila: {} };
    const h = renderToStaticMarkup(createElement(DejanjaKlica, { ...d, onVAsistentko: nic }));
    expect(h).toContain(`>${sl2.kliciVAsistentki}</button>`);
    expect(h).toMatch(new RegExp(`aria-expanded="false"[^>]*>${sl2.kliciOpomni}</button>`));
    expect(renderToStaticMarkup(createElement(DejanjaKlica, { ...d, povratni: false }))).toBe("");
  });
  it("UI-4: klic z Domova ima odprt prepis in lahko dobi fokus; drugi ostanejo zaprti", () => {
    const h = renderToStaticMarkup(createElement(PrevzetiKliciPanel, { calls: [klic(1, {}, { dosegljiv: "jutri" }), klic(2), klic(3, {}, { povprasevanje: "Omara po meri" })], zacetniKlic: "CA1", onVAsistentko: nic }));
    expect(h.split(sl2.kliciPrepisNaslov).length - 1).toBe(1);
    expect(h.match(/<li tabindex="-1"/g)?.length).toBe(1);
    expect(h).toContain('data-akcija="povratni-klic"');
    // tudi povprasevanje brez zapisanega sporocila gre v osnutek; klic brez znacke nima gumba
    expect(h.split(`>${sl2.kliciVAsistentki}</button>`).length - 1).toBe(2);
  });
});

describe("Kaj narediti ob napaki in zastoju", () => {
  it("UI-6: »Možgani niso povezani« v glavi je gumb, povezani mozgani so besedilo", () => {
    const g = (mozgani: boolean) => renderToStaticMarkup(createElement(StanjeGlave, { oznaka: oznakaLinije(true, "ne"), mozgani, onOdpriLinijo: nic, onOdpriMozgane: nic }));
    expect(g(false)).toContain(`<button type="button" class="lina2-stanje-gumb">${sl2.mozganiNe}</button>`);
    expect(g(true)).not.toContain("<button");
  });
  it("UI-7: ikona gumba »Nekaj se je zataknilo« ni zvonec obvestil in se v stranskem meniju ne ponovi", () => {
    const okvir = beri("../../components/lina2/okvir.tsx");
    const gumb = /onClick=\{zataknilo\}>\s*<Ikona ime="(\w+)" \/>/.exec(okvir)?.[1];
    const stranska = okvir.slice(okvir.indexOf('<aside className="lina2-stranska">'), okvir.indexOf("</aside>"));
    const stalne = [...stranska.matchAll(/<Ikona ime="(\w+)" \/>/g)].map((m) => m[1]!);
    expect(gumb).toBeTruthy();
    for (const nacin of ["osebna", "podjetje"]) {
      const s = skupineMenija(menijStrani(nacin, "sl"), "domov");
      const vidne = [...stalne, ...[...s.glavno, ...s.dno].map((n) => n.ikona)];
      expect(vidne.filter((i) => i === gumb), nacin).toEqual([gumb]);
    }
    expect(gumb).not.toBe("zvonec");
    expect(beri("../../components/lina2/domov.tsx")).toMatch(new RegExp(`\\n  ${gumb}: <`));
  });
  it("UI-8: kljuc in dobroimetje povesta, kje se to uredi", () => {
    for (const v of ["kljuc", "dobroimetje"] as const) expect(razlogVzroka("openai", v)).toMatch(/Nastavitve → Možgani/);
  });
});

describe("Vezave (izvorna koda)", () => {
  const okvir = beri("../../components/lina2/okvir.tsx");
  const pogovor = beri("../../components/lina2/pogovor.tsx");
  const css = beri("../../components/lina2/lina2.css");
  it("Pogovor: vnosno polje se ne skrci in ni v delu, ki se pomika; visina okna je iz razporeda, ne ugibanje", () => {
    expect(pogovor).toMatch(/<div className="lina-pogovor-nad-poljem [^"]*min-h-0 overflow-y-auto[^"]*">/);
    expect(pogovor).toMatch(/\{vrsticaVrste\}\s*<\/div>\s*<div className="mx-auto w-full max-w-\[42rem\] shrink-0">\s*<form/);
    expect(pogovor).toContain('<section className="lina-pogovor-okvir flex flex-1 flex-col lg:flex-row w-full gap-4 overflow-hidden" data-nacin={nacin}>');
    expect(css).toMatch(/\.lina2-glavni:has\(\.lina-pogovor-okvir\) \{ height: 100dvh;/);
    expect(css).toMatch(/\.lina2-okvir:has\(\.lina-pogovor-okvir\[data-nacin="pogovor"\]\) \{ height: 100dvh;/);
    // Naloge v enem stolpcu in nizkem oknu: naloga dobi polno visino (za pravilom z visino okna, sicer bi to zmagalo)
    const nizko = css.search(/@media \(width<1024px\) and \(height<48rem\) \{\n  \.lina-pogovor-okvir\[data-nacin="naloge"\] \{ flex: none; height: auto; \}\n  \.lina2-vsebina > \.lina2-pogovor-platno:has\(> div > \.lina-pogovor-okvir\[data-nacin="naloge"\]\) \{ flex: none; \}\n\}/);
    expect(nizko).toBeGreaterThan(css.indexOf('.lina-pogovor-okvir[data-nacin="naloge"] { height: calc(100vh'));
    expect(nizko).toBeGreaterThan(css.indexOf(".lina-pogovor-okvir { flex: 1 1 0; min-height: 0; }"));
  });
  it("ozko okno: vnosi menija so ikone, ime ostane za bralnik zaslona; rob vrste je zabrisan", () => {
    const ozko = css.slice(css.indexOf(".lina2-stranska .lina2-nav-gumb:not([aria-current]) .lina2-nav-besedilo {"));
    const pravilo = ozko.slice(0, ozko.indexOf("}"));
    expect(pravilo).toContain("clip-path: inset(50%)");
    expect(pravilo).not.toMatch(/display: none|visibility: hidden/);
    expect(css).toMatch(/\.lina2-stranska::after \{[^}]*position: sticky;[^}]*linear-gradient[^}]*pointer-events: none;/);
  });
  it("lupina in dok preklopita mikrofon z isto funkcijo; ob zaprtju strani funkcije ni vec", () => {
    expect(beri("../../../lupina/main.js")).toContain("window.__linaMikrofon ? (window.__linaMikrofon(), true) : false");
    expect(okvir).toMatch(/w\.__linaMikrofon = \(\) => mikrofonRef\.current\(\);\s*return \(\) => \{ delete w\.__linaMikrofon; \};/);
    expect(okvir).toContain("onMikrofon={preklopiMikrofon}");
  });
  it("UI-7 in T6 dasta besedilo SAMO v ukazno polje (osnutek), nikoli ga ne posljeta", () => {
    for (const f of [/function zataknilo\(\) \{[\s\S]*?\n {2}\}/, /onVAsistentko=\{\(b\) => \{[\s\S]*?\n {16}\}\}/]) {
      const telo = f.exec(okvir)?.[0] ?? "";
      expect(telo).toContain("setIskanje(");
      expect(telo).not.toMatch(/setUkaz\(|posljiUkaz\(/);
    }
  });
  it("izgovorjeni »ustavi« je pred odlocitvijo, kam s prepisom; delni prepis je samo prikaz", () => {
    const u = pogovor.indexOf("else if (jeUkazUstavi(izid.besedilo)) void ustaviVse(false);");
    expect(u).toBeGreaterThan(0);
    expect(u).toBeLessThan(pogovor.indexOf("const kam = kamSPrepisom("));
    expect(pogovor).toContain("obDelnem: (b) => { if (ziv.current) setDelni(b); }");
    expect(pogovor.match(/\bdelni\b/g)?.length).toBeLessThanOrEqual(4);
  });
  it("nova besedila so v obeh jezikih in razlicna", () => {
    for (const k of ["zatGumb", "zatVprasanje", "kliciOsnutek", "kliciOpomni", "uvodNaslov", "domPogled"] as const) expect(en2[k]).not.toBe(sl2[k]);
    for (const b of [sl2.kliciOsnutek, en2.kliciOsnutek]) expect(b).toMatch(/\{glava\}.*\{sporocilo\}/);
  });
});
