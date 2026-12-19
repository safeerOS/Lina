/** Lastnik 19. 12. 2026: »Kako nam lahko https://github.com/hudy9x/kompad pomaga« (MIT, program za zapiske).
 * Vzeto (zamisel, brez kode): stetje besed med pisanjem zapiska in iskanje po zvezkih. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { filtrirajZvezke, steviloBesed } from "./zvezki.ts";

test("stetje besed: prazno, presledki, slovenski znaki, locila", () => {
  assert.deepEqual(steviloBesed(""), { besede: 0, znaki: 0 });
  assert.deepEqual(steviloBesed("   \n "), { besede: 0, znaki: 5 });
  assert.deepEqual(steviloBesed("Čaša  vode\nza Žana."), { besede: 4, znaki: 19 });
  assert.equal(steviloBesed("— , .").besede, 0, "samostojna locila niso besede");
  assert.equal(steviloBesed("e-posta 12:30").besede, 2);
});

test("iskanje zvezkov: brez razlikovanja velikosti in strešic, prazno = vsi", () => {
  const z = [{ id: "a", ime: "Računi" }, { id: "b", ime: "Klici strank" }, { id: "c", ime: "Recepti" }];
  assert.deepEqual(filtrirajZvezke(z, "").map((x) => x.id), ["a", "b", "c"]);
  assert.deepEqual(filtrirajZvezke(z, "  rac ").map((x) => x.id), ["a"]);
  assert.deepEqual(filtrirajZvezke(z, "STRANK").map((x) => x.id), ["b"]);
  assert.deepEqual(filtrirajZvezke(z, "xyz"), []);
});

test("vmesnik: stevec pod zapiskom (aria-describedby), iskanje od 6 zvezkov, oba jezika", async () => {
  const u = await readFile(new URL("../../components/lina2/zvezki.tsx", import.meta.url), "utf8");
  assert.match(u, /<textarea[^>]*aria-describedby="zvezek-stevec"/);
  assert.match(u, /<p id="zvezek-stevec"[^>]*>\{tZ\("stevec"\)\.replace\("\{b\}", String\(st\.besede\)\)\.replace\("\{z\}", String\(st\.znaki\)\)\}<\/p>/);
  assert.match(u, /s\.zvezki\.length > 5 \?/);
  assert.match(u, /filtrirajZvezke\(s\.zvezki, s\.zvezki\.length > 5 \? iskanje : ""\)/, "brez vidnega polja ni filtra");
  assert.match(u, /<p role="status" className="text-sm">\{tZ\("niZadetkov"\)\}/);
  const b = await readFile(new URL("./besedila-zvezki.ts", import.meta.url), "utf8");
  for (const k of ["stevec", "isciZvezke", "niZadetkov"]) assert.equal(b.match(new RegExp(`\\b${k}: `, "g"))?.length, 2, k);
});

test("pregled 867517b9 #9: ko polje iskanja izgine (<= 5 zvezkov), se iskanje izprazni", async () => {
  const u = await readFile(new URL("../../components/lina2/zvezki.tsx", import.meta.url), "utf8");
  assert.match(u, /useEffect\(\(\) => \{\s*if \(st <= 5\) setIskanje\(""\);\s*\}, \[st\]\);/);
});
