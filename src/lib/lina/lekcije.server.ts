/**
 * Sprozilne YAML+Markdown lekcije z zaklenjenimi zaupanimi koreni (po vzorcu gptme/lessons, MIT).
 * - Koreni se zaklenejo ob ustvarjanju pred branjem projektnega .env.
 * - Preprecuje preckanje poti (.., simbolne povezave ven iz korena) in podtikanje lekcij iz delovne mape.
 * - Vsebina vsake lekcije gre skozi obstojeco zaznavo vbrizga (vbrizg.ts).
 */
import { existsSync, realpathSync } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { brezVbrizga, normalizirajBesedilo, zaznajVbrizg } from "./vbrizg.ts";

export const LEKCIJA_NAJVEC_BAJTOV = 64 * 1024;
export const LEKCIJE_NAJVEC_DATOTEK = 200;
export const LEKCIJE_NAJVEC_GLOBINA = 5;
export const LEKCIJE_PRIVZETI_PRORACUN = 4000;
export const LEKCIJE_PRIVZETO_STEVILO = 5;

export type Lekcija = {
  id: string;
  pot: string;
  koren: string;
  naslov: string;
  sprozilci: string[];
  orodja: string[];
  prioriteta: number;
  veljavnost: string | null;
  vsebina: string;
  nezaupano: boolean;
  vzorciVbrizga: string[];
};

export type PreverbaPotiLekcije =
  | { ok: true; resnicnaPot: string; koren: string }
  | { ok: false; razlog: string };

export type PoizvedbaLekcij = {
  sporocilo: string;
  orodja?: readonly string[];
  najvecZnakov?: number;
  najvecLekcij?: number;
  zdaj?: Date;
};

export type IzidUjemanjaLekcij = {
  izbrane: Lekcija[];
  besedilo: string;
  znakov: number;
};

function ocistiVrednostYaml(v: string): string {
  const s = v.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function razcleniVrsticniSeznam(surovo: string): string[] {
  const s = surovo.trim();
  if (!s.startsWith("[") || !s.endsWith("]")) {
    const enojna = ocistiVrednostYaml(s);
    return enojna ? [enojna] : [];
  }
  const notr = s.slice(1, -1).trim();
  if (!notr) return [];
  return notr
    .split(",")
    .map((x) => ocistiVrednostYaml(x))
    .filter(Boolean);
}

/**
 * Razcleni YAML frontmatter in Markdown telo lekcije.
 * Podpira polja: naslov, sprozilci, kljucne_besede, orodja, prioriteta, veljavnost.
 */
export function razcleniLekcijo(surovo: string, pot = "", koren = ""): Lekcija | null {
  if (typeof surovo !== "string" || !surovo.trim()) return null;
  const norm = surovo.replace(/\r\n?/g, "\n");
  const ujemanje = norm.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!ujemanje) return null;

  const glava = ujemanje[1];
  const telo = ujemanje[2].trim();
  if (!telo) return null;

  let naslov = "";
  const sprozilci: string[] = [];
  const orodja: string[] = [];
  let prioriteta = 0;
  let veljavnost: string | null = null;
  let trenutniSeznam: "sprozilci" | "orodja" | null = null;

  for (const vrstica of glava.split("\n")) {
    const cista = vrstica.trim();
    if (!cista || cista.startsWith("#")) continue;

    const postavka = cista.match(/^-\s+(.+)$/);
    if (postavka && trenutniSeznam) {
      const val = ocistiVrednostYaml(postavka[1]);
      if (val) {
        if (trenutniSeznam === "sprozilci") sprozilci.push(val);
        else orodja.push(val);
      }
      continue;
    }

    const par = cista.match(/^([a-zA-Z0-9_]+)\s*:\s*(.*)$/);
    if (!par) {
      trenutniSeznam = null;
      continue;
    }
    const kljuc = par[1].toLowerCase();
    const vrednost = par[2].trim();
    trenutniSeznam = null;

    if (kljuc === "naslov" || kljuc === "title") {
      naslov = ocistiVrednostYaml(vrednost);
    } else if (kljuc === "sprozilci" || kljuc === "kljucne_besede" || kljuc === "keywords") {
      if (!vrednost) trenutniSeznam = "sprozilci";
      else sprozilci.push(...razcleniVrsticniSeznam(vrednost));
    } else if (kljuc === "orodja" || kljuc === "tools") {
      if (!vrednost) trenutniSeznam = "orodja";
      else orodja.push(...razcleniVrsticniSeznam(vrednost));
    } else if (kljuc === "prioriteta" || kljuc === "priority") {
      const n = Number(ocistiVrednostYaml(vrednost));
      if (Number.isFinite(n)) prioriteta = Math.max(-100, Math.min(100, Math.trunc(n)));
    } else if (kljuc === "veljavnost" || kljuc === "expires") {
      const d = ocistiVrednostYaml(vrednost);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) veljavnost = d;
    }
  }

  if (!naslov) {
    const h1 = telo.match(/^#\s+(.+)$/m);
    naslov = h1 ? h1[1].trim() : path.basename(pot || "lekcija", ".md");
  }

  const vbrizgCelota = zaznajVbrizg(`${naslov}\n${telo}`);
  const ocisceno = brezVbrizga(telo);
  const vzorci = Array.from(new Set([...vbrizgCelota.vzorci, ...ocisceno.vzorci]));
  const nezaupano = vbrizgCelota.nezaupano || vzorci.length > 0;

  const id = pot ? path.relative(koren || path.dirname(pot), pot).replace(/\\/g, "/") : naslov;
  return {
    id,
    pot,
    koren,
    naslov,
    sprozilci: Array.from(new Set(sprozilci.map((s) => s.trim()).filter(Boolean))),
    orodja: Array.from(new Set(orodja.map((o) => o.trim().toLowerCase()).filter(Boolean))),
    prioriteta,
    veljavnost,
    vsebina: ocisceno.besedilo.trim(),
    nezaupano,
    vzorciVbrizga: vzorci,
  };
}

function jeZnotrajMape(koren: string, cilj: string): boolean {
  const rel = path.relative(koren, cilj);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function kanonicnaPotSync(p: string): string {
  const abs = path.resolve(p);
  try {
    return existsSync(abs) ? realpathSync(abs) : abs;
  } catch {
    return abs;
  }
}

export type MoznostiKorenovLekcij = {
  /** Izkljucno zaupane mape lekcij, zaklenjene ob zagonu. */
  zaupaniKoreni: readonly string[];
  /** Nezaupana delovna mapa projekta: koreni ali datoteke znotraj nje se zavrnejo. */
  delovnaMapa?: string;
};

/**
 * Zaklenjeni vecplastni koreni lekcij.
 * Koreni se zamrznejo ob ustvarjanju in ignorirajo poznejse spremembe okolja (.env).
 */
export class ZaklenjeniKoreniLekcij {
  private readonly koreni: readonly string[];
  private readonly delovnaMapa: string | null;
  private readonly zaklenjeno = true;

  constructor(moznosti: MoznostiKorenovLekcij) {
    this.delovnaMapa = moznosti.delovnaMapa ? kanonicnaPotSync(moznosti.delovnaMapa) : null;
    const sprejeti: string[] = [];
    for (const raw of moznosti.zaupaniKoreni) {
      if (typeof raw !== "string" || !raw.trim() || raw.includes("\0")) continue;
      const kan = kanonicnaPotSync(raw);
      if (this.delovnaMapa && jeZnotrajMape(this.delovnaMapa, kan)) {
        // Nezaupana delovna mapa projekta nikoli ne sme postati zaupan koren lekcij.
        continue;
      }
      if (!sprejeti.includes(kan)) sprejeti.push(kan);
    }
    this.koreni = Object.freeze(sprejeti);
  }

  jeZaklenjeno(): boolean {
    return this.zaklenjeno;
  }

  zaupaniKoreni(): readonly string[] {
    return this.koreni;
  }

  /** Preveri, da pot ne precka meje zaupanega korena (vkljucno s simbolnimi povezavami) in ni v delovni mapi. */
  async preveriPotVKorenu(pot: string): Promise<PreverbaPotiLekcije> {
    if (typeof pot !== "string" || !pot.trim() || pot.includes("\0")) {
      return { ok: false, razlog: "Neveljavna pot lekcije." };
    }
    const osnovnoIme = path.basename(pot).toLowerCase();
    if (osnovnoIme === ".env" || osnovnoIme.startsWith(".env.")) {
      return { ok: false, razlog: "Datoteke .env niso dovoljene kot lekcije." };
    }
    const abs = path.resolve(pot);
    let resnicna: string;
    try {
      resnicna = await realpath(abs);
    } catch {
      return { ok: false, razlog: "Datoteka lekcije ne obstaja ali ni berljiva." };
    }
    if (this.delovnaMapa && jeZnotrajMape(this.delovnaMapa, resnicna)) {
      return { ok: false, razlog: "Lekcija iz nezaupane delovne mape projekta je zavrnjena." };
    }
    for (const koren of this.koreni) {
      if (jeZnotrajMape(koren, resnicna)) {
        return { ok: true, resnicnaPot: resnicna, koren };
      }
    }
    return { ok: false, razlog: "Pot lekcije lezi izven zaklenjenih zaupanih korenov." };
  }

  /** Nalozi vse veljavne .md lekcije iz zaklenjenih zaupanih korenov. */
  async naloziLekcije(): Promise<Lekcija[]> {
    const izid: Lekcija[] = [];
    const videni = new Set<string>();

    const obisci = async (mapa: string, koren: string, globina: number): Promise<void> => {
      if (globina > LEKCIJE_NAJVEC_GLOBINA || izid.length >= LEKCIJE_NAJVEC_DATOTEK) return;
      let vnosi;
      try {
        vnosi = await readdir(mapa, { withFileTypes: true });
      } catch {
        return;
      }
      vnosi.sort((a, b) => a.name.localeCompare(b.name));
      for (const vnos of vnosi) {
        if (izid.length >= LEKCIJE_NAJVEC_DATOTEK) break;
        if (vnos.name.startsWith(".")) continue;
        const polna = path.join(mapa, vnos.name);
        if (vnos.isDirectory()) {
          const pre = await this.preveriPotVKorenu(polna);
          if (pre.ok && pre.koren === koren) {
            await obisci(pre.resnicnaPot, koren, globina + 1);
          }
        } else if (vnos.name.toLowerCase().endsWith(".md")) {
          const pre = await this.preveriPotVKorenu(polna);
          if (!pre.ok || pre.koren !== koren || videni.has(pre.resnicnaPot)) continue;
          const info = await stat(pre.resnicnaPot).catch(() => null);
          if (!info || !info.isFile() || info.size > LEKCIJA_NAJVEC_BAJTOV) continue;
          videni.add(pre.resnicnaPot);
          const surovo = await readFile(pre.resnicnaPot, "utf8").catch(() => "");
          const lekcija = razcleniLekcijo(surovo, pre.resnicnaPot, koren);
          if (lekcija) izid.push(lekcija);
        }
      }
    };

    for (const koren of this.koreni) {
      await obisci(koren, koren, 0);
    }
    return izid;
  }
}

function jePotekla(veljavnost: string | null, zdaj: Date): boolean {
  if (!veljavnost) return false;
  const danes = zdaj.toISOString().slice(0, 10);
  return veljavnost < danes;
}

/**
 * Izbere najustreznejse lekcije glede na uporabnikovo sporocilo in uporabljena orodja,
 * z upostevanjem proracuna znakov in izkljucitvijo poteklih ali nezaupanih lekcij.
 */
export function ujemiLekcije(lekcije: readonly Lekcija[], poizvedba: PoizvedbaLekcij): IzidUjemanjaLekcij {
  const zdaj = poizvedba.zdaj ?? new Date();
  const najvecZnakov = Math.max(0, Math.floor(poizvedba.najvecZnakov ?? LEKCIJE_PRIVZETI_PRORACUN));
  const najvecLekcij = Math.max(0, Math.floor(poizvedba.najvecLekcij ?? LEKCIJE_PRIVZETO_STEVILO));
  const normSporocilo = normalizirajBesedilo(poizvedba.sporocilo ?? "");
  const orodjaMnozica = new Set((poizvedba.orodja ?? []).map((o) => o.trim().toLowerCase()).filter(Boolean));

  const ocenjene: { lekcija: Lekcija; tocke: number }[] = [];
  for (const lekcija of lekcije) {
    if (lekcija.nezaupano) continue;
    if (jePotekla(lekcija.veljavnost, zdaj)) continue;
    if (!lekcija.vsebina) continue;

    let tocke = 0;
    for (const s of lekcija.sprozilci) {
      const ns = normalizirajBesedilo(s);
      if (ns && normSporocilo.includes(ns)) {
        tocke += 10;
      }
    }
    for (const o of lekcija.orodja) {
      if (orodjaMnozica.has(o)) {
        tocke += 15;
      }
    }
    if (tocke > 0) {
      ocenjene.push({ lekcija, tocke: tocke + lekcija.prioriteta });
    }
  }

  ocenjene.sort((a, b) => b.tocke - a.tocke || a.lekcija.id.localeCompare(b.lekcija.id));

  const izbrane: Lekcija[] = [];
  const deli: string[] = [];
  let skupajZnakov = 0;

  for (const { lekcija } of ocenjene) {
    if (izbrane.length >= najvecLekcij) break;
    const blok = `### ${lekcija.naslov}\n${lekcija.vsebina}`;
    const dodatek = deli.length > 0 ? blok.length + 2 : blok.length;
    if (skupajZnakov + dodatek > najvecZnakov) {
      const preostalo = najvecZnakov - skupajZnakov - (deli.length > 0 ? 2 : 0);
      if (preostalo >= 60 && izbrane.length === 0) {
        const skrajsan = `${blok.slice(0, preostalo - 1)}…`;
        deli.push(skrajsan);
        skupajZnakov += skrajsan.length;
        izbrane.push(lekcija);
      }
      break;
    }
    deli.push(blok);
    skupajZnakov += dodatek;
    izbrane.push(lekcija);
  }

  const besedilo = deli.join("\n\n");
  return { izbrane, besedilo, znakov: besedilo.length };
}
