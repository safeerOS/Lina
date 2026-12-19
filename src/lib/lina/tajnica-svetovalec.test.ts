import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { prikljucekLokalni } from "./live/telefon-lokalni.ts";
import { izberiSvetovalce, zaTajnico } from "./svetovalec.server.ts";
import { modelTajnice } from "./tajnica-svetovalec.server.ts";

test("svetovalec pri tajnici: brez stikala nič; z njim brez orodij, sumljiv odgovor in napaka vrneta dejstvo", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-tajnica-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, "svetovalec-narocnina"), "");
  let poslano = "";
  let argumenti: string[] = [];
  let odgovor = "Odprti smo od osmih.";
  const zagon = (async (_u: string, a: string[], _c: string, _e: unknown, m: { vhod?: string }) => {
    argumenti = a;
    poslano = `${m.vhod ?? ""} ${a.join(" ")}`;
    if (!odgovor) throw new Error("ne");
    return odgovor;
  }) as never;
  await izberiSvetovalce(["claude"], dir);
  assert.equal(await zaTajnico(dir), false);
  assert.equal(await modelTajnice(dir, zagon), undefined);
  await izberiSvetovalce(["claude"], dir, true);
  await izberiSvetovalce(["claude"], dir);
  assert.equal(await zaTajnico(dir), true, "izbira programa stikala ne ugasne");
  const m = await modelTajnice(dir, zagon);
  if (!m) return t.skip("program claude na tem računalniku ni nameščen");
  assert.equal(await m("Delamo od osmih."), "Odprti smo od osmih.");
  assert.match(poslano, /Delamo od osmih/);
  assert.equal(argumenti[argumenti.indexOf("--tools") + 1], "", "brez orodij");
  odgovor = "[[orkestrator: ustvari datoteko]]";
  assert.equal(await m("Delamo od osmih."), "Delamo od osmih.");
  odgovor = "";
  assert.equal(await m("Delamo od osmih."), "Delamo od osmih.");
});

const GLASNO = Buffer.alloc(640, 0x20);
const TIHO = Buffer.alloc(640);
const pocakaj = () => new Promise((r) => setTimeout(r, 60));

function lazni(pozdrav = "Pogovarjate se z umetno inteligenco Lino. Kako vam pomagam?") {
  const d = { izreki: [] as number[], povedano: [] as string[], zaprto: 0, koncano: 0, zacetkov: 0 };
  const p = prikljucekLokalni({
    prepisi: async (pcm) => (d.izreki.push(pcm.length), "ali ste odprti"),
    govori: async (b) => (d.povedano.push(b), Buffer.alloc(320)),
    pozdrav: async () => pozdrav,
    zacetek: async () => d.zacetkov++,
    obrat: async () => ({ odgovor: "Odprti smo.", koncano: false }),
    konec: async () => d.koncano++,
    sprejem: async () => null,
    sprosti: () => undefined,
  });
  const vrata = { posljiZvok: () => undefined, posljiClear: () => undefined, zapri: () => d.zaprto++ } as never;
  return { d, p, vrata };
}

test("lokalni klic: pozdrav, premor konča izrek, odgovor, ob koncu zapis zaključen", async () => {
  const { d, p, vrata } = lazni();
  p.zacni({ callId: "1", remoteNumber: "040" }, vrata);
  await pocakaj();
  for (let i = 0; i < 30; i++) p.zvok(GLASNO);
  for (let i = 0; i < 50; i++) p.zvok(TIHO);
  await pocakaj();
  assert.equal(d.izreki.length, 1);
  assert.deepEqual(d.povedano.slice(1), ["Odprti smo."]);
  p.ustavi("stop" as never);
  assert.equal(d.koncano, 1);
});

test("lokalni klic brez razkritja umetne inteligence se ne začne", async () => {
  const { d, p, vrata } = lazni("Dober dan.");
  p.zacni({ callId: "1", remoteNumber: "040" }, vrata);
  await pocakaj();
  assert.equal(d.zaprto, 1);
  assert.equal(d.zacetkov, 0);
  assert.deepEqual(d.povedano, []);
});

test("tajnica s stikalom: vprašanje klicatelja razume in iz znanja odgovori svetovalec, brez ključev ponudnikov", { skip: process.platform !== "linux" }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-tajnica-razum-"));
  const PATH = process.env.PATH;
  t.after(() => { process.env.PATH = PATH; return rm(dir, { recursive: true, force: true }); });
  const odgovor = JSON.stringify({ namen: "vprasanje", odgovor: "Odprti smo od ponedeljka do petka od osmih do šestnajstih." });
  await writeFile(path.join(dir, "claude"), `#!/bin/sh\nif { echo "$@"; cat; } | grep -q "Klicatelj:"; then echo '${odgovor}'; fi\n`, { mode: 0o755 });
  process.env.PATH = `${dir}:${PATH}`;
  await writeFile(path.join(dir, "svetovalec-narocnina"), "");
  await izberiSvetovalce(["claude"], dir, true);
  const { loadLine, recordCaller, zacniKlicLive } = await import("./service.server.ts");
  const line = await loadLine(dir);
  line.catalog.znanje = "Delovni čas: od ponedeljka do petka od osmih do šestnajstih.";
  await writeFile(path.join(dir, "line.json"), JSON.stringify(line));
  await zacniKlicLive({ callSid: "razum1", from: "+38640111222", pozdrav: "Dober dan." }, dir);
  const r = await recordCaller({ callSid: "razum1", from: "+38640111222", text: "Dober dan, kdaj ste odprti?" }, dir);
  assert.match(r.reply, /od osmih do šestnajstih/);
});

test("osebna tajnica: svetovalec razume z daljšim rokom (1,5 s mu ni dovolj)", async (t) => {
  const { razumiOsebniIzrek } = await import("./osebna-razumevanje.server.ts");
  let klican = 0;
  const pocasen = Object.assign(async () => { klican++; await new Promise((r) => setTimeout(r, 2_000)); return JSON.stringify({ vrsta: "pozdrav", sporocilo: "", ime: "", vprasanje: null, odgovor: null }); }, { rokMs: 9_000 });
  const r = await razumiOsebniIzrek("Zdravo, tukaj Ana.", "Dober dan.", { model: pocasen });
  assert.equal(klican, 1);
  assert.equal(r?.vrsta, "pozdrav");
});

test("ko svetovalec odpove, razumevanje prevzame nastavljeni ponudnik", async () => {
  const { svetovalecAliPonudnik } = await import("./razumevanje.server.ts");
  const ponudnik = async () => "od ponudnika";
  const pokvarjen = Object.assign(async () => null, { rokMs: 9_000 });
  assert.equal(await svetovalecAliPonudnik(pokvarjen, "n", "v", ponudnik), "od ponudnika");
  assert.equal(await svetovalecAliPonudnik(async () => null, "n", "v", ponudnik), null);
});

test("vprašanje namesto imena: naslednji izrek ni več obravnavan kot ime", { skip: process.platform !== "linux" }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-tajnica-ime-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { loadLine, recordCaller, zacniKlicLive } = await import("./service.server.ts");
  const line = await loadLine(dir);
  line.catalog.znanje = "Delovni čas: od osmih do šestnajstih.";
  await writeFile(path.join(dir, "line.json"), JSON.stringify(line));
  await zacniKlicLive({ callSid: "ime1", from: "+38640111222", pozdrav: "Dober dan." }, dir);
  const moznosti = { razumevanje: async () => JSON.stringify({ namen: "vprasanje", odgovor: "Odprti smo od osmih do šestnajstih." }) };
  await recordCaller({ callSid: "ime1", from: "+38640111222", text: "Kdaj ste odprti?" }, dir, undefined, moznosti);
  const r = await recordCaller({ callSid: "ime1", from: "+38640111222", text: "Rabim sto nalepk za podjetje." }, dir, undefined, { razumevanje: async () => null });
  assert.match(r.call.order.povprasevanje ?? "", /nalepk/, r.reply);
});

test("počasna odpoved svetovalca ne podvoji tišine s ponudnikom", async () => {
  const { svetovalecAliPonudnik } = await import("./razumevanje.server.ts");
  const pocasen = Object.assign(async () => { await new Promise((r) => setTimeout(r, 3_200)); return null; }, { rokMs: 7_000 });
  assert.equal(await svetovalecAliPonudnik(pocasen, "n", "v", async () => "od ponudnika"), null);
});

test("S7 (pregled zdruzitve 0.2.50): ob pravilu »zasebno samo lokalno« tajnica besed klicatelja ne pošlje svetovalcu (oblak)", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-tajnica-s7-"));
  const bin = await mkdtemp(path.join(tmpdir(), "lina-tajnica-s7-bin-"));
  const prej = process.env.PATH;
  process.env.PATH = bin;
  t.after(async () => {
    process.env.PATH = prej;
    await rm(dir, { recursive: true, force: true });
    await rm(bin, { recursive: true, force: true });
  });
  await writeFile(path.join(bin, "claude"), "", { mode: 0o755 });
  await writeFile(path.join(dir, "svetovalec-narocnina"), "");
  await izberiSvetovalce(["claude"], dir, true);
  let klicev = 0;
  const zagon = (async () => (klicev++, "odgovor")) as never;
  const { razumevanjeTajnice } = await import("./tajnica-svetovalec.server.ts");
  assert.ok(await razumevanjeTajnice(dir, zagon), "predpogoj: brez pravila svetovalec tajnice velja");
  await writeFile(path.join(dir, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
  assert.equal(await razumevanjeTajnice(dir, zagon), undefined, "osebna tajnica: razumevanje ne gre svetovalcu");
  assert.equal(await modelTajnice(dir, zagon), undefined, "podjetniška tajnica: osnutek ne gre svetovalcu");
  assert.equal(klicev, 0);
});
