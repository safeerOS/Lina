/**
 * Povezava OS -> Lina (dogovor v1, 17. 12. 2026): pravi streznik na kratki zacasni vticnici, skupni vektorji (povezava-os.vektorji.json),
 * pravice mape in vticnice, ostanki, socasnost, roki, dnevnik brez vsebine, kratka seja lastnika in poti potrditve v asistentPogovor.
 */
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { after, describe, it } from "node:test";
import os from "node:os";
import path from "node:path";

// Pred uvozom modulov Line (spodaj dinamicno): nikoli pravi HOME, XDG_RUNTIME_DIR, LINA_DATA ali zaslon
const kratka = (p: string) => (os.tmpdir().length > 40 ? "/tmp" : os.tmpdir()) + `/${p}`;
const OKOLJE = mkdtempSync(kratka("lpos-"));
process.env.HOME = path.join(OKOLJE, "dom");
process.env.XDG_RUNTIME_DIR = path.join(OKOLJE, "run");
process.env.LINA_DATA = path.join(OKOLJE, "lina");
delete process.env.DISPLAY;
delete process.env.WAYLAND_DISPLAY;

const { setupOwner, sessionIsValid, ROK_SEJE_OS_MS } = await import("./auth.server.ts");
const P = await import("./povezava-os.server.ts");
type Odv = import("./povezava-os.server.ts").OdvPovezaveOS;

after(() => rmSync(OKOLJE, { recursive: true, force: true }));
fs.mkdirSync(process.env.HOME!, { recursive: true });

let st = 0;
/** Nova mapa podatkov (z lastnikom ali brez) in nov kratek $XDG_RUNTIME_DIR. */
async function okolje(lastnik = true) {
  st += 1;
  const root = path.join(OKOLJE, `d${st}`);
  const run = path.join(OKOLJE, `r${st}`);
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(run, { mode: 0o700 });
  if (lastnik) await setupOwner("geslo-test-1234", root);
  return { root, run };
}

type Klic = { besedilo: string; zetonVelja: boolean; zeton: string };
function laznice(root: string, o: { caka?: boolean; pocakaj?: Promise<void>; izvediOk?: boolean } = {}) {
  const pogovori: Klic[] = [];
  const izvedbe: string[] = [];
  const zavrzeno: string[] = [];
  const dnevnik: string[] = [];
  const odv: Odv = {
    root,
    pogovor: async (besedilo, zeton, r) => {
      pogovori.push({ besedilo, zeton, zetonVelja: await sessionIsValid(zeton, r) });
      await o.pocakaj;
      const lina = besedilo === "klikni 3" ? "Kliknem 3: [gumb] »Pošlji«? Odgovorite »da« (velja 1 minuto)." : "Odgovor Line.";
      return { ok: true, sporocilo: "", zgodovina: [{ vloga: "lastnik", besedilo }, { vloga: "lina", besedilo: lina }] };
    },
    izvedi: async (_r, u) => {
      izvedbe.push(u.vrsta);
      return o.izvediOk === false ? { ok: false, napaka: "To okno je zasebno: Lina ga ne upravlja." } : { ok: true, rezultat: "Pomaknila sem dol." };
    },
    zavrziKlik: async (r) => void zavrzeno.push(r),
    zgodovina: async () => (o.caka ? [{ vloga: "lina", besedilo: "Pošljem e-pošto? Odgovorite »da«.", cakaPotrditev: true }] : []),
    dnevnik: (s) => dnevnik.push(s),
  };
  return { odv, pogovori, izvedbe, dnevnik, zavrzeno };
}

async function zStreznikom<T>(run: string, odv: Odv, fn: (pot: string) => Promise<T>): Promise<T> {
  const pot = await P.zazeniPovezavoOS({ ...odv, run });
  assert.ok(pot, "streznik se mora zagnati");
  try {
    return await fn(pot);
  } finally {
    await P.ustaviPovezavoOS();
  }
}

/** Poslje surove bajte (brez dodane nove vrstice) in vrne razclenjen odgovor (ena vrstica + \n). */
function poslji(pot: string, podatki: string | Buffer | null): Promise<Record<string, unknown>> {
  return new Promise((res, rej) => {
    const c = net.connect(pot);
    let iz = "";
    c.on("data", (d) => (iz += d.toString("utf8")));
    c.on("end", () => {
      try {
        assert.ok(iz.endsWith("\n") && iz.indexOf("\n") === iz.length - 1, "ena vrstica JSON + \\n");
        res(JSON.parse(iz));
      } catch (e) {
        rej(e);
      }
    });
    c.on("error", rej);
    if (podatki !== null) c.write(podatki);
  });
}
const zahteva = (o: Record<string, unknown>) => `${JSON.stringify({ v: 1, vrsta: "ukaz", besedilo: "pomakni dol", vir: "glas", jezik: "sl", ...o })}\n`;

type Vektor = { ime: string; zahteva: string | { prevelik: true }; priprava?: "caka" | "izklop" | "brez_lastnika"; pricakovano: { ok: boolean; koda: string; potrebna_potrditev: boolean } };
const VEKTORJI = JSON.parse(fs.readFileSync(new URL("./povezava-os.vektorji.json", import.meta.url), "utf8")) as Vektor[];

describe("povezava OS: skupni vektorji (pravi streznik)", () => {
  for (const v of VEKTORJI) {
    it(v.ime, async () => {
      const { root, run } = await okolje(v.priprava !== "brez_lastnika");
      if (v.priprava === "izklop") fs.writeFileSync(path.join(root, P.DATOTEKA_POVEZAVE), JSON.stringify({ povezavaOS: false }));
      const l = laznice(root, { caka: v.priprava === "caka" });
      const surovo = typeof v.zahteva === "string" ? `${v.zahteva}\n` : "x".repeat(P.NAJVEC_BAJTOV + 1);
      const o = await zStreznikom(run, l.odv, (pot) => poslji(pot, surovo));
      assert.deepEqual({ ok: o.ok, koda: o.koda, potrebna_potrditev: o.potrebna_potrditev }, v.pricakovano);
      assert.equal(o.v, 1);
      assert.ok(typeof o.besedilo === "string" && [...(o.besedilo as string)].length <= P.NAJVEC_ODGOVORA);
      if (v.pricakovano.koda === "zavrnjeno") {
        assert.equal(o.besedilo, "Potrdi v Lini.");
        assert.equal(l.pogovori.length + l.izvedbe.length, 0, "pritrdilo ne gre naprej");
      }
      if (typeof v.zahteva === "string" && v.pricakovano.ok) {
        const id = (JSON.parse(v.zahteva) as { id?: string }).id;
        assert.equal(o.id, id, "id se vrne");
      }
    });
  }
});

describe("povezava OS: usmerjanje", () => {
  it("fraza za dejanje MCP z vticnice je vedno zavrnjena (tudi ce zadnje sporocilo ni vprasanje MCP)", async () => {
    const { root, run } = await okolje();
    const l = laznice(root);
    await zStreznikom(run, l.odv, async (pot) => {
      for (const vir of ["glas", "tipkovnica"]) for (const besedilo of ["da, pomočnik", "Lina, da pomocnik."]) {
        const o = await poslji(pot, zahteva({ vir, besedilo }));
        assert.deepEqual([o.koda, o.besedilo], ["zavrnjeno", P.POTRDI_V_LINI], `${vir} ${besedilo}`);
      }
    });
    assert.deepEqual([l.pogovori, l.izvedbe], [[], []]);
  });

  it("glas + varen ukaz: izvajalec brez pogovora; tipkovnica in nevaren glasovni ukaz: pogovor", async () => {
    const { root, run } = await okolje();
    const l = laznice(root);
    await zStreznikom(run, l.odv, async (pot) => {
      assert.equal((await poslji(pot, zahteva({ id: "a" }))).besedilo, "Pomaknila sem dol.");
      assert.deepEqual(l.izvedbe, ["drsi"]);
      assert.deepEqual(l.zavrzeno, [root], "hitra pot zavrze cakajoci klik");
      assert.equal(l.pogovori.length, 0);
      await poslji(pot, zahteva({ vir: "tipkovnica" }));
      await poslji(pot, zahteva({ besedilo: "napiši: geslo" }));
      await poslji(pot, zahteva({ besedilo: "klikni 3" }));
      assert.deepEqual(l.izvedbe, ["drsi"]);
      assert.deepEqual(l.pogovori.map((p) => p.besedilo), ["pomakni dol", "napiši: geslo", "klikni 3"]);
    });
  });

  it("zavrnitev izvajalca (vrata) je »zavrnjeno« z razlogom; izjema je »napaka«", async () => {
    const { root, run } = await okolje();
    const l = laznice(root, { izvediOk: false });
    await zStreznikom(run, l.odv, async (pot) => {
      const o = await poslji(pot, zahteva({}));
      assert.equal(o.koda, "zavrnjeno");
      assert.match(String(o.besedilo), /zasebno/);
    });
    const l2 = laznice(root);
    l2.odv.izvedi = async () => { throw new Error("vsebina"); };
    await zStreznikom(run, l2.odv, async (pot) => assert.equal((await poslji(pot, zahteva({}))).koda, "napaka"));
  });
});

describe("povezava OS: seja lastnika za eno zahtevo", () => {
  it("zeton velja med zahtevo, po odgovoru je preklican; rok najvec 130 s; ni v sessions.json", async () => {
    const { root, run } = await okolje();
    const l = laznice(root);
    const prej = fs.readFileSync(path.join(root, "sessions.json"), "utf8");
    await zStreznikom(run, l.odv, (pot) => poslji(pot, zahteva({ vir: "tipkovnica" })));
    assert.equal(l.pogovori.length, 1);
    assert.equal(l.pogovori[0]!.zetonVelja, true);
    assert.equal(await sessionIsValid(l.pogovori[0]!.zeton, root), false, "preklican po zahtevi");
    assert.equal(fs.readFileSync(path.join(root, "sessions.json"), "utf8"), prej, "seja ni na disku");
    assert.ok(ROK_SEJE_OS_MS <= 130_000);
  });

  it("zeton ne velja za drugo mapo podatkov", async () => {
    const a = await okolje();
    const b = await okolje();
    const l = laznice(a.root);
    l.odv.pogovor = async (_b, zeton, r) => {
      assert.equal(await sessionIsValid(zeton, r), true);
      assert.equal(await sessionIsValid(zeton, b.root), false);
      return { ok: true, sporocilo: "", zgodovina: [{ vloga: "lina", besedilo: "x" }] };
    };
    await zStreznikom(a.run, l.odv, (pot) => poslji(pot, zahteva({ vir: "tipkovnica" })));
  });

  it("sejaPovezaveOS uvozi samo povezava-os.server.ts", () => {
    const koren = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
    const najdeni: string[] = [];
    const obidi = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name !== "node_modules") obidi(p); continue; }
        if (!/\.(?:ts|tsx|mts|js|mjs|cjs)$/.test(e.name) || /\.test\.ts$/.test(e.name)) continue;
        if (fs.readFileSync(p, "utf8").includes("sejaPovezaveOS")) najdeni.push(path.relative(koren, p));
      }
    };
    for (const d of ["src", "scripts", "server"]) if (fs.existsSync(path.join(koren, d))) obidi(path.join(koren, d));
    assert.deepEqual(najdeni.sort(), ["src/lib/lina/auth.server.ts", "src/lib/lina/povezava-os.server.ts"]);
  });
});

describe("povezava OS: vticnica in mapa", () => {
  it("mapa 0700, vticnica 0600; ustavi odstrani samo svojo vticnico; zagon je idempotenten", async () => {
    const { root, run } = await okolje();
    const l = laznice(root);
    const pot = await P.zazeniPovezavoOS({ ...l.odv, run });
    try {
      assert.equal(pot, path.join(run, "lina", "ukazi.sock"));
      assert.equal(fs.lstatSync(path.join(run, "lina")).mode & 0o777, 0o700);
      assert.equal(fs.lstatSync(pot!).mode & 0o777, 0o600);
      assert.ok(fs.lstatSync(pot!).isSocket());
      assert.equal(await P.zazeniPovezavoOS({ ...l.odv, run }), pot, "drugi zagon vrne isto");
    } finally {
      await P.ustaviPovezavoOS();
    }
    assert.equal(fs.existsSync(pot!), false);
  });

  it("na poti je navadna datoteka ali simbolna povezava: streznik se ne zazene in je ne dotakne", async () => {
    const { root, run } = await okolje();
    fs.mkdirSync(path.join(run, "lina"), { mode: 0o700 });
    const pot = path.join(run, "lina", "ukazi.sock");
    fs.writeFileSync(pot, "tuje");
    assert.equal(await P.zazeniPovezavoOS({ ...laznice(root).odv, run }), null);
    assert.equal(fs.readFileSync(pot, "utf8"), "tuje");
    fs.rmSync(pot);
    fs.symlinkSync(path.join(run, "drugam"), pot);
    assert.equal(await P.zazeniPovezavoOS({ ...laznice(root).odv, run }), null);
    assert.ok(fs.lstatSync(pot).isSymbolicLink());
  });

  it("ostanek nase vticnice (nihce ne poslusa) se odstrani; ziv tuj streznik na poti ostane", async () => {
    const { root, run } = await okolje();
    fs.mkdirSync(path.join(run, "lina"), { mode: 0o700 });
    const pot = path.join(run, "lina", "ukazi.sock");
    const s = net.createServer();
    await new Promise<void>((r) => s.listen(pot, () => r()));
    // ziv streznik: ne zazene se, vticnica ostane
    assert.equal(await P.zazeniPovezavoOS({ ...laznice(root).odv, run }), null);
    assert.ok(fs.lstatSync(pot).isSocket());
    // ostanek: trda povezava na vticnico preživi zaprtje streznika
    fs.linkSync(pot, `${pot}.ostanek`);
    await new Promise<void>((r) => s.close(() => r()));
    fs.renameSync(`${pot}.ostanek`, pot);
    await zStreznikom(run, laznice(root).odv, async (p) => assert.equal((await poslji(p, zahteva({}))).koda, "ok"));
  });

  it("brez XDG_RUNTIME_DIR ali z relativno potjo ni streznika", async () => {
    const { root } = await okolje();
    assert.equal(await P.zazeniPovezavoOS({ ...laznice(root).odv, run: "" }), null);
    assert.equal(await P.zazeniPovezavoOS({ ...laznice(root).odv, run: "relativno" }), null);
  });
});

describe("povezava OS: okvir, socasnost in roki", () => {
  it("brez vrstice v roku: »cas«; zaprto pisanje brez \\n: »neveljavno«; neveljaven UTF-8: »neveljavno«", async () => {
    const { root, run } = await okolje();
    await zStreznikom(run, { ...laznice(root).odv, rokVrsticeMs: 80 }, async (pot) => {
      assert.equal((await poslji(pot, null)).koda, "cas");
      assert.equal((await poslji(pot, Buffer.from([0x7b, 0xff, 0xfe, 0x7d, 0x0a]))).koda, "neveljavno");
      const brez = await new Promise<Record<string, unknown>>((res) => {
        const c = net.connect(pot);
        let iz = "";
        c.on("data", (d) => (iz += d));
        c.on("end", () => res(JSON.parse(iz)));
        c.end(zahteva({}).trimEnd());
      });
      assert.equal(brez.koda, "neveljavno");
    });
  });

  it("8192 bajtov z \\n gre skozi okvir (neveljavno), 8193 brez \\n je »prevelik«", async () => {
    const { root, run } = await okolje();
    await zStreznikom(run, laznice(root).odv, async (pot) => {
      assert.equal((await poslji(pot, `${"x".repeat(8192)}\n`)).koda, "neveljavno");
      assert.equal((await poslji(pot, "x".repeat(8193))).koda, "prevelik");
    });
  });

  it("druga hkratna zahteva je »zasedeno«; po roku odgovora »cas«, delo tece naprej in vrsta ostane zasedena do konca", async () => {
    const { root, run } = await okolje();
    let spusti!: () => void;
    const l = laznice(root, { pocakaj: new Promise<void>((r) => (spusti = r)) });
    await zStreznikom(run, { ...l.odv, rokOdgovoraMs: 1500 }, async (pot) => {
      const prva = poslji(pot, zahteva({ vir: "tipkovnica", id: "prva" }));
      await new Promise((r) => setTimeout(r, 30));
      assert.deepEqual(await poslji(pot, zahteva({ id: "druga" })), { v: 1, id: "druga", ok: false, koda: "zasedeno", besedilo: "", potrebna_potrditev: false });
      assert.equal((await prva).koda, "cas");
      assert.equal((await poslji(pot, zahteva({}))).koda, "zasedeno", "delo se tece");
      spusti();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal((await poslji(pot, zahteva({}))).koda, "ok");
    });
  });

  it("dnevnik: samo vir, dolzina, koda in cas; nikoli vsebina ali id", async () => {
    const { root, run } = await okolje();
    const l = laznice(root);
    await zStreznikom(run, l.odv, async (pot) => {
      await poslji(pot, zahteva({ besedilo: "skrivna vsebina sporočila", vir: "tipkovnica", id: "skrivni-id" }));
      await poslji(pot, "skrivni neveljavni niz\n");
    });
    assert.equal(l.dnevnik.length, 2);
    for (const v of l.dnevnik) {
      assert.match(v, /^lina povezava-os: vir=(?:glas|tipkovnica|-) znakov=\d+ koda=[a-z_]+ ms=\d+$/);
      assert.doesNotMatch(v, /skrivn/);
    }
  });
});

describe("povezava OS: asistentPogovor z izPovezaveOS nikoli ne potrdi", () => {
  it("vprasanje orkestratorja: dva »da« z vticnice ne potrdita (brez oznake bi)", async () => {
    const A = await import("./asistent-pogovor.server.ts");
    const va = await import("./vprasanja-agentov.server.ts");
    const poskusi = async (izOS: boolean) => {
      const { root } = await okolje(false);
      const token = await setupOwner("geslo-test-1234", root);
      const naloga = `o-${Math.random().toString(16).slice(2, 10).padEnd(16, "0")}`;
      va.odpriTekVLini(root, naloga, "", true);
      const v = va.zastaviVprasanjeVLini(root, naloga, "kernel_ukaz", { ukaz: ["git", "commit"] });
      let odgovorjeno = false;
      void v.odgovor.then(() => (odgovorjeno = true));
      await A.asistentPogovor("da", token, root, undefined, undefined, undefined, undefined, izOS);
      const r = await A.asistentPogovor("da", token, root, undefined, undefined, undefined, undefined, izOS);
      await new Promise((r2) => setTimeout(r2, 20));
      return { odgovorjeno, zgodovina: r.zgodovina };
    };
    const os1 = await poskusi(true);
    assert.equal(os1.odgovorjeno, false, "z vticnice ni potrditve");
    assert.ok(os1.zgodovina.filter((s) => s.vloga === "lastnik").every((s) => s.izPovezaveOS === true), "lastnikov zapis nosi oznako");
    assert.equal((await poskusi(false)).odgovorjeno, true, "kontrola: brez oznake drugi »da« potrdi");
  });

  it("»potrdi n8n« z vticnice: »Potrdi v Lini.« (brez oznake gre v n8n)", async () => {
    const A = await import("./asistent-pogovor.server.ts");
    const { root } = await okolje(false);
    const token = await setupOwner("geslo-test-1234", root);
    const z = await A.asistentPogovor("potrdi n8n", token, root, undefined, undefined, undefined, undefined, true);
    assert.equal(z.zgodovina.at(-1)!.besedilo, A.POTRDI_V_LINI);
    const brez = await A.asistentPogovor("potrdi n8n", token, root);
    assert.notEqual(brez.zgodovina.at(-1)!.besedilo, A.POTRDI_V_LINI);
    assert.equal(brez.zgodovina.at(-2)!.izPovezaveOS, undefined);
  });

  it("paket: »da, hvala« z vticnice ne shrani predloga (brez oznake ga)", async () => {
    const A = await import("./asistent-pogovor.server.ts");
    const { loadPravila } = await import("./pravila.server.ts");
    const poskusi = async (izOS: boolean) => {
      const { root } = await okolje(false);
      const token = await setupOwner("geslo-test-1234", root);
      fs.writeFileSync(path.join(root, "paket-predlog.json"), JSON.stringify({ mesto: "pred vrata", do: "", cas: Date.now() }));
      // pregled delte 3 (20. 12. 2026): »da« shrani predlog samo, ce je vprasanje o paketu zadnje Linino sporocilo
      await A.dodajSporociloLine(root, `Predlagam navodilo za dostavo: pred vrata. ${(await import("./besedila.ts")).sl.paketKlepetVprasanje}`);
      await A.asistentPogovor("da, hvala", token, root, undefined, undefined, undefined, undefined, izOS);
      return (await loadPravila(root)).paketNavodilo ?? "";
    };
    assert.equal(await poskusi(true), "");
    assert.match(await poskusi(false), /^pred vrata/);
  });
});

describe("povezava OS: privzeta pot (pravi asistentPogovor, seja iz pomnilnika)", () => {
  it("»potrdi n8n« s tipkovnice: zeton prestane requireOwner, Lina vrne »Potrdi v Lini.« kot zavrnjeno; lastnikov zapis nosi oznako", async () => {
    const { root, run } = await okolje();
    const dnevnik: string[] = [];
    const o = await zStreznikom(run, { root, dnevnik: (s) => dnevnik.push(s) }, (pot) => poslji(pot, zahteva({ besedilo: "potrdi n8n", vir: "tipkovnica", id: "n8n" })));
    assert.deepEqual(o, { v: 1, id: "n8n", ok: false, koda: "zavrnjeno", besedilo: "Potrdi v Lini.", potrebna_potrditev: false });
    const z = JSON.parse(fs.readFileSync(path.join(root, "asistent.json"), "utf8")) as Array<{ vloga: string; izPovezaveOS?: true }>;
    assert.equal(z.at(-2)!.vloga, "lastnik");
    assert.equal(z.at(-2)!.izPovezaveOS, true);
  });

  it("pokvarjena datoteka stikala: povezava izklopljena (varna smer)", async () => {
    const { root } = await okolje();
    fs.writeFileSync(path.join(root, P.DATOTEKA_POVEZAVE), "{pokvarjeno");
    assert.equal(await P.povezavaOSVklopljena(root), false);
    fs.rmSync(path.join(root, P.DATOTEKA_POVEZAVE));
    assert.equal(await P.povezavaOSVklopljena(root), true, "brez datoteke vklopljeno");
  });
});

describe("povezava OS: pregled varnosti (F1-F7)", () => {
  it("F7: obstojeca datoteka stikala je vklop samo z {povezavaOS: true}", async () => {
    const { root } = await okolje();
    const f = path.join(root, P.DATOTEKA_POVEZAVE);
    for (const [vsebina, pricakovano] of [
      ['{"povezavaOS": true}', true], ['{"povezavaOS": false}', false], ["{}", false], ["null", false], ["[]", false],
      ['"true"', false], ["0", false], ["true", false], ['{"povezavaOS": "true"}', false], ['{"povezavaOS": 1}', false], ['{"povezavaOS": null}', false],
    ] as const) {
      fs.writeFileSync(f, vsebina);
      assert.equal(await P.povezavaOSVklopljena(root), pricakovano, vsebina);
    }
    // napaka branja, ki ni ENOENT (mapa namesto datoteke): izklop
    fs.rmSync(f);
    fs.mkdirSync(f);
    assert.equal(await P.povezavaOSVklopljena(root), false, "EISDIR");
  });

  it("F5: samo ECONNREFUSED/ENOENT je ostanek; rok ali druga napaka pomeni ziva", async () => {
    const { run } = await okolje();
    const pot = path.join(run, "ziva.sock");
    assert.equal(await P.ziva(pot), false, "ENOENT");
    const s = net.createServer(() => undefined);
    await new Promise<void>((r) => s.listen(pot, () => r()));
    assert.equal(await P.ziva(pot), true, "poslusa");
    fs.linkSync(pot, `${pot}.o`);
    await new Promise<void>((r) => s.close(() => r()));
    fs.renameSync(`${pot}.o`, pot);
    assert.equal(await P.ziva(pot), false, "ECONNREFUSED");
    // druga napaka (ENOTDIR: pot gre skozi navadno datoteko): ziva, ne zazeni
    fs.writeFileSync(path.join(run, "datoteka"), "");
    assert.equal(await P.ziva(path.join(run, "datoteka", "x.sock")), true, "ENOTDIR");
    // druga napaka (ENOTSOCK na navadni datoteki ni mogoca prek connect: ECONNREFUSED) - rok: streznik z zasedeno vrsto ni mogoc brez sistema,
    // zato rok preverimo z rokom 0: povezava se ne konca pred rokom -> ziva
    const s2 = net.createServer(() => undefined);
    await new Promise<void>((r) => s2.listen(pot + "2", () => r()));
    assert.equal(await P.ziva(pot + "2", 0), true, "rok pomeni ziva");
    await new Promise<void>((r) => s2.close(() => r()));
  });

  it("F2: napake streznika ves cas zivljenja ne vrzejo; v dnevnik gre samo koda; najvec 8 povezav", async () => {
    const { root, run } = await okolje();
    const l = laznice(root);
    await zStreznikom(run, l.odv, async (pot) => {
      const s = P.aktivniStreznikZaPreizkus()!;
      assert.equal(s.maxConnections, P.NAJVEC_POVEZAV);
      assert.doesNotThrow(() => s.emit("error", Object.assign(new Error("vsebina"), { code: "EMFILE" })));
      assert.doesNotThrow(() => s.emit("error", Object.assign(new Error("vsebina"), { code: "ENFILE" })));
      assert.deepEqual(l.dnevnik.filter((d) => d.includes("napaka")), ["lina povezava-os: napaka streznika EMFILE", "lina povezava-os: napaka streznika ENFILE"]);
      assert.equal((await poslji(pot, zahteva({}))).koda, "ok", "streznik dela naprej");
    });
  });

  it("F3: obviselo delo - ob roku odgovora »cas« in prekinitev te zahteve; po trdi meji naslednja zahteva ni zasedena", async () => {
    const { root, run } = await okolje();
    const l = laznice(root, { pocakaj: new Promise<void>(() => undefined) });
    const prekinjeno: string[] = [];
    await zStreznikom(run, { ...l.odv, rokOdgovoraMs: 50, rokTrdiMs: 150, prekini: async (r) => void prekinjeno.push(r) }, async (pot) => {
      assert.equal((await poslji(pot, zahteva({ vir: "tipkovnica" }))).koda, "cas");
      assert.deepEqual(prekinjeno, [root]);
      assert.equal((await poslji(pot, zahteva({}))).koda, "zasedeno");
      await new Promise((r) => setTimeout(r, 150));
      assert.equal((await poslji(pot, zahteva({}))).koda, "ok", "po trdi meji prosto");
    });
  });

  it("F3: po odgovoru streznik zapre povezavo tudi pol odprtemu odjemalcu", async () => {
    const { root, run } = await okolje();
    await zStreznikom(run, laznice(root).odv, async (pot) => {
      const s = P.aktivniStreznikZaPreizkus()!;
      const c = net.connect({ path: pot, allowHalfOpen: true });
      await new Promise<void>((res) => {
        c.on("data", () => undefined);
        c.on("end", () => res());
        c.write(zahteva({})); // odjemalec ne zapre pisanja
      });
      // streznik je svojo stran unicil, ceprav odjemalec se drzi pisanja odprtega
      let n = -1;
      for (let i = 0; i < 50 && n !== 0; i++) {
        n = await new Promise<number>((res) => s.getConnections((_e, k) => res(k)));
        if (n) await new Promise((r) => setTimeout(r, 10));
      }
      assert.equal(n, 0);
      c.destroy();
    });
  });

  it("F4: zamenjana pot ob ustavitvi ostane nedotaknjena", async () => {
    const { root, run } = await okolje();
    const pot = (await P.zazeniPovezavoOS({ ...laznice(root).odv, run }))!;
    fs.renameSync(pot, `${pot}.nasa`);
    fs.writeFileSync(pot, "tuje");
    await P.ustaviPovezavoOS();
    assert.equal(fs.readFileSync(pot, "utf8"), "tuje");
    fs.rmSync(`${pot}.nasa`);
  });

  it("F1: »Ponovno generiraj« sporočila z vticnice ga ne spremeni v lastnikovo potrditev; spremenjeno besedilo je lastnikovo", async () => {
    const A = await import("./asistent-pogovor.server.ts");
    const { pripraviPonovitev } = await import("./pogovor-ponovi.server.ts");
    const { root } = await okolje(false);
    const token = await setupOwner("geslo-test-1234", root);
    await A.asistentPogovor("potrdi n8n", token, root, undefined, undefined, undefined, undefined, true);
    const p = await pripraviPonovitev(token, root);
    assert.ok(p.ok);
    const r = await A.asistentPogovor(p.besedilo, token, root);
    assert.equal(r.zgodovina.at(-1)!.besedilo, A.POTRDI_V_LINI, "ponovitev ostane z vticnice");
    assert.equal(r.zgodovina.at(-2)!.izPovezaveOS, true);
    // »Uredi in pošlji znova« s spremenjenim besedilom: lastnik v Lini
    const p2 = await pripraviPonovitev(token, root);
    assert.ok(p2.ok);
    const r2 = await A.asistentPogovor("potrdi n8n tok", token, root);
    assert.notEqual(r2.zgodovina.at(-1)!.besedilo, A.POTRDI_V_LINI);
    assert.equal(r2.zgodovina.at(-2)!.izPovezaveOS, undefined);
  });

  it("ustaviPogovorPovezaveOS ne ustavi lastnikovega pogovora", async () => {
    const A = await import("./asistent-pogovor.server.ts");
    const { root } = await okolje();
    assert.equal(A.ustaviPogovorPovezaveOS(root), false, "nic ne tece");
  });
});

describe("povezava OS: stikalo takojsnjih ukazov", () => {
  it("izklopljeno stikalo: »pomakni dol« z glasom gre v pogovor, ne naravnost v okno", async () => {
    const { root, run } = await okolje();
    fs.writeFileSync(path.join(root, "upravljanje-zaslona.json"), JSON.stringify({ vklopljen: true, nacin: "vodenje", takojsnjiUkazi: false }));
    const l = laznice(root);
    await zStreznikom(run, l.odv, (pot) => poslji(pot, zahteva({})));
    assert.deepEqual(l.izvedbe, []);
    assert.deepEqual(l.pogovori.map((p) => p.besedilo), ["pomakni dol"]);
  });
});
