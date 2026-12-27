/**
 * Izvedba lokalnih ukazov (lokalni-ukazi.server.ts) z laznim xdotool: ista vrata kot orodja modela, nikoli okno Line ali zasebno okno,
 * tipke samo, ko je ciljno okno res v ospredju.
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { writeJson } from "./store.server.ts";
import type { IzvajalecZaslona } from "./zaslon-naprave.server.ts";
import { brezModela, izvediLokalniUkaz, lokalniUkazIzBesedila, ukaznaVrstica, zapisUkaza, zavrziCakajociKlik, type OdvisnostiLokalnih } from "./lokalni-ukazi.server.ts";
import { razberiLokalniUkaz as razberiLokalniUkazIzStreznika } from "./lokalni-ukazi.ts";

process.env.PORT = "8080"; // kot v Lininem strezniku: brez znanih vrat se program na Lininem zaslonu ne zazene
const mape: string[] = [];
after(async () => { for (const m of mape) await rm(m, { recursive: true, force: true }); });

async function koren(): Promise<string> {
  const dom = await mkdtemp(path.join(tmpdir(), "lina-lok-"));
  mape.push(dom);
  const r = path.join(dom, ".local", "share", "lina");
  await mkdir(r, { recursive: true });
  return r;
}

type Okno = { xid: string; razred: string; naslov: string; pid: number };
const LINA: Okno = { xid: "100", razred: "Lina", naslov: "Lina", pid: 10 };
const UREJ: Okno = { xid: "200", razred: "Xed", naslov: "zapiski.txt", pid: 20 };
const POSTA: Okno = { xid: "300", razred: "Thunderbird", naslov: "Prejeto - Thunderbird", pid: 30 };

// podKazalcem: okno pod kazalcem (zaporedje = vsako branje naslednje, zadnje ostane); poPremiku: okno pod kazalcem po mousemove;
// fokusObNaslovu: okno, ki prevzame fokus, ko Lina bere naslov (getwindowname)
function lazno(o: { okna?: Okno[]; aktivno?: string; poAktivaciji?: string; podKazalcem?: string | string[]; poPremiku?: string; fokusObNaslovu?: string; sklad?: string[]; zaklenjen?: boolean; brezXdotool?: boolean; okolje?: NodeJS.ProcessEnv; poAktivacijiNaslov?: string; xdgPot?: string; drevo?: unknown[]; naslovi?: Record<string, string[]>; brez?: string[]; obZagonu?: Record<string, (okna: Okno[]) => void>; zagon?: string; geometrija?: Record<string, number[]>; poTipkahKazalec?: { x: number; y: number }; skrita?: string[]; brezKazalca?: boolean; obVpisu?: (n: number) => string | void | Promise<string | void> } = {}) {
  const okna = (o.okna ?? [LINA, UREJ]).map((w) => ({ ...w }));
  const klici: string[][] = [];
  const zagoni: string[][] = [];
  const pomocnik: Array<{ ukaz: string; arg: Record<string, unknown> }> = [];
  let aktivno = o.aktivno ?? LINA.xid;
  const pod = [o.podKazalcem ?? LINA.xid].flat();
  let kazalec = { x: 500, y: 400 };
  const vhodi: string[] = [];
  const izvedi: IzvajalecZaslona = async (program, args, opc) => {
    const ime = path.basename(program);
    klici.push([ime, ...args]);
    if (opc?.vhod !== undefined) vhodi.push(opc.vhod);
    const ok = (s: string) => ({ stdout: Buffer.from(s), stderr: Buffer.alloc(0) });
    const okno = (id?: string) => okna.find((w) => w.xid === id);
    o.obZagonu?.[ime]?.(okna);
    if (ime === "loginctl") return ok(o.zaklenjen ? "yes\n" : "no\n");
    if (ime === "bwrap" && !o.brez?.includes("bwrap")) return ok("");
    if (ime === "xdg-user-dir") return ok(`${o.xdgPot ?? `${(o.okolje ?? {}).HOME ?? "/home/x"}/Prenosi`}\n`);
    if (ime === "xdotool") {
      const [u] = args;
      if (u === "getactivewindow") return ok(`${aktivno}\n`);
      if (u === "windowactivate") { aktivno = o.poAktivaciji ?? args[2]!; if (o.poAktivacijiNaslov) okno(aktivno)!.naslov = o.poAktivacijiNaslov; return ok(""); }
      if (u === "getwindowname" && o.fokusObNaslovu) aktivno = o.fokusObNaslovu;
      // naslovi: zaporedje naslovov okna (vsako branje naslednji, zadnji ostane), npr. zavihek, ki postane zaseben
      if (u === "getwindowname" && o.naslovi?.[args[1]!]?.length) { const n = o.naslovi[args[1]!]!; return ok(n.length > 1 ? n.shift()! : n[0]!); }
      if (u === "getwindowname") return okno(args[1]) ? ok(okno(args[1])!.naslov) : Promise.reject(new Error("BadWindow"));
      if (u === "getwindowpid") return okno(args[1]) ? ok(String(okno(args[1])!.pid)) : Promise.reject(new Error("BadWindow"));
      if (u === "getmouselocation" && o.brezKazalca) return Promise.reject(new Error("ni kazalca"));
      if (u === "getmouselocation") return ok(`X=${kazalec.x}\nY=${kazalec.y}\nSCREEN=0\nWINDOW=${pod.length > 1 ? pod.shift() : pod[0]}\n`);
      if (u === "mousemove") {
        const [x, y] = args.filter((a) => /^\d+$/.test(a)).map(Number);
        kazalec = { x: x!, y: y! };
        pod.splice(0, pod.length, o.poPremiku ?? UREJ.xid);
        return ok("");
      }
      // poTipkahKazalec: lastnik premakne misko takoj po tipkah (prevzem nadzora med koraki postopka)
      if (u === "key" && o.poTipkahKazalec) kazalec = o.poTipkahKazalec;
      // obVpisu: po n-tem kosu besedila; vrnjeno okno prevzame fokus
      if (u === "type" && o.obVpisu) aktivno = (await o.obVpisu(vhodi.length)) ?? aktivno;
      if (["click", "key", "type"].includes(u!)) return ok("");
      throw new Error(`neznan xdotool ${args.join(" ")}`);
    }
    if (ime === "xprop") {
      if (args[0] === "-root") return ok(`_NET_CLIENT_LIST_STACKING(WINDOW): window id # ${(o.sklad ?? ["0xc8", "0x64"]).join(", ")}\n`);
      if (args[2] === "_NET_WM_STATE") return ok(`_NET_WM_STATE(ATOM) = ${o.skrita?.includes(args[1]!) ? "_NET_WM_STATE_HIDDEN" : ""}\n`);
      const w = okno(args[1]);
      return w ? ok(`WM_CLASS(STRING) = "${w.razred.toLowerCase()}", "${w.razred}"\n`) : Promise.reject(new Error("BadWindow"));
    }
    if (ime === "python3") {
      const ukaz = args[2]!;
      const arg = JSON.parse(args[3]!) as Record<string, unknown>;
      if (ukaz === "pidi") return ok(JSON.stringify({ ok: true, pidi: (arg.okna as number[]).map((x) => okno(String(x))?.pid ?? 0) })); // Linin zaslon
      pomocnik.push({ ukaz, arg });
      if (ukaz === "okno") return ok(JSON.stringify({ ok: true, bus: ":1.42", okno: "12", pid: arg.pid }));
      if (ukaz === "drevo") return ok(JSON.stringify({ ok: true, vozlisca: o.drevo ?? DREVO, prekinjeno: null }));
      if (ukaz === "dejanje") return ok(JSON.stringify({ ok: true, dejanje: "press", element: arg }));
      if (ukaz === "oznake") return ok(JSON.stringify({ ok: true, pid: 777 }));
      return ok(JSON.stringify({ ok: false, koda: "argumenti", napaka: "?" }));
    }
    if (ime === "import") return { stdout: PNG, stderr: Buffer.alloc(0) };
    if (ime === "ffmpeg") { await writeFile(args.at(-1)!, "webm"); return ok(""); }
    if (ime === "xwininfo") {
      // okno Line je privzeto desno od ostalih (ne prekriva jih); geometrija: x, y, sirina, visina
      const [gx, gy, gw, gh] = o.geometrija?.[args[1]!] ?? (args[1] === LINA.xid ? [800, 0, 300, 300] : [100, 100, 600, 400]);
      return ok(`  Absolute upper-left X:  ${gx}\n  Absolute upper-left Y:  ${gy}\n  Width: ${gw}\n  Height: ${gh}\n`);
    }
    throw new Error(`neznan program ${program}`);
  };
  const odv: OdvisnostiLokalnih = {
    izvedi,
    najdi: (ime) => ((ime === "xdotool" && o.brezXdotool) || o.brez?.includes(ime) ? null : `/usr/bin/${ime}`),
    okolje: o.okolje ?? { DISPLAY: ":168", HOME: "/home/x", PATH: "/usr/bin" },
    windows: false,
    zazeni: async (p, a) => { zagoni.push([path.basename(p), ...a]); return true; },
    zagonProcesa: async () => o.zagon ?? "123456",
    skripta: "/lazno/lina-atspi.py",
    odlozisce: async (p, a, png) => { odlozisce.push({ args: [path.basename(p), ...a], png }); return true; },
    ubij: (pid) => { ubiti.push(pid); },
    pocakaj: async () => undefined,
  };
  const odlozisce: Array<{ args: string[]; png: Buffer }> = [];
  const ubiti: number[] = [];
  const xd = () => klici.filter((k) => k[0] === "xdotool").map((k) => k.slice(1).join(" "));
  return { odv, klici, zagoni, xd, pomocnik, vhodi, odlozisce, ubiti };
}

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("lazno")]);

// okno je na (100,100) velikosti 600x400 (xwininfo v laznem)
const DREVO = [
  { id: "1", vloga: "frame", globina: 0, ime: "zapiski.txt", obseg: [100, 100, 600, 400] },
  { id: "7", vloga: "push button", globina: 2, ime: "Shrani", obseg: [310, 194, 180, 64], dejanja: ["press"] },
  { id: "8", vloga: "push button", globina: 2, ime: "Zapri okno", obseg: [500, 194, 100, 64], dejanja: ["click"] },
  { id: "9", vloga: "geslo", globina: 2, ime: "Geslo", obseg: [120, 300, 300, 40], dejanja: ["activate"] },
  { id: "10", vloga: "label", globina: 2, ime: "Napis", obseg: [120, 260, 100, 20] },
  { id: "11", vloga: "push button", globina: 2, ime: "Skrito", obseg: [900, 900, 50, 20], dejanja: ["press"] },
];

describe("stevilke, klikni N, pokazi na (OpenSky)", () => {
  it("stevilke: samo elementi s klikom, brez gesel; klikni 2 vprasa, »da« klikne prek dejanja dostopnosti", async () => {
    const r = await koren();
    const l = lazno();
    const s = await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    assert.equal(s.ok, true, JSON.stringify(s));
    assert.ok(s.ok && s.izVirov === true, "imena elementov so podatek tujega okna");
    const besedilo = s.ok ? s.rezultat : "";
    assert.match(besedilo, /1\. \[push button\] Shrani/);
    assert.match(besedilo, /2\. \[push button\] Zapri okno/);
    assert.ok(!/Geslo|Napis/.test(besedilo), besedilo);
    const v = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 2")!, l.odv);
    assert.match(v.ok ? v.rezultat : "", /Kliknem 2: \[push button\] »Zapri okno«\?/);
    assert.ok(!l.pomocnik.some((p) => p.ukaz === "dejanje"), "brez »da« ni klika");
    const da = lokalniUkazIzBesedila(r, "da", v.ok ? v.rezultat : "")!;
    assert.equal(da.vrsta, "potrdi_klik");
    const k = await izvediLokalniUkaz(r, da, l.odv);
    assert.equal(k.ok, true, JSON.stringify(k));
    const d = l.pomocnik.filter((p) => p.ukaz === "dejanje");
    assert.equal(d.length, 1);
    assert.equal(d[0]!.arg.id, "8");
    assert.equal(d[0]!.arg.vrsta, "klik");
    // vsako branje drevesa nosi vezavo dovoljenega okna (pomocnik brez nje ne odgovori)
    for (const p of l.pomocnik.filter((x) => x.ukaz === "drevo")) assert.deepEqual([typeof p.arg.pid, p.arg.bus, p.arg.okno], ["number", ":1.42", "12"]);
  });

  it("0.2.64 (8): »pokaži številke« izpusti onemogocene elemente", async () => {
    const r = await koren();
    const l = lazno({ drevo: DREVO.map((e) => (e.ime === "Shrani" ? { ...e, stanje: ["onemogoceno"] } : e)) });
    const s = await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    assert.match(s.ok ? s.rezultat : "", /1\. \[push button\] Zapri okno/);
    assert.doesNotMatch(s.ok ? s.rezultat : "", /Shrani/);
  });

  it("»da« po drugem sporocilu ali brez vprasanja ni potrditev", async () => {
    const r = await koren();
    const l = lazno();
    assert.equal(lokalniUkazIzBesedila(r, "da"), null);
    await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    const v = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 1")!, l.odv);
    const vpr = v.ok ? v.rezultat : "";
    assert.equal(lokalniUkazIzBesedila(r, "kaj je to", vpr), null);
    assert.equal(lokalniUkazIzBesedila(r, "da", vpr)?.vrsta, "sporocilo", "vmesno sporocilo zavrze cakajoci klik: Lina pove, da vprasanje ne caka vec");
    assert.ok(!l.pomocnik.some((p) => p.ukaz === "dejanje"));
  });

  it("»da« potrdi klik samo, ce je zadnje Linino sporocilo vprasanje »Kliknem N?« (ne izid naloge vmes)", async () => {
    const r = await koren();
    const l = lazno();
    await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 1")!, l.odv);
    assert.equal(lokalniUkazIzBesedila(r, "da", "Naloga »izdaja« je končana. Potrdim izdajo?"), null);
    assert.equal(lokalniUkazIzBesedila(r, "da"), null, "brez zadnjega Lininega sporocila ni potrditve");
    assert.ok(!l.pomocnik.some((p) => p.ukaz === "dejanje"));
  });

  it("pokazi na: vec elementov vsebuje iskano = brez premika, nasteje zadetke", async () => {
    const r = await koren();
    const l = lazno();
    const p = await izvediLokalniUkaz(r, { vrsta: "pokazi", ime: "zap" }, l.odv);
    assert.equal(p.ok, false);
    assert.match(p.ok ? "" : p.napaka, /Več elementov.*zapiski\.txt.*Zapri okno/);
    assert.ok(!l.xd().some((a) => a.startsWith("mousemove")), l.xd().join(" | "));
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "pokazi", ime: "zapri" }, l.odv)).ok, true, "en sam zadetek velja");
  });

  it("klikni N brez seznama ali z neobstojeco stevilko: nic", async () => {
    const r = await koren();
    const l = lazno();
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "klikni_st", st: 1 }, l.odv)).ok, false);
    await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "klikni_st", st: 9 }, l.odv)).ok, false);
    assert.equal(lokalniUkazIzBesedila(r, "da"), null);
  });

  it("pokazi na: kazalec na sredino elementa; element zunaj okna ali neznan = brez premika", async () => {
    const r = await koren();
    const l = lazno();
    const p = await izvediLokalniUkaz(r, { vrsta: "pokazi", ime: "gumb shrani" }, l.odv);
    assert.equal(p.ok, true, JSON.stringify(p));
    assert.ok(l.xd().includes("mousemove 400 226"), l.xd().join(" | "));
    const z = lazno();
    const zunaj = await izvediLokalniUkaz(r, { vrsta: "pokazi", ime: "skrito" }, z.odv);
    assert.match(zunaj.ok ? "" : zunaj.napaka, /zunaj okna/);
    assert.equal(zunaj.izVirov, true, "tudi napaka z imenom tujega elementa je podatek");
    const ni = await izvediLokalniUkaz(r, { vrsta: "pokazi", ime: "neobstojece" }, z.odv);
    assert.match(ni.ok ? "" : ni.napaka, /v oknu pod Lino ni/);
    assert.ok(!z.xd().some((a) => a.startsWith("mousemove")));
  });

  it("0.2.51 pokazi na: okvir iz meja AT-SPI kontrolnika in oznaka »Klikni: ime« za 10 s; brez klika in brez dejanja", async () => {
    const r = await koren();
    const l = lazno();
    const p = await izvediLokalniUkaz(r, { vrsta: "pokazi", ime: "gumb shrani" }, l.odv);
    assert.equal(p.ok, true, JSON.stringify(p));
    const o = l.pomocnik.find((x) => x.ukaz === "oznake");
    assert.ok(o, "okvir na zaslonu prek pomocnika oznake");
    assert.deepEqual(o.arg.okvir, { x: 310, y: 194, w: 180, h: 64 }, "okvir = meje kontrolnika iz drevesa");
    assert.equal(o.arg.sekund, 10);
    assert.deepEqual(o.arg.oznake, [{ x: 310, y: 160, besedilo: "Klikni: Shrani" }], "oznaka nad okvirjem");
    assert.ok(!l.xd().some((a) => /^click\b/.test(a)), l.xd().join(" | "));
    assert.ok(!l.pomocnik.some((x) => x.ukaz === "dejanje"));
    assert.match(p.ok ? p.rezultat : "", /Esc/);
  });

  it("0.2.51 pokazi na: okvir se obreze na vezano okno; oznaka pod okvirjem, ce nad njim ni prostora", async () => {
    const r = await koren();
    const l = lazno({ drevo: [{ id: "7", vloga: "push button", globina: 1, ime: "Meni", obseg: [90, 105, 60, 30], dejanja: ["press"] }] });
    const p = await izvediLokalniUkaz(r, { vrsta: "pokazi", ime: "meni" }, l.odv);
    assert.equal(p.ok, true, JSON.stringify(p));
    const o = l.pomocnik.find((x) => x.ukaz === "oznake")!;
    assert.deepEqual(o.arg.okvir, { x: 100, y: 105, w: 50, h: 30 });
    assert.deepEqual(o.arg.oznake, [{ x: 100, y: 145, besedilo: "Klikni: Meni" }]);
  });

  it("0.2.51 pokazi na: brez prikaza okvirja (ni GTK) kazalec vseeno pokaze, odgovor pove zakaj okvirja ni", async () => {
    const r = await koren();
    const l = lazno();
    const izvedi = l.odv.izvedi!;
    l.odv.izvedi = async (p, a, m) => (a[2] === "oznake" ? { stdout: Buffer.from(JSON.stringify({ ok: false, koda: "ni_gtk", napaka: "GTK" })), stderr: Buffer.alloc(0) } : izvedi(p, a, m));
    const p = await izvediLokalniUkaz(r, { vrsta: "pokazi", ime: "shrani" }, l.odv);
    assert.equal(p.ok, true, JSON.stringify(p));
    assert.match(p.ok ? p.rezultat : "", /Okvirja na zaslonu ni/);
  });

  it("zasebno okno pod Lino: brez drevesa in brez vezave", async () => {
    const r = await koren();
    const l = lazno({ okna: [LINA, POSTA], sklad: ["0x12c", "0x64"] });
    const z = await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    assert.match(z.ok ? "" : z.napaka, /[Zz]asebn/);
    assert.equal(l.pomocnik.length, 0);
  });

  it("okno se med seznamom in »da« zamenja: Lina ne klikne", async () => {
    const r = await koren();
    const a = lazno();
    await izvediLokalniUkaz(r, { vrsta: "stevilke" }, a.odv);
    const v = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 1")!, a.odv);
    // lastnik preklopi na drugo okno iste aplikacije (enaki gumbi) - »pokaži na« ga veze
    const DRUGO = { xid: "400", razred: "Xed", naslov: "drugo.txt", pid: 40 };
    const b = lazno({ okna: [LINA, DRUGO], sklad: ["0x190", "0x64"] });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "pokazi", ime: "shrani" }, b.odv)).ok, true);
    const da = lokalniUkazIzBesedila(r, "da", v.ok ? v.rezultat : "");
    assert.equal(da?.vrsta, "potrdi_klik");
    const k = await izvediLokalniUkaz(r, da!, b.odv);
    assert.match(k.ok ? "" : k.napaka, /zamenjalo/);
    assert.ok(!b.pomocnik.some((p) => p.ukaz === "dejanje") && !a.pomocnik.some((p) => p.ukaz === "dejanje"));
  });

  it("»da« po 60 s ali po sporocilu s priponko ni potrditev: Lina pove, da ni nic narejeno, po poteku vprasa znova", async () => {
    const r = await koren();
    const l = lazno();
    await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    const v = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 1")!, l.odv);
    const vpr = v.ok ? v.rezultat : "";
    zavrziCakajociKlik(r);
    const zavrzen = lokalniUkazIzBesedila(r, "da", vpr);
    assert.equal(zavrzen?.vrsta, "sporocilo");
    assert.match(zavrzen!.vrsta === "sporocilo" ? zavrzen!.besedilo : "", /ne čaka več; nič ni izvedeno/);
    await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 1")!, l.odv);
    const prej = Date.now;
    Date.now = () => prej() + 61_000;
    try {
      const potekel = lokalniUkazIzBesedila(r, "da", vpr);
      assert.equal(potekel?.vrsta, "sporocilo");
      const znova = potekel!.vrsta === "sporocilo" ? potekel!.besedilo : "";
      assert.ok(znova.startsWith("Vprašanje je poteklo") && znova.endsWith(vpr), znova);
      assert.equal(lokalniUkazIzBesedila(r, "da", znova)?.vrsta, "potrdi_klik", "ponovljeno vprasanje velja");
      assert.ok(!l.pomocnik.some((p) => p.ukaz === "dejanje"));
    } finally {
      Date.now = prej;
    }
  });
});

describe("izvediLokalniUkaz", () => {
  it("tipke: aktivira okno pod Lino, preveri ospredje, nato pritisne", async () => {
    const r = await koren();
    const l = lazno();
    const izid = await izvediLokalniUkaz(r, { vrsta: "tipke", tipke: "ctrl+t" }, l.odv);
    assert.equal(izid.ok, true, JSON.stringify(izid));
    const xd = l.xd();
    const akt = xd.indexOf("windowactivate --sync 200");
    const key = xd.indexOf("key --clearmodifiers ctrl+t");
    assert.ok(akt >= 0 && key > akt, xd.join(" | "));
    const med = xd.slice(akt + 1, key);
    assert.ok(med.includes("getwindowname 200"), "po aktivaciji znova prebere naslov okna");
    const vsi = l.klici.map((k) => k.join(" "));
    assert.equal(vsi[vsi.indexOf("xdotool key --clearmodifiers ctrl+t") - 1], "xdotool getactivewindow", "zadnji klic pred tipkami je preverba ospredja");
  });

  it("vpiši: besedilo (geslo) ni v argumentih xdotool (/proc/<pid>/cmdline), gre po standardnem vhodu", async () => {
    const r = await koren();
    const l = lazno();
    const izid = await izvediLokalniUkaz(r, { vrsta: "vpisi", besedilo: "SkrivnoGeslo123" }, l.odv);
    assert.equal(izid.ok, true, JSON.stringify(izid));
    assert.ok(!l.klici.some((k) => k.join(" ").includes("SkrivnoGeslo123")), JSON.stringify(l.klici));
    assert.ok(l.xd().includes("type --clearmodifiers --delay 12 --file -"), l.xd().join(" | "));
    assert.deepEqual(l.vhodi, ["SkrivnoGeslo123"]);
  });

  const DOLGO = `Skrivno besedilo ${"č👩‍💻x".repeat(20)} konec`;
  it("0.2.64 (10): dolg vpis gre po kosih, pred vsakim je zadnji klic preverba ospredja; grafemov ne razreze", async () => {
    const l = lazno();
    const izid = await izvediLokalniUkaz(await koren(), { vrsta: "vpisi", besedilo: DOLGO }, l.odv);
    assert.deepEqual(izid, { ok: true, rezultat: `Vpisala sem ${DOLGO.length} znakov v okno pod Lino.` });
    assert.ok(l.vhodi.length > 2);
    assert.equal(l.vhodi.join(""), DOLGO);
    for (const kos of l.vhodi) assert.ok([...new Intl.Segmenter("sl").segment(kos)].length <= 20 && !/^[\u200d\udc00-\udfff]/.test(kos), JSON.stringify(kos));
    const xd = l.xd();
    xd.forEach((u, i) => { if (u.startsWith("type ")) assert.equal(xd[i - 1], "getactivewindow"); });
  });

  it("0.2.64 (10): okno sredi vpisa izgubi fokus ali lastnik ustavi vse: ostalo se ne vpise, izid pove N od M brez besedila", async () => {
    for (const [razlog, obVpisu] of [
      [/ni bilo več v ospredju/, () => async (n: number) => (n === 1 ? POSTA.xid : undefined)],
      [/ustavil vse/, (r: string) => async (n: number) => { if (n === 1) await writeFile(path.join(r, "avtonomija.json"), "{pokvarjeno = ustavljeno"); }],
      [/ni uspelo \(xdotool\)/, () => async (n: number) => { if (n === 2) throw new Error("rok"); }],
    ] as const) {
      const r = await koren();
      const l = lazno({ okna: [LINA, UREJ, POSTA], obVpisu: obVpisu(r) });
      const izid = await izvediLokalniUkaz(r, { vrsta: "vpisi", besedilo: DOLGO }, l.odv);
      assert.equal(izid.ok, false);
      const n = izid.ok ? "" : izid.napaka;
      assert.match(n, razlog);
      assert.match(n, new RegExp(`Vpisala sem ${l.vhodi[0]!.length} od ${DOLGO.length} znakov`));
      assert.doesNotMatch(n, /Skrivno/);
      assert.equal(l.vhodi.length, /xdotool/.test(n) ? 2 : 1, n);
    }
  });

  it("tipke: fokus prevzame drugo okno med branjem naslova = nic se ne vpise", async () => {
    const r = await koren();
    const l = lazno({ okna: [LINA, UREJ, POSTA], fokusObNaslovu: POSTA.xid });
    const izid = await izvediLokalniUkaz(r, { vrsta: "vpisi", besedilo: "skrivnost" }, l.odv);
    assert.equal(izid.ok, false);
    assert.ok(!l.xd().some((a) => /^(key|type) /.test(a)), l.xd().join(" | "));
  });

  it("tipke: ce okno ni prislo v ospredje, Lina NE pritisne nicesar", async () => {
    const r = await koren();
    const l = lazno({ poAktivaciji: LINA.xid });
    const izid = await izvediLokalniUkaz(r, { vrsta: "vpisi", besedilo: "skrivnost" }, l.odv);
    assert.equal(izid.ok, false);
    assert.ok(!l.xd().some((a) => /^(key|type) /.test(a)), l.xd().join(" | "));
  });

  it("zasebno okno pod Lino: nic se ne tipka", async () => {
    const r = await koren();
    const l = lazno({ okna: [LINA, POSTA], sklad: ["0x12c", "0x64"] });
    const izid = await izvediLokalniUkaz(r, { vrsta: "vpisi", besedilo: "x" }, l.odv);
    assert.equal(izid.ok, false);
    assert.match(izid.ok ? "" : izid.napaka, /zasebno/);
    assert.ok(!l.xd().some((a) => /^(key|type|windowactivate) /.test(a)));
  });

  it("klik samo, ko je kazalec nad dovoljenim oknom (ne nad Lino)", async () => {
    const r = await koren();
    const nad = lazno();
    const n = await izvediLokalniUkaz(r, { vrsta: "klik", gumb: 1, krat: 1 }, nad.odv);
    assert.equal(n.ok, false);
    assert.ok(!nad.xd().some((a) => a.startsWith("click")));
    const dobro = lazno({ podKazalcem: UREJ.xid });
    const d = await izvediLokalniUkaz(r, { vrsta: "klik", gumb: 1, krat: 2 }, dobro.odv);
    assert.equal(d.ok, true, JSON.stringify(d));
    assert.ok(dobro.xd().includes("click --repeat 2 --delay 80 1"));
  });

  it("klik: okno pod kazalcem se zamenja tik pred klikom = brez klika", async () => {
    const r = await koren();
    const l = lazno({ okna: [LINA, UREJ, POSTA], podKazalcem: [UREJ.xid, POSTA.xid] });
    const izid = await izvediLokalniUkaz(r, { vrsta: "klik", gumb: 1, krat: 1 }, l.odv);
    assert.equal(izid.ok, false);
    assert.ok(!l.xd().some((a) => a.startsWith("click")), l.xd().join(" | "));
  });

  it("klik: isto okno tik pred klikom dobi zaseben naslov (zavihek) = brez klika", async () => {
    const r = await koren();
    const l = lazno({ okna: [LINA, UREJ, POSTA], podKazalcem: UREJ.xid, naslovi: { [UREJ.xid]: [UREJ.naslov, "Prejeto - Thunderbird"] } });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "klik", gumb: 1, krat: 1 }, l.odv)).ok, false);
    assert.ok(!l.xd().some((a) => a.startsWith("click")), l.xd().join(" | "));
  });

  it("drsenje: sredina okna pod Lino je pokrita (Lina, zasebno okno) = brez kolesca", async () => {
    const r = await koren();
    const l = lazno({ poPremiku: LINA.xid });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "drsi", dy: 600 }, l.odv)).ok, false);
    assert.ok(!l.xd().some((a) => a.startsWith("click")), l.xd().join(" | "));
  });

  it("drsenje: pod kazalcem nad dovoljenim oknom; nad Lino kazalec na sredino okna pod njo", async () => {
    const r = await koren();
    const a = lazno({ podKazalcem: UREJ.xid });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "drsi", dy: 600 }, a.odv)).ok, true);
    assert.ok(a.xd().includes("click --repeat 6 --delay 15 5"));
    assert.ok(!a.xd().some((x) => x.startsWith("mousemove")));
    const b = lazno();
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "drsi", dy: -200 }, b.odv)).ok, true);
    assert.ok(b.xd().includes("mousemove --sync 400 300"));
    assert.ok(b.xd().includes("click --repeat 2 --delay 15 4"));
  });

  it("vrata: izklopljeno upravljanje, dry-run in zaklenjen zaslon ne izvedejo nicesar", async () => {
    const r1 = await koren();
    await writeJson(r1, "upravljanje-zaslona.json", { vklopljen: false });
    const a = lazno({ podKazalcem: UREJ.xid });
    const i1 = await izvediLokalniUkaz(r1, { vrsta: "drsi", dy: 600 }, a.odv);
    assert.equal(i1.ok, false);
    const r2 = await koren();
    await writeJson(r2, "upravljanje-zaslona.json", { vklopljen: true, nacin: "dry-run" });
    const b = lazno({ podKazalcem: UREJ.xid });
    const i2 = await izvediLokalniUkaz(r2, { vrsta: "tipke", tipke: "ctrl+t" }, b.odv);
    assert.equal(i2.ok, true);
    assert.match(i2.ok ? i2.rezultat : "", /NI izvedeno/);
    const r3 = await koren();
    const c = lazno({ zaklenjen: true, podKazalcem: UREJ.xid });
    assert.equal((await izvediLokalniUkaz(r3, { vrsta: "klik", gumb: 1, krat: 1 }, c.odv)).ok, false);
    for (const l of [a, b, c]) assert.ok(!l.xd().some((x) => /^(click|key|type|mousemove|windowactivate) /.test(x)), l.xd().join(" | "));
  });

  it("dry-run: vpisano besedilo (geslo) ni v odgovoru, samo dolzina", async () => {
    const r = await koren();
    await writeJson(r, "upravljanje-zaslona.json", { vklopljen: true, nacin: "dry-run" });
    const l = lazno();
    const izid = await izvediLokalniUkaz(r, { vrsta: "vpisi", besedilo: "SkrivnoGeslo123" }, l.odv);
    assert.equal(izid.ok, true, JSON.stringify(izid));
    assert.ok(!JSON.stringify(izid).includes("SkrivnoGeslo123"), JSON.stringify(izid));
    assert.match(izid.ok ? izid.rezultat : "", /NI izvedeno.*15/);
  });

  it("nacin »Ozadje« brez Lininega zaslona: odpri ne zazene nicesar (bil bi lastnikov zaslon)", async () => {
    const r = await koren();
    await writeJson(r, "upravljanje-zaslona.json", { vklopljen: true, nacin: "ozadje" });
    const l = lazno();
    const izid = await izvediLokalniUkaz(r, { vrsta: "odpri", kaj: "kalkulator" }, l.odv);
    assert.equal(izid.ok, false);
    assert.match(izid.ok ? "" : izid.napaka, /Ozadje/);
    assert.equal(l.zagoni.length, 0);
  });

  it("Wayland ali brez zaslona: razlog z navodilom, brez klicev", async () => {
    const r = await koren();
    const l = lazno({ okolje: { WAYLAND_DISPLAY: "wayland-0", HOME: "/home/x" } });
    const izid = await izvediLokalniUkaz(r, { vrsta: "drsi", dy: 600 }, l.odv);
    assert.equal(izid.ok, false);
    assert.equal(l.klici.length, 0);
  });

  it("neznano okno pod kazalcem (brez razreda: otrok, koren) = brez klika", async () => {
    const r = await koren();
    const l = lazno({ okna: [LINA, UREJ, { xid: "555", razred: "", naslov: "", pid: 0 }], podKazalcem: "555" });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "klik", gumb: 1, krat: 2 }, l.odv)).ok, false);
    assert.ok(!l.xd().some((a) => a.startsWith("click")));
  });

  it("okno postane zasebno med aktivacijo (zavihek posta): nic se ne vpise", async () => {
    const r = await koren();
    const l = lazno({ poAktivacijiNaslov: "Gmail - Prejeto" });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "vpisi", besedilo: "x" }, l.odv)).ok, false);
    assert.ok(!l.xd().some((a) => /^(key|type) /.test(a)), l.xd().join(" | "));
  });

  it("mapa s potjo, ki z .. pobegne iz domace mape, se ne odpre", async () => {
    const r = await koren();
    const l = lazno({ xdgPot: "/home/x/../../etc" });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "odpri", kaj: "prenosi" }, l.odv)).ok, false);
    assert.equal(l.zagoni.length, 0);
  });

  it("mapa, ki je povezava iz domace mape drugam (~/Prenosi -> zunaj), se ne odpre", async () => {
    const r = await koren();
    const dom = path.dirname(path.dirname(path.dirname(r)));
    const zunaj = await mkdtemp(path.join(tmpdir(), "lina-lok-zunaj-"));
    mape.push(zunaj);
    await symlink(zunaj, path.join(dom, "Prenosi"));
    const l = lazno({ okolje: { DISPLAY: ":168", HOME: dom, PATH: "/usr/bin" } });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "odpri", kaj: "prenosi" }, l.odv)).ok, false);
    assert.equal(l.zagoni.length, 0);
  });

  it("odpri mapo prek xdg-user-dir in xdg-open (samo v domaci mapi); program brez lupine", async () => {
    const r = await koren();
    const dom = path.dirname(path.dirname(path.dirname(r)));
    await mkdir(path.join(dom, "Prenosi"));
    const l = lazno({ okolje: { DISPLAY: ":168", HOME: dom, PATH: "/usr/bin" } });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "odpri", kaj: "prenosi" }, l.odv)).ok, true);
    assert.deepEqual(l.zagoni[0], ["xdg-open", path.join(dom, "Prenosi")]);
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "odpri", kaj: "kalkulator" }, l.odv)).ok, true);
    assert.deepEqual(l.zagoni[1], ["gnome-calculator"]);
    const zunaj = lazno({ okolje: { DISPLAY: ":1", HOME: "/home/drug" } });
    // xdg-user-dir vrne pot izven domace mape -> ne odpre
    const izid = await izvediLokalniUkaz(r, { vrsta: "odpri", kaj: "prenosi" }, { ...zunaj.odv, okolje: { DISPLAY: ":1", HOME: "/home/x2" } });
    assert.equal(izid.ok, false);
  });

  it("»še malo« po uspesnem drsenju v pogovoru", async () => {
    const r = await koren();
    const l = lazno({ podKazalcem: UREJ.xid });
    const u = lokalniUkazIzBesedila(r, "pomakni dol")!;
    assert.equal((await izvediLokalniUkaz(r, u, l.odv)).ok, true);
    assert.deepEqual(lokalniUkazIzBesedila(r, "še malo"), { vrsta: "drsi", dy: 200 });
  });
});

describe("pogovor: lokalni ukaz gre mimo modela", () => {
  it("»pomakni dol« dobi odgovor vrat upravljanja (brez modela, brez dejanja na zaslonu)", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
    const r = await koren();
    const staro = process.env.LINA_DATA;
    process.env.LINA_DATA = r;
    try {
      const token = await setupOwner("geslo-test-lokalni-1234", r);
      // upravljanje izklopljeno: ne glede na zaslon preizkusa se nic ne izvede
      await writeJson(r, "upravljanje-zaslona.json", { vklopljen: false });
      const izid = await asistentPogovor("pomakni dol", token, r);
      assert.equal(izid.ok, true);
      assert.match(izid.zgodovina.at(-1)?.besedilo ?? "", /ne sme upravljati računalnika|Lininega zaslona|X11|Wayland|Windows|zaslon/);
      // vpisano besedilo (lahko geslo) se ne shrani v zgodovino
      const v = await asistentPogovor("vpiši: SkrivnoGeslo123", token, r);
      assert.ok(!JSON.stringify(v.zgodovina).includes("SkrivnoGeslo123"));
      assert.ok(v.zgodovina.some((m) => m.besedilo === "vpiši: (15 znakov)"));
      // navaden »napiši ...« ne gre v lokalni ukaz (odgovor ni od vrat upravljanja)
      assert.equal(razberiLokalniUkazIzStreznika("napiši mi pesem"), null);
    } finally {
      if (staro === undefined) delete process.env.LINA_DATA; else process.env.LINA_DATA = staro;
    }
  });

  it("vprasanje »Kliknem N?« prezivi zapis v pogovor: »da« za njim iz shranjene zgodovine potrdi klik", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { asistentZgodovina, dodajVPogovorZaPreizkus } = await import("./asistent-pogovor.server.ts");
    const r = await koren();
    const token = await setupOwner("geslo-test-lokalni-1234", r);
    const l = lazno();
    await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    const v = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 1")!, l.odv);
    assert.equal(v.ok, true);
    const cas = new Date().toISOString();
    await dodajVPogovorZaPreizkus(r, [{ vloga: "lastnik", besedilo: "klikni 1", cas }, { vloga: "lina", besedilo: v.ok ? v.rezultat : "", cas, izVirov: true }], true, null);
    const zadnjiLinin = [...(await asistentZgodovina(token, r))].reverse().find((s) => s.vloga === "lina")?.besedilo;
    assert.equal(lokalniUkazIzBesedila(r, "da", zadnjiLinin)?.vrsta, "potrdi_klik");
  });

  it("dry-run »vpiši: geslo«: gesla ni v odgovoru, zgodovini, spominu ali kateri koli datoteki podatkov", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
    const r = await koren();
    const dom = path.dirname(path.dirname(path.dirname(r)));
    const imena = ["LINA_DATA", "DISPLAY", "WAYLAND_DISPLAY", "XDG_SESSION_TYPE"] as const;
    const staro = Object.fromEntries(imena.map((k) => [k, process.env[k]]));
    process.env.LINA_DATA = r;
    // dry-run ne izvede nicesar; zaslon :4242 ne obstaja (nikoli lastnikov zaslon), potreben je le, da vrata pridejo do opisa dry-run
    process.env.DISPLAY = ":4242";
    delete process.env.WAYLAND_DISPLAY;
    delete process.env.XDG_SESSION_TYPE;
    try {
      const token = await setupOwner("geslo-test-lokalni-1234", r);
      await writeJson(r, "upravljanje-zaslona.json", { vklopljen: true, nacin: "dry-run" });
      const v = await asistentPogovor("vpiši: SkrivnoGeslo123", token, r);
      assert.match(v.zgodovina.at(-1)?.besedilo ?? "", /NI izvedeno/, "odgovor je od dry-run");
      assert.ok(!JSON.stringify(v).includes("SkrivnoGeslo123"), JSON.stringify(v.zgodovina.at(-1)));
      const najdeno: string[] = [];
      const preglej = async (m: string): Promise<void> => {
        for (const e of await readdir(m, { withFileTypes: true })) {
          const pot = path.join(m, e.name);
          if (e.isDirectory()) await preglej(pot);
          else if (e.isFile() && (await readFile(pot)).includes("SkrivnoGeslo123")) najdeno.push(pot);
        }
      };
      await preglej(dom);
      assert.deepEqual(najdeno, []);
    } finally {
      for (const k of imena) if (staro[k] === undefined) delete process.env[k]; else process.env[k] = staro[k];
    }
  });
});

describe("oznake na zaslonu (OpenSky label, show/hide numbers)", () => {
  it("oznaka: besedilo ob kazalcu za 7 s prek pomocnika »oznake«", async () => {
    const r = await koren();
    const l = lazno({ podKazalcem: UREJ.xid });
    const izid = await izvediLokalniUkaz(r, { vrsta: "oznaka", besedilo: "Poglej tukaj" }, l.odv);
    assert.equal(izid.ok, true, JSON.stringify(izid));
    const p = l.pomocnik.find((x) => x.ukaz === "oznake");
    assert.deepEqual(p?.arg.oznake, [{ x: 514, y: 414, besedilo: "Poglej tukaj" }]);
    assert.equal(p?.arg.sekund, 7);
  });

  it("stevilke: na zaslonu samo stevilke (ne imena) znotraj okna; »skrij številke« ustavi isti proces in porabi seznam", async () => {
    const r = await koren();
    const l = lazno();
    const s = await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    assert.equal(s.ok, true, JSON.stringify(s));
    const p = l.pomocnik.find((x) => x.ukaz === "oznake")!;
    assert.deepEqual(p.arg.oznake, [{ x: 310, y: 194, besedilo: "1" }, { x: 500, y: 194, besedilo: "2" }], "element zunaj okna (Skrito) nima oznake");
    assert.equal(p.arg.sekund, 20);
    const h = await izvediLokalniUkaz(r, { vrsta: "skrij_stevilke" }, l.odv);
    assert.equal(h.ok, true);
    assert.deepEqual(l.ubiti, [777]);
    const k = await izvediLokalniUkaz(r, { vrsta: "klikni_st", st: 1 }, l.odv);
    assert.match(k.ok ? "" : k.napaka, /Najprej recite/);
  });

  it("PID oznak z drugim casom zagona (ponovno uporabljen PID) se ne ustavi", async () => {
    const r = await koren();
    const a = lazno();
    await izvediLokalniUkaz(r, { vrsta: "stevilke" }, a.odv);
    const b = lazno({ zagon: "999" });
    await izvediLokalniUkaz(r, { vrsta: "skrij_stevilke" }, b.odv);
    assert.deepEqual(b.ubiti, []);
  });
});

describe("posnetek v odlozisce (OpenSky screenshot)", () => {
  it("samo okno pod Lino (import -window), slika gre xclip po standardnem vhodu, nic na disk", async () => {
    const r = await koren();
    const l = lazno();
    const izid = await izvediLokalniUkaz(r, { vrsta: "posnetek" }, l.odv);
    assert.equal(izid.ok, true, JSON.stringify(izid));
    assert.ok(l.klici.some((k) => k.join(" ") === "import -silent -window 200 png:-"), JSON.stringify(l.klici));
    assert.deepEqual(l.odlozisce.map((x) => x.args), [["xclip", "-selection", "clipboard", "-t", "image/png", "-i"]]);
    assert.ok(l.odlozisce[0]!.png.equals(PNG));
    assert.deepEqual((await readdir(r)).filter((f) => /png|posnet/i.test(f)), []);
  });

  it("zasebno okno pod Lino ali manjkajoc xclip: ni posnetka", async () => {
    const r = await koren();
    const z = lazno({ okna: [LINA, POSTA], sklad: ["0x12c", "0x64"] });
    assert.match((await izvediLokalniUkaz(r, { vrsta: "posnetek" }, z.odv)).ok ? "" : "zasebno", /zasebno/);
    const m = lazno({ brez: ["xclip"] });
    const izid = await izvediLokalniUkaz(r, { vrsta: "posnetek" }, m.odv);
    assert.match(izid.ok ? "" : izid.napaka, /sudo apt install xclip/);
    for (const l of [z, m]) assert.ok(!l.klici.some((k) => k[0] === "import") && !l.odlozisce.length);
  });

  it("okno med posnetkom postane zasebno (zavihek): slika ne gre v odlozisce", async () => {
    const r = await koren();
    const l = lazno({ obZagonu: { import: (okna) => { okna.find((w) => w.xid === UREJ.xid)!.naslov = "Gmail - Prejeto"; } } });
    const izid = await izvediLokalniUkaz(r, { vrsta: "posnetek" }, l.odv);
    assert.equal(izid.ok, false);
    assert.equal(l.odlozisce.length, 0);
  });
});

describe("prekrito okno: posnetek in snemanje zajameta slikovne pike zaslona", () => {
  it("okno Line (ali drugo) nad ciljem seka pravokotnik: ni posnetka in ni snemanja", async () => {
    const r = await koren();
    const l = lazno({ geometrija: { [LINA.xid]: [500, 300, 400, 300] } });
    const p = await izvediLokalniUkaz(r, { vrsta: "posnetek" }, l.odv);
    assert.match(p.ok ? "" : p.napaka, /prekrito/);
    const s = await izvediLokalniUkaz(r, { vrsta: "potrdi_snemanje", sekund: 2, okno: { xid: UREJ.xid, pid: UREJ.pid, zagon: "123456" } }, l.odv);
    assert.match(s.ok ? "" : s.napaka, /prekrito/);
    assert.ok(!l.klici.some((k) => k[0] === "import" || k[0] === "ffmpeg") && !l.odlozisce.length);
  });

  it("okno se med posnetkom prekrije: slika ne gre v odlozisce", async () => {
    const r = await koren();
    const geometrija: Record<string, number[]> = {};
    const l = lazno({ geometrija, obZagonu: { import: () => { geometrija[LINA.xid] = [150, 150, 100, 100]; } } });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "posnetek" }, l.odv)).ok, false);
    assert.equal(l.odlozisce.length, 0);
  });
});

describe("snemanje zaslona (OpenSky record 1-15 s)", () => {
  it("»snemaj 5« samo vprasa; po »da« posname pravokotnik okna v datoteko 0600 v Linini mapi", async () => {
    const r = await koren();
    const l = lazno();
    const v = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "snemaj 5")!, l.odv);
    assert.match(v.ok ? v.rezultat : JSON.stringify(v), /Posnamem 5 s okna .*zapiski\.txt.*»da«/);
    assert.ok(!l.klici.some((k) => k[0] === "ffmpeg"), "brez »da« ni snemanja");
    const da = lokalniUkazIzBesedila(r, "da", v.ok ? v.rezultat : "")!;
    assert.equal(da.vrsta, "potrdi_snemanje");
    const izid = await izvediLokalniUkaz(r, da, l.odv);
    assert.equal(izid.ok, true, JSON.stringify(izid));
    const ff = l.klici.find((k) => k[0] === "ffmpeg")!.join(" ");
    assert.match(ff, /-f x11grab .*-video_size 600x400 -i :168\+100,100 -t 5 -an /);
    const pot = ff.split(" ").at(-1)!;
    assert.equal(path.dirname(pot), path.join(r, "posnetki-zaslona"));
    assert.equal((await stat(pot)).mode & 0o777, 0o600);
  });

  it("izvrsitelj zavrne vec kot 15 s (postopek in ukazna vrstica gresta mimo razclenjevalnika)", async () => {
    const r = await koren();
    const l = lazno();
    const izid = await izvediLokalniUkaz(r, { vrsta: "potrdi_snemanje", sekund: 16, okno: { xid: UREJ.xid, pid: UREJ.pid, zagon: "123456" } }, l.odv);
    assert.equal(izid.ok, false);
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "snemaj", sekund: 0 }, l.odv)).ok, false);
    assert.ok(!l.klici.some((k) => k[0] === "ffmpeg"));
  });

  it("okno se med vprasanjem in »da« zamenja: ni snemanja", async () => {
    const r = await koren();
    const l = lazno();
    const v = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "snemaj 3")!, l.odv);
    const da = lokalniUkazIzBesedila(r, "da", v.ok ? v.rezultat : "")!;
    const DRUGO = { xid: "400", razred: "Xed", naslov: "drugo.txt", pid: 40 };
    const b = lazno({ okna: [LINA, DRUGO], sklad: ["0x190", "0x64"] });
    const izid = await izvediLokalniUkaz(r, da, b.odv);
    assert.match(izid.ok ? "" : izid.napaka, /zamenjalo/);
    assert.ok(!b.klici.some((k) => k[0] === "ffmpeg"));
  });

  it("okno med snemanjem postane zasebno: datoteka je izbrisana", async () => {
    const r = await koren();
    const l = lazno({ obZagonu: { ffmpeg: (okna) => { okna.find((w) => w.xid === UREJ.xid)!.naslov = "Signal"; } } });
    const izid = await izvediLokalniUkaz(r, { vrsta: "potrdi_snemanje", sekund: 2, okno: { xid: UREJ.xid, pid: UREJ.pid, zagon: "123456" } }, l.odv);
    assert.equal(izid.ok, false, JSON.stringify(izid));
    assert.deepEqual(await readdir(path.join(r, "posnetki-zaslona")), []);
  });
});

describe("snemanje: okno se med snemanjem premakne ali pomanjsa", () => {
  const OKNO = { xid: UREJ.xid, pid: UREJ.pid, zagon: "123456" };
  it("premaknjeno okno (drug pravokotnik): datoteka izbrisana", async () => {
    const r = await koren();
    const geometrija: Record<string, number[]> = {};
    const l = lazno({ geometrija, obZagonu: { ffmpeg: () => { geometrija[UREJ.xid] = [140, 100, 600, 400]; } } });
    const izid = await izvediLokalniUkaz(r, { vrsta: "potrdi_snemanje", sekund: 2, okno: OKNO }, l.odv);
    assert.match(izid.ok ? "" : izid.napaka, /premaknilo/);
    assert.deepEqual(await readdir(path.join(r, "posnetki-zaslona")), []);
  });

  it("pomanjsano okno po snemanju: datoteka izbrisana", async () => {
    const r = await koren();
    const skrita: string[] = [];
    const l = lazno({ skrita, obZagonu: { ffmpeg: () => { skrita.push(UREJ.xid); } } });
    const izid = await izvediLokalniUkaz(r, { vrsta: "potrdi_snemanje", sekund: 2, okno: OKNO }, l.odv);
    assert.equal(izid.ok, false, JSON.stringify(izid));
    assert.deepEqual(await readdir(path.join(r, "posnetki-zaslona")), []);
  });

  it("obstojeca mapa posnetkov z 0755 se zapre na 0700", async () => {
    const r = await koren();
    await mkdir(path.join(r, "posnetki-zaslona"), { mode: 0o755 });
    const { chmod } = await import("node:fs/promises");
    await chmod(path.join(r, "posnetki-zaslona"), 0o755);
    const l = lazno();
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "potrdi_snemanje", sekund: 2, okno: OKNO }, l.odv)).ok, true);
    assert.equal((await stat(path.join(r, "posnetki-zaslona"))).mode & 0o777, 0o700);
  });
});

describe("postopki (OpenSky workflows)", () => {
  it("shrani, seznam, zaženi z vrednostjo (vpis po standardnem vhodu), izbriši", async () => {
    const r = await koren();
    const l = lazno();
    const u = (s: string) => izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, s)!, l.odv);
    const s = await u("shrani postopek Iskanje besedila: najdi na strani; čakaj; vpiši: {{iskano}}");
    assert.equal(s.ok, true, JSON.stringify(s));
    assert.equal((await stat(path.join(r, "postopki.json"))).mode & 0o777, 0o600);
    assert.match((await u("seznam postopkov")).ok ? "iskanje-besedila" : "", /iskanje-besedila/);
    const z = await u("zaženi postopek iskanje besedila z Vozovnice za trajekt");
    assert.equal(z.ok, true, JSON.stringify(z));
    assert.ok(l.xd().includes("key --clearmodifiers ctrl+f"), l.xd().join(" | "));
    assert.deepEqual(l.vhodi, ["Vozovnice za trajekt"]);
    assert.ok(!JSON.stringify(z).includes("Vozovnice"), "vrednost ni v odgovoru");
    assert.equal((await u("izbriši postopek iskanje-besedila")).ok, true);
    assert.equal((await u("zaženi postopek iskanje-besedila z x")).ok, false);
  });

  it("vpis z besedilom, klik po stevilki in snemanje se ne shranijo; napaka ne ponovi besedila", async () => {
    const r = await koren();
    const l = lazno();
    const u = (s: string) => izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, s)!, l.odv);
    const g = await u("shrani postopek prijava: vpiši: SkrivnoGeslo123; pritisni enter");
    assert.equal(g.ok, false);
    assert.ok(!JSON.stringify(g).includes("SkrivnoGeslo123"));
    assert.equal((await u("shrani postopek a: klikni 2")).ok, false);
    assert.equal((await u("shrani postopek b: snemaj 5")).ok, false);
    assert.equal((await u("shrani postopek c: zaženi postopek a")).ok, false);
    assert.equal((await u("shrani postopek d: pomakni dol; to ni ukaz")).ok, false);
    await assert.rejects(readFile(path.join(r, "postopki.json")));
  });

  it("datoteka je meja zaupanja: rocno dodan vpis z besedilom se ob zagonu ne izvede", async () => {
    const r = await koren();
    await writeJson(r, "postopki.json", { vdor: ["vpiši: rm -rf ~", "pritisni enter"] });
    const l = lazno();
    const z = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek vdor")!, l.odv);
    assert.equal(z.ok, false);
    assert.ok(!l.xd().some((a) => /^(key|type) /.test(a)), l.xd().join(" | "));
  });

  it("vsak korak gre skozi vrata: izklopljeno upravljanje ustavi prvi korak", async () => {
    const r = await koren();
    const l = lazno();
    await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "shrani postopek x: nov zavihek; pomakni dol")!, l.odv);
    await writeJson(r, "upravljanje-zaslona.json", { vklopljen: false });
    const z = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek x")!, l.odv);
    assert.match(z.ok ? "" : z.napaka, /koraku 1\/2.*ne sme upravljati/s);
    assert.ok(!l.xd().some((a) => /^(key|click|windowactivate) /.test(a)), l.xd().join(" | "));
  });

  it("»počakaj na X« veze okno; naslednji korak samo v istem oknu", async () => {
    const r = await koren();
    const l = lazno();
    await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, 'shrani postopek s ["počakaj na Shrani", "pritisni enter"]')!, l.odv);
    const z = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek s")!, l.odv);
    assert.equal(z.ok, true, JSON.stringify(z));
    assert.ok(l.xd().includes("key --clearmodifiers Return"));
    // okno pod Lino se po »počakaj na« zamenja: brez tipk
    const DRUGO = { xid: "400", razred: "Xed", naslov: "drugo.txt", pid: 40 };
    let n = 0;
    const m = lazno({ okna: [LINA, UREJ, DRUGO], sklad: ["0xc8", "0x64"], obZagonu: { python3: () => { n++; } } });
    const pred = m.odv.izvedi!;
    m.odv.izvedi = async (p, a, o) => (n > 0 && path.basename(p) === "xprop" && a[0] === "-root" ? { stdout: Buffer.from("_NET_CLIENT_LIST_STACKING(WINDOW): window id # 0x190, 0x64\n"), stderr: Buffer.alloc(0) } : pred(p, a, o));
    const z2 = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek s")!, m.odv);
    assert.match(z2.ok ? "" : z2.napaka, /zamenjalo/);
    assert.ok(!m.xd().some((a) => /^key /.test(a)), m.xd().join(" | "));
  });

  it("»zaženi postopek izdaje« brez shranjenega postopka in brez vrednosti je pogovor (gre modelu); z vrednostjo ostane lokalno", async () => {
    const r = await koren();
    assert.equal(lokalniUkazIzBesedila(r, "Zaženi postopek izdaje."), null);
    assert.equal(lokalniUkazIzBesedila(r, "izbriši postopek starih računov"), null);
    assert.equal(lokalniUkazIzBesedila(r, "shrani postopek prodaje v CRM"), null);
    assert.equal(lokalniUkazIzBesedila(r, "zaženi postopek prijava z SkrivnoGeslo123")?.vrsta, "postopek", "vrednost ne gre modelu");
    assert.equal(lokalniUkazIzBesedila(r, "shrani postopek p: vpiši: SkrivnoGeslo123")?.vrsta, "postopek");
  });

  it("premik miske med koraki (prevzem nadzora) ustavi postopek", async () => {
    const r = await koren();
    const a = lazno({ podKazalcem: UREJ.xid });
    await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "shrani postopek dol: nov zavihek; pomakni dol")!, a.odv);
    const mirno = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek dol")!, a.odv);
    assert.equal(mirno.ok, true, JSON.stringify(mirno));
    const b = lazno({ podKazalcem: UREJ.xid, poTipkahKazalec: { x: 530, y: 400 } });
    const z = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek dol")!, b.odv);
    assert.match(z.ok ? "" : z.napaka, /koraku 2\/2.*miško/s);
    assert.ok(!b.xd().some((x) => x.startsWith("click")), b.xd().join(" | "));
  });

  it("polozaja kazalca ni mogoce prebrati: postopek se ne izvede (zaprto)", async () => {
    const r = await koren();
    await writeJson(r, "postopki.json", { z: ["nov zavihek"] });
    const l = lazno({ brezKazalca: true });
    const z = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek z")!, l.odv);
    assert.match(z.ok ? "" : z.napaka, /kazalca/);
    assert.ok(!l.xd().some((a) => /^(key|windowactivate) /.test(a)), l.xd().join(" | "));
  });

  it("zgodovina: vrednost postopka in vpisano besedilo se ne zapiseta", () => {
    const u = razberiLokalniUkazIzStreznika("zaženi postopek iskanje z SkrivnoGeslo123")!;
    assert.equal(zapisUkaza(u, "zaženi postopek iskanje z SkrivnoGeslo123"), "zaženi postopek iskanje z (15 znakov)");
    const s = razberiLokalniUkazIzStreznika("shrani postopek p: vpiši: SkrivnoGeslo123")!;
    assert.ok(!zapisUkaza(s, "x").includes("SkrivnoGeslo123"));
  });
});

describe("ukazna vrstica (OpenSky opensky-cli)", () => {
  it("en ukaz iz argumentov; neznano = 2 (brez modela); klik po stevilki in snemanje = 1 brez dejanja", async () => {
    const r = await koren();
    const l = lazno({ podKazalcem: UREJ.xid });
    const izpis: string[] = [], napake: string[] = [];
    const o = { dir: r, odv: l.odv, izpis: (s: string) => izpis.push(s), napake: (s: string) => napake.push(s) };
    assert.equal(await ukaznaVrstica(["pomakni", "dol"], o), 0);
    assert.match(izpis.join(), /Pomaknila sem dol/);
    assert.equal(await ukaznaVrstica(["napiši mi pesem"], o), 2);
    await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    assert.equal(await ukaznaVrstica([], { ...o, vrstice: ["klikni 1", "da", "snemaj 3"] }), 2, "»da« ni lokalni ukaz");
    assert.ok(!l.pomocnik.some((p) => p.ukaz === "dejanje") && !l.klici.some((k) => k[0] === "ffmpeg"));
    assert.equal(await ukaznaVrstica([], { ...o, vrstice: ["snemaj 3"] }), 1);
    // klik po imenu v pogovoru vprasa in caka »da«: v ukazni vrstici »da« ni, zato je to neizvedeno dejanje, ne uspeh
    izpis.length = napake.length = 0;
    const pred = l.pomocnik.length, predKlici = l.klici.length;
    assert.equal(await ukaznaVrstica(["klikni", "gumb", "Shrani"], o), 1);
    assert.equal(l.klici.length, predKlici, "noben program ni tekel");
    for (const da of ["DA", "da.", " da ", "Da!"]) assert.notEqual(lokalniUkazIzBesedila(r, da, "Kliknem [gumb] »Shrani«?  Odgovorite »da« (velja 1 minuto).")?.vrsta, "potrdi_klik", da);
    assert.deepEqual(izpis, [], "vprasanje ni izid ukaza");
    assert.match(napake.join(), /Klik.*»da«.*pogovor/);
    assert.equal(l.pomocnik.length, pred, "drevesa okna niti ne bere");
    assert.notEqual(lokalniUkazIzBesedila(r, "da", "Kliknem [gumb] »Shrani«? Odgovorite »da« (velja 1 minuto).")?.vrsta, "potrdi_klik", "cakajocega klika ni");
  });
});

describe("hitri glas (OpenSky fast voice)", () => {
  it("lokalni prepis RSDO je lokalni ukaz: govor ne gre ponudniku, besedilo gre v pogovor", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { saveBrain } = await import("./keys.server.ts");
    const { prepisiZvok } = await import("./glas-pogovor.server.ts");
    const r = await koren();
    const token = await setupOwner("geslo-test-lokalni-1234", r);
    await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGeminiLok1" }, token, r);
    // neposredno v datoteko (kot dodatki-telefon.test.ts): savePravila bi ob vklopu dodatka sprozil pravi motor RSDO
    await writeFile(path.join(r, "pravila.json"), JSON.stringify({ dodatki: { slovenski: true } }));
    const prej = globalThis.fetch;
    let klicev = 0;
    globalThis.fetch = (async () => { klicev++; return new Response("{}", { status: 500 }); }) as typeof fetch;
    try {
      const rsdo = (besedilo: string) => ({ izvajalec: async () => ({ koda: 0, izhod: "" }), ciscenje: false, streznik: { pripravljen: () => true, prepisi: async () => besedilo } });
      const izid = await prepisiZvok("A".repeat(400), "audio/webm", token, r, rsdo("Pomakni dol."));
      assert.deepEqual(izid, { ok: true, besedilo: "Pomakni dol.", pot: "rsdo-ukaz" });
      assert.equal(klicev, 0);
      assert.equal((await prepisiZvok("A".repeat(400), "audio/webm", token, r, rsdo("pojdi na naslednji zavihek")) as { pot?: string }).pot, "rsdo-ukaz");
      assert.equal(klicev, 0);
      // navaden govor in nevarni ukazi (vpis, postopek, klik, posnetek, snemanje, zapri zavihek) gredo naprej k ponudniku
      for (const b of ["kakšno bo vreme jutri", "zaženi postopek prijava z geslo", "naredi posnetek", "klikni", "klikni tri", "snemaj 5", "zapri zavihek", "pritisni enter"]) {
        const pred = klicev;
        const iz = await prepisiZvok("A".repeat(400), "audio/webm", token, r, rsdo(b));
        assert.notEqual((iz as { pot?: string }).pot, "rsdo-ukaz", b);
        assert.ok(klicev > pred, `${b}: pot ponudnika`);
      }
      // F3 stikalo izklopljeno: tudi varen ukaz gre ponudniku (model)
      await writeJson(r, "upravljanje-zaslona.json", { vklopljen: true, nacin: "vodenje", takojsnjiUkazi: false });
      const pred = klicev;
      assert.notEqual((await prepisiZvok("A".repeat(400), "audio/webm", token, r, rsdo("Pomakni dol.")) as { pot?: string }).pot, "rsdo-ukaz");
      assert.ok(klicev > pred);
    } finally {
      globalThis.fetch = prej;
    }
  });
});

describe("F3 takojsnji ukazi: ista vrata kot orodja modela", () => {
  const F3 = ["pomakni dol", "naslednji zavihek", "pojdi nazaj", "page down", "zoom in", "zapri pojavno okno"];
  const DEJANJE = /^(click|key|type|mousemove|windowactivate) /;

  it("vodenje: izvede; izklopljeno, zaklenjeno, »Ozadje« brez Lininega zaslona: zavrnjeno brez dejanja; dry-run: samo opis", async () => {
    for (const s of F3) {
      const u = lokalniUkazIzBesedila(await koren(), s)!;
      assert.ok(u, s);
      const vodi = lazno({ aktivno: LINA.xid, podKazalcem: UREJ.xid });
      assert.equal((await izvediLokalniUkaz(await koren(), u, vodi.odv)).ok, true, s);
      assert.ok(vodi.xd().some((x) => /^(click|key) /.test(x)), `${s}: ${vodi.xd().join(" | ")}`);

      const izkl = await koren();
      await writeJson(izkl, "upravljanje-zaslona.json", { vklopljen: false });
      const zakl = await koren();
      const ozadje = await koren();
      await writeJson(ozadje, "upravljanje-zaslona.json", { vklopljen: true, nacin: "ozadje" });
      for (const [r, l] of [[izkl, lazno({ podKazalcem: UREJ.xid })], [zakl, lazno({ zaklenjen: true, podKazalcem: UREJ.xid })], [ozadje, lazno({ podKazalcem: UREJ.xid })]] as const) {
        assert.equal((await izvediLokalniUkaz(r, u, l.odv)).ok, false, s);
        assert.ok(!l.xd().some((x) => DEJANJE.test(x)), `${s}: ${l.xd().join(" | ")}`);
      }

      const suho = await koren();
      await writeJson(suho, "upravljanje-zaslona.json", { vklopljen: true, nacin: "dry-run" });
      const d = lazno({ podKazalcem: UREJ.xid });
      const iz = await izvediLokalniUkaz(suho, u, d.odv);
      assert.match(iz.ok ? iz.rezultat : iz.napaka, /NI izvedeno/, s);
      assert.ok(!d.xd().some((x) => DEJANJE.test(x)), `${s}: ${d.xd().join(" | ")}`);
      // dry-run ima ista vrata: zaklenjen zaslon tudi v dry-runu ni »bi uspelo«
      const dz = lazno({ zaklenjen: true, podKazalcem: UREJ.xid });
      assert.equal((await izvediLokalniUkaz(suho, u, dz.odv)).ok, false, s);
    }
  });
});

describe("F3 odpri example.com: ista vrata, zasebne strani ne", () => {
  it("vodenje: xdg-open s preverjenim naslovom; zasebna stran, izklop, dry-run, »Ozadje« brez zaslona, zaklep: nic se ne zazene", async () => {
    const u = lokalniUkazIzBesedila(await koren(), "odpri Example.com/Pot")!;
    assert.equal(u, null, "pot ni gol gostitelj");
    const ok = lokalniUkazIzBesedila(await koren(), "odpri https://example.com/Pot")!;
    const a = lazno();
    assert.equal((await izvediLokalniUkaz(await koren(), ok, a.odv)).ok, true);
    assert.deepEqual(a.zagoni, [["xdg-open", "https://example.com/Pot"]]);

    const zas = lazno();
    const iz = await izvediLokalniUkaz(await koren(), lokalniUkazIzBesedila(await koren(), "odpri mail.google.com")!, zas.odv);
    assert.equal(iz.ok, false);
    assert.equal(zas.zagoni.length, 0);
    // meja zaupanja: neveljaven naslov iz postopka zavrne tudi izvajalec
    const zla = lazno();
    assert.equal((await izvediLokalniUkaz(await koren(), { vrsta: "odpri_url", url: "javascript:alert(1)" }, zla.odv)).ok, false);
    assert.equal(zla.zagoni.length, 0);

    // začasni e-naslov, ki ga Lina pozna, ni lastnikova pošta; drug naslov iste strani in druga pošta ostaneta zaprta
    for (const [url, uspeh] of [["https://temp-mail.org/en/", true], ["https://10minutemail.com/", true], ["https://temp-mail.org/en/view/abc", false], ["https://mail.google.com/", false]] as const) {
      const m = lazno();
      assert.equal((await izvediLokalniUkaz(await koren(), { vrsta: "odpri_url", url }, m.odv)).ok, uspeh, url);
      assert.deepEqual(m.zagoni, uspeh ? [["xdg-open", url]] : [], url);
    }

    const izkl = await koren();
    await writeJson(izkl, "upravljanje-zaslona.json", { vklopljen: false });
    const suho = await koren();
    await writeJson(suho, "upravljanje-zaslona.json", { vklopljen: true, nacin: "dry-run" });
    const ozadje = await koren();
    await writeJson(ozadje, "upravljanje-zaslona.json", { vklopljen: true, nacin: "ozadje" });
    for (const [r, l, uspeh] of [[izkl, lazno(), false], [suho, lazno(), true], [ozadje, lazno(), false], [await koren(), lazno({ zaklenjen: true }), false]] as const) {
      const i = await izvediLokalniUkaz(r, ok, l.odv);
      assert.equal(i.ok, uspeh, JSON.stringify(i));
      if (uspeh) assert.match(i.ok ? i.rezultat : "", /NI izvedeno/);
      assert.equal(l.zagoni.length, 0, r);
    }
  });
});

describe("F4: »čakaj« v postopku čaka miren Linin zaslon (opazovalec sprememb)", () => {
  /** Linin zaslon (Xvfb) z laznim zagonom: brez pravega X streznika. */
  const vklopiLazno = async (r: string) => {
    const { vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
    const izid = await vklopiZaslon(r, "ozadje", {
      zaseden: () => false, najdi: (i) => `/usr/bin/${i}`, xauth: async () => undefined, pripravljen: async () => true, vodilo: async () => null,
      zazeni: () => ({ pid: 4242, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), okolje: { HOME: "/dom", PATH: "/usr/bin" },
    });
    assert.equal(izid.ok, true, JSON.stringify(izid));
  };
  const ustaviLazno = async () => (await import("./navidezni-zaslon.server.ts")).ustaviZaslon();
  function opazovalec(mir: "mir" | "rok" | "ustavljeno" = "mir") {
    const s = { opcije: [] as OpcijeOpazovanjaT[], mir: [] as number[][], ustavljen: 0 };
    const opazuj = (o: OpcijeOpazovanjaT) => {
      s.opcije.push(o);
      return { ok: true as const, opazovalec: { pocakajMir: async (m: number, rok: number) => (s.mir.push([m, rok]), mir), ustavi: () => void s.ustavljen++, ustavljen: false } };
    };
    return { s, opazuj };
  }
  type OpcijeOpazovanjaT = import("./spremembe-zaslona.server.ts").OpcijeOpazovanja;

  it("z Lininim zaslonom: namesto 0,4 s caka mir (300 ms, rok 3 s), po koncu se opazovanje ustavi", async () => {
    const r = await koren();
    await vklopiLazno(r);
    try {
      const l = lazno();
      const premori: number[] = [];
      l.odv.pocakaj = async (ms) => void premori.push(ms);
      const { s, opazuj } = opazovalec();
      l.odv.opazuj = opazuj;
      await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "shrani postopek m: nov zavihek; čakaj; pomakni dol")!, l.odv);
      const z = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek m")!, l.odv);
      assert.equal(z.ok, true, JSON.stringify(z));
      assert.match(z.ok ? z.rezultat : "", /2\. Zaslon se je umiril\./);
      assert.deepEqual(s.mir, [[300, 3000]]);
      assert.ok(!premori.includes(400), premori.join());
      assert.equal(s.ustavljen, 1);
      assert.equal(s.opcije[0].dryRun, false);
      assert.equal(s.opcije[0].videti, true);
      // stikala se berejo pred vsako sliko: izklop med postopkom ustavi zajem
      assert.equal(await s.opcije[0].dovoljeno?.(), true);
      await writeJson(r, "upravljanje-zaslona.json", { vklopljen: false });
      assert.equal(await s.opcije[0].dovoljeno?.(), false);
    } finally { await ustaviLazno(); }
  });

  it("odprta stran ali program: ob Lininem zaslonu odgovor pove, kje je okno; brez njega ne", async () => {
    const r = await koren();
    const url = lokalniUkazIzBesedila(r, "odpri https://example.com/")!;
    const brez = await izvediLokalniUkaz(r, url, lazno().odv);
    assert.equal(brez.ok && brez.rezultat, "Odprla sem example.com v brskalniku.");
    await vklopiLazno(r);
    try {
      const l = lazno();
      const na = await izvediLokalniUkaz(r, url, l.odv);
      assert.equal(na.ok && na.rezultat, "Odprla sem example.com v brskalniku na Lininem zaslonu.");
      // N7: na Lininem zaslonu vedno v peskovniku; brez njega nic, z jasnim razlogom
      assert.match(l.zagoni[0]!.join(" "), /bwrap .*--unshare-pid .*--tmpfs .* -- \/usr\/bin\/python3 -I -c [^]*xdg-open https:\/\/example\.com\/$/);
      const b = lazno({ brez: ["bwrap"] });
      const brezP = await izvediLokalniUkaz(await koren(), url, b.odv);
      assert.match(!brezP.ok ? brezP.napaka : "", /bwrap/);
      const mapa = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "odpri prenose")!, b.odv);
      assert.match(!mapa.ok ? mapa.napaka : "", /map ne vidijo/);
      assert.equal(b.zagoni.length, 0);
    } finally { await ustaviLazno(); }
  });

  it("korak pade (prekinitev postopka): opazovanje se vseeno ustavi", async () => {
    const r = await koren();
    await vklopiLazno(r);
    try {
      const l = lazno();
      const { s, opazuj } = opazovalec();
      l.odv.opazuj = opazuj;
      await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "shrani postopek p: čakaj; nov zavihek")!, l.odv);
      await writeJson(r, "upravljanje-zaslona.json", { vklopljen: false });
      const z = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek p")!, l.odv);
      assert.equal(z.ok, false);
      assert.equal(s.opcije.length, 1);
      assert.equal(s.ustavljen, 1);
    } finally { await ustaviLazno(); }
  });

  it("dry-run se preda opazovalcu (ta ga zavrne): stari premor 0,4 s", async () => {
    const r = await koren();
    await vklopiLazno(r);
    try {
      const l = lazno();
      const premori: number[] = [];
      l.odv.pocakaj = async (ms) => void premori.push(ms);
      const { opazujSpremembe } = await import("./spremembe-zaslona.server.ts");
      const opcije: OpcijeOpazovanjaT[] = [];
      l.odv.opazuj = (o) => { opcije.push(o); return opazujSpremembe({ ...o, zajem: async () => { throw new Error("zajem v dry-runu"); } }); };
      await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "shrani postopek d: čakaj")!, l.odv);
      await writeJson(r, "upravljanje-zaslona.json", { vklopljen: true, nacin: "dry-run" });
      const z = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek d")!, l.odv);
      assert.equal(opcije[0]?.dryRun, true);
      assert.match(z.ok ? z.rezultat : z.napaka, /Počakala sem 0,4 s/);
      assert.deepEqual(premori, [400]);
    } finally { await ustaviLazno(); }
  });

  it("stikalo »videti« = Nikoli se preda opazovalcu", async () => {
    const r = await koren();
    await vklopiLazno(r);
    try {
      const l = lazno();
      const { s, opazuj } = opazovalec();
      l.odv.opazuj = opazuj;
      await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "shrani postopek v: čakaj")!, l.odv);
      await writeJson(r, "zaslon-nastavitve.json", { stopnja: "nikoli" });
      await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek v")!, l.odv);
      assert.equal(s.opcije[0]?.videti, false);
    } finally { await ustaviLazno(); }
  });

  it("opazovalec se ustavi (zajem ne dela): stari premor 0,4 s", async () => {
    const r = await koren();
    await vklopiLazno(r);
    try {
      const l = lazno();
      const premori: number[] = [];
      l.odv.pocakaj = async (ms) => void premori.push(ms);
      l.odv.opazuj = opazovalec("ustavljeno").opazuj;
      await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "shrani postopek u: čakaj")!, l.odv);
      const z = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek u")!, l.odv);
      assert.match(z.ok ? z.rezultat : "", /Počakala sem 0,4 s/);
      assert.deepEqual(premori, [400]);
    } finally { await ustaviLazno(); }
  });

  it("brez Lininega zaslona (uporabnikov zaslon) se opazovanje sploh ne zacne", async () => {
    const r = await koren();
    const l = lazno();
    const premori: number[] = [];
    l.odv.pocakaj = async (ms) => void premori.push(ms);
    const { s, opazuj } = opazovalec();
    l.odv.opazuj = opazuj;
    await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "shrani postopek n: čakaj")!, l.odv);
    const z = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "zaženi postopek n")!, l.odv);
    assert.equal(z.ok, true, JSON.stringify(z));
    assert.equal(s.opcije.length, 0);
    assert.deepEqual(premori, [400]);
  });
});

// Zamisli (»again« za zadnji ukaz, klik po imenu): OpenSky, github.com/Abhishek764/opensky @aebc0f7d72, MIT; koda in preizkusi so nasi.
describe("OpenSky (Abhishek764): »klikni <ime>« in »še enkrat« na strezniku", () => {
  const dejanj = (l: ReturnType<typeof lazno>) => l.pomocnik.filter((p) => p.ukaz === "dejanje");

  it("natanko en omogocen element s tem imenom: vprasa, klikne sele po »da«", async () => {
    const r = await koren();
    const l = lazno();
    const u = lokalniUkazIzBesedila(r, "klikni gumb Shrani")!;
    assert.equal(u?.vrsta, "klikni_ime");
    assert.equal(await brezModela(r, u, l.odv), true, "en zadetek ostane lokalno");
    const v = await izvediLokalniUkaz(r, u, l.odv);
    assert.match(v.ok ? v.rezultat : JSON.stringify(v), /^Kliknem \[push button\] »Shrani«\? Odgovorite »da«/);
    assert.ok(v.ok && v.izVirov === true, "ime elementa je podatek tujega okna");
    assert.equal(dejanj(l).length, 0, "brez »da« ni klika");
    const da = lokalniUkazIzBesedila(r, "da", v.ok ? v.rezultat : "")!;
    assert.equal(da.vrsta, "potrdi_klik");
    assert.equal((await izvediLokalniUkaz(r, da, l.odv)).ok, true);
    assert.deepEqual(dejanj(l).map((d) => [d.arg.id, d.arg.vrsta]), [["7", "klik"]]);
  });

  it("klik brez »da« se ne izvede (drugo sporocilo, »da« brez vprasanja)", async () => {
    const r = await koren();
    const l = lazno();
    const v = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni gumb Shrani")!, l.odv);
    const vpr = v.ok ? v.rezultat : "";
    assert.match(vpr, /Kliknem/);
    assert.equal(lokalniUkazIzBesedila(r, "kaj je to", vpr), null);
    assert.equal(lokalniUkazIzBesedila(r, "da", vpr)?.vrsta, "sporocilo", "vmesno sporocilo zavrze cakajoci klik: Lina pove, da vprasanje ne caka vec");
    await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni gumb Shrani")!, l.odv);
    assert.equal(lokalniUkazIzBesedila(r, "da"), null, "brez zadnjega Lininega sporocila ni potrditve");
    assert.equal(dejanj(l).length, 0);
  });

  it("nic ali vec zadetkov gre modelu (brezModela = false) in ne klikne; onemogocen ne steje, napis z istim imenom ne moti", async () => {
    const r = await koren();
    const gumb = (id: string, ime: string, dod: Record<string, unknown> = {}) => ({ id, vloga: "push button", globina: 2, ime, obseg: [310, 194, 180, 64], dejanja: ["press"], ...dod });
    const okno = { id: "1", vloga: "frame", globina: 0, ime: "zapiski.txt", obseg: [100, 100, 600, 400] };
    const primer = async (drevo: unknown[], ukaz = "klikni gumb Shrani") => {
      const l = lazno({ drevo });
      const u = lokalniUkazIzBesedila(r, ukaz)!;
      const lokalno = await brezModela(r, u, l.odv);
      const iz = await izvediLokalniUkaz(r, u, l.odv);
      return { l, lokalno, iz };
    };
    const dva = await primer([okno, gumb("7", "Shrani"), gumb("8", "Shrani")]);
    assert.equal(dva.lokalno, false, "dva gumba »Shrani« -> modelu");
    assert.equal(dva.iz.ok, false);
    assert.equal(lokalniUkazIzBesedila(r, "da", dva.iz.ok ? "" : dva.iz.napaka), null, "brez vprasanja ni cakajocega klika");
    assert.equal(dejanj(dva.l).length, 0);
    assert.equal((await primer([okno, gumb("7", "Zapri")])).lokalno, false, "nic zadetkov -> modelu");
    assert.equal((await primer([okno, gumb("7", "Shrani kot")])).lokalno, false, "samo enako ime, ne del imena");
    assert.equal((await primer([okno, gumb("7", "Shrani", { stanje: ["onemogoceno"] })])).lokalno, false, "onemogocen gumb ne steje");
    const zNapisom = await primer([okno, gumb("7", "Shrani"), { id: "9", vloga: "label", globina: 3, ime: "Shrani", obseg: [320, 200, 60, 20] }, gumb("8", "Shrani", { stanje: ["onemogoceno"] })]);
    assert.equal(zNapisom.lokalno, true, "stejejo samo omogoceni elementi s klikom");
    assert.match(zNapisom.iz.ok ? zNapisom.iz.rezultat : "", /Kliknem/);
    assert.equal((await primer([okno, gumb("7", "Geslo", { vloga: "geslo" })], "klikni polje Geslo")).lokalno, false, "polje z geslom ni v seznamu");
  });

  it("tvegano ime (»Pošlji«) ni izjema: enako vprasanje, klik sele po »da«", async () => {
    const r = await koren();
    const l = lazno({ drevo: [{ id: "1", vloga: "frame", globina: 0, ime: "Osnutek", obseg: [100, 100, 600, 400] }, { id: "5", vloga: "push button", globina: 2, ime: "Pošlji", obseg: [310, 194, 180, 64], dejanja: ["press"] }] });
    const u = lokalniUkazIzBesedila(r, "klikni gumb Pošlji")!;
    assert.equal(await brezModela(r, u, l.odv), true);
    const v = await izvediLokalniUkaz(r, u, l.odv);
    assert.match(v.ok ? v.rezultat : "", /Kliknem \[push button\] »Pošlji«\?/);
    assert.equal(dejanj(l).length, 0);
  });

  it("vrata pred branjem drevesa: izklopljeno upravljanje ali zasebno okno ne prebere drevesa; v postopku ukaza ni", async () => {
    const r = await koren();
    await writeJson(r, "upravljanje-zaslona.json", { vklopljen: false });
    const l = lazno();
    const u = lokalniUkazIzBesedila(r, "klikni gumb Shrani")!;
    assert.equal(await brezModela(r, u, l.odv), true, "razlog pove lokalna pot");
    assert.equal((await izvediLokalniUkaz(r, u, l.odv)).ok, false);
    assert.ok(!l.pomocnik.some((p) => p.ukaz === "drevo"), "izklopljeno = brez branja okna");
    const r2 = await koren();
    const z = lazno({ okna: [LINA, POSTA], sklad: ["0x12c", "0x64"] });
    const u2 = lokalniUkazIzBesedila(r2, "klikni gumb Pošlji")!;
    assert.equal(await brezModela(r2, u2, z.odv), false);
    assert.equal((await izvediLokalniUkaz(r2, u2, z.odv)).ok, false);
    assert.ok(!z.pomocnik.some((p) => p.ukaz === "drevo" || p.ukaz === "dejanje"), "zasebno okno se ne bere");
    const p = await izvediLokalniUkaz(r2, lokalniUkazIzBesedila(r2, "shrani postopek k: klikni gumb Shrani")!, lazno().odv);
    assert.match(p.ok ? "" : p.napaka, /potrebuje vaš »da«/);
  });

  it("»še enkrat« po »naslednji zavihek« pritisne iste tipke; po vpisu ne ponovi nicesar", async () => {
    const r = await koren();
    const l = lazno();
    assert.equal((await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "naslednji zavihek")!, l.odv)).ok, true);
    const se = lokalniUkazIzBesedila(r, "še enkrat");
    assert.deepEqual(se, { vrsta: "tipke", tipke: "ctrl+Tab" });
    assert.equal((await izvediLokalniUkaz(r, se!, l.odv)).ok, true);
    assert.equal(l.xd().filter((x) => x === "key --clearmodifiers ctrl+Tab").length, 2);
    assert.equal((await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "vpiši: abc")!, l.odv)).ok, true);
    assert.equal(lokalniUkazIzBesedila(r, "še enkrat"), null);
  });

  it("»še enkrat« ne ponovi nicesar po kliku, potrjenem z »da« (potrditev ne gre skozi razbiranje)", async () => {
    const r = await koren();
    const l = lazno();
    await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    const v = await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 1")!, l.odv);
    // ukaz mimo pogovora (npr. odjemalec MCP) med cakanjem na »da«
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "tipke", tipke: "ctrl+Tab" }, l.odv)).ok, true);
    const da = lokalniUkazIzBesedila(r, "da", v.ok ? v.rezultat : "")!;
    assert.equal(da?.vrsta, "potrdi_klik");
    assert.equal((await izvediLokalniUkaz(r, da, l.odv)).ok, true);
    assert.equal(lokalniUkazIzBesedila(r, "še enkrat"), null, "po kliku ni ponovitve zavihka");
  });
});
