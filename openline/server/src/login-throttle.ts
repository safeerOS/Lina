import { createHmac, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

/**
 * Omejevanje ugibanja gesel in kod za seznanitev (NALOGA-98a).
 *
 * Prej je bila meja ena za ves streznik (10 napak na minuto): napadalec je z 10 napacnimi gesli zaklenil prijavo vsem.
 * Zdaj se steje loceno po odjemalcu (IP) in po racunu, s postopnim podaljsevanjem cakanja. Zavrnjen poskus se ne steje
 * in ne klice preverbe gesla. Globalna meja ostane kot zadnja varovalka nad mejo enega odjemalca: en napadalec z znanim
 * IP je ne doseze; brez TRUSTED_PROXY_HEADER pa so vsi obiskovalci tunela en neznan odjemalec in en napadalec jo lahko
 * (samo za neznane obiskovalce tunela: ti imajo svoje globalno okno, prepoznani odjemalci svoje).
 * Kogar napadalec ne more zakleniti: neposredno prijavo na tem racunalniku (brez tunela; zanjo velja samo lastno vedro
 * "local", ne meja racuna in ne globalna) in napravo, ki se je v ta racun ze prijavila (piskotek znane naprave, glej
 * AuthService): zanjo velja samo lastno vedro znanih naprav tega racuna, ki ga napadalec brez piskotka ne doseze.
 */

/** Kdo poskusa. `key` je kljuc vedra po odjemalcu; null = odjemalca ni mogoce lociti (tunel brez zaupane glave). */
export interface ClientId {
  key: string | null;
  local: boolean;
}

export const LOCAL_CLIENT: ClientId = { key: "local", local: true };

/** Glave, ki jih lahko upravljavec dovoli kot vir IP za posrednikom na tem racunalniku. */
export type TrustedProxyHeader = "cf-connecting-ip" | "x-real-ip" | "x-forwarded-for";

const PROXY_HEADERS = ["x-forwarded-for", "forwarded", "x-real-ip", "cf-connecting-ip", "tailscale-funnel-request"];

export function parseTrustedProxyHeader(value: string | undefined): TrustedProxyHeader | undefined {
  const v = value?.trim().toLowerCase();
  if (!v) return undefined;
  if (v === "cf-connecting-ip" || v === "x-real-ip" || v === "x-forwarded-for") return v;
  throw new Error("TRUSTED_PROXY_HEADER sme biti cf-connecting-ip, x-real-ip ali x-forwarded-for");
}

function normalizeAddress(address: string): string {
  const a = address.trim().toLowerCase();
  return a.startsWith("::ffff:") && isIP(a.slice(7)) === 4 ? a.slice(7) : a;
}

/** Kljuc vedra: IPv4 cel naslov, IPv6 omrezje /64 (en odjemalec ima obicajno cel /64 in bi z menjavo naslova obsel mejo). */
function addressKey(address: string): string {
  if (isIP(address) !== 6) return `ip:${address || "?"}`;
  const [head = "", tail = ""] = address.split("::");
  const h = head ? head.split(":") : [];
  const t = address.includes("::") && tail ? tail.split(":") : [];
  const full = address.includes("::") ? [...h, ...Array(8 - h.length - t.length).fill("0"), ...t] : h;
  return `ip6:${full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * Od kod je zahteva. Glavam posrednika se verjame samo, ce je povezava z loopbacka (posrednik tece na tem racunalniku)
 * IN je upravljavec glavo izrecno dovolil (TRUSTED_PROXY_HEADER). Pri X-Forwarded-For velja zadnji vnos (dodal ga je
 * posrednik); prve vnose lahko poslje obiskovalec sam. Brez zaupane glave so vsi obiskovalci tunela en neznan odjemalec.
 */
export function clientId(
  request: { headers: IncomingMessage["headers"]; socket: { remoteAddress?: string } },
  trusted?: TrustedProxyHeader,
): ClientId {
  const address = normalizeAddress(request.socket.remoteAddress ?? "");
  const loopback = address === "127.0.0.1" || address === "::1";
  if (!loopback) return { key: addressKey(address), local: false };
  const proxied = PROXY_HEADERS.some((h) => Boolean(request.headers[h]));
  if (!proxied) return LOCAL_CLIENT;
  if (!trusted) return { key: null, local: false };
  const raw = request.headers[trusted];
  const text = Array.isArray(raw) ? raw[raw.length - 1] : raw;
  const value = trusted === "x-forwarded-for" ? text?.split(",").pop() : text;
  const ip = normalizeAddress(value ?? "");
  return isIP(ip) ? { key: addressKey(ip), local: false } : { key: null, local: false };
}

interface Bucket {
  failures: number;
  blockedUntil: number;
  lastFailure: number;
}

export interface BucketLimits {
  /** Toliko napak brez cakanja. */
  free: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** Po toliko casu brez napak se vedro pozabi. */
  forgetMs: number;
}

/** Vedra z omejenim stevilom kljucev (kljuce doloca napadalec: IP, e-posta). */
class Buckets {
  private readonly map = new Map<string, Bucket>();

  constructor(
    private readonly limits: BucketLimits,
    private readonly maxKeys: number,
  ) {}

  private live(key: string, now: number): Bucket | undefined {
    const b = this.map.get(key);
    if (b && now - b.lastFailure >= this.limits.forgetMs && now >= b.blockedUntil) {
      this.map.delete(key);
      return undefined;
    }
    return b;
  }

  waitMs(key: string, now: number): number {
    const b = this.live(key, now);
    return b ? Math.max(0, b.blockedUntil - now) : 0;
  }

  /** Vrne cakanje, ki ga je ta napaka sprozila (0 = se v prostih napakah). */
  fail(key: string, now: number): number {
    let b = this.live(key, now);
    if (!b) {
      this.makeRoom(now);
      b = { failures: 0, blockedUntil: 0, lastFailure: now };
      this.map.set(key, b);
    }
    b.failures += 1;
    b.lastFailure = now;
    const over = b.failures - this.limits.free;
    if (over <= 0) return 0;
    const delay = Math.min(this.limits.maxDelayMs, this.limits.baseDelayMs * 2 ** Math.min(over - 1, 30));
    b.blockedUntil = now + delay;
    return delay;
  }

  clear(key: string): void {
    this.map.delete(key);
  }

  get size(): number {
    return this.map.size;
  }

  private makeRoom(now: number): void {
    if (this.map.size < this.maxKeys) return;
    for (const key of [...this.map.keys()]) this.live(key, now);
    // Se vedno polno: najprej odide najstarejse vedro, ki ne caka (zaklenjenega napadalec ne izrine z novimi kljuci).
    for (const [key, b] of this.map) {
      if (this.map.size < this.maxKeys) return;
      if (b.blockedUntil <= now) this.map.delete(key);
    }
    while (this.map.size >= this.maxKeys) this.map.delete(this.map.keys().next().value!);
  }
}

export interface ThrottleOptions {
  client: BucketLimits;
  account?: BucketLimits;
  /** Zadnja varovalka: najvec toliko napak na minuto skupaj (brez neposrednih lokalnih). */
  globalPerMinute: number;
  maxKeys?: number;
  /** Ime v dnevniku (prijava, seznanitev). */
  label: string;
  now?: () => number;
  log?: (line: string) => void;
  logEveryMs?: number;
}

export class AttemptThrottle {
  private readonly clients: Buckets;
  private readonly accounts?: Buckets;
  /** Loceno od `accounts`: e-posta je poljuben niz, zato si kljuca ne smeta deliti prostora (NALOGA-98d, T1). */
  private readonly knownDevices?: Buckets;
  /** Loceni okni: poplava anonimnega tunela (brez zaupane glave) ne zaklene prepoznanih odjemalcev in obratno (NALOGA-98d, T2). */
  private globalFailures: Record<"anon" | "ident", number[]> = { anon: [], ident: [] };
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private lastLog = Number.NEGATIVE_INFINITY;
  private suppressed = 0;
  /** Sol za odtis racuna v dnevniku: znanega e-naslova ni mogoce preveriti s slovarjem. */
  private readonly logSalt = randomBytes(16);

  constructor(private readonly options: ThrottleOptions) {
    const maxKeys = options.maxKeys ?? 10_000;
    this.clients = new Buckets(options.client, maxKeys);
    if (options.account) {
      this.accounts = new Buckets(options.account, maxKeys);
      this.knownDevices = new Buckets(options.account, maxKeys);
    }
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((line) => console.warn(line));
  }

  /**
   * Ali je poskus dovoljen. Zavrnjen poskus se ne steje. `knownDevice`: naprava se je v ta racun ze prijavila
   * (dokaz je piskotek, vezan na racun in geslo) - zanjo meje tega racuna ne veljajo.
   */
  allowed(client: ClientId, account?: string, knownDevice = false): boolean {
    const now = this.now();
    const known = this.knownKey(account, knownDevice);
    if (known) return !this.knownDevices || this.knownDevices.waitMs(known, now) === 0;
    if (client.key && this.clients.waitMs(client.key, now) > 0) return false;
    if (client.local) return true;
    const acc = this.accountKey(account);
    if (acc && this.accounts && this.accounts.waitMs(acc, now) > 0) return false;
    const window = client.key ? "ident" : "anon";
    this.globalFailures[window] = this.globalFailures[window].filter((at) => now - at < 60_000);
    if (this.globalFailures[window].length < this.options.globalPerMinute) return true;
    // Razprsen napad (veliko racunov ali naslovov) ne sprozi nobenega vedra: zapis ob globalni zavrnitvi.
    this.suspicious(now, client, account, `globalna meja ${this.options.globalPerMinute}/min`);
    return false;
  }

  failure(client: ClientId, account?: string, knownDevice = false): void {
    const now = this.now();
    // Napake znane naprave gredo v njeno vedro: ne zaklenejo racuna drugim, imetnik piskotka pa ne ugiba brez meje.
    const known = this.knownKey(account, knownDevice);
    if (known) {
      const wait = this.knownDevices?.fail(known, now) ?? 0;
      if (wait) this.suspicious(now, client, account, `znana naprava cakanje=${Math.ceil(wait / 1000)}s`);
      return;
    }
    const waits: string[] = [];
    if (client.key) {
      const wait = this.clients.fail(client.key, now);
      if (wait) waits.push(`odjemalec cakanje=${Math.ceil(wait / 1000)}s`);
    }
    if (!client.local) {
      const acc = this.accountKey(account);
      if (acc && this.accounts) {
        const wait = this.accounts.fail(acc, now);
        if (wait) waits.push(`racun cakanje=${Math.ceil(wait / 1000)}s`);
      }
      this.globalFailures[client.key ? "ident" : "anon"].push(now);
    }
    if (waits.length) this.suspicious(now, client, account, waits.join(" "));
  }

  /**
   * Uspeh pocisti samo vedro racuna (oz. vedro znanih naprav, ce je uspela znana naprava). Vedro odjemalca ostane:
   * uspeh na svojem racunu ne odpusti ugibanja tujih; uspeh znane naprave ne odklene racuna napadalcu.
   */
  success(account?: string, knownDevice = false): void {
    const known = this.knownKey(account, knownDevice);
    if (known) this.knownDevices?.clear(known);
    else {
      const acc = this.accountKey(account);
      if (acc) this.accounts?.clear(acc);
    }
  }

  private knownKey(account: string | undefined, knownDevice: boolean): string | undefined {
    const acc = this.accountKey(account);
    return knownDevice ? acc : undefined;
  }

  private accountKey(account: string | undefined): string | undefined {
    const a = account?.trim().toLowerCase();
    return a ? a : undefined;
  }

  /** Sumljiv poskus v dnevnik: brez gesla in brez e-poste (samo kratek odtis), najvec ena vrstica na logEveryMs. */
  private suspicious(now: number, client: ClientId, account: string | undefined, what: string): void {
    if (now - this.lastLog < (this.options.logEveryMs ?? 10_000)) {
      this.suppressed += 1;
      return;
    }
    const acc = this.accountKey(account);
    const tag = acc ? createHmac("sha256", this.logSalt).update(acc).digest("hex").slice(0, 8) : "-";
    const who = client.key ?? "tunel-neznan"; // kljuc je naslov vticnice ali IP, preverjen z isIP
    const more = this.suppressed ? ` (+${this.suppressed} podobnih)` : "";
    this.suppressed = 0;
    this.lastLog = now;
    this.log(`[${this.options.label}] omejitev poskusov: ${who} racun#${tag} ${what}${more}`);
  }
}

export const LOGIN_LIMITS: ThrottleOptions = {
  label: "prijava",
  // 5 napak prosto, nato 1 s, 2 s, 4 s ... najvec 15 min.
  client: { free: 5, baseDelayMs: 1_000, maxDelayMs: 15 * 60_000, forgetMs: 30 * 60_000 },
  account: { free: 10, baseDelayMs: 1_000, maxDelayMs: 15 * 60_000, forgetMs: 30 * 60_000 },
  globalPerMinute: 100,
};

export const PAIRING_LIMITS: ThrottleOptions = {
  label: "seznanitev",
  client: { free: 5, baseDelayMs: 1_000, maxDelayMs: 15 * 60_000, forgetMs: 30 * 60_000 },
  // Kot prej (20): en odjemalec v minuti naredi najvec ~11 napak (5 + 1, 2, 4 ... s), zato je sam ne doseze.
  globalPerMinute: 20,
};
