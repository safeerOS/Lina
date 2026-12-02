import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  jePotrditevIzdaje,
  jeZahtevaCevovodaIzdaje,
  jeZavrnitevIzdaje,
  zaznajVrstoCilja,
} from "./cevovod-izdaje.ts";
import {
  cakajociPredlogIzdaje,
  potrdiInIzvediIzdajo,
  pripraviPredlogIzdaje,
} from "./cevovod-izdaje.server.ts";

describe("enotni 1-klik cevovod izdaje (0.2.23)", () => {
  it("prepozna zahtevo cevovoda, potrditev 'da' in zavrnitev 'ne'", () => {
    assert.equal(jeZahtevaCevovodaIzdaje("Daj v CI na GitHub, naredi CodeRabbit pregled in paket"), true);
    assert.equal(jeZahtevaCevovodaIzdaje("Poženi cevovod izdaje za Android APK"), true);
    assert.equal(jeZahtevaCevovodaIzdaje("Koliko je ura?"), false);

    assert.equal(zaznajVrstoCilja("Cevovod izdaje za Android telefon"), "android");
    assert.equal(zaznajVrstoCilja("Cevovod izdaje za Linux .deb"), "racunalnik");

    assert.equal(jePotrditevIzdaje("da"), true);
    assert.equal(jePotrditevIzdaje("Potrjujem!"), true);
    assert.equal(jeZavrnitevIzdaje("ne"), true);
  });

  it("pripravi eno vprašanje, po potrditvi izvede vse korake in se ustavi ob CodeRabbit Major napaki", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "lina-cevovod-"));
    try {
      const klici: string[] = [];
      const mockOk = async (u: string, arg: string[]) => {
        klici.push(`${u} ${arg.join(" ")}`);
        return { ok: true, stdout: "Review completed\n0 findings", stderr: "", koda: 0 };
      };

      const { vprasanje } = await pripraviPredlogIzdaje(dir, "Cevovod izdaje za Android", {
        mapa: "/tmp/test-android",
        veja: "agy-0216-android",
        zazeni: mockOk,
      });
      assert.match(vprasanje, /Odgovori z \*\*»da«\*\*/);
      assert.ok(await cakajociPredlogIzdaje(dir));

      const izid = await potrdiInIzvediIzdajo(dir, { zazeni: mockOk });
      assert.equal(izid.ok, true);
      assert.equal(await cakajociPredlogIzdaje(dir), null);
      assert.ok(klici.some((k) => k.startsWith("coderabbit review")));
      assert.ok(klici.some((k) => k.startsWith("git push -u origin agy-0216-android")));
      assert.ok(klici.some((k) => k.startsWith("gh workflow run gradnja.yml")));

      // Če CodeRabbit najde Major napako, se potisk NE izvede!
      const kliciBlok: string[] = [];
      await pripraviPredlogIzdaje(dir, "Cevovod izdaje za Linux", { mapa: "/tmp/test-rac", veja: "agy-0216-rac", zazeni: mockOk });
      const blok = await potrdiInIzvediIzdajo(dir, {
        zazeni: async (u, arg) => {
          kliciBlok.push(u);
          return { ok: true, stdout: "Major 2\nMinor 1", stderr: "", koda: 0 };
        },
      });
      assert.equal(blok.ok, false);
      assert.deepEqual(kliciBlok, ["coderabbit"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("tajnica (klici) nikoli ne uvaža cevovoda izdaje", () => {
    const mapa = path.resolve(import.meta.dirname ?? "src/lib/lina");
    const datotekeKlica = readdirSync(mapa).filter((f) => /klic|tajnic/i.test(f) && f.endsWith(".ts") && !f.endsWith(".test.ts"));
    for (const f of datotekeKlica) {
      const vsebina = readFileSync(path.join(mapa, f), "utf8");
      assert.doesNotMatch(vsebina, /cevovod-izdaje/, `Datoteka klica/tajnice ${f} ne sme uvažati cevovod-izdaje`);
    }
  });
});
