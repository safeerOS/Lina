/**
 * Gradnje v shrambi vprasanj (27. 12. 2026): predlog se pokaze na racunalniku; telefon ga v shrambi ne vidi drugic;
 * odklonitev zapre kartico; zavrnitev iz shrambe gradnje ne zazene.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { DATOTEKA_STANJA, predlagajGradnjo, ukazGradenj, type Odvisnosti } from "./gradnje-github.server.ts";
import { readJsonFile } from "./store.server.ts";
import { PRAVILA_VRST } from "./vprasanja-agentov.ts";
import * as S from "./vprasanja-agentov.server.ts";

const C_DEV = "d".repeat(40);

async function okolje(): Promise<{ root: string; o: Odvisnosti; token: string; klici: string[] }> {
  const root = await mkdtemp(path.join(tmpdir(), "lina-gradv-"));
  const dom = path.join(root, "dom");
  mkdirSync(path.join(dom, "Prejemi"), { recursive: true });
  const token = await setupOwner("geslo-test-1234", root);
  const klici: string[] = [];
  const o: Odvisnosti = {
    dom,
    spremljaj: false,
    pregled: async () => null,
    zdaj: () => new Date(2026, 11, 27, 17, 40, 0),
    najdi: (p) => (p === "gh" ? "/opt/gh/bin/gh" : p === "xdg-user-dir" ? "/usr/bin/xdg-user-dir" : null),
    izvedi: async (program, args) => {
      const a = args.join(" ");
      klici.push(`${program} ${a}`);
      if (program.endsWith("xdg-user-dir")) return `${path.join(dom, "Prejemi")}\n`;
      if (a.startsWith("api --paginate repos/safeerOS/Lina/branches")) return "main\ndev\n";
      if (a.startsWith("api repos/safeerOS/Lina/branches/")) return `${C_DEV}\n`;
      if (a === "api repos/safeerOS/Lina --jq .default_branch") return "main\n";
      throw new Error(`neznan klic ${program} ${a}`);
    },
  };
  return { root, o, token, klici };
}

test("gradnja: predlog je v shrambi; telefon ga v svojem seznamu ne vidi", async () => {
  const e = await okolje();
  try {
    const z = await predlagajGradnjo(e.root, "racunalnik.yml", "dev", e.o);
    assert.equal(z?.stanje, "caka");
    const v = S.stanjeVprasanjZaRoot(e.root).vprasanja.find((x) => x.stanje === "caka");
    assert.ok(v, "vprasanje ni nastalo");
    assert.equal(v!.vrsta, "gradnja");
    assert.match(v!.predogled, /racunalnik\.yml|dev/);
    assert.equal(S.telefonVprasanja(e.root).vprasanja.length, 0);
    assert.equal(v!.telefonDovoli, false);
    await assert.rejects(S.odgovoriNaVprasanje(e.root, v!.id, "dovoli", v!.zgostitev, "naprava:tel-1"), { razlog: "telefon-ne-dovoli" });
    assert.ok(!e.klici.some((a) => a.includes("workflow run")));
  } finally {
    await rm(e.root, { recursive: true, force: true });
  }
});

test("gradnja: odklonitev predloga zapre kartico", async () => {
  const e = await okolje();
  try {
    const z = await predlagajGradnjo(e.root, "racunalnik.yml", "dev", e.o);
    await ukazGradenj(e.token, { ukaz: "odkloni", id: z!.id }, e.root, e.o);
    const v = S.stanjeVprasanjZaRoot(e.root).vprasanja.find((x) => x.vrsta === "gradnja");
    assert.equal(v?.stanje, "zavrnjeno");
  } finally {
    await rm(e.root, { recursive: true, force: true });
  }
});

test("gradnja: dovoljenje s telefona most ne izvede, tudi ce bi ga shramba sprejela", async () => {
  const pravilo = PRAVILA_VRST.gradnja as { telefonDovoli: boolean };
  const prej = pravilo.telefonDovoli;
  pravilo.telefonDovoli = true;
  const e = await okolje();
  try {
    const z = await predlagajGradnjo(e.root, "racunalnik.yml", "dev", e.o);
    const v = S.stanjeVprasanjZaRoot(e.root).vprasanja.find((x) => x.stanje === "caka")!;
    await S.odgovoriNaVprasanje(e.root, v.id, "dovoli", v.zgostitev, "naprava:tel-1");
    // cakanje na NEzeleni ucinek traja toliko kot pri pozitivni poti (2,5 s), da pozna izvedba ne uide
    for (let i = 0; i < 250 && !e.klici.some((a) => a.includes("workflow run")); i++) await new Promise((r) => setTimeout(r, 10));
    const s = await readJsonFile<{ gradnje: Array<{ id: string; stanje: string }> }>(e.root, DATOTEKA_STANJA);
    assert.equal(s?.gradnje.find((x) => x.id === z!.id)?.stanje, "caka");
    assert.ok(!e.klici.some((a) => a.includes("workflow run")));
  } finally {
    pravilo.telefonDovoli = prej;
    await rm(e.root, { recursive: true, force: true });
  }
});

test("gradnja: zavrnitev iz shrambe gradnje ne zazene", async () => {
  const e = await okolje();
  try {
    const z = await predlagajGradnjo(e.root, "racunalnik.yml", "dev", e.o);
    const v = S.stanjeVprasanjZaRoot(e.root).vprasanja.find((x) => x.stanje === "caka")!;
    await S.odgovoriNaVprasanje(e.root, v.id, "zavrni", v.zgostitev, "lastnik");
    let stanje = "caka";
    for (let i = 0; i < 250 && stanje === "caka"; i++) {
      const s = await readJsonFile<{ gradnje: Array<{ id: string; stanje: string }> }>(e.root, DATOTEKA_STANJA);
      stanje = s?.gradnje.find((x) => x.id === z!.id)?.stanje ?? "caka";
      if (stanje === "caka") await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(stanje, "odklonjeno");
    assert.ok(!e.klici.some((a) => a.includes("workflow run")));
    assert.equal(S.stanjeVprasanjZaRoot(e.root).vprasanja.find((x) => x.id === v.id)?.stanje, "zavrnjeno");
  } finally {
    await rm(e.root, { recursive: true, force: true });
  }
});
