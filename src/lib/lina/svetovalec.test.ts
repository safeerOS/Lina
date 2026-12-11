import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { izberiSvetovalce, preberiSvetovanja, preizkusiSvetovalcaLastnik, stanjeSvetovalca, vprasajSvetovalca, type Zagon } from "./svetovalec.server.ts";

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
    assert.ok(klic!.args.includes("--strict-mcp-config") && klic!.args.includes("--safe-mode") && !klic!.args.includes("Kako?"));
    // agy in grok: samo v peskovniku brez domače mape
    await writeFile(path.join(bin, "grok"), "", { mode: 0o755 });
    assert.ok(!(await stanjeSvetovalca(dir)).naVoljo.includes("grok"));
    await writeFile(path.join(bin, "bwrap"), "", { mode: 0o755 });
    await izberiSvetovalce(["grok"], dir);
    assert.equal((await vprasajSvetovalca("Kako?", dir, zagon)).ok, true);
    assert.equal(klic!.ukaz, path.join(bin, "bwrap"));
    assert.equal(klic!.args[klic!.args.indexOf("--tmpfs") + 1], homedir());
    const surov = await readFile(path.join(dir, "svetovanja.jsonl"), "utf8");
    assert.doesNotMatch(surov, /Kako\?/, "vprasanje v datoteki ni besedilo");
    assert.match(surov, /"kdo":"claude","vprasanje":\{"iv":/);
    assert.deepEqual((await preberiSvetovanja(dir)).filter((x) => x.kdo === "claude").map((x) => x.vprasanje), ["Kako?"]);
    assert.match(await readFile(path.join(dir, "svetovanja.jsonl"), "utf8"), /"kdo":"grok"/);
    const zeton = await setupOwner("geslo-test-1234", dir);
    // preizkus povezave: samo pričakovani odgovor pomeni povezan
    // vrne kodo iz vprašanja (DA) ali dano besedilo
    const odgovarja = (o: string): Zagon => async (_u, _a, _c, _e, m) => (o === "DA." ? (m?.vhod ?? "") : o);
    assert.deepEqual(await preizkusiSvetovalcaLastnik("claude", zeton, dir, odgovarja("DA.")), { ok: true });
    assert.deepEqual(await preizkusiSvetovalcaLastnik("claude", zeton, dir, odgovarja("Please log in")), { ok: false });
    assert.deepEqual(await preizkusiSvetovalcaLastnik("claude", zeton, dir, odgovarja("Najprej preverim, da odgovorim.")), { ok: false });
    assert.deepEqual(await preizkusiSvetovalcaLastnik("claude", zeton, dir, odgovarja("")), { ok: false });
    await assert.rejects(preizkusiSvetovalcaLastnik("claude", null, dir, odgovarja("DA")));
    // stari zapis z enim svetovalcem ostane veljaven
    await writeFile(path.join(dir, "svetovalec.json"), '{"agent":"claude"}');
    assert.deepEqual((await stanjeSvetovalca(dir)).izbrani, ["claude"]);

    // posvet: vsak odgovori, nato prvi iz vseh odgovorov naredi enega
    await izberiSvetovalce(["claude", "grok"], dir);
    const vprasanja: string[] = [];
    const posvet: Zagon = async (_u, args, _c, _e, m) => (vprasanja.push(m?.vhod ?? args.join(" ")), `odgovor ${vprasanja.length}`);
    assert.deepEqual(await vprasajSvetovalca("Kako?", dir, posvet), { ok: true, nasvet: "odgovor 3", kdo: "claude, grok" });
    assert.match(vprasanja[2]!, /--- claude:[\s\S]*--- grok:/);
  } finally {
    process.env.PATH = prej;
    delete process.env.ANTHROPIC_API_KEY;
    await rm(dir, { recursive: true, force: true });
    await rm(bin, { recursive: true, force: true });
  }
});
