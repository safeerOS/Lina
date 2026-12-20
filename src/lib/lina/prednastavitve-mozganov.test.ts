/**
 * Prednastavitve mozganov (lastnikova zamisel iz Agent Zero, MIT, samo zamisel): uravnotezeno (privzeto = dosedanji vrstniRed),
 * hitro, varcno, lokalno, najmocnejse. Brez omrezja: fetch vrze.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { ALIAS_LOKALNIH, jePrednastavitev, PREDNASTAVITVE, STOPNJE, vrstniRed, vrstniRedPrednastavitve, type Kandidat } from "./izbira-mozganov.ts";
import { nacrtMozganov, nastaviIzbiroMozganov, stanjeIzbire } from "./izbira-mozganov.server.ts";
import { izberiModelPogovora, saveBrain } from "./keys.server.ts";
import { besedila } from "./besedila.ts";

const k = (provider: Kandidat["provider"], model: string): Kandidat => ({ provider, model });
const OPUS = k("claude", "claude-opus-5-5"); // moc 4, cena 4
const SONNET = k("claude", "claude-sonnet-5"); // 3, 3
const G4FLASH = k("gemini", "gemini-4-flash"); // 3, 2
const HAIKU = k("claude", "claude-haiku-5"); // 1, 1
const FLASH = k("gemini", "gemini-3.8-flash"); // 2, 1
const NEZNAN = k("grok", "x-model"); // 2, 2
const LOKALNI = k("custom", ALIAS_LOKALNIH);
const VSI = [OPUS, SONNET, G4FLASH, HAIKU, FLASH, NEZNAN, LOKALNI];
const imena = (r: readonly Kandidat[]) => r.map((x) => x.model);

describe("prednastavitve mozganov: cista logika", () => {
  it("seznam in dovoljene vrednosti (brez kljucev prototipa, brez ne-nizov)", () => {
    assert.deepEqual([...PREDNASTAVITVE], ["uravnotezeno", "hitro", "varcno", "lokalno", "najmocnejse"]);
    for (const p of PREDNASTAVITVE) assert.equal(jePrednastavitev(p), true);
    for (const v of ["constructor", "toString", "__proto__", "", "HITRO", 5, null, undefined, {}]) assert.equal(jePrednastavitev(v), false, String(v));
  });
  it("uravnotezeno = natanko dosedanji vrstniRed (vse stopnje, z in brez lastnikove izbire)", () => {
    for (const s of STOPNJE) {
      for (const nabor of [VSI, [HAIKU, OPUS], [NEZNAN, G4FLASH, FLASH], []]) {
        for (const prvi of [undefined, "claude|claude-haiku-5", "grok|x-model"]) {
          assert.deepEqual(vrstniRedPrednastavitve("uravnotezeno", s, nabor, prvi), vrstniRed(s, nabor, prvi), `${s} ${prvi}`);
        }
      }
    }
  });
  it("varcno: pri zahtevnem najcenejsi z mocjo vsaj 3 prvi (ne opus, ne haiku); sibkejsi od meje na koncu", () => {
    const r = imena(vrstniRedPrednastavitve("varcno", "zahtevno", [OPUS, SONNET, G4FLASH, HAIKU]));
    assert.equal(r[0], "gemini-4-flash");
    assert.equal(r.at(-1), "claude-haiku-5");
    assert.equal(imena(vrstniRed("zahtevno", [OPUS, SONNET, G4FLASH, HAIKU]))[0], "claude-opus-5-5", "predpogoj: privzeto je drugace");
  });
  it("najmocnejse: najmocnejsi prvi tudi pri preprosti nalogi", () => {
    assert.equal(imena(vrstniRedPrednastavitve("najmocnejse", "preprosto", [HAIKU, FLASH, OPUS, SONNET]))[0], "claude-opus-5-5");
    assert.equal(imena(vrstniRed("preprosto", [HAIKU, FLASH, OPUS, SONNET]))[0], "claude-haiku-5", "predpogoj: privzeto je drugace");
  });
  it("hitro: med dovolj mocnimi raje model brez dolgega roka (moc < 3), tudi ce varcno izbere drugega", () => {
    assert.equal(imena(vrstniRedPrednastavitve("hitro", "srednje", [G4FLASH, NEZNAN, HAIKU]))[0], "x-model");
    assert.equal(imena(vrstniRedPrednastavitve("varcno", "srednje", [G4FLASH, NEZNAN, HAIKU]))[0], "gemini-4-flash");
    // pod mejo stopnje nikoli prvi, tudi ce je hiter
    assert.notEqual(imena(vrstniRedPrednastavitve("hitro", "srednje", [HAIKU, NEZNAN]))[0], "claude-haiku-5");
  });
  it("lokalno: nikoli oblacni kandidat; brez lokalnega prazen seznam; lastnikova oblacna izbira ne pride noter", () => {
    for (const s of STOPNJE) {
      const r = vrstniRedPrednastavitve("lokalno", s, VSI, "claude|claude-opus-5-5");
      assert.deepEqual(r.map((x) => x.provider), ["custom"]);
      assert.deepEqual(vrstniRedPrednastavitve("lokalno", s, [OPUS, FLASH, HAIKU]), []);
    }
  });
  it("lastnikova izbira za stopnjo ostane prva tudi pri prednastavitvi", () => {
    assert.equal(imena(vrstniRedPrednastavitve("najmocnejse", "zahtevno", VSI, "claude|claude-haiku-5"))[0], "claude-haiku-5");
    assert.equal(imena(vrstniRedPrednastavitve("varcno", "zahtevno", VSI, "claude|claude-opus-5-5"))[0], "claude-opus-5-5");
  });
});

// --- streznik: shranjevanje, dovoljene vrednosti, uporaba v nacrtu --------------------------------------------------------

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-prednastavitve-"));
const praviFetch = globalThis.fetch;
let staroOkolje: string | undefined;
before(() => {
  staroOkolje = process.env.LINA_DATA;
  globalThis.fetch = (async () => {
    throw new Error("omrezje v preizkusu ni dovoljeno");
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = praviFetch;
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
  rmSync(KOREN, { recursive: true, force: true });
});

async function pripravi(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: "AIzaIzmisljenKljucGemini0001" }, token, dir);
  await saveBrain({ provider: "claude", model: "claude-opus-5-5", key: "sk-ant-izmisljen-kljuc-claude-0001" }, token, dir);
  await saveBrain({ provider: "grok", model: "grok-4.7", key: "xai-izmisljen-kljuc-grok-0001" }, token, dir);
  return { dir, token };
}

describe("prednastavitve mozganov: streznik", () => {
  it("zavrne neznano prednastavitev (tudi kljuc prototipa in ne-niz) in nic ne zapise", async () => {
    const { dir, token } = await pripravi();
    await nastaviIzbiroMozganov({ prednastavitev: "varcno" }, token, dir);
    const pot = path.join(dir, "izbira-mozganov.json");
    const prej = readFileSync(pot, "utf8");
    for (const v of ["neznano", "constructor", "__proto__", 5, null, { a: 1 }]) {
      await assert.rejects(() => nastaviIzbiroMozganov({ prednastavitev: v, samodejno: false }, token, dir), /prednastavitev/i, String(v));
    }
    assert.equal(readFileSync(pot, "utf8"), prej, "ob zavrnitvi se datoteka ne spremeni");
  });
  it("shranjena prednastavitev prezivi druge spremembe in branje; privzeto uravnotezeno", async () => {
    const { dir, token } = await pripravi();
    assert.equal((await stanjeIzbire(token, dir)).prednastavitev, "uravnotezeno");
    await nastaviIzbiroMozganov({ prednastavitev: "najmocnejse" }, token, dir);
    await nastaviIzbiroMozganov({ samodejno: false }, token, dir);
    await nastaviIzbiroMozganov({ samodejno: true }, token, dir);
    const s = await stanjeIzbire(token, dir);
    assert.equal(s.prednastavitev, "najmocnejse");
    assert.equal(s.red.preprosto[0], "claude|claude-opus-5-5", "prikazani privzeti red uposteva prednastavitev");
  });
  it("nacrt: najmocnejse da preprosti nalogi najmocnejsi model", async () => {
    const { dir, token } = await pripravi();
    assert.notEqual((await nacrtMozganov(dir, { besedilo: "Živjo!" }))?.red[0]?.model, "claude-opus-5-5", "predpogoj");
    await nastaviIzbiroMozganov({ prednastavitev: "najmocnejse" }, token, dir);
    assert.equal((await nacrtMozganov(dir, { besedilo: "Živjo!" }))?.red[0]?.model, "claude-opus-5-5");
  });
  it("nacrt: lokalno brez lokalnega modela pade na uravnotezeno z jasnim razlogom (ne prazen nezasebni nacrt)", async () => {
    const { dir, token } = await pripravi();
    await nastaviIzbiroMozganov({ prednastavitev: "lokalno" }, token, dir);
    const n = await nacrtMozganov(dir, { besedilo: "Živjo!" });
    assert.ok(n && n.red.length > 0);
    assert.equal(n.zasebno, undefined);
    assert.match(n.razlog, /ni lokalnega modela/);
  });
  it("lokalno brez lokalnega modela ni tiho: zastavica v nacrtu in stanju, opomba pod odgovorom enkrat (sl in en)", async () => {
    const { dir, token } = await pripravi();
    assert.equal((await nacrtMozganov(dir, { besedilo: "Živjo!" }))?.lokalnoBrezModela, undefined, "uravnotezeno: brez zastavice");
    assert.equal((await stanjeIzbire(token, dir)).lokalnoBrezModela, false);
    await nastaviIzbiroMozganov({ prednastavitev: "lokalno" }, token, dir);
    const n = await nacrtMozganov(dir, { besedilo: "Živjo!" });
    assert.equal(n?.lokalnoBrezModela, true);
    assert.equal((await stanjeIzbire(token, dir)).lokalnoBrezModela, true);
    const { opombaLokalnoBrezModela, opombaLokalnoPovedana } = await import("./izbira-mozganov.server.ts");
    assert.equal(opombaLokalnoBrezModela(n, false), besedila.sl.mozLokalnoBrezModela);
    // pregled 20. 12.: opomba velja za povedano sele, ko je res pripeta pod odgovor (odgovor brez opombe je ne porabi)
    assert.equal(opombaLokalnoBrezModela(n, false), besedila.sl.mozLokalnoBrezModela, "nepripeta opomba ni porabljena");
    opombaLokalnoPovedana();
    assert.equal(opombaLokalnoBrezModela(n, false), null, "v istem obdobju samo enkrat");
    assert.equal(opombaLokalnoBrezModela(null, false), null);
    assert.equal(opombaLokalnoBrezModela(n, true), besedila.en.mozLokalnoBrezModela, "po nacrtu brez zastavice se obdobje zacne znova");
    const vir = readFileSync(new URL("./asistent-pogovor.server.ts", import.meta.url), "utf8");
    assert.match(vir, /if \(opombaLokalno && sPovratkom\.includes\(opombaLokalno\)\) opombaLokalnoPovedana\(\);/);
    assert.match(vir, /if \(opombaLokalno && sPovratkomPriponke\.includes\(opombaLokalno\)\) opombaLokalnoPovedana\(\);/);
    assert.match(besedila.sl.mozLokalnoBrezModela, /lokalnega modela ni/i);
    assert.match(besedila.en.mozLokalnoBrezModela, /no local model/i);
    // pogovor opombo pripne pod odgovor (povratek), ne samo v nastavitvah; brez zastavice v nacrtu velja dejstvo iz Nastavitev
    assert.match(vir, /opombaLokalnoBrezModela\(nacrt\?\.lokalnoBrezModela \? nacrt : await lokalnoBrezModelaZdaj\(root\)\.catch\(\(\) => null\), jezik === "en"\)/);
    assert.match(vir, /opombaLokalnoBrezModela\(plan\?\.lokalnoBrezModela \? plan : await lokalnoBrezModelaZdaj\(root\)\.catch\(\(\) => null\), jezik === "en"\)/);
  });
  // pregled delte 0259 (najdba 11): nacrt je null (en sam kljuc ob izbranem modelu, rocna izbira, samodejna izbira izklopljena),
  // Nastavitve pa kazejo lokalnoBrezModela: opomba je vezana na isto dejstvo, ne na obstoj nacrta
  it("lokalno brez lokalnega modela ni tiho tudi BREZ nacrta: en sam oblacni kljuc, rocna izbira modela, samodejna izbira izklopljena", async () => {
    const { lokalnoBrezModelaZdaj, opombaLokalnoBrezModela } = await import("./izbira-mozganov.server.ts");
    const preveri = async (dir: string, token: string, ime: string) => {
      assert.equal(await lokalnoBrezModelaZdaj(dir), null, `${ime}: uravnotezeno = brez opombe`);
      await nastaviIzbiroMozganov({ prednastavitev: "lokalno" }, token, dir);
      assert.equal(await nacrtMozganov(dir, { besedilo: "Živjo!" }), null, `${ime}: predpogoj - nacrta ni`);
      assert.equal((await stanjeIzbire(token, dir)).lokalnoBrezModela, true, `${ime}: Nastavitve`);
      const dejstvo = await lokalnoBrezModelaZdaj(dir);
      assert.deepEqual(dejstvo, { lokalnoBrezModela: true }, ime);
      opombaLokalnoBrezModela(null, false); // novo obdobje
      assert.equal(opombaLokalnoBrezModela(dejstvo, false), besedila.sl.mozLokalnoBrezModela, ime);
      assert.equal(opombaLokalnoBrezModela(dejstvo, true), besedila.en.mozLokalnoBrezModela, ime);
    };
    // en sam oblacni kljuc ob izbranem modelu za pogovor (izbira-mozganov.server.ts, veja A8)
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    process.env.LINA_DATA = dir;
    const token = await setupOwner("geslo-test-1234", dir);
    await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: "AIzaIzmisljenKljucGemini0001" }, token, dir);
    await preveri(dir, token, "en kljuc");
    // samodejna izbira izklopljena (vec kljucev)
    const b = await pripravi();
    await nastaviIzbiroMozganov({ samodejno: false }, b.token, b.dir);
    await preveri(b.dir, b.token, "samodejno izklopljeno");
    // lastnik drzi rocno izbiro modela za pogovor (vec kljucev, samodejna izbira vklopljena)
    const c = await pripravi();
    await izberiModelPogovora({ provider: "claude", model: "claude-opus-5-5" }, c.token, c.dir);
    assert.equal((await stanjeIzbire(c.token, c.dir)).rocni, true, "predpogoj: rocna izbira");
    await preveri(c.dir, c.token, "rocna izbira");
  });
  it("zasebno pravilo ima prednost: najmocnejse ne odpre poti v oblak (prazen red, zasebno)", async () => {
    const { dir, token } = await pripravi();
    await nastaviIzbiroMozganov({ prednastavitev: "najmocnejse", zasebnoLokalno: true }, token, dir);
    const n = await nacrtMozganov(dir, { besedilo: "Kaj je v racunu?" }, { zasebno: true });
    assert.ok(n);
    assert.deepEqual(n.red, []);
    assert.equal(n.zasebno, true);
  });
});
