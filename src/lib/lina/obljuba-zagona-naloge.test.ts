/**
 * Lastnik 12. 12. 2026 13:13-13:14 (»to je napaka, da se naloga ni izvedla«): Lina je napisala »Zdaj jo sprozam«, a naloge ni bilo.
 * Varovalka proti zlaganju izvedbe (asistent-pogovor.server.ts) ni prepoznala stavka, za cilj pa bi vzela zadnje lastnikovo sporocilo
 * (pot ali pritozbo) namesto same naloge. Cista logika, brez omrezja.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ciljNalogeIzPogovora, jeHalucinacijaIzvedbe } from "./hiter-zagon-orkestratorja.server.ts";
import { vprasanjeOPotiKode } from "./projektne-poti.server.ts";

const NALOGA = "v mapi linine ideje naredi se osnutek videza racunalniskega programa lina in skico izboljsav";

describe("varovalka prepozna obljubo zagona brez ukaza", () => {
  it("»Zdaj jo sprozam« in »Zagnala sem nalogo« sta obljubi izvedbe", () => {
    assert.equal(jeHalucinacijaIzvedbe("Naloga se ni sprožila. Zdaj jo sprožam: osnutek bo v mapi.", "tokrat ni prišlo do naloge zakaj"), true);
    assert.equal(jeHalucinacijaIzvedbe("Zagnala sem nalogo in ti povem izid.", NALOGA), true);
  });
  it("»Ko program sporoci izid, ti povem« je obljuba teka, ki ga ni", () => {
    assert.equal(jeHalucinacijaIzvedbe("Pot sem zapisala. Ko program sporoči izid, ti povem.", NALOGA), true);
  });
  it("navaden odgovor ni obljuba", () => {
    assert.equal(jeHalucinacijaIzvedbe("Pot projekta je zapisana. Povej, kaj naj naredim.", NALOGA), false);
  });
});

describe("cilj naloge je prava naloga lastnika, ne njegovo zadnje kratko sporocilo", () => {
  it("nova dovolj dolga zahteva je cilj sama", () => {
    assert.equal(ciljNalogeIzPogovora([], NALOGA), NALOGA);
  });
  it("pot ali pritozba po nalogi: cilj je prejsnja naloga, pot se doda", () => {
    const cilj = ciljNalogeIzPogovora([NALOGA, "• Lina-delovna-kopija: /home/lastnik/Lina-delovna-kopija"], "tokrat ni prišlo do naloge zakaj");
    assert.ok(cilj.startsWith(NALOGA));
    assert.match(cilj, /\/home\/lastnik\/Lina-delovna-kopija/);
    assert.doesNotMatch(cilj, /zakaj/);
  });
  it("prava dolga naloga z besedo »zakaj« je cilj sama in ne zavrne se kot pritozba", () => {
    const n = "analiziraj, zakaj se preizkus ni izvedel, in popravi kodo v mapi lina";
    assert.equal(ciljNalogeIzPogovora([NALOGA], n), n);
  });
  it("brez prave naloge v zgodovini je cilj zadnje sporocilo", () => {
    assert.equal(ciljNalogeIzPogovora(["da"], "zaženi jo"), "zaženi jo");
  });
});

describe("ukaz za delo ni vprasanje po poti kode (lastnik 14:12: Lina je izpisala poti namesto da bi naredila nalogo)", () => {
  it("lastnikov ukaz z »mapi«, »programa« in »lina« ni vprasanje po poti", () => {
    assert.equal(vprasanjeOPotiKode("v mapi linine ideje naredi se osnutek videza racunalniksega programa lina in cier kko bi ga ti izboljsala, naredi skico"), false);
    assert.equal(vprasanjeOPotiKode("ustvari mapo z analizo kode programa lina in napiši predloge"), false);
  });
  it("prava vprasanja po poti ostanejo vprasanja", () => {
    assert.equal(vprasanjeOPotiKode("kje je koda programa lina"), true);
    assert.equal(vprasanjeOPotiKode("v kateri mapi je izvorna koda tvojega programa"), true);
    assert.equal(vprasanjeOPotiKode("poišči pot do kode programa lina"), true);
  });
});
