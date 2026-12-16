/**
 * Glas Line za klice s telefona (16. 12. 2026). Lina (mati procesa) po stdin javi vrstico {"tip":"glas","glas":true|false}:
 * ali ima glas za klic (npr. brez Vertexa ga nima in bi klic dobil samo opravicilo). Brez javljanja (stara Lina) vrednost ostane
 * neznana in OpenLine ravna kot doslej. Sprememba gre telefonu kot {"type":"lina.glas","glas":...}.
 */
const NAJVEC_VRSTICE = 256;

export function razberiVrsticoGlasu(vrstica: string): boolean | undefined {
  if (!vrstica || vrstica.length > NAJVEC_VRSTICE) return undefined;
  try {
    const v = JSON.parse(vrstica) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const o = v as { tip?: unknown; glas?: unknown };
    return o.tip === "glas" && typeof o.glas === "boolean" ? o.glas : undefined;
  } catch {
    return undefined;
  }
}

export class LinaGlas {
  private glas: boolean | undefined;
  constructor(private readonly obSpremembi: (glas: boolean) => void) {}
  vrednost(): boolean | undefined {
    return this.glas;
  }
  nastavi(glas: boolean): void {
    if (this.glas === glas) return;
    this.glas = glas;
    this.obSpremembi(glas);
  }
}

export const sporociloGlasu = (glas: boolean) => ({ type: "lina.glas", glas });
