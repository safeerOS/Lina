// NALOGA-111 (1): stroga preverba citatov zvezka s pravim modelom (Vertex). Vsako vprasanje gre skozi Linino vprasajZvezek
// (requireOwner, shramba, FTS5, callProvider, preveriOdgovorZvezka). Poleg izida se zapisejo stopnje: zadetki iskanja, surov odgovor
// modela (iz zahteve), ali je zlati kljuc med poslanimi odseki. Izpis po vprasanju (dopis), ponovni zagon preskoci opravljena.
// Okolje: N111_KORPUS (mapa zbirke znanje), N111_IZID (jsonl), N111_VPRASANJA (privzeto meritev-111/vprasanja.json), skupno.mts.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { MAPA, pripravi, skrij, surovi, zahteve, zapisi } from "./skupno.mts";
import { dodajVir, nastaviVir, ustvariZvezek, vprasajZvezek, zadetkiZvezka } from "../src/lib/lina/zvezki.server.ts";
import { OZNAKA_NI_V_VIRIH, type OdsekVira } from "../src/lib/lina/zvezki.ts";
import { razdeliNaOdseke } from "../src/lib/lina/znanje-odseki.ts";

const KORPUS = process.env.N111_KORPUS ?? "";
const IZID = process.env.N111_IZID ?? "";
if (!KORPUS || !IZID) throw new Error("manjka N111_KORPUS ali N111_IZID");
const VPRASANJA = process.env.N111_VPRASANJA ?? path.join(path.dirname(new URL(import.meta.url).pathname), "vprasanja.json");
/** Samo zapiski z odprto licenco (glej opis v vprasanja.json); sococasnost/* ni zraven (izpeljano iz vira brez odprte licence). */
export const VIRI = [
  "omrezje/rtp-rtcp.md",
  "omrezje/tcp-nadzor-zasicenja.md",
  "omrezje/cakalne-vrste-zakasnitev.md",
  "jezikovni-modeli/iskanje-v-kontekstu.md",
  "jezikovni-modeli/veriga-misli.md",
];

type Vpr = { id: number; skupina: "A" | "B" | "C" | "D" | "E"; vprasanje: string; kljuc: string[][] };
const nabor = JSON.parse(readFileSync(VPRASANJA, "utf8")) as {
  dejstva: Array<{ id: number; kljuc: string[][]; A: string; B: string; C: string }>;
  nikalna: Array<{ id: number; kljuc: string[][]; D: string }>;
  ni_v_virih: Array<{ id: number; E: string }>;
};
const vsa: Vpr[] = [
  ...(["A", "B", "C"] as const).flatMap((g) => nabor.dejstva.map((d) => ({ id: d.id, skupina: g, vprasanje: d[g], kljuc: d.kljuc }))),
  ...nabor.nikalna.map((d) => ({ id: d.id, skupina: "D" as const, vprasanje: d.D, kljuc: d.kljuc })),
  ...nabor.ni_v_virih.map((d) => ({ id: d.id, skupina: "E" as const, vprasanje: d.E, kljuc: [] })),
];
const izbor = process.env.N111_SKUPINE ? vsa.filter((v) => process.env.N111_SKUPINE!.includes(v.skupina)) : vsa;
const opravljeno = new Set(
  existsSync(IZID) ? readFileSync(IZID, "utf8").split("\n").filter(Boolean).map((l) => { const j = JSON.parse(l) as { skupina?: string; id?: number }; return `${j.skupina}${j.id}`; }) : [],
);

export const zlozi = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/(\d),(\d)/g, "$1.$2");
export const ujemaKljuc = (besedilo: string, kljuc: string[][]) => kljuc.length > 0 && kljuc.every((alt) => alt.some((k) => zlozi(besedilo).includes(k)));

const token = await pripravi();
const z = await ustvariZvezek(token, "Odprto znanje (meritev)", MAPA);
if (!("zvezki" in z)) throw new Error(`zvezek: ${JSON.stringify(z)}`);
const zid = z.zvezki[0]!.id;
const vsiOdseki: OdsekVira[] = [];
for (const v of VIRI) {
  const besedilo = readFileSync(path.join(KORPUS, v), "utf8");
  zapisi(IZID.replace(/\.jsonl$/, "-viri.jsonl"), { vir: v, sha256: createHash("sha256").update(besedilo).digest("hex"), znakov: besedilo.length });
  const s = await dodajVir(token, zid, { vrsta: "besedilo", ime: v, besedilo }, MAPA);
  if (!("zvezki" in s)) throw new Error(`vir ${v}: ${JSON.stringify(s)}`);
  const vir = s.zvezki[0]!.viri.at(-1)!;
  razdeliNaOdseke(besedilo).forEach((b, i) => vsiOdseki.push({ vir: vir.id, ime: vir.ime, st: i + 1, besedilo: b }));
}
void nastaviVir; // stikalo »Lina sme brati« ostane privzeto vklopljeno za vse vire

for (const v of izbor) {
  if (opravljeno.has(`${v.skupina}${v.id}`)) continue;
  const zadetki = await zadetkiZvezka(vsiOdseki, v.vprasanje.slice(0, 2000));
  const zlatiPoslan = v.kljuc.length > 0 && zadetki.some((o) => ujemaKljuc(o.besedilo, v.kljuc));
  const nZahtev = zahteve.length, nSurovih = surovi.length;
  const t0 = performance.now();
  const r = await vprasajZvezek(token, zid, v.vprasanje, MAPA);
  const ms = Math.round(performance.now() - t0);
  const surovo = surovi.length > nSurovih ? surovi.at(-1)! : null;
  const napaka = "napaka" in r ? r : null;
  const niVVirih = !napaka && "niVVirih" in r && r.niVVirih;
  const besedilo = !napaka && "besedilo" in r ? r.besedilo : "";
  // »iskanje« = model ni bil klican (zadetki zgoraj so samo STROGI; po popravku 111 je se sprosceno iskanje)
  const stopnja = napaka ? "napaka" : !niVVirih ? "odgovor" : surovo === null ? "iskanje" : surovo !== null && surovo.trim().replace(/[\s.!]+$/, "").toUpperCase() === OZNAKA_NI_V_VIRIH ? "model" : "preverba";
  zapisi(IZID, {
    id: v.id, skupina: v.skupina, vprasanje: v.vprasanje, zadetkov: zadetki.length, zlatiPoslan, stopnja, niVVirih,
    pravilen: v.skupina === "E" ? niVVirih : !niVVirih && !napaka && ujemaKljuc(besedilo, v.kljuc),
    besedilo, surovo, napaka, ms, zahtev: zahteve.length - nZahtev, statusi: zahteve.slice(nZahtev).map((x) => x.status),
  });
  console.log(skrij(`${v.skupina}${v.id} ${stopnja} ${ms}ms`));
}
console.log("ZVEZKI-KONEC");
