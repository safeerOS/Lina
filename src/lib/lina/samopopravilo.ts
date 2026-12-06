/**
 * Samodejna odprava zastoja (lastnik 6. 12. 2026: »če se delo ustavi, Lina popravi vzrok, če ga lahko, in nadaljuje«).
 * Čista odločitev: ali se ustavljen projekt nadaljuje brez lastnika. Odloča PRAVI razlog konca naloge (ne združeni razlog
 * projekta) po izrecnem seznamu dovoljenih vzrokov; vse drugo in vse neznano čaka lastnika. Samodejno nadaljevanje teče
 * z isto potrjeno listino, največ NAJVEC_SAMODEJNIH_NADALJEVANJ-krat zapored. Odobritve orodij se NE prenesejo: nova naloga
 * za prvo tvegano orodje spet vpraša lastnika (nova() začne brez odobrenaNaloga) in tako mora ostati.
 */
export const NAJVEC_SAMODEJNIH_NADALJEVANJ = 2;

/** Vzrok, ki ga Lina lahko odpravi sama. */
export type VzrokZastoja = "prekinitev" | "napaka-modela" | "zanka" | "merila";
/** Zakaj Lina ne nadaljuje sama (lastnik to vidi ob vprašanju »Nadaljujem?«). */
export type ZakajNeSama = "ni-ustavljeno" | "listina" | "lastnik" | "izklopljeno" | "meja" | "varnost" | "okuzeno" | "program" | "izcrpano" | "neznano";
export type OdlocitevSamopopravila = { nadaljuj: true; vzrok: VzrokZastoja } | { nadaljuj: false; zakaj: ZakajNeSama };

const NE: Record<string, ZakajNeSama> = {
  preklic: "lastnik", // lastnik je nalogo ustavil sam
  izklopljeno: "izklopljeno",
  varnost: "varnost", // ponudnik je odgovor zavrnil: isti poskus ni popravek
  koraki: "meja", // meje varujejo porabo; samodejno nadaljevanje bi jih obšlo
  zetoni: "meja",
  cas: "meja",
  "dnevna-meja": "meja",
};
const DA: Record<string, VzrokZastoja> = {
  napaka: "napaka-modela", // klic modela ni uspel (omrežje, ponudnik)
  ponovitev: "zanka", // isto orodje ali ista napaka večkrat: zamenjati je treba pristop
  neuspeh: "merila", // merila po vseh poskusih niso izpolnjena
};

export function odlocitevSamopopravila(v: {
  /** projekt je v delu (izvajam ali preverjam), a nima žive naloge */
  zastal: boolean;
  faza: string;
  razlogProjekta: string | null;
  listinaPotrjena: boolean;
  samodejno: number;
  /** razlog konca zadnje naloge projekta; null, če naloge ni več (prekinitev) */
  razlogKonca: string | null;
  /** naloga je brala nezaupano vsebino: nova naloga bi začela brez tega varovala, zato odloči lastnik */
  okuzeno: boolean;
  zadnjiPadec: string | null;
}): OdlocitevSamopopravila {
  const ne = (zakaj: ZakajNeSama): OdlocitevSamopopravila => ({ nadaljuj: false, zakaj });
  if (!v.listinaPotrjena || v.razlogProjekta === "listina") return ne("listina");
  if (!v.zastal && v.faza !== "ni-narejeno") return ne("ni-ustavljeno");
  if (v.okuzeno) return ne("okuzeno");
  let vzrok: VzrokZastoja;
  if (v.razlogKonca === null) {
    // naloge ni več: prekinjeno delo se nadaljuje; končan projekt brez naloge pove samo združeni razlog, ki ga ne ugibamo
    if (v.zastal) vzrok = "prekinitev";
    else if (v.razlogProjekta === "ni-dokaza") vzrok = "merila";
    else return ne(v.razlogProjekta === "ustavil" ? "lastnik" : v.razlogProjekta === "meja" ? "meja" : "neznano");
  } else if (Object.hasOwn(NE, v.razlogKonca)) return ne(NE[v.razlogKonca]!);
  else if (Object.hasOwn(DA, v.razlogKonca)) vzrok = DA[v.razlogKonca]!;
  else return ne("neznano");
  // manjkajoč program bi bilo treba namestiti: to je lastnikova odločitev
  if (vzrok === "merila" && (v.zadnjiPadec ?? "").startsWith("[NI PROGRAMA]")) return ne("program");
  if (v.samodejno >= NAJVEC_SAMODEJNIH_NADALJEVANJ) return ne("izcrpano");
  return { nadaljuj: true, vzrok };
}

/** Navodilo delavcu ob samodejnem nadaljevanju: najprej vzrok, potem delo. */
export function navodiloSamopopravila(samodejno: number): string {
  return samodejno > 0
    ? `SAMODEJNO NADALJEVANJE (${samodejno}/${NAJVEC_SAMODEJNIH_NADALJEVANJ}): delo se je ustavilo. Najprej iz zadnjega dokaza in stanja delovne mape ugotovi VZROK ustavitve in ga odpravi; šele nato nadaljuj. Ne ponavljaj pristopa, ki je že padel. Česar znotraj listine ne moreš odpraviti, povej lastniku v enem stavku in se ustavi.`
    : "";
}
