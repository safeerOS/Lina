import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  cakaLastnika,
  prestejCakajoca,
  stanjeIzFazeOrkestratorja,
  urediOpravila,
  type OpraviloNaMizi,
} from "./openbot/task-groups.ts";
import {
  deliRutine,
  izluciNavodiloRutine,
  naslednjiZagonRutine,
  odprtiDeli,
  ovijNavodiloRutine,
  razcleniUrnikRutine,
} from "./openbot/routine-planner.ts";
import {
  oblikujPredogledDejanja,
  pocloveciImeOrodja,
  ponujaTrajnoDovoljenje,
} from "./openbot/standing-rules.ts";
import { setupOwner } from "./auth.server.ts";
import { preveriInPozeniRutine, stanjeRutin, ukazRutin } from "./rutine.server.ts";
import { orkestrator, stanjeOrkestratorja, ukazOrkestratorja } from "./orkestrator.server.ts";
import { obdelajClaudeCode, obdelajOrkestrator } from "./asistent-pogovor.server.ts";

describe("OpenBot / OpenDuet delavnica", () => {
  it("razvrsti opravila tako, da cakanje na lastnika in napake vedno pridejo pred aktivnimi", () => {
    const seznam: OpraviloNaMizi[] = [
      { id: "done", naslov: "Koncano", stanje: "resolved", posodobljeno: "2026-12-05T10:00:00Z", vir: "orkestrator", podatki: null },
      { id: "work", naslov: "Tece", stanje: "working", posodobljeno: "2026-12-05T11:00:00Z", vir: "orkestrator", podatki: null },
      { id: "err", naslov: "Napaka", stanje: "failed", posodobljeno: "2026-12-05T09:00:00Z", vir: "orkestrator", podatki: null },
      { id: "hand", naslov: "Caka vnos", stanje: "needs_input", posodobljeno: "2026-12-05T09:30:00Z", vir: "orkestrator", podatki: null },
      { id: "rev", naslov: "Potrdi", stanje: "ready_for_review", posodobljeno: "2026-12-05T08:00:00Z", vir: "orkestrator", podatki: null },
    ];
    const urejeno = urediOpravila(seznam, Date.parse("2026-12-06T00:00:00Z")) /* fiksen "zdaj": zapadli datum ni vec casovna bomba */;
    assert.deepEqual(urejeno.map((x) => x.id), ["rev", "hand", "err", "work", "done"]);
    assert.equal(prestejCakajoca(urejeno), 3);
    assert.equal(cakaLastnika(stanjeIzFazeOrkestratorja("caka-lastnika")), true);
    assert.equal(stanjeIzFazeOrkestratorja("koncano", true), "failed");
  });

  it("ovije navodilo rutine in razcleni urnike ter vec-koracne kontrolne sezname", () => {
    const ovito = ovijNavodiloRutine("Preveri mape");
    assert.equal(ovijNavodiloRutine(ovito), ovito);
    assert.equal(izluciNavodiloRutine(ovito), "Preveri mape");

    const koraki = deliRutine("1. Preglej dnevnike napak\n2. Zapisi povzetek\n3. Obvesti lastnika");
    assert.equal(koraki.length, 3);
    const odprti = odprtiDeli(koraki, "Korak 1: opravljeno\nKorak 2: done");
    assert.deepEqual(odprti.map((o) => o.stevilka), [3]);

    const vsakih = razcleniUrnikRutine("Vsakih 15 minut preveri gradnjo");
    assert.equal(vsakih?.vrsta, "interval");
    assert.equal(vsakih?.vrsta === "interval" ? vsakih.minut : 0, 15);

    const obUra = razcleniUrnikRutine("Vsak dan ob 08:30 pripravi pregled");
    assert.equal(obUra?.vrsta, "dnevno");
    assert.equal(obUra?.vrsta === "dnevno" ? obUra.ura : -1, 8);
    assert.equal(obUra?.vrsta === "dnevno" ? obUra.minuta : -1, 30);

    const naslednji = naslednjiZagonRutine(obUra!, Date.UTC(2026, 11, 5, 10, 0, 0));
    assert.ok(naslednji > Date.UTC(2026, 11, 5, 10, 0, 0));
    assert.equal(razcleniUrnikRutine("Naredi testno skripto"), null);
  });

  it("trajna dovoljenja omeji na varna orodja in polepsa JSON predogled", () => {
    assert.equal(ponujaTrajnoDovoljenje({ orodje: "zapisi_datoteko", besedilo: '{"pot":"/tmp/a.txt"}' }), true);
    assert.equal(ponujaTrajnoDovoljenje({ orodje: "poslji_eposto", besedilo: "{}" }), false);
    assert.equal(ponujaTrajnoDovoljenje({ orodje: "orca", besedilo: '{"dejanje":"preberi"}' }), false, "Orca: brez »Za to nalogo«");
    assert.equal(ponujaTrajnoDovoljenje({ orodje: "lupina", besedilo: "rm -rf /tmp/x" }), false);
    assert.equal(ponujaTrajnoDovoljenje({ orodje: "zapisi_datoteko", okuzeno: true }), false);
    assert.equal(ponujaTrajnoDovoljenje({ orodje: "zapisi_datoteko", predaja: true }), false);

    assert.equal(pocloveciImeOrodja("zapisi_datoteko"), "Zapisi datoteko");
    const predogled = oblikujPredogledDejanja("zapisi_datoteko", JSON.stringify({ pot: "/home/u/Lina-naloge/a.yml", vsebina: "name: CI" }));
    assert.equal(predogled.pot, "/home/u/Lina-naloge/a.yml");
    assert.match(predogled.podrobnosti, /Pot: \/home\/u\/Lina-naloge\/a\.yml/);
    // en argument s presledkom ni videti kot dva (isti prikaz kot v stavku)
    assert.equal(oblikujPredogledDejanja("kernel_ukaz", JSON.stringify({ ukaz: ["rm", "-r", "a b", "c"] })).podrobnosti, 'Ukaz: rm -r "a b" c');
  });

  it("upravlja rutine (dodajanje, preklop, rocni zagon in urnik) brez zunanjih stranskih ucinkov", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-rutine-"));
    try {
      const token = await setupOwner("geslo-openbot-1234", dir);
      const zagnane: string[] = [];
      const mockIzvedi = async (_r: string, rut: { id: string; navodilo: string }) => {
        zagnane.push(`${rut.id}:${rut.navodilo}`);
        return { ok: true, nalogaId: "o-mock-1", povzetek: "Vse v redu" };
      };
      const st1 = await ukazRutin(token, {
        vrsta: "nova",
        navodilo: "Vsak dan ob 09:00 preveri napake in samo porocaj",
        samoPovej: true,
      }, dir, true, { zdajMs: Date.UTC(2026, 11, 5, 7, 0, 0), izvedi: mockIzvedi });
      assert.equal(st1.rutine.length, 1);
      const id = st1.rutine[0]!.id;
      assert.equal(st1.rutine[0]!.samoPovej, true);

      // ista ura kot ob ustvarjanju: brez nje rocni zagon premakne naslednji tek za danasnji dan in preizkus pade po 6. 12. 2026
      const st2 = await ukazRutin(token, { vrsta: "zazeni", id }, dir, true, { zdajMs: Date.UTC(2026, 11, 5, 7, 0, 0), izvedi: mockIzvedi });
      assert.equal(st2.rutine.length, 1);
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(zagnane.length, 1);

      await ukazRutin(token, { vrsta: "preklopi", id, vklopljena: false }, dir, true);
      const prebrano = await stanjeRutin(token, dir);
      assert.equal(prebrano.rutine[0]!.vklopljena, false);

      // Vklopljena rutina, ki je zapadla po casu, se zazene prek preveriInPozeniRutine
      await ukazRutin(token, { vrsta: "preklopi", id, vklopljena: true }, dir, true, { zdajMs: Date.UTC(2026, 11, 5, 7, 0, 0) });
      const sprozene = await preveriInPozeniRutine(dir, Date.UTC(2026, 11, 6, 12, 0, 0), mockIzvedi);
      assert.deepEqual(sprozene, [id]);
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(zagnane.length, 2);

      const st3 = await ukazRutin(token, { vrsta: "izbrisi", id }, dir, true);
      assert.equal(st3.rutine.length, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("orkestrator podpira prevzem (OpenDuet handoff), predajo nazaj in ponovitev", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-ork-handoff-"));
    try {
      const token = await setupOwner("geslo-openbot-1234", dir);
      const o = orkestrator(dir);
      const s = await o.nova({ cilj: "Pripravi testni potek", enojnaPotrditev: true });
      const prevzeta = await o.prevzemi(s.id);
      assert.equal(prevzeta.faza, "caka-lastnika");

      const rPredaj = await ukazOrkestratorja(token, { vrsta: "predaj-nazaj", id: s.id, opomba: "Prijavil sem se v racun" }, dir, true);
      const nal = rPredaj.naloge.find((x) => x.id === s.id);
      assert.ok(nal);

      await o.ustavi(s.id).catch(() => undefined);
      const rPonovi = await ukazOrkestratorja(token, { vrsta: "ponovi", id: s.id }, dir, true);
      const pon = rPonovi.naloge.find((x) => x.id !== s.id && x.faza !== "ustavljeno");
      assert.ok(pon);
      await o.ustavi(pon.id).catch(() => undefined);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("obdelajOrkestrator zazene nalogo ob dovoljeni oznaki in jo ob nedovoljenem pogovoru odstrani S SLEDJO (A2, ne tiho)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-pog-ork-"));
    // v pravi ~/Lina-naloge so lahko starejse naloge s preizkusi: projekt bi dobil se njihovo merilo
    const dom = process.env.HOME;
    process.env.HOME = dir;
    try {
      const token = await setupOwner("geslo-openbot-1234", dir);
      const surovo = "Zapisujem datoteko.\n[[orkestrator: Ustvari build.yml v ~/Lina-naloge/test]]";
      const brezDovoljenja = await obdelajOrkestrator(dir, surovo, false);
      assert.ok(brezDovoljenja.startsWith("Zapisujem datoteko."));
      assert.ok(!brezDovoljenja.includes("[[orkestrator:"));
      assert.match(brezDovoljenja, /Naloge nisem zagnala/);  // A2: zavrzena naloga pusti sled

      const zClaude = await obdelajClaudeCode(dir, surovo, true, {}, false, { lastnik: "Naredi build.yml" });
      assert.ok(zClaude.includes("[[orkestrator:"));

      const izid = await obdelajOrkestrator(dir, zClaude, true, { lastnik: "Naredi build.yml", jezik: "sl" });
      assert.ok(!izid.includes("[[orkestrator:"));
      // obstoječa mapa (ni sveže ustvarjena za to nalogo): Lina pripravi listino in čaka lastnikov »Potrdi listino«
      assert.match(izid, /Pripravila sem projekt p-[a-f0-9]{16}[\s\S]*Potrdi listino/);
      const pred = await stanjeOrkestratorja(token, dir);
      assert.equal(pred.naloge.length, 0, "pred potrditvijo listine naloga ne teče");
      const caka = pred.projekti.find((x) => x.faza === "cakam-listino");
      assert.ok(caka?.listina);
      assert.ok(!caka.merila.some((m) => m.vrsta === "preizkus"), "pot ~/Lina-naloge/test ni zahteva po preizkusih");

      const st = await ukazOrkestratorja(token, { vrsta: "projekt-potrdi", projekt: caka.id, zgostitev: caka.listina.zgostitev }, dir);
      assert.equal(st.naloge.length, 1);
      assert.ok(st.naloge[0]!.cilj.includes("Ustvari build.yml v ~/Lina-naloge/test"));
      assert.match(st.naloge[0]!.projekt ?? "", /^p-[a-f0-9]{16}$/);
      // lastnik 9. 12. 2026: potrjena listina je ena potrditev za varne korake cele naloge
      assert.equal((await orkestrator(dir).preberi(st.naloge[0]!.id))?.odobrenaNaloga, true);
      await orkestrator(dir).ustavi(st.naloge[0]!.id).catch(() => undefined);
    } finally {
      if (dom === undefined) delete process.env.HOME; else process.env.HOME = dom;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Neomejeni koraki in nacin Turbo", () => {
  it("samostojna naloga brez izrecne meje nima omejitve korakov; izrecna meja ostane", async () => {
    const { normirajProracun, presezenaMeja } = await import("./orkestrator.ts");
    const dir = mkdtempSync(path.join(tmpdir(), "lina-turbo-"));
    try {
      const o = orkestrator(dir);
      const s = await o.nova({ cilj: "Dolga naloga brez meje" });
      assert.equal(s.proracun.najvecKorakov, 0);
      assert.equal(presezenaMeja(s.proracun, { vhod: 0, izhod: 0, klici: 0, ocenjeno: false }, 0, 100000), null);
      assert.equal(normirajProracun({ najvecKorakov: 3 }).najvecKorakov, 3);
      const z = await o.nova({ cilj: "Z mejo", proracun: { najvecKorakov: 5 } });
      assert.equal(z.proracun.najvecKorakov, 5);
      await o.ustavi(s.id).catch(() => undefined);
      await o.ustavi(z.id).catch(() => undefined);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("Turbo se privzeto vklopi ob zagonu, ga lastnik izklopi in stanje to pove", async () => {
    const { jeTurboVklopljen, zagonPrivzetoTurbo } = await import("./orkestrator.server.ts");
    const dir = mkdtempSync(path.join(tmpdir(), "lina-turbo2-"));
    try {
      const token = await setupOwner("geslo-turbo-1234", dir);
      assert.equal(await jeTurboVklopljen(dir), false);
      await zagonPrivzetoTurbo(dir);
      assert.equal(await jeTurboVklopljen(dir), true);
      const st = await ukazOrkestratorja(token, { vrsta: "turbo", vklop: false }, dir, true);
      assert.equal(st.turbo, false);
      await zagonPrivzetoTurbo(dir);
      assert.equal(await jeTurboVklopljen(dir), false, "izrecen izklop ostane");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
