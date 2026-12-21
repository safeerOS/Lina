/**
 * Okolje zunanjih ukazov (git, npm, gh, dpkg-deb, adb, xdg-open), ki jih naloga zazene: brez kljucev ponudnikov in skrivnosti Line.
 * Osnova je isti seznam dovoljenega kot za gh (prijava v kljucnico, posrednik, potrdila). GH_ in GITHUB_ (brez zetonov) samo z [zGh].
 * Zamisel NVIDIA NOCA »poverilnice nikoli v dosegu agenta« (docs.nvidia.com/noca, Apache-2.0); lastna koda.
 * Uvoz je lenoben, da ne nastane krog uvozov.
 */
const DODATNO = [
  "SSH_AUTH_SOCK", "NODE_EXTRA_CA_CERTS", "DESKTOP_SESSION",
  "ANDROID_HOME", "ANDROID_SDK_ROOT", "ANDROID_USER_HOME", "ANDROID_SERIAL",
  "ANDROID_ADB_SERVER_PORT", "ANDROID_ADB_SERVER_ADDRESS", "ADB_SERVER_SOCKET", "ADB_VENDOR_KEYS",
] as const;

export async function okoljeUkazov(okolje: NodeJS.ProcessEnv = process.env, zGh = false): Promise<NodeJS.ProcessEnv> {
  const { okoljeZaGh } = await import("./gradnje-github.server.ts");
  const ven = okoljeZaGh(okolje, zGh);
  for (const k of DODATNO) if (okolje[k] !== undefined) ven[k] = okolje[k];
  ven.GIT_TERMINAL_PROMPT = "0";
  return ven;
}
