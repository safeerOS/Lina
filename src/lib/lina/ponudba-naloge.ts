/**
 * A1 (pregled svetovalca, člen 1: nobena naloga tiho zavržena): ko Lina sporočilo obravnava kot pogovor, a kaže na delo, doda ponudbo
 * »zazeni nalogo: cilj« (nikoli samodejen zagon). Ista funkcija razbere ukaz za gumb v spletnem pogovoru in je zgled za telefon.
 */
export function ukazIzPonudbeNaloge(besedilo: string): string | null {
  const b = besedilo.normalize("NFC");
  const m = /[»"]\s*(zazeni nalogo:\s*[^«"\n]{3,400}?)\s*[«"]\s*\)?\s*$/i.exec(b) ?? /[»"]\s*(run task:\s*[^«"\n]{3,400}?)\s*[«"]\s*\)?\s*$/i.exec(b);
  return m ? m[1]!.trim() : null;
}

type ProjektZaNapredek = { cilj: string; faza: string; merila: ReadonlyArray<{ stanje: string; besedilo?: string }>; posodobljeno?: string };

/** Koliko casa koncana naloga ostane v pogovoru z dokazom (0.2.46: »pokažem dokaz«). */
const KONCANO_VIDNO_MS = 10 * 60_000;

/**
 * Vrstice »Lina dela« za projekte, ki zdaj tečejo: merila z dokazom / vsa merila (brez ugibanja odstotka).
 * Z `zdaj` tudi nedavno končane (do 10 min): kaj je narejeno in katera merila so dokazana.
 */
export function vrsticeNapredka(projekti: ReadonlyArray<ProjektZaNapredek>, en: boolean, zdaj?: number): string[] {
  // tekoce delo najprej, da ga rez (5 vrstic) ne izrine s koncanimi
  const tece = (p: ProjektZaNapredek) => p.faza === "izvajam" || p.faza === "preverjam";
  return [...projekti.filter(tece), ...projekti.filter((p) => !tece(p))].flatMap((p) => {
    const skupaj = p.merila.length;
    const dokazana = p.merila.filter((m) => m.stanje === "dokazano");
    const cilj = p.cilj.replace(/\s+/g, " ").trim().slice(0, 80);
    if (p.faza === "izvajam" || p.faza === "preverjam") {
      const kaj = p.faza === "preverjam" ? (en ? "checking" : "preverjam") : (en ? "working" : "delam");
      const merila = skupaj ? (en ? ` · criteria ${dokazana.length}/${skupaj}` : ` · merila ${dokazana.length}/${skupaj}`) : "";
      return [`${kaj}: ${cilj}${merila}`];
    }
    const nedavno = zdaj !== undefined && p.posodobljeno !== undefined && zdaj - Date.parse(p.posodobljeno) <= KONCANO_VIDNO_MS;
    if (!nedavno) return [];
    if (p.faza === "narejeno") {
      if (!dokazana.length) return [en ? `done: ${cilj} · no machine proof` : `narejeno: ${cilj} · brez strojnega dokaza`];
      const opis = dokazana.slice(0, 2).map((m) => (m.besedilo ?? "").replace(/\s+/g, " ").trim().slice(0, 60)).filter(Boolean).join("; ");
      const kaj = en ? `done: ${cilj} · proof: criteria ${dokazana.length}/${skupaj}` : `narejeno: ${cilj} · dokaz: merila ${dokazana.length}/${skupaj}`;
      return [opis ? `${kaj} (${opis})` : kaj];
    }
    if (p.faza === "ni-narejeno") return [en ? `not done: ${cilj} · proven ${dokazana.length}/${skupaj}` : `ni narejeno: ${cilj} · dokazano ${dokazana.length}/${skupaj}`];
    return [];
  });
}
