import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { asistentPogovor } from "./asistent-pogovor.server.ts";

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
