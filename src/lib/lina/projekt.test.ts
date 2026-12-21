import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { generacijaModela, oceniModel, vrstniRed, type Kandidat } from "./izbira-mozganov.ts";
import { ustvariOrkestrator } from "./orkestrator.server.ts";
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
      const o = ustvariOrkestrator(dir, {
        oceni: null,
        ucenje: null,
        klicModela: async (sporocila) => {
          // Blok projekta mora biti v prvem sporocilu
          assert.ok(sporocila[0]!.vloga === "uporabnik" && sporocila[0]!.besedilo.includes(`PROJEKT ${p.id}`));
          // V 2. krogu (po padlem preverjanju) ustvarimo zahtevano datoteko
          if (sporocila.some((m) => m.vloga === "uporabnik" && m.besedilo.includes("PREVERJANJE PROJEKTA"))) {
            await writeFile(path.join(dir, "index.html"), "<h1>Pozdrav</h1>", "utf8");
          }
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
      assert.equal(koncna.koraki, 2, "1. krog brez datoteke pade preverjanje, 2. krog z datoteko uspe");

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
