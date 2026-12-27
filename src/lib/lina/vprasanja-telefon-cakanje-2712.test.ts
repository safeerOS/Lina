/**
 * Lastnik 27. 12. 2026, tocka E: takojsnja dostava na telefon - dolgo poizvedovanje na obstojeci podpisani poti /agent-vprasanja (parameter
 * »odkar«), vezano na dogodek shrambe. Stari odjemalec brez parametra dobi dosedanji odgovor; podpis se preveri PRED cakanjem; meje cakajocih;
 * cakanje se konca ob odklopu, izklopu streznika in »Ustavi vse«; velja samo, dokler na racunalniku kaj tece ali caka.
 */
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request, type RequestOptions } from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Izvajalec } from "./asistent.server.ts";
import { AsistentStreznik, POT, POTI_ODDALJENO, potrdiloAsistenta } from "./asistent-streznik.server.ts";
import { idIzKljuca, nizStanjaVprasanj } from "./kanal-claude.ts";
import { pripraviKanal } from "./kanal-claude.server.ts";
import * as S from "./vprasanja-agentov.server.ts";

type Naprava = { id: string; kljuc: string; zasebni: KeyObject };
function naprava(): Naprava {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const kljuc = publicKey.export({ format: "der", type: "spki" }).toString("base64");
  return { id: idIzKljuca(kljuc), kljuc, zasebni: privateKey };
}
const neIzvajalec: Izvajalec = { ime: "lazni", razpolozljiv: async () => true, zacni: async () => {}, odobri: async () => {}, ustavi: async () => {} };
type Odgovor = { status: number; telo: Record<string, unknown>; ms: number };

async function sStreznikom(delo: (o: { root: string; ANA: Naprava; TUJA: Naprava; beri: (d: Naprava, odkar?: number | string, podpis?: string) => Promise<Odgovor> & { prekini: () => void }; s: AsistentStreznik }) => Promise<void>, brezCakanja = false): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), "lina-vtc-"));
  const ANA = naprava(), TUJA = naprava();
  await pripraviKanal([{ id: ANA.id, kljuc: ANA.kljuc }], root);
  const s = new AsistentStreznik({
    root, izvajalec: neIzvajalec, dnevnik: () => {},
    vprasanjaAgentov: {
      stanje: async () => S.telefonVprasanja(root),
      odgovori: (id, odl, zg, nap) => S.telefonOdgovor(root, id, odl, zg, nap),
      ...(brezCakanja ? {} : { cakaj: (odkar: number, nap: string, signal: AbortSignal) => S.cakajZaTelefon(root, odkar, nap, signal) }),
    },
  });
  const { vrata, odtis } = await s.zazeni();
  const { cert } = await potrdiloAsistenta(root);
  const beri = (d: Naprava, odkar?: number | string, podpis?: string) => {
    const cas = Date.now(), e = randomBytes(16).toString("base64url");
    const p = podpis ?? sign("sha256", Buffer.from(nizStanjaVprasanj(d.id, cas, e)), d.zasebni).toString("base64");
    const t0 = Date.now();
    let prekini = () => undefined as void;
    const o = new Promise<Odgovor>((ok, ne) => {
      const m: RequestOptions = {
        host: "127.0.0.1", port: vrata, method: "GET", ca: cert, rejectUnauthorized: true, agent: false,
        path: `${POT}/agent-vprasanja?posiljatelj=${d.id}&cas=${cas}&enkratni=${e}&podpis=${encodeURIComponent(p)}${odkar === undefined ? "" : `&odkar=${odkar}`}`,
        checkServerIdentity: (_h, c) => (c.fingerprint256.replace(/:/g, "").toLowerCase() === odtis ? undefined : new Error("odtis")),
      };
      const r = request(m, (res) => {
        let b = "";
        res.setEncoding("utf8");
        res.on("data", (x) => (b += x));
        res.on("end", () => ok({ status: res.statusCode ?? 0, telo: JSON.parse(b || "{}") as Record<string, unknown>, ms: Date.now() - t0 }));
      });
      prekini = () => void r.destroy();
      r.on("error", ne);
      r.end();
    }) as Promise<Odgovor> & { prekini: () => void };
    o.prekini = () => prekini();
    return o;
  };
  try {
    await delo({ root, ANA, TUJA, beri, s });
  } finally {
    S.koncajTekVLini(root, "o-1", true);
    await s.ustavi();
    S.prekiniCakanja(root);
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}
const pocakaj = async (pogoj: () => boolean, kaj: string) => {
  for (let i = 0; i < 400; i++) {
    if (pogoj()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail(kaj);
};

test("E: stari odjemalec brez »odkar« dobi natanko dosedanji odgovor (tudi ko streznik cakanje pozna), takoj", async () => {
  await sStreznikom(async ({ root, ANA, beri }) => {
    S.odpriTekVLini(root, "o-1", "", true);
    S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "a" });
    const r = await beri(ANA);
    assert.equal(r.status, 200);
    assert.deepEqual(r.telo, JSON.parse(JSON.stringify(S.telefonVprasanja(root))));
    assert.deepEqual(Object.keys(r.telo).sort(), ["teki", "vprasanja"]);
    // dobesedni kljuci vprasanja iz 241167dd; novi polji sta samo dodani (telefon: Json { ignoreUnknownKeys = true }, VprasanjaLine.kt)
    const kljuci = Object.keys((r.telo.vprasanja as object[])[0]!);
    for (const k of ["id", "naloga", "orodje", "predogled", "odrezano", "razlogi", "nevarno", "cas", "rok", "zgostitev", "stanje", "kdo"]) assert.ok(kljuci.includes(k), k);
    assert.deepEqual(kljuci.filter((k) => !["id", "naloga", "orodje", "predogled", "odrezano", "razlogi", "nevarno", "cas", "rok", "zgostitev", "stanje", "kdo"].includes(k)).sort(), ["telefonDovoli", "vrsta"]);
    assert.ok(r.ms < 1500);
    assert.equal(S.steviloCakalcev(root), 0);
  });
});

test("E: z »odkar« streznik odgovori takoj ob novem vprasanju in ob zaprtju; odgovor nosi stanje, zap in sprememba", async () => {
  await sStreznikom(async ({ root, ANA, beri }) => {
    S.odpriTekVLini(root, "o-1", "", true);
    const prvi = await beri(ANA, -1);
    assert.deepEqual([prvi.status, prvi.telo.sprememba, prvi.telo.zap, prvi.telo.cakal], [200, true, S.zapVprasanj(root), false]);
    const caka = beri(ANA, prvi.telo.zap as number);
    await pocakaj(() => S.steviloCakalcev(root) === 1, "zahteva caka");
    const a = S.zastaviVprasanjeVLini(root, "o-1", "isci_splet", { poizvedba: "a" });
    const r = await caka;
    assert.ok(r.ms < 2000, `takoj ob nastanku (${r.ms} ms)`);
    assert.equal(r.telo.sprememba, true);
    assert.deepEqual((r.telo.vprasanja as Array<{ id: string; stanje: string }>).map((v) => [v.id, v.stanje]), [[a.id, "caka"]]);
    const caka2 = beri(ANA, r.telo.zap as number);
    await pocakaj(() => S.steviloCakalcev(root) === 1, "druga zahteva caka");
    await S.odgovoriNaVprasanje(root, a.id, "zavrni", S.stanjeVprasanjZaRoot(root).vprasanja[0]!.zgostitev, "lastnik");
    const r2 = await caka2;
    assert.ok(r2.ms < 2000);
    assert.deepEqual((r2.telo.vprasanja as Array<{ id: string; stanje: string; kdo: string }>).map((v) => [v.stanje, v.kdo]), [["zavrnjeno", "lastnik"]], "telefon izve, da je racunalnik odlocil");
    assert.equal(S.steviloCakalcev(root), 0);
  });
});

test("E: podpis in ozji krog se preverita PRED cakanjem - tuja naprava in napacen podpis ne cakata", async () => {
  await sStreznikom(async ({ root, ANA, TUJA, beri }) => {
    S.odpriTekVLini(root, "o-1", "", true);
    const zap = S.zapVprasanj(root);
    const tuja = await beri(TUJA, zap);
    assert.deepEqual([tuja.status, tuja.ms < 1500], [403, true]);
    const napacen = await beri(ANA, zap, Buffer.from("x".repeat(70)).toString("base64"));
    assert.deepEqual([napacen.status, napacen.ms < 1500], [403, true]);
    assert.equal(S.steviloCakalcev(root), 0);
    assert.equal((await beri(ANA, "abc")).status, 400, "neveljaven odkar je napaka oblike, ne cakanje");
  });
});

test("E: velja samo, dokler na racunalniku kaj tece ali caka; ob »Ustavi vse« nic ne caka", async () => {
  await sStreznikom(async ({ root, ANA, beri }) => {
    const mirno = await beri(ANA, S.zapVprasanj(root));
    assert.deepEqual([mirno.status, mirno.telo.sprememba, mirno.telo.cakal, mirno.ms < 1500], [200, false, false, true]);
    S.odpriTekVLini(root, "o-1", "", true);
    // ze cakajoca zahteva: »Ustavi vse« jo konca takoj (ne sele po 25 s)
    const zap = S.zapVprasanj(root);
    const caka = beri(ANA, zap);
    await pocakaj(() => S.steviloCakalcev(root) === 1, "zahteva caka");
    S.ustaviVseVLini();
    const prekinjena = await caka;
    assert.deepEqual([prekinjena.status, prekinjena.telo.sprememba, prekinjena.telo.cakal, prekinjena.ms < 2000], [200, false, true, true]);
    const { ustaviVseZNaprave } = await import("./ustavi-vse.server.ts");
    await ustaviVseZNaprave(root, ANA.id);
    S.odpriTekVLini(root, "o-1", "", true);
    const ustavljeno = await beri(ANA, S.zapVprasanj(root));
    assert.deepEqual([ustavljeno.status, ustavljeno.telo.sprememba, ustavljeno.ms < 1500], [200, false, true]);
    assert.equal(S.steviloCakalcev(root), 0);
  });
});

test("E: meja cakajocih na napravo (odvecna dobi takojsen odgovor); odklop in izklop streznika koncata cakanje brez casovnikov", async () => {
  await sStreznikom(async ({ root, ANA, beri, s }) => {
    S.odpriTekVLini(root, "o-1", "", true);
    const zap = S.zapVprasanj(root);
    const cakajo = Array.from({ length: S.NAJVEC_CAKALCEV_NA_KLJUC }, () => beri(ANA, zap));
    for (const c of cakajo) c.catch(() => undefined);
    await pocakaj(() => S.steviloCakalcev(root) === S.NAJVEC_CAKALCEV_NA_KLJUC, "cakata dve");
    const odvec = await beri(ANA, zap);
    assert.deepEqual([odvec.status, odvec.telo.sprememba, odvec.ms < 1500], [200, false, true]);
    cakajo[0]!.prekini();
    await pocakaj(() => S.steviloCakalcev(root) === S.NAJVEC_CAKALCEV_NA_KLJUC - 1, "odklop odjemalca sprosti mesto");
    await s.ustavi();
    await pocakaj(() => S.steviloCakalcev(root) === 0, "izklop streznika konca cakanje");
  });
});

test("E: streznik brez cakanja (starejsa vezava) »odkar« prezre; pot ostane na seznamu Global Linka in gre skozi isto funkcijo", async () => {
  await sStreznikom(async ({ root, ANA, beri }) => {
    S.odpriTekVLini(root, "o-1", "", true);
    const r = await beri(ANA, S.zapVprasanj(root));
    assert.deepEqual([r.status, Object.keys(r.telo).sort(), r.ms < 1500], [200, ["teki", "vprasanja"], true]);
  }, true);
  assert.equal(POTI_ODDALJENO.get(`${POT}/agent-vprasanja`), "GET");
  const vir = await readFile(new URL("./asistent-streznik.server.ts", import.meta.url), "utf8");
  assert.equal(vir.match(/this\.stanjeVprasanjAgentov\(/g)?.length, 1, "ena sama pot do stanja vprasanj (doma in prek Global Linka)");
  const tel = await readFile(new URL("./asistent-telefon.server.ts", import.meta.url), "utf8");
  assert.match(tel, /cakaj: \(odkar: number, naprava: string, signal: AbortSignal\) => cakajZaTelefon\(root, odkar, naprava, signal\)/);
});
