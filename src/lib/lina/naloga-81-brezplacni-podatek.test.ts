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

describe("naloga 81: pogovor z dokumentom v oknu (prava pot asistentPogovor)", () => {
  it("brezplacni model s stikalom VKLOPLJENIM + dokument: lastnik dobi razlog o podatkih tretjih, ne »vklopite stikalo«; nic ne gre v omrezje", async () => {
    const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = (await import("node:path")).default;
    const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
    const { setupOwner } = await import("./auth.server.ts");
    const { nastaviDokumente } = await import("./dokumenti-podjetja.server.ts");
    const { nastaviBrezplacneModele, shraniKljucAsistentke } = await import("./keys.server.ts");
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n81-pog-"));
    const praviFetch = globalThis.fetch;
    const staro = process.env.LINA_DATA;
    const klici: string[] = [];
    try {
      process.env.LINA_DATA = dir;
      const token = await setupOwner("geslo-test-1234", dir);
      globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        if (!u.startsWith("https://openrouter.ai/")) throw new Error(`omrezje mimo laznika: ${u}`);
        if (!init?.body) return new Response(JSON.stringify({ data: { limit_remaining: 10 } }), { status: 200 });
        klici.push(String((JSON.parse(String(init.body)) as { model?: string }).model ?? ""));
        return new Response(JSON.stringify({ choices: [{ message: { content: "Odgovor." }, finish_reason: "stop" }] }), { status: 200 });
      }) as typeof fetch;
      await nastaviBrezplacneModele(true, token, dir);
      await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-kljuc-asistentke-8181", model: "meta-llama/llama-3.3-70b-instruct:free", soglasje: true }, token, dir);
      const mapa = path.join(dir, "moji-dokumenti");
      await mkdir(mapa);
      await writeFile(path.join(mapa, "vzdrzevanje.txt"), "Garancija za popravila velja šest mesecev od dneva popravila.");
      await nastaviDokumente(token, { mapa }, dir);
      klici.length = 0;
      const izid = await asistentPogovor("Kako dolga je garancija za popravila?", token, dir);
      assert.equal(izid.ok, false, JSON.stringify(izid).slice(0, 300));
      assert.doesNotMatch(izid.sporocilo ?? "", STIKALO);
      assert.match(izid.sporocilo ?? "", /podatk/i);
      assert.deepEqual(klici.filter((m) => m.endsWith(":free")), [], "brezplacni model ni dobil dokumenta");
    } finally {
      globalThis.fetch = praviFetch;
      if (staro === undefined) delete process.env.LINA_DATA;
      else process.env.LINA_DATA = staro;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
