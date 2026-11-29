/**
 * Naloga 81 (iz POROCILA-56, odprto 0): s podatkom tretjih v oknu asistentka ne uporabi brezplacnega modela (brezBrezplacnih), sporocilo pa
 * je bilo »OpenRouter: vklopite stikalo za brezplačne modele.« - tudi ko je stikalo VKLOPLJENO. Lastnik mora izvedeti pravi razlog.
 * Klic se zavrne pred omrezjem (brez fetch).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { brezBrezplacnih } from "./asistent-pogovor.server.ts";
import { callProvider, callProviderZOrodji } from "./providers.ts";

const STIKALO = /vklopite stikalo za brezplačne modele/;
const brain = { provider: "openrouter" as const, model: "meta-llama/llama-3.3-70b-instruct:free", key: "sk-or-v1-izmisljen", brezplacniDovoljeni: true };

describe("naloga 81: brezplacni model zavrnjen zaradi podatka tretjih - pravi razlog", () => {
  it("callProvider: s podatkom tretjih (stikalo vklopljeno) sporocilo pove razlog, ne »vklopite stikalo«", async () => {
    const r = await callProvider({ ...brezBrezplacnih(brain), text: "Povzemi dokument.", vsebinaKlica: false });
    assert.equal(r.ok, false);
    assert.doesNotMatch(r.ok ? "" : r.sporocilo, STIKALO);
    assert.match(r.ok ? "" : r.sporocilo, /podatk/i);
  });

  it("callProviderZOrodji: enako", async () => {
    const r = await callProviderZOrodji(brezBrezplacnih(brain), [{ vloga: "uporabnik", besedilo: "Povzemi dokument." }], []);
    assert.equal(r.ok, false);
    const s = "sporocilo" in r ? String(r.sporocilo) : JSON.stringify(r);
    assert.doesNotMatch(s, STIKALO);
    assert.match(s, /podatk/i);
  });

  it("kontrola: stikalo res izklopljeno -> »vklopite stikalo« ostane", async () => {
    const r = await callProvider({ ...brain, brezplacniDovoljeni: false, text: "Zivjo.", vsebinaKlica: false });
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.sporocilo, STIKALO);
  });
});
