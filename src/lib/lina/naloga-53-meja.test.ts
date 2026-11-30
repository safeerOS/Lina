/**
 * Naloga 53 (tocka 1): meja ponovitev in navodilo modelu sta ena stevilka (NAJVEC_PONOVITEV); zazeni_preizkuse po spremembi drevesa
 * delovne kopije steje znova. Pravi git in prava orodja Line (uredi_kodo, zazeni_preizkuse) v zacasni mapi; preizkus sam je nadomestek.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import type { KontekstOrodja, OrodjeOrkestratorja } from "./orkestrator.ts";

const AVTOR = { GIT_AUTHOR_NAME: "Safeer", GIT_AUTHOR_EMAIL: "info@safeer.si", GIT_COMMITTER_NAME: "Safeer", GIT_COMMITTER_EMAIL: "info@safeer.si" };
const g = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: { ...process.env, ...AVTOR }, encoding: "utf8" }).trim();

/** Okolje: podatki Line, dovoljena mapa, projekt v gitu in Linina delovna kopija; preizkus vsakic zapise svojo datoteko v kopijo. */
async function okolje() {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n53-")));
  const root = path.join(baza, "podatki");
  const delo = path.join(baza, "delo");
  const proj = path.join(delo, "projekt");
  await mkdir(proj, { recursive: true });
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [delo], naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", [delo]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) }));
  g(proj, "init", "-q", "-b", "main");
  await writeFile(path.join(proj, "a.ts"), "export const a = 1;\n");
  g(proj, "add", "-A");
  g(proj, "commit", "-q", "-m", "zacetek");
  let tek = 0;
  const teki: number[] = [];
  // preizkus zapise izpis s stevcem (kot posnetki): datoteka, ki jo napise sam preizkus, ni urejanje kode
  const prava = new Map(orodjaLine(root, { preizkus: async (mapa) => { tek += 1; teki.push(tek); await writeFile(path.join(mapa, "izpis-preizkusa.txt"), `tek ${tek}\n`); return { koda: 1, izpis: `FAIL tek ${tek}` }; } }).map((o) => [o.definicija.ime, o]));
  const ctx = (potrjeno: boolean): KontekstOrodja => ({ nalogaId: "o-0000000000000053", signal: new AbortController().signal, potrjeno });
  const r = await prava.get("ustvari_delovno_kopijo")!.izvedi({ izvornaPot: proj, imeKopije: "projekt-delo-1" }, ctx(true));
  assert.ok("ok" in r && r.ok, JSON.stringify(r));
  const kopija = path.join(delo, "lina-delovne-kopije", "projekt-delo-1"); // naloga 69: Linina mapa kopij
  // isti imeni kot v Lini (orkestrator loci zazeni_preizkuse po imenu); brez potrditve, da preizkus ne caka lastnika
  const ovij = (ime: string): OrodjeOrkestratorja => {
    const o = prava.get(ime)!;
    return { definicija: o.definicija, razred: "branje", izvedi: (a, k) => o.izvedi(a, { ...k, potrjeno: true }) };
  };
  return { root, kopija, teki, orodja: [ovij("uredi_kodo"), ovij("zazeni_preizkuse")] };
}

type Korak = { ime: string; argumenti: Record<string, unknown> } | null;
type Okolje = Awaited<ReturnType<typeof okolje>>;

/** Model po vrsti poklice korake (null = koncni odgovor); zadnji korak se ponavlja. */
async function potek(e: Okolje, koraki: Korak[]) {
  const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
  let i = 0;
  const o = ustvariOrkestrator(e.root, {
    oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, orodja: e.orodja,
    klicModela: async () => {
      const k = koraki[Math.min(i, koraki.length - 1)] ?? null;
      i += 1;
      return k
        ? { ok: true, besedilo: "", klici: [{ id: `x${i}`, ime: k.ime, argumenti: k.argumenti }], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "orodje" }
        : { ok: true, besedilo: "Koncano.", klici: [], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "konec" };
    },
  });
  const n = await o.nova({ cilj: "Popravi a.ts, da preizkus uspe." });
  return o.teci(n.id);
}

describe("naloga 53 (tocka 1): meja popravkov", () => {
  it("4 zaporedni teki zazeni_preizkuse z vmesnimi urejanji se ne ustavijo (vsak tek nov poskus)", async () => {
    const e = await okolje();
    const uredi = (n: number): Korak => ({ ime: "uredi_kodo", argumenti: { pot: path.join(e.kopija, "a.ts"), vrsta: "zapisi", novaVsebina: `export const a = ${n};\n` } });
    const preizkus: Korak = { ime: "zazeni_preizkuse", argumenti: { mapa: e.kopija } };
    const s = await potek(e, [uredi(2), preizkus, uredi(3), preizkus, uredi(4), preizkus, uredi(5), preizkus, null]);
    assert.notEqual(s.razlog, "ponovitev", `naloga ustavljena: ${s.odgovor}`);
    assert.equal(s.faza, "koncano");
    assert.deepEqual(e.teki, [1, 2, 3, 4], "vsi stirje teki izvedeni");
  });

  it("kontrola: enak tek brez urejanja se ustavi kot prej (izvedeni 3, cetrti ustavi nalogo), tudi ce preizkus sam pise datoteko", async () => {
    const e = await okolje();
    const s = await potek(e, [{ ime: "zazeni_preizkuse", argumenti: { mapa: e.kopija } }]);
    assert.equal(s.faza, "ustavljeno");
    assert.equal(s.razlog, "ponovitev");
    assert.equal(e.teki.length, 3);
  });

  it("navodilo in proracun uporabljata isto konstanto (brez druge stevilke poskusov)", async () => {
    const m = (await import("./orkestrator.ts")) as typeof import("./orkestrator.ts") & { NAJVEC_PONOVITEV?: number };
    assert.equal(typeof m.NAJVEC_PONOVITEV, "number", "konstanta NAJVEC_PONOVITEV je izvozena");
    assert.equal(m.PRIVZETI_PRORACUN.najvecPonovitev, m.NAJVEC_PONOVITEV);
    assert.match(m.NAVODILO_ORKESTRATORJA, new RegExp(`najvec ${m.NAJVEC_PONOVITEV}-krat`));
    assert.doesNotMatch(m.NAVODILO_ORKESTRATORJA, /\b5 poskusov\b/);
  });
});
