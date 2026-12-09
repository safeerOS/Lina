/** Pregled racunalnika 0.2.37: A2 (pokvarjen sessions.json), A5 (vzporedna napacna gesla), A3 (prejsnji povzetek ostane v vhodu). */
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { posodobiPovzetek, type SporociloAsistenta } from "./asistent-pogovor.server.ts";
import { loginOwner, sessionIsValid, setupOwner } from "./auth.server.ts";

const mapa = () => mkdtemp(path.join(tmpdir(), "lina-pregled-"));

test("A2: pokvarjen sessions.json ne ohromi prijave - seje so odjavljene, prijava dela", async () => {
  const root = await mapa();
  const zeton = await setupOwner("pravilno-geslo-1", root);
  await writeFile(path.join(root, "sessions.json"), "{ pokvarjeno");
  assert.equal(await sessionIsValid(zeton, root), false);
  const nov = await loginOwner("pravilno-geslo-1", root);
  assert.equal(await sessionIsValid(nov, root), true);
});

test("A5: sest vzporednih napacnih gesel ne obide meje petih", async () => {
  const root = await mapa();
  await setupOwner("pravilno-geslo-1", root);
  const izidi = await Promise.allSettled(Array.from({ length: 6 }, () => loginOwner("napacno-geslo-x", root)));
  const sporocila = izidi.map((i) => (i.status === "rejected" ? String((i.reason as Error).message) : "ok"));
  assert.ok(sporocila.some((s) => s.startsWith("Preveč")), sporocila.join(" | "));
  await assert.rejects(loginOwner("pravilno-geslo-1", root), /Preveč/);
});

test("A3: prejsnji povzetek gre v vhod povzemanja tudi pri dolgem izpadlem pogovoru", async () => {
  const root = await mapa();
  const sporocilo = (i: number): SporociloAsistenta => ({ vloga: i % 2 ? "lina" : "lastnik", besedilo: `s${i} ` + "x".repeat(1990), cas: `2026-12-09T10:${String(i).padStart(2, "0")}:00Z` });
  const zgodovina = Array.from({ length: 30 }, (_, i) => sporocilo(i));
  let vhod = "";
  const klic = async (c: { text: string }) => { vhod = c.text; return { ok: true, text: "STARI-POVZETEK obljuba do petka." }; };
  await posodobiPovzetek(root, zgodovina.slice(0, 20), { provider: "gemini", model: "m", key: "SKRIVNOST-KLJUC" }, klic);
  await posodobiPovzetek(root, zgodovina, { provider: "gemini", model: "m", key: "SKRIVNOST-KLJUC" }, klic);
  assert.match(vhod, /STARI-POVZETEK obljuba do petka\./);
  assert.ok(vhod.length <= 6000);
});

test("A3: vsa izpadla sporocila od zadnjega povzetka gredo v povzetek, tudi ce jih je vec kot 40", async () => {
  const root = await mapa();
  const kratko = (i: number): SporociloAsistenta => ({ vloga: i % 2 ? "lina" : "lastnik", besedilo: `obrat-${i} dogovor`, cas: new Date(Date.UTC(2026, 11, 9, 8, 0, i * 10)).toISOString() });
  let vhod = "";
  const klic = async (c: { text: string }) => { vhod = c.text; return { ok: true, text: "Povzetek." }; };
  await posodobiPovzetek(root, Array.from({ length: 120 }, (_, i) => kratko(i)), { provider: "gemini", model: "m", key: "SKRIVNOST-KLJUC" }, klic);
  for (const i of [0, 39, 60]) assert.match(vhod, new RegExp(`obrat-${i} `), `obrat-${i}`);
});
