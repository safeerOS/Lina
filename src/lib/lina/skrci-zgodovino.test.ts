/** D5 (pregled 12. 12. 2026): zgodovina se krajsa tudi pri argumentih starih klicev in starih odlozenih izidih, ne le pri izidih orodij. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NAJVEC_IZIDOV_ORODIJ, NAJVEC_ZNAKOV_STANJA, skrciZgodovino, stisniStanjeNaloge } from "./orkestrator.ts";
import { izberiZaPrikaz, jeTurboVklopljen, nastaviMozganeProgramiranja, nastaviPraviloProgramiranja, nastaviTurbo } from "./orkestrator.server.ts";

const velik = "x".repeat(50_000);

describe("D5: skrciZgodovino", () => {
  it("skrajsa argumente starih klicev in stare odlozene izide, cilj in zadnja sporocila ostanejo", () => {
    const sp = [
      { vloga: "uporabnik", besedilo: "CILJ-NALOGE" },
      { vloga: "asistent", besedilo: "", klici: [{ id: "k1-1", ime: "zapisi_datoteko", argumenti: { pot: "a.txt", vsebina: velik } }] },
      { vloga: "uporabnik", besedilo: velik },
      ...Array.from({ length: 8 }, (_, i) => ({ vloga: "uporabnik", besedilo: `novo-${i}` })),
    ] as never[];
    const r = skrciZgodovino(sp, 5_000) as Array<{ vloga: string; besedilo?: string; klici?: Array<{ argumenti: Record<string, string> }> }>;
    assert.equal(r[0]!.besedilo, "CILJ-NALOGE");
    assert.ok((r[1]!.klici![0]!.argumenti.vsebina ?? "").length < 1000, "argument starega klica ni skrajsan");
    assert.equal(r[1]!.klici![0]!.argumenti.pot, "a.txt");
    assert.ok((r[2]!.besedilo ?? "").length < 1000, "stari odlozeni izid ni skrajsan");
    assert.equal(r.at(-1)!.besedilo, "novo-7");
  });

  it("D5 stanje: dolga naloga brez stropa ima omejeno stanje na disku, oznake zasebnosti ostanejo", async () => {
    const { readFileSync } = await import("node:fs");
    const sp = [
      { vloga: "uporabnik", besedilo: "CILJ" },
      ...Array.from({ length: 400 }, (_, i) => ({ vloga: "orodje", id: `k${i}`, ime: "preberi_datoteko", rezultat: "y".repeat(5_000), zaupno: i % 2 === 0, ...(i === 3 ? { brezPodatkov: true } : {}) })),
    ] as never[];
    const s = { sporocila: sp, delovalo: Array.from({ length: 5_000 }, () => "preberi_datoteko"), ni: ["seznam_mape"] };
    stisniStanjeNaloge(s);
    const r = s.sporocila as Array<{ vloga: string; ime?: string; rezultat?: string; zaupno?: boolean; brezPodatkov?: true; besedilo?: string }>;
    assert.ok(JSON.stringify(r).length <= NAJVEC_ZNAKOV_STANJA + 50_000, "stanje ni omejeno");
    assert.equal(r.length, 401, "sporocila se ne brisejo (varovala zasebnosti berejo vsa)");
    assert.equal(r[0]!.besedilo, "CILJ");
    assert.equal(r[1]!.ime, "preberi_datoteko");
    assert.equal(r[1]!.zaupno, true, "oznaka zaupno ostane");
    assert.equal(r[4]!.brezPodatkov, true, "oznaka brezPodatkov ostane");
    assert.equal(r.at(-1)!.rezultat!.length, 5_000, "zadnji izid ostane cel");
    assert.equal(s.delovalo.length, NAJVEC_IZIDOV_ORODIJ);
    assert.deepEqual(s.ni, ["seznam_mape"]);
    const src = readFileSync(new URL("./orkestrator.server.ts", import.meta.url), "utf8");
    const z = src.slice(src.indexOf("const zapisi = async"), src.indexOf("podpisStanja(root, s)", src.indexOf("const zapisi = async")));
    assert.ok(z.includes("stisniStanjeNaloge(s)"), "zapis stanja ne stisne");
  });

  it("D5 stanje: odgovor na vprasaj_lastnika (z naprave ali od lastnika) ostane cel, tudi ko je star", () => {
    const naprava = { vloga: "orodje", id: "k0", ime: "vprasaj_lastnika", rezultat: "<<<PODATEK z naprave\n" + "z".repeat(5_000) };
    const sp = [
      { vloga: "uporabnik", besedilo: "CILJ" },
      naprava,
      ...Array.from({ length: 400 }, (_, i) => ({ vloga: "orodje", id: `k${i + 1}`, ime: "preberi_datoteko", rezultat: "y".repeat(5_000), zaupno: true })),
    ] as never[];
    const s = { sporocila: sp, delovalo: [], ni: [] };
    stisniStanjeNaloge(s);
    assert.equal(s.sporocila, sp, "isto polje (na mestu), kazalci klicateljev ostanejo veljavni");
    assert.deepEqual(s.sporocila[1], naprava, "stisnjen odgovor z naprave bi izgubil oznako nezaupanja");
    assert.ok(JSON.stringify(s.sporocila).length <= NAJVEC_ZNAKOV_STANJA + 60_000);
  });

  it("pod mejo se nic ne spremeni", () => {
    const sp = [{ vloga: "uporabnik", besedilo: "kratko" }, { vloga: "asistent", besedilo: "ok", klici: [] }] as never[];
    assert.deepEqual(skrciZgodovino(sp), sp);
  });

  it("D9: starejsa naloga, ki caka lastnika, ostane v prikazu poleg 20 najnovejsih", () => {
    const naloge = [...Array.from({ length: 25 }, (_, i) => ({ id: `n${i}`, faza: i === 23 ? "caka-lastnika" : "koncano" })), { id: "tuja", faza: "caka-lastnika", nepreverjeno: true }];
    const r = izberiZaPrikaz(naloge);
    assert.equal(r.length, 21);
    assert.ok(r.some((x) => x.id === "n23"), "cakajoca naloga je izginila");
    assert.ok(!r.some((x) => x.id === "tuja"), "nepreverjena ne sme na prikaz mimo meje");
  });

  it("D9: vzporedni zapisi razlicnih stikal orkestratorja se ne povozijo", async () => {
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    for (let k = 0; k < 20; k++) {
      const dir = await mkdtemp(path.join(tmpdir(), "lina-d9-"));
      await Promise.all([nastaviTurbo(true, dir), nastaviPraviloProgramiranja("najprejPreizkus", false, dir), nastaviMozganeProgramiranja("gemini", dir)]);
      const { readFile } = await import("node:fs/promises");
      const n = JSON.parse(await readFile(path.join(dir, "orkestrator-nastavitve.json"), "utf8"));
      assert.equal(await jeTurboVklopljen(dir), true, `Turbo povozen v krogu ${k}: ${JSON.stringify(n)}`);
      assert.equal(n.najprejPreizkus, false, `pravilo povozeno v krogu ${k}: ${JSON.stringify(n)}`);
      assert.equal(n.mozganiProgramiranja, "gemini", `mozgani povozeni v krogu ${k}: ${JSON.stringify(n)}`);
    }
  });
});
