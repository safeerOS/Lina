/**
 * Goli »da« s telefona in cevovod izdaje: potrditev velja samo, ce je bilo vprasanje izdaje ZADNJI izid, ki ga je streznik poslal
 * prav temu posiljatelju. Brez tega »da« (namenjen cemu drugemu) ne sme zagnati CodeRabbit -> git push -> CI -> paket.
 * Brez zagona programov: predlog kaze na mapo, ki je ni, zato se potrjeni cevovod konca pri »Mapa ... ne obstaja« (predlog je porabljen).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { mkdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { request } from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Dogodek, Izvajalec, Naloga } from "./asistent.server.ts";
import { AsistentStreznik, POT, potrdiloAsistenta } from "./asistent-streznik.server.ts";
import { CEVOVOD_DATOTEKA, cakajociPredlogIzdaje, pripraviPredlogIzdaje } from "./cevovod-izdaje.server.ts";
import { vprasanjeZaPotrditevIzdaje, type PredlogIzdaje } from "./cevovod-izdaje.ts";
import { pripraviKanal } from "./kanal-claude.server.ts";
import { idIzKljuca, nizDogodkov, nizNaloge } from "./kanal-claude.ts";
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import { writeJson } from "./store.server.ts";

type Naprava = { id: string; kljuc: string; zasebni: KeyObject };
function naprava(): Naprava {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const kljuc = publicKey.export({ format: "der", type: "spki" }).toString("base64");
  return { id: idIzKljuca(kljuc), kljuc, zasebni: privateKey };
}
const ANA = naprava();
const BOR = naprava();
const NI_MAPE = "/ni-take-mape-preizkus-izdaje/kopija";

function podpisi(d: Naprava, niz: (c: number, e: string) => string) {
  const cas = Date.now();
  const enkratni = randomBytes(16).toString("base64url");
  return { cas, enkratni, podpis: sign("sha256", Buffer.from(niz(cas, enkratni)), d.zasebni).toString("base64") };
}

async function okolje() {
  const dir = await mkdtemp(path.join(tmpdir(), "lk-izd-da-"));
  await pripraviKanal([ANA, BOR].map(({ id, kljuc }) => ({ id, kljuc })), dir);
  const zaceto: Naloga[] = []; const oddaje: Array<(d: Dogodek) => void> = [];
  const izvajalec: Izvajalec = {
    ime: "lazni",
    razpolozljiv: async () => true,
    zacni: async (n: Naloga, oddaj: (d: Dogodek) => void) => { zaceto.push(n); oddaje.push(oddaj); },
    odobri: async () => {},
    ustavi: async () => {},
  };
  const s = new AsistentStreznik({ root: dir, izvajalec, dnevnik: () => {} });
  const { vrata, odtis } = await s.zazeni();
  const { cert } = await potrdiloAsistenta(dir);
  const z = (metoda: string, pot: string, telo?: unknown) => new Promise<{ status: number; telo: any }>((ok, ne) => {
    const r = request({
      host: "127.0.0.1", port: vrata, method: metoda, path: pot, ca: cert, rejectUnauthorized: true,
      checkServerIdentity: (_h, c) => (c.fingerprint256.replace(/:/g, "").toLowerCase() === odtis ? undefined : new Error("odtis se ne ujema")),
      headers: telo === undefined ? {} : { "content-type": "application/json" },
    }, (res) => {
      const k: Buffer[] = [];
      res.on("data", (d) => k.push(d));
      res.on("end", () => { const t = Buffer.concat(k).toString("utf8"); try { ok({ status: res.statusCode ?? 0, telo: JSON.parse(t) }); } catch { ok({ status: res.statusCode ?? 0, telo: t }); } });
    });
    r.on("error", ne);
    r.end(telo === undefined ? undefined : JSON.stringify(telo));
  });
  /** Odda podpisano nalogo in pocaka na njen izid; vrne vse dogodke naloge. */
  const poslji = async (d: Naprava, besedilo: string, cakajIzid = true): Promise<Dogodek[]> => {
    const id = randomBytes(18).toString("base64url");
    const r = await z("POST", `${POT}/naloga`, { id, posiljatelj: d.id, besedilo, ...podpisi(d, (c, e) => nizNaloge(id, d.id, besedilo, c, e)) });
    assert.equal(r.status, 202, JSON.stringify(r.telo));
    const konec = Date.now() + ROK_CAKANJA_PREIZKUSA_MS;
    for (;;) {
      const p = podpisi(d, (c, e) => nizDogodkov(id, d.id, c, e));
      const g = await z("GET", `${POT}/dogodki?id=${id}&posiljatelj=${d.id}&cas=${p.cas}&enkratni=${p.enkratni}&podpis=${encodeURIComponent(p.podpis)}&od=0`);
      const dogodki = (g.telo?.dogodki ?? []) as Dogodek[];
      if (!cakajIzid || dogodki.some((x) => x.vrsta === "izid")) return dogodki;
      if (Date.now() > konec) throw new Error("rok cakanja na izid potekel");
      await new Promise((ok) => setTimeout(ok, 20));
    }
  };
  const predlog = async (): Promise<PredlogIzdaje> => {
    const { predlog: p } = await pripraviPredlogIzdaje(dir, "Cevovod izdaje za Linux", { mapa: NI_MAPE, veja: "veja-preizkusa", zazeni: async () => ({ ok: true, stdout: "", stderr: "", koda: 0 }) });
    assert.ok(p);
    return p;
  };
  return { dir, zaceto, oddaje, poslji, predlog, pospravi: async () => { await s.ustavi(); await rm(dir, { recursive: true, force: true }); } };
}

const besedila = (d: Dogodek[], vrsta: string) => d.filter((x) => x.vrsta === vrsta).map((x) => (x as { besedilo: string }).besedilo);
const zagnan = (d: Dogodek[]) => besedila(d, "stanje").some((b) => /zaganjam cevovod izdaje/.test(b));
/** Vprasanje, ne cevovod: izid je vprasanje izdaje, cevovod se ni zagnal, predlog se caka. */
async function jeVprasanje(o: { dir: string }, d: Dogodek[], p: PredlogIzdaje, kaj: string) {
  assert.equal(zagnan(d), false, `${kaj}: cevovod se ne sme zagnati`);
  assert.deepEqual(besedila(d, "izid"), [vprasanjeZaPotrditevIzdaje(p)], `${kaj}: izid je vprasanje izdaje`);
  assert.equal((await cakajociPredlogIzdaje(o.dir))?.id, p.id, `${kaj}: predlog se caka`);
}
async function jeCevovod(o: { dir: string }, d: Dogodek[], kaj: string) {
  assert.equal(zagnan(d), true, `${kaj}: cevovod se zazene`);
  assert.match(besedila(d, "izid").join("\n"), /ne obstaja/, `${kaj}: cevovod se konca pri mapi, ki je ni`);
  assert.equal(await cakajociPredlogIzdaje(o.dir), null, `${kaj}: predlog je porabljen`);
}

test("»da« s telefona brez prikazanega vprasanja izdaje cevovoda ne zazene (vprasanje); drugi »da« takoj za tem ga zazene", async () => {
  const o = await okolje();
  try {
    const p = await o.predlog();
    await jeVprasanje(o, await o.poslji(ANA, "da"), p, "prvi da");
    await jeCevovod(o, await o.poslji(ANA, "Da!"), "drugi da");
    assert.equal(o.zaceto.length, 0, "nobena od potrditev ni sla izvajalcu");
  } finally { await o.pospravi(); }
});

test("vprasanje prikazano, vmes druga naloga istega posiljatelja: »da« spet dobi vprasanje, ne cevovoda", async () => {
  const o = await okolje();
  try {
    const p = await o.predlog();
    await jeVprasanje(o, await o.poslji(ANA, "ok"), p, "prvi ok");
    await o.poslji(ANA, "izpisi git status v repozitoriju", false);
    assert.equal(o.zaceto.length, 1, "vmesna naloga je sla izvajalcu");
    await jeVprasanje(o, await o.poslji(ANA, "da"), p, "da po vmesni nalogi");
    await jeCevovod(o, await o.poslji(ANA, "da"), "da takoj za vprasanjem");
  } finally { await o.pospravi(); }
});

test("zahteva cevovoda s telefona pokaze vprasanje: »da« takoj za njo zazene cevovod; brez predloga (ni poti) vpisa ni", async () => {
  const o = await okolje();
  try {
    // brez poti: predloga ni, star predlog je pociscen, »da« gre kot navadna naloga izvajalcu
    await o.predlog();
    const brez = await o.poslji(ANA, "Cevovod izdaje za Linux");
    assert.match(besedila(brez, "izid")[0]!, /celotno pot delovne kopije/);
    assert.equal(await cakajociPredlogIzdaje(o.dir), null);
    // prava delovna kopija git: vprasanje je izid zahteve
    const kopija = path.join(o.dir, "kopija");
    mkdirSync(kopija);
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd: kopija, stdio: "ignore" });
    git("init", "-q", "-b", "veja-preizkusa");
    git("commit", "-q", "--allow-empty", "-m", "zacetek");
    const v = await o.poslji(ANA, `Cevovod izdaje za Linux iz ${kopija}`);
    const p = await cakajociPredlogIzdaje(o.dir);
    assert.ok(p);
    assert.deepEqual(besedila(v, "izid"), [vprasanjeZaPotrditevIzdaje(p)]);
    // isti predlog (isti id), mapa pa taka, ki je ni: potrjeni cevovod ne zazene nobenega programa
    await writeJson(o.dir, CEVOVOD_DATOTEKA, { ...p, mapa: NI_MAPE });
    await jeCevovod(o, await o.poslji(ANA, "da"), "da za zahtevo");
  } finally { await o.pospravi(); }
});

test("»ne« preklice takoj: brez prikazanega vprasanja in po njem; »da« po preklicu ni vec potrditev izdaje", async () => {
  const o = await okolje();
  try {
    await o.predlog();
    const a = await o.poslji(ANA, "ne");
    assert.deepEqual(besedila(a, "izid"), ["Cevovod izdaje je preklican."]);
    assert.equal(await cakajociPredlogIzdaje(o.dir), null);

    const p = await o.predlog();
    await jeVprasanje(o, await o.poslji(ANA, "da"), p, "da pred preklicem");
    const b = await o.poslji(ANA, "prekliči");
    assert.deepEqual(besedila(b, "izid"), ["Cevovod izdaje je preklican."]);
    assert.equal(await cakajociPredlogIzdaje(o.dir), null);
    // preklic pobrise vpis: nov predlog potrebuje novo vprasanje
    const p2 = await o.predlog();
    await jeVprasanje(o, await o.poslji(ANA, "da"), p2, "da za nov predlog po preklicu");
  } finally { await o.pospravi(); }
});

test("vprasanje, prikazano drugemu posiljatelju, tega posiljatelja ne pooblasti", async () => {
  const o = await okolje();
  try {
    const p = await o.predlog();
    await jeVprasanje(o, await o.poslji(BOR, "da"), p, "Bor: prvi da");
    await jeVprasanje(o, await o.poslji(ANA, "da"), p, "Ana: da po Borovem vprasanju");
    await jeCevovod(o, await o.poslji(BOR, "da"), "Bor: da takoj za svojim vprasanjem");
  } finally { await o.pospravi(); }
});

test("izid starejse, se tekoce naloge istega posiljatelja razveljavi prikazano vprasanje: »da« za njim dobi vprasanje, ne cevovoda", async () => {
  const o = await okolje();
  try {
    await o.poslji(ANA, "izpisi git status v repozitoriju", false); // T1 tece pri izvajalcu
    assert.equal(o.zaceto.length, 1);
    const p = await o.predlog();
    await jeVprasanje(o, await o.poslji(ANA, "da"), p, "prvi da");
    // T1 konca: zadnji izid, poslan Ani, je zdaj izid T1, ne vprasanje izdaje
    o.oddaje[0]!({ vrsta: "izid", ok: true, besedilo: "git status: cisto" });
    await jeVprasanje(o, await o.poslji(ANA, "da"), p, "da po vmesnem izidu");
    await jeCevovod(o, await o.poslji(ANA, "da"), "da takoj za ponovljenim vprasanjem");
  } finally { await o.pospravi(); }
});
