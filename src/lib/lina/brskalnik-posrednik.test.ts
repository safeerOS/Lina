/** Posrednik izoliranega brskalnika brez brskalnika: preverba vsakega skoka, pripet IP, poverilnica, meje. */
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import net from "node:net";
import { describe, it, type TestContext } from "node:test";
import { preveriUrlBrskalnika, type IzidPreverbeUrl } from "./brskalnik-orodje.server.ts";
import { POSREDNIK_NAJVEC_POVEZAV, zazeniPosrednika, type PosrednikBrskalnika } from "./brskalnik-posrednik.server.ts";

const SME = { sme: true, potrebnaPotrditevZaVsakoDejanje: false, razlog: "dovoljeno" as const };

async function streznik(t: TestContext, ip: string, vrata: number, delo: http.RequestListener) {
  const s = http.createServer(delo);
  s.listen(vrata, ip);
  await once(s, "listening");
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return (s.address() as net.AddressInfo).port;
}

async function odmev(t: TestContext, ip: string, vrata: number, oznaka: string) {
  const stanje = { obiski: 0, vrata: 0 };
  const s = net.createServer((v) => {
    stanje.obiski += 1;
    v.on("error", () => undefined);
    v.write(`${oznaka}:`);
    v.pipe(v);
  });
  s.listen(vrata, ip);
  await once(s, "listening");
  stanje.vrata = (s.address() as net.AddressInfo).port;
  t.after(() => s.close());
  return stanje;
}

async function posrednik(t: TestContext, preveri: (url: string) => Promise<IzidPreverbeUrl>, mirovanjeMs?: number) {
  const p = await zazeniPosrednika(preveri, mirovanjeMs);
  t.after(() => p.zapri());
  return p;
}

const poverilnica = (p: PosrednikBrskalnika, geslo = p.geslo) => `Basic ${Buffer.from(`${p.uporabnik}:${geslo}`).toString("base64")}`;

async function prek(p: PosrednikBrskalnika, url: string, prijava: string | null = poverilnica(p)) {
  const z = http.request(p.naslov, { path: url, agent: false, headers: prijava ? { "proxy-authorization": prijava } : {} });
  z.end();
  const [o] = (await once(z, "response")) as [http.IncomingMessage];
  let telo = "";
  for await (const kos of o) telo += kos;
  return { stanje: o.statusCode, glave: o.headers, telo };
}

async function predor(p: PosrednikBrskalnika, cilj: string, prijava: string | null = poverilnica(p)) {
  const v = net.connect(Number(new URL(p.naslov).port), "127.0.0.1");
  v.on("error", () => undefined);
  v.write(`CONNECT ${cilj} HTTP/1.1\r\nHost: ${cilj}\r\n${prijava ? `Proxy-Authorization: ${prijava}\r\n` : ""}\r\n`);
  let ven = "";
  v.setEncoding("latin1").on("data", (d) => (ven += d));
  const konec = once(v, "close");
  const pocakaj = async (vzorec: RegExp) => {
    while (!vzorec.test(ven)) await Promise.race([once(v, "data"), konec.then(() => assert.match(ven, vzorec, "predor se je zaprl"))]);
    return ven;
  };
  return { v, stanje: Number((await pocakaj(/\r\n\r\n/)).split(" ")[1]), pocakaj };
}

describe("brskalnik-posrednik", { timeout: 20_000 }, () => {
  it("brez poverilnice ali z napacno vrne 407 in cilja ne preverja ne obisce", async (t) => {
    let obiski = 0;
    let preverb = 0;
    let glave: http.IncomingHttpHeaders = {};
    const vrata = await streznik(t, "127.0.0.1", 0, (z, o) => {
      obiski += 1;
      glave = z.headers;
      o.end("dobro");
    });
    const p = await posrednik(t, async (url) => {
      preverb += 1;
      return { ok: true, url: new URL(url), izvor: "", ips: ["127.0.0.1"] };
    });
    assert.equal(new URL(p.naslov).hostname, "127.0.0.1");
    for (const napacna of [null, poverilnica(p, "0".repeat(p.geslo.length)), "Basic x"]) {
      const o = await prek(p, `http://javna.test:${vrata}/`, napacna);
      assert.equal(o.stanje, 407);
      assert.match(String(o.glave["proxy-authenticate"]), /^Basic /);
      assert.equal((await predor(p, `javna.test:${vrata}`, napacna)).stanje, 407);
    }
    assert.deepEqual([preverb, obiski], [0, 0]);

    const o = await prek(p, `http://javna.test:${vrata}/a?b=1`);
    assert.deepEqual([o.stanje, o.telo, obiski], [200, "dobro", 1]);
    assert.equal(glave["proxy-authorization"], undefined, "poverilnica posrednika ne sme do cilja");
    assert.equal(glave.host, `javna.test:${vrata}`);
  });

  it("preusmeritve ne sledi sam: naslednji skok je nova zahteva, prepovedani streznik ima 0 obiskov", async (t) => {
    let prepovedani = 0;
    const tajna = await streznik(t, "127.0.0.2", 0, (_z, o) => {
      prepovedani += 1;
      o.end("ZASEBNO");
    });
    const cilj = `http://127.0.0.2:${tajna}/notranje`;
    const vrata = await streznik(t, "127.0.0.1", 0, (_z, o) => o.writeHead(302, { location: cilj }).end());
    const p = await posrednik(t, (url) => preveriUrlBrskalnika(url, { dovoliLokalniTest: true, preveriStran: async () => SME }));
    const prvi = await prek(p, `http://127.0.0.1:${vrata}/`);
    assert.deepEqual([prvi.stanje, prvi.glave.location], [302, cilj]);
    const drugi = await prek(p, cilj);
    assert.deepEqual([drugi.stanje, drugi.telo], [403, ""]);
    assert.equal((await predor(p, `127.0.0.2:${tajna}`)).stanje, 403, "WebSocket gre skozi CONNECT");
    assert.equal(prepovedani, 0);
  });

  it("CONNECT: nedovoljena stran, zasebni IP in navaden http so zavrnjeni, dovoljen pretok tece v obe smeri", async (t) => {
    const cilj = await odmev(t, "127.0.0.1", 0, "A");
    const naslovi: Record<string, string[]> = { "zasebna.test": ["93.184.216.34", "127.0.0.1"], "javna.test": ["93.184.216.34"] };
    const zahtevani: string[] = [];
    const p = await posrednik(t, (url) => {
      zahtevani.push(url);
      return preveriUrlBrskalnika(url, {
        preveriStran: async (izvor) => ({ ...SME, sme: !izvor.includes("tuja.test") }),
        razresiDns: async (g) => naslovi[g] ?? ["93.184.216.34"],
      });
    });
    assert.equal((await predor(p, `zasebna.test:${cilj.vrata}`)).stanje, 403);
    assert.equal((await predor(p, "tuja.test:443")).stanje, 403);
    assert.equal((await predor(p, `uporabnik@javna.test:${cilj.vrata}`)).stanje, 403);
    assert.equal((await prek(p, "http://javna.test/")).stanje, 403);
    assert.equal(cilj.obiski, 0);
    assert.deepEqual(zahtevani.slice(0, 2), [`https://zasebna.test:${cilj.vrata}`, "https://tuja.test:443"]);

    const dober = await posrednik(t, async (url) => ({ ok: true, url: new URL(url), izvor: "", ips: ["127.0.0.1"] }));
    assert.equal((await prek(dober, `https://javna.test:${cilj.vrata}/`)).stanje, 403, "https nikoli v cistem besedilu");
    assert.equal(cilj.obiski, 0);
    const pretok = await predor(dober, `javna.test:${cilj.vrata}`);
    assert.equal(pretok.stanje, 200);
    pretok.v.write("\x16\x03\x01bajti");
    await pretok.pocakaj(/A:\x16\x03\x01bajti$/);
    pretok.v.destroy();
  });

  it("DNS se med preverbo in povezavo ne vprasa znova: povezava gre na preverjeni IP, sprememba je zavrnjena", async (t) => {
    const prvi = await odmev(t, "127.0.0.1", 0, "PRVI");
    const drugi = await odmev(t, "127.0.0.2", prvi.vrata, "DRUGI");
    const odgovori = [["127.0.0.1"], ["127.0.0.2"], ["127.0.0.2"]];
    let vprasan = 0;
    // menja.test sistemski DNS ne pozna, localhost pa kaze drugam kot preverjeni IP: oba uspeta samo s pripetim IP
    const p = await posrednik(t, async (url) => ({ ok: true, url: new URL(url), izvor: "", ips: odgovori[vprasan++] }));
    const a = await predor(p, `menja.test:${prvi.vrata}`);
    await a.pocakaj(/PRVI:/);
    assert.deepEqual([vprasan, prvi.obiski, drugi.obiski], [1, 1, 0]);
    const b = await predor(p, `localhost:${prvi.vrata}`);
    await b.pocakaj(/DRUGI:/);
    assert.deepEqual([vprasan, prvi.obiski, drugi.obiski], [2, 1, 1]);
    const c = await predor(p, `127.0.0.1:${prvi.vrata}`);
    await c.pocakaj(/DRUGI:/);
    assert.deepEqual([prvi.obiski, drugi.obiski], [1, 2], "tudi naslov IP v zahtevi ne obide pripetega IP");
    for (const x of [a, b, c]) x.v.destroy();

    let klic = 0;
    const moznosti = { preveriStran: async () => SME, razresiDns: async () => [klic++ === 0 ? "93.184.216.34" : "127.0.0.1"] };
    const naslov = `https://menja.test:${prvi.vrata}`;
    assert.equal((await preveriUrlBrskalnika(naslov, moznosti)).ok, true, "Linina predhodna preverba vidi javni IP");
    const q = await posrednik(t, (url) => preveriUrlBrskalnika(url, moznosti));
    assert.equal((await predor(q, `menja.test:${prvi.vrata}`)).stanje, 403);
    assert.equal(prvi.obiski, 1);
  });

  it("nedosegljiv cilj, napaka preverbe in neveljaven odgovor cilja ne podrejo procesa", async (t) => {
    // vrata drzi 127.0.0.3, cilj je 127.0.0.4: istih vrat na cilju ne more dobiti ne posrednik ne odhodna povezava
    const zaprta = await streznik(t, "127.0.0.3", 0, () => undefined);
    const p = await posrednik(t, async (url) => {
      if (url.includes("napaka.test")) throw new Error("preverba");
      return { ok: true, url: new URL(url), izvor: "", ips: [url.includes("nic.test") ? "127.0.0.4" : "127.0.0.1"] };
    });
    assert.equal((await predor(p, `nic.test:${zaprta}`)).stanje, 502);
    assert.equal((await prek(p, `http://nic.test:${zaprta}/`)).stanje, 502);
    await assert.rejects(prek(p, "http://napaka.test/"));
    const cuden = net.createServer((v) => v.on("error", () => undefined).end("HTTP/1.1 099 Cudno\r\n\r\n")).listen(0, "127.0.0.1");
    await once(cuden, "listening");
    t.after(() => cuden.close());
    await prek(p, `http://cuden.test:${(cuden.address() as net.AddressInfo).port}/`).catch(() => undefined);
    assert.equal((await predor(p, `nic.test:${zaprta}`)).stanje, 502, "posrednik se vedno streze");
  });

  it("meje: mirujoc predor se zapre, povezav je koncno mnogo, zapri() zapre tudi odprte predore in vrata", async (t) => {
    const cilj = await odmev(t, "127.0.0.1", 0, "A");
    const preveri = async (url: string): Promise<IzidPreverbeUrl> => ({ ok: true, url: new URL(url), izvor: "", ips: ["127.0.0.1"] });
    const kratek = await posrednik(t, (url) => (url.includes("visi.test") ? new Promise(() => undefined) : preveri(url)), 150);
    await assert.rejects(predor(kratek, "visi.test:443"), /predor se je zaprl/); // preverba (DNS), ki se ne konca
    await once((await predor(kratek, `javna.test:${cilj.vrata}`)).v, "close");
    await once(net.connect(Number(new URL(kratek.naslov).port), "127.0.0.1"), "close"); // brez ene same zahteve

    const p = await posrednik(t, preveri);
    const vrata = Number(new URL(p.naslov).port);
    const odprte = Array.from({ length: POSREDNIK_NAJVEC_POVEZAV }, () => net.connect(vrata, "127.0.0.1").on("error", () => undefined));
    await Promise.all(odprte.map((v) => once(v, "connect")));
    await once(net.connect(vrata, "127.0.0.1").on("error", () => undefined), "close");
    assert.equal(odprte.filter((v) => v.destroyed).length, 0);
    odprte.pop()!.destroy();
    // mesto se sprosti, ko posrednik vidi zaprtje
    const poskusi = async (): Promise<net.Socket> => (await predor(p, `javna.test:${cilj.vrata}`).catch(() => null))?.v ?? poskusi();
    const v = await poskusi();
    const zaprt = Promise.all([v, ...odprte].map((x) => once(x, "close")));
    const zacetek = Date.now();
    await p.zapri();
    await zaprt;
    assert.ok(Date.now() - zacetek < 10_000, "ne caka na rok mirovanja");
    await assert.rejects(once(net.connect(vrata, "127.0.0.1"), "connect"), { code: "ECONNREFUSED" });
  });
});
