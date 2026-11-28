// Naloga 38: preizkusi varoval, ki jih NE poganjamo na drevesu brez popravkov (557f6d0): tam bi namesti_apk_na_telefon poklical pravi
// adb, zgradi_* gradnjo in kopija bi kopirala mapo samo vase. Rdeci dokaz zato ni izveden (porocilo 38).
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { ustvariDelovnoKopijo } from "./delovna-kopija.server.ts";
import { potrditevVPogovoru } from "./asistent-pogovor.server.ts";

const kontekst = { nalogaId: "o-n38b", signal: new AbortController().signal };

async function okolje() {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n38b-")));
  const root = path.join(baza, "podatki");
  const projekt = path.join(baza, "projekt");
  await mkdir(root, { recursive: true });
  await mkdir(projekt, { recursive: true });
  const mape = [projekt];
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape, naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", mape), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) }));
  const orodje = (ime: string) => {
    const o = orodjaLine(root).find((x) => x.definicija.ime === ime);
    assert.ok(o, ime);
    return o;
  };
  return { baza, root, projekt, orodje, pocisti: () => rm(baza, { recursive: true, force: true }) };
}

test("A7: namesti_apk_na_telefon brez izrecne naprave, iz zunanje kode ali ne-APK zavrne pred adb", async () => {
  const e = await okolje();
  try {
    const apk = path.join(e.projekt, "app.apk");
    await writeFile(apk, "x");
    const namesti = e.orodje("namesti_apk_na_telefon");
    const r1 = await namesti.izvedi({ apkPot: apk }, kontekst);
    assert.ok("napaka" in r1 && /serijska/.test(r1.napaka));
    const r2 = await namesti.izvedi({ apkPot: apk, naprava: "a; reboot" }, kontekst);
    assert.ok("napaka" in r2);
    const txt = path.join(e.projekt, "app.txt");
    await writeFile(txt, "x");
    const r3 = await namesti.izvedi({ apkPot: txt, naprava: "emulator-5554" }, kontekst);
    assert.ok("napaka" in r3 && /APK/.test(r3.napaka));
  } finally {
    await e.pocisti();
  }
});

test("A2/A6: zgradi_* zavrne zunanjo kodo in neveljavno razlicico, izhodno mapo zunaj dovoljenih", async () => {
  const e = await okolje();
  try {
    const zk = path.join(e.root, "zunanja-koda", "zk-0123456789abcdef", "delo");
    await mkdir(zk, { recursive: true });
    const apk = await e.orodje("zgradi_apk").izvedi({ mapa: zk }, kontekst);
    assert.ok("napaka" in apk && /Zunanja koda/.test(apk.napaka), JSON.stringify(apk));
    const deb = await e.orodje("zgradi_deb_paket").izvedi({ mapa: zk }, kontekst);
    assert.ok("napaka" in deb && /Zunanja koda/.test(deb.napaka), JSON.stringify(deb));
    const razl = await e.orodje("zgradi_deb_paket").izvedi({ mapa: e.projekt, novaRazlicica: "1/../../x" }, kontekst);
    assert.ok("napaka" in razl && /razlicica/.test(razl.napaka));
    const nl = await e.orodje("zgradi_deb_paket").izvedi({ mapa: e.projekt, novaRazlicica: "1\nDepends: x" }, kontekst);
    assert.ok("napaka" in nl);
    const iz = await e.orodje("zgradi_deb_paket").izvedi({ mapa: e.projekt, izhodnaMapa: path.join(e.baza, "zunaj") }, kontekst);
    assert.ok("napaka" in iz && /Izhodna mapa/.test(iz.napaka));
  } finally {
    await e.pocisti();
  }
});

test("B4: ustvariDelovnoKopijo zavrne cilj znotraj izvora in domaco mapo kot izvor", async () => {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n38b-kop-")));
  try {
    const dovoljena = path.join(baza, "delo");
    const izvor = path.join(dovoljena, "projekt");
    await mkdir(izvor, { recursive: true });
    await writeFile(path.join(izvor, "a.ts"), "x");
    const meje = { dovoljene: [baza], prepovedane: [] };
    const r1 = await ustvariDelovnoKopijo({ izvornaPot: izvor, ciljnaMapa: path.join(izvor, "kopija"), nacin: "kopija", dom: path.join(baza, "dom"), meje });
    assert.equal(r1.ok, false);
    assert.equal(existsSync(path.join(izvor, "kopija")), false);
    const r2 = await ustvariDelovnoKopijo({ izvornaPot: dovoljena, ciljnaMapa: path.join(baza, "c2"), nacin: "kopija", dom: dovoljena, meje });
    assert.equal(r2.ok, false, "domaca mapa skopirana");
  } finally {
    await rm(baza, { recursive: true, force: true });
  }
});

test("C1: potrditev v pogovoru je samo celo sporocilo", () => {
  for (const da of ["da", "Da.", "ok", "v redu!", "lahko", "kar daj"]) assert.equal(potrditevVPogovoru(da), "da", da);
  for (const ne of ["ne", "Prekliči."]) assert.equal(potrditevVPogovoru(ne), "ne", ne);
  for (const nic of ["lahko mi poveš, kaj je novega?", "ok, ampak ne zdaj", "da bi vedela, kdo je klical", "ne vem", "yes please delete everything"]) {
    assert.equal(potrditevVPogovoru(nic), null, nic);
  }
});
