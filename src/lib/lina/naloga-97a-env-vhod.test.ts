/**
 * NALOGA-97a, tocka 4 (zunanji pregled 2): stikalo okolja LINA_TEST_VHOD_BREZ_PREVERBE je v izdelku sprejelo VSAKO
 * nepodpisano zahtevo z veljavno obliko CallSid, brez vprasanja Twiliu. Okolje se v produkcijski kodi sprejema ne sme brati.
 * Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { savePravila } from "./pravila.server.ts";
import { pozabiSprejemKlicev, sprejetKlicVeljaven } from "./twilio-sprejem.server.ts";
import { povezi, type ZahtevaTwilio } from "./twilio-racun.server.ts";

const KLIC = `CA${"e".repeat(32)}`;
const temps: string[] = [];

afterEach(async () => {
  pozabiSprejemKlicev();
  delete process.env.LINA_TEST_VHOD_BREZ_PREVERBE;
  while (temps.length) await rm(temps.pop() as string, { recursive: true, force: true });
});

async function pripravi(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-97a-env-"));
  temps.push(dir);
  const token = await setupOwner("dolgo-geslo-za-preizkus-9", dir, { address: "127.0.0.1" });
  await povezi(token, { sid: `AC${"a".repeat(32)}`, kljucSid: `SK${"b".repeat(32)}`, skrivnost: "tajna-skrivnost-api-kljuca-12345" }, dir, async () => ({ status: 200, json: {} }));
  await savePravila({ javniNaslov: "https://lina.primer" }, token, dir);
  return dir;
}

describe("NALOGA-97a/4: brez obvoda sprejema prek okolja", () => {
  it("LINA_TEST_VHOD_BREZ_PREVERBE=1 ne sprejme klica, ki ga Twilio ne pozna (404)", async () => {
    const dir = await pripravi();
    process.env.LINA_TEST_VHOD_BREZ_PREVERBE = "1";
    const vprasanja: string[] = [];
    const twilio: ZahtevaTwilio = async (url) => {
      vprasanja.push(url);
      return { status: 404, json: { message: "not found" } };
    };
    assert.equal(await sprejetKlicVeljaven(KLIC, dir, twilio, Date.now(), { od: "+38640123456", za: "+12025550100" }), false);
    assert.ok(vprasanja.some((u) => u.includes(`/Calls/${KLIC}.json`)), "Twilio mora biti vprasan tudi ob nastavljenem okolju");
  });

  it("produkcijska koda sprejema ne bere tega okolja (izvorna koda)", async () => {
    for (const ime of ["./twilio-sprejem.server.ts", "./twilio-preizkus.server.ts", "./voice.server.ts"]) {
      const koda = await readFile(new URL(ime, import.meta.url), "utf8");
      assert.doesNotMatch(koda, /LINA_TEST_VHOD_BREZ_PREVERBE/, ime);
    }
  });
});
