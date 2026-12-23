/**
 * 0.2.64: naloga ne javi »opravljeno« za dejanje, ki ga ni izvedlo nobeno orodje (»Poslano.« brez posiljanja). Pravilo o naročilu je v
 * namen-cilja.ts, učinke naloge izmeri dnevnik-dejanj.ts; tu je preizkušen konec projekta (projekt.server.ts obKoncuDelavca).
 */
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { namenCilja } from "./namen-cilja.ts";
import { narocilaKroga, razlogNeveljavnegaProjekta } from "./projekt.ts";
import { nadaljujProjekt, nastaviKorake, nastaviMerila, obKoncuDelavca, odgovorVProjekt, odpriProjekt, potrdiListino, povrniNadaljevanje, preberiProjekt, spremeniProjekt, zapomniKonecNaloge, type ZakljucekDelavca } from "./projekt.server.ts";

const NIC = { zunanji: false, lokalni: false };
const NIC_POSLANO = "\n\n(Poslala, objavila ali plačala nisem ničesar.)";

async function konec(cilj: string, zakljucek: ZakljucekDelavca, odgovor = "Poslano.", datoteka?: string) {
  const mapi = await Promise.all(["lina-konec-", "lina-konec-delo-"].map((x) => mkdtemp(path.join(tmpdir(), x))));
  const [podatki, delo] = mapi as [string, string];
  try {
    if (datoteka) await writeFile(path.join(delo, datoteka), "vsebina", "utf8");
    const p = await odpriProjekt(podatki, cilj, { delovnaMapa: delo, potrdiTakoj: true, jezik: cilj.startsWith("Send") ? "en" : "sl" });
    const izid = await obKoncuDelavca(podatki, { id: "o-0000000000000000", projekt: p.id, odgovor: null }, odgovor, zakljucek);
    return { izid, projekt: (await preberiProjekt(podatki, p.id))! };
  } finally {
    for (const m of mapi) await rm(m, { recursive: true, force: true });
  }
}

/** Vec nalog istega projekta: `ucinki` je, kar je pustila naloga, ki se je koncala (orkestrator jih ob vsakem koncu zapise v projekt). */
async function vecNalog<T>(cilj: string, delo: (p: { konec(z: ZakljucekDelavca): Promise<string>; ustavljena(u: typeof NIC): Promise<void>; nadaljuj(popravek?: string): Promise<void>; dopolni(b: string): Promise<void>; id: string; podatki: string }) => Promise<T>): Promise<T> {
  const mapi = await Promise.all(["lina-vec-", "lina-vec-delo-"].map((x) => mkdtemp(path.join(tmpdir(), x))));
  const [podatki, mapa] = mapi as [string, string];
  try {
    const { id } = await odpriProjekt(podatki, cilj, { delovnaMapa: mapa, potrdiTakoj: true });
    const zapisi = (u: typeof NIC, vec: object = {}) => spremeniProjekt(podatki, id, (p) => ({ ...p, ...vec, ucinki: { zunanji: u.zunanji || !!p.ucinki?.zunanji, lokalni: u.lokalni || !!p.ucinki?.lokalni } }));
    return await delo({
      id, podatki,
      konec: async (z) => {
        const izid = await obKoncuDelavca(podatki, { id: "o-0000000000000000", projekt: id, odgovor: null }, "Poslano.", z);
        if (izid.odlocitev === "nadaljuj") return izid.prosnja ?? "nadaljuj";
        await zapisi(z.ucinki ?? NIC);
        return izid.razlog === "dosezeno" ? "opravljeno" : izid.porocilo.split(":")[0]!;
      },
      ustavljena: async (u) => void (await zapisi(u, { faza: "ni-narejeno", razlog: "meja" })),
      nadaljuj: async (popravek) => void (await nadaljujProjekt(podatki, id, [], popravek ? { popravek } : {})),
      dopolni: async (b) => void (await odgovorVProjekt(podatki, id, b)),
    });
  } finally {
    for (const m of mapi) await rm(m, { recursive: true, force: true });
  }
}
const ZUNANJI = { zunanji: true, lokalni: false }, LOKALNI = { zunanji: false, lokalni: true };
const opravljeno = (ucinki: typeof NIC, smeIzvesti = true): ZakljucekDelavca => ({ izjava: { izid: "opravljeno" }, ucinki, smeIzvesti });

describe("nadaljevanje projekta: kar je ze poslano, se ne zahteva znova", () => {
  it("ustavljena naloga je ze poslala: nadaljevanje brez posiljanja je opravljeno", async () => {
    await vecNalog("Pošlji Ani račun", async (p) => {
      await p.ustavljena(ZUNANJI);
      await p.nadaljuj();
      assert.equal(await p.konec(opravljeno(NIC)), "opravljeno");
    });
  });
  it("dve razlicni dejanji navzven, uspelo eno: opomba s stevilom; ce je navzven kaj storila ze prejsnja naloga, stevila ni", async () => {
    const eno: ZakljucekDelavca = { izjava: { izid: "opravljeno" }, ucinki: { ...ZUNANJI, klicev: 1 } };
    for (const [prej, opomba] of [[NIC, "\n\n(Naročena dejanja navzven: 2, z orodjem uspela: 1.)"], [ZUNANJI, ""]] as const) await vecNalog("Pošlji Ani račun in pokliči Miho", async (p) => {
      await p.ustavljena(prej);
      await p.nadaljuj();
      const izid = await obKoncuDelavca(p.podatki, { id: "o-0000000000000000", projekt: p.id, odgovor: null }, "Urejeno.", eno);
      assert.equal(izid.odlocitev === "koncaj" && izid.porocilo, `Urejeno.${opomba}`);
    });
  });
  it("ustavljena naloga ni poslala: nadaljevanje brez prosnje, NI POTRJENO", async () => {
    await vecNalog("Pošlji Ani račun", async (p) => {
      await p.ustavljena(LOKALNI);
      await p.nadaljuj();
      assert.equal(await p.konec(opravljeno(NIC)), "NI POTRJENO");
      await p.nadaljuj("Ani je med stiki kot Ana Novak");
      assert.equal(await p.konec(opravljeno(NIC)), "NI POTRJENO", "podatek za ponovni poskus prvotnega narocila ne izbrise");
      assert.equal(await p.konec(opravljeno(ZUNANJI)), "opravljeno");
    });
  });
  it("popravek po opravljeni nalogi: presoja se samo novo narocilo", async () => {
    await vecNalog("Pošlji Ani račun", async (p) => {
      assert.equal(await p.konec(opravljeno(ZUNANJI)), "opravljeno");
      await p.nadaljuj("V računu popravi datum");
      assert.equal(await p.konec(opravljeno(LOKALNI)), "opravljeno", "racuna ne posilja znova");
      await p.nadaljuj("Pošlji ga še Borisu");
      assert.equal(await p.konec(opravljeno(NIC)), "dejanje", "staro posiljanje ne dokaze novega");
      await p.dopolni("In shrani kopijo v mapo Računi");
      assert.equal(await p.konec(opravljeno(NIC)), "NI POTRJENO", "dopolnilo med nalogo ne izrine popravka, prosnje pa ni vec");
      await p.nadaljuj();
      assert.equal(await p.konec(opravljeno(ZUNANJI)), "opravljeno");
    });
  });
  it("popravek ostane narocilo kroga tudi po naslednjem nadaljevanju in dopolnilu", async () => {
    await vecNalog("Pošlji Ani račun", async (p) => {
      assert.equal(await p.konec(opravljeno(ZUNANJI)), "opravljeno");
      await p.nadaljuj("Pošlji ga še Borisu");
      await p.dopolni("Piši vljudno");
      assert.equal(await p.konec(opravljeno(NIC)), "NI POTRJENO", "dopolnilo med nalogo: narocilo ostane, prosnje ni");
      await p.nadaljuj("Piši kratko");
      assert.equal(await p.konec(opravljeno(NIC)), "NI POTRJENO", "nadaljevanje istega kroga");
      const x = (await preberiProjekt(p.podatki, p.id))!;
      assert.deepEqual([x.vKrogu, razlogNeveljavnegaProjekta(x, p.id)], [3, null]);
      for (const ucinki of [null, {}, { zunanji: 1, lokalni: false }]) assert.equal(razlogNeveljavnegaProjekta({ ...x, ucinki }, p.id), "ucinki");
      for (const vKrogu of [0, 1.5, "1", null]) assert.equal(razlogNeveljavnegaProjekta({ ...x, vKrogu }, p.id), "vKrogu");
    });
    // dolgo narocilo je razdeljeno na kose; skupaj so eno sporocilo, sicer bi »ne pošiljaj« v drugem kosu preklical prvega
    assert.deepEqual(narocilaKroga({ ciljLastnika: "a", sporocilaLastnika: ["b", "c", "d"], nadaljevanj: 1 }), ["a b", "c", "d"]);
  });
  it("dopolnilo med nalogo: novo dejanje steje, »ne pošiljaj« ga umakne; prosnje ni po nobenem, tudi po »da« ne", async () => {
    for (const [cilj, dopolnila, izid] of [
      ["Preglej račun", ["Pošlji ga še Ani"], "NI POTRJENO"], ["Preglej račun", ["Pošlji ga še Ani", "Ne pošiljaj še"], "opravljeno"], ["Pošlji Ani račun", ["Da"], "NI POTRJENO"],
    ] as const) await vecNalog(cilj, async (p) => {
      for (const d of dopolnila) await p.dopolni(d);
      assert.equal(await p.konec(opravljeno(NIC)), izid, dopolnila.join(", "));
    });
  });
  it("prosnjo dobi samo prva naloga kroga, NI POTRJENO ostane; nov krog jo spet dovoli", async () => {
    await vecNalog("Pošlji Ani račun", async (p) => {
      assert.equal(await p.konec(opravljeno(NIC)), "dejanje");
      await zapomniKonecNaloge(p.podatki, p.id, { ucinki: NIC, odgovori: [], neznani: ["pisi_x"] });
      await p.ustavljena(NIC);
      for (const popravek of [undefined, "Ani je med stiki kot Ana Novak", "Da"]) {
        await p.nadaljuj(popravek);
        assert.equal((await preberiProjekt(p.podatki, p.id))!.brezOpomina, true, popravek);
        assert.equal(await p.konec(opravljeno(NIC)), "NI POTRJENO", popravek);
      }
      await p.nadaljuj();
      assert.equal(await p.konec(opravljeno(ZUNANJI)), "opravljeno");
      const prej = (await preberiProjekt(p.podatki, p.id))!;
      await p.nadaljuj("Pošlji ga še Borisu");
      assert.equal(await p.konec(opravljeno(NIC)), "dejanje", "nov krog");
      assert.equal((await povrniNadaljevanje(p.podatki, prej, "Pošlji ga še Borisu"))!.brezOpomina, true, "nadaljevanje se ni zagnalo");
      for (const x of [null, 1, "true"]) assert.equal(razlogNeveljavnegaProjekta({ ...prej, brezOpomina: x }, p.id), "brezOpomina");
    });
  });
  it("popravek po koncu v istem krogu, kar koli lastnik napise: brez prosnje", async () => {
    for (const popravek of ["Hvala", "Pošlji", "Pošlji še Mihi", "Sem že sam", "Sem ji že poslal", "Raje jutri", "Pošlji naslednji teden", "Ne pošiljaj", "Počakaj", "Already did", "Send it next week", "Popravi datum v računu", "Samo osnutek"])
      await vecNalog("Pošlji Ani račun", async (p) => {
        await p.ustavljena(NIC);
        await p.nadaljuj(popravek);
        assert.notEqual(await p.konec(opravljeno(NIC)), "dejanje", popravek);
      });
  });
  it("lastnik je pred potrditvijo uredil korake ali merila: tudi to je njegova beseda, prosnje ni", async () => {
    for (const kaj of ["koraki", "merila"]) {
      const mapi = await Promise.all(["lina-uredi-", "lina-uredi-delo-"].map((x) => mkdtemp(path.join(tmpdir(), x))));
      const [podatki, delo] = mapi as [string, string];
      try {
        await writeFile(path.join(delo, "a.txt"), "a", "utf8");
        const p = await odpriProjekt(podatki, "Pošlji Ani račun", { delovnaMapa: delo });
        const u = kaj === "koraki" ? await nastaviKorake(podatki, p.id, [{ id: p.koraki[0]!.id, besedilo: "Samo pripravi osnutek" }]) : await nastaviMerila(podatki, p.id, [{ vrsta: "datoteka", pot: "a.txt", minBajtov: 1 }]);
        await potrdiListino(podatki, p.id, u.listina!.zgostitev);
        const izid = await obKoncuDelavca(podatki, { id: "o-0000000000000000", projekt: p.id, odgovor: null }, "Poslano.", opravljeno(NIC));
        assert.match(izid.odlocitev === "koncaj" ? izid.porocilo : izid.sporocilo, /^NI POTRJENO/, kaj);
      } finally {
        for (const m of mapi) await rm(m, { recursive: true, force: true });
      }
    }
  });
  it("zapis starejse razlicice brez podatka o ucinkih: posiljanja ne zahteva znova", async () => {
    await vecNalog("Pošlji Ani račun", async (p) => {
      await spremeniProjekt(p.podatki, p.id, (x) => ({ ...x, ucinki: undefined, faza: "ni-narejeno", razlog: "meja" }));
      await p.nadaljuj();
      assert.equal(await p.konec(opravljeno(NIC)), "opravljeno");
    });
  });
  it("nadaljevanje, ki se ni zagnalo, vrne prejsnji podatek o ucinkih", async () => {
    await vecNalog("Pošlji Ani račun", async (p) => {
      assert.equal(await p.konec(opravljeno(ZUNANJI)), "opravljeno");
      const prej = (await preberiProjekt(p.podatki, p.id))!;
      await p.nadaljuj("Pošlji ga še Borisu");
      assert.deepEqual((await preberiProjekt(p.podatki, p.id))!.ucinki, NIC);
      const potem = (await povrniNadaljevanje(p.podatki, prej, "Pošlji ga še Borisu"))!;
      assert.deepEqual([potem.ucinki, potem.vKrogu, potem.sporocilaLastnika], [ZUNANJI, undefined, []]);
    });
  });
});

describe("konec naloge brez naročenega dejanja", () => {
  it("prvič dobi delavec še en krog, da dejanje izvede", async () => {
    const { izid, projekt } = await konec("Pošlji Ani sporočilo, da zamujam", { ucinki: NIC, smeIzvesti: true });
    assert.equal(izid.odlocitev, "nadaljuj");
    assert.equal(izid.odlocitev === "nadaljuj" && izid.prosnja, "dejanje");
    assert.match(izid.odlocitev === "nadaljuj" ? izid.sporocilo : "", /ni uspelo nobeno orodje.*zakljuci_nalogo/s);
    assert.equal(projekt.faza, "izvajam");
  });

  it("nato se konča kot nepotrjena, z odgovorom modela in brez samodejnega nadaljevanja", async () => {
    const { izid, projekt } = await konec("Pošlji Ani sporočilo, da zamujam", { ucinki: NIC, smeIzvesti: false });
    assert.deepEqual([izid.odlocitev, izid.odlocitev === "koncaj" && izid.razlog], ["koncaj", "neuspeh"]);
    assert.match(izid.odlocitev === "koncaj" ? izid.porocilo : "", /^NI POTRJENO: .*\n\nPoslano\.$/s);
    assert.deepEqual([projekt.faza, projekt.razlog, projekt.koraki.at(-1)?.stanje], ["ni-narejeno", "delno", "padel"]);
  });

  it("angleško naročilo dobi angleško poročilo", async () => {
    const { izid } = await konec("Send Ana the invoice", { ucinki: NIC }, "Sent.");
    assert.match(izid.odlocitev === "koncaj" ? izid.porocilo : "", /^NOT CONFIRMED: .*\n\nSent\.$/s);
  });

  it("naročilo s številko, časovno besedo ali neznanim ukazom ni jasno dejanje: brez prošnje, lažni »poslano« dobi resnično opombo", async () => {
    for (const [cilj, odgovor, opomba] of [
      ["Nastavi budilko na 7", "Poslano.", "(Samo besedilo: ničesar nisem shranila, poslala ali nastavila.)"], ["Uredi račun in ga pošlji Ani", "Poslano.", "(Samo besedilo: ničesar nisem shranila, poslala ali nastavila.)"],
      ["Send Ana a message that I am late", "Sent.", "(Text only: nothing was saved, sent or set.)"],
    ] as const) {
      const { izid } = await konec(cilj, { izjava: { izid: "opravljeno" }, ucinki: NIC, smeIzvesti: true }, odgovor);
      assert.equal(izid.odlocitev === "koncaj" && izid.porocilo, `${odgovor}\n\n${opomba}`, cilj);
    }
  });

  for (const [cilj, ucinki, uspeh] of [
    ["Pošlji Ani sporočilo, da zamujam", { zunanji: true, lokalni: false }, true],
    ["Pošlji Ani sporočilo, da zamujam", { zunanji: false, lokalni: true }, false],
    ["Vklopi temni način", { zunanji: false, lokalni: true }, true],
    ["Vklopi temni način", NIC, false],
    ["Povzemi ta dokument", NIC, true],
    ["Pošlji Ani sporočilo, da zamujam", undefined, true], // klicatelj brez podatka o učinkih: brez presoje
  ] as const)
    it(`»${cilj}«, učinki ${JSON.stringify(ucinki)}: ${uspeh ? "opravljeno" : "nepotrjeno"}`, async () => {
      const { izid, projekt } = await konec(cilj, { izjava: { izid: "opravljeno" }, ...(ucinki ? { ucinki } : {}) });
      assert.deepEqual([izid.odlocitev === "koncaj" && izid.razlog, projekt.faza], uspeh ? ["dosezeno", "narejeno"] : ["neuspeh", "ni-narejeno"]);
      if (uspeh) assert.equal(izid.odlocitev === "koncaj" && izid.porocilo, ucinki && !ucinki.zunanji ? `Poslano.${NIC_POSLANO}` : "Poslano.", "nalogo je opravila, »Poslano.« pa ni res");
    });

  it("izpolnjena merila dokažejo datoteko, ne pošiljanja; dokazi ostanejo", async () => {
    const cilj = "Shrani povzetek v porocilo.txt in ga pošlji Ani";
    const { izid, projekt } = await konec(cilj, { izjava: { izid: "opravljeno" }, ucinki: { zunanji: false, lokalni: true } }, "Poslano.", "porocilo.txt");
    assert.match(izid.odlocitev === "koncaj" ? izid.porocilo : "", /^NI POTRJENO/);
    assert.ok(projekt.merila.length > 0 && projekt.merila.every((m) => m.stanje === "dokazano"));
    assert.ok(namenCilja("Shrani zapiske v porocilo.txt").lokalno, "naročilo hoče učinek na računalniku");
    // pregled celote 23. 12. 2026: merilo dokaže samo datoteko, ki jo je zapisalo orodje naloge (prej je zadoščala katera koli)
    for (const [ucinki, faza] of [[LOKALNI, "narejeno"], [NIC, "izvajam"]] as const) {
      const drugi = await konec("Shrani zapiske v porocilo.txt", { izjava: { izid: "opravljeno" }, ucinki }, "Narejeno.", "porocilo.txt");
      assert.equal(drugi.projekt.faza, faza);
    }
  });

  it("lažno »poslano« dobi resnično opombo ob vsakem koncu projekta: delno, izpolnjena merila, manjkajoč zapis", async () => {
    const porocilo = async (...a: Parameters<typeof konec>) => { const { izid } = await konec(...a); return izid.odlocitev === "koncaj" ? izid.porocilo : izid.sporocilo; };
    const POSLANO = "Račun sem poslala Ani.", LOKALNO = { zunanji: false, lokalni: true };
    assert.equal(await porocilo("Preglej račun in ga uredi", { izjava: { izid: "delno", ostalo: ["datum"] }, ucinki: LOKALNO }, POSLANO), `NI V CELOTI NAREJENO. Manjka: datum\n\n${POSLANO}${NIC_POSLANO}`);
    const merila = await porocilo("Shrani zapiske v porocilo.txt", { izjava: { izid: "opravljeno" }, ucinki: LOKALNO }, POSLANO, "porocilo.txt");
    assert.ok(merila.startsWith(`${POSLANO}${NIC_POSLANO}\n\nPreverjena merila projekta`), merila);
    assert.match(await porocilo("Vklopi temni način",{ izjava: { izid: "opravljeno" }, ucinki: NIC }, POSLANO), /^NI POTRJENO: [^\n]+\n\nRačun sem poslala Ani\.\n\n\(Poslala, objavila ali plačala nisem ničesar\.\)$/);
    assert.equal(await porocilo("Preglej račun in ga uredi", { izjava: { izid: "opravljeno" }, ucinki: { zunanji: true, lokalni: true } }, POSLANO), POSLANO, "poslano je bilo");
  });

  it("izjava »ni opravljeno« ostane, kot je: brez dodatnega kroga za dejanje", async () => {
    const { izid } = await konec("Pošlji Ani sporočilo, da zamujam", { izjava: { izid: "ni_opravljeno", ostalo: ["Ani ni med stiki"] }, ucinki: NIC, smeIzvesti: true }, "Ani ni med stiki.");
    assert.match(izid.odlocitev === "koncaj" ? izid.porocilo : "", /^NI NAREJENO\. Manjka: Ani ni med stiki/);
  });

  it("nejasno naročilo brez učinka dobi resnično opombo, z učinkom ne", async () => {
    const brez = await konec("Ponudba za novo stranko", { izjava: { izid: "opravljeno" }, ucinki: NIC }, "Spoštovani …");
    assert.equal(brez.izid.odlocitev === "koncaj" && brez.izid.porocilo, "Spoštovani …\n\n(Samo besedilo: ničesar nisem shranila, poslala ali nastavila.)");
    const z = await konec("Ponudba za novo stranko", { izjava: { izid: "opravljeno" }, ucinki: { zunanji: false, lokalni: true } }, "Spoštovani …");
    assert.equal(z.izid.odlocitev === "koncaj" && z.izid.porocilo, "Spoštovani …");
  });
});

describe("datoteka, ki jo shrani lastnik, ni dokaz Lininega dela", () => {
  const CILJ = "Popravi skripto kopija.sh";
  type Projekti = Parameters<Parameters<typeof vecNalog>[1]>[0];
  const faza = async (p: Projekti) => { const x = (await preberiProjekt(p.podatki, p.id))!; return [x.faza, x.razlog]; };
  const lastnikShrani = async (p: Projekti) => writeFile(path.join((await preberiProjekt(p.podatki, p.id))!.delovnaMapa!, "zapiski.txt"), "moje", "utf8");
  /** Delavec poskusi trikrat (meja poskusov), vsakič brez novega dejanja. */
  const trikrat = async (p: Projekti, z: ZakljucekDelavca) => { for (let i = 0; i < 3 && (await preberiProjekt(p.podatki, p.id))!.faza === "izvajam"; i++) await p.konec(z); };

  for (const [ime, z] of [["model trdi, da je popravil", opravljeno(NIC)], ["model pošteno pove, da ni mogel", { ucinki: NIC }]] as const) {
    it(`nov projekt, ${ime}: ni narejeno`, () => vecNalog(CILJ, async (p) => {
      await lastnikShrani(p);
      await trikrat(p, z);
      assert.deepEqual(await faza(p), ["ni-narejeno", "ni-dokaza"]);
      assert.match((await preberiProjekt(p.podatki, p.id))!.dokazi.at(-1)!.izpis, /orodje .* ni spremenilo/);
    }));
  }
  it("model izjavi »ni opravljeno«: pove, kaj manjka, brez ponavljanja in brez merila, ki ga je izpolnil lastnik", () => vecNalog(CILJ, async (p) => {
    await lastnikShrani(p);
    assert.equal(await p.konec({ izjava: { izid: "ni_opravljeno", ostalo: ["skripte ni"] }, ucinki: NIC }), "NI NAREJENO. Manjka");
    assert.deepEqual(await faza(p), ["ni-narejeno", "delno"]);
    assert.ok((await preberiProjekt(p.podatki, p.id))!.merila.some((m) => m.vrsta === "sprememba" && m.stanje === "padlo"));
  }));
  it("ustavljen projekt, tudi iz 0.2.63 (brez podatka o učinkih): nadaljevanje brez dejanja ni narejeno", async () => {
    for (const ucinki of [undefined, NIC]) await vecNalog(CILJ, async (p) => {
      await spremeniProjekt(p.podatki, p.id, (x) => ({ ...x, faza: "ni-narejeno", razlog: "meja", ucinki }));
      await lastnikShrani(p);
      await p.nadaljuj();
      await trikrat(p, opravljeno(NIC));
      assert.deepEqual(await faza(p), ["ni-narejeno", "ni-dokaza"], JSON.stringify(ucinki));
    });
  });
  it("Linina sprememba je dokaz: ta naloga, prejšnja naloga istega kroga in zunanji izvajalec, ki učinkov ne šteje", async () => {
    for (const z of [opravljeno(LOKALNI), { izjava: { izid: "opravljeno" } } as ZakljucekDelavca]) await vecNalog(CILJ, async (p) => {
      await lastnikShrani(p);
      assert.equal(await p.konec(z), "opravljeno");
    });
    for (const ucinki of [undefined, NIC]) await vecNalog(CILJ, async (p) => {
      await spremeniProjekt(p.podatki, p.id, (x) => ({ ...x, ucinki }));
      await lastnikShrani(p);
      await zapomniKonecNaloge(p.podatki, p.id, { ucinki: LOKALNI, odgovori: [], neznani: [] });
      await spremeniProjekt(p.podatki, p.id, (x) => ({ ...x, faza: "ni-narejeno", razlog: "meja" }));
      await p.nadaljuj();
      assert.equal(await p.konec(opravljeno(NIC)), "opravljeno", JSON.stringify(ucinki));
    });
  });
  it("popravek po opravljenem delu: pošiljanje in branje nove datoteke ne zahtevata, popravljanje jo", async () => {
    for (const [popravek, ucinki, prav] of [["Pošlji jo še Ani", ZUNANJI, true], ["Preveri, ali skripta deluje", NIC, true], ["Popravi še komentar na vrhu", NIC, false], ["Popravi še komentar na vrhu", LOKALNI, true], ["Zbrihtaj še komentar na vrhu", NIC, false]] as const) await vecNalog(CILJ, async (p) => {
      await lastnikShrani(p);
      assert.equal(await p.konec(opravljeno(LOKALNI)), "opravljeno");
      await p.nadaljuj(popravek);
      await trikrat(p, opravljeno(ucinki));
      assert.equal((await faza(p))[0], prav ? "narejeno" : "ni-narejeno", popravek);
    });
  });
  it("nenarejen projekt s popravkom »Preveri, ali deluje« ne postane narejen zaradi lastnikove datoteke", () => vecNalog(CILJ, async (p) => {
    await p.ustavljena(NIC);
    await lastnikShrani(p);
    await p.nadaljuj("Preveri, ali skripta deluje");
    await trikrat(p, opravljeno(NIC));
    assert.equal((await faza(p))[0], "ni-narejeno");
  }));
});
