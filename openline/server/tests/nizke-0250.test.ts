// Nizke najdbe pred izdajo 0.2.50 (kos F): vsak preizkus brez popravka pade.
import { createHmac } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { openDatabase } from "../src/db.js";
import { DeviceEventService } from "../src/events.js";
import { isPrivateBindHost, listenHosts } from "../src/lan.js";
import { hasSecretQuery } from "../src/lan-url.js";
import { createGatewayServer } from "../src/server.js";
import { StateStore } from "../src/state.js";

const API_KEY = "test-api-key";
const cleanup: (() => void)[] = [];
afterEach(() => {
  cleanup.splice(0).forEach((fn) => fn());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const ringing = (eventId: string, callId: string) => ({
  type: "event" as const,
  eventId,
  callId,
  event: "call.ringing" as const,
  timestamp: new Date().toISOString(),
  payload: { direction: "incoming", number: "+38640111222" },
});

describe("nizke najdbe 0.2.50", () => {
  it("#5 dogodek in stanje klica v eni transakciji: ponovljen eventId po napaki se uveljavi", async () => {
    const state = new StateStore(openDatabase());
    state.upsertDevice({ id: "phone-1" });
    const events = new DeviceEventService(state, { dispatch: async () => undefined }, () => undefined);
    vi.spyOn(state, "applyDeviceEvent").mockImplementationOnce(() => {
      throw new Error("padec sredi zapisa");
    });
    await expect(events.ingest("phone-1", ringing("e1", "call-1"))).rejects.toThrow(/padec/);
    await events.ingest("phone-1", ringing("e1", "call-1"));
    expect(state.getCall("call-1")?.state).toBe("ringing");
  });

  it("#9 menjava gesla ima omejitev poskusov", async () => {
    const gateway = createGatewayServer({ apiKey: API_KEY });
    const agent = request.agent(gateway.httpServer);
    await agent.post("/v1/auth/setup").send({ email: "a@example.com", password: "pravo-geslo-1" }).expect(200);
    const statuses: number[] = [];
    for (let i = 0; i < 13; i += 1) {
      const res = await agent.post("/v1/auth/password").send({ current: `napacno-${i}`, password: "novo-geslo-12" });
      statuses.push(res.status);
    }
    expect(statuses.at(-1)).toBe(429);
  });

  it("I6 kljuc za prvo nastavitev ima omejitev poskusov", async () => {
    const gateway = createGatewayServer({ apiKey: API_KEY, trustedProxyHeader: "x-real-ip" });
    const statuses: number[] = [];
    for (let i = 0; i < 8; i += 1) {
      const res = await request(gateway.httpServer)
        .post("/v1/auth/setup")
        .set("x-real-ip", "203.0.113.7")
        .send({ email: "a@example.com", password: "pravo-geslo-1", setupKey: `napacen-${i}` });
      statuses.push(res.status);
    }
    expect(statuses[0]).toBe(401);
    expect(statuses.at(-1)).toBe(429);
  });

  it("#19 addUser loci podvojen e-naslov od drugih napak", () => {
    const gateway = createGatewayServer({ apiKey: API_KEY });
    expect(gateway.auth.addUser("b@example.com", "geslo-1234")).not.toBe("exists");
    expect(gateway.auth.addUser("b@example.com", "geslo-1234")).toBe("exists");
    gateway.db.exec("CREATE TRIGGER zavrni BEFORE INSERT ON users BEGIN SELECT RAISE(ABORT, 'disk poln'); END");
    expect(() => gateway.auth.addUser("c@example.com", "geslo-1234")).toThrow(/disk poln/);
  });

  it("#14 pokvarjena vrstica starega dnevnika sporocil ne ustavi zagona", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "gw-legacy-"));
    const good = JSON.stringify({ callId: "c1", takenAt: "2026-01-01T00:00:00.000Z" });
    writeFileSync(path.join(dir, "agent-messages.jsonl"), `${good}\n{pokvarjeno\n`);
    const db = openDatabase(dir);
    cleanup.push(() => db.close());
    expect(db.prepare("SELECT call_id FROM messages").all()).toEqual([{ call_id: "c1" }]);
  });

  it("#14 pokvarjen stari devices.json ne ustavi zagona", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const dir = mkdtempSync(path.join(tmpdir(), "gw-legacy-dev-"));
    writeFileSync(path.join(dir, "devices.json"), "{pokvarjeno");
    const db = openDatabase(dir);
    cleanup.push(() => db.close());
    expect(db.prepare("SELECT COUNT(*) AS n FROM devices").get()).toEqual({ n: 0 });
  });

  it("#18 fc::1 ni krajevni IPv6, fd00::1 je", () => {
    expect(isPrivateBindHost("fd00::1")).toBe(true);
    expect(isPrivateBindHost("fc00::1")).toBe(true);
    expect(isPrivateBindHost("fc::1")).toBe(false);
    expect(isPrivateBindHost("fd00")).toBe(false);
  });

  it("#6 HOST ::1 poslusa tudi na 127.0.0.1", () => {
    expect(listenHosts("::1")).toEqual(["::1", "127.0.0.1"]);
    expect(listenHosts("127.0.0.1")).toEqual(["127.0.0.1"]);
  });

  it("#11 skrivnost v poizvedbi: secret, password", () => {
    for (const name of ["secret", "password"]) {
      expect(hasSecretQuery(new URL(`https://192.168.1.5/hook?${name}=x`))).toBe(true);
    }
    expect(hasSecretQuery(new URL("https://192.168.1.5/hook?mode=a"))).toBe(false);
    expect(hasSecretQuery(new URL("https://192.168.1.5/hook?key=room1"))).toBe(false);
  });

  it("I2 prazen WEBHOOK_SECRET podpise s kljucem API, ne s praznim kljucem", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const gateway = createGatewayServer({ apiKey: API_KEY, webhookSecret: "", defaultWebhookUrl: "https://192.168.1.5/hook" });
    gateway.state.upsertDevice({ id: "phone-1" });
    await gateway.events.ingest("phone-1", ringing("w1", "call-w"));
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    const expected = createHmac("sha256", API_KEY)
      .update(`${headers["x-openline-timestamp"]}.${init.body as string}`)
      .digest("hex");
    expect(headers["x-openline-signature"]).toBe(`sha256=${expected}`);
  });

  it("I3 lastnik 18. 12. 2026: stari dogodki in dostave ostanejo, brez samodejnega brisanja", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "gw-retention-"));
    const old = new Date(Date.now() - 31 * 86_400_000).toISOString();
    const fresh = new Date().toISOString();
    const first = openDatabase(dir);
    const ev = first.prepare(
      `INSERT INTO call_events (call_id, device_id, event_id, event, payload, occurred_at, received_at) VALUES (?, 'd', ?, 'call.ringing', '{}', ?, ?)`,
    );
    ev.run("c", "staro", old, old);
    ev.run("c", "novo", fresh, fresh);
    const wd = first.prepare(
      "INSERT INTO webhook_deliveries (call_id, event_id, event, url, attempt, ok, error, at) VALUES ('c', ?, 'call.ringing', 'https://x', 1, 1, NULL, ?)",
    );
    wd.run("staro", old);
    wd.run("novo", fresh);
    first.close();
    const db = openDatabase(dir);
    cleanup.push(() => db.close());
    expect(db.prepare("SELECT event_id FROM call_events ORDER BY event_id DESC").all()).toEqual([{ event_id: "staro" }, { event_id: "novo" }]);
    expect(db.prepare("SELECT event_id FROM webhook_deliveries ORDER BY event_id DESC").all()).toEqual([{ event_id: "staro" }, { event_id: "novo" }]);
  });

  it("I4 najvec 4 nadzorni kanali na klic", async () => {
    const gateway = createGatewayServer({ apiKey: API_KEY });
    await new Promise<void>((resolve) => gateway.httpServer.listen(0, "127.0.0.1", () => resolve()));
    cleanup.push(() => gateway.httpServer.close());
    const port = (gateway.httpServer.address() as AddressInfo).port;
    gateway.state.upsertDevice({ id: "phone-1" });
    const call = gateway.state.createOutgoingCall({ deviceId: "phone-1", to: "1" });
    const sockets: WebSocket[] = [];
    const results: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/calls/${call.id}/media?mode=listen`, {
        headers: { "x-api-key": API_KEY },
      });
      ws.on("error", () => {});
      sockets.push(ws);
      cleanup.push(() => ws.terminate());
      results.push(
        await new Promise<string>((resolve) => {
          ws.once("close", (code) => resolve(`close:${code}`));
          ws.once("open", () => setTimeout(() => resolve(ws.readyState === WebSocket.OPEN ? "open" : "closed"), 100));
        }),
      );
    }
    expect(results.slice(0, 4)).toEqual(["open", "open", "open", "open"]);
    expect(results[4]).not.toBe("open");
  });

  it("I1 odhodni klic na stevilko v sili se zavrne", async () => {
    const gateway = createGatewayServer({ apiKey: API_KEY });
    gateway.state.upsertDevice({ id: "phone-1" });
    const res = await request(gateway.httpServer)
      .post("/v1/calls")
      .set("x-api-key", API_KEY)
      .send({ deviceId: "phone-1", to: "112" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMERGENCY_NUMBER");
    expect(gateway.state.listCalls()).toHaveLength(0);
  });
});
