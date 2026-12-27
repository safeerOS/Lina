/**
 * Lokalni ukazi (OpenSky): ukaz lastnika se razbere brez modela. Celoten stavek ali nic; vpis in oznaka sta dobesedna.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LokalniUkazi, razberiLokalniUkaz, varenZaGlas } from "./lokalni-ukazi.ts";

describe("razberiLokalniUkaz", () => {
  it("drsenje sl in en, s kolicino, malo in vljudnostjo", () => {
    assert.deepEqual(razberiLokalniUkaz("pomakni dol"), { vrsta: "drsi", dy: 600 });
    assert.deepEqual(razberiLokalniUkaz("Lina, prosim pomakni navzgor."), { vrsta: "drsi", dy: -600 });
    assert.deepEqual(razberiLokalniUkaz("pomakni dol malo"), { vrsta: "drsi", dy: 200 });
    assert.deepEqual(razberiLokalniUkaz("drsi gor 400"), { vrsta: "drsi", dy: -400 });
    assert.deepEqual(razberiLokalniUkaz("scroll down a bit"), { vrsta: "drsi", dy: 200 });
    assert.deepEqual(razberiLokalniUkaz("scroll up 400"), { vrsta: "drsi", dy: -400 });
    assert.equal(razberiLokalniUkaz("scroll down 9999"), null, "nad 3000 ni lokalni ukaz");
  });

  it("bliznjice brskalnika in besedila (primary = ctrl na Linuxu)", () => {
    const tipke = (s: string) => { const u = razberiLokalniUkaz(s); return u?.vrsta === "tipke" ? u.tipke : null; };
    assert.equal(tipke("nov zavihek"), "ctrl+t");
    assert.equal(tipke("next tab"), "ctrl+Tab");
    assert.equal(tipke("prejšnji zavihek"), "ctrl+shift+Tab");
    assert.equal(tipke("zavihek 3"), "ctrl+3");
    assert.equal(tipke("povečaj stran"), "ctrl+plus");
    assert.equal(razberiLokalniUkaz("povečaj"), null);
    assert.equal(razberiLokalniUkaz("Krepko!"), null);
    assert.equal(tipke("zoom out"), "ctrl+minus");
    assert.equal(tipke("ponastavi povecavo"), "ctrl+0");
    assert.equal(tipke("najdi na strani"), "ctrl+f");
    assert.equal(tipke("naslovna vrstica"), "ctrl+l");
    assert.equal(tipke("pojdi nazaj"), "alt+Left");
    assert.equal(razberiLokalniUkaz("nazaj"), null, "samostojna beseda v klepetu ni ukaz");
    assert.equal(razberiLokalniUkaz("razveljavi"), null);
    assert.equal(tipke("go forward"), "alt+Right");
    assert.equal(tipke("odebeli izbrano"), "ctrl+b");
    assert.equal(tipke("italicize the selection"), "ctrl+i");
    assert.equal(tipke("izberi vse"), "ctrl+a");
    assert.equal(tipke("na vrh"), "ctrl+Home");
    assert.equal(tipke("stran dol"), "Next");
    assert.equal(tipke("press the left arrow key"), "Left");
    assert.equal(tipke("pritisni ctrl+shift+t"), "ctrl+shift+t");
    assert.equal(tipke("press primary+a"), "ctrl+a");
    assert.equal(tipke("pritisni enter"), "Return");
  });

  it("neveljavne tipke in zanikanje niso lokalni ukaz (gre modelu)", () => {
    assert.equal(razberiLokalniUkaz("pritisni ctrl++a"), null);
    assert.equal(razberiLokalniUkaz("press ctrl+alt+delete+backspace+x+y"), null);
    assert.equal(razberiLokalniUkaz("pritisni ctrl+alt+delete"), null, "ctrl+alt ni lokalni ukaz");
    assert.equal(razberiLokalniUkaz("pritisni ctrl+alt+f2"), null);
    assert.equal(razberiLokalniUkaz("ne pomakni dol"), null);
    assert.equal(razberiLokalniUkaz("pomakni dol in klikni na gumb"), null);
    assert.equal(razberiLokalniUkaz("kaj je novega"), null);
  });

  it("klik, dvoklik, desni klik na kazalcu", () => {
    assert.deepEqual(razberiLokalniUkaz("klikni"), { vrsta: "klik", gumb: 1, krat: 1 });
    assert.deepEqual(razberiLokalniUkaz("dvoklik"), { vrsta: "klik", gumb: 1, krat: 2 });
    assert.deepEqual(razberiLokalniUkaz("double click"), { vrsta: "klik", gumb: 1, krat: 2 });
    assert.deepEqual(razberiLokalniUkaz("desni klik"), { vrsta: "klik", gumb: 3, krat: 1 });
  });

  it("vpis in oznaka sta dobesedna (tudi ce zvenita kot ukaz)", () => {
    assert.deepEqual(razberiLokalniUkaz("vpiši: Pomakni dol, prosim!"), { vrsta: "vpisi", besedilo: "Pomakni dol, prosim!" });
    assert.deepEqual(razberiLokalniUkaz('type "Hello, world!"'), { vrsta: "vpisi", besedilo: "Hello, world!" });
    assert.deepEqual(razberiLokalniUkaz("oznaka: Poglej tu"), { vrsta: "oznaka", besedilo: "Poglej tu" });
    assert.equal(razberiLokalniUkaz("vpiši:    "), null);
  });

  it("navaden klepet ni vpis: napiši ..., type of ..., vec vrstic, predolgo", () => {
    assert.equal(razberiLokalniUkaz("napiši mi pesem o morju"), null);
    assert.equal(razberiLokalniUkaz("Napiši mi e-pošto za sestanek"), null);
    assert.equal(razberiLokalniUkaz("type of cable should I buy?"), null);
    assert.equal(razberiLokalniUkaz("vpiši kaj o tem"), null, "brez dvopicja ali narekovajev ni vpis");
    assert.equal(razberiLokalniUkaz("vpiši: ls\nrm -rf ~"), null, "nova vrstica bi v terminalu izvedla ukaz");
    assert.equal(razberiLokalniUkaz("vpiši: ls\rrm -rf ~"), null, "\\r je v xdotool Return: v terminalu izvede ukaz");
    for (const z of ["\t", "\u0000", "\u001b", "\u007f", "\u2028", "\u2029"]) assert.equal(razberiLokalniUkaz(`vpiši: a${z}b`), null, JSON.stringify(z));
    assert.equal(razberiLokalniUkaz('vpiši "a\rb"'), null, "tudi v narekovajih");
    assert.equal(razberiLokalniUkaz("vpiši: " + "a".repeat(301)), null);
  });

  it("odpri aplikacijo ali standardno mapo; neznano ime ni lokalni ukaz", () => {
    assert.deepEqual(razberiLokalniUkaz("odpri prenose"), { vrsta: "odpri", kaj: "prenosi" });
    assert.deepEqual(razberiLokalniUkaz("open downloads"), { vrsta: "odpri", kaj: "prenosi" });
    assert.deepEqual(razberiLokalniUkaz("odpri mapo dokumenti"), { vrsta: "odpri", kaj: "dokumenti" });
    assert.deepEqual(razberiLokalniUkaz("odpri brskalnik"), { vrsta: "odpri", kaj: "brskalnik" });
    assert.deepEqual(razberiLokalniUkaz("open the calculator app"), { vrsta: "odpri", kaj: "kalkulator" });
    assert.equal(razberiLokalniUkaz("odpri moj bancni racun"), null);
  });

  it("stevilke, klikni N, pokazi na", () => {
    assert.deepEqual(razberiLokalniUkaz("pokaži številke"), { vrsta: "stevilke" });
    assert.deepEqual(razberiLokalniUkaz("show numbers"), { vrsta: "stevilke" });
    assert.deepEqual(razberiLokalniUkaz("klikni 3"), { vrsta: "klikni_st", st: 3 });
    assert.deepEqual(razberiLokalniUkaz("click number 12"), { vrsta: "klikni_st", st: 12 });
    assert.equal(razberiLokalniUkaz("klikni 0"), null);
    assert.equal(razberiLokalniUkaz("klikni 1000"), null);
    assert.deepEqual(razberiLokalniUkaz("pokaži na gumb Shrani"), { vrsta: "pokazi", ime: "gumb shrani" });
    assert.deepEqual(razberiLokalniUkaz("point to the Save button"), { vrsta: "pokazi", ime: "save button" });
    assert.equal(razberiLokalniUkaz("pokaži na"), null);
  });

  it("0.2.51 »kje je gumb X« / »where is the X button«: pokazi (samo z besedo vloge, sicer je pogovor)", () => {
    assert.deepEqual(razberiLokalniUkaz("Kje je gumb Shrani?"), { vrsta: "pokazi", ime: "gumb shrani" });
    assert.deepEqual(razberiLokalniUkaz("kje je polje za iskanje"), { vrsta: "pokazi", ime: "polje za iskanje" });
    assert.deepEqual(razberiLokalniUkaz("Lina, pokaži kje je zavihek Nastavitve"), { vrsta: "pokazi", ime: "zavihek nastavitve" });
    assert.deepEqual(razberiLokalniUkaz("where is the Save button?"), { vrsta: "pokazi", ime: "save button" });
    assert.deepEqual(razberiLokalniUkaz("where is the search field"), { vrsta: "pokazi", ime: "search field" });
    // brez besede vloge je to vprasanje za model (»kje je Ljubljana«), ne ukaz
    for (const v of ["kje je Ljubljana", "where is Paris", "kje je moj telefon", "kje je gumb", "where is the button", "Kje je meni najbližja lekarna?"]) assert.equal(razberiLokalniUkaz(v), null, v);
  });

  it("posnetek in snemanje", () => {
    assert.deepEqual(razberiLokalniUkaz("posnetek zaslona"), { vrsta: "posnetek" });
    assert.deepEqual(razberiLokalniUkaz("take a screenshot"), { vrsta: "posnetek" });
    assert.deepEqual(razberiLokalniUkaz("snemaj 3"), { vrsta: "snemaj", sekund: 3 });
    assert.deepEqual(razberiLokalniUkaz("record 15 seconds"), { vrsta: "snemaj", sekund: 15 });
    assert.equal(razberiLokalniUkaz("snemaj 60"), null);
  });
});

describe("LokalniUkazi: »še malo« samo 15 s po uspesnem drsenju", () => {
  it("nadaljuje smer zadnjega drsenja, nato pozabi", () => {
    let t = 0;
    const u = new LokalniUkazi(() => t);
    assert.equal(u.razberi("še malo"), null, "brez prejsnjega drsenja ni ukaz");
    const prvi = u.razberi("pomakni gor")!;
    u.izvedeno(prvi);
    t = 5000;
    assert.deepEqual(u.razberi("še malo"), { vrsta: "drsi", dy: -200 });
    t = 30_000;
    assert.equal(u.razberi("a little more"), null, "smer se porabi (in po 15 s poteče)");
    u.izvedeno({ vrsta: "drsi", dy: 600 });
    t = 50_000;
    assert.equal(u.razberi("še malo"), null, "po 15 s ni več");
  });

  it("vmesni drug ukaz pozabi smer", () => {
    const u = new LokalniUkazi(() => 0);
    u.izvedeno({ vrsta: "drsi", dy: 600 });
    assert.equal(u.razberi("nov zavihek")?.vrsta, "tipke");
    assert.equal(u.razberi("še malo"), null);
  });

  it("golo »še« ali »se« ni nadaljevanje drsenja", () => {
    const u = new LokalniUkazi(() => 0);
    for (const v of ["še", "se", "Še!"]) {
      u.izvedeno({ vrsta: "drsi", dy: 600 });
      assert.equal(u.razberi(v), null, v);
    }
  });
});

describe("razberiLokalniUkaz: ostale zmoznosti OpenSky", () => {
  it("stevilka z besedo za glas, skrij stevilke, zavihek 9 in relativni zavihki", () => {
    assert.deepEqual(razberiLokalniUkaz("klikni številko tri"), { vrsta: "klikni_st", st: 3 });
    assert.deepEqual(razberiLokalniUkaz("Click number two."), { vrsta: "klikni_st", st: 2 });
    assert.equal(razberiLokalniUkaz("klikni shrani"), null, "beseda, ki ni stevilo, gre modelu");
    assert.deepEqual(razberiLokalniUkaz("skrij številke"), { vrsta: "skrij_stevilke" });
    assert.deepEqual(razberiLokalniUkaz("hide numbers"), { vrsta: "skrij_stevilke" });
    assert.deepEqual(razberiLokalniUkaz("zavihek 9"), { vrsta: "tipke", tipke: "ctrl+9" });
    assert.deepEqual(razberiLokalniUkaz("go to the next tab"), { vrsta: "tipke", tipke: "ctrl+Tab" });
    assert.deepEqual(razberiLokalniUkaz("scroll down a little bit more"), { vrsta: "drsi", dy: 200 });
  });

  it("postopki: predpona velja tudi ob napaki (nepravilen zapis ne gre modelu), velike crke ostanejo", () => {
    assert.deepEqual(razberiLokalniUkaz("Lina, shrani postopek Iskanje: najdi na strani; vpiši: {{q}}"), { vrsta: "postopek", dejanje: "shrani", ostanek: "Iskanje: najdi na strani; vpiši: {{q}}" });
    assert.deepEqual(razberiLokalniUkaz("zaženi postopek iskanje z Vozovnice"), { vrsta: "postopek", dejanje: "zazeni", ostanek: "iskanje z Vozovnice" });
    assert.deepEqual(razberiLokalniUkaz("run workflow find-text with ferry"), { vrsta: "postopek", dejanje: "zazeni", ostanek: "find-text with ferry" });
    assert.deepEqual(razberiLokalniUkaz("delete workflow x"), { vrsta: "postopek", dejanje: "izbrisi", ostanek: "x" });
    assert.deepEqual(razberiLokalniUkaz("seznam postopkov"), { vrsta: "postopek", dejanje: "seznam", ostanek: "" });
    assert.deepEqual(razberiLokalniUkaz("list workflows"), { vrsta: "postopek", dejanje: "seznam", ostanek: "" });
    assert.deepEqual(razberiLokalniUkaz("shrani postopek ["), { vrsta: "postopek", dejanje: "shrani", ostanek: "[" });
    assert.equal(razberiLokalniUkaz("shrani postopke v datoteko"), null);
    assert.equal(razberiLokalniUkaz("postopki"), null, "samostojna beseda ni ukaz");
  });
});

// Zamisli (»again« za zadnji ukaz, klik po imenu): OpenSky, github.com/Abhishek764/opensky @aebc0f7d72, MIT; koda in preizkusi so nasi.
describe("OpenSky (Abhishek764): »še enkrat« in »klikni <ime>«", () => {
  it("»še enkrat« 15 s ponovi zadnji ponovljivi ukaz (drsenje, povecava, zavihek naprej/nazaj); »še malo« ostane samo za drsenje", () => {
    let t = 0;
    const u = new LokalniUkazi(() => t);
    assert.equal(u.razberi("še enkrat"), null, "brez prejsnjega ukaza gre modelu");
    for (const [ukaz, tipke] of [["povečaj stran", "ctrl+plus"], ["zoom out", "ctrl+minus"], ["naslednji zavihek", "ctrl+Tab"], ["previous tab", "ctrl+shift+Tab"]] as const) {
      const prvi = u.razberi(ukaz)!;
      assert.deepEqual(prvi, { vrsta: "tipke", tipke });
      u.izvedeno(prvi);
      t += 5000;
      assert.deepEqual(u.razberi("Še enkrat."), prvi, ukaz);
      u.izvedeno(prvi);
      t += 14_000;
      assert.deepEqual(u.razberi("again"), prvi, "veriga ponovitev");
      u.izvedeno(prvi);
      assert.equal(u.razberi("še malo"), null, "»še malo« ni za tipke");
      u.izvedeno(prvi);
      t += 16_000;
      assert.equal(u.razberi("še enkrat"), null, "po 15 s ni vec");
    }
    const drsi = u.razberi("pomakni dol 400")!;
    u.izvedeno(drsi);
    assert.deepEqual(u.razberi("še enkrat"), { vrsta: "drsi", dy: 400 });
    u.izvedeno(drsi);
    assert.deepEqual(u.razberi("še malo"), { vrsta: "drsi", dy: 200 }, "manjsi korak v isto smer");
  });

  it("»še enkrat« nikoli ne ponovi vpisa, klika ali tipk zunaj seznama", () => {
    const u = new LokalniUkazi(() => 0);
    const povecaj = { vrsta: "tipke", tipke: "ctrl+plus" } as const;
    u.izvedeno(povecaj);
    const vpis = u.razberi("vpiši: abc")!;
    assert.equal(vpis.vrsta, "vpisi");
    u.izvedeno(vpis);
    assert.equal(u.razberi("še enkrat"), null, "po vpisu");
    // izvedba mimo razberi (npr. odjemalec MCP): neponovljiv ukaz pozabi prejsnjega
    for (const n of [{ vrsta: "klik", gumb: 1, krat: 1 }, { vrsta: "vpisi", besedilo: "x" }, { vrsta: "tipke", tipke: "ctrl+w" }, { vrsta: "tipke", tipke: "ctrl+t" }, { vrsta: "tipke", tipke: "Return" }] as const) {
      u.izvedeno(povecaj);
      u.izvedeno(n);
      assert.equal(u.razberi("again"), null, JSON.stringify(n));
    }
    u.izvedeno(povecaj);
    assert.equal(u.razberi("kaj je novega"), null);
    assert.equal(u.razberi("še enkrat"), null, "vmesno sporocilo pozabi");
  });

  it("»klikni gumb Shrani«: klikni_ime samo z besedo vloge; ni na hitri glasovni poti", () => {
    assert.deepEqual(razberiLokalniUkaz("klikni gumb Shrani"), { vrsta: "klikni_ime", ime: "gumb shrani" });
    assert.deepEqual(razberiLokalniUkaz("Lina, klikni na povezavo Več."), { vrsta: "klikni_ime", ime: "povezavo vec" });
    assert.deepEqual(razberiLokalniUkaz("click the Save button"), { vrsta: "klikni_ime", ime: "save button" });
    assert.deepEqual(razberiLokalniUkaz("click on the link Next"), { vrsta: "klikni_ime", ime: "link next" });
    assert.equal(varenZaGlas(razberiLokalniUkaz("klikni gumb Shrani")), false);
    // brez besede vloge ostane kot prej
    assert.equal(razberiLokalniUkaz("klikni shrani"), null);
    assert.equal(razberiLokalniUkaz("klikni gumb"), null);
    assert.equal(razberiLokalniUkaz("klikni 1000"), null);
    assert.deepEqual(razberiLokalniUkaz("klikni 3"), { vrsta: "klikni_st", st: 3 });
    assert.deepEqual(razberiLokalniUkaz("klikni desno"), { vrsta: "klik", gumb: 3, krat: 1 });
  });
});

// Vrzel do DeskDriverja: razporeditev okna brez modela; beseda »okno« je obvezna (»povečaj stran« je povecava strani).
describe("razberiLokalniUkaz: okno (povecaj, pomanjsaj, obnovi, polovica zaslona)", () => {
  const o = (dejanje: string) => ({ vrsta: "okno", dejanje });
  it("slovensko in anglesko", () => {
    const primeri: Record<string, string[]> = {
      povecaj: ["povečaj okno", "Lina, povečaj okno.", "maksimiraj okno", "maximize window", "maximize the window", "maximise this window"],
      pomanjsaj: ["pomanjšaj okno", "minimiraj okno", "minimize window", "minimize the window"],
      obnovi: ["obnovi okno", "restore window", "restore the window"],
      levo: ["okno levo", "okno na levo", "pripni okno levo", "snap window left", "snap the window to the left"],
      desno: ["okno desno", "okno na desno", "snap window right", "snap this window to the right"],
    };
    for (const [dejanje, stavki] of Object.entries(primeri)) for (const s of stavki) assert.deepEqual(razberiLokalniUkaz(s), o(dejanje), s);
  });
  it("brez besede okno ostanejo stari ukazi; nic ni ukradeno", () => {
    assert.deepEqual(razberiLokalniUkaz("povečaj stran"), { vrsta: "tipke", tipke: "ctrl+plus" });
    assert.deepEqual(razberiLokalniUkaz("pomanjšaj stran"), { vrsta: "tipke", tipke: "ctrl+minus" });
    assert.deepEqual(razberiLokalniUkaz("zoom in"), { vrsta: "tipke", tipke: "ctrl+plus" });
    assert.deepEqual(razberiLokalniUkaz("preklopi na okno levo"), { vrsta: "preklopi_okno", ime: "levo", izrecno: true });
    assert.equal(razberiLokalniUkaz("preklopi okno")?.vrsta, "tipke");
    assert.equal(razberiLokalniUkaz("restore the volume")?.vrsta, "glasnost");
    assert.equal(razberiLokalniUkaz("povečaj glasnost")?.vrsta, "glasnost");
    for (const s of ["povečaj", "pomanjšaj", "obnovi", "levo", "desno", "okno", "maximize", "minimize", "restore", "snap left", "povečaj okno brskalnika", "okno levo in desno", "zapri okno", "odpri okno", "obnovi stran", "minimize all windows"]) assert.notEqual(razberiLokalniUkaz(s)?.vrsta, "okno", s);
    for (const s of ["povečaj okno", "pomanjšaj okno", "okno levo", "maximize window"]) assert.equal(varenZaGlas(razberiLokalniUkaz(s)), false, s);
  });
});

// Vrzel do Ultrona/OpenSky: predvajanje medijev brez modela (MPRIS); zamisel iz primerjave, koda in preizkusi so nasi.
describe("razberiLokalniUkaz: predvajanje medijev", () => {
  const p = (dejanje: string) => ({ vrsta: "predvajanje", dejanje });
  it("premor, nadaljevanje, naslednja in prejsnja skladba v slovenscini in anglescini", () => {
    const primeri: Record<string, string[]> = {
      premor: ["ustavi predvajanje", "Lina, ustavi predvajanje.", "pavza glasbo", "ustavi glasbo", "zaustavi predvajanje", "premor predvajanja", "pause playback", "pause the music", "Pause music, please"],
      nadaljuj: ["nadaljuj predvajanje", "predvajaj naprej", "nadaljuj glasbo", "nadaljuj s predvajanjem", "resume playback", "resume the music", "resume music"],
      naslednja: ["naslednja pesem", "naslednja skladba", "Naslednja pesem!", "predvajaj naslednjo skladbo", "next track", "next song", "play the next song"],
      prejsnja: ["prejšnja pesem", "prejšnja skladba", "prejsnja pesem", "previous track", "previous song"],
    };
    for (const [dejanje, stavki] of Object.entries(primeri)) for (const s of stavki) assert.deepEqual(razberiLokalniUkaz(s), p(dejanje), s);
  });
  it("brez predmeta, z imenom ali z drugo napravo ni ta ukaz", () => {
    for (const s of [
      "premor", "Premor.", "Lina, premor", "naslednja", "prejšnja", "ustavi", "nadaljuj", "pavza", "pause", "resume", "next", "previous", "predvajaj", "play",
      "predvajaj Siddharto", "predvajaj naprej Siddharto", "play some jazz", "predvajaj glasbo", "play music",
      "ustavi predvajanje na televizorju", "pause the music on the TV", "naslednja pesem na telefonu", "ustavi snemanje", "ustavi nalogo", "nadaljuj nalogo", "nadaljuj z delom",
      "naslednja stran", "naslednji teden", "premor za kavo", "ustavi predvajanje in zakleni računalnik",
    ]) assert.equal(razberiLokalniUkaz(s), null, s); // cel stavek gre modelu: tudi del stavka ne sme postati drug ukaz
    assert.deepEqual(razberiLokalniUkaz("naslednji zavihek"), { vrsta: "tipke", tipke: "ctrl+Tab" }, "zavihki ostanejo tipke");
    assert.equal(razberiLokalniUkaz("vsak dan ob 22h ustavi predvajanje"), null, "ponavljanje gre modelu");
  });
  it("hitra glasovna pot: samo premor (okoliski zvok ne sme nicesar zagnati)", () => {
    assert.equal(varenZaGlas(razberiLokalniUkaz("ustavi predvajanje")), true);
    assert.equal(varenZaGlas(razberiLokalniUkaz("pause the music")), true);
    // vsak zapis premora ima predmet; golo »premor« (zvok iz videa, odgovor v pogovoru) ni ukaz (krog 2)
    assert.equal(varenZaGlas(razberiLokalniUkaz("premor")), false);
    for (const s of ["pavza glasbo", "ustavi glasbo", "zaustavi predvajanje", "premor predvajanja", "pause playback", "Pause music, please"]) {
      assert.deepEqual(razberiLokalniUkaz(s), p("premor"), s);
      assert.equal(varenZaGlas(razberiLokalniUkaz(s)), true, s);
    }
    for (const s of ["nadaljuj predvajanje", "naslednja pesem", "prejšnja skladba", "resume playback", "next track"]) {
      assert.equal(razberiLokalniUkaz(s)?.vrsta, "predvajanje", s);
      assert.equal(varenZaGlas(razberiLokalniUkaz(s)), false, s);
    }
  });
});

describe("krog 4: vprašanje ni ukaz (nove vrste: okno, predvajanje)", () => {
  it("stavek, ki se konča z vprašajem, ni ukaz za okno ali predvajanje; brez vprašaja ostane ukaz", () => {
    for (const s of ["Povečaj okno?", "Maximize window?", "pomanjšaj okno ?", "okno levo?", "obnovi okno??", "Naslednja pesem?", "next track?", "ustavi predvajanje?", "nadaljuj predvajanje?!", "prejšnja pesem ？", "Povečaj okno؟", "naslednja pesem?\n"]) {
      assert.equal(razberiLokalniUkaz(s), null, s);
    }
    assert.deepEqual(razberiLokalniUkaz("Povečaj okno."), { vrsta: "okno", dejanje: "povecaj" });
    assert.deepEqual(razberiLokalniUkaz("Maximize window!"), { vrsta: "okno", dejanje: "povecaj" });
    assert.deepEqual(razberiLokalniUkaz("Naslednja pesem"), { vrsta: "predvajanje", dejanje: "naslednja" });
  });
});
