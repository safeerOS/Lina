// Lupina programa Lina (Electron): zazene lokalni streznik, odpre okno, tece v ozadju (ikona v pladnju).
// Streznik poslusa samo 127.0.0.1; zeton lupine je nakljucen ob vsakem zagonu in ne zapusti procesa.
const { app, BrowserWindow, Tray, Menu, nativeImage, shell, dialog, session, screen, Notification, powerSaveBlocker, globalShortcut, clipboard } = require("electron");
const { spawn, execFile } = require("child_process");
const crypto = require("crypto");
const net = require("net");
const path = require("path");
const fs = require("fs");
const { sporociloUstavitve, pocakajStreznik, odlocitevPonovnegaZagona, dnevnikStreznika, stalnaVrata, APP_ID, okoljeStreznika, tujPoslusalec, istiIzvor, mapaPodatkov, prosiZaKonec, glaveZaStreznik, izGlavnegaOkvirja, prisilniKonec, koncajDovoljen, oknoZaObnovo, smemZapomnitiOkno, zapisOkna, NAJMANJSE_OKNO, odlocitevLepljenja, prepoznajUkazOznacenega } = require("./pomocniki");

const NAMESTITEV = app.isPackaged ? path.join(process.resourcesPath, "lina") : path.join(__dirname, "..");
const IKONA = path.join(__dirname, "ikona.png");
let strez = null;
let okno = null;
let pladenj = null;
let koncujem = false;
let naslov = "";
let mapaPodatkovLupine = "";
let dnevnikNapak = null;
let zadnjiIzhodMs = 0;
const casiSesutij = [];
let ponovniZagonTece = false;
let zaporaSpanjaId = null;
// Zeton lupine (nakljucen ob zagonu): streznik ga dobi v okolju, okno ga posilja samo strezniku (naloga 9, V6).
const zetonLupine = crypto.randomBytes(24).toString("hex");
// Zeton za »--koncaj« (naloga 9, V10): streznik ga da samo skripti posodobitve. Ni meja proti procesu istega uporabnika (meja je geslo).
const zetonKoncaja = crypto.randomBytes(24).toString("hex");

app.commandLine.appendSwitch("lang", "sl"); // datum in ura v slovenski obliki
if (process.platform === "win32") app.setAppUserModelId(APP_ID); // obvestila Windows (bliznjica NSIS ima isti appId)
// »lina-lupina --koncaj«: tekoco Lino zapre cisto (glavni proces ustavi streznik in sam konca).
// Ne s pkill: ta poslje SIGTERM tudi notranjim procesom Chromiuma (GPU, omrezje, zygote) in glavni proces se
// sesuje (FATAL »GPU process isn't usable«, jedro: trap int3; izmerjeno 23. 11. 2026).
function najdiZavihek(argv) {
  if (!Array.isArray(argv)) return "";
  for (const a of argv) {
    if (a === "--klici" || a === "klic" || a === "#klic" || a === "--odpri=klic") return "klic";
    const m = typeof a === "string" && a.match(/^--odpri=([a-z-]+)$/);
    if (m) return m[1];
  }
  return "";
}

const SAMO_KONCAJ = process.argv.includes("--koncaj");
// Napacna seja (testni PC, 19. 12. 2026): zunaj namizne seje (ssh, gio launch) pkexec nima okna za geslo. Pomocnik seje
// (lina-seja.sh, zagon ob prijavi) Lino zazene znova v namizni seji; ce ga ni, Lina tece naprej kot prej.
if (process.platform === "linux") {
  const { ukazZaSejo, sejaJeNamizna, opisSeje, posljiPomocnikuSeje } = require("./pomocniki");
  const ukazSeje = ukazZaSejo(process.argv, process.env, () => {
    try { return sejaJeNamizna(fs.readFileSync("/proc/self/cgroup", "utf8"), (id) => opisSeje(id)); } catch { return "neznano"; }
  });
  const cevSeje = path.join(process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid()}`, "lina", "seja");
  if (ukazSeje && posljiPomocnikuSeje(cevSeje, ukazSeje)) process.exit(0);
  delete process.env.LINA_IZ_SEJE;
}
if (!app.requestSingleInstanceLock({ koncaj: process.env.LINA_KONCAJ_ZETON || "" })) {
  app.quit();
} else if (SAMO_KONCAJ) {
  app.quit(); // Lina ne tece: ni kaj zapreti
} else {
  app.on("second-instance", (_dogodek, argv, _mapa, dodatno) => {
    if (!argv.includes("--koncaj")) {
      const zavihek = najdiZavihek(argv);
      if (zavihek && okno && naslov) {
        okno.loadURL(`${naslov}#${zavihek}`);
      }
      pokazi();
    }
    else if (koncajDovoljen(argv, dodatno, zetonKoncaja)) app.quit();
  });
}

async function zazeniStreznik() {
  const vrata = await stalnaVrata(app.getPath("userData"));
  const podatki = mapaPodatkov(process.platform, process.env, app.getPath("userData"));
  fs.mkdirSync(podatki, { recursive: true, mode: 0o700 });
  mapaPodatkovLupine = podatki;
  strez = spawn(process.execPath, [path.join(NAMESTITEV, ".output/server/index.mjs")], {
    cwd: NAMESTITEV,
    env: {
      // NALOGA-97a: samo dovoljeno okolje (pomocniki.js), ne cel process.env (NODE_OPTIONS, tuje skrivnosti, stikala preizkusov)
      ...okoljeStreznika(process.env),
      ELECTRON_RUN_AS_NODE: "1",
      HOST: "127.0.0.1", NITRO_HOST: "127.0.0.1",
      PORT: String(vrata), NITRO_PORT: String(vrata),
      LINA_DATA: podatki,
      // Pot klicev (OpenLine): paket je v resources/lina/openline (lastnik 22. 11. 2026: »OpenLine ni v programu (manjka paket)«).
      ...(fs.existsSync(path.join(NAMESTITEV, "openline", "dist", "index.js")) ? { LINA_OPENLINE_DIR: path.join(NAMESTITEV, "openline") } : {}),
      LINA_LUPINA_ZETON: zetonLupine,
      LINA_KONCAJ_ZETON: zetonKoncaja,
    },
    // kanal IPC: ustavitev s pospravljanjem tudi na Windows (tam je SIGTERM trd konec); streznik konca tudi, ce lupina umre
    // stderr gre v dnevnik v mapi podatkov (Z3 0.2.44: sesutje ni vec brez sledi)
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  dnevnikNapak ??= dnevnikStreznika(podatki);
  dnevnikNapak.izprazni(); // nov otrok: rep prejsnjega se zapise ali zavrze, rez se ponastavi (odprto 0.2.45)
  const otrok = strez;
  strez.stderr.setEncoding("utf8");
  // pozni kos starega otroka (po izhodu, strez === null) se zapise; ko tece ze nov otrok, ne (ne pomesa se v njegove vrstice)
  strez.stderr.on("data", (kos) => { if (strez === otrok || strez === null) dnevnikNapak.pisi(kos); });
  // Z2 0.2.44: streznik prosi za zaporo spanja, dokler tece naloga (powerSaveBlocker; sprosti se tudi ob izhodu streznika)
  strez.on("message", (m) => {
    if (!m || typeof m !== "object" || m.lina !== "zapora-spanja") return;
    if (m.vklop === true && zaporaSpanjaId === null) zaporaSpanjaId = powerSaveBlocker.start("prevent-app-suspension");
    else if (m.vklop !== true) sprostiZaporoSpanja();
  });
  // izhod starega otroka ne sme ponastaviti novega (zapora spanja, strez)
  const ta = strez;
  // ECC 0.2.45 R9: exit pride lahko pred zadnjim kosom stderr; ob zaprtju cevi se izprazni tudi ta (lahko za vrstico o sesutju)
  ta.stderr.on("close", () => { if (strez === ta || strez === null) dnevnikNapak?.izprazni(); });
  strez.on("exit", (koda, signal) => {
    if (strez !== ta) return;
    sprostiZaporoSpanja();
    zadnjiIzhodMs = Date.now();
    strez = null;
    // ECC #10: otroka, ki se ni pravocasno oglasil, ubije ponovni zagon sam; ta izhod ni novo sesutje (steje ga catch spodaj).
    // Oznaka je vezana na tega otroka: ce uboj ne uspe, ne pogoltne naslednjega pravega sesutja.
    if (ubiti.has(ta)) return;
    if (koncujem) return;
    // naloga 87 (R4-14): sesutje streznika ni vec tiho (stdio je ignore, dnevnika ni) - lastnik vidi kodo izhoda
    // SIGTERM/SIGINT/SIGHUP (odjava, zaustavitev) in cist izhod 0 nista sesutje; SIGKILL (OOM), SIGSEGV, SIGABRT in koda != 0 sta
    const sesutje = signal ? !["SIGTERM", "SIGINT", "SIGHUP"].includes(signal) : koda !== 0;
    if (!sesutje) { app.quit(); return; }
    // Z3 0.2.44: sesutje ne zapre cele Line (telefon, Global Link in SIP so odvisni od lupine): do 3 samodejnih zagonov z zamikom,
    // nato obvestilo (ne modalno okno); lupina ostane v pladnju. Stari streznik je ze mrtev (exit), zato je se vedno en sam (pravilo 8a).
    dnevnikNapak?.lupina(`lupina: streznik se je sesul (koda ${koda ?? signal ?? "?"})\n`);
    casiSesutij.push(Date.now());
    const o = odlocitevPonovnegaZagona(casiSesutij, Date.now());
    if (!naslov || !app.isReady()) { app.quit(); return; }
    if (!o.ponovi) {
      obvesti("Lina", "Strežnik Line se je večkrat ustavil in se ne zažene. Odprite meni v pladnju in izberite »Znova zaženi strežnik«.");
      return;
    }
    obvesti("Lina", "Strežnik Line se je ustavil; zaganjam ga znova.");
    setTimeout(() => ponovnoZazeniStreznik(), o.zamikMs);
  });
  await pocakajStreznik(vrata, 30000, () => jeZiv(ta));
  // naloga 87 (R4-4): odgovoril je moral nas otrok - vrata ne sme drzati drug uporabnik, otrok mora biti ziv
  if (tujPoslusalec(vrata) || !jeZiv(strez)) throw new Error("vrata strežnika je zasedel drug program");
  naslov = `http://127.0.0.1:${vrata}`;
}

function sprostiZaporoSpanja() {
  if (zaporaSpanjaId === null) return;
  try { powerSaveBlocker.stop(zaporaSpanjaId); } catch { /* ze sproscena */ }
  zaporaSpanjaId = null;
}

function obvesti(naslovObvestila, besedilo) {
  try { if (Notification.isSupported()) new Notification({ title: naslovObvestila, body: besedilo }).show(); else console.error(`${naslovObvestila}: ${besedilo}`); } catch { /* brez obvestila */ }
}

const ubiti = new WeakSet();

async function ponovnoZazeniStreznik() {
  if (koncujem || ponovniZagonTece || jeZiv(strez)) return;
  ponovniZagonTece = true;
  const zacetekPoskusa = Date.now();
  try {
    await zazeniStreznik();
    if (okno && !okno.isDestroyed()) okno.loadURL(naslov);
  } catch (e) {
    dnevnikNapak?.lupina(`lupina: ponovni zagon ni uspel: ${e.message}\n`);
    // ECC #10: otrok, ki se ni oglasil ali vrat ni dobil, ostane ziv in bi zaklenil vse nadaljnje poskuse (jeZiv)
    if (jeZiv(strez)) {
      const ubit = strez;
      ubiti.add(ubit);
      prisilniKonec(ubit, process.platform);
      // uboj lahko ne uspe (taskkill): oznaka ne sme pogoltniti poznejsega pravega sesutja, lastnik izve
      setTimeout(() => { if (jeZiv(ubit)) { ubiti.delete(ubit); obvesti("Lina", "Strežnika Line ni bilo mogoče ustaviti. Zaprite Lino in jo znova odprite."); } }, 8000);
    }
    // slepi pregled: ce je otrok padel med zagonom, je izhod ze stet in nov zagon ze zamaknjen (brez dvojnega stetja)
    if (zadnjiIzhodMs >= zacetekPoskusa) return;
    const o = odlocitevPonovnegaZagona((casiSesutij.push(Date.now()), casiSesutij), Date.now());
    if (o.ponovi && !koncujem) setTimeout(() => ponovnoZazeniStreznik(), o.zamikMs);
    else obvesti("Lina", "Strežnika Line ni bilo mogoče znova zagnati. Izberite »Znova zaženi strežnik« v pladnju.");
  } finally {
    ponovniZagonTece = false;
  }
}

function pokazi() {
  // naloga 87 (R4-6): second-instance lahko pride pred ready ali pred zagonom streznika - okno odpre zagon sam (whenReady)
  if (!app.isReady() || !naslov) return;
  if (!okno) ustvariOkno();
  if (okno.isMinimized()) okno.restore();
  okno.show();
  okno.focus();
}

// Mikrofon (samo zvok) in obvestila dovoli samo strani lokalnega streznika Line; vse drugo je zavrnjeno.
function dovoliDovoljenja() {
  const lokalno = (url) => istiIzvor(url, naslov);
  session.defaultSession.setPermissionRequestHandler((wc, dovoljenje, odgovori, podrobnosti) => {
    const zvok = dovoljenje === "media" && Array.isArray(podrobnosti.mediaTypes) && podrobnosti.mediaTypes.length > 0 && podrobnosti.mediaTypes.every((m) => m === "audio");
    odgovori(lokalno(podrobnosti.requestingUrl) && (zvok || dovoljenje === "notifications"));
  });
  // Brez gesla streznik novo nalogo orkestratorja sprejme samo z zetonom lupine (proces drugega uporabnika ga nima; meja je geslo).
  session.defaultSession.webRequest.onBeforeSendHeaders((podrobnosti, odgovori) =>
    odgovori({ requestHeaders: glaveZaStreznik(podrobnosti.url, naslov, izGlavnegaOkvirja(podrobnosti, okno, naslov) ? zetonLupine : "", podrobnosti.requestHeaders) }));
  session.defaultSession.setPermissionCheckHandler((wc, dovoljenje, izvor, podrobnosti) => lokalno(izvor) && ((dovoljenje === "media" && podrobnosti?.mediaType !== "video") || dovoljenje === "notifications"));
}

// NALOGA-58: okno se odpre v zadnji velikosti in na zadnjem mestu, ce stikalo »Zapomni si« v Lini ni izklopljeno.
// null samo, ce datoteke ni; neberljiva datoteka da "" (stikalo jo steje za izklop, okno pa za pokvarjen zapis).
function beriPodatek(ime) {
  try {
    return fs.readFileSync(path.join(mapaPodatkovLupine, ime), "utf8");
  } catch (e) {
    return e && e.code === "ENOENT" ? null : "";
  }
}

// Zadnje zapisane (ali ob odprtju obnovljene) meje: nespremenjeno okno se ne zapise znova, zato »Pozabi« velja do naslednjega
// premika ali spremembe velikosti, ne samo do zaprtja okna (pregled 3).
let zadnjiZapisOkna = "";

function shraniOkno() {
  if (!okno || okno.isDestroyed() || okno.isMinimized() || okno.isFullScreen() || !mapaPodatkovLupine) return;
  const zapis = zapisOkna(okno.getNormalBounds(), okno.isMaximized());
  if (zapis === zadnjiZapisOkna) return;
  if (!smemZapomnitiOkno(beriPodatek("spomin-vmesnika.json"))) return;
  const cilj = path.join(mapaPodatkovLupine, "okno-lupine.json");
  const zacasna = `${cilj}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(zacasna, zapis, { mode: 0o600 });
    fs.renameSync(zacasna, cilj);
    zadnjiZapisOkna = zapis;
    // Stikalo je bilo med zapisom izklopljeno (streznik je okno ze odstranil): zapis ne sme ostati. Neberljivo ("") ni izklop.
    const zdaj = beriPodatek("spomin-vmesnika.json");
    if (zdaj !== "" && !smemZapomnitiOkno(zdaj)) fs.unlinkSync(cilj);
  } catch {
    try {
      fs.unlinkSync(zacasna);
    } catch {
      /* zacasne datoteke ni */
    }
  }
}

function ustvariOkno() {
  const shranjeno = smemZapomnitiOkno(beriPodatek("spomin-vmesnika.json"))
    ? oknoZaObnovo(beriPodatek("okno-lupine.json") ?? "", screen.getAllDisplays().map((d) => d.workArea))
    : null;
  okno = new BrowserWindow({
    width: 1100, height: 760, title: "Lina", icon: IKONA, autoHideMenuBar: true,
    minWidth: NAJMANJSE_OKNO.width, minHeight: NAJMANJSE_OKNO.height,
    ...(shranjeno ? { x: shranjeno.x, y: shranjeno.y, width: shranjeno.width, height: shranjeno.height } : {}),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  if (shranjeno?.povecano) okno.maximize();
  zadnjiZapisOkna = zapisOkna(okno.getNormalBounds(), okno.isMaximized());
  let zamik = null;
  const kasneje = () => {
    clearTimeout(zamik);
    zamik = setTimeout(shraniOkno, 800);
  };
  for (const dogodek of ["resize", "move", "maximize", "unmaximize"]) okno.on(dogodek, kasneje);
  const zavihek = najdiZavihek(process.argv);
  okno.loadURL(zavihek ? `${naslov}#${zavihek}` : naslov);
  okno.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url).catch(() => undefined); return { action: "deny" }; });
  okno.webContents.on("will-navigate", (e, url) => { if (!istiIzvor(url, naslov)) e.preventDefault(); });
  // testni PC 15. 12. 2026: OOM je ubil izrisovalnik, okno je ostalo belo (strežnik je tekel) - zapiši in znova naloži, z omejitvijo
  const oknoIzrisa = okno;
  const padciIzrisa = [];
  okno.webContents.on("render-process-gone", (_e, d) => {
    dnevnikNapak?.lupina(`lupina: izris okna se je koncal (${d.reason}, koda ${d.exitCode})\n`);
    if (d.reason === "clean-exit" || koncujem) return;
    // launch-failed / integrity-failure: ponovni izris ne pomaga
    const o = ["launch-failed", "integrity-failure"].includes(d.reason) ? { ponovi: false } : odlocitevPonovnegaZagona((padciIzrisa.push(Date.now()), padciIzrisa), Date.now());
    if (o.ponovi) setTimeout(() => { if (koncujem || oknoIzrisa.isDestroyed()) return; try { oknoIzrisa.webContents.reload(); } catch { /* okno se je vmes zaprlo */ } }, o.zamikMs);
    else obvesti("Lina", "Okno Line se ni moglo znova izrisati. Zaprite Lino v pladnju in jo znova odprite.");
  });
  okno.on("close", (e) => { clearTimeout(zamik); shraniOkno(); if (!koncujem) { e.preventDefault(); okno.hide(); } }); // Lina ostane v ozadju
  okno.on("closed", () => { okno = null; });
}

let bliznjicaUstavi = true;
function ustvariPladenj() {
  pladenj = new Tray(nativeImage.createFromPath(IKONA).resize({ width: 22, height: 22 }));
  pladenj.setToolTip("Lina");
  pladenj.setContextMenu(Menu.buildFromTemplate([
    { label: "Odpri Lino", click: pokazi },
    { label: bliznjicaUstavi ? "Ustavi vse (Ctrl+Alt+S)" : "Ustavi vse", click: () => { void ustaviVseIzLupine(); } },
    { label: "Znova zaženi strežnik", click: () => { casiSesutij.length = 0; if (jeZiv(strez)) obvesti("Lina", "Strežnik Line že teče."); else ponovnoZazeniStreznik(); } },
    { label: "Končaj (Lina ne bo več sprejemala klicev)", click: () => app.quit() },
  ]));
  pladenj.on("click", pokazi);
}

// 0.2.46 narek v tuje polje (po Wispr): Ctrl+Alt+D zacne, Ctrl+Alt+D konca in prilepi, Esc zavrze. Samo lokalni prepis.
// Izklopljeno privzeto: lupina ga vklopi samo z LINA_NAREK=1 (preizkus na testnem PC pred vklopom za vse).
const NAREK = process.env.LINA_NAREK === "1";
if (NAREK && process.platform === "linux") app.commandLine.appendSwitch("enable-features", "GlobalShortcutsPortal");
const NAJVEC_PRIKAZA = 2000;
let narekTece = false;
// Grok 1: vsak pritisk dobi svojo sejo PRED prvim await; pozno lepljenje stare seje odpade
let sejaNareka = 0;
let zasedeno = false;
// ECC 2: ciljno okno se zabelezi ob zacetku nareka; prilep gre samo vanj
let ciljNareka = "";
// ECC 4: klic v izrisovalnik ne sme zakleniti bliznjice za vedno
const zRokom = (p, ms, privzeto) => Promise.race([p, new Promise((v) => setTimeout(() => v(privzeto), ms))]);
function koncajNarek() {
  narekTece = false;
  globalShortcut.unregister("Escape");
  pladenj?.setToolTip("Lina");
}
function izXdotool(argumenti) {
  if (process.env.WAYLAND_DISPLAY) return Promise.resolve("");
  return new Promise((v) => execFile("xdotool", argumenti, { timeout: 2000 }, (n, izhod) => v(n ? "" : String(izhod).trim())));
}
const idAktivnegaOkna = () => izXdotool(["getactivewindow"]);
// razred istega okna, katerega id je preverjen (ne ponovno »aktivnega«)
const razredOkna = (id) => (/^\d+$/.test(id) ? izXdotool(["getwindowclassname", id]) : Promise.resolve(""));
// Ctrl+V in vrnitev odlozisca pod zaklepom seje (Grok 2. krog)
function prilepi(o) {
  return new Promise((v) => {
    // ECC 3: vrne se tudi HTML in slika, prazno odlozisce ostane prazno
    const formati = clipboard.availableFormats();
    const prej = { text: clipboard.readText(), html: formati.some((f) => f.includes("html")) ? clipboard.readHTML() : "", slika: formati.some((f) => f.startsWith("image/")) ? clipboard.readImage() : null };
    clipboard.writeText(o.besedilo);
    execFile(o.ukaz, o.argumenti, { timeout: 3000 }, (napaka) => {
      if (napaka) { obvesti("Lina", `Lepljenje ni uspelo (${o.ukaz} manjka?). Besedilo je v odložišču.`); v(); return; }
      setTimeout(() => {
        if (clipboard.readText() === o.besedilo) {
          if (!formati.length) clipboard.clear();
          else clipboard.write({ text: prej.text, ...(prej.html ? { html: prej.html } : {}), ...(prej.slika && !prej.slika.isEmpty() ? { image: prej.slika } : {}) });
        }
        v();
      }, 500);
    });
  });
}
function zavrziNarek() {
  okno?.webContents.executeJavaScript("window.__linaNarekZavrzi && window.__linaNarekZavrzi()").catch(() => undefined);
  sejaNareka++;
  koncajNarek();
}
async function preklopiNarek() {
  if (!okno || okno.isDestroyed() || zasedeno) return;
  const seja = ++sejaNareka;
  if (!narekTece) {
    zasedeno = true;
    narekTece = true;
    let ok = false;
    try {
      ciljNareka = await idAktivnegaOkna();
      if (!/^\d+$/.test(ciljNareka)) { koncajNarek(); obvesti("Lina", "Okna ni mogoče preveriti; narek ne začne (na Waylandu še ne deluje)."); return; }
      ok = await zRokom(okno.webContents.executeJavaScript("window.__linaNarekZacni ? window.__linaNarekZacni() : false").catch(() => false), 15_000, false);
    } catch {
      ok = false;
    } finally {
      zasedeno = false;
    }
    if (seja !== sejaNareka) return;
    if (!ok) { okno?.webContents.executeJavaScript("window.__linaNarekZavrzi && window.__linaNarekZavrzi()").catch(() => undefined); koncajNarek(); obvesti("Lina", "Narek se ni mogel začeti (mikrofon)."); return; }
    if (!globalShortcut.register("Escape", zavrziNarek)) { zavrziNarek(); obvesti("Lina", "Narek zavržen: tipka Esc ni na voljo za preklic."); return; }
    pladenj?.setToolTip("Lina: narek posluša (Ctrl+Alt+D konča, Esc zavrže)");
    setTimeout(() => { if (seja === sejaNareka && narekTece) { zavrziNarek(); obvesti("Lina", "Narek je bil zavržen po eni minuti (mikrofon je zaprt)."); } }, 60_000);
    obvesti("Lina posluša", "Narek: Ctrl+Alt+D konča in prilepi, Esc zavrže.");
    return;
  }
  koncajNarek();
  zasedeno = true;
  try {
    const izid = await zRokom(okno.webContents.executeJavaScript("window.__linaNarekKoncaj ? window.__linaNarekKoncaj() : null").catch(() => null), 90_000, null);
    if (seja !== sejaNareka) return;
    if (!izid || izid.ok !== true) { obvesti("Lina", (izid && typeof izid.sporocilo === "string" && izid.sporocilo) || "Narek ni uspel."); return; }
    let besedilo = String(izid.besedilo ?? "");
    const ukaz = prepoznajUkazOznacenega(besedilo);
    const wayland = Boolean(process.env.WAYLAND_DISPLAY);
    // ECC 1: razred ciljnega okna se preveri PRED posiljanjem oznacenega k moznganom
    const razred = await razredOkna(ciljNareka);
    const predhodno = odlocitevLepljenja({ razredOkna: razred, wayland, besedilo, ohraniVrstice: Boolean(ukaz) });
    if ("zavrni" in predhodno) { obvesti("Lina", predhodno.zavrni); return; }
    if (ukaz) {
      // ukaz nad oznacenim (X11 PRIMARY): predlog pokazem v celoti, zamenjam samo po »Zamenjaj«
      const oznaceno = clipboard.readText("selection").slice(0, 4000);
      if (!oznaceno.trim()) { obvesti("Lina", "Ni označenega besedila za ukaz."); return; }
      obvesti("Lina", "Označeno besedilo pošiljam k izbranim možganom (zasebni način to zapre).");
      const predlog = await zRokom(okno.webContents.executeJavaScript(`window.__linaUrediOznaceno ? window.__linaUrediOznaceno(${JSON.stringify(ukaz)}, ${JSON.stringify(oznaceno)}) : null`).catch(() => null), 45_000, null);
      if (seja !== sejaNareka) return;
      if (!predlog || predlog.ok !== true || typeof predlog.besedilo !== "string") { obvesti("Lina", (predlog && typeof predlog.sporocilo === "string" && predlog.sporocilo) || "Urejanje ni uspelo."); return; }
      // Grok 2: prilepi se samo, kar je uporabnik v celoti videl
      if (predlog.besedilo.length > NAJVEC_PRIKAZA) { obvesti("Lina", "Predlog je predolg za potrditev; nič ni zamenjano."); return; }
      const { response } = await dialog.showMessageBox({ type: "question", title: "Lina", message: "Zamenjam označeno besedilo s tem?", detail: predlog.besedilo, buttons: ["Zamenjaj", "Prekliči"], defaultId: 1, cancelId: 1 });
      if (response !== 0 || seja !== sejaNareka) return;
      besedilo = predlog.besedilo;
    }
    const o = odlocitevLepljenja({ razredOkna: razred, wayland, besedilo, ohraniVrstice: Boolean(ukaz) });
    if ("zavrni" in o) { obvesti("Lina", o.zavrni); return; }
    // ECC 2 / Grok 4: prilep gre samo v okno, ki je bilo aktivno ob zacetku nareka
    if ((await idAktivnegaOkna()) !== ciljNareka) { obvesti("Lina", "Aktivno je drugo okno kot ob začetku nareka; nič ni prilepljeno."); return; }
    // besedilo nareka ne gre v dnevnik; odlozisce se vrne, ce je v njem se vedno narek (Grok 5)
    await prilepi(o);
  } finally {
    zasedeno = false;
  }
}

// G7: Ctrl+Alt+P iz katerega koli okna preklopi mikrofon pogovora; okno se pokaze, da je snemanje vidno
const { pritisnjenoNaNovo } = require("./pomocniki");
let zadnjaTipkaMikrofona = Number.NEGATIVE_INFINITY;
function preklopiMikrofonPogovora() {
  const zdaj = performance.now();
  const nova = pritisnjenoNaNovo(zdaj, zadnjaTipkaMikrofona);
  zadnjaTipkaMikrofona = zdaj;
  if (!nova) return;
  pokazi();
  if (!okno || okno.isDestroyed()) return;
  okno.webContents.executeJavaScript("window.__linaMikrofon ? (window.__linaMikrofon(), true) : false").catch(() => false)
    .then((ok) => { if (!ok) dnevnikNapak?.lupina("lupina: mikrofon pogovora na tej strani ni na voljo\n"); });
}
app.whenReady().then(() => {
  if (SAMO_KONCAJ) return;
  if (!globalShortcut.register("Control+Alt+P", preklopiMikrofonPogovora)) dnevnikNapak?.lupina("lupina: bliznjica mikrofona Ctrl+Alt+P ni na voljo\n");
});

// L2a (0.2.64): »Ustavi vse« od koder koli; akord ni narekov (Ctrl+Alt+D). Ustavi stran Line (seja lastnika); brez nje obvestilo ustavitve ne trdi.
// shortcut: na Waylandu brez portala bliznjic akord dobi samo okno Line; ostane postavka v pladnju
async function ustaviVseIzLupine() {
  const izid = okno ? await zRokom(okno.webContents.executeJavaScript("window.__linaUstaviVse ? window.__linaUstaviVse() : null").catch(() => null), 15_000, null) : null;
  obvesti("Lina", sporociloUstavitve(izid));
}

app.on("will-quit", () => globalShortcut.unregisterAll());

app.whenReady().then(async () => {
  if (SAMO_KONCAJ) return;
  if (NAREK && !globalShortcut.register("Control+Alt+D", () => { void preklopiNarek(); })) dnevnikNapak?.lupina("lupina: bliznjica nareka Ctrl+Alt+D ni na voljo\n");
  if (!globalShortcut.register("Control+Alt+S", () => { void ustaviVseIzLupine(); })) { bliznjicaUstavi = false; dnevnikNapak?.lupina("lupina: bliznjica Ustavi vse Ctrl+Alt+S ni na voljo (ostane v pladnju)\n"); obvesti("Lina", "Bližnjica Ctrl+Alt+S ni na voljo (verjetno jo uporablja drug program). »Ustavi vse« je v meniju Line v pladnju in v Nastavitve > Avtonomija."); }
  try {
    await zazeniStreznik();
  } catch (e) {
    dialog.showErrorBox("Lina", "Lina se ni mogla zagnati: " + e.message);
    app.quit();
    return;
  }
  dovoliDovoljenja();
  ustvariPladenj();
  ustvariOkno();
});

// Ustavitev streznika (22. 11. 2026): star streznik 0.2.1 je ostal ziv brez starsa in drzal vrata 8446 za telefon.
// Windows: prosnja prek IPC (Linux in rezerva: SIGTERM), po 6 s SIGKILL; isto, ce lupina sama prejme SIGTERM/SIGINT/SIGHUP (pkill, odjava), ko before-quit ne pride.
// otrok, ki ga je ubil signal, ima exitCode === null in signalCode !== null (pregled 11. 12., V-24)
function jeZiv(s) { return Boolean(s && s.exitCode === null && s.signalCode === null); }
function ustaviStreznik() {
  koncujem = true;
  const s = strez;
  if (!jeZiv(s)) return;
  prosiZaKonec(s, process.platform);
  const prisilno = setTimeout(() => prisilniKonec(s, process.platform), 6000);
  prisilno.unref();
  s.once("exit", () => clearTimeout(prisilno));
}
app.on("before-quit", ustaviStreznik);
// Lupina ne konca, dokler streznik tece (najvec 6 s): sicer casovnik za SIGKILL ne bi stekel in streznik bi ostal brez starsa.
app.on("will-quit", (e) => {
  const s = strez;
  if (!jeZiv(s)) return;
  e.preventDefault();
  const konec = () => { strez = null; app.quit(); };
  s.once("exit", konec);
  setTimeout(() => { prisilniKonec(s, process.platform); setTimeout(() => app.exit(0), 500); }, 6000);
});
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) {
  process.on(signal, () => { ustaviStreznik(); app.quit(); });
}
app.on("window-all-closed", () => { /* ostane v pladnju */ });
