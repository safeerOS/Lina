// 28. 12. 2026 (klic ni bil prevzet): Google AI Studio od 28. 5. 2026 izdaja kljuce oblike »AQ.…« namesto »AIza…«
// (aistudio.google.com/docs/api-key). Vse, kar skrije stari kljuc, mora skriti tudi novega.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { zakrijSkrivnosti, zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { filtrirajIzhod, KLJUC_GOOGLE, PRED_KLJUCEM, prerezanGoogle, repZa } from "./izhodni-filter.ts";
import { ocistiIzpis } from "./prijava-google.server.ts";
import { OsnutekPretoka } from "./osnutek-pretoka.ts";
import { jeSkrivnost } from "./spomin.ts";
import { imaSkrivnostIzhoda } from "./stiskanje-izhodov.ts";
// @ts-expect-error - .mjs brez tipov
import { PREPOVEDANI_VZORCI } from "../../../scripts/skili-asistentka-v-modul.mjs";

const { NOV_GOOGLE, REP, zakrijVrstico } = createRequire(import.meta.url)("../../../lupina/pomocniki.js") as { NOV_GOOGLE: RegExp; REP: RegExp; zakrijVrstico: (v: string) => string };

// izmisljena, sestavljena iz delov: v javnem repozitoriju ni niza v obliki pravega kljuca
const NOV = ["AQ", `Ab8${"Izmisljen0".repeat(5)}`].join(".");
const S_PIKO = ["AQ", `Ab8${"Izmisljen0".repeat(3)}`, "Drugi0Del0Izmisljen"].join(".");
const STAR = `AIza${"Izmisljen0".repeat(3)}00000`;
const NISO = ["FAQ.odgovori-na-vprasanja-strank", "FAQ.Kako-narociti-Izdelek-2026", "FAQ_AQ.Kako-narociti-Izdelek-2026", "AQ.porocilo-kakovost-zraka-2026.pdf", "/data/AQ.meritve.postaja-ljubljana.csv", "see AQ.section-2.1.introduction", "AQ.kratek", `AQ${".".repeat(30)} stran 12`, "Vprasanje AQ. In odgovor."];

const MASKE: Record<string, (s: string) => string> = {
  filtrirajIzhod: (s) => filtrirajIzhod(s, { vsebinaKlica: false }).besedilo,
  zakrijZnaneSkrivnosti,
  zakrijVrstico,
  ocistiIzpis: (s) => ocistiIzpis(s, "").join("\n"),
};
/** Kljuca ne sme pokazati nobena maska, spoznati pa ga morata spomin in stiskanje izhodov. */
function skrit(v: string, k: string) {
  for (const [ime, f] of Object.entries(MASKE)) assert.ok(!f(v).includes(k.slice(0, 12)) && !f(v).includes(k.slice(-6)), `${ime}: ${JSON.stringify(v.replace(k, k.slice(0, 5)))}`);
  assert.equal(jeSkrivnost(v), true, "spomin");
  assert.equal(imaSkrivnostIzhoda(v), true, "stiskanje izhodov");
}

test("nov in star kljuc Google sta skrita v vsakem izpisu", () => {
  for (const k of [NOV, S_PIKO, STAR]) {
    // ubezni zapis (izpis v JSON, naslov, barva ukazne vrstice) tik pred kljucem ga ne sme skriti pred masko
    for (const v of [`napaka pri klicu ${k} za model`, `(${k})`, k, `kljuc=${k}, konec`, `{"v":"napaka\\n${k}"}`, `key%3D${k}`, `{"v":"a=1\\u0026${k}"}`, `a\\x26${k}`, `\u001b[01;31m\u001b[K${k}\u001b[m`, `{"v":"\\u001b[31m${k}"}`]) {
      skrit(v, k);
      assert.ok(PREPOVEDANI_VZORCI.some(([ime, r]: [string, RegExp]) => ime === "kljuc-google" && r.test(v)), "skili asistentke");
    }
  }
});

test("kratek nov kljuc ujame spomin, kljuc z nevidnim znakom pa vsaka maska", () => {
  const kratek = ["AQ", "Ab8Izmisljen_kljuc-brez-dolgega"].join(".");
  assert.equal(jeSkrivnost(`napaka pri klicu ${kratek} za model`), true);
  assert.equal(jeSkrivnost(`napaka pri klicu ${kratek.slice(0, 9)}\u200b${kratek.slice(9)} za model`), true);
  for (const k of [NOV, S_PIKO, STAR]) {
    for (const nevidno of ["\u200b", "\u00ad", "\u2060\ufeff"]) {
      skrit(`beseda${nevidno}${k} tu`, k);
      for (const i of [2, 9, 30]) skrit(`kljuc ${k.slice(0, i)}${nevidno}${k.slice(i)} tu`, k);
    }
    for (const i of [2, 9, 30]) assert.equal(zakrijZnaneSkrivnosti(`kljuc ${k.slice(0, i)}\u200b${k.slice(i)} tu`), "kljuc [zakrito] tu", String(i));
  }
  const druzina = "druzina \u{1F469}\u200d\u{1F467} in mehki\u00advezaj";
  assert.equal(zakrijZnaneSkrivnosti(druzina), druzina);
  assert.equal(zakrijZnaneSkrivnosti(`beseda\u200bsk-${"Izmisljen0".repeat(2)} tu`), "beseda\u200b[zakrito] tu");
});

test("zeton JWT za dobesednim »\\n« je skrit", () => {
  const [glava, telo, podpis] = ["eyJhbGciOiJub25l", "eyJJem1pc2xqZW4", "Izmisljen0podpis"] as const;
  for (const f of [MASKE.filtrirajIzhod!, zakrijZnaneSkrivnosti]) assert.ok(!f(`{"v":"a\\n${glava}.${telo}.${podpis}"}`).includes("podpis"));
  // nevidni znak ob piki ali sredi dela: noben del zetona ne ostane
  for (const v of [`${glava}.\u200b${telo}.${podpis}`, `${glava}\u00ad.${telo}.${podpis}`, `${glava}.${telo.slice(0, 6)}\u200b${telo.slice(6)}.\u2060${podpis}`])
    for (const del of [telo.slice(6), podpis]) assert.ok(!MASKE.filtrirajIzhod!(`zeton ${v} tu`).includes(del), JSON.stringify(v));
});

test("zeton drugega ponudnika za besedo in nevidnim znakom je skrit, navadna beseda ostane", () => {
  const R = "Qw7rTy9uIoPa5sDf3gHjKl1zXc8vBnMm246";
  for (const k of [`sk-${R}`, `sk-ant-${R}`, `ghp_${R}a`, `github_pat_${R}`, `ya29.${R}`]) for (const [ime, f] of Object.entries(MASKE)) {
    const viden = (v: string) => f(v).includes(R.slice(0, 20));
    // vsaka maska pozna svoje ponudnike (prijava Google in lupina ne vseh); kar skrije za presledkom, skrije tudi za nevidnim znakom
    if (viden(`beseda ${k} tu`)) assert.ok(ime === "ocistiIzpis" || ime === "zakrijVrstico", `${ime} ne pozna ${k.slice(0, 7)}`);
    else for (const nevidno of ["\u200b", "\u00ad", "\u2060\ufeff"]) {
      assert.ok(!viden(`beseda${nevidno}${k} tu`), `${ime} ${k.slice(0, 7)} ${JSON.stringify(nevidno)}`);
      // nevidni znak sredi zetona: kjer je skrit zacetek, je skrit tudi rep
      const rep = f(`beseda ${k.slice(0, -8)}${nevidno}${k.slice(-8)} tu`);
      assert.ok((rep.includes(R.slice(0, 12)) || !rep.includes(k.slice(-8))) && rep.endsWith(" tu"), `${ime} rep ${k.slice(0, 7)}: ${rep}`);
    }
  }
  for (const v of ["Ri\u00adsk-management-plan", "ta\u00adsk-force-2026-Koncna"]) assert.equal(MASKE.filtrirajIzhod!(v), v.replace("\u00ad", ""));
});

test("dva nevidna znaka v kljucu, kljuc pred »-geslo:« in dolg kljuc s piko: nic ne ostane vidno", () => {
  for (const k of [NOV, S_PIKO, STAR]) skrit(`kljuc ${k.slice(0, 9)}\u200b${k.slice(9, 24)}\u00ad${k.slice(24)} tu`, k);
  const R = "Qw7rTy9uIoPa5sDf3gHjKl1zXc8vBnMm246", dolg = ["AQ", (R + R).slice(0, 50), R.slice(0, 20)].join(".");
  // geslo po imenu skrivajo samo nekatere maske (zakrijZnaneSkrivnosti in ocistiIzpis ne)
  for (const [ime, f] of Object.entries({ ...MASKE, zakrijSkrivnosti })) {
    const v = f(`${NOV}-geslo: Skrivno123 in ${dolg} tu`);
    for (const del of [NOV.slice(3, 15), ...(f("geslo: Skrivno123").includes("Skrivno123") ? [] : ["Skrivno123"]), R.slice(0, 12), R.slice(8, 20)]) assert.ok(!v.includes(del), `${ime}: ${v}`);
    assert.ok(v.endsWith(" tu"), `${ime}: ${v}`);
  }
});

test("»_« pred kljucem ni meja: ime datoteke ostane, dolga vrednost za besedo zeton je skrita v celoti, cas ostane linearen", () => {
  for (const v of ["help_sk-dokumentacija-projekta.md", "locale_sk-Latn-SK-posix", "my_AKIAABCDEFGHIJKLMNOP"]) for (const f of [MASKE.filtrirajIzhod!, zakrijZnaneSkrivnosti]) assert.equal(f(v), v);
  assert.equal(MASKE.filtrirajIzhod!("token: AbCd1234EfGh5678IjKl_sk-Mn90OpQr12StUv34"), "token: [KLJUC]");
  for (const v of [`${"_ghp_".repeat(20_000)}-`, `${"_github_pat_".repeat(8_300)}-`, "\u200b".repeat(100_000), "\\n".repeat(50_000), "%3DAQ.".repeat(16_000), "eyJ-".repeat(50_000), "[zakrito]\u200b".repeat(18_000), "-AQ..".repeat(40_000), "sk-ant-".repeat(28_000), "a\u200bsk-ant-".repeat(18_000)]) {
    const zacetek = process.cpuUsage();
    for (const f of Object.values(MASKE)) f(v);
    jeSkrivnost(v);
    imaSkrivnostIzhoda(v);
    const { user, system } = process.cpuUsage(zacetek);
    assert.ok(user + system < 1_500_000, `${v.slice(0, 12)}: ${user + system} us`);
  }
});

test("kopiji pravila brez uvoza (lupina, skripta skilov) sta enaki izvirniku", () => {
  const izvirnik = new RegExp(PRED_KLJUCEM + KLJUC_GOOGLE, "u").source;
  const [, skili] = PREPOVEDANI_VZORCI.find(([ime]: [string, RegExp]) => ime === "kljuc-google") as [string, RegExp];
  assert.equal(NOV_GOOGLE.source, `${PRED_KLJUCEM}(?:${prerezanGoogle("\\[skrito\\]")}|${KLJUC_GOOGLE})`, "lupina");
  assert.equal(REP.source, repZa("\\[skrito\\]").source, "lupina, rep");
  assert.ok(skili.source.endsWith(izvirnik), "skripta skilov");
});

test("dolg kljuc s piko in nevidnim znakom: rep za skrito sredino ni viden", () => {
  const R = "Qw7rTy9uIoPa5sDf3gHjKl1zXc8vBnMm246", sredina = (R + R).slice(0, 50), rep = "Zx1Cv2Bn3Mm4Qq5Ww6Ee";
  for (const v of [`a AQ\u200b.${sredina}.${rep} b`, `a A\u00adQ.${sredina}.${rep} b`, `a AQ.Ab8x\u2060y.${sredina}.${rep} b`, `a AQ.Ab8xy.${sredina}\u200b.${rep} b`]) {
    for (const [ime, f] of Object.entries(MASKE)) assert.ok(!f(v).includes(rep.slice(-12)) && f(v).endsWith(" b"), `${ime}: ${f(v)}`);
  }
});

test("filter navadnega besedila ne pokvari s svojo oznako meje, beseda z mehkim vezajem ni kljuc", () => {
  const izvor = readFileSync(new URL("./izhodni-filter.ts", import.meta.url), "utf8").split("\n").find((v) => v.startsWith("const MEJA"))!;
  for (const v of ["x0meja0xabc ostane", izvor]) assert.deepEqual([filtrirajIzhod(v, { vsebinaKlica: false }).besedilo, filtrirajIzhod(v, { vsebinaKlica: false }).kategorije.kljuc], [v, 0]);
  for (const b of ["proj-management-plan", "or-opportunity-analysis", "ant-colony-optimizacija"]) assert.equal(MASKE.filtrirajIzhod!(`Ri\u00adsk-${b} ostane`), `Risk-${b} ostane`);
});

test("navadno besedilo s podobnim zacetkom ostane", () => {
  for (const v of NISO) {
    assert.equal(filtrirajIzhod(v, { vsebinaKlica: false }).besedilo, v);
    assert.equal(zakrijZnaneSkrivnosti(v), v);
    assert.equal(zakrijVrstico(v), v);
    assert.equal(jeSkrivnost(v), false, v);
    assert.equal(imaSkrivnostIzhoda(v), false, v);
    assert.ok(!PREPOVEDANI_VZORCI.some(([ime, r]: [string, RegExp]) => ime === "kljuc-google" && r.test(v)), v);
  }
});

test("kljuc, ki prihaja po delih, se v osnutku odgovora ne pokaze", () => {
  const besedilo = `Tvoj kljuc je ${NOV} in to je vse. ${"Lina razlaga in razlaga. ".repeat(6)}`;
  for (const korak of [1, 3, 7]) {
    const o = new OsnutekPretoka();
    for (let i = 0; i < besedilo.length; i += korak) {
      const vidno = o.dodaj(besedilo.slice(i, i + korak));
      assert.ok(!vidno.includes(NOV.slice(0, 9)), `korak ${korak}: ${vidno.slice(-60)}`);
    }
  }
});
