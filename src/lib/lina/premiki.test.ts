/**
 * Premik in preimenovanje vec datotek (premakni_datoteke): ena potrditev za cel seznam, nikoli prepis, trajen dnevnik pred premikom,
 * povrnitev celega sklopa. Skozi pravo zanko, prava orodja in pravo razveljavitev, samo v zacasnih mapah. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { chmod, link, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { dejanjaNaloge, zadnjiZapis } from "./dnevnik-dejanj.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { ovijPodatek, poisciOrodja } from "./orkestrator.ts";
import { jeZankaNalogeVTeku, nastaviTurbo, ustvariOrkestrator, type StanjeNaloge } from "./orkestrator.server.ts";
import { DATOTEKA_PREMIKOV, NAJVEC_PAROV, NAJVEC_PAROV_DNEVNIKA, povrniSklop, premakni, preveriPremike, sklopiNaloge, type OdvPremikov, type Par, type Sklop } from "./premiki.server.ts";
import { simulacijaPlatforme } from "./platforma.server.ts";
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import { razveljaviZadnjiZapis } from "./razveljavi-zapis.server.ts";
import { oblikujPredogledDejanja, ponujaTrajnoDovoljenje } from "./openbot/standing-rules.ts";
import { ustaviVseZNaprave } from "./ustavi-vse.server.ts";
import { stavekDejanja } from "./stavek-dejanja.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";
import { razvrstiDejanje } from "./vprasanja-agentov.ts";

const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000 } as const;
const raba = { vhod: 1, izhod: 1, predpomnjeni: 0 };
type Klic = [ime: string, argumenti: Record<string, unknown>];
let baza = "", root = "", proj = "";
const dodatno: string[] = [];
beforeEach(async () => {
  baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-premiki-")));
  [root, proj] = [path.join(baza, "podatki"), path.join(baza, "projekt")];
  for (const m of [root, path.join(proj, "arhiv")]) await mkdir(m, { recursive: true });
  await dovoliMape([proj]);
});
afterEach(async () => {
  simulacijaPlatforme.platforma = null;
  await rm(baza, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});
after(async () => {
  for (const d of dodatno) await rm(d, { recursive: true, force: true });
});
async function dovoliMape(mape: string[], prepovedane: string[] = []) {
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({
    v: 1, mape, naloge: [], prepovedane, podpisMap: await podpisSeznama(root, "mape", mape), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", prepovedane),
  }));
}
const p = (...x: string[]) => path.join(proj, ...x);
const beri = (f: string) => readFile(f, "utf8");
const pisi = async (ime: string, v = ime) => {
  await writeFile(p(ime), v);
  return p(ime);
};
const cakaj = async (fn: () => Promise<boolean> | boolean) => {
  for (const konec = Date.now() + ROK_CAKANJA_PREIZKUSA_MS; Date.now() < konec; await new Promise((r) => setTimeout(r, 10))) if (await fn()) return;
  throw new Error("pogoj ni izpolnjen");
};
const orodje = () => orodjaLine(root).find((x) => x.definicija.ime === "premakni_datoteke")!;
const zavrnitev = (premiki: unknown, dod: Record<string, unknown> = {}) => orodje().zavrnitevZa!({ premiki, ...dod });
const vprasanje = (id: string) => stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.naloga === id && x.stanje === "caka");

async function zazeni(klici: Klic[], nacin: "turbo" | "enojna" | "nacrt" | "brez" = "brez") {
  await nastaviTurbo(nacin === "turbo", root);
  let i = 0;
  const klicModela = async () => (i < klici.length
    ? { ok: true as const, besedilo: "", klici: [{ id: `k${i}`, ime: klici[i]![0], argumenti: klici[i++]![1] }], usage: raba, razlogKonca: "orodje" as const }
    : { ok: true as const, besedilo: "Končano.", klici: [], usage: raba, razlogKonca: "konec" as const });
  const o = ustvariOrkestrator(root, { ...brez, orodja: orodjaLine(root), klicModela });
  const n = await o.nova({ cilj: "Uredi datoteke v projektu.", ...(nacin === "brez" ? {} : { enojnaPotrditev: true }), ...(nacin === "nacrt" ? { odobrenNacrt: true } : {}) });
  if (nacin === "enojna") await o.odobriNalogo(n.id);
  return { o, id: n.id, s: await o.teci(n.id) };
}
/** Naloga do konca: lastnik potrdi vsako vprasanje. */
async function doKonca(klici: Klic[]) {
  const { o, id } = await zazeni(klici);
  let s: StanjeNaloge = (await o.preberi(id))!;
  await cakaj(async () => {
    const v = vprasanje(id);
    if (v) await odgovoriNaVprasanje(root, v.id, "dovoli", v.zgostitev, "lastnik");
    if (jeZankaNalogeVTeku(id)) return false;
    s = (await o.preberi(id))!;
    return s.faza === "koncano" && !jeZankaNalogeVTeku(id);
  });
  return { o, id, s };
}
const izid = (s: StanjeNaloge, ime = "premakni_datoteke") =>
  s.sporocila.flatMap((x) => (x.vloga === "orodje" && x.ime === ime && !x.odlozeno ? [x.rezultat] : x.vloga === "uporabnik" && x.izid?.ime === ime ? [x.besedilo] : [])).join("\n");

/** Neposreden klic jedra (vbrizgljiv link, prekinitev). */
const odv = (dod: Partial<OdvPremikov> = {}): OdvPremikov => ({ dovoli: async (pot) => ({ pot }), ...dod });
const neposredno = (pari: Par[], dod: Partial<OdvPremikov> = {}, signal?: AbortSignal) => premakni(root, pari, { nalogaId: "o-0000000000000001", klicId: "k1", ustvariMape: true, signal }, odv(dod));
/** Dnevnik premikov (ena datoteka): prvi sklop kot besedilo in zamenjava sklopa (preizkusi sesutja in ponarejanja). */
const dnevnikPot = () => path.join(root, DATOTEKA_PREMIKOV);
const prviSklop = async () => JSON.stringify((JSON.parse(await beri(dnevnikPot())) as { sklopi: unknown[] }).sklopi[0]);
const zapisiSklop = async (d: { id: string } & Record<string, unknown>) => {
  const vse = existsSync(dnevnikPot()) ? (JSON.parse(await beri(dnevnikPot())) as { sklopi: Array<{ id: string }> }).sklopi : [];
  await writeFile(dnevnikPot(), JSON.stringify({ v: 1, sklopi: [...vse.filter((x) => x.id !== d.id), d] }));
};
const napakaFs = (code: string) => async () => Promise.reject(Object.assign(new Error(code), { code }));
/** Poseg v fs vseh modulov (syncBuiltinESMExports, kot v naloga-106-atomski.test.ts) samo med `fn`; izvirnik se vedno povrne. */
const fsPrave = { ...(createRequire(import.meta.url)("node:fs/promises") as typeof import("node:fs/promises")) };
async function zLaznimFs<T>(zamenjave: Partial<typeof fsPrave>, fn: () => Promise<T>): Promise<T> {
  const fsp = createRequire(import.meta.url)("node:fs/promises") as typeof fsPrave;
  const prej = Object.fromEntries(Object.keys(zamenjave).map((k) => [k, fsp[k as keyof typeof fsp]]));
  Object.assign(fsp, zamenjave);
  syncBuiltinESMExports();
  try {
    return await fn();
  } finally {
    Object.assign(fsp, prej);
    syncBuiltinESMExports();
  }
}
const sledi = async () => (await readdir(proj)).filter((x) => x.startsWith(".lina"));
let stSesutij = 0;
/** Sesutje v procesu: svez primerek modula (svoja vrsta) obvisi v kavlju; disk in dnevnik ostaneta tocno taka kot ob sesutju. */
const sesuj = async (delo: (m: typeof import("./premiki.server.ts"), visi: () => Promise<never>) => Promise<unknown>) => {
  const m = (await import(`./premiki.server.ts?sesutje=${++stSesutij}`)) as typeof import("./premiki.server.ts");
  let dosegel = () => {};
  const tu = new Promise<"sesuto">((r) => (dosegel = () => r("sesuto")));
  const visi = () => {
    dosegel();
    return new Promise<never>(() => undefined);
  };
  return Promise.race([tu, delo(m, visi).then(() => "koncano" as const, () => "koncano" as const)]);
};

describe("premakni_datoteke: potrditev", () => {
  for (const nacin of ["turbo", "enojna", "nacrt"] as const) {
    it(`${nacin}: vseeno vprasa za ta klic, lastnik vidi vse pare, nic ni premaknjeno`, async () => {
      const premiki = await Promise.all(Array.from({ length: NAJVEC_PAROV }, async (_, i) => ({ iz: await pisi(`slika ${i}.jpg`), v: p("arhiv", `poletje ${i}.jpg`) })));
      const { id, s } = await zazeni([["premakni_datoteke", { premiki }]], nacin);
      assert.equal(s.faza, "caka-potrditev");
      const v = vprasanje(id)!;
      assert.equal(v.odrezano, false);
      for (const x of premiki) assert.ok(v.predogled.includes(x.iz) && v.predogled.includes(x.v) && existsSync(x.iz), x.iz);
      const o = oblikujPredogledDejanja("premakni_datoteke", v.predogled);
      for (const x of premiki) assert.ok(o.podrobnosti.includes(`${x.iz}\n   → ${x.v}`), "berljiv seznam ima vsak par");
      assert.deepEqual(await readdir(p("arhiv")), []);
    });
  }
  it("prevec parov, nevidni znaki in dolge poti so zavrnjeni brez vprasanja; trajnega dovoljenja ni", async () => {
    const f = await pisi("a.txt");
    const prevec = Array.from({ length: NAJVEC_PAROV + 1 }, (_, i) => ({ iz: p(`${i}`), v: p("arhiv", `${i}`) }));
    assert.match((await zavrnitev(prevec))!, /najvec 100/);
    assert.match((await zavrnitev([{ iz: f, v: p("b\u202etxt.exe") }]))!, /nevidn/);
    assert.match((await zavrnitev([{ iz: f, v: `${p("x")}${"y".repeat(600)}` }]))!, /predolg/);
    assert.equal(ponujaTrajnoDovoljenje({ orodje: "premakni_datoteke" }), false);
    const { id, s } = await zazeni([["premakni_datoteke", { premiki: [{ iz: p("ni.txt"), v: p("b.txt") }] }]], "turbo");
    assert.equal(s.faza, "koncano");
    assert.equal(vprasanje(id), undefined);
  });
  it("model orodji najde po slovenskih in angleskih besedah; stavek za lastnika pove stevilo", () => {
    const vsa = orodjaLine(root).map((x) => x.definicija);
    for (const [q, ime] of [["preimenuj datoteke", "premakni_datoteke"], ["rename files", "premakni_datoteke"], ["premakni slike v mapo", "premakni_datoteke"], ["sestej znesek v tabeli", "izracunaj_tabelo"], ["average in xlsx", "izracunaj_tabelo"]] as const) {
      assert.ok(poisciOrodja(vsa, q).some((x) => x.ime === ime), q);
    }
    const v = JSON.stringify({ premiki: [{ iz: "/a", v: "/b" }] });
    assert.match(stavekDejanja("premakni_datoteke", v, "sl")!, /datoteke: 1\./);
    assert.match(stavekDejanja("premakni_datoteke", v, "en")!, /names: 1\./);
  });
  it("izvedi brez potrditve ne premakne", async () => {
    const f = await pisi("a.txt");
    const r = await orodje().izvedi({ premiki: [{ iz: f, v: p("b.txt") }] }, { nalogaId: "o-0000000000000001", klicId: "k", signal: new AbortController().signal, potrjeno: false } as never) as { ok: boolean };
    assert.equal(r.ok, false);
    assert.ok(existsSync(f));
  });
  it("oznaka v vprasanju: izvrsljiva ali nastavitvena datoteka je oznacena, obicajna ni neznana", () => {
    assert.deepEqual(razvrstiDejanje("premakni_datoteke", { premiki: [{ iz: "/d/a.txt", v: "/d/b.txt" }] }, "").razlogi, []);
    assert.deepEqual(razvrstiDejanje("premakni_datoteke", { premiki: [{ iz: "/d/a.txt", v: "/d/b.txt" }, { iz: "/d/c.txt", v: "/d/zagon.sh" }] }, "").razlogi, ["nastavitve"]);
    assert.deepEqual(razvrstiDejanje("premakni_datoteke", {}, "").razlogi, ["neznano"]);
  });
});

describe("premakni_datoteke: preverba celega seznama pred prvim premikom", () => {
  it("en neveljaven par ustavi vse; razlog imenuje par", async () => {
    const a = await pisi("a.txt");
    const [b, z] = [await pisi("b.txt"), await pisi("zasedeno.txt")];
    await symlink(a, p("povezava.txt"));
    await symlink(p("arhiv"), p("mapa-povezava"));
    await mkdir(p("prepovedana"));
    await mkdir(p(".skrita"));
    await pisi("prepovedana/x.txt");
    await pisi("skrivnost.pem");
    await link(b, p("trda.txt"));
    await dovoliMape([proj], [p("prepovedana")]);
    const ok = { iz: a, v: p("arhiv", "a.txt") };
    assert.equal(await zavrnitev([ok]), null, "kontrola");
    const slabi: Array<[Par, RegExp]> = [
      [{ iz: z, v: a }, /obstaja|veriga/],
      [{ iz: p("ni.txt"), v: p("n.txt") }, /ne obstaja/],
      [{ iz: p("arhiv"), v: p("arhiv2") }, /navadna datoteka/],
      [{ iz: p("povezava.txt"), v: p("n.txt") }, /navadna datoteka/],
      [{ iz: z, v: p("mapa-povezava", "n.txt") }, /povezav/],
      [{ iz: z, v: p(".skrita", "n.txt") }, /[Ss]krit/],
      [{ iz: z, v: p(".n.txt") }, /[Ss]krit/],
      [{ iz: p("prepovedana", "x.txt"), v: p("n.txt") }, /prepovedana/],
      [{ iz: z, v: path.join(baza, "n.txt") }, /dovoljeni/],
      [{ iz: z, v: path.join(root, "n.txt") }, /dovoljeni mapi/],
      [{ iz: p("skrivnost.pem"), v: p("n.txt") }, /skrivnost/],
      [{ iz: z, v: p("n.pem") }, /skrivnost/],
      [{ iz: p("trda.txt"), v: p("n.txt") }, /trd/],
      [{ iz: z, v: p("nova", "n.txt") }, /[Nn]admapa/],
      [{ iz: z, v: `${proj}/arhiv/../n.txt` }, /\.\./],
      [{ iz: z, v: `${proj}//n.txt` }, /natancno/],
      [{ iz: z, v: z }, /enak/],
    ];
    for (const [par, vzorec] of slabi) {
      const r = await zavrnitev([ok, par]);
      assert.ok(r, JSON.stringify(par));
      assert.match(r, vzorec, JSON.stringify(par));
      assert.match(r, /par 2/i);
      assert.deepEqual(ovijPodatek("premakni_datoteke", r).vbrizg, [], r);
    }
    assert.ok(existsSync(a));
    // dnevnik premikov je v mapi podatkov: ta ni dosegljiva niti, ko lastnik dovoli mapo nad njo (taka dovoljena mapa se ne uposteva)
    for (const m of [[proj], [baza]]) {
      await dovoliMape(m);
      assert.match((await zavrnitev([{ iz: z, v: path.join(root, DATOTEKA_PREMIKOV) }], { ustvariMape: true }))!, /dovoljen/);
    }
    await dovoliMape([proj]);
    assert.equal(await zavrnitev([{ iz: z, v: p("nova", "n.txt") }], { ustvariMape: true }), null);
    assert.equal(existsSync(p("nova")), false, "preverba nicesar ne ustvari");
    for (const slabo of [undefined, [], "x", [{ iz: a }], [null]]) assert.ok(await zavrnitev(slabo), JSON.stringify(slabo));
  });
  it("isti cilj, isti izvor, veriga in zamenjava imen so zavrnjeni", async () => {
    const [a, b] = [await pisi("a"), await pisi("b")];
    assert.match((await zavrnitev([{ iz: a, v: p("c") }, { iz: b, v: p("c") }]))!, /isti cilj/i);
    assert.match((await zavrnitev([{ iz: a, v: p("c") }, { iz: a, v: p("d") }]))!, /dvakrat/i);
    assert.match((await zavrnitev([{ iz: a, v: b }, { iz: b, v: a }]))!, /veriga|zamenjava/i);
    assert.match((await zavrnitev([{ iz: b, v: p("c") }, { iz: a, v: b }]))!, /veriga|zamenjava/i);
    assert.match((await zavrnitev([{ iz: a, v: p("n") }, { iz: b, v: p("n", "b") }], { ustvariMape: true }))!, /mapa drugega cilja/i);
  });
  it("Windows (simulirano): cilja, ki se locita samo po velikosti crk, rezervirana imena in koncne pike", async () => {
    const [a, b] = [await pisi("a"), await pisi("b")];
    assert.equal(await zavrnitev([{ iz: a, v: p("C.txt") }, { iz: b, v: p("c.txt") }]), null, "Linux loci velikost crk");
    simulacijaPlatforme.platforma = "win32";
    // jedro neposredno: pravila map so na Linuxu odvisna od pravega diska
    const r = (pari: Par[]) => preveriPremike(root, pari, false, odv().dovoli).then((x) => ("napaka" in x ? x.napaka : null));
    assert.match((await r([{ iz: a, v: p("C.txt") }, { iz: b, v: p("c.txt") }]))!, /isti cilj/i);
    assert.match((await r([{ iz: a, v: p("A") }]))!, /velikosti crk/);
    for (const ime of ["con.txt", "x. ", "x.", "a:b", "nul", "x?"]) assert.match((await r([{ iz: a, v: p(ime) }]))!, /Windows/, ime);
  });
  it("datoteka varoval in repozitorij izven delovne kopije sta zavrnjena", async () => {
    await mkdir(p("lina", "src", "lib", "lina"), { recursive: true });
    const z = p("lina", "src", "lib", "lina", "zaveza.ts");
    await writeFile(z, "x");
    assert.match((await zavrnitev([{ iz: z, v: p("n.ts") }]))!, /zavez|varoval/i);
    assert.deepEqual(ovijPodatek("premakni_datoteke", (await zavrnitev([{ iz: z, v: p("n.ts") }]))!).vbrizg, []);
    assert.match((await zavrnitev([{ iz: await pisi("a.ts"), v: p("lina", "src", "lib", "lina", "vbrizg.ts") }]))!, /zavez|varoval/i);
    await mkdir(p("repo", ".git"), { recursive: true });
    assert.match((await zavrnitev([{ iz: await pisi("b.ts"), v: p("repo", "b.ts") }]))!, /repozitorij/);
    await writeFile(p("repo", "c.ts"), "c");
    assert.match((await zavrnitev([{ iz: p("repo", "c.ts"), v: p("c.ts") }]))!, /repozitorij/);
  });
});

describe("premakni_datoteke: premik", () => {
  it("po enem »da« premakne vse, ustvari samo zahtevane mape, ohrani vsebino, cas in pravice, brez sledi v mapah", async () => {
    const [a, b] = [await pisi("a.txt", "A"), await pisi("b.txt", "B")];
    const cas = new Date("2020-01-02T03:04:05Z");
    await utimes(a, cas, cas);
    const [a2, b2] = [p("novo", "2026", "ime a.txt"), p("arhiv", "b2.txt")];
    const { id, s } = await doKonca([["premakni_datoteke", { premiki: [{ iz: a, v: a2 }, { iz: b, v: b2 }], ustvariMape: true }]]);
    assert.deepEqual([await beri(a2), await beri(b2), existsSync(a), existsSync(b)], ["A", "B", false, false]);
    assert.equal(statSync(a2).mtimeMs, cas.getTime());
    assert.equal((await lstat(a2)).nlink, 1);
    assert.deepEqual((await readdir(proj)).sort(), ["arhiv", "novo"]);
    const r = izid(s);
    assert.match(r, /Premaknjenih datotek: 2/);
    assert.deepEqual(ovijPodatek("premakni_datoteke", r).vbrizg, []);
    const [d] = await sklopiNaloge(root, id);
    assert.deepEqual(d!.pari.map((x) => [x.iz, x.v, x.stanje]), [[a, a2, "premaknjen"], [b, b2, "premaknjen"]]);
  });
  it("dnevnik je na disku PRED premikom (sesutje med premikom pusti dokaz)", async () => {
    const a = await pisi("a");
    let videno: string | null = null;
    await neposredno([{ iz: a, v: p("b") }], {
      link: async (x, y) => {
        videno = await prviSklop();
        await link(x, y);
      },
    });
    assert.ok(videno, "dnevnik obstaja ob premiku");
    const zapis = JSON.parse(videno!) as { pari: Array<Record<string, unknown>> };
    assert.deepEqual([zapis.pari[0]!.iz, zapis.pari[0]!.v, zapis.pari[0]!.stanje], [a, p("b"), "zacet"]);
  });
  for (const koda of ["EXDEV", "EPERM"] as const) {
    it(`${koda}: kopija s preverjeno zgostitvijo, sele nato odstranitev; pravice in cas ostanejo`, async () => {
      const a = await pisi("a", "x".repeat(300_000));
      await utimes(a, 1000, 1000);
      await chmod(a, 0o640);
      const r = await neposredno([{ iz: a, v: p("b") }], { link: napakaFs(koda) });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(await beri(p("b")), "x".repeat(300_000));
      assert.deepEqual([existsSync(a), statSync(p("b")).mtimeMs, statSync(p("b")).mode & 0o777], [false, 1_000_000, 0o640]);
      assert.deepEqual(await sledi(), []);
    });
  }
  it("cilj, ki nastane vmes, ni nikoli prepisan (link, kopija in preimenovanje na istem disku); izvirnik ostane", async () => {
    for (const nacin of ["link", "kopija", "preimenovanje"]) {
      const a = await pisi("a", "moje");
      const v = p(`cilj-${nacin}`);
      const r = await neposredno([{ iz: a, v }], {
        link: async (x, y) => {
          if (!existsSync(v)) await writeFile(v, "tuje");
          return nacin === "link" ? link(x, y) : napakaFs(nacin === "kopija" ? "EXDEV" : "EPERM")();
        },
      });
      assert.equal(r.ok, false);
      assert.deepEqual([await beri(v), await beri(a)], ["tuje", "moje"]);
    }
  });
  it("izvirnik, ki ga lastnik zamenja med premikom, ostane pri njem", async () => {
    const a = await pisi("a", "staro");
    const r = await neposredno([{ iz: a, v: p("b") }], {
      link: async (x, y) => {
        await link(x, y);
        await writeFile(p("tmp"), "novo lastnikovo");
        await rename(p("tmp"), a);
      },
    });
    assert.equal(await beri(a), "novo lastnikovo");
    assert.equal(await beri(p("b")), "staro", "stara vsebina ni izgubljena");
    assert.equal(r.ok, false);
    assert.deepEqual(await sledi(), []);
  });
  it("vir se med kopiranjem spremeni: kopija se zavrze, izvirnik ostane", async () => {
    const a = await pisi("a", "x".repeat(3_000_000));
    const r = await neposredno([{ iz: a, v: p("b") }], { link: napakaFs("EXDEV"), poKopiji: async () => writeFile(a, "spremenjeno") });
    assert.equal(r.ok, false);
    assert.deepEqual([await beri(a), existsSync(p("b"))], ["spremenjeno", false]);
  });
  it("pokvarjena kopija (zgostitev se ne ujema) se zavrze, izvirnik ostane", async () => {
    const a = await pisi("a", "x".repeat(1000));
    const r = await neposredno([{ iz: a, v: p("b") }], { link: napakaFs("EXDEV"), poKopiji: async (cilj) => writeFile(cilj, "y".repeat(1000), { flag: "r+" }) });
    assert.equal(r.ok, false);
    assert.deepEqual([await beri(a), existsSync(p("b"))], ["x".repeat(1000), false]);
  });
  it("prava dva diska", async (t) => {
    if (!existsSync("/dev/shm") || statSync("/dev/shm").dev === statSync(proj).dev) return t.skip("ni drugega diska");
    const drugi = await mkdtemp("/dev/shm/lina-premiki-");
    dodatno.push(drugi);
    const a = await pisi("a", "cez disk");
    const r = await neposredno([{ iz: a, v: path.join(drugi, "a") }]);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual([await beri(path.join(drugi, "a")), existsSync(a)], ["cez disk", false]);
    const u = await povrniSklop(root, (await sklopiNaloge(root, "o-0000000000000001"))[0]!, odv());
    assert.deepEqual([u.vrnjenih, await beri(a), existsSync(path.join(drugi, "a"))], [1, "cez disk", false]);
  });
  it("»Ustavi vse« med sklopom ustavi pred naslednjim premikom; izid pove, kaj je in kaj ni premaknjeno", async () => {
    const [a, b, c] = [await pisi("a"), await pisi("b"), await pisi("c")];
    const r = await neposredno([{ iz: a, v: p("arhiv", "a") }, { iz: b, v: p("arhiv", "b") }, { iz: c, v: p("arhiv", "c") }], {
      link: async (x, y) => {
        await link(x, y);
        await ustaviVseZNaprave(root, "telefon-1");
      },
    });
    assert.equal(r.ok, false);
    const n = (r as { napaka: string }).napaka;
    assert.match(n, /^DELNO PREMAKNJENO: 1 od 3/);
    assert.match(n, /Ustavi vse/);
    assert.deepEqual([existsSync(p("arhiv", "a")), existsSync(b), existsSync(c)], [true, true, true]);
    for (const x of [b, c]) assert.ok(n.includes(x), n);
    assert.deepEqual(ovijPodatek("premakni_datoteke", n).vbrizg, []);
  });
  it("prekinitev naloge ustavi pred naslednjim premikom in med kopiranjem", async () => {
    const [a, b] = [await pisi("a"), await pisi("b", "x".repeat(5_000_000))];
    const ac = new AbortController();
    const r = await neposredno([{ iz: a, v: p("a2") }, { iz: b, v: p("b2") }], { link: async (x, y) => { await link(x, y); ac.abort(); } }, ac.signal);
    assert.match((r as { napaka: string }).napaka, /^DELNO PREMAKNJENO: 1 od 2/);
    const ac2 = new AbortController();
    const r2 = await neposredno([{ iz: b, v: p("b3") }], { link: async () => { ac2.abort(); return napakaFs("EXDEV")(); } }, ac2.signal);
    assert.equal(r2.ok, false);
    assert.deepEqual([existsSync(b), existsSync(p("b2")), existsSync(p("b3"))], [true, false, false]);
  });
});

describe("povrnitev sklopa in »razveljavi zadnje«", () => {
  it("vrne cel sklop; naslednji klik razveljavi zapis pred premikom (R4)", async () => {
    const [a, b] = [await pisi("a.txt", "A"), await pisi("b.txt", "B")];
    const n = p("zapisek.txt");
    const { o, id, s } = await doKonca([
      ["zapisi_datoteko", { pot: n, vsebina: "Linin zapis" }],
      ["premakni_datoteke", { premiki: [{ iz: a, v: p("nova", "a1.txt") }, { iz: b, v: p("nova", "b1.txt") }], ustvariMape: true }],
    ]);
    const dejanja = dejanjaNaloge(s, () => "pisanje", (x) => x);
    assert.deepEqual(dejanja.map((x) => [x.orodje, x.razveljavljivo ?? false]), [["zapisi_datoteko", false], ["premakni_datoteke", true]]);
    assert.match(dejanja[1]!.cilj!, /a\.txt.*a1\.txt.*\+1/);
    const r = await razveljaviZadnjiZapis(root, id, { naloge: o });
    assert.equal(r.ok, true, r.sporocilo);
    assert.match(r.sporocilo, /2/);
    assert.ok(r.sporocilo.includes(p("nova")), "prazna mapa ostane in je imenovana");
    assert.deepEqual([await beri(a), await beri(b), await readdir(p("nova"))], ["A", "B", []]);
    assert.ok((await beri(path.join(root, "revizija.jsonl"))).includes("razveljavitev"));
    // v celoti vrnjen premik ne blokira vec: naslednji klik razveljavi zapis pred njim (R4)
    const smeti = path.join(baza, "smeti");
    await mkdir(smeti);
    const znova = await razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak: (x) => rename(x, path.join(smeti, "n")) });
    assert.equal(znova.ok, true, znova.sporocilo);
    assert.equal(existsSync(n), false, "starejsi zapis je zdaj na vrsti");
    assert.deepEqual([await beri(a), await beri(b)], ["A", "B"], "vrnjen premik se ne ponovi");
  });
  it("zapis PO premiku: razveljavi se zapis, premik ostane", async () => {
    const a = await pisi("a.txt", "A");
    const smeti = path.join(baza, "smeti");
    await mkdir(smeti);
    const { o, id } = await doKonca([["premakni_datoteke", { premiki: [{ iz: a, v: p("a1.txt") }] }], ["zapisi_datoteko", { pot: p("n.txt"), vsebina: "n" }]]);
    const r = await razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak: (x) => rename(x, path.join(smeti, path.basename(x))) });
    assert.equal(r.ok, true, r.sporocilo);
    assert.deepEqual([existsSync(p("n.txt")), existsSync(p("a1.txt")), existsSync(a)], [false, true, false]);
  });
  it("zavrnjen premik ne skrije zapisa pred njim", async () => {
    const f = p("n.txt");
    const smeti = path.join(baza, "smeti");
    await mkdir(smeti);
    const { o, id, s } = await doKonca([["zapisi_datoteko", { pot: f, vsebina: "n" }], ["premakni_datoteke", { premiki: [{ iz: p("ni"), v: p("x") }] }]]);
    assert.equal(dejanjaNaloge(s, () => "pisanje", (x) => x)[0]!.razveljavljivo, true);
    assert.equal((await razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak: (x) => rename(x, path.join(smeti, "n")) })).ok, true);
  });
  it("zadnji zapis: zavrnjen premik ne steje, delen in prekinjen stejeta; dnevnik ima prednost pred besedilom", () => {
    const sporocila = (napaka: string | null) => ["zapisi_datoteko", "premakni_datoteke"].flatMap((ime, i) => [
      { vloga: "asistent" as const, besedilo: "", klici: [{ id: `k${i}`, ime, argumenti: {} }] },
      { vloga: "orodje" as const, id: `k${i}`, ime, rezultat: (i && napaka) || "ok", ...(i && napaka ? { napaka: true as const } : {}) },
    ]);
    const zadnji = (n: string | null, d?: string[]) => zadnjiZapis({ sporocila: sporocila(n) }, d && new Set(d))?.ime;
    assert.equal(zadnji("Lastnik je zavrnil."), "zapisi_datoteko");
    for (const n of [null, "DELNO PREMAKNJENO: 1 od 2.", "Orodje je bilo prekinjeno (izid neznan).", "Orodje ni koncalo v roku."]) assert.equal(zadnji(n), "premakni_datoteke", String(n));
    assert.equal(zadnji("Orodje ni koncalo v roku.", []), "zapisi_datoteko");
    assert.equal(zadnji("Drugacna napaka", ["k1"]), "premakni_datoteke");
  });
  it("ne povozi poznejsih sprememb lastnika: spremenjena, zasedena in odstranjena se preskocijo po parih, ostalo se vrne", async () => {
    const imena = ["a", "b", "c", "d"];
    for (const x of imena) await pisi(x);
    const { o, id } = await doKonca([["premakni_datoteke", { premiki: imena.map((x) => ({ iz: p(x), v: p("arhiv", x) })) }]]);
    await writeFile(p("arhiv", "a"), "lastnik je dopisal");
    await writeFile(p("b"), "nova lastnikova b");
    await unlink(p("arhiv", "c"));
    const r = await razveljaviZadnjiZapis(root, id, { naloge: o });
    assert.equal(r.ok, false);
    assert.match(r.sporocilo, /1 od 4/);
    for (const x of ["a", "b", "c"]) assert.ok(r.sporocilo.includes(p("arhiv", x)), r.sporocilo);
    assert.deepEqual([await beri(p("arhiv", "a")), await beri(p("b")), await beri(p("arhiv", "b")), await beri(p("d"))], ["lastnik je dopisal", "nova lastnikova b", "b", "d"]);
    // ko je mesto prosto, ponovitev vrne se ostanek
    await unlink(p("b"));
    await razveljaviZadnjiZapis(root, id, { naloge: o });
    assert.equal(await beri(p("b")), "b");
  });
  it("delni sklop z napako je zadnji zapis naloge in se vrne", async () => {
    const [a, b] = [await pisi("a"), await pisi("b")];
    const { o, id, s } = await doKonca([["premakni_datoteke", { premiki: [{ iz: a, v: p("x", "a") }, { iz: b, v: `${p("y")}/${"ž".repeat(120)}` }], ustvariMape: true }]]);
    assert.match(izid(s), /Premaknjenih datotek: 2/);
    const [d] = await sklopiNaloge(root, id);
    // sesutje po prvem premiku: drugi par se ni zacel
    d!.pari[1]!.stanje = "caka";
    await rename(d!.pari[1]!.v, b);
    await zapisiSklop(d!);
    const st = (await o.preberi(id))!;
    for (const x of st.sporocila) {
      if (x.vloga === "orodje" && !x.odlozeno && x.ime === "premakni_datoteke") Object.assign(x, { napaka: true, rezultat: "Orodje je bilo prekinjeno (izid neznan)."});
      if (x.vloga === "uporabnik" && x.izid?.ime === "premakni_datoteke") Object.assign(x, { izid: { ...x.izid, napaka: true }, besedilo: "Orodje je bilo prekinjeno (izid neznan)." });
    }
    const r = await razveljaviZadnjiZapis(root, id, { naloge: { preberi: async () => st, seznam: async () => [st] } });
    assert.equal(r.ok, true, r.sporocilo);
    assert.deepEqual([existsSync(a), existsSync(b)], [true, true]);
  });
  it("sesutje brez izida klica: premik je zadnje dejanje, starejsega zapisa ne razveljavi; poznejsi zapis ima prednost", async () => {
    const [a, n] = [await pisi("a"), p("n.txt")];
    const { o, id } = await doKonca([["premakni_datoteke", { premiki: [{ iz: a, v: p("b") }] }], ["zapisi_datoteko", { pot: n, vsebina: "Linin zapis" }]]);
    const st = structuredClone((await o.preberi(id))!);
    st.sporocila = st.sporocila.filter((x) => !(x.vloga === "uporabnik" && x.izid?.ime === "premakni_datoteke") && !(x.vloga === "orodje" && x.ime === "premakni_datoteke" && !x.odlozeno));
    const naloge = { preberi: async () => st, seznam: async () => [st] };
    const [d] = await sklopiNaloge(root, id);
    const cas = (t: string) => zapisiSklop({ ...d!, cas: t });
    await cas("2099-01-01T00:00:00.000Z"); // premik po zapisu
    const r = await razveljaviZadnjiZapis(root, id, { naloge });
    assert.deepEqual([r.ok, existsSync(a), await beri(n)], [true, true, "Linin zapis"], r.sporocilo);
    const smeti = path.join(baza, "smeti");
    await mkdir(smeti);
    await cas("2000-01-01T00:00:00.000Z"); // premik pred zapisom
    const r2 = await razveljaviZadnjiZapis(root, id, { naloge, vSmetnjak: (x) => rename(x, path.join(smeti, "n")) });
    assert.deepEqual([r2.ok, existsSync(n)], [true, false], r2.sporocilo);
  });
  it("sesutje sredi premika: vmesna stanja na disku se vrnejo brez izgube", async () => {
    const sesut = async (priprava: (umik: string) => Promise<void>, linkNapaka = false) => {
      const a = await pisi("a", "vsebina");
      await neposredno([{ iz: a, v: p("b") }], linkNapaka ? { link: napakaFs("EXDEV") } : {});
      const d = (await sklopiNaloge(root, "o-0000000000000001")).at(-1)!;
      d.pari[0]!.stanje = "zacet";
      await priprava(path.join(proj, d.pari[0]!.umik!));
      const r = await povrniSklop(root, d, odv());
      return { r, a };
    };
    // 1. link je uspel, izvirnik se ni umaknjen (dve imeni iste datoteke)
    let x = await sesut(async () => link(p("b"), p("a")));
    assert.deepEqual([x.r.ostanek.length, await beri(x.a), existsSync(p("b")), (await lstat(x.a)).nlink], [0, "vsebina", false, 1]);
    await rm(x.a);
    // 2. izvirnik je pod umaknjenim imenom, cilj obstaja
    x = await sesut(async (umik) => link(p("b"), umik));
    assert.deepEqual([x.r.ostanek.length, await beri(x.a), existsSync(p("b")), await sledi()], [0, "vsebina", false, []]);
    await rm(x.a);
    // 3. nedokoncana kopija: izvirnik ostane, kopija se imenuje in ne izbrise
    x = await sesut(async () => { await rename(p("b"), p("a")); await writeFile(p("b"), "vse"); }, true);
    assert.deepEqual([await beri(x.a), await beri(p("b")), x.r.ostanek.length], ["vsebina", "vse", 1]);
  });
  it("»Ustavi vse« zavrne povrnitev; tuja pot v dnevniku ni uporabljena", async () => {
    const a = await pisi("a");
    const { o, id } = await doKonca([["premakni_datoteke", { premiki: [{ iz: a, v: p("b") }] }]]);
    const [d] = await sklopiNaloge(root, id);
    const pot = dnevnikPot();
    const prej = await beri(pot);
    // ista velikost in cas: ustavi ga samo primerjava s podpisanim stanjem naloge
    await writeFile(p("tuje"), "t");
    await utimes(p("tuje"), statSync(p("b")).atime, statSync(p("b")).mtime);
    await writeFile(pot, prej.replaceAll(JSON.stringify(p("b")), JSON.stringify(p("tuje"))));
    assert.equal((await razveljaviZadnjiZapis(root, id, { naloge: o })).ok, false);
    assert.equal(await beri(p("tuje")), "t");
    assert.equal(existsSync(a), false);
    await writeFile(pot, prej);
    await ustaviVseZNaprave(root, "telefon-1");
    assert.equal((await razveljaviZadnjiZapis(root, id, { naloge: o })).ok, false);
    assert.ok(existsSync(p("b")) && !existsSync(a));
  });
});

describe("pregled 2 (drugi krog): premik", () => {
  const smetnjak = async () => {
    const smeti = path.join(baza, `smeti-${Math.random().toString(16).slice(2)}`);
    await mkdir(smeti);
    return (x: string) => rename(x, path.join(smeti, path.basename(x)));
  };
  it("[0] gumb poslje id dejanja: drugi klik na isti napis po vrnjenem premiku ne razveljavi starejsega zapisa", async () => {
    const [a, n] = [await pisi("a"), p("n.txt")];
    const { o, id, s } = await doKonca([["zapisi_datoteko", { pot: n, vsebina: "Linin zapis" }], ["premakni_datoteke", { premiki: [{ iz: a, v: p("b") }] }]]);
    const klic = dejanjaNaloge(s, () => "pisanje", (x) => x).find((d) => d.razveljavljivo)!.klic!;
    const vSmetnjak = await smetnjak();
    const prvi = await razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak }, klic);
    assert.equal(prvi.ok, true, prvi.sporocilo);
    const drugi = await razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak }, klic);
    assert.equal(drugi.ok, false);
    assert.match(drugi.sporocilo, /že vrnjen/);
    assert.equal(await beri(n), "Linin zapis", "starejsi zapis ostane");
    assert.match((await razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak }, "k-tuj")).sporocilo, /ni več zadnje/);
  });
  it("[0] premik brez zapisa v dnevniku (obrezan) ne odpre razveljavitve zapisa pred njim", async () => {
    const [a, n] = [await pisi("a"), p("n.txt")];
    const { o, id } = await doKonca([["zapisi_datoteko", { pot: n, vsebina: "Linin zapis" }], ["premakni_datoteke", { premiki: [{ iz: a, v: p("b") }] }]]);
    await writeFile(dnevnikPot(), JSON.stringify({ v: 1, sklopi: [] }));
    const r = await razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak: await smetnjak() });
    assert.equal(r.ok, false);
    assert.match(r.sporocilo, /dnevnik(?:a|u) premikov/i);
    assert.deepEqual([await beri(n), existsSync(p("b"))], ["Linin zapis", true]);
  });
  it("[0] stisnjen izid delnega premika: gumb ostane (odloci dnevnik)", () => {
    const sporocila = [
      { vloga: "asistent" as const, besedilo: "", klici: [{ id: "k0", ime: "zapisi_datoteko", argumenti: {} }, { id: "k1", ime: "premakni_datoteke", argumenti: {} }] },
      { vloga: "orodje" as const, id: "k0", ime: "zapisi_datoteko", rezultat: "ok" },
      { vloga: "orodje" as const, id: "k1", ime: "premakni_datoteke", rezultat: "[star izid izpuscen zaradi dolzine]", napaka: true as const },
    ];
    assert.equal(zadnjiZapis({ sporocila })?.id, "k1");
  });
  it("[1] a -> b (povezava), b -> c (kopija): po povrnitvi drugega se vrne tudi prvi", async () => {
    const a = await pisi("a", "vsebina");
    assert.equal((await neposredno([{ iz: a, v: p("b") }])).ok, true);
    const drugi = (pari: Par[], dod: Partial<OdvPremikov>) => premakni(root, pari, { nalogaId: "o-0000000000000001", klicId: "k2", ustvariMape: true }, odv(dod));
    assert.equal((await drugi([{ iz: p("b"), v: p("c") }], { link: napakaFs("EXDEV") })).ok, true);
    const [s1, s2] = await sklopiNaloge(root, "o-0000000000000001");
    assert.equal((await povrniSklop(root, s2!, odv())).vrnjenih, 1);
    const r = await povrniSklop(root, s1!, odv());
    assert.deepEqual([r.vrnjenih, r.ostanek, await beri(a)], [1, [], "vsebina"]);
  });
  it("[1] kopija s sha se vrne tudi, ce se je dev diska spremenil", async () => {
    const a = await pisi("a", "x".repeat(100));
    assert.equal((await neposredno([{ iz: a, v: p("b") }], { link: napakaFs("EXDEV") })).ok, true);
    const [d] = await sklopiNaloge(root, "o-0000000000000001");
    d!.pari[0]!.dev = "12345";
    await zapisiSklop(d!);
    assert.equal((await povrniSklop(root, d!, odv())).vrnjenih, 1);
    assert.equal(await beri(a), "x".repeat(100));
  });
  it("[2] mapa cilja brez sinhronizacije (EACCES) ne podre premika; prava napaka pospravi naso kopijo", async () => {
    const a = await pisi("a", "abc");
    const r = await neposredno([{ iz: a, v: p("b") }], { link: napakaFs("EXDEV"), syncMapo: napakaFs("EACCES") });
    assert.equal(r.ok, true, r.ok ? "" : r.napaka);
    assert.deepEqual([existsSync(a), await beri(p("b"))], [false, "abc"]);
    const c = await pisi("c", "def");
    const r2 = await neposredno([{ iz: c, v: p("d") }], { link: napakaFs("EXDEV"), syncMapo: napakaFs("EIO") });
    assert.equal(r2.ok, false);
    assert.deepEqual([await beri(c), existsSync(p("d"))], ["def", false]);
  });
  it("P4: mapa cilja je sinhronizirana, preden izvirnik izgine", async () => {
    const a = await pisi("a", "abc");
    let ob: [string, boolean] | null = null;
    const r = await neposredno([{ iz: a, v: p("arhiv", "b") }], { link: napakaFs("EXDEV"), syncMapo: async (m) => void (ob = [m, existsSync(a)]) });
    assert.equal(r.ok, true);
    assert.deepEqual(ob, [p("arhiv"), true]);
  });
  it("P5: brez trdih povezav se izvor, spremenjen med premikom, ne preimenuje nazaj; pot pod umaknjenim imenom je povedana", async () => {
    const a = await pisi("a", "abc");
    const r = await neposredno([{ iz: a, v: p("b") }], {
      link: async (x, y) => { await link(x, y); await writeFile(x, "XYZ", { flag: "a" }); },
      linkNazaj: napakaFs("EPERM"),
    });
    assert.equal(r.ok, false);
    const [umik] = await sledi();
    assert.match(umik ?? "", /^\.lina-premik-/);
    assert.ok((r.ok ? "" : r.napaka).includes(p(umik!)), "pot umaknjene datoteke je povedana");
    assert.equal(await beri(p(umik!)), "abcXYZ");
  });
  it("[3] povrnitev, ki je ni bilo mogoce zapisati v dnevnik: naslednji klik pove »ze vrnjen«, ne »se ni izvedel«", async () => {
    const a = await pisi("a");
    const { o, id } = await doKonca([["premakni_datoteke", { premiki: [{ iz: a, v: p("b") }] }]]);
    const [d] = await sklopiNaloge(root, id);
    assert.equal((await razveljaviZadnjiZapis(root, id, { naloge: o })).ok, true);
    await zapisiSklop(d!); // dnevnik po povrnitvi ni shranjen: par je v njem se »premaknjen«
    const r = await razveljaviZadnjiZapis(root, id, { naloge: o });
    assert.equal(r.ok, false);
    assert.match(r.sporocilo, /že vrnjen/);
  });
  it("[4] cilj z znaki brez sirine ali praznimi znaki gre v zavrnitev", async () => {
    const z = await pisi("z");
    for (const c of ["\u3164", "\u115f", "\u2800", "\u034f", "\ufe0f", "\u00a0"]) {
      assert.match((await zavrnitev([{ iz: z, v: p(`racun${c}.txt`) }]))!, /nevidne/, c.codePointAt(0)!.toString(16));
    }
  });
  it("dnevnik se obreze: stari zakljuceni in stari sklopi drugih nalog gredo, nedokoncani in vrnljivi zadnjih nalog ostanejo", async () => {
    const par = (stanje: string) => ({ iz: "/x/a", v: "/x/b", stanje, umik: ".lina-premik-ab-0", velikost: "1", mtimeNs: "1" });
    const sklop = (i: number, naloga: string, stanje: string, n = 100) => ({ v: 1, id: `${naloga}_${String(i).padStart(4, "0")}`, naloga, klic: `k${i}`, cas: new Date(i * 1000).toISOString(), mape: [], pari: Array.from({ length: n }, () => par(stanje)) });
    const stari = Array.from({ length: 20 }, (_, i) => sklop(i, `stara${i}`, i % 2 ? "vrnjen" : "premaknjen"));
    await writeFile(dnevnikPot(), JSON.stringify({ v: 1, sklopi: [sklop(100, "sesuta", "zacet"), ...stari] }));
    assert.equal((await neposredno([{ iz: await pisi("a"), v: p("b") }])).ok, true);
    const ostali = (JSON.parse(await beri(dnevnikPot())) as { sklopi: Array<{ naloga: string; pari: unknown[] }> }).sklopi;
    const parov = ostali.reduce((a, x) => a + x.pari.length, 0);
    assert.ok(parov <= NAJVEC_PAROV_DNEVNIKA + 100, String(parov));
    assert.ok(ostali.some((x) => x.naloga === "sesuta"), "nedokoncan sklop ostane");
    assert.ok(ostali.some((x) => x.naloga === "o-0000000000000001"), "pravkar zapisan ostane");
    assert.ok(!ostali.some((x) => x.naloga === "stara1"), "najstarejsi zakljuceni gre prvi");
  });
});

describe("lastnikov da 21. 12.: zapisi premikov pod zaklepom, orodji v jedru", () => {
  it("zapis ali brisanje dnevnika premikov skozi vrata je zavrnjeno (shramba varoval)", async () => {
    const { presodiSPotmi } = await import("./vrata-dejanj.server.ts");
    assert.equal((await neposredno([{ iz: await pisi("a"), v: p("b") }])).ok, true);
    const dnevnik = path.join(root, DATOTEKA_PREMIKOV);
    assert.ok(existsSync(dnevnik), "dnevnik je ena datoteka v korenu podatkov");
    for (const pot of [dnevnik, path.join(root, ".", DATOTEKA_PREMIKOV)]) {
      const r = await presodiSPotmi(root, "zapisi_datoteko", "", { pisePoti: [pot] });
      assert.equal(r.odlocitev, "zavrni", pot);
    }
  });
  it("pokvarjen zapis druge naloge ne ustavi premika in povrnitve te naloge", async () => {
    await zapisiSklop({ id: "tuja_1", naloga: "tuja", pokvarjen: true });
    const a = await pisi("a");
    assert.equal((await neposredno([{ iz: a, v: p("b") }])).ok, true);
    const [d] = await sklopiNaloge(root, "o-0000000000000001");
    assert.equal((await povrniSklop(root, d!, odv())).vrnjenih, 1);
    assert.equal(existsSync(a), true);
    await assert.rejects(sklopiNaloge(root, "tuja"), /pokvarjen/);
  });
  it("brisanje dnevnika z ukazom, ki ga pise, je zavrnjeno", async () => {
    const { vrataDejanja } = await import("./vrata-dejanj.server.ts");
    const dnevnik = path.join(root, DATOTEKA_PREMIKOV);
    const brisi = await vrataDejanja(root, "orkestrator", `kernel_ukaz rm ${dnevnik}`, "", { pisePoti: [dnevnik] });
    assert.equal(brisi.odlocitev, "zavrni");
  });
  it("ime dnevnika samo v besedilu ukaza vprasa kot kopije-prepisov.json (lastnikov da 21. 12., zaveza.ts:47)", async () => {
    const { presodiSPotmi } = await import("./vrata-dejanj.server.ts");
    for (const ime of ["kopije-prepisov.json", DATOTEKA_PREMIKOV]) {
      const r = await presodiSPotmi(root, `python3 -c "open('${path.join(root, ime)}','w')"`);
      assert.equal(r.odlocitev, "vprasaj", ime);
    }
  });
  it("izracunaj_tabelo in premakni_datoteke sta v jedru vitkih orodij", async () => {
    const { JEDRO_ORODIJ } = await import("./orkestrator.ts");
    assert.ok(JEDRO_ORODIJ.includes("izracunaj_tabelo") && JEDRO_ORODIJ.includes("premakni_datoteke"));
  });
});

describe("pregled 2: premik in povrnitev", () => {
  const dnevnik = async () => (await sklopiNaloge(root, "o-0000000000000001")).at(-1)!;
  it("P1: ko pade vsak par, dnevnik na disku ne ostane »zacet«; povrnitev ne javi uspeha", async () => {
    const a = await pisi("a", "abc");
    const r = await neposredno([{ iz: a, v: p("b") }], { link: napakaFs("EIO") });
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.napaka, /^Nic ni premaknjeno/);
    assert.deepEqual((await dnevnik()).pari.map((x) => x.stanje), ["caka"]);
    const u = await povrniSklop(root, await dnevnik(), odv());
    assert.deepEqual([u.vseh, u.vrnjenih, await beri(a)], [0, 0, "abc"]);
  });
  it("P1: sesutje po zapisu »zacet« brez premika: razveljavitev ne trdi »Razveljavljeno« in ne blokira starejsega zapisa", async () => {
    const [a, n] = [await pisi("a"), p("n.txt")];
    const { o, id } = await doKonca([["zapisi_datoteko", { pot: n, vsebina: "Linin zapis" }], ["premakni_datoteke", { premiki: [{ iz: a, v: p("b") }] }]]);
    const [d] = await sklopiNaloge(root, id);
    await rename(p("b"), a);
    d!.pari[0]!.stanje = "zacet";
    await zapisiSklop(d!);
    const r = await razveljaviZadnjiZapis(root, id, { naloge: o });
    assert.equal(r.ok, false, r.sporocilo);
    assert.match(r.sporocilo, /se ni izvedel/);
    assert.deepEqual([existsSync(a), await beri(n)], [true, "Linin zapis"]);
    const smeti = path.join(baza, "smeti");
    await mkdir(smeti);
    assert.equal((await razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak: (x) => rename(x, path.join(smeti, "n")) })).ok, true);
    assert.equal(existsSync(n), false);
  });
  it("P2: izvor, spremenjen na mestu med povezavo in odstranitvijo, ostane; nase drugo ime se odstrani", async () => {
    const a = await pisi("a", "abc");
    const r = await neposredno([{ iz: a, v: p("b") }], { link: async (x, y) => { await link(x, y); await writeFile(x, "XYZ", { flag: "a" }); } });
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.napaka, /Nic ni premaknjeno[^\n]*spremenila; ostane na izvirnem mestu/);
    assert.deepEqual([await beri(a), existsSync(p("b")), (await lstat(a)).nlink, await sledi()], ["abcXYZ", false, 1, []]);
  });
  it("P3: kopija med diski nastaja pod zacasnim imenom v mapi cilja; po sesutju jo povrnitev pobrise", async () => {
    const a = await pisi("a", "x".repeat(5000));
    let zacasna = "";
    let zapis = "";
    const r = await neposredno([{ iz: a, v: p("arhiv", "b") }], {
      link: napakaFs("EXDEV"),
      poKopiji: async (c) => {
        zacasna = c;
        assert.equal(existsSync(p("arhiv", "b")), false, "koncno ime se ne obstaja");
        zapis = await prviSklop();
        throw new Error("sesutje");
      },
    });
    assert.equal(r.ok, false);
    assert.equal(path.dirname(zacasna), p("arhiv"));
    assert.match(path.basename(zacasna), /^\.lina-premik-[0-9a-f]+-0\.tmp$/);
    assert.equal(existsSync(zacasna), false, "zacasna kopija je pospravljena");
    // stanje po pravem sesutju: dnevnik »zacet«, okrnjena kopija pod zacasnim imenom
    const d = JSON.parse(zapis) as Awaited<ReturnType<typeof dnevnik>>;
    await zapisiSklop(d);
    await writeFile(zacasna, "xxx");
    const u = await povrniSklop(root, d, odv());
    assert.deepEqual([u.ostanek, u.vrnjenih, u.zeNaMestu, existsSync(zacasna), await beri(a)], [[], 0, 1, false, "x".repeat(5000)]);
    assert.deepEqual((await readdir(p("arhiv"))), []);
  });
  it("P6: povrnitev ne vrne druge datoteke z isto velikostjo in casom (inode) ali spremenjene kopije (zgostitev)", async () => {
    for (const nacin of ["link", "kopija"]) {
      const a = await pisi("a", "vsebina");
      const r = await neposredno([{ iz: a, v: p("b") }], nacin === "kopija" ? { link: napakaFs("EXDEV") } : {});
      assert.equal(r.ok, true, JSON.stringify(r));
      const { mtime, atime } = statSync(p("b"));
      if (nacin === "link") {
        await writeFile(p("tmp"), "VSEBINA");
        await rename(p("tmp"), p("b"));
      } else await writeFile(p("b"), "VSEBINA", { flag: "r+" });
      await utimes(p("b"), atime, mtime);
      const u = await povrniSklop(root, await dnevnik(), odv());
      assert.deepEqual([u.vrnjenih, u.ostanek.map((x) => x.razlog), existsSync(a), await beri(p("b"))], [0, ["spremenjen"], false, "VSEBINA"], nacin);
      await rm(p("b"));
    }
  });
  it("P7: sled urejanja samo za par, ki se res zacne premikati", async () => {
    const zaceti: string[] = [];
    const zacni = async (x: Par) => void zaceti.push(x.iz);
    const [a, b] = [await pisi("a"), await pisi("b")];
    await writeFile(p("zaseden"), "z");
    assert.equal((await neposredno([{ iz: a, v: p("a1") }, { iz: b, v: p("zaseden") }], { zacni })).ok, false);
    assert.deepEqual(zaceti, []);
    assert.equal((await neposredno([{ iz: a, v: p("a1") }, { iz: b, v: p("b1") }], { zacni, link: async (x, y) => (x === b ? napakaFs("EIO")() : link(x, y)) })).ok, false);
    assert.deepEqual(zaceti, [a, b]);
  });
  it("R1: podrobnost ostanka je samo pot ali koda (nikoli slovenski stavek v angleskem sporocilu)", async () => {
    const a = await pisi("a", "abc");
    assert.equal((await neposredno([{ iz: a, v: p("b") }])).ok, true);
    const u = await povrniSklop(root, await dnevnik(), odv({ link: async (x, y) => { await link(x, y); await writeFile(x, "!", { flag: "a" }); } }));
    assert.deepEqual(u.ostanek.map((x) => x.razlog), ["spremenjen"]);
    for (const x of u.ostanek) assert.ok(!x.podrobno || path.isAbsolute(x.podrobno) || /^[A-Z]+$/.test(x.podrobno), x.podrobno);
    assert.deepEqual([await beri(p("b")), existsSync(a)], ["abc!", false]);
  });
  it("R2: dva hkratna klika: samo prvi javi »Razveljavljeno«", async () => {
    const a = await pisi("a");
    const { o, id } = await doKonca([["premakni_datoteke", { premiki: [{ iz: a, v: p("b") }] }]]);
    const r = await Promise.all([razveljaviZadnjiZapis(root, id, { naloge: o }), razveljaviZadnjiZapis(root, id, { naloge: o })]);
    // vrstni red ni dolocen (kateri klik prvi pride v kriticni odsek); dolocen je samo en uspeh
    assert.deepEqual(r.map((x) => x.ok).sort(), [false, true], JSON.stringify(r));
    assert.match(r.find((x) => !x.ok)!.sporocilo, /že vrnjen/);
    assert.equal(existsSync(a), true);
  });
  it("R3: poznejsi zapis brez casa v dogodkih: premik brez izida ga ne preglasi", async () => {
    const [a, n] = [await pisi("a"), p("n.txt")];
    const { o, id } = await doKonca([["premakni_datoteke", { premiki: [{ iz: a, v: p("b") }] }], ["zapisi_datoteko", { pot: n, vsebina: "Linin zapis" }]]);
    const st = structuredClone((await o.preberi(id))!);
    st.sporocila = st.sporocila.filter((x) => !(x.vloga === "uporabnik" && x.izid?.ime === "premakni_datoteke") && !(x.vloga === "orodje" && x.ime === "premakni_datoteke" && !x.odlozeno));
    const zapis = zadnjiZapis(st)!;
    st.dogodki = st.dogodki.filter((x) => x.klicId !== zapis.id);
    const r = await razveljaviZadnjiZapis(root, id, { naloge: { preberi: async () => st, seznam: async () => [st] } });
    assert.equal(r.ok, false, r.sporocilo);
    assert.deepEqual([existsSync(a), existsSync(p("b")), await beri(n)], [false, true, "Linin zapis"]);
  });
  it("R1: anglesko sporocilo delne povrnitve nima slovenskih podrobnosti", async () => {
    await writeFile(path.join(root, "jezik-vmesnika.json"), JSON.stringify({ izbira: "en" }));
    const a = await pisi("a");
    const { o, id } = await doKonca([["premakni_datoteke", { premiki: [{ iz: a, v: p("b") }] }]]);
    await writeFile(a, "novo");
    const r = await razveljaviZadnjiZapis(root, id, { naloge: o });
    assert.equal(r.ok, false);
    assert.match(r.sporocilo, /^I moved back 0 of 1 files/);
    assert.doesNotMatch(r.sporocilo, /[čšž]|datoteka|spremenil|mestu/i);
  });
});


describe("pregled 3 (tretji krog): istost datoteke, nikoli samo velikost in cas", () => {
  const [N1, N2] = ["o-0000000000000001", "o-0000000000000002"];
  const premik = (naloga: string, iz: string, v: string, dod: Partial<OdvPremikov> = {}) => premakni(root, [{ iz, v }], { nalogaId: naloga, klicId: `k-${path.basename(v)}`, ustvariMape: false }, odv(dod));
  const sklopi = (naloga: string) => sklopiNaloge(root, naloga);
  const kopija = { link: napakaFs("EXDEV") };
  // lastnikov popravek, ki ga inode, velikost in cas ne pokazejo (ista dolzina, cas v celih sekundah tocno povrnjen): pokaze ga samo zgostitev
  const tihPopravek = async (f: string) => {
    await writeFile(f, "ORIGINAL", { flag: "r+" });
    await utimes(f, 1e9, 1e9);
  };
  const par = (stanje: string) => ({ iz: "/x/a", v: "/x/b", stanje, umik: ".lina-premik-ab-0", velikost: "1", mtimeNs: "1" });
  const sklop = (naloga: string, k: number, stanje: string, n: number) => ({ v: 1, id: `${naloga}_${String(k).padStart(4, "0")}`, naloga, klic: `k${k}`, cas: new Date(k * 1000).toISOString(), mape: [], pari: Array.from({ length: n }, () => par(stanje)) });
  it("[0] med diskoma: kopije, ki jo je lastnik po objavi spremenil, umik ob napaki ne izbrise; sporocilo jo imenuje", async () => {
    for (const kako of ["EACCES", "EIO"]) {
      const mapa = p(`izvor-${kako}`);
      await mkdir(mapa);
      const [a, b] = [path.join(mapa, "a"), p(`b-${kako}`)];
      await writeFile(a, "original");
      await utimes(a, 1e9, 1e9);
      // EACCES: mapa izvora samo za branje, umik izvirnika pade; EIO: prava napaka pri sinhronizaciji mape cilja
      if (kako === "EACCES") await chmod(mapa, 0o500);
      try {
        const r = await neposredno([{ iz: a, v: b }], {
          ...kopija,
          syncMapo: async () => {
            if (kako === "EACCES") return writeFile(b, " + lastnikov popravek", { flag: "a" });
            await tihPopravek(b);
            throw Object.assign(new Error("EIO"), { code: "EIO" });
          },
        });
        assert.equal(r.ok, false, kako);
        assert.deepEqual([await beri(a), existsSync(b) && (await beri(b))], ["original", kako === "EIO" ? "ORIGINAL" : "original + lastnikov popravek"], kako);
        assert.ok(!r.ok && r.napaka.includes(b), r.ok ? kako : r.napaka);
      } finally {
        await chmod(mapa, 0o700);
      }
    }
  });
  it("[0] povrnitev med diskoma: kopije nazaj, ki jo je lastnik spremenil, umik ob napaki ne izbrise; ostanek jo imenuje", async () => {
    const a = await pisi("a", "original");
    await utimes(a, 1e9, 1e9);
    assert.equal((await neposredno([{ iz: a, v: p("arhiv", "b") }])).ok, true);
    await chmod(p("arhiv"), 0o500);
    try {
      const u = await povrniSklop(root, (await sklopi(N1))[0]!, odv({ ...kopija, syncMapo: async () => tihPopravek(a) }));
      assert.deepEqual([existsSync(a) && (await beri(a)), await beri(p("arhiv", "b")), u.vrnjenih], ["ORIGINAL", "original", 0]);
      assert.deepEqual(u.ostanek.map((x) => x.podrobno), [a]);
    } finally {
      await chmod(p("arhiv"), 0o700);
    }
  });
  it("[1] druga naloga premakne b s kopijo: po njeni povrnitvi se vrne tudi premik prve naloge, ne »spremenila«", async () => {
    const a = await pisi("a", "vsebina");
    assert.equal((await premik(N1, a, p("b"))).ok, true);
    assert.equal((await premik(N2, p("b"), p("c"), kopija)).ok, true);
    assert.equal((await povrniSklop(root, (await sklopi(N2))[0]!, odv())).vrnjenih, 1);
    const r = await povrniSklop(root, (await sklopi(N1))[0]!, odv());
    assert.deepEqual([r.vrnjenih, r.ostanek, await beri(a)], [1, [], "vsebina"]);
  });
  it("[1] druga naloga premakne b s kopijo in z novim premikom nazaj: po povrnitvi obeh se vrne tudi prvi premik", async () => {
    const a = await pisi("a", "vsebina");
    assert.equal((await premik(N1, a, p("b"))).ok, true);
    assert.equal((await premik(N2, p("b"), p("c"), kopija)).ok, true);
    assert.equal((await premik(N2, p("c"), p("b"), kopija)).ok, true);
    for (const s of (await sklopi(N2)).reverse()) assert.equal((await povrniSklop(root, s, odv(kopija))).vrnjenih, 1);
    const r = await povrniSklop(root, (await sklopi(N1))[0]!, odv());
    assert.deepEqual([r.vrnjenih, r.ostanek, await beri(a)], [1, [], "vsebina"]);
  });
  it("[1] povrnitev, sesuta po umiku imena: naslednji klik pove »ze vrnjen«, starejsi premik iste datoteke se vrne", async () => {
    const a = await pisi("a", "vsebina");
    assert.equal((await premik(N1, a, p("b"))).ok, true);
    assert.equal((await premik(N1, p("b"), p("c"), kopija)).ok, true);
    const [s1, s2] = await sklopi(N1);
    const prej = await beri(dnevnikPot());
    // povrnitev drugega s kopijo nazaj (nov inode), nato stanje kot po sesutju tik po umiku imena c: dnevnik tega se ne ve
    assert.equal((await povrniSklop(root, s2!, odv(kopija))).vrnjenih, 1);
    await writeFile(p(s2!.pari[0]!.umik), "vsebina");
    await writeFile(dnevnikPot(), prej);
    const r2 = await povrniSklop(root, s2!, odv());
    assert.deepEqual([r2.zeVrnjenih, r2.ostanek, await sledi()], [1, [], []]);
    const r1 = await povrniSklop(root, s1!, odv());
    assert.deepEqual([r1.vrnjenih, r1.ostanek, await beri(a)], [1, [], "vsebina"]);
  });
  it("[1] povrnitev s kopijo, sesuta po umiku imena: par brez zgostitve jo dobi pred objavo kopije, naslednji klik pove »ze vrnjen«", async () => {
    const a = await pisi("a", "vsebina");
    assert.equal((await premik(N1, a, p("b"))).ok, true);
    const [s] = await sklopi(N1);
    let zapis = "";
    assert.equal((await povrniSklop(root, s!, odv({ ...kopija, syncMapo: async () => void (zapis = await beri(dnevnikPot())) }))).vrnjenih, 1);
    // stanje ob sesutju po umiku imena b: dnevnik iz kavlja (kopija na a je ze objavljena), izvirnik b pod umaknjenim imenom
    await writeFile(dnevnikPot(), zapis);
    await writeFile(p(s!.pari[0]!.umik), "vsebina");
    const r = await povrniSklop(root, s!, odv());
    assert.deepEqual([r.zeVrnjenih, r.ostanek, await beri(a), await sledi()], [1, [], "vsebina", []]);
  });
  it("istost: isti inode in velikost z drugim casom (lastnik je datoteko prepisal) ni vec nasa datoteka", async () => {
    const a = await pisi("a", "vsebina");
    assert.equal((await premik(N1, a, p("b"))).ok, true);
    await writeFile(p("b"), "VSEBINA", { flag: "r+" });
    await utimes(p("b"), 2e9, 2e9);
    const r = await povrniSklop(root, (await sklopi(N1))[0]!, odv());
    assert.deepEqual([r.vrnjenih, r.ostanek.map((x) => x.razlog), existsSync(a), await beri(p("b"))], [0, ["spremenjen"], false, "VSEBINA"]);
  });
  it("[2] enako velika druga datoteka s casom znotraj 2 s ni »izvirnik je ze na prejsnjem mestu« niti »ze vrnjen«", async () => {
    const [a, b] = [await pisi("a", "AAAA"), await pisi("b", "BBBB")];
    await utimes(a, 1e9, 1e9);
    await utimes(b, 1e9 + 1, 1e9 + 1);
    assert.equal((await premik(N1, a, p("c"))).ok, true);
    assert.equal((await premik(N2, b, a)).ok, true);
    const r = await povrniSklop(root, (await sklopi(N1))[0]!, odv());
    assert.deepEqual(r.ostanek.map((x) => [x.razlog, x.podrobno]), [["zaseden", a]]);
    await rename(p("c"), p("d"));
    const r2 = await povrniSklop(root, (await sklopi(N1))[0]!, odv());
    assert.deepEqual([r2.zeVrnjenih, r2.ostanek.map((x) => x.razlog)], [0, ["niVec"]]);
    assert.deepEqual([await beri(a), await beri(p("d"))], ["BBBB", "AAAA"]);
  });
  it("[3] slucajno ze na mestu (poznejsi premik b -> a) ni trajno »vrnjen«: ko je datoteka spet na b, se premik a -> b vrne", async () => {
    const a = await pisi("a", "vsebina");
    assert.equal((await premik(N1, a, p("b"))).ok, true);
    assert.equal((await premik(N2, p("b"), a)).ok, true);
    assert.equal((await povrniSklop(root, (await sklopi(N1))[0]!, odv())).zeVrnjenih, 1);
    assert.equal((await povrniSklop(root, (await sklopi(N2))[0]!, odv())).vrnjenih, 1);
    const r = await povrniSklop(root, (await sklopi(N1))[0]!, odv());
    assert.deepEqual([r.vrnjenih, r.ostanek, await beri(a), existsSync(p("b"))], [1, [], "vsebina", false]);
  });
  it("[5] sesutje med diskoma po objavi kopije, pred umikom izvirnika: povrnitev pospravi naso enako kopijo, izvirnik ostane", async () => {
    const a = await pisi("a", "x".repeat(5000));
    const k = { nalogaId: N1, klicId: "k1", ustvariMape: false };
    assert.equal(await sesuj((m, visi) => m.premakni(root, [{ iz: a, v: p("arhiv", "b") }], k, odv({ ...kopija, syncMapo: visi }))), "sesuto");
    assert.deepEqual([await beri(a), await beri(p("arhiv", "b"))], ["x".repeat(5000), "x".repeat(5000)]);
    const u = await povrniSklop(root, (await sklopi(N1))[0]!, odv());
    assert.deepEqual([u.ostanek, u.vrnjenih, await beri(a), await readdir(p("arhiv")), await sledi()], [[], 1, "x".repeat(5000), [], []]);
    assert.deepEqual(await povrniSklop(root, (await sklopi(N1))[0]!, odv()), { vrnjenih: 0, zeNaMestu: 0, zeVrnjenih: 0, vseh: 0, ostanek: [], mape: [] });
  });
  it("[5] po sesutju med diskoma lastnik izvirnik ureja naprej: povrnitev pove »kopija« (ne »zaseden«), nic ne izgine", async () => {
    const a = await pisi("a", "prva");
    const k = { nalogaId: N1, klicId: "k1", ustvariMape: false };
    assert.equal(await sesuj((m, visi) => m.premakni(root, [{ iz: a, v: p("arhiv", "b") }], k, odv({ ...kopija, syncMapo: visi }))), "sesuto");
    await writeFile(a, "+delo", { flag: "a" });
    for (let i = 0; i < 2; i++) {
      const u = await povrniSklop(root, (await sklopi(N1))[0]!, odv());
      assert.deepEqual([u.ostanek, await beri(a), await beri(p("arhiv", "b")), await sledi()], [[{ pot: p("arhiv", "b"), razlog: "kopija", podrobno: a }], "prva+delo", "prva", []]);
    }
    // lastnik odstrani zastarelo kopijo: par se zapre kot »ze na mestu«
    await unlink(p("arhiv", "b"));
    const u = await povrniSklop(root, (await sklopi(N1))[0]!, odv());
    assert.deepEqual([u.ostanek, u.zeNaMestu, await beri(a)], [[], 1, "prva+delo"]);
  });
  it("premik, ki pade, ko izvora ni mogoce pogledati (EACCES), cilja pa ni: »Nic ni premaknjeno«, starejsi premik naloge ostane na vrsti", async () => {
    const a = await pisi("a", "prvi");
    assert.equal((await premik(N1, a, p("b"))).ok, true);
    const mapa = p("zaprta");
    await mkdir(mapa);
    const c = path.join(mapa, "c");
    await writeFile(c, "drugi");
    // mapa izvora se zapre po zapisu dnevnika: povezava, branje in pogled na izvor padejo
    const r = await premik(N1, c, p("d"), { zacni: async () => chmod(mapa, 0) }).finally(() => chmod(mapa, 0o700));
    assert.ok(!r.ok && r.napaka.startsWith("Nic ni premaknjeno"), r.ok ? "ok" : r.napaka);
    // izvor nato odnese drugo dejanje (v generatorju razveljavljen zapis druge naloge); par, ki se ni premaknil, ne zapre starejsega premika
    await rename(c, p("drugje"));
    const s = await sklopi(N1);
    assert.deepEqual(s.map((x) => x.pari[0]!.stanje).sort(), ["caka", "premaknjen"]);
    const u = await povrniSklop(root, s.find((x) => x.pari[0]!.iz === a)!, odv());
    assert.deepEqual([u.vrnjenih, await beri(a)], [1, "prvi"]);
  });
  it("premik, ki ga ustavi cilj, nastal med premikom: »Nic ni premaknjeno«, par »caka«, tuja datoteka ostane", async () => {
    const a = await pisi("a", "vsebina");
    const r = await premik(N1, a, p("b"), { zacni: async () => writeFile(p("b"), "tuje") });
    assert.ok(!r.ok && r.napaka.startsWith("Nic ni premaknjeno"), r.ok ? "ok" : r.napaka);
    assert.deepEqual([(await sklopi(N1))[0]?.pari[0]?.stanje, await beri(a), await beri(p("b"))], ["caka", "vsebina", "tuje"]);
  });
  it("premik, ki pade po umiku izvirnika, ko cilja ni vec: par ostane »zacet« in povrnitev najde izvirnik pod umaknjenim imenom", async () => {
    const a = await pisi("a", "vsebina");
    const b = p("b");
    const r = await premik(N1, a, b, {
      // lastnik med premikom dopise (umik vidi drugo datoteko), vracanje imena pade, cilj izgine
      link: async (x, y) => {
        await link(x, y);
        await writeFile(x, " + dopis", { flag: "a" });
      },
      linkNazaj: async () => {
        await unlink(b);
        throw Object.assign(new Error("EIO"), { code: "EIO" });
      },
    });
    assert.equal(r.ok, false);
    const [s] = await sklopi(N1);
    assert.deepEqual(s!.pari.map((x) => x.stanje), ["zacet"]);
    const u = await povrniSklop(root, s!, odv());
    assert.deepEqual([u.vrnjenih, await beri(a), await sledi()], [1, "vsebina + dopis", []]);
  });
  it("premik, ki pade po objavi kopije, ko cilja ni mogoce pogledati ali umakniti: par ostane »zacet«, povrnitev pospravi naso enako kopijo", async () => {
    for (const mod of [0, 0o500]) {
      const a = await pisi(`a${mod}`, "vsebina");
      const mapa = p(`cilj${mod}`);
      await mkdir(mapa);
      const r = await premik(N1, a, path.join(mapa, "b"), {
        ...kopija,
        // 0: cilja ni mogoce pogledati; 0500: kopijo vidimo, umakniti je ne moremo
        syncMapo: async () => {
          await chmod(mapa, mod);
          throw Object.assign(new Error("EIO"), { code: "EIO" });
        },
      }).finally(() => chmod(mapa, 0o700));
      assert.equal(r.ok, false, String(mod));
      const s = (await sklopi(N1)).find((x) => x.pari[0]!.iz === a)!;
      assert.deepEqual(s.pari.map((x) => x.stanje), ["zacet"], String(mod));
      const u = await povrniSklop(root, s, odv());
      assert.deepEqual([u.ostanek, await beri(a), existsSync(path.join(mapa, "b"))], [[], "vsebina", false], String(mod));
    }
  });
  it("povrnitev: izvirnik je dokazano spet na prejsnjem mestu (isti inode), na cilju je druga datoteka: razlog »kopija«, nic se ne premakne", async () => {
    const a = await pisi("a", "vsebina");
    assert.equal((await premik(N1, a, p("b"))).ok, true);
    assert.equal((await premik(N2, p("b"), a)).ok, true);
    await writeFile(p("b"), "nova datoteka");
    const r = await povrniSklop(root, (await sklopi(N1))[0]!, odv());
    assert.deepEqual([r.vrnjenih, r.ostanek.map((x) => [x.razlog, x.podrobno]), await beri(a), await beri(p("b"))], [0, [["kopija", a]], "vsebina", "nova datoteka"]);
  });
  it("povrnitev: na obeh mestih je enaka vsebina, a nobena datoteka ni nasa: »zaseden«, Lina nicesar ne izbrise", async () => {
    const a = await pisi("a", "vsebina");
    assert.equal((await premik(N1, a, p("b"))).ok, true);
    await unlink(p("b"));
    await writeFile(p("b"), "lastnikova");
    await writeFile(a, "lastnikova");
    const r = await povrniSklop(root, (await sklopi(N1))[0]!, odv());
    assert.deepEqual([r.vrnjenih, r.ostanek.map((x) => x.razlog), await beri(a), await beri(p("b"))], [0, ["zaseden"], "lastnikova", "lastnikova"]);
  });
  it("povrnitev: pod umaknjenim imenom je lastnikova druga datoteka: vrne se na svoje prosto ime, cilj ostane (par brez zgostitve), »zaseden«", async () => {
    const a = await pisi("a", "vsebina");
    const r = await premik(N1, a, p("b"), {
      // lastnik med premikom zamenja izvirnik z novo datoteko, vracanje imena pade: njegova datoteka ostane pod umaknjenim imenom
      link: async (x, y) => {
        await link(x, y);
        await unlink(x);
        await writeFile(x, "lastnikova");
      },
      linkNazaj: napakaFs("EIO"),
    });
    assert.equal(r.ok, false);
    const [s] = await sklopi(N1);
    const umik = p(s!.pari[0]!.umik);
    assert.equal(await beri(umik), "lastnikova");
    // pri trdi povezavi je na cilju edina prejsnja vsebina: ostane, lastnikova datoteka pa ni vec skrita
    const u = await povrniSklop(root, s!, odv());
    assert.deepEqual([u.vrnjenih, u.ostanek.map((x) => [x.razlog, x.podrobno]), await beri(a), await beri(p("b")), await sledi()], [0, [["zaseden", a]], "lastnikova", "vsebina", []]);
  });
  it("[3] starejsi premik, ki je datoteko pripeljal na izvor, para ne zadrzi: ko jo lastnik vrne sam, je par »vrnjen« in starejsi premik se vrne", async () => {
    const x = await pisi("x", "vsebina");
    assert.equal((await premik(N1, x, p("a"))).ok, true);
    assert.equal((await premik(N1, p("a"), p("b"))).ok, true);
    await rename(p("b"), p("a"));
    const [s0, s1] = ["a", "b"].map((k) => async () => (await sklopi(N1)).find((y) => y.pari[0]!.v === p(k))!);
    assert.equal((await povrniSklop(root, await s1!(), odv())).zeVrnjenih, 1);
    assert.equal((await s1!()).pari[0]!.stanje, "vrnjen");
    const r = await povrniSklop(root, await s0!(), odv());
    assert.deepEqual([r.vrnjenih, await beri(x), existsSync(p("a"))], [1, "vsebina", false]);
  });
  it("[6] obrezovanje: najprej gre, kar ni vrnljivo, tudi zadnji sklop naloge zunaj zadnjih 10; njen vrnljiv sklop ostane, ce je prostora dovolj", async () => {
    // naloga o: star vrnljiv sklop (10 parov) in najnovejsi vrnjen (100); x1-x9 in novi premik so zadnjih 10 nalog
    const zapis = [sklop("o", 1, "premaknjen", 10), sklop("o", 2, "vrnjen", 100), ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => sklop(`x${k}`, 10 + k, "premaknjen", k === 1 ? 108 : 104))];
    await writeFile(dnevnikPot(), JSON.stringify({ v: 1, sklopi: zapis }));
    assert.equal((await neposredno([{ iz: await pisi("a"), v: p("b") }])).ok, true);
    const ostali = (JSON.parse(await beri(dnevnikPot())) as { sklopi: Array<{ id: string }> }).sklopi.map((x) => x.id);
    assert.ok(ostali.includes("o_0001") && !ostali.includes("o_0002"), ostali.join(" "));
  });
  it("[6] obrezovanje: vrnljiv sklop naloge med zadnjimi 10 ostane tudi po drugem obrezovanju (novejsi vrnjen sklop je dokaz casa)", async () => {
    // naloga t: star vrnljiv sklop in najnovejsi ze vrnjen; x1-x3 imajo nedokoncan par (nikoli ven), x4-x11 velike vrnljive sklope
    const zapis = [sklop("t", 1, "premaknjen", 50), ...[1, 2, 3].map((k) => sklop(`x${k}`, 10 + k, "zacet", 10)), ...[4, 5, 6, 7, 8, 9, 10, 11].map((k) => sklop(`x${k}`, 10 + k, "premaknjen", 120)), sklop("t", 99, "vrnjen", 100)];
    await writeFile(dnevnikPot(), JSON.stringify({ v: 1, sklopi: zapis }));
    assert.equal((await neposredno([{ iz: await pisi("a"), v: p("b") }])).ok, true);
    const ostali = (JSON.parse(await beri(dnevnikPot())) as { sklopi: Array<{ id: string }> }).sklopi.map((x) => x.id);
    assert.ok(ostali.includes("t_0001"), ostali.join(" "));
  });
});

describe("pregled 2212b: vsebina pred odstranitvijo izvirnika, isti disk brez povezav, skrita imena, mape", () => {
  const N1 = "o-0000000000000001";
  const premik = (iz: string, v: string, dod: Partial<OdvPremikov> = {}, ustvariMape = false) =>
    premakni(root, [{ iz, v }], { nalogaId: N1, klicId: `k-${path.basename(v)}`, ustvariMape }, odv(dod));
  const sklopi = () => sklopiNaloge(root, N1);
  const kopija = { link: napakaFs("EXDEV") };
  // lastnik vsebino prepise na mestu z enako dolzino in tocno povrnjenim casom (touch -r, rsync --inplace, mmap): inode, velikost in cas ostanejo
  const tiho = async (f: string, vsebina: string) => {
    await writeFile(f, vsebina, { flag: "r+" });
    await utimes(f, 1000, 1000);
  };
  it("[0] kopija: izvirnik, po objavi kopije prepisan na mestu z enako dolzino in casom, ostane; zastarela kopija gre", async () => {
    const a = await pisi("a", "STARO-1111");
    await utimes(a, 1000, 1000);
    const r = await premik(a, p("b"), { ...kopija, syncMapo: async () => tiho(a, "NOVO-22222") });
    assert.ok(!r.ok && /se je med premikom spremenila; ostane na izvirnem mestu/.test(r.napaka), r.ok ? "ok" : r.napaka);
    assert.deepEqual([await beri(a), existsSync(p("b")), await sledi()], ["NOVO-22222", false, []]);
  });
  it("[0] kopija, izvirnik po objavi dopisan: zastarela kopija gre, sporocilo ne trdi »nova datoteka«", async () => {
    const a = await pisi("a", "original");
    const r = await premik(a, p("b"), { ...kopija, syncMapo: async () => writeFile(a, " + dopis", { flag: "a" }) });
    assert.ok(!r.ok && /spremenila; ostane na izvirnem mestu/.test(r.napaka), r.ok ? "ok" : r.napaka);
    assert.deepEqual([await beri(a), existsSync(p("b")), await sledi(), (await sklopi())[0]!.pari[0]!.stanje], ["original + dopis", false, [], "caka"]);
  });
  it("[0] isti disk brez trdih povezav (EPERM): preimenovanje ohrani inode, brez kopije; zgostitev je v dnevniku, povrnitev jo uporabi", async () => {
    const a = await pisi("a", "vsebina");
    const ino = statSync(a).ino;
    let kopirano = false;
    assert.equal((await premik(a, p("b"), { link: napakaFs("EPERM"), poKopiji: async () => void (kopirano = true) })).ok, true);
    const [s] = await sklopi();
    assert.deepEqual([statSync(p("b")).ino, kopirano, existsSync(a), typeof s!.pari[0]!.sha, await sledi()], [ino, false, false, "string", []]);
    // inode na FAT se po ponovnem priklopu spremeni: povrnitev datoteko prepozna po zgostitvi
    s!.pari[0]!.ino = "1";
    await zapisiSklop(s!);
    const u = await povrniSklop(root, s!, odv({ link: napakaFs("EPERM") }));
    assert.deepEqual([u.vrnjenih, await beri(a), statSync(a).ino], [1, "vsebina", ino]);
    // izvor, ki ga je lastnik po potrditvi zamenjal z drugo datoteko, se ne preimenuje (potrjen je bil izvirnik)
    const c = await pisi("c", "potrjena");
    const zamenjaj = async () => {
      await writeFile(p("c~"), "druga");
      await rename(p("c~"), c);
      return napakaFs("EPERM")();
    };
    const r = await premik(c, p("d"), { link: zamenjaj });
    assert.ok(!r.ok && /se je med premikom spremenila/.test(r.napaka), r.ok ? "ok" : r.napaka);
    assert.deepEqual([await beri(c), existsSync(p("d"))], ["druga", false]);
  });
  it("[0] isti disk brez povezav, sesutje po preimenovanju: zgostitev je v dnevniku ze prej, povrnitev po ponovnem priklopu (nov inode) vrne", async () => {
    const [a, c] = [await pisi("a", "vsebina"), await pisi("c", "druga")];
    const k = { nalogaId: N1, klicId: "k1", ustvariMape: false };
    // druga preverba poti c (v zanki, po preimenovanju prvega para) je sesutje
    let n = 0;
    const odvS = (visi: () => Promise<never>) => odv({ link: napakaFs("EPERM"), dovoli: async (pot) => (pot === c && ++n === 2 ? visi() : { pot }) });
    assert.equal(await sesuj((m, visi) => m.premakni(root, [{ iz: a, v: p("b") }, { iz: c, v: p("d") }], k, odvS(visi))), "sesuto");
    const [s] = await sklopi();
    assert.deepEqual([s!.pari[0]!.stanje, typeof s!.pari[0]!.sha, existsSync(a), await beri(p("b"))], ["zacet", "string", false, "vsebina"]);
    s!.pari[0]!.ino = "1";
    await zapisiSklop(s!);
    const u = await povrniSklop(root, s!, odv({ link: napakaFs("EPERM") }));
    assert.deepEqual([u.vrnjenih, u.ostanek, await beri(a), existsSync(p("b"))], [1, [], "vsebina", false]);
  });
  it("cilj, izbrisan ali zamenjan po objavi kopije in pred odstranitvijo izvirnika: izvirnik ostane, tuja datoteka na cilju tudi", async () => {
    for (const kako of ["izbrisan", "zamenjan"]) {
      const [a, b] = [await pisi(`a-${kako}`, "izvirnik"), p(`b-${kako}`)];
      const syncMapo = async () => {
        if (kako === "izbrisan") return unlink(b);
        await writeFile(`${b}~`, "tuja");
        await rename(`${b}~`, b);
      };
      const r = await premik(a, b, { ...kopija, syncMapo });
      assert.ok(!r.ok && (kako === "izbrisan" ? /je med premikom izginila; izvirnik .* ostane/ : /se je medtem spremenila in ostane; izvirnik .* ostane/).test(r.napaka), r.ok ? kako : r.napaka);
      assert.deepEqual([await beri(a), existsSync(b) && (await beri(b)), await sledi()], ["izvirnik", kako === "zamenjan" && "tuja", []], kako);
    }
  });
  it("cilj, ki ga po objavi kopije ni mogoce pogledati: izvirnik ostane na svojem imenu, ne pod umaknjenim", async () => {
    const a = await pisi("a", "vsebina");
    const mapa = p("zaprt-cilj");
    await mkdir(mapa);
    const r = await premik(a, path.join(mapa, "b"), { ...kopija, syncMapo: async () => chmod(mapa, 0) }).finally(() => chmod(mapa, 0o700));
    assert.equal(r.ok, false);
    assert.deepEqual([await beri(a), await sledi(), await beri(path.join(mapa, "b"))], ["vsebina", [], "vsebina"]);
    const u = await povrniSklop(root, (await sklopi())[0]!, odv());
    assert.deepEqual([u.ostanek, await beri(a), await readdir(mapa)], [[], "vsebina", []]);
  });
  it("[2] kopija, vracanje imena ne gre (FAT): spremenjen izvirnik pod umaknjenim imenom ni »Ni premaknjeno«; povrnitev ga vrne in pospravi zastarelo kopijo", async () => {
    const a = await pisi("a", "STARO-1111");
    await utimes(a, 1000, 1000);
    const r = await premik(a, p("b"), { ...kopija, linkNazaj: napakaFs("EPERM"), syncMapo: async () => tiho(a, "NOVO-22222") });
    const [s] = await sklopi();
    const umik = p(s!.pari[0]!.umik);
    assert.ok(!r.ok && r.napaka.includes(umik) && !r.napaka.includes("Ni premaknjeno") && r.napaka.includes("Nedokoncano"), r.ok ? "ok" : r.napaka);
    assert.deepEqual([s!.pari[0]!.stanje, await beri(umik), await beri(p("b"))], ["zacet", "NOVO-22222", "STARO-1111"]);
    const u = await povrniSklop(root, s!, odv());
    assert.deepEqual([u.vrnjenih, u.ostanek, await beri(a), existsSync(p("b")), await sledi()], [1, [], "NOVO-22222", false, []]);
  });
  it("[2] kopija, lastnik izvirnik zamenja z novo datoteko in vracanje imena ne gre: povrnitev jo vrne na ime, kopija z edino prejsnjo vsebino ostane", async () => {
    const a = await pisi("a", "prejsnja");
    const syncMapo = async () => {
      await writeFile(p("a~"), "lastnikova");
      await rename(p("a~"), a);
    };
    assert.equal((await premik(a, p("b"), { ...kopija, linkNazaj: napakaFs("EPERM"), syncMapo })).ok, false);
    const u = await povrniSklop(root, (await sklopi())[0]!, odv());
    assert.deepEqual([u.vrnjenih, u.ostanek.map((x) => x.razlog), await beri(a), await beri(p("b")), await sledi()], [0, ["zaseden"], "lastnikova", "prejsnja", []]);
  });
  it("[2] povrnitev med diskoma: cilj, med povrnitvijo prepisan na mestu, vracanje imena ne gre: naslednja povrnitev ga vrne na cilj in pospravi kopijo nazaj", async () => {
    const a = await pisi("a", "STARO-1111");
    await utimes(a, 1000, 1000);
    const b = p("arhiv", "b");
    assert.equal((await premik(a, b, kopija)).ok, true);
    const [s] = await sklopi();
    const u1 = await povrniSklop(root, s!, odv({ ...kopija, linkNazaj: napakaFs("EPERM"), syncMapo: async () => tiho(b, "NOVO-22222") }));
    assert.deepEqual([u1.vrnjenih, u1.ostanek.map((x) => x.razlog)], [0, ["spremenjen"]]);
    const u2 = await povrniSklop(root, s!, odv());
    assert.deepEqual([u2.ostanek.map((x) => x.razlog), await beri(b), existsSync(a), await readdir(p("arhiv")), await sledi()], [["spremenjen"], "NOVO-22222", false, ["b"], []]);
  });
  it("[1] izvirnik pod umaknjenim imenom, na izvirnem imenu nova datoteka, cilja ni: par ni »caka«, povrnitev pove skrito pot", async () => {
    const [a, b] = [await pisi("a", "ORIGINAL-DELO"), p("b")];
    const r = await premik(a, b, {
      link: async (x, y) => {
        await link(x, y);
        await writeFile(x, "+lastnik", { flag: "a" });
      },
      linkNazaj: async (u, x) => {
        await unlink(b);
        await writeFile(x, "NOVA-LASTNIKOVA");
        return link(u, x);
      },
    });
    assert.ok(!r.ok && !r.napaka.startsWith("Nic ni premaknjeno"), r.ok ? "ok" : r.napaka);
    const [s] = await sklopi();
    const umik = p(s!.pari[0]!.umik);
    assert.deepEqual([s!.pari[0]!.stanje, await beri(umik), await beri(a)], ["zacet", "ORIGINAL-DELO+lastnik", "NOVA-LASTNIKOVA"]);
    assert.deepEqual((await povrniSklop(root, s!, odv())).ostanek.map((x) => [x.razlog, x.podrobno]), [["spremenjen", umik]]);
  });
  it("povrnitev, ko je lastnik izpraznjeno izvorno mapo izbrisal: mapa nastane znova; prednik, ki je povezava, je razlog »mapa« s potjo", async () => {
    await mkdir(p("m"));
    const a = p("m", "a");
    await writeFile(a, "vsebina");
    assert.equal((await premik(a, p("arhiv", "a"))).ok, true);
    await rm(p("m"), { recursive: true });
    const u = await povrniSklop(root, (await sklopi())[0]!, odv());
    assert.deepEqual([u.vrnjenih, u.ostanek, await beri(a)], [1, [], "vsebina"]);
    const zunaj = await mkdtemp(path.join(baza, "zunaj-"));
    const c = p("n", "x", "c");
    await mkdir(path.dirname(c), { recursive: true });
    await writeFile(c, "druga");
    assert.equal((await premik(c, p("arhiv", "c"))).ok, true);
    await rm(p("n"), { recursive: true });
    await symlink(zunaj, p("n"));
    const u2 = await povrniSklop(root, (await sklopi()).find((x) => x.pari[0]!.iz === c)!, odv());
    assert.deepEqual([u2.ostanek.map((x) => [x.razlog, x.podrobno]), await readdir(zunaj), await beri(p("arhiv", "c"))], [[["mapa", path.dirname(c)]], [], "druga"]);
  });
  it("Linina prazna mapa na izvirnem imenu povrnitve ne zapre (datoteka x v mapo x prek vmesnega imena in nazaj)", async () => {
    const x = await pisi("x", "vsebina");
    assert.equal((await premik(x, p("t"))).ok, true);
    assert.equal((await premik(p("t"), p("x", "x"), {}, true)).ok, true);
    const vsi = await sklopi();
    assert.equal((await povrniSklop(root, vsi.find((s) => s.pari[0]!.iz === p("t"))!, odv())).vrnjenih, 1);
    const u = await povrniSklop(root, vsi.find((s) => s.pari[0]!.iz === x)!, odv());
    assert.deepEqual([u.vrnjenih, u.ostanek, await beri(x)], [1, [], "vsebina"]);
    // lastnikova prazna mapa na izvirnem imenu ostane: »zaseden«
    const y = await pisi("y", "druga");
    assert.equal((await premik(y, p("arhiv", "y"))).ok, true);
    await mkdir(y);
    const u2 = await povrniSklop(root, (await sklopi()).find((s) => s.pari[0]!.iz === y)!, odv());
    assert.deepEqual([u2.ostanek.map((o) => o.razlog), statSync(y).isDirectory(), await beri(p("arhiv", "y"))], [["zaseden"], true, "druga"]);
  });
  // semeni 106535, 102537 (gen-v): lastnik izvirnik umakne in na njegovo ime postavi simbolno povezavo
  it("sesutje pred premikom, lastnik izvirnik ureja naprej ali ga zamenja s povezavo: povrnitev ne trdi »datoteke ni vec tam«, starejsi zapis naloge se razveljavi", async () => {
    for (const kaj of ["ureja", "povezava"] as const) {
      const [a, n] = [await pisi(`a-${kaj}`, "a"), p(`n-${kaj}.txt`)];
      const { o, id } = await doKonca([["zapisi_datoteko", { pot: n, vsebina: "Linin zapis" }], ["premakni_datoteke", { premiki: [{ iz: a, v: p(`b-${kaj}`) }] }]]);
      const [d] = await sklopiNaloge(root, id);
      await rename(p(`b-${kaj}`), a);
      d!.pari[0]!.stanje = "zacet";
      await zapisiSklop(d!);
      if (kaj === "ureja") await writeFile(a, " + lastnik ureja naprej", { flag: "a" });
      else await rename(a, `${a}-o`).then(() => symlink(`${a}-o`, a));
      const r = await razveljaviZadnjiZapis(root, id, { naloge: o });
      assert.ok(!r.ok && /se ni izvedel/.test(r.sporocilo), `${kaj}: ${r.sporocilo}`);
      const smeti = path.join(baza, `smeti-${kaj}`);
      await mkdir(smeti);
      assert.equal((await razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak: (x) => rename(x, path.join(smeti, "n")) })).ok, true, kaj);
      assert.equal(existsSync(n), false, kaj);
      if (kaj === "ureja") assert.equal(await beri(a), "a + lastnik ureja naprej");
      else assert.deepEqual([(await lstat(a)).isSymbolicLink(), await beri(`${a}-o`)], [true, "a"]);
    }
  });
  it("ustvariMape: izid neuspelega premika imenuje nove prazne mape, ki ostanejo", async () => {
    const a = await pisi("a");
    const r = await premik(a, p("nova", "globoko", "b"), { link: napakaFs("EIO") }, true);
    const vrstice = r.ok ? [] : r.napaka.split("\n");
    assert.ok(!r.ok && r.napaka.startsWith("Nic ni premaknjeno") && vrstice.includes(`- ${p("nova", "globoko")}`) && vrstice.includes(`- ${p("nova")}`), r.ok ? "ok" : r.napaka);
  });
  // seme 51355 (gen.mts, -j): med pogledom cilja in odstranitvijo nasega dodatnega imena lastnik cilj zamenja s svojo datoteko
  // seme 106862 (gen-v): lastnik izvirnik dopise tik pred odstranitvijo nasega dodatnega imena; isti inode, zato dodatno ime vseeno gre
  it("trda povezava, izvirnik spremenjen: ce lastnik tik pred odstranitvijo nasega dodatnega imena zamenja cilj, izbrise ali dopise izvirnik, nic ne izgine", async () => {
    for (const kaj of ["zamenja cilj", "izbrise izvirnik", "dopise izvirnik"]) {
      const [a, b] = [await pisi(`a-${kaj}`, "izvirnik"), p(`b-${kaj}`)];
      let nazaj = false;
      const r = await zLaznimFs(
        { lstat: (async (x: string, o: never) => {
            const s = await fsPrave.lstat(x, o);
            // prvi pogled na cilj po vrnitvi izvirnega imena: tik za njim poseze lastnik
            if (x === b && nazaj) {
              nazaj = false;
              if (kaj === "zamenja cilj") {
                await writeFile(`${b}~`, "lastnikova");
                await rename(`${b}~`, b);
              } else if (kaj === "izbrise izvirnik") await unlink(a);
              else await writeFile(a, "+lastnik", { flag: "a" });
            }
            return s;
          }) as never },
        () => premik(a, b, {
          link: async (x, y) => {
            await link(x, y);
            await writeFile(a, "+dopis", { flag: "a" });
          },
          linkNazaj: async (x, y) => {
            await link(x, y);
            nazaj = true;
          },
        }),
      );
      assert.ok(!r.ok && (kaj === "izbrise izvirnik" ? /se je med premikom spremenila; zdaj je na mestu/ : /se je med premikom spremenila; ostane na izvirnem mestu\./).test(r.napaka), r.ok ? kaj : r.napaka);
      const naDisku = { "zamenja cilj": ["izvirnik+dopis", "lastnikova"], "izbrise izvirnik": [false, "izvirnik+dopis"], "dopise izvirnik": ["izvirnik+dopis+lastnik", false] }[kaj];
      assert.deepEqual([existsSync(a) && (await beri(a)), existsSync(b) && (await beri(b)), await sledi()], [...naDisku!, []], kaj);
    }
  });
  // semena 102668, 107164, 108318, 101223 (gen-v): izvirnika ni mogoce umakniti, nase kopije pa zaradi napake sistema ne preveriti ali
  // odstraniti; kopija ostane in sporocilo ne sme trditi, da se je spremenila
  it("kopija, ki je zaradi napake ni mogoce preveriti ali odstraniti (EIO, EPERM, EACCES), ostane in sporocilo to pove; izvirnik ostane", async () => {
    const nap = (code: string) => Object.assign(new Error(code), { code });
    for (const kaj of ["branje", "odstranitev", "pogled"] as const) {
      const [a, b] = [await pisi(`a-${kaj}`, "izvirnik"), p(`b-${kaj}`)];
      let [padlo, pogledov] = [false, 0];
      const r = await zLaznimFs(
        {
          rename: (async (x: string, y: string) => {
            if (x === a || (kaj === "odstranitev" && x === b)) {
              padlo = true;
              throw nap(kaj === "odstranitev" ? "EPERM" : "EIO");
            }
            return fsPrave.rename(x, y);
          }) as never,
          open: (async (x: string, ...o: never[]) => {
            if (kaj === "branje" && x === b) throw nap("EIO");
            return (fsPrave.open as (...y: unknown[]) => unknown)(x, ...o);
          }) as never,
          lstat: (async (x: string, o: never) => {
            // prehodna napaka: ze en neuspel pogled na kopijo ne sme postati »se je medtem spremenila«
            if (kaj === "pogled" && padlo && x === b && !pogledov++) throw nap("EACCES");
            return fsPrave.lstat(x, o);
          }) as never,
        },
        () => premik(a, b, { link: napakaFs("EXDEV") }),
      );
      assert.ok(!r.ok && /je morda ostala moja kopija/.test(r.napaka) && !/se je medtem spremenila/.test(r.napaka), r.ok ? kaj : r.napaka);
      assert.deepEqual([await beri(a), await beri(b)], ["izvirnik", "izvirnik"], kaj);
    }
  });
  // semeni 101223, 112501 (gen-v): lastnik ciljni mapi odvzame pravice, ko je izvirnik ze umaknjen; preverba cilja in pogled nanj vrzeta
  // EACCES. Enkratna napaka branja pri preverbi pa ne sme postati »se je spremenila« (ne pri vracanju imena ne na disku brez povezav).
  it("preverba pred odstranitvijo izvirnika zaradi napake ne uspe: izvirnik ostane, sporocilo ne trdi spremembe in pove za kopijo", async () => {
    const nap = (code: string) => Object.assign(new Error(code), { code });
    for (const kaj of ["cilj zaprt", "branje enkrat", "branje enkrat, brez povezav"] as const) {
      const [a, b] = [await pisi(`a-${kaj}`, "izvirnik"), p(`b-${kaj}`)];
      let [umaknjen, odprtih] = [false, 0];
      const r = await zLaznimFs(
        {
          rename: (async (x: string, y: string) => {
            await fsPrave.rename(x, y);
            if (x === a) umaknjen = true;
          }) as never,
          lstat: (async (x: string, o: never) => {
            if (kaj === "cilj zaprt" && umaknjen && x === b) throw nap("EACCES");
            return fsPrave.lstat(x, o);
          }) as never,
          open: (async (x: string, ...o: never[]) => {
            if (kaj !== "cilj zaprt" && umaknjen && path.basename(x).startsWith(".lina-premik-") && !odprtih++) throw nap("EIO");
            return (fsPrave.open as (...y: unknown[]) => unknown)(x, ...o);
          }) as never,
        },
        () => premik(a, b, { link: napakaFs("EXDEV"), ...(kaj === "branje enkrat, brez povezav" ? { linkNazaj: napakaFs("EPERM") } : {}) }),
      );
      assert.ok(!r.ok && !/se je (med premikom|medtem) spremenila/.test(r.napaka), r.ok ? kaj : r.napaka);
      if (kaj === "cilj zaprt") {
        assert.match(r.napaka, /Izvirnik .* ostane na svojem mestu; na mestu .* je morda ostala moja kopija, ki je nisem mogla preveriti ali odstraniti \(EACCES\)/);
        assert.deepEqual([await beri(a), await beri(b)], ["izvirnik", "izvirnik"], kaj);
      } else if (kaj === "branje enkrat") {
        assert.match(r.napaka, /Izvirnik .* ostane na svojem mestu; premika nisem dokoncala, ker preverba pred odstranitvijo izvirnika ni uspela \(EIO\)/);
        assert.deepEqual([await beri(a), existsSync(b), await sledi()], ["izvirnik", false, []], kaj);
      } else {
        assert.match(r.napaka, /ni odstranjena, ker preverba ni uspela \(EIO\); ostala je pod imenom/);
        const [u] = await sledi();
        assert.deepEqual([existsSync(a), await beri(b), u && (await beri(path.join(proj, u)))], [false, "izvirnik", "izvirnik"], kaj);
      }
    }
  });
  // semena 100186, 105030, 105590 (gen-v): po trdi povezavi pogled na cilj trajno pade (EIO, EPERM, EROFS)
  it("po trdi povezavi cilja ni mogoce pogledati: sporocilo pove za ime na cilju, par ostane »zacet«, povrnitev ga pozneje pospravi", async () => {
    const [a, b] = [await pisi("a", "izvirnik"), p("b")];
    let povezan = false;
    const r = await zLaznimFs(
      {
        lstat: (async (x: string, o: never) => {
          if (povezan && x === b) throw Object.assign(new Error("EIO"), { code: "EIO" });
          return fsPrave.lstat(x, o);
        }) as never,
      },
      () => premik(a, b, { link: async (x, y) => void (await link(x, y), (povezan = true)) }),
    );
    assert.ok(!r.ok && /Izvirnik .* ostane na svojem mestu; na mestu .* je morda ostala moja kopija, ki je nisem mogla preveriti ali odstraniti \(EIO\)/.test(r.napaka), r.ok ? "uspel" : r.napaka);
    const [s] = await sklopi();
    assert.deepEqual([s!.pari[0]!.stanje, (await lstat(b)).ino === (await lstat(a)).ino], ["zacet", true]);
    const u = await povrniSklop(root, s!, odv());
    assert.deepEqual([u.ostanek, await beri(a), existsSync(b), (await lstat(a)).nlink, await sledi()], [[], "izvirnik", false, 1, []]);
  });
  // seme 102049 (gen-v): lastnik takoj po trdi povezavi premakne mapo cilja ali na cilj postavi svojo datoteko z dvema imenoma
  it("lastnik takoj po trdi povezavi spremeni cilj: izvirnik ostane, sporocilo ne trdi njegove spremembe, lastnikovo ime ostane", async () => {
    for (const kaj of ["mapa", "zamenja"] as const) {
      const [a, m] = [await pisi(`a-${kaj}`, "izvirnik"), p(`m-${kaj}`)];
      await mkdir(m);
      const b = path.join(m, "b");
      const [x, y] = [await pisi(`x-${kaj}`, "lastnikova"), p(`y-${kaj}`)];
      await link(x, y);
      const r = await premik(a, b, {
        link: async (i, j) => {
          await link(i, j);
          if (kaj === "mapa") await rename(m, `${m}-l`).then(() => mkdir(m));
          else await rename(x, b);
        },
      });
      assert.ok(!r.ok && !/se je med premikom spremenila/.test(r.napaka) && /ostane na svojem mestu/.test(r.napaka), r.ok ? kaj : r.napaka);
      if (kaj === "mapa") {
        assert.match(r.napaka, /je zdaj drugje/);
        assert.deepEqual([await beri(a), await beri(path.join(`${m}-l`, "b")), existsSync(b)], ["izvirnik", "izvirnik", false]);
      } else assert.deepEqual([await beri(a), (await lstat(a)).nlink, await beri(b), (await lstat(b)).nlink], ["izvirnik", 1, "lastnikova", 2]);
    }
  });
  // seme 41531 (gen.mts, -j): mapa izvora se zapre takoj po umiku izvirnega imena; pogled nanjo vrze EACCES
  it("mapa izvora se zapre po umiku izvirnika: sporocilo pove, da je datoteka na cilju in kje je morda izvirno ime; povrnitev vse vrne", async () => {
    const mapa = p("m");
    await mkdir(mapa);
    const a = path.join(mapa, "a");
    await writeFile(a, "vsebina");
    const r = await zLaznimFs(
      { rename: (async (x: string, y: string) => {
          await fsPrave.rename(x, y);
          if (path.dirname(y) === mapa && path.basename(y).startsWith(".lina-premik")) await chmod(mapa, 0);
        }) as never },
      () => premik(a, p("b")),
    ).finally(() => chmod(mapa, 0o700));
    assert.ok(!r.ok && r.napaka.includes(`mestu ${p("b")}`) && r.napaka.includes(`${mapa}/.lina-premik-`), r.ok ? "ok" : r.napaka);
    const u = await povrniSklop(root, (await sklopi())[0]!, odv());
    assert.deepEqual([u.vrnjenih, u.ostanek, await beri(a), existsSync(p("b")), await readdir(mapa)], [1, [], "vsebina", false, ["a"]]);
  });
  // seme 100446 (gen-v): po sesutju sta umaknjeno ime in cilj ista datoteka; lastnik cilj zamenja med pogledom nanj in odstranitvijo umika
  it("povrnitev po sesutju: lastnik cilj zamenja tik pred odstranitvijo umaknjenega imena: izvirnik se vrne, lastnikova datoteka ostane", async () => {
    const a = await pisi("a", "vsebina");
    await neposredno([{ iz: a, v: p("b") }]);
    const d = (await sklopiNaloge(root, "o-0000000000000001")).at(-1)!;
    d.pari[0]!.stanje = "zacet";
    await link(p("b"), path.join(proj, d.pari[0]!.umik));
    let prvi = true;
    const r = await zLaznimFs(
      { lstat: (async (x: string, o: never) => {
          const s = await fsPrave.lstat(x, o);
          if (x === p("b") && prvi) {
            prvi = false;
            await writeFile(`${p("b")}~`, "lastnikova");
            await rename(`${p("b")}~`, p("b"));
          }
          return s;
        }) as never },
      () => povrniSklop(root, d, odv()),
    );
    assert.deepEqual([existsSync(a) && (await beri(a)), await beri(p("b")), await sledi()], ["vsebina", "lastnikova", []], JSON.stringify(r));
  });
  // seme 61295 (gen.mts, -j), smer povrnitve: datoteka je ze na prejsnjem mestu, njenega imena na cilju ni bilo mogoce urediti
  it("povrnitev: mapa cilja se zapre po umiku imena (EACCES): razlog »kopija«, ne »sistem ni dovolil«; naslednja povrnitev pospravi", async () => {
    const [a, mapa] = [await pisi("a", "vsebina"), p("arhiv")];
    assert.equal((await premik(a, path.join(mapa, "a"))).ok, true);
    const [s] = await sklopi();
    const u = await zLaznimFs(
      { rename: (async (x: string, y: string) => {
          await fsPrave.rename(x, y);
          if (path.dirname(y) === mapa && path.basename(y).startsWith(".lina-premik")) await chmod(mapa, 0);
        }) as never },
      () => povrniSklop(root, s!, odv()),
    ).finally(() => chmod(mapa, 0o700));
    assert.deepEqual([u.vrnjenih, u.ostanek, await beri(a)], [0, [{ pot: path.join(mapa, "a"), razlog: "kopija", podrobno: a }], "vsebina"]);
    const u2 = await povrniSklop(root, (await sklopi())[0]!, odv());
    assert.deepEqual([u2.ostanek, await beri(a), await readdir(mapa)], [[], "vsebina", []]);
  });
});

describe("lastnosti premika: hitri nakljucni preizkus s stalnim semenom (generator pregleda v malem)", () => {
  it("dva diska, dve nalogi, enake velikosti in casi, lastnik, kopije in sesutja: nic ne izgine, razlog in »ze na mestu« ustrezata disku", async () => {
    let seme = 20261222;
    const r = () => {
      seme = (seme + 0x6d2b79f5) | 0;
      let t = Math.imul(seme ^ (seme >>> 15), 1 | seme);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const i = (n: number) => Math.floor(r() * n);
    const shm = existsSync("/dev/shm") && statSync("/dev/shm").dev !== statSync(proj).dev;
    const drugi = shm ? await mkdtemp("/dev/shm/lina-premiki-l-") : await mkdtemp(p("drugi-"));
    dodatno.push(drugi);
    const krsitve: string[] = [];
    // sesutje: zacni (dnevnik »zacet«, nic premaknjeno), po trdi povezavi (dve imeni) ali po objavi kopije (dve datoteki)
    const kavelj = (kopija: boolean, visi?: () => Promise<never>, zacni = false): Partial<OdvPremikov> => ({
      ...(kopija ? { link: napakaFs("EXDEV") } : {}),
      ...(!visi ? {} : zacni ? { zacni: visi } : kopija ? { syncMapo: visi } : { link: async (x: string, y: string) => { await link(x, y); return visi(); } }),
    });
    for (let primer = 0; primer < 120; primer++) {
      const mape = [p(`g${primer}`), path.join(drugi, `g${primer}`)];
      for (const m of mape) await mkdir(m);
      const naloge = [`g${primer}-a`, `g${primer}-b`];
      const zivi = new Set<string>();
      const vsebinaPara = new Map<string, string>();
      const tuje = new Set<string>(); // vsebine, ki jih je lastnik prepisal: tak par presodi samo pravilo »nic ne izgine« (kot p.tuje v generatorju)
      let st = 0;
      let lastnikBil = false;
      let sesuto = false;
      const nova = () => `#${primer}-${++st}#`.padEnd(16, "x"); // vse enako velike
      const slika = async () => {
        const s = new Map<string, string>();
        for (const m of mape) for (const e of await readdir(m)) s.set(path.join(m, e), await beri(path.join(m, e)));
        return s;
      };
      const vidne = async () => [...(await slika()).keys()].filter((x) => !path.basename(x).startsWith("."));
      const izguba = async (kje: string) => {
        const na = new Set((await slika()).values());
        for (const c of zivi) if (!na.has(c)) krsitve.push(`${primer} ${kje}: vsebina ${c} je izginila`);
      };
      const povrni = async (s: Sklop, kje: string, motnje: boolean) => {
        const pari = s.pari.flatMap((q, j) => {
          const c = vsebinaPara.get(`${s.id}:${j}`);
          return (q.stanje === "premaknjen" || q.stanje === "zacet") && c !== undefined && !tuje.has(c) ? [{ q, c }] : [];
        });
        const kopija = motnje && r() < 0.4;
        if (motnje && r() < 0.2 && (sesuto = true)) await sesuj((m, visi) => m.povrniSklop(root, s, odv(kavelj(kopija, visi))));
        else {
          const u = await povrniSklop(root, s, odv(kavelj(kopija)));
          const disk = await slika();
          for (const { q, c } of pari) {
            const o = u.ostanek.find((x) => x.pot === q.v);
            const [naV, naIz] = [disk.get(q.v) === c, disk.get(q.iz) === c];
            const lazno = !o ? !naIz || naV
              : o.razlog === "spremenjen" ? naV && !o.podrobno.includes(".lina-premik")
              : o.razlog === "kopija" ? !naIz
              : o.razlog === "niVec" ? naV
              : o.razlog === "zaseden" ? !disk.has(q.iz) || naIz
              : o.razlog !== "vrata"; // vrata: druga nedokoncana dejanja pustijo dve imeni iste datoteke in zaveza vprasa; nic se ne zgodi
            if (lazno) krsitve.push(`${primer} ${kje}: ${q.iz} -> ${q.v} (${c}): ${o ? `${o.razlog} ${o.podrobno}` : "vrnjen ali ze na mestu"}; iz=${disk.get(q.iz)} v=${disk.get(q.v)}`);
          }
        }
        await izguba(kje);
      };
      for (let k = 0; k < 3; k++) {
        const [f, c] = [path.join(mape[i(2)]!, `f${k}`), nova()];
        await writeFile(f, c);
        await utimes(f, 1e9 + k * 0.3, 1e9 + k * 0.3); // casi znotraj 1 s
        zivi.add(c);
      }
      const zacetek = await slika();
      for (let korak = 0, n = 3 + i(4); korak < n; korak++) {
        const x = r();
        const kje = `korak ${korak}`;
        if (x < 0.45) {
          const v = await vidne();
          const iz = v[i(v.length)];
          if (!iz) continue;
          const [naloga, cilj, c] = [naloge[i(2)]!, path.join(mape[i(2)]!, `n${++st}`), await beri(iz)];
          const pred = new Set((await sklopiNaloge(root, naloga)).map((s) => s.id));
          const [kopija, sesutje, zacni] = [r() < 0.4, r() < 0.2, r() < 0.3];
          const k = { nalogaId: naloga, klicId: `k${korak}`, ustvariMape: false };
          if (sesutje && (sesuto = true)) await sesuj((m, visi) => m.premakni(root, [{ iz, v: cilj }], k, odv(kavelj(kopija, visi, zacni))));
          else await premakni(root, [{ iz, v: cilj }], k, odv(kavelj(kopija)));
          const nov = (await sklopiNaloge(root, naloga)).find((s) => !pred.has(s.id));
          if (nov) vsebinaPara.set(`${nov.id}:0`, c);
          await izguba(kje);
        } else if (x < 0.6) {
          const v = await vidne();
          const f = v[i(v.length)];
          if (!f) continue;
          const [star, c] = [await beri(f), nova()];
          if (r() < 0.5) await writeFile(f, c);
          else {
            await writeFile(`${f}~`, c);
            await rename(`${f}~`, f);
          }
          const t = 1e9 + r();
          await utimes(f, t, t);
          zivi.delete(star);
          tuje.add(star);
          zivi.add(c);
          lastnikBil = true;
        } else {
          const vsi = await sklopiNaloge(root, naloge[i(2)]!);
          const s = vsi[i(vsi.length)];
          if (s) await povrni(s, kje, true);
        }
      }
      // konec: vse nazaj od zadnjega, dvakrat, brez motenj; brez lastnika je vsaka zacetna datoteka spet na svojem mestu. Odvecna enaka kopija
      // je dovoljena samo po sesutju: kopija nedokoncanega premika, katerega izvirnik je medtem premaknilo drugo dejanje, se vrne (brisanje bi
      // ob sesutju po umiku izvirnika izgubilo edino kopijo); tako jo steje tudi generator pregleda (2-konec-odvec).
      for (let krog = 0; krog < 2; krog++) {
        const vsi = existsSync(dnevnikPot()) ? (JSON.parse(await beri(dnevnikPot())) as { sklopi: Sklop[] }).sklopi.filter((s) => naloge.includes(s.naloga)) : [];
        for (const s of vsi.reverse()) await povrni(s, `konec ${krog}`, false);
      }
      const kon = await slika();
      const odvecne = [...kon].filter(([f, c]) => !zacetek.has(f) && !(sesuto && !path.basename(f).startsWith(".") && [...zacetek.values()].includes(c)));
      if (!lastnikBil && ([...zacetek].some(([f, c]) => kon.get(f) !== c) || odvecne.length)) krsitve.push(`${primer} konec ni zacetek: ${JSON.stringify([...kon])}`);
    }
    assert.deepEqual(krsitve.slice(0, 6), []);
  });
});
