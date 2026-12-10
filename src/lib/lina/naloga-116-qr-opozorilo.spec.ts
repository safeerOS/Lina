/**
 * Regresijski preizkus: uspešen samodejni QR mora počistiti opozorilo,
 * ki ga je predhodno nastavil neuspešen poskus.
 * Preizkus varuje zaporedje v učinku komponente, ker se strežniške funkcije
 * in Reactov učinek izvajajo šele v brskalniku.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const vir = readFileSync(new URL("../../components/povezi-telefon.tsx", import.meta.url), "utf8");

describe("naloga 116: uspešen samodejni QR počisti staro opozorilo", () => {
  it("počisti lokalno napako v uspešni veji, preden shrani novi QR", () => {
    const zacetek = vir.indexOf("zacniSeznanitevFn()\n      .then((p) => {");
    expect(zacetek, "učinek samodejnega QR mora obstajati").toBeGreaterThanOrEqual(0);
    const konec = vir.indexOf("      .catch((e: unknown) => {", zacetek);
    expect(konec, "veja catch za samodejni QR mora obstajati").toBeGreaterThan(zacetek);
    const uspeh = vir.slice(zacetek, konec);

    // rutinska obnova QR ne sme izbrisati napake rocne akcije ali seznanitve s kodo
    expect(uspeh).toMatch(/if \(bilaNapakaQr\) setLokalna\(""\);/);
    expect(uspeh).toMatch(/neuspehov\.current\.qr = 0;[\s\S]*setLokalna\(""\);/);
    expect(uspeh).toMatch(/setLokalna\(""\);[\s\S]*mojQr\.current = p\.koda/);
  });
});
