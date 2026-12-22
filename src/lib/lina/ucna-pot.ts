/**
 * Ucna pot racunalnistva iz predpogojev ucnega nacrta OSSU Computer Science (https://github.com/ossu/computer-science, MIT, (c) 2015-2023
 * Open Source Society University, prebrano 17. 12. 2026; lastnikova povezava). Lina iz grafa izracuna vrstni red in cas brez modela.
 * Trajanje, obseg in povezave so iz nacrta; kjer ta pise splosno (»basic coding«, »core programming«), je vezava nasa.
 * Tecaji so zunanji (MIT, Stanford ...) in imajo svoje pogoje. Cist modul, komentarji brez sumnikov.
 */
import { prosiZaPonavljanje } from "./ponavljanje.ts";

type Tecaj = { ime: string; tednov: number; ur: readonly [number, number]; prej: readonly string[]; url: string; tema: RegExp };
const O = "https://github.com/ossu/computer-science/blob/master/coursepages/";
const MIT = "https://openlearninglibrary.mit.edu/courses/course-v1:";
const BREZ = /(?!)/;
const JEDRO_PROGRAMIRANJA = ["spd", "razredi", "jeziki", "objekti", "arhitektura"] as const;

/** Povezave preverjene 17. 12. 2026. Tecaj SQL iz nacrta (edX) ne obstaja vec (404), zato vodi na odprti tecaj CS 186 (Berkeley).
 * Vrstni red zapisa je vrstni red nacrta (jedro od zgoraj navzdol). */
export const TECAJI: Readonly<Record<string, Tecaj>> = {
  python: { ime: "Uvod v računalništvo in Python", tednov: 14, ur: [6, 10], prej: [], url: `${O}intro-cs/README.md`, tema: /python|uvod v (?:ra[cč]unalni|programir)/iu },
  spd: { ime: "Sistematično načrtovanje programov", tednov: 13, ur: [8, 10], prej: ["python"], url: `${O}spd/README.md`, tema: BREZ },
  razredi: { ime: "Programi z razredi", tednov: 13, ur: [5, 10], prej: ["spd"], url: `${O}class-based/README.md`, tema: BREZ },
  jeziki: { ime: "Programski jeziki", tednov: 11, ur: [4, 8], prej: ["spd"], url: "https://courses.cs.washington.edu/courses/cse341/19sp/#lectures", tema: /programsk\p{L}* jezik|programming languages/iu },
  objekti: { ime: "Objektno načrtovanje", tednov: 13, ur: [5, 10], prej: ["razredi"], url: "https://course.ccs.neu.edu/cs3500f19/", tema: /objektn|object.oriented/iu },
  arhitektura: { ime: "Arhitektura programske opreme", tednov: 4, ur: [2, 5], prej: ["objekti"], url: "https://www.coursera.org/learn/software-architecture", tema: /arhitektur\p{L}* program|software architecture|^programiranj/iu },
  odvod: { ime: "Matematična analiza 1A: odvod", tednov: 13, ur: [6, 10], prej: [], url: `${MIT}MITx+18.01.1x+2T2019/about`, tema: BREZ },
  integral: { ime: "Matematična analiza 1B: integral", tednov: 13, ur: [5, 10], prej: ["odvod"], url: `${MIT}MITx+18.01.2x+3T2019/about`, tema: BREZ },
  vrste: { ime: "Matematična analiza 1C: koordinate in vrste", tednov: 6, ur: [5, 10], prej: ["integral"], url: `${MIT}MITx+18.01.3x+1T2020/about`, tema: /matemati[cč]n\p{L}* analiz|calculus/iu },
  matematika: { ime: "Matematika za računalništvo", tednov: 13, ur: [5, 5], prej: ["vrste"], url: `${MIT}OCW+6.042J+2T2019/about`, tema: /diskretn|matematik\p{L}* za ra[cč]unaln|discrete math|math\p{L}* for computer/iu },
  orodja: { ime: "Orodja: lupina, git, urejevalnik (Missing Semester)", tednov: 2, ur: [12, 12], prej: [], url: "https://missing.csail.mit.edu/", tema: /\bgit\b|terminal|lupin|shell/iu },
  nand1: { ime: "Od vrat NAND do Tetrisa, 1. del", tednov: 6, ur: [7, 13], prej: ["python"], url: "https://www.nand2tetris.org/", tema: BREZ },
  nand2: { ime: "Od vrat NAND do Tetrisa, 2. del", tednov: 6, ur: [12, 18], prej: ["nand1"], url: "https://www.coursera.org/learn/nand2tetris2", tema: /nand|zgradb\p{L}* ra[cč]unaln|computer architecture/iu },
  os: { ime: "Operacijski sistemi", tednov: 12, ur: [6, 10], prej: ["nand2"], url: `${O}ostep/README.md`, tema: /operacijsk|operating system/iu },
  omrezja: { ime: "Računalniška omrežja", tednov: 8, ur: [4, 12], prej: ["python"], url: "https://gaia.cs.umass.edu/kurose_ross/online_lectures.htm", tema: /ra[cč]unalni[sš]k\p{L}* omre[zž]j|^omre[zž]j|computer network|^network(?:s|ing)$/iu },
  algoritmi1: { ime: "Algoritmi, 1. del", tednov: 8, ur: [4, 8], prej: ["python", "matematika"], url: "https://www.algorithmsilluminated.org/", tema: BREZ },
  algoritmi2: { ime: "Algoritmi, 2. del", tednov: 8, ur: [4, 8], prej: ["algoritmi1"], url: "https://www.edx.org/learn/algorithms/stanford-university-algorithms-design-and-analysis-part-2", tema: /algorit|podatkovn\p{L}* struktur|data structures/iu },
  varnost: { ime: "Osnove kibernetske varnosti", tednov: 8, ur: [10, 12], prej: [], url: "https://www.edx.org/learn/cybersecurity/rochester-institute-of-technology-cybersecurity-fundamentals", tema: BREZ },
  varnakoda: { ime: "Načela varnega programiranja", tednov: 4, ur: [4, 4], prej: ["varnost"], url: "https://www.coursera.org/learn/secure-coding-principles", tema: BREZ },
  ranljivosti: { ime: "Prepoznavanje ranljivosti", tednov: 4, ur: [4, 4], prej: ["varnakoda"], url: "https://www.coursera.org/learn/identifying-security-vulnerabilities", tema: /(?:kibernetsk|ra[cč]unalni[sš]k|informacijsk|spletn)\p{L}* varnost|varno programir|cyber\s?security|(?:computer|information|web) security/iu },
  bazemodel: { ime: "Podatkovne baze: model in teorija", tednov: 2, ur: [10, 10], prej: JEDRO_PROGRAMIRANJA, url: "https://www.edx.org/learn/databases/stanford-university-databases-modeling-and-theory", tema: BREZ },
  bazesql: { ime: "Podatkovne baze: relacijske baze in SQL", tednov: 2, ur: [10, 10], prej: ["bazemodel"], url: "https://cs186berkeley.net/", tema: /\bsql\b|podatkovn\p{L}* baz|\bbaz[ae]?\b|databas/iu },
  ucenje: { ime: "Strojno učenje", tednov: 11, ur: [9, 9], prej: ["python"], url: "https://www.deeplearning.ai/courses/machine-learning-specialization/", tema: /strojn\p{L}* u[cč]enj|umetn\p{L}* inteligenc|machine learning|\b(?:ai|ml)\b/iu },
  grafika: { ime: "Računalniška grafika", tednov: 6, ur: [12, 12], prej: ["objekti"], url: "https://cseweb.ucsd.edu/~viscomp/classes/cse167/wi22/schedule.html", tema: /grafik|computer graphics/iu },
  inzenirstvo: { ime: "Programsko inženirstvo", tednov: 6, ur: [8, 10], prej: JEDRO_PROGRAMIRANJA, url: "https://github.com/ubccpsc/310/blob/main/resources/README.md", tema: /programsk\p{L}* in[zž]enir|razvoj\p{L}* programsk|software engineering/iu },
};

/** Vsi predpogoji pred ciljem, vsak enkrat, v vrstnem redu nacrta. */
export function predpogoji(cilji: readonly string[]): string[] {
  const rabi = new Set<string>();
  const dodaj = (id: string) => { if (rabi.has(id)) return; rabi.add(id); TECAJI[id]!.prej.forEach(dodaj); };
  cilji.forEach(dodaj);
  return Object.keys(TECAJI).filter((id) => rabi.has(id));
}

const PROSNJA = /^(?:(?:lina|prosim|please)[\s,:!]+)*(?:(?:sestavi|naredi|pripravi|poka[zž]i|create|make|show)\s+(?:mi\s+|me\s+)?)?(?:a\s+)?(?:u[cč]n[aoi]\s+(?:pot|na[cč]rt)|learning\s+(?:path|plan)|study\s+plan|roadmap)\s+(?:za|iz|for)\s+(?<a>.{2,80})$|^(?:(?:lina|prosim)[\s,:!]+)*kaj\s+(?:moram|bi\s+moral[ai]?|je\s+treba|naj)\s+(?:se\s+)?(?:znati|nau[cč]iti|znam|nau[cč]im)\s+pred\s+(?<b>.{2,80})$|^what\s+(?:should|must|do)\s+i\s+(?:need\s+to\s+)?(?:know|learn)\s+before\s+(?<c>.{2,80})$/iu;
const NA_TEDEN = /[\s,(]*(?:po\s+|at\s+|pri\s+)?(\d{1,2})\s*(?:ur\p{L}*|h|hours?)\s*(?:na\s+teden|tedensko|\/\s*teden|(?:a|per)\s+week|weekly)\)?/iu;

/** »Učna pot za algoritme, 10 ur na teden«, »Kaj moram znati pred operacijskimi sistemi?«; null = ni taka prosnja ali teme ni v nacrtu. */
export function ucnaPotIzBesedila(besedilo: string, en = false): string | null {
  const c = besedilo.trim();
  if (c.length > 200 || c.includes("\n") || prosiZaPonavljanje(c.replace(NA_TEDEN, ""))) return null; // »10 ur tedensko« je obseg, »vsak dan ob 7h« rutina
  const tedensko = Math.min(60, Number(NA_TEDEN.exec(c)?.[1] ?? 0));
  const g = PROSNJA.exec(c.replace(NA_TEDEN, "").replace(/[\s.?!,]+$/, ""))?.groups;
  const iskano = (g?.a ?? g?.b ?? g?.c)?.trim();
  if (!iskano) return null;
  const celota = /^(?:ra[cč]unalni[sš]tv\p{L}*|computer science|cs)$/iu.test(iskano);
  const cilji = celota ? Object.keys(TECAJI) : Object.keys(TECAJI).filter((id) => TECAJI[id]!.tema.test(iskano));
  if (!cilji.length) return null;
  const pot = predpogoji(cilji);
  const ur = pot.reduce((v, id) => { const t = TECAJI[id]!; return [v[0]! + t.tednov * t.ur[0], v[1]! + t.tednov * t.ur[1]]; }, [0, 0]);
  const vrstice = pot.map((id, i) => {
    const t = TECAJI[id]!;
    return `${i + 1}. ${t.ime} (${t.tednov * t.ur[0]}${t.ur[0] === t.ur[1] ? "" : `-${t.tednov * t.ur[1]}`} ${en ? "h" : "ur"}): ${t.url}`;
  });
  const cas = tedensko ? (en ? `, about ${Math.ceil((ur[0]! + ur[1]!) / 2 / tedensko)} weeks at ${tedensko} h a week` : `, pri ${tedensko} urah na teden približno ${Math.ceil((ur[0]! + ur[1]!) / 2 / tedensko)} tednov`) : "";
  return [
    en ? `Learning path: ${iskano} (${pot.length} courses, ${ur[0]}-${ur[1]} h${cas}):` : `Učna pot: ${iskano} (${pot.length} tečajev, ${ur[0]}-${ur[1]} ur${cas}):`,
    ...vrstice,
    en
      ? "Skip a course only if you are sure you know it. Order and hours: OSSU Computer Science (MIT licence). The courses are external; some charge for a certificate."
      : "Tečaj preskočite samo, če snov zanesljivo znate. Vrstni red in ure: učni načrt OSSU Computer Science (licenca MIT). Tečaji so zunanji, v angleščini; potrdilo je ponekod plačljivo.",
  ].join("\n");
}
