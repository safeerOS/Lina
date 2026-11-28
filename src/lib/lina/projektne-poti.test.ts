import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { razresiProjektnoMapo } from "./projektne-poti.server.ts";

describe("razresiProjektnoMapo", () => {
  it("samodejno razreši računalniški projekt ob omembi računalnika ali deb", async () => {
    const pot = await razresiProjektnoMapo("lina-racunalnik", "uredi okvir.tsx v računalniku");
    assert.ok(pot && pot.includes("lina-racunalnik-0214"), `Pričakovana pot z lina-racunalnik, dobljeno: ${pot}`);
  });

  it("samodejno razreši mobilni projekt ob omembi telefona ali apk", async () => {
    const pot = await razresiProjektnoMapo("telefon", "zgradi apk za telefon");
    assert.ok(pot && pot.includes("lina-android-0214"), `Pričakovana pot z lina-android, dobljeno: ${pot}`);
  });

  it("samodejno razreši privzeti projekt pri generičnem namigu Lina-Project", async () => {
    const pot = await razresiProjektnoMapo("Lina-Project", "dodaj nov gumb v vmesnik");
    assert.ok(pot && pot.includes("lina-racunalnik-0214"), `Pričakovana privzeta pot, dobljeno: ${pot}`);
  });
});

describe("vprasanjeOPotiKode", () => {
  it("prepozna različne oblike vprašanj o poti do kode", async () => {
    const { vprasanjeOPotiKode } = await import("./projektne-poti.server.ts");
    assert.equal(
      vprasanjeOPotiKode("ali lahko lina sama najde pot do kode svojega progrsm ce ne, ji to omogoci"),
      true,
    );
    assert.equal(vprasanjeOPotiKode("kje je tvoja koda?"), true);
    assert.equal(vprasanjeOPotiKode("kje je izvorna koda?"), true);
    assert.equal(vprasanjeOPotiKode("kje se nahaja tvoja koda?"), true);
    assert.equal(vprasanjeOPotiKode("ali veš kje je koda tvojega programa?"), true);
    assert.equal(vprasanjeOPotiKode("pokaži mi pot do kode računalnika in telefona"), true);
  });

  it("ne zameša vprašanja o kodi z ustvarjanjem delovnih kopij ali drugimi nalogami", async () => {
    const { vprasanjeOPotiKode } = await import("./projektne-poti.server.ts");
    assert.equal(vprasanjeOPotiKode("ustvari delovno kopijo programa za računalnik"), false);
    assert.equal(vprasanjeOPotiKode("kako je danes vreme v Ljubljani?"), false);
    assert.equal(vprasanjeOPotiKode("katera različica si?"), false);
  });
});

describe("poisciIzvornoKodo in odgovorOIzvorniKodi", () => {
  it("samodejno odkrije računalniški in telefonski projekt ter sestavi odgovor", async () => {
    const { poisciIzvornoKodo, odgovorOIzvorniKodi } = await import("./projektne-poti.server.ts");
    const info = await poisciIzvornoKodo();
    assert.ok(info.racunalnik, "Mora najti pot računalniškega programa");
    assert.ok(info.racunalnik.includes("lina-racunalnik-0214"), `Nepričakovana pot računalnika: ${info.racunalnik}`);

    const odgovor = odgovorOIzvorniKodi(info);
    assert.ok(odgovor.includes("Lina 2 / lupina deb"), "Odgovor mora vsebovati računalniški program");
    assert.ok(odgovor.includes(info.racunalnik), "Odgovor mora vsebovati natančno absolutno pot");
  });
});

