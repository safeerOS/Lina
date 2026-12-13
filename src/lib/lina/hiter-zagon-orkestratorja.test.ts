import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  jeHalucinacijaIzvedbe,
  jeNeposrednoDeloVOrkestratorju,
  pripraviHitriZagon,
  pripraviMapoProjekta,
  slugDelovneMape,
} from "./hiter-zagon-orkestratorja.server.ts";

describe("Hitri zagon orkestratorja in zascita pred halucinacijami", () => {
  it("razlikuje med informativnimi vprasanji in pravimi ukazi za orkestrator", () => {
    assert.equal(jeNeposrednoDeloVOrkestratorju("Kaj pomeni read-only v Slacku?"), false);
    assert.equal(jeNeposrednoDeloVOrkestratorju("What does read-only mean in Slack?"), false);
    assert.equal(jeNeposrednoDeloVOrkestratorju("Kako nastavim Slack?"), false);
    assert.equal(jeNeposrednoDeloVOrkestratorju("Preberi zadnja sporočila v Slacku #splosno"), true);
    assert.equal(jeNeposrednoDeloVOrkestratorju("Preveri git stanje v mapi ~/projekt"), true);
    assert.equal(jeNeposrednoDeloVOrkestratorju("Zaženi teste v projektu Lina"), true);
  });

  it("zazna halucinacije izvedbe klepetalnega modela brez pravega zagona", () => {
    assert.equal(
      jeHalucinacijaIzvedbe("Pravkar preverjam datoteke v mapi in zaganjam teste.", "Preveri datoteke"),
      true,
    );
    assert.equal(
      jeHalucinacijaIzvedbe("Sem zagnala samostojno nalogo v sistemu.", "Popravi napako"),
      true,
    );
    assert.equal(
      jeHalucinacijaIzvedbe("Slack je orodje za ekipno komunikacijo.", "Kaj je Slack?"),
      false,
    );
  });

  it("ustvari varen slug delovne mape in vzporedno pripravi zagon", async () => {
    assert.equal(slugDelovneMape("Ustvari nov kalkulator DDV!"), "ustvari-nov-kalkulator-ddv");
    const tmp = await mkdtemp(path.join(tmpdir(), "lina-hitri-"));
    try {
      const izid = await pripraviHitriZagon(tmp, "Preveri projekt", tmp);
      assert.equal(typeof izid.casMs, "number");
      assert.equal(izid.samodejnoUstvarjena, false);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("B4: obstoječa mapa ali povezava ni sveža (listina se ne preskoči), nova je sveža", async () => {
    const baza = await mkdtemp(path.join(tmpdir(), "lina-b4-"));
    try {
      const cilj = "Ustvari nov program kalkulator";
      const slug = slugDelovneMape(cilj);
      const nova = await pripraviMapoProjekta(baza, cilj);
      assert.deepEqual(nova, { pot: path.join(baza, slug), sveza: true });
      await writeFile(path.join(baza, slug, "stara.txt"), "x");
      const obstojeca = await pripraviMapoProjekta(baza, cilj);
      assert.deepEqual(obstojeca, { pot: path.join(baza, slug), sveza: false });
      const tuja = await mkdtemp(path.join(tmpdir(), "lina-b4-tuja-"));
      const cilj2 = "Ustvari nov program drugi";
      await symlink(tuja, path.join(baza, slugDelovneMape(cilj2)));
      assert.deepEqual(await pripraviMapoProjekta(baza, cilj2), { pot: baza, sveza: false });
      await rm(tuja, { recursive: true, force: true });
    } finally {
      await rm(baza, { recursive: true, force: true });
    }
  });
});
