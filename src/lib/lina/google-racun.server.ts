import { existsSync, mkdirSync } from "node:fs";
import { obnoviOsvezevanjePoMenjavi, pozabiZeton, vertexAccessToken } from "./adc.server.ts";
import { preberiProjekteRest, type ProjektGoogle } from "./google-projekti.ts";
import { httpsFetch } from "./providers.ts";
import { requireOwner } from "./auth.server.ts";
import { mapaOrodja, mapaPrijave } from "./google-poti.server.ts";
import { arhivZaPlatformo, namestiGcloud } from "./gcloud-namestitev.server.ts";
import {
  poisciGcloud,
  potAdc,
  pozabiGoogle,
  preberiProjekte,
  preklicPrijave,
  preveriPrijavo,
  stanjePrijave,
  vnesiKodoPrijave,
  zacniPrijavo,
  type StanjePrijave,
} from "./prijava-google.server.ts";
import { resolveDataDir } from "./store.server.ts";
import { zabeleziZdravjePrijave, zdravjePrijave, type ZdravjePrijave } from "./google-prijava-stanje.ts";
import { klicTece } from "./aktivni-klic.ts";

/**
 * Googlov racun Line (lastnik 11. 11. 2026): en gumb, privzeti brskalnik, gcloud v Lini lastni mapi, dovoljenje za
 * namestitev, pozabi/zamenjaj racun. Vse zahteva lastnika (prijava v Lino); odjemalec ne poslje nobene poti ali ukaza.
 */
export type StanjeNamestitve = "mirno" | "tece" | "uspeh" | "napaka";

export type StanjeGoogleRacuna = {
  gcloudNajden: boolean;
  namestljiv: boolean;
  namestitev: { faza: StanjeNamestitve; sporocilo: string | null };
  prijavljen: boolean;
  prijava: StanjePrijave;
  klicTece: boolean;
  /** Naloga 71: ali prijava (Linina ali privzeta ADC) res deluje; potekla = en gumb za novo prijavo. */
  zdravje: ZdravjePrijave;
  /** Preverba po uspesni prijavi: tece -> deluje (»Prijava deluje«) ali napaka. */
  preverba: StanjePreverbe;
};

export type StanjePreverbe = "mirno" | "tece" | "deluje" | "napaka";

let namestitev: { faza: StanjeNamestitve; sporocilo: string | null } = { faza: "mirno", sporocilo: null };
let uspehPrijaveObdelan = true;
let preverba: StanjePreverbe = "mirno";
/** Vsaka nova prijava poveca rod: pozen izid stare preverbe ne prepise novejsega stanja. */
let rodPreverbe = 0;

function prijavaPoUspehu(root: string): StanjePrijave {
  const p = stanjePrijave();
  // Po uspesni prijavi se mora zeton pridobiti znova z novo datoteko (enkrat); nato Lina sama preveri, da prijava deluje.
  if (p.faza === "uspeh" && !uspehPrijaveObdelan) {
    uspehPrijaveObdelan = true;
    pozabiZeton();
    obnoviOsvezevanjePoMenjavi();
    const gcloud = poisciGcloud(mapaOrodja(root));
    preverba = gcloud ? "tece" : "napaka";
    const rod = ++rodPreverbe;
    if (gcloud) {
      void preveriPrijavo(gcloud, mapaPrijave(root)).then((ok) => {
        if (rod !== rodPreverbe) return;
        preverba = ok ? "deluje" : "napaka";
        if (!ok) return;
        zabeleziZdravjePrijave("deluje");
        pozabiZeton();
      });
    }
  }
  if (p.faza === "caka" && preverba !== "mirno") {
    rodPreverbe += 1;
    preverba = "mirno";
  }
  if (p.faza === "caka") uspehPrijaveObdelan = false;
  return p;
}

/** Brez omrezja ostane stanje »neznano«: novi poskus najprej cez minuto, da zahteva za stanje ne caka vsakic (slepi pregled 4). */
const ODMOR_PREVERBE_MS = 60_000;
let zadnjiPoskus = 0;

/**
 * Ena preverba, dokler stanje ni znano, in samo ce obstaja Linina LASTNA prijava. Privzeto ADC drugih orodij oceni sele pravi klic
 * Vertex (slepi pregled 3: uporabnik brez Vertexa ne dobi obvestila zaradi stare prijave drugega orodja). Potekle prijave ne
 * preverjamo znova (kot pregled A5): spremeni jo nova prijava ali prvi uspesen klic Vertex.
 */
async function preveriZdravje(root: string): Promise<void> {
  if (zdravjePrijave() !== "neznano" || Date.now() - zadnjiPoskus < ODMOR_PREVERBE_MS) return;
  if (!existsSync(potAdc(mapaPrijave(root)))) return;
  zadnjiPoskus = Date.now();
  // vertexAccessToken zabelezi zdravje sam (deluje, manjka, potekla); omrezna napaka ni potekla prijava.
  await vertexAccessToken().then(
    () => undefined,
    () => undefined,
  );
}

export async function stanjeGoogleRacuna(token: string | null, dir?: string): Promise<StanjeGoogleRacuna> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const prijava = prijavaPoUspehu(root);
  if (prijava.faza !== "caka") await preveriZdravje(root);
  // »Prijava deluje« velja, dokler je zadnji znani izid prijave uspeh (slepi pregled 1: kasnejsi potek se mora pokazati).
  if (preverba === "deluje" && zdravjePrijave() !== "deluje") preverba = "mirno";
  return {
    gcloudNajden: poisciGcloud(mapaOrodja(root)) !== null,
    namestljiv: arhivZaPlatformo() !== null,
    namestitev: { ...namestitev },
    prijavljen: existsSync(potAdc(mapaPrijave(root))),
    prijava,
    klicTece: klicTece(root),
    zdravje: zdravjePrijave(),
    preverba,
  };
}

/** Namestitev SAMO ob izrecnem dovoljenju uporabnika (soglasje === true); ena naenkrat. */
export async function namestiGcloudPoDovoljenju(soglasje: unknown, token: string | null, dir?: string): Promise<StanjeGoogleRacuna> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (soglasje !== true) throw new Error("Namestitev zahteva dovoljenje uporabnika.");
  if (namestitev.faza !== "tece" && poisciGcloud(mapaOrodja(root)) === null) {
    namestitev = { faza: "tece", sporocilo: null };
    const izid = await namestiGcloud(mapaOrodja(root));
    namestitev = izid.uspeh ? { faza: "uspeh", sporocilo: null } : { faza: "napaka", sporocilo: izid.sporocilo };
  }
  return stanjeGoogleRacuna(token, dir);
}

export async function zacniGooglePrijavo(token: string | null, dir?: string): Promise<StanjeGoogleRacuna> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (klicTece(root)) throw new Error("Med klicem računa ni mogoče menjati.");
  const gcloud = poisciGcloud(mapaOrodja(root));
  if (gcloud) {
    mkdirSync(mapaPrijave(root), { recursive: true, mode: 0o700 });
    uspehPrijaveObdelan = false;
    zacniPrijavo(gcloud, mapaPrijave(root));
  }
  return stanjeGoogleRacuna(token, dir);
}

/** Verifikacijska koda, ko gcloud brez brskalnika zahteva kodo (15. 11. 2026). Koda gre samo na stdin procesa; nikjer se ne zapise. */
export async function vnesiKodoGooglePrijave(koda: unknown, token: string | null, dir?: string): Promise<StanjeGoogleRacuna> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  vnesiKodoPrijave(koda);
  return stanjeGoogleRacuna(token, dir);
}

export async function preklicGooglePrijave(token: string | null, dir?: string): Promise<StanjeGoogleRacuna> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  preklicPrijave();
  return stanjeGoogleRacuna(token, dir);
}

export async function projektiGoogle(token: string | null, dir?: string): Promise<ProjektGoogle[]> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const gcloud = poisciGcloud(mapaOrodja(root));
  if (!gcloud || !existsSync(potAdc(mapaPrijave(root)))) return [];
  // 22. 11. 2026: REST z zetonom ADC (projekti in obracun, kot telefon); gcloud projects list po prijavi ADC vrne prazno.
  const rest = await vertexAccessToken()
    .then((zeton) => preberiProjekteRest(zeton, (url, init) => httpsFetch(url, init)))
    .catch(() => [] as ProjektGoogle[]);
  if (rest.length) return rest;
  return (await preberiProjekte(gcloud, mapaPrijave(root))).map((p) => ({ ...p, obracun: null }));
}

/** Pozabi Googlov racun (preklic, brisanje Line mape, zeton iz pomnilnika). Med klicem ne. */
export async function pozabiGoogleRacun(token: string | null, dir?: string): Promise<StanjeGoogleRacuna> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (klicTece(root)) throw new Error("Med klicem računa ni mogoče menjati.");
  // lastnik 7. 12. 2026: odjava na eni napravi odjavi usklajeno prijavo povsod - izrecna odjava naredi grob zapisa v uskladitvi
  // (prazno mesto samo po sebi ni grob). Neuspeh zapisa groba odjave na racunalniku ne ustavi, lastnik pa ga izve.
  const kljuci = await import("./kljuci-mozganov.server.ts");
  const brezGroba = await kljuci.odjaviVertex(root).then(() => false, () => true);
  // klic, ki se je zacel med zapisom groba: prijava ostane do konca klica, cakajoco odjavo izvede naslednji korak uskladitve
  if (klicTece(root)) throw new Error("Med klicem računa ni mogoče menjati.");
  await pozabiInPonastavi(root);
  // korak po brisanju zakljuci cakajoco odjavo (mesto je prazno), da je naslednja prijava spet nov zapis
  await kljuci.pregledKljucev(root).catch(() => undefined);
  if (brezGroba) throw new Error("Na tem računalniku ste odjavljeni, drugim napravam pa odjave ni bilo mogoče sporočiti.");
  return stanjeGoogleRacuna(token, dir);
}

async function pozabiInPonastavi(root: string): Promise<void> {
  await pozabiGoogle(poisciGcloud(mapaOrodja(root)), mapaPrijave(root), pozabiZeton);
  // Po pozabi stanje prijave ni vec znano (privzeta ADC se preveri znova).
  zabeleziZdravjePrijave("neznano");
  zadnjiPoskus = 0;
  // Pozna preverba prijave, ki je tekla med pozabo, stanja ne prepise (slepi pregled 2).
  rodPreverbe += 1;
  preverba = "mirno";
}

/** Odjava brez lastnikove seje: oddaljen grob v uskladitvi kljucev ali »Odstrani« v seznamu kljucev. false = tece klic, nic ni storjeno. */
export async function pozabiGoogleIzUskladitve(root: string): Promise<boolean> {
  if (klicTece(root)) return false;
  await pozabiInPonastavi(root);
  return true;
}
