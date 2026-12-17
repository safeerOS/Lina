/**
 * Skili za asistentko Line: razclenitev iz generiranega modula (velja: asistentka) in sestava
 * kratkega povzetka pravil za sistemsko navodilo asistentke. Popolnoma loceno od skila za klice.
 */
import { SKILI_ASISTENTKE_MD } from "./skili-asistentka.generated.ts";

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
const TEME: ReadonlyArray<{ skil: string; naslov: string; tema: RegExp }> = [
  {
    skil: "lina-jezikovni-modeli",
    naslov: "ZNANJE O JEZIKOVNIH MODELIH",
    tema: /(?<![\p{L}\p{N}])(?:LLM|RAG|embedding\p{L}*|vdelav\p{L}*|transformer\p{L}*|haluc\p{L}*|hallucinat\p{L}*|fine-?tuning|top-[kp]|jezikovn\p{L}+\s+model\p{L}*|language\s+models?|kontekstn\p{L}+\s+okn\p{L}*|context\s+window|temperatur\p{L}*\s+model\p{L}*|kaj\s+(?:je|so)\s+(?:žeton|token)\p{L}*)(?![\p{L}\p{N}])/iu,
  },
  {
    skil: "lina-ukazi-agentom",
    naslov: "ZNANJE O AGENTIH",
    // sam »agent« ni tema: pogovor o nalogah za Claude Code in druge ga omenja ves cas
    tema: /(?<![\p{L}\p{N}])(?:(?:AI|UI)[\s-]+agent\p{L}*|kaj\s+(?:je|so)\s+agent\p{L}*|(?:naredi\p{L}*|zgradi\p{L}*|ustvari\p{L}*|izdelaj\p{L}*|razvij\p{L}*|build|create)\s+(?:\p{L}+\s+)?agenta?|več\s?agentn\p{L}*|multi-?agent\p{L}*|agentn\p{L}+\s+(?:zank|sistem|ogrodj)\p{L}*|agent\s+loop|guardrails?|LangGraph|CrewAI|LlamaIndex|AutoGen|prompt\s+injection)(?![\p{L}\p{N}])/iu,
  },
  {
    skil: "lina-razvoj-programov",
    naslov: "ZNANJE O PYTHONU",
    tema: /(?<![\p{L}\p{N}])(?:python\p{L}*|pandas|kwargs|docstring\p{L}*)(?![\p{L}\p{N}])|\.py(?![\p{L}\p{N}])/iu,
  },
];

export function znanjeTeme(besedilo: string): string {
  return TEME.filter((t) => t.tema.test(besedilo))
    .map((t) => {
      const md = SKILI_ASISTENTKE_MD.find((s) => s.ime === t.skil)?.md ?? "";
      const znanje = md.split("\n## ZNANJE\n")[1]?.replace(/\s+/g, " ").trim();
      return znanje ? ` ${t.naslov} (uporabi pri delu; razlagaj po svoje in kratko): ${znanje}` : "";
    })
    .join("");
}
