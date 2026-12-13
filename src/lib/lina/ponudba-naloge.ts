/**
 * A1 (pregled svetovalca, člen 1: nobena naloga tiho zavržena): ko Lina sporočilo obravnava kot pogovor, a kaže na delo, doda ponudbo
 * »zazeni nalogo: cilj« (nikoli samodejen zagon). Ista funkcija razbere ukaz za gumb v spletnem pogovoru in je zgled za telefon.
 */
export function ukazIzPonudbeNaloge(besedilo: string): string | null {
  const b = besedilo.normalize("NFC");
  const m = /[»"]\s*(zazeni nalogo:\s*[^«"\n]{3,400}?)\s*[«"]\s*\)?\s*$/i.exec(b) ?? /[»"]\s*(run task:\s*[^«"\n]{3,400}?)\s*[«"]\s*\)?\s*$/i.exec(b);
  return m ? m[1]!.trim() : null;
}

type ProjektZaNapredek = { cilj: string; faza: string; merila: ReadonlyArray<{ stanje: string }> };

/** Vrstice »Lina dela« za projekte, ki zdaj tečejo: merila z dokazom / vsa merila (brez ugibanja odstotka). */
export function vrsticeNapredka(projekti: ReadonlyArray<ProjektZaNapredek>, en: boolean): string[] {
  return projekti
    .filter((p) => p.faza === "izvajam" || p.faza === "preverjam")
    .map((p) => {
      const skupaj = p.merila.length;
      const dokazana = p.merila.filter((m) => m.stanje === "dokazano").length;
      const cilj = p.cilj.replace(/\s+/g, " ").trim().slice(0, 80);
      const kaj = p.faza === "preverjam" ? (en ? "checking" : "preverjam") : (en ? "working" : "delam");
      const merila = skupaj ? (en ? ` · criteria ${dokazana}/${skupaj}` : ` · merila ${dokazana}/${skupaj}`) : "";
      return `${kaj}: ${cilj}${merila}`;
    });
}
