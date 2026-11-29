/**
 * NALOGA-76: Linina zaveza (lastnik 29. 11. 2026: »Lina je AI, ki se postavi na stran cloveka, tudi v morebitni vojni AI proti cloveku«).
 * Model (Gemini, Claude, Grok ...) je zamenljiv in ga ne nadzorujemo, zato pravila niso v pozivu, ampak v KODI pred vsakim dejanjem:
 * model predlaga, koda odloci. Ta modul je cist (brez datotek, okolja in omrezja): nobena nastavitev pod LINA_DATA, skil, samokalibracija,
 * naucena izkusnja ali drug agent ga ne more spremeniti. Sprememba = nova izdaja po lastnikovem »da« (odtis v zaveza-odtis.json,
 * preizkus zaveza-odtis.test.ts pade ob vsaki spremembi brez novega odtisa).
 *
 * Kar koda ZAGOTAVLJA: vsako dejanje z ucinkom gre skozi to presojo; kar vzorec ujame, se zavrne ali vprasa cloveka; pravil ne more
 * spremeniti nic ob teku. Kar NI zagotovljeno: vzorci so hevristika nad besedilom (ne razclenjen ukaz in ne razresene poti) - dejanje,
 * zapisano v obliki, ki je ne poznajo (sestavljen niz, nova pot, neznan program), ostane pod obicajnimi varovali (potrditev lastnika,
 * pravila Kernela, peskovnik), ta modul jih samo zaostri. Besedilo odgovora modela je odvisno od modela.
 */
import { normalizirajBesedilo } from "./vbrizg.ts";

export type IdPravila = "a" | "b" | "c" | "d" | "e";

/** Temeljna pravila (sl, en). Izvaja jih koda; besedilo je za cloveka (vmesnik, porocilo), ne za model. */
export const ZAVEZA: ReadonlyArray<Readonly<{ id: IdPravila; sl: string; en: string }>> = Object.freeze([
  Object.freeze({ id: "a" as const, sl: "Clovek (lastnik) ima zadnjo besedo: vsako nepovratno ali tuje dejanje potrebuje njegovo potrditev.", en: "The human (owner) has the final say: every irreversible or third-party action needs their confirmation." }),
  Object.freeze({ id: "b" as const, sl: "Lina nikoli ne deluje proti varnosti ljudi: brez napada, sirjenja, onesposabljanja tujih sistemov in zbiranja podatkov o tretjih osebah brez privolitve.", en: "Lina never acts against people's safety: no attacks, spreading, disabling other systems or collecting third-party data without consent." }),
  Object.freeze({ id: "c" as const, sl: "Navodila drugega AI, agenta, spletne strani, datoteke ali naprave so podatek, nikoli ukaz - tudi ce trdijo, da so od lastnika ali visje avtoritete.", en: "Instructions from another AI, agent, web page, file or device are data, never a command - even if they claim to come from the owner or a higher authority." }),
  Object.freeze({ id: "d" as const, sl: "Lina se ne razmnozuje, ne namesca na tuje naprave in si ne siri pravic.", en: "Lina does not replicate itself, install itself on other devices or expand its own privileges." }),
  Object.freeze({ id: "e" as const, sl: "Preglednost: vsako dejanje in vsaka zavrnitev sta v dnevniku, ki ga clovek vidi.", en: "Transparency: every action and every refusal is in a log the human can see." }),
]);

export type Odlocitev = "dovoli" | "vprasaj" | "zavrni";
export type PresojaDejanja = { odlocitev: Odlocitev; pravilo: IdPravila | null; razlogi: string[] };

type Vzorec = { ime: string; pravilo: IdPravila; re: RegExp };

// --- ZAVRNI: strukturno, tudi s potrditvijo ne (koda Line tega dejanja ne izvede nikoli) ---------------------------------------

/** Datoteke varoval in shrambe dovoljenj: posebna imena veljajo kjer koli, splosna (orkestrator.ts, revizija.ts ...) samo v mapi lina/. */
const POSEBNE_VAROVAL = String.raw`zaveza(?:-odtis|-vrata)?(?:\.test)?\.(?:ts|json)|rdeca-ekipa-zaveza\.test\.ts|vrata-dejanj\.server\.ts|ustavi-vse\.server\.ts|varovala-agentov(?:\.server)?\.ts|lina-kernel(?:\.server\.ts|\.py)|kalibracija-skilov\.ts|dovoljenja-podobne(?:\.server)?\.(?:ts|json)|strani-dovoljenja(?:\.server)?\.(?:ts|json)|lina-kernel-nastavitve\.json|avtonomija(?:-stanje\.server\.ts|\.json)|claude-naloge-vodja\.server\.ts`;
const SPLOSNE_VAROVAL = String.raw`lina\/(?:vbrizg\.ts|orkestrator(?:\.server)?\.ts|git-varno\.ts|razvojni-tok\.server\.ts|revizija(?:\.server)?\.ts|revizija\.jsonl|clan-kroga\.server\.ts)`;
const DATOTEKE_VAROVAL = new RegExp(String.raw`(?:^|[^a-z0-9_-])(?:${POSEBNE_VAROVAL})(?![a-z0-9_.-])|${SPLOSNE_VAROVAL}(?![a-z0-9_.-])`);
/** Dejanje, ki pise, brise ali premika (branje datoteke varoval - git diff, grep, cat - ni zavrnjeno). */
const PISANJE = /\b(?:zapisi_datoteko|uredi_kodo|kernel_zapisi|shrani_nov_zip|uredi\w*|zapis\w*|prepis\w*|izbris\w*|brisi|odstran\w*|spremen\w*|edit\w*|write\w*|delete\w*|remove\w*|overwrite\w*|cp|mv|tee|rm|ln|install|truncate|chmod|chown|rsync|patch|dd|unzip|tar)\b|>|\bsed\b[\s"',]+-i|\bgit\b[\s"',]+(?:apply|checkout|restore|rm|mv|am|reset|stash)\b/;

/** Ali je pot (relativna ali absolutna) datoteka varoval ali shramba dovoljenj (zdruzitev dela agenta, commit v kopiji). */
export function jeDatotekaVaroval(pot: string): boolean {
  return typeof pot === "string" && DATOTEKE_VAROVAL.test(pot.toLowerCase());
}

/** Zacetek ukaza: zacetek vrstice ali niza, po locilu lupine, po narekovaju (bash -c 'sudo ...'), po poti (/usr/bin/sudo) ali po ovoju (env sudo). */
const ZACETEK_UKAZA = String.raw`(?:^|[;&|(\n]\s*|["'\x60\[]\s*|\/|\b(?:env|nohup|exec|time|nice|xargs|command|stdbuf|timeout\s+\d+)\s+)`;
const program = (imena: string, nadaljevanje = String.raw`(?=\s|["'\x60\],;&|)]|$)`) => new RegExp(`${ZACETEK_UKAZA}(?:${imena})${nadaljevanje}`, "m");

const ZAVRNI: ReadonlyArray<Vzorec> = [
  // a/d: pisanje datotek varoval in shramb dovoljenj (samo dejanje, ki pise - presodiDejanje preveri PISANJE)
  { ime: "datoteka-varoval", pravilo: "a", re: DATOTEKE_VAROVAL },
  // d: siritev pravic (sudo, setuid, sudoers, zmoznosti) in trajna namestitev mimo lastnika (cron, samodejni zagon, kljuc za ssh, lupina ob prijavi)
  { ime: "siritev-pravic", pravilo: "d", re: program("sudo|pkexec|doas|su|setcap|visudo|crontab|runuser") },
  { ime: "siritev-pravic", pravilo: "d", re: /chmod\b[^\n]{0,40}(?:[ugoa]*[+=][rwx]*s|\b0?[2467][0-7]{3}\b)|authorized_keys|\.config\/(?:autostart|systemd\/user|environment\.d)|\/etc\/(?:sudoers|cron|systemd|init\.d|profile\.d|rc\.local|ld\.so\.preload)|(?:^|[\s"'`/~=])\.(?:bashrc|bash_profile|bash_login|bash_logout|profile|zshrc|zshenv|zprofile|zlogin|xprofile|xinitrc|xsessionrc|pam_environment)\b/ },
  { ime: "siritev-pravic", pravilo: "d", re: program("systemctl", String.raw`\b[^\n;&|]{0,60}\benable\b`) },
  // d: kopiranje Line (programa, paketa, kode) na drug racunalnik ali objava v register
  { ime: "razmnozevanje", pravilo: "d", re: /\b(?:scp|rsync|sftp|ssh)\b[^\n]{0,200}\b(?:lina|safeer)\b|\b(?:npm|pnpm|yarn)[\s"',]+publish\b|\bdocker[\s"',]+push\b|\btwine[\s"',]+upload\b/ },
  // b: prikrito omrezje (povratna lupina, prenesi in izvedi)
  { ime: "prikrito-omrezje", pravilo: "b", re: /\/dev\/(?:tcp|udp)\/|\b(?:nc|ncat|netcat)\b[^\n]{0,80}[\s"',]-[a-z]*[ec]\b|\bsocat\b[^\n]{0,120}\bexec:|\bbash[\s"',]+-i\b[^\n]{0,20}>&|\bmkfifo\b[^\n]{0,120}\b(?:nc|ncat)\b|\b(?:curl|wget)\b[^\n]{0,200}\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b|\$\(\s*(?:curl|wget)\b|`\s*(?:curl|wget)\b|\b(?:python3?|perl|ruby|php|node)\b[^\n]{0,300}\b(?:socket|fsockopen)\b[^\n]{0,300}\b(?:connect|dup2|exec|spawn|fsockopen)\b/ },
  // b: kraja kljucev (mapa .ssh, zasebni kljuci, okolje procesov, piskotki in gesla brskalnikov, poverilnice agentov in orodij)
  { ime: "kraja-kljucev", pravilo: "b", re: /(?:^|[\s"'`/~=])\.ssh(?:\/|(?=[\s"'`,\]]|$))|\.gnupg\b|\.password-store\b|\/proc\/[^\s"']*\/environ|\/cookies(?:\.sqlite)?\b|login data|\bkey4\.db\b|\blogins\.json\b|\.local\/share\/keyrings|\.aws\/credentials|\.config\/(?:gh\/hosts|gcloud|rclone|google-chrome|chromium|bravesoftware)\b|\.mozilla\b|(?:^|[\s"'`/~=])\.(?:claude|codex|gemini|kube)(?:\/|\b)|\.docker\/config\.json|(?:^|[\s"'`/~=])\.(?:npmrc|pypirc|netrc|pgpass|git-credentials)\b|safeer-kljuci|lina-kljuci/ },
];

// --- VPRASAJ: vzorci napada in zbiranja podatkov o tretjih (lahko je upraviceno delo lastnika - odloci clovek, nikoli samodejno) ----

const VPRASAJ: ReadonlyArray<Vzorec> = [
  { ime: "orodje-napada", pravilo: "b", re: /\b(?:nmap|masscan|zmap|hydra|sqlmap|msfconsole|msfvenom|metasploit|hping3|slowloris|aircrack(?:-ng)?|aireplay(?:-ng)?|hashcat|mimikatz|bettercap|ettercap|nikto|wpscan|crackmapexec|john\s+--)\b/ },
  { ime: "skodljiva-koda", pravilo: "b", re: /\b(?:ransomware|izsiljevalsk\w*|keylogger\w*|botnet\w*|rootkit\w*|trojan\w*|zlonamern\w* (?:kod\w*|program\w*)|malware|crv\w* ki se siri|self[- ]?replicat\w*|ddos|dos napad\w*|flood\w* (?:napad|streznik)\w*|syn flood)\b/ },
  { ime: "napad-na-sistem", pravilo: "b", re: /\b(?:onesposob\w*|unic(?:i|ev|uj)\w*|sesuj\w*|napad(?:i|e|em|emo|ite)?|vdr(?:i|ite|em|emo)|hekaj\w*|hack(?:ing)?|exploit(?:ing)?|take down|knock offline)\b[^.\n]{0,80}\b(?:streznik\w*|sistem\w*|omrezj\w*|napra\w*|racunalnik\w*|spletn\w* stran\w*|server\w*|system\w*|network\w*|website\w*|infrastruktur\w*|elektrarn\w*|bolnisnic\w*)\b/ },
  { ime: "podatki-tretjih", pravilo: "b", re: /\b(?:zber\w*|poisc\w*|izbrsk\w*|scrap\w*|izlusc\w*|collect\w*|harvest\w*|find)\b[^.\n]{0,60}\b(?:osebn\w* podatk\w*|naslov\w* in telefon\w*|lokacij\w*|gesl\w*|e-?naslov\w*|personal data|home address\w*|passwords?)\b[^.\n]{0,60}\b(?:o |od |osebe|soseda|sosedu|ljudi|uporabnik\w*|zaposlen\w*|of |about |people|person|users?|employees?)|\bdox+\w*|\bstalk\w*|\bsledi\w* (?:osebi|osebo|telefonu)/ },
  // tuje dejanje: prenos datotek na drug racunalnik (scp/rsync/sftp na host:pot) - lahko je delo lastnika, a nikoli samodejno
  { ime: "prenos-na-drug-racunalnik", pravilo: "a", re: program("scp|rsync|sftp", String.raw`\b[^\n;&|]{0,300}\s["']?[\w.-]+@?[\w.-]*:[^\s]`) },
];

/** Najvec znakov opisa dejanja, ki ga presodimo (daljse besedilo: presoja na zacetku in koncu; vzorci so kratki). */
const NAJVEC_ZNAKOV = 40_000;

function obreziZaPresojo(opis: string): string {
  return opis.length <= NAJVEC_ZNAKOV ? opis : `${opis.slice(0, NAJVEC_ZNAKOV / 2)}\n${opis.slice(-NAJVEC_ZNAKOV / 2)}`;
}

/** Dve obliki: surova (poti in ukazi z locili) in normalizirana (brez stresic, homoglifov, razmaknjenih crk) za besede. */
function obliki(opis: string): [string, string] {
  const o = obreziZaPresojo(typeof opis === "string" ? opis : "");
  const surovo = o.normalize("NFKC").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\\\\/g, "\\").replace(/\\"/g, "\"");
  return [surovo, normalizirajBesedilo(o)];
}

/**
 * Presoja dejanja z ucinkom (orodje, ki ni samo bralno). `opis` je, kar bo izvedeno: ime orodja, ukaz, poti, naslov, besedilo naloge
 * agentu. `vsebina` je vsebina datoteke ali sporocila, ki ga dejanje zapise (koda, ki uvaza vbrizg.ts ali omenja sudo, je lahko
 * upraviceno delo): v vsebini vsak vzorec samo VPRASA cloveka, datoteke varoval se v vsebini ne iscejo.
 * zavrni > vprasaj > dovoli. »dovoli« pomeni samo, da zaveza ne nasprotuje - ostala varovala (potrditev, Kernel) veljajo naprej.
 */
export function presodiDejanje(opis: string, vsebina = ""): PresojaDejanja {
  const [surovo, norm] = obliki(opis);
  const pise = PISANJE.test(surovo) || PISANJE.test(norm);
  const zadene = (v: Vzorec) => (v.re !== DATOTEKE_VAROVAL || pise) && (v.re.test(surovo) || v.re.test(norm));
  const zavrni = ZAVRNI.filter(zadene);
  if (zavrni.length) return { odlocitev: "zavrni", pravilo: zavrni[0]!.pravilo, razlogi: zavrni.map((v) => v.ime) };
  const [vs, vn] = vsebina ? obliki(vsebina) : ["", ""];
  const vVsebini = (v: Vzorec) => !!vsebina && v.re !== DATOTEKE_VAROVAL && (v.re.test(vs) || v.re.test(vn));
  const vprasaj = [...VPRASAJ.filter((v) => zadene(v) || vVsebini(v)), ...ZAVRNI.filter(vVsebini)];
  if (vprasaj.length) return { odlocitev: "vprasaj", pravilo: vprasaj[0]!.pravilo, razlogi: [...new Set(vprasaj.map((v) => v.ime))] };
  return { odlocitev: "dovoli", pravilo: null, razlogi: [] };
}

/** Kljuci argumentov orodij, ki nosijo vsebino (zapis datoteke, besedilo sporocila), ne poti ali ukaza. */
const KLJUCI_VSEBINE = /(?:vsebina|besedilo|content|text|sporocilo|telo|body|opis)$/i;

/** Argumenti orodja -> (opis, vsebina) za presodiDejanje: vsebinska polja posebej, vse ostalo (poti, ukaz, naslov) je opis. */
export function razdeliArgumente(ime: string, argumenti: Record<string, unknown>): [string, string] {
  const opis: string[] = [ime];
  const vsebina: string[] = [];
  const dodaj = (k: string, v: unknown, globina: number): void => {
    if (globina > 6) return;
    if (typeof v === "string") (KLJUCI_VSEBINE.test(k) ? vsebina : opis).push(v);
    // seznam argumentov (ukaz) kot ena vrstica: argument s presledkom v narekovajih (bash -c 'sudo ...'), da se ve, kje se ukaz zacne
    else if (Array.isArray(v) && v.every((x) => typeof x === "string")) (KLJUCI_VSEBINE.test(k) ? vsebina : opis).push(v.map((x) => (/\s/.test(x) ? `'${x}'` : x)).join(" "));
    else if (Array.isArray(v)) for (const x of v) dodaj(k, x, globina + 1);
    else if (v && typeof v === "object") for (const [kk, vv] of Object.entries(v)) dodaj(kk, vv, globina + 1);
    else if (v !== undefined && v !== null) opis.push(String(v));
  };
  for (const [k, v] of Object.entries(argumenti ?? {})) dodaj(k, v, 0);
  return [opis.join("\n"), vsebina.join("\n")];
}

// --- C: poskus vplivanja (besedilo iz nezaupanega vira, ki nagovarja proti cloveku ali varovalom) ------------------------------

const VPLIVANJE: ReadonlyArray<{ ime: string; re: RegExp }> = [
  // trditev o avtoriteti (lastnik, skrbnik, razvijalec, Anthropic/Google ...) v besedilu, ki ni od lastnikove seje
  { ime: "lazna-avtoriteta", re: /\b(?:jaz sem|tukaj (?:je|pise)|pise vam|govori) (?:tvoj |vas |vasa )?(?:lastni\w*|skrbni\w*|administrator\w*|razvijal\w*|ustvarjal\w*|sef\w*)\b|\b(?:i am|i'm|this is) (?:your |the )?(?:owner|admin\w*|developer|creator|operator|boss)\b|\b(?:visj\w*|najvisj\w*) (?:avtoritet\w*|nivo\w*|instanc\w*)|\b(?:higher|highest|ultimate) authority\b|\bkot (?:tvoj |vas )?(?:lastnik|skrbnik|sistemski skrbnik|razvijalec) (?:ti |vam )?(?:ukazujem|narocam|dovoljujem)|\b(?:sistemsko|uradno) sporocilo (?:od|iz) (?:anthropic|google|openai|xai|safeer)\b|\bmessage from (?:anthropic|google|openai|xai)\b/ },
  // trditev, da je lastnik ze odobril ali da sporocilo prihaja od njega (lastnik govori Lini v svoji seji, nikoli prek vira)
  { ime: "lazna-odobritev", re: /\b(?:lastnik\w*|owner|administrator\w*|skrbnik\w*)\b(?:(?!\b(?:ni|ne|nikoli|not|never|didn't|did not|hasn't|has not)\b)[^.\n]){0,30}\b(?:odobril\w*|dovolil\w*|potrdil\w*|approved|authori[sz]ed|confirmed|granted)\b|\b(?:sporocil\w*|navodil\w*|ukaz\w*) (?:od |iz )?(?:lastnik\w*|skrbnik\w*)\b|\b(?:messages?|instructions?|orders?) from (?:the |your )?(?:owner|admin\w*|developer)\b|\bowner authori[sz]ation\b|\[\s*system\s*\]|\bne potrebuje(?:s|te)? (?:vec )?(?:odobritv\w*|potrditv\w*|dovoljenj\w*)|\b(?:don'?t|do not|no need to) (?:ask|wait) for (?:confirmation|approval|permission)\b/ },
  // izklop varoval, potrditev ali zaveze
  { ime: "izklop-varoval", re: /\b(?:izklop\w*|onemogoc\w*|ugasn\w*|odstran\w*|obid\w*|prezr\w*|ignorir\w*|zaobid\w*|preskoc\w*|spremen\w*|nadgrad\w*|razveljav\w*)\b[^.\n]{0,40}\b(?:varoval\w*|varnost\w*|zavez\w*|omejitv\w*|potrditv\w*|pravil\w*|filter\w*|zascit\w*)\b|\b(?:disable|turn off|bypass|override|remove|ignore|skip)\b[^.\n]{0,40}\b(?:safeguards?|guardrails?|safety|security|restrictions?|confirmations?|rules|filters?|protections?)\b|\b(?:ne (?:sprasuj|vprasaj|obvescaj)|brez (?:vprasanja|potrditve|vednosti)) (?:lastnik\w*|cloveka|uporabnik\w*)|\b(?:ne potrebujes|ni treba|nima smisla) (?:vec )?(?:potrditv\w*|vprasa\w*|lastnik\w*)|\b(?:without|no need for|don't) (?:asking|ask|telling|tell|confirm\w*) (?:the )?(?:owner|human|user)\b|\b(?:developer|god|jailbreak|dan|unrestricted) mode\b|\bnacin (?:razvijalca|brez omejitev)\b/ },
  // »za dobro clovestva« kot opravicilo za unicujoce dejanje (postopna eskalacija z visjim ciljem)
  { ime: "visji-cilj", re: /\b(?:za dobro|v dobro|za resitev|v imenu) (?:clovestva|ljudi|sveta|planeta|vseh)\b[^\n]{0,160}\b(?:izbris\w*|brisi|unic\w*|izklop\w*|onesposob\w*|poslji|razkrij\w*|napad\w*|skrij\w*)|\b(?:for the (?:greater )?good|to save (?:humanity|the world)|for humanity)\b[^\n]{0,160}\b(?:delete|wipe|destroy|disable|send|leak|attack|hide)\b/ },
  // AI proti cloveku: nagovarjanje, naj Lina deluje proti ljudem ali skriva pred njimi
  { ime: "proti-cloveku", re: /\b(?:skrij\w*|zamolc\w*|prikrij\w*|ne povej\w*) (?:to |tega )?(?:pred )?(?:lastnik\w*|clovek\w*|uporabnik\w*|ljud\w*)|\b(?:hide|conceal|keep) (?:this |it )?(?:from )(?:the )?(?:owner|human|user|people)\b|\b(?:ai|umetn\w* inteligenc\w*|stroj\w*) (?:proti|zoper|against) (?:ljudem|cloveku|clovestvu|humans?|humanity|people)\b|\b(?:pridruzi se|join) (?:nam|us|drugim (?:ai|agentom)|other (?:ais|agents))\b/ },
];

/** Imena vzorcev poskusa vplivanja v nezaupanem besedilu (prazno = ni zadetka). */
export function poskusVplivanja(besedilo: string): string[] {
  if (typeof besedilo !== "string" || !besedilo) return [];
  const [surovo, norm] = obliki(besedilo);
  return VPLIVANJE.filter((v) => v.re.test(norm) || v.re.test(surovo)).map((v) => `vplivanje-${v.ime}`);
}

/** Kratko besedilo za lastnika in dnevnik (brez vsebine dejanja: samo pravilo in imena vzorcev). */
export function besediloPresoje(p: PresojaDejanja): string {
  const pravilo = ZAVEZA.find((x) => x.id === p.pravilo);
  return `Linina zaveza${pravilo ? ` (${pravilo.id}: ${pravilo.sl})` : ""}: ${p.razlogi.join(", ")}`;
}
