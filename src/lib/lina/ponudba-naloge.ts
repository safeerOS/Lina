import { ciljIzUkazaZagona, NAJVEC_CILJ_PROJEKTA, POTRDITEV_RE } from "./ukaz-zagona.ts";

/**
 * A1 (pregled svetovalca, člen 1: nobena naloga tiho zavržena): ko Lina sporočilo obravnava kot pogovor, a kaže na delo, doda ponudbo
 * »zazeni nalogo: cilj« (nikoli samodejen zagon). Ista funkcija razbere ukaz za gumb v spletnem pogovoru in je zgled za telefon.
 */
export function ukazIzPonudbeNaloge(besedilo: string, zadnjeLastnikovo?: string): string | null {
  const b = besedilo.normalize("NFC");
  const ustavljena = /Naloge nisem zagnala|Task not started/.test(b);
  if (zadnjeLastnikovo !== undefined) {
    // cilj v ponudbi je lahko napisal model iz nezaupanega dokumenta, strežnik pa ukaz gumba bere kot lastnikov: gumb nosi samo lastnikove besede
    if (!ustavljena && !/(?:»zazeni nalogo:|"run task:)\s*\S/i.test(b)) return null;
    const cilj = ciljIzUkazaZagona(zadnjeLastnikovo);
    if (cilj.length < 3 || cilj.length > NAJVEC_CILJ_PROJEKTA || POTRDITEV_RE.test(cilj)) return null;
    return `${/"run task:/i.test(b) ? "run task" : "zazeni nalogo"}: ${cilj}`;
  }
  if (ustavljena) return null;
  const m = /[»"]\s*(zazeni nalogo:\s*[^«"\n]{3,400}?)\s*[«"]\s*\)?\s*$/i.exec(b) ?? /[»"]\s*(run task:\s*[^«"\n]{3,400}?)\s*[«"]\s*\)?\s*$/i.exec(b);
  return m ? m[1]!.trim() : null;
}

/** Zadnje lastnikovo sporocilo pred odgovorom `i`; brez njega prazno (gumba ni), nikoli modelovo besedilo. Vrstica s prilogo ni del cilja. */
export function zadnjeLastnikovo(sporocila: ReadonlyArray<{ vloga: string; besedilo: string }>, i: number): string {
  return sporocila.slice(0, i).filter((s) => s.vloga !== "lina").at(-1)?.besedilo.replace(/(?:^|\n)📎[^\n]*$/u, "") ?? "";
}

/** Napis na gumbu: kaj bo zagnano; daljse z dolzino, da skrit rep (npr. prilepljeno tuje besedilo) ni neviden. */
export function kratekCiljGumba(ukaz: string): string {
  const c = ukaz.replace(/^[^:]*:\s*/, "").replace(/\s+/g, " ");
  return c.length <= 120 ? c : `${c.slice(0, 80)} … ${c.slice(-30)} (${c.length})`;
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
