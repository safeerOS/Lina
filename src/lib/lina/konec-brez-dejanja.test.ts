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
import { nadaljujProjekt, obKoncuDelavca, odgovorVProjekt, odpriProjekt, povrniNadaljevanje, preberiProjekt, spremeniProjekt, type ZakljucekDelavca } from "./projekt.server.ts";

const NIC = { zunanji: false, lokalni: false };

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
  it("ustavljena naloga ni poslala: nadaljevanje mora", async () => {
    await vecNalog("Pošlji Ani račun", async (p) => {
      await p.ustavljena(LOKALNI);
      await p.nadaljuj();
      assert.equal(await p.konec(opravljeno(NIC)), "dejanje");
      assert.equal(await p.konec(opravljeno(NIC, false)), "NI POTRJENO");
      await p.nadaljuj("Ani je med stiki kot Ana Novak");
      assert.equal(await p.konec(opravljeno(NIC)), "dejanje", "podatek za ponovni poskus prvotnega narocila ne izbrise");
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
      assert.equal(await p.konec(opravljeno(NIC)), "dejanje", "dopolnilo med nalogo ne izrine popravka");
      assert.equal(await p.konec(opravljeno(ZUNANJI)), "opravljeno");
    });
  });
  it("popravek ostane narocilo kroga tudi po naslednjem nadaljevanju in dopolnilu", async () => {
    await vecNalog("Pošlji Ani račun", async (p) => {
      assert.equal(await p.konec(opravljeno(ZUNANJI)), "opravljeno");
      await p.nadaljuj("Pošlji ga še Borisu");
      await p.dopolni("Piši vljudno");
      assert.equal(await p.konec(opravljeno(NIC)), "dejanje", "dopolnilo med nalogo");
      await p.ustavljena(NIC);
      await p.nadaljuj("Piši kratko");
      assert.equal(await p.konec(opravljeno(NIC)), "dejanje", "nadaljevanje istega kroga");
      const x = (await preberiProjekt(p.podatki, p.id))!;
      assert.deepEqual([x.vKrogu, razlogNeveljavnegaProjekta(x, p.id)], [3, null]);
      for (const ucinki of [null, {}, { zunanji: 1, lokalni: false }]) assert.equal(razlogNeveljavnegaProjekta({ ...x, ucinki }, p.id), "ucinki");
      for (const vKrogu of [0, 1.5, "1", null]) assert.equal(razlogNeveljavnegaProjekta({ ...x, vKrogu }, p.id), "vKrogu");
    });
    // dolgo narocilo je razdeljeno na kose; skupaj so eno sporocilo, sicer bi »ne pošiljaj« v drugem kosu preklical prvega
    assert.deepEqual(narocilaKroga({ ciljLastnika: "a", sporocilaLastnika: ["b", "c", "d"], nadaljevanj: 1 }), ["a b", "c", "d"]);
  });
  it("dopolnilo med nalogo: novo dejanje steje, »ne pošiljaj« ga umakne", async () => {
    await vecNalog("Preglej račun", async (p) => {
      await p.dopolni("Pošlji ga še Ani");
      assert.equal(await p.konec(opravljeno(NIC)), "dejanje");
      await p.dopolni("Ne pošiljaj še");
      assert.equal(await p.konec(opravljeno(NIC)), "opravljeno", "Lina ne sili v dejanje, ki ga je lastnik preklical");
    });
  });
  it("zapis starejse razlicice brez podatka o ucinkih: posiljanja ne zahteva znova", async () => {
    await vecNalog("Pošlji Ani račun", async (p) => {
      await spremeniProjekt(p.podatki, p.id, (x) => ({ ...x, faza: "ni-narejeno", razlog: "meja" }));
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
    const { izid } = await konec("Send Ana a message that I am late", { ucinki: NIC }, "Sent.");
    assert.match(izid.odlocitev === "koncaj" ? izid.porocilo : "", /^NOT CONFIRMED: .*\n\nSent\.$/s);
  });

  for (const [cilj, ucinki, uspeh] of [
    ["Pošlji Ani sporočilo, da zamujam", { zunanji: true, lokalni: false }, true],
    ["Pošlji Ani sporočilo, da zamujam", { zunanji: false, lokalni: true }, false],
    ["Nastavi budilko na 7", { zunanji: false, lokalni: true }, true],
    ["Nastavi budilko na 7", NIC, false],
    ["Povzemi ta dokument", NIC, true],
    ["Pošlji Ani sporočilo, da zamujam", undefined, true], // klicatelj brez podatka o učinkih: brez presoje
  ] as const)
    it(`»${cilj}«, učinki ${JSON.stringify(ucinki)}: ${uspeh ? "opravljeno" : "nepotrjeno"}`, async () => {
      const { izid, projekt } = await konec(cilj, { izjava: { izid: "opravljeno" }, ...(ucinki ? { ucinki } : {}) });
      assert.deepEqual([izid.odlocitev === "koncaj" && izid.razlog, projekt.faza], uspeh ? ["dosezeno", "narejeno"] : ["neuspeh", "ni-narejeno"]);
      if (uspeh) assert.equal(izid.odlocitev === "koncaj" && izid.porocilo, "Poslano.");
    });

  it("izpolnjena merila dokažejo datoteko, ne pošiljanja; dokazi ostanejo", async () => {
    const cilj = "Naredi porocilo.txt in ga pošlji Ani";
    const { izid, projekt } = await konec(cilj, { izjava: { izid: "opravljeno" }, ucinki: { zunanji: false, lokalni: true } }, "Poslano.", "porocilo.txt");
    assert.match(izid.odlocitev === "koncaj" ? izid.porocilo : "", /^NI POTRJENO/);
    assert.ok(projekt.merila.length > 0 && projekt.merila.every((m) => m.stanje === "dokazano"));
    assert.ok(namenCilja("Shrani zapiske v porocilo.txt").lokalno, "naročilo hoče učinek na računalniku");
    const drugi = await konec("Shrani zapiske v porocilo.txt", { izjava: { izid: "opravljeno" }, ucinki: NIC }, "Narejeno.", "porocilo.txt");
    assert.equal(drugi.projekt.faza, "narejeno", "merilo samo dokaže učinek na računalniku");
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
