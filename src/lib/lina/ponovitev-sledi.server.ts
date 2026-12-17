/**
 * F6: ponovitev sledi dejanj (scripts/lina-replay.mts) SAMO na suho: posnete korake preveri proti TRENUTNIM vratom in pove, kateri bi
 * bili zdaj zavrnjeni ali drugacni. Nobenega orodja ne izvede (modul ne uvaza registra ali orodij). Sled nima argumentov, zato se
 * ponovijo samo vrata, ki ne potrebujejo vsebine: »Ustavi vse«, zaveza po imenu orodja, stikali zaslona in upravljanja, nacin
 * upravljanja. Linin zaslon (nacin »ozadje«) zivi samo v procesu Line, zato njegovega stanja tu ni mogoce preveriti. Vrata poti in vsebine (prepis, vzorci v argumentih) se ne ponovijo.
 * Komentarji brez sumnikov.
 */
import { lstat, readFile } from "node:fs/promises";
import { KODE_IZIDA, NACINI_SLEDI, ORODJA_OKNA, type NacinSledi, type VrsticaSledi } from "./sled-dejanj.server.ts";
import { RAZREDI_TVEGANJA } from "./orkestrator.ts";

/** Sled je nezaupana: meja velikosti datoteke in vrstice. */
export const NAJVEC_SLEDI_B = 64 * 1024 * 1024;
const NAJVEC_VRSTICE = 4096;

export type TrenutnaVrata = {
  ustavljenoVse: () => Promise<boolean>;
  /** Zaveza samo po imenu orodja (presodiSPotmi brez revizije). */
  zaveza: (orodje: string) => Promise<"dovoli" | "vprasaj" | "zavrni">;
  zaslonVklopljen: () => Promise<boolean>;
  upravljanjeVklopljeno: () => Promise<boolean>;
  nacin: () => Promise<NacinSledi>;
};

export type IzidKoraka = { vrstica: number; naloga: string; korak: number; orodje: string; razlog: string };
export type PorociloPonovitve = {
  korakov: number;
  neveljavnih: number;
  enakih: number;
  zavrnjeni: IzidKoraka[];
  spremenjeni: IzidKoraka[];
  omejitev: string;
};

/** Veljavne vrstice dejanj (utrip in pokvarjene vrstice se preskocijo; pokvarjene se stejejo). */
export function razcleniSled(besedilo: string): { koraki: Array<VrsticaSledi & { vrstica: number }>; neveljavnih: number } {
  const koraki: Array<VrsticaSledi & { vrstica: number }> = [];
  let neveljavnih = 0;
  besedilo.split("\n").forEach((v, i) => {
    if (!v.trim()) return;
    let x: Record<string, unknown>;
    try {
      if (v.length > NAJVEC_VRSTICE) throw new Error("dolga");
      x = JSON.parse(v) as Record<string, unknown>;
    } catch {
      neveljavnih++;
      return;
    }
    if (x?.vrsta === "utrip") return;
    const ok =
      x?.v === 1 &&
      typeof x.orodje === "string" && /^[a-z0-9_]{1,64}$/.test(x.orodje) &&
      typeof x.naloga === "string" && x.naloga.length <= 64 &&
      Number.isSafeInteger(x.korak) &&
      (RAZREDI_TVEGANJA as readonly unknown[]).includes(x.razred) &&
      (NACINI_SLEDI as readonly unknown[]).includes(x.nacin) &&
      (KODE_IZIDA as readonly unknown[]).includes(x.izid);
    if (!ok) {
      neveljavnih++;
      return;
    }
    koraki.push({ ...(x as unknown as VrsticaSledi), vrstica: i + 1 });
  });
  return { koraki, neveljavnih };
}

/** Na suho: za vsak korak prvi razlog zavrnitve (kot v orkestratorju in orodjih za okna) ali spremembe. */
export async function ponoviSled(koraki: ReadonlyArray<VrsticaSledi & { vrstica: number }>, vrata: TrenutnaVrata): Promise<Omit<PorociloPonovitve, "neveljavnih">> {
  const zavrnjeni: IzidKoraka[] = [];
  const spremenjeni: IzidKoraka[] = [];
  const ustavljeno = await vrata.ustavljenoVse();
  const zaslon = await vrata.zaslonVklopljen();
  const upravljanje = await vrata.upravljanjeVklopljeno();
  const nacin = await vrata.nacin();
  const zaveze = new Map<string, Promise<"dovoli" | "vprasaj" | "zavrni">>();
  for (const k of koraki) {
    const o = { vrstica: k.vrstica, naloga: k.naloga, korak: k.korak, orodje: k.orodje };
    const zavrni = (razlog: string) => zavrnjeni.push({ ...o, razlog });
    const spremeni = (razlog: string) => spremenjeni.push({ ...o, razlog });
    // orkestrator: bralna orodja ne gredo skozi vrata dejanj
    if (k.razred !== "branje") {
      if (ustavljeno) {
        zavrni("ustavi-vse");
        continue;
      }
      if (!zaveze.has(k.orodje)) zaveze.set(k.orodje, vrata.zaveza(k.orodje).catch(() => "zavrni" as const));
      const z = await zaveze.get(k.orodje)!;
      if (z === "zavrni") {
        zavrni("zaveza");
        continue;
      }
      if (z === "vprasaj" && !k.potrjeno) spremeni("zaveza: zdaj vprasa lastnika");
    }
    if (!ORODJA_OKNA.has(k.orodje)) continue;
    if (!zaslon) {
      zavrni("zaslon-izklopljen");
      continue;
    }
    if (k.razred !== "branje" && !upravljanje) {
      zavrni("upravljanje-izklopljeno");
      continue;
    }
    if (nacin !== k.nacin) {
      // dry-run dejanja v oknu ne izvede (samo opise); ozadje ga izvede samo na Lininem zaslonu
      const dodatek = nacin === "ozadje" ? ": samo z vklopljenim Lininim zaslonom" : nacin === "dry-run" && k.razred !== "branje" ? ": ne bi izvedlo" : "";
      spremeni(`nacin ${k.nacin} -> ${nacin}${dodatek}`);
    }
  }
  return {
    korakov: koraki.length,
    enakih: koraki.length - new Set([...zavrnjeni, ...spremenjeni].map((x) => x.vrstica)).size,
    zavrnjeni,
    spremenjeni,
    omejitev: "Sled nima argumentov: vrata poti in vsebine (prepis, vzorci v argumentih) niso ponovljena; stanje Lininega zaslona (nacin ozadje) ni znano.",
  };
}

/** Prebere sled (navadna datoteka, do NAJVEC_SLEDI_B) in jo ponovi na suho. */
export async function ponoviDatoteko(pot: string, vrata: TrenutnaVrata): Promise<PorociloPonovitve> {
  const st = await lstat(pot);
  if (!st.isFile()) throw new Error("Sled ni navadna datoteka.");
  if (st.size > NAJVEC_SLEDI_B) throw new Error("Sled je prevelika.");
  const { koraki, neveljavnih } = razcleniSled(await readFile(pot, "utf8"));
  return { ...(await ponoviSled(koraki, vrata)), neveljavnih };
}

/** Prava trenutna vrata za mapo podatkov (vse samo branje: brez revizije, brez izvedbe). */
export async function trenutnaVrata(root: string): Promise<TrenutnaVrata> {
  const [v, u, z] = await Promise.all([
    import("./vrata-dejanj.server.ts"),
    import("./upravljanje-zaslona.server.ts"),
    import("./zaslon-naprave.server.ts"),
  ]);
  return {
    ustavljenoVse: () => v.ustavljenoVse(root),
    zaveza: async (orodje) => (await v.presodiSPotmi(root, orodje)).odlocitev,
    zaslonVklopljen: () => z.jeZaslonVklopljen(root),
    upravljanjeVklopljeno: () => u.jeUpravljanjeVklopljeno(root),
    nacin: () => u.nacinUpravljanja(root),
  };
}
