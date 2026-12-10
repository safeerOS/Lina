import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createGatewayServer } from "../src/server.js";

const API_KEY = "test-api-key";
const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach((fn) => fn()));

function onceOpen(socket: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });
}

async function untilAsync(condition: () => Promise<boolean>, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!(await condition())) {
    if (Date.now() - start > timeoutMs) throw new Error("pogoj se ni izpolnil pravočasno");
    await new Promise((r) => setTimeout(r, 10));
  }
}

/**
 * Shranjeni XSS prek health.audio (0.2.38): strežnik je sprejel poljuben niz (max 32 znakov),
 * konzola pa ga je v deviceHtml vstavila neubežano v innerHTML. Zlonamerna naprava bi tako
 * izvedla kodo v brskalniku skrbnika. Popravek: audio je enum na strežniku + esc() v konzoli.
 */
describe("zdravje naprave: audio je samo znana vrednost", () => {
  it("zavrne health z zlonamernim audio in sprejme veljavno vrednost", async () => {
    const gateway = createGatewayServer({ apiKey: API_KEY });
    await gateway.listen(0, "127.0.0.1");
    cleanup.push(() => gateway.httpServer.close());
    const base = `http://127.0.0.1:${(gateway.httpServer.address() as AddressInfo).port}`;
    const wsBase = base.replace("http", "ws");

    const registration = await fetch(`${base}/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": API_KEY },
      body: JSON.stringify({ deviceId: "phone-1" }),
    });
    expect(registration.status).toBe(201);
    const { deviceToken } = (await registration.json()) as { deviceToken: string };

    const channel = new WebSocket(`${wsBase}/v1/device-channel`, {
      headers: { "x-device-id": "phone-1", "x-device-token": deviceToken },
    });
    cleanup.push(() => channel.close());
    await onceOpen(channel);

    const devices = async () => {
      const res = await fetch(`${base}/v1/devices`, { headers: { "x-api-key": API_KEY } });
      return (await res.json()) as { devices: { id: string; health?: { audio?: string } }[] };
    };

    // Zlonamerna vrednost: 28 znakov, meja je 32 — pred popravkom se shrani.
    channel.send(JSON.stringify({ type: "health", audio: "<img src=x onerror=alert(1)>" }));
    await new Promise((r) => setTimeout(r, 200));
    expect((await devices()).devices[0]?.health?.audio).toBeUndefined();

    // Veljavna vrednost se še vedno shrani.
    channel.send(JSON.stringify({ type: "health", audio: "running" }));
    await untilAsync(async () => (await devices()).devices[0]?.health?.audio === "running");
    expect((await devices()).devices[0]?.health?.audio).toBe("running");
  });
});
