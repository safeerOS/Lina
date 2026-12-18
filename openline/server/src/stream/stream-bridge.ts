import tls from "node:tls";
import { WebSocket, type ClientOptions, type RawData } from "ws";
import { CLIENT_MEDIA_MAX_PAYLOAD, MEDIA_FORMAT, MEDIA_FRAME_BYTES, assertLoopbackMediaUrl } from "../media-relay.js";
import type { CallRecord, StreamConfig } from "../types.js";
import { stripSecretQuery } from "../lan-url.js";
import { mediaTlsOptions, pinnedWsOptions, resolveStreamPin } from "../tls-pin.js";
import { MulawUpsampler, pcm16kToMulaw8k } from "./codec.js";

export type StreamStatus = "connecting" | "live" | "ended" | "error";

export interface StreamBridgeOptions {
  call: CallRecord;
  config: StreamConfig;
  /** This server's own client media WebSocket for the call, and a key it accepts. */
  mediaUrl: string;
  apiKey: string;
  /** PEM in odtis lastnega certifikata, ko je mediaUrl wss. */
  mediaCaPem?: string;
  mediaFingerprint?: string;
  /** Izvor Line (npr. wss://127.0.0.1:8080) in njen odtis. Brez odtisa se tja ne povezemo. */
  linaOrigin?: string;
  linaCertSha256?: string;
  /** Izrecno shranjen odtis. Preglasi okolje. Zahteva ga ne sme prepisati. */
  userCertSha256?: string;
  /** The agent closed its socket or couldn't be reached: like Twilio, that ends the call. */
  onAgentClosed(): void;
  onEnded(): void;
}

const FRAME_BYTES = MEDIA_FRAME_BYTES; // 20 ms at 16 kHz mono s16le

/**
 * ws v resnici poklice createConnection s predmetom moznosti, ne s stevilko vrat.
 * @types/ws tega ne opise, zato moznosti drzimo tu in jih ob klicu pretvorimo.
 */
type AgentSocketOptions = {
  headers: Record<string, string>;
  ca?: string;
  rejectUnauthorized?: boolean;
  createConnection?: (options: tls.ConnectionOptions) => tls.TLSSocket;
};

/**
 * Connects a call to an external agent's WebSocket (Pipecat, Vocode, LiveKit workers, custom code).
 * The server dials out to the agent, like Twilio's <Connect><Stream>. It joins the call through
 * the same media endpoint any client uses.
 *
 * Formats:
 * - raw: JSON {type:"start", ...} then binary 16 kHz s16le both ways; agent may send {type:"clear"}.
 * - twilio: Twilio Media Streams messages (connected/start/media/mark/stop, 8 kHz mu-law base64);
 *   accepts media, mark and clear from the agent.
 */
export class StreamBridge {
  status: StreamStatus = "connecting";
  error?: string;

  private media?: WebSocket;
  private agent?: WebSocket;
  private closed = false;
  private started = false;
  private sequence = 0;
  private chunk = 0;
  private readonly streamSid: string;
  private readonly upsampler = new MulawUpsampler();
  private toPhone = Buffer.alloc(0);
  /** When audio already sent to the phone will have finished playing (for Twilio marks). */
  private playbackEndsAt = 0;
  private readonly marks: { name: string; timer: NodeJS.Timeout }[] = [];

  constructor(private readonly options: StreamBridgeOptions) {
    this.streamSid = `MZ${options.call.id.replace(/-/g, "")}`.slice(0, 34);
  }

  start(): void {
    const headers: Record<string, string> = {};
    const token = this.options.config.token?.trim();
    if (token) headers.Authorization = `Bearer ${token}`;
    const url = stripSecretQuery(this.options.config.url);
    let socketOptions: AgentSocketOptions = { headers };
    if (url.startsWith("wss:")) {
      const pin = resolveStreamPin({
        forLina: this.isLina(url),
        requestPin: this.options.config.tlsSha256,
        envPin: this.options.linaCertSha256,
        userPin: this.options.userCertSha256,
      });
      if (this.isLina(url) && !pin) {
        this.fail(new Error("odtis Line manjka"));
        return;
      }
      if (pin) {
        try {
          socketOptions = { headers, ...pinnedWsOptions(pin) };
        } catch (error) {
          this.fail(error);
          return;
        }
      } else {
        socketOptions = { headers, rejectUnauthorized: true };
      }
    }
    // Ista meja kot za zunanjega odjemalca medijev: agent ne napolni pomnilnika z enim sporocilom (#12).
    const agent = new WebSocket(url, { ...socketOptions, maxPayload: CLIENT_MEDIA_MAX_PAYLOAD } as ClientOptions);
    this.agent = agent;
    agent.on("open", () => {
      if (this.options.config.format === "twilio") {
        this.sendAgent({ event: "connected", protocol: "Call", version: "1.0.0" });
      }
      this.connectMedia();
    });
    agent.on("message", (data, isBinary) => this.onAgentMessage(data, isBinary));
    agent.on("close", () => {
      if (this.closed) return;
      this.stop();
      this.options.onAgentClosed();
    });
    agent.on("error", (error) => this.fail(error));
  }

  stop(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.status !== "error") this.status = "ended";
    for (const mark of this.marks.splice(0)) clearTimeout(mark.timer);
    if (this.started) {
      if (this.options.config.format === "twilio") {
        this.sendAgent({
          event: "stop",
          sequenceNumber: String(++this.sequence),
          streamSid: this.streamSid,
          stop: { accountSid: "local", callSid: this.options.call.id },
        });
      } else {
        this.sendAgent({ type: "stop", callId: this.options.call.id });
      }
    }
    this.agent?.close(1000, "call ended");
    this.media?.close();
    this.options.onEnded();
  }

  private connectMedia(): void {
    const url = this.options.mediaUrl;
    try {
      assertLoopbackMediaUrl(url);
    } catch (error) {
      this.fail(error);
      return;
    }
    const headers = { "x-api-key": this.options.apiKey };
    let options: AgentSocketOptions = { headers };
    if (url.startsWith("wss:")) {
      const pem = this.options.mediaCaPem;
      const pin = this.options.mediaFingerprint;
      if (!pem || !pin) {
        this.fail(new Error("manjka odtis lastnega certifikata"));
        return;
      }
      try {
        // Samo nas certifikat kot CA. NODE_TLS_REJECT_UNAUTHORIZED se ne tika.
        options = { headers, ...mediaTlsOptions(pem, pin) };
      } catch (error) {
        this.fail(error);
        return;
      }
    }
    const ws = new WebSocket(url, { ...options, maxPayload: CLIENT_MEDIA_MAX_PAYLOAD } as ClientOptions);
    this.media = ws;
    ws.on("message", (data: RawData, isBinary) => {
      if (isBinary) {
        if (this.started) this.forwardCallerAudio(data as Buffer);
        return;
      }
      let control: { type?: string };
      try {
        control = JSON.parse(data.toString()) as { type?: string };
      } catch {
        return; // neveljaven JSON ne sme vreci iz obdelovalca sporocila in podreti procesa
      }
      if (control.type === "stop") {
        this.onMediaLost();
        return;
      }
      if (control.type === "start" && !this.started) this.onPhoneStart();
    });
    ws.on("close", () => this.onMediaLost());
    ws.on("error", (error) => this.fail(error));
  }

  /** Padec zvoka: ustavi most in poslji telefonu prekinitev. */
  private onMediaLost(): void {
    if (this.closed) return;
    this.stop();
    this.options.onAgentClosed();
  }

  private onPhoneStart(): void {
    this.started = true;
    this.status = "live";
    const call = this.options.call;
    const parameters = {
      callId: call.id,
      direction: call.direction,
      remoteNumber: call.remoteNumber,
      deviceId: call.deviceId,
      ...this.options.config.parameters,
    };
    if (this.options.config.format === "twilio") {
      this.sendAgent({
        event: "start",
        sequenceNumber: String(++this.sequence),
        streamSid: this.streamSid,
        start: {
          streamSid: this.streamSid,
          accountSid: "local",
          callSid: call.id,
          tracks: ["inbound"],
          customParameters: parameters,
          mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 },
        },
      });
    } else {
      this.sendAgent({ type: "start", ...parameters, format: MEDIA_FORMAT });
    }
  }

  private forwardCallerAudio(pcm: Buffer): void {
    if (this.options.config.format === "raw") {
      if (this.agent?.readyState === WebSocket.OPEN) this.agent.send(pcm, { binary: true });
      return;
    }
    const payload = pcm16kToMulaw8k(pcm);
    this.sendAgent({
      event: "media",
      sequenceNumber: String(++this.sequence),
      streamSid: this.streamSid,
      media: {
        track: "inbound",
        chunk: String(++this.chunk),
        timestamp: String(this.chunk * 20),
        payload: payload.toString("base64"),
      },
    });
  }

  private onAgentMessage(data: RawData, isBinary: boolean): void {
    if (isBinary) {
      if (this.options.config.format === "raw") this.sendToPhone(data as Buffer);
      return;
    }
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(data.toString()) as Record<string, unknown>;
    } catch {
      return;
    }
    const kind = message.event ?? message.type;
    if (kind === "clear") return this.clear();
    if (kind === "media") {
      const payload = (message.media as { payload?: unknown } | undefined)?.payload;
      if (typeof payload === "string") this.sendToPhone(this.upsampler.process(Buffer.from(payload, "base64")));
      return;
    }
    if (kind === "mark") {
      const name = (message.mark as { name?: unknown } | undefined)?.name;
      if (typeof name === "string") this.scheduleMark(name);
    }
  }

  /** Splits agent audio into 20 ms frames for the phone and tracks when it will have played. */
  private sendToPhone(pcm: Buffer): void {
    this.toPhone = Buffer.concat([this.toPhone, pcm]);
    while (this.toPhone.length >= FRAME_BYTES) {
      const frame = this.toPhone.subarray(0, FRAME_BYTES);
      this.toPhone = this.toPhone.subarray(FRAME_BYTES);
      if (this.media?.readyState === WebSocket.OPEN) this.media.send(frame, { binary: true });
      this.playbackEndsAt = Math.max(this.playbackEndsAt, Date.now()) + 20;
    }
  }

  /** Twilio sends a mark back once the audio queued before it has played. */
  private scheduleMark(name: string): void {
    const delay = Math.max(0, this.playbackEndsAt - Date.now());
    const mark = {
      name,
      timer: setTimeout(() => {
        this.marks.splice(this.marks.indexOf(mark), 1);
        this.sendMark(name);
      }, delay),
    };
    this.marks.push(mark);
  }

  private sendMark(name: string): void {
    this.sendAgent({ event: "mark", sequenceNumber: String(++this.sequence), streamSid: this.streamSid, mark: { name } });
  }

  /** Agent barge-in: drop queued speech on the phone; pending marks return at once, as on Twilio. */
  private clear(): void {
    this.toPhone = Buffer.alloc(0);
    this.playbackEndsAt = 0;
    if (this.media?.readyState === WebSocket.OPEN) this.media.send(JSON.stringify({ type: "clear" }));
    for (const mark of this.marks.splice(0)) {
      clearTimeout(mark.timer);
      this.sendMark(mark.name);
    }
  }

  private isLina(url: string): boolean {
    try {
      const parsed = new URL(url);
      if (this.options.linaOrigin && parsed.origin === this.options.linaOrigin) return true;
      const host = parsed.hostname;
      return parsed.protocol === "wss:" && (host === "127.0.0.1" || host === "localhost") && parsed.port === "8080";
    } catch {
      return false;
    }
  }

  private sendAgent(message: unknown): void {
    if (this.agent?.readyState === WebSocket.OPEN) this.agent.send(JSON.stringify(message));
  }

  private fail(error: unknown): void {
    if (this.closed) return;
    this.status = "error";
    this.error = error instanceof Error ? error.message : String(error);
    console.error(`stream ${this.options.call.id} failed:`, this.error);
    this.stop();
    this.options.onAgentClosed(); // an unreachable agent would leave the caller in silence
  }
}
