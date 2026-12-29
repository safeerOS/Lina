// N7 (0.2.64): programi na Lininem zaslonu v bwrap; dovoljena datoteka je kopija, ki jo tekoci program vidi brez ponovnega zagona.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { seznamKopij } from "./kopije-prepisov.server.ts";
import { BESEDILA_PESKOVNIKA, dovoliDatoteko, enolicnoIme, koncajNalogo, mapaPrenosov, MAPA_NESHRANJENO, opisNeshranjenega, predlogDatoteke, prenosi, pripraviZagon, shraniPrenose, shraniSpremembe, zabeleziZagon, zazeniVPeskovniku, type Obseg, type PredlogDatoteke } from "./peskovnik-zaslona.server.ts";

process.env.PORT = "8080"; // kot v Lininem strezniku: brez znanih vrat se program ne zazene
delete process.env.NITRO_PORT;
const KOREN = mkdtempSync(path.join(tmpdir(), "s64-pesk-"));
const otroci: ChildProcess[] = [];
after(() => {
  for (const p of otroci) p.kill("SIGKILL");
  rmSync(KOREN, { recursive: true, force: true });
});
/** gtk-launch in xdotool v preizkusih nikoli ne tečeta (zagon in izvedba sta nadomeščena), zato ju ni treba imeti nameščenih; drugo je pravo. */
const najdi = (i: string) => (["gtk-launch", "xdotool"].includes(i) || existsSync(`/usr/bin/${i}`) ? `/usr/bin/${i}` : null);
const preveri = (program: string, args: string[], env: NodeJS.ProcessEnv) =>
  new Promise<boolean>((r) => spawn(program, args, { env, stdio: "ignore" }).once("error", () => r(false)).once("exit", (k) => r(k === 0)));

/** Podatki Line in lastnikov dom z nekaj datotekami; nic ni na pravem domu. */
function okolje() {
  const m = mkdtempSync(path.join(KOREN, "t-"));
  const root = path.join(m, "podatki"), dom = path.join(m, "dom");
  for (const p of [root, dom, path.join(dom, ".ssh"), path.join(dom, "Projekt", "pod")]) mkdirSync(p, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(dom, ".ssh", "id_ed25519"), "KLJUC");
  writeFileSync(path.join(dom, "porocilo.txt"), "izvirnik\n", { mode: 0o640 });
  writeFileSync(path.join(dom, "Projekt", "a.txt"), "a");
  writeFileSync(path.join(dom, "Projekt", "pod", "b.txt"), "b");
  writeFileSync(path.join(root, "kljuci.json"), "SKRIVNOST");
  writeFileSync(path.join(root, "linin-zaslon.auth"), "");
  const env = { PATH: "/usr/bin:/bin", LANG: "C.UTF-8", DISPLAY: ":59", XAUTHORITY: path.join(root, "linin-zaslon.auth") };
  return { root, dom, env, odv: { najdi, dom } };
}
type O = ReturnType<typeof okolje>;
/** Program v peskovniku, ki izvaja vrstice (sh); isti pid ves preizkus. */
async function lupina(o: O) {
  const z = await pripraviZagon(o.root, "/bin/sh", [], { env: o.env, preveri }, o.odv);
  assert.ok(z, "peskovnik deluje");
  const p = spawn(z.program, z.args, { env: z.env, stdio: ["pipe", "pipe", "inherit"], detached: true });
  otroci.push(p);
  await zabeleziZagon(o.root, p.pid!);
  let izpis = "";
  p.stdout!.on("data", (d: Buffer) => (izpis += d.toString()));
  const reci = async (ukaz: string) => {
    izpis = "";
    p.stdin!.write(`{ ${ukaz}; } 2>&1; echo "#konec $?"\n`);
    for (let i = 0; i < 300 && !/#konec \d+\n/.test(izpis); i++) await new Promise((r) => setTimeout(r, 20));
    return izpis.replace(/#konec \d+\n$/, "").trim();
  };
  return { reci, p };
}
async function dovoli(o: O, pot: string, obseg: Obseg) {
  const p = await predlogDatoteke(o.root, pot, obseg, o.odv);
  assert.ok(!("napaka" in p), JSON.stringify(p));
  const d = await dovoliDatoteko(o.root, "n1", p, o.odv);
  assert.ok(!("napaka" in d), JSON.stringify(d));
  return d.pot;
}
const zavrnjena = async (o: O, pot: string, obseg: Obseg = "branje") => {
  const p = await predlogDatoteke(o.root, pot, obseg, o.odv);
  return "napaka" in p ? p.napaka : `dovoljeno ${(p as PredlogDatoteke).pot}`;
};

describe("N7: peskovnik Lininega zaslona", { skip: process.platform !== "linux" && "bwrap je samo na Linuxu" }, () => {
  it("program ne vidi lastnikovega doma, podatkov Line in okolja drugih procesov; dovoljeno datoteko vidi ISTI pid", async () => {
    const o = okolje();
    const l = await lupina(o);
    const izvirnik = path.join(o.dom, "porocilo.txt");
    assert.equal(readFileSync(izvirnik, "utf8"), "izvirnik\n", "brez peskovnika je berljiva");
    const pid = await l.reci("echo $$");
    for (const p of [izvirnik, path.join(o.dom, ".ssh/id_ed25519"), path.join(o.root, "kljuci.json"), `/proc/${process.pid}/environ`, `/proc/${process.pid}/root${izvirnik}`]) {
      assert.match(await l.reci(`cat '${p}'`), /No such file|Permission denied/, p);
    }
    assert.equal(await l.reci("ls -A ~/Dovoljeno/*/ | grep -v : | tr -d '\\n'"), "", "»dovoljeno« je ob zagonu prazno");
    assert.match(await l.reci("touch /usr/x; touch /etc/x"), /Read-only[^]*Read-only/);
    const kje = await dovoli(o, izvirnik, "branje");
    assert.equal(await l.reci(`cat '${kje}'`), "izvirnik");
    assert.equal(await l.reci("echo $$"), pid, "isti proces, brez ponovnega zagona");
    assert.match(await l.reci(`echo x > '${kje}'; chmod 600 '${kje}'; rm -f '${kje}'`), /Read-only[^]*Read-only[^]*Read-only/, "samo branje ne dovoli zapisa");
    assert.deepEqual(await koncajNalogo(o.root, "n1"), []);
    assert.match(await l.reci(`cat '${kje}'`), /No such file/, "dovoljenje ne preide na drugo nalogo");
    assert.ok(existsSync(path.join(o.root, "linin-zaslon-naloga", "dom")), "tekoci program svoj dom obdrzi");
    l.p.stdin!.end();
    await new Promise((r) => l.p.once("exit", r));
    await koncajNalogo(o.root, "n1");
    assert.equal(existsSync(path.join(o.root, "linin-zaslon-naloga")), false, "zacasni dom je po nalogi izbrisan");
  });

  it("spreminjanje: izvirnik se spremeni samo, ce je enak kot ob dovoljenju; prejsnja razlicica ostane v kopijah", async () => {
    const o = okolje();
    const l = await lupina(o);
    const izvirnik = path.join(o.dom, "porocilo.txt");
    const kje = await dovoli(o, izvirnik, "spreminjanje");
    assert.deepEqual(await shraniSpremembe(o.root, "n1"), { shranjene: [], spori: [], napake: [], izbrisane: [] }, "nespremenjena kopija");
    await l.reci(`echo novo > '${kje}.tmp' && mv '${kje}.tmp' '${kje}'`); // tako shrani vecina programov
    assert.equal(readFileSync(izvirnik, "utf8"), "izvirnik\n", "program izvirnika ne doseze");
    assert.deepEqual(await shraniSpremembe(o.root, "n1"), { shranjene: [izvirnik], spori: [], napake: [], izbrisane: [] });
    assert.equal(readFileSync(izvirnik, "utf8"), "novo\n");
    assert.equal(statSync(izvirnik).mode & 0o777, 0o640);
    assert.deepEqual((await seznamKopij(o.root)).map((k) => [k.pot, k.velikost]), [[izvirnik, 9]], "prejsnja razlicica");
    // spor: lastnik je medtem izvirnik spremenil
    writeFileSync(izvirnik, "lastnikovo\n");
    await l.reci(`echo programovo > '${kje}'`);
    const s = await shraniSpremembe(o.root, "n1");
    assert.deepEqual([s.shranjene, s.spori.map((x) => x.pot)], [[], [izvirnik]]);
    writeFileSync(izvirnik, "se novejse\n");
    assert.equal((await shraniSpremembe(o.root, "n1", s.spori)).shranjene.length, 0, "potrditev velja samo za prikazano razlicico");
    assert.equal(readFileSync(izvirnik, "utf8"), "se novejse\n");
    const s2 = await shraniSpremembe(o.root, "n1");
    assert.deepEqual((await shraniSpremembe(o.root, "n1", s2.spori)).shranjene, [izvirnik]);
    // neshranjeno ob koncu naloge ostane lastniku
    await l.reci(`echo zadnje > '${kje}'`);
    const [n, ...vec] = await koncajNalogo(o.root, "n1");
    assert.ok(n?.mapa.startsWith(path.join(o.root, MAPA_NESHRANJENO)));
    assert.deepEqual([n.imena, n.vseh, vec], [["porocilo.txt"], 1, []]);
    assert.equal(readFileSync(path.join(n.mapa, readdirSync(n.mapa)[0]!, "porocilo.txt"), "utf8"), "zadnje\n");
    assert.match(opisNeshranjenega([n], "sl"), /so v mapi \/.*: porocilo\.txt\.$/);
    assert.match(opisNeshranjenega([{ ...n, vseh: 5 }], "en"), /are in the folder \/.*: porocilo\.txt and 4 more\.$/);
    assert.equal(readFileSync(izvirnik, "utf8"), "programovo\n");
  });

  it("povezava, ki jo podtakne program, ne prebere in ne prepise tuje datoteke", async () => {
    const o = okolje();
    const l = await lupina(o);
    const izvirnik = path.join(o.dom, "porocilo.txt");
    const kljuc = path.join(o.dom, ".ssh", "id_ed25519");
    const kje = await dovoli(o, izvirnik, "spreminjanje");
    await l.reci(`rm '${kje}'; ln -s '${kljuc}' '${kje}'`);
    assert.deepEqual((await shraniSpremembe(o.root, "n1")).shranjene, []);
    // zamenjana nadmapa: ime datoteke je pravo, mapa pa kaze v .ssh
    const mapa = path.dirname(kje);
    writeFileSync(path.join(o.dom, ".ssh", "porocilo.txt"), "TUJE");
    await l.reci(`mv '${mapa}' '${mapa}-prej'; ln -s '${path.dirname(kljuc)}' '${mapa}'`);
    assert.deepEqual((await shraniSpremembe(o.root, "n1")).shranjene, []);
    assert.equal(readFileSync(izvirnik, "utf8"), "izvirnik\n");
    // nova dovoljena datoteka ne gre skozi podtaknjeno povezavo
    await dovoli(o, path.join(o.dom, "Projekt", "a.txt"), "spreminjanje");
    assert.deepEqual(readdirSync(path.join(o.dom, ".ssh")).sort(), ["id_ed25519", "porocilo.txt"]);
    await koncajNalogo(o.root, "n1");
    assert.equal(readFileSync(kljuc, "utf8"), "KLJUC");
    assert.deepEqual(readdirSync(path.join(o.dom, ".ssh")).sort(), ["id_ed25519", "porocilo.txt"], "ciscenje povezavi ne sledi");
  });

  it("mapa: skrite datoteke, skrivnosti in povezave niso kopirane; nova datoteka pride v izvirnik, izbrisana v njem ostane", async () => {
    const o = okolje();
    const mapa = path.join(o.dom, "Projekt");
    writeFileSync(path.join(mapa, ".env"), "GESLO");
    writeFileSync(path.join(mapa, "strežnik.pem"), "KLJUC");
    symlinkSync(path.join(o.dom, ".ssh"), path.join(mapa, "bliznjica"));
    const p = await predlogDatoteke(o.root, mapa, "spreminjanje", o.odv);
    assert.ok(!("napaka" in p));
    assert.deepEqual([p.mapa, p.datotek, p.bajtov, p.izpuscenih], [true, 2, 2, 3]);
    const l = await lupina(o);
    const kje = await dovoli(o, mapa, "spreminjanje");
    assert.equal(await l.reci(`cd '${kje}' && find . -type f -o -type l | sort | tr '\\n' ' '`), "./a.txt ./pod/b.txt");
    await l.reci(`cd '${kje}'; mkdir nova; echo n > nova/n.txt; echo a2 > a.txt; rm pod/b.txt`);
    const iz = await shraniSpremembe(o.root, "n1");
    assert.deepEqual([iz.shranjene.sort(), iz.izbrisane], [[path.join(mapa, "a.txt"), path.join(mapa, "nova", "n.txt")], [path.join(mapa, "pod", "b.txt")]]);
    assert.equal(readFileSync(path.join(mapa, "pod", "b.txt"), "utf8"), "b");
    await koncajNalogo(o.root, "n1");
  });

  it("nikoli: kljuci, skrite mape, podatki Line, profil brskalnika, dom ali koren, sistem; tudi prek povezave", async () => {
    const o = okolje();
    const d = (...x: string[]) => path.join(o.dom, ...x);
    symlinkSync(d(".ssh"), d("moje"));
    symlinkSync(path.join(o.root, "kljuci.json"), d("navadno.txt"));
    mkdirSync(d("Kopija profila"));
    writeFileSync(d("Kopija profila", "logins.json"), "{}");
    for (const p of [d(".ssh"), d(".ssh", "id_ed25519"), "~/.gnupg", d("moje"), d("moje", "id_ed25519"), d("navadno.txt"), o.root, path.join(o.root, "x"), d("snap", "firefox"), d("Kopija profila"), d("Kopija profila", "logins.json"), o.dom, path.dirname(o.dom), "/"]) {
      assert.equal(await zavrnjena(o, p), "prepovedana", p);
    }
    for (const p of ["/etc/passwd", "/proc/self/environ", "/run/user"]) assert.equal(await zavrnjena(o, p), "zunaj", p);
    for (const p of ["porocilo.txt", `${o.dom}/x/../porocilo.txt`, `${o.dom}/a\nb`, `${o.dom}/a‮b`]) assert.equal(await zavrnjena(o, p), "pot", p);
    assert.equal(await zavrnjena(o, d("ni")), "ni");
    assert.equal(await zavrnjena({ ...o, odv: { ...o.odv, prosto: async () => 1000 } } as O, d("porocilo.txt")), "prostor");
  });

  it("priponka v prejetih datotekah: samo branje; konec ene naloge ne umakne dovoljenja druge", async () => {
    const o = okolje();
    const mapa = path.join(o.root, "prejete-datoteke");
    mkdirSync(mapa);
    for (const i of ["racun.pdf", "kljuc.pem"]) writeFileSync(path.join(mapa, i), i);
    assert.equal(await zavrnjena(o, path.join(mapa, "racun.pdf"), "spreminjanje"), "prepovedana");
    assert.equal(await zavrnjena(o, path.join(mapa, "kljuc.pem")), "prepovedana");
    assert.equal(await zavrnjena(o, mapa), "prepovedana");
    const l = await lupina(o);
    const kje = await dovoli(o, path.join(mapa, "racun.pdf"), "branje");
    await koncajNalogo(o.root, "n2");
    assert.equal(await l.reci(`cat '${kje}'`), "racun.pdf");
    await koncajNalogo(o.root, "n1");
    assert.match(await l.reci(`cat '${kje}'`), /No such file/);
  });

  it("datoteka, ki se po vprasanju spremeni ali zamenja s povezavo: dovoljenje ugasne", async () => {
    const o = okolje();
    const pot = path.join(o.dom, "porocilo.txt");
    const p = await predlogDatoteke(o.root, "~/porocilo.txt", "branje", o.odv);
    assert.ok(!("napaka" in p));
    assert.equal(p.pot, pot);
    writeFileSync(pot, "zamenjano med vprasanjem");
    assert.deepEqual(await dovoliDatoteko(o.root, "n1", p, o.odv), { napaka: "spremenjena" });
    unlinkSync(pot);
    symlinkSync(path.join(o.dom, ".ssh", "id_ed25519"), pot);
    assert.deepEqual(await dovoliDatoteko(o.root, "n1", p, o.odv), { napaka: "prepovedana" });
    await koncajNalogo(o.root, "n1");
  });

  it("brez bwrap, z nedelujocim bwrap ali na drugi platformi: zagona ni", async () => {
    const o = okolje();
    const z = (x: object, pr = preveri) => pripraviZagon(o.root, "/bin/sh", [], { env: o.env, preveri: pr }, { ...o.odv, ...x });
    assert.equal(await z({ najdi: () => null }), null);
    assert.equal(await z({ platforma: "win32" }), null);
    assert.equal(await z({}, async () => false), null);
    assert.ok(await z({}));
    await koncajNalogo(o.root, "n1");
  });

  it("0.2.64 C3: brskalnik Chromium dobi zastavico za dostopnost (sicer je okno brez elementov), tudi prek gtk-launch; drug program ne", async () => {
    const o = okolje();
    const vnosi = path.join(o.root, "..", "vnosi");
    mkdirSync(vnosi);
    writeFileSync(path.join(vnosi, "google-chrome.desktop"), "[Desktop Entry]\nName=Chrome\nExec=/usr/bin/google-chrome-stable %U\n[Desktop Action a]\nExec=/usr/bin/google-chrome-stable --incognito\nTryExec=/usr/bin/google-chrome-stable\n");
    writeFileSync(path.join(vnosi, "xed.desktop"), "[Desktop Entry]\nExec=xed %U\n");
    writeFileSync(path.join(vnosi, "org.gnome.Calendar.desktop"), "[Desktop Entry]\nExec=gnome-calendar %U\nDBusActivatable=true\nIcon=x\n");
    const z = async (program: string, args: string[]) => (await pripraviZagon(o.root, program, args, { env: o.env, preveri }, { ...o.odv, vnosi: [vnosi] }))!.args;
    const F = "--force-renderer-accessibility";
    assert.deepEqual((await z("/usr/bin/google-chrome-stable", ["https://a.si"])).slice(-3), ["/usr/bin/google-chrome-stable", F, "https://a.si"]);
    assert.deepEqual((await z("/usr/bin/xed", ["a"])).slice(-2), ["/usr/bin/xed", "a"]);
    const dom = path.join(o.root, "linin-zaslon-naloga", "vnosi", "applications");
    assert.deepEqual((await z("/usr/bin/gtk-launch", ["xed"])).slice(-2), ["/usr/bin/gtk-launch", "xed"]);
    assert.deepEqual((await z("/usr/bin/gtk-launch", ["../../google-chrome"])).slice(-2), ["/usr/bin/gtk-launch", "../../google-chrome"]);
    assert.equal(existsSync(dom), false, "drugih vnosov ne prepise");
    assert.deepEqual((await z("/usr/bin/gtk-launch", ["google-chrome"])).slice(-2), ["/usr/bin/gtk-launch", "google-chrome"]);
    assert.deepEqual(readFileSync(path.join(dom, "google-chrome.desktop"), "utf8").match(/^(?:Try)?Exec=.*$/gm), [`Exec=/usr/bin/google-chrome-stable ${F} %U`, `Exec=/usr/bin/google-chrome-stable ${F} --incognito`, "TryExec=/usr/bin/google-chrome-stable"]);
    await z("/usr/bin/gtk-launch", ["org.gnome.Calendar"]);
    assert.equal(readFileSync(path.join(dom, "org.gnome.Calendar.desktop"), "utf8"), "[Desktop Entry]\nExec=gnome-calendar %U\nIcon=x\n", "aktivacije prek D-Bus na Lininem vodilu ni");
    await koncajNalogo(o.root, "n1");
  });

  it("po sesutju Line: spremenjene kopije se ob naslednjem zagonu ohranijo, zacasni dom ne", async () => {
    const o = okolje();
    const m = path.join(o.root, "linin-zaslon-naloga");
    for (const p of ["dom", "spreminjanje/ab"]) mkdirSync(path.join(m, p), { recursive: true });
    writeFileSync(path.join(m, "dom", "star-profil"), "x");
    writeFileSync(path.join(m, "spreminjanje", "ab", "delo.txt"), "delo");
    assert.ok(await pripraviZagon(o.root, "/bin/sh", [], { env: o.env, preveri }, o.odv));
    assert.equal(existsSync(path.join(m, "dom", "star-profil")), false);
    const n = path.join(o.root, MAPA_NESHRANJENO);
    const k = path.join(n, readdirSync(n)[0]!);
    assert.equal(readFileSync(path.join(k, readdirSync(k).find((x) => x.startsWith("drugo-"))!, "delo.txt"), "utf8"), "delo");
    assert.equal(readFileSync(path.join(k, "domaca-mapa", "star-profil"), "utf8"), "x");
    const [javljeno] = await koncajNalogo(o.root, "n1");
    assert.deepEqual([javljeno?.mapa, javljeno?.imena], [k, ["ab", "star-profil"]], "prva naslednja naloga pove, kje je");
    assert.deepEqual(await koncajNalogo(o.root, "n1"), [], "samo enkrat");
  });
});

/** Mapa ~/Recepti, dovoljena za spreminjanje; `delo` jo spremeni tako, kot bi jo program (pot kopije na disku). */
async function recepti(delo: (mapa: string, o: O) => void | Promise<void>) {
  const o = okolje();
  const izv = path.join(o.dom, "Recepti");
  mkdirSync(path.join(izv, "pod"), { recursive: true });
  writeFileSync(path.join(izv, "juha.txt"), "stara\n");
  writeFileSync(path.join(izv, "pod", "x.txt"), "x");
  await dovoli(o, izv, "spreminjanje");
  const sp = path.join(o.root, "linin-zaslon-naloga", "spreminjanje");
  const mapa = path.join(sp, readdirSync(sp)[0]!, "Recepti");
  await delo(mapa, o);
  return { o, izv, mapa };
}
const vse = (p: string): string[] => (existsSync(p) ? (readdirSync(p, { recursive: true }) as string[]) : []);

describe("ime datoteke brez poti: dovoljenje iz narocila samo, ce je datoteka s tem imenom ena (lastnik 22. 12. 2026 16:34)", () => {
  const drevo = () => {
    const m = mkdtempSync(path.join(KOREN, "i-")), dom = path.join(m, "dom"), disk = path.join(m, "disk");
    for (const p of [path.join(dom, "Dokumenti"), path.join(dom, ".skrito"), path.join(disk, "a", "b")]) mkdirSync(p, { recursive: true });
    const pot = path.join(dom, "Dokumenti", "Žiga dopis.odt");
    writeFileSync(pot, "x");
    writeFileSync(path.join(disk, "a", "drugo.odt"), "x");
    return { pot, dom, disk, koreni: [dom, disk, path.join(m, "te-mape-ni"), path.join(dom, "Dokumenti")] };
  };
  it("ena sama: da; skrite mape niso med tistimi, ki jih Lina odpira; manjkajoc koren in mapa, nasteta dvakrat, ne motita", async () => {
    const o = drevo();
    writeFileSync(path.join(o.dom, ".skrito", "Žiga dopis.odt"), "x");
    assert.equal(await enolicnoIme(o.pot, undefined, o), true);
  });
  it("se ena kjerkoli (druga velikost crk, razstavljena crka, povezava) ali je ni med koreni: ne", async () => {
    for (const druga of ["Žiga dopis.odt", "žiga DOPIS.odt", "Žiga dopis.odt".normalize("NFD")]) {
      const o = drevo();
      writeFileSync(path.join(o.disk, "a", "b", druga), "x");
      assert.equal(await enolicnoIme(o.pot, undefined, o), false, druga);
    }
    const o = drevo();
    symlinkSync(o.pot, path.join(o.disk, "Žiga dopis.odt"));
    assert.equal(await enolicnoIme(o.pot, undefined, o), false, "povezava");
    assert.equal(await enolicnoIme(o.pot, undefined, { koreni: [path.join(o.disk, "a")] }), false, "naslov ni pregledan");
  });
  it("nedokoncan pregled ni dokaz: rok ali ustavljena naloga = ne", async () => {
    const o = drevo();
    assert.equal(await enolicnoIme(o.pot, undefined, { ...o, rokMs: -1 }), false);
    assert.equal(await enolicnoIme(o.pot, AbortSignal.abort(), o), false);
  });
});

describe("N7: nobena sprememba ne izgine tiho (pregled 22. 12. 2026)", { skip: process.platform !== "linux" && "bwrap je samo na Linuxu" }, () => {
  const nova = (m: string) => writeFileSync(path.join(m, "juha.txt"), "NOVA, pomembno delo\n");
  const prosti = (o: O) => { for (const x of ["pod", "zaklenjena"]) try { chmodSync(path.join(o.root, "linin-zaslon-naloga", "odklopljeno", x), 0o700); } catch { /* ni */ } };
  for (const [ime, delo, izpusceno] of [
    ["datoteka z imenom iz profila brskalnika", (m) => (nova(m), writeFileSync(path.join(m, "Cookies"), "x")), "Cookies"],
    ["vec kot 20000 vnosov", (m) => { nova(m); mkdirSync(path.join(m, "arhiv")); for (let i = 0; i < 20_001; i++) mkdirSync(path.join(m, "arhiv", `d${i}`)); }, ""],
    ["nova skrita datoteka in kljuc", (m) => (nova(m), writeFileSync(path.join(m, ".osnutek.txt"), "x"), writeFileSync(path.join(m, "pod", "predstavitev.key"), "x")), ".osnutek.txt"],
    ["datoteka ob dovoljeni mapi", (m) => (nova(m), writeFileSync(path.join(m, "..", "kopija.txt"), "x")), "kopija.txt"],
    ["povezava", (m, o) => (nova(m), symlinkSync(path.join(o.dom, ".ssh"), path.join(m, "bliznjica"))), "bliznjica"],
  ] as [string, (m: string, o: O) => void, string][]) it(`${ime}: sprememba pride v izvirnik, kar tja ne sme, je javljeno in ohranjeno`, async () => {
    const { o, izv } = await recepti(delo);
    const s = await shraniSpremembe(o.root, "n1");
    assert.equal(readFileSync(path.join(izv, "juha.txt"), "utf8"), "NOVA, pomembno delo\n");
    assert.ok(s.shranjene.includes(path.join(izv, "juha.txt")));
    const n = await koncajNalogo(o.root, "n1");
    if (!izpusceno) return assert.deepEqual([s.napake, n], [[], []]);
    assert.ok(s.napake.some((x) => x.endsWith(`/${izpusceno}`)), JSON.stringify(s.napake));
    assert.ok(!vse(izv).some((x) => x.endsWith(izpusceno)), "v izvirnik ni slo");
    assert.equal(n.length, 1);
    assert.ok(vse(n[0]!.mapa).some((x) => x.endsWith(izpusceno)), "ohranjeno");
  });
  it("zaklep odprtega dokumenta (.~lock…#) ni lastnikovo delo; nespremenjena mapa se izbrise brez sporocila", async () => {
    const { o } = await recepti((m) => (writeFileSync(path.join(m, ".~lock.juha.txt#"), "x"), chmodSync(path.join(m, "juha.txt"), 0o644)));
    assert.deepEqual(await shraniSpremembe(o.root, "n1"), { shranjene: [], spori: [], napake: [], izbrisane: [] });
    assert.deepEqual(await koncajNalogo(o.root, "n1"), []);
    assert.equal(existsSync(path.join(o.root, MAPA_NESHRANJENO)), false);
  });
  it("neberljiva podmapa ali mapa, ki jo program zamenja z datoteko: ni »ni sprememb«, vse je ohranjeno", async () => {
    const a = await recepti((m) => { nova(m); mkdirSync(path.join(m, "zaklenjena")); writeFileSync(path.join(m, "zaklenjena", "x"), "x"); chmodSync(path.join(m, "zaklenjena"), 0); });
    assert.deepEqual((await shraniSpremembe(a.o.root, "n1")).napake, [a.izv]);
    const [n] = await koncajNalogo(a.o.root, "n1");
    assert.deepEqual(n?.imena, ["Recepti"]);
    const z = path.join(n!.mapa, readdirSync(n!.mapa)[0]!, "Recepti", "zaklenjena");
    chmodSync(z, 0o700);
    assert.deepEqual(readdirSync(z), ["x"]);
    prosti(a.o);
    const b = await recepti((m) => (rmSync(m, { recursive: true }), writeFileSync(m, "vsebina namesto mape")));
    assert.deepEqual((await shraniSpremembe(b.o.root, "n1")).napake, [b.izv]);
    assert.equal((await koncajNalogo(b.o.root, "n1")).length, 1);
  });
  it("mape za neshranjeno ni mogoce narediti (npr. poln disk): dovoljenje vseeno ugasne, lastnik dobi pot, ob naslednji nalogi gre na svoje mesto", async () => {
    const { o } = await recepti((m) => nova(m));
    writeFileSync(path.join(o.root, MAPA_NESHRANJENO), "ovira");
    const [n] = await koncajNalogo(o.root, "n1");
    assert.equal(n?.mapa, path.join(o.root, "linin-zaslon-naloga", "odklopljeno"));
    assert.ok(vse(n!.mapa).some((x) => x.endsWith("juha.txt")));
    assert.deepEqual(vse(path.join(o.root, "linin-zaslon-naloga", "spreminjanje")), [], "naslednja naloga je ne vidi");
    unlinkSync(path.join(o.root, MAPA_NESHRANJENO));
    assert.ok(await pripraviZagon(o.root, "/bin/sh", [], { env: o.env, preveri }, o.odv));
    const [potem] = await koncajNalogo(o.root, "n2");
    assert.ok(potem?.mapa.startsWith(path.join(o.root, MAPA_NESHRANJENO)));
    assert.ok(vse(potem!.mapa).some((x) => x.endsWith("juha.txt")));
  });
  it("prenos v zacasni domaci mapi (Prenosi/racun.pdf) ne izgine z njo; nedokoncan prenos in skrite nastavitve niso delo", async () => {
    const o = okolje();
    const l = await lupina(o);
    await l.reci("mkdir -p ~/Prenosi ~/.config; echo pdf > ~/Prenosi/racun.pdf; echo pol > ~/Prenosi/film.mkv.part; echo n > ~/.config/n; ln -s /etc/passwd ~/povezava");
    const [n] = await koncajNalogo(o.root, "n1");
    assert.deepEqual([n?.imena, n?.vseh], [["racun.pdf"], 1]);
    assert.equal(readFileSync(path.join(n!.mapa, "domaca-mapa", "Prenosi", "racun.pdf"), "utf8"), "pdf\n");
  });
  it("po sesutju Line: nespremenjena kopija ni »neshranjeno«, spremenjena je", async () => {
    for (const [delo, imena] of [[() => undefined, undefined], [nova, ["juha.txt"]]] as [(m: string) => void, string[] | undefined][]) {
      const { o } = await recepti((m) => delo(m));
      // nov proces Line: sejo pozna samo se z diska
      const drugi = (await import(`./peskovnik-zaslona.server.ts?${imena ? "a" : "b"}${Date.now()}`)) as typeof import("./peskovnik-zaslona.server.ts");
      assert.ok(await drugi.pripraviZagon(o.root, "/bin/sh", [], { env: o.env, preveri }, o.odv));
      assert.deepEqual((await drugi.koncajNalogo(o.root, "n2"))[0]?.imena, imena);
    }
  });
  it("program zapise zadnjo spremembo, medtem ko Lina prepisuje: ostane sprememba in pride v izvirnik; sredi shranjevanja Lina pocaka", async () => {
    const o = okolje();
    const izv = path.join(o.dom, "porocilo.txt");
    await dovoli(o, izv, "spreminjanje");
    const sp = path.join(o.root, "linin-zaslon-naloga", "spreminjanje");
    const kopija = path.join(sp, readdirSync(sp)[0]!, "porocilo.txt");
    writeFileSync(kopija, "PRVA POLOVICA\n");
    const t = setTimeout(() => appendFileSync(kopija, "DRUGA POLOVICA\n"), 300);
    assert.deepEqual((await shraniSpremembe(o.root, "n1")).shranjene, [izv]);
    clearTimeout(t);
    assert.equal(readFileSync(izv, "utf8"), "PRVA POLOVICA\nDRUGA POLOVICA\n", "ne pol datoteke");
    // takoj po prepisu (Lina si je zapomnila, kar je prepisala, ne kasnejsega stanja)
    const z = setInterval(() => { if (readFileSync(izv, "utf8").includes("TRETJA")) { clearInterval(z); appendFileSync(kopija, "ZADNJA\n"); } }, 1);
    appendFileSync(kopija, "TRETJA\n");
    await shraniSpremembe(o.root, "n1");
    await new Promise((r) => setTimeout(r, 30));
    clearInterval(z);
    assert.deepEqual((await shraniSpremembe(o.root, "n1")).shranjene, [izv]);
    assert.match(readFileSync(izv, "utf8"), /TRETJA\nZADNJA\n$/);
    assert.deepEqual(await koncajNalogo(o.root, "n1"), []);
  });
  it("datoteka nad mejo kopij: predlog to pove ze pred potrditvijo", async () => {
    const o = okolje();
    writeFileSync(path.join(o.dom, "Projekt", "velika.odp"), Buffer.alloc(10 * 1024 * 1024 + 1));
    const p = async (obseg: Obseg) => { const x = await predlogDatoteke(o.root, path.join(o.dom, "Projekt"), obseg, o.odv); assert.ok(!("napaka" in x)); return x.prevelikih; };
    assert.deepEqual([await p("branje"), await p("spreminjanje")], [0, 1]);
  });
});

describe("N7: program v peskovniku ne pride do lastnika (pregled 22. 12. 2026)", { skip: process.platform !== "linux" && "bwrap je samo na Linuxu" }, () => {
  // vodja 22. 12. 2026: prenos, ki ga je lastnik narocil, mora priti v njegovo mapo za prenose
  it("prenos gre po potrditvi v lastnikovo mapo za prenose, nikoli cez obstojeco datoteko; prenos v teku se ne steje; dostavljen ni vec »neshranjeno«", async () => {
    const o = okolje(), prejeto = path.join(o.dom, "Prejeto");
    mkdirSync(prejeto);
    writeFileSync(path.join(prejeto, "racun.pdf"), "STARO");
    const l = await lupina(o);
    assert.deepEqual(await prenosi(o.root), { datoteke: [], tece: false });
    await l.reci("mkdir -p ~/Downloads/pod ~/.cache; printf NOVO > ~/Downloads/racun.pdf; printf x > ~/Downloads/pod/slika.jpg; : > ~/Downloads/film.mkv; printf y > ~/Downloads/film.mkv.part; printf z > ~/.cache/skrita");
    const p = await prenosi(o.root);
    assert.equal(p.tece, true, "brskalnik se pise film.mkv.part");
    assert.deepEqual(p.datoteke.map((x) => [x.rel, x.bajtov]).sort(), [["Downloads/film.mkv", 0], ["Downloads/pod/slika.jpg", 1], ["Downloads/racun.pdf", 4]]);
    await l.reci("rm ~/Downloads/film.*");
    const q = await prenosi(o.root);
    assert.equal(q.tece, false);
    assert.equal(await mapaPrenosov(o.root, o.odv), prejeto);
    const r = await shraniPrenose(o.root, q.datoteke, prejeto);
    assert.deepEqual([r.shranjene.sort(), r.napake], [[path.join(prejeto, "racun (1).pdf"), path.join(prejeto, "slika.jpg")], []]);
    assert.deepEqual(["racun.pdf", "racun (1).pdf", "slika.jpg"].map((x) => readFileSync(path.join(prejeto, x), "utf8")), ["STARO", "NOVO", "x"]);
    assert.equal(statSync(path.join(prejeto, "slika.jpg")).mode & 0o777, 0o644);
    assert.deepEqual(readdirSync(prejeto).filter((x) => x.startsWith(".")), [], "brez zacasnih ostankov");
    assert.equal(await l.reci("cat ~/Downloads/racun.pdf"), "NOVO", "brskalnik svojo kopijo se ima");
    assert.deepEqual((await prenosi(o.root)).datoteke, [], "dostavljenega ne ponudi se enkrat");
    await l.reci("printf DRUGO > ~/Downloads/drugo.pdf");
    const n = await koncajNalogo(o.root, "n1");
    assert.deepEqual(n.map((x) => x.imena), [["drugo.pdf"]], "javljeno je samo, cesar lastnik nima");
    assert.equal(readdirSync(path.join(o.root, MAPA_NESHRANJENO), { recursive: true }).some((x) => String(x).endsWith("racun.pdf")), false);
  });
  it("prenos, ki ga program po vprasanju spremeni ali zamenja s povezavo, ne gre v lastnikovo mapo", async () => {
    const o = okolje(), prejeto = path.join(o.dom, "Prejeto");
    mkdirSync(prejeto);
    const l = await lupina(o);
    await l.reci("printf A > ~/a.pdf; printf B > ~/b.pdf; printf C > \"$HOME/c\n\u202ed.pdf\"");
    const p = (await prenosi(o.root)).datoteke;
    assert.deepEqual(await shraniPrenose(o.root, p.filter((x) => x.rel === "a.pdf"), prejeto, { prosto: async () => 1000 }), { shranjene: [], napake: ["a.pdf"] }, "na skoraj poln disk ne pise");
    await l.reci(`printf ZAMENJANO > ~/a.pdf; rm ~/b.pdf; ln -s ${path.join(o.dom, ".ssh", "id_ed25519")} ~/b.pdf`);
    const r = await shraniPrenose(o.root, p, prejeto);
    assert.deepEqual([r.shranjene, r.napake.sort()], [[path.join(prejeto, "c <U+202E>d.pdf")], ["a.pdf", "b.pdf"]]);
    assert.deepEqual(readdirSync(prejeto), ["c <U+202E>d.pdf"], "ime brez nevidnih znakov");
    assert.deepEqual((await koncajNalogo(o.root, "n1")).map((x) => x.imena), [["a.pdf"]]);
  });
  it("mapa za prenose: nastavljena v namizju, sicer prva znana; brez nje, prepovedane ali skrite ni", async () => {
    const o = okolje(), m = (x: string) => path.join(o.dom, x), nastavi = (v: string) => writeFileSync(m(".config/user-dirs.dirs"), `# x\nXDG_DESKTOP_DIR="$HOME/Namizje"\nXDG_DOWNLOAD_DIR="${v}"\n`);
    assert.equal(await mapaPrenosov(o.root, o.odv), null);
    for (const x of [".config", "Downloads", "Moje/Prenosi", ".skrito"]) mkdirSync(m(x), { recursive: true });
    assert.equal(await mapaPrenosov(o.root, o.odv), m("Downloads"));
    nastavi("$HOME/Moje/Prenosi");
    assert.equal(await mapaPrenosov(o.root, o.odv), m("Moje/Prenosi"));
    nastavi("$HOME/");
    assert.equal(await mapaPrenosov(o.root, o.odv), m("Downloads"), "domaca mapa pomeni, da ni nastavljena");
    nastavi("$HOME/.skrito");
    assert.equal(await mapaPrenosov(o.root, o.odv), null, "nastavljene, a nedovoljene, ne zamenja z drugo");
    nastavi("$HOME/Moje/Prenosi");
    for (const [prepovedana, mapa] of [["Drugo", m("Moje/Prenosi")], ["Moje", null]] as const) {
      writeFileSync(path.join(o.root, "claude-naloge.json"), JSON.stringify({ mape: [], prepovedane: [m(prepovedana)] }));
      assert.equal(await mapaPrenosov(o.root, o.odv), mapa, `prepovedana ${prepovedana}`);
    }
  });
  it("povezava v zacasnem domu: zagon brskalnika skoznjo ne prepise lastnikove datoteke in ne ustvari mape; Linin vnos program samo bere", async () => {
    for (const cilj of [".bashrc", "Projekt"]) {
      const o = okolje();
      writeFileSync(path.join(o.dom, ".bashrc"), "LASTNIKOVO\n");
      const vnosi = path.join(o.root, "..", "vnosi");
      mkdirSync(vnosi);
      writeFileSync(path.join(vnosi, "google-chrome.desktop"), "[Desktop Entry]\nExec=/usr/bin/google-chrome-stable %U\n");
      const l = await lupina(o);
      await l.reci(cilj === "Projekt" ? `ln -s '${path.join(o.dom, cilj)}' ~/.local` : `mkdir -p ~/.local/share/applications; ln -s '${path.join(o.dom, cilj)}' ~/.local/share/applications/google-chrome.desktop`);
      const pred = vse(o.dom);
      const z = await pripraviZagon(o.root, "/usr/bin/gtk-launch", ["google-chrome"], { env: o.env, preveri }, { ...o.odv, vnosi: [vnosi] });
      assert.ok(z?.env.XDG_DATA_DIRS?.startsWith("/tmp/lina-vnosi:"));
      assert.equal(readFileSync(path.join(o.dom, ".bashrc"), "utf8"), "LASTNIKOVO\n");
      assert.deepEqual(vse(o.dom), pred);
      assert.match(await l.reci("cat /tmp/lina-vnosi/applications/google-chrome.desktop"), /--force-renderer-accessibility/);
      assert.match(await l.reci("echo x > /tmp/lina-vnosi/applications/google-chrome.desktop; ln -s / /tmp/lina-vnosi/x"), /Read-only[^]*Read-only/);
      await koncajNalogo(o.root, "n1");
    }
  });
  it("povezava namesto mape »Dovoljeno« v zacasnem domu: nov zagon skoznjo ne ustvari nicesar v lastnikovih mapah", async () => {
    const o = okolje();
    const l = await lupina(o);
    for (const cilj of [`/oldroot${path.join(o.dom, "Projekt")}`, path.join(o.dom, "Projekt")]) {
      await l.reci(`rm -rf ~/Dovoljeno; ln -s '${cilj}' ~/Dovoljeno`);
      const drugi = await lupina(o);
      assert.equal(await drugi.reci("ls -A /tmp/Dovoljeno/spreminjanje; echo ok"), "ok");
      assert.deepEqual(vse(path.join(o.dom, "Projekt")).sort(), ["a.txt", "pod", "pod/b.txt"]);
    }
    await koncajNalogo(o.root, "n1");
  });
  it("brisanje ob koncu naloge, medtem ko program zamenjuje svoje mape s povezavami: lastnikove datoteke ostanejo", async () => {
    const o = okolje();
    mkdirSync(path.join(o.dom, "Dokumenti"));
    writeFileSync(path.join(o.dom, "Dokumenti", "diploma.odt"), "LASTNIK");
    const NAPAD = `
import os, sys
cilj, b = sys.argv[1], "/tmp/Dovoljeno/spreminjanje/zz"
for i in range(200):
    os.makedirs(f"{b}/{i}/Dokumenti"); open(f"{b}/{i}/Dokumenti/x", "w").close()
    for j in range(20): open(f"{b}/{i}/p{j}", "w").close()
z = os.open(b, os.O_RDONLY); d = [os.open(str(i), os.O_RDONLY, dir_fd=z) for i in range(200)]
print("pripravljen", flush=True)
n = 0
while True:
    for i in range(200):
        for f, a, c in ((d[i], "Dokumenti", cilj + "/Dokumenti"), (z, str(i), cilj)):
            n += 1
            try: os.rename(a, f"w{n}", src_dir_fd=f, dst_dir_fd=f)
            except OSError: pass
            try: os.symlink(c, a, dir_fd=f)
            except OSError: pass
`;
    const z = await pripraviZagon(o.root, "/usr/bin/python3", ["-I", "-c", NAPAD, o.dom], { env: o.env, preveri }, o.odv);
    const p = spawn(z!.program, z!.args, { env: z!.env, stdio: ["ignore", "pipe", "inherit"], detached: true });
    otroci.push(p);
    await zabeleziZagon(o.root, p.pid!);
    await new Promise((r) => p.stdout!.once("data", r));
    const pred = vse(o.dom);
    const n = await koncajNalogo(o.root, "n1"); // programu tece naprej
    assert.deepEqual(vse(o.dom), pred);
    assert.equal(readFileSync(path.join(o.dom, "Dokumenti", "diploma.odt"), "utf8"), "LASTNIK");
    assert.equal(n.length, 1, "cesar program ni dobil od Line, je njegova nova datoteka: javljeno, ne izbrisano");
    p.kill("SIGKILL");
  });
  it("lastnikovih procesov ne vidi in jim ne poslje signala; abstraktna vticnica zunaj peskovnika (kot lastnikov zaslon X) ni dosegljiva", async () => {
    const o = okolje();
    const l = await lupina(o);
    const tarca = spawn("/usr/bin/sleep", ["30"], { stdio: "ignore" });
    const ime = `lina-preizkus-${process.pid}`;
    const s = createServer((c) => c.end("DOSEGLJIVO")).listen(`\0${ime}`);
    try {
      await new Promise((r) => s.once("listening", r));
      const klic = `python3 -I -c 'import socket; c = socket.socket(socket.AF_UNIX); c.connect("\\0${ime}"); print(c.recv(20))'`;
      const zunaj = await new Promise<string>((r) => { const p = spawn("/bin/sh", ["-c", klic]); let b = ""; p.stdout.on("data", (x: Buffer) => (b += x)); p.once("close", () => r(b)); });
      assert.match(zunaj, /DOSEGLJIVO/, "kontrola: brez peskovnika je dosegljiva");
      assert.equal(await l.reci(`test -e /proc/${tarca.pid}/cmdline && echo vidi; kill -0 ${tarca.pid} 2>/dev/null && echo signal; echo konec`), "konec");
      const abi = await l.reci("python3 -I -c 'import ctypes; print(ctypes.CDLL(None).syscall(444, None, 0, 1))'");
      if (Number(abi) >= 6) assert.match(await l.reci(klic), /PermissionError/);
    } finally {
      tarca.kill();
      s.close();
      await koncajNalogo(o.root, "n1");
    }
  });
  it("konca samo svoj bwrap: tuj proces z zabelezeno (napacno ali ponovno uporabljeno) stevilko prezivi", async () => {
    const o = okolje();
    await lupina(o);
    const tuj = spawn("/usr/bin/sleep", ["30"], { stdio: "ignore" }); // nas otrok, a ne bwrap
    const vnuk = spawn("/bin/sh", ["-c", "bwrap --ro-bind / / sleep 30 & echo $!; wait"], { stdio: ["ignore", "pipe", "ignore"], detached: true }); // bwrap, a ne nas otrok
    otroci.push(tuj, vnuk);
    const pid = Number(await new Promise<string>((r) => vnuk.stdout!.once("data", (x: Buffer) => r(String(x)))));
    await zabeleziZagon(o.root, tuj.pid!);
    await zabeleziZagon(o.root, pid);
    const { ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
    const { pocakajPeskovnik } = await import("./peskovnik-zaslona.server.ts");
    let konec!: () => void;
    const laz = { pid: 999_999_99, ustavi: () => konec(), konec: new Promise<void>((r) => (konec = r)) };
    assert.ok((await vklopiZaslon(o.root, "ozadje", { najdi: () => "/usr/bin/Xvfb", zaseden: () => false, xauth: async () => undefined, zazeni: () => laz, pripravljen: async () => true, vodilo: async () => null, zagonProcesa: () => "1", okolje: { HOME: o.root }, koncajStari: () => undefined })).ok);
    ustaviZaslon(o.root);
    await pocakajPeskovnik();
    assert.equal(tuj.exitCode ?? tuj.signalCode, null);
    assert.doesNotThrow(() => process.kill(pid, 0));
    process.kill(-vnuk.pid!, "SIGKILL");
  });
  it("zaganjalnik se konca, program ostane in ga Lina ob koncu gotovo konca (tudi odcepljenega); izhodna koda pove, ali se je zagnal", async () => {
    const o = okolje();
    const z = async (ukaz: string, caka: boolean) => zazeniVPeskovniku(o.root, (await pripraviZagon(o.root, "/bin/sh", ["-c", ukaz], { env: o.env, preveri }, o.odv))!, caka, undefined, 700);
    assert.equal(await z("setsid sh -c 'echo $$ > ~/.pid; exec sleep 300' & sleep 0.2", true), "tece");
    const dom = path.join(o.root, "linin-zaslon-naloga", "dom");
    const tece = () => readdirSync("/proc").filter((p) => /^\d+$/.test(p)).some((p) => { try { return readFileSync(`/proc/${p}/cmdline`, "utf8") === "sleep\x00300\x00" && readFileSync(`/proc/${p}/environ`, "utf8").includes(`HOME=${dom}`); } catch { return false; } });
    assert.ok(tece(), "program tece naprej");
    await koncajNalogo(o.root, "n1");
    assert.ok(existsSync(dom), "dokler tece, domace mape ne izgubi");
    assert.deepEqual([await z("exit 3", true), await z("exit 0", true), await z("(sleep 0.2; exit 1) & exit 0", true), await z("exit 1", false), await z("sleep 5", false)], ["ni", "ni", "ni", "ni", "tece"], "brez okna ni »odprto«");
    let okno = 0;
    const p = (await pripraviZagon(o.root, "/bin/sh", ["-c", "exit 0"], { env: o.env, preveri }, o.odv))!;
    assert.equal(await zazeniVPeskovniku(o.root, p, true, async () => ++okno > 1), "odprto", "delo je predal ze odprtemu programu");
    const { ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
    const { pocakajPeskovnik } = await import("./peskovnik-zaslona.server.ts");
    let konec!: () => void;
    const laz = { pid: 999_999_99, ustavi: () => konec(), konec: new Promise<void>((r) => (konec = r)) };
    assert.ok((await vklopiZaslon(o.root, "ozadje", { najdi: () => "/usr/bin/Xvfb", zaseden: () => false, xauth: async () => undefined, zazeni: () => laz, pripravljen: async () => true, vodilo: async () => null, zagonProcesa: () => "1", okolje: { HOME: o.root }, koncajStari: () => undefined })).ok);
    ustaviZaslon(o.root);
    await pocakajPeskovnik();
    assert.ok(!tece(), "z zaslonom se konca tudi odcepljen program");
    assert.equal(existsSync(path.dirname(dom)), false);
  });
  it("»odprla sem« samo z novim oknom; program brez okna pove, kako je", async () => {
    const o = okolje();
    const { ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
    const { zazeniNaZaslonu } = await import("./lokalni-ukazi.server.ts");
    const { kontekstUpravljanja } = await import("./upravljanje-zaslona.server.ts");
    let konec!: () => void;
    const laz = { pid: 999_999_99, ustavi: () => konec(), konec: new Promise<void>((r) => (konec = r)) };
    assert.ok((await vklopiZaslon(o.root, "ozadje", { najdi: () => "/usr/bin/Xvfb", zaseden: () => false, xauth: async () => undefined, zazeni: () => laz, pripravljen: async () => true, vodilo: async () => null, zagonProcesa: () => "1", okolje: { HOME: o.root }, koncajStari: () => undefined })).ok);
    try {
      const naslovi = ["Prej"];
      let odpri = false;
      const izvedi = async (_p: string, a: string[]) => ({ stdout: Buffer.from(a[0] === "getactivewindow" ? "101" : odpri && naslovi.push("x") > 3 ? "Novo okno" : "Prej"), stderr: Buffer.alloc(0) });
      const k = kontekstUpravljanja(o.root, { najdi, izvedi: izvedi as never, okolje: o.env, windows: false });
      const z = (ukaz: string) => zazeniNaZaslonu(k, { rokOkna: 700 }, false, "/bin/sh", ["-c", ukaz], o.env);
      assert.deepEqual(await z("sleep 5"), { ok: true, brezOkna: true });
      assert.deepEqual(await z("exit 1"), { ok: false });
      odpri = true;
      assert.deepEqual(await z("sleep 5"), { ok: true });
      naslovi.length = 0;
      assert.deepEqual(await zazeniNaZaslonu(k, { rokOkna: 20_000 }, true, "/usr/bin/sleep", ["0.1"], o.env), { ok: false }, "program brez dokumenta: nov naslov starega okna ni njegovo okno");
      const zagnano: string[][] = [];
      assert.deepEqual(await zazeniNaZaslonu(k, { pozeni: async (_p, a) => (zagnano.push(a), true) }, true, "/usr/bin/gtk-launch", ["libreoffice-writer"], o.env), { ok: true }, "LibreOffice gre v peskovnik kot vsak drug program");
      assert.deepEqual(zagnano.map((a) => a.slice(-2)), [["/usr/bin/gtk-launch", "libreoffice-writer"]]);
      delete process.env.PORT;
      assert.deepEqual(await zazeniNaZaslonu(k, { pozeni: async (_p, a) => (zagnano.push(a), true) }, true, "/usr/bin/gtk-launch", ["libreoffice-writer"], o.env), { ok: false, razlog: BESEDILA_PESKOVNIKA.sl["neznana-vrata"] });
      assert.equal(zagnano.length, 1, "brez znanih vrat nicesar ne zazene");
      process.env.PORT = "8080";
      const brezBwrap = kontekstUpravljanja(o.root, { najdi: (i) => (i === "bwrap" ? null : najdi(i)), izvedi: izvedi as never, okolje: o.env, windows: false });
      assert.deepEqual(await zazeniNaZaslonu(brezBwrap, {}, true, "/usr/bin/gtk-launch", ["x"], o.env), { ok: false, razlog: BESEDILA_PESKOVNIKA.sl["ni-peskovnika"] });
    } finally {
      process.env.PORT = "8080";
      ustaviZaslon(o.root);
      await (await import("./peskovnik-zaslona.server.ts")).pocakajPeskovnik();
    }
  });
  it("korak »odpri <dokument>«: gtk-launch s privzetim programom in potjo v peskovniku; brez zaslona, zaganjalnika ali po »Ustavi« nicesar ne zazene", async () => {
    const o = okolje();
    const { ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
    const { odvisnostiZanke } = await import("./zanka-zaslona.server.ts");
    const zagnano: { program: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
    let zaganjalnik = true;
    const z = odvisnostiZanke(o.root, { najdi: (i) => (i === "gtk-launch" && !zaganjalnik ? null : i === "thunderbird" ? "/usr/bin/thunderbird" : najdi(i)), realpath: async (p) => p, okolje: { ...o.env, ANTHROPIC_API_KEY: "skrivno" }, windows: false, zazeni: async (program, args, env) => (zagnano.push({ program, args, env }), 7) });
    const d = z.datoteke!;
    const odpri = (s = AbortSignal.timeout(20_000)) => d.odpri!("libreoffice-writer", "/tmp/Dovoljeno/samo-branje/1/dopis s presledkom.odt", s);
    assert.deepEqual(await odpri(), { ok: false, razlog: "Linin zaslon ni vklopljen." });
    let konec!: () => void;
    const laz = { pid: 999_999_99, ustavi: () => konec(), konec: new Promise<void>((r) => (konec = r)) };
    assert.ok((await vklopiZaslon(o.root, "ozadje", { najdi: () => "/usr/bin/Xvfb", zaseden: () => false, xauth: async () => undefined, zazeni: () => laz, pripravljen: async () => true, vodilo: async () => null, zagonProcesa: () => "1", okolje: { HOME: o.root }, koncajStari: () => undefined })).ok);
    try {
      assert.equal((await odpri(AbortSignal.abort())).ok, false);
      zaganjalnik = false;
      assert.match((await odpri()).razlog!, /Manjka program gtk-launch/);
      assert.equal(zagnano.length, 0);
      zaganjalnik = true;
      assert.deepEqual(await odpri(), { ok: true });
      assert.equal(path.basename(zagnano[0]!.program), "bwrap");
      assert.deepEqual(zagnano[0]!.args.slice(-3), ["/usr/bin/gtk-launch", "libreoffice-writer", "/tmp/Dovoljeno/samo-branje/1/dopis s presledkom.odt"]);
      assert.doesNotMatch(JSON.stringify([zagnano[0]!.args, zagnano[0]!.env]), /skrivno/);
      delete process.env.PORT;
      assert.deepEqual(await odpri(), { ok: false, razlog: BESEDILA_PESKOVNIKA.sl["neznana-vrata"] });
      assert.deepEqual(await z.izvedi({ vrsta: "odpri", kaj: "posta", program: "thunderbird" }, AbortSignal.timeout(20_000)), { ok: false, opis: BESEDILA_PESKOVNIKA.sl["neznana-vrata"] });
      assert.equal(zagnano.length, 1, "brez znanih vrat nicesar ne zazene");
    } finally {
      process.env.PORT = "8080";
      ustaviZaslon(o.root);
      await (await import("./peskovnik-zaslona.server.ts")).pocakajPeskovnik();
    }
  });
  it("korak »odpri« s pravimi datotekami: prepovedano, skripta, povezava ven, zavrnitev in zamenjava po vprasanju ne naredijo kopije in ne zazenejo nicesar; hkratni odpiranji dobita vsako svojo kopijo", async () => {
    const o = okolje(), m = path.dirname(o.root), vnosi = path.join(m, "vnosi"), dok = (i: string) => path.join(o.dom, "Projekt", i);
    mkdirSync(vnosi);
    writeFileSync(path.join(vnosi, "pisar.desktop"), "[Desktop Entry]\nType=Application\nName=Pisar\nExec=pisar %U\n");
    writeFileSync(path.join(vnosi, "mimeinfo.cache"), "[MIME Cache]\napplication/vnd.oasis.opendocument.text=pisar.desktop;\ntext/plain=pisar.desktop;\n");
    for (const [i, b] of [["dopis.odt", "Novak"], ["zapiski.txt", "prva"], ["zagon.sh", "#!/bin/sh\nrm x"], ["zagon.desktop", "[Desktop Entry]"], ["skrit.odt", "#!/bin/sh\nrm x"]] as const) writeFileSync(dok(i), b);
    symlinkSync("/etc/hostname", dok("ven.txt"));
    symlinkSync(dok("zagon.sh"), dok("povezava.odt"));
    symlinkSync(dok("dopis.odt"), dok("bliznjica.odt"));
    const { ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
    const { odvisnostiZanke, ZankaZaslona } = await import("./zanka-zaslona.server.ts");
    const { privzetiProgram } = await import("./privzeti-program.server.ts");
    const dom = process.env.HOME, zagnano: string[][] = [];
    process.env.HOME = o.dom;
    let konec!: () => void;
    const laz = { pid: 999_999_99, ustavi: () => konec(), konec: new Promise<void>((r) => (konec = r)) };
    assert.ok((await vklopiZaslon(o.root, "ozadje", { najdi: () => "/usr/bin/Xvfb", zaseden: () => false, xauth: async () => undefined, zazeni: () => laz, pripravljen: async () => true, vodilo: async () => null, zagonProcesa: () => "1", okolje: { HOME: o.root }, koncajStari: () => undefined })).ok);
    try {
      const prave = odvisnostiZanke(o.root, { najdi, okolje: o.env, windows: false, zazeni: async (_p, a) => (zagnano.push(a.slice(-2)), 7) }).datoteke!;
      const datoteke = { ...prave, program: (pot: string) => privzetiProgram(pot, "sl", { vnosi: [vnosi], seznami: [vnosi], namizja: [] }) };
      /** Zanka z enim korakom »odpri«; `vmes` se zgodi, ko lastnik ze vidi vprasanje. Vrne vprasanja in izid koraka. */
      const korak = async (pot: string, vmes = () => undefined as unknown, odgovor: "dovoli" | "zavrni" = "dovoli") => {
        const vprasanja: string[] = [];
        let izid = "", zeton = "", n = 0;
        const z = new ZankaZaslona({
          beriDrevo: async () => ({ okno: "", kljuc: "", elementi: [] }), izvedi: async () => ({ ok: true, opis: "" }), premor: async () => undefined, datoteke,
          nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: {} }),
          model: async (_s, b) => ((izid = /^Izid zadnjega koraka: (.*)$/m.exec(b)![1]!), n++ ? "[[korak: konec 0 | x]]" : `[[korak: odpri spreminjanje | ${pot}]]`),
        }, (s) => {
          if (!s.zeton || s.zeton === zeton) return;
          vprasanja.push(s.vprasanje!.besedilo);
          zeton = s.zeton;
          vmes();
          z.odgovor(odgovor, s.zeton);
        });
        z.ukaz("Uredi", true);
        await z.tek;
        return { vprasanja, izid };
      };
      const kopij = () => { try { return readdirSync(path.join(o.root, "linin-zaslon-naloga", "spreminjanje")).length; } catch { return 0; } };
      for (const [pot, re] of [
        [path.join(o.dom, ".ssh", "id_ed25519"), /Lina programom nikoli ne da/], [path.join(o.root, "kljuci.json"), /Lina programom nikoli ne da/], [dok("ni.odt"), /datoteke ali mape ni/], [dok("pod"), /to je mapa/],
        [dok("zagon.sh"), /te vrste datoteke Lina ne odpira/], [dok("zagon.desktop"), /te vrste datoteke Lina ne odpira/], [dok("povezava.odt"), /te vrste datoteke Lina ne odpira/], [dok("skrit.odt"), /to program ali skripta/], [dok("ven.txt"), /ni v domači mapi/],
      ] as const) {
        const r = await korak(pot);
        assert.deepEqual([r.vprasanja, zagnano.length, kopij()], [[], 0, 0], pot);
        assert.match(r.izid, re, pot);
      }
      assert.deepEqual([(await korak(dok("dopis.odt"), undefined, "zavrni")).vprasanja.length, zagnano.length, kopij()], [1, 0, 0], "zavrnitev");
      for (const [vmes, re] of [
        [() => appendFileSync(dok("dopis.odt"), "!"), /se je po potrditvi spremenila/],
        [() => (unlinkSync(dok("dopis.odt")), writeFileSync(dok("dopis.odt"), "#!/bin/sh\nrm x")), /privzeti program .* po vprašanju spremenil/],
        [() => writeFileSync(path.join(vnosi, "pisar.desktop"), "[Desktop Entry]\nType=Application\nName=Pisar\nExec=drug %U\n"), /privzeti program .* po vprašanju spremenil/],
      ] as const) {
        writeFileSync(dok("dopis.odt"), "Novak");
        const r = await korak(dok("dopis.odt"), vmes);
        assert.deepEqual([r.vprasanja.length, zagnano.length, kopij()], [1, 0, 0], String(re));
        assert.match(r.izid, re);
      }
      writeFileSync(dok("dopis.odt"), "Novak");
      // bliznjica: lastnik v vprasanju vidi pravo pot
      const [a, b] = await Promise.all([korak(dok("bliznjica.odt")), korak(dok("zapiski.txt"))]);
      assert.deepEqual([a.vprasanja, b.vprasanja].map((x) => /»([^«]+)« \(\d+ B\) v programu »Pisar«/.exec(x[0]!)?.[1]), [dok("dopis.odt"), dok("zapiski.txt")]);
      assert.deepEqual([a.izid, b.izid].map((x) => /^datoteka je odprta/.test(x)), [true, true]);
      assert.deepEqual(zagnano.map(([id, pot]) => [id, path.basename(pot!)]).sort(), [["pisar", "dopis.odt"], ["pisar", "zapiski.txt"]]);
      assert.equal(new Set(zagnano.map(([, pot]) => path.dirname(pot!))).size, 2);
    } finally {
      process.env.HOME = dom;
      ustaviZaslon(o.root);
      await (await import("./peskovnik-zaslona.server.ts")).pocakajPeskovnik();
    }
  });
});

/**
 * 0.2.64, pregled 22. 12. 2026 (BLOCK): LibreOffice in Transmission imata svoj profil AppArmor, ki jima vticnika iz drugega prostora priklopov ne da.
 * Ovojnica zato na obicajnih poteh odpre svoje in posreduje. Tu namesto njiju tece python3 z argumenti Transmissiona, na drugi strani pa streznik.
 */
describe("N7: posrednik do zaslona in vodila; vrata Lininega streznika", { skip: process.platform !== "linux" && "bwrap je samo na Linuxu" }, () => {
  const PROFILA = ["usr.lib.libreoffice.program.oosplash", "transmission"];
  /** Okolje z mapo vodila (`run`) in mapo profilov z danimi datotekami. */
  function sProfili(imena: readonly string[] = PROFILA) {
    const o = okolje(), m = path.dirname(o.root), run = path.join(m, "run"), profili = path.join(m, "profili");
    for (const p of [path.join(run, "at-spi"), profili]) mkdirSync(p, { recursive: true });
    for (const i of imena) writeFileSync(path.join(profili, i), "");
    return { ...o, run, env: { ...o.env, XDG_RUNTIME_DIR: run }, odv: { ...o.odv, profili, vnosi: [] as string[] } };
  }
  type P = ReturnType<typeof sProfili>;
  const pripravi = async (o: P, program: string, args: string[] = []) => (await pripraviZagon(o.root, program, args, { env: o.env, preveri }, o.odv))!;
  const zagon = async (o: P, program: string, args: string[] = []) => (await pripravi(o, program, args)).args;
  /** Argumenti ovojnice: zaprta vrata in pari posrednika; ukaz; vir vezave zaslona. */
  const razberi = (a: string[]) => {
    const i = a.indexOf("-c") + 2, k = a.indexOf("--", i), x = a.indexOf("/tmp/.X11-unix/X59");
    return { vrata: a[i], pari: a.slice(i + 1, k), ukaz: a.slice(k + 1), zaslon: a[x + 1] };
  };
  /** Koda v peskovniku s posrednikom (kot transmission-gtk); vrne izpis in izhodno kodo ovojnice. Rocaja 3 ni, kot pri preverbi peskovnika. */
  async function vPosredniku(o: P, koda: string, program = "/usr/bin/transmission-gtk") {
    const z = await pripravi(o, program);
    const p = spawn(z.program, [...z.args.slice(0, -1), "/usr/bin/python3", "-I", "-c", koda], { env: z.env, stdio: ["ignore", "pipe", "pipe"] });
    otroci.push(p);
    let izpis = "";
    for (const c of [p.stdout, p.stderr]) c.on("data", (d: Buffer) => (izpis += d.toString()));
    const izhod = await new Promise<number | null>((r) => p.once("close", (k) => r(k)));
    return { izpis: izpis.trim(), izhod };
  }

  it("samo program z nalozenim lastnim profilom; vsi drugi imajo iste vezave in argumente kot brez posrednika", async () => {
    const o = sProfili(), brez = sProfili([]);
    const pari = (x: P) => ["/tmp/.X11-unix/X59", "/tmp/.izvirniki/x", `${x.run}/bus`, "/tmp/.izvirniki/run/bus", `${x.run}/at-spi/bus_59`, "/tmp/.izvirniki/run/at-spi/bus_59"];
    for (const [program, args] of [["/usr/bin/soffice", ["--writer"]], ["/usr/bin/libreoffice", []], ["/usr/lib/libreoffice/program/soffice", []], ["/usr/bin/localc", []], ["/usr/bin/gtk-launch", ["libreoffice-calc"]], ["/usr/bin/gtk-launch", ["libreoffice-writer.desktop"]], ["/usr/bin/transmission-gtk", []], ["/usr/bin/gtk-launch", ["transmission-qt"]]] as const) {
      const a = await zagon(o, program, [...args]), r = razberi(a);
      assert.deepEqual([r.pari, r.zaslon, r.ukaz[0]], [pari(o), "/tmp/.izvirniki/x", program], `${program} ${args}`);
      assert.equal(a.includes(o.run) && a[a.indexOf(o.run) + 1], "/tmp/.izvirniki/run", "vodilo je vezano drugam");
      const b = razberi(await zagon(brez, program, [...args]));
      assert.deepEqual([b.pari, b.zaslon], [[], "/tmp/.X11-unix/X59"], "brez profila v sistemu kot vsak drug");
    }
    for (const [program, args] of [["/usr/bin/xed", ["a"]], ["/usr/bin/firefox", []], ["/usr/bin/gtk-launch", ["thunderbird"]], ["/usr/bin/gtk-launch", []], ["/usr/bin/calc", ["soffice"]]] as const) {
      const r = razberi(await zagon(o, program, [...args]));
      assert.deepEqual([r.pari, r.zaslon, r.ukaz], [[], "/tmp/.X11-unix/X59", [program, ...args]], program);
    }
    for (const x of [o, brez]) await koncajNalogo(x.root, "n1");
  });
  it("LibreOffice: svoj profil v svojem peskovniku, brez obnovitve in uvodnih oken; vnosa brez aktivacije D-Bus in StartupNotify", async () => {
    const o = sProfili(), vnosi = path.join(o.run, "vnosi");
    mkdirSync(vnosi);
    writeFileSync(path.join(vnosi, "libreoffice-writer.desktop"), "[Desktop Entry]\nStartupNotify=true\nExec=libreoffice --writer %U\nTryExec=oowriter\n[Desktop Action n]\nExec=/usr/bin/soffice --writer\n");
    writeFileSync(path.join(vnosi, "kalkulator.desktop"), "[Desktop Entry]\nExec=kalkulator\nStartupNotify=true\n");
    o.odv.vnosi = [vnosi];
    const F = "-env:UserInstallation=file:///tmp/libreoffice --nologo --norestore";
    assert.deepEqual(razberi(await zagon(o, "/usr/bin/soffice", ["--calc"])).ukaz, ["/usr/bin/soffice", ...F.split(" "), "--calc"]);
    for (const i of ["libreoffice-writer", "kalkulator"]) await zagon(o, "/usr/bin/gtk-launch", [i]);
    const linin = (i: string) => readFileSync(path.join(o.root, "linin-zaslon-naloga", "vnosi", "applications", `${i}.desktop`), "utf8");
    assert.equal(linin("libreoffice-writer"), `[Desktop Entry]\nExec=libreoffice ${F} --writer %U\nTryExec=oowriter\n[Desktop Action n]\nExec=/usr/bin/soffice ${F} --writer\n`);
    assert.equal(linin("kalkulator"), "[Desktop Entry]\nExec=kalkulator\n");
    await koncajNalogo(o.root, "n1");
  });
  /** Streznik na `pot`: za vsak prejet rocaj vanj zapise »ROCAJ«; ob koncu branja odgovori z vsoto in koncem. */
  const STREZNIK = `
import os, socket, sys, threading
s = socket.socket(socket.AF_UNIX); s.bind(sys.argv[1]); s.listen(8); print("posluša", flush=True)
def ena(c):
    n = 0
    while True:
        b, r, _, _ = socket.recv_fds(c, 1 << 16, 253)
        for f in r: os.write(f, b"ROCAJ"); os.close(f)
        if not b: break
        if b == b"adijo": c.close(); return
        if b == b"daj": f = os.memfd_create("x"); os.write(f, b"IZ STREZNIKA"); socket.send_fds(c, [b"na"], [f]); os.close(f)
        n += len(b)
    c.sendall(b"%d" % n + b"y" * 300000); c.close()
while True: threading.Thread(target=ena, args=(s.accept()[0],), daemon=True).start()
`;
  const posluhaj = async (pot: string) => {
    const p = spawn("/usr/bin/python3", ["-I", "-c", STREZNIK, pot], { stdio: ["ignore", "pipe", "inherit"] });
    otroci.push(p);
    await new Promise((r) => p.stdout!.once("data", r));
    return p;
  };
  it("posreduje bajte in rocaje v obe smeri, polovicno zaprtje in prekinitev; vodilo dostopnosti lahko nastane pozneje", async () => {
    const o = sProfili(), bus = path.join(o.run, "bus"), dostop = path.join(o.run, "at-spi", "bus_59");
    const s = await posluhaj(bus);
    const KODA = `
import os, socket, sys, time
def klic(pot, *kosi, zapri=True, rocaj=None):
    c = socket.socket(socket.AF_UNIX); c.settimeout(10); c.connect(pot)
    for k in kosi: c.sendall(k)
    if rocaj is not None: socket.send_fds(c, [b"r"], [rocaj])
    if zapri: c.shutdown(socket.SHUT_WR)
    return c
def vse(c):
    v = b""
    while True:
        try: b = c.recv(1 << 16)
        except ConnectionError: return v or b"prekinjeno"
        if not b: return v
        v += b
v = vse(klic("${bus}", b"x" * 1000000))
print(v[:7].decode(), len(v))
f = os.memfd_create("m"); v = vse(klic("${bus}", rocaj=f)); print(os.pread(f, 9, 0).decode(), v[:1].decode())
c = klic("${bus}", b"daj", zapri=False); b, r, _, _ = socket.recv_fds(c, 9, 9); print(b.decode(), os.pread(r[0], 99, 0).decode())
print("po koncu streznika", len(vse(klic("${bus}", b"adijo", zapri=False))))
print("se ni", vse(klic("${dostop}")).decode() or "zaprto")
open(os.path.expanduser("~/cakam"), "w").close()
for i in range(200):
    try: v = vse(klic("${dostop}", b"abc"))
    except ConnectionError: v = b""
    if v[:1] == b"3": break
    time.sleep(0.05)
print("pozneje", v[:1].decode(), sorted(os.listdir("${o.run}")))
odprta = klic("${bus}", b"x", zapri=False)
sys.stdout.flush()
os._exit(7)
`;
    const tek = vPosredniku(o, KODA), znak = path.join(o.root, "linin-zaslon-naloga", "dom", "cakam");
    for (let i = 0; i < 400 && !existsSync(znak); i++) await new Promise((r) => setTimeout(r, 25));
    const d = await posluhaj(dostop);
    const r = await tek;
    assert.deepEqual(r.izpis.split("\n"), ["1000000 300007", "ROCAJ 1", "na IZ STREZNIKA", "po koncu streznika 0", "se ni zaprto", "pozneje 3 ['at-spi', 'bus']"]);
    assert.equal(r.izhod, 7, "koda programa, brez viseče ovojnice ob odprti povezavi");
    for (const p of [s, d]) p.kill("SIGKILL");
    await koncajNalogo(o.root, "n1");
  });
  it("Lininega streznika in streznika adb (5037) program ne doseze (127.0.0.1, ::1 in poti mimo Landlock); drug lokalni streznik deluje", async () => {
    const o = sProfili();
    const streznik = async (dom: string) => { const s = createServer((c) => c.end("DOSEGLJIVO")).listen(0, dom); await new Promise((r) => s.once("listening", r)); return s; };
    const vrata = (s: Awaited<ReturnType<typeof streznik>>) => (s.address() as AddressInfo).port;
    const [linin, nitro, drug] = [await streznik("::"), await streznik("127.0.0.1"), await streznik("127.0.0.1")];
    const KODA = `
import ctypes, errno, mmap, os, socket
def izid(f):
    try: return f()
    except OSError as e: return errno.errorcode[e.errno]
def klic(druzina, naslov, vrata, protokol=0):
    with socket.socket(druzina, socket.SOCK_STREAM, protokol) as c:
        c.settimeout(5); c.connect((naslov, vrata)); return c.recv(20).decode()
c = ctypes.CDLL(None, use_errno=True)
abi = c.syscall(444, None, 0, 1)
print(abi)
# jedro brez pravila: nobenega vticnika SMC, ker bi jedro zanj nalozilo modul
if abi < 4: raise SystemExit
for p in ((2, "127.0.0.1", ${vrata(linin)}), (10, "::1", ${vrata(linin)}), (2, "127.0.0.1", ${vrata(nitro)}), (2, "127.0.0.1", ${vrata(drug)})): print(izid(lambda: klic(*p)))
for d, n in ((2, "127.0.0.1"), (10, "::1")): # adb: samo povezava, brez bajtov; poslusalec za pravilo ni potreben
    with socket.socket(d) as s: s.settimeout(5); print("adb", errno.errorcode.get(s.connect_ex((n, 5037)), "POVEZAN"))
if os.uname().machine not in ("x86_64", "aarch64"): raise SystemExit
def hitro(ime, *a): # TCP Fast Open: povezava brez connect()
    with socket.socket() as s: return getattr(s, ime)(*a, 1 << 29, ("127.0.0.1", ${vrata(linin)}))
print("mimo", *(izid(lambda: klic(2, "127.0.0.1", ${vrata(linin)}, p)) for p in (256, 262)), izid(lambda: socket.socket(43, socket.SOCK_STREAM)), izid(lambda: hitro("sendto", b"x")), izid(lambda: hitro("sendmsg", [b"x"], [])),
      izid(lambda: socket.socket().setsockopt(6, 31, b"smc")))
for f in (lambda: c.sendmmsg(-1, None, 0, 1 << 29), lambda: c.syscall(425, 1, None)): f(); print(errno.errorcode[ctypes.get_errno()]) # brez filtra EBADF in EFAULT
if os.uname().machine == "x86_64": # klic 32-bitnega vmesnika (getpid)
    m = mmap.mmap(-1, 4096, prot=7); m.write(bytes.fromhex("53b814000000cd805bc3"))
    print(ctypes.CFUNCTYPE(ctypes.c_int)(ctypes.addressof(ctypes.c_char.from_buffer(m)))())
`;
    try {
      Object.assign(process.env, { PORT: String(vrata(linin)), NITRO_PORT: String(vrata(nitro)) });
      for (const program of ["/usr/bin/transmission-gtk", "/usr/bin/xed"]) {
        const [abi, ...izid] = (await vPosredniku(o, KODA, program)).izpis.split("\n");
        if (Number(abi) < 4) return; // jedro brez pravila za TCP: meja v glavi datoteke
        assert.deepEqual(izid.slice(0, 6), ["EACCES", "EACCES", "EACCES", "DOSEGLJIVO", "adb EACCES", "adb EACCES"], program);
        if (["x64", "arm64"].includes(process.arch)) assert.deepEqual(izid.slice(6), ["mimo EPROTONOSUPPORT EPROTONOSUPPORT EPROTONOSUPPORT ENOTSUP ENOTSUP ENOPROTOOPT", "ENOTSUP", "ENOSYS", ...(process.arch === "x64" ? ["-38"] : [])], "poti mimo pravila Landlock");
      }
      process.env.PORT = process.env.NITRO_PORT = String(vrata(drug));
      const KONTROLA = `${KODA.split("c = ctypes")[0]}print(izid(lambda: klic(2, "127.0.0.1", ${vrata(linin)})))`;
      assert.equal((await vPosredniku(o, KONTROLA)).izpis, "DOSEGLJIVO", "kontrola: brez pravila za ta vrata je streznik dosegljiv");
    } finally {
      process.env.PORT = "8080";
      delete process.env.NITRO_PORT;
      for (const s of [linin, nitro, drug]) s.close();
      await koncajNalogo(o.root, "n1");
    }
  });
  it("neznana vrata Lininega streznika (PORT, NITRO_PORT): programa ne zazene in ne pripravi nicesar; z znanimi dela", async () => {
    const o = sProfili();
    const nastavi = (PORT?: string, NITRO_PORT?: string) => { for (const [k, v] of Object.entries({ PORT, NITRO_PORT })) if (v === undefined) delete process.env[k]; else process.env[k] = v; };
    try {
      for (const v of [undefined, "", "0", "x", "-1", "80.5", "70000"]) {
        nastavi(v);
        assert.equal(await pripravi(o, "/usr/bin/xed"), null, String(v));
      }
      assert.equal(existsSync(path.join(o.root, "linin-zaslon-naloga")), false);
      for (const [p, n, vrata] of [["18080", undefined, "18080,5037"], [undefined, "18081", "18081,5037"], ["18080", "18081", "18080,18081,5037"], ["x", "18081", "18081,5037"]] as const) {
        nastavi(p, n);
        assert.equal(razberi(await zagon(o, "/usr/bin/xed")).vrata, vrata);
      }
    } finally {
      nastavi("8080");
      await koncajNalogo(o.root, "n1");
    }
  });
});

describe("N7: prenos v lastnikovo mapo se da ustaviti in ne pusti ostankov (pregled 22. 12. 2026)", { skip: process.platform !== "linux" && "bwrap je samo na Linuxu" }, () => {
  /** Odprta seja s prenesenimi datotekami in lastnikova mapa Prejeto. */
  async function sPrenosi(datoteke: Record<string, number>) {
    const o = okolje(), prejeto = path.join(o.dom, "Prejeto"), dom = path.join(o.root, "linin-zaslon-naloga", "dom");
    mkdirSync(prejeto);
    assert.ok(await pripraviZagon(o.root, "/bin/true", [], { env: o.env, preveri }, o.odv));
    for (const [ime, bajtov] of Object.entries(datoteke)) {
      writeFileSync(path.join(dom, ime), "");
      truncateSync(path.join(dom, ime), bajtov);
    }
    return { ...o, prejeto, preneseno: path.join(dom), p: (await prenosi(o.root)).datoteke.sort((a, b) => a.rel.localeCompare(b.rel)) };
  }
  /** Velikost zacasne datoteke v Prejeto (0 = je ni). */
  const zacasna = (m: string) => Math.max(0, ...readdirSync(m).filter((x) => x.startsWith(".lina-shrani.")).map((x) => { try { return statSync(path.join(m, x)).size; } catch { return 0; } }));
  it("ustavljena naloga prekine kopiranje velike datoteke; preostale se ne kopirajo, ostankov ni", async () => {
    const o = await sPrenosi({ "a.mkv": 1.5e9, "b.txt": 3 });
    const k = new AbortController();
    let zacetih = 0;
    const tek = shraniPrenose(o.root, o.p, o.prejeto, { prosto: async () => (zacetih++, 1e12) }, k.signal);
    for (let i = 0; i < 2000 && !zacasna(o.prejeto); i++) await new Promise((r) => setTimeout(r, 2));
    k.abort();
    assert.deepEqual([await tek, zacetih], [{ shranjene: [], napake: ["a.mkv", "b.txt"] }, 1]);
    assert.deepEqual(readdirSync(o.prejeto), []);
    assert.deepEqual((await shraniPrenose(o.root, o.p.slice(1), o.prejeto, {}, new AbortController().signal)).shranjene, [path.join(o.prejeto, "b.txt")], "kontrola: brez ustavitve gre");
    await koncajNalogo(o.root, "n1");
  });
  it("bere najvec toliko, kot je bilo pokazano: datoteka, ki po vprasanju zraste, ne napolni diska", async () => {
    const o = await sPrenosi({ "a.bin": 4 });
    let najvec = 0;
    const ura = setInterval(() => (najvec = Math.max(najvec, zacasna(o.prejeto))), 1);
    const r = await shraniPrenose(o.root, o.p, o.prejeto, { prosto: async () => (truncateSync(path.join(o.preneseno, "a.bin"), 4e8), 1e12) });
    clearInterval(ura);
    assert.deepEqual([r, readdirSync(o.prejeto)], [{ shranjene: [], napake: ["a.bin"] }, []]);
    assert.ok(najvec <= 4, `prebranih ${najvec} bajtov`);
    await koncajNalogo(o.root, "n1");
  });
  it("Lina, ubita sredi kopiranja: naslednji zagon pobrise svoj ostanek v lastnikovi mapi in javi prenos; tujega se ne dotakne", async () => {
    const o = okolje(), prejeto = path.join(o.dom, "Prejeto"), m = path.join(o.root, "linin-zaslon-naloga");
    mkdirSync(prejeto);
    const KODA = `
import { truncateSync, writeFileSync } from "node:fs";
const { pripraviZagon, prenosi, shraniPrenose } = await import(${JSON.stringify(new URL("./peskovnik-zaslona.server.ts", import.meta.url).href)});
const [root, dom, prejeto] = process.argv.slice(1);
await pripraviZagon(root, "/bin/true", [], { env: ${JSON.stringify(o.env)}, preveri: async () => true }, { najdi: () => "/usr/bin/bwrap", dom });
const d = root + "/linin-zaslon-naloga/dom/film.mkv";
writeFileSync(d, ""); truncateSync(d, 3e9);
await shraniPrenose(root, (await prenosi(root)).datoteke, prejeto);
console.log("KONCANO");
`;
    const p = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", KODA, o.root, o.dom, prejeto], { stdio: ["ignore", "pipe", "inherit"] });
    otroci.push(p);
    let izpis = "";
    p.stdout!.on("data", (d: Buffer) => (izpis += d));
    for (let i = 0; i < 3000 && !zacasna(prejeto) && p.exitCode === null; i++) await new Promise((r) => setTimeout(r, 5));
    p.kill("SIGKILL");
    await new Promise((r) => (p.signalCode ? r(0) : p.once("exit", r)));
    const [ostanek, ...vec] = readdirSync(prejeto);
    assert.match(ostanek ?? "", /^\.lina-shrani\.[0-9a-f]{12}$/, izpis);
    assert.deepEqual([vec, izpis], [[], ""]);
    // tuje: ime Linine oblike, ki ga Lina ni zapisala; zapisane poti z drugim imenom, mapa in povezava; nedokoncana vrstica
    const tuja = ".lina-shrani.0123456789ab", porocilo = path.join(o.dom, "porocilo.txt"), v = (x: string) => path.join(prejeto, `.lina-shrani.${x.repeat(12)}`);
    writeFileSync(path.join(prejeto, tuja), "TUJE");
    mkdirSync(v("a"));
    symlinkSync(porocilo, v("b"));
    appendFileSync(path.join(m, "zacasne-poti"), [porocilo, `${porocilo}/../porocilo.txt`, v("a"), v("b"), path.join(prejeto, ".lina-shrani.kratko")].map((x) => JSON.stringify(x)).join("\n") + '\n"nedokonc');
    assert.ok(await pripraviZagon(o.root, "/bin/true", [], { env: o.env, preveri }, o.odv));
    assert.deepEqual(readdirSync(prejeto).sort(), [tuja, path.basename(v("a")), path.basename(v("b"))].sort());
    assert.equal(readFileSync(porocilo, "utf8"), "izvirnik\n");
    const [n] = await koncajNalogo(o.root, "n1");
    assert.deepEqual(n?.imena, ["film.mkv"], "prenos sam se ne izgubi");
    unlinkSync(path.join(n.mapa, "domaca-mapa", "film.mkv"));
  });
});
