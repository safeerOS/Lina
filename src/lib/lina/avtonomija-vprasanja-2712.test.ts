/**
 * Avtonomija v shrambi vprasanj (27. 12. 2026): cakanje se pokaze; telefon ne dovoli; lastnik na racunalniku dovoli in SMS gre enkrat;
 * odklonitev v Avtonomiji zapre kartico; zavrnitev s telefona SMS ne poslje.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { nastaviZahtevoAvtonomije, tikAvtonomije } from "./avtonomija-izvedba.server.ts";
import { stanjeAvtonomije, ukazAvtonomije } from "./avtonomija.server.ts";
import { nastaviZahtevoNujnih, pocakajNujne, pozabiObvescene } from "./nujni.server.ts";
import { writeJson } from "./store.server.ts";
import { povezi as poveziTwilio, type ZahtevaTwilio } from "./twilio-racun.server.ts";
import { PRAVILA_VRST } from "./vprasanja-agentov.ts";
import * as S from "./vprasanja-agentov.server.ts";

process.env.LINA_LLM = "0";
process.env.LINA_AVTONOMIJA = "1";

const PREJEMNIK = "+38640000001";
const PREDLOGA = "Nujen klic, poglejte zapisnik.";
const SID_RACUNA = `AC${"a".repeat(32)}`;
const SID_KLJUCA = `SK${"b".repeat(32)}`;
const SKRIVNOST = "skrivnost-preizkusa-1234567890";
const DAN = 86_400_000;

let zahtevki: Array<{ url: string }> = [];
const lazniTwilio: ZahtevaTwilio = async (url, init) => {
  zahtevki.push({ url });
  if (url.includes("/IncomingPhoneNumbers.json")) return { status: 200, json: { incoming_phone_numbers: [{ phone_number: "+38615550123" }] } };
  if (url.endsWith("/Messages.json")) return { status: 201, json: { sid: `SM${"c".repeat(32)}` } };
  return { status: 200, json: {} };
};
const sms = () => zahtevki.filter((z) => z.url.endsWith("/Messages.json"));

beforeEach(() => {
  zahtevki = [];
  nastaviZahtevoAvtonomije(lazniTwilio);
  nastaviZahtevoNujnih(lazniTwilio);
  pozabiObvescene();
});
afterEach(async () => {
  nastaviZahtevoAvtonomije(null);
  nastaviZahtevoNujnih(null);
  await pocakajNujne();
});

function datum(dniNaprej: number): string {
  const d = new Date(Date.now() + dniNaprej * DAN);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function pripravi(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-av-"));
  const token = await setupOwner("geslo-test-1234", dir);
  await poveziTwilio(token, { sid: SID_RACUNA, kljucSid: SID_KLJUCA, skrivnost: SKRIVNOST }, dir, lazniTwilio);
  await ukazAvtonomije(token, { ukaz: "prejemnik-dodaj", ime: "Ana", stevilka: PREJEMNIK }, dir);
  await ukazAvtonomije(token, { ukaz: "predloga-dodaj", besedilo: PREDLOGA }, dir);
  const s0 = await stanjeAvtonomije(token, dir);
  await ukazAvtonomije(token, { ukaz: "povezava-dodaj", predlogaId: s0.predloge[0]!.id, prejemnikId: s0.prejemniki[0]!.id }, dir);
  await ukazAvtonomije(token, { ukaz: "pravilo", vrsta: "sms-predloga", nacin: "potrditev", veljaDo: datum(2), najvecNaDan: 5, okno: null }, dir);
  const zacetek = new Date(Date.now() + 500);
  await writeJson(dir, "calls.json", {
    "CA-1": {
      callSid: "CA-1", from: "+38640000002", startedAt: zacetek.toISOString(),
      updatedAt: new Date(Math.max(Date.now(), zacetek.getTime()) + 1000).toISOString(),
      status: "zakljucen", transcript: [],
      order: { customerName: "Ana", phone: "", productName: null, materialName: null, requestedProduct: null, requestedMaterial: null, quantity: null, notes: "", tajnica: { sporocilo: "Nujno.", razlog: "nujno", nujno: true, nujnostZnana: true }, confirmed: false, violations: [] },
    },
  });
  zahtevki = [];
  await tikAvtonomije(dir);
  return { dir, token };
}

const cakaj = async (pogoj: () => boolean) => {
  for (let i = 0; i < 250 && !pogoj(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(pogoj(), "pogoj ni izpolnjen");
};

test("avtonomija: cakanje je v shrambi; telefon ne sme dovoliti", async () => {
  const { dir, token } = await pripravi();
  try {
    assert.equal((await stanjeAvtonomije(token, dir)).cakajoca.length, 1);
    const v = S.stanjeVprasanjZaRoot(dir).vprasanja.find((x) => x.stanje === "caka");
    assert.ok(v, "vprasanje ni nastalo");
    assert.equal(v!.vrsta, "avtonomija");
    assert.match(v!.predogled, /Ana|zapisnik/);
    await assert.rejects(S.odgovoriNaVprasanje(dir, v!.id, "dovoli", v!.zgostitev, "naprava:tel-1"), { razlog: "telefon-ne-dovoli" });
    assert.equal(sms().length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("avtonomija: lastnik na racunalniku dovoli; SMS gre enkrat", async () => {
  const { dir, token } = await pripravi();
  try {
    const v = S.stanjeVprasanjZaRoot(dir).vprasanja.find((x) => x.stanje === "caka")!;
    await S.odgovoriNaVprasanje(dir, v.id, "dovoli", v.zgostitev, "lastnik");
    await cakaj(() => sms().length === 1);
    assert.equal((await stanjeAvtonomije(token, dir)).cakajoca.length, 0);
    assert.equal(S.stanjeVprasanjZaRoot(dir).vprasanja.find((x) => x.id === v.id)?.stanje, "dovoljeno");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("avtonomija: odklonitev v Avtonomiji zapre kartico in SMS ne gre", async () => {
  const { dir, token } = await pripravi();
  try {
    const id = (await stanjeAvtonomije(token, dir)).cakajoca[0]!.id;
    await ukazAvtonomije(token, { ukaz: "odkloni", id }, dir);
    await cakaj(() => S.stanjeVprasanjZaRoot(dir).vprasanja.find((x) => x.vrsta === "avtonomija")?.stanje === "zavrnjeno");
    assert.equal(sms().length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("avtonomija: dovoljenje s telefona most ne izvede, tudi ce bi ga shramba sprejela", async () => {
  const pravilo = PRAVILA_VRST.avtonomija as { telefonDovoli: boolean };
  const prej = pravilo.telefonDovoli;
  pravilo.telefonDovoli = true;
  try {
    const { dir, token } = await pripravi();
    try {
      const v = S.stanjeVprasanjZaRoot(dir).vprasanja.find((x) => x.stanje === "caka")!;
      await S.odgovoriNaVprasanje(dir, v.id, "dovoli", v.zgostitev, "naprava:tel-1");
      // cakanje na NEzeleni ucinek traja toliko kot pri pozitivni poti (2,5 s), da pozna izvedba ne uide
      for (let i = 0; i < 250 && !sms().length; i++) await new Promise((r) => setTimeout(r, 10));
      assert.equal((await stanjeAvtonomije(token, dir)).cakajoca.length, 1);
      assert.equal(sms().length, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  } finally {
    pravilo.telefonDovoli = prej;
  }
});

test("avtonomija: zavrnitev s telefona SMS ne poslje", async () => {
  const { dir, token } = await pripravi();
  try {
    const v = S.telefonVprasanja(dir).vprasanja.find((x) => x.stanje === "caka")!;
    await S.odgovoriNaVprasanje(dir, v.id, "zavrni", v.zgostitev, "naprava:tel-1");
    await cakaj(() => S.stanjeVprasanjZaRoot(dir).vprasanja.find((x) => x.id === v.id)?.stanje === "zavrnjeno");
    for (let i = 0; i < 50 && (await stanjeAvtonomije(token, dir)).cakajoca.length; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await stanjeAvtonomije(token, dir)).cakajoca.length, 0);
    assert.equal(sms().length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
