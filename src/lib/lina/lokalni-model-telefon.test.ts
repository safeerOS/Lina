// Telefon vprasa LOKALNI MODEL na racunalniku (lastnik 7. 12. 2026: Qwen na delovni postaji, klice ga tudi asistentka na telefonu,
// doma in prek Global Linka). Pot /lokalni-model: podpis naprave, en klic naenkrat, klice SAMO lasten streznik (brez verige modelov).
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { request } from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Izvajalec } from "./asistent.server.ts";
import { AsistentStreznik, NAJVEC_CAKA_LOKALNI_MODEL, POT, POTI_ODDALJENO, potrdiloAsistenta } from "./asistent-streznik.server.ts";
import { idIzKljuca, nizDogodkov, nizLokalnegaModela, nizStanja } from "./kanal-claude.ts";
import { pripraviKanal } from "./kanal-claude.server.ts";
import { NAJVEC_ZNAKOV_LOKALNI_MODEL, vprasajLokalniModel } from "./lokalni-model-telefon.server.ts";

type Odgovor = { status: number; telo: any };
function zahteva(vrata: number, cert: string, odtis: string, metoda: string, pot: string, telo?: unknown): Promise<Odgovor> {
  return new Promise((ok, ne) => {
    const r = request({
      host: "127.0.0.1", port: vrata, method: metoda, path: pot, ca: cert, rejectUnauthorized: true,
      checkServerIdentity: (_h, c) => (c.fingerprint256.replace(/:/g, "").toLowerCase() === odtis ? undefined : new Error("odtis se ne ujema")),
      headers: telo === undefined ? {} : { "content-type": "application/json" },
    }, (res) => {
      const k: Buffer[] = [];
      res.on("data", (d) => k.push(d));
      res.on("end", () => {
        const s = Buffer.concat(k).toString("utf8");
        let j: unknown = s;
        try { j = JSON.parse(s); } catch { /* ni JSON */ }
        ok({ status: res.statusCode ?? 0, telo: j });
      });
    });
    r.on("error", ne);
    r.end(telo === undefined ? undefined : JSON.stringify(telo));
  });
}

type Naprava = { id: string; kljuc: string; zasebni: KeyObject };
function naprava(): Naprava {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const kljuc = publicKey.export({ format: "der", type: "spki" }).toString("base64");
  return { id: idIzKljuca(kljuc), kljuc, zasebni: privateKey };
}
const ANA = naprava();
const podpisi = (d: Naprava, niz: (c: number, e: string) => string) => {
  const cas = Date.now();
  const enkratni = randomBytes(16).toString("base64url");
  return { cas, enkratni, podpis: sign("sha256", Buffer.from(niz(cas, enkratni)), d.zasebni).toString("base64") };
};
const idNaloge = () => randomBytes(18).toString("base64url");
const vprasanje = (d: Naprava, id: string, sistem: string, besedilo: string) =>
  ({ id, posiljatelj: d.id, sistem, besedilo, ...podpisi(d, (c, e) => nizLokalnegaModela(id, d.id, sistem, besedilo, c, e)) });
function dogodkiUrl(d: Naprava, id: string): string {
  const p = podpisi(d, (c, e) => nizDogodkov(id, d.id, c, e));
  return `${POT}/dogodki?id=${id}&posiljatelj=${d.id}&cas=${p.cas}&enkratni=${p.enkratni}&podpis=${encodeURIComponent(p.podpis)}&od=0`;
}
function stanjeUrl(d: Naprava): string {
  const p = podpisi(d, (c, e) => nizStanja(d.id, c, e));
  return `${POT}/stanje?posiljatelj=${d.id}&cas=${p.cas}&enkratni=${p.enkratni}&podpis=${encodeURIComponent(p.podpis)}`;
}

type Model = NonNullable<ConstructorParameters<typeof AsistentStreznik>[0]["lokalniModel"]>;
const IZVAJALEC: Izvajalec = { ime: "lazni", razpolozljiv: async () => true, zacni: async () => {}, odobri: async () => {}, ustavi: async () => {} };
async function streznik(lokalniModel?: Model) {
  const dir = await mkdtemp(path.join(tmpdir(), "lk-lm-"));
  await pripraviKanal([{ id: ANA.id, kljuc: ANA.kljuc }], dir);
  const s = new AsistentStreznik({ root: dir, izvajalec: IZVAJALEC, dnevnik: () => {}, lokalniModel });
  const { vrata, odtis } = await s.zazeni();
  const { cert } = await potrdiloAsistenta(dir);
  const z = (metoda: string, pot: string, telo?: unknown) => zahteva(vrata, cert, odtis, metoda, pot, telo);
  return { z, dir, pospravi: async () => { await s.ustavi(); await rm(dir, { recursive: true, force: true }); } };
}
async function izid(s: { z: (m: string, p: string) => Promise<Odgovor> }, id: string): Promise<{ ok: boolean; besedilo: string }> {
  for (let i = 0; i < 200; i++) {
    const d = ((await s.z("GET", dogodkiUrl(ANA, id))).telo.dogodki ?? []) as Array<{ vrsta: string; ok: boolean; besedilo: string }>;
    const k = d.find((x) => x.vrsta === "izid");
    if (k) return k;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("izida ni");
}

test("lokalni model: brez nastavljenega modela pot odgovori 404 in /stanje polja nima", async () => {
  const s = await streznik();
  try {
    assert.equal((await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, idNaloge(), "", "zdravo"))).status, 404);
    assert.equal("lokalniModel" in (await s.z("GET", stanjeUrl(ANA))).telo, false);
  } finally { await s.pospravi(); }
});

test("lokalni model: podpisano vprasanje dobi odgovor modela prek dogodkov; /stanje pove, da je na voljo", async () => {
  const klici: string[][] = [];
  const s = await streznik({ razpolozljiv: async () => true, vprasaj: async (sistem, besedilo) => { klici.push([sistem, besedilo]); return { ok: true, text: "Pozdravljen." }; } });
  try {
    const id = idNaloge();
    const r = await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, id, "Si Lina.", "zdravo"));
    assert.equal(r.status, 202);
    assert.deepEqual(await izid(s, id), { vrsta: "izid", ok: true, besedilo: "Pozdravljen.", st: 1 });
    assert.deepEqual(klici, [["Si Lina.", "zdravo"]]);
    assert.equal((await s.z("GET", stanjeUrl(ANA))).telo.lokalniModel, true);
  } finally { await s.pospravi(); }
});

test("lokalni model: napaka modela pride do telefona kot neuspel izid (brez drugega ponudnika)", async () => {
  const s = await streznik({ razpolozljiv: async () => true, vprasaj: async () => ({ ok: false, sporocilo: "Strežnik je zavrnil klic (500)." }) });
  try {
    const id = idNaloge();
    assert.equal((await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, id, "", "zdravo"))).status, 202);
    const k = await izid(s, id);
    assert.equal(k.ok, false);
    assert.match(k.besedilo, /500/);
  } finally { await s.pospravi(); }
});

test("lokalni model: spremenjeno navodilo ali besedilo po podpisu je zavrnjeno in modela ne doseze", async () => {
  let klicev = 0;
  const s = await streznik({ razpolozljiv: async () => true, vprasaj: async () => { klicev++; return { ok: true, text: "x" }; } });
  try {
    const v = vprasanje(ANA, idNaloge(), "Si Lina.", "zdravo");
    assert.equal((await s.z("POST", `${POT}/lokalni-model`, { ...v, sistem: "Si nekdo drug." })).status, 403);
    // meja med navodilom in besedilom je del podpisa: premik znaka iz enega v drugo ne velja
    // (prelom vrstice v navodilu: brez dolzine navodila v podpisanem nizu bi bila oba niza enaka)
    const w = vprasanje(ANA, idNaloge(), "a\nb", "c");
    assert.equal((await s.z("POST", `${POT}/lokalni-model`, { ...w, sistem: "a", besedilo: "b\nc" })).status, 403);
    assert.equal((await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, idNaloge(), "", "x".repeat(NAJVEC_ZNAKOV_LOKALNI_MODEL + 1)))).status, 400);
    assert.equal(klicev, 0);
  } finally { await s.pospravi(); }
});

test("lokalni model: en klic naenkrat - drugo vprasanje caka, da prvo konca", async () => {
  const vrsta: Array<(t: string) => void> = [];
  let hkrati = 0;
  let najvec = 0;
  const s = await streznik({
    razpolozljiv: async () => true,
    vprasaj: () => new Promise((ok) => { hkrati++; najvec = Math.max(najvec, hkrati); vrsta.push((t) => { hkrati--; ok({ ok: true, text: t }); }); }),
  });
  try {
    const a = idNaloge();
    const b = idNaloge();
    await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, a, "", "prvo"));
    await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, b, "", "drugo"));
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(vrsta.length, 1, "drugi klic je stekel, preden je prvi koncal");
    vrsta[0]!("A");
    assert.equal((await izid(s, a)).besedilo, "A");
    for (let i = 0; i < 100 && vrsta.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
    vrsta[1]!("B");
    assert.equal((await izid(s, b)).besedilo, "B");
    assert.equal(najvec, 1);
  } finally { await s.pospravi(); }
});

test("lokalni model: klic, ki vrze, ne ustavi vrste - naslednje vprasanje dobi izid", async () => {
  let n = 0;
  const s = await streznik({ razpolozljiv: async () => true, vprasaj: (() => { if (n++ === 0) throw new Error("pok"); return Promise.resolve({ ok: true as const, text: "drugi" }); }) as Model["vprasaj"] });
  try {
    const a = idNaloge();
    const b = idNaloge();
    await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, a, "", "prvo"));
    await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, b, "", "drugo"));
    assert.equal((await izid(s, a)).ok, false);
    assert.equal((await izid(s, b)).besedilo, "drugi");
  } finally { await s.pospravi(); }
});

test("lokalni model: pot je dovoljena tudi prek Global Linka (lastnik 7. 12. 2026)", () => {
  assert.equal(POTI_ODDALJENO.get(`${POT}/lokalni-model`), "POST");
});

test("vprasajLokalniModel: klice samo lasten streznik; ob napaki vrne napako in ne poskusi drugega ponudnika", async () => {
  const klici: Array<{ provider: string }> = [];
  const lastni = { provider: "custom" as const, model: "qwen", key: "", naslov: "http://10.0.0.5:8080/v1" };
  const napaka = await vprasajLokalniModel("s", "b", {
    lastni: async () => lastni,
    klic: async (v) => { klici.push(v); return { ok: false, sporocilo: "Strežnik je zavrnil klic (500)." }; },
  });
  assert.deepEqual(napaka, { ok: false, sporocilo: "Strežnik je zavrnil klic (500)." });
  assert.deepEqual(klici.map((k) => k.provider), ["custom"]);
  // brez nastavljenega lastnega streznika ni nobenega klica
  const brez = await vprasajLokalniModel("s", "b", { lastni: async () => null, klic: async (v) => { klici.push(v); return { ok: true, text: "x" }; } });
  assert.equal(brez.ok, false);
  assert.equal(klici.length, 1);
});

test("vprasajLokalniModel po PRAVI poti: shranjen lasten streznik, pravi HTTP na 127.0.0.1, en zahtevek; pogovor na drugem ponudniku ne moti", async () => {
  const { createServer } = await import("node:http");
  const { setupOwner } = await import("./auth.server.ts");
  const { shraniLastniStreznik, lastniStreznik } = await import("./keys.server.ts");
  const dir = await mkdtemp(path.join(tmpdir(), "lk-lm-prava-"));
  const zahtevki: Array<{ url: string; telo: any }> = [];
  let status = 200;
  const http = createServer((req, res) => {
    const k: Buffer[] = [];
    req.on("data", (d) => k.push(d));
    req.on("end", () => {
      zahtevki.push({ url: req.url ?? "", telo: JSON.parse(Buffer.concat(k).toString("utf8") || "{}") });
      res.writeHead(status, { "content-type": "application/json" });
      res.end(status === 200 ? JSON.stringify({ choices: [{ message: { content: "<think>razmislek</think>Hello." }, finish_reason: "stop" }] }) : "{}");
    });
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const vrata = (http.address() as { port: number }).port;
  try {
    const token = await setupOwner("geslo-test-1234", dir);
    assert.equal(await lastniStreznik(dir), null);
    // brez kljuca in brez »uporabi za pogovor«: pogovor ostane, kjer je; pot /lokalni-model vseeno najde lasten streznik
    await shraniLastniStreznik({ naslov: `http://127.0.0.1:${vrata}/v1`, model: "qwen" }, token, dir);
    const b = await lastniStreznik(dir);
    assert.deepEqual(b, { provider: "custom", model: "qwen", key: "", naslov: `http://127.0.0.1:${vrata}/v1` });
    // nepotrjen streznik ni »lokalni model«; sele po lastnikovi potrditvi naprave
    assert.equal((await vprasajLokalniModel("Si Lina.", "zdravo", { root: dir })).ok, false);
    assert.equal(zahtevki.length, 0);
    const { potrdiMojoNapravo } = await import("./moje-naprave.server.ts");
    await potrdiMojoNapravo(b!.naslov, token, dir);
    const r = await vprasajLokalniModel("Si Lina.", "zdravo", { root: dir });
    assert.equal(r.ok, true);
    assert.equal(r.ok && r.text.includes("Hello."), true);
    assert.equal(zahtevki.length, 1);
    assert.equal(zahtevki[0]!.telo.model, "qwen");
    assert.match(JSON.stringify(zahtevki[0]!.telo.messages), /Si Lina\./);
    assert.match(JSON.stringify(zahtevki[0]!.telo.messages), /zdravo/);
    status = 500;
    const n = await vprasajLokalniModel("", "zdravo", { root: dir });
    assert.equal(n.ok, false);
    assert.match(n.ok ? "" : n.sporocilo, /500/);
    assert.equal(zahtevki.length, 2, "ob napaki natanko en zahtevek, brez ponovitve in brez drugega ponudnika");
  } finally {
    await new Promise((r) => http.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});

test("lokalni model: »Ustavi vse« velja tudi za vprasanja, ki ze cakajo v vrsti; novo vprasanje dobi 423", async () => {
  const { setupOwner } = await import("./auth.server.ts");
  const { ukazAvtonomije } = await import("./avtonomija.server.ts");
  const spusti: Array<() => void> = [];
  let klicev = 0;
  const s = await streznik({ razpolozljiv: async () => true, vprasaj: () => new Promise((ok) => { klicev++; spusti.push(() => ok({ ok: true, text: "prvi" })); }) });
  try {
    const token = await setupOwner("geslo-test-1234", s.dir);
    const a = idNaloge();
    const b = idNaloge();
    await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, a, "", "prvo"));
    await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, b, "", "drugo"));
    for (let i = 0; i < 100 && spusti.length < 1; i++) await new Promise((r) => setTimeout(r, 10));
    await ukazAvtonomije(token, { ukaz: "ustavi" }, s.dir);
    spusti[0]!();
    assert.equal((await izid(s, b)).ok, false);
    assert.equal(klicev, 1, "cakajoce vprasanje je po »Ustavi vse« doseglo model");
    assert.equal((await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, idNaloge(), "", "tretje"))).status, 423);
  } finally { await s.pospravi(); }
});

test("lokalni model: vrsta je omejena - prevec cakajocih vprasanj dobi 429, po koncu je mesto spet prosto", async () => {
  const spusti: Array<() => void> = [];
  const s = await streznik({ razpolozljiv: async () => true, vprasaj: () => new Promise((ok) => { spusti.push(() => ok({ ok: true, text: "x" })); }) });
  try {
    const prvi = idNaloge();
    assert.equal((await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, prvi, "", "v"))).status, 202);
    for (let i = 0; i < 100 && spusti.length < 1; i++) await new Promise((r) => setTimeout(r, 10));
    // prvo tece (ne caka vec), nato NAJVEC_CAKA_LOKALNI_MODEL cakajocih
    for (let i = 0; i < NAJVEC_CAKA_LOKALNI_MODEL; i++) assert.equal((await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, idNaloge(), "", "v"))).status, 202);
    assert.equal((await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, idNaloge(), "", "v"))).status, 429);
    spusti[0]!();
    await izid(s, prvi);
    for (let i = 0; i < 100 && spusti.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await s.z("POST", `${POT}/lokalni-model`, vprasanje(ANA, idNaloge(), "", "v"))).status, 202);
    for (const f of spusti) f();
  } finally { await s.pospravi(); }
});

// Posneti odgovori izvirnika (TS) za stran telefona (Kotlin): telefon mora za iste vhode sestaviti bajt za bajtom isti niz za podpis.
// Zamisel: posnemi izvirnik, prepis preverjaj na posnetkih (boracomet/go-anything, MIT, prebrano 7. 12. 2026; koda ni prevzeta).
test("lokalni model: skupni vektor niza za podpis (telefon ga mora sestaviti enako) je pripet in se ujema s TS", async () => {
  const { createHash } = await import("node:crypto");
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const pot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "openline", "android", "skupni-vektorji", "lokalni-model-v1.json");
  const surovo = readFileSync(pot);
  assert.equal(createHash("sha256").update(surovo).digest("hex"), "fd9e08622af3f5a54aedce893073b6b65930133a8b3f09cbc2d7e1db0bd1500f", "vektor se je spremenil: posodobi vsoto tukaj in v preizkusu telefona");
  const v = JSON.parse(surovo.toString("utf8")) as { primeri: Array<{ ime: string; id: string; posiljatelj: string; sistem: string; besedilo: string; cas: number; enkratni: string; dolzina_sistema: number; niz: string; niz_sha256: string }> };
  assert.ok(v.primeri.length >= 7);
  for (const p of v.primeri) {
    const niz = nizLokalnegaModela(p.id, p.posiljatelj, p.sistem, p.besedilo, p.cas, p.enkratni);
    assert.equal(niz, p.niz, p.ime);
    assert.equal(p.sistem.length, p.dolzina_sistema, `${p.ime}: dolzina v enotah UTF-16`);
    assert.equal(createHash("sha256").update(niz, "utf8").digest("hex"), p.niz_sha256, p.ime);
  }
  // nobena dva primera ne smeta dati istega niza (meja navodilo/besedilo, prazno navodilo, znak zunaj BMP)
  assert.equal(new Set(v.primeri.map((p) => p.niz)).size, v.primeri.length);
});
