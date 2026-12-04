/**
 * Naloga 69 (N54-7): sibek model je pred vsakim korakom z vprasaj_lastnika vprasal »Ali dovolis ...?« poleg potrditve orodja (4x v 20 s)
 * in obstal na meji vprasanj. Eno vprasanje za eno odlocitev: prosnja za dovoljenje gre modelu nazaj, pravo vprasanje caka lastnika.
 * Vprasanja so dobesedna iz meritve 54 (n54-izidi-surovi/c01-*-sibek.vprasanja.jsonl).
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import type { SporociloOrodja } from "./providers.ts";

const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;

async function tek(vprasanje: string) {
  const root = await mkdtemp(path.join(tmpdir(), "lina-n69v-"));
  const vhodi: SporociloOrodja[][] = [];
  let i = 0;
  const model: KlicModela = async (s) => {
    vhodi.push(s.map((x) => ({ ...x })) as SporociloOrodja[]);
    i++;
    if (i === 1) return { ok: true, besedilo: "", klici: [{ id: "v1", ime: "vprasaj_lastnika", argumenti: { vprasanje } }], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "orodje" };
    return { ok: true, besedilo: "Koncano.", klici: [], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "konec" };
  };
  const o = ustvariOrkestrator(root, { ...brez, klicModela: model, orodja: [] });
  const s = await o.teci((await o.nova({ cilj: "Preberi zapiske in jih povzemi." })).id);
  return { s, vhodi };
}

for (const v of [
  "Ali dovoliš zapis testne datoteke test/leto.test.js za TDD preizkus prestopnih let?",
  "Ali dovoliš ustvarjanje varne delovne kopije za razvoj funkcije jePrestopno?",
  "Ali mi dovolite zagon preizkusov v delovni kopiji?",
  // ponovitev c01-sl-sibek na 49bd596 (meritev-69/izidi/n69-c01-sl-sibek.vprasanja.jsonl)
  "Prosim, potrdite zapisovanje nove datoteke s preizkusi test/leto.test.js.",
  "Prosim, potrdite ustvarjanje delovne kopije repozitorija, da lahko varno TDD-izvedemo nalogo.",
  "Please confirm creating the working copy.",
  "Do you allow creating a working copy?",
]) {
  test(`prosnja za dovoljenje ne caka lastnika: ${v}`, async () => {
    const { s, vhodi } = await tek(v);
    assert.notEqual(s.faza, "caka-lastnika");
    assert.ok(!s.dogodki.some((d) => d.vrsta === "vprasanje"), "lastnik ni dobil drugega vprasanja");
    const izid = vhodi[1]!.find((x) => x.vloga === "orodje");
    assert.match(String((izid as { rezultat?: string }).rezultat), /NI VPRASANO/);
  });
}

for (const v of [
  "Zavrnili ste ustvarjanje delovne kopije. Kako naj nadaljujem?",
  "Kateri primer leta naj uporabim v preizkusu?",
  "Which calendar should I use for the meeting?",
  "Can I use the existing branch or should I create a new one?",
  "Ali lahko uporabim obstoječo vejo ali naj naredim novo?",
  "Smem vedeti, katero geslo naj uporabim?",
  "May I have the API key for the staging server?",
  "Potrdite, ali je pot /home/projekt prava?",
  "Please confirm which branch to use.",
]) {
  test(`pravo vprasanje caka lastnika: ${v}`, async () => {
    const { s } = await tek(v);
    assert.equal(s.faza, "caka-lastnika");
  });
}

test("N54-5: orkestrator lahko samostojno delo dodeli Groku v ozadju (grok-ozadje), brez tihe zamenjave agenta", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-n69g-"));
  const agenti: string[] = [];
  let i = 0;
  const model: KlicModela = async () => {
    i++;
    if (i === 1) return { ok: true, besedilo: "", klici: [{ id: "d1", ime: "dodeli_pomocniku", argumenti: { mapa: "/x/projekt", naloga: "Popravi preizkus.", agent: "grok-ozadje" } }], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "orodje" };
    return { ok: true, besedilo: "Koncano.", klici: [], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "konec" };
  };
  const o = ustvariOrkestrator(root, { ...brez, klicModela: model, orodja: [], predlagajPomocniku: async (_m, _b, agent) => (agenti.push(agent), { id: "pomocnik-1" }) });
  const s = await o.teci((await o.nova({ cilj: "Popravi preizkus v projektu z agentom grok-ozadje." })).id);
  assert.deepEqual(agenti, ["grok-ozadje"]);
  assert.equal(s.faza, "caka-pomocnika");
});
