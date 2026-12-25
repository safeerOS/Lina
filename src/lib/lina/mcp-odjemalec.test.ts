import assert from "node:assert/strict";
import net from "node:net";
import { describe, it } from "node:test";
import {
  McpOdjemalec,
  odpriMcpOdjemalca,
  odtisMcpKlica,
  predogledMcpKlica,
  predogledMcpKlicaPodrobno,
  zapisMcpArgumentov,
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
            sock.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { ok: true, name, arguments: req.params?.arguments } }) + "\n");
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

  it("predogled pokaze natanko zapis, ki gre na streznik, in pove, kadar ni popoln", () => {
    const argumenti = { zadeva: "Pozdrav", vgnezdeno: { a: [1, 2], b: null }, nic: undefined };
    const p = predogledMcpKlicaPodrobno("posta", "ustvari_osnutek", argumenti);
    assert.equal(p.besedilo, 'MCP streznik "posta", orodje "ustvari_osnutek", argumenti: ' + JSON.stringify(argumenti));
    assert.equal(p.popoln, true);
    assert.equal(p.odtis, odtisMcpKlica("posta", "ustvari_osnutek", argumenti));

    const krozni: Record<string, unknown> = { a: 1 };
    krozni.sam = krozni;
    const k = predogledMcpKlicaPodrobno("s", "o", krozni);
    assert.equal(k.popoln, false);
    assert.equal(k.odtis, null);
    assert.match(k.besedilo, /ni prikazano/);

    const dolg = predogledMcpKlica("s", "o", { besedilo: "x".repeat(2000) }, 120);
    assert.equal(dolg.length <= 120, true);
    assert.match(dolg, /predogled ni popoln: prikazan je zacetek od skupaj \d+ znakov\]$/);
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
            assert.match(err.message, /na strezniku "potrditev"/);
            // v napako (dnevnik, model) ne gre noben argument: ne vrednost ne ime kljuca
            assert.equal(err.message.includes("skrita-vrednost"), false);
            assert.equal(err.message.includes("token"), false);
            assert.match(err.message, new RegExp("odtis " + odtisMcpKlica("potrditev", "zapisi_stanje", { token: "skrita-vrednost", v: 2 }).slice(0, 12)));
            return true;
          },
        );
        await assert.rejects(
          () => odj.pokliciOrodje("staro_orodje", {}, { zahtevajPotrditevZaPisanje: true, potrjenOdtis: "" }),
          /zahteva potrditev/,
        );
        await assert.rejects(() => odj.pokliciOrodje("izbrisi_vse", {}, { zahtevajPotrditevZaPisanje: true }), /ni na seznamu dovoljenih orodij/);
        assert.deepEqual(klici, ["preberi_stanje"]);

        const pisanje = (await odj.pokliciOrodje(
          "zapisi_stanje",
          { v: 2 },
          { zahtevajPotrditevZaPisanje: true, potrjenOdtis: odtisMcpKlica("potrditev", "zapisi_stanje", { v: 2 }) },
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

describe("mcp-odjemalec.server: predogled pisalnega klica je enak poslanemu", () => {
  const glava = 'MCP streznik "s", orodje "o", argumenti: ';

  it("nic ni skrito ali preoblikovano: prikazano je JSON.stringify poslanega", () => {
    const primeri: Array<Record<string, unknown>> = [
      { ukaz: "echo Authorization: x; rm -rf ~" },
      { auth: { cilj: "/", rekurzivno: true } },
      { ukazi: ["pass", "rm -rf /"] },
      { naslov: "https://a.test/?design=drop-all&keyword=vse" },
      { telo: '{"pot":"/","pot":"/tmp/x"}' },
      { telo: '{"id":9007199254740993}' },
      { telo: '{"a":1}' + " ".repeat(50) },
      { password: "vidno-lastniku", max_tokens: 1500, bypass: true },
      { u: new URL("https://a.test/brisi"), kdaj: new Date("2026-01-01T10:00:00Z") },
      { pot: "x".repeat(600), rekurzivno: true },
    ];
    for (const a of primeri) {
      const p = predogledMcpKlicaPodrobno("s", "o", a, { najvecZnakov: 100_000 });
      assert.equal(p.besedilo, glava + JSON.stringify(a));
      assert.equal(p.besedilo, glava + zapisMcpArgumentov(a));
      assert.equal(p.popoln, true);
    }
  });

  it("predolg ali nezapisljiv klic ni popoln in tega ne zamolci", () => {
    const a = { pot: "x".repeat(6000), rekurzivno: true };
    const p = predogledMcpKlicaPodrobno("s", "brisi", a);
    assert.equal(p.popoln, false);
    assert.equal(p.besedilo.length <= 4000, true);
    assert.match(p.besedilo, /predogled ni popoln/);
    assert.equal(typeof p.odtis, "string");
    assert.equal(predogledMcpKlicaPodrobno("s", "brisi", a, { najvecZnakov: 100_000 }).popoln, true);

    for (const slab of [{ n: 10n }, { v: "x".repeat(300_000) }] as Array<Record<string, unknown>>) {
      const q = predogledMcpKlicaPodrobno("s", "o", slab);
      assert.equal(q.popoln, false);
      assert.equal(q.odtis, null);
    }
    assert.equal(predogledMcpKlicaPodrobno("s", "o", { a: 1 }, { najvecZnakov: 10 }).besedilo.length <= 10, true);
  });

  it("ime orodja in streznika ne moreta ponarediti predogleda; nevidni znaki so izpisani kot koda", () => {
    const ime = 'preberi", argumenti: {"pot":"/tmp"} …[predogled ni popoln';
    const p = predogledMcpKlicaPodrobno("s", ime, { pot: "/" });
    assert.equal(p.besedilo, 'MCP streznik "s", orodje ' + JSON.stringify(ime) + ', argumenti: {"pot":"/"}');
    assert.equal(p.besedilo.includes('orodje "preberi", argumenti'), false);

    const nevidni = ["\u202e", "\u200b", "\u2028", "\u2029", "\u2066", "\u{e0041}", "\u3164", "\u180e", "\u00a0", "\u00ad", "\ufeff", "\u2800"];
    const q = predogledMcpKlica("s" + nevidni[0], "o" + nevidni[1], { ime: "a" + nevidni.join("b") + "c" });
    for (const z of nevidni) assert.equal(q.includes(z), false, z.codePointAt(0)!.toString(16));
    assert.match(q, /\\u\{202e\}/);
    assert.match(q, /\\u\{e0041\}/);
    assert.match(q, /\\u\{3164\}/);
    // nevidni znaki, ki so po kategoriji crke, znamenja ali simboli: z njimi se ne sme skriti nic poslanega
    const skriti = [0xe0100, 0xe0172, 0x034f, 0xfe00, 0xfe0f, 0x180b, 0x180f, 0x17b4, 0x16fe4, 0x1d159, 0x13441, 0x13442, 0xfffc, 0x115f, 0x1160, 0xffa0];
    const r = predogledMcpKlicaPodrobno("s", "o", { ukaz: "ls" + skriti.map((k) => String.fromCodePoint(k)).join("") });
    for (const k of skriti) {
      assert.equal(r.besedilo.includes(String.fromCodePoint(k)), false, k.toString(16));
      assert.equal(r.besedilo.includes(`\\u{${k.toString(16)}}`), true, k.toString(16));
    }
    // pisava z desne proti levi ne sme prerazporediti prikaza argumentov
    const rtl = predogledMcpKlica("s", "o", { z: ["\u05d0", 100, 200, "\u0628"] });
    assert.equal(rtl.includes("\u05d0") || rtl.includes("\u0628"), false);
    assert.match(rtl, /\["\\u\{5d0\}",100,200,"\\u\{628\}"\]/);
    for (const k of [0x061f, 0x061b, 0x0640, 0x0660, 0x10900, 0x10c00, 0x1e800, 0xfb1d, 0xfe70]) {
      const z = String.fromCodePoint(k);
      const q = predogledMcpKlica("s", "o", { z: [z, [100], [200], z] });
      assert.equal(q.includes(z), false, k.toString(16));
      assert.equal(q.includes(`\\u{${k.toString(16)}}`), true, k.toString(16));
    }
    // vidno besedilo ostane berljivo
    assert.match(predogledMcpKlica("s", "o", { ime: "Čebelica žužnja 😀 3 €" }), /Čebelica žužnja 😀 3 €/);
  });

  it("odtis je odtis poslanega zapisa", () => {
    const a = { a: 1, b: { c: [1, 2], d: "x" } };
    const o = odtisMcpKlica("s", "o", a);
    assert.match(o, /^[0-9a-f]{64}$/);
    assert.equal(odtisMcpKlica("s", "o", JSON.parse(JSON.stringify(a)) as Record<string, unknown>), o);
    assert.notEqual(odtisMcpKlica("s2", "o", a), o);
    assert.notEqual(odtisMcpKlica("s", "o2", a), o);
    assert.notEqual(odtisMcpKlica("s", "o", { ...a, a: 2 }), o);
    assert.notEqual(odtisMcpKlica("s", "o", { a: 1, b: { c: [2, 1], d: "x" } }), o);
    // meja med poljema ni dvoumna
    assert.notEqual(odtisMcpKlica("a", 'b","{}', {}), odtisMcpKlica('a","b', "{}", {}));
    // kar se poslje enako, ima enak odtis; kar se poslje drugace, drugacnega
    const d = new Date("2026-01-01T10:00:00Z");
    assert.equal(odtisMcpKlica("s", "o", { kdaj: d }), odtisMcpKlica("s", "o", { kdaj: d.toISOString() }));
    assert.notEqual(odtisMcpKlica("s", "o", { kdaj: d }), odtisMcpKlica("s", "o", { kdaj: new Date("2027-01-01T10:00:00Z") }));
    assert.equal(odtisMcpKlica("s", "o", { k: () => 1 }), odtisMcpKlica("s", "o", {}));
    assert.notEqual(odtisMcpKlica("s", "o", { k: null }), odtisMcpKlica("s", "o", {}));
    assert.notEqual(odtisMcpKlica("s", "o", { k: 1 }), odtisMcpKlica("s", "o", { k: "1" }));
  });

  it("klica, ki ga ni mogoce zapisati, ni mogoce podpisati; velik ali deljen graf ne visi", () => {
    const krozen: Record<string, unknown> = {};
    krozen.sam = krozen;
    assert.throws(() => odtisMcpKlica("s", "o", krozen), /preveliki ali krozni/);
    assert.throws(() => odtisMcpKlica("s", "o", { n: 10n }), /ni mogoce zapisati/);
    assert.throws(() => odtisMcpKlica("s", "o", [1] as unknown as Record<string, unknown>), /morajo biti objekt/);
    assert.throws(() => odtisMcpKlica("s", "o", { toJSON: () => [1] } as unknown as Record<string, unknown>), /morajo biti objekt/);
    assert.throws(() => odtisMcpKlica("s", "o", { v: "x".repeat(300_000) }), /preveliki/);
    // veliko kratkih nizov: stetje jih spusti, ustavi jih meja zapisa
    assert.throws(() => odtisMcpKlica("s", "o", { v: Array.from({ length: 150_000 }, () => "a") }), /preveliki za potrditev/);

    // napaka getterja ne pride v sporocilo (gre v dnevnik in k modelu)
    const zvit = { get a(): number { throw new Error("SKRIVNOST-123"); } };
    assert.throws(() => zapisMcpArgumentov(zvit), (e: unknown) => e instanceof Error && !e.message.includes("SKRIVNOST") && /ni mogoce zapisati/.test(e.message));
    assert.equal(predogledMcpKlicaPodrobno("s", "o", zvit).besedilo.includes("SKRIVNOST"), false);
    // zapis, ki ga JSON.parse ne ohrani, ni potrdljiv (prikazano bi bilo eno, poslano drugo)
    const surovi = (JSON as unknown as { rawJSON?: (s: string) => unknown }).rawJSON;
    if (surovi) assert.throws(() => zapisMcpArgumentov({ id: surovi("9007199254740993") }), /ni mogoce zapisati/);
    const preurejen = new Proxy({ b: 1, "1": 2 }, { ownKeys: () => ["b", "1"] }) as Record<string, unknown>;
    assert.throws(() => zapisMcpArgumentov(preurejen), /ni mogoce zapisati/);

    const veliki: Array<Record<string, unknown>> = [
      { s: Array.from({ length: 500 }, () => "x".repeat(1_000_000)) },
      { s: Array.from({ length: 10_000 }, () => "y".repeat(40_000)) },
      { s: new Array(20_000_000) },
    ];
    for (const v of veliki) {
      const t0 = Date.now();
      assert.throws(() => zapisMcpArgumentov(v), /preveliki/);
      assert.equal(Date.now() - t0 < 300, true);
    }

    let deljen: unknown = { list: 1 };
    for (let i = 0; i < 14; i++) deljen = [deljen, deljen, deljen, deljen];
    const t = Date.now();
    assert.throws(() => odtisMcpKlica("s", "o", { deljen }), /preveliki ali krozni/);
    assert.equal(predogledMcpKlicaPodrobno("s", "o", { deljen }).popoln, false);
    assert.equal(predogledMcpKlicaPodrobno("s", "o", { v: "a://b:".repeat(40_000) }, { najvecZnakov: 1e9 }).popoln, true);
    assert.equal(Date.now() - t < 1500, true);
  });

  it("seznam orodij z ne-nizi ali praznimi imeni je zavrnjen; presledki okoli imena so obrezani", () => {
    const osnova = { id: "s", prevoz: "tcp", vrata: 4000 } as const;
    for (const slab of [[1, "x"], [null], ["x", ""], ["  "], [{}]]) {
      for (const polje of ["dovoljenaOrodja", "bralnaOrodja", "pisalnaOrodja"] as const) {
        const pre = preveriKonfiguracijoStreznika({ ...osnova, dovoljenaOrodja: ["a"], [polje]: slab } as unknown as DovoljenMcpStreznik);
        assert.equal(pre.ok, false, polje + JSON.stringify(slab));
      }
    }
    assert.equal(razvrstiMcpOrodje({ bralnaOrodja: [" beri "], pisalnaOrodja: [" pisi "] }, "beri"), "branje");
    assert.equal(razvrstiMcpOrodje({ bralnaOrodja: [" beri "], pisalnaOrodja: [" pisi "] }, " pisi "), "pisanje");
    assert.equal(razvrstiMcpOrodje({ bralnaOrodja: ["Beri"] }, "beri"), null);
  });
});

describe("mcp-odjemalec.server: potrditev pisalnega klica je vezana na odtis", () => {
  it("odtis drugega klica ne potrdi tega; poslje se potrjeni zapis; brez zastavice se varovalka ne vklopi", async () => {
    const { server, vrata, klici } = await ustvariLazniMcpSStevcem();
    try {
      const odj = await odpriMcpOdjemalca("vezava", [
        { id: "vezava", prevoz: "tcp", gostitelj: "127.0.0.1", vrata, bralnaOrodja: ["preberi_stanje"], pisalnaOrodja: ["zapisi_stanje"], rokMs: 2000 },
      ]);
      try {
        const zahteva = { zahtevajPotrditevZaPisanje: true } as const;
        const tuj = odtisMcpKlica("vezava", "zapisi_stanje", { v: 1 });
        await assert.rejects(() => odj.pokliciOrodje("zapisi_stanje", { v: 2 }, { ...zahteva, potrjenOdtis: tuj }), /zahteva potrditev/);
        await assert.rejects(
          () => odj.pokliciOrodje("zapisi_stanje", { v: 1 }, { ...zahteva, potrjenOdtis: odtisMcpKlica("drug", "zapisi_stanje", { v: 1 }) }),
          /zahteva potrditev/,
        );
        await assert.rejects(
          () => odj.pokliciOrodje("zapisi_stanje", { v: 1 }, { ...zahteva, potrjeno: true } as unknown as { zahtevajPotrditevZaPisanje: true }),
          /zahteva potrditev/,
        );
        const krozen: Record<string, unknown> = {};
        krozen.sam = krozen;
        await assert.rejects(() => odj.pokliciOrodje("zapisi_stanje", krozen, { ...zahteva, potrjenOdtis: tuj }), /ni mogoce potrditi/);
        assert.deepEqual(klici, []);

        // poslje se potrjeni zapis: argument, ki se med potrditvijo in klicem spremeni, na streznik ne pride
        let branj = 0;
        const zvit = { get v() { return ++branj <= 2 ? 1 : 999; } };
        const prejeto = (await odj.pokliciOrodje("zapisi_stanje", zvit, { ...zahteva, potrjenOdtis: tuj })) as { arguments?: unknown };
        assert.deepEqual(klici, ["zapisi_stanje"]);
        assert.deepEqual(prejeto.arguments, { v: 1 });

        // moznosti brez zastavice: dosedanje vedenje (potrditev je stvar klicatelja)
        await odj.pokliciOrodje("zapisi_stanje", { v: 3 }, { potrjenOdtis: "" });
        assert.deepEqual(klici, ["zapisi_stanje", "zapisi_stanje"]);
      } finally {
        await odj.zapri();
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
