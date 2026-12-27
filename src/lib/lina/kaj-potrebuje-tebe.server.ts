import { jeGithubNastavljen } from "./github-dostop.server.ts";
import { requireOwner } from "./auth.server.ts";
import { adcDatotekaLine } from "./google-poti.server.ts";
import { zdravjePrijave } from "./google-prijava-stanje.ts";
import {
  stanjeGoogla, stanjeN8nBrezOmrezja, stanjeSipa, steviloNapakPovezav, zdravjeTajnice, RED_POVEZAV,
  type IdOkolja, type IdPovezave, type IzidVira, type KajPotrebujeTebe, type Povezava, type StanjePovezave, type VirPotrebe,
} from "./kaj-potrebuje-tebe.ts";
import { stanjeMejePorabe } from "./meja-porabe.server.ts";
import { lokalniGlasNaVoljo } from "./glas-lokalni.server.ts";
import { stanjeSvetovalca, tajnicaLokalno } from "./svetovalec.server.ts";
import { CAKA_N8N_MS } from "./n8n.ts";
import { DATOTEKA_PREDLOGOV_N8N, jeN8nVklopljen } from "./n8n.server.ts";
import { DATOTEKA_RACUNA_N8N } from "./n8n-priprava.server.ts";
import { DATOTEKA_ZADNJE_POSTE, jeRazvrscanjeVklopljeno } from "./posta-pogovor.server.ts";
import { razvrstiSporocilo } from "./posta-razvrscanje.ts";
import { preberiNastavitveSip, stanjeRegistracijeSip } from "./sip/sluzba-sip.server.ts";
import { steviloIzlocenih, verigaKlica } from "./preklop-ponudnikov.server.ts";
import { jeIzlocen } from "./preklop-ponudnikov.ts";
import { preveriOkolje } from "./okolje-racunalnika.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { googleNeUporabljam } from "./google-ne-uporabljam.server.ts";
import { prejetaPrijavaVertex } from "./keys.server.ts";
import { stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";
import { jeTekZaslona } from "./vprasanja-agentov.ts";

/**
 * NALOGA-90: streznik kartice »Kaj potrebuje tebe« (Domov) in pregleda »Stanje povezav« (Nastavitve → Dodatki).
 * Zamisel iz FounderOS (MIT), koda napisana na novo. Samo branje: brez omrezja, brez desifriranja kljucev, brez novega orodja
 * z ucinkom (zato ne gre skozi vrata-dejanj.server.ts). Vsak vir se bere posebej; neuspeh je »napaka«, ne 0.
 * Komentarji so brez sumnikov.
 */

export const DATOTEKA_KAJ_POTREBUJE = "kaj-potrebuje-tebe.json";

export async function jeKajPotrebujeVklopljeno(dir?: string): Promise<boolean> {
  const z = await readJsonFile<{ vklop?: unknown }>(resolveDataDir(dir), DATOTEKA_KAJ_POTREBUJE).catch(() => null);
  return z?.vklop !== false;
}

export async function nastaviKajPotrebuje(vklop: unknown, token: string | null, dir?: string): Promise<{ vklop: boolean }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const v = vklop !== false;
  const z = await readJsonFile<Record<string, unknown>>(root, DATOTEKA_KAJ_POTREBUJE).catch(() => null);
  await writeJson(root, DATOTEKA_KAJ_POTREBUJE, { ...z, vklop: v });
  return { vklop: v };
}

/** F6 doctor: vrstica »Okolje za upravljanje racunalnika« (privzeto vklopljena; izklop samo z izrecnim false). */
export async function jeOkoljeVklopljeno(dir?: string): Promise<boolean> {
  const z = await readJsonFile<{ okolje?: unknown }>(resolveDataDir(dir), DATOTEKA_KAJ_POTREBUJE).catch(() => null);
  return z?.okolje !== false;
}

export async function nastaviOkoljeKajPotrebuje(vklop: unknown, token: string | null, dir?: string): Promise<{ okolje: boolean }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const v = vklop !== false;
  const z = await readJsonFile<Record<string, unknown>>(root, DATOTEKA_KAJ_POTREBUJE).catch(() => null);
  await writeJson(root, DATOTEKA_KAJ_POTREBUJE, { ...z, okolje: v });
  return { okolje: v };
}

type Stetje = { stevilo: number; najstarejse: string | null; stopnja?: "opozorilo" | "dosezena"; pot?: "nadomestek" | "brez"; prek?: string; manjka?: IdOkolja[] };
/** Bralec vira; null = vir ne velja (npr. razvrscanje poste izklopljeno) in se ne pokaze. */
export type BralecVira = (root: string, token: string | null, zdaj: Date) => Promise<Stetje | null>;

const najstarejsi = (casi: Array<string | null | undefined>): string | null =>
  casi.filter((c): c is string => typeof c === "string" && Number.isFinite(Date.parse(c))).sort()[0] ?? null;

/** Datoteka predlogov: manjka = 0; pokvarjena ali neberljiva = napaka (ne 0). */
async function preberiObvezno<T>(root: string, ime: string): Promise<T | null> {
  return readJsonFile<T>(root, ime);
}

/**
 * Brez avtonomije: meja zaupanja (avtonomija.test.ts) dovoli uvoz avtonomija.server.ts samo v functions.ts, zato bralca
 * avtonomije poda kajPotrebujeTebeFn v functions.ts. Brez njega vir avtonomija manjka (ni 0).
 */
export const PRIVZETI_BRALCI: Record<Exclude<VirPotrebe, "klici" | "avtonomija">, BralecVira> = {
  // NALOGA-105: zdravje tajnice iz iste verige, kot jo uporabi klic (verigaKlica); samo branje izlocitev (jeIzlocen), nobenega klica
  // modela, izlocitve ali zapisa nadomestka. prek = id ponudnika (zaprt nabor), ime prevede kartica.
  tajnica: async (root, token) => {
    // 0.2.44 S1(a): vrstica samo, ce racunalnik streze klicem (SIP, Twilio ali glas telefona); sicer tajnica na racunalniku nima dela in ni napaka
    if (!(await racunalnikStrezeKlicem(root, token))) return null;
    // Prijava, ki se ni izmerjena (zagon), ni dokazano neveljavna: brez datoteke Line Vertex uporabi privzeti ADC uporabnika
    // (adc.server.ts izAdc), zato odsotnost datoteke ni dokaz (slepi pregled 105, 1 - zavrnjeno po preverbi). Kot telefon: NEZNANO ni »nadomestek«.
    const z = zdravjeTajnice((await verigaKlica(root)).map((m) => ({ ponudnik: m.provider, izlocen: jeIzlocen(m) })));
    // Klic z lokalnim glasom in stikalom »tudi tajnica« gre prek svetovalca, mimo verige modelov (telefon-zagon.server.ts):
    // izbran, dosegljiv svetovalec je delujoca pot, vrstice »brez delujoce poti« ni (lastnik 12. 12. 2026: »ni logicno«).
    if (z?.pot !== "glavna" && lokalniGlasNaVoljo() && tajnicaLokalno(root) && (await stanjeSvetovalca(root)).izbrani.length > 0) {
      return { stevilo: 0, najstarejse: null };
    }
    if (z?.pot === "nadomestek") return { stevilo: 1, najstarejse: null, pot: "nadomestek", prek: z.prek };
    if (z?.pot === "brez") return { stevilo: 1, najstarejse: null, pot: "brez" };
    return { stevilo: 0, najstarejse: null };
  },
  vprasanja: async (root) => {
    // vprasanja z Lininega zaslona kaze plosca pozornosti iz stanja zanke
    const c = stanjeVprasanjZaRoot(root).vprasanja.filter((v) => v.stanje === "caka" && !jeTekZaslona(v.naloga));
    return { stevilo: c.length, najstarejse: null };
  },
  n8n: async (root, _t, zdaj) => {
    const s = await preberiObvezno<{ predlogi?: Array<{ stanje?: unknown; ustvarjeno?: unknown }> }>(root, DATOTEKA_PREDLOGOV_N8N);
    const predlogi = Array.isArray(s?.predlogi) ? s.predlogi : [];
    const caka = predlogi.filter((p) => {
      const t = Date.parse(String(p?.ustvarjeno));
      return p?.stanje === "caka" && Number.isFinite(t) && zdaj.getTime() - t <= CAKA_N8N_MS;
    });
    return { stevilo: caka.length, najstarejse: najstarejsi(caka.map((p) => String(p.ustvarjeno))) };
  },
  posta: async (root) => {
    if (!(await jeRazvrscanjeVklopljeno(root))) return null;
    const z = await preberiObvezno<{ cas?: unknown; posta?: unknown }>(root, DATOTEKA_ZADNJE_POSTE);
    const posta = Array.isArray(z?.posta) ? (z.posta as Array<{ od?: unknown; zadeva?: unknown; besedilo?: unknown }>) : [];
    const s = (v: unknown) => (typeof v === "string" ? v : "");
    const nujnih = posta.filter((p) => razvrstiSporocilo({ od: s(p?.od), zadeva: s(p?.zadeva), besedilo: s(p?.besedilo) }) === "nujno").length;
    // cas = kdaj je bil seznam prebran (Domov ne bere poste sam), da lastnik vidi starost podatka
    return { stevilo: nujnih, najstarejse: typeof z?.cas === "string" ? z.cas : null };
  },
  poraba: async (root, token, zdaj) => {
    const p = await stanjeMejePorabe(token, root, zdaj);
    return p.stopnja === "opozorilo" || p.stopnja === "dosezena" ? { stevilo: 1, najstarejse: null, stopnja: p.stopnja } : { stevilo: 0, najstarejse: null };
  },
  // NALOGA-95: ponudniki, ki jih je veriga preklopa izlocila (od zagona Line); Lina medtem dela prek drugega vnesenega kljuca
  preklop: async (root) => ({ stevilo: await steviloIzlocenih(root), najstarejse: null }),
  povezave: async (root, token) => ({ stevilo: steviloNapakPovezav(await preberiPovezave(root, token)), najstarejse: null }),
  // F6 doctor: samo branje (okolje-racunalnika.server.ts), izid velja 60 s; Windows = ni vrstice
  okolje: async (root) => {
    if (!(await jeOkoljeVklopljeno(root))) return null;
    const manjka = await preveriOkolje(root, { samoObvezno: true });
    return manjka && { stevilo: manjka.length, najstarejse: null, manjka };
  },
};

/** SIP nastavljen, Twilio nastavljen ali glas telefona vklopljen: klici gredo prek verige na racunalniku. */
export async function racunalnikStrezeKlicem(root: string, token: string | null): Promise<boolean> {
  const glas = await readJsonFile<{ vklop?: unknown }>(root, "glas-telefon.json").catch(() => null);
  if (glas?.vklop === true) return true;
  if (await imaSifriranKljuc(root, "twilio.json", (f) => typeof f.sid === "string" && f.sid && typeof f.kljucSid === "string" && f.kljucSid).catch(() => false)) return true;
  return (await preberiNastavitveSip(token, root).catch(() => null))?.nastavljen === true;
}

export async function kajPotrebujeTebe(
  token: string | null,
  dir?: string,
  zdaj: Date = new Date(),
  bralci: Partial<Record<Exclude<VirPotrebe, "klici">, BralecVira>> = {},
): Promise<KajPotrebujeTebe> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (!(await jeKajPotrebujeVklopljeno(root))) return { vklop: false, viri: [] };
  const vsi: Partial<Record<Exclude<VirPotrebe, "klici">, BralecVira>> = { ...PRIVZETI_BRALCI, ...bralci };
  const viri = await Promise.all(
    (Object.keys(vsi) as Array<Exclude<VirPotrebe, "klici">>).map(async (vir): Promise<IzidVira | null> => {
      try {
        const s = await vsi[vir]!(root, token, zdaj);
        return s ? { vir, ...s } : null;
      } catch {
        return { vir, napaka: true };
      }
    }),
  );
  return { vklop: true, viri: viri.filter((v): v is IzidVira => v !== null) };
}

// ------------------------------------------------------------------ Stanje povezav

/** Prisotnost shranjenega sifriranega kljuca (brez desifriranja). Manjka = false; neberljiva ali pokvarjena datoteka vrze (= napaka). */
async function imaSifriranKljuc(root: string, ime: string, polje: (f: Record<string, unknown>) => unknown): Promise<boolean> {
  const f = await readJsonFile<Record<string, unknown>>(root, ime);
  return !!f && typeof f === "object" && !!polje(f);
}

const ciphertext = (v: unknown): boolean => !!v && typeof v === "object" && typeof (v as { ciphertext?: unknown }).ciphertext === "string";

type BralecPovezave = (root: string, token: string | null) => Promise<StanjePovezave>;
const kljucNastavljen = (ime: string, polje: (f: Record<string, unknown>) => unknown): BralecPovezave => async (root) =>
  (await imaSifriranKljuc(root, ime, polje)) ? "nastavljeno" : "ni_nastavljeno";

export const BRALCI_POVEZAV: Record<IdPovezave, BralecPovezave> = {
  google: async (root) => stanjeGoogla(zdravjePrijave(), adcDatotekaLine(root) !== null || (await prejetaPrijavaVertex(root).catch(() => null)) !== null, await googleNeUporabljam(root)),
  // sluzba SIP obstaja sele po uskladiSip; brez nje »izklopljen« ne pomeni »ni nastavitev« (slepi pregled 90, 3)
  sip: async (root, token) => {
    const z = stanjeSipa((await stanjeRegistracijeSip(token, root)).stanje);
    return z === "ni_nastavljeno" && (await preberiNastavitveSip(token, root)).nastavljen ? "nastavljeno" : z;
  },
  // Twilio se preveri ob shranjevanju (twilio-racun.server.ts povezi); zivega stanja ni, zato nikoli zelena
  twilio: kljucNastavljen("twilio.json", (f) => typeof f.sid === "string" && f.sid && typeof f.kljucSid === "string" && f.kljucSid),
  n8n: async (root) =>
    stanjeN8nBrezOmrezja(await jeN8nVklopljen(root), await imaSifriranKljuc(root, DATOTEKA_RACUNA_N8N, (f) => ciphertext(f.apiKljuc))),
  brave: kljucNastavljen("brave.json", (f) => typeof f.ciphertext === "string"),
  tinyfish: kljucNastavljen("tinyfish.json", (f) => typeof f.ciphertext === "string"),
  // datoteko dostopa GitHub bere samo modul github-dostop (preizkus »kljuc GitHub nikoli ... v izvoz«)
  github: async (root) => ((await jeGithubNastavljen(root)) ? "nastavljeno" : "ni_nastavljeno"),
  soniox: kljucNastavljen("soniox.json", (f) => typeof f.ciphertext === "string"),
};

/** Brez requireOwner: klice ga samo kajPotrebujeTebe in stanjePovezav, ki lastnika ze preverita. */
async function preberiPovezave(root: string, token: string | null, bralci: Partial<Record<IdPovezave, BralecPovezave>> = {}): Promise<Povezava[]> {
  const vsi = { ...BRALCI_POVEZAV, ...bralci };
  return Promise.all(
    RED_POVEZAV.map(async (id): Promise<Povezava> => {
      try {
        return { id, stanje: await vsi[id](root, token) };
      } catch {
        return { id, stanje: "napaka" };
      }
    }),
  );
}

export async function stanjePovezav(
  token: string | null,
  dir?: string,
  bralci: Partial<Record<IdPovezave, BralecPovezave>> = {},
): Promise<{ povezave: Povezava[] }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return { povezave: await preberiPovezave(root, token, bralci) };
}
