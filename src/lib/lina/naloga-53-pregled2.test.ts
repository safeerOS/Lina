/**
 * Naloga 53: drugi krog slepega pregleda (V1 blok kode, S1 glagol brez vrednosti, S2 sibki dokazi, S3 padec okolja, S6 dokaz ocene,
 * N1 enojni narekovaji, N2 stavek za oznako, N4 razred). Vsak preizkus brez popravka pade.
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

const OZNAKA = "[NEPREVERJENO: ni izpisa iz teka v tej nalogi]";
const usage = { vhod: 1, izhod: 1, predpomnjeni: 0 };
const CILJ = "Napiši funkcijo vsota, ki sešteje seznam števil.";
const USPEH = "Preizkusi uspesno opravljeni (koda 0, ukaz: test):\nok 1 - returns 7\n1..1\nvsota = 6\n# pass 1";

async function oznaci(o: string, i: string[]): Promise<string> {
  const m = (await import("./orkestrator.ts")) as unknown as { oznaciNepreverjeneIzide: (o: string, i: string[]) => string };
  return m.oznaciNepreverjeneIzide(o, i);
}

describe("naloga 53: drugi krog slepega pregleda", () => {
  it("V1 trditev v bloku ``` se preveri", async () => {
    assert.equal(await oznaci("```\nvrne 99\n```", [USPEH]), `\`\`\`\nvrne 99 ${OZNAKA}\n\`\`\``);
  });

  it("S1 glagol brez vrednosti (vrednost v naslednji vrstici, prazen seznam) ni preverljiv", async () => {
    assert.equal(await oznaci("Funkcija vrne:\n7", [USPEH]), `Funkcija vrne: ${OZNAKA}\n7`);
    assert.equal(await oznaci("Funkcija vrne [].", [USPEH]), `Funkcija vrne []. ${OZNAKA}`);
  });

  it("S2 ime preizkusa in nacrt TAP nista dokaz; stevilo samo kot celota; kontrola: vrednost iz izpisa ostane", async () => {
    assert.equal(await oznaci("Funkcija vrne 7.", [USPEH]), `Funkcija vrne 7. ${OZNAKA}`, "ime preizkusa »returns 7«");
    assert.equal(await oznaci("Preizkus vrne 1.", [USPEH]), `Preizkus vrne 1. ${OZNAKA}`, "nacrt 1..1");
    const u = (t: string) => `Preizkusi uspesno opravljeni (koda 0):\n${t}`;
    assert.equal(await oznaci("Funkcija vrne 7.", [u("x 7.5")]), `Funkcija vrne 7. ${OZNAKA}`);
    assert.equal(await oznaci("Funkcija vrne 7.", [u("x -7")]), `Funkcija vrne 7. ${OZNAKA}`);
    assert.equal(await oznaci("Funkcija vrne 1,5.", [u("11,50")]), `Funkcija vrne 1,5. ${OZNAKA}`);
    assert.equal(await oznaci("Funkcija vrne 1,5.", [u("x 1,5 y")]), "Funkcija vrne 1,5.");
    assert.equal(await oznaci("Funkcija vrne 6.", [USPEH]), "Funkcija vrne 6.");
  });

  it("S2 izpis padlega teka ni dokaz (zanka)", async () => {
    const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
    const root = await mkdtemp(path.join(os.tmpdir(), "lina-n53-k2-"));
    const t: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "zazeni_preizkuse", opis: "t", parametri: { type: "object", properties: { mapa: { type: "string" } } } }, izvedi: async () => ({ ok: true, rezultat: "Preizkusi niso uspeli (koda 1, ukaz: test):\nexpected 7, got 8" }) };
    let i = 0;
    const o = ustvariOrkestrator(root, {
      oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, orodja: [t],
      klicModela: async () => (++i === 1
        ? { ok: true, besedilo: "", klici: [{ id: "a", ime: "zazeni_preizkuse", argumenti: { mapa: "/x" } }], usage, razlogKonca: "orodje" }
        : { ok: true, besedilo: "Funkcija vrne 7.", klici: [], usage, razlogKonca: "konec" }),
    });
    const n = await o.nova({ cilj: CILJ });
    assert.equal((await o.teci(n.id)).odgovor, `Funkcija vrne 7. ${OZNAKA}`);
  });

  it("S6 dokaz ocene se najde v porocilu z oznako (brez dodatnega kroga samopregleda)", async () => {
    const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
    const root = await mkdtemp(path.join(os.tmpdir(), "lina-n53-k2o-"));
    let klici = 0;
    const o = ustvariOrkestrator(root, {
      ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, orodja: [],
      oceni: async (_c, b) => ({ ovira: "dosezeno", dokaz: b }),
      klicModela: async () => (klici++, { ok: true, besedilo: "Funkcija vrne 5.", klici: [], usage, razlogKonca: "konec" }),
    });
    const n = await o.nova({ cilj: CILJ });
    const s = await o.teci(n.id);
    assert.equal(klici, 1, "en klic modela");
    assert.equal(s.razlog, "dosezeno");
  });

  it("N1 enojni narekovaji (angleske okrajsave) niso vrednost; N2 stavek za oznako se preveri; N4 »razred Stack« je programiranje", async () => {
    const u = "Preizkusi uspesno opravljeni (koda 0):\n5";
    assert.equal(await oznaci("It returns 5, it's fine and can't fail.", [u]), "It returns 5, it's fine and can't fail.");
    assert.equal(await oznaci(`A vrne 5. ${OZNAKA} B vrne 9.`, [u]), `A vrne 5. ${OZNAKA} B vrne 9. ${OZNAKA}`);
    const m = (await import("./orkestrator.ts")) as unknown as Record<string, (c: string, t: string) => boolean>;
    assert.equal(m.jeProgramerskaNaloga("Napiši razred Stack s push in pop.", "splosno"), true);
    assert.equal(m.jeProgramerskaNaloga("Pripravi seznam za razred 3.b.", "splosno"), false);
  });

  it("S3 padec okolja (koda 127) ni padec preizkusa za »najprej preizkus«", async () => {
    const AVTOR = { GIT_AUTHOR_NAME: "Safeer", GIT_AUTHOR_EMAIL: "info@safeer.si", GIT_COMMITTER_NAME: "Safeer", GIT_COMMITTER_EMAIL: "info@safeer.si" };
    const g = (cwd: string, ...a: string[]) => execFileSync("git", ["-C", cwd, ...a], { env: { ...process.env, ...AVTOR }, encoding: "utf8" });
    const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n53-k2s3-")));
    const root = path.join(baza, "podatki");
    const delo = path.join(baza, "delo");
    const proj = path.join(delo, "projekt");
    await mkdir(proj, { recursive: true });
    await mkdir(root, { recursive: true });
    await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [delo], naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", [delo]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) }));
    g(proj, "init", "-q", "-b", "main");
    await writeFile(path.join(proj, "a.ts"), "export const a = 1;\n");
    g(proj, "add", "-A");
    g(proj, "commit", "-q", "-m", "z");
    const kode = [127, 0];
    let t = 0;
    const or = new Map(orodjaLine(root, { preizkus: async () => ({ koda: kode[Math.min(t++, 1)]!, izpis: "x" }) }).map((x) => [x.definicija.ime, x]));
    const N = "o-000000000000c004";
    const ctx: KontekstOrodja = { nalogaId: N, signal: new AbortController().signal, potrjeno: true };
    const ok = async (ime: string, a: Record<string, unknown>) => { const r = await or.get(ime)!.izvedi(a, ctx); assert.ok("ok" in r && r.ok, JSON.stringify(r)); };
    await ok("ustvari_delovno_kopijo", { izvornaPot: proj, imeKopije: "k" });
    const k = path.join(delo, "lina-delovne-kopije", "k"); // naloga 69: Linina mapa kopij
    await ok("zazeni_preizkuse", { mapa: k });
    await ok("uredi_kodo", { pot: path.join(k, "a.ts"), vrsta: "zapisi", novaVsebina: "export const a = 2;\n" });
    await ok("zazeni_preizkuse", { mapa: k });
    const r = await import("./razvojni-tok.server.ts");
    assert.match((await r.razlogProtiKoncu(root, N, undefined, { najprejPreizkus: true })) ?? "", /Najprej preizkus/);
  });
});
