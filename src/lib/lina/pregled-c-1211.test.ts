/** Pregled 11. 12. 2026 (agent C): preizkusi popravkov U-9, U-10, U-11, U-19, U-7, K-9, G-2, G-3, K-5, K-6, K-10, A-3, A-4, V-6, V-16. Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createSocket } from "node:dgram";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { najdiProgram } from "./gradnje-github.server.ts";
import { hookiLive, NAJVEC_NEPREVERJENIH_LIVE } from "./live/vstop.server.ts";
import { izdajZetonLive, pozabiZetone } from "./live/zeton.ts";
import { POT_LIVE } from "./live/twiml.ts";
import { zOsnovnimOkoljemWindows } from "./openline-zagon-cista.ts";
import { odpriProjekt } from "./projekt.server.ts";
import { najdiCodeRabbit, privzetoZazeni } from "./razvojni-tok.server.ts";
import { SipOdjemalec } from "./sip/odjemalec.server.ts";
import { razcleniSip } from "./sip/sporocilo.ts";
import { dodajDejstvo } from "./spomin.server.ts";
import { naslednjaStranTwilio, povezi, stevilkeTwilio } from "./twilio-racun.server.ts";

const KOREN = fileURLToPath(new URL("../../../", import.meta.url));
const izvor = (pot: string): string => readFileSync(path.join(KOREN, pot), "utf8");
const tmp = (p: string): string => mkdtempSync(path.join(tmpdir(), p));

describe("pregled C: vmesnik (U-9, U-10, U-11, U-19, U-7)", () => {
  it("U-9: namestitev knjiznic in prejeta slika ulovita napako", () => {
    const s = izvor("src/components/lina2/kontrola-tiska.tsx");
    assert.match(s, /namestiKnjizniceVidaFn[\s\S]{0,200}\} catch \{\s*setNapaka\(t\("ktNamestitevNapaka"\)\)/);
    assert.match(s, /prejetaSlikaKontroleFn\(\{ data: \{ id \} \}\)\.then\([^\n]*\(\) => \{ setPrejeta\(null\)/);
  });
  it("U-10: stevec zahtevkov, konec nalaganja ob napaki, Escape in vrnitev fokusa", () => {
    const s = izvor("src/components/lina-zapiski.tsx");
    assert.match(s, /zahtevaRef = useRef\(0\)/);
    assert.match(s, /moja !== zahtevaRef\.current\) return;[\s\S]{0,80}setOdprt\(z\)/);
    assert.match(s, /setSeznam\(\(prej\) => prej \?\? \[\]\)/);
    assert.match(s, /e\.key === "Escape"\) zapriZapisek\(\)/);
    assert.match(s, /sprozevalecRef\.current\?\.focus\(\)/);
  });
  it("U-11: zaklep zahtevkov in zakasnjen revokeObjectURL", () => {
    const s = izvor("src/components/spomin-lastnika.tsx");
    assert.match(s, /if \(zaposlenRef\.current\) return;/);
    assert.match(s, /finally \{\s*zaposlenRef\.current = false;/);
    assert.match(s, /setTimeout\(\(\) => URL\.revokeObjectURL\(url\), 1000\)/);
    assert.doesNotMatch(s, /a\.click\(\);\s*URL\.revokeObjectURL/);
  });
  it("U-19 (del): DodajVir ima key po zvezku in izprazni polja", () => {
    const s = izvor("src/components/lina2/zvezki.tsx");
    assert.match(s, /<DodajVir key=\{z\.id\}/);
    // polja se ne praznijo pred uspehom zahteve (neodvisni pregled 12. 12., N-16)
    assert.doesNotMatch(s, /dodajVir[^\n]*\), set(?:Naslov|Ime|Klic)\(""\)/);
  });
  it("U-7 (del): besedila SIP nastavitev gredo skozi prevode", () => {
    const s = izvor("src/components/sip-nastavitve.tsx");
    for (const n of ["Hitra izbira operaterja", "SIP geslo operaterja", "Napredne nastavitve SIP", "npr. sip.telekom.si"]) assert.ok(!s.includes(n), n);
    const b = izvor("src/components/lina2/besedila.ts");
    for (const k of ["sipHitraIzbira", "sipStreznikPrimer", "sipUporabnikPrimer", "sipGesloPrimer", "sipNapredno"]) assert.equal(b.split(`${k}:`).length, 3, k);
  });
});

describe("pregled C: K-9 nepreverjene povezave Live ne zasedejo mest", () => {
  it("tretja nepreverjena povezava izpodrine najstarejso, pravi klic ni zavrnjen", () => {
    pozabiZetone();
    izdajZetonLive("CA" + "1".repeat(32));
    const h = hookiLive(() => ({ dnevnik: () => undefined }) as never, tmp("lina-k9-"), { rokStartaMs: 60_000 });
    const zahteva = (): Request => new Request(`https://x.example${POT_LIVE}`);
    const zaprti: string[] = [];
    const peer = (id: string) => ({ id, send: () => undefined, close: () => void zaprti.push(id) });
    const peerji = ["a", "b"].map(peer);
    for (const p of peerji) {
      h.upgrade(zahteva());
      h.open(p);
    }
    assert.equal(NAJVEC_NEPREVERJENIH_LIVE, 2);
    const nov = peer("c");
    assert.doesNotThrow(() => h.upgrade(zahteva()));
    h.open(nov);
    assert.deepEqual(zaprti, ["a"]);
    for (const p of [...peerji, nov]) h.close(p);
    pozabiZetone();
  });
});

describe("pregled C: G-2 rok ubije tudi potomce, ki drzijo cevi", { skip: process.platform === "win32" }, () => {
  it("rok 300 ms: obljuba se razresi s kodo 124 v nekaj sekundah, ne ko potomec konca", async () => {
    const t0 = Date.now();
    const r = await privzetoZazeni("sh", ["-c", "sleep 30 & wait"], { cwd: tmpdir(), rokMs: 300 });
    assert.equal(r.koda, 124);
    assert.ok(Date.now() - t0 < 8000, `trajalo ${Date.now() - t0} ms`);
  });
});

describe("pregled C: G-3 koncnica izvedljive na Windows", () => {
  it("najdiProgram najde gh.exe in najdiCodeRabbit coderabbit.exe", () => {
    const mapa = tmp("lina-g3-");
    for (const ime of ["gh.exe", "coderabbit.exe"]) {
      writeFileSync(path.join(mapa, ime), "");
      chmodSync(path.join(mapa, ime), 0o755);
    }
    const okolje = { PATH: mapa };
    assert.equal(najdiProgram("gh", mapa, okolje, "win32"), path.join(mapa, "gh.exe"));
    assert.notEqual(najdiProgram("gh", mapa, okolje, "linux"), path.join(mapa, "gh.exe")); // gh je lahko v /usr/bin (strezniki CI)
    assert.equal(najdiCodeRabbit(mapa, okolje, "win32"), path.join(mapa, "coderabbit.exe"));
    assert.notEqual(najdiCodeRabbit(mapa, okolje, "linux"), path.join(mapa, "coderabbit.exe"));
  });
});

/** Strezniski konec UDP, ki na vsak REGISTER odgovori z izzivom z NOVIM nonce. */
async function lazniRegistrar(): Promise<{ vrata: number; zahtev: () => number; zapri: () => void }> {
  const s = createSocket("udp4");
  await new Promise<void>((r) => s.bind(0, "127.0.0.1", r));
  let n = 0;
  s.on("message", (b, r) => {
    const izid = razcleniSip(b);
    if (!izid.ok || izid.vrednost.vrsta !== "zahteva") return;
    n++;
    const z = izid.vrednost;
    const kopija = z.glave.filter((g) => ["via", "from", "to", "call-id", "cseq"].includes(g.ime)).map((g) => `${g.ime}: ${g.vrednost}`);
    const odg = ["SIP/2.0 401 Unauthorized", ...kopija, `WWW-Authenticate: Digest realm="example.invalid", nonce="nonce-${n}", qop="auth"`, "Content-Length: 0"].join("\r\n") + "\r\n\r\n";
    s.send(Buffer.from(odg), r.port, "127.0.0.1");
  });
  return { vrata: s.address().port, zahtev: () => n, zapri: () => s.close() };
}

describe("pregled C: SIP odjemalec (K-5, K-6)", () => {
  const konf = (vrata: number) => ({
    registrar: "127.0.0.1", vrata, domena: "example.invalid", uporabnik: "lina", geslo: "izmisljeno-geslo", lokalniNaslov: "127.0.0.1",
    expires: 2, casovniki: { t1: 20, t2: 160, zamikZacetni: 100, zamikNajvecji: 2000 },
  });
  it("K-5: napacno geslo se zazna tudi, ce streznik pri vsakem 401 izda nov nonce", async () => {
    const reg = await lazniRegistrar();
    const o = new SipOdjemalec(konf(reg.vrata));
    try {
      const razlog = new Promise<string>((resolve) => o.once("napakaRegistracije", (d) => resolve(d.razlog)));
      await o.zazeni();
      const r = await Promise.race([razlog, new Promise<string>((_, odpoved) => setTimeout(() => odpoved(new Error("rok")), 5000))]);
      assert.match(r, /prijava zavrnjena/);
      assert.ok(reg.zahtev() <= 3, `zahtev: ${reg.zahtev()}`);
    } finally {
      await o.ustavi();
      reg.zapri();
    }
  });
  it("K-6: ime registrarja z vec naslovi A dovoli INVITE z vsakega od njih, ne z drugih", async () => {
    const reg = await lazniRegistrar();
    const o = new SipOdjemalec({ ...konf(reg.vrata), registrar: "registrar.example.invalid", razresi: async () => ["127.0.0.1", "127.0.0.2"] });
    try {
      await o.zazeni();
      const dovoljen = (a: string): boolean => (o as unknown as { dovoljenVir(r: { address: string; port: number }): boolean }).dovoljenVir({ address: a, port: 5060 });
      assert.equal(dovoljen("127.0.0.1"), true);
      assert.equal(dovoljen("127.0.0.2"), true);
      assert.equal(dovoljen("127.0.0.3"), false);
    } finally {
      await o.ustavi();
      reg.zapri();
    }
  });
});

describe("pregled C: K-10 seznam stevilk Twilio sledi naslednjim stranem", () => {
  it("naslednjaStranTwilio sprejme samo relativno pot API", () => {
    assert.equal(naslednjaStranTwilio("/2010-04-01/Accounts/AC1/IncomingPhoneNumbers.json?Page=1"), "https://api.twilio.com/2010-04-01/Accounts/AC1/IncomingPhoneNumbers.json?Page=1");
    assert.equal(naslednjaStranTwilio("https://evil.example/2010-04-01/x"), null);
    assert.equal(naslednjaStranTwilio("//evil.example/2010-04-01/x"), null);
    assert.equal(naslednjaStranTwilio(null), null);
  });
  it("stevilkeTwilio prebere tudi drugo stran", async () => {
    const dir = tmp("lina-k10-");
    const token = await setupOwner("geslo-test-1234", dir);
    const sid = `AC${"a".repeat(32)}`;
    const naslovi: string[] = [];
    const stran = (n: number) => ({ sid: `PN${String(n).repeat(32)}`, phone_number: `+3865500000${n}`, friendly_name: `s${n}`, voice_url: "" });
    const zahteva = async (url: string) => {
      naslovi.push(url);
      if (url.endsWith(`Accounts/${sid}.json`)) return { status: 200, json: {} };
      if (url.includes("Page=1")) return { status: 200, json: { incoming_phone_numbers: [stran(2)], next_page_uri: null } };
      return { status: 200, json: { incoming_phone_numbers: [stran(1)], next_page_uri: `/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers.json?Page=1&PageSize=50` } };
    };
    await povezi(token, { sid, kljucSid: `SK${"b".repeat(32)}`, skrivnost: "c".repeat(32) }, dir, zahteva);
    const s = await stevilkeTwilio(token, dir, zahteva);
    assert.deepEqual(s.map((x) => x.ime), ["s1", "s2"]);
  });
});

describe("pregled C: A-3 zapis projekta je atomaren z zasebnimi pravicami", { skip: process.platform === "win32" }, () => {
  it("mapa projektov 0700, datoteka 0600", async () => {
    const dir = tmp("lina-a3-");
    const p = await odpriProjekt(dir, "Naredi index.html stran brez objave", { delovnaMapa: dir });
    const mapa = path.join(dir, "projekti");
    assert.equal(statSync(mapa).mode & 0o777, 0o700);
    assert.equal(statSync(path.join(mapa, `${p.id}.json`)).mode & 0o777, 0o600);
  });
});

describe("pregled C: A-4 spomin se ne prepise, ce kopija pokvarjene datoteke ni uspela", { skip: process.platform === "win32" || process.getuid?.() === 0 }, () => {
  it("dodajDejstvo vrze in pokvarjena datoteka ostane", async () => {
    const dir = tmp("lina-a4-");
    const token = await setupOwner("geslo-test-1234", dir);
    writeFileSync(path.join(dir, "spomin.json"), "{ pokvarjeno");
    chmodSync(dir, 0o500); // rename v mapi odpove (EACCES)
    try {
      await assert.rejects(() => dodajDejstvo({ besedilo: "Lastnik je vegetarijanec." }, token, dir));
      assert.equal(readFileSync(path.join(dir, "spomin.json"), "utf8"), "{ pokvarjeno");
    } finally {
      chmodSync(dir, 0o700);
    }
  });
});

describe("pregled C: V-6 in V-16", () => {
  it("V-6: konfiguracija MCP pomocnika nastavi ELECTRON_RUN_AS_NODE", () => {
    assert.match(izvor("src/lib/lina/vprasanja-agentov.server.ts"), /LINA_VPRASANJA_ZETON: zeton, ELECTRON_RUN_AS_NODE: "1"/);
  });
  it("V-16: SystemRoot samo na Windows", () => {
    assert.deepEqual(zOsnovnimOkoljemWindows({ A: "1" }, { SystemRoot: "C:\\Windows" }, "win32"), { A: "1", SystemRoot: "C:\\Windows" });
    assert.deepEqual(zOsnovnimOkoljemWindows({ A: "1" }, { SystemRoot: "C:\\Windows" }, "linux"), { A: "1" });
    assert.deepEqual(zOsnovnimOkoljemWindows({ A: "1" }, {}, "win32"), { A: "1" });
  });
});
