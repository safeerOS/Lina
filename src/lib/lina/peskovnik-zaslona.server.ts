/**
 * N7 (0.2.64, lastnik 21. 12. 2026): programi na LININEM zaslonu tecejo v bwrap in lastnikovih datotek ne vidijo, dokler jih ne dovoli.
 * - osnova je obstojeci peskovnik nalog (claude-naloge.server.ts ovojPeskovnikaZaMapo): sistem samo za branje, domovi, diski, podatki Line,
 *   kljuci in prepovedane mape skriti; zapisljiv je samo zacasni dom. Dodano: vticnik X in vodilo Lininega zaslona;
 * - »dovoljeno« je ob zagonu prazna mapa. Dovoljena datoteka ali mapa se vanjo KOPIRA, zato jo tekoci program vidi brez ponovnega zagona;
 *   »samo branje« je vezano samo za branje. Izvirnik spremeni samo Lina, ce se medtem ni spremenil, prejsnja razlicica ostane v kopijah;
 * - v mape, v katere pise program (zacasni dom, »spreminjanje«), Lina ne gre nikoli po poti, ampak po rocajih (mapa-po-rocaju.server.ts):
 *   podtaknjena povezava ne preusmeri ne branja ne izbrisa. Vanje sama ne pise; kar program ne sme spremeniti (vnosi .desktop), je v svoji
 *   mapi, vezani samo za branje;
 * - nobena sprememba ne izgine tiho: kar ni slo v izvirnik (tudi nove, skrite in nepregledljive datoteke ter prenosi v zacasnem domu), gre
 *   ob koncu naloge v MAPA_NESHRANJENO, lastnik pa dobi pot; prenos, ki ga je narocil, gre po njegovem »Dovoli« v njegovo mapo za prenose;
 * - program ima svoj prostor PID (lastnikovih procesov ne vidi in jim ne poslje signala; s koncem peskovnika so gotovo vsi mrtvi) in Landlock
 *   (jedro 6.12+): abstraktnih vticnic zunaj peskovnika, tudi lastnikovega zaslona X, ne doseze;
 * - Lininega streznika program ne doseze (OVOJNICA): zahteva z 127.0.0.1 je brez lastnikovega gesla lastnikova seja. Tudi streznika adb (5037) ne:
 *   ta ukaze na povezanih napravah izvede brez gesla;
 * - program z lastnim profilom AppArmor (LibreOffice, Transmission) ostane pod njim; do zaslona in vodila pride cez posrednika v ovojnici;
 * - brez delujocega bwrap in brez znanih vrat Lininega streznika (PORT, NITRO_PORT) se program NE zazene.
 * Meje: isto jedro in isto omrezje (posta in koledar ga rabita): drugi strezniki na 127.0.0.1 so dosegljivi. Vrata so zaprta, samo ce jedro
 * pozna Landlock ABI 4 (6.7+); pravilo velja za stevilko vrat na vseh naslovih. Poti mimo njega
 * (filter v OVOJNICA) so zaprte na x86_64 in aarch64; 32-bitni program tam ne tece. Na jedru brez obsegov Landlock je lastnikov
 * zaslon dosegljiv, ce dovoli dostop po uporabniku (xhost +si:localuser, na Mintu privzeto); programi na Lininem zaslonu niso loceni med sabo.
 * Program s profilom, ki ga odpre drug program v svojem peskovniku, posrednika nima.
 * Komentarji brez sumnikov.
 */
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, constants, lstatSync, readdirSync, readFileSync, readlinkSync, type BigIntStats } from "node:fs";
import { appendFile, chmod, link, lstat, mkdir, open, readdir, readFile, readlink, realpath, rm, stat, statfs, symlink, unlink, writeFile, type FileHandle } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { vidniZnaki } from "./claude-naloge.ts";
import { kopijaPredPrepisom, NAJVEC_DATOTEKE } from "./kopije-prepisov.server.ts";
import { odpriMapo, odpriVMapi, odstrani, podmapa, poskusi, predah, premakni, tu, vMapi } from "./mapa-po-rocaju.server.ts";
import { obUstavitviZaslona } from "./navidezni-zaslon.server.ts";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import type { Platforma } from "./platforma.server.ts";
import { MAPA_PREJETIH_DATOTEK } from "./prejete-datoteke.server.ts";
import { zamenjajDatoteko } from "./store.server.ts";
import { jeDatotekaVaroval } from "./zaveza.ts";

export type Obseg = "branje" | "spreminjanje";
export type OdvisnostiPeskovnika = {
  /** Mape sistemskih vnosov programov (.desktop). */
  vnosi?: string[];
  /** Mapa profilov AppArmor. */
  profili?: string;
  najdi?: (ime: string) => string | null;
  platforma?: Platforma;
  dom?: string;
  /** Prosti bajti na disku mape (preizkus). */
  prosto?: (mapa: string) => Promise<number>;
};

const MAPA = "linin-zaslon-naloga";
/** Spremenjene kopije, ki niso sle v izvirnik (ustavljena naloga, spor, sesutje): lastnikovo delo se ne izbrise. */
export const MAPA_NESHRANJENO = "linin-zaslon-neshranjeno";
const NAJVEC_VNOSOV = 20_000;
const REZERVA_B = 500 * 1024 * 1024;

export type KodaDatoteke = "pot" | "ni" | "prepovedana" | "zunaj" | "vrsta" | "prevelika" | "prostor" | "spremenjena" | "napaka";
export const BESEDILA_PESKOVNIKA = {
  sl: {
    "ni-peskovnika": "Zaščita bwrap ni nameščena, zato programa na Lininem zaslonu nisem zagnala. Namestite jo sami: sudo apt install bubblewrap",
    "peskovnik-zaprt": "Zaščita bwrap se ne zažene, zato programa nisem zagnala. Na Ubuntu jo ustavi AppArmor; dovolite jo (velja za vse programe): sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0",
    "peskovnik-napaka": "Zaščita bwrap deluje, a programa vanjo nisem mogla zapreti, zato ga na Lininem zaslonu nisem zagnala.",
    "neznana-vrata": "Vrat svojega strežnika ne poznam (PORT ni nastavljen), zato jih programu ne morem zapreti in ga na Lininem zaslonu nisem zagnala. Zaprite Lino in jo znova odprite iz menija programov.",
    pot: "pot mora biti absolutna ali se začeti z ~/, brez .. in brez kontrolnih znakov",
    ni: "datoteke ali mape ni",
    prepovedana: "te poti Lina programom nikoli ne da (ključi, skrite mape, Linini podatki, profili brskalnikov ali prepovedana mapa)",
    zunaj: "pot ni v domači mapi ali na uporabniškem disku",
    vrsta: "to ni navadna datoteka ali mapa",
    prevelika: `mapa ima več kot ${NAJVEC_VNOSOV} vnosov`,
    prostor: "na disku ni dovolj prostora za kopijo",
    spremenjena: "datoteka ali mapa se je po potrditvi spremenila; dovoljenje je ugasnilo",
    napaka: "kopiranje ni uspelo",
    "ni-pospravljeno": "Kopij datotek z Lininega zaslona ni bilo mogoče pospraviti; ostale so v mapi ",
    prevelikih: (n: number) => `Večjih od 10 MB: ${n}. Sprememb v njih Lina ne zapiše v izvirnik; spremenjena kopija ostane v njeni mapi in pove, kje.`,
  },
  en: {
    "ni-peskovnika": "The bwrap protection is not installed, so I did not start the program on Lina's screen. Install it yourself: sudo apt install bubblewrap",
    "peskovnik-zaprt": "The bwrap protection does not start, so I did not start the program. On Ubuntu AppArmor stops it; allow it (applies to all programs): sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0",
    "peskovnik-napaka": "The bwrap protection works, but I could not put the program in it, so I did not start it on Lina's screen.",
    "neznana-vrata": "I do not know the port of my own server (PORT is not set), so I cannot close it to the program and did not start it on Lina's screen. Close Lina and open it again from the application menu.",
    pot: "the path must be absolute or start with ~/, without .. and without control characters",
    ni: "there is no such file or folder",
    prepovedana: "Lina never gives programs this path (keys, hidden folders, Lina's data, browser profiles or a forbidden folder)",
    zunaj: "the path is not in the home folder or on a user disk",
    vrsta: "this is not a regular file or folder",
    prevelika: `the folder has more than ${NAJVEC_VNOSOV} entries`,
    prostor: "there is not enough disk space for a copy",
    spremenjena: "the file or folder changed after the confirmation; the permission expired",
    napaka: "copying failed",
    "ni-pospravljeno": "The copies of files from Lina's screen could not be put away; they are still in the folder ",
    prevelikih: (n: number) => `Larger than 10 MB: ${n}. Lina does not write changes in them to the original; the changed copy stays in her folder and she tells you where.`,
  },
} as const;

const pod = (koren: string, p: string) => p === koren || p.startsWith(koren.endsWith("/") ? koren : `${koren}/`);
const kanon = (p: string) => realpath(p).catch(() => path.resolve(p));
const mape = (root: string) => {
  const koren = path.join(root, MAPA), v = (ime: string) => path.join(koren, ime);
  return { koren, dom: v("dom"), branje: v("branje"), spreminjanje: v("spreminjanje"), /** kopija v nastajanju */ priprava: v("priprava"), /** umaknjeno programu, se ne presojeno */ odklopljeno: v("odklopljeno"), /** Linini zapisi za zagon; program jih samo bere */ vnosi: v("vnosi") };
};
/** Mesti v peskovniku sta v njegovem /tmp, ne v zacasnem domu: bwrap bi mapo za vezavo sicer ustvaril cez povezavo, ki jo je tam pustil program. */
const DOVOLJENO = "/tmp/Dovoljeno", VNOSI = "/tmp/lina-vnosi";
/** Mapa dovoljenega, kot jo vidi program. */
const vPeskovniku = (o: Obseg) => path.join(DOVOLJENO, o === "branje" ? "samo-branje" : "spreminjanje");

/* ------------------------------------------------------------------ seja (en Linin zaslon) */

/** Kopija, kot jo je naredila Lina: dokler so i-vozel, cas spremembe (doloci ga jedro) in velikost isti, je program ni spremenil. */
type Kopija = { zg: string; ino: bigint; ctimeNs: bigint; size: bigint };
/** naloga: dovoljenje ugasne z nalogo, ki ga je dobila. Vidi ga vsak program na Lininem zaslonu (en zaslon, en zacasni dom). */
type Dovoljena = { id: string; naloga: string; pot: string; obseg: Obseg; mapa: boolean; kopije: Map<string, Kopija> };
/** programi: pid zunanjega bwrap -> cas zagona (ponovno uporabljen pid se ne ubije). */
type Seja = { dovoljene: Dovoljena[]; programi: Map<number, string>; preverjen: boolean; /** prenosi, ki jih lastnik ze ima v svoji mapi (kljucPrenosa) */ dostavljeno: Set<string> };
const seje = new Map<string, Seja>();
/** Kar je sla v MAPA_NESHRANJENO brez naloge, ki bi to povedala (ustavljen zaslon, ostanki po sesutju): pove ga prva naslednja naloga. */
const neprevzeto = new Map<string, Neshranjeno[]>();
/** Vsa dela nad mapo naloge tecejo zaporedno (ciscenje ob ustavitvi zaslona in nov zagon). */
let vrsta: Promise<unknown> = Promise.resolve();
function zaporedno<T>(delo: () => Promise<T>): Promise<T> {
  const p = vrsta.then(delo, delo);
  vrsta = p.catch(() => undefined);
  return p;
}
/** Za preizkuse in klicatelje, ki morajo pocakati ciscenje po ustavitvi zaslona. */
export const pocakajPeskovnik = (): Promise<unknown> => zaporedno(async () => undefined);

const imeMape = () => `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(3).toString("hex")}`;
const prazna = (pot: string) => readdir(pot).then((x) => !x.length, () => true);
/** Zacasna mapa naloge, brez tistega, kar caka na presojo (ce umik ni uspel, npr. poln disk). */
async function izbrisiMapoNaloge(root: string): Promise<void> {
  const m = mape(root);
  if (await prazna(m.odklopljeno)) return void (await vMapi(root, (r) => odstrani(r, MAPA)));
  await vMapi(m.koren, async (k) => {
    for (const ime of await readdir(m.koren)) if (ime !== path.basename(m.odklopljeno)) await odstrani(k, ime);
  });
}

async function odpriSejo(root: string): Promise<Seja> {
  const obstojeca = seje.get(root);
  if (obstojeca) return obstojeca;
  const m = mape(root);
  // ostanki po sesutju ali izhodu Line: spremenjenih kopij ni vec s cim primerjati, zato se ohrani vse iz »spreminjanje« in nove datoteke iz doma
  if (await lstat(m.koren).catch(() => null)) {
    await mkdir(m.odklopljeno, { recursive: true, mode: 0o700 });
    const ostanki = await pospravi(root, [], await preberiDovoljene(root)).catch(() => null);
    if (ostanki) neprevzeto.set(root, [...(neprevzeto.get(root) ?? []), ostanki]);
    await pocistiZacasne(root);
    await izbrisiMapoNaloge(root);
  }
  for (const p of Object.values(m)) await mkdir(p, { recursive: true, mode: 0o700 });
  await symlink(DOVOLJENO, path.join(m.dom, "Dovoljeno")).catch(() => undefined); // da jo clovek in program najdeta tudi v domaci mapi; tu programa se ni
  const s: Seja = { dovoljene: [], programi: new Map(), preverjen: false, dostavljeno: new Set() };
  seje.set(root, s);
  return s;
}

/** Polja /proc/<pid>/stat za imenom (0 = stanje, 1 = stars, 19 = cas zagona); null = procesa ni. */
const poljaProcesa = (pid: number): string[] | null =>
  poskusi(() => {
    const s = readFileSync(`/proc/${pid}/stat`, "utf8");
    const polja = s.slice(s.lastIndexOf(")") + 2).split(" ");
    return polja[0] === "Z" ? null : polja;
  });
const casZagona = (pid: number): string | null => poljaProcesa(pid)?.[19] ?? null;
/** Zabelezi (in pozneje konca) se samo neposredni otrok Line, ki je res bwrap: napacna stevilka nikoli ne zadene tujega procesa. */
const jeNasBwrap = (pid: number): boolean => poljaProcesa(pid)?.[1] === String(process.pid) && poskusi(() => readFileSync(`/proc/${pid}/comm`, "utf8")) === "bwrap\n";
/** Zivi peskovniki te seje: pid zunanjega bwrap. */
const zivi = (s: Seja): number[] => [...s.programi].filter(([pid, cas]) => casZagona(pid) === cas).map(([pid]) => pid);
/** Prvi proces prostora PID peskovnika in vsi v njem (tudi odcepljeni); jedro ob njegovem koncu najprej konca vse druge. */
function notranji(zunanji: number): { prvi: number; vsi: number[] } | null {
  try {
    const prvi = Number(readFileSync(`/proc/${zunanji}/task/${zunanji}/children`, "utf8").trim().split(" ")[0]);
    const prostor = readlinkSync(`/proc/${prvi}/ns/pid`);
    if (!prvi || prostor === readlinkSync("/proc/self/ns/pid")) return null;
    return { prvi, vsi: readdirSync("/proc").filter((p) => /^\d+$/.test(p)).map(Number).filter((p) => {
      try {
        return readlinkSync(`/proc/${p}/ns/pid`) === prostor;
      } catch {
        return false;
      }
    }) };
  } catch {
    return null;
  }
}
const signal = (pidi: number[], s: NodeJS.Signals) => pidi.forEach((p) => {
  try {
    process.kill(p, s);
  } catch {
    /* ze koncal */
  }
});
const pocakajDa = async (pogoj: () => boolean, ms: number) => {
  for (let i = 0; i < ms / 50 && !pogoj(); i++) await new Promise((r) => setTimeout(r, 50));
};
/** Vsi programi v peskovniku koncajo: najprej lepo (shranijo), nato gotovo. */
async function koncajPrograme(s: Seja): Promise<void> {
  const p = zivi(s).map((z) => ({ z, n: notranji(z) }));
  signal(p.flatMap((x) => x.n?.vsi ?? []), "SIGTERM");
  await pocakajDa(() => !zivi(s).length, 3000);
  signal(zivi(s), "SIGKILL"); // --die-with-parent: z zunanjim bwrap umre prvi proces prostora in z njim vsi
  await pocakajDa(() => !zivi(s).length && p.every((x) => !x.n || casZagona(x.n.prvi) === null), 5000);
  s.programi.clear();
}

/** Konec Lininega zaslona: programi se koncajo, kar ni slo v izvirnik, ostane v MAPA_NESHRANJENO, zacasni dom se izbrise. */
async function zapriSejo(root: string): Promise<void> {
  const s = seje.get(root);
  if (!s) return;
  await koncajPrograme(s);
  const n = await umakni(root, s, null);
  if (n) neprevzeto.set(root, [...(neprevzeto.get(root) ?? []), n]);
  seje.delete(root);
  await izbrisiMapoNaloge(root);
}
obUstavitviZaslona(() => {
  for (const root of seje.keys()) void zaporedno(() => zapriSejo(root)).catch(() => undefined);
});
// konec Line: asinhrono ciscenje ne tece vec. Programi umrejo z njo, mapo naloge presodi in pobrise naslednji zagon (odpriSejo)
process.once("exit", () => {
  for (const s of seje.values()) signal(zivi(s), "SIGKILL");
});

/* ------------------------------------------------------------------ zagon */

export type OkoljeZaslona = { env: NodeJS.ProcessEnv; /** Preverba ukaza: true samo ob izhodni kodi 0. */ preveri: (program: string, args: string[], env: NodeJS.ProcessEnv) => Promise<boolean> };

/**
 * Ovojnica programa v peskovniku (sistemski python3, ker tega bwrap in Node ne znata):
 * - Landlock (jedro 6.12+, ABI 6): abstraktna vticnica in signal zunaj peskovnika nista dosegljiva. Jedro brez teh obsegov: meja iz glave datoteke;
 * - zivi, dokler zivi kateri od potomcev: gtk-launch se konca, program ostane, z njegovim koncem pa bi bwrap ugasnil ves prostor PID;
 * - na rocaj 3 (ce je vticnica Line) napise izhodno kodo zacetnega programa; sama konca z njo ali s kodo zadnjega potomca, ki ni uspel;
 * - vrata Lininega streznika in adb (1. argument, z vejicami) so programu zaprta: Landlock (ABI 4) dovoli povezavo TCP na vsa druga. Poti mimo pravila zapre
 *   filter seccomp: MPTCP in SMC (izmerjeno, jedro 7.0), TCP Fast Open brez connect() in TCP_ULP »smc« (starejsa jedra); io_uring in klici tuje
 *   arhitekture bi obsli filter. Program dobi napako »ni podprto« in uporabi navaden TCP;
 * - posrednik (pari pot, izvirnik do »--«): na obicajni poti odpre svoj vticnik in posreduje bajte ter rocaje. Rabi ga program z lastnim profilom
 *   AppArmor, ki do vticnika iz drugega prostora priklopov ne sme. Izvirnik (vodilo dostopnosti) lahko nastane pozneje.
 */
const OVOJNICA = `
import ctypes, os, signal, stat, struct, sys
k = sys.argv.index("--")
zaprta, poti, ukaz = {int(v) for v in sys.argv[1].split(",") if v}, sys.argv[2:k], sys.argv[k + 1:]
# pred prvim lastnim vticnikom, ki bi sicer lahko dobil stevilko 3
try: javi = 3 if stat.S_ISSOCK(os.fstat(3).st_mode) else None
except OSError: javi = None
if javi: os.set_inheritable(3, False)
c = ctypes.CDLL(None, use_errno=True)
abi = c.syscall(444, None, 0, 1)
tcp, obseg = 2 if zaprta and abi >= 4 else 0, 3 if abi >= 6 else 0
if tcp or obseg:
    a = struct.pack("QQQ", 0, tcp, obseg)
    f = c.syscall(444, a, len(a), 0)
    if f < 0: sys.exit(126)
    for v in range(1, 65536) if tcp else ():
        if v not in zaprta and c.syscall(445, f, 2, struct.pack("QQ", 2, v), 0): sys.exit(126)
    if c.prctl(38, 1, 0, 0, 0) or c.syscall(446, f, 0): sys.exit(126)
    os.close(f)
stroj = {"x86_64": (0xC000003E, 41, 44, 46, 307, 54), "aarch64": (0xC00000B7, 198, 206, 211, 269, 208)}.get(os.uname().machine)
if tcp and stroj:
    arh, vtic, poslji, spor, spori, moznost = stroj
    # pogoji (argument, 21 je / 53 vsaj / 69 ima bit, vrednost) in errno, ce veljajo vsi; argument -1 je stevilka klica
    zapri = (((-1, 53, 1 << 30), 38), ((-1, 21, 425), 38), # x32, io_uring_setup
        ((-1, 21, vtic), (0, 21, 43), 93), ((-1, 21, vtic), (2, 53, 256), 93), # AF_SMC; IPPROTO_SMC in IPPROTO_MPTCP
        ((-1, 21, poslji), (3, 69, 1 << 29), 95), ((-1, 21, spor), (2, 69, 1 << 29), 95), ((-1, 21, spori), (3, 69, 1 << 29), 95), # MSG_FASTOPEN
        ((-1, 21, moznost), (1, 21, 6), (2, 21, 31), 92)) # TCP_ULP
    f = [(32, 0, 0, 4), (21, 1, 0, arh), (6, 0, 0, 0x50000 | 38)]
    for *pogoji, napaka in zapri:
        for i, (n, op, v) in enumerate(pogoji): f += (32, 0, 0, 16 + 8 * n if n >= 0 else 0), (op, 0, 2 * (len(pogoji) - i) - 1, v)
        f.append((6, 0, 0, 0x50000 | napaka))
    f = b"".join(struct.pack("HBBI", *x) for x in (*f, (6, 0, 0, 0x7FFF0000)))
    b = ctypes.create_string_buffer(f)
    if c.prctl(22, 2, struct.pack("HP", len(f) // 8, ctypes.addressof(b))): sys.exit(126)
mostovi = []
if poti:
    import socket, threading, time
    def pretok(x, y):
        try:
            while True:
                b, r, _, _ = socket.recv_fds(x, 1 << 18, 253)
                if not b: break
                try: n = socket.send_fds(y, [b], r) if r else 0
                finally:
                    for i in r: os.close(i)
                y.sendall(memoryview(b)[n:])
        except OSError: pass
        for s, kako in ((y, socket.SHUT_WR), (x, socket.SHUT_RD)):
            try: s.shutdown(kako)
            except OSError: pass
    def zveza(a, izvirnik):
        with a, socket.socket(socket.AF_UNIX) as b:
            try: b.connect(izvirnik)
            except OSError: return
            nazaj = threading.Thread(target=pretok, args=(b, a), daemon=True)
            nazaj.start()
            pretok(a, b)
            nazaj.join()
    def sprejmi(s, izvirnik):
        while True:
            try: a = s.accept()[0]
            except OSError: time.sleep(0.1)
            else: threading.Thread(target=zveza, args=(a, izvirnik), daemon=True).start()
    for pot, izvirnik in zip(poti[::2], poti[1::2]):
        os.makedirs(os.path.dirname(pot), 0o700, True)
        s = socket.socket(socket.AF_UNIX)
        s.bind(pot)
        s.listen(64)
        mostovi.append((s, izvirnik))
c.prctl(36, 1)
signal.signal(signal.SIGTERM, signal.SIG_IGN)
prvi = os.fork()
if not prvi:
    signal.signal(signal.SIGTERM, signal.SIG_DFL)
    try: os.execvp(ukaz[0], ukaz)
    except OSError: os._exit(127)
for m in mostovi: threading.Thread(target=sprejmi, args=m, daemon=True).start()
prva = zadnja = 0
while True:
    try: p, s = os.wait()
    except ChildProcessError: break
    k = os.waitstatus_to_exitcode(s)
    k = 128 - k if k < 0 else k
    if p == prvi:
        prva = k
        if javi: os.write(3, b"%d\\n" % k)
    elif k: zadnja = k
os._exit(prva or zadnja)
`;

/** Vrata Lininega streznika, kot jih doloci zagon (scripts/start.mjs, lupina); prazno = neznana, programa ne zazeni. */
const vrataStreznika = (e: NodeJS.ProcessEnv = process.env): number[] => [...new Set([e.PORT, e.NITRO_PORT].map(Number))].filter((n) => Number.isInteger(n) && n > 0 && n < 65536);
type IzvediPoskus = (program: string, args: string[], o: { timeout: number; env: NodeJS.ProcessEnv }) => Promise<unknown>;
/**
 * Zakaj bwrap na tem racunalniku ne dela (kljuc BESEDILA_PESKOVNIKA); null = dela. Obstoj programa ni dovolj: sistem mu lahko ne pusti uporabniskih
 * imenskih prostorov (Ubuntu 24.04, AppArmor), zato kratek poskus z istimi prostori kot pravi zagon.
 */
export const razlogBrezBwrap = async (bwrap: string | null, izvedi: IzvediPoskus = promisify(execFile)) =>
  !bwrap ? "ni-peskovnika"
    : izvedi(bwrap, ["--die-with-parent", "--unshare-user", "--unshare-pid", "--unshare-ipc", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--", "/usr/bin/true"], { timeout: 5000, env: { PATH: "/usr/bin:/bin" } })
      .then(() => null, () => "peskovnik-zaprt" as const);
/** Zakaj pripraviZagon programa ni pripravil (kljuc BESEDILA_PESKOVNIKA). */
export const razlogBrezZagona = async (k: { program: (ime: string) => string | null; izvedi: IzvediPoskus }) =>
  vrataStreznika().length ? (await razlogBrezBwrap(k.program("bwrap"), k.izvedi)) ?? "peskovnik-napaka" : "neznana-vrata";
/** Streznik adb na tem racunalniku. */
const VRATA_ADB = 5037;
/** Izvirni vticniki zaslona in vodila v peskovniku s posrednikom. */
const IZVIRNIKI = "/tmp/.izvirniki";
/**
 * Vezave Lininega zaslona za ovojem naloge: vticnik X, piskotek, vodilo (samo branje: vticnik za povezavo ne rabi zapisa) in »dovoljeno«.
 * `posrednik`: na obicajnih poteh jih odpre ovojnica (glej OVOJNICA).
 */
async function ovoj(root: string, env: NodeJS.ProcessEnv, odv: OdvisnostiPeskovnika, posrednik: boolean): Promise<string[] | null> {
  const m = mape(root);
  const { ovojPeskovnikaZaMapo } = await import("./claude-naloge.server.ts");
  const osnova = await ovojPeskovnikaZaMapo(root, { najdi: odv.najdi, platforma: odv.platforma }, m.dom, { skrijDom: odv.dom ?? homedir() });
  const st = /^:(\d{1,5})(?:\.\d+)?$/.exec(env.DISPLAY ?? "")?.[1];
  if (!osnova || !st) return null;
  // brez --unshare-net (posta, koledar); --unshare-pid ostane: PID okna Lina dobi od streznika X, ki ga vidi v svojem prostoru
  const jedro = osnova.slice(0, osnova.lastIndexOf("--chdir")).filter((a) => a !== "--unshare-net");
  const x = `/tmp/.X11-unix/X${st}`, run = env.XDG_RUNTIME_DIR;
  const vMostu = path.join(IZVIRNIKI, "run");
  const mostovi = posrednik ? [[x, path.join(IZVIRNIKI, "x")], ...(run ? ["bus", `at-spi/bus_${st}`].map((v) => [path.join(run, v), path.join(vMostu, v)]) : [])].flat() : [];
  const nastavi = { DISPLAY: env.DISPLAY, XAUTHORITY: env.XAUTHORITY, DBUS_SESSION_BUS_ADDRESS: env.DBUS_SESSION_BUS_ADDRESS };
  return [
    jedro[0]!, "--unshare-user", ...jedro.slice(1),
    "--ro-bind-try", x, posrednik ? path.join(IZVIRNIKI, "x") : x,
    ...(env.XAUTHORITY ? ["--ro-bind", env.XAUTHORITY, env.XAUTHORITY] : []),
    ...(run ? ["--ro-bind-try", run, posrednik ? vMostu : run] : []),
    "--ro-bind", m.vnosi, VNOSI, "--ro-bind", m.branje, vPeskovniku("branje"), "--bind", m.spreminjanje, vPeskovniku("spreminjanje"),
    "--perms", "0700", "--dir", "/tmp/run",
    ...Object.entries(nastavi).flatMap(([k, v]) => (v ? ["--setenv", k, v] : [])),
    "--chdir", m.dom, "--", "/usr/bin/python3", "-I", "-c", OVOJNICA, [...vrataStreznika(), VRATA_ADB].join(","), ...mostovi, "--",
  ];
}

const OFFICE = String.raw`(?:libreoffice|soffice|loffice|lowriter|localc|loimpress|lodraw|lobase|lomath)[\d.]*`;
/**
 * Zastavice programov (ime, zastavice):
 * - Chromium dostopnosti sam ne vklopi: brez zastavice je njegovo okno za Lino brez elementov (izmerjeno, Chrome 159);
 * - LibreOffice: vsak zagon ima svoj profil v /tmp svojega peskovnika. Skupnega v zacasnem domu bi dva hkratna zagona prepisovala drug drugemu in
 *   ponujala »obnovitev« dokumenta, ki je odprt v prvem. --nologo izklopi tudi »Namig dneva«, ki bi bil sicer pred vsakim dokumentom.
 */
const ZASTAVICE: ReadonlyArray<readonly [string, readonly string[]]> = [
  [String.raw`(?:google-chrome|chromium|brave-browser|microsoft-edge|vivaldi|opera)[a-z-]*`, ["--force-renderer-accessibility"]],
  [OFFICE, ["-env:UserInstallation=file:///tmp/libreoffice", "--nologo", "--norestore"]],
];
/**
 * Argumenti programa; vnos za gtk-launch dobi po potrebi Linino kopijo (program je ne more spremeniti): z zastavicami in brez dveh vrstic. Aktivacije
 * prek D-Bus (npr. koledar GNOME) na Lininem vodilu ni, program bi se »zagnal« brez okna; StartupNotify brez lastnikovega klika nosi cas 0, okna s
 * takim casom pa upravljalnik ne postavi v ospredje (izmerjeno: LibreOffice, kalkulator GNOME).
 */
async function prilagodi(program: string, args: string[], linini: string, vnosi: string[]): Promise<string[]> {
  const ime = path.basename(program);
  const z = ZASTAVICE.find(([p]) => new RegExp(`^${p}$`).test(ime));
  if (z) return [...z[1], ...args];
  const id = (args[0] ?? "").replace(/\.desktop$/, "");
  if (ime !== "gtk-launch" || !/^[A-Za-z0-9._-]+$/.test(id)) return args;
  for (const m of vnosi) {
    const vnos = await readFile(path.join(m, `${id}.desktop`), "utf8").catch(() => null);
    if (vnos === null) continue;
    const nov = ZASTAVICE.reduce((v, [p, zast]) => v.replace(new RegExp(String.raw`^(Exec=(?:/\S*/)?${p})(?=\s|$)`, "gm"), `$1 ${zast.join(" ")}`), vnos.replace(/^(?:DBusActivatable|StartupNotify)=.*\n?/gm, ""));
    if (nov !== vnos) {
      const cilj = path.join(linini, "applications");
      await mkdir(cilj, { recursive: true, mode: 0o700 });
      await writeFile(path.join(cilj, `${id}.desktop`), nov, { mode: 0o600 });
    }
    break;
  }
  return args;
}
/** Programi z lastnim profilom AppArmor (ime programa ali vnosa, datoteka profila): dobijo posrednika. Profil ostane pripet, program na svoji poti. */
const PROFILI: ReadonlyArray<readonly [RegExp, string]> = [
  [new RegExp(`^${OFFICE}`), "usr.lib.libreoffice.program.oosplash"],
  [/^transmission-(?:gtk|qt)/i, "transmission"],
];
const sProfilom = (program: string, args: readonly string[], profili: string): boolean => {
  const ime = path.basename(program) === "gtk-launch" ? (args[0] ?? "") : path.basename(program);
  return PROFILI.some(([v, p]) => v.test(ime) && poskusi(() => lstatSync(path.join(profili, p))) !== null);
};

export type ZagonPeskovnika = { program: string; args: string[]; env: NodeJS.ProcessEnv };
/**
 * Ukaz za zagon programa na Lininem zaslonu v peskovniku; null = program se NE zazene (razlogBrezZagona). `okolje.env` je ozko
 * okolje Lininega zaslona (upravljanje-zaslona.server.ts ozkoOkolje), nikoli process.env.
 */
export function pripraviZagon(root0: string, program: string, args: string[], okolje: OkoljeZaslona, odv: OdvisnostiPeskovnika = {}): Promise<ZagonPeskovnika | null> {
  if (!vrataStreznika().length) return Promise.resolve(null);
  return zaporedno(async () => {
    const root = await kanon(root0);
    const s = await odpriSejo(root);
    const { dom, vnosi } = mape(root);
    // XDG_RUNTIME_DIR vodila je v peskovniku samo za branje: program dobi svojega; vodilo najde po naslovu
    const env: NodeJS.ProcessEnv = {
      ...okolje.env, HOME: dom, XDG_CONFIG_HOME: path.join(dom, ".config"), XDG_DATA_HOME: path.join(dom, ".local", "share"), XDG_CACHE_HOME: path.join(dom, ".cache"), XDG_RUNTIME_DIR: "/tmp/run",
      XDG_DATA_DIRS: `${VNOSI}:${okolje.env.XDG_DATA_DIRS || "/usr/local/share:/usr/share"}`,
      // svoj prostor IPC: deljeni pomnilnik X (MIT-SHM) ne dela; dostopnost izrecno (Thunderbird in Qt je sicer ne vklopita)
      QT_X11_NO_MITSHM: "1", GTK_A11Y: "atspi", GNOME_ACCESSIBILITY: "1", QT_LINUX_ACCESSIBILITY_ALWAYS_ON: "1",
      // Linino vodilo storitve dconf nima, zato bi se vsaka sprememba nastavitve povrnila (koledar ni preklopil pogleda): nastavitve v datoteki
      GSETTINGS_BACKEND: "keyfile",
    };
    const o = await ovoj(root, okolje.env, odv, sProfilom(program, args, odv.profili ?? "/etc/apparmor.d"));
    if (!o) return null;
    const [bwrap, ...rep] = o as [string, ...string[]];
    if (!s.preverjen && !(await okolje.preveri(bwrap, [...rep, "/usr/bin/true"], env))) return null;
    s.preverjen = true;
    return { program: bwrap, args: [...rep, program, ...(await prilagodi(program, args, vnosi, odv.vnosi ?? ["/usr/local/share/applications", "/usr/share/applications"]))], env };
  });
}

/** Po zagonu: pid odcepljenega bwrap. Zivi, dokler zivi kateri od programov v njem. */
export function zabeleziZagon(root0: string, pid: number): Promise<void> {
  const cas = jeNasBwrap(pid) ? casZagona(pid) : null; // takoj: v vrsti bi pid lahko ze dobil drug proces
  return zaporedno(async () => {
    const s = seje.get(await kanon(root0));
    if (s && cas) s.programi.set(pid, cas);
  });
}

/**
 * Zazene pripravljen ukaz in ga zabelezi. `caka`: zaganjalnik (gtk-launch) mora koncati s kodo 0. »odprto« = `odprlo` vidi novo okno (ali nov
 * naslov: program je delo predal ze odprtemu), »tece« = okna v roku se ni, »ni« = ni se zagnal ali se je koncal brez okna.
 */
export async function zazeniVPeskovniku(root0: string, z: ZagonPeskovnika, caka: boolean, odprlo: () => Promise<boolean> = async () => false, rokMs = 10_000): Promise<"odprto" | "tece" | "ni"> {
  const p = spawn(z.program, z.args, { env: z.env, stdio: ["ignore", "ignore", "ignore", "pipe"], detached: true });
  let koda: number | null = null, prva: number | null = null;
  const konec = new Promise<void>((r) => { p.once("exit", (k) => ((koda = k ?? 1), r())); p.once("error", () => ((koda = 1), r())); });
  const cev = p.stdio[3] as NodeJS.ReadableStream & { unref?: () => void };
  const zaganjalnik = new Promise<void>((r) => cev.once("data", (d: Buffer) => ((prva = Number(String(d).trim())), r())));
  cev.once("error", () => undefined);
  if (p.pid) await zabeleziZagon(root0, p.pid);
  const premor = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  if (caka) {
    await Promise.race([zaganjalnik, konec, premor(15_000)]);
    if (prva !== 0 && koda !== 0) {
      p.kill("SIGKILL"); // zaganjalnik visi ali ni uspel
      return "ni";
    }
  }
  p.unref();
  cev.unref?.();
  for (const rok = performance.now() + rokMs; performance.now() < rok; ) {
    if (await odprlo()) return "odprto";
    if (koda !== null) {
      await premor(300); // okno prvega primerka se morda se rise
      return (await odprlo()) ? "odprto" : "ni";
    }
    await Promise.race([konec, premor(200)]);
  }
  return "tece";
}

/* ------------------------------------------------------------------ dovoljenje za datoteko */

const SKRIVNOST = /^(?:id_(?:rsa|dsa|ecdsa|ed25519)(?:\..+)?|.+\.(?:pem|key|p12|pfx|jks|keystore|gpg|asc|kdbx|tfvars|tfstate(?:\.backup)?)|credentials.*\.json|secrets?\..+|wallet\.dat)$/i;
/** Datoteke profila brskalnika ali poste: njihova mapa se ne dovoli, tudi ce ni skrita (npr. kopija profila). */
const PROFIL = /^(?:key[34]\.db|logins\.json|cookies(?:\.sqlite)?|login data|web data|local state|places\.sqlite|cert9\.db)$/i;
/** samo ti koreni so lastnikovi; sistem program ze vidi, /proc in /run nikoli */
const KORENI = ["/home", "/media", "/mnt", "/srv"];

export type PredlogDatoteke = { pot: string; obseg: Obseg; mapa: boolean; datotek: number; bajtov: number; /** skrite, skrivne in povezave: niso kopirane */ izpuscenih: number; /** datotek nad mejo kopij: spremembe v njih Lina ne zapise v izvirnik */ prevelikih: number; odtis: string };
type Vnos = { rel: string; mapa: boolean; velikost: number; cas: number; ino: number };

const jePrepovedana = async (root: string, prava: string, odv: OdvisnostiPeskovnika, obseg: Obseg): Promise<"prepovedana" | "zunaj" | null> => {
  const dom = await kanon(odv.dom ?? homedir());
  const { mejeOrodijOrkestratorja } = await import("./claude-naloge.server.ts");
  const m = await mejeOrodijOrkestratorja(root);
  if (m.razlog) return "prepovedana"; // nepotrjen seznam prepovedanih map: ne ve se, kaj je prepovedano
  // priponka, ki jo je lastnik poslal Lini (neposreden otrok te mape), je edina izjema v podatkih Line, samo za branje
  if (obseg === "branje" && path.dirname(prava) === path.join(m.podatki, MAPA_PREJETIH_DATOTEK) && !path.basename(prava).startsWith(".") && !SKRIVNOST.test(path.basename(prava))) return null;
  if ([dom, m.podatki, ...m.prepovedane].some((x) => pod(prava, x))) return "prepovedana";
  if ([m.podatki, ...m.prepovedane, path.join(dom, "snap")].some((x) => pod(x, prava))) return "prepovedana";
  if (!pod(dom, prava) && !KORENI.some((k) => prava.startsWith(`${k}/`))) return "zunaj";
  const ime = path.basename(prava);
  const deli = (pod(dom, prava) ? path.relative(dom, prava) : prava).split("/");
  return deli.some((d) => d.startsWith(".")) || SKRIVNOST.test(ime) || jeDatotekaVaroval(prava) ? "prepovedana" : null;
};

/** Seznam vnosov (datoteka = en vnos z imenom); povezavam se ne sledi. */
async function preglej(prava: string): Promise<{ mapa: boolean; vnosi: Vnos[]; izpuscenih: number } | KodaDatoteke> {
  const st = await lstat(prava).catch(() => null);
  if (!st) return "ni";
  const vnos = (rel: string, s: typeof st): Vnos => ({ rel, mapa: s.isDirectory(), velikost: s.isDirectory() ? 0 : s.size, cas: s.mtimeMs, ino: s.ino });
  if (st.isFile() && PROFIL.test(path.basename(prava))) return "prepovedana";
  if (st.isFile()) return { mapa: false, vnosi: [vnos(path.basename(prava), st)], izpuscenih: 0 };
  if (!st.isDirectory()) return "vrsta";
  const vnosi: Vnos[] = [];
  let izpuscenih = 0;
  const cakajo = [""];
  while (cakajo.length) {
    const rel = cakajo.pop()!;
    for (const ime of (await readdir(path.join(prava, rel))).sort()) {
      const r = path.join(rel, ime);
      const s = await lstat(path.join(prava, r)).catch(() => null);
      if (!s?.isDirectory() && PROFIL.test(ime)) return "prepovedana";
      if (!s || ime.startsWith(".") || SKRIVNOST.test(ime) || !(s.isFile() || s.isDirectory())) {
        izpuscenih++;
        continue;
      }
      if (vnosi.push(vnos(r, s)) > NAJVEC_VNOSOV) return "prevelika";
      if (s.isDirectory()) cakajo.push(r);
    }
  }
  return { mapa: true, vnosi, izpuscenih };
}
const odtisVnosov = (v: Vnos[]) => createHash("sha256").update(JSON.stringify(v.map((x) => [x.rel, x.mapa, x.velikost, x.cas, x.ino]))).digest("hex");

const jeProstor = async (mapa: string, bajtov: number, odv: OdvisnostiPeskovnika) =>
  (await (odv.prosto ?? (async (m: string) => { const s = await statfs(m); return s.bavail * s.bsize; }))(mapa).catch(() => 0)) >= bajtov + REZERVA_B;

/** Kaj bi lastnik dovolil: prava pot (po povezavah), obseg in velikost. Nicesar ne kopira. */
export async function predlogDatoteke(root0: string, surova: string, obseg: Obseg, odv: OdvisnostiPeskovnika = {}): Promise<PredlogDatoteke | { napaka: KodaDatoteke }> {
  const pot = surova.startsWith("~/") ? path.join(odv.dom ?? homedir(), surova.slice(2)) : surova;
  // tudi nevidni in smerni znaki: v vprasanju mora biti pot natanko taka, kot je
  if (!path.isAbsolute(pot) || vidniZnaki(surova) !== surova || /[\u0000-\u001f\u007f]/.test(surova) || surova.split("/").includes("..")) return { napaka: "pot" };
  const root = await kanon(root0);
  // po zapisu PRED dostopom do diska: odgovor ne izda, ali v skriti mapi kaj obstaja
  const poZapisu = await jePrepovedana(root, path.resolve(pot), odv, obseg);
  if (poZapisu) return { napaka: poZapisu };
  const prava = await realpath(pot).catch(() => null);
  if (!prava) return { napaka: "ni" };
  const z = await jePrepovedana(root, prava, odv, obseg);
  if (z) return { napaka: z };
  const p = await preglej(prava).catch(() => "napaka" as const);
  if (typeof p === "string") return { napaka: p };
  const bajtov = p.vnosi.reduce((v, x) => v + x.velikost, 0);
  if (!(await jeProstor(root, bajtov, odv))) return { napaka: "prostor" };
  return { pot: prava, obseg, mapa: p.mapa, datotek: p.vnosi.filter((v) => !v.mapa).length, bajtov, izpuscenih: p.izpuscenih, prevelikih: obseg === "spreminjanje" ? p.vnosi.filter((v) => v.velikost > NAJVEC_DATOTEKE).length : 0, odtis: odtisVnosov(p.vnosi) };
}

/**
 * Edina datoteka s tem imenom (velikost crk ni pomembna) tam, od koder jih Lina sme odpreti: lastnik je zapisal samo ime. Skritih map in povezav na mape
 * ne gleda, mape brez pravice za branje tudi ne (od tam nicesar ne odpre). Pregled, ki v roku ni koncan, ni dokaz: ne.
 */
export async function enolicnoIme(prava: string, signal?: AbortSignal, odv: { koreni?: readonly string[]; rokMs?: number } = {}): Promise<boolean> {
  const ime = (x: string) => x.normalize("NFC").toLowerCase(), iskano = ime(path.basename(prava)), rok = performance.now() + (odv.rokMs ?? 2000);
  const cakajo = [...new Set(odv.koreni ?? [await kanon(homedir()), ...KORENI])], obiskane = new Set<string>();
  let nasla = false;
  while (cakajo.length) {
    if (signal?.aborted || performance.now() > rok) return false;
    const mapa = cakajo.pop()!;
    if (obiskane.has(mapa)) continue;
    obiskane.add(mapa);
    const vnosi = await readdir(mapa, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => (["ENOENT", "EACCES", "ENOTDIR"].includes(e.code ?? "") ? [] : null));
    if (!vnosi) return false;
    for (const v of vnosi) {
      const pot = path.join(mapa, v.name);
      if (v.name.startsWith(".")) continue;
      if (v.isDirectory()) cakajo.push(pot);
      else if (pot === prava) nasla = true;
      else if (ime(v.name) === iskano) return false;
    }
  }
  return nasla;
}

/** Navadna datoteka na natanko tej kanonicni poti (povezava kjerkoli na poti = zavrnitev: prava pot odprtega rocaja je druga). */
async function odpriTocno(pot: string): Promise<FileHandle> {
  const h = await odpriBrezPovezave(pot, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    if (!(await h.stat()).isFile() || (await readlink(`/proc/self/fd/${h.fd}`)) !== pot) throw new Error("ni navadna datoteka na tej poti");
    return h;
  } catch (e) {
    await h.close();
    throw e;
  }
}
type Meja = { /** bajtov; kar je za njimi, se ne bere */ najvec?: number; signal?: AbortSignal };
/** Prebere datoteko (in jo prepise v `v`); vrne zgostitev. Ustavitev naloge branje prekine z napako. */
async function preberi(h: FileHandle, v?: FileHandle, { najvec = Infinity, signal }: Meja = {}): Promise<string> {
  const zg = createHash("sha256");
  const b = Buffer.alloc(1024 * 1024);
  for (let kje = 0; ; ) {
    signal?.throwIfAborted();
    const { bytesRead } = await h.read(b, 0, Math.min(b.length, najvec - kje), kje);
    if (!bytesRead) return zg.digest("hex");
    kje += bytesRead;
    zg.update(b.subarray(0, bytesRead));
    await v?.writeFile(b.subarray(0, bytesRead));
  }
}
/** Vsebina rocaja v novo datoteko; vrne zgostitev TEGA, kar je zapisano. */
async function kopiraj(h: FileHandle, v: string, nacin = 0o600, meja?: Meja): Promise<string> {
  const c = await open(v, "wx", nacin);
  try {
    const zg = await preberi(h, c, meja);
    await c.sync();
    return zg;
  } finally {
    await c.close();
  }
}
async function zgostitev(pot: string): Promise<string | null> {
  const h = await odpriTocno(pot).catch(() => null);
  if (!h) return null;
  try {
    return await preberi(h);
  } finally {
    await h.close();
  }
}
const stanje = (st: BigIntStats, zg: string): Kopija => ({ zg, ino: st.ino, ctimeNs: st.ctimeNs, size: st.size });
const ista = (k: Kopija, st: BigIntStats) => k.ino === st.ino && k.ctimeNs === st.ctimeNs && k.size === st.size;

/**
 * Po lastnikovem »Dovoli« (ali za pripeto datoteko): kopija v mapo, ki jo tekoci program ze vidi. Predlog velja samo, dokler je datoteka ali
 * mapa natanko taka kot v vprasanju. Vrne pot, kot jo vidi program.
 */
export function dovoliDatoteko(root0: string, naloga: string, p: PredlogDatoteke, odv: OdvisnostiPeskovnika = {}): Promise<{ pot: string } | { napaka: KodaDatoteke }> {
  return zaporedno(async () => {
    const root = await kanon(root0);
    const s = await odpriSejo(root);
    const zdaj = await predlogDatoteke(root, p.pot, p.obseg, odv);
    if ("napaka" in zdaj) return zdaj;
    if (zdaj.pot !== p.pot) return { napaka: "spremenjena" as const };
    const m = mape(root);
    const id = randomBytes(4).toString("hex");
    const ime = path.basename(p.pot);
    const pripravljena = path.join(m.priprava, id);
    try {
      const v = await preglej(p.pot);
      if (typeof v === "string") return { napaka: v };
      if (odtisVnosov(v.vnosi) !== p.odtis) return { napaka: "spremenjena" as const };
      const cilj = path.join(pripravljena, ime);
      await mkdir(p.mapa ? cilj : pripravljena, { recursive: true, mode: 0o700 });
      const kopije = new Map<string, Kopija>();
      for (const x of v.vnosi) {
        if (x.mapa) {
          await mkdir(path.join(cilj, x.rel), { mode: 0o700 });
          continue;
        }
        const nova = p.mapa ? path.join(cilj, x.rel) : cilj;
        const h = await odpriTocno(p.mapa ? path.join(p.pot, x.rel) : p.pot);
        try {
          const zg = await kopiraj(h, nova);
          kopije.set(p.mapa ? x.rel : "", stanje(await lstat(nova, { bigint: true }), zg));
        } finally {
          await h.close();
        }
      }
      // preimenovanje sele, ko je kopija cela: program nikoli ne vidi polovicne datoteke in v pripravo ne more podtakniti povezave
      await zamenjajDatoteko(pripravljena, path.join(m[p.obseg], id));
      s.dovoljene.push({ id, naloga, pot: p.pot, obseg: p.obseg, mapa: p.mapa, kopije });
      await zapisiDovoljene(root, s);
      return { pot: path.join(vPeskovniku(p.obseg), id, ime) };
    } catch {
      return { napaka: "napaka" as const };
    } finally {
      await rm(pripravljena, { recursive: true, force: true }); // priprave program ne vidi
    }
  });
}

/** Seznam dovoljenj na disku: po sesutju Line loci spremenjene kopije od nespremenjenih. */
const SEZNAM = "dovoljene.json";
const zapisiDovoljene = (root: string, s: Seja) =>
  writeFile(path.join(mape(root).koren, SEZNAM), JSON.stringify(s.dovoljene.map((d) => ({ ...d, kopije: [...d.kopije].map(([rel, k]) => [rel, k.zg, String(k.ino), String(k.ctimeNs), String(k.size)]) }))), { mode: 0o600 }).catch(() => undefined);
async function preberiDovoljene(root: string): Promise<Dovoljena[]> {
  try {
    type Zapis = Omit<Dovoljena, "kopije"> & { kopije: [string, string, string, string, string][] };
    return (JSON.parse(await readFile(path.join(mape(root).koren, SEZNAM), "utf8")) as Zapis[]).map((d) => ({ ...d, kopije: new Map(d.kopije.map(([rel, zg, ino, ctimeNs, size]) => [rel, { zg, ino: BigInt(ino), ctimeNs: BigInt(ctimeNs), size: BigInt(size) }])) }));
  } catch {
    return []; // brez seznama velja vse za spremenjeno
  }
}

/* ------------------------------------------------------------------ spremembe nazaj v izvirnik */

/** Poti zacasnih datotek v lastnikovih mapah. Zapisane so, preden nastanejo: po nasilnem koncu Line jih najde naslednji zagon. */
const ZACASNE_POTI = "zacasne-poti";
const JE_ZACASNA = /^\.lina-shrani\.[0-9a-f]{12}$/;
async function zacasna(root: string, mapa: string): Promise<string> {
  const pot = path.join(mapa, `.lina-shrani.${randomBytes(6).toString("hex")}`);
  await appendFile(path.join(mape(root).koren, ZACASNE_POTI), `${JSON.stringify(pot)}\n`, { mode: 0o600 });
  return pot;
}
/** Ostanki prejsnjega zagona: izbrise samo pot, ki jo je Lina zapisala, z imenom svoje oblike in samo navadno datoteko. */
async function pocistiZacasne(root: string): Promise<void> {
  for (const v of (await readFile(path.join(mape(root).koren, ZACASNE_POTI), "utf8").catch(() => "")).split("\n")) {
    const pot = poskusi(() => JSON.parse(v) as string);
    if (pot && JE_ZACASNA.test(path.basename(pot)) && (await lstat(pot).catch(() => null))?.isFile()) await unlink(pot).catch(() => undefined);
  }
}

/** Izvirnik, ki se je medtem spremenil (ali izginil): Lina ga ne prepise sama. `zdaj` = zgostitev, ki jo velja potrditev lastnika. */
export type Spor = { pot: string; zdaj: string };
/** napake: ni slo v izvirnik (pot, kjer bi bilo); tudi nove skrite datoteke, kljuci, povezave in kopije, ki jih ni mogoce pregledati. */
export type IzidShranjevanja = { shranjene: string[]; spori: Spor[]; napake: string[]; /** program jih je izbrisal, v izvirniku ostanejo */ izbrisane: string[] };
type Sprememba = { rel: string; prej: string | null };
/** cela false = kopije ni bilo mogoce pregledati do konca: velja za spremenjeno. */
type Presoja = { spremenjene: Sprememba[]; druge: string[]; izbrisane: string[]; cela: boolean };

/** Zaklepi in zacasne datoteke programov: niso lastnikovo delo. */
const ZACASNE = /^(?:\.~lock\..+#|\.goutputstream-.+|\.#.+|~\$.+|\.nfs[0-9a-f]+|\.fuse_hidden.+)$/;
const NAJVEC_GLOBINA = 100;

/**
 * Kaj je v mapi dovoljenja (rocaj mape <id>) drugace, kot jo je naredila Lina. Imena, vrste in vsebino doloca program, zato je vse po rocajih in
 * brez meje stevila vnosov; cesar ni mogoce prebrati, velja za spremenjeno.
 */
async function presodi(v: number, d: Dovoljena): Promise<Presoja> {
  const p: Presoja = { spremenjene: [], druge: [], izbrisane: [], cela: true };
  const vrh = path.basename(d.pot), videne = new Set<string>(), dihaj = predah();
  const pojdi = async (m: number, nad: string, globina: number): Promise<void> => {
    for (const b of readdirSync(tu(m), { encoding: "buffer" })) {
      await dihaj();
      const ime = b.toString("utf8"), rel = nad ? `${nad}/${ime}` : ime;
      const st = poskusi(() => lstatSync(tu(m, b), { bigint: true }));
      if (!st || ZACASNE.test(ime)) continue;
      const vVrhu = !globina && ime === vrh; // <id>/<ime>: dovoljena datoteka ali mapa sama
      if ((!vVrhu && (ime.startsWith(".") || SKRIVNOST.test(ime))) || (!globina && !vVrhu) || !Buffer.from(ime).equals(b) || (!st.isDirectory() && PROFIL.test(ime)) || !(st.isFile() || st.isDirectory()) || (vVrhu && st.isDirectory() !== d.mapa)) {
        p.druge.push(vVrhu ? "" : globina ? rel : `../${ime}`);
        continue;
      }
      if (st.isDirectory()) {
        const n = globina < NAJVEC_GLOBINA ? poskusi(() => podmapa(m, ime)) : null;
        if (n === null) p.cela = false;
        else await pojdi(n, vVrhu ? "" : rel, globina + 1).finally(() => closeSync(n));
        continue;
      }
      const kljuc = vVrhu ? "" : rel, k = d.kopije.get(kljuc);
      videne.add(kljuc);
      if (k && ista(k, st)) continue;
      const h = await odpriVMapi(m, ime, constants.O_RDONLY).catch(() => null);
      if (!h) {
        p.cela = false;
        continue;
      }
      try {
        const zg = await preberi(h);
        if (zg === k?.zg) d.kopije.set(kljuc, stanje(st, zg));
        else p.spremenjene.push({ rel: kljuc, prej: k?.zg ?? null });
      } finally {
        await h.close();
      }
    }
  };
  await pojdi(v, "", 0).catch(() => (p.cela = false));
  p.izbrisane = p.cela ? [...d.kopije.keys()].filter((rel) => !videne.has(rel)) : [];
  return p;
}
/** Pot v izvirniku za ime iz presoje (»../x« = ob dovoljeni datoteki ali mapi). */
const vIzvirniku = (d: Dovoljena, rel: string) => (rel ? path.join(d.pot, rel) : d.pot);

/** Program shranjuje: kopija mora biti toliko casa nedotaknjena in med branjem enaka, sicer bi v izvirnik prislo pol datoteke. */
const MIR_MS = 1000, POSKUSOV_MIRU = 20;
/** Kopija iz mape dovoljenja (rocaj <id>) v novo datoteko; vrne, kaj je bilo res zapisano. */
async function kopirajMirno(v: number, d: Dovoljena, rel: string, cilj: string, nacin?: number): Promise<Kopija> {
  const vir = [path.basename(d.pot), rel].filter(Boolean).join("/");
  for (let i = 0; ; i++) {
    const h = await odpriVMapi(v, vir, constants.O_RDONLY);
    try {
      const pred = await h.stat({ bigint: true });
      if (!pred.isFile()) throw new Error("ni navadna datoteka");
      if (Date.now() - Number(pred.ctimeMs) >= MIR_MS) {
        const zg = await kopiraj(h, cilj, nacin);
        const po = await h.stat({ bigint: true });
        if (ista(stanje(pred, zg), po)) return stanje(po, zg);
        await unlink(cilj);
      }
    } finally {
      await h.close();
    }
    if (i >= POSKUSOV_MIRU) throw new Error("program datoteko se zapisuje");
    await new Promise((r) => setTimeout(r, MIR_MS / 2));
  }
}

async function zapisiVIzvirnik(root: string, v: number, d: Dovoljena, rel: string, pricakovana: string | null): Promise<Kopija> {
  const cilj = vIzvirniku(d, rel), nad = path.dirname(cilj);
  if (d.mapa && !(await stat(nad).catch(() => null))) await mkdir(nad, { recursive: true });
  // nadmapa ne sme biti (postala) povezava drugam
  if ((await realpath(nad)) !== nad || jeDatotekaVaroval(cilj)) throw new Error("mapa izvirnika se je spremenila");
  const zac = await zacasna(root, nad);
  try {
    if (pricakovana === null) {
      const k = await kopirajMirno(v, d, rel, zac, 0o644);
      await link(zac, cilj); // nova datoteka: link pade, ce ime ze obstaja
      return k;
    }
    const nacin = (await lstat(cilj)).mode & 0o777;
    const prejsnja = await kopijaPredPrepisom(root, cilj, "linin-zaslon");
    if (!prejsnja.ok || !prejsnja.id) throw new Error("brez kopije ni prepisa");
    const k = await kopirajMirno(v, d, rel, zac);
    await chmod(zac, nacin);
    await zamenjajDatoteko(zac, cilj, {
      preimenuj: async (a: string, b: string) => {
        if ((await zgostitev(b)) !== pricakovana) throw new Error("izvirnik se je medtem spremenil");
        await zamenjajDatoteko(a, b, { rokMs: 0 });
      },
    });
    return k;
  } finally {
    await unlink(zac).catch(() => undefined);
  }
}

/**
 * Spremenjene kopije v izvirnike: samo, ce je izvirnik enak kot ob dovoljenju ali ce je lastnik potrdil prepis natanko te razlicice
 * (`potrjeni`: pot -> zgostitev iz spora). Prejsnja razlicica ostane v kopijah. Datoteka, ki jo je program izbrisal, v izvirniku ostane.
 */
export function shraniSpremembe(root0: string, naloga: string, potrjeni: readonly Spor[] = []): Promise<IzidShranjevanja> {
  return zaporedno(async () => {
    const root = await kanon(root0);
    const s = seje.get(root);
    const izid: IzidShranjevanja = { shranjene: [], spori: [], napake: [], izbrisane: [] };
    if (!s) return izid;
    for (const d of s.dovoljene.filter((x) => x.obseg === "spreminjanje" && x.naloga === naloga)) {
      const v = poskusi(() => odpriMapo(path.join(mape(root).spreminjanje, d.id))); // id je Linin; ce ga je program zamenjal, ni mapa
      if (v === null) {
        izid.napake.push(d.pot);
        continue;
      }
      try {
        const p = await presodi(v, d);
        if (!p.cela) izid.napake.push(d.pot);
        izid.napake.push(...p.druge.map((rel) => vIzvirniku(d, rel)));
        izid.izbrisane.push(...p.izbrisane.map((rel) => vIzvirniku(d, rel)));
        for (const x of p.spremenjene) {
          const cilj = vIzvirniku(d, x.rel);
          const zdaj = await zgostitev(cilj);
          const obstaja = !!(await lstat(cilj).catch(() => null));
          if (x.prej === null ? obstaja : zdaj !== x.prej) {
            if (!zdaj || !potrjeni.some((y) => y.pot === cilj && y.zdaj === zdaj)) {
              if (zdaj) izid.spori.push({ pot: cilj, zdaj });
              else izid.napake.push(cilj);
              continue;
            }
          }
          try {
            // zapomni si, kar je res zapisano: sprememba, ki pride med tem, ostane sprememba
            d.kopije.set(x.rel, await zapisiVIzvirnik(root, v, d, x.rel, obstaja ? zdaj : null));
            izid.shranjene.push(cilj);
          } catch {
            izid.napake.push(cilj);
          }
        }
      } finally {
        closeSync(v);
      }
    }
    await zapisiDovoljene(root, s);
    return izid;
  });
}

/* ------------------------------------------------------------------ prenosi */

/** Vidna datoteka, ki jo je program naredil v zacasnem domu; lastnikova potrditev velja, dokler je natanko taka. */
export type Prenos = { rel: string; bajtov: number; ino: string; ctimeNs: string };
/** Prenos v teku: ni datoteka, ki bi jo lastnik pogresal. */
const NEDOKONCAN_PRENOS = /\.(?:part|crdownload|download|tmp)$/i;
const kljucPrenosa = (st: { ino: bigint | string; ctimeNs: bigint | string }) => `${st.ino}:${st.ctimeNs}`;

/** Vse vidne datoteke v zacasnem domu; imena in mape doloca program, zato vse po rocajih. */
async function obNovih(dom: string, ob: (mapa: number, nad: string, ime: string, st: BigIntStats) => Promise<void> | void): Promise<void> {
  const dihaj = predah();
  const pojdi = async (v: number, nad: string, globina: number): Promise<void> => {
    for (const ime of poskusi(() => readdirSync(tu(v))) ?? []) {
      await dihaj();
      const st = poskusi(() => lstatSync(tu(v, ime), { bigint: true }));
      if (!st || ime.startsWith(".")) continue;
      if (st.isDirectory() && globina < NAJVEC_GLOBINA) {
        const p = poskusi(() => podmapa(v, ime));
        if (p !== null) await pojdi(p, path.join(nad, ime), globina + 1).finally(() => closeSync(p));
      } else if (st.isFile()) await ob(v, nad, ime, st);
    }
  };
  if (await lstat(dom).catch(() => null)) await vMapi(dom, (v) => pojdi(v, "", 0));
}

/** Kaj je program prenesel ali shranil v zacasni dom in lastnik se nima; `tece`: brskalnik se pise nedokoncan prenos. */
export function prenosi(root0: string): Promise<{ datoteke: Prenos[]; tece: boolean }> {
  return zaporedno(async () => {
    const root = await kanon(root0), dostavljeno = seje.get(root)?.dostavljeno;
    const izid = { datoteke: [] as Prenos[], tece: false };
    await obNovih(mape(root).dom, (_m, nad, ime, st) => {
      if (NEDOKONCAN_PRENOS.test(ime)) izid.tece = true;
      else if (!dostavljeno?.has(kljucPrenosa(st))) izid.datoteke.push({ rel: path.join(nad, ime), bajtov: Number(st.size), ino: String(st.ino), ctimeNs: String(st.ctimeNs) });
    });
    return izid;
  });
}

/** Lastnikova mapa za prenose: nastavljena v namizju, sicer prva znana, ki obstaja. null = ni je ali Lina vanjo ne sme (druge ne izbere). */
export async function mapaPrenosov(root0: string, odv: OdvisnostiPeskovnika = {}): Promise<string | null> {
  const root = await kanon(root0), dom = await kanon(odv.dom ?? homedir());
  const n = /^XDG_DOWNLOAD_DIR="(\$HOME)?(\/[^"\n]*)"/m.exec(await readFile(path.join(dom, ".config", "user-dirs.dirs"), "utf8").catch(() => ""));
  for (const k of [...(n ? [path.join(n[1] ? dom : "/", n[2]!)] : []), ...["Prejeto", "Prenosi", "Prejemi", "Downloads"].map((x) => path.join(dom, x))]) {
    const prava = await realpath(k).catch(() => null);
    if (!prava || prava === dom || !(await stat(prava)).isDirectory()) continue;
    return (await jePrepovedana(root, prava, odv, "spreminjanje")) ? null : prava;
  }
  return null;
}

/** Datoteka `zac` pod prostim imenom (»racun (1).pdf«): link pade, ce ime ze obstaja. shortcut: disk brez trdih povezav (FAT) = ostane pri Lini. */
async function podProstoIme(zac: string, mapa: string, ime: string): Promise<string> {
  const { name, ext } = path.parse(ime);
  for (let i = 0; i < 100; i++) {
    const cilj = path.join(mapa, i ? `${name} (${i})${ext}` : ime);
    try {
      await link(zac, cilj);
      return cilj;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
  throw new Error("ni prostega imena");
}
/**
 * Po lastnikovem »Dovoli«: natanko te datoteke v `mapa` (mapaPrenosov), nikoli cez obstojeco; napake: ostanejo v zacasnem domu (nato »neshranjeno«).
 * `signal`: ustavljena naloga prekine tudi kopiranje velike datoteke, sicer bi nanj cakal vsak naslednji zagon.
 */
export function shraniPrenose(root0: string, prenosi: readonly Prenos[], mapa: string, odv: OdvisnostiPeskovnika = {}, signal?: AbortSignal): Promise<{ shranjene: string[]; napake: string[] }> {
  return zaporedno(async () => {
    const root = await kanon(root0), izid = { shranjene: [] as string[], napake: [] as string[] };
    for (const x of prenosi) {
      const ime = vidniZnaki(path.basename(x.rel)).replace(/\s+/g, " ").trim() || "datoteka";
      let zac = "";
      try {
        signal?.throwIfAborted();
        if (!(await jeProstor(mapa, x.bajtov, odv))) throw new Error("na disku ni prostora");
        const h = await vMapi(mape(root).dom, (dom) => odpriVMapi(dom, x.rel, constants.O_RDONLY));
        try {
          zac = await zacasna(root, mapa);
          await kopiraj(h, zac, 0o644, { najvec: x.bajtov, signal });
          const st = await h.stat({ bigint: true }); // sele po prepisu: tako zajame tudi spremembo med njim
          if (!st.isFile() || kljucPrenosa(st) !== kljucPrenosa(x) || Number(st.size) !== x.bajtov) throw new Error("datoteka se je spremenila");
        } finally {
          await h.close();
        }
        izid.shranjene.push(await podProstoIme(zac, mapa, ime));
        seje.get(root)?.dostavljeno.add(kljucPrenosa(x));
      } catch {
        izid.napake.push(ime);
      } finally {
        if (zac) await unlink(zac).catch(() => undefined);
      }
    }
    return izid;
  });
}

/* ------------------------------------------------------------------ konec naloge */

/** Kar ni v izvirnikih: mapa v podatkih Line in nekaj imen. */
export type Neshranjeno = { mapa: string; imena: string[]; vseh: number };

/**
 * Umik vsega, kar ne pripada dovoljenjem `ostane`. Najprej preimenovanje iz mape, ki jo program vidi (takoj in brez kopiranja, tudi na polnem
 * disku), sele nato presoja: nespremenjena kopija se izbrise, vse drugo gre celo v MAPA_NESHRANJENO. Tja gredo tudi vidne datoteke, ki jih je
 * program naredil v zacasnem domu (prenosi, »Shrani kot«) in jih lastnik se nima. Ce mape tam ni mogoce narediti, ostane v »odklopljeno« do
 * naslednjega poskusa.
 */
async function pospravi(root: string, ostane: readonly Dovoljena[], dovoljene: readonly Dovoljena[] = [], dostavljeno: ReadonlySet<string> = new Set()): Promise<Neshranjeno | null> {
  const m = mape(root);
  let kam = "";
  const n: Neshranjeno = { mapa: "", imena: [], vseh: 0 };
  const zabelezi = (ime: string) => {
    n.vseh++;
    if (n.imena.length < 3) n.imena.push(vidniZnaki(ime).replace(/\s+/g, " ").slice(0, 80));
  };
  const mapa = async () => {
    if (!kam) {
      const nova = path.join(root, MAPA_NESHRANJENO, imeMape());
      await mkdir(nova, { recursive: true, mode: 0o700 });
      kam = nova;
    }
    return kam;
  };
  const obstaja = async (p: string) => !!(await lstat(p).catch(() => null));
  if (await obstaja(m.branje)) {
    await vMapi(m.branje, async (b) => {
      for (const ime of await readdir(m.branje)) if (!ostane.some((d) => d.obseg === "branje" && d.id === ime)) await odstrani(b, ime);
    });
  }
  await vMapi(m.odklopljeno, async (o) => {
    if (await obstaja(m.spreminjanje)) {
      await vMapi(m.spreminjanje, (sp) => {
        for (const ime of readdirSync(tu(sp), { encoding: "buffer" })) if (!ostane.some((d) => d.obseg === "spreminjanje" && d.id === ime.toString("utf8"))) premakni(sp, ime, o, ime);
      });
    }
    for (const ime of readdirSync(tu(o), { encoding: "buffer" })) {
      const d = dovoljene.find((x) => x.id === ime.toString("utf8"));
      const v = d ? poskusi(() => podmapa(o, ime)) : null;
      const p = d && v !== null ? await presodi(v, d).finally(() => closeSync(v)) : null;
      if (p?.cela && !p.spremenjene.length && !p.druge.length) {
        await odstrani(o, ime);
        continue;
      }
      if (d && p?.cela) for (const x of [...p.spremenjene.map((y) => y.rel), ...p.druge]) zabelezi(path.basename(vIzvirniku(d, x)));
      else zabelezi(d ? path.basename(d.pot) : ime.toString("utf8"));
      await mapa().then((k) => vMapi(k, (n) => premakni(o, ime, n, d ? ime : `drugo-${randomBytes(3).toString("hex")}`))).catch(() => undefined);
    }
  });
  await obNovih(m.dom, async (v, nad, ime, st) => {
    if (NEDOKONCAN_PRENOS.test(ime) || dostavljeno.has(kljucPrenosa(st))) return;
    await mapa().then(async (k) => {
      await mkdir(path.join(k, "domaca-mapa", nad), { recursive: true, mode: 0o700 });
      if (await vMapi(path.join(k, "domaca-mapa", nad), (n) => premakni(v, ime, n, ime))) zabelezi(ime);
    }).catch(() => undefined);
  });
  if (!n.vseh) return null;
  return { ...n, mapa: (await prazna(m.odklopljeno)) ? kam : m.odklopljeno };
}
async function umakni(root: string, s: Seja, naloga: string | null): Promise<Neshranjeno | null> {
  const vse = s.dovoljene;
  s.dovoljene = vse.filter((d) => naloga !== null && d.naloga !== naloga); // dovoljenje ugasne, tudi ce pospravljanje potem ne uspe
  await zapisiDovoljene(root, s);
  return pospravi(root, s.dovoljene, vse, s.dostavljeno);
}

/** Stavek za lastnika: kje je, kar ni slo v izvirnike; "" = nicesar. */
export const opisNeshranjenega = (n: readonly Neshranjeno[], jezik: "sl" | "en"): string =>
  n.map((x) => {
    const imena = `${x.imena.join(", ")}${x.vseh > x.imena.length ? (jezik === "en" ? ` and ${x.vseh - x.imena.length} more` : ` in še ${x.vseh - x.imena.length}`) : ""}`;
    return jezik === "en" ? `Changes and new files that are not in the originals are in the folder ${x.mapa}: ${imena}.` : `Spremembe in nove datoteke, ki niso v izvirnikih, so v mapi ${x.mapa}: ${imena}.`;
  }).join(" ");

/**
 * Konec naloge: vsa dovoljenja ugasnejo (naslednja naloga jih ne podeduje), kar ni slo v izvirnik, ostane v MAPA_NESHRANJENO (vrnjeno; skupaj s
 * tistim, cesar se ni povedala nobena naloga). Zacasni dom se izbrise, ko ga ne uporablja noben program; odprto okno (npr. osnutek, ki ga
 * lastnik se pregleda) ga ohrani do konca programa in naslednje naloge ali do ustavitve Lininega zaslona.
 */
export function koncajNalogo(root0: string, naloga: string): Promise<Neshranjeno[]> {
  return zaporedno(async () => {
    const root = await kanon(root0);
    const s = seje.get(root);
    if (s) {
      const n = await umakni(root, s, naloga);
      if (n) neprevzeto.set(root, [...(neprevzeto.get(root) ?? []), n]);
      if (!zivi(s).length && !s.dovoljene.length) await zapriSejo(root);
    }
    const vse = neprevzeto.get(root) ?? [];
    neprevzeto.delete(root);
    return vse;
  });
}
