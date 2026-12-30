/** Lastnik 20. 12. 2026: plosca »Potrebuje tvojo pozornost« - stiri skupine iz obstojecih virov, kompaktno, brez pomika Domova. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { jeOdprta, imaStranVira, poSkupinah, postavkePozornosti, privzetoOdprta, smePotrditi, sporociloPlosce, viriZaPlosco, vnosovZunajDomova, zankaZaPlosco } from "./pozornost.ts";

const prazno = { viri: [], vrstice: [], zanka: null, cakaPotrditev: false, googlePotekla: false };

test("vsak vir pristane v pravi skupini z enotnim stanjem", () => {
  const p = postavkePozornosti({
    viri: [
      { vir: "vprasanja", stevilo: 2, najstarejse: null },
      { vir: "posta", stevilo: 0, najstarejse: null },
      { vir: "preklop", stevilo: 1, najstarejse: null },
      { vir: "n8n", napaka: true },
    ],
    vrstice: ["delam: uredi mapo · merila 1/3", "narejeno: povzetek", "ni narejeno: izvoz · dokazano 0/2"],
    zanka: { faza: "caka_potrditev", cilj: "odpri stran" },
    cakaPotrditev: true,
    googlePotekla: true,
  });
  const s = poSkupinah(p);
  assert.deepEqual(s.vnos.map((x) => x.id), ["potrditev", "zanka", "vir-vprasanja"]);
  assert.deepEqual(s.tece.map((x) => x.id), ["naloga-0"]);
  assert.deepEqual(s.koncano.map((x) => x.id), ["naloga-1"]);
  assert.deepEqual(s.neuspesno.map((x) => x.id), ["naloga-2", "vir-n8n", "vir-preklop", "google"]);
  assert.ok(s.vnos.every((x) => x.stanje === "caka") && s.neuspesno.every((x) => x.stanje === "napaka"));
});

test("nic ne caka = nic postavk; mirujoca zanka ni postavka; ustavljena je med koncanimi", () => {
  assert.deepEqual(postavkePozornosti(prazno), []);
  assert.deepEqual(postavkePozornosti({ ...prazno, zanka: { faza: "mirno" } }), []);
  const u = postavkePozornosti({ ...prazno, zanka: { faza: "ustavljeno" } });
  assert.deepEqual(u.map((x) => [x.skupina, x.stanje]), [["koncano", "ustavljeno"]]);
});

test("privzeto je odprta natanko ena skupina (prva neprazna, tudi dolga), ostalo so stevci", () => {
  const n = (vnos: number, tece: number, koncano: number, neuspesno: number) => ({ vnos, tece, koncano, neuspesno });
  assert.equal(privzetoOdprta(n(0, 0, 0, 0)), null);
  assert.equal(privzetoOdprta(n(2, 1, 0, 2)), "vnos", "ne vse tri hkrati");
  assert.equal(privzetoOdprta(n(0, 0, 1, 2)), "koncano");
  // skica lastnika 20. 12. 2026: kartica »Čaka tebe« se pomika v sebi, zato je tudi dolga prva skupina odprta (kar caka lastnika, mora biti vidno)
  assert.equal(privzetoOdprta(n(3, 1, 0, 0)), "vnos", "dolga skupina »caka nate« ni skrita za stevcem");
  assert.equal(privzetoOdprta(n(0, 5, 1, 0)), "tece");
});

test("pozornost.tsx: razsiritev z aria-expanded in aria-controls, Google je ena vrstica z gumbom", () => {
  const vir = readFileSync(new URL("./pozornost.tsx", import.meta.url), "utf8");
  assert.ok((vir.match(/aria-expanded=/g) ?? []).length >= 2);
  assert.match(vir, /aria-controls=/);
  assert.doesNotMatch(vir, /kajPotrebujeTebe\.server|\.server\.ts/);
  const domov = readFileSync(new URL("./domov.tsx", import.meta.url), "utf8");
  assert.match(domov, /<PozornostPlosca /);
  assert.doesNotMatch(domov, /<GooglePrijavaObvestilo|<KajPotrebujeTebeKartica/, "velika obvestila niso vec nad pogovorom");
});

// Pregled delte 20. 12. 2026
test("med nalaganjem in ob zahtevani prijavi plosca NE trdi »Nic ne caka nate«", () => {
  assert.equal(sporociloPlosce(null, 0), null, "odgovora se ni (ali je potrebna prijava)");
  assert.equal(sporociloPlosce("napaka", 0), "napaka");
  assert.equal(sporociloPlosce({ vklop: true, viri: [] }, 0), "prazno");
  assert.equal(sporociloPlosce({ vklop: true, viri: [] }, 2), null);
  assert.equal(sporociloPlosce("napaka", 2), "napaka");
});

test("viri za plosco: null, napaka in izklop = nic; sicer viri z nepregledanimi klici", () => {
  assert.deepEqual(viriZaPlosco(null, 3), []);
  assert.deepEqual(viriZaPlosco("napaka", 3), []);
  assert.deepEqual(viriZaPlosco({ vklop: false, viri: [{ vir: "posta", stevilo: 2, najstarejse: null }] }, 3), []);
  assert.deepEqual(viriZaPlosco({ vklop: true, viri: [{ vir: "posta", stevilo: 2, najstarejse: null }] }, 3), [
    { vir: "posta", stevilo: 2, najstarejse: null },
    { vir: "klici", stevilo: 3, najstarejse: null },
  ]);
});

test("gumb »Odpri« samo za stran, ki obstaja v meniju; »racunalnik« je vedno veljaven", () => {
  assert.equal(imaStranVira("vprasanja", ["domov"]), true, "racunalnik ni v meniju, a je veljavna stran");
  assert.equal(imaStranVira("tajnica", ["domov"]), false);
  assert.equal(imaStranVira("tajnica", ["domov", "nastavitve"]), true);
  assert.equal(imaStranVira("tajnica", undefined), true);
});

test("»Potrdi« v plosci: samo ko je namera izrisana, ni samo fraza in je zadnje Linino sporocilo se vedno isto vprasanje", () => {
  const osnova = { prikazano: "Poklicem Petra?", nameraVidna: true, samoFraza: false, zadnje: "Poklicem Petra?", cakaNate: true };
  assert.equal(smePotrditi(osnova), true);
  assert.equal(smePotrditi({ ...osnova, nameraVidna: false }), false, "nikoli slepo »da«");
  assert.equal(smePotrditi({ ...osnova, samoFraza: true }), false);
  assert.equal(smePotrditi({ ...osnova, zadnje: "Izbrisem mapo?" }), false, "osvezitev zgodovine je vprasanje zamenjala");
  assert.equal(smePotrditi({ ...osnova, cakaNate: false }), false);
  assert.equal(smePotrditi({ ...osnova, prikazano: "  ", zadnje: "  " }), false, "prazna namera");
});

test("stevilo »Potrebuje vnos« zunaj Domova: viri in zanka (potrditev iz pogovora pozna samo Domov)", () => {
  const viri = [{ vir: "vprasanja" as const, stevilo: 2, najstarejse: null }, { vir: "n8n" as const, napaka: true as const }, { vir: "posta" as const, stevilo: 0, najstarejse: null }];
  assert.equal(vnosovZunajDomova(viri, null), 1);
  assert.equal(vnosovZunajDomova(viri, { faza: "caka_potrditev" }), 2);
  assert.equal(vnosovZunajDomova([], { faza: "dela" }), 0);
});

test("pozornost.tsx: Potrdi je ob nameri (ne v vrstici), imena gumbov so vezana na postavko, sprozilec se po uporabi javi", () => {
  const vir = readFileSync(new URL("./pozornost.tsx", import.meta.url), "utf8");
  const potrditev = vir.slice(vir.indexOf('if (p.vrsta === "potrditev")'), vir.indexOf('} else if (p.vrsta === "vir")'));
  // skica lastnika 20. 12. 2026: v vrstici je »Zavrni« (vedno varen); gumba, ki bi potrdil, v vrstici se vedno ni
  assert.doesNotMatch(potrditev, /dejanje = [^;]*onPotrdi\(true/, "v vrstici ni gumba za potrditev");
  assert.match(potrditev, /dejanje = <button[^>]*onClick=\{\(\) => onPotrdi\(false, namera\)\}/, "Zavrni v vrstici poslje samo »ne«");
  assert.equal((vir.match(/onPotrdi\(true/g) ?? []).length, 1, "»da« ima en sam gumb (v podrobnostih)");
  assert.ok(potrditev.indexOf("lina-pozornost-namera") > 0 && potrditev.indexOf("lina-pozornost-namera") < potrditev.indexOf("onPotrdi(true"), "namera je izrisana pred gumbom");
  assert.match(vir, /aria-describedby=\{opisId\}/);
  assert.match(vir, /<span id=\{opisId\} className="lina-pozornost-besedilo"/);
  assert.match(vir, /koren\.current\?\.focus\(\);\s*\n\s*onOdprto\?\.\(\);/);
  const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");
  assert.match(okvir, /onPozornostOdprta=\{\(\) => setOdpriPozornost\(0\)\}/);
  const pogovor = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(pogovor, /smePotrditi\(\{ prikazano, nameraVidna: true, samoFraza: /);
  assert.doesNotMatch(pogovor, /onPotrdi: \(da\) => void poslji\(da \? "da" : "ne"\)/);
});

test("pregled delte 2: razsiritev »Preglej« je vezana na BESEDILO namere; zamenjano vprasanje jo zapre in »Potrdi« izgine", () => {
  const odprl = { id: "potrditev", besedilo: "Poklicem Petra?" };
  assert.equal(jeOdprta(odprl, "potrditev", "Poklicem Petra?"), true);
  assert.equal(jeOdprta(odprl, "potrditev", "Izbrisem mapo?"), false, "osvezitev zgodovine je vprasanje zamenjala: lastnik mora znova klikniti »Preglej«");
  assert.equal(jeOdprta(odprl, "zanka", "Poklicem Petra?"), false);
  assert.equal(jeOdprta(null, "potrditev", ""), false);
  assert.equal(jeOdprta({ id: "naloga-0", besedilo: "" }, "naloga-0", ""), true, "druge postavke: samo id");
  // »Potrdi« poda besedilo, shranjeno ob kliku »Preglej«; varovalo ga primerja z zadnjim Lininim sporocilom
  assert.equal(smePotrditi({ prikazano: odprl.besedilo, nameraVidna: true, samoFraza: false, zadnje: "Izbrisem mapo?", cakaNate: true }), false);
  const vir = readFileSync(new URL("./pozornost.tsx", import.meta.url), "utf8");
  assert.match(vir, /odprto=\{jeOdprta\(podrobno, p\.id, kljuc\(p\)\)\}/);
  assert.match(vir, /onClick=\{\(\) => onPotrdi\(true, pregledano\)\}/, "ne tekoca namera");
  // fokus po Zavrni / Potrdi / Preklici (gumb izgine) in po samodejnem zaprtju razsiritve: na kartico, nikoli na drug ukaz
  assert.match(vir, /if \(notri\.current && \(!document\.activeElement \|\| document\.activeElement === document\.body\)\) koren\.current\?\.focus\(\);/);
  assert.match(vir, /<section ref=\{koren\} tabIndex=\{-1\}[^>]*onFocus=\{\(\) => \(notri\.current = true\)\}/);
});

test("pregled delte 2 (slog): predogled namere reze na celih vrsticah, koda v nameri ni manjsa od 13 px, namig vnosa dobi tropicje", () => {
  const css = readFileSync(new URL("./lina2.css", import.meta.url), "utf8");
  // 3 vrstice po 1.4em = 4.2em drzi samo brez razmikov in z enotno velikostjo pisave v vseh potomcih (odstavki, seznami, koda)
  assert.match(css, /\.lina-pozornost-predogled \{ max-height: 4\.2em;[^}]*line-height: 1\.4;/);
  assert.match(css, /\.lina-pozornost-predogled \* \{ margin-block: 0; padding-block: 0; font-size: inherit; line-height: inherit; \}/);
  assert.match(css, /\.lina-pozornost-predogled button \{ display: none; \}/, "»Kopiraj« je v celi nameri, ne v predogledu");
  assert.match(css, /\.lina-pozornost-namera :is\(code, pre, button, table\) \{ font-size: inherit; \}/);
  assert.match(css, /\.lina2-ukazna textarea::placeholder \{[^}]*text-overflow: ellipsis;/);
  assert.match(css, /\.lina-pozornost:focus-visible \{ outline: 2px solid var\(--color-ink\);/, "kartica s fokusom ima vidno obrobo");
});

// pregled delte 0259 (najdba 12): po koncu in »Skrij« je plosca se naprej stela »Končano 1«, kartica »Lina dela« ob njej pa mirovanje
test("koncana ali ustavljena zanka, ki jo je lastnik skril, se v plosci ne steje vec; vidna, tekoca in napaka ostanejo", () => {
  for (const faza of ["koncano", "ustavljeno"]) {
    const z = { faza, cilj: "odpri urejevalnik", izid: "Narejeno." };
    assert.equal(zankaZaPlosco(z, false), null, `${faza}: skrito`);
    assert.equal(poSkupinah(postavkePozornosti({ ...prazno, zanka: zankaZaPlosco(z, false) })).koncano.length, 0, faza);
    assert.equal(zankaZaPlosco(z, true), z, `${faza}: vidno ostane`);
    assert.equal(poSkupinah(postavkePozornosti({ ...prazno, zanka: zankaZaPlosco(z, true) })).koncano.length, 1, faza);
  }
  for (const faza of ["dela", "caka_potrditev", "caka_tebe", "polovica", "napaka", "miruje"]) {
    const z = { faza };
    assert.equal(zankaZaPlosco(z, false), z, `${faza}: skritje velja samo za konec`);
  }
  assert.equal(zankaZaPlosco(null, true), null);
  const n = readFileSync(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(n, /onStanje\?\.\(zankaZaPlosco\(st \? \{ faza: st\.faza, cilj: st\.cilj, opis: st\.opis, izid: st\.izid \} : null, koncanPrikaz\)\);/);
  assert.match(n, /\}, \[st\?\.faza, st\?\.cilj, st\?\.opis, st\?\.izid, koncanPrikaz\]\);/, "»Skrij« sprozi novo sporocilo plosci");
  assert.ok(n.indexOf("const [koncanPrikaz, setKoncanPrikaz]") < n.indexOf("onStanje?.("), "stanje je doloceno pred ucinkom, ki ga bere");
});

test("Google: kartica in obvestilo uporabljata isti pogoj googleTezava (zastavica »Googla ne uporabljam« ni napaka); potekla prijava s telefona ima svoje besedilo", () => {
  const plosca = readFileSync(new URL("./pozornost.tsx", import.meta.url), "utf8");
  const obvestilo = readFileSync(new URL("../google-prijava.tsx", import.meta.url), "utf8");
  assert.match(plosca, /setGoogle\(googleTezava\(s\)/);
  assert.match(obvestilo, /const tezava = !!s && googleTezava\(s\);/);
  assert.match(plosca, /googleTelefon \? "pozGoogleTelefon" : "pozGoogle"/);
  assert.match(obvestilo, /s\.prejeta \? "gpTelefonPotekla" : "gpPotekla"/);
  const besedila = readFileSync(new URL("./besedila.ts", import.meta.url), "utf8") + readFileSync(new URL("../../lib/lina/besedila.ts", import.meta.url), "utf8");
  for (const k of ["pozGoogleTelefon", "gpTelefonPotekla", "gpTelefonDeluje"]) assert.equal(besedila.split(`${k}:`).length - 1, 2, `${k} v sl in en`);
  assert.doesNotMatch(besedila.match(/gpTelefonPotekla: "[^"]+"/g)!.join(" "), /gcloud|terminal/i);
});
