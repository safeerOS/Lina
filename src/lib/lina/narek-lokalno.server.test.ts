import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { narekIzRsdo } from "./narek-lokalno.server.ts";
import { dodajIzraz } from "./stroke.server.ts";

const ffmpegOk = async () => ({ koda: 0, izhod: "" });
const ZVOK = "A".repeat(400);

test("0.2.46 narek v tuje polje: samo lokalni RSDO, slovar in ciscenje", async () => {
  const d = await mkdtemp(path.join(tmpdir(), "lina-narek-"));
  await dodajIzraz("Safeer", "", d, new Date(), "safer");
  const r = await narekIzRsdo(ZVOK, "audio/webm", d, { izvajalec: ffmpegOk, streznik: { pripravljen: () => true, prepisi: async () => "eee safer dela" } });
  assert.deepEqual(r, { ok: true, besedilo: "Safeer dela" });
});

test("RSDO ni pripravljen: napaka, nikoli oblak", async () => {
  const d = await mkdtemp(path.join(tmpdir(), "lina-narek-"));
  const r = await narekIzRsdo(ZVOK, "audio/webm", d, { izvajalec: ffmpegOk, streznik: { pripravljen: () => false, prepisi: async () => null, nalaga: () => true } });
  assert.equal(r.ok, false);
  const src = readFileSync(new URL("./narek-lokalno.server.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /callProvider|httpsFetch|prepisiZvok|fetch\(/);
});

test("neveljaven zvok se zavrne pred RSDO", async () => {
  const d = await mkdtemp(path.join(tmpdir(), "lina-narek-"));
  let klic = 0;
  const odv = { izvajalec: async () => (klic++, { koda: 0, izhod: "" }), streznik: { pripravljen: () => true, prepisi: async () => "x" } };
  assert.equal((await narekIzRsdo(ZVOK, "text/html", d, odv)).ok, false);
  assert.equal((await narekIzRsdo("kratek", "audio/webm", d, odv)).ok, false);
  assert.equal(klic, 0);
});

const P = createRequire(import.meta.url)("../../../lupina/pomocniki.js") as {
  odlocitevLepljenja: (v: { razredOkna: string; wayland: boolean; besedilo: string; ohraniVrstice?: boolean }) => { zavrni: string } | { besedilo: string; ukaz: string; argumenti: string[] };
};

test("lepljenje: zavrne upravljalnike gesel in prazno, nikoli Enter, nova vrstica postane presledek", () => {
  for (const r of ["KeePassXC", "keepassxc", "Bitwarden", "1Password", "Seahorse", "pinentry-gtk-2", "polkit-gnome-authentication-agent-1"]) {
    assert.ok("zavrni" in P.odlocitevLepljenja({ razredOkna: r, wayland: false, besedilo: "x" }), r);
  }
  assert.ok("zavrni" in P.odlocitevLepljenja({ razredOkna: "gedit", wayland: false, besedilo: "  " }));
  const x = P.odlocitevLepljenja({ razredOkna: "gedit", wayland: false, besedilo: "prva\nnaslednja\r\n" });
  assert.deepEqual(x, { besedilo: "prva naslednja", ukaz: "xdotool", argumenti: ["key", "--clearmodifiers", "ctrl+v"] });
  // Grok 3: neznan razred okna (Wayland, napaka xdotool) = zavrni; zavrnitve gesel brez razreda ni mogoce preveriti
  assert.ok("zavrni" in P.odlocitevLepljenja({ razredOkna: "", wayland: true, besedilo: "a" }));
  assert.ok("zavrni" in P.odlocitevLepljenja({ razredOkna: "", wayland: false, besedilo: "a" }));
  const w = P.odlocitevLepljenja({ razredOkna: "gedit", wayland: true, besedilo: "a" });
  assert.deepEqual(w, { besedilo: "a", ukaz: "wtype", argumenti: ["-M", "ctrl", "v", "-m", "ctrl"] });
  // terminal: Ctrl+V tam ne prilepi in vrstica bi se izvedla - zavrni (advisor)
  // ECC 6: ne prezirokih zavrnitev
  for (const ok of ["Footnote", "Hyperion", "Warpinator-docs"]) assert.ok(!("zavrni" in P.odlocitevLepljenja({ razredOkna: ok, wayland: false, besedilo: "x" })), ok);
  for (const t of ["gnome-terminal-server", "Konsole", "kitty", "Alacritty", "xterm", "Tilix", "org.wezfurlong.wezterm", "Xfce4-terminal", "kgx", "Ptyxis", "org.gnome.Console", "dev.warp.Warp", "st-256color", "Terminology", "Hyper", "Tabby", "cool-retro-term", "Rxvt", "Sakura", "Tilda", "com.raggesilver.BlackBox"]) {
    assert.ok("zavrni" in P.odlocitevLepljenja({ razredOkna: t, wayland: false, besedilo: "ls\nrm x", ohraniVrstice: true }), t);
  }
  assert.deepEqual(P.odlocitevLepljenja({ razredOkna: "gedit", wayland: false, besedilo: "- a\n- b\n", ohraniVrstice: true }), { besedilo: "- a\n- b", ukaz: "xdotool", argumenti: ["key", "--clearmodifiers", "ctrl+v"] });
  for (const o of [x, w]) assert.doesNotMatch(JSON.stringify(o), /Return|Enter|KP_Enter/);
});

test("lupina: narek je izklopljen privzeto, Esc zavrze, odlozisce se vrne", () => {
  const m = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  assert.match(m, /LINA_NAREK === "1"/);
  assert.match(m, /globalShortcut\.register\("Escape"/);
  assert.match(m, /globalShortcut\.unregister\("Escape"\)/);
  assert.match(m, /odlocitevLepljenja\(/);
  assert.match(m, /clipboard\.write\(\{ text: prej\.text/);
  // Grok 1: seja nareka se steje PRED prvim await; pozno lepljenje stare seje odpade
  assert.match(m, /const seja = \+\+sejaNareka;/);
  assert.match(m, /if \(seja !== sejaNareka\) return;/);
  // Grok 5: odlozisce se vrne samo, ce je v njem se vedno narek
  assert.match(m, /clipboard\.readText\(\) === o\.besedilo/);
  // Grok 4: okno se ne sme zamenjati med branjem razreda in lepljenjem
  assert.match(m, /idAktivnegaOkna\(\)/);
  // Grok 2. krog: razred se bere za isti id; lepljenje in vrnitev odlozisca sta pod zaklepom
  // ECC 1, 2: ciljno okno se zabelezi ob zacetku; razred se preveri PRED posiljanjem oznacenega; po dialogu isto okno
  assert.match(m, /ciljNareka = await idAktivnegaOkna\(\)/);
  assert.match(m, /const razred = await razredOkna\(ciljNareka\);[\s\S]*if \(ukaz\) \{/);
  assert.match(m, /\(await idAktivnegaOkna\(\)\) !== ciljNareka/);
  // ECC 4: klici v izrisovalnik imajo rok, zaklep se vedno sprosti
  assert.match(m, /zRokom\(/);
  // ECC 3: nebesedilno odlozisce se ne prepise s praznim
  assert.match(m, /availableFormats\(\)/);
  assert.match(m, /await prilepi\(o\)/);
  // Grok 9: Esc ni na voljo = narek se zavrze
  assert.match(m, /if \(!globalShortcut\.register\("Escape"/);
  // narek-most: zapri v finally
  const most = readFileSync(new URL("../../components/lina2/narek-most.ts", import.meta.url), "utf8");
  assert.match(most, /finally \{\s*zapri\(\);/);
  assert.match(most, /catch \{\s*tok\?\.getTracks\(\)\.forEach/);
  // ECC 5: rod (generacija) namesto boola, da hiter ponovni zagon ne odpre drugega toka
  assert.match(most, /const moj = \+\+rodOdpiranja;/);
  // Grok 4. krog: star klic, ki pade, ne zapre novega posnetka; zacetek ima finally za zaklep
  assert.match(most, /catch \{\s*tok\?\.getTracks\(\)\.forEach\(\(s\) => s\.stop\(\)\);\s*if \(moj === rodOdpiranja\) zapri\(\);/);
  assert.match(m, /try \{\s*ciljNareka = await idAktivnegaOkna\(\);/);
  // pozabljen narek: mikrofon se sam zapre po najvec minuti (advisor)
  assert.match(most, /NAJDALJSI_NAREK_MS = 60_000/);
  assert.match(most, /clearTimeout\(rok\)/);
  assert.match(m, /if \(seja === sejaNareka && narekTece\) \{ zavrziNarek\(\);/);
});
