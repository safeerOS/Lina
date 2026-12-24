import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { odpriLokalnoSejo } from "./auth.server.ts";
import { OrkestratorNapaka, ukazOrkestratorja, ustvariOrkestrator, podpisStanja } from "./orkestrator.server.ts";
import {
  jeVarenUkazPreverjanja,
  razcleniDokazPreizkusa,
  razlogNeveljavnegaProjekta,
  zgostitevListine,
  type Merilo,
} from "./projekt.ts";
import {
  nadaljujProjekt,
  nastaviMerila,
  obKoncuDelavca,
  oznacNiNarejeno,
  odpriProjekt,
  potrdiListino,
  povrniNadaljevanje,
  preberiProjekt,
  pripniNalogo,
  samodejnoNadaljuj,
  seznamProjektov,
  spremeniProjekt,
  zavrniListino,
} from "./projekt.server.ts";

async function zMapama<T>(f: (podatki: string, delo: string) => Promise<T>): Promise<T> {
  const podatki = await mkdtemp(path.join(tmpdir(), "lina-pk-pod-"));
  const delo = await mkdtemp(path.join(tmpdir(), "lina-pk-delo-"));
  try {
    return await f(podatki, delo);
  } finally {
    // zagnana naloga lahko se pise v mapo orkestratorja (CI: ENOTEMPTY ob rmdir); ponovni poskusi
    await rm(podatki, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    await rm(delo, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}

const merilo = (id: string, ukaz: string[]): Merilo => ({
  id,
  besedilo: "Preizkusi uspejo",
  vrsta: "preizkus",
  preverjanje: { vrsta: "preizkus", ukaz, parser: "tap" },
  stanje: "odprto",
  dokazId: null,
  zadnjiPoskus: null,
});

describe("Projekt: potrditev listine veže preverjanja", () => {
  it("zamenjan ukaz pri istem id-ju merila spremeni zgostitev", () => {
    const l = { povzetek: "x", merila: ["m1"], neBom: [], vprasalBomZa: [] };
    const a = zgostitevListine("p-0000000000000000", l, [merilo("m1", ["node", "--test"])]);
    const b = zgostitevListine("p-0000000000000000", l, [merilo("m1", ["node", "ok.js"])]);
    assert.notEqual(a, b);
  });

  it("ukaz preverjanja ne sme biti poljubna koda ali tuj paket", () => {
    assert.equal(jeVarenUkazPreverjanja(["node", "--test"]), true);
    assert.equal(jeVarenUkazPreverjanja(["./gradlew", "test"]), true);
    assert.equal(jeVarenUkazPreverjanja(["npm", "run", "typecheck"]), true);
    assert.equal(jeVarenUkazPreverjanja(["npm", "test"]), true);
    assert.equal(jeVarenUkazPreverjanja(["python3", "-m", "unittest"]), true);
    for (const u of [
      ["node", "-e", "process.exit(0)"], ["node", "--eval", "1"], ["node", "-p", "1"], ["node", "-eprocess.exit(0)"], ["node", "--require", "x.js", "--test"],
      ["python3", "-c", "pass"], ["python3", "-cprint(1)"], ["python3", "-mhttp.server"], ["python3", "-m", "http.server"], ["python3", "-m", "unittest", "-c", "x"],
      ["npx", "paket"], ["git", "push"], ["npm", "exec", "--", "paket"], ["pnpm", "dlx", "paket"], ["npm", "--prefix", "/tmp/x", "test"], ["node", "--test", "/etc/x.js"], ["pytest", "--rootdir=/tmp"],
    ]) {
      assert.equal(jeVarenUkazPreverjanja(u), false, u.join(" "));
    }
  });

  it("TAP brez vrstice pass ni uspeh; preskočeni preizkusi ne podrejo uspeha", () => {
    assert.equal(razcleniDokazPreizkusa("tap", "# tests 5\n# fail 0", 0).uspeh, false);
    assert.equal(razcleniDokazPreizkusa("tap", "# tests 5\n# pass 4\n# fail 0\n# cancelled 0\n# skipped 1\n# todo 0", 0).uspeh, true);
    assert.equal(razcleniDokazPreizkusa("tap", "# tests 5\n# pass 3\n# fail 0\n# cancelled 1\n# skipped 1", 0).uspeh, false);
    assert.equal(razcleniDokazPreizkusa("tap", "# tests 5\n# pass 5\n# fail 0", 0).uspeh, true);
  });

  it("branje z diska zavrne podvojena merila, nevaren ukaz, prazno listino in Gradle brez test/check", async () => {
    await zMapama(async (podatki, delo) => {
      const p = await odpriProjekt(podatki, "Naredi index.html", { delovnaMapa: delo });
      assert.equal(razlogNeveljavnegaProjekta(p, p.id), null);
      const z = (merila: Merilo[]) => ({ ...p, merila, listina: { ...p.listina!, merila: merila.map((m) => m.id), zgostitev: zgostitevListine(p.id, { ...p.listina!, merila: merila.map((m) => m.id) }, merila) } });
      assert.notEqual(razlogNeveljavnegaProjekta(z([merilo("m1", ["node", "--test"]), merilo("m1", ["node", "--test"])]), p.id), null);
      assert.notEqual(razlogNeveljavnegaProjekta(z([merilo("m1", ["node", "-e", "1"])]), p.id), null);
      const gradle: Merilo = { ...merilo("m1", ["./gradlew", "help"]), preverjanje: { vrsta: "preizkus", ukaz: ["./gradlew", "help"], parser: "gradle" } };
      assert.notEqual(razlogNeveljavnegaProjekta(z([gradle]), p.id), null);
      // listina brez povzetka in meril (prej je zgostitev samega id-ja prestala)
      const prazna = { ...p, listina: { zgostitev: zgostitevListine(p.id, {} as never, p.merila) } };
      assert.notEqual(razlogNeveljavnegaProjekta(prazna, p.id), null);
      // listina omenja merilo, ki ga ni
      assert.notEqual(razlogNeveljavnegaProjekta({ ...p, merila: [] }, p.id), null);
    });
  });

  it("zapis 0.2.35 (zgostitev brez preverjanj) se prebere samo, če je projekt že končan", async () => {
    await zMapama(async (podatki, delo) => {
      const p = await odpriProjekt(podatki, "Naredi index.html", { delovnaMapa: delo, potrdiTakoj: true });
      const pot = path.join(podatki, "projekti", `${p.id}.json`);
      const stara = zgostitevListine(p.id, p.listina!);
      const zapisi = async (faza: string) => {
        const { podpis: _, ...brez } = JSON.parse(await readFile(pot, "utf8")) as Record<string, unknown>;
        const nov = { ...brez, faza, verzija: (brez.verzija as number) + 1, listina: { ...p.listina!, zgostitev: stara } };
        await writeFile(pot, JSON.stringify({ ...nov, podpis: await podpisStanja(podatki, nov, "projekt") }), "utf8");
      };
      await zapisi("izvajam");
      assert.equal(await preberiProjekt(podatki, p.id), null, "živ projekt s staro zgostitvijo ne teče naprej");
      await zapisi("narejeno");
      assert.equal((await preberiProjekt(podatki, p.id))?.faza, "narejeno");
    });
  });
});

describe("Projekt: privzeta merila iz delovne mape", () => {
  it("mapa s preizkusi dobi node --test, tudi če cilj preizkusov ne omeni", async () => {
    await zMapama(async (podatki, delo) => {
      await writeFile(path.join(delo, "vsota.test.js"), "", "utf8");
      const p = await odpriProjekt(podatki, "Popravi napako v programu", { delovnaMapa: delo });
      assert.ok(p.merila.some((m) => m.preverjanje.vrsta === "preizkus" && m.preverjanje.ukaz.join(" ") === "node --test"));
    });
  });

  it("mapa brez preizkusov dobi merilo spremembe datotek; brez dela pade, po zapisu datoteke uspe", async () => {
    await zMapama(async (podatki, delo) => {
      await mkdir(path.join(delo, "node_modules"), { recursive: true });
      const p = await odpriProjekt(podatki, "Popravi napako v programu", { delovnaMapa: delo, potrdiTakoj: true });
      assert.deepEqual(p.merila.map((m) => m.preverjanje.vrsta), ["sprememba"]);
      const o = ustvariOrkestrator(podatki, { oceni: null, ucenje: null, klicModela: async () => ({ ok: true, besedilo: "ok", klici: [], usage: null, razlogKonca: "konec" }) });
      const { naloga } = await pripniNalogo(podatki, p.id, (cilj, projektId) => o.nova({ cilj, projekt: projektId }));
      // datoteka v node_modules ne šteje kot delo
      await writeFile(path.join(delo, "node_modules", "x.js"), "1", "utf8");
      const s1 = await obKoncuDelavca(podatki, naloga, "Končano");
      assert.equal(s1.odlocitev, "nadaljuj");
      // isti padec drugič: sporočilo zahteva drug pristop, ne ponovitve
      const s2 = await obKoncuDelavca(podatki, naloga, "Končano");
      assert.equal(s2.odlocitev, "nadaljuj");
      assert.match(s2.odlocitev === "nadaljuj" ? s2.sporocilo : "", /ISTI PADEC/);
      assert.doesNotMatch(s1.odlocitev === "nadaljuj" ? s1.sporocilo : "", /ISTI PADEC/);
      await writeFile(path.join(delo, "program.js"), "console.log(1)", "utf8");
      const s3 = await obKoncuDelavca(podatki, naloga, "Končano");
      assert.equal(s3.odlocitev, "koncaj");
      assert.equal((await preberiProjekt(podatki, p.id))?.faza, "narejeno");
    });
  });

  it("pregled brez sprememb ne dobi privzetih meril (ne pade, ker ni nič zapisal)", async () => {
    await zMapama(async (podatki, delo) => {
      await writeFile(path.join(delo, "vsota.test.js"), "", "utf8");
      assert.equal((await odpriProjekt(podatki, "Preveri stanje mape in povej, kaj je v njej", { delovnaMapa: delo })).merila.length, 0);
      assert.equal((await odpriProjekt(podatki, "Zaženi teste v projektu", { delovnaMapa: delo })).merila.length, 1);
    });
  });

  it("projekt brez meril se konča z razlogom brez-meril (ni zelen dokaz); brez delovne mape ni neizmerljivih meril", async () => {
    await zMapama(async (podatki) => {
      assert.equal((await odpriProjekt(podatki, "Naredi index.html in zaženi teste", { potrdiTakoj: true })).merila.length, 0);
      const p = await odpriProjekt(podatki, "Preveri stanje", { potrdiTakoj: true });
      assert.equal(p.merila.length, 0);
      const s = await obKoncuDelavca(podatki, { id: "o-0000000000000000", projekt: p.id, odgovor: null }, "Pregledano.");
      assert.equal(s.odlocitev, "koncaj");
      const po = await preberiProjekt(podatki, p.id);
      assert.equal(po?.faza, "narejeno");
      assert.equal(po?.razlog, "brez-meril");
    });
  });
});

describe("Projekt: potrditev, popravek meril in pogled za kartico", () => {
  it("nepotrjena listina ne dobi naloge; popravek meril zamenja zgostitev; po potrditvi popravek ni več mogoč", async () => {
    await zMapama(async (podatki, delo) => {
      const p = await odpriProjekt(podatki, "Naredi index.html", { delovnaMapa: delo });
      const o = ustvariOrkestrator(podatki, { oceni: null, ucenje: null, klicModela: async () => ({ ok: true, besedilo: "ok", klici: [], usage: null, razlogKonca: "konec" }) });
      await assert.rejects(() => pripniNalogo(podatki, p.id, (cilj, projektId) => o.nova({ cilj, projekt: projektId })));
      assert.equal((await o.seznam()).length, 0, "naloga se ne ustvari pred potrditvijo");

      const popravljen = await nastaviMerila(podatki, p.id, [
        { vrsta: "datoteka", pot: "stran.html", minBajtov: 1 },
        { vrsta: "preizkus", ukaz: ["node", "--test"], parser: "tap" },
      ]);
      assert.deepEqual(popravljen.merila.map((m) => m.id), ["m1", "m2"]);
      assert.notEqual(popravljen.listina!.zgostitev, p.listina!.zgostitev);
      await assert.rejects(() => potrdiListino(podatki, p.id, p.listina!.zgostitev), "stara zgostitev ne potrdi popravljene listine");
      await assert.rejects(() => nastaviMerila(podatki, p.id, [{ vrsta: "preizkus", ukaz: ["node", "-e", "1"], parser: "koda-0" }]));
      await assert.rejects(() => nastaviMerila(podatki, p.id, [{ vrsta: "datoteka", pot: "../zunaj", minBajtov: 1 }]));

      await potrdiListino(podatki, p.id, popravljen.listina!.zgostitev);
      await assert.rejects(() => nastaviMerila(podatki, p.id, [{ vrsta: "datoteka", pot: "a.txt", minBajtov: 1 }]));
      await assert.rejects(() => potrdiListino(podatki, p.id, popravljen.listina!.zgostitev), "druga potrditev ne zažene znova");
    });
  });

  it("seznam za kartico: čaka listino, zastal brez žive naloge, zadnji padli izpis in zavrnitev", async () => {
    await zMapama(async (podatki, delo) => {
      const caka = await odpriProjekt(podatki, "Naredi index.html", { delovnaMapa: delo });
      const tece = await odpriProjekt(podatki, "Ustvari porocilo.txt", { delovnaMapa: delo, potrdiTakoj: true });
      const o = ustvariOrkestrator(podatki, { oceni: null, ucenje: null, klicModela: async () => ({ ok: true, besedilo: "ok", klici: [], usage: null, razlogKonca: "konec" }) });

      let seznam = await seznamProjektov(podatki, []);
      const jc = seznam.find((x) => x.id === caka.id)!;
      assert.equal(jc.faza, "cakam-listino");
      assert.equal(jc.cakaLastnika, true);
      assert.equal(jc.listina?.zgostitev, caka.listina!.zgostitev);
      assert.ok(jc.listina!.neBom.length > 0, "lastnik vidi, česa Lina ne bo naredila");
      assert.equal(jc.merila[0]!.opis, "index.html");
      // potrjen projekt brez žive naloge ne sme viseti kot »teče«
      assert.equal(seznam.find((x) => x.id === tece.id)!.zastal, true);

      const { naloga } = await pripniNalogo(podatki, tece.id, (cilj, projektId) => o.nova({ cilj, projekt: projektId }));
      await obKoncuDelavca(podatki, naloga, "Končano");
      seznam = await seznamProjektov(podatki, [{ id: naloga.id, faza: "tece" }]);
      const jt = seznam.find((x) => x.id === tece.id)!;
      assert.equal(jt.zastal, false);
      assert.equal(jt.merila[0]!.stanje, "padlo");
      assert.equal(jt.poskusi, 1);
      assert.match(jt.zadnjiPadec ?? "", /porocilo\.txt/);

      await zavrniListino(podatki, caka.id);
      const zavrnjen = (await seznamProjektov(podatki, [])).find((x) => x.id === caka.id)!;
      assert.equal(zavrnjen.faza, "ni-narejeno");
      assert.equal(zavrnjen.razlog, "listina");
      assert.equal(zavrnjen.cakaLastnika, false);
    });
  });
});

const lokalna = { address: "127.0.0.1", host: "127.0.0.1:8446", origin: "http://127.0.0.1:8446", fetchSite: "same-origin" };

describe("Projekt: ukazi kartice gredo skozi vrata lastnika", () => {

  it("brez gesla lokalni proces listine ne potrdi; okno lupine jo potrdi samo s pravo zgostitvijo in zažene nalogo", async () => {
    await zMapama(async (podatki, delo) => {
      const p = await odpriProjekt(podatki, "Naredi index.html", { delovnaMapa: delo });
      const token = await odpriLokalnoSejo(lokalna, podatki);
      for (const vrsta of ["projekt-potrdi", "projekt-zavrni", "projekt-merila", "projekt-nadaljuj"]) {
        await assert.rejects(
          ukazOrkestratorja(token, { vrsta, projekt: p.id, zgostitev: p.listina!.zgostitev, merila: [] }, podatki),
          (e: unknown) => e instanceof OrkestratorNapaka && e.koda === "geslo",
          vrsta,
        );
      }
      assert.equal((await preberiProjekt(podatki, p.id))?.faza, "cakam-listino");
      await assert.rejects(
        ukazOrkestratorja(token, { vrsta: "projekt-potrdi", projekt: p.id, zgostitev: "0".repeat(64) }, podatki, true),
        (e: unknown) => e instanceof OrkestratorNapaka && e.koda === "faza",
      );
      const st = await ukazOrkestratorja(token, { vrsta: "projekt-potrdi", projekt: p.id, zgostitev: p.listina!.zgostitev }, podatki, true);
      assert.equal(st.naloge.filter((n) => n.projekt === p.id).length, 1, "potrditev zažene natanko eno nalogo projekta");
      assert.ok(st.projekti.find((x) => x.id === p.id)?.listina?.potrjeno);
    });
  });

  it("nadaljevanje: zavrnjena listina in projekt z živo nalogo se ne nadaljujeta; ustavljen se vrne v delo z isto listino", async () => {
    await zMapama(async (podatki, delo) => {
      const zavrnjen = await odpriProjekt(podatki, "Naredi a.txt", { delovnaMapa: delo });
      await zavrniListino(podatki, zavrnjen.id);
      await assert.rejects(() => nadaljujProjekt(podatki, zavrnjen.id, []));

      const p = await odpriProjekt(podatki, "Naredi b.txt", { delovnaMapa: delo, potrdiTakoj: true });
      const o = ustvariOrkestrator(podatki, { oceni: null, ucenje: null, klicModela: async () => ({ ok: true, besedilo: "ok", klici: [], usage: null, razlogKonca: "konec" }) });
      const { naloga } = await pripniNalogo(podatki, p.id, (cilj, projektId) => o.nova({ cilj, projekt: projektId }));
      await assert.rejects(() => nadaljujProjekt(podatki, p.id, [{ id: naloga.id, faza: "tece" }]), "živa naloga: drugega zagona ni");

      await oznacNiNarejeno(podatki, p.id, "meja");
      const nazaj = await nadaljujProjekt(podatki, p.id, [{ id: naloga.id, faza: "ustavljeno" }]);
      assert.equal(nazaj.faza, "izvajam");
      assert.equal(nazaj.razlog, null);
      assert.equal(nazaj.listina?.zgostitev, p.listina!.zgostitev);
      // pozen konec stare naloge ne zapre projekta, ki ga že izvaja druga naloga
      await oznacNiNarejeno(podatki, p.id, "napaka", "o-ffffffffffffffff");
      assert.equal((await preberiProjekt(podatki, p.id))?.faza, "izvajam");
      await oznacNiNarejeno(podatki, p.id, "napaka", naloga.id);
      assert.equal((await preberiProjekt(podatki, p.id))?.faza, "ni-narejeno");
    });
  });

  it("»Nadaljuj«, ki prehiti zaprtje projekta ob koncu naloge: pozni konec stare naloge ga ne zapre, konec nove pa", async () => {
    await zMapama(async (podatki, delo) => {
      const p = await odpriProjekt(podatki, "Naredi c.txt", { delovnaMapa: delo, potrdiTakoj: true });
      const o = ustvariOrkestrator(podatki, { oceni: null, ucenje: null, klicModela: async () => ({ ok: true, besedilo: "ok", klici: [], usage: null, razlogKonca: "konec" }) });
      const pripni = async () => (await pripniNalogo(podatki, p.id, (cilj, projektId) => o.nova({ cilj, projekt: projektId }))).naloga;
      const stara = await pripni();
      // naloga ima na disku že končno stanje, projekt pa še ni zaprt
      await nadaljujProjekt(podatki, p.id, [{ id: stara.id, faza: "ustavljeno" }], { popravek: "Dodaj še naslov." });
      await o.ustavi(stara.id);
      const nova = await pripni();
      const s = (await preberiProjekt(podatki, p.id))!;
      assert.deepEqual([s.faza, s.nalogaOrkestratorja], ["izvajam", nova.id]);
      assert.ok(s.sporocilaLastnika.includes("Dodaj še naslov."));
      await o.ustavi(nova.id);
      assert.equal((await preberiProjekt(podatki, p.id))?.faza, "ni-narejeno");
      // projekt je zdaj zaprt: poznega konca ni več, zato konec iste naloge spet velja
      await nadaljujProjekt(podatki, p.id, [{ id: nova.id, faza: "napaka" }]);
      await oznacNiNarejeno(podatki, p.id, "napaka", nova.id);
      assert.equal((await preberiProjekt(podatki, p.id))?.faza, "ni-narejeno");
    });
  });

  it("»Nadaljuj« prehiti konec naloge, nova naloga pa se ne zažene: projekt se zapre z razlogom stare naloge, ne obstane v teku", async () => {
    await zMapama(async (podatki, delo) => {
      const o = ustvariOrkestrator(podatki, { oceni: null, ucenje: null, klicModela: async () => ({ ok: true, besedilo: "ok", klici: [], usage: null, razlogKonca: "konec" }) });
      const nov = async () => {
        const { id } = await odpriProjekt(podatki, "Naredi c.txt", { delovnaMapa: delo, potrdiTakoj: true });
        const stara = (await pripniNalogo(podatki, id, (cilj, projektId) => o.nova({ cilj, projekt: projektId }))).naloga.id;
        const prej = (await preberiProjekt(podatki, id))!;
        return { id, stara, prej, konec: () => oznacNiNarejeno(podatki, id, "ustavil", stara), stanje: async () => { const p = (await preberiProjekt(podatki, id))!; return [p.faza, p.razlog]; } };
      };
      // konec pride po povrnitvi
      const a = await nov();
      await nadaljujProjekt(podatki, a.id, [{ id: a.stara, faza: "ustavljeno" }]);
      await povrniNadaljevanje(podatki, a.prej);
      await a.konec();
      assert.deepEqual(await a.stanje(), ["ni-narejeno", "ustavil"], "konec po povrnitvi");
      // konec pride med zagonom, pred povrnitvijo
      const b = await nov();
      await nadaljujProjekt(podatki, b.id, [{ id: b.stara, faza: "ustavljeno" }]);
      await b.konec();
      assert.deepEqual(await b.stanje(), ["izvajam", null]);
      await povrniNadaljevanje(podatki, b.prej);
      assert.deepEqual(await b.stanje(), ["ni-narejeno", "ustavil"], "konec pred povrnitvijo");
      // samodejno nadaljevanje: enako
      const c = await nov();
      let zagonov = 0;
      const zazeni = async () => { zagonov++; await c.konec(); throw new Error("polno"); };
      assert.equal((await samodejnoNadaljuj(podatki, c.id, { naloge: async () => [{ id: c.stara, faza: "napaka", razlog: "napaka" }], dovoljeno: async () => true, zazeni, povej: async () => undefined })).nadaljuj, false);
      assert.equal(zagonov, 1);
      assert.deepEqual(await c.stanje(), ["ni-narejeno", "ustavil"], "samodejno nadaljevanje");
      // star prehiteni konec ne spremeni razloga ob poznejšem nadaljevanju, ki se ne zažene
      const d = await nov();
      await nadaljujProjekt(podatki, d.id, [{ id: d.stara, faza: "ustavljeno" }]);
      await d.konec();
      const zaprt = (await spremeniProjekt(podatki, d.id, (p) => ({ ...p, faza: "ni-narejeno", razlog: "meja" })))!;
      await nadaljujProjekt(podatki, d.id, [{ id: d.stara, faza: "ustavljeno" }]);
      await povrniNadaljevanje(podatki, zaprt);
      assert.deepEqual(await d.stanje(), ["ni-narejeno", "meja"], "star konec");
    });
  });

  it("popravek narejenega projekta prehiti pozni konec njegove naloge: projekt teče naprej, ob neuspelem zagonu ostane narejen", async () => {
    await zMapama(async (podatki, delo) => {
      const o = ustvariOrkestrator(podatki, { oceni: null, ucenje: null, klicModela: async () => ({ ok: true, besedilo: "ok", klici: [], usage: null, razlogKonca: "konec" }) });
      const { id } = await odpriProjekt(podatki, "Naredi c.txt", { delovnaMapa: delo, potrdiTakoj: true });
      const pripni = async () => (await pripniNalogo(podatki, id, (cilj, projektId) => o.nova({ cilj, projekt: projektId }))).naloga.id;
      const stanje = async () => { const p = (await preberiProjekt(podatki, id))!; return [p.faza, p.razlog]; };
      const stara = await pripni();
      const narejen = (await spremeniProjekt(podatki, id, (p) => ({ ...p, faza: "narejeno", razlog: null })))!;
      const popravek = () => nadaljujProjekt(podatki, id, [{ id: stara, faza: "koncano" }], { popravek: "Dodaj naslov." });
      await popravek();
      await oznacNiNarejeno(podatki, id, "napaka", stara);
      assert.deepEqual(await stanje(), ["izvajam", null], "pozni konec ne zapre popravka");
      await povrniNadaljevanje(podatki, narejen, "Dodaj naslov.");
      assert.deepEqual(await stanje(), ["narejeno", null], "zagon ni uspel: narejeno ostane narejeno");
      await popravek();
      await o.ustavi(stara);
      const nova = await pripni();
      assert.deepEqual([...(await stanje()), (await preberiProjekt(podatki, id))!.nalogaOrkestratorja], ["izvajam", null, nova]);
      await o.ustavi(nova);
      assert.equal((await stanje())[0], "ni-narejeno", "konec nove naloge projekt zapre");
    });
  });

  it("dve hkratni potrditvi iste listine zaženeta eno samo nalogo", async () => {
    await zMapama(async (podatki, delo) => {
      const p = await odpriProjekt(podatki, "Naredi index.html", { delovnaMapa: delo });
      const token = await odpriLokalnoSejo(lokalna, podatki);
      const u = { vrsta: "projekt-potrdi", projekt: p.id, zgostitev: p.listina!.zgostitev };
      const izidi = await Promise.allSettled([ukazOrkestratorja(token, u, podatki, true), ukazOrkestratorja(token, u, podatki, true), ukazOrkestratorja(token, { vrsta: "projekt-nadaljuj", projekt: p.id }, podatki, true)]);
      assert.equal(izidi.filter((x) => x.status === "fulfilled").length, 1);
      const { orkestrator } = await import("./orkestrator.server.ts");
      assert.equal((await orkestrator(podatki).seznam()).filter((n) => n.projekt === p.id).length, 1);
    });
  });

  it("nadaljevanje izmeri znova tudi že dokazana merila", async () => {
    await zMapama(async (podatki, delo) => {
      const p = await odpriProjekt(podatki, "Naredi a.txt in b.txt", { delovnaMapa: delo, potrdiTakoj: true });
      await writeFile(path.join(delo, "a.txt"), "a", "utf8");
      await obKoncuDelavca(podatki, { id: "o-0000000000000000", projekt: p.id, odgovor: null }, "x");
      assert.equal((await preberiProjekt(podatki, p.id))?.merila[0]?.stanje, "dokazano");
      await oznacNiNarejeno(podatki, p.id, "ustavil");
      const nazaj = await nadaljujProjekt(podatki, p.id, []);
      assert.ok(nazaj.merila.every((m) => m.stanje === "odprto" && m.dokazId === null));
    });
  });
});

describe("Brisanje seje projekta", () => {
  it("projekt izgine s seznama, zapis ostane v arhivu", async () => {
    await zMapama(async (podatki, delo) => {
      const p = await odpriProjekt(podatki, "Popravi preizkuse", { delovnaMapa: delo });
      const token = await odpriLokalnoSejo(lokalna, podatki);
      await ukazOrkestratorja(token, { vrsta: "projekt-izbrisi", projekt: p.id }, podatki, true);
      assert.equal(await preberiProjekt(podatki, p.id), null);
      assert.match(await readFile(path.join(podatki, "projekti", "arhiv", `${p.id}.json`), "utf8"), /Popravi preizkuse/);
    });
  });
});
