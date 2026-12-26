// Prenosen zagon preizkusov (Linux, Windows): spremenljivka okolja gre podprocesu z env=, brez lupine in brez glob razsiritve lupine.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const koren = join(dirname(fileURLToPath(import.meta.url)), "..");
// C8 (pregled svetovalca): vsi *.test.ts pod src/ (prej samo src/lib/lina/*.test.ts, 11 datotek se nikoli ni izvedlo)
function zberi(mapa) {
  return readdirSync(join(koren, mapa), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() && e.name !== "node_modules" ? zberi(join(mapa, e.name)) : e.isFile() && e.name.endsWith(".test.ts") ? [join(mapa, e.name)] : [],
  );
}
const datoteke = zberi("src").sort();
// LINA_PODROBNI_POTEK=1: stari preizkusi poteka zbiranja podatkov (privzeti potek podjetja je kratek zakljucek).
// Node 22: --test-timeout velja za celo datoteko (ne za preizkus) in bi ubil vsako datoteko, ki skupaj tece dlje; CI in paket sta na Node 24.
const rok = Number(process.versions.node.split(".")[0]) >= 24 ? ["--test-timeout=120000"] : [];
// Ena zacasna mapa za cel tek. Kratko ime: pot vticnice sme imeti najvec 107 bajtov. Windows bere TEMP/TMP, ne TMPDIR.
const zacasna = mkdtempSync(join(tmpdir(), "lt-"));
Object.assign(process.env, { TMPDIR: zacasna, TMP: zacasna, TEMP: zacasna });
// Kljuci iz okolja racunalnika ne smejo do preizkusov: klicali bi pravega ponudnika (padci, strosek, besedila preizkusov zunaj).
// Zaprt seznam: naprej gredo samo spodnja imena in LINA_ brez skrivnosti in brez mape pravih podatkov; novo ime, ki ga preizkusi ali CI rabijo od zunaj, dodaj sem.
const DOVOLJENO = new RegExp(`^(?:${[
  "PATH|HOME|USER|LOGNAME|SHELL|LANG|LANGUAGE|LC_\\w+|TZ|TERM|COLORTERM|NO_COLOR|FORCE_COLOR|TMPDIR|TMP|TEMP|CI",
  "DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_\\w+|DBUS_SESSION_BUS_ADDRESS|AT_SPI_BUS_ADDRESS",
  "SYSTEMROOT|WINDIR|SYSTEMDRIVE|COMSPEC|PATHEXT|OS|USERPROFILE|USERNAME|USERDOMAIN|COMPUTERNAME|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|ALLUSERSPROFILE|PUBLIC",
  "(?:COMMON)?PROGRAM(?:FILES|W6432)(?:\\(X86\\))?|PSMODULEPATH|NUMBER_OF_PROCESSORS|PROCESSOR_\\w+|MSYSTEM",
  "NODE_OPTIONS|NODE_EXTRA_CA_CERTS|NODE_V8_COVERAGE|ELECTRON_RUN_AS_NODE|NITRO_PRESET|JAVA_HOME|ANDROID_HOME|ANDROID_SDK_ROOT|PLAYWRIGHT_BROWSERS_PATH|LD_LIBRARY_PATH|PYTHONPATH|N62_VEKTOR",
  "LINA_(?!DATA$|\\w*(?:KEY|TOKEN|SECRET|PASS|KLJUC|ZETON|SKRIVN|GESLO))\\w+",
].join("|")})$`, "i");
for (const k of Object.keys(process.env)) if (!DOVOLJENO.test(k)) delete process.env[k];
const izid = spawnSync(process.execPath, ["--experimental-strip-types", "--test", "--test-concurrency=1", ...rok, ...datoteke], {
  cwd: koren,
  stdio: "inherit",
  env: { ...process.env, TZ: "Europe/Ljubljana", LINA_PODROBNI_POTEK: "1" },
});
// Izhod v dnevnik (CI 24. 11. 2026: koda 1 ob »fail 0« - vzrok mora biti viden): status, signal, napaka zagona.
console.error(`[test.mjs] status=${izid.status} signal=${izid.signal} napaka=${izid.error?.message ?? "-"}`);
try {
  rmSync(zacasna, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
} catch (e) {
  // npr. EBUSY na Windows: samo opozorilo, koda izhoda ostane od preizkusov
  console.error(`[test.mjs] zacasna mapa ni izbrisana: ${e.message}`);
}
process.exit(izid.status ?? 1);
