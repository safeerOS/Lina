/**
 * F5 lokalni Whisper (whisper.cpp) kot izbira za prepis glasu v pogovoru namesto whisper-1 v oblaku (nacrt Freefall, vrstica »Glas«).
 * Vzorec lokalni-mozgani.server.ts: stalna mapa <podatki Line>/whisper, pripeta tabela (revizija, velikost, SHA-256), model se
 * preveri PRED uporabo. Zagon brez lupine (execFile), stalne poti, argumenti brez besedila uporabnika.
 * PRENOS MODELA IN PREVOD whisper.cpp POTREBUJETA LASTNIKOV »DA« (ODLOCITVE 17. 12. 2026: »Whisper model šele po da za prenos«):
 * ta modul in vmesnik samo PRIPRAVITA ukaz za lastnika (ukazNamestitve); nicesar ne preneseta in ne zazeneta sama.
 * Privzeto izklopljeno (izbira lastnika), ker zahteva prenos; dokler ni izbran, ostane prepis kot doslej.
 * Izbran pomeni brez oblaka: ce ni pripravljen ali odpove, uporabnik dobi napako z razlogom, posnetek ostane na racunalniku.
 * Izmerjeno 17. 12. 2026 na obremenjenem prenosniku samo s procesorjem: 41-65 s za 6 s govora (primerno le z mocno graficno kartico).
 * Komentarji so brez sumnikov.
 */
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { access, stat, unlink, writeFile } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { requireOwner } from "./auth.server.ts";
import { vsotaEnaka } from "./gcloud-namestitev.server.ts";
import { koncnicaZa, NAJDALJSI_POSNETEK_S, ROK_PRETVORBE_MS } from "./rsdo-motor.server.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

const MAPA = "whisper";
const NASTAVITVE = "whisper-lokalno.json";
export const BINARKA = "whisper-cli";
const ROK_PREPISA_MS = 60_000;

export type ModelWhisper = { datoteka: string; sha256: string; velikost: number; repo: string; revizija: string };
/** Pripeto 17. 12. 2026 iz metapodatkov Hugging Face (lfs oid = SHA-256); model ni bil prenesen. */
export const MODEL_WHISPER: ModelWhisper = {
  datoteka: "ggml-large-v3-turbo-q5_0.bin",
  sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
  velikost: 574_041_195,
  repo: "ggerganov/whisper.cpp",
  revizija: "5359861c739e955e79d9a303bcbc70fb988958b1",
};
/** Izvorna koda whisper.cpp (oznaka izdaje; zastavice -m -f -l -nt -np -t preverjene v examples/cli/cli.cpp te oznake). */
export const IZDAJA_WHISPER_CPP = "v1.9.6";
const COMMIT_WHISPER_CPP = "96ec4d9823e9d0211944172da35f9f29134af990";

export type Izvajalec = (program: string, args: string[], rokMs: number) => Promise<{ koda: number; izhod: string }>;
const izvajalecPrivzeti: Izvajalec = (program, args, rokMs) =>
  new Promise((resolve) => {
    execFile(program, args, { timeout: rokMs, maxBuffer: 1024 * 1024, shell: false, windowsHide: true }, (napaka, stdout) => {
      resolve({ koda: napaka ? 1 : 0, izhod: String(stdout ?? "") });
    });
  });

/** jezik: jezik vmesnika od odjemalca (nezaupan); v argument gre samo vrednost s seznama JEZIKI. */
export type OdvisnostiWhisper = { izvajalec?: Izvajalec; ffmpeg?: string; model?: ModelWhisper; jezik?: unknown };
const JEZIKI = ["sl", "en"] as const;

export function korenWhisper(dir?: string): string {
  return path.join(resolveDataDir(dir), MAPA);
}

/** Preverjena vsota velja, dokler se ne spremenita velikost ali cas spremembe (0,5 GB ne bere ob vsakem izreku). */
const preverjeno = new Map<string, boolean>();

async function modelPreverjen(pot: string, m: ModelWhisper): Promise<boolean> {
  try {
    const s = await stat(pot);
    if (!s.isFile() || s.size !== m.velikost) return false;
    const kljuc = `${pot}|${s.size}|${s.mtimeMs}|${m.sha256}`;
    const prej = preverjeno.get(kljuc);
    if (prej !== undefined) return prej;
    const h = createHash("sha256");
    await pipeline(createReadStream(pot), h);
    const ok = vsotaEnaka(h.digest("hex"), m.sha256);
    preverjeno.set(kljuc, ok);
    return ok;
  } catch {
    return false;
  }
}

export type StanjeWhisper = { binarka: boolean; model: boolean; pripravljen: boolean; izbran: boolean; datoteka: string; velikost: number };

export async function stanjeWhisperja(dir?: string, odv: OdvisnostiWhisper = {}): Promise<StanjeWhisper> {
  const k = korenWhisper(dir);
  const m = odv.model ?? MODEL_WHISPER;
  const binarka = await access(path.join(k, BINARKA), constants.X_OK).then(() => true, () => false);
  const model = await modelPreverjen(path.join(k, m.datoteka), m);
  return { binarka, model, pripravljen: binarka && model, izbran: await whisperIzbran(dir), datoteka: m.datoteka, velikost: m.velikost };
}

export async function whisperIzbran(dir?: string): Promise<boolean> {
  try {
    return (await readJsonFile<{ izbran?: unknown }>(resolveDataDir(dir), NASTAVITVE))?.izbran === true;
  } catch {
    // pokvarjen zapis izbire ne sme tiho pomeniti oblaka: velja kot izbran, dokler ga lastnik v Nastavitvah ne nastavi znova
    return true;
  }
}

export async function nastaviWhisper(izbran: unknown, token: string | null, dir?: string): Promise<StanjeWhisper> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (typeof izbran !== "boolean") throw new Error("Neveljavna nastavitev.");
  await writeJson(root, NASTAVITVE, { izbran });
  return stanjeWhisperja(root);
}

export async function preberiStanjeWhisperja(token: string | null, dir?: string): Promise<StanjeWhisper & { ukaz: string }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return { ...(await stanjeWhisperja(root)), ukaz: ukazNamestitve(root) };
}

const narekovaj = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * Ukaz za lastnika (prikaz in kopiranje v vmesniku). NIKOLI se ne izvede iz Line: prenos 574 MB modela in prevod whisper.cpp
 * potrebujeta lastnikov izrecni »da« (pravilo lastnika: brez prenosa modela brez potrditve).
 */
export function ukazNamestitve(dir?: string, m: ModelWhisper = MODEL_WHISPER): string {
  const k = narekovaj(korenWhisper(dir));
  const url = `https://huggingface.co/${m.repo}/resolve/${m.revizija}/${m.datoteka}`;
  return [
    `mkdir -p ${k} && cd ${k}`,
    `git clone --depth 1 --branch ${IZDAJA_WHISPER_CPP} https://github.com/ggml-org/whisper.cpp izvor`,
    `test "$(git -C izvor rev-parse HEAD)" = ${COMMIT_WHISPER_CPP}`,
    "cmake -S izvor -B izvor/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF",
    `cmake --build izvor/build -j --target ${BINARKA} && cp izvor/build/bin/${BINARKA} ./${BINARKA}`,
    `curl -L --fail -o ${m.datoteka} ${url}`,
    `echo '${m.sha256}  ${m.datoteka}' | sha256sum -c -`,
  ].join(" &&\n");
}

const NE_V_OBLAK = "Posnetek ni šel v oblak. Izbiro lahko izklopite v Nastavitvah.";

/** Prepis z lokalnim Whisperjem; null = ni izbran (samo takrat gre klicatelj po obicajni poti v oblak). Vse drugo je besedilo ali napaka z razlogom. */
export async function prepisiWhisperCeIzbran(zvok: Buffer, mime: string, dir?: string, odv: OdvisnostiWhisper = {}): Promise<{ besedilo: string } | { napaka: string } | null> {
  // izbira najprej: neizbran model se ne bere (0,5 GB za vsoto)
  if (!(await whisperIzbran(dir))) return null;
  const st = await stanjeWhisperja(dir, odv);
  if (!st.pripravljen) {
    const manjka = [st.binarka ? "" : "program whisper.cpp", st.model ? "" : `preverjen model ${st.datoteka}`].filter(Boolean).join(" in ");
    return { napaka: `Lokalni Whisper je izbran, a ni pripravljen: manjka ${manjka}. ${NE_V_OBLAK}` };
  }
  const odpoved = { napaka: `Lokalni prepis z Whisperjem ni uspel ali je trajal predolgo. ${NE_V_OBLAK}` };
  const jezik = JEZIKI.find((j) => j === odv.jezik) ?? (await razresiJezikUporabnika(dir));
  const k = korenWhisper(dir);
  const izv = odv.izvajalec ?? izvajalecPrivzeti;
  const ime = path.join(tmpdir(), `lina-whisper-${randomBytes(8).toString("hex")}`);
  const vhod = `${ime}.${koncnicaZa(mime)}`;
  const wav = `${ime}-16k.wav`;
  try {
    await writeFile(vhod, zvok, { mode: 0o600, flag: "wx" });
    const p = await izv(odv.ffmpeg ?? "ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i", vhod, "-t", String(NAJDALJSI_POSNETEK_S), "-ac", "1", "-ar", "16000", wav], ROK_PRETVORBE_MS);
    if (p.koda !== 0) return odpoved;
    const niti = String(Math.max(1, Math.min(8, availableParallelism() - 1)));
    const r = await izv(path.join(k, BINARKA), ["-m", path.join(k, st.datoteka), "-f", wav, "-l", jezik, "-nt", "-np", "-t", niti], ROK_PREPISA_MS);
    if (r.koda !== 0) return odpoved;
    // oznake brez govora ([BLANK_AUDIO], [glasba]) niso besedilo lastnika
    return { besedilo: r.izhod.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim() };
  } catch {
    return odpoved;
  } finally {
    await unlink(vhod).catch(() => undefined);
    await unlink(wav).catch(() => undefined);
  }
}
