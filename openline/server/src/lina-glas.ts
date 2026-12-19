/**
 * Glas Line za klice s telefona (16. 12. 2026). Lina (mati procesa) po stdin javi vrstico
 * {"tip":"glas","glas":true|false,"sprejema":true|false}: ali ima glas za klic (npr. brez Vertexa ga nima in bi klic dobil samo
 * opravicilo) in ali sploh sprejema klice (lastnik: linija zaprta, opozorilo, ure ali nacin = »Lina ne sprejema«, telefon zvoni
 * uporabniku). Brez javljanja (stara Lina) stanje ostane neznano in OpenLine ravna kot doslej. Brez polja sprejema = sprejema.
 * Sprememba gre telefonu kot {"type":"lina.glas","glas":...,"sprejema":...}.
 */
const NAJVEC_VRSTICE = 256;

export type StanjeLine = { glas: boolean; sprejema: boolean };

export function razberiVrsticoGlasu(vrstica: string): StanjeLine | undefined {
  if (!vrstica || vrstica.length > NAJVEC_VRSTICE) return undefined;
  try {
    const v = JSON.parse(vrstica) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const o = v as { tip?: unknown; glas?: unknown; sprejema?: unknown };
    if (o.tip !== "glas" || typeof o.glas !== "boolean") return undefined;
    if (o.sprejema !== undefined && typeof o.sprejema !== "boolean") return undefined;
    return { glas: o.glas, sprejema: o.sprejema ?? true };
  } catch {
    return undefined;
  }
}

export class LinaGlas {
  private stanje: StanjeLine | undefined;
  constructor(private readonly obSpremembi: (stanje: StanjeLine) => void) {}
  vrednost(): StanjeLine | undefined {
    return this.stanje;
  }
  nastavi(stanje: StanjeLine): void {
    if (this.stanje?.glas === stanje.glas && this.stanje.sprejema === stanje.sprejema) return;
    this.stanje = { glas: stanje.glas, sprejema: stanje.sprejema };
    this.obSpremembi(this.stanje);
  }
}

export const sporociloGlasu = (s: StanjeLine) => ({ type: "lina.glas", glas: s.glas, sprejema: s.sprejema });
