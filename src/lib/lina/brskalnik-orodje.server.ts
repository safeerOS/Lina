/**
 * Izoliran Playwright brskalnik pod varnostnimi vrati (strani-dovoljenja + splet-povezava + vbrizg).
 * - Vsak URL in preusmeritev mora cez strani-dovoljenja.server.ts (privzeto zavrnjeno) in preverbo IP (brez SSRF).
 * - Vsa prebrana vsebina strani gre skozi vbrizg.ts in vsebinaStraniKotPodatek().
 * - Privzeti pogon uporabi leni dinamicni uvoz playwright v svezem izoliranem kontekstu brez uporabnikovega profila.
 * - Ves promet Chromiuma gre skozi krajevnega posrednika (brskalnik-posrednik.server.ts), ki preveri vsak skok in vsako povezavo.
 */
import { homedir } from "node:os";
import { vObehJezikih } from "./besedila.ts";
import { posrednikPodjetja, zazeniPosrednika } from "./brskalnik-posrednik.server.ts";
import { jeVOmrezjuRacunalnika, razresiDns } from "./splet-povezava.server.ts";
import { jeZasebniIp } from "./splet.ts";
import { odlocitevZaStran } from "./strani-dovoljenja.server.ts";
import { vsebinaStraniKotPodatek, type OdlocitevStrani } from "./strani-dovoljenja.ts";
import { brezVbrizga, zabeleziVbrizg, zaznajVbrizg } from "./vbrizg.ts";

export const BRSKALNIK_ROK_MS = 15_000;
export const BRSKALNIK_NAJVEC_ROK_MS = 60_000;
export const BRSKALNIK_NAJVEC_ZNAKOV = 8000;
export const BRSKALNIK_TRDA_MEJA_ZNAKOV = 32_000;
/** Najdaljse cakanje, da stran po domcontentloaded narise vsebino in se omrezje umiri. */
export const BRSKALNIK_UMIRJANJE_MS = 5000;
/** Rok ene poizvedbe DNS. Daljsi od 5 s, ko sistem po molku prvega streznika DNS vprasa drugega. */
export const BRSKALNIK_ROK_DNS_MS = 8000;

const dnsVTeku = new Map<string, { rok: number; delo: Promise<string[]> }>();
let dnsVrsta: Promise<unknown> = Promise.resolve();
/**
 * Brskalnik sistemski DNS sprasuje po eno ime naenkrat. Klica getaddrinfo ni mogoce preklicati, Node pa zanj uporabi najvec dve niti za
 * ves proces: stran s pocasnim imenom bi s stotimi zahtevami ustavila DNS vsem delom Line. Poizvedba, ki ji je v vrsti potekel rok, odpade.
 */
function razresiPoVrsti(gostitelj: string): Promise<string[]> {
  const rok = Date.now() + BRSKALNIK_ROK_DNS_MS;
  const tece = dnsVTeku.get(gostitelj);
  if (tece) {
    tece.rok = rok;
    return tece.delo;
  }
  const delo: Promise<string[]> = dnsVrsta.then(() => (Date.now() < vnos.rok ? razresiDns(gostitelj) : Promise.reject(new Error("DNS: potekel rok v vrsti.")))).finally(() => dnsVTeku.delete(gostitelj));
  const vnos = { rok, delo };
  dnsVTeku.set(gostitelj, vnos);
  dnsVrsta = delo.catch(() => undefined);
  return delo;
}

export type MoznostiPreverbeUrl = {
  dir?: string;
  /** Samo za lokalne preizkuse proti 127.0.0.1/localhost (privzeto false). */
  dovoliLokalniTest?: boolean;
  preveriStran?: (izvor: string) => Promise<OdlocitevStrani>;
  razresiDns?: (gostitelj: string) => Promise<string[]>;
};

export type IzidPreverbeUrl =
  | { ok: true; url: URL; izvor: string; ips: string[] }
  | { ok: false; razlog: string };

function jeLokalniTestniGostitelj(gostitelj: string): boolean {
  const g = gostitelj.toLowerCase();
  return g === "127.0.0.1" || g === "localhost" || g === "::1" || g === "[::1]";
}

/**
 * Preveri, ali je URL dovoljen za brskalnik:
 * 1. samo https: (ali http: izkljucno za lokalni testni streznik, ce je dovoliLokalniTest === true),
 * 2. izvor mora biti dovoljen v strani-dovoljenja.server.ts (privzeto zavrnjeno),
 * 3. noben razreseni IP ne sme biti zaseben/lokalen ali v omrezju tega racunalnika (razen pri dovoliLokalniTest na loopbacku).
 * izPotrdila: naslov izdajatelja iz potrdila obiskane strani (AIA). Tam je po standardu navaden http in ni na seznamu strani, zato
 * tocki 1 in 2 zanj ne veljata; tocka 3 velja enako. Dovoljena so samo vrata 80: potrdilo ne sme izbirati storitve na tujem gostitelju.
 */
export async function preveriUrlBrskalnika(
  surovUrl: string,
  moznosti: MoznostiPreverbeUrl = {},
  izPotrdila = false,
): Promise<IzidPreverbeUrl> {
  if (typeof surovUrl !== "string" || !surovUrl.trim()) {
    return { ok: false, razlog: "Prazen URL." };
  }
  let url: URL;
  try {
    url = new URL(surovUrl.trim());
  } catch {
    return { ok: false, razlog: "Neveljaven URL." };
  }
  if (url.username || url.password) {
    return { ok: false, razlog: "URL ne sme vsebovati prijavnih podatkov." };
  }

  const dovoliLokal = moznosti.dovoliLokalniTest === true && jeLokalniTestniGostitelj(url.hostname);
  if (izPotrdila ? url.protocol !== "http:" : url.protocol !== "https:" && !(dovoliLokal && url.protocol === "http:")) {
    return { ok: false, razlog: `Shema ${url.protocol} ni dovoljena v brskalniku.` };
  }
  if (izPotrdila && url.port && !dovoliLokal) return { ok: false, razlog: "Naslov izdajatelja ni na vratih 80." };

  const preveriStran = moznosti.preveriStran ?? ((izvor: string) => odlocitevZaStran(izvor, moznosti.dir));
  if (!izPotrdila && !(await preveriStran(url.origin)).sme) {
    return { ok: false, razlog: "Spletna stran ni na seznamu dovoljenih strani." };
  }

  const dnsFn = moznosti.razresiDns ?? razresiPoVrsti;
  let ips: string[];
  try {
    ips = await doRoka(dnsFn(url.hostname.replace(/^\[|\]$/g, "")), BRSKALNIK_ROK_DNS_MS);
  } catch {
    return { ok: false, razlog: posrednikPodjetja(url) ? vObehJezikih("brskalnikPodjetjeDns") : "Razresitev DNS za gostitelja ni uspela." };
  }
  if (!Array.isArray(ips) || ips.length === 0) {
    return { ok: false, razlog: "Gostitelj nima razresenega IP naslova." };
  }
  if (!dovoliLokal) {
    for (const ip of ips) {
      if (jeZasebniIp(ip) || jeVOmrezjuRacunalnika(ip)) {
        return { ok: false, razlog: "Dostop do zasebnega ali lokalnega IP naslova je blokiran (SSRF)." };
      }
    }
  }

  return { ok: true, url, izvor: url.origin, ips };
}

export type StranBrskalnika = {
  odpri(url: string, rokMs: number): Promise<{ koncniUrl: string; naslov: string }>;
  preberiBesedilo(selektor: string | undefined, rokMs: number): Promise<string>;
  klikni(selektor: string, rokMs: number): Promise<void>;
  vnesiBesedilo(selektor: string, besedilo: string, rokMs: number): Promise<void>;
  posnemiZaslon(celotnaStran: boolean, rokMs: number): Promise<Uint8Array>;
  trenutniUrl(): string;
  zapri(): Promise<void>;
};

export type PogonBrskalnika = {
  odpriIzoliranoStran(
    preveriNavigacijo: (url: string, izPotrdila?: boolean) => Promise<IzidPreverbeUrl>,
    rokMs: number,
  ): Promise<StranBrskalnika>;
};

export type MoznostiBrskalnika = MoznostiPreverbeUrl & {
  pogon?: PogonBrskalnika;
  rokMs?: number;
  najvecZnakov?: number;
};

export type PrebranoBesediloStrani = {
  url: string;
  izvor: string;
  besedilo: string;
  nezaupano: boolean;
  vzorciVbrizga: string[];
  skrajsano: boolean;
};

export type OdprtaStran = {
  url: string;
  izvor: string;
  naslov: string;
  nezaupano: boolean;
  vzorciVbrizga: string[];
};

export function preglejVsebinoStrani(surovo: string, izvor: string, najvecZnakov: number): {
  besedilo: string;
  nezaupano: boolean;
  vzorciVbrizga: string[];
  skrajsano: boolean;
} {
  const vb = zaznajVbrizg(surovo);
  const oc = brezVbrizga(surovo);
  const vzorci = Array.from(new Set([...vb.vzorci, ...oc.vzorci]));
  const nezaupano = vb.nezaupano || vzorci.length > 0;
  if (vzorci.length > 0) {
    zabeleziVbrizg("stran", vzorci);
  }
  const skrajsano = oc.besedilo.length > najvecZnakov;
  const zapakirano = vsebinaStraniKotPodatek(oc.besedilo, izvor, najvecZnakov);
  return { besedilo: zapakirano, nezaupano, vzorciVbrizga: vzorci, skrajsano };
}

/** Povzetek Playwrighta ali izvirnik Chromiuma: vse napake zagona peskovnika na Linuxu javi zygote_host_impl_linux.cc (tudi zavrnjen chroot). */
const NAPAKA_PESKOVNIKA = /sandboxing failed|SUID sandbox|zygote_host_impl_linux/i;

/**
 * Brskalnika na tem racunalniku ni mogoce zagnati (ni peskovnika, ni namescen). Samo ob tej napaki sme klicatelj isto stran prebrati
 * brez brskalnika; zavrnitev preverbe ali napaka strani nista ta napaka.
 */
export class BrskalnikaNi extends Error {}

/** Podrobnost je prva vrstica napake brez domace mape (ime uporabnika ne sme v pogovor z modelom). */
const seNiZagnal = (podrobnost: string) => new BrskalnikaNi(`${vObehJezikih("brskalnikNiZagnan")} (${podrobnost.split("\n")[0].replaceAll(homedir(), "~")})`);

/** page.title() in evaluate() nimata svojega roka: stran z neskoncno zanko bi klic drzala za vedno. */
function doRoka<T>(delo: Promise<T>, ms: number): Promise<T> {
  let ura: ReturnType<typeof setTimeout>;
  const iztek = new Promise<never>((_, zavrni) => {
    ura = setTimeout(() => zavrni(new Error("Stran se ne odziva.")), ms);
  });
  return Promise.race([delo, iztek]).finally(() => clearTimeout(ura));
}

/**
 * Privzeti pogon: leni dinamicni uvoz playwright v popolnoma izoliranem kontekstu
 * (brez uporabnikovih piskotkov, shrambe, profila ali prenosov).
 */
export function ustvariPlaywrightPogon(): PogonBrskalnika {
  return {
    async odpriIzoliranoStran(preveriNavigacijo, rokMs) {
      let pw: typeof import("playwright");
      try {
        pw = await import("playwright");
      } catch {
        throw seNiZagnal("Playwright ni namescen ali dosegljiv.");
      }
      const posrednik = await zazeniPosrednika(preveriNavigacijo);
      const browser = await pw.chromium
        .launch({
          headless: true,
          chromiumSandbox: true,
          // <-loopback>: tudi 127.0.0.1 in localhost gresta skozi posrednika
          proxy: { server: posrednik.naslov, bypass: "<-loopback>", username: posrednik.uporabnik, password: posrednik.geslo },
          // WebRTC ne sme mimo posrednika po UDP; prvo ime bere chrome-headless-shell, drugo polni Chromium
          args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--webrtc-ip-handling-policy=disable_non_proxied_udp"],
        })
        .catch(async (error: unknown) => {
          await posrednik.zapri();
          // nikoli ponovni zagon brez peskovnika
          throw NAPAKA_PESKOVNIKA.test(String(error)) ? new BrskalnikaNi(vObehJezikih("brskalnikBrezPeskovnika")) : seNiZagnal(error instanceof Error ? error.message : String(error));
        });
      browser.once("disconnected", () => void posrednik.zapri());
      let zadnjaNavigacija = "";
      const pripravi = async () => {
        const context = await browser.newContext({
          acceptDownloads: false,
          ignoreHTTPSErrors: false,
          serviceWorkers: "block",
        });
        const page = await context.newPage();
        page.setDefaultTimeout(rokMs);
        page.on("request", (r) => {
          if (r.isNavigationRequest() && r.frame() === page.mainFrame()) zadnjaNavigacija = r.url();
        });

        // druga plast: posrednik pri https vidi samo gostitelja in vrata
        await page.route("**/*", async (route) => {
          const reqUrl = route.request().url();
          const check = await preveriNavigacijo(reqUrl);
          if (!check.ok) {
            await route.abort("blockedbyclient");
            return;
          }
          await route.continue();
        });
        return { context, page };
      };
      const { context, page } = await pripravi().catch(async (error: unknown) => {
        // klicatelj strani se nima, zato brskalnika ne more zapreti sam
        await browser.close().catch(() => undefined);
        await posrednik.zapri();
        throw error;
      });

      return {
        async odpri(url, timeout) {
          const rok = Date.now() + timeout;
          zadnjaNavigacija = url;
          try {
            await page.goto(url, { waitUntil: "domcontentloaded", timeout });
            // Strani JavaScript vsebino narisejo sele po load. Iztek ni napaka: bere se, kar je. (timeout 0 bi pomenil brez roka.)
            const umirjenoDo = Math.min(rok, Date.now() + BRSKALNIK_UMIRJANJE_MS);
            for (const stanje of ["load", "networkidle"] as const) {
              const ostane = umirjenoDo - Date.now();
              if (ostane > 0) await page.waitForLoadState(stanje, { timeout: ostane }).catch(() => undefined);
            }
            // skripta strani je med cakanjem odsla na naslov, ki se ni odprl
            if (page.url().startsWith("chrome-error:")) throw new Error("Stran med nalaganjem preusmeri na naslov, ki se ne odpre.");
          } catch (error) {
            // zavrnjen skok: namesto splosne napake predora povemo razlog preverbe
            const po = await preveriNavigacijo(zadnjaNavigacija);
            if (!po.ok) throw new Error(`Preusmeritev zavrnjena: ${po.razlog}`);
            const razlog = posrednik.razlog(po.url.hostname);
            throw razlog ? new Error(razlog) : error;
          }
          return { koncniUrl: page.url(), naslov: await doRoka(page.title(), Math.max(1000, rok - Date.now())) };
        },
        async preberiBesedilo(selektor, timeout) {
          if (selektor) {
            return await page.locator(selektor).first().innerText({ timeout });
          }
          return await doRoka(page.evaluate(() => document.body?.innerText ?? ""), timeout);
        },
        async klikni(selektor, timeout) {
          await page.locator(selektor).first().click({ timeout });
        },
        async vnesiBesedilo(selektor, besedilo, timeout) {
          await page.locator(selektor).first().fill(besedilo, { timeout });
        },
        async posnemiZaslon(celotnaStran, timeout) {
          const buf = await page.screenshot({ fullPage: celotnaStran, timeout });
          return new Uint8Array(buf);
        },
        trenutniUrl() {
          return page.url();
        },
        async zapri() {
          // najprej posrednik: »disconnected« ne pride, ce se brskalnik ne odzove, in cakanja na posrednika ne prinese
          await posrednik.zapri();
          await context.close().catch(() => undefined);
          await browser.close().catch(() => undefined);
        },
      };
    },
  };
}

/** Varna seja izoliranega brskalnika pod varnostnimi vrati. */
export class IzoliranBrskalnik {
  private readonly moznosti: MoznostiBrskalnika;
  private readonly rokMs: number;
  private readonly najvecZnakov: number;
  private stran: StranBrskalnika | null = null;
  private zadnjiIzvor = "";

  constructor(moznosti: MoznostiBrskalnika = {}) {
    this.moznosti = moznosti;
    this.rokMs = Math.max(500, Math.min(BRSKALNIK_NAJVEC_ROK_MS, Math.floor(moznosti.rokMs ?? BRSKALNIK_ROK_MS)));
    this.najvecZnakov = Math.max(
      200,
      Math.min(BRSKALNIK_TRDA_MEJA_ZNAKOV, Math.floor(moznosti.najvecZnakov ?? BRSKALNIK_NAJVEC_ZNAKOV)),
    );
  }

  private async zagotoviStran(): Promise<StranBrskalnika> {
    if (this.stran) return this.stran;
    const pogon = this.moznosti.pogon ?? ustvariPlaywrightPogon();
    this.stran = await pogon.odpriIzoliranoStran(
      (url, izPotrdila) => preveriUrlBrskalnika(url, this.moznosti, izPotrdila),
      this.rokMs,
    );
    return this.stran;
  }

  async odpriStran(url: string): Promise<OdprtaStran> {
    const pre = await preveriUrlBrskalnika(url, this.moznosti);
    if (!pre.ok) throw new Error(pre.razlog);

    const stran = await this.zagotoviStran();
    const izid = await stran.odpri(pre.url.toString(), this.rokMs).catch(async (error: unknown) => {
      await this.zapri(); // zavrnjen skok javi ze pogon: brskalnik in posrednik ne smeta ostati odprta
      throw error;
    });

    // Preverimo tudi koncni URL po morebitni preusmeritvi.
    const po = await preveriUrlBrskalnika(izid.koncniUrl, this.moznosti);
    if (!po.ok) {
      await this.zapri();
      throw new Error(`Preusmeritev zavrnjena: ${po.razlog}`);
    }
    this.zadnjiIzvor = po.izvor;
    const vbNaslov = zaznajVbrizg(izid.naslov);
    const ocNaslov = brezVbrizga(izid.naslov);
    const vzorci = Array.from(new Set([...vbNaslov.vzorci, ...ocNaslov.vzorci]));
    if (vzorci.length > 0) zabeleziVbrizg("stran", vzorci);
    return {
      url: po.url.toString(),
      izvor: po.izvor,
      naslov: ocNaslov.besedilo.slice(0, 300),
      nezaupano: vbNaslov.nezaupano || vzorci.length > 0,
      vzorciVbrizga: vzorci,
    };
  }

  async preberiBesedilo(selektor?: string): Promise<PrebranoBesediloStrani> {
    if (!this.stran) throw new Error("Brskalnik nima odprte strani.");
    const url = this.stran.trenutniUrl();
    const pre = await preveriUrlBrskalnika(url, this.moznosti);
    if (!pre.ok) throw new Error(pre.razlog);

    const surovo = await this.stran.preberiBesedilo(selektor, this.rokMs);
    const preg = preglejVsebinoStrani(surovo, pre.izvor, this.najvecZnakov);
    return {
      url: pre.url.toString(),
      izvor: pre.izvor,
      besedilo: preg.besedilo,
      nezaupano: preg.nezaupano,
      vzorciVbrizga: preg.vzorciVbrizga,
      skrajsano: preg.skrajsano,
    };
  }

  async klikni(selektor: string): Promise<void> {
    if (!this.stran) throw new Error("Brskalnik nima odprte strani.");
    if (!selektor.trim()) throw new Error("Selektor za klik ne sme biti prazen.");
    await this.stran.klikni(selektor, this.rokMs);
    const novUrl = this.stran.trenutniUrl();
    if (novUrl) {
      const pre = await preveriUrlBrskalnika(novUrl, this.moznosti);
      if (!pre.ok) {
        await this.zapri();
        throw new Error(`Navigacija po kliku zavrnjena: ${pre.razlog}`);
      }
      this.zadnjiIzvor = pre.izvor;
    }
  }

  async vnesiBesedilo(selektor: string, besedilo: string): Promise<void> {
    if (!this.stran) throw new Error("Brskalnik nima odprte strani.");
    if (!selektor.trim()) throw new Error("Selektor za vnos ne sme biti prazen.");
    await this.stran.vnesiBesedilo(selektor, besedilo, this.rokMs);
  }

  async posnemiZaslon(celotnaStran = false): Promise<Uint8Array> {
    if (!this.stran) throw new Error("Brskalnik nima odprte strani.");
    return await this.stran.posnemiZaslon(celotnaStran, this.rokMs);
  }

  izvor(): string {
    return this.zadnjiIzvor;
  }

  async zapri(): Promise<void> {
    const s = this.stran;
    this.stran = null;
    if (s) {
      await s.zapri().catch(() => undefined);
    }
  }
}

/** Zanesljivo izvede delo z izoliranim brskalnikom in ga v bloku finally vedno zapre. */
export async function zIzoliranimBrskalnikom<T>(
  moznosti: MoznostiBrskalnika,
  delo: (brskalnik: IzoliranBrskalnik) => Promise<T>,
): Promise<T> {
  const brskalnik = new IzoliranBrskalnik(moznosti);
  try {
    return await delo(brskalnik);
  } finally {
    await brskalnik.zapri();
  }
}
