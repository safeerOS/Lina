import { randomInt } from "node:crypto";
import { AttemptThrottle, LOCAL_CLIENT, PAIRING_LIMITS, type ClientId } from "./login-throttle.js";

// No 0/O/1/I/L: codes are also typed by hand.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;

/**
 * One-time pairing codes shown as a QR code in the admin console. A phone exchanges a code for
 * its device credentials (POST /v1/pair), so the QR itself never carries a secret that lasts.
 */
export class PairingService {
  private readonly codes = new Map<string, number>(); // code -> expiresAt
  constructor(
    private readonly ttlMs = 10 * 60_000,
    private readonly throttle = new AttemptThrottle(PAIRING_LIMITS),
  ) {}

  create(): { code: string; expiresAt: string } {
    this.prune();
    let code = "";
    for (let i = 0; i < CODE_LENGTH; i++) code += ALPHABET[randomInt(ALPHABET.length)];
    const expiresAt = Date.now() + this.ttlMs;
    this.codes.set(code, expiresAt);
    return { code, expiresAt: new Date(expiresAt).toISOString() };
  }

  /** Single use. Ugibanje se omeji po odjemalcu (postopno cakanje), globalna meja je zadnja varovalka. */
  consume(input: string, client: ClientId = LOCAL_CLIENT): "ok" | "invalid" | "throttled" {
    if (!this.throttle.allowed(client)) return "throttled";
    const now = Date.now();

    const code = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    const expiresAt = this.codes.get(code);
    if (!expiresAt || expiresAt < now) {
      this.throttle.failure(client);
      return "invalid";
    }
    this.codes.delete(code);
    return "ok";
  }

  private prune(): void {
    const now = Date.now();
    for (const [code, expiresAt] of this.codes) if (expiresAt < now) this.codes.delete(code);
  }
}

export function pairUri(publicUrl: string, code: string, fingerprint?: string): string {
  const base = `httpgateway://pair?url=${encodeURIComponent(publicUrl)}&code=${encodeURIComponent(code)}`;
  // Odtis samopodpisanega certifikata je v QR, da ga telefon pripne.
  if (!fingerprint) return base;
  return `${base}&fp=${encodeURIComponent(fingerprint)}`;
}
