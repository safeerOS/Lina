/**
 * Zakrivanje skrivnosti v NASTAVITVENIH datotekah, ki jih bere Lina v Zedu (YAML, JSON, TOML, ini, .env, XML), in v ukazih lupine.
 * Cisti del brez diska; klice ga samo zed-acp.ts. Lastnik 26. 12. 2026: »sprejeta omejitev« ni izid.
 *
 * Trije krogi sirjenja seznama IMEN so vsakic nasli nova imena, zato odloca VREDNOST (zaprti svet):
 * - pod skrivnim imenom ostane vidno samo, kar je na zaprtem seznamu varnih oblik (jeVarna); vse drugo se zakrije, tudi navadna beseda;
 * - pod vsakim drugim imenom, v komentarju in v kljucu se zakrije niz, ki ga ni mogoce razstaviti na besede in stevila (jeNakljucen).
 * Ime je skrivno, ce vsebuje skrivno besedo, RAZEN ce zadnja beseda pove, da gre za podatek o skrivnosti (NEDOLZNA: _url, _ttl, _name).
 * Kje je vrednost (sidro, komentar, naslednja vrstica, seznam, par name/value), pove pregledovalnik (vnosiVrstic, vnosiXml), ne izraz.
 * V izhodnem filtru to NE sme biti: gre cez vsak klic modela in vrste datoteke ne pozna (BLOCK pri 3f3f7610).
 * Komentarji brez sumnikov.
 */
import { IME_NAPISA, jeSklic } from "./spomin.ts";

/** ime = kljuc vrednosti (pri elementu seznama kljuc seznama), nad = kljuc nad njim (vSeznamu: ta je seznam predmetov), posoda = isti predmet ali oznaka XML. */
type Vnos = { ime: string; nad: string; vSeznamu: boolean; posoda: number; od: number; do: number };

const ZNAK = "[zakrito]";
/** Oznaka, ki jo je ze vpisal ta ali izhodni filter. */
const ZE_ZAKRITO = /^\[(?:zakrito|KLJUC|GESLO|KARTICA|IBAN)\]$/;

// ---- vrednost ----

/**
 * Pari crk, ki so v besedah redki: 300 od 676 najredkejsih (skupaj 1,4 % parov) v slovarjih en_US in sl_SI (Hunspell) in v kodi z besedili
 * v sestih jezikih tega repozitorija. V nakljucnem nizu je tak skoraj vsak drugi par. Prva crka skupine je prva crka para.
 */
const REDKI = new Set("aaoqx bcfghjkmpqtvwxyz cbdfgjmpqsvwxz dcfhqtwxz eq fbcdghjkmnpqsvwxyz gbcdfjkmpqstvwxz hbcdfghjkmpqvwxz iiqwxy jbcdfghjlmpqrtvwxyz kbdfghjkmpqwxyz lbhqrvwxz mcfghjkqtvwxz nbhmqrwxz oqy pbcdfgjkmqvwxz qabcdefghijklmnopqrstvwxyz rqwx sbdfgjqxz tbfgpqxz ufoquwxy vbcdfghjmqvwxy wbcdfgjklmpqrstuvwxyz xabcdefghjklmnoqrsuvwxyz ybdfghijkoquvwxyz zcfhjqtwxyz"
  .split(" ").flatMap((v) => [...v.slice(1)].map((x) => v[0]! + x)));
/** Oblike, ki so videti nakljucne, pa jih zapis sam razglasi za odtis, razlicico, barvo, e-naslov ali cas. */
const ODTIS = /^(?:sha(?:1|256|384|512)-[\w+/]+={0,2}|(?:[^\s@]*[@:])?sha256:[0-9a-f]{64}|(?:[\w@/.-]{1,80}@)?[\^~v]?\d+\.\d+\.\d+[-+][\w.+-]{1,160}|[\w.-]+\/[\w./-]+@[0-9a-f]{40}|#[0-9a-f]{3,8}|urn:uuid:[\w-]{36}|[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){0,5}\.[a-z]{2,10}|\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:?\d\d)?)$/i;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Ime tik pred nizom: odtis vsebine ali razlicice in stevilka necesa, ne skrivnost. */
const PRED_ODTISOM = /(?:sha\d*|md5|commit|rev|revision|checksum|digest|integrity|githead|fingerprint|hash|odtis)[\w-]{0,20}["']?[ \t]{0,4}[:=][ \t]{0,4}["']?$|\bcommit |\.\w{1,5}["'][ \t]{0,4}[:=][ \t]{0,4}["']?$/i;
const PRED_UUID = /(?:id|uuid|guid)["']?[ \t]{0,4}[:=][ \t]{0,4}["']?$/i;
/** Kratice iz imen polj, paketov in arhitektur, ki bi jih stevke in redki pari sicer izdali za nakljucne. */
const TEHNICNA = /pwd|psk|jwt|smtp|mqtt|xml|json|html|https?|css|dtmf|sqlite|(?:x|arm|ppc|powerpc|riscv|wasm|win|amd|int|float|base|sha|aes|utf|crc|xxhash)_?(?:16|32|64|86|128|256|384|512)|rfc\d{4}|pkcs\d{1,2}|asn1|secp\d{3}[kr]1|pbkdf2|poly1305|aws4/gi;
const jeStevka = (z: string) => z >= "0" && z <= "9";
/** Koliko sosednjih znakov kosa se ne prilega besedi ali stevilu: prehod med crko in stevko 1, redek par crk 1, nova beseda v camelCase 0,5. */
function prelomov(kos: string): number {
  let n = 0;
  for (let i = 1; i < kos.length; i++) {
    const [a, b] = [kos[i - 1]!, kos[i]!];
    if (jeStevka(a) !== jeStevka(b)) n++;
    else if (/[a-z][A-Z]/.test(a + b)) n += 0.5;
    else if (a !== b && REDKI.has((a + b).toLowerCase())) n++;
  }
  return n;
}
/**
 * Niz brez presledka, ki ga ni mogoce razstaviti na besede in stevila. Meje so izmerjene (AGENTS.md, »Lina v Zedu«): 38.922 razlicnih zetonov
 * iz pravih nastavitev in nakljucni nizi sedmih vrst.
 */
export function jeNakljucen(niz: string): boolean {
  // pri »ime=vrednost« in »?a=1&b=2« se ime in vrednost ne sestejeta
  return niz.length >= 8 && !ODTIS.test(niz) && niz.split(/(?<=(?:^|[&?;])[\w.-]{1,80})=|[&?;](?=[\w.-]{1,80}=)/).some(jeNakljucenDel);
}
function jeNakljucenDel(niz: string): boolean {
  if (niz.length < 8 || ODTIS.test(niz) || (/^[-.,\dMLHVCSQTAZ]+$/i.test(niz) && !/[a-z]{2}/i.test(niz.replace(/z/gi, "")))) return false;
  // ubezni zapisi znakov in mesta za vrednost niso del niza, tehnicna kratica je beseda
  for (const odsek of niz.replace(TEHNICNA, "-").replace(/%[0-9a-f]{2}|\\u[0-9a-f]{4}|\\[nrt]|%\d{0,2}\$?[sd]/gi, "/").split(/[/\\]/)) {
    let vseh = 0;
    let parov = 0;
    let slabih = 0;
    for (const { 0: kos, 1: znaki } of odsek.matchAll(/(?<![!$%^&*#~?@=+])([!$%^&*#~?@=+]*)[\p{L}\p{N}]+/gu)) {
      const k = kos.slice(znaki!.length);
      if (znaki && vseh) { slabih++; parov++; vseh += znaki.length - 1; }
      vseh += k.length;
      if (/^(?:\p{N}+|\p{L}{1,5})$/u.test(k)) continue;
      if (/^[0-9a-f]{16,}$/i.test(k) && /[a-f]/i.test(k)) return true;
      const n = prelomov(k);
      if (k.length >= 8 && n >= (/\d/.test(k) ? 3 : 4) && n * (k.length < 24 ? 4 : 5) >= k.length - 1) return true;
      slabih += n;
      parov += k.length - 1;
    }
    if (vseh >= 8 && slabih >= (/[!$%^*~]/.test(odsek) ? 3 : 4) && slabih >= 0.3 * parov) return true;
  }
  return false;
}
/** V naslovu ostane streznik, pri »ime=vrednost« ime. */
function pometi(niz: string, pred: string): string {
  if (!jeNakljucen(niz) || (/^[0-9a-f]{32,128}$/i.test(niz) && PRED_ODTISOM.test(pred)) || (UUID.test(niz) && PRED_UUID.test(pred))) return niz;
  const glava = /^(?:[a-z][a-z0-9+.-]{0,30}:\/\/[^/?#@]{1,255}\/|[\w.-]{1,80}=)/i.exec(niz)?.[0] ?? "";
  return jeNakljucen(glava) ? ZNAK : glava + ZNAK;
}
/** Niz v narekovajih brez presledka je ena vrednost, prav tako vse do presledka za locilom; drugod ga locijo oklepaji, vejice in narekovaji. */
const NIZ = /(?<=")[^"\\\s[\]]{8,}(?=")|(?<=')[^'\\\s[\]]{8,}(?=')|(?<=[:=] ?)[^\s"'`<>{}()[\]][^\s"'`<>[\]]{6,}[^\s"'`<>{}()[\],;]|[^\s"'`<>{}()[\],;]{8,}/g;

// ---- ime ----

const besede = (ime: string): string[] => ime.slice(-200).replace(/([\p{Ll}\p{N}])(?=\p{Lu})|(\p{Lu})(?=\p{Lu}\p{Ll})/gu, "$1$2 ").toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
const SKRIVNA = /geslo|gesla|password|passwd|passphrase|passcode|secret(?!ar)|credential|skrivnost|(?:token|pass|pwd|psk|[zž]eton)s?i?$|^(?:salt|auth|creds?|mnemonic)$|(?:api|app|jwt|private|access|auth|master|encryption|signing|session|license)keys?$/;
/** Cele besede, ki se samo koncajo na »pass«. */
const NI_SKRIVNA = /^(?:(?:en)?compass|bypass|trespass|surpass|(?:over|under|low|high|band|all|multi|single|one|two)pass)$/;
const KLJUC = /^(?:key|klju[cč])$/;
/** V mnozini so »keys« najpogosteje imena polj (eslint »no-reserved-keys«), zato mora beseda pred njimi povedati, da gre za skrivnosti. */
const KLJUCI = /^(?:keys|klju[cč]i)$/;
const PRED_KLJUCEM = /^(?:api|jwt|private|access|master|encryption|signing|session|license)$/;
/** »*_key« je skrivnost, razen ce beseda pred njim pove, da gre za kljuc podatkov ali tipko. */
const KLJUC_PODATKOV = /^(?:primary|foreign|sort|partition|cache|storage|public|publishable|i18n|translation|row|hot|shortcut|object|map|route|unique|index|lookup|group|item|event|field|column|tab|menu|registry|restore|config)$/;
/** Zadnja beseda imena, ki pove podatek O skrivnosti: vrednost presodi jeNakljucen kot pri vsakem drugem imenu. */
const NEDOLZNA = /^(?:ur[li]|endpoint|host|hostname|server|port|path|pot|file|filename|datoteka|dir|name|names|ime|ids?|type|vrsta|kind|format|length|dolzina|min|max|size|limits?|count|ttl|timeout|expiry|expires?|expiration|lifetime|age|days|hours|minutes|seconds|ms|interval|rotation|policy|enabled|required|optional|external|algorithms?|alg|methods?|mode|provider|store|manager|backend|header|prefix|suffix|field|label|placeholder|hint|title|description|opis|text|besedilo|message|error|version|usage|rounds|cost|issuer|audience|scopes?|env|ref|location|source|encoding|column|pattern|regex|user|username|uporabnik|login|email|account|owner|role|region)$/;
/** Mnozica skrivnosti: skrivna je vrednost pod vsakim imenom v njej. */
const MNOZICA = /^(?:[^/@]*[^\p{L}/@])?(?:passwords|tokens|secrets|gesla|skrivnosti|[zž]etoni|(?:api|access|private)[_-]?keys|stringdata)$/iu;
const KOLICINA = /(?:^|[^\p{L}])(?:max|min|limit|count|num|total|budget|window|per|rate)(?![\p{Ll}])|tokens$/iu;
const nedolzna = (ime: string) => NEDOLZNA.test(besede(ime).at(-1) ?? "");
/** Seznam ali vecvrsticna vrednost vprasa za isto ime veckrat zapored. */
let zadnjeIme = { ime: "", skrivno: false };
export function jeSkrivnoIme(ime: string): boolean {
  if (ime !== zadnjeIme.ime) zadnjeIme = { ime, skrivno: skrivnoPoBesedah(besede(ime)) };
  return zadnjeIme.skrivno;
}
function skrivnoPoBesedah(b: string[]): boolean {
  if (!b.length || NEDOLZNA.test(b.at(-1)!)) return false;
  return b.some((x) => SKRIVNA.test(x) && !NI_SKRIVNA.test(x)) || b.some((x, i) => i > 0 && (KLJUC.test(x) ? !KLJUC_PODATKOV.test(b[i - 1]!) : KLJUCI.test(x) && PRED_KLJUCEM.test(b[i - 1]!)));
}

// ---- zaprti seznam: kaj pod skrivnim imenom ostane vidno ----

/** Prazno, ena crka, zvezdice in pike, prazen predmet, stikalo, nacin prijave. */
const STIKALO = /^(?:[^\p{L}\p{N}]{0,3}|.|[.…*•/-]+|(?:\.{3}|[[{(])[\s[\]{}(),;"'.…]*|true|false|null|nil|none|undefined|yes|no|on|off|read|write|include|omit|same-origin|inherit|latest|next|string|number|boolean|auto|basic|bearer|digest|ntlm|oauth2?|jwt|required|optional|enabled|disabled|always|never|default)$/iu;
/** Razlicica paketa ali njen razpon; golo stevilo samo s predznakom razpona. */
const RAZLICICA = /^(?:(?:[\^~<>=v]{1,3} ?\d{1,4}|\d{1,4}(?=\.))(?:\.(?:\d{1,6}|[x*])){0,3}(?:-[a-z]{1,10}[.\d]{0,12})?(?: ?\|\| ?| - | |$)){1,6}$/i;
const PREDPONA_PAKETA = /^(?:workspace|npm|file|link|portal|patch|catalog|github):[^\s?]*$/;
const KONCNICA = /\.(?:pem|key|crt|cer|p12|pfx|jks|keystore|gpg|asc|pub|json|ya?ml|toml|env|ini|txt|conf|[mc]?[jt]s|py|sh)$/i;
const jePot = (v: string) => !/[\s:?=]/.test(v.replace(/^[A-Za-z]:(?=[\\/])/, "")) && !jeNakljucen(v) && (KONCNICA.test(v) || (/^(?:\.{0,2}|~|[A-Za-z]:)[\\/]/.test(v) && /[\p{L}\p{N}][\\/][\p{L}\p{N}.]/u.test(v)));
const jeNaslov = (v: string) => /^[a-z][a-z0-9+.-]{0,30}:\/\/[^\s@?#]+$/i.test(v) && !jeNakljucen(v);
/** Ime skrivnosti (Kubernetes, Docker): vec besed z vezajem, ena od njih pove, da gre za skrivnost; samo pod imenom »secret« ali »secrets«. */
const jeImeSkrivnosti = (v: string, ime: string) => /^(?:existing|pull|image|ref|secrets?|\s)+$/.test(besede(ime).join(" ")) && /^\p{L}+(?:[-_.]\p{L}+)+$/u.test(v) && besede(v).some((b) => SKRIVNA.test(b) || KLJUC.test(b) || /^(?:tls|cert|potrdila?)$/.test(b));
const jeBesedilo = (v: string) => !v.split(/\s+/).some((b) => jeNakljucen(b) || /[^\p{L}\p{N}][^\p{L}\p{N}\s]{2}|\p{L}\p{N}|\p{N}\p{L}/u.test(b));
/** Napis obrazca: vec besed, ki same omenijo geslo ali zeton, pod sestavljenim imenom (resetPassword). Golo ime ali ime baze ga nima. */
const jeNapis = (v: string, ime: string) => /^\p{Lu}[^\s]*(?: [^\s]+)+$/u.test(v) && jeBesedilo(v) && besede(v).some((b) => SKRIVNA.test(b)) && IME_NAPISA.test(besede(ime).join(" "));
function jeStevilo(v: string, ime: string): boolean {
  const m = /^[-+]?(\d+(?:[._]\d+)*)\s?(?:ms|s|m|h|d|px|%|[KMG]i?B?)?$/i.exec(v);
  return !!m && (m[1]!.length < 3 || KOLICINA.test(ime));
}
function jeVarna(v: string, ime: string): boolean {
  return ZE_ZAKRITO.test(v) || STIKALO.test(v) || jeStevilo(v, ime) || RAZLICICA.test(v) || PREDPONA_PAKETA.test(v) || jeSklic(v)
    || jePot(v) || jeNaslov(v) || jeImeSkrivnosti(v, ime) || jeNapis(v, ime);
}

// ---- kje je vrednost ----

/** Kljuc pred locilom: v narekovajih ali do 4 besede; dvopicje brez presledka loci samo kljuc v narekovajih ali predmet. */
const KLJUC_VRSTICE = /(?:(?:export|set)[ \t]+)?(?:"((?:[^"\\\n]|\\.){0,200})"|'((?:[^'\\\n]|\\.){0,200})'|([^\s"'#,;{}[\]=:&*!|>`]|:(?=[^\s"'[{]))((?:[^\s"'=:,;{}[\]#]|:(?=[^\s"'[{=])|[ \t]+(?=[^\s"'=:,;{}[\]#])){0,100}))\s*(?:=>|:=|\+?=|:(?=[\s"'[{]|$)|(?<=["']\s{0,9}):)/y;
/** Stikalo ali del niza: »Password=x;«, »--token=x«, »?token=x«, »geslo:x«. */
const PAR_V_NIZU = /(?<![\w.$-])(-{0,2}[A-Za-z_][\w.$-]{0,60}(?: [A-Za-z]\w{0,20})?)([=:])(?=[^\s=:])/g;
const LOCNICA_PARA = /[;,&\s]\s{0,9}["']?[A-Za-z_][\w.-]{0,80}["']?[ \t]{0,4}=/g;
/** Vrednost brez narekovajev v predmetu ali seznamu; predloga {{x}} in ${x} je njen del. */
const VREDNOST_V_OKLEPAJU = /(?:\$?\{\{?[^{}\n]*\}\}?|[^,\]}\n])[^,\]}\n]*/y;
const V_NAREKOVAJIH = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\n]|'')*'/y;
/** Kljuci, pod katerimi je v bloku YAML skripta ali proza, ne vrinjena nastavitvena datoteka. */
const NI_NASTAVITEV = /^(?:run|scripts?|commands?|cmd|args|entrypoint|description|opis|text|besedilo|message|body|notes?|summary|readme)$/;
/** Sklic v YAML: »*sidro« in oznaka, ki vrednost samo pokaze (CloudFormation, Home Assistant); druga oznaka vrednosti ne skrije pred pregledom. */
const SKLIC_YAML = /!(?:Ref|Sub|GetAtt|ImportValue|secret|env|env_var|reference|include)[ \t]|\*[A-Za-z_][\w-]*(?=[\s,\]}]|$)/iy;
/** Ukaz nastavitve brez locila (redis.conf »requirepass x«). */
const UKAZ_NASTAVITVE = /([A-Za-z][\w.-]{1,60})[ \t]+(?=[^\s=:])/y;

type Okvir = Omit<Vnos, "od" | "do"> & { otroci: number; stolpec: number; oklepaj: boolean; seznam: boolean; polna: boolean; zamik: number };
/** Kljuci in oklepaji, v katerih je trenutno mesto; odprtih = stevilo oklepajev, polna = kljuc vrednost ze ima, zamik = zamik njegove vrstice. */
type Sklad = { okviri: Okvir[]; odprtih: number };
const PRAZEN: Okvir = { ime: "", nad: "", vSeznamu: false, posoda: 0, otroci: 0, stolpec: 0, oklepaj: false, seznam: false, polna: false, zamik: 0 };
const noviSklad = (razdelek?: Okvir): Sklad => ({ okviri: [{ ...PRAZEN, stolpec: -1, oklepaj: true }, ...(razdelek ? [razdelek] : [])], odprtih: 0 });

/** YAML, JSON, TOML, ini, .env v enem prehodu; kar ni kljuc, pripada zadnjemu kljucu nad njim. V JSON prelom vrstice nic ne pomeni. */
function vnosiVrstic(b: string, yaml: boolean, json: boolean): Vnos[] {
  const vnosi: Vnos[] = [];
  let posod = 0;
  let glavni = noviSklad();
  const komentarji = noviSklad();
  let blok: { okvir: Okvir; stolpec: number; konec: string } | null = null;
  /** Zamik znaka »#« pred zadnjim zakomentiranim kljucem, dokler ne pride prava nastavitev. */
  let zamikKomentarja = -1;
  /** Narekovaj vrednosti, ki se v svoji vrstici ni zaprl. */
  let odprt = "";
  const dodaj = (o: Okvir, od: number, konec: number) => { o.polna = true; if (konec > od) vnosi.push({ ime: o.ime, nad: o.nad, vSeznamu: o.vSeznamu, posoda: o.posoda, od, do: konec }); };
  for (let z = 0, k = 0; z < b.length; z = k + 1) {
    k = json ? b.length : b.indexOf("\n", z);
    if (k < 0) k = b.length;
    let p = z;
    while (p < k && /\s/.test(b[p]!)) p++;
    if (p === k) continue;
    const prvi = p;
    if (blok && (blok.konec || p - z > blok.stolpec)) {
      const zadnja: number = blok.konec ? b.slice(p, k).indexOf(blok.konec) : -1;
      dodaj(blok.okvir, p, zadnja < 0 ? k : p + zadnja);
      if (zadnja >= 0) blok = null;
      continue;
    }
    blok = null;
    const razdelek = b[p] !== "[" || yaml || json || glavni.odprtih ? null : /^\[{1,2}[ \t]*["']?([^\]"'\n]{1,200})["']?[ \t]*\]{1,2}[ \t]*(?:[#;][^\n]*)?\r?$/.exec(b.slice(p, k));
    if (razdelek) {
      glavni = noviSklad({ ...PRAZEN, ime: razdelek[1]!, otroci: ++posod });
      continue;
    }
    let s = glavni;
    let crtica = -1;
    let kljucVVrstici = false;
    /** Mesto prvega » #« od p naprej; isce se enkrat na vrstico. */
    let komentar = -1;
    /** Pravkar prebran kljuc caka na vrednost. */
    let caka = false;
    const vrh = () => s.okviri.at(-1)!;
    // brez YAML zamik nic ne pomeni: vsi kljuci so na isti ravni pod razdelkom
    const stolpec = () => (yaml ? p - z : 1);
    const zapriKljuce = (od: number) => { while (!vrh().oklepaj && (s.odprtih > 0 || vrh().stolpec >= od)) s.okviri.pop(); };
    while (p < k) {
      const c = b[p]!;
      if (/\s/.test(c)) {
        if (c === "\n" && s === komentarji) s = glavni;
        p++;
        continue;
      }
      // »#« tik za kljucem in brez presledka je lahko zacetek gesla, ne komentar
      if ((c === "#" && (!caka || /\s/.test(b[p + 1] ?? " "))) || (c === ";" && p === prvi) || (c === "/" && b[p + 1] === "/")) {
        s = komentarji;
        caka = false;
        while (p < k && /[#;/!\t ]/.test(b[p]!)) p++;
        continue;
      }
      if ((c === "/" && b[p + 1] === "*") || (c === "*" && b[p + 1] === "/")) { p += 2; continue; }
      if (c === "," || (c === ";" && !caka)) {
        if (s.odprtih) zapriKljuce(0);
        p++;
        continue;
      }
      if (yaml && (c === "-" || c === "?") && /\s/.test(b[p + 1] ?? " ")) {
        crtica = stolpec();
        zapriKljuce(crtica + 1);
        vrh().otroci = ++posod;
        vrh().seznam = true;
        caka = false;
        p++;
        continue;
      }
      if (yaml && (c === "&" || c === "!" || c === "*")) {
        SKLIC_YAML.lastIndex = p;
        if (SKLIC_YAML.test(b)) break;
        // oznaka brez vrednosti ni oznaka, ampak napacno zapisano geslo (»password: !Zelena«)
        if (c === "!" && caka && /^!\p{L}\S*\s*$/u.test(b.slice(p, k))) { dodaj(vrh(), p, k); break; }
        while (p < k && !/[\s,\]}]/.test(b[p]!)) p++;
        continue;
      }
      KLJUC_VRSTICE.lastIndex = p;
      UKAZ_NASTAVITVE.lastIndex = p;
      let m = caka ? null : KLJUC_VRSTICE.exec(b);
      let ime = m ? (m[1] ?? m[2] ?? m[3]! + m[4]!) : "";
      if (!m && !yaml && !json && p === prvi && (m = UKAZ_NASTAVITVE.exec(b)) && !jeSkrivnoIme((ime = m[1]!))) m = null;
      if (m) {
        // stavek v komentarju (»nastavi token: glej ...«) ni zakomentirana nastavitev
        if (s === komentarji && m[3] && /\s/.test(ime)) { while (p < k && b[p] !== "\n") p++; continue; }
        const st = stolpec();
        zamikKomentarja = s === komentarji ? prvi - z : -1;
        zapriKljuce(st);
        const nad = vrh();
        s.okviri.push({ ...PRAZEN, ime, nad: nad.ime, vSeznamu: nad.seznam, posoda: nad.otroci, otroci: ++posod, stolpec: st, zamik: prvi - z });
        caka = kljucVVrstici = true;
        p += m[0].length;
        continue;
      }
      // vrstica brez kljuca nadaljuje vrednost samo, ce je globlje, za »\\« ali v odprtem narekovaju
      if (p === prvi && !json && !s.odprtih && vrh().polna && (yaml || !(prvi - z > vrh().zamik || odprt || /\\\r?\n$/.test(b.slice(Math.max(0, z - 3), z))))) zapriKljuce(stolpec());
      if (p === prvi && odprt && b.slice(p, k).includes(odprt)) odprt = "";
      const o = vrh();
      // proza ob nastavitvi ali za zakomentirano nastavitvijo ni njena vrednost; globlje zamaknjena vrstica pod zakomentiranim kljucem YAML je
      if (s === komentarji && !caka && crtica < 0 && !s.odprtih && (!/[#;/<]/.test(b[prvi]!) || !(yaml && prvi - z === zamikKomentarja && stolpec() > o.stolpec) && (o.polna || /^[^\s"']+[ \t]+\S/.test(b.slice(p, Math.min(k, p + 400)))))) { while (p < k && b[p] !== "\n") p++; continue; }
      caka = false;
      const oznaka = c === "[" ? /^\[(?:zakrito|KLJUC|GESLO)\]/.exec(b.slice(p, p + 9)) : null;
      if (oznaka) { p += oznaka[0].length; continue; }
      if (c === "[" || (c === "{" && b[p + 1] !== "{")) {
        s.okviri.push({ ...o, otroci: ++posod, oklepaj: true, seznam: c === "[" || (o.oklepaj && o.seznam) });
        s.odprtih++;
        p++;
        continue;
      }
      if (c === "}" || c === "]") {
        if (s.odprtih) { zapriKljuce(0); s.okviri.pop(); s.odprtih--; }
        p++;
        continue;
      }
      const trojni = json ? undefined : /^(?:"""|''')/.exec(b.slice(p, p + 3))?.[0];
      if (trojni) {
        const zadnja = b.slice(p + 3, k).indexOf(trojni);
        dodaj(o, p + 3, zadnja < 0 ? k : p + 3 + zadnja);
        if (zadnja < 0) { blok = { okvir: o, stolpec: 0, konec: trojni }; break; }
        p += 6 + zadnja;
        continue;
      }
      V_NAREKOVAJIH.lastIndex = p;
      if ((c === '"' || c === "'") && V_NAREKOVAJIH.test(b) && /[\s,;:\]})]|^$/.test(b.slice(V_NAREKOVAJIH.lastIndex, V_NAREKOVAJIH.lastIndex + 1))) {
        dodaj(o, p + 1, V_NAREKOVAJIH.lastIndex - 1);
        p = V_NAREKOVAJIH.lastIndex;
        continue;
      }
      let rep: string;
      if (json || s.odprtih) {
        VREDNOST_V_OKLEPAJU.lastIndex = p;
        rep = VREDNOST_V_OKLEPAJU.exec(b)![0];
      } else {
        rep = b.slice(p, k);
        if ((c === '"' || c === "'") && !rep.includes(c, 1)) odprt = c;
        if (yaml && /^[|>][+\d-]{0,2}(?:\s+#[^\n]*)?\s*$/.test(rep)) {
          // vrinjena nastavitvena datoteka (ConfigMap) se bere naprej kot nastavitve, skripta in proza ne
          if (skrivno(o) || NI_NASTAVITEV.test(besede(o.ime).at(-1) ?? "")) blok = { okvir: o, stolpec: kljucVVrstici ? o.stolpec : Math.max(crtica, o.stolpec), konec: "" };
          break;
        }
        if (komentar < p) komentar = p + (rep.search(/\s#/) + 1 || Infinity) - 1;
        if (komentar < k) rep = b.slice(p, komentar);
        LOCNICA_PARA.lastIndex = 0;
        const par = yaml ? null : LOCNICA_PARA.exec(rep);
        if (par) rep = rep.slice(0, par.index);
      }
      dodaj(o, p, p + rep.trimEnd().length);
      p += Math.max(rep.length, 1);
    }
  }
  return vnosi;
}

/** XML: atributi in besedilo oznake; ime besedila je atribut name ali key, sicer ime oznake. */
function vnosiXml(b: string): Vnos[] {
  const vnosi: Vnos[] = [];
  const sklad: Array<{ oznaka: string; ime: string; id: number }> = [{ oznaka: "", ime: "", id: 0 }];
  const IME = /[\w:.-]+/y;
  const ATRIBUT = /\s+([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  let oznak = 0;
  for (let p = b.indexOf("<"); p >= 0; p = b.indexOf("<", p)) {
    p++;
    if (b.startsWith("![CDATA[", p)) {
      const k = b.indexOf("]]>", p);
      const o = sklad.at(-1)!;
      if (k < 0) break;
      vnosi.push({ ime: o.ime, nad: sklad.at(-2)?.ime ?? "", vSeznamu: false, posoda: sklad.at(-2)?.id ?? 0, od: p + 8, do: k });
      p = k;
      continue;
    }
    const zapira = b[p] === "/";
    IME.lastIndex = zapira ? p + 1 : p;
    const oznaka = IME.exec(b)?.[0];
    if (!oznaka) continue;
    p = IME.lastIndex;
    if (zapira) { if (sklad.length > 1 && sklad.at(-1)!.oznaka === oznaka) sklad.pop(); }
    else {
      const id = ++oznak;
      let ime = oznaka.replace(/^[\w.-]+:/, "");
      for (ATRIBUT.lastIndex = p; ; ) {
        const a = ATRIBUT.exec(b);
        if (!a) break;
        p = ATRIBUT.lastIndex;
        const v = a[2] ?? a[3]!;
        // predpona imenskega prostora (android:name) imena ne spremeni
        const imeAtributa = a[1]!.replace(/^[\w.-]+:/, "");
        if (/^(?:name|key)$/i.test(imeAtributa)) ime = v;
        vnosi.push({ ime: imeAtributa, nad: oznaka, vSeznamu: false, posoda: id, od: p - 1 - v.length, do: p - 1 });
      }
      const k = b.indexOf(">", p);
      if (k < 0) break;
      if (b[k - 1] !== "/") sklad.push({ oznaka, ime, id });
      p = k;
    }
    const zacetek = b.indexOf(">", p) + 1;
    const naslednja = b.indexOf("<", zacetek);
    if (!zacetek || naslednja < 0) continue;
    const besedilo = b.slice(zacetek, naslednja);
    const o = sklad.at(-1)!;
    if (besedilo.trim()) vnosi.push({ ime: o.ime, nad: sklad.at(-2)?.ime ?? "", vSeznamu: false, posoda: sklad.at(-2)?.id ?? 0, od: zacetek + besedilo.search(/\S/), do: zacetek + besedilo.trimEnd().length });
    p = naslednja;
  }
  return vnosi;
}

// ---- odlocitev ----

const VREDNOST_PARA = /^(?:value|val|vrednost|default|string|data)$/i;
/** Predmet v seznamu »secrets« (Docker: source, target, mode) skrivnost samo opisuje. */
const skrivno = (v: Pick<Vnos, "ime" | "nad" | "vSeznamu">) => jeSkrivnoIme(v.ime) || (MNOZICA.test(v.nad) && (v.vSeznamu && /(?:secrets|skrivnosti)$/i.test(v.nad) ? VREDNOST_PARA.test(v.ime) : !nedolzna(v.ime)));
/** »Jwt: { Key: x }« (.NET): golo ime »key« dobi pomen od besede tik nad njim. */
const goliKljuc = (v: Pick<Vnos, "ime" | "nad">) => KLJUC.test(v.ime.toLowerCase()) && PRED_KLJUCEM.test(besede(v.nad).at(-1) ?? "");
const IME_PARA = /^(?:name|key|ime|variable|parameter|parametername)$/i;

/** Datoteke z besedili vmesnika: »password: Geslo« je napis, ce je vrednost navadno besedilo. */
const JEZIKOVNA = /(?:^|[/\\])(?:_?locales?|i18n|lang(?:uages?)?|jeziki|translations?|prevodi|values(?:-[\w-]+)?)[/\\]/i;

/** Zakrije skrivnosti v nastavitveni datoteki; stevilo vrstic ostane. delna = izsek, kjer je ime vrednosti lahko zunaj njega. */
export function zakrijNastavitve(b: string, ime: string, delna = false): string {
  const xml = /\.(?:xml|plist|config)$/i.test(ime) && /^\s*</.test(b);
  const vnosi = xml ? vnosiXml(b) : vnosiVrstic(b, /\.ya?ml$/i.test(ime), /\.json[c5]?$/i.test(ime));
  const skrivnostK8s = /^kind:[ \t]*["']?Secret\b/m.test(b);
  const jezikovna = JEZIKOVNA.test(ime);
  let izid = "";
  let kje = 0;
  /** Zadnje ime para v isti posodi; naslednje se poisce naprej (»value« pred »name«). */
  const prejsnje = new Map<number, string>();
  const naslednje = new Map<number, string>();
  const imePara = new Array<string | undefined>(vnosi.length);
  for (let i = vnosi.length - 1; i >= 0; i--) {
    const v = vnosi[i]!;
    if (IME_PARA.test(v.ime)) naslednje.set(v.posoda, b.slice(v.od, v.do));
    else imePara[i] = naslednje.get(v.posoda);
  }
  const vrednostImena = new Set(vnosi.filter((v) => IME_PARA.test(v.ime)));
  vnosi.forEach((v, i) => {
    if (v.od < kje) return;
    const s = b.slice(v.od, v.do);
    const goli = goliKljuc(v);
    if (vrednostImena.has(v)) { prejsnje.set(v.posoda, s); if (!goli) return; }
    const jeVrednostPara = VREDNOST_PARA.test(v.ime);
    const par = jeVrednostPara ? prejsnje.get(v.posoda) ?? imePara[i] : undefined;
    const kljuc = par ?? (jeVrednostPara && v.nad ? v.nad : v.ime);
    const skrito = goli || jeSkrivnoIme(kljuc) || skrivno(v) || (skrivnostK8s && /^(?:data|stringData)$/.test(v.nad)) || (delna && jeVrednostPara && !par && !v.nad);
    let novo = s;
    if (skrito && !(jezikovna && jeBesedilo(s))) novo = jeVarna(s, kljuc) ? s : s.replace(/\S(?:[^\n]*\S)?/g, ZNAK);
    else if (!skrito) novo = zakrijPare(s);
    if (novo === s) return;
    izid += b.slice(kje, v.od) + novo;
    kje = v.do;
  });
  izid += b.slice(kje);
  return izid.replace(NIZ, (niz, mesto: number) => pometi(niz, izid.slice(Math.max(0, mesto - 40), mesto)));
}

/** »Server=a;Password=b;« in »--token=x« v nizu: vrednost sega do naslednjega locila para. */
function zakrijPare(s: string): string {
  if (!/[=:]/.test(s)) return s;
  let izid = "";
  let kje = 0;
  const locilo = s.includes(";") ? /[;"'\n]/g : /[\s&"',]/g;
  for (const m of s.matchAll(PAR_V_NIZU)) {
    const od = m.index + m[0].length;
    if (m.index < kje || !jeSkrivnoIme(m[1]!)) continue;
    locilo.lastIndex = od;
    const konec = locilo.exec(s)?.index ?? s.length;
    if (jeVarna(s.slice(od, konec), m[1]!)) continue;
    izid += s.slice(kje, od) + ZNAK;
    kje = konec;
  }
  return izid + s.slice(kje);
}

// ---- ukazi lupine v katerikoli datoteki ----

/** Vrednost v ukazu, ki je sklic ali prazna. */
const NI_DOBESEDNO = (v: string) => !v || jeSklic(v) || /^[<{[*.…•]/.test(v);
/**
 * Stikalo pove, da je vrednost geslo, ceprav ob njej ni imena. Vzorec velja samo za ukazom v isti (tudi z »\\« nadaljevani) vrstici:
 * »-p« je pri docker vrata, »-u« pri sudo uporabnik.
 */
const V_UKAZU = `(?:(?<=")[^"\\n]+(?=")|(?<=')[^'\\n]+(?=')|[^\\s"'\`,-][^\\s"'\`]*)`;
const UKAZI: Array<[RegExp, RegExp]> = [
  [/\b(?:curl|wget|https?|xh)[\s"']/g, /((?:[\s"'`,[(]-(?:u|U|-user|-proxy-user)(?:["']?[\s,=]+)?["']?)[^\s:"'`,=-][^\s:"'`,]{0,200}:)((?<=[\s=,[(]"[^"\n]{1,240})[^"\n]+(?=")|(?<=[\s=,[(u]'[^'\n]{1,240})[^'\n]+(?=')|[^\s"'`]+)/g],
  [/\b(?:mysql|mariadb)(?:dump|admin|import|check|show|-\w{1,20})?[\s"']/g, new RegExp(`([\\s"'\`,[(]-p["']?)(${V_UKAZU})`, "g")],
  [/\b(?:sshpass|(?:docker|podman|buildah|skopeo|oras|crane)\s+login|helm\s+registry\s+login|mongo(?:sh|dump|restore)?)\s/g, new RegExp(`([\\s"'\`,[(]-p[\\s"',]{0,4})(${V_UKAZU})`, "g")],
  [/\bredis-cli[\s"']/g, new RegExp(`([\\s"'\`,[(]-a[\\s"',]{1,4})(${V_UKAZU})`, "g")],
];
const NETRC = /(\b(?:machine\s{1,20}[^\s"']{1,255}|default)\s{1,20}(?:(?:login|account)\s{1,20}\S{1,255}\s{1,20}){0,2}password\s{1,20})([^\s"'`]+)/g;
/** `GESLO=$(echo geslo)`, tudi z obrnjenima narekovajema in s cevjo; ime mora biti skrivno. */
const ODMEV = /(?<![\w.-])([A-Za-z_][\w.-]{0,80})(=["']?(?:\$\(|`)\s{0,9}(?:echo|printf)\s{1,9}(?:-[a-zA-Z]{1,4}\s{1,9}){0,3})([^\s)|`][^)|`\n]*)/g;
const V_CEV = /(\b(?:echo|printf)\s{1,9}(?:-[a-zA-Z]{1,4}\s{1,9}){0,3})([^\s|;&][^|;&\n]{0,200}?)(\s{0,9}\|[^|\n]{0,200}(?:--password-stdin|\bsudo\s{1,9}-\w{0,5}S|\bchpasswd))/g;
/** `--token x`, `"--token", "x"`: ime stikala je skrivno in vrednost ni navadna beseda (»--token TOKEN« v navodilih) ali par (`--match-token LABEL=x`). */
const STIKALO_Z_VREDNOSTJO = /(?<=[\s"'`,[(])(--[a-z][\w-]{1,60})([ \t]{1,4}["']?|["'][ \t]{0,4},[ \t]{0,4}["'])(?![A-Za-z]+=[^=])([^\s"'`,-][^\s"'`]*)/gi;
/** Dockerfile: »ENV IME vrednost« (brez enacaja). */
const ENV_DOCKER = /^([ \t]*(?:ENV|ARG)[ \t]+)([A-Za-z_]\w{0,80})([ \t]+)(\S.*)$/gm;
/** .pgpass: streznik:vrata:baza:uporabnik:geslo. */
const PGPASS = /^([\w.*-]{1,255}:(?:\d{4,5}|\*):[^:\s]{1,63}:[^:\s]{1,63}:)(\S.*)$/gm;
/** Privzeta vrednost spremenljivke okolja v kodi: ime je lahko splosno (K), zato odloca vrednost. */
const PRIVZETO_OKOLJE = /((?:process\.env(?:\.\w{1,80}|\[[^\]\n]{1,80}\])\s{0,9}(?:\|\||\?\?)|(?:getenv|environ\.get)\(\s{0,9}["']\w{1,80}["']\s{0,9},)\s{0,9}["'`])([^"'`\s]{12,200})(?=["'`])/g;

export function zakrijUkaze(b: string): string {
  let izid = b
    .replace(ENV_DOCKER, (vse, glava: string, ime: string, vmes: string, v: string) => (NI_DOBESEDNO(v) || !jeSkrivnoIme(ime) || jeVarna(v, ime) ? vse : glava + ime + vmes + ZNAK))
    .replace(PGPASS, (vse, glava: string, v: string) => (NI_DOBESEDNO(v) ? vse : glava + ZNAK))
    .replace(PRIVZETO_OKOLJE, (vse, glava: string, v: string) => (jeNakljucen(v) ? glava + ZNAK : vse))
    .replace(NETRC, (vse, glava: string, v: string) => (NI_DOBESEDNO(v) ? vse : glava + ZNAK))
    .replace(ODMEV, (vse, ime: string, glava: string, v: string) => (!jeSkrivnoIme(ime) || /\$/.test(v) ? vse : ime + glava + ZNAK))
    .replace(V_CEV, (vse, glava: string, v: string, rep: string) => (/\$/.test(v) ? vse : glava + ZNAK + rep))
    .replace(STIKALO_Z_VREDNOSTJO, (vse, ime: string, vmes: string, v: string) => (NI_DOBESEDNO(v) || !jeSkrivnoIme(ime) || jeVarna(v, ime) || !/\d|[^\p{L}\p{N}_.-]/u.test(v) ? vse : ime + vmes + ZNAK));
  if (!UKAZI.some(([ukaz]) => (ukaz.lastIndex = 0, ukaz.test(izid)))) return izid;
  const vrstice = izid.split("\n");
  for (let i = 0; i < vrstice.length; i++) {
    const od = i;
    while (i + 1 < vrstice.length && /\\\r?$/.test(vrstice[i]!.slice(-2))) i++;
    let ukaz = vrstice.slice(od, i + 1).join("\n");
    for (const [ime, vzorec] of UKAZI) {
      ime.lastIndex = 0;
      if (!ime.test(ukaz)) continue;
      const zacetek = ime.lastIndex - 1;
      ukaz = ukaz.slice(0, zacetek) + ukaz.slice(zacetek).replace(vzorec, (vse, glava: string, v: string) => (NI_DOBESEDNO(v) || /^\d+:\d+$/.test(v) ? vse : glava + ZNAK));
    }
    ukaz.split("\n").forEach((v, j) => (vrstice[od + j] = v));
  }
  izid = vrstice.join("\n");
  return izid;
}
