// Popravki po Grokovem pregledu pred 0.2.50 (vsak primer brez popravka pade).
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { veljavenZetonLupine } from "./lupina.server.ts";
import { lociSlovo } from "./osebna-polnila.ts";
import { jePregledProjektaVklopljen, PREGLED_PROJEKTA_NASTAVITVE } from "./pregled-projekta.server.ts";
import { jeSpominNalogVklopljen, SPOMIN_NALOG_NASTAVITVE } from "./spomin-nalog.server.ts";
import { jeStiskanjeVklopljeno, STISKANJE_NASTAVITVE } from "./stiskanje-izhodov.ts";
import { POPRAVKI_DATOTEKA, preberiStanjePopravkov } from "./ucenje-popravkov.server.ts";
import { GLAVA_ZAGONA, handleZagonRequest, novZetonZagona } from "./zagon.server.ts";

test("klic: »kasneje« sredi sporocila ni slovo (cas ostane v sporocilu)", () => {
  assert.deepEqual(lociSlovo("Pridem kasneje"), { vsebina: "Pridem kasneje", slovo: false });
  assert.deepEqual(lociSlovo("Poklicite me kasneje"), { vsebina: "Poklicite me kasneje", slovo: false });
  assert.equal(lociSlovo("Hvala, se slišimo kasneje").slovo, true);
  assert.equal(lociSlovo("nasvidenje").slovo, true);
});

test("pokvarjena datoteka stikala pomeni izklop, ne vklop (lastnikov izklop ne izgine)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-0250-"));
  try {
    for (const f of [SPOMIN_NALOG_NASTAVITVE, STISKANJE_NASTAVITVE, PREGLED_PROJEKTA_NASTAVITVE, POPRAVKI_DATOTEKA]) {
      await writeFile(path.join(dir, f), '{"vklopljen":false', { mode: 0o600 });
    }
    assert.equal(await jeSpominNalogVklopljen(dir), false, "spomin nalog");
    assert.equal(await jeStiskanjeVklopljeno(dir), false, "stiskanje izhodov");
    assert.equal(await jePregledProjektaVklopljen(dir), false, "pregled projekta");
    assert.equal((await preberiStanjePopravkov(dir)).vklopljen, false, "ucenje popravkov");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("zeton z vecbajtnimi znaki enake dolzine je zavrnjen, ne vrze", async () => {
  const pricakovan = "a".repeat(64);
  assert.equal(veljavenZetonLupine("é".repeat(64), pricakovan), false);
  novZetonZagona();
  const r = await handleZagonRequest(new Request("http://127.0.0.1/api/zagon", { method: "POST", headers: { [GLAVA_ZAGONA]: "é".repeat(64) } }));
  assert.equal(r.status, 403);
});

test("cevovod izdaje ne obljubi in ne javi uspeha korakov, ki jih ne izvede (preizkusi, namestitev)", async () => {
  const { pripraviPredlogIzdaje, potrdiInIzvediIzdajo } = await import("./cevovod-izdaje.server.ts");
  const dir = await mkdtemp(path.join(tmpdir(), "lina-0250-cev-"));
  try {
    const ok = async () => ({ ok: true, stdout: "0 findings", stderr: "", koda: 0 });
    for (const [opis, mapa] of [["Cevovod izdaje za Android", "/tmp/x-android"], ["Cevovod izdaje za Linux", "/tmp/x-rac"]] as const) {
      const { vprasanje } = await pripraviPredlogIzdaje(dir, opis, { mapa, veja: "v", zazeni: ok });
      assert.doesNotMatch(vprasanje, /Preizkusi|Namestitev brez brisanja podatkov in zagon/);
      const izid = await potrdiInIzvediIzdajo(dir, { zazeni: ok });
      assert.equal(izid.izid?.koraki.some((k) => /Namestitev/.test(k.korak) && k.ok), false, opis);
      assert.doesNotMatch(izid.besedilo, /Vsi koraki cevovoda izdaje so uspešno zaključeni/);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Google kartica: po napaki (npr. Zamenjaj: pozabi uspe, nova prijava pade) znova prebere stanje", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../../components/google-prijava.tsx", import.meta.url), "utf8");
  const izvedi = src.slice(src.indexOf("async function izvedi("), src.indexOf("if (!s) return null;"));
  assert.match(izvedi, /catch \(cause\) \{[^}]*stanjeGoogleFn\(\)/);
});
