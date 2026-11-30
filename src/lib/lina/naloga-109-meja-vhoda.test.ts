// NALOGA-109 (3): lasten streznik dobi cel vhod do najvecVhoda (asistentka: 50 000, asistent-pogovor.server.ts), brez nje ostane 4000.
// Dokaz s pravim laznim streznikom HTTP na 127.0.0.1 (pravi fetch, ne nadomestek): mejo je odpravila ze NALOGA-96 (providers.ts mejaVhoda).
import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { callProvider } from "./providers.ts";

describe("NALOGA-109: meja vhoda lastnega streznika", () => {
  it("vhod 10 000 znakov z najvecVhoda 50 000 pride cel do streznika; kontrola brez najvecVhoda: 4000", async () => {
    const prejeto: string[] = [];
    const s = createServer((req: IncomingMessage, res) => {
      let telo = "";
      req.setEncoding("utf8");
      req.on("data", (d: string) => { telo += d; });
      req.on("end", () => {
        prejeto.push((JSON.parse(telo) as { messages: Array<{ content: string }> }).messages.at(-1)!.content);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }));
      });
    });
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    try {
      const naslov = `http://127.0.0.1:${(s.address() as AddressInfo).port}/v1`;
      const vhod = "a".repeat(10_000);
      const r = await callProvider({ provider: "custom", model: "lokalni", key: "", naslov, vsebinaKlica: false, text: vhod, najvecVhoda: 50_000 });
      assert.equal(r.ok, true, JSON.stringify(r));
      const r2 = await callProvider({ provider: "custom", model: "lokalni", key: "", naslov, vsebinaKlica: false, text: vhod });
      assert.equal(r2.ok, true, JSON.stringify(r2));
      assert.equal(prejeto.length, 2, "oba klica sta prisla do streznika");
      assert.equal(prejeto[0]!.length, 10_000);
      assert.equal(prejeto[0], vhod);
      assert.equal(prejeto[1]!.length, 4000, "klic brez najvecVhoda ostane pri privzeti meji");
    } finally {
      s.closeAllConnections();
      await new Promise((r) => s.close(r));
    }
  });
});
