import { describe, expect, it, vi } from "vitest";
import { StreamManager } from "../src/stream/stream-manager.js";
import { LinaGlas, razberiVrsticoGlasu, sporociloGlasu } from "../src/lina-glas.js";

// 16. 12. 2026: Lina brez glasu (npr. brez Vertexa) klic s telefona sprejme samo z opravicilom; OpenLine ga tedaj ne prevzame.
const klic = { id: "c1", deviceId: "d1", remoteNumber: "+38640111222", direction: "incoming", state: "ringing" } as any;

type S = { glas: boolean; sprejema: boolean } | undefined;
function upravitelj(linaGlas: () => S) {
  const ukazi: unknown[] = [];
  const sm = new StreamManager({
    allowlistMode: "off",
    allowlist: [],
    deviceChannel: { send: (_d: string, c: unknown) => (ukazi.push(c), c) } as any,
    config: { get: (k: string) => (k === "incomingStreamUrl" ? "wss://127.0.0.1:9443/api/voice/telefon" : undefined) } as any,
    state: { setCallStream: (_id: string, s: unknown) => ({ ...klic, stream: s }), getCall: () => klic } as any,
    apiKey: "kljuc",
    mediaUrl: () => "",
    linaGlas,
  } as any);
  return { sm, ukazi };
}

describe("glas Line za klice s telefona", () => {
  it("vrstica stdin: samo {tip:glas, glas:boolean}, vse drugo nic", () => {
    expect(razberiVrsticoGlasu('{"tip":"glas","glas":true,"sprejema":false}')).toEqual({ glas: true, sprejema: false });
    expect(razberiVrsticoGlasu('{"tip":"glas","glas":false}')).toEqual({ glas: false, sprejema: true });
    for (const s of ["{", "", '{"tip":"glas"}', '{"tip":"glas","glas":"da"}', '{"tip":"glas","glas":true,"sprejema":"ne"}', '{"tip":"x","glas":true}', "[true]", `{"tip":"glas","glas":true,"x":"${"a".repeat(5000)}"}`]) {
      expect(razberiVrsticoGlasu(s)).toBeUndefined();
    }
  });

  it("LinaGlas javi samo spremembo (glas ali sprejem)", () => {
    const javljeno: unknown[] = [];
    const g = new LinaGlas((v) => javljeno.push(v));
    expect(g.vrednost()).toBeUndefined();
    g.nastavi({ glas: false, sprejema: true });
    g.nastavi({ glas: false, sprejema: true });
    g.nastavi({ glas: true, sprejema: true });
    g.nastavi({ glas: true, sprejema: false });
    expect(javljeno).toEqual([{ glas: false, sprejema: true }, { glas: true, sprejema: true }, { glas: true, sprejema: false }]);
    expect(sporociloGlasu({ glas: true, sprejema: false })).toEqual({ type: "lina.glas", glas: true, sprejema: false });
  });

  it("Lina brez glasu: dohodnega klica ne prevzame in ne dvigne", () => {
    vi.useFakeTimers();
    for (const g of [{ glas: false, sprejema: true }, { glas: true, sprejema: false }]) {
      const { sm, ukazi } = upravitelj(() => g);
      expect(sm.onCallEvent(klic, "call.ringing")).toBe(false);
      vi.advanceTimersByTime(2000);
      expect(ukazi).toEqual([]);
    }
    vi.useRealTimers();
  });

  it("neznano (stara Lina) ali z glasom: kot doslej, prevzame", () => {
    vi.useFakeTimers();
    for (const g of [undefined, { glas: true, sprejema: true }]) {
      const { sm, ukazi } = upravitelj(() => g);
      expect(sm.onCallEvent(klic, "call.ringing")).toBe(true);
      vi.advanceTimersByTime(2000);
      expect(ukazi).toHaveLength(1);
    }
    vi.useRealTimers();
  });
});
