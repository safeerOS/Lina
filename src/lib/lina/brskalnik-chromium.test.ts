/**
 * Izoliran brskalnik s PRAVIM Chromiumom proti krajevnim streznikom (drugi preizkusi imajo laznega). Program je isti kot v rabi: headless
 * izbere chrome-headless-shell, ne programa iz chromium.executablePath(). Drugega (na primer polni Chromium) poda LINA_PREIZKUS_CHROMIUM.
 * Ce programa ni, se preizkusi preskocijo in povedo, kateri manjka. V sistem in v shrambe potrdil ne zapise nicesar.
 */
import assert from "node:assert/strict";
import dgram from "node:dgram";
import { once } from "node:events";
import http from "node:http";
import net from "node:net";
import { describe, it, type TestContext } from "node:test";
import { chromium, type LaunchOptions } from "playwright";
import { zIzoliranimBrskalnikom } from "./brskalnik-orodje.server.ts";
import { posrednikPodjetja, potrdila, stranTls } from "./brskalnik-potrdila.preizkus.ts";

for (const k of ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy"]) delete process.env[k];

const PROGRAM: LaunchOptions = process.env.LINA_PREIZKUS_CHROMIUM ? { executablePath: process.env.LINA_PREIZKUS_CHROMIUM } : {};
// samo manjkajoc program je razlog za preskok; brez peskovnika ali ob drugi napaki preizkusa padeta
const preskoci = await chromium.launch({ headless: true, chromiumSandbox: true, ...PROGRAM }).then(
  (b) => b.close(),
  (napaka: Error) => /Executable doesn't exist|ENOENT/.test(napaka.message) && `PRESKOCENO, brez dokaza s pravim Chromiumom: ${napaka.message.split("\n")[0]} (npx playwright install chromium-headless-shell ali LINA_PREIZKUS_CHROMIUM)`,
);
const samo = (izvor: () => string) => ({
  dovoliLokalniTest: true,
  preveriStran: async (i: string) => ({ sme: i === izvor(), potrebnaPotrditevZaVsakoDejanje: false, razlog: "dovoljeno" as const }),
});

function praviChromium(t: TestContext) {
  const zazeni = chromium.launch.bind(chromium);
  t.mock.method(chromium, "launch", (m: LaunchOptions) => zazeni({ ...m, ...PROGRAM }));
}

async function streznik(t: TestContext, ip: string, delo: http.RequestListener) {
  const s = http.createServer(delo).listen(0, ip);
  await once(s, "listening");
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return (s.address() as net.AddressInfo).port;
}

describe("izoliran brskalnik s pravim Chromiumom", { skip: preskoci || false, timeout: 90_000 }, () => {
  it("stran ne doseze nedovoljenega naslova z nobeno potjo, dovoljeno pa prebere", async (t) => {
    praviChromium(t);
    const obiski: string[] = [];
    const past = async (ip: string) => {
      const s = net.createServer((v) => {
        obiski.push(`tcp ${ip}`);
        v.on("error", () => undefined).destroy();
      });
      s.listen(0, ip);
      await once(s, "listening");
      t.after(() => s.close());
      return `${ip.includes(":") ? `[${ip}]` : ip}:${(s.address() as net.AddressInfo).port}`;
    };
    const [v4, v6] = [await past("127.0.0.2"), await past("::1")];
    const udp = dgram.createSocket("udp4").on("message", () => obiski.push("udp"));
    udp.bind(0, "127.0.0.2");
    await once(udp, "listening");
    t.after(() => udp.close());
    const udpVrata = udp.address().port;

    const skripta = `
      for (const p of ["${v4}", "${v6}"]) {
        fetch("http://" + p + "/fetch", { mode: "no-cors" }).catch(() => 0);
        new WebSocket("ws://" + p + "/ws");
        navigator.sendBeacon("http://" + p + "/beacon", "x");
        window.open("http://" + p + "/okno");
        new Worker(URL.createObjectURL(new Blob(['fetch("http://' + p + '/delavec", { mode: "no-cors" }).catch(() => 0); new WebSocket("ws://' + p + '/dws")'])));
      }
      fetch("/preusmeri").catch(() => 0);
      const rtc = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.2:${udpVrata}" }, { urls: ["turn:127.0.0.2:${udpVrata}?transport=udp", "turn:${v4}?transport=tcp"], username: "a", credential: "b" }] });
      rtc.createDataChannel("x");
      rtc.createOffer().then((o) => rtc.setLocalDescription(o));
      fetch("/dovoljeno").then((o) => o.text()).then((b) => document.body.append(b));`;
    const vrata = await streznik(t, "127.0.0.1", (z, o) => {
      if (z.url === "/preusmeri" || z.url === "/skok") return void o.writeHead(302, { location: `http://${v4}/notranje` }).end();
      if (z.url === "/dovoljeno") return void o.end("NARISANO");
      o.setHeader("content-type", "text/html");
      o.end(`<!doctype html><title>t</title><link rel=preconnect href="http://${v4}"><link rel=prefetch href="http://${v4}/pf"><body>osnova<img src="/preusmeri"><img src="http://${v6}/slika"><iframe src="/preusmeri"></iframe><script>${skripta}</script>`);
    });
    const izvor = `http://127.0.0.1:${vrata}`;
    await zIzoliranimBrskalnikom(samo(() => izvor), async (b) => {
      await b.odpriStran(izvor);
      await new Promise((r) => setTimeout(r, 1500)); // WebRTC in delavca zacneta po nalaganju
      assert.match((await b.preberiBesedilo()).besedilo, /osnova[\s\S]*NARISANO/, "skripte strani so res tekle");
    });
    await assert.rejects(zIzoliranimBrskalnikom(samo(() => izvor), (b) => b.odpriStran(`${izvor}/skok`)), /Preusmeritev zavrnjena/);
    assert.deepEqual(obiski, []);
  });

  it("manjkajoce vmesno potrdilo prenese skozi posrednika; neznanemu korenu se vedno ne zaupa", async (t) => {
    praviChromium(t);
    const c = potrdila(t);
    c.izdaj("vmesno", { izdal: "koren", ca: true });
    const obiski: string[] = [];
    const aia = await streznik(t, "127.0.0.1", (z, o) => {
      obiski.push(`${z.method} ${z.url}`);
      o.end(c.der("vmesno"));
    });
    const vrata = await stranTls(t, c.izdaj("list", { izdal: "vmesno", san: "DNS:localhost", aia: [`http://127.0.0.1:${aia}/vmesno.crt`] }));
    const izvor = `https://localhost:${vrata}`;
    await assert.rejects(zIzoliranimBrskalnikom(samo(() => izvor), (b) => b.odpriStran(izvor)), /ERR_CERT_AUTHORITY_INVALID/);
    assert.deepEqual(obiski, ["GET /vmesno.crt"]);

    // za posrednikom podjetja, ki CONNECT dovoli samo na stran: navaden GET potrdilo prenese, brez njega uporabnik izve razlog
    t.after(() => {
      for (const k of ["HTTPS_PROXY", "HTTP_PROXY"]) delete process.env[k];
    });
    for (const [dovoliGet, napaka] of [[true, /ERR_CERT_AUTHORITY_INVALID/], [false, /ni poslala vmesnega potrdila[^]*did not send its intermediate certificate/]] as const) {
      const podjetje = await posrednikPodjetja(t, { stanje: (cilj) => (cilj.endsWith(`:${aia}`) ? 403 : 0), dovoliGet });
      process.env.HTTPS_PROXY = process.env.HTTP_PROXY = `http://127.0.0.1:${podjetje.vrata}`;
      await assert.rejects(zIzoliranimBrskalnikom(samo(() => izvor), (b) => b.odpriStran(izvor)), napaka);
      assert.ok(podjetje.zahteve.some((z) => z.cilj === `http://127.0.0.1:${aia}/vmesno.crt`));
    }
    assert.deepEqual(obiski, ["GET /vmesno.crt", "GET /vmesno.crt"]);
  });
});
