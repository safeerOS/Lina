import type { Server as HttpServer, IncomingMessage } from "node:http";
import { randomUUID } from "node:crypto";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { deviceHealthSchema, deviceInboundMessageSchema } from "./schemas.js";
import type { StateStore } from "./state.js";
import type { DeviceAction, DeviceCommand, DeviceEvent } from "./types.js";
import { hasSecretQuery } from "./lan-url.js";
import { registerUpgrade } from "./upgrade-router.js";

export interface DeviceCommandChannel {
  isConnected(deviceId: string): boolean;
  disconnect?(deviceId: string): void;
  send(
    deviceId: string,
    input: { action: DeviceAction; callId: string; payload?: Record<string, unknown> },
  ): DeviceCommand;
}

type EventHandler = (deviceId: string, event: DeviceEvent) => Promise<void>;

export class DeviceOfflineError extends Error {
  constructor(deviceId: string) {
    super(`device ${deviceId} is offline`);
    this.name = "DeviceOfflineError";
  }
}

/** Dogodki in ukazi so kratek JSON. 64 KiB je dovolj za najdaljse porocilo o zdravju naprave. */
export const DEVICE_CHANNEL_MAX_PAYLOAD = 64 * 1024;

/** Server pings each phone this often: measures latency, keeps tunnels from idling the socket out. */
const PING_INTERVAL_MS = 20_000;

export class DeviceWebSocketHub implements DeviceCommandChannel {
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: DEVICE_CHANNEL_MAX_PAYLOAD });
  private readonly sockets = new Map<string, WebSocket>();
  /** Sporocilo, ki ga dobi vsaka na novo povezana naprava (glas Line); null = nic. */
  private obPovezavi: (() => unknown) | null = null;

  constructor(
    private readonly state: StateStore,
    private readonly onEvent: EventHandler,
  ) {}

  attach(httpServer: HttpServer): void {
    // Skupni usmerjevalnik (N8): tuja pot dobi 404 enkrat za vse module.
    registerUpgrade(httpServer, (pathname) => pathname === "/v1/device-channel", (request, socket, head, url) => {
      const deviceId = url.searchParams.get("deviceId") ?? headerString(request, "x-device-id");
      // Zeton samo v glavi. Ce je v poizvedbi, zahtevo zavrnemo (ze je v dnevniku posrednika).
      const deviceToken = hasSecretQuery(url) ? null : headerString(request, "x-device-token");

      if (!deviceId || !this.state.verifyDeviceToken(deviceId, deviceToken)) {
        socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }

      this.server.handleUpgrade(request, socket, head, (ws) => {
        this.handleConnection(ws, deviceId);
      });
    });
  }

  private handleConnection(socket: WebSocket, deviceId: string): void {
      const previous = this.sockets.get(deviceId);
      if (previous && previous !== socket) previous.close(4000, "replaced by newer connection");
      this.sockets.set(deviceId, socket);
      this.state.setDeviceConnected(deviceId, true);
      const prvo = this.obPovezavi?.();
      if (prvo) sendJson(socket, prvo);

      // Samo noga in koda. Vsebina sporocila in id naprave ne gresta v dnevnik.
      socket.on("error", (e: Error & { code?: string }) => {
        console.error("ws_error", "device-channel", e.code ?? "unknown");
      });

      // A phone that misses two pings in a row is gone (network switch, frozen app): drop it so it
      // shows offline at once instead of whenever TCP notices.
      let pingSentAt = 0;
      let awaitingPong = false;
      const pinger = setInterval(() => {
        if (awaitingPong) {
          socket.terminate();
          return;
        }
        awaitingPong = true;
        pingSentAt = Date.now();
        socket.ping();
      }, PING_INTERVAL_MS);
      pinger.unref();
      socket.on("pong", () => {
        awaitingPong = false;
        this.state.setDeviceLatency(deviceId, Date.now() - pingSentAt);
      });

      // Napaka baze (SQLITE_BUSY, poln disk) v async poslusalcu bi bila neujeta zavrnitev in bi koncala proces.
      socket.on("message", (raw) => {
        handleMessage(raw).catch((error: unknown) => {
          // Brez vsebine sporocila in id naprave: samo vrsta napake.
          console.error("device-channel message failed:", error instanceof Error ? error.message : "unknown");
        });
      });
      const handleMessage = async (raw: RawData): Promise<void> => {
        this.state.touchDevice(deviceId);
        let decoded: unknown;
        try {
          decoded = JSON.parse(raw.toString());
        } catch {
          sendJson(socket, { type: "error", code: "INVALID_JSON", message: "message must be JSON" });
          return;
        }

        if ((decoded as { type?: unknown })?.type === "health") {
          const health = deviceHealthSchema.safeParse(decoded);
          if (health.success) {
            const { type: _type, ...report } = health.data;
            this.state.setDeviceHealth(deviceId, report);
          }
          return;
        }

        const parsed = deviceInboundMessageSchema.safeParse(decoded);
        if (!parsed.success) {
          sendJson(socket, {
            type: "error",
            code: "INVALID_EVENT",
            message: "invalid device event",
            issues: parsed.error.issues,
          });
          return;
        }

        if (parsed.data.type === "ack") {
          this.state.touchDevice(deviceId);
          return;
        }

        try {
          await this.onEvent(deviceId, parsed.data);
          sendJson(socket, { type: "event.ack", eventId: parsed.data.eventId });
        } catch (error) {
          sendJson(socket, {
            type: "error",
            code: "EVENT_REJECTED",
            message: error instanceof Error ? error.message : "event rejected",
            eventId: parsed.data.eventId,
          });
        }
      };

      socket.on("close", () => {
        clearInterval(pinger);
        if (this.sockets.get(deviceId) === socket) {
          this.sockets.delete(deviceId);
          try {
            this.state.setDeviceConnected(deviceId, false);
          } catch (error) {
            // Neujeta izjema v poslusalcu "close" bi koncala proces; stanje v pomnilniku je ze posodobljeno.
            console.error("device-channel close failed:", error instanceof Error ? error.message : "unknown");
          }
        }
      });
  }

  isConnected(deviceId: string): boolean {
    return this.sockets.get(deviceId)?.readyState === WebSocket.OPEN;
  }

  /** Obvestilo vsem povezanim napravam (ne ukaz: brez callId), in isto vsaki, ki se poveze pozneje. */
  obvestiVse(sporocilo: () => unknown): void {
    this.obPovezavi = sporocilo;
    const v = sporocilo();
    if (!v) return;
    for (const socket of this.sockets.values()) sendJson(socket, v);
  }

  disconnect(deviceId: string): void {
    const socket = this.sockets.get(deviceId);
    if (socket) socket.close(4001, "device credential rotated");
  }

  send(
    deviceId: string,
    input: { action: DeviceAction; callId: string; payload?: Record<string, unknown> },
  ): DeviceCommand {
    const socket = this.sockets.get(deviceId);
    if (!socket || socket.readyState !== WebSocket.OPEN) throw new DeviceOfflineError(deviceId);

    const command: DeviceCommand = {
      type: "command",
      commandId: randomUUID(),
      callId: input.callId,
      action: input.action,
      ...(input.payload ? { payload: input.payload } : {}),
    };
    sendJson(socket, command);
    return command;
  }
}

function headerString(request: IncomingMessage, name: string): string | null {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function sendJson(socket: WebSocket, value: unknown): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value));
}
