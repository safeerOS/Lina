/**
 * Krajevni posrednik HTTP za izoliran brskalnik (brskalnik-orodje.server.ts): edina pot Chromiuma v omrezje.
 * page.route vidi samo prvi naslov verige preusmeritev in nobenega WebSocketa, Chromium pa bi DNS razresil se enkrat (rebinding). Zato
 * vsaka zahteva in vsak CONNECT tu preideta isto preverbo, povezava pa gre na IP iz TE preverbe. TLS ostane od konca do konca.
 * Edina izjema od seznama strani je vmesno potrdilo (AIA, izdajatelj spodaj); njegov naslov gre skozi isto preverbo naslova IP.
 * Ce okolje doloca posrednika podjetja, gredo povezave skozi njega. Poslusa samo na 127.0.0.1, zahteva nakljucno poverilnico in
 * naslovov ne zapisuje nikamor.
 */
import { randomBytes, timingSafeEqual, X509Certificate } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { pipeline } from "node:stream";
import tls from "node:tls";
import { vObehJezikih, type Beseda } from "./besedila.ts";
import type { IzidPreverbeUrl } from "./brskalnik-orodje.server.ts";

export const POSREDNIK_NAJVEC_POVEZAV = 64;
export const POSREDNIK_MIROVANJE_MS = 30_000;
/** Skupni rok za vmesno potrdilo: branje potrdil strani, DNS, povezava in prenos. Chromium caka nanj 15 s. */
export const POSREDNIK_ROK_POTRDILA_MS = 12_000;
export const POSREDNIK_NAJVEC_POTRDILO = 64 * 1024;
/** Naslovi izdajateljev na stran in koraki verige: prave verige imajo enega ali dva, vec jih navede samo stran, ki preizkusa meje. */
export const POSREDNIK_NAJVEC_IZDAJATELJEV = 16;
const NAJVEC_KORAKOV_VERIGE = 4;

export type PosrednikBrskalnika = {
  naslov: string;
  uporabnik: string;
  geslo: string;
  /** Zakaj posrednik podjetja ni vzpostavil povezave s tem gostiteljem; Chromium pove samo, da predora ni. */
  razlog(gostitelj: string): string | undefined;
  zapri(): Promise<void>;
};

type Cilj = { url: URL; ips: string[] };

const brezOklepajev = (gostitelj: string) => gostitelj.replace(/^\[|\]$/g, "");
/** Naslov IP v SNI ni dovoljen (RFC 6066). */
const sni = (gostitelj: string) => (net.isIP(gostitelj) ? "" : gostitelj);

/**
 * Posrednik podjetja za ta naslov iz okolja (HTTPS_PROXY, HTTP_PROXY, NO_PROXY; male crke imajo prednost) ali prazen niz.
 * NO_PROXY: *, ime (velja tudi za poddomene) ali IPv6 (z oklepaji ali brez) in po zelji :vrata. Vnos brez imena ne izvzame nicesar.
 * Obsegov CIDR ne bere: zasebnih ciljev preverba tako ne prepusti.
 */
export function posrednikPodjetja(cilj: URL): string {
  const beri = (ime: string) => (process.env[ime.toLowerCase()] || process.env[ime] || "").trim();
  const varno = cilj.protocol === "https:";
  const gostitelj = brezOklepajev(cilj.hostname).replace(/\.$/, "");
  const vrata = cilj.port || (varno ? "443" : "80");
  const izvzet = beri("NO_PROXY").toLowerCase().split(/[\s,]+/).filter(Boolean).some((vnos) => {
    if (vnos === "*") return true;
    const [, v6, golo, samoVrata] = net.isIPv6(vnos) ? ["", vnos] : /^(?:\[(.+)\]|\*?\.?(.*?)\.?)(?::(\d+))?$/.exec(vnos)!;
    const ime = v6 && URL.canParse(`http://[${v6}]`) ? brezOklepajev(new URL(`http://[${v6}]`).hostname) : golo;
    return Boolean(ime) && (!samoVrata || samoVrata === vrata) && (gostitelj === ime || gostitelj.endsWith(`.${ime}`));
  });
  return izvzet ? "" : beri(varno ? "HTTPS_PROXY" : "HTTP_PROXY");
}

class NapakaPosrednikaPodjetja extends Error {
  constructor(kljuc: Beseda, podrobnost: string | number = "") {
    super(vObehJezikih(kljuc) + (podrobnost && ` (${podrobnost})`));
  }
}

/** Geslo posrednika podjetja z golim znakom % ni veljavno zakodirano; takrat velja, kot je zapisano. */
function odkodiraj(niz: string): string {
  try {
    return decodeURIComponent(niz);
  } catch {
    return niz;
  }
}

/**
 * Glave, ki veljajo samo za eno povezavo (RFC 9110, 7.6.1), in tiste, ki jih nasteje Connection. Content-Length ostane vedno: brez njega
 * bi bilo telo zahteve brez meje in bi ga cilj bral kot naslednjo zahtevo.
 */
function brezGlavPovezave(glave: http.IncomingHttpHeaders): http.OutgoingHttpHeaders {
  const odvec = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"];
  odvec.push(...(glave.connection ?? "").toLowerCase().split(/[\s,]+/));
  return Object.fromEntries(Object.entries(glave).filter(([ime]) => ime === "content-length" || !odvec.includes(ime)));
}

/**
 * Zbirka potrdil PKCS#7 v DER (.p7c): druga oblika, ki jo dovoli RFC 5280 (4.2.2.1). Node je ne razcleni, zato samo ovoj: zaporedje, ki je
 * dolgo natanko toliko kot telo, in takoj za glavo oznaka signedData.
 */
function jeZbirkaPotrdil(telo: Buffer): boolean {
  const bajtov = telo[1] & 0x7f; // dolzina je v naslednjih bajtih; krajsa od 128 bajtov zbirka s potrdilom ne more biti
  if (telo[0] !== 0x30 || !(telo[1] & 0x80) || bajtov < 1 || bajtov > 3) return false;
  const oznaka = Buffer.from("06092a864886f70d010702", "hex");
  return 2 + bajtov + telo.readUIntBE(2, bajtov) === telo.length && telo.subarray(2 + bajtov).indexOf(oznaka) === 0;
}

/**
 * Povezava samo na IP-je iz preverbe: lookup vrne preverjene naslove, sistemskega DNS ne vprasa vec. Gostitelj je stalno ime, ker bi
 * net.connect pri naslovu IP lookup preskocil in sel na naslov iz zahteve.
 */
function kam(po: Cilj, privzetaVrata: number) {
  const naslovi = po.ips.map((address) => ({ address, family: net.isIP(address) }));
  const lookup: net.LookupFunction = (_gostitelj, moznosti, vrni) =>
    moznosti.all ? vrni(null, naslovi) : vrni(null, naslovi[0].address, naslovi[0].family);
  return { host: "preverjen-cilj", port: Number(po.url.port) || privzetaVrata, lookup };
}

export async function zazeniPosrednika(
  /** izPotrdila: naslov izdajatelja iz potrdila strani (AIA) namesto strani. */
  preveri: (url: string, izPotrdila?: boolean) => Promise<IzidPreverbeUrl>,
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
  // vhodna zveza caka dlje od odhodne: sicer bi ob molku cilja potekla prva in brskalnik ne bi dobil ne 502 ne razloga
  const rokOdjemalcaMs = 2 * mirovanjeMs;
  const rokPotrdilaMs = Math.min(POSREDNIK_ROK_POTRDILA_MS, mirovanjeMs);
  // closeAllConnections predorov CONNECT in odhodnih povezav ne pozna, zato jih vodimo sami
  const vticnice = new Set<net.Socket>();
  const razlogi = new Map<string, string>();

  /** Odhodna vticnica: zapre jo mirovanje, zapri() ali preklic klicatelja. */
  function vodi(v: net.Socket, preklic: AbortSignal): void {
    const zapri = () => v.destroy();
    vticnice.add(v);
    preklic.addEventListener("abort", zapri, { once: true });
    v.setTimeout(mirovanjeMs, zapri).on("error", zapri).once("close", () => {
      vticnice.delete(v);
      preklic.removeEventListener("abort", zapri);
    });
  }

  /**
   * Zahteva posredniku podjetja. Cilj je vedno preverjeni IP, ne ime: ime bi posrednik razresil sam in lahko prisel v notranje omrezje,
   * ki ga Lina ni videla. Prijava gre samo posredniku podjetja, nikoli cilju.
   */
  function zahtevajPriPodjetju(podjetje: string, metoda: "CONNECT" | "GET", po: Cilj, privzetaVrata: number, preklic: AbortSignal): http.ClientRequest {
    const naslov = /^[a-z][a-z\d+.-]*:\/\//i.test(podjetje) ? podjetje : `http://${podjetje}`;
    const p = URL.canParse(naslov) ? new URL(naslov) : null;
    if (p?.protocol !== "http:" && p?.protocol !== "https:") throw new NapakaPosrednikaPodjetja("brskalnikPodjetjeNapacen");
    const ip = po.ips.find((x) => net.isIPv4(x)) ?? po.ips[0];
    const cilj = `${net.isIPv6(ip) ? `[${ip}]` : ip}:${po.url.port || privzetaVrata}`;
    const gostitelj = brezOklepajev(p.hostname);
    const prijava = Buffer.from(`${odkodiraj(p.username)}:${odkodiraj(p.password)}`).toString("base64");
    const z = (p.protocol === "https:" ? https : http).request({
      host: gostitelj,
      servername: sni(gostitelj),
      port: p.port || undefined,
      method: metoda,
      path: metoda === "CONNECT" ? cilj : `http://${cilj}${po.url.pathname}${po.url.search}`,
      agent: false,
      headers: { host: metoda === "CONNECT" ? cilj : po.url.host, ...(p.username ? { "proxy-authorization": `Basic ${prijava}` } : {}) },
    });
    return z.once("socket", (v) => vodi(v, preklic));
  }

  /** Vticnica do preverjenega naslova, neposredno ali skozi predor posrednika podjetja. */
  function povezi(po: Cilj, privzetaVrata: number, preklic: AbortSignal): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
      if (!streznik.listening) throw new Error("Posrednik je zaprt.");
      preklic.throwIfAborted();
      const podjetje = posrednikPodjetja(po.url);
      if (!podjetje) {
        const v = net.connect(kam(po, privzetaVrata));
        vodi(v, preklic);
        v.once("connect", () => resolve(v)).once("close", () => reject(new Error("Ni povezave.")));
        return;
      }
      const z = zahtevajPriPodjetju(podjetje, "CONNECT", po, privzetaVrata, preklic);
      z.once("connect", (o, v, ostanek) => {
        const stanje = o.statusCode ?? 0;
        if (stanje !== 200) {
          v.destroy();
          const kljuc = stanje === 407 ? "brskalnikPodjetjePrijava" : [400, 403, 405].includes(stanje) ? "brskalnikPodjetjeZavrnil" : "brskalnikPodjetjeNedosegljiv";
          return reject(new NapakaPosrednikaPodjetja(kljuc, `HTTP ${stanje}`));
        }
        if (ostanek.length) v.unshift(ostanek);
        resolve(v as net.Socket);
      });
      z.once("error", (napaka: NodeJS.ErrnoException) => reject(new NapakaPosrednikaPodjetja("brskalnikPodjetjeNedosegljiv", napaka.code)));
      z.end();
    });
  }

  /** Strani, do katerih je predor ze stekel, in naslovi izdajateljev iz njihovih potrdil (stran, ki je naslov navedla, in korak verige). */
  const strani = new Map<string, { po: Cilj; branje?: Promise<void> }>();
  const izdajatelji = new Map<string, { stran: string; korak: number }>();
  const dodajIzdajatelje = (potrdilo: X509Certificate, stran: string, korak: number) => {
    if (korak > NAJVEC_KORAKOV_VERIGE) return;
    const navedenih = () => [...izdajatelji.values()].filter((x) => x.stran === stran).length;
    for (const u of potrdilo.toLegacyObject().infoAccess?.["CA Issuers - URI"] ?? []) {
      if (navedenih() >= POSREDNIK_NAJVEC_IZDAJATELJEV) return;
      const url = URL.canParse(u) ? new URL(u).href : "";
      if (url && !izdajatelji.has(url)) izdajatelji.set(url, { stran, korak });
    }
  };

  /**
   * Iz potrdila strani prebere samo naslove izdajateljev. rejectUnauthorized: false, ker je veriga nepopolna prav takrat, ko jih rabimo:
   * tu se o zaupanju ne odloca in na povezavo ne gre noben podatek; potrdilo strani preveri Chromium po svojih korenih.
   */
  async function preberiIzdajatelje(po: Cilj): Promise<void> {
    const rok = AbortSignal.timeout(rokPotrdilaMs / 2); // stran, ki molci, za prenos pusti polovico skupnega roka
    const vticnica = await povezi(po, 443, rok);
    const v = tls.connect({ socket: vticnica, servername: sni(brezOklepajev(po.url.hostname)), rejectUnauthorized: false });
    v.on("error", () => undefined);
    try {
      await once(v, "secureConnect", { signal: rok });
      let p = v.getPeerX509Certificate();
      for (let i = 0; p && i < NAJVEC_KORAKOV_VERIGE; i++, p = p.issuerCertificate) dodajIzdajatelje(p, po.url.hostname, 1);
    } finally {
      v.destroy();
    }
  }

  /** Telo odgovora 200 do dovoljene velikosti; preusmeritvam ne sledi. Rok prekine vticnico (vodi), z njo pa odgovor. */
  async function telo(z: http.ClientRequest): Promise<Buffer> {
    z.on("error", () => undefined).end();
    const [o] = (await once(z, "response")) as [http.IncomingMessage];
    const kosi: Buffer[] = [];
    let dolzina = 0;
    if (o.statusCode !== 200) throw new Error("Ni potrdila.");
    for await (const kos of o as AsyncIterable<Buffer>) {
      dolzina += kos.length;
      if (dolzina > POSREDNIK_NAJVEC_POTRDILO) throw new Error("Potrdilo je predolgo.");
      kosi.push(kos);
    }
    return Buffer.concat(kosi);
  }

  async function prenesiPotrdilo(po: Cilj, rok: AbortSignal): Promise<Buffer> {
    let vticnica: net.Socket;
    try {
      vticnica = await povezi(po, 80, rok);
    } catch (napaka) {
      // CONNECT, ki sta ga prekinila zapri() ali rok, ni zavrnitev: nove povezave ni
      if (!(napaka instanceof NapakaPosrednikaPodjetja) || !streznik.listening || rok.aborted) throw napaka;
      // posrednik podjetja CONNECT pogosto dovoli samo na vrata 443: navadno posredovanje na isti preverjeni IP
      const z = zahtevajPriPodjetju(posrednikPodjetja(po.url), "GET", po, 80, rok);
      return await telo(z).finally(() => z.destroy());
    }
    // glav brskalnika ne poslje naprej; brez agent, ker bi agent: false prezrl createConnection
    const z = http.request({ createConnection: () => vticnica, path: po.url.pathname + po.url.search, headers: { host: po.url.host, connection: "close" } });
    return await telo(z).finally(() => vticnica.destroy());
  }

  /**
   * Vmesno potrdilo, ki ga streznik ni poslal: Chromium ga prenese sam po navadnem http (AIA). Dovoljen je samo naslov, ki res pise v
   * potrdilu ze obiskane strani, zato stran po tej poti ne more poslati podatkov drugam. Preusmeritvam ne sledi, naprej gre samo potrdilo.
   */
  async function izdajatelj(zahteva: http.IncomingMessage): Promise<Buffer | null> {
    const url = zahteva.method === "GET" && URL.canParse(zahteva.url ?? "") ? new URL(zahteva.url!).href : "";
    if (!url.startsWith("http:")) return null;
    const rok = AbortSignal.timeout(rokPotrdilaMs);
    const potek = once(rok, "abort").then(() => Promise.reject(rok.reason));
    if (!izdajatelji.has(url)) await Promise.race([potek, Promise.all([...strani.values()].map((s) => (s.branje ??= preberiIzdajatelje(s.po).catch(() => undefined))))]);
    const vir = izdajatelji.get(url);
    if (!vir) return null;
    const po = await Promise.race([potek, preveri(url, true)]);
    if (!po.ok) return null;
    try {
      const prejeto = await prenesiPotrdilo(po, rok);
      // shortcut: naslovov izdajateljev iz zbirke .p7c ne beremo; potrebno le, ce bi tudi zbirki manjkalo naslednje vmesno potrdilo
      if (jeZbirkaPotrdil(prejeto)) return prejeto;
      const potrdilo = new X509Certificate(prejeto);
      if (!potrdilo.ca) throw new Error("Ni potrdilo izdajatelja.");
      dodajIzdajatelje(potrdilo, vir.stran, vir.korak + 1);
      return potrdilo.raw;
    } catch (napaka) {
      // Chromium pove samo, da potrdilu ne zaupa
      if (posrednikPodjetja(po.url)) razlogi.set(vir.stran, new NapakaPosrednikaPodjetja("brskalnikPodjetjePotrdilo").message);
      throw napaka;
    }
  }

  // Navaden http: v rabi preverba dovoli samo https, zato pride do cilja le krajevni preizkusni streznik (nikoli prek posrednika podjetja).
  async function posreduj(zahteva: http.IncomingMessage, odgovor: http.ServerResponse): Promise<void> {
    if (!prijavljen(zahteva)) {
      odgovor.writeHead(407, { "proxy-authenticate": IZZIV }).end();
      return;
    }
    const po = await preveri(zahteva.url ?? "");
    if (!po.ok || po.url.protocol !== "http:") {
      const potrdilo = po.ok ? null : await izdajatelj(zahteva).catch(() => null);
      if (potrdilo) odgovor.writeHead(200, { "content-type": "application/pkix-cert" }).end(potrdilo);
      else odgovor.writeHead(403).end();
      return;
    }
    if (odgovor.destroyed) return;
    // agent: false, da povezave ne deli z drugimi deli Line (ti cilja niso preverili tukaj)
    const naprej = http.request({
      ...kam(po, 80),
      method: zahteva.method,
      path: po.url.pathname + po.url.search,
      headers: {
        ...brezGlavPovezave(zahteva.headers),
        host: po.url.host,
        // telo brez dolzine mora ostati razdeljeno na kose: Node ga pri GET, DELETE in OPTIONS sam ne razdeli
        ...(zahteva.headers["transfer-encoding"] ? { "transfer-encoding": zahteva.headers["transfer-encoding"] } : {}),
      },
      agent: false,
      timeout: mirovanjeMs,
    });
    naprej.on("timeout", () => naprej.destroy());
    naprej.on("error", () => (odgovor.headersSent ? odgovor.destroy() : odgovor.writeHead(502).end()));
    naprej.on("response", (o) => {
      try {
        odgovor.writeHead(o.statusCode ?? 502, brezGlavPovezave(o.headers));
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
    const zapri = () => odjemalec.destroy();
    const opuscen = new AbortController();
    odjemalec.on("error", zapri).once("close", () => opuscen.abort());
    odjemalec.setTimeout(rokOdjemalcaMs, zapri);
    const zavrni = (stanje: string) => {
      odjemalec.write(`HTTP/1.1 ${stanje}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
      odjemalec.destroySoon();
    };
    if (!prijavljen(zahteva)) return zavrni(`407 Proxy Authentication Required\r\nProxy-Authenticate: ${IZZIV}`);
    const po = await preveri(`https://${zahteva.url}`);
    if (!po.ok) return zavrni("403 Forbidden");
    if (odjemalec.destroyed) return;
    let naprej: net.Socket;
    odjemalec.once("end", zapri); // dokler predora ni, konca zveze ne obravnava nihce drug
    try {
      naprej = await povezi(po, 443, opuscen.signal);
    } catch (napaka) {
      if (napaka instanceof NapakaPosrednikaPodjetja && !opuscen.signal.aborted) razlogi.set(po.url.hostname, napaka.message);
      return zavrni("502 Bad Gateway");
    }
    odjemalec.off("end", zapri);
    razlogi.delete(po.url.hostname);
    if (!strani.has(po.url.host)) strani.set(po.url.host, { po });
    odjemalec.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    naprej.write(zacetek);
    pipeline(odjemalec, naprej, () => undefined);
    pipeline(naprej, odjemalec, () => undefined);
  }

  const streznik = http.createServer((zahteva, odgovor) => {
    posreduj(zahteva, odgovor).catch(() => odgovor.destroy());
  });
  streznik.on("connect", (zahteva, vticnica, zacetek) => {
    predor(zahteva, vticnica as net.Socket, zacetek).catch(() => vticnica.destroy());
  });
  streznik.maxConnections = POSREDNIK_NAJVEC_POVEZAV;
  streznik.timeout = rokOdjemalcaMs;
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
    razlog: (gostitelj) => razlogi.get(gostitelj),
    async zapri() {
      const konec = new Promise<void>((resolve) => streznik.close(() => resolve()));
      for (const v of vticnice) v.destroy();
      await konec;
    },
  };
}
