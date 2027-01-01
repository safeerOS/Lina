/**
 * Pravi priklop poti telefona (L3): prilagodilnik (telefon-prikljucek.ts) z resnicnimi odvisnostmi mosta (zeton procesa ni
 * potreben, Live prek Vertex, stalni posnetki Line, zapis klica v knjigi, zasedenost linije kot pri poti Twilio).
 * Registracija sama NIC ne vklopi: streznik poti /api/voice/telefon tece samo, ce je lastnik vklopil stikalo (privzeto
 * izklopljeno; neodvisni varnostni pregled pred vklopom se ni opravljen), brez priklopa povezava dobi 503.
 * Varovalke kot pot Twilio (L-04): linija odprta, nacin prevzema in ura, »en klic naenkrat« (sprejemKlicaTelefona).
 */
import { nastaviPrikljucekTelefona } from "../glas-telefon.server.ts";
import { opozoriloPotrjeno } from "../opozorilo.server.ts";
import { preveriKlicatelja, zapisiZavrnjenKlic } from "../filter-klicev.server.ts";
import { loadPravila } from "../pravila.server.ts";
import { govoriLokalno, lokalniGlasNaVoljo, prepisiLokalno } from "../glas-lokalni.server.ts";
import { uvodKlica } from "../povzetek.ts";
import { loadLine, recordCaller, zacniKlicLive, zakljuciKlic } from "../service.server.ts";
import { tajnicaLokalno } from "../svetovalec.server.ts";
import { prikljucekLokalni } from "./telefon-lokalni.ts";
import { resolveDataDir } from "../store.server.ts";
import { odlocitevLinije } from "../ure.ts";
import { osveziAktivniKlic, prevzemiLinijo, sprostiAktivniKlic } from "../voice.server.ts";
import { prikljucekZaMost } from "./telefon-prikljucek.ts";
import { posnetekPcm16 } from "./posnetek.server.ts";
import { MESANICA_RNNOISE_16K, pravaOdvisnost } from "./vstop.server.ts";
import { ciscenjeKlicevVklopljeno } from "../zvok-ciscenje.server.ts";
import { nalozRnnoise, ocistiPosnetekRnnoiseAsinhrono, type RnnoiseModul } from "../zvok-rnnoise.server.ts";

export type IzidSprejema = "zaprto" | "prevzem" | "zasedeno" | "zavrnjen";

/**
 * Ali Lina klic telefona sprejme: null = da (linija je zasedena za ta sid), sicer razlog. Enaki pogoji kot pri Twiliu:
 * line.open; odlocitevLinije (nacin prevzema in ura; telefon je klic ze preusmeril, zato je cakanje zvonjenja izpolnjeno);
 * zasedenost (en klic naenkrat, skupaj s potjo Twilio). Nastavitev naPot tu NE velja: stikalo glasu telefona je locena odlocitev lastnika.
 */
export async function sprejemKlicaTelefona(root: string, sid: string, zdaj: () => Date = () => new Date(), od = ""): Promise<IzidSprejema | null> {
  // Telefon je klic tu ze dvignil (prevzem po izteku zvonjenja), zavrnitev ga odlozi. Zato samo rocna blokada: tujine tu ne zavrnemo, ker
  // stikov telefona racunalnik ne pozna, in VIP ne vrne »prevzem« (klicatelja bi prekinil); oboje odloci telefon pred dvigom.
  if ((await preveriKlicatelja(od, root)) === "blokirana") {
    await zapisiZavrnjenKlic({ callSid: sid, from: od, razlog: "blokirana", prekinjen: true }, root);
    return "zavrnjen";
  }
  return (await nesprejemLinije(root, zdaj)) ?? ((await prevzemiLinijo(root, sid)) ? null : "zasedeno");
}

/** Linija in nacin prevzema ob tej uri (brez zasedenosti): en vir za sprejem klica in za »Lina sprejema« (OpenLine, telefon). */
async function nesprejemLinije(root: string, zdaj: () => Date): Promise<"zaprto" | "prevzem" | null> {
  const [line, pravila] = await Promise.all([loadLine(root), loadPravila(root)]);
  if (!line.open) return "zaprto";
  const odlocitev = odlocitevLinije({
    nacin: pravila.prevzem, cakanjeSekund: pravila.cakanjeSekund, zvonjenjeSekund: pravila.cakanjeSekund, now: zdaj(), hours: line.catalog.company.hours,
  });
  return odlocitev === "lina" ? null : "prevzem";
}

/**
 * Lastnik 16. 12. 2026: »Lina ne sprejema« (opozorilo ni potrjeno, linija zaprta, nacin ob tej uri) velja povsod - telefon tak klic
 * pusti zvoniti uporabniku, tudi Lina na telefonu se ne oglasi. Zasedenost tu ni (velja za posamezen klic).
 */
export async function linaSprejemaKlice(root: string, zdaj: () => Date = () => new Date()): Promise<boolean> {
  return (await opozoriloPotrjeno(root)) && (await nesprejemLinije(root, zdaj)) === null;
}

/**
 * 16. 12. 2026: ali bi Lina klic s telefona zdaj res sprejela z glasom (OpenLine dobi to po stdin; brez glasu klica ne prevzame in
 * telefon se oglasi sam ali zvoni uporabniku, namesto da klicatelj slisi samo opravicilo) in ali Lina sploh sprejema (linaSprejemaKlice).
 */
export async function glasZaKlicTelefona(root: string, tece?: () => boolean): Promise<{ glas: boolean; sprejema: boolean }> {
  const teceGlas = tece ?? (await import("../glas-telefon.server.ts")).glasTelefonaTece; // `tece` samo v preizkusih
  const sprejema = await linaSprejemaKlice(root);
  // T1: telefon dobi »glas«, ko ga bo sprejela LOCALNA tajnica (lokalni Whisper/Piper, brez Vertex možganov) ALI most Live (Vertex možgani + projekt) — ista izbira kot priključek spodaj.
  const glas = teceGlas() && ((lokalniGlasNaVoljo() && tajnicaLokalno(root)) || (await (await import("../glas.server.ts")).liveNaVoljo(root)));
  return { glas, sprejema };
}

/** Opozorilo ob prvem zagonu (lastnik 24. 11. 2026): brez potrditve »Razumem« Lina klica telefona ne sprejme. */
export async function sprejemTelefonaZOpozorilom(root: string, sid: string, zdaj: () => Date = () => new Date(), od = ""): Promise<IzidSprejema | null> {
  return (await opozoriloPotrjeno(root)) ? sprejemKlicaTelefona(root, sid, zdaj, od) : "zaprto";
}

/** Posnetek izreka pred lokalnim prepisom: isto stikalo in cistilnik kot pot Live (RNNoise 16 kHz); napaka = surov zvok. */
export async function ocistiZaPrepis(root: string, pcm: Buffer, modul?: RnnoiseModul): Promise<Buffer> {
  try {
    const m = (await ciscenjeKlicevVklopljeno(root)) ? (modul ?? (await nalozRnnoise())) : null;
    if (!m) return pcm;
    const vzorci = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1)));
    const y = await ocistiPosnetekRnnoiseAsinhrono(m, vzorci, 16000, MESANICA_RNNOISE_16K);
    return Buffer.from(y.buffer, y.byteOffset, y.byteLength);
  } catch {
    return pcm;
  }
}

export function registrirajPrikljucekTelefona(dir?: string): void {
  const root = resolveDataDir(dir);
  const dnevnik = (koda: string) => console.info(`[lina] glas telefona: ${koda}`);
  const live = prikljucekZaMost({
    odvisnosti: () => pravaOdvisnost(root, { osvezi: (sid) => osveziAktivniKlic(root, sid), sprosti: (sid) => sprostiAktivniKlic(root, sid) }, dnevnik),
    posnetekPcm16: posnetekPcm16(root),
    dnevnik,
    sprejem: (sid, od) => sprejemTelefonaZOpozorilom(root, sid, undefined, od),
    sprosti: (sid) => sprostiAktivniKlic(root, sid),
  });
  const lokalni = prikljucekLokalni({
    prepisi: async (pcm) => prepisiLokalno(await ocistiZaPrepis(root, pcm)),
    govori: govoriLokalno,
    // ta pot zvoka ne shrani, zato pozdrav ne sme obljubljati posnetka
    pozdrav: async () => uvodKlica({ ...(await loadPravila(root)), snemanjeVklop: false }, (await loadLine(root)).catalog.company.name),
    zacetek: (callSid, from, pozdrav) => zacniKlicLive({ callSid, from, pozdrav }, root),
    obrat: async (callSid, from, text) => {
      const r = await recordCaller({ callSid, from, text }, root);
      return { odgovor: r.reply, koncano: r.call.status === "zakljucen" };
    },
    konec: (sid) => zakljuciKlic(sid, root),
    sprejem: (sid, od) => sprejemTelefonaZOpozorilom(root, sid, undefined, od),
    sprosti: (sid) => sprostiAktivniKlic(root, sid),
    dnevnik,
  });
  // izbira velja za cel klic: lastnikovo stikalo »tudi tajnica« in nameščen lokalni glas, sicer most Live
  let izbran = live;
  nastaviPrikljucekTelefona({
    zacni: (klic, vrata) => {
      izbran = lokalniGlasNaVoljo() && tajnicaLokalno(root) ? lokalni : live;
      izbran.zacni(klic, vrata);
    },
    zvok: (pcm) => izbran.zvok(pcm),
    ustavi: (razlog) => izbran.ustavi(razlog),
  });
}
