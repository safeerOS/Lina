/**
 * Krajevni posrednik HTTP za izoliran brskalnik (brskalnik-orodje.server.ts): edina pot Chromiuma v omrezje.
 * page.route vidi samo prvi naslov verige preusmeritev in nobenega WebSocketa, Chromium pa bi DNS razresil se enkrat (rebinding). Zato
 * vsaka zahteva in vsak CONNECT tu preideta isto preverbo, povezava pa gre na IP iz TE preverbe. TLS ostane od konca do konca.
 * Poslusa samo na 127.0.0.1, zahteva nakljucno poverilnico in naslovov ne zapisuje nikamor.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";
import net from "node:net";
import { pipeline } from "node:stream";
import type { IzidPreverbeUrl } from "./brskalnik-orodje.server.ts";

export const POSREDNIK_NAJVEC_POVEZAV = 64;
export const POSREDNIK_MIROVANJE_MS = 30_000;

export type PosrednikBrskalnika = { naslov: string; uporabnik: string; geslo: string; zapri(): Promise<void> };

/**
 * Povezava samo na IP-je iz preverbe: lookup vrne preverjene naslove, sistemskega DNS ne vprasa vec. Gostitelj je stalno ime, ker bi
 * net.connect pri naslovu IP lookup preskocil in sel na naslov iz zahteve.
 */
function kam(po: { url: URL; ips: string[] }, privzetaVrata: number) {
  const naslovi = po.ips.map((address) => ({ address, family: net.isIP(address) }));
  const lookup: net.LookupFunction = (_gostitelj, moznosti, vrni) =>
    moznosti.all ? vrni(null, naslovi) : vrni(null, naslovi[0].address, naslovi[0].family);
  return { host: "preverjen-cilj", port: Number(po.url.port) || privzetaVrata, lookup };
}

export async function zazeniPosrednika(
  preveri: (url: string) => Promise<IzidPreverbeUrl>,
  mirovanjeMs = POSREDNIK_MIROVANJE_MS,
): Promise<PosrednikBrskalnika> {
  const uporabnik = "lina";
  const geslo = randomBytes(32).toString("hex");
  const pricakovano = Buffer.from(`Basic ${Buffer.from(`${uporabnik}:${geslo}`).toString("base64")}`);
  const prijavljen = (zahteva: http.IncomingMessage) => {
    const dano = Buffer.from(zahteva.headers["proxy-authorization"] ?? "");
    return dano.length === pricakovano.length && timingSafeEqual(dano, pricakovano);
  };
  const IZZIV = 'Basic realm="Lina"';

  // Navaden http: v rabi preverba dovoli samo https, zato pride do cilja le krajevni preizkusni streznik.
  async function posreduj(zahteva: http.IncomingMessage, odgovor: http.ServerResponse): Promise<void> {
    if (!prijavljen(zahteva)) {
      odgovor.writeHead(407, { "proxy-authenticate": IZZIV }).end();
      return;
    }
    const po = await preveri(zahteva.url ?? "");
    if (!po.ok || po.url.protocol !== "http:") {
      odgovor.writeHead(403).end();
      return;
    }
    if (odgovor.destroyed) return;
    const headers: http.OutgoingHttpHeaders = { ...zahteva.headers, host: po.url.host };
    for (const glava of ["proxy-authorization", "proxy-connection", "connection"]) delete headers[glava];
    // agent: false, da povezave ne deli z drugimi deli Line (ti cilja niso preverili tukaj)
    const naprej = http.request({
      ...kam(po, 80),
      method: zahteva.method,
      path: po.url.pathname + po.url.search,
      headers,
      agent: false,
      timeout: mirovanjeMs,
    });
    naprej.on("timeout", () => naprej.destroy());
    naprej.on("error", () => (odgovor.headersSent ? odgovor.destroy() : odgovor.writeHead(502).end()));
    naprej.on("response", (o) => {
      try {
        odgovor.writeHead(o.statusCode ?? 502, o.headers);
        pipeline(o, odgovor, () => undefined);
      } catch {
        naprej.destroy(); // neveljavna glava ali stanje tujega streznika ne sme podreti Line
        odgovor.destroy();
      }
    });
    odgovor.once("close", () => naprej.destroy());
    pipeline(zahteva, naprej, () => undefined);
  }

  async function predor(zahteva: http.IncomingMessage, odjemalec: net.Socket, zacetek: Buffer): Promise<void> {
    odjemalec.on("error", () => odjemalec.destroy());
    odjemalec.setTimeout(mirovanjeMs, () => odjemalec.destroy());
    const zavrni = (stanje: string) => {
      odjemalec.write(`HTTP/1.1 ${stanje}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
      odjemalec.destroySoon();
    };
    if (!prijavljen(zahteva)) return zavrni(`407 Proxy Authentication Required\r\nProxy-Authenticate: ${IZZIV}`);
    const po = await preveri(`https://${zahteva.url}`);
    if (!po.ok) return zavrni("403 Forbidden");
    if (odjemalec.destroyed) return;
    const naprej = net.connect(kam(po, 443));
    const niPovezave = () => zavrni("502 Bad Gateway");
    naprej.on("error", () => naprej.destroy());
    naprej.setTimeout(mirovanjeMs, () => naprej.destroy());
    naprej.once("close", niPovezave);
    odjemalec.once("close", () => naprej.destroy());
    naprej.once("connect", () => {
      naprej.off("close", niPovezave);
      odjemalec.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      naprej.write(zacetek);
      pipeline(odjemalec, naprej, () => undefined);
      pipeline(naprej, odjemalec, () => undefined);
    });
  }

  const streznik = http.createServer((zahteva, odgovor) => {
    posreduj(zahteva, odgovor).catch(() => odgovor.destroy());
  });
  streznik.on("connect", (zahteva, vticnica, zacetek) => {
    predor(zahteva, vticnica as net.Socket, zacetek).catch(() => vticnica.destroy());
  });
  streznik.maxConnections = POSREDNIK_NAJVEC_POVEZAV;
  streznik.timeout = mirovanjeMs;
  // closeAllConnections predorov CONNECT ne pozna, zato jih vodimo sami
  const vticnice = new Set<net.Socket>();
  streznik.on("connection", (v) => {
    vticnice.add(v);
    v.once("close", () => vticnice.delete(v));
  });
  await new Promise<void>((resolve, reject) => {
    streznik.once("error", reject).listen(0, "127.0.0.1", resolve);
  });

  return {
    naslov: `http://127.0.0.1:${(streznik.address() as net.AddressInfo).port}`,
    uporabnik,
    geslo,
    async zapri() {
      const konec = new Promise<void>((resolve) => streznik.close(() => resolve()));
      for (const v of vticnice) v.destroy();
      await konec;
    },
  };
}
