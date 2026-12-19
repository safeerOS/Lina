/**
 * Pogodba Computer Use (spec Hybrid AI, razdelek 4; lastnik 19. 12. 2026 »Vse uporabi«): imena iz specifikacije gredo na obstojeca
 * orodja z obstojecimi vrati (razberiKlic + izvediKlicMcp). Najprej dostopnost, koordinatni klik ni podprt.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { izvediPogodbo, vKlicMcp } from "./racunalnik-pogodba.ts";

describe("pogodba racunalnika: preslikava na obstojeca orodja", () => {
  it("vsako ime iz specifikacije ima pot ali posten razlog", () => {
    assert.deepEqual(vKlicMcp({ vrsta: "captureScreen" }), { orodje: "posnetek_zaslona" });
    assert.deepEqual(vKlicMcp({ vrsta: "inspectScreen" }), { orodje: "stevilke_elementov" });
    assert.deepEqual(vKlicMcp({ vrsta: "getDisplays" }), { orodje: "stanje_naloge" });
    assert.deepEqual(vKlicMcp({ vrsta: "click", element: 3 }), { orodje: "klikni_element", stevilka: 3 });
    assert.deepEqual(vKlicMcp({ vrsta: "typeText", text: "Pozdrav" }), { orodje: "vpisi_besedilo", besedilo: "Pozdrav" });
    assert.equal((vKlicMcp({ vrsta: "scroll", deltaY: 300 }) as { orodje: string }).orodje, "takojsnji_ukaz");
    assert.equal((vKlicMcp({ vrsta: "pressKey", key: "ctrl+t" }) as { orodje: string }).orodje, "takojsnji_ukaz");
    assert.deepEqual(vKlicMcp({ vrsta: "openApplication", name: "https://safeer.si" }), { orodje: "odpri_naslov", url: "https://safeer.si/" });
    assert.equal((vKlicMcp({ vrsta: "openApplication", name: "brskalnik" }) as { orodje: string }).orodje, "takojsnji_ukaz");
  });

  it("koordinatni klik in neveljaven vnos vrneta razlog (nic se ne izvede)", () => {
    assert.match(String(vKlicMcp({ vrsta: "click", x: 10, y: 20 })), /koordinat/);
    assert.equal(typeof vKlicMcp({ vrsta: "typeText", text: "vrstica\nEnter" }), "string");
    assert.equal(typeof vKlicMcp({ vrsta: "pressKey", key: "ctrl+t; rm -rf ~" }), "string");
    assert.equal(typeof vKlicMcp({ vrsta: "openApplication", name: "http://127.0.0.1:8080" }), "string");
    assert.match(String(vKlicMcp({ vrsta: "stopTask", taskId: "x" })), /Ustavi/);
  });

  it("izvediPogodbo: preverjen klic gre skozi izvajalca z vrati; zavrnjen se ne izvede", async () => {
    const klici: unknown[] = [];
    const izv = async (_d: string | undefined, k: unknown) => { klici.push(k); return { koda: "caka_potrditev" as const, besedilo: "zahteva abc" }; };
    assert.equal((await izvediPogodbo(undefined, { vrsta: "typeText", text: "Pozdrav" }, izv)).koda, "caka_potrditev");
    assert.deepEqual(klici, [{ orodje: "vpisi_besedilo", besedilo: "Pozdrav" }]);
    const z = await izvediPogodbo(undefined, { vrsta: "click", x: 1, y: 1 }, izv);
    assert.equal(z.koda, "zavrnjeno");
    assert.equal(klici.length, 1);
  });
});
