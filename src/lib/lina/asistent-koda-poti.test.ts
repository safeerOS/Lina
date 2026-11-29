import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { asistentPogovor } from "./asistent-pogovor.server.ts";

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
// naloga 88: os.homedir() na Windows bere USERPROFILE, ne HOME - brez tega je preizkus na pravem Windows bral pravo domaco mapo
process.env.USERPROFILE = n38Dom;

test("Lina samostojno odgovori na vprašanje o poti do izvorne kode brez klica zunanjega modela", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-koda-"));
  const staro = process.env.LINA_DATA;
  process.env.LINA_DATA = dir;
  try {
    const token = await setupOwner("geslo-test-koda-1234", dir);
    
    // 1. Uporabnikovo dobesedno vprašanje
    const r1 = await asistentPogovor(
      "ali lahko lina sama najde pot do kode svojega progrsm ce ne, ji to omogoci",
      token,
      dir,
    );
    assert.equal(r1.ok, true);
    const zadnji = r1.zgodovina.at(-1)?.besedilo ?? "";
    assert.match(zadnji, /lina-racunalnik-0214/i);
    assert.match(zadnji, /lina-android-0214/i);
    assert.match(zadnji, /Da, točno vem, kje se nahaja izvorna koda/i);

    // 2. Krajše vprašanje
    const r2 = await asistentPogovor("kje je tvoja koda?", token, dir);
    assert.equal(r2.ok, true);
    const zadnji2 = r2.zgodovina.at(-1)?.besedilo ?? "";
    assert.match(zadnji2, /lina-racunalnik-0214/i);
    assert.match(zadnji2, /lina-android-0214/i);

    // 3. Zahteva za iskanje kode drugih programov uporabnika
    const r3 = await asistentPogovor(
      "tako kot do svojega programa naj najde pot tudi do kode drugih programov uporabnika tako kot ti",
      token,
      dir,
    );
    assert.equal(r3.ok, true);
    const zadnji3 = r3.zgodovina.at(-1)?.besedilo ?? "";
    assert.match(zadnji3, /Drugi vaši programi in projekti/i);
    assert.match(zadnji3, /lina-racunalnik-0214/i);

    // 4. Zahteva za točno določen program
    const r4 = await asistentPogovor("kje je koda programa safeer-cast?", token, dir);
    assert.equal(r4.ok, true);
    const zadnji4 = r4.zgodovina.at(-1)?.besedilo ?? "";
    assert.match(zadnji4, /safeer-cast/i);
  } finally {
    if (staro === undefined) delete process.env.LINA_DATA;
    else process.env.LINA_DATA = staro;
    await rm(dir, { recursive: true, force: true }).catch(() => null);
  }
});
