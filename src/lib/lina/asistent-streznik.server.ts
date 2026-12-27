/**
 * Koncna tocka asistentke za telefon (lastnik 13.-14. 11. 2026; NALOGA-lina-kanal-claude-code.md 3b): telefon v ozjem krogu
 * Safeer Linka poslje PODPISANO nalogo, odobritev ali ustavitev (nizi iz kanal-claude.ts, Kotlin: si.safeer.lina.podpis);
 * Lina jih preveri in preda izvajalcu (IzvajalecClaudeCode), telefon pa bere dogodke (izid, zahteve za odobritev).
 *
 * Pot ni nova: kot povezava telefon <-> OpenLine na racunalniku (openline/server: lan.ts, tls.ts, tls-pin.ts) - HTTPS s
 * samopodpisanim potrdilom, telefon pripne odtis SHA-256 lista (PinnedHttp, TlsPin), brez preusmeritev, streznik samo na
 * 127.0.0.1 ali zasebnem naslovu domacega omrezja (nikoli 0.0.0.0 ali javni IP). Locen streznik od poti klica (tajnica):
 * nobena datoteka poti klica ga ne uvaza (preizkus v kanal-claude.test.ts).
 *
 * Dostop: vsako dejanje podpise naprava s seznama kanala (kanal-claude.json, isti javni kljuci); cas v oknu 2 min, ne pred
 * zagonom; enkratni niz. Dogodke bere samo, kdor pozna id naloge (vsaj 128 bitov, poslan samo prek pripetega TLS) - telefon,
 * ki jo je dal. Pogodba (poti, JSON, napake) je v AGENTS.md (»Koncna tocka asistentke za telefon«).
 */
import { obremenitevRacunalnika, type ObremenitevRacunalnika } from "./obremenitev.server.ts";
import { createHash, generateKeyPairSync, randomBytes, sign, timingSafeEqual, X509Certificate, createPrivateKey } from "node:crypto";
import { constants as fsKonstante } from "node:fs";
import { appendFile, chmod, lstat, mkdir, open, readFile, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:https";
import { constants as cryptoKonstante } from "node:crypto";
import { TLSSocket, createSecureContext, type SecureContext } from "node:tls";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { imaPosixDovoljenja } from "./platforma.server.ts";
import type { Socket } from "node:net";
import { Transform, type Duplex } from "node:stream";
import { pipeline } from "node:stream/promises";
import { MAPA_SLIK, NAJVEC_BAJTOV_SLIKE, NAJVEC_BAJTOV_VIDEA, preberiKnjiznico } from "./slike-knjiznica.server.ts";
import { NAJVEC_ZNAKOV, type Dogodek, type Izvajalec, type Naloga } from "./asistent.server.ts";
import { zacniProgramerskoNalogo, zaznajDatotecnoNalogo, zaznajProgramerskoNalogo } from "./programerska-naloga.server.ts";
import { jePotrditevIzdaje, jeZahtevaCevovodaIzdaje, jeZavrnitevIzdaje, vprasanjeZaPotrditevIzdaje } from "./cevovod-izdaje.ts";
import { cakajociPredlogIzdaje, pocistiPredlogIzdaje, potrdiInIzvediIzdajo, pripraviPredlogIzdaje } from "./cevovod-izdaje.server.ts";
import { activeBrain, pogovorBrain } from "./keys.server.ts";
import { nacrtMozganov } from "./izbira-mozganov.server.ts";
import { verigaAsistentke } from "./preklop-ponudnikov.server.ts";
import { callProvider, hideSecret } from "./providers.ts";
import {
  ENKRATNI,
  ID_NAPRAVE,
  ID_ODOBRITVE,
  OKNO_PODPISA_MS,
  nizDodatka,
  nizDogodkov,
  nizKlici,
  nizNadaljevanja,
  jeVirNadaljevanja,
  nizNaloge,
  nizLokalnegaModela,
  nizOdobritve,
  nizSeznanitve,
  nizKljucev,
  nizSinhron,
  nizSlikeKontrole,
  nizDatoteke,
  nizStanja,
  nizStanjaDodatkov,
  nizN8nStanja,
  nizN8nPredloga,
  nizN8nPotrditve,
  zgostitevN8nPredlogaVnos,
  nizApkGradnje,
  nizSeznamaSlik,
  nizSlike,
  nizPotrditveGradnje,
  nizPredlogaGradnje,
  nizStanjaGradenj,
  nizDodelitveAgentNaloge,
  nizPreklicaAgentNaloge,
  nizUstaviVse,
  nizOdgovoraVprasanja,
  nizStanjaVprasanj,
  nizStanjaAgentNalog,
  zgostitevDodelitve,
  nizUstavitve,
  zgostitevSinhron,
  idPripadaKljucu,
  praviUnicode,
  veljavenKljucNaprave,
  preveriPodpisNaprave,
  zgostitevPrikaza,
  jeDodatekTelefona,
  type DodatekTelefona,
  type Dokaz,
  nizSeznanitveRacunalnika,
  nizPotrditveRacunalnika,
  nizOdstranitveRacunalnika,
} from "./kanal-claude.ts";
import { preberiKanal, preveriKoren } from "./kanal-claude.server.ts";
import { NAJVEC_BAJTOV_ZIP, shraniPrejetoDatoteko } from "./prejete-datoteke.server.ts";
import { nizDovoljenjaOdobritve } from "./dovoljenja-podobne.ts";
import { obsegIzPrikaza, zapisiDovoljenje } from "./dovoljenja-podobne.server.ts";
import { NapakaKode, PAIR_ID, type SeznanitevSKodo } from "./koda-seznanitev.ts";
import { NapakaSinhron, izmenjajSinhron, preveriZahtevo } from "./sinhron-telefon.server.ts";
import { izmenjajKljuce } from "./kljuci-mozganov.server.ts";
import { ustavljenoVse } from "./vrata-dejanj.server.ts";
import { NAJVEC_ZNAKOV_LOKALNI_MODEL } from "./lokalni-model-telefon.server.ts";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import { kljucSeznanjenegaRacunalnika, kodaRacunalnikaOdprta, odstraniRacunalnik, porabiKodoRacunalnika, preveriNovNaslovRacunalnika, rokKodeRacunalnika, vrniKodoRacunalnika, zapisiSeznanjenRacunalnik } from "./racunalniki-mreza.server.ts";
import { kljucReleja } from "./rele-lina.server.ts";
import { zamenjajDatoteko } from "./store.server.ts";
import { namestiInOdpri, odpriProgramPoImenu, zaznajOdpiranjePrograma } from "./odpri-program.server.ts";

// ------------------------------------------------------------------ naslov poslusanja (prepis openline/server/src/lan.ts)

const VSI_VMESNIKI = new Set(["0.0.0.0", "::", "[::]", "*", "::0"]);

/** Zasebni IPv4, ULA IPv6, localhost. Javni naslov in 0.0.0.0 nista dovoljena (openline lan.ts isPrivateBindHost). */
export function zasebenNaslov(host: string): boolean {
  const raw = host.trim().toLowerCase();
  const bare = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1) : raw;
  if (bare === "localhost" || bare === "127.0.0.1" || bare === "::1") return true;
  if (VSI_VMESNIKI.has(raw) || VSI_VMESNIKI.has(bare)) return false;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(bare);
  if (v4) {
    // vodilne nicle ne: nekateri sklopi omrezja »010« berejo osmisko (8), zato bi bil »010.0.0.1« v resnici javni 8.0.0.1
    // (isto pravilo ima Android AsistentQr.jeZasebniNaslov; skupni vektor TS <-> Kotlin)
    if (v4.slice(1).some((x) => x.length > 1 && x.startsWith("0"))) return false;
    const d = v4.slice(1).map(Number);
    if (d.some((x) => x > 255)) return false;
    const [a, b] = d as [number, number];
    if (a === 127 || a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    return false;
  }
  // fc00::/7: prva skupina je natanko fcXX ali fdXX (»fc::1« je 00fc::1, ni ULA)
  return /^f[cd][0-9a-f]{2}:/i.test(bare);
}

/** Naslov odjemalca: samo zasebni ali loopback (tudi v obliki ::ffff:192.168.x.x). Javni naslov se zavrne. */
export function zasebenOdjemalec(addr: string | undefined): boolean {
  if (!addr) return false;
  const a = addr.toLowerCase().startsWith("::ffff:") ? addr.slice(7) : addr;
  if (VSI_VMESNIKI.has(a)) return false;
  return zasebenNaslov(a);
}

// ------------------------------------------------------------------ samopodpisano potrdilo (EC P-256, brez zunanjih programov)

function dolzina(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const b: number[] = [];
  for (let x = n; x > 0; x >>= 8) b.unshift(x & 0xff);
  return Buffer.from([0x80 | b.length, ...b]);
}
const tlv = (tag: number, ...vsebina: Buffer[]) => {
  const v = Buffer.concat(vsebina);
  return Buffer.concat([Buffer.from([tag]), dolzina(v.length), v]);
};
const seq = (...v: Buffer[]) => tlv(0x30, ...v);
function oid(niz: string): Buffer {
  const d = niz.split(".").map(Number);
  const b: number[] = [40 * d[0] + d[1]];
  for (const x of d.slice(2)) {
    const deli: number[] = [x & 0x7f];
    for (let y = x >> 7; y > 0; y >>= 7) deli.unshift((y & 0x7f) | 0x80);
    b.push(...deli);
  }
  return tlv(0x06, Buffer.from(b));
}
/** Celo stevilo v DER: najkrajsi zapis (vodilna nicla samo, ce bi sicer bil najvisji bit prizgan); drugace OpenSSL zavrne »illegal padding«. */
const celo = (b: Buffer) => {
  let i = 0;
  while (i < b.length - 1 && b[i] === 0 && !(b[i + 1] & 0x80)) i++;
  const m = b.subarray(i);
  return tlv(0x02, m[0] & 0x80 ? Buffer.concat([Buffer.from([0]), m]) : m);
};
function utc(d: Date): Buffer {
  const p = (n: number) => String(n).padStart(2, "0");
  const s = `${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return tlv(0x17, Buffer.from(s, "ascii"));
}

/** Samopodpisano X.509 v3 (CN »Lina asistentka«, SAN localhost in 127.0.0.1 kot pri OpenLine; istovetnost je odtis, ne ime). */
export function ustvariPotrdilo(zdaj = new Date()): { cert: string; key: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const ecdsaSha256 = seq(oid("1.2.840.10045.4.3.2"));
  const ime = seq(tlv(0x31, seq(oid("2.5.4.3"), tlv(0x0c, Buffer.from("Lina asistentka", "utf8")))));
  const zacetek = new Date(zdaj.getTime() - 24 * 3600_000);
  const konec = new Date(zdaj.getTime() + 825 * 24 * 3600_000);
  const san = seq(tlv(0x82, Buffer.from("localhost", "ascii")), tlv(0x87, Buffer.from([127, 0, 0, 1])));
  const razsiritve = tlv(0xa3, seq(
    seq(oid("2.5.29.19"), tlv(0x01, Buffer.from([0xff])), tlv(0x04, seq())),
    seq(oid("2.5.29.17"), tlv(0x04, san)),
  ));
  const serijska = randomBytes(16);
  serijska[0] &= 0x7f;
  const tbs = seq(
    tlv(0xa0, celo(Buffer.from([2]))),
    celo(serijska),
    ecdsaSha256,
    ime,
    seq(utc(zacetek), utc(konec)),
    ime,
    publicKey.export({ format: "der", type: "spki" }),
    razsiritve,
  );
  const podpis = sign("sha256", tbs, privateKey);
  const der = seq(tbs, ecdsaSha256, tlv(0x03, Buffer.concat([Buffer.from([0]), podpis])));
  const cert = `-----BEGIN CERTIFICATE-----\n${der.toString("base64").match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----\n`;
  return { cert, key: privateKey.export({ format: "pem", type: "pkcs8" }) as string };
}

/** SHA-256 lista, male crke brez dvopicij (oblika TlsPin.normalize na telefonu). */
export function odtisPotrdila(certPem: string): string {
  return new X509Certificate(certPem).fingerprint256.replace(/:/g, "").toLowerCase();
}

/** Potrdilo v <mapa podatkov>/asistent-tls (mapa 0700, kljuc 0600); ce ni veljavno ali ne ustreza kljucu, novo. */
export async function potrdiloAsistenta(root: string): Promise<{ cert: string; key: string; odtis: string }> {
  await preveriKoren(root);
  const mapa = path.join(root, "asistent-tls");
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  const st = await lstat(mapa);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error("Mapa potrdila asistentke ni navadna mapa.");
  if (process.platform !== "win32") await chmod(mapa, 0o700);
  const pc = path.join(mapa, "potrdilo.pem");
  const pk = path.join(mapa, "kljuc.pem");
  try {
    const cert = await readFile(pc, "utf8");
    const key = await readFile(pk, "utf8");
    const x = new X509Certificate(cert);
    if (x.checkPrivateKey(createPrivateKey(key)) && new Date(x.validTo).getTime() > Date.now() + 30 * 24 * 3600_000) {
      // naloga 87 (R1-13a): obstojec kljuc (obnova iz kopije, starejsa namestitev) ne ostane berljiv drugim
      if (imaPosixDovoljenja()) await chmod(pk, 0o600);
      return { cert, key, odtis: odtisPotrdila(cert) };
    }
  } catch {
    // ni potrdila ali je pokvarjeno: novo
  }
  const nov = ustvariPotrdilo();
  // naloga 87 (R1-13a): mode velja samo za novo datoteko (obstojeca bi obdrzala 0644): nov kljuc v zacasno 0600 (wx), nato rename
  const zac = `${pk}.${randomBytes(6).toString("hex")}.zacasno`;
  await writeFile(zac, nov.key, { mode: 0o600, flag: "wx" });
  await zamenjajDatoteko(zac, pk).catch(async (e) => { await unlink(zac).catch(() => undefined); throw e; });
  await writeFile(pc, nov.cert, { mode: 0o644 });
  return { ...nov, odtis: odtisPotrdila(nov.cert) };
}

// ------------------------------------------------------------------ streznik

/** Id naloge za to pot: najmanj 22 znakov iz 64 (128 bitov) - ker je id tudi kljuc za branje dogodkov. */
export const ID_NALOGE_TELEFONA = /^[A-Za-z0-9_-]{22,64}$/;
export const NAJVEC_TELO = 16 * 1024;
/** Sinhronizacija: telefon poslje do 400 000 B zapisov klicev (SinhronLine.NAJVEC_BAJTOV_KLICEV) + pogovor + navodila, JSON-niz v JSON-u. */
export const NAJVEC_TELO_SINHRON = 768 * 1024;
/** NALOGA-35: neposlane spremembe telefona (do NAJVEC_ZIVIH + NAJVEC_GROBOV zapisov po ~500 B z ovojnico) in javni kljuc para. */
export const NAJVEC_TELO_KLJUCEV = 128 * 1024;
/** Vprasanje lokalnemu modelu (/lokalni-model): navodilo in besedilo do NAJVEC_ZNAKOV_LOKALNI_MODEL znakov (UTF-8 do 4 B na znak). */
export const NAJVEC_TELO_LOKALNI_MODEL = 256 * 1024;
/** Vprasanj, ki hkrati cakajo na lokalni model (brez tistega, ki tece). */
export const NAJVEC_CAKA_LOKALNI_MODEL = 8;
/**
 * Fotografija za kontrolo tiska: telo so SUROVI bajti slike (image/jpeg ali image/png) do 16 MiB; podpis je v glavah in se
 * preveri PRED branjem telesa (neodvisni pregled 24. 11. 2026, N1), zgostitev telesa se primerja po branju.
 * Glave: x-lina-posiljatelj, x-lina-cas, x-lina-enkratni, x-lina-podpis, x-lina-zgostitev (sha256 hex surovih bajtov).
 */
export const NAJVEC_TELO_SLIKA = 16 * 1024 * 1024;
export const POT_SLIKA_KONTROLE = "/api/asistent/v1/kontrola-tiska/slika";
/** E0f(b): priponka s telefona na racunalnik (podpisano, tudi prek Global Linka). */
export const POT_DATOTEKA = "/api/asistent/v1/datoteka";
/** Rok sprejema telesa zahteve po glavi (JSON do NAJVEC_TELO_SINHRON); glava ima svoj rok headersTimeout. */
export const ROK_ZAHTEVE_MS = 10_000;
/**
 * Naloga 96 (R1-11d): fotografija do 16 MiB s pocasnega mobilnega omrezja ni ujeta v 10 s. Po preverbi podpisa dobi rok po velikosti
 * pri najmanjsem pretoku 32 KiB/s (~256 kbit/s navzgor); en sprejem naenkrat (sprejemSlike), zato tujec s tem ne zasede streznika.
 */
export const NAJMANJSI_PRETOK_SLIKE_BS = 32 * 1024;
export const NAJDALJSI_ROK_SLIKE_MS = ROK_ZAHTEVE_MS + Math.ceil(NAJVEC_TELO_SLIKA / NAJMANJSI_PRETOK_SLIKE_BS) * 1000;
export const NAJVEC_NALOG = 200;
/** Priklop sprejme samo »od«, ki ga telefon lahko res ima (številke dogodkov ostanejo varna cela števila). */
const NAJVEC_OD_PRIKLOPA = 1_000_000_000;
/**
 * Naloga 25 (N3b, N6c/d): podpisan /ustavi za id, ki ga racunalnik se nima, zapise id v grob te naprave; poznejsi POST /naloga s tem
 * id dobi 409 »obstaja« (telefon: sprejeta, ne odda znova) in se ne izvede. Rok mora biti daljsi od okna podpisa (OKNO_PODPISA_MS):
 * zadrzan POST je star najvec toliko, potem ga zavrne ze preverba casa.
 */
export const ROK_GROBA_MS = 10 * 60_000;
export const NAJVEC_GROB_NA_NAPRAVO = 50;
export const NAJVEC_GROB = 1000;
/** CRR3-3: odlozena ustavitev (/ustavi je ze vrnil 202) se ob napaki ponovi na toliko ms (spremenljivo samo za preizkuse). */
export const ponovitevUstavitve = { ms: 5_000 };
export const NAJVEC_DOGODKOV = 200;
/** Dnevnik nalog s telefona na disku (lastnik 9. 12. 2026): dogodki in sprejeti ali preklicani id prezivijo ponovni zagon Line. */
export const MAPA_DNEVNIKA_NALOG = "asistent-naloge-telefona";
/** Dnevnik naloge se pozabi po tem casu (kot naloga v pomnilniku). */
export const ROK_DNEVNIKA_NALOG_MS = 24 * 3600_000;
/** SR-8: telefon zavrne odgovor nad 64 KiB, zato Lina dogodke razdeli (z rezervo za ovojnico). */
export const NAJVEC_ODGOVOR_DOGODKOV_B = 48 * 1024;
/** Prvi dogodki, katerih skupna dolzina JSON ne presega [najvec] bajtov (vedno vsaj en, da telefon napreduje). */
export function dogodkiDoMeje<T>(dogodki: T[], najvec: number): T[] {
  let vsota = 0;
  const izhod: T[] = [];
  for (const d of dogodki) {
    const b = Buffer.byteLength(JSON.stringify(d), "utf8") + 1;
    if (izhod.length && vsota + b > najvec) break;
    vsota += b;
    izhod.push(d);
  }
  return izhod;
}
/** Najdaljse cakanje na nov dogodek (dolgo poizvedovanje) - manj zahtev s telefona, takojsnja dostava. */
export const NAJDLJE_CAKA_S = 25;
/** Naloga 87 (R1-3b): vticnica brez prometa (ne bere, ne pise) se zapre po tem roku; vec kot dvakratno dolgo poizvedovanje. */
export const ROK_MIROVANJA_MS = 60_000;
/** Neuspesnih poizvedb po neznanem id na minuto z enega naslova; nato 429 (ugibanje id-jev). */
export const NAJVEC_NEZNANIH_NA_MINUTO = 30;
export const POT = "/api/asistent/v1";
/** T1-S2: najvec hkratnih povezav (TLS rokovanj) vsega skupaj in z enega naslova; sicer sosed zasede vticnice procesa, kjer tecejo tudi klici. */
export const NAJVEC_POVEZAV = 64;
export const NAJVEC_POVEZAV_NA_NASLOV = 8;
/** Rok TLS rokovanja (privzeto v Nodu 120 s: pol-odprta povezava bi zasedala vticnico dve minuti). */
export const ROK_ROKOVANJA_MS = 5_000;
/** T1-N6: zahtev na minuto z enega naslova (vse poti) in zavrnjenih (podpis, koda, naprava) na minuto; nato 429 brez branja diska. */
export const NAJVEC_ZAHTEV_NA_MINUTO = 120;
export const NAJVEC_ZAVRNITEV_NA_MINUTO = 20;
/**
 * Pregled 0213 A2 (+ V3, 9. 12. 2026: rele, ki poslje from, da vir »rele:<naprava>« - meje so potem po napravi): zgornji meji veljata po KANALU (en kanal s slabimi podpisi ne
 * zapre poti drugim), vsi kanali istega transporta skupaj pa imajo visjo skupno mejo (menjava kanalov ne obide T1-N6).
 */
export const NAJVEC_ZAHTEV_ODDALJENO_SKUPAJ = 5 * NAJVEC_ZAHTEV_NA_MINUTO;
export const NAJVEC_ZAVRNITEV_ODDALJENO_SKUPAJ = 5 * NAJVEC_ZAVRNITEV_NA_MINUTO;
/**
 * Oddaljeni prehod (F5): glavi, ki ju nastavi samo prehod v ISTEM procesu (oddaljeni-prehod.server.ts) z zetonom, ki ga zna samo
 * streznik. Brez omogocenega prehoda ali z napacnim zetonom je zahteva z njima zavrnjena (nikoli ne spremeni vira omejitve).
 */
export const GLAVA_PREHOD = "x-lina-prehod";
export const GLAVA_VIR = "x-lina-vir";
export const VIR_PREHODA = /^[A-Za-z0-9._:-]{1,64}$/;
/** Povezav z lokalnega naslova, ko je prehod omogocen (vse oddaljene zahteve pridejo od tam; vir omejitve je drug). */
export const NAJVEC_POVEZAV_PREHOD = 32;
/** Naloga 20: datoteke knjiznice slik, ki jih sme dobiti telefon (isti vzorec kot mediji-datoteka.server.ts). */
const DATOTEKA_KNJIZNICE = /^[a-z0-9]{12}\.(png|jpg|mp4)$/;
const MIME_KNJIZNICE = { png: "image/png", jpg: "image/jpeg", mp4: "video/mp4" } as const;
/** Poti, ki jih sme poklicati OSEBA ZUNAJ DOMA (beli seznam); seznanjanje (/seznani, /koda/*) nikoli. */
export const POTI_ODDALJENO: ReadonlyMap<string, string> = new Map([
  // E0d/E0f(b): priponka za nalogo tudi prek Global Linka (podpis naprave ozjega kroga, najvec 20 MiB, en sprejem naenkrat)
  [POT_DATOTEKA, "POST"],
  [`${POT}/naloga`, "POST"], [`${POT}/odobritev`, "POST"], [`${POT}/ustavi`, "POST"], [`${POT}/nadaljuj`, "POST"], [`${POT}/dogodki`, "GET"], [`${POT}/stanje`, "GET"],
  // Dodatki na racunalniku (23. 11. 2026) in n8n tokovi (24. 11. 2026): ista naprava ozjega kroga s podpisom kot za nalogo.
  [`${POT}/dodatki`, "GET"], [`${POT}/dodatek`, "POST"],
  [`${POT}/dodatki/n8n`, "GET"], [`${POT}/dodatki/n8n/predlog`, "POST"], [`${POT}/dodatki/n8n/potrdi`, "POST"],
  // Naloge agentov in gradnje prek Global Linka: lastnik 25. 11. 2026 »da« (»more tudi global link delovati«); isti podpis naprave.
  [`${POT}/agent-naloge`, "GET"], [`${POT}/agent-naloga/dodeli`, "POST"], [`${POT}/agent-naloga/preklici`, "POST"],
  [`${POT}/gradnje`, "GET"], [`${POT}/gradnja/apk`, "GET"], [`${POT}/gradnja/predlog`, "POST"], [`${POT}/gradnja/potrdi`, "POST"],
  // Pregled 0213 A10: naloga, dodeljena od zunaj, caka na vprasanja agenta - brez teh poti bi jo rok (10 min) zavrnil; isti podpis naprave.
  [`${POT}/agent-vprasanja`, "GET"], [`${POT}/agent-vprasanje/odgovor`, "POST"],
  // L1b: slika okna, o kateri Lina prav zdaj vprasa (lastnik 22. 12. 2026 07:52: tudi zunaj doma); isti podpis naprave, rele vidi samo sifrat.
  [`${POT}/agent-vprasanje/slika`, "GET"],
  // NALOGA-35 (lastnik 26. 11. 2026: kljuc z ene naprave na vse, »rele vidi samo sifrat«): vrednosti v ovojnici para, podpis naprave.
  [`${POT}/kljuci`, "POST"],
  // NALOGA-76 »Ustavi vse« (lastnik 29. 11. 2026: »en gumb in ukaz z druge naprave ozjega kroga«): podpis naprave; nadaljuj samo racunalnik.
  [`${POT}/ustavi-vse`, "POST"],
  // Lokalni model na racunalniku za asistentko na telefonu (lastnik 7. 12. 2026: »preko global ali lokal linka«, »Tudi Global Link«).
  [`${POT}/lokalni-model`, "POST"],
]);

type DogodekTelefona = Dogodek & { st: number };
type NalogaTelefona = {
  posiljatelj: string;
  /** Naloga tece v Lini (veriga modelov ali programerska naloga), ne v izvajalcu Claude Code. */
  samostojna?: boolean;
  dogodki: DogodekTelefona[];
  koncano: boolean;
  cas: number;
  odprte: Map<string, string>; // zahtevaId -> zgostitev prikazanega
  cakajo: Set<() => void>;
  /** Ponovno priklopljena naloga: številke dogodkov nadaljujejo nad zadnjo, ki jo je telefon že prebral. */
  stOsnova?: number;
  /** Priklop še teče: /ustavi ga počaka, da ustavi nalogo, ki jo izvajalec šele registrira. */
  priklop?: Promise<boolean>;
  priklopNapaka?: boolean;
  /** CRR4-1: /ustavi je dobil 202 - naloga je za telefon ustavljena, /nadaljuj se zavrne (tudi ce je odlozena ustavitev opuscena). */
  ustavljena?: true;
  /** Namestitev programa, ki tece za to nalogo: /ustavi jo prekine. */
  namestitev?: AbortController;
  /** Stevilo vrstic v dnevniku na disku; undefined = naloga se ni sprejeta (ne zapisuje se). */
  vDnevniku?: number;
  zapis?: Promise<void>;
};

/** Enkratna koda iz QR (128 bitov, base64url). */
export const KODA_SEZNANITVE = /^[A-Za-z0-9_-]{22,64}$/;
export type StanjeSeznanitve = "odprta" | "caka" | "sprejeto" | "zavrnjeno";
/** Seznanjanje vodi Lina (asistent-telefon.server.ts); streznik samo preveri dokaz kljuca in prijavo preda lastniku. */
export interface Seznanitve {
  stanje(koda: string): StanjeSeznanitve | null;
  /** Prijava telefona za odprto kodo; dostopa NE podeli - napravo doda samo lastnik z gumbom. */
  prijavi(koda: string, naprava: { id: string; kljuc: string; ime: string }): boolean;
  /**
   * Prijava telefona po uspesnem SPAKE2 s 6-mestno kodo (koda = pair_id); enako kot prijavi: stanje »caka«, napravo doda
   * samo lastnik. Vrne razdelek poti klicev (kot QR) ali null, ce prijave ni mogoce zapisati.
   */
  prijaviPoKodi?(koda: string, naprava: { id: string; kljuc: string; ime: string }): boolean;
  /**
   * Razdelek poti klicev OpenLine za napravo, ki jo je lastnik ze dodal (T1-S1: pred »Dodaj« ga telefon ne dobi, ne iz QR in ne po
   * kodi). undefined = prijava ni sprejeta ali ni te naprave; null = poti klicev ni.
   */
  klici?(koda: string, id: string): { url: string; code: string; fp: string } | null | undefined;
  /** Ista pot za napravo, ki je ze na seznamu in je ob seznanitvi ni dobila (enotna povezava). Podpis je preverjen pred klicem. */
  klicePozneje?(id: string): Promise<{ url: string; code: string; fp: string } | null | undefined>;
}

export type { IzidOdpiranjaSeje } from "./seja-claude.server.ts";

export type MoznostiStreznika = {
  root: string;
  /**
   * Naloga 18: Lina sama odpre sejo Claude Code (seja-claude.server.ts; stikalo in opozorilo preveri klicatelj). Klice se SAMO v poti /naloga
   * po preverbi podpisa naprave s seznama kanala (vsak dodan telefon, tudi prek releja). Naloga se NE zadrzi: kanal zavrne podpis, starejsi od svojega zagona (kanal-claude.server.ts,
   * N-C), zato jo mora telefon po odprtju seje podpisati in poslati znova (odgovor 503 s stanje.zagon = "odpira").
   */
  odpriSejoClaude?: () => Promise<import("./seja-claude.server.ts").IzidOdpiranjaSeje>;
  /** Samo za preizkuse: zagon samostojne naloge (privzeto zacniProgramerskoNalogo), da preizkus zadrzi zagon (D2). */
  zacniProgramersko?: typeof zacniProgramerskoNalogo;
  /** preizkusi: »odpri program X« brez pravega iskanja in zagona */
  odpriProgram?: typeof odpriProgramPoImenu;
  /** preizkusi: namestitev programa brez pravega flatpaka */
  namestiProgram?: typeof namestiInOdpri;
  /** Samo za preizkuse: izbira mozganov samostojne naloge (privzeto nacrtMozganov), da preizkus zadrzi ta await (D2). */
  izbiraMozganov?: typeof nacrtMozganov;
  /** 127.0.0.1 (privzeto) ali zasebni naslov domacega omrezja; 0.0.0.0 in javni naslov se zavrneta. */
  naslov?: string;
  vrata?: number;
  izvajalec: Izvajalec;
  seznanitve?: Seznanitve;
  /** Seznanjanje s 6-mestno kodo (koda-seznanitev.ts); brez njega poti /koda/* odgovorijo 404. */
  koda?: SeznanitevSKodo;
  zdaj?: () => number;
  dnevnik?: (s: string) => void;
  /** Za preizkuse: branje seznana naprav (preizkus steje, kdaj streznik bere in desifrira kanal-claude.json). */
  preberiKanal?: typeof preberiKanal;
  /** Za preizkuse: rok mirovanja vticnice v ms (privzeto ROK_MIROVANJA_MS). */
  rokMirovanja?: number;
  /** Za preizkuse: rok TLS rokovanja v ms (privzeto ROK_ROKOVANJA_MS). */
  rokRokovanja?: number;
  /** Za preizkuse: rok sprejema telesa v ms (privzeto ROK_ZAHTEVE_MS) in najmanjsi pretok fotografije v B/s (NAJMANJSI_PRETOK_SLIKE_BS). */
  rokZahteve?: number;
  pretokSlike?: number;
  /** F5: omogoci vhod za oddaljeni prehod (privzeto izklopljeno; streznik se vseeno veze samo na zasebni naslov). */
  omogociPrehod?: boolean;
  /**
   * Global Link (naloga 22): sprejem kanalov releja v istem procesu (sprejmiOddaljeno). Privzeto izklopljeno; brez tega se vsak
   * predan kanal takoj zapre.
   */
  omogociOddaljeno?: boolean;
  /** Id Line na releju (rele-lina.server.ts); telefon ga dobi v podpisanem odgovoru /stanje. null = rele izklopljen. */
  rele?: () => string | null;
  /** Naloga 34: obremenitev in ime racunalnika v podpisanem /stanje (telefon razdeli naloge); privzeto obremenitev.server.ts. */
  obremenitev?: () => ObremenitevRacunalnika;
  /** Dodatki na racunalniku (dodatki-telefon.server.ts + n8n.server.ts); brez njih poti /dodatki, /dodatek in /dodatki/n8n* odgovorijo 404. */
  dodatki?: {
    stanje(): Promise<unknown>;
    nastavi(dodatek: DodatekTelefona, vklop: boolean): Promise<unknown>;
    n8n?: {
      stanje(): Promise<unknown>;
      predlog(vrsta: unknown, cilj: unknown, ime?: unknown): Promise<{ id: string; vrsta: string; zgostitev: string; povzetek: string }>;
      potrdi(id: unknown, zgostitev: unknown, dovoli: unknown): Promise<unknown>;
    };
  };
  /**
   * Gradnje na GitHubu (24. 11. 2026, gradnje-github.server.ts); brez njih poti /gradnje in /gradnja/* odgovorijo 404. Napaka z
   * lastnostjo razlog (GradnjaNapaka) postane 409 {napaka: razlog}. Poti so v POTI_ODDALJENO (lastnik 25. 11. 2026: tudi prek Global Linka).
   */
  gradnje?: {
    stanje(): Promise<unknown>;
    /** `naprava`: dovoljenje za podobne gradnje, ki ga je dala TA naprava (podpis se preveri s kljucem iz `kljuci`). */
    predlog(tok: unknown, veja: unknown, naprava?: { naprava: string; kljuci: ReadonlyMap<string, string> }): Promise<{ id: string; zgostitev: string; stanje?: string }>;
    /** `podobne`: podpis naprave za »Velja tudi za vse podobne« (nizDovoljenja), preveri ga gradnje-github ob zapisu. */
    potrdi(id: unknown, zgostitev: unknown, podobne?: { naprava: string; kljuc: string; cas: number; enkratni: string; podpis: string }): Promise<void>;
    /** SAMO zadnja koncana gradnja APK s preverjenim podpisom (nikoli poljubna pot). */
    apk(): Promise<{ id: string; pot: string; sha256: string; velikost: number; paket: string } | null>;
  };
  /**
   * Naloge agentov na racunalniku (24. 11. 2026, claude-naloge.server.ts): vrsta, dodelitev in preklic s podpisom naprave; brez njih poti
   * /agent-naloge in /agent-naloga/* odgovorijo 404. Napaka z lastnostjo razlog postane 409. Poti so v POTI_ODDALJENO (lastnik 25. 11. 2026: tudi prek Global Linka).
   */
  /** NALOGA-76: »Ustavi vse« z naprave (ustavi-vse.server.ts ustaviVseZNaprave); brez nje /ustavi-vse odgovori 404. */
  ustaviVse?: (naprava: string) => Promise<{ napake: string[] }>;
  /**
   * Lokalni model (lasten streznik) za asistentko na telefonu (lokalni-model-telefon.server.ts); brez njega /lokalni-model odgovori 404
   * in /stanje polja lokalniModel nima. `vprasaj` klice SAMO lasten streznik - ob napaki telefon dobi napako, ne drugega ponudnika.
   */
  lokalniModel?: {
    razpolozljiv(): Promise<boolean>;
    vprasaj(sistem: string, besedilo: string): Promise<{ ok: true; text: string } | { ok: false; sporocilo: string }>;
  };
  agentiNaloge?: {
    stanje(): Promise<unknown>;
    dodeli(agent: string, mapa: string, besedilo: string, pogoj: string): Promise<{ id: string }>;
    preklici(id: string): Promise<void>;
  };
  /**
   * Vprasanja agentov (naloga 23, vprasanja-agentov.server.ts): stanje (odprta vprasanja, zadnje vrstice dela) in odgovor s podpisom naprave,
   * ki veze id, odlocitev in zgostitev prikazanega. Brez njih poti /agent-vprasanja* odgovorijo 404. Doma in prek Global Linka (pregled 0213 A10).
   */
  vprasanjaAgentov?: {
    stanje(): Promise<unknown>;
    odgovori(id: string, odlocitev: string, zgostitev: string, naprava: string): Promise<void>;
    /**
     * 27. 12. 2026 (potrditve sproti): caka na spremembo shrambe vprasanj od stevilke `odkar` (dolgo poizvedovanje; meje cakajocih in rok
     * doloci shramba, `signal` = odklop odjemalca ali izklop streznika). Brez nje parameter »odkar« nima ucinka.
     */
    cakaj?(odkar: number, naprava: string, signal: AbortSignal): Promise<{ zap: number; cakal: boolean }>;
    /** L1b: slika okna (PNG) za odprto vprasanje id, samo iz pomnilnika; `konec` ob koncu ali prekinitvi prenosa. Brez nje 404. */
    slika?(id: string, naprava: string): Promise<{ png: Buffer; konec: () => void } | { napaka: "ni" | "prevec" | "prevelika" }>;
  };
};

class Napaka extends Error {
  readonly status: number;
  readonly koda: string;
  readonly dodatno: Record<string, unknown>;
  constructor(status: number, koda: string, sporocilo: string, dodatno: Record<string, unknown> = {}) {
    super(sporocilo);
    this.status = status;
    this.koda = koda;
    this.dodatno = dodatno;
  }
}
const napakaPriklopa = () => new Napaka(503, "priklop", "Zapisov nalog ni mogoce prebrati.");
const zavrnjeno = () => new Napaka(403, "zavrnjeno", "Podpis, naprava, cas ali enkratni niz ne velja.");
/** Pot ni na belem seznamu oddaljenih poti: 403 kot prej, a ne steje med zavrnitve (pregled 1: skupna omejitev releja). */
class NiOddaljeno extends Napaka {}

export function imeNaprave(ime: unknown): ime is string {
  return typeof ime === "string" && !!ime.trim() && ime.length <= 60 && praviUnicode(ime) && !/[\u0000-\u001f\u007f-\u009f]|\p{Cf}/u.test(ime);
}

/**
 * Dolg odgovor gre telefonu v celoti, v več dogodkih po vrsti (telefon sprejme največ 8000 znakov na dogodek):
 * prejšnji deli kot »stanje«, zadnji ohrani vrsto in vsa polja (konec naloge ali vprašanje).
 */
export function razdeliZaTelefon(d: Dogodek): Dogodek[] {
  // rezerva do 8000: telefon doda predpono (»✅ Računalnik je končal:«) in v spominu pogovora odreže pri 8000
  // shortcut: telefonov pregled izida zunanje seje vidi samo zadnji del; če bo to motilo, naj telefon dele sestavi
  const MEJA = 7900;
  if (!("besedilo" in d) || typeof d.besedilo !== "string" || d.besedilo.length <= MEJA) return [d];
  const deli: string[] = [];
  let b = d.besedilo;
  while (b.length > MEJA) {
    // rez na koncu odstavka, vrstice ali besede; brez njih na meji, a nikoli sredi znaka
    let r = ["\n\n", "\n", " "].map((m) => { const i = b.lastIndexOf(m, MEJA - m.length); return i + m.length; }).find((x) => x > 4000) ?? MEJA;
    if (/[\uD800-\uDBFF]/.test(b[r - 1]!)) r -= 1;
    deli.push(b.slice(0, r));
    b = b.slice(r);
  }
  return [...deli.map((besedilo) => ({ vrsta: "stanje" as const, besedilo })), { ...d, besedilo: b }];
}

/** Telefon zavrne cel odgovor, če je kateri koli »besedilo« daljši od 8000 znakov; dnevnik naloge ohrani celoto. */
export function skrajsajZaTelefon<T extends object>(d: T): T {
  const b = (d as { besedilo?: unknown }).besedilo;
  if (typeof b !== "string" || b.length <= 8000) return d;
  return { ...d, besedilo: `${b.slice(0, 7900).replace(/[\uD800-\uDBFF]$/, "")}\n\n(Odgovor je za telefon skrajšan.)` };
}

export class AsistentStreznik {
  private streznik: Server | null = null;
  private readonly naloge = new Map<string, NalogaTelefona>();
  /** odprte ponudbe namestitve programa (zahtevaId -> naloga in program); odobri jih samo podpisana /odobritev naprave, ki je dala nalogo */
  private readonly namestitve = new Map<string, { nalogaId: string; id: string; ime: string }>();
  /** Lokalni model streze eno zahtevo naenkrat (ena delovna postaja, en model v pomnilniku): vprasanja cakajo v vrsti. */
  private vrstaLokalnega: Promise<void> = Promise.resolve();
  private cakaLokalnih = 0;
  /**
   * Naloga 25 N4: id, ki ga /naloga ze obdeluje (od preverjenega podpisa do konca zacni); ustavi = podpisan /ustavi med tem,
   * izid = obljuba prve oddaje (druga oddaja istega id caka nanjo).
   */
  private readonly zacenja = new Map<string, { posiljatelj: string; ustavi: Dokaz | null; izid: Promise<void> }>();
  /**
   * Posiljatelj -> id predloga izdaje, katerega vprasanje je bilo ZADNJI izid, poslan temu posiljatelju. Goli »da« s telefona zazene
   * cevovod izdaje samo ob ujemanju; vsaka druga naloga posiljatelja in vsak izid, poslan posiljatelju, vpis pobrise. Kljuc je seznanjena naprava, zato je mapa majhna.
   */
  private readonly prikazanoVprasanjeIzdaje = new Map<string, string>();
  /** Naloga 25 N3b: posiljatelj + "\n" + id -> cas zapisa (vrstni red vstavljanja = od najstarejsega). */
  private readonly grob = new Map<string, number>();
  private zapisGroba: Promise<void> = Promise.resolve();
  private readonly odprtiZapisi = new Set<Promise<void>>();
  private zadnjeCiscenjeDnevnikov = 0;
  private readonly videni = new Map<string, number>();
  private readonly neznani = new Map<string, number[]>();
  private readonly zahteve = new Map<string, number[]>();
  private readonly zavrnitve = new Map<string, number[]>();
  private readonly povezave = new Map<string, number>();
  private readonly viri = new WeakMap<IncomingMessage, string>();
  private readonly zetonPrehoda: string | null;
  private cilj: { naslov: string; vrata: number; cert: string; odtis: string } | null = null;
  /** Global Link: vticnice TLS iz kanala releja -> vir (overjen s strani transporta); samo te so »oddaljene«. */
  private readonly oddaljeni = new WeakMap<object, { vir: string; kanal: number }>();
  private readonly oddaljeneVticnice = new Set<TLSSocket>();
  private readonly oddaljeniNaVir = new Map<string, number>();
  private stevecKanalov = 0;
  private kontekst: SecureContext | null = null;
  private readonly zagnan: number;
  private readonly zdaj: () => number;
  private readonly dnevnik: (s: string) => void;
  private readonly m: MoznostiStreznika;
  odtis = "";
  private lokalniNaslov = "127.0.0.1";

  constructor(m: MoznostiStreznika) {
    this.m = m;
    this.zdaj = m.zdaj ?? Date.now;
    this.zagnan = this.zdaj();
    this.zetonPrehoda = m.omogociPrehod ? randomBytes(32).toString("base64url") : null;
    this.dnevnik = m.dnevnik ?? ((s) => process.stderr.write(`[lina-asistent] ${s}\n`));
  }

  async zazeni(): Promise<{ naslov: string; vrata: number; odtis: string }> {
    const naslov = (this.m.naslov ?? "127.0.0.1").trim();
    if (!zasebenNaslov(naslov)) throw new Error("Asistentka poslusa samo na 127.0.0.1 ali zasebnem naslovu domacega omrezja.");
    const { cert, key, odtis } = await potrdiloAsistenta(this.m.root);
    this.odtis = odtis;
    // oddaljeni kanali: isto potrdilo; brez ponovnega rokovanja TLS 1.2 (AGENTS.md F5, pregled 18. 11. 2026)
    if (this.m.omogociOddaljeno) this.kontekst = createSecureContext({ cert, key, minVersion: "TLSv1.2", secureOptions: cryptoKonstante.SSL_OP_NO_RENEGOTIATION });
    const lokalni = naslov;
    const s = createServer({ cert, key, minVersion: "TLSv1.2", handshakeTimeout: this.m.rokRokovanja ?? ROK_ROKOVANJA_MS }, (req, res) => { this.zahteva(req, res).catch(() => this.poslji(res, 500, { napaka: "notranja" })); });
    s.headersTimeout = 10_000;
    // naloga 96 (R1-11d): rok telesa je po zahtevi (nastaviRokZahteve: JSON 10 s, fotografija po velikosti); requestTimeout je samo
    // zgornja meja Noda za najdaljso fotografijo. Dolgo poizvedovanje se steje v odgovor, ne v sprejem zahteve.
    s.requestTimeout = NAJDALJSI_ROK_SLIKE_MS;
    s.maxHeadersCount = 30;
    s.maxConnections = NAJVEC_POVEZAV;
    // naloga 87 (R1-3b): headersTimeout ne zajame vticnice, ki po rokovanju ne poslje nicesar (izmerjeno) - brez roka mirovanja bi
    // 8 tihih kanalov releja (ali LAN povezav) za vedno zasedlo mesta; dolgo poizvedovanje caka najvec NAJDLJE_CAKA_S
    s.timeout = this.m.rokMirovanja ?? ROK_MIROVANJA_MS;
    s.on("tlsClientError", () => undefined);
    // surova vticnica pred TLS: omejitev na naslov, preden se zacne drago rokovanje
    s.on("connection", (v: Duplex) => {
      const vticnica = v as Socket;
      const a = vticnica.remoteAddress ?? "";
      const n = (this.povezave.get(a) ?? 0) + 1;
      if (n > (this.zetonPrehoda && this.jeLokalno(a) ? NAJVEC_POVEZAV_PREHOD : NAJVEC_POVEZAV_NA_NASLOV)) { vticnica.destroy(); return; }
      this.povezave.set(a, n);
      vticnica.once("close", () => {
        const m = (this.povezave.get(a) ?? 1) - 1;
        if (m <= 0) this.povezave.delete(a); else this.povezave.set(a, m);
      });
    });
    await new Promise<void>((ok, ne) => {
      s.once("error", ne);
      s.listen(this.m.vrata ?? 0, naslov, () => { s.off("error", ne); ok(); });
    });
    this.streznik = s;
    const a = s.address();
    const vrata = typeof a === "object" && a ? a.port : 0;
    this.lokalniNaslov = lokalni;
    this.cilj = { naslov, vrata, cert, odtis };
    return { naslov, vrata, odtis };
  }

  /** Cilj za oddaljeni prehod v istem procesu; vrne se samo, ce je prehod omogocen in streznik tece. */
  ciljPrehoda(): { naslov: string; vrata: number; cert: string; odtis: string; zeton: string } {
    if (!this.zetonPrehoda || !this.cilj || !this.streznik) throw new Error("Oddaljeni prehod ni omogocen ali streznik ne tece.");
    return { ...this.cilj, zeton: this.zetonPrehoda };
  }

  /**
   * Global Link (naloga 22): kanal releja (rele-lina.server.ts) postane povezava TEGA streznika. TLS opravi streznik sam z
   * istim potrdilom (telefon pripne odtis kot doma), zato transport ne vidi vsebine. [vir] je identiteta, ki jo je overil
   * transport (nikoli naslov na releju ali id iz telesa); omejitve tecejo po »r:<vir>«. Na vticnici je oznaka »oddaljena«:
   * velja samo beli seznam POTI_ODDALJENO, podpis naprave, okno casa in enkratni niz kot doma. Stevca se povecata sele po
   * uspesni gradnji TLSSocket. false = kanal je zavrnjen in zaprt.
   */
  sprejmiOddaljeno(v: Duplex, vir: string): boolean {
    const s = this.streznik;
    const naVir = this.oddaljeniNaVir.get(vir) ?? 0;
    if (!s || !this.kontekst || !this.m.omogociOddaljeno || typeof vir !== "string" || !VIR_PREHODA.test(vir)
      || this.oddaljeneVticnice.size >= NAJVEC_POVEZAV_PREHOD || naVir >= NAJVEC_POVEZAV_NA_NASLOV) {
      v.destroy();
      return false;
    }
    let t: TLSSocket;
    try {
      t = new TLSSocket(v as Socket, { isServer: true, secureContext: this.kontekst, requestCert: false });
    } catch {
      v.destroy();
      return false;
    }
    this.oddaljeni.set(t, { vir, kanal: ++this.stevecKanalov });
    this.oddaljeneVticnice.add(t);
    this.oddaljeniNaVir.set(vir, naVir + 1);
    let sproscen = false;
    const sprosti = () => {
      if (sproscen) return;
      sproscen = true;
      clearTimeout(rok);
      this.oddaljeneVticnice.delete(t);
      const m = (this.oddaljeniNaVir.get(vir) ?? 1) - 1;
      if (m <= 0) this.oddaljeniNaVir.delete(vir); else this.oddaljeniNaVir.set(vir, m);
    };
    const rok = setTimeout(() => t.destroy(), this.m.rokRokovanja ?? ROK_ROKOVANJA_MS);
    t.once("close", sprosti);
    v.once("close", () => t.destroy());
    // obratno ni treba: unicenje TLSSocket na Node 22 zapre tudi zaviti kanal (izmerjeno: preizkus »pregled 3«, mutacija M11 25. 11. 2026)
    t.on("error", () => t.destroy());
    t.once("secure", () => {
      clearTimeout(rok);
      if (this.streznik !== s) { t.destroy(); return; }
      s.emit("secureConnection", t);
    });
    return true;
  }

  /** Zahteva prihaja z istega racunalnika (loopback ali lasten naslov poslusanja). */
  private jeLokalno(addr: string | undefined): boolean {
    if (!addr) return false;
    const a = addr.toLowerCase().startsWith("::ffff:") ? addr.slice(7) : addr;
    return a === "::1" || /^127\./.test(a) || a === this.lokalniNaslov;
  }

  /**
   * F5: vir omejitev za zahtevo prek prehoda. null = navadna zahteva (vir je naslov odjemalca). Glavi prehoda brez omogocenega
   * prehoda, z drugega naslova ali z napacnim zetonom pomenita zavrnitev, ne tihega prepisa vira.
   */
  private virPrehoda(req: IncomingMessage): string | null {
    const z = req.headers[GLAVA_PREHOD];
    const v = req.headers[GLAVA_VIR];
    if (z === undefined && v === undefined) return null;
    if (!this.zetonPrehoda || typeof z !== "string" || typeof v !== "string" || !this.jeLokalno(req.socket.remoteAddress)) throw zavrnjeno();
    const a = Buffer.from(z);
    const b = Buffer.from(this.zetonPrehoda);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw zavrnjeno();
    if (!VIR_PREHODA.test(v)) throw new Napaka(400, "oblika", "Neveljaven vir prehoda.");
    return `p:${v}`;
  }

  ustavi(): Promise<void> {
    const s = this.streznik;
    this.streznik = null;
    for (const n of this.naloge.values()) for (const c of n.cakajo) c();
    for (const t of this.oddaljeneVticnice) t.destroy();
    for (const c of this.cakanjaVprasanj) c.abort();
    if (!s) return Promise.resolve();
    s.closeAllConnections?.();
    // zapisi dnevnika nalog se dokoncajo pred koncem (brez tega bi ustavitev prekinila zapis na disk)
    const zapisi = [...this.odprtiZapisi, this.zapisGroba];
    return new Promise<void>((ok) => s.close(() => ok())).then(() => Promise.all(zapisi)).then(() => undefined);
  }

  private poslji(res: ServerResponse, status: number, telo: unknown): void {
    if (res.headersSent) return;
    const b = Buffer.from(JSON.stringify(telo));
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-length": b.length });
    res.end(b);
  }

  private readonly rokiZahtev = new WeakMap<IncomingMessage, ReturnType<typeof setTimeout>>();

  /** Naloga 96 (R1-11d): rok sprejema telesa te zahteve; ob izteku se nedokoncana zahteva prekine (kot requestTimeout Noda). */
  private nastaviRokZahteve(req: IncomingMessage, ms: number): void {
    clearTimeout(this.rokiZahtev.get(req));
    if (req.complete) return;
    const t = setTimeout(() => { if (!req.complete) req.socket.destroy(); }, ms);
    this.rokiZahtev.set(req, t);
    req.once("end", () => clearTimeout(t));
    req.once("close", () => clearTimeout(t));
  }

  private async zahteva(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // naloga 96 (R1-11d, slepi pregled #1): rok telesa velja od prve vrstice - tudi za zahtevo, zavrnjeno spodaj (403, 429), katere
    // telo tujec poslje pocasi (requestTimeout je zgornja meja fotografije, ne vec 10 s)
    this.nastaviRokZahteve(req, this.m.rokZahteve ?? ROK_ZAHTEVE_MS);
    let vir = req.socket.remoteAddress ?? "";
    // A2: skupni vir vseh kanalov istega transporta (samo oddaljena pot); omejitve tecejo po kanalu IN skupno
    let skupni: string | null = null;
    try {
      // tujec z javnega naslova (preusmeritev vrat, posrednik) ne pride naprej, tudi ce bi streznik kdo izpostavil
      // Global Link: oznako »oddaljena« ima samo vticnica iz sprejmiOddaljeno (nikoli glava ali naslov odjemalca)
      const oddaljen = this.oddaljeni.get(req.socket);
      if (oddaljen === undefined && !zasebenOdjemalec(req.socket.remoteAddress)) throw new Napaka(403, "zavrnjeno", "Samo domace omrezje.");
      if (oddaljen !== undefined && (req.headers[GLAVA_PREHOD] !== undefined || req.headers[GLAVA_VIR] !== undefined)) throw zavrnjeno();
      const prehod = oddaljen !== undefined ? `r:${oddaljen.vir}#${oddaljen.kanal}` : this.virPrehoda(req);
      if (prehod !== null) vir = prehod;
      this.viri.set(req, vir);
      if (oddaljen !== undefined) {
        skupni = `r:${oddaljen.vir}`;
        this.omeji(skupni, NAJVEC_ZAVRNITEV_ODDALJENO_SKUPAJ, NAJVEC_ZAHTEV_ODDALJENO_SKUPAJ);
      }
      this.omeji(vir);
      const url = new URL(req.url ?? "/", "https://lina.invalid");
      // oddaljena naprava: samo beli seznam poti (seznanjanje zahteva lastnika pri racunalniku), tudi ce bi prehod napacno posredoval
      if (prehod !== null && POTI_ODDALJENO.get(url.pathname) !== req.method) throw new NiOddaljeno(403, "zavrnjeno", "Pot ni dovoljena prek oddaljene poti.");
      if (req.method === "GET" && url.pathname === `${POT}/dogodki`) return await this.dogodki(req, res, url);
      if (req.method === "GET" && url.pathname === `${POT}/seznani`) return this.poslji(res, 200, this.stanjeSeznanitve(req, url));
      // NALOGA-112: naslov vticnice samo za neposredno zahtevo iz domacega omrezja (ne prek releja ali prehoda)
      if (req.method === "GET" && url.pathname === `${POT}/stanje`) return this.poslji(res, 200, await this.stanjeSeje(url, prehod === null && oddaljen === undefined ? req.socket.remoteAddress ?? null : null));
      if (req.method === "GET" && url.pathname === `${POT}/dodatki`) return this.poslji(res, 200, await this.stanjeDodatkov(url));
      if (req.method === "GET" && url.pathname === `${POT}/dodatki/n8n`) return this.poslji(res, 200, await this.stanjeN8n(url));
      if (req.method === "GET" && url.pathname === `${POT}/gradnje`) return this.poslji(res, 200, await this.stanjeGradenj(url));
      if (req.method === "GET" && url.pathname === `${POT}/gradnja/apk`) return await this.apkGradnje(url, res);
      // naloga 20: knjiznica slik na telefon - samo doma (ni v POTI_ODDALJENO; Global Link sele po lastnikovem »da«)
      if (req.method === "GET" && url.pathname === `${POT}/slike`) return this.poslji(res, 200, await this.seznamSlik(url));
      if (req.method === "GET" && url.pathname === `${POT}/slika`) return await this.slikaKnjiznice(url, res);
      if (req.method === "GET" && url.pathname === `${POT}/agent-naloge`) return this.poslji(res, 200, await this.stanjeAgentNalog(url));
      if (req.method === "GET" && url.pathname === `${POT}/agent-vprasanja`) return this.poslji(res, 200, await this.stanjeVprasanjAgentov(url, res));
      if (req.method === "GET" && url.pathname === `${POT}/agent-vprasanje/slika`) return await this.slikaVprasanjaAgenta(url, res);
      if (req.method !== "POST") throw new Napaka(url.pathname.startsWith(POT) ? 405 : 404, "ni", "Ni take poti.");
      if (url.pathname === POT_SLIKA_KONTROLE) return this.poslji(res, 200, await this.slikaKontrole(req));
      if (url.pathname === POT_DATOTEKA) return this.poslji(res, 200, await this.datotekaTelefona(req));
      const telo = await this.telo(req, url.pathname === `${POT}/sinhron` ? NAJVEC_TELO_SINHRON : url.pathname === `${POT}/kljuci` ? NAJVEC_TELO_KLJUCEV : url.pathname === `${POT}/lokalni-model` ? NAJVEC_TELO_LOKALNI_MODEL : NAJVEC_TELO);
      const izid = url.pathname === `${POT}/naloga` ? await this.naloga(telo)
        : url.pathname === `${POT}/odobritev` ? await this.odobritev(telo)
          : url.pathname === `${POT}/ustavi` ? await this.ustavitev(telo)
          : url.pathname === `${POT}/nadaljuj` ? await this.nadaljevanje(telo)
            : url.pathname === `${POT}/seznani` ? await this.seznani(telo)
              : url.pathname === `${POT}/koda/zacni` ? await this.kodaZacni(vir, telo)
                : url.pathname === `${POT}/koda/spake` ? this.kodaSpake(telo)
                  : url.pathname === `${POT}/koda/potrdi` ? await this.kodaPotrdi(telo)
                    : url.pathname === `${POT}/koda/odpovej` ? this.kodaOdpovej(telo)
                      : url.pathname === `${POT}/seznani/klici` ? await this.klici(telo)
                        : url.pathname === `${POT}/sinhron` ? await this.sinhron(telo)
                        : url.pathname === `${POT}/kljuci` ? await this.kljuciMozganov(telo)
                        : url.pathname === `${POT}/racunalnik/seznani` ? await this.seznaniRacunalnik(telo, req.socket.remoteAddress)
                        : url.pathname === `${POT}/racunalnik/odstrani` ? await this.odstraniRacunalnikZahteva(telo)
                          : url.pathname === `${POT}/dodatek` ? await this.dodatek(telo)
                            : url.pathname === `${POT}/dodatki/n8n/predlog` ? await this.predlogN8n(telo)
                              : url.pathname === `${POT}/dodatki/n8n/potrdi` ? await this.potrdiN8n(telo)
                                : url.pathname === `${POT}/gradnja/predlog` ? await this.predlogGradnje(telo)
                              : url.pathname === `${POT}/gradnja/potrdi` ? await this.potrdiGradnjo(telo)
                                : url.pathname === `${POT}/agent-naloga/dodeli` ? await this.dodeliAgentNalogo(telo)
                                  : url.pathname === `${POT}/agent-naloga/preklici` ? await this.prekliciAgentNalogo(telo)
                                  : url.pathname === `${POT}/ustavi-vse` ? await this.ustaviVse(telo)
                                  : url.pathname === `${POT}/lokalni-model` ? await this.lokalniModel(telo)
                                    : url.pathname === `${POT}/agent-vprasanje/odgovor` ? await this.odgovorVprasanjaAgenta(telo)
                                    : null;
      if (!izid) throw new Napaka(404, "ni", "Ni take poti.");
      this.poslji(res, izid.status, izid.telo);
    } catch (e) {
      const n = e instanceof Napaka ? e : e instanceof NapakaKode ? new Napaka(e.status, e.koda, e.message) : new Napaka(500, "notranja", "Notranja napaka.");
      if ((n.status === 401 || n.status === 403) && !(e instanceof NiOddaljeno)) {
        this.zabeleziZavrnitev(vir);
        if (skupni !== null) this.zabeleziZavrnitev(skupni);
      }
      if (!(e instanceof Napaka) && !(e instanceof NapakaKode)) this.dnevnik(`napaka: ${(e as Error).message}`);
      this.poslji(res, n.status, { napaka: n.koda, sporocilo: n.message, ...n.dodatno });
    }
  }

  private async telo(req: IncomingMessage, meja = NAJVEC_TELO): Promise<Record<string, unknown>> {
    const tip = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (tip !== "application/json") throw new Napaka(415, "tip", "Telo mora biti application/json.");
    // naloga 96 (R1-11d): vecje telo (sinhron do 768 KiB, kljuci) dobi rok po velikosti pri NAJMANJSI_PRETOK_SLIKE_BS (najvec ~34 s,
    // kot je prej dal Nodov pregled roka na 30 s); meja je meja te poti, zato tujec z velikim Content-Length roka ne podaljsa
    const dolzina = Number(req.headers["content-length"] ?? 0);
    if (Number.isFinite(dolzina) && dolzina > 0) {
      this.nastaviRokZahteve(req, (this.m.rokZahteve ?? ROK_ZAHTEVE_MS) + Math.ceil(Math.min(dolzina, meja) / (this.m.pretokSlike ?? NAJMANJSI_PRETOK_SLIKE_BS)) * 1000);
    }
    const kosi: Buffer[] = [];
    let n = 0;
    for await (const k of req) {
      n += (k as Buffer).length;
      if (n > meja) throw new Napaka(413, "prevelik", "Telo je preveliko.");
      kosi.push(k as Buffer);
    }
    const besedilo = Buffer.concat(kosi).toString("utf8");
    try {
      const v = JSON.parse(besedilo) as unknown;
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      // spodaj
    }
    throw new Napaka(400, "oblika", "Telo ni veljaven JSON objekt.");
  }

  private kanal() {
    return (this.m.preberiKanal ?? preberiKanal)(this.m.root);
  }

  /** Podpis naprave s seznama kanala v oknu, ne pred zagonom, enkratni niz ze ni bil uporabljen (isto kot kanal). */
  private async preveri(posiljatelj: unknown, t: Record<string, unknown>, niz: (cas: number, e: string) => string): Promise<Dokaz> {
    if (typeof posiljatelj !== "string" || !ID_NAPRAVE.test(posiljatelj)) throw new Napaka(400, "oblika", "Neveljaven posiljatelj.");
    const { cas, enkratni, podpis } = t;
    if (!Number.isSafeInteger(cas) || typeof enkratni !== "string" || !ENKRATNI.test(enkratni) || typeof podpis !== "string") {
      throw new Napaka(400, "oblika", "Manjka cas, enkratni niz ali podpis.");
    }
    this.predPreverba(t);
    const kljuc = (await this.kanal()).dovoljene.get(posiljatelj);
    return this.preveriSKljucem(kljuc, t, niz);
  }

  /** T1-N6: poceni preverbe (okno casa, ne pred zagonom, enkratni niz) PRED branjem in desifriranjem kanal-claude.json. */
  private predPreverba(t: Record<string, unknown>): void {
    const { cas, enkratni } = t;
    if (!Number.isSafeInteger(cas) || typeof enkratni !== "string" || !ENKRATNI.test(enkratni)) throw new Napaka(400, "oblika", "Manjka cas, enkratni niz ali podpis.");
    const zdaj = this.zdaj();
    const c = cas as number;
    if (Math.abs(zdaj - c) > OKNO_PODPISA_MS || c < this.zagnan || this.videni.has(enkratni)) throw zavrnjeno();
  }

  private oknoMinute(m: Map<string, number[]>, naslov: string, vstavi: boolean): number {
    const t = this.zdaj();
    const s = (m.get(naslov) ?? []).filter((x) => t - x < 60_000);
    if (vstavi) s.push(t);
    if (s.length) m.set(naslov, s); else m.delete(naslov);
    if (m.size > 2000) for (const [k, v] of m) if (!v.some((x) => t - x < 60_000)) m.delete(k);
    return s.length;
  }

  /** T1-N6: zahtev z naslova, ki je presegel mejo zahtev ali zavrnitev, dobi 429 PRED vsakim branjem diska ali preverbo podpisa. */
  private omeji(naslov: string, mejaZavrnitev = NAJVEC_ZAVRNITEV_NA_MINUTO, mejaZahtev = NAJVEC_ZAHTEV_NA_MINUTO): void {
    if (this.oknoMinute(this.zavrnitve, naslov, false) >= mejaZavrnitev) throw new Napaka(429, "prevec", "Prevec zavrnjenih zahtev.");
    if (this.oknoMinute(this.zahteve, naslov, true) > mejaZahtev) throw new Napaka(429, "prevec", "Prevec zahtev.");
  }

  private zabeleziZavrnitev(naslov: string): void {
    this.oknoMinute(this.zavrnitve, naslov, true);
  }

  /** Preverba s podanim kljucem (seznanjanje: kljuc, ki ga telefon sele prinasa). */
  private preveriSKljucem(kljuc: string | undefined, t: Record<string, unknown>, niz: (cas: number, e: string) => string): Dokaz {
    const { cas, enkratni, podpis } = t;
    if (!Number.isSafeInteger(cas) || typeof enkratni !== "string" || !ENKRATNI.test(enkratni) || typeof podpis !== "string") {
      throw new Napaka(400, "oblika", "Manjka cas, enkratni niz ali podpis.");
    }
    const zdaj = this.zdaj();
    const c = cas as number;
    for (const [e, v] of this.videni) if (zdaj - v > OKNO_PODPISA_MS) this.videni.delete(e);
    if (!kljuc || Math.abs(zdaj - c) > OKNO_PODPISA_MS || c < this.zagnan || this.videni.has(enkratni)) throw zavrnjeno();
    if (!preveriPodpisNaprave(kljuc, niz(c, enkratni), podpis)) throw zavrnjeno();
    this.videni.set(enkratni, c);
    return { cas: c, enkratni, podpis };
  }

  private async naloga(t: Record<string, unknown>) {
    const { id, posiljatelj, besedilo } = t;
    if (typeof id !== "string" || !ID_NALOGE_TELEFONA.test(id)) throw new Napaka(400, "oblika", "Id naloge mora imeti 22-64 znakov [A-Za-z0-9_-].");
    if (typeof besedilo !== "string" || !besedilo.trim() || besedilo.length > NAJVEC_ZNAKOV || !praviUnicode(besedilo)) {
      throw new Napaka(400, "oblika", "Besedilo je prazno, predolgo ali ni veljaven Unicode.");
    }
    // NALOGA-76: med »Ustavi vse« nova naloga s telefona ne zacne (in ne odpre seje Claude Code). Zastavica se prebere pred podpisom (brez
    // novega await med podpisom in rezervacijo), zavrnitev pa sele po podpisu (nepodpisan posiljatelj ne izve, da je ustavljeno).
    const ustavljeno = await ustavljenoVse(this.m.root);
    const dokaz = await this.preveri(posiljatelj, t, (c, e) => nizNaloge(id, posiljatelj as string, besedilo, c, e));
    if (ustavljeno) throw new Napaka(423, "ustavljeno", "Lastnik je ustavil vse (»Ustavi vse«); nadaljuje lahko samo na racunalniku.");
    // po ponovnem zagonu: id, ki je ze bil sprejet ali preklican (dnevnik na disku), se ne izvede znova
    if (!this.naloge.has(id) && !this.zacenja.has(id) && (await this.zeVDnevniku(id, posiljatelj as string))) throw new Napaka(409, "obstaja", "Naloga s tem id ze obstaja.");
    // priklop istega id še teče: počakaj izid (neuspel priklop ne sme dati 409 za nalogo, ki je ni)
    await this.naloge.get(id)?.priklop;
    // naloga 25 N4: od tu do rezervacije brez await - dve socasni oddaji istega id: ena izvedba, druga 409 »obstaja«
    const obstaja = () => new Napaka(409, "obstaja", "Naloga s tem id ze obstaja.");
    const tece = this.zacenja.get(id);
    // slepi pregled 25 (1b): druga oddaja dobi izid prve - 409 sele, ko je prva res sprejeta; ob 503 isti 503 (telefon odda znova)
    if (tece) { await tece.izid; throw obstaja(); }
    if (this.vGrobu(posiljatelj as string, id) || this.naloge.has(id)) throw obstaja();
    this.pocisti();
    if (this.naloge.size + this.zacenja.size >= NAJVEC_NALOG) throw new Napaka(429, "prevec", "Prevec nalog hkrati.");
    const rez = { posiljatelj: posiljatelj as string, ustavi: null as Dokaz | null, izid: Promise.resolve() };
    this.zacenja.set(id, rez);
    rez.izid = (async () => {
      // 1-klik cevovod izdaje (Lina 0.2.23): lastnik lahko zahteva ali potrdi izdajo neposredno s telefona (LAN / Global Link)
      const predlogIzdaje = await cakajociPredlogIzdaje(this.m.root).catch(() => null);
      if (predlogIzdaje && (jePotrditevIzdaje(besedilo) || jeZavrnitevIzdaje(besedilo))) {
        if (rez.ustavi) throw obstaja();
        const n: NalogaTelefona = { posiljatelj: posiljatelj as string, dogodki: [], koncano: false, cas: this.zdaj(), odprte: new Map(), cakajo: new Set() };
        this.naloge.set(id, n);
        if (jeZavrnitevIzdaje(besedilo)) {
          this.prikazanoVprasanjeIzdaje.clear(); // predloga ni vec: vpisi vseh posiljateljev so zanj
          await pocistiPredlogIzdaje(this.m.root);
          this.dogodek(id, { vrsta: "izid", ok: true, besedilo: "Cevovod izdaje je preklican." });
          return;
        }
        // »da« velja samo takoj za vprasanjem izdaje, poslanim TEMU posiljatelju (kot pogovor na racunalniku): sicer je bil
        // namenjen cemu drugemu - cevovod se ne zazene, posiljatelj dobi vprasanje in ga potrdi z naslednjim »da«
        if (this.prikazanoVprasanjeIzdaje.get(posiljatelj as string) !== predlogIzdaje.id) {
          this.dogodek(id, { vrsta: "izid", ok: true, besedilo: vprasanjeZaPotrditevIzdaje(predlogIzdaje) });
          this.prikazanoVprasanjeIzdaje.set(posiljatelj as string, predlogIzdaje.id); // po izidu: vsak izid vpis pobrise (dodajDogodek)
          return;
        }
        this.prikazanoVprasanjeIzdaje.clear(); // cevovod predlog porabi: vpisi zanj ne veljajo vec
        this.dogodek(id, { vrsta: "stanje", besedilo: "Potrditev s telefona sprejeta — zaganjam cevovod izdaje (CodeRabbit -> git push -> GitHub CI -> paket -> namestitev) ..." });
        void potrdiInIzvediIzdajo(this.m.root, {
          obKoraku: (s) => this.dogodek(id, { vrsta: "stanje", besedilo: s }),
        })
          .then((r) => {
            this.dogodek(id, { vrsta: "izid", ok: r.ok, besedilo: r.besedilo });
          })
          .catch((e: unknown) => {
            this.dogodek(id, { vrsta: "izid", ok: false, besedilo: `Napaka cevovoda izdaje: ${String(e instanceof Error ? e.message : e).slice(0, 300)}` });
          });
        return;
      }
      // vsaka druga naloga tega posiljatelja: vprasanje izdaje ni vec njegov zadnji izid
      this.prikazanoVprasanjeIzdaje.delete(posiljatelj as string);
      if (jeZahtevaCevovodaIzdaje(besedilo)) {
        if (rez.ustavi) throw obstaja();
        const n: NalogaTelefona = { posiljatelj: posiljatelj as string, dogodki: [], koncano: false, cas: this.zdaj(), odprte: new Map(), cakajo: new Set() };
        this.naloge.set(id, n);
        const { predlog, vprasanje } = await pripraviPredlogIzdaje(this.m.root, besedilo);
        this.dogodek(id, { vrsta: "izid", ok: true, besedilo: vprasanje });
        if (predlog) this.prikazanoVprasanjeIzdaje.set(posiljatelj as string, predlog.id); // po izidu, glej dodajDogodek
        return;
      }
      // Samostojno delovanje Line s telefona:
      // 1) namenske programerske ali datotecne naloge v omejeni mapi ~/Lina-naloge/... brez zunanjega Claude Code -> zacniProgramerskoNalogo,
      // 2) vse ostale naloge (vkljucno z analizo, branjem/pisanjem datotek v dovoljenih mapah, gradnjo in orodji) gredo naravnost v
      //    this.m.izvajalec (IzvajalecLina -> IzvajalecOrkestrator s pravimi orodji, ali Claude Code ob izrecni omembi "claude").
      const zahtevaClaude = /\bclaude\s*code\b/i.test(besedilo);
      // lastnik 20. 12. 2026 (»odpri program photocraft« je sel v programerski cikel s tremi vprasanji): kratka pot brez ukazne vrstice
      const program = !zahtevaClaude ? zaznajOdpiranjePrograma(besedilo) : null;
      if (program) {
        const r = await (this.m.odpriProgram ?? odpriProgramPoImenu)(program.ime, { izrecno: program.izrecno, namen: program.namen, lahko: () => !rez.ustavi }).catch(() => null);
        if (rez.ustavi) throw obstaja();
        // null: ni programa ne podobnega - ukaz ni bil za program, naloga gre naprej po obicajni poti
        if (r) {
          // samostojna: /ustavi jo konca takoj (ni v izvajalcu)
          this.naloge.set(id, { posiljatelj: posiljatelj as string, samostojna: true, dogodki: [], koncano: false, cas: this.zdaj(), odprte: new Map(), cakajo: new Set() });
          if (r.namesti) {
            // lastnik 20. 12. 2026: programa ni - ponudba s Flathuba, namesti se sele po podpisani odobritvi s telefona
            const zahtevaId = Array.from(randomBytes(5), (b) => "abcdefghijkmnopqrstuvwxyz"[b % 25]).join("");
            const orodje = "namesti_program";
            const predogled = `${r.namesti.ime} (${r.namesti.id}) s Flathuba, samo za vaš uporabniški račun, brez gesla`;
            const opis = r.besedilo.replace(/ Potrdite na telefonu\.$/, "");
            this.namestitve.set(zahtevaId, { nalogaId: id, id: r.namesti.id, ime: r.namesti.ime });
            this.dogodek(id, { vrsta: "odobritev", zahtevaId, orodje, predogled, opis, zgostitev: zgostitevPrikaza(orodje, predogled, opis) });
            return;
          }
          this.dogodek(id, { vrsta: "izid", ok: r.ok, besedilo: r.besedilo });
          return;
        }
      }
      const samostojna = !zahtevaClaude ? (zaznajProgramerskoNalogo(besedilo) ?? zaznajDatotecnoNalogo(besedilo)) : null;
      if (samostojna) {
        if (rez.ustavi) throw obstaja();
        const nacrtMoz = await (this.m.izbiraMozganov ?? nacrtMozganov)(this.m.root, { besedilo }, { zaupno: false }).catch(() => null);
        const osnovni = (await pogovorBrain(this.m.root).catch(() => null)) ?? (await activeBrain(this.m.root).catch(() => null));
        const veriga = [
          ...(nacrtMoz?.red ?? []),
          ...(osnovni ? await verigaAsistentke(this.m.root, osnovni, { zaupno: false }).catch(() => []) : []),
        ].filter((b, i, a) => a.findIndex((x) => x.provider === b.provider && b.model === x.model) === i);
        if (veriga.length > 0) {
          // D2: /ustavi med izbiro mozganov (await zgoraj) - naloga se ne zacne
          if (rez.ustavi) throw obstaja();
          const n: NalogaTelefona = { posiljatelj: posiljatelj as string, samostojna: true, dogodki: [], koncano: false, cas: this.zdaj(), odprte: new Map(), cakajo: new Set() };
          this.naloge.set(id, n);
          const pokliciVerigo = async (system: string, text: string) => {
            let zadnjaNapaka = "ni ponudnika";
            for (const b of veriga) {
              const r = await callProvider({ ...b, system, text, maxTokens: 4096, najvecZnakov: 16_000, najvecVhoda: 24_000, timeoutMs: 90_000, vsebinaKlica: false });
              if (r.ok) return { ok: true as const, text: hideSecret(r.text, b.key) };
              zadnjaNapaka = hideSecret(r.sporocilo, b.key);
            }
            return { ok: false as const, sporocilo: zadnjaNapaka };
          };
          let zacetek: string;
          try {
            zacetek = await (this.m.zacniProgramersko ?? zacniProgramerskoNalogo)(
              this.m.root,
              besedilo,
              samostojna,
              { model: pokliciVerigo, izidObZavrnitvi: true },
              async (izidBesedilo) => {
                this.dogodek(id, { vrsta: "izid", ok: /uspelo je \d+ od \d+|datoteke sem zapisala|i wrote the files/i.test(izidBesedilo), besedilo: izidBesedilo });
              },
            );
          } catch (e) {
            // brez tega je mrtva naloga ostala v this.naloge in ponovno posiljanje je dobilo 409 »obstaja«
            this.naloge.delete(id);
            throw e;
          }
          // zavrnitev (zasedeno, neuspela mapa) je ze izid: stanje za njim ne pride
          if (!this.naloge.get(id)?.koncano) this.dogodek(id, { vrsta: "stanje", besedilo: zacetek });
          return;
        }
      }
      const ok = await this.m.izvajalec.razpolozljiv().catch(() => false);
      // N6c/d: /ustavi je prisel med cakanjem na sejo - naloga se ne zacne in seja se zanjo ne odpira (slepi pregled 25, 2)
      if (rez.ustavi) throw obstaja();
      if (!ok) {
        // naloga 18: podpis naprave s seznama kanala (vsak dodan telefon, tudi prek releja) je ze preverjen (preveri zgoraj) - samo ta pot
        // sme odpreti sejo; to NI clanstvo ozjega kroga Safeer Linka. Naloga se ne zadrzi (glej odpriSejoClaude)
        const z = this.m.odpriSejoClaude ? await this.m.odpriSejoClaude().catch(() => ({ ok: false as const, razlog: "napaka" as const })) : null;
        throw new Napaka(503, "claude-code-ni", "Seja Claude Code na racunalniku ni odprta ali ni dosegljiva.", {
          stanje: { claudeCode: "zaprta", ...(z ? { zagon: z.ok ? "odpira" : z.razlog } : {}) },
        });
      }
      const n: NalogaTelefona = { posiljatelj: posiljatelj as string, dogodki: [], koncano: false, cas: this.zdaj(), odprte: new Map(), cakajo: new Set() };
      this.naloge.set(id, n);
      // izvor je vedno »asistent«: ta streznik je samo pot asistentke, iz poti klica do njega ni poti
      const naloga: Naloga = { id, besedilo, posiljatelj: posiljatelj as string, izvor: "asistent", dokaz };
      try {
        // slepi pregled 25 (1): izvajalec tik pred oddajo v sejo preveri preklic - /ustavi med zacni nalogo prepreci, ne ustavi
        await this.m.izvajalec.zacni(naloga, (d) => this.dogodek(id, d), () => rez.ustavi !== null);
      } catch (e) {
        this.naloge.delete(id);
        if (rez.ustavi) throw obstaja();
        // besedilo napake izvajalca (npr. pot vticnice v domaci mapi) gre samo v dnevnik; telefon dobi stalno besedilo (pregled 0225 A-17)
        this.dnevnik(`naloga ni zacela: ${(e as Error).message.slice(0, 300)}`);
        throw new Napaka(503, "claude-code-ni", "Seja Claude Code naloge ni sprejela ali ni dosegljiva.");
      }
    })();
    rez.izid.catch(() => undefined);
    try {
      await rez.izid;
    } finally {
      this.zacenja.delete(id);
    }
    // /ustavi, ki se je razresil po oddaji v sejo (zacni ze koncan, ta nadaljevanje se ne): naloga se ustavi takoj
    if (rez.ustavi) {
      const n = this.naloge.get(id);
      // D2: samostojne naloge ni v izvajalcu (prej je sla ustavitev v sejo Claude Code, ki naloge ne pozna)
      if (n?.samostojna) { this.koncajUstavljeno(id, n); n.ustavljena = true; }
      else await this.ustaviPozneje(id, rez.ustavi);
    }
    // sprejeta naloga gre v dnevnik na disku, preden telefon dobi 202
    const sprejeta = this.naloge.get(id);
    if (sprejeta) await this.zacniDnevnik(id, sprejeta);
    return { status: 202, telo: { id } };
  }

  /** Telefon dobi natanko en konec ustavljene samostojne naloge; klicatelj nato nastavi `ustavljena` (poznejsi dogodki se zavrzejo). */
  private koncajUstavljeno(id: string, n: NalogaTelefona): void {
    // ponudba namestitve ustavljene naloge ne velja vec (pregled 20. 12.: pozna odobritev je sicer namestila)
    for (const [z, nm] of this.namestitve) if (nm.nalogaId === id) { this.namestitve.delete(z); n.odprte.delete(z); }
    n.namestitev?.abort();
    if (!n.koncano && !n.ustavljena) this.dogodek(id, { vrsta: "izid", ok: false, besedilo: "Naloga je ustavljena." });
  }

  /**
   * CRR3-3: telefon je za /ustavi ze dobil 202 in ga ne poslje vec - neuspela ustavitev (seja se znova povezuje) se ponavlja, dokler
   * ne uspe, streznik tece, naloga obstaja IN podpis telefona se velja (OKNO_PODPISA_MS: starejsega kanal zavrne, naloga bi tekla naprej,
   * Lina pa bi jo stela za ustavljeno). Napaka gre v dnevnik enkrat, opustitev tudi.
   */
  private async ustaviPozneje(id: string, dokaz: Dokaz, prvic = true): Promise<void> {
    try {
      await this.m.izvajalec.ustavi(id, dokaz);
    } catch (e) {
      if (prvic) this.dnevnik(`ustavitev po zacetku ni uspela: ${(e as Error).message.slice(0, 300)}`);
      setTimeout(() => {
        if (!this.streznik || !this.naloge.has(id)) return;
        // okno se preveri ob poskusu (tudi po spanju racunalnika) in v obe smeri ure, kot kanal (slepi pregled 26r krog 3, K3-3)
        if (Math.abs(this.zdaj() - dokaz.cas) >= OKNO_PODPISA_MS) {
          this.dnevnik("ustavitev po zacetku opuscena: podpis telefona je za kanal prestar");
          return;
        }
        void this.ustaviPozneje(id, dokaz, false);
      }, ponovitevUstavitve.ms).unref?.();
    }
  }

  /** Naloga 25 N3b: grob preklicanih id (samo ta naprava, rok ROK_GROBA_MS, omejeno na napravo in skupaj). */
  private vGrobu(posiljatelj: string, id: string): boolean {
    const t = this.zdaj();
    for (const [k, v] of this.grob) if (t - v > ROK_GROBA_MS) this.grob.delete(k);
    return this.grob.has(`${posiljatelj}\n${id}`);
  }

  private vGrob(posiljatelj: string, id: string): void {
    const kljuc = `${posiljatelj}\n${id}`;
    this.vGrobu(posiljatelj, id);
    this.grob.delete(kljuc);
    const predpona = `${posiljatelj}\n`;
    const svoji = [...this.grob.keys()].filter((k) => k.startsWith(predpona));
    // najprej izrine najstarejse iste naprave, tako da ena naprava ne izrine groba druge
    const izrinjeni = svoji.slice(0, Math.max(0, svoji.length - NAJVEC_GROB_NA_NAPRAVO + 1));
    for (const k of izrinjeni) this.grob.delete(k);
    while (this.grob.size >= NAJVEC_GROB) {
      const k = this.grob.keys().next().value as string;
      izrinjeni.push(k);
      this.grob.delete(k);
    }
    for (const k of izrinjeni) {
      // izrinjen grob izgine tudi z diska (sicer bi po zagonu veljal dlje kot v pomnilniku)
      const [p, i] = k.split("\n");
      this.zapisGroba = this.zapisGroba.then(() => unlink(this.potGroba(p, i))).catch(() => undefined);
    }
    this.grob.set(kljuc, this.zdaj());
    this.grobNaDisk(posiljatelj, id);
  }

  /**
   * Priklop naloge iz zapisa orkestratorja. Zapis v this.naloge nastane pred prvim await, zato sočasna poizvedba najde isti zapis
   * (en priklop na id); preklicana (grob) ali pravkar oddana naloga se ne priklopi.
   */
  private async priklopi(id: string, posiljatelj: string, od: number): Promise<NalogaTelefona | undefined> {
    const obnovi = this.m.izvajalec.obnovi?.bind(this.m.izvajalec);
    if (this.zacenja.has(id) || this.vGrobu(posiljatelj, id)) return undefined;
    this.pocisti();
    // polna tabela ni »ni take naloge«: telefon poskusi znova, /ustavi id-ja ne zapiše v grob
    if (this.naloge.size + this.zacenja.size >= NAJVEC_NALOG) throw new Napaka(429, "prevec", "Prevec nalog hkrati.");
    const n: NalogaTelefona = { posiljatelj, dogodki: [], koncano: false, cas: this.zdaj(), odprte: new Map(), cakajo: new Set(), stOsnova: od };
    this.naloge.set(id, n);
    // napaka branja zapisov ni »ni take naloge«: 503 (telefon poskusi znova), brez groba
    n.priklop = (async () => {
      // preklican id te naprave (grob na disku v roku): ni priklopa
      const g = await this.preberiDnevnik(id, posiljatelj);
      if (g && this.zdaj() - g.cas <= ROK_GROBA_MS && (g.cas < this.zagnan || this.vGrobu(posiljatelj, id))) return false;
      const z = await this.preberiDnevnik(id);
      // tuja naloga: ni priklopa
      if (z && z.posiljatelj !== posiljatelj) return false;
      if (z) {
        // stara odobritev z id-jem, ki ga telefon zavrne (pred 0.2.39), bi mu zavrgla cel odgovor
        n.dogodki = z.dogodki.filter((d) => d.vrsta !== "odobritev" || ID_ODOBRITVE.test(d.zahtevaId));
        n.vDnevniku = 1 + z.dogodki.length;
        for (const d of z.dogodki) {
          if (d.vrsta === "izid") n.koncano = true;
          else if (d.vrsta === "stanje" && d.tip) n.koncano = false;
        }
        // koncana naloga: izid je v dnevniku, izvajalec je ne priklaplja (drugi izid bi bil podvojen)
        if (n.koncano) return true;
      }
      if (obnovi && (await obnovi(id, posiljatelj, (d) => this.dogodek(id, d)))) {
        if (!z) void this.zacniDnevnik(id, n);
        return true;
      }
      if (!z) return false;
      // naloga je bila sprejeta, a je ob ponovnem zagonu nihce vec ne vodi (samostojna naloga ali izgubljen zapis): telefon dobi jasen konec
      this.dogodek(id, { vrsta: "izid", ok: false, besedilo: "Naloga se je ob ponovnem zagonu Line prekinila; stanje preveri na računalniku." });
      return true;
    })().catch(() => { n.priklopNapaka = true; return false; });
    const ok = await n.priklop;
    delete n.priklop;
    if (!ok && this.naloge.get(id) === n) this.naloge.delete(id);
    if (n.priklopNapaka) throw napakaPriklopa();
    return ok ? n : undefined;
  }

  /** Sočasna zahteva počaka priklop, ki ga je začela druga: napaka branja je 503 tudi zanjo (ne »ni take naloge«, ne grob). */
  private async pocakajPriklop(n: NalogaTelefona | undefined): Promise<NalogaTelefona | undefined> {
    if (!n?.priklop || (await n.priklop)) return n;
    if (n.priklopNapaka) throw napakaPriklopa();
    return undefined;
  }

  private potDnevnika(id: string): string {
    return path.join(this.m.root, MAPA_DNEVNIKA_NALOG, `${id}.jsonl`);
  }

  /** Preklic pred nalogo: loceno po napravi (preklic ene naprave ne prepise dnevnika ali groba druge). */
  private potGroba(posiljatelj: string, id: string): string {
    return path.join(this.m.root, MAPA_DNEVNIKA_NALOG, `${id}.${posiljatelj}.grob`);
  }

  /** Vrstica dnevnika s podpisom (HMAC s kljucem celovitosti Line, kot zapisi orkestratorja); podpis veze tudi id naloge. */
  private async podpisanaVrstica(id: string, x: object): Promise<string> {
    const { podpisStanja } = await import("./orkestrator.server.ts");
    return JSON.stringify({ ...x, podpis: await podpisStanja(this.m.root, { ...x, id }, "naloge-telefona") });
  }

  private async preverjenaVrstica(id: string, v: string): Promise<Record<string, unknown> | null> {
    try {
      const x = JSON.parse(v) as Record<string, unknown>;
      if (!x || typeof x !== "object" || typeof x.podpis !== "string") return null;
      const { podpis, ...brez } = x;
      const { podpisStanja } = await import("./orkestrator.server.ts");
      const pricakovan = Buffer.from(await podpisStanja(this.m.root, { ...brez, id }, "naloge-telefona"));
      const dan = Buffer.from(podpis as string);
      return dan.length === pricakovan.length && timingSafeEqual(dan, pricakovan) ? brez : null;
    } catch {
      return null;
    }
  }

  /** Vrstice v vrsti (ena naloga = ena veriga pisanj); napaka pisanja gre v dnevnik, naloga tece naprej. */
  private vDnevnik(n: NalogaTelefona, delo: () => Promise<void>): Promise<void> {
    const z = (n.zapis ?? Promise.resolve()).then(delo).catch((e: unknown) => this.dnevnik(`dnevnik naloge: ${String((e as Error)?.message ?? e).slice(0, 200)}`));
    n.zapis = z;
    // ustavitev pocaka tudi zapise nalog, ki so ze odstranjene iz pomnilnika
    this.odprtiZapisi.add(z);
    void z.then(() => this.odprtiZapisi.delete(z));
    return z;
  }

  /** Sprejeta naloga: glava (naprava) in dosedanji dogodki na disk; poznejsi dogodki se dopisujejo. */
  private zacniDnevnik(id: string, n: NalogaTelefona): Promise<void> {
    if (n.vDnevniku !== undefined) return n.zapis ?? Promise.resolve();
    const zapisi = [{ posiljatelj: n.posiljatelj, cas: this.zdaj() }, ...n.dogodki];
    n.vDnevniku = zapisi.length;
    const pot = this.potDnevnika(id);
    return this.vDnevnik(n, async () => {
      const vrstice = await Promise.all(zapisi.map((x) => this.podpisanaVrstica(id, x)));
      await mkdir(path.dirname(pot), { recursive: true, mode: 0o700 });
      await writeFile(pot, vrstice.join("\n") + "\n", { mode: 0o600 });
    });
  }

  private dopisiDnevnik(id: string, n: NalogaTelefona, d: DogodekTelefona): void {
    if (n.vDnevniku === undefined) return;
    n.vDnevniku += 1;
    const pot = this.potDnevnika(id);
    // dnevnik ne raste brez meje: ob dvakratni meji se prepise z zadnjimi dogodki iz pomnilnika
    if (n.vDnevniku > 2 * NAJVEC_DOGODKOV) {
      const zapisi = [{ posiljatelj: n.posiljatelj, cas: this.zdaj() }, ...n.dogodki];
      n.vDnevniku = zapisi.length;
      void this.vDnevnik(n, async () => {
        const vrstice = await Promise.all(zapisi.map((x) => this.podpisanaVrstica(id, x)));
        await writeFile(`${pot}.nov`, vrstice.join("\n") + "\n", { mode: 0o600 });
        await zamenjajDatoteko(`${pot}.nov`, pot);
      });
      return;
    }
    void this.vDnevnik(n, async () => appendFile(pot, (await this.podpisanaVrstica(id, d)) + "\n", { mode: 0o600 }));
  }

  /** Preklic pred nalogo (grob) se zapise tudi na disk; po zagonu velja do ROK_GROBA_MS. */
  private grobNaDisk(posiljatelj: string, id: string): void {
    const pot = this.potGroba(posiljatelj, id);
    const glava = { posiljatelj, cas: this.zdaj(), grob: true };
    this.zapisGroba = this.zapisGroba.then(async () => {
      const vrstica = await this.podpisanaVrstica(id, glava);
      await mkdir(path.dirname(pot), { recursive: true, mode: 0o700 });
      await writeFile(pot, vrstica + "\n", { mode: 0o600 });
    }).catch(() => undefined);
  }

  /** Dnevnik naloge z diska; pokvarjene vrstice (npr. prekinjen zapis) se preskocijo. null = ga ni ali je neberljiv. */
  private async preberiDnevnik(id: string, grobOd?: string): Promise<{ posiljatelj: string; cas: number; grob: boolean; dogodki: DogodekTelefona[] } | null> {
    const besedilo = await readFile(grobOd ? this.potGroba(grobOd, id) : this.potDnevnika(id), "utf8").catch(() => null);
    if (besedilo === null) return null;
    // nepodpisana ali spremenjena vrstica se zavrze (ponarejen zapis ne da izida, ne 409)
    const vrstice = await Promise.all(besedilo.split("\n").filter(Boolean).map((v) => this.preverjenaVrstica(id, v)));
    const glava = vrstice[0];
    if (!glava || typeof glava.posiljatelj !== "string" || typeof glava.cas !== "number" || (glava.grob === true) !== (grobOd !== undefined)) return null;
    if (grobOd !== undefined && glava.posiljatelj !== grobOd) return null;
    const dogodki = vrstice.slice(1)
      .filter((d): d is DogodekTelefona & Record<string, unknown> => !!d && Number.isSafeInteger(d.st) && typeof d.vrsta === "string")
      .sort((a, b) => a.st - b.st)
      .filter((d, i, a) => i === 0 || a[i - 1].st !== d.st)
      .slice(-NAJVEC_DOGODKOV);
    return { posiljatelj: glava.posiljatelj, cas: glava.cas, grob: glava.grob === true, dogodki };
  }

  /** Ali id po dnevniku ze obstaja (sprejeta naloga) ali je preklican od te naprave v roku groba. */
  private async zeVDnevniku(id: string, posiljatelj: string): Promise<boolean> {
    if (await this.preberiDnevnik(id)) return true;
    const z = await this.preberiDnevnik(id, posiljatelj);
    if (!z) return false;
    // grob iz tega zagona velja samo, ce je se v pomnilniku (izrinjen ali potekel ne velja, tudi ce ga brisanje z diska se ni doseglo)
    if (z.cas >= this.zagnan) return this.vGrobu(posiljatelj, id);
    return z.posiljatelj === posiljatelj && this.zdaj() - z.cas <= ROK_GROBA_MS;
  }

  /** Dnevniki, starejsi od ROK_DNEVNIKA_NALOG_MS, se izbrisejo (ob zagonu in najvec enkrat na uro). Dnevnik zive naloge ostane, tudi ce je
   * starejsi od roka: telefon ga se bere, naloga pa se ni koncala (N4). */
  private async pocistiDnevnike(): Promise<void> {
    const mapa = path.join(this.m.root, MAPA_DNEVNIKA_NALOG);
    const t = Date.now();
    for (const ime of await readdir(mapa).catch(() => [] as string[])) {
      // id je ime brez .jsonl; pri grobu (<id>.<posiljatelj>.grob) je id pred prvo piko (id nima pike)
      const id = ime.endsWith(".jsonl") ? ime.slice(0, -".jsonl".length) : ime.endsWith(".grob") ? ime.split(".")[0]! : "";
      if (id && (this.naloge.has(id) || this.zacenja.has(id))) continue;
      const pot = path.join(mapa, ime);
      const s = await stat(pot).catch(() => null);
      if (s && t - s.mtimeMs > ROK_DNEVNIKA_NALOG_MS) await unlink(pot).catch(() => undefined);
    }
  }

  private dogodek(id: string, d: Dogodek): void {
    for (const del of razdeliZaTelefon(d)) this.dodajDogodek(id, del);
  }

  private dodajDogodek(id: string, d: Dogodek): void {
    const n = this.naloge.get(id);
    if (!n) return;
    // ustavljena samostojna naloga: poznejsi izid ne pride do telefona
    if (n.samostojna && n.ustavljena) return;
    // izid katerekoli naloge (tudi starejse, se tekoce) je zdaj posiljateljev zadnji izid: prikazano vprasanje izdaje ne velja vec.
    // Vprasanje izdaje se vpise sele PO svojem izidu, zato ga ta vrstica ne pobrise.
    if (d.vrsta === "izid") this.prikazanoVprasanjeIzdaje.delete(n.posiljatelj);
    if (d.vrsta === "odobritev" && d.zgostitev) n.odprte.set(d.zahtevaId, d.zgostitev);
    // cas = zadnja dejavnost (prej samo cas nastanka: naloga, daljsa od 1 h, je ob koncu takoj izginila in telefon izida ni dobil)
    n.cas = this.zdaj();
    if (d.vrsta === "izid") n.koncano = true;
    // Claude Code je po koncu znova odgovoril (lastnik v terminalu): naloga je spet v teku, telefon jo spremlja naprej
    else if (d.vrsta === "stanje" && d.tip && n.koncano) { n.koncano = false; n.cas = this.zdaj(); }
    if (n.dogodki.length >= NAJVEC_DOGODKOV) n.dogodki.shift();
    // stOsnova: telefon je morda prebral vec, kot je ostalo v dnevniku - stevilke ne smejo pasti pod prebrane
    const st = Math.max(n.dogodki.at(-1)?.st ?? 0, n.stOsnova ?? 0) + 1;
    const dt = { ...d, st } as DogodekTelefona;
    n.dogodki.push(dt);
    this.dopisiDnevnik(id, n, dt);
    for (const c of n.cakajo) c();
    n.cakajo.clear();
  }

  /** Namestitev programa po odobritvi (flatpak --user, brez gesla); telefon dobi izid. */
  private async namestiProgram(nalogaId: string, n: NalogaTelefona, nm: { id: string; ime: string }, dovoli: boolean): Promise<void> {
    if (!dovoli) return this.dogodek(nalogaId, { vrsta: "izid", ok: false, besedilo: `Programa ${nm.ime} nisem namestila.` });
    // /ustavi (koncajUstavljeno) prekine flatpak prek signala; izid po ustavitvi se zavrze
    const ac = (n.namestitev = new AbortController());
    // »Ustavi vse« na racunalniku (ustaviVsePoteke) ne pozna tega streznika: zastavica se prebere pred zagonom programa
    const lahko = async () => !n.ustavljena && !ac.signal.aborted && !(await ustavljenoVse(this.m.root));
    const izid = await (this.m.namestiProgram ?? namestiInOdpri)(nm.id, undefined, lahko, ac.signal).catch(() => false as const);
    n.namestitev = undefined;
    const vse = !n.ustavljena && (ac.signal.aborted || (await ustavljenoVse(this.m.root)));
    const besedilo = vse && izid === false ? `Namestitev programa ${nm.ime} je ustavljena (»Ustavi vse«).` : vse && izid === "namesceno" ? `Namestila sem ${nm.ime}, a ga zaradi »Ustavi vse« nisem odprla.` : izid === true ? `Namestila in odprla sem ${nm.ime}.` : izid === "namesceno" ? `Namestila sem ${nm.ime}, a se ni odprl.` : `Namestitev programa ${nm.ime} ni uspela.`;
    this.dogodek(nalogaId, { vrsta: "izid", ok: izid !== false, besedilo });
  }

  private async odobritev(t: Record<string, unknown>) {
    const { nalogaId, zahtevaId, dovoli, posiljatelj } = t;
    if (typeof nalogaId !== "string" || typeof zahtevaId !== "string" || !ID_ODOBRITVE.test(zahtevaId) || typeof dovoli !== "boolean") {
      throw new Napaka(400, "oblika", "Manjka nalogaId, zahtevaId ali dovoli.");
    }
    const n = this.naloge.get(nalogaId);
    const zg = n?.odprte.get(zahtevaId);
    // odobri samo naprava, ki je dala nalogo, in samo zahtevo, ki je bila tej nalogi poslana; podpis vezan na prikazano
    if (!n || !zg || n.posiljatelj !== posiljatelj) throw zavrnjeno();
    // ponudba namestitve se prepozna pred cakanjem na podpis: hkratna druga odobritev jo najde porabljeno in je zavrnjena
    const jeNamestitev = this.namestitve.get(zahtevaId)?.nalogaId === nalogaId;
    const dokaz = await this.preveri(posiljatelj, t, (c, e) => nizOdobritve(zahtevaId, dovoli, posiljatelj as string, c, e, nalogaId, zg));
    // NALOGA-76: med »Ustavi vse« se program ne namesti; zastavica po podpisu (nepodpisan ne izve stanja, zastavica med cakanjem na podpis velja);
    // od tu do porabe ponudbe ni vec await, zato hkratna druga odobritev ponudbo najde porabljeno
    const ustavljeno = jeNamestitev && dovoli && (await ustavljenoVse(this.m.root));
    const nm = this.namestitve.get(zahtevaId);
    if (jeNamestitev) {
      if (!nm) throw zavrnjeno();
      this.namestitve.delete(zahtevaId);
      n.odprte.delete(zahtevaId);
      if (n.ustavljena || n.koncano) throw zavrnjeno();
      if (ustavljeno) {
        this.dogodek(nalogaId, { vrsta: "izid", ok: false, besedilo: `Programa ${nm.ime} nisem namestila: lastnik je ustavil vse (»Ustavi vse«).` });
        throw new Napaka(423, "ustavljeno", "Lastnik je ustavil vse (»Ustavi vse«); nadaljuje lahko samo na racunalniku.");
      }
      void this.namestiProgram(nalogaId, n, nm, dovoli);
      return { status: 202, telo: { zahtevaId } };
    }
    if (dovoli && typeof t.podobnePodpis === "string") await this.dovoliPodobne(n, nalogaId, zahtevaId, zg, posiljatelj as string, dokaz, t.podobnePodpis);
    await this.m.izvajalec.odobri(nalogaId, zahtevaId, dovoli, posiljatelj as string, dokaz, zg);
    // odprta ostane, dokler izvajalec ne sprejme; ob napaki (seja Claude Code nedosegljiva) jo naprava lahko odobri znova
    n.odprte.delete(zahtevaId);
    return { status: 202, telo: { zahtevaId } };
  }

  /**
   * »Velja tudi za vse podobne« pri odobritvi zahteve Claude Code (lastnik 24. 11. 2026): samo za program (en preprost ukaz
   * cli-anything-<ime>) ali dodatek, samo z LOCENIM podpisom naprave (nizDovoljenjaOdobritve: isti cas, enkratni niz in zgostitev prikaza),
   * ki ga je glavni podpis ze omejil na to napravo in to nalogo. Shrani se s prikazom, da ga kanal in Lina ob vsaki uporabi preverita znova.
   */
  private async dovoliPodobne(n: NalogaTelefona, nalogaId: string, zahtevaId: string, zg: string, posiljatelj: string, dokaz: Dokaz, podpis: string): Promise<void> {
    if (podpis.length > 200) return;
    const d = [...n.dogodki].reverse().find((x) => x.vrsta === "odobritev" && x.zahtevaId === zahtevaId);
    if (!d || d.vrsta !== "odobritev" || zgostitevPrikaza(d.orodje, d.predogled, d.opis) !== zg) return;
    const obseg = obsegIzPrikaza(d.orodje, d.predogled);
    const kljuc = (await this.kanal()).dovoljene.get(posiljatelj);
    if (!obseg || !kljuc || !preveriPodpisNaprave(kljuc, nizDovoljenjaOdobritve(posiljatelj, zahtevaId, nalogaId, zg, dokaz.cas, dokaz.enkratni), podpis)) return;
    await zapisiDovoljenje(this.m.root, obseg.vrsta, obseg.obseg, {
      kdo: "naprava", naprava: posiljatelj, dokaz: { cas: dokaz.cas, enkratni: dokaz.enkratni, podpis },
      prikaz: { zahtevaId, chatId: nalogaId, orodje: d.orodje, predogled: d.predogled, opis: d.opis },
    }).catch(() => undefined);
  }

  private async ustavitev(t: Record<string, unknown>) {
    const { id, posiljatelj } = t;
    if (typeof id !== "string" || !ID_NALOGE_TELEFONA.test(id)) throw zavrnjeno();
    const tuja = () => {
      const lastnik = this.zacenja.get(id)?.posiljatelj ?? this.naloge.get(id)?.posiljatelj;
      return lastnik !== undefined && lastnik !== posiljatelj;
    };
    // naloga druge naprave: 403 brez groba (kot prej, poceni pred podpisom)
    if (tuja()) throw zavrnjeno();
    const dokaz = await this.preveri(posiljatelj, t, (c, e) => nizUstavitve(id, posiljatelj as string, c, e));
    if (tuja()) throw zavrnjeno();
    let z = this.zacenja.get(id);
    // po ponovnem zagonu Line: ustavitev najprej priklopi nalogo te naprave iz zapisa orkestratorja, sicer bi tekla naprej (id bi šel samo v grob)
    const priklopTu = !z && !this.naloge.has(id);
    let n = this.naloge.get(id) ?? (z ? undefined : await this.priklopi(id, posiljatelj as string, 0));
    // sočasen priklop iz /dogodki: počakaj, da izvajalec nalogo registrira (sicer bi bil ustavi brez učinka)
    n = await this.pocakajPriklop(n);
    // med čakanjem na priklop je lahko prišla oddaja istega id: preklic velja zanjo (sicer bi stekla kljub 202)
    if (tuja()) throw zavrnjeno();
    z = this.zacenja.get(id);
    if (z) {
      // N6c/d: /naloga se obdeluje - ne zacne se (ali se ustavi takoj po zacni); grob za ponovljen POST
      z.ustavi = dokaz;
      // slepi 27r S1: naloga je lahko ze v this.naloge (zacni tece) - /nadaljuj do konca zacni ne sme mimo
      // D2: samostojna naloga med zagonom dobi konec takoj (prej samo zastavica: telefon izida ni dobil nikoli)
      if (n?.samostojna) this.koncajUstavljeno(id, n);
      if (n) n.ustavljena = true;
      this.vGrob(posiljatelj as string, id);
    } else if (n) {
      // samostojna naloga ni v izvajalcu: telefon dobi konec, poznejsi izid se zavrze (klic modela se ne da prekiniti)
      if (n.samostojna) this.koncajUstavljeno(id, n);
      else {
        try { await this.m.izvajalec.ustavi(id, dokaz); } catch (e) {
          // neuspela ustavitev: zapis, priklopljen samo zanjo (številke od 0), ne ostane za spremljanje
          if (priklopTu && this.naloge.get(id) === n) this.naloge.delete(id);
          throw e;
        }
      }
      // slepi 27r S2: samo po uspehu (ob napaki telefon ne dobi 202 in naloga tece)
      n.ustavljena = true;
      // naloga, priklopljena samo zaradi ustavitve: zapis za spremljanje ne ostane (številke dogodkov bi bile pod telefonovimi), id gre v grob
      if (priklopTu && this.naloge.get(id) === n) { this.naloge.delete(id); this.vGrob(posiljatelj as string, id); }
    }
    else {
      // N3b: naloga se ni prisla (zadrzan POST) - podpisan preklic se zapomni; ni zavrnitev (N5), zato 202 in ne 403
      this.vGrob(posiljatelj as string, id);
      this.dnevnik("ustavitev pred nalogo: id v grobu preklicanih");
    }
    return { status: 202, telo: { id } };
  }

  /**
   * POST /nadaljuj {"id","posiljatelj","besedilo","cas","enkratni","podpis"} -> 202 {"id"}: odgovor ali navodilo v ISTO nalogo
   * (lastnik 23. 11. 2026 »Lina sama odgovori Claude Code«). Samo naprava, ki je nalogo dala; podpis nizNadaljevanja.
   */
  private async nadaljevanje(t: Record<string, unknown>) {
    const { id, posiljatelj, besedilo, vir } = t;
    const n = typeof id === "string" ? this.naloge.get(id) : undefined;
    if (typeof besedilo !== "string" || !besedilo.trim() || besedilo.length > NAJVEC_ZNAKOV || !praviUnicode(besedilo)) {
      throw new Napaka(400, "oblika", "Besedilo je prazno, predolgo ali ni veljaven Unicode.");
    }
    if (vir !== undefined && !jeVirNadaljevanja(vir)) throw new Napaka(400, "oblika", "Neznan vir odgovora.");
    if (!n || n.posiljatelj !== posiljatelj) throw zavrnjeno();
    // vir je v podpisu (v2): zamenjan ali dodan vir ne ustreza podpisu
    const dokaz = await this.preveri(posiljatelj, t, (c, e) => nizNadaljevanja(id as string, posiljatelj as string, besedilo, c, e, vir));
    // CRR4-1: zakasnjena ponovitev ustavitve bi sicer ustavila sprejeto nadaljevanje; kot kanal (p.ustavljen) - ustavljena se ne nadaljuje
    if (n.ustavljena) throw new Napaka(409, "ni-v-teku", "Naloga ni v teku ali nadaljevanje ni dovoljeno.");
    if (!this.m.izvajalec.nadaljuj) throw new Napaka(501, "ni-podprto", "Izvajalec ne podpira odgovora v nalogo.");
    try {
      await this.m.izvajalec.nadaljuj(id as string, besedilo, posiljatelj as string, dokaz, vir);
    } catch (e) {
      // kot zgoraj (A-17): podrobnost samo v dnevnik
      this.dnevnik(`nadaljevanje ni sprejeto: ${(e as Error).message.slice(0, 300)}`);
      throw new Napaka(409, "ni-v-teku", "Naloga ni v teku ali nadaljevanje ni dovoljeno.");
    }
    if (n.koncano) { n.koncano = false; n.cas = this.zdaj(); }
    return { status: 202, telo: { id } };
  }

  private async dogodki(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const q = url.searchParams;
    const id = q.get("id") ?? "";
    const od = Number(q.get("od") ?? "0");
    const caka = Math.min(NAJDLJE_CAKA_S, Math.max(0, Number(q.get("caka") ?? "0") || 0));
    const naslov = this.viri.get(req) ?? req.socket.remoteAddress ?? "";
    if (!ID_NALOGE_TELEFONA.test(id)) {
      this.neznan(naslov);
      throw new Napaka(404, "ni", "Ni take naloge.");
    }
    // T1-N3: dogodke (orodje, predogled ukazov in poti, izid) bere samo naprava, ki je dala nalogo, s podpisom kot pri /stanje
    const posiljatelj = q.get("posiljatelj");
    await this.preveri(posiljatelj, { cas: Number(q.get("cas")), enkratni: q.get("enkratni") ?? "", podpis: q.get("podpis") ?? "" },
      (c, e) => nizDogodkov(id, posiljatelj as string, c, e));
    // po ponovnem zagonu Line naloge ni v pomnilniku: podpisana naprava se znova priklopi na SVOJO nalogo iz zapisa orkestratorja
    let n = this.naloge.get(id) ?? (Number.isSafeInteger(od) && od >= 0 && od <= NAJVEC_OD_PRIKLOPA ? await this.priklopi(id, posiljatelj as string, od) : undefined);
    // sočasen priklop: počakaj nanj (neuspel priklop = ni take naloge)
    n = await this.pocakajPriklop(n);
    if (!n || n.posiljatelj !== posiljatelj) {
      this.neznan(naslov);
      throw new Napaka(404, "ni", "Ni take naloge.");
    }
    if (!Number.isSafeInteger(od) || od < 0) throw new Napaka(400, "oblika", "od mora biti nenegativno celo stevilo.");
    const nova = () => n.dogodki.filter((d) => d.st > od).map(skrajsajZaTelefon);
    if (!nova().length && !n.koncano && caka > 0) {
      await new Promise<void>((ok) => {
        const t = setTimeout(() => { n.cakajo.delete(koncaj); ok(); }, caka * 1000);
        // naloga 87 (R1-11b): zaprt poizvedek (req close) se odstrani sam, ne ostane v n.cakajo do konca naloge
        const koncaj = () => { clearTimeout(t); n.cakajo.delete(koncaj); ok(); };
        n.cakajo.add(koncaj);
        req.once("close", koncaj);
      });
    }
    // SR-8: odgovor ne sme preseci meje, ki jo telefon sprejme (64 KiB): vec dogodkov gre v naslednjem odgovoru (st napreduje),
    // »koncano« velja samo, ce so poslani vsi.
    const vsi = nova();
    const poslani = dogodkiDoMeje(vsi, NAJVEC_ODGOVOR_DOGODKOV_B);
    // Ideja iz Zulipa (Apache-2.0, vrsta dogodkov z last_event_id): ko obroc izrine dogodke, ki jih telefon se ni prebral, mu to povemo,
    // da luknje ne prikaze kot celoten potek. Polje je samo ob luknji; starejsi telefon neznano polje preskoci.
    const izpusceno = Math.max(0, (n.dogodki[0]?.st ?? od + 1) - od - 1);
    this.poslji(res, 200, { dogodki: poslani, koncano: n.koncano && poslani.length === vsi.length, ...(izpusceno ? { izpusceno } : {}) });
  }

  /**
   * NALOGA-102: racunalnik A se prijavi s kodo, ki jo je lastnik odprl na TEM racunalniku (racunalniki-mreza.server.ts). Koda je lastnikovo
   * dovoljenje (prikaze jo samo lastnik, 10 min, enkratna): A se zapise s kljucem takoj, brez drugega gumba (ozji krog: brez ponovne
   * potrditve). Naslov A je naslov vticnice (ne trditev A); odtis in vrata A so v podpisu. Samo domace omrezje (ni v POTI_ODDALJENO).
   */
  private async seznaniRacunalnik(t: Record<string, unknown>, naslovOdjemalca: string | undefined) {
    const { koda, id, kljuc, odtis, vrata, ime } = t;
    if (typeof koda !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(koda)) throw new Napaka(400, "oblika", "Neveljavna koda.");
    if (typeof id !== "string" || !veljavenKljucNaprave(kljuc) || !idPripadaKljucu(id, kljuc) || id.length !== 18) throw new Napaka(400, "oblika", "Kljuc ali id racunalnika ni veljaven.");
    if (typeof odtis !== "string" || !/^[0-9a-f]{64}$/.test(odtis) || !Number.isInteger(vrata) || (vrata as number) < 1024 || (vrata as number) > 65535) {
      throw new Napaka(400, "oblika", "Odtis ali vrata racunalnika nista veljavna.");
    }
    if (!imeNaprave(ime)) throw new Napaka(400, "oblika", "Ime racunalnika ima 1-60 znakov brez nadzornih znakov.");
    let naslov = (naslovOdjemalca ?? "").replace(/^::ffff:/i, "");
    if (naslov.includes(":")) naslov = `[${naslov}]`;
    if (!/^(?:\d{1,3}\.){3}\d{1,3}$|^\[[0-9A-Fa-f:.]+\]$/.test(naslov) || !kodaRacunalnikaOdprta(this.m.root, this.zdaj())) throw zavrnjeno();
    // slepi pregled 102 #4: vse, kar lahko pade (kljuc, ime), PRED porabo kode - po porabi je samo se zapis
    const lastni = await kljucReleja(this.m.root);
    let imeB = "Racunalnik";
    try { imeB = (this.m.obremenitev ?? obremenitevRacunalnika)().ime || imeB; } catch { /* privzeto ime */ }
    this.preveriSKljucem(kljuc, t, (c, e) => nizSeznanitveRacunalnika(koda, id, kljuc, odtis, vrata as number, ime, c, e));
    // brez await med podpisom in porabo: dve hkratni prijavi z isto kodo - uspe ena
    const rok = rokKodeRacunalnika(this.m.root);
    if (!porabiKodoRacunalnika(this.m.root, koda, this.zdaj())) throw zavrnjeno();
    try {
      await zapisiSeznanjenRacunalnik({ id, ime: ime.trim(), odtis, naslov, vrata: vrata as number, kljuc }, this.m.root);
    } catch (e) {
      // drugi krog 102 #3: zapis ni uspel - koda ni izgubljena (lastnik jo lahko uporabi znova, ko je seznam spet berljiv)
      if (rok !== null) vrniKodoRacunalnika(this.m.root, koda, rok);
      throw e;
    }
    this.dnevnik(`racunalnik ${id} seznanjen s kodo`);
    const podpis = lastni.podpisi(Buffer.from(nizPotrditveRacunalnika(koda, id, lastni.id, lastni.javni, imeB), "utf8"));
    return { status: 200, telo: { id: lastni.id, kljuc: lastni.javni, ime: imeB, podpis } };
  }

  /** NALOGA-102: kljuc seznanjenega racunalnika; neberljiv seznam je 503 (slepi pregled 102 #5: ne lazno »ni seznanjen«). */
  private async kljucRacunalnika(id: string): Promise<string | undefined> {
    try {
      return await kljucSeznanjenegaRacunalnika(id, this.m.root);
    } catch {
      throw new Napaka(503, "seznam", "Seznama racunalnikov ni mogoce prebrati.");
    }
  }

  /** NALOGA-102: seznanjen racunalnik prosi, naj ga ta racunalnik odstrani (podpis s kljucem, zapisanim ob seznanitvi). */
  private async odstraniRacunalnikZahteva(t: Record<string, unknown>) {
    const { posiljatelj } = t;
    if (typeof posiljatelj !== "string" || !ID_NAPRAVE.test(posiljatelj)) throw new Napaka(400, "oblika", "Neveljaven posiljatelj.");
    this.predPreverba(t);
    const kljuc = await this.kljucRacunalnika(posiljatelj);
    if (!kljuc) throw zavrnjeno();
    const prejemnik = (await kljucReleja(this.m.root)).id;
    this.preveriSKljucem(kljuc, t, (c, e) => nizOdstranitveRacunalnika(posiljatelj, prejemnik, c, e));
    await odstraniRacunalnik(posiljatelj, this.m.root);
    this.dnevnik(`racunalnik ${posiljatelj} odstranjen na svojo prosnjo`);
    return { status: 200, telo: { odstranjen: true } };
  }

  /**
   * Seznanjanje: telefon prinese javni kljuc, id (izpeljan iz kljuca), ime in podpis niza z enkratno kodo iz QR. Lina prijavo
   * samo zapise za lastnika; v seznam naprav jo doda SAMO lastnik z gumbom na racunalniku.
   */
  private async seznani(t: Record<string, unknown>) {
    const { koda, id, kljuc, ime } = t;
    if (typeof koda !== "string" || !KODA_SEZNANITVE.test(koda)) throw new Napaka(400, "oblika", "Neveljavna koda.");
    if (typeof id !== "string" || !veljavenKljucNaprave(kljuc) || !idPripadaKljucu(id, kljuc)) throw new Napaka(400, "oblika", "Kljuc ali id naprave ni veljaven.");
    if (!imeNaprave(ime)) {
      throw new Napaka(400, "oblika", "Ime naprave ima 1-60 znakov brez nadzornih znakov.");
    }
    if (this.m.seznanitve?.stanje(koda) !== "odprta") throw zavrnjeno();
    // T1-N10: kot pri kodi (kodaZacni): id, ki je ze na seznamu, se ne prijavlja znova (trk 64-bitnega id-ja ne prepise kljuca)
    if ((await this.kanal()).dovoljene.has(id)) throw new Napaka(409, "id_zaseden", "Naprava je ze na seznamu.");
    this.preveriSKljucem(kljuc, t, (c, e) => nizSeznanitve(koda, id, kljuc, ime, c, e));
    if (!this.m.seznanitve.prijavi(koda, { id, kljuc, ime: ime.trim() })) throw zavrnjeno();
    return { status: 202, telo: { stanje: "caka" } };
  }

  private seznanjanjeSKodo(): SeznanitevSKodo {
    if (!this.m.koda || !this.m.seznanitve?.prijaviPoKodi) throw new Napaka(404, "ni", "Ni take poti.");
    return this.m.koda;
  }

  /** Telefon zacne seznanjanje s kodo (kot /cast/pair/start v Linku); okno mora odpreti lastnik. */
  private async kodaZacni(vir: string, t: Record<string, unknown>) {
    const k = this.seznanjanjeSKodo();
    const { id, ime, kodaNaTelefonu } = t;
    if (typeof id !== "string" || !ID_NAPRAVE.test(id)) throw new Napaka(400, "oblika", "Neveljaven id naprave.");
    if (!imeNaprave(ime)) throw new Napaka(400, "oblika", "Ime naprave ima 1-60 znakov brez nadzornih znakov.");
    if (kodaNaTelefonu !== undefined && typeof kodaNaTelefonu !== "boolean") throw new Napaka(400, "oblika", "kodaNaTelefonu je true ali false.");
    if ((await this.kanal()).dovoljene.has(id)) throw new Napaka(409, "id_zaseden", "Naprava je ze na seznamu.");
    return { status: 200, telo: k.zacni(vir, id, ime.trim(), kodaNaTelefonu === true) };
  }

  /** En krog SPAKE2 (kot /cast/pair/spake): pb -> pa, ca. */
  private kodaSpake(t: Record<string, unknown>) {
    const k = this.seznanjanjeSKodo();
    const { pair_id, id, pb } = t;
    if (typeof pair_id !== "string" || !PAIR_ID.test(pair_id) || typeof id !== "string" || !ID_NAPRAVE.test(id)) throw new Napaka(400, "oblika", "Neveljaven pair_id ali id.");
    if (typeof pb !== "string" || !/^([0-9a-f]{66}|[0-9a-f]{130})$/.test(pb)) throw new Napaka(400, "neveljavna_tocka", "pb je tocka P-256 v hex (33 ali 65 B).");
    const { pa, ca } = k.spake(pair_id, id, Buffer.from(pb, "hex"));
    return { status: 200, telo: { pa: pa.toString("hex"), ca: ca.toString("hex") } };
  }

  /** Telefon je cA zavrnil: krog je neuspel, v nacinu B lastnik kodo vtipka znova (namesto cakanja ROK_POTRDI_MS). */
  private kodaOdpovej(t: Record<string, unknown>) {
    const k = this.seznanjanjeSKodo();
    const { pair_id, id } = t;
    if (typeof pair_id !== "string" || !PAIR_ID.test(pair_id) || typeof id !== "string" || !ID_NAPRAVE.test(id)) throw new Napaka(400, "oblika", "Neveljaven pair_id ali id.");
    k.odpovej(pair_id, id);
    return { status: 200, telo: { stanje: "odpovedano" } };
  }

  /**
   * Potrditev cb (kot /cast/pair/finish) in prijava kljuca naprave: podpis niza seznanitve s kljucem, ki ga telefon prinasa,
   * in MAC kljuca s skupnim Ke. Izid je enak kot s QR: prijava caka na lastnikov »Dodaj«.
   */
  private async kodaPotrdi(t: Record<string, unknown>) {
    const k = this.seznanjanjeSKodo();
    const { pair_id, id, kljuc, ime, cb, mac } = t;
    if (typeof pair_id !== "string" || !PAIR_ID.test(pair_id)) throw new Napaka(400, "oblika", "Neveljaven pair_id.");
    if (typeof id !== "string" || !veljavenKljucNaprave(kljuc) || !idPripadaKljucu(id, kljuc)) throw new Napaka(400, "oblika", "Kljuc ali id naprave ni veljaven.");
    if (!imeNaprave(ime)) throw new Napaka(400, "oblika", "Ime naprave ima 1-60 znakov brez nadzornih znakov.");
    if (typeof cb !== "string" || !/^[0-9a-f]{64}$/.test(cb) || typeof mac !== "string" || !/^[0-9a-f]{64}$/.test(mac)) throw new Napaka(400, "oblika", "cb in mac sta 32 B v hex.");
    this.preveriSKljucem(kljuc, t, (c, e) => nizSeznanitve(pair_id, id, kljuc, ime, c, e));
    if ((await this.kanal()).dovoljene.has(id)) throw new Napaka(409, "id_zaseden", "Naprava je ze na seznamu.");
    k.potrdi(pair_id, id, kljuc, Buffer.from(cb, "hex"), Buffer.from(mac, "hex"));
    // T1-S1: pot klicev OpenLine telefon dobi SELE po lastnikovem »Dodaj« (POST /seznani/klici), ne tu
    if (!this.m.seznanitve!.prijaviPoKodi!(pair_id, { id, kljuc, ime: ime.trim() })) throw zavrnjeno();
    return { status: 202, telo: { stanje: "caka" } };
  }

  /**
   * Po lastnikovem »Dodaj« telefon s podpisom (nizKlici) prevzame razdelek poti klicev OpenLine. Naprava mora biti ze v seznamu
   * kanala, prijava mora biti sprejeta in ista naprava; sicer 403/404 - kdor kodo le vidi ali ugane, do OpenLine ne pride.
   */
  private async klici(t: Record<string, unknown>) {
    const { koda, id } = t;
    // prazna koda = ze dodana naprava prevzame pot klicev pozneje; preveri() jo spusti samo, ce je na seznamu
    if (typeof koda !== "string" || (koda !== "" && !KODA_SEZNANITVE.test(koda))) throw new Napaka(400, "oblika", "Neveljavna koda.");
    // pri prazni kodi je v podpisu odtis TEGA racunalnika, da drug racunalnik zahteve ne more posredovati sem
    await this.preveri(id, t, (c, e) => nizKlici(koda || this.odtis, id as string, c, e));
    const k = koda === "" ? await this.m.seznanitve?.klicePozneje?.(id as string) : this.m.seznanitve?.klici?.(koda, id as string);
    if (k === undefined) throw new Napaka(404, "ni", "Prijava ni sprejeta.");
    return { status: 200, telo: { klici: k } };
  }

  /**
   * Sinhronizacija telefona (klici, pogovor, navodila) z racunalnikom po parjenju. Podpis (nizSinhron) pokriva SHA-256 celotne vsebine,
   * zato je ni mogoce spremeniti ali ponoviti; pot ni na belem seznamu oddaljenih poti (samo domace omrezje). Neveljavna vsebina = 400.
   */
  private async sinhron(t: Record<string, unknown>) {
    const { posiljatelj, vsebina } = t;
    if (typeof vsebina !== "string" || !praviUnicode(vsebina)) throw new Napaka(400, "oblika", "Manjka vsebina sinhronizacije.");
    await this.preveri(posiljatelj, t, (c, e) => nizSinhron(posiljatelj as string, c, e, zgostitevSinhron(vsebina)));
    let zahteva;
    try {
      zahteva = preveriZahtevo(JSON.parse(vsebina), this.zdaj());
    } catch (e) {
      if (e instanceof NapakaSinhron || e instanceof SyntaxError) throw new Napaka(400, "oblika", "Vsebina sinhronizacije ni veljavna.");
      throw e;
    }
    // samo stevilo: id, stevilka in ime klica ne gredo v dnevnik (21t A8)
    if (zahteva.preskoceniPrihodnost) this.dnevnik(`sinhronizacija: preskocenih zapisov klicev s casom vec kot dan v prihodnosti: ${zahteva.preskoceniPrihodnost}`);
    return { status: 200, telo: await izmenjajSinhron(zahteva, this.m.root, { zdaj: this.zdaj }) };
  }

  /**
   * NALOGA-35: kljuci za mozgane med seznanjenimi napravami. Podpis (nizKljucev) pokriva SHA-256 vsebine (javni kljuc para in zapisi);
   * vrednosti so v ovojnici para, zato jih rele ali posrednik ne vidi. V dnevnik samo stevilo zapisov.
   */
  private async kljuciMozganov(t: Record<string, unknown>) {
    const { posiljatelj, vsebina } = t;
    if (typeof vsebina !== "string" || !praviUnicode(vsebina)) throw new Napaka(400, "oblika", "Manjka vsebina kljucev.");
    await this.preveri(posiljatelj, t, (c, e) => nizKljucev(posiljatelj as string, c, e, zgostitevSinhron(vsebina)));
    let v: { v?: unknown; javni?: unknown; zapisi?: unknown };
    try {
      v = JSON.parse(vsebina);
    } catch {
      throw new Napaka(400, "oblika", "Vsebina kljucev ni veljavna.");
    }
    if (!v || typeof v !== "object" || v.v !== 1 || !Array.isArray(v.zapisi)) throw new Napaka(400, "oblika", "Vsebina kljucev ni veljavna.");
    const dovoljene = new Set((await this.kanal()).dovoljene.keys());
    try {
      const odg = await izmenjajKljuce(posiljatelj as string, v.javni, v.zapisi, dovoljene, this.m.root, { zdaj: this.zdaj });
      if (v.zapisi.length) this.dnevnik(`kljuci za mozgane: prejetih zapisov ${v.zapisi.length}`);
      return { status: 200, telo: odg };
    } catch (e) {
      if ((e as Error).message === "oblika") throw new Napaka(400, "oblika", "Javni kljuc para ni veljaven.");
      if ((e as Error).message === "ni-dovoljen") throw zavrnjeno();
      throw e;
    }
  }

  private sprejemSlike = false;

  /**
   * Fotografija za kontrolo tiska s telefona s seznama (podpis kot sinhron): samo SHRANI v mapo prejetih; nic se ne izmeri in ne
   * poslje samo - lastnik jo izbere v Lini. Ni na seznamu oddaljenih poti (POTI_ODDALJENO), samo domace omrezje.
   */
  private async slikaKontrole(req: IncomingMessage) {
    const glava = (ime: string) => {
      const v = req.headers[ime];
      return typeof v === "string" ? v : "";
    };
    const tip = glava("content-type").split(";")[0].trim().toLowerCase();
    if (tip !== "image/jpeg" && tip !== "image/png") throw new Napaka(415, "tip", "Telo mora biti image/jpeg ali image/png.");
    const dolzina = Number(glava("content-length") || "0");
    if (dolzina > NAJVEC_TELO_SLIKA) throw new Napaka(413, "prevelik", "Telo je preveliko.");
    const zgostitev = glava("x-lina-zgostitev");
    if (!/^[a-f0-9]{64}$/.test(zgostitev)) throw new Napaka(400, "oblika", "Manjka zgostitev slike.");
    const posiljatelj = glava("x-lina-posiljatelj");
    const t = { cas: Number(glava("x-lina-cas")), enkratni: glava("x-lina-enkratni"), podpis: glava("x-lina-podpis") };
    // podpis (naprava s seznama, okno, enkratni niz) PRED branjem telesa: tujec ne zasede sprejema in ne porabi pomnilnika
    await this.preveri(posiljatelj, t, (c, e) => nizSlikeKontrole(posiljatelj, c, e, zgostitev));
    if (this.sprejemSlike) throw new Napaka(429, "prevec", "Sprejem slike ze tece.");
    this.sprejemSlike = true;
    // naloga 96 (R1-11d): sele podpisana fotografija dobi rok po velikosti (najvec NAJDALJSI_ROK_SLIKE_MS)
    this.nastaviRokZahteve(req, (this.m.rokZahteve ?? ROK_ZAHTEVE_MS) + Math.ceil(Math.min(dolzina, NAJVEC_TELO_SLIKA) / (this.m.pretokSlike ?? NAJMANJSI_PRETOK_SLIKE_BS)) * 1000);
    try {
      const kosi: Buffer[] = [];
      const h = createHash("sha256");
      let n = 0;
      for await (const k of req) {
        n += (k as Buffer).length;
        if (n > NAJVEC_TELO_SLIKA) throw new Napaka(413, "prevelik", "Telo je preveliko.");
        h.update(k as Buffer);
        kosi.push(k as Buffer);
      }
      if (h.digest("hex") !== zgostitev) throw new Napaka(403, "zavrnjeno", "Slika se ne ujema s podpisom.");
      const { shraniPrejetoSliko } = await import("./kontrola-tiska.server.ts");
      const izid = await shraniPrejetoSliko(this.m.root, Buffer.concat(kosi));
      if (!izid.ok) {
        if (izid.razlog === "polno") throw new Napaka(507, izid.razlog, "Mapa prejetih slik je polna; lastnik jo izprazni v Kontroli tiska.");
        if (izid.razlog === "prevelika") throw new Napaka(413, izid.razlog, "Slika ima več kot 60 milijonov točk.");
        throw new Napaka(415, izid.razlog, "Samo JPEG ali PNG.");
      }
      return { sprejeto: true, id: izid.id };
    } finally {
      this.sprejemSlike = false;
    }
  }

  private sprejemDatoteke = false;
  /** Priponka s telefona (PDF/TXT/MD): podpis PRED branjem telesa, nato shranjena v mapo prejetih (prejete-datoteke.server.ts); vrne pot za nalogo. */
  private async datotekaTelefona(req: IncomingMessage) {
    const glava = (ime: string) => { const v = req.headers[ime]; return typeof v === "string" ? v : ""; };
    const dolzina = Number(glava("content-length") || "0");
    if (!(dolzina > 0)) throw new Napaka(411, "dolzina", "Manjka dolzina telesa.");
    if (dolzina > NAJVEC_BAJTOV_ZIP) throw new Napaka(413, "prevelik", "Telo je preveliko.");
    const zgostitev = glava("x-lina-zgostitev");
    if (!/^[a-f0-9]{64}$/.test(zgostitev)) throw new Napaka(400, "oblika", "Manjka zgostitev datoteke.");
    let ime = "";
    try { ime = decodeURIComponent(glava("x-lina-ime")); } catch { throw new Napaka(400, "oblika", "Neveljavno ime."); }
    if (!ime || ime.length > 200) throw new Napaka(400, "oblika", "Neveljavno ime.");
    const posiljatelj = glava("x-lina-posiljatelj");
    const t = { cas: Number(glava("x-lina-cas")), enkratni: glava("x-lina-enkratni"), podpis: glava("x-lina-podpis") };
    await this.preveri(posiljatelj, t, (c, e) => nizDatoteke(posiljatelj, c, e, zgostitev, ime));
    if (this.sprejemDatoteke) throw new Napaka(429, "prevec", "Sprejem datoteke ze tece.");
    this.sprejemDatoteke = true;
    this.nastaviRokZahteve(req, (this.m.rokZahteve ?? ROK_ZAHTEVE_MS) + Math.ceil(dolzina / (this.m.pretokSlike ?? NAJMANJSI_PRETOK_SLIKE_BS)) * 1000);
    try {
      const kosi: Buffer[] = [];
      const h = createHash("sha256");
      let n = 0;
      for await (const k of req) {
        n += (k as Buffer).length;
        if (n > NAJVEC_BAJTOV_ZIP) throw new Napaka(413, "prevelik", "Telo je preveliko.");
        h.update(k as Buffer);
        kosi.push(k as Buffer);
      }
      if (h.digest("hex") !== zgostitev) throw new Napaka(403, "zavrnjeno", "Datoteka se ne ujema s podpisom.");
      const izid = await shraniPrejetoDatoteko(this.m.root, ime, Buffer.concat(kosi));
      if (!izid.ok) {
        const kode = { pripona: 415, vsebina: 415, prazna: 400, prevelika: 413, polno: 507 } as const;
        throw new Napaka(kode[izid.razlog], izid.razlog, izid.razlog === "polno" ? "Datoteke ni mogoce sprejeti: mapa prejetih datotek na racunalniku je polna in je Lina ne more pocistiti; odstrani stare datoteke v mapi prejete-datoteke." : "Datoteke ni mogoce sprejeti: " + izid.razlog);
      }
      return { sprejeto: true, ime: izid.ime, pot: izid.pot };
    } finally {
      this.sprejemDatoteke = false;
    }
  }

  private stanjeSeznanitve(req: IncomingMessage, url: URL) {
    const koda = url.searchParams.get("koda") ?? "";
    const st = KODA_SEZNANITVE.test(koda) ? this.m.seznanitve?.stanje(koda) ?? null : null;
    if (!st) {
      this.neznan(req.socket.remoteAddress ?? "");
      throw new Napaka(404, "ni", "Ni take seznanitve.");
    }
    return { stanje: st };
  }

  /** Stanje seje Claude Code za napravo s seznama (podpisana poizvedba, telefon jo poslje pred nalogo in med cakanjem). */
  private async stanjeSeje(url: URL, neposredniNaslov: string | null = null) {
    const q = url.searchParams;
    const posiljatelj = q.get("posiljatelj");
    const t = { cas: Number(q.get("cas")), enkratni: q.get("enkratni") ?? "", podpis: q.get("podpis") ?? "" };
    if (typeof posiljatelj !== "string" || !ID_NAPRAVE.test(posiljatelj)) throw new Napaka(400, "oblika", "Neveljaven posiljatelj.");
    this.predPreverba(t);
    // NALOGA-102: seznanjen racunalnik (moji-racunalniki.json s kljucem) sme brati SAMO /stanje; naprava telefona ima prednost.
    // Neznan posiljatelj dobi 403 ni_seznanjen (drug racunalnik pokaze »Ni seznanjen«, ne »Dostop zavrnjen«); razkrije samo, da id ni znan.
    const kljucTelefona = (await this.kanal()).dovoljene.get(posiljatelj);
    const kljuc = kljucTelefona ?? (await this.kljucRacunalnika(posiljatelj));
    if (!kljuc) throw new Napaka(403, "ni_seznanjen", "Ta racunalnik ni seznanjen.");
    this.preveriSKljucem(kljuc, t, (c, e) => nizStanja(posiljatelj, c, e));
    // NALOGA-112 (DHCP): podpisana zahteva seznanjenega RACUNALNIKA (ne telefona) neposredno iz domacega omrezja - ce je prisla z drugega
    // naslova, kot je zapisan, se novi naslov zapise sele, ko na njem odgovori isti racunalnik (pripet odtis + podpis); ne caka odgovora
    if (!kljucTelefona && neposredniNaslov) {
      void preveriNovNaslovRacunalnika(posiljatelj, neposredniNaslov, { dir: this.m.root, vir: "zahteva", zdaj: this.zdaj, dnevnik: (x) => this.dnevnik(x) }).catch(() => undefined);
    }
    const odprta = await this.m.izvajalec.razpolozljiv().catch(() => false);
    // id Line na releju samo podpisani napravi in samo, ce je Global Link vklopljen (telefon ga shrani za pot od zunaj)
    const rele = this.m.omogociOddaljeno ? this.m.rele?.() ?? null : null;
    // naloga 34: obremenitev za razdelitev nalog; napaka pri branju ne podre /stanje (polje se izpusti = telefon: neznano)
    let racunalnik: ObremenitevRacunalnika | undefined;
    try { racunalnik = (this.m.obremenitev ?? obremenitevRacunalnika)(); } catch { racunalnik = undefined; }
    // lokalni model za asistentko na telefonu: polje samo, ko je lasten streznik nastavljen (manjkajoce polje = ni na voljo)
    const lokalniModel = (await this.m.lokalniModel?.razpolozljiv().catch(() => false)) === true;
    return { claudeCode: odprta ? "odprta" : "zaprta", ...(rele ? { rele } : {}), ...(racunalnik ? { racunalnik } : {}), ...(lokalniModel ? { lokalniModel: true } : {}) };
  }

  private dodatkiStreznika() {
    if (!this.m.dodatki) throw new Napaka(404, "ni", "Ni take poti.");
    return this.m.dodatki;
  }

  /** Stanje dodatkov na racunalniku (podpisana poizvedba kot /stanje); samo branje, nic ne zazene. */
  private async stanjeDodatkov(url: URL) {
    const d = this.dodatkiStreznika();
    const q = url.searchParams;
    const posiljatelj = q.get("posiljatelj");
    const t = { cas: Number(q.get("cas")), enkratni: q.get("enkratni") ?? "", podpis: q.get("podpis") ?? "" };
    await this.preveri(posiljatelj, t, (c, e) => nizStanjaDodatkov(posiljatelj as string, c, e));
    return await d.stanje();
  }

  /** Vklop ali izklop enega dodatka: podpis veze napravo, dodatek in smer (nizDodatka); vrne novo stanje vseh dodatkov. */
  private async dodatek(t: Record<string, unknown>) {
    const d = this.dodatkiStreznika();
    const { posiljatelj, dodatek, vklop } = t;
    if (!jeDodatekTelefona(dodatek) || typeof vklop !== "boolean") throw new Napaka(400, "oblika", "Neznan dodatek ali vklop ni true/false.");
    await this.preveri(posiljatelj, t, (c, e) => nizDodatka(posiljatelj as string, dodatek, vklop, c, e));
    return { status: 200, telo: await d.nastavi(dodatek, vklop) };
  }

  private n8nStreznika() {
    if (!this.m.dodatki?.n8n) throw new Napaka(404, "ni", "Ni take poti.");
    return this.m.dodatki.n8n;
  }

  /** Stanje in seznam n8n tokov za napravo ozjega kroga (samo branje, podpisana poizvedba). */
  private async stanjeN8n(url: URL) {
    const n = this.n8nStreznika();
    const { posiljatelj, t } = this.podpisPoizvedbe(url);
    await this.preveri(posiljatelj, t, (c, e) => nizN8nStanja(posiljatelj as string, c, e));
    return await this.zaledjeGradenj(() => n.stanje());
  }

  /** Predlog ustvarjanja ali zagona n8n toka s telefona: nic se ne izvede pred potrditvijo. */
  private async predlogN8n(t: Record<string, unknown>) {
    const n = this.n8nStreznika();
    const { posiljatelj, vrsta, cilj, ime } = t;
    if ((vrsta !== "ustvari" && vrsta !== "zazeni") || typeof cilj !== "string" || !cilj.trim() || cilj.length > 400
      || (ime !== undefined && (typeof ime !== "string" || ime.length > 80))) {
      throw new Napaka(400, "oblika", "Manjka vrsta (ustvari/zazeni) ali cilj/opis.");
    }
    const imeStr = typeof ime === "string" ? ime : "";
    const zg = zgostitevN8nPredlogaVnos(vrsta, cilj, imeStr);
    await this.preveri(posiljatelj, t, (c, e) => nizN8nPredloga(posiljatelj as string, vrsta, zg, c, e));
    const p = await this.zaledjeGradenj(() => n.predlog(vrsta, cilj, imeStr || undefined));
    return { status: 202, telo: p };
  }

  /** Potrditev ali preklic predloga n8n s telefona: podpis veze id, dovoli in zgostitev predloga. */
  private async potrdiN8n(t: Record<string, unknown>) {
    const n = this.n8nStreznika();
    const { posiljatelj, id, zgostitev, dovoli } = t;
    if (typeof id !== "string" || !/^[a-f0-9]{16}$/.test(id)
      || typeof zgostitev !== "string" || !/^[a-f0-9]{64}$/.test(zgostitev)
      || typeof dovoli !== "boolean") {
      throw new Napaka(400, "oblika", "Neveljaven id, zgostitev ali dovoli.");
    }
    await this.preveri(posiljatelj, t, (c, e) => nizN8nPotrditve(posiljatelj as string, id, dovoli, zgostitev, c, e));
    return { status: 200, telo: await this.zaledjeGradenj(() => n.potrdi(id, zgostitev, dovoli)) };
  }

  private gradnjeStreznika() {
    if (!this.m.gradnje) throw new Napaka(404, "ni", "Ni take poti.");
    return this.m.gradnje;
  }

  /** Napaka zaledja gradenj (stalna koda razlog) -> 409; besedilo napake ne gre telefonu. */
  private async zaledjeGradenj<T>(delo: () => Promise<T>): Promise<T> {
    try {
      return await delo();
    } catch (e) {
      const r = (e as { razlog?: unknown }).razlog;
      if (typeof r === "string" && /^[a-z-]{1,30}$/.test(r)) throw new Napaka(409, r, "Gradnja ni mogoca.");
      throw e;
    }
  }

  private podpisPoizvedbe(url: URL) {
    const q = url.searchParams;
    return { posiljatelj: q.get("posiljatelj"), t: { cas: Number(q.get("cas")), enkratni: q.get("enkratni") ?? "", podpis: q.get("podpis") ?? "" } };
  }

  private agentiNalogStreznika() {
    if (!this.m.agentiNaloge) throw new Napaka(404, "ni", "Ni take poti.");
    return this.m.agentiNaloge;
  }

  /** Vrsta nalog agentov (podpisana poizvedba); samo branje. */
  private async stanjeAgentNalog(url: URL) {
    const a = this.agentiNalogStreznika();
    const { posiljatelj, t } = this.podpisPoizvedbe(url);
    await this.preveri(posiljatelj, t, (c, e) => nizStanjaAgentNalog(posiljatelj as string, c, e));
    return await this.zaledjeGradenj(() => a.stanje());
  }

  /** Dodelitev s telefona: podpis veze zgostitev (agent, mapa, besedilo, pogoj); zaledje preveri agenta, mapo, prepovedane mape in pogoj. */
  private async dodeliAgentNalogo(t: Record<string, unknown>) {
    const a = this.agentiNalogStreznika();
    const { posiljatelj, agent, mapa, besedilo, pogoj } = t;
    if (typeof agent !== "string" || typeof mapa !== "string" || typeof besedilo !== "string" || typeof pogoj !== "string"
      || agent.length > 20 || mapa.length > 512 || besedilo.length > 8000 || pogoj.length > 40) throw new Napaka(400, "oblika", "Manjka agent, mapa, besedilo ali pogoj.");
    await this.preveri(posiljatelj, t, (c, e) => nizDodelitveAgentNaloge(posiljatelj as string, zgostitevDodelitve(agent, mapa, besedilo, pogoj), c, e));
    const z = await this.zaledjeGradenj(() => a.dodeli(agent, mapa, besedilo, pogoj));
    return { status: 202, telo: { id: z.id } };
  }

  /** NALOGA-76: »Ustavi vse« s telefona (podpis naprave ozjega kroga); ustavitev ne potrebuje modela in ne zaveze. */
  private async ustaviVse(t: Record<string, unknown>) {
    if (!this.m.ustaviVse) throw new Napaka(404, "ni", "Ni take poti.");
    const { posiljatelj } = t;
    await this.preveri(posiljatelj, t, (c, e) => nizUstaviVse(posiljatelj as string, c, e));
    this.ustaviNamestitve();
    const { napake } = await this.m.ustaviVse(posiljatelj as string);
    return { status: 202, telo: { ustavljeno: napake.length === 0, napake } };
  }

  /** Namestitev programa ni pod ustaviVsePoteke: odprte ponudbe se zavrzejo (z izidom), tekoca namestitev se prekine. */
  private ustaviNamestitve(): void {
    for (const [z, nm] of this.namestitve) {
      const n = this.naloge.get(nm.nalogaId);
      if (!n?.odprte.delete(z)) continue;
      this.dogodek(nm.nalogaId, { vrsta: "izid", ok: false, besedilo: `Programa ${nm.ime} nisem namestila: lastnik je ustavil vse (»Ustavi vse«).` });
    }
    this.namestitve.clear();
    for (const n of this.naloge.values()) n.namestitev?.abort();
  }

  /**
   * Telefon vprasa lokalni model na racunalniku: podpis veze id, navodilo in besedilo. Odgovor pride kot dogodek »izid« (telefon bere
   * /dogodki kot pri nalogi, ker model lahko odgovarja dlje od roka ene zahteve); /ustavi zavrze poznejsi izid. Brez orodij in dejanj.
   */
  private async lokalniModel(t: Record<string, unknown>) {
    const m = this.m.lokalniModel;
    if (!m) throw new Napaka(404, "ni", "Ni take poti.");
    const { id, posiljatelj, sistem, besedilo } = t;
    if (typeof id !== "string" || !ID_NALOGE_TELEFONA.test(id)) throw new Napaka(400, "oblika", "Id mora imeti 22-64 znakov [A-Za-z0-9_-].");
    if (typeof sistem !== "string" || typeof besedilo !== "string" || !besedilo.trim() || sistem.length + besedilo.length > NAJVEC_ZNAKOV_LOKALNI_MODEL
      || !praviUnicode(sistem) || !praviUnicode(besedilo)) {
      throw new Napaka(400, "oblika", "Besedilo je prazno, predolgo ali ni veljaven Unicode.");
    }
    const ustavljeno = await ustavljenoVse(this.m.root);
    await this.preveri(posiljatelj, t, (c, e) => nizLokalnegaModela(id, posiljatelj as string, sistem, besedilo, c, e));
    if (ustavljeno) throw new Napaka(423, "ustavljeno", "Lastnik je ustavil vse (»Ustavi vse«); nadaljuje lahko samo na racunalniku.");
    if (!(await m.razpolozljiv().catch(() => false))) throw new Napaka(404, "ni", "Lokalni model ni nastavljen.");
    // od tu do rezervacije brez await: dve oddaji istega id ne dobita dveh klicev
    if (this.vGrobu(posiljatelj as string, id) || this.naloge.has(id) || this.zacenja.has(id)) throw new Napaka(409, "obstaja", "Naloga s tem id ze obstaja.");
    this.pocisti();
    if (this.naloge.size + this.zacenja.size >= NAJVEC_NALOG) throw new Napaka(429, "prevec", "Prevec nalog hkrati.");
    // en model, en klic naenkrat: dolga vrsta bi ga zasedla za ure in drzala mesta v skupni tabeli nalog
    if (this.cakaLokalnih >= NAJVEC_CAKA_LOKALNI_MODEL) throw new Napaka(429, "prevec", "Prevec vprasanj caka na lokalni model.");
    const n: NalogaTelefona = { posiljatelj: posiljatelj as string, samostojna: true, dogodki: [], koncano: false, cas: this.zdaj(), odprte: new Map(), cakajo: new Set() };
    this.naloge.set(id, n);
    this.cakaLokalnih++;
    this.vrstaLokalnega = this.vrstaLokalnega.then(async () => {
      this.cakaLokalnih--;
      if (n.ustavljena || this.naloge.get(id) !== n) return;
      // ugasnjen streznik in »Ustavi vse« veljata tudi za vprasanja, ki so ze cakala v vrsti (izid zapre vnos, ce se streznik zazene znova)
      if (!this.streznik) return void this.dogodek(id, { vrsta: "izid", ok: false, besedilo: "Asistentka na računalniku je bila ustavljena." });
      if (await ustavljenoVse(this.m.root)) return void this.dogodek(id, { vrsta: "izid", ok: false, besedilo: "Lastnik je ustavil vse (»Ustavi vse«)." });
      // tudi sinhrona izjema klica je samo neuspel izid tega vprasanja
      const r = await Promise.resolve().then(() => m.vprasaj(sistem, besedilo)).catch(() => ({ ok: false as const, sporocilo: "Klic lokalnega modela ni uspel." }));
      this.dogodek(id, { vrsta: "izid", ok: r.ok, besedilo: r.ok ? r.text : r.sporocilo });
    }).catch((e: unknown) => {
      // zavrnjena veriga bi ustavila vsa poznejsa vprasanja; vprasanje brez izida bi telefon cakal do roka
      this.dnevnik(`lokalni model: ${String(e instanceof Error ? e.message : e).slice(0, 200)}`);
      if (!n.koncano && this.naloge.get(id) === n) try { this.dogodek(id, { vrsta: "izid", ok: false, besedilo: "Klic lokalnega modela ni uspel." }); } catch { /* dnevnik ze ima vzrok */ }
    });
    return { status: 202, telo: { id } };
  }

  /** Preklic dodeljene naloge s telefona: podpis veze id. */
  private async prekliciAgentNalogo(t: Record<string, unknown>) {
    const a = this.agentiNalogStreznika();
    const { posiljatelj, id } = t;
    if (typeof id !== "string" || !/^[a-f0-9]{16}$/.test(id)) throw new Napaka(400, "oblika", "Neveljaven id.");
    await this.preveri(posiljatelj, t, (c, e) => nizPreklicaAgentNaloge(posiljatelj as string, id, c, e));
    await this.zaledjeGradenj(() => a.preklici(id));
    return { status: 202, telo: { id } };
  }

  private vprasanjaStreznika() {
    if (!this.m.vprasanjaAgentov) throw new Napaka(404, "ni", "Ni take poti.");
    return this.m.vprasanjaAgentov;
  }

  /** Cakajoce poizvedbe /agent-vprasanja?odkar=: izklop streznika jih prekine (brez visecih casovnikov). */
  private readonly cakanjaVprasanj = new Set<AbortController>();

  /**
   * Vprasanja agentov in zadnje vrstice dela (podpisana poizvedba); samo branje. 27. 12. 2026: z »odkar« (zadnja znana stevilka sprememb)
   * odgovor pocaka na spremembo shrambe in doda `zap` in `sprememba`; podpis in ozji krog se preverita PRED cakanjem. Brez »odkar« je odgovor
   * natanko dosedanji (starejsi telefon).
   */
  private async stanjeVprasanjAgentov(url: URL, res: ServerResponse) {
    const a = this.vprasanjaStreznika();
    const { posiljatelj, t } = this.podpisPoizvedbe(url);
    await this.preveri(posiljatelj, t, (c, e) => nizStanjaVprasanj(posiljatelj as string, c, e));
    const odkar = url.searchParams.get("odkar");
    if (odkar === null || !a.cakaj) return await a.stanje();
    if (!/^-?\d{1,15}$/.test(odkar)) throw new Napaka(400, "oblika", "Neveljaven odkar.");
    const ac = new AbortController();
    const prekini = () => ac.abort();
    this.cakanjaVprasanj.add(ac);
    res.once("close", prekini);
    if (res.destroyed) ac.abort();
    try {
      // cakal: false = odgovor brez cakanja (nic ne tece, »Ustavi vse«, meja cakajocih): telefon naj ne vprasa takoj znova
      const { zap, cakal } = await a.cakaj(Number(odkar), posiljatelj as string, ac.signal);
      return { ...((await a.stanje()) as object), zap, sprememba: zap !== Number(odkar), cakal };
    } finally {
      this.cakanjaVprasanj.delete(ac);
      res.off("close", prekini);
    }
  }

  /**
   * L1b (lastnik 22. 12. 2026): slika okna, o kateri Lina na svojem zaslonu prav zdaj vprasa. Podpis veze id vprasanja; po odgovoru, roku ali
   * novem vprasanju je ni (404). Racunalnik po njej od te naprave sprejme »dovoli«.
   */
  private async slikaVprasanjaAgenta(url: URL, res: ServerResponse): Promise<void> {
    const a = this.vprasanjaStreznika();
    const { posiljatelj, t } = this.podpisPoizvedbe(url);
    const id = url.searchParams.get("id") ?? "";
    if (!/^[a-f0-9]{16}$/.test(id)) throw new Napaka(400, "oblika", "Neveljaven id.");
    const { nizSlikeVprasanja } = await import("./kanal-claude.ts");
    await this.preveri(posiljatelj, t, (c, e) => nizSlikeVprasanja(posiljatelj as string, id, c, e));
    const s = (await a.slika?.(id, posiljatelj as string)) ?? { napaka: "ni" as const };
    if ("png" in s) {
      // po kosih: rok mirovanja streznika sicer prekine tudi prenos, ki po pocasni povezavi napreduje; zastalega prekine in sprosti mesto naprave
      const { png, konec } = s;
      const kosi = function* () { for (let i = 0; i < png.length; i += 65_536) yield png.subarray(i, i + 65_536); };
      res.writeHead(200, { "content-type": "image/png", "content-length": png.length, "cache-control": "no-store" });
      return await pipeline(kosi, res).catch(() => void res.destroy()).finally(konec);
    }
    if (s.napaka === "prevec") throw new Napaka(429, "prevec", "Prevec zahtev za sliko.");
    throw s.napaka === "prevelika" ? new Napaka(413, "prevelika", "Slika je prevelika za telefon.") : new Napaka(404, "ni", "Slike ni.");
  }

  /** Odgovor s telefona: podpis veze id, odlocitev (dovoli/zavrni) in zgostitev prikazanega; velja enkrat, samo za odprto vprasanje. */
  private async odgovorVprasanjaAgenta(t: Record<string, unknown>) {
    const a = this.vprasanjaStreznika();
    const { posiljatelj, id, odlocitev, zgostitev } = t;
    if (typeof id !== "string" || !/^[a-f0-9]{16}$/.test(id) || (odlocitev !== "dovoli" && odlocitev !== "zavrni")
      || typeof zgostitev !== "string" || !/^[a-f0-9]{64}$/.test(zgostitev)) throw new Napaka(400, "oblika", "Neveljaven id, odlocitev ali zgostitev.");
    await this.preveri(posiljatelj, t, (c, e) => nizOdgovoraVprasanja(posiljatelj as string, id, odlocitev, zgostitev, c, e));
    await this.zaledjeGradenj(() => a.odgovori(id, odlocitev, zgostitev, posiljatelj as string));
    return { status: 202, telo: { id } };
  }

  /** Stanje gradenj (podpisana poizvedba); samo branje. */
  private async stanjeGradenj(url: URL) {
    const g = this.gradnjeStreznika();
    const { posiljatelj, t } = this.podpisPoizvedbe(url);
    await this.preveri(posiljatelj, t, (c, e) => nizStanjaGradenj(posiljatelj as string, c, e));
    return await this.zaledjeGradenj(() => g.stanje());
  }

  /** Predlog s telefona: podpis veze tok in vejo; nicesar ne zazene (zagon je posebna potrditev). */
  private async predlogGradnje(t: Record<string, unknown>) {
    const g = this.gradnjeStreznika();
    const { posiljatelj, tok, veja } = t;
    if (typeof tok !== "string" || typeof veja !== "string" || tok.length > 40 || veja.length > 120) throw new Napaka(400, "oblika", "Manjka tok ali veja.");
    await this.preveri(posiljatelj, t, (c, e) => nizPredlogaGradnje(posiljatelj as string, tok, veja, c, e));
    // dovoljenje za podobne velja samo za napravo, ki ga je dala, in dokler je v ozjem krogu (kljuci iz kanal-claude.json)
    const kljuci = (await this.kanal()).dovoljene;
    const p = await this.zaledjeGradenj(() => g.predlog(tok, veja, { naprava: posiljatelj as string, kljuci }));
    // stanje: »caka« = telefon pokaze potrditev; drugo = zagnano po dovoljenju za podobne (druga potrditev ni potrebna)
    return { status: 202, telo: { id: p.id, zgostitev: p.zgostitev, stanje: p.stanje ?? "caka" } };
  }

  /** Potrditev zagona s telefona: podpis veze id predloga in zgostitev (repozitorij, tok, veja). */
  private async potrdiGradnjo(t: Record<string, unknown>) {
    const g = this.gradnjeStreznika();
    const { posiljatelj, id, zgostitev } = t;
    if (typeof id !== "string" || !/^[a-f0-9]{16}$/.test(id) || typeof zgostitev !== "string" || !/^[a-f0-9]{64}$/.test(zgostitev)) throw new Napaka(400, "oblika", "Neveljaven id ali zgostitev.");
    await this.preveri(posiljatelj, t, (c, e) => nizPotrditveGradnje(posiljatelj as string, id, zgostitev, c, e));
    // »Velja tudi za vse podobne« (privzeto obkljukano na telefonu): LOCEN podpis nad tokom in vejo z istim casom in enkratnim nizom;
    // brez njega (ali z neveljavnim) je potrditev enkratna kot prej. Neoznaceno polje v telesu brez podpisa ne pomeni nicesar.
    const pp = t.podobnePodpis;
    const kljuc = typeof pp === "string" && pp.length <= 200 ? (await this.kanal()).dovoljene.get(posiljatelj as string) : undefined;
    const podobne = kljuc ? { naprava: posiljatelj as string, kljuc, cas: t.cas as number, enkratni: t.enkratni as string, podpis: pp as string } : undefined;
    await this.zaledjeGradenj(() => g.potrdi(id, zgostitev, podobne));
    return { status: 202, telo: { id } };
  }

  /**
   * APK zadnje potrjene gradnje: datoteka se odpre brez sledenja povezavi, vsota se izracuna iz ISTE odprte datoteke in mora biti
   * enaka zapisani; sele nato se poslje (brez Range). Glave: x-lina-sha256, x-lina-paket, x-lina-gradnja, content-length.
   */
  private async apkGradnje(url: URL, res: ServerResponse): Promise<void> {
    const g = this.gradnjeStreznika();
    const { posiljatelj, t } = this.podpisPoizvedbe(url);
    await this.preveri(posiljatelj, t, (c, e) => nizApkGradnje(posiljatelj as string, c, e));
    const a = await g.apk();
    if (!a) throw new Napaka(404, "ni", "Ni potrjene gradnje APK.");
    let ds;
    try {
      // O_NONBLOCK: FIFO na poti ne obvisi ze ob odpiranju (pregled 0225 A-16); za navadno datoteko nima ucinka
      ds = await odpriBrezPovezave(a.pot, fsKonstante.O_RDONLY | (fsKonstante.O_NOFOLLOW ?? 0) | (fsKonstante.O_NONBLOCK ?? 0));
    } catch {
      throw new Napaka(404, "ni", "Ni potrjene gradnje APK.");
    }
    try {
      // vrsta in velikost se preverita PRED branjem (A-16): FIFO, naprava ali spremenjena datoteka se ne bere
      const st = await ds.stat();
      if (!st.isFile() || st.size === 0 || st.size !== a.velikost) throw new Napaka(409, "vsota", "Datoteka se je spremenila.");
      // odjemalec, ki je ze prekinil, ne dobi nicesar (A-11: prej je obljuba spodaj visela in deskriptor ostal odprt)
      if (res.destroyed) return;
      const h = createHash("sha256");
      for await (const k of ds.createReadStream({ start: 0, end: st.size - 1, autoClose: false })) h.update(k as Buffer);
      if (h.digest("hex") !== a.sha256) throw new Napaka(409, "vsota", "Datoteka se je spremenila.");
      if (res.destroyed) return;
      res.writeHead(200, {
        "content-type": "application/vnd.android.package-archive",
        "content-length": st.size,
        "cache-control": "no-store",
        "x-lina-sha256": a.sha256,
        "x-lina-paket": a.paket,
        "x-lina-gradnja": a.id,
      });
      // pipeline se konca tudi ob prekinitvi odjemalca ali napaki branja (vticnica se tedaj zapre, ne visi)
      await pipeline(ds.createReadStream({ start: 0, end: st.size - 1, autoClose: false }), res).catch(() => {
        res.destroy();
      });
    } finally {
      await ds.close();
    }
  }

  /** Naloga 20: seznam knjiznice slik (podpisana poizvedba); samo metapodatki, brez poziva in poti; najnovejsi do meje odgovora. */
  private async seznamSlik(url: URL) {
    const { posiljatelj, t } = this.podpisPoizvedbe(url);
    await this.preveri(posiljatelj, t, (c, e) => nizSeznamaSlik(posiljatelj as string, c, e));
    // branje s telefona ne premakne pokvarjene datoteke (to naredi samo lastnikova pot); polja so omejena (slike.json je lokalni vnos)
    const slike = (await preberiKnjiznico(this.m.root, { premakniPokvarjen: false })).slike
      .filter((s) => typeof s.datoteka === "string" && DATOTEKA_KNJIZNICE.test(s.datoteka))
      .slice(0, 60)
      .map((s) => {
        const pripona = s.datoteka.split(".")[1] as keyof typeof MIME_KNJIZNICE;
        // samo nizi: String() na objektu iz slike.json lahko vrze (toString: null) in en zapis bi podrl cel seznam (500)
        const niz = (x: unknown, n: number) => (typeof x === "string" ? x.slice(0, n) : "");
        return {
          id: s.id, serija: typeof s.serija === "string" && /^[a-z0-9]{12}$/.test(s.serija) ? s.serija : "", cas: niz(s.cas, 30),
          opis: niz(s.opis, 200), model: niz(s.model, 60), bajtov: Number.isSafeInteger(s.bajtov) ? s.bajtov : 0,
          mime: MIME_KNJIZNICE[pripona], vrsta: pripona === "mp4" ? "video" : "slika",
        };
      });
    return { slike: dogodkiDoMeje(slike, NAJVEC_ODGOVOR_DOGODKOV_B) };
  }

  /**
   * Naloga 20: ena slika ali video iz knjiznice kot surovi bajti: id iz knjiznice, ime po vzorcu, mapa ni povezava, datoteka se odpre
   * brez sledenja povezavi, velikost = zapis v knjiznici, vsebina = pripona (PNG/JPEG/MP4), sha256 in telo iz istega branja.
   */
  private async slikaKnjiznice(url: URL, res: ServerResponse): Promise<void> {
    const { posiljatelj, t } = this.podpisPoizvedbe(url);
    const id = url.searchParams.get("id") ?? "";
    if (!/^[a-z0-9]{12}$/.test(id)) throw new Napaka(400, "oblika", "Neveljaven id.");
    await this.preveri(posiljatelj, t, (c, e) => nizSlike(posiljatelj as string, id, c, e));
    const z = (await preberiKnjiznico(this.m.root, { premakniPokvarjen: false })).slike.find((s) => s.id === id);
    if (!z || typeof z.datoteka !== "string" || !DATOTEKA_KNJIZNICE.test(z.datoteka)) throw new Napaka(404, "ni", "Slike ni v knjiznici.");
    const pripona = z.datoteka.split(".")[1] as keyof typeof MIME_KNJIZNICE;
    const mapa = path.join(this.m.root, MAPA_SLIK);
    // O_NOFOLLOW velja samo za zadnji del poti: mapa slik sama ne sme biti povezava drugam
    const sm = await lstat(mapa).catch(() => null);
    if (!sm || sm.isSymbolicLink() || !sm.isDirectory()) throw new Napaka(404, "ni", "Slike ni v knjiznici.");
    let ds;
    try {
      ds = await odpriBrezPovezave(path.join(mapa, z.datoteka), fsKonstante.O_RDONLY | (fsKonstante.O_NOFOLLOW ?? 0) | (fsKonstante.O_NONBLOCK ?? 0));
    } catch {
      throw new Napaka(404, "ni", "Slike ni v knjiznici.");
    }
    try {
      const st = await ds.stat();
      if (!st.isFile() || st.size === 0 || st.size !== z.bajtov || st.size > (pripona === "mp4" ? NAJVEC_BAJTOV_VIDEA : NAJVEC_BAJTOV_SLIKE)) throw new Napaka(404, "ni", "Slike ni v knjiznici.");
      // Pretok iz enega opisnika (video do 60 MB ni cel v pomnilniku na zahtevo): 1. prehod vsota in vrsta, 2. prehod telo, ki se
      // konca SAMO, ce so poslani bajti enaki zgoscenim (sicer se povezava prekine pred zadnjim kosom - odjemalec nima cele datoteke).
      const preberi = () => ds.createReadStream({ start: 0, end: st.size - 1, autoClose: false });
      const h = createHash("sha256");
      let glava = Buffer.alloc(0);
      let n = 0;
      for await (const k of preberi()) {
        const b = k as Buffer;
        if (glava.length < 12) glava = Buffer.concat([glava, b.subarray(0, 12 - glava.length)]);
        h.update(b);
        n += b.length;
      }
      if (n !== st.size) throw new Napaka(409, "vsota", "Datoteka se je spremenila.");
      const png = glava.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      const jpg = glava[0] === 0xff && glava[1] === 0xd8 && glava[2] === 0xff;
      const mp4 = glava.length >= 12 && glava.subarray(4, 8).toString("latin1") === "ftyp";
      if (!(pripona === "png" ? png : pripona === "jpg" ? jpg : mp4)) throw new Napaka(404, "ni", "Slike ni v knjiznici.");
      const vsota = h.digest("hex");
      if (res.destroyed) return;
      res.writeHead(200, { "content-type": MIME_KNJIZNICE[pripona], "content-length": st.size, "cache-control": "no-store", "x-lina-sha256": vsota });
      const h2 = createHash("sha256");
      let zadnji: Buffer | null = null;
      let poslano = 0;
      const enakaVsota = new Transform({
        transform(k: Buffer, _e, cb) {
          h2.update(k);
          poslano += k.length;
          const prej = zadnji;
          zadnji = k;
          cb(null, prej ?? undefined);
        },
        flush(cb) {
          if (poslano !== st.size || h2.digest("hex") !== vsota) return cb(new Error("vsota"));
          cb(null, zadnji ?? undefined);
        },
      });
      await pipeline(preberi(), enakaVsota, res).catch(() => {
        res.destroy();
      });
    } finally {
      await ds.close();
    }
  }

  private neznan(naslov: string): void {
    const t = this.zdaj();
    const s = (this.neznani.get(naslov) ?? []).filter((x) => t - x < 60_000);
    s.push(t);
    this.neznani.set(naslov, s);
    if (this.neznani.size > 2000) for (const [k, v] of this.neznani) if (!v.some((x) => t - x < 60_000)) this.neznani.delete(k);
    if (s.length > NAJVEC_NEZNANIH_NA_MINUTO) throw new Napaka(429, "prevec", "Prevec poizvedb.");
  }

  /** Koncane naloge se pozabijo po 1 h, vse po 24 h. */
  private pocisti(): void {
    const t = this.zdaj();
    for (const [id, n] of this.naloge) if ((n.koncano && t - n.cas > 3600_000) || t - n.cas > 24 * 3600_000) { n.namestitev?.abort(); this.naloge.delete(id); }
    for (const [z, nm] of this.namestitve) if (!this.naloge.has(nm.nalogaId)) this.namestitve.delete(z);
    if (t - this.zadnjeCiscenjeDnevnikov > 3600_000) { this.zadnjeCiscenjeDnevnikov = t; void this.pocistiDnevnike(); }
  }
}
