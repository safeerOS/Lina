/**
 * Naloga 49 (tocka 2, 29. 11. 2026): »Da, uporabi sibkejsega« - en klik = TO sporocilo s sibkejsim modelom; brez klika nic; ni »vedno«.
 * Prava vhodna tocka (asistentPogovor, asistentPogovorSibkejsi) z laznimi ponudniki (vzorec iz izbira-mozganov.test.ts, naloga 42).
 * Brez popravka (d62a523) ponudbe ni (ni polja sibkejsi, ni funkcije za klik).
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import * as pogovor from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { nastaviPonovitevZaPreizkus, pocistiDnevnikIzbire, stanjeIzbire } from "./izbira-mozganov.server.ts";
import { pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { saveBrain } from "./keys.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n49-sibkejsi-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
const ODGOVOR = "Seveda, tukaj je moj odgovor.";
let staroOkolje: string | undefined;
type Zahtevek = { gostitelj: string; model: string };
let zahtevki: Zahtevek[] = [];
let odziv: (z: Zahtevek) => Response = () => new Response("{}", { status: 200 });

function ok(gostitelj: string): Response {
  if (gostitelj === "generativelanguage.googleapis.com") return Response.json({ candidates: [{ content: { parts: [{ text: ODGOVOR }] }, finishReason: "STOP" }] });
  if (gostitelj === "api.anthropic.com") return Response.json({ type: "message", content: [{ type: "text", text: ODGOVOR }], stop_reason: "end_turn" });
  return Response.json({ choices: [{ message: { content: ODGOVOR }, finish_reason: "stop" }] });
}
const mrtevClaude = (z: Zahtevek) => (z.gostitelj === "api.anthropic.com" ? new Response('{"error":{"type":"rate_limit_error","message":"slow down"}}', { status: 429 }) : ok(z.gostitelj));

beforeEach(() => {
  staroOkolje = process.env.LINA_DATA;
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  pocistiDnevnikIzbire();
  pocistiIzlocitve();
  nastaviPonovitevZaPreizkus(0);
  zahtevki = [];
  odziv = (z) => ok(z.gostitelj);
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url instanceof Request ? url.url : url));
    const telo = JSON.parse(String(init?.body ?? "{}")) as { model?: string };
    const model = telo.model ?? decodeURIComponent(u.pathname.split("/models/")[1]?.split(":")[0] ?? "");
    if (!["generativelanguage.googleapis.com", "api.anthropic.com", "api.x.ai", "openrouter.ai"].includes(u.hostname)) throw new Error(`nepricakovan naslov ${u.hostname}`);
    const z = { gostitelj: u.hostname, model };
    zahtevki.push(z);
    return odziv(z);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
});

async function pripravi(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: "AIzaIzmisljenKljucGemini0001" }, token, dir);
  await saveBrain({ provider: "gemini", model: "gemini-3.8-flash" }, token, dir);
  await saveBrain({ provider: "claude", model: "claude-opus-5-5", key: "sk-ant-izmisljen-kljuc-claude-0001" }, token, dir);
  await saveBrain({ provider: "grok", model: "grok-4.7", key: "xai-izmisljen-kljuc-grok-0001" }, token, dir);
  zahtevki = [];
  return { dir, token };
}
const ZAHTEVNO = "Popravi napako v kodi funkcije za izvoz računov.";
type Izid = Awaited<ReturnType<typeof pogovor.asistentPogovor>> & { sibkejsi?: { id: string; model: string } };
const sibkejsiFn = (pogovor as unknown as { asistentPogovorSibkejsi?: (id: unknown, t: string | null, d?: string) => Promise<Awaited<ReturnType<typeof pogovor.asistentPogovor>>> }).asistentPogovorSibkejsi;

async function vseDatoteke(d: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) out.push(...(await vseDatoteke(p)));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

describe("naloga 49 tocka 2: »Da, uporabi sibkejsega«", () => {
  it("brez klika nic: ponudba z modelom, brez zahteve sibkejsemu; id ni v zgodovini ali na disku", async () => {
    const { dir, token } = await pripravi();
    odziv = mrtevClaude;
    const r = (await pogovor.asistentPogovor(ZAHTEVNO, token, dir)) as Izid;
    assert.equal(r.ok, false);
    assert.ok(r.sibkejsi?.id && /^[0-9a-f]{32}$/.test(r.sibkejsi.id), JSON.stringify(r.sibkejsi));
    assert.match(r.sibkejsi!.model, /Gemini|gemini/);
    assert.match(r.sporocilo, /Da, uporabi šibkejšega/);
    // NALOGA-95: prehodna napaka (429) dobi eno kratko ponovitev pri istem kljucu
    // 14. 12. 2026 (odlog): sibkejsi je preskocen, zato zadnji dejansko klicani (Claude) dobi drugo ponovitev - vsi trije so Claude
    assert.deepEqual(zahtevki.map((z) => z.gostitelj), ["api.anthropic.com", "api.anthropic.com", "api.anthropic.com"], "brez klika ni klica sibkejsemu");
    assert.ok(!JSON.stringify(r.zgodovina).includes(r.sibkejsi!.id));
    for (const p of await vseDatoteke(dir)) assert.ok(!(await readFile(p, "latin1")).includes(r.sibkejsi!.id), p);
  });

  it("en klik = to sporocilo s sibkejsim; drugi klik nic; naslednje zahtevno sporocilo spet najprej najmocnejsi (ni »vedno«)", async () => {
    const { dir, token } = await pripravi();
    odziv = mrtevClaude;
    const r = (await pogovor.asistentPogovor(ZAHTEVNO, token, dir)) as Izid;
    assert.ok(sibkejsiFn, "funkcija za klik obstaja");
    const nastavitvePrej = await stanjeIzbire(token, dir);
    await assert.rejects(sibkejsiFn!(r.sibkejsi!.id, "napacen-zeton", dir), "samo lastnik");
    zahtevki = [];
    const k = await sibkejsiFn!(r.sibkejsi!.id, token, dir);
    assert.equal(k.ok, true, k.sporocilo);
    assert.deepEqual(zahtevki.map((z) => z.gostitelj), ["generativelanguage.googleapis.com"], "samo sibkejsi, en klic");
    const zadnja = k.zgodovina.at(-1)!;
    assert.equal(zadnja.vloga, "lina");
    assert.equal(zadnja.mozgani?.ponudnik, "gemini");
    assert.equal(k.zgodovina.at(-2)?.besedilo, ZAHTEVNO, "odgovor na TO sporocilo (besedilo iz ponudbe, ne od odjemalca)");
    zahtevki = [];
    const drugic = await sibkejsiFn!(r.sibkejsi!.id, token, dir);
    assert.equal(drugic.ok, false);
    assert.match(drugic.sporocilo, /potekla ali je že porabljena/);
    assert.deepEqual(zahtevki, [], "porabljena ponudba ne klice modela");
    const po = await stanjeIzbire(token, dir);
    assert.deepEqual({ samodejno: po.samodejno, prvi: po.prvi }, { samodejno: nastavitvePrej.samodejno, prvi: nastavitvePrej.prvi }, "nastavitve se ne spremenijo");
    zahtevki = [];
    const naslednje = (await pogovor.asistentPogovor(ZAHTEVNO, token, dir)) as Izid;
    assert.equal(naslednje.ok, false);
    assert.equal(zahtevki[0]?.gostitelj, "api.anthropic.com", "naslednje sporocilo spet najmocnejsi");
    assert.ok(!zahtevki.some((z) => z.gostitelj === "generativelanguage.googleapis.com"), "brez novega klika ni sibkejsega");
  });

  it("slepi pregled #1: kratka potrditev (»ok«, »da«) ne dobi ponudbe - klik ne bi smel ponoviti potrditve", async () => {
    const { dir, token } = await pripravi();
    // lastnik za preproste naloge izbere najmocnejsi model: brez nadomestka iste moci bi sicer nastala ponudba sibkejsega
    const { nastaviIzbiroMozganov } = await import("./izbira-mozganov.server.ts");
    await nastaviIzbiroMozganov({ stopnja: "preprosto", prvi: "claude|claude-opus-5-5" }, token, dir);
    odziv = mrtevClaude;
    const kontrola = (await pogovor.asistentPogovor("Kako si?", token, dir)) as Izid;
    assert.ok(kontrola.sibkejsi, "kontrola: navadno kratko sporocilo dobi ponudbo");
    for (const b of ["ok", "da"]) {
      const r = (await pogovor.asistentPogovor(b, token, dir)) as Izid;
      assert.equal(r.ok, false, b);
      assert.equal(r.sibkejsi, undefined, b);
    }
  });

  it("krog 2 #3: ponovitev s sibkejsim ne izvede bliznjic kode (»shrani« ne shrani predloga paketa, ki je nastal medtem)", async () => {
    const { dir, token } = await pripravi();
    const { nastaviIzbiroMozganov } = await import("./izbira-mozganov.server.ts");
    await nastaviIzbiroMozganov({ stopnja: "preprosto", prvi: "claude|claude-opus-5-5" }, token, dir);
    odziv = mrtevClaude;
    // »shrani« ni kratka potrditev pogovora (potrditevVPogovoru), zato dobi ponudbo; paket ga sprejme kot »da«
    const r = (await pogovor.asistentPogovor("shrani", token, dir)) as Izid;
    assert.ok(r.sibkejsi, "kontrola: ponudba nastane");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(path.join(dir, "paket-predlog.json"), JSON.stringify({ mesto: "pri sosedu", do: "", cas: Date.now() }));
    const k = await sibkejsiFn!(r.sibkejsi!.id, token, dir);
    assert.equal(k.ok, true, k.sporocilo);
    const { loadPravila } = await import("./pravila.server.ts");
    assert.ok(!(await loadPravila(dir)).paketNavodilo, "predlog paketa NI shranjen s ponovitvijo");
  });

  it("neznan ali izmisljen id ne naredi nicesar", async () => {
    const { dir, token } = await pripravi();
    assert.ok(sibkejsiFn);
    for (const id of ["0".repeat(32), "", null, { id: "x" }]) {
      const r = await sibkejsiFn!(id, token, dir);
      assert.equal(r.ok, false);
    }
    assert.deepEqual(zahtevki, []);
  });
});
