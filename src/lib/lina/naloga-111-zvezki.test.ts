/**
 * NALOGA-111: meritev s pravim modelom (Vertex, meritev-111/) je pokazala 90 % laznih »ni v virih« pri parafrazi in 100 % pri
 * anglesko zastavljenem vprasanju; skoraj vse je zavrnilo ze iskanje (strog prag: vsaj dva izraza in 60 % izrazov v odseku), model
 * jih ni nikoli videl. Popravek: brez strogega zadetka gre modelu do 6 odsekov BM25, ki imajo vsaj en izraz vprasanja; brez skupne
 * besede ostane »ni v virih« brez klica modela. Odgovor je v jeziku odsekov, da ga preverjalnik citatov lahko preveri.
 * Laznik modela na 127.0.0.1 (lasten streznik), kot naloga-91-zvezki.test.ts.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { navodiloVprasanja, type OdsekVira } from "./zvezki.ts";
import { dodajVir, nastaviVir, ustvariZvezek, vprasajZvezek, zadetkiZvezka, type StanjeZvezkov } from "./zvezki.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n111-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
const NASLOV = "http://127.0.0.1:3111/v1";
let zahteve: Array<{ system: string; user: string }> = [];
let odgovor = "[NI V VIRIH]";
let staroOkolje: string | undefined;

beforeEach(() => {
  staroOkolje = process.env.LINA_DATA;
  zahteve = [];
  odgovor = "[NI V VIRIH]";
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (!String(url).startsWith(NASLOV)) throw new Error(`omrezje mimo laznika: ${String(url)}`);
    const telo = JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ role: string; content: string }> };
    zahteve.push({
      system: telo.messages?.find((m) => m.role === "system")?.content ?? "",
      user: (telo.messages ?? []).filter((m) => m.role === "user").map((m) => m.content).join("\n"),
    });
    return new Response(JSON.stringify({ choices: [{ message: { content: odgovor }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
});

const ZNANJE =
  "Servis kotlov opravimo enkrat letno, najbolje jeseni pred kurilno sezono.\n\n" +
  "Garancija za popravila velja šest mesecev od dneva popravila.\n\n" +
  "Rok dobave rezervnih delov je 5 delovnih dni.";

async function pripravi(): Promise<{ dir: string; token: string; zvezek: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await shraniLastniStreznik({ naslov: NASLOV, key: "freellmapi-izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: true }, token, dir);
  const s = (await ustvariZvezek(token, "Servis Primer d.o.o.", dir)) as StanjeZvezkov;
  const zvezek = s.zvezki[0]!.id;
  await dodajVir(token, zvezek, { vrsta: "besedilo", ime: "Pogoji servisa", besedilo: ZNANJE }, dir);
  return { dir, token, zvezek };
}

const O: OdsekVira[] = ZNANJE.split("\n\n").map((besedilo, i) => ({ vir: "a", ime: "Pogoji", st: i + 1, besedilo }));

describe("NALOGA-111: iskanje brez strogega zadetka", () => {
  it("strog prag ostane (en izraz od treh ni zadetek), sprosceno iskanje najde odsek z istim izrazom", async () => {
    const q = "Kakšna je hitrost dobave paketov?";
    assert.deepEqual(await zadetkiZvezka(O, q), [], "strog prag kot prej");
    const s = await zadetkiZvezka(O, q, 6, false);
    assert.deepEqual(s.map((o) => o.st), [3]);
  });

  it("parafraza z enim skupnim izrazom: model dobi najdeni odsek in odgovori s citatom (prej »ni v virih« brez klica)", async () => {
    const { dir, token, zvezek } = await pripravi();
    odgovor = "Rok dobave rezervnih delov je 5 delovnih dni [V1].";
    const r = await vprasajZvezek(token, zvezek, "Kakšna je hitrost dobave paketov?", dir);
    assert.equal(zahteve.length, 1);
    assert.ok(zahteve[0]!.user.includes("Rok dobave rezervnih delov je 5 delovnih dni."), "odsek gre v zahtevo");
    assert.ok(!zahteve[0]!.user.includes("Garancija"), "odsek brez skupnega izraza ne gre v zahtevo");
    assert.ok("besedilo" in r && r.besedilo === "Rok dobave rezervnih delov je 5 delovnih dni. [1]", JSON.stringify(r));
  });

  it("vprasanje brez skupne besede z viri: »ni v virih« BREZ klica modela (kot naloga 91)", async () => {
    const { dir, token, zvezek } = await pripravi();
    assert.deepEqual(await vprasajZvezek(token, zvezek, "Kakšna je cena barvanja fasade?", dir), { niVVirih: true });
    assert.equal(zahteve.length, 0);
  });

  it("izmisljen odgovor na sprosceno najden odsek ne preide preverjalnika (besede vira ostanejo obvezne, brez stevilk)", async () => {
    const { dir, token, zvezek } = await pripravi();
    odgovor = "Pakete hitro pripelje zanesljiva kurirska sluzba [V1].";
    assert.deepEqual(await vprasajZvezek(token, zvezek, "Kakšna je hitrost dobave paketov?", dir), { niVVirih: true });
    assert.equal(zahteve.length, 1);
  });

  it("sprosceno iskanje ne poslje vira, ki ga Lina ne sme brati (slepi pregled 111, 3)", async () => {
    const { dir, token, zvezek } = await pripravi();
    const s = (await dodajVir(token, zvezek, { vrsta: "besedilo", ime: "Zaupno", besedilo: "Hitrost dobave paketov je zaupna: interni dogovor s prevoznikom." }, dir)) as StanjeZvezkov;
    const zaupni = s.zvezki[0]!.viri.find((v) => v.ime === "Zaupno")!.id;
    await nastaviVir(token, zvezek, zaupni, { vKontekstu: false }, dir);
    await vprasajZvezek(token, zvezek, "Kakšna je hitrost dobave paketov?", dir);
    assert.equal(zahteve.length, 1);
    assert.ok(!zahteve[0]!.user.includes("interni dogovor"), "izkljucen vir ne gre v zahtevo");
    assert.ok(zahteve[0]!.user.includes("Rok dobave"), "dovoljen vir gre");
  });
});

describe("NALOGA-111: jezik odgovora", () => {
  it("navodilo zahteva odgovor v jeziku odsekov tudi pri vprasanju v drugem jeziku", () => {
    assert.match(navodiloVprasanja("Zvezek"), /v jeziku odsekov/);
  });
});
