// 16. 12. 2026: glas za klic s telefona (Lina -> OpenLine stdin). Samo glas: zaprta linija in opozorilo nista »brez glasu«.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { nastaviSintezoZaPreizkus } from "../glas.server.ts";
import { loadLine } from "../service.server.ts";
import { setupOwner } from "../auth.server.ts";
import { formaCatalog } from "../catalog.ts";
import { potrdiOpozorilo } from "../opozorilo.server.ts";
import { savePravila } from "../pravila.server.ts";
import { publishLine } from "../service.server.ts";
import { glasZaKlicTelefona, linaSprejemaKlice } from "./telefon-zagon.server.ts";

// privzeti ADC (gcloud razvijalca) je vir zetona za glas: preizkus ga ne sme brati
process.env.GOOGLE_APPLICATION_CREDENTIALS = path.join(tmpdir(), "lina-ni-privzetega-adc.json");

test("glasZaKlicTelefona: stikalo izklopljeno = brez glasu; z glasom tudi ob zaprti liniji in nepotrjenem opozorilu", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-glas-klic-"));
  try {
    nastaviSintezoZaPreizkus(async () => Buffer.alloc(0));
    assert.equal((await glasZaKlicTelefona(root, () => true)).glas, false, "glas brez mozganov Vertex: most Live bi klic zavrnil");
    await writeFile(path.join(root, "kljuci.json"), JSON.stringify({ provider: "vertex", model: "m", project: "izmisljen-projekt" }));
    assert.equal((await glasZaKlicTelefona(root, () => false)).glas, false);
    assert.equal((await loadLine(root)).open, false, "preizkus predpostavlja zaprto linijo");
    assert.deepEqual(await glasZaKlicTelefona(root, () => true), { glas: true, sprejema: false }, "zaprta linija: glas je, sprejema ne");
    nastaviSintezoZaPreizkus(null);
    assert.equal((await glasZaKlicTelefona(root, () => true)).glas, false, "brez Vertexa ni glasu");
  } finally {
    nastaviSintezoZaPreizkus(null);
    await rm(root, { recursive: true, force: true });
  }
});

// T1 (pregled izdaje po v0.2.65): lokalna tajnica + NVIDIA možgani — klic s telefona mora dobiti glas, ker ga prevzame LOKALNA pot
// (Whisper/Piper), ki ne potrebuje Vertex možganov. Brez popravka (samo liveNaVoljo) bi telefonu rekli glas:false in klic bi se izgubil.
test("T1: lokalna tajnica + NVIDIA možgani → glas je na voljo (lokalna pot ne rabi Vertexa)", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-t1-"));
  const glasMapa = await mkdtemp(path.join(tmpdir(), "lina-t1-glas-"));
  await mkdir(path.join(glasMapa, "venv", "bin"), { recursive: true });
  await writeFile(path.join(glasMapa, "venv", "bin", "python"), "");
  await writeFile(path.join(glasMapa, "sl_SI-artur-medium.onnx"), "");
  await writeFile(path.join(root, "svetovalec.json"), JSON.stringify({ tajnica: true }));
  await writeFile(path.join(root, "kljuci.json"), JSON.stringify({ provider: "nvidia", model: "qwen/qwen4-35b-a3b" }));
  const staroGlas = process.env.LINA_GLAS;
  process.env.LINA_GLAS = glasMapa;
  try {
    assert.equal((await glasZaKlicTelefona(root, () => true)).glas, true, "lokalna tajnica + NVIDIA: lokalna pot ima glas brez Vertexa");
  } finally {
    if (staroGlas === undefined) delete process.env.LINA_GLAS; else process.env.LINA_GLAS = staroGlas;
    await rm(root, { recursive: true, force: true });
    await rm(glasMapa, { recursive: true, force: true });
  }
});

test("linaSprejemaKlice (lastnik 16. 12. 2026): opozorilo, odprta linija in nacin ob tej uri - eno pravilo s sprejemom klica", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-sprejema-"));
  const sreda10 = () => new Date(2026, 11, 16, 10, 0);
  const sreda20 = () => new Date(2026, 11, 16, 20, 0);
  try {
    assert.equal(await linaSprejemaKlice(root, sreda10), false, "nova namestitev brez »Razumem«");
    const token = await setupOwner("geslo-test-1234", root);
    await publishLine({ open: true, catalog: formaCatalog() }, { token }, root);
    await publishLine({ open: true, brezGlasu: true }, { token }, root); // kot adc.server.test: odpiranje brez glasu Vertex
    assert.equal((await loadLine(root)).open, true);
    await savePravila({ prevzem: "vsi" }, token, root);
    await potrdiOpozorilo(root);
    assert.equal(await linaSprejemaKlice(root, sreda10), true);
    await savePravila({ prevzem: "izven" }, token, root);
    assert.equal(await linaSprejemaKlice(root, sreda10), false, "izven: med delovnim casom ne");
    assert.equal(await linaSprejemaKlice(root, sreda20), true, "izven: po delovnem casu da");
    await savePravila({ prevzem: "vsi" }, token, root);
    await publishLine({ open: false, catalog: formaCatalog() }, { token }, root);
    assert.equal(await linaSprejemaKlice(root, sreda10), false, "zaprta linija");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
