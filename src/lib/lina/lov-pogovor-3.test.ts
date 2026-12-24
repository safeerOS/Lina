/**
 * »Ustavi« velja za vsak klic modela, ne samo za glavnega: priponka, koda z GitHuba, opomnik in nadaljevanje dolgega odgovora. Okno takoj pokaze
 * »Ustavljeno«, zato se po njem ne sme zapisati ne opomnik ne odgovor. Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { asistentPogovor, asistentZgodovina, BESEDILO_USTAVLJENO, ustaviPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { koledarBeri } from "./koledar.server.ts";
import { pripraviPonovitev } from "./pogovor-ponovi.server.ts";
import { pocistiIzlocitve } from "./preklop-ponudnikov.ts";

type L = { dir: string; token: string; zahteve: string[] };
type Odgovor = string | { besedilo: string; konec: string };
type Lazni = (telo: string, signal: AbortSignal | null | undefined) => Promise<Odgovor> | Odgovor;
/** Prava Lina v zacasni mapi; laziran je samo model (fetch). Napaka v `odgovori` je nedosegljiv ponudnik. */
async function vOkolju(odgovori: Lazni, delo: (l: L) => Promise<void>): Promise<void> {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-pogovor-")));
  const [dir, dom] = [path.join(koren, "d"), path.join(koren, "h")];
  await mkdir(dir);
  await mkdir(dom);
  const prej = { HOME: process.env.HOME, LINA_DATA: process.env.LINA_DATA };
  const praviFetch = globalThis.fetch;
  const zahteve: string[] = [];
  Object.assign(process.env, { HOME: dom, LINA_DATA: dir });
  pocistiIzlocitve();
  const drzi = setInterval(() => undefined, 1000);
  try {
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: true }, token, dir);
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      const telo = String(init?.body ?? "");
      zahteve.push(telo);
      const o = await odgovori(telo, init?.signal);
      const [content, finish_reason] = typeof o === "string" ? [o, "stop"] : [o.besedilo, o.konec];
      return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 });
    }) as typeof fetch;
    await delo({ dir, token, zahteve });
  } finally {
    clearInterval(drzi);
    await new Promise((r) => setTimeout(r, 150)); // povzetek v ozadju
    globalThis.fetch = praviFetch;
    for (const [k, v] of Object.entries(prej)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(koren, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
}
const besedila = (z: readonly { besedilo: string }[]) => z.map((x) => x.besedilo);
const PRVO = "Kaj je fotosinteza?", ODGOVOR = "Rastlina iz svetlobe naredi sladkor.";
const SHA = "a".repeat(40);
const API = "https://api.github.com/repos/primer/projekt";
/** Izmisljen javni repozitorij z eno datoteko (brez omrezja). */
const github = {
  imaDostop: async () => false,
  anonimno: async (url: string) => {
    const o: Record<string, unknown> = {
      [API]: { default_branch: "main", private: false },
      [`${API}/branches?per_page=100&page=1`]: [{ name: "main", commit: { sha: SHA } }],
      [`${API}/git/trees/${SHA}?recursive=1`]: { tree: [{ path: "a.ts", type: "blob", mode: "100644", size: 20, sha: "b".repeat(40) }] },
      [`https://raw.githubusercontent.com/primer/projekt/${SHA}/a.ts`]: "export const a = 1;",
    };
    return url in o ? { status: 200, telo: typeof o[url] === "string" ? (o[url] as string) : JSON.stringify(o[url]), preostalo: "59" } : { status: 404, telo: "{}", preostalo: "59" };
  },
};

/**
 * Prvo sporocilo dobi odgovor; drugo (args) lastnik ustavi, ko model dela. Model molci 1,5 s ali do prekinitve. Vrne stanje takoj po »Ustavi«
 * (ko se sporocilo konca) in kako dolgo je lastnik cakal.
 */
async function ustaviMed(l: L, model: { zacel: Promise<void> }, sporocilo: string, priponke?: unknown, odvGithub?: typeof github) {
  await asistentPogovor(PRVO, l.token, l.dir);
  const tece = asistentPogovor(sporocilo, l.token, l.dir, priponke, undefined, odvGithub);
  await model.zacel;
  assert.equal(await ustaviPogovor(l.token, l.dir), true);
  const od = Date.now();
  await tece;
  return { ms: Date.now() - od, pogovor: besedila(await asistentZgodovina(l.token, l.dir)) };
}
/** Pocasen klic modela, ki ga prepozna `kdaj`; vse drugo dobi `sicer`. */
function pocasen(kdaj: (telo: string) => boolean, odgovor: Odgovor, sicer: (telo: string) => Odgovor = () => ODGOVOR) {
  let spusti = () => undefined as void;
  const zacel = new Promise<void>((r) => { spusti = r; });
  const odgovori: Lazni = async (telo, signal) => {
    if (!kdaj(telo)) return sicer(telo);
    spusti();
    return new Promise<Odgovor>((r, ne) => {
      const t = setTimeout(() => r(odgovor), 1500);
      signal?.addEventListener("abort", () => { clearTimeout(t); ne(new DOMException("aborted", "AbortError")); });
    });
  };
  return { zacel, odgovori };
}

it("opomnik: po »Ustavi« ga ni v koledarju", async () => {
  const m = pocasen((t) => t.includes("Iz besedila lastnika razberi"), '{"vrsta":"opomnik","naslov":"pokliči dobavitelja","cas":"2027-03-01T09:00"}');
  await vOkolju(m.odgovori, async (l) => {
    const r = await ustaviMed(l, m, "Opomni me 1. marca 2027 ob 9.00, da pokličem dobavitelja.");
    assert.doesNotMatch(JSON.stringify(await koledarBeri(l.dir)), /dobavitelja/, "opomnik je zapisan, ceprav je lastnik pritisnil »Ustavi« in videl »Ustavljeno«");
    assert.equal(r.pogovor.at(-1), BESEDILO_USTAVLJENO.sl);
  });
});

it("priponka: klic se res prekine, odgovora ni, »Uredi« ne umakne prejsnje izmenjave", async () => {
  const m = pocasen((t) => t.includes("Zapisnik sestanka"), "CEL ODGOVOR O PRIPONKI");
  await vOkolju(m.odgovori, async (l) => {
    const r = await ustaviMed(l, m, "povzemi", [{ ime: "zapisnik.txt", mime: "text/plain", podatki: Buffer.from("Zapisnik sestanka: barva sten bo bela.").toString("base64") }]);
    assert.deepEqual(r.pogovor, [PRVO, ODGOVOR, "povzemi\n📎 zapisnik.txt", BESEDILO_USTAVLJENO.sl], "po »Ustavi« je model delal naprej in odgovoril");
    assert.ok(r.ms < 1000, `naslednje sporocilo bi cakalo se ${r.ms} ms (pravi model do 120 s)`);
    const p = await pripraviPonovitev(l.token, l.dir);
    assert.deepEqual([p.ok ? p.besedilo : p.razlog, p.zgodovina.length], ["priponke", 4]);
  });
});

it("koda z GitHuba: klic se prekine, v pogovoru ni »odgovora nisem mogla pripraviti«", async () => {
  const m = pocasen((t) => t.includes("export const a = 1"), "CEL ODGOVOR O KODI");
  await vOkolju(m.odgovori, async (l) => {
    const r = await ustaviMed(l, m, "Kaj dela ta koda: https://github.com/primer/projekt", undefined, github);
    assert.equal(r.pogovor.at(-1), BESEDILO_USTAVLJENO.sl);
    assert.ok(r.ms < 1000, `${r.ms} ms`);
  });
});

it("nadaljevanje predolgega odgovora: »Ustavi« ga prekine", async () => {
  const m = pocasen((t) => t.includes("Nadaljuj natanko od mesta prekinitve"), "DRUGI DEL", (t) => (t.includes("Napiši dolg esej") ? { besedilo: "PRVI DEL", konec: "length" } : ODGOVOR));
  await vOkolju(m.odgovori, async (l) => {
    const r = await ustaviMed(l, m, "Napiši dolg esej o morju.");
    assert.doesNotMatch(r.pogovor.at(-1)!, /DRUGI DEL/);
    assert.match(r.pogovor.at(-1)!, /Ustavljeno na tvojo zahtevo/);
  });
});
