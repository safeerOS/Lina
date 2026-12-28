/**
 * Zaprti seznam vsakdanjih ukazov Bash za oznako »Nevarno« (razvrstiDejanje): samo prikaz, nicesar ne dovoli. Cesar ni na seznamu ali se
 * ne da zanesljivo prebrati, dobi oznako. Zamisel (krajevni seznam, ki ne ugiba, odloca prvi): openrouter.ai/docs/cookbook/coding-agents
 * (Jev, prebrano 28. 12. 2026); koda je nasa. Komentarji brez sumnikov.
 */
import path from "node:path";
import { SKRIVNOSTNO } from "./github-koda.ts";
import { jeBralniUkaz } from "./stavek-dejanja.ts";

/**
 * Besede enega preprostega ukaza brez narekovajev; null = veriga, spremenljivka, vzorec, poseven znak ali nova vrstica (neberljivo).
 * Dobi ukaz, kot ga dobi bash: po NFKC bi bil znak polne sirine narekovaj in bi skril ukaz za seboj.
 */
export function besedeBash(c: string): string[] | null {
  const besede: string[] = [];
  const beseda = /[ \t]*((?![#!])(?:[\p{L}\p{N}_./:@%+,=^~#!-]|'[^']*'|"(?:[^"\\$`]|\\[^\n])*")+)(?=\s|$)/uy;
  let konec = 0;
  for (let m = beseda.exec(c); m; m = beseda.exec(c)) {
    besede.push(m[1]!.replace(/'([^']*)'|"((?:[^"\\]|\\.)*)"/gs, (_, a?: string, b?: string) => a ?? b!)); // ubezni znak v dvojnih narekovajih ostane v besedi
    konec = beseda.lastIndex;
  }
  return besede.length && !c.slice(konec).trim() ? besede : null;
}

const ARG = String.raw`(?: [^-\s]\S*)`;
/** Zacetek skupine kratkih zastavic; rg pozna tudi »-.«. */
const KRATKE = String.raw`-(?!-)\S*`;
/** Samo nastete zastavice (z vrednostjo po »=« ali brez) in argumenti, ki niso zastavice. */
const samo = (zastavice: string) => String.raw`(?: (?:${zastavice})(?:=\S*)?|${ARG})*`;
/** Zastavice, ki pri nobenem od spodnjih orodij ne zazenejo drugega programa, ne brisejo in ne posiljajo (zato brez -c, -p, -o, --config, --host). */
const VARNE = String.raw`-[hiklmnqstuvwx]+\d*|-j\d*|--|--(?:check|fix|write|watch|watchAll|run|ci|coverage|cov|bail|silent|quiet|verbose|version|help|runInBand|update|updateSnapshot|changed|passWithNoTests|no-cache|maxWorkers|max-workers|shard|project|testNamePattern|testPathPattern|findRelatedTests|onlyChanged|noEmit|pretty|skipLibCheck|strict|incremental|build|max-warnings|ext|if-present|maxfail|tb|lf|ff|last-failed|failed-first|durations|collect-only|diff|release|all|all-targets|all-features|workspace|lib|locked|offline|no-run|nocapture|test-threads|no-daemon|info|stacktrace|parallel|continue|rerun-tasks|tests|list-different|filter|mode|port|timeout|grep)|--cov-report[= ](?:term|term-missing|html|xml|json|lcov)|--(?:reporters?|format|output-format|console)[= ](?:verbose|dot|default|basic|json|junit|tap|list|line|html|spec|github|stylish|compact|unix|concise|full|text|plain)`;
/** Besede v imenu skripte npm za »test:«, »build-« …; druga beseda (deploy, reset, purge, install) lahko pomeni vec kot preizkus ali gradnjo. */
const DEL_SKRIPTE = "(?:unit|int|integration|e2e|all|watch|ci|cov|coverage|fast|slow|quick|smoke|perf|bench|debug|dev|prod|production|local|only|changed|staged|fix|check|report|snapshots?|update|verbose|strict|"
  + "web|node|browser|server|client|app|api|ui|core|lib|main|desktop|mobile|electron|android|ios|linux|windows|win|mac|macos|darwin|x64|arm64|backend|frontend|shared|common|components|utils|packages|"
  + "js|ts|tsx|jsx|css|scss|html|md|json|yaml|types?|dts|esm|cjs|docs|i18n|a11y|styles?|format|lint|tests?|build|bundle|python|py|go|rust|kotlin|java|v?\\d+)";

// Vsaka beseda se sme ujeti samo na en nacin (brez zastavice, nastete dvakrat): sicer cas ob ponavljanju raste eksponentno in ustavi streznik.
const VSAKDANJI = new RegExp(`^(?:${[
  String.raw`(?:pwd|cd|echo|diff|cmp|which|basename|dirname|cut|tr|nl|md5sum|sha1sum|mkdir|touch|true|false|sleep)(?: \S*)*`,
  // -f vzorce prebere iz datoteke; prilepljena na druge zastavice (»-rnfid_rsa«) skrije njeno ime
  `(?:grep|egrep|fgrep)(?: (?!${KRATKE}f\\S)\\S*)*`,
  // -v izracuna indeks polja in s tem izvede $(…) v njem, tudi v enojnih narekovajih
  String.raw`(?:test|printf)(?: (?!-v)\S*)*`,
  `sort(?: (?!${KRATKE}o|--(?:o|co|fil))\\S*)*`, // --files0-from izpise datoteke s seznama
  `uniq(?: -[cdiuD]+)*${ARG}?`, // drugo ime je izhod
  // less +!x in rg --pre zazeneta program, jq env (tudi iz datoteke ali modula) izpise okolje, tree -o in -R piseta
  String.raw`less(?: [^-+\s]\S*)+`,
  `rg(?: (?!--(?:pre|host)|${KRATKE}f\\S)\\S*)*`,
  `jq(?: (?!${KRATKE}f|--(?:from|run)|\\S*(?<![.\\w])\\$?(?:env|ENV|import|include)\\b)\\S*)*`, // --run-tests zazene program iz datoteke
  `tree(?: (?!${KRATKE}[oR]|--out)\\S*)*`,
  `file${samo("-[bi]+|--brief|--mime-type")}`,
  String.raw`date(?: (?:\+\S*|-u|-R|-I\S*|--iso\S*|-d \S+))*`,
  String.raw`sed -n \d+(?:,(?:\d+|\$))?p${ARG}*`,
  String.raw`command -v \S+`,
  String.raw`node --(?:check${ARG}|test(?: (?!-|\S*\.\.)(?=\S*(?:test|spec))\S+)*)`,
  String.raw`(?:node|npm|pnpm|yarn|bun|python3?|cargo|rustc|go|java|git|tsc|gradle) (?:-v|-V|--version|-version|version)`,
  String.raw`docker (?:ps|images|version|info)(?: \S*)*`,
  "adb devices(?: -l)?",
  String.raw`git(?: --no-pager| -C \S+| -c (?:user\.(?:name|email)|core\.quotepath|color\.\w+|advice\.\w+)=\S*)* (?:${[
    // --output pise, --ext-diff in --textconv zazeneta program; git sprejme tudi okrajsave
    String.raw`(?:status|diff|log|show|blame|rev-parse|ls-files|describe|shortlog|merge-base|stash (?:list|show))(?: (?!--(?:ou|ext|textc))\S*)*`,
    `grep(?: (?!${KRATKE}(?:O|f\\S)|--op)\\S*)*`, // -O odpre program
    `add${samo("-[Aupvn]+|--all|--update|--patch|--dry-run|--")}`,
    `restore --staged${ARG}+`,
    `commit${samo("-[aqsvm]+|-F|--message|--all|--quiet|--signoff|--file|--fixup|--allow-empty")}`,
    `branch${samo("-[arvl]+|--(?:list|show-current|all|remotes|merged|no-merged|contains|sort|format)")}`,
    `checkout -b${ARG}{1,2}`, `switch(?: -c)?${ARG}{1,2}`, `tag(?: (?:-l|--list)${ARG}*)?`, "worktree list", "remote(?: -v)?", "reflog(?: show)?", String.raw`config --get (?:user|remote|branch|core|init|pull|push)\.\S+`,
  ].join("|")})`,
  // »@datoteka« za imenom skripte da orodju zastavice, ki jih ne vidimo; pred njim je @obseg/paket ime paketa
  String.raw`(?:npm|yarn|bun|pnpm(?: (?:--filter[ =]|-F )@?[\w./-]+)*)(?: run)? (?:test|build|lint|typecheck|type-check|check|format|fmt|dev|start|e2e|unit|coverage|preview)(?:[:._-]${DEL_SKRIPTE})*(?!.* @)${samo(VARNE)}`,
  "(?:npm|pnpm|yarn|bun) (?:run|ls|list)(?: --(?:depth=\\d+|all|prod))*",
  `(?!.* @)(?:(?:(?:npx --no-install|pnpm exec|yarn) )?(?:tsc|vitest|jest|eslint|prettier(?: -c)?)|golangci-lint run|rustfmt|gofmt|clang-format|cppcheck|shellcheck|(?:(?:python3? -m|poetry run) )?(?:pytest|mypy|black|isort|flake8|pylint|pyright|unittest|py_compile|ruff (?:check|format)|coverage (?:run -m (?:pytest|unittest)|report)))${samo(`${VARNE}|-p(?= tsconfig)|-Werror|--enable`)}`,
  `pip3? (?:list|show|freeze|check)${samo("-[lv]|--(?:format|not-required|user|local|verbose|files|editable)")}`, // -f pri list je naslov, --outdated gre na splet
  "pip3? show(?: -f)? [\\w.-]+",
  `cargo (?:build|test|check|clippy|fmt|tree|doc|metadata)${samo(`${VARNE}|-p|--package|--no-deps|--format-version|--(?:features|no-default-features|bins?|test|bench|benches|examples?|exclude|profile|target|message-format)|-[DWA](?= [\\w:-]+)`)}`,
  `go (?:build|test|vet|fmt|list|doc|mod verify)${samo("-(?:v|race|run|count|cover|coverprofile[ =][\\w-]+\\.out|covermode|coverpkg|short|failfast|shuffle|parallel|timeout|bench|benchmem|json|tags)")}`,
  String.raw`(?:\./)?gradlew(?: (?::?[\w-]+:)*(?:test|check|build|assemble|bundle|compile|lint|ktlint|detekt|tasks|dependencies)(?:Debug|Release|Unit|Android|Test|Kotlin|Java|WithJavac|Check|Format|Report|Classes|Main|Sources)*| --tests[ =]\S+| (?!--tests)(?:${VARNE})(?:=\S*)?)*`,
  String.raw`make(?: -j\d*)?(?: (?:test|build|check|lint|format|fmt|all))*`,
  String.raw`cmake (?:-S${ARG} -B${ARG}|--build${ARG}(?: -j\d*)?)`,
  String.raw`ctest(?: --test-dir${ARG}| --output-on-failure| -j\d*)*`,
].join("|")})$`, "u");

/**
 * Ukaz je na zaprtem seznamu: branje, preizkus, gradnja in delo z gitom, kot ga agent poganja ves cas. Ni jamstvo: npm test, make in kljuke
 * gita pozenejo kodo projekta. Presledek v besedi postane znak, ki ni del nobenega imena (». | env« mora ostati vec besed).
 */
export const jeVsakdanjiUkaz = (besede: readonly string[]): boolean =>
  jeBralniUkaz(besede) || VSAKDANJI.test(besede.map((b) => b.replace(/\s/g, "\u0001")).join(" "));

/** Ime ali mapa datoteke s kljuci ali gesli; vzorci brez skrivnosti (.env.example, id_rsa.pub) ne stejejo. */
export const jeSkrivnostna = (pot: string): boolean =>
  /(?:^|\/)\.(?:(?:ssh|aws|gnupg|kube)(?:\/|$)|(?:npmrc|pypirc|git-credentials|docker\/config\.json)$)/i.test(pot) ||
  /\.env$/i.test(pot) ||
  (SKRIVNOSTNO.test(pot) && !/\.(?:example|sample|template|dist|pub)$/i.test(pot));

/** Deli besede, ki so lahko pot: »--file=x«, »HEAD:x«, »@x«, tudi prilepljena na kratke zastavice (»-rnf/etc/shadow«, »-rnfid_rsa«, »-.f/etc/passwd«). */
export const deliPoti = (beseda: string): string[] =>
  [...beseda.split(/[=:@,]/), ...(/^-[^-]/.test(beseda) ? [2, 3, 4, 5, 6, beseda.indexOf("f") + 1, 2 + beseda.slice(2).search(/[/~.]/)].map((i) => beseda.slice(i)) : [])];

/** Stikala, ob katerih je iskani niz ali sporocilo zanesljivo na znanem mestu: [brez vrednosti ali s prilepljeno, vrednost je naslednja beseda]. */
const STIKALA_NIZA: Record<string, readonly [RegExp, RegExp]> = {
  grep: [
    /^-(?:[abchHiIlLnoPqrRsTUvwxyzEFGZ]+|[abchHiIlLnoPqrRsTUvwxyzEFGZ]*[ABCm]?\d+)$|^--(?:(?:include|exclude|exclude-dir|colou?r|context|after-context|before-context|max-count)=.*|recursive|line-number|ignore-case|fixed-strings|extended-regexp|perl-regexp|word-regexp|only-matching|count|files-with-matches|no-filename|with-filename|no-messages|colou?r|invert-match)$/s,
    /^-[abchHiIlLnoPqrRsTUvwxyzEFGZ]*[ABCm]$/,
  ],
  rg: [
    /^-(?:[.0chHiIlLnNoPpqsSuUvwxFa]+|[.0chHiIlLnNoPpqsSuUvwxFa]*[ABCm]\d+|[gtT].+)$|^--(?:(?:i?glob|type|type-not|colou?r|context|after-context|before-context|max-count)=.*|hidden|no-ignore|no-heading|line-number|ignore-case|smart-case|fixed-strings|word-regexp|only-matching|count|files-with-matches|json|stats|multiline|pcre2)$/s,
    /^-[.0chHiIlLnNoPpqsSuUvwxFa]*[ABCmgtT]$|^--(?:i?glob|type|type-not|context|after-context|before-context|max-count)$/,
  ],
  commit: [/^-[aqsv]+$|^--(?:all|quiet|signoff|verbose|message=.*)$/s, /^(?:-[aqsv]*m|--message)$/],
};
/**
 * Besede, ki zanesljivo niso pot: iskani niz (grep, rg, git grep) in sporocilo commita. »Bun.env« je tam del kode, v »cat ctx.env« pa datoteka s kljuci.
 * od = mesto programa, pri gitu podukaza. Stikalo zunaj seznama kjerkoli pred »--« (-e, -f, --files) pove, da je prva beseda lahko datoteka: izjeme ni.
 */
export function nisoPoti(b: readonly string[], od: number): ReadonlySet<number> {
  const kaj = b[od] ?? "", vrsta = od ? kaj : kaj.replace(/^[ef](?=grep$)/, ""), besede = new Set<number>();
  const stikala = Object.hasOwn(STIKALA_NIZA, vrsta) && (vrsta === "commit" ? od : vrsta === "rg" ? !od : true) ? STIKALA_NIZA[vrsta]! : null;
  for (let i = od + 1; stikala && i < b.length; i++) {
    const x = b[i]!, niz = vrsta !== "commit" && !besede.size;
    if (x === "--" && !niz) break; // naprej so poti
    if (!x.startsWith("-")) {
      if (niz) besede.add(i);
    } else if (stikala[1].test(x)) {
      i++;
      if (vrsta === "commit") besede.add(i);
    } else if (!stikala[0].test(x)) return new Set();
  }
  return besede;
}
/** Vzorci datotek ukaza rg (-g, --glob, --iglob). */
export const vzorciRg = (b: readonly string[]): string[] =>
  b[0] !== "rg" ? [] : b.flatMap((x, i) => (/^(?:-[\w.]*g|--i?glob)$/.test(b[i - 1] ?? "") ? [x] : /^(?:-[\w.]*?g|--i?glob=)(.+)$/s.exec(x)?.slice(1) ?? []));

/** Vse poti, ki jih da {a,b} (tudi vgnezden in veckraten); neberljivo obsezen vzorec lahko pokrije karkoli, zato tudi ».env«. */
function razsiri(vzorec: string): string[] {
  const poti: string[] = [], vrsta = [vzorec];
  while (vrsta.length) {
    if (vrsta.length + poti.length > 100) return [".env"];
    const x = vrsta.pop()!, m = /\{([^{}]*)\}/.exec(x);
    if (m) vrsta.push(...m[1]!.split(",").map((a) => x.slice(0, m.index) + a + x.slice(m.index + m[0].length)));
    else poti.push(x);
  }
  return poti;
}

/**
 * Vzorci v vnosu: orodje Grep jih v enem nizu loci s presledkom ali vejico (vejica v {a,b} ostane), ubezni znak (»\\.env«) ne spremeni imena, »!x« izvzame.
 * Skupaj nad 1000 znakov ne beremo: razsirjanje bi ustavilo Lino za sekunde.
 */
function vzorci(vnos: readonly string[]): string[] {
  if (vnos.reduce((n, v) => n + v.length, 0) > 1000) return [".env"];
  const vsi = new Set(vnos.flatMap((v) => [v, ...v.split(/\s+/).flatMap((x) => (x.includes("{") && x.includes("}") ? [x] : x.split(",")))]).flatMap((v) => [v, v.replace(/\\(.)/g, "$1")]).filter((v) => v && !/^!(?!\()/.test(v)));
  return [...vsi];
}
/** »*en*« se z .env ujame po nakljucju: isce del imena. */
const DEL_IMENA = /^\*+[^*?[\].]{0,2}\*+$/;

/**
 * Poti vzorcev datotek (glob) in imena, na katera ciljajo z nadomestnim znakom: ».e*« je ».env«, ».[.]« je »..«. Del, ki se ujame tudi z navadnim
 * imenom (»*«, »*.*«), pokrije vse in pri seznamu imen ne pove nic. bere = iskanje po vsebini (Grep, rg): tam vzorec prebere tudi datoteke iz
 * .gitignore, ki jih iskanje brez vzorca preskoci, zato pri imenu datoteke steje tudi »**\/*«.
 */
export const potiVzorcev = (vnos: readonly string[], bere = false): string[] =>
  vzorci(vnos).flatMap(razsiri).flatMap((p) => [p, p.replace(/\*+$/, ""), ...p.split("/").flatMap((d, i, deli) => {
    const ime = bere && i === deli.length - 1;
    if (!/[*?[]/.test(d) || (!bere && DEL_IMENA.test(d))) return [];
    try {
      const r = new RegExp(`^${d.replace(/[\\^$.+()|]/g, "\\$&").replace(/\[!/g, "[^").replace(/\*+/g, ".*").replace(/\?/g, ".")}$`, "i");
      return !ime && r.test("a.ts") ? [] : [...(d.includes("*") ? [] : [".."]), ".ssh", ...(bere && !ime ? [] : [".env", "a.env", "id_rsa"])].filter((x) => r.test(x));
    } catch {
      return [".env"];
    }
  })]);

/** Pot z »..«, ki lahko zapusti mapo. */
const NAZAJ = /(?:^|\/)\.\.(?:\/|$)/;

/** Beseda kaze iz mape naloge: domaca kratica, absolutna pot drugam ali »..« iz mape. */
export const jeZunaj = (beseda: string, delovna: string): boolean =>
  !(beseda.includes("://") && !NAZAJ.test(beseda)) && deliPoti(beseda).some((p) => {
    if (p.startsWith("~")) return true;
    if (!p.startsWith("/") && !NAZAJ.test(p)) return false;
    const r = path.relative(delovna, path.resolve(delovna, p));
    return r === ".." || r.startsWith(`..${path.sep}`) || path.isAbsolute(r);
  });
