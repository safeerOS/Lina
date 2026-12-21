/**
 * Kartica projekta v zavihku Računalnik: izris iz podanega stanja (renderToStaticMarkup ne požene učinkov).
 * Lastnik pred potrditvijo vidi merila, česa Lina ne bo naredila in gumb »Potrdi listino«; padlo merilo pokaže izpis;
 * ustavljen projekt pove razlog in ponudi »Nadaljuj«; konec brez meril ni prikazan kot dokazan.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { novaSejaPoUkazu, OrkestratorKartica, sestaviCilj } from "../../components/lina2/orkestrator-kartica.tsx";
import { ProjektBlok, ProjektKartica, seLahkoNadaljuje } from "../../components/lina2/projekt-kartica.tsx";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { deliRutine } from "./openbot/routine-planner.ts";
import { imaPrimerVhodIzhod, jeProgramerskaNaloga } from "./orkestrator.ts";
import type { JavniProjekt } from "./projekt.server.ts";
import { lastnikZahtevaZunanjegaAgenta } from "./zunanji-agenti.ts";

const osnova: JavniProjekt = {
  id: "p-0123456789abcdef",
  cilj: "Naredi index.html",
  faza: "cakam-listino",
  razlog: null,
  koraki: [{ id: "k1", naslov: "Izvedba cilja in preverjanje" }],
  listina: { povzetek: "Naredi index.html", neBom: ["git push brez potrditve"], vprasalBomZa: ["zunanje pošiljanje"], zgostitev: "ab".repeat(32), potrjeno: null },
  merila: [{ id: "m1", besedilo: "Datoteka index.html obstaja in ni prazna", vrsta: "datoteka", stanje: "odprto", opis: "index.html", preverjanje: { vrsta: "datoteka", pot: "index.html", minBajtov: 1 } }],
  poskusi: 0,
  najvecPoskusov: 3,
  zadnjiPadec: null,
  delovnaMapa: "/tmp/delo",
  naloga: null,
  zastal: false,
  samodejno: 0,
  samaNe: null,
  cakaLastnika: true,
  ocena: { minut: 45, zetonov: 400000 },
  zacetek: "2026-12-06T10:00:00.000Z",
  posodobljeno: "2026-12-06T10:00:00.000Z",
};
const ukaz = async () => true;
const kartica = (p: JavniProjekt) => renderToStaticMarkup(createElement(ProjektKartica, { p, zaposlen: false, onUkaz: ukaz }));
const blok = (p: JavniProjekt) => renderToStaticMarkup(createElement(ProjektBlok, { p, zaposlen: false, onUkaz: ukaz }));

describe("kartica projekta", () => {
  it("listina pred potrditvijo: merila, »Ne bom«, zgostitev, Potrdi in Zavrni", () => {
    const h = kartica(osnova);
    for (const del of ["Naredi index.html", "Datoteka index.html obstaja", "git push brez potrditve", "zunanje pošiljanje", "abababababab", sl2.prPotrdi, sl2.prZavrni, sl2.prFCakaListino, sl2.prDodaj]) {
      expect(h).toContain(del);
    }
    expect(h).not.toContain(sl2.prNadaljuj);
  });

  it("med izvajanjem ukaza gumbi »Odstrani« ostanejo na mestu in so onemogočeni (fokus tipkovnice se ne izgubi)", () => {
    const h = renderToStaticMarkup(createElement(ProjektKartica, { p: osnova, zaposlen: true, onUkaz: ukaz }));
    expect(h).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-label="${sl2.prOdstrani}: `));
    expect(kartica(osnova)).not.toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-label="${sl2.prOdstrani}: `));
  });

  it("pri 12 merilih kartica pove, zakaj se novo ne da dodati; stanje bere bralnik zaslona samo iz vrstice stanja", () => {
    const dvanajst = Array.from({ length: 12 }, (_, i) => ({ ...osnova.merila[0]!, id: `m${i + 1}` }));
    expect(kartica({ ...osnova, merila: dvanajst })).toContain(sl2.prMerilNajvec);
    expect(kartica(osnova)).not.toContain(sl2.prMerilNajvec);
    expect(en2.prMerilNajvec).toBeTruthy();
    const b = blok({ ...osnova, faza: "izvajam", listina: { ...osnova.listina!, potrjeno: "2026-12-06T10:01:00.000Z" } });
    expect(b.match(/role="status"/g)?.length).toBe(1);
    expect(b).not.toMatch(/<div[^>]*(aria-live|role="status")/);
    expect(sl2.prZavrniVprasanje && en2.prZavrniVprasanje).toBeTruthy();
  });

  it("v pogledu seje kartica nima svojih gumbov odločitve (Potrdi, Zavrni, Nadaljuj so v okvirju »Čaka tebe«)", () => {
    const h = renderToStaticMarkup(createElement(ProjektKartica, { p: osnova, zaposlen: false, onUkaz: ukaz, brezOdlocitve: true }));
    expect(h).not.toContain(`>${sl2.prPotrdi}<`);
    // okvirna ocena je del tega, kar lastnik potrdi z listino
    expect(h).toContain("Okvirna ocena: do 45 min dela in 400.000 žetonov.");
    expect(en2.prOcena).toContain("{m}");
    // listina, potrjena brez klika, ocene ni pokazala: obljube ni
    expect(renderToStaticMarkup(createElement(ProjektKartica, { p: { ...osnova, listina: { ...osnova.listina!, potrjeno: "2026-12-06T10:01:00.000Z" } }, zaposlen: false, onUkaz: ukaz, brezOdlocitve: true }))).not.toContain("Okvirna ocena");
    expect(h).not.toContain(`>${sl2.prZavrni}<`);
    expect(h).toContain(sl2.prDodaj);
    const zastal = { ...osnova, faza: "izvajam" as const, zastal: true, listina: { ...osnova.listina!, potrjeno: "2026-12-06T10:01:00.000Z" } };
    expect(renderToStaticMarkup(createElement(ProjektKartica, { p: zastal, zaposlen: false, onUkaz: ukaz, brezOdlocitve: true }))).not.toContain(`>${sl2.prNadaljuj}<`);
    expect(kartica(zastal)).toContain(`>${sl2.prNadaljuj}<`);
  });

  it("pogled ene seje (prava pot skozi kartico orkestratorja): vsaka odločitev je na zaslonu natanko enkrat", () => {
    const seja = (p: JavniProjekt) =>
      renderToStaticMarkup(createElement(OrkestratorKartica as never, { samo: p.id, zunanjeStanje: { vklopljen: true, turbo: false, indeksObnovljen: false, naloge: [], projekti: [p] } } as never));
    const stej = (h: string, napis: string) => h.split(`>${napis}<`).length - 1;
    const listina = seja(osnova);
    expect(stej(listina, sl2.prPotrdi)).toBe(1);
    expect(stej(listina, sl2.prZavrni)).toBe(1);
    expect(listina).toContain(sl2.cakaListina);
    const zastal = seja({ ...osnova, faza: "izvajam", zastal: true, listina: { ...osnova.listina!, potrjeno: "2026-12-06T10:01:00.000Z" } });
    expect(stej(zastal, sl2.prNadaljuj)).toBe(1);
    expect(zastal).toContain(sl2.cakaNadaljuj);
  });

  it("pogled seje: gumb z mapo je pri projektu z delovno mapo; polje za popravek samo, ko delo ne teče in je listina potrjena", () => {
    const naloga = (faza: string, d: Record<string, unknown> = {}) => ({ id: "o-0123456789abcdef", cilj: "Cilj", faza, projekt: osnova.id, nepreverjeno: false, zacetek: "2026-12-06T10:00:00.000Z", posodobljeno: "2026-12-06T10:00:00.000Z", potrditev: null, odlozene: [], cakanje: null, primerCaka: false, dogodki: [], poraba: { koraki: 0, zetoni: 0 }, proracun: { koraki: 10, zetoni: 10 }, koraki: 0, okuzeno: false, odgovor: null, razlog: null, dejanja: [], dejanjaIzpuscenih: 0, ...d });
    const seja = (samo: string, naloge: unknown[], projekti: unknown[]) =>
      renderToStaticMarkup(createElement(OrkestratorKartica as never, { samo, zunanjeStanje: { vklopljen: true, turbo: false, indeksObnovljen: false, naloge, projekti } } as never));
    const potrjena = { ...osnova.listina!, potrjeno: "2026-12-06T10:01:00.000Z" };
    const narejen = { ...osnova, faza: "narejeno" as const, cakaLastnika: false, naloga: "o-0123456789abcdef", listina: potrjena };

    const konec = seja(osnova.id, [naloga("koncano")], [narejen]);
    expect(konec).toContain(sl2.mapaNaloge);
    expect(konec).toContain(sl2.popravekNaslov);
    expect(konec).toContain(`>${sl2.popravekPoslji}<`);
    expect(konec).toContain(`id="seja-popravek-${osnova.id}"`);
    expect(konec).not.toContain(sl2.popravekNovaSeja);
    // naslov seje je lastnikov cilj, ne tehnični cilj naloge
    expect(konec).toContain(">Naredi index.html</p>");
    expect(konec).not.toContain(">Cilj</p>");
    // ID stare naloge projekta odpre isto sejo projekta
    expect(seja("o-0123456789abcdef", [naloga("koncano")], [narejen])).toContain(`id="seja-popravek-${osnova.id}"`);

    const tece = seja(osnova.id, [naloga("tece")], [{ ...narejen, faza: "izvajam" }]);
    expect(tece).toContain(sl2.mapaNaloge);
    expect(tece).not.toContain(sl2.popravekNaslov);
    expect(seja(osnova.id, [], [osnova])).not.toContain(sl2.popravekNaslov);
    expect(seja(osnova.id, [naloga("koncano")], [{ ...narejen, delovnaMapa: null }])).not.toContain(sl2.mapaNaloge);

    const brezProjekta = seja("o-0123456789abcdef", [naloga("koncano", { projekt: null })], []);
    expect(brezProjekta).toContain(sl2.popravekNovaSeja);
    expect(brezProjekta).toContain(`id="seja-popravek-o-0123456789abcdef"`);
    expect(brezProjekta).not.toContain(sl2.mapaNaloge);
    expect(seja("o-0123456789abcdef", [naloga("tece", { projekt: null })], [])).not.toContain(sl2.popravekNaslov);
  });

  it("pogled seje: ob več projektih z delovno mapo je gumb »Datoteke naloge« natanko enkrat (B1)", () => {
    const naloga = (id: string, projekt: string) => ({ id, cilj: "Cilj", faza: "koncano", projekt, nepreverjeno: false, zacetek: "2026-12-06T10:00:00.000Z", posodobljeno: "2026-12-06T10:00:00.000Z", potrditev: null, odlozene: [], cakanje: null, primerCaka: false, dogodki: [], poraba: { koraki: 0, zetoni: 0 }, proracun: { koraki: 10, zetoni: 10 }, koraki: 0, okuzeno: false, odgovor: null, razlog: null, dejanja: [], dejanjaIzpuscenih: 0 });
    const potrjena = { ...osnova.listina!, potrjeno: "2026-12-06T10:01:00.000Z" };
    const projekti = [0, 1, 2, 3, 4].map((i) => ({ ...osnova, id: `p-000000000000000${i}`, faza: "narejeno" as const, cakaLastnika: false, naloga: `o-000000000000000${i}`, listina: potrjena }));
    const h = renderToStaticMarkup(createElement(OrkestratorKartica as never, { samo: projekti[2]!.id, zunanjeStanje: { vklopljen: true, turbo: false, indeksObnovljen: false, naloge: projekti.map((p) => naloga(p.naloga!, p.id)), projekti } } as never));
    expect(h.split(`>${sl2.mapaNaloge}<`).length - 1).toBe(1);
  });

  it("listina brez meril opozori, da konec ne bo dokazan", () => {
    expect(kartica({ ...osnova, merila: [] })).toContain(sl2.prBrezMeril);
  });

  it("delo: stanje meril z besedo (ne samo znak), poskus in zadnji padli izpis", () => {
    const h = blok({ ...osnova, faza: "izvajam", cakaLastnika: false, naloga: "o-0123456789abcdef", poskusi: 2, listina: { ...osnova.listina!, potrjeno: "2026-12-06T10:01:00.000Z" }, merila: [{ ...osnova.merila[0]!, stanje: "padlo" }], zadnjiPadec: "Datoteka index.html ne obstaja." });
    expect(h).toContain(sl2.prSPadlo);
    expect(h).toContain("poskus 2 od 3");
    expect(h).toContain("Datoteka index.html ne obstaja.");
    expect(h).toContain(sl2.prFDela);
    expect(h).not.toContain(sl2.prPotrdi);
  });

  it("ustavljen projekt pove razlog in ponudi Nadaljuj; zavrnjena listina ne", () => {
    const potrjena = { ...osnova.listina!, potrjeno: "2026-12-06T10:01:00.000Z" };
    const zastal = { ...osnova, faza: "izvajam" as const, zastal: true, listina: potrjena };
    expect(kartica(zastal)).toContain(sl2.prRZastal);
    expect(kartica(zastal)).toContain(sl2.prNadaljuj);
    const meja = { ...osnova, faza: "ni-narejeno" as const, razlog: "meja" as const, cakaLastnika: false, listina: potrjena };
    expect(blok(meja)).toContain(sl2.prRMeja);
    expect(seLahkoNadaljuje(meja)).toBe(true);
    const zavrnjen = { ...osnova, faza: "ni-narejeno" as const, razlog: "listina" as const, cakaLastnika: false };
    expect(seLahkoNadaljuje(zavrnjen)).toBe(false);
    expect(blok(zavrnjen)).not.toContain(sl2.prNadaljuj);
  });

  it("konec brez meril ni »Narejeno in dokazano«", () => {
    const h = blok({ ...osnova, faza: "narejeno", razlog: "brez-meril", cakaLastnika: false, merila: [] });
    expect(h).toContain(sl2.prFBrezMeril);
    expect(h).not.toContain(sl2.prFNarejeno);
  });

  it("besedila kartice so v obeh jezikih", () => {
    for (const k of Object.keys(sl2).filter((x) => x.startsWith("pr") && /^pr[A-Z]/.test(x)) as Array<keyof typeof sl2>) {
      expect(en2[k], k).toBeTruthy();
      expect(en2[k], k).not.toBe(sl2[k]);
    }
  });
});

describe("obrazec »Nova naloga« (NOVA-1)", () => {
  const stanje = { vklopljen: true, turbo: false, indeksObnovljen: false, naloge: [], projekti: [] };
  const izris = (d: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(OrkestratorKartica as never, { brezSeznama: true, brezZunanjeKode: true, zunanjeStanje: stanje, ...d } as never));

  it("mapa ima vidno oznako, privzeto »Lina izbere sama« in namig; stikala ostanejo", () => {
    const h = izris();
    expect(h).toMatch(new RegExp(`<label[^>]*for="ork-mapa"[^>]*>${sl2.orkMapa}<select[^>]*id="ork-mapa"[^>]*aria-describedby="ork-mapa-namig"`));
    expect(h).toContain(`<option value="" selected="">${sl2.orkMapaSama}</option>`);
    expect(h).toMatch(new RegExp(`<p id="ork-mapa-namig"[^>]*>${sl2.orkMapaNamig}</p>`));
    for (const x of [sl2.turboNaslov, sl2.brezOmejitveNaslov]) expect(h).toContain(x);
    // namig vodi na prava imena vnosa in zavihka
    for (const b of [sl2, en2]) for (const ime of [b.sejeOrodja, b.delZavihekAgenti]) expect(b.orkMapaNamig).toContain(ime);
    expect(izris({ brezObrazca: true })).not.toContain("ork-mapa");
  });

  it("sestavljen cilj: brez mape nespremenjen, z mapo v svoji zadnji vrstici", () => {
    expect(sestaviCilj("Popravi izvoz.", "")).toBe("Popravi izvoz.");
    expect(sestaviCilj("Popravi izvoz.\n", "/srv/delo/izvoz")).toBe(`Popravi izvoz.\n\n${sl2.orkMapaPripis} /srv/delo/izvoz`);
    expect(sestaviCilj("Popravi izvoz.", "/srv/moji projekti/izvoz")).toBe(`Popravi izvoz.\n\n${sl2.orkMapaPripis} "/srv/moji projekti/izvoz"`);
  });

  it("mapa ne spremeni razvrščanja cilja (programiranje, primer, zunanji agent, koraki) v nobenem jeziku", () => {
    for (const cilj of ["Pospravi prenose.", "Popravi kodo v aplikaciji", "Uporabi codex in popravi izvoz", "Naredi funkcijo, npr. 2 -> 4", "1. Preberi račune\n2. Zapiši vsoto", "Najprej 1. preberi, nato 2. zapiši", "Naredi analizo podatkov v python"]) {
      for (const pripis of [sl2.orkMapaPripis, en2.orkMapaPripis]) {
        const z = sestaviCilj(cilj, "/srv/delo/izvoz", pripis);
        for (const f of [(c: string) => jeProgramerskaNaloga(c, "splosno"), imaPrimerVhodIzhod, lastnikZahtevaZunanjegaAgenta, (c: string) => deliRutine(c).length]) expect(f(z), `${cilj} | ${pripis}`).toEqual(f(cilj));
      }
    }
  });

  it("najdaljši vnos z najdaljšo mapo ne preseže strežniške meje 4000 znakov", () => {
    const mapa = `/${"m".repeat(511)}`;
    const najvec = 4000 - sestaviCilj("", mapa).length;
    expect(sestaviCilj("a".repeat(najvec), mapa).length).toBe(4000);
    expect(izris()).toMatch(/<textarea[^>]*id="ork-cilj"[^>]*maxLength="4000"/i);
  });

  it("po začetku se odpre seja nove naloge, ob drugih ukazih ne", () => {
    const n = (id: string, zacetek: string) => ({ id, zacetek }) as never;
    const prej = [n("o-1", "2026-12-01")];
    const potem = [n("o-1", "2026-12-01"), n("o-3", "2026-12-03"), n("o-2", "2026-12-02")];
    for (const v of ["nova", "popravek"]) expect(novaSejaPoUkazu(v, prej, potem)).toBe("o-3");
    expect(novaSejaPoUkazu("turbo", prej, potem)).toBeNull();
    expect(novaSejaPoUkazu("nova", prej, prej)).toBeNull();
  });
});
