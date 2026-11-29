// NALOGA-83, najdba CodeRabbit (dokazano na pravem Windows 29. 11. 2026): ob poteku roka mora gcloud izginiti CEL,
// ne samo ovoj (cmd.exe na Windows, lupina tu). Lazni gcloud zazene otroka, ki sicer prezivi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { izvediGcloud } from "./prijava-google.server.ts";

const zivi = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("naloga 83: rok gcloud ustavi celo drevo procesov (tudi otroka ovoja)", { skip: process.platform === "win32" }, async () => {
  const m = mkdtempSync(path.join(tmpdir(), "n83-drevo-"));
  const pidDat = path.join(m, "otrok.pid");
  const g = path.join(m, "gcloud");
  writeFileSync(g, `#!/bin/sh\nsleep 30 &\necho $! > "${pidDat}"\nwait\n`);
  chmodSync(g, 0o755);
  const napaka = await new Promise<Error | null>((r) => izvediGcloud(g, ["projects", "list"], { timeout: 700, env: process.env }, (e) => r(e)));
  assert.ok(napaka, "po roku mora biti napaka");
  assert.ok(existsSync(pidDat), "lazni gcloud je zagnal otroka");
  const pid = Number(readFileSync(pidDat, "utf8"));
  await new Promise((r) => setTimeout(r, 400));
  const ostal = zivi(pid);
  if (ostal) process.kill(pid, "SIGKILL");
  assert.equal(ostal, false, "otrok gcloud je ostal po poteku roka");
});
