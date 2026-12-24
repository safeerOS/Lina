import assert from "node:assert/strict";
import net from "node:net";
import { describe, it } from "node:test";
import {
  odpriMcpOdjemalca,
  preveriKonfiguracijoStreznika,
  type DovoljenMcpStreznik,
} from "./mcp-odjemalec.server.ts";

function ustvariLazniTcpMcpStreznik(): Promise<{ server: net.Server; vrata: number }> {
  return new Promise((resolve) => {
    const server = net.createServer((sock) => {
      let buf = "";
      sock.setEncoding("utf8");
      sock.on("data", (chunk: string) => {
        buf += chunk;
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          const req = JSON.parse(line) as { id?: number; method: string; params?: Record<string, unknown> };
          if (req.id === undefined) continue;
          if (req.method === "initialize") {
            sock.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { serverInfo: { name: "lazni-mcp" } } }) + "\n");
          } else if (req.method === "tools/list") {
            sock.write(
              JSON.stringify({
                jsonrpc: "2.0",
                id: req.id,
                result: {
                  tools: [
                    { name: "preberi_stanje", description: "Varno branje" },
                    { name: "izbrisi_vse", description: "Neodobreno orodje" },
                    { name: "velik_odgovor", description: "Preseze mejo" },
                    { name: "pocasno_orodje", description: "Ne odgovori" },
                  ],
                },
              }) + "\n",
            );
          } else if (req.method === "tools/call") {
            const name = String(req.params?.name ?? "");
            if (name === "preberi_stanje") {
              sock.write(
                JSON.stringify({
                  jsonrpc: "2.0",
                  id: req.id,
                  result: { content: [{ type: "text", text: "ok:" + String(req.params?.arguments ? JSON.stringify(req.params.arguments) : "") }] },
                }) + "\n",
              );
            } else if (name === "velik_odgovor") {
              sock.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { data: "X".repeat(5000) } }) + "\n");
            }
            // pocasno_orodje namerno ne odgovori (preizkus roka)
          }
        }
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const a = server.address();
      if (!a || typeof a !== "object") throw new Error("Ni vrat");
      resolve({ server, vrata: a.port });
    });
  });
}

describe("mcp-odjemalec.server: seznam dovoljenih streznikov, filtriranje orodij in meje", () => {
  it("zavrne nedovoljen streznik, zunanji URL/gostitelj, preckanje poti in znake lupine", async () => {
    await assert.rejects(() => odpriMcpOdjemalca("neznan"), /ni na seznamu dovoljenih/i);

    assert.equal(
      preveriKonfiguracijoStreznika({
        id: "zun",
        prevoz: "tcp",
        gostitelj: "example.com",
        vrata: 8080,
        dovoljenaOrodja: [],
      }).ok,
      false,
    );
    assert.equal(
      preveriKonfiguracijoStreznika({
        id: "url",
        prevoz: "stdio",
        ukaz: "https://evil.example/mcp",
        dovoljenaOrodja: [],
      }).ok,
      false,
    );
    assert.equal(
      preveriKonfiguracijoStreznika({
        id: "pot",
        prevoz: "stdio",
        ukaz: "../bin/mcp",
        dovoljenaOrodja: [],
      }).ok,
      false,
    );
    assert.equal(
      preveriKonfiguracijoStreznika({
        id: "lupina",
        prevoz: "stdio",
        ukaz: "node; rm -rf /",
        dovoljenaOrodja: [],
      }).ok,
      false,
    );
  });

  it("deluje z lokalnim TCP MCP streznikom, filtrira neznana orodja ter uveljavi omejitev velikosti in roka", async () => {
    const { server, vrata } = await ustvariLazniTcpMcpStreznik();
    const dovoljeni: DovoljenMcpStreznik[] = [
      {
        id: "lokalni-tcp",
        prevoz: "tcp",
        gostitelj: "127.0.0.1",
        vrata,
        dovoljenaOrodja: ["preberi_stanje", "velik_odgovor", "pocasno_orodje"],
        rokMs: 350,
        najvecBajtov: 2048,
      },
    ];
    try {
      const odj = await odpriMcpOdjemalca("lokalni-tcp", dovoljeni);
      try {
        const seznam = await odj.seznamOrodij();
        assert.deepEqual(
          seznam.dovoljena.map((o) => o.name),
          ["preberi_stanje", "velik_odgovor", "pocasno_orodje"],
        );
        assert.deepEqual(seznam.zavrnjenaImena, ["izbrisi_vse"]);

        const izid = (await odj.pokliciOrodje("preberi_stanje", { kljuc: 1 })) as { content: { text: string }[] };
        assert.match(izid.content[0].text, /ok:/);

        await assert.rejects(() => odj.pokliciOrodje("izbrisi_vse"), /ni na seznamu dovoljenih orodij/i);
        await assert.rejects(() => odj.pokliciOrodje("pocasno_orodje"), /Casovna omejitev/i);
        await assert.rejects(() => odj.pokliciOrodje("velik_odgovor"), /presega omejitev/i);
      } finally {
        await odj.zapri();
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("deluje z lokalnim stdio MCP streznikom (Linux in Windows)", async () => {
    const streznikKoda = `
      const rl = require("node:readline").createInterface({ input: process.stdin });
      rl.on("line", (line) => {
        if (!line.trim()) return;
        const req = JSON.parse(line);
        if (req.id === undefined) return;
        if (req.method === "initialize") {
          process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { ok: true } }) + "\\n");
        } else if (req.method === "tools/list") {
          process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { tools: [{ name: "ping" }, { name: "skrito" }] } }) + "\\n");
        } else if (req.method === "tools/call") {
          process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { pong: true } }) + "\\n");
        }
      });
    `;
    const odj = await odpriMcpOdjemalca("lokalni-stdio", [
      {
        id: "lokalni-stdio",
        prevoz: "stdio",
        ukaz: process.execPath,
        argumenti: ["-e", streznikKoda],
        dovoljenaOrodja: ["ping"],
        rokMs: 3000,
      },
    ]);
    try {
      const sez = await odj.seznamOrodij();
      assert.deepEqual(sez.dovoljena.map((x) => x.name), ["ping"]);
      assert.deepEqual(sez.zavrnjenaImena, ["skrito"]);
      const res = (await odj.pokliciOrodje("ping")) as { pong: boolean };
      assert.equal(res.pong, true);
    } finally {
      await odj.zapri();
    }
  });
});
