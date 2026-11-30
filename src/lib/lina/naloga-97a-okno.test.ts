/**
 * NALOGA-97a, tocka 3 (zunanji pregled 2): 30-minutno testno okno (racun brez stevilke) je sprejelo VSAK vhodni klic, ki ga
 * je Twilio potrdil, in vezava From/To je zivela samo v seznamu sprejetih (ta se izprazni ob 500 zapisih ali po roku).
 * Zdaj: okno sprejme en klic; njegov CallSid, From in To so vezani v stanju okna do ugasnitve ali ponovnega vklopa.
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

const PRVI = `CA${"1".repeat(32)}`;
const DRUGI = `CA${"2".repeat(32)}`;
const OD = "+38640123456";
const ZA = "+12025550100";
const temps: string[] = [];

afterEach(async () => {
  pozabiSprejemKlicev();
  ugasniTestnoOknoSprejema();
  while (temps.length) await rm(temps.pop() as string, { recursive: true, force: true });
});

async function pripravi(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-97a-okno-"));
  temps.push(dir);
  const token = await setupOwner("dolgo-geslo-za-preizkus-9", dir, { address: "127.0.0.1" });
  await povezi(token, { sid: `AC${"a".repeat(32)}`, kljucSid: `SK${"b".repeat(32)}`, skrivnost: "tajna-skrivnost-api-kljuca-12345" }, dir, async () => ({ status: 200, json: {} }));
  await savePravila({ javniNaslov: "https://lina.primer" }, token, dir);
  return dir;
}

/** Twilio: racun brez stevilk; vsak vprasani CallSid je vhoden klic v teku z danim from/to. */
function twilio(klici: Record<string, { from: string; to: string; status?: string }>): ZahtevaTwilio {
  return async (url, init) => {
    const sid = url.match(/\/Calls\/(CA[0-9a-f]{32})\.json$/)?.[1];
    if (init.method === "GET" && sid) {
      const k = klici[sid];
      return k ? { status: 200, json: { sid, direction: "inbound", from: k.from, to: k.to, status: k.status ?? "in-progress" } } : { status: 404, json: {} };
    }
    if (init.method === "GET" && url.includes("/IncomingPhoneNumbers.json")) return { status: 200, json: { incoming_phone_numbers: [] } };
    return { status: 200, json: {} };
  };
}

describe("NALOGA-97a/3: testno okno sprejme en klic in ga veze", () => {
  it("drug klic v istem oknu je zavrnjen, prvi pa ostane sprejet tudi ob ponovni preverbi", async () => {
    const dir = await pripravi();
    const t = twilio({ [PRVI]: { from: OD, to: ZA }, [DRUGI]: { from: "+38641000000", to: ZA } });
    const zdaj = 1_000_000;
    vklopiTestnoOknoSprejema(zdaj);
    assert.equal(await sprejetKlicVeljaven(PRVI, dir, t, zdaj, { od: OD, za: ZA }), true);
    assert.equal(await sprejetKlicVeljaven(DRUGI, dir, t, zdaj + 1000, { od: "+38641000000", za: ZA }), false);
    // po roku preverbe (30 s) gre prvi klic znova k Twilio in ostane sprejet
    assert.equal(await sprejetKlicVeljaven(PRVI, dir, t, zdaj + 60_000, { od: OD, za: ZA }), true);
  });

  it("vezava From/To okna drzi tudi, ko seznam sprejetih izgine (poznavalec CallSid ne zamenja From)", async () => {
    const dir = await pripravi();
    let fromTwilio = OD;
    const t: ZahtevaTwilio = (url, init) => twilio({ [PRVI]: { from: fromTwilio, to: ZA } })(url, init);
    const zdaj = 2_000_000;
    vklopiTestnoOknoSprejema(zdaj);
    assert.equal(await sprejetKlicVeljaven(PRVI, dir, t, zdaj, { od: OD, za: ZA }), true);
    pozabiSprejemKlicev(); // enako kot izpraznitev seznama ob 500 zapisih ali po roku klica
    fromTwilio = "anonymous";
    assert.equal(await sprejetKlicVeljaven(PRVI, dir, t, zdaj + 1000, { od: "anonymous", za: ZA }), false);
  });

  it("zavrnjen poskus ne porabi okna", async () => {
    const dir = await pripravi();
    const t = twilio({ [PRVI]: { from: OD, to: ZA, status: "completed" }, [DRUGI]: { from: OD, to: ZA } });
    const zdaj = 3_000_000;
    vklopiTestnoOknoSprejema(zdaj);
    assert.equal(await sprejetKlicVeljaven(PRVI, dir, t, zdaj, { od: OD, za: ZA }), false);
    assert.equal(await sprejetKlicVeljaven(DRUGI, dir, t, zdaj + 1000, { od: OD, za: ZA }), true);
  });

  it("klic, sprejet tik pred iztekom okna, ostane sprejet ob preverbi po izteku; nov klic po izteku ne", async () => {
    const dir = await pripravi();
    const t = twilio({ [PRVI]: { from: OD, to: ZA }, [DRUGI]: { from: OD, to: ZA } });
    const zdaj = 5_000_000;
    vklopiTestnoOknoSprejema(zdaj);
    const pozno = zdaj + 30 * 60_000 - 10_000;
    assert.equal(await sprejetKlicVeljaven(PRVI, dir, t, pozno, { od: OD, za: ZA }), true);
    assert.equal(await sprejetKlicVeljaven(PRVI, dir, t, pozno + 40_000, { od: OD, za: ZA }), true, "pogovor se ne sme prekiniti");
    assert.equal(await sprejetKlicVeljaven(DRUGI, dir, t, pozno + 40_000, { od: OD, za: ZA }), false);
  });

  it("po izteku okna brez sprejetega klica ni sprejema", async () => {
    const dir = await pripravi();
    const t = twilio({ [PRVI]: { from: OD, to: ZA } });
    vklopiTestnoOknoSprejema(6_000_000);
    assert.equal(await sprejetKlicVeljaven(PRVI, dir, t, 6_000_000 + 30 * 60_000, { od: OD, za: ZA }), false);
  });

  it("ponoven vklop okna (lastnik znova zazene tunel) dovoli nov klic; ugasnitev vezavo izbrise", async () => {
    const dir = await pripravi();
    const t = twilio({ [PRVI]: { from: OD, to: ZA }, [DRUGI]: { from: OD, to: ZA } });
    const zdaj = 4_000_000;
    vklopiTestnoOknoSprejema(zdaj);
    assert.equal(await sprejetKlicVeljaven(PRVI, dir, t, zdaj, { od: OD, za: ZA }), true);
    ugasniTestnoOknoSprejema();
    pozabiSprejemKlicev();
    assert.equal(await sprejetKlicVeljaven(PRVI, dir, t, zdaj + 1000, { od: OD, za: ZA }), false, "ugasnjeno okno ne sprejme");
    vklopiTestnoOknoSprejema(zdaj + 2000);
    assert.equal(await sprejetKlicVeljaven(DRUGI, dir, t, zdaj + 2000, { od: OD, za: ZA }), true);
  });
});
