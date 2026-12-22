import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { novKljucApi, sestaviOkoljeOpenLine } from "../../../src/lib/lina/openline-zagon-cista.ts";

const serverDir = fileURLToPath(new URL("..", import.meta.url));
const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach((fn) => fn()));

/** Pravi index.ts v svojem procesu z danim okoljem; vrne naslov, ko streznik poslusa. */
async function zazeni(okolje: (vrata: number, dataDir: string) => Record<string, string>): Promise<string> {
  const vrata = await new Promise<number>((r) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => r(port));
    });
  });
  const otrok = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "src/index.ts"], {
    cwd: serverDir,
    env: { PATH: process.env.PATH, TMPDIR: tmpdir(), ...okolje(vrata, mkdtempSync(path.join(tmpdir(), "gw-lina-"))) },
    detached: true, // tsx ima otroka: ugasne se cela skupina
    stdio: ["ignore", "pipe", "ignore"],
  });
  cleanup.push(() => process.kill(-otrok.pid!, "SIGKILL"));
  await new Promise<void>((r) => {
    let izpis = "";
    otrok.stdout.on("data", (d) => /OpenLine slusa/.test((izpis += d)) && r());
  });
  return `https://127.0.0.1:${vrata}`;
}

describe("prvi racun konzole na streznikovem racunalniku (127.0.0.1)", () => {
  const lastnik = { email: "lastnik@example.com", password: "dolgo-geslo-1" };

  it("streznik z okoljem, kot ga sestavi Lina: brez kljuca zavrnjeno, z Lininim kljucem dela; Linina pot racuna ne rabi", async () => {
    const kljuc = novKljucApi();
    const naslov = await zazeni((vrata, dataDir) => sestaviOkoljeOpenLine({
      kljucApi: kljuc, naslov: "127.0.0.1", vrata, dataDir, linaNaslov: "127.0.0.1", linaVrata: 8443,
      linaZeton: "ZetonPrimer_0123456789", linaOdtis: "ab".repeat(32), dovoljeni: { nacin: "vse", stevilke: [] },
    }));
    const klic = (pot: string) => request(naslov).post(pot).disableTLSCerts();
    const stanje = async () => (await request(naslov).get("/v1/auth/status").disableTLSCerts()).body;
    expect(await stanje()).toMatchObject({ setupRequired: true, setupKeyRequired: true });
    expect((await klic("/v1/auth/setup").send(lastnik)).status).toBe(401);
    expect((await stanje()).setupRequired).toBe(true);
    // Lina racuna ne ustvarja: seznanitev telefona gre s kljucem
    expect((await klic("/v1/pairing").set("x-api-key", kljuc).send({})).status).toBe(201);
    expect((await klic("/v1/auth/setup").send({ ...lastnik, setupKey: kljuc })).status).toBe(200);
  }, 20_000);

  it("samostojni streznik ostane, kot je: prvi racun na tem racunalniku brez kljuca", async () => {
    const naslov = await zazeni((vrata, dataDir) => ({ HTTP_GATEWAY_API_KEY: novKljucApi(), PORT: String(vrata), DATA_DIR: dataDir }));
    expect((await request(naslov).get("/v1/auth/status").disableTLSCerts()).body).toMatchObject({ setupRequired: true, setupKeyRequired: false });
    expect((await request(naslov).post("/v1/auth/setup").disableTLSCerts().send(lastnik)).status).toBe(200);
  }, 20_000);
});
