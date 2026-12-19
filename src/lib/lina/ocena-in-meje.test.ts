/**
 * Lastnik 6. 12. 2026: meje korakov/časa/porabe se potrdijo na začetku skupaj z načrtom (listino); ob doseženi oceni naloga projekta teče
 * naprej, lastnik je obveščen; vpraša se samo za denar ali premalo prostora na disku. Naloga brez projekta obdrži strop krogov.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { NAJMANJ_PROSTO_MB, NAJVEC_KROGOV, NAJVEC_KROGOV_BREZ_STROPA, jeProsnjaZaDovoljenje, proracunKroga, PRIVZETI_PRORACUN, type OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator } from "./orkestrator.server.ts";
import { obvestiOMeji, odpriProjekt, potrdiListino, seznamProjektov, zazeniProjekt } from "./projekt.server.ts";
import { orkestrator } from "./orkestrator.server.ts";

const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000 } as const;
const beri: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "beri", opis: "beri", parametri: { type: "object", properties: { q: { type: "string" } } } }, izvedi: async () => ({ ok: true, rezultat: "x" }) };
const raba = { vhod: 1, izhod: 1, predpomnjeni: 0 };
/** model, ki `klicev`-krat pokliče orodje in nato konča */
const model = (klicev: number) => {
  let i = 0;
  return async () => (i++ < klicev
    ? { ok: true as const, besedilo: "", klici: [{ id: "x", ime: "beri", argumenti: { q: `k${i}` } }], usage: raba, razlogKonca: "orodje" as const }
    : { ok: true as const, besedilo: "Končano.", klici: [], usage: raba, razlogKonca: "konec" as const });
};
const zMapo = async (fn: (root: string) => Promise<void>) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "lina-ocena-"));
  try { await fn(root); } finally { await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
};
const PID = "p-0123456789abcdef";

describe("ocena in meje: naloga projekta teče naprej", () => {
  it("pet krogov čez oceno: naloga se konča sama, zapis je veljaven, lastnik je obveščen ob vsakem izteku", async () => {
    await zMapo(async (root) => {
      const obvestila: Array<{ koraki: number; seMinut: number }> = [];
      const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(11), obMejiProjekta: (pid, d) => { assert.equal(pid, PID); obvestila.push(d); } });
      const n = await o.nova({ cilj: "Dolga naloga.", projekt: PID, brezStropa: true, proracun: { najvecKorakov: 2 } });
      const s = await o.teci(n.id);
      assert.deepEqual([s.faza, s.krogi], ["koncano", 5]);
      assert.equal(obvestila.length, 5);
      assert.deepEqual(obvestila.map((x) => x.koraki), [2, 4, 6, 8, 10]);
      assert.equal(obvestila[0]!.seMinut, Math.round(PRIVZETI_PRORACUN.rokMs / 60_000));
      const prebrano = await o.preberi(n.id);
      assert.deepEqual([prebrano?.faza, prebrano?.krogi, prebrano?.nepreverjeno], ["koncano", 5, undefined], "zapis s petimi krogi se prebere kot veljaven");
      assert.doesNotMatch(s.dogodki.map((d) => d.besedilo).join("\n"), / od 3\)/);
    });
  });

  it("naloga brez projekta in naloga projekta brez potrjene ocene (takojšnja potrditev) obdržita strop krogov", async () => {
    for (const dod of [{}, { projekt: PID }, { brezStropa: true }]) {
      await zMapo(async (root) => {
        const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(50), obMejiProjekta: () => assert.fail("ocena ni potrjena") });
        const n = await o.nova({ cilj: "Dolga naloga.", proracun: { najvecKorakov: 2 }, ...dod });
        const s = await o.teci(n.id);
        assert.deepEqual([s.faza, s.razlog, s.krogi, s.koraki, s.brezStropa], ["ustavljeno", "koraki", NAJVEC_KROGOV, 2 * (NAJVEC_KROGOV + 1), undefined], JSON.stringify(dod));
      });
    }
  });

  it("poraba, ki preskoči več krogov naenkrat: en prehod in eno obvestilo, brez vrtenja", async () => {
    await zMapo(async (root) => {
      let obvestil = 0;
      const m = model(3);
      let prvi = true;
      const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], obMejiProjekta: () => void obvestil++, klicModela: async () => { const r = await m(); if (prvi) { prvi = false; return { ...r, usage: { vhod: 950_000, izhod: 0, predpomnjeni: 0 } }; } return r; } });
      // S5 (8. 12. 2026): meja in skok sta 1000x vecja kot prej, ker se poraba 1/1 naslednjih klicev zdaj steje po oceni iz znakov
      const n = await o.nova({ cilj: "Dolga naloga.", projekt: PID, brezStropa: true, proracun: { najvecKorakov: 100, najvecZetonov: 100_000 } });
      const s = await o.teci(n.id);
      assert.deepEqual([s.faza, obvestil], ["koncano", 1]);
      assert.equal(s.krogi, 9, "meja skoči tik nad porabo");
      assert.equal(s.dogodki.filter((d) => /Vmesno poročilo/.test(d.besedilo)).length, 1);
    });
  });

  it("dnevna meja porabe ustavi tudi nalogo projekta po več krogih (denar ostane lastnikova odločitev)", async () => {
    await zMapo(async (root) => {
      const m = model(50);
      let klicev = 0;
      const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: async () => (++klicev > 9 ? { ok: false, vzrok: "meja-porabe", sporocilo: "dnevna meja" } as never : m()) });
      const n = await o.nova({ cilj: "Dolga naloga.", projekt: PID, brezStropa: true, proracun: { najvecKorakov: 2 } });
      const s = await o.teci(n.id);
      assert.deepEqual([s.faza, s.razlog], ["ustavljeno", "dnevna-meja"]);
      assert.ok((s.krogi ?? 0) > NAJVEC_KROGOV);
    });
  });

  it("proracunKroga: brez stropa raste z vsakim krogom, s stropom obstane", () => {
    const p = { ...PRIVZETI_PRORACUN, najvecKorakov: 2 };
    assert.equal(proracunKroga(p, 7).najvecKorakov, 2 * (NAJVEC_KROGOV + 1));
    assert.equal(proracunKroga(p, 7, true).najvecKorakov, 16);
    assert.equal(proracunKroga(p, Number.MAX_SAFE_INTEGER, true).najvecKorakov, 2 * (NAJVEC_KROGOV_BREZ_STROPA + 1));
  });
});

describe("lastnik 19. 12. 2026: stikalo »brez omejitve«", () => {
  it("naloga brez projekta teče čez strop krogov in se konča sama; zapis je veljaven, lastnik vidi, da se poraba ne omejuje; izklop vrne strop", async () => {
    await zMapo(async (root) => {
      const { jeTurboVklopljen, nastaviBrezOmejitev } = await import("./orkestrator.server.ts");
      await nastaviBrezOmejitev(true, root);
      assert.equal(await jeTurboVklopljen(root), true, "vklop vklopi tudi Turbo (brez vmesnih potrditev)");
      const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(11), obMejiProjekta: () => assert.fail("naloga ni projekt") });
      const n = await o.nova({ cilj: "Dolga naloga.", proracun: { najvecKorakov: 2 } });
      const s = await o.teci(n.id);
      assert.deepEqual([s.faza, s.krogi, s.brezStropa], ["koncano", 5, true]);
      assert.match(s.dogodki.map((d) => d.besedilo).join("\n"), /Brez omejitve: čas in poraba naročnine se pri tej nalogi ne omejujeta/);
      const prebrano = await o.preberi(n.id);
      assert.deepEqual([prebrano?.faza, prebrano?.krogi, prebrano?.nepreverjeno], ["koncano", 5, undefined]);
      // izklop: nova naloga spet s stropom; Turbo ostane, kot ga je lastnik pustil
      await nastaviBrezOmejitev(false, root);
      assert.equal(await jeTurboVklopljen(root), true);
      const o2 = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(50) });
      const s2 = await o2.teci((await o2.nova({ cilj: "Dolga naloga.", proracun: { najvecKorakov: 2 } })).id);
      assert.deepEqual([s2.faza, s2.razlog, s2.krogi, s2.brezStropa], ["ustavljeno", "koraki", NAJVEC_KROGOV, undefined]);
    });
  });

  it("svetovalec: brez omejitve ni števca vprašanj na nalogo", async () => {
    await zMapo(async (root) => {
      const { orodjeSvetovalca } = await import("./svetovalec-orodje.server.ts");
      const { NAJVEC_VPRASANJ_NA_NALOGO } = await import("./svetovalec.server.ts");
      const { nastaviBrezOmejitev } = await import("./orkestrator.server.ts");
      const zadnji = async () => {
        const orodje = orodjeSvetovalca(root);
        let r: Awaited<ReturnType<typeof orodje.izvedi>> | undefined;
        for (let i = 0; i <= NAJVEC_VPRASANJ_NA_NALOGO; i++) r = await orodje.izvedi({ vprasanje: "Kako?" }, { nalogaId: "o-1" } as never);
        return r && "napaka" in r ? String(r.napaka) : "";
      };
      assert.match(await zadnji(), /že \d+ vprašanj/);
      await nastaviBrezOmejitev(true, root);
      assert.doesNotMatch(await zadnji(), /že \d+ vprašanj/);
    });
  });
});

describe("ocena in meje: vprašanje samo za disk in denar", () => {
  it("premalo prostora: eno vprašanje lastniku, po odgovoru naloga nadaljuje in ne vpraša znova", async () => {
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(2), prostoMb: async () => 120 });
      const n = await o.nova({ cilj: "Naredi arhiv." });
      const s = await o.teci(n.id);
      assert.equal(s.faza, "caka-lastnika");
      assert.match(s.cakanje?.vprasanje ?? "", /prostih samo še 120 MB/);
      assert.equal(s.koraki, 0, "pred vprašanjem ni klica modela");
      await o.odgovorLastnika(n.id, "nadaljuj", false);
      const k = await o.teci(n.id);
      assert.equal(k.faza, "koncano");
      assert.equal(k.dogodki.filter((d) => d.vrsta === "vprasanje").length, 1);
    });
  });

  it("vprašanje o disku poteče brez odgovora: naloga se ustavi, brez klica modela", async () => {
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(2), prostoMb: async () => 120, rokVprasanjaMs: 40 });
      const n = await o.nova({ cilj: "Naredi arhiv." });
      assert.equal((await o.teci(n.id)).faza, "caka-lastnika");
      await new Promise((r) => setTimeout(r, 400));
      const s = (await o.preberi(n.id))!;
      assert.deepEqual([s.faza, s.razlog, s.koraki], ["ustavljeno", "preklic", 0]);
      assert.match(s.dogodki.map((d) => d.besedilo).join("\n"), /premalo prostora in lastnik nadaljevanja ni potrdil/);
    });
  });

  it("besedilni odgovor na vprašanje o disku: »ne« in odgovor z naprave ustavita, »nadaljuj« nadaljuje", async () => {
    for (const [besedilo, izNaprave, faza] of [["ne, ustavi", false, "ustavljeno"], ["nadaljuj", true, "ustavljeno"], ["Da, ustavi", false, "ustavljeno"], ["ok, ampak počakaj", false, "ustavljeno"], ["!!!", false, "ustavljeno"], ["Nadaljuj.", false, "koncano"], ["Ja, nadaljuj", false, "koncano"], ["OK", false, "koncano"]] as const) {
      await zMapo(async (root) => {
        const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(1), prostoMb: async () => 120 });
        const n = await o.nova({ cilj: "Naredi arhiv." });
        assert.equal((await o.teci(n.id)).faza, "caka-lastnika");
        await o.odgovorLastnika(n.id, besedilo, izNaprave);
        const s = await o.teci(n.id);
        assert.equal(s.faza, faza, besedilo);
        if (faza === "ustavljeno") assert.equal(s.koraki, 0);
      });
    }
  });

  it("prostor pade med nalogo: meritev teče pred vsakim korakom, vprašanje pride takrat; po »da« pri istem prostoru ne vpraša znova", async () => {
    await zMapo(async (root) => {
      let meritev = 0;
      const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(3), prostoMb: async () => (++meritev >= 3 ? 100 : 900) });
      const n = await o.nova({ cilj: "Naredi arhiv." });
      const s = await o.teci(n.id);
      assert.deepEqual([s.faza, s.koraki, meritev], ["caka-lastnika", 2, 3]);
      assert.match(s.cakanje?.vprasanje ?? "", new RegExp(`100 MB \\(pod ${NAJMANJ_PROSTO_MB} MB`));
      await o.odgovorLastnika(n.id, "da", false);
      assert.equal((await o.teci(n.id)).faza, "koncano");
      assert.equal((await o.preberi(n.id))!.dogodki.filter((d) => d.vrsta === "vprasanje").length, 1, "pri istem prostoru ne vpraša znova");
    });
  });

  it("po lastnikovem »da« vpraša znova šele, ko prostor pade pod polovico; stanje se ponovno prebere veljavno", async () => {
    await zMapo(async (root) => {
      const prosto = [480, 300, 250, 239, 239, 239];
      let i = 0;
      const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(4), prostoMb: async () => prosto[Math.min(i++, prosto.length - 1)]! });
      const n = await o.nova({ cilj: "Naredi arhiv." });
      assert.match((await o.teci(n.id)).cakanje?.vprasanje ?? "", /samo še 480 MB/);
      await o.odgovorLastnika(n.id, "da", false);
      const s = await o.teci(n.id);
      assert.equal(s.faza, "caka-lastnika");
      assert.match(s.cakanje?.vprasanje ?? "", /samo še 239 MB/);
      assert.equal(s.koraki, 2, "300 in 250 MB ne vprašata");
      assert.equal((await o.preberi(n.id))!.diskVprasanMb, 239);
      await o.odgovorLastnika(n.id, "ja", false);
      assert.equal((await o.teci(n.id)).faza, "koncano");
    });
  });

  it("prostor se sprosti in spet pade pod prag: vpraša znova (zaznamek se pobriše)", async () => {
    await zMapo(async (root) => {
      const prosto = [400, 2000, 450];
      let i = 0;
      const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(4), prostoMb: async () => prosto[Math.min(i++, prosto.length - 1)]! });
      const n = await o.nova({ cilj: "Naredi arhiv." });
      assert.match((await o.teci(n.id)).cakanje?.vprasanje ?? "", /samo še 400 MB/);
      await o.odgovorLastnika(n.id, "da", false);
      const s = await o.teci(n.id);
      assert.deepEqual([s.faza, s.koraki], ["caka-lastnika", 1]);
      assert.match(s.cakanje?.vprasanje ?? "", /samo še 450 MB/);
    });
  });

  it("»da« na vprašanje o disku z načinom »naloga« ne odobri cele naloge", async () => {
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(1), prostoMb: async () => 120 });
      const n = await o.nova({ cilj: "Naredi arhiv." });
      assert.equal((await o.teci(n.id)).faza, "caka-lastnika");
      assert.notEqual((await o.odobriNalogo(n.id)).odobrenaNaloga, true);
      await o.odgovorLastnika(n.id, "da", false);
      assert.equal((await o.odobriNalogo(n.id)).odobrenaNaloga, true, "brez vprašanja o disku odobritev naloge deluje kot prej");
    });
  });

  it("besedilo ocene navaja prag diska iz kode, v obeh jezikih", async () => {
    const { sl2, en2 } = await import("../../components/lina2/besedila.ts");
    for (const b of [sl2.prOcena, en2.prOcena]) assert.ok(b.includes(`${NAJMANJ_PROSTO_MB} MB`), b);
  });

  it("zožitev filtra: kar se vrne modelu brez lastnika, se je vračalo že prej (8a895776) (nič novega ne obide lastnika)", () => {
    // telo funkcije iz 8a895776, shranjeno ob preizkusu (git show ne deluje v plitvem klonu)
    const telo = readFileSync(new URL("./ocena-in-meje.stari-filter.txt", import.meta.url), "utf8");
    const prej = new Function(`return (${telo})`)() as (v: string) => boolean;
    const korpus = readFileSync(new URL("./ocena-in-meje.korpus.txt", import.meta.url), "utf8").split("\n").filter(Boolean);
    assert.ok(korpus.length >= 60);
    let vrnjenih = 0;
    for (const v of korpus) if (jeProsnjaZaDovoljenje(v)) { vrnjenih += 1; assert.equal(prej(v), true, v); }
    assert.ok(vrnjenih >= 5 && vrnjenih < korpus.length, `vrnjenih ${vrnjenih}/${korpus.length}`);
  });

  it("odgovor iz vrste (gumb): »dovoli« z naprave in lastnikov »zavrni« ustavita, lastnikov »dovoli« na računalniku nadaljuje", async () => {
    const V = await import("./vprasanja-agentov.server.ts");
    for (const [kdo, odlocitev, faza] of [["naprava:telefon-1", "dovoli", "ustavljeno"], ["lastnik", "zavrni", "ustavljeno"], ["lastnik", "dovoli", "koncano"]] as const) {
      await zMapo(async (root) => {
        const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(1), prostoMb: async () => 120 });
        const n = await o.nova({ cilj: "Naredi arhiv." });
        assert.equal((await o.teci(n.id)).faza, "caka-lastnika");
        const v = V.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.naloga === n.id && x.stanje === "caka")!;
        await V.odgovoriNaVprasanje(root, v.id, odlocitev, v.zgostitev, kdo);
        // branje med zapisom lahko vrne null: počakaj na končno fazo
        let s = await o.preberi(n.id);
        for (let i = 0; i < 150 && (!s || s.faza === "caka-lastnika" || s.faza === "tece"); i += 1) { await new Promise((r) => setTimeout(r, 20)); s = await o.preberi(n.id); }
        assert.ok(s);
        assert.equal(s.faza, faza, `${kdo} ${odlocitev}`);
        if (faza === "ustavljeno") assert.deepEqual([s.razlog, s.koraki], ["preklic", 0]);
      });
    }
  });

  it("dovolj prostora ali neuspela meritev: brez vprašanja", async () => {
    for (const prostoMb of [async () => 500, async () => null, async () => { throw new Error("statfs"); }]) {
      await zMapo(async (root) => {
        const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: model(1), prostoMb });
        const s = await o.teci((await o.nova({ cilj: "Naredi arhiv." })).id);
        assert.equal(s.faza, "koncano");
      });
    }
  });

  it("vprašanje o denarju gre lastniku tudi kot prošnja za dovoljenje; prošnja za korak brez denarja ne", () => {
    for (const v of ["Ali dovoliš nakup licence za 20 EUR?", "Ali dovolite plačilo naročnine?", "Do you allow the purchase of a domain?", "Ali dovoliš, da kupim domeno?", "Ali dovoliš zagon storitve, ki stane 5 € na mesec?", "Ali dovoliš, da plačam 5 evrov?", "Ali dovolis, da placam racun", "Do you allow me to spend 5 euros?", "Ali dovolite, da naročim storitev", "Ali dovoliš vnos kartice?", "Ali dovoliš nakazilo 50 dolarjev?", "Ali dovoliš, da izvedem transakcijo?", "Do you allow me to order the domain for 12 euros?", "Ali dovoliš checkout?", "Ali dovoliš, da poravnam fakturo?", "Ali dovoliš zakup domene?", "Ali dovoliš objavo na spletu?"]) assert.equal(jeProsnjaZaDovoljenje(v), false, v);
    for (const v of ["Ali dovoliš zapis datoteke a.txt?", "Do you allow running the tests?", "Prosim, potrdite ustvarjanje mape."]) assert.equal(jeProsnjaZaDovoljenje(v), true, v);
  });
});

describe("ocena in meje: obvestilo in ocena v listini", () => {
  it("obvestilo je iz podpisanega zapisa projekta (merila), v jeziku projekta, z novo oceno", async () => {
    await zMapo(async (root) => {
      const delo = await mkdtemp(path.join(os.tmpdir(), "lina-ocena-delo-"));
      try {
        const p = await odpriProjekt(root, "Naredi a.txt", { delovnaMapa: delo, potrdiTakoj: true });
        const povedano: string[] = [];
        await obvestiOMeji(root, p.id, { koraki: 40, zetoni: 400000, minut: 45, seMinut: 45, seZetonov: 400000 }, async (b) => void povedano.push(b));
        assert.equal(povedano.length, 1);
        assert.match(povedano[0]!, /Do zdaj: 40 korakov, 45 min, 400000 žetonov; kaj je narejeno, je v seji naloge/);
        assert.match(povedano[0]!, /nova ocena: še do 45 min in 400000 žetonov/);
        assert.match(povedano[0]!, /kadarkoli ustaviš; narejeno ostane/);
        await obvestiOMeji(root, "p-ffffffffffffffff", { koraki: 1, zetoni: 1, minut: 1, seMinut: 1, seZetonov: 1 }, async (b) => void povedano.push(b));
        assert.equal(povedano.length, 1, "neznan projekt: nič");
        const javno = (await seznamProjektov(root, [])).find((x) => x.id === p.id)!;
        assert.deepEqual(javno.ocena, { minut: 45, zetonov: 400000 });
      } finally { await rm(delo, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
    });
  });
});

describe("ocena in meje: brez stropa po kliku na listino in pri nalogah brez klika (lastnik 6. 12. 2026)", () => {
  it("listina, potrjena s klikom, da nalogo brez stropa; takojšnja potrditev brez klika prav tako", async () => {
    await zMapo(async (root) => {
      const delo = await mkdtemp(path.join(os.tmpdir(), "lina-ocena-delo-"));
      try {
        const sKlikom = await odpriProjekt(root, "Naredi a.txt", { delovnaMapa: delo });
        await potrdiListino(root, sKlikom.id, sKlikom.listina!.zgostitev);
        const a = await zazeniProjekt(root, sKlikom.id);
        await orkestrator(root).ustavi(a.naloga.id).catch(() => undefined);
        assert.equal(a.naloga.brezStropa, true);
        // svoja mapa: naloga a brez modela konca z napako in samodejnoNadaljuj ji lahko pripne novo zivo nalogo v isti mapi
        // (ena naloga na mapo), kar je pod obremenitvijo zavrnilo b (CI bd779190, 15. 12. 2026)
        const delo2 = await mkdtemp(path.join(os.tmpdir(), "lina-ocena-delo-"));
        try {
          const takoj = await odpriProjekt(root, "Naredi b.txt", { delovnaMapa: delo2, potrdiTakoj: true });
          const b = await zazeniProjekt(root, takoj.id);
          await orkestrator(root).ustavi(b.naloga.id).catch(() => undefined);
          assert.equal(b.naloga.brezStropa, true);
        } finally { await rm(delo2, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
      } finally { await rm(delo, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
    });
  });
});
