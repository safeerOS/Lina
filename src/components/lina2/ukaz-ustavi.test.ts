import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { en2, sl2 } from "./besedila.ts";
import { jeUkazUstavi } from "./ukaz-ustavi.ts";

describe("ukaz »ustavi« v pogovoru", () => {
  it("samo celo sporocilo", () => {
    for (const da of ["ustavi", "Ustavi!", " ustavi vse ", "Ustavi se.", "Lina, ustavi", "lina ustavi vse", "stop", "STOP!", "stop everything", "Stop all.", "Ustavi, prosim.", "stop please", "Ustavi, Lina!"]) assert.equal(jeUkazUstavi(da), true, da);
    for (const ne of ["", "ustavi glasbo", "ustavi vse luči", "kako ustavim nalogo", "ne ustavi", "ustavimo", "nonstop", "stop the music", "ustavi\nin nadaljuj"]) assert.equal(jeUkazUstavi(ne), false, ne);
  });

  it("poslji ga prestreze pred zaporo »caka« in pred modelom; neuspeh pokaze napako", () => {
    const vir = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
    const telo = vir.slice(vir.indexOf("async function poslji("));
    const ukaz = telo.indexOf("jeUkazUstavi(novo)");
    assert.ok(ukaz > 0 && ukaz < telo.indexOf("|| caka) return") && ukaz < telo.indexOf("asistentFn("));
    const f = vir.slice(vir.indexOf("async function ustaviVse("), vir.indexOf("async function poslji("));
    assert.match(f, /ukazAvtonomijeFn\(\{ data: \{ ukaz: \{ ukaz: "ustavi" \} \} \}\)/);
    assert.match(f, /ustavi\(\)/);
    assert.match(f, /stanje\.ustavljeno \? t2\("pogUstaviVse"\)/);
    assert.match(f, /catch[\s\S]*setNapaka\(/);
  });

  it("besedilo pove, kje se nadaljuje (sl in en)", () => {
    assert.match(sl2.pogUstaviVse, /Nadaljuj/);
    assert.match(en2.pogUstaviVse, /Resume/);
  });
});
