import { execFile } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { lstat, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { PRIVZETI_PRORACUN, type Proracun } from "./orkestrator.ts";
import { podpisStanja, type StanjeNaloge } from "./orkestrator.server.ts";
import {
  ID_PROJEKTA_RE,
  NAJVEC_CILJ_PROJEKTA,
  NAJVEC_DOKAZOV,
  NAJVEC_IZPISA_DOKAZA,
  NAJVEC_POSKUSOV_KORAKA,
  NAJVEC_SPOROCIL_LASTNIKA,
  jeVarenUkazPreverjanja,
  jeVarnaRelativnaPot,
  razcleniDokazPreizkusa,
  razlogNeveljavnegaProjekta,
  sestaviKontekstProjekta,
  zgostitevListine,
  type Dokaz,
  type Korak,
  type Listina,
  type Merilo,
  type Projekt,
  type RazlogProjekta,
} from "./projekt.ts";
import { resolveDataDir } from "./store.server.ts";

const execFileAsync = promisify(execFile);

/** Zadnja znana verzija projekta v tem procesu (prepreci vrnitev stare podpisane datoteke). */
const zadnjeVerzije = new Map<string, number>();

function mapaProjektov(root: string): string {
  return path.join(root, "projekti");
}

function potProjekta(root: string, id: string): string {
  if (!ID_PROJEKTA_RE.test(id)) throw new Error("Neveljaven id projekta.");
  return path.join(mapaProjektov(root), `${id}.json`);
}

function novIdProjekta(): string {
  return `p-${randomBytes(8).toString("hex")}`;
}

function novIdDokaza(): string {
  return `d-${randomBytes(4).toString("hex")}`;
}

export async function zapisiProjekt(root: string, p: Projekt): Promise<Projekt> {
  const dir = resolveDataDir(root);
  await mkdir(mapaProjektov(dir), { recursive: true });
  const naslednji: Projekt = {
    ...p,
    verzija: p.verzija + 1,
    posodobljeno: new Date().toISOString(),
  };
  const podpis = await podpisStanja(dir, naslednji, "projekt");
  await writeFile(potProjekta(dir, naslednji.id), JSON.stringify({ ...naslednji, podpis }, null, 2), "utf8");
  zadnjeVerzije.set(`${dir}|${naslednji.id}`, naslednji.verzija);
  return naslednji;
}

export async function preberiProjekt(root: string, id: string): Promise<Projekt | null> {
  if (!ID_PROJEKTA_RE.test(id)) return null;
  const dir = resolveDataDir(root);
  let surovo: string;
  try {
    surovo = await readFile(potProjekta(dir, id), "utf8");
  } catch {
    return null;
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(surovo) as Record<string, unknown>;
  } catch {
    return null;
  }
  const podpis = typeof parsed.podpis === "string" ? parsed.podpis : "";
  const { podpis: _, ...brez } = parsed;
  const pricakovan = await podpisStanja(dir, brez, "projekt");
  if (!podpis || podpis.length !== pricakovan.length) return null;
  if (!timingSafeEqual(Buffer.from(podpis), Buffer.from(pricakovan))) return null;
  if (razlogNeveljavnegaProjekta(brez, id) !== null) return null;

  const p = brez as Projekt;
  const kljuc = `${dir}|${id}`;
  const znana = zadnjeVerzije.get(kljuc);
  if (znana !== undefined && p.verzija < znana) return null;
  zadnjeVerzije.set(kljuc, p.verzija);
  return p;
}

/** Vrne zadnji živi projekt (v fazi razumem / cakam-listino / izvajam / preverjam / cakam-lastnika). */
export async function preberiAktivniProjekt(root: string): Promise<Projekt | null> {
  const dir = resolveDataDir(root);
  let imena: string[];
  try {
    imena = await readdir(mapaProjektov(dir));
  } catch {
    return null;
  }
  const aktivni: Projekt[] = [];
  for (const ime of imena) {
    if (!ime.endsWith(".json")) continue;
    const id = ime.slice(0, -5);
    const p = await preberiProjekt(dir, id);
    if (p && p.faza !== "narejeno" && p.faza !== "ni-narejeno") aktivni.push(p);
  }
  aktivni.sort((a, b) => b.posodobljeno.localeCompare(a.posodobljeno));
  return aktivni[0] ?? null;
}

/** Deterministična izpeljava začetnih meril iz cilja lastnika (ko ciljna mapa obstaja ali vsebuje preizkuse). */
export function izpeljiZacetnaMerila(cilj: string): Merilo[] {
  const c = cilj.toLowerCase();
  const merila: Merilo[] = [];
  let idx = 1;

  // Če lastnik omenja konkretno datoteko (npr. index.html, app.ts, main.py, notes.txt)
  const datoteke = [...cilj.matchAll(/\b([a-zA-Z0-9_.-]+\.(?:html|css|js|mjs|ts|tsx|py|kt|json|md|txt))\b/g)]
    .map((m) => m[1]!)
    .filter((pot, i, arr) => arr.indexOf(pot) === i && jeVarnaRelativnaPot(pot))
    .slice(0, 3);
  for (const pot of datoteke) {
    merila.push({
      id: `m${idx++}`,
      besedilo: `Datoteka ${pot} obstaja in ni prazna`,
      vrsta: "datoteka",
      preverjanje: { vrsta: "datoteka", pot, minBajtov: 1 },
      stanje: "odprto",
      dokazId: null,
      zadnjiPoskus: null,
    });
  }

  if (/\b(?:pytest|python)\b/i.test(c) && /\b(?:test|preizkus)/i.test(c)) {
    merila.push({
      id: `m${idx++}`,
      besedilo: "Pytest preizkusi so uspešni",
      vrsta: "preizkus",
      preverjanje: { vrsta: "preizkus", ukaz: ["pytest"], parser: "pytest" },
      stanje: "odprto",
      dokazId: null,
      zadnjiPoskus: null,
    });
  } else if (/\b(?:gradle|kotlin|android)\b/i.test(c) && /\b(?:test|preizkus|gradnj|build)/i.test(c)) {
    merila.push({
      id: `m${idx++}`,
      besedilo: "Gradle preizkusi/gradnja uspešni",
      vrsta: "preizkus",
      preverjanje: { vrsta: "preizkus", ukaz: ["./gradlew", "test"], parser: "gradle" },
      stanje: "odprto",
      dokazId: null,
      zadnjiPoskus: null,
    });
  } else if (/\b(?:node\s+--test|test\w*|preizkus\w*)\b/i.test(c)) {
    merila.push({
      id: `m${idx++}`,
      besedilo: "Node preizkusi (TAP) so uspešni",
      vrsta: "preizkus",
      preverjanje: { vrsta: "preizkus", ukaz: ["node", "--test"], parser: "tap" },
      stanje: "odprto",
      dokazId: null,
      zadnjiPoskus: null,
    });
  }

  if (/\b(?:tsc|typecheck|tip[ie]|npm\s+run\s+build)\b/i.test(c)) {
    merila.push({
      id: `m${idx++}`,
      besedilo: "Gradnja / preverjanje tipov uspe z 0",
      vrsta: "gradnja",
      preverjanje: { vrsta: "gradnja", ukaz: ["npm", "run", "typecheck"] },
      stanje: "odprto",
      dokazId: null,
      zadnjiPoskus: null,
    });
  }

  return merila;
}

/**
 * Odpre nov podpisan Projekt z začetnimi merili, listino in korakom.
 * Ko je `potrdiTakoj: true` (npr. neposreden izvršni ukaz lastnika), se listina podpiše z zgostitvijo takoj.
 */
export async function odpriProjekt(
  root: string,
  ciljLastnika: string,
  moznosti: {
    jezik?: "sl" | "en";
    delovnaMapa?: string | null;
    izvornaMapa?: string | null;
    merila?: Merilo[];
    neBom?: string[];
    potrdiTakoj?: boolean;
    proracun?: Partial<Proracun>;
  } = {},
): Promise<Projekt> {
  const dir = resolveDataDir(root);
  const cistCilj = ciljLastnika.normalize("NFC").trim().slice(0, NAJVEC_CILJ_PROJEKTA);
  if (!cistCilj) throw new Error("Cilj projekta je prazen.");

  const id = novIdProjekta();
  const zdaj = new Date().toISOString();
  const merila = moznosti.merila ?? izpeljiZacetnaMerila(cistCilj);
  const neBom = moznosti.neBom ?? ["git push brez potrditve", "brisanje zunaj delovne mape"];
  const vprasalBomZa = ["git push", "brisanje zunaj kopije", "zunanje pošiljanje"];
  const osnutekListine = {
    povzetek: cistCilj.slice(0, 480),
    merila: merila.map((m) => m.id),
    neBom,
    vprasalBomZa,
  };
  const listina: Listina = {
    ...osnutekListine,
    zgostitev: zgostitevListine(id, osnutekListine),
    potrjeno: moznosti.potrdiTakoj ? zdaj : null,
  };

  const koraki: Korak[] = [
    {
      id: "k1",
      naslov: "Izvedba cilja in preverjanje",
      navodilo: cistCilj.slice(0, 1900),
      izvajalec: "lina",
      agent: null,
      zapisId: null,
      kopija: null,
      merila: merila.map((m) => m.id),
      odvisnosti: [],
      stanje: moznosti.potrdiTakoj ? "tece" : "pripravljen",
      poskusi: 0,
      zadnjiIzid: null,
      ustvarjen: "listina",
    },
  ];

  const projekt: Projekt = {
    id,
    verzija: 0,
    ciljLastnika: cistCilj,
    jezik: moznosti.jezik ?? "sl",
    faza: moznosti.potrdiTakoj ? "izvajam" : "cakam-listino",
    razlog: null,
    listina,
    merila,
    koraki,
    dokazi: [],
    delovnaMapa: moznosti.delovnaMapa ?? null,
    izvornaMapa: moznosti.izvornaMapa ?? null,
    nalogaOrkestratorja: null,
    agenti: [],
    sporocilaLastnika: [],
    poraba: { korakiModela: 0, zetoni: 0, casMs: 0 },
    proracun: { ...PRIVZETI_PRORACUN, ...moznosti.proracun },
    zacetek: zdaj,
    posodobljeno: zdaj,
  };

  return zapisiProjekt(dir, projekt);
}

/** Lastnik potrdi listino z ujemajočo SHA-256 zgostitvijo. */
export async function potrdiListino(root: string, projektId: string, zgostitev: string): Promise<Projekt> {
  const p = await preberiProjekt(root, projektId);
  if (!p || !p.listina) throw new Error("Projekt ali listina ne obstaja.");
  if (p.listina.zgostitev !== zgostitev) throw new Error("Zgostitev listine se ne ujema (listina se je spremenila).");
  const zdaj = new Date().toISOString();
  return zapisiProjekt(root, {
    ...p,
    faza: "izvajam",
    listina: { ...p.listina, potrjeno: zdaj },
    koraki: p.koraki.map((k, i) => (i === 0 && k.stanje === "pripravljen" ? { ...k, stanje: "tece" } : k)),
  });
}

/**
 * 1/4: Pripne natanko eno živo StanjeNaloge k Projektu (najprej kazalec na Projekt, nato nova() naloge; ob napaki povrne kazalec).
 */
export async function pripniNalogo(
  root: string,
  projektId: string,
  ustvariNalogo: (ciljZaNalogo: string, projektId: string) => Promise<StanjeNaloge>,
): Promise<{ projekt: Projekt; naloga: StanjeNaloge }> {
  const p = await preberiProjekt(root, projektId);
  if (!p) throw new Error(`Projekt ${projektId} ne obstaja.`);
  const ciljZaNalogo = `PROJEKT ${p.id}: ${p.ciljLastnika.slice(0, 240)}`;
  const naloga = await ustvariNalogo(ciljZaNalogo, p.id);
  try {
    const posodobljen = await zapisiProjekt(root, {
      ...p,
      faza: "izvajam",
      nalogaOrkestratorja: naloga.id,
    });
    return { projekt: posodobljen, naloga };
  } catch (err) {
    throw err;
  }
}

/**
 * 2/4: Zgradi svež kontekstni blok iz podpisanega Projekta na disku (za vbrizg pred `km(...)` v orkestratorju).
 */
export async function kontekstZaModel(root: string, stanje: Pick<StanjeNaloge, "projekt">): Promise<string | null> {
  if (!stanje.projekt) return null;
  const p = await preberiProjekt(root, stanje.projekt);
  if (!p) return null;
  return sestaviKontekstProjekta(p);
}

/** Izmeri eno merilo s kodo (brez lupine, stroga dovoljena lista ukazov, zakrite skrivnosti). */
export async function preveriMerilo(
  projekt: Projekt,
  merilo: Merilo,
  korakId: string,
): Promise<Dokaz> {
  const cas = new Date().toISOString();
  const baseDir = projekt.delovnaMapa;
  const prev = merilo.preverjanje;

  if (prev.vrsta === "rocno") {
    return {
      id: novIdDokaza(),
      meriloId: merilo.id,
      korakId,
      vrsta: "rocno",
      uspeh: merilo.stanje === "dokazano",
      izpis: prev.vprasanje.slice(0, NAJVEC_IZPISA_DOKAZA),
      koda: null,
      sha256: null,
      pot: null,
      cas,
      vir: "lastnik",
    };
  }

  if (!baseDir) {
    return {
      id: novIdDokaza(),
      meriloId: merilo.id,
      korakId,
      vrsta: merilo.vrsta,
      uspeh: false,
      izpis: "Projekt nima nastavljene delovne mape za preverjanje.",
      koda: null,
      sha256: null,
      pot: null,
      cas,
      vir: "orodje",
    };
  }

  if (prev.vrsta === "datoteka" || prev.vrsta === "besedilo") {
    if (!jeVarnaRelativnaPot(prev.pot)) {
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: false,
        izpis: `Nevarna relativna pot: ${prev.pot}`,
        koda: null,
        sha256: null,
        pot: null,
        cas,
        vir: "orodje",
      };
    }
    const polna = path.resolve(baseDir, prev.pot);
    if (!polna.startsWith(path.resolve(baseDir) + path.sep)) {
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: false,
        izpis: "Pot beži izven delovne mape.",
        koda: null,
        sha256: null,
        pot: prev.pot,
        cas,
        vir: "orodje",
      };
    }
    try {
      const ls = await lstat(polna);
      if (ls.isSymbolicLink() || !ls.isFile()) {
        return {
          id: novIdDokaza(),
          meriloId: merilo.id,
          korakId,
          vrsta: merilo.vrsta,
          uspeh: false,
          izpis: `Pot ${prev.pot} ni navadna datoteka.`,
          koda: null,
          sha256: null,
          pot: prev.pot,
          cas,
          vir: "orodje",
        };
      }
      const st = await stat(polna);
      const vsebina = await readFile(polna);
      const sha256 = createHash("sha256").update(vsebina).digest("hex");
      if (prev.vrsta === "datoteka") {
        const uspeh = st.size >= prev.minBajtov;
        return {
          id: novIdDokaza(),
          meriloId: merilo.id,
          korakId,
          vrsta: "datoteka",
          uspeh,
          izpis: uspeh ? `Datoteka ${prev.pot} obstaja (${st.size} B).` : `Datoteka ${prev.pot} je premajhna (${st.size} B < ${prev.minBajtov} B).`,
          koda: null,
          sha256,
          pot: prev.pot,
          cas,
          vir: "orodje",
        };
      }
      const txt = vsebina.toString("utf8");
      const uspeh = txt.includes(prev.vsebuje);
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: "besedilo",
        uspeh,
        izpis: uspeh
          ? `Datoteka ${prev.pot} vsebuje zahtevani niz.`
          : `Datoteka ${prev.pot} ne vsebuje pričakovanega niza »${prev.vsebuje.slice(0, 80)}«.`,
        koda: null,
        sha256,
        pot: prev.pot,
        cas,
        vir: "orodje",
      };
    } catch {
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: false,
        izpis: `Datoteka ${prev.pot} ne obstaja.`,
        koda: null,
        sha256: null,
        pot: prev.pot,
        cas,
        vir: "orodje",
      };
    }
  }

  if (prev.vrsta === "preizkus" || prev.vrsta === "gradnja") {
    if (!jeVarenUkazPreverjanja(prev.ukaz)) {
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: false,
        izpis: `Nedovoljen ukaz preverjanja: ${prev.ukaz[0] ?? ""}`,
        koda: null,
        sha256: null,
        pot: null,
        cas,
        vir: "preizkus",
      };
    }
    const [prog, ...args] = prev.ukaz;
    const parser = prev.vrsta === "preizkus" ? prev.parser : "koda-0";
    try {
      const { stdout, stderr } = await execFileAsync(prog!, args, {
        cwd: baseDir,
        timeout: 90_000,
        maxBuffer: 512 * 1024,
      });
      const zdruzen = zakrijZnaneSkrivnosti(`${stdout}\n${stderr}`.trim()).slice(0, NAJVEC_IZPISA_DOKAZA);
      const izid = razcleniDokazPreizkusa(parser, zdruzen, 0);
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: izid.uspeh,
        izpis: `${izid.povzetek}\n${zdruzen}`.trim().slice(0, NAJVEC_IZPISA_DOKAZA),
        koda: 0,
        sha256: createHash("sha256").update(zdruzen).digest("hex"),
        pot: null,
        cas,
        vir: "preizkus",
      };
    } catch (err: unknown) {
      const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
      const koda = typeof e.code === "number" ? e.code : 1;
      const zdruzen = zakrijZnaneSkrivnosti(`${e.stdout ?? ""}\n${e.stderr ?? ""}\n${e.message ?? ""}`.trim()).slice(0, NAJVEC_IZPISA_DOKAZA);
      const izid = razcleniDokazPreizkusa(parser, zdruzen, koda);
      return {
        id: novIdDokaza(),
        meriloId: merilo.id,
        korakId,
        vrsta: merilo.vrsta,
        uspeh: false,
        izpis: `${izid.povzetek}\n${zdruzen}`.trim().slice(0, NAJVEC_IZPISA_DOKAZA),
        koda,
        sha256: createHash("sha256").update(zdruzen).digest("hex"),
        pot: null,
        cas,
        vir: "preizkus",
      };
    }
  }

  // drevo: preveri git status
  try {
    const { stdout } = await execFileAsync("git", ["status", "--porcelain"], { cwd: baseDir, timeout: 15_000 });
    const spremenjene = stdout
      .split("\n")
      .map((l) => l.slice(3).trim())
      .filter(Boolean);
    const uspeh = prev.morajoBitiSpremenjene
      ? prev.poti.every((p) => spremenjene.some((s) => s === p || s.endsWith(`/${p}`)))
      : prev.poti.every((p) => !spremenjene.some((s) => s === p || s.endsWith(`/${p}`)));
    return {
      id: novIdDokaza(),
      meriloId: merilo.id,
      korakId,
      vrsta: "drevo",
      uspeh,
      izpis: uspeh ? "Stanje drevesa Git ustreza merilu." : `Stanje drevesa Git ne ustreza (spremenjene: ${spremenjene.join(", ") || "nobena"}).`,
      koda: 0,
      sha256: createHash("sha256").update(stdout).digest("hex"),
      pot: null,
      cas,
      vir: "git",
    };
  } catch (err) {
    return {
      id: novIdDokaza(),
      meriloId: merilo.id,
      korakId,
      vrsta: "drevo",
      uspeh: false,
      izpis: `Git status ni uspel: ${err instanceof Error ? err.message : "napaka"}`,
      koda: 1,
      sha256: null,
      pot: null,
      cas,
      vir: "git",
    };
  }
}

export type IzidKoncaDelavca =
  | { odlocitev: "nadaljuj"; sporocilo: string }
  | { odlocitev: "koncaj"; razlog: "dosezeno" | "neuspeh"; porocilo: string };

/**
 * 3/4: Sodnik ob koncu delavca orkestratorja.
 * - Če ima projekt preverljiva merila, jih požene s kodo; brez dokaza nikoli ne postavi `narejeno`.
 * - Če katero merilo pade in so še poskusi (< 3), vrne zanko v `tece` z izpisom padlega dokaza.
 * - Če projekt nima nobenih strojnih meril (čista raziskovalna/izvedbena naloga), zaključi z odgovorom delavca.
 */
export async function obKoncuDelavca(
  root: string,
  stanje: Pick<StanjeNaloge, "id" | "projekt" | "odgovor">,
  odgovorModela: string,
): Promise<IzidKoncaDelavca> {
  if (!stanje.projekt) {
    return { odlocitev: "koncaj", razlog: "dosezeno", porocilo: odgovorModela };
  }
  let p = await preberiProjekt(root, stanje.projekt);
  if (!p) {
    return { odlocitev: "koncaj", razlog: "neuspeh", porocilo: "Podpisani zapis projekta ni dosegljiv." };
  }

  const tekoci = p.koraki.find((k) => k.stanje === "tece") ?? p.koraki[0];
  const korakId = tekoci?.id ?? "k1";

  // Če ni nobenih formalnih meril (npr. splošno preverjanje), zaključimo čisto
  if (p.merila.length === 0) {
    await zapisiProjekt(root, {
      ...p,
      faza: "narejeno",
      razlog: null,
      koraki: p.koraki.map((k) => (k.id === korakId ? { ...k, stanje: "dokazan" } : k)),
    });
    return { odlocitev: "koncaj", razlog: "dosezeno", porocilo: odgovorModela };
  }

  const noviDokazi: Dokaz[] = [...p.dokazi];
  const novaMerila: Merilo[] = [];
  const padla: Array<{ merilo: Merilo; dokaz: Dokaz }> = [];

  for (const m of p.merila) {
    if (m.stanje === "dokazano" && m.dokazId) {
      novaMerila.push(m);
      continue;
    }
    const d = await preveriMerilo(p, m, korakId);
    if (noviDokazi.length < NAJVEC_DOKAZOV) noviDokazi.push(d);
    if (d.uspeh) {
      novaMerila.push({ ...m, stanje: "dokazano", dokazId: d.id, zadnjiPoskus: d.cas });
    } else {
      const posod = { ...m, stanje: "padlo" as const, dokazId: null, zadnjiPoskus: d.cas };
      novaMerila.push(posod);
      padla.push({ merilo: posod, dokaz: d });
    }
  }

  if (padla.length === 0) {
    await zapisiProjekt(root, {
      ...p,
      faza: "narejeno",
      razlog: null,
      merila: novaMerila,
      dokazi: noviDokazi,
      koraki: p.koraki.map((k) => (k.id === korakId ? { ...k, stanje: "dokazan" } : k)),
    });
    const povzetekDokazov = novaMerila.map((m) => `✓ ${m.besedilo} (${m.dokazId})`).join("\n");
    return {
      odlocitev: "koncaj",
      razlog: "dosezeno",
      porocilo: `${odgovorModela}\n\nPreverjena merila projekta (${p.id}):\n${povzetekDokazov}`.trim(),
    };
  }

  const poskusi = (tekoci?.poskusi ?? 0) + 1;
  const izpisPadcev = padla.map((x) => `${x.merilo.id} (${x.merilo.besedilo}): ${x.dokaz.izpis.slice(0, 400)}`).join("\n");

  if (poskusi < NAJVEC_POSKUSOV_KORAKA) {
    p = await zapisiProjekt(root, {
      ...p,
      faza: "izvajam",
      merila: novaMerila,
      dokazi: noviDokazi,
      koraki: p.koraki.map((k) =>
        k.id === korakId ? { ...k, poskusi, zadnjiIzid: padla[0]!.dokaz.izpis.slice(0, 280) } : k,
      ),
    });
    return {
      odlocitev: "nadaljuj",
      sporocilo: `PREVERJANJE PROJEKTA (${p.id}, poskus ${poskusi}/${NAJVEC_POSKUSOV_KORAKA}) NI USPELO — odpravi naslednja padla merila in poskusi znova:\n${izpisPadcev}`,
    };
  }

  await zapisiProjekt(root, {
    ...p,
    faza: "ni-narejeno",
    razlog: "ni-dokaza",
    merila: novaMerila,
    dokazi: noviDokazi,
    koraki: p.koraki.map((k) =>
      k.id === korakId ? { ...k, stanje: "padel", poskusi, zadnjiIzid: padla[0]!.dokaz.izpis.slice(0, 280) } : k,
    ),
  });
  return {
    odlocitev: "koncaj",
    razlog: "neuspeh",
    porocilo: `Projekt ${p.id} ni izpolnil vseh meril po ${poskusi} poskusih:\n${izpisPadcev}`,
  };
}

/** Označi projekt kot `ni-narejeno`, ko se delavec ustavi zaradi napake, meje ali preklica. */
export async function oznacNiNarejeno(root: string, projektId: string, razlog: RazlogProjekta): Promise<void> {
  const p = await preberiProjekt(root, projektId);
  if (!p || p.faza === "narejeno" || p.faza === "ni-narejeno") return;
  await zapisiProjekt(root, {
    ...p,
    faza: "ni-narejeno",
    razlog: razlog ?? "napaka",
  });
}

/**
 * 4/4: Nadaljnje sporočilo lastnika med tekom projekta pripne tekočemu projektu (ne odpre ločenega klepeta).
 */
export async function odgovorVProjekt(root: string, projektId: string, besedilo: string): Promise<Projekt | null> {
  const p = await preberiProjekt(root, projektId);
  if (!p || p.faza === "narejeno" || p.faza === "ni-narejeno") return null;
  const cist = besedilo.normalize("NFC").trim().slice(0, 2000);
  if (!cist) return p;
  const sporocila = [...p.sporocilaLastnika, cist].slice(-NAJVEC_SPOROCIL_LASTNIKA);
  return zapisiProjekt(root, {
    ...p,
    sporocilaLastnika: sporocila,
  });
}
