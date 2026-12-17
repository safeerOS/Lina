/**
 * Izvedba lokalnih ukazov (lokalni-ukazi.server.ts) z laznim xdotool: ista vrata kot orodja modela, nikoli okno Line ali zasebno okno,
 * tipke samo, ko je ciljno okno res v ospredju.
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { writeJson } from "./store.server.ts";
import type { IzvajalecZaslona } from "./zaslon-naprave.server.ts";
import { izvediLokalniUkaz, lokalniUkazIzBesedila, zavrziCakajociKlik, type OdvisnostiLokalnih } from "./lokalni-ukazi.server.ts";
import { razberiLokalniUkaz as razberiLokalniUkazIzStreznika } from "./lokalni-ukazi.ts";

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

function lazno(o: { okna?: Okno[]; aktivno?: string; poAktivaciji?: string; podKazalcem?: string; sklad?: string[]; zaklenjen?: boolean; brezXdotool?: boolean; okolje?: NodeJS.ProcessEnv; poAktivacijiNaslov?: string; xdgPot?: string; drevo?: unknown[] } = {}) {
  const okna = (o.okna ?? [LINA, UREJ]).map((w) => ({ ...w }));
  const klici: string[][] = [];
  const zagoni: string[][] = [];
  const pomocnik: Array<{ ukaz: string; arg: Record<string, unknown> }> = [];
  let aktivno = o.aktivno ?? LINA.xid;
  const izvedi: IzvajalecZaslona = async (program, args) => {
    const ime = path.basename(program);
    klici.push([ime, ...args]);
    const ok = (s: string) => ({ stdout: Buffer.from(s), stderr: Buffer.alloc(0) });
    const okno = (id?: string) => okna.find((w) => w.xid === id);
    if (ime === "loginctl") return ok(o.zaklenjen ? "yes\n" : "no\n");
    if (ime === "xdg-user-dir") return ok(`${o.xdgPot ?? `${(o.okolje ?? {}).HOME ?? "/home/x"}/Prenosi`}\n`);
    if (ime === "xdotool") {
      const [u] = args;
      if (u === "getactivewindow") return ok(`${aktivno}\n`);
      if (u === "windowactivate") { aktivno = o.poAktivaciji ?? args[2]!; if (o.poAktivacijiNaslov) okno(aktivno)!.naslov = o.poAktivacijiNaslov; return ok(""); }
      if (u === "getwindowname") return okno(args[1]) ? ok(okno(args[1])!.naslov) : Promise.reject(new Error("BadWindow"));
      if (u === "getwindowpid") return okno(args[1]) ? ok(String(okno(args[1])!.pid)) : Promise.reject(new Error("BadWindow"));
      if (u === "getmouselocation") return ok(`X=500\nY=400\nSCREEN=0\nWINDOW=${o.podKazalcem ?? LINA.xid}\n`);
      if (["mousemove", "click", "key", "type"].includes(u!)) return ok("");
      throw new Error(`neznan xdotool ${args.join(" ")}`);
    }
    if (ime === "xprop") {
      if (args[0] === "-root") return ok(`_NET_CLIENT_LIST_STACKING(WINDOW): window id # ${(o.sklad ?? ["0xc8", "0x64"]).join(", ")}\n`);
      if (args[2] === "_NET_WM_STATE") return ok("_NET_WM_STATE(ATOM) = \n");
      const w = okno(args[1]);
      return w ? ok(`WM_CLASS(STRING) = "${w.razred.toLowerCase()}", "${w.razred}"\n`) : Promise.reject(new Error("BadWindow"));
    }
    if (ime === "python3") {
      const ukaz = args[2]!;
      const arg = JSON.parse(args[3]!) as Record<string, unknown>;
      pomocnik.push({ ukaz, arg });
      if (ukaz === "okno") return ok(JSON.stringify({ ok: true, bus: ":1.42", okno: "12", pid: arg.pid }));
      if (ukaz === "drevo") return ok(JSON.stringify({ ok: true, vozlisca: o.drevo ?? DREVO, prekinjeno: null }));
      if (ukaz === "dejanje") return ok(JSON.stringify({ ok: true, dejanje: "press", element: arg }));
      return ok(JSON.stringify({ ok: false, koda: "argumenti", napaka: "?" }));
    }
    if (ime === "xwininfo") return ok("  Absolute upper-left X:  100\n  Absolute upper-left Y:  100\n  Width: 600\n  Height: 400\n");
    throw new Error(`neznan program ${program}`);
  };
  const odv: OdvisnostiLokalnih = {
    izvedi,
    najdi: (ime) => (ime === "xdotool" && o.brezXdotool ? null : `/usr/bin/${ime}`),
    okolje: o.okolje ?? { DISPLAY: ":168", HOME: "/home/x", PATH: "/usr/bin" },
    windows: false,
    zazeni: async (p, a) => { zagoni.push([path.basename(p), ...a]); return true; },
    zagonProcesa: async () => "123456",
    skripta: "/lazno/lina-atspi.py",
  };
  const xd = () => klici.filter((k) => k[0] === "xdotool").map((k) => k.slice(1).join(" "));
  return { odv, klici, zagoni, xd, pomocnik };
}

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
    const da = lokalniUkazIzBesedila(r, "da")!;
    assert.equal(da.vrsta, "potrdi_klik");
    const k = await izvediLokalniUkaz(r, da, l.odv);
    assert.equal(k.ok, true, JSON.stringify(k));
    const d = l.pomocnik.filter((p) => p.ukaz === "dejanje");
    assert.equal(d.length, 1);
    assert.equal(d[0]!.arg.id, "8");
    assert.equal(d[0]!.arg.vrsta, "klik");
  });

  it("»da« po drugem sporocilu ali brez vprasanja ni potrditev", async () => {
    const r = await koren();
    const l = lazno();
    assert.equal(lokalniUkazIzBesedila(r, "da"), null);
    await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 1")!, l.odv);
    assert.equal(lokalniUkazIzBesedila(r, "kaj je to"), null);
    assert.equal(lokalniUkazIzBesedila(r, "da"), null, "vmesno sporocilo zavrze cakajoci klik");
    assert.ok(!l.pomocnik.some((p) => p.ukaz === "dejanje"));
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
    await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 1")!, a.odv);
    // lastnik preklopi na drugo okno iste aplikacije (enaki gumbi) - »pokaži na« ga veze
    const DRUGO = { xid: "400", razred: "Xed", naslov: "drugo.txt", pid: 40 };
    const b = lazno({ okna: [LINA, DRUGO], sklad: ["0x190", "0x64"] });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "pokazi", ime: "shrani" }, b.odv)).ok, true);
    const da = lokalniUkazIzBesedila(r, "da");
    assert.equal(da?.vrsta, "potrdi_klik");
    const k = await izvediLokalniUkaz(r, da!, b.odv);
    assert.match(k.ok ? "" : k.napaka, /zamenjalo/);
    assert.ok(!b.pomocnik.some((p) => p.ukaz === "dejanje") && !a.pomocnik.some((p) => p.ukaz === "dejanje"));
  });

  it("»da« po 60 s ali po sporocilu s priponko ni potrditev", async () => {
    const r = await koren();
    const l = lazno();
    await izvediLokalniUkaz(r, { vrsta: "stevilke" }, l.odv);
    await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 1")!, l.odv);
    zavrziCakajociKlik(r);
    assert.equal(lokalniUkazIzBesedila(r, "da"), null);
    await izvediLokalniUkaz(r, lokalniUkazIzBesedila(r, "klikni 1")!, l.odv);
    const prej = Date.now;
    Date.now = () => prej() + 61_000;
    try {
      assert.equal(lokalniUkazIzBesedila(r, "da"), null);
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
    assert.ok(med.includes("getactivewindow"), "po aktivaciji preveri ospredje");
    assert.ok(med.includes("getwindowname 200"), "in znova prebere naslov okna");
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

  it("drsenje: pod kazalcem nad dovoljenim oknom; nad Lino kazalec na sredino okna pod njo", async () => {
    const r = await koren();
    const a = lazno({ podKazalcem: UREJ.xid });
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "drsi", dy: 600 }, a.odv)).ok, true);
    assert.ok(a.xd().includes("click --repeat 6 --delay 15 5"));
    assert.ok(!a.xd().some((x) => x.startsWith("mousemove")));
    const b = lazno();
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "drsi", dy: -200 }, b.odv)).ok, true);
    assert.ok(b.xd().includes("mousemove 400 300"));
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

  it("odpri mapo prek xdg-user-dir in xdg-open (samo v domaci mapi); program brez lupine", async () => {
    const r = await koren();
    const l = lazno();
    assert.equal((await izvediLokalniUkaz(r, { vrsta: "odpri", kaj: "prenosi" }, l.odv)).ok, true);
    assert.deepEqual(l.zagoni[0], ["xdg-open", "/home/x/Prenosi"]);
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
});
