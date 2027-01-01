import { createHash } from "node:crypto";
import { GoogleAuth } from "google-auth-library";
import { adcDatotekaLine, adcUporabnika, potTrajne } from "./google-poti.server.ts";
import { ADC_MANJKA, brezDostopa, PRIJAVA_POTEKLA, PRIJAVA_TELEFONA_POTEKLA, trajnaZavrnjena, vrstaNapakePrijave, zabeleziTrajnoZavrnjeno, zabeleziZdravjePrijave, zabeleziZetonStoritve } from "./google-prijava-stanje.ts";
import { resolveDataDir } from "./store.server.ts";

/**
 * Besedilo brez ukaza za terminal (naloga 71; lastnik 29. 11. 2026); definicija v google-prijava-stanje.ts.
 * Namen naloge 69 (en korak v Lini, ko prijave ni ali je potekla) ostane: ADC_MANJKA in PRIJAVA_POTEKLA povesta, kaj klikniti.
 */
export { ADC_MANJKA };

const OBSEG = "https://www.googleapis.com/auth/cloud-platform";

export type PridobljenZeton = { token: string; pretece: number | null };

async function izAdc(): Promise<PridobljenZeton> {
  // Lina lastna prijava (google-prijava) ima prednost; brez nje privzeti ADC uporabnika kot doslej.
  const root = resolveDataDir();
  const lastna = adcDatotekaLine();
  if (lastna === null) {
    // Brez lastne prijave: prijava, prejeta s telefona, ce jo lastnik tu uporablja (pogoji v prejetaPrijavaVertex). Dinamicen uvoz: keys.server uvaza ta modul.
    const prejeta = await (await import("./keys.server.ts")).prejetaPrijavaVertex(root).catch(() => null); // neberljiva shramba: kot brez prejete
    // Brez rezerve na prijavo drugega orodja (privzeti ADC): njen zeton bi sel s projektom iz zapisa telefona, iskanje pa v isti rok 5 s.
    if (prejeta) return izPrejete(prejeta);
  }
  if (lastna !== potTrajne(root)) return izDatoteke(lastna);
  const obicajna = adcUporabnika(root);
  if (brezDostopa() && obicajna) {
    // Potekla obicajna prijava ne sme zapreti poti do kljuca, ki mu je Google dostop medtem morda vrnil; ce tudi ta ne gre, razlog pove njegova napaka.
    const izid = await izDatoteke(obicajna).catch(() => null);
    if (izid) return izid;
  }
  try {
    const izid = await izDatoteke(lastna);
    zabeleziZetonStoritve(izid.token);
    // izdan zeton ne pove, ali se je vrnil tudi dostop: o tem odloci sele klic Vertex
    if (trajnaZavrnjena() !== "dostop") zabeleziTrajnoZavrnjeno(null);
    return izid;
  } catch (napaka) {
    if (vrstaNapakePrijave(napaka) !== "potekla") throw napaka;
    // Preklican ali izbrisan kljuc: brez te rezerve bi nova obicajna prijava vsakic spet naletela na mrtvi kljuc.
    zabeleziTrajnoZavrnjeno("zavrnjen");
    if (!obicajna) throw napaka;
    return izDatoteke(obicajna);
  }
}

async function izDatoteke(lastna: string | null): Promise<PridobljenZeton> {
  const auth = new GoogleAuth(lastna ? { scopes: [OBSEG], keyFilename: lastna } : { scopes: [OBSEG] });
  const client = await auth.getClient();
  const got = await client.getAccessToken();
  const token = typeof got === "string" ? got : got?.token || "";
  const pretece = (client as { credentials?: { expiry_date?: number | null } }).credentials?.expiry_date;
  return { token, pretece: typeof pretece === "number" && Number.isFinite(pretece) ? pretece : null };
}

/** Odjemalec Line na telefonu (GoogleOAuth.kt, ID_ODJEMALCA): javen, brez skrivnosti. Velja za zapis prijave brez odjemalca. */
const ODJEMALEC_TELEFONA = "292650165087-vqd78tu81h2o55i9vfa3uobs64m58hv4.apps.googleusercontent.com";
const NASLOV_ZETONA = "https://oauth2.googleapis.com/token";
type Izdajatelj = (telo: string) => Promise<{ status: number; telo: unknown }>;
const praviIzdajatelj: Izdajatelj = async (telo) => {
  const { httpsFetch } = await import("./providers.ts");
  const o = await httpsFetch(NASLOV_ZETONA, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: telo }, ROK_ZETONA_MS);
  return { status: o.status, telo: await o.json().catch(() => null) };
};
let izdajatelj = praviIzdajatelj;

/** Samo za preizkuse: lazni izdajatelj zetonov namesto oauth2.googleapis.com. */
export function nastaviIzdajateljaZaPreizkus(lazni: Izdajatelj | null): void {
  izdajatelj = lazni ?? praviIzdajatelj;
}

/**
 * Zeton iz prejete prijave: osvezitveni zeton je odsifriran samo tu, v pomnilniku, in gre samo Googlu (kot teloOsvezitve v
 * GoogleOAuth.kt). Napaka nikoli ne nosi telesa zahteve ali odgovora. Samo invalid_grant pomeni potek (RFC 6749 5.2).
 * shortcut: zamenjan osvezitveni zeton v odgovoru se ne shrani (Google ga ob osvezitvi ne menja); ce ga zacne, ga objavi telefon.
 */
async function izPrejete(p: { osvezitveni: string; odjemalec?: { id: string; skrivnost: string } }): Promise<PridobljenZeton> {
  const telo = new URLSearchParams({ client_id: p.odjemalec?.id ?? ODJEMALEC_TELEFONA, refresh_token: p.osvezitveni, grant_type: "refresh_token" });
  if (p.odjemalec) telo.set("client_secret", p.odjemalec.skrivnost);
  const zacetek = Date.now();
  const o = await izdajatelj(telo.toString()).catch(() => null);
  if (!o) throw new Error("Googlov izdajatelj žetonov ni dosegljiv.");
  const d = (o.telo ?? {}) as { access_token?: unknown; expires_in?: unknown; error?: unknown };
  if (o.status === 200 && typeof d.access_token === "string" && d.access_token) {
    return { token: d.access_token, pretece: typeof d.expires_in === "number" && d.expires_in > 0 ? zacetek + d.expires_in * 1000 : null };
  }
  if (d.error === "invalid_grant") throw new Error(PRIJAVA_TELEFONA_POTEKLA);
  throw new Error(`Googlov izdajatelj žetonov je zahtevo zavrnil (${o.status}).`);
}

/**
 * Zeton prijave, ki jo je lastnik dovolil SAMO za glas (glas-s-telefona.server.ts). Locen od `shranjen`: mozgani (vertexAccessToken) ga ne
 * morejo dobiti in njegova napaka ne spremeni zdravja njihove prijave. Zapis je vezan na odtis prijave, zato druga prijava zacne na novo.
 */
let zetonGlasu: { odtis: string; potekla: boolean; do: number; token: string; leti: Promise<string> | null } | null = null;
type PrijavaGlasu = { osvezitveni: string; odjemalec?: { id: string; skrivnost: string } };
const odtisPrijave = (p: PrijavaGlasu): string => createHash("sha256").update(`${p.osvezitveni}|${p.odjemalec?.id ?? ""}`, "utf8").digest("hex");

/** Google je to prijavo ze zavrnil (invalid_grant): glas do nove prijave s telefona ni na voljo. */
export function prijavaGlasuPotekla(p: PrijavaGlasu): boolean {
  return zetonGlasu?.potekla === true && zetonGlasu.odtis === odtisPrijave(p);
}

export async function zetonSamoZaGlas(p: PrijavaGlasu): Promise<string> {
  const odtis = odtisPrijave(p);
  if (zetonGlasu?.odtis !== odtis) zetonGlasu = { odtis, potekla: false, do: 0, token: "", leti: null };
  const z = zetonGlasu;
  if (z.token && Date.now() < z.do) return z.token;
  // hkratni kosi glasu cakajo isto pridobitev; zapis `z` po pozabiZeton ni vec dosegljiv, zato pozen izid nicesar ne vrne v pomnilnik
  z.leti ??= izPrejete(p)
    .then(({ token, pretece }) => {
      z.potekla = false;
      z.token = pretece === null ? "" : token;
      z.do = (pretece ?? 0) - REZERVA_IZTEKA_MS;
      return token;
    })
    .catch((napaka: unknown) => {
      if (napaka instanceof Error && napaka.message === PRIJAVA_TELEFONA_POTEKLA) z.potekla = true;
      throw napaka;
    })
    .finally(() => {
      z.leti = null;
    });
  return z.leti;
}

/** Zeton zivi samo v pomnilniku procesa, do dveh minut pred iztekom. */
const REZERVA_IZTEKA_MS = 120_000;
let shranjen: { token: string; do: number } | null = null;
/** Poveca se ob vsakem pozabiZeton: pridobitev, ki je tekla cez pozabo, zetona ne shrani. */
let rodZetona = 0;

/** Po zavrnitvi (401), odjavi, (ponovni) prijavi ali menjavi mozganov/projekta: naslednji klic zeton pridobi znova. */
export function pozabiZeton(): void {
  shranjen = null;
  zetonGlasu = null;
  rodZetona += 1;
  leti = null;
  prekliciOsvezitev();
}

/**
 * Po menjavi racuna ali mozganov (ne po pozabi racuna): veriga osvezitev in zeton se obnovita, da prvi klic po menjavi ni
 * hladen (pregled 12. 11. 2026, A3). Stikala in racuna ne ugibamo: ogrejZaKlic ju prebere iz nastavitev. Zakasnitev 1 s,
 * da je nova nastavitev ze zapisana; casovnik unref.
 */
export function obnoviOsvezevanjePoMenjavi(dir?: string): void {
  const c = setTimeout(() => {
    void import("./ogrevanje-klica.server.ts").then((m) => m.ogrejZaKlic(dir)).catch(() => undefined);
  }, 1_000);
  c.unref?.();
}

/** Ena pridobitev zetona naenkrat (pregled A4): hkratni klici (kosi TTS, hedge, osvezitev) dobijo isto obljubo. */
let leti: { rod: number; p: Promise<PridobljenZeton> } | null = null;

function enLet(pridobi: () => Promise<PridobljenZeton>): Promise<PridobljenZeton> {
  if (leti && leti.rod === rodZetona) return leti.p;
  const rod = rodZetona;
  const p = pridobi();
  const zapis = { rod, p };
  leti = zapis;
  const konec = (): void => {
    if (leti === zapis) leti = null;
  };
  p.then(konec, konec);
  return p;
}

/**
 * Vnaprejsnje osvezevanje (lastnik 12. 11. 2026: odzivnost): ko je zeton v uporabi, ga ob 80 % veljavnosti osvezimo v
 * ozadju, da noben klic ne caka na oauth2.googleapis.com. Stikalo »toplePovezave«, privzeto izklopljeno.
 * Neuporabljen zeton se ne osvezuje (brez praznega prometa); napaka osvezitve zetona ne podre, dokler ne poteče.
 */
let osvezevanjeVklop = false;
/** Vedno: osvezuje tudi neuporabljen zeton, dokler Lina tece in ima racun (odlocitev vodje 12. 11. 2026). */
let osvezujVedno = false;
let nacrtovalnik: (naredi: () => void, po: number) => ReturnType<typeof setTimeout> = (naredi, po) => setTimeout(naredi, po);
let casovnikOsvezitve: ReturnType<typeof setTimeout> | null = null;
let uporabljen = false;
let osvezuje = false;
const DELEZ_OSVEZITVE = 0.8;
/** Ponovni poskus osvezitve po napaki, dokler je shranjen zeton se veljaven. */
const PONOVITEV_OSVEZITVE_MS = 60_000;

export function nastaviOsvezevanjeZetona(
  vklop: boolean,
  nov?: (naredi: () => void, po: number) => ReturnType<typeof setTimeout>,
  vedno = false,
): void {
  osvezevanjeVklop = vklop;
  osvezujVedno = vklop && vedno;
  nacrtovalnik = nov ?? ((naredi, po) => setTimeout(naredi, po));
  if (!vklop) prekliciOsvezitev();
}

function prekliciOsvezitev(): void {
  if (casovnikOsvezitve) clearTimeout(casovnikOsvezitve);
  casovnikOsvezitve = null;
}

/** Cez koliko ms osvezimo (80 % preostale veljavnosti); null, ce izteka ne poznamo ali je ze mimo. */
export function osvezitevPoMs(zdaj: number, pretece: number | null): number | null {
  if (pretece === null || pretece <= zdaj) return null;
  return Math.round(DELEZ_OSVEZITVE * (pretece - zdaj));
}

function postaviCasovnik(naredi: () => void, po: number): void {
  prekliciOsvezitev();
  const casovnik = nacrtovalnik(naredi, po);
  casovnikOsvezitve = casovnik;
  // Casovnik ne sme drzati procesa pri zivljenju: ob zaprtju Line se ustavi sam.
  (casovnik as { unref?: () => void } | undefined)?.unref?.();
}

function nacrtajOsvezitev(pridobi: () => Promise<PridobljenZeton>, zdaj: number, pretece: number | null, rod: number): void {
  if (!osvezevanjeVklop) return;
  const po = osvezitevPoMs(zdaj, pretece);
  if (po === null) return;
  uporabljen = false;
  const osvezi = (): void => {
    casovnikOsvezitve = null;
    // Brez neskoncne zanke: po izklopu stikala, odjavi ali menjavi racuna se veriga ustavi.
    if (!osvezevanjeVklop || rod !== rodZetona || osvezuje) return;
    if (!uporabljen && !osvezujVedno) return;
    osvezuje = true;
    void enLet(pridobi)
      .then(({ token, pretece: novi }) => {
        const t = Date.now();
        if (rod !== rodZetona || !osvezevanjeVklop || !token || novi === null || novi - REZERVA_IZTEKA_MS <= t) return;
        shranjen = { token, do: novi - REZERVA_IZTEKA_MS };
        nacrtajOsvezitev(pridobi, t, novi, rod);
      })
      .catch((napaka: unknown) => {
        // Preklicana ali neveljavna prijava (invalid_grant, brez ADC): ponavljanje ne pomaga in bi vsako minuto klicalo Google
        // do izteka zetona (pregled A5). Veriga se ustavi; nov klic ali ponovna prijava jo zazene znova.
        // naloga 81 (pregled 80 #3): stanje prijave se zabelezi takoj (obvestilo »Prijava je potekla«), ne sele ob naslednjem klicu
        const vrsta = vrstaNapakePrijave(napaka);
        if (vrsta !== null) {
          if (rod === rodZetona) zabeleziZdravjePrijave(vrsta);
          return;
        }
        // Druga napaka ne podre veljavnega zetona; pri »vedno« poskusimo znova, dokler zeton velja.
        if (osvezujVedno && osvezevanjeVklop && rod === rodZetona && shranjen && Date.now() + PONOVITEV_OSVEZITVE_MS < shranjen.do) {
          postaviCasovnik(osvezi, PONOVITEV_OSVEZITVE_MS);
        }
      })
      .finally(() => {
        osvezuje = false;
      });
  };
  postaviCasovnik(osvezi, po);
}

/** Ogrevanje ob zacetku klica: ce zetona ni ali kmalu poteče, ga pridobi v ozadju. Napake ne vrze. */
export async function zagrejZeton(): Promise<void> {
  if (shranjen && Date.now() < shranjen.do) {
    // Zeton je ze v pomnilniku, a veriga osvezitev se ni stekla (npr. stikalo je bilo prej izklopljeno): zazeni jo.
    if (osvezujVedno && !casovnikOsvezitve && !osvezuje) nacrtajOsvezitev(pridobitevPreizkusa ?? izAdc, Date.now(), shranjen.do + REZERVA_IZTEKA_MS, rodZetona);
    return;
  }
  await vertexAccessToken().then(
    () => undefined,
    () => undefined,
  );
}

/** Za preizkus: ali je zeton v pomnilniku. Vrednosti ne vrne. */
export function zetonJeShranjen(): boolean {
  return shranjen !== null;
}

/** Rok pridobitve zetona. Osvezitev pri Googlu traja pod sekundo; visec oauth2 ne sme obesiti obrata klica. */
export const ROK_ZETONA_MS = 5_000;

/**
 * Žeton iz Application Default Credentials, obseg cloud-platform.
 * Knjižnica sama najde datoteko: na Linuxu v konfiguraciji gcloud,
 * na Windows v %APPDATA%\gcloud\application_default_credentials.json.
 * Osvežitev gre na oauth2.googleapis.com. Žeton se ne zapiše in ne vrne v besedilo napake.
 * Do 10. 11. 2026 je vsak klic modela in vsaka sinteza sestavila novega odjemalca in žeton osvežila
 * znova (dodaten omrežni krog na vsak obrat pogovora); zdaj velja isti žeton do izteka.
 * Brez znanega izteka žetona ne hranimo.
 * Pridobitev ima rok (pregled G2, S2): knjiznica svojega nima, visec klic je obesil obrat in opravilo.
 */
let pridobitevPreizkusa: (() => Promise<PridobljenZeton>) | null = null;

/** Samo za preizkuse: lazna pridobitev zetona namesto prave prijave (v preizkusih ni pravega omrezja). */
export function nastaviPridobitevZaPreizkus(pridobi: (() => Promise<PridobljenZeton>) | null): void {
  pridobitevPreizkusa = pridobi;
}

export async function vertexAccessToken(
  pridobi: () => Promise<PridobljenZeton> = pridobitevPreizkusa ?? izAdc,
  zdaj = Date.now(),
  rokMs = ROK_ZETONA_MS,
): Promise<string> {
  if (shranjen && zdaj < shranjen.do) {
    uporabljen = true;
    return shranjen.token;
  }
  shranjen = null;
  const rod = rodZetona;
  let casovnik: ReturnType<typeof setTimeout> | undefined;
  try {
    const rok = new Promise<never>((_, reject) => {
      casovnik = setTimeout(() => reject(new Error("Rok prijave Google Cloud je potekel.")), rokMs);
    });
    const tek = enLet(pridobi);
    // Pozen izid po roku ne sme postati neobravnavana zavrnitev.
    tek.catch(() => undefined);
    const { token, pretece } = await Promise.race([tek, rok]);
    if (!token) throw new Error("Could not load the default credentials.");
    // Pozen izid po pozabi ali menjavi racuna ne prepise stanja prijave (slepi pregled 2).
    if (rod === rodZetona) zabeleziZdravjePrijave("deluje");
    // Ce je bil zeton medtem pozabljen (odjava, menjava projekta), ga ne shranimo nazaj.
    if (rod === rodZetona && pretece !== null && pretece - REZERVA_IZTEKA_MS > zdaj) {
      shranjen = { token, do: pretece - REZERVA_IZTEKA_MS };
      nacrtajOsvezitev(pridobi, zdaj, pretece, rod);
    }
    return token;
  } catch (error) {
    // Naloga 71: potekla (zavrnjena, pokvarjena) in manjkajoca prijava imata vsaka svoje besedilo; omrezje ni napaka prijave.
    const vrsta = vrstaNapakePrijave(error);
    if (vrsta && rod === rodZetona) zabeleziZdravjePrijave(vrsta);
    if (vrsta === "potekla") throw new Error(error instanceof Error && error.message === PRIJAVA_TELEFONA_POTEKLA ? PRIJAVA_TELEFONA_POTEKLA : PRIJAVA_POTEKLA);
    if (vrsta === "manjka") throw new Error(ADC_MANJKA);
    throw new Error("Prijava Google Cloud ni uspela.");
  } finally {
    if (casovnik) clearTimeout(casovnik);
  }
}
