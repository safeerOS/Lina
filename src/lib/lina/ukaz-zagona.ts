/** Ukaz za zagon naloge; brez uvozov, ker ga bere tudi vmesnik (projekt.ts uvaža node:crypto). */

export const NAJVEC_CILJ_PROJEKTA = 4000;

export const POTRDITEV_RE =
  /^(?:da|ja|potrdi|potrjujem|izvedi|za[cč]ni|nadaljuj|v redu|ok|okej|yes|lahko|kar daj|ne|nikar|prekli[cč]i|odpovej|preklicujem|no)[\s.!]*$/iu;

const ENKRAT = "(?:za[zž]eni|izvedi|run)\\s+(?:nalog\\w*\\s+|task\\s+)?(?:samo\\s+|just\\s+)?(?:enkrat|once)";
/** »zaženi enkrat: ...«: lastnik izrecno hoce en sam zagon, tudi ce stavek omenja ponavljanje (namig iz vprasanja o urniku rutine). */
export const UKAZ_ENKRAT_RE = new RegExp(`^\\s*${ENKRAT}\\s*:\\s*\\S`, "iu");
const PREDPONA_ZAGONA = `(?:(?:za[zž]eni|run)\\s+nalog\\w*|nov[ao]\\s+nalog\\w*|(?:new|run)\\s+task|${ENKRAT})\\s*:\\s*`;
/** Izrecen ukaz za zagon ali novo nalogo (en vir za razvrstitev, cilj in izhod iz tekočega projekta). */
export const UKAZ_ZAGON_NALOGE_RE = new RegExp(`^\\s*${PREDPONA_ZAGONA}\\S`, "iu");
const PREDPONA_ZAGONA_RE = new RegExp(`^${PREDPONA_ZAGONA}`, "iu");

/** Cilj iz ukaza »zazeni nalogo: cilj« (sicer besedilo kot je). */
export function ciljIzUkazaZagona(besedilo: string): string {
  return besedilo.trim().replace(PREDPONA_ZAGONA_RE, "");
}
