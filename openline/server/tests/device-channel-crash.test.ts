import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createGatewayServer } from "../src/server.js";

const API_KEY = "test-api-key";
const cleanup: (() => void)[] = [];
afterEach(() => {
  cleanup.splice(0).forEach((fn) => fn());
  vi.restoreAllMocks();
});

function onceOpen(socket: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });
}

function nextMessage(socket: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve) => socket.once("message", (data) => resolve(JSON.parse(data.toString()))));
}

/**
 * Napaka SQLite (SQLITE_BUSY, poln disk) v obdelavi sporocila naprave je bila neujeta zavrnjena
 * obljuba (async poslusalec), v zapiranju pa neujeta izjema: oboje konca proces Node in z njim Lino.
 */
describe("kanal naprave prezivi napako baze", () => {
  it("napaka v touchDevice/setDeviceHealth/setDeviceConnected ne podre procesa in ne pise vsebine v dnevnik", async () => {
    const gateway = createGatewayServer({ apiKey: API_KEY });
    await gateway.listen(0, "127.0.0.1");
    cleanup.push(() => gateway.httpServer.close());
    const base = `http://127.0.0.1:${(gateway.httpServer.address() as AddressInfo).port}`;
    const registration = await fetch(`${base}/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": API_KEY },
      body: JSON.stringify({ deviceId: "phone-1" }),
    });
    const { deviceToken } = (await registration.json()) as { deviceToken: string };
    const channel = new WebSocket(`${base.replace("http", "ws")}/v1/device-channel`, {
      headers: { "x-device-id": "phone-1", "x-device-token": deviceToken },
    });
    cleanup.push(() => channel.terminate());
    await onceOpen(channel);

    const rejections: unknown[] = [];
    const exceptions: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    const onException = (error: unknown) => exceptions.push(error);
    process.on("unhandledRejection", onRejection);
    process.on("uncaughtException", onException);
    cleanup.push(() => {
      process.off("unhandledRejection", onRejection);
      process.off("uncaughtException", onException);
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const busy = () => {
      throw new Error("SQLITE_BUSY: database is locked");
    };

    // 1) touchDevice pade takoj na zacetku obdelave.
    const touch = vi.spyOn(gateway.state, "touchDevice").mockImplementation(busy);
    channel.send(JSON.stringify({ type: "health", audio: "TAJNO-123" }));
    await new Promise((r) => setTimeout(r, 100));
    touch.mockRestore();

    // 2) setDeviceHealth pade pri shranjevanju zdravja.
    vi.spyOn(gateway.state, "setDeviceHealth").mockImplementation(busy);
    channel.send(JSON.stringify({ type: "health", audio: "running" }));
    await new Promise((r) => setTimeout(r, 100));

    expect(rejections).toEqual([]);
    expect(errorSpy).toHaveBeenCalled();
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("TAJNO-123");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("phone-1");

    // Kanal dela naprej: naslednje sporocilo dobi odgovor.
    const reply = nextMessage(channel);
    channel.send("ni json");
    expect(await reply).toMatchObject({ type: "error", code: "INVALID_JSON" });

    // 3) setDeviceConnected pade ob zaprtju vticnice.
    vi.spyOn(gateway.state, "setDeviceConnected").mockImplementation(busy);
    channel.close();
    await new Promise((r) => setTimeout(r, 100));
    expect(exceptions).toEqual([]);
    expect((await fetch(`${base}/health`)).status).toBe(200);

    // 4) setDeviceConnected pade tudi ob ponovni povezavi: proces ostane.
    const again = new WebSocket(`${base.replace("http", "ws")}/v1/device-channel`, {
      headers: { "x-device-id": "phone-1", "x-device-token": deviceToken },
    });
    cleanup.push(() => again.terminate());
    again.on("error", () => {});
    await new Promise((r) => setTimeout(r, 200));
    expect(exceptions).toEqual([]);
    expect(rejections).toEqual([]);
    expect((await fetch(`${base}/health`)).status).toBe(200);
  });
});
