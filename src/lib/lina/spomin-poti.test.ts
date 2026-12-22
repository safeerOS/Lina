import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { jeSkrivnost } from "./spomin.ts";

/**
 * Filter skrivnosti je vsak niz z 32+ znaki in stevko imel za kljuc, torej tudi pot do datoteke in spletni naslov. Posledica: Lina si
 * naloge ali pogovora, ki pove, kje je datoteka, ni zapomnila in je urnik s potjo zavrnila kot skrivnost.
 */
const POTI = [
  "/home/uporabnik/Lina-naloge/naredi-tabelo-prihodkov-mxyjk4iy/prihodki.xlsx",
  "/home/uporabnik/Documents/Projekt/2026-09-09/porocila/STANJE-ZDAJ.md",
  "~/Dokumenti/racuni/2026/december/prejeti/dobavitelji",
  "/home/uporabnik/Moji dokumenti/Racuni2026/December12/Dobavitelji/Elektro",
  "/media/uporabnik/disk2/Slike/2026-12-22/Druzina/IMG_20261222_101500.jpg",
  "src/components/lina2/pogovor-potrditve-0264.test.ts",
  "openline/android/app/src/main/kotlin/LinaPogovorPogled2.kt",
  "https://github.com/primer/projekt/releases/tag/v0.2.63-android-samostojna",
  "https://primer.si/novice/kako-narediti-varnostno-kopijo-racunalnika-2026",
  "racun_2026_12_dobavitelj_elektro_sever.pdf",
  "NADALJEVANJE-2026-12-22-porocilo-0264.md",
];

// ponovljivi »nakljucni« bajti: preizkus ne sme pasti enkrat na nekaj tisoc tekov
let stevec = 0;
const bajti = (n: number) => Buffer.concat(Array.from({ length: Math.ceil(n / 32) }, () => createHash("sha256").update(`poti-${stevec++}`).digest())).subarray(0, n);
const med = (od: number, dokler: number) => od + (bajti(4).readUInt32LE() % (dokler - od));
const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", MALE = ABC.toLowerCase(), STEVKE = "0123456789";
const iz = (abeceda: string, n: number) => { const b = bajti(n * 2); return Array.from({ length: n }, (_, i) => abeceda[b.readUInt16LE(i * 2) % abeceda.length]).join(""); };
const BESEDE = ["orange", "marble", "velvet", "anchor", "bridge", "garden", "rocket", "silver", "jungle", "castle"];
const KLJUCI: Record<string, () => string> = {
  base64: () => bajti(med(24, 49)).toString("base64"),
  base64url: () => bajti(med(24, 49)).toString("base64url"),
  hex: () => bajti(med(16, 33)).toString("hex"),
  uuid: () => bajti(16).toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-"),
  base32: () => iz(ABC + "234567", med(32, 57)),
  base36: () => iz(MALE + STEVKE, med(32, 57)),
  aws: () => iz(ABC + MALE + STEVKE + "/+", 40),
  zeton24: () => iz(ABC + MALE + STEVKE, med(28, 32)),
  "obnovitvena koda": () => Array.from({ length: 8 }, () => iz(MALE + STEVKE, 4)).join("-"),
  "serijska stevilka": () => Array.from({ length: 7 }, () => iz(ABC + STEVKE, 5)).join("-"),
  "skupine malih crk": () => Array.from({ length: 6 }, () => iz(MALE, med(5, 9)) + iz(STEVKE, 1)).join("-"),
  "skupine velikih crk": () => Array.from({ length: 5 }, () => iz(ABC, med(5, 7)) + iz(STEVKE, 1)).join("-"),
  "geslo iz besed": () => `${Array.from({ length: 5 }, () => BESEDE[med(0, BESEDE.length)]!).join("-")}-${med(1000, 9999)}`,
  "geslo iz zlepljenih besed": () => `${Array.from({ length: 5 }, () => BESEDE[med(0, BESEDE.length)]!.replace(/^./, (c) => c.toUpperCase())).join("")}${med(1000, 9999)}`,
  "v poti": () => `/home/uporabnik/.config/program/${bajti(24).toString("base64url")}`,
  "v naslovu": () => `https://primer.si/ponastavi/${bajti(24).toString("base64url")}`,
};

describe("filter skrivnosti: poti, imena datotek in naslovi niso kljuci", () => {
  it("navadna pot, ime datoteke in naslov se zapomnijo", () => {
    for (const p of POTI) for (const s of [p, `Datoteko sem shranila v ${p}.`]) assert.equal(jeSkrivnost(s), false, s);
  });

  it("mapa Linine naloge se zapomni ob vsakem casu (oznaka na koncu imena je cas, npr. n0gwhnue); kljuc v njej ostane skrivnost", () => {
    const mapa = () => `~/Lina-naloge/naredi-programcek-gorivo-js-ki-izrac-${(1_798_000_000_000 + med(0, 2_000_000_000) * 100).toString(36)}`;
    const zavrnjene = Array.from({ length: 2000 }, mapa).filter((m) => jeSkrivnost(`Program je v ${m}/gorivo.js.`) || jeSkrivnost(`Odprla sem ${m}`));
    assert.deepEqual(zavrnjene, [], `${zavrnjene.length} od 2000`);
    for (const k of [KLJUCI.hex!(), KLJUCI.base64url!(), "qwrtzxcv1"]) for (const m of [`${mapa()}/${k}`, `${mapa()}${k}`]) assert.equal(jeSkrivnost(m), true, m);
  });

  it("nakljucen kljuc ostane skrivnost, tudi v poti ali naslovu", () => {
    for (const [vrsta, nov] of Object.entries(KLJUCI)) {
      const usli = Array.from({ length: 2000 }, nov).filter((k) => /\d/.test(k) && (k.match(/\d/g)?.length ?? 0) >= 4 && !jeSkrivnost(`Zapomni si ${k} za jutri.`));
      assert.deepEqual(usli, [], `${vrsta}: ${usli.length} od 2000`);
    }
  });

  it("nakljucne crke v skupinah tudi v naslovu skoraj nikoli niso videti kot besede", () => {
    const kljuc = () => `https://primer.si/deli/${Array.from({ length: 5 }, () => iz(MALE, med(7, 11)) + iz(STEVKE, 1)).join("-")}`;
    const usli = Array.from({ length: 2000 }, kljuc).filter((k) => !jeSkrivnost(k));
    assert.ok(usli.length < 40, `${usli.length} od 2000, npr. ${usli[0]}`);
  });

  it("redke oblike, ki jih nakljucni vzorec ne zadene", () => {
    for (const k of ["4e09fa0b-760e-4873-abbd-feafbfaabe72", "lakomarinepotaselivaresonamuka12", "PONUDNIK-hk94-aem3-6km5-mti3-lpco-kapu", "shramba-hk9x4-a3m3q-6km5w-obnovitev"])
      for (const b of [k, `https://primer.si/deli/${k}`]) assert.equal(jeSkrivnost(`Zapomni si ${b}`), true, b);
  });

  it("kljuc ob navadni poti ostane skrivnost; dolg niz ne zadrzi Line", () => {
    assert.equal(jeSkrivnost(`${POTI[0]} ${KLJUCI.hex!()}`), true);
    assert.equal(jeSkrivnost("geslo je /home/uporabnik/Dokumenti/racuni/2026/december"), true, "beseda geslo velja naprej");
    const zacetek = performance.now();
    for (const s of ["a".repeat(200_000) + "1", "Ab".repeat(100_000) + "1", "a-1".repeat(70_000), "A1".repeat(100_000)]) jeSkrivnost(s);
    assert.ok(performance.now() - zacetek < 3000, `${performance.now() - zacetek} ms`);
  });
});
