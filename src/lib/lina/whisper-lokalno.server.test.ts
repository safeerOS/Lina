/**
 * F5 lokalni Whisper: zaznava binarke in modela v stalni mapi, SHA-256 iz pripete tabele, argumenti zagona brez lupine, pripravljen
 * ukaz (nikoli izveden), rezerva v oblak, ko ga ni. Brez pravega modela in brez prenosa: lazen model z znano vsoto.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setupOwner } from "./auth.server.ts";
import { prepisiZvok } from "./glas-pogovor.server.ts";
import { BINARKA, korenWhisper, MODEL_WHISPER, nastaviWhisper, prepisiWhisperCeIzbran, stanjeWhisperja, ukazNamestitve, type Izvajalec, type ModelWhisper } from "./whisper-lokalno.server.ts";

const mape: string[] = [];
after(async () => { for (const m of mape) await rm(m, { recursive: true, force: true }); });

const VSEBINA = Buffer.from("lazen-ggml-model");
const LAZEN: ModelWhisper = { ...MODEL_WHISPER, datoteka: "ggml-lazen.bin", sha256: createHash("sha256").update(VSEBINA).digest("hex"), velikost: VSEBINA.length };
const ZVOK = "A".repeat(400);

async function priprava(o: { binarka?: boolean; model?: Buffer; izbran?: boolean } = {}) {
  const d = await mkdtemp(path.join(tmpdir(), "lina-whisper-"));
  mape.push(d);
  const z = await setupOwner("geslo-test-whisper-1234", d);
  const k = korenWhisper(d);
  await mkdir(k, { recursive: true });
  if (o.binarka !== false) {
    await writeFile(path.join(k, BINARKA), "#!/bin/false\n");
    await chmod(path.join(k, BINARKA), 0o700);
  }
  if (o.model !== undefined) await writeFile(path.join(k, LAZEN.datoteka), o.model);
  if (o.izbran) await nastaviWhisper(true, z, d);
  const klici: Array<{ program: string; args: string[] }> = [];
  const izvajalec: Izvajalec = async (program, args) => {
    klici.push({ program, args });
    return path.basename(program) === BINARKA ? { koda: 0, izhod: "  Pomakni   dol.\n" } : { koda: 0, izhod: "" };
  };
  return { d, z, k, klici, odv: { izvajalec, model: LAZEN } };
}

test("namescen, preverjen in izbran: whisper-cli s stalnimi potmi in brez besedila uporabnika v argumentih", async () => {
  const p = await priprava({ model: VSEBINA, izbran: true });
  assert.deepEqual(await prepisiWhisperCeIzbran(Buffer.from("x"), "audio/webm", p.d, p.odv), { besedilo: "Pomakni dol." });
  const w = p.klici.find((c) => path.basename(c.program) === BINARKA)!;
  assert.equal(w.program, path.join(p.k, BINARKA));
  assert.ok(path.isAbsolute(w.program));
  const wav = p.klici[0]!.args.at(-1)!;
  assert.deepEqual(w.args.slice(0, 8), ["-m", path.join(p.k, LAZEN.datoteka), "-f", wav, "-l", "sl", "-nt", "-np"]);
  assert.equal(w.args[8], "-t");
  // brez lupine: execFile z izrecnim shell: false, nikjer exec/spawn z lupino
  const src = readFileSync(new URL("./whisper-lokalno.server.ts", import.meta.url), "utf8");
  assert.match(src, /execFile\(program, args, \{[^}]*shell: false/);
  assert.doesNotMatch(src, /shell: true|\bexec\(|execSync|spawnSync/);
});

test("SHA-256: napacna vsebina iste dolzine ali napacna velikost = ni pripravljen, prepis ne zazene nicesar", async () => {
  const slab = Buffer.from(VSEBINA);
  slab[0] = slab[0]! ^ 1;
  for (const model of [slab, Buffer.concat([VSEBINA, Buffer.from("x")])]) {
    const p = await priprava({ model, izbran: true });
    const st = await stanjeWhisperja(p.d, p.odv);
    assert.deepEqual([st.binarka, st.model, st.pripravljen], [true, false, false]);
    const r = await prepisiWhisperCeIzbran(Buffer.from("x"), "audio/webm", p.d, p.odv);
    assert.match(r && "napaka" in r ? r.napaka : "", /manjka preverjen model ggml-lazen\.bin\. Posnetek ni šel v oblak/);
    assert.equal(p.klici.length, 0);
  }
});

test("izbran, a ni pripravljen: napaka pove, kaj manjka; ni izbran: null; pokvarjen zapis izbire ne pomeni oblaka", async () => {
  for (const [o, manjka] of [
    [{ binarka: false, model: VSEBINA, izbran: true }, /manjka program whisper\.cpp\. /],
    [{ izbran: true }, /manjka preverjen model ggml-lazen\.bin\. /],
    [{ binarka: false, izbran: true }, /manjka program whisper\.cpp in preverjen model ggml-lazen\.bin\. /],
  ] as const) {
    const p = await priprava(o);
    const r = await prepisiWhisperCeIzbran(Buffer.from("x"), "audio/webm", p.d, p.odv);
    assert.match(r && "napaka" in r ? r.napaka : "", manjka);
    assert.equal(p.klici.length, 0);
  }
  const p = await priprava({ model: VSEBINA });
  assert.equal(await prepisiWhisperCeIzbran(Buffer.from("x"), "audio/webm", p.d, p.odv), null);
  assert.equal((await stanjeWhisperja(p.d, p.odv)).izbran, false);
  await assert.rejects(nastaviWhisper(true, "napacen", p.d));
  const q = await priprava({ binarka: false });
  await writeFile(path.join(q.d, "whisper-lokalno.json"), "{pokvarjeno");
  assert.ok("napaka" in ((await prepisiWhisperCeIzbran(Buffer.from("x"), "audio/webm", q.d, q.odv)) ?? {}));
});

test("jezik prepisa: jezik vmesnika s seznama sl/en; neznan ali sovrazen vnos nikoli ne pride v argumente", async () => {
  const p = await priprava({ model: VSEBINA, izbran: true });
  const jezik = async (j: unknown) => {
    p.klici.length = 0;
    await prepisiZvok(ZVOK, "audio/webm", p.z, p.d, {}, { ...p.odv, jezik: j });
    const a = p.klici.find((c) => path.basename(c.program) === BINARKA)!.args;
    return a[a.indexOf("-l") + 1];
  };
  assert.equal(await jezik("en"), "en");
  assert.equal(await jezik("sl"), "sl");
  for (const j of [undefined, "de", "--help", ["en"], "en "]) assert.equal(await jezik(j), "sl", String(j));
  // brez podatka odjemalca: shranjena izbira vmesnika
  const { shraniIzbiroJezika } = await import("./jezik.server.ts");
  await shraniIzbiroJezika("en", p.z, p.d);
  assert.equal(await jezik(undefined), "en");
  assert.equal(await jezik("sl"), "sl");
  const beri = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  assert.match(beri("./functions.ts"), /prepisiZvok\([^;]*\{ jezik: data\?\.jezik \}\)/);
  assert.match(beri("../../components/lina2/pogovor.tsx"), /prepisFn\(\{ data: \{[^;]*jezik: jezikVmesnika\(\) \} \}\)/);
});

test("prepis v pogovoru: lokalni Whisper namesto oblaka; ni izbran = obicajna pot (oblak); izbran nikoli oblak", async () => {
  const p = await priprava({ model: VSEBINA, izbran: true });
  assert.deepEqual(await prepisiZvok(ZVOK, "audio/webm", p.z, p.d, {}, p.odv), { ok: true, besedilo: "Pomakni dol.", pot: "whisper-lokalno" });
  // ni izbran: gre po obicajni poti (tu brez mozganov = sporocilo oblaka), whisper-cli se ne zazene
  const q = await priprava({ model: VSEBINA });
  const r = await prepisiZvok(ZVOK, "audio/webm", q.z, q.d, {}, q.odv);
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.sporocilo, /možganov/);
  assert.equal(q.klici.length, 0);
  // izbran in namescen, a odpove ali vrne le oznako brez govora: napaka, posnetek NE gre v oblak (ne pride do mozganov)
  const n = await priprava({ model: VSEBINA, izbran: true });
  const odpoved: Izvajalec = async (program) => ({ koda: path.basename(program) === BINARKA ? 1 : 0, izhod: "" });
  const rn = await prepisiZvok(ZVOK, "audio/webm", n.z, n.d, {}, { ...n.odv, izvajalec: odpoved });
  assert.match(rn.ok ? "" : rn.sporocilo, /Lokalni prepis z Whisperjem ni uspel.*Posnetek ni šel v oblak/);
  const prazno: Izvajalec = async (program) => ({ koda: 0, izhod: path.basename(program) === BINARKA ? " [BLANK_AUDIO]\n" : "" });
  const rp = await prepisiZvok(ZVOK, "audio/webm", n.z, n.d, {}, { ...n.odv, izvajalec: prazno });
  assert.match(rp.ok ? "" : rp.sporocilo, /Nisem slišala/);
  // izbran, a ni namescen: ista pot napake, nikoli oblak
  const b = await priprava({ binarka: false, model: VSEBINA, izbran: true });
  const rb = await prepisiZvok(ZVOK, "audio/webm", b.z, b.d, {}, b.odv);
  assert.match(rb.ok ? "" : rb.sporocilo, /manjka program whisper\.cpp.*Posnetek ni šel v oblak/);
});

test("ukaz za namestitev: pripeta revizija, velikost in vsota; samo besedilo za lastnika", () => {
  const u = ukazNamestitve("/tmp/lina 'x'");
  assert.match(u, new RegExp(`resolve/${MODEL_WHISPER.revizija}/${MODEL_WHISPER.datoteka}`));
  assert.match(u, new RegExp(`${MODEL_WHISPER.sha256}  ${MODEL_WHISPER.datoteka}' \\| sha256sum -c -`));
  assert.match(u, /--branch v1\.9\.6/);
  assert.match(u, /rev-parse HEAD\)" = 96ec4d98/);
  // vsak korak ustavi naslednje
  assert.ok(u.split("\n").slice(0, -1).every((v) => v.endsWith(" &&")));
  assert.match(u, /'\/tmp\/lina '\\''x'\\''\/whisper'/);
  assert.equal(MODEL_WHISPER.velikost, 574_041_195);
  // modul nikoli sam ne prenasa (brez fetch in brez prenesiPreverjeno)
  const src = readFileSync(new URL("./whisper-lokalno.server.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /fetch\(|prenesiPreverjeno|httpsFetch/);
});
