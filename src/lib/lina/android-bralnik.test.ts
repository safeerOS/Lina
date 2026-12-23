/**
 * Bralnik DOCX in ODT na telefonu (assets/bralnik.js, scripts/android-bralnik.mts) so ista jedra kot na racunalniku: tu tece v vm samo s tem,
 * kar mu da WebView, in mora za vsak dokument vrniti isto besedilo in iste oznake kot izvleciBesedilo. Prevod izida, meje in rezerva so v
 * Kotlinu (IstiBralnikTest.kt), pravi WebView pa v preizkusu na emulatorju (openline/android/emulator).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { inflateRawSync } from "node:zlib";
import { parse, tokenizer } from "acorn";
import { POT_BRALNIKA, virBralnika } from "../../../scripts/android-bralnik.mts";
import { izvleciBesedilo, MEJE_LASTNIKA, NapakaDokumenta } from "./dokument-izvlecek.server.ts";
import { paket, TABELA, VREDNOSTI } from "./vidnost-primeri.ts";

const VIR = readFileSync(POT_BRALNIKA, "utf8");
type Izid = { besedilo?: string; izpusceno?: string[]; razlog?: string };

/** Knjiznicne funkcije, novejse od WebView v prvi sliki Androida 10 (Chrome 74): vir mora delati brez njih, tudi ko je skladnja prava. */
const STAR_WEBVIEW = `for (const o of [String.prototype, Array.prototype, Object.getPrototypeOf(Uint8Array.prototype)])
  for (const k of ["at", "replaceAll", "isWellFormed", "toWellFormed", "findLast", "findLastIndex", "toReversed", "toSorted", "toSpliced", "with"]) delete o[k];
for (const k of ["map", "filter", "take", "drop", "flatMap", "reduce", "toArray", "forEach", "some", "every", "find"]) delete Object.getPrototypeOf(Object.getPrototypeOf([].values()))[k];
for (const k of ["union", "intersection", "difference", "symmetricDifference", "isSubsetOf", "isSupersetOf", "isDisjointFrom"]) delete Set.prototype[k];
for (const [o, k] of [[Object, "hasOwn"], [Object, "groupBy"], [Map, "groupBy"], [Array, "fromAsync"], [Promise, "any"], [Promise, "allSettled"], [Promise, "withResolvers"], [globalThis, "WeakRef"]]) delete o[k];`;

/** Telefon v malem: vir, okolje WebView in most, kot ga ima BralnikWebView.kt. */
function telefon(napihni?: (s: string, meja: number) => string | null) {
  let oddaj: (s: string) => void = () => undefined;
  const meje: number[] = [];
  const most = {
    napihni: (s: string, meja: number) => {
      meje.push(meja);
      if (napihni) return napihni(s, meja);
      try {
        return inflateRawSync(Buffer.from(s, "base64"), { maxOutputLength: meja }).toString("base64");
      } catch (e) {
        return (e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? "!" : null;
      }
    },
    oddaj: (s: string) => oddaj(s),
  };
  const okolje = createContext({ TextDecoder, atob, btoa, most });
  runInContext(STAR_WEBVIEW, okolje);
  assert.equal(runInContext(VIR, okolje), true, "zadnja vrednost pove aplikaciji, da je vir nalozen");
  const beri = (ime: string, b: Uint8Array) =>
    new Promise<Izid>((resolve) => {
      oddaj = (s) => resolve(JSON.parse(s) as Izid);
      (okolje as { onmessage: (e: { data: string }) => void }).onmessage({ data: `${ime}\n${Buffer.from(b).toString("base64")}` });
    });
  return { beri, meje };
}
/** Izid racunalnika v obliki telefona; meja znakov na telefonu velja sele v Kotlinu. */
const racunalnik = (ime: string, b: Uint8Array): Promise<Izid> =>
  izvleciBesedilo(ime, b, { ...MEJE_LASTNIKA, znakov: Infinity }).then(
    ({ besedilo, izpusceno }) => ({ besedilo, izpusceno }),
    (e: unknown) => ({ razlog: e instanceof NapakaDokumenta ? e.razlog : String(e) }),
  );
const enako = (x: Izid) => JSON.stringify([x.besedilo, x.razlog, [...new Set(x.izpusceno)].sort()]);

describe("bralnik za telefon", () => {
  it("vir v drevesu je enak na novo izdelanemu", () => {
    assert.ok(VIR === virBralnika(), "assets/bralnik.js je zastarel. Pozeni: node --experimental-strip-types scripts/android-bralnik.mts");
  });

  it("skladnja je ES2018, brez Nodovih imen in brez PDF", () => {
    parse(VIR, { ecmaVersion: 2018, sourceType: "script" }); // import() je sele v ES2020
    const imena = new Set([...tokenizer(VIR, { ecmaVersion: 2018 })].filter((t) => t.type.label === "name").map((t) => (t as unknown as { value: string }).value));
    assert.deepEqual(["require", "process", "Buffer", "module", "exports", "global", "setImmediate", "__dirname"].filter((x) => imena.has(x)), []);
    assert.doesNotMatch(VIR, /unpdf/);
  });

  it("vsi vzorcni dokumenti dajo isto besedilo in iste oznake kot na racunalniku", async () => {
    const mapa = fileURLToPath(new URL("../../../openline/android/samostojna/src/test/resources/dokumenti/", import.meta.url));
    const imena = readdirSync(mapa, { recursive: true, encoding: "utf8" }).filter((x) => /\.(docx|odt)$/.test(x));
    assert.ok(imena.length >= 17, `najdenih ${imena.length}`);
    const { beri, meje } = telefon();
    // te oznake pricakuje preizkus na emulatorju (preveri.py DOKUMENTI)
    const emulator: Record<string, string[]> = { "lina-racun.docx": [], "lina-skrito.docx": ["skrito"], "lina-dopis.odt": [] };
    for (const ime of imena) {
      const b = readFileSync(path.join(mapa, ime));
      const t = await beri(path.basename(ime), b);
      assert.ok(t.besedilo?.trim(), ime);
      if (emulator[path.basename(ime)]) assert.deepEqual(t.izpusceno ?? [], emulator[path.basename(ime)], ime);
      assert.equal(enako(t), enako(await racunalnik(path.basename(ime), b)), ime);
    }
    // slabo stisljiv vnos omeji sele skupna meja razpakiranega, ne razmerje stiskanja
    const stevila = Array.from({ length: 60_000 }, (_, i) => (i * 7919) % 99_991).join(" ");
    await beri("a.docx", paket({ ...TABELA.primeri[0]!, vrsta: "docx", deli: { "word/document.xml": `<w:p><w:r><w:t>${stevila}</w:t></w:r></w:p>` } }));
    assert.ok(meje.length > imena.length && meje.every((m) => m > 0 && m <= 15 * 1024 * 1024), "vsako napihovanje ima mejo, skupaj 15 MB");
  });

  // po delih: npm test ima rok 120 s na preizkus, na racunalniku pa je vsak primer svoj proces
  for (let od = 0; od < TABELA.primeri.length; od += 160) {
    it(`primeri skupne tabele vidnosti od ${od + 1} naprej dajo isto kot na racunalniku`, async () => {
      const { beri } = telefon();
      const napake: string[] = [];
      const del = TABELA.primeri.slice(od, od + 160);
      for (let i = 0; i < del.length; i += 4) {
        const kos = del.slice(i, i + 4);
        const racunalniki = await Promise.all(kos.map((v) => racunalnik(`a.${v.vrsta}`, paket(v))));
        for (const [j, v] of kos.entries()) {
          const [t, r] = [enako(await beri(`a.${v.vrsta}`, paket(v))), enako(racunalniki[j]!)];
          if (t !== r) napake.push(`${v.id}: telefon ${t}, racunalnik ${r}`);
        }
      }
      assert.equal(napake.join("\n"), "");
    });
  }

  it("skupna tabela je cela; preglednic telefon ne bere kot besedilo", async () => {
    assert.ok(TABELA.primeri.length >= 600 && TABELA.primeriTabel.length > 0, "tabela primerov ni cela");
    const { beri } = telefon();
    for (const v of TABELA.primeriTabel) assert.equal((await beri(`a.${v.vrsta}`, paket(v))).besedilo, undefined, v.id);
  });

  it("vrednosti na meji tabele dovoljenega imajo na telefonu iste oznake", async () => {
    const { beri } = telefon();
    const napake: string[] = [];
    for (const v of VREDNOSTI) {
      const t = await beri(`a.${v.vrsta}`, paket(v));
      if (!t.besedilo?.includes("Vidno") || (t.izpusceno ?? []).join() !== (v.oznake!.length ? "pregled" : "")) napake.push(`${v.id}: ${enako(t)}`);
    }
    assert.equal(napake.join("\n"), "");
  });

  it("telefon pozna vsako oznako in vsak razlog jedra", () => {
    const [ts, kt] = ["./dokument-izvlecek.server.ts", "../../../openline/android/samostojna/src/main/kotlin/si/safeer/lina/samostojna/IstiBralnik.kt"].map((x) => readFileSync(new URL(x, import.meta.url), "utf8"));
    const clani = (tip: string) => [...new RegExp(`export type ${tip} =([^;]+);`).exec(ts!)![1]!.matchAll(/"(\w+)"/g)].map((m) => m[1]!);
    const vsi = [...clani("Izpusceno"), ...clani("RazlogDokumenta")];
    assert.ok(vsi.length >= 14);
    assert.deepEqual(vsi.filter((x) => !kt!.includes(`"${x}"`)), ["cas"], "neznano oznako ali razlog telefon zavrne in vzame rezervo; cas je rezerva namenoma");
  });

  it("pravi zavrnjeni dokumenti imajo izid, iz katerega telefon pove vzrok (IstiBralnikTest.kt)", async () => {
    const mapa = new URL("../../../openline/android/samostojna/src/test/resources/zavrnjeni/", import.meta.url);
    const { beri } = telefon();
    for (const { datoteka, izid } of JSON.parse(readFileSync(new URL("zavrnitve.json", mapa), "utf8")) as { datoteka: string; izid: Izid }[]) {
      const b = readFileSync(new URL(datoteka, mapa));
      const t = await beri(datoteka, b);
      assert.deepEqual(t, izid, datoteka);
      assert.equal(enako(t), enako(await racunalnik(datoteka, b)), datoteka);
    }
  });

  it("razlog zavrnitve pride iz jedra; napaka kode je brez razloga, da telefon vzame rezervo", async () => {
    const b = paket(TABELA.primeri.find((v) => v.vrsta === "docx" && !v.neberljiv)!);
    assert.deepEqual(await telefon(() => "!").beri("a.docx", b), { razlog: "bomba" });
    assert.deepEqual(await telefon(() => null).beri("a.docx", b), { razlog: "poskodovan" });
    assert.deepEqual(await telefon().beri("a.pdf", Buffer.from("%PDF-1.7")), {});
  });
});
