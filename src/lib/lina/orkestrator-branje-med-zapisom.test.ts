// Branje stanja med tekom naloge: datoteka, prebrana tik pred novim zapisom, ni »vrnjena kopija" (naloga 49 je obcasno padla z null).
// velik izid orodja: datoteka stanja je velika, branje traja dlje in okno med odprtjem in preverbo razlicice je sirse
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import type { KlicOrodja, RezultatOrodij } from "./providers.ts";

const klic = (ime: string, argumenti: Record<string, unknown> = {}): KlicOrodja => ({ id: "x", ime, argumenti });
const odg = (klici: KlicOrodja[], besedilo = ""): RezultatOrodij => ({ ok: true, besedilo, klici, usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: klici.length ? "orodje" : "konec" });
const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, razlogKonca: async () => null } as const;
const beri: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "beri", opis: "beri", parametri: { type: "object", properties: { pot: { type: "string" } } } }, izvedi: async () => ({ ok: true, rezultat: "vrstica besedila\n".repeat(3000) }) };

describe("orkestrator: branje med zapisom", () => {
  it("preberi med tekom naloge nikoli ne vrne null (zastarela prebrana kopija se prebere znova)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-bmz-"));
    let k = 0;
    // vsak korak drug argument: ni ponovitve istega klica, naloga naredi veliko zapisov
    const f: KlicModela = async () => (++k <= 60 ? odg([klic("beri", { pot: `a${k}` })]) : odg([], "Konec."));
    const o = ustvariOrkestrator(root, { ...brez, klicModela: f, orodja: [beri] });
    const n = await o.nova({ cilj: "Preberi veliko datotek." });
    let konec = false;
    const tek = o.teci(n.id).finally(() => { konec = true; });
    let branj = 0;
    const prazna: number[] = [];
    // vec hkratnih branj: vsaj eno se zacne tik pred zapisom in konca preverjanje podpisa po njem
    while (!konec) {
      const r = await Promise.all(Array.from({ length: 8 }, () => o.preberi(n.id)));
      for (const s of r) { branj += 1; if (s === null) prazna.push(branj); }
    }
    await tek;
    assert.ok(branj > 20, `premalo branj med tekom (${branj})`);
    assert.deepEqual(prazna, [], `preberi je med tekom vrnil null pri branjih ${prazna.join(", ")} od ${branj}`);
    // veliki izidi lahko dosezejo proracun zetonov (ustavljeno); pomembno je, da je koncno stanje berljivo
    assert.ok(["koncano", "ustavljeno"].includes((await o.preberi(n.id))?.faza ?? ""));
  });
});
