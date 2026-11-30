import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { razresiProjektnoMapo } from "./projektne-poti.server.ts";

// naloga 38: preizkus ne bere lastnikovega diska (prej zelen samo na prenosniku s scratch) - lazna domaca mapa z istimi projekti;
// vsaka datoteka preizkusov tece v svojem procesu, zato HOME ne uide v druge preizkuse
import { mkdirSync as n38Mkdir, mkdtempSync as n38Mkdtemp, writeFileSync as n38Write } from "node:fs";
import { tmpdir as n38Tmp } from "node:os";
import { join as n38Join } from "node:path";
const n38Dom = n38Mkdtemp(n38Join(n38Tmp(), "lina-n38-dom-"));
for (const [mapa, oznaka] of [
  [".gemini/antigravity/scratch/lina-racunalnik-0214", "package.json"],
  [".gemini/antigravity/scratch/lina-android-0214", "build.gradle.kts"],
  ["Namizje/safeer-cast", "package.json"],
  ["safeer-delo/Android-tv", "build.gradle.kts"],
]) {
  n38Mkdir(n38Join(n38Dom, mapa), { recursive: true });
  n38Write(n38Join(n38Dom, mapa, oznaka), "{}");
}
process.env.HOME = n38Dom;
// naloga 88: os.homedir() na Windows bere USERPROFILE, ne HOME
process.env.USERPROFILE = n38Dom;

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
    assert.equal(
      vprasanjeOPotiKode("tako kot do svojega programa naj najde pot tudi do kode drugih programov uporabnika tako kot ti"),
      true,
    );
    assert.equal(vprasanjeOPotiKode("kje je koda programa safeer-cast?"), true);
    assert.equal(vprasanjeOPotiKode("kje se nahaja repozitorij agent_server?"), true);
  });

  it("ne zameša vprašanja o kodi z ustvarjanjem delovnih kopij ali drugimi nalogami", async () => {
    const { vprasanjeOPotiKode } = await import("./projektne-poti.server.ts");
    assert.equal(vprasanjeOPotiKode("ustvari delovno kopijo programa za računalnik"), false);
    assert.equal(vprasanjeOPotiKode("kako je danes vreme v Ljubljani?"), false);
    assert.equal(vprasanjeOPotiKode("katera različica si?"), false);
  });
});

describe("izluciImeProjekta in filtrirajProjekte", () => {
  it("pravilno izlušči ime konkretnega programa iz vprašanja", async () => {
    const { izluciImeProjekta } = await import("./projektne-poti.server.ts");
    assert.equal(izluciImeProjekta("kje je koda programa safeer-cast?"), "safeer-cast");
    assert.equal(izluciImeProjekta("kje se nahaja repozitorij agent_server?"), "agent_server");
    assert.equal(izluciImeProjekta("poišči kodo za Android-tv"), "Android-tv");
    assert.equal(
      izluciImeProjekta("tako kot do svojega programa naj najde pot tudi do kode drugih programov uporabnika tako kot ti"),
      null,
    );
  });

  it("pravilno filtrira projekte po neposrednem imenu ali sopomenkah", async () => {
    const { filtrirajProjekte } = await import("./projektne-poti.server.ts");
    const projekti = [
      "/home/lastnik/Namizje/safeer-cast",
      "/home/lastnik/Namizje/linux-mint-safeer-browser",
      "/home/lastnik/safeer-delo/Android-tv",
    ];
    assert.equal(filtrirajProjekte(projekti, "safeer-cast").length, 1);
    assert.equal(filtrirajProjekte(projekti, "brskalnik").length, 1);
    assert.equal(filtrirajProjekte(projekti, "android tv").length, 1);
  });
});

describe("poisciIzvornoKodo in odgovorOIzvorniKodi", () => {
  it("samodejno odkrije računalniški, telefonski in druge programe uporabnika", async () => {
    const { poisciIzvornoKodo, odgovorOIzvorniKodi } = await import("./projektne-poti.server.ts");
    const info = await poisciIzvornoKodo();
    assert.ok(info.racunalnik, "Mora najti pot računalniškega programa");
    assert.ok(info.racunalnik.includes("lina-racunalnik-0214"), `Nepričakovana pot računalnika: ${info.racunalnik}`);
    assert.ok(info.drugiProjekti.length > 0, "Mora najti tudi druge projekte lastnika na računalniku");

    const odgovor = odgovorOIzvorniKodi(info);
    assert.ok(odgovor.includes("Lina 2 / lupina deb"), "Odgovor mora vsebovati računalniški program");
    assert.ok(odgovor.includes("Drugi vaši programi in projekti"), "Odgovor mora vsebovati druge programe lastnika");
  });

  it("vrne točno kodo konkretnega programa ob poizvedbi", async () => {
    const { poisciIzvornoKodo, odgovorOIzvorniKodi } = await import("./projektne-poti.server.ts");
    const info = await poisciIzvornoKodo("safeer-cast");
    const odgovor = odgovorOIzvorniKodi(info, "safeer-cast");
    assert.ok(odgovor.includes("safeer-cast"), "Odgovor mora vsebovati najdeni program");
  });
});


