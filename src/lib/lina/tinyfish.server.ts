import { rm } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { odsifrirajSkrivnost, sifrirajSkrivnost } from "./keys.server.ts";
import { razberiNaslov } from "./splet.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

/**
 * Rezerva za strani, ki brez JavaScripta ne pokazejo vsebine (lastnik 12. 11. 2026: »naj ima Lina tudi kaj koristnega od
 * TinyFish«). Vsak uporabnik s SVOJIM kljucem TinyFish; kljuc je sifriran na disku in gre samo na https api.fetch.tinyfish.ai,
 * brez preusmeritev. Poslje se samo javni https naslov strani podjetja, ki jo je uporabnik sam vpisal; nic iz klicev, kataloga
 * ali zapiskov. Oblika zahteve in odgovora po dokumentaciji docs.tinyfish.ai/fetch-api/reference (12. 11. 2026);
 * NEPREVERJENO s pravim kljucem do lastnikovega preizkusa.
 */
const DATOTEKA = "tinyfish.json";
const GOSTITELJ = "api.fetch.tinyfish.ai";
/** TinyAgent (brskanje po nalogi), docs.tinyfish.ai/api-reference/automation/run-browser-automation-synchronously (16. 12. 2026). */
const GOSTITELJ_AGENT = "agent.tinyfish.ai";
const ROK_MS = 60_000;
const MEJA_ZNAKOV = 200_000;

type Shranjeno = { iv: string; tag: string; ciphertext: string };
export type StanjeTinyFish = { povezan: boolean };
export type ZahtevaTinyFish = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; rokMs?: number },
) => Promise<{ status: number; json: unknown }>;

export const zahtevaTinyFish: ZahtevaTinyFish = async (url, { rokMs, ...init }) => {
  const u = new URL(url);
  if (u.protocol !== "https:" || (u.hostname !== GOSTITELJ && u.hostname !== GOSTITELJ_AGENT)) throw new Error("Nedovoljen naslov.");
  const odgovor = await fetch(u, { ...init, redirect: "error", signal: AbortSignal.timeout(rokMs ?? ROK_MS) });
  let json: unknown = null;
  try {
    json = await odgovor.json();
  } catch {
    json = null;
  }
  return { status: odgovor.status, json };
};

export function jeVeljavenKljuc(kljuc: string): boolean {
  return kljuc.length >= 16 && kljuc.length <= 200 && !/\s/.test(kljuc);
}

function glava(kljuc: string): Record<string, string> {
  return { "X-API-Key": kljuc, "Content-Type": "application/json", Accept: "application/json" };
}

async function preberiKljuc(root: string): Promise<string | null> {
  const f = await readJsonFile<Shranjeno>(root, DATOTEKA);
  if (!f?.ciphertext) return null;
  return odsifrirajSkrivnost(f, root);
}

export async function stanjeTinyFish(token: string | null, dir?: string): Promise<StanjeTinyFish> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return { povezan: (await preberiKljuc(root)) !== null };
}

/** Kljuc se preveri z brezplacnim branjem porabe; napacen kljuc se ne shrani. */
export async function poveziTinyFish(
  token: string | null,
  kljuc: string,
  dir?: string,
  zahteva: ZahtevaTinyFish = zahtevaTinyFish,
): Promise<StanjeTinyFish> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const k = kljuc.trim();
  if (!jeVeljavenKljuc(k)) throw new Error("Kljuc TinyFish ni veljaven.");
  const odg = await zahteva(`https://${GOSTITELJ}/usage?limit=1`, { method: "GET", headers: glava(k) });
  if (odg.status === 401 || odg.status === 403) throw new Error("TinyFish kljuca ni sprejel.");
  if (odg.status !== 200) throw new Error("Povezava s TinyFish ni uspela.");
  await writeJson(root, DATOTEKA, await sifrirajSkrivnost(k, root));
  return { povezan: true };
}

export async function pozabiTinyFish(token: string | null, dir?: string): Promise<StanjeTinyFish> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  await rm(path.join(root, DATOTEKA), { force: true });
  return { povezan: false };
}

/**
 * Markdown strani prek TinyFish, ali null (brez kljuca, napaka, prazno). Napaka ne podre branja strani: Lina ostane pri
 * navadnem branju. Naslov mora biti javni https (isto preverjanje kot pri navadnem branju).
 */
export async function preberiPrekTinyFish(
  naslov: string,
  dir?: string,
  zahteva: ZahtevaTinyFish = zahtevaTinyFish,
): Promise<string | null> {
  const root = resolveDataDir(dir);
  const kljuc = await preberiKljuc(root);
  if (!kljuc) return null;
  const url = razberiNaslov(naslov);
  // Dodatno: IP v naslovu (tudi zasebni) in imena brez pike se ne posljejo zunanji storitvi.
  const gostitelj = url.hostname.replace(/^\[|\]$/g, "");
  if (!gostitelj.includes(".") || /^[\d.]+$/.test(gostitelj) || gostitelj.includes(":")) {
    throw new Error("Naslov ni javno ime strani.");
  }
  try {
    const odg = await zahteva(`https://${GOSTITELJ}`, {
      method: "POST",
      headers: glava(kljuc),
      body: JSON.stringify({
        urls: [url.toString()],
        format: "markdown",
        links: false,
        image_links: false,
        purpose: "Ucenje o podjetju za telefonsko tajnico: opis, storitve, uradne ure in stik.",
      }),
    });
    if (odg.status !== 200 || !odg.json || typeof odg.json !== "object") return null;
    const rezultati = (odg.json as { results?: unknown }).results;
    if (!Array.isArray(rezultati) || !rezultati.length) return null;
    const text = (rezultati[0] as { text?: unknown })?.text;
    return typeof text === "string" && text.trim() ? text.slice(0, MEJA_ZNAKOV) : null;
  } catch {
    return null;
  }
}

/*
 * Brskanje po nalogi (lastnik 16. 12. 2026: »Zakaj ne uporablja za brskanje po spletu tinyfish ...«, »1 in uporabi vec iz Freefall«).
 * TinyAgent odpre javno stran v brskalniku TinyFish in po cilju v naravnem jeziku klika, pomika in bere; Lina dobi rezultat kot podatek.
 * Zamisel Freefall (github.com/walidboulanouar/freefall, MIT, prebrano 16. 12. 2026): agent se ustavi samo pred tem, cesar ni mogoce
 * razveljaviti (posiljanje, brisanje, placilo, prijava, geslo). Na tuji strani Lina potrditve ne more pokazati, zato je tak cilj tu
 * prepovedan (tveganjeCilja), shranjene prijave TinyFish (use_vault) se ne uporabijo in cilj dobi navodilo samo za branje.
 * Cena po dokumentaciji $0.016 na korak: Lina steje korake v mesecu in se pred tekom ustavi, ce ni prostora za cel tek.
 * NEPREVERJENO s pravim kljucem do lastnikovega preizkusa.
 */
const PORABA_KORAKOV = "tinyfish-poraba.json";
/** Rezervacija korakov za en tek pred klicem (mesecna meja); dejanska poraba je num_of_steps (max_steps je pri TinyFish samo beta). */
export const NAJVEC_KORAKOV_TEKA = 25;
/** Korakov na koledarski mesec (~$4.80 pri $0.016 na korak). shortcut: stalna meja; ko jo kdo potrebuje drugacno, nastavitev kot pri Brave. */
export const MESECNA_MEJA_KORAKOV = 300;
const NAJVEC_SEKUND_TEKA = 150;
const ROK_TEKA_MS = (NAJVEC_SEKUND_TEKA + 20) * 1000;
const MEJA_ZNAKOV_REZULTATA = 20_000;
const SAMO_BRANJE =
  "\n\nRules: read only. Do not log in, do not create accounts, do not fill in or submit forms, do not buy, pay, book, send, post, comment or delete anything. " +
  "If the goal needs any of that, stop and say so. Return a short factual answer.";

/**
 * Vzorci nepovratnih dejanj po korenih (sl brez sumnikov po normalizaciji in en; ECC 16. 12. 2026: pregibne oblike, sinonimi, Unicode).
 * Crni seznam je DODATNA plast (lahko ga obide nova beseda); glavni varovali sta use_vault:false in prazen brskalnik brez prijav.
 */
const TVEGANO: [RegExp, string][] = [
  [/\bposil|\bposlj|\bposla[tl]|\bsend(s|ing)?\b|\bemail (them|him|her|the|to)\b|\b(message|contact) (the|him|her|them)\b|\bnapisi sporocil|\breply\b|\bodgovori\b|\bshare\b|\bdeli\b/, "posiljanje"],
  [/\boddaj|\boddat|\bsubmit|\bizpoln|\bfill(ing)? (in|out)\b|\bvnes|\btype (your|in)\b|\benter (your|the) (password|code|email|e-mail|pin|card|number|details|data)\b|\bcomplete (the |my )?order|\bconfirm|\bpotrd|\bapprove|\baccept (the )?(terms|cookies|offer|invite|invitation|request)\b|\bsprejm|\bapply (for|to)\b|\benrol|\bvpisi se\b/, "oddaja ali potrditev"],
  [/\b(iz|z)?brisi|\bizbris|\bodstran|\bdelet|\bremov|\bunsubscri|\bcancel|\bpreklic/, "brisanje ali preklic"],
  [/\bkup(i|it|uj)|\bnakup|\bbuy|\bbought\b|\bpurchas|\bcheck.?out|\bnaroc|\border (now|it|this|the|a|an|one|two|\d|pizza|food)\b|\bplace (an? |the )?order|\badd (it |this )?to (the |my )?(cart|bag|basket)\b|\bdodaj v (kosaric|vozic)|\brezervir|\bbook (a|an|the|my)\b|\breserve\b|\bsubscribe|\bdonat|\bdonir|\bhire\b/, "nakup, narocilo ali rezervacija"],
  [/\bplac(aj|ati|am)\b|\bplacilo (izvedi|opravi)|\bpay(ing)?\b|\bmake (the |a )?payment|\btransfer (money|funds|\d)|\bnakaz/, "placilo"],
  [/\bprijav|\bodjav|\blog.?(in|out)\b|\bsign.?(in|out)\b|\bgesl|\bpassword|\bcredential/, "prijava ali geslo"],
  [/\bregistr|\bsign.?up\b|\bcreate (an? |new |my )?account|\b(ustvari|odpri|odpre) (nov )?racun|\bopen (an? )?account/, "registracija"],
  [/\bobjav|\bpublish|\bpost(ing|ed)? (a|an|the|my|this)\b|\bkomentir|\bcomment (on|that|this)\b|\b(write|leave|post) (a |an )?(comment|review)|\b(napisi|oddaj) ocen|\bupload|\bvote\b|\bglasuj|\brate (this|the|it)\b|\boceni\b|\bfollow (the|this|my|him|her|them) (account|page|user|channel|profile)\b|\blike (the|this|my) (post|page|video|photo)\b/, "objava ali odziv"],
  [/\binstall|\bnamesti|\bdownload|\bprenesi\b/, "namestitev ali prenos"],
  [/\bchange (my|the|your) (address|password|email|settings|name|profile)\b|\bupdate (my |the )?(profile|address|settings|account)\b|\bspremeni\b|\bedit\b|\buredi\b/, "sprememba podatkov"],
];

/** Pogosti homoglifi (cirilica) in stevke namesto crk; samo za preverjanje tveganja. */
const HOMOGLIFI: Record<string, string> = {
  а: "a", е: "e", о: "o", р: "p", с: "c", х: "x", у: "y", т: "t", к: "k", м: "m", і: "i", ј: "j", ѕ: "s", ԁ: "d", ո: "n",
};
const STEVKE: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t" };

/**
 * Razlog, ce cilj zahteva nepovratno dejanje, sicer null. NFKC (polnosiroke crke), brez nevidnih znakov (Cf), homoglifi v latinico,
 * brez sumnikov; preveri se se razlicica z zdruzenimi besedami (»s-end«) in s stevkami kot crkami (»p0slji«).
 */
export function tveganjeCilja(cilj: string): string | null {
  const n = cilj.normalize("NFKC").replace(/\p{Cf}/gu, "").toLowerCase().replace(/./gu, (z) => HOMOGLIFI[z] ?? z)
    .normalize("NFD").replace(/\p{M}/gu, "");
  const razlicice = [n, n.replace(/(\p{L})[-_.·](?=\p{L})/gu, "$1"), n.replace(/(?<=\p{L})[013457]|[013457](?=\p{L})/gu, (z) => STEVKE[z] ?? z)];
  for (const [vzorec, razlog] of TVEGANO) if (razlicice.some((r) => vzorec.test(r))) return razlog;
  return null;
}

type PorabaKorakov = { mesec: string; korakov: number };
const vrstaPorabe = new Map<string, Promise<unknown>>();

/** Zaporedno na mapo podatkov (kot Brave rezervirajZahtevo): delta > 0 rezervira (false, ce ni prostora), delta < 0 vrne. */
function spremeniPorabo(root: string, zdaj: Date, delta: number, zePorabljeno = false): Promise<boolean> {
  const mesec = zdaj.toISOString().slice(0, 7);
  const delo = (vrstaPorabe.get(root) ?? Promise.resolve()).then(async () => {
    const p = await readJsonFile<PorabaKorakov>(root, PORABA_KORAKOV);
    const n = p && p.mesec === mesec && Number.isInteger(p.korakov) && p.korakov >= 0 ? p.korakov : 0;
    if (delta > 0 && !zePorabljeno && n + delta > MESECNA_MEJA_KORAKOV) return false; // ze porabljeni koraki se zapisejo vedno
    await writeJson(root, PORABA_KORAKOV, { mesec, korakov: Math.max(0, n + delta) } satisfies PorabaKorakov);
    return true;
  });
  vrstaPorabe.set(root, delo.catch(() => undefined));
  return delo;
}

export type IzidBrskanja = { ok: true; besedilo: string } | { ok: false; napaka: string };

export async function brskajPrekTinyFish(
  naslov: string,
  cilj: string,
  dir?: string,
  zahteva: ZahtevaTinyFish = zahtevaTinyFish,
  zdaj: Date = new Date(),
): Promise<IzidBrskanja> {
  const c = cilj.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 1500);
  if (c.length < 3) return { ok: false, napaka: "Cilj brskanja je prazen." };
  const tveg = tveganjeCilja(c);
  if (tveg) return { ok: false, napaka: `Brskanje je samo za branje: ${tveg} na tuji strani je prepovedan(o). To naredi lastnik sam.` };
  let url: URL;
  try {
    url = razberiNaslov(naslov);
  } catch (e) {
    return { ok: false, napaka: e instanceof Error ? e.message : "Naslov ni dovoljen." };
  }
  const gostitelj = url.hostname.replace(/^\[|\]$/g, "");
  if (!gostitelj.includes(".") || /^[\d.]+$/.test(gostitelj) || gostitelj.includes(":") || /\.(internal|lan|home\.arpa|corp|local|localdomain|intranet)\.?$/i.test(gostitelj)) {
    return { ok: false, napaka: "Naslov ni javno ime strani." };
  }
  const root = resolveDataDir(dir);
  const kljuc = await preberiKljuc(root);
  if (!kljuc) return { ok: false, napaka: "Ni kljuca TinyFish (Nastavitve > Povezave)." };
  if (!(await spremeniPorabo(root, zdaj, NAJVEC_KORAKOV_TEKA))) {
    return { ok: false, napaka: `Dosezena mesecna meja brskanja TinyFish (${MESECNA_MEJA_KORAKOV} korakov).` };
  }
  let porabljeno = NAJVEC_KORAKOV_TEKA;
  try {
    const odg = await zahteva(`https://${GOSTITELJ_AGENT}/v1/automation/run`, {
      method: "POST",
      headers: glava(kljuc),
      rokMs: ROK_TEKA_MS,
      body: JSON.stringify({
        url: url.toString(),
        goal: c + SAMO_BRANJE,
        browser_profile: "lite",
        // brez max_steps: 17. 12. 2026 zivo 403 »not enabled for custom max steps yet« (samo beta); tek omejuje trajanje, poraba steje dejanske korake
        agent_config: { max_duration_seconds: NAJVEC_SEKUND_TEKA },
        use_vault: false,
      }),
    });
    const j = (odg.json && typeof odg.json === "object" ? odg.json : {}) as {
      status?: unknown; result?: unknown; num_of_steps?: unknown; run_id?: unknown; error?: { message?: unknown; code?: unknown } | null;
    };
    if (Number.isInteger(j.num_of_steps) && (j.num_of_steps as number) >= 0) porabljeno = Math.min(j.num_of_steps as number, MESECNA_MEJA_KORAKOV); // nesmiselna vrednost ne zaklene vec kot mesec
    // zavrnjena zahteva (kljuc, dobroimetje, preobremenjenost) ni zagnala teka: rezervacija se vrne (ECC 16. 12. 2026, najdba 3)
    // 5xx z run_id: tek je morda stekel, rezervacija ostane (ECC 2. krog)
    else if (odg.status !== 200 && !(odg.status >= 500 && typeof j.run_id === "string")) porabljeno = 0;
    if (odg.status === 402) return { ok: false, napaka: "TinyFish: ni dovolj dobroimetja (napolni denarnico TinyFish)." };
    const sporocilo = typeof j.error?.message === "string" ? j.error.message.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 300) : "";
    if (odg.status === 401) return { ok: false, napaka: "TinyFish kljuca ni sprejel." };
    // 403 = kljuc velja, a funkcija ali racun nista dovoljena (beta, omejitev) - ne pravimo »napacen kljuc«
    if (odg.status === 403) return { ok: false, napaka: `TinyFish zavrnil zahtevo${sporocilo ? `: ${sporocilo}` : " (HTTP 403)"}.` };
    if (odg.status !== 200 || j.status !== "COMPLETED") {
      return { ok: false, napaka: `Brskanje ni uspelo${sporocilo ? `: ${sporocilo}` : ` (HTTP ${odg.status})`}.` };
    }
    // zivo 17. 12. 2026: result je {"result": "<besedilo>"}; odvijemo, da Lina dobi berljivo besedilo
    const notranji = j.result && typeof j.result === "object" ? (j.result as { result?: unknown }).result : undefined;
    const besedilo = typeof j.result === "string" ? j.result : typeof notranji === "string" ? notranji : JSON.stringify(j.result ?? null);
    if (!besedilo || besedilo === "null") return { ok: false, napaka: "TinyFish ni vrnil rezultata." };
    return { ok: true, besedilo: besedilo.slice(0, MEJA_ZNAKOV_REZULTATA) };
  } catch (e) {
    return { ok: false, napaka: `Brskanje ni uspelo: ${e instanceof Error ? e.message.slice(0, 200) : "napaka"}` };
  } finally {
    if (porabljeno !== NAJVEC_KORAKOV_TEKA) await spremeniPorabo(root, zdaj, porabljeno - NAJVEC_KORAKOV_TEKA, true).catch(() => undefined);
  }
}
