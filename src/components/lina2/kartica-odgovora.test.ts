import assert from "node:assert/strict";
import { test } from "node:test";
import { vsebinaKartice } from "./kartica-odgovora.ts";

const zgodovina = [
  { vloga: "lastnik" as const, besedilo: "staro vprasanje", cas: "2026-12-19T10:13:16.000Z" },
  { vloga: "lina" as const, besedilo: "Predlagan zapisek: star odgovor", cas: "2026-12-19T10:13:17.000Z" },
];
const ZACETEK = "2026-12-19T19:00:00.000Z";

// lastnik 19. 12. 2026: ob napaki (mikrofon, potekla prijava) je kartica Domova pokazala prejsnjo izmenjavo, kot da je odgovor na novo vprasanje
test("ob napaki brez novega sporocila kartica ne pokaze stare izmenjave kot odgovora", () => {
  assert.deepEqual(vsebinaKartice(zgodovina, "Prijava v Google je potekla.", ZACETEK), { vprasanje: null, odgovor: null });
  assert.deepEqual(vsebinaKartice(zgodovina, "napaka", ""), { vprasanje: null, odgovor: null });
});

test("po »Ustavi« (napaka = ustavljeno) pozni odgovor ostane viden", () => {
  const z = [...zgodovina, { vloga: "lastnik" as const, besedilo: "novo", cas: "2026-12-19T19:00:01.000Z" }, { vloga: "lina" as const, besedilo: "pozni odgovor", cas: "2026-12-19T19:00:09.000Z" }];
  assert.deepEqual(vsebinaKartice(z, "Ustavljeno.", ZACETEK), { vprasanje: "novo", odgovor: "pozni odgovor" });
});

test("brez napake: zadnje vprasanje in zadnji Linin odgovor", () => {
  assert.deepEqual(vsebinaKartice(zgodovina, "", ZACETEK), { vprasanje: "staro vprasanje", odgovor: "Predlagan zapisek: star odgovor" });
  assert.deepEqual(vsebinaKartice([zgodovina[0]!], ""), { vprasanje: "staro vprasanje", odgovor: null });
  assert.deepEqual(vsebinaKartice([], ""), { vprasanje: null, odgovor: null });
});
