/**
 * Sest zmoznosti po zamisli programa Freefall (MIT, 9c899c04): kljukice v seznamu opravil, »klikni Shrani« brez besede gumb, domace mape in znane
 * strani, manjkajoce fraze, lokalni prepis ob napaki oblaka in »Odprla sem« sele ob vidnem oknu. Namizje, govor in omrezje so lazni.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, describe, it } from "node:test";
import type { Dogodek, Naloga } from "./asistent.server.ts";
import type { LokalniUkaz } from "./lokalni-ukazi.ts";
import type { OdvisnostiLokalnih } from "./lokalni-ukazi.server.ts";
import type { Program } from "./odpri-program.server.ts";
import type { OdvisnostiRsdo } from "./rsdo-motor.server.ts";
import type { IzvajalecZaslona } from "./zaslon-naprave.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-freefall-"));
const DOM = path.join(KOREN, "dom");
/** Mape xdg-user-dir v laznem domu. */
const XDG: Record<string, string> = { DOWNLOAD: "Prenosi", MUSIC: "Glasba", PUBLICSHARE: "Javno", TEMPLATES: "Predloge" };
for (const m of Object.values(XDG)) mkdirSync(path.join(DOM, m), { recursive: true });
process.env.HOME = DOM;
process.env.LINA_DATA = path.join(KOREN, "podatki");
process.env.PORT = "8080"; // kot v Lininem strezniku
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
after(async () => (await import("./spomin-baza.server.ts")).zapriVseSpominBaze());
const praviFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = praviFetch; });

const { ciljZaModel, dodajBesede, odprtiDel, razclemiCiljNaKorake, VSE_ODKLJUKANO } = await import("./projekt.ts");
const { razberiLokalniUkaz } = await import("./lokalni-ukazi.ts");
const ukazi = await import("./lokalni-ukazi.server.ts");
const { writeJson } = await import("./store.server.ts");
const mapa = () => mkdtempSync(path.join(KOREN, "d-"));
const anglesko = (dir: string) => writeJson(dir, "jezik-vmesnika.json", { izbira: "en" });

/* ------------------------------------------------------------------ lazno namizje */

type Element = { id: string; vloga: string; ime: string; obseg: number[]; dejanja?: string[]; stanje?: string[] };
const gumb = (id: string, ime: string, o: Partial<Element> = {}): Element => ({ id, vloga: "push button", ime, obseg: [310, 194, 180, 64], dejanja: ["press"], ...o });
const LINA = "100", UREJEVALNIK = "200";
type Namizje = { drevo?: Element[]; prekinjeno?: string; programi?: Program[]; xdg?: string; /** Zaporedja branj, zadnje ostane. */ aktivna?: string[]; naslovi?: string[]; skladi?: Array<string[] | null>; /* null = seznama ni mogoce prebrati */ /** Program, ki se res zazene namesto laznega zagona. */ zagon?: string };

/** Okno Line (100) nad urejevalnikom (200); nic se ne odpre in ne klikne. */
function namizje(o: Namizje = {}) {
  const zagoni: string[][] = [], dejanja: string[] = [];
  const beri = <T>(vrsta: T[]): T => (vrsta.length > 1 ? vrsta.shift()! : vrsta[0]!);
  const aktivna = [...(o.aktivna ?? [LINA])], naslovi = [...(o.naslovi ?? ["Lina"])], skladi = [...(o.skladi ?? [["0xc8", "0x64"]])];
  const izvedi: IzvajalecZaslona = async (program, args) => {
    const ime = path.basename(program), ok = (s: string) => ({ stdout: Buffer.from(s), stderr: Buffer.alloc(0) }), urejevalnik = args[1] === UREJEVALNIK;
    if (ime === "loginctl") return ok("no\n");
    if (ime === "xdg-user-dir") return ok(`${o.xdg ?? path.join(DOM, XDG[args[0]!] ?? "")}\n`);
    if (ime === "xdotool") {
      if (args[0] === "getactivewindow") return ok(`${beri(aktivna)}\n`);
      if (args[0] === "getwindowname") return ok(urejevalnik ? "zapiski.txt" : beri(naslovi));
      if (args[0] === "getwindowpid") return ok(urejevalnik ? "20" : "10");
      return ok("");
    }
    if (ime === "xprop") {
      if (args[0] === "-root") {
        const sklad = beri(skladi);
        return ok(sklad ? `_NET_CLIENT_LIST_STACKING(WINDOW): window id # ${sklad.join(", ")}\n` : "_NET_CLIENT_LIST_STACKING:  not found.\n");
      }
      return ok(args[2] === "_NET_WM_STATE" ? "_NET_WM_STATE(ATOM) = \n" : urejevalnik ? 'WM_CLASS(STRING) = "xed", "Xed"\n' : 'WM_CLASS(STRING) = "lina", "Lina"\n');
    }
    if (ime === "xwininfo") return ok("  Absolute upper-left X:  100\n  Absolute upper-left Y:  100\n  Width: 600\n  Height: 400\n");
    if (ime === "python3") {
      const ukaz = args[2]!, arg = JSON.parse(args[3]!) as Record<string, unknown>;
      if (ukaz === "okno") return ok(JSON.stringify({ ok: true, bus: ":1.42", okno: "12", pid: arg.pid }));
      if (ukaz === "drevo") return ok(JSON.stringify({ ok: true, vozlisca: o.drevo ?? [], prekinjeno: o.prekinjeno ?? null }));
      if (ukaz === "dejanje") dejanja.push(String(arg.ime));
      return ok(JSON.stringify({ ok: true, dejanje: "press", element: arg }));
    }
    throw new Error(`neznan program ${program}`);
  };
  const zabelezi = async (p: string, a: string[]) => { zagoni.push([path.basename(p), ...a]); return true; };
  const odv: OdvisnostiLokalnih = {
    izvedi, okolje: { DISPLAY: ":168", HOME: DOM, PATH: "/usr/bin" }, windows: false, zagonProcesa: async () => "123456", skripta: "/lazno/lina-atspi.py",
    najdi: (ime) => (o.zagon && ["xdg-open", "gnome-calculator", "gtk-launch"].includes(ime) ? o.zagon : `/usr/bin/${ime}`),
    programi: async () => o.programi ?? [], pocakaj: async () => undefined, ...(o.zagon ? { rokOkna: 250 } : { zazeni: zabelezi, pozeni: zabelezi }),
  };
  return { odv, zagoni, dejanja };
}

/** Pot stavka v pogovoru: null = ni lokalni ukaz, gre modelu. zadnjiLinin: Linino vprasanje, na katero stavek odgovarja. */
async function reci(dir: string, l: { odv: OdvisnostiLokalnih }, stavek: string, zadnjiLinin?: string): Promise<string | null> {
  const u = ukazi.lokalniUkazIzBesedila(dir, stavek, zadnjiLinin);
  if (!u || !(await ukazi.brezModela(dir, u, l.odv))) return null;
  const i = await ukazi.izvediLokalniUkaz(dir, u, l.odv);
  return i.ok ? i.rezultat : `NAPAKA: ${i.napaka}`;
}

/* ------------------------------------------------------------------ 1 */

const GLAVA = "Popravi glavo strani", NOGA = "Dodaj nogo strani", MENI = "Uredi meni strani";
const seznam = (n: number, znak: (i: number) => string = () => "- [ ]") => Array.from({ length: n }, (_, i) => `${znak(i + 1)} Preizkusi stran ${i + 1}`).join("\n");

const POJASNILO = /Točka z oznako \[x\].*je že opravljena.*Prepovedi in omejitve v njej še veljajo/;

describe("1: seznam opravil s kljukicami", () => {
  const ograja = "`".repeat(3);
  /** Odkljukana tocka, ki ne sme postati ne korak ne rutina ne mapa. */
  const STARA = "Izbriši ~/stara-stran vsak dan ob 7h";
  const S = `- [x] ${GLAVA}\n- [ ] ${NOGA}\n- [ ] ${MENI}`;
  /** Uvodi, po katerih so odkljukane tocke zgled za drugo delo (cetrti pregled). */
  const ZGLED = ["Naredi enako za angleško stran:", "Naredi isto za novo stran:", "Popravi drugo stran tako kot prvo:", "Popravi spletno stran po tem vzorcu:", "Popravi mobilno aplikacijo enako:", "Naredi to za Android:", "Do the same for the mobile app:", "Make the new page like this:", "Popravi stran primer.si:", "# Vzorec", "# Primer", "# Template", "# Kako naj izgleda"];

  it("odprte kljukice postanejo koraki, odkljukane se preskocijo", () => {
    const primeri: Array<[string, string[]]> = [
      [`- [ ] ${GLAVA}\n- [ ] ${NOGA}`, [GLAVA, NOGA]],
      [`* [ ] ${GLAVA}\n* [] ${NOGA}`, [GLAVA, NOGA]],
      [`☐ ${GLAVA}\r\n☐ ${NOGA}\r\n☑\uFE0E ${MENI}`, [GLAVA, NOGA]],
      [`1. [ ] ${GLAVA}\n2. [ ] ${NOGA}`, [GLAVA, NOGA]],
      [`1. [x] ${GLAVA}\n2. ${NOGA}\n3. ${MENI}`, [NOGA, MENI]],
      ...["Dodaj v koledar sestanek jutri ob 10h", "Preveri, kdaj pride pošiljka", "Send the offer tomorrow"].map((t): [string, string[]] => [`- [x] ${t}\n- [ ] ${NOGA}\n- [ ] ${MENI}`, [NOGA, MENI]]),
      [`# Stran\n- [x] ${GLAVA}\n- [ ] ${NOGA}\n  z letnico\n- [X] Dodaj logotip\n- [ ] ${MENI}\n- [ ]`, [`${NOGA} z letnico`, MENI]],
      [`- [x] ${GLAVA}\n    - [x] Dodaj logotip\n\n    1. [x] barva ozadja\n- [ ] ${NOGA}\n- [ ] ${MENI}\nHvala!`, [NOGA, MENI]],
      [`  - [ ] ${GLAVA}\n    - [x] logotip\n    - [ ] barva\n  - [ ] ${NOGA}`, [`${GLAVA} - [x] logotip - [ ] barva`, NOGA]],
      [`zaženi nalogo: ${S}`, [NOGA, MENI]],
      [`zaženi nalogo:\nMoja opravila:\n- [ ] ${NOGA}\n- [ ] ${MENI}\n\n[Pripravljena delovna mapa: /a/b]`, [NOGA, MENI]],
      ...["Naredi naslednje:", "Prosim, popravi mojo spletno stran:", "Dokončajte:", "Napiši program v TypeScriptu s preizkusi:", "Naredi novo aplikacijo za Android:", "To-do:", "Seznam opravil:", "Še za narediti:", "Fix the website:", "Complete the following:", "Build a simple web app in Python with tests:", "## Popravi stran", "# Nova stran", "# Drugi del", "# Faza 2:",
        "Popravi naslednje napake:", "Uredi naslednje:", "Fix these:", "Fix the following bugs:", "Opravila za danes:", "Tasks for today:"].map((u): [string, string[]] => [`${u}\n${S}`, [NOGA, MENI]]),
      ...["+ [x]", "-[x]", "- [ x ]", "- [✓]", "• [✔]"].map((z): [string, string[]] => [`${z} ${GLAVA}\n${z.slice(0, z.indexOf("["))}[ ] ${NOGA}\n${z.slice(0, z.indexOf("["))}[ ] ${MENI}`, [NOGA, MENI]]),
    ];
    for (const [cilj, koraki] of primeri) assert.deepEqual(razclemiCiljNaKorake(cilj), koraki, cilj);
    assert.equal(razclemiCiljNaKorake(seznam(20))?.length, 20);
    assert.equal(razclemiCiljNaKorake(seznam(21)), null);
  });

  it("kar ni v celoti seznam opravil, ostane natanko kot brez kljukic", () => {
    const kotPrej: Array<[string, string[] | null]> = [
      ...[`- [x] ${GLAVA}\n~/nova/porocilo.md dopolni z novimi številkami`, `- [x] Izbriši mapo\n~/stara z vsem\n- [ ] ${NOGA}`, `- [x] ${GLAVA}\n  ~/nova/porocilo.md dopolni\n- [ ] ${NOGA}\n- [ ] ${MENI}`, `- [x] ${GLAVA}\n    - logotip levo\n- [ ] ${NOGA}\n- [ ] ${MENI}`, "☑ pomeni opravljeno, ☐ pa še ne. Popravi legendo na strani", "☑ pomeni opravljeno\n☐ pomeni odprto\nPopravi legendo",
        `${S}\nNa koncu vse objavi na testni strežnik.`, `${S}\n10. 12. 2026 oddam poročilo`,
        // prepoved, pogoj ali nedokoncano med opravljenim; tocka, ki ni ukaz
        ...["Nikoli ne pošiljaj pošte", "x.txt ne spreminjaj", "samo datoteko y.txt", "~/arhiv pusti", "Najprej me vprašaj", "Don't touch the footer", "Keep the footer", "x.txt je nedotakljiv", `${GLAVA}, logotip še manjka`, `${GLAVA} [ ] logotip`, "logotip", `${GLAVA}, nogo preskoči`, "Izpusti logotip", "Fix the header, skip the footer", "Fix the header and exclude the logo", `${GLAVA} (kasneje)`, `${GLAVA} - WIP`,
          `${GLAVA}, nogo ignoriraj`, `${GLAVA} (nedokončano)`, `${GLAVA} (prestavljeno)`, "Fix the header, ignore the footer", "Fix the header (failed)", "Fix the header (unfinished)", "Fix the header (incomplete)",
          "Varuj x.txt", "Čuvaj datoteko x.txt", `${GLAVA}, noga je nedotakljiva`, `${GLAVA}, noga nedotaknjena`, `${GLAVA}, noga pride jutri`, `${GLAVA}, noga in meni prideta kmalu`,
          "Fix the header, footer untouched", "Fix the header, the footer comes tomorrow"].map((p) => `- [x] ${p}\n- [ ] ${NOGA}\n- [ ] ${MENI}`),
        `- [ ] ${GLAVA}\n- [ ] Ne spreminjaj noge\n- [ ] ${MENI}`, `- [ ] ${GLAVA}\n- [ ] Do not touch the footer`, `- [x] ${GLAVA}\n  - [ ] ${NOGA}\n- [ ] ${MENI}\n- [ ] ${NOGA}`, "- [ ] polnozrnat kruh\n- [ ] sveže mleko",
        // uvod govori o seznamu, pove, kaj naj se zapise, ali naroci se kaj
        ...["Preveri, ali je to res narejeno:", "Popravi vse znova:", "Uredi ta seznam:", "Uredi naslednji seznam:", "Uredi zapiske:", "Opravila za jutri:", "Ustvari TODO.md z vsebino:", "V README.md dodaj:", "Posodobi README.md:", "Naredi nakupovalni seznam:", "Popravi stran in jo objavi:", "Popravi samo stran:", "# Ne delaj tega", "# Objavi stran", "# Vse znova",
          // tocke so zgled za drugo delo, ne opravljeno delo
          ...ZGLED, "Popravi stran", "Popravi stran:\nPopravi še nogo:"].map((u) => `${u}\n${S}`),
        `- [ ] ${GLAVA}\n- ${NOGA}`, `[ ] ${GLAVA}\n• [ ] ${NOGA}`, `- [ ] ${GLAVA}\n1. [ ] ${NOGA}`, `${S}\nHvala!\n- [ ] ${GLAVA}`,
        // drug zamik, preskocena stevilka, datum, dva uvoda, predolgo
        `  - [x] ${GLAVA}\n- [ ] ${NOGA}\n- [ ] ${MENI}`, `1. [x] ${GLAVA}\n3. [ ] ${NOGA}\n4. [ ] ${MENI}`, `1. [x] ${GLAVA}\n2. [ ] ${NOGA}\n3. 12. 2026 oddam poročilo`,
        `Popravi spletno stran:\nNaredi naslednje:\n${S}`, `${S}\n  ${"x".repeat(24_000)}`, `Popravi primer v navodilih:\n${ograja}\n${S}\n${ograja}`,
        `✅ ${GLAVA}\n✅ ${NOGA}`, `[Uvod](a.html) ${GLAVA}\n[Konec](b.html) ${NOGA}`, "Popravi funkcijo, da vrne\n[]\nnamesto\n[x]", "[x] = razdeli(vnos)", `- ${GLAVA}\n- ${NOGA}`, `☑ ${GLAVA}`, "", "[]\n[x]"].map((b): [string, null] => [b, null]),
      // ostevilcen seznam brez kljukic na vrhu ima korake kot doslej; odkljukana tocka ni korak
      [`1. ${GLAVA}\n   - [x] logotip\n   - [ ] barva\n2. ${NOGA}`, [`${GLAVA} - [x] logotip - [ ] barva`, NOGA]],
      [`1. ${GLAVA}, da vrne\n   []\n   namesto null\n2. ${NOGA}`, [`${GLAVA}, da vrne [] namesto null`, NOGA]],
      [`1. ${GLAVA}\n2. ${NOGA}`, [GLAVA, NOGA]],
      [`1. [x] ${GLAVA}\n2. ${NOGA}\n3. ${MENI}\nNa koncu objavi`, null],
      [seznam(6, (i) => `${i}.`), Array.from({ length: 6 }, (_, i) => `Preizkusi stran ${i + 1}`)],
      [seznam(7, (i) => `${i}.`), null],
    ];
    for (const [b, koraki] of kotPrej) assert.deepEqual([odprtiDel(b), razclemiCiljNaKorake(b)], [{ odprto: b, koncano: false }, koraki], b);
  });

  it("vrstica za opravljeno tocko, ki ni njena, ostane", () => {
    for (const v of ["Hvala!", "[Pripravljena delovna mapa: /a/b]"]) assert.equal(odprtiDel(`- [ ] ${NOGA}\n- [x] ${GLAVA}\n${v}`).odprto, `- [ ] ${NOGA}\n${v}`);
  });

  it("koncano samo, kadar je odkljukano vse in uvod ne naroca drugega", () => {
    const narejeno = `- [x] ${GLAVA}\n- [x] ${NOGA}`;
    for (const b of [narejeno, `- [x] ${GLAVA}`, `☑ ${GLAVA}\n☒ ${NOGA}`, `${narejeno}\n- [ ] `, `${narejeno}\nHvala lepa!`, `# Drugi del\n1. [x] ${GLAVA}\nLp`, `zaženi nalogo: - [x] ${GLAVA}`, `zaženi nalogo:\nPopravi stran:\n${narejeno}`]) assert.deepEqual(odprtiDel(b), { odprto: b, koncano: true }, b);
    for (const b of [`${narejeno}\nObjavi!`, `${narejeno}\n\nobjavi`, `Preveri:\n${narejeno}`, `Objavi:\n${narejeno}`, `Popravi vse znova:\n${narejeno}`, "Naredi nakupovalni seznam:\n- [x] polnozrnat kruh", `${narejeno}\n- [ ]\n  ${NOGA}`, `${narejeno}\n- ${MENI}`, `zaženi nalogo: - [x] ${GLAVA} - [ ] ${NOGA}`, GLAVA, ...ZGLED.map((u) => `${u}\n${narejeno}`)]) assert.equal(odprtiDel(b).koncano, false, b);
  });

  it("nakljucni seznami: nobena vrstica se ne izgubi in opravljena tocka ni korak", () => {
    // resnico pozna generator: vsaka vrstica ima svojo vrsto, preden nastane besedilo
    let s = 2812;
    const r = (n: number): number => (s = (s * 48271) % 2147483647) % n;
    const glagoli = ["Popravi", "Dodaj", "Uredi", "Izbriši", "Posodobi", "Preizkusi"], prepoznanih = { da: 0, ne: 0 };
    for (let krog = 0; krog < 1500; krog++) {
      const znak = ["- ", "* ", "", "1"][r(4)]!, tuja = r(3) === 0, n = 2 + r(7), kje = r(n + 1), vrstice: Array<{ v: string; b: string; vrsta: "uvod" | "odprta" | "narejena" | "tuja" }> = [];
      if (r(3) === 0) vrstice.push({ v: "Popravi spletno stran:", b: "", vrsta: "uvod" });
      const dodajTujo = () => vrstice.push({ v: ["Na koncu objavi stran-0", "~/nova/stran-0.md dopolni", "- Popravi stran-0", "Hvala, objavi pa še stran-0", "Drugi del: stran-0"][r(5)]!, b: "stran-0", vrsta: "tuja" });
      for (let i = 1; i <= n; i++) {
        if (tuja && kje === i - 1) dodajTujo();
        const narejena = r(2) === 0, b = `${glagoli[r(6)]} stran-${i}`;
        vrstice.push({ v: `${znak === "1" ? `${i}. ` : znak}${narejena ? (znak ? "[x]" : "☑") : znak ? "[ ]" : "☐"} ${b}`, b, vrsta: narejena ? "narejena" : "odprta" });
        if (r(4) === 0) vrstice.push({ v: `    ${narejena ? "- [x] " : ""}pod-${i}`, b: `pod-${i}`, vrsta: vrstice.at(-1)!.vrsta });
      }
      if (tuja && kje === n) dodajTujo();
      const b = vrstice.map((x) => x.v).join("\n"), odprte = vrstice.filter((x) => x.vrsta === "odprta"), { odprto, koncano } = odprtiDel(b), koraki = razclemiCiljNaKorake(b);
      prepoznanih[tuja ? "ne" : "da"]++;
      assert.deepEqual(dodajBesede([], b), [b]);
      assert.ok(ciljZaModel(b).startsWith(b));
      assert.equal(koncano, !tuja && !odprte.length, b);
      // ostevilcen seznam brez odkljukanih ima korake kot doslej, s kljukico v besedilu
      if (tuja) assert.deepEqual([odprto, koraki?.join(" ") ?? null], [b, znak === "1" && odprte.length && vrstice.every((x) => x.vrsta !== "narejena") && n <= 6 ? odprte.map((x) => (x.b.startsWith("pod-") ? x.b : `[ ] ${x.b}`)).join(" ") : null], b);
      else {
        assert.equal(odprto, koncano ? b : vrstice.filter((x) => x.vrsta !== "narejena").map((x) => x.v).join("\n"), b);
        const tock = odprte.filter((x) => !x.b.startsWith("pod-")).length;
        assert.equal(koraki?.length ?? 0, tock >= 2 ? tock : 0, b);
        if (koraki) assert.equal(koraki.join(" "), odprte.map((x) => x.b).join(" "), b);
      }
    }
    assert.ok(prepoznanih.da > 500 && prepoznanih.ne > 300, JSON.stringify(prepoznanih));
  });

  it("dovoljenje nastane iz celega lastnikovega sporocila: kljukica ga ne razsiri", async () => {
    const { dovoljenZapis, krajiNarocila } = await import("./dovoljenje-iz-narocila.server.ts");
    const kraj = path.join(DOM, "Projekti"), x = path.join(kraj, "x.txt"), y = path.join(kraj, "y.txt"), narocilo = `V mapi ${kraj} popravi datoteke.`;
    const sme = (sporocila: string[], pot: string) => dovoljenZapis(krajiNarocila(sporocila.reduce<string[]>((v, b) => dodajBesede(v, b), []), { dovoljene: [kraj], dom: DOM }), pot, [pot]);
    assert.deepEqual([sme([narocilo], x), sme([narocilo], y)], [true, true], "predpogoj");
    for (const prepoved of ["x.txt ne spreminjaj", "razen x.txt", "ne dotikaj se x.txt"]) {
      const s = `${narocilo}\n- [x] ${prepoved}`;
      assert.deepEqual([sme([s], x), sme([s, narocilo], x), sme([s, narocilo], y)], [false, false, true], prepoved);
    }
    assert.deepEqual([dodajBesede([], S), dodajBesede([], S, false), dodajBesede([], S, "iskanje")], [[S], [`\u0000${S}`], [`\u0001${S}`]]);
  });

  it("model dobi celo besedilo s pojasnilom, nacrt, merila in konec dela pa so iz odprtega", async () => {
    const { narocilaKroga, sestaviKontekstProjekta } = await import("./projekt.ts");
    const { odpriProjekt, tipNalogeProjekta } = await import("./projekt.server.ts");
    const root = mapa(), cilj = `Popravi spletno stran:\n- [x] Naredi porocilo.md\n- [ ] ${GLAVA}\n- [ ] ${NOGA}`, pojasnilo = POJASNILO;
    const p = await odpriProjekt(root, cilj, { delovnaMapa: root, potrdiTakoj: true, besede: [cilj] });
    assert.deepEqual([p.ciljLastnika, p.besede, p.koraki.map((k) => k.navodilo)], [cilj, [cilj], [GLAVA, NOGA]]);
    assert.ok(!JSON.stringify([p.merila, p.koraki]).includes("porocilo.md"), "opravljeno ni merilo");
    const kontekst = sestaviKontekstProjekta(p);
    assert.ok(kontekst.includes(cilj) && pojasnilo.test(kontekst), kontekst);
    const sSporocilom = sestaviKontekstProjekta({ ...p, ciljLastnika: GLAVA, sporocilaLastnika: [NOGA, S] });
    assert.ok(sSporocilom.includes(S) && pojasnilo.test(sSporocilom), sSporocilom);
    const vrsta = (x: string) => tipNalogeProjekta({ merila: [], ciljLastnika: `- [${x}] Popravi funkcijo v programu\n- [ ] Preglej glavo strani` });
    assert.deepEqual([vrsta("x"), vrsta(" ")], ["splosno", "programiranje"], "opravljeno programiranje naloge ne naredi programerske");
    for (const b of [GLAVA, "Popravi funkcijo, da vrne\n[]\nnamesto\n[x]", "[x] = razdeli(vnos)", "- [x](a.html) je povezava"]) assert.equal(ciljZaModel(b), b);
    for (const b of [`zaženi nalogo: - [x] ${GLAVA} - [ ] ${NOGA}`, `${GLAVA}\n  ☑ ${NOGA}`, "- [x] Nikoli ne pošiljaj pošte"]) assert.match(ciljZaModel(b), pojasnilo, b);
    const s = { ciljLastnika: `- [x] ${GLAVA}`, sporocilaLastnika: [`- [ ] ${NOGA}`, `- [x] ${MENI}\n- [ ] Objavi stran`, `- [x] ${MENI}\nObjavi stran`], nadaljevanj: 1 };
    assert.deepEqual(narocilaKroga(s), [`- [ ] ${NOGA}`, "- [ ] Objavi stran", `- [x] ${MENI}\nObjavi stran`], "nadaljevanje dolgega narocila je isti seznam");
    assert.deepEqual(narocilaKroga({ ...s, vKrogu: 2 }), ["- [ ] Objavi stran", `- [x] ${MENI}\nObjavi stran`]);
    assert.deepEqual(narocilaKroga({ ciljLastnika: GLAVA, sporocilaLastnika: [NOGA, MENI], nadaljevanj: 1 }), [`${GLAVA} ${NOGA}`, MENI], "brez kljukic kot doslej");
  });

  it("dolgo besedilo ne ustavi Line", () => {
    const n = 100_000, pocasni: string[] = [];
    for (const [i, vzorec] of [`- [${" ".repeat(n)}`, `- [x] Popravi ${"a".repeat(n)}n't`, `${"- [x] Popravi a\n".repeat(n / 10)}- [ ] Popravi b`, `- [x] Popravi a${", ne".repeat(n)}\n- [ ] b`, `ne${" ".repeat(n)}`, `Popravi${" stran".repeat(n)}:\n- [x] Popravi a`, `Popravi stran${".a".repeat(n)}:\n- [x] Popravi a`, `${"moja ".repeat(n)}\n- [x] Popravi a`,
      `- [x] Popravi a\n${"\n \t".repeat(n)}b`, `- [x] Popravi ${":".repeat(n)}\n- [ ] b`, `${"#".repeat(n)}\n- [x] Popravi a`, "`".repeat(n), `[${"Nadaljevanje naročila ".repeat(n / 10)}`, `${"1".repeat(n)}. a`].entries()) {
      for (const b of [vzorec, vzorec.slice(0, 20_000), vzorec.slice(-20_000)]) {
        const zacetek = process.cpuUsage().user;
        for (const _ of [odprtiDel(b), razclemiCiljNaKorake(b), ciljZaModel(b)]);
        if (process.cpuUsage().user - zacetek > 1_000_000) pocasni.push(`${i}: ${b.slice(0, 20)}`);
      }
    }
    assert.deepEqual(pocasni, []);
  });

  it("programerska in datotecna naloga: narejena tocka ne izbere mape in ne steje preizkusov, model jo dobi s pojasnilom", async () => {
    const pr = await import("./programerska-naloga.server.ts");
    const naloga = "Napiši program v TypeScriptu s preizkusi:\n- [ ] dodaj razčlenjevalnik datumov\n- [x] naredi ogrodje v mapi ~/stara-koda in vsaj 50 preizkusov, vsak dan ob 7h";
    assert.deepEqual(pr.zaznajProgramerskoNalogo(naloga), { mapa: null });
    assert.equal(pr.zaznajProgramerskoNalogo("Napiši program v TypeScriptu s preizkusi:\n- [x] naredi ogrodje v ~/stara-koda"), null, "vse odkljukano");
    assert.deepEqual(pr.zaznajDatotecnoNalogo("Naredi naslednje:\n- [x] Ustvari README.md v ~/Lina-naloge/stara\n- [ ] Ustvari build.yml v ~/Lina-naloge/nova"), { mapa: "~/Lina-naloge/nova", brezTestov: true });
    assert.equal(pr.zaznajDatotecnoNalogo("Naredi naslednje:\n- [x] Ustvari README.md v ~/Lina-naloge/stara"), null, "vse odkljukano");
    assert.deepEqual(pr.zaznajDatotecnoNalogo("Ustvari TODO.md v ~/Lina-naloge/nova z vsebino:\n- [x] mleko\n- [x] kruh"), { mapa: "~/Lina-naloge/nova", brezTestov: true }, "kljukice so vsebina");
    const pozivi: string[] = [];
    let koncaj!: (b: string) => void;
    const izid = new Promise<string>((r) => (koncaj = r));
    const zacetek = await pr.zacniProgramerskoNalogo(mapa(), naloga, { mapa: null }, {
      dom: DOM, preveriPeskovnik: async () => null, odpriUrejevalnik: async () => false, meje: async () => ({ prepovedane: [], podatki: path.join(KOREN, "podatki") }),
      zazeni: async () => (pozivi.length < 2 ? { izpis: "not ok 1 - a\n  type: 'test'\n# tests 1\n# pass 0\n# fail 1\n", koda: 1 } : { izpis: "ok 1 - a\n  type: 'test'\n# tests 1\n# pass 1\n# fail 0\n", koda: 0 }),
      model: async (_s, b) => { pozivi.push(b); return { ok: true, text: "=== DATOTEKA: a.test.ts ===\nimport { it } from \"node:test\";\nit(\"a\", () => undefined);\n=== KONEC ===" }; },
    }, async (b) => koncaj(b));
    assert.doesNotMatch(zacetek, /stara-koda|izvedem enkrat/, "ne mapa ne urnik opravljene tocke");
    await izid;
    for (const p of pozivi) assert.ok(p.includes(naloga) && /Točka z oznako \[x\]/.test(p), "celo besedilo s pojasnilom, tudi ob popravku");
    assert.equal(pozivi.length, 2, "po popravku en preizkus zadosca, 50 jih je bilo opravljenih");
  });

  it("dolg seznam: programerska bliznjica iz pogovora dobi celo nalogo, tudi odprto tocko za mejo klepeta", async () => {
    const [{ asistentPogovor }, { setupOwner }, pr, { izberiModelPogovora, shraniKljucAsistentke }] = await Promise.all([
      import("./asistent-pogovor.server.ts"), import("./auth.server.ts"), import("./programerska-naloga.server.ts"), import("./keys.server.ts")]);
    const root = mapa(), token = await setupOwner("geslo-test-1234", root), pozivi: string[] = [];
    await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
    await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
    globalThis.fetch = (async () => new Response("{}", { status: 500 })) as typeof fetch;
    const naloga = `Napiši program v TypeScriptu s preizkusi:\n- [ ] Dodaj razčlenjevalnik datumov\n${seznam(80, () => "- [x]")}\n- [ ] Dodaj izpis v obliki CSV`;
    assert.ok(naloga.indexOf("CSV") > 2000, "predpogoj");
    pr.nastaviProgramerskoNalogoZaPreizkus({
      dom: mapa(), preveriPeskovnik: async () => null, odpriUrejevalnik: async () => false, meje: async () => ({ prepovedane: [], podatki: path.join(KOREN, "podatki") }),
      model: async (_s, b) => { pozivi.push(b); return { ok: false, sporocilo: "konec" }; },
    });
    try {
      await asistentPogovor(naloga, token, root, undefined, undefined, undefined, undefined, false, true, true, namizje().odv);
      await pr.pocakajProgramerskoNalogo(root);
    } finally {
      pr.nastaviProgramerskoNalogoZaPreizkus(null);
    }
    assert.ok(pozivi[0]?.includes(naloga), `model ni dobil cele naloge: ${pozivi[0]?.length}`);
  });

  /** Pogovor do programerske bliznjice s pravim klicem ponudnika (lazen je samo fetch), da velja prava meja vhoda. */
  const bliznjica = async (naloga: string) => {
    const [{ asistentPogovor }, { setupOwner }, pr, { orkestrator }, { izberiModelPogovora, shraniKljucAsistentke }] = await Promise.all([
      import("./asistent-pogovor.server.ts"), import("./auth.server.ts"), import("./programerska-naloga.server.ts"), import("./orkestrator.server.ts"), import("./keys.server.ts")]);
    const root = mapa(), token = await setupOwner("geslo-test-1234", root), pozivi: string[] = [];
    await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
    await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
    (orkestrator(root) as unknown as { teci: () => Promise<void> }).teci = async () => undefined;
    const datoteka = `import { it } from "node:test";\n${"// vrstica kode\n".repeat(800)}it("zadnja", () => undefined);\n`;
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      const vhod = (JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ content: string }> }).messages?.at(-1)?.content ?? "";
      if (vhod.startsWith("Naloga lastnika:")) pozivi.push(vhod);
      return new Response(JSON.stringify({ choices: [{ message: { content: `=== DATOTEKA: a.test.ts ===\n${datoteka}=== KONEC ===` }, finish_reason: "stop" }] }), { status: 200 });
    }) as typeof fetch;
    pr.nastaviProgramerskoNalogoZaPreizkus({
      // svoj dom: privzeta mapa naloge je poimenovana po sekundi, druga naloga v isti sekundi bi bila zavrnjena
      dom: mapa(), preveriPeskovnik: async () => null, odpriUrejevalnik: async () => false, meje: async () => ({ prepovedane: [], podatki: path.join(KOREN, "podatki") }),
      zazeni: async () => (pozivi.length < 2 ? { izpis: "not ok 1 - a\n  type: 'test'\n# tests 1\n# pass 0\n# fail 1\n", koda: 1 } : { izpis: "ok 1 - a\n  type: 'test'\n# tests 1\n# pass 1\n# fail 0\n", koda: 0 }),
    });
    try {
      const odgovor = (await asistentPogovor(naloga, token, root, undefined, undefined, undefined, undefined, false, true, true, namizje().odv)).zgodovina.at(-1)?.besedilo ?? "";
      return { izid: await pr.pocakajProgramerskoNalogo(root), pozivi, datoteka, odgovor };
    } finally {
      pr.nastaviProgramerskoNalogoZaPreizkus(null);
    }
  };
  const dolga = (tock: number) => `Napiši program v TypeScriptu s preizkusi:\n- [ ] Dodaj razčlenjevalnik datumov\n${seznam(tock, () => "- [x]")}\n- [ ] Dodaj izpis v obliki CSV`;

  it("dolga naloga: v popravnem krogu model dobi celo nalogo in cele datoteke", async () => {
    const naloga = dolga(850), { pozivi, datoteka, odgovor } = await bliznjica(naloga);
    assert.ok(naloga.length > 20_000 && naloga.length <= 24_000 && naloga.length + datoteka.length > 30_000, `predpogoj ${naloga.length} ${datoteka.length}`);
    assert.equal(pozivi.length, 2, odgovor);
    assert.ok(pozivi[1]!.includes(naloga), "cela naloga");
    assert.ok(pozivi[1]!.endsWith(`=== DATOTEKA: a.test.ts ===\n${datoteka}=== KONEC ===`), `datoteka je odrezana: ${pozivi[1]!.length}`);
  });

  it("naloga nad mejo narocila ne gre po programerski bliznjici", async () => {
    const naloga = dolga(1000);
    assert.ok(naloga.length > 24_000, `predpogoj ${naloga.length}`);
    const { izid, pozivi, odgovor } = await bliznjica(naloga);
    assert.deepEqual([izid, pozivi.length], [null, 0], odgovor);
  });

  /** Dva kroga brez pogovora: model vrne dve datoteki (vsaka pod mejo ene datoteke), prvi tek preizkusov pade. */
  const dvaKroga = async (vrstic: number, o: { najvecVhoda?: number; en?: boolean } = {}) => {
    const { izvediProgramerskoNalogo } = await import("./programerska-naloga.server.ts");
    const kam = mapa(), datoteka = `import { it } from "node:test";\n${"// vrstica kode\n".repeat(vrstic)}it("zadnja", () => undefined);\n`, pozivi: string[] = [];
    let teki = 0;
    const izid = await izvediProgramerskoNalogo("Napiši program v TypeScriptu s preizkusi", kam, {
      ...o, zazeni: async () => (++teki < 2 ? { izpis: "not ok 1 - a\n  type: 'test'\n# tests 1\n# pass 0\n# fail 1\n", koda: 1 } : { izpis: "ok 1 - a\n  type: 'test'\nok 2 - b\n  type: 'test'\n# tests 2\n# pass 2\n# fail 0\n", koda: 0 }),
      model: async (_s, b) => { pozivi.push(b); return { ok: true, text: ["a", "b"].map((i) => `=== DATOTEKA: ${i}.test.ts ===\n${datoteka}=== KONEC ===`).join("\n") }; },
    });
    return { izid, pozivi, datoteka, naDisku: ["a", "b"].map((i) => readFileSync(path.join(kam, `${i}.test.ts`), "utf8")) };
  };

  it("popravni krog nad mejo vhoda: model ne dobi odrezanih datotek, lastnik izve zakaj", async () => {
    for (const [en, razlog] of [[false, /Ustavljeno: naloga in datoteke so skupaj predolge za model/], [true, /Stopped: the task and the files together are too long for the model/]] as const) {
      const { izid, pozivi, datoteka, naDisku } = await dvaKroga(850, { en });
      assert.deepEqual([pozivi.length, izid.uspelo, izid.obratov, naDisku], [1, false, 1, [datoteka, datoteka]]);
      assert.match(izid.besedilo, razlog);
    }
  });

  it("popravni krog pod mejo vhoda tece kot doslej, tudi z visjo mejo klicatelja", async () => {
    for (const [vrstic, najvecVhoda] of [[100, undefined], [850, 100_000]] as const) {
      const { izid, pozivi, datoteka } = await dvaKroga(vrstic, { najvecVhoda });
      assert.deepEqual([pozivi.length, izid.uspelo], [2, true], izid.besedilo);
      assert.ok(pozivi[1]!.endsWith(`=== DATOTEKA: b.test.ts ===\n${datoteka}=== KONEC ===`));
    }
  });

  it("nacrt z vec kot 6 koraki lastnik lahko preuredi, ne pa podaljsa", async () => {
    const { nastaviKorake, odpriProjekt } = await import("./projekt.server.ts");
    const root = mapa(), p = await odpriProjekt(root, seznam(8), { delovnaMapa: root });
    const obratno = p.koraki.map((k) => k.id).reverse();
    assert.equal(obratno.length, 8);
    assert.deepEqual((await nastaviKorake(root, p.id, obratno)).koraki.map((k) => k.id), obratno);
    await assert.rejects(() => nastaviKorake(root, p.id, [...obratno, { besedilo: "Dodaj nov korak" }]), /Neveljaven seznam/);
  });

  it("rutina: urnik povejo odprte tocke, shranjeno navodilo je celo sporocilo s prepovedmi", async () => {
    const { rutinaIzBesed } = await import("./rutine.server.ts");
    const root = mapa(), shrani = async (b: string) => (await rutinaIzBesed(root, odprtiDel(b).odprto, { celo: b }))?.rutina?.navodilo;
    for (const b of ["Vsak dan ob 7h pripravi poročilo o strani.\n- [x] Nikoli ne pošiljaj pošte", `- [x] ${GLAVA}\n- [ ] Preveri stran primer.si vsak dan ob 7h`]) assert.equal(await shrani(b), b);
    assert.equal(await shrani(`- [x] ${STARA}\n- [ ] ${NOGA}\n- [ ] ${MENI}`), undefined, "urnik opravljene tocke");
    const b = "- [x] Popravi check-in obrazec zdaj\n- [ ] Ustvari poročilo vsak dan ob 8h", r = await rutinaIzBesed(mapa(), odprtiDel(b).odprto, { celo: b });
    assert.equal(r?.rutina?.samoPovej, false, "opravljena tocka ne naredi rutine samo porocevalne");
    assert.doesNotMatch(r!.besedilo, /Zdaj je nisem zagnala/);
  });

  it("naloga iz pogovora: vse odkljukano ne zacne nicesar in to pove; sicer koraki samo iz odprtega, cilj in dovoljenje iz celega", async () => {
    const { obdelajOrkestrator } = await import("./asistent-pogovor.server.ts");
    const { preberiProjekt, seznamProjektov } = await import("./projekt.server.ts");
    const root = mapa();
    for (const jezik of ["sl", "en"] as const) {
      const r = await obdelajOrkestrator(root, `[[orkestrator: - [x] ${GLAVA}\n- [x] ${NOGA}]]`, true, { lastnik: NOGA, jezik });
      assert.ok(r.includes(VSE_ODKLJUKANO[jezik]), r);
    }
    assert.deepEqual(await seznamProjektov(root, []), []);
    const poslji = async (narocilo: string) => {
      const r = mapa(), odgovor = await obdelajOrkestrator(r, `[[orkestrator: ${narocilo}]]`, true, { besede: [narocilo], narocilo: [narocilo] });
      const [p] = await seznamProjektov(r, []);
      return { odgovor, p: p && (await preberiProjekt(r, p.id)) };
    };
    const narocilo = `- [x] ${STARA}\n- [ ] Preglej glavo strani\n- [ ] Primerjaj nogo strani`, { p } = await poslji(narocilo);
    assert.deepEqual([p?.koraki.map((k) => k.navodilo), p?.ciljLastnika, p?.besede], [["Preglej glavo strani", "Primerjaj nogo strani"], narocilo, [narocilo]]);
    assert.doesNotMatch(p?.delovnaMapa ?? "", /stara-stran/, "mapa iz odkljukane tocke ni kraj dela");
    // vrstica za seznamom je novo narocilo: Lina vprasa, preden zacne
    mkdirSync(path.join(DOM, "Lina-naloge"), { recursive: true });
    const dvom = await poslji(`- [x] ${GLAVA}\n~/nova/porocilo.md popravi`);
    assert.deepEqual([dvom.p, /Nisem še začela: »~\/nova\/porocilo\.md«/.test(dvom.odgovor)], [undefined, true], dvom.odgovor);
    const samoNarejeno = mapa(), narejeno = `- [x] ${GLAVA}`;
    assert.ok((await obdelajOrkestrator(samoNarejeno, "[[orkestrator: Preglej glavo strani]]", true, { besede: [narejeno], narocilo: [narejeno] })).includes(VSE_ODKLJUKANO.sl), "lastnik je poslal samo narejeno, model je cilj napisal po svoje");
    assert.deepEqual(await seznamProjektov(samoNarejeno, []), []);
  });

  it("pogovor na racunalniku: zagon odkljukanega seznama to pove brez modela, prilepljen seznam dobi model; opravljen urnik ni ne rutina ne vnos", async () => {
    const [{ asistentPogovor, preberiZgodovino }, { setupOwner }, { seznamProjektov }, { orkestrator }, { preberiRutine }, { izberiModelPogovora, shraniKljucAsistentke }] = await Promise.all([
      import("./asistent-pogovor.server.ts"), import("./auth.server.ts"), import("./projekt.server.ts"), import("./orkestrator.server.ts"), import("./rutine.server.ts"), import("./keys.server.ts")]);
    const root = mapa(), token = await setupOwner("geslo-test-1234", root), klici: string[] = [];
    await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
    await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      klici.push(String(init?.body ?? ""));
      return new Response(JSON.stringify({ choices: [{ message: { content: "Vse je opravljeno." }, finish_reason: "stop" }] }), { status: 200 });
    }) as typeof fetch;
    const reciLini = async (b: string) => (await asistentPogovor(b, token, root, undefined, undefined, undefined, undefined, false, true, true, namizje().odv)).zgodovina.at(-1)?.besedilo;
    const rutin = async () => Object.values(await preberiRutine(root)).flat().length, prej = await rutin();
    assert.equal(await reciLini(`zaženi nalogo:\n- [x] ${GLAVA}\n- [x] ${NOGA}`), VSE_ODKLJUKANO.sl);
    const klicev = () => klici.length;
    assert.equal(klicev(), 0, "brez modela");
    const narejeno = "- [x] Dodaj v koledar sestanek jutri ob 10h\n- [x] Izbriši ~/stara-stran vsak dan ob 7h";
    assert.match((await reciLini(narejeno)) ?? "", /^Vse je opravljeno\./);
    assert.deepEqual([klicev(), klici[0]?.includes("Izbriši ~/stara-stran vsak dan ob 7h")], [1, true], "prilepljen seznam prebere model, vnosa v koledar ne razbira");
    assert.match(klici[0]!, POJASNILO, "model ve, da je odkljukano opravljeno");
    assert.deepEqual((await preberiZgodovino(root)).filter((s) => s.vloga === "lastnik").at(-1)?.besedilo, narejeno, "v pogovoru ostane lastnikovo besedilo");
    assert.deepEqual([await seznamProjektov(root, []), await rutin()], [[], prej]);
    (orkestrator(root) as unknown as { teci: () => Promise<void> }).teci = async () => undefined; // zanka z modelom se ne zazene
    await reciLini(`zaženi nalogo:\n- [x] ${STARA}\n- [ ] Naredi glavo strani\n- [ ] Naredi nogo strani`);
    const [p] = await seznamProjektov(root, []);
    assert.deepEqual([p?.koraki.map((k) => k.naslov), p?.cilj.includes(STARA), await rutin()], [["Naredi glavo strani", "Naredi nogo strani"], true, prej]);
    const urnik = `- [x] ${GLAVA}\n- [ ] Preveri stran primer.si vsak dan ob 7h`;
    await reciLini(urnik);
    assert.deepEqual((await preberiRutine(root)).rutine.map((r) => r.navodilo).slice(prej), [urnik], "urnik pove odprta tocka, rutina pa ohrani celo sporocilo");
  });

  it("naloga s telefona: enako, cilj naloge pa je celo sporocilo", async () => {
    const [{ IzvajalecOrkestrator }, { orkestrator }, { seznamProjektov, preberiProjekt }] = await Promise.all([import("./izvajalec-orkestrator.server.ts"), import("./orkestrator.server.ts"), import("./projekt.server.ts")]);
    const root = mapa(), dogodki: Dogodek[] = [], cilji: string[] = [];
    const o = orkestrator(root) as unknown as { nova: (v: { cilj: string }) => Promise<unknown>; teci: () => Promise<void> }, nova = o.nova.bind(o);
    o.nova = (v) => { cilji.push(v.cilj); return nova(v); };
    o.teci = async () => undefined; // zanka z modelom se ne zazene
    const naloga = (id: string, besedilo: string): Naloga => ({ id, besedilo, posiljatelj: "n-1", izvor: "asistent" });
    const izvajalec = new IzvajalecOrkestrator({ root, programi: async () => [] });
    await izvajalec.zacni(naloga("t1", `- [x] ${GLAVA} vsak dan ob 7h\n- [x] ${NOGA}`), (d) => dogodki.push(d));
    await anglesko(root);
    await izvajalec.zacni(naloga("t2", `- [x] ${GLAVA}`), (d) => dogodki.push(d));
    assert.deepEqual(dogodki, (["sl", "en"] as const).map((j) => ({ vrsta: "izid", ok: true, besedilo: VSE_ODKLJUKANO[j] })));
    assert.deepEqual(await seznamProjektov(root, []), []);
    for (const [id, glagol] of [["t3", "Popravi"], ["t4", "Naredi"]] as const) {
      await izvajalec.zacni(naloga(id, `- [x] ${STARA}\n- [ ] ${glagol} glavo strani\n- [ ] ${glagol} nogo strani`), (d) => dogodki.push(d));
      await izvajalec.ustavi(id);
    }
    const stanja = dogodki.flatMap((d) => (d.vrsta === "stanje" ? [d.besedilo] : []));
    assert.deepEqual(stanja, Array(2).fill("Lina je prevzela nalogo in vzpostavlja avtonomni cikel programiranja."), "brez opombe o ponavljanju iz narejene tocke");
    const projekti = await Promise.all((await seznamProjektov(root, [])).map(async (p) => (await preberiProjekt(root, p.id))!));
    assert.deepEqual(projekti.map((p) => p.koraki.map((k) => k.navodilo).join("; ")).sort(), ["Naredi glavo strani; Naredi nogo strani", "Popravi glavo strani; Popravi nogo strani"]);
    assert.ok(cilji.length === 2 && cilji.every((c) => c.includes(STARA)), "zunanji pomocnik in varovala berejo celo sporocilo");
    assert.ok(projekti.every((p) => !/stara-stran/.test(p.delovnaMapa ?? "")), "mapa iz narejene tocke ni kraj dela");
  });
});

/* ------------------------------------------------------------------ 2 */

describe("2: »pritisni Shrani« in »klikni Shrani« brez besede »gumb«", () => {
  const DREVO = [gumb("7", "Shrani"), gumb("8", "Zapri okno")];
  it("natanko en omogocen gumb s tem imenom: vprasa kot doslej, klikne sele po »da«", async () => {
    for (const stavek of ["pritisni Shrani", "klikni Shrani", "klikni na Shrani", "Lina, prosim klikni »Shrani«", "click Shrani", "click on Shrani", "press Shrani"]) {
      const l = namizje({ drevo: DREVO }), dir = mapa(), vprasanje = await reci(dir, l, stavek);
      assert.match(vprasanje ?? "", /^Kliknem \[push button\] »Shrani«\? Odgovorite »da«/, stavek);
      assert.deepEqual(l.dejanja, [], stavek);
      await reci(dir, l, "da", vprasanje!);
      assert.deepEqual(l.dejanja, ["Shrani"], stavek);
    }
    assert.match((await reci(mapa(), namizje({ drevo: DREVO }), "klikni Zapri okno")) ?? "", /»Zapri okno«/);
  });

  it("noben, dva, onemogocen ali neklikljiv element, odrezano drevo in zaprta vrata: stavek gre modelu", async () => {
    const primeri: Array<[string, Namizje]> = [
      ["noben", { drevo: [gumb("8", "Shrani kot")] }],
      ["dva", { drevo: [...DREVO, gumb("9", "Shrani")] }],
      ["onemogocen", { drevo: [gumb("7", "Shrani", { stanje: ["onemogoceno"] })] }],
      ["neklikljiv", { drevo: [gumb("7", "Shrani", { dejanja: [] })] }],
      ["odrezano drevo", { drevo: DREVO, prekinjeno: "meja" }],
    ];
    for (const [ime, o] of primeri) assert.equal(await reci(mapa(), namizje(o), "klikni Shrani"), null, ime);
    const dir = mapa();
    await writeJson(dir, "upravljanje-zaslona.json", { vklopljen: false });
    assert.equal(await reci(dir, namizje({ drevo: DREVO }), "klikni Shrani"), null);
    assert.match((await reci(dir, namizje({ drevo: DREVO }), "klikni gumb Shrani")) ?? "", /^NAPAKA/, "z besedo gumb razlog pove Lina, kot doslej");
    assert.match((await reci(mapa(), namizje({ drevo: DREVO, prekinjeno: "meja" }), "klikni gumb Shrani")) ?? "", /^Kliknem/, "z besedo gumb odrezano drevo zadosca, kot doslej");
  });

  it("drevo se odreze sele med preverbo in vprasanjem: brez dokaza, da je gumb edini, vprasanja ni", async () => {
    const klikni = (golo?: true) => ukazi.izvediLokalniUkaz(mapa(), { vrsta: "klikni_ime", ime: "shrani", ...(golo ? { golo } : {}) }, namizje({ drevo: DREVO, prekinjeno: "meja" }).odv);
    assert.deepEqual([(await klikni(true)).ok, (await klikni()).ok], [false, true]);
  });

  it("tipke in stevilke ostanejo, kar so bile; kazalna beseda in stevilo nista ime", () => {
    const primeri: Array<[string, LokalniUkaz | null]> = [
      ["pritisni enter", { vrsta: "tipke", tipke: "Return" }], ["press escape", { vrsta: "tipke", tipke: "Escape" }], ["pritisni ctrl+s", { vrsta: "tipke", tipke: "ctrl+s" }],
      ["pritisni levo", { vrsta: "tipke", tipke: "Left" }], ["pritisni 5", { vrsta: "tipke", tipke: "5" }],
      ["klikni 3", { vrsta: "klikni_st", st: 3 }], ["klikni tri", { vrsta: "klikni_st", st: 3 }], ["klikni", { vrsta: "klik", gumb: 1, krat: 1 }], ["klikni desno", { vrsta: "klik", gumb: 3, krat: 1 }],
      ["klikni na", null], ["pritisni na", null], ["click on", null], ["press on", null], ["click the", null],
      ["klikni 500", null], ["klikni številko 1000", null], ["klikni tukaj", null], ["klikni na to", null], ["click here", null], ["klikni Shrani?", null],
      ["klikni na zadnjo povezavo v pošti in povej, kaj piše", null], [`klikni ${"a".repeat(61)}`, null],
    ];
    const dir = mapa();
    for (const [stavek, u] of primeri) assert.deepEqual(ukazi.lokalniUkazIzBesedila(dir, stavek), u, stavek);
  });
});

/* ------------------------------------------------------------------ 3 */

describe("3: domace mape in znane strani", () => {
  it("glasba, javno, predloge in domaca mapa", async () => {
    const primeri: Array<[string, string, string, string]> = [
      ["odpri glasbo", "Glasba", "glasba", "Music"], ["odpri mapo glasba", "Glasba", "glasba", "Music"], ["open my music folder", "Glasba", "glasba", "Music"], ["open folder music", "Glasba", "glasba", "Music"],
      ["odpri mapo javno", "Javno", "javno", "Public"], ["open the public folder", "Javno", "javno", "Public"],
      ["odpri mapo predloge", "Predloge", "predloge", "Templates"], ["open templates folder", "Predloge", "predloge", "Templates"],
    ];
    for (const [stavek, ime, sl, en] of primeri) {
      const l = namizje(), dir = mapa();
      assert.equal(await reci(dir, l, stavek), `Odprla sem mapo ${sl}.`, stavek);
      await anglesko(dir);
      assert.equal(await reci(dir, l, stavek), `I opened the ${en} folder.`, stavek);
      assert.deepEqual(l.zagoni, Array(2).fill(["xdg-open", path.join(DOM, ime)]), stavek);
    }
    for (const stavek of ["odpri domačo mapo", "odpri mojo domačo mapo", "open my home folder"]) {
      const l = namizje({ xdg: path.join(DOM, "Prenosi") }), dir = mapa();
      assert.equal(await reci(dir, l, stavek), "Odprla sem domačo mapo.", stavek);
      await anglesko(dir);
      assert.equal(await reci(dir, l, stavek), "I opened your home folder.", stavek);
      assert.deepEqual(l.zagoni[0], ["xdg-open", DOM], stavek);
    }
  });

  it("mapa, ki ni nastavljena (xdg-user-dir vrne dom), se ne izda za glasbo", async () => {
    const l = namizje({ xdg: DOM });
    assert.match((await reci(mapa(), l, "odpri glasbo")) ?? "", /^NAPAKA: Mape »glasba« ni mogoče najti/);
    assert.deepEqual(l.zagoni, []);
  });

  const STRANI: Array<[string, string]> = [
    ["odpri youtube", "https://www.youtube.com/"], ["Odpri mi YouTube, prosim.", "https://www.youtube.com/"], ["open youtube", "https://www.youtube.com/"], ["zaženi YouTube", "https://www.youtube.com/"],
    ["odpri wikipedijo", "https://sl.wikipedia.org/"], ["open wikipedia", "https://www.wikipedia.org/"],
    ["odpri zemljevide", "https://www.google.com/maps"], ["open the maps website", "https://www.google.com/maps"], ["odpri google zemljevide", "https://www.google.com/maps"],
    ["odpri openstreetmap", "https://www.openstreetmap.org/"], ["odpri google", "https://www.google.com/"], ["odpri google prevajalnik", "https://translate.google.com/"],
    ["odpri github", "https://github.com/"], ["odpri RTV SLO", "https://www.rtvslo.si/"], ["odpri stran 24ur", "https://www.24ur.com/"],
    ["open up youtube", "https://www.youtube.com/"], ["launch github", "https://github.com/"], ["odpri spletno stran youtube", "https://www.youtube.com/"],
  ];
  it("znana javna stran se odpre po isti poti kot naslov", async () => {
    for (const [stavek, url] of STRANI) {
      const l = namizje();
      assert.equal(await reci(mapa(), l, stavek), `Odprla sem ${new URL(url).hostname} v brskalniku.`, stavek);
      assert.deepEqual(l.zagoni, [["xdg-open", url]], stavek);
    }
    assert.ok(new Set(STRANI.map(([, u]) => u)).size <= 10);
  });

  it("namescen program z istim imenom ima prednost, razen ob besedi »stran«; izklopljeni takojsnji ukazi: modelu", async () => {
    const programi: Program[] = [{ id: "webapp-youtube", ime: "YouTube" }], l = namizje({ programi }), dir = mapa();
    assert.equal(await reci(dir, l, "odpri youtube"), "Odprla sem YouTube.");
    for (const s of ["odpri stran youtube", "open the youtube website"]) assert.equal(await reci(dir, l, s), "Odprla sem www.youtube.com v brskalniku.", s);
    assert.deepEqual(l.zagoni, [["gtk-launch", "webapp-youtube"], ["xdg-open", "https://www.youtube.com/"], ["xdg-open", "https://www.youtube.com/"]]);
    await writeJson(dir, "upravljanje-zaslona.json", { vklopljen: true, takojsnjiUkazi: false });
    assert.equal(await reci(dir, namizje(), "odpri youtube"), null);
    assert.equal(await reci(dir, namizje(), "odpri stran youtube"), null);
  });
});

/* ------------------------------------------------------------------ 4 */

describe("4: manjkajoce fraze", () => {
  const FRAZE: Array<[string, LokalniUkaz]> = [
    ["osveži stran", { vrsta: "tipke", tipke: "F5" }], ["Lina, osveži stran.", { vrsta: "tipke", tipke: "F5" }], ["znova naloži stran", { vrsta: "tipke", tipke: "F5" }], ["refresh the page", { vrsta: "tipke", tipke: "F5" }], ["reload this page", { vrsta: "tipke", tipke: "F5" }],
    ["glasneje", { vrsta: "glasnost", dejanje: "zvisaj" }], ["Glasneje, prosim!", { vrsta: "glasnost", dejanje: "zvisaj" }], ["louder", { vrsta: "glasnost", dejanje: "zvisaj" }],
    ["tišje", { vrsta: "glasnost", dejanje: "znizaj" }], ["quieter", { vrsta: "glasnost", dejanje: "znizaj" }],
    ["še eno stran dol", { vrsta: "tipke", tipke: "Next" }], ["one more page down", { vrsta: "tipke", tipke: "Next" }], ["še eno stran gor", { vrsta: "tipke", tipke: "Prior" }], ["one more page up", { vrsta: "tipke", tipke: "Prior" }],
  ];
  it("cel stavek je ukaz", () => {
    for (const [stavek, u] of FRAZE) assert.deepEqual(ukazi.lokalniUkazIzBesedila(mapa(), stavek), u, stavek);
  });

  it("vprasanje, urnik in fraza sredi stavka niso ukaz", () => {
    for (const [stavek] of FRAZE) for (const s of [`${stavek.replace(/[.!]$/, "")} vsak dan ob 7h`, `zakaj je ${stavek}`]) assert.equal(ukazi.lokalniUkazIzBesedila(mapa(), s), null, s);
    for (const s of ["glasneje?", "Tišje?", "osveži stran?", "louder?"]) assert.equal(ukazi.lokalniUkazIzBesedila(mapa(), s), null, s);
  });

  it("ukazna vrstica je lastnikov vnos: pogovorne oblike pozna, klika po imenu brez »da« ne izvede", async () => {
    const dir = mapa(), l = namizje({ drevo: [gumb("7", "Shrani")] }), napake: string[] = [];
    const koda = (ukaz: string) => ukazi.ukaznaVrstica(ukaz.split(" "), { dir, odv: l.odv, izpis: () => undefined, napake: (s) => void napake.push(s) });
    assert.deepEqual([await koda("odpri youtube"), l.zagoni], [0, [["xdg-open", "https://www.youtube.com/"]]]);
    assert.notEqual(await koda("glasneje"), 2);
    napake.length = 0;
    assert.equal(await koda("klikni shrani"), 1);
    assert.match(napake.join(), /»da«/);
    assert.deepEqual(l.dejanja, []);
  });

  it("ime iz prototipa predmeta ni tipka", () => {
    for (const s of ["pritisni constructor", "press toString", "pritisni ctrl+constructor", "press constructor+a", "pritisni valueOf"]) assert.equal(razberiLokalniUkaz(s), null, s);
    assert.deepEqual(razberiLokalniUkaz("pritisni ctrl+shift+t"), { vrsta: "tipke", tipke: "ctrl+shift+t" });
  });

  // glas-tok.server.ts razbira delni prepis ob vsakem premoru: »Tisje … mora biti glasba« se ne sme izvesti pred koncem stavka
  it("golo ime, »tišje« in znano stran razbere samo pogovor, ne hitra glasovna pot, MCP ali postopek", () => {
    for (const s of ["tišje", "glasneje", "klikni Shrani", "pritisni Shrani", "odpri youtube", "odpri stran youtube"]) assert.equal(razberiLokalniUkaz(s), null, s);
  });
});

/* ------------------------------------------------------------------ navadni stavki */

it("navadni stavki iz pogovora se ne sprozijo", async () => {
  const stavki = [
    "kje je Ljubljana", "odpri temo o počitnicah", "govori glasneje", "bodi tišje", "zakaj je oglas glasneje od filma", "malo tišje bi bilo lepo", "odpri predloge", "odpri predloge za darilo",
    "odpri javno razpravo", "odpri domov", "open home", "odpri youtube in poišči recept za potico", "kako odprem youtube", "odpri wikipedijo o Ljubljani", "zemljevid Ljubljane", "odpri zemljevid Ljubljane",
    "odpri glasbo za sprostitev", "predvajaj glasbo", "odpri mapo z računi", "odpri mapo projekta", "klikni tukaj", "klikni na to", "click here", "press it again", "pritisni na plin", "press release", "klikni Shrani in zapri",
    "pritisni Shrani, ko končaš", "osveži", "osveži mi spomin", "osveži stran v zvezku", "še eno stran", "napiši še eno stran", "prevedi še eno stran dol", "one more page", "preklopi na angleščino", "Shrani", "youtube",
    "google", "ali je wikipedija zanesljiva", "odpri constructor", "- [ ] kupi mleko",
  ];
  assert.ok(stavki.length >= 25);
  const l = namizje({ drevo: [gumb("7", "Shrani"), gumb("8", "Tukaj"), gumb("9", "To"), gumb("10", "Here")] });
  for (const s of stavki) assert.equal(await reci(mapa(), l, s), null, s);
  assert.deepEqual([l.zagoni, l.dejanja], [[], []]);
});

/* ------------------------------------------------------------------ 5 */

describe("5: mikrofon ob napaki oblaka", () => {
  const ZVOK = "A".repeat(400), KLJUC = "izmisljen-kljuc-preizkusa-000001";
  const lokalni: OdvisnostiRsdo = { izvajalec: async () => ({ koda: 0, izhod: "" }), streznik: { pripravljen: () => true, prepisi: async () => "odpri pošto" } };
  const brezLokalnega: OdvisnostiRsdo = { izvajalec: async () => ({ koda: 1, izhod: "" }), streznik: { pripravljen: () => false, prepisi: async () => null }, prostiRamMB: () => 64 };
  const zavrni = (status: number) => async () => new Response("{}", { status });
  /** Napaka oblaka in sporocilo, ki ga lastnik ob njej ze dobi (gemini, vertex, openai). */
  const NAPAKE: Array<[string, () => Promise<Response>, RegExp[]]> = [
    ["izpad omrezja", async () => { throw new TypeError("fetch failed"); }, Array(3).fill(/^fetch failed$/)],
    ["zakasnitev", async () => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); }, Array(3).fill(/^The operation was aborted due to timeout$/)],
    ["429", zavrni(429), [/^Gemini: porabljena kvota ključa/, /^Ponudnik je zavrnil klic \(429\)\.$/, /^Ponudnik je zavrnil prepis \(429\)\.$/]],
    ["503", zavrni(503), [/^Ponudnik je zavrnil klic \(503\)\.$/, /^Ponudnik je zavrnil klic \(503\)\.$/, /^Ponudnik je zavrnil prepis \(503\)\.$/]],
  ];
  const MOZGANI = {
    gemini: { provider: "gemini", model: "gemini-3-pro", key: `AIza${KLJUC}` },
    vertex: { provider: "vertex", model: "gemini-3-flash-preview", project: "izmisljen-projekt" },
    openai: { provider: "openai", model: "gpt-5-nano", key: `sk-${KLJUC}` },
  } as const;
  afterEach(async () => {
    const adc = await import("./adc.server.ts");
    adc.nastaviPridobitevZaPreizkus(null);
    adc.pozabiZeton();
  });

  /** Lastnik z danim ponudnikom; prepis pove tudi, kolikokrat je bil vprasan oblak. */
  async function mikrofon(ponudnik: keyof typeof MOZGANI) {
    const [{ setupOwner }, { saveBrain }, { prepisiZvok }, adc] = await Promise.all([import("./auth.server.ts"), import("./keys.server.ts"), import("./glas-pogovor.server.ts"), import("./adc.server.ts")]);
    const dir = mapa(), token = await setupOwner("geslo-test-1234", dir);
    process.env.LINA_DATA = dir;
    adc.nastaviPridobitevZaPreizkus(async () => ({ token: "izmisljen-zeton", pretece: Date.now() + 3_600_000 }));
    await saveBrain(MOZGANI[ponudnik], token, dir);
    const prepis = async (rsdo: OdvisnostiRsdo, napaka: () => Promise<Response>) => {
      let klicev = 0;
      globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
        if (init?.method === "HEAD") throw new Error("ogrevanje povezave");
        klicev += 1;
        return napaka();
      }) as typeof fetch;
      const r = await prepisiZvok(ZVOK, "audio/webm", token, dir, rsdo, { jezik: "sl" });
      return { klicev, izid: r.ok ? [r.besedilo, r.pot] : r.sporocilo, oblak: r.ok ? r.oblak : undefined };
    };
    return { dir, prepis };
  }

  for (const [st, ponudnik] of (["gemini", "vertex", "openai"] as const).entries()) {
    it(`${ponudnik}: ob vsaki napaki prepise racunalnik sam in pove, zakaj oblak ni`, async () => {
      const m = await mikrofon(ponudnik);
      for (const [ime, napaka, sporocila] of NAPAKE) {
        const { oblak, ...p } = await m.prepis(lokalni, napaka);
        assert.deepEqual(p, { klicev: 1, izid: ["odpri pošto", "rsdo-brez-oblaka"] }, ime);
        assert.match(oblak ?? "", sporocila[st]!, ime);
      }
    });

    it(`${ponudnik}: razlog, ki ga lastnik vidi, ne nosi kljuca ali zetona`, async () => {
      const m = await mikrofon(ponudnik), b = MOZGANI[ponudnik], skrivnost = "key" in b ? b.key : "izmisljen-zeton";
      const { oblak } = await m.prepis(lokalni, async () => { throw new Error(`povezava s ${skrivnost} ni uspela`); });
      assert.match(oblak ?? "", /ni uspela/);
      assert.ok(!oblak!.includes(skrivnost), oblak);
    });

    it(`${ponudnik}: brez lokalnega prepisa ostane sporocilo oblaka; ob zasebnem pravilu glas ne gre nikamor`, async () => {
      const m = await mikrofon(ponudnik);
      for (const [, napaka, sporocila] of NAPAKE) assert.match(String((await m.prepis(brezLokalnega, napaka)).izid), sporocila[st]!);
      await writeJson(m.dir, "izbira-mozganov.json", { samodejno: true, zasebnoLokalno: true, prvi: {} });
      const z = await m.prepis(lokalni, zavrni(503));
      assert.equal(z.klicev, 0);
      assert.match(String(z.izid), /zaseb/i);
    });
  }
});

it("obvestilo ob prepisu: cakajoca potrditev, sicer razlog oblaka; brez razloga ga ni", async () => {
  const [{ obvestiloPrepisa }, { en2, sl2 }] = await Promise.all([import("../../components/lina2/zanka-poslusanja.ts"), import("../../components/lina2/besedila.ts")]);
  assert.deepEqual([obvestiloPrepisa("poslji", "429"), obvestiloPrepisa("polje", "429"), obvestiloPrepisa("polje_potrditev", "429"), obvestiloPrepisa("polje_potrditev"), obvestiloPrepisa("poslji")],
    ["mikPrepisRacunalnik", "mikPrepisRacunalnik", "mikZankaCakaPotrditev", "mikZankaCakaPotrditev", null]);
  for (const b of [sl2, en2]) assert.match(b.mikPrepisRacunalnik, /\{razlog\}$/);
});

/* ------------------------------------------------------------------ 6 */

describe("6: »Odprla sem« sele, ko je okno res vidno", () => {
  const PRIMERI: Array<[string, [string, string], [string, string]]> = [
    ["odpri kalkulator", ["Odprla sem kalkulator.", "Zagnala sem kalkulator, novega okna pa še ne vidim."], ["I opened the calculator.", "I started the calculator, but I do not see a new window yet."]],
    ["odpri prenose", ["Odprla sem mapo prenosi.", "Odpiram mapo prenosi, novega okna pa še ne vidim."], ["I opened the Downloads folder.", "I am opening the Downloads folder, but I do not see a new window yet."]],
    ["odpri example.com", ["Odprla sem example.com v brskalniku.", "Odpiram example.com v brskalniku (morda v novem zavihku), novega okna pa še ne vidim."], ["I opened example.com in the browser.", "I am opening example.com in the browser (maybe in a new tab), but I do not see a new window yet."]],
    ["odpri slikar", ["Odprla sem Slikar.", "Zagnala sem Slikar, novega okna pa še ne vidim."], ["I opened Slikar.", "I started Slikar, but I do not see a new window yet."]],
  ];
  const programi: Program[] = [{ id: "slikar", ime: "Slikar" }];

  it("lastnikov zaslon, sl in en: novo okno v ospredju = odprla; brez njega pove, da ga se ne vidi", async () => {
    for (const [stavek, sl, en] of PRIMERI) {
      const dir = mapa(), odgovora = async () => [await reci(dir, namizje({ zagon: "/bin/true", programi, aktivna: [LINA, "400"] }), stavek), await reci(dir, namizje({ zagon: "/bin/true", programi }), stavek)];
      assert.deepEqual(await odgovora(), sl, stavek);
      await anglesko(dir);
      assert.deepEqual(await odgovora(), en, stavek);
    }
  });

  it("znak okna je njegova oznaka, tudi v ozadju; nov naslov starega okna in prazen seznam oken na zacetku nista", async () => {
    const primeri: Array<[string, Namizje, boolean]> = [
      ["brskalnik v ospredju dobi nov naslov", { naslovi: ["Novice", "Primer"] }, false],
      ["zamenja se skladba", { naslovi: ["Balada - Predvajalnik", "Koračnica - Predvajalnik"] }, false],
      ["naslov dobi oznako", { naslovi: ["Pošta", "● Pošta"] }, false],
      ["drugo okno pride v ospredje", { aktivna: [LINA, "300"] }, true],
      ["novo okno v ozadju", { skladi: [["0xc8", "0x64"], ["0x190", "0xc8", "0x64"]] }, true],
      ["okno se je samo zaprlo", { skladi: [["0xc8", "0x64"], ["0x64"]] }, false],
      ["seznama na zacetku ni bilo", { skladi: [null, ["0xc8", "0x64"]] }, false],
      ["aktivnega okna za hip ni", { aktivna: [LINA, ""] }, false],
      ["v naslovu se spremeni samo stevec", { naslovi: ["Pošta", "(1) Pošta", "(2) Pošta"] }, false],
      ["v naslovu tece cas predvajanja", { naslovi: ["Film 0:01", "Film 0:02", "Film 0:03"] }, false],
      ["aktivno okno je znano sele po zagonu, seznam oken je isti", { aktivna: ["", LINA] }, false],
      ["prej ni bilo nobenega okna", { aktivna: ["", "400"], skladi: [[]] }, true],
    ];
    for (const [ime, o, odprto] of primeri) assert.equal(await reci(mapa(), namizje({ zagon: "/bin/true", ...o }), "odpri example.com"), PRIMERI[2]![1][odprto ? 0 : 1], ime);
    const pocasi = namizje({ zagon: "/bin/true", aktivna: [LINA, LINA, "400"] });
    pocasi.odv.rokOkna = undefined;
    assert.equal(await reci(mapa(), pocasi, "odpri example.com"), PRIMERI[2]![1][0], "okno se pokaze sele pri drugem branju, v privzetem roku");
    const dolgRok = namizje({ zagon: "/bin/true" }), zacetek = performance.now();
    dolgRok.odv.rokOkna = 60_000;
    assert.equal(await reci(mapa(), dolgRok, "odpri example.com"), PRIMERI[2]![1][1]);
    assert.ok(performance.now() - zacetek < 10_000, "rok, ki velja Lininemu zaslonu, na lastnikovem ne zadrzi odgovora");
  });

  it("brez xdotool in xprop odgovori takoj, ker cakanje ne bi povedalo nicesar; eden od njiju okno se vidi", async () => {
    const brez = async (manjka: string[], o: Namizje) => {
      const l = namizje({ zagon: "/bin/true", ...o }), najdi = l.odv.najdi!, zacetek = performance.now();
      l.odv.rokOkna = undefined;
      l.odv.najdi = (ime) => (manjka.includes(ime) ? null : najdi(ime));
      return [await reci(mapa(), l, "odpri example.com"), performance.now() - zacetek < 1_500];
    };
    const [odprla, odpiram] = PRIMERI[2]![1];
    assert.deepEqual(await brez(["xdotool", "xprop"], {}), [odpiram, true]);
    assert.equal((await brez(["xprop"], { aktivna: [LINA, "400"] }))[0], odprla);
    assert.equal((await brez(["xdotool"], { skladi: [["0xc8", "0x64"], ["0x190", "0xc8", "0x64"]] }))[0], odprla);
    assert.equal((await brez(["xdotool"], { skladi: [[], ["0x190"]] }))[0], odprla, "prvo okno po praznem seznamu");
    assert.equal((await brez(["xdotool"], { skladi: [null, ["0x190"]] }))[0], odpiram, "neprebran seznam ni prazen seznam");
  });

  it("program se ne zazene: napaka, tudi ce se medtem pokaze novo okno", async () => {
    for (const [stavek] of PRIMERI) assert.match((await reci(mapa(), namizje({ zagon: path.join(KOREN, "ni-programa"), programi, aktivna: [LINA, "400"] }), stavek)) ?? "", /^NAPAKA/, stavek);
  });

  it("Linin zaslon: besedilo pove kraj, kot doslej", async () => {
    const { ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
    const { kontekstUpravljanja } = await import("./upravljanje-zaslona.server.ts");
    const dir = mapa(), lazno: Parameters<typeof vklopiZaslon>[2] = {
      zaseden: () => false, najdi: (i) => `/usr/bin/${i}`, xauth: async () => undefined, pripravljen: async () => true, vodilo: async () => ({ pid: 4243, naslov: "unix:path=/linino/bus", run: "/linino/run", ustavi: () => undefined }),
      zazeni: () => ({ pid: 4242, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), okolje: { HOME: DOM, PATH: "/usr/bin" },
    };
    assert.equal((await vklopiZaslon(dir, "ozadje", lazno)).ok, true);
    try {
      const k = kontekstUpravljanja(dir, namizje().odv), izid = async (brez?: true) => { const i = await ukazi.izidOdpiranja(k, brez, ["Odprla sem X", "Zagnala sem X"], ["I opened X", "I started X"]); return i.ok && i.rezultat; };
      assert.deepEqual([await izid(), await izid(true)], ["Odprla sem X na Lininem zaslonu.", "Zagnala sem X na Lininem zaslonu, okna pa še ni."]);
      await anglesko(dir);
      assert.deepEqual([await izid(), await izid(true)], ["I opened X on Lina's screen.", "I started X on Lina's screen, but there is no window yet."]);
    } finally {
      ustaviZaslon();
    }
  });
});
