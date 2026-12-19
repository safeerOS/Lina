// Zagon Line (npm start, systemd --user enota, samostojni zagon): ena instanca, lastna mapa podatkov, prosta vrata.
// Obnovljeno 21. 11. 2026 po specifikaciji preizkusa src/lib/lina/store.server.test.ts (izvirna datoteka je bila izbrisana).
// Lastnik 14. 11. 2026: Lina deluje tudi brez Safeer OS; ce ga ima, tece loceno ob njem in se procesi ne motijo.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import http from "node:http";
import { constants as signali, homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pripraviZagon } from "./zagon-lina.mjs";

// Grok D #1: NODE_OPTIONS, NODE_TLS_REJECT_UNAUTHORIZED, LD_PRELOAD in LD_AUDIT ne gredo strezniku (kot v lupini/pomocniki.js). Ostalo okolje ostane:
// samostojni zagon (npm start, systemd) rabi tudi imena zunaj seznama lupine (SSH_AUTH_SOCK, INITIAL_PASSWORD, NVIDIA_API_KEY ...).
const NEVARNO_OKOLJE = /^(NODE_OPTIONS|NODE_TLS_REJECT_UNAUTHORIZED|LD_PRELOAD|LD_AUDIT)$/i; // LD_LIBRARY_PATH ostane: lokalni model na GPU (CUDA/ROCm) ga lahko rabi
const okoljeOtroka = Object.fromEntries(Object.entries(process.env).filter(([k]) => !NEVARNO_OKOLJE.test(k)));

const KOREN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Strezniska gradnja (Nitro); LINA_STREZNIK jo zamenja (preizkusi uporabljajo lazni streznik). */
const STREZNIK = process.env.LINA_STREZNIK?.trim() || path.join(KOREN, ".output", "server", "index.mjs");

const dom = homedir();
const prednostnePoti = [
  path.join(dom, ".local/bin"),
  path.join(dom, ".kimi-code/bin"),
  path.join(dom, ".npm-global/bin"),
  path.join(dom, ".cargo/bin"),
  path.join(dom, "bin"),
  "/usr/local/bin",
  "/usr/local/sbin",
];
const sistemskePoti = [
  "/usr/bin",
  "/bin",
  "/usr/sbin",
  "/sbin",
];
const obstojecePoti = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
const zbranePoti = [];
// naloga 38: sistemske mape NAJPREJ, uporabniske (pisljive za vsak proces uporabnika) na konec - bwrap, git, adb se ne zamenjajo
for (const p of [...prednostnePoti.filter((x) => x.startsWith("/usr/")), ...sistemskePoti]) {
  if (!zbranePoti.includes(p)) zbranePoti.push(p);
}
for (const p of obstojecePoti) {
  if (!zbranePoti.includes(p)) zbranePoti.push(p);
}
for (const p of prednostnePoti) {
  if (!zbranePoti.includes(p)) zbranePoti.push(p);
}
const obogatenPath = zbranePoti.join(path.delimiter);
process.env.PATH = obogatenPath;

const zagon = await pripraviZagon(process.env);

if (zagon.napaka) {
  console.error(zagon.napaka);
  process.exit(1);
}
if (!zagon.ostani) {
  console.log(zagon.sporocilo);
  process.exit(0);
}
if (!existsSync(STREZNIK)) {
  zagon.sprosti();
  console.error(`Strezniske datoteke ni (${STREZNIK}). Najprej zgradite Lino (npm run build).`);
  process.exit(1);
}

console.log(zagon.safeerOs ? "Safeer OS: zaznan, Lina tece loceno ob njem." : "Safeer OS: ni, Lina tece sama.");

const otrok = spawn(process.execPath, [STREZNIK], {
  cwd: KOREN,
  env: { ...okoljeOtroka, PATH: obogatenPath, PORT: String(zagon.vrata), NITRO_PORT: String(zagon.vrata), HOST: "127.0.0.1", NITRO_HOST: "127.0.0.1", LINA_DATA: zagon.mapa },
  stdio: "inherit",
});
// Zaklep zapomni tudi streznik: ob ubitem ovoju (SIGKILL) streznik tece naprej in naslednji zagon ne sme prevzeti zaklepa.
if (otrok.pid) zagon.zabeleziOtroka(otrok.pid);

let koncano = false;
let zahtevanaUstavitev = false;
function konec(koda) {
  if (koncano) return;
  koncano = true;
  zagon.sprosti();
  process.exit(koda);
}

// Sporocilo o pripravljenosti: sele ko streznik odgovori na HTTP (kot lupina; sprejet TCP brez odgovora ni dovolj, Grok D I9).
// Do 120 s, nato odnehamo brez napake.
function odgovarja(vrata) {
  return new Promise((resolve) => {
    const z = http.get({ host: "127.0.0.1", port: vrata, path: "/", timeout: 1000 }, (odg) => {
      odg.resume();
      resolve((odg.statusCode ?? 500) < 500); // 5xx = streznik se ni pripravljen
    });
    z.on("error", () => resolve(false));
    z.on("timeout", () => z.destroy());
  });
}
(async () => {
  const rok = Date.now() + 120_000;
  while (!koncano && otrok.exitCode === null && Date.now() < rok) {
    if (await odgovarja(zagon.vrata)) {
      console.log(`Lina poslusa na http://127.0.0.1:${zagon.vrata}`);
      return;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
})();

for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) {
  process.on(signal, () => {
    zahtevanaUstavitev = true;
    if (otrok.exitCode === null) otrok.kill("SIGTERM");
    // Ce otrok ne konca v 5 s, ga ubijemo; zaklep se vseeno sprosti.
    setTimeout(() => {
      if (otrok.exitCode === null) otrok.kill("SIGKILL");
      konec(0);
    }, 5000).unref();
  });
}

otrok.on("exit", (koda, signal) => {
  // Ustavitev (zahtevana tukaj ali SIGTERM/SIGINT/SIGHUP od sistema) je pricakovan konec: koda 0. Nepricakovan signal otroka
  // (SIGKILL ob pomanjkanju pomnilnika, SIGABRT, SIGSEGV) je napaka: koda 128+n, da systemd (Restart=on-failure) Lino znova zazene.
  const pricakovan = zahtevanaUstavitev || ["SIGTERM", "SIGINT", "SIGHUP"].includes(signal);
  konec(signal ? (pricakovan ? 0 : 128 + (signali.signals[signal] ?? 1)) : (koda ?? 0));
});
otrok.on("error", (napaka) => {
  console.error(`Strezniskega procesa ni bilo mogoce zagnati: ${napaka.message}`);
  konec(1);
});
