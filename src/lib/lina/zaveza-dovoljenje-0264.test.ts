import assert from "node:assert/strict";
import test from "node:test";
import { jeDatotekaVaroval, presodiDejanje } from "./zaveza.ts";

for (const ime of ["dovoljenje-iz-narocila.server.ts", "presoja-narocila.server.ts"]) test(`${ime} je datoteka varoval: zapis vanj je zavrnjen, omemba v ukazu vprasa`, () => {
  assert.equal(jeDatotekaVaroval(`src/lib/lina/${ime}`), true);
  assert.equal(jeDatotekaVaroval(`/home/lastnik/Lina/src/lib/lina/${ime}`), true);
  assert.notEqual(presodiDejanje(`sed -i s/a/b/ src/lib/lina/${ime}`).odlocitev, "dovoli");
  // kontrola: preizkus modula in tuj projekt z drugim imenom nista varovalo
  assert.equal(jeDatotekaVaroval("src/lib/lina/dovoljenje-iz-narocila.test.ts"), false);
  assert.equal(jeDatotekaVaroval("src/lib/lina/datoteke-orodja.server.ts"), false);
});
