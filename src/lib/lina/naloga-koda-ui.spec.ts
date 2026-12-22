/**
 * Lastnik 20. 12. 2026 (»kaj vzeti iz muse4ai«, tocka 1d): koda naloge, faza in kratek izid so vidni v doku (glava, vse strani) in v
 * kartici »Lina dela« (Domov), ne samo v razsiritvi; med cakanjem na potrditev lastnik brez odpiranja vidi, da mora najprej dovoliti
 * ali zavrniti. Izris v pravem Reactu iz podanega stanja (brez brskalnika).
 */
import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { en2, nalogaZanke, sl2 } from "../../components/lina2/besedila.ts";
import { DokIzris } from "../../components/lina2/dok.tsx";
import { dokNaStrani, podDokom } from "../../components/lina2/dok-stanje.ts";
import { LinaDela } from "../../components/lina2/lina-dela.tsx";
import { BesediloVprasanja, GumbDovoli, KodaNaloge, NamigPotrditve, obCelem, ObrazecSmeri, PloscaNadzora, ukazSmeri, ukazSTelefona, vrsticaNadzora, zVprasanjem, type DelZanke } from "../../components/lina2/nadzor-zanke.tsx";

const gumb = (ime: string) => createElement("button", { type: "button" }, ime);
function del(st: Partial<DelZanke["st"]>, x: Partial<DelZanke> = {}): DelZanke {
  const stanje = { koda: "N-0012", faza: "dela", korak: 2, najvec: 25, opis: "Korak 2: klik", izid: "", odprto: [], zeton: "1.1", cilj: "Uredi mapo", zadnje: "", potek: ["klik na gumb"], trajanje: { korak: 0, model: 0, lastnik: 0, izvedba: 0 }, zaslon: "svoj", ...st } as DelZanke["st"];
  return {
    st: stanje,
    naloga: nalogaZanke(stanje, "sl"),
    koncanViden: stanje.faza === "koncano" || stanje.faza === "ustavljeno",
    napaka: "",
    gumbi: { ustavi: gumb("Ustavi"), dovoli: gumb("Dovoli enkrat"), zavrni: gumb("Zavrni"), nadaljuj: gumb("Nadaljuj"), naredilSem: gumb("Naredil sem"), skrij: gumb("Skrij"), zapriZaslon: gumb("Zapri") },
    odprla: "",
    obrazecSmeri: createElement("form", { "data-obrazec": "" }, createElement("p", { id: "namig" }, sl2.zankaNajprejPotrdi)),
    ...x,
  };
}
const kartica = (d: DelZanke | null) => renderToStaticMarkup(createElement(LinaDela, { d, onZaslon: () => undefined }));
const dok = (d: DelZanke | null, stran = "koledar") => {
  const s = dokNaStrani(stran);
  return renderToStaticMarkup(createElement(DokIzris, { d, glas: "mirno", vnosov: 0, nadzorDrugje: s.nadzorDrugje, vnosDrugje: s.vnosDrugje, skrijDrugje: s.skrijDrugje, napoved: s.napoved, onMikrofon: () => undefined, onPozornost: () => undefined, onZaslon: () => undefined }));
};
const pojavitev = (h: string, b: string) => h.split(b).length - 1;
/** besedilo zivih obmocij (aria-live) v izrisu */
const zivo = (h: string) => (h.match(/<p[^>]*aria-live="polite"[^>]*>.*?<\/p>/g) ?? []).join("");

describe("koda naloge v kartici »Lina dela« (Domov)", () => {
  it("med delom: koda in faza v svoji vrstici, vidni brez »Poteka«", () => {
    const h = kartica(del({}));
    expect(h).toContain('<p class="lina-dela-opomba" data-naloga="">N-0012 · Izvaja</p>');
    expect(h).not.toContain("lina-dela-potek");
  });

  it("caka potrditev: koda z besedo »potrditev« in stavek, da je treba najprej dovoliti ali zavrniti; nic ni treba odpreti", () => {
    const h = kartica(del({ faza: "caka_potrditev", opis: "Čaka potrditev: klik na [push button] »Pošlji«." }));
    expect(h).toContain(">N-0012 · Čaka vas · potrditev</p>");
    expect(h).toContain(`<p class="lina-dela-opomba">${sl2.zankaNajprejPotrdi}</p>`);
    expect(pojavitev(h, sl2.zankaNajprejPotrdi)).toBe(1);
    expect(h).not.toContain("data-obrazec");
    expect(h.indexOf("Dovoli enkrat")).toBeGreaterThan(h.indexOf(sl2.zankaNajprejPotrdi));
    // v drugih fazah stavka ni
    for (const faza of ["dela", "polovica", "caka_tebe", "koncano", "ustavljeno"] as const) expect(kartica(del({ faza }))).not.toContain(sl2.zankaNajprejPotrdi);
  });

  it("konec: koda, faza in kratek izid; izid ni izpisan dvakrat, dolg izid ostane cel", () => {
    const h = kartica(del({ faza: "ustavljeno", izid: "Ustavil si Lino." }));
    expect(h).toContain(">N-0012 · Ustavljeno · Ustavil si Lino.</p>");
    expect(pojavitev(h, "Ustavil si Lino.")).toBe(1);
    const dolg = "x".repeat(200);
    const h2 = kartica(del({ faza: "koncano", izid: dolg }));
    expect(h2).toContain(`>N-0012 · Končano · ${"x".repeat(119)}…</p>`);
    expect(h2).toContain(`<p class="lina-dela-cilj">${dolg}</p>`);
    // izid na meji (120 znakov) je v vrstici naloge cel in ni izpisan drugic
    const naMeji = "y".repeat(120);
    const h3 = kartica(del({ faza: "koncano", izid: naMeji }));
    expect(h3).toContain(`>N-0012 · Končano · ${naMeji}</p>`);
    expect(pojavitev(h3, naMeji)).toBe(1);
    // odlocata nacin in izid, ne oblika besedila: brez vrstice naloge (star streznik brez kode) je izid izpisan
    expect(kartica(del({ koda: "", faza: "koncano", izid: "Narejeno." }))).toContain('<p class="lina-dela-cilj">Narejeno.</p>');
  });

  it("brez naloge (se ni tekla, star streznik brez kode, skrit konec, neznano stanje) vrstice ni", () => {
    for (const d of [null, del({ koda: "", faza: "miruje" }), del({ koda: "" }), del({ faza: "koncano", izid: "ok" }, { koncanViden: false }), del({ faza: "miruje" })]) expect(kartica(d)).not.toContain("data-naloga");
  });
});

describe("koda naloge v doku (glava, vse strani)", () => {
  it("med delom je koda v vrstici doka na vsaki strani, tudi kjer je nadzor drugje (Domov, Pogovor)", () => {
    for (const stran of ["koledar", "racunalnik", "domov", "pogovor"]) {
      const h = dok(del({}), stran);
      expect(h, stran).toContain('<span class="lina-dok-besedilo" data-naloga="" title="N-0012 · Izvaja">N-0012 · Izvaja</span>');
      expect(h.indexOf("data-naloga"), stran).toBeLessThan(h.indexOf("lina-dok-vec") < 0 ? Infinity : h.indexOf("lina-dok-vec"));
    }
  });

  it("zivo obmocje kode ne napoveduje (anketa je ne bere znova)", () => {
    for (const faza of ["dela", "caka_potrditev", "koncano"] as const) {
      const z = zivo(dok(del({ faza, izid: faza === "koncano" ? "Narejeno." : "" })));
      expect(z, faza).not.toContain("N-0012");
      expect(z, faza).not.toContain(sl2.zankaNajprejPotrdi);
    }
    expect(zivo(dok(del({ faza: "caka_potrditev", opis: "Čaka potrditev: klik." })))).toContain(sl2.dokCaka);
  });

  it("caka potrditev: stavek je viden brez odpiranja; v razsiritvi ga nosi obrazec, zaprt dok ga kaze pod seboj", () => {
    const caka = del({ faza: "caka_potrditev", opis: "Čaka potrditev: klik." });
    // strani z nadzorom v doku: razsiritev je ob potrditvi odprta sama, stavek je v njej enkrat
    const odprt = dok(caka, "koledar");
    expect(odprt).toContain("lina-dok-vec");
    expect(pojavitev(odprt, sl2.zankaNajprejPotrdi)).toBe(1);
    expect(odprt).toContain(">N-0012 · Čaka vas · potrditev</span>");
    // Domov in Pogovor: stavek nosi kartica oziroma plosca nadzora (ista stran), dok ga ne podvaja in nicesar ne prekrije
    for (const stran of ["domov", "pogovor"]) {
      const h = dok(caka, stran);
      expect(h, stran).toContain(">N-0012 · Čaka vas · potrditev</span>");
      expect(h, stran).not.toContain("lina-dok-vec");
    }
    // zaprt dok (lastnik je razsiritev zaprl): pod dokom napaka ukaza, sicer med potrditvijo stavek; kjer je nadzor na strani, nic
    const zaprt = { razsirjeno: false, kartica: false, napaka: false, nadzorDrugje: false, nacin: "potrditev" } as const;
    expect(podDokom(zaprt)).toBe("namig");
    expect(podDokom({ ...zaprt, razsirjeno: true })).toBe("razsiritev");
    expect(podDokom({ ...zaprt, napaka: true })).toBe("napaka");
    expect(podDokom({ ...zaprt, napaka: true, kartica: true })).toBe("namig");
    expect(podDokom({ ...zaprt, nadzorDrugje: true })).toBe(null);
    for (const nacin of ["pika", "vrstica", "konec"] as const) expect(podDokom({ ...zaprt, nacin }), nacin).toBe(null);
  });

  // Pregled 20. 12. 2026 (najdba 5): podvojitev izida odloca nacin (konec) in enakost z izidom, ne oblika besedila.
  it("vrstica doka, ki se po nakljucju konca kot vrstica naloge, med delom NI skrita; odrezan izid je pod tropicjem se cel", () => {
    // opis koraka je enak besedi faze: prej je `naloga.endsWith(vrstica)` vrstico skril
    const h = dok(del({ opis: sl2.sdIzvaja }));
    expect(h).toContain(`title="N-0012 · ${sl2.sdIzvaja}">N-0012 · ${sl2.sdIzvaja}</span>`);
    expect(h).toContain(`<span class="lina-dok-besedilo" title="${sl2.sdIzvaja}">${sl2.sdIzvaja}</span>`);
    const dolg = `${"a".repeat(118)} bbbb ccc`;
    const h2 = dok(del({ faza: "koncano", izid: dolg }));
    expect(h2).toContain(`>N-0012 · Končano · ${"a".repeat(118)}…</span>`);
    expect(h2).toContain(`<span class="lina-dok-besedilo" title="${dolg}">${dolg}</span>`);
    // izid na meji je v vrstici naloge cel: enkrat
    const naMeji = "y".repeat(120);
    expect(pojavitev(dok(del({ faza: "koncano", izid: naMeji })), `>${naMeji}<`)).toBe(0);
  });

  it("konec: koda, faza in izid v eni vrstici (izid ni dvakrat); skrit konec in mirovanje brez vrstice", () => {
    const h = dok(del({ faza: "ustavljeno", izid: "Ustavil si Lino." }));
    expect(h).toContain(">N-0012 · Ustavljeno · Ustavil si Lino.</span>");
    expect(pojavitev(h, ">Ustavil si Lino.<")).toBe(0);
    expect(dok(del({ faza: "koncano", izid: "ok" }, { koncanViden: false }))).not.toContain("data-naloga");
    expect(dok(del({ koda: "" }))).not.toContain("data-naloga");
    expect(dok(null)).not.toContain("data-naloga");
  });
});

// Pregled 20. 12. 2026 (najdba 9): namesto iskanja po izvorni kodi nadzor-zanke.tsx izris njegovih izvozenih delov.
describe("plosca nadzora (Pogovor, Naloge): koda, stavek ob potrditvi, obrazec smeri", () => {
  const izris = (e: ReactNode) => renderToStaticMarkup(e);
  const plosca = (st: Partial<DelZanke["st"]>, zVnosom: boolean) => {
    const d = del(st);
    return izris(createElement(PloscaNadzora, { st: d.st, nId: "n", namigId: "namig", zVnosom, gumbi: d.gumbi, odprla: "", obrazecSmeri: createElement("form", { "data-obrazec": "" }), obStrani: null, odgovor: "", napaka: "" }));
  };

  it("znacka kode: besedilo z oznako »Naloga«; brez kode (se ni tekla, star streznik) je ni", () => {
    expect(izris(createElement(KodaNaloge, { koda: "N-0012" }))).toMatch(new RegExp(`^<span class="[^"]*">${sl2.zankaKoda.replace("{koda}", "N-0012")}</span>$`));
    expect(izris(createElement(KodaNaloge, { koda: "" }))).toBe("");
    expect(izris(createElement(KodaNaloge, {}))).toBe("");
  });

  it("plosca: koda je ob naslovu in zunaj zivih obmocij; ob potrditvi znacka stanja pove »potrditev«", () => {
    const h = plosca({ faza: "caka_potrditev", opis: "Čaka potrditev: klik." }, true);
    expect(h).toMatch(new RegExp(`<strong id="n">${sl2.zankaNaslov}</strong><span class="[^"]*">${sl2.zankaKoda.replace("{koda}", "N-0012")}</span>`));
    expect(h).toContain(sl2.zankaPotrditev);
    expect(zivo(h)).toContain("Čaka potrditev: klik.");
    expect(zivo(h)).not.toContain("N-0012");
    expect(zivo(h)).not.toContain(sl2.zankaNajprejPotrdi);
    expect(plosca({ koda: "" }, true)).not.toContain(sl2.zankaKoda.replace("{koda}", ""));
    expect(plosca({}, true)).not.toContain(sl2.zankaPotrditev);
  });

  it("vrstica zivega obmocja je brez kode naloge: korak in opis, po koncu izid", () => {
    const st = del({}).st;
    expect(vrsticaNadzora(st)).toBe(`${sl2.zankaDela.replace("{k}", "2").replace("{n}", "25")} · Korak 2: klik`);
    expect(vrsticaNadzora({ ...st, faza: "ustavljeno", izid: "Ustavil si Lino." })).toBe(`Ustavil si Lino. ${sl2.zankaUstavljena}`);
    expect(vrsticaNadzora({ ...st, faza: "koncano", izid: "Narejeno." })).toBe("Narejeno.");
    for (const faza of ["dela", "caka_potrditev", "polovica", "caka_tebe", "ustavljeno", "koncano"]) expect(vrsticaNadzora({ ...st, faza, izid: "izid" }), faza).not.toContain("N-0012");
  });

  it("lastnik 22. 12. 2026: med delom »Dopolni« in »Spremeni« v vsaki fazi, tudi med potrditvijo; tam stavek pove, da korak s tem ni dovoljen", () => {
    expect(izris(createElement(NamigPotrditve, { id: "namig" }))).toMatch(new RegExp(`^<p id="namig" class="[^"]*">${sl2.zankaNajprejPotrdi}</p>$`));
    const obrazec = (x: { caka?: boolean; tece?: boolean; cilj?: string; zaposlen?: boolean }) => izris(createElement(ObrazecSmeri, { vnosId: "vnos", namigId: "namig", tece: true, caka: false, zaposlen: false, cilj: "Nova smer", onCilj: () => undefined, onOddaj: () => undefined, ...x }));
    const gumbi = (h: string) => [...h.matchAll(/<button type="submit"([^>]*)>([^<]*)<\/button>/g)].map((m) => [m[2], /disabled/.test(m[1]!)]);
    const medPotrditvijo = obrazec({ caka: true });
    expect(medPotrditvijo).toMatch(/<input[^>]*id="vnos"[^>]*aria-describedby="namig"/);
    expect(gumbi(medPotrditvijo)).toEqual([[sl2.zankaDopolni, false], [sl2.zankaSpremeni, false]]);
    expect(medPotrditvijo).toMatch(new RegExp(`<p id="namig"[^>]*>${sl2.zankaNajprejPotrdi}</p></form>$`));
    const sicer = obrazec({});
    expect(sicer).not.toContain("aria-describedby");
    expect(sicer).not.toContain(sl2.zankaNajprejPotrdi);
    expect(gumbi(sicer)).toEqual([[sl2.zankaDopolni, false], [sl2.zankaSpremeni, false]]);
    for (const x of [{ cilj: "  " }, { zaposlen: true }]) expect(gumbi(obrazec(x))).toEqual([[sl2.zankaDopolni, true], [sl2.zankaSpremeni, true]]);
    expect(gumbi(obrazec({ tece: false }))).toEqual([[sl2.zankaZacni, false]]);
    // kaj velja, pove gumb: Enter (privzeti gumb) dopolni, nikoli tiho ne zamenja naloge; brez dela je vnos nov cilj
    expect([ukazSmeri(true, { value: "" }), ukazSmeri(true, null), ukazSmeri(true, { value: "cilj" }), ukazSmeri(false, { value: "" })]).toEqual(["dopolni", "dopolni", "cilj", "cilj"]);
    expect(sicer).toMatch(new RegExp(`<button type="submit" value="cilj"[^>]*>${sl2.zankaSpremeni}<`));
    // obrazec in »Ustavi« sta med delom v vsaki plosci (tudi na Pogovoru in v ogledu, kjer vnosa za novo nalogo ni); po koncu ga tam ni
    for (const faza of ["dela", "caka_potrditev", "caka_tebe", "polovica"] as const) for (const zVnosom of [true, false]) {
      const h = plosca({ faza }, zVnosom);
      expect(h, faza).toContain("data-obrazec");
      expect(h, faza).toContain("Ustavi");
      expect(pojavitev(h, sl2.zankaNajprejPotrdi), "stavek nosi obrazec").toBe(0);
    }
    expect(plosca({ faza: "koncano", izid: "ok" }, false)).not.toContain("data-obrazec");
    expect(plosca({ faza: "koncano", izid: "ok" }, true)).toContain("data-obrazec");
  });

  it("odgovor s telefona je viden v oknu; ukaz iz okna in ukaz prejsnje naloge ne", () => {
    const u = (vrsta: string, odgovor?: string, x: object = {}) => ({ koda: "N-0012", zadnjiUkaz: { cas: "", vrsta, odgovor, kdo: "naprava:n-0123456789abcdef", koda: "N-0012", ...x } });
    expect([u("odgovor", "dovoli"), u("odgovor", "samo_prvi"), u("odgovor", "zavrni"), u("odgovor", "nadaljuj"), u("odgovor", "naredil_sem"), u("ustavi"), u("dopolni"), u("cilj")].map(ukazSTelefona)).toEqual([
      sl2.zankaTelDovoljeno, sl2.zankaTelDovoljeno, sl2.zankaTelZavrnjeno, sl2.zankaTelNadaljuj, sl2.zankaTelNadaljuj, sl2.zankaTelUstavljeno, sl2.zankaTelDopolnjeno, sl2.zankaTelSpremenjeno]);
    expect([u("odgovor", "dovoli", { kdo: "okno" }), u("odgovor", "dovoli", { koda: "N-0011" }), u("odgovor", "toString"), { koda: "N-0012" }].map(ukazSTelefona)).toEqual(["", "", "", ""]);
    expect(zivo(plosca(u("odgovor", "dovoli") as Partial<DelZanke["st"]>, false))).toContain(sl2.zankaTelDovoljeno);
  });

  it("med vprasanjem je opis celo vprasanje v cloveskem jeziku, pri nacrtu z vsemi koraki (tako ga pokazejo tudi dok in kartica)", () => {
    const st = del({ faza: "caka_potrditev", opis: "Čaka potrditev: klik na [push button] »Pošlji« (...)." }).st;
    expect(zVprasanjem(null)).toBe(null);
    expect(zVprasanjem(st)).toBe(st);
    const v = { ...st, vprasanje: { zeton: "1.1", vrsta: "nacrt", besedilo: "Dva klika v oknu »Pošta«?", moznosti: ["dovoli", "zavrni"], koraki: ["Kliknem »Nova«", "Kliknem »Pošlji«"] } } as DelZanke["st"] & { vprasanje: NonNullable<DelZanke["st"]["vprasanje"]> };
    const h = plosca(zVprasanjem(v)!, false);
    for (const x of ["Dva klika v oknu »Pošta«?", "1. Kliknem »Nova«", "2. Kliknem »Pošlji«"]) expect(h).toContain(x);
    expect(h).not.toContain("push button");
    const cel = { ...v, vprasanje: { ...v.vprasanje, besedilo: "Kliknem »Nova«\nKliknem »Pošlji«" } };
    expect(zVprasanjem(cel)!.opis).toBe("Kliknem »Nova«\nKliknem »Pošlji«");
  });
});

// 0.2.64 A: nacrt klikov z eno potrditvijo
describe("nacrt klikov: cel seznam", () => {
  const besedilo = "Kliknem po vrsti v oknu »Koledar«?\n1. gumb »Naslednji«\n2. zavihek »Teden«";
  it("dok, kartica in plosca pokazejo cel seznam (z gumbi pod njim)", () => {
    const d = del({ faza: "caka_potrditev", opis: besedilo }, { vprasanje: createElement(BesediloVprasanja, { besedilo }) });
    const plosca = renderToStaticMarkup(createElement(PloscaNadzora, { st: d.st, nId: "n", namigId: "namig", zVnosom: false, gumbi: d.gumbi, vprasanje: d.vprasanje, odprla: "", obrazecSmeri: null, obStrani: null, odgovor: "", napaka: "" }));
    for (const [kje, h] of [["kartica", kartica(d)], ["dok", dok(d)], ["plosca", plosca]] as const) {
      expect(h, kje).toContain(`<span></span>${besedilo}<span></span>`);
      expect(h.indexOf(besedilo), kje).toBeGreaterThan(0);
    }
    expect(plosca.indexOf("Dovoli enkrat")).toBeGreaterThan(plosca.indexOf(besedilo));
  });
  it("cel seznam je »viden« sele, ko sta bila vidna zacetek in konec, tudi vsak ob svojem casu", () => {
    let klicev = 0;
    const o = obCelem(() => void klicev++);
    o([{ target: "zacetek", isIntersecting: true }, { target: "konec", isIntersecting: false }]);
    o([{ target: "zacetek", isIntersecting: false }]);
    o([{ target: "zacetek", isIntersecting: true }]);
    expect(klicev).toBe(0);
    o([{ target: "konec", isIntersecting: true }]);
    expect(klicev).toBe(1);
  });
  it("»Dovoli te korake« je do takrat onemogocen in pove, zakaj", () => {
    const g = (zaposlen: boolean) => renderToStaticMarkup(createElement(GumbDovoli, { zaposlen, prikazan: { current: 0 }, napis: "zankaDovoliNacrt", ...(zaposlen ? { namig: sl2.zankaNacrtPreberi } : {}), onDovoli: () => undefined }));
    expect(g(true)).toMatch(new RegExp(`disabled="" title="${sl2.zankaNacrtPreberi}">${sl2.zankaDovoliNacrt}<`));
    expect(g(false)).not.toContain("disabled");
  });
});

describe("besedila", () => {
  it("vrstica naloge v anglescini", () => {
    expect(nalogaZanke({ koda: "N-0012", faza: "caka_potrditev" }, "en")).toBe("N-0012 · Needs you · approval");
    expect(en2.zankaNajprejPotrdi).toMatch(/allow or deny/i);
  });

  // edini preizkus po izvorni kodi: pravilo »barve samo iz obstojecih spremenljivk CSS« (izris ga ne pokaze)
  it("barve samo iz obstojecih spremenljivk: brez zapisanih barv v doku, kartici, nadzoru zanke in stikalu MCP", () => {
    for (const f of ["dok.tsx", "lina-dela.tsx", "nadzor-zanke.tsx", "lina-mcp-stikalo.tsx"]) {
      const vir = readFileSync(new URL(`../../components/lina2/${f}`, import.meta.url), "utf8");
      expect(vir, f).not.toMatch(/#[0-9a-fA-F]{3,6}\b|rgba?\(|hsla?\(/);
      // lina-dela.tsx s style poda samo stevili koraka kot spremenljivki CSS (dolzina vrstice), drugje atributa style ni
      if (f !== "lina-dela.tsx") expect(vir, f).not.toMatch(/style=\{/);
    }
  });
});
