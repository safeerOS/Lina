/**
 * NALOGA-97a, tocka 2 (zunanji pregled 2): fromUjema je vrnil true, ce From v zahtevi ali v Twilio ni bil E.164. Poznavalec
 * CallSid in To je zato z From=anonymous (ali poljubnim nizom) dobil sprejem za klic, ki ga je Twilio vodil s pravo stevilko.
 * Zdaj: From mora biti enak tistemu, ki ga Twilio vrne za ta klic, in biti E.164 ali beseda za prikrito stevilko.
 * Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { savePravila } from "./pravila.server.ts";
import { pozabiSprejemKlicev, sprejetKlicVeljaven, ugasniTestnoOknoSprejema, vklopiTestnoOknoSprejema } from "./twilio-sprejem.server.ts";
import { povezi, type ZahtevaTwilio } from "./twilio-racun.server.ts";

const KLIC = `CA${"e".repeat(32)}`;
const ZA = "+12025550100";
const NASLOV = "https://lina.primer/api/voice/incoming";
const temps: string[] = [];

afterEach(async () => {
  pozabiSprejemKlicev();
  while (temps.length) await rm(temps.pop() as string, { recursive: true, force: true });
});

async function pripravi(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-97a-from-"));
  temps.push(dir);
  const token = await setupOwner("dolgo-geslo-za-preizkus-9", dir, { address: "127.0.0.1" });
  await povezi(token, { sid: `AC${"a".repeat(32)}`, kljucSid: `SK${"b".repeat(32)}`, skrivnost: "tajna-skrivnost-api-kljuca-12345" }, dir, async () => ({ status: 200, json: {} }));
  await savePravila({ javniNaslov: "https://lina.primer" }, token, dir);
  return dir;
}

/** Twilio: vhodni klic v teku na naso stevilko (ta kaze na Linin naslov); from je, kar Twilio vodi za klic. */
function twilio(fromTwilio: unknown): ZahtevaTwilio {
  return async (url, init) => {
    if (init.method === "GET" && /\/Calls\/CA[0-9a-f]{32}\.json$/.test(url)) {
      return { status: 200, json: { sid: KLIC, direction: "inbound", from: fromTwilio, to: ZA, status: "in-progress" } };
    }
    if (init.method === "GET" && url.includes("/IncomingPhoneNumbers.json")) {
      return { status: 200, json: { incoming_phone_numbers: [{ phone_number: ZA, voice_url: NASLOV }] } };
    }
    return { status: 200, json: {} };
  };
}

const sprejet = async (fromTwilio: unknown, fromZahteve: string): Promise<boolean> => {
  pozabiSprejemKlicev();
  return sprejetKlicVeljaven(KLIC, await pripravi(), twilio(fromTwilio), Date.now(), { od: fromZahteve, za: ZA });
};

describe("NALOGA-97a/2: From mora ustrezati klicu v Twilio", () => {
  it("enaka E.164 stevilka je sprejeta (zakonit klic)", async () => {
    assert.equal(await sprejet("+38640123456", "+38640123456"), true);
  });

  it("prikrita stevilka, ki jo Twilio vodi enako, je sprejeta (lastnik 12. 11.: klicatelj je lahko tudi prikrit)", async () => {
    assert.equal(await sprejet("anonymous", "anonymous"), true);
    assert.equal(await sprejet("+266696687", "+266696687"), true);
  });

  it("ponarejen From pri pravi stevilki v Twilio je zavrnjen", async () => {
    for (const lazni of ["anonymous", "", "abc", "Restricted", "+38640999999", "38640123456"]) {
      assert.equal(await sprejet("+38640123456", lazni), false, JSON.stringify(lazni));
    }
  });

  it("From v zahtevi, ki ni E.164 niti prikrita stevilka, je zavrnjen tudi ob enakosti", async () => {
    for (const nic of ["", "abc", "client:napadalec", "sip:x@y"]) {
      assert.equal(await sprejet(nic, nic), false, JSON.stringify(nic));
    }
  });

  it("Twilio brez from ali z ne-nizom je zavrnitev", async () => {
    for (const v of [undefined, null, 38640123456, { a: 1 }]) {
      assert.equal(await sprejet(v, "+38640123456"), false, String(v));
    }
  });

  it("prikrita stevilka v Twilio in E.164 v zahtevi je zavrnjena", async () => {
    assert.equal(await sprejet("anonymous", "+38640123456"), false);
  });
  it("CodeRabbit: webhook »anonymous« in API »+266696687« (ali obratno) je ista prikrita stevilka, sprejeta", async () => {
    assert.equal(await sprejet("+266696687", "anonymous"), true);
    assert.equal(await sprejet("anonymous", "+266696687"), true);
    assert.equal(await sprejet("+38640123456", "+266696687"), false);
  });

  it("CodeRabbit: preverba, ki je stekla pred ponovnim vklopom okna, ne veze novega okna", async () => {
    pozabiSprejemKlicev();
    const dir = await pripravi();
    vklopiTestnoOknoSprejema();
    let sprosti: () => void = () => {};
    const vrata = new Promise<void>((r) => { sprosti = r; });
    const zahteva: ZahtevaTwilio = async (url, init) => {
      if (init.method === "GET" && /\/Calls\/CA[0-9a-f]{32}\.json$/.test(url)) {
        await vrata;
        return { status: 200, json: { sid: KLIC, direction: "inbound", from: "+38640123456", to: ZA, status: "in-progress" } };
      }
      return { status: 200, json: { incoming_phone_numbers: [] } };
    };
    const p = sprejetKlicVeljaven(KLIC, dir, zahteva, Date.now(), { od: "+38640123456", za: ZA });
    vklopiTestnoOknoSprejema();
    sprosti();
    assert.equal(await p, false);
    ugasniTestnoOknoSprejema();
  });
});
