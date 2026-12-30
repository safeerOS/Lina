/** Delovna mapa naloge (merilo 20 nalog, 22. 12. 2026): vprasanje o disku ali mapi Prejeto je dobilo listino za ~/Dokumenti (prva dovoljena). */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { ukazClaudeNalog } from "./claude-naloge.server.ts";
import { IzvajalecOrkestrator } from "./izvajalec-orkestrator.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { orkestrator } from "./orkestrator.server.ts";
import { brezOpisaPrograma, izberiDelovnoMapo, mapeCilja, povedaneMape, zapisanePoti } from "./delovna-mapa.server.ts";
import { dovoljenZapis, krajiNarocila } from "./dovoljenje-iz-narocila.server.ts";
import { nastaviProgramerskoNalogoZaPreizkus, pocakajProgramerskoNalogo, zacniProgramerskoNalogo, zaznajDatotecnoNalogo, zaznajProgramerskoNalogo } from "./programerska-naloga.server.ts";
import { ciljNalogeIzPogovora, mapaProgramerske, pripraviHitriZagon, zeliNovProjekt } from "./hiter-zagon-orkestratorja.server.ts";
import { zaznajPregledProjekta } from "./pregled-projekta.server.ts";
import { drugiAktivniVMapi, odpriProjekt, preberiProjekt, zapisiProjekt } from "./projekt.server.ts";

const DOM = "/home/lastnik";
const V = ["/home/lastnik/Dokumenti", "/home/lastnik/Prejeto", "/home/lastnik/Slike", "/home/lastnik/projekti/lina"];
const mapa = (cilj: string, dovoljene: string[] = V) => izberiDelovnoMapo(cilj, dovoljene, DOM);

type Okolje = { mape?: string[]; prepovedane?: string[]; pripravi?: (dom: string) => Promise<void> };
/** Domaca mapa na disku z mapami in Linin podatkovni imenik s potrjenim seznamom dovoljenih. */
const vDomu = (delo: (dir: string, dom: string, token: string) => Promise<void>, o: Okolje = {}) => async (): Promise<void> => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-mapa-")));
  const [dir, dom] = [path.join(koren, "d"), path.join(koren, "h")];
  const prej = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, LINA_DATA: process.env.LINA_DATA };
  try {
    const mape = (o.mape ?? ["Dokumenti", "Prejeto", "Slike"]).map((m) => path.join(dom, m));
    await mkdir(dir, { recursive: true });
    await o.pripravi?.(dom);
    for (const m of mape) await mkdir(m, { recursive: true });
    Object.assign(process.env, { HOME: dom, USERPROFILE: dom, LINA_DATA: dir }); // naloga 88: os.homedir() v Windows bere USERPROFILE
    const token = await setupOwner("geslo-test-1234", dir);
    await ukazClaudeNalog(token, { ukaz: "mape", mape }, dir);
    await ukazClaudeNalog(token, { ukaz: "prepovedane", mape: (o.prepovedane ?? []).map((m) => path.join(dom, m)) }, dir);
    await delo(dir, dom, token);
  } finally {
    for (const [k, v] of Object.entries(prej)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(koren, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
};

describe("delovna mapa", () => {
  it("zapisana pot: dovoljena mapa, v kateri je (najgloblja); zunaj dovoljenih nobena", () => {
    assert.equal(mapa("sestej zneske v ~/Dokumenti/racuni-november.csv"), V[0]);
    assert.equal(mapa("v ~/Slike/izlet preimenuj slike po datumu"), V[2]);
    assert.equal(mapa("popravi /home/lastnik/projekti/lina/src/a.ts"), V[3]);
    assert.equal(mapa("popravi ~/projekti/lina", [...V, "/home/lastnik/projekti"]), V[3]);
    assert.equal(mapa("preberi ~/Zasebno/a.txt"), null);
    assert.equal(mapa("preberi ~/Dokumenti2/a.txt"), null, "podobno ime ni ista mapa");
    assert.equal(mapa("primerjaj ~/Dokumenti/a.txt in ~/Slike/b.txt"), null, "dve mapi: nobena ni »delovna«");
  });
  it("besede narocila pripravi enkrat, ne za vsako mapo posebej (dolgo narocilo bi sicer za sekunde ustavilo Lino)", async () => {
    const osnova = await mkdtemp(path.join(tmpdir(), "lina-mapa-")), dom = path.join(osnova, "dom"); // sosede doma se tudi berejo: v skupni zacasni mapi jih je lahko vec deset tisoc
    const normaliziraj = String.prototype.normalize, izrezi = String.prototype.slice, preveri = RegExp.prototype.test;
    try {
      const mape = Array.from({ length: 300 }, (_x, i) => path.join(dom, `Projekt${i}`));
      for (const m of mape) await mkdir(path.join(m, "src"), { recursive: true });
      let klicev = 0;
      String.prototype.normalize = function (...a: [string?]) { klicev++; return normaliziraj.apply(this, a as []); };
      povedaneMape("programi ".repeat(2000), [mape[0]!], dom);
      assert.ok(klicev < 30_000, `${klicev} normalizacij za 2000 besed in 300 map`);
      String.prototype.normalize = normaliziraj;
      klicev = 0;
      String.prototype.slice = function (...a) { klicev++; return izrezi.apply(this, a); };
      const [povedana] = povedaneMape(`v mapi ${"src ".repeat(300)}`, [dom], dom);
      assert.ok(klicev < 30_000, `${klicev} rezov za 300 ponovitev in 200 enako imenovanih podmap`);
      assert.equal(povedana?.vprasaj, "enake", "enako imenovane podmape ostanejo vprasanje");
      String.prototype.slice = izrezi;
      klicev = 0;
      RegExp.prototype.test = function (b) { klicev++; return preveri.call(this, b); };
      const [prevec] = povedaneMape(Array.from({ length: 2000 }, (_x, i) => `v Projekr${i % 300}`).join(" "), [mape[0]!], dom);
      assert.ok(klicev < 10_000, `${klicev} preverb za 2000 imen s tipkarsko napako: po meji krajev je izid ze znan`);
      assert.equal(prevec?.vprasaj, "prevec");
      assert.equal(povedaneMape(`${Array.from({ length: 100 }, (_x, i) => `v Projekr${i}`).join(" ")} potem`, [mape[0]!], dom).length, 100, "sto krajev se ni prevec");
    } finally {
      RegExp.prototype.test = preveri;
      String.prototype.normalize = normaliziraj;
      String.prototype.slice = izrezi;
      await rm(osnova, { recursive: true, force: true });
    }
  });
  it("mapa in podmapa z istim imenom se presodita vsaka zase (podmapa po strozjem pravilu)", vDomu(async (_dir, dom) => {
    await mkdir(path.join(dom, "Arhiv", "Projekti"), { recursive: true });
    await mkdir(path.join(dom, "Projekti"));
    assert.equal(povedaneMape("uredi datoteke v Projekti stranke", [path.join(dom, "Arhiv")], dom)[0]?.moznosti?.[0], path.join(dom, "Arhiv", "Projekti"));
  }));
  it("naloga v korenu ~/Lina-naloge ne podeduje preizkusov drugih nalog", vDomu(async (dir, dom) => {
    const pravi = path.join(dom, "disk"), prejsnja = path.join(pravi, "stevilke");
    await mkdir(prejsnja, { recursive: true });
    await symlink(pravi, path.join(dom, "Lina-naloge"));
    for (const d of ["b.test.mjs", "pytest.ini"]) await writeFile(path.join(pravi, d), "");
    const koreni = [path.join(dom, "Lina-naloge"), `${path.join(dom, "Lina-naloge")}/`, pravi];
    const vrste = async (delovnaMapa: string, cilj: string) => (await odpriProjekt(dir, cilj, { delovnaMapa })).merila.map((m) => m.vrsta);
    assert.deepEqual(await vrste(pravi, "Ustvari seznam.txt"), ["datoteka", "sprememba"], "tudi prej: preizkusi drugih nalog lahko pridejo med delom");
    await writeFile(path.join(prejsnja, "a.test.mjs"), "");
    // drugo in tretje narocilo preizkuse omenita: tudi takrat bi node --test ali pytest v korenu pognal vse
    for (const cilj of ["Ustvari seznam.txt", "Ustvari seznam.txt in zaženi preizkuse", "Ustvari seznam.txt v python in zaženi test"]) {
      for (const koren of koreni) assert.deepEqual(await vrste(koren, cilj), ["datoteka", "sprememba"], `${cilj}: ${koren}`);
      assert.deepEqual(await vrste(prejsnja, cilj), ["datoteka", "preizkus", "sprememba"], `${cilj}: v mapi naloge so njeni preizkusi se vedno merilo`);
    }
    // isto pravilo za nasvet agentu v NALOGA.md
    for (const koren of koreni) assert.deepEqual((await zaznajPregledProjekta(koren)).ukaziZaPreverbo, [], koren);
    assert.deepEqual((await zaznajPregledProjekta(prejsnja)).ukaziZaPreverbo, ["node --test"]);
  }));
  it("preizkusi v podmapah stejejo samo v projektu: »v Dokumentih ustvari seznam« ne caka na tuje", vDomu(async (dir, dom) => {
    // package.json v domu ni projekt, tudi ce je dom povezava
    await writeFile(path.join(dom, "package.json"), "{}");
    await symlink(dom, `${dom}-povezava`);
    process.env.HOME = process.env.USERPROFILE = `${dom}-povezava`;
    for (const [mapa, datoteke, ima] of [
      ["Dokumenti", ["star/program/a.test.mjs"], false],
      ["Prejeto", ["a.test.mjs", "program/b.test.mjs"], false], // node --test bi pognal tudi tujega
      ["Slike", ["program/test/a.mjs"], false],
      ["nov", ["a.test.mjs", "test/b.mjs"], true],
      ["projekt", ["package.json", "src/a.test.mjs"], true],
      ["repo", [".git/HEAD", "src/a.test.mjs"], true],
      ["repo/paket", ["src/a.test.mjs"], true], // del projekta
      ["bliznjica", ["src/a.test.mjs"], true], // povezava v repo/paket
      ["Lina-naloge/stevilke", ["src/a.test.mjs"], true],
      ["test", ["a.mjs"], false], // ime mape se ni preizkus
    ] as const) {
      const delovnaMapa = path.join(dom, mapa);
      if (mapa === "bliznjica") await symlink(path.join(dom, "repo/paket"), delovnaMapa);
      for (const d of datoteke) { await mkdir(path.dirname(path.join(delovnaMapa, d)), { recursive: true }); await writeFile(path.join(delovnaMapa, d), ""); }
      assert.equal((await odpriProjekt(dir, "Ustvari seznam.txt", { delovnaMapa })).merila.some((m) => m.vrsta === "preizkus"), ima, mapa);
    }
  }));
  it("mapa, omenjena po imenu", () => {
    assert.equal(mapa("povej, katera mapa v Prejeto zaseda največ"), V[1]);
    assert.equal(mapa("preglej mapo prejeto."), V[1]);
    assert.equal(mapa("v Lina-naloge ustvari a.txt", [...V, "/home/lastnik/Lina-naloge"]), "/home/lastnik/Lina-naloge");
    assert.equal(mapa("napiši dokument o prejetih slikah"), null, "besedi dokument in slikah nista imeni map");
    assert.equal(mapa("primerjaj Prejeto in Slike"), null);
  });
  it("brez omembe: Linina, edina dovoljena, sicer nobena", () => {
    assert.equal(mapa("preglej sistemski disk in povej, koliko je še prostora"), null);
    assert.equal(mapa("Preveri projekt", ["/home/lastnik/delo"]), "/home/lastnik/delo");
    assert.equal(mapa("ustvari a.txt", [...V, "/home/lastnik/Lina-naloge"]), "/home/lastnik/Lina-naloge");
    assert.equal(mapa("karkoli", []), null);
  });
  it("nov projekt prepozna tudi v sklonu in pomanjsevalnici", () => {
    for (const c of ["naredi programček gorivo.js", "naredi programcek za porabo", "ustvari novo aplikacijo", "pripravi skripto za kopijo", "zgradi spletno stran", "naredi program", "create a new app", "write a script"])
      assert.equal(zeliNovProjekt(c), true, c);
    for (const c of ["preglej program", "odpri aplikacijo", "naredi povzetek", "povej, kaj naredi ta skripta"]) assert.equal(zeliNovProjekt(c), false, c);
  });
});

/** Pregled 22. 12. 2026, najdba 6. »~/x« ta mapa; »-« ni jasno (z Linino mapo ~/Lina-naloge, brez nje nobena); »!« nobena tudi z njo. */
describe("ime mape v sklonu, nagovor in poti zunaj dovoljenih map", () => {
  for (const [cilj, prav] of [
    ["preglej datoteke v Prejetem", "~/Prejeto"], ["poglej v Dokumentih katere datoteke so največje", "~/Dokumenti"], ["v Slikah poišči duplikate", "~/Slike"], ["iz Prejetega premakni slike", "~/Prejeto"], ["iz Dokumentov kopiraj račune", "~/Dokumenti"],
    ["v mapi prejeto poišči račune", "~/Prejeto"], ["v dokumentih poišči račune", "~/Dokumenti"], ["uredi Slike po datumu", "~/Slike"], ["v projektu lina popravi napako", "~/projekti/lina"], ["check the Documents folder", "!"],
    ["uredi slike po datumu", "-"], ["v dokumentih stranke preveri datume", "-"], ["napiši dokument za stranko", "-"], ["naredi seznam slik", "-"],
    ["Lina, naredi seznam mojih računov", "-"], ["Lina preglej disk", "-"], ["Hej Lina, poišči duplikate", "-"],
    ["primerjaj Prejeto in Slike", "!"], ["premakni pdf-je iz Prejeto v Dokumente", "!"],
    ["preglej mapo /srv/arhiv/Slike in poišči duplikate", "!"], ["preglej /data/Dokumenti/racuni", "!"], ["preberi /etc/hosts in povej", "!"], ["preglej /run/media/lastnik/USB/Slike", "!"], ["preglej /media/usb/a.txt", "!"], ["preglej C:\\Users\\x\\Slike", "!"], ["preglej ~/Dokumenti/a.txt (glej tudi /etc/passwd)", "!"],
    ["preglej $HOME/Zasebno", "!"], ["preglej ~drugi/Slike", "!"], ["preglej ../Slike", "!"], ["preglej ~/Slike\\ stare", "!"], ["preglej file:///home/lastnik/Slike/a.jpg", "~/Slike"], ["preberi https://primer.si/Slike/a.html in povzemi", "-"],
  ] as const)
    it(`${cilj} -> ${prav}`, () => {
      const kratko = (m: string | null) => m?.replace(DOM, "~") ?? null;
      assert.equal(kratko(mapa(cilj)), prav.startsWith("~") ? prav : null);
      assert.equal(kratko(mapa(cilj, [...V, `${DOM}/Lina-naloge`])), prav.startsWith("~") ? prav : prav === "-" ? "~/Lina-naloge" : null);
    });
  it("ulomek, hitrost in URL niso pot", () => {
    for (const c of ["naredi 10 km/h in 9/12", "da/ne", "poraba je ~5 GB", "preberi https://primer.si/a/b"]) assert.deepEqual(zapisanePoti(c, DOM), [], c);
  });
});

describe("nov projekt brez jasne mape (najdba 7)", () => {
  it("pogovorne oblike prepozna, »projektno poročilo« ni nov projekt", () => {
    for (const c of ["naredi mi program", "naredi mi programček", "napiši program", "napiši skripto za kopiranje", "naredi majhen program", "sprogramiraj igro", "naredi kalkulator", "build a small tool", "make me an app"]) assert.equal(zeliNovProjekt(c), true, c);
    for (const c of ["naredi projektno poročilo", "naredi programski načrt", "naredi stran v Excelu", "write tools list", "pripravi projekte za tisk", "naredi kopijo programa"]) assert.equal(zeliNovProjekt(c), false, c);
  });
  it("gre v svezo mapo pod ~/Lina-naloge, nikoli v prvo dovoljeno; omenjena mapa velja", vDomu(async (dir, dom) => {
    const a = await pripraviHitriZagon(dir, "naredi program za porabo goriva", dom);
    assert.ok(a.samodejnoUstvarjena && a.delovnaMapa!.startsWith(path.join(dom, "Lina-naloge") + path.sep), String(a.delovnaMapa));
    const b = await pripraviHitriZagon(dir, "naredi program v mapi Prejeto", dom);
    assert.equal(path.dirname(b.delovnaMapa!), path.join(dom, "Prejeto"));
    assert.deepEqual(await readdir(path.join(dom, "Dokumenti")), []);
  }));
  it("dve omenjeni mapi: Lina vprasa in ne ustvari nicesar, tudi v pogovoru", vDomu(async (dir, dom, token) => {
    const z = await pripraviHitriZagon(dir, "naredi program v Prejeto in Slike", dom);
    assert.equal(z.delovnaMapa, null);
    assert.match(z.vprasanje!.sl, /^Nisem še začela: v katero mapo naj dam nov projekt\? Dovoljene mape: ~\/Dokumenti, ~\/Prejeto, ~\/Slike\./);
    assert.match((await asistentPogovor("naredi program v Prejeto in Slike", token, dir)).zgodovina.at(-1)!.besedilo, /Nisem še začela: v katero mapo/);
    assert.deepEqual((await readdir(dom)).filter((m) => !m.startsWith(".")), ["Dokumenti", "Prejeto", "Slike"]);
    for (const m of ["Dokumenti", "Prejeto", "Slike"]) assert.deepEqual(await readdir(path.join(dom, m)), []);
  }));
  it("v povedani mapi, ki je povezava z drugim imenom, in z jezikom programa: v njej, ne tiho v ~/Lina-naloge", vDomu(async (dir, dom) => {
    for (const c of ["naredi mi program v Strankah", "napiši skripto za uvoz v Strankah", "naredi igro kača v mapi Stranke", "write a quick bash script v Strankah", "napiši nov node program v Strankah"])
      assert.equal(path.dirname((await pripraviHitriZagon(dir, c, dom)).delovnaMapa ?? "/"), await realpath(path.join(dom, "Stranke")), c);
    for (const c of ["create a small python script", "write a quick bash script", "napiši nov node program"])
      assert.ok((await pripraviHitriZagon(dir, c, dom)).delovnaMapa?.startsWith(path.join(dom, "Lina-naloge") + path.sep), c);
    assert.ok((await pripraviHitriZagon(dir, "write a quick bash script v Prejeto in Strankah", dom)).vprasanje);
  }, { mape: ["Stranke", "Prejeto"], pripravi: async (dom) => {
    for (const m of [".", "../zunaj/Klienti"]) await mkdir(path.join(dom, m), { recursive: true });
    await symlink(path.join(dom, "../zunaj/Klienti"), path.join(dom, "Stranke"));
  } }));
  it("prepovedana ~/Lina-naloge: vprasanje namesto naloge v mapi, kamor orodja ne smejo", vDomu(async (dir, dom) => {
    const z = await pripraviHitriZagon(dir, "naredi program za porabo goriva", dom);
    assert.ok(z.vprasanje && z.delovnaMapa === null);
  }, { prepovedane: ["Lina-naloge"] }));
  it("naloga, ki spreminja datoteke, brez jasne mape: listina to pove; samo branje ne", vDomu(async (dir, _dom, token) => {
    const povej = async (s: string) => (await asistentPogovor(s, token, dir)).zgodovina.at(-1)!.besedilo;
    assert.match(await povej("popravi napako v skripti in poženi preizkuse"), /Mape nisem razbrala/);
    assert.doesNotMatch(await povej("nova naloga: preglej sistemski disk in povej, koliko je še prostora"), /Mape nisem razbrala/);
  }));
});

/**
 * Drugi pregled, najdbe 1, 2 in 12: mape na disku. »~/x« dela v tej mapi; »?« vpraša, preden kaj naredi; »!« teče brez delovne mape (pot obstaja
 * zunaj dovoljenih); »+« nova mapa pod ~/Lina-naloge.
 */
describe("povedana mapa na disku: povezava, izbrisana, s presledkom, istoimenska", () => {
  const izid = async (dir: string, dom: string, cilj: string): Promise<string> => {
    const r = await pripraviHitriZagon(dir, cilj, dom);
    if (r.vprasanje) return "?";
    const dok = await realpath(path.join(dom, "Dokumenti")).catch(() => dom);
    const m = r.delovnaMapa?.replace(dok, dok === dom ? dom : `${dom}/Dokumenti`).replace(dom, "~") ?? "!";
    return r.samodejnoUstvarjena && m.startsWith("~/Lina-naloge/") ? "+" : m;
  };
  const zunaj = async (dom: string) => {
    for (const m of ["../zunaj/RealDok", "Slike stare", "Zaprto", "arhiv", "Prejeto"]) await mkdir(path.join(dom, m), { recursive: true });
    await symlink(path.join(dom, "../zunaj/RealDok"), path.join(dom, "Dokumenti"));
    await symlink("/etc", path.join(dom, "Prejeto", "etc-povezava"));
    await writeFile(path.join(dom, "Dokumenti", "računi.csv"), "1\n");
  };
  const MAPE = ["Dokumenti", "Moji dokumenti", "Računi", "Prejeto", "Slike", "Letni izpisi"];
  it("ime in pot dasta povedano mapo, sicer vprašanje; nikoli krajša, sosednja ali Linina", vDomu(async (dir, dom) => {
    await rm(path.join(dom, "Letni izpisi"), { recursive: true });
    for (const [cilj, prav] of [
      ["v Dokumentih popravi napako v a.py", "~/Dokumenti"], ["preglej ~/Dokumenti/računi.csv in povej vsoto", "~/Dokumenti"], ["v ~/Dokumenti/nova mapa naredi povzetek", "~/Dokumenti"],
      ["v Letnih izpisih popravi napako v a.py", "?"], ["v mapi Letni izpisi popravi napako", "?"], ["preglej ~/Letni izpisi in povej vsoto", "?"],
      ["v mapi Glasba poišči dvojnike", "?"], ["v mapi Zaprto popravi napako v a.py", "?"], ["v Zaprtem zbriši dvojnike", "?"], ["zbriši dvojnike v arhivu", "?"], ["naredi program v mapi Programi", "?"], ['v mapi "stare stvari" zbriši dvojnike', "?"],
      ["popravi napako v ~/Zaprto/a.py", "!"], ["popravi napako v ~/Prejeto/etc-povezava/passwd", "!"], ["zbriši dvojnike, razen v Slikah", "!"], ["zbriši dvojnike, a ne v ~/Slike", "!"],
      ["iz mape Zaprto naredi delovno kopijo in popravi napako", "!"], ["naredi program za porabo goriva", "+"],
      ["preglej mapo ~/Moji dokumenti in poišči račune", "~/Moji dokumenti"], ["naredi stran v mapi ~/Moji dokumenti", "~/Moji dokumenti"], ['preglej "~/Moji dokumenti" in poišči račune', "~/Moji dokumenti"], ["preglej »~/Moji dokumenti/letni« in poišči račune", "~/Moji dokumenti"],
      ["v Mojih dokumentih poišči račune", "~/Moji dokumenti"], ["preglej ~/moji dokumenti.", "~/Moji dokumenti"], ["v ~/racuni poišči zadnjega", "~/Računi"],
      ["zbriši podvojene datoteke v ~/Slike stare", "!"], ["popravi napako v ~/Slike stare/a.py", "!"], ["v mapi Slike stare zbriši dvojnike", "?"], ["v Slikah starih zbriši dvojnike", "?"], ["uredi Slike stare po datumu", "?"],
      ["v ~/Slike stare datoteke premakni v smeti", "?"], ["zbriši podvojene datoteke v ~/Slike nove", "?"], ["preglej ~/Prejto in povej, kaj je v njej", "?"], ["naredi program v ~/Prejto", "?"], ['zbriši dvojnike v "~/Slike nove"', "?"],
      ["ustvari v ~/Slike datoteko a.txt", "~/Slike"], ["zbriši datoteke v ~/Slike starejše od 30 dni", "~/Slike"], ["zbriši dvojnike v ~/Slike in povej, koliko jih je", "~/Slike"], ["v ~/Slike poišči dvojnike", "~/Slike"], ["preglej ~/Slike natančno.", "~/Slike"],
    ] as const)
      assert.equal(await izid(dir, dom, cilj), prav, cilj);
  }, { mape: MAPE, pripravi: zunaj }));
  it("lastnik še nima seznama map: mapa, ki je ni, ne ustavi ukaza; obstoječa in vpisana, a izbrisana sta vprašanje", async () => {
    const NI = /Prejeto(?:\/a\.py)?« ni v dovoljenih mapah in nobena druga mapa zdaj ni dovoljena\./;
    await vDomu(async (dir, dom) => {
      for (const c of ["v Prejetem naredi poročilo o porabi", "popravi napako v Prejetem"]) assert.match((await pripraviHitriZagon(dir, c, dom)).vprasanje?.sl ?? "", NI, c);
      assert.deepEqual(await mapaProgramerske(dir, "napiši program za porabo v mapi Glasba in preizkuse zanj", null, false, dom), { mapa: null }, "programerska pot: privzeta nova mapa, ki jo odgovor pove");
      for (const [cilj, prav] of [["popravi napako v skripti ~/projekti/orodje/zazeni.py", "!"], ["v mapi linine ideje naredi osnutek videza programa", "+"], ["v mapi linine ideje naredi osnutek videza programa", "?"]] as const) assert.equal(await izid(dir, dom, cilj), prav, `${cilj} (${prav})`); // druga: ~/Lina-naloge je ze dovoljena
    }, { mape: [], pripravi: async (dom) => void (await mkdir(path.join(dom, "Prejeto"), { recursive: true })) })();
    await vDomu(async (dir, dom) => {
      await rm(path.join(dom, "Prejeto"), { recursive: true });
      for (const c of ["v Prejetem naredi poročilo o porabi", "popravi napako v ~/Prejeto/a.py"]) assert.match((await pripraviHitriZagon(dir, c, dom)).vprasanje?.sl ?? "", NI, c);
    }, { mape: ["Prejeto"] })();
  });
  it("mape »Slike stare« ni nikjer: vprašanje, ne ~/Slike", vDomu(async (dir, dom) => {
    for (const [cilj, prav] of [["v mapi Slike stare zbriši dvojnike", "?"], ["v Slikah starih zbriši dvojnike", "?"], ["v mapi Slike 2020 zbriši dvojnike", "?"], ["zbriši datoteke v Prejeto starejše od 30 dni", "~/Prejeto"], ["v Slikah stare datoteke zbriši", "~/Slike"]] as const)
      assert.equal(await izid(dir, dom, cilj), prav, cilj);
  }));
  it("~/Slike in ~/Slike stare, obe dovoljeni: vedno tista, ki je napisana", vDomu(async (dir, dom) => {
    for (const [cilj, prav] of [
      ["zbriši podvojene datoteke v ~/Slike stare", "~/Slike stare"], ["v ~/Slike stare zbriši dvojnike", "~/Slike stare"], ["v mapi Slike stare zbriši dvojnike", "~/Slike stare"], ["v ~/slike_stare zbriši dvojnike", "~/Slike stare"],
      ["zbriši podvojene datoteke v ~/Slike", "~/Slike"], ["v Slikah zbriši dvojnike", "~/Slike"], ["v ~/Slike stare datoteke premakni v smeti", "?"], ["premakni dvojnike iz ~/Slike v ~/Slike stare", "!"],
      [`popravi napako v ${path.join(dom, "Slike stare")}/a.py`, "~/Slike stare"], [`naloga\n[Izbrana pot: ${path.join(dom, "Slike stare")}]`, "~/Slike stare"], [`naloga\n[Izbrana pot: ${path.join(dom, "Slike")}]`, "~/Slike"],
    ] as const)
      assert.equal(await izid(dir, dom, cilj), prav, cilj);
    for (const odgovor of ["mapa je ~/Slike stare", 'v "~/Slike stare"']) assert.equal(await izid(dir, dom, ciljNalogeIzPogovora(["poišči in zbriši podvojene fotografije"], odgovor)), "~/Slike stare", odgovor);
  }, { mape: ["Slike", "Slike stare"] }));
  it("istoimenski mapi: vprašanje s potjo, odgovor po zgledu pa dela; zgled je omenjena mapa z vpisanim imenom", vDomu(async (dir, dom) => {
    const vpr = async (cilj: string) => (await pripraviHitriZagon(dir, cilj, dom)).vprasanje?.sl ?? "";
    const enaki = await vpr("napiši skripto v Slikah, ki preimenuje slike");
    assert.match(enaki, /map z imenom Slike je več \(~\/a\/Slike, ~\/b\/Slike\).*»… v ~\/a\/Slike«/);
    assert.equal(path.dirname((await pripraviHitriZagon(dir, "napiši skripto v ~/a/Slike, ki preimenuje slike", dom)).delovnaMapa ?? "/"), path.join(dom, "a"));
    assert.match(await vpr("naredi program v Računih in Dokumentih"), /na primer »… v ~\/Računi«/);
    assert.match(await vpr("naredi program v Dokumentih in Računih"), /na primer »… v ~\/Dokumenti«/, "ime, ki ga lastnik pozna, ne cilj povezave");
    assert.match(await vpr("v mapi Zaprto popravi napako"), /^Nisem še začela: »~\/Zaprto« ni v dovoljenih mapah\. Dovoljene mape: ~\/a\/Slike, ~\/b\/Slike, ~\/Računi, ~\/Dokumenti\./);
  }, { mape: ["a/Slike", "b/Slike", "Računi", "Dokumenti"], pripravi: zunaj }));
});

/** Drugi pregled, dodatno: programerska pot (program s preizkusi) je imenovano mapo prezrla, pot s presledkom pa odrezala. */
describe("programerska pot dela v povedani mapi", () => {
  it("ime mape: nova podmapa v njej; pot s presledkom: cela; nejasno: vprašanje z zgledom, ki dela", vDomu(async (dir, dom) => {
    nastaviProgramerskoNalogoZaPreizkus({ dom, meje: async () => ({ prepovedane: [], podatki: dir }), zazeni: async () => ({ koda: 0, izpis: "" }), preveriPeskovnik: async () => null });
    try {
      const kam = async (cilj: string): Promise<string> => {
        const z = zaznajProgramerskoNalogo(cilj) ?? zaznajDatotecnoNalogo(cilj);
        assert.ok(z, cilj);
        const odgovor = await zacniProgramerskoNalogo(dir, cilj, z, { model: async () => ({ ok: false, sporocilo: "ni modela" }) }, async () => undefined);
        await pocakajProgramerskoNalogo(dir);
        return / mapi (\/.*?) \(brez/.exec(odgovor)?.[1]?.replace(dom, "~") ?? odgovor;
      };
      const SLUG = "[a-z0-9-]+";
      for (const [cilj, prav] of [
        ["napiši program za porabo goriva in preizkuse zanj", `^~/Lina-naloge/${SLUG}$`], ["napiši program za porabo goriva v mapi Prejeto in preizkuse zanj", `^~/Prejeto/${SLUG}$`],
        ["v Prejetem naredi program za porabo goriva in ga preizkusi", `^~/Prejeto/${SLUG}$`], ["napiši program za porabo v mapi Zaprto in preizkuse zanj", `^~/Zaprto/${SLUG}$`], ["napiši program za porabo v mapi računi in preizkuse zanj", `^~/Dokumenti/računi/${SLUG}$`],
        ["napiši program v ~/Moji dokumenti/kalkulator in preizkuse zanj", "^~/Moji dokumenti/kalkulator$"], ["napiši program v ~/Moji\\ dokumenti/drugi in preizkuse zanj", "^~/Moji dokumenti/drugi$"],
        ["napiši program v ~/Lina-naloge/prvi in preizkuse zanj", "^~/Lina-naloge/prvi$"],
        ["napiši program za porabo v Prejeto in Slike ter preizkuse zanj", "^Nisem še začela: v katero mapo naj dam nov projekt\\? .*»… v ~/Prejeto/nov-projekt«"],
        ["napiši program za porabo v mapi Glasba in preizkuse zanj", "^Nisem še začela: »Glasba« ni v dovoljenih mapah"],
        ["napiši program v ~/moj projekt/kalkulator in preizkuse zanj", "^Nisem še začela: ne vem, ali misliš ~/moj ali ~/moj projekt\\. .*»… v \"~/moj/nov-projekt\"«"],
      ] as const)
        assert.match(await kam(cilj), new RegExp(prav), cilj);
      assert.deepEqual((await readdir(dom)).filter((m) => !m.startsWith(".")).sort(), ["Dokumenti", "Lina-naloge", "Moji dokumenti", "Prejeto", "Slike", "Zaprto"], "odrezana pot ne ustvari ~/Moji");
      await writeFile(path.join(dom, "Moji dokumenti", "a.ts"), "export const a = 1;\n");
      assert.equal(zaznajProgramerskoNalogo("Napiši preizkuse z node:test za ~/Moji dokumenti/a.ts in jih zaženi"), null, "obstoječa koda ni nov program");
      for (const c of ["zaženi nalogo: napiši program za porabo goriva", "zaženi enkrat: napiši program za porabo goriva"]) assert.equal(zaznajProgramerskoNalogo(c), null, "predpona »zaženi« ni zagon preizkusov");
    } finally {
      nastaviProgramerskoNalogoZaPreizkus(null);
    }
  }, { pripravi: async (dom) => { for (const m of ["Zaprto", "Moji dokumenti", "Dokumenti/računi"]) await mkdir(path.join(dom, m), { recursive: true }); } }));
});

describe("ena naloga na mapo, tudi ko mapa ni jasna (najdba 8)", () => {
  /** domace: mape v domači mapi. Privzeto prazna: »v mapi Slike« sicer pomeni ~/Slike računalnika, ki preizkus poganja (lokalno je št. 29 padla, v CI ne). */
  const trk = async (prva: [string, string | null], druga: [string, string | null], domace: readonly string[] = []): Promise<boolean> => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-g4-"));
    const prej = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
    try {
      const dom = path.join(dir, "dom");
      for (const m of ["", ...domace]) await mkdir(path.join(dom, m), { recursive: true });
      Object.assign(process.env, { HOME: dom, USERPROFILE: dom });
      const a = await odpriProjekt(dir, prva[0], { delovnaMapa: prva[1], potrdiTakoj: true });
      await zapisiProjekt(dir, { ...(await preberiProjekt(dir, a.id))!, faza: "izvajam", nalogaOrkestratorja: "o-0123456789abcdef" });
      const b = await odpriProjekt(dir, druga[0], { delovnaMapa: druga[1], potrdiTakoj: true });
      assert.equal(await drugiAktivniVMapi(dir, b.id, druga[1], async () => false), null, "zastarel zapis ne zapre poti");
      return (await drugiAktivniVMapi(dir, b.id, druga[1]))?.id === a.id;
    } finally {
      for (const [k, v] of Object.entries(prej)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      await rm(dir, { recursive: true, force: true });
    }
  };
  for (const [ime, prva, druga, prav] of [
    ["dve brez mape spreminjata datoteke", ["popravi napako v skripti", null], ["zbriši stare datoteke", null], true],
    ["nova brez mape ob nalogi v mapi", ["popravi napako v a.py", "/tmp/slike"], ["popravi napako v skripti", null], true],
    ["nova z zapisano mapo ob nalogi brez mape", ["popravi napako v skripti", null], ["popravi napako v a.py", "/tmp/slike"], false],
    ["ena samo bere", ["popravi napako v skripti", null], ["preglej disk in povej, koliko je prostora", null], false],
    ["razlicni mapi", ["popravi a.py", "/tmp/slike"], ["popravi b.py", "/tmp/dokumenti"], false],
    // pregled celote 23. 12. 2026: ista mapa je trk samo, kadar pišeta obe (prej je tu tudi branje štelo kot trk)
    ["ista mapa, ena samo bere", ["popravi a.py", "/tmp/slike"], ["preglej datoteke", "/tmp/slike"], false],
    ["ista mapa, obe pišeta", ["popravi a.py", "/tmp/slike"], ["popravi b.py", "/tmp/slike"], true],
    // tretji pregled: neznan glagol ob datotekah je sprememba, navaden drugi pogovor pa ni nikoli zavrnjen
    ...([["pospravi moje datoteke", "uredi datoteke"], ["organiziraj moje datoteke", "uredi datoteke"], ["uredi datoteke", "organiziraj moje slike"], ["uredi datoteke", "uredi dokumente"], ["tidy up my files", "clean my files"], ["rotate my logs", "clean my files"], ["edit my notes", "clean my files"], ["uredi moje zapiske", "pospravi moje datoteke"], ["pospravi mapo", "pospravi datoteke"],
      ["sprazni moje stare datoteke", "preimenuj moje datoteke"], ["preimenuj moje datoteke", "sprazni moje stare datoteke"], ["znebi se starih slik", "počedi dokumente"], ["declutter my desktop", "purge old files"]] as const).map(([a, b]) => [`${a} | ${b}`, [a, null], [b, null], true] as const),
    ...([["uredi datoteke", "izračunaj 5+6"], ["pospravi moje datoteke", "povej vic"], ["tidy up my files", "tell me a joke"], ["sprazni mapo", "prevedi stavek v angleščino"], ["izračunaj 5+6", "uredi datoteke"], ["zbriši stare datoteke", "preglej dokumente in povej, kaj je novega"], ["zbriši stare datoteke", "opomni me na sestanek"],
      ["pospravi moje slike", "check my files and tell me what is new"]] as const).map(([a, b]) => [`${a} | ${b}`, [a, null], [b, null], false] as const),
  ] as const)
    it(`${ime}: ${prav ? "trk" : "smeta hkrati"}`, async () => assert.equal(await trk([...prva], [...druga]), prav));

  it("vprašanje o datoteki je branje, prošnja v vprašalni obliki in dvom sta pisanje", async () => {
    for (const cilj of [
      "Kaj je v datoteki pismo.txt?", "kaj je v datoteki pismo.txt", "Koliko slik imam?", "Koliko slik imam na disku?", "Kdaj sem nazadnje spremenil porocilo.docx?", "Katere datoteke so v mapi Dokumenti?", "Ali imam datoteko pismo.txt?",
      "Kje je datoteka pismo.txt?", "Odpri dokument pogodba.pdf", "Lina, odpri datoteko novice.txt.", "V kateri mapi je pismo.txt?", "Zakaj je mapa Slike tako velika?", "Kam si premaknila slike z dopusta?", "Kaj je v datoteki zapis.txt? Hvala.", "Kje je dokument in kdaj sem ga spremenil?",
      "Ali imate datoteko pismo.txt?", "What is in the file notes.txt?", "How many pictures do I have?", "Do I have a file called notes.txt?", "Open the document contract.pdf", "Preberi datoteko pismo.txt",
    ]) for (const mapa of [null, "/tmp/slike"]) assert.equal(await trk(["uredi datoteke", mapa], [cilj, mapa]), false, `${cilj} (${mapa})`);
    for (const cilj of [
      "Ali lahko preimenuješ slike?", "Ali lahko preimenujes slike?", "Mi popraviš datoteko pismo.txt?", "Bi izbrisala stare datoteke?", "Ali bi izbrisala stare datoteke?", "Kdaj boš pobrisala stare datoteke?", "Kaj če pobrišeš stare datoteke?", "Zakaj še nisi pospravila slik?", "Ali se da pobrisati stare datoteke?",
      "Ali zbriševa stare datoteke?", "Ali bomo pobrisali stare datoteke?", "Ali izbrišete stare datoteke?", "Kaj je v mapi Slike, počedi jo", "Kaj je v mapi Slike? Počedi jo.", "Kaj je v datoteki pismo.txt? Popravi napake.", "Koliko slik imam? In izbriši dvojnike.", "Kaj je v mapi Slike?\n\nZnebi se dvojnikov.",
      "Odpri dokument pogodba.pdf in dodaj podpis", "Odpri datoteko pismo.txt in vanjo dopiši datum", "Kaj je v datoteki pismo.txt in vanjo dopiši datum", "Odpri nov dokument", "Odpri arhiv slike.zip", "Can you rename the pictures?", "What about deleting old files?", "Do clean my files", "Which files are old? Delete them.",
    ]) assert.equal(await trk(["uredi datoteke", null], [cilj, null]), true, cilj);
  });
  it("»v mapi Slike« je povedana mapa samo, če ~/Slike obstaja: izid ni odvisen od domače mape računalnika", async () => {
    assert.equal(await trk(["uredi datoteke", null], ["Kaj je v mapi Slike, počedi jo", null]), true, "mape ni: nova piše kamor koli");
    assert.equal(await trk(["uredi datoteke", null], ["Kaj je v mapi Slike, počedi jo", null], ["Slike"]), false, "mapa je: kot »nova z zapisano mapo ob nalogi brez mape«");
    assert.equal(await trk(["počedi mapo Slike", null], ["Kaj je v mapi Slike, počedi jo", null], ["Slike"]), true, "obe pišeta v ~/Slike");
  });
  it("nalogo, ki samo bere, lastnikov popravek spremeni v pisanje; »hvala« in »da« ne", async () => {
    for (const [sporocilo, prav] of [["Izbriši dvojnike", true], ["Počedi jo", true], ["Hvala lepa", false], ["Da", false]] as const) {
      const dir = await mkdtemp(path.join(tmpdir(), "lina-g4-"));
      try {
        const odpri = async (cilj: string, sporocila: string[]) => {
          const { id } = await odpriProjekt(dir, cilj, { delovnaMapa: "/tmp/slike", potrdiTakoj: true });
          return zapisiProjekt(dir, { ...(await preberiProjekt(dir, id))!, faza: "izvajam", nalogaOrkestratorja: "o-0123456789abcdef", sporocilaLastnika: sporocila });
        };
        const [bere, pise] = [await odpri("Preglej mapo Slike", [sporocilo]), await odpri("uredi datoteke", [])];
        assert.deepEqual([!!(await drugiAktivniVMapi(dir, bere.id, "/tmp/slike")), !!(await drugiAktivniVMapi(dir, pise.id, "/tmp/slike"))], [prav, prav], sporocilo);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });
  // samoBere sam porabi za »???…« do 2 s procesorja; meja lovi samo čas, ki z dolžino raste hitreje od nje
  it("sovražno dolgo vprašanje: pod 6 s procesorja", async () => {
    for (const del of ["kaj ", "kaj? ", "lina, ", "ali ", "odpri ", "datoteka ", "v ", "?", ".\n", "\n\n", " ", "Da. "]) {
      const [a, b] = ["popravi datoteko", `${del.repeat(Math.ceil(20_000 / del.length))} datoteka`];
      const prej = process.cpuUsage();
      await trk([a, null], [b, null]);
      const { user, system } = process.cpuUsage(prej);
      assert.ok((user + system) / 1000 < 6000, `${JSON.stringify(del)}: ${Math.round((user + system) / 1000)} ms`);
    }
  });

  // drugi pregled, najdba 3: mapo določi pripraviHitriZagon, prva naloga še teče
  it("podmapa, nadmapa in naloga med dvema mapama štejejo kot ista mapa; povedana druga mapa ne zapre poti", vDomu(async (dir, dom) => {
    for (const [prva, druga, prav] of [
      ["popravi napako v skripti", "popravi napako v ~/Prejeto/a.py", false], ["popravi napako v ~/Zaprto/a.py", "popravi napako v ~/Prejeto/c.py", false],
      ["popravi napako v ~/Prejeto/a.py", "popravi napako v skripti", true], ["popravi napako v ~/Prejeto/a.py", "popravi napako v ~/Prejeto/c.py", true], ["popravi napako v skripti", "zbriši stare datoteke", true],
      ["naredi stran v mapi ~/Moji dokumenti", "popravi napako v ~/Moji\\ dokumenti/a.py", true], ["uredi datoteke v ~/Prejeto", "naredi program v mapi Prejeto", true], ["naredi program v mapi Prejeto", "naredi igro v mapi Prejeto", false],
      ["premakni pdf-je iz Prejeto v Dokumente", "popravi napako v ~/Prejeto/c.py", true], ["uredi datoteke v ~/Prejeto in ~/Dokumenti", "uredi datoteke v ~/Prejeto", true], ["uredi datoteke v ~/Prejeto", "premakni pdf-je iz Prejeto v Dokumente", true],
      ["uredi datoteke v ~/Prejeto in ~/Dokumenti", "popravi napako v ~/Slike/a.py", false], ["uredi datoteke v ~/Slike", "premakni pdf-je iz Prejeto v Dokumente", false],
      ["preglej Prejeto in Dokumente in povej, kaj je v njih", "uredi datoteke v ~/Prejeto", false], ["premakni pdf-je iz Prejeto v Dokumente", "odstrani dvojnike v Dokumentih", true],
      ["uredi datoteke v ~/Slike", "uredi datoteke v ~/Dokumenti, ne pa v ~/Slike", false], // izvzeta mapa ni mapa naloge
      ["naredi program v mapi Prejeto", "uredi datoteke v ~/Prejeto", true], ["premakni pdf-je iz Prejeto v Dokumente", "pospravi ~/Prejeto", true],
    ] as const) {
      const odpri = async (cilj: string) => {
        const { delovnaMapa } = await pripraviHitriZagon(dir, cilj, dom);
        return { delovnaMapa, id: (await odpriProjekt(dir, cilj, { delovnaMapa, potrdiTakoj: true })).id };
      };
      const a = await odpri(prva);
      const ziv = await zapisiProjekt(dir, { ...(await preberiProjekt(dir, a.id))!, faza: "izvajam", nalogaOrkestratorja: "o-0123456789abcdef" });
      const b = await odpri(druga);
      assert.equal((await drugiAktivniVMapi(dir, b.id, b.delovnaMapa))?.id === a.id, prav, `${prva} | ${druga}`);
      await zapisiProjekt(dir, { ...ziv, faza: "ni-narejeno", razlog: "ustavil" });
    }
  }, { mape: ["Dokumenti", "Prejeto", "Slike", "Moji dokumenti"], pripravi: async (dom) => { await mkdir(path.join(dom, "Zaprto"), { recursive: true }); } }));
});

/** Pregled celote 23. 12. 2026: prava pot telefona; zavrnjen je bil tudi »Izračunaj 5+6«, neodgovorjeno vprašanje pa je ustavilo vsak ukaz. */
describe("naloga s telefona ob drugi živi nalogi", () => {
  const FOTKE = "Uredi moje fotografije po letih";
  const KONCNE = ["koncano", "ustavljeno", "napaka"];
  type Klic = [string, Record<string, unknown>] | string | null;
  /** model: kaj odgovori na klic naloge (null = klic visi, naloga teče); poslji vrne »začeta« ali besedilo zavrnitve in novo nalogo ustavi. */
  const sTelefonom = (mape: string[], model: (telo: string, dom: string) => Promise<Klic> | Klic, delo: (t: { dom: string; faza: (cilj: string, prav: string) => Promise<void>; poslji: (ukaz: string, pusti?: true) => Promise<string>; izid: (ukaz: string) => Promise<{ ok: boolean; besedilo: string }> }) => Promise<void>) => vDomu(async (dir, dom, token) => {
    const praviFetch = globalThis.fetch;
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: true }, token, dir);
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const telo = String(init?.body ?? "");
      const k = telo.includes('"tools"') ? await model(telo, dom) : "V redu.";
      if (k === null) return new Promise((_da, ne) => init?.signal?.addEventListener("abort", () => ne(new Error("prekinjeno"))));
      const message = typeof k === "string" ? { content: k } : { content: null, tool_calls: [{ id: "k1", type: "function", function: { name: k[0], arguments: JSON.stringify(k[1]) } }] };
      return new Response(JSON.stringify({ choices: [{ message, finish_reason: typeof k === "string" ? "stop" : "tool_calls" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 });
    }) as typeof fetch;
    const o = orkestrator(dir), izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 20, programi: async () => [] });
    let st = 0;
    const zacni = async (besedilo: string): Promise<Array<{ vrsta: string; ok?: boolean; besedilo?: string; tek?: string }>> => {
      const dogodki: Array<{ vrsta: string; ok?: boolean; besedilo?: string; tek?: string }> = [];
      await izv.zacni({ id: `tel-${++st}`, besedilo, posiljatelj: "n-1", izvor: "asistent" }, (d) => dogodki.push(d as (typeof dogodki)[number]));
      return dogodki;
    };
    const cakaj = async (fn: () => Promise<boolean> | boolean, kaj: string) => {
      for (let i = 0; i < 1500; i++, await new Promise((r) => setTimeout(r, 20))) if (await fn()) return;
      throw new Error(`pogoj ni izpolnjen: ${kaj}`);
    };
    try {
      await delo({
        dom,
        faza: (cilj, prav) => cakaj(async () => (await o.seznam()).some((s) => s.cilj.includes(cilj) && s.faza === prav), `${cilj}: ${prav}`),
        poslji: async (ukaz, pusti) => {
          const prej = new Set((await o.seznam()).map((s) => s.id));
          const dogodki = await zacni(ukaz);
          const zavrnjena = dogodki.find((d) => d.vrsta === "izid" && d.ok === false);
          const nova = (await o.seznam()).find((s) => !prej.has(s.id));
          // telefon z imenom teka ve, kateri tek iz seznama je njegova naloga
          assert.equal(dogodki.find((d) => d.tek)?.tek, nova?.id, ukaz);
          assert.equal(!nova, !!zavrnjena, `${ukaz}: ${zavrnjena?.besedilo}`);
          if (nova && !pusti) await o.ustavi(nova.id);
          return zavrnjena?.besedilo ?? "začeta";
        },
        izid: async (ukaz) => {
          const d = await zacni(ukaz);
          await cakaj(() => d.some((x) => x.vrsta === "izid"), `izid: ${ukaz}`);
          return d.find((x) => x.vrsta === "izid") as { ok: boolean; besedilo: string };
        },
      });
    } finally {
      for (const s of await o.seznam()) if (!KONCNE.includes(s.faza)) await o.ustavi(s.id).catch(() => undefined);
      globalThis.fetch = praviFetch;
    }
  }, { mape })();
  const BREZ_PISANJA = ["Kaj je v datoteki pismo.txt?", "Koliko slik imam na disku?", "Preberi datoteko pismo.txt", "Izračunaj 5+6", "Poišči na spletu, kdaj je odprta lekarna v Kranju", "Prevedi dober dan v angleščino"];

  for (const mape of [[], ["Dokumenti"], ["Dokumenti", "Slike"]]) {
    it(`dovoljenih map ${mape.length}: naloga, ki čaka odgovor ali potrditev, ne ustavi nobenega ukaza`, async () => {
      for (const [faza, klic] of [["caka-lastnika", ["vprasaj_lastnika", { vprasanje: "Katero mapo naj uredim?" }]], ["caka-potrditev", null]] as const)
        await sTelefonom([...mape], (telo, dom) => (telo.includes(FOTKE) ? (klic as Klic) ?? ["kernel_ukaz", { ukaz: ["ls", dom] }] : null), async (t) => {
          assert.equal(await t.poslji(FOTKE, true), "začeta");
          await t.faza(FOTKE, faza);
          for (const ukaz of ["Popravi datoteko pismo.txt", "Preimenuj fotografije z dopusta", "Zapiši opombo v datoteko nakup.txt", ...BREZ_PISANJA]) assert.equal(await t.poslji(ukaz), "začeta", `${faza}: ${ukaz}`);
        });
    });
    it(`dovoljenih map ${mape.length}: ob nalogi, ki teče in piše, se začne vse, kar ne piše; drugo pisanje počaka`, () => sTelefonom([...mape], () => null, async (t) => {
      assert.equal(await t.poslji(FOTKE, true), "začeta");
      await t.faza(FOTKE, "tece");
      for (const ukaz of BREZ_PISANJA) assert.equal(await t.poslji(ukaz), "začeta", ukaz);
      assert.match(await t.poslji("Preimenuj fotografije z dopusta"), /druga naloga \(»Uredi moje fotografije po letih«\)/);
    }));
  }
  it("ob nalogi, ki teče in ne piše, se začne tudi pisanje v edini dovoljeni mapi", () => sTelefonom(["Dokumenti"], () => null, async (t) => {
    assert.equal(await t.poslji("Poišči na spletu, kdaj je odprta lekarna v Kranju", true), "začeta");
    for (const ukaz of ["Izračunaj 5+6", "Popravi datoteko pismo.txt"]) assert.equal(await t.poslji(ukaz), "začeta", ukaz);
  }));
  it("datoteka, ki jo med delom shrani lastnik, ni dokaz: izid na telefonu je neuspeh, tudi ko model trdi, da je popravil", async () => {
    for (const odgovor of ["Skripto kopija.sh sem popravila, zdaj dela s presledki.", "Skripte kopija.sh nisem mogla popraviti."])
      await sTelefonom(["Dokumenti"], async (_telo, dom) => { await writeFile(path.join(dom, "Dokumenti", "zapiski.txt"), "moje\n"); return odgovor; }, async (t) => {
        const izid = await t.izid("Popravi skripto kopija.sh v mapi ~/Dokumenti");
        assert.equal(izid.ok, false, izid.besedilo);
        assert.doesNotMatch(izid.besedilo, /✓/);
      });
  });
});

/** Tretji pregled (22. 12. 2026): »skripto, ki premakne slike iz ~/Prenosi v ~/Slike« je nastala v ~/Prenosi. »~/x« ta mapa, »+« nova pod ~/Lina-naloge, »?« vprašanje. */
describe("nov program: njegovo mapo pove samo glavni stavek", () => {
  const CILJI: ReadonlyArray<readonly [string, string]> = [
    ["napiši skripto, ki premakne slike iz ~/Prejeto v ~/Slike, in jo poženi", "+"], ["naredi program, ki bere ~/Dokumenti/a.csv", "+"], ["naredi program, ki bere ~/Dokumenti/a.csv in izpiše vsoto", "+"],
    ["napiši skripto, da premakne slike iz ~/Prejeto v ~/Slike", "+"], ["naredi program, ki briše ~/Zaprto/a.txt", "+"], ["napiši skripto, ki preimenuje slike v Slikah", "+"], ["napiši skripto, ki v mapi Slike preimenuje slike", "+"],
    ["naredi program, ki prebere ~/Dokumenti/a.csv in shrani vsoto v ~/Slike", "+"], ["naredi program, katerega vhod je ~/Dokumenti/a.csv", "+"], ["naredi program, ki bere ~/Dokumenti/a.csv, ~/Slike in ~/Prejeto", "+"],
    ["naredi program, ki bere ~/Dokumenti/a.csv, in ga shrani v ~/Prejeto", "~/Prejeto"], ["naredi program, ki bere ~/Dokumenti/a.csv. Shrani ga v ~/Prejeto.", "~/Prejeto"], ["naredi program, ki bere ~/Dokumenti/a.csv, v ~/Prejeto", "~/Prejeto"],
    ["v ~/Prejeto naredi program, ki bere ~/Dokumenti/a.csv", "~/Prejeto"], ["v Prejetem naredi program, ki bere ~/Dokumenti/a.csv", "~/Prejeto/"], ["naredi program v ~/Prejeto, ki bere ~/Dokumenti/a.csv in ~/Slike", "~/Prejeto"],
    ["naredi program, ki naj bo v ~/Prejeto", "~/Prejeto"], ["napiši skripto v Slikah, ki preimenuje slike", "~/Slike/"], ["napiši skripto v ~/Slike za ~/Slike/izlet/a.csv", "~/Slike"],
    ["naredi program v ~/Prejeto in ~/Slike", "?"], ["naredi program v ~/Prejeto ali ~/Slike", "?"], ["naredi program v ~/Prejeto ali v ~/Slike, ki bere ~/Dokumenti/a.csv", "?"], ["naredi program v Prejetem ali Slikah", "?"],
    ["create a script to move photos from ~/Prejeto to ~/Slike", "+"], ["write a script that moves photos from ~/Prejeto to ~/Slike and run it", "+"], ["build a small tool which sorts ~/Prejeto", "+"], ["create a script to back up ~/Dokumenti and save the log to ~/Slike", "+"],
    ["write a script that reads ~/Dokumenti/a.csv and save it in ~/Prejeto", "~/Prejeto"], ["create a program in ~/Prejeto that reads ~/Dokumenti/a.csv", "~/Prejeto"], ["create a script to sort ~/Slike, then save it in ~/Prejeto", "~/Prejeto"], ["create a script that lives in ~/Prejeto", "~/Prejeto"],
    ["create a program in ~/Prejeto or ~/Slike", "?"],
  ];
  const pripravi = async (dom: string) => void (await mkdir(path.join(dom, "Zaprto"), { recursive: true }));
  const kje = (m: string | null, dom: string): string => (m === null || m.startsWith(path.join(dom, "Lina-naloge") + path.sep) ? "+" : m.replace(dom, "~").replace(/^(~\/\w+)\/.+$/, "$1/"));
  it("naloga orkestratorja", vDomu(async (dir, dom) => {
    assert.ok((await pripraviHitriZagon(dir, "napiši skripto, ki premakne slike iz ~/Prejeto v ~/Slike", dom)).samodejnoUstvarjena);
    for (const [cilj, prav] of CILJI) {
      const r = await pripraviHitriZagon(dir, cilj, dom);
      assert.equal(r.vprasanje ? "?" : kje(r.delovnaMapa, dom), prav, cilj);
    }
  }, { pripravi }));
  it("programerska pot (program s preizkusi)", vDomu(async (dir, dom) => {
    for (const [cilj, prav] of CILJI) {
      const r = await mapaProgramerske(dir, cilj, zapisanePoti(cilj, dom)[0] ?? null, false, dom);
      assert.equal("vprasanje" in r ? "?" : kje(r.mapa, dom), prav, cilj);
    }
    assert.match(JSON.stringify(await mapaProgramerske(dir, "naredi program v ~/Prejeto in ~/Slike", path.join(dom, "Prejeto"), false, dom)), /v katero mapo naj dam nov projekt/);
  }, { pripravi }));
});

describe("ime podmape, ime z napako in sovražno dolgo besedilo (tretji pregled)", () => {
  const izid = async (dir: string, dom: string, cilj: string): Promise<string> => {
    const r = await pripraviHitriZagon(dir, cilj, dom);
    return r.vprasanje ? `? ${r.vprasanje.sl}` : r.delovnaMapa?.replace(dom, "~") ?? "!";
  };
  it("podmapa dovoljene mape do dve ravni: ta mapa, istoimenski sta vprašanje; »v Prejto« vpraša z imenom mape", vDomu(async (dir, dom) => {
    for (const [cilj, prav] of [
      ["poišči dvojnike v Računih", /^~\/Dokumenti$/], ["iz Pogodb izpiši datume", /^~\/Dokumenti$/], ["zbriši dvojnike v Izletih", /^\? .*map z imenom Izleti je več/],
      ["poišči dvojnike v Prejto", /^\? .*ne vem, ali misliš ~\/Prejeto\. .*»… v "~\/Prejeto"«/], ["premakni slike iz Prejto v Slike", /^\? .*~\/Prejeto/], ["v mapi Slkie zbriši dvojnike", /^\? .*~\/Slike/], ["naredi program v Dokumntih", /^\? .*~\/Dokumenti/], ["find duplicates in Prejto", /^\? .*~\/Prejeto/],
      ["poišči restavracijo v Zagrebu in napiši seznam", /^!$/], ["uredi besedilo v sliki", /^!$/], ["povzemi novice iz Slovenije", /^!$/], ["pošlji mail v Projektni skupini", /^!$/], ["preveri nastavitve v Prenosnem računalniku", /^!$/], ["poišči dokument v Glasbeni šoli", /^!$/], ["shrani v Prejto datoteko", /^\? .*~\/Prejeto/], ["ustvari mapo Prejto", /^!$/],
    ] as const)
      assert.match(await izid(dir, dom, cilj), prav, cilj);
  }, { pripravi: async (dom) => { for (const m of ["Dokumenti/Računi", "Dokumenti/Arhiv/Pogodbe", "Dokumenti/Izleti", "Slike/Leto/Izleti", "Projekti", "Prenosi", "Glasba"]) await mkdir(path.join(dom, m), { recursive: true }); } }));
  it("20.000 sovražnih znakov pod 3 s procesorja; več kot 100 poti ali map je vprašanje", vDomu(async (dir, dom) => {
    for (const del of ["~/", "/a", "~/a ", " /a", "/a/b ", "v Prejeto ", "v Prejto ", "mapa ", "v mapi X ", "\"~/a", "$HOME ", "~/a,", "»/a ", "../", "a/", "~x/", "/tmp/a b ", "ki ~/a ", ", in jo ", "~/Slike stare ", "\n~/", "že ne v ~/a "]) for (const zacetek of ["", "naredi program "]) {
      const s = (zacetek + del.repeat(Math.ceil(20_000 / del.length))).slice(0, 20_000);
      const prej = process.cpuUsage();
      const r = await pripraviHitriZagon(dir, s, dom);
      const { user, system } = process.cpuUsage(prej);
      // izmerjeno 1,1 s, ob polnem računalniku 1,7 s (26. 12. 2026); kvadraten čas je nekajkrat nad mejo
      assert.ok((user + system) / 1000 < 3000, `${JSON.stringify(zacetek + del)}: ${Math.round((user + system) / 1000)} ms`);
      if (/^(?:~\/a |v Prejeto |v Prejto )$/.test(del) && !zacetek) assert.match(r.vprasanje?.sl ?? "", /več kot 100 poti/, del);
    }
    assert.equal((await pripraviHitriZagon(dir, "preglej ~/Prejeto/a.txt ".repeat(90), dom)).vprasanje, undefined);
  }));
});

describe("opis programa: veznik v zapisani poti je del imena, veznik ob ločilu je še vedno veznik (pregleda 27. 12. 2026)", () => {
  /** Kar ostane od naročila; »⏎« je odrezani opis. */
  const ostane = (c: string): string => brezOpisaPrograma(c, 0).replace(/\n+/g, "⏎");
  it("naslov URL v narekovajih ni mapa: opis za njim se odreže, tudi z apostrofom (pregled 27. 12., LOW)", () => {
    for (const c of ["napiši skripto za 'http://x.si/a'ov vir, ki bere Dokumenti/x.txt in slike otrok'.", "write a script for 'http://x.si/a that reads ~/Dokumenti/x.txt' please"]) {
      assert.doesNotMatch(ostane(c), /Dokumenti/, c);
      assert.match(ostane(c), /⏎/, c);
    }
    for (const c of ['napiši skripto v "file:///srv/moja da mapa/x"', 'write a script in "file:///srv/k/plan that works/x"']) assert.equal(ostane(c), c, "file:// je pot: veznik v njej ni opis");
    assert.equal(ostane("napiši skripto v '/srv/a'ki bere ~/b'"), "napiši skripto v '/srv/a'⏎", "varovalo: nova pot z ~ za presledkom konča izjemo apostrofa");
  });
  it("nova pot za apostrofom in veznik v naslovu URL še vedno začneta opis (Grok 27. 12., potrjeno proti HEAD)", () => {
    for (const [c, pricakovano] of [
      ["Odpri '/opt/x'da preberi ../Skrivno'", "Odpri '/opt/x'⏎"],
      ["Open '/opt/x'that reads ../Secret'", "Open '/opt/x'⏎"],
      ["Odpri '/opt/x'da preberi D:\\Skrivno'", "Odpri '/opt/x'⏎"],
      ["Odpri '/opt/x'da preberi file:///Skrivno/a'", "Odpri '/opt/x'⏎"],
      ["Preberi https://navodila.si/ki odpre ~/Skrivno", "Preberi https://navodila.si/⏎"],
      ["Read https://docs.example.com/that explains ~/Secret", "Read https://docs.example.com/⏎"],
      ["napiši skripto za https://navodila.si/ki bere ~/Skrivno", "napiši skripto za https://navodila.si/⏎"],
    ] as const) assert.equal(ostane(c), pricakovano, c);
  });
  it("(R) veznik brez presledka ob ločilu začne opis: pot iz opisa ni mapa programa", () => {
    for (const [c, pricakovano] of [
      ["napiši skripto-ki bere /srv/b", "napiši skripto-⏎"],
      ["write a script that-reads /srv/b", "write a script ⏎"],
      ["write a script to/from /srv/b in ~/a", "write a script ⏎"],
      ["napiši skripto v ~/a, da/ne bere /srv/b", "napiši skripto v ~/a, ⏎"],
      ["napiši skripto v ~/a ki/ko bere /srv/b", "napiši skripto v ~/a ⏎"],
      ["write a script in ~/a which/when reads /srv/b", "write a script in ~/a ⏎"],
      ["napiši skripto v ~/a ...ki bere /srv/b", "napiši skripto v ~/a ...⏎"],
      ["napiši skripto v ~/a,ki bere /srv/b", "napiši skripto v ~/a,⏎"], // veznik prilepljen na pot: žeton poti ga ne sme pogoltniti
      ["napiši skripto v ~/a(ki bere /srv/b)", "napiši skripto v ~/a(⏎"],
      ["napiši skripto v ~/a...ki bere /srv/b", "napiši skripto v ~/a...⏎"],
      ["napiši skripto v ~/a…ki bere /srv/b", "napiši skripto v ~/a…⏎"],
      ["napiši skripto v ~/a:ki bere /srv/b", "napiši skripto v ~/a:⏎"],
      ["napiši skripto v ~/a!da bere /srv/b", "napiši skripto v ~/a!⏎"],
    ] as const) assert.equal(ostane(c), pricakovano, c);
    assert.deepEqual(zapisanePoti(brezOpisaPrograma("napiši skripto-ki bere /srv/b", 0), DOM), []);
  });
  it("(O) veznik v poti v narekovajih ali s posebnimi znaki ne odreže poti", () => {
    for (const c of [
      'napiši skripto v "~/slike ki jih imam/nova"', 'napiši skripto v "~/a (da)/nova"', "napiši skripto v ~/zaprto/x'da/nova", 'write a script in "/srv/k/plan that works/zaprto"',
      'napiši skripto v "/srv/moja da mapa/x"', "napiši skripto v /srv/a+da+b/x", "napiši skripto v '/srv/a ki b/x'", "napiši skripto v »~/a da b/x«", "napiši skripto v „~/a da b/x“",
      'write a script in "C:\\to do\\x"', "napiši skripto v ~/to\\ do/x", "napiši skripto v $HOME/da/x", "napiši skripto v file:///srv/da/x", "napiši skripto za https://x.si/da/b",
      // ostati morajo (CI 27. 12. 2026 in prej)
      "napiši skripto v /srv/k/dom-Da9C7Y/zaprto/nova.", "napiši skripto v /srv/da/x", "napiši skripto v ~/.da/x", "napiši skripto v /srv/x.da", "write a script and save it to ~/a", 'write a script in "~/Things to do/x"',
    ]) assert.equal(ostane(c), c, c);
    assert.deepEqual(zapisanePoti(brezOpisaPrograma('napiši skripto v "/srv/moja da mapa/x", ki bere /srv/b', 0), DOM), ["/srv/moja da mapa/x"]);
  });
  it("pravi veznik za potjo, narekovajem ali oklepajem še vedno začne opis", () => {
    for (const [c, pricakovano] of [
      ["napiši skripto v ~/a, ki naj bere /srv/b", "napiši skripto v ~/a, ⏎"],
      ["napiši skripto v ~/a/ da bere /srv/b", "napiši skripto v ~/a/ ⏎"],
      ['napiši skripto v "~/a" ki bere /srv/b', 'napiši skripto v "~/a" ⏎'],
      ["napiši skripto (v ~/a) da bere /srv/b", "napiši skripto (v ~/a) ⏎"],
      ["napiši skripto v »~/a da b/x«, ki bere /srv/b", "napiši skripto v »~/a da b/x«, ⏎"],
      ['napiši skripto v "~/a ki bere /srv/b', 'napiši skripto v "~/a ⏎'], // narekovaj brez zaključka: pot sega do presledka
      ['napiši skripto v "~/a ki\nbere "/srv/b"', 'napiši skripto v "~/a ⏎bere "/srv/b"'], // zaključek v drugi vrstici ne šteje
    ] as const) assert.equal(ostane(c), pricakovano, c);
  });
  it("ime mape v narekovajih za besedo mapa/folder je ime, narekovan opis programa pa opis", () => {
    for (const [c, pricakovano] of [
      ['napiši skripto v mapi "moja da mapa"', 'napiši skripto v mapi "moja da mapa"'],
      ["napiši skripto v mapi z imenom 'to do'", "napiši skripto v mapi z imenom 'to do'"],
      ["napiši skripto v mapo »slike ki jih imam«, ki bere /srv/b", "napiši skripto v mapo »slike ki jih imam«, ⏎"],
      ['write a script in the folder "plan that works" that reads /srv/b', 'write a script in the folder "plan that works" ⏎'],
      ['write a script in a directory named "which one" which reads /srv/b', 'write a script in a directory named "which one" ⏎'],
      // ni ime mape: opis v narekovajih, narekovaj brez zaključka, ime čez vrstico
      ['napiši program "ki pozdravi"', 'napiši program "⏎'],
      ['napiši skripto v ~/a "ki bere /srv/b"', 'napiši skripto v ~/a "⏎'],
      ['napiši skripto v mapi "da bere /srv/b', 'napiši skripto v mapi "⏎'],
      ['napiši skripto v mapi "moja\nda bere "/srv/b"', 'napiši skripto v mapi "moja⏎'], // prelom se zlije z odrezanim opisom
    ] as const) assert.equal(ostane(c), pricakovano, c);
  });
  // RAZLOG: apostrof v poti z enojnimi narekovaji ni ločljiv od zaključnega narekovaja brez tveganja, da se dve poti zlijeta; opis se ne odreže v imenu, pot pa bere poti() kot prej
  it("apostrof v poti v enojnih narekovajih: veznik za njim ni začetek opisa, zapisana pot ostane kot prej (do prvega narekovaja)", () => {
    for (const [c, pricakovano, pot] of [
      ["napiši skripto v '/srv/x'da y/nova', ki bere /srv/b", "napiši skripto v '/srv/x'da y/nova', ⏎", "/srv/x"],
      ["napiši skripto v '/srv/x'da y/nova'", "napiši skripto v '/srv/x'da y/nova'", "/srv/x"],
      ["napiši skripto v '/srv/a' ki bere '/srv/b'", "napiši skripto v '/srv/a' ⏎", "/srv/a"],
      ["napiši skripto v '/srv/a', '/srv/c' ki bere '/srv/b'", "napiši skripto v '/srv/a', '/srv/c' ⏎", "/srv/a"],
      ["napiši skripto v '/srv/a'ki bere /srv/b", "napiši skripto v '/srv/a'⏎", "/srv/a"], // takega zaključka ni: velja prvi narekovaj kot prej
      // za narekovajem se začne nova pot ali nov narekovaj: prvi narekovaj je zaključni, veznik za njim začne opis
      ["napiši skripto v '/srv/a'ki bere '/srv/b'", "napiši skripto v '/srv/a'⏎", "/srv/a"],
      ["napiši skripto v '/srv/a'da /srv/b' bere", "napiši skripto v '/srv/a'⏎", "/srv/a"],
      ["napiši skripto v '/srv/a'ki bere 'b.txt'", "napiši skripto v '/srv/a'⏎", "/srv/a"],
    ] as const) {
      assert.equal(ostane(c), pricakovano, c);
      assert.equal(zapisanePoti(brezOpisaPrograma(c, 0), DOM)[0], pot, c);
    }
  });
  it("zaključni narekovaj ne pogoltne druge poti: dve narekovani poti ostaneta dve", () => {
    for (const [c, pricakovano] of [
      ['zbriši "~/Dokumenti"-je in "~/zaprto/x"', [`${DOM}/Dokumenti`, `${DOM}/zaprto/x`]],
      ['{"a":"/srv/a"}, "/srv/b"', ["/srv/a", "/srv/b"]],
      ['**"/srv/a"** in "/srv/b"', ["/srv/a", "/srv/b"]],
      ['"/srv/a"ki bere "/srv/b"', ["/srv/a", "/srv/b"]],
      ["'/srv/a'ki bere '/srv/b'", ["/srv/a", "/srv/b"]],
      ["'/srv/a'ki bere '~/b'", ["/srv/a", `${DOM}/b`]],
      ["poglej '/srv/a'-jevo mapo in 'b'", ["/srv/a"]],
      ["'/srv/a'ki bere 'b.txt'", ["/srv/a"]],
      ["'/srv/a'da /srv/b' ki bere /srv/c", ["/srv/a", "/srv/b", "/srv/c"]],
      ["'/srv/x'da y/nova' in '/srv/b'", ["/srv/x", "/srv/b"]],
      ["'/srv/it's mine/x' in '/srv/b'", ["/srv/it", "/srv/b"]],
    ] as const) assert.deepEqual(zapisanePoti(c, DOM), pricakovano, c);
  });
  it("neodvisni pregled 27. 12. 2026: apostrof za narekovano mapo ne zlije poti (mape cilja in prepoved ostanejo vidne)", async () => {
    const dom = await realpath(await mkdtemp(path.join(tmpdir(), "lina-apostrof-")));
    try {
      const [delo, zaprto] = [path.join(dom, "delo"), path.join(dom, "zaprto")];
      for (const m of [delo, zaprto]) { await mkdir(m); await writeFile(path.join(m, "a.txt"), "x\n"); }
      for (const [c, mape] of [
        ["clean up '~/delo's files, keep the kids' photos", [delo]],
        ["uredi '~/delo'in (~/zaprto) b'", [delo, zaprto]],
        ["uredi ~/delo, a '~/zaprto'ne diraj, kids' stvari", [delo, zaprto]],
      ] as const) {
        assert.deepEqual(zapisanePoti(c, dom), mape, c);
        assert.deepEqual(mapeCilja(c, [delo, zaprto], dom, []), mape, c);
        const n = krajiNarocila([c], { dovoljene: [delo, zaprto], dom, vpisane: [] });
        assert.deepEqual([dovoljenZapis(n, path.join(delo, "a.txt")), dovoljenZapis(n, path.join(zaprto, "a.txt"))], [false, false], c);
      }
    } finally {
      await rm(dom, { recursive: true, force: true });
    }
  });
  it("neodvisni pregled: druga pot v narekovajih, ločilo z veznikom v narekovani poti, narekovan opis s potjo za besedo mapa", () => {
    for (const [c, pricakovano] of [
      ['napiši skripto v "/srv/a" in "/srv/moja da mapa/x", ki bere /srv/b', 'napiši skripto v "/srv/a" in "/srv/moja da mapa/x", ⏎'], // zaključek druge poti se išče znova
      ['napiši skripto v "~/a,da b/x"', 'napiši skripto v "~/a,da b/x"'], // »,da « je veznik samo zunaj narekovajev
      ["napiši skripto v '/srv/a,da b/x' ki bere /srv/b", "napiši skripto v '/srv/a,da b/x' ⏎"],
      ['write a script in the folder "that reads ~/delo/x" and saves', 'write a script in the folder "⏎'], // opis s potjo ni ime mape
      ['napiši skripto v mapi "da bere ~/zaprto/x" in ~/delo', 'napiši skripto v mapi "⏎'],
      [`napiši skripto v mapi "${"da ".repeat(21)}"`, 'napiši skripto v mapi "⏎'], // nad 60 znakov ni ime
    ] as const) assert.equal(ostane(c), pricakovano, c);
  });
  it("naključni stavki (seme 2712): znana pot ostane znak za znakom, opis z drugo potjo je odrezan; brez diska", () => {
    let seme = 2712;
    const nakljucno = (n: number): number => { // mulberry32
      seme = (seme + 0x6d2b79f5) | 0;
      let t = Math.imul(seme ^ (seme >>> 15), 1 | seme);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (((t ^ (t >>> 14)) >>> 0) % n);
    };
    const izberi = <T>(a: readonly T[]): T => a[nakljucno(a.length)]!;
    const GOLI = ["da", "ki", "to", "that", "which", "kateri", ".da", "x.da", "dom-Da9C7Y", "dom-ki74lv", "a+da+b", "x'da", "to-do", "dom_da9", "(da)", "nova", "Slike"];
    const S_PRESLEDKI = [...GOLI, "ki jih imam", "plan that works", "moja da mapa", "Things to do", "a (da) b", "to which", "a,ki"]; // »a,ki« brez narekovajev na koncu poti je »~/a,ki bere«: velja za veznik
    const KOREN = ["~/", "/srv/", "$HOME/", "/"];
    const NAREKOVAJI = [['"', '"'], ["'", "'"], ["»", "«"], ["„", "“"]] as const;
    const pot = (imena: readonly string[]): string => izberi(KOREN) + Array.from({ length: 1 + nakljucno(4) }, () => izberi(imena)).join("/");
    for (let k = 0; k < 400; k++) {
      const [odpri, zapri] = izberi(NAREKOVAJI);
      const znana = nakljucno(2) ? pot(GOLI) : `${odpri}${pot(S_PRESLEDKI.filter((i) => !i.includes(zapri)))}${zapri}`;
      const en = nakljucno(2) === 1;
      const glava = `${en ? "write a script in" : "napiši skripto v mapi"} ${znana}${izberi([" ", ", "])}`;
      const opis = `${izberi(en ? ["that", "which"] : ["ki", "da", "katera"])} ${en ? "reads" : "bere"} ${pot(GOLI)}`;
      assert.equal(brezOpisaPrograma(glava + opis, 0), glava + "\n".repeat(opis.length), `${k}: ${glava}${opis}`);
    }
  });
  it("100 000 poti z odprtim narekovajem ne upočasni branja (razponi so linearni)", () => {
    const t = performance.now();
    brezOpisaPrograma(' "/a'.repeat(100_000), 0); // brez pomnjenja zaključka bi vsaka pot iskala do konca besedila
    brezOpisaPrograma(" »/a".repeat(100_000), 0);
    brezOpisaPrograma("/da-".repeat(20_000), 0);
    assert.ok(performance.now() - t < 2000, `${Math.round(performance.now() - t)} ms`);
  });
});
