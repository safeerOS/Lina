/**
 * Dolgi izpisi orodij (zamisel context-mode, github.com/mksglu/context-mode, ELv2 - koda ni prevzeta): cel izpis ostane lokalno,
 * model dobi zacetek in konec ter ga po potrebi isce z isci_v_izpisu.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { NAJVEC_BAJTOV_IZPISA, NAJVEC_IZPISOV_NALOGE, isciVIzpisu, orodjeIzpisov, shraniIzpis } from "./izpisi-orodij.server.ts";
import { NAJVEC_ZNAKOV_IZIDA_ORODJA, type OrodjeOrkestratorja } from "./orkestrator.ts";
import type { KlicModela } from "./orkestrator.server.ts";
import type { RezultatOrodij, SporociloOrodja } from "./providers.ts";

const mape: string[] = [];
after(async () => { for (const m of mape) await rm(m, { recursive: true, force: true }); });
const koren = async () => { const m = await mkdtemp(path.join(tmpdir(), "lina-izp-")); mape.push(m); return m; };
const NALOGA = "o-00000000000000a1";

function dnevnik(vrstic: number): string {
  const v: string[] = [];
  for (let i = 1; i <= vrstic; i++) v.push(i === 1500 ? "vrstica 1500 kljuc sk-skrivnoskrivnoskrivno123" : `vrstica ${i} vse v redu`);
  v.push("NAPAKA: preizkus test_prijava je padel (pricakovano 200, dobljeno 500)");
  return v.join("\n");
}

describe("shraniIzpis", () => {
  it("kratek izpis ostane, kot je (nic se ne shrani)", async () => {
    const r = await koren();
    assert.equal(await shraniIzpis(r, NALOGA, "k1", "kratko"), "kratko");
  });

  it("dolg izpis: model dobi zacetek, KONEC (napaka) in oznako; cel izpis je na disku z zakrito skrivnostjo, 0600", async () => {
    const r = await koren();
    const surovo = dnevnik(3000);
    const zaModel = await shraniIzpis(r, NALOGA, "k2", surovo);
    assert.ok(zaModel.length <= NAJVEC_ZNAKOV_IZIDA_ORODJA, `${zaModel.length}`);
    assert.match(zaModel, /^vrstica 1 vse v redu/);
    assert.match(zaModel, /NAPAKA: preizkus test_prijava je padel/, "konec izpisa (napaka) mora priti do modela");
    assert.match(zaModel, /isci_v_izpisu.*izpis="k2"/);
    const pot = path.join(r, "orkestrator", "izpisi", NALOGA, "k2.txt");
    const disk = await readFile(pot, "utf8");
    assert.ok(disk.includes("vrstica 2999 vse v redu"));
    assert.ok(!disk.includes("sk-skrivnoskrivnoskrivno123"), "skrivnost ne gre na disk");
    assert.equal((await stat(pot)).mode & 0o777, 0o600);
  });

  it("zasebni kljuc cez vec vrstic je zakrit (tudi v dolgem izpisu)", async () => {
    const r = await koren();
    const pem = "-----BEGIN OPENSSH PRIVATE KEY-----\n" + "QUJD".repeat(20).concat("\n").repeat(40) + "-----END OPENSSH PRIVATE KEY-----";
    await shraniIzpis(r, NALOGA, "k3", `${"x\n".repeat(5000)}${pem}\n${"y\n".repeat(5000)}`);
    const disk = await readFile(path.join(r, "orkestrator", "izpisi", NALOGA, "k3.txt"), "utf8");
    assert.ok(!disk.includes("QUJDQUJD") && !disk.includes("BEGIN OPENSSH PRIVATE KEY"), "PEM blok zakrit");
  });

  it("neveljaven id naloge ali klica se ne shrani (poti zunaj mape ni)", async () => {
    const r = await koren();
    const dolgo = "a\n".repeat(10_000);
    assert.equal((await shraniIzpis(r, "../../x", "k", dolgo)).includes("isci_v_izpisu"), false);
    assert.equal((await shraniIzpis(r, NALOGA, "../k", dolgo)).includes("isci_v_izpisu"), false);
  });

  it("najvec NAJVEC_IZPISOV_NALOGE izpisov na nalogo; nato samo odrezan zacetek in konec brez shranjevanja", async () => {
    const r = await koren();
    const dolgo = "a\n".repeat(10_000);
    for (let i = 0; i < NAJVEC_IZPISOV_NALOGE; i++) assert.match(await shraniIzpis(r, NALOGA, `m${i}`, dolgo), /isci_v_izpisu/);
    const prek = await shraniIzpis(r, NALOGA, "prek", dolgo);
    assert.doesNotMatch(prek, /isci_v_izpisu/);
    assert.match(prek, /vrstic izpuščenih; cel izpis vrne poglej_v_kontekst id="prek"\]/, "cel izid je se vedno dosegljiv");
    assert.ok(prek.length <= NAJVEC_ZNAKOV_IZIDA_ORODJA);
  });
});

describe("isciVIzpisu in orodje isci_v_izpisu", () => {
  it("iskanje vrne vrstice s stevilkami; razpon vrne vrstice; drug izpis ali naloga = napaka", async () => {
    const r = await koren();
    await shraniIzpis(r, NALOGA, "k2", dnevnik(3000));
    const z = await isciVIzpisu(r, NALOGA, { izpis: "k2", iskanje: "test_prijava" });
    assert.ok(z.ok);
    assert.match(z.ok ? z.besedilo : "", /3001: NAPAKA: preizkus test_prijava/);
    const raz = await isciVIzpisu(r, NALOGA, { izpis: "k2", od: 10, do: 12 });
    assert.match(raz.ok ? raz.besedilo : "", /^10: vrstica 10 vse v redu\n11: vrstica 11 vse v redu\n12: vrstica 12 vse v redu/);
    assert.equal((await isciVIzpisu(r, NALOGA, { izpis: "ni" })).ok, false);
    assert.equal((await isciVIzpisu(r, "o-00000000000000b2", { izpis: "k2", iskanje: "x" })).ok, false, "tuja naloga");
    assert.equal((await isciVIzpisu(r, NALOGA, { izpis: "../k2", iskanje: "x" })).ok, false);
  });

  it("izid iskanja ostane pod mejo izida orodja (sicer bi ga orkestrator spet skrajsal); prevelik izpis se shrani omejen", async () => {
    const r = await koren();
    await shraniIzpis(r, NALOGA, "siroko", Array.from({ length: 3000 }, (_, i) => `zadetek ${i} ${"z".repeat(250)}`).join("\n"));
    const iz = await isciVIzpisu(r, NALOGA, { izpis: "siroko", iskanje: "zadetek" });
    assert.ok(iz.ok && iz.besedilo.length <= 7100 && /zoži iskanje/.test(iz.besedilo), String(iz.ok && iz.besedilo.length));
    const raz = await isciVIzpisu(r, NALOGA, { izpis: "siroko", od: 1, do: 200 });
    assert.ok(raz.ok && raz.besedilo.length <= 7100);
    await shraniIzpis(r, NALOGA, "velik", "v".repeat(NAJVEC_BAJTOV_IZPISA + 1_000_000));
    assert.ok((await stat(path.join(r, "orkestrator", "izpisi", NALOGA, "velik.txt"))).size < NAJVEC_BAJTOV_IZPISA + 1000);
  });

  it("orodje je samo bralno in bere izpise svoje naloge (k.nalogaId), izid je podatek", async () => {
    const r = await koren();
    await shraniIzpis(r, NALOGA, "k2", dnevnik(3000));
    const o = orodjeIzpisov(r);
    assert.equal(o.razred, "branje");
    assert.equal(o.samoBere, true);
    const iz = await o.izvedi({ izpis: "k2", iskanje: "NAPAKA" }, { nalogaId: NALOGA, signal: new AbortController().signal });
    assert.ok("ok" in iz && iz.ok && /3001: NAPAKA/.test(iz.rezultat));
    const tuje = await o.izvedi({ izpis: "k2", iskanje: "NAPAKA" }, { nalogaId: "o-00000000000000b2", signal: new AbortController().signal });
    assert.ok("ok" in tuje && !tuje.ok);
  });
});

describe("orkestrator: dolg izid orodja gre v izpis, model ga isce", () => {
  it("model dobi zacetek+konec z oznako, isci_v_izpisu je med orodji in najde vrstico iz sredine", async () => {
    const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
    const r = await koren();
    const dolg = Array.from({ length: 4000 }, (_, i) => (i === 2000 ? "skrito v sredini 42" : `vrstica ${i}`)).join("\n") + "\nNAPAKA KONEC";
    const orodje: OrodjeOrkestratorja = {
      razred: "branje",
      samoBere: true,
      definicija: { ime: "dolg_izpis", opis: "preizkus", parametri: { type: "object", properties: {} } },
      izvedi: async () => ({ ok: true, rezultat: dolg }),
    };
    const vhodi: SporociloOrodja[][] = [];
    let imena: string[] = [];
    const koraki: RezultatOrodij[] = [
      { ok: true, besedilo: "", klici: [{ id: "k1", ime: "dolg_izpis", argumenti: {} }], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "orodje" },
      { ok: true, besedilo: "", klici: [{ id: "k2", ime: "isci_v_izpisu", argumenti: { izpis: "k1-1", iskanje: "skrito" } }], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "orodje" },
      { ok: true, besedilo: "Najdeno.", klici: [], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "konec" },
    ];
    let i = 0;
    const klicModela: KlicModela = async (s, def) => {
      vhodi.push(s.map((x) => ({ ...x })) as SporociloOrodja[]);
      imena = def.map((d) => d.ime);
      return koraki[Math.min(i++, koraki.length - 1)]!;
    };
    const o = ustvariOrkestrator(r, { oceni: null, ucenje: null, imaGeslo: async () => true, klicModela, orodja: [orodje] });
    const n = await o.nova({ cilj: "Preberi dolg izpis." });
    await o.teci(n.id);
    assert.ok(imena.includes("isci_v_izpisu"), "orodje je ponujeno modelu");
    const izid1 = JSON.stringify(vhodi[1]!.at(-1));
    assert.match(izid1, /NAPAKA KONEC/);
    assert.match(izid1, /isci_v_izpisu izpis=\\"k1-1\\"/);
    assert.doesNotMatch(izid1, /odrezano/, "ne odreže ovojnica (izid je že skrajšan)");
    assert.match(izid1, /\\nvrstica \d+\\n\[\.\.\. \d+ vrstic/, "rez na meji vrstice");
    assert.match(JSON.stringify(vhodi[2]!.at(-1)), /2001: skrito v sredini 42/);
    await o.izbrisi(n.id).catch(() => undefined);
  });

  it("polno stevilo izpisov: poglej_v_kontekst po obljubljenem id vrne cel izid, tudi izpusceno sredino", async () => {
    const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
    const r = await koren();
    const dolg = `${Array.from({ length: 4000 }, (_, i) => (i === 2000 ? "skrito v sredini 42" : `vrstica ${i}`)).join("\n")}\nKONEC`;
    const usage = { vhod: 1, izhod: 1, predpomnjeni: 0 };
    const deli: string[] = [];
    let zaModel = "", delov = 1, klicev = 0;
    const klicModela: KlicModela = async (s) => {
      const zadnji = s.at(-1)!;
      const rezultat = zadnji.vloga === "orodje" ? String(zadnji.rezultat) : "";
      if (klicev === 1) zaModel = rezultat;
      if (klicev > 1) {
        const m = /\nk1-1 [^\n]*del \d+ od (\d+)[^\n]*\n([\s\S]*)\n>>>/.exec(rezultat);
        assert.ok(m, rezultat.slice(0, 300));
        delov = Number(m[1]);
        deli.push(m[2]!);
      }
      klicev++;
      const klic = klicev === 1 ? { id: "a", ime: "dolg_izpis", argumenti: {} } : deli.length < delov ? { id: "b", ime: "poglej_v_kontekst", argumenti: { id: "k1-1", del: deli.length + 1 } } : null;
      return { ok: true, besedilo: klic ? "" : "Prebrano.", klici: klic ? [klic] : [], usage, razlogKonca: klic ? "orodje" : "konec" };
    };
    const orodje: OrodjeOrkestratorja = { razred: "branje", samoBere: true, definicija: { ime: "dolg_izpis", opis: "preizkus", parametri: { type: "object", properties: {} } }, izvedi: async () => ({ ok: true, rezultat: dolg }) };
    const o = ustvariOrkestrator(r, { oceni: null, ucenje: null, imaGeslo: async () => true, klicModela, orodja: [orodje] });
    const n = await o.nova({ cilj: "Preberi dolg izpis." });
    for (let i = 0; i < NAJVEC_IZPISOV_NALOGE; i++) await shraniIzpis(r, n.id, `m${i}`, "a\n".repeat(5_000));
    await o.teci(n.id);
    assert.match(zaModel, /cel izpis vrne poglej_v_kontekst id="k1-1"\]/);
    assert.doesNotMatch(zaModel, /skrito v sredini/, "preizkus je prazen: sredina ni izpuscena");
    assert.ok(delov > 1 && deli.length === delov, `${deli.length} od ${delov}`);
    assert.equal(deli.join("").replaceAll("\n", "") === dolg.replaceAll("\n", ""), true, "sestavljeni deli niso cel izid");
    await o.izbrisi(n.id).catch(() => undefined);
  });
});
