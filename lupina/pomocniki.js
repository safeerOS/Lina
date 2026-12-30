const fs = require("fs");
const net = require("net");
const http = require("http");
// Pomocniki lupine (Linux in Windows), loceni od Electrona, da jih preizkus pozene z lazno platformo (src/lib/lina/lupina-windows.test.ts).
// Lupina ne more uvoziti src/lib/lina/platforma.server.ts (TypeScript v svezenju streznika), zato je ta datoteka edina izjema
// zaklepa platforma-ena.test.ts; vejitve po platformi v lupini so samo tu.
const crypto = require("crypto");
const { execFile } = require("child_process");
const path = require("path");

/** Enak appId kot build.appId v package.json: Windows z njim poveze obvestila z bliznjico, ki jo naredi namestitev NSIS. */
const APP_ID = "si.safeer.lina.lupina";

/**
 * Mapa podatkov Line. Windows: %LOCALAPPDATA%\Lina\podatki (pravilo Line in vzorec Safeer za Windows: lokalni profil, ne
 * gostujoci %APPDATA%, ki se v domeni prenasa med racunalniki). Linux ostane, kot je bil (userData/podatki), da namescena Lina
 * ne izgubi podatkov.
 */
function mapaPodatkov(platforma, env, userData) {
  if (platforma === "win32") {
    const lokalno = (env.LOCALAPPDATA || "").trim();
    if (lokalno && path.win32.isAbsolute(lokalno)) return path.win32.join(lokalno, "Lina", "podatki");
    return path.win32.join(userData, "podatki");
  }
  return path.posix.join(userData, "podatki");
}

/**
 * NALOGA-97a (zunanji pregled 2): streznik dobi samo DOVOLJENO okolje, ne celega process.env. Seznam = kar streznik bere
 * (grep process.env v src in server) in kar poda svojim otrokom (agenti, git, gh, tunel, Caddy; preizkus naloga-97a-lupina-okolje
 * preveri, da je nadmnozica njihovih seznamov). Ne gredo naprej: NODE_OPTIONS, NODE_TLS_REJECT_UNAUTHORIZED, LD_*, stikala
 * preizkusov (LINA_TEST_*, LINA_PODROBNI_POTEK, NODE_TEST_CONTEXT), neznani LINA_* in tuje skrivnosti. Windows imena niso
 * obcutljiva na velike crke (Path, SystemRoot, ComSpec), zato /i.
 */
const OKOLJE_STREZNIKA = new RegExp("^(" + [
  "PATH", "PATHEXT", "HOME", "USER", "USERNAME", "LOGNAME", "SHELL", "LANG", "LANGUAGE", "LC_[A-Z_]+", "TERM", "COLORTERM", "TZ",
  "TMPDIR", "TEMP", "TMP", "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_[A-Z_]+", "DBUS_SESSION_BUS_ADDRESS",
  "SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "COMSPEC", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA",
  "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES\\(X86\\)", "PROGRAMW6432",
  "HTTPS?_PROXY", "ALL_PROXY", "NO_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS", "(GH|GITHUB)_[A-Z_]+", "JAVA_HOME",
  // adb in emulator (zaslon-naprave.server.ts poda okolje adb): ANDROID_HOME, ANDROID_SDK_ROOT, ANDROID_USER_HOME, ADB_SERVER_PORT ...
  "ANDROID_[A-Z_]+", "ADB_[A-Z_]+",
  "TWILIO_AUTH_TOKEN", "(ANTHROPIC|OPENAI|GEMINI|GOOGLE|OPENROUTER|XAI)_API_KEY",
  "LINA_(LLM|AVTONOMIJA|KANAL_ROK_MS|KERNEL_TOKEN|KONTROLA_TISKA_PYTHON|OSEBNI_ROK_MS|STAVEK_MODEL)",
].join("|") + ")$", "i");

function okoljeStreznika(env) {
  return Object.fromEntries(Object.entries(env).filter(([k, v]) => typeof v === "string" && OKOLJE_STREZNIKA.test(k)));
}

/**
 * Ustavitev streznika. Windows: prosnja prek kanala IPC (streznik pospravi kot ob SIGTERM: OpenLine, tunel, RSDO), ker je tam
 * kill("SIGTERM") trd konec (TerminateProcess) - pospravljanje ne bi steklo in otroci bi ostali brez starsa. Linux: SIGTERM kot
 * doslej (deluje tudi med zagonom, preden je vticnik streznika prijavljen; prosnja IPC bi se takrat izgubila - pregled naloge 15).
 * Vrne, kako je bil streznik zaprosen: "ipc" ali "signal".
 */
function prosiZaKonec(otrok, platforma) {
  if (platforma === "win32" && otrok.connected) {
    try {
      otrok.send({ lina: "koncaj" });
      return "ipc";
    } catch {
      /* kanal se je ravno zaprl: signal */
    }
  }
  try {
    otrok.kill("SIGTERM");
  } catch {
    /* ze koncan */
  }
  return "signal";
}

/** Glava z zetonom lupine (isto ime kot GLAVA_LUPINE v src/lib/lina/lupina.server.ts). */
const GLAVA_LUPINE = "x-lina-lupina";

/**
 * Glave zahteve iz okna Line (naloga 9, V6): zeton lupine dobi SAMO lokalni streznik Line (isti izvor kot naslov); vsakemu drugemu
 * izvoru se glava odstrani, tudi ce bi jo nastavila stran. Brez gesla streznik po tem zetonu loci okno Line od drugih lokalnih procesov
 * (ne od zlonamernega procesa istega uporabnika: meja je geslo lastnika, naloga 11 N2).
 */
/** Naloga 82: isti izvor kot streznik Line (predpona niza ni dovolj: http://127.0.0.1:<vrata>@tuj.example/ je drug gostitelj). */
function istiIzvor(url, naslov) {
  if (typeof url !== "string" || !naslov) return false;
  try {
    return new URL(url).origin === naslov;
  } catch {
    return false;
  }
}

function glaveZaStreznik(url, naslov, zeton, glave) {
  const izid = {};
  for (const [k, v] of Object.entries(glave || {})) if (k.toLowerCase() !== GLAVA_LUPINE) izid[k] = v;
  let izvor = "";
  try {
    izvor = new URL(url).origin;
  } catch {
    /* neveljaven naslov: brez zetona */
  }
  if (zeton && naslov && izvor === naslov) izid[GLAVA_LUPINE] = zeton;
  return izid;
}

/**
 * Naloga 11 N6: ali je zahtevo sprozil glavni okvir okna Line z izvorom streznika (ne iframe, delavec, drugo okno ali webview v isti
 * seji). Samo takrat lupina doda zeton; ciljni naslov sam ni dovolj (vdelana tuja vsebina ali XSS bi zeton dobila).
 */
function izGlavnegaOkvirja(podrobnosti, okno, naslov) {
  // getterji unicenega okvirja (WebFrameMain) vrzejo; izjema v onBeforeSendHeaders bi zahtevo pustila viseti
  try {
    const wc = okno && !okno.isDestroyed() ? okno.webContents : null;
    const okvir = podrobnosti && podrobnosti.frame;
    if (!wc || !naslov || podrobnosti.webContentsId !== wc.id || !okvir || okvir.parent !== null) return false;
    return new URL(okvir.url).origin === naslov;
  } catch {
    return false;
  }
}

/**
 * Prisilni konec streznika (naloga 9, V10). Windows: kill() je TerminateProcess samo za streznik - OpenLine, tunel in RSDO bi ostali
 * brez starsa; zato taskkill /T /F po PID (celo drevo, vzorec tunel.server.ts). Linux: SIGKILL kot doslej.
 * Naloga 11 N7: samo, ce otrok se tece (tudi signalCode: otrok, ki ga je ubil signal, ima exitCode null, njegov PID pa je lahko ze
 * tuj); izid taskkill gre v dnevnik. Node drzi rocaj procesa do dogodka exit, zato Windows PID-a pred tem ne dodeli znova.
 */
function prisilniKonec(otrok, platforma, zazeni = execFile, dnevnik = (v) => console.error(v)) {
  if (!otrok || otrok.exitCode !== null) return;
  if (otrok.signalCode !== undefined && otrok.signalCode !== null) {
    // naloga 12 #8: na Windows je bil to TerminateProcess samo za streznik - drevesa po mrtvem PID-u ni mogoce koncati, zapis ostane
    if (platforma === "win32") dnevnik(`lina-lupina: streznik ${otrok.pid ?? "?"} koncan s ${otrok.signalCode}; OpenLine, tunel ali RSDO so morda ostali brez starsa (zasedena vrata ob naslednjem zagonu)`);
    return;
  }
  try {
    if (platforma === "win32" && otrok.pid) {
      const pid = otrok.pid;
      zazeni("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }, (napaka) =>
        dnevnik(`lina-lupina: taskkill ${pid}: ${napaka ? `napaka ${napaka.code ?? napaka.message}` : "uspeh"}`));
    } else otrok.kill("SIGKILL");
  } catch {
    /* ze koncan */
  }
}

/**
 * Caka, da streznik na vratih odgovori. ECC 0.2.45 R1: ce otrok medtem umre (ziv() je false), zavrne takoj - sicer je ponovni zagon
 * 30 s drzal ponovniZagonTece in pogoltnil naslednji poskus (streznik je ostal mrtev brez obvestila).
 */
function pocakajStreznik(vrata, rok = 30000, ziv = () => true) {
  const zacetek = Date.now();
  return new Promise((resolve, reject) => {
    const ponovi = () => {
      if (!ziv()) return reject(new Error("streznik se je koncal med zagonom"));
      if (Date.now() - zacetek > rok) return reject(new Error("streznik se ni zagnal"));
      setTimeout(poskus, 150);
    };
    const poskus = () => {
      const z = http.get({ host: "127.0.0.1", port: vrata, path: "/", timeout: 1000 }, (odg) => { odg.resume(); resolve(); });
      z.on("error", ponovi);
      z.on("timeout", () => { z.destroy(); });
    };
    poskus();
  });
}

/**
 * 0.2.44 Z3: sesutje streznika ne sme zapreti cele Line (telefon, Global Link in SIP so odvisni od lupine). Do NAJVEC sesutij v oknu
 * deset minut se streznik zazene znova z narascajocim zamikom; potem lastnik dobi obvestilo, lupina ostane v pladnju.
 */
function odlocitevPonovnegaZagona(sesutja, zdaj, najvec = 3, okno = 10 * 60_000) {
  const zadnja = sesutja.filter((t) => zdaj - t <= okno);
  if (zadnja.length > najvec) return { ponovi: false, zamikMs: 0 };
  return { ponovi: true, zamikMs: [2000, 5000, 15000][Math.min(zadnja.length, 3) - 1] ?? 15000 };
}

/** Skrivnosti iz vrstice stderr strezniku: Bearer/Basic zetoni, sk-/ghp_/xox kljuci, dolgi hex nizi in base64 podobni nizi. */
const NAJDALJSA_VRSTICA = 8192;
/** Odreze zadnjo nedokoncano besedo (kos kljuca na meji reza); linearno - regex /\S*$/ je na dolgem nizu brez presledkov kvadraten. */
function brezZadnjeBesede(s) {
  let i = s.length;
  while (i > 0 && !/\s/.test(s[i - 1])) i--;
  return s.slice(0, i);
}
const IMENA_SKRIVNOSTI = "password|passwd|geslo|passphrase|pwd|\\bpw|secret|token|zeton|api[_-]?key|apikey|[_-]key|\\bkey|\\bcookie|\\bauthorization|\\bauth|credentials?|sess(?:ion)?[_-]?id|[_-]pass\\b";
const LOCILO = "([\"']?\\s*(?:[=:]|%3[dD])\\s*)";
// kopija PRED_KLJUCEM, KLJUC_GOOGLE in prerezanGoogle iz izhodni-filter.ts (lupina ne uvaza src); enakost preveri kljuc-google-nov-2812.test.ts
const PRED_KLJUCEM = "(?:(?<![A-Za-z0-9_])|(?<=\\\\(?:[nrtbf]|u[0-9A-Fa-f]{4}|x[0-9A-Fa-f]{2})|%[0-9A-Fa-f]{2}|\\[[0-9;]{0,16}[mK]))", NEVIDEN = "[\\p{Cf}\\p{Default_Ignorable_Code_Point}\\uFFFC]", N = `${NEVIDEN}*`;
/** Nov kljuc Google, tudi s piko, kadar je pravilo za dolge nize prvi del ze skrilo (»AQ.[skrito].…«). */
const NOV_GOOGLE = new RegExp(`${PRED_KLJUCEM}(?:A${N}Q${N}\\.(?:(?:[\\w.-]|${NEVIDEN}){0,200}\\[skrito\\])+(?:[\\w.-]|${NEVIDEN})*|A${N}(?:I${N}z${N}a(?:${N}[0-9A-Za-z_-]){20,}|Q${N}\\.(?=(?:${N}[0-9a-z._-])*${N}[A-Z])${N}[0-9A-Za-z_-](?:${N}[0-9A-Za-z._-]){19,}))`, "gu"), REP = new RegExp(`(\\[skrito\\])(?:${NEVIDEN}+[\\w.-]+)+`, "gu");
function zakrijVrstico(v) {
  let s = String(v);
  // ECC 0.2.45 R2: dolzina omejena (regexi so na izdelani vrstici kvadratni); zadnja nedokoncana beseda pade, da ne ostane kos kljuca
  if (s.length > NAJDALJSA_VRSTICA) s = `${brezZadnjeBesede(s.slice(0, NAJDALJSA_VRSTICA))} [odrezano ${s.length - NAJDALJSA_VRSTICA} znakov]`;
  return s
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [skrito]")
    .replace(/\b(sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, "[skrito]")
    .replace(/\b(ghp|gho|ghs|github_pat|xox[abprs])[_-][A-Za-z0-9_-]{16,}/g, "[skrito]")
    // vse sheme (Negotiate, AWS4 ...) in vsi piskotki: do konca vrstice
    .replace(/\bAuthorization\s*:.*$/gim, "Authorization: [skrito]")
    .replace(/\b((?:Set-)?Cookie)\s*:.*$/gim, "$1: [skrito]")
    .replace(/\bAIza[0-9A-Za-z_-]{35}\b/g, "[skrito]")
    // geslo v URL do zadnjega @ v delu z gostiteljem (geslo lahko vsebuje @, / ali #), ne cez poizvedbo; brez meje kvantifikatorja (Grok #1), vrstica je ze omejena na NAJDALJSA_VRSTICA (R2)
    .replace(/:\/\/[^/\s:@]+:[^\s?]*@/g, "://[skrito]@")
    // R7: vrednost v narekovajih do zakljucnega narekovaja (tudi s presledkom)
    .replace(new RegExp(`(${IMENA_SKRIVNOSTI})${LOCILO}(["'])[^"'\\n]*\\3`, "gi"), "$1$2$3[skrito]$3")
    // nezakljucen narekovaj (odrezana vrstica): zakrij do konca vrstice, ne samo prve besede (pregled delte b9acd1d3)
    .replace(new RegExp(`(${IMENA_SKRIVNOSTI})${LOCILO}(["'])(?!\\[skrito\\])[^"'\\n]*$`, "i"), "$1$2$3[skrito]")
    // imena s predpono (access_token, DB_PASSWORD, client_secret, accessToken); gola beseda »pass« samo z =
    // kljucna beseda brez predpone (ime ostane vidno, vrednost ne): predpona v regexu je pri »a-a-a-…« vracala kvadratno
    .replace(new RegExp(`(${IMENA_SKRIVNOSTI})${LOCILO}(["']?)(?!\\[skrito\\])[^\\s"',;&]+`, "gi"), "$1$2$3[skrito]")
    .replace(/\b(pass)(\s*=\s*)[^\s"',;&]+/gi, "$1$2[skrito]")
    .replace(/\b[0-9a-fA-F]{32,}\b/g, "[skrito]")
    .replace(/\b[A-Za-z0-9+/_-]{40,}={0,2}(?![A-Za-z0-9])/g, "[skrito]")
    .replace(NOV_GOOGLE, "[skrito]")
    .replace(REP, "$1");
}

/** Dnevnik napak strezniku (stderr): <mapa>/streznik-napake.log, 0600, ob prekoracitvi najvecB se preimenuje v .log.1 (ena rezerva). */
function dnevnikStreznika(mapa, najvecB = 512 * 1024) {
  const pot = path.join(mapa, "streznik-napake.log");
  let velikost = 0;
  try { velikost = fs.statSync(pot).size; } catch { /* ni datoteke */ }
  // slepi pregled: zakrivanje po vrsticah, ne po kosih; nedokoncana vrstica caka do novega reda (ali izpraznitve / prevelikosti)
  let ostanek = "";
  // ECC 0.2.45 R3: po rezu predolge vrstice se njen preostanek do novega reda zavrze (skrivnost na meji ne uide nezakrita)
  let rezem = false;
  function zapisi(besedilo) {
    if (!besedilo) return;
    try {
      if (velikost + Buffer.byteLength(besedilo) > najvecB) {
        fs.renameSync(pot, `${pot}.1`);
        velikost = 0;
      }
    } catch { /* ni kaj vrteti */ }
    try {
      fs.appendFileSync(pot, besedilo, { mode: 0o600 });
      velikost += Buffer.byteLength(besedilo);
    } catch { /* dnevnik ni pogoj za delovanje */ }
  }
  return {
    pisi(kos) {
      const vrstice = (ostanek + String(kos)).split("\n");
      ostanek = vrstice.pop() ?? "";
      if (rezem) {
        if (vrstice.length) { vrstice.shift(); rezem = false; } else ostanek = "";
      }
      zapisi(vrstice.map((v) => zakrijVrstico(v) + "\n").join(""));
      if (ostanek.length > 4096) { zapisi(zakrijVrstico(brezZadnjeBesede(ostanek.slice(0, 4096))) + " [vrstica odrezana]\n"); ostanek = ""; rezem = true; }
    },
    // ob zaprtju cevi: nedokoncana vrstica se zapise, rep odrezane vrstice (rezem) pa zavrze (Grok #2)
    izprazni() {
      if (ostanek && !rezem) zapisi(zakrijVrstico(ostanek) + "\n");
      ostanek = "";
      rezem = false;
    },
    /** Vrstica lupine (ne otroka): mimo ostanka in reza, da ne pojé repa odrezane vrstice in ne izgine sama (Grok #2). */
    lupina(besedilo) {
      zapisi(zakrijVrstico(String(besedilo).replace(/\n$/, "")) + "\n");
    },
  };
}

/** Najkrajsi zeton za --koncaj (lupina ustvari 24 bajtov = 48 znakov hex). */
const NAJKRAJSI_ZETON_KONCAJ = 32;

/**
 * »lina-lupina --koncaj« iz drugega primerka (naloga 9, V10): Lino zapre samo, ce drugi primerek poslje zeton, ki ga je ta lupina
 * dala strezniku (LINA_KONCAJ_ZETON), streznik pa samo skripti posodobitve. To ni meja proti procesu istega uporabnika (ta lahko
 * bere pomnilnik streznika ali Lino ustavi s SIGTERM); varuje pred procesi drugega uporabnika in pred nakljucnim zapiranjem.
 */
function koncajDovoljen(argv, dodatno, zeton) {
  if (!Array.isArray(argv) || !argv.includes("--koncaj")) return false;
  const dan = dodatno && typeof dodatno === "object" ? dodatno.koncaj : undefined;
  if (typeof zeton !== "string" || zeton.length < NAJKRAJSI_ZETON_KONCAJ || typeof dan !== "string" || dan.length !== zeton.length) return false;
  return crypto.timingSafeEqual(Buffer.from(dan), Buffer.from(zeton));
}

/** NALOGA-58: velikost in polozaj okna (okno-lupine.json v mapi podatkov). Najmanjse okno, ki se ga se da uporabljati. */
const NAJMANJSE_OKNO = { width: 640, height: 480 };
const ZAPIS_OKNA = 1;

/**
 * Stikalo »Zapomni si moje nastavitve vmesnika« iz spomin-vmesnika.json (pise streznik). Datoteke ni (null) = vklopljeno
 * (privzeto lastnika); prazna, neberljiva ali pokvarjena = izklopljeno, kot na strezniku (spomin-vmesnika.ts razberiSpomin).
 */
function smemZapomnitiOkno(besediloSpomina) {
  if (besediloSpomina === null) return true;
  try {
    const z = JSON.parse(besediloSpomina);
    return !!z && typeof z === "object" && !Array.isArray(z) && (z.zapomni === undefined || z.zapomni === true);
  } catch {
    return false;
  }
}

/**
 * Shranjen polozaj -> meje okna ali null. Samo koncna cela stevila, najmanj NAJMANJSE_OKNO, najvec delovna povrsina zaslona;
 * okno, ki ni vsaj delno na nobenem povezanem zaslonu (odklopljen monitor), se odpre na privzetem mestu.
 */
function oknoZaObnovo(besedilo, delovnePovrsine) {
  let z;
  try {
    z = JSON.parse(besedilo);
  } catch {
    return null;
  }
  if (!z || typeof z !== "object" || z.v !== ZAPIS_OKNA) return null;
  const st = (x) => (typeof x === "number" && Number.isFinite(x) ? Math.round(x) : null);
  const x = st(z.x), y = st(z.y), w = st(z.width), h = st(z.height);
  if (x === null || y === null || w === null || h === null || !Array.isArray(delovnePovrsine)) return null;
  const sirina = Math.max(w, NAJMANJSE_OKNO.width);
  const visina = Math.max(h, NAJMANJSE_OKNO.height);
  // Naslovna vrstica mora biti na zaslonu (vsaj 80 px), sicer okna ni mogoce premakniti.
  const zaslon = delovnePovrsine.find((d) => x < d.x + d.width - 80 && x + sirina > d.x + 80 && y >= d.y - 20 && y < d.y + d.height - 80);
  if (!zaslon) return null;
  const width = Math.min(sirina, zaslon.width);
  const height = Math.min(visina, zaslon.height);
  return {
    x: Math.min(Math.max(x, zaslon.x), zaslon.x + zaslon.width - width),
    y: Math.min(Math.max(y, zaslon.y), zaslon.y + zaslon.height - height),
    width,
    height,
    povecano: z.povecano === true,
  };
}

/** Zapis za okno-lupine.json iz BrowserWindow.getNormalBounds() (meje brez povecave) in stanja povecave. */
function zapisOkna(meje, povecano) {
  return JSON.stringify({ v: ZAPIS_OKNA, x: meje.x, y: meje.y, width: meje.width, height: meje.height, povecano: povecano === true });
}

/**
 * Naloga 87 (R4-4): vrata med prostaVrata in vezavo streznika lahko zasede drug uporabnik; pocakajStreznik bi sprejel njegov odgovor in
 * okno (zeton lupine, mikrofon) bi naložilo njegovo stran. Linux: /proc/net/tcp(6), stanje 0A (LISTEN), stolpec uid. Neznano = false.
 * Ista logika kot src/lib/lina/vrata-poslusalci.server.ts (lupina ne uvaza TS).
 */
function tujPoslusalec(vrata, beri, uid) {
  const mojUid = uid ?? (typeof process.getuid === "function" ? process.getuid() : -1);
  if (mojUid < 0) return false;
  const preberi = beri ?? ((p) => require("fs").readFileSync(p, "utf8"));
  const cilj = Number(vrata).toString(16).toUpperCase().padStart(4, "0");
  for (const datoteka of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let vsebina;
    try { vsebina = preberi(datoteka); } catch { continue; }
    for (const vrstica of String(vsebina).split("\n").slice(1)) {
      const s = vrstica.trim().split(/\s+/);
      if (s.length < 8 || s[3] !== "0A" || (s[1].split(":")[1] || "").toUpperCase() !== cilj) continue;
      // samo zanka ali vsi naslovi (povezave na 127.0.0.1); root ni tuj
      const naslov = s[1].split(":")[0];
      const h = naslov.toUpperCase();
      // kot jeZanka/vse v vrata-poslusalci.server.ts: 127/8, ::1, ::ffff:127.x, 0.0.0.0, ::, ::ffff:0.0.0.0
      const naZanki = (h.length === 8 && h.slice(6, 8) === "7F") || /^0+$/.test(h) || h === "00000000000000000000000001000000"
        || (h.startsWith("0000000000000000FFFF0000") && (h.slice(30, 32) === "7F" || h === "0000000000000000FFFF000000000000"));
      if (naZanki && Number(s[7]) !== mojUid && Number(s[7]) !== 0) return true;
    }
  }
  return false;
}

// Stalna vrata (lastnik 11. 12. 2026: po vsakem zagonu so bili klici spet nepregledani): naključna vrata pomenijo nov izvor
// strani, zato brskalniški spomin (pregledani klici, tema, jezik) vsakič začne prazen. Zasedena vrata: druga, naključna.
function prostaVrata(zelena = 0) {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", (e) => (zelena ? resolve(prostaVrata(0)) : reject(e)));
    s.listen(zelena, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function stalnaVrata(mapa) {
  const datoteka = path.join(mapa, "vrata.txt");
  let shranjena = 0;
  try { shranjena = Number(fs.readFileSync(datoteka, "utf8")); } catch { /* prvi zagon */ }
  const vrata = await prostaVrata(Number.isInteger(shranjena) && shranjena > 1023 && shranjena < 65536 ? shranjena : 0);
  try { fs.writeFileSync(datoteka, String(vrata), { mode: 0o600 }); } catch { /* brez zapisa: naključna vrata kot prej */ }
  return vrata;
}

// 0.2.46 narek v tuje polje: kam in kako prilepiti. Nikoli Enter (nova vrstica postane presledek), nikoli v upravljalnik gesel.
// Razred okna pozna samo X11 (xdotool); brez razreda (Wayland, napaka) se ne lepi (Grok 3).
// shortcut: polje gesla v brskalniku ni zaznano (AT-SPI bi ga), dokler lastnik ne odloci.
const ZAVRNJENA_OKNA = /keepass|bitwarden|1password|seahorse|pinentry|polkit|gnome-keyring|kwallet|lastpass|enpass|proton.?pass/i;
const TERMINALI = /terminal|konsole|kitty|alacritty|xterm|urxvt|tilix|terminator|wezterm|^foot$|ghostty|yakuake|guake|^kgx$|ptyxis|^org\.gnome\.console$|warp\.warp$|^st(-|$)|terminology|^hyper$|^tabby$|cool-retro-term|rxvt|sakura|tilda|blackbox/i;
function odlocitevLepljenja({ razredOkna, wayland, besedilo, ohraniVrstice = false }) {
  const razred = String(razredOkna ?? "");
  if (!razred) return { zavrni: "Okna ni mogoče preveriti; narek ne prilepi (na Waylandu še ne deluje)." };
  if (ZAVRNJENA_OKNA.test(razred)) return { zavrni: "Narek ne piše v upravljalnik gesel." };
  if (TERMINALI.test(razred)) return { zavrni: "Narek ne piše v terminal (Ctrl+V tam ne prilepi, vrstica bi se izvedla)." };
  // potrjen predlog (alineje) obdrzi vrstice; navaden narek nikoli (terminal bi vrstico izvedel)
  const b = (ohraniVrstice ? String(besedilo ?? "").replace(/\r\n?/g, "\n") : String(besedilo ?? "").replace(/[\r\n]+/g, " ")).trim();
  if (!b) return { zavrni: "Nisem slišala govora." };
  return wayland
    ? { besedilo: b, ukaz: "wtype", argumenti: ["-M", "ctrl", "v", "-m", "ctrl"] }
    : { besedilo: b, ukaz: "xdotool", argumenti: ["key", "--clearmodifiers", "ctrl+v"] };
}

// 0.2.46 ukaz nad oznacenim: samo cel kratek izrek (»krajše«, »Lina, v alineje«), ne beseda sredi nareka
const UKAZI_OZNACENEGA = [
  [/^(skrajšaj|krajše)$/, "krajse"],
  [/^(v alineje|alineje)$/, "alineje"],
  [/^popravi( slovnico)?$/, "popravi"],
  [/^(bolj )?vljudno$/, "vljudno"],
  [/^prevedi v angleščino$/, "anglesko"],
  [/^prevedi v slovenščino$/, "slovensko"],
];
function prepoznajUkazOznacenega(s) {
  const c = String(s ?? "").toLocaleLowerCase("sl").replace(/[.!?]+$/u, "").replace(/^lina[,]?\s+/u, "").trim();
  for (const [vzorec, ukaz] of UKAZI_OZNACENEGA) if (vzorec.test(c)) return ukaz;
  return null;
}

// Lina v napacni seji (testni PC, 19. 12. 2026): streznik je tekel v seji ssh ali zunaj seje (gio launch iz Safeer OS), zato
// pkexec ni nasel okna za geslo. Polkit sejo doloci po cgroup (session-<id>.scope); prava je lokalna x11/wayland.
function sejaJeNamizna(cgroup, opis) {
  const m = /\/session-([A-Za-z0-9]+)\.scope$/m.exec(String(cgroup || ""));
  if (!m) return "napacna"; // zunaj seje (app-*.scope po gio launch, storitev)
  const o = opis(m[1]);
  if (!o) return "neznano"; // loginctl ni odgovoril: ne preusmeri
  return (o.tip === "x11" || o.tip === "wayland") && !o.oddaljena ? "namizna" : "napacna";
}

/** Opis seje iz logind. Brez --value: loginctl izpise lastnosti v svojem vrstnem redu (Remote pred Type), zato po imenih. */
function opisSeje(id, zazeni = require("child_process").execFileSync) {
  try {
    const izpis = String(zazeni("loginctl", ["show-session", id, "-p", "Type", "-p", "Remote"], { encoding: "utf8", timeout: 1000 }));
    const tip = /^Type=(.*)$/m.exec(izpis)?.[1]?.trim();
    const oddaljena = /^Remote=(.*)$/m.exec(izpis)?.[1]?.trim();
    return tip && oddaljena ? { tip, oddaljena: oddaljena === "yes" } : null;
  } catch {
    return null;
  }
}

/** Ukaz za pomocnika seje ali null. Preusmeri samo zagon brez argumentov ali z --ozadje (--odpri, klic, --koncaj ostanejo tu). */
function ukazZaSejo(argv, env, seja) {
  const arg = argv.slice(1).filter((a) => !a.startsWith("--no-sandbox"));
  if (env.LINA_IZ_SEJE === "1" || arg.some((a) => a !== "--ozadje")) return null;
  if (seja() !== "napacna") return null;
  return arg.includes("--ozadje") ? "ozadje" : "zazeni";
}

/** Zapis v cev pomocnika: samo nasa cev (FIFO, lastnik ta uporabnik), ki jo nekdo bere; sicer false (Lina tece naprej). */
function posljiPomocnikuSeje(cev, ukaz) {
  let fd = null;
  try {
    const st = fs.lstatSync(cev);
    if (!st.isFIFO() || (typeof process.getuid === "function" && st.uid !== process.getuid())) return false;
    fd = fs.openSync(cev, fs.constants.O_WRONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW); // ENXIO: ni bralca (pomocnik ne tece)
    fs.writeSync(fd, `${ukaz}\n`);
    return true;
  } catch {
    return false;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

/** Drzana globalna bliznjica se ponavlja (prvic po do ~660 ms): preklop samo ob novem pritisku. Casa v ms; zadnji = zadnji dogodek tipke, tudi prezrt. */
function pritisnjenoNaNovo(zdaj, zadnji) {
  return zdaj - zadnji > 800;
}

/** L2a: obvestilo po »Ustavi vse« iz lupine; ustavitve ne trdi brez potrditve strani (stran ni nalozena, lastnik ni prijavljen, napaka). */
function sporociloUstavitve(izid) {
  const zanka = izid?.zanka === true, vse = izid?.vse === true;
  if (zanka && vse) return "Vse je ustavljeno: delo na Lininem zaslonu, samostojna opravila in agenti. Nadaljuj v Nastavitve > Avtonomija.";
  if (zanka) return "Delo na Lininem zaslonu je ustavljeno; ustavitev samostojnih opravil in agentov ni potrjena. Odpri Lino in pritisni »Ustavi vse«.";
  if (vse) return "Samostojna opravila in agenti so ustavljeni; ustavitev dela na Lininem zaslonu ni potrjena. Odpri Lino in pritisni »Ustavi«.";
  return "Ustavitev ni potrjena. Odpri Lino in pritisni »Ustavi vse« (Nastavitve > Avtonomija).";
}

module.exports = { pritisnjenoNaNovo, sporociloUstavitve, sejaJeNamizna, opisSeje, ukazZaSejo, posljiPomocnikuSeje, prepoznajUkazOznacenega, odlocitevLepljenja, pocakajStreznik, odlocitevPonovnegaZagona, zakrijVrstico, NOV_GOOGLE, REP, dnevnikStreznika, prostaVrata, stalnaVrata, APP_ID, okoljeStreznika, tujPoslusalec, istiIzvor, mapaPodatkov, prosiZaKonec, glaveZaStreznik, izGlavnegaOkvirja, prisilniKonec, koncajDovoljen, oknoZaObnovo, smemZapomnitiOkno, zapisOkna, NAJMANJSE_OKNO };
