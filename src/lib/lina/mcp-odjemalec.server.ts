/**
 * JSON-RPC 2.0 MCP odjemalec s strogim seznamom dovoljenih lokalnih streznikov (0.2.64).
 * - Privzeti seznam dovoljenih streznikov je prazen (zavrne neznane ukaze, poti in zunanje URL-je).
 * - Podpira stdio (Linux + Windows), lokalni TCP 127.0.0.1/::1 (Linux + Windows) in Unix socket (Linux/macOS).
 * - Brez samodejnega uvoza neznanih orodij: dovoljena so izkljucno imena iz dovoljenaOrodja.
 * - Omejitev velikosti odgovora in casovna omejitev za vsak klic.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import net, { type Socket } from "node:net";
import path from "node:path";
import { jeWindows } from "./platforma.server.ts";

export const MCP_ODJEMALEC_ROK_MS = 10_000;
export const MCP_ODJEMALEC_NAJVEC_BAJTOV = 256 * 1024;
export const MCP_PROTOKOL = "2024-11-05";

export type DovoljenMcpStreznik =
  | {
      id: string;
      prevoz: "stdio";
      ukaz: string;
      argumenti?: readonly string[];
      delovnaMapa?: string;
      /** Celotno okolje podrejenega procesa; brez tega dobi samo PATH, HOME in zacasno mapo. */
      okolje?: Readonly<Record<string, string>>;
      /** Streznik v svoji skupini procesov: zaprtje ustavi tudi njegove potomce (ne na Windows). */
      lastnaSkupina?: boolean;
      dovoljenaOrodja: readonly string[];
      rokMs?: number;
      najvecBajtov?: number;
    }
  | {
      id: string;
      prevoz: "tcp";
      gostitelj?: string;
      vrata: number;
      dovoljenaOrodja: readonly string[];
      rokMs?: number;
      najvecBajtov?: number;
    }
  | {
      id: string;
      prevoz: "unix";
      potVticnice: string;
      dovoljenaOrodja: readonly string[];
      rokMs?: number;
      najvecBajtov?: number;
    };

export type OpisMcpOrodja = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export type IzidSeznamaOrodij = {
  dovoljena: OpisMcpOrodja[];
  zavrnjenaImena: string[];
};

type CakajociKlic = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  casovnik: ReturnType<typeof setTimeout>;
};

const LOKALNI_GOSTITELJI = new Set(["127.0.0.1", "::1", "localhost"]);
const PREPOVEDANI_ZNAKI_UKAZA = /[;&|`$<>\r\n\0]/;

export function preveriKonfiguracijoStreznika(s: DovoljenMcpStreznik): { ok: true } | { ok: false; razlog: string } {
  if (!s.id || !/^[a-zA-Z0-9._-]{1,64}$/.test(s.id)) {
    return { ok: false, razlog: "Neveljaven ID MCP streznika." };
  }
  if (!Array.isArray(s.dovoljenaOrodja)) {
    return { ok: false, razlog: "Manjka seznam dovoljenih orodij." };
  }
  if (s.prevoz === "stdio") {
    if (!s.ukaz || !s.ukaz.trim() || PREPOVEDANI_ZNAKI_UKAZA.test(s.ukaz)) {
      return { ok: false, razlog: "Neveljaven ali nevaren ukaz za stdio MCP streznik." };
    }
    if (/^https?:\/\//i.test(s.ukaz)) {
      return { ok: false, razlog: "Zunanji URL ni dovoljen kot ukaz MCP streznika." };
    }
    const deli = s.ukaz.split(/[\\/]/);
    if (deli.includes("..")) {
      return { ok: false, razlog: "Preckanje poti (..) v ukazu MCP streznika ni dovoljeno." };
    }
    if (s.delovnaMapa && (s.delovnaMapa.includes("\0") || s.delovnaMapa.split(/[\\/]/).includes(".."))) {
      return { ok: false, razlog: "Neveljavna delovna mapa za MCP streznik." };
    }
    return { ok: true };
  }
  if (s.prevoz === "tcp") {
    const gostitelj = (s.gostitelj ?? "127.0.0.1").trim().toLowerCase();
    if (!LOKALNI_GOSTITELJI.has(gostitelj)) {
      return { ok: false, razlog: "MCP TCP odjemalec dovoli samo lokalni naslov (127.0.0.1 / ::1 / localhost)." };
    }
    if (!Number.isInteger(s.vrata) || s.vrata < 1 || s.vrata > 65535) {
      return { ok: false, razlog: "Neveljavna TCP vrata MCP streznika." };
    }
    return { ok: true };
  }
  if (s.prevoz === "unix") {
    if (!s.potVticnice || s.potVticnice.includes("\0") || s.potVticnice.split(/[\\/]/).includes("..")) {
      return { ok: false, razlog: "Neveljavna pot Unix vticnice MCP streznika." };
    }
    return { ok: true };
  }
  return { ok: false, razlog: "Nepodprt prevoz MCP streznika." };
}

/**
 * JSON-RPC 2.0 MCP odjemalec za en dovoljen lokalni streznik.
 */
export class McpOdjemalec {
  private readonly cfg: DovoljenMcpStreznik;
  private readonly dovoljena: ReadonlySet<string>;
  private readonly rokMs: number;
  private readonly najvecBajtov: number;
  private proces: ChildProcessWithoutNullStreams | null = null;
  private vticnica: Socket | null = null;
  private medpomnilnik = "";
  private naslednjiId = 1;
  private readonly cakajoci = new Map<number, CakajociKlic>();
  private zaprto = false;
  private zapiranje: Promise<void> | null = null;
  private ubij: ((signal: NodeJS.Signals) => void) | null = null;

  constructor(cfg: DovoljenMcpStreznik) {
    const pre = preveriKonfiguracijoStreznika(cfg);
    if (!pre.ok) throw new Error(pre.razlog);
    this.cfg = cfg;
    this.dovoljena = new Set(cfg.dovoljenaOrodja.map((x) => x.trim()).filter(Boolean));
    this.rokMs = Math.max(200, Math.min(60_000, Math.floor(cfg.rokMs ?? MCP_ODJEMALEC_ROK_MS)));
    this.najvecBajtov = Math.max(1024, Math.min(4 * 1024 * 1024, Math.floor(cfg.najvecBajtov ?? MCP_ODJEMALEC_NAJVEC_BAJTOV)));
  }

  async povezi(): Promise<void> {
    if (this.zaprto) throw new Error("MCP odjemalec je ze zaprt.");
    if (this.proces || this.vticnica) return;

    const cfg = this.cfg;
    if (cfg.prevoz === "stdio") {
      const child = spawn(cfg.ukaz, [...(cfg.argumenti ?? [])], {
        cwd: cfg.delovnaMapa ? path.resolve(cfg.delovnaMapa) : undefined,
        shell: false,
        detached: cfg.lastnaSkupina === true && !jeWindows(), // na Windows bi odprl svoje konzolno okno
        stdio: ["pipe", "pipe", "pipe"],
        env: cfg.okolje ?? {
          PATH: process.env.PATH ?? "",
          HOME: process.env.HOME ?? "",
          USERPROFILE: process.env.USERPROFILE ?? "",
          SYSTEMROOT: process.env.SYSTEMROOT ?? "",
          TMPDIR: process.env.TMPDIR ?? process.env.TEMP ?? "",
        },
      });
      this.proces = child;
      // z lastno skupino signal dobijo tudi potomci streznika; brez nje samo streznik
      const ubij = (signal: NodeJS.Signals) => {
        try {
          if (cfg.lastnaSkupina === true && child.pid && !jeWindows()) process.kill(-child.pid, signal);
          else child.kill(signal);
        } catch {
          /* skupine ali procesa ni vec */
        }
      };
      this.ubij = ubij;
      const obIzhoduLine = () => ubij("SIGKILL"); // process.exit ne pocaka na zapri(): streznik, ki prezre zaprt stdin, bi ostal
      process.once("exit", obIzhoduLine);
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (kos: string) => this.naPodatke(kos));
      child.on("error", (err) => {
        if (child.pid === undefined) process.off("exit", obIzhoduLine); // neuspel zagon: dogodka »exit« ne bo
        this.zavrniVse(new Error(`Napaka stdio MCP procesa: ${err.message}`));
      });
      child.stderr.resume(); // neprebrana cev stderr bi zgovoren streznik ustavila
      child.stdin.on("error", (err) => this.zavrniVse(new Error(`Napaka stdio MCP procesa: ${err.message}`)));
      child.on("exit", (code) => {
        process.off("exit", obIzhoduLine);
        if (cfg.lastnaSkupina === true) ubij("SIGKILL"); // potomec, ki je SIGTERM prezrl
        child.stdout.destroy(); // cev, ki jo drzi potomec, bi sicer zadrzala Lino
        child.stderr.destroy();
        if (this.proces === child) this.proces = null; // poznejsi klic je zavrnjen takoj, ne po roku
        this.zavrniVse(new Error(`MCP stdio streznik se je koncal (koda ${code ?? "null"}).`));
      });
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const sock =
        cfg.prevoz === "tcp"
          ? net.createConnection({ host: cfg.gostitelj ?? "127.0.0.1", port: cfg.vrata })
          : net.createConnection({ path: cfg.potVticnice });

      const cas = setTimeout(() => {
        sock.destroy();
        reject(new Error("Casovna omejitev povezave na MCP streznik."));
      }, this.rokMs);
      cas.unref?.();

      sock.once("connect", () => {
        clearTimeout(cas);
        this.vticnica = sock;
        sock.setEncoding("utf8");
        sock.on("data", (kos: string) => this.naPodatke(kos));
        sock.on("error", (err) => this.zavrniVse(new Error(`Napaka MCP povezave: ${err.message}`)));
        sock.on("close", () => this.zavrniVse(new Error("MCP povezava zaprta.")));
        resolve();
      });
      sock.once("error", (err) => {
        clearTimeout(cas);
        reject(new Error(`Povezava na MCP streznik ni uspela: ${err.message}`));
      });
    });
  }

  private naPodatke(kos: string): void {
    this.medpomnilnik += kos;
    if (Buffer.byteLength(this.medpomnilnik, "utf8") > this.najvecBajtov) {
      this.medpomnilnik = "";
      const err = new Error(`Odgovor MCP streznika presega omejitev ${this.najvecBajtov} bajtov.`);
      this.zavrniVse(err);
      void this.zapri();
      return;
    }
    let idx: number;
    while ((idx = this.medpomnilnik.indexOf("\n")) >= 0) {
      const vrstica = this.medpomnilnik.slice(0, idx).trim();
      this.medpomnilnik = this.medpomnilnik.slice(idx + 1);
      if (!vrstica) continue;
      let sporocilo: Record<string, unknown>;
      try {
        sporocilo = JSON.parse(vrstica) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (!sporocilo || typeof sporocilo !== "object") continue; // »null« ali stevilo je veljaven JSON, ni pa sporocilo
      const id = typeof sporocilo.id === "number" ? sporocilo.id : null;
      if (id === null) continue;
      const cak = this.cakajoci.get(id);
      if (!cak) continue;
      this.cakajoci.delete(id);
      clearTimeout(cak.casovnik);
      if (sporocilo.error && typeof sporocilo.error === "object") {
        const sp = (sporocilo.error as Record<string, unknown>).message;
        const msg = typeof sp === "string" ? sp : "Napaka MCP streznika"; // String() na tujem predmetu lahko vrze
        cak.reject(new Error(msg));
      } else {
        cak.resolve(sporocilo.result);
      }
    }
  }

  private zavrniVse(err: Error): void {
    for (const [id, cak] of this.cakajoci.entries()) {
      clearTimeout(cak.casovnik);
      this.cakajoci.delete(id);
      cak.reject(err);
    }
  }

  private posljiVrstico(vsebina: Record<string, unknown>): void {
    const niz = `${JSON.stringify(vsebina)}\n`;
    if (this.proces) {
      this.proces.stdin.write(niz);
    } else if (this.vticnica) {
      this.vticnica.write(niz);
    } else {
      throw new Error("MCP odjemalec ni povezan.");
    }
  }

  private zahteva(method: string, params?: Record<string, unknown>): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = this.naslednjiId++;
      const casovnik = setTimeout(() => {
        this.cakajoci.delete(id);
        reject(new Error(`Casovna omejitev MCP zahteve (${method}).`));
      }, this.rokMs);
      casovnik.unref?.();
      this.cakajoci.set(id, { resolve, reject, casovnik });
      try {
        this.posljiVrstico({ jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) });
      } catch (err) {
        clearTimeout(casovnik);
        this.cakajoci.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async inicializiraj(): Promise<Record<string, unknown>> {
    await this.povezi();
    const res = (await this.zahteva("initialize", {
      protocolVersion: MCP_PROTOKOL,
      capabilities: {},
      clientInfo: { name: "lina-mcp-odjemalec", version: "0.2.64" },
    })) as Record<string, unknown>;
    this.posljiVrstico({ jsonrpc: "2.0", method: "notifications/initialized" });
    return res ?? {};
  }

  /** Vrne samo eksplicitno dovoljena orodja; neznana orodja se ne uvozijo samodejno. */
  async seznamOrodij(): Promise<IzidSeznamaOrodij> {
    const res = (await this.zahteva("tools/list", {})) as { tools?: unknown[] } | null;
    const vsa = Array.isArray(res?.tools) ? res.tools : [];
    const dovoljena: OpisMcpOrodja[] = [];
    const zavrnjenaImena: string[] = [];

    for (const raw of vsa) {
      if (!raw || typeof raw !== "object") continue;
      const obj = raw as Record<string, unknown>;
      const name = typeof obj.name === "string" ? obj.name.trim() : "";
      if (!name) continue;
      if (!this.dovoljena.has(name)) {
        zavrnjenaImena.push(name);
        continue;
      }
      dovoljena.push({
        name,
        ...(typeof obj.description === "string" ? { description: obj.description } : {}),
        ...(obj.inputSchema && typeof obj.inputSchema === "object"
          ? { inputSchema: obj.inputSchema as Record<string, unknown> }
          : {}),
      });
    }
    return { dovoljena, zavrnjenaImena };
  }

  /** Poklice izkljucno orodje iz seznama dovoljenaOrodja. */
  async pokliciOrodje(imeOrodja: string, argumenti: Record<string, unknown> = {}): Promise<unknown> {
    if (!this.dovoljena.has(imeOrodja)) {
      throw new Error(`MCP orodje "${imeOrodja}" ni na seznamu dovoljenih orodij.`);
    }
    return await this.zahteva("tools/call", { name: imeOrodja, arguments: argumenti });
  }

  /** Vsak klic vrne isto obljubo: kdor zapre drugi, pocaka na konec procesa in ne vrne prej. */
  zapri(): Promise<void> {
    return (this.zapiranje ??= this.zapriEnkrat());
  }

  private async zapriEnkrat(): Promise<void> {
    this.zaprto = true;
    this.zavrniVse(new Error("MCP odjemalec je zaprt."));
    if (this.vticnica) {
      this.vticnica.destroy();
      this.vticnica = null;
    }
    if (this.proces) {
      const p = this.proces;
      this.proces = null;
      const ubij = this.ubij ?? ((signal: NodeJS.Signals) => void p.kill(signal));
      p.stdin.end();
      ubij("SIGTERM");
      // pocakaj na izhod; proces, ki SIGTERM prezre, po roku dobi SIGKILL; ce jedro izhoda ne javi, po se enem roku ne cakamo vec
      await new Promise<void>((konec) => {
        if (p.exitCode !== null || p.signalCode !== null) return konec();
        const cas = setTimeout(() => ubij("SIGKILL"), 1500);
        const obup = setTimeout(konec, 4500);
        p.once("exit", () => {
          clearTimeout(cas);
          clearTimeout(obup);
          konec();
        });
      });
    }
  }
}

/**
 * Odpre MCP odjemalca samo za streznik, ki je eksplicitno na seznamu dovoljenih (privzeto prazen).
 */
export async function odpriMcpOdjemalca(
  idStreznika: string,
  dovoljeniStrezniki: readonly DovoljenMcpStreznik[] = [],
): Promise<McpOdjemalec> {
  const najden = dovoljeniStrezniki.find((s) => s.id === idStreznika);
  if (!najden) {
    throw new Error(`MCP streznik "${idStreznika}" ni na seznamu dovoljenih streznikov.`);
  }
  const odj = new McpOdjemalec(najden);
  await odj.inicializiraj();
  return odj;
}
