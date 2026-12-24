/**
 * Samodejno iskanje in razresevanje projektnih map (lastnik 28. 11. 2026:
 * »Lina mora sama najti absolutne poti do map in poiskati mapo projekta,
 * v katerem se pogovarjam z njo«).
 * Komentarji brez sumnikov.
 */
import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

export const ZNANI_PROJEKTI = {
  racunalnik: "lina-racunalnik-0214",
  telefon: "lina-android-0214",
  outputs: "Documents/Codex/2026-09-09/po/outputs",
} as const;

export const INDIKATORJI_KODE = [
  ".git",
  "package.json",
  "Cargo.toml",
  "pyproject.toml",
  "setup.py",
  "go.mod",
  "build.gradle",
  "build.gradle.kts",
  "CMakeLists.txt",
  "pom.xml",
  "Makefile",
] as const;

export function jeProjektnaMapa(mapa: string): boolean {
  for (const ind of INDIKATORJI_KODE) {
    if (existsSync(path.join(mapa, ind))) return true;
  }
  return false;
}

/**
 * Poisce vse aktivne projektne mape lastnika (scratch, Codex, projekti, Namizje, safeer-delo, koren domače mape).
 */
export async function poisciAktivneProjekte(dom?: string): Promise<string[]> {
  const home = dom ?? os.homedir();
  const korenine = [
    path.join(home, ".gemini/antigravity/scratch"),
    path.join(home, "projekti"),
    path.join(home, "Projects"),
    path.join(home, "Namizje"),
    path.join(home, "Desktop"),
    path.join(home, "safeer-delo"),
    path.join(home, "antigravity-safeer"),
    path.join(home, "Documents/Codex"),
    path.join("/media", path.basename(home), "Podatki"),
  ];

  const najdeni = new Set<string>();

  for (const koren of korenine) {
    if (!existsSync(koren)) continue;
    if (jeProjektnaMapa(koren)) {
      najdeni.add(path.resolve(koren));
    }
    try {
      const vnosi = await readdir(koren, { withFileTypes: true });
      for (const v of vnosi) {
        if (v.isDirectory() && !v.name.startsWith(".")) {
          const pot = path.join(koren, v.name);
          if (jeProjektnaMapa(pot) || (koren.includes("scratch") && !v.name.includes("download"))) {
            najdeni.add(path.resolve(pot));
          }
        }
      }
    } catch {
      // preskoci nedostopne mape
    }
  }

  // Preveri se neposredne mape v home, ki imajo kodo
  if (existsSync(home)) {
    try {
      const homeVnosi = await readdir(home, { withFileTypes: true });
      for (const v of homeVnosi) {
        if (v.isDirectory() && !v.name.startsWith(".")) {
          const pot = path.join(home, v.name);
          if (jeProjektnaMapa(pot)) {
            najdeni.add(path.resolve(pot));
          }
        }
      }
    } catch {
      // preskoci
    }
  }

  return Array.from(najdeni).sort();
}

/** Besede ukaza in splosna poimenovanja, ki niso ime projekta. */
const NI_IME = /^(?:lin[aeio]|linin\p{L}*|prosim|ustvari|naredi|pripravi|odpri|skopiraj|kloniraj|mi|si|(?:svoj|moj|tvoj|delovn|kopij|program|projekt|aplikacij|repozitorij)\p{L}*|(?:glavn|lastn|nov|samostojn|varn)(?:[aeio]|ega)|t[aeo]|tega|kod[aeio]|map[aeio]|za|od|iz|z|s|v|na)$/iu;
/** Kljucne besede Lininih programov, samo kot cele besede: »trgovina-android« in »debelina« nista Lina. */
const TELEFON = /(?<![\p{L}\p{N}_-])(?:(?:telefon|android|mobiln)\p{L}*|apk(?:-\p{L}{1,2})?|kotlin|samsung|gradlew|(?:openline|lina-android)[\w.-]*)(?![\p{L}\p{N}_-])/iu;
const RACUNALNIK = /(?<![\p{L}\p{N}_-])(?:(?:ra[cč]unalni[kš]|lupin|stre[zž]nik|vmesnik)\p{L}*|deb(?:-\p{L}{1,2})?|desktop|frontend|lina2|lina-(?:racunalnik|lupina)[\w.-]*)(?![\p{L}\p{N}_-])/iu;

/** Kar v namigu ali ukazu imenuje projekt: pot ali besede brez ukaza (»Ustvari delovno kopijo programa trgovina« -> »trgovina«). */
export function imeIzUkaza(besedilo: string): string {
  const besede = besedilo.split(/\s+/).map((b) => b.replace(/^[^\p{L}\p{N}~/.]+|[^\p{L}\p{N}/]+$/gu, "")).filter((b) => b && !NI_IME.test(b));
  return besede.find((b) => /^~?\//.test(b)) ?? besede.join(" ");
}

/** Projekt, katerega ime je v besedilu: prva omemba, nato daljse ime; »-«, »_« in presledek so enaki (»spletna trgovina« je spletna-trgovina). */
function imenovanProjekt(besedilo: string, projekti: string[]): string | undefined {
  const najdeni = projekti.flatMap((p) => {
    const ime = path.basename(p).toLowerCase();
    const vzorec = ime.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[-_ ]/g, "[-_\\s]");
    const mesto = besedilo.toLowerCase().search(new RegExp(`(?<![\\p{L}\\p{N}_-])${vzorec}(?![\\p{L}\\p{N}_-])`, "u"));
    return mesto < 0 ? [] : [{ p, mesto, dolzina: ime.length }];
  });
  return najdeni.sort((a, b) => a.mesto - b.mesto || b.dolzina - a.dolzina)[0]?.p;
}

/**
 * Samodejno razresi pot projekta glede na namig in kontekst sporocila. Projekta, ki je v namigu imenovan, ne nadomesti drug: ce ga ni, je
 * izid null (prej je Lina namesto njega vzela svoj program).
 */
export async function razresiProjektnoMapo(
  namig: string | null | undefined,
  kontekst = "",
  dom?: string,
): Promise<string | null> {
  const home = dom ?? os.homedir();
  const ciscen = (namig ?? "").trim().replace(/^['"«»]+|['"«»]+$/g, "");
  const cistiKontekst = kontekst.toLowerCase();

  // 1. Neposredna pot z razresitvijo ~
  if (ciscen) {
    let razsirjena = ciscen;
    if (razsirjena.startsWith("~/")) {
      razsirjena = path.join(home, razsirjena.slice(2));
    } else if (razsirjena === "~") {
      razsirjena = home;
    }

    if (path.isAbsolute(razsirjena) && existsSync(razsirjena)) {
      try {
        const st = await stat(razsirjena);
        if (st.isDirectory()) return path.resolve(razsirjena);
        return path.dirname(path.resolve(razsirjena));
      } catch {
        // nadaljuj z iskanjem
      }
    }
  }

  // 2. Aktiven projekt, ki je v namigu imenovan; pot, ki je ni, ni ime
  const projekti = await poisciAktivneProjekte(home);
  const splosen = !ciscen || ciscen === "." || ciscen === "Lina-Project" || ciscen === "projekt";
  const jePot = ciscen.startsWith("~") || path.isAbsolute(ciscen);
  const ime = splosen ? "" : jePot ? path.basename(ciscen) : imeIzUkaza(ciscen);
  const imenovan = jePot ? undefined : imenovanProjekt(ime, projekti);
  if (imenovan) return imenovan;

  // 3.-4. Linin program po kljucnih besedah; kontekst samo, kadar namig nicesar ne imenuje (»trgovina za android« ni Lina)
  const opis = !ime ? cistiKontekst : ime.split(" ").every((b) => TELEFON.test(b) || RACUNALNIK.test(b)) ? ime : "";
  const jeTelefon = TELEFON.test(opis);
  const jeRacunalnik = RACUNALNIK.test(opis);

  if (jeTelefon && !jeRacunalnik) {
    const najdenTel = projekti.find((p) => p.includes("lina-android") || p.includes("openline"));
    if (najdenTel) return najdenTel;
    const privzetaTel = path.join(home, ".gemini/antigravity/scratch/lina-android-0214");
    if (existsSync(privzetaTel)) return privzetaTel;
  }

  if (jeRacunalnik && !jeTelefon) {
    const najdenRac = projekti.find((p) => p.includes("lina-racunalnik") || p.includes("lina-lupina"));
    if (najdenRac) return najdenRac;
    const privzetaRac = path.join(home, ".gemini/antigravity/scratch/lina-racunalnik-0214");
    if (existsSync(privzetaRac)) return privzetaRac;
  }

  // 5. Iskanje po imenu mape v vseh najdenih projektih
  if (!splosen) {
    const iskano = (jePot ? ciscen : ime || ciscen).toLowerCase();
    const ujemanje = projekti.find((p) => p.toLowerCase().includes(iskano));
    if (ujemanje) return ujemanje;

    // Preveri relativno pot v scratch mapi
    const vScratch = path.join(home, ".gemini/antigravity/scratch", ciscen);
    if (existsSync(vScratch)) return vScratch;
    if (ime) return null;
  }

  // 6. Privzeto: trenutni delovni projekt racunalnika (kjer se uporabnik pogovarja z Lino)
  const privzetaLina = path.join(home, ".gemini/antigravity/scratch/lina-racunalnik-0214");
  if (existsSync(privzetaLina)) return privzetaLina;

  return null;
}

export type InformacijeOKodi = {
  racunalnik: string | null;
  telefon: string | null;
  outputs: string | null;
  delovneKopije: string[];
  drugiProjekti: string[];
  vsiProjekti: string[];
  ujemanja?: string[];
  poizvedba?: string;
};

/**
 * Filtrira projekte glede na poizvedbo (neposredno ime, vsebovanje, sopomenke).
 */
export function filtrirajProjekte(projekti: string[], poizvedba: string): string[] {
  const q = poizvedba.trim().toLowerCase().replace(/['"«»]+/g, "");
  if (!q) return [];

  const iskalniNizi = [q];
  if (/brskalnik|browser/i.test(q)) {
    iskalniNizi.push("browser", "webkit");
  }
  if (/predvajalnik|player/i.test(q)) {
    iskalniNizi.push("player");
  }
  if (/daljinec|nadzor|control/i.test(q)) {
    iskalniNizi.push("control");
  }
  if (/tv\b|android\s*tv/i.test(q)) {
    iskalniNizi.push("android-tv");
  }
  if (/cast/i.test(q)) {
    iskalniNizi.push("safeer-cast");
  }
  if (/agent/i.test(q)) {
    iskalniNizi.push("agent_server");
  }

  return projekti.filter((p) => {
    const ime = path.basename(p).toLowerCase();
    const celotna = p.toLowerCase();
    return iskalniNizi.some((niz) => ime === niz || ime.includes(niz) || celotna.includes(niz));
  });
}

/**
 * Izlušči ime želenega programa ali projekta iz besedila vprašanja.
 */
export function izluciImeProjekta(besedilo: string): string | null {
  const b = besedilo.trim();
  for (const m of b.matchAll(/(?:program[aeiou]?|projekt[aeiou]?|repozitorij[aeiou]?|aplikacij[aeiou]?|kodo)(?:\s+(?:za|od|z|s|iz))?\s+['"«»]?([\p{L}\p{N}_\-./]*[\p{L}\p{N}_\-/])['"«»]?/giu)) {
    const kandidat = m[1]!.toLowerCase();
    const splosne = [
      "svoj", "svojega", "svojih", "svojim", "svojo",
      "tvoj", "tvojega", "tvojih", "tvojim", "tvojo",
      "moj", "mojega", "mojih", "mojim", "mojo",
      "drug", "druge", "drugi", "drugih", "drugim", "drugo",
      "uporabnik", "uporabnika", "uporabniku",
      "kode", "koda", "kodo", "kodi",
      "program", "programov", "projekta", "projektov",
      "naj", "najde", "tudi", "do", "bo", "bi", "lahko", "kako", "kaj", "kdo", "kje", "kot", "da", "in", "pa", "ali", "če", "ce",
      "v", "na", "o", "ob", "pri", "po", "k", "h", "mi", "ti", "ga", "jo", "se", "si", "je", "so", "sem", "ki", "ko", "ta", "to", "te", "tega", "tam", "tu", "tukaj", "zdaj", "že", "ze", "ne", "ni",
    ];
    if (!splosne.includes(kandidat) && !/^(?:tist|moj|tvoj|svoj|na[sš]|drug)\p{L}*$/u.test(kandidat)) {
      return m[1]!;
    }
  }
  return null;
}

/**
 * Samodejno najde absolutne poti do kode programov (racunalnik, telefon, outputs, delovne kopije ter vsi drugi projekti uporabnika).
 */
export async function poisciIzvornoKodo(poizvedba?: string, dom?: string): Promise<InformacijeOKodi> {
  const home = dom ?? os.homedir();
  const vsiProjekti = await poisciAktivneProjekte(home);

  let racunalnik: string | null = null;
  const privzetiRac = path.join(home, ".gemini/antigravity/scratch/lina-racunalnik-0214");
  if (existsSync(privzetiRac)) {
    racunalnik = privzetiRac;
  } else {
    racunalnik = vsiProjekti.find((p) => path.basename(p).startsWith("lina-racunalnik") && !p.includes("-delo-")) ?? null;
  }

  let telefon: string | null = null;
  const privzetiTel = path.join(home, ".gemini/antigravity/scratch/lina-android-0214");
  if (existsSync(privzetiTel)) {
    telefon = privzetiTel;
  } else {
    telefon = vsiProjekti.find((p) => (path.basename(p).startsWith("lina-android") || path.basename(p).startsWith("openline")) && !p.includes("-delo-")) ?? null;
  }

  let outputs: string | null = null;
  const privzetiOutputs = path.join(home, "Documents/Codex/2026-09-09/po/outputs");
  if (existsSync(privzetiOutputs)) {
    outputs = privzetiOutputs;
  } else {
    const najdenOutputs = vsiProjekti.find((p) => p.includes("outputs"));
    if (najdenOutputs) outputs = najdenOutputs;
  }

  const delovneKopije = vsiProjekti.filter((p) => p.includes("-delo-"));

  // Vsi ostali projekti uporabnika brez Lininih lastnih programov in zacasnih delovnih kopij
  const drugiProjekti = vsiProjekti.filter((p) => {
    const ime = path.basename(p);
    if (ime.startsWith("lina-racunalnik") || ime.startsWith("lina-android") || ime.includes("-delo-")) return false;
    return true;
  });

  const ciscenaPoizvedba = poizvedba?.trim();
  const ujemanja = ciscenaPoizvedba ? filtrirajProjekte(vsiProjekti, ciscenaPoizvedba) : undefined;

  return {
    racunalnik,
    telefon,
    outputs,
    delovneKopije,
    drugiProjekti,
    vsiProjekti,
    ujemanja,
    poizvedba: ciscenaPoizvedba || undefined,
  };
}

const KODA = String.raw`(?:kod(?:a|e|i|o)(?!\p{L})(?!\s+za\s+(?!program|aplikacij|projekt|lin|safeer|brskalnik|telefon|ra[cč]unalnik))|source(?!\p{L})|repozitorij|program|progrsm|projekt|aplikacij)`;
/** Med »kje je« in »koda« sme stati samo opis kode: »kje je gumb v tem programu« in »kje dobim program za rezanje« nista vprašanji o njeni poti. */
const OPIS = String.raw`(?:(?:[zž]e|zdaj|pa|sploh|to[cč]no|vsa|cel\p{L}*|nov\p{L}*|star\p{L}*|zadnj\p{L}*|lokaln\p{L}*|moj\p{L}*|tvoj\p{L}*|svoj\p{L}*|na[sš]\p{L}*|tist\p{L}*|t[aeoi]|tega|izvorn\p{L}*|linin\p{L}*|map[aeio]|kopij\p{L}*|shran\p{L}*|od|s|z)\s+){0,5}`;
const KJE_KODA = new RegExp(String.raw`(?<!\p{L})(?:kje|v kater\p{L}* map\p{L}*)\s+(?:(?:se|pa|to)\s+)?(?:je|so|nahaja\p{L}*|le[zž]i\p{L}*|i?mam|ima[sš]?|i?ma|sem|najdem)\s+${OPIS}${KODA}`, "u");
const POT_DO_KODE = new RegExp(String.raw`(?<!\p{L})(?:pot(?:i|jo)?|lokacij\p{L}*|map\p{L}?)\s+(?:tudi\s+)?(?:(?:do|od|s|z)\s+)?${OPIS}(?!projekti(?!\p{L}))${KODA}`, "u");

/**
 * Prepozna, ali lastnik vprasa po poti ali lokaciji kode (svojih programov ali drugih programov na sistemu).
 */
export function vprasanjeOPotiKode(besedilo: string): boolean {
  const b = besedilo.trim().toLowerCase();
  if (!b) return false;

  if (KJE_KODA.test(b) || POT_DO_KODE.test(b)) {
    // ukaz za delo (naredi, ustvari, napisi, izboljsaj ...) brez izrecnega vprasanja po poti ni iskanje poti: gre za nalogo (lastnik 12. 12. 2026)
    if (/\b(?:naredi|ustvari|napi[sš]i|pripravi|izbolj[sš]aj|analiziraj|za[zž]eni|po[zž]eni|dodaj|popravi|razvij|zgradi|oblikuj|skiciraj)\b/i.test(b) && !/\bkje\b|\bpot\s+do\b|\bkak[sš]n\w*\s+pot|v\s+kateri\s+map|lokacij/i.test(b)) return false;
    if (/ustvari.*kopij|naredi.*kopij|odstrani.*kopij/i.test(b)) return false;
    if (/razli[cč]ic/i.test(b) && !/pot|map|kod/i.test(b)) return false;
    return true;
  }
  return false;
}

/**
 * Sestavi jasen in avtoritativen odgovor z natancnimi potmi do izvorne kode (Linine ali drugih programov lastnika).
 */
export function odgovorOIzvorniKodi(info: InformacijeOKodi, poizvedba?: string): string {
  const iskana = poizvedba?.trim() ?? info.poizvedba;

  // 1. Primer: poizvedba po konkretnem programu z najdenimi zadetki
  if (iskana && info.ujemanja && info.ujemanja.length > 0) {
    const deli: string[] = [
      `Našla sem kodo programa »${iskana}« na tem računalniku:`,
    ];
    for (const u of info.ujemanja) {
      deli.push(`• ${path.basename(u)}: ${u}`);
    }
    deli.push("Pot lahko takoj uporabim za pregled, urejanje ali zagon nalog.");
    return deli.join("\n");
  }

  // 2. Primer: poizvedba po konkretnem programu brez zadetkov
  if (iskana && (!info.ujemanja || info.ujemanja.length === 0)) {
    return (
      `Iskala sem program ali projekt »${iskana}«, vendar ga v običajnih mapah nisem našla.\n` +
      `Na računalniku sem skupaj našla ${info.vsiProjekti.length} projektov (v Namizje, safeer-delo, scratch, Projects). ` +
      `Lahko mi poveste natančnejše ime mape.`
    );
  }

  // 3. Primer: splošno vprašanje o kodi, lastnih programih in drugih programih lastnika
  const deli: string[] = [
    "Da, točno vem, kje se nahaja izvorna koda. Tako kot do svojih programov poznam in samodejno najdem pot tudi do vseh ostalih vaših programov in projektov na tem računalniku:",
    "",
    "1. Moji programi (Lina 2 & Android):",
  ];

  if (info.racunalnik) {
    deli.push(`• Računalnik (Lina 2 / lupina deb): ${info.racunalnik}`);
  }
  if (info.telefon) {
    deli.push(`• Telefon (Lina Android / aplikacija apk): ${info.telefon}`);
  }
  if (info.outputs) {
    deli.push(`• Izhodni paketi in posodobitve: ${info.outputs}`);
  }
  if (info.delovneKopije.length > 0) {
    deli.push(`• Aktivne delovne kopije:\n  ${info.delovneKopije.map((d) => `– ${d}`).join("\n  ")}`);
  }

  if (info.drugiProjekti.length > 0) {
    deli.push("");
    deli.push(`2. Drugi vaši programi in projekti (${info.drugiProjekti.length} najdenih na sistemu):`);
    const izbrani = info.drugiProjekti.slice(0, 10);
    for (const p of izbrani) {
      deli.push(`• ${path.basename(p)}: ${p}`);
    }
    if (info.drugiProjekti.length > 10) {
      deli.push(`  ... in še ${info.drugiProjekti.length - 10} drugih projektov.`);
    }
  }

  deli.push("");
  deli.push("Poti vedno samodejno najdem in razrešim, zato me zanje ni treba nikoli spraševati. Za katerikoli program mi le povejte ime (npr. safeer-cast, agent_server, brskalnik) in ga takoj uporabim!");
  return deli.join("\n");
}

