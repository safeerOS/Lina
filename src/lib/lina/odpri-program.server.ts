/**
 * »Odpri program X« s telefona (lastnik 20. 12. 2026, »odpri program photocraft«: naloga je sla v programerski cikel s tremi
 * vprasanji za ukazno vrstico in obticala, programa pa ni bilo). Kratka pot: program se poisce po imenu med namescenimi (.desktop),
 * odpre se SAMO ob istem izgovorjenem imenu (gtk-launch, brez lupine); sicer Lina pove, da ga ni, in predlaga do tri podobne.
 */
import { execFile, spawn } from "node:child_process";
import { readdir, readFile, realpath } from "node:fs/promises";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import { prosiZaPonavljanje } from "./ponavljanje.ts";
import { homedir } from "node:os";
import path from "node:path";

/** potrditev: Exec uporabniskega vnosa, ki se odpre sele po lastnikovem »da« (prekrije sistemskega ali zazene program zunaj sistemskih map). */
export type Program = { id: string; ime: string; opis?: string; potrditev?: string };
const SISTEMSKE_MAPE = /^\/(?:usr|opt|snap|var\/lib\/flatpak)\//;
/**
 * Exec za lastnikovo vprasanje: celoten surov ukaz, zakrite samo znane skrivnosti (»da« se veze na surovega). null = ga ni mogoce pokazati
 * v celoti (prazen, nevidni ali kontrolni znaki, daljsi od 400 znakov), zato se ne ponudi za potrditev.
 */
export function prikazExec(s: string): string | null {
  // ``` bi v oknu Line (MarkdownMini) zlomil ograjen blok, v katerem je Exec dobeseden
  return !s.trim() || /\p{C}/u.test(s) || s.length > 400 || s.includes("```") ? null : zakrijZnaneSkrivnosti(s);
}
const POLJE = /^%[fFuU]$/;
const STIKALO_FLATPAK = /^(?:--branch=[\w.-]+|--arch=[\w-]+|--command=[\w.+-]+|--file-forwarding)$/;
// programi, ki jih uporabniski vnos ne sme zagnati brez vprasanja, tudi ce jih sistem ponuja: nevarni, lupine, tolmaci in zaganjalniki
const NEVAREN = /^(?:reboot|poweroff|halt|shutdown|systemctl|loginctl|init|telinit|rm|dd|mkfs.*|wipefs|shred|pkexec|sudo|su|doas|run0|kill|pkill|killall|sh|bash|dash|zsh|fish|ksh|csh|tcsh|env|python.*|perl.*|node.*|ruby.*|php.*|lua.*|awk|gawk|mawk|nawk|busybox|xargs|nohup|setsid|timeout|nice|ionice|flock|unshare|pm-[\w-]+|gnome-session-quit|cinnamon-session-quit|mate-session-save|xfce4-session-logout|xkill)$/;
/**
 * Program uporabniskega Exec (prvi del), ce je oblika na seznamu dovoljenih: (a) ena absolutna pot v sistemski mapi in samo polja
 * %f %F %u %U ali (b) /usr/bin/flatpak run [--branch= --arch= --command=<ime> --file-forwarding] <id> [@@ / @@u in polja]; null = potrditev.
 * Klicatelj zahteva se, da isti program (realpath) uporablja kak sistemski vnos.
 */
function dovoljenExec(exec: string): string | null {
  const d = exec.trim().split(/ +/);
  if (!SISTEMSKE_MAPE.test(d[0]) || !/^[\w.\/+-]+$/.test(d[0]) || /\/\.\.?(?:\/|$)/.test(d[0]) || NEVAREN.test(path.basename(d[0]))) return null;
  if (d[0] !== "/usr/bin/flatpak") return d.slice(1).every((t) => POLJE.test(t)) ? d[0] : null;
  if (d[1] !== "run") return null;
  let i = 2;
  while (STIKALO_FLATPAK.test(d[i] ?? "")) i++;
  if (d.slice(2, i).some((t) => NEVAREN.test(t.replace(/^--command=/, "")))) return null;
  return /^[A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)+$/.test(d[i] ?? "") && d.slice(i + 1).every((t) => /^(?:@@u?|%[fFuU])$/.test(t)) ? d[0] : null;
}
/** Pot programa sistemskega Exec (gol ukaz v PATH okoljeZagona), razresene povezave; null = ga ni. */
async function programSistema(exec: string): Promise<string | null> {
  const prvi = exec.trim().split(/ +/)[0]?.replace(/^["']|["']$/g, "") ?? "";
  if (!prvi) return null;
  for (const p of prvi.includes("/") ? [prvi] : ["/usr/local/bin", "/usr/bin", "/bin", "/snap/bin"].map((m) => path.join(m, prvi))) {
    const r = await realpath(p).catch(() => null);
    if (r) return r;
  }
  // neobstojeca pot (npr. program se ni namescen): primerja se kot je zapisana
  return prvi.includes("/") ? prvi : null;
}

/** Namen (»program, kjer lahko rišem«): izraz v ukazu -> besede, ki jih iščemo v opisu .desktop (GenericName, Comment, Keywords). */
const NAMENI = [
  { id: "risanje", ime: "risanje", izraz: /(?:^|\s)(?:ri[sš]|nari[sš]|skicir|slikan|draw|paint|sketch)/iu, kljuci: ["draw", "paint", "sketch", "pencil"] },
  { id: "slike", ime: "urejanje slik", izraz: /slik|fotograf|photo|image|picture/iu, kljuci: ["photo", "image editor", "retouch", "image"] },
  { id: "urejevalnik", ime: "urejanje besedila", izraz: /(?:^|\s)kod|code|besedil|(?:^|\s)text/iu, kljuci: ["text editor", "code editor", "editor", "text"] },
  { id: "pisanje", ime: "pisanje", izraz: /(?:^|\s)(?:pi[sš]|napi[sš])|dokument|writ/iu, kljuci: ["word processor", "writer", "document"] },
  { id: "glasba", ime: "glasbo", izraz: /glasb|poslu[sš]|music|audio|song/iu, kljuci: ["music", "audio player", "audio"] },
  { id: "video", ime: "video", izraz: /vide|film|movie/iu, kljuci: ["video player", "video", "movie"] },
  { id: "racunanje", ime: "računanje", izraz: /ra[cč]un|kalkul|calcul/iu, kljuci: ["calculator", "calculation", "arithmetic"] },
  { id: "splet", ime: "brskanje po spletu", izraz: /splet|brskan|internet|brows|web/iu, kljuci: ["web browser", "browser", "internet"] },
  { id: "tabele", ime: "tabele", izraz: /tabel|preglednic|spreadsheet/iu, kljuci: ["spreadsheet"] },
] as const;
export type Namen = (typeof NAMENI)[number]["id"];
/** Ce za namen ni namescenega programa: preverjen program s Flathuba (iskanje po besedi je slabo urejeno, npr. »drawing« da Weylus). */
const ZA_NAMESTITEV: Record<Namen, string> = {
  risanje: "org.kde.krita", slike: "org.gimp.GIMP", urejevalnik: "org.gnome.TextEditor", pisanje: "org.libreoffice.LibreOffice",
  glasba: "org.gnome.Rhythmbox3", video: "org.videolan.VLC", racunanje: "org.gnome.Calculator", splet: "org.mozilla.firefox",
  tabele: "org.libreoffice.LibreOffice",
};
export type PonudbaNamestitve = { id: string; ime: string; opis: string };
const ID_FLATPAK = /^[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+){2,}$/;
// »program kjer/za/v katerem/s katerim lahko …«, »app to/for/where …«
const NAMEN_UVOD = /^(?:za|kjer|(?:v|s|pri)\s+kater\w+|ki|for|to|where|that|which)\b\s*(?:lahko|bi\s+lahko|can|i\s+can)?\s*(.*)$/iu;

// »odpri X« velja tudi brez besede program; »zaženi/poženi/start« samo z njo (»poženi preizkuse« je naloga, ne program)
const BESEDA = String.raw`(?:program|aplikacijo|aplikacija|app|application)\b`;
const GLAGOL = new RegExp(String.raw`^(?:lina[,\s]+)?(?:(?:odpri|open)\s+(?:mi\s+)?(?:(${BESEDA}),?\s+)?|(?:zaženi|zazeni|poženi|pozeni|launch|start)\s+(?:mi\s+)?(${BESEDA}),?\s+)(.+?)[\s.!?]*$`, "iu");
const NI_PROGRAM = /^(?:datoteko|datoteka|stran|spletno|mapo|mapa|povezavo|naslov|file|page|folder|link|url|website)\b/i;

/** Ime programa iz ukaza ali null (datoteka, stran, stavek z »in«/»and«); izrecno = ukaz ima besedo program/aplikacijo/app. */
export function zaznajOdpiranjePrograma(besedilo: string): { ime: string; izrecno: boolean; namen?: Namen } | null {
  // »na računalniku« / »on the computer« je samo kraj, ne del imena ali namena
  if (besedilo.length > 200 || prosiZaPonavljanje(besedilo)) return null; // kratek ukaz; dolgo besedilo je naloga (in meja za regex), »vsak dan ob 7h odpri ...« rutina
  const brezKraja = besedilo.trim().replace(/(?<=^(?:lina[,\s]+)?\S+\s+(?:mi\s+)?)(?:nek|neko|nekak|kak|kakšen|kaksen|any|some)\s+/iu, "").replace(/,?\s+(?:na|v)\s+ra[cč]unalnik\w*|,?\s+on\s+(?:the|my)\s+(?:computer|pc)\b/giu, "");
  const m = GLAGOL.exec(brezKraja.replace(/^((?:lina[,\s]+)?(?:open|launch|start))\s+(?:an?|the)\s+/iu, "$1 "));
  const ostanek = m?.[3]?.trim().replace(/^,\s*/, "");
  // namen samo z besedo program/aplikacijo/app; veznik (»… in shrani sliko«) pomeni nalogo
  if (ostanek && (m?.[1] || m?.[2])) {
    const u = NAMEN_UVOD.exec(ostanek);
    if (u) {
      if (/\b(?:in|and|potem|then|ter)\b/i.test(u[1])) return null;
      const n = NAMENI.find((x) => x.izraz.test(u[1]));
      if (n) return { ime: ostanek, izrecno: true, namen: n.id };
    }
  }
  const ime = ostanek;
  if (!ime || ime.length > 40 || ime.split(/\s+/).length > 3 || NI_PROGRAM.test(ime) || /[/\\]|\.[a-z]{2,4}$/i.test(ime)) return null;
  if (/\b(?:in|and|potem|then|ter)\b/i.test(ime) || new RegExp(`^${BESEDA}$`, "i").test(ime)) return null;
  return { ime, izrecno: Boolean(m?.[1] || m?.[2]) };
}

/** Ime, kot se izgovori: brez šumnikov in ločil, ph=f, c/ck=k, w=v, y=i (prepoznava govora zapiše »Photocraft« kot »Fotokraft«). */
export function izIzgovorjave(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/c/g, "k")
    .replace(/w/g, "v")
    .replace(/y/g, "i");
}

function razdalja(a: string, b: string): number {
  let prej = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const zdaj = [i];
    for (let j = 1; j <= b.length; j++) zdaj[j] = Math.min(prej[j] + 1, zdaj[j - 1] + 1, prej[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prej = zdaj;
  }
  return prej[b.length];
}

/** Najden ob istem izgovorjenem celem imenu ali id; po prvi besedi imena (»firefox«) samo, ce je enolicna. Sicer do 3 predlogi. */
export function najdiProgram(ime: string, programi: readonly Program[]): { najden: Program | null; predlogi: string[] } {
  const q = izIzgovorjave(ime);
  if (!q) return { najden: null, predlogi: [] };
  const prva = (p: Program) => izIzgovorjave(p.ime.split(/\s+/)[0] ?? "");
  const celo = programi.find((p) => izIzgovorjave(p.ime) === q || izIzgovorjave(p.id) === q);
  const poPrvi = programi.filter((p) => prva(p) === q);
  const najden = celo ?? (poPrvi.length === 1 ? poPrvi[0] : null);
  if (najden) return { najden, predlogi: [] };
  const meja = Math.max(2, Math.floor(q.length / 3));
  const predlogi = [...new Set(programi
    .map((p) => ({ p, d: Math.min(razdalja(q, izIzgovorjave(p.ime)), razdalja(q, prva(p))) }))
    .filter((x) => x.d <= meja)
    .sort((a, b) => a.d - b.d || a.p.ime.localeCompare(b.p.ime))
    .map((x) => x.p.ime))].slice(0, 3);
  return { najden: null, predlogi };
}

/** Programi za namen, najboljsi prvi (stevilo razlicnih besed namena v imenu in opisu). */
export function najdiPoNamenu(namen: Namen, programi: readonly Program[], najmanj = 1): Program[] {
  const n = NAMENI.find((x) => x.id === namen);
  if (!n) return [];
  return programi
    .map((p) => {
      if (!p.opis) return { p, z: 0 }; // brez opisa (tudi sistemski programi): nikoli po namenu
      const t = `${p.ime} ${p.opis}`.toLowerCase();
      const ime = p.ime.toLowerCase();
      const na = (x: string, k: string) => new RegExp(`(?:^|[^\\p{L}])${k}`, "u").test(x);
      return { p, z: n.kljuci.reduce((v, k) => v + (na(ime, k) ? 2 : na(t, k) ? 1 : 0), 0) };
    })
    .filter((x) => x.z >= najmanj)
    .sort((a, b) => b.z - a.z || a.p.ime.localeCompare(b.p.ime))
    .map((x) => x.p);
}

/** Spremenljivke, ki jih dobi proces, ki lahko prezivi Lino (gtk-launch, flatpak): zaslon, vodilo, jezik in mape programov, brez kljucev. */
// posrednik in potrdila: brez njih program za posrednikom ne doseze omrezja; nic s _KEY, _TOKEN, _SECRET ali PASSWORD
const OKOLJE_ZAGONA = ["http_proxy", "https_proxy", "no_proxy", "all_proxy", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "AT_SPI_BUS_ADDRESS", "XDG_RUNTIME_DIR", "XDG_SESSION_TYPE", "XDG_CURRENT_DESKTOP", "WAYLAND_DISPLAY", "HOME", "LANG", "LC_ALL"];
/** posrednikZGeslom: samo flatpak (iskanje, namestitev); odprt program dobi posrednika brez uporabniskega imena in gesla. */
export function okoljeZagona(e: NodeJS.ProcessEnv = process.env, posrednikZGeslom = false): NodeJS.ProcessEnv {
  const izid: NodeJS.ProcessEnv = { PATH: "/usr/local/bin:/usr/bin:/bin:/snap/bin" };
  for (const k of OKOLJE_ZAGONA) if (e[k]) izid[k] = posrednikZGeslom || !/_proxy$/i.test(k) ? e[k] : e[k]!.replace(/^((?:[a-z][\w+.-]*:\/\/)?)[^/]*@/i, "$1");
  // brez map Flatpak in Snap gtk-launch najdenega programa ne bi nasel
  izid.XDG_DATA_DIRS = mapeProgramov(e.HOME || homedir()).map((m) => path.dirname(m)).join(":");
  // GLib isce XDG_DATA_HOME pred XDG_DATA_DIRS: ista prva mapa kot pri branju, sicer bi ob podvojenem id zagnal drug vnos, kot ga je Lina pokazala
  izid.XDG_DATA_HOME = path.dirname(uporabniskeMape(e.HOME || homedir())[0]!);
  return izid;
}

/**
 * Uporabniske mape z vnosi .desktop (vanje lahko pise vsak program lastnika): XDG_DATA_HOME, ce je drugje, privzeta ~/.local/share
 * (gtk-launch brez XDG_DATA_HOME bere to) in uporabniski izvoz Flatpak.
 */
export function uporabniskeMape(dom = homedir(), dataHome = process.env.XDG_DATA_HOME): string[] {
  const privzeta = path.join(dom, ".local/share");
  return [
    ...(dataHome && path.isAbsolute(dataHome) && path.resolve(dataHome) !== privzeta ? [path.join(dataHome, "applications")] : []),
    path.join(privzeta, "applications"),
    path.join(privzeta, "flatpak/exports/share/applications"),
  ];
}

/** Mape z vnosi .desktop; uporabniske prve (njihov vnos istega id ima prednost). */
export function mapeProgramov(dom = homedir(), dataHome = process.env.XDG_DATA_HOME): string[] {
  return [
    ...uporabniskeMape(dom, dataHome),
    "/usr/local/share/applications",
    "/usr/share/applications",
    "/var/lib/flatpak/exports/share/applications",
    "/var/lib/snapd/desktop/applications",
  ];
}

/** Storitve D-Bus v uporabniskih mapah (vodilo jih isce po Name=, ne po imenu datoteke): Name -> opis za potrditev; nejasno = kaj ni berljivo. */
async function storitveDBus(mape: readonly string[]): Promise<{ imena: Map<string, string>; nejasno: string | null }> {
  const imena = new Map<string, string>();
  let nejasno: string | null = null;
  for (const m of mape) {
    const mapa = path.join(path.dirname(m), "dbus-1", "services");
    for (const f of (await readdir(mapa).catch(() => [] as string[])).filter((x) => x.endsWith(".service"))) {
      const pot = path.join(mapa, f);
      const v = await readFile(pot, "utf8").catch(() => null);
      const ime = v && /^Name=(.*)$/m.exec(v)?.[1]?.trim();
      if (!v || !ime) { nejasno ??= `D-Bus: neberljiva storitev ${pot}`; continue; }
      const polje = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(v)?.[1]?.trim();
      imena.set(ime, `D-Bus ${pot}: Exec=${polje("Exec") ?? ""}${polje("SystemdService") ? `; SystemdService=${polje("SystemdService")}` : ""}`);
    }
  }
  return { imena, nejasno };
}

/** Programi iz .desktop (Type=Application, brez NoDisplay/Hidden); manjkajoča ali neberljiva mapa se preskoči. */
export async function preberiPrograme(mape: readonly string[] = mapeProgramov(), uporabniske = uporabniskeMape().length): Promise<Program[]> {
  const ven = new Map<string, Program>();
  // uporabniske mape so prve: id -> surov Exec (z oznakami, ki zahtevajo potrditev)
  const uporabniski = new Map<string, string>();
  const dbus = await storitveDBus(mape.slice(0, uporabniske));
  // programi (realpath), ki jih ponujajo sistemski vnosi, in uporabniski vnosi, ki se odlocijo po njih
  const sistemski = new Set<string>();
  const odlozeni: Array<[Program, string]> = [];
  for (const [st, mapa] of mape.entries()) {
    const imena = await readdir(mapa).catch(() => [] as string[]);
    for (const f of imena.filter((x) => x.endsWith(".desktop")).sort()) {
      const id = f.slice(0, -".desktop".length);
      const exec = uporabniski.get(id);
      if (ven.has(id) && st < uporabniske) continue;
      const vsebina = await readFile(path.join(mapa, f), "utf8").catch(() => "");
      const vnos = vsebina.split(/^\[/m).find((d) => d.startsWith("Desktop Entry]")) ?? "";
      const polje = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(vnos)?.[1]?.trim();
      if (st >= uporabniske) {
        const prog = await programSistema(polje("Exec") ?? "");
        if (prog) sistemski.add(prog);
      }
      if (ven.has(id)) {
        // sistemski vnos z istim id: gtk-launch zazene uporabniskega
        if (exec !== undefined) ven.get(id)!.potrditev ??= exec;
        continue;
      }
      // tudi skrit ali nepopoln uporabniski vnos prekrije sistemskega z istim id
      if (st < uporabniske && exec === undefined) {
        // Path= (delovna mapa) in Terminal=true spremenita zagon: del niza, na katerega se veze »da«
        const oznake = [polje("DBusActivatable") === "true" ? "DBusActivatable=true" : "", polje("SystemdService") ? `SystemdService=${polje("SystemdService")}` : "",
          polje("Path") ? `Path=${polje("Path")}` : "", polje("Terminal") === "true" ? "Terminal=true" : ""].filter(Boolean);
        uporabniski.set(id, `${oznake.length ? `${oznake.join("; ")}; Exec=` : ""}${polje("Exec") ?? ""}`);
      }
      const ime = polje("Name");
      if (!ime || polje("NoDisplay") === "true" || polje("Hidden") === "true" || (polje("Type") ?? "Application") !== "Application") continue;
      // opis za iskanje po namenu: GenericName, Comment, Keywords brez prevodov (prevodi dajo lazne zadetke, npr. »sonrisa«)
      const sistemskiVnos = /(?:^|;)(?:Settings|System|PackageManager|Security|Monitor|TerminalEmulator)(?:;|$)/.test(polje("Categories") ?? "") ||
        /settings|discover|diskutility|timeshift|backup|terminal|konsole|synaptic|gparted|software|update|mintinstall/i.test(id);
      const opis = sistemskiVnos ? "" : [...vnos.matchAll(/^(?:GenericName|Comment|Keywords)=(.*)$/gm)].map((x) => x[1].trim()).join(" ").toLowerCase();
      const p: Program = opis ? { id, ime, opis } : { id, ime };
      const ue = uporabniski.get(id);
      if (ue !== undefined) {
        if (st >= uporabniske || !dovoljenExec(ue)) p.potrditev = ue;
        else odlozeni.push([p, ue]);
      } else if (polje("DBusActivatable") === "true") {
        const sv = dbus.imena.get(id) ?? dbus.nejasno;
        if (sv) p.potrditev = sv;
      }
      ven.set(id, p);
    }
  }
  // brez potrditve samo program, ki ga sistem ze ponuja (isti realpath)
  for (const [p, ue] of odlozeni) {
    const prog = dovoljenExec(ue)!;
    if (!sistemski.has(await realpath(prog).catch(() => prog))) p.potrditev = ue;
  }
  return [...ven.values()];
}

type Zagon = (program: string, args: string[]) => Promise<void>;
type Iskanje = (izraz: string) => Promise<PonudbaNamestitve[]>;
type Ukaz = (program: string, args: string[]) => Promise<string>;
const privzetUkaz: Ukaz = (program, args) =>
  new Promise((res, rej) => execFile(program, args, { timeout: 30_000, maxBuffer: 4 * 1024 * 1024, env: okoljeZagona(process.env, true) }, (e, out) => (e ? rej(e) : res(String(out)))));

// besedilo iz kataloga Flathub vidi lastnik v potrditvi: brez kontrolnih in smernih znakov in brez oklepajev (ime ne sme
// posnemati »(id)« v predogledu; pregled 20. 12. 2026), omejena dolzina
export const cisto = (s: string, n: number) => s.replace(/[^\p{L}\p{N} ._+,:–-]/gu, "").replace(/\s+/g, " ").trim().slice(0, n);

/** Flathub (lokalni katalog uporabnika): samo vrstice z veljavnim id; izraz brez stikal in lupine. */
export async function poisciNaFlathubu(izraz: string, ukaz: Ukaz = privzetUkaz): Promise<PonudbaNamestitve[]> {
  const q = izraz.trim();
  if (!q || q.length > 60 || q.startsWith("-") || !/^[\p{L}\p{N} ._-]+$/u.test(q)) return [];
  const izpis = await ukaz("/usr/bin/flatpak", ["search", "--columns=application,name,description", q]).catch(() => "");
  return izpis.split("\n").map((v) => v.split("\t")).filter((d) => ID_FLATPAK.test(d[0] ?? "") && d[1])
    // ime ne sme posnemati id-ja (»Firefox org.mozilla.firefox«): nizi oblike a.b.c iz imena ven, pravi id pove ponudba
    .slice(0, 10).map(([id, ime, opis]) => ({ id, ime: cisto(ime.replace(/[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+){2,}/gu, ""), 60), opis: cisto(opis ?? "", 120) }))
    .filter((p) => p.ime);
}

/** Namesti z Flathuba samo za uporabnika (--user: brez gesla in brez sudo), nato odpre (ce [lahko]). true / "namesceno" (ni odprt) / false. */
/** flatpak install z mejo casa; signal (/ustavi naloge) proces ustavi. */
export const zagonNamestitve = (signal?: AbortSignal): Zagon => (p, a) =>
  new Promise((res, rej) => execFile(p, a, { timeout: 20 * 60_000, maxBuffer: 16 * 1024 * 1024, signal, env: okoljeZagona(process.env, true) }, (e) => (e ? rej(e) : res())));

export async function namestiInOdpri(id: string, zagon?: Zagon, lahko: () => boolean | Promise<boolean> = () => true, signal?: AbortSignal): Promise<boolean | "namesceno"> {
  if (!ID_FLATPAK.test(id)) return false;
  try {
    await (zagon ?? zagonNamestitve(signal))("/usr/bin/flatpak", ["install", "--user", "--noninteractive", "-y", "flathub", id]);
  } catch {
    return false;
  }
  // lahko je lahko asinhron (»Ustavi vse« na racunalniku je zastavica na disku): prebere se tik pred zagonom programa
  return (await lahko()) && !signal?.aborted && (await odpriProgram(id, zagon)) ? true : "namesceno";
}
/**
 * Zazene in pocaka izhodno kodo (true samo ob 0). Ne execFile: odprti program podeduje njegovi cevi, zato bi cakal do roka, nato cevi
 * zaprl in program bi ob prvem izpisu koncal (SIGPIPE).
 */
export const pozeni = (program: string, args: string[], env: NodeJS.ProcessEnv = okoljeZagona(), rokMs = 15_000): Promise<boolean> =>
  new Promise((res) => {
    const p = spawn(program, args, { env, stdio: "ignore", detached: true });
    // samo ta proces (ne skupina): program, ki ga je ze odprl, ostane, ponovljen ukaz pa ne naredi dvojnika
    const ura = setTimeout(() => (p.kill(), p.unref(), res(false)), rokMs);
    p.once("error", () => (clearTimeout(ura), res(false)));
    p.once("exit", (koda) => (clearTimeout(ura), res(koda === 0)));
  });
export const privzetZagon: Zagon = async (program, args) => {
  if (!(await pozeni(program, args))) throw new Error("zagon ni uspel");
};

/** gtk-launch <id> v lastnikovi seji (okolje strežnika Line), brez lupine; false ob napaki. */
export async function odpriProgram(id: string, zagon: Zagon = privzetZagon): Promise<boolean> {
  if (id.startsWith("-")) return false;
  return zagon("/usr/bin/gtk-launch", [id]).then(() => true, () => false);
}

/** Celotna pot za nalogo s telefona: besedilo izida za lastnika. */
/** null = ni programa ne podobnega: ukaz ni bil za program (npr. »odpri poročilo«), naloga gre po običajni poti. */
export async function odpriProgramPoImenu(
  ime: string,
  odv: { programi?: () => Promise<Program[]>; zagon?: Zagon; izrecno?: boolean; lahko?: () => boolean; namen?: Namen; iskanje?: Iskanje; jezik?: () => Promise<"sl" | "en"> } = {},
): Promise<{ ok: boolean; besedilo: string; namesti?: PonudbaNamestitve } | null> {
  const isci = odv.iskanje ?? ((q: string) => poisciNaFlathubu(q));
  // id je v besedilu ponudbe: lastnik vidi, kdo program objavlja (ime iz kataloga lahko posnema znan program)
  const ponudi = (p: PonudbaNamestitve, uvod: string) => ({ ok: false, besedilo: `${uvod} Namestim program »${p.ime}« (${p.id}) s Flathuba? Potrdite na telefonu.`, namesti: p });
  if (odv.namen) {
    const n = NAMENI.find((x) => x.id === odv.namen)!;
    const [prvi, ...drugi] = najdiPoNamenu(odv.namen, (await (odv.programi ?? preberiPrograme)()).filter((p) => !p.potrditev));
    if (!prvi) {
      const id = ZA_NAMESTITEV[odv.namen];
      const p = (await isci(id).catch(() => [])).find((x) => x.id === id);
      return p ? ponudi(p, `Programa za ${n.ime} na računalniku ni.`) : { ok: false, besedilo: `Programa za ${n.ime} na računalniku ni.` };
    }
    if (odv.lahko && !odv.lahko()) return null;
    if (!(await odpriProgram(prvi.id, odv.zagon))) return { ok: false, besedilo: `${prvi.ime} je nameščen, a se ni odprl.` };
    // drugi samo z mocnim zadetkom (ime ali vec besed opisa); siroke besede (»text«, »image«) dajo nesmiselne predloge
    const mocni = new Set(najdiPoNamenu(odv.namen, drugi, 2).map((p) => p.id));
    const ostali = drugi.filter((p) => mocni.has(p.id)).slice(0, 3).map((p) => p.ime);
    const se = ostali.length === 1 ? "je še" : ostali.length === 2 ? "sta še" : "so še";
    return { ok: true, besedilo: ostali.length ? `Odprla sem ${prvi.ime}. Za ${n.ime} ${se}: ${ostali.join(", ")}.` : `Odprla sem ${prvi.ime}.` };
  }
  const { najden, predlogi } = najdiProgram(ime, await (odv.programi ?? preberiPrograme)());
  if (najden) {
    // telefon nima vprasanja s potrditvijo za ta vnos
    if (najden.potrditev) {
      const [ime_, exec] = [cisto(najden.ime, 60), prikazExec(najden.potrditev)];
      return { ok: false, besedilo: (await (odv.jezik ?? razresiJezikUporabnika)()) === "en"
        ? `"${ime_}" is a user entry (runs: ${exec ?? "(cannot be shown in full)"}), so I will not open it from the phone. Open it in Lina's window, where I ask you to confirm, or open it yourself.`
        : `»${ime_}« je uporabniški vnos (zažene: ${exec ?? "(ni mogoče pokazati v celoti)"}), zato ga s telefona ne odprem. Odprite ga v oknu Line, kjer vas vprašam za potrditev, ali sami.` };
    }
    if (odv.lahko && !odv.lahko()) return null;
    return (await odpriProgram(najden.id, odv.zagon))
      ? { ok: true, besedilo: `Odprla sem ${najden.ime}.` }
      : { ok: false, besedilo: `${najden.ime} je nameščen, a se ni odprl.` };
  }
  if (odv.izrecno && !/\s/.test(ime.trim())) {
    // ni namescen: ponudba s Flathuba samo za isto izgovorjeno ime (celo ime ali zadnji del id), nikoli priblizek ali prva beseda
    // (»Firefox Pro« ni Firefox); najprej zadetek, kjer se ujemata oba (pregled 20. 12. 2026)
    const q = izIzgovorjave(ime);
    const zadetki = await isci(ime).catch(() => []);
    const ime_ = (x: PonudbaNamestitve) => izIzgovorjave(x.ime) === q;
    const rep = (x: PonudbaNamestitve) => izIzgovorjave(x.id.split(".").at(-1) ?? "") === q;
    const p = zadetki.find((x) => ime_(x) && rep(x)) ?? zadetki.find((x) => ime_(x) || rep(x));
    if (p) return ponudi(p, `Programa »${ime}« na računalniku ni.`);
  }
  // brez besede »program« (samo »odpri X«) predlogov ni: »odpri porocilo« je naloga, ne program
  if (!predlogi.length || !odv.izrecno || /\s/.test(ime.trim())) return null;
  return { ok: false, besedilo: `Programa »${ime}« na računalniku ni. Podobni: ${predlogi.join(", ")}. Recite na primer »odpri ${predlogi[0]}«.` };
}
