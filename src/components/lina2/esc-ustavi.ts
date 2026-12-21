/**
 * En Esc ustavi vse (pregled delte 3, 20. 12. 2026). Prej sta imela nadzor zanke zaslona (dok v glavi) in plosca pogovora vsak svoj
 * poslusalec tipke na oknu; prvi je dogodek oznacil (preventDefault), drugi ga je zato preskocil, kdo je prvi, pa je dolocil vrstni
 * red vezave (po menjavi strani dok). Zdaj je poslusalec EN, vrstni red je zapisan tukaj, vsak del se samo prijavi.
 * Esc, ki ga je ze obdelal kdo drug (dok zapre razsiritev, meni ⋯), Esc v dialogu in Esc med sestavljanjem znakov ne ustavi nicesar.
 * Komentarji brez sumnikov.
 */
export type KajUstavi = "zanka" | "pogovor";
/** Najprej delo na zaslonu (zanka korakov), nato pogovor: zanka poslusanja, posnetek ali prepis brez klika, odgovor in govor. */
export const RED_ESC: readonly KajUstavi[] = ["zanka", "pogovor"];
/** Ista zanka zaslona ima vec nadzorov hkrati (dok, plosca na Pogovoru, platno): ukaz »ustavi« gre strezniku enkrat. */
const ENKRAT: ReadonlySet<KajUstavi> = new Set(["zanka"]);
const prijave: Array<{ kaj: KajUstavi; ustavi: () => void }> = [];

export type TipkaEsc = { key: string; defaultPrevented: boolean; isComposing?: boolean; keyCode?: number; target?: unknown };

export function jeEscUstavi(e: TipkaEsc): boolean {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.keyCode === 229) return false;
  // Esc v dialogu zapre dialog (brskalnik ga zapre sele po poslusalcih, zato defaultPrevented tu ne zadostuje)
  const cilj = e.target as { closest?: (izbirnik: string) => unknown } | null | undefined;
  if (cilj?.closest?.("dialog, [role='dialog'], [aria-modal='true']")) return false;
  // gumb v dialogu je po kliku izginil: fokus je na body, Esc pa se vedno zapre dialog
  return !(typeof document !== "undefined" && document.querySelector("dialog:modal"));
}

/** Ustavi vse prijavljeno po RED_ESC; vrne, kaj je ustavil. Napaka enega ustavljalca ne zadrzi drugih. */
export function ustaviVseObEsc(e: TipkaEsc): KajUstavi[] {
  if (!jeEscUstavi(e)) return [];
  return RED_ESC.filter((kaj) => {
    const te = prijave.filter((p) => p.kaj === kaj);
    for (const p of ENKRAT.has(kaj) ? te.slice(0, 1) : te) {
      try {
        p.ustavi();
      } catch {
        /* ustavljanje drugih gre naprej */
      }
    }
    return te.length > 0;
  });
}

const naTipko = (e: KeyboardEvent) => void ustaviVseObEsc(e);

/** Prijava dela, ki ga Esc ustavi; vrne odjavo (za useEffect). Poslusalec na oknu obstaja, dokler je kdo prijavljen. */
export function obEscUstavi(kaj: KajUstavi, ustavi: () => void): () => void {
  const prijava = { kaj, ustavi };
  prijave.push(prijava);
  if (prijave.length === 1 && typeof window !== "undefined") window.addEventListener("keydown", naTipko);
  return () => {
    const i = prijave.indexOf(prijava);
    if (i >= 0) prijave.splice(i, 1);
    if (prijave.length === 0 && typeof window !== "undefined") window.removeEventListener("keydown", naTipko);
  };
}
