import assert from "node:assert/strict";
import { test } from "node:test";
import { odpriMapoPodatkov } from "./zapiski.server.ts";
import { resolveDataDir } from "./store.server.ts";
import { setupOwner } from "./auth.server.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("odpriMapoPodatkov odpre korensko mapo podatkov z xdg-open ali explorerjem", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-podatki-"));
  try {
    const root = resolveDataDir(dir);
    const token = await setupOwner("geslo1234", root);

    const klici: Array<[string, string[]]> = [];
    const izid = await odpriMapoPodatkov(
      token,
      root,
      async (ukaz, args) => {
        klici.push([ukaz, args]);
        return true;
      },
      "linux",
      { DISPLAY: ":0" },
    );

    assert.equal(izid.ok, true);
    assert.equal(izid.mapa, root);
    assert.equal(klici[0][0], "xdg-open");
    assert.deepEqual(klici[0][1], [root]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("odpriMapoPodatkov na sistemu brez zaslona javi razlog", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-podatki-"));
  try {
    const root = resolveDataDir(dir);
    const token = await setupOwner("geslo1234", root);

    const izid = await odpriMapoPodatkov(
      token,
      root,
      async () => true,
      "linux",
      {}, // brez DISPLAY ali WAYLAND_DISPLAY
    );

    assert.equal(izid.ok, false);
    assert.ok(izid.razlog.length > 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
