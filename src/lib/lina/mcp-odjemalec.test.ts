import assert from "node:assert/strict";
import net from "node:net";
import { describe, it } from "node:test";
import {
  McpOdjemalec,
  odpriMcpOdjemalca,
  predogledMcpKlica,
  preveriKonfiguracijoStreznika,
  razvrstiMcpOrodje,
  jePisalnoMcpOrodje,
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

function ustvariLazniMcpSStevcem(): Promise<{ server: net.Server; vrata: number; klici: string[] }> {
  const klici: string[] = [];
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
                    { name: "preberi_stanje" },
                    { name: "zapisi_stanje" },
                    { name: "staro_orodje" },
                    { name: "izbrisi_vse" },
                  ],
                },
              }) + "\n",
            );
          } else if (req.method === "tools/call") {
            const name = String(req.params?.name ?? "");
            klici.push(name);
            sock.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { ok: true, name } }) + "\n");
          }
        }
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const a = server.address();
      if (!a || typeof a !== "object") throw new Error("Ni vrat");
      resolve({ server, vrata: a.port, klici });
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

describe("mcp-odjemalec.server: bralna in pisalna orodja ter predogled klica", () => {
  const osnova = { id: "razvrstitev", prevoz: "tcp" as const, gostitelj: "127.0.0.1", vrata: 9 };

  it("razvrsti bralna in pisalna orodja, ob prekrivanju zmaga pisanje, starejsi seznam je pisanje", () => {
    const s = {
      ...osnova,
      dovoljenaOrodja: ["staro_orodje", "staro_in_bralno", " oboje "],
      bralnaOrodja: ["beri", "staro_in_bralno", "oboje"],
      pisalnaOrodja: ["pisi", "oboje"],
    };
    assert.equal(razvrstiMcpOrodje(s, "beri"), "branje");
    assert.equal(razvrstiMcpOrodje(s, "  beri "), "branje");
    assert.equal(razvrstiMcpOrodje(s, "pisi"), "pisanje");
    assert.equal(razvrstiMcpOrodje(s, "oboje"), "pisanje");
    assert.equal(razvrstiMcpOrodje(s, "staro_orodje"), "pisanje");
    assert.equal(razvrstiMcpOrodje(s, "staro_in_bralno"), "branje");
    assert.equal(razvrstiMcpOrodje(s, "neznano"), null);
    assert.equal(razvrstiMcpOrodje(s, ""), null);
    assert.equal(jePisalnoMcpOrodje(s, "beri"), false);
    assert.equal(jePisalnoMcpOrodje(s, "staro_orodje"), true);
    assert.equal(jePisalnoMcpOrodje(s, "neznano"), false);

    const samoNova = { ...osnova, bralnaOrodja: ["beri"] };
    assert.equal(preveriKonfiguracijoStreznika(samoNova).ok, true);
    assert.equal(razvrstiMcpOrodje(samoNova, "beri"), "branje");
  });

  it("zavrne streznik brez vseh treh seznamov in seznam, ki ni polje", () => {
    const brez = preveriKonfiguracijoStreznika({ ...osnova } as DovoljenMcpStreznik);
    assert.equal(brez.ok, false);
    if (!brez.ok) assert.match(brez.razlog, /Manjka seznam dovoljenih orodij/);

    const napacen = preveriKonfiguracijoStreznika({
      ...osnova,
      bralnaOrodja: "beri",
    } as unknown as DovoljenMcpStreznik);
    assert.equal(napacen.ok, false);

    const napacenStari = preveriKonfiguracijoStreznika({
      ...osnova,
      dovoljenaOrodja: "beri",
      bralnaOrodja: ["beri"],
    } as unknown as DovoljenMcpStreznik);
    assert.equal(napacenStari.ok, false);

    assert.throws(
      () => new McpOdjemalec({ ...osnova } as DovoljenMcpStreznik),
      /Manjka seznam dovoljenih orodij/,
    );
  });

  it("predogled skrije obcutljive kljuce, prenese krozne vrednosti in omeji dolzino", () => {
    const krozni: Record<string, unknown> = { a: 1 };
    krozni.sam = krozni;
    const p = predogledMcpKlica("posta", "ustvari_osnutek", {
      token: "abc-skrivnost",
      password: "geslo-vrednost",
      geslo: "drugo-geslo",
      apiKey: "kljuc-vrednost",
      vgnezdeno: { Authorization: "Bearer xyz", zadeva: "Pozdrav" },
      seznam: [{ cookie: "c=1" }],
      krozni,
      nic: undefined,
    });
    assert.match(p, /MCP streznik "posta"/);
    assert.match(p, /orodje "ustvari_osnutek"/);
    assert.match(p, /\[SKRITO\]/);
    assert.match(p, /\[KROZNO\]/);
    assert.match(p, /Pozdrav/);
    for (const skrivnost of ["abc-skrivnost", "geslo-vrednost", "drugo-geslo", "kljuc-vrednost", "Bearer xyz", "c=1"]) {
      assert.equal(p.includes(skrivnost), false, skrivnost);
    }

    const dolg = predogledMcpKlica("s", "o", { besedilo: "x".repeat(2000) }, 80);
    assert.equal(dolg.length <= 80, true);
    assert.equal(dolg.endsWith("…"), true);
  });

  it("seznamOrodij vrne stopnjo in se vedno zavrne orodja zunaj seznamov", async () => {
    const { server, vrata, klici } = await ustvariLazniMcpSStevcem();
    try {
      const odj = await odpriMcpOdjemalca("stopnje", [
        {
          id: "stopnje",
          prevoz: "tcp",
          gostitelj: "127.0.0.1",
          vrata,
          bralnaOrodja: ["preberi_stanje"],
          pisalnaOrodja: ["zapisi_stanje"],
          dovoljenaOrodja: ["staro_orodje"],
          rokMs: 2000,
        },
      ]);
      try {
        const sez = await odj.seznamOrodij();
        const poImenu = new Map(sez.dovoljena.map((o) => [o.name, o.stopnja]));
        assert.equal(poImenu.get("preberi_stanje"), "branje");
        assert.equal(poImenu.get("zapisi_stanje"), "pisanje");
        assert.equal(poImenu.get("staro_orodje"), "pisanje");
        assert.equal(poImenu.has("izbrisi_vse"), false);
        assert.deepEqual(sez.zavrnjenaImena, ["izbrisi_vse"]);
        assert.equal(klici.length, 0);
      } finally {
        await odj.zapri();
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("ob zahtevi potrditve pisanje brez potrditve ne poslje tools/call, branje in potrjeno pisanje pa", async () => {
    const { server, vrata, klici } = await ustvariLazniMcpSStevcem();
    try {
      const odj = await odpriMcpOdjemalca("potrditev", [
        {
          id: "potrditev",
          prevoz: "tcp",
          gostitelj: "127.0.0.1",
          vrata,
          bralnaOrodja: ["preberi_stanje"],
          pisalnaOrodja: ["zapisi_stanje"],
          dovoljenaOrodja: ["staro_orodje"],
          rokMs: 2000,
        },
      ]);
      try {
        const branje = (await odj.pokliciOrodje("preberi_stanje", { a: 1 }, { zahtevajPotrditevZaPisanje: true })) as {
          ok: boolean;
        };
        assert.equal(branje.ok, true);
        assert.deepEqual(klici, ["preberi_stanje"]);

        await assert.rejects(
          () => odj.pokliciOrodje("zapisi_stanje", { token: "skrita-vrednost", v: 2 }, { zahtevajPotrditevZaPisanje: true }),
          (err: unknown) => {
            assert.ok(err instanceof Error);
            assert.match(err.message, /zahteva potrditev/);
            assert.match(err.message, /MCP streznik "potrditev"/);
            assert.match(err.message, /\[SKRITO\]/);
            assert.equal(err.message.includes("skrita-vrednost"), false);
            return true;
          },
        );
        await assert.rejects(
          () => odj.pokliciOrodje("staro_orodje", {}, { zahtevajPotrditevZaPisanje: true, potrjeno: false }),
          /zahteva potrditev/,
        );
        await assert.rejects(() => odj.pokliciOrodje("izbrisi_vse", {}, { zahtevajPotrditevZaPisanje: true }), /ni na seznamu dovoljenih orodij/);
        assert.deepEqual(klici, ["preberi_stanje"]);

        const pisanje = (await odj.pokliciOrodje(
          "zapisi_stanje",
          { v: 2 },
          { zahtevajPotrditevZaPisanje: true, potrjeno: true },
        )) as { ok: boolean };
        assert.equal(pisanje.ok, true);

        // brez moznosti ostane dosedanje vedenje: dovoljeno pisalno orodje se poklice
        const brez = (await odj.pokliciOrodje("staro_orodje", {})) as { ok: boolean };
        assert.equal(brez.ok, true);
        assert.deepEqual(klici, ["preberi_stanje", "zapisi_stanje", "staro_orodje"]);
      } finally {
        await odj.zapri();
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
