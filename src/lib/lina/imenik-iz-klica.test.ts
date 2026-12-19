/** Pregled ecc 19. 12. 2026: »Dodaj v imenik« s kartice klica ne sme prepisati obstojecega stika (upsert po stevilki). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setupOwner } from "./auth.server.ts";
import { imenikShrani } from "./imenik.server.ts";

test("samoNov: obstojeca stevilka se ne prepise; brez samoNov urejanje ostane", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-imenik-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const z = await setupOwner("geslo-test-1234", dir);
  assert.equal((await imenikShrani({ ime: "Mama", telefon: "+38641111222" }, z, dir)).ok, true);
  const r = await imenikShrani({ ime: "Neznanec", telefon: "+38641111222", samoNov: true }, z, dir);
  assert.equal(r.ok, false);
  const s = await imenikShrani({ ime: "Nov", telefon: "+38641999888", samoNov: true }, z, dir);
  assert.ok(s.ok && s.stiki.some((x) => x.ime === "Mama") && s.stiki.some((x) => x.ime === "Nov"));
  const u = await imenikShrani({ ime: "Mami", telefon: "+38641111222" }, z, dir);
  assert.ok(u.ok && u.stiki.some((x) => x.ime === "Mami"), "obicajno urejanje ostane");
});
