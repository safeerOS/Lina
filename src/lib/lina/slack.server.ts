/**
 * Vgrajena povezava Slack za Lino (najlazja nastavitev z enim poljem: Incoming Webhook URL za hitro posiljanje ali Bot Token
 * `xoxb-...` za branje kanalov in odgovarjanje). Poverilnica je sifriran zapis v `<LINA_DATA>/slack.json` (0600) in gre izkljucno na
 * `https://slack.com` ali `https://hooks.slack.com` brez preusmeritev.
 */
import { rm } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { odsifrirajSkrivnost, sifrirajSkrivnost } from "./keys.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

const DATOTEKA = "slack.json";
const ROK_MS = 20_000;
const NAJVEC_SPOROCIL = 25;
const NAJVEC_BESEDILA = 3500;

type Shranjeno = { iv: string; tag: string; ciphertext: string };
export type NacinSlack = "bot" | "webhook";
type PodatekSlack = { nacin: NacinSlack; vrednost: string; ekipa?: string | null };

export type StanjeSlack = {
  povezan: boolean;
  nacin: NacinSlack | null;
  ekipa: string | null;
};

export type ZahtevaSlack = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; json: unknown; text?: string }>;

export const zahtevaSlack: ZahtevaSlack = async (url, init) => {
  const u = new URL(url);
  const dovoljen =
    u.protocol === "https:" &&
    !u.username &&
    !u.password &&
    !u.port &&
    ((u.hostname === "slack.com" && u.pathname.startsWith("/api/")) ||
      (u.hostname === "hooks.slack.com" && u.pathname.startsWith("/services/")));
  if (!dovoljen) throw new Error("Nedovoljen naslov Slack.");
  const odg = await fetch(u, { ...init, redirect: "error", signal: AbortSignal.timeout(ROK_MS) });
  const text = await odg.text().catch(() => "");
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: odg.status, json, text };
};

export function jeVeljavenVnosSlack(vnos: string): { nacin: NacinSlack; vrednost: string } | null {
  const s = vnos.trim();
  if (!s || s.length < 20 || s.length > 300 || /\s/.test(s)) return null;
  if (/^xox[bp]-[A-Za-z0-9-]{10,}$/.test(s)) {
    return { nacin: "bot", vrednost: s };
  }
  try {
    const u = new URL(s);
    if (
      u.protocol === "https:" &&
      u.hostname === "hooks.slack.com" &&
      !u.username &&
      !u.password &&
      !u.port &&
      /^\/services\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(u.pathname)
    ) {
      return { nacin: "webhook", vrednost: u.toString() };
    }
  } catch {
    return null;
  }
  return null;
}

async function preberiPodatek(root: string): Promise<PodatekSlack | null> {
  const f = await readJsonFile<Shranjeno>(root, DATOTEKA).catch(() => null);
  if (!f?.ciphertext) return null;
  try {
    const surovo = await odsifrirajSkrivnost(f, root);
    if (!surovo) return null;
    const o = JSON.parse(surovo) as Partial<PodatekSlack>;
    if ((o.nacin === "bot" || o.nacin === "webhook") && typeof o.vrednost === "string" && o.vrednost) {
      return { nacin: o.nacin, vrednost: o.vrednost, ekipa: typeof o.ekipa === "string" ? o.ekipa : null };
    }
  } catch {
    return null;
  }
  return null;
}

export async function stanjeSlack(token: string | null, dir?: string): Promise<StanjeSlack> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const p = await preberiPodatek(root);
  return { povezan: p !== null, nacin: p?.nacin ?? null, ekipa: p?.ekipa ?? null };
}

export async function poveziSlack(
  token: string | null,
  vnos: string,
  dir?: string,
  zahteva: ZahtevaSlack = zahtevaSlack,
): Promise<StanjeSlack> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const prepoznan = jeVeljavenVnosSlack(vnos);
  if (!prepoznan) {
    throw new Error("Vnesite veljaven Slack Bot Token (xoxb-...) ali Incoming Webhook URL (https://hooks.slack.com/services/...).");
  }
  let ekipa: string | null = null;
  if (prepoznan.nacin === "bot") {
    const odg = await zahteva("https://slack.com/api/auth.test", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${prepoznan.vrednost}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });
    const j = odg.json && typeof odg.json === "object" ? (odg.json as Record<string, unknown>) : {};
    if (odg.status !== 200 || j.ok !== true) {
      const razlog = typeof j.error === "string" ? j.error : `HTTP ${odg.status}`;
      throw new Error(`Slack žetona ni sprejel (${razlog}).`);
    }
    ekipa = typeof j.team === "string" ? j.team : null;
  }
  const zapis: PodatekSlack = { nacin: prepoznan.nacin, vrednost: prepoznan.vrednost, ekipa };
  await writeJson(root, DATOTEKA, await sifrirajSkrivnost(JSON.stringify(zapis), root));
  return { povezan: true, nacin: prepoznan.nacin, ekipa };
}

export async function pozabiSlack(token: string | null, dir?: string): Promise<StanjeSlack> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  await rm(path.join(root, DATOTEKA), { force: true });
  return { povezan: false, nacin: null, ekipa: null };
}

const NEZNAN_IZID_SLACK =
  "Povezava se je prekinila med pošiljanjem, zato ne vem, ali je sporočilo prišlo v Slack (morda že poslano). Preverite v Slacku, preden ga pošljete znova.";
const PRED_ODDAJO = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED"]);
/** Povezava sploh ni nastala (ime, zavrnitev) ali naslov ni dovoljen: zahteva ni odsla, izid je znan. */
function napakaPredOddajo(e: unknown): boolean {
  if (e instanceof Error && e.message === "Nedovoljen naslov Slack.") return true;
  const koda = (e as { cause?: { code?: unknown } } | null)?.cause?.code;
  return typeof koda === "string" && PRED_ODDAJO.has(koda);
}

/** Slack je odgovoril z napako: izid je znan (nic poslano), za razliko od prekinjene povezave. */
class OdgovorSlack extends Error {}

async function slackApi(
  botToken: string,
  metoda: string,
  telo: Record<string, unknown>,
  zahteva: ZahtevaSlack,
  useGet = false,
): Promise<Record<string, unknown>> {
  let url = `https://slack.com/api/${metoda}`;
  const init: { method: string; headers: Record<string, string>; body?: string } = {
    method: useGet ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${botToken}`,
      Accept: "application/json",
    },
  };
  if (useGet) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(telo)) {
      if (v !== undefined && v !== null) p.set(k, String(v));
    }
    const q = p.toString();
    if (q) url += `?${q}`;
  } else {
    init.headers["Content-Type"] = "application/json; charset=utf-8";
    init.body = JSON.stringify(telo);
  }
  const odg = await zahteva(url, init);
  const j = odg.json && typeof odg.json === "object" ? (odg.json as Record<string, unknown>) : null;
  if (odg.status !== 200 || !j || j.ok !== true) {
    const err = j && typeof j.error === "string" ? j.error : `HTTP ${odg.status}`;
    // Neberljivo telo ali napaka prehoda (5xx) ni Slackov odgovor: izid ni znan.
    const znano = j !== null || (odg.status >= 400 && odg.status < 500);
    throw znano ? new OdgovorSlack(`Napaka Slack API (${err}).`) : new Error(`Slack API: HTTP ${odg.status}`);
  }
  return j;
}

async function razresiKanalId(
  botToken: string,
  kanal: string,
  zahteva: ZahtevaSlack,
): Promise<string> {
  const cist = kanal.trim().replace(/^#/, "");
  if (/^[CGD][A-Z0-9]{6,}$/.test(cist)) return cist;
  let cursor: string | undefined;
  for (let stran = 0; stran < 10; stran++) {
    const params: Record<string, string | number | boolean> = {
      types: "public_channel,private_channel",
      exclude_archived: true,
      limit: 200,
    };
    if (cursor) params.cursor = cursor;
    const seznam = await slackApi(botToken, "conversations.list", params, zahteva, true);
    const kanali = Array.isArray(seznam.channels) ? (seznam.channels as Array<Record<string, unknown>>) : [];
    const najden = kanali.find((c) => typeof c.name === "string" && c.name.toLowerCase() === cist.toLowerCase());
    if (najden && typeof najden.id === "string") return najden.id;
    const meta = seznam.response_metadata as Record<string, unknown> | undefined;
    const next = typeof meta?.next_cursor === "string" ? meta.next_cursor.trim() : "";
    if (!next) break;
    cursor = next;
  }
  throw new Error(`Kanala »${cist}« na Slacku ni mogoče najti (preverite ime ali povabite bota v kanal).`);
}

function oblikujCas(ts: unknown): string {
  const sec = typeof ts === "string" ? Number.parseFloat(ts) : NaN;
  if (!Number.isFinite(sec)) return "";
  return new Date(sec * 1000).toISOString().slice(0, 16).replace("T", " ");
}

export async function preberiSlack(
  moznosti: { kanal?: string; nit?: string; meja?: number } = {},
  dir?: string,
  zahteva: ZahtevaSlack = zahtevaSlack,
): Promise<{ ok: true; besedilo: string } | { ok: false; napaka: string }> {
  const root = resolveDataDir(dir);
  const p = await preberiPodatek(root);
  if (!p) {
    return {
      ok: false,
      napaka: "Slack še ni povezan. Vnesite Bot Token (xoxb-...) ali Webhook URL v Računalnik → Nastavitve in gradnje → Slack.",
    };
  }
  if (p.nacin === "webhook") {
    return {
      ok: false,
      napaka: "Za branje sporočil s Slacka prilepite Bot Token (xoxb-...) v Računalnik → Nastavitve in gradnje → Slack; s trenutnim Webhookom lahko pošiljam sporočila.",
    };
  }
  try {
    const meja = Math.min(NAJVEC_SPOROCIL, Math.max(1, Number(moznosti.meja) || 12));
    const kanalVnos = typeof moznosti.kanal === "string" ? moznosti.kanal.trim() : "";
    if (!kanalVnos) {
      const seznam = await slackApi(p.vrednost, "conversations.list", {
        types: "public_channel,private_channel",
        exclude_archived: true,
        limit: 50,
      }, zahteva, true);
      const kanali = Array.isArray(seznam.channels) ? (seznam.channels as Array<Record<string, unknown>>) : [];
      if (!kanali.length) return { ok: true, besedilo: "Na Slacku ni najdenih dostopnih kanalov." };
      const vrstice = kanali.slice(0, 40).map((c) => `#${String(c.name ?? "")} (${String(c.id ?? "")})${c.is_private ? " [zasebni]" : ""}`);
      const meta = seznam.response_metadata as Record<string, unknown> | undefined;
      const vecStrani = typeof meta?.next_cursor === "string" && meta.next_cursor.trim().length > 0;
      return {
        ok: true,
        besedilo: `Dostopni kanali Slack (${vrstice.length}${vecStrani ? "+" : ""}):\n${vrstice.join("\n")}${vecStrani ? "\n(Na voljo je še več kanalov — navedite točno ime kanala za iskanje.)" : ""}`,
      };
    }
    const channelId = await razresiKanalId(p.vrednost, kanalVnos, zahteva);
    const nit = typeof moznosti.nit === "string" && /^\d+\.\d+$/.test(moznosti.nit.trim()) ? moznosti.nit.trim() : undefined;
    const odg = nit
      ? await slackApi(p.vrednost, "conversations.replies", { channel: channelId, ts: nit, limit: meja }, zahteva, true)
      : await slackApi(p.vrednost, "conversations.history", { channel: channelId, limit: meja }, zahteva, true);
    const sporocila = Array.isArray(odg.messages) ? (odg.messages as Array<Record<string, unknown>>) : [];
    if (!sporocila.length) return { ok: true, besedilo: `V kanalu ${kanalVnos} ni nedavnih sporočil.` };
    const urejeno = nit ? sporocila : [...sporocila].reverse();
    const vrstice = urejeno.map((m) => {
      const cas = oblikujCas(m.ts);
      const kdo = typeof m.user === "string" ? m.user : typeof m.username === "string" ? m.username : "bot";
      const txt = typeof m.text === "string" ? m.text.replace(/\s+/g, " ").trim().slice(0, 600) : "";
      const tsStr = typeof m.ts === "string" ? ` [ts=${m.ts}]` : "";
      return `${cas ? `[${cas}] ` : ""}${kdo}${tsStr}: ${txt}`;
    });
    return { ok: true, besedilo: zakrijZnaneSkrivnosti(vrstice.join("\n")) };
  } catch (e) {
    return { ok: false, napaka: zakrijZnaneSkrivnosti(e instanceof Error ? e.message : "Branje Slacka ni uspelo.") };
  }
}

export async function posljiSlack(
  moznosti: { besedilo: string; kanal?: string; nit?: string },
  dir?: string,
  zahteva: ZahtevaSlack = zahtevaSlack,
): Promise<{ ok: true; rezultat: string } | { ok: false; napaka: string }> {
  const root = resolveDataDir(dir);
  const p = await preberiPodatek(root);
  if (!p) {
    return {
      ok: false,
      napaka: "Slack še ni povezan. Vnesite Bot Token (xoxb-...) ali Webhook URL v Računalnik → Nastavitve in gradnje → Slack.",
    };
  }
  const besedilo = typeof moznosti.besedilo === "string" ? moznosti.besedilo.trim().slice(0, NAJVEC_BESEDILA) : "";
  if (!besedilo) return { ok: false, napaka: "Sporočilo za Slack je prazno." };
  // Linger (15. 12. 2026): prekinitev PO oddaji ne pomeni »ni poslano«; tak izid se pove, da lastnik ne potrdi drugega posiljanja na slepo.
  let oddano = false;
  try {
    const kanalVnos = typeof moznosti.kanal === "string" ? moznosti.kanal.trim() : "";
    const nit = typeof moznosti.nit === "string" && /^\d+\.\d+$/.test(moznosti.nit.trim()) ? moznosti.nit.trim() : undefined;
    if (p.nacin === "webhook") {
      if (kanalVnos) {
        return {
          ok: false,
          napaka: `Slack Webhook je vezan na en fiksen kanal in ne more preusmeriti sporočila v »${kanalVnos}«. Za pošiljanje v izbrani kanal uporabite Bot Token (xoxb-...) ali izpustite parameter kanal.`,
        };
      }
      oddano = true;
      const odg = await zahteva(p.vrednost, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ text: besedilo, ...(nit ? { thread_ts: nit } : {}) }),
      });
      if (odg.status >= 500) return { ok: false, napaka: NEZNAN_IZID_SLACK };
      if (odg.status !== 200) {
        return { ok: false, napaka: `Pošiljanje na Slack Webhook ni uspelo (HTTP ${odg.status}).` };
      }
      return { ok: true, rezultat: "Sporočilo je bilo poslano prek Slack Webhooka." };
    }
    if (!kanalVnos) {
      return { ok: false, napaka: "Navedite ime kanala (npr. #splosno) ali ID kanala Slack." };
    }
    const channelId = await razresiKanalId(p.vrednost, kanalVnos, zahteva);
    oddano = true;
    const odg = await slackApi(p.vrednost, "chat.postMessage", {
      channel: channelId,
      text: besedilo,
      ...(nit ? { thread_ts: nit } : {}),
    }, zahteva, false);
    const ts = typeof odg.ts === "string" ? odg.ts : "";
    return { ok: true, rezultat: `Sporočilo je bilo poslano v Slack kanal ${kanalVnos}${ts ? ` (ts=${ts})` : ""}.` };
  } catch (e) {
    if (oddano && !(e instanceof OdgovorSlack) && !napakaPredOddajo(e)) return { ok: false, napaka: NEZNAN_IZID_SLACK };
    return { ok: false, napaka: zakrijZnaneSkrivnosti(e instanceof Error ? e.message : "Pošiljanje na Slack ni uspelo.") };
  }
}

