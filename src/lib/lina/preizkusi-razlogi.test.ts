/** Lina 0.2.44 S4: jasni razlogi pri preizkusih (rok, mapa ni delovna kopija). */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { izidPoNapakiPreizkusa, razlogBrezOvojaPreizkusa } from "./claude-naloge.server.ts";

test("S4: rok (killed/signal) je »prekinjeno po 120 s«, ne koda 1", () => {
  const r = izidPoNapakiPreizkusa({ killed: true, signal: "SIGTERM", code: null }, 120);
  assert.equal(r.prekinjeno, true);
  assert.match(r.opis, /prekinjeni po 120 s/);
  assert.equal(izidPoNapakiPreizkusa({ code: 2 }, 120).prekinjeno, false);
  assert.equal(izidPoNapakiPreizkusa({ code: 2 }, 120).koda, 2);
});

test("slepi pregled: presezen maxBuffer (killed) ni rok 120 s", () => {
  const r = izidPoNapakiPreizkusa({ killed: true, signal: "SIGTERM", code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }, 120);
  assert.equal(r.prekinjeno, false);
});

test("S4: brez peskovnika in mapa, ki ni delovna kopija, imata razlicna razloga", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-razlog-"));
  try {
    assert.equal(await razlogBrezOvojaPreizkusa(root, { najdi: () => null, platforma: "linux" }, root), "ni-peskovnika");
    assert.equal(await razlogBrezOvojaPreizkusa(root, { najdi: () => "/usr/bin/bwrap", platforma: "linux" }, path.join(root, "tuja-mapa")), "ni-delovne-kopije");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
