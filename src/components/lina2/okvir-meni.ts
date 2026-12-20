/**
 * Cista logika levega menija okvirja Line 2.0 (brez Reacta, da jo preizkusi node:test).
 * V osebnem nacinu ("osebna") skrije razdelek Znanje (en vir: razdelekViden iz osebni-nacin.ts)
 * in preimenuje vnos "narocila" v "Sporočila" / "Messages" (zavihekSporocila iz lib/lina/besedila.ts).
 * Podjetje in nedolocen nacin ostaneta nespremenjena: vseh 12 vnosov v starem vrstnem redu in z istimi oznakami.
 */
import { jezikVmesnika, t, type Jezik } from "../../lib/lina/besedila.ts";
import { fold } from "../../lib/lina/guards.ts";
import { jeOsebniNacin, razdelekViden, type NacinKlica } from "../../lib/lina/osebni-nacin.ts";
import type { RazdelekLine } from "../../lib/lina/ui-videz.ts";
import { t2, type Beseda2 } from "./besedila.ts";

export type Stran = "domov" | "pogovor" | "koledar" | "imenik" | "novice" | "mediji" | "kontrola" | "racunalnik" | "poraba" | "zvezki" | "grafi" | RazdelekLine;

export type VnosMenija = { id: Stran; ikona: string; oznaka: string };

const OSNOVNI_MENI: ReadonlyArray<{ id: Stran; ikona: string; oznaka: Beseda2 }> = [
  { id: "domov", ikona: "domov", oznaka: "navDomov" },
  { id: "pogovor", ikona: "pogovor", oznaka: "navPogovor" },
  { id: "koledar", ikona: "koledar", oznaka: "navKoledar" },
  { id: "imenik", ikona: "imenik", oznaka: "navImenik" },
  { id: "novice", ikona: "novice", oznaka: "navNovice" },
  { id: "mediji", ikona: "mediji", oznaka: "navMediji" },
  { id: "klic", ikona: "klic", oznaka: "navKlici" },
  { id: "narocila", ikona: "narocila", oznaka: "navNarocila" },
  { id: "znanje", ikona: "znanje", oznaka: "navZnanje" },
  { id: "dnevnik", ikona: "dnevnik", oznaka: "navDnevnik" },
  { id: "zapiski", ikona: "zapiski", oznaka: "navZapiski" },
  // NALOGA-91: zvezki virov s citati (tudi v osebnem nacinu)
  { id: "zvezki", ikona: "zvezki", oznaka: "navZvezki" },
  // grafi lastnikovih pozicij (samo ogled, brez trgovanja)
  { id: "grafi", ikona: "grafi", oznaka: "navGrafi" },
  { id: "telefon", ikona: "telefon", oznaka: "navTelefon" },
  { id: "linija", ikona: "linija", oznaka: "navLinija" },
  { id: "kontrola", ikona: "kontrola", oznaka: "navKontrola" },
  { id: "racunalnik", ikona: "racunalnik", oznaka: "navRacunalnik" },
  { id: "poraba", ikona: "poraba", oznaka: "navPoraba" },
  { id: "nastavitve", ikona: "nastavitve", oznaka: "navNastavitve" },
];

/**
 * Strani brez svojega vnosa v meniju. Računalnik je pogled »Naloge« na strani Pogovor (lastnik 6. 12. 2026: med pogovorom in
 * nalogami se preklaplja na isti strani); naslov #racunalnik ostane veljaven, da obvestila in povezave še delujejo.
 */
const SKRITE: ReadonlyArray<Stran> = ["racunalnik"];

function prikaziKontroloTiska(): boolean {
  try {
    if (typeof process !== "undefined" && process?.env?.LINA_KONTROLA_TISKA === "1") return true;
  } catch {
    /* varno prezri */
  }
  return false;
}

/** Vidni vnosi levega menija za izbrani nacin in jezik. */
export function menijStrani(
  nacin: NacinKlica | string | undefined,
  jezik: Jezik = jezikVmesnika(),
): VnosMenija[] {
  const osebno = jeOsebniNacin(nacin);
  const izid: VnosMenija[] = [];
  for (const vnos of OSNOVNI_MENI) {
    if (SKRITE.includes(vnos.id)) continue;
    if (vnos.id === "znanje" && !razdelekViden("znanje", nacin)) continue;
    // Osebna izdaja nima poslovnega zavihka Naročila
    if (vnos.id === "narocila" && osebno) continue;
    // Kontrola tiska ni del izdaje za uporabnika (vklopljena le namensko z LINA_KONTROLA_TISKA=1).
    if (vnos.id === "kontrola" && (!prikaziKontroloTiska() || osebno)) continue;
    const oznaka = t2(vnos.oznaka, jezik);
    izid.push({ id: vnos.id, ikona: vnos.ikona, oznaka });
  }
  return izid;
}

/**
 * Lastnik 9. 12. 2026: na prvi ravni menija samo glavne strani, Nastavitve na dnu, ostalo pod »Več«.
 * Lastnik 19. 12. 2026 (posvet Grok in agy): prva raven pet strani v tem vrstnem redu; Narocila, Znanje in Povezi telefon pod »Več«.
 */
const GLAVNE: ReadonlyArray<Stran> = ["domov", "pogovor", "klic", "koledar", "imenik"];
const DNO: ReadonlyArray<Stran> = ["nastavitve"];

export type SkupineMenija = { glavno: VnosMenija[]; vec: VnosMenija[]; dno: VnosMenija[]; vecOdprt: boolean };

/** Razdeli vidne vnose v skupine; »Več« je odprt, kadar je aktivna stran v njem (da je izbira vedno vidna). */
export function skupineMenija(meni: ReadonlyArray<VnosMenija>, aktivna: string): SkupineMenija {
  const glavno = meni.filter((v) => GLAVNE.includes(v.id)).sort((a, b) => GLAVNE.indexOf(a.id) - GLAVNE.indexOf(b.id));
  const dno = meni.filter((v) => DNO.includes(v.id));
  const vec = meni.filter((v) => !GLAVNE.includes(v.id) && !DNO.includes(v.id));
  return { glavno, vec, dno, vecOdprt: vec.some((v) => v.id === aktivna) };
}

/** Preveri, ali je oznaka veljavna in vidna stran v trenutnem nacinu. */
/** Pregled 0213 B7: koliko vprasanj agenta caka lastnika (znacka na Racunalniku in obvestilo namizja, ne glede na odprt zavihek). */
export function cakajocaVprasanja(st: { vprasanja?: ReadonlyArray<{ stanje: string }> } | null | undefined): number {
  return st?.vprasanja?.filter((v) => v.stanje === "caka").length ?? 0;
}

export function jeStran(v: string, nacin: NacinKlica | string | undefined): v is Stran {
  return SKRITE.includes(v as Stran) || menijStrani(nacin).some((n) => n.id === v);
}

/** Stran, ki je v tem nacinu skrita (npr. Znanje v osebnem nacinu), preklopi na »klic«. */
export function veljavnaStran(stran: Stran, nacin: NacinKlica | string | undefined): Stran {
  return SKRITE.includes(stran) || menijStrani(nacin).some((n) => n.id === stran) ? stran : "klic";
}

/** Izrecni ukaz za odpiranje strani; vse drugo, kar ni cela oznaka strani, je sporocilo Lini. */
const UKAZI_ODPRI = ["odpri ", "pojdi na ", "open ", "go to "] as const;

/**
 * Poisce stran po CELI oznaki (sl ali en, brez velikih crk in stresic) ali po izrecnem ukazu »odpri / pojdi na / open / go to <stran>«.
 * Pregled 20. 12. 2026: del oznake (»k«, »a«, »po«) ni vec zadetek, sicer sporocilo Lini odpre stran namesto pogovora.
 */
export function najdiStran(
  poizvedba: string,
  nacin: NacinKlica | string | undefined,
  jezik: Jezik = jezikVmesnika(),
): Stran | undefined {
  let f = fold(poizvedba).replace(/\s+/g, " ");
  const ukaz = UKAZI_ODPRI.find((u) => f.startsWith(u));
  if (ukaz) f = f.slice(ukaz.length);
  if (!f) return undefined;
  for (const j of new Set<Jezik>([jezik, "sl", "en"])) {
    // skrita stran se še vedno najde po imenu (»odpri računalnik« odpre pogled Naloge)
    const id = menijStrani(nacin, j).find((n) => fold(n.oznaka) === f)?.id ?? OSNOVNI_MENI.find((v) => SKRITE.includes(v.id) && fold(t2(v.oznaka, j)) === f)?.id;
    if (id) return id;
  }
  return undefined;
}
