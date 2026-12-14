import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { izberiSvetovalce, NAJVEC_STEVCEV_NALOG, NAJVEC_VPRASANJ_NA_NALOGO, preizkusiSvetovalcaLastnik, stejVprasanje, stanjeSvetovalca, vprasajSvetovalca, type Zagon } from "./svetovalec.server.ts";

test("svetovalec: brez zastavice ga ni; z njo dobi samo vprašanje v prazni mapi, brez ključev, in zapiše se", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-sv-"));
  const bin = await mkdtemp(path.join(tmpdir(), "lina-sv-bin-"));
  const prej = process.env.PATH;
  process.env.PATH = bin;
  process.env.ANTHROPIC_API_KEY = "sk-ant-izmisljen";
  try {
    await writeFile(path.join(bin, "claude"), "", { mode: 0o755 });
    let klic: { ukaz: string; args: string[]; env: NodeJS.ProcessEnv } | null = null;
    const zagon: Zagon = async (ukaz, args, _cwd, env) => ((klic = { ukaz, args, env }), "nasvet");
    await izberiSvetovalce(["claude"], dir);
    assert.deepEqual(await stanjeSvetovalca(dir), { naVoljo: [], izbrani: [] });
    assert.equal((await vprasajSvetovalca("Kako?", dir, zagon)).ok, false);
    assert.equal(klic, null);
    await writeFile(path.join(dir, "svetovalec-narocnina"), "");
    assert.equal((await stanjeSvetovalca(dir)).izbrani.join(), "claude");
    assert.deepEqual(await vprasajSvetovalca("Kako?", dir, zagon), { ok: true, nasvet: "nasvet", kdo: "claude" });
    assert.equal(klic!.env.ANTHROPIC_API_KEY, undefined);
    // pregled 11. 12.: dovoljeni seznam, ne seznam prepovedanega; skrivnost v vprašanju ne gre v oblak
    process.env.GITHUB_TOKEN = "ghp_izmisljen0123456789abcdef"; process.env.SSH_AUTH_SOCK = "/tmp/x"; process.env.TWILIO_AUTH_TOKEN = "t";
    await vprasajSvetovalca("Kako?", dir, zagon);
    for (const k of ["GITHUB_TOKEN", "SSH_AUTH_SOCK", "TWILIO_AUTH_TOKEN"]) assert.equal(klic!.env[k], undefined, k);
    klic = null;
    const r = await vprasajSvetovalca("Uporabi ključ ghp_abcdefghijklmnopqrstuvwxyz0123456789 za klic", dir, zagon);
    assert.equal(r.ok, false);
    assert.equal(klic, null);
    delete process.env.GITHUB_TOKEN; delete process.env.SSH_AUTH_SOCK; delete process.env.TWILIO_AUTH_TOKEN;
    await vprasajSvetovalca("Kako?", dir, zagon);
    assert.ok(klic!.args.includes("--strict-mcp-config") && klic!.args.includes("--safe-mode") && klic!.args.at(-2) === "--");
    // agy in grok: samo v peskovniku brez domače mape
    await writeFile(path.join(bin, "grok"), "", { mode: 0o755 });
    assert.ok(!(await stanjeSvetovalca(dir)).naVoljo.includes("grok"));
    await writeFile(path.join(bin, "bwrap"), "", { mode: 0o755 });
    await izberiSvetovalce(["grok"], dir);
    assert.equal((await vprasajSvetovalca("Kako?", dir, zagon)).ok, true);
    assert.equal(klic!.ukaz, path.join(bin, "bwrap"));
    assert.equal(klic!.args[klic!.args.indexOf("--tmpfs") + 1], homedir());
    // vtičnice (Docker) in /var v peskovniku niso vidne
    for (const skrita of ["/run", "/var"]) assert.ok(klic!.args.some((a, i) => a === skrita && klic!.args[i - 1] === "--tmpfs"), skrita);
    assert.match(await readFile(path.join(dir, "svetovanja.jsonl"), "utf8"), /"kdo":"claude","vprasanje":"Kako\?"/);
    assert.match(await readFile(path.join(dir, "svetovanja.jsonl"), "utf8"), /"kdo":"grok"/);
    const zeton = await setupOwner("geslo-test-1234", dir);
    // preizkus povezave: samo pričakovani odgovor pomeni povezan
    const odgovarja = (o: string): Zagon => async () => o;
    assert.deepEqual(await preizkusiSvetovalcaLastnik("claude", zeton, dir, odgovarja("DA.")), { ok: true });
    assert.deepEqual(await preizkusiSvetovalcaLastnik("claude", zeton, dir, odgovarja("Please log in")), { ok: false });
    assert.deepEqual(await preizkusiSvetovalcaLastnik("claude", zeton, dir, odgovarja("")), { ok: false });
    await assert.rejects(preizkusiSvetovalcaLastnik("claude", null, dir, odgovarja("DA")));
    // stari zapis z enim svetovalcem ostane veljaven
    await writeFile(path.join(dir, "svetovalec.json"), '{"agent":"claude"}');
    assert.deepEqual((await stanjeSvetovalca(dir)).izbrani, ["claude"]);

    // posvet: vsak odgovori, nato prvi iz vseh odgovorov naredi enega
    await izberiSvetovalce(["claude", "grok"], dir);
    const vprasanja: string[] = [];
    const posvet: Zagon = async (_u, args) => (vprasanja.push(args.join(" ")), `odgovor ${vprasanja.length}`);
    assert.deepEqual(await vprasajSvetovalca("Kako?", dir, posvet), { ok: true, nasvet: "odgovor 3", kdo: "claude, grok" });
    assert.match(vprasanja[2]!, /--- claude:[\s\S]*--- grok:/);
  } finally {
    process.env.PATH = prej;
    delete process.env.ANTHROPIC_API_KEY;
    await rm(dir, { recursive: true, force: true });
    await rm(bin, { recursive: true, force: true });
  }

});


test("B13: relativni vnos v PATH se preskoci (ne vrne relativne poti)", async () => {
    const { potPrograma } = await import("./svetovalec.server.ts");
    const { mkdtemp, writeFile, chmod } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const d = await mkdtemp(path.join(tmpdir(), "lina-b13-"));
    await writeFile(path.join(d, "izmisljen-svetovalec-b13"), "#!/bin/sh\n");
    await chmod(path.join(d, "izmisljen-svetovalec-b13"), 0o755);
    const staro = process.env.PATH, cwd = process.cwd();
    try {
      process.chdir(d);
      process.env.PATH = ".";
      assert.equal(await potPrograma("izmisljen-svetovalec-b13"), null);
      process.env.PATH = d;
      assert.equal(await potPrograma("izmisljen-svetovalec-b13"), path.join(d, "izmisljen-svetovalec-b13"));
    } finally { process.chdir(cwd); process.env.PATH = staro; }
  });

test("B14: dnevnik svetovanj se ob preseženi meji zavrti v .1", async () => {
  const { NAJVEC_BAJTOV_DNEVNIKA } = await import("./svetovalec.server.ts");
  const dir = await mkdtemp(path.join(tmpdir(), "lina-sv-b14-"));
  const bin = await mkdtemp(path.join(tmpdir(), "lina-sv-b14-bin-"));
  const prej = process.env.PATH;
  process.env.PATH = bin;
  try {
    await writeFile(path.join(bin, "claude"), "", { mode: 0o755 });
    const zagon: Zagon = async () => "nasvet";
    await izberiSvetovalce(["claude"], dir);
    await writeFile(path.join(dir, "svetovalec-narocnina"), "");
    await writeFile(path.join(dir, "svetovanja.jsonl"), "S".repeat(NAJVEC_BAJTOV_DNEVNIKA + 10));
    await vprasajSvetovalca("Kako b14?", dir, zagon);
    assert.equal((await readFile(path.join(dir, "svetovanja.jsonl.1"), "utf8")).startsWith("SSS"), true);
    const novo = await readFile(path.join(dir, "svetovanja.jsonl"), "utf8");
    assert.ok(novo.length < 1000 && /b14/.test(novo), novo.slice(0, 100));
  } finally {
    process.env.PATH = prej;
    await rm(dir, { recursive: true, force: true });
    await rm(bin, { recursive: true, force: true });
  }
});

test("B14: stevec vprasanj svetovalca je omejen po nalogi in ne raste brez meje", () => {
  const st = new Map<string, number>();
  for (let i = 0; i < NAJVEC_VPRASANJ_NA_NALOGO; i++) assert.equal(stejVprasanje(st, "a"), true);
  assert.equal(stejVprasanje(st, "a"), false, "meja na nalogo");
  for (let i = 0; i < 1000; i++) stejVprasanje(st, `n${i}`);
  assert.ok(st.size <= NAJVEC_STEVCEV_NALOG, `zemljevid raste: ${st.size}`);
  assert.equal(st.has("n999"), true, "najnovejsa naloga ostane");
  // aktivna naloga, ki znova vprasa, se premakne na konec in ne izpade pred neaktivnimi
  const st2 = new Map<string, number>([["stara", 1]]);
  for (let i = 0; i < NAJVEC_STEVCEV_NALOG - 1; i++) stejVprasanje(st2, `m${i}`);
  stejVprasanje(st2, "stara");
  stejVprasanje(st2, "nova");
  assert.equal(st2.get("stara"), 2);
});
