import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { en2, nalogaZanke, sl2 } from "./besedila.ts";

// Lastnik 20. 12. 2026 (»kaj vzeti iz muse4ai«, tocka 1): nadzor vedno pokaze kodo naloge, fazo in kratek izid; med cakanjem na
// potrditev pove, kaj naredi z njo (22. 12. 2026: dopolnitev ali sprememba naloge koraka ne dovoli).
const n = readFileSync(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");

test("nalogaZanke: koda, faza z besedo in kratek izid; brez kode nic", () => {
  assert.equal(nalogaZanke({ koda: "", faza: "miruje", izid: "" }, "sl"), "");
  assert.equal(nalogaZanke({ faza: "dela" }, "sl"), "", "star streznik brez kode");
  assert.equal(nalogaZanke({ koda: "N-0012", faza: "dela", izid: "" }, "sl"), "N-0012 · Izvaja");
  assert.equal(nalogaZanke({ koda: "N-0012", faza: "caka_tebe", izid: "" }, "sl"), "N-0012 · Čaka vas");
  assert.equal(nalogaZanke({ koda: "N-0012", faza: "polovica", izid: "" }, "sl"), "N-0012 · Čaka vas");
  assert.equal(nalogaZanke({ koda: "N-0012", faza: "caka_potrditev", izid: "" }, "sl"), "N-0012 · Čaka vas · potrditev");
  assert.equal(nalogaZanke({ koda: "N-0012", faza: "ustavljeno", izid: "Ustavil si Lino." }, "sl"), "N-0012 · Ustavljeno · Ustavil si Lino.");
  assert.equal(nalogaZanke({ koda: "N-0012", faza: "koncano", izid: "Narejeno." }, "en"), "N-0012 · Done · Narejeno.");
  assert.equal(nalogaZanke({ koda: "N-0012", faza: "caka_potrditev" }, "en"), "N-0012 · Needs you · approval");
  const dolg = nalogaZanke({ koda: "N-0012", faza: "ustavljeno", izid: "x".repeat(500) }, "sl");
  assert.equal(dolg, `N-0012 · Ustavljeno · ${"x".repeat(119)}…`, "odrezan izid ima tropicje in skupaj najvec 120 znakov");
  // odrezano sredi besede: brez presledka pred tropicjem; izid do meje ostane cel in brez tropicja
  assert.equal(nalogaZanke({ koda: "N-0012", faza: "koncano", izid: `${"a".repeat(118)} bbbb` }, "sl"), `N-0012 · Končano · ${"a".repeat(118)}…`);
  assert.equal(nalogaZanke({ koda: "N-0012", faza: "koncano", izid: "y".repeat(120) }, "sl"), `N-0012 · Končano · ${"y".repeat(120)}`);
  assert.equal(nalogaZanke({ koda: "N-0012", faza: "nekaj novega" }, "sl"), "N-0012", "neznana faza: samo koda");
});

test("besedila v obeh jezikih, vikanje", () => {
  const novi = ["zankaDopolni", "zankaDopolniNamig", "zankaSpremeni", "zankaSpremeniNamig", "zankaSamoPrvi", "zankaZeOdgovorjeno", "zankaNeTeceVec", "zankaNeveljavno", "zankaTelDovoljeno",
    "zankaTelZavrnjeno", "zankaTelNadaljuj", "zankaTelUstavljeno", "zankaTelDopolnjeno", "zankaTelSpremenjeno"] as const;
  for (const k of ["zankaKoda", "zankaPotrditev", "zankaNajprejPotrdi", ...novi] as const) {
    assert.ok(sl2[k] && en2[k], k);
    assert.notEqual(sl2[k], en2[k], k);
  }
  assert.match(sl2.zankaKoda, /\{koda\}/);
  assert.match(en2.zankaKoda, /\{koda\}/);
  assert.match(sl2.zankaNajprejPotrdi, /dovolite ali zavrnite/i);
  assert.doesNotMatch(sl2.zankaNajprejPotrdi, /\b(dovoli|zavrni|tvoj\p{L}*|tebe)\b/iu, "vikanje");
  assert.match(en2.zankaNajprejPotrdi, /allow or deny/i);
  // lastnik 22. 12. 2026: dopolnitev in sprememba nikoli ne pomenita »Dovoli«
  assert.match(sl2.zankaNajprejPotrdi, /dopolnite ali spremenite, ta korak ni dovoljen/);
  assert.match(en2.zankaNajprejPotrdi, /this step is not allowed/);
});

// Izris plosce, znacke kode, namiga in obrazca smeri preizkusa src/lib/lina/naloga-koda-ui.spec.ts (pravi React); tu ostane samo, cesar
// izris ne pokaze: ucinek, ki plosci Domova poslje stanje, ne sme biti odvisen od kode (sicer bi se plosca osvezila ob vsaki novi nalogi).
test("0.2.64: mejnik, predogled slike in nacrt imajo besedilo v obeh jezikih; »Dovoli« caka, da je slika oziroma cel seznam viden", () => {
  for (const k of ["zankaMejnik", "zankaMejnikPoslano", "zankaMejnikIzvedeno", "zankaMejnikPotrjeno", "zankaMejnikNegotovo", "zankaMejnikNiUspelo", "zankaPredogled", "zankaPredogledNalagam", "zankaDovoliNacrt", "zankaNacrtPreberi"] as const) {
    assert.ok(sl2[k] && en2[k], k);
    assert.notEqual(sl2[k], en2[k], k);
  }
  // vsako vprasanje, ne le nacrt; velja samo za to vprasanje (zeton), oba gumba »Dovoli« gresta skozi ista vrata
  assert.match(n, /const zetonVprasanja = st\?\.vprasanje\?\.zeton \?\? "";\s*const onCelo = useCallback\(\(\) => setCelZeton\(zetonVprasanja\), \[zetonVprasanja\]\);\s*const celoVideno = !zetonVprasanja \|\| celZeton === zetonVprasanja;/);
  assert.match(n, /const zaprto = zaposlen \|\| \(!!zetonSlike && !slikaVidna\) \|\| !celoVideno;/);
  assert.equal(n.match(/<GumbDovoli [^>]*zaposlen=\{zaprto\}/g)?.length, 2);
  assert.match(n, /<BesediloVprasanja besedilo=\{st\.opis\} onCelo=\{onCelo\} \/>/);
  // vsako mesto z gumbom »Dovoli« pokaze tudi predogled in celo vprasanje
  for (const d of ["dok.tsx", "lina-dela.tsx"]) assert.match(readFileSync(new URL(`./${d}`, import.meta.url), "utf8"), /d\?\.vprasanje[\s\S]*d\?\.predogled/, d);
});

test("plosca Domova se zaradi kode naloge ne osvezuje", () => {
  assert.doesNotMatch(/onStanje\?\.\([\s\S]*?\]\);/.exec(n)?.[0] ?? "x koda", /koda/);
});
