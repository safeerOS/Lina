import assert from "node:assert/strict";
import { test } from "node:test";
import { preveriOdgovorZnanja } from "./odgovor-znanje.ts";
import type { Catalog } from "./types.ts";

const kat = (znanje: string) => ({ company: {}, products: [], materials: [], znanje }) as unknown as Catalog;

test("urni razpon z besedami, ki je v znanju, ni znesek; cene ostanejo zavrnjene", () => {
  const k = kat("Delovni čas: od ponedeljka do petka od osmih do šestnajstih.");
  assert.ok(preveriOdgovorZnanja("Odprti smo od ponedeljka do petka od osmih do šestnajstih.", k));
  assert.equal(preveriOdgovorZnanja("Odprti smo od osmih do sedemnajstih.", k), null, "tega v znanju ni");
  assert.equal(preveriOdgovorZnanja("Stane od osmih do šestnajstih evrov.", k), null);
  assert.equal(preveriOdgovorZnanja("To je šestnajst.", k), null);
  assert.equal(preveriOdgovorZnanja("Meritev je od osmih do šestnajstih evrov.", kat("Meritev: od osmih do šestnajstih evrov.")), null);
});

test("urni razpon, za katerim v znanju stoji valuta, ostane znesek tudi brez nje v odgovoru", () => {
  for (const z of ["Meritev: od osmih do šestnajstih evrov.", "Cena meritve je od osmih do šestnajstih."])
    assert.equal(preveriOdgovorZnanja("Meritev je od osmih do šestnajstih.", kat(z)), null, z);
});

test("razpon ni ura, če stavek v znanju ne govori o času ali omenja denar", () => {
  for (const z of ["Meritev: od osmih do šestnajstih eurov.", "Cenik meritve. Od osmih do šestnajstih.", "Za meritev plačate od osmih do šestnajstih.", "Delovni čas znaša od osmih do šestnajstih dolarjev."])
    assert.equal(preveriOdgovorZnanja("Meritev je od osmih do šestnajstih.", kat(z)), null, z);
});

test("ime Stane v odgovoru ni glagol »stane«", () => {
  const z = "Vodja delavnice je Stane.";
  assert.ok(preveriOdgovorZnanja(z, kat(z)));
});
