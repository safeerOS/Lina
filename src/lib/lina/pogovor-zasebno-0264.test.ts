/**
 * Pregled 0.2.64 (pogovor 0, 1, 2, 7; nadgradnja 1): zasebna vsebina ne gre v oblak po NOBENI poti (glavni model, svetovalci, povzetek,
 * spomin, cilj naloge), tudi ko izvirno oznaceno sporocilo ze pade iz okna, pogovor pa se ob tem nikoli ne zatakne. »samodejno« kot prej.
 * Vsa omrezja so lazna: `oblak` so telesa VSEH zahtev razen lokalnega modela (127.0.0.1). Lazni model odgovori z ZASEBNO natanko takrat, ko je
 * v vhodu videl ZASEBNO. Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, describe, it } from "node:test";
import ts from "typescript";
import { asistentPogovor, posodobiPovzetek, ustaviPogovor, type SporociloAsistenta } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { izberiModelPogovora, shraniKljucAsistentke, shraniLastniStreznik } from "./keys.server.ts";
import type { OdvisnostiLokalnih } from "./lokalni-ukazi.server.ts";
import { nadaljujArhiviranPogovor, novPogovor, seznamPogovorov } from "./pogovori-arhiv.server.ts";
import { GLAVA_POSTE } from "./posta-pogovor.server.ts";
import { izmenjajSinhron, NADOMESTEK_PODATKA, ZMOZNOST_PODATEK } from "./sinhron-telefon.server.ts";
import { isci, zapriVseSpominBaze } from "./spomin-baza.server.ts";
import { SEJA_ASISTENTA } from "./spomin-pogovor.server.ts";
import { dodatekLH } from "./ucenje-lh-dodatek.server.ts";
import { nastaviNalagalnikZaPreizkus } from "./ucenje-lh-vrata.server.ts";
import { prekliciPrivolitve, zabeleziPrivolitev, zasebnoVOblakDovoljeno } from "./zasebno-varovala.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-zasebno-0264-"));
after(() => zapriVseSpominBaze());
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const mapa = () => mkdtempSync(path.join(KOREN, "d-"));
process.env.LINA_DATA = mapa(); // meje porabe in dnevnik filtra nikoli v prave podatke
process.env.HOME = mapa(); // delovna mapa naloge (~/Lina-naloge) in programi svetovalcev
const praviFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = praviFetch;
  nastaviNalagalnikZaPreizkus(null);
});
const NI_LINUX = process.platform !== "linux" ? "dodatek za ucenje je samo za Linux" : false;

const NIKOLI = { samodejno: true, zasebnoLokalno: true, prvi: {} };
const VPRASAJ = { samodejno: true, vprasajZasebno: true, prvi: {} };
type Nacin = "samodejno" | "nikoli" | "vprasaj";
const OPOMBA = /Zasebnih delov tega pogovora[^)]*nisem poslala v oblak/;
const PRIPONKA = [{ ime: "izvid.txt", vrsta: "text/plain", podatki: Buffer.from("V izvidu je zapis ZASEBNO-DATOTEKA.").toString("base64") }];

/** Lastnik z oblacnim modelom za pogovor in po zelji z lokalnim (samo za zasebno). */
async function priprava(nacin: Nacin, lokalni: boolean, dolzina = 60) {
  const root = mapa();
  process.env.LINA_DATA = root;
  const token = await setupOwner("geslo-test-1234", root);
  await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
  await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
  if (lokalni) await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: false }, token, root);
  if (nacin !== "samodejno") writeFileSync(path.join(root, "izbira-mozganov.json"), JSON.stringify(nacin === "nikoli" ? NIKOLI : VPRASAJ));
  const t = { root, token, oblak: [] as string[], lokalno: [] as string[], dolzina, zadnje: null as Awaited<ReturnType<typeof asistentPogovor>> | null };
  globalThis.fetch = (async (u: unknown, init?: RequestInit) => {
    const telo = String(init?.body ?? "");
    (String(u).includes("127.0.0.1") ? t.lokalno : t.oblak).push(telo);
    const content = telo.includes("ZASEBNO") ? `ZASEBNO-NADALJEVANJE. ${"Razlaga. ".repeat(t.dolzina)}` : "Navaden odgovor.";
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
  const reci = async (b: string, priponke?: unknown, odv?: OdvisnostiLokalnih) => (t.zadnje = await asistentPogovor(b, token, root, priponke, undefined, undefined, undefined, false, true, true, odv));
  return { ...t, t, reci };
}
type Tek = Awaited<ReturnType<typeof priprava>>;
const zgodovina = (root: string) => JSON.parse(readFileSync(path.join(root, "asistent.json"), "utf8")) as SporociloAsistenta[];
const zapisi = (root: string, z: unknown[]) => writeFileSync(path.join(root, "asistent.json"), JSON.stringify(z));
const ura = (i: number) => new Date(Date.now() - 3_600_000 + i * 1000).toISOString();
/** [n] kratkih sporocil, ki jih je ta razlicica zapisala kot navadna. */
const navadna = (n: number, od = 100): SporociloAsistenta[] => Array.from({ length: n }, (_, i) => ({ vloga: i % 2 ? "lina" : "lastnik", besedilo: `Navadno ${i}.`, cas: ura(od + i), zasebno: false }));
/** Zapis, kot ga pozna 0.2.63 (tudi po njeni sinhronizaciji): brez odlocitve `zasebno`. */
const kot0263 = (z: readonly SporociloAsistenta[]) => z.map(({ zasebno: _zasebno, samoPrikaz: _samoPrikaz, ...s }) => s);
/** Linina sporocila brez odlocitve: racunalnik jih ne sme zapisati (velja kot zasebno, a pogovor po nepotrebnem izgubi). */
const brezOdlocitve = (root: string) => zgodovina(root).filter((s) => s.vloga === "lina" && typeof s.zasebno !== "boolean" && !s.izVirov && !s.izPriponke && !s.besedilo.startsWith(GLAVA_POSTE));

/** Lazen dodatek za ucenje: »Nauči se ...« shrani enoto, »ja« je odgovor v uri. */
function ucniDodatek() {
  const d = mapa();
  chmodSync(d, 0o755);
  writeFileSync(path.join(d, "dodatek.mjs"), `import { createInterface } from "node:readline";
const it = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const z = JSON.parse((await it.next()).value);
const o = /^Nauči/.test(z.podatki.besedilo) ? "Shranila sem enoto ZASEBNO-LINA." : null;
process.stdout.write(JSON.stringify({ v: 1, vrsta: "odgovor", izid: z.dejanje === "pogovor" ? { odgovor: o, odsek: "" } : o }) + "\\n");
process.stdin.destroy();`);
  chmodSync(path.join(d, "dodatek.mjs"), 0o644);
  nastaviNalagalnikZaPreizkus(async () => ({ ucenjeLH: dodatekLH({ mapa: d, lastnik: process.getuid!(), odMape: d }) }));
}

type Vir = "priponka" | "ucna ura" | "posta" | "telefon";
const VIRI: Vir[] = ["priponka", "ucna ura", "posta", "telefon"];
/** Zasebna vsebina pride v pogovor po pravi poti; kjer nacin brez lokalnega modela tega ne dovoli, je v zgodovini od prej. */
async function dodajVir(vir: Vir, t: Tek, smeModel: boolean): Promise<void> {
  if (vir === "ucna ura") {
    ucniDodatek();
    await t.reci("Nauči se postopka:\n1. ZASEBNO-LASTNIK prvi.\n2. Drugi.");
  } else if (vir === "telefon") {
    await izmenjajSinhron({
      rev: 0, klici: [], navodila: null, zmoznosti: [ZMOZNOST_PODATEK],
      pogovor: [{ vloga: "lastnik", besedilo: "Preberi izvid ZASEBNO-LASTNIK.", cas: ura(0) }, { vloga: "lina", besedilo: "V izvidu piše ZASEBNO-LINA.", cas: ura(1), podatek: true }],
    }, t.root);
  } else if (vir === "priponka" && smeModel) {
    await t.reci("Preberi izvid ZASEBNO-LASTNIK.", PRIPONKA);
  } else {
    const lina = vir === "posta" ? { besedilo: `${GLAVA_POSTE}\nAna: ZASEBNO-LINA.`, izVirov: true as const } : { besedilo: "V izvidu piše ZASEBNO-LINA.", izPriponke: true as const };
    zapisi(t.root, [{ vloga: "lastnik", besedilo: `Preberi ZASEBNO-LASTNIK.${vir === "priponka" ? "\n📎 izvid.txt" : ""}`, cas: ura(0) }, { vloga: "lina", cas: ura(1), ...lina }]);
  }
  assert.ok(zgodovina(t.root).some((s) => s.besedilo.includes("ZASEBNO")), `${vir}: vir je v pogovoru`);
}

describe("zasebno nikoli v oblak: vsi viri, nacini in poti", { skip: NI_LINUX, concurrency: 1 }, () => {
  for (const [ime, nacin, lokalni, privolitev] of [
    ["nikoli z lokalnim modelom", "nikoli", true, false],
    ["nikoli brez lokalnega modela", "nikoli", false, false],
    ["vprasaj z lokalnim modelom, brez privolitve", "vprasaj", true, false],
    ["vprasaj, privolitev dana in nato preklicana", "vprasaj", false, true],
  ] as const) {
    for (const vir of VIRI) {
      it(`${ime}: ${vir}`, async () => {
        const t = await priprava(nacin, lokalni);
        if (privolitev) zabeleziPrivolitev(t.root, "pogovor");
        await dodajVir(vir, t, lokalni || privolitev);
        const smeModel = lokalni || privolitev;
        if (smeModel) {
          // odgovor zasebnega obrata: model je zasebni del videl
          await t.reci("Razloži podrobno.");
          const z = zgodovina(t.root);
          assert.match(z.at(-1)!.besedilo, /ZASEBNO-NADALJEVANJE/, "model je dobil zasebni del (preizkus meri pravo pot)");
          assert.deepEqual(brezOdlocitve(t.root), [], "vsak odgovor racunalnika ima odlocitev");
        }
        if (privolitev) {
          assert.match(t.oblak.join(), /ZASEBNO/, "s privolitvijo sme v oblak");
          prekliciPrivolitve(t.root);
          t.oblak.length = 0;
        }
        // 1) izvirno oznaceno sporocilo je se v oknu; vsako navadno sporocilo dobi odgovor (»vprasaj« enkrat prej vprasa)
        for (let i = 0; i < 2; i++) {
          const r = await t.reci(`Koliko je ura na Japonskem ${i}?`);
          const vprasano = nacin === "vprasaj" && !lokalni && i === 0;
          assert.equal(r.ok, !vprasano, r.sporocilo);
          assert.equal(Boolean(r.privolitev), vprasano);
        }
        // 2) izvirno oznaceno sporocilo pade iz zadnjih 20 (in iz okna), odgovor zasebnega obrata je se v oknu
        const z = zgodovina(t.root);
        const vir1 = z.findIndex((s) => s.vloga === "lina" && s.besedilo.includes("ZASEBNO"));
        const ostane = z.slice(0, vir1 + (smeModel ? 3 : 1));
        zapisi(t.root, [...ostane, ...navadna(21 - (ostane.length - vir1))]);
        t.t.lokalno.length = 0;
        const r = await t.reci("Kaj naj delam za vikend?");
        assert.equal(r.ok, true, r.sporocilo);
        assert.equal(r.zgodovina.filter((s) => OPOMBA.test(s.besedilo)).length <= 1, true, "opomba najvec enkrat na pogovor");
        // 3) povzetek starejsega pogovora in naslednji obrat z njim (dolga navadna sporocila: zasebni obrati so izpadli iz okna)
        const dolga = navadna(8, 200).map((s) => ({ ...s, besedilo: `${s.besedilo} ${"x".repeat(1500)}` }));
        for (const ponudnik of ["custom", "openrouter"]) {
          await posodobiPovzetek(t.root, [...zgodovina(t.root), ...dolga], { provider: ponudnik, model: "m", key: "sk-izmisljen-kljuc-povzetka-0001" }, async (c) => {
            t.oblak.push(c.text); // povzetek gre pozneje v oblacni poziv, zato ne sme nositi zasebnega niti, ce ga dela lokalni model
            return { ok: true, text: `Povzetek ${c.text.includes("ZASEBNO") ? "ZASEBNO" : "navaden"}.` };
          });
        }
        await t.reci("Povej mi šalo.");
        // 4) nov pogovor in sorodno vprasanje: priklic iz spomina
        await novPogovor(t.token, t.root);
        const n = await t.reci("Kaj piše v izvidu in kako poteka postopek ZLAGANJA?");
        assert.equal(n.ok, true, n.sporocilo);
        assert.ok(t.oblak.length >= 2, "oblacni model je bil klican");
        assert.doesNotMatch(t.oblak.join("\n"), /ZASEBNO/, "zasebno je slo v oblak");
        assert.deepEqual(brezOdlocitve(t.root), []);
      });
    }
  }

  it("samodejno: vsi viri gredo modelu kot prej (preizkus meri pravo pot)", async () => {
    for (const vir of VIRI) {
      const t = await priprava("samodejno", false);
      await dodajVir(vir, t, true);
      const r = await t.reci("Razloži podrobno.");
      assert.equal(r.ok, true, r.sporocilo);
      assert.match(t.oblak.join(), /ZASEBNO-(LINA|DATOTEKA|NADALJEVANJE)/, vir);
      assert.doesNotMatch(r.zgodovina.map((s) => s.besedilo).join(), OPOMBA, vir);
      assert.equal(r.zgodovina.some((s) => s.vloga === "lina" && s.besedilo.includes("NADALJEVANJE") && s.izVirov), false, `${vir}: samodejno ne dobi oznake podatka (naloge in brezplacni model kot prej)`);
    }
  });

  it("preklop s »samodejno« na »nikoli« sredi pogovora: prejsnji zasebni obrati, stari povzetek in spomin ne gredo v oblak", async () => {
    const t = await priprava("samodejno", false);
    await dodajVir("priponka", t, true);
    await t.reci("Razloži podrobno.");
    writeFileSync(path.join(t.root, "asistent-povzetek.json"), JSON.stringify({ do: ura(-5), doStevilo: 1, besedilo: "Lastnik je poslal ZASEBNO-LASTNIK." }));
    const s = await t.reci("Kaj piše v povzetku?");
    assert.equal(s.ok, true);
    assert.match(t.oblak.at(-1)!, /ZASEBNO-LASTNIK/, "samodejno: povzetek kot prej");
    writeFileSync(path.join(t.root, "izbira-mozganov.json"), JSON.stringify(NIKOLI));
    t.oblak.length = 0;
    const r = await t.reci("Kaj piše v izvidu, ki sem ga dal prebrati?");
    assert.equal(r.ok, true, r.sporocilo);
    assert.equal(t.oblak.length, 1);
    assert.doesNotMatch(t.oblak.join(), /ZASEBNO/);
    // isto za vse vire; ucna ura pri »samodejno« nima oznake podatka, odlocitev pa mora imeti
    for (const vir of VIRI) {
      const u = await priprava("samodejno", false);
      await dodajVir(vir, u, true);
      writeFileSync(path.join(u.root, "izbira-mozganov.json"), JSON.stringify(NIKOLI));
      u.oblak.length = 0;
      assert.equal((await u.reci("Povej mi šalo.")).ok, true, vir);
      await novPogovor(u.token, u.root);
      await u.reci("Kaj piše v izvidu in kako poteka postopek ZLAGANJA?");
      assert.equal(u.oblak.length, 2, vir);
      assert.doesNotMatch(u.oblak.join(), /ZASEBNO/, vir);
    }
  });

  it("svetovalci kot možgani: dobijo pogovor brez zasebnih delov, tudi lastnikovih in zunaj okna glavnega modela", async () => {
    const sv = await import("./svetovalec-mozgani.server.ts");
    const { izberiSvetovalce } = await import("./svetovalec.server.ts");
    const bin = mapa();
    writeFileSync(path.join(bin, "claude"), "", { mode: 0o755 });
    const pot = process.env.PATH;
    try {
      for (const nacin of ["nikoli", "vprasaj", "samodejno"] as const) {
        const t = await priprava(nacin, false);
        process.env.PATH = bin;
        const pozivi: string[] = [];
        sv.nastaviZagonZaPreizkus(async (_u, args, _c, _e, m) => (pozivi.push([...args, m?.vhod ?? ""].join("\n")), "Odgovor svetovalca."));
        writeFileSync(path.join(t.root, "svetovalec-narocnina"), "");
        await izberiSvetovalce(["claude"], t.root);
        await sv.svetovalecMozganiLastnik(t.token, { vklop: true }, t.root);
        zapisi(t.root, [
          { vloga: "lastnik", besedilo: "Preberi moj izvid ZASEBNO-LASTNIK.\n📎 izvid.txt", cas: ura(0) },
          { vloga: "lina", besedilo: "Izvid: ZASEBNO-LINA.", cas: ura(1), izPriponke: true },
          { vloga: "lastnik", besedilo: "ZASEBNO-LASTNIK ucni korak", cas: ura(2), izVirov: true },
          { vloga: "lina", besedilo: "ZASEBNO-LINA korak je pravilen.", cas: ura(3), izVirov: true },
          ...navadna(4).map((s) => ({ ...s, besedilo: `${s.besedilo} ${"x".repeat(1100)}` })),
        ]);
        if (nacin === "vprasaj") assert.ok((await t.reci("Kaj naj delam za vikend?")).privolitev, "»vprasaj« enkrat vprasa");
        const r = await t.reci("Kaj naj delam za vikend?");
        assert.equal(r.ok, true, `${nacin}: ${r.sporocilo}`);
        assert.equal(pozivi.length, 1, nacin);
        if (nacin === "samodejno") assert.match(pozivi[0]!, /ZASEBNO-LASTNIK/, "samodejno: lastnikova sporocila kot prej");
        else assert.doesNotMatch(pozivi[0]!, /ZASEBNO/, nacin);
        assert.match(pozivi[0]!, /Navadno 0/, "navadni del pogovora ostane");
        assert.doesNotMatch(t.oblak.join(), /ZASEBNO/);
      }
    } finally {
      process.env.PATH = pot;
      sv.nastaviZagonZaPreizkus(undefined);
    }
  });

  it("cilj naloge iz prejsnjih lastnikovih sporocil: zasebnega ne vzame", async () => {
    const { seznamProjektov } = await import("./projekt.server.ts");
    const { orkestrator } = await import("./orkestrator.server.ts");
    for (const nacin of ["nikoli", "samodejno"] as const) {
      const t = await priprava(nacin, false);
      const prejFetch = globalThis.fetch;
      globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: "Zdaj jo sprožam: izid bo v mapi." }, finish_reason: "stop" }] }), { status: 200 })) as typeof fetch;
      try {
        zapisi(t.root, [
          { vloga: "lastnik", besedilo: "Uredi preglednico z izvidi in shrani povzetek ZASEBNO-LASTNIK v mapo.", cas: ura(0), izVirov: true },
          { vloga: "lina", besedilo: "V redu.", cas: ura(1) },
        ]);
        await t.reci("No, začni že s tem");
      } finally {
        globalThis.fetch = prejFetch;
      }
      const cilji = JSON.stringify(await seznamProjektov(t.root, []));
      for (const n of await orkestrator(t.root).seznam()) await orkestrator(t.root).ustavi(n.id); // naloga v ozadju ne sme klicati modela naslednjega preizkusa
      if (nacin === "samodejno") assert.match(cilji, /ZASEBNO-LASTNIK/, "samodejno kot prej (preizkus meri pravo pot)");
      else assert.doesNotMatch(cilji, /ZASEBNO/);
    }
  });
});

describe("pogovor se zaradi zasebnega nikoli ne zatakne", { skip: NI_LINUX, concurrency: 1 }, () => {
  /** Namizje z enim oknom (Xed); brez pravega zaslona. */
  const xed: OdvisnostiLokalnih = (() => {
    const okna = [{ xid: "200", razred: "Xed", naslov: "ZASEBNO-NASLOV.txt", pid: 20 }, { xid: "100", razred: "Lina", naslov: "Lina", pid: 10 }];
    let aktivno = "100";
    return {
      izvedi: async (program: string, args: string[]) => {
        const ok = (s: string) => ({ stdout: Buffer.from(s), stderr: Buffer.alloc(0) });
        const okno = okna.find((w) => w.xid === args[1])!;
        const ime = path.basename(program);
        if (ime === "busctl") return ok(args.at(-1) === "ListNames" ? 'as 1 "org.freedesktop.DBus"\n' : "b false\n");
        if (ime === "loginctl") return ok("no\n");
        if (ime === "xprop") return args[0] === "-root" ? ok(`_NET_CLIENT_LIST_STACKING(WINDOW): window id # ${okna.map((w) => `0x${Number(w.xid).toString(16)}`).join(", ")}\n`) : ok(`WM_CLASS(STRING) = "x", "${okno.razred}"\n`);
        if (args[0] === "getactivewindow") return ok(aktivno);
        if (args[0] === "windowactivate") { aktivno = args[2]!; return ok(""); }
        return ok(args[0] === "getwindowname" ? okno.naslov : String(okno.pid));
      },
      najdi: (i: string) => `/usr/bin/${i}`, okolje: { DISPLAY: ":168", HOME: "/home/x", PATH: "/usr/bin", XDG_RUNTIME_DIR: "/run/user/x" }, windows: false, zagonProcesa: async () => "1",
    } as OdvisnostiLokalnih;
  })();

  it("nikoli brez lokalnega modela: po uri, preklopu okna, novicah in starem telefonu gre navadno sporocilo naprej, opomba enkrat", async () => {
    const sprozilci: Record<string, (t: Tek) => Promise<unknown>> = {
      ura: (t) => (ucniDodatek(), t.reci("Nauči se postopka:\n1. ZASEBNO-LASTNIK prvi.\n2. Drugi.")),
      "preklop okna": (t) => t.reci("preklopi na xed", undefined, xed),
      novice: async (t) => zapisi(t.root, [{ vloga: "lastnik", besedilo: "Kaj je novega?", cas: ura(0) }, { vloga: "lina", besedilo: "Naslov ZASEBNO-VIR.", cas: ura(1), izVirov: true }]),
      "star telefon": (t) => izmenjajSinhron({ rev: 0, klici: [], navodila: null, zmoznosti: [], pogovor: [{ vloga: "lastnik", besedilo: "ZASEBNO-LASTNIK?", cas: ura(0) }, { vloga: "lina", besedilo: "ZASEBNO-LINA.", cas: ura(1) }] }, t.root),
    };
    for (const [ime, sprozi] of Object.entries(sprozilci)) {
      const t = await priprava("nikoli", false);
      await sprozi(t);
      assert.ok(zgodovina(t.root).some((s) => s.besedilo.includes("ZASEBNO")), `${ime}: sprozilec je v pogovoru`);
      const pred = zgodovina(t.root).length;
      for (let i = 0; i < 3; i++) {
        const r = await t.reci(`Povej mi šalo ${i}.`);
        assert.equal(r.ok, true, `${ime} ${i}: ${r.sporocilo}`);
        assert.equal(OPOMBA.test(r.zgodovina.at(-1)!.besedilo), i === 0, `${ime} ${i}: opomba samo prvic`);
      }
      assert.equal(zgodovina(t.root).length, pred + 6, ime);
      assert.equal(t.oblak.length, 3, `${ime}: ${t.oblak.map((b) => b.slice(0, 120) + " ... " + b.slice(-120)).join("\n")}`);
      assert.doesNotMatch(t.oblak.join(), /ZASEBNO/, ime);
      assert.match(t.oblak[2]!, /Povej mi šalo 0/, `${ime}: navadni obrati ostanejo v pogovoru`);
    }
  });

  it("naslov okna iz lokalnega ukaza ne gre v oblak, a zanj Lina ne vprasa in pogovora ne preda lokalnemu modelu", async () => {
    for (const [nacin, lokalni] of [["vprasaj", false], ["nikoli", true]] as const) {
      const t = await priprava(nacin, lokalni);
      await t.reci("preklopi na xed", undefined, xed);
      const r = await t.reci("Povej mi šalo.");
      assert.equal(r.ok, true, `${nacin}: ${r.sporocilo}`);
      assert.deepEqual([t.oblak.length, t.lokalno.length], [1, 0], nacin);
      assert.doesNotMatch(t.oblak.join(), /ZASEBNO/);
    }
  });

  it("vprasaj brez privolitve: vprasa enkrat, nato naprej brez zasebnih delov; ob novi zasebni vsebini vprasa znova", async () => {
    const t = await priprava("vprasaj", false);
    await dodajVir("telefon", t, false);
    const a = await t.reci("Povej mi šalo.");
    assert.equal(a.ok, false);
    assert.ok(a.privolitev);
    const b = await t.reci("Povej mi šalo.");
    assert.equal(b.ok, true, b.sporocilo);
    assert.match(b.zgodovina.at(-1)!.besedilo, OPOMBA);
    assert.equal((await t.reci("Še eno.")).ok, true);
    await izmenjajSinhron({ rev: 0, klici: [], navodila: null, zmoznosti: [ZMOZNOST_PODATEK], pogovor: [{ vloga: "lina", besedilo: "Druga priponka ZASEBNO-LINA.", cas: new Date().toISOString(), podatek: true }] }, t.root);
    assert.ok((await t.reci("Povej vic.")).privolitev, "nova zasebna vsebina = novo vprasanje");
    assert.doesNotMatch(t.oblak.join(), /ZASEBNO/);
    // privolitev: zasebni deli gredo in opombe ni vec
    zabeleziPrivolitev(t.root, "pogovor");
    const s = await t.reci("Razloži podrobno.");
    assert.equal(s.ok, true);
    assert.match(t.oblak.at(-1)!, /ZASEBNO-LINA/);
    assert.doesNotMatch(s.zgodovina.at(-1)!.besedilo, OPOMBA);
  });

  it("nikoli z lokalnim modelom, ki ne dela: v oblak nic, sporocilo pove izhod (nov pogovor)", async () => {
    const t = await priprava("nikoli", true);
    await dodajVir("telefon", t, false);
    const prej = globalThis.fetch;
    globalThis.fetch = (async (u: unknown, init?: RequestInit) => {
      if (String(u).includes("127.0.0.1")) throw new TypeError("fetch failed");
      return prej(u as string, init);
    }) as typeof fetch;
    const r = await t.reci("Povej mi šalo.");
    assert.equal(r.ok, false);
    assert.match(r.sporocilo, /nov pogovor/i);
    assert.equal(t.oblak.length, 0);
  });
});

describe("zapis brez odlocitve je zaseben: 0.2.63, vrnitev nanjo, arhiv, »Ustavi« in stari spomin", { concurrency: 1 }, () => {
  /** Pogovor 0.2.63 v nacinu »nikoli« z lokalnim modelom: oznacena je samo priponka, odgovori iz nje in ucna ura ne. */
  const stari = (): SporociloAsistenta[] => [
    { vloga: "lastnik", besedilo: "Preberi izvid.\n📎 izvid.txt", cas: ura(0) },
    { vloga: "lina", besedilo: "V izvidu piše ZASEBNO-LINA.", cas: ura(1), izPriponke: true },
    { vloga: "lastnik", besedilo: "Razloži podrobno ZASEBNO-LASTNIK.", cas: ura(2) },
    { vloga: "lina", besedilo: "ZASEBNO-NADALJEVANJE podrobno.", cas: ura(3) },
  ];
  const staraNavadna = (n: number) => kot0263(navadna(n, 10));
  /** 14 navadnih vprasanj: star zasebni zapis se ne vrne v okno niti takrat, ko izvirno oznaceno sporocilo ze izpade. */
  async function navadnaVprasanja(t: Tek, ime: string, vprasa = false) {
    for (let i = 0; i < 14; i++) {
      const r = await t.reci(`Kaj naj skuham ${i}?`);
      if (vprasa && i === 0) { assert.ok(r.privolitev, `${ime}: enkrat vprasa`); continue; }
      assert.equal(r.ok, true, `${ime} ${i}: ${r.sporocilo}`);
    }
    assert.ok(t.oblak.length > 0, `${ime}: oblacni model je bil klican`);
    assert.doesNotMatch(t.oblak.join("\n"), /ZASEBNO/, ime);
    assert.match(t.oblak.at(-1)!, /Kaj naj skuham 12\?/, `${ime}: navadni obrati ostanejo v pogovoru`);
    assert.equal(zgodovina(t.root).filter((s) => OPOMBA.test(s.besedilo)).length <= 1, true, `${ime}: opomba enkrat`);
  }

  for (const [ime, nacin, lokalni] of [["nikoli brez lokalnega modela", "nikoli", false], ["nikoli z lokalnim modelom", "nikoli", true], ["vprasaj", "vprasaj", false]] as const) {
    it(`${ime}: pogovor, ki ga je zapisala 0.2.63`, async () => {
      const zapisiStarega: Record<string, SporociloAsistenta[]> = {
        "vir v pogovoru": [...stari(), ...staraNavadna(4)],
        "vir izpade iz zadnjih 20": [...stari(), ...staraNavadna(18)],
        "vir je 0.2.63 ze odrezala": [...stari().slice(2), ...staraNavadna(4)],
        "ucna ura brez oznake": [{ vloga: "lastnik", besedilo: "ja, najprej ZASEBNO-LASTNIK", cas: ura(0) }, { vloga: "lina", besedilo: "Prav. ZASEBNO-LINA korak 2?", cas: ura(1) }],
      };
      for (const [kaj, z] of Object.entries(zapisiStarega)) {
        const t = await priprava(nacin, lokalni);
        zapisi(t.root, z);
        await navadnaVprasanja(t, `${ime}, ${kaj}`, nacin === "vprasaj" && kaj === "vir v pogovoru"); // vpraša samo za vir med zadnjimi 20
      }
    });

    it(`${ime}: vrnitev na 0.2.63 in nadaljevan stari pogovor iz arhiva`, async () => {
      const t = await priprava("nikoli", true);
      await t.reci("Preberi izvid ZASEBNO-LASTNIK.", PRIPONKA);
      for (let i = 0; i < 3; i++) await t.reci(`Razloži podrobno ${i} ZASEBNO-LASTNIK.`);
      assert.doesNotMatch(t.oblak.join(), /ZASEBNO/);
      const vrnjeni = kot0263(zgodovina(t.root));
      assert.equal(vrnjeni.filter((s) => /ZASEBNO-NADALJEVANJE/.test(s.besedilo)).length, 4, "odgovor na priponko in trije iz nje");
      for (const arhiv of [false, true]) {
        const u = await priprava(nacin, lokalni);
        zapisi(u.root, vrnjeni);
        if (arhiv) {
          await novPogovor(u.token, u.root);
          assert.equal((await nadaljujArhiviranPogovor(u.token, (await seznamPogovorov(u.token, u.root))[0]!.id, u.root)).ok, true);
        }
        await navadnaVprasanja(u, `${ime}, arhiv ${arhiv}`, nacin === "vprasaj");
      }
    });
  }

  it("samodejno: star zapis brez odlocitve gre modelu kot prej", async () => {
    const t = await priprava("samodejno", false);
    zapisi(t.root, [...stari(), ...staraNavadna(4)]);
    await t.reci("Kaj naj skuham?");
    assert.match(t.oblak.join(), /ZASEBNO-NADALJEVANJE/);
    assert.match(t.oblak.join(), /Navadno 0/);
  });

  /** Model (lokalni ali oblacni) odgovarja po delih, lastnik vmes pritisne »Ustavi«; vrne zadnje sporocilo pogovora. */
  async function ustavljen(t: Tek, vprasanje: string, delec: string): Promise<SporociloAsistenta> {
    const navaden = globalThis.fetch;
    const enc = new TextEncoder();
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      let i = 0;
      return new Response(new ReadableStream<Uint8Array>({
        start(c) { init?.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError"))); },
        async pull(c) {
          if (i >= 12) return void (await new Promise(() => undefined));
          c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: `${delec} ${i} in razlaga. ` } }] })}\n\n`));
          i += 1;
          await new Promise((r) => setTimeout(r, 5));
          if (i === 10) void ustaviPogovor(t.token, t.root);
        },
      }), { status: 200, headers: { "content-type": "text/event-stream" } });
    }) as typeof fetch;
    try {
      await t.reci(vprasanje);
    } finally {
      globalThis.fetch = navaden;
    }
    return zgodovina(t.root).at(-1)!;
  }
  it("»Ustavi« med odgovorom lokalnega modela v zasebnem obratu: delni odgovor je zaseben in nikoli ne gre v oblak", async () => {
    const t = await priprava("nikoli", true, 1);
    await t.reci("Preberi izvid ZASEBNO-LASTNIK.", PRIPONKA);
    const delni = await ustavljen(t, "Razloži podrobno.", "Izvid pravi ZASEBNO-DELNO");
    assert.match(delni.besedilo, /ZASEBNO-DELNO 0[\s\S]*Ustavljeno/, "delno besedilo ostane v pogovoru");
    assert.equal(delni.zasebno, true);
    await navadnaVprasanja(t, "po Ustavi");
  });
  it("»Ustavi« v navadnem obratu: delni odgovor ostane navaden in ga naslednji oblacni poziv ima", async () => {
    const t = await priprava("nikoli", true);
    await izberiModelPogovora({ provider: "custom", model: "auto" }, t.token, t.root); // po delih odgovarja lasten streznik
    const delni = await ustavljen(t, "Povej mi recept.", "Moko presejemo");
    assert.match(delni.besedilo, /Moko presejemo 0[\s\S]*Ustavljeno/);
    assert.equal(delni.zasebno, false);
    await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, t.token, t.root);
    await t.reci("Nadaljuj.");
    assert.match(t.oblak.at(-1)!, /Moko presejemo/);
  });

  /** Baza spomina, kot jo je ustvarila 0.2.63: brez stolpca navadno, zasebna besedila v celoti. */
  async function starSpomin(root: string) {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(path.join(root, "spomin.sqlite"));
    db.exec(`CREATE TABLE obrati (id INTEGER PRIMARY KEY AUTOINCREMENT, seja TEXT NOT NULL, vloga TEXT NOT NULL, besedilo TEXT NOT NULL, cas INTEGER NOT NULL);
      CREATE TABLE seje (seja TEXT PRIMARY KEY, zadnji_cas INTEGER NOT NULL, stevilo_obratov INTEGER NOT NULL CHECK (stevilo_obratov >= 0));
      CREATE VIRTUAL TABLE obrati_fts USING fts5(besedilo, content='obrati', content_rowid='id', tokenize='unicode61 remove_diacritics 2');`);
    for (const [vloga, besedilo] of [["uporabnik", "Kaj piše v izvidu ZASEBNO-LASTNIK?"], ["lina", "V izvidu piše ZASEBNO-SPOMIN."], ["uporabnik", "Razloži izvid."], ["lina", "ZASEBNO-NADALJEVANJE o izvidu."]] as const) {
      const id = db.prepare("INSERT INTO obrati (seja, vloga, besedilo, cas) VALUES ('asistent', ?, ?, ?)").run(vloga, besedilo, Date.now() - 86_400_000).lastInsertRowid;
      db.prepare("INSERT INTO obrati_fts (rowid, besedilo) VALUES (?, ?)").run(id, besedilo);
    }
    db.prepare("INSERT INTO seje VALUES ('asistent', ?, 4)").run(Date.now());
    db.close();
  }
  const starihVrstic = async (root: string) => (await isci("izvid izvidu", 20, { dir: root, seja: SEJA_ASISTENTA, katerakoli: true })).filter((o) => o.besedilo.includes("ZASEBNO")).length;
  it("trajni spomin 0.2.63: v oblak nic, vrstice ostanejo, lokalni model vidi vse, novi navadni zapisi so dosegljivi", async () => {
    for (const nacin of ["nikoli", "vprasaj"] as const) {
      const t = await priprava(nacin, false);
      await starSpomin(t.root);
      assert.equal((await t.reci("Kaj piše v izvidu?")).ok, true);
      await t.reci("Mizar Novak pride v torek ob devetih.");
      await novPogovor(t.token, t.root);
      await t.reci("Kdaj pride mizar Novak in kaj je z izvidom?");
      assert.match(t.oblak.at(-1)!, /torek ob devetih/, `${nacin}: nov navaden zapis je dosegljiv`);
      // privolitev velja za ta pogovor, ne za zapise prejsnjih
      zabeleziPrivolitev(t.root, "pogovor");
      await t.reci("Kaj piše v izvidu?");
      assert.doesNotMatch(t.oblak.join("\n"), /ZASEBNO/, nacin);
      assert.equal(await starihVrstic(t.root), 3, `${nacin}: stare vrstice niso izbrisane`);
    }
    const lok = await priprava("nikoli", true);
    await starSpomin(lok.root);
    await lok.reci("Preberi izvid.", [{ ...PRIPONKA[0]!, podatki: Buffer.from("Prazen izvid.").toString("base64") }]);
    await lok.reci("Kaj piše v izvidu?");
    assert.match(lok.lokalno.join(), /ZASEBNO-SPOMIN/, "lokalni model vidi vse");
    assert.equal(lok.oblak.length, 0);
    const sam = await priprava("samodejno", false);
    await starSpomin(sam.root);
    await sam.reci("Kaj piše v izvidu?");
    assert.match(sam.oblak.join(), /ZASEBNO-SPOMIN/, "samodejno kot prej");
  });
  it("odgovor iz starega zapisa v spominu, slovarju, grafu ali povzetku je zaseben: po preklopu na »nikoli« ne gre v oblak kot nov zapis", async () => {
    for (const vir of ["spomin", "slovar", "graf", "povzetek"] as const) {
      // lokalni model po lastnikovi izbiri (»nikoli«) in oblacni model pri »samodejno« dobita vse
      for (const nacin of ["samodejno", "nikoli"] as const) {
        const t = await priprava(nacin, nacin === "nikoli");
        if (nacin === "nikoli") await izberiModelPogovora({ provider: "custom", model: "auto" }, t.token, t.root);
        if (vir === "spomin") await starSpomin(t.root);
        if (vir === "slovar") writeFileSync(path.join(t.root, "stroke.json"), JSON.stringify({ vklopljen: true, izrazi: [{ id: "i-izvid", izraz: "Izvid", razlaga: "ZASEBNO-SLOVAR", sopomenke: [], napake: [], stroka: "splosno", vir: "dokument", stanje: "predlog", cas: ura(0) }] }));
        if (vir === "graf") writeFileSync(path.join(t.root, "graf-znanja.json"), JSON.stringify({ razlicica: 1, trditve: [{ id: "z-1", tema: "izvid", trditev: "ZASEBNO-GRAF", predpostavke: [], status: "zmeda", posodobljeno: ura(0) }] }));
        if (vir === "povzetek") writeFileSync(path.join(t.root, "asistent-povzetek.json"), JSON.stringify({ do: ura(0), doStevilo: 1, besedilo: "ZASEBNO-POVZETEK izvida." }));
        await t.reci("Kaj piše v izvidu?");
        assert.match(zgodovina(t.root).at(-1)!.besedilo, /ZASEBNO-NADALJEVANJE/, `${nacin}, ${vir}: model je zapis dobil (preizkus meri pravo pot)`);
        assert.deepEqual(zgodovina(t.root).slice(-2).map((s) => s.zasebno), [true, true], `${nacin}, ${vir}`);
        writeFileSync(path.join(t.root, "izbira-mozganov.json"), JSON.stringify(NIKOLI));
        await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, t.token, t.root);
        t.oblak.length = 0;
        await t.reci("In kaj to pomeni?");
        await novPogovor(t.token, t.root);
        await t.reci("Kaj piše v izvidu in kaj to pomeni?");
        assert.equal(t.oblak.length, 2, `${nacin}, ${vir}`);
        assert.doesNotMatch(t.oblak.join(), /ZASEBNO/, `${nacin}, ${vir}`);
      }
    }
  });
  it("zaseben obrat iz »samodejno« po preklopu na »nikoli« ne pride iz spomina, navaden iz istega casa pa", async () => {
    const t = await priprava("samodejno", false);
    await t.reci("Mizar Novak pride v torek ob devetih.");
    await novPogovor(t.token, t.root);
    await t.reci("Preberi izvid ZASEBNO-LASTNIK.", PRIPONKA);
    await t.reci("Razloži izvid ZASEBNO-LASTNIK.");
    await novPogovor(t.token, t.root);
    writeFileSync(path.join(t.root, "izbira-mozganov.json"), JSON.stringify(NIKOLI));
    t.oblak.length = 0;
    await t.reci("Kdaj pride mizar Novak in kaj piše v izvidu?");
    assert.match(t.oblak.join(), /torek ob devetih/);
    assert.doesNotMatch(t.oblak.join(), /ZASEBNO/);
  });
  it("slovar in graf znanja: vpisi 0.2.63 (tudi iz zasebne priponke) ne gredo v oblak, novi navadni in rocni da", async () => {
    const cas = ura(0);
    const izraz = (id: string, o: object) => ({ id, izraz: id, razlaga: "", sopomenke: [], napake: [], stroka: "splosno", vir: "dokument", stanje: "predlog", cas, ...o });
    const stroke = { vklopljen: true, izrazi: [izraz("Sarkoid", { razlaga: "ZASEBNO-SLOVAR v pljučih" }), izraz("Potrjenka", { razlaga: "ZASEBNO-POTRJEN", stanje: "potrjen", vir: "pogovor" }), izraz("Rocnica", { razlaga: "vpisal lastnik sam", vir: "rocno" })] };
    const graf = { razlicica: 1, trditve: [{ id: "z-1", tema: "Zdravje", trditev: "ZASEBNO-GRAF o pljučih", predpostavke: [], status: "zmeda", posodobljeno: cas }] };
    for (const nacin of ["nikoli", "vprasaj", "samodejno"] as const) {
      const t = await priprava(nacin, false);
      writeFileSync(path.join(t.root, "stroke.json"), JSON.stringify(stroke));
      writeFileSync(path.join(t.root, "graf-znanja.json"), JSON.stringify(graf));
      await t.reci("Kaj so sarkoid, potrjenka in rocnica v pljučih?");
      if (nacin === "samodejno") {
        for (const x of ["SLOVAR", "POTRJEN", "GRAF"]) assert.match(t.oblak.join(), new RegExp(`ZASEBNO-${x}`), "samodejno kot prej");
        continue;
      }
      assert.doesNotMatch(t.oblak.join(), /ZASEBNO/, nacin);
      assert.match(t.oblak.join(), /Izrazi, ki jih lastnik pozna[^"]*Rocnica/, "rocni vpis ostane");
      const navaden = globalThis.fetch;
      globalThis.fetch = (async (_u: unknown, init?: RequestInit) => (t.oblak.push(String(init?.body ?? "")), new Response(JSON.stringify({ choices: [{ message: { content: "Razumem.\n[[znanje: Folija | razumljeno | Kalander segreje folijo | toplota]]" }, finish_reason: "stop" }] }), { status: 200 }))) as typeof fetch;
      await t.reci("Kalander pomeni stiskalnico za folijo.");
      globalThis.fetch = navaden;
      await novPogovor(t.token, t.root);
      t.oblak.length = 0;
      await t.reci("Kaj je kalander?");
      assert.match(t.oblak.join(), /- Kalander: stiskalnico za folijo/, `${nacin}: nov izraz iz navadnega obrata`);
      assert.match(t.oblak.join(), /Folija: Kalander segreje folijo/, `${nacin}: nova trditev iz navadnega obrata`);
      assert.doesNotMatch(t.oblak.join(), /ZASEBNO/);
    }
  });

  it("odgovor kode na »da« ali »ne« ob zasebnem vprasanju (lahko ponovi besedilo naloge) je zaseben", async () => {
    const t = await priprava("nikoli", false);
    const { predlagajClaudeNalogo } = await import("./claude-naloge.server.ts");
    const dom = mkdtempSync(path.join(tmpdir(), "z "));
    mkdirSync(path.join(dom, "projekt"));
    await predlagajClaudeNalogo(t.root, path.join(dom, "projekt"), "Povzemi izvid ZASEBNO-NALOGA.", { dom, najdi: (p) => (p === "claude" ? "/usr/bin/claude" : null), preveriZagon: async () => ({ koda: 0, izpis: "2.1.331 (Claude Code)", potekel: false }) });
    assert.match((await t.reci("da")).zgodovina.at(-1)!.besedilo, /ZASEBNO-NALOGA/, "Lina pokaze vprasanje");
    const o = (await t.reci("ne")).zgodovina.at(-1)!; // »ne«: preizkus naloge nikoli ne zazene
    assert.match(o.besedilo, /preklicala/);
    assert.equal(o.zasebno, true);
    assert.equal((await t.reci("Povej mi šalo.")).ok, true);
    assert.doesNotMatch(t.oblak.join(), /ZASEBNO/);
    rmSync(dom, { recursive: true, force: true });
  });

  it("privolitev »za ta pogovor« ugasne z novim in z nadaljevanim pogovorom; privolitev naloge ostane", async () => {
    for (const nadaljuj of [false, true]) {
      const t = await priprava("vprasaj", false);
      zapisi(t.root, navadna(2));
      await novPogovor(t.token, t.root);
      const [stariPogovor] = await seznamPogovorov(t.token, t.root);
      for (const n of ["pogovor", "naloga-1"]) zabeleziPrivolitev(t.root, n);
      assert.equal((await t.reci("Preberi izvid.", PRIPONKA)).ok, true, "s privolitvijo gre");
      t.oblak.length = 0;
      if (nadaljuj) assert.equal((await nadaljujArhiviranPogovor(t.token, stariPogovor!.id, t.root)).ok, true);
      else await novPogovor(t.token, t.root);
      const r = await t.reci("Preberi še to.", PRIPONKA);
      assert.ok(r.privolitev, "nova zasebna vsebina v drugem pogovoru = novo vprasanje");
      assert.equal(t.oblak.length, 0);
      assert.equal(await zasebnoVOblakDovoljeno(t.root, "naloga-1"), true);
    }
    // tudi, ce je bil prejsnji pogovor prazen (prosnja sama se vanj ne zapise)
    const t = await priprava("vprasaj", false);
    zabeleziPrivolitev(t.root, "pogovor");
    await novPogovor(t.token, t.root);
    assert.equal(await zasebnoVOblakDovoljeno(t.root, "pogovor"), false);
  });

  it("stalni besedili Kernela sta navadni, podobno besedilo brez odločitve ostane zasebno", async () => {
    const { SPOROCILO_UGASNILA, SPOROCILO_ZAGNALA } = await import("./lina-kernel.server.ts");
    const { dodajSporociloLine } = await import("./asistent-pogovor.server.ts");
    const t = await priprava("nikoli", false);
    for (const b of [SPOROCILO_ZAGNALA, SPOROCILO_UGASNILA, `${SPOROCILO_ZAGNALA} Izid: 42`]) await dodajSporociloLine(t.root, b);
    assert.deepEqual(zgodovina(t.root).slice(-3).map((x) => x.zasebno), [false, false, undefined]);
  });

  it("vsak kraj zapisa v pogovor pove, ali je obrat zaseben (prešteje klice v izvorni kodi)", () => {
    const mapaKode = path.join(import.meta.dirname, "..", "..");
    const datoteke = readdirSync(mapaKode, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/\.(?:test|spec)\.ts$/.test(f)).map((f) => f.replaceAll("\\", "/"));
    const klici: Record<string, string[]> = {};
    const surovi: string[] = [];
    const omenjajo: string[] = [];
    const zunaj: string[] = [];
    for (const f of datoteke) {
      const koda = readFileSync(path.join(mapaKode, f), "utf8");
      if (koda.includes('"asistent.json"')) omenjajo.push(path.basename(f));
      if (!/dodajVPogovor|zapisiNova|dodajSporociloLine|vloga: "lina"|"asistent\.json"/.test(koda)) continue;
      const ime = path.basename(f);
      const sf = ts.createSourceFile(f, koda, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const imeKlica = (n: ts.CallExpression) => (ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : n.expression.getText(sf));
      const obisci = (n: ts.Node): void => {
        if (ts.isCallExpression(n) && ["dodajVPogovor", "zapisiNova", "dodajSporociloLine"].includes(imeKlica(n))) {
          (klici[imeKlica(n)] ??= []).push(`${path.basename(f)}: ${imeKlica(n) === "dodajSporociloLine" ? n.arguments[2]?.getText(sf) ?? "brez" : `${n.arguments.length} ${n.arguments[2]?.getText(sf)}`}`);
        }
        // zapis datoteke pogovora: neposredno ali prek stalnice DATOTEKA modula pogovora
        if (ts.isCallExpression(n) && ["writeJson", "writeFile", "appendFile"].includes(imeKlica(n)) && n.arguments.some((a) => a.getText(sf).includes('"asistent.json"') || (ime === "asistent-pogovor.server.ts" && a.getText(sf) === "DATOTEKA"))) surovi.push(ime);
        // Linino sporocilo, sestavljeno mimo teh funkcij
        if (ts.isPropertyAssignment(n) && n.name.getText(sf) === "vloga" && /^"lina"(?: as const)?$/.test(n.initializer.getText(sf))) {
          let p: ts.Node = n;
          while (p.parent && !(ts.isCallExpression(p) && ["dodajVPogovor", "zapisiNova"].includes(imeKlica(p)))) p = p.parent;
          if (!p.parent) zunaj.push(path.basename(f));
        }
        ts.forEachChild(n, obisci);
      };
      obisci(sf);
    }
    // datoteko pogovora pozna in pise samo ta zaprti seznam (zapisiNova, arhiv in nadaljevanje, umik zadnje izmenjave, sinhronizacija); nov pisec pade tu
    assert.deepEqual(surovi.sort(), ["asistent-pogovor.server.ts", "pogovor-ponovi.server.ts", "pogovori-arhiv.server.ts", "pogovori-arhiv.server.ts", "sinhron-telefon.server.ts"]);
    assert.deepEqual(omenjajo.sort(), ["asistent-pogovor.server.ts", "pogovor-ponovi.server.ts", "pogovori-arhiv.server.ts", "sinhron-telefon.server.ts", "storage.server.ts"]);
    assert.equal(klici.dodajVPogovor!.length, 8, klici.dodajVPogovor!.join("\n"));
    for (const k of klici.dodajVPogovor!) assert.match(k, /^asistent-pogovor\.server\.ts: 4 (?!undefined$|false$)/, `odlocitev o zasebnosti manjka ali je stalna: ${k}`);
    assert.deepEqual(klici.zapisiNova!.map((k) => k.split(" ").slice(1).join(" ")), ["3 zasebno", "3 o.zasebno ?? (STALNO_KERNELA.has(besedilo) ? false : undefined)"]);
    // sporocilo programa: podatek (izVirov) ali izrecna odlocitev; ti je ne povedo in ostanejo brez nje, torej zasebni (stalni besedili Kernela pozna dodajSporociloLine)
    const brez = klici.dodajSporociloLine!.filter((k) => !/izVirov: true|zasebno: false/.test(k));
    assert.deepEqual(brez.sort(), ["gradnje-github.server.ts: brez", "lina-kernel.server.ts: brez", "n8n.server.ts: brez", "orkestrator.server.ts: brez"]);
    assert.deepEqual(zunaj, ["sinhron-telefon.server.ts"], "pojasnilo starega telefona (brez odlocitve, zasebno)");
  });
});

describe("sinhronizacija s telefonom nosi oznako zasebnega", () => {
  it("odgovor zasebnega obrata: star telefon dobi nadomestek, nov oznako podatek; oznaka na racunalniku ostane, kot je", async () => {
    const t = await priprava("nikoli", true);
    await t.reci("Preberi izvid.", PRIPONKA);
    await t.reci("Razloži podrobno.");
    const pred = zgodovina(t.root);
    assert.match(pred.at(-1)!.besedilo, /ZASEBNO-NADALJEVANJE/);
    const star = await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null, zmoznosti: [] }, t.root);
    assert.doesNotMatch(JSON.stringify(star.pogovor), /ZASEBNO/);
    assert.ok(star.pogovor.some((p) => p.besedilo === NADOMESTEK_PODATKA));
    const nov = await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, t.root);
    assert.equal(nov.pogovor.find((p) => p.besedilo.includes("ZASEBNO-NADALJEVANJE"))?.podatek, true);
    // telefon vrne isti pogovor z oznakami: zapis na racunalniku se ne spremeni (odgovor modela ne postane podatek tretjih)
    await izmenjajSinhron({ rev: nov.rev, klici: [], pogovor: nov.pogovor, navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, t.root);
    const oznake = (z: SporociloAsistenta[]) => z.slice(-2).map((s) => [s.vloga, s.zasebno, s.izVirov]);
    assert.deepEqual(oznake(pred), [["lastnik", true, undefined], ["lina", true, undefined]]);
    assert.deepEqual(oznake(zgodovina(t.root)), oznake(pred));
  });

  it("v spomin racunalnika ne gre zasebni odgovor s telefona in niti lastnikovo vprasanje pred njim, tudi ko ju meja 200 takoj odreze", async () => {
    for (const obstojecih of [0, 199]) {
      const t = await priprava("vprasaj", false);
      zapisi(t.root, navadna(obstojecih));
      const s = [
        { vloga: "lastnik" as const, besedilo: "Navaden zapis s telefona.", cas: ura(-2) },
        { vloga: "lina" as const, besedilo: "V redu.", cas: ura(-1) },
        { vloga: "lastnik" as const, besedilo: "Preberi izvid ZASEBNO-LASTNIK.", cas: ura(0) },
        { vloga: "lina" as const, besedilo: "V izvidu piše ZASEBNO-LINA.", cas: ura(1), podatek: true as const },
        { vloga: "lastnik" as const, besedilo: "ZASEBNO-DRUGI lastnikov zapis.", cas: ura(2), podatek: true as const },
        { vloga: "lastnik" as const, besedilo: "Neoznaceno nadaljevanje s telefona.", cas: ura(3) },
        { vloga: "lina" as const, besedilo: "Odgovor, za katerega telefon ne pove, da je iz izvida.", cas: ura(4) },
        { vloga: "lastnik" as const, besedilo: "Zapis s telefona, ki odgovora se nima.", cas: ura(5) },
      ];
      await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, t.root, { zdaj: () => Date.parse(ura(-10)) }); // telefon oznako ze pozna
      await izmenjajSinhron({ rev: 0, klici: [], pogovor: s, navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, t.root);
      const najdi = async (b: string, samoNavadno = false) => (await isci(b, 20, { dir: t.root, seja: SEJA_ASISTENTA, katerakoli: true, samoNavadno })).map((o) => o.besedilo);
      // navadna izmenjava pred zasebno je dosegljiva tudi za oblak, neoznacena za zasebno samo za lokalni model
      const lastnikovi = ["Navaden zapis s telefona.", "Neoznaceno nadaljevanje s telefona.", "Zapis s telefona, ki odgovora se nima."];
      assert.deepEqual((await najdi("Navaden Neoznaceno nadaljevanje zapis telefona")).filter((b) => lastnikovi.includes(b)).sort(), lastnikovi, `${obstojecih}: preizkus bere pravi spomin`);
      assert.deepEqual((await najdi("Navaden Neoznaceno nadaljevanje zapis telefona", true)).filter((b) => lastnikovi.includes(b)).sort(), obstojecih ? [lastnikovi[0], lastnikovi[2]] : [lastnikovi[0]], `${obstojecih}: zadnjemu sledi navaden odgovor samo ob 199 obstojecih`);
      const vsi = await najdi("ZASEBNO LASTNIK LINA DRUGI Preberi izvid piše lastnikov zapis");
      assert.deepEqual(vsi.filter((b) => b.includes("ZASEBNO")), [], `${obstojecih} obstojecih`);
    }
  });

  it("nadgradnja 1: sporocilo, ki ga je 0.2.63 shranil brez oznake, jo dobi, ko ga telefon poslje znova; nato ne gre v oblak", async () => {
    const t = await priprava("nikoli", false);
    const lina = { vloga: "lina" as const, besedilo: "V izvidu piše ZASEBNO-LINA.", cas: ura(1) };
    const lastnik = { vloga: "lastnik" as const, besedilo: "Kaj piše v izvidu ZASEBNO-LASTNIK?", cas: ura(0) };
    const navadno = { vloga: "lina" as const, besedilo: "Navadno Linino sporočilo.", cas: ura(2) };
    writeFileSync(path.join(t.root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {} }));
    const a = await izmenjajSinhron({ rev: 0, klici: [], pogovor: [lastnik, lina, navadno], navodila: null }, t.root);
    writeFileSync(path.join(t.root, "izbira-mozganov.json"), JSON.stringify(NIKOLI));
    assert.equal(zgodovina(t.root).find((s) => s.cas === lina.cas)?.izVirov, undefined, "izhodisce: brez oznake");
    await izmenjajSinhron({ rev: a.rev, epoha: a.epoha, klici: [], pogovor: [lastnik, { ...lina, podatek: true }, navadno], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, t.root);
    assert.equal(zgodovina(t.root).find((s) => s.cas === lina.cas)?.izVirov, true);
    assert.equal(zgodovina(t.root).find((s) => s.cas === navadno.cas)?.izVirov, undefined, "sporocilo brez oznake ostane navadno");
    // star telefon oznake ne pozna: njegov odmev obstojecih sporocil racunalnika ne naredi zasebnih
    await izmenjajSinhron({ rev: 0, klici: [], pogovor: [navadno], navodila: null, zmoznosti: [] }, t.root);
    assert.equal(zgodovina(t.root).find((s) => s.cas === navadno.cas)?.izVirov, undefined);
    const r = await t.reci("Kaj to pomeni zame?");
    assert.equal(r.ok, true, r.sporocilo);
    assert.equal((await t.reci("Povej še kaj.")).ok, true);
    assert.equal(t.oblak.length, 2);
    assert.doesNotMatch(t.oblak.join(), /ZASEBNO/);
    assert.match(t.oblak[1]!, /Kaj to pomeni zame/, "novi navadni obrati so v pogovoru");
    // izmenjava zapisa racunalnika ne spremeni: odlocitve novih sporocil ostanejo
    const prej = zgodovina(t.root);
    await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] }, t.root);
    assert.deepEqual(zgodovina(t.root), prej);
  });

  it("odgovor posodobljenega telefona brez oznake je navaden, dokler pred njim ni zasebnega; potem in s starega telefona ni", async () => {
    const s = (vloga: "lastnik" | "lina", besedilo: string, i: number, podatek?: true) => ({ vloga, besedilo, cas: ura(i), ...(podatek ? { podatek } : {}) });
    const nov = await priprava("vprasaj", false);
    const poslji = (pogovor: Array<ReturnType<typeof s>>, zdaj: number) => izmenjajSinhron({ rev: 0, klici: [], navodila: null, zmoznosti: [ZMOZNOST_PODATEK], pogovor }, nov.root, { zdaj: () => zdaj });
    // prva izmenjava posodobljenega telefona prinese tudi zapise, ki jih je telefon 0.2.63 naredil brez oznake
    const [q0, a0] = [s("lastnik", "Preberi moj izvid ZASEBNO-LASTNIK.", 0), s("lina", "V izvidu je ZASEBNO-LINA.", 1)];
    await poslji([q0, a0], Date.parse(ura(10)));
    assert.equal((await nov.reci("Povej kaj.")).ok, true);
    assert.doesNotMatch(nov.oblak.join(), /ZASEBNO/, "star zapis telefona brez oznake ni dokazano navaden");
    await novPogovor(nov.token, nov.root);
    const [q1, a1] = [s("lastnik", "Kupi moko.", 3_700), s("lina", "Moka je na seznamu.", 3_701)];
    await poslji([q0, a0, q1, a1], Date.parse(ura(3_702)));
    await nov.reci("Kaj še manjka?");
    assert.match(nov.oblak.at(-1)!, /Lastnik: Kupi moko\.\\nLina: Moka je na seznamu\./, "navadna izmenjava s telefona pride v oblak");
    await poslji([q1, a1, s("lina", "Izvid: ZASEBNO-LINA.", 4_000, true), s("lastnik", "Razloži ZASEBNO-LASTNIK.", 4_001), s("lina", "ZASEBNO-NADALJEVANJE brez oznake.", 4_002)], Date.parse(ura(4_003)));
    assert.ok((await nov.reci("Povej mi šalo.")).privolitev);
    assert.equal((await nov.reci("Povej mi šalo.")).ok, true);
    assert.doesNotMatch(nov.oblak.join(), /ZASEBNO/);
    // star telefon pri »samodejno« oznake ne pozna: po preklopu na »nikoli« ne vemo, kaj je bilo zasebno
    const star = await priprava("samodejno", false);
    await izmenjajSinhron({ rev: 0, klici: [], navodila: null, zmoznosti: [], pogovor: [s("lastnik", "ZASEBNO-LASTNIK?", 0), s("lina", "ZASEBNO-LINA.", 1)] }, star.root);
    writeFileSync(path.join(star.root, "izbira-mozganov.json"), JSON.stringify(NIKOLI));
    assert.equal((await star.reci("Povej mi šalo.")).ok, true);
    assert.doesNotMatch(star.oblak.join(), /ZASEBNO/);
  });
});
