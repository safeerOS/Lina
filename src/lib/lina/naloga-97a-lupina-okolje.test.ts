/**
 * NALOGA-97a, tocka 5 (zunanji pregled 2): lupina/main.js je strezniku podala CEL process.env (...process.env). Tako so v
 * streznik prisle tudi spremenljivke, ki jih Lina ne potrebuje (tuje skrivnosti, AWS_*), in stikala, ki spremenijo vedenje
 * (NODE_OPTIONS, NODE_TLS_REJECT_UNAUTHORIZED, LINA_TEST_*, NODE_TEST_CONTEXT). Zdaj: samo dovoljen seznam (okoljeStreznika).
 * Seznam mora pokriti vse, kar streznik sam poda svojim otrokom (agenti, git, gh, tunel, Caddy), sicer bi ti izgubili okolje.
 * Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { okoljeZaAgenta } from "./claude-naloge.server.ts";
import { okoljeZaGh as okoljeZaGhDostop } from "./github-dostop.server.ts";
import { okoljeZaGh as okoljeZaGhGradnje } from "./gradnje-github.server.ts";
import { okoljeOrodij } from "./razvojni-tok.server.ts";

const zahtevaj = createRequire(import.meta.url);
const { okoljeStreznika } = zahtevaj("../../../lupina/pomocniki.js") as { okoljeStreznika?: (env: NodeJS.ProcessEnv) => NodeJS.ProcessEnv };
const beri = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

/** Imena, ki jih streznik bere ali poda otrokom (Linux in Windows zapis), in imena, ki ne smejo naprej. */
const POTREBNA = [
  "PATH", "Path", "PATHEXT", "HOME", "USER", "USERNAME", "LOGNAME", "SHELL", "LANG", "LANGUAGE", "LC_ALL", "LC_MESSAGES", "TERM", "COLORTERM", "TZ",
  "TMPDIR", "TEMP", "TMP", "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_SESSION_TYPE",
  "DBUS_SESSION_BUS_ADDRESS", "SystemRoot", "SYSTEMROOT", "windir", "SystemDrive", "ComSpec", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA",
  "LOCALAPPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432",
  "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR",
  "GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GH_HOST", "GH_CONFIG_DIR", "JAVA_HOME", "ANDROID_HOME", "ANDROID_SDK_ROOT",
  // slepi pregled 97a: podjetniski posrednik (TLS) in adb z nestandardnim domom ali streznikom
  "NODE_EXTRA_CA_CERTS", "ALL_PROXY", "all_proxy", "ANDROID_USER_HOME", "ANDROID_AVD_HOME", "ANDROID_ADB_SERVER_PORT", "ADB_VENDOR_KEYS",
  "TWILIO_AUTH_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "OPENROUTER_API_KEY", "XAI_API_KEY",
  "LINA_LLM", "LINA_AVTONOMIJA", "LINA_KANAL_ROK_MS", "LINA_KERNEL_TOKEN", "LINA_KONTROLA_TISKA_PYTHON", "LINA_OSEBNI_ROK_MS", "LINA_STAVEK_MODEL",
];
const PREPOVEDANA = [
  "NODE_OPTIONS", "NODE_TLS_REJECT_UNAUTHORIZED", "NODE_TEST_CONTEXT", "VITEST", "LD_PRELOAD", "LD_LIBRARY_PATH", "ELECTRON_RUN_AS_NODE",
  "LINA_TEST_VHOD_BREZ_PREVERBE", "LINA_PODROBNI_POTEK", "LINA_SKRIVNOST_PREIZKUS", "LINA_NEZNANO", "AWS_SECRET_ACCESS_KEY", "SSH_AUTH_SOCK",
  "NPM_TOKEN", "LINA_LUPINA_ZETON", "LINA_KONCAJ_ZETON", "LINA_DATA", "PORT", "HOST",
];
const vir = Object.fromEntries([...POTREBNA, ...PREPOVEDANA].map((k) => [k, `v-${k}`]));

/** Seznami imen, zapisani dobesedno v izvorni kodi otrok (tunel, Caddy, gh za zaupno gradnjo). */
function dobesedniSeznam(datoteka: string, zacetek: RegExp): string[] {
  const m = beri(datoteka).match(new RegExp(`${zacetek.source}\\s*\\[([^\\]]+)\\]`));
  assert.ok(m, `seznam v ${datoteka}`);
  return [...m[1].matchAll(/"([A-Za-z_]+)"/g)].map((x) => x[1]);
}

describe("NALOGA-97a/5: streznik dobi samo dovoljeno okolje", () => {
  it("pomocniki.js izvozi okoljeStreznika", () => {
    assert.equal(typeof okoljeStreznika, "function");
  });

  it("potrebna imena gredo naprej z enako vrednostjo, prepovedana ne", () => {
    const izid = okoljeStreznika!(vir);
    for (const k of POTREBNA) assert.equal(izid[k], vir[k], `manjka ${k}`);
    for (const k of PREPOVEDANA) assert.equal(k in izid, false, `ne sme naprej: ${k}`);
  });

  it("vrednosti undefined se ne prenesejo (Windows Path in PATH ostaneta, kot sta)", () => {
    const izid = okoljeStreznika!({ Path: "C:\\Windows", HOME: undefined } as NodeJS.ProcessEnv);
    assert.deepEqual(izid, { Path: "C:\\Windows" });
  });

  it("dovoljen seznam pokrije vse, kar streznik poda svojim otrokom (agenti, git, gh, tunel, Caddy, zaupno)", () => {
    const streznik = okoljeStreznika!(vir);
    const otroci = new Set<string>();
    for (const okolje of [
      okoljeZaAgenta(vir),
      okoljeOrodij(vir, true, "linux"), okoljeOrodij(vir, true, "win32"),
      okoljeZaGhDostop(vir, "linux"), okoljeZaGhDostop(vir, "win32"),
      okoljeZaGhGradnje(vir, true, "linux"), okoljeZaGhGradnje(vir, true, "win32"),
    ]) for (const k of Object.keys(okolje)) if (k in vir) otroci.add(k);
    for (const k of [
      ...dobesedniSeznam("./tunel.server.ts", /const OKOLJE_TUNELA =/),
      ...dobesedniSeznam("./neposredno.server.ts", /const okolje: NodeJS\.ProcessEnv = \{\};\s*for \(const k of/),
      ...dobesedniSeznam("./zaupno.server.ts", /for \(const k of/),
    ]) otroci.add(k);
    const manjka = [...otroci].filter((k) => !(k in streznik) && k in vir);
    assert.deepEqual(manjka, []);
    // imena iz dobesednih seznamov, ki jih ni v viru preizkusa, bi ostala nepreverjena: vir jih mora vsebovati
    assert.deepEqual([...otroci].filter((k) => !(k in vir)), []);
  });

  it("main.js: streznik ne dobi celega process.env, ampak okoljeStreznika(process.env)", () => {
    const main = beri("../../../lupina/main.js");
    const blok = main.slice(main.indexOf("strez = spawn("), main.indexOf("stdio:", main.indexOf("strez = spawn(")));
    assert.doesNotMatch(blok, /\.\.\.process\.env\b/);
    assert.match(blok, /\.\.\.okoljeStreznika\(process\.env\)/);
    assert.match(main, /require\("\.\/pomocniki"\)[^;]*/);
    assert.match(main.slice(0, main.indexOf('require("./pomocniki")')), /okoljeStreznika/);
  });
});
