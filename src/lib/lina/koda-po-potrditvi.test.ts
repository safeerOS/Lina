/**
 * T-12 (lastnik 21. 12. 2026): »Spremembo kode lahko nacrtuje ... a kode ne sme spremeniti brez potrditve«. Obstojeco datoteko z izvorno
 * kodo Lina spremeni sele po potrditvi TEGA klica - tudi ob odobrenem nacrtu, enojni potrditvi in Turbu. Izjemi: delovna kopija te
 * naloge in ~/Lina-naloge. Preizkusi gredo skozi pravo zanko in prava orodja. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { nastaviKernel, orodjaKernela } from "./lina-kernel.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { nastaviTurbo, ustvariOrkestrator, type StanjeNaloge } from "./orkestrator.server.ts";
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import { zabeleziKopijo } from "./razvojni-tok.server.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";

const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000 } as const;
const raba = { vhod: 1, izhod: 1, predpomnjeni: 0 };
// dovolj vrstic, da sprememba ene ne sprozi vrat prepisa (NALOGA-92 vprasa ob izgubi nad 20 % vrstic in bi skrila manjkajoce pravilo)
const REP = Array.from({ length: 20 }, (_, i) => `// vrstica ${i}\n`).join("");
const STARA = `export const a = 1;\n${REP}`;
const NOVA = `export const a = 2;\n${REP}`;
type Klic = [ime: string, argumenti: Record<string, unknown>];
type Nacin = "nacrt" | "enojna" | "turbo" | "nacrt+turbo" | "brez";

let baza = "", root = "", proj = "", dom = "";
const prejDom = process.env.HOME;

beforeEach(async () => {
  baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-t12-")));
  [root, proj, dom] = [path.join(baza, "podatki"), path.join(baza, "projekt"), path.join(baza, "dom")];
  for (const m of [root, proj, path.join(dom, "Lina-naloge", "x")]) await mkdir(m, { recursive: true });
  process.env.HOME = dom;
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({
    v: 1, mape: [proj], naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", [proj]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []),
  }));
});
afterEach(async () => {
  process.env.HOME = prejDom;
  await rm(baza, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

const model = (klici: Klic[]) => {
  let i = 0;
  return async () => (i < klici.length
    ? { ok: true as const, besedilo: "", klici: [{ id: `k${i}`, ime: klici[i]![0], argumenti: klici[i++]![1] }], usage: raba, razlogKonca: "orodje" as const }
    : { ok: true as const, besedilo: "Končano.", klici: [], usage: raba, razlogKonca: "konec" as const });
};

async function zazeni(nacin: Nacin, klici: Klic[], m: { rokMs?: number; priprava?: (nalogaId: string) => Promise<void> } = {}) {
  await nastaviTurbo(nacin.includes("turbo"), root);
  const o = ustvariOrkestrator(root, { ...brez, orodja: [...orodjaLine(root), ...orodjaKernela(root)], klicModela: model(klici), ...(m.rokMs ? { rokVprasanjaMs: m.rokMs } : {}) });
  const n = await o.nova({ cilj: "Popravi a.ts v projektu.", tip: "programiranje", ...(nacin === "brez" ? {} : { enojnaPotrditev: true }), ...(nacin.startsWith("nacrt") ? { odobrenNacrt: true } : {}) });
  await m.priprava?.(n.id);
  if (nacin === "enojna") await o.odobriNalogo(n.id);
  return { o, id: n.id, s: await o.teci(n.id) };
}
const vprasanje = (id: string) => stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.naloga === id && x.stanje === "caka");
const cakaNa = (s: StanjeNaloge) => s.odprti.find((k) => k.id === s.cakanje?.klicId)?.ime ?? s.odlozeni?.[0]?.klic.ime;
const vsebina = (p: string) => readFile(p, "utf8");
async function cakaj(fn: () => Promise<boolean> | boolean) {
  for (const konec = Date.now() + ROK_CAKANJA_PREIZKUSA_MS; Date.now() < konec; await new Promise((r) => setTimeout(r, 10))) if (await fn()) return;
  throw new Error("pogoj ni izpolnjen");
}
const zamenjaj = (pot: string): Klic => ["uredi_kodo", { pot, vrsta: "zamenjaj", staraVsebina: "a = 1", novaVsebina: "a = 2" }];
const zapisi = (pot: string): Klic => ["uredi_kodo", { pot, vrsta: "zapisi", novaVsebina: NOVA }];
const prepisi = (pot: string): Klic => ["zapisi_datoteko", { pot, vsebina: NOVA, prepisi: true, celotna: true }];
const dodaj = (pot: string): Klic => ["dodaj_na_konec", { pot, besedilo: "export const b = 3;\n" }];

describe("T-12: obstojeca koda se spremeni sele po potrditvi tega klica", () => {
  for (const nacin of ["nacrt", "enojna", "turbo", "nacrt+turbo"] as const) {
    for (const [ime, k] of [["uredi_kodo zamenjaj", zamenjaj], ["uredi_kodo zapisi", zapisi], ["zapisi_datoteko", prepisi], ["dodaj_na_konec", dodaj]] as const) {
      it(`${nacin}: ${ime} nad a.ts caka lastnika, vsebina ostane`, async () => {
        const a = path.join(proj, "a.ts");
        await writeFile(a, STARA);
        const { id, s } = await zazeni(nacin, [k(a)]);
        assert.equal(await vsebina(a), STARA, "koda spremenjena brez potrditve");
        assert.equal(s.faza, "caka-potrditev");
        assert.equal(cakaNa(s), k(a)[0]);
        // lastnik vidi pot in spremembo
        const p = vprasanje(id)!;
        assert.equal(p.odrezano, false);
        assert.ok(p.predogled.includes(a), p.predogled);
        for (const v of Object.values(k(a)[1])) if (typeof v === "string") assert.ok(p.predogled.includes(JSON.stringify(v).slice(1, -1)), `${v} ni v ${p.predogled}`);
      });
    }
  }

  // obvodi: koncnica z velikimi crkami, brez koncnice (shebang ali Makefile), skripta v »dokumentu«, neznana in nastavitvena koncnica
  for (const [ime, zacetek] of [
    ["A.TS", STARA], ["zazeni", "#!/bin/sh\necho a = 1\n"], ["Makefile", "a = 1\n"], ["opis.txt", "#!/usr/bin/env python3\na = 1\n"],
    ["CMakeLists.txt", "a = 1\n"], ["requirements.txt", "a = 1\n"], ["package.json", '{"a = 1":0}\n'], ["x.neznano", "a = 1\n"], ["AGENTS.md", "a = 1\n"], ["skill.md", "a = 1\n"], ["copilot-instructions.md", "a = 1\n"],
  ] as const) {
    it(`Turbo: ${ime} je koda, caka lastnika`, async () => {
      const p = path.join(proj, ime);
      const stara = zacetek + REP;
      await writeFile(p, stara);
      const { s } = await zazeni("turbo", [zamenjaj(p)]);
      assert.equal(await vsebina(p), stara);
      assert.equal(s.faza, "caka-potrditev");
    });
  }

  it("Turbo: pot prek mape-povezave, .. , ~ ali /. ne obide potrditve", async () => {
    const a = path.join(proj, "a.ts");
    await writeFile(a, STARA);
    await symlink(proj, path.join(dom, "Lina-naloge", "x", "povezava"));
    await symlink(a, path.join(proj, "opis.md"));
    for (const pot of [path.join(dom, "Lina-naloge", "x", "povezava", "a.ts"), `${dom}/Lina-naloge/x/../../../projekt/a.ts`, "~/../projekt/a.ts", `${a}/.`, `${proj}//a.ts`, path.join(proj, "opis.md")]) {
      for (const k of [zamenjaj, zapisi, prepisi, dodaj]) {
        await zazeni("turbo", [k(pot)]);
        assert.equal(await vsebina(a), STARA, `${k.name} ${pot}`);
      }
    }
  });

  it("Turbo: trda povezava v ~/Lina-naloge na kodo projekta caka lastnika (dodajanje pise v isto datoteko)", async () => {
    const a = path.join(proj, "a.ts");
    await writeFile(a, STARA);
    const l = path.join(dom, "Lina-naloge", "x", "a.ts");
    await link(a, l);
    const { s } = await zazeni("turbo", [dodaj(l)]);
    assert.equal(await vsebina(a), STARA);
    assert.equal(s.faza, "caka-potrditev");
  });

  it("»da« velja za ta klic: prva sprememba se izvede, druga v isti nalogi spet vprasa", async () => {
    const [a, b] = [path.join(proj, "a.ts"), path.join(proj, "b.ts")];
    for (const p of [a, b]) await writeFile(p, STARA);
    const { id } = await zazeni("nacrt+turbo", [zamenjaj(a), zamenjaj(b)]);
    const v1 = vprasanje(id)!;
    await odgovoriNaVprasanje(root, v1.id, "dovoli", v1.zgostitev, "lastnik");
    await cakaj(() => !!vprasanje(id) && vprasanje(id)!.id !== v1.id);
    assert.equal(await vsebina(a), NOVA);
    assert.equal(await vsebina(b), STARA);
  });

  it("nenadzorovana naloga ne obvisi: po roku je sprememba zavrnjena, koda ostane, naloga se konca", async () => {
    const a = path.join(proj, "a.ts");
    await writeFile(a, STARA);
    const { o, id } = await zazeni("nacrt+turbo", [zamenjaj(a)], { rokMs: 40 });
    await cakaj(async () => ["koncano", "ustavljeno", "napaka"].includes((await o.preberi(id))!.faza));
    const s = (await o.preberi(id))!;
    assert.equal(await vsebina(a), STARA);
    assert.ok(s.sporocila.some((x) => x.vloga === "orodje" && /v roku ni odgovoril; korak NI izveden|ni dovolil \(rok\)/.test(String(x.rezultat))), "model izve, da sprememba ni izvedena");
  });
});

describe("T-12: kar ni obstojeca koda, ostane po starem", () => {
  const tece = async (nacin: Nacin, k: Klic, pot: string, pricakovano: string) => {
    const { s } = await zazeni(nacin, [k]);
    assert.notEqual(s.faza, "caka-potrditev", cakaNa(s));
    assert.equal(await vsebina(pot), pricakovano);
  };
  for (const nacin of ["nacrt", "enojna", "turbo"] as const) {
    it(`${nacin}: nova datoteka, dokument in ~/Lina-naloge tecejo brez vprasanja`, async () => {
      await tece(nacin, zapisi(path.join(proj, "nova.ts")), path.join(proj, "nova.ts"), NOVA);
      const md = path.join(proj, "opis.md");
      await writeFile(md, `a = 1\n${REP}`);
      await tece(nacin, zamenjaj(md), md, `a = 2\n${REP}`);
      const l = path.join(dom, "Lina-naloge", "x", "a.ts");
      await writeFile(l, STARA);
      await tece(nacin, zamenjaj(l), l, NOVA);
    });
  }

  it("delovna kopija te naloge tece, kopija druge naloge vprasa", async () => {
    for (const svoja of [true, false]) {
      const kopija = path.join(proj, svoja ? "svoja" : "tuja");
      await mkdir(path.join(kopija, ".git"), { recursive: true });
      const a = path.join(kopija, "a.ts");
      await writeFile(a, STARA);
      const { s } = await zazeni("turbo", [zamenjaj(a)], {
        priprava: (id) => zabeleziKopijo(root, { pot: kopija, izvor: proj, veja: "lina-delo-x", osnova: "0".repeat(40), naloga: svoja ? id : "o-0000000000000000" }),
      });
      assert.equal(await vsebina(a), svoja ? NOVA : STARA);
      assert.equal(s.faza === "caka-potrditev", !svoja, s.faza);
    }
  });

  it("kernel_zapisi: obstojeca koda v kopiji druge naloge vprasa, v svoji kopiji ne", async () => {
    for (const svoja of [true, false]) {
      const kopija = path.join(proj, svoja ? "svoja" : "tuja");
      await mkdir(path.join(kopija, ".git"), { recursive: true });
      const a = path.join(kopija, "a.ts");
      await writeFile(a, STARA);
      const { s } = await zazeni("turbo", [["kernel_zapisi", { pot: a, vsebina: NOVA }]], {
        // izklopljen Kernel: preizkus meri samo vprasanje, Kernel se ne zazene
        priprava: async (id) => void (await nastaviKernel(false, root), await zabeleziKopijo(root, { pot: kopija, izvor: proj, veja: "lina-delo-x", osnova: "0".repeat(40), naloga: svoja ? id : "o-0000000000000000" })),
      });
      assert.equal(s.faza === "caka-potrditev", !svoja, s.faza);
      if (!svoja) assert.equal(await vsebina(a), STARA);
    }
  });

  it("brez odobritve in Turba vprasa tudi nova datoteka in dokument (pravilo se ne zrahlja)", async () => {
    await writeFile(path.join(proj, "opis.md"), "a = 1\n");
    for (const k of [zapisi(path.join(proj, "nova.ts")), prepisi(path.join(proj, "nova.txt")), dodaj(path.join(proj, "opis.md"))]) {
      const { s } = await zazeni("brez", [k]);
      assert.equal(s.faza, "caka-potrditev", k[0]);
      assert.equal(cakaNa(s), k[0]);
    }
    assert.equal(await vsebina(path.join(proj, "opis.md")), "a = 1\n");
  });
});

describe("T-12: popis poti, po katerih orodje modela spremeni obstojeco kodo", () => {
  it("Kernel: zapis in ukazi, ki spremenijo datoteko, vprasajo tudi z nacrtom in Turbom", async () => {
    const a = path.join(proj, "a.ts");
    await writeFile(a, STARA);
    for (const k of [
      ["kernel_zapisi", { pot: a, vsebina: NOVA }],
      ...[["mv", a, `${a}.bak`], ["rm", a], ["sed", "-i", "s/1/2/", a], ["cp", "/etc/hostname", a], ["git", "apply", "x.diff"], ["tee", a], ["python3", "-c", "1"], ["find", proj, "-delete"], ["ln", "-sf", "/etc/hostname", a], ["sh", "-c", "true"]].map((ukaz) => ["kernel_ukaz", { ukaz, mapa: proj }]),
    ] as Klic[]) {
      const { s } = await zazeni("nacrt+turbo", [k]);
      assert.equal(s.faza, "caka-potrditev", JSON.stringify(k));
      assert.equal(await vsebina(a), STARA);
    }
  });
});
