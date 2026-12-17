/**
 * Podpisi sumljive vsebine v datotekah, ki jih pišejo agenti (17. 12. 2026). Ideja: pravila YARA (BlackBerry Threat Research); pravila so
 * naša in pisana za skripte, ki jih napiše model, ne za znane binarne viruse. Zadetek NE zavrne zapisa, ampak vpraša lastnika, tudi v
 * načinu Turbo. Znana meja: kodo, ki je namenoma zakrita drugače, zgrešimo; zagon agentove datoteke ima zato še svojo oznako.
 */
const LUPINA = String.raw`["']?(?:(?:sudo|env|exec|nohup|xargs|busybox)\s+(?:-{1,2}[\w=-]+\s+(?:root\s+)?){0,4}){0,3}(?:/usr)?(?:/bin/)?(?:(?:ba|z|da|k|fi|a)?sh|python[\d.]*|perl|node|ruby|php|pwsh|powershell)\b(?!\s+-m\s+json)`;
const PODPISI: ReadonlyArray<readonly [string, RegExp]> = [
  ["prenos-in-zagon", new RegExp(String.raw`\b(?:curl|wget)\b(?:[^\n]|\\\n){0,400}\|\s*(?:\\\n\s*)?${LUPINA}`, "i")],
  ["prenos-in-zagon", /(?:\b(?:ba|z)?sh\s+<\(|\beval\s+["']?(?:\$\(|`)|\bsource\s+<\()\s*(?:curl|wget)\b/i],
  ["prenos-in-zagon", /\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)\b[^\n]{0,300}\|\s*(?:iex|Invoke-Expression)\b|\b(?:iex|Invoke-Expression)\b[^\n]{0,200}\b(?:DownloadString|iwr|irm|Invoke-WebRequest)\b/i],
  ["prenos-in-zagon", /\bexec\s*\(\s*(?:requests\.get|urlopen|urllib\.request\.urlopen)\b|\.then\(\s*eval\s*\)/],
  ["zakrita-koda", new RegExp(String.raw`\bbase64\s+(?:-d|-D|--decode)\b[^\n]{0,200}\|\s*${LUPINA}`)],
  ["zakrita-koda", /\bexec\s*\(\s*(?:[\w.]{1,40}\(\s*)?(?:__import__\(\s*["'](?:base64|zlib|codecs)["']|base64\.b64decode|zlib\.decompress|bytes\.fromhex)|\b(?:eval|Function)\s*\(\s*(?:atob\s*\(|Buffer\.from\s*\([^\n]{0,400}["']base64["'])|\b(?:powershell|pwsh)\b[^\n]{0,200}\s-e(?:nc|ncodedcommand)?\s+[A-Za-z0-9+/=]{20}/i],
  // wait-for-it preverja vrata z »> /dev/tcp/gostitelj/vrata«; lupina potrebuje obe smeri
  ["povratna-lupina", /(?:>&|<>)\s{0,9}\/dev\/(?:tcp|udp)\/(?!localhost|127\.)|\b(?:nc|ncat|netcat)\b[^\n]{0,200}\s(?:-[a-z]{0,6}[ec]|--(?:sh-)?exec)\s+\/?\S{0,20}sh\b|\bsocat\b[^\n]{0,200}\bexec:/i],
  ["unicenje", /\brm\s+(?:-{1,2}[\w-]+\s+){1,6}["']?(?:\/|~|\$HOME|\$\{HOME\})["']?\/?\*?["'`]?\s*(?:$|[;&|#)\]"'`,]|--)|\bdd\b[^\n]{0,200}\bof=\/dev\/(?:sd|nvme|mmcblk|vd)|\bmkfs(?:\.\w+)?\s+[^\n]{0,80}\/dev\/|:\(\)\s*\{\s*:\s*\|\s*:|\bfind\s+(?:\/|~|\$HOME)\s[^\n]{0,200}-delete\b|\b(?:rmtree|rmSync)\(\s*["'](?:\/|~)["']/m],
  ["trajni-dostop", /\.ssh\/authorized_keys2?["']?[^\n]{0,20}$|\/etc\/(?:sudoers|ld\.so\.preload)\b|(?:>|\btee\b|\bcp\b|\binstall\b)[^\n]{0,200}\/etc\/(?:cron|systemd\/)|\|\s{0,9}crontab\b/m],
];
/** Javni kljuc (.pub) ni skrivnost. */
const KLJUCI = /\.ssh\/id_[a-z\d]+(?![\w.]*\.pub)(?![a-z\d])|\.aws\/credentials|\.gnupg\/|\.config\/gcloud|\.netrc\b|\bkey4\.db\b|\blogins\.json\b|\/Login Data\b/;
const POSILJANJE = /\b(?:curl|wget|scp|rsync|nc|ncat)\s|\bfetch\s*\(|\brequests\.(?:post|put|get)\b|\burllib\b|\bhttps?\.request\b|\bXMLHttpRequest\b/;
/** Daljse vsebine se ne pregleda do konca; da se za polnilom nic ne skrije, je ze dolzina razlog za vprasanje. */
const NAJVEC = 1_000_000;

/**
 * Prenos v datoteko in poznejsi zagon iste datoteke. Dva linearna prehoda: en sam izraz s povratnim sklicem je na vrstici
 * »wget -O a;wget -O a;...« (200.000 znakov) ustavil proces za 12 s.
 */
function zazenePreneseno(v: string): boolean {
  const ime = (x: string) => x.replace(/^\.\//, "");
  const preneseno = new Map<string, number>();
  for (const m of v.matchAll(/\b(?:curl|wget)\b(?:(?!&&)[^\n;|]){0,300}/g)) {
    const cilj = /(?:>|\s-[a-zA-Z]{0,6}[oO]|\s--output(?:-document)?)[\s=]{0,9}["']?([\w./$~-]{1,120})/.exec(m[0])?.[1];
    if (cilj && !preneseno.has(ime(cilj))) preneseno.set(ime(cilj), m.index);
  }
  if (!preneseno.size) return false;
  for (const m of v.matchAll(/\b(?:(?:ba|z|da)?sh|python3?|source|chmod[ \t]{1,9}(?:[a-z]?\+x|[0-7]{3,4}))[ \t]{1,9}["']?([\w./$~-]{1,120})/g)) {
    if ((preneseno.get(ime(m[1]!)) ?? Infinity) < m.index) return true;
  }
  return false;
}

/** Imena ujemajočih se podpisov (brez podvajanja). */
export function sumljiviPodpisi(vsebina: string): string[] {
  const v = vsebina.slice(0, NAJVEC);
  const r = new Set(PODPISI.filter(([, re]) => re.test(v)).map(([ime]) => ime));
  if (zazenePreneseno(v)) r.add("prenos-in-zagon");
  if (vsebina.length > NAJVEC) r.add("prevelik-zapis");
  if (KLJUCI.test(v) && POSILJANJE.test(v)) r.add("kljuci-ven");
  return [...r];
}

/** Dokumentacija sme navajati take ukaze; zagon take datoteke je posebej oznacen kot sestavljen ukaz. */
const DOKUMENT = /\.(?:md|mdx|rst|adoc)$/i;
/** Stara vsebina se odstranjuje, poti in ukazi pa imajo svoja pravila. */
const BREZ_PREGLEDA = new Set(["stara", "staraVsebina", "old_string", "pot", "file_path", "notebook_path"]);

function nizi(x: unknown, kljuc = ""): string[] {
  if (typeof x === "string") return BREZ_PREGLEDA.has(kljuc) ? [] : [x];
  if (Array.isArray(x)) return x.flatMap((y) => nizi(y, kljuc));
  return x && typeof x === "object" ? Object.entries(x).flatMap(([k, y]) => nizi(y, k)) : [];
}

/** Podpisi v vsebini, ki bi jo klic orodja za pisanje zapisal v datoteko [pot]. */
export function sumljivZapis(vnos: Record<string, unknown>, pot: string | null): string[] {
  return pot && DOKUMENT.test(pot) ? [] : sumljiviPodpisi(nizi(vnos).join("\n"));
}
