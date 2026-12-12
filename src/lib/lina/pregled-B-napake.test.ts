/**
 * Pregled 11. 12. 2026, razdelek B (napake): K-3, K-4, K-8, A-6, G-1, G-6, G-15, G-16, V-19, V-20, U-4, U-8, U-9, U-10.
 * Vsak preizkus brez ustreznega popravka pade. Brez omrezja; izmisljeni podatki, vse v mapi mktemp.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { EventEmitter } from "node:events";
import type { TLSSocket } from "node:tls";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { obdelajUrnik } from "./avtonomija-izvedba.server.ts";
import { dnevnikAvtonomije, ukazAvtonomije } from "./avtonomija.server.ts";
import { prepisiNapakoPrehoda } from "./asistent-pogovor.server.ts";
import { povabiloOpenLine, zapisiOpenLineNotranje } from "./openline-povabilo.server.ts";
import { prevzemSip } from "./sip/sluzba-sip.server.ts";
import { RtpSeja } from "./sip/rtp-seja.server.ts";
import { sestaviRtp } from "./sip/rtp.ts";
import { linija } from "./preverba-skupno.ts";
import { privzetoZazeni, seznamKopij, zabeleziKopijo } from "./razvojni-tok.server.ts";
import { znotrajDelovnika } from "./ure.ts";

process.env.LINA_AVTONOMIJA = "1";
const KOREN = mkdtempSync(path.join(tmpdir(), "lina-pregled-b-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const SRC = path.resolve(import.meta.dirname, "../..");
const vir = (p: string) => readFileSync(path.join(SRC, p), "utf8");

describe("K-3 delovni cas je v Europe/Ljubljana, ne v pasu procesa", () => {
  it("pas procesa New York: 08:30 v Ljubljani je znotraj, 17:30 zunaj, nedelja zunaj", () => {
    const prej = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const h = "pon-pet 8.00-16.00";
      assert.equal(znotrajDelovnika(new Date("2026-01-05T07:30:00Z"), h), true); // pon 08:30 CET
      assert.equal(znotrajDelovnika(new Date("2026-01-05T16:30:00Z"), h), false); // pon 17:30 CET
      assert.equal(znotrajDelovnika(new Date("2026-01-04T10:00:00Z"), h), false); // ned 11:00 CET
      assert.equal(znotrajDelovnika(new Date("2026-07-06T06:30:00Z"), h), true); // pon 08:30 CEST
    } finally {
      if (prej === undefined) delete process.env.TZ; else process.env.TZ = prej;
    }
  });
});

describe("K-4 SIP uposteva nacin prevzema", () => {
  const pon = () => new Date("2026-01-05T10:00:00Z"); // pon 11:00 Ljubljana: delovni cas
  const ned = () => new Date("2026-01-04T10:00:00Z");
  it("izven: v delovnem casu ne sprejme, izven njega sprejme; vsi in neodgovorjeni (privzeto) sprejmejo vedno", async () => {
    const izven = await linija({ prevzem: "izven" });
    assert.equal(await prevzemSip(izven.dir, pon), false);
    assert.equal(await prevzemSip(izven.dir, ned), true);
    const vsi = await linija({ prevzem: "vsi" });
    assert.equal(await prevzemSip(vsi.dir, pon), true);
    const neodg = await linija({ prevzem: "neodgovorjeni" });
    assert.equal(await prevzemSip(neodg.dir, pon), true);
  });
});

describe("K-8 RTP seja prevzame nov SSRC po zaporedju paketov z istega vira", () => {
  const paket = (ssrc: number, zap: number) => sestaviRtp({ oznaka: false, tip: 0, zaporedna: zap, casovniZig: zap * 160, ssrc, koristno: new Uint8Array(160).fill(0xff) });
  it("posamezen tuj SSRC se zavrne, 25 zaporednih novega SSRC ga prevzame", async () => {
    const s = await RtpSeja.odpri({ lokalniNaslov: "127.0.0.1", oddaljeno: { naslov: "127.0.0.1", vrata: 40000 }, kodek: "PCMU", tipKodeka: 0, tipDtmf: null });
    try {
      for (let i = 0; i < 3; i++) s.sprejmi(paket(111, 10 + i), "127.0.0.1", 40000);
      assert.equal(s.dogovorjeniSsrc, 111);
      s.sprejmi(paket(999, 500), "127.0.0.1", 40000);
      assert.equal(s.dogovorjeniSsrc, 111, "en tuj paket ne zamenja SSRC");
      for (let i = 0; i < 30; i++) s.sprejmi(paket(222, 7000 + i), "127.0.0.1", 40000);
      assert.equal(s.dogovorjeniSsrc, 222);
      assert.equal(s.statistika.zamenjanSsrc, 1);
      const prejeto = s.statistika.prejeto;
      s.sprejmi(paket(222, 7030), "127.0.0.1", 40000);
      assert.equal(s.statistika.prejeto, prejeto + 1, "po zamenjavi paketi spet tecejo");
    } finally {
      s.zapri();
    }
  });
});

describe("A-6 napaka prehoda se prepozna samo kot samostojna koda", () => {
  it("5023, 4025 in (503) pri napaki kljuca niso napaka prehoda; HTTP 502 je", () => {
    assert.equal(prepisiNapakoPrehoda("Vrata 5023 so zasedena"), null);
    assert.equal(prepisiNapakoPrehoda("Zahteva 4025 zetonov je prevelika"), null);
    assert.equal(prepisiNapakoPrehoda("Kljuc ni veljaven (503)", "kljuc"), null);
    assert.match(prepisiNapakoPrehoda("HTTP 502 Bad Gateway") ?? "", /502/);
    assert.match(prepisiNapakoPrehoda("status 503") ?? "", /503/);
    assert.match(prepisiNapakoPrehoda("upstream 504") ?? "", /504/);
  });
});

describe("G-1 napaka toka otroka ne podre procesa", () => {
  it("neveljavna izhodna datoteka: koda ni 0, brez neulovljene izjeme", async () => {
    const r = await privzetoZazeni(process.execPath, ["-e", "console.log('pozdrav')"], { cwd: KOREN, rokMs: 10_000, izhodDatoteka: path.join(KOREN, "ni-te-mape", "izhod.txt") });
    assert.notEqual(r.koda, 0);
    assert.match(r.napaka, /izhod/);
  });
});

describe("G-6 pokvarjeno stanje se ne prepise tiho", () => {
  it("pokvarjen stanje.json se premakne v .pokvarjen, nato se zacne z novim", async () => {
    const dir = await mkdtemp(path.join(KOREN, "g6-"));
    const k = { pot: "/izmisljeno/kopija", izvor: "/izmisljeno", veja: "v", osnova: "o", naloga: null };
    await zabeleziKopijo(dir, k);
    const dat = path.join(dir, "razvoj", "stanje.json");
    const dobra = readFileSync(dat, "utf8");
    writeFileSync(dat, dobra.slice(0, dobra.length - 7)); // odrezan zapis
    await zabeleziKopijo(dir, { ...k, pot: "/izmisljeno/druga" });
    const sled = readdirSync(path.join(dir, "razvoj")).filter((i) => i.startsWith("stanje.json.pokvarjen"));
    assert.equal(sled.length, 1, "pokvarjena datoteka ostane kot dokaz");
    assert.equal(readFileSync(path.join(dir, "razvoj", sled[0]), "utf8"), dobra.slice(0, dobra.length - 7));
    assert.deepEqual((await seznamKopij(dir)).map((x) => x.pot), ["/izmisljeno/druga"]);
  });
  it("gradnje: pokvarjena datoteka stanja se premakne", () => {
    assert.match(vir("lib/lina/gradnje-github.server.ts"), /e instanceof SyntaxError\) await zamenjajDatoteko\(dat, `\$\{dat\}\.pokvarjen\./);
  });
});

describe("G-16 odgovor OpenLine brez veljavnih kosov je napaka", () => {
  const ODTIS = "ab".repeat(32);
  const lazna = (telo: string) => () => {
    const so = new EventEmitter() as EventEmitter & { getPeerCertificate: () => unknown; write: () => void; destroy: () => void };
    so.getPeerCertificate = () => ({ fingerprint256: ODTIS });
    so.destroy = () => undefined;
    so.write = () => {
      queueMicrotask(() => {
        so.emit("data", Buffer.from(`HTTP/1.1 201 Created\r\ntransfer-encoding: chunked\r\n\r\n${telo}`));
        so.emit("end");
      });
    };
    queueMicrotask(() => so.emit("secureConnect"));
    return so as unknown as TLSSocket;
  };
  const priprava = async () => {
    const dir = await mkdtemp(path.join(KOREN, "g16-"));
    await zapisiOpenLineNotranje(dir, { vrata: 4444, odtis: ODTIS, kljuc: "k".repeat(24) });
    return dir;
  };
  const javni = "https://192.168.0.5:4444";
  it("telo brez CRLF za dolzino kosa: napaka o razrezu, ne »ni JSON«", async () => {
    await assert.rejects(povabiloOpenLine(await priprava(), javni, lazna(`{"code":"ABCDEFGH"}`)), /razrezan/);
  });
  it("kos, daljsi od ostanka: napaka; veljaven kos: uspe", async () => {
    await assert.rejects(povabiloOpenLine(await priprava(), javni, lazna(`ff\r\n{"code":"ABCDEFGH"}\r\n0\r\n\r\n`)), /razrezan/);
    const json = JSON.stringify({ code: "ABCDEFGH", publicUrl: javni, certSha256: ODTIS });
    const r = await povabiloOpenLine(await priprava(), javni, lazna(`${json.length.toString(16)}\r\n${json}\r\n0\r\n\r\n`));
    assert.equal(r.koda, "ABCDEFGH");
  });
});

describe("V-19 dnevni povzetek se ne sprozi dvakrat", () => {
  const T = new Date(2026, 10, 16, 8, 5, 0);
  const zapisi = async (sociasno: number) => {
    const dir = await mkdtemp(path.join(KOREN, "v19-"));
    const token = await setupOwner("geslo-test-1234", dir);
    await ukazAvtonomije(token, { ukaz: "pravilo", vrsta: "povzetek-dneva", nacin: "samodejno", veljaDo: "2026-12-01", najvecNaDan: 5, okno: null }, dir, new Date(2026, 10, 16, 7, 0, 0));
    await Promise.all(Array.from({ length: sociasno }, () => obdelajUrnik(dir, T)));
    return (await dnevnikAvtonomije(token, dir)).dnevnik.filter((z) => z.opravilo === "povzetek-dneva").length;
  };
  it("dva sociasna obhoda pustita enako sled kot en sam obhod (in ta ni prazna)", async () => {
    const eden = await zapisi(1);
    assert.ok(eden > 0);
    assert.equal(await zapisi(2), eden);
  });
});

describe("V-20 sled urejanja po opravljenem zapisu", () => {
  it("zabeleziUrejanje je v povratnem klicu (za vrati klic()), ne pred klic()", () => {
    const s = vir("lib/lina/lina-kernel.server.ts");
    const blok = s.slice(s.indexOf('ime: "kernel_zapisi"'), s.indexOf('ime: "kernel_zapisi"') + 3500);
    assert.ok(blok.indexOf("return klic(k") < blok.indexOf("zabeleziUrejanje(resolveDataDir"), "sled ne sme pred vrata");
    assert.ok(blok.indexOf("zabeleziUrejanje(resolveDataDir") < blok.indexOf("kernelZapisiDatoteko("), "sled pred zapisom, da ob neuspehu zapisa ne izgine");
  });
});

describe("vmesnik: napake se pokazejo, vnos se ne izgubi", () => {
  it("G-15 izbira mozganov ob napaki vrne prejsnjo vrednost", () => {
    assert.match(vir("components/nacrt-stikalo.tsx"), /const prej = mozgani;[\s\S]{0,200}\.catch\(\(\) => setMozgani\(prej\)\)/);
  });
  it("U-4 ob napaki povezave se besedilo in priponke vrnejo, neposlano sporocilo odstrani", () => {
    const s = vir("components/lina2/pogovor.tsx");
    const catchBlok = s.slice(s.indexOf("// omrezna ali bralna napaka"), s.indexOf("// omrezna ali bralna napaka") + 500);
    assert.match(catchBlok, /x\.cas !== casPoslano/);
    assert.match(catchBlok, /setBesedilo/);
    assert.match(catchBlok, /setPriponke/);
  });
  it("U-8 koledar in opomniki: klici spremeni/izbrisi/opravljeno so v try/catch", () => {
    const k = vir("components/lina2/koledar.tsx");
    assert.match(k, /async function spremeni[\s\S]{0,400}catch \(e\)[\s\S]{0,80}setNapaka/);
    assert.match(k, /spremeni\(\(\) => koledarSpremeniFn/);
    assert.match(k, /spremeni\(\(\) => koledarIzbrisiFn/);
    const p = vir("components/lina2/pogovor.tsx");
    assert.match(p, /async function opravljeno[\s\S]{0,300}catch \(e\)[\s\S]{0,60}setNapaka/);
    assert.match(p, /try \{\s*await koledarSpremeniFn[\s\S]{0,400}catch \(e\)[\s\S]{0,60}setNapakaOpozorila/);
  });
  it("U-9 kontrola tiska: namestitev in prejeta slika imata catch", () => {
    const s = vir("components/lina2/kontrola-tiska.tsx");
    assert.match(s, /catch \{\s*setNapaka\(t\("ktNamestitevNapaka"\)\);/);
    assert.match(s, /prejetaSlikaKontroleFn\(\{ data: \{ id \} \}\)\.then\([^\n]*\.catch\(/);
  });
  it("U-10 zapiski: stevec zahtevkov in seznam ob napaki ni vec null", () => {
    const s = vir("components/lina-zapiski.tsx");
    assert.match(s, /const moja = \+\+zahtevaRef\.current/);
    assert.equal((s.match(/moja !== zahtevaRef\.current\) return/g) ?? []).length, 2);
    assert.match(s, /setSeznam\(\(prej\) => prej \?\? \[\]\)/);
    assert.match(s, /e\.key === "Escape"\) zapriZapisek\(\)/);
    assert.match(s, /sprozevalecRef\.current\?\.focus\(\)/);
  });
});
