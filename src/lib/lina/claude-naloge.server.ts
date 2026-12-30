/**
 * Lina odpre Claude Code na racunalniku z nalogo (lastnik 23. 11. 2026; AGENTS.md »Lina sama odpre Claude Code na racunalniku«).
 * Potek: predlog (lastnik v zavihku Racunalnik ali Lina z oznako v pogovoru) -> lastnik vidi mapo in CELO besedilo -> potrdi ->
 * Lina zapise <mapa>/.lina-naloge/<id>/NALOGA.md (nova mapa, nikoli prepis) in odpre terminal z ukazom `claude` in stalnim
 * pozivom (samo id). Od naloge 23 (25. 11. 2026) claude brez peskovnika tece v Lini brez okna (vprasanja-agentov.server.ts). Porocilo POROCILO.md iz iste mape se pokaze v zavihku Racunalnik kot besedilo.
 * Vsak javni ukaz zahteva sejo lastnika (requireOwner); brez gesla (lokalna seja brez prijave) sta priprava in zagon zavrnjena.
 * Brez sudo, brez --dangerously-*, brez lupine (argv, cwd = mapa). Tajnica (klici) te datoteke ne uvaza (claude-naloge.test.ts).
 *
 * Lina vodi vse agente (lastnik 24. 11. 2026): isti mehanizem za agente s seznama AGENTI (zaznani in preverjeni z zagonom brez okna),
 * prepovedane mape za Gemini/Google agente, vrsta vnaprej dodeljenih nalog (dodelitev = potrditev za en zagon, zgostitev se ob zagonu
 * preveri) z razporejevalnikom, ocena trajanja iz zgodovine, lasten opomnik in dogodek »naloga koncana« (agenti-naloge.test.ts).
 */
import { pregledOdhodnega, smeSeObrat } from "./varovala-agentov.ts";
import { najvecObratovAgentov } from "./varovala-agentov.server.ts";
import { spawn } from "node:child_process";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants, accessSync, existsSync, lstatSync, readlinkSync, realpathSync } from "node:fs";
import { lstat, mkdir, open, readdir, readFile, readlink, realpath, rmdir, statfs, unlink, writeFile } from "node:fs/promises";
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { ownerExists, requireOwner } from "./auth.server.ts";
import {
  AGENTI,
  ClaudeNalogaNapaka,
  DATOTEKA_NACRTA,
  DATOTEKA_NALOGE,
  DATOTEKA_POROCILA,
  MAPA_NALOG,
  NAJVEC_BAJTOV_NACRTA,
  NAJVEC_BAJTOV_POROCILA,
  NAJVEC_CAKAJOCIH,
  NAJVEC_CAKAJOCIH_LINE,
  NAJVEC_HKRATNIH,
  NAJVEC_ZNAKOV_NALOGE_LINE,
  NAJVEC_ZNAKOV_POTI,
  NI_PRIJAVLJEN,
  OPIS_AGENTOV,
  ROK_NALOGE_MS,
  argvAgenta,
  dogodekKoncana,
  imaNevidne,
  jeAgent,
  jeIdNaloge,
  jeNacrtovanje,
  jePotekel,
  naslednjiOpomnik,
  ocenaTrajanja,
  ocistiBesediloNaloge,
  obreziZgodovino,
  ocistiPorocilo,
  ovijNacrt,
  pogojIzOznake,
  pozivZaClaude,
  preveriMapo,
  razberiPogoj,
  razlogDovoljeneMape,
  razpored,
  stejeMedHkratne,
  pomocnikBrezPorocila,
  terminalZaseda,
  vPrepovedani,
  vsebinaNaloge,
  zgostitevNaloge,
  type AgentId,
  type DogodekNalogaKoncana,
  type IzvorNaloge,
  type Opomnik,
  type Pogoj,
  type RazlogBrezKopije,
  type RazlogNaloge,
  type StanjeNaloge,
  type VzrokBrezKopije,
  type ZapisNaloge,
} from "./claude-naloge.ts";
import {
  MAPA_DELA as MAPA_DELA_VODJE,
  NAJVEC_KROGOV,
  besediloPopravka,
  besediloSpora,
  jeArgvPreizkusa,
  jeKoncnaFaza,
  navodiloPregleda,
  oceniPrekrivanje,
  opisNapake,
  razberiNajdbe,
  vejaNaloge,
  type RazlogVodje,
  type VlogaNaloge,
  type VodjaNaloge,
} from "./claude-naloge-vodja.ts";
import {
  diffKopije,
  git as gitVodje,
  idMapeKopije,
  izvoziZdruzitev,
  posnetekSprememb,
  stanjeGita,
  jeZdruzitev,
  odstraniKopijo,
  osveziZIzvirnikom,
  odstraniPosnetek,
  pripraviPregled,
  pripraviSporMape,
  privzetoIzvedi,
  ubijDrevo,
  spremenjeneDatoteke,
  ukazZMejo,
  ustvariKopijo,
  uveljavi,
  vDelu,
  zdruzi,
  type DepsVodje,
  type Izvedi,
  type Zdruzitev,
} from "./claude-naloge-vodja.server.ts";
import { opozoriloPotrjeno } from "./opozorilo.server.ts";
import {
  besediloPredlogaTock,
  navodiloTock,
  oceniTocke,
  potVProjektu,
  povzetekTock,
  tockeNaloge,
  type IzidTocke,
  type PovzetekTock,
} from "./tocke-naloge.ts";
import { jeWindows, koncnicaIzvedljive, platformaZdaj, programPeskovnika, ukazTerminala, type Platforma } from "./platforma.server.ts";
import { jeNovProjekt, sestaviPregledProjekta } from "./pregled-projekta.server.ts";
import { kazaloZaProjekt, zapisiOpazanjeNaloge } from "./spomin-nalog.server.ts";
import { readJsonFile, resolveDataDir, writeJson, zamenjajDatoteko, zasedenoIme } from "./store.server.ts";
import { jeSistemskaMapa } from "./zapiski-mapa.server.ts";
import { casZagonaProcesa } from "./tunel.server.ts";

export type { DogodekNalogaKoncana } from "./claude-naloge.ts";
import { najdiDovoljenje, zapisiDovoljenje } from "./dovoljenja-podobne.server.ts";
import { jeTveganoDejanje } from "./dovoljenja-podobne.ts";
import { ustavljenoVse, vrataDejanja } from "./vrata-dejanj.server.ts";
import { presodiDejanje } from "./zaveza.ts";
import { zazeniVLini } from "./vprasanja-agentov.server.ts";
import { NASTAVITVE_GROKA, OKOLJE_OPENCODE, argvAcp, jeAgentAcp, modelIzNastavitev, type AgentAcp } from "./acp-odjemalec.ts";
import type { IzidAcp } from "./acp-odjemalec.ts";
import { teceAcp, ustaviAcp, zazeniAcp } from "./acp-odjemalec.server.ts";
import { GROK_DOVOLJENO, MAPA_OMREZJA_V_PESKOVNIKU, PRAVILO_GROKA, argvGrokOzadje, ciljJavni, mapaSejeGroka, ukazZPosredovalnikom } from "./grok-ozadje.ts";
import { potiTeka, ustaviGrokVOzadju, zazeniGrokVOzadju, poveziJavno, zazeniPosrednikGroka } from "./grok-ozadje.server.ts";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";

export const DATOTEKA_STANJA = "claude-naloge.json";
const NAJVEC_MAP = 10;
const NAJVEC_PREPOVEDANIH = 20;
/** Najvec dodeljenih nalog, ki cakajo pogoj (vrsta ne raste brez meje). */
const NAJVEC_DODELJENIH = 20;
const NAJVEC_UKAZOV_PREIZKUSOV = 5;

type Stanje = {
  v: 1;
  mape: string[];
  naloge: ZapisNaloge[];
  /** Stikala agentov; manjkajoc = vklopljen (lastnikova ideja: privzeto vklopljeno). */
  agenti?: Partial<Record<AgentId, boolean>>;
  /** Prepovedane mape za agente z omejenimi mapami (opencode, agy); shranjene dobesedno, preverjene po zapisu IN po realpath. */
  prepovedane?: string[];
  /** Lina kot vodja: pregledovalec (privzeto claude), ukazi preizkusov po projektu (privzeto zaznani), zdruzitve po projektu. */
  pregledovalec?: AgentId;
  preizkusi?: Record<string, string[][]>;
  zdruzitve?: Record<string, Zdruzitev>;
  /**
   * Naloga 19b N2: HMAC dovoljenih in prepovedanih map (kljucCelovitosti), vsak seznam svoj podpis. Podpise samo ukaz lastnika z geslom
   * (mape, prepovedane); ostali zapisi stanja podpis prenesejo nespremenjen, zato podtaknjen seznam ostane nepodpisan.
   */
  podpisMap?: string;
  podpisPrepovedanih?: string;
  /** Naloga 60: Lina sama da vsaki nalogi agenta svojo delovno kopijo (manjkajoc = vklopljeno, lastnikova ideja). */
  samodejneMape?: boolean;
  /** Naloga 60: najmanj prostega prostora (MB) v mapi podatkov Line za novo kopijo; pod pragom naloga caka (privzeto PRIVZETI_PRAG_MB). */
  pragProstoraMB?: number;
};

/** Naloga 60: privzeti prag prostega prostora za novo delovno kopijo (MB). */
export const PRIVZETI_PRAG_MB = 2048;

/** Zagon terminala; vrne PID, ce proces terminala po zagonu se zivi (za stetje hkratnih, N5). */
export type Zagon = (program: string, args: readonly string[], cwd: string, okolje: NodeJS.ProcessEnv) => Promise<number | void>;

/** Zagon agenta brez okna (--version, preverba prijave) z rokom; po roku je cela skupina procesov ubita. */
export type IzidPreverbe = { koda: number | null; izpis: string; potekel: boolean };
export type PreverbaZagona = (program: string, args: readonly string[], rokMs: number) => Promise<IzidPreverbe>;

/**
 * Agent ne dobi skrivnosti Line ne drugih kljucev procesa (skil lina-ukazi-agentom; drugi pregled 0.2.10, N6): SEZNAM DOVOLJENIH spremenljivk
 * (pot, dom, jezik, zaslon, seja namizja), vse drugo (ANTHROPIC_*, OPENAI_*, AWS_*, GITHUB_TOKEN, SSH_AUTH_SOCK, TWILIO_*, LINA_* ...) ostane zunaj.
 * Claude Code uporabi svojo prijavo (~/.claude), ne kljuca iz okolja Line.
 */
const DOVOLJENO_OKOLJE = /^(PATH|HOME|USER|LOGNAME|SHELL|LANG|LANGUAGE|LC_[A-Z]+|TERM|COLORTERM|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_[A-Z_]+|DBUS_SESSION_BUS_ADDRESS|TMPDIR|TZ)$/;

/** Standardne uporabniske in sistemske mape za programe (zagotavlja najdbo agentov v GUI, Electron in systemd zagonih). */
export function standardnePoti(dom: string = homedir()): string[] {
  return [
    path.join(dom, ".local/bin"),
    path.join(dom, ".kimi-code/bin"),
    path.join(dom, ".npm-global/bin"),
    path.join(dom, ".cargo/bin"),
    path.join(dom, "bin"),
    "/usr/local/bin",
    "/usr/local/sbin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
  ];
}

export function dopolniPath(pathNiz?: string, dom: string = homedir(), windows: boolean = jeWindows()): string {
  // naloga 82: na Windows bi bile /usr/bin ... mape na korenu trenutnega diska (ustvari jih lahko vsak uporabnik) pred sistemskimi
  if (windows) return pathNiz ?? "";
  const obstojece = (pathNiz ?? "").split(path.delimiter).filter(Boolean);
  const prednostne = [
    path.join(dom, ".local/bin"),
    path.join(dom, ".kimi-code/bin"),
    path.join(dom, ".npm-global/bin"),
    path.join(dom, ".cargo/bin"),
    path.join(dom, "bin"),
    "/usr/local/bin",
    "/usr/local/sbin",
  ];
  const sistemske = [
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
  ];
  const zbrane: string[] = [];
  // naloga 38: sistemske mape NAJPREJ, uporabniske (pisljive za vsak proces uporabnika) na konec - bwrap, git, adb se ne zamenjajo
  for (const p of [...prednostne.filter((x) => x.startsWith("/usr/")), ...sistemske]) {
    if (!zbrane.includes(p)) zbrane.push(p);
  }
  for (const p of obstojece) {
    if (!zbrane.includes(p)) zbrane.push(p);
  }
  for (const p of prednostne) {
    if (!zbrane.includes(p)) zbrane.push(p);
  }
  return zbrane.join(path.delimiter);
}

export function okoljeZaAgenta(okolje: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const cisto = Object.fromEntries(Object.entries(okolje).filter(([k]) => DOVOLJENO_OKOLJE.test(k)));
  const dom = cisto.HOME ?? okolje.HOME ?? homedir();
  cisto.PATH = dopolniPath(cisto.PATH, dom);
  // brez tega Claude Code sam prebere datoteko iz »@/pot« v besedilu naloge (tudi tujem), mimo odobritev (preverjeno 10. 12. 2026)
  cisto.CLAUDE_CODE_DISABLE_FILE_MENTIONS = "1";
  return cisto;
}

export type Odvisnosti = {
  /** Naloga 60: prosti prostor v MB za mapo (privzeto statfs); null = ni mogoce izmeriti (kopija se ne ustvari). */
  prostoMB?: (mapa: string) => Promise<number | null>;
  dom?: string;
  najdi?: (ime: string) => string | null;
  /** Razresi simbolne povezave programa (x-terminal-emulator, N7); privzeto realpath. */
  razresi?: (pot: string) => string;
  zazeni?: Zagon;
  platforma?: Platforma;
  /** Cas zagona procesa (preizkusi); privzeto /proc/<pid>/stat polje 22, brez /proc (Windows) null. */
  casZagona?: (pid: number) => string | null;
  /** Preverba zagona agenta brez okna; privzeto privzetaPreverba. */
  preveriZagon?: PreverbaZagona;
  /** Cas zagona Line (razporejevalnik: kar je zamujeno pred njim, potrebuje novo potrditev); privzeto zagon tega procesa. */
  zagonLine?: Date;
  /** Lina kot vodja: git, diff in patch (privzeto pravi programi brez lupine) in ukazi preizkusov (ze z mejo pomnilnika). */
  izvedi?: Izvedi;
  izvediPreizkus?: Izvedi;
  /**
   * Naloga 23: Claude Code v Lini (brez okna, stream-json, vprasanja za dovoljenje v Lini). Privzeto zazeniVLini na Linuxu; kdor poda svoj
   * zagon terminala (o.zazeni, preizkusi) in tega ne, ostane pri terminalu.
   */
  zazeniVLini?: (root: string, naloga: string, program: string, poziv: string, cwd: string, okolje: NodeJS.ProcessEnv) => Promise<number>;
  /** Naloga 59: zagon agenta v ozadju (ukaz = peskovnik + program + argv); privzeto zazeniGrokVOzadju. */
  /** Agenti ACP (acp-odjemalec.ts): brez terminala, vprasanja v Lini. Kdor poda svoj »zazeni«, dobi terminal kot prej. */
  zazeniAcp?: typeof zazeniAcp;
  zazeniOzadje?: (root: string, naloga: string, ukaz: readonly string[], cwd: string, okolje: NodeJS.ProcessEnv, obKoncu?: () => void) => Promise<number>;
};

export type JavnaNaloga = {
  id: string;
  izvor: IzvorNaloge;
  agent: AgentId;
  mapa: string;
  besedilo: string;
  zgostitev: string;
  stanje: StanjeNaloge;
  ustvarjeno: string;
  potrjeno: string | null;
  razlog: RazlogNaloge | null;
  /** Agent ACP tece v tem procesu Line: lastnik ga lahko ustavi. */
  ustavljiva?: true;
  porocilo: string | null;
  pogoj: Pogoj | null;
  ocena: { konec: string; groba: boolean } | null;
  opomnik: Opomnik | null;
  koncano: string | null;
  /** V mapi naloge je nacrt.html, ki prestane varno branje (vsebino da samo nacrtClaudeNaloge). */
  nacrt: boolean;
  /** Lina kot vodja: polna pot kopije, vloga (pregled/popravek/spor) in za katero nalogo, faza pregleda in zdruzitve. */
  kopija: string | null;
  /** Naloga tece v izvirni mapi: zakaj kopije ni (in koda vzroka, ce kopija ni uspela); null = v kopiji ali se ni zagnana. */
  brezKopije: RazlogBrezKopije | null;
  brezKopijeVzrok: VzrokBrezKopije | null;
  /** Oznaka posnetka lastnikovih neshranjenih sprememb pred nalogo (refs/lina/posnetek/<id>) ali null. */
  posnetek: string | null;
  /** T6: koga nadomesca dejanski izvajalec in zakaj (koda razloga); null = nalogo izvaja izbrani agent. */
  nadomestil: { agent: AgentId; razlog: RazlogNaloge } | null;
  vloga: VlogaNaloge | null;
  za: string | null;
  vodja: VodjaNaloge | null;
  /** Tocke naloge s preverjenimi dokazi (»3/5 narejeno« in manjkajoce), ko je agent koncal; null brez tock ali pred koncem. */
  tocke: PovzetekTock | null;
  /** Predlog nove naloge za manjkajoce tocke (id) ali »napaka«; null, ce ga ni bilo treba. */
  predlogTock: string | null;
};

export type JavnaZdruzitev = {
  projekt: string;
  pot: string;
  git: boolean;
  veja: string | null;
  naloge: string[];
  zgostitev: string | null;
  diff: string | null;
  /** Lina posodablja zdruzeno delo z izvirnikom; razlog, ce zadnja posodobitev ni uspela. */
  osvezi: boolean;
  razlog: Zdruzitev["razlog"] | null;
  /** Tocki 7/8: besedilo razloga (koda opisa, podrobnost) in pot izvozenega popravka. */
  opis: Zdruzitev["opis"] | null;
  podrobnost: string | null;
  izvoz: string | null;
};

export type StanjeAgenta = {
  id: AgentId;
  ime: string;
  pot: string | null;
  /** pripravljen = zaznan in zagon brez okna je uspel; samo tak agent je v izbiri. */
  /** brez-peskovnika: agent z omejenimi mapami, bwrap manjka ali ne deluje (ali Windows) - ni na voljo (A4). */
  stanje: "pripravljen" | "ni-najden" | "ne-deluje" | "prijava" | "izklopljen" | "brez-peskovnika";
  razlicica: string;
  vklopljen: boolean;
  kanal: boolean;
  zacetniPoziv: boolean;
  omejeneMape: boolean;
  /** Naloga 59: tece v ozadju (brez terminala) v kopiji in peskovniku; brez polja = terminal. */
  ozadje?: boolean;
};

export type JavnoStanjeNalog = {
  naVoljo: boolean;
  razlogNiNaVoljo: RazlogNaloge | null;
  geslo: boolean;
  mape: string[];
  naloge: JavnaNaloga[];
  agenti: StanjeAgenta[];
  prepovedane: string[];
  /** Naloga 30: podpis prepovedanih ne velja (spremenjena datoteka, nikoli potrjen ali prazen brez potrditve) - opozorilo in »Potrdi seznam«. */
  prepovedaneNepotrjene: boolean;
  pregledovalec: AgentId;
  preizkusi: Record<string, string[][]>;
  zdruzitve: JavnaZdruzitev[];
  /** N7: omrezje agentov z omejenimi mapami - »loceno« (pasta) ali »gostitelj« (namig: namesti passt); null, ce takega agenta ni. */
  omrezjeAgentov: "loceno" | "gostitelj" | null;
  /** Naloga 60: stikalo samodejnih delovnih map, prag prostora (MB) in seznam kopij, ki jih je ustvarila Lina. */
  samodejneMape: boolean;
  pragProstoraMB: number;
  mapeAgentov: MapaAgenta[];
};

/** Naloga 60: delovna mapa naloge, ki jo je ustvarila Lina (seznam v vmesniku z gumbom »Odstrani«). */
export type MapaAgenta = {
  id: string;
  agent: AgentId;
  naloga: string;
  stanje: StanjeNaloge;
  faza: VodjaNaloge["faza"] | null;
  pot: string;
  veja: string | null;
  /** Bajtov brez node_modules in .git (meja stetja); null = ni mogoce izmeriti. */
  velikost: number | null;
  /** Lina jo sme odstraniti zdaj (zdruzeno v izvirnik, naloga ne tece). */
  odstranljiva: boolean;
};

/**
 * Naloga 88 (pravi Windows): razlogDovoljeneMape pozna samo POSIX sistemske mape - na Windows bi C:\Windows, C:\Program Files in
 * C:\ProgramData prestale kot dovoljena mapa za agente. Tam dodatno velja jeSistemskaMapa (zapiski-mapa.server.ts); drugod nespremenjeno.
 */
export function razlogMape(p: string, dom: string, podatki: string, platforma: Platforma = platformaZdaj()): RazlogNaloge | null {
  return razlogDovoljeneMape(p, dom, podatki) ?? (jeWindows(platforma) && jeSistemskaMapa(p, platforma) ? "mapa" : null);
}

/**
 * Program na PATH (izvedljiva datoteka) ali null. Naloga 88 (pravi Windows): tam je program `<ime>.exe` (koncnicaIzvedljive), PATH loci
 * podpicje in okolje ima pogosto samo kljuc »Path«; golo ime (npr. lupinska skripta, ki jo pusti npm) Windows ne zazene.
 */
export function najdiNaPoti(ime: string, okolje: NodeJS.ProcessEnv = process.env, platforma: Platforma = platformaZdaj()): string | null {
  const windows = jeWindows(platforma);
  const dom = okolje.HOME ?? homedir();
  const poti = dopolniPath(okolje.PATH ?? (windows ? okolje.Path : undefined), dom, windows).split(windows ? ";" : ":");
  const imena = ime === "agy" ? ["agy", "antigravity"] : ime === "antigravity" ? ["antigravity", "agy"] : [ime];
  for (const poskus of imena) {
    for (const mapa of poti) {
      if (!mapa || !(windows ? path.win32.isAbsolute(mapa) : path.isAbsolute(mapa))) continue;
      const pot = path.join(mapa, poskus + koncnicaIzvedljive(platforma));
      try {
        accessSync(pot, constants.X_OK);
        return pot;
      } catch {
        /* ni tu */
      }
    }
  }
  return null;
}

/** Cas po zagonu, v katerem terminal, ki se konca z napako (npr. brez zaslona), pomeni neuspel zagon (CodeRabbit). */
const ROK_ZAGONA_MS = 1500;

/**
 * Privzeti zagon: brez lupine, odklopljen, brez stdio. Napaka je ENOENT ipd. ALI izhod terminala z napako (koda razlicna od 0 ali signal) v
 * ROK_ZAGONA_MS (CodeRabbit: terminal brez zaslona se zazene in takoj konca). Izhod s kodo 0 v tem casu je veljaven (gnome-terminal preda
 * okno strezniku in se konca); takrat PID ni znan. Sicer vrne PID.
 * shortcut: terminal, ki se konca s kodo 0, ceprav Claude Code ni zagnan, ostane »tece« do porocila ali roka 2 h; potrditev zagona bi potrebovala ovoj okoli claude.
 */
export const privzetiZagonTerminala: Zagon = (program, args, cwd, okolje) =>
  new Promise((razresi, zavrni) => {
    const otrok = spawn(program, [...args], { cwd, env: okolje, detached: true, stdio: "ignore", windowsHide: true, shell: false });
    let rok: ReturnType<typeof setTimeout> | undefined;
    otrok.once("error", (e) => {
      clearTimeout(rok);
      zavrni(e);
    });
    otrok.once("spawn", () => {
      rok = setTimeout(() => {
        otrok.removeAllListeners("exit");
        otrok.unref();
        razresi(otrok.pid);
      }, ROK_ZAGONA_MS);
      otrok.once("exit", (koda, signal) => {
        clearTimeout(rok);
        if (koda === 0) razresi();
        else zavrni(new Error(`terminal se je koncal (${koda ?? signal})`));
      });
    });
  });

const NAJVEC_IZPISA_PREVERBE = 4096;
const ROK_PREVERBE_MS = 8000;

/**
 * Preverba zagona brez okna (vodja 24. 11. 03:15: »agent se pokaze samo po uspesni preverbi zagona brez okna«): program dobi okolje agenta
 * BREZ DISPLAY in WAYLAND_DISPLAY (namizni program ne odpre okna), odklopljen v svoji skupini procesov, izpis omejen. Po roku je ubita
 * CELA skupina s SIGKILL (24. 11.: `timeout` freebuffa ni ustavil, ker je program ignoriral SIGTERM in imel otroke); na Windows celo drevo s
 * taskkill /T (naloga 88: agent .cmd je cmd.exe -> node, otrok.kill je ustavil samo cmd.exe).
 */
export const privzetaPreverba: PreverbaZagona = (program, args, rokMs) =>
  new Promise((razresi) => {
    const okolje = okoljeZaAgenta();
    delete okolje.DISPLAY;
    delete okolje.WAYLAND_DISPLAY;
    let izpis = "";
    let potekel = false;
    let koncano = false;
    const konec = (koda: number | null) => {
      if (koncano) return;
      koncano = true;
      clearTimeout(rok);
      clearTimeout(varovalo);
      razresi({ koda, izpis: izpis.slice(0, NAJVEC_IZPISA_PREVERBE), potekel });
    };
    const otrok = spawn(program, [...args], { env: okolje, detached: true, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, shell: false });
    const beri = (k: Buffer) => {
      if (izpis.length < NAJVEC_IZPISA_PREVERBE) izpis += k.toString("utf8");
    };
    otrok.stdout?.on("data", beri);
    otrok.stderr?.on("data", beri);
    const rok = setTimeout(() => {
      potekel = true;
      ubijDrevo(otrok);
    }, rokMs);
    // ce bi kak potomec obdrzal cevi odprte, preverba vseeno konca
    const varovalo = setTimeout(() => konec(null), rokMs + 2000);
    otrok.once("error", () => konec(null));
    otrok.once("close", (koda) => konec(potekel ? null : koda));
  });

/**
 * Ali proces terminala naloge se zivi (EPERM = zivi, a tuj). Pregled 0225 B8: ce je ob zagonu zapisan cas zagona procesa, mora biti
 * enak, sicer je PID ponovno uporabljen (drug proces) in naloga mesta ne zaseda vec. Brez zapisanega casa (Windows nima /proc, star
 * zapis) ostane prejsnje vedenje: ziv PID zaseda mesto do roka.
 */
function zivi(z: ZapisNaloge, casZagona: (pid: number) => string | null): boolean {
  const pid = z.pid;
  if (!Number.isInteger(pid) || (pid as number) <= 0) return false;
  try {
    process.kill(pid as number, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EPERM") return false;
  }
  return !z.pidZagon || casZagona(pid as number) === z.pidZagon;
}

/** Kanonicna pot ali null, ce je ni. */
async function kanonicna(p: string): Promise<string | null> {
  return realpath(p).catch(() => null);
}

const vrste = new Map<string, Promise<unknown>>();
// shortcut: zaporedje samo v tem procesu (Lina tece kot en proces); ce bi stanje pisalo vec procesov, uporabi kljucavnico kot avtonomija-stanje.
function vVrsti<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const prej = vrste.get(root) ?? Promise.resolve();
  const zdaj = prej.then(delo, delo);
  vrste.set(root, zdaj.catch(() => undefined));
  return zdaj;
}

async function preberi(root: string): Promise<Stanje> {
  try {
    // P-5.2: pokvarjena datoteka gre v .pokvarjen, sicer bi jo naslednji zapis prepisal s praznim stanjem
    const s = (await readJsonFile<Partial<Stanje>>(root, DATOTEKA_STANJA, { premakniPokvarjen: true })) ?? {};
    const agenti: Partial<Record<AgentId, boolean>> = {};
    if (s.agenti && typeof s.agenti === "object") for (const a of AGENTI) if (typeof s.agenti[a] === "boolean") agenti[a] = s.agenti[a];
    return {
      v: 1,
      mape: Array.isArray(s.mape) ? s.mape.filter((m): m is string => typeof m === "string" && path.isAbsolute(m)).slice(0, NAJVEC_MAP) : [],
      naloge: Array.isArray(s.naloge) ? obreziZgodovino(s.naloge.filter((n) => n && jeIdNaloge(n.id)), new Date()) : [],
      agenti,
      prepovedane: Array.isArray(s.prepovedane) ? s.prepovedane.filter((m): m is string => typeof m === "string" && path.isAbsolute(m)).slice(0, NAJVEC_PREPOVEDANIH) : [],
      ...(jeAgent(s.pregledovalec) ? { pregledovalec: s.pregledovalec } : {}),
      preizkusi: Object.fromEntries(
        Object.entries(s.preizkusi && typeof s.preizkusi === "object" ? s.preizkusi : {}).filter(
          ([k, v]) => path.isAbsolute(k) && Array.isArray(v) && v.length <= NAJVEC_UKAZOV_PREIZKUSOV && v.every(jeArgvPreizkusa),
        ),
      ),
      zdruzitve: Object.fromEntries(Object.entries(s.zdruzitve && typeof s.zdruzitve === "object" ? s.zdruzitve : {}).filter(([k, v]) => jeZdruzitev(v, root) && v.projekt === k)),
      ...(typeof s.podpisMap === "string" ? { podpisMap: s.podpisMap } : {}),
      ...(typeof s.podpisPrepovedanih === "string" ? { podpisPrepovedanih: s.podpisPrepovedanih } : {}),
      ...(typeof s.samodejneMape === "boolean" ? { samodejneMape: s.samodejneMape } : {}),
      ...(Number.isInteger(s.pragProstoraMB) && s.pragProstoraMB! >= 100 && s.pragProstoraMB! <= 1_000_000 ? { pragProstoraMB: s.pragProstoraMB } : {}),
    };
  } catch {
    return { v: 1, mape: [], naloge: [], agenti: {}, prepovedane: [] };
  }
}

async function zapisi(root: string, s: Stanje): Promise<void> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const cilj = path.join(root, DATOTEKA_STANJA);
  const zacasna = `${cilj}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(zacasna, JSON.stringify(s, null, 2), { mode: 0o600, flag: "wx" });
  await zamenjajDatoteko(zacasna, cilj);
}

/** Naloga 19b N2: podpis enega seznama map (namen loci dovoljene od prepovedanih: podpisa ni mogoce prenesti med seznamoma). */
export async function podpisSeznama(root: string, namen: "mape" | "prepovedane", seznam: readonly string[]): Promise<string> {
  const { kljucCelovitosti } = await import("./keys.server.ts");
  return createHmac("sha256", await kljucCelovitosti(`claude-naloge-${namen}`, root)).update(JSON.stringify(seznam)).digest("hex");
}

async function seznamVelja(root: string, namen: "mape" | "prepovedane", seznam: readonly string[], podpis: string | undefined): Promise<boolean> {
  const pricakovan = Buffer.from(await podpisSeznama(root, namen, seznam));
  const dobljen = Buffer.from(podpis ?? "");
  return dobljen.length === pricakovan.length && timingSafeEqual(dobljen, pricakovan);
}

function meje(root: string, s: Stanje, o: Odvisnosti) {
  return { dom: o.dom ?? homedir(), dovoljene: s.mape, podatki: root };
}

function pricakuj(izid: { mapa: string } | { razlog: RazlogNaloge }): string {
  if ("razlog" in izid) throw new ClaudeNalogaNapaka(izid.razlog);
  return izid.mapa;
}

/** Resnicna pot (razresene simbolne povezave) mora prestati isto preverbo; dom in mape tudi po realpath. */
async function resnicnaMapa(mapa: string, root: string, s: Stanje, o: Odvisnosti): Promise<string> {
  let prava: string;
  try {
    prava = await realpath(mapa);
    if (!(await lstat(prava)).isDirectory()) throw new Error();
  } catch {
    throw new ClaudeNalogaNapaka("mapa-ni");
  }
  const m = meje(root, s, o);
  const realno = async (p: string) => realpath(p).catch(() => p);
  const dom = await realno(m.dom);
  const podatki = await realno(root);
  // Omejitve dovoljenih map veljajo za KANONICNO pot (CodeRabbit): povezava, ki se razresi v koren diska ali sistemsko mapo, ni koren.
  const dovoljene: string[] = [];
  for (const d of m.dovoljene) {
    const k = await kanonicna(d);
    if (k && !razlogMape(k, dom, podatki)) dovoljene.push(k);
  }
  return pricakuj(preveriMapo(prava, { dom, dovoljene, podatki }));
}

/**
 * Naloga 19: meje orodij orkestratorja (branje in pisanje datotek). SAMO mape, ki jih je lastnik izrecno dovolil v zavihku Racunalnik
 * (ne ves dom kot pri predlogih nalog: model, ki bere splet, ne dobi domace mape), kanonicne in veljavne po razlogDovoljeneMape; podatki
 * Line po realpath; prepovedane mape dobesedno in po realpath za vse (mozgani Line so lahko Gemini - pravilo lastnika o Googlu).
 */
export async function mejeOrodijOrkestratorja(dir?: string, o: Odvisnosti = {}): Promise<{ dovoljene: string[]; podatki: string; prepovedane: string[]; razlog?: string }> {
  const root = resolveDataDir(dir);
  const s = await preberi(root);
  const dom = (await kanonicna(o.dom ?? homedir())) ?? (o.dom ?? homedir());
  const podatki = (await kanonicna(root)) ?? root;
  // naloga 19b N2: datoteka je nepodpisana in jo lahko zapise vsak lokalni proces brez gesla - seznama veljata samo s podpisom ukaza
  // lastnika; nepodpisan, spremenjen ali pokvarjen seznam (tudi prepovedanih) = nobena mapa (fail-closed)
  // brez map (nova namestitev, pokvarjena datoteka) ni kaj preverjati: nobena mapa, obicajno sporocilo orodja
  // Linina lastna mapa nalog (lastnik 11. 12. 2026: »Lina bi morala to narediti sama«): dovoljena brez vpisa lastnika, če
  // obstaja kot prava mapa (ne povezava) v domu in ni prepovedana. Nepotrjen seznam lastnika spodaj še vedno zapre vse.
  const lastna = path.join(dom, "Lina-naloge");
  const prepovedaneVse = await prepovedaneBrezPodpisa(root);
  const lastnaVelja = (await kanonicna(lastna)) === lastna && !prepovedaneVse.some((x) => lastna === x || lastna.startsWith(`${x}/`) || x.startsWith(`${lastna}/`)) && !lastna.startsWith(podatki) && !podatki.startsWith(lastna);
  const lastne = lastnaVelja ? [lastna] : [];
  if (!s.mape.length) {
    return { dovoljene: lastne, podatki, prepovedane: [...prepovedaneVse, ...(await (await import("./zaupno.server.ts")).mapeKljucevLastnika(root))] };
  }
  const nepotrjen = !(await seznamVelja(root, "mape", s.mape, s.podpisMap)) ? "Dovoljene mape niso potrjene" : !(await seznamVelja(root, "prepovedane", s.prepovedane ?? [], s.podpisPrepovedanih)) ? "Prepovedane mape niso potrjene" : null;
  if (nepotrjen) {
    return { dovoljene: [], podatki, prepovedane: [], razlog: `${nepotrjen} z geslom lastnika (spremenjena datoteka ali starejsa razlicica): lastnik ta seznam znova shrani v zavihku Racunalnik.` };
  }
  const dovoljene: string[] = [];
  for (const d of s.mape) {
    const k = await kanonicna(d);
    // koren s skritim delom poti (npr. ~/.ssh) nikoli ni dovoljen, razen uradnega scratch delovnega okolja
    // naloga 38: izjema velja samo za ~/.gemini/antigravity/scratch in njene podmape brez nadaljnjega skritega dela (prej podniz kjer koli v poti)
    const scratch = path.join(dom, ".gemini", "antigravity", "scratch");
    const relS = k ? path.relative(scratch, k) : "..";
    const vScratch = relS === "" || (!relS.startsWith("..") && !path.isAbsolute(relS) && !relS.split(/[\\/]+/).some((x) => x.startsWith(".")));
    if (k && !razlogMape(k, dom, podatki) && (!k.split(/[\\/]+/).some((x) => x.startsWith(".")) || vScratch)) dovoljene.push(k);
  }
  const prepovedane = [...(s.prepovedane ?? [])];
  for (const p of s.prepovedane ?? []) {
    const k = await kanonicna(p);
    if (k) prepovedane.push(k);
  }
  // naloga 45: mapa kljucev, ki jih je Lina predala lastniku, je prepovedana vsem orodjem, sprehajalcem in delovnim kopijam
  prepovedane.push(...(await (await import("./zaupno.server.ts")).mapeKljucevLastnika(root)));
  dovoljene.push(...lastne.filter((x) => !dovoljene.includes(x)));
  return { dovoljene, podatki, prepovedane };
}

/**
 * NALOGA-100c A13: prepovedane mape iz nastavitev BREZ preverbe podpisa (zapis po realpath in dobesedno) - samo za STROZJE preverbe
 * (priprava nove mape, ki jo pise gostiteljska koda Line); nikoli za dovoljenja.
 */
export async function prepovedaneBrezPodpisa(dir?: string): Promise<string[]> {
  const s = await preberi(resolveDataDir(dir));
  const izid = [...(s.prepovedane ?? [])];
  for (const p of s.prepovedane ?? []) {
    const k = await kanonicna(p);
    if (k) izid.push(k);
  }
  return izid;
}

/**
 * Prepovedane mape (pravilo lastnika: Gemini in Google agenti nikoli ne dobijo kode Scita, YouTuba ali Google prijave). Primerja se pot
 * naloge (kanonicna) s prepovedanimi po zapisu IN po realpath; neobstojeca prepovedana mapa ostane dobesedno (fail-closed: njena nadmapa je prepovedana).
 */
async function preveriPrepoved(agent: AgentId, mapa: string, s: Stanje): Promise<void> {
  if (!OPIS_AGENTOV[agent].omejeneMape || !s.prepovedane?.length) return;
  const seznam = [...s.prepovedane];
  for (const p of s.prepovedane) {
    const k = await kanonicna(p);
    if (k) seznam.push(k);
  }
  // mapa je ze kanonicna (resnicnaMapa); prepovedane se primerjajo dobesedno IN po realpath
  if (vPrepovedani(mapa, seznam)) throw new ClaudeNalogaNapaka("mapa-prepovedana");
  if (await povezavaVPrepovedano(mapa, seznam)) throw new ClaudeNalogaNapaka("mapa-povezava");
}

const GLOBINA_POVEZAV = 8;
const NAJVEC_VNOSOV_POVEZAV = 20_000;
/**
 * A4 (delno, brez peskovnika): simbolna povezava v projektni mapi, ki se razresi v prepovedano mapo (ali nad/pod njo). Povezavam se ne
 * sledi, node_modules se preskoci, visece povezave ne motijo.
 * Zdaj dodatna plast poleg peskovnika (ovojPeskovnika: prepovedane mape so v bwrap prekrite, tudi prek povezave).
 * shortcut: globina 8 in 20 000 vnosov; vecji projekt se zavrne (fail-closed); ko je peskovnik dokazan z resnicnimi agenti, se lahko meja sprosti.
 */
async function povezavaVPrepovedano(koren: string, prepovedane: readonly string[]): Promise<boolean> {
  let vnosov = 0;
  const vrsta: { mapa: string; globina: number }[] = [{ mapa: koren, globina: 0 }];
  while (vrsta.length) {
    const { mapa, globina } = vrsta.pop()!;
    const vnosi = await readdir(mapa, { withFileTypes: true }).catch(() => []);
    for (const v of vnosi) {
      if (++vnosov > NAJVEC_VNOSOV_POVEZAV) return true;
      const pot = path.join(mapa, v.name);
      if (v.isSymbolicLink()) {
        const cilj = await kanonicna(pot);
        const dobesedno = await readlink(pot).then((l) => path.resolve(mapa, l)).catch(() => null);
        if ((cilj && vPrepovedani(cilj, prepovedane)) || (dobesedno && vPrepovedani(dobesedno, prepovedane))) return true;
      } else if (v.isDirectory() && v.name !== "node_modules" && globina < GLOBINA_POVEZAV) {
        vrsta.push({ mapa: pot, globina: globina + 1 });
      }
    }
  }
  return false;
}

// ------------------------------------------------------------------ A4: peskovnik (bubblewrap) za agente z omejenimi mapami

/**
 * Osnova peskovnika: ves datotecni sistem samo za branje, svoj /dev, /proc samo procesov peskovnika (--unshare-pid), prazen /tmp, BREZ
 * omrezja (N7, pregled agentov 24. 11.: loopback gostitelja - lokalni strezniki, spomin sej - in abstraktne vticnice X11 bi obsli prekrivko
 * prepovedanih map; fail-closed, dokler ni posrednika samo do ponudnika agenta). Prekrit /run (vticnice: docker.sock = root, vodilo seje: `systemd-run --user` ali gdbus bi zagnal ukaz zunaj
 * peskovnika, Wayland) razen mape razresevalnika DNS, kamor kaze /etc/resolv.conf; brez DISPLAY/XAUTHORITY. Brez --new-session: interaktivni
 * agent potrebuje svoj terminal (TIOCSTI je v jedru >= 6.2 privzeto izklopljen).
 */
function osnovaPeskovnika(okolje: NodeJS.ProcessEnv = process.env, brezOmrezja = true): string[] {
  const xdg = okolje.XDG_RUNTIME_DIR;
  const izvajalne = ["/run", ...(xdg && path.isAbsolute(xdg) && !vPrepovedani(xdg, ["/run"]) ? [xdg] : [])].filter((p) => existsSync(p));
  let dns: string | null = null;
  try {
    dns = path.dirname(realpathSync("/etc/resolv.conf"));
  } catch {
    /* brez resolv.conf */
  }
  return [
    "--die-with-parent", "--unshare-pid", "--unshare-ipc", ...(brezOmrezja ? ["--unshare-net"] : []),
    "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp",
    ...izvajalne.flatMap((p) => ["--tmpfs", p]),
    ...(dns && dns !== "/run" && vPrepovedani(dns, ["/run"]) ? ["--ro-bind-try", dns, dns] : []),
    ...["DBUS_SESSION_BUS_ADDRESS", "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY"].flatMap((k) => ["--unsetenv", k]),
  ];
}

/**
 * NALOGA-100c A4: minimalen koren za kodo modela (programerska naloga) - SEZNAM DOVOLJENIH namesto --ro-bind / / s crnim seznamom:
 * /usr (in povezave /bin, /lib ... nanj ali njihova vezava), nalagalnik knjiznic in ura iz /etc; /etc, /var, /opt, /boot, /srv, domovi
 * in tuji priklopi v peskovniku ne obstajajo. Node izven /usr doda klicatelj (beri).
 */
function osnovaMinimalna(): string[] {
  const sistemske = ["/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32"].flatMap((p) => {
    try {
      return lstatSync(p).isSymbolicLink() ? ["--symlink", readlinkSync(p), p] : ["--ro-bind", p, p];
    } catch {
      return [];
    }
  });
  return [
    "--die-with-parent", "--unshare-pid", "--unshare-ipc", "--unshare-net",
    "--ro-bind", "/usr", "/usr", ...sistemske,
    ...["/etc/ld.so.cache", "/etc/ld.so.conf", "/etc/localtime"].flatMap((p) => ["--ro-bind-try", p, p]),
    "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp",
    ...["DBUS_SESSION_BUS_ADDRESS", "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY"].flatMap((k) => ["--unsetenv", k]),
  ];
}

/**
 * N3: kar je v peskovniku vedno skrito poleg prepovedanih map: mapa podatkov Line (seje, sifrirani kljuci, stanje nalog), kljuci in seje v
 * domu (drugi agenti, ssh, gpg, brskalniki, piskotek X11) in mape nastavitev DRUGIH agentov. Obstojece po realpath; mapa = tmpfs, datoteka =
 * /dev/null. Kopija naloge je pod mapo podatkov: veze se ZA tem skrivanjem.
 */
const SKRITO_V_DOMU = [
  ".claude", ".claude.json", ".claude-mem", ".codex", ".ssh", ".gnupg", ".aws", ".kube", ".docker", ".netrc", ".git-credentials",
  ".password-store", ".mozilla", ".Xauthority", ".ICEauthority", ".local/share/keyrings", ".config/gh", ".config/google-chrome",
  ".config/chromium", ".config/BraveSoftware", ".config/git", ".gitconfig",
];

async function prekrij(poti: Iterable<string>): Promise<string[]> {
  const izid: string[] = [];
  for (const p of new Set(poti)) {
    const k = await kanonicna(p);
    const st = k ? await lstat(k).catch(() => null) : null;
    if (!k || !st) continue; // ne obstaja: ni kaj brati
    izid.push(...(st.isDirectory() ? ["--tmpfs", k] : ["--ro-bind", "/dev/null", k]));
  }
  return izid;
}

/**
 * Naloga 45: prepovedane mape in mapa kljucev, ki jih je Lina predala lastniku. Prekrijejo se ZADNJE (za vsemi --bind), sicer bi bind
 * nadmape (npr. naloga v ~/Dokumenti) mapo kljucev znova odkril.
 */
async function prepovedaneInKljuci(root: string | undefined, s: Stanje): Promise<string[]> {
  return [...(s.prepovedane ?? []), ...(root ? await (await import("./zaupno.server.ts")).mapeKljucevLastnika(root) : [])];
}

async function skritoVPeskovniku(root: string | undefined, o: Odvisnosti, agent: AgentId | null): Promise<string[]> {
  const dom = o.dom ?? homedir();
  const lastne = new Set(agent ? (OPIS_AGENTOV[agent].nastavitve ?? []) : []);
  const tuje = AGENTI.filter((a) => a !== agent).flatMap((a) => OPIS_AGENTOV[a].nastavitve ?? []).filter((r) => !lastne.has(r));
  // naloga 97d/7: prijave agentov brez peskovnika (Grok, Pi, Kimi) so bile berljive agy/opencode (z omrezjem); ~/.grok ostane samo
  // Groku v ozadju, ki dobi svoj seznam dovoljenih (vezaveGroka)
  const prijave = [".pi", ".kimi", ...(agent && OPIS_AGENTOV[agent].program === "grok" ? [] : [".grok"])];
  return prekrij([...(root ? [root] : []), ...[...SKRITO_V_DOMU, ...prijave, ...tuje].map((r) => path.join(dom, r))]);
}

/**
 * Naloga 81 (POROCILO-70, slepi pregled #1): datotecne vticnice Unix gostitelja (~/.local/share/<program>/*.socket, ~/.cache/webkitgtk/bus-proxy-*)
 * so iz peskovnika dosegljive tudi z --unshare-net (imenski prostor datotek, ne omrezja) - vsako vezano vticnico iz /proc/net/unix (jedro, brez
 * hoje po disku) prekrije /dev/null (prekrij). Maske gredo na KONEC ukaza bwrap (za vsemi --bind: zapisljiva mapa naloge, mapa DNS pod /run);
 * v prekriti mapi (tmpfs) bwrap cilj ustvari. Abstraktne vticnice (@) loci --unshare-net.
 * shortcut: vticnica, vezana sele po zagonu peskovnika, ni prekrita; za popolno zaporo seznam dovoljenih vezav namesto --ro-bind /.
 */
async function vticniceGostitelja(): Promise<string[]> {
  const tabela = await readFile("/proc/net/unix", "utf8").catch(() => "");
  const poti = new Set<string>();
  for (const vrstica of tabela.split("\n").slice(1)) {
    // Num RefCount Protocol Flags Type St Inode Path - pot je vse za sedmim poljem (lahko vsebuje presledke)
    const p = /^\s*(?:\S+\s+){7}(\/.*)$/.exec(vrstica)?.[1];
    if (p) poti.add(p);
  }
  const izid: string[] = [];
  // kanonicna pot (kot prekrij): primerjava z argv bwrap in maska veljata za isto pot tudi prek simbolne povezave (drugi krog pregleda 81 #4)
  for (const p of poti) if ((await lstat(p).catch(() => null))?.isSocket()) izid.push(await realpath(p).catch(() => p));
  return [...new Set(izid)];
}

const OPERACIJE_BWRAP: Readonly<Record<string, number>> = {
  "--tmpfs": 1, "--dev": 1, "--proc": 1, "--dir": 1, "--bind": 2, "--ro-bind": 2, "--bind-try": 2, "--ro-bind-try": 2, "--dev-bind": 2,
  "--dev-bind-try": 2, "--symlink": 2, "--setenv": 2, "--unsetenv": 1, "--chdir": 1, "--perms": 1,
};

/**
 * Naloga 81: maske vticnic gostitelja - VEDNO zadnje pred --chdir (poznejsi --bind bi vticnico znova odkril, slepi pregled 81 #2, #4).
 * Maska samo tam, kjer je vticnica v peskovniku res vidna z gostitelja: zadnja vezava nad njo je »--bind X X« (tudi --ro-bind / /). Pod tmpfs
 * (/run, /tmp, skrite mape) ali pod vezavo z drugim izvorom (npr. mapa posrednika Groka) maske ni - sicer bi v prekriti mapi nastala datoteka.
 */
async function maskeVticnic(argv: readonly string[]): Promise<string[]> {
  const vezave: { cilj: string; vidno: boolean }[] = [];
  for (let i = 0; i < argv.length; i++) {
    const op = argv[i]!;
    const n = Object.hasOwn(OPERACIJE_BWRAP, op) ? OPERACIJE_BWRAP[op] : undefined;
    if (n === undefined) continue;
    if (["--tmpfs", "--dev", "--proc"].includes(op)) vezave.push({ cilj: argv[i + 1]!, vidno: false });
    else if (op.includes("bind")) vezave.push({ cilj: argv[i + 2]!, vidno: argv[i + 1] === argv[i + 2] });
    i += n;
  }
  const vidne = (await vticniceGostitelja()).filter((v) => {
    const zadnja = vezave.filter((z) => v === z.cilj || v.startsWith(z.cilj.endsWith("/") ? z.cilj : `${z.cilj}/`)).at(-1);
    return zadnja?.vidno === true;
  });
  return prekrij(vidne);
}

/**
 * N4: predpona bwrap za preizkuse v mapi zdruzitve (dela agenta z omejenimi mapami): brez omrezja in vodila seje, podatki Line, kljuci doma
 * in prepovedane mape skriti, zapisljiva samo mapa zdruzitve. Brez bwrap null (preizkusi se ne pozenejo).
 */
export async function ovojPreizkusa(root: string, o: Odvisnosti, mapa: string): Promise<string[] | null> {
  const bwrap = programPeskovnika(o.najdi ?? ((ime: string) => najdiNaPoti(ime)), o.platforma ?? platformaZdaj());
  // naloga 69 (N54-1): tudi Linina delovna kopija iz podpisanega stanja razvoja (zazeni_preizkuse v kopiji je sicer vedno brez peskovnika)
  if (!bwrap || !(vDelu(root, mapa) || (await (await import("./razvojni-tok.server.ts")).kopijaZaPot(root, mapa).catch(() => null)))) return null;
  return ovojPeskovnikaZaMapo(root, o, mapa);
}

/** 0.2.44 S4: zakaj ovojPreizkusa ni dal predpone: peskovnika ni (bwrap) ali mapa ni delovna kopija (preizkusi tecejo samo v njej). */
export async function razlogBrezOvojaPreizkusa(root: string, o: Odvisnosti, mapa: string): Promise<"ni-peskovnika" | "ni-delovne-kopije" | null> {
  const bwrap = programPeskovnika(o.najdi ?? ((ime: string) => najdiNaPoti(ime)), o.platforma ?? platformaZdaj());
  if (!bwrap) return "ni-peskovnika";
  if (!(vDelu(root, mapa) || (await (await import("./razvojni-tok.server.ts")).kopijaZaPot(root, mapa).catch(() => null)))) return "ni-delovne-kopije";
  return null;
}

/** 0.2.44 S4: izid preizkusa po napaki izvajanja: rok (killed/signal) ni »koda 1«, ampak prekinitev po roku. */
export function izidPoNapakiPreizkusa(nap: { code?: number | string | null; killed?: boolean; signal?: string | null }, rokS: number): { koda: number; prekinjeno: boolean; opis: string } {
  // presezen izpis (maxBuffer) tudi postavi killed, a to ni rok
  const prekinjeno = nap.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" && (nap.killed === true || (typeof nap.signal === "string" && nap.signal.length > 0));
  if (prekinjeno) return { koda: 124, prekinjeno: true, opis: `Preizkusi so bili prekinjeni po ${rokS} s (rok); izid ni znan, ne trdi niti uspeha niti napake projekta.` };
  const koda = typeof nap.code === "number" ? nap.code : 1;
  return { koda, prekinjeno: false, opis: `Preizkusi niso uspeli (koda ${koda})` };
}

/**
 * NALOGA-100a: isti peskovnik kot ovojPreizkusa (brez omrezja, podatki Line, kljuci doma in prepovedane mape skriti, maske vticnic),
 * zapisljiva samo [mapa]. Klicatelj sam jamci, da je mapa omejena delovna mapa naloge (programerska-naloga.server.ts). Brez bwrap null.
 * [skrijDom] (slepi pregled 100a #1, svetovalec): domaci imenik IN uporabniski koreni (/home, /media, /mnt, /srv, /root - repozitoriji in diski
 * lastnika) so prazen tmpfs (koda modela ne bere zgodovine lupine, nastavitev, dokumentov - izpis gre modelu); vidno je samo [beri] (samo za
 * branje, npr. Node pod ~/.nvm) in zapisljiva [mapa]. Sistemske mape (/usr, /etc, /opt) ostanejo samo za branje.
 */
const KORENI_UPORABNIKA = ["/home", "/media", "/mnt", "/srv", "/root", "/var/log", "/var/mail"];
/** Vrhnje mape sistema, ki ostanejo berljive (programi in knjiznice); vsak drug vrhnji priklop (npr. /data, /home2) se skrije. */
const SISTEMSKI_VRH = new Set(["/", "/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32", "/etc", "/opt", "/var", "/boot", "/proc", "/sys", "/dev", "/run", "/tmp", "/snap"]);

/**
 * Drugi slepi pregled 100a: lastnikovi podatki so lahko na drugem priklopu (/data, /storage, /home2) - vrhnja mapa vsakega priklopa
 * gostitelja, ki ni sistemska, se v peskovniku naloge skrije. shortcut: priklop znotraj sistemske mape (npr. /opt/podatki) ostane berljiv;
 * popolna zapora je seznam dovoljenih poti namesto --ro-bind / /.
 */
async function vrhoviTujihPriklopov(): Promise<string[]> {
  const info = await readFile("/proc/self/mountinfo", "utf8").catch(() => "");
  const vrhovi = new Set<string>();
  for (const v of info.split("\n")) {
    const tocka = v.split(" ")[4];
    if (!tocka?.startsWith("/")) continue;
    const vrh = `/${tocka.replace(/\\([0-7]{3})/g, (_, o: string) => String.fromCharCode(parseInt(o, 8))).split("/")[1] ?? ""}`;
    if (!SISTEMSKI_VRH.has(vrh)) vrhovi.add(vrh);
  }
  return [...vrhovi];
}

export async function ovojPeskovnikaZaMapo(root: string, o: Odvisnosti, mapa: string, d: { skrijDom?: string; beri?: string[]; samoBranje?: boolean; minimalno?: boolean } = {}): Promise<string[] | null> {
  const bwrap = programPeskovnika(o.najdi ?? ((ime: string) => najdiNaPoti(ime)), o.platforma ?? platformaZdaj());
  if (!bwrap) return null;
  const s = await preberi(root);
  const dom = d.skrijDom ? await kanonicna(d.skrijDom) : null;
  // NALOGA-100c A14/CR1: klicatelj zahteva skrit dom, ki ga ni mogoce razresiti - brez peskovnika (fail-closed), ne peskovnik z vidnim domom
  if (d.skrijDom && !dom) return null;
  const koreni = dom ? [...new Set([...(await Promise.all([...KORENI_UPORABNIKA, ...(await vrhoviTujihPriklopov())].map((p) => kanonicna(p)))).filter((p): p is string => !!p), dom])] : [];
  const pod = (p: string) => koreni.some((k) => p !== k && p.startsWith(`${k}/`));
  // drugi slepi pregled 100a: [beri] ne sme odpreti doma ali prevec od njega (npr. ~/bin/node -> beri = dom; ~/.local/bin/node -> ~/.local)
  const preSiroko = (p: string) => !!dom && (dom === p || dom.startsWith(`${p}/`) || (p.startsWith(`${dom}/`) && path.relative(dom, p).split("/").length < 2) || [".local/share", ".local/state", ".config"].includes(path.relative(dom, p)));
  // dom pod /home je ze skrit s /home; locen tmpfs samo za dom zunaj korenov
  const skrij = koreni.filter((k) => !pod(k));
  // minimalen koren (A4): beri se veze tudi zunaj skritih korenov (npr. /opt/node22/bin/node), ker sicer ne obstaja;
  // NALOGA-100c B1: tam samo DATOTEKE (program), nikoli mapa (Node v /media/disk/bin bi odprl ves disk)
  const jeDatoteka = (p: string) => {
    try {
      return lstatSync(p).isFile();
    } catch {
      return false;
    }
  };
  const beri = dom ? (await Promise.all((d.beri ?? []).map((p) => kanonicna(p)))).filter((p): p is string => !!p && (d.minimalno ? jeDatoteka(p) : pod(p)) && !preSiroko(p)) : [];
  const ukaz = [
    bwrap, ...(d.minimalno ? osnovaMinimalna() : osnovaPeskovnika()), ...skrij.flatMap((k) => ["--tmpfs", k]), ...beri.flatMap((p) => ["--ro-bind", p, p]), ...(await skritoVPeskovniku(root, o, null)), d.samoBranje ? "--ro-bind" : "--bind", mapa, mapa, ...(await prekrij(await prepovedaneInKljuci(root, s))),
  ];
  return [...ukaz, ...(await maskeVticnic(ukaz)), "--chdir", mapa, "--"];
}

/** Preverba ob zaznavi: bwrap z isto osnovo zares zazene ukaz (uporabniski imenski prostori dovoljeni, AppArmor ga ne ustavi). */
async function peskovnikDeluje(o: Odvisnosti, preveri: PreverbaZagona): Promise<boolean> {
  const bwrap = programPeskovnika(o.najdi ?? ((ime: string) => najdiNaPoti(ime)), o.platforma ?? platformaZdaj());
  if (!bwrap) return false;
  const v = await preveri(bwrap, [...osnovaPeskovnika(), "--", "/bin/sh", "-c", ":"], ROK_PREVERBE_MS);
  return !v.potekel && v.koda === 0;
}

/**
 * Ukaz bwrap pred programom agenta. Zapisljiva je samo delovna mapa: izvirni projekt, ce naloga nima kopije; sicer SAMO kopija (N3: izvirnik
 * in njegov .git ostaneta samo za branje - git agenta v worktree kopije ne more pisati, commit naredi Lina v diffKopije). Mape nastavitev
 * agenta samo za branje (N10: zapis vticnika ali streznika MCP bi se izvedel zunaj peskovnika ob naslednjem zagonu).
 * shortcut: agent, ki mora pisati v svoje nastavitve (prijava, zgodovina), v peskovniku tega ne more; bwrap 0.9 nima --tmp-overlay.
 * Skrito: podatki Line, kljuci doma, nastavitve drugih agentov (skritoVPeskovniku). Prepovedane mape (po realpath; obstojece) prekrite s praznim tmpfs ZADNJE, da zmagajo tudi znotraj zapisljive mape; datoteka z /dev/null.
 * Brez bwrap: napaka »peskovnik« (fail-closed, nikoli zagon brez peskovnika).
 */
async function nastavitveAgenta(agent: AgentId, dom: string): Promise<string[]> {
  const izid: string[] = [];
  for (const r of OPIS_AGENTOV[agent].nastavitve ?? []) {
    const p = path.join(dom, r);
    // prvi zagon ali prijava: mapa mora obstajati, sicer je bwrap ne more vezati in agent ne more zapisati prijave
    await mkdir(p, { recursive: true, mode: 0o700 }).catch(() => undefined);
    const k = await kanonicna(p);
    if (k && (await lstat(k).catch(() => null))?.isDirectory()) izid.push("--bind", k, k);
  }
  return izid;
}

/**
 * N7 (vodja 24. 11.): agent z omejenimi mapami ima omrezje (sicer ne doseze ponudnika). Ce pasta deluje: lasten imenski prostor omrezja
 * BREZ dostopa do gostitelja (--no-map-gw: naslov prehoda ni gostitelj; -T/-U none: brez posredovanja na vrata loopbacka gostitelja;
 * -t/-u none: brez vhodnih vrat) in DNS prek --dns-forward (resolv.conf gostitelja kaze na 127.0.0.53, ki ga v novem imenskem prostoru ni).
 * Sicer omrezje gostitelja (loopback gostitelja in Linin streznik sta dosegljiva; Nastavitve pokazejo namig za passt).
 * shortcut: slirp4netns ni podprt (potrebuje PID ze tekocega procesa); zastavice pasta so preverjene samo z laznim pasta (na tem racunalniku ga ni).
 */
const DNS_PASTA = "169.254.1.53";
const ZASTAVICE_PASTA = ["--config-net", "--quiet", "--no-map-gw", "-t", "none", "-u", "none", "-T", "none", "-U", "none", "--dns-forward", DNS_PASTA, "--"];
const pastaPreverjen = new WeakMap<PreverbaZagona, boolean>();

async function pastaDeluje(o: Odvisnosti, osvezi = false): Promise<string | null> {
  const pasta = (o.najdi ?? ((ime: string) => najdiNaPoti(ime)))("pasta");
  // samo za agente, ki so ze prestali preverbo bwrap (programPeskovnika: samo Linux)
  if (!pasta) return null;
  const preveri = o.preveriZagon ?? privzetaPreverba;
  if (osvezi || !pastaPreverjen.has(preveri)) {
    // prava veriga kot ob zagonu (pasta -> bwrap brez --unshare-net): ce bwrap v imenskem prostoru pasta ne dela, ostane omrezje gostitelja
    const bwrap = programPeskovnika(o.najdi ?? ((ime: string) => najdiNaPoti(ime)), o.platforma ?? platformaZdaj());
    const v = !bwrap
      ? { koda: 1, potekel: false }
      : await preveri(pasta, [...ZASTAVICE_PASTA, bwrap, ...osnovaPeskovnika(process.env, false), "--", "/bin/sh", "-c", ":"], ROK_PREVERBE_MS)
          .catch(() => ({ koda: 1, potekel: false }));
    pastaPreverjen.set(preveri, !v.potekel && v.koda === 0);
  }
  return pastaPreverjen.get(preveri) ? pasta : null;
}

/** Predpona pasta in vezava resolv.conf v bwrap (prazno = omrezje gostitelja). */
async function omrezjeAgenta(root: string | undefined, o: Odvisnosti): Promise<{ pred: string[]; dns: string[] }> {
  const pasta = root ? await pastaDeluje(o) : null;
  if (!pasta || !root) return { pred: [], dns: [] };
  const datoteka = path.join(root, "peskovnik-resolv.conf");
  writeFileSync(datoteka, `nameserver ${DNS_PASTA}\n`, { mode: 0o644 });
  let cilj = "/etc/resolv.conf";
  try {
    cilj = realpathSync(cilj);
  } catch {
    /* brez resolv.conf: veze se na /etc/resolv.conf */
  }
  return { pred: [pasta, ...ZASTAVICE_PASTA], dns: ["--ro-bind", datoteka, cilj] };
}

async function ovojPeskovnika(root: string, agent: AgentId, z: ZapisNaloge, delovna: string, s: Stanje, o: Odvisnosti): Promise<string[]> {
  const bwrap = programPeskovnika(o.najdi ?? ((ime: string) => najdiNaPoti(ime)), o.platforma ?? platformaZdaj());
  if (!bwrap) throw new ClaudeNalogaNapaka("peskovnik");
  const dom = o.dom ?? homedir();
  const pisanje = [...new Set([...(z.kopija ? [z.kopija] : [z.mapa]), delovna])].flatMap((p) => ["--bind", p, p]);
  // N10 (vodja 24. 11.): lastne mape nastavitev zapisljive (prijava, zgodovina) PRED skrivanjem: skrito in prepovedano zmaga tudi prek povezave
  const nastavitve = await nastavitveAgenta(agent, dom);
  const skrij = await prekrij(await prepovedaneInKljuci(root, s));
  // naloga 70 (Grokov slepi pregled #1): agent v ozadju (bypassPermissions) NIKOLI z omrezjem gostitelja ali pasta (ves splet): lasten
  // imenski prostor brez omrezja, ven samo Linin posrednik s seznamom gostiteljev (grok-ozadje.ts GROK_GOSTITELJI), mapa vticnice samo za branje
  const ozadje = OPIS_AGENTOV[agent].ozadje === true;
  const net = ozadje ? { pred: [], dns: [] } : await omrezjeAgenta(root, o);
  const ukaz = [
    bwrap, ...osnovaPeskovnika(process.env, ozadje), ...net.dns, ...nastavitve, ...(await skritoVPeskovniku(root, o, agent)), ...pisanje,
    // B1: naloga brez kopije pise v izvirnik - njegov .git (hooks, config) samo za branje, kot pri agentih ACP; git status in diff delata
    ...(z.kopija ? [] : await gitSamoZaBranje(z.mapa, false)),
    ...(ozadje ? [...(await vezaveGroka(dom, delovna, (o.najdi ?? ((ime: string) => najdiNaPoti(ime)))(OPIS_AGENTOV[agent].program))), "--ro-bind", potiTeka(root, z.id).omrezje, MAPA_OMREZJA_V_PESKOVNIKU] : []), ...skrij,
  ];
  return [...net.pred, ...ukaz, ...(await maskeVticnic(ukaz)), "--chdir", delovna, "--"];
}

/**
 * V izvirniku je git samo za branje: nastavitev v .git (config, hooks, commondir) bi ob naslednjem lastnikovem ukazu git tekla zunaj peskovnika.
 * Vezan je cel .git (tudi datoteka delovnega drevesa), ker se priklopna tocka ne da preimenovati. Podmoduli imajo svoj .git, git status v
 * izvirniku pa jih obisce: vezana je njihova vrhnja mapa.
 */
async function gitSamoZaBranje(mapa: string, zavrniPovezavo = true): Promise<string[]> {
  const git = path.join(mapa, ".git");
  const vrsta = await lstat(git).catch(() => null);
  if (!vrsta) return [];
  // povezave bwrap ne zavaruje: agent bi jo preimenoval in naredil svoj .git
  if (vrsta.isSymbolicLink()) {
    if (zavrniPovezavo) throw new ClaudeNalogaNapaka("peskovnik");
    // B1/T4 (27. 12. 2026): cilj se veze samo, ce je po razresitvi ZNOTRAJ projekta. Cilj zunaj projekta (npr. .git -> ~/.ssh) bi vezava
    // za maskami odkrila (skrite mape, kljuci), brez vezave pa .git izvirnika ni zavarovan: agent z omejenimi mapami se tu ne zazene.
    // shortcut: povezavo samo agent se lahko zamenja s svojim .git; Linin git take nastavitve ne izvede (GIT_NASTAVITVE, preizkus T4),
    // lastnikov lastni git pa bi jo - zaprto sele z zavrnitvijo vsake povezave (odloci lastnik); ACP ostane strog
    const [cilj, koren] = [await kanonicna(git), await kanonicna(mapa)];
    if (!cilj || !koren || !cilj.startsWith(koren + path.sep)) throw new ClaudeNalogaNapaka("peskovnik");
    return ["--ro-bind", cilj, cilj];
  }
  const podmoduli = [...(await readFile(path.join(mapa, ".gitmodules"), "utf8").catch(() => "")).matchAll(/^\s*path\s*=\s*"?([^/"\n]+)/gm)].map((m) => path.join(mapa, m[1]!.trim()));
  return [git, ...new Set(podmoduli.filter((p) => path.dirname(p) === mapa && existsSync(p)))].flatMap((p) => ["--ro-bind", p, p]);
}

/** Prijava agenta ACP v domu; edino, kar agent iz lastnikovega doma vidi (samo za branje). */
const PRIJAVA_ACP: Readonly<Record<AgentAcp, string>> = { opencode: ".local/share/opencode/auth.json", grok: ".grok/auth.json" };

/**
 * Peskovnik agenta ACP: dom, /mnt, /media in podatki Line so prazni, agent dobi samo prijavo za branje, svoj program in nastavitve, ki jih
 * napise Lina (nikoli lastnikovih: te lahko dovolijo dejanja brez vprasanja). Zapisljiva je samo delovna mapa naloge.
 * shortcut: orodja iz doma (nvm, cargo) agent ne vidi in potekle prijave ne osvezi; dodaj jih, ko jih bo naloga potrebovala.
 */
async function ovojAcp(root: string, agent: AgentAcp, program: string, z: ZapisNaloge, delovna: string, s: Stanje, o: Odvisnosti): Promise<string[]> {
  const bwrap = programPeskovnika(o.najdi ?? ((ime: string) => najdiNaPoti(ime)), o.platforma ?? platformaZdaj());
  if (!bwrap) throw new ClaudeNalogaNapaka("peskovnik");
  const dom = (await kanonicna(o.dom ?? homedir())) ?? (o.dom ?? homedir());
  const prijava = path.join(dom, PRIJAVA_ACP[agent]);
  if (!(await lstat(prijava).catch(() => null))?.isFile()) throw new ClaudeNalogaNapaka("agent-ni-pripravljen");
  // dom drugih uporabnikov in priklopi agenta ne zanimajo; program, ki je tam, dobi svojo vezavo
  const praznePoti = [...new Set([...KORENI_UPORABNIKA, ...(await vrhoviTujihPriklopov()), "/timeshift", dom])].filter((p) => existsSync(p) && !lstatSync(p).isSymbolicLink());
  const programi = [(await kanonicna(program)) ?? program, await kanonicna(process.execPath)].filter((p): p is string => !!p && vPrepovedani(p, praznePoti));
  const nastavitve: string[] = [];
  if (agent === "grok") {
    const mapa = path.join(root, "acp");
    await mkdir(mapa, { recursive: true, mode: 0o700 });
    const datoteka = path.join(mapa, "grok.toml");
    await writeFile(datoteka, NASTAVITVE_GROKA, { mode: 0o600 });
    nastavitve.push("--ro-bind", datoteka, path.join(dom, ".grok", "config.toml"));
  }
  nastavitve.push("--ro-bind", potiTeka(root, z.id).omrezje, MAPA_OMREZJA_V_PESKOVNIKU);
  const git = await kanonicna(path.join(z.mapa, ".git"));
  const ukaz = [
    bwrap, ...osnovaPeskovnika(), ...praznePoti.flatMap((p) => ["--tmpfs", p]),
    ...(await prekrij([root])), "--ro-bind", prijava, prijava, ...programi.flatMap((p) => ["--ro-bind", p, p]), ...(z.kopija && git ? ["--ro-bind", git, git] : []),
    "--bind", delovna, delovna, ...nastavitve, ...(z.kopija ? [] : await gitSamoZaBranje(delovna)), ...(await prekrij(await prepovedaneInKljuci(root, s))),
  ];
  return [...ukaz, ...(await maskeVticnic(ukaz)), "--chdir", delovna, "--"];
}

/**
 * Naloga 59: Grok v ozadju. Iz ~/.grok samo GROK_DOVOLJENO in mapa programa, samo za branje (N10: zapis bi se izvedel zunaj peskovnika ob
 * naslednjem interaktivnem zagonu; naloga 97d/7: ostalo - tudi vticnica vodje, dnevniki, agent_id, worktrees.db - je prazen tmpfs);
 * zapisljiva je samo mapa seje za to kopijo (-p se ne poveze na vodjo zunaj peskovnika; argv ima --leader-socket v /tmp peskovnika).
 * Preverjeno 29. 11. 2026 z grok 1.0.13 -p; seznam dovoljenih 30. 11. 2026 samo do prijave (glej GROK_DOVOLJENO).
 */
async function vezaveGroka(dom: string, delovna: string, program: string | null): Promise<string[]> {
  const g = path.join(dom, ".grok");
  const seja = mapaSejeGroka(dom, delovna);
  // P1: seje drugih map (prejsnji interaktivni pogovori) niso vidne; vezana je samo seja te kopije
  await mkdir(seja, { recursive: true, mode: 0o700 });
  // seja ne sme biti povezava ven iz ~/.grok/sessions (kanonicno)
  const k = await kanonicna(seja);
  const seje = await kanonicna(path.join(g, "sessions"));
  const kg = await kanonicna(g);
  if (!k || !seje || !kg || path.dirname(k) !== seje || path.dirname(seje) !== kg || !(await lstat(k)).isDirectory()) throw new ClaudeNalogaNapaka("peskovnik");
  // naloga 97d/7: ~/.grok je prazen tmpfs (vodja leader.sock, dnevniki, seje drugih map, agent_id, worktrees.db so s tem skriti); nazaj samo
  // GROK_DOVOLJENO za branje. Samo navadne datoteke in mape: povezava bi lahko kazala ven (npr. na kljuc doma).
  const vidno: string[] = [];
  for (const r of GROK_DOVOLJENO) {
    const p = path.join(kg, r);
    const st = await lstat(p).catch(() => null);
    if (st && (st.isFile() || st.isDirectory())) vidno.push("--ro-bind", p, p);
  }
  // program (grok 1.0.13: ~/.local/bin/grok -> ~/.grok/downloads/grok-linux-x86_64): samo datoteka resnicne poti, ce je pod ~/.grok (slepi
  // pregled 97d #6: ne cela mapa - druge prenose ali sejo bi s tem odkrili)
  const resnicni = program ? await kanonicna(program) : null;
  if (resnicni && resnicni.startsWith(kg + path.sep) && (await lstat(resnicni).catch(() => null))?.isFile()) vidno.push("--ro-bind", resnicni, resnicni);
  return ["--tmpfs", kg, ...vidno, "--bind", k, k];
}

/**
 * Mapa naloge in porocilo: brez sledenja simbolnim povezavam (agent bi lahko povezavo podtaknil namesto porocila). Drugi pregled 0.2.10:
 * odpiranje brez blokiranja (O_NONBLOCK: cev brez pisca ne ustavi stanja in vrste, CodeRabbit), samo navadna datoteka z ENO povezavo
 * (trda povezava na tujo datoteko, N4) in istim lastnikom kot Lina; mapa naloge mora biti ista kot ob zagonu (dev:ino).
 * shortcut: med preverbo mape in odprtjem ostane kratko okno (Node nima openat); agent ima tako ali tako dostop do istih datotek.
 */
async function preberiPorocilo(root: string, z: ZapisNaloge): Promise<{ besedilo: string; cas: string } | null> {
  const p = await preberiDatotekoNaloge(root, z, DATOTEKA_POROCILA, NAJVEC_BAJTOV_POROCILA, "rezi");
  return p && { besedilo: ocistiPorocilo(p.besedilo), cas: p.cas };
}

/**
 * Datoteka iz mape naloge (POROCILO.md, nacrt.html) z enakimi ovirami za vse: brez simbolnih povezav, ena povezava, isti uid, mapa naloge
 * ista kot ob zagonu. »rezi«: preberi do meje (porocilo); »cela«: vecja od meje = null (nacrt); »preveri«: samo ovire, brez branja.
 */
async function preberiDatotekoNaloge(
  root: string, z: ZapisNaloge, ime: string, meja: number, nacin: "rezi" | "cela" | "preveri",
): Promise<{ besedilo: string; cas: string } | null> {
  // Lina kot vodja: naloga s kopijo bere iz kopije, ki mora biti pod <podatki>/delo (ponarejen zapis stanja se ne bere)
  if (z.kopija !== undefined && !vDelu(root, z.kopija)) return null;
  const mapaNalog = path.join(z.kopija ?? z.mapa, MAPA_NALOG);
  const mapaNaloge = path.join(mapaNalog, z.id);
  try {
    for (const p of [mapaNalog, mapaNaloge]) if (!(await lstat(p)).isDirectory()) return null;
    if (z.mapaId && z.mapaId !== (await idMape(mapaNaloge))) return null;
    const ds = await odpriBrezPovezave(path.join(mapaNaloge, ime), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const st = await ds.stat();
      if (!st.isFile() || st.nlink !== 1) return null;
      if (typeof process.getuid === "function" && st.uid !== process.getuid()) return null;
      if (nacin !== "rezi" && st.size > meja) return null;
      if (nacin === "preveri") return { besedilo: "", cas: st.mtime.toISOString() };
      const buf = Buffer.alloc(Math.min(st.size, meja));
      const { bytesRead } = await ds.read(buf, 0, buf.length, 0);
      // rez ne sme razpoloviti znaka UTF-8 (sicer U+FFFD na koncu porocila)
      let n = bytesRead;
      if (n === meja) {
        let k = n;
        while (k > 0 && (buf[k - 1] & 0xc0) === 0x80) k--;
        if (k > 0 && buf[k - 1] >= 0xc0 && n - k + 1 < (buf[k - 1] >= 0xf0 ? 4 : buf[k - 1] >= 0xe0 ? 3 : 2)) n = k - 1;
      }
      return { besedilo: buf.subarray(0, n).toString("utf8"), cas: st.mtime.toISOString() };
    } finally {
      await ds.close();
    }
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ tocke naloge s preverbo dokazov (lastnik 24. 11. 2026)

/**
 * Dokazi iz porocila (nezaupljivo, oceniTocke): pot je navadna datoteka ali mapa v projektu (kopiji), brez simbolne povezave na nobenem
 * delu poti (povezava bi kazala ven); commit obstaja v gitu projekta. Kopija izven <podatki>/delo nima nobenega dokaza.
 */
async function preveriTocke(root: string, z: ZapisNaloge, porocilo: string, o: Odvisnosti): Promise<IzidTocke[]> {
  const delovna = z.kopija ?? z.mapa;
  const veljavna = z.kopija === undefined || vDelu(root, z.kopija);
  return oceniTocke(porocilo, z.tocke?.length ?? 0, delovna, {
    pot: async (rel, mapa) => veljavna && (await potVProjektu(delovna, rel, mapa)),
    commit: async (h) => veljavna && (await gitVodje(depsVodje(o), delovna, ["cat-file", "-e", `${h}^{commit}`])).koda === 0,
  });
}

/** Stanje, ko je agent koncal (porocilo IN terminal ne dela): naloga s tockami je »koncano« samo, ce ima vsaka tocka preverjen dokaz. */
function stanjeKonca(z: ZapisNaloge, izid: IzidTocke[] | undefined): StanjeNaloge {
  return z.tocke?.length && izid && !povzetekTock(z.tocke, izid).popolno ? "nepopolno" : "koncano";
}

/**
 * Predlog nove naloge za manjkajoce tocke (besedilo samo iz tock naloge, nikoli iz porocila). Samo predlog: zagon po lastnikovi potrditvi.
 * Ne uspe (polno cakajocih, mapa ...): predlogTock = »napaka«, manjkajoce ostanejo vidne na nalogi in lastnik lahko predlog ponovi.
 */
async function predlagajManjkajoce(root: string, id: string, izvor: IzvorNaloge, o: Odvisnosti, zdaj: Date): Promise<string | null> {
  const z = (await preberi(root)).naloge.find((n) => n.id === id);
  if (!z?.tocke || !z.izidTock || z.stanje !== "nepopolno") return null;
  const besedilo = besediloPredlogaTock(z.id, povzetekTock(z.tocke, z.izidTock), NAJVEC_ZNAKOV_NALOGE_LINE);
  const predlog = await dodajPredlog(root, izvor, z.mapa, besedilo, o, zdaj, z.agent ?? "claude").catch(() => null);
  await vVrsti(root, async () => {
    const s = await preberi(root);
    const m = s.naloge.find((n) => n.id === id);
    if (!m) return;
    m.predlogTock = predlog?.id ?? "napaka";
    await zapisi(root, s);
  });
  return predlog?.id ?? null;
}

// ------------------------------------------------------------------ nacrt z diagramom (lastnik 24. 11. 2026)

export const NACRT_NASTAVITVE = "nacrt-diagram.json";

/** Stikalo »najprej nacrt z diagramom«: privzeto VKLOPLJENO; izklopi samo izrecni false (pokvarjena datoteka = vklopljeno). */
export async function jeNacrtVklopljen(dir?: string): Promise<boolean> {
  try {
    const j = JSON.parse(await readFile(path.join(resolveDataDir(dir), NACRT_NASTAVITVE), "utf8")) as { vklopljen?: unknown } | null;
    return j?.vklopljen !== false;
  } catch {
    return true;
  }
}

export async function nastaviNacrt(vklopljen: boolean, dir?: string): Promise<boolean> {
  const v = vklopljen === true;
  await writeJson(resolveDataDir(dir), NACRT_NASTAVITVE, { vklopljen: v });
  return v;
}

/**
 * nacrt.html zagnane naloge za prikaz v izoliranem okvirju: varno branje (kot porocilo, vecji od meje = null) in ovoj s CSP.
 * Samo seja lastnika; naloga, ki je Lina ni zagnala (brez dev:ino mape), nima nacrta.
 */
export async function nacrtClaudeNaloge(token: string | null, id: unknown, dir?: string): Promise<string | null> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (!jeIdNaloge(id)) throw new ClaudeNalogaNapaka("ni-najdeno");
  const z = (await preberi(root)).naloge.find((n) => n.id === id);
  if (!z?.mapaId) return null;
  const p = await preberiDatotekoNaloge(root, z, DATOTEKA_NACRTA, NAJVEC_BAJTOV_NACRTA, "cela");
  return p ? ovijNacrt(p.besedilo) : null;
}

/** dev:ino mape (N4). */
async function idMape(p: string): Promise<string> {
  const st = await lstat(p, { bigint: true });
  return `${st.dev}:${st.ino}`;
}

function razlogTerminala(o: Odvisnosti): RazlogNaloge | null {
  const t = ukazTerminala(o.najdi ?? ((ime: string) => najdiNaPoti(ime)), o.platforma ?? platformaZdaj(), o.razresi);
  return "razlog" in t ? t.razlog : null;
}

// ------------------------------------------------------------------ zaznava in preverba agentov

const ROK_PREDPOMNILNIKA_MS = 10 * 60_000;
/** Neuspeh preverbe (--version) se predpomni le kratek cas, da zacasna obremenitev ne zaklene agenta za 10 min. */
const ROK_NEUSPEHA_PREVERBE_MS = 15_000;
type Preverjen = { pot: string; stanje: StanjeAgenta["stanje"]; razlicica: string; do: number };
/** Predpomnilnik preverb na preverbo (preizkusi vbrizgajo svojo); osvezi ga ukaz »preveri-agente«. */
const predpomnilnik = new WeakMap<PreverbaZagona, Map<AgentId, Preverjen>>();

async function preveriAgenta(id: AgentId, pot: string, preveri: PreverbaZagona): Promise<Omit<Preverjen, "do">> {
  const v = await preveri(pot, ["--version"], ROK_PREVERBE_MS);
  if (v.potekel || v.koda !== 0) return { pot, stanje: "ne-deluje", razlicica: "" };
  const razlicica = (v.izpis.split("\n")[0] ?? "").replace(/[^\x20-\x7e]/g, "").trim().slice(0, 60);
  const prijava = OPIS_AGENTOV[id].prijava;
  if (prijava) {
    const p = await preveri(pot, prijava, ROK_PREVERBE_MS);
    if (p.potekel || p.koda !== 0) return { pot, stanje: "ne-deluje", razlicica };
    if (NI_PRIJAVLJEN.test(p.izpis)) return { pot, stanje: "prijava", razlicica };
  }
  return { pot, stanje: "pripravljen", razlicica };
}

async function stanjeAgentov(s: Stanje, o: Odvisnosti, osvezi = false, root?: string): Promise<StanjeAgenta[]> {
  const najdi = o.najdi ?? ((ime: string) => najdiNaPoti(ime));
  const preveri = o.preveriZagon ?? privzetaPreverba;
  let pomnilnik = predpomnilnik.get(preveri);
  if (!pomnilnik || osvezi) predpomnilnik.set(preveri, (pomnilnik = new Map()));
  if (osvezi) await pastaDeluje(o, true);
  const izid: StanjeAgenta[] = [];
  for (const id of AGENTI) {
    const opis = OPIS_AGENTOV[id];
    const pot = najdi(opis.program);
    const vklopljen = s.agenti?.[id] !== false;
    let p: Omit<Preverjen, "do"> | null = null;
    // A3: izklopljen agent se ne zaganja niti za preverbo (--version, prijava); preveri se ob vklopu
    if (pot && !vklopljen) p = { pot, stanje: "izklopljen", razlicica: "" };
    else if (pot) {
      const prej = pomnilnik.get(id);
      if (prej && prej.pot === pot && prej.do > Date.now()) p = prej;
      else {
        // A4: agent z omejenimi mapami brez delujocega peskovnika se ne zaganja niti za --version
        p = (opis.omejeneMape || opis.ozadje) && !(await peskovnikDeluje(o, preveri))
          ? { pot, stanje: "brez-peskovnika", razlicica: "" }
          : await preveriAgenta(id, pot, opis.omejeneMape ? await preverbaVPeskovniku(id, pot, s, o, preveri, root) : preveri);
        const rok = p.stanje === "pripravljen" ? ROK_PREDPOMNILNIKA_MS : ROK_NEUSPEHA_PREVERBE_MS;
        pomnilnik.set(id, { ...p, do: Date.now() + rok });
      }
    }
    izid.push({
      id, ime: opis.ime, pot, stanje: p?.stanje ?? "ni-najden", razlicica: p?.razlicica ?? "", vklopljen,
      kanal: opis.kanal, zacetniPoziv: opis.zacetniPoziv, omejeneMape: opis.omejeneMape, ...(opis.ozadje ? { ozadje: true } : {}),
    });
  }
  return izid;
}

/**
 * N10: --version in prijava agenta z omejenimi mapami tudi v peskovniku (agent ob zagonu nalozi svoje nastavitve in vticnike, ki jih je
 * morda zapisal v prejsnji nalogi). Vrne preverbo, ki ukaz ovije z bwrap.
 * Simbolne povezave in programi pod domom (npr. ~/.local/bin, ~/.local/lib) dobijo --ro-bind, da jih bwrap vidi.
 */
async function preverbaVPeskovniku(agent: AgentId, potPrograma: string, s: Stanje, o: Odvisnosti, preveri: PreverbaZagona, root?: string): Promise<PreverbaZagona> {
  const bwrap = programPeskovnika(o.najdi ?? ((ime: string) => najdiNaPoti(ime)), o.platforma ?? platformaZdaj())!;
  const dom = o.dom ?? homedir();
  const net = await omrezjeAgenta(root, o);
  const programBind: string[] = [];
  const resnicnaPot = await realpath(potPrograma).catch(() => potPrograma);
  const videno = new Set<string>();
  for (const ciljna of [potPrograma, resnicnaPot]) {
    const mapa = path.dirname(ciljna);
    if (!videno.has(mapa) && (mapa === dom || mapa.startsWith(`${dom}${path.sep}`))) {
      videno.add(mapa);
      programBind.push("--ro-bind", mapa, mapa);
    }
  }
  const plasti = [
    ...osnovaPeskovnika(process.env, false), ...net.dns, ...programBind, ...(await nastavitveAgenta(agent, dom)), ...(await skritoVPeskovniku(root, o, agent)),
    ...(await prekrij(await prepovedaneInKljuci(root, s))),
  ];
  const predpona = [...plasti, ...(await maskeVticnic(plasti)), "--chdir", "/tmp", "--"];
  const [prvi, ...pred] = [...net.pred, bwrap];
  return (program, args, rokMs) => preveri(prvi!, [...pred, ...predpona, program, ...args], rokMs);
}

/** Agent, ki ga Lina sme zagnati z nalogo: vklopljen, preverjen in z zacetnim pozivom. Vrne pot programa. */
async function agentZaNalogo(agent: AgentId, s: Stanje, o: Odvisnosti, root: string): Promise<string> {
  let a = (await stanjeAgentov(s, o, false, root)).find((x) => x.id === agent)!;
  if (a.vklopljen && a.pot && a.stanje === "ne-deluje") {
    a = (await stanjeAgentov(s, o, true, root)).find((x) => x.id === agent)!;
  }
  if (!a.vklopljen) throw new ClaudeNalogaNapaka("agent-izklopljen");
  if (a.stanje === "brez-peskovnika") throw new ClaudeNalogaNapaka("peskovnik");
  // claude: stara koda razloga »ni-claude« samo, ko programa res ni na PATH (ne zavajajoco, ko je najden a --version pade)
  if (!a.pot) throw new ClaudeNalogaNapaka(agent === "claude" ? "ni-claude" : "agent-ni-pripravljen");
  if (a.stanje !== "pripravljen") throw new ClaudeNalogaNapaka("agent-ni-pripravljen");
  if (!a.zacetniPoziv) throw new ClaudeNalogaNapaka("agent-brez-poziva");
  return a.pot;
}

// ------------------------------------------------------------------ zagon (potrditev in razporejevalnik)

/** Porocilo naloge; ko obstaja, gre (enkrat na nalogo, spomin-nalog) se v spomin nalog projekta. */
async function porociloVSpomin(root: string, z: ZapisNaloge): Promise<{ besedilo: string; cas: string } | null> {
  const p = await preberiPorocilo(root, z);
  if (p) await zapisiOpazanjeNaloge(root, { nalogaId: z.id, projekt: z.mapa, naloga: z.besedilo, porocilo: p.besedilo }).catch(() => undefined);
  return p;
}

async function steviloHkratnih(root: string, s: Stanje, o: Odvisnosti, zdaj: Date): Promise<number> {
  let n = 0;
  for (const z of s.naloge) if (stejeMedHkratne(z, (await porociloVSpomin(root, z)) !== null, zdaj, zivi(z, o.casZagona ?? casZagonaProcesa))) n++;
  return n;
}

/**
 * EN zagon potrjene ali dodeljene naloge (klice se samo znotraj vVrsti): ista meja hkratnih za potrditev in razporejevalnik. Pred zagonom
 * znova: zgostitev (besedilo, mapa, agent), agent vklopljen in preverjen, terminal, meja hkratnih, mapa po realpath, prepovedane mape.
 */
/** T6: razlogi, pri katerih agent ni dosegljiv (ni namescen, ni prijavljen, preizkusni zagon pade); izklop je lastnikova odlocitev in ni med njimi. */
const AGENT_NEDOSEGLJIV: readonly RazlogNaloge[] = ["ni-claude", "agent-ni-pripravljen"];

/** T18: razlogi neuspelega koraka pregleda, ki pomenijo odpoved AGENTA (pregled dobi naslednji); vse drugo odloci lastnik. */
const ODPOVED_AGENTA: readonly RazlogNaloge[] = [...AGENT_NEDOSEGLJIV, "agent-izklopljen", "agent-brez-poziva", "peskovnik", "zagon", "ozadje-konec", "agent-ustavljen", "mapa-prepovedana", "ni-terminala", "poteklo"];

/**
 * T6 (lastnik 27. 12. 2026: »Tudi ce claude ni dosegljiv se more naloga izvesti«): izbrani agent, ce je pripravljen. Ce je izbran claude
 * in ni dosegljiv: prvi pripravljeni v vrstnem redu AGENTI (brez agentov v ozadju: drug nacin dovoljenj), ki sme v mapo; nihce: »ni-agenta«.
 * Drug izrecno izbrani agent se ne nadomesca (lastnik je izbral ponudnika; zavrnitev z razlogom kot prej). Kvote pred zagonom ni mogoce
 * izmeriti (stanjeAgentov pozna samo namestitev, prijavo in preizkusni zagon).
 */
async function izvajalecZaNalogo(root: string, s: Stanje, o: Odvisnosti, agent: AgentId, mapa: string | null): Promise<{ agent: AgentId; razlog?: RazlogNaloge }> {
  try {
    await agentZaNalogo(agent, s, o, root);
    return { agent };
  } catch (e) {
    if (!(e instanceof ClaudeNalogaNapaka) || !AGENT_NEDOSEGLJIV.includes(e.razlog) || agent !== "claude") throw e;
    for (const a of AGENTI) {
      if (a === agent || OPIS_AGENTOV[a].ozadje || !(await agentZaNalogo(a, s, o, root).then(() => true, () => false))) continue;
      if (mapa === null || (await preveriPrepoved(a, mapa, s).then(() => true, () => false))) return { agent: a, razlog: e.razlog };
    }
    throw new ClaudeNalogaNapaka("ni-agenta");
  }
}

/**
 * Zagon naloge. Neuspel zagon ne pusti sledi (T6, T14, T17): nadomestni izvajalec, razlog dela v izvirniku in posnetek brez kopije iz tega
 * poskusa se razveljavijo, da naslednji poskus zacne enako kot prvi (svez posnetek, izbrani agent, ce je spet dosegljiv).
 */
async function zazeniZapis(root: string, s: Stanje, z: ZapisNaloge, o: Odvisnosti, zdaj: Date): Promise<void> {
  const prej = { agent: z.agent, zgostitev: z.zgostitev, posnetek: z.posnetek, nadomestil: z.nadomestil };
  try {
    await zazeniZapisJedro(root, s, z, o, zdaj);
  } catch (e) {
    if (prej.agent === undefined) delete z.agent;
    else z.agent = prej.agent;
    z.zgostitev = prej.zgostitev;
    if (prej.nadomestil) z.nadomestil = prej.nadomestil;
    else delete z.nadomestil;
    delete z.brezKopije;
    delete z.brezKopijeVzrok;
    if (z.posnetek !== undefined && z.posnetek !== prej.posnetek && z.kopija === undefined) {
      await odstraniPosnetek(depsVodje(o), z.mapa, z.posnetek).catch(() => undefined);
      delete z.posnetek;
    }
    throw e;
  }
}

async function zazeniZapisJedro(root: string, s: Stanje, z: ZapisNaloge, o: Odvisnosti, zdaj: Date): Promise<void> {
  const izbrani = z.agent ?? "claude";
  if (!jeAgent(izbrani) || zgostitevNaloge(z.mapa, z.besedilo, izbrani) !== z.zgostitev) throw new ClaudeNalogaNapaka("zgostitev");
  // T6: glavna naloga (ne korak vodje - pregledovalca izbere izberiPregledovalca) dobi nadomestnega izvajalca, ce izbrani ni dosegljiv
  const izvajalec = z.vloga === undefined ? await izvajalecZaNalogo(root, s, o, izbrani, z.mapa) : { agent: izbrani };
  const agent = izvajalec.agent;
  if (izvajalec.razlog) {
    z.nadomestil = { agent: izbrani, razlog: izvajalec.razlog };
    z.agent = agent;
    // zgostitev veze agenta: ponovni poskus in nadaljnji koraki racunajo z dejanskim izvajalcem
    z.zgostitev = zgostitevNaloge(z.mapa, z.besedilo, agent);
  }
  // NALOGA-76: »Ustavi vse« in Linina zaveza pred zagonom agenta (tudi naloga, ki jo je lastnik ze potrdil, in razporejevalnik)
  // korak, ki ga je dodala Lina sama (pregled, popravek - besedilo vsebuje najdbe, nezaupano), ob »vprasaj« ne tece brez lastnika
  const vrata = await vrataDejanja(root, OPIS_AGENTOV[agent].ozadje === true ? "grok-ozadje" : "agent-claude", `${agent}\n${z.mapa}`, z.besedilo);
  // (vloga nastavi samo dodajKorak: korak vodje brez lastnikove potrditve; Linin predlog, ki ga lastnik potrdi, vloge nima)
  if (vrata.odlocitev === "zavrni" || (vrata.odlocitev === "vprasaj" && z.vloga !== undefined)) throw new ClaudeNalogaNapaka("zaveza");
  // naloga 59: agent v ozadju ne potrebuje terminala
  const ozadje = OPIS_AGENTOV[agent].ozadje === true;
  // agent ACP tece v Lini v peskovniku; Grok brez bwrap (macOS, Windows) ostane v terminalu, opencode brez njega ne tece (omejeneMape)
  const acp = jeAgentAcp(agent) && programPeskovnika(o.najdi ?? ((ime: string) => najdiNaPoti(ime)), o.platforma ?? platformaZdaj())
    ? (o.zazeniAcp ?? (o.zazeni ? null : zazeniAcp))
    : null;
  const razlog = ozadje || acp ? null : razlogTerminala(o);
  if (razlog) throw new ClaudeNalogaNapaka(razlog);
  const program = await agentZaNalogo(agent, s, o, root);
  // Opozorilo ob prvem zagonu (lastnik 24. 11. 2026): brez potrditve »Razumem« Lina ne zazene nobenega agenta (tudi iz razporejevalnika).
  if (!(await opozoriloPotrjeno(root))) throw new ClaudeNalogaNapaka("opozorilo");
  if ((await steviloHkratnih(root, s, o, zdaj)) >= NAJVEC_HKRATNIH) throw new ClaudeNalogaNapaka("polno-hkratne");
  if ((await resnicnaMapa(z.mapa, root, s, o)) !== z.mapa) throw new ClaudeNalogaNapaka("mapa");
  await preveriPrepoved(agent, z.mapa, s);
  // Lina kot vodja: v istem projektu ze dela drug agent -> ta naloga dobi svojo kopijo (nikoli ista mapa, nikoli prepis)
  // naloga 59: agent v ozadju VEDNO v Linini kopiji (nikoli v izvirnem projektu)
  // naloga 60: s stikalom samodejnih map (privzeto vklopljeno) VSAKA glavna naloga dobi svojo kopijo; ce kopija ne uspe in naloga je v
  // projektu sama, dela v izvirniku kot pred nalogo 60 (A1 se vedno prepreci drugo nalogo v isti mapi)
  const nujnaKopija = ozadje || z.kopija !== undefined || (!z.vloga && potrebujeKopijo(s, z));
  let vKopiji = nujnaKopija || (!z.vloga && s.samodejneMape !== false);
  // lastnik 27. 12. 2026: naloga brez kopije VSEENO tece v izvirniku, razlog pa se zapise ob zagonu (ne prej: zagon lahko se caka ali pade)
  let brezKopije: { razlog: RazlogBrezKopije; vzrok?: VzrokBrezKopije } | null = null;
  let izPosnetka = false;
  // svetovalec: samodejna kopija (ne nujna) samo, ce jo tok vodje lahko pripelje do konca - cist git, meja pomnilnika za preizkuse
  // (systemd-run, ne Windows) in pripravljen pregledovalec; sicer naloga, ki je v projektu sama, dela v izvirniku kot prej (brez slepe ulice)
  if (z.kopija === undefined && vKopiji && !nujnaKopija) {
    const d = depsVodje(o);
    // isti vrstni red in kratek stik kot prej ; razlog gre v zapis naloge
    if (ukazZMejo(d.najdi, d.platforma, ["true"]) === null) brezKopije = { razlog: "ni-meje-pomnilnika" };
    else {
      const stanje = await stanjeGita(d, z.mapa);
      if (stanje === null) brezKopije = { razlog: "ni-cist-git" };
      else if (stanje === "umazan") {
        // neshranjene spremembe: kopija iz oznacenega posnetka; brez prostora zanjo naloga ne caka (dela v izvirniku kot prej)
        const prosto = await (o.prostoMB ?? prostoMBPrivzeto)(root);
        if (prosto === null || prosto < (s.pragProstoraMB ?? PRIVZETI_PRAG_MB)) brezKopije = { razlog: "ni-prostora" };
        else izPosnetka = true;
      }
    }
    if (brezKopije) vKopiji = false;
  }
  // A1: v isti mapi, nad- ali podmapi ze dela drug agent (ziv terminal ali neznan PID do roka) - ne hkrati na istih datotekah.
  // Velja za nalogo brez kopije (tudi ce sosednja dela v kopiji: previdno); naloga v svoji kopiji ne dela na izvirniku.
  const casZagona = o.casZagona ?? casZagonaProcesa;
  // N5: korak v ISTI kopiji (popravek, spor) ne tece hkrati z agentom, ki v njej se dela
  const ista = (n: ZapisNaloge) => (vKopiji ? z.kopija !== undefined && n.kopija === z.kopija : vPrepovedani(z.mapa, [n.mapa]));
  if (s.naloge.some((n) => n !== z && ista(n) && terminalZaseda(n, zivi(n, casZagona), zdaj))) {
    throw new ClaudeNalogaNapaka("mapa-zasedena");
  }
  if (z.kopija === undefined && vKopiji) {
    const d = depsVodje(o);
    // naloga 60: premalo prostora za kopijo -> naloga caka (drug disk samo po lastnikovi izbiri; te izbire se ni)
    const prosto = await (o.prostoMB ?? prostoMBPrivzeto)(root);
    if (prosto === null || prosto < (s.pragProstoraMB ?? PRIVZETI_PRAG_MB)) throw new ClaudeNalogaNapaka("prostor");
    // naloga 60: tekoca naloga v istem projektu spreminja iste datoteke -> odcep od njene veje ali cakanje
    // T1: odcep ima prednost tudi v umazanem projektu (veja prve naloge ze nosi njen posnetek); svoj posnetek samo brez odcepa
    const odcep = await izberiOdcep(d, s, z);
    if (odcep) izPosnetka = false;
    try {
      let posnetek: string | undefined;
      // nujna kopija v umazanem git projektu tudi iz posnetka: kopija mape se z git nalogami istega projekta ne zdruzi; ce posnetek
      // ne uspe, ostane kopija mape kot prej (nujna kopija se zaradi posnetka nikoli ne zavrne)
      const nujniPosnetek = !izPosnetka && !odcep && (await stanjeGita(d, z.mapa)) === "umazan";
      // T14: oznaka iz prejsnjega poskusa te naloge (zagon se je ustavil pred agentom, kopije ni) - nov poskus naredi SVEZ posnetek
      if (z.posnetek !== undefined) {
        await odstraniPosnetek(d, z.mapa, z.posnetek).catch(() => undefined);
        delete z.posnetek;
      }
      if (izPosnetka || nujniPosnetek) {
        const p = await posnetekSprememb(d, root, z.id, z.mapa, zdaj).catch((e) => {
          if (izPosnetka) throw e;
          return null;
        });
        if (p) {
          // zapisano tudi, ce kopija potem ne uspe: posnetek ostane kot varnostna kopija stanja pred nalogo
          z.posnetek = p.ref;
          posnetek = p.commit;
        }
      }
      const k = await ustvariKopijo(d, root, z.id, z.mapa, {
        veja: vejaNaloge(agent, z.id), ...(odcep ? { od: odcep.od } : {}), ...(nujnaKopija ? {} : { samoGit: true }), ...(posnetek ? { posnetek } : {}),
      });
      z.kopija = k.kopija;
      z.vodja = {
        projekt: z.mapa, git: k.git, osnova: k.osnova, faza: "dela", krog: 0, najdbe: null, pregledovalec: s.pregledovalec ?? "claude",
        ...(k.veja ? { veja: k.veja } : {}), ...(odcep ? { odcep: odcep.id } : {}),
      };
      const lastnistvo = await idMapeKopije(k.kopija);
      if (lastnistvo) z.vodja.lastnistvo = lastnistvo;
    } catch (e) {
      if (nujnaKopija || odcep) throw new ClaudeNalogaNapaka("kopija");
      vKopiji = false;
      // B3: napaka se ne pogoltne - v zapis gre KODA vzroka (opisNapake: zaprt nabor), nikoli sporocilo (vsebuje pot povezave ali izpis gita)
      const sporocilo = e instanceof Error ? e.message : "";
      const opis = opisNapake(sporocilo).opis;
      const vzrok: VzrokBrezKopije = sporocilo === "posnetek: filter" ? "filter" : sporocilo === "posnetek: vgnezden" ? "vgnezden" : opis === "povezava" || opis === "kopija-velika" ? opis : "neznano";
      brezKopije = { razlog: "kopija-ni-uspela", vzrok };
      // nazaj v izvirnik: A1 kot za nalogo brez kopije (zgornja preverba je veljala za kopijo)
      if (s.naloge.some((n) => n !== z && ista(n) && terminalZaseda(n, zivi(n, casZagona), zdaj))) throw new ClaudeNalogaNapaka("mapa-zasedena");
    }
  }
  if (z.kopija !== undefined && !vDelu(root, z.kopija)) throw new ClaudeNalogaNapaka("kopija");
  const delovna = z.kopija ?? z.mapa;
  // A4: agent z omejenimi mapami samo v peskovniku (tudi s praznim seznamom prepovedanih); pred NALOGA.md, da zavrnitev ne pusti sledi
  const peskovnik = acp && jeAgentAcp(agent) ? await ovojAcp(root, agent, program, z, delovna, s, o) : OPIS_AGENTOV[agent].omejeneMape || ozadje ? await ovojPeskovnika(root, agent, z, delovna, s, o) : [];
  if (ozadje && (z.kopija === undefined || !peskovnik.length)) throw new ClaudeNalogaNapaka("peskovnik");

  // slepi pregled: pregledovalec dobi samo diff (brez pregleda projekta in spomina prejsnjih nalog)
  const slepo = z.vloga === "pregled";
  const pregledProjekta = !slepo && jeNovProjekt(s.naloge, z.mapa, z.id)
    ? await sestaviPregledProjekta(z.mapa, { dir: root }).catch(() => "")
    : "";
  const spominKazalo = slepo ? "" : await kazaloZaProjekt(root, z.mapa, { poizvedba: z.besedilo }).catch(() => "");
  // prvi korak NACRT: samo Claude Code ima skil diagram-design, drugi agenti dobijo navodilo za preprost SVG
  // koraki vodje (pregled, popravek, spor) nimajo koraka NACRT: besedilo popravka vsebuje najdbe pregledovalca
  const nacrt = !z.vloga && jeNacrtovanje(z.besedilo) && (await jeNacrtVklopljen(root)) ? (agent === "claude" ? "diagram-design" : "svg") : undefined;
  // tocke naloge (24. 11. 2026): vsaka potrebuje dokaz v porocilu; koraki vodje imajo svojo obliko porocila (razberiNajdbe)
  if (!z.vloga) z.tocke ??= tockeNaloge(z.besedilo);

  // Nova mapa naloge; obstojeca (ali simbolna povezava) se ne uporabi. NALOGA.md samo z »wx« (nikoli prepis).
  const mapaNalog = path.join(delovna, MAPA_NALOG);
  await mkdir(mapaNalog, { mode: 0o700 }).catch(async (e: NodeJS.ErrnoException) => {
    if (!(await zasedenoIme(e.code, mapaNalog))) throw e; // NALOGA-106: na Windows tudi EPERM, ce ime obstaja ali je v brisanju (NALOGA-97 a4)
  });
  if (!(await lstat(mapaNalog)).isDirectory()) throw new ClaudeNalogaNapaka("naloga-obstaja");
  const mapaNaloge = path.join(mapaNalog, z.id);
  try {
    await mkdir(mapaNaloge, { mode: 0o700 });
    await writeFile(path.join(mapaNaloge, DATOTEKA_NALOGE), vsebinaNaloge(z, zdaj, { pregledProjekta, spominKazalo, nacrt, tocke: z.tocke && navodiloTock(z.tocke) }), { mode: 0o600, flag: "wx" });
  } catch {
    throw new ClaudeNalogaNapaka("naloga-obstaja");
  }

  const najdi = o.najdi ?? ((ime: string) => najdiNaPoti(ime));
  const terminal = ukazTerminala(najdi, o.platforma ?? platformaZdaj(), o.razresi);
  const argv = argvAgenta(agent, pozivZaClaude(z.id));
  // Naloga 23: Claude Code brez peskovnika (Linux, macOS; Windows nima Unix vticnice) tece v Lini (vprasanja za dovoljenje in dnevnik dela v Lini), ne v terminalu
  const vLini = agent === "claude" && !peskovnik.length && !jeWindows(o.platforma ?? platformaZdaj())
    ? (o.zazeniVLini ?? (o.zazeni ? null : zazeniVLini))
    : null;
  if (!ozadje && !acp && ("razlog" in terminal || !argv)) throw new ClaudeNalogaNapaka("ni-terminala");
  z.potrjeno = zdaj.toISOString();
  z.mapaId = await idMape(mapaNaloge);
  const ocena = ocenaTrajanja(s.naloge, agent, z.besedilo.length);
  const konec = new Date(zdaj.getTime() + ocena.ms).toISOString();
  z.ocena = { konec, groba: ocena.groba };
  // lasten opomnik ob oceni konca (AGENTS.md »Lina kot vodja«); razporejevalnik ga ob preteku preveri in po potrebi nastavi novega
  z.opomnik = { cas: konec, razlog: null, krog: 0 };
  // Rezervacija PRED zagonom (CodeRabbit): ce zapis po zagonu ne uspe, ostane »zaganja« - ni drugega zagona, mesto je zasedeno, porocilo se bere.
  z.stanje = "zaganja";
  z.razlog = null;
  // (razlog iz prejsnjega neuspelega poskusa pobrise ovoj zazeniZapis; tu se zapise samo razlog TEGA zagona)
  if (brezKopije) {
    z.brezKopije = brezKopije.razlog;
    if (brezKopije.vzrok) z.brezKopijeVzrok = brezKopije.vzrok;
  }
  await zapisi(root, s);
  // NALOGA-76 (3. slepi pregled B3): »Ustavi vse« med vrati in zagonom (kopija, peskovnik) - preveri znova tik pred zagonom
  if (await ustavljenoVse(root)) {
    z.stanje = "dodeljeno";
    z.razlog = "zaveza";
    // T17: naloga se ni zagnala - razlog dela v izvirniku velja sele ob zagonu
    delete z.brezKopije;
    delete z.brezKopijeVzrok;
    await zapisi(root, s);
    // naslednji zagon mapo naloge ustvari znova (sicer mkdir vrze »naloga-obstaja«); samo nasa NALOGA.md in prazna mapa, brez rekurzije
    await unlink(path.join(mapaNaloge, DATOTEKA_NALOGE)).catch(() => undefined);
    await rmdir(mapaNaloge).catch(() => undefined);
    return;
  }
  try {
    const zazeniOzadje = o.zazeniOzadje ?? ((r: string, n: string, u: readonly string[], c: string, e: NodeJS.ProcessEnv, k?: () => void) => zazeniGrokVOzadju(r, n, u, c, e, { obKoncu: k }));
    const pid = ozadje
      // naloga 72: v paketu je process.execPath Electron (lupina/main.js), posredovalnik -e zato potrebuje ELECTRON_RUN_AS_NODE (grok ga ne dobi)
      ? await zazeniOzadje(root, z.id, [...peskovnik, ...ukazZPosredovalnikom(process.execPath, program, argvGrokOzadje(pozivZaClaude(z.id), delovna))], delovna,
        { ...okoljeZaAgenta(), ...(process.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: "1" } : {}) }, () => void konecOzadja(root, z.id))
      : acp && jeAgentAcp(agent)
        ? await zazeniAgentaAcp(root, o.dom ?? homedir(), z, agent, acp, peskovnik, program, delovna)
      : vLini
        ? await vLini(root, z.id, program, pozivZaClaude(z.id), delovna, okoljeZaAgenta())
        : "razlog" in terminal || !argv
          ? Promise.reject(new ClaudeNalogaNapaka("ni-terminala"))
          : await (o.zazeni ?? privzetiZagonTerminala)(terminal.program, [...terminal.predpona, ...peskovnik, program, ...argv], delovna, okoljeZaAgenta());
    z.stanje = "tece";
    if (acp && jeAgentAcp(agent)) z.acp = "tece";
    if (typeof pid === "number") {
      z.pid = pid;
      z.pidZagon = (o.casZagona ?? casZagonaProcesa)(pid) ?? undefined;
    }
  } catch {
    z.stanje = "napaka";
    z.razlog = "zagon";
    // T17: agent se ni zagnal, v izvirniku ni delal nihce
    delete z.brezKopije;
    delete z.brezKopijeVzrok;
  }
  await zapisi(root, s);
}

/** Izbrani model OpenCode; pri vec datotekah velja zadnja (tak vrstni red ima tudi OpenCode). */
async function modelOpenCode(dom: string): Promise<string | null> {
  let model: string | null = null;
  for (const ime of ["config.json", "opencode.json", "opencode.jsonc"]) {
    const v = await readFile(path.join(dom, ".config", "opencode", ime), "utf8").catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? "{}" : ""));
    model = modelIzNastavitev(v) ?? model;
  }
  return model;
}

async function zazeniAgentaAcp(root: string, dom: string, z: ZapisNaloge, agent: AgentAcp, zazeni: typeof zazeniAcp, peskovnik: readonly string[], program: string, delovna: string): Promise<number> {
  const resnicni = (await kanonicna(program)) ?? program;
  const poziv = `${pozivZaClaude(z.id)}${z.kopija ? ` ${PRAVILO_GROKA}` : ""}`;
  const m = { ime: OPIS_AGENTOV[agent].ime, ...(agent === "opencode" ? { model: await modelOpenCode(dom) } : {}), obKoncu: (i: IzidAcp) => konecOzadja(root, z.id, i) };
  // Agent nima omrezja gostitelja: ven samo prek Lininega posrednika (naloga 70), ki mora teci pred peskovnikom. »opencode acp« odpre tudi
  // streznik HTTP brez gesla (izmerjeno); v lastnem omreznem prostoru ga drugi programi na racunalniku ne dosezejo.
  const omrezje = potiTeka(root, z.id).omrezje;
  await mkdir(path.dirname(omrezje), { recursive: true, mode: 0o700 });
  const posrednik = agent === "grok" ? await zazeniPosrednikGroka(omrezje) : await zazeniPosrednikGroka(omrezje, poveziJavno(), ciljJavni);
  const okolje = { ...okoljeZaAgenta(), ...(agent === "opencode" ? OKOLJE_OPENCODE : {}), ...(process.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: "1" } : {}) };
  return await zazeni(root, z.id, [...peskovnik, ...ukazZPosredovalnikom((await kanonicna(process.execPath)) ?? process.execPath, resnicni, argvAcp(agent))], delovna, okolje, poziv, { ...m, zapri: posrednik.zapri });
}

/**
 * Naloga 59: konec agenta v ozadju je gotov (izhod procesa). Brez porocila naloga ne sme zasedati mesta do roka 2 h (stejeMedHkratne):
 * stanje »napaka«, razlog »ozadje-konec«, vodja k lastniku. Agenta ACP, ki ga je Lina ustavila ali se je ustavil sam, tudi porocilo ne resi:
 * delo po krsitvi ne sme v pregled in zdruzitev. Sicer s porocilom ostane obicajna pot (razporejevalnik: koncano/nepopolno, vodja).
 */
async function konecOzadja(root: string, id: string, izid?: IzidAcp): Promise<void> {
  await vVrsti(root, async () => {
    const s = await preberi(root);
    const z = s.naloge.find((n) => n.id === id);
    if (!z || (z.stanje !== "tece" && z.stanje !== "zaganja")) return;
    const porocilo = await preberiPorocilo(root, z);
    if (porocilo && izid?.uspeh !== false) {
      if (!z.acp) return;
      z.acp = "koncano";
      return await zapisi(root, s);
    }
    z.stanje = "napaka";
    z.razlog = porocilo ? "agent-ustavljen" : "ozadje-konec";
    // delo v kopiji ostane: odloci lastnik (koncna faza, zato projekt ni zaklenjen v kopije); preklic pa je ze lastnikova odlocitev (prazno)
    if (z.vodja && !jeKoncnaFaza(z.vodja.faza)) vLastnika(z, "korak");
    await zapisi(root, s);
  }).catch(() => undefined);
}

// ------------------------------------------------------------------ dogodek »naloga koncana«

const poslusalci = new Set<(d: DogodekNalogaKoncana) => void>();
/** Narocnina na »naloga koncana« (pregled in zdruzitev dela vec agentov ga bosta uporabila); vrne odjavo. Dogodek pride natanko enkrat. */
export function obNalogaKoncana(fn: (d: DogodekNalogaKoncana) => void): () => void {
  poslusalci.add(fn);
  return () => {
    poslusalci.delete(fn);
  };
}

/**
 * Za orkestrator (dodeli pomocniku): stanje naloge in, ko je koncana, njeno porocilo po isti varni poti kot zavihek Racunalnik.
 * null = naloge ni. Koncna stanja so vsa, ki ne cakajo vec (koncano, nepopolno, odklonjeno, poteklo, napaka, preklicano).
 */
export async function izidNalogePomocnika(
  dir: string | undefined,
  id: string,
  o: { casZagona?: (pid: number) => string | null; zdaj?: Date } = {},
): Promise<{ koncano: boolean; stanje: string; porocilo: string | null } | null> {
  const root = resolveDataDir(dir);
  const z = (await preberi(root)).naloge.find((n) => n.id === id);
  if (!z) return null;
  // terminal zaprt brez porocila: orkestrator ne caka do roka; zapis ostane tece (lastnik ga vidi z opomnikom »terminal-zaprt«)
  if (z.stanje === "tece" && pomocnikBrezPorocila(z, zivi(z, o.casZagona ?? casZagonaProcesa), (await preberiPorocilo(root, z).catch(() => null)) !== null, o.zdaj ?? new Date())) {
    return { koncano: true, stanje: "brez-porocila", porocilo: null };
  }
  // potekel predlog se na disk zapise sele ob naslednjem ustvarjanju naloge - tu ga izracunamo sproti (kot javno())
  const stanje = z.stanje === "caka" && jePotekel(z, new Date()) ? "poteklo" : z.stanje;
  const koncano = ["koncano", "nepopolno", "odklonjeno", "poteklo", "napaka", "preklicano"].includes(stanje);
  const p = koncano ? await preberiPorocilo(root, z).catch(() => null) : null;
  return { koncano, stanje, porocilo: p?.besedilo ?? null };
}

// ------------------------------------------------------------------ Lina kot vodja: pregled in zdruzitev dela vec agentov

/**
 * Kopija je potrebna, ko v istem projektu ze dela drug agent (tece v izvirniku ali je v poteku pregleda/zdruzitve) ali ko zdruzeno delo
 * caka na »Uveljavi«. Naloga, ki je v projektu sama, dela v izvirniku kot prej (brez pregleda in zdruzitve, zgostitev enaka).
 */
function potrebujeKopijo(s: Stanje, z: ZapisNaloge): boolean {
  return s.naloge.some(
    (n) =>
      n.id !== z.id &&
      n.mapa === z.mapa &&
      ((n.kopija === undefined && (n.stanje === "tece" || n.stanje === "zaganja")) || (n.vodja !== undefined && !jeKoncnaFaza(n.vodja.faza))),
  ) || (s.zdruzitve?.[z.mapa]?.naloge.length ?? 0) > 0; // zdruzeno delo caka na »Uveljavi«: izvirnik se ne sme premakniti mimo njega
}

/** Naloga 60: prosti prostor v MB (statfs, prostor za neskrbnika); null ob napaki. */
async function prostoMBPrivzeto(mapa: string): Promise<number | null> {
  try {
    const st = await statfs(mapa);
    return Math.floor((Number(st.bavail) * Number(st.bsize)) / (1024 * 1024));
  } catch {
    return null;
  }
}

/**
 * Naloga 60, tocka 2: ce tekoca naloga v istem projektu (git kopija, faza ni koncna) spreminja iste datoteke, se nova kopija odcepi od
 * njenega pregledanega commita (glava). Prekrivanje oceni oceniPrekrivanje iz besedila nove naloge in datotek tekoce; »dvom«, prekrivanje
 * z delom, ki se ni zapisano (glave ni - agent se dela), ali prekrivanje z vec nalogami = cakanje (»caka-odcep«). Samo branje gita.
 */
async function izberiOdcep(d: DepsVodje, s: Stanje, z: ZapisNaloge): Promise<{ id: string; od: string } | null> {
  if (z.vloga) return null;
  let izbrana: { id: string; od: string } | null = null;
  for (const n of s.naloge) {
    const v = n.vodja;
    if (n.id === z.id || n.vloga || n.mapa !== z.mapa || n.kopija === undefined || !v?.git || jeKoncnaFaza(v.faza)) continue;
    const datoteke = await spremenjeneDatoteke(d, v.projekt, n.kopija, v.osnova);
    const ocena = datoteke === null ? "dvom" : oceniPrekrivanje(z.besedilo, datoteke);
    if (ocena === "ne") continue;
    if (ocena === "dvom" || !v.glava || izbrana) throw new ClaudeNalogaNapaka("caka-odcep");
    izbrana = { id: n.id, od: v.glava };
  }
  return izbrana;
}

/**
 * Naloga 60, tocka 4: odstrani kopijo glavne naloge m (samo Linina git kopija z zapisom lastnistva, odstraniKopijo preveri vse). Porocila
 * gredo v arhiv; vse naloge z isto kopijo (popravek, spor) berejo naprej iz arhiva (nov id mape naloge, ker je arhiv nova mapa).
 */
async function odstraniKopijoNaloge(root: string, s: Stanje, m: ZapisNaloge, o: Odvisnosti, zahtevajZdruzeno: boolean, zdaj: Date): Promise<void> {
  const v = m.vodja;
  if (!v?.git || m.kopija === undefined || v.odstranjeno) throw new Error("odstrani: ni kopije");
  if (kopijaZiva(s, m.kopija, o, zdaj)) throw new Error("odstrani: agent dela");
  const stara = m.kopija;
  const arhiv = await odstraniKopijo(depsVodje(o), root, m.id, { projekt: v.projekt, kopija: stara, lastnistvo: v.lastnistvo, glava: v.glava, osnova: v.osnova, zahtevajZdruzeno });
  v.odstranjeno = zdaj.toISOString();
  // T11: oznaka posnetka je sluzila kopiji; z njo se odstrani (veja naloge lina/<agent>-<id> posnetek se vedno doseze, dokler obstaja)
  if (m.posnetek !== undefined) {
    await odstraniPosnetek(depsVodje(o), v.projekt, m.posnetek).catch(() => undefined);
    delete m.posnetek;
  }
  for (const n of s.naloge) {
    if (n.kopija !== stara) continue;
    n.kopija = arhiv;
    const mapaNaloge = path.join(arhiv, MAPA_NALOG, n.id);
    if (n.mapaId) n.mapaId = await idMape(mapaNaloge).catch(() => n.mapaId);
  }
}

/** Naloga 60: velikost mape v bajtih (brez node_modules, .git; brez sledenja povezavam; meja 200 000 vnosov), predpomnjena 60 s. */
const velikosti = new Map<string, { b: number | null; do: number }>();
async function velikostMape(p: string): Promise<number | null> {
  const prej = velikosti.get(p);
  if (prej && prej.do > Date.now()) return prej.b;
  let b = 0;
  let n = 0;
  const vrsta = [p];
  try {
    while (vrsta.length) {
      const mapa = vrsta.pop()!;
      for (const e of await readdir(mapa, { withFileTypes: true })) {
        if (++n > 200_000) throw new Error("prevec");
        // pregled krog 3 #5: samo na korenu (Linina povezava node_modules in datoteka .git); povezave se ne stejejo nikjer
        if (mapa === p && (e.name === "node_modules" || e.name === ".git")) continue;
        const pot = path.join(mapa, e.name);
        if (e.isDirectory()) vrsta.push(pot);
        else if (e.isFile()) b += (await lstat(pot)).size;
      }
    }
  } catch {
    velikosti.set(p, { b: null, do: Date.now() + 60_000 });
    return null;
  }
  velikosti.set(p, { b, do: Date.now() + 60_000 });
  return b;
}

const TECE: readonly StanjeNaloge[] = ["tece", "zaganja", "dodeljeno"];

/** Slepi pregled #3: v kopiji se dela kateri koli agent (glavna naloga, popravek, spor) - ziv terminal ali neznan PID do roka. */
function kopijaZiva(s: Stanje, kopija: string, o: Odvisnosti, zdaj: Date): boolean {
  const casZagona = o.casZagona ?? casZagonaProcesa;
  return s.naloge.some((n) => n.kopija === kopija && (TECE.includes(n.stanje) || terminalZaseda(n, zivi(n, casZagona), zdaj)));
}

async function mapeAgentov(root: string, s: Stanje, o: Odvisnosti = {}, zdaj = new Date()): Promise<MapaAgenta[]> {
  const izid: MapaAgenta[] = [];
  for (const z of s.naloge) {
    const v = z.vodja;
    if (z.vloga || z.kopija === undefined || !v || v.odstranjeno || !vDelu(root, z.kopija)) continue;
    izid.push({
      id: z.id, agent: z.agent ?? "claude", naloga: z.besedilo.slice(0, 200), stanje: z.stanje, faza: v.faza, pot: z.kopija, veja: v.veja ?? null,
      velikost: await velikostMape(z.kopija),
      odstranljiva: v.git && !!v.lastnistvo && !kopijaZiva(s, z.kopija, o, zdaj) && jeKoncnaFaza(v.faza) && v.faza !== "zdruzeno",
    });
  }
  return izid;
}

function depsVodje(o: Odvisnosti, root?: string): DepsVodje {
  return {
    ...(root ? { peskovnik: (mapa: string) => ovojPreizkusa(root, o, mapa) } : {}),
    najdi: o.najdi ?? ((ime: string) => najdiNaPoti(ime)),
    platforma: o.platforma ?? platformaZdaj(),
    izvedi: o.izvedi ?? privzetoIzvedi,
    izvediPreizkus: o.izvediPreizkus ?? privzetoIzvedi,
    okolje: { ...vodiloSeje(okoljeZaAgenta()), GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" },
  };
}

/** systemd-run --user potrebuje vodilo seje; ce ga Lina nima v okolju (zagon kot storitev), privzeto /run/user/<uid> kot z-mejo-pomnilnika. */
function vodiloSeje(okolje: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (typeof process.getuid !== "function") return okolje;
  const xdg = okolje.XDG_RUNTIME_DIR || `/run/user/${process.getuid()}`;
  return { ...okolje, XDG_RUNTIME_DIR: xdg, DBUS_SESSION_BUS_ADDRESS: okolje.DBUS_SESSION_BUS_ADDRESS || `unix:path=${xdg}/bus` };
}

/** »zamujeno« (Lina se je vmes znova zagnala) ni neuspeh: korak caka lastnikovo potrditev (Zazeni zdaj) kot vsaka zamujena naloga. */
const NEUSPELI_KORAK: readonly StanjeNaloge[] = ["napaka", "poteklo", "odklonjeno", "preklicano"];

/**
 * Naloga, ki jo Lina doda sama za glavno nalogo (pregled, popravek, spor): »dodeljeno« s pogojem zdaj, zagon prek razporejevalnika z
 * ISTIMI vrati kot vsak zagon (agent vklopljen in preverjen, opozorilo, meja hkratnih, mapa izvirnega projekta, prepovedane mape).
 * Pooblastilo: lastnikova potrditev glavne naloge velja za njen pregled in popravke (najvec NAJVEC_KROGOV krogov), nato odloci lastnik.
 */
function dodajKorak(s: Stanje, m: ZapisNaloge, vloga: VlogaNaloge, agent: AgentId, besedilo: string, kopija: string, zdaj: Date): ZapisNaloge | null {
  // N8: besedilo, ki ni sprejeto, nikoli ne postane prazna naloga (samo »popravek«): korak gre k lastniku z razlogom
  const cisto = ocistiBesediloNaloge(besedilo) ?? ocistiBesediloNaloge(besedilo.slice(0, 7000));
  // NALOGA-76: korak z vzorcem zaveze (orodje napada, skodljiva koda, povratna lupina ...) ne tece samodejno - odloci lastnik
  if (!cisto || presodiDejanje(`${agent}\n${m.mapa}`, cisto).odlocitev !== "dovoli") {
    vLastnika(m, "korak");
    return null;
  }
  const z: ZapisNaloge = {
    id: randomBytes(8).toString("hex"), izvor: "lina", agent, mapa: m.mapa, besedilo: cisto, zgostitev: zgostitevNaloge(m.mapa, cisto, agent),
    stanje: "dodeljeno", ustvarjeno: zdaj.toISOString(), potrjeno: null, razlog: null, pogoj: { vrsta: "zdaj" }, sprozeno: zdaj.toISOString(),
    vloga, za: m.id, kopija,
  };
  s.naloge = obreziZgodovino([...s.naloge, z], zdaj);
  m.vodja!.korak = z.id;
  return z;
}

function vLastnika(m: ZapisNaloge, razlog: RazlogVodje, napaka?: string): void {
  m.vodja!.faza = "lastnik";
  m.vodja!.razlog = razlog;
  delete m.vodja!.opis;
  delete m.vodja!.podrobnost;
  if (napaka === undefined) return;
  const o = opisNapake(napaka);
  m.vodja!.opis = o.opis;
  if (o.podrobnost) m.vodja!.podrobnost = o.podrobnost;
}

/**
 * Tocka 8: zdruzitev po neuspelem »Uveljavi«. Izvirnik je sel NAPREJ (git) -> osvezitev kot prej (korak vodje zdruzi izvirnik in preizkusi).
 * Vse drugo (premaknjena veja, umazan ali spremenjen izvirnik, nevarna nastavitev, patch) -> razlog »uveljavi« z besedilom; vmesnik ponudi
 * »Osvezi na novo osnovo« (ponovna zdruzitev pregledanega dela na trenutni izvirnik, preizkusi, ob sporu nov pregled) in »Prenesi kot popravek«.
 */
export function zdruzitevPoNeuspehu(zd: Zdruzitev, napaka: string): Zdruzitev {
  const { opis: _o, podrobnost: _p, ...brez } = zd;
  if (napaka === "izvirnik: premaknjen" && zd.git && zd.razlog !== "vrnjen") return { ...brez, osvezi: true, razlog: null };
  const o = opisNapake(napaka);
  return { ...brez, osvezi: false, razlog: "uveljavi", opis: o.opis, ...(o.podrobnost ? { podrobnost: o.podrobnost } : {}) };
}

function potDiffa(root: string, m: ZapisNaloge): string {
  return path.join(root, MAPA_DELA_VODJE, m.id, `krog-${m.vodja!.krog}.diff`);
}

/**
 * Lastnik 27. 12. 2026 (»Naloga se more tudi pregledati tudi če ni drugega pregledovalca«): pregled se vedno opravi.
 * (a) nastavljeni pregledovalec (lastnikova izbira, tudi ce je isti kot izvajalec - kot do zdaj); (b) drug pripravljen agent, nikoli
 * izvajalec; (c) izvajalec sam v loceni seji (pregled je vedno nova naloga, ki dobi samo diff). Vrstni red v (b) je vrstni red seznama
 * AGENTI: stalen in isti kot v nastavitvah, da je izbira ponovljiva in jo lastnik lahko predvidi. Pripravljenost presodi agentZaNalogo,
 * prepovedane mape preveriPrepoved (ista vrata kot ob zagonu koraka); nobenega dodatnega filtra vsebine.
 */
async function izberiPregledovalca(root: string, s: Stanje, o: Odvisnosti, m: ZapisNaloge, brez: readonly AgentId[] = []): Promise<AgentId | null> {
  const izvajalec = m.agent ?? "claude";
  const nastavljeni = s.pregledovalec ?? "claude";
  const pripravljen = async (a: AgentId) => !brez.includes(a) && !!OPIS_AGENTOV[a].zacetniPoziv
    && (await agentZaNalogo(a, s, o, root).then(() => true, () => false)) && (await preveriPrepoved(a, m.mapa, s).then(() => true, () => false));
  // lastnik 27. 12. 2026: dosegljiv nastavljeni pregledovalec pregleda tudi, ko je sam izvajalec (locena seja); drug ponudnik razlik
  // samo zato ne dobi. Drug agent pride na vrsto sele, ko nastavljeni ni dosegljiv.
  if (await pripravljen(nastavljeni)) return nastavljeni;
  // T7/T8: agent, ki je z izvajalcem ista identiteta (isti program ali skupna mapa nastavitev), sele za vsemi drugimi
  const drugi = AGENTI.filter((a) => a !== nastavljeni && a !== izvajalec);
  for (const a of [...drugi.filter((a) => !istaIdentiteta(a, izvajalec)), ...drugi.filter((a) => istaIdentiteta(a, izvajalec))]) if (await pripravljen(a)) return a;
  return (await pripravljen(izvajalec)) ? izvajalec : null;
}

const skupneNastavitve = (a: AgentId, b: AgentId) => (OPIS_AGENTOV[a].nastavitve ?? []).some((n) => (OPIS_AGENTOV[b].nastavitve ?? []).includes(n));
/** T7/T8: isti agent, isti program (grok in grok-ozadje) ali skupna mapa nastavitev (agy in gemini: ~/.gemini). */
const istaIdentiteta = (a: AgentId, b: AgentId) => a === b || OPIS_AGENTOV[a].program === OPIS_AGENTOV[b].program || skupneNastavitve(a, b);

/**
 * Pregled dobi `agent`. Ista identiteta kot izvajalec se oznaci (pregledSam); taka locena seja steje kot pregled samo, ce drzijo pogoji
 * lastnika (27. 12. 2026) - kar ne drzi, se zapise (pregledNeLocen): skupna zapisljiva mapa nastavitev ali tek brez peskovnika.
 */
function nastaviPregledovalca(m: ZapisNaloge, agent: AgentId, o: Odvisnosti): void {
  const izvajalec = m.agent ?? "claude";
  const v = m.vodja!;
  v.pregledovalec = agent;
  delete v.pregledSam;
  delete v.pregledNeLocen;
  if (!istaIdentiteta(agent, izvajalec)) return;
  v.pregledSam = true;
  const bwrap = programPeskovnika(o.najdi ?? ((ime: string) => najdiNaPoti(ime)), o.platforma ?? platformaZdaj());
  if (skupneNastavitve(agent, izvajalec)) v.pregledNeLocen = "nastavitve";
  else if (!bwrap || !(OPIS_AGENTOV[agent].omejeneMape || OPIS_AGENTOV[agent].ozadje || jeAgentAcp(agent))) v.pregledNeLocen = "brez-peskovnika";
}

type IzidDela = { ok: true; v: unknown } | { ok: false; napaka: string };
type DeloVodje = { id: string; izvedi: () => Promise<unknown>; zapisi: (s: Stanje, m: ZapisNaloge, izid: IzidDela) => void };

/** Naslednje delo vodje iz stanja (klice se v vVrsti); pocasni del (git, diff, preizkusi) je v izvedi, zunaj vrste. */
async function izberiDeloVodje(root: string, s: Stanje, o: Odvisnosti, zdaj: Date): Promise<DeloVodje | null> {
  const d = depsVodje(o, root);
  for (const m of s.naloge) {
    const v = m.vodja;
    if (!v || jeKoncnaFaza(v.faza) || m.kopija === undefined) continue;
    const kopija = m.kopija;
    // diff za pregled: glavni agent, popravek ali razresitev spora je koncal
    const diffInPregled = (): DeloVodje => ({
      id: m.id,
      izvedi: async () => {
        const krog = v.krog + 1;
        const df = await diffKopije(d, root, m.id, kopija, v, krog);
        return { df, krog, mapa: df.prazen ? null : await pripraviPregled(root, m.id, krog, df.pot), agent: df.prazen ? null : await izberiPregledovalca(root, s, o, m) };
      },
      zapisi: (_s2, m2, izid) => {
        if (!izid.ok) return vLastnika(m2, "diff", izid.napaka);
        const r = izid.v as { df: { sha: string; prazen: boolean; glava?: string }; krog: number; mapa: string | null; agent: AgentId | null };
        if (r.df.prazen || !r.mapa) {
          m2.vodja!.faza = "prazno";
          return;
        }
        m2.vodja!.krog = r.krog;
        m2.vodja!.diff = r.df.sha;
        if (r.df.glava) m2.vodja!.glava = r.df.glava;
        delete m2.vodja!.odpovedali;
        // noben agent ni pripravljen (tudi izvajalec ne): delo ostane v kopiji, odloci lastnik - nikoli zdruzitev brez pregleda
        if (!r.agent) return vLastnika(m2, "brez-pregleda");
        nastaviPregledovalca(m2, r.agent, o);
        m2.vodja!.faza = "pregled";
        dodajKorak(_s2, m2, "pregled", r.agent, navodiloPregleda(), r.mapa, zdaj);
      },
    });
    if (v.faza === "dela") {
      // nepopolna naloga je tudi koncala delo: pregled in zdruzitev tega, kar je narejeno (manjkajoce gredo v predlog)
      if (m.stanje === "koncano" || m.stanje === "nepopolno") return diffInPregled();
      if (NEUSPELI_KORAK.includes(m.stanje)) return { id: m.id, izvedi: async () => null, zapisi: (_s, m2) => vLastnika(m2, "korak") };
      continue;
    }
    if (v.faza === "pregled" || v.faza === "popravek" || v.faza === "spor") {
      const k = s.naloge.find((n) => n.id === v.korak);
      // pregledovalec je odpovedal po dodelitvi (zagon padel ali potekel; ne lastnikov preklic): pregled istega diffa dobi naslednji
      // pripravljeni, vsak najvec enkrat na krog; ce ni nikogar, delo ostane v kopiji (lastnik, »brez-pregleda«)
      // umrl med pregledom: tece, proces ne zivi, porocila ni in rok naloge (2 h) je minil - sicer bi pregled za vedno obtical v »tece«
      // shortcut: caka poln rok naloge (porocilo lahko pride tudi po zaprtju terminala); hitreje z odlogom pomocnikBrezPorocila, ce bo treba
      // T5: rok velja tudi za ziv proces brez porocila (agent brez kvote z odprtim terminalom): korak se oznaci kot neuspel, pozno porocilo ne velja
      const umrl = v.faza === "pregled" && k?.stanje === "tece" && !teceAcp(root, k.id)
        && zdaj.getTime() - Date.parse(k.potrjeno ?? "") > ROK_NALOGE_MS && (await preberiPorocilo(root, k).catch(() => null)) === null;
      // T18: naprej samo, ko je odpovedal AGENT (ni pripravljen, zagon padel, ustavljen, potekel); zavrnitev po vsebini (zaveza, opozorilo) odloci lastnik
      const odpovedal = k?.stanje === "poteklo" || umrl || (k?.stanje === "napaka" && ODPOVED_AGENTA.includes(k.razlog ?? "zagon"));
      if (v.faza === "pregled" && k?.kopija && odpovedal) {
        const odpovedali = [...new Set([...(v.odpovedali ?? []), k.agent ?? "claude"])];
        const krog = v.krog;
        return {
          id: m.id,
          // T9: nadomestni dobi SVOJO mapo s svezo kopijo Lininega diffa (ne mape odpovedanega, v katero je ta lahko pisal)
          izvedi: async () => {
            const agent = await izberiPregledovalca(root, s, o, m, odpovedali);
            return agent ? { agent, mapa: await pripraviPregled(root, m.id, `${krog}-${odpovedali.length}`, potDiffa(root, m)) } : null;
          },
          zapisi: (s2, m2, izid) => {
            const mrtev = umrl ? s2.naloge.find((n) => n.id === k.id && n.stanje === "tece") : undefined;
            if (mrtev) {
              mrtev.stanje = "napaka";
              mrtev.razlog = "ozadje-konec";
            }
            m2.vodja!.odpovedali = odpovedali;
            const r = izid.ok ? (izid.v as { agent: AgentId; mapa: string } | null) : null;
            if (!r) return vLastnika(m2, "brez-pregleda");
            nastaviPregledovalca(m2, r.agent, o);
            dodajKorak(s2, m2, "pregled", r.agent, navodiloPregleda(), r.mapa, zdaj);
          },
        };
      }
      if (!k || NEUSPELI_KORAK.includes(k.stanje)) return { id: m.id, izvedi: async () => null, zapisi: (_s, m2) => vLastnika(m2, "korak") };
      if (k.stanje !== "koncano") continue;
      if (v.faza !== "pregled") return diffInPregled();
      const porocilo = (await preberiPorocilo(root, k))?.besedilo ?? "";
      // naloga 41: meja sporocil agent-agent brez lastnika (pregled = diff drugemu agentu, popravek = najdbe nazaj)
      const meja = await najvecObratovAgentov(root);
      return {
        id: m.id,
        izvedi: async () => null,
        zapisi: (s2, m2) => {
          const najdbe = razberiNajdbe(porocilo);
          m2.vodja!.najdbe = najdbe;
          if (najdbe === 0) m2.vodja!.faza = "zdruzi";
          else if (m2.vodja!.krog >= NAJVEC_KROGOV) vLastnika(m2, "krogi");
          // poslanih je ze krog pregledov in krog-1 popravkov; popravek gre samo, ce gre v mejo tudi njegov pregled
          else if (!smeSeObrat(2 * m2.vodja!.krog, meja)) vLastnika(m2, "obrati");
          // najdbe so besedilo drugega agenta: skrivnost iz njih ne gre agentu brez lastnika
          else if (pregledOdhodnega(besediloPopravka(porocilo)).zadetki.length) vLastnika(m2, "skrivnost");
          else {
            m2.vodja!.faza = "popravek";
            dodajKorak(s2, m2, "popravek", m2.agent ?? "claude", besediloPopravka(porocilo), kopija, zdaj);
          }
        },
      };
    }
  }
  // zdruzitev po vrsti: najprej naloga, ki je prej koncala; ena zdruzitev naenkrat (to je edino delo, dokler tece)
  const cakajo = s.naloge
    .filter((m) => m.vodja?.faza === "zdruzi" && m.kopija !== undefined)
    .sort((a, b) => Date.parse(a.koncano ?? "") - Date.parse(b.koncano ?? ""));
  // naloga 60: odcepljena naloga nosi commite naloge, od katere je odcepljena - zdruzi se sele, ko je ta zdruzena (sicer bi nepregledano
  // delo prislo mimo pregleda); ce je ta ustavljena pri lastniku ali ne obstaja vec, odloci lastnik
  const zdruzena = (id: string | undefined) => {
    const f = s.naloge.find((n) => n.id === id)?.vodja?.faza;
    return f === "zdruzeno" || f === "uveljavljeno";
  };
  for (const c of cakajo) {
    const od = c.vodja!.odcep;
    if (!od || zdruzena(od)) continue;
    const a = s.naloge.find((n) => n.id === od);
    if (!a?.vodja || jeKoncnaFaza(a.vodja.faza)) return { id: c.id, izvedi: async () => null, zapisi: (_s, m2) => vLastnika(m2, "odcep") };
  }
  const m = cakajo.find((c) => !c.vodja!.odcep || zdruzena(c.vodja!.odcep));
  if (!m) return osvezitev(root, s, d);
  const v = m.vodja!;
  const prej = s.zdruzitve?.[v.projekt];
  const diff = potDiffa(root, m);
  const nastavljeni = s.preizkusi?.[v.projekt];
  return {
    id: m.id,
    izvedi: async () => {
      const omejeno = OPIS_AGENTOV[jeAgent(m.agent) ? m.agent : "claude"].omejeneMape;
      // T1: naloga iz posnetka (ali odcepljena od take, katere delez je ze prenesen) - prenese se samo delez osnova..glava
      // (odcepljena naloga od prenesene: zdruzi sam ugotovi, da je osnova odcepa v prenesenem commitu, in prenese tudi njen delez)
      const prenos = v.git && m.posnetek !== undefined && !v.odcep ? v.osnova : undefined;
      const prva = v.odcep ? s.naloge.find((n) => n.id === v.odcep)?.vodja : undefined;
      const uveljavljenPrenos = prva?.faza === "uveljavljeno" && prva.glava && prva.prenesenoV ? { glava: prva.glava, v: prva.prenesenoV } : undefined;
      const r = await zdruzi(d, root, prej, { id: m.id, vodja: v, omejeno, ...(prenos ? { prenos } : v.odcep ? { odcepOsnova: v.osnova, ...(uveljavljenPrenos ? { uveljavljenPrenos } : {}) } : {}) }, diff, nastavljeni);
      const spor = r.izid === "spor" && !r.zd.git ? await pripraviSporMape(root, m.id, r.zd, diff) : null;
      return { r, spor };
    },
    zapisi: (s2, m2, izid) => {
      if (!izid.ok) return vLastnika(m2, "zdruzitev", izid.napaka);
      const { r, spor } = izid.v as { r: Awaited<ReturnType<typeof zdruzi>>; spor: Awaited<ReturnType<typeof pripraviSporMape>> | null };
      s2.zdruzitve = { ...s2.zdruzitve, [r.zd.projekt]: r.zd };
      if (r.izid === "ok") m2.vodja!.faza = "zdruzeno";
      else if (r.izid === "padlo") vLastnika(m2, "preizkusi");
      else if (r.izid === "brez-meje") vLastnika(m2, "brez-meje");
      else if (r.izid === "brez-peskovnika") vLastnika(m2, "brez-peskovnika");
      else if (r.izid === "odcep") vLastnika(m2, "odcep");
      // slepi pregled #6: kopija je odstranjena (porocila v arhivu, ni worktree) - razresitve ne dobi agent, odloci lastnik
      // T1/T3: spor, ki ga agent ne more razresiti (prenos deleza iz posnetka), ali presezena meja krogov spora -> lastnik
      else if ((m2.vodja!.odstranjeno && r.zd.git) || r.lastnik || (m2.vodja!.spori ?? 0) >= NAJVEC_KROGOV) {
        if (r.datoteke?.length) m2.vodja!.sporDatoteke = r.datoteke;
        vLastnika(m2, "spor");
        if (r.prenos) m2.vodja!.sporPrenosa = true;
      } else {
        m2.vodja!.spori = (m2.vodja!.spori ?? 0) + 1;
        if (spor) {
          m2.kopija = spor.kopija;
          m2.vodja!.osnova = spor.osnova;
        }
        m2.vodja!.faza = "spor";
        // naloga 60: datoteke spora iz poskusne zdruzitve (merge-tree) za lastnika; zdruzitev se ni dotaknila
        if (r.datoteke?.length) m2.vodja!.sporDatoteke = r.datoteke;
        dodajKorak(s2, m2, "spor", m2.agent ?? "claude", besediloSpora(r.zd.git, spor ? spor.vir : r.zd.veja!), m2.kopija!, zdaj);
      }
    },
  };
}

/** Posodobitev zdruzitve z izvirnikom, ki je sel naprej (po lastnikovem »Uveljavi«, ki je bil zato zavrnjen). */
function osvezitev(root: string, s: Stanje, d: DepsVodje): DeloVodje | null {
  const zd = Object.values(s.zdruzitve ?? {}).find((z) => z.osvezi);
  if (!zd) return null;
  const nastavljeni = s.preizkusi?.[zd.projekt];
  return {
    id: "",
    izvedi: () => osveziZIzvirnikom(d, root, zd, nastavljeni),
    zapisi: (s2, _m, izid) => {
      const nova: Zdruzitev = izid.ok
        ? (() => {
            const r = izid.v as Awaited<ReturnType<typeof osveziZIzvirnikom>>;
            return { ...r.zd, razlog: r.izid === "ok" ? null : r.izid === "padlo" ? "padlo" : r.izid === "brez-meje" || r.izid === "brez-peskovnika" ? r.izid : (r.zd.razlog ?? "spor") };
          })()
        : { ...zd, razlog: "spor" };
      s2.zdruzitve = { ...s2.zdruzitve, [zd.projekt]: { ...nova, osvezi: false } };
    },
  };
}

/** Delo vodje tece za ta koren (pocasni del zunaj vVrsti); »Uveljavi« ga ne sme prehiteti. */
const vodjaDela = new Set<string>();

/**
 * Korak vodje (casovnik po vsakem koraku razporejevalnika; stanje je v zapisu, zato prezivi ponovni zagon Line). Izbira in zapis v vVrsti,
 * pocasno delo (diff, zdruzitev, preizkusi do 20 min) zunaj, da vmesnik in vrsta ne cakata. Dodelitev ga NE caka (samo casovnik).
 */
export async function korakVodje(dir: string | undefined, o: Odvisnosti = {}, zdaj = new Date()): Promise<void> {
  const root = resolveDataDir(dir);
  for (let i = 0; i < 20; i++) {
    const delo = await vVrsti(root, async () => {
      if (vodjaDela.has(root)) return null;
      const d = await izberiDeloVodje(root, await preberi(root), o, zdaj);
      if (d) vodjaDela.add(root);
      return d;
    });
    if (!delo) return;
    try {
      let izid: IzidDela;
      try {
        izid = { ok: true, v: await delo.izvedi() };
      } catch (e) {
        // tocka 7: sporocilo napake ostane (vLastnika ga prevede v kodo opisa za besedilo SL/EN)
        izid = { ok: false, napaka: e instanceof Error ? e.message : "" };
      }
      await vVrsti(root, async () => {
        const s = await preberi(root);
        const m = s.naloge.find((n) => n.id === delo.id);
        if (delo.id && !m?.vodja) return;
        delo.zapisi(s, m as ZapisNaloge, izid);
        await zapisi(root, s);
      });
    } finally {
      vodjaDela.delete(root);
    }
  }
}

// ------------------------------------------------------------------ razporejevalnik

const ZAGON_PROCESA = new Date();

/**
 * En korak razporejevalnika (casovnik v strezniku, zazeniRazporejevalnik): (1) tekoce naloge s porocilom, katerih terminal ne dela vec ->
 * koncano (cas opazanja, dogodek enkrat; A2); sicer ob opomniku nov opomnik z novo uro in razlogom; (2) dodeljene po razpored(): zagon,
 * zamujeno ali neuspelo. Polna meja hkratnih ali zasedena mapa (A1) pusti nalogo dodeljeno (sprozeno) za naslednji korak.
 */
export async function korakRazporejevalnika(dir: string | undefined, o: Odvisnosti = {}, zdaj = new Date()): Promise<void> {
  const root = resolveDataDir(dir);
  const koncane: DogodekNalogaKoncana[] = [];
  const nepopolne: string[] = [];
  await vVrsti(root, async () => {
    const s = await preberi(root);
    const prej = JSON.stringify(s);
    for (const z of s.naloge) {
      if (z.stanje !== "tece" && z.stanje !== "zaganja") continue;
      const p = await porociloVSpomin(root, z);
      const ziv = teceAcp(root, z.id) || zivi(z, o.casZagona ?? casZagonaProcesa);
      if (z.acp === "tece" && !ziv && z.stanje === "tece") {
        // Lina se je med delom ustavila: izida agenta ni, zato porocilo ni dokaz, da je koncal
        z.stanje = "napaka";
        z.razlog = p ? "agent-ustavljen" : "ozadje-konec";
        if (z.vodja && !jeKoncnaFaza(z.vodja.faza)) vLastnika(z, "korak");
        continue;
      }
      if (p && !terminalZaseda(z, ziv, zdaj)) {
        // A2: konec sele, ko je porocilo IN terminal ne dela (ziv PID ali neznan PID pred rokom). Cas = ko ga je razporejevalnik opazil,
        // nikoli mtime porocila (v rokah agenta: z njim bi premaknil zamujeno/zazeni ali skrcil oceno trajanja in s tem rok). Dogodek enkrat.
        const zeKoncana = z.koncano;
        if (z.tocke?.length) z.izidTock = await preveriTocke(root, z, p.besedilo, o);
        z.stanje = stanjeKonca(z, z.izidTock);
        z.koncano = zdaj.toISOString();
        if (!zeKoncana) koncane.push(dogodekKoncana(z));
        if (z.stanje === "nepopolno" && z.predlogTock === undefined) nepopolne.push(z.id);
      } else if (z.opomnik && Date.parse(z.opomnik.cas) <= zdaj.getTime()) {
        z.opomnik = naslednjiOpomnik(z, zdaj, ziv);
      }
    }
    const r = razpored(s.naloge, zdaj, o.zagonLine ?? ZAGON_PROCESA);
    for (const z of s.naloge) {
      if (r.zamujeno.includes(z.id)) z.stanje = "zamujeno";
      if (r.neuspelo.includes(z.id)) {
        z.stanje = "napaka";
        z.razlog = "pogoj";
      }
    }
    if (JSON.stringify(s) !== prej) await zapisi(root, s);
    for (const id of r.zazeni) {
      const z = s.naloge.find((n) => n.id === id)!;
      z.sprozeno ??= zdaj.toISOString();
      try {
        await zazeniZapis(root, s, z, o, zdaj);
      } catch (e) {
        const razlog = e instanceof ClaudeNalogaNapaka ? e.razlog : "zagon";
        // polna meja ali zasedena mapa (A1): ostane »dodeljeno« in poskusi znova v naslednjem koraku
        // naloga 60: cakanje na odcep ali prostor na disku je enako cakanje (ostane »dodeljeno«, razlog viden)
        if (razlog === "mapa-zasedena" || razlog === "caka-odcep" || razlog === "prostor") z.razlog = razlog;
        // NALOGA-76: med »Ustavi vse« dodeljena naloga caka (po »Nadaljuj« se zazene); zavrnitev po vsebini ostane napaka
        else if (razlog === "zaveza" && (await ustavljenoVse(root))) z.razlog = razlog;
        else if (razlog !== "polno-hkratne") {
          z.stanje = "napaka";
          z.razlog = razlog;
        }
        await zapisi(root, s);
      }
    }
  });
  for (const d of koncane) for (const fn of poslusalci) {
    try {
      fn(d);
    } catch {
      /* poslusalec ne podre razporejevalnika */
    }
  }
  // zunaj vVrsti (dodajPredlog ima svojo); enkrat na nalogo (predlogTock)
  for (const id of nepopolne) await predlagajManjkajoce(root, id, "lina", o, zdaj).catch(() => null);
}

const KLJUC_RAZPOREDA = Symbol.for("lina.agenti.razporejevalnik");
const KORAK_MS = 30_000;
/** Casovnik razporejevalnika (enkrat na proces; ob zagonu Line se zamujene naloge NE zazenejo - postanejo »zamujeno«). */
export function zazeniRazporejevalnik(dir?: string): void {
  const g = globalThis as { [KLJUC_RAZPOREDA]?: ReturnType<typeof setInterval> };
  if (g[KLJUC_RAZPOREDA]) return;
  const c = setInterval(
    () =>
      void korakRazporejevalnika(dir)
        .catch(() => undefined)
        .then(() => korakVodje(dir))
        .catch(() => undefined),
    KORAK_MS,
  );
  c.unref?.();
  g[KLJUC_RAZPOREDA] = c;
}

// ------------------------------------------------------------------ javno stanje in ukazi

/** Predlog za manjkajoce tocke, ki ga lastnik se lahko potrdi ali je ze sprejet; odklonjen, potekel ali izgubljen = »napaka« (gumb za nov predlog). */
function veljavenPredlog(s: Stanje, z: ZapisNaloge, zdaj: Date): string | null {
  if (!z.predlogTock) return null;
  const p = s.naloge.find((n) => n.id === z.predlogTock);
  return !p || jePotekel(p, zdaj) || ["poteklo", "odklonjeno", "napaka"].includes(p.stanje) ? "napaka" : p.id;
}

async function javno(root: string, s: Stanje, o: Odvisnosti, zdaj: Date): Promise<JavnoStanjeNalog> {
  const agenti = await stanjeAgentov(s, o, false, root);
  const terminal = razlogTerminala(o);
  // izklopljen Claude Code ne pomeni, da Lina nima agentov (A3)
  const claude = agenti.find((a) => a.id === "claude")!.stanje;
  const razlog = terminal ?? (claude === "pripravljen" || claude === "izklopljen" ? null : "ni-claude");
  const casZagona = o.casZagona ?? casZagonaProcesa;
  const naloge: JavnaNaloga[] = [];
  for (const z of [...s.naloge].reverse()) {
    const zagnana = z.stanje === "tece" || z.stanje === "zaganja" || z.stanje === "koncano" || z.stanje === "nepopolno";
    const p = zagnana ? await porociloVSpomin(root, z) : null;
    const nacrt = zagnana && !!z.mapaId && (await preberiDatotekoNaloge(root, z, DATOTEKA_NACRTA, NAJVEC_BAJTOV_NACRTA, "preveri")) !== null;
    // A2: »koncano« samo, ko porocilo obstaja IN terminal ne dela (enako kot razporejevalnik)
    const dela = teceAcp(root, z.id) || terminalZaseda(z, zivi(z, casZagona), zdaj);
    const konec = (z.stanje === "tece" || z.stanje === "zaganja") && p !== null && !dela && z.acp !== "tece";
    // vmesnik lahko bere pred korakom razporejevalnika: ista preverba tock (zapise jo sele razporejevalnik)
    const izidTock = z.izidTock ?? (konec && z.tocke?.length ? await preveriTocke(root, z, p!.besedilo, o) : undefined);
    const stanje: StanjeNaloge = konec ? stanjeKonca(z, izidTock) : jePotekel(z, zdaj) ? "poteklo" : z.stanje;
    const koncal = stanje === "koncano" || stanje === "nepopolno";
    naloge.push({
      id: z.id, izvor: z.izvor, agent: z.agent ?? "claude", mapa: z.mapa, besedilo: z.besedilo, zgostitev: z.zgostitev, stanje,
      ...(teceAcp(root, z.id) || osirotela(z, casZagona) ? { ustavljiva: true as const } : {}),
      ustvarjeno: z.ustvarjeno, potrjeno: z.potrjeno, razlog: z.razlog, porocilo: p?.besedilo ?? null, pogoj: z.pogoj ?? null,
      ocena: z.ocena ?? null, opomnik: z.opomnik ?? null, koncano: z.koncano ?? (konec ? zdaj.toISOString() : null), nacrt,
      kopija: z.kopija ?? null, brezKopije: z.brezKopije ?? null, brezKopijeVzrok: z.brezKopijeVzrok ?? null, posnetek: z.posnetek ?? null, nadomestil: z.nadomestil ?? null, vloga: z.vloga ?? null, za: z.za ?? null, vodja: z.vodja ?? null,
      tocke: koncal && z.tocke?.length && izidTock ? povzetekTock(z.tocke, izidTock) : null, predlogTock: veljavenPredlog(s, z, zdaj),
    });
  }
  const zdruzitve = Object.values(s.zdruzitve ?? {}).map(({ projekt, pot, git, veja, naloge, zgostitev, diff, osvezi, razlog, opis, podrobnost, izvoz }) => ({
    projekt, pot, git, veja, naloge, zgostitev, diff, osvezi: osvezi === true, razlog: razlog ?? null, opis: opis ?? null, podrobnost: podrobnost ?? null,
    izvoz: izvoz ?? null,
  }));
  // naloga 70: agent v ozadju ima vedno loceno omrezje (posrednik), namig za passt velja samo za agente z omejenimi mapami
  const omejeni = agenti.some((a) => a.omejeneMape && a.pot && a.stanje !== "brez-peskovnika");
  const omrezjeAgentov = !omejeni ? null : (await pastaDeluje(o)) ? "loceno" : "gostitelj";
  return {
    naVoljo: razlog === null, razlogNiNaVoljo: razlog, geslo: await ownerExists(root), mape: s.mape, naloge, agenti, prepovedane: s.prepovedane ?? [],
    // neberljiv kljuc celovitosti ne podre zavihka (stanje se vrne tudi po ze zapisanem ukazu): steje kot nepotrjeno
    prepovedaneNepotrjene: !(await seznamVelja(root, "prepovedane", s.prepovedane ?? [], s.podpisPrepovedanih).catch(() => false)),
    pregledovalec: s.pregledovalec ?? "claude", preizkusi: s.preizkusi ?? {}, zdruzitve, omrezjeAgentov,
    samodejneMape: s.samodejneMape !== false, pragProstoraMB: s.pragProstoraMB ?? PRIVZETI_PRAG_MB, mapeAgentov: await mapeAgentov(root, s, o, zdaj),
  };
}

/** Zavrnjeno besedilo: nevidni znaki dobijo svoj razlog (A7), da lastnik ve, zakaj (prijazno sporocilo v vmesniku in na telefonu). */
function razlogBesedila(v: unknown): RazlogNaloge {
  return typeof v === "string" && imaNevidne(v.normalize("NFC").replace(/\r\n?/g, "\n")) ? "besedilo-nevidni" : "besedilo";
}

/** Predlog naloge (lastnik ali Lina). Nikoli ne zazene nicesar: samo zapis s stanjem »caka«. */
async function dodajPredlog(root: string, izvor: IzvorNaloge, mapaVhod: unknown, besediloVhod: unknown, o: Odvisnosti, zdaj: Date, agentVhod: unknown = "claude", pogojVhod?: unknown): Promise<ZapisNaloge> {
  // Lina brez gesla lastnika ne predlaga (potrditev bi bila tako ali tako zavrnjena) in ima krajse besedilo (S2).
  if (izvor === "lina" && !(await ownerExists(root))) throw new ClaudeNalogaNapaka("geslo");
  if (!jeAgent(agentVhod)) throw new ClaudeNalogaNapaka("agent");
  const agent = agentVhod;
  const pogoj = pogojVhod === undefined ? undefined : razberiPogoj(pogojVhod, zdaj);
  if (pogoj === null) throw new ClaudeNalogaNapaka("pogoj");
  const besedilo = ocistiBesediloNaloge(besediloVhod, izvor === "lina" ? NAJVEC_ZNAKOV_NALOGE_LINE : undefined);
  if (!besedilo) throw new ClaudeNalogaNapaka(razlogBesedila(besediloVhod));
  return vVrsti(root, async () => {
    const s = await preberi(root);
    pricakuj(preveriMapo(mapaVhod, meje(root, s, o)));
    const mapa = await resnicnaMapa(String(mapaVhod).trim(), root, s, o);
    await preveriPrepoved(agent, mapa, s);
    for (const z of s.naloge) if (jePotekel(z, zdaj)) z.stanje = "poteklo";
    // Mesta za cakajoce so locena po izvoru (S2): Linini predlogi ne zasedejo lastnikovih.
    const cakajo = s.naloge.filter((z) => z.stanje === "caka" && z.izvor === izvor).length;
    if (cakajo >= (izvor === "lina" ? NAJVEC_CAKAJOCIH_LINE : NAJVEC_CAKAJOCIH)) throw new ClaudeNalogaNapaka("polno-cakajoce");
    const z: ZapisNaloge = {
      id: randomBytes(8).toString("hex"),
      izvor,
      mapa,
      besedilo,
      zgostitev: zgostitevNaloge(mapa, besedilo, agent),
      stanje: "caka",
      ustvarjeno: zdaj.toISOString(),
      potrjeno: null,
      razlog: null,
      ...(agent !== "claude" ? { agent } : {}),
      ...(pogoj ? { pogoj } : {}),
    };
    s.naloge = obreziZgodovino([...s.naloge, z], zdaj);
    await zapisi(root, s);
    return z;
  });
}

/**
 * Vnaprej dodeljena naloga (lastnik na racunalniku ali s telefona): dodelitev JE potrditev za en zagon. Agent mora biti vklopljen, preverjen
 * in z zacetnim pozivom; mapa kot pri predlogu + prepovedane mape. Zapis »dodeljeno«; pogoj »zdaj« se zazene takoj (razporejevalnik).
 */
async function dodeli(root: string, izvor: IzvorNaloge, u: Record<string, unknown>, o: Odvisnosti, zdaj: Date): Promise<ZapisNaloge> {
  if (!jeAgent(u.agent)) throw new ClaudeNalogaNapaka("agent");
  const agent = u.agent;
  const pogoj = razberiPogoj(u.pogoj, zdaj);
  if (!pogoj) throw new ClaudeNalogaNapaka("pogoj");
  const besedilo = ocistiBesediloNaloge(u.besedilo);
  if (!besedilo) throw new ClaudeNalogaNapaka(razlogBesedila(u.besedilo));
  // dodelitev je potrditev za zagon: brez potrjenega opozorila takoj zavrnjena (zazeniZapis ga ob zagonu preveri znova)
  if (!(await opozoriloPotrjeno(root))) throw new ClaudeNalogaNapaka("opozorilo");
  const z = await vVrsti(root, async () => {
    const s = await preberi(root);
    pricakuj(preveriMapo(u.mapa, meje(root, s, o)));
    const mapa = await resnicnaMapa(String(u.mapa).trim(), root, s, o);
    // T6: izbrani agent ni dosegljiv -> dodelitev velja, ce nalogo lahko izvede drug pripravljen agent (izbere ga zagon)
    const izvajalec = await izvajalecZaNalogo(root, s, o, agent, mapa);
    if (!izvajalec.razlog) await preveriPrepoved(agent, mapa, s);
    if (s.naloge.filter((n) => n.stanje === "dodeljeno" || n.stanje === "zamujeno").length >= NAJVEC_DODELJENIH) throw new ClaudeNalogaNapaka("polno-cakajoce");
    const z: ZapisNaloge = {
      id: randomBytes(8).toString("hex"), izvor, agent, mapa, besedilo, zgostitev: zgostitevNaloge(mapa, besedilo, agent), stanje: "dodeljeno",
      ustvarjeno: zdaj.toISOString(), potrjeno: null, razlog: null, pogoj,
    };
    s.naloge = obreziZgodovino([...s.naloge, z], zdaj);
    await zapisi(root, s);
    return z;
  });
  await korakRazporejevalnika(root, o, zdaj);
  return z;
}

export type IzidPredlogaNaloge =
  | { uspeh: true; zapis: ZapisNaloge }
  | { uspeh: false; razlog: RazlogNaloge };

/**
 * Podrobna razlicica predloga naloge: ob neuspehu vrne tocen razlog (RazlogNaloge),
 * da asistent-pogovor.server.ts lastniku natancno pojasni, zakaj predlog ni nastal (npr. geslo, mapa-skrita ...).
 */
export async function predlagajClaudeNalogoPodrobno(
  dir: string | undefined,
  mapa: unknown,
  besedilo: unknown,
  o: Odvisnosti = {},
  zdaj = new Date(),
  agent: { agent?: string; pogoj?: string; brezDovoljenjaPodobnih?: boolean } = {},
): Promise<IzidPredlogaNaloge> {
  try {
    const pogoj = agent.pogoj === undefined ? undefined : pogojIzOznake(agent.pogoj, zdaj);
    if (pogoj === null) return { uspeh: false, razlog: "pogoj" };
    const root = resolveDataDir(dir);
    const z = await dodajPredlog(root, "lina", mapa, besedilo, o, zdaj, agent.agent ?? "claude", pogoj);
    // Lastnik je ze dovolil podobne naloge (isti agent, ista kanonicna mapa; Nastavitve > Dovoljenja): ista pot kot njegova potrditev,
    // zato veljajo opozorilo, agent, prepovedane mape in meje. Ce potrditev ne uspe, predlog ostane in caka lastnika.
    // B1 (1750): obseg ne vsebuje besedila naloge, zato tvegano besedilo (brisanje, push, posiljanje, placilo, kljuci, sudo,
    // namestitev; lahko vbrizgano iz vsebine, ki jo bere model) vedno caka lastnika.
    // Naloga 8 (pregled V2): predlog orkestratorja (besedilo izbere model, ki bere izide orodij) dovoljenja podobnih ne uporabi.
    // Naloga 41: skrivnost v besedilu (kljuc, geslo, zeton) ne gre agentu brez lastnikove potrditve TE naloge (brez dovoljenja podobnih)
    if (!agent.brezDovoljenjaPodobnih && !jeTveganoDejanje(z.besedilo) && presodiDejanje(`${z.agent ?? "claude"}\n${z.mapa}`, z.besedilo).odlocitev === "dovoli" && !pregledOdhodnega(z.besedilo).zadetki.length && await najdiDovoljenje(root, "naloga-agentu", { agent: z.agent ?? "claude", mapa: z.mapa }, {}, zdaj)) {
      try {
        await potrdi(root, z.id, z.zgostitev, o, zdaj);
      } catch {
        return { uspeh: true, zapis: z };
      }
      return { uspeh: true, zapis: (await preberi(root)).naloge.find((n) => n.id === z.id) ?? z };
    }
    return { uspeh: true, zapis: z };
  } catch (napaka) {
    if (napaka instanceof ClaudeNalogaNapaka) return { uspeh: false, razlog: napaka.razlog };
    return { uspeh: false, razlog: "ukaz" };
  }
}

/**
 * Lina (asistentka) predlaga nalogo iz oznake v odgovoru. Klice jo samo asistent-pogovor.server.ts v seji lastnika;
 * izid je vedno samo predlog, ki caka potrditev. Napaka nikoli ne podre pogovora (vrne null).
 */
export async function predlagajClaudeNalogo(
  dir: string | undefined,
  mapa: unknown,
  besedilo: unknown,
  o: Odvisnosti = {},
  zdaj = new Date(),
  agent: { agent?: string; pogoj?: string; brezDovoljenjaPodobnih?: boolean } = {},
): Promise<ZapisNaloge | null> {
  const izid = await predlagajClaudeNalogoPodrobno(dir, mapa, besedilo, o, zdaj, agent);
  return izid.uspeh ? izid.zapis : null;
}

/** Potrditev predloga (»caka«) ali zamujene dodeljene naloge (»zamujeno«): zgostitev mora biti ista, kot jo je lastnik videl. */
async function potrdi(root: string, id: string, zgostitev: unknown, o: Odvisnosti, zdaj: Date): Promise<ZapisNaloge> {
  return vVrsti(root, async () => {
    const s = await preberi(root);
    const z = s.naloge.find((n) => n.id === id);
    if (!z || (z.stanje !== "caka" && z.stanje !== "zamujeno")) throw new ClaudeNalogaNapaka("ni-najdeno");
    if (typeof zgostitev !== "string" || zgostitev !== z.zgostitev || zgostitevNaloge(z.mapa, z.besedilo, z.agent ?? "claude") !== z.zgostitev) throw new ClaudeNalogaNapaka("zgostitev");
    if (jePotekel(z, zdaj)) {
      z.stanje = "poteklo";
      await zapisi(root, s);
      throw new ClaudeNalogaNapaka("poteklo");
    }
    // Linin predlog z uro ali »ko konca«: potrditev ga uvrsti v vrsto (dodeljeno), zagon ob pogoju
    if (z.stanje === "caka" && z.pogoj && z.pogoj.vrsta !== "zdaj") {
      await izvajalecZaNalogo(root, s, o, z.agent ?? "claude", z.mapa);
      if (!(await opozoriloPotrjeno(root))) throw new ClaudeNalogaNapaka("opozorilo");
      z.stanje = "dodeljeno";
      await zapisi(root, s);
      return z;
    }
    if (z.stanje === "zamujeno") z.sprozeno = zdaj.toISOString();
    await zazeniZapis(root, s, z, o, zdaj);
    return z;
  });
}

/**
 * Izbira »Velja tudi za vse podobne« ob potrditvi ali dodelitvi v seji lastnika (samo strogo `true`): podobno = isti agent in ista
 * kanonicna mapa. Nikoli iz predloga Line ali besedila naloge (te poti ta funkcija ne doseze).
 */
async function dovoliPodobne(root: string, podobne: unknown, z: ZapisNaloge, zdaj: Date): Promise<void> {
  if (podobne !== true) return;
  // T6: dovoljenje velja za agenta, ki ga je lastnik izbral, ne za nadomestnega
  await zapisiDovoljenje(root, "naloga-agentu", { agent: z.nadomestil?.agent ?? z.agent ?? "claude", mapa: z.mapa }, { kdo: "lastnik" }, zdaj);
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export async function stanjeClaudeNalog(token: string | null, dir?: string, o: Odvisnosti = {}, zdaj = new Date()): Promise<JavnoStanjeNalog> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return javno(root, await preberi(root), o, zdaj);
}

/** Absolutna pot brez »..« in kontrolnih znakov (dovoljene in prepovedane mape). */
function absolutnaPot(m: unknown): string {
  if (typeof m !== "string" || !m.trim() || m.length > NAJVEC_ZNAKOV_POTI || /[\u0000-\u001f\u007f]/.test(m) || imaNevidne(m) || !path.isAbsolute(m.trim()) || m.split(/[\\/]+/).includes("..")) {
    throw new ClaudeNalogaNapaka("mapa");
  }
  return path.resolve(m.trim());
}

const Z_GESLOM = ["pripravi", "potrdi", "mape", "dodeli", "agenti", "prepovedane", "uveljavi", "pregledovalec", "preizkusi", "vodja-zdruzi", "opusti-zdruzitev", "zdruzitev-znova", "izvozi-zdruzitev", "predlagaj-tocke", "samodejne-mape", "odstrani-mapo"];

export async function ukazClaudeNalog(token: string | null, ukaz: unknown, dir?: string, o: Odvisnosti = {}, zdaj = new Date()): Promise<JavnoStanjeNalog> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const u = obj(ukaz);
  // Brez gesla ima vsak lokalni proces sejo lastnika: priprava, zagon, dodelitev, mape in stikala so takrat zavrnjeni (fail-closed, kot avtonomija).
  if (Z_GESLOM.includes(String(u.ukaz)) && !(await ownerExists(root))) throw new ClaudeNalogaNapaka("geslo");
  switch (u.ukaz) {
    case "pripravi":
      await dodajPredlog(root, "lastnik", u.mapa, u.besedilo, o, zdaj);
      break;
    case "potrdi":
      if (!jeIdNaloge(u.id)) throw new ClaudeNalogaNapaka("ni-najdeno");
      await dovoliPodobne(root, u.podobne, await potrdi(root, u.id, u.zgostitev, o, zdaj), zdaj);
      break;
    case "odkloni": {
      const id = u.id;
      if (!jeIdNaloge(id)) throw new ClaudeNalogaNapaka("ni-najdeno");
      await vVrsti(root, async () => {
        const s = await preberi(root);
        const z = s.naloge.find((n) => n.id === id && n.stanje === "caka");
        if (!z) throw new ClaudeNalogaNapaka("ni-najdeno");
        z.stanje = "odklonjeno";
        await zapisi(root, s);
      });
      break;
    }
    case "dodeli":
      await dovoliPodobne(root, u.podobne, await dodeli(root, "lastnik", u, o, zdaj), zdaj);
      break;
    case "predlagaj-tocke": {
      // lastnik ponovi predlog za manjkajoce tocke (prejsnji ni uspel ali je potekel); spet samo predlog, ki caka potrditev
      if (!jeIdNaloge(u.id)) throw new ClaudeNalogaNapaka("ni-najdeno");
      if (!(await predlagajManjkajoce(root, u.id, "lastnik", o, zdaj))) throw new ClaudeNalogaNapaka("polno-cakajoce");
      break;
    }
    case "preklici":
      await preklici(root, u.id);
      break;
    case "agenti": {
      const vhod = obj(u.agenti);
      await vVrsti(root, async () => {
        const s = await preberi(root);
        for (const [k, v] of Object.entries(vhod)) {
          if (!jeAgent(k) || typeof v !== "boolean") throw new ClaudeNalogaNapaka("agent");
          s.agenti = { ...s.agenti, [k]: v };
        }
        await zapisi(root, s);
      });
      break;
    }
    case "prepovedane": {
      if (!Array.isArray(u.mape) || u.mape.length > NAJVEC_PREPOVEDANIH) throw new ClaudeNalogaNapaka("mapa");
      // dobesedno (tudi neobstojeca mapa ostane prepovedana); kanonicna pot se doda ob vsaki preverbi
      const mape = [...new Set(u.mape.map(absolutnaPot))];
      await vVrsti(root, async () => {
        const s = await preberi(root);
        s.prepovedane = mape;
        s.podpisPrepovedanih = await podpisSeznama(root, "prepovedane", mape);
        await zapisi(root, s);
      });
      break;
    }
    case "pregledovalec": {
      if (!jeAgent(u.agent)) throw new ClaudeNalogaNapaka("agent");
      const agent = u.agent;
      if (!OPIS_AGENTOV[agent].zacetniPoziv) throw new ClaudeNalogaNapaka("agent-brez-poziva");
      await vVrsti(root, async () => {
        const s = await preberi(root);
        s.pregledovalec = agent;
        await zapisi(root, s);
      });
      break;
    }
    case "preizkusi": {
      const projekt = absolutnaPot(u.projekt);
      if (!Array.isArray(u.ukazi) || u.ukazi.length > NAJVEC_UKAZOV_PREIZKUSOV || !u.ukazi.every(jeArgvPreizkusa)) throw new ClaudeNalogaNapaka("ukaz");
      const ukazi = u.ukazi as string[][];
      await vVrsti(root, async () => {
        const s = await preberi(root);
        const p = { ...s.preizkusi };
        // prazen seznam = zaznani ukazi (npm test, tsc)
        if (ukazi.length) p[projekt] = ukazi;
        else delete p[projekt];
        s.preizkusi = p;
        await zapisi(root, s);
      });
      break;
    }
    case "vodja-zdruzi": {
      // lastnik po zadnjem krogu z najdbami odloci, da se delo vseeno zdruzi (zdruzitev s preizkusi; izvirnik sele z »Uveljavi«)
      const id = u.id;
      if (!jeIdNaloge(id)) throw new ClaudeNalogaNapaka("ni-najdeno");
      await vVrsti(root, async () => {
        const s = await preberi(root);
        // T1: spor pri prenosu deleza naloge iz posnetka - lastnik svoje spremembe zapise sam in poskusi znova (nikoli samodejno)
        const m = s.naloge.find((n) => n.id === id && n.vodja?.faza === "lastnik" && (n.vodja.razlog === "krogi" || (n.vodja.razlog === "spor" && n.vodja.sporPrenosa === true && !n.vodja.odstranjeno)));
        if (!m) throw new ClaudeNalogaNapaka("ni-najdeno");
        m.vodja!.faza = "zdruzi";
        delete m.vodja!.razlog;
        delete m.vodja!.sporPrenosa;
        await zapisi(root, s);
      });
      break;
    }
    case "uveljavi": {
      const projekt = absolutnaPot(u.projekt);
      if (typeof u.zgostitev !== "string" || !/^[a-f0-9]{64}$/.test(u.zgostitev)) throw new ClaudeNalogaNapaka("zgostitev");
      const zgostitev = u.zgostitev;
      await vVrsti(root, async () => {
        if (vodjaDela.has(root)) throw new ClaudeNalogaNapaka("zaposleno");
        const s = await preberi(root);
        const zd = s.zdruzitve?.[projekt];
        if (!zd || !zd.naloge.length) throw new ClaudeNalogaNapaka("ni-zdruzitve");
        try {
          await uveljavi(depsVodje(o), root, zd, zgostitev);
        } catch (e) {
          const sporocilo = e instanceof Error ? e.message : "";
          if (sporocilo === "zgostitev") throw new ClaudeNalogaNapaka("zgostitev");
          // izvirnik je sel naprej: osvezitev; sicer razlog z besedilom in izhodom (tocka 8: nikoli ista zavrnitev brez poti naprej)
          s.zdruzitve = { ...s.zdruzitve, [projekt]: zdruzitevPoNeuspehu(zd, sporocilo) };
          await zapisi(root, s);
          throw new ClaudeNalogaNapaka("izvirnik");
        }
        for (const m of s.naloge) {
          if (m.vodja?.faza !== "zdruzeno" || !zd.naloge.includes(m.id)) continue;
          m.vodja.faza = "uveljavljeno";
          if (m.vodja.glava && zd.preneseni?.includes(m.vodja.glava)) m.vodja.prenesenoV = zd.glava;
        }
        // naloga 60, tocka 4: po uspesni zdruzitvi v izvirnik Lina odstrani SVOJE kopije teh nalog (vsak pogoj v odstraniKopijo; neuspeh
        // pusti kopijo, lastnik jo vidi v seznamu map)
        for (const m of s.naloge) {
          if (m.vodja?.faza === "uveljavljeno" && zd.naloge.includes(m.id) && m.vodja.git && !m.vodja.odstranjeno) {
            // T1: delez prenesene naloge je v izvirniku, njen commit pa ni prednik HEAD (dokaz je zapis zdruzitve, ne zgodovina)
            await odstraniKopijoNaloge(root, s, m, o, !(m.vodja.glava && zd.preneseni?.includes(m.vodja.glava)), zdaj).catch(() => undefined);
          }
        }
        const ostale = { ...s.zdruzitve };
        delete ostale[projekt];
        s.zdruzitve = ostale;
        await zapisi(root, s);
      });
      break;
    }
    case "zdruzitev-znova": {
      // tocka 8, izhod 1: pregledano delo se znova zdruzi na TRENUTNI izvirnik (nova zdruzitev s preizkusi; spor -> agent -> nov pregled).
      // Stara zdruzitev ostane na disku (brez brisanja); izvirnik se ne spremeni; lastnik potrdi novo zgostitev.
      const projekt = absolutnaPot(u.projekt);
      await vVrsti(root, async () => {
        if (vodjaDela.has(root)) throw new ClaudeNalogaNapaka("zaposleno");
        const s = await preberi(root);
        const zd = s.zdruzitve?.[projekt];
        if (!zd) throw new ClaudeNalogaNapaka("ni-zdruzitve");
        for (const m of s.naloge) {
          if (m.vodja?.faza === "zdruzeno" && zd.naloge.includes(m.id)) {
            m.vodja.faza = "zdruzi";
            delete m.vodja.razlog;
          }
        }
        const ostale = { ...s.zdruzitve };
        delete ostale[projekt];
        s.zdruzitve = ostale;
        await zapisi(root, s);
      });
      break;
    }
    case "izvozi-zdruzitev": {
      // tocka 8, izhod 2: pregledani diff kot datoteka za rocni pregled in uveljavitev (izvirnik se ne spremeni)
      const projekt = absolutnaPot(u.projekt);
      await vVrsti(root, async () => {
        if (vodjaDela.has(root)) throw new ClaudeNalogaNapaka("zaposleno");
        const s = await preberi(root);
        const zd = s.zdruzitve?.[projekt];
        if (!zd) throw new ClaudeNalogaNapaka("ni-zdruzitve");
        const pot = await izvoziZdruzitev(root, zd).catch(() => {
          throw new ClaudeNalogaNapaka("izvirnik");
        });
        s.zdruzitve = { ...s.zdruzitve, [projekt]: { ...zd, izvoz: pot } };
        await zapisi(root, s);
      });
      break;
    }
    case "opusti-zdruzitev": {
      // izhod iz zataknjene zdruzitve (izvirnik vrnjen, spor ali padli preizkusi pri posodobitvi): samo zapis stanja; mape, worktree in
      // veje ostanejo (brez brisanja), izvirnik se ne spremeni; zdruzene naloge gredo k lastniku
      const projekt = absolutnaPot(u.projekt);
      await vVrsti(root, async () => {
        if (vodjaDela.has(root)) throw new ClaudeNalogaNapaka("zaposleno");
        const s = await preberi(root);
        const zd = s.zdruzitve?.[projekt];
        if (!zd) throw new ClaudeNalogaNapaka("ni-zdruzitve");
        for (const m of s.naloge) if (m.vodja?.faza === "zdruzeno" && zd.naloge.includes(m.id)) vLastnika(m, "zdruzitev");
        const ostale = { ...s.zdruzitve };
        delete ostale[projekt];
        s.zdruzitve = ostale;
        await zapisi(root, s);
      });
      break;
    }
    case "samodejne-mape": {
      // naloga 60: stikalo (privzeto vklopljeno) in prag prostega prostora za kopijo (MB, 100..1 000 000)
      if (typeof u.vklopljeno !== "boolean") throw new ClaudeNalogaNapaka("ukaz");
      const prag = u.pragMB === undefined ? undefined : Number(u.pragMB);
      if (prag !== undefined && (!Number.isInteger(prag) || prag < 100 || prag > 1_000_000)) throw new ClaudeNalogaNapaka("ukaz");
      await vVrsti(root, async () => {
        const s = await preberi(root);
        s.samodejneMape = u.vklopljeno as boolean;
        if (prag !== undefined) s.pragProstoraMB = prag;
        await zapisi(root, s);
      });
      break;
    }
    case "odstrani-mapo": {
      // naloga 60, tocka 5: lastnikov gumb »Odstrani« s potrditvijo; samo Linina kopija koncane naloge, vse zapisano (veja ostane)
      const id = u.id;
      if (!jeIdNaloge(id) || u.potrdi !== true) throw new ClaudeNalogaNapaka("ni-najdeno");
      await vVrsti(root, async () => {
        if (vodjaDela.has(root)) throw new ClaudeNalogaNapaka("zaposleno");
        const s = await preberi(root);
        const m = s.naloge.find((n) => n.id === id && !n.vloga);
        const mapa = m ? (await mapeAgentov(root, s, o, zdaj)).find((x) => x.id === id) : undefined;
        if (!m || !mapa?.odstranljiva) throw new ClaudeNalogaNapaka("ni-lina-kopija");
        try {
          await odstraniKopijoNaloge(root, s, m, o, false, zdaj);
        } catch {
          throw new ClaudeNalogaNapaka("ni-lina-kopija");
        }
        await zapisi(root, s);
      });
      break;
    }
    case "preveri-agente":
      await stanjeAgentov(await preberi(root), o, true, root);
      break;
    case "mape": {
      if (!Array.isArray(u.mape) || u.mape.length > NAJVEC_MAP) throw new ClaudeNalogaNapaka("mapa");
      const dom = o.dom ?? homedir();
      const kDom = (await kanonicna(dom)) ?? dom;
      const kRoot = (await kanonicna(root)) ?? root;
      const mape: string[] = [];
      for (const m of u.mape) {
        if (typeof m !== "string" || !path.isAbsolute(m.trim()) || m.split(/[\\/]+/).includes("..") || imaNevidne(m)) throw new ClaudeNalogaNapaka("mapa");
        const p = path.resolve(m.trim());
        // Koren diska, dom ali nad njim, sistemske mape in podatki Line niso dovoljeni - po zapisu IN po kanonicni poti (alias se shrani kot
        // prava pot; povezava na koren ali /etc je zavrnjena; CodeRabbit in N3).
        const k = await kanonicna(p);
        if (!k) throw new ClaudeNalogaNapaka("mapa-ni");
        const razlog = razlogMape(p, dom, root) ?? razlogMape(k, kDom, kRoot);
        if (razlog) throw new ClaudeNalogaNapaka(razlog);
        mape.push(k);
      }
      await vVrsti(root, async () => {
        const s = await preberi(root);
        s.mape = [...new Set(mape)];
        s.podpisMap = await podpisSeznama(root, "mape", s.mape);
        // naloga 30 (19b #4): prepovedanih ta ukaz ne podpise nikoli, tudi praznih ne (nepodpisan prazen seznam je lahko izpraznjen
        // podtaknjen) - lastnik ga izrecno potrdi z gumbom »Potrdi seznam« (ukaz prepovedane s seznamom, ki ga vidi)
        await zapisi(root, s);
      });
      break;
    }
    default:
      throw new ClaudeNalogaNapaka("ukaz");
  }
  return javno(root, await preberi(root), o, zdaj);
}

/** Preklic dodeljene ali zamujene naloge (tekoce naloge Lina ne ustavi: terminal zapre lastnik). */
/** Naloga agenta ACP, ki je ostala »tece« po ponovnem zagonu Line: procesa ni vec, lastnik jo mora lahko preklicati. */
const osirotela = (z: ZapisNaloge, casZagona: (pid: number) => string | null): boolean => z.stanje === "tece" && jeAgentAcp(z.agent ?? "claude") && Number.isInteger(z.pid) && !zivi(z, casZagona);

async function preklici(root: string, id: unknown, tudiPredlog = false): Promise<void> {
  if (!jeIdNaloge(id)) throw new ClaudeNalogaNapaka("ni-najdeno");
  await vVrsti(root, async () => {
    const s = await preberi(root);
    // naloga 59 (P2): tekoco nalogo v ozadju (ni terminala, ki bi ga lastnik zaprl) preklic ustavi
    const ozadje = (n: ZapisNaloge) => (n.stanje === "tece" || n.stanje === "zaganja") && OPIS_AGENTOV[n.agent ?? "claude"]?.ozadje === true;
    const z = s.naloge.find((n) => n.id === id && (n.stanje === "dodeljeno" || n.stanje === "zamujeno" || ozadje(n) || teceAcp(root, n.id) || osirotela(n, casZagonaProcesa) || (tudiPredlog && n.stanje === "caka")));
    if (!z) throw new ClaudeNalogaNapaka("ni-najdeno");
    if (ozadje(z)) ustaviGrokVOzadju(root, z.id);
    ustaviAcp(root, z.id);
    z.stanje = "preklicano";
    // preklicano delo se ne pregleda in ne zdruzi: faza vodje koncna, sicer bi vsaka nova naloga v projektu sla v kopijo (potrebujeKopijo)
    if (z.vodja && !jeKoncnaFaza(z.vodja.faza)) z.vodja.faza = "prazno";
    await zapisi(root, s);
  });
}

/**
 * NALOGA-76 »Ustavi vse«: preklice vsako dodeljeno, zamujeno in tekoco nalogo v ozadju (enako kot preklic posamezne). Naloge v terminalu
 * ustavi ustaviVseVLini (agenti, ki jih je zagnala Lina); okna terminala, ki ga je odprl lastnik, Lina ne zapre. Vrne stevilo preklicanih.
 */
export async function prekliciVseNaloge(dir?: string): Promise<number> {
  const root = resolveDataDir(dir);
  const s = await preberi(root).catch(() => null);
  let n = 0;
  for (const z of s?.naloge ?? []) {
    if (await preklici(root, z.id).then(() => true, () => false)) n++;
  }
  return n;
}

// ------------------------------------------------------------------ telefon (podpis naprave preveri asistent-streznik.server.ts)

/** Stanje za telefon: vrsta z agentom, stanjem, uro, oceno in opomnikom ter agenti za izbiro; porocila agentov NE gredo na telefon. */
export async function telefonStanjeNalog(dir?: string, o: Odvisnosti = {}, zdaj = new Date()): Promise<unknown> {
  const root = resolveDataDir(dir);
  const j = await javno(root, await preberi(root), o, zdaj);
  return {
    agenti: j.agenti.map(({ id, ime, stanje, vklopljen, zacetniPoziv, kanal }) => ({ id, ime, stanje, vklopljen, zacetniPoziv, kanal })),
    naloge: j.naloge.slice(0, 30).map(({ porocilo: _p, zgostitev: _z, ...n }) => n),
    // dovoljene mape za izbiro na telefonu (tudi ob prazni vrsti)
    mape: j.mape,
  };
}

export async function telefonDodeli(
  dir: string | undefined, agent: unknown, mapa: unknown, besedilo: unknown, pogoj: unknown, o: Odvisnosti = {}, zdaj = new Date(),
  m: { samodejno?: boolean } = {},
): Promise<{ id: string }> {
  const root = resolveDataDir(dir);
  if (!(await ownerExists(root))) throw new ClaudeNalogaNapaka("geslo");
  // Naloga 18: stikalo »Lina sama zazene agente« izklopljeno - naloga s telefona je samo predlog, ki caka lastnikovo potrditev na racunalniku
  const z = m.samodejno === false
    ? await dodajPredlog(root, "telefon", mapa, besedilo, o, zdaj, agent, pogoj)
    : await dodeli(root, "telefon", { agent, mapa, besedilo, pogoj }, o, zdaj);
  return { id: z.id };
}

export async function telefonPreklici(dir: string | undefined, id: unknown, _o: Odvisnosti = {}): Promise<void> {
  // telefon lahko preklice tudi svoj predlog, ki se caka potrditev (samodejno=false)
  await preklici(resolveDataDir(dir), id, true);
}
