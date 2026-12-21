/**
 * Okolje zunanjih ukazov (git, npm, gh, dpkg-deb, adb, xdg-open), ki jih naloga zazene: brez kljucev ponudnikov in skrivnosti Line.
 * Osnova je isti seznam dovoljenega kot za gh (prijava v kljucnico, posrednik, potrdila). GH_ in GITHUB_ (brez zetonov) samo z [zGh].
 * Zamisel NVIDIA NOCA »poverilnice nikoli v dosegu agenta« (docs.nvidia.com/noca, Apache-2.0); lastna koda.
 * Ta datoteka ne uvaza gradenj ali asistentke: uporablja jo tudi pot klicev (zapiski), ki do njiju ne sme imeti poti (kanal-claude.test.ts 4.4).
 */
import { sistemskoOkoljeWindows, type Platforma } from "./platforma.server.ts";

const DODATNO = [
  "SSH_AUTH_SOCK", "NODE_EXTRA_CA_CERTS", "DESKTOP_SESSION",
  "ANDROID_HOME", "ANDROID_SDK_ROOT", "ANDROID_USER_HOME", "ANDROID_SERIAL",
  "ANDROID_ADB_SERVER_PORT", "ANDROID_ADB_SERVER_ADDRESS", "ADB_SERVER_SOCKET", "ADB_VENDOR_KEYS",
] as const;

/**
 * Okolje za gh, apksigner in xdg-*: samo seznam DOVOLJENEGA (kot okoljeSkripte v posodobitev.server.ts), zato kljuci ponudnikov
 * (OPENAI_, ANTHROPIC_, XAI_, OPENROUTER_, GEMINI_, GOOGLE_API_KEY ...) in skrivnosti Line ne gredo v otroke. GH_ in GITHUB_ samo za gh
 * (zGh); brez vprasanj v terminalu, brez barv in obvestil o posodobitvi.
 */
export function okoljeZaGh(okolje: NodeJS.ProcessEnv = process.env, zGh = true, platforma?: Platforma): NodeJS.ProcessEnv {
  const dovoljeno = (k: string): boolean =>
    /^(PATH|HOME|USER|LOGNAME|SHELL|LANG|LANGUAGE|TMPDIR|TZ|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|JAVA_HOME|SSL_CERT_FILE|SSL_CERT_DIR)$/.test(k) ||
    /^(XDG|LC)_[A-Z_]+$/.test(k) ||
    /^(HTTPS?_PROXY|NO_PROXY|https?_proxy|no_proxy)$/.test(k) ||
    // B4 (1750): isto pravilo kot github-dostop - zeton okolja ne prevlada nad prijavo, ki jo je lastnik izbral v Nastavitvah > GitHub
    (zGh && /^(GH|GITHUB)_[A-Z_]+$/.test(k) && !/^(GH|GITHUB)_(ENTERPRISE_)?TOKEN$/.test(k));
  return {
    // naloga 83: na Windows tudi Path, SystemRoot, TEMP in profil (kot okoljeOrodij); na Linuxu prazno
    ...sistemskoOkoljeWindows(okolje, platforma),
    ...Object.fromEntries(Object.entries(okolje).filter(([k, v]) => typeof v === "string" && dovoljeno(k))),
    GH_PROMPT_DISABLED: "1",
    NO_COLOR: "1",
    GH_NO_UPDATE_NOTIFIER: "1",
  };
}

export async function okoljeUkazov(okolje: NodeJS.ProcessEnv = process.env, zGh = false): Promise<NodeJS.ProcessEnv> {
  const ven = okoljeZaGh(okolje, zGh);
  for (const k of DODATNO) if (okolje[k] !== undefined) ven[k] = okolje[k];
  ven.GIT_TERMINAL_PROMPT = "0";
  return ven;
}
