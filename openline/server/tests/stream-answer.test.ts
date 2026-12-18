import { afterEach, describe, expect, it, vi } from "vitest";
import { StreamManager } from "../src/stream/stream-manager.js";

/**
 * Casovnik za answer (1 s po zvonjenju): shrani se na klic in se ob koncu klica preklice,
 * pred answer se stanje klica prebere znova, pozen call.ringing za koncan klic pa ne prevzame klica.
 */
type Klic = { id: string; deviceId: string; remoteNumber: string; direction: string; state: string; stream?: unknown };

function upravitelj(klic: Klic) {
  const ukazi: { action: string }[] = [];
  const setCallStream = vi.fn((_id: string, s: unknown) => ({ ...klic, stream: s }));
  const sm = new StreamManager({
    allowlistMode: "off",
    allowlist: [],
    deviceChannel: { send: (_d: string, c: { action: string }) => (ukazi.push(c), c) },
    config: { get: (k: string) => (k === "incomingStreamUrl" ? "wss://127.0.0.1:9443/agent" : undefined) },
    state: { setCallStream, getCall: () => klic },
    apiKey: "kljuc",
    mediaUrl: () => "",
  } as any);
  return { sm, ukazi, setCallStream };
}

const zvoni = (): Klic => ({ id: "c1", deviceId: "d1", remoteNumber: "+38640111222", direction: "incoming", state: "ringing" });

afterEach(() => vi.useRealTimers());

describe("answer za dohodni klic", () => {
  it("konec klica preklice casovnik za answer", () => {
    vi.useFakeTimers();
    const klic = zvoni();
    const { sm, ukazi } = upravitelj(klic);
    expect(sm.onCallEvent(klic, "call.ringing")).toBe(true);
    klic.state = "ended";
    sm.onCallEvent(klic, "call.disconnected");
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(2000);
    expect(ukazi).toEqual([]);
  });

  it("ponovljen call.ringing ne pusti dveh casovnikov (clearTimeout pred vsakim set)", () => {
    vi.useFakeTimers();
    const klic = zvoni();
    const { sm, ukazi } = upravitelj(klic);
    sm.onCallEvent(klic, "call.ringing");
    sm.onCallEvent(klic, "call.ringing");
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(2000);
    expect(ukazi).toEqual([{ action: "answer", callId: "c1" }]);
  });

  it("pred answer prebere stanje znova: klic, ki ne zvoni vec, ne dobi answer", () => {
    vi.useFakeTimers();
    const klic = zvoni();
    const { sm, ukazi } = upravitelj(klic);
    sm.onCallEvent({ ...klic }, "call.ringing");
    klic.state = "active"; // clovek se je oglasil sam, preden je minila 1 s
    vi.advanceTimersByTime(2000);
    expect(ukazi).toEqual([]);
  });

  it("pozen call.ringing za koncan klic ne prevzame klica", () => {
    vi.useFakeTimers();
    const klic = { ...zvoni(), state: "ended" };
    const { sm, ukazi, setCallStream } = upravitelj(klic);
    expect(sm.onCallEvent(klic, "call.ringing")).toBe(false);
    expect(setCallStream).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(ukazi).toEqual([]);
  });
});
