import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { drugiModeli, izvediSodelovanjeModelov, izvediVsakZase, jeZahtevaVsakZase, jeZahtevaZaSodelovanje } from "./sodelovanje-modelov.ts";

describe("sodelovanje več API in lokalnih modelov (Orca vzorec, desktop)", () => {
  it("prepozna zahteve za sodelovanje modelov v slovenščini in angleščini", () => {
    assert.equal(jeZahtevaZaSodelovanje("Preveri z drugim modelom ta načrt migracije"), true);
    assert.equal(jeZahtevaZaSodelovanje("Uporabi sodelovanje modelov za to arhitekturo"), true);
    assert.equal(jeZahtevaZaSodelovanje("Give me a second opinion on this design"), true);
    assert.equal(jeZahtevaZaSodelovanje("Koliko je ura?"), false);
  });

  it("združi osnutek prvega in pregled drugega modela ter varno pade nazaj ob napaki drugega", async () => {
    const uspeh = await izvediSodelovanjeModelov(
      "Primerjaj SQLite in Postgres",
      "SQLite je lokalna baza.",
      "claude",
      "lokalni-ollama",
      async (p) => {
        assert.match(p.text, /SQLite je lokalna baza/);
        return { ok: true, text: "SQLite je odličen za lokalno rabo, Postgres pa za več sočasnih uporabnikov." };
      },
      "sl",
    );
    assert.equal(uspeh.ok, true);
    assert.deepEqual(uspeh.sodelujoci, ["claude", "lokalni-ollama"]);
    assert.match(uspeh.opomba, /claude.*lokalni-ollama/);
    assert.equal(uspeh.besedilo.includes("več sočasnih uporabnikov"), true);

    const padec = await izvediSodelovanjeModelov(
      "Primerjaj SQLite in Postgres",
      "SQLite je lokalna baza.",
      "claude",
      "lokalni-ollama",
      async () => ({ ok: false, text: "" }),
      "sl",
    );
    assert.equal(padec.ok, true);
    assert.equal(padec.besedilo, "SQLite je lokalna baza.");
    assert.deepEqual(padec.sodelujoci, ["claude"]);
    assert.match(padec.opomba, /ni dosegljiv/);
  });
});

describe("vsak zase: dva neodvisna odgovora", () => {
  it("prepozna samo izrecno zahtevo", () => {
    for (const t of [
      "Naj dva modela vsak zase odgovorita, katera baza je boljša", "Daj mi neodvisno mnenje drugega modela", "Naj modela ločeno odgovorita", "Get independent answers from two models",
      "Naj dva modela neodvisno odgovorita.", "Modeli naj neodvisno odgovorijo", "Rad bi neodvisen odgovor drugega modela", "Želim neodvisnega mnenja od dveh modelov", "Naj oba modela vsak posebej odgovorita",
      "Oba modela posebej naj odgovorita", "Two models should each answer separately", "Ne vem, katera je boljša: naj dva modela vsak zase odgovorita",
      "Naj dva modela (npr. Claude in GPT) vsak zase odgovorita", "Želim dva neodvisna odgovora", "Vprašaj še en model neodvisno za mnenje", "Naj Claude in GPT vsak zase odgovorita", "Ne vem, katera je, naj dva modela vsak zase odgovorita",
      "Brez nadaljnjega odlašanja vprašaj dva modela ločeno za mnenje", "Daj mi mnenje dveh modelov, vsakega posebej", "Želim, da oba modela vsak zase odgovorita na vprašanje", "Have two models answer independently", "Ask two models separately for their opinion",
      "Prosim, naj dva modela odgovorita vsak zase", "Give me separate opinions from both models about SQLite", "Rad bi neodvisno mnenje drugega modela o tej pogodbi",
    ]) assert.equal(jeZahtevaVsakZase(t), true, t);
    for (const t of [
      "Vsak zase plača večerjo", "Daj mi drugo mnenje", "Stranki sta ločeno odgovorili na pošto", "Koliko je ura?", "Rabim neodvisno mnenje zdravnika", "I need an independent opinion from a lawyer",
      "Stranki naj ločeno odgovorita na vprašanje", "Ne sprašuj modelov vsak zase za mnenje", "Naj ne odgovorita dva modela vsak zase", "V modelu hiše ima vsak zase svojo sobo, kakšno je tvoje mnenje?",
      "The board asked for independent answers", "Don't ask two models to answer independently", "Dva modela sta na mizi. Vsak zase naj odgovori na pismo.",
      "Never ask two models for separate opinions", "Nočem, da dva modela vsak zase odgovorita", "Ni mi treba dveh modelov, ki vsak zase odgovorita", "Do the two models think independently?",
      "Kako dva modela neodvisno odgovorita na vprašanje?", "V članku piše, da sta dva modela neodvisno odgovorila", "Odgovori stranki: ponujamo dva modela, vsak posebej pakiran", "The two models are sold separately, answer the customer",
      "Daj mi mnenje o dveh modelih telefona, vsakega posebej", "Give me your opinion on both models separately", "Prosim, daj mi mnenje o obeh modelih pralnega stroja, vsakega posebej", "Daj mi neodvisno mnenje dveh modelov kolesa",
      "Prosim, odgovori stranki: ponujamo dva modela, vsak posebej pakiran", "Please note the two models are sold separately, answer the customer", "Prosim, v članku piše, da sta dva modela neodvisno odgovorila",
      "Prosim, povej, kako dva modela neodvisno odgovorita na vprašanje", "Vprašaj stranko za mnenje, ali želi oba modela posebej", "I need separate answers about the two models of this car", "Naj dva modela avta posebej odgovorita zahtevam",
      "Ask the model for separate train and test scores", "Please check the answers from the model separately",
      "Vprašaj dva modela oblačil, vsako posebej, za mnenje",
    ]) assert.equal(jeZahtevaVsakZase(t), false, t);
  });

  it("»brez odlašanja« ni zanikanje; dolg prilepljen vhod ne ustavi strežnika", () => {
    assert.equal(jeZahtevaVsakZase("Brez odlašanja vprašaj dva modela ločeno za mnenje"), true);
    assert.equal(jeZahtevaVsakZase("Odgovori brez dveh modelov, vsak zase naj ne odgovori"), false);
    const zacetek = performance.now();
    for (const v of [`${".".repeat(60_000)}a`, "gpt.".repeat(15_000), "claude-".repeat(9_000), `posebej rabim${" ".repeat(60_000)}x`]) jeZahtevaVsakZase(v);
    assert.ok(performance.now() - zacetek < 1000, `${performance.now() - zacetek} ms`);
  });

  it("drugi model ni tisti, ki je odgovoril, ne nedelujoci; brezplacni je zadnji", () => {
    const k = (provider: string, model: string) => ({ provider, model });
    const v = [k("a", "1"), k("b", "x:free"), k("c", "3"), k("d", "4")];
    assert.deepEqual(drugiModeli(v, k("d", "4"), (x) => x.provider === "a", (x) => x.model.endsWith(":free")), [k("c", "3"), k("b", "x:free")]);
  });

  it("drugi model dobi isti pogovor kot prvi, ne samo zadnjega vprasanja", async () => {
    const vhodi: string[] = [];
    await izvediVsakZase("In zakaj?", "Zato.", "a", "b", async (p) => (vhodi.push(p.text), { ok: true, text: "Ker." }), "sl", "Lastnik: Zakaj je nebo modro?\nLastnik: In zakaj?");
    assert.match(vhodi[0]!, /nebo modro/);
  });

  it("drugi model prvega odgovora ne vidi; lastnik dobi primerjavo in oba odgovora", async () => {
    const pozivi: string[] = [];
    const r = await izvediVsakZase("Koliko je 6 x 7?", "Je 41.", "a/1", "b/2", async (p) => {
      pozivi.push(`${p.system}\n${p.text}`);
      return { ok: true, text: pozivi.length === 1 ? "Je 42." : "Nasprotujeta si." };
    });
    assert.equal(pozivi.length, 2);
    assert.doesNotMatch(pozivi[0]!, /41/);
    assert.match(pozivi[1]!, /41[\s\S]*42/);
    assert.match(r.besedilo, /Nasprotujeta si\.[\s\S]*a\/1[\s\S]*Je 41\.[\s\S]*b\/2[\s\S]*Je 42\./);
    assert.deepEqual(r.sodelujoci, ["a/1", "b/2"]);
  });

  it("napaka drugega modela ne izgubi prvega odgovora, napaka primerjave pa nobenega", async () => {
    const brez = await izvediVsakZase("V?", "Prvi.", "a", "b", async () => { throw new Error("x"); });
    assert.deepEqual([brez.ok, brez.besedilo, brez.sodelujoci], [true, "Prvi.", ["a"]]);
    assert.match(brez.opomba, /ni dosegljiv/);
    let n = 0;
    const brezSklepa = await izvediVsakZase("V?", "Prvi.", "a", "b", async () => (++n === 1 ? { ok: true, text: "Drugi." } : { ok: false, text: "" }));
    assert.match(brezSklepa.besedilo, /Prvi\.[\s\S]*Drugi\./);
    assert.match(brezSklepa.opomba, /ni uspela/);
    assert.equal((await izvediVsakZase("V?", " ", "a", "b", async () => ({ ok: true, text: "x" }))).ok, false);
  });
});
