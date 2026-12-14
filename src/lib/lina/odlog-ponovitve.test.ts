/** Odlog z narascajocim presledkom na ISTEM ponudniku: samo kadar ni naslednjega kandidata (zadnji v verigi), ne med klicem tajnice. */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { klicPoVerigi, NAPAK_DO_ODKLOPA, pocistiIzlocitve, stanjeNedelujocega } from "./preklop-ponudnikov.ts";

const m = (provider: "gemini", model: string) => ({ provider, model, key: `k-${provider}` });
const omejitev = { ok: false, vzrok: "omejitev", sporocilo: "Ponudnik omejuje (429)." } as const;

describe("odlog ponovitve na istem ponudniku", () => {
  beforeEach(() => pocistiIzlocitve());

  it("edini kandidat: tretji poskus po narascajocem presledku uspe", async () => {
    const casi: number[] = [];
    let n = 0;
    const r = await klicPoVerigi([m("gemini", "gemini-3-pro")], async () => (casi.push(Date.now()), ++n < 3 ? omejitev : { ok: true, text: "ok" }), { ponovitevMs: 20 });
    assert.equal(n, 3);
    assert.equal(r?.rezultat.ok, true);
    assert.ok(casi[2]! - casi[1]! >= 55, `drugi presledek ni daljsi (${casi[2]! - casi[1]!} ms)`);
  });

  it("z naslednjim kandidatom: na istem le ena ponovitev, nato preklop", async () => {
    const klici: string[] = [];
    const drugi = { ...m("gemini", "gemini-3-pro"), key: "k-drugi" };
    const r = await klicPoVerigi([m("gemini", "gemini-3-pro"), drugi], async (x) => (klici.push(x.key), x.key === "k-gemini" ? omejitev : { ok: true, text: "ok" }), { ponovitevMs: 0 });
    assert.deepEqual(klici, ["k-gemini", "k-gemini", "k-drugi"]);
    assert.equal(r?.izbran.key, "k-drugi");
  });

  it("zdravje modela: en izid na obrat (dve ponovitvi odloga ne stejeta dvojno)", async () => {
    const kand = m("gemini", "gemini-3-pro");
    for (let k = 0; k < NAPAK_DO_ODKLOPA - 1; k++) await klicPoVerigi([kand], async () => omejitev, { ponovitevMs: 0, namen: "pogovor" });
    assert.equal(stanjeNedelujocega("pogovor", kand), null, "model odklopljen prej kot po NAPAK_DO_ODKLOPA obratih");
  });

  it("zadnji DEJANSKO poskuseni (sibkejsi zadnji v verigi je preskocen) dobi drugo ponovitev", async () => {
    let n = 0;
    const veriga = [m("gemini", "gemini-3-pro"), m("gemini", "gemini-2.5-flash-lite")];
    const r = await klicPoVerigi(veriga, async (x) => (x.model === "gemini-3-pro" ? (++n < 3 ? omejitev : { ok: true, text: "ok" }) : assert.fail("sibkejsi klican")), { ponovitevMs: 0 });
    assert.equal(n, 3);
    assert.equal(r?.rezultat.ok, true);
    assert.equal(r?.izbran.model, "gemini-3-pro");
  });

  it("klic tajnice: brez dodatnega odloga (cas obrata v zivem klicu)", async () => {
    let n = 0;
    await klicPoVerigi([m("gemini", "gemini-3-pro")], async () => (++n, omejitev), { ponovitevMs: 0, namen: "klic" });
    assert.equal(n, 2);
  });
});
