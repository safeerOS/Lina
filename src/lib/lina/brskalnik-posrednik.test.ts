/** Posrednik izoliranega brskalnika brez brskalnika: preverba vsakega skoka, pripet IP, poverilnica, meje. */
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import net from "node:net";
import { describe, it, type TestContext } from "node:test";
import tls from "node:tls";
import { preveriUrlBrskalnika, type IzidPreverbeUrl } from "./brskalnik-orodje.server.ts";
import * as posrednikModul from "./brskalnik-posrednik.server.ts";
import { POSREDNIK_NAJVEC_POVEZAV, zazeniPosrednika, type PosrednikBrskalnika } from "./brskalnik-posrednik.server.ts";
import { posrednikPodjetja, potrdila, stranTls } from "./brskalnik-potrdila.preizkus.ts";

const OKOLJE_POSREDNIKA = ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy"];
for (const k of OKOLJE_POSREDNIKA) delete process.env[k]; // racunalnik, ki preizkuse poganja, je lahko sam za posrednikom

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

async function posrednik(t: TestContext, preveri: Parameters<typeof zazeniPosrednika>[0], mirovanjeMs?: number) {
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

async function bajti(p: PosrednikBrskalnika, url: string) {
  const z = http.get(p.naslov, { path: url, agent: false, headers: { "proxy-authorization": poverilnica(p) } });
  const [o] = (await once(z, "response")) as [http.IncomingMessage];
  return [o.statusCode, new Uint8Array(Buffer.concat(await o.toArray()))];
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

/** Obljuba, ki jo preizkus izpolni sam. */
function odlozeno() {
  let izpolni!: () => void;
  const obljuba = new Promise<void>((r) => (izpolni = r));
  return { obljuba, izpolni };
}

const preverjeno = (url: string, ...ips: string[]): IzidPreverbeUrl => ({ ok: true, url: new URL(url), izvor: "", ips });

function okolje(t: TestContext, vrednosti: Record<string, string>) {
  Object.assign(process.env, vrednosti);
  t.after(() => {
    for (const k of Object.keys(vrednosti)) delete process.env[k];
  });
}

/** Kot Chromium: TLS skozi predor, zaupanje samo danim korenom. Vrne "" ali kodo napake preverbe. */
async function tlsSkozi(p: PosrednikBrskalnika, cilj: string, ca: string[]) {
  const { v, stanje } = await predor(p, cilj);
  assert.equal(stanje, 200);
  v.removeAllListeners("data");
  const c = tls.connect({ socket: v, servername: cilj.split(":")[0], ca, rejectUnauthorized: true });
  const izid = await once(c, "secureConnect").then(() => "", (e: NodeJS.ErrnoException) => e.code ?? "napaka");
  c.destroy();
  return izid;
}

describe("brskalnik-posrednik", { timeout: 40_000 }, () => {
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

  it("glav, ki veljajo za eno povezavo, ne poslje naprej ne v zahtevi ne v odgovoru", async (t) => {
    let prejete: http.IncomingHttpHeaders = {};
    const vrata = await streznik(t, "127.0.0.1", 0, (z, o) => {
      prejete = z.headers;
      o.writeHead(200, { connection: "close, x-samo-cilj", "keep-alive": "timeout=9", "proxy-authenticate": "Basic", "x-samo-cilj": "1", "x-ostane": "1" }).end("dobro");
    });
    const p = await posrednik(t, async (url) => preverjeno(url, "127.0.0.1"));
    const z = http.request(p.naslov, {
      path: `http://javna.test:${vrata}/`,
      agent: false,
      headers: { "proxy-authorization": poverilnica(p), connection: "close, X-Samo-Skok", "x-samo-skok": "1", te: "trailers", "keep-alive": "5", upgrade: "nekaj", "x-ostane": "1" },
    });
    z.end();
    const [o] = (await once(z, "response")) as [http.IncomingMessage];
    o.resume();
    for (const glava of ["x-samo-skok", "te", "keep-alive", "upgrade", "proxy-authorization"]) assert.equal(prejete[glava], undefined, glava);
    for (const glava of ["x-samo-cilj", "proxy-authenticate"]) assert.equal(o.headers[glava], undefined, glava);
    assert.notEqual(o.headers["keep-alive"], "timeout=9");
    assert.deepEqual([prejete["x-ostane"], o.headers["x-ostane"]], ["1", "1"]);
  });

  it("telo zahteve ostane razmejeno pri vsaki metodi: cilj ga ne more brati kot naslednjo zahtevo", async (t) => {
    let surovo = "";
    const cilj = net.createServer((v) => {
      v.on("error", () => undefined).on("data", (d) => {
        surovo += d.toString("latin1");
        if (surovo.includes("Host: x\r\n\r\n")) v.end("HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      });
    }).listen(0, "127.0.0.1");
    await once(cilj, "listening");
    t.after(() => cilj.close());
    const p = await posrednik(t, async (url) => preverjeno(url, "127.0.0.1"));
    const telo = "GET /PODTAKNJENO HTTP/1.1\r\nHost: x\r\n\r\n";
    const kosi = `Transfer-Encoding: chunked\r\n\r\n${telo.length.toString(16)}\r\n${telo}\r\n0\r\n\r\n`;
    const dolzina = `Connection: close, content-length, transfer-encoding\r\nContent-Length: ${telo.length}\r\n\r\n${telo}`;
    for (const metoda of ["GET", "DELETE", "OPTIONS", "POST"]) {
      for (const [zapis, meja] of [[kosi, /^transfer-encoding: chunked\r\n[^]*\r\n[\da-f]+\r\nGET \/PODTAKNJENO/im], [dolzina, new RegExp(`^content-length: ${telo.length}\r\n`, "im")]] as const) {
        surovo = "";
        const v = net.connect(Number(new URL(p.naslov).port), "127.0.0.1").on("error", () => undefined);
        v.write(`${metoda} http://javna.test:${(cilj.address() as net.AddressInfo).port}/ HTTP/1.1\r\nHost: javna.test\r\nProxy-Authorization: ${poverilnica(p)}\r\n${zapis}`);
        assert.match(String((await once(v, "data"))[0]), /^HTTP\/1.1 200 /);
        v.destroy();
        assert.match(surovo, meja, metoda);
      }
    }
  });

  it("odjemalec, ki odide med cakanjem na povezavo, prekine tudi odhodno: neposredno in pri posredniku podjetja, razloga ne pusti", async (t) => {
    const p = await posrednik(t, async (url) => preverjeno(url, "127.0.0.1"));
    const odide = async (cakaj: () => Promise<net.Socket>, konec: "end" | "destroy") => {
      const v = net.connect(Number(new URL(p.naslov).port), "127.0.0.1").on("error", () => undefined);
      v.write(`CONNECT javna.test:443 HTTP/1.1\r\nProxy-Authorization: ${poverilnica(p)}\r\n\r\n`);
      const odhodna = await cakaj();
      const zaprta = new Promise((r) => odhodna.once("close", () => r("zaprta")));
      v[konec]();
      assert.equal(await Promise.race([zaprta, new Promise((r) => setTimeout(r, 2000, "se tece").unref())]), "zaprta", konec);
      v.destroy();
    };
    for (const konec of ["end", "destroy"] as const) {
      // povezava, ki se nikoli ne vzpostavi: posrednik jo prepozna po svojem lookup
      const nema = new net.Socket();
      const izvirni = net.connect;
      const zacetaNeposredna = new Promise<net.Socket>((r) => {
        t.mock.method(net, "connect", ((...a: [net.TcpNetConnectOpts]) => (a[0]?.host === "preverjen-cilj" ? (r(nema), nema) : izvirni(...a))) as typeof net.connect);
      });
      await odide(() => zacetaNeposredna, konec);
      t.mock.restoreAll();
    }
    const podjetje = net.createServer((v) => v.on("error", () => undefined).resume()).listen(0, "127.0.0.1");
    await once(podjetje, "listening");
    t.after(() => podjetje.close());
    okolje(t, { HTTPS_PROXY: `http://127.0.0.1:${(podjetje.address() as net.AddressInfo).port}` });
    for (const konec of ["end", "destroy"] as const) await odide(async () => (await once(podjetje, "connection"))[0] as net.Socket, konec);
    assert.equal(p.razlog("javna.test"), undefined, "prekinil je odjemalec, ne posrednik podjetja");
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

  it("cilj ali posrednik podjetja, ki povezavo sprejme in molci, da po roku 502; prekinjen odgovor se ne konca kot cel", async (t) => {
    const nem = net.createServer((v) => {
      v.on("error", () => undefined).once("data", (d) => void (String(d).includes("/zacne") && v.write("HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nabc")));
    }).listen(0, "127.0.0.1");
    await once(nem, "listening");
    t.after(() => nem.close());
    const p = await posrednik(t, async (url) => preverjeno(url, "127.0.0.1"), 600);
    const url = `http://javna.test:${(nem.address() as net.AddressInfo).port}`;
    assert.equal((await prek(p, `${url}/molci`)).stanje, 502);
    await assert.rejects(prek(p, `${url}/zacne`));
    okolje(t, { HTTPS_PROXY: url.replace("javna.test", "127.0.0.1") });
    assert.equal((await predor(p, "javna.test:443")).stanje, 502, "enako pri predoru");
    assert.match(p.razlog("javna.test") ?? "", /ni dosegljiv[^]*unreachable[^]*\(ECONNRESET\)$/);
  });

  it("meje: mirujoc predor se zapre, povezav je koncno mnogo, zapri() zapre tudi odprte predore in vrata", async (t) => {
    const cilj = await odmev(t, "127.0.0.1", 0, "A");
    const preveri = async (url: string): Promise<IzidPreverbeUrl> => ({ ok: true, url: new URL(url), izvor: "", ips: ["127.0.0.1"] });
    const kratek = await posrednik(t, (url) => (url.includes("visi.test") ? new Promise(() => undefined) : preveri(url)), 400);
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

describe("brskalnik-posrednik: vmesno potrdilo, ki ga stran ne poslje (AIA)", { timeout: 40_000 }, () => {
  /** Krajevna preizkusna zanka: na seznamu je samo stran, naslova izdajatelja na njem ni. */
  const zanka = (dovoljena: () => string) => (url: string, izPotrdila?: boolean) =>
    preveriUrlBrskalnika(url, { dovoliLokalniTest: true, preveriStran: async (i) => ({ ...SME, sme: i === dovoljena() }) }, izPotrdila);

  it("dopolni verigo skozi preverbo, tudi v dveh korakih in iz .p7c; brskalnikovih glav ne poslje, preverba potrdil ostane", async (t) => {
    const c = potrdila(t);
    const obiski: string[] = [];
    let glave: http.IncomingHttpHeaders = {};
    const telesa: Record<string, () => Uint8Array | string> = { "/v2.crt": () => c.der("v2"), "/v1.pem": () => c.pem("v1"), "/v2.p7c": () => c.p7c("v2") };
    const aia = await streznik(t, "127.0.0.1", 0, (z, o) => {
      obiski.push(z.url!);
      glave = z.headers;
      o.end(telesa[z.url!]?.() ?? "ni");
    });
    const url = (pot: string) => `http://127.0.0.1:${aia}${pot}`;
    c.izdaj("v1", { izdal: "koren", ca: true });
    c.izdaj("v2", { izdal: "v1", ca: true, aia: [url("/v1.pem")] });
    const vrata = await stranTls(t, c.izdaj("list", { izdal: "v2", san: "DNS:localhost", aia: [url("/v2.crt"), url("/v2.p7c")] }));
    const p = await posrednik(t, zanka(() => `https://localhost:${vrata}`));

    assert.equal((await prek(p, url("/v2.crt"))).stanje, 403, "stran se ni bila obiskana");
    assert.equal(await tlsSkozi(p, `localhost:${vrata}`, [c.pem("koren")]), "UNABLE_TO_VERIFY_LEAF_SIGNATURE");
    assert.equal((await prek(p, url("/v1.pem"))).stanje, 403, "naslov naslednjega izdajatelja se ni znan");
    assert.deepEqual(obiski, []);

    const z = http.request(p.naslov, { path: url("/v2.crt"), agent: false, headers: { "proxy-authorization": poverilnica(p), cookie: "a=1", referer: "https://javna.test/", "user-agent": "x" } });
    z.end();
    const [o] = (await once(z, "response")) as [http.IncomingMessage];
    assert.equal(o.statusCode, 200);
    assert.deepEqual(new Uint8Array(Buffer.concat(await o.toArray())), c.der("v2"));
    assert.deepEqual(Object.keys(glave).sort(), ["connection", "host"]);
    assert.deepEqual(await bajti(p, url("/v1.pem")), [200, c.der("v1")], "PEM gre naprej kot DER");
    assert.deepEqual(await bajti(p, url("/v2.p7c")), [200, new Uint8Array(c.p7c("v2"))]);
    assert.deepEqual(obiski, ["/v2.crt", "/v1.pem", "/v2.p7c"]);
    assert.equal(await tlsSkozi(p, `localhost:${vrata}`, [c.pem("koren"), c.pem("v1"), c.pem("v2")]), "", "s prenesenima je veriga cela");

    // naslov, ki ga v potrdilu ni, in druga metoda: stran po tej poti ne more poslati podatkov
    for (const pot of ["/v2.crt?podatki=1", "/drugo", "/"]) assert.equal((await prek(p, url(pot))).stanje, 403, pot);
    const objava = http.request(p.naslov, { method: "POST", path: url("/v2.crt"), agent: false, headers: { "proxy-authorization": poverilnica(p) } });
    objava.end("podatki");
    assert.equal(((await once(objava, "response")) as [http.IncomingMessage])[0].statusCode, 403);
    assert.equal(obiski.length, 3);

    // stran poslje list in v2, manjka sele v1: naslov je v potrdilu v2
    const delna = await stranTls(t, { ...c.izdaj("delni", { izdal: "v2", san: "DNS:localhost" }), cert: c.pem("delni") + c.pem("v2") });
    const q = await posrednik(t, zanka(() => `https://localhost:${delna}`));
    await tlsSkozi(q, `localhost:${delna}`, [c.pem("koren")]);
    assert.deepEqual(await bajti(q, url("/v1.pem")), [200, c.der("v1")]);
  });

  it("naslov izdajatelja v notranjem omrezju je zavrnjen, tudi ce ga tja pokaze DNS; druga vrata, https in druge sheme prav tako", async (t) => {
    const c = potrdila(t);
    c.izdaj("vmesno", { izdal: "koren", ca: true });
    let obiski = 0;
    const notranji = await streznik(t, "127.0.0.1", 0, (_z, o) => {
      obiski += 1;
      o.end(c.der("vmesno"));
    });
    const prepovedani = ["127.0.0.1", "localhost", "[::1]", "10.0.0.5", "169.254.169.254", "192.168.1.1", "zasebna.test", "menja.test", "javna-aia.test:6379"].map((g) => `http://${g}/a`);
    const vrata = await stranTls(t, c.izdaj("list", { izdal: "vmesno", san: "DNS:javna.test", aia: [...prepovedani, "http://javna-aia.test:80/a"] }));
    const naslovi: Record<string, string[]> = { "zasebna.test": ["10.0.0.5"], "menja.test": ["93.184.216.34", "127.0.0.1"], "javna-aia.test": ["93.184.216.34"], localhost: ["127.0.0.1"] };
    const videno: string[] = [];
    const p = await posrednik(t, async (url, izPotrdila) => {
      if (!izPotrdila) return url.startsWith("https:") ? preverjeno(url, "127.0.0.1") : { ok: false, razlog: "shema" };
      const po = await preveriUrlBrskalnika(url, { preveriStran: async () => ({ ...SME, sme: false }), razresiDns: async (g) => naslovi[g] ?? [g] }, true);
      videno.push(`${po.ok} ${url}`);
      // javni naslov je v preizkusu krajevni streznik: dokaz, da pot sicer deluje
      return po.ok ? preverjeno(`http://javna-aia.test:${notranji}/a`, "127.0.0.1") : po;
    });
    await tlsSkozi(p, `javna.test:${vrata}`, [c.pem("koren")]);
    for (const url of prepovedani) assert.equal((await prek(p, url)).stanje, 403, url);
    assert.equal(obiski, 0);
    assert.equal((await prek(p, "http://javna-aia.test/a")).stanje, 200);
    assert.equal(obiski, 1);
    assert.deepEqual(videno, [...prepovedani.map((url) => `false ${url}`), "true http://javna-aia.test/a"]);
    assert.equal((await preveriUrlBrskalnika("https://javna-aia.test/a", { razresiDns: async () => ["93.184.216.34"] }, true)).ok, false, "AIA je samo http");
  });

  it("naprej gre samo potrdilo izdajatelja: preusmeritev, preveliko, pocasno, tuje telo in potrdilo strani so zavrnjeni", async (t) => {
    const c = potrdila(t);
    c.izdaj("vmesno", { izdal: "koren", ca: true });
    let notranji = 0;
    const tajna = await streznik(t, "127.0.0.2", 0, (_z, o) => {
      notranji += 1;
      o.end(c.der("vmesno"));
    });
    const poti: Record<string, (o: http.ServerResponse) => unknown> = {
      "/preusmeri": (o) => o.writeHead(302, { location: `http://127.0.0.2:${tajna}/a` }).end(c.der("vmesno")),
      "/ni": (o) => o.writeHead(404).end(c.der("vmesno")),
      "/veliko": (o) => o.end(Buffer.concat([c.der("vmesno"), Buffer.alloc(70_000)])),
      "/besedilo": (o) => o.end("<html>skrivnost</html>"),
      "/list": (o) => o.end(c.der("list")),
      "/kaplja": (o) => {
        const ura = setInterval(() => o.write("x"), 100);
        o.on("close", () => clearInterval(ura));
      },
      "/molk": () => undefined,
    };
    const aia = await streznik(t, "127.0.0.1", 0, (z, o) => void poti[z.url!]?.(o));
    const vrata = await stranTls(t, c.izdaj("list", { izdal: "vmesno", san: "DNS:localhost", aia: Object.keys(poti).map((x) => `http://127.0.0.1:${aia}${x}`) }));
    // stran, ki TLS nikoli ne odgovori, branja potrdil drugih strani ne ustavi za vedno
    const nema = net.createServer((v) => v.on("error", () => undefined)).listen(0, "127.0.0.1");
    await once(nema, "listening");
    t.after(() => nema.close());
    const nemaVrata = (nema.address() as net.AddressInfo).port;
    const p = await posrednik(t, (url, izPotrdila) => zanka(() => new URL(url).origin)(url, izPotrdila).then((po) => (izPotrdila || url.startsWith("https:") ? po : { ok: false, razlog: "shema" })), 3000);
    const nemi = await predor(p, `localhost:${nemaVrata}`);
    await tlsSkozi(p, `localhost:${vrata}`, [c.pem("koren")]);
    const zacetek = Date.now();
    const izidi = await Promise.all(Object.keys(poti).map(async (x) => [x, (await prek(p, `http://127.0.0.1:${aia}${x}`)).stanje]));
    assert.deepEqual(izidi, Object.keys(poti).map((x) => [x, 403]));
    assert.ok(Date.now() - zacetek < 4500, `skupni rok: ${Date.now() - zacetek} ms`);
    assert.equal(notranji, 0);
    nemi.v.destroy();
  });

  it("meje: 16 naslovov izdajateljev na stran, stirje koraki verige; zbirka .p7c je dolga natanko toliko, kot pove", async (t) => {
    const c = potrdila(t);
    const telesa: Record<string, () => Uint8Array> = {};
    const aia = await streznik(t, "127.0.0.1", 0, (z, o) => o.end(telesa[z.url!]?.()));
    const url = (pot: string) => `http://izdajatelj.test:${aia}${pot}`;
    const p = await posrednik(t, async (u, izPotrdila) => (izPotrdila || u.startsWith("https:") ? preverjeno(u, "127.0.0.1") : { ok: false, razlog: "shema" }));
    const obisci = async (ime: string, potrdilo: { cert: string; key: string }) => tlsSkozi(p, `${ime}:${await stranTls(t, potrdilo)}`, [c.pem("koren")]);
    const stanja = (poti: string[]) => Promise.all(poti.map(async (x) => (await prek(p, url(x))).stanje));

    c.izdaj("vmesno", { izdal: "koren", ca: true });
    const poti = Array.from({ length: 20 }, (_, i) => `/n${i}`);
    for (const x of poti) telesa[x] = () => c.der("vmesno");
    await obisci("mnogo.test", c.izdaj("mnogo", { izdal: "koren", san: "DNS:mnogo.test", aia: poti.map(url) }));
    assert.deepEqual(await stanja(poti), poti.map((_, i) => (i < 16 ? 200 : 403)));

    // vsako vmesno potrdilo kaze na naslednje; naslovi prve strani druge ne omejijo
    const koraki = ["/k1", "/k2", "/k3", "/k4", "/k5"];
    koraki.forEach((x, i) => {
      c.izdaj(`k${i + 1}`, { izdal: "koren", ca: true, aia: [url(koraki[i + 1] ?? "/k6")] });
      telesa[x] = () => c.der(`k${i + 1}`);
    });
    await obisci("dolga.test", c.izdaj("dolga", { izdal: "koren", san: "DNS:dolga.test", aia: [url("/k1")] }));
    const verizno: (number | undefined)[] = [];
    for (const x of koraki) verizno.push(...(await stanja([x])));
    assert.deepEqual(verizno, [200, 200, 200, 200, 403]);

    // stran sama poslje predolgo verigo: prebrana so prva stiri potrdila
    telesa["/peti"] = telesa["/cetrti"] = () => c.der("vmesno");
    c.izdaj("s4", { izdal: "koren", ca: true, aia: [url("/peti")] });
    c.izdaj("s3", { izdal: "s4", ca: true, aia: [url("/cetrti")] });
    c.izdaj("s2", { izdal: "s3", ca: true });
    c.izdaj("s1", { izdal: "s2", ca: true });
    const s0 = c.izdaj("s0", { izdal: "s1", san: "DNS:poslana.test" });
    await obisci("poslana.test", { key: s0.key, cert: ["s0", "s1", "s2", "s3", "s4"].map(c.pem).join("") });
    assert.deepEqual(await stanja(["/cetrti", "/peti"]), [200, 403]);

    const zbirka = c.p7c("vmesno");
    const oznaka = Buffer.from("06092a864886f70d010702", "hex");
    const primeri: [string, Buffer, number][] = [
      ["/cela", zbirka, 200],
      ["/rep", Buffer.concat([zbirka, Buffer.from("skrivnost")]), 403],
      ["/odrezana", zbirka.subarray(0, -1), 403],
      ["/polnilo", Buffer.concat([Buffer.from("3082ffff", "hex"), oznaka, Buffer.alloc(60_000, "J")]), 403],
      ["/pozna", Buffer.concat([Buffer.from("30820100", "hex"), Buffer.alloc(100, "J"), oznaka, Buffer.alloc(145, "J")]), 403],
      ["/tujaVrsta", Buffer.concat([Buffer.from("30820100", "hex"), Buffer.alloc(256, "J")]), 403],
      ["/prazna", Buffer.alloc(0), 403],
      ["/brezDolzine", Buffer.from("3080", "hex"), 403],
      ["/prekratka", Buffer.from("3082", "hex"), 403],
    ];
    for (const [x, telo] of primeri) telesa[x] = () => telo;
    await obisci("zbirke.test", c.izdaj("zbirke", { izdal: "koren", san: "DNS:zbirke.test", aia: primeri.map(([x]) => url(x)) }));
    assert.deepEqual(await stanja(primeri.map(([x]) => x)), primeri.map(([, , stanje]) => stanje));
  });

  it("branje potrdil strani, DNS in prenos imajo en skupni rok, krajsi od 15 s, ki jih caka Chromium", async (t) => {
    assert.ok(posrednikModul.POSREDNIK_ROK_POTRDILA_MS < 15_000);
    const c = potrdila(t);
    c.izdaj("vmesno", { izdal: "koren", ca: true });
    let obiskov = 0;
    const aia = await streznik(t, "127.0.0.1", 0, () => void (obiskov += 1)); // sprejme in molci
    const url = (ime: string) => `http://${ime}.test:${aia}/a`;
    const vrata = await stranTls(t, c.izdaj("list", { izdal: "vmesno", san: "DNS:javna.test", aia: [url("pocasen"), url("brez-dns")] }));
    const nema = net.createServer((v) => v.on("error", () => undefined)).listen(0, "127.0.0.1");
    await once(nema, "listening");
    t.after(() => nema.close());
    const p = await posrednik(
      t,
      async (u, izPotrdila) => {
        if (!izPotrdila) return u.startsWith("https:") ? preverjeno(u, "127.0.0.1") : { ok: false, razlog: "shema" };
        await new Promise((r) => void (u.includes("pocasen") && setTimeout(r, 1000)));
        return preverjeno(u, "127.0.0.1");
      },
      3000,
    );
    const nemi = await predor(p, `nema.test:${(nema.address() as net.AddressInfo).port}`); // branje njenega potrdila porabi polovico roka
    await tlsSkozi(p, `javna.test:${vrata}`, [c.pem("koren")]);
    const zacetek = Date.now();
    const izidi = await Promise.all(["pocasen", "brez-dns"].map(async (x) => [(await prek(p, url(x))).stanje, Date.now() - zacetek] as const));
    nemi.v.destroy();
    assert.deepEqual([izidi.map(([stanje]) => stanje), obiskov], [[403, 403], 1]);
    for (const [, ms] of izidi) assert.ok(ms > 2500 && ms < 4000, `${ms} ms`);
  });

  it("zapri() prekine tudi branje potrdila strani in vmesnega potrdila, po njem ne nastane nobena nova povezava", async (t) => {
    const c = potrdila(t);
    c.izdaj("vmesno", { izdal: "koren", ca: true });
    let zaprto: Promise<unknown> | undefined;
    const prispela = odlozeno();
    const aia = await streznik(t, "127.0.0.1", 0, (z) => {
      zaprto = once(z.socket, "close");
      prispela.izpolni();
    });
    const vrata = await stranTls(t, c.izdaj("list", { izdal: "vmesno", san: "DNS:localhost", aia: [`http://127.0.0.1:${aia}/a`] }));
    const preveri = zanka(() => `https://localhost:${vrata}`);
    const p = await posrednik(t, preveri);
    await tlsSkozi(p, `localhost:${vrata}`, [c.pem("koren")]);
    const zahteva = prek(p, `http://127.0.0.1:${aia}/a`).then(() => "odgovor", () => "prekinjeno");
    assert.equal(await Promise.race([prispela.obljuba.then(() => "prispela"), zahteva]), "prispela");
    const zacetek = Date.now();
    await p.zapri();
    await zaprto;
    assert.ok(Date.now() - zacetek < 2_000, "ne caka na rok");
    assert.equal(await zahteva, "prekinjeno");

    // stran sprejme povezavo, TLS pa ne odgovori: branje njenega potrdila se tece
    const zveze: net.Socket[] = [];
    const nema = net.createServer((v) => void zveze.push(v.on("error", () => undefined).resume())).listen(0, "127.0.0.1");
    await once(nema, "listening");
    t.after(() => nema.close());
    const q = await posrednik(t, async (url) => (url.startsWith("https:") ? preverjeno(url, "127.0.0.1") : { ok: false, razlog: "shema" }));
    (await predor(q, `javna.test:${(nema.address() as net.AddressInfo).port}`)).v.destroy();
    const sonda = once(nema, "connection");
    void prek(q, "http://izdajatelj.test/a").catch(() => undefined);
    await sonda;
    const zaprtje = once(zveze[1], "close");
    const zacetekSonde = Date.now();
    await q.zapri();
    await zaprtje;
    assert.ok(Date.now() - zacetekSonde < 2_000, "sonda ne caka na rok");

    // preverba naslova izdajatelja se konca sele po zapri()
    let obiskov = 0;
    const pozna = await streznik(t, "127.0.0.1", 0, (_z, o) => o.end(String(++obiskov)));
    const druga = await stranTls(t, c.izdaj("list", { izdal: "vmesno", san: "DNS:localhost", aia: [`http://127.0.0.1:${pozna}/a`] }));
    const [zacetaPreverba, zaprt] = [odlozeno(), odlozeno()];
    const r = await posrednik(t, async (url, izPotrdila) => {
      if (!izPotrdila) return url.startsWith("https:") ? preverjeno(url, "127.0.0.1") : { ok: false, razlog: "shema" };
      zacetaPreverba.izpolni();
      await zaprt.obljuba;
      return preverjeno(url, "127.0.0.1");
    });
    await tlsSkozi(r, `localhost:${druga}`, [c.pem("koren")]);
    void prek(r, `http://127.0.0.1:${pozna}/a`).catch(() => undefined);
    await zacetaPreverba.obljuba;
    await r.zapri();
    zaprt.izpolni();
    await new Promise((x) => setTimeout(x, 200));
    assert.equal(obiskov, 0);
  });
});

describe("brskalnik-posrednik: posrednik podjetja iz okolja", { timeout: 40_000 }, () => {
  const JAVNI = "93.184.216.34";

  it("povezava gre skozi posrednika podjetja na ze preverjeni IP s prijavo; NO_PROXY velja za ime, poddomeno in vrata", async (t) => {
    const cilj = await odmev(t, "127.0.0.1", 0, "A");
    const podjetje = await posrednikPodjetja(t);
    okolje(t, { HTTPS_PROXY: `http://ana:${encodeURIComponent("g:e@slo")}@127.0.0.1:${podjetje.vrata}` });
    let ips = ["2606:4700::1111", JAVNI];
    const p = await posrednik(t, async (url) => preverjeno(url, ...ips));
    const a = await predor(p, `javna.test:${cilj.vrata}`);
    assert.equal(a.stanje, 200);
    a.v.write("bajti");
    await a.pocakaj(/A:bajti$/);
    a.v.destroy();
    assert.deepEqual(podjetje.zahteve, [{ cilj: `${JAVNI}:${cilj.vrata}`, prijava: `Basic ${Buffer.from("ana:g:e@slo").toString("base64")}` }]);
    ips = ["2606:4700::1111"];
    (await predor(p, `javna.test:${cilj.vrata}`)).v.destroy();
    assert.equal(podjetje.zahteve[1].cilj, `[2606:4700::1111]:${cilj.vrata}`);
    process.env.HTTPS_PROXY = `http://ana:100%@127.0.0.1:${podjetje.vrata}`;
    (await predor(p, `javna.test:${cilj.vrata}`)).v.destroy();
    assert.equal(podjetje.zahteve[2].prijava, `Basic ${Buffer.from("ana:100%").toString("base64")}`);

    ips = ["127.0.0.1"];
    for (const [izjeme, neposredno] of [["*", true], ["javna.test", true], [".javna.test", true], ["druga.test, JAVNA.test", true], ["*.javna.test", true], [`javna.test:${cilj.vrata}`, true], ["javna.test:1", false], ["avna.test", false], ["", false]] as const) {
      process.env.NO_PROXY = izjeme;
      const prej: number = podjetje.zahteve.length;
      const b = await predor(p, `pod.javna.test:${cilj.vrata}`);
      assert.equal(b.stanje, 200, izjeme);
      b.v.destroy();
      assert.equal(podjetje.zahteve.length === prej, neposredno, `NO_PROXY=${izjeme}`);
    }
    delete process.env.NO_PROXY;
  });

  it("zavrnitev, nedosegljiv in neuporaben posrednik podjetja: brez neposredne povezave, razlog pove naslednji korak brez gesla", async (t) => {
    const cilj = await odmev(t, "127.0.0.1", 0, "A");
    const ne = async (stanje: number) => (await posrednikPodjetja(t, { stanje: () => stanje })).vrata;
    const dovoli = (stanje: number) => new RegExp(`skrbnik omrežja naj dovoli povezave CONNECT[^]*allow CONNECT[^]*\\(HTTP ${stanje}\\)$`);
    const nedosegljiv = (kaj: string) => new RegExp(`^(?![^]*CONNECT)[^]*ni dosegljiv[^]*unreachable[^]*\\(${kaj}\\)$`);
    const zaprta = await streznik(t, "127.0.0.3", 0, () => undefined);
    const primeri = [
      [`http://ana:skrito@127.0.0.1:${await ne(400)}`, dovoli(400)],
      [`http://ana:skrito@127.0.0.1:${await ne(403)}`, dovoli(403)],
      [`http://ana:skrito@127.0.0.1:${await ne(405)}`, dovoli(405)],
      [`http://ana:skrito@127.0.0.1:${await ne(407)}`, /^(?![^]*CONNECT)[^]*uporabniško ime in geslo[^]*username and password[^]*\(HTTP 407\)$/],
      [`http://ana:skrito@127.0.0.1:${await ne(502)}`, nedosegljiv("HTTP 502")],
      [`http://ana:skrito@127.0.0.1:${await ne(504)}`, nedosegljiv("HTTP 504")],
      [`http://ana:skrito@127.0.0.4:${zaprta}`, nedosegljiv("ECONNREFUSED")],
      ["socks5://ana:skrito@127.0.0.1:1", /samo http:\/\/ in https:\/\/[^]*only http:\/\/ and https:\/\//],
      ["http://ana:skrito@:x", /samo http:\/\/ in https:\/\/[^]*only http:\/\/ and https:\/\//],
    ] as const;
    okolje(t, { HTTPS_PROXY: "" });
    for (const [naslov, vzorec] of primeri) {
      process.env.HTTPS_PROXY = naslov;
      const p = await posrednik(t, async (url) => preverjeno(url, "127.0.0.1"));
      assert.equal((await predor(p, `javna.test:${cilj.vrata}`)).stanje, 502, naslov);
      assert.match(p.razlog("javna.test") ?? "", vzorec);
      assert.doesNotMatch(p.razlog("javna.test")!, /skrito|ana/);
      assert.equal(p.razlog("druga.test"), undefined);
      process.env.NO_PROXY = "javna.test";
      (await predor(p, `javna.test:${cilj.vrata}`)).v.destroy();
      assert.equal(p.razlog("javna.test"), undefined, "po uspesni povezavi stari razlog ne velja vec");
      delete process.env.NO_PROXY;
    }
    assert.equal(cilj.obiski, primeri.length, "neposredno samo z NO_PROXY");
  });

  it("posrednik podjetja prek TLS je preverjen po svojem imenu; brez sheme velja http; male crke imajo prednost", async (t) => {
    const c = potrdila(t);
    const cilj = await odmev(t, "127.0.0.1", 0, "A");
    const varen = await posrednikPodjetja(t, { potrdilo: c.izdaj("localhost", { izdal: "koren", san: "DNS:localhost" }) });
    const p = await posrednik(t, async (url) => preverjeno(url, "127.0.0.1"));
    okolje(t, { HTTPS_PROXY: "http://127.0.0.1:1", https_proxy: `https://localhost:${varen.vrata}` });
    assert.equal((await predor(p, `javna.test:${cilj.vrata}`)).stanje, 502, "neznan koren posrednika podjetja");
    const koreni = tls.getCACertificates("default");
    tls.setDefaultCACertificates([...koreni, c.pem("koren")]);
    t.after(() => tls.setDefaultCACertificates(koreni));
    const a = await predor(p, `javna.test:${cilj.vrata}`);
    assert.equal(a.stanje, 200);
    await a.pocakaj(/A:/);
    a.v.destroy();
    assert.deepEqual(varen.imena, ["localhost"], "SNI je ime posrednika podjetja, ne cilja");
    const navaden = await posrednikPodjetja(t);
    process.env.https_proxy = `127.0.0.1:${navaden.vrata}`;
    (await predor(p, `javna.test:${cilj.vrata}`)).v.destroy();
    assert.equal(navaden.zahteve.length, 1);
  });

  it("vmesno potrdilo gre skozi HTTP_PROXY na preverjeni IP, branje potrdila strani skozi HTTPS_PROXY", async (t) => {
    const c = potrdila(t);
    c.izdaj("vmesno", { izdal: "koren", ca: true });
    let gostitelj = "";
    const aia = await streznik(t, "127.0.0.1", 0, (z, o) => {
      gostitelj = z.headers.host!;
      o.end(c.der("vmesno"));
    });
    const vrata = await stranTls(t, c.izdaj("list", { izdal: "vmesno", san: "DNS:javna.test", aia: [`http://izdajatelj.test:${aia}/a`] }));
    const [za, zaHttp] = [await posrednikPodjetja(t), await posrednikPodjetja(t)];
    okolje(t, { HTTPS_PROXY: `http://127.0.0.1:${za.vrata}`, HTTP_PROXY: `http://127.0.0.1:${zaHttp.vrata}` });
    const p = await posrednik(t, async (url, izPotrdila) => (izPotrdila || url.startsWith("https:") ? preverjeno(url, JAVNI) : { ok: false, razlog: "shema" }));
    const visi = new Promise<string>((r) => setTimeout(r, 3000, "neposredno na javni naslov").unref());
    assert.equal(await Promise.race([tlsSkozi(p, `javna.test:${vrata}`, [c.pem("koren")]), visi]), "UNABLE_TO_VERIFY_LEAF_SIGNATURE");
    assert.equal((await prek(p, `http://izdajatelj.test:${aia}/a`)).stanje, 200);
    assert.deepEqual(za.zahteve.map((z) => z.cilj), [`${JAVNI}:${vrata}`, `${JAVNI}:${vrata}`]);
    assert.deepEqual(zaHttp.zahteve.map((z) => z.cilj), [`${JAVNI}:${aia}`]);
    assert.equal(gostitelj, `izdajatelj.test:${aia}`);
  });

  it("posrednik podjetja, ki CONNECT dovoli samo na stran: vmesno potrdilo prenese z navadnim GET na preverjeni IP, sicer pove razlog", async (t) => {
    const c = potrdila(t);
    c.izdaj("vmesno", { izdal: "koren", ca: true });
    let glave: http.IncomingHttpHeaders = {};
    const aia = await streznik(t, "127.0.0.1", 0, (z, o) => {
      glave = z.headers;
      if (z.url === "/a?b=1") o.end(c.der("vmesno"));
      else o.writeHead(404).end();
    });
    const vrata = await stranTls(t, c.izdaj("list", { izdal: "vmesno", san: "DNS:javna.test", aia: [`http://izdajatelj.test:${aia}/a?b=1`, `http://izdajatelj.test:${aia}/ni`] }));
    const podjetje = await posrednikPodjetja(t, { stanje: (cilj) => (cilj.endsWith(`:${aia}`) ? 403 : 0) });
    const naslov = `http://ana:skrito@127.0.0.1:${podjetje.vrata}`;
    okolje(t, { HTTPS_PROXY: naslov, HTTP_PROXY: naslov });
    const p = await posrednik(t, async (url, izPotrdila) => (izPotrdila || url.startsWith("https:") ? preverjeno(url, "2606:4700::1111", JAVNI) : { ok: false, razlog: "shema" }));
    await tlsSkozi(p, `javna.test:${vrata}`, [c.pem("koren")]);
    podjetje.zahteve.length = 0;

    assert.deepEqual(await bajti(p, `http://izdajatelj.test:${aia}/a?b=1`), [200, c.der("vmesno")]);
    const prijava = `Basic ${Buffer.from("ana:skrito").toString("base64")}`;
    // imena posrednik podjetja za cilj ne dobi: razresil bi ga sam, lahko v notranje omrezje
    assert.deepEqual(podjetje.zahteve.slice(-2), [
      { cilj: `${JAVNI}:${aia}`, prijava },
      { cilj: `http://${JAVNI}:${aia}/a?b=1`, prijava, gostitelj: `izdajatelj.test:${aia}` },
    ]);
    assert.deepEqual(Object.keys(glave).sort(), ["connection", "host"], "prijava ostane pri posredniku podjetja");
    assert.equal(p.razlog("javna.test"), undefined);

    assert.equal((await prek(p, `http://izdajatelj.test:${aia}/ni`)).stanje, 403);
    assert.match(p.razlog("javna.test") ?? "", /vmesnega potrdila[^]*HTTP_PROXY[^]*intermediate certificate[^]*HTTP_PROXY/);
    assert.doesNotMatch(p.razlog("javna.test")!, /skrito/);
    assert.equal(p.razlog("izdajatelj.test"), undefined, "razlog isce odpri() pri gostitelju strani");

    process.env.NO_PROXY = "izdajatelj.test";
    const q = await posrednik(t, async (url, izPotrdila) => (izPotrdila ? preverjeno(url, "127.0.0.1") : url.startsWith("https:") ? preverjeno(url, JAVNI) : { ok: false, razlog: "shema" }));
    await tlsSkozi(q, `javna.test:${vrata}`, [c.pem("koren")]);
    assert.equal((await prek(q, `http://izdajatelj.test:${aia}/ni`)).stanje, 403);
    assert.equal(q.razlog("javna.test"), undefined, "brez posrednika podjetja ta razlog ne velja");
    delete process.env.NO_PROXY;
  });

  it("CONNECT za vmesno potrdilo, ki ga prekine zapri() ali rok, ni zavrnitev: novega poskusa z GET ni", async (t) => {
    const c = potrdila(t);
    c.izdaj("vmesno", { izdal: "koren", ca: true });
    const vrata = await stranTls(t, c.izdaj("list", { izdal: "vmesno", san: "DNS:javna.test", aia: ["http://izdajatelj.test/a"] }));
    let povezav = 0;
    const nem = net.createServer((v) => void (povezav += 1, v.on("error", () => undefined).resume())).listen(0, "127.0.0.1");
    await once(nem, "listening");
    t.after(() => nem.close());
    okolje(t, { HTTP_PROXY: `http://127.0.0.1:${(nem.address() as net.AddressInfo).port}` });
    for (const prekine of ["zapri", "rok"]) {
      const p = await posrednik(t, async (url, izPotrdila) => (izPotrdila || url.startsWith("https:") ? preverjeno(url, "127.0.0.1") : { ok: false, razlog: "shema" }), prekine === "rok" ? 1000 : undefined);
      await tlsSkozi(p, `javna.test:${vrata}`, [c.pem("koren")]);
      povezav = 0;
      const prispela = once(nem, "connection");
      const zahteva = prek(p, "http://izdajatelj.test/a").catch(() => undefined);
      await prispela;
      if (prekine === "zapri") await p.zapri();
      await zahteva;
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(povezav, 1, prekine);
    }
  });

  it("NO_PROXY: vnos brez imena ne izvzame nicesar, IPv6 velja z oklepaji in brez, koncna pika ne steje", (t) => {
    okolje(t, { HTTPS_PROXY: "http://podjetje.test:3128", NO_PROXY: "" });
    const izvzet = (vnos: string, url: string) => {
      process.env.NO_PROXY = vnos;
      return posrednikModul.posrednikPodjetja(new URL(url)) === "";
    };
    const primeri: [string, string, boolean][] = [
      ["*", "https://a.test/", true],
      [".", "https://a.test/", false],
      ["*.", "https://a.test/", false],
      [":443", "https://a.test/", false],
      ["[]", "https://a.test/", false],
      [", ,", "https://a.test/", false],
      [".", "https://a.test./", false],
      [".", "https://a.test../", false],
      ["::1", "https://[::1]/", true],
      ["[::1]", "https://[::1]/", true],
      ["[::1]:443", "https://[::1]/", true],
      ["[::1]:8443", "https://[::1]/", false],
      ["2001:db8::5", "https://[2001:db8::5]/", true],
      ["2001:DB8:0:0::5", "https://[2001:db8::5]/", true],
      ["[2001:0db8::0005]", "https://[2001:db8::5]/", true],
      ["2001:db8::5", "https://[2001:db8::]:5/", false],
      ["2001:db8::5", "https://[2001:db8::6]/", false],
      ["a.test.", "https://a.test/", true],
      ["a.test", "https://a.test./", true],
      [".a.test.:443", "https://b.a.test./", true],
      ["a.test:444", "https://a.test./", false],
      ["10.0.0.5", "https://10.0.0.5/", true],
    ];
    for (const [vnos, url, pricakovano] of primeri) assert.equal(izvzet(vnos, url), pricakovano, `NO_PROXY=${vnos} ${url}`);
  });
});
