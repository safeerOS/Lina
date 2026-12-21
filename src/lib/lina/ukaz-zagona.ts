/** Ukaz za zagon naloge; brez uvozov, ker ga bere tudi vmesnik (projekt.ts uvaža node:crypto). */

export const NAJVEC_CILJ_PROJEKTA = 4000;

export const POTRDITEV_RE =
  /^(?:da|ja|potrdi|potrjujem|izvedi|za[cč]ni|nadaljuj|v redu|ok|okej|yes|lahko|kar daj|ne|nikar|prekli[cč]i|odpovej|preklicujem|no)[\s.!]*$/iu;

const PREDPONA_ZAGONA = "(?:(?:za[zž]eni|run)\\s+nalog\\w*|nov[ao]\\s+nalog\\w*|(?:new|run)\\s+task)\\s*:\\s*";
/** Izrecen ukaz za zagon ali novo nalogo (en vir za razvrstitev, cilj in izhod iz tekočega projekta). */
export const UKAZ_ZAGON_NALOGE_RE = new RegExp(`^\\s*${PREDPONA_ZAGONA}\\S`, "iu");
const PREDPONA_ZAGONA_RE = new RegExp(`^${PREDPONA_ZAGONA}`, "iu");

/** Cilj iz ukaza »zazeni nalogo: cilj« (sicer besedilo kot je). */
export function ciljIzUkazaZagona(besedilo: string): string {
  return besedilo.trim().replace(PREDPONA_ZAGONA_RE, "");
}
