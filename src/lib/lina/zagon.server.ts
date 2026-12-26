/**
 * Priprava glasu ob zagonu programa. Vticnik streznika (server/plugins/lina-zagon.ts) tece v drugem svezenju kode
 * kot obdelava zahtev in ima zato svoje kopije stanja v pomnilniku; ce bi glas pripravil sam, bi prvi klic pognal
 * drugo pripravo. Vticnik zato poslje eno notranjo zahtevo sem, da priprava tece v ISTI kopiji kot klici.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { registrirajVezoKlicev, uskladiAsistenta } from "./asistent-telefon.server.ts";
// locen uvoz: preizkus naloga-veza-openline zaklepa zgornjo vrstico dobesedno
import { registrirajRele } from "./asistent-telefon.server.ts";
import { zacniNadzorNaslova } from "./asistent-telefon.server.ts";
import { zazeniAvtonomijo } from "./avtonomija-izvedba.server.ts";
import { zazeniRazporejevalnik } from "./claude-naloge.server.ts";
import { uskladiGlasTelefona } from "./glas-telefon.server.ts";
import { registrirajPrikljucekTelefona } from "./live/telefon-zagon.server.ts";
import { ustvariVezoKlicev } from "./openline-veza.server.ts";
import { brezSignalaNezagnanim } from "./otrok-brez-pid.server.ts";
import { zazeniSamodejnoPreverbo } from "./posodobitev-samodejno.server.ts";
import { loadPravila } from "./pravila.server.ts";
import { uskladiRsdo } from "./rsdo-streznik.server.ts";
import { pripraviGlasObZagonu, type StanjeZagona } from "./service.server.ts";
import { uskladiSamodejniZagon } from "./samodejni-zagon.server.ts";
import { resolveDataDir } from "./store.server.ts";

const KLJUC = Symbol.for("lina.zagon.zeton");
const V_TEKU = Symbol.for("lina.zagon.v-teku");
export const GLAVA_ZAGONA = "x-lina-zagon";
export const POT_ZAGONA = "/api/zagon";

type Globalno = { [KLJUC]?: string; [V_TEKU]?: boolean };

/** Enkratni zeton zagona v pomnilniku procesa (globalThis je skupen obema svezenjema). Nikoli na disk ali v dnevnik. */
export function novZetonZagona(): string {
  const zeton = randomBytes(32).toString("hex");
  (globalThis as Globalno)[KLJUC] = zeton;
  return zeton;
}

function jeVeljavenZeton(dan: string): boolean {
  const shranjen = (globalThis as Globalno)[KLJUC];
  if (!shranjen) return false;
  const a = Buffer.from(dan), b = Buffer.from(shranjen); // dolzina v bajtih: vecbajtni znak sicer vrze RangeError
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Pregled racunalnika A4: izvede korak do `poskusi`-krat; napake so izpisane, ne pogoltnjene. Vrne true ob uspehu. */
export async function poskusiVecKrat(
  ime: string,
  korak: () => Promise<unknown>,
  o: { poskusi?: number; premorMs?: number; spi?: (ms: number) => Promise<void> } = {},
): Promise<boolean> {
  const poskusi = o.poskusi ?? 3;
  const spi = o.spi ?? ((ms: number) => new Promise<void>((v) => setTimeout(v, ms)));
  for (let i = 1; i <= poskusi; i++) {
    try {
      await korak();
      return true;
    } catch (e) {
      console.error(`lina: ${ime} ni uspel (poskus ${i}/${poskusi}): ${e instanceof Error ? e.message : String(e)}`);
      if (i < poskusi) await spi((o.premorMs ?? 2000) * i);
    }
  }
  return false;
}

/**
 * Notranja zahteva zagona. Brez veljavnega enkratnega zetona 403 - pot je sicer dosegljiva vsakomur, ki doseze
 * streznik, zato brez zetona ne naredi nicesar. Odgovor pove samo stanje linije.
 */
export async function handleZagonRequest(request: Request, dir?: string): Promise<Response> {
  const glave = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" };
  if (request.method !== "POST" || !jeVeljavenZeton(request.headers.get(GLAVA_ZAGONA) ?? "")) {
    return new Response("Prepovedano", { status: 403, headers: glave });
  }
  // En zagon, ena zahteva: zeton se porabi SELE ob uspesnem zagonu (A4: ob napaki ga vticnik lahko ponovi); sočasna ponovitev ne zazene dvakrat
  const g = globalThis as Globalno;
  if (g[V_TEKU]) return new Response("Prepovedano", { status: 403, headers: glave });
  g[V_TEKU] = true;
  try {
    return await izvediZagon(dir, glave);
  } finally {
    g[V_TEKU] = false;
  }
}

async function izvediZagon(dir: string | undefined, glave: Record<string, string>): Promise<Response> {
  brezSignalaNezagnanim(); // pred prvim zagonom kateregakoli programa
  const stanje: StanjeZagona = await pripraviGlasObZagonu(dir);
  // pot klicev (OpenLine) za telefon asistentke: ob vklopu telefona se zazene sama (#17, uporabnik ne vpise nic); vezava sama nic ne vklopi
  registrirajVezoKlicev(ustvariVezoKlicev());
  registrirajRele({}); // Global Link do pravega releja samo v tekocem programu, nikoli v preizkusih
  // vnaprej dodeljene naloge agentov (24. 11. 2026): casovnik razporejevalnika; zamujene ob zagonu se NE zazenejo (»zamujeno, potrdi«)
  zazeniRazporejevalnik(dir);
  // naloga 29: umaknjen shranjen model Claude -> naslednik z obvestilom, pred orkestratorjem in asistentko; brez omrezja
  await import("./keys.server.ts").then((m) => m.preslikajUmaknjeneModele(dir)).catch(() => undefined);
  // trajna prijava Google: preverba novega kljuca, ki jo je prekinil konec Line, tece naprej tudi brez odprtih Nastavitev
  await import("./google-trajna-prijava.server.ts").then((m) => m.nadaljujTrajno(resolveDataDir(dir))).catch(() => undefined);
  // zapis datotek iz pogovora, ki ga je prekinil konec Line: lastnik to izve v pogovoru (oznaka ob napaki ostane do naslednjega zagona)
  await Promise.all([import("./izidi-cakajoci.server.ts"), import("./asistent-pogovor.server.ts")])
    .then(([i, a]) => i.javiPrekinjeno(resolveDataDir(dir), (b) => a.dodajSporociloLine(resolveDataDir(dir), b, { izVirov: true })))
    .catch((e) => console.error(`lina: prekinjenega dela ni bilo mogoce javiti v pogovor: ${e instanceof Error ? e.message : String(e)}`));
  // obljubljen odgovor o posodobitvi Zeda, ki ga je prekinil konec Line; ne caka se (zed --version), brez oznake ne pogleda nicesar
  void Promise.all([import("./zed-posodobitev.server.ts"), import("./asistent-pogovor.server.ts"), import("./jezik.server.ts")])
    .then(async ([z, a, j]) => z.javiPrekinjenoOZedu(resolveDataDir(dir), (await j.razresiJezikUporabnika(dir)) === "en", (b) => a.dodajSporociloLine(resolveDataDir(dir), b, { zasebno: false })))
    .catch((e) => console.error(`lina: prekinjene posodobitve Zeda ni bilo mogoce javiti v pogovor: ${e instanceof Error ? e.message : String(e)}`));
  // orkestrator (25. 11. 2026): nadaljuje naloge iz shranjenega stanja in caka konec nalog pomocnikov; napaka Turbo nastavitve ne ustavi zagona orkestratorja
  const orkestratorTece = await poskusiVecKrat("nadaljevanje orkestratorja", async () => {
    const m = await import("./orkestrator.server.ts");
    await m.zagonPrivzetoTurbo(dir).catch(() => undefined);
    await m.zazeniOrkestrator(dir);
  });
  if (!orkestratorTece) console.error("lina: orkestrator se ob zagonu ni nadaljeval; naloge ostanejo, kot so bile (zagon Line ponovite)");
  // NALOGA-67: opazovanje racunalnika v ozadju samo pri stopnji »Obcasni povzetki« ali »Sproti« (privzeto »Samo ko dam nalogo«)
  await import("./opazovanje.server.ts").then((m) => m.zazeniOpazovanje(dir)).catch(() => undefined);
  // delo na Lininem zaslonu na telefonu (stanje, vprasanja, slika okna): pred telefonom, da ta ob zagonu ze vidi, kaj caka
  await Promise.all([import("./zaslon-telefon.server.ts"), import("./zanka-zaslona.server.ts")])
    .then(([m, z]) => m.poveziZaslonSTelefonom(resolveDataDir(dir), z))
    .catch((e) => console.error(`lina: most Lininega zaslona do telefona ni priklopljen: ${e instanceof Error ? e.message : String(e)}`));
  // delo Line v urejevalniku Zed na telefonu: samo prikaz; bere <podatki>/zed-delo
  await import("./zed-delo.server.ts").then((m) => m.poveziZedSTelefonom(resolveDataDir(dir)))
    .catch((e) => console.error(`lina: prikaz dela v Zedu na telefonu ni priklopljen: ${e instanceof Error ? e.message : String(e)}`));
  // telefon za asistentko: zazene se samo, ce ga je lastnik vklopil (privzeto izklopljeno); napaka ne podre zagona glasu
  await uskladiAsistenta(dir).catch(() => undefined);
  // naloga 15: ob menjavi omrezja (Wi-Fi -> kabel) Lina sama preide na nov naslov in vrne Global Link (vsakih 30 s)
  zacniNadzorNaslova(dir);
  // priklop mosta Live (L3) za ta streznik; sam nic ne vklopi, brez vklopljenega stikala pot telefona ne tece
  registrirajPrikljucekTelefona(dir);
  // glas telefona (/api/voice/telefon, L2): zazene se samo, ce ga je lastnik vklopil (privzeto izklopljeno)
  await uskladiGlasTelefona(dir).catch(() => undefined);
  // slovenski model RSDO: ce je stikalo vklopljeno, se nalozi v ozadju (zagona ne zadrzi)
  void loadPravila(dir)
    .then((p) => (p.dodatki?.slovenski === true ? uskladiRsdo(true) : undefined))
    .catch(() => undefined);
  // povezava OS -> Lina ($XDG_RUNTIME_DIR/lina/ukazi.sock, dogovor v1 17. 12. 2026): idempotentno; ob izhodu procesa se vticnica odstrani
  void import("./povezava-os.server.ts").then((m) => m.zazeniPovezavoOS({ root: resolveDataDir(dir) })).catch(() => undefined);
  // Lina MCP (F6, vrstica 29): vticnica <mapa>/kanal/lina-mcp.sock samo, ce je lastnik MCP vklopil (zeton) in ima geslo
  void import("./lina-mcp-izvedba.server.ts").then((m) => m.zazeniLinaMcp({ root: resolveDataDir(dir) })).catch(() => undefined);
  // naloga 31: OmniRoute, ki ga je namestila Lina in je v Mozganih, se zazene v ozadju (samo 127.0.0.1; ob koncu Line se ustavi)
  void import("./omniroute-namestitev.server.ts").then((m) => m.zazeniObZagonu(dir)).catch(() => undefined);
  // urnik samostojnih opravil (pravila avtonomije): sam nic ne vklopi; brez vklopljenih pravil obhod ne naredi nicesar
  zazeniAvtonomijo(resolveDataDir(dir));
  // rutine in proaktivni pregledi (OpenBot/OpenDuet): vsakih 60 s preveri, ali je katera vklopljena rutina na vrsti
  await import("./rutine.server.ts").then((m) => m.zazeniUrnikRutin(dir)).catch(() => undefined);
  // naloga 28: samodejna preverba posodobitev (2 min po zagonu, nato 6 h); samo namescena lupina, stikalo privzeto vklopljeno
  zazeniSamodejnoPreverbo(dir);
  // zagon ob prijavi (naloga 21): privzeto vklopljen; vnos XDG zapise samo streznik, ki ga je zagnala lupina; napaka ne podre zagona
  await uskladiSamodejniZagon(dir).catch(() => undefined);
  delete (globalThis as Globalno)[KLJUC];
  return new Response(stanje, { status: 200, headers: glave });
}
