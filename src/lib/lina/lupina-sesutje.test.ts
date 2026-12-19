/**
 * Lina 0.2.44 Z3: sesutje streznika ne zapre cele Line (telefon, Global Link, SIP): stderr gre v dnevnik v mapi podatkov (vrtenje,
 * brez skrivnosti), do 3 samodejnih ponovnih zagonov z zamikom, nato obvestilo (ne modalno okno) in ostane v pladnju.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

type Odlocitev = { ponovi: boolean; zamikMs: number };
const P = createRequire(import.meta.url)("../../../lupina/pomocniki.js") as {
  odlocitevPonovnegaZagona: (sesutja: number[], zdaj: number) => Odlocitev;
  zakrijVrstico: (v: string) => string;
  dnevnikStreznika: (mapa: string, najvecB?: number) => { pisi: (b: Buffer | string) => void; izprazni: () => void };
};

test("Z3: prva tri sesutja v desetih minutah se ponovno zazenejo z narascajocim zamikom, cetrto ne", () => {
  const t0 = 1_000_000;
  const a = P.odlocitevPonovnegaZagona([t0], t0);
  const b = P.odlocitevPonovnegaZagona([t0, t0 + 5_000], t0 + 5_000);
  const c = P.odlocitevPonovnegaZagona([t0, t0 + 5_000, t0 + 20_000], t0 + 20_000);
  const d = P.odlocitevPonovnegaZagona([t0, t0 + 5_000, t0 + 20_000, t0 + 40_000], t0 + 40_000);
  assert.deepEqual([a.ponovi, b.ponovi, c.ponovi, d.ponovi], [true, true, true, false]);
  assert.ok(a.zamikMs > 0 && b.zamikMs > a.zamikMs && c.zamikMs > b.zamikMs);
});

test("Z3: stara sesutja (izven okna) se ne stejejo", () => {
  const t0 = 1_000_000;
  const dolgo = 11 * 60_000;
  const o = P.odlocitevPonovnegaZagona([t0, t0 + 1000, t0 + 2000, t0 + dolgo], t0 + dolgo);
  assert.equal(o.ponovi, true);
});

test("Z3: skrivnosti v stderr se zakrijejo", () => {
  const v = P.zakrijVrstico("napaka Bearer abcdefghijklmnop1234567890 sk-abcdefghijklmnopqrstuv0123 x=0123456789abcdef0123456789abcdef0123456789abcdef");
  assert.ok(!/abcdefghijklmnop1234567890|sk-abcdefghijklmnopqrstuv0123|0123456789abcdef0123456789abcdef/.test(v), v);
  assert.match(P.zakrijVrstico("navadna napaka v modulu"), /navadna napaka v modulu/);
});

test("ECC: pogoste skrivnosti v stderr se zakrijejo (geslo, Googlov kljuc, Authorization, URL z geslom, piskotek)", () => {
  const vhodi = ["password=hunter2hunter2", "AIzaSyA1234567890abcdefghijklmnopqrstuv", "Authorization: token abc123defXYZ", '{"zeton":"abcd1234efgh5678"}', "postgres://u:geslo9@host/db", "Cookie: sid=xyz789"];
  for (const t of vhodi) {
    const v = P.zakrijVrstico(t);
    assert.ok(!/hunter2|AIzaSy|abc123defXYZ|abcd1234efgh|geslo9|xyz789/.test(v), `${t} -> ${v}`);
  }
});

test("pregled delte: zakrivanje dolge vrstice ne blokira lupine (brez kvadratnega vracanja regexa)", () => {
  for (const v of ["a-".repeat(50000), "a_".repeat(50000), "x".repeat(100000), "token".repeat(20000)]) {
    const t = performance.now();
    P.zakrijVrstico(v);
    assert.ok(performance.now() - t < 300, `${v.slice(0, 6)}: ${Math.round(performance.now() - t)} ms`);
  }
});

test("ECC delta: imena s predpono, vsi piskotki in geslo z @ se zakrijejo; navadno besedilo ostane", () => {
  const vhodi = ["access_token=abcd1234efgh", "DB_PASSWORD=hunter2", "client_secret: s3cr3tvalue", "accessToken=abc12345", "Cookie: a=1; sid=secretval", "Set-Cookie: sid=secretval; Path=/", "postgres://u:p@ss@host/db"];
  for (const t of vhodi) {
    const v = P.zakrijVrstico(t);
    assert.ok(!/abcd1234efgh|hunter2|s3cr3tvalue|abc12345|secretval|p@ss|ss@host/.test(v), `${t} -> ${v}`);
  }
  assert.equal(P.zakrijVrstico("tests pass: 5 ok"), "tests pass: 5 ok");
  assert.equal(P.zakrijVrstico("http://h:80/x?e=a@b"), "http://h:80/x?e=a@b");
  assert.match(P.zakrijVrstico("postgres://u:p@ss@host/db"), /@host\/db/);
});

test("Z3: dnevnik streznika pise v datoteko 0600 v mapi podatkov in se vrti", async () => {
  const mapa = await mkdtemp(path.join(tmpdir(), "lina-dn-"));
  try {
    const d = P.dnevnikStreznika(mapa, 200);
    d.pisi("prva Bearer abcdefghijklmnop1234567890\n");
    for (let i = 0; i < 20; i++) d.pisi(`vrstica ${i} ${"x".repeat(30)}\n`);
    const imena = (await readdir(mapa)).filter((i) => i.startsWith("streznik-napake"));
    assert.ok(imena.includes("streznik-napake.log") && imena.includes("streznik-napake.log.1"), imena.join(","));
    assert.equal((await stat(path.join(mapa, "streznik-napake.log"))).mode & 0o777, 0o600);
    assert.ok((await stat(path.join(mapa, "streznik-napake.log"))).size <= 400);
    const vse = (await readFile(path.join(mapa, "streznik-napake.log"), "utf8")) + (await readFile(path.join(mapa, "streznik-napake.log.1"), "utf8"));
    assert.ok(!/abcdefghijklmnop1234567890/.test(vse));
  } finally {
    await rm(mapa, { recursive: true, force: true });
  }
});

test("slepi pregled: zeton, ki ga meja kosa razdeli, se ne zapise v cistopisu", async () => {
  const mapa = await mkdtemp(path.join(tmpdir(), "lina-dn-"));
  try {
    const d = P.dnevnikStreznika(mapa);
    d.pisi("napaka Bearer abcdefghijklmn");
    d.pisi("op1234567890 konec\n");
    d.pisi("brez novega reda Bearer zzzzzzzzzzzzzzzzzzzz1234");
    d.izprazni();
    const vse = await readFile(path.join(mapa, "streznik-napake.log"), "utf8");
    assert.ok(!/abcdefghijklmn|op1234567890|zzzzzzzzzzzzzzzzzzzz1234/.test(vse), vse);
    assert.match(vse, /konec/);
  } finally {
    await rm(mapa, { recursive: true, force: true });
  }
});

test("Z2: lupina ob sporocilu streznika drzi in sprosca powerSaveBlocker, sprosti ga tudi ob izhodu streznika", () => {
  const main = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  assert.match(main, /m\.lina !== "zapora-spanja"/);
  assert.match(main, /powerSaveBlocker\.start\("prevent-app-suspension"\)/);
  assert.match(main, /powerSaveBlocker\.stop\(zaporaSpanjaId\)/);
  assert.match(main, /strez\.on\("exit"[\s\S]{0,120}sprostiZaporoSpanja\(\)/);
});

test("ECC #10: neuspel ponovni zagon ubije obstalega otroka; oznaka velja samo za tega otroka, star izhod ne prepise novega", () => {
  const main = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  const ulov = main.slice(main.indexOf("async function ponovnoZazeniStreznik"), main.indexOf("function pokazi()"));
  assert.match(ulov, /catch \(e\)[\s\S]*if \(jeZiv\(strez\)\)[\s\S]*prisilniKonec\((?:strez|ubit), process\.platform\)/, "catch ne ubije obstalega otroka");
  // globalna oznaka bi ostala nastavljena, ce uboj ne uspe, in pogoltnila naslednje pravo sesutje
  assert.doesNotMatch(main, /let ubijamNeuspelega/);
  const izhod = main.slice(main.indexOf('.on("exit"'), main.indexOf("await pocakajStreznik"));
  assert.match(izhod, /if \(strez !== ta\) return;/, "izhod starega otroka ne sme ponastaviti novega");
  assert.match(izhod, /if \(ubiti\.has\(ta\)\) return;/, "namerni uboj ni novo sesutje");
});

test("pregled delte 2: vse sheme Authorization, dolga imena, cookie=, geslo z / v URL; brez laznih zadetkov", () => {
  const vhodi = ["Authorization: Negotiate YIIabc123secret", "authorization: AWS4-HMAC-SHA256 Credential=xyzsecret", "Authorization: Bearer: abcsecret", `${"A".repeat(41)}_TOKEN=abc123secret`, "cookie=abcsecret", "http://u:p/wsecret@host/x"];
  for (const t of vhodi) assert.doesNotMatch(P.zakrijVrstico(t), /secret/, t);
  for (const t of ["tests pass: 5 ok", "http://h:80/x?e=a@b", "monkey: banana", "hotkey=ctrl"]) assert.equal(P.zakrijVrstico(t), t);
  for (const v of ["Authorization: " + "a ".repeat(50000), "_TOKEN".repeat(20000) + "=", "http://u:" + "/".repeat(100000)]) {
    const t = performance.now(); P.zakrijVrstico(v);
    assert.ok(performance.now() - t < 300, `${v.slice(0, 12)}: ${Math.round(performance.now() - t)} ms`);
  }
});

test("pregled delte 2 (S3): neuspel uboj ne pusti otroka za vedno oznacenega; lastnik izve", () => {
  const main = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  const ulov = main.slice(main.indexOf("async function ponovnoZazeniStreznik"), main.indexOf("function pokazi()"));
  assert.match(ulov, /setTimeout\(\(\) => \{ if \(jeZiv\(ubit\)\) \{ ubiti\.delete\(ubit\); obvesti\(/, "po neuspelem uboju oznaka ostane");
});

test("pregled delte 2 (N4): sporocilo »zaklenjen« samo, ko je vzrok res zaklep (ne potekel ali zamenjan zeton)", () => {
  const kt = (p: string) => readFileSync(new URL(`../../../openline/android/app/src/main/kotlin/si/safeer/lina/asistent/${p}`, import.meta.url), "utf8");
  const upr = kt("UpravljanjeAplikacijAndroid.kt");
  const odg = upr.slice(upr.indexOf("fun odgovoriIzZaslona"), upr.indexOf("private fun zeton()"));
  assert.match(odg, /fun odgovoriIzZaslona\([^)]*\): IzidOdgovora/, "odgovor ne pove vzroka zavrnitve");
  assert.ok(odg.indexOf("IzidOdgovora.NI_VPRASANJA") >= 0 && odg.indexOf("IzidOdgovora.NI_VPRASANJA") < odg.indexOf("IzidOdgovora.ZAKLENJENO"), "zeton se mora preveriti pred zaklepom");
  const akt = kt("PotrditevDejanjaActivity.kt");
  assert.match(akt, /izid == IzidOdgovora\.ZAKLENJENO\) R\.string\.app_ctrl_res_locked/, "toast izbere besedilo po stanju zaklepa, ne po vzroku");
  assert.doesNotMatch(akt, /if \(odkl\) R\.string\.app_ctrl_res_noanswer/);
});

// --- ECC 0.2.45 (pregled izdane 0.2.44) ---

test("ECC 0.2.45 R1: cakanje na streznik se konca takoj, ko otrok umre (sicer 30 s tisine in ponovni zagon se ne ponovi)", async () => {
  const W = P as unknown as { pocakajStreznik: (vrata: number, rok: number, ziv: () => boolean) => Promise<void> };
  const net = await import("node:net");
  const vrata = await new Promise<number>((res) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const v = (s.address() as { port: number }).port; s.close(() => res(v)); }); });
  const t = performance.now();
  await assert.rejects(W.pocakajStreznik(vrata, 10_000, () => false), /koncal/);
  assert.ok(performance.now() - t < 2000, `${Math.round(performance.now() - t)} ms`);
  const main = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  assert.match(main, /await pocakajStreznik\(vrata, \d+, \(\) => jeZiv\(ta\)\)/, "main.js ne poda zivosti otroka");
});

test("ECC 0.2.45 R2: zakrivanje izdelane vrstice z mnogo »://a:« je hitro (ne kvadratno)", () => {
  for (const v of ["://a:".repeat(16000), "://a:".repeat(40000)]) {
    const t = performance.now();
    P.zakrijVrstico(v);
    assert.ok(performance.now() - t < 100, `${v.length} znakov: ${Math.round(performance.now() - t)} ms`);
  }
});

test("ECC 0.2.45 R3: skrivnost na meji reza 4096 znakov ne uide v naslednjo vrstico", async () => {
  const mapa = await mkdtemp(path.join(tmpdir(), "lina-dn-"));
  try {
    const d = P.dnevnikStreznika(mapa);
    d.pisi("a ".repeat(2050) + "password=hun");
    d.pisi("ter2-SECRETTAIL nadaljevanje\nnaslednja vrstica ostane\n");
    d.izprazni();
    const vse = await readFile(path.join(mapa, "streznik-napake.log"), "utf8");
    assert.doesNotMatch(vse, /SECRETTAIL|hun/, vse.slice(-300));
    assert.match(vse, /naslednja vrstica ostane/);
  } finally {
    await rm(mapa, { recursive: true, force: true });
  }
});

test("ECC 0.2.45 R7: dodatna imena, vrednosti v narekovajih s presledkom, geslo z # v URL in %3D se zakrijejo", () => {
  const vhodi = ["passphrase=abcsecret", "pw=abcsecret", "db_pass: abcsecret", "sessionid=abcsecret", "session_id: abcsecret", "auth=abcsecret", "credential: abcsecret",
    '"password":"abc secret"', "password='x secret'", "postgres://u:pa#secret@h/db", "password%3Dabcsecret"];
  for (const t of vhodi) assert.doesNotMatch(P.zakrijVrstico(t), /secret/, `${t} -> ${P.zakrijVrstico(t)}`);
  for (const t of ["tests pass: 5 ok", "author: Bob", "http://h:80/x?e=a@b", "sessions: 3"]) assert.equal(P.zakrijVrstico(t), t);
});

test("ECC 0.2.45 R9: stderr streznika se bere kot UTF-8 (sumniki na meji kosa niso pokvarjeni)", () => {
  const main = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  assert.match(main, /strez\.stderr\.setEncoding\("utf8"\)/);
});

test("ECC 0.2.45 pregled opomb: dolg kos stderr brez presledkov ne blokira lupine (rez pred iskanjem zadnje besede)", async () => {
  const mapa = await mkdtemp(path.join(tmpdir(), "lina-dn-"));
  try {
    const d = P.dnevnikStreznika(mapa);
    for (const kos of ["A".repeat(65000) + " x", "a=".repeat(30000) + " "]) {
      const t = performance.now();
      d.pisi(kos);
      assert.ok(performance.now() - t < 150, `${kos.slice(0, 4)}: ${Math.round(performance.now() - t)} ms`);
    }
  } finally {
    await rm(mapa, { recursive: true, force: true });
  }
});

test("ECC 0.2.45 R9: zadnji kos stderr, ki pride po izhodu streznika, se izprazni ob zaprtju cevi (ne ostane v ostanku)", () => {
  const main = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  assert.match(main, /ta\.stderr\.on\("close", \(\) => \{ if \(strez === ta \|\| strez === null\) dnevnikNapak\?\.izprazni\(\); \}\)/, "close starega otroka ne sme izprazniti vrstice novega");
});

test("Grok 0.2.45 #1: geslo v URL, daljse od 256 znakov, se zakrije", () => {
  const v = P.zakrijVrstico("postgres://app:" + "a.b.".repeat(70) + "@db.local/lina");
  assert.doesNotMatch(v, /a\.b\.a\.b/, v.slice(0, 80));
});

test("Grok 0.2.45 #2: rep odrezane vrstice, ki pride po izhodu streznika, se ne zapise; vrstica lupine o sesutju ostane", async () => {
  const mapa = await mkdtemp(path.join(tmpdir(), "lina-dn-"));
  try {
    const d = P.dnevnikStreznika(mapa) as ReturnType<typeof P.dnevnikStreznika> & { lupina: (b: string) => void };
    d.pisi("geslo" + "x".repeat(5000));
    d.lupina("lupina: streznik se je sesul (koda 1)\n");
    d.pisi(" horse battery staple\nnova vrstica\n");
    d.pisi("geslo" + "y".repeat(5000));
    d.lupina("lupina: druga\n");
    d.pisi(" correct pony glue");
    d.izprazni();
    const vse = await readFile(path.join(mapa, "streznik-napake.log"), "utf8");
    assert.doesNotMatch(vse, /horse battery staple/);
    assert.doesNotMatch(vse, /correct pony glue/, "rep brez nove vrstice ob zaprtju cevi");
    assert.match(vse, /streznik se je sesul/);
    assert.match(vse, /nova vrstica/);
  } finally {
    await rm(mapa, { recursive: true, force: true });
  }
  const main = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  assert.match(main, /dnevnikNapak\?\.lupina\(`lupina: streznik se je sesul/);
  // exit ne sme izprazniti (ponastavi rez pred zadnjim kosom); izprazni samo zaprtje cevi
  const izhod = main.slice(main.indexOf('strez.on("exit"'), main.indexOf("await pocakajStreznik"));
  assert.doesNotMatch(izhod, /izprazni\(\)/);
});

test("Grok 0.2.45 #4: vrednost v narekovajih, daljsa od 512 znakov, se zakrije cela", () => {
  const v = P.zakrijVrstico('password="' + "ab ".repeat(257) + '"');
  assert.doesNotMatch(v, /ab ab/, v.slice(0, 80));
});

test("Pregled delte: nezakljucen narekovaj za imenom skrivnosti zakrije vse do konca vrstice", () => {
  const v = P.zakrijVrstico('password="my secret phrase');
  assert.doesNotMatch(v, /secret|phrase/, v);
  assert.doesNotMatch(P.zakrijVrstico("token='abc def"), /def/);
  assert.match(P.zakrijVrstico('user="ana" ok'), /ana/);
});

test("Odprto 0.2.45: nov otrok zacne s cistim dnevnikom (rez prejsnjega ne poje prve vrstice), pozni kos starega otroka se po zagonu novega ne zapise", async () => {
  const main = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  assert.match(main, /dnevnikNapak\.izprazni\(\); \/\/ nov otrok/);
  assert.match(main, /strez\.stderr\.on\("data", \(kos\) => \{ if \(strez === otrok \|\| strez === null\) dnevnikNapak\.pisi\(kos\); \}\)/);
  const mapa = await mkdtemp(path.join(tmpdir(), "lina-dn-"));
  try {
    const d = P.dnevnikStreznika(mapa);
    d.pisi("geslo" + "z".repeat(5000));
    d.izprazni();
    d.pisi("prva vrstica novega\n");
    d.izprazni();
    assert.match(await readFile(path.join(mapa, "streznik-napake.log"), "utf8"), /prva vrstica novega/);
  } finally {
    await rm(mapa, { recursive: true, force: true });
  }
});

test("Testni PC 15. 12.: izrisovalnik okna, ki ga ubije OOM, se znova nalozi (ne ostane belo okno), z omejitvijo ponovitev", () => {
  const main = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  const i = main.indexOf('"render-process-gone"');
  assert.ok(i > 0, "ni obdelave render-process-gone");
  const blok = main.slice(i, i + 700);
  assert.match(blok, /dnevnikNapak\?\.lupina\(/, "padec izrisa mora v dnevnik");
  assert.match(blok, /clean-exit/);
  assert.match(blok, /odlocitevPonovnegaZagona\(/, "brez omejitve bi se okno lahko nalagalo v zanki");
  assert.match(blok, /webContents\.reload\(\)/);
  assert.match(blok, /isDestroyed\(\)/);
  assert.match(blok, /else obvesti\(/, "po izcrpanih poskusih okno ne sme tiho ostati belo");
  assert.match(blok, /koncujem/, "med koncem Line se okno ne nalaga znova (Grok 15. 12.)");
  assert.match(blok, /launch-failed/, "launch-failed in integrity-failure se ne ponavljata");
  assert.match(blok, /try \{[^}]*reload\(\)/, "reload na unicenem webContents ne sme vreci");
});

test("Grok D #26: slovensko ime gesla (geslo=, \"geslo\":) je zakrito, navadno besedilo z besedo geslo ostane", () => {
  for (const t of ["geslo=secret123", '{"geslo":"abcsecret"}', "LINA_GESLO=secretx", "novo_geslo: secretz"]) assert.doesNotMatch(P.zakrijVrstico(t), /secret/, `${t} -> ${P.zakrijVrstico(t)}`);
  assert.equal(P.zakrijVrstico("geslo ni nastavljeno"), "geslo ni nastavljeno");
});
