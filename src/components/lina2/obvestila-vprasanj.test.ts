/**
 * Lastnik 27. 12. 2026, tocka B: sistemsko obvestilo racunalnika na ID vprasanja - za VSAKO novo (tudi zanke zaslona, tudi ko stevilo ne
 * naraste), zaprto ob zaprtju, klik samo odpre kartico, besedilo splosno, »Ne moti« tiho. Grok 10: poplava ne zamenja obvestila drugega vprasanja.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { t2 } from "./besedila.ts";
import { ciljKlikaObvestila, idElementaVprasanja, ID_NADZORA_ZANKE, izidOdgovora, moznostiObvestila, poisciKarticoZaslona, pokaziKartico, uskladiObvestila, zeOdgovorjeno, type ObvestiloNamizja } from "./obvestila-vprasanj.ts";

function lazna() {
  const dnevnik: string[] = [];
  const odprta = new Map<string, ObvestiloNamizja>();
  const ustvari = (id: string): ObvestiloNamizja => (dnevnik.push(`odpri ${id}`), { close: () => void dnevnik.push(`zapri ${id}`), onclick: null });
  return { dnevnik, odprta, ustvari };
}

test("B: eno se zapre in drugo nastane v istem krogu (stevilo enako) -> staro obvestilo zaprto, novo odprto", () => {
  const { dnevnik, odprta, ustvari } = lazna();
  uskladiObvestila(odprta, [{ id: "a", zaslon: false }], ustvari);
  uskladiObvestila(odprta, [{ id: "b", zaslon: true }], ustvari);
  assert.deepEqual(dnevnik, ["odpri a", "zapri a", "odpri b"], "tudi vprasanje zanke zaslona dobi obvestilo");
  uskladiObvestila(odprta, [{ id: "b", zaslon: true }], ustvari);
  assert.equal(dnevnik.length, 3, "isto vprasanje ne obvesti dvakrat");
  uskladiObvestila(odprta, [], ustvari);
  assert.deepEqual([dnevnik.at(-1), odprta.size], ["zapri b", 0], "zaprto na katerikoli napravi -> obvestilo se zapre");
});

test("B/Grok 10: vsako vprasanje ima svoje obvestilo (svoja oznaka), poplava nobenega ne zamenja; brez dovoljenja nic in brez napake", () => {
  const { dnevnik, odprta, ustvari } = lazna();
  const caka = Array.from({ length: 25 }, (_x, i) => ({ id: `v${i}`, zaslon: i % 2 === 0 }));
  uskladiObvestila(odprta, caka, ustvari);
  assert.equal(dnevnik.filter((d) => d.startsWith("odpri")).length, 25);
  assert.equal(dnevnik.filter((d) => d.startsWith("zapri")).length, 0);
  assert.equal(new Set(caka.map((v) => moznostiObvestila(v.id, false, "sl").tag)).size, 25);
  const brez = new Map<string, ObvestiloNamizja>();
  uskladiObvestila(brez, caka, () => null);
  assert.equal(brez.size, 0);
  // napaka zapiranja (obvestilo je uporabnik ze zaprl) ne ustavi ostalih
  const m = new Map<string, ObvestiloNamizja>([["x", { close: () => { throw new Error("zaprto"); }, onclick: null }]]);
  uskladiObvestila(m, [{ id: "y", zaslon: false }], ustvari);
  assert.deepEqual([...m.keys()], ["y"]);
});

test("obvestilo, ki ostane, ne ostane za Lino: ob zaprtju okna ali strani se zapre", () => {
  const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");
  const { dnevnik, odprta, ustvari } = lazna();
  uskladiObvestila(odprta, [{ id: "a" }, { id: "b" }], ustvari);
  const telo = /\n    const zapriVsa = \(\) => (uskladiObvestila\([^\n]*\));\n/.exec(okvir)?.[1] ?? "";
  new Function("uskladiObvestila", "odprta", telo)(uskladiObvestila, odprta);
  assert.deepEqual([dnevnik.slice(2), odprta.size], [["zapri a", "zapri b"], 0]);
  assert.match(okvir, /window\.addEventListener\("pagehide", zapriVsa\);/);
  // streznik ne odgovarja: vprasanje lahko medtem potece in na obvestilo ni mogoce odgovoriti; ko se vrne, cakajoce dobi novo
  assert.match(okvir, /await stanjeVprasanjAgentovFn\(\)[^\n]*\.catch\(zapriVsa\);/);
  assert.match(okvir, /ziv = false;\n      window\.removeEventListener\("pagehide", zapriVsa\);\n      zapriVsa\(\);/);
});

test("B: besedilo je splosno (brez vsebine, poti in skrivnosti), ostane do odgovora; ob »Ne moti« tiho in ne ostane", () => {
  for (const jezik of ["sl", "en"] as const) {
    const m = moznostiObvestila("0123456789abcdef", true, jezik);
    assert.deepEqual([m.silent, m.requireInteraction, m.tag], [true, false, "lina-vprasanje-0123456789abcdef"]);
    assert.equal(m.body, t2("obvestiloPotrditveTelo", jezik));
    assert.doesNotMatch(m.body, /Računalnik|Computer|10 min|\//);
    const navadno = moznostiObvestila("a", false, jezik);
    assert.deepEqual([navadno.silent, navadno.requireInteraction], [false, true], "lastnik 28. 12. 2026: ostane, dokler vprasanje caka");
  }
  assert.notEqual(t2("obvestiloPotrditveTelo", "sl"), t2("obvestiloPotrditveTelo", "en"));
});

test("B: id kartice je ID vprasanja; zaslon gre na Domov (kartica potrditve), drugo na Racunalnik", () => {
  assert.equal(idElementaVprasanja("0123456789abcdef"), "lina-vprasanje-0123456789abcdef");
  assert.deepEqual([ciljKlikaObvestila(false), ciljKlikaObvestila(true)], ["racunalnik", "domov"]);
});

test("B: kartica zanke se najde sele, ko je v drevesu; brez nje skok ne sme trditi, da je odprta", () => {
  const prazno = { querySelector: () => null } as unknown as ParentNode;
  assert.equal(poisciKarticoZaslona(prazno), null);
  const potrditev = { id: "p" } as unknown as HTMLElement;
  const zPotrditvijo = {
    querySelector: (s: string) => (s === "[data-potrditev]" ? potrditev : null),
  } as unknown as ParentNode;
  assert.equal(poisciKarticoZaslona(zPotrditvijo), potrditev);
  const plosca = { id: ID_NADZORA_ZANKE } as unknown as HTMLElement;
  const samoPlosca = {
    querySelector: (s: string) => (s === `#${ID_NADZORA_ZANKE}` ? plosca : null),
  } as unknown as ParentNode;
  assert.equal(poisciKarticoZaslona(samoPlosca), plosca);
});

test("skok oznaci in fokusira TO kartico, oznaka po 2 s izgine", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const klici: string[] = [];
  const e = { dataset: {} as Record<string, string>, scrollIntoView: (m: { block: string }) => klici.push(`pomik ${m.block} ${e.dataset.poudarek === ""}`), focus: () => klici.push("fokus") };
  pokaziKartico(e as unknown as HTMLElement);
  assert.deepEqual([klici, e.dataset], [["pomik start true", "fokus"], { poudarek: "" }], "na zacetek kartice (lahko je visja od svojega okvirja, branje steje od zacetka); oznaka je ze pred pomikom, ker nosi odmik za obrobo");
  t.mock.timers.tick(2000);
  assert.deepEqual(e.dataset, {});
  assert.match(readFileSync(new URL("./lina2.css", import.meta.url), "utf8"), /\[data-poudarek\] \{[^}]*scroll-margin-top: /);
  // vsi skoki na mesto, ki caka odlocitev, gredo skozi isto funkcijo (obvestilo, »Čaka tebe« na Domovu, »Čaka tebe« v seji)
  for (const [ime, klic] of [["okvir", "pokaziKartico(e);"], ["racunalnik", "pokaziKartico(vrstica);"], ["pogovor", "if (e) pokaziKartico(e);"], ["seje", "if (e) pokaziKartico(e);"]])
    assert.ok(readFileSync(new URL(`./${ime}.tsx`, import.meta.url), "utf8").includes(klic!), ime);
});

test("ponovni skok na isto kartico podaljsa poudarek; vsaka kartica ima svojega", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const kartica = () => ({ dataset: {} as Record<string, string>, scrollIntoView() {}, focus() {} });
  const [a, b] = [kartica(), kartica()];
  const skoci = (e: ReturnType<typeof kartica>) => pokaziKartico(e as unknown as HTMLElement);
  skoci(a);
  t.mock.timers.tick(1500);
  skoci(a);
  skoci(b);
  t.mock.timers.tick(1999);
  assert.deepEqual([a.dataset, b.dataset], [{ poudarek: "" }, { poudarek: "" }]);
  t.mock.timers.tick(1);
  assert.deepEqual([a.dataset, b.dataset], [{}, {}]);
});

test("kar odpre doloceno vsebino, prezre zapomnjeni polozaj strani: obnova drsnika pride za skokom in bi ga prestavila drugam", () => {
  const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");
  // vsak klic s svojo okolico: enaka vrstica drugje bi sicer skrila klic brez skoka
  for (const klic of ['setIzbranKlic(sid);\n    pojdi("klic", true)', ': t2("obvestilaNic")} onClick={() => pojdi("klic", true)}>', 'setOdpriSejo(Date.now());\n    pojdi("racunalnik", true)', 'pojdi("domov", true);\n    setOdpriPozornost(', "pojdi(ciljKlikaObvestila(zaslon), true)", 'setNovaNaloga(Date.now()); pojdi("racunalnik", true)', 'if (aktivnaStran !== "domov") pojdi("domov", true);\n                setOdpriPozornost(', 'pojdi(z, z === "racunalnik" || z === "klic")'])
    assert.ok(okvir.includes(klic), klic);
  assert.doesNotMatch(okvir, /pojdiRef\.current\("domov"\)/, "tudi obvestilo o posodobitvi pokaze pas na vrhu Domova");
});

test("obnova polozaja strani: meni in zagon ga vrneta, sidro ali druga stran v vmesnem casu pa imata prednost", () => {
  const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");
  const telo = /\n  function obnoviDrsnik\(cilj: Stran\) \{([\s\S]*?)\n  \}/.exec(okvir)?.[1] ?? "";
  const pomiki = (naslov: string, poznejsiNaslov: string) => {
    const y: number[] = [];
    let zamik = () => {};
    const okno = { location: { hash: naslov }, scrollTo: (m: { top: number }) => y.push(m.top), requestAnimationFrame: (f: () => void) => f(), setTimeout: (f: () => void) => { zamik = f; } };
    new Function("window", "drsniki", "cilj", telo)(okno, { current: { nastavitve: 700 } }, "nastavitve");
    okno.location.hash = poznejsiNaslov;
    zamik();
    return y;
  };
  assert.deepEqual(pomiki("#nastavitve", "#nastavitve"), [0, 700], "meni");
  assert.deepEqual(pomiki("", ""), [0, 700], "zagon: naslov je prazen, Lina se vrne na staro mesto");
  assert.deepEqual(pomiki("#nastavitve", "#nast-mozgani"), [0], "»Kaj potrebuje tebe« in izbira mozganov odpreta razdelek s sidrom");
  assert.deepEqual(pomiki("#nastavitve", "#domov"), [0], "vmes odprta druga stran");
});

test("skok pozabi stari polozaj tudi v shrambi; pocasi nalozen spomin ne prestavi strani, ki jo je lastnik ze odprl", () => {
  const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");
  const pojdi = /\n  function pojdi\(cilj: Stran, skok = false\) \{([\s\S]*?)\n  \}/.exec(okvir)?.[1] ?? "";
  const [, prej, obNalozenem] = /\n  useEffect\(\(\) => \{((?:(?!\n  \}, )[\s\S])*?)\n    void naloziSpomin\(\)\.then\(\(sp\) => \{([\s\S]*?)\n    \}\);/.exec(okvir) ?? [];
  // zagon Line: spomin pozna Nastavitve na 700 in Klice na 233; kliki se zgodijo, preden se nalozi
  const strani = ["domov", "klic", "nastavitve"];
  const zagon = (naslov: string, kliki: Array<[string, boolean]> = [], pozneje: Array<[string, boolean]> = [], sidro = "") => {
    let hash = naslov.startsWith("#") ? naslov : "";
    const window = { location: { search: naslov.startsWith("?") ? naslov : "", get hash() { return hash; }, set hash(v: string) { hash = `#${v}`; } } };
    const [drsniki, prikazana, shranjeno, obnovljeno]: [{ current: Record<string, number> }, { current: string }, object[], Array<[string, number]>] = [{ current: {} }, { current: strani.find((s) => [`#${s}`, `?stran=${s}`].includes(naslov)) ?? "domov" }, [], []];
    const okolje = {
      window, drsniki, prikazana, aktivnaStran: prikazana.current, spominNalozen: { current: false }, preskociObisk: { current: null }, nacin: "", veljavnaStran: (c: string) => c, zapomniSi: (p: object) => shranjeno.push(p),
      setStran: (v: string) => { prikazana.current = v; }, obnoviDrsnik: (v: string) => obnovljeno.push([v, drsniki.current[v] ?? 0]),
    };
    const pozeni = (telo: string, se: object) => new Function(...Object.keys({ ...okolje, ...se }), `return ${stripTypeScriptTypes(`(() => {${telo}\n})()`)}`)(...Object.values({ ...okolje, ...se }));
    const nalozi = pozeni(`${prej}\nreturn (sp) => {${obNalozenem}\n};`, {});
    for (const [cilj, skok] of kliki) pozeni(pojdi, { cilj, skok });
    if (sidro) window.location.hash = sidro;
    nalozi({ stran: "nastavitve", drsniki: { nastavitve: 700, klic: 233 } });
    for (const [cilj, skok] of pozneje) pozeni(pojdi, { cilj, skok });
    return { stran: prikazana.current, shranjeno, obnovljeno, drsniki: drsniki.current };
  };
  assert.deepEqual(zagon(""), { stran: "nastavitve", shranjeno: [], obnovljeno: [["nastavitve", 700]], drsniki: { nastavitve: 700, klic: 233 } }, "brez izbire: kjer je lastnik ostal");
  assert.deepEqual(zagon("", [["klic", false]]), { stran: "klic", shranjeno: [{ stran: "klic" }], obnovljeno: [["klic", 0]], drsniki: { nastavitve: 700, klic: 233 } }, "klik v meniju med nalaganjem");
  assert.deepEqual([zagon("", [["domov", false]]).stran, zagon("", [["domov", false]]).shranjeno], ["domov", [{ stran: "domov" }]], "tudi klik na stran, ki je ze odprta");
  assert.deepEqual(zagon("", [["klic", true]]), { stran: "klic", shranjeno: [{ drsniki: { klic: 0 } }, { stran: "klic" }], obnovljeno: [["klic", 0]], drsniki: { nastavitve: 700, klic: 0 } }, "skok: stari polozaj je pozabljen tudi v shrambi");
  for (const oblika of ["#", "?stran="]) {
    assert.deepEqual([zagon(`${oblika}klic`).stran, zagon(`${oblika}klic`).shranjeno], ["klic", [{ stran: "klic" }]], "izrecen zacetek je stran, kjer je lastnik zdaj");
    assert.deepEqual([zagon(`${oblika}neznano`).stran, zagon(`${oblika}neznano`).shranjeno], ["domov", []], "neznan naslov pokaze Domov, zapomnjene strani pa ne prepise");
  }
  assert.deepEqual(zagon("#neznano", [["klic", false]]).shranjeno, [{ stran: "klic" }], "klik po neznanem naslovu je izbira");
  for (const izbrano of [zagon("", [["nastavitve", false]], [], "podokno"), zagon("#nastavitve", [], [], "podokno")]) assert.deepEqual([izbrano.stran, izbrano.shranjeno], ["nastavitve", [{ stran: "nastavitve" }]], "sidro znotraj strani izbire ne prekrije");
  assert.deepEqual(zagon("", [], [["klic", false], ["klic", true]]).obnovljeno, [["nastavitve", 700], ["klic", 233], ["klic", 0]], "po nalaganju: meni vrne polozaj, skok ga pozabi pred obnovo");
});

test("izid po odgovoru pride iz zapisa na strezniku, ne iz kliknjenega gumba", () => {
  assert.equal(izidOdgovora({ stanje: "dovoljeno", kdo: "lastnik" }), "vaPoDovoljeno");
  assert.equal(izidOdgovora({ stanje: "zavrnjeno", kdo: "lastnik" }), "vaPoZavrnjeno");
  assert.equal(izidOdgovora({ stanje: "zavrnjeno", kdo: "dnevnik" }), "vaPoNiZapisa", "dovoljenje brez zapisa ni »Dovoljeno«");
  for (const v of [undefined, { stanje: "caka", kdo: null } as const]) assert.deepEqual([izidOdgovora(v), zeOdgovorjeno(v)], [null, null]);
  assert.equal(zeOdgovorjeno({ stanje: "dovoljeno", kdo: "naprava:abc" }), "vaZeNaNapravi");
  assert.equal(zeOdgovorjeno({ stanje: "zavrnjeno", kdo: "lastnik" }), "vaZeVOknu");
  for (const kdo of ["rok", "lina", "dnevnik", null]) assert.equal(zeOdgovorjeno({ stanje: "zavrnjeno", kdo }), null, "rok ali Lina ni lastnikov odgovor");
});

test("B: okvir caka na spremembo (brez 10-sekundnega povprasevanja), klik odpre kartico TEGA vprasanja in ne odloca", () => {
  const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");
  assert.match(okvir, /cakajVprasanjaAgentovFn\(\{ data: \{ odkar: zap \} \}\)/);
  assert.doesNotMatch(okvir, /setInterval\(osvezi, 10_000\);\n    return \(\) => \{\n      ziv = false;\n      clearInterval\(c\);\n    \};\n  \}, \[\]\);\n\n  \/\/ Naloga 28/, "staro 10-sekundno povprasevanje vprasanj je odstranjeno");
  const klik = /obv\.onclick = \(\) => \{([^}]*)\};\n\s*return obv;/.exec(okvir)?.[1] ?? "";
  assert.match(klik, /odpriKarticoRef\.current\(id, zaslon\)/);
  assert.doesNotMatch(klik, /setOdpriPozornost|pojdiRef\.current\("domov"\)/, "klik ne gre vec samo na Domov / Čaka tebe");
  assert.doesNotMatch(klik, /odgovor|dovoli|Fn\(/i, "klik obvestila ne odloca in ne klice streznika");
  assert.match(klik, /obv\.close\(\)/, "obvestilo, ki ostane, po kliku ne prekriva kartice");
  assert.match(okvir, /odpriKarticoRef\.current = \(id, zaslon\) => \{/);
  const skok = /odpriKarticoRef\.current = \(id, zaslon\) => \{([\s\S]*?)\n  \};/.exec(okvir)?.[1] ?? "";
  assert.match(skok, /pojdi\(ciljKlikaObvestila\(zaslon\), true\)/);
  assert.match(skok, /setOdpriVprasanjeId\(id\)/);
  assert.match(okvir, /if \(!fokusZanke \|\| aktivnaStran !== "domov"\) return;/, "skok ne prime plosce na prejsnji strani");
  assert.match(okvir, /setFokusZanke\(0\);/, "porabljen skok ob poznejsi menjavi strani ne prestavi fokusa");
  assert.match(okvir, /poisciKarticoZaslona\(\)/, "skok na zanko pocaka, da je kartica v drevesu");
  const pogovor = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(pogovor, /if \(odpriVprasanjeCas\) return;/, "skok z obvestila ima prednost pred sejo, ki caka");
  assert.match(pogovor, /setIzbranaSeja\(null\)/);
  assert.match(pogovor, /fokusId=\{fokusAgentaId\}/);
  const kartica = readFileSync(new URL("./racunalnik.tsx", import.meta.url), "utf8");
  assert.match(kartica, /id=\{idElementaVprasanja\(v\.id\)\}/);
  assert.match(kartica, /ukazIzPredogleda\(v\.predogled\)/, "berljiv ukaz je dodatek; predogled ostane cel");
  assert.match(kartica, /void osvezi\(\)\.then\(\(\) => setPrebranoZa\(fokus\)\)/, "skok najprej prebere sveze stanje");
  assert.match(kartica, /\(fokusId && prebranoZa !== fokus\)\) return;/);
  assert.match(kartica, /if \(vrstica\) pokaziKartico\(vrstica\);/);
  assert.match(kartica, /if \(stevilka < branj\.current\.sprejeto\) return;/, "starejsi odgovor ne prepise novejsega");
  assert.match(kartica, /const predogled = v\.predogled \|\| v\.orodje;/);
  assert.match(kartica, /<PredogledDejanja p=\{p\} besedilo=\{predogled\}/);
  const zanka = readFileSync(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(zanka, /id=\{ID_NADZORA_ZANKE\}/);
  const fn = readFileSync(new URL("../../lib/lina/functions.ts", import.meta.url), "utf8");
  assert.match(fn, /cakajVprasanjaAgentovFn = createServerFn\(\{ method: "POST" \}\)/);
});
