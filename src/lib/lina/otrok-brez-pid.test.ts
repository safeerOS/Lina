import { strict as assert } from "node:assert";
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { brezSignalaNezagnanim } from "./otrok-brez-pid.server.ts";

brezSignalaNezagnanim();
brezSignalaNezagnanim(); // drugi klic ne sme oviti že ovitega

/** Prestreže zadnji korak pred jedrom: signala ne pošlje, samo prešteje. */
function prestrezi(o: ChildProcess): () => number {
  let klicev = 0;
  (o as unknown as { _handle: { kill: (s: number) => number } })._handle.kill = () => (klicev++, 0);
  return () => klicev;
}

it("program, ki se ni zagnal: kill() ne pošlje signala nikomur (prej na naključno številko, tudi celi Linini skupini)", async () => {
  const o = spawn("/ni/takega/programa", [], { stdio: "ignore" });
  const napaka = new Promise((r) => o.once("error", r));
  const klicev = prestrezi(o);
  assert.equal(o.pid, undefined);
  assert.equal(o.kill("SIGTERM"), false);
  assert.equal(o.kill("SIGKILL"), false);
  assert.equal(klicev(), 0);
  await napaka;
});

it("program, ki teče: kill() ga ustavi kot prej", async () => {
  const o = spawn(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], { stdio: "ignore" }); // sam konča, če ga kill() ne bi
  const konec = new Promise((r) => o.once("exit", (_koda, signal) => r(signal)));
  assert.equal(o.kill("SIGINT"), true);
  assert.equal(await konec, "SIGINT"); // podani signal, ne privzeti
  assert.equal(o.kill("SIGTERM"), false);
});

it("strežnik ga vklopi ob zagonu, z izrecnim klicem (goli uvoz bi gradnja ob »sideEffects: false« izpustila)", () => {
  const zagon = readFileSync(new URL("./zagon.server.ts", import.meta.url), "utf8");
  assert.match(zagon, /function izvediZagon\([^\n]*\{\n\s*brezSignalaNezagnanim\(\);/);
});
