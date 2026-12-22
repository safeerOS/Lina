/**
 * U1 (pregled zdruzene 0.2.64, klici [0], [1], [3]): posodobitev pocaka tudi klic, ki prek <Dial> zvoni pri lastniku ali tece z njim, in delo
 * na Lininem zaslonu; lastnikov »posodobi zdaj« velja samo za delo, ki mu je bilo takrat pokazano.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { after, it } from "node:test";
import { aktivniKlici, koncajZvonjenje, oznaciZvonjenje, zvoneciKlici } from "./aktivni-klic.ts";
import { setupOwner } from "./auth.server.ts";
import { formaCatalog } from "./catalog.ts";
import { nastaviIzbiroMozganov } from "./izbira-mozganov.server.ts";
import * as P from "./posodobitev.server.ts";
import { savePravila } from "./pravila.server.ts";
import { samoLinux } from "./preizkus-platforma.ts";
import { publishLine } from "./service.server.ts";
import { handleVoiceRequest } from "./voice.server.ts";
import { koncajTekVLini, odpriTekVLini } from "./vprasanja-agentov.server.ts";
import { stanjeZankeLastnik, ukazZankeLastnik, ZankaZaslona } from "./zanka-zaslona.server.ts";

process.env.LINA_LLM = "0";
const KOREN = mkdtempSync(path.join(tmpdir(), "lina-posodobitev-klic-"));
after(() => rmSync(KOREN, { recursive: true, force: true }));
const mapa = () => mkdtempSync(path.join(KOREN, "p-"));
const spi = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function twilio(dir: string, params: Record<string, string>, pot = "/api/voice/incoming"): Promise<string> {
  const s = (process.env.TWILIO_AUTH_TOKEN = "twilio-zeton-preizkusa");
  const url = `https://lina.primer${pot}`;
  const podpis = createHmac("sha1", s).update(Object.keys(params).sort().reduce((a, k) => a + k + params[k], url)).digest("base64");
  const glave = { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": podpis };
  return (await handleVoiceRequest(new Request(url, { method: "POST", headers: glave, body: new URLSearchParams(params).toString() }), dir)).text();
}

it("klic, ki zvoni lastniku, zadrzi posodobitev; oglasil se je = konec zvonjenja; Linin prevzem = klic", { skip: samoLinux("stanje procesa bere /proc") }, async (t) => {
  const dir = mapa();
  const token = await setupOwner("geslo-test-1234", dir);
  await publishLine({ open: true, brezGlasu: true, catalog: formaCatalog() }, { token }, dir);
  await savePravila({ preusmeritev: "+38640000199" }, token, dir);
  const klic = { CallSid: "CA1", From: "+38640000181", To: "+38610000000" };
  assert.equal(await P.kajTece(dir), null);
  assert.match(await twilio(dir, { ...klic, CallStatus: "ringing" }), /<Dial timeout="28"/);
  assert.equal(await P.kajTece(dir), "klic", "med zvonjenjem");
  await twilio(dir, { ...klic, CallSid: "CA-DRUG", CallStatus: "completed" }, "/api/voice/status");
  assert.equal(await P.kajTece(dir), "klic", "konec drugega klica zvonjenja ne pobrise");
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  t.mock.timers.tick(40 * 60_000);
  assert.equal(await P.kajTece(dir), "klic", "lastnik se je oglasil in govori 40 minut");
  t.mock.timers.reset();
  await twilio(dir, { ...klic, CallStatus: "in-progress", DialCallStatus: "completed" }, "/api/voice/turn");
  assert.equal(await P.kajTece(dir), null, "pogovor z lastnikom je koncan");
  await twilio(dir, { ...klic, CallSid: "CA2", CallStatus: "ringing" });
  await twilio(dir, { ...klic, CallSid: "CA2", CallStatus: "in-progress", DialCallStatus: "no-answer" }, "/api/voice/turn");
  assert.equal(await P.kajTece(dir), "klic", "prevzela je Lina");
  aktivniKlici.delete(dir);
});

it("zvonjenje brez action: konec sporoci otrokov krak; ce se izgubi tudi ta, po 4 urah (meja Twilia) ne zadrzi vec", { skip: samoLinux("stanje procesa bere /proc") }, async (t) => {
  const dir = mapa();
  const token = await setupOwner("geslo-test-1234", dir);
  await publishLine({ open: true, brezGlasu: true, catalog: formaCatalog() }, { token }, dir);
  await savePravila({ preusmeritev: "+38640000199" }, token, dir);
  const klic = { From: "+38640000181", To: "+38610000000" };
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  await twilio(dir, { ...klic, CallSid: "CA7", CallStatus: "ringing" });
  await twilio(dir, { CallSid: "CA7-otrok", ParentCallSid: "CA7", CallStatus: "canceled" }, "/api/voice/status");
  assert.equal(await P.kajTece(dir), "klic", "Twilio takoj zatem poklice se action");
  t.mock.timers.tick(31_000);
  assert.equal(await P.kajTece(dir), null);
  oznaciZvonjenje(dir, "CA9");
  assert.deepEqual([zvoneciKlici(dir), zvoneciKlici(`${dir}-drug`)], [["CA9"], []]);
  koncajZvonjenje(dir, "CA-NEZNAN", 30_000);
  assert.deepEqual(zvoneciKlici(dir), ["CA9"], "konec neznanega klica ne ustvari znaka");
  t.mock.timers.tick(4 * 3600_000);
  assert.deepEqual(zvoneciKlici(dir), []);
});

it("pravilo »zasebno samo lokalno«, vklopljeno med zvonjenjem: konec zveze znak vseeno pobrise", { skip: samoLinux("stanje procesa bere /proc") }, async () => {
  const dir = mapa();
  const token = await setupOwner("geslo-test-1234", dir);
  await publishLine({ open: true, brezGlasu: true, catalog: formaCatalog() }, { token }, dir);
  await savePravila({ preusmeritev: "+38640000199" }, token, dir);
  const klic = { CallSid: "CA8", From: "+38640000181", To: "+38610000000" };
  await twilio(dir, { ...klic, CallStatus: "ringing" });
  await nastaviIzbiroMozganov({ zasebnoLokalno: true, sprejemTwilioObZasebnem: false }, token, dir);
  assert.match(await twilio(dir, { ...klic, CallStatus: "in-progress", DialCallStatus: "no-answer" }, "/api/voice/turn"), /<Hangup/);
  assert.equal(await P.kajTece(dir), null);
});

it("delo na Lininem zaslonu = naloga, tudi ko caka lastnika; ustavljeno ne", { skip: samoLinux("stanje procesa bere /proc") }, async () => {
  const dir = mapa();
  const token = await setupOwner("geslo-test-1234", dir);
  let drzi = () => undefined as void;
  const pravi = ZankaZaslona.prototype.ukaz;
  ZankaZaslona.prototype.ukaz = function (this: ZankaZaslona, ...a: Parameters<typeof pravi>) {
    const z = this as unknown as { odv: Record<string, unknown> };
    z.odv = { ...z.odv, naslednjaKoda: undefined, nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: {} }), beriDrevo: () => new Promise((r) => (drzi = () => r("konec"))) };
    return pravi.apply(this, a);
  };
  try {
    await ukazZankeLastnik({ ukaz: "cilj", besedilo: "uredi datoteko", koncan: true }, token, dir);
    await spi(100);
    assert.equal((await stanjeZankeLastnik(token, dir)).faza, "dela");
    assert.equal(await P.kajTece(dir), "naloga");
    await ukazZankeLastnik({ ukaz: "ustavi" }, token, dir);
    assert.equal(await P.kajTece(dir), null);
  } finally {
    drzi();
    ZankaZaslona.prototype.ukaz = pravi;
  }
});

/** Posodobitev, ki caka na klic CA-A; lastnik klikne »posodobi zdaj«. Vrne stevec zaprtij Line in lazno skripto. */
async function posodobiMedKlicem(o: { naloga?: boolean } = {}) {
  const dir = mapa();
  const vir = mapa();
  const token = await setupOwner("geslo-test-1234", dir);
  writeFileSync(path.join(vir, "lina-lupina_0.3.0_amd64.deb"), "paket");
  writeFileSync(path.join(dir, "posodobitev.json"), JSON.stringify({ mapa: vir }));
  const otrok = Object.assign(new EventEmitter(), { unref() {}, stdin: new PassThrough(), stdout: new PassThrough() });
  const stanje = { zaprta: 0, napisano: "" };
  otrok.stdin.on("data", (k) => (stanje.napisano += String(k)));
  const odv = {
    platforma: "linux", arh: "x64", skripta: "/ni", obstaja: () => true, env: {}, korakMs: 10, zapri: () => void stanje.zaprta++, zazeni: () => otrok,
    fetchFn: async () => { throw new Error("brez omrezja"); },
    izvedi: async (p: string) => (p.endsWith("dpkg-query") ? "0.2.0" : "Package: lina-lupina\nVersion: 0.3.0\n"),
  } as unknown as P.Odvisnosti;
  aktivniKlici.set(dir, { sid: "CA-A", zadnji: Date.now() });
  if (o.naloga) odpriTekVLini(dir, "c-prej", dir, false);
  await P.zacniPosodobitev(token, dir, odv);
  otrok.stdout.write("pripravljen\n");
  await spi(150);
  assert.equal(await P.posodobiKljubCakanju(token, dir), true);
  return { dir, token, otrok, stanje, caka: async () => ((await P.stanjePosodobitve(token, dir, odv)) as { caka?: string }).caka, konec: () => { aktivniKlici.delete(dir); otrok.emit("exit"); } };
}

for (const [ime, premor] of [["po premoru", 60], ["takoj za njim", 0]] as const)
  it(`»posodobi zdaj« med klicem A ne prekine klica B, ki se zacne ${ime} med vpisom gesla`, { skip: samoLinux("posodobitev je samo za Linux") }, async () => {
    const p = await posodobiMedKlicem();
    aktivniKlici.delete(p.dir);
    if (premor) await spi(premor);
    aktivniKlici.set(p.dir, { sid: "CA-B", zadnji: Date.now() });
    p.otrok.stdout.write("overjeno\n");
    await spi(150);
    assert.equal(p.stanje.zaprta, 0, "klic B tece");
    aktivniKlici.delete(p.dir);
    await spi(150);
    assert.equal(p.stanje.zaprta, 1, "po klicu B se posodobitev izvede");
    p.konec();
  });

it("»posodobi zdaj« med klicem A ne prekine naloge, ki se zacne, ko klic A se tece", { skip: samoLinux("posodobitev je samo za Linux") }, async () => {
  const p = await posodobiMedKlicem();
  odpriTekVLini(p.dir, "c-nova", p.dir, false);
  p.otrok.stdout.write("overjeno\n");
  await spi(150);
  assert.equal(p.stanje.zaprta, 0, "nove naloge lastnik ni videl");
  koncajTekVLini(p.dir, "c-nova", true);
  await spi(150);
  assert.equal(p.stanje.zaprta, 1);
  p.konec();
});

it("tece klic in naloga: »posodobi zdaj« ob napisu »klic« naloge ne prekine; ta je pokazana posebej in rabi svoj klik", { skip: samoLinux("posodobitev je samo za Linux") }, async () => {
  const p = await posodobiMedKlicem({ naloga: true });
  assert.equal(p.stanje.napisano.includes("da\n"), false, "naloga lastniku se ni bila pokazana");
  await spi(60);
  assert.equal((await p.caka()), "naloga");
  assert.equal(await P.posodobiKljubCakanju(p.token, p.dir), true);
  assert.equal(p.stanje.napisano.includes("da\n"), true);
  koncajTekVLini(p.dir, "c-prej", true);
  p.konec();
});

it("isto vrsto dela loci po izvedbi: nov odgovor in nova programerska naloga nista ista kot prejsnja", async () => {
  const vrsta = (k: string) => (globalThis as unknown as Record<symbol, Map<string, unknown>>)[Symbol.for(k)];
  await import("./asistent-pogovor.server.ts");
  await import("./programerska-naloga.server.ts");
  for (const k of ["lina.pogovor.vrsta", "lina.programerska.tekoce"]) {
    const dir = mapa();
    const kljuci = async () => [...(await P.tekoceDelo(dir)).keys()];
    vrsta(k)!.set(dir, { izvedba: 1 });
    const prvi = await kljuci();
    assert.deepEqual([prvi.length, (await kljuci())[0] === prvi[0]], [1, true], k);
    vrsta(k)!.set(dir, { izvedba: 2 });
    assert.notEqual((await kljuci())[0], prvi[0], k);
    vrsta(k)!.delete(dir);
  }
});

it("»posodobi zdaj« med klicem A velja tudi po geslu, ce klic A se tece", { skip: samoLinux("posodobitev je samo za Linux") }, async () => {
  const p = await posodobiMedKlicem();
  p.otrok.stdout.write("overjeno\n");
  await spi(150);
  assert.equal(p.stanje.zaprta, 1);
  p.konec();
});
