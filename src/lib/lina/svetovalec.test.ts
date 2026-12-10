import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { izberiSvetovalca, stanjeSvetovalca, vprasajSvetovalca, type Zagon } from "./svetovalec.server.ts";

test("svetovalec: brez zastavice ga ni; z njo dobi samo vprašanje v prazni mapi, brez ključev, in zapiše se", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-sv-"));
  const bin = await mkdtemp(path.join(tmpdir(), "lina-sv-bin-"));
  const prej = process.env.PATH;
  process.env.PATH = bin;
  process.env.ANTHROPIC_API_KEY = "sk-ant-izmisljen";
  try {
    await writeFile(path.join(bin, "claude"), "", { mode: 0o755 });
    let klic: { args: string[]; env: NodeJS.ProcessEnv } | null = null;
    const zagon: Zagon = async (_u, args, _cwd, env) => ((klic = { args, env }), "nasvet");
    await izberiSvetovalca("claude", dir);
    assert.deepEqual(await stanjeSvetovalca(dir), { naVoljo: [], izbran: null });
    assert.equal((await vprasajSvetovalca("Kako?", dir, zagon)).ok, false);
    assert.equal(klic, null);
    await writeFile(path.join(dir, "svetovalec-narocnina"), "");
    assert.equal((await stanjeSvetovalca(dir)).izbran, "claude");
    assert.deepEqual(await vprasajSvetovalca("Kako?", dir, zagon), { ok: true, nasvet: "nasvet", kdo: "claude" });
    assert.equal(klic!.env.ANTHROPIC_API_KEY, undefined);
    assert.ok(klic!.args.includes("--strict-mcp-config") && klic!.args.at(-2) === "--");
    assert.match(await readFile(path.join(dir, "svetovanja.jsonl"), "utf8"), /"kdo":"claude","vprasanje":"Kako\?"/);
  } finally {
    process.env.PATH = prej;
    delete process.env.ANTHROPIC_API_KEY;
    await rm(dir, { recursive: true, force: true });
    await rm(bin, { recursive: true, force: true });
  }
});
