/**
 * Lastnik 17. 12. 2026: »paziti treba da ni mrtvih povezav«. Vsak vnos levega menija ima prikaz: lastno ploščo v okvir.tsx
 * (LASTNI + aktivnaStran === "<id>") ali zavihek v LinaDesk (lina-desk.tsx, TABS). Preizkus bere izvorno besedilo, ker .tsx
 * v node:test ne teče.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { zavihki } from "../../lib/lina/osebni-nacin.ts";
import { menijStrani } from "./okvir-meni.ts";

const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");
const desk = readFileSync(new URL("../lina-desk.tsx", import.meta.url), "utf8");
const lastni = JSON.parse(/const LASTNI: ReadonlyArray<Stran> = (\[[^\]]*\]);/.exec(okvir)?.[1] ?? "[]") as string[];
const tabs = [...(/const TABS: Array<\{ id: Tab; label: Beseda \}> = \[([\s\S]*?)\];/.exec(desk)?.[1] ?? "").matchAll(/id: "([a-z]+)"/g)].map((m) => m[1]!);
// plošča = pogoj, ki izriše komponento ali blok (ne komentar ali atribut): aktivnaStran === "id" [|| ...] ? <Komponenta | (
const brezKomentarjev = okvir.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
const plosca = (id: string) => new RegExp(`aktivnaStran === "${id}"(?:\\s*\\|\\|\\s*aktivnaStran === "[a-z]+")*\\s*\\?\\s*(?:<[A-Z]|\\()`).test(brezKomentarjev);

test("vsak vnos menija vodi na obstoječ prikaz (brez mrtvih povezav)", () => {
  assert.ok(lastni.length > 5 && tabs.length > 5, "seznama LASTNI (okvir.tsx) in TABS (lina-desk.tsx) sta prebrana");
  for (const nacin of ["podjetje", "osebna", undefined]) {
    for (const v of menijStrani(nacin, "sl")) {
      // LinaDesk pokaže zavihek samo, če je v zavihki(nacin) ali je telefon (lina-desk.tsx vidniZavihki)
      const vDesk = tabs.includes(v.id) && (v.id === "telefon" || zavihki(nacin).some((z) => z.id === v.id));
      const ok = lastni.includes(v.id) ? plosca(v.id) : vDesk;
      assert.ok(ok, `vnos »${v.oznaka}« (${v.id}) nima prikaza`);
    }
  }
});

test("vsaka stran v LASTNI ima ploščo (sicer prazen zaslon)", () => {
  for (const id of lastni) assert.ok(plosca(id), `${id} je v LASTNI, a nima plošče`);
});
