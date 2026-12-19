// Lastnik 8. 12. 2026: »Lina more vedeti in našteti kaj vse zmore ce jo uporabnik vprasa in nalogo tudi znati izpeljati od začetka do zaključka«.
// Vzorec izpeljave (podcilji, primarni vir, brez vrtenja, Nerazrešeno) iz Gemini DemoLab deep-research (Apache-2.0).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { FUNKCIJE_LINE, odgovorOZmoznostih, razlicicaLine, vprasanjeOZmoznostih } from "./o-sebi.server.ts";
import { NAVODILO_ORKESTRATORJA } from "./orkestrator.ts";

test("vprašanje o zmožnostih: prepozna naravne oblike, ne pa vprašanj o temi", () => {
  for (const v of ["Kaj znaš?", "kaj vse znaš", "Lina, kaj vse zmoreš?", "Kaj lahko narediš zame?", "Katere so tvoje zmožnosti?",
    "Naštej svoje funkcije", "naštej mi vse zmožnosti.", "Povej, kaj vse znaš?", "What can you do?", "kaj vse lahko delaš, Lina?"]) assert.ok(vprasanjeOZmoznostih(v), v);
  for (const v of ["Kaj znaš o Pythonu?", "Kaj zmoreš narediti z Excelom?", "Kaj lahko narediš glede računa za elektriko?",
    "Katere funkcije ima Excel?", "Naštej funkcije v datoteki main.ts", "Katera različica si?", "Kaj je novega?", `Kaj znaš${"?".repeat(130)}`]) assert.ok(!vprasanjeOZmoznostih(v), v);
});

test("odgovor o zmožnostih: našteje vsako funkcijo iz nameščene kode in pove, kako izpelje nalogo do konca", () => {
  const z = odgovorOZmoznostih("0.2.35");
  assert.match(z, /0\.2\.35/);
  FUNKCIJE_LINE.forEach((f, i) => assert.ok(z.includes(`${i + 1}. ${f.ime}`), f.ime));
  assert.match(z, /načrt[^]*podcilj[^]*Nerazrešeno/);
  assert.match(z, /potrdiš ti/);
  assert.doesNotMatch(odgovorOZmoznostih(null), /\d+\.\d+\.\d+/);
});

test("seznam zmožnosti pokriva izvedbo naloge, Lina-Kernel, naprave v Linku in projekte; vsaka ima modul", () => {
  for (const m of ["orkestrator.server.ts", "lina-kernel.server.ts", "naprave-link.server.ts", "projekt.ts", "orca-orodje.ts"]) assert.ok(FUNKCIJE_LINE.some((f) => f.modul === m), m);
  for (const f of FUNKCIJE_LINE) assert.ok(existsSync(path.join(import.meta.dirname, f.modul)), `${f.ime}: ${f.modul}`);
});

test("navodilo orkestratorja: podcilji, primarni vir, brez ponavljanja obticalega koraka, povzetek in Nerazreseno", () => {
  assert.match(NAVODILO_ORKESTRATORJA, /3 do 5 locenih podciljev/);
  // lastnik 19. 12. 2026 (»Dovolim«; Skydive: zaslon je pocasen in drag): orodje pred zaslonom
  assert.match(NAVODILO_ORKESTRATORJA, /Zaslon racunalnika je zadnja moznost[^]*poisci_orodja[^]*dejanje_v_oknu_racunalnika/);
  assert.match(NAVODILO_ORKESTRATORJA, /primarnem viru/);
  assert.match(NAVODILO_ORKESTRATORJA, /ne ponavljaj istega klica: nadaljuj z naslednjim podciljem/);
  assert.match(NAVODILO_ORKESTRATORJA, /povzetek v najvec dveh stavkih, nato dokaz[^]*»Nerazreseno:«/);
});

test("prava pot asistentPogovor: »Kaj vse znaš?« dobi seznam iz kode brez modela", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-zmoznosti-"));
  const staro = process.env.LINA_DATA;
  const praviFetch = globalThis.fetch;
  process.env.LINA_DATA = dir;
  try {
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3193/v1", key: "izmisljen-kljuc-za-preizkus-2222", model: "auto", uporabiZaPogovor: true }, token, dir);
    await razlicicaLine({ izvedi: async () => "9.8.7", sveze: true });
    let klicevModela = 0;
    globalThis.fetch = (async () => {
      klicevModela++;
      return new Response(JSON.stringify({ choices: [{ message: { content: "Znam vse." }, finish_reason: "stop" }] }), { status: 200 });
    }) as typeof fetch;
    const r = await asistentPogovor("Kaj vse znaš?", token, dir);
    assert.equal(klicevModela, 0, "na vprašanje o zmožnostih ne odgovarja model");
    const odgovor = r.zgodovina.at(-1)!.besedilo;
    for (const f of FUNKCIJE_LINE) assert.ok(odgovor.includes(f.ime), f.ime);
    assert.doesNotMatch(odgovor, /Znam vse/);
  } finally {
    globalThis.fetch = praviFetch;
    if (staro === undefined) delete process.env.LINA_DATA; else process.env.LINA_DATA = staro;
    await razlicicaLine({ izvedi: async () => { throw new Error("ponastavi"); }, sveze: true });
  }
});
