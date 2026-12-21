/**
 * T-8 (lastnik 21. 12. 2026, »Da«): potekel rok potrditve ni lastnikova zavrnitev. Dejanje ostane neizvedeno, model pa dobi posteno
 * besedilo in nadaljuje z drugimi koraki. Izrecni »ne« ostane »ni dovolil«.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator, type StanjeNaloge } from "./orkestrator.server.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";

const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000 } as const;
const raba = { vhod: 1, izhod: 1, predpomnjeni: 0 };

/** Naloga z enim korakom, ki caka potrditev; `odgovori` = izrecni lastnikov »ne« (sicer potece rok). */
async function potek(enojnaPotrditev: boolean, odgovori: boolean) {
  const root = await mkdtemp(path.join(os.tmpdir(), "lina-rok-"));
  let izvedeno = 0;
  const pisi: OrodjeOrkestratorja = {
    razred: "pisanje", potrditev: true,
    definicija: { ime: "pisi_x", opis: "pisi_x", parametri: { type: "object", properties: {} } },
    izvedi: async () => { izvedeno++; return { ok: true, rezultat: "ok" }; },
  };
  let i = 0;
  try {
    const o = ustvariOrkestrator(root, {
      ...brez, orodja: [pisi], rokVprasanjaMs: odgovori ? 60_000 : 20,
      klicModela: async () => (i++ === 0
        ? { ok: true, besedilo: "", klici: [{ id: "k", ime: "pisi_x", argumenti: {} }], usage: raba, razlogKonca: "orodje" }
        : { ok: true, besedilo: "Končano.", klici: [], usage: raba, razlogKonca: "konec" }),
    });
    const n = await o.nova({ cilj: "Uredi seznam.", ...(enojnaPotrditev ? { enojnaPotrditev } : {}) });
    await o.teci(n.id);
    if (odgovori) {
      const v = stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.naloga === n.id && x.stanje === "caka")!;
      await odgovoriNaVprasanje(root, v.id, "zavrni", v.zgostitev, "lastnik");
    }
    let s: StanjeNaloge | null = null;
    for (let t = 0; t < 400 && s?.faza !== "koncano"; t++) { await new Promise((r) => setTimeout(r, 10)); s = await o.preberi(n.id); }
    assert.equal(s?.faza, "koncano");
    const izid = s!.sporocila.flatMap((x) => (x.vloga === "orodje" && x.ime === "pisi_x" && !x.odlozeno ? [String(x.rezultat)] : x.vloga === "uporabnik" && x.izid?.ime === "pisi_x" ? [x.besedilo] : []));
    return { izid: izid.join("\n"), izvedeno, okuzeno: s!.okuzeno };
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}

describe("T-8: potekel rok potrditve ni zavrnitev", () => {
  for (const enojna of [true, false]) {
    const pot = enojna ? "cakajoci korak" : "odlozeni korak";
    it(`${pot}: rok poteče -> »ni odgovoril«, korak ni izveden, naloga ni okužena`, async () => {
      const r = await potek(enojna, false);
      assert.equal(r.izvedeno, 0);
      assert.match(r.izid, /ni odgovoril/);
      assert.match(r.izid, /NI izveden/);
      assert.doesNotMatch(r.izid, /ni dovolil|je zavrnjeno/);
      assert.equal(r.okuzeno, false, "Linino besedilo ni vbrizg");
    });
    it(`${pot}: izrecni lastnikov »ne« ostane »ni dovolil«`, async () => {
      const r = await potek(enojna, true);
      assert.equal(r.izvedeno, 0);
      assert.match(r.izid, /ni dovolil/);
      assert.doesNotMatch(r.izid, /ni odgovoril/);
    });
  }
});
