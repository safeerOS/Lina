/** Vidno stanje Line (0.2.46, lastnik: »kar naročiš, naredim in pokažem dokaz«): eno stanje na pogled. */
export type StanjeLine = "nedosegljiva" | "poslusam" | "prepisujem" | "govorim" | "razmisljam" | "izvajam" | "pripravljena";

export function stanjeLine(s: { nedosegljiva: boolean; poslusam: boolean; prepisujem: boolean; govori: boolean; caka: boolean; izvaja: boolean }): StanjeLine {
  if (s.nedosegljiva) return "nedosegljiva";
  if (s.poslusam) return "poslusam";
  if (s.prepisujem) return "prepisujem";
  if (s.govori) return "govorim";
  if (s.caka) return "razmisljam";
  if (s.izvaja) return "izvajam";
  return "pripravljena";
}

/** Vrstica napredka tekocega dela (vrsticeNapredka), ne koncane naloge. */
export function jeDelo(vrstice: ReadonlyArray<string>): boolean {
  return vrstice.some((v) => /^(delam|preverjam|working|checking):/.test(v));
}

/** Prekinjanje z govorom: uporabnik mora govoriti neprekinjeno `pragMs`, da odmev ali klik Line ne prekine. Sproži enkrat. */
export class PrekinitevGovora {
  private od = -1;
  private sprozeno = false;
  private readonly pragMs: number;
  constructor(pragMs: number) { this.pragMs = pragMs; }
  okvir(govor: boolean, zdaj: number): boolean {
    if (!govor) { this.od = -1; return false; }
    if (this.od < 0) this.od = zdaj;
    if (!this.sprozeno && zdaj - this.od >= this.pragMs) { this.sprozeno = true; return true; }
    return false;
  }
}
