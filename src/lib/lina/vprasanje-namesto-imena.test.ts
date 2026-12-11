import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

test("vprašanje namesto imena: naslednji izrek ni več obravnavan kot ime", { skip: process.platform !== "linux" }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-tajnica-ime-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { loadLine, recordCaller, zacniKlicLive } = await import("./service.server.ts");
  const line = await loadLine(dir);
  line.catalog.znanje = "Delovni čas: od osmih do šestnajstih.";
  await writeFile(path.join(dir, "line.json"), JSON.stringify(line));
  await zacniKlicLive({ callSid: "ime1", from: "+38640111222", pozdrav: "Dober dan." }, dir);
  const moznosti = { razumevanje: async () => JSON.stringify({ namen: "vprasanje", odgovor: "Odprti smo od osmih do šestnajstih." }) };
  await recordCaller({ callSid: "ime1", from: "+38640111222", text: "Kdaj ste odprti?" }, dir, undefined, moznosti);
  const r = await recordCaller({ callSid: "ime1", from: "+38640111222", text: "Rabim sto nalepk za podjetje." }, dir, undefined, { razumevanje: async () => null });
  assert.match(r.call.order.povprasevanje ?? "", /nalepk/, r.reply);
});
