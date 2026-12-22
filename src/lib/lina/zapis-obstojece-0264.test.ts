/** Lastnikov popravek 22. 12. 2026: ko datoteka ze obstaja, model iz napake in opisa orodja izve, kaj naj naredi, in ne ponavlja istega klica. */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { IzidOrodja } from "./orkestrator.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";

test("zapis v obstoječo datoteko: napaka pove tri prave poti, vsaka pot res dela in datoteka se brez prepisi ne spremeni", async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-zapis-")));
  const [dir, dom, prej] = [path.join(koren, "d"), path.join(koren, "h"), process.env.HOME];
  process.env.HOME = dom;
  t.after(async () => {
    process.env.HOME = prej;
    await rm(koren, { recursive: true, force: true });
  });
  const mapa = path.join(dom, "Lina-naloge", "a");
  for (const m of [dir, mapa]) await mkdir(m, { recursive: true });
  const orodja = orodjaLine(dir), klic = { nalogaId: "o-0000000000000000" } as never, pot = path.join(mapa, "seznam.txt");
  const orodje = (ime: string) => orodja.find((o) => o.definicija.ime === ime)!;
  const uspel = (r: IzidOrodja) => "rezultat" in r;
  const pisi = (a: Record<string, unknown>) => orodje("zapisi_datoteko").izvedi({ pot, ...a }, klic);
  assert.ok(uspel(await pisi({ vsebina: "a\n" })));

  const r = await pisi({ vsebina: "b\n" });
  assert.equal(uspel(r), false);
  const napaka = String("napaka" in r ? r.napaka : "");
  assert.match(napaka, /^Datoteka že obstaja\./);
  for (const x of [/prepis uporabi argument prepisi: true/, /na konec uporabi orodje dodaj_na_konec/, /urejanje kode uporabi uredi_kodo/]) assert.match(napaka, x);
  assert.equal(await readFile(pot, "utf8"), "a\n");

  assert.ok(uspel(await orodje("dodaj_na_konec").izvedi({ pot, besedilo: "c" }, klic)));
  assert.ok(uspel(await pisi({ vsebina: "b\n", prepisi: true })));
  assert.equal(await readFile(pot, "utf8"), "b\n");
  assert.ok(orodje("uredi_kodo"));

  const opis = orodje("zapisi_datoteko").definicija.opis;
  for (const x of [/prepisi: true/, /dodaj_na_konec/, /uredi_kodo/, /ne ponavljaj istega klica/, /Lina-naloge/]) assert.match(opis, x);
  assert.ok(opis.length <= 1024, `opis funkcije sme imeti 1024 znakov, ima jih ${opis.length}`);
});
