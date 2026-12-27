/** Seje na zavihku Računalnik: seznam sej in okvir »Čaka tebe« (izris iz podanega stanja). */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CakaTebe, MapaNaloge, PopravekSeje, SejeSeznam } from "../../components/lina2/seje.tsx";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { sejeAgentovIz } from "../../components/lina2/racunalnik.tsx";
import type { VrsticaSeje } from "./seje.ts";

const seje: VrsticaSeje[] = [
  { id: "o-1", naslov: "Naredi stran", stanje: "caka", cas: "2026-12-06T10:00:00.000Z", odlocitev: "listina" },
  { id: "o-2", naslov: "Popravi preizkuse", stanje: "dela", cas: "2026-12-06T09:00:00.000Z", odlocitev: null },
  { id: "o-3", naslov: "Preglej dnevnik", stanje: "narejeno", cas: "2026-12-05T09:00:00.000Z", odlocitev: null },
  { id: "o-4", naslov: "Posodobi odvisnosti", stanje: "ustavljeno", cas: "2026-12-05T08:00:00.000Z", odlocitev: null },
];
const seznam = (izbrana: string | null, prva?: string) => renderToStaticMarkup(createElement(SejeSeznam, { seje, izbrana, onIzberi: () => undefined, prva }));
const caka = (odlocitev: "listina" | "odobritev" | "vprasanje" | "nadaljuj", n: unknown, p: unknown) =>
  renderToStaticMarkup(createElement(CakaTebe, { odlocitev, n: n as never, p: p as never, zaposlen: false, onUkaz: async () => true }));

describe("seznam sej", () => {
  it("vsaka seja ima naslov in stanje z besedo; izbrana je označena", () => {
    const h = seznam("o-2");
    for (const del of ["Naredi stran", "Popravi preizkuse", sl2.sejeSCaka, sl2.sejeSDela, sl2.sejeNaslov]) expect(h).toContain(del);
    expect(h.match(/aria-current="page"/g)?.length).toBe(1);
    expect(h).toMatch(/aria-current="page"[^>]*>(?:(?!<\/button>).)*Popravi preizkuse/s);
  });

  it("seje so v skupinah Čaka tebe, Dela, Zadnje (stanje pove naslov skupine, ne barva); ustavljena to pove z besedo", () => {
    const h = seznam(null);
    const mesto = (x: string) => h.indexOf(x);
    for (const g of [sl2.sejeSCaka, sl2.sejeSDela, sl2.sejeZadnje]) expect(h).toContain(`<h3 class="px-3 pb-1 text-xs text-[var(--color-moss)]">${g}</h3>`);
    expect(mesto(sl2.sejeSCaka)).toBeLessThan(mesto("Naredi stran"));
    expect(mesto("Naredi stran")).toBeLessThan(mesto(`>${sl2.sejeSDela}<`));
    expect(mesto(`>${sl2.sejeSDela}<`)).toBeLessThan(mesto("Popravi preizkuse"));
    expect(mesto("Popravi preizkuse")).toBeLessThan(mesto(`>${sl2.sejeZadnje}<`));
    expect(h.match(new RegExp(`<span>${sl2.sejeSUstavljeno}</span>`, "g"))?.length).toBe(1);
    // skupina brez sej nima naslova
    expect(renderToStaticMarkup(createElement(SejeSeznam, { seje: seje.slice(1, 2), izbrana: null, onIzberi: () => undefined }))).not.toContain(`>${sl2.sejeZadnje}<`);
  });

  it("»Zdaj«: živa seja pokaže dejanje kot besedilo in minute dela namesto ure; brez podatka ostane ura", () => {
    const h = (d: Partial<VrsticaSeje>) => renderToStaticMarkup(createElement(SejeSeznam, { seje: [{ ...seje[1]!, ...d }], izbrana: null, onIzberi: () => undefined }));
    const zivo = h({ zdaj: "Berem <b>poročilo</b>", delaMs: 125_000 });
    expect(zivo).toContain("Berem &lt;b&gt;poročilo&lt;/b&gt;");
    expect(zivo).toContain(sl2.sejeDelaMin.replace("{n}", "2"));
    expect(h({ zdaj: "", delaMs: 59_000 })).toBe(h({}));
    expect(en2.sejeDelaMin).toContain("{n}");
  });

  it("prazen seznam pove, kako seja nastane; prva vrstica je izbrana, ko ni izbrane seje", () => {
    expect(renderToStaticMarkup(createElement(SejeSeznam, { seje: [], izbrana: null, onIzberi: () => undefined }))).toContain(sl2.sejePrazno);
    expect(seznam(null, "Pogovor")).toMatch(/aria-current="page"[^>]*>(?:(?!<\/button>).)*Pogovor/s);
  });
});

describe("okvir »Čaka tebe«", () => {
  const p = { id: "p-1", listina: { zgostitev: "ab".repeat(32), potrjeno: null }, ocena: { minut: 45, zetonov: 400000 } };
  const n = { id: "o-1", cakanje: { vprasanje: "Katero barvo naj uporabim?" } };

  it("listina: eno vprašanje in oba odgovora na enem mestu (Potrdi listino, Zavrni)", () => {
    const h = caka("listina", null, p);
    // potrditev tukaj potrdi tudi okvirno oceno: lastnik jo vidi ob gumbu; že potrjena listina je ne kaže
    expect(h).toContain("Okvirna ocena: do 45 min dela in 400.000 žetonov.");
    expect(caka("listina", null, { ...p, listina: { ...p.listina, potrjeno: "2026-12-06T10:00:00.000Z" } })).not.toContain("Okvirna ocena");
    expect(h).toContain(sl2.cakaListina);
    expect(h).toContain(`>${sl2.prPotrdi}<`);
    expect(h).toContain(`>${sl2.prZavrni}<`);
    expect(h.match(/<button/g)?.length).toBe(2);
  });

  it("vprašanje pokaže Linino vprašanje dobesedno; nadaljevanje ponudi Nadaljuj; odobritev vodi k podrobnostim", () => {
    expect(caka("vprasanje", n, null)).toContain("Katero barvo naj uporabim?");
    expect(caka("vprasanje", { id: "o-1", cakanje: null }, null)).toContain(sl2.cakaVprasanje);
    expect(caka("nadaljuj", null, p)).toContain(`>${sl2.prNadaljuj}<`);
    const o = caka("odobritev", n, null);
    expect(o).toContain(sl2.cakaNaOdlocitev);
    expect(o).not.toContain(sl2.prPotrdi);
  });

  it("ustavljeno delo, ki ga Lina ni nadaljevala sama, pove zakaj; lastnikova ustavitev nima pojasnila", () => {
    expect(caka("nadaljuj", null, { ...p, samaNe: "meja" })).toContain(sl2.cakaNeMeja);
    expect(caka("nadaljuj", null, { ...p, samaNe: "izcrpano" })).toContain(sl2.cakaNeIzcrpano);
    const lastnik = caka("nadaljuj", null, { ...p, samaNe: "lastnik" });
    for (const k of ["cakaNeMeja", "cakaNeIzcrpano", "cakaNeProgram", "cakaNeOkuzeno", "cakaNeVarnost", "cakaNeIzklopljeno"] as const) expect(lastnik).not.toContain(sl2[k]);
    expect(caka("listina", null, { ...p, samaNe: "meja" })).not.toContain(sl2.cakaNeMeja);
  });

  it("vsa besedila sej so v obeh jezikih in različna", () => {
    for (const k of Object.keys(sl2).filter((x) => x.startsWith("seje") || x.startsWith("caka")) as Array<keyof typeof sl2>) {
      expect(en2[k], k).toBeTruthy();
      expect(en2[k], k).not.toBe(sl2[k]);
    }
  });
});

describe("seje zunanjih agentov", () => {
  it("naloga, ki čaka lastnika (čaka, dodeljena, zamujena), je med čakajočimi; ostale po svojem stanju", () => {
    const n = (stanje: string) => ({ id: stanje, agent: "codex", besedilo: "Naredi", stanje, ustvarjeno: "2026-12-06T10:00:00.000Z" });
    const s = sejeAgentovIz({ naloge: ["caka", "dodeljeno", "zamujeno", "tece", "koncano", "napaka"].map(n) } as never);
    expect(s.map((x) => x.stanje)).toEqual(["caka", "caka", "caka", "dela", "narejeno", "ustavljeno"]);
  });
});

describe("mapa naloge in popravek po koncu", () => {
  const mapa = (zacetno: unknown) => renderToStaticMarkup(createElement(MapaNaloge, { projekt: "p-0123456789abcdef", zacetno: zacetno as never }));

  it("gumb ima narisano mapo in napis; pred klikom ne kaže ničesar drugega", () => {
    const h = mapa(null);
    expect(h).toContain(`${sl2.mapaNaloge}</button>`);
    expect(h).toMatch(/<button[^>]*><svg aria-hidden="true"/);
    expect(h).not.toContain('role="status"');
  });

  it("po kliku pokaže pot in vsebino mape; mapa in datoteka se ločita tudi za bralnik zaslona", () => {
    const h = mapa({ ok: true, mapa: "/home/x/Lina-naloge/stran", razlog: "", datoteke: [{ ime: "slike", mapa: true }, { ime: "index.html", mapa: false }], vec: 3 });
    for (const del of [sl2.mapaNalogeOdprta, "/home/x/Lina-naloge/stran", "slike", "index.html", sl2.mapaNalogeVec.replace("{n}", "3"), 'role="status"']) expect(h).toContain(del);
    expect(h.split(`(${sl2.mapaNalogeVnosMapa})`).length - 1).toBe(1);
  });

  it("ko upravitelja ni, pove razlog in vseeno pokaže pot; prazna mapa to pove", () => {
    const h = mapa({ ok: false, mapa: "/home/x/delo", razlog: "Mape v tem okolju ni mogoče odpreti.", datoteke: [], vec: 0 });
    for (const del of ["Mape v tem okolju ni mogoče odpreti.", "/home/x/delo", sl2.mapaNalogePrazna]) expect(h).toContain(del);
    expect(h).not.toContain(sl2.mapaNalogeOdprta);
    const ni = mapa({ ok: false, mapa: "", razlog: "Mape te naloge ni več.", datoteke: [], vec: 0 });
    expect(ni).toContain("Mape te naloge ni več.");
    expect(ni).not.toContain(sl2.mapaNalogePrazna);
  });

  it("polje za popravek ima vidno oznako, gumb je onemogočen, dokler ni besedila", () => {
    const h = renderToStaticMarkup(createElement(PopravekSeje, { vrsta: "projekt", n: null, p: { id: "p-1" } as never, zaposlen: false, onUkaz: async () => true }));
    expect(h).toContain(`<label for="seja-popravek-p-1"`);
    expect(h).toContain(sl2.popravekNamig);
    expect(h).toMatch(/<button type="submit" disabled=""[^>]*>Nadaljuj nalogo<\/button>/);
  });

  it("vsa nova besedila so tudi v angleščini", () => {
    for (const k of ["mapaNaloge", "mapaNalogeOdprta", "mapaNalogePrazna", "mapaNalogeVec", "mapaNalogeNapaka", "mapaNalogeVnosMapa", "popravekNaslov", "popravekNamig", "popravekPoslji", "popravekNovaSeja"] as const) {
      expect(en2[k]).toBeTruthy();
      expect(en2[k]).not.toBe(sl2[k]);
    }
  });
});
