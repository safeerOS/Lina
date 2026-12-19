/**
 * Projektni spomin (spec Hybrid AI, razdelek 8, lastnik 19. 12. 2026 »Vse uporabi»): popravek, izbris, izvoz zapisa in trenutna veja Git v kazalu.
 * Sinteticni podatki, brez omrezja.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { isciOpazanja, izbrisiOpazanje, izvoziOpazanja, kazaloZaProjekt, podrobnostiOpazanja, popraviOpazanje, zapisiOpazanjeNaloge } from "./spomin-nalog.server.ts";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true }))); });
async function mapa(): Promise<string> { const d = await mkdtemp(path.join(tmpdir(), "lina-spomin-projekta-")); temps.push(d); return d; }

const POROCILO = "## Kaj je narejeno\n- Zaganjalnik TV\n## Odločitve\n- Izbran je Compose za mrezo kartic.\n## Odprto\n- Modra crta na dnu kartic.";
const V = { vklopljen: true };

async function zapis(dir: string, projekt: string, id = "aaaaaaaaaaaaaaa1"): Promise<number> {
  const r = await zapisiOpazanjeNaloge(dir, { nalogaId: id, projekt, naloga: "Safeer TV zaganjalnik", porocilo: POROCILO }, V);
  assert.ok(r.zapisano);
  return r.id;
}

describe("projektni spomin: popravek, izbris, izvoz", () => {
  it("popravek odlocitve: iskanje najde novo besedo, stare ne vec (FTS ostane uskladen)", async () => {
    const dir = await mapa(); const projekt = await mapa();
    const id = await zapis(dir, projekt);
    // drugi zapis: iskanje brez zadetka FTS vrne zadnje zapise projekta (oba), zato se star indeks pokaze kot napacen en sam zadetek
    const r2 = await zapisiOpazanjeNaloge(dir, { nalogaId: "aaaaaaaaaaaaaaa9", projekt, naloga: "Druga naloga", porocilo: "## Kaj je narejeno\n- Kotlin osnova" }, V);
    assert.ok(r2.zapisano);
    assert.deepEqual((await isciOpazanja(dir, projekt, "Compose", V)).map((z) => z.id), [id]);
    assert.equal(await popraviOpazanje(dir, id, { odlocitve: "Izbran je Leanback namesto mreze." }, V), true);
    assert.deepEqual((await isciOpazanja(dir, projekt, "Leanback", V)).map((z) => z.id), [id]);
    assert.notDeepEqual((await isciOpazanja(dir, projekt, "Compose", V)).map((z) => z.id), [id]);
  });

  it("popravek izloci skrivnost (tudi popravek je nezaupan vnos)", async () => {
    const dir = await mapa(); const projekt = await mapa();
    const id = await zapis(dir, projekt);
    await popraviOpazanje(dir, id, { odprto: "preveri prikaz\ngeslo je mojamacka123" }, V);
    assert.equal((await podrobnostiOpazanja(dir, id, V))?.odprto, "preveri prikaz");
  });

  it("izbris odstrani zapis in ga iskanje ne najde; neobstojec id vrne false", async () => {
    const dir = await mapa(); const projekt = await mapa();
    const id = await zapis(dir, projekt);
    assert.equal(await izbrisiOpazanje(dir, id, V), true);
    assert.equal(await podrobnostiOpazanja(dir, id, V), null);
    assert.equal((await isciOpazanja(dir, projekt, "Compose", V)).length, 0);
    assert.equal(await izbrisiOpazanje(dir, id, V), false);
  });

  it("izvoz vrne vse zapise projekta (in samo tega projekta)", async () => {
    const dir = await mapa(); const a = await mapa(); const b = await mapa();
    await zapis(dir, a, "aaaaaaaaaaaaaaa1"); await zapis(dir, a, "aaaaaaaaaaaaaaa2"); await zapis(dir, b, "bbbbbbbbbbbbbbb1");
    const izvoz = await izvoziOpazanja(dir, a, V);
    assert.equal(izvoz.length, 2);
    assert.ok(izvoz.every((z) => z.projekt === path.resolve(a)));
  });
});

describe("projektni spomin: trenutna veja Git v kazalu", () => {
  it("projekt v gitu: kazalo zacne z »veja: <ime>«; projekt brez gita: brez te vrstice", async () => {
    const dir = await mapa(); const projekt = await mapa(); const brez = await mapa();
    execFileSync("git", ["init", "-q", "-b", "tv-zaganjalnik", projekt]);
    await zapis(dir, projekt, "aaaaaaaaaaaaaaa1"); await zapis(dir, brez, "ccccccccccccccc1");
    assert.match(await kazaloZaProjekt(dir, projekt, V), /^veja: tv-zaganjalnik\n/);
    assert.doesNotMatch(await kazaloZaProjekt(dir, brez, V), /veja:/);
  });
});
