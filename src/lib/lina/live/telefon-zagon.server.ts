/**
 * Pravi priklop poti telefona (L3): prilagodilnik (telefon-prikljucek.ts) z resnicnimi odvisnostmi mosta (zeton procesa ni
 * potreben, Live prek Vertex, stalni posnetki Line, zapis klica v knjigi, zasedenost linije kot pri poti Twilio).
 * Registracija sama NIC ne vklopi: streznik poti /api/voice/telefon tece samo, ce je lastnik vklopil stikalo (privzeto
 * izklopljeno; neodvisni varnostni pregled pred vklopom se ni opravljen), brez priklopa povezava dobi 503.
 * Varovalke kot pot Twilio (L-04): linija odprta, nacin prevzema in ura, »en klic naenkrat« (sprejemKlicaTelefona).
 */
import { nastaviPrikljucekTelefona } from "../glas-telefon.server.ts";
import { opozoriloPotrjeno } from "../opozorilo.server.ts";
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
import { pravaOdvisnost } from "./vstop.server.ts";

export type IzidSprejema = "zaprto" | "prevzem" | "zasedeno";

/**
 * Ali Lina klic telefona sprejme: null = da (linija je zasedena za ta sid), sicer razlog. Enaki pogoji kot pri Twiliu:
 * line.open; odlocitevLinije (nacin prevzema in ura; telefon je klic ze preusmeril, zato je cakanje zvonjenja izpolnjeno);
 * zasedenost (en klic naenkrat, skupaj s potjo Twilio). Nastavitev naPot tu NE velja: stikalo glasu telefona je locena odlocitev lastnika.
 */
export async function sprejemKlicaTelefona(root: string, sid: string, zdaj: () => Date = () => new Date()): Promise<IzidSprejema | null> {
  const [line, pravila] = await Promise.all([loadLine(root), loadPravila(root)]);
  if (!line.open) return "zaprto";
  const odlocitev = odlocitevLinije({
    nacin: pravila.prevzem, cakanjeSekund: pravila.cakanjeSekund, zvonjenjeSekund: pravila.cakanjeSekund, now: zdaj(), hours: line.catalog.company.hours,
  });
  if (odlocitev !== "lina") return "prevzem";
  return (await prevzemiLinijo(root, sid)) ? null : "zasedeno";
}

/** Opozorilo ob prvem zagonu (lastnik 24. 11. 2026): brez potrditve »Razumem« Lina klica telefona ne sprejme. */
export async function sprejemTelefonaZOpozorilom(root: string, sid: string, zdaj: () => Date = () => new Date()): Promise<IzidSprejema | null> {
  return (await opozoriloPotrjeno(root)) ? sprejemKlicaTelefona(root, sid, zdaj) : "zaprto";
}

export function registrirajPrikljucekTelefona(dir?: string): void {
  const root = resolveDataDir(dir);
  const dnevnik = (koda: string) => console.info(`[lina] glas telefona: ${koda}`);
  const live = prikljucekZaMost({
    odvisnosti: () => pravaOdvisnost(root, { osvezi: (sid) => osveziAktivniKlic(root, sid), sprosti: (sid) => sprostiAktivniKlic(root, sid) }, dnevnik),
    posnetekPcm16: posnetekPcm16(root),
    dnevnik,
    sprejem: (sid) => sprejemTelefonaZOpozorilom(root, sid),
    sprosti: (sid) => sprostiAktivniKlic(root, sid),
  });
  const lokalni = prikljucekLokalni({
    prepisi: prepisiLokalno,
    govori: govoriLokalno,
    // ta pot zvoka ne shrani, zato pozdrav ne sme obljubljati posnetka
    pozdrav: async () => uvodKlica({ ...(await loadPravila(root)), snemanjeVklop: false }, (await loadLine(root)).catalog.company.name),
    zacetek: (callSid, from, pozdrav) => zacniKlicLive({ callSid, from, pozdrav }, root),
    obrat: async (callSid, from, text) => {
      const r = await recordCaller({ callSid, from, text }, root);
      return { odgovor: r.reply, koncano: r.call.status === "zakljucen" };
    },
    konec: (sid) => zakljuciKlic(sid, root),
    sprejem: (sid) => sprejemTelefonaZOpozorilom(root, sid),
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
