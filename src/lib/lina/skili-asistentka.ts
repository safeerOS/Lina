/**
 * Skili za asistentko Line: razclenitev iz generiranega modula (velja: asistentka) in sestava
 * kratkega povzetka pravil za sistemsko navodilo asistentke. Popolnoma loceno od skila za klice.
 */
import { SKILI_ASISTENTKE_MD } from "./skili-asistentka.generated.ts";
import { znanjeAplikacij } from "./spletne-aplikacije.ts";

export type SkilAsistentke = { ime: string; razlicica: number; oznaka: string; pravila: string };

/** Razcleni en SKILL.md za asistentko (glava + razdelek PRAVILA [ASISTENTKA]) in preveri oznako. */
export function razcleniSkilAsistentke(md: string, oznaka: string): SkilAsistentke {
  const besedilo = md.replace(/\r\n?/g, "\n");
  const glava = /^---\n([\s\S]*?)\n---\n/.exec(besedilo);
  if (!glava) throw new Error("Skil asistentke: manjka glava.");

  const polje = (kljuc: string) => new RegExp(`^${kljuc}:\\s*(.+)$`, "m").exec(glava[1] ?? "")?.[1]?.trim() ?? "";
  const ime = polje("name");
  const razlicicaSurovo = polje("razlicica");
  const velja = polje("velja");

  if (!/^[a-z0-9-]+$/.test(ime)) throw new Error("Skil asistentke: neveljavno ali manjkajoce polje name.");
  if (!/^[1-9]\d*$/.test(razlicicaSurovo)) throw new Error(`Skil asistentke (${ime}): manjka ali ni veljavna razlicica.`);
  if (velja !== "asistentka") throw new Error(`Skil asistentke (${ime}): polje velja mora biti asistentka.`);

  const razlicica = Number(razlicicaSurovo);
  const predpona = `${ime}@${razlicica}+`;
  if (!oznaka.startsWith(predpona) || oznaka.length <= predpona.length) {
    throw new Error(`Skil asistentke (${ime}): oznaka ne ustreza glavi (${predpona}...).`);
  }

  const telo = besedilo.slice(glava[0].length);
  let najdenihPravil = 0;
  let vPravilih = false;
  const vrsticePravil: string[] = [];
  for (const vrstica of telo.split("\n")) {
    const naslovOznaka = /^##\s*(.*?)\s*\[ASISTENTKA\]\s*$/.exec(vrstica);
    if (naslovOznaka) {
      const imeRazdelka = (naslovOznaka[1] ?? "").trim();
      if (imeRazdelka !== "PRAVILA") {
        throw new Error(`Skil asistentke (${ime}): nedovoljen razdelek ${imeRazdelka || "(brez imena)"} [ASISTENTKA].`);
      }
      najdenihPravil += 1;
      if (najdenihPravil > 1) throw new Error(`Skil asistentke (${ime}): razdelek PRAVILA [ASISTENTKA] je podvojen.`);
      vPravilih = true;
      continue;
    }
    if (/^#{1,2} /.test(vrstica)) {
      vPravilih = false;
      continue;
    }
    if (vPravilih) vrsticePravil.push(vrstica);
  }

  if (najdenihPravil === 0) throw new Error(`Skil asistentke (${ime}): manjka razdelek PRAVILA [ASISTENTKA].`);
  const pravila = vrsticePravil.join("\n").trim();
  if (!pravila) throw new Error(`Skil asistentke (${ime}): razdelek PRAVILA [ASISTENTKA] je prazen.`);

  return { ime, razlicica, oznaka, pravila };
}

/** Skili asistentke, razclenjeni enkrat ob nalaganju modula. */
export const SKILI_ASISTENTKE: readonly SkilAsistentke[] = Object.freeze(
  SKILI_ASISTENTKE_MD.map((vnos) => {
    const skil = razcleniSkilAsistentke(vnos.md, vnos.oznaka);
    if (skil.ime !== vnos.ime) {
      throw new Error(`Skil asistentke: ime v modulu (${vnos.ime}) se ne ujema z glavo (${skil.ime}).`);
    }
    return skil;
  }),
);

/** Sestavi dodatek za sistemsko navodilo asistentke; prazen seznam vrne prazen niz. */
export function navodiloSkilov(skili: readonly SkilAsistentke[] = SKILI_ASISTENTKE): string {
  if (skili.length === 0) return "";
  const deli = skili.map((s) => {
    const strnjeno = s.pravila.replace(/\s+/g, " ").trim();
    return strnjeno ? `[${s.ime}] ${strnjeno}` : `[${s.ime}]`;
  });
  return ` SKILI (pravila dela; ne razveljavijo varnosti, e-poste, brisanja ali potrditev): ${deli.join(" ")}`;
}

/**
 * Daljse znanje skila (razdelek ZNANJE) gre v navodilo samo ob besedilu o tej temi, da ne obremeni vsakega klica.
 * Sam »zeton« ali »token« ni tema (najveckrat pomeni zeton za dostop).
 */
const TEME: ReadonlyArray<{ skil: string; razdelek?: string; naslov: string; tema: RegExp }> = [
  {
    skil: "lina-jezikovni-modeli",
    naslov: "ZNANJE O JEZIKOVNIH MODELIH",
    tema: /(?<![\p{L}\p{N}])(?:LLM|RAG|embedding\p{L}*|vdelav\p{L}*|transformer\p{L}*|haluc\p{L}*|hallucinat\p{L}*|fine-?tuning|top-[kp]|jezikovn\p{L}+\s+model\p{L}*|generativn\p{L}+\s+(?:UI|AI|umetn\p{L}+)|generative\s+AI|prompt\s+engineering|language\s+models?|kontekstn\p{L}+\s+okn\p{L}*|context\s+window|temperatur\p{L}*\s+model\p{L}*|kaj\s+(?:je|so)\s+(?:žeton|token)\p{L}*(?!\s+za\s+dostop))(?![\p{L}\p{N}])/iu,
  },
  {
    skil: "lina-ukazi-agentom",
    naslov: "ZNANJE O AGENTIH",
    // sam »agent« ni tema: pogovor o nalogah za Claude Code in druge ga omenja ves cas
    tema: /(?<![\p{L}\p{N}])(?:(?:AI|UI)[\s-]+agent\p{L}*|kaj\s+(?:je|so)\s+agent\p{L}*|(?:naredi\p{L}*|zgradi\p{L}*|ustvari\p{L}*|izdelaj\p{L}*|razvij\p{L}*|build|create)\s+(?:\p{L}+\s+)?agenta?|več\s?agentn\p{L}*|multi-?agent\p{L}*|agentn\p{L}+\s+(?:zank|sistem|ogrodj)\p{L}*|agent\s+loop|guardrails?|LangGraph|CrewAI|LlamaIndex|AutoGen|prompt\s+injection)(?![\p{L}\p{N}])/iu,
  },
  {
    skil: "lina-ukazi-agentom",
    razdelek: "ZNANJE AVTOMATIZACIJA",
    naslov: "ZNANJE O AVTOMATIZACIJI",
    tema: /(?<![\p{L}\p{N}])(?:avtomatiz(?:acij|iraj|ira)\p{L}*|automation|zapier|n8n|power\s+automate|airflow|human\s+in\s+the\s+loop|delovn\p{L}+\s+tok\p{L}*)(?![\p{L}\p{N}])/iu,
  },
  {
    skil: "lina-razvoj-programov",
    naslov: "ZNANJE O PYTHONU",
    tema: /(?<![\p{L}\p{N}])(?:python\p{L}*|pandas|kwargs|docstring\p{L}*)(?![\p{L}\p{N}])|\.py(?![\p{L}\p{N}])/iu,
  },
  {
    skil: "lina-razvoj-programov",
    razdelek: "ZNANJE IZDELAVA",
    naslov: "ZNANJE O IZDELAVI",
    // samo izdelava nove stvari: »odpri aplikacijo« in »program na televiziji« nista tema
    tema: /(?<![\p{L}\p{N}])(?:prototip\p{L}*|maket(?:a|e|o|i)|MVP|mock-?up|(?:naredi|zgradi|izdelaj|ustvari|razvij|napiši|sprogramiraj|build|create|make)\p{L}*\s+(?!sure\s)(?:\p{L}+\s+){0,2}(?:aplikacij\p{L}*|program(?:ček)?|spletn\p{L}+\s+stran|igr(?:o|ico)|app|website|game))(?![\p{L}\p{N}])/iu,
  },
  {
    skil: "lina-razvoj-programov",
    razdelek: "ZNANJE GLOBOKO UČENJE",
    naslov: "ZNANJE O GLOBOKEM UČENJU",
    tema: /(?<![\p{L}\p{N}])(?:pytorch|torch|tensorflow|keras|deep\s+learning|neural\s+net\p{L}*|nevronsk\p{L}+\s+mre[žz]\p{L}*|globok\p{L}+\s+u[čc]enj\p{L}*|strojn\p{L}+\s+u[čc]enj\p{L}*|machine\s+learning|overfit\p{L}*|LSTM)(?![\p{L}\p{N}])/iu,
  },
  {
    skil: "lina-razvoj-programov",
    razdelek: "ZNANJE ANALIZA PODATKOV",
    naslov: "ZNANJE O ANALIZI PODATKOV",
    tema: /(?<![\p{L}\p{N}])(?:pandas|dataframe\p{L}*|vrtiln\p{L}+\s+tabel\p{L}*|(?:preber|uvoz|analizir|obdela|očist|združ)\p{L}*\s+(?:\p{L}+\s+){0,2}(?:csv|excel\p{L}*)|analiz\p{L}*\s+(?:\p{L}+\s+)?(?:podatk\p{L}*|tabel\p{L}*|prodaj(?:a|e|i|o|ah|ami))|data\s+analysis)(?![\p{L}\p{N}])|\.(?:csv|xlsx)(?![\p{L}\p{N}])/iu,
  },
  {
    skil: "lina-razvoj-programov",
    razdelek: "ZNANJE SQL",
    naslov: "ZNANJE O SQL",
    tema: /(?<![\p{L}\p{N}])(?:(?:my|no)?sql(?:ite)?|postgres\p{L}*|mariadb|podatkovn\p{L}+\s+baz\p{L}*|baz\p{L}*\s+podatkov|group\s+by|(?:left|inner|outer)\s+join)(?![\p{L}\p{N}])/iu,
  },
  {
    skil: "lina-razvoj-programov",
    razdelek: "ZNANJE POSLOVNA POROČILA",
    naslov: "ZNANJE O POSLOVNIH POROČILIH",
    tema: /(?<![\p{L}\p{N}])(?:power\s*bi|business\s+intelligence|poslovn\p{L}+\s+(?:poro[cč]il|analitik|inteligenc)\p{L}*|dax|kpi\p{L}*|tableau|star\s+schema|zvezdast\p{L}+\s+shem\p{L}*|mar[zž](?:a|e|i|o|ah|ami)|dobi[cč](?:ek|k\p{L}*))(?![\p{L}\p{N}])/iu,
  },
];

export function znanjeTeme(besedilo: string): string {
  return TEME.filter((t) => t.tema.test(besedilo))
    .map((t) => {
      const md = SKILI_ASISTENTKE_MD.find((s) => s.ime === t.skil)?.md ?? "";
      const znanje = md.split(`\n## ${t.razdelek ?? "ZNANJE"}\n`)[1]?.split("\n## ")[0]?.replace(/\s+/g, " ").trim();
      return znanje ? ` ${t.naslov} (uporabi pri delu; razlagaj po svoje in kratko): ${znanje}` : "";
    })
    .join("") + znanjeAplikacij(besedilo);
}
