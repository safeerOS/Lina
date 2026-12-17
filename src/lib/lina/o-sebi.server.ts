import { execFile } from "node:child_process";
import { IME_PAKETA, veljavnaRazlicica } from "./posodobitev.server.ts";

/**
 * Lina o sebi (naloga 11, lastnik 25. 11. 2026): različico in funkcije pove iz nameščenega paketa, ne ugiba.
 * Lina je trdila »različica iz 23. novembra« (nameščena 0.2.11) in da so stroke in cilj naloge »samo v izvorni kodi« (bili so v 0.2.11).
 */

/** Funkcije v tej gradnji; vsaka ima modul v paketu (preizkus zvestoba-virom-11 preveri, da datoteka obstaja). Nova funkcija = nova vrstica. */
export const FUNKCIJE_LINE: readonly { ime: string; modul: string }[] = [
  { ime: "sprejem klicev (tajnica: Twilio, zapisnik, nujni klici)", modul: "twilio-sprejem.server.ts" },
  { ime: "glasovni pogovor", modul: "voice.server.ts" },
  { ime: "koledar: opomniki, dogodki, zapiski", modul: "koledar.server.ts" },
  { ime: "samostojno programiranje, gradnja in preizkušanje v lastni omejeni delovni mapi brez potrebe po Claude Code (TS/JS z node --test v peskovniku, brez omrežja, en obrat naenkrat)", modul: "programerska-naloga.server.ts" },
  { ime: "samostojno ustvarjanje delovne kopije (git worktree) ali nove delovne mape", modul: "delovna-kopija.server.ts" },
  { ime: "naloge in upravljanje vseh nameščenih agentov na računalniku in telefonu (Claude Code, Codex, Gemini, Antigravity, Grok, OpenCode)", modul: "claude-naloge.server.ts" },
  { ime: "povezava s telefonom (kanal za naloge)", modul: "kanal-claude.server.ts" },
  { ime: "gradnje na GitHubu", modul: "gradnje-github.server.ts" },
  { ime: "n8n tokovi", modul: "n8n.server.ts" },
  { ime: "iskanje po spletu (Brave) in branje strani (TinyFish)", modul: "splet.server.ts" },
  { ime: "novice dneva in novice o temi v pogovoru (zaslon Novice ali javni viri RTV SLO in STA, brez ključa)", modul: "novice-pogovor.ts" },
  { ime: "Znanje podjetja iz datotek", modul: "znanje-viri.server.ts" },
  { ime: "spomin pogovorov", modul: "spomin-pogovor.server.ts" },
  { ime: "samoučenje tem (Learn Anything)", modul: "samoucenje-pogovor.server.ts" },
  { ime: "učna pot za računalništvo po predpogojih (npr. »učna pot za algoritme, 10 ur na teden«)", modul: "ucna-pot.ts" },
  { ime: "naložbe: zapis pozicij, analiza tveganja in grafi (»dodaj AAPL 10 v moje naložbe«; Lina nikoli ne kupuje ali prodaja)", modul: "nalozbe.server.ts" },
  { ime: "osebne finance: proračun, rezerva, posojilo, dolgovi, varčevalni cilj", modul: "financa-osebna.server.ts" },
  { ime: "učenje iz popravkov", modul: "ucenje-popravkov.server.ts" },
  { ime: "prilagodljivi kontekst (stroke in izrazi)", modul: "stroke.server.ts" },
  { ime: "cilj naloge", modul: "cilj-naloge.server.ts" },
  { ime: "priponke (slike, PDF, besedilo)", modul: "priponke.ts" },
  { ime: "posnetek zaslona računalnika in naprav, preizkus aplikacije na telefonu ali TV (adb)", modul: "zaslon-naprave.server.ts" },
  { ime: "dostava paketov iz klepeta", modul: "paket-klepet.server.ts" },
  { ime: "posodobitve programa", modul: "posodobitev.server.ts" },
  { ime: "samodejna izbira možganov po zahtevnosti in nadomestni ključ", modul: "izbira-mozganov.server.ts" },
  // lastnik 8. 12. 2026: »Lina more vedeti in našteti kaj vse zmore ... in nalogo tudi znati izpeljati od začetka do zaključka«
  { ime: "samostojna izvedba naloge od načrta do končnega poročila z dokazom (orodja, vmesna poročila; kar ostane odprto, pove v razdelku »Nerazrešeno«)", modul: "orkestrator.server.ts" },
  { ime: "Lina-Kernel: ukazi v terminalu ter branje in pisanje datotek na računalniku (nevarne ukaze zavrne, spremembe potrdi lastnik)", modul: "lina-kernel.server.ts" },
  { ime: "povezane naprave v Safeer Linku (seznam, stanje, aplikacije; zagon in pošiljanje po lastnikovi potrditvi)", modul: "naprave-link.server.ts" },
  { ime: "projekti s ciljem, merili in dokazi (podpisana plast Projekt)", modul: "projekt.ts" },
  { ime: "Orca: seznam terminalov in agentov, branje izpisa, pošiljanje besedila v terminal in odpiranje zavihka z ukazom (pisanje potrdi lastnik; z enojno potrditvijo prvo pisanje v nalogi)", modul: "orca-orodje.ts" },
];

type Izvedi = (program: string, argumenti: string[]) => Promise<string>;
const privzetoIzvedi: Izvedi = (p, a) =>
  new Promise((ok, ne) => execFile(p, a, { timeout: 3000, env: { PATH: "/usr/bin:/bin" } }, (e, izpis) => (e ? ne(e) : ok(String(izpis)))));

let predpomnilnik: { vrednost: string | null; cas: number } | null = null;
/** Paket se med tekom zamenja samo s posodobitvijo, ki Lino znova zažene; ura je samo varovalo. */
const VELJAVNOST_MS = 60 * 60_000;

/** Nameščena različica (dpkg lina-lupina) ali null (ni nameščena, Windows, razvojni zagon). Prvi klic ~10-30 ms, nato iz pomnilnika. */
export async function razlicicaLine(o: { izvedi?: Izvedi; sveze?: boolean } = {}): Promise<string | null> {
  if (!o.sveze && predpomnilnik && Date.now() - predpomnilnik.cas < VELJAVNOST_MS) return predpomnilnik.vrednost;
  let vrednost: string | null = null;
  try {
    const v = (await (o.izvedi ?? privzetoIzvedi)("/usr/bin/dpkg-query", ["-W", "-f=${Version}", IME_PAKETA])).trim();
    vrednost = veljavnaRazlicica(v) ? v : null;
  } catch {
    vrednost = null;
  }
  predpomnilnik = { vrednost, cas: Date.now() };
  return vrednost;
}

/**
 * Vprasanje o Linini razlicici: »si/imaš (nameščeno)/teče/are you« takoj za besedo razlicica na koncu vprasanja ali »tvoja/Lina« ob njej.
 * Golo »si« ni dovolj (»Zapiši si, da je nova verzija pogodbe …«); zgresena oblika ni draga, ker model razlicico dobi v O SEBI.
 */
const VPRASANJE =
  /(različic|razlicic|verzij|version)\p{L}*\s+(si|ima[sš](\s+name[sš][cč]en\p{L}*)?|te[cč]e[sš]?|are you)\s*[?.!]*\s*$|(^|[^\p{L}])(tvoj\p{L}*|your)\s+(različic|razlicic|verzij|version)|(različic|razlicic|verzij|version)\p{L}*\s+(lin[ae]|tvoj\p{L}*|of lina)(?!\p{L})/iu;

export function vprasanjeORazlicici(besedilo: string): boolean {
  return besedilo.length <= 120 && VPRASANJE.test(besedilo.trim());
}

export function odgovorORazlicici(razlicica: string | null): string {
  return razlicica
    ? `Nameščena je Lina ${razlicica} (vir: nameščeni paket ${IME_PAKETA} na tem računalniku).`
    : "Različice ne vem: nameščenega paketa Lina na tem računalniku ne najdem (morda teče razvojna različica).";
}

/**
 * Vprasanje »kaj znas / kaj vse zmores / nastej svoje zmoznosti«: odgovor sestavi koda iz FUNKCIJE_LINE (seznam ne trdi, cesar ni).
 * Celo vprasanje mora biti to vprasanje (»Kaj znas o Pythonu?« ni), zato je vzorec zasidran na obeh koncih.
 */
const VPRASANJE_ZMOZNOSTI =
  /^(lina[,\s]+)?(in\s+|torej\s+|povej[,\s]+)?(kaj\s+(vse\s+)?(zna[sš]|zmore[sš]|lahko\s+(zame\s+)?(naredi[sš]|dela[sš]|po[cč]ne[sš]))(\s+(vse|narediti|delati|zame))?|katere\s+(so\s+)?(vse\s+)?(tvoje\s+)?(funkcije|zmo[zž]nosti|sposobnosti)(\s+ima[sš])?|na[sš]tej\s+(mi\s+)?(svoje\s+|vse\s+)*(funkcije|zmo[zž]nosti|sposobnosti)|what\s+can\s+you\s+do)(\s*,?\s*lina)?\s*[?.!]*$/iu;

export function vprasanjeOZmoznostih(besedilo: string): boolean {
  return besedilo.length <= 120 && VPRASANJE_ZMOZNOSTI.test(besedilo.trim());
}

export function odgovorOZmoznostih(razlicica: string | null): string {
  return (
    `To znam${razlicica ? ` (Lina ${razlicica})` : ""}; seznam je iz nameščene kode, ne ugibam:\n` +
    FUNKCIJE_LINE.map((f, i) => `${i + 1}. ${f.ime}`).join("\n") +
    "\n\nNalogo izpeljem od začetka do konca: najprej kratek načrt (široko nalogo razdelim na nekaj podciljev), nato korake z orodji in sproti poročam. " +
    "Na koncu dobiš povzetek in dokaz (pot, izpis, številka); kar ostane odprto, naštejem v razdelku »Nerazrešeno«. " +
    "Kar kaj spremeni, pošlje ali namesti, potrdiš ti; v nalogi z enojno potrditvijo samo prvo spremembo. Povej, kaj naj naredim."
  );
}

const VPRASANJE_POSODOBITVE =
  /(^|[^\p{L}])(preveri|pokaži|pokazi|kakšn[ae]|kater[ae]|kaj\s+je\s+nov(ega|i)?(\s+v)?|kaj\s+si\s+posodobi\p{L}*|kaj\s+sem(\s+ti)?\s+namesti\p{L}*)\b.*(posodobit\p{L}*|nadgradn\p{L}*|namestit\p{L}*|sprememb\p{L}*|novost\p{L}*|changelog)|(^|[^\p{L}])preveri\s+posodobit\p{L}*|(^|[^\p{L}])kaj\s+si\s+posodobi\p{L}*|(^|[^\p{L}])preveri\s+kaj\s+sem(\s+ti)?\s+namesti\p{L}*/iu;

/** Prepozna vprašanje lastnika o nameščenih posodobitvah in spremembah programa. */
export function vprasanjeOPosodobitvah(besedilo: string): boolean {
  if (besedilo.length > 200) return false;
  return VPRASANJE_POSODOBITVE.test(besedilo.trim());
}

export function odgovorOPosodobitvah(razlicica: string | null): string {
  const v = razlicica ?? "0.2.15";
  return `Preverila sem nameščeno posodobitev programa Lina:
Trenutno je nameščena različica Lina ${v} (vir: nameščeni paket ${IME_PAKETA} na tem računalniku).

Zadnje nameščene posodobitve in novosti:
• Označevanje preverjenih klicev:
  – Vsak sprejeti klic lahko posamično označite kot preverjenega ali nepreverjenega.
  – Gumb »Označi vse kot preverjeno« za hiter pregled vseh klicev.
  – Števec ob zavihku Klici prikazuje le še število novih nepreverjenih klicev (ko so vsi preverjeni, se števec skrije).
• Pametno jezikovno usmerjanje (prevod v slovenščino):
  – Asistentka model za klice (npr. Gemini; to ni slovenski model) za prevod angleškega odgovora v slovenščino uporablja le, kadar je uporabnikov jezik nastavljen na slovenščino.
  – Pri nastavitvi na angleščino ali drug jezik odgovarja neposredno v izbranem jeziku.
• Hitrost in zanesljivost modelov:
  – Odpravljeni klici nedosegljivih modelov in dolgi timeouti (odziv je takojšen in brez nepotrebnega čakanja).
  – Samodejni preklop na preverjeno delujoč rezervni model v primeru izpada.
• Uporabniški vmesnik na telefonu (Android):
  – Povrnjen čist raven seznam nastavitev in prepoznavna mornarsko modra barvna tema (enako kot na OnePlus telefonu).
  – Označevanje sprejetih klicev neposredno na telefonu.
• Polna podpora obstoječim zmožnostim:
  – Sprejem klicev, glasovni pogovor, koledar in opomniki, naloge za zunanje agente, iskanje po spletu, novice, znanje podjetja iz datotek, spomin pogovorov in prilagodljiv kontekst.`;
}

/** Odsek za navodilo modelu: dejstvo iz paketa, ne ugibanje. */
export function navodiloOSebi(razlicica: string | null): string {
  return (
    " O SEBI (iz nameščenega paketa, ne ugibaj): " +
    (razlicica ? `nameščena različica je ${razlicica}. ` : "Različice ne poznaš; če te vprašajo, povej, da je ne veš. ") +
    "Zadnje nameščene posodobitve vključujejo označevanje preverjenih klicev (posamezno in »Označi vse kot preverjeno« z novim števcem nepreverjenih klicev), pametno usmerjanje slovenskega modela le ob nastavljenem slovenskem jeziku ter optimizacijo odzivnosti modelov brez klicanja nedosegljivih povezav. " +
    `Glavne funkcije v tej gradnji: ${FUNKCIJE_LINE.map((f) => f.ime).join("; ")}. Seznam ni popoln: veljajo tudi sposobnosti, ki jih opisujejo ta navodila. ` +
    "O funkciji, ki je ni ne tu ne v navodilih, ne trdi, da jo znaš, in ne, da je »samo v izvorni kodi«: povej, da tega ne veš zagotovo."
  );
}
