/**
 * Naloga 53 (tocka 2): najprej preizkus, nato koda. Stikalo najprejPreizkus (privzeto vklopljeno): pri nalogi, ki je urejala kodo v
 * delovni kopiji, je »narejeno« dovoljeno sele, ko je ISTA naloga pred uspehom pokazala padec ISTEGA preizkusa. Pravi git, prava orodja
 * Line (uredi_kodo, zazeni_preizkuse) in privzeti razlog konca orkestratorja; nadomestek je samo izid preizkusa.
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

/** Izidi preizkusa po vrsti (zadnji se ponavlja). */
async function okolje(kode: number[]) {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n53p-")));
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
  const prava = new Map(orodjaLine(root, { preizkus: async () => { const koda = kode[Math.min(tek++, kode.length - 1)]!; return { koda, izpis: koda ? "# fail 1" : "# pass 1" }; } }).map((o) => [o.definicija.ime, o]));
  const ctx = (nalogaId: string): KontekstOrodja => ({ nalogaId, signal: new AbortController().signal, potrjeno: true });
  const r = await prava.get("ustvari_delovno_kopijo")!.izvedi({ izvornaPot: proj, imeKopije: "projekt-delo-1" }, ctx("o-00000000000000aa"));
  assert.ok("ok" in r && r.ok, JSON.stringify(r));
  const kopija = path.join(delo, "lina-delovne-kopije", "projekt-delo-1"); // naloga 69: Linina mapa kopij
  const ovij = (ime: string): OrodjeOrkestratorja => {
    const o = prava.get(ime)!;
    return { definicija: o.definicija, razred: "branje", izvedi: (a, k) => o.izvedi(a, { ...k, potrjeno: true }) };
  };
  /** Neposreden klic orodja (brez orkestratorja) za dano nalogo. */
  const klic = async (ime: string, a: Record<string, unknown>, nalogaId: string) => {
    const x = await prava.get(ime)!.izvedi(a, ctx(nalogaId));
    assert.ok("ok" in x && x.ok, JSON.stringify(x));
  };
  return { root, kopija, klic, orodja: [ovij("uredi_kodo"), ovij("zazeni_preizkuse")] };
}
type Okolje = Awaited<ReturnType<typeof okolje>>;
type Korak = { ime: string; argumenti: Record<string, unknown> } | null;

const uredi = (e: Okolje, dat: string, vsebina: string): Korak => ({ ime: "uredi_kodo", argumenti: { pot: path.join(e.kopija, dat), vrsta: "zapisi", novaVsebina: vsebina } });
const preizkus = (e: Okolje): Korak => ({ ime: "zazeni_preizkuse", argumenti: { mapa: e.kopija } });

/** Zanka s privzetim razlogom konca (razvojni tok + stikalo iz nastavitev); model po vrsti klice korake, null = koncni odgovor. */
async function potek(e: Okolje, koraki: Korak[]) {
  const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
  let i = 0;
  const o = ustvariOrkestrator(e.root, {
    oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, orodja: e.orodja,
    klicModela: async () => {
      const k = koraki[Math.min(i, koraki.length - 1)] ?? null;
      i += 1;
      return k
        ? { ok: true, besedilo: "", klici: [{ id: `x${i}`, ime: k.ime, argumenti: k.argumenti }], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "orodje" }
        : { ok: true, besedilo: "Narejeno.", klici: [], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "konec" };
    },
  });
  const n = await o.nova({ cilj: "Dodaj funkcijo b v a.ts." });
  return { prvo: n.sporocila[0], s: await o.teci(n.id) };
}

/** Streznisko dejanje stikala; na drevesu brez stikala nadomestek (rdeci tek: preizkus pade na trditvi, ne na uvozu). */
async function nastavi(root: string, vklop: boolean) {
  const m = (await import("./orkestrator.server.ts")) as Record<string, unknown>;
  const f = m.nastaviPraviloProgramiranja as ((p: unknown, v: unknown, d?: string) => Promise<boolean>) | undefined;
  if (f) assert.equal(await f("najprejPreizkus", vklop, root), vklop);
}

describe("naloga 53 (tocka 2): najprej preizkus, nato koda", () => {
  it("stikalo vklopljeno (privzeto): urejanje + samo uspel preizkus = NI narejeno, razlog pove »najprej preizkus«", async () => {
    const e = await okolje([0]);
    const { s, prvo } = await potek(e, [uredi(e, "a.ts", "export const a = 2;\nexport const b = 3;\n"), preizkus(e), null]);
    assert.equal(s.faza, "koncano");
    assert.equal(s.razlog, "neuspeh", s.odgovor ?? "");
    assert.match(s.odgovor ?? "", /^NI NAREJENO: Najprej preizkus/);
    const { NAVODILO_NAJPREJ_PREIZKUS } = (await import("./orkestrator.ts")) as unknown as Record<string, string | undefined>;
    assert.ok(NAVODILO_NAJPREJ_PREIZKUS && prvo?.vloga === "uporabnik" && prvo.besedilo.includes(NAVODILO_NAJPREJ_PREIZKUS), "navodilo v prvem sporocilu naloge");
  });

  it("stikalo vklopljeno: preizkus pade, koda se popravi, isti preizkus uspe = narejeno", async () => {
    const e = await okolje([1, 0]);
    const { s } = await potek(e, [
      uredi(e, "a.test.ts", "import { b } from './a.ts';\n"), preizkus(e),
      uredi(e, "a.ts", "export const a = 1;\nexport const b = 3;\n"), preizkus(e), null,
    ]);
    assert.equal(s.faza, "koncano");
    assert.equal(s.razlog, null, s.odgovor ?? "");
    assert.equal(s.odgovor, "Narejeno.");
  });

  it("stikalo izklopljeno (streznisko dejanje): isti potek brez padca je narejeno, navodila ni", async () => {
    const e = await okolje([0]);
    await nastavi(e.root, false);
    const { s, prvo } = await potek(e, [uredi(e, "a.ts", "export const a = 2;\n"), preizkus(e), null]);
    assert.equal(s.razlog, null, s.odgovor ?? "");
    assert.equal(s.odgovor, "Narejeno.");
    assert.ok(prvo?.vloga === "uporabnik" && !/Najprej preizkus/.test(prvo.besedilo));
  });

  it("padec druge naloge ali drugega ukaza ne steje; zapis brez naloge ne steje", async () => {
    const e = await okolje([1, 1, 0]);
    const r = (await import("./razvojni-tok.server.ts")) as typeof import("./razvojni-tok.server.ts");
    const A = "o-000000000000a001";
    const B = "o-000000000000b002";
    // naloga B pokaze padec, naloga A uredi in preizkus uspe: za A to ni »najprej preizkus«
    await e.klic("zazeni_preizkuse", { mapa: e.kopija }, B);
    await e.klic("uredi_kodo", { pot: path.join(e.kopija, "a.ts"), vrsta: "zapisi", novaVsebina: "export const a = 5;\n" }, A);
    await e.klic("zazeni_preizkuse", { mapa: e.kopija, ukaz: "npm run test:enota" }, A);
    await e.klic("zazeni_preizkuse", { mapa: e.kopija }, A);
    const razlog = await r.razlogProtiKoncu(e.root, A, undefined, { najprejPreizkus: true });
    assert.match(razlog ?? "", /Najprej preizkus/, "padec drugega ukaza in druge naloge ne steje");
    assert.equal(await r.razlogProtiKoncu(e.root, A, undefined, { najprejPreizkus: false }), null, "izklopljeno: kot prej");
  });
});
