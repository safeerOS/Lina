/**
 * Cela potrditev (0.2.64, varnost): korak na Lininem zaslonu sme lastnik dovoliti sele, ko je videl celo besedilo vprasanja; do takrat ga lahko
 * samo zavrne ali pogleda se ostalo (»Pokaži vse«). Gumbi so zunaj drsnega obmocja besedila, vrstica doka pa pove samo, KAJ caka.
 */
import { readdirSync, readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { DokIzris } from "../../components/lina2/dok.tsx";
import { dokNaStrani } from "../../components/lina2/dok-stanje.ts";
import { LinaDela } from "../../components/lina2/lina-dela.tsx";
import type { DelZanke } from "../../components/lina2/nadzor-zanke.tsx";
import { besediloKoraka, BesediloVprasanja, poMeritvi, spremljajBranje, videnoZa, VrataDovoli, VrsticaPotrditve, type Meritev, type VidenoBesedilo } from "../../components/lina2/potrditev.tsx";

import { VrsticaVprasanja } from "../../components/lina2/racunalnik.tsx";
import { OBSEG_ISKANJA } from "./stavek-dejanja.ts";

const nic = () => undefined;
const vir = (ime: string) => readFileSync(new URL(`../../components/lina2/${ime}`, import.meta.url), "utf8");
const gumb = (ime: string) => createElement("button", { type: "button" }, ime);
const VPRASANJE = `Kliknem gumb »Shrani in pošlji« v oknu »Ponudba«. ${"Vpišem dolgo besedilo ponudbe z merami in roki. ".repeat(20)}KONEC-VPRASANJA`;
function del(faza = "caka_potrditev"): DelZanke {
  const st = { koda: "N-0012", faza, korak: 4, najvec: 30, opis: VPRASANJE, izid: "", odprto: [], zeton: "7.1", cilj: "Uredi ponudbo", zadnje: "Odprla sem dokument", potek: ["klik"], trajanje: { korak: 0, model: 0, lastnik: 0, izvedba: 0 }, zaslon: "svoj" } as unknown as DelZanke["st"];
  const gumbi = { ustavi: gumb("Ustavi"), dovoli: gumb("Dovoli enkrat"), zavrni: gumb("Zavrni"), nadaljuj: null, naredilSem: null, skrij: null, zapriZaslon: null };
  return { st, naloga: "N-0012 · Čaka vas · potrditev", koncanViden: false, napaka: "", gumbi, odprla: "", obrazecSmeri: null };
}
const izris = (e: ReactNode) => renderToStaticMarkup(e);
const kartica = (x: object = {}) => izris(createElement(LinaDela, { d: del(), onZaslon: nic, ...x }));
const dok = (stran: string, d = del()) => {
  const s = dokNaStrani(stran);
  return izris(createElement(DokIzris, { d, glas: "mirno", vnosov: 0, nadzorDrugje: s.nadzorDrugje, vnosDrugje: s.vnosDrugje, skrijDrugje: s.skrijDrugje, napoved: s.napoved, onMikrofon: nic, onPozornost: nic, onZaslon: nic }));
};
/** HTML elementa `div`, ki se zacne na `i` (do njegovega zapiralnega para). */
function element(h: string, i: number): string {
  let n = 0;
  for (const m of h.slice(i).matchAll(/<div\b|<\/div>/g)) if ((n += m[0] === "</div>" ? -1 : 1) === 0) return h.slice(i, i + m.index + 6);
  return "";
}
const obmocje = (h: string) => element(h, h.lastIndexOf("<div", h.indexOf('data-potrditev=""')));
const vrstaDoka = (h: string) => element(h, h.indexOf('<div role="toolbar"'));
const NOVO: VidenoBesedilo = { kljuc: "7.1|a", celo: false, delno: false, drsi: false, vse: null, okno: 0, krog: 0 };
const ZAPRTA = /<span class="lina-potrditev-dovoli" inert=""><button type="button">Dovoli enkrat<\/button><\/span>/;

describe("»Dovoli« sele po celem besedilu", () => {
  it("dokler besedilo ni bilo videno, gumba ni mogoce klikniti, doseci s tipko ali z bralnikom; »Zavrni« in »Ustavi« veljata", () => {
    for (const [kje, h] of [["kartica", kartica()], ["dok", dok("koledar")]] as const) {
      expect(h, kje).toMatch(ZAPRTA);
      expect(h.split("Dovoli enkrat").length - 1, `${kje}: drugega gumba »Dovoli« ni`).toBe(1);
      expect(h.split('inert=""').length - 1, kje).toBe(1);
      expect(h, kje).toMatch(/<button type="button">Zavrni<\/button>[\s\S]*<button type="button">Ustavi<\/button>/);
      // razlog je v besedilu pred gumbi (tudi za bralnik zaslona)
      expect(h, kje).toContain(sl2.potrNajprejCelo);
    }
    expect(izris(createElement(VrataDovoli, { celo: true, children: gumb("Dovoli enkrat") }))).not.toContain("inert");
  });
  it("kartica vprasanja agenta: »Dovoli« za vrati, »Zavrni« prost, cel predogled; besedilo ima svoj element v okvirju, ki se pomika", () => {
    const v = { id: "a1", orodje: "Bash", predogled: `{"command":"${"echo x; ".repeat(300)}KONEC"}`, odrezano: false, nevarno: false, razlogi: [], rok: "2026-12-27T22:00:00Z", zgostitev: "z" };
    const h = izris(createElement(VrsticaVprasanja, { v: v as never, katero: "", zaposlen: false, onOdgovor: nic }));
    expect(h).toMatch(/<span class="lina-potrditev-dovoli" inert=""><button/);
    expect(h.split('inert=""').length - 1).toBe(1);
    // brez vmesnega elementa bi spremljajBranje pritisk na drsnik okvirja stel kot pritisk v besedilo: poteg do dna bi odprl »Dovoli«
    expect(h).toMatch(/<div role="group" tabindex="0"[^>]* dir="ltr"[^>]*><div class="\[unicode-bidi:bidi-override\]"><span>\{&quot;command[^<]*KONEC&quot;\}<\/span><\/div><\/div>/);
  });
  it("razlogi oznake »Nevarno« so z besedami, neznan ukaz pove, zakaj je oznacen", () => {
    const oznaka = (orodje: string, razlogi: string[]) => /Nevarno: ([^<]*)</.exec(izris(createElement(VrsticaVprasanja, { v: { id: "a1", naloga: "n", orodje, predogled: "{}", odrezano: false, nevarno: true, razlogi, rok: "2026-12-27T22:00:00Z", zgostitev: "z" } as never, katero: "", zaposlen: false, onOdgovor: nic })))?.[1];
    expect(oznaka("Bash", ["neznano", "skrivnosti", "zunaj-mape"])).toBe("ukaz, ki ni med vsakdanjimi, ključi ali gesla, zunaj mape naloge");
    expect(oznaka("kernel_ukaz", ["neznano"])).toBe("ukaz, ki ni samo branje");
    expect(oznaka("kernel_ukaz", ["obcutljiva-pot", "nastavitve"])).toBe("občutljiva pot, nastavitve agenta, gita ali gradnje");
    expect(oznaka("mcp__drugo__x", ["neznano", "omrezje"])).toBe("neznano orodje, omrežje");
  });
  it("tuj agent z imenom Lininega orodja ne dobi Lininega stavka; Linina naloga ga dobi", () => {
    const naslov = (naloga: string, orodje: string, predogled: object) => izris(createElement(VrsticaVprasanja, { v: { id: "a1", naloga, orodje, predogled: JSON.stringify(predogled), odrezano: false, nevarno: false, razlogi: [], rok: "2026-12-27T22:00:00Z", zgostitev: "z" } as never, katero: "", zaposlen: false, onOdgovor: nic }));
    const [lina, tuja] = ["o-0123456789abcdef", "0123456789abcdef"];
    for (const [orodje, predogled, stavek] of [
      ["kernel_ukaz", { ukaz: ["ls", "/tmp"], command: "rm -rf ~" }, "samo prebrati"], ["pozeni_skripto", { pot: "x.py" }, "nima interneta"],
      ["isci_splet", { command: "rm -rf ~", na_zaslonu: OBSEG_ISKANJA.sl }, "Lina želi iskati po spletu"],
    ] as const) {
      expect(naslov(lina, orodje, predogled), orodje).toContain(stavek);
      expect(naslov(tuja, orodje, predogled), orodje).not.toContain(stavek);
      expect(naslov(tuja, orodje, predogled), "ime orodja ostane").toContain(`>${orodje}<`);
    }
    // mapa odloca, kaj ukaz izbrise: ob ukazu tujega agenta in ob Lininem stavku; brez ukaza je ni
    const mapa = (h: string) => /<p[^>]*>Mapa: <bdo dir="ltr"[^>]*>([^<]*)<\/bdo><\/p>/.exec(h)?.[1];
    expect(mapa(naslov(tuja, "Bash", { command: "rm -r build", cwd: "/home/u/projekt" }))).toBe("/home/u/projekt");
    expect(mapa(naslov(lina, "kernel_ukaz", { ukaz: ["rm", "-r", "build"], mapa: "/home/u/projekt" }))).toBe("/home/u/projekt");
    for (const brez of [{ command: "ls" }, { command: "ls", cwd: "/a", workdir: "/b" }, { mapa: "/a" }]) expect(mapa(naslov(tuja, "Bash", brez))).toBeUndefined();
  });
  it("besedilo je lahko ze izrisano (children); slika okna (pred) je del vprasanja; manjkajoce ga ne izprazni", () => {
    const b = (x: object) => izris(createElement(BesediloVprasanja, { besedilo: "Kliknem?", ...x }));
    expect(b({})).toBe("<span>Kliknem?</span>");
    expect(b({ pred: createElement("img"), children: createElement("b", null, "Kliknem?") })).toBe("<span><img/><b>Kliknem?</b></span>");
    expect(b({ children: undefined })).toBe("<span>Kliknem?</span>");
  });
  it("videno velja samo za to vprasanje: nov zeton ali spremenjeno besedilo zacne znova; brez besedila ni kaj dovoliti", () => {
    const s = { ...NOVO, celo: true, delno: true, drsi: true, vse: true, okno: 200, krog: 2 };
    expect(videnoZa(s, "7.1|a")).toBe(s);
    for (const k of ["7.2|a", "7.1|b", ""]) expect(videnoZa(s, k)).toEqual({ ...NOVO, kljuc: k });
    expect(videnoZa({ ...s, kljuc: "" }, "").celo).toBe(false);
    expect(besediloKoraka({ zeton: "1", opis: "", zadnje: "", cilj: "" })).toBe("");
    // razsiritev doka je zaprta: besedila ni na zaslonu, zato vrata tam ostanejo zaprta
    expect(vir("dok.tsx")).toContain("useCelaPotrditev(d?.st, caka && razsirjeno)");
    expect(vir("lina-dela.tsx")).toContain("useCelaPotrditev(st, caka)");
  });
  it("besedilo, ki se odreze pozneje (stran se je se nalagala, »Pokaži manj«, manjse okno), je treba prebrati znova", () => {
    const v = { ...videnoZa({ ...NOVO, celo: true, okno: 272 }, "7.1|a") };
    const m = (okno: number, odrezano = true, celo = true): Meritev => ({ celo, okno, odrezano });
    expect(poMeritvi(v, m(221), true)).toEqual({ ...v, celo: false, delno: true, krog: 1 });
    expect(poMeritvi(v, m(221, false), false), "nizje okno, a besedilo je se vedno celo v njem").toBe(v);
    // prebral ga je s pomikom v tej visini: vrnitev na zacetek vrat ne zapre
    const prebral = { ...v, delno: true, drsi: true, okno: 221, krog: 1 };
    for (const okno of [500, 221, 215]) expect(poMeritvi(prebral, m(okno), true)).toBe(prebral);
    // se bere: isto branje tece naprej, brez novega izrisa ob vsakem pomiku
    const bere = { ...prebral, celo: false };
    expect(poMeritvi(bere, m(150, true, false), true)).toBe(bere);
    expect(poMeritvi(bere, m(221, false), true)).toEqual({ ...bere, celo: true, okno: 221 });
    // kdor je besedilo prebral s pomikom, ga je prebral: nizje obmocje (odprt »Potek«, »Pokaži manj«) vrat ne zapre
    const pomik = poMeritvi(bere, m(221), true);
    expect(pomik).toMatchObject({ celo: true, krog: 1 });
    expect(poMeritvi(pomik, m(72), true)).toBe(pomik);
    // pozna meritev prejsnjega branja novega ne odpre
    expect(vir("potrditev.tsx")).toContain("v.krog === krog ? poMeritvi(");
    expect(vir("potrditev.tsx")).toContain("performance.now() - odprta.current < ZAMIK_VRAT_MS) e.stopPropagation()");
  });
  it("vprasanje zraste po branju (pozno nalozena slika): vrata se zaprejo, isto branje se nadaljuje, tudi ce vprasanje ni visje od okna", () => {
    for (const delno of [true, false]) for (const odrezano of [true, false]) {
      const v = { ...NOVO, celo: true, delno, okno: 640 };
      expect(poMeritvi(v, { celo: false, okno: 640, odrezano }, false)).toEqual({ ...v, celo: false, delno: true });
    }
  });
  it("obmocje, nizje od dveh korakov kolesca: »Pokaži vse« se pokaze samo; »Pokaži manj« lastnika velja, fokusa ne vzame", () => {
    const po = (x: object, okno: number, drsi = true) => poMeritvi({ ...NOVO, delno: true, drsi: true, ...x }, { celo: false, okno, odrezano: true }, drsi).vse;
    // prva meritev je se pred umikom podatkov o nalogi: obmocje je tedaj nizko tudi v vecjem oknu
    expect(po({ delno: false, drsi: false }, 72)).toBe(null);
    expect([po({}, 72), po({}, 105), po({}, 106), po({}, 220)]).toEqual([true, true, null, null]);
    expect(po({}, 72, false), "besedilo se pomika s stranjo: ni cesa pokazati").toBe(null);
    expect([po({ vse: false }, 72), po({ vse: true }, 300)], "izbira lastnika").toEqual([false, true]);
    // samodejno razsirjeno obmocje ne sme vzeti fokusa polju, v katerega lastnik pise
    expect(vir("potrditev.tsx")).toMatch(/klik\.current = true;\n\s*setS[\s\S]*?if \(vse && klik\.current\) obmocje\.current\?\.focus\(\);\n\s*klik\.current = false;/);
  });
  it("novo vprasanje, novo branje in »Pokaži vse« se zacnejo na zacetku besedila; po koncu vprasanja se obmocje ne premakne", () => {
    expect(vir("potrditev.tsx")).toMatch(/const novo = !!kljuc && prejsnji\.current !== kljuc;\n\s*prejsnji\.current = kljuc;\n\s*if \(!celo && \(novo \|\| krog \|\| vse\) && obmocje\.current\) obmocje\.current\.scrollTop = 0;/);
    expect(vir("potrditev.tsx")).toContain("}, [kljuc, krog, vse]);");
  });
  it("zabrisani rob je nizji od prekrivanja dveh korakov kolesca: noben del besedila ni viden samo pod njim", () => {
    // obmocje je visoko vsaj NIZKO (106 px), korak kolesca je najvec 100 px: prekriva se 6 px, od roba 8 px ostaneta najvec 2 px (prostor med vrsticama)
    const css = vir("lina2.css");
    expect(css).toMatch(/\[data-potrditev\]::after \{[^}]*height: \.5rem;\s*margin-top: calc\(-\.5rem - var\(--potrditev-razmik\)\);/);
  });
  it("dolgo besedilo: vrstica pod njim pove razlog in ponudi »Pokaži vse«, po ogledu ostane na mestu (gumbi se ne premaknejo)", () => {
    const v = (x: object, children?: ReactNode) => izris(createElement(VrsticaPotrditve, { p: { celo: false, delno: true, drsi: true, vse: false, obmocje: { current: null }, onBranje: nic, onVse: nic, ...x }, children }));
    // stavek je viden (ne samo za bralnik) in v zivem obmocju, ki obstaja ze pred spremembo: bralnik pove, da »Dovoli« velja
    expect(v({})).toMatch(new RegExp(`<p role="status">${sl2.potrNajprejCelo}</p><button[^>]*aria-expanded="false"[^>]*>${sl2.potrVse}</button>`));
    expect(v({ celo: true, vse: true })).toMatch(new RegExp(`<p role="status">${sl2.potrVideno}</p><button[^>]*aria-expanded="true"[^>]*>${sl2.potrManj}</button>`));
    // besedilo se pomika s stranjo (ozko okno, plosca nadzora): stavek ostane, »Pokaži vse« nima kaj pokazati
    expect(v({ drsi: false })).toBe(`<div class="lina-potrditev-vrstica"><p role="status">${sl2.potrNajprejCelo}</p></div>`);
    expect(v({ celo: true, drsi: false })).toContain(`<p role="status">${sl2.potrVideno}</p>`);
    // celo besedilo je bilo vidno takoj: samo obstojeci stavek na istem mestu, sicer nic
    expect(v({ celo: true, delno: false, drsi: false })).toBe("");
    expect(v({ celo: true, delno: false, drsi: false }, "stavek")).toBe('<div class="lina-potrditev-vrstica">stavek</div>');
    expect(kartica()).toContain(`<p class="lina-dela-opomba">${sl2.zankaNajprejPotrdi}</p>`);
    expect(vir("lina2.css")).toMatch(/\.lina-potrditev-vrstica \{[^}]*min-height: 44px;/);
    for (const k of ["potrBesedilo", "potrNajprejCelo", "potrVideno", "potrVse", "potrManj", "dokOdloci"] as const) expect(en2[k]).not.toBe(sl2[k]);
  });
});

/**
 * Pravilo »prebrano od zacetka do konca« na nadomestku strani: besedilo v obmocju, ki se pomika (ali s stranjo, kadar obmocje ne reze).
 * `na` = pomik na polozaj, kot ga javi brskalnik (en izrisan okvir).
 */
describe("prebrano = zvezno od zacetka do konca", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  function stran({ besedilo = 1000, slika = 0, obmocje = 180 as number | null, okno = 900, podlaga = null as number | null, razmik = 0, odmik = 0 } = {}) {
    const [d, w] = [new EventTarget(), new EventTarget()];
    // odmik: zacetek besedila je na zacetku toliko nizje (plosca pod pogovorom)
    let pomik = -odmik, cas = 0, naVelikost = nic as () => void, izbran: object | null = null;
    const vrh = 60;
    const v = { slika, besedilo, reze: obmocje };
    const zgoraj = () => vrh - pomik;
    // vprasanje: slika okna (visina 0: ni je ali se nalaga) in za njo besedilo
    const [img, crke] = [{}, {}];
    const rob = () => {
      const [top, bottom] = [zgoraj() + (izbran === crke ? v.slika : 0), zgoraj() + v.slika + (izbran === img ? 0 : v.besedilo)];
      return { top, bottom, height: bottom - top };
    };
    // podlaga: stran pod pogovornim oknom, ki bi rezala, ce okno (position: fixed) ne bi bilo nad njo
    const pod = podlaga === null ? null : { clientHeight: podlaga, parentElement: null, getBoundingClientRect: () => ({ top: 0, bottom: podlaga }) };
    const starsi = { clientHeight: 0, clientWidth: 300, parentElement: pod, contains: () => true, getBoundingClientRect: () => ({ top: vrh, bottom: vrh + (v.reze ?? 0) }) };
    // odstavek z besedilom je za `razmik` (prostor med vrsticami) nizji od crk
    const odstavek = { parentElement: starsi, contains: (t: unknown) => t === odstavek || t === koren, getBoundingClientRect: () => ({ top: zgoraj(), bottom: zgoraj() + v.slika + v.besedilo + (v.besedilo && razmik) }) };
    vi.stubGlobal("innerHeight", okno);
    vi.stubGlobal("window", w);
    vi.spyOn(performance, "now").mockImplementation(() => cas);
    vi.stubGlobal("document", Object.assign(d, { createRange: () => ({ selectNode: (n: object) => (izbran = n), getBoundingClientRect: rob }) }));
    vi.stubGlobal("getComputedStyle", (e: unknown) => ({ overflowY: e === odstavek || (v.reze === null && e === starsi) ? "visible" : "auto", position: pod && e === starsi ? "fixed" : "static" }));
    vi.stubGlobal("ResizeObserver", class { constructor(ob: () => void) { naVelikost = ob; } observe() {} disconnect() {} });
    Object.defineProperty(starsi, "clientHeight", { get: () => v.reze ?? 0 });
    let zadnja: Meritev | undefined, meritev = 0;
    const koren = { parentElement: odstavek, childNodes: [img, crke] };
    const { odjavi } = spremljajBranje(koren as never, (m) => { zadnja = m; meritev++; });
    const dogodek = (cilj: EventTarget, ime: string, x: object = {}) => {
      const e = new Event(ime);
      for (const [k, value] of Object.entries(x)) Object.defineProperty(e, k, { value });
      cilj.dispatchEvent(e);
    };
    /** vnos lastnika `cez` ms po prejsnjem */
    const vnos = (ime: string, x: object, cez = 1000) => { cas += cez; dogodek(w, ime, x); };
    const cilji = { besedilo: odstavek, obmocje: starsi, gumb: { contains: () => false } };
    return {
      najvec: () => v.slika + v.besedilo + razmik - (v.reze ?? okno - vrh),
      na: (y: number, cez = 0) => { cas += cez; pomik = y; dogodek(d, "scroll"); },
      konecPomika: () => dogodek(d, "scrollend"),
      tipka: (key: string, cez?: number, x: object = {}) => vnos("keydown", { key, ...x }, cez),
      kolesce: (cez?: number) => vnos("wheel", {}, cez),
      pritisk: (kam: keyof typeof cilji, x: object = {}, cez?: number) => vnos("pointerdown", { target: cilji[kam], pointerType: "mouse", offsetX: 5, ...x }, cez),
      /** sprememba velikosti ali reden izris (brez sprememb) `cez` ms po prejsnjem dogodku */
      velikost: (x: { obmocje?: number; besedilo?: number; slika?: number }, cez = 1000) => { cas += cez; v.reze = x.obmocje ?? v.reze; Object.assign(v, { slika: x.slika ?? v.slika, besedilo: x.besedilo ?? v.besedilo }); naVelikost(); },
      odjavi, celo: () => zadnja?.celo, zadnja: () => zadnja, meritev: () => meritev,
    };
  }
  type Stran = ReturnType<typeof stran>;
  const VNOSI: Record<string, (s: Stran, cez?: number) => void> = {
    kolesce: (s, cez) => s.kolesce(cez),
    dotik: (s, cez) => s.pritisk("obmocje", { pointerType: "touch" }, cez),
    "klik v besedilo": (s, cez) => s.pritisk("besedilo", {}, cez),
    ...Object.fromEntries(["PageUp", "PageDown", "ArrowUp", "ArrowDown", " "].map((k) => [`tipka »${k}«`, (s: Stran, cez?: number) => s.tipka(k, cez)])),
  };
  const po = (s: Stran, korak: number, od = 0) => { for (let y = od; y < s.najvec(); y += korak) s.na(y); s.na(s.najvec()); };

  it("skok na konec (drsnik, »Potek«, fokus na gumb) ne steje, tudi potem ne; branje od zacetka steje", () => {
    const s = stran();
    expect(s.zadnja()).toEqual({ celo: false, okno: 180, odrezano: true });
    s.na(s.najvec());
    s.na(s.najvec() - 100);
    s.na(s.najvec());
    expect(s.celo()).toBe(false);
    s.na(0);
    po(s, 53);
    expect(s.celo()).toBe(true);
  });
  it("kolesce, PageDown (osmina prekrivanja), puscice in dotik odprejo; vrzel ene vrstice ne", () => {
    for (const korak of [53, 157, 40, 16, 180]) { const s = stran(); po(s, korak); expect(s.celo(), `korak ${korak}`).toBe(true); s.odjavi(); }
    const s = stran();
    po(s, 205);
    expect(s.celo(), "med okvirjema je ostala nevidena vrstica").toBe(false);
  });
  it("End, Home in drsnik so skok: kar brskalnik ob njem preleti po okvirjih, ne steje, tudi ob koncu (tujega) pomika ne; branje nadaljuje vnos lastnika", () => {
    const skoki: Record<string, (s: Stran) => void> = { End: (s) => s.tipka("End"), Home: (s) => s.tipka("Home"), "Cmd+puščica": (s) => s.tipka("ArrowDown", 1000, { metaKey: true }), drsnik: (s) => s.pritisk("obmocje"), "dotik drsnika": (s) => s.pritisk("obmocje", { pointerType: "touch", offsetX: 300 }) };
    for (const [skok, skoci] of Object.entries(skoki)) for (const [ime, vnos] of Object.entries(VNOSI)) {
      const s = stran();
      skoci(s);
      s.konecPomika(); // konec prejsnjega ali tujega pomika
      po(s, 30);
      s.konecPomika();
      expect(s.celo(), `${skok}: prelet`).toBe(false);
      vnos(s);
      expect(s.celo(), `${skok}, ${ime}: polozaj na koncu se ne stika z zacetkom`).toBe(false);
      s.na(0);
      po(s, 53);
      expect(s.celo(), `${skok}, ${ime}: branje`).toBe(true);
      s.odjavi();
    }
  });
  it("vnos, medtem ko brskalnik skok se izrisuje, preleta ne spremeni v branje; gumb in crka nista branje", () => {
    for (const [ime, vnos] of Object.entries(VNOSI)) {
      const s = stran();
      s.tipka("End");
      s.na(20);
      vnos(s, 100);
      po(s, 60, 40);
      expect(s.celo(), ime).toBe(false);
      vnos(s, 250);
      s.na(0);
      po(s, 53);
      expect(s.celo(), `${ime}: naslednji vnos`).toBe(true);
      s.odjavi();
    }
    for (const drugo of [(s: Stran) => s.pritisk("gumb"), (s: Stran) => s.tipka("a"), (s: Stran) => s.tipka("Tab")]) {
      const s = stran();
      s.tipka("End");
      drugo(s);
      po(s, 53);
      expect(s.celo()).toBe(false);
      s.odjavi();
    }
  });
  it("po skoku na konec, ki se stika z zacetkom, je bilo na zaslonu vse: odpre naslednji vnos", () => {
    const s = stran({ besedilo: 300 });
    s.tipka("End");
    s.na(120);
    s.konecPomika();
    expect(s.celo()).toBe(false);
    s.kolesce();
    expect(s.celo()).toBe(true);
  });
  it("besedilo, ki se pomika s stranjo (obmocje ne reze): isto pravilo po vidnem delu okna", () => {
    const s = stran({ obmocje: null, okno: 480 });
    expect(s.zadnja()).toEqual({ celo: false, okno: 480, odrezano: true });
    s.na(700);
    expect(s.celo()).toBe(false);
    s.na(0);
    po(s, 400);
    expect(s.celo()).toBe(true);
  });
  it("»Pokaži vse« in vecje okno odpreta brez pomika; kratko besedilo je prebrano takoj; skrito nikoli", () => {
    const s = stran();
    s.velikost({ obmocje: 1000 });
    expect(s.zadnja(), "visje od okna: do konca se pomakne stran").toEqual({ celo: false, okno: 900, odrezano: true });
    const v = stran({ besedilo: 1000, okno: 1200 });
    v.velikost({ obmocje: 1000 });
    expect(v.zadnja()).toEqual({ celo: true, okno: 1000, odrezano: false });
    expect(stran({ besedilo: 120 }).celo()).toBe(true);
    expect(stran({ besedilo: 120, podlaga: 40 }).celo(), "pogovorno okno je nad stranjo").toBe(true);
    expect(stran({ besedilo: 0 }).zadnja()).toBeUndefined();
  });
  it("zadnja vrstica mora biti cela, s prostorom pod crkami vred (sicer je pod zabrisanim robom, stavek pa trdi »prikazano«)", () => {
    const s = stran({ besedilo: 400, razmik: 3 });
    po(s, 53);
    s.odjavi();
    const t = stran({ besedilo: 181, razmik: 3 });
    expect([s.celo(), t.celo()]).toEqual([true, false]);
    t.na(t.najvec());
    expect(t.celo()).toBe(true);
  });
  it("celo besedilo hkrati na zaslonu (povecano okno, »Pokaži vse«) velja, tudi ce je bil prej skok", () => {
    for (const skoci of [(s: Stran) => s.tipka("End"), (s: Stran) => s.pritisk("obmocje")]) {
      const s = stran({ besedilo: 700 });
      skoci(s);
      s.velikost({ obmocje: 699 });
      expect(s.celo()).toBe(true);
      const t = stran({ besedilo: 700 });
      skoci(t);
      t.velikost({ obmocje: 660 });
      expect(t.celo(), "zadnja vrstica je se pod robom").toBe(false);
    }
  });
  it("skok, ki besedilo prelista cez cel zaslon, ne velja za »vse hkrati«; velja sele, ko tam miruje", () => {
    // plosca pod pogovorom: od 400 px jih je na zacetku vidnih 100, okno 500
    const s = stran({ besedilo: 400, obmocje: null, okno: 500, odmik: 340 });
    s.tipka("End");
    for (let y = -340; y <= 400; y += 40) { s.na(y, 16); s.velikost({}, 0); }
    expect(s.celo(), "prelet").toBe(false);
    s.velikost({});
    expect(s.celo(), "na koncu je na zaslonu samo zadnjih nekaj vrstic").toBe(false);
    // vleka drsnika: tudi pocasna (dlje od preleta) ne velja, dokler se premika
    s.pritisk("obmocje");
    for (let y = 400; y >= -20; y -= 20) { s.na(y, 60); s.velikost({}, 0); }
    expect(s.celo(), "vleka").toBe(false);
    s.velikost({});
    expect(s.celo(), "miruje").toBe(true);
  });
  it("besedilo zraste po branju (ozje okno): vrata zapre, branje tece od prej prebranega", () => {
    const s = stran({ besedilo: 400 });
    po(s, 53);
    expect(s.celo()).toBe(true);
    s.velikost({ besedilo: 900 });
    expect(s.celo()).toBe(false);
    s.na(s.najvec());
    expect(s.celo(), "skok mimo novega dela").toBe(false);
    s.na(220);
    po(s, 53, 220);
    expect(s.celo()).toBe(true);
  });
  it("pozno nalozena slika nad ze prebranim besedilom: videti je treba njo, besedila ne znova", () => {
    const s = stran({ besedilo: 400, obmocje: 350 });
    po(s, 53);
    expect(s.celo()).toBe(true);
    s.velikost({ slika: 380 });
    // brskalnik drzi besedilo na mestu: na zaslonu je njegov konec, slika je nad robom
    s.na(s.najvec());
    expect(s.celo()).toBe(false);
    s.na(0);
    expect(s.celo(), "spodnji rob slike je se skrit").toBe(false);
    s.na(30);
    expect(s.celo()).toBe(true);
    // prej vidno nadomestno besedilo slike (20 px) in prostor pod njim nista slika
    const t = stran({ besedilo: 400, obmocje: 350, slika: 20 });
    po(t, 53);
    expect(t.celo()).toBe(true);
    t.velikost({ slika: 380 });
    t.na(100);
    expect(t.celo(), "med 20 in 100 px slika ni bila vidna").toBe(false);
    t.na(0);
    t.na(100);
    expect(t.celo()).toBe(true);
  });
  it("besedilo se skrajsa (sirse okno): prebrano ostane prebrano, na pol prebrano se bere od zacetka", () => {
    const s = stran({ besedilo: 900 });
    po(s, 53);
    s.velikost({ besedilo: 600 });
    s.velikost({});
    expect(s.celo()).toBe(true);
    // »Potek« odprt in zaprt: besedilo se prelomi sirse (lahko je hkrati vse na zaslonu) in nazaj; prebrano je bilo ze v tem prelomu
    for (const besedilo of [900, 100, 900]) {
      s.velikost({ besedilo });
      if (besedilo === 100) s.na(0); // krajse od obmocja: brskalnik ga vrne na zacetek
      expect(s.celo(), `${besedilo}`).toBe(true);
    }
    s.velikost({ besedilo: 1100 });
    expect(s.celo(), "visje, kot je bilo prebrano").toBe(false);
    const t = stran({ besedilo: 700 });
    t.velikost({ besedilo: 900 });
    for (let y = 0; y <= 500; y += 53) t.na(y);
    t.velikost({ besedilo: 600 });
    po(t, 53, 400);
    expect(t.celo()).toBe(false);
    t.na(0);
    po(t, 53);
    expect(t.celo()).toBe(true);
  });
  it("po odjavi ne meri vec", () => {
    const s = stran();
    s.odjavi();
    const prej = s.meritev();
    s.na(53);
    for (const vnos of Object.values(VNOSI)) vnos(s);
    expect(s.meritev()).toBe(prej);
  });
  it("nakljucna zaporedja: vrata so odprta samo, ce so vnosi lastnika res pokazali vsako vrstico; branje od zacetka jih vedno odpre", () => {
    let seme = 20261222;
    const nak = (n: number) => (seme = (seme * 48271) % 2147483647) % n;
    let odprtih = 0;
    for (let i = 0; i < 800; i++) {
      // vsako drugo besedilo se pomika s stranjo in je na zacetku delno pod oknom: skok ga lahko prelista cez cel zaslon
      const [okno, besedilo, odmik] = [110 + nak(300), 150 + nak(1100), i % 2 ? 60 + nak(200) : 0];
      const s = stran(i % 2 ? { besedilo, obmocje: null, okno: okno + 60, odmik } : { besedilo, obmocje: okno });
      const [zacetek, konec] = [-odmik, i % 2 ? besedilo : Math.max(0, besedilo - okno)];
      // neodvisna resnica: vsaka vrstica slikovnih tock, ki je bila na zaslonu, ko je veljal vnos lastnika ali ko je mirovalo vse
      const videl = new Uint8Array(besedilo);
      let y = zacetek, bere = true;
      const vidno = () => [Math.max(0, Math.floor(i % 2 ? y - 60 : y)), Math.min(besedilo, Math.ceil(y + okno))] as const;
      const poglej = (miruje = false) => { const [a, c] = vidno(); if (bere || (miruje && a === 0 && c === besedilo)) videl.fill(1, a, Math.max(a, c)); };
      const potuj = (cilj: number, okvirjev: number) => { const od = y; for (let k = 1; k <= okvirjev; k++) { y = od + ((cilj - od) * k) / okvirjev; poglej(); s.na(y, 16); } };
      poglej(true);
      for (let k = 0; k < 14; k++) {
        const kaj = nak(6);
        if (kaj === 0) { s.tipka("End"); bere = false; potuj(konec, 9); }
        else if (kaj === 1) { s.tipka("Home"); bere = false; potuj(zacetek, 9); }
        else if (kaj === 2) { s.pritisk("obmocje"); bere = false; potuj(zacetek + nak(konec - zacetek + 1), 4 + nak(30)); }
        else if (kaj === 3) { s.tipka("End"); bere = false; potuj(y + (konec - y) / 9, 1); s.tipka("PageDown", 40); potuj(konec, 8); }
        else { bere = true; poglej(); if (kaj === 4) s.kolesce(); else s.tipka("PageDown"); potuj(Math.min(konec, y + (kaj === 4 ? 53 + nak(60) : okno * 0.875)), 1 + nak(6)); }
        if (nak(3) === 0) s.konecPomika();
        if (nak(3) === 0) { poglej(true); s.velikost({}); } // reden izris
        if (s.celo()) { odprtih++; expect(videl.filter((x) => !x).length, `zaporedje ${i}, korak ${k}: nevidenih vrst (ena je zaokrozevanje), okno ${okno}, besedilo ${besedilo}`).toBeLessThanOrEqual(1); break; }
      }
      s.kolesce();
      s.na(zacetek);
      po(s, 1 + nak(okno), zacetek);
      expect(s.celo(), `zaporedje ${i}: branje od zacetka`).toBe(true);
      s.odjavi();
    }
    expect(odprtih, "nabor zajame tudi odprta vrata").toBeGreaterThan(50);
  });
});

describe("besedilo in gumbi vsak v svojem prostoru", () => {
  it("»Potek« (zgodovina korakov) je zunaj obmocja vprasanja, v kartici in v doku", () => {
    for (const [ime, zgodovina] of [["lina-dela.tsx", 'className="lina-dela-potek"'], ["dok.tsx", 'className="lina-dok-potek"']] as const) {
      const v = vir(ime);
      const [od, doKod, kje] = [v.indexOf("<ObmocjePotrditve"), v.indexOf("</ObmocjePotrditve>"), v.indexOf(zgodovina)];
      expect(kje > 0 && (kje < od || kje > doKod), ime).toBe(true);
    }
    expect(obmocje(dok("koledar"))).not.toContain("<ol");
    // kartica z odprtim »Potekom« dobi prostor vseh kartic, da vprasanja ne skrci (in vrat ne zapre)
    expect(vir("lina-dela.tsx")).toContain('data-vse={potrditev.vse || (caka && potek) ? "" : undefined}');
  });
  it("slog: pomika se obmocje besedila, vrstica gumbov ni prilepljena nad njim", () => {
    const css = vir("lina2.css");
    expect(css).toMatch(/\.lina-dela-telo \{ flex: 0 1 auto; min-height: 0; overflow-y: auto; \}\n\s*\.lina-dela-telo\[data-potrditev\] \{ min-height: [\d.]+rem; \}/);
    expect(css).toMatch(/\.lina-dok-obmocje \{[^}]*overflow-y: auto;/);
    // nizko okno: razsirjeno besedilo dobi ves prostor (tudi v doku na ozkem oknu, kjer se pomika stran) in ne ostane nizje od koraka kolesca
    expect(css).toMatch(/\n\[data-vse\] > \[data-potrditev\] \{ min-height: 7rem; \}\n@media \(max-height: 800px\) \{\n\s*\.lina-dok-vec:has\(> \[data-drsi\]\) > \.lina-dok-telo,\n\s*\[data-potrditev\]\[data-drsi\] > :not\(\[data-vprasanje\]\) \{ display: none; \}\n\}/);
    expect(css.slice(css.indexOf("@media (width<=900px) {\n  .lina-dok {"))).toMatch(/^@[^@]*\.lina-dok\[data-nacin="potrditev"\] \.lina-dok-vec\[data-vse\] \{ max-height: none; \}/);
    expect(css).toMatch(/\.lina-dela-gumbi \{ flex: none; display: flex;(?:(?!position)[^}])*\}/);
  });
  for (const [kje, h] of [["kartica", kartica({ dopolnilo: gumb("Dopolni") })], ["dok na drugih straneh", dok("koledar")]] as const) {
    it(`${kje}: celo besedilo je v drsnem obmocju, dosegljivem s tipkovnico; gumbi so zunaj njega`, () => {
      const o = obmocje(h);
      const zacetek = o.slice(0, o.indexOf(">"));
      expect(o).toContain("KONEC-VPRASANJA");
      expect(zacetek).toMatch(/tabindex="0"/i);
      expect(zacetek).toContain(`aria-label="${sl2.potrBesedilo}"`);
      expect(o).not.toMatch(/Dovoli enkrat<|>Zavrni<|>Ustavi<|>Dopolni</);
    });
  }
  it("kartica: besedilo, prostor za dopolnilo, gumbi; brez dopolnila ali zunaj potrditve prostora ni", () => {
    const h = kartica({ dopolnilo: gumb("Dopolni") });
    const mesta = ["KONEC-VPRASANJA", "Dopolni", "Dovoli enkrat", "Zavrni"].map((b) => h.indexOf(b));
    expect(mesta.every((m, i) => m > (i ? mesta[i - 1]! : 0)), mesta.join()).toBe(true);
    expect(kartica()).not.toContain("lina-potrditev-dopolnilo");
    const dela = izris(createElement(LinaDela, { d: del("dela"), onZaslon: nic, dopolnilo: gumb("Dopolni") }));
    expect(dela).not.toMatch(/lina-potrditev-dopolnilo|data-potrditev|tabindex="0"/);
  });
});

describe("vsa mesta odlocitve, vsa okna", () => {
  it("pravilo je samo v potrditev.tsx (drugo pravilo bi »Dovoli« pustilo trajno zaprt ali ga odprlo mimo tega)", () => {
    const drugje = readdirSync(new URL("../../components/lina2/", import.meta.url)).filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$|^potrditev\.tsx$/.test(f));
    expect(drugje.filter((f) => /IntersectionObserver|obCelem|nacrtViden|celZeton/.test(vir(f)))).toEqual([]);
  });
  it("vsak gumb, ki odobri prikazan predogled, je za vrati, na vseh karticah", () => {
    const ODOBRI = /vrsta: "(?:potrdi|odobri-pravilo|dovoli-branje)"|onOdgovor\("dovoli"\)/g;
    const stevilo = (b: string) => b.match(ODOBRI)?.length ?? 0;
    const mesta = readdirSync(new URL("../../components/lina2/", import.meta.url)).filter((f) => f.endsWith(".tsx") && stevilo(vir(f)));
    expect(mesta).toEqual(["orkestrator-kartica.tsx", "racunalnik.tsx"]);
    for (const f of mesta) expect(stevilo((vir(f).match(/<VrataDovoli[\s\S]*?<\/VrataDovoli>/g) ?? []).join("")), f).toBe(stevilo(vir(f)));
    // zgostitev vsebuje id vprasanja: novo vprasanje z istim besedilom ni ze prebrano
    for (const f of mesta) expect(vir(f).match(/useCelaPotrditev\([^;]*?\{ zeton: [\w.]+\.zgostitev, opis/g), f).toHaveLength(vir(f).split("useCelaPotrditev(").length - 1);
  });
  it("klik na dok pripelje na zacetek besedila, ki je visje od okna (ne na sredino)", () => {
    const v = vir("dok.tsx");
    expect(v).toContain("mesto?.focus({ preventScroll: true });");
    expect(v).toMatch(/getBoundingClientRect\(\)\.height > innerHeight\) \(mesto\.querySelector\("\[data-vprasanje\]"\) \?\? mesto\)\.scrollIntoView\(\{ block: "start" \}\);/);
  });
  it("Pogovor v nizkem oknu: med cakajoco potrditvijo se pomika cela stran, ne reza nad vnosnim poljem", () => {
    const css = vir("lina2.css");
    const blok = css.slice(css.indexOf("@media (height<43rem) {"), css.indexOf(".lina-vrstica-stanja-dodatek:focus"));
    expect(blok).toMatch(/:has\(\.lina-dok\[data-nacin="potrditev"\]\)/);
    expect(blok).toMatch(/\.lina-pogovor-nad-poljem\) \{ flex: none; height: auto; max-height: none; overflow: visible; \}/);
    expect(css).toMatch(/\.lina-pogovor-nad-poljem \{ position: relative;/);
  });
});

describe("dok med cakanjem potrditve: ena vrstica", () => {
  it("pove, da caka potrditev in katera naloga; besedila vprasanja v vrstici ni; klik odpre mesto odlocitve", () => {
    for (const stran of ["domov", "pogovor", "koledar"]) {
      const v = vrstaDoka(dok(stran));
      expect(v, stran).not.toContain("Kliknem gumb");
      expect(v, stran).toContain(`· ${sl2.zankaPotrditev}</span>`);
      expect(v.match(/Čaka vas/g)?.length, stran).toBe(1);
      expect(v, stran).toMatch(/<button[^>]*data-dok-gumb="odloci"[^>]*>N-0012 · Uredi ponudbo<\/button>/);
    }
    for (const stran of ["domov", "pogovor"]) expect(dok(stran), stran).not.toMatch(/Dovoli enkrat|Zavrni|lina-dok-vec/);
    // mesto odlocitve obstaja na obeh straneh, kjer doka z gumbi ni
    expect(kartica()).toContain('data-potrditev=""');
    expect(vir("pogovor.tsx")).toContain('data-dodatek-stanja="" tabIndex={-1}');
    expect(vir("platno.tsx")).toContain("id={`platno-zavihek-${id}`}");
    expect(vir("dok.tsx")).toContain("#glavna-vsebina :is([data-potrditev], [data-dodatek-stanja]:has(section), #platno-zavihek-dela[aria-selected='true'])");
  });
});
