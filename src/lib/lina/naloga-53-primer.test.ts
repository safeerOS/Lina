/**
 * Naloga 53 (tocka 3): programerska naloga brez primera - Lina enkrat vprasa lastnika za primer vhod -> izhod, naloga tece naprej
 * (NALOGA-44 tocki 14-15). Odgovor med tekom gre v poziv (zgodovino) pred naslednjim klicem modela; stikalo primerVhodIzhod privzeto
 * vklopljeno. Brez pravega modela: nadomestek klica modela.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import type { SporociloOrodja } from "./providers.ts";

const VPRASANJE = "Mi daš en primer, kaj vstaviš in kaj pričakuješ?";
const CILJ = "Napiši funkcijo vsota, ki sešteje seznam števil.";
const beri: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "beri", opis: "beri", parametri: { type: "object", properties: { q: { type: "string" } } } }, izvedi: async () => ({ ok: true, rezultat: "x" }) };
const usage = { vhod: 1, izhod: 1, predpomnjeni: 0 };
const vRoku = <T,>(p: Promise<T>, ms = 3000) => Promise.race([p, new Promise<never>((_, z) => setTimeout(() => z(new Error("odgovor je cakal na konec naloge")), ms).unref())]);

async function orkestrator(klicModela: (sp: SporociloOrodja[]) => Promise<unknown>) {
  const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
  const root = await mkdtemp(path.join(os.tmpdir(), "lina-n53-primer-"));
  const o = ustvariOrkestrator(root, {
    oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, orodja: [beri],
    klicModela: klicModela as never,
  });
  return { o, root };
}

async function nastavi(root: string, vklop: boolean) {
  const m = (await import("./orkestrator.server.ts")) as Record<string, unknown>;
  const f = m.nastaviPraviloProgramiranja as ((p: unknown, v: unknown, d?: string) => Promise<boolean>) | undefined;
  if (f) assert.equal(await f("primerVhodIzhod", vklop, root), vklop);
}

describe("naloga 53 (tocka 3): en primer vhod -> izhod", () => {
  it("programerska naloga brez primera: vprasanje enkrat, naloga tece; odgovor med tekom pride v poziv pred naslednjim klicem modela", async () => {
    let i = 0;
    let drugiPoziv: SporociloOrodja[] = [];
    let odgovorJeTakoj = false;
    const { o } = await orkestrator(async (sp) => {
      i += 1;
      if (i === 1) {
        // lastnik odgovori, medtem ko naloga tece (zanka drzi vrsto naloge): odgovor ne sme cakati na konec naloge
        await vRoku(o.odgovorLastnika(id, "vsota([1, 2, 3]) -> 6"));
        odgovorJeTakoj = true;
        return { ok: true, besedilo: "", klici: [{ id: "a", ime: "beri", argumenti: { q: "a" } }], usage, razlogKonca: "orodje" };
      }
      drugiPoziv = sp;
      return { ok: true, besedilo: "Narejeno.", klici: [], usage, razlogKonca: "konec" };
    });
    const n = await o.nova({ cilj: CILJ });
    const id = n.id;
    assert.equal(n.dogodki.filter((d) => d.vrsta === "vprasanje" && d.besedilo === VPRASANJE).length, 1, "vprasanje enkrat");
    const { javnaNaloga } = await import("./orkestrator.server.ts");
    assert.equal((javnaNaloga(n) as { primerCaka?: boolean }).primerCaka, true, "kartica pokaze polje za odgovor");
    const s = await o.teci(id);
    assert.equal(s.faza, "koncano");
    assert.ok(odgovorJeTakoj);
    const primer = drugiPoziv.find((x) => x.vloga === "uporabnik" && x.besedilo.includes("vsota([1, 2, 3]) -> 6"));
    assert.ok(primer && primer.vloga === "uporabnik" && /PRIMER LASTNIKA/.test(primer.besedilo), "primer v pozivu");
    assert.equal((javnaNaloga(s) as { primerCaka?: boolean }).primerCaka, false);
  });

  it("lastnik ne odgovori: naloga se konca brez cakanja; pozen odgovor po koncu je tiho prezrt (brez napake)", async () => {
    const { o } = await orkestrator(async () => ({ ok: true, besedilo: "Narejeno.", klici: [], usage, razlogKonca: "konec" }));
    const n = await o.nova({ cilj: CILJ });
    const s = await o.teci(n.id);
    assert.equal(s.faza, "koncano");
    assert.equal(s.dogodki.filter((d) => d.vrsta === "vprasanje").length, 1);
    const p = await o.odgovorLastnika(n.id, "vsota([1]) -> 1");
    assert.equal(p.faza, "koncano");
  });

  it("odgovor z naprave je podatek (ovojnica), ne lastnikovo sporocilo", async () => {
    let i = 0;
    let drugiPoziv: SporociloOrodja[] = [];
    const { o } = await orkestrator(async (sp) => {
      i += 1;
      if (i === 1) {
        await vRoku(o.odgovorLastnika(id, "vsota([2]) -> 2", true));
        return { ok: true, besedilo: "", klici: [{ id: "a", ime: "beri", argumenti: { q: "a" } }], usage, razlogKonca: "orodje" };
      }
      drugiPoziv = sp;
      return { ok: true, besedilo: "Narejeno.", klici: [], usage, razlogKonca: "konec" };
    });
    const n = await o.nova({ cilj: CILJ });
    const id = n.id;
    await o.teci(id);
    const m = drugiPoziv.find((x) => x.vloga === "uporabnik" && x.besedilo.includes("vsota([2]) -> 2"));
    assert.ok(m && m.vloga === "uporabnik" && m.besedilo.includes("<<<PODATEK") && m.izid?.ime === "vprasaj_lastnika", JSON.stringify(m));
  });

  const brez = (s: { dogodki: Array<{ vrsta: string }> }) => s.dogodki.filter((d) => d.vrsta === "vprasanje").length;
  it("kontrole: opis s primerom in naloga brez kode - brez vprasanja", async () => {
    const { o } = await orkestrator(async () => ({ ok: true, besedilo: "Narejeno.", klici: [], usage, razlogKonca: "konec" }));
    assert.equal(brez(await o.nova({ cilj: "Napiši funkcijo vsota: vsota([1, 2]) -> 3." })), 0);
    assert.equal(brez(await o.nova({ cilj: "Kupi kruh in mleko." })), 0);
  });

  it("stikalo izklopljeno (streznisko dejanje): brez vprasanja in brez navodila za primer", async () => {
    const { o, root } = await orkestrator(async () => ({ ok: true, besedilo: "Narejeno.", klici: [], usage, razlogKonca: "konec" }));
    await nastavi(root, false);
    const off = await o.nova({ cilj: CILJ });
    assert.equal(brez(off), 0);
    assert.ok(off.sporocila[0]?.vloga === "uporabnik" && !/En primer/.test(off.sporocila[0].besedilo));
  });

  it("zaznava programerske naloge in primera (cista funkcija)", async () => {
    const m = (await import("./orkestrator.ts")) as unknown as Record<string, ((c: string, t?: string) => boolean) | undefined>;
    assert.ok(m.jeProgramerskaNaloga && m.imaPrimerVhodIzhod, "izvoza obstajata");
    assert.equal(m.jeProgramerskaNaloga(CILJ, "splosno"), true);
    assert.equal(m.jeProgramerskaNaloga("Uredi koledar.", "programiranje"), true);
    assert.equal(m.jeProgramerskaNaloga("Poišči testne podatke o vremenu.", "splosno"), false);
    assert.equal(m.imaPrimerVhodIzhod(CILJ), false);
    assert.equal(m.imaPrimerVhodIzhod("Vhod: [1,2], izhod: 3."), true);
  });
});
