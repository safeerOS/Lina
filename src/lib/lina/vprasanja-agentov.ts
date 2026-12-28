/**
 * Vprasanja agenta v Lini (naloga 23, del 1; lastnik 23. in 25. 11. 2026: »neposreden vpogled v vprasanja in delo Claude Code-a«).
 *
 * Lina zazene Claude Code brez okna (-p, --output-format stream-json) z orodjem za dovoljenja (--permission-prompt-tool), ki ga ponuja
 * majhen MCP streznik Line prek stdio (PROGRAM_POMOCNIKA). Pomocnik vprasanje poslje Lini prek Unix vticnice v mapi podatkov (0700) z
 * zetonom zagona; po vticnici gre SAMO vprasanje, odgovor da lastnik (racunalnik z geslom ali podpisan telefon), nikoli agent.
 * Samodejnega »da« ni: vsako vprasanje caka lastnika, rok = zavrnitev. Pravila allow iz nastavitev uporabnika in projekta se ne uporabijo
 * (--restricted, pregled 0213 A3); privzeto dovoljeno branje v delovni mapi ni vprasanje. Razvrstitev (razvrstiDejanje) samo oznaci nevarno za prikaz.
 * Brez stanja in brez omrezja (preizkusi: vprasanja-agentov.test.ts).
 */
import { createHash } from "node:crypto";
import path from "node:path";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { jeBralniUkaz, jeMerilniUkaz } from "./stavek-dejanja.ts";
import { sumljivZapis } from "./sumljiva-vsebina.ts";
import { besedeBash, deliPoti, jeSkrivnostna, jeVsakdanjiUkaz, jeZunaj, nisoPoti, potiVzorcev, vzorciRg } from "./vsakdanji-ukaz.ts";

/** Ime MCP streznika (ne »lina«: to je kanal Claude Code, IME_KANALA). Samo crke, da ga Claude Code ne preimenuje v imenu orodja. */
export const IME_STREZNIKA_VPRASANJ = "linavprasanja";
export const IME_ORODJA_VPRASANJ = "dovoljenje";
/** Vrednost za --permission-prompt-tool: mcp__<streznik>__<orodje>. */
export const ORODJE_DOVOLJENJA = `mcp__${IME_STREZNIKA_VPRASANJ}__${IME_ORODJA_VPRASANJ}`;
export const DNEVNIK_ODLOCITEV = "vprasanja-agentov-odlocitve.jsonl";
export const MAPA_VPRASANJ = "vpr";
/** Rok za odgovor lastnika; potem zavrnitev. Claude Code dobi daljsi rok orodja MCP (MCP_TOOL_TIMEOUT), da ga ne prehiti. */
export const ROK_VPRASANJA_MS = 10 * 60_000;
export const ROK_ORODJA_MCP_MS = ROK_VPRASANJA_MS + 5 * 60_000;
export const NAJVEC_ODPRTIH_VPRASANJ = 20;
export const NAJVEC_VRSTIC_DNEVNIKA = 200;
export const NAJVEC_ZNAKOV_VRSTICE = 500;
/** Predogled na racunalniku je cel vnos do te meje (vrstica vticnice je 256 KB); daljsi se lahko samo zavrne. */
export const NAJVEC_PREDOGLED = 200_000;
/** Telefon dobi krajsi predogled; vnos, ki na telefonu ni ves viden, se s telefona lahko samo zavrne. */
export const NAJVEC_PREDOGLED_TELEFON = 4000;
/** Najvec zapomnjenih poti, ki jih je agent zapisal v eni nalogi (izvor datoteke); najstarejsa se pozabi. */
export const NAJVEC_AGENTOVIH_POTI = 500;
/** Daljsa pot se v sled ne zapise (500 poti ne sme zasesti pomnilnika); lazno negativno. */
export const NAJVEC_ZNAKOV_AGENTOVE_POTI = 4096;

/**
 * Vrsta vprasanja (lastnik 27. 12. 2026, potrditve na obeh napravah). »agent« in »zaslon« sta obstojeci poti; ostale so PREMOSCENE: izvedba
 * ostane pri izvirni poti, shramba jih samo pokaze in sprejme odlocitev. telefonDovoli: ali sme podpisana naprava odgovoriti »dovoli«
 * (»zavrni« sme vedno). Za premoscene vrste je privzeto NE - na racunalniku zahtevajo geslo lastnika in telefon teh vrat ne sme znizati;
 * vrednost se spremeni samo v kodi po lastnikovem izrecnem »da« za posamezno vrsto (namenoma ni nastavitev, ki bi jo agent lahko zapisal).
 * rokMs: najdaljsi rok vrste; premoscena vrsta nikoli ne dobi daljsega od roka shrambe (rokVrste).
 */
export type VrstaVprasanja = "agent" | "zaslon" | "mcp" | "listina" | "avtonomija" | "kanal" | "n8n" | "gradnja";
export const PRAVILA_VRST: Readonly<Record<VrstaVprasanja, { telefonDovoli: boolean; premoscena: boolean; rokMs: number }>> = {
  agent: { telefonDovoli: true, premoscena: false, rokMs: ROK_VPRASANJA_MS },
  zaslon: { telefonDovoli: true, premoscena: false, rokMs: ROK_VPRASANJA_MS },
  mcp: { telefonDovoli: false, premoscena: true, rokMs: 60_000 },
  listina: { telefonDovoli: false, premoscena: true, rokMs: ROK_VPRASANJA_MS },
  avtonomija: { telefonDovoli: false, premoscena: true, rokMs: ROK_VPRASANJA_MS },
  // Claudov kanal: telefon odloca po svoji podpisani poti kanala (potrdi/zavrni), ne prek shrambe
  kanal: { telefonDovoli: false, premoscena: true, rokMs: ROK_VPRASANJA_MS },
  // n8n: telefon ze odloca po podpisani poti /dodatki/n8n/potrdi
  n8n: { telefonDovoli: false, premoscena: true, rokMs: ROK_VPRASANJA_MS },
  // gradnje: telefon ze odloca po podpisani poti gradenj
  gradnja: { telefonDovoli: false, premoscena: true, rokMs: ROK_VPRASANJA_MS },
};
export const jeVrstaVprasanja = (v: unknown): v is VrstaVprasanja => typeof v === "string" && Object.hasOwn(PRAVILA_VRST, v);
/** Neznana vrsta: telefon ne dovoli. */
export const smeTelefonDovoliti = (vrsta: unknown): boolean => jeVrstaVprasanja(vrsta) && PRAVILA_VRST[vrsta].telefonDovoli;
export const jePremoscena = (vrsta: unknown): boolean => !jeVrstaVprasanja(vrsta) || PRAVILA_VRST[vrsta].premoscena;
/** Odprtih premoscenih vprasanj na mapo podatkov (vse naloge skupaj); stejejo se loceno od vprasanj agentov, da jih ne izrinejo. */
export const NAJVEC_PREMOSCENIH = 5;
/** Rok ob nastanku (pozneje se ne premika). Premoscena vrsta: najkrajsi od roka vrste, roka shrambe in zahtevanega; obstojece vrste kot doslej. */
export function rokVrste(vrsta: VrstaVprasanja, zahtevan: number | undefined): number {
  if (!jePremoscena(vrsta)) return zahtevan ?? ROK_VPRASANJA_MS;
  const z = typeof zahtevan === "number" && Number.isFinite(zahtevan) ? zahtevan : Infinity;
  return Math.max(1, Math.min(PRAVILA_VRST[vrsta].rokMs, ROK_VPRASANJA_MS, z));
}
/** Kdo sme odgovoriti prek shrambe: lastnik na racunalniku (seja) ali naprava, katere podpis je streznik preveril. */
export const jeOdgovarjalec = (kdo: unknown): boolean => kdo === "lastnik" || (typeof kdo === "string" && /^naprava:\S/.test(kdo));

/** Tek zanke na Lininem zaslonu: »zaslon-<koda naloge>«; ime tekov agentov in nalog je drugacno, zato ga telefon prepozna po njem. */
export const tekZaslona = (koda: string): string => `zaslon-${koda}`;
export const jeTekZaslona = (naloga: string): boolean => /^zaslon-N-\d{4,}$/.test(naloga);
/** Okno: vprasanja in delo zanke kaze nadzor zanke (nadzor-zanke.tsx), zato jih seznam vprasanj agentov ne ponovi. */
export const brezZaslona = <T extends { teki: ReadonlyArray<{ naloga: string }>; vprasanja: ReadonlyArray<{ naloga: string }> }>(st: T): T => ({
  ...st, teki: st.teki.filter((t) => !jeTekZaslona(t.naloga)), vprasanja: st.vprasanja.filter((v) => !jeTekZaslona(v.naloga)),
});

/**
 * Vprasanje zanke z Lininega zaslona: predogled je ze besedilo za lastnika, ne JSON. Razred in ne polje v vnosu: vnos agenta pride iz
 * JSON.parse, zato si ga agent ne more pripisati in za prijaznim stavkom skriti pravega ukaza.
 */
export class VnosZaslona {
  [k: string]: unknown;
  readonly besedilo: string;
  readonly zeton: string;
  /** Vprasanje samo opozarja (posiljanje, brisanje, placilo ...); odloci lastnik. */
  readonly tvegano: boolean;
  /** Na telefonu ni vidno vse (slika okna): lastnik ga tam lahko samo zavrne. */
  readonly samoZavrni: boolean;
  constructor(o: { besedilo: string; zeton: string; tvegano: boolean; samoZavrni: boolean }) {
    this.besedilo = o.besedilo;
    this.zeton = o.zeton;
    this.tvegano = o.tvegano;
    this.samoZavrni = o.samoZavrni;
  }
}

export type Odlocitev = "dovoli" | "zavrni";
export type RazlogNevarnosti = "brisanje" | "git-push" | "sudo" | "omrezje" | "namescanje" | "zunaj-mape" | "obcutljiva-pot" | "nastavitve" | "skrivnosti" | "sestavljen" | "neznano" | "agentova-datoteka" | "sumljiva-vsebina";

export class VprasanjeNapaka extends Error {
  readonly razlog: "ni-vprasanja" | "zgostitev" | "geslo" | "oblika" | "odrezano" | "telefon-ne-dovoli" | "kdo";
  constructor(razlog: VprasanjeNapaka["razlog"]) {
    super(razlog);
    this.razlog = razlog;
  }
}

/** Orodja seje v Lini (--restricted brez --tools odstrani Bash in WebFetch); ostala vgrajena orodja niso na voljo. */
export const ORODJA_CLAUDE_V_LINI = "Bash,Read,Edit,Write,MultiEdit,NotebookEdit,Glob,Grep,WebFetch,WebSearch,TodoWrite,Task";

/**
 * Argumenti za Claude Code. --permission-mode default: o vsem, kar ni privzeto dovoljeno, odloci orodje Line; nikoli --allowedTools ali
 * preskok dovoljenj. --strict-mcp-config: samo MCP Line (drugi strezniki iz nastavitev se ne zazenejo v seji brez okna).
 * Pregled 0213 A3: --restricted (Claude Code 2.1.331 --help) prezre nastavitve user, project in local - pravila allow iz
 * ~/.claude/settings.json in iz .claude/ projekta (ki ga agent lahko sam zapise) ne obidejo vprasanj Line; datotecna orodja so omejena
 * na delovno mapo, pisanje nastavitev, gita in orodij sme odobriti samo upravljalec dovoljenj (orodje Line). Upravljane nastavitve
 * organizacije veljajo se naprej. Kar Claude Code privzeto dovoli brez vprasanja (branje v delovni mapi), ne pride v Lino.
 */
export function argvClaudeVLini(poziv: string, mcpKonfig: string): string[] {
  return [
    "-p", poziv,
    "--output-format", "stream-json", "--verbose",
    "--permission-mode", "default",
    "--restricted",
    "--tools", ORODJA_CLAUDE_V_LINI,
    "--permission-prompt-tool", ORODJE_DOVOLJENJA,
    "--mcp-config", mcpKonfig, "--strict-mcp-config",
  ];
}

const BRISANJE = /(^|[\s;&|(`$\\/"'])(rm|rmdir|unlink|shred|truncate|dd|wipefs|mkfs[.\w]*)(\s|$)|\s-delete\b|\bgit\s+(clean|reset\s+--hard|checkout\s+--|restore)\b|(^|\s)mv\s/;
/** »git ... push« v isti vrstici neberljivega ukaza, razen »git stash push«; brez vzorca »git.*push«, ki je na dolgem vnosu kvadraten. */
const jePush = (c: string) => c.split("\n").some((v) => /(?<!\bstash\s)\bpush\b/.test(v.slice(v.search(/\bgit\b|$/))));
const SUDO = /(^|[\s;&|(`$\\/])(sudo|su|doas|pkexec|run0)(\s|$)/;
const OMREZJE = /(^|[\s;&|(`$\\/])(curl|wget|nc|ncat|netcat|ssh|scp|rsync|sftp|ftp|telnet|socat|gh)(\s|$)|https?:\/\//;
const NAMESCANJE = /\b(npm|pnpm|yarn|bun)\s+(i|install|add|ci)\b|\bnpx\b|\b(pip3?|pipx|uv)\s+(install|add)\b|\b(apt|apt-get|dnf|yum|pacman|snap|flatpak|brew|cargo|go)\s+(install|get|-S)\b|\bdpkg\s+-i\b/;
/** Lupina v lupini, tolmaci, preusmeritve in verige: vsebine ne moremo zanesljivo razbrati, zato vedno nevarno. */
const SESTAVLJEN = /[|;&`<>\n]|\$\(|(?<!\.)\b(bash|sh|zsh|dash|fish|eval|exec|xargs|tee|env|python\d*|node|perl|ruby|php|deno|lua)\b|\b(awk|gawk|sed\s+-i)\b|\s-(?:exec|ok)(?:dir)?\b|(^|\s)(-c|-e)\s/;
/** Besede ukaza, ki ni na seznamu vsakdanjih in nima drugega razloga: lastniku povedo, zakaj je oznacen. */
type Razlogi = readonly (readonly [RazlogNevarnosti, RegExp])[];
const BESEDE_RAZLOGA: Razlogi = [
  ["brisanje", /^(?:delete|destroy|drop|dropdb|purge|prune|remove|rm|uninstall|reset|flushall|clear|expire|wipe|erase|--delete)$/],
  ["omrezje", /^(?:publish|unpublish|push|deploy|apply|upload|release|login|fetch|pull|clone)$/],
  ["namescanje", /^(?:install|upgrade)$/],
];
/** Pri gitu odloca podukaz: »reset« v sporocilu ali za »--grep« ni brisanje, »apply« ni mreza. */
const RAZLOGI_GITA: Razlogi = [
  ["git-push", /^(?:push|send-pack|subtree push)(?= |$)/],
  ["brisanje", /^(?:clean|rm|gc|prune|filter-branch|stash (?:drop|clear)|worktree (?:remove|prune)|reflog (?:expire|delete)|remote (?:rm|remove)|submodule deinit|restore(?! (?:--staged|-S)(?: [^-]\S*)+$)|reset(?: \S+)* --(?:hard|merge|keep)|(?:checkout|switch)(?: \S+)* (?:-f|--force|--discard-changes|--|\.)|mv(?: \S+)* (?:-(?=\w*f)\w+|--force)|(?:branch|tag)(?: \S+)* (?:-(?=\w*[dD])\w+|--delete)|update-ref(?: \S+)* -d)(?= |$)/],
  ["omrezje", /^(?:fetch|pull|clone|ls-remote|remote update|submodule (?:add|update)|lfs|svn|send-email)(?= |$)/],
];
/** Podukazi, ki zazenejo ukaz iz svojih argumentov. */
const ZAGANJA_GIT = /^(?:submodule foreach|bisect run|difftool|mergetool|rebase(?: \S+)* (?:-x|--exec\S*))(?= |$)/;
/** Podukaz z argumenti, brez splosnih zastavic pred njim (»git -C a push« je »push«), in kar git zazene: nastavitev (-c core.pager=…) ali argumenti podukaza. */
function beriGit(besede: readonly string[]): { od: number; podukaz: string; zaganja: string[] | null } {
  const nastavitve: string[] = [];
  let i = 1;
  while (besede[i]?.startsWith("-")) {
    if (besede[i] === "-c") nastavitve.push(besede[i + 1] ?? "");
    i += /^(?:-[cC]|--git-dir|--work-tree|--namespace)$/.test(besede[i]!) ? 2 : 1;
  }
  const podukaz = besede.slice(i).map((b) => b.replace(/\s/g, "_")).join(" "), zaganja = [...nastavitve, ...(ZAGANJA_GIT.test(podukaz) ? besede.slice(i) : [])];
  return { od: i, podukaz, zaganja: zaganja.length ? zaganja : null };
}
const ORODJA_PISANJA = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const ORODJA_OMREZJA = new Set(["WebFetch", "WebSearch"]);
const ORODJA_BRANJA = new Set(["Read", "Glob", "Grep", "LS", "kernel_preberi"]);
// osebne_finance: lokalni izracuni in proracun lastnika (brez omrezja, brez poti)
const ZNANA_DRUGA = new Set(["TodoWrite", "Task", "ExitPlanMode", "ustvari_opomnik", "osebne_finance"]);
// naloga 19b N6: orodja orkestratorja F2 (Linin koledar je znan in varen; splet nese podatke ven; zapis je omejen na dovoljene mape lastnika,
// delovna mapa teka orkestratorja je prazna, zato zunaj-mape tu ne velja - oznaci se zapis nastavitev in izvrsljivih datotek)
// naloga 30: ustvari_sliko nese opis v lastnikov projekt Google (potrditev po branju zasebnih podatkov) - oznaka omrezje, ne neznano
const ORKESTRATOR_SPLET = new Set(["isci_splet", "preberi_stran", "ustvari_sliko", "knjige", "nalozbe", "kripto_trg", "vsakdan", "brskaj_splet"]); // brskaj_splet: 16. 12. 2026
const IZVRSLJIVO = /\.(?:sh|bash|zsh|fish|ps1|psm1|bat|cmd|exe|com|py|js|mjs|cjs|ts|tsx|jsx|rb|pl|php|jar|desktop|service)$|(?:^|[\\/])(?:Makefile|Dockerfile|Justfile)$/i;
/** Pisanje sem spremeni, kako se agent ali git obnasata pozneje (kljuke, pravila, MCP), zato je vedno nevarno. */
// NALOGA-97: locilo »/« ali »\« (path.normalize na Windows da »\«; prej na Windows nobena pot ni bila »nastavitve«), brez razlikovanja
// velikih crk in s pikami/presledki na koncu imena (NTFS ».git. « odpre .git). Na Linuxu je to strozje (vec oznak), nikoli manj.
// Datoteke, ki jih CI, git, pytest, gradnja ali orodje okolja izvede pozneje brez imena v ukazu. Ideja: OpenWorker (MIT), coworker/permissions.py.
const NASTAVITVENE = /(^|[\\/])(\.claude|\.git|\.vscode|\.husky|\.devcontainer|\.circleci|\.cargo|\.github[\\/](workflows|actions))[. ]*([\\/]|$)|(^|[\\/])(\.mcp\.json|CLAUDE\.md|AGENTS\.md|\.envrc|package\.json|\.gitlab-ci\.yml|\.gitattributes|\.pre-commit-config\.yaml|tox\.ini|conftest\.py|pytest\.ini|setup\.py|(?:GNU)?Makefile|[^\\/]+\.mk|CMakeLists\.txt|gradlew(?:\.bat)?|gradle-wrapper\.properties|[^\\/]+\.gradle(?:\.kts)?|build\.rs|\.npmrc|\.(?:eslint|prettier|mocha|babel)rc(?:\.[a-z]+)?|[^\\/]+\.config\.[cm]?[jt]s)[. ]*$/i;
// NALOGA-97 (slepi pregled): na NTFS ista mapa/datoteka tudi prek toka (».git::$INDEX_ALLOCATION«, »CLAUDE.md::$DATA«) in kratkega imena
// 8.3 (»GIT~1«, »CLAUDE~1.MD«); ime ni preverljivo, zato je vsak del poti z »:« (razen diska na zacetku) ali »~<stevka>« »nastavitve«
const NTFS_DRUGO_IME = /:|~\d/;
const jeNastavitvena = (p: string) => NASTAVITVENE.test(p) || NTFS_DRUGO_IME.test(p.replace(/^[A-Za-z]:/, ""));

/** Ali je absolutna pot (po zapisu, normalize) v delovni mapi. */
function vMapi(p: string, delovna: string): boolean {
  if (!path.isAbsolute(p)) return false;
  const n = path.normalize(p);
  const d = path.normalize(delovna);
  return n === d || n.startsWith(d.endsWith(path.sep) ? d : d + path.sep);
}

/** Brez delovne mape (orkestrator): domaca kratica, skrite in sistemske poti, ne vsaka datoteka. */
const jeObcutljiva = (p: string): boolean => /^~|(?:^|\/)\.[^/]/.test(p) || /^\/(?:proc|sys|dev|etc|root|run)(?:\/|$)/.test(path.normalize(p));
const nizi = (x: unknown): string[] => (typeof x === "string" ? [x] : Array.isArray(x) ? x.filter((y): y is string => typeof y === "string") : []);

/** Poti in vzorci poti, ki jih orodje imenuje. */
function potiVnosa(orodje: string, vnos: Record<string, unknown>): string[] {
  const premiki = Array.isArray(vnos.premiki) ? vnos.premiki.flatMap((x: { iz?: unknown; v?: unknown } | null) => [x?.iz, x?.v]) : [];
  const vzorci = potiVzorcev(nizi(vnos.glob), true).concat(orodje === "Glob" ? potiVzorcev(nizi(vnos.pattern)) : []);
  return [vnos.file_path, vnos.notebook_path, vnos.path, vnos.pot, vnos.mapa, vnos.viri, vnos.ime, vnos.spreminja, vnos.ustvarja, premiki].flatMap(nizi).concat(vzorci);
}

/**
 * Oznaka za prikaz in dnevnik, NE odlocitev: vprasanje vedno caka lastnika. Bash: brez oznake je samo ukaz z zaprtega seznama vsakdanjih
 * (vsakdanji-ukaz.ts), ker seznam nevarnih obide ze najmanjsa ovojnica. Pisanje: samo absolutna pot v delovni mapi je varna.
 */
export function razvrstiDejanje(orodje: string, vnos: Record<string, unknown>, delovna: string): { nevarno: boolean; razlogi: RazlogNevarnosti[] } {
  // zanka je korak ze ocenila sama (oceniKorak) in razlog je v besedilu vprasanja; ni »neznano orodje«
  if (vnos instanceof VnosZaslona) return { nevarno: vnos.tvegano, razlogi: [] };
  const r = new Set<RazlogNevarnosti>();
  const jeKernel = orodje === "kernel_ukaz";
  if (jeKernel || orodje === "Bash") {
    const argv = Array.isArray(vnos.ukaz) && vnos.ukaz.every((x) => typeof x === "string") ? (vnos.ukaz as string[]) : [];
    const [bralni, merilni]: boolean[] = [jeBralniUkaz(argv), jeMerilniUkaz(argv)];
    const surovo = typeof vnos.command === "string" ? vnos.command : "";
    const besede = jeKernel ? argv : besedeBash(surovo), git = besede?.[0] === "git" ? beriGit(besede) : null;
    // git: samo ukaz, ki ga zazene (core.pager='rm -rf a', alias.x='!rm a'); besede sporocila ali iskanega niza niso ukaz.
    // locilo v prebrani besedi je bilo v narekovajih ali gre v Kernel brez lupine: ni veriga
    const c = (besede ? (git ? git.zaganja ?? [] : besede).join(" ").replace(/[|;&`<>\n$=!]/g, " ") : surovo).normalize("NFKC");
    const vsakdanji = !!besede && jeVsakdanjiUkaz(besede);
    const znan = jeKernel ? bralni : vsakdanji;
    // vsakdanji ukaz: beseda »rm« ali »curl« v sporocilu ali iskanem nizu ni razlog
    if (!vsakdanji && git) {
      for (const [razlog, v] of RAZLOGI_GITA) if (v.test(git.podukaz)) r.add(razlog);
      if (git.zaganja) r.add("sestavljen");
    }
    if (!vsakdanji && (!git || git.zaganja)) {
      if (BRISANJE.test(c)) r.add("brisanje");
      if (jePush(c)) r.add("git-push");
      if (SUDO.test(c)) r.add("sudo");
      if (OMREZJE.test(c)) r.add("omrezje");
      if (NAMESCANJE.test(c)) r.add("namescanje");
      if (SESTAVLJEN.test(c)) r.add("sestavljen");
      if (!r.size && besede) for (const [razlog, v] of BESEDE_RAZLOGA) if (besede.some((b) => v.test(b))) r.add(razlog);
    }
    const niPot = besede ? nisoPoti(besede, git?.od ?? 0) : null, poti = besede?.filter((_, i) => i && !niPot!.has(i));
    if (!jeKernel && poti?.some((b) => jeZunaj(b, delovna))) r.add("zunaj-mape");
    // vsebina datotek kot pri Read: vsaka pot (tudi po »=« in relativna v podani mapi) mora biti v delovni mapi; brez znane mape je zunaj
    if (jeKernel && bralni && !merilni) {
      const mapa = absolutna(typeof vnos.mapa === "string" ? vnos.mapa : delovna, delovna);
      const imena = argv.slice(1).map((a) => (a.startsWith("-") ? a.split("=").slice(1).join("=") : a));
      if (delovna ? [mapa, ...imena].some((p) => p.startsWith("~") || !vMapi(absolutna(p, mapa), delovna)) : imena.some((p) => jeObcutljiva(p) || jeObcutljiva(absolutna(p, mapa)))) r.add(delovna ? "zunaj-mape" : "obcutljiva-pot");
    }
    // v neberljivem ukazu se »process.env« ne loci od datoteke; oznako ukaz ze ima, napacen razlog bi zavedel
    const imenaDatotek = poti ?? c.split(/[\s'"`;|&<>(){}\\]+/).filter((b) => !/\b(?:process|meta|bun|deno)\.env$/i.test(b));
    if (imenaDatotek.concat(nizi(vnos.mapa)).some((b) => deliPoti(b).some(jeSkrivnostna)) || potiVzorcev(vzorciRg(besede ?? []), true).some(jeSkrivnostna)) r.add("skrivnosti");
    if (!r.size && !znan) r.add("neznano");
  } else if (ORODJA_PISANJA.has(orodje)) {
    const p = typeof vnos.file_path === "string" ? vnos.file_path : typeof vnos.notebook_path === "string" ? vnos.notebook_path : "";
    // shortcut: primerjava po zapisu (normalize), ne po realpath; povezava v mapi, ki kaze ven, ni zaznana - oznaka je samo prikaz, odloca lastnik
    if (!vMapi(p, delovna)) r.add("zunaj-mape");
    if (jeNastavitvena(path.normalize(p))) r.add("nastavitve");
  } else if (ORODJA_BRANJA.has(orodje)) {
    // branje zunaj mape (~/.ssh, mapa podatkov Line ...) lastnik vidi oznaceno; brez poti = delovna mapa
    const p = typeof vnos.file_path === "string" ? vnos.file_path : typeof vnos.path === "string" ? vnos.path : typeof vnos.pot === "string" ? vnos.pot : delovna;
    if (delovna ? !vMapi(p, delovna) || potiVnosa(orodje, { glob: vnos.glob, pattern: vnos.pattern }).some((g) => jeZunaj(g, delovna)) : jeObcutljiva(p)) r.add(delovna ? "zunaj-mape" : "obcutljiva-pot");
  } else if (orodje === "zapisi_datoteko" || orodje === "kernel_zapisi") {
    const p = typeof vnos.pot === "string" ? vnos.pot : "";
    if (!p) r.add("neznano");
    if (jeNastavitvena(path.normalize(p)) || IZVRSLJIVO.test(p)) r.add("nastavitve");
  } else if (orodje === "premakni_datoteke") {
    const poti = Array.isArray(vnos.premiki) ? vnos.premiki.flatMap((x: { iz?: unknown; v?: unknown } | null) => [x?.iz, x?.v]) : [];
    if (!poti.length || poti.some((p) => typeof p !== "string")) r.add("neznano");
    else if (poti.some((p) => jeNastavitvena(path.normalize(p as string)) || IZVRSLJIVO.test(p as string))) r.add("nastavitve");
  } else if (orodje === "kopiraj_datoteke") {
    const poti = [vnos.mapa, ...(Array.isArray(vnos.viri) ? vnos.viri : [null]), ...(vnos.ime === undefined ? [] : [vnos.ime])];
    if (poti.some((p) => typeof p !== "string")) r.add("neznano");
    else if (poti.some((p) => jeNastavitvena(path.normalize(p as string)) || IZVRSLJIVO.test(p as string))) r.add("nastavitve");
  } else if (orodje === "pozeni_skripto") {
    const poti = [[vnos.pot], vnos.spreminja ?? [], vnos.ustvarja ?? []].flat();
    if (poti.some((p) => typeof p !== "string")) r.add("neznano");
    else if (poti.some((p) => jeNastavitvena(path.normalize(p as string)))) r.add("nastavitve");
  } else if (ORODJA_OMREZJA.has(orodje) || ORKESTRATOR_SPLET.has(orodje)) {
    r.add("omrezje");
  } else if (!ZNANA_DRUGA.has(orodje)) {
    r.add("neznano");
  }
  if (!jeKernel && orodje !== "Bash" && potiVnosa(orodje, vnos).some(jeSkrivnostna)) r.add("skrivnosti");
  if (jeOrodjeZapisa(orodje) && sumljivZapis(vnos, zapisanaPot(orodje, vnos, delovna)).length) r.add("sumljiva-vsebina");
  const razlogi = [...r];
  return { nevarno: razlogi.length > 0, razlogi };
}

// ------------------------------------------------------------------ izvor datoteke
// Ideja: OpenWorker (MIT), coworker/provenance.py
// Lastnik naj vidi, da dejanje (zlasti zagon) zadeva datoteko, ki jo je v isti nalogi zapisal agent sam. Samo dodatna oznaka:
// nobene druge oznake ne odvzame in nicesar ne odobri ali zavrne. Odsotnost oznake NE pomeni, da datoteka ni agentova. Znane meje
// (lazno negativno): datoteka, ustvarjena z ukazom lupine (echo > x, cp, mv, git), pot s presledki ali spremenljivko lupine v ukazu,
// razlika v velikosti crk (Windows), simbolicne povezave, relativna pot po »cd« (razen golega imena), sled nad NAJVEC_AGENTOVIH_POTI
// po ponovnem zagonu Line, pot z »~«, vprasanje, zastavljeno pred odobritvijo zapisa. Zapisan je ODOBREN zapis: ce orodje nato ni uspelo, je oznaka odvec (nikoli pomirjujoca). Golo ime
// se ujema tudi z istoimensko datoteko v drugi mapi.
const ORODJA_ZAPISA_ORKESTRATORJA = new Set(["zapisi_datoteko", "uredi_kodo", "kernel_zapisi", "dodaj_na_konec"]);

/** Pot brez »..«: absolutna; brez znane delovne mape (orkestrator) relativna ostane relativna (path.resolve bi tiho vzel mapo procesa Line). */
function absolutna(p: string, delovna: string): string {
  const n = p.normalize("NFKC");
  return path.isAbsolute(n) || !path.isAbsolute(delovna) ? path.normalize(n) : path.resolve(delovna, n);
}

/** Pot, ki jo orodje pisanja ustvari ali spremeni (kljuc sledi naloge), ali null. */
export function zapisanaPot(orodje: string, vnos: Record<string, unknown>, delovna: string): string | null {
  const p = ORODJA_PISANJA.has(orodje) ? (vnos.file_path ?? vnos.notebook_path) : ORODJA_ZAPISA_ORKESTRATORJA.has(orodje) ? vnos.pot : null;
  return typeof p === "string" && p && p.length <= NAJVEC_ZNAKOV_AGENTOVE_POTI ? absolutna(p, delovna) : null;
}

/** Orodje, ki datoteko pise (ne izvede): ponovno urejanje agentove datoteke samo po sebi ni nevarno. */
export const jeOrodjeZapisa = (orodje: string): boolean => ORODJA_PISANJA.has(orodje) || ORODJA_ZAPISA_ORKESTRATORJA.has(orodje);

/**
 * Korak zadnjega zapisa datoteke, ki jo dejanje imenuje, ali null. Gleda samo polja poti in ukaza (ne vsebine datotek): pot kot celo
 * polje, ukaz po zetonih (cel zeton, nikoli del niza) - kot pot ali kot golo ime datoteke (»ime« ali »./ime«).
 */
export function korakAgentoveDatoteke(vnos: Record<string, unknown>, delovna: string, zapisane: ReadonlyMap<string, number>): number | null {
  if (!zapisane.size) return null;
  const kandidati = [
    ...[vnos.file_path, vnos.notebook_path, vnos.pot, vnos.path].flatMap(nizi),
    ...[vnos.command, vnos.ukaz].flatMap(nizi).flatMap((u) => u.normalize("NFKC").split(/[\s;&|()<>`"'=,]+/)),
  ].filter(Boolean);
  const imena = new Map<string, number>();
  for (const [p, k] of zapisane) imena.set(path.basename(p), Math.max(k, imena.get(path.basename(p)) ?? 0));
  let naj: number | null = null;
  for (const z of kandidati) {
    const a = absolutna(z, delovna);
    const golo = z.replace(/^\.[\\/]/, "");
    const k = zapisane.get(a) ?? (/[\\/]/.test(golo) ? undefined : imena.get(golo.normalize("NFKC")));
    if (k !== undefined && (naj === null || k > naj)) naj = k;
  }
  return naj;
}

// eslint-disable-next-line no-control-regex
// Pregled 0213 A5: vsi oblikovni znaki (\p{Cf}: U+00AD, U+200B-U+200F, U+202A-U+202E, U+2060-U+206F, U+FEFF, oznake U+E0000-U+E007F ...),
// nadzorni C0/C1 in nevidna polnila (U+034F, U+115F, U+1160, U+17B4, U+17B5, U+180E, U+3164, U+FFA0); tab in nova vrstica ostaneta
const NADZORNI = /\u001b\[[0-9;?]*[A-Za-z]|[\u0000-\u0008\u000b-\u001f\u007f-\u009f\p{Cf}\u034f\u115f\u1160\u17b4\u17b5᠋-᠏\u2800\u3164\uffa0\u{e0000}-\u{e00ff}\u{e01f0}-\u{e0fff}]|(?<![\p{Extended_Pictographic}\p{Ideographic}])[\ufe00-\ufe0f\u{e0100}-\u{e01ef}](?!\u20e3)/gu;
export function cisto(s: string, meja = NAJVEC_ZNAKOV_VRSTICE): string {
  return s.replace(NADZORNI, "").slice(0, meja);
}

/** Vrstica stream-json -> kratka vrstica dnevnika dela (ali null, ce je ni treba pokazati). Ne-JSON (stderr) ostane besedilo. */
export function vrsticaDnevnika(v: string): string | null {
  let z: Record<string, unknown>;
  try {
    z = JSON.parse(v) as Record<string, unknown>;
  } catch {
    const t = cisto(v).trim();
    return t || null;
  }
  if (!z || typeof z !== "object") return null;
  if (z.type === "system") return z.subtype === "init" ? "Zacetek seje" : null;
  if (z.type === "result") return `Konec: ${cisto(String(z.subtype ?? ""), 60)}${z.is_error ? " (napaka)" : ""}${typeof z.result === "string" && z.result ? ` - ${cisto(z.result, 400)}` : ""}`;
  if (z.type === "assistant") {
    const vsebina = (z.message as { content?: unknown } | undefined)?.content;
    if (!Array.isArray(vsebina)) return null;
    const deli = vsebina.map((k: { type?: unknown; text?: unknown; name?: unknown }) =>
      k?.type === "text" && typeof k.text === "string" ? cisto(k.text).trim() : k?.type === "tool_use" && typeof k.name === "string" ? `Orodje: ${cisto(k.name, 100)}` : "",
    ).filter(Boolean);
    return deli.length ? cisto(deli.join(" | ")) : null;
  }
  return null;
}

/**
 * Predogled vnosa orodja za prikaz in podpis. `odrezano`: celoten vnos ni viden (daljsi od meje ali z nadzornimi znaki) - tak vnos se ne sme
 * odobriti, ker bi lastnik odobril tudi tisto, cesar ni videl (pregled 25. 11., V2).
 */
export function predogledVnosa(vnos: unknown): { predogled: string; odrezano: boolean } {
  if (vnos instanceof VnosZaslona) {
    const besedilo = cisto(vnos.besedilo, NAJVEC_PREDOGLED);
    return { predogled: besedilo, odrezano: vnos.samoZavrni || besedilo !== vnos.besedilo };
  }
  let s: string;
  try {
    s = JSON.stringify(vnos) ?? "";
  } catch {
    return { predogled: "", odrezano: true };
  }
  const predogled = cisto(s, NAJVEC_PREDOGLED);
  return { predogled, odrezano: predogled !== s };
}

/** Zgostitev celotnega vnosa (dnevnik odlocitev in zgostitev prikaza): odobritev velja natanko za ta vnos. */
export function zgostitevVnosa(vnos: unknown): string {
  return createHash("sha256").update(JSON.stringify(vnos) ?? "", "utf8").digest("hex");
}

const SKRIVNOST = /((?:authorization|bearer|token|password|passwd|geslo|secret|api[_-]?key|access[_-]?key|private[_-]?key)["']?\s*[:=]?\s*["']?(?:bearer\s+)?)[^\s"'&,;}]{4,}/gi;
/** Predogled za dnevnik odlocitev: krajsi in brez ocitnih skrivnosti (zeton, geslo, kljuc). */
export function predogledZaDnevnik(predogled: string): string {
  // najprej oblike žetonov (ghp_, sk-, AIza, PEM ...), nato vrednosti za ključnimi besedami; šele nato krajšanje
  return zakrijZnaneSkrivnosti(predogled).replace(SKRIVNOST, "$1***").slice(0, 300);
}

/** Zgostitev prikazanega (id, naloga, orodje, predogled) in celotnega vnosa: odgovor velja samo za to, kar je lastnik videl. */
export function zgostitevVprasanja(v: { id: string; naloga: string; orodje: string; predogled: string; vnos: string }): string {
  return createHash("sha256").update(JSON.stringify([v.id, v.naloga, v.orodje, v.predogled, v.vnos]), "utf8").digest("hex");
}

/**
 * MCP streznik za Claude Code (stdio, JSON-RPC kot kanal-claude.server.ts brez SDK). Vsebuje ga Lina sama (zapise ga v mapo zagona), da ni
 * odvisen od poti namestitve. Odgovor sme biti samo allow/deny, ki ga vrne Lina; brez Line ali ob napaki je odgovor deny.
 */
export const PROGRAM_POMOCNIKA = `import { createConnection } from "node:net";
const VT = process.env.LINA_VPRASANJA_VTICNICA ?? "", ZETON = process.env.LINA_VPRASANJA_ZETON ?? "";
const IME = ${JSON.stringify(IME_ORODJA_VPRASANJ)};
const izpis = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const zavrni = (m) => ({ behavior: "deny", message: m });
function vprasaj(a) {
  return new Promise((r) => {
    const s = createConnection(VT);
    let b = "", konec = false;
    const k = (x) => { if (konec) return; konec = true; s.destroy(); r(x); };
    s.setEncoding("utf8");
    s.on("connect", () => s.write(JSON.stringify({ zeton: ZETON, orodje: String(a.tool_name ?? ""), vnos: a.input ?? {}, idUporabe: typeof a.tool_use_id === "string" ? a.tool_use_id : null }) + "\\n"));
    s.on("data", (d) => { b += d; const i = b.indexOf("\\n"); if (i >= 0) { try { k(JSON.parse(b.slice(0, i))); } catch { k(null); } } else if (b.length > 1e6) k(null); });
    s.on("error", () => k(null));
    s.on("close", () => k(null));
  });
}
async function obdelaj(v) {
  let z; try { z = JSON.parse(v); } catch { return; }
  if (!z || z.jsonrpc !== "2.0" || typeof z.method !== "string") return;
  const id = z.id, p = z.params ?? {};
  if (z.method === "initialize") {
    const znane = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
    return izpis({ jsonrpc: "2.0", id, result: { protocolVersion: znane.includes(p.protocolVersion) ? p.protocolVersion : znane[1], capabilities: { tools: {} }, serverInfo: { name: ${JSON.stringify(IME_STREZNIKA_VPRASANJ)}, version: "1.0.0" } } });
  }
  if (z.method === "ping") return izpis({ jsonrpc: "2.0", id, result: {} });
  if (z.method === "tools/list") return izpis({ jsonrpc: "2.0", id, result: { tools: [{ name: IME, description: "Vprasanje za dovoljenje: odloci lastnik v Lini.", inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" }, tool_use_id: { type: "string" } }, required: ["tool_name", "input"] } }] } });
  if (z.method === "tools/call") {
    if (p.name !== IME) return izpis({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Neznano orodje." }], isError: true } });
    const r = await vprasaj(p.arguments ?? {});
    const o = r && r.behavior === "allow" && r.updatedInput && typeof r.updatedInput === "object" ? { behavior: "allow", updatedInput: r.updatedInput }
      : r && r.behavior === "deny" ? zavrni(String(r.message ?? "Zavrnjeno.").slice(0, 500)) : zavrni("Lina ni dosegljiva; dejanje je zavrnjeno.");
    return izpis({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(o) }] } });
  }
  if (id !== undefined && !z.method.startsWith("notifications/")) izpis({ jsonrpc: "2.0", id, error: { code: -32601, message: "Ni metode." } });
}
let b = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { b += d; let i; while ((i = b.indexOf("\\n")) >= 0) { const v = b.slice(0, i); b = b.slice(i + 1); void obdelaj(v); } if (b.length > 4e6) b = ""; });
process.stdin.on("end", () => process.exit(0));
`;
