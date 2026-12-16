import { describe, expect, it, vi } from "vitest";
import { StreamManager } from "../src/stream/stream-manager.js";
import { LinaGlas, razberiVrsticoGlasu } from "../src/lina-glas.js";

// 16. 12. 2026: Lina brez glasu (npr. brez Vertexa) klic s telefona sprejme samo z opravicilom; OpenLine ga tedaj ne prevzame.
const klic = { id: "c1", deviceId: "d1", remoteNumber: "+38640111222", direction: "incoming", state: "ringing" } as any;

function upravitelj(linaGlas: () => boolean | undefined) {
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
    expect(razberiVrsticoGlasu('{"tip":"glas","glas":true}')).toBe(true);
    expect(razberiVrsticoGlasu('{"tip":"glas","glas":false}')).toBe(false);
    for (const s of ["{", "", '{"tip":"glas"}', '{"tip":"glas","glas":"da"}', '{"tip":"x","glas":true}', "[true]", `{"tip":"glas","glas":true,"x":"${"a".repeat(5000)}"}`]) {
      expect(razberiVrsticoGlasu(s)).toBeUndefined();
    }
  });

  it("LinaGlas javi samo spremembo", () => {
    const javljeno: boolean[] = [];
    const g = new LinaGlas((v) => javljeno.push(v));
    expect(g.vrednost()).toBeUndefined();
    g.nastavi(false);
    g.nastavi(false);
    g.nastavi(true);
    expect(javljeno).toEqual([false, true]);
    expect(g.vrednost()).toBe(true);
  });

  it("Lina brez glasu: dohodnega klica ne prevzame in ne dvigne", () => {
    vi.useFakeTimers();
    const { sm, ukazi } = upravitelj(() => false);
    expect(sm.onCallEvent(klic, "call.ringing")).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(ukazi).toEqual([]);
    vi.useRealTimers();
  });

  it("neznano (stara Lina) ali z glasom: kot doslej, prevzame", () => {
    vi.useFakeTimers();
    for (const g of [undefined, true]) {
      const { sm, ukazi } = upravitelj(() => g);
      expect(sm.onCallEvent(klic, "call.ringing")).toBe(true);
      vi.advanceTimersByTime(2000);
      expect(ukazi).toHaveLength(1);
    }
    vi.useRealTimers();
  });
});
