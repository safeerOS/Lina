// Lastnik 9. 12. 2026: pogovor naj nalogo zažene sam (deterministično), brez oznake [[orkestrator: ...]] modela.
// Tabela stavkov: pozitivni morajo iti v izvedbo, negativni ostanejo pogovor (vprašanja, potrditve, koledar, e-pošta, GitHub, različica).
import assert from "node:assert/strict";
import { test } from "node:test";
import { razvrstiNamero } from "./projekt.ts";
import { jeNeposrednoDeloVOrkestratorju } from "./hiter-zagon-orkestratorja.server.ts";

const jeIzvedba = (b: string) => jeNeposrednoDeloVOrkestratorju(b) || razvrstiNamero(b, { cakaPotrditev: false }) === "delo";

const IZVEDBA = [
  "Lina, popravi napako v skripti ~/projekti/orodje/zazeni.py",
  "Napiši program v Pythonu, ki prešteje vrstice v datoteki",
  "Prosim, dodaj preizkus za funkcijo sestej v ~/koda/racun/src/racun.ts",
  "Popravi Kotlin aplikacijo v ~/projekti/budilka, da gradnja uspe",
  "Spremeni datoteko ~/Lina-naloge/x/README.md in dodaj razdelek Namestitev",
  "Ali lahko popraviš skripto ~/bin/varnostna.sh?",
  "Napiši Rust funkcijo za branje JSON in zaženi preizkuse",
  "fix the failing tests in ~/code/app",
  "Lina, zgradi apk za projekt Budilka",
  "Lahko narediš preprosto spletno stran z obrazcem za prijavo?",
  "Dodaj v main.go ukaz za izpis različice",
];

const POGOVOR = [
  "Kaj je Python?",
  "Kako deluje git?",
  "da",
  "Napiši e-pošto Marku, da zamujam",
  "Kje je izvorna koda Line?",
  "Kaj imam danes na koledarju?",
  "Preberi https://github.com/primer/repo in povzemi",
  "Popravi mi termin v koledarju za jutri",
  "Napiši mi pesem o morju",
  "Preveri, kakšno bo vreme",
  "Kateri n8n tokovi obstajajo?",
  "Katera različica Line je nameščena?",
  "Ali lahko zaženem teste sam?",
  "Zakaj gradnja ne uspe?",
  "Napiši povzetek tega članka",
  "Spremeni mi alarm na 7:00",
  "Dodaj Marka med kontakte",
  "Lina, prosim, povej mi vic",
  "Ali lahko jutri pokličeš zobozdravnika?",
];

test("namera izvedbe: naloge za računalnik gredo v izvedbo brez oznake modela", () => {
  const zgreseni = IZVEDBA.filter((b) => !jeIzvedba(b));
  assert.deepEqual(zgreseni, []);
});

test("namera izvedbe: vprašanja, potrditve in vsakdanje prošnje ostanejo pogovor", () => {
  const lazni = POGOVOR.filter((b) => jeIzvedba(b));
  assert.deepEqual(lazni, []);
});
