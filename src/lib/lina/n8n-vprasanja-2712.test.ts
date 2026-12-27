/**
 * n8n v shrambi vprasanj (27. 12. 2026): predlog se pokaze na racunalniku; telefon ga v shrambi ne vidi drugic;
 * odklonitev zapre kartico; zavrnitev iz shrambe predloga ne izvede.
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { DATOTEKA_PREDLOGOV_N8N } from "./n8n.server.ts";
import { odkloniPredlogN8n, predlagajUstvarjanjeTokaN8n } from "./n8n.server.ts";
import { readJsonFile } from "./store.server.ts";
import { PRAVILA_VRST } from "./vprasanja-agentov.ts";
import * as S from "./vprasanja-agentov.server.ts";

async function zRoot(delo: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), "lina-n8nv-"));
  try {
    writeFileSync(path.join(root, "pravila.json"), JSON.stringify({ dodatki: { n8n: true } }));
    await delo(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const cakaj = async (pogoj: () => boolean) => {
  for (let i = 0; i < 250 && !pogoj(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(pogoj(), "pogoj ni izpolnjen");
};

test("n8n: predlog je v shrambi; telefon ga v svojem seznamu ne vidi", async () => {
  await zRoot(async (root) => {
    const p = await predlagajUstvarjanjeTokaN8n(root, "lina", "vsak dan ob 7:00 mi pošlji povzetek novic");
    const v = S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.stanje === "caka");
    assert.ok(v, "vprasanje ni nastalo");
    assert.equal(v!.vrsta, "n8n");
    assert.match(v!.predogled, /povzetek|novic|7/);
    assert.equal(S.telefonVprasanja(root).vprasanja.length, 0);
    assert.equal(v!.telefonDovoli, false);
    await assert.rejects(S.odgovoriNaVprasanje(root, v!.id, "dovoli", v!.zgostitev, "naprava:tel-1"), { razlog: "telefon-ne-dovoli" });
    assert.equal(p.stanje, "caka");
  });
});

test("n8n: odklonitev predloga zapre kartico", async () => {
  await zRoot(async (root) => {
    const p = await predlagajUstvarjanjeTokaN8n(root, "lina", "vsak dan ob 7:00 mi pošlji povzetek novic");
    await odkloniPredlogN8n(root, p.id);
    await cakaj(() => S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.vrsta === "n8n")?.stanje === "zavrnjeno");
  });
});

test("n8n: dovoljenje s telefona most ne izvede, tudi ce bi ga shramba sprejela", async () => {
  const pravilo = PRAVILA_VRST.n8n as { telefonDovoli: boolean };
  const prej = pravilo.telefonDovoli;
  pravilo.telefonDovoli = true;
  try {
    await zRoot(async (root) => {
      const p = await predlagajUstvarjanjeTokaN8n(root, "lina", "vsak dan ob 7:00 mi pošlji povzetek novic");
      const v = S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.stanje === "caka")!;
      await S.odgovoriNaVprasanje(root, v.id, "dovoli", v.zgostitev, "naprava:tel-1");
      await new Promise((r) => setTimeout(r, 80));
      const s = await readJsonFile<{ predlogi: Array<{ id: string; stanje: string }> }>(root, DATOTEKA_PREDLOGOV_N8N);
      assert.equal(s?.predlogi.find((x) => x.id === p.id)?.stanje, "caka");
    });
  } finally {
    pravilo.telefonDovoli = prej;
  }
});

test("n8n: zavrnitev iz shrambe predloga ne izvede", async () => {
  await zRoot(async (root) => {
    const p = await predlagajUstvarjanjeTokaN8n(root, "lina", "vsak dan ob 7:00 mi pošlji povzetek novic");
    const v = S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.stanje === "caka")!;
    await S.odgovoriNaVprasanje(root, v.id, "zavrni", v.zgostitev, "lastnik");
    let stanje = "caka";
    for (let i = 0; i < 250 && stanje === "caka"; i++) {
      const s = await readJsonFile<{ predlogi: Array<{ id: string; stanje: string }> }>(root, DATOTEKA_PREDLOGOV_N8N);
      stanje = s?.predlogi.find((x) => x.id === p.id)?.stanje ?? "caka";
      if (stanje === "caka") await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(stanje, "odklonjeno");
    await assert.rejects(odkloniPredlogN8n(root, p.id), { razlog: "ni-najdeno" });
    assert.equal(S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.id === v.id)?.stanje, "zavrnjeno");
  });
});
