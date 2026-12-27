/**
 * Lastnik 27. 12. 2026, tocka B: sistemsko obvestilo racunalnika na ID vprasanja - za VSAKO novo (tudi zanke zaslona, tudi ko stevilo ne
 * naraste), zaprto ob zaprtju, klik samo odpre kartico, besedilo splosno, »Ne moti« tiho. Grok 10: poplava ne zamenja obvestila drugega vprasanja.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { t2 } from "./besedila.ts";
import { ciljKlikaObvestila, idElementaVprasanja, ID_NADZORA_ZANKE, moznostiObvestila, poisciKarticoZaslona, uskladiObvestila, type ObvestiloNamizja } from "./obvestila-vprasanj.ts";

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

test("B: besedilo je splosno (brez vsebine, poti in skrivnosti), »Ne moti« tiho, nikoli vsiljivo", () => {
  for (const jezik of ["sl", "en"] as const) {
    const m = moznostiObvestila("0123456789abcdef", true, jezik);
    assert.deepEqual([m.silent, m.requireInteraction, m.tag], [true, false, "lina-vprasanje-0123456789abcdef"]);
    assert.equal(m.body, t2("obvestiloPotrditveTelo", jezik));
    assert.doesNotMatch(m.body, /Računalnik|Computer|10 min|\//);
    assert.equal(moznostiObvestila("a", false, jezik).silent, false);
  }
  assert.notEqual(t2("obvestiloPotrditveTelo", "sl"), t2("obvestiloPotrditveTelo", "en"));
});

test("B: id kartice je ID vprasanja; zaslon gre na Domov (kartica potrditve), drugo na Racunalnik", () => {
  assert.equal(idElementaVprasanja("0123456789abcdef"), "lina-vprasanje-0123456789abcdef");
  assert.deepEqual(ciljKlikaObvestila(false, "0123456789abcdef"), { stran: "racunalnik", element: "lina-vprasanje-0123456789abcdef" });
  assert.deepEqual(ciljKlikaObvestila(true, "0123456789abcdef"), { stran: "domov", element: ID_NADZORA_ZANKE });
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

test("B: okvir caka na spremembo (brez 10-sekundnega povprasevanja), klik odpre kartico TEGA vprasanja in ne odloca", () => {
  const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");
  assert.match(okvir, /cakajVprasanjaAgentovFn\(\{ data: \{ odkar: zap \} \}\)/);
  assert.doesNotMatch(okvir, /setInterval\(osvezi, 10_000\);\n    return \(\) => \{\n      ziv = false;\n      clearInterval\(c\);\n    \};\n  \}, \[\]\);\n\n  \/\/ Naloga 28/, "staro 10-sekundno povprasevanje vprasanj je odstranjeno");
  const klik = /obv\.onclick = \(\) => \{([^}]*)\};\n\s*return obv;/.exec(okvir)?.[1] ?? "";
  assert.match(klik, /odpriKarticoRef\.current\(id, zaslon\)/);
  assert.doesNotMatch(klik, /setOdpriPozornost|pojdiRef\.current\("domov"\)/, "klik ne gre vec samo na Domov / Čaka tebe");
  assert.doesNotMatch(klik, /odgovor|dovoli|Fn\(/i, "klik obvestila ne odloca in ne klice streznika");
  assert.match(okvir, /odpriKarticoRef\.current = \(id, zaslon\) => \{/);
  assert.match(okvir, /ciljKlikaObvestila\(zaslon, id\)/);
  assert.match(okvir, /setOdpriVprasanjeId\(id\)/);
  assert.match(okvir, /pojdi\("racunalnik"\)/);
  assert.match(okvir, /pojdi\(cilj\.stran\)/);
  assert.match(okvir, /poisciKarticoZaslona\(\)/, "skok na zanko pocaka, da je kartica v drevesu");
  const pogovor = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(pogovor, /if \(odpriVprasanjeCas\) return;/, "skok z obvestila ima prednost pred sejo, ki caka");
  assert.match(pogovor, /setIzbranaSeja\(null\)/);
  assert.match(pogovor, /fokusId=\{fokusAgentaId\}/);
  const kartica = readFileSync(new URL("./racunalnik.tsx", import.meta.url), "utf8");
  assert.match(kartica, /id=\{idElementaVprasanja\(v\.id\)\}/);
  assert.match(kartica, /ukazIzPredogleda\(v\.predogled\)/, "berljiv ukaz je dodatek; predogled ostane cel");
  assert.match(kartica, /\{v\.predogled\}/);
  const zanka = readFileSync(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(zanka, /id=\{ID_NADZORA_ZANKE\}/);
  const fn = readFileSync(new URL("../../lib/lina/functions.ts", import.meta.url), "utf8");
  assert.match(fn, /cakajVprasanjaAgentovFn = createServerFn\(\{ method: "POST" \}\)/);
});
