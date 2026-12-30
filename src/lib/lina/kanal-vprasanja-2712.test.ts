/**
 * Odobritev kanala Claude na racunalniku (lastnik 30. 12. 2026): brez kartice in gumbov; Lina pove, kje se odloci. Pot kanala (brez podpisa
 * nobene odobritve) preverja kanal-claude.test.ts.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { preberiZgodovino } from "./asistent-pogovor.server.ts";
import { ORODJE_DODATKI } from "./kanal-claude.ts";
import { sporociOdobritevKanala } from "./kanal-vprasanja.server.ts";
import * as S from "./vprasanja-agentov.server.ts";

test("sporocilo pove, kje se odloci; za dodatke terminala ne omenja; v shrambi vprasanj ni nicesar", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-kv-"));
  try {
    await sporociOdobritevKanala(root, "Bash");
    await sporociOdobritevKanala(root, ORODJE_DODATKI);
    const [a, b] = (await preberiZgodovino(root)).map((x) => x.besedilo);
    assert.match(a!, /orodje Bash.*na telefonu ali v terminalu Claude Code/);
    assert.match(b!, /na telefonu\.$/);
    assert.equal(S.stanjeVprasanjZaRoot(root).vprasanja.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
