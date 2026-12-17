import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { TECAJI, predpogoji, ucnaPotIzBesedila as u } from "./ucna-pot.ts";

describe("ucna pot iz predpogojev (OSSU, MIT)", () => {
  it("graf je veljaven: predpogoj obstaja in je v nacrtu pred tecajem (brez krogov)", () => {
    const ids = Object.keys(TECAJI);
    for (const [i, id] of ids.entries()) for (const p of TECAJI[id]!.prej) assert.ok(ids.indexOf(p) >= 0 && ids.indexOf(p) < i, `${id} <- ${p}`);
    for (const t of Object.values(TECAJI)) { assert.match(t.url, /^https:\/\//); assert.ok(t.ur[0] <= t.ur[1] && t.tednov > 0); }
  });
  it("algoritmi potrebujejo matematiko in Python, ne pa omrezij; vsak tecaj enkrat", () => {
    const p = predpogoji(["algoritmi2"]);
    assert.deepEqual(p, ["python", "odvod", "integral", "vrste", "matematika", "algoritmi1", "algoritmi2"]);
    const o = u("Lina, sestavi mi učno pot za algoritme, 10 ur na teden")!;
    assert.match(o, /7 tečajev, 386-653 ur, pri 10 urah na teden približno 52 tednov/);
    assert.ok(o.indexOf("Matematika za") < o.indexOf("Algoritmi, 1. del"));
    assert.doesNotMatch(o, /omrežja/);
  });
  it("sklanjane teme, vprasanje pred temo, celo racunalnistvo, anglescina", () => {
    for (const [b, r] of [
      ["Učni načrt za računalniška omrežja", /Računalniška omrežja/], ["kaj moram znati pred operacijskimi sistemi?", /NAND.*2\. del[\s\S]*Operacijski/],
      ["učna pot za SQL", /relacijske baze in SQL/], ["učna pot za umetno inteligenco", /Strojno učenje/], ["učna pot za kibernetsko varnost", /ranljivosti/],
      ["učna pot za računalništvo", new RegExp(`${Object.keys(TECAJI).length} tečajev`)], ["learning path for machine learning at 5 hours a week", /./],
    ] as const) assert.match(u(b) ?? "null", r, b);
    assert.match(u("learning path for machine learning at 5 hours a week", true)!, /2 courses, 183-239 h, about 43 weeks/);
  });
  it("drugo ni prosnja za ucno pot: neznana tema, navadno vprasanje, stavek o nacrtu, vec vrstic", () => {
    for (const b of ["učna pot za kuhanje", "kaj je algoritem", "nauči me algoritme", "Ana ima učni načrt za algoritme", "naredi načrt za vikend", "učna pot za algoritme\nin pošlji", "kaj moram znati pred izpitom", "učna pot za varnost pri delu", "roadmap for network marketing"]) assert.equal(u(b), null, b);
  });
  it("dolgo besedilo ne zadrzi", () => {
    const t = performance.now();
    u(`učna pot za ${"a ".repeat(90)}`); u("učna pot za " + "1 ur ".repeat(37)); u("x".repeat(200_000));
    assert.ok(performance.now() - t < 200);
  });
});

describe("ucna pot v pogovoru", () => {
  it("odgovor pride takoj, brez modela in brez projekta", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pot-"));
    const { setupOwner } = await import("./auth.server.ts");
    const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
    const r = await asistentPogovor("učna pot za algoritme", await setupOwner("geslo-ucna-pot-1", root), root);
    assert.match(r.zgodovina.at(-1)!.besedilo, /^Učna pot: algoritme \(7 tečajev/);
  });
});
