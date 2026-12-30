/**
 * MCP v shrambi vprasanj (27. 12. 2026): cakanje se pokaze na racunalniku in telefonu; telefon ne dovoli; lastnik na racunalniku
 * dovoli z istim premislekom kot fraza; fraza v pogovoru zapre kartico in dejanja ne izvede drugic; zavrnitev umakne cakanje.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { writeJson } from "./store.server.ts";
import { cakajPotrditevMcp, izvediLokalniUkaz, lokalniUkazIzBesedila, stanjePotrditveMcp, type UkazMcp } from "./lokalni-ukazi.server.ts";
import type { OdvMcp } from "./lina-mcp-izvedba.server.ts";
import { premostiPotrditevMcp } from "./mcp-vprasanja.server.ts";
import { PRAVILA_VRST } from "./vprasanja-agentov.ts";
import * as S from "./vprasanja-agentov.server.ts";

async function zRoot(delo: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), "lina-mcpv-"));
  try {
    await writeJson(root, "upravljanje-zaslona.json", { vklopljen: true, nacin: "vodenje" });
    await delo(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const cakaj = async (pogoj: () => boolean) => {
  for (let i = 0; i < 250 && !pogoj(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(pogoj(), "pogoj ni izpolnjen");
};

function lazno(): { odv: OdvMcp; ucinki: string[] } {
  const ucinki: string[] = [];
  const ok = (s: string) => ({ stdout: Buffer.from(s), stderr: Buffer.alloc(0) });
  const odv: OdvMcp = {
    izvedi: async (program, args) => {
      const ime = path.basename(program);
      if (ime === "loginctl") return ok("no\n");
      if (ime === "xdotool") {
        const [u] = args;
        if (u === "getactivewindow") return ok("200\n");
        if (u === "getwindowname") return ok("zapiski.txt\n");
        if (u === "getwindowpid") return ok("20\n");
        if (u === "getmouselocation") return ok("X=300\nY=300\nSCREEN=0\nWINDOW=200\n");
        if (["click", "key", "type", "windowactivate"].includes(u!)) {
          if (u === "type") ucinki.push(`type ${args.at(-1)}`);
          return ok("");
        }
      }
      if (ime === "xprop") return ok('WM_CLASS(STRING) = "xed", "Xed"\n');
      return ok("");
    },
    najdi: (ime) => `/usr/bin/${ime}`,
    okolje: { DISPLAY: ":177", HOME: "/home/x", PATH: "/usr/bin" },
    windows: false,
    linZaslon: () => ({ DISPLAY: ":177", XAUTHORITY: "/lazno/auth" }),
  };
  return { odv, ucinki };
}

function zacni(root: string, odv: OdvMcp): { ukaz: UkazMcp; vprasanje: string } {
  const ukaz: UkazMcp = { vrsta: "vpisi", besedilo: "zdravo" };
  const vprasanje = cakajPotrditevMcp(root, ukaz, "vpis »zdravo«", null);
  assert.ok(vprasanje);
  premostiPotrditevMcp(root, ukaz, vprasanje!, odv);
  return { ukaz, vprasanje: vprasanje! };
}

test("MCP: cakanje je v shrambi; telefon ga vidi in ne sme dovoliti", async () => {
  await zRoot(async (root) => {
    const { odv } = lazno();
    const { ukaz } = zacni(root, odv);
    const v = S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.stanje === "caka");
    assert.ok(v, "vprasanje ni nastalo");
    assert.equal(v!.vrsta, "mcp");
    assert.equal(v!.telefonDovoli, false);
    assert.match(v!.predogled, /zdravo/);
    assert.equal(S.telefonVprasanja(root).vprasanja.some((x) => x.id === v!.id), true);
    await assert.rejects(S.odgovoriNaVprasanje(root, v!.id, "dovoli", v!.zgostitev, "naprava:tel-1"), { razlog: "telefon-ne-dovoli" });
    assert.equal(stanjePotrditveMcp(root, ukaz).stanje, "caka_potrditev");
  });
});

test("MCP: lastnik na racunalniku dovoli; dejanje se izvede enkrat", async () => {
  await zRoot(async (root) => {
    const { odv, ucinki } = lazno();
    const { ukaz } = zacni(root, odv);
    const v = S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.stanje === "caka")!;
    await new Promise((r) => setTimeout(r, 2100));
    await S.odgovoriNaVprasanje(root, v.id, "dovoli", v.zgostitev, "lastnik");
    await cakaj(() => stanjePotrditveMcp(root, ukaz).stanje === "izvedeno");
    assert.equal(S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.id === v.id)?.stanje, "dovoljeno");
    await cakaj(() => ucinki.length > 0);
    assert.deepEqual(ucinki, ["type -"]);
    const spet = lokalniUkazIzBesedila(root, "da, pomočnik", v.predogled);
    assert.equal(spet?.vrsta, "sporocilo_mcp");
    await izvediLokalniUkaz(root, spet!, odv);
    assert.deepEqual(ucinki, ["type -"], "ponovljena potrditev ne izvede drugic");
  });
});

test("MCP: fraza v pogovoru zapre kartico in dejanja ne izvede drugic", async () => {
  await zRoot(async (root) => {
    const { odv, ucinki } = lazno();
    const { ukaz, vprasanje } = zacni(root, odv);
    await new Promise((r) => setTimeout(r, 2100));
    const u = lokalniUkazIzBesedila(root, "da, pomočnik", vprasanje);
    assert.equal(u, ukaz);
    await izvediLokalniUkaz(root, u!, odv);
    await cakaj(() => S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.vrsta === "mcp")?.stanje === "dovoljeno");
    const v = S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.vrsta === "mcp");
    assert.equal(v?.kdo, "pogovor");
    assert.equal(stanjePotrditveMcp(root, ukaz).stanje, "izvedeno");
    assert.deepEqual(ucinki, ["type -"]);
    const spet = lokalniUkazIzBesedila(root, "da, pomočnik", vprasanje);
    if (spet) await izvediLokalniUkaz(root, spet, odv);
    assert.deepEqual(ucinki, ["type -"], "ponovljena potrditev ne izvede drugic");
  });
});

test("MCP: dovoljenje s telefona most ne izvede, tudi ce bi ga shramba sprejela", async () => {
  const pravilo = PRAVILA_VRST.mcp as { telefonDovoli: boolean };
  const prej = pravilo.telefonDovoli;
  pravilo.telefonDovoli = true;
  try {
    await zRoot(async (root) => {
      const { odv, ucinki } = lazno();
      const { ukaz } = zacni(root, odv);
      const v = S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.stanje === "caka")!;
      await new Promise((r) => setTimeout(r, 2100));
      await S.odgovoriNaVprasanje(root, v.id, "dovoli", v.zgostitev, "naprava:tel-1");
      await new Promise((r) => setTimeout(r, 80));
      assert.notEqual(stanjePotrditveMcp(root, ukaz).stanje, "izvedeno");
      assert.deepEqual(ucinki, []);
    });
  } finally {
    pravilo.telefonDovoli = prej;
  }
});

test("MCP: zavrnitev s telefona umakne cakanje in nicesar ne izvede", async () => {
  await zRoot(async (root) => {
    const { odv, ucinki } = lazno();
    const { ukaz } = zacni(root, odv);
    const v = S.telefonVprasanja(root).vprasanja.find((x) => x.stanje === "caka")!;
    await S.odgovoriNaVprasanje(root, v.id, "zavrni", v.zgostitev, "naprava:tel-1");
    await cakaj(() => stanjePotrditveMcp(root, ukaz).stanje === "ni_potrjeno");
    assert.deepEqual(ucinki, []);
    assert.equal(S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.id === v.id)?.stanje, "zavrnjeno");
  });
});
