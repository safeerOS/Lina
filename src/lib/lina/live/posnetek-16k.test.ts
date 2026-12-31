/**
 * Pot telefona (Live seja) dobi stalne stavke kot 16-kHz PCM: sinteza zapiše tudi 16-kHz različico,
 * posnetekPcm16 jo bere naravnost; ce razlicice ni (star posnetek), se 8 kHz posnetek prevzorci.
 * Preizkusi gredo skozi pripraviZvok z laznim izvajalcem (brez omrezja).
 */
import "../preizkus-podrobni-potek.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { mapaZvoka, nastaviSintezoZaPreizkus, pocakajGlas, pripraviZvok, ustaviCiscenjeZvoka } from "../glas.server.ts";
import { posnetekPcm16 } from "./posnetek.server.ts";

process.env.LINA_LLM = "0";
const KOREN = mkdtempSync(path.join(tmpdir(), "lina-posnetek-16k-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const dirs: string[] = [];

afterEach(async () => {
  nastaviSintezoZaPreizkus(null);
  while (dirs.length) {
    const dir = dirs.pop() as string;
    await pocakajGlas(dir);
    ustaviCiscenjeZvoka(dir);
  }
});

async function scratch(): Promise<string> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  dirs.push(dir);
  return dir;
}

/** Lazni izvajalec sinteze: 0,1 s tona, 2400 vzorcev PCM 24 kHz. */
function lazniGlas(): void {
  nastaviSintezoZaPreizkus(async () => {
    const pcm = Buffer.alloc(4800);
    for (let i = 0; i < 2400; i += 1) pcm.writeInt16LE(Math.round(8000 * Math.sin(i / 8)), i * 2);
    return pcm;
  });
}

describe("posnetekPcm16: pot telefona dobi 16 kHz", { concurrency: 1 }, () => {
  it("sinteza zapisse tudi 16-kHz razlicico in posnetekPcm16 vrne 16-kHz PCM", async () => {
    const dir = await scratch();
    lazniGlas();
    const kljuc = await pripraviZvok("Zapisala sem mizo.", dir);
    const pcm = await posnetekPcm16(dir)("Zapisala sem mizo.");
    assert.ok(pcm, "posnetek mora biti na voljo");
    // 0,1 s tona: 2400 vzorcev 24 kHz -> 1600 vzorcev 16 kHz -> 3200 bajtov PCM 16-bit
    // (pri 8 kHz bi bilo 1600 bajtov, pri 24 kHz 4800: dolzina dokaze 16 kHz).
    assert.equal(pcm.length, 3200);
  });

  it("ce 16-kHz razlicice ni (star posnetek), se 8-kHz posnetek prevzorci na 16 kHz", async () => {
    const dir = await scratch();
    lazniGlas();
    const kljuc = await pripraviZvok("Zapisala sem mizo.", dir);
    await unlink(path.join(mapaZvoka(dir), `${kljuc}.16k.wav`));
    const pcm = await posnetekPcm16(dir)("Zapisala sem mizo.");
    assert.ok(pcm, "prevzorceni posnetek mora biti na voljo");
    // Prevzorcevalnik 8->16 kHz da priblizno dvakrat toliko vzorcev (0,1 s pri 16 kHz).
    assert.ok(pcm.length >= 3000 && pcm.length <= 3300, `dolzina ${pcm.length} ni blizu 0,1 s pri 16 kHz`);
  });
});
