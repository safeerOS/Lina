import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { generacijaModela, oceniModel, vrstniRed, type Kandidat } from "./izbira-mozganov.ts";
import { IzvajalecOrkestrator } from "./izvajalec-orkestrator.server.ts";
import { ustvariOrkestrator, type KlicModela, type OdvisnostiOrkestratorja } from "./orkestrator.server.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { sejeIzStanja } from "./seje.ts";
import {
  razcleniDokazPreizkusa,
  razvrstiNamero,
  nejasnoDelo,
  ciljIzUkazaZagona,
  sestaviKontekstProjekta,
  zgostitevListine,
} from "./projekt.ts";
import {
  izpeljiIzCilja,
  kontekstZaModel,
  obKoncuDelavca,
  odgovorVProjekt,
  odpriProjekt,
  potrdiListino,
  preberiProjekt,
  pripniNalogo,
  samodejnoNadaljuj,
  seznamProjektov,
  sporociloIzida,
  zapisiProjekt,
} from "./projekt.server.ts";

describe("Izbira najboljšega modela (Gemini 4+ pred Gemini 3)", () => {
  it("oceni Gemini 4 vodilne modele z mocjo 4 in jih uvrsti pred Gemini 3", () => {
    assert.deepEqual(oceniModel("gemini", "gemini-4-neon"), { moc: 4, cena: 4 });
    assert.deepEqual(oceniModel("gemini", "gemini-4-hydrogen"), { moc: 4, cena: 4 });
    assert.deepEqual(oceniModel("gemini", "gemini-4-flash"), { moc: 3, cena: 2 });
    assert.deepEqual(oceniModel("gemini", "gemini-3.8-flash"), { moc: 2, cena: 1 });
    assert.equal(generacijaModela("gemini-4-neon"), 4);
    assert.equal(generacijaModela("gemini-3.8-flash"), 3.8);

    const kandidati: Kandidat[] = [
      { provider: "gemini", model: "gemini-3.8-flash" },
      { provider: "gemini", model: "gemini-3.1-pro" },
      { provider: "gemini", model: "gemini-4-neon" },
    ];
    const red = vrstniRed("zahtevno", kandidati);
    assert.equal(red[0]!.model, "gemini-4-neon");
    assert.equal(red[1]!.model, "gemini-3.1-pro");
    assert.equal(red[2]!.model, "gemini-3.8-flash");
  });
});

describe("Plast Projekt: razvrstitev namere in parserji dokazov", () => {
  it("razvrstiNamero loči potrditev, delo in pogovor", () => {
    assert.equal(razvrstiNamero("da"), "potrditev");
    assert.equal(razvrstiNamero("Naredi mi Python skripto za izračun DDV s pytest testi"), "delo");
    assert.equal(razvrstiNamero("Popravi napako v Kotlin projektu"), "delo");
    assert.equal(razvrstiNamero("Kaj pomeni read-only v Slacku?"), "pogovor");
    assert.equal(razvrstiNamero("Preglej kodo na https://github.com/safeerOS/Lina"), "pogovor");
  });

  it("razcleniDokazPreizkusa podpira TAP, pytest, Gradle in koda-0", () => {
    assert.equal(razcleniDokazPreizkusa("tap", "# tests 5\n# pass 5\n# fail 0", 0).uspeh, true);
    assert.equal(razcleniDokazPreizkusa("tap", "# tests 5\n# pass 4\n# fail 1", 1).uspeh, false);
    assert.equal(razcleniDokazPreizkusa("pytest", "===== 12 passed in 0.41s =====", 0).uspeh, true);
    assert.equal(razcleniDokazPreizkusa("pytest", "1 failed, 11 passed", 1).uspeh, false);
    assert.equal(razcleniDokazPreizkusa("gradle", "> Task :app:test\nBUILD SUCCESSFUL in 4s", 0).uspeh, true);
    assert.equal(razcleniDokazPreizkusa("gradle", "BUILD FAILED in 2s", 1).uspeh, false);
    assert.equal(razcleniDokazPreizkusa("koda-0", "ok", 0).uspeh, true);
    assert.equal(razcleniDokazPreizkusa("koda-0", "err", 2).uspeh, false);
  });
});

describe("Plast Projekt: podpis, listina, merila, dokazi in vez z orkestratorjem", () => {
  it("podpise Projekt na disku, zavrne ponarejanje in potrdi listino samo s pravo zgostitvijo", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-proj-"));
    try {
      const p = await odpriProjekt(dir, "Naredi index.html stran brez objave", { delovnaMapa: dir });
      assert.equal(p.faza, "cakam-listino");
      assert.ok(p.listina);
      assert.equal(p.listina.zgostitev, zgostitevListine(p.id, p.listina, p.merila));

      await assert.rejects(() => potrdiListino(dir, p.id, "0".repeat(64)));
      const potrjen = await potrdiListino(dir, p.id, p.listina.zgostitev);
      assert.equal(potrjen.faza, "izvajam");
      assert.ok(potrjen.listina?.potrjeno);

      // Ponarejanje na disku se zavrne
      const pot = path.join(dir, "projekti", `${p.id}.json`);
      const surovo = await readFile(pot, "utf8");
      await writeFile(pot, surovo.replace("Naredi index.html", "Ponarejen cilj"), "utf8");
      assert.equal(await preberiProjekt(dir, p.id), null);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("orkestrator ne razglasi narejeno brez dokaza; ob padlem merilu nadaljuje, ob uspehu zapre Projekt", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-proj-ork-"));
    try {
      const p = await odpriProjekt(dir, "Ustvari datoteko index.html z naslovom Pozdrav", {
        delovnaMapa: dir,
        potrdiTakoj: true,
      });
      let zapisano = false;
      const pisi: OrodjeOrkestratorja = { razred: "pisanje", potrditev: false, definicija: { ime: "pisi_x", opis: "pisi_x", parametri: { type: "object", properties: {} } }, izvedi: async () => {
        await writeFile(path.join(dir, "index.html"), "<h1>Pozdrav</h1>", "utf8");
        zapisano = true;
        return { ok: true, rezultat: "zapisano" };
      } };
      const o = ustvariOrkestrator(dir, {
        oceni: null,
        ucenje: null,
        orodja: [pisi],
        klicModela: async (sporocila) => {
          // Blok projekta mora biti v prvem sporocilu
          assert.ok(sporocila[0]!.vloga === "uporabnik" && sporocila[0]!.besedilo.includes(`PROJEKT ${p.id}`));
          // V 2. krogu (po padlem preverjanju) orodje ustvari zahtevano datoteko; datoteka brez orodja ni Linin dokaz (pregled celote 23. 12. 2026)
          if (!zapisano && sporocila.some((m) => m.vloga === "uporabnik" && m.besedilo.includes("PREVERJANJE PROJEKTA")))
            return { ok: true, besedilo: "", klici: [{ id: "x", ime: "pisi_x", argumenti: {} }], usage: null, razlogKonca: "orodje" };
          return { ok: true, besedilo: "Stran je pripravljena.", klici: [], usage: null, razlogKonca: "konec" };
        },
      });

      const { naloga } = await pripniNalogo(dir, p.id, (cilj, projektId) =>
        o.nova({ cilj, projekt: projektId, enojnaPotrditev: true }),
      );
      // Druga ziva naloga za isti projekt se zavrne
      await assert.rejects(() => o.nova({ cilj: "duplikat", projekt: p.id }));

      const kontekst = await kontekstZaModel(dir, naloga);
      assert.ok(kontekst && kontekst.includes("index.html"));
      assert.ok(sestaviKontekstProjekta((await preberiProjekt(dir, p.id))!).includes("MERILA"));

      const koncna = await o.teci(naloga.id);
      assert.equal(koncna.faza, "koncano");
      assert.equal(koncna.razlog, "dosezeno");
      assert.equal(koncna.koraki, 3, "1. krog brez datoteke pade preverjanje, v 2. orodje zapiše datoteko, 3. uspe");

      const pPo = await preberiProjekt(dir, p.id);
      assert.equal(pPo?.faza, "narejeno");
      assert.equal(pPo?.merila[0]?.stanje, "dokazano");
      assert.ok(pPo?.dokazi.some((d) => !d.uspeh), "neuspel dokaz ostane v seznamu");
      assert.ok(pPo?.dokazi.some((d) => d.uspeh && d.sha256), "uspel dokaz ima SHA-256");

      // Nov projekt sprejme dodatno sporocilo lastnika
      const p2 = await odpriProjekt(dir, "Naredi skripto", { delovnaMapa: dir, potrdiTakoj: true });
      const p2pos = await odgovorVProjekt(dir, p2.id, "Dodaj se izpis datuma.");
      assert.deepEqual(p2pos?.sporocilaLastnika, ["Dodaj se izpis datuma."]);

      // Neuspel poskus v prazni mapi ob izcrpanih poskusih vrne ni-narejeno
      const p3 = await odpriProjekt(dir, "Ustvari manjkajoco.txt", { delovnaMapa: dir, potrdiTakoj: true });
      const { naloga: n3 } = await pripniNalogo(dir, p3.id, (cilj, projektId) => o.nova({ cilj, projekt: projektId }));
      const s1 = await obKoncuDelavca(dir, n3, "Končano");
      assert.equal(s1.odlocitev, "nadaljuj");
      const s2 = await obKoncuDelavca(dir, n3, "Končano");
      assert.equal(s2.odlocitev, "nadaljuj");
      const s3 = await obKoncuDelavca(dir, n3, "Končano");
      assert.equal(s3.odlocitev, "koncaj");
      assert.equal(s3.razlog, "neuspeh");
      assert.equal((await preberiProjekt(dir, p3.id))?.faza, "ni-narejeno");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("D4: cilj za Android/Gradle ne dobi samodejnega merila ./gradlew test (ne obsoja projekta)", () => {
    const m = izpeljiIzCilja("Popravi android aplikacijo in zazeni preizkuse");
    assert.equal(m.some((x) => x.preverjanje.vrsta === "preizkus" && (x.preverjanje as { ukaz?: string[] }).ukaz?.[0] === "./gradlew"), false);
  });

  it("A1: ukaz »zazeni nalogo:« je delo; nejasno sporočilo dobi ponudbo, vprašanje in jasna naloga ne", () => {
    assert.equal(razvrstiNamero("zazeni nalogo: popravi test v mapi x"), "delo");
    assert.equal(ciljIzUkazaZagona("Zazeni nalogo: popravi test"), "popravi test");
    assert.equal(nejasnoDelo("Lahko bi popravil napako v programu za klice, ker je pocasen"), false); // ni prosnje v ukazni obliki
    assert.equal(nejasnoDelo("Mislim, da bi bilo dobro, da popravi napako v aplikaciji za klice"), true);
    assert.equal(nejasnoDelo("Kaj je razlika med projektom in aplikacijo"), false);
    assert.equal(nejasnoDelo("Popravi napako v programu"), false); // to je ze jasna naloga (delo), ne nejasno
  });
});

describe("Merila datotek: vhod in cela pot", () => {
  const poti = (merila: ReturnType<typeof izpeljiIzCilja>) => merila.flatMap((m) => (m.preverjanje.vrsta === "datoteka" ? [m.preverjanje.pot] : []));

  it("T-2: neprazna obstojeca datoteka je vhod in ni merilo; izhod in sprememba sta", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-proj-t2-"));
    const delo = await mkdtemp(path.join(tmpdir(), "lina-proj-t2-delo-"));
    try {
      await mkdir(path.join(delo, "vhod"));
      await writeFile(path.join(delo, "vhod", "NALOGA.md"), "naredi x");
      await writeFile(path.join(delo, "PRAZNA.md"), "");
      const p = await odpriProjekt(dir, "Preberi vhod/NALOGA.md in zapiši PREDLOGI.md ter PRAZNA.md", { delovnaMapa: delo });
      assert.deepEqual(poti(p.merila), ["PREDLOGI.md", "PRAZNA.md"]);
      assert.ok(p.merila.some((m) => m.vrsta === "sprememba"));
      assert.equal(new Set(p.merila.map((m) => m.id)).size, p.merila.length, "id meril so enolicni");
    } finally {
      for (const m of [dir, delo]) await rm(m, { recursive: true, force: true });
    }
  });

  it("T-2: »zapiši« brez izhodne datoteke je odgovor, ne sprememba; »uredi« obstojeco datoteko je sprememba", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-proj-t2b-"));
    const delo = await mkdtemp(path.join(tmpdir(), "lina-proj-t2b-delo-"));
    try {
      await writeFile(path.join(delo, "NALOGA.md"), "naredi x");
      const vrste = async (cilj: string) => (await odpriProjekt(dir, cilj, { delovnaMapa: delo })).merila.map((m) => m.vrsta);
      assert.deepEqual(await vrste("Preglej mapo in zapiši povzetek, kaj je notri"), []);
      assert.deepEqual(await vrste("Preberi NALOGA.md in zapiši mi, kaj predlagaš"), []);
      for (const c of ["Zapiši povzetek v NALOGA.md", "Shrani rezultat v NALOGA.md.", "Zapiši vse kar veš v NALOGA.md", "Shrani seznam ali povzetek v NALOGA.md", "Zapiši v NALOGA.md kaj manjka", "Shrani v datoteko NALOGA.md", "Shrani to v NALOGA.md", "Zapiši to v datoteko NALOGA.md", "Save it to the file NALOGA.md", "Zapiši povzetek na kratko v datoteko NALOGA.md", "Preglej mapo, nato zapiši NALOGA.md", "Save the summary to NALOGA.md"]) assert.deepEqual(await vrste(c), ["sprememba"], c);
      for (const c of ["Zapiši mi, kaj piše v NALOGA.md", "Zapiši mi kaj piše v NALOGA.md", "Zapiši mi ali je rok v NALOGA.md", "Zapiši mi na kratko kaj piše v NALOGA.md", "Zapiši mi prosim kaj piše v NALOGA.md", "Zapiši na zaslon kaj piše v NALOGA.md", "Save me a note on what is in NALOGA.md", "Zapiši mi kateri koraki so v NALOGA.md", "Save me what is in NALOGA.md"]) assert.deepEqual(await vrste(c), [], c);
      assert.deepEqual(await vrste("Zapiši povzetek. Podatki so v NALOGA.md"), []);
      assert.deepEqual(await vrste("Preglej NALOGA.md"), []);
      assert.deepEqual(await vrste("Uredi NALOGA.md"), ["sprememba"]);
      assert.deepEqual(await vrste("Uredi seznam po abecedi in mi ga povej"), []);
    } finally {
      for (const m of [dir, delo]) await rm(m, { recursive: true, force: true });
    }
  });

  it("T-3: podmapa ostane v poti, pot v domu je relativna na delovno mapo, pot zunaj nje in URL nista merili", () => {
    const pot = path.join(homedir(), "Lina-naloge");
    const v = (cilj: string) => poti(izpeljiIzCilja(cilj, { pot }));
    assert.deepEqual(v("Zapiši ~/Lina-naloge/lina-izboljsave/PREDLOGI.md"), ["lina-izboljsave/PREDLOGI.md"]);
    assert.deepEqual(v(`Zapiši ${pot}/izboljšave/poročilo.md.`), ["izboljšave/poročilo.md"]);
    assert.deepEqual(v("Popravi src/app.ts, ./src/app.ts in (index.html)"), ["src/app.ts", "index.html"]);
    const zacetek = performance.now();
    assert.deepEqual(v("š".repeat(4000)), []);
    assert.ok(performance.now() - zacetek < 1500, "dolga beseda brez datoteke ne sme zadrzati streznika");
    assert.deepEqual(v("Zapiši /etc/x.txt, ~/drugje/y.md in ../z.md"), []);
    assert.deepEqual(v("Preglej https://example.com/docs/README.md in zapiši izid.md"), ["izid.md"]);
  });
});

describe("D2: sočasni zapisi istega projekta", () => {
  it("20 vzporednih zapisov dobi različne naraščajoče verzije, projekt ostane berljiv", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-proj-d2-"));
    try {
      const p = await odpriProjekt(dir, "Naredi index.html stran brez objave", { delovnaMapa: dir });
      const rez = await Promise.all(Array.from({ length: 20 }, (_, i) => zapisiProjekt(dir, { ...p, razlog: (["listina", "meja", "ustavil", "ni-dokaza", "napaka"] as const)[i % 5] })));
      const verzije = rez.map((r) => r.verzija);
      assert.equal(new Set(verzije).size, 20, "vsak zapis ima svojo verzijo");
      assert.deepEqual(verzije, [...verzije].sort((a, b) => a - b), "verzije si sledijo v vrstnem redu zapisov");
      const bran = await preberiProjekt(dir, p.id);
      assert.ok(bran, "projekt ostane berljiv");
      assert.equal(bran.verzija, Math.max(...verzije));
      assert.equal(bran.razlog, "napaka", "zadnji zapis (i=19) v vrsti zmaga, ne naključni");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("T-11: izjava delavca ob koncu naloge (zakljuci_nalogo)", () => {
  type Korak = string | [string, Record<string, unknown>];
  const izjavi = (izid: string, ostalo?: string[]): Korak => ["zakljuci_nalogo", { izid, ...(ostalo ? { ostalo } : {}) }];
  const beri: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "beri_x", opis: "beri_x", parametri: { type: "object", properties: {} } }, izvedi: async () => ({ ok: true, rezultat: "vsebina" }) };

  /** Naloga projekta s scenarijem modela (niz = končni odgovor, par = klic orodja; po koncu scenarija ponavlja zadnji odgovor). */
  async function potek(scenarij: Korak[], m: { cilj?: string; brezProjekta?: boolean; pred?: (delo: string) => Promise<void>; dod?: OdvisnostiOrkestratorja; odobrenNacrt?: boolean } = {}) {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-izjava-"));
    const delo = await mkdtemp(path.join(tmpdir(), "lina-izjava-delo-"));
    try {
      await m.pred?.(delo);
      const vhodi: string[] = [];
      const orodja: string[][] = [];
      const ucenje: string[] = [];
      let i = 0;
      const klicModela: KlicModela = async (sporocila, defs) => {
        vhodi.push(sporocila.map((x) => (x.vloga === "uporabnik" ? x.besedilo : "")).join("\n"));
        orodja.push(defs.map((d) => d.ime));
        const k = scenarij[Math.min(i++, scenarij.length - 1)]!;
        return typeof k === "string"
          ? { ok: true, besedilo: k, klici: [], usage: null, razlogKonca: "konec" }
          : { ok: true, besedilo: "", klici: [{ id: "x", ime: k[0], argumenti: k[1] }], usage: null, razlogKonca: "orodje" };
      };
      const o = ustvariOrkestrator(dir, {
        oceni: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000, orodja: [beri], klicModela,
        ucenje: { predKorakom: async () => [], poKoraku: async () => ({ razumevanje: "ok", opomba: "" }), poNalogi: async (x: { izid: string }) => void ucenje.push(x.izid) } as unknown as NonNullable<OdvisnostiOrkestratorja["ucenje"]>,
        ...m.dod,
      });
      const izvor = { naprava: "tel-1", zahteva: "z".repeat(24) };
      const p = m.brezProjekta ? null : await odpriProjekt(dir, m.cilj ?? "Preglej mapo in povej, kaj je v njej", { delovnaMapa: delo, potrdiTakoj: true });
      const n = p
        ? (await pripniNalogo(dir, p.id, (cilj, projekt) => o.nova({ cilj, projekt, izvor, enojnaPotrditev: true, ...(m.odobrenNacrt ? { odobrenNacrt: true } : {}) }))).naloga
        : await o.nova({ cilj: "Kaj je v mapi?" });
      const s = await o.teci(n.id);
      const projekt = p ? await preberiProjekt(dir, p.id) : null;
      // izvajalec telefona bere z rednim registrom: stanje z orodjem tega preizkusa (beri_x, pisi_x) bi upraviceno zavrnil
      const samoIzjave = scenarij.every((k) => typeof k === "string" || k[0] === "zakljuci_nalogo");
      const telefon = p && s.faza === "koncano" && samoIzjave ? await new Promise<{ ok?: boolean; besedilo?: string }>((r, napaka) => {
        const drzi = setTimeout(() => napaka(new Error("telefon ni dobil izida")), 10_000); // drzi tudi proces, dokler izid ne pride
        void new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 5 }).obnovi(izvor.zahteva, izvor.naprava, (d) => {
          if (d.vrsta !== "izid") return;
          clearTimeout(drzi);
          r(d as { ok?: boolean; besedilo?: string });
        });
      }) : null;
      const seja = p ? sejeIzStanja({ naloge: [{ ...s, projekt: p.id, nepreverjeno: false, potrditev: null, odlozene: [], primerCaka: false }], projekti: await seznamProjektov(dir, [s]) } as unknown as Parameters<typeof sejeIzStanja>[0])[0] : null;
      let zagnano = 0;
      const samo = p ? await samodejnoNadaljuj(dir, p.id, { naloge: async () => [s], dovoljeno: async () => true, zazeni: async () => void zagnano++, povej: async () => undefined }) : null;
      return { s, projekt, telefon, seja, ucenje, vhodi, orodja, samo, zagnano };
    } finally {
      for (const x of [dir, delo]) await rm(x, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  }

  it("brez meril, »delno« dvakrat: eno nadaljevanje, nato ni narejeno (projekt, telefon, seja, učenje, obvestilo)", async () => {
    const r = await potek([izjavi("delno", ["preizkus ni pognan"]), "Večina je narejena.", izjavi("delno", ["preizkus ni pognan"]), "Preizkusa ne morem pognati."]);
    assert.equal(r.s.koraki, 4);
    assert.match(r.vhodi[2]!, /ni v celoti opravljena/);
    assert.deepEqual([r.s.faza, r.s.razlog], ["koncano", "neuspeh"]);
    assert.deepEqual([r.projekt?.faza, r.projekt?.razlog], ["ni-narejeno", "delno"]);
    assert.equal(r.telefon?.ok, false);
    assert.match(r.telefon?.besedilo ?? "", /preizkus ni pognan/);
    assert.deepEqual([r.seja?.stanje, r.seja?.odlocitev], ["caka", "nadaljuj"]);
    assert.deepEqual(r.ucenje, ["nepopolno"]);
    assert.match(sporociloIzida(r.s, false), /^NI V CELOTI NAREJENO/);
    assert.deepEqual([r.samo?.nadaljuj, r.zagnano], [false, 0], "po enem nadaljevanju odloči lastnik, brez samodejnih novih nalog");
  });

  it("»opravljeno« brez meril: narejeno brez strojnega dokaza, brez dodatnega kroga", async () => {
    const r = await potek([izjavi("opravljeno"), "V mapi je ena datoteka."]);
    assert.equal(r.s.koraki, 2);
    assert.deepEqual([r.s.razlog, r.projekt?.faza, r.projekt?.razlog, r.telefon?.ok, r.seja?.stanje], ["dosezeno", "narejeno", "brez-meril", true, "narejeno"]);
    assert.deepEqual(r.ucenje, ["uspeh"]);
    assert.equal(r.s.odgovor, "V mapi je ena datoteka.");
  });

  it("brez izjave: natanko ena prošnja, nato konec brez uspeha v učenju; poročilo se ne izgubi in ne podvoji", async () => {
    for (const drugi of ["[KONEC]", "Poročilo."]) {
      const r = await potek(["Poročilo.", drugi]);
      assert.equal(r.s.koraki, 2);
      assert.match(r.vhodi[1]!, /zakljuci_nalogo/);
      assert.deepEqual([r.s.faza, r.s.razlog, r.projekt?.faza, r.projekt?.razlog], ["koncano", null, "narejeno", "brez-meril"]);
      assert.equal(r.s.odgovor, "Poročilo.");
      assert.deepEqual(r.ucenje, ["nepopolno"]);
      assert.deepEqual([r.telefon?.ok, r.seja?.stanje], [true, "narejeno"], "kot doslej: končano brez strojnega dokaza");
    }
    const r = await potek(["Poročilo.", izjavi("opravljeno"), "[KONEC]"]);
    assert.deepEqual([r.s.koraki, r.s.razlog, r.s.odgovor], [3, "dosezeno", "Poročilo."]);
  });

  it("krajši popravek poročila po prošnji za izjavo se ne izgubi", async () => {
    const r = await potek(["Vse tri datoteke so pregledane.", "Popravek: ena ni."]);
    assert.equal(r.s.odgovor, "Vse tri datoteke so pregledane.\n\nPopravek: ena ni.");
  });

  it("»delno«, po nadaljevanju brez nove izjave: ena prošnja, nato ostane »delno«", async () => {
    const r = await potek([izjavi("ni_opravljeno"), "Ne gre."]);
    assert.equal(r.s.koraki, 4, "izjava, odgovor + nadaljevanje, odgovor + prošnja, odgovor");
    assert.deepEqual([r.projekt?.faza, r.projekt?.razlog, r.telefon?.ok], ["ni-narejeno", "delno", false]);
  });

  it("poročilo ob dokončni meji porabe: brez prošnje, naloga se ne konča kot ustavljena", async () => {
    let ura = Date.now();
    const r = await potek(["Poročilo."], { dod: { zdaj: () => (ura += 1e11) } });
    assert.deepEqual([r.s.koraki, r.s.faza, r.s.razlog, r.projekt?.faza, r.s.odgovor], [1, "koncano", null, "narejeno", "Poročilo."]);
  });

  it("»[KONEC]« po dodatnem delu ne uveljavi starega poročila brez opozorila", async () => {
    const r = await potek(["Vse uspešno.", ["beri_x", {}], "[KONEC]"]);
    assert.match(r.s.odgovor ?? "", /^Vse uspešno\.\n\nOpozorilo: /);
  });

  it("neuspela izjava razveljavi prejšnjo »opravljeno«", async () => {
    const r = await potek([izjavi("opravljeno"), ["zakljuci_nalogo", { izid: "vse" }], "Poročilo.", "[KONEC]"]);
    assert.deepEqual([r.s.koraki, r.s.razlog, r.projekt?.razlog], [4, null, "brez-meril"]);
  });

  it("ponavljanje izjave brez dela se ustavi; izjava v novem krogu ni ponovitev (tudi s praznim »ostalo«)", async () => {
    const zanka = await potek([izjavi("opravljeno")]);
    assert.deepEqual([zanka.s.faza, zanka.s.razlog], ["ustavljeno", "ponovitev"]);
    // padlo merilo: vsak od treh poskusov znova izjavi isto; naloga se konca po merilih, ne kot ponovitev
    const i = izjavi("opravljeno", []);
    const r = await potek([i, i, "A.", i, i, "B.", i, i, "C."], { cilj: "Ustvari manjka.txt" });
    assert.deepEqual([r.s.faza, r.s.razlog, r.projekt?.razlog], ["koncano", "neuspeh", "ni-dokaza"]);
  });

  it("klic drugega orodja izjavo razveljavi", async () => {
    const r = await potek([izjavi("opravljeno"), ["beri_x", {}], "Poročilo."]);
    assert.deepEqual([r.s.koraki, r.s.razlog], [4, null]);
  });

  it("z merili: »opravljeno« ne nadomesti padlega merila; »delno« prevlada nad izpolnjenimi", async () => {
    const padlo = await potek([izjavi("opravljeno"), "Datoteka je zapisana."], { cilj: "Ustvari manjka.txt" });
    assert.deepEqual([padlo.s.razlog, padlo.projekt?.faza, padlo.projekt?.razlog], ["neuspeh", "ni-narejeno", "ni-dokaza"]);
    const delno = await potek([izjavi("delno", ["vsebina"]), "Prazna je.", izjavi("delno", ["vsebina"]), "Prazna je."], { cilj: "Ustvari je.txt", pred: (d) => writeFile(path.join(d, "je.txt"), "x").then(() => undefined) });
    assert.deepEqual([delno.s.razlog, delno.projekt?.faza, delno.projekt?.razlog], ["neuspeh", "ni-narejeno", "delno"]);
  });

  it("izjava ni nezaupan podatek: varen korak po njej z odobrenim načrtom teče brez vprašanja", async () => {
    let zapisov = 0;
    const pisi: OrodjeOrkestratorja = { razred: "pisanje", potrditev: true, definicija: { ime: "pisi_x", opis: "pisi_x", parametri: { type: "object", properties: {} } }, izvedi: async () => { zapisov++; return { ok: true, rezultat: "ok" }; } };
    const r = await potek([izjavi("delno"), "Manjka zapis.", ["pisi_x", {}], izjavi("opravljeno"), "Zapisano."], { odobrenNacrt: true, dod: { orodja: [pisi] } });
    assert.equal(zapisov, 1);
    assert.deepEqual([r.s.faza, r.s.razlog], ["koncano", "dosezeno"]);
  });

  it("vprašanje brez projekta: orodja ne vidi in ne dobi dodatnega kroga; v vitkem načinu ga projekt ima", async () => {
    const r = await potek(["Ena datoteka."], { brezProjekta: true });
    assert.equal(r.s.koraki, 1);
    assert.ok(!r.orodja[0]!.includes("zakljuci_nalogo"));
    const v = await potek([izjavi("opravljeno"), "Ena datoteka."], { dod: { jedroOrodij: [] } });
    assert.ok(v.orodja[0]!.includes("zakljuci_nalogo"));
    assert.deepEqual([v.s.koraki, v.s.razlog], [2, "dosezeno"]);
  });
});
