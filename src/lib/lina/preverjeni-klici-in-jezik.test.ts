import test from "node:test";
import assert from "node:assert/strict";
import { jeAngleskiOdgovor } from "./asistent-pogovor.server.ts";
import { jeKlicPreverjen, steviloNepreverjenih, type StanjePreverjenihKlicev } from "./preverjeni-klici.ts";
import type { CallSession } from "./types.ts";

test("jeAngleskiOdgovor zazna angleške odgovore", () => {
  const en1 = "Sure! I can help you with that. Here are the steps to improve your project and add the new features you requested.";
  assert.equal(jeAngleskiOdgovor(en1), true);

  const en2 = "I have updated the files and configured the database. You can now run the build command to test it.";
  assert.equal(jeAngleskiOdgovor(en2), true);
});

test("jeAngleskiOdgovor ne označi slovenskih odgovorov s tehničnimi izrazi kot angleške", () => {
  const sl1 = "Uredila sem datoteko src/lib/lina/asistent-pogovor.server.ts in zagnala npm run build. Vse deluje brez napak.";
  assert.equal(jeAngleskiOdgovor(sl1), false);

  const sl2 = "Preverila sem repository in dodala nov TypeScript tip v auth.server.ts za boljšo varnost.";
  assert.equal(jeAngleskiOdgovor(sl2), false);

  const sl3 = "Seveda, pripravila sem načrt za posodobitev projekta in povezavo z modelom.";
  assert.equal(jeAngleskiOdgovor(sl3), false);
});

test("jeAngleskiOdgovor ignorira bloke kode, URL-je in posebne oznake", () => {
  const slZKodo = "Tukaj je primer kode:\n```typescript\nconst message = 'Hello world';\nconsole.log(message);\n```\nTo kodo lahko varno uporabite.";
  assert.equal(jeAngleskiOdgovor(slZKodo), false);

  const slZOznako = "Zapisala sem nalogo za agenta [[claude-code: npm run test]]. Sporočila vam bom, ko bo zaključeno.";
  assert.equal(jeAngleskiOdgovor(slZOznako), false);
});

test("preverjeni-klici pravilno preverja posamezne in množične klicne seje", () => {
  const prazenOrder = { customerName: "Marko", phone: "+38640123456", productName: null, materialName: null, requestedProduct: null, requestedMaterial: null, quantity: null, notes: "", confirmed: false, violations: [] };
  const klic1: CallSession = {
    callSid: "sid-1",
    from: "+38640123456",
    startedAt: "2026-11-28T10:00:00.000Z",
    updatedAt: "2026-11-28T10:02:00.000Z",
    status: "zakljucen",
    transcript: [],
    order: prazenOrder,
  };

  const klic2: CallSession = {
    callSid: "sid-2",
    from: "+38641999888",
    startedAt: "2026-11-28T12:00:00.000Z",
    updatedAt: "2026-11-28T12:01:00.000Z",
    status: "zakljucen",
    transcript: [],
    order: { ...prazenOrder, customerName: "Maja", phone: "+38641999888" },
  };

  const klic3: CallSession = {
    callSid: "sid-3",
    from: "+38631555444",
    startedAt: "2026-11-28T14:00:00.000Z",
    updatedAt: "2026-11-28T14:05:00.000Z",
    status: "zakljucen",
    transcript: [],
    order: { ...prazenOrder, customerName: "Luka", phone: "+38631555444" },
  };

  const vsiKlici = [klic1, klic2, klic3];

  // Brez preverjenih klicev
  const praznoStanje: StanjePreverjenihKlicev = { sidi: new Set(), zadnjiOgled: null };
  assert.equal(jeKlicPreverjen(klic1, praznoStanje), false);
  assert.equal(steviloNepreverjenih(vsiKlici, praznoStanje), 3);

  // Klic 1 označen posamično
  const stanjeSamo1: StanjePreverjenihKlicev = { sidi: new Set(["sid-1"]), zadnjiOgled: null };
  assert.equal(jeKlicPreverjen(klic1, stanjeSamo1), true);
  assert.equal(jeKlicPreverjen(klic2, stanjeSamo1), false);
  assert.equal(steviloNepreverjenih(vsiKlici, stanjeSamo1), 2);

  // Množični ogled do 13:00 (pokrije klic1 in klic2, klic3 pa ostane nepreverjen)
  const stanjeOgled: StanjePreverjenihKlicev = { sidi: new Set(), zadnjiOgled: "2026-11-28T13:00:00.000Z" };
  assert.equal(jeKlicPreverjen(klic1, stanjeOgled), true);
  assert.equal(jeKlicPreverjen(klic2, stanjeOgled), true);
  assert.equal(jeKlicPreverjen(klic3, stanjeOgled), false);
  assert.equal(steviloNepreverjenih(vsiKlici, stanjeOgled), 1);
});
