/** Lastnik 19. 12. 2026 (OpenAgentd /btw): med delom vprasas ob strani; vnos ne spremeni smeri, odgovor je prebran. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("nadzor zanke: med delom gumb Vprasaj ob strani poslje ukaz ob_strani, odgovor je v zivem obmocju; oba jezika", async () => {
  const n = await readFile(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(n, /zankaZaslonaUkazFn\(\{ data: \{ ukaz: "ob_strani", besedilo: b \} \}\)/);
  assert.match(n, /<p role="status" aria-live="polite" className="text-\[0\.8125rem\]">\{odgovor\}<\/p>/);
  const b = await readFile(new URL("./besedila.ts", import.meta.url), "utf8");
  assert.equal(b.match(/zankaObStrani: /g)?.length, 2);
});

test("pregled 867517b9 #3: vprasanje ob strani ima svoj vnos (svoje stanje, oznaka, Enter = ob_strani); med potrditvijo nove smeri ni", async () => {
  const n = await readFile(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(n, /const \[vprasanje, setVprasanje\] = useState\(""\)/);
  assert.match(n, /const b = vprasanje\.trim\(\);/, "vprasanje ne bere vnosa smeri");
  // locen obrazec: Enter v njem odda vprasanje, ne nove smeri
  assert.match(n, /<form[^>]*onSubmit=\{\(e\) => void vprasajObStrani\(e\)\}>\s*<label htmlFor=\{obId\}[^>]*>\{t2\("zankaObStraniVnos"\)\}<\/label>\s*<input\s+id=\{obId\}\s+value=\{vprasanje\}/);
  assert.match(n, /<button type="submit" className=\{GUMB\} disabled=\{sprasujem \|\| !vprasanje\.trim\(\)\}>\{t2\("zankaObStrani"\)\}<\/button>/);
  assert.doesNotMatch(n, /onClick=\{\(\) => void vprasajObStrani\(\)\}/);
  // caka_potrditev: nova smer zaklenjena (gumb in Enter)
  assert.match(n, /const caka = st\?\.faza === "caka_potrditev";/);
  assert.match(n, /if \(!b \|\| caka\) return;/);
  assert.match(n, /<button type="submit" className=\{GUMB\} disabled=\{zaposlen \|\| caka \|\| !cilj\.trim\(\)\}>/);
  const b = await readFile(new URL("./besedila.ts", import.meta.url), "utf8");
  assert.equal(b.match(/zankaObStraniVnos: /g)?.length, 2);
});

test("pregled 867517b9 #4, #5: koda napake v jeziku vmesnika (role=alert), vnos ostane; zaklep useRef pred await", async () => {
  const n = await readFile(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(n, /Odgovora ni/);
  const b = await readFile(new URL("./besedila.ts", import.meta.url), "utf8");
  for (const k of ["zankaObStraniNiModela", "zankaObStraniNapaka", "zankaObStraniPrazno", "zankaObStraniZastarelo"]) {
    assert.equal(b.match(new RegExp(`\\b${k}: `, "g"))?.length, 2, k);
    assert.match(n, new RegExp(`"${k}"`), k);
  }
  assert.match(n, /if \(r\.napaka\) setNapaka\(t2\(NAPAKA_OB_STRANI\[r\.napaka\]\)\);\s*else \(setOdgovor\(r\.odgovor \?\? ""\), setVprasanje\(""\)\);/);
  assert.match(n, /\{napaka \? <p role="alert"/);
  assert.match(n, /const sprasujemRef = useRef\(false\);/);
  assert.match(n, /if \(!b \|\| sprasujemRef\.current\) return;\s*sprasujemRef\.current = true;[\s\S]*?await zankaZaslonaUkazFn[\s\S]*?finally \{\s*sprasujemRef\.current = false;/);
});

test("celoten pregled 0.2.55 #2: star odgovor ob strani se pobriše ob novem cilju ali koncu dela", async () => {
  const u = await readFile(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(u, /useEffect\(\(\) => setOdgovor\(""\), \[st\?\.cilj, tece\]\)/);
});

test("CodeRabbit 0.2.55: odgovor, ki pride po spremembi smeri, se zavrže tudi v vmesniku", async () => {
  const u = await readFile(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(u, /const zacetniCilj = ciljRef\.current;/);
  assert.match(u, /if \(!zivo\.current \|\| ciljRef\.current !== zacetniCilj\) return;/);
});
