/**
 * Lastnik 19. 12. 2026: svetovalec se pripravi ob prihodu klica, medtem ko tece posneti pozdrav. Izmerjeno: hladen zagon claude 2,1 s,
 * topla seja 1,0-1,1 s na odgovor in si zapomni prejsnji del klica. En proces na klic, vprasanja po vrsti, konec ob mirovanju ali koncu.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const LAZNI = (dnevnik: string) => `#!${process.execPath}
const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(dnevnik)}, "zagon " + process.argv.slice(2).join(" ") + "\\n");
let ostanek = ""; const spomin = [];
process.stdin.on("data", (d) => {
  ostanek += d; let i;
  while ((i = ostanek.indexOf("\\n")) >= 0) {
    const v = JSON.parse(ostanek.slice(0, i)); ostanek = ostanek.slice(i + 1);
    spomin.push(v.message.content);
    process.stdout.write(JSON.stringify({ type: "system" }) + "\\n");
    const zakasnitev = v.message.content.includes("POCASI") ? 3000 : 0;
    const besedilo = v.message.content.includes("DOLGO") ? "x".repeat(5000) : "odgovor " + spomin.length + " " + v.message.content.slice(0, 20);
    setTimeout(() => process.stdout.write(JSON.stringify({ type: "result", is_error: v.message.content.includes("NAPAKA"), result: besedilo }) + "\\n"), zakasnitev);
  }
});
`;

test("topla seja tajnice: en zagon za vec vprasanj, spomin klica, rok, konec", { skip: process.platform !== "linux" }, async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-topla-")));
  const [dir, bin, dom] = await Promise.all(["d", "b", "h"].map((x) => mkdtemp(path.join(koren, x))));
  const dnevnik = path.join(koren, "zagoni.txt");
  const staro = [process.env.PATH, process.env.HOME];
  const { koncajToploTajnico, vprasajToplo: vprasaj, zacniToploTajnico, vKlicuTajnice } = await import("./tajnica-topla.server.ts");
  let trenutni = "CA1";
  const vprasajToplo = (d: string, p: string, sg: AbortSignal, najvec = 900) => vKlicuTajnice(trenutni, () => vprasaj(d, p, sg, najvec));
  t.after(async () => {
    koncajToploTajnico(dir!);
    [process.env.PATH, process.env.HOME] = staro;
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  process.env.PATH = bin; process.env.HOME = dom;
  await writeFile(path.join(bin!, "claude"), LAZNI(dnevnik), { mode: 0o755 });

  // brez pripravljene seje: null (klicatelj uporabi obstojeci hladni klic)
  assert.equal(await vprasajToplo(dir!, "brez seje", AbortSignal.timeout(2000)), null);
  await zacniToploTajnico(dir!, "CA1");
  await zacniToploTajnico(dir!, "CA1"); // naslednji obrat istega klica ne zazene drugega procesa
  assert.equal(await vprasajToplo(dir!, "Stranka je Ana", AbortSignal.timeout(2000)), "odgovor 1 Stranka je Ana");
  assert.equal(await vprasajToplo(dir!, "Kako ji je ime", AbortSignal.timeout(2000)), "odgovor 2 Kako ji je ime");
  assert.equal(await vprasajToplo(dir!, "NAPAKA api", AbortSignal.timeout(2000)), null, "is_error ni odgovor");
  const zagoni = (await readFile(dnevnik, "utf8")).trim().split("\n");
  assert.equal(zagoni.length, 1);
  assert.match(zagoni[0]!, /--tools  --strict-mcp-config .*--input-format stream-json --output-format stream-json/);
  // rok: pocasen odgovor vrne null, seja se zapre (nepopoln odgovor ne sme priti v naslednje vprasanje)
  assert.equal(await vprasajToplo(dir!, "POCASI", AbortSignal.timeout(300)), null);
  assert.equal(await vprasajToplo(dir!, "po roku", AbortSignal.timeout(2000)), null);
  // pregled ECC 1: obrat brez klica ali z drugim klicem ne gre v tujo sejo
  await zacniToploTajnico(dir!, "CA1");
  trenutni = "CA9";
  assert.equal(await vprasajToplo(dir!, "tuj klic", AbortSignal.timeout(2000)), null);
  assert.equal(await vprasaj(dir!, "brez klica", AbortSignal.timeout(2000), 900), null);
  // pregled ECC 2: rok prejsnjega obrata po odgovoru ne ubije seje
  trenutni = "CA1";
  assert.match(await vprasajToplo(dir!, "prvi", AbortSignal.timeout(150)) ?? "", /prvi/);
  await new Promise((r) => setTimeout(r, 300));
  assert.match(await vprasajToplo(dir!, "drugi", AbortSignal.timeout(2000)) ?? "", /drugi/, "seja mora ostati topla");
  // pregled ECC 4: odgovor ima isto mejo kot hladna pot
  assert.equal((await vprasajToplo(dir!, "DOLGO", AbortSignal.timeout(2000), 10))!.length, 10);
  // nov klic: nova seja brez spomina prejsnjega klicatelja
  trenutni = "CA2";
  await zacniToploTajnico(dir!, "CA2");
  assert.equal(await vprasajToplo(dir!, "Drugi klicatelj", AbortSignal.timeout(2000)), "odgovor 1 Drugi klicatelj");
  trenutni = "CA3";
  await zacniToploTajnico(dir!, "CA3");
  assert.equal(await vprasajToplo(dir!, "Tretji klicatelj", AbortSignal.timeout(2000)), "odgovor 1 Tretji klicatelj", "seja CA2 ne sme preziveti novega klica");
  // konec klica: seja zaprta
  trenutni = "CA4";
  await zacniToploTajnico(dir!, "CA4");
  koncajToploTajnico(dir!);
  assert.equal(await vprasajToplo(dir!, "po koncu", AbortSignal.timeout(2000)), null);
});

test("tajnica uporabi toplo sejo, ko je pripravljena; brez nje dosedanji hladni klic", { skip: process.platform !== "linux" }, async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-topla2-")));
  const [dir, bin, dom] = await Promise.all(["d", "b", "h"].map((x) => mkdtemp(path.join(koren, x))));
  const dnevnik = path.join(koren, "zagoni.txt");
  const staro = [process.env.PATH, process.env.HOME];
  const { koncajToploTajnico } = await import("./tajnica-topla.server.ts");
  t.after(async () => {
    koncajToploTajnico(dir!);
    [process.env.PATH, process.env.HOME] = staro;
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  process.env.PATH = bin; process.env.HOME = dom;
  await writeFile(path.join(bin!, "claude"), LAZNI(dnevnik), { mode: 0o755 });
  await writeFile(path.join(dir!, "svetovalec-narocnina"), "");
  const { izberiSvetovalce } = await import("./svetovalec.server.ts");
  await izberiSvetovalce(["claude"], dir, true);
  await izberiSvetovalce(["claude"], dir);
  const { modelTajnice, pripraviTajnicoObKlicu } = await import("./tajnica-svetovalec.server.ts");
  let hladnih = 0;
  const hladen = (async () => (hladnih++, "Hladen odgovor.")) as never;
  const m = await modelTajnice(dir, hladen);
  assert.ok(m);
  assert.equal(await m("Delamo od osmih."), "Hladen odgovor.");
  await pripraviTajnicoObKlicu(dir, "CA7");
  const { vKlicuTajnice: vk } = await import("./tajnica-topla.server.ts");
  assert.match(await vk("CA7", () => m("Delamo od osmih.")), /^odgovor 1 /);
  assert.equal(hladnih, 1, "s toplo sejo brez hladnega zagona");
});

test("vezava: preverjena zahteva klica pripravi toplo sejo za svoj CallSid", async () => {
  const s = await readFile(new URL("./voice.server.ts", import.meta.url), "utf8");
  const i = s.indexOf("if (!podpisVeljaven) return forbidden();");
  const j = s.indexOf("pripraviTajnicoObKlicu(r, params.CallSid!)");
  const k = s.indexOf("vstopiVKlicTajnice(params.CallSid);");
  assert.ok(k > i && k < j, "obrati te zahteve vezani na CallSid");
  assert.ok(i > 0 && j > i, "priprava sele po preverbi podpisa Twilio");
});

test("konec klica zapre samo sejo tega klica; drug klic ali pomozni krak ne zapre seje klica v teku", async (t) => {
  const s = await readFile(new URL("./voice.server.ts", import.meta.url), "utf8");
  const pocisti = s.slice(s.indexOf("function pocistiKlic("), s.indexOf("function pocistiKlic(") + 600);
  assert.match(pocisti, /koncajToploTajnico\(root, sid\)/, "konec klica zapre toplo sejo");
  const i = s.indexOf("pripraviTajnicoObKlicu(r, params.CallSid!)");
  const pred = s.slice(i - 900, i);
  assert.match(pred, /ParentCallSid/, "pomozni krak (Dial) ne pripravlja seje");
  assert.match(pred, /klicTeceZdaj\(resolveDataDir\(dir\)\) \? aktivniKlici\.get\(/, "drug klic ob zasedeni liniji ne zamenja seje; zastarel zapis (izgubljen konec klica) linije ne drzi");
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-topla3-")));
  const [dir, bin, dom] = await Promise.all(["d", "b", "h"].map((x) => mkdtemp(path.join(koren, x))));
  const staro = [process.env.PATH, process.env.HOME];
  const m = await import("./tajnica-topla.server.ts");
  t.after(async () => {
    m.koncajToploTajnico(dir!);
    [process.env.PATH, process.env.HOME] = staro;
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  process.env.PATH = bin; process.env.HOME = dom;
  await writeFile(path.join(bin!, "claude"), LAZNI(path.join(koren, "z.txt")), { mode: 0o755 });
  await m.zacniToploTajnico(dir!, "CA1");
  m.koncajToploTajnico(dir!, "CA9");
  assert.ok(await m.vKlicuTajnice("CA1", () => m.vprasajToplo(dir!, "se tu", AbortSignal.timeout(2000), 900)), "tuj konec ne zapre seje");
  m.koncajToploTajnico(dir!, "CA1");
  assert.equal(await m.vKlicuTajnice("CA1", () => m.vprasajToplo(dir!, "po koncu", AbortSignal.timeout(2000), 900)), null);
});

test("topla seja: ne ob zavrnjenem Twiliu, zaprti liniji, poti Live ali koncanem statusu; zapre se ob odlozitvi, prekinitvi in botu (pregled agy 19. 12.)", async () => {
  const s = await readFile(new URL("./voice.server.ts", import.meta.url), "utf8");
  const i = s.indexOf("pripraviTajnicoObKlicu(");
  const pred = s.slice(i - 900, i);
  assert.match(pred, /\["", "queued", "ringing", "in-progress"\]\.includes\(\(params\.CallStatus \?\? ""\)\.trim\(\)\.toLowerCase\(\)\)/, "samo dejavni statusi");
  assert.match(pred, /zavrniTwilioObPravilu\(r\)\) return;/);
  assert.match(pred, /\.open \|\| \(await loadPravila\(r\)\)\.naPot === "live"\) return;/);
  assert.match(s, /if \(odlocitev === "prekini"\) \{\s*koncajToploTajnico\(root, callSid\);/);
  assert.match(s, /jeSumljivBot\([^\n]*\n\s*koncajToploTajnico\(root, sid\);/);
  assert.equal(s.match(/if \(hangup\) koncajToploTajnico\(/g)?.length, 2, "obe poti z odlozitvijo");
});

test("konec klica ali Ustavi vse MED zagonom: seja se ne objavi, proces se ne zazene (pregled agy 5 / Grok 1, 19. 12.)", { skip: process.platform !== "linux" }, async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-topla4-")));
  const [dir, bin, dom] = await Promise.all(["d", "b", "h"].map((x) => mkdtemp(path.join(koren, x))));
  const dnevnik = path.join(koren, "zagoni.txt");
  const staro = [process.env.PATH, process.env.HOME];
  const { koncajToploTajnico, vprasajToplo, zacniToploTajnico, vKlicuTajnice } = await import("./tajnica-topla.server.ts");
  t.after(async () => {
    koncajToploTajnico(dir!);
    [process.env.PATH, process.env.HOME] = staro;
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  process.env.PATH = bin; process.env.HOME = dom;
  await writeFile(path.join(bin!, "claude"), LAZNI(dnevnik), { mode: 0o755 });
  const z1 = zacniToploTajnico(dir!, "CB1");
  koncajToploTajnico(dir!, "CB1"); // konec klica, preden je zagon koncal
  await z1;
  assert.equal(await vKlicuTajnice("CB1", () => vprasajToplo(dir!, "po koncu", AbortSignal.timeout(1000), 900)), null);
  await zacniToploTajnico(dir!, "CB1"); // pozen webhook koncanega klica seje ne obudi
  assert.equal(await vKlicuTajnice("CB1", () => vprasajToplo(dir!, "pozno", AbortSignal.timeout(1000), 900)), null);
  const z2 = zacniToploTajnico(dir!, "CB2");
  koncajToploTajnico(dir!); // Ustavi vse
  await z2;
  assert.equal(await vKlicuTajnice("CB2", () => vprasajToplo(dir!, "po ustavi", AbortSignal.timeout(1000), 900)), null);
  await zacniToploTajnico(dir!, "CB3"); // nov klic po Ustavi vse dela normalno
  assert.match(String(await vKlicuTajnice("CB3", () => vprasajToplo(dir!, "nov", AbortSignal.timeout(2000), 900))), /^odgovor 1 nov/);
});
