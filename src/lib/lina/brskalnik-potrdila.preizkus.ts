/** Lazna veriga potrdil, stran https in posrednik podjetja za preizkuse izoliranega brskalnika (brskalnik-posrednik.test.ts, brskalnik-chromium.test.ts). */
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import type tls from "node:tls";

/** Preizkusna veriga (openssl): izdaj("vmesno", { izdal: "koren", ca: true, aia: [...] }). Koren nastane sam. */
export function potrdila(t: TestContext) {
  const mapa = mkdtempSync(path.join(tmpdir(), "lina-aia-"));
  t.after(() => rmSync(mapa, { recursive: true, force: true }));
  const ssl = (...a: string[]) => execFileSync("openssl", a, { cwd: mapa, stdio: ["ignore", "ignore", "pipe"] });
  const kljuc = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"];
  const CA = "basicConstraints=critical,CA:TRUE";
  ssl("req", "-x509", ...kljuc, "-keyout", "koren.key", "-out", "koren.pem", "-days", "2", "-subj", "/CN=Koren", "-addext", CA);
  let stevilka = 1;
  return {
    pem: (ime: string) => readFileSync(path.join(mapa, `${ime}.pem`), "utf8"),
    der: (ime: string) => new Uint8Array(Buffer.from(readFileSync(path.join(mapa, `${ime}.pem`), "utf8").replace(/-----.*-----|\s/g, ""), "base64")),
    p7c(ime: string) {
      ssl("crl2pkcs7", "-nocrl", "-certfile", `${ime}.pem`, "-outform", "DER", "-out", "z.p7c");
      return readFileSync(path.join(mapa, "z.p7c"));
    },
    izdaj(ime: string, o: { izdal: string; ca?: boolean; san?: string; aia?: string[] }) {
      const razsiritve = [o.ca ? CA : "basicConstraints=CA:FALSE", o.san ? `subjectAltName=${o.san}` : "", o.aia?.length ? `authorityInfoAccess=${o.aia.map((u) => `caIssuers;URI:${u}`).join(",")}` : ""];
      writeFileSync(path.join(mapa, `${ime}.ext`), razsiritve.filter(Boolean).join("\n"));
      ssl("req", ...kljuc, "-keyout", `${ime}.key`, "-out", `${ime}.csr`, "-subj", `/CN=${ime}`);
      ssl("x509", "-req", "-in", `${ime}.csr`, "-CA", `${o.izdal}.pem`, "-CAkey", `${o.izdal}.key`, "-set_serial", String(++stevilka), "-days", "2", "-extfile", `${ime}.ext`, "-out", `${ime}.pem`);
      return { cert: readFileSync(path.join(mapa, `${ime}.pem`), "utf8"), key: readFileSync(path.join(mapa, `${ime}.key`), "utf8") };
    },
  };
}

/** Stran https, ki poslje samo svoje potrdilo, brez vmesnega. */
export async function stranTls(t: TestContext, potrdilo: { cert: string; key: string }) {
  const s = https.createServer(potrdilo, (_z, o) => o.end("vsebina"));
  s.on("tlsClientError", () => undefined);
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return (s.address() as net.AddressInfo).port;
}

/**
 * Posrednik podjetja: belezi zahteve (CONNECT in navaden GET). stanje(cilj) != 0 je koda, s katero CONNECT ali, pri dovoliGet: false, tudi
 * GET zavrne. Za preizkus je vsak »javni« cilj na 127.0.0.1.
 */
export async function posrednikPodjetja(t: TestContext, o: { stanje?: (cilj: string) => number; dovoliGet?: boolean; potrdilo?: { cert: string; key: string } } = {}) {
  const zahteve: { cilj: string; prijava?: string; gostitelj?: string }[] = [];
  const imena: unknown[] = [];
  const s = o.potrdilo ? https.createServer(o.potrdilo) : http.createServer();
  s.on("connect", (z: http.IncomingMessage, v: net.Socket) => {
    imena.push((v as tls.TLSSocket).servername);
    zahteve.push({ cilj: z.url!, prijava: z.headers["proxy-authorization"] });
    v.on("error", () => undefined);
    const stanje = o.stanje?.(z.url!);
    if (stanje) return v.end(`HTTP/1.1 ${stanje} Ne\r\nContent-Length: 0\r\n\r\n`);
    const n = net.connect(Number(new URL(`http://${z.url}`).port || 80), "127.0.0.1", () => {
      v.write("HTTP/1.1 200 OK\r\n\r\n");
      n.pipe(v).pipe(n);
    });
    n.on("error", () => v.destroy());
    v.on("close", () => n.destroy());
  });
  s.on("request", (z: http.IncomingMessage, odgovor: http.ServerResponse) => {
    zahteve.push({ cilj: z.url!, prijava: z.headers["proxy-authorization"], gostitelj: z.headers.host });
    if (o.dovoliGet === false) return odgovor.writeHead(403).end();
    const { port, pathname, search } = new URL(z.url!);
    http.get({ host: "127.0.0.1", port, path: pathname + search, agent: false, headers: { host: z.headers.host } }, (r) => r.pipe(odgovor.writeHead(r.statusCode!)))
      .on("error", () => odgovor.destroy());
  });
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return { zahteve, imena, vrata: (s.address() as net.AddressInfo).port };
}
