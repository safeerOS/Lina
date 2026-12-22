/** Linin dok (lastnik 20. 12. 2026: »Naj bo dok zgoraj na sredi«): cista logika nacina, gumbov in tipkovnice. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stanjeDoka, premikFokusa, jeBliznjicaDoka, trajanjeBesedilo, trajanjeKoraka, KORAKOV_V_DOKU, postanekTab, fokusPoIzgubi, dokNaStrani, nadzorNapove } from "./dok-stanje.ts";
import { sl2, en2 } from "./besedila.ts";

const mir = { zanka: null, glas: "mirno" as const, vnosov: 0, koncanViden: false };

test("miruje: pika + mikrofon; z dvema postavkama »Potrebuje vnos« se pokaze stevec 2", () => {
  const a = stanjeDoka(mir);
  assert.equal(a.nacin, "pika");
  assert.deepEqual(a.gumbi, ["mikrofon"]);
  assert.equal(a.stanje, "pripravljena");
  const b = stanjeDoka({ ...mir, zanka: { faza: "miruje" }, vnosov: 2 });
  assert.equal(b.nacin, "pika");
  assert.equal(b.stevec, 2);
  assert.deepEqual(b.gumbi, ["mikrofon", "vnos"]);
  assert.equal(b.stanje, "caka");
});

test("dela: vrstica z »Ustavi«, vrstica stanja je zadnji korak ali cilj", () => {
  const a = stanjeDoka({ ...mir, zanka: { faza: "dela", cilj: "Uredi mapo", opis: "Klikam Shrani", zadnje: "odprla Datoteke" } });
  assert.equal(a.nacin, "vrstica");
  assert.equal(a.stanje, "izvaja");
  assert.equal(a.vrstica, "Klikam Shrani");
  assert.deepEqual(a.gumbi, ["mikrofon", "zaslon", "ustavi", "vec"]);
  assert.equal(stanjeDoka({ ...mir, zanka: { faza: "dela", cilj: "Uredi mapo" } }).vrstica, "Uredi mapo");
  assert.deepEqual(stanjeDoka({ ...mir, zanka: { faza: "polovica" } }).gumbi, ["mikrofon", "zaslon", "nadaljuj", "ustavi", "vec"]);
  assert.deepEqual(stanjeDoka({ ...mir, zanka: { faza: "caka_tebe" } }).gumbi, ["mikrofon", "zaslon", "naredil_sem", "ustavi", "vec"]);
});

test("potrditev: Dovoli enkrat / Zavrni, fokus se NE premakne sam (napove aria-live)", () => {
  const a = stanjeDoka({ ...mir, zanka: { faza: "caka_potrditev", opis: "Izbrisem datoteko?" }, vnosov: 1 });
  assert.equal(a.nacin, "potrditev");
  assert.equal(a.stanje, "caka");
  assert.equal(a.samodejniFokus, false);
  assert.deepEqual(a.gumbi, ["mikrofon", "odloci", "zaslon", "dovoli", "zavrni", "ustavi", "vec"], "stevec vnosa se med potrditvijo umakne");
  assert.equal(a.odprtoPrivzeto, true, "vprasanje je vidno brez klika");
  assert.equal(stanjeDoka({ ...mir, zanka: { faza: "dela" } }).odprtoPrivzeto, false);
});

test("konec: izid ostane, dokler ga lastnik ne skrije; skrit konec je spet pika", () => {
  const z = { faza: "koncano", izid: "Mapa je urejena." };
  const a = stanjeDoka({ ...mir, zanka: z, koncanViden: true });
  assert.equal(a.nacin, "konec");
  assert.equal(a.vrstica, "Mapa je urejena.");
  assert.deepEqual(a.gumbi, ["mikrofon", "zaslon", "skrij", "vec"]);
  assert.equal(stanjeDoka({ ...mir, zanka: z, koncanViden: false }).nacin, "pika");
  assert.equal(stanjeDoka({ ...mir, zanka: { faza: "ustavljeno", izid: "" }, koncanViden: true }).stanje, "ustavljeno");
});

test("Pogovor in Naloge imata nadzor ze v plosci: dok tam ne podvaja Ustavi / Dovoli / Zavrni", () => {
  const a = stanjeDoka({ ...mir, zanka: { faza: "caka_potrditev" }, nadzorDrugje: true });
  assert.equal(a.nacin, "potrditev");
  assert.deepEqual(a.gumbi, ["mikrofon", "odloci"], "0.2.64: vrstica »Čaka vas · potrditev« samo odpre mesto odlocitve, ne odloci");
  assert.equal(a.odprtoPrivzeto, false);
});

test("glas: med poslusanjem in prepisom je vrstica z opisom, stanje »izvaja«", () => {
  const a = stanjeDoka({ ...mir, glas: "poslusam" });
  assert.equal(a.nacin, "vrstica");
  assert.equal(a.stanje, "izvaja");
  assert.equal(a.vrsticaKljuc, "dokPoslusam");
  assert.equal(stanjeDoka({ ...mir, glas: "prepisujem" }).vrsticaKljuc, "dokPrepisujem");
  // delo zanke ima prednost pred glasom
  assert.equal(stanjeDoka({ ...mir, glas: "poslusam", zanka: { faza: "dela", opis: "Klikam" } }).vrsticaKljuc, null);
});

test("potek: zadnjih 5 korakov, polje s streznika je lahko odsotno ali pokvarjeno; trajanje se bere obrambno", () => {
  assert.equal(KORAKOV_V_DOKU, 5);
  assert.deepEqual(stanjeDoka({ ...mir, zanka: { faza: "dela" } }).potek, []);
  const p = ["1", "2", "3", "4", "5", "6", "7"];
  assert.deepEqual(stanjeDoka({ ...mir, zanka: { faza: "dela", potek: p } }).potek, ["3", "4", "5", "6", "7"]);
  assert.deepEqual(stanjeDoka({ ...mir, zanka: { faza: "dela", potek: "ni seznam" as never } }).potek, []);
  assert.deepEqual(stanjeDoka({ ...mir, zanka: { faza: "dela", potek: ["a", 3 as never, ""] } }).potek, ["a"]);
  // streznik: trajanje = { korak, model, lastnik, izvedba } v ms (zanka-zaslona.server.ts)
  assert.deepEqual(stanjeDoka({ ...mir, zanka: { faza: "dela", trajanje: { korak: 3, model: 4200, lastnik: 0, izvedba: 850 } } }).trajanje, { korak: 3, branje: 0, model: 4200, priprava: 0, izvedba: 850 });
  for (const slabo of [undefined, null, 4200, [1, 2], "x", { korak: 0, model: 0, lastnik: 0, izvedba: 0 }, { korak: 2, model: "1", izvedba: 3 }, { korak: 2, model: -1, izvedba: 3 }]) {
    assert.equal(trajanjeKoraka(slabo), null, JSON.stringify(slabo));
  }
  assert.equal(trajanjeBesedilo(sl2.zankaTrajanje, { korak: 3, branje: 300, model: 4200, priprava: 0, izvedba: 900 }), "korak 3 · branje 0.3 s · model 4.2 s · priprava 0.0 s · dejanje 0.9 s");
  assert.equal(trajanjeBesedilo(en2.zankaTrajanje, { korak: 3, branje: 300, model: 4200, priprava: 0, izvedba: 900 }), "step 3 · reading 0.3 s · model 4.2 s · preparation 0.0 s · action 0.9 s");
});

test("tipkovnica: puscici krozita med gumbi, Home / End, drugo ne premakne; bliznjica Ctrl+. (ne v kombinaciji z Alt)", () => {
  assert.equal(premikFokusa("ArrowRight", 0, 3), 1);
  assert.equal(premikFokusa("ArrowRight", 2, 3), 0);
  assert.equal(premikFokusa("ArrowLeft", 0, 3), 2);
  assert.equal(premikFokusa("Home", 2, 3), 0);
  assert.equal(premikFokusa("End", 0, 3), 2);
  assert.equal(premikFokusa("a", 1, 3), null);
  assert.equal(premikFokusa("ArrowRight", 0, 0), null);
  assert.equal(jeBliznjicaDoka({ key: ".", ctrlKey: true, metaKey: false, altKey: false }), true);
  assert.equal(jeBliznjicaDoka({ key: ".", ctrlKey: false, metaKey: true, altKey: false }), true);
  assert.equal(jeBliznjicaDoka({ key: ".", ctrlKey: false, metaKey: false, altKey: false }), false);
  assert.equal(jeBliznjicaDoka({ key: ".", ctrlKey: true, metaKey: false, altKey: true }), false);
});

test("besedila doka so v sl in en; slog: samo zetoni, pravilo za zmanjsano gibanje, cilji 44 px", () => {
  for (const k of ["dokAria", "dokPoslusam", "dokPrepisujem", "dokMikVklopi", "dokMikIzklopi", "dokVec", "dokPotek", "dokBrezPoteka", "zankaTrajanje", "zankaPotek", "dokCaka"] as const) {
    assert.ok(sl2[k] && en2[k], k);
  }
  const css = readFileSync(new URL("./lina2.css", import.meta.url), "utf8");
  const dok = css.slice(css.indexOf("/* Linin dok"), css.indexOf("/* konec: Linin dok"));
  assert.ok(dok.length > 200, "blok doka");
  assert.doesNotMatch(dok, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\(/, "barve samo iz spremenljivk");
  assert.match(dok, /@media \(prefers-reduced-motion: no-preference\)/, "gibanje samo brez zahteve po mirovanju");
  assert.doesNotMatch(dok.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}/g, ""), /animation|transition/, "zunaj pravila ni gibanja");
  assert.match(dok, /\.lina-dok-mik \{[^}]*min-width: 44px;[^}]*min-height: 44px;/);
  assert.match(dok, /\.lina-dok-vec \{[^}]*max-height: 260px;[^}]*position: absolute;/, "razsiritev prekriva, ne odriva");
});

test("vgradnja: dok je v glavi namesto traku »Lina dela«, ovije NadzorZanke (gumbi in zeton niso podvojeni)", () => {
  const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");
  const glava = okvir.slice(okvir.indexOf('<header className="lina2-vrh"'), okvir.indexOf("</header>"));
  assert.match(glava, /<Dok\s/);
  assert.doesNotMatch(okvir, /<NadzorZanke trak/, "tretje vrstice (traku) ni vec");
  const dok = readFileSync(new URL("./dok.tsx", import.meta.url), "utf8");
  assert.match(dok, /<NadzorZanke napoved=\{l\.napoved\} zVnosom=\{false\}/);
  assert.match(dok, /role="toolbar"/);
  assert.doesNotMatch(dok, /\.zeton|zeton:|zankaZaslonaUkazFn/, "zeton in ukazi ostanejo v nadzor-zanke.tsx");
  // potek in trajanje sta tudi v nadzoru na strani Pogovor / Naloge (<details>), z istim branjem kot v doku
  const n = readFileSync(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(n, /const koraki = potekZanke\(st\.potek\);\s*\n\s*const trajanje = trajanjeKoraka\(st\.trajanje\);/);
  assert.match(n, /<details[\s\S]{0,200}t2\("zankaPotek"\)[\s\S]{0,200}koraki\.map/);
  assert.match(n, /trajanjeBesedilo\(t2\("zankaTrajanje"\), /);
  assert.doesNotMatch(dok, /autoFocus|\.focus\(\)[^\n]*dovoli/i, "fokus ne skoci na Dovoli");
});

// Pregled delte 20. 12. 2026
test("fokus doka se pomni po IMENU gumba: ko se seznam spremeni, Ctrl+. ali Tab nikoli ne pristaneta na »Dovoli enkrat«", () => {
  // prej indeks 2: »nadaljuj« -> po prehodu v potrditev »dovoli«
  assert.equal(postanekTab("nadaljuj", ["mikrofon", "zaslon", "dovoli", "zavrni", "ustavi", "vec"]), "mikrofon");
  assert.equal(postanekTab("vnos", ["mikrofon", "zaslon", "dovoli", "zavrni", "ustavi", "vec"]), "mikrofon");
  assert.equal(postanekTab("ustavi", ["mikrofon", "zaslon", "dovoli", "zavrni", "ustavi", "vec"]), "ustavi", "gumb, ki ostane, obdrzi fokus");
  assert.equal(postanekTab("dovoli", ["mikrofon", "zaslon", "ustavi", "vec"]), "mikrofon");
});

test("po Dovoli / Zavrni / Skrij se fokus vrne na neskodljiv gumb (»Potek«), sicer na vsebino strani; nikoli na gumb z ukazom", () => {
  assert.equal(fokusPoIzgubi(["mikrofon", "zaslon", "ustavi", "vec"]), "vec");
  assert.equal(fokusPoIzgubi(["mikrofon", "zaslon", "dovoli", "zavrni", "ustavi", "vec"]), "vec");
  assert.equal(fokusPoIzgubi(["mikrofon"]), null, "dok je samo pika: fokus gre na #glavna-vsebina");
  assert.equal(fokusPoIzgubi(["mikrofon", "vnos"]), null);
});

test("Naloge (»racunalnik«): nadzor zanke je v doku (stolpec pogovora z drugim nadzorom je tam skrit); mikrofon odpre Pogovor", () => {
  assert.deepEqual(dokNaStrani("racunalnik"), { nadzorDrugje: false, napoved: true, mikNaPogovor: true, vnosDrugje: false, skrijDrugje: false });
  assert.deepEqual(dokNaStrani("pogovor"), { nadzorDrugje: true, napoved: false, mikNaPogovor: false, vnosDrugje: false, skrijDrugje: false }, "nadzor na Pogovoru napoveduje sam");
  // pregled delte 3: odprto platno (zavihek »Lina dela«) odlocitve ne spremeni, ker ima svoj role=status (pregled-delte-3.test.ts)
  // skica lastnika 20. 12. 2026: na Domovu so ukazi v kartici »Lina dela« in stevilo v vrstici povzetka; dok kaze samo stanje in mikrofon,
  // napoveduje pa se naprej on (kartica je izris iste instance nadzora in nima svojega zivega obmocja)
  assert.deepEqual(dokNaStrani("domov"), { nadzorDrugje: true, napoved: true, mikNaPogovor: false, vnosDrugje: true, skrijDrugje: true });
  assert.deepEqual(dokNaStrani("koledar"), { nadzorDrugje: false, napoved: true, mikNaPogovor: true, vnosDrugje: false, skrijDrugje: false });
  const g = stanjeDoka({ ...mir, zanka: { faza: "caka_potrditev" }, nadzorDrugje: dokNaStrani("racunalnik").nadzorDrugje }).gumbi;
  assert.ok(g.includes("dovoli") && g.includes("zavrni") && g.includes("ustavi"));
});

test("dok.tsx: fokus po imenu, vrnitev fokusa, vidna napaka (en sam alert), napoved samo enkrat, konec z »Zapri Linin zaslon«", () => {
  const dok = readFileSync(new URL("./dok.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(dok, /aktivni = useRef\(0\)/);
  assert.match(dok, /aktivni = useRef<GumbDoka>\("mikrofon"\)/);
  assert.match(dok, /postanekTab\(aktivni\.current, /);
  assert.match(dok, /fokusPoIzgubi\(/);
  assert.match(dok, /getElementById\("glavna-vsebina"\)\?\.focus\(\)/);
  assert.doesNotMatch(dok, /role="alert" className="sr-only"/, "napaka ukaza ni samo za bralnik zaslona");
  assert.match(dok, /<p role="alert" className="lina-dok-vec lina-dok-napaka">/);
  assert.match(dok, /<NadzorZanke napoved=\{l\.napoved\} zVnosom=\{false\}/);
  assert.match(dok, /napovedDoka\(\{ napoved, nacin: s\.nacin, vrstica: s\.vrstica, glas, nalogaCaka: s\.nalogaCaka \}\)/);
  assert.match(dok, /d\?\.gumbi\.zapriZaslon/);
  const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");
  assert.match(okvir, /const naStrani = dokNaStrani\(aktivnaStran\);/);
  assert.match(okvir, /nadzorDrugje=\{naStrani\.nadzorDrugje\}/);
  assert.match(okvir, /if \(naStrani\.mikNaPogovor\) pojdi\("pogovor"\);/);
  const css = readFileSync(new URL("./lina2.css", import.meta.url), "utf8");
  assert.match(css, /\.lina-dok-vrsta \{\s*\n\s*display: flex;[^}]*flex-wrap: wrap;/, "osnovno pravilo (ne samo <=900 px): gumbi se prelomijo namesto prekrivanja glave (901-1280 px)");
  assert.match(css, /@media \(900px < width <= 1280px\) \{\s*\n\s*\.lina2-vrh:has\(\.lina-dok-mesto\) \{[^}]*\}\s*\n\s*\.lina2-vrh:has\(\.lina-dok-mesto\) > \.lina-dok \{ grid-column: 1 \/ -1; grid-row: 2;/, "901-1280 px: dok z gumbi v svoji vrstici pod glavo");
  assert.match(css, /\.lina2-vrh:has\(\.lina-dok:not\(\[data-nacin="pika"\]\)\) \{[^}]*position: sticky;/, "dok ostane viden na pomaknjeni strani");
  assert.match(css, /\.lina-pozornost-vrstica \{[^}]*flex-wrap: wrap;/);
});

test("Domov: dok brez gumbov (samo stanje in mikrofon), tudi ko kaj caka ali Lina caka potrditev; stanje ostane »caka«", () => {
  const d = dokNaStrani("domov");
  for (const faza of ["miruje", "dela", "caka_potrditev", "polovica", "caka_tebe"]) {
    const s = stanjeDoka({ ...mir, zanka: { faza }, vnosov: 2, nadzorDrugje: d.nadzorDrugje, vnosDrugje: d.vnosDrugje });
    // 0.2.64: med potrditvijo je vrstica gumb, ki samo odpre kartico »Lina dela« (tam so besedilo in odlocitvi)
    assert.deepEqual(s.gumbi, faza === "caka_potrditev" ? ["mikrofon", "odloci"] : ["mikrofon"], faza);
  }
  const konec = stanjeDoka({ ...mir, zanka: { faza: "koncano", izid: "Narejeno." }, koncanViden: true, ...d });
  assert.deepEqual(konec.gumbi, ["mikrofon"], "»Skrij« je na Domovu v kartici »Lina dela« (ista instanca nadzora)");
  assert.equal(stanjeDoka({ ...mir, vnosov: 2, nadzorDrugje: true, vnosDrugje: true }).stanje, "caka");
  // drugje stevec ostane (vodi na Domov)
  assert.ok(stanjeDoka({ ...mir, vnosov: 2, nadzorDrugje: true }).gumbi.includes("vnos"));
});

test("pregled delte 2: potrditev napove SAMO dok (prej sta jo napovedali dve zivi obmocji), mikrofon ima en sam mehanizem stanja", () => {
  assert.equal(nadzorNapove("caka_potrditev", true, false), false, "vprasanje napove dok (»Čaka: ...«)");
  assert.equal(nadzorNapove("dela", true, false), true);
  assert.equal(nadzorNapove("polovica", true, false), true);
  assert.equal(nadzorNapove("koncano", false, true), true, "konec se napove");
  assert.equal(nadzorNapove("miruje", false, false), false);
  const n = readFileSync(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(n, /\{nadzorNapove\(st\.faza, tece, konec\) \? vrstica : ""\}/);
  // stanje mikrofona nosi ime gumba (»Vklopi mikrofon« / »Izklopi mikrofon in pošlji«); aria-pressed ob spremenljivem imenu je protisloven
  const dok = readFileSync(new URL("./dok.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(dok, /aria-pressed/);
  assert.match(dok, /data-dok-gumb="mikrofon" data-poslusam=\{poslusam \? "" : undefined\}/);
  const css = readFileSync(new URL("./lina2.css", import.meta.url), "utf8");
  assert.match(css, /\.lina-dok-mik\[data-poslusam\] \{/);
  assert.doesNotMatch(css, /\.lina-dok-mik\[aria-pressed/);
});

// pregled delte 0259 (najdba 12): plosca na Pogovoru je DRUGA instanca nadzora (njen »Skrij« doka ne skrije), zato je dok v nacinu
// konec tam ostal z izidom brez gumba, s katerim bi ga lastnik umaknil
test("Pogovor: dok v nacinu konec dobi »Skrij« (brez podvajanja Ustavi / Dovoli / Zavrni); med delom ostane brez gumbov nadzora", () => {
  const d = dokNaStrani("pogovor");
  for (const faza of ["koncano", "ustavljeno"]) {
    const s = stanjeDoka({ ...mir, zanka: { faza, izid: "Narejeno." }, koncanViden: true, nadzorDrugje: d.nadzorDrugje, vnosDrugje: d.vnosDrugje, skrijDrugje: d.skrijDrugje });
    assert.equal(s.nacin, "konec");
    assert.deepEqual(s.gumbi, ["mikrofon", "skrij"], faza);
  }
  assert.deepEqual(stanjeDoka({ ...mir, zanka: { faza: "koncano" }, koncanViden: false, ...d }).gumbi, ["mikrofon"], "skrit konec: pika brez gumba");
  for (const faza of ["dela", "polovica", "caka_tebe"]) assert.deepEqual(stanjeDoka({ ...mir, zanka: { faza }, ...d }).gumbi, ["mikrofon"], faza);
  assert.deepEqual(stanjeDoka({ ...mir, zanka: { faza: "caka_potrditev" }, ...d }).gumbi, ["mikrofon", "odloci"], "vrstica, ki pripelje do plosce");
  assert.match(readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8"), /skrijDrugje=\{naStrani\.skrijDrugje\}/);
  assert.match(readFileSync(new URL("./dok.tsx", import.meta.url), "utf8"), /stanjeDoka\(\{ zanka: d\?\.st \?\? null, glas, vnosov, koncanViden: d\?\.koncanViden \?\? false, nadzorDrugje, vnosDrugje, skrijDrugje, naloge \}\)/);
});
