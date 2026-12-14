/**
 * S7 (lastnik 14. 12. 2026): samodejni SMS opravil gre prek Twilia, ki ga shrani; to NI prenos klica in ne spada pod izjemo
 * operaterja. Ob zasebnem pravilu se samodejni SMS ne poslje: Lina ga zadrzi med cakajoca dejanja (lastnik vidi besedilo predloge)
 * in ga poslje sele ob rocni odobritvi. Stalno »dovoljenje podobnih« pravila ne obide. Pokvarjena datoteka nastavitev = pravilo velja.
 * Brez omrezja: Twilio je nadomescen s preizkusno zahtevo; samo izmisljene stevilke.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { nastaviZahtevoAvtonomije, obsegAvtonomije, odobriCakajoce, sprozi } from "./avtonomija-izvedba.server.ts";
import { dnevnikAvtonomije, stanjeAvtonomije, ukazAvtonomije } from "./avtonomija.server.ts";
import { zapisiDovoljenje } from "./dovoljenja-podobne.server.ts";
import { povezi as poveziTwilio, type ZahtevaTwilio } from "./twilio-racun.server.ts";

process.env.LINA_LLM = "0";
process.env.LINA_AVTONOMIJA = "1";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-s7-sms-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const temps: string[] = [];
const DAN = 86_400_000;
let zahtevki: string[] = [];
const lazniTwilio: ZahtevaTwilio = async (url) => {
  zahtevki.push(url);
  if (url.includes("/IncomingPhoneNumbers.json")) return { status: 200, json: { incoming_phone_numbers: [{ phone_number: "+38615550123" }] } };
  if (url.endsWith("/Messages.json")) return { status: 201, json: { sid: `SM${"c".repeat(32)}` } };
  return { status: 200, json: {} };
};
const sms = () => zahtevki.filter((u) => u.endsWith("/Messages.json")).length;

beforeEach(() => {
  zahtevki = [];
  nastaviZahtevoAvtonomije(lazniTwilio);
});
afterEach(async () => {
  nastaviZahtevoAvtonomije(null);
  while (temps.length) await rm(temps.pop() as string, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
});

function datum(dni: number): string {
  const d = new Date(Date.now() + dni * DAN);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Lastnik, Twilio, prejemnik, predloga, povezava, pravilo sms-predloga »samodejno«; nastavitve izbire po zelji (niz = surova vsebina). */
async function pripravi(nastavitve: Record<string, unknown> | string | null): Promise<{ dir: string; token: string; povezavaId: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  temps.push(dir);
  const token = await setupOwner("geslo-test-1234", dir);
  await poveziTwilio(token, { sid: `AC${"a".repeat(32)}`, kljucSid: `SK${"b".repeat(32)}`, skrivnost: "skrivnost-preizkusa-1234567890" }, dir, lazniTwilio);
  await ukazAvtonomije(token, { ukaz: "prejemnik-dodaj", ime: "Ana", stevilka: "+38640000001" }, dir);
  await ukazAvtonomije(token, { ukaz: "predloga-dodaj", besedilo: "Nujen klic, poglejte zapisnik." }, dir);
  const s0 = await stanjeAvtonomije(token, dir);
  const s = await ukazAvtonomije(token, { ukaz: "povezava-dodaj", predlogaId: s0.predloge[0].id, prejemnikId: s0.prejemniki[0].id }, dir);
  await ukazAvtonomije(token, { ukaz: "pravilo", vrsta: "sms-predloga", nacin: "samodejno", veljaDo: datum(2), najvecNaDan: 5, okno: null }, dir);
  if (nastavitve !== null) await writeFile(path.join(dir, "izbira-mozganov.json"), typeof nastavitve === "string" ? nastavitve : JSON.stringify(nastavitve));
  zahtevki = [];
  return { dir, token, povezavaId: s.povezave[0].id };
}

describe("S7: samodejni SMS ob zasebnem pravilu", { concurrency: 1 }, () => {
  it("kontrola: brez pravila samodejni SMS gre (preizkus vidi posiljanje)", async () => {
    const { dir, povezavaId } = await pripravi(null);
    assert.deepEqual(await sprozi(dir, "sms-predloga", "dogodek", povezavaId, "CA1"), { izid: "izvedeno" });
    assert.equal(sms(), 1);
  });

  for (const [ime, nast] of [["pravilo vklopljeno", { zasebnoLokalno: true }], ["izjema klicev ne velja za SMS", { zasebnoLokalno: true, klicTajniceVOblak: true }], ["pokvarjena datoteka", "{ni json"]] as const) {
    it(`${ime}: SMS se ne poslje, caka na rocno odobritev z besedilom predloge`, async () => {
      const { dir, token, povezavaId } = await pripravi(nast);
      const izid = await sprozi(dir, "sms-predloga", "dogodek", povezavaId, "CA1");
      assert.deepEqual(izid, { izid: "caka", razlog: "zasebno" });
      assert.equal(sms(), 0, "noben zahtevek za SMS");
      assert.equal(zahtevki.length, 0, "noben zahtevek Twiliu");
      const st = await stanjeAvtonomije(token, dir);
      assert.equal(st.cakajoca.length, 1);
      assert.equal(st.cakajoca[0].predloga, "Nujen klic, poglejte zapisnik.", "lastnik vidi besedilo pred odobritvijo");
      assert.equal(st.cakajoca[0].razlog, "zasebno", "razlog zadrzanja je na samem cakajocem dejanju (ne samo v dnevniku)");
      assert.ok((await dnevnikAvtonomije(token, dir)).dnevnik.some((z) => z.izid === "caka" && z.razlog === "zasebno"));
      // rocna odobritev (lastnik je videl besedilo) poslje
      assert.deepEqual(await odobriCakajoce(dir, st.cakajoca[0].id), { izid: "izvedeno" });
      assert.equal(sms(), 1);
    });
  }

  it("stalno dovoljenje podobnih ne obide pravila (samo rocna odobritev posamezne)", async () => {
    const { dir, povezavaId } = await pripravi({ zasebnoLokalno: true });
    await zapisiDovoljenje(dir, "avtonomija", obsegAvtonomije("sms-predloga", povezavaId), { kdo: "lastnik" });
    assert.deepEqual(await sprozi(dir, "sms-predloga", "dogodek", povezavaId, "CA1"), { izid: "caka", razlog: "zasebno" });
    assert.equal(sms(), 0);
  });

  it("kontrola: cakajoce zaradi nacina potrditev nima razloga zasebno; prikaz razloga je v vmesniku", async () => {
    const { readFileSync } = await import("node:fs");
    const { dir, token, povezavaId } = await pripravi(null);
    await ukazAvtonomije(token, { ukaz: "pravilo", vrsta: "sms-predloga", nacin: "potrditev", veljaDo: datum(2), najvecNaDan: 5, okno: null }, dir);
    assert.deepEqual(await sprozi(dir, "sms-predloga", "dogodek", povezavaId, "CA1"), { izid: "caka", razlog: "nacin-potrditev" });
    assert.equal((await stanjeAvtonomije(token, dir)).cakajoca[0].razlog, undefined);
    const ui = readFileSync(new URL("../../components/avtonomija.tsx", import.meta.url), "utf8");
    assert.ok(ui.includes('c.razlog === "zasebno"') && ui.includes('tA("razlog_zasebno")'));
  });

  it("kontrola: brez pravila stalno dovoljenje podobnih odobri samo (preizkus zna videti obhod)", async () => {
    const { dir, token, povezavaId } = await pripravi(null);
    await ukazAvtonomije(token, { ukaz: "pravilo", vrsta: "sms-predloga", nacin: "potrditev", veljaDo: datum(2), najvecNaDan: 5, okno: null }, dir);
    await zapisiDovoljenje(dir, "avtonomija", obsegAvtonomije("sms-predloga", povezavaId), { kdo: "lastnik" });
    assert.deepEqual(await sprozi(dir, "sms-predloga", "dogodek", povezavaId, "CA1"), { izid: "izvedeno" });
    assert.equal(sms(), 1);
  });
});

describe("S7: samodejni SMS v nacinu »vprasaj«", { concurrency: 1 }, () => {
  it("ozadje nima koga vprasati: SMS caka na rocno odobritev", async () => {
    const { dir, povezavaId } = await pripravi({ vprasajZasebno: true });
    assert.deepEqual(await sprozi(dir, "sms-predloga", "dogodek", povezavaId, "CA1"), { izid: "caka", razlog: "zasebno" });
    assert.equal(sms(), 0);
  });
});
