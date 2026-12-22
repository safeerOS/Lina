// N7 in L1b (0.2.64) zivo: pravi Linin zaslon (Xvfb), pravo vodilo in AT-SPI, program v bwrap. Samo prek scripts/preizkus/zaslon-xvfb.sh.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { izvleciBesedilo, MEJE_LASTNIKA } from "./dokument-izvlecek.server.ts";
import { zazeniNaZaslonu } from "./lokalni-ukazi.server.ts";
import { ustaviZaslon, vklopiZaslon } from "./navidezni-zaslon.server.ts";
import { BESEDILA_PESKOVNIKA, dovoliDatoteko, pocakajPeskovnik, predlogDatoteke, zabeleziZagon } from "./peskovnik-zaslona.server.ts";
import { kontekstUpravljanja, ukazNaZaslonu } from "./upravljanje-zaslona.server.ts";
import { odvisnostiZanke, ZankaZaslona, type Drevo, type IzvedljivKorak } from "./zanka-zaslona.server.ts";
import { ustvariZip } from "./zunanja-koda.ts";

const ZIVO = process.env.LINA_ZASLON_ZIVO === "1" && process.env.LINA_ZASLON_IZOLIRANO === "1";
/** Okno z vnosom poti: gumb pokaze vsebino datoteke, kot jo vidi TA proces, in njegov pid. */
const OKNO = `
import gi, os
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk
w = Gtk.Window(title="PESKOVNIK"); w.set_default_size(500, 300); w.connect("destroy", Gtk.main_quit)
b = Gtk.Box(orientation=1); p = Gtk.Entry(); p.get_accessible().set_name("Pot"); n = Gtk.Label(label="nic"); g = Gtk.Button(label="Preberi")
def beri(_):
    try: v = open(p.get_text()).read().strip()
    except OSError as e: v = type(e).__name__
    n.set_text(f"{os.getpid()} {v}")
g.connect("clicked", beri)
for x in (p, g, n): b.add(x)
w.add(b); w.show_all(); Gtk.main()
`;
const signal = AbortSignal.timeout(1_200_000);
const X = '<?xml version="1.0" encoding="UTF-8"?>', SHEME = "http://schemas.openxmlformats.org/";
const paket = (deli: [string, string][]) => ustvariZip(deli.map(([pot, vsebina]) => ({ pot, vsebina })));
/** Lastnikovi dokumenti: dopis s tremi odstavki, cenik z dvema vrsticama, zapiski. */
const DOKUMENTI = {
  "zapiski.txt": () => "Prva vrstica\nNovak pride v torek.\n",
  "dopis.odt": () => paket([["mimetype", "application/vnd.oasis.opendocument.text"],
    ["META-INF/manifest.xml", `${X}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`],
    ["content.xml", `${X}<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"><office:body><office:text>${["Spoštovani,", "ponudba velja do 15. januarja.", "Lep pozdrav"].map((o) => `<text:p>${o}</text:p>`).join("")}</office:text></office:body></office:document-content>`]]),
  "cenik.xlsx": () => paket([["[Content_Types].xml", `${X}<Types xmlns="${SHEME}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
    ["_rels/.rels", `${X}<Relationships xmlns="${SHEME}package/2006/relationships"><Relationship Id="rId1" Type="${SHEME}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${X}<workbook xmlns="${SHEME}spreadsheetml/2006/main" xmlns:r="${SHEME}officeDocument/2006/relationships"><sheets><sheet name="Cenik" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${X}<Relationships xmlns="${SHEME}package/2006/relationships"><Relationship Id="rId1" Type="${SHEME}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
    ["xl/worksheets/sheet1.xml", `${X}<worksheet xmlns="${SHEME}spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Artikel</t></is></c><c r="B1" t="inlineStr"><is><t>Cena</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Omara</t></is></c><c r="B2"><v>420</v></c></row></sheetData></worksheet>`]]),
};

describe("N7 zivo: program v peskovniku na Lininem zaslonu", { skip: ZIVO ? false : "samo prek scripts/preizkus/zaslon-xvfb.sh" }, () => {
  let root = "", dom = "";
  before(async () => {
    const m = await mkdtemp(path.join(process.env.HOME!, "p-"));
    root = path.join(m, "l");
    dom = process.env.HOME!;
    await mkdir(root);
    await writeFile(path.join(root, "upravljanje-zaslona.json"), JSON.stringify({ vklopljen: true, nacin: "ozadje" }), { mode: 0o600 });
    process.env.PORT ??= "8080"; // kot v Lininem strezniku: programi tecejo z zaprtimi vrati (Landlock TCP in seccomp)
    const z = await vklopiZaslon(root, "ozadje");
    assert.ok(z.ok, JSON.stringify(z));
    await new Promise((r) => setTimeout(r, 1500));
  });
  after(async () => {
    ustaviZaslon(root);
    await pocakajPeskovnik();
  });
  const zazeni = async (koda: string, env: NodeJS.ProcessEnv = {}) => {
    const k = kontekstUpravljanja(root);
    const v = await ukazNaZaslonu(k, "/usr/bin/python3", ["-c", koda], { ...k.ozkoOkolje(), ...env });
    assert.ok(v, "peskovnik deluje");
    const p = spawn(v.program, v.args, { env: v.env, stdio: ["ignore", "ignore", "inherit"], detached: true });
    await zabeleziZagon(root, p.pid!);
    return p;
  };
  /** Prazen Linin zaslon: programi prejsnjega preizkusa koncajo. */
  const znova = async () => {
    ustaviZaslon(root);
    await pocakajPeskovnik();
    assert.ok((await vklopiZaslon(root, "ozadje")).ok);
    await new Promise((r) => setTimeout(r, 1500));
  };
  const zazeniVnos = async (vnos: string) => {
    const k = kontekstUpravljanja(root);
    assert.deepEqual(await zazeniNaZaslonu(k, { rokOkna: 90_000 }, true, "/usr/bin/gtk-launch", [vnos], k.ozkoOkolje()), { ok: true }, vnos);
  };
  const okno = async (pogoj: (d: Drevo) => boolean, poskusov = 60) => {
    const z = odvisnostiZanke(root);
    let d: Drevo | string = "";
    for (let i = 0; i < poskusov; i++) {
      d = await z.beriDrevo(signal);
      if (typeof d !== "string" && pogoj(d)) return d;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`okna ni: ${JSON.stringify(d).slice(0, 600)}`);
  };

  it("AT-SPI drevo, vnos in klik delujejo; dovoljeno datoteko vidi isti proces, nedovoljene ne; ustavitev zaslona pobrise dom", async () => {
    const pot = path.join(dom, "porocilo.txt");
    await writeFile(pot, "vsebina porocila");
    await zazeni(OKNO);
    const z = odvisnostiZanke(root);
    const beri = async (p: string) => {
      const d = await okno((x) => x.elementi.some((e) => e.ime === "Preberi"));
      const el = (ime: string) => d.elementi.find((e) => e.ime === ime)!;
      const prej = d.elementi.find((e) => e.vloga === "label" && e.ime !== "Preberi")?.ime;
      // polje je drugic ze izpolnjeno: brez izrecne zamenjave vnosa ni
      if (el("Pot").znakov) assert.equal((await z.izvedi({ vrsta: "vnesi", element: el("Pot"), besedilo: p }, signal)).ok, false);
      for (const k of [{ vrsta: "vnesi", element: el("Pot"), besedilo: p, ...(el("Pot").znakov ? { nacin: "zamenjaj" } : {}) }, { vrsta: "klik", element: el("Preberi") }] as IzvedljivKorak[]) {
        const r = await z.izvedi(k, signal);
        assert.ok(r.ok, r.opis);
      }
      const po = await okno((x) => x.elementi.some((e) => e.vloga === "label" && e.ime !== prej && /^\d+ /.test(e.ime)));
      return po.elementi.find((e) => /^\d+ /.test(e.ime))!.ime.split(" ");
    };
    const [pid, prej] = await beri(pot);
    assert.equal(prej, "FileNotFoundError", "lastnikova datoteka ni vidna");
    const p = await predlogDatoteke(root, pot, "branje");
    assert.ok(!("napaka" in p), JSON.stringify(p));
    const d = await dovoliDatoteko(root, "zanka", p);
    assert.ok(!("napaka" in d));
    const [pid2, ...vsebina] = await beri(d.pot);
    assert.deepEqual([pid2, vsebina.join(" ")], [pid, "vsebina porocila"], "isti pid, brez ponovnega zagona");
    assert.ok(existsSync(path.join(root, "linin-zaslon-naloga", "dom")));
  });

  it("vrata Lininega streznika in adb (5037) so programu zaprta, drug lokalni streznik ne; brez znanih vrat ga Lina ne zazene in pove, zakaj", async () => {
    const drug = createServer((c) => c.end());
    await new Promise<void>((r) => drug.listen(0, "127.0.0.1", r));
    // samo povezava, brez bajtov: na tem racunalniku lahko tece pravi streznik adb; poslusalec za pravilo ni potreben
    const cilji = [[2, "127.0.0.1", Number(process.env.PORT)], [10, "::1", Number(process.env.PORT)], [2, "127.0.0.1", 5037], [10, "::1", 5037], [2, "127.0.0.1", (drug.address() as AddressInfo).port]];
    const p = await zazeni(`import errno, os, socket
def povezi(d, *n):
    with socket.socket(d) as s: s.settimeout(5); return errno.errorcode.get(s.connect_ex(n), "POVEZAN")
open(os.path.expanduser("~/vrata.txt"), "w").write(" ".join(povezi(*c) for c in ${JSON.stringify(cilji)}))`);
    if (p.exitCode === null) await new Promise((r) => p.once("exit", r));
    drug.close();
    assert.equal(await readFile(path.join(root, "linin-zaslon-naloga", "dom", "vrata.txt"), "utf8"), "EACCES EACCES EACCES EACCES POVEZAN");
    const vrata = process.env.PORT, k = kontekstUpravljanja(root), spi = () => zazeniNaZaslonu(k, { rokOkna: 500 }, false, "/usr/bin/sleep", ["5"], k.ozkoOkolje());
    delete process.env.PORT;
    try {
      const r = await spi();
      assert.ok(!r.ok && Object.values(BESEDILA_PESKOVNIKA).some((b) => b["neznana-vrata"] === r.razlog), JSON.stringify(r));
    } finally {
      process.env.PORT = vrata;
    }
    assert.deepEqual(await spi(), { ok: true, brezOkna: true });
  });

  it("L1b: okno brez drevesa da predogled samo sebe; ista slika se ob nespremenjenem oknu ponovi", async () => {
    ustaviZaslon(root);
    await pocakajPeskovnik();
    assert.equal(existsSync(path.join(root, "linin-zaslon-naloga")), false, "zacasni dom je izbrisan");
    assert.ok((await vklopiZaslon(root, "ozadje")).ok);
    await new Promise((r) => setTimeout(r, 1500));
    const poslano: string[] = [];
    // program brez dostopnosti: AT-SPI most izklopljen pred uvozom Gtk
    await zazeni(`import os\nos.environ["NO_AT_BRIDGE"]="1"\nos.environ["GTK_A11Y"]="none"\n${OKNO.replace("PESKOVNIK", "Platno").replace("p = Gtk.Entry()", "p = Gtk.Label()").replace("p.get_text()", "''")}`);
    const d = await okno((x) => x.brezDrevesa === true);
    const z = odvisnostiZanke(root, { slikaOkna: { mozgani: async () => ({ provider: "anthropic", model: "m" }), klic: async (v) => (poslano.push(v.priponke![0]!.podatki), { ok: true, text: "[[tocka: 500 | 100 | gumb]]" }) } });
    const s = await z.slika!.pripravi(d);
    assert.ok(s, "slika je na voljo");
    assert.equal(poslano.length, 0);
    assert.deepEqual([s.png.readUInt32BE(16), s.png.readUInt32BE(20)], [d.okvir![2], d.okvir![3]]);
    assert.equal(await z.slika!.enaka(s), true);
    const t = await z.slika!.tocka(s, "klikni gumb", signal);
    assert.deepEqual([t?.x, poslano.length], [Math.round(d.okvir![2] / 2), 1]);
    const r = await z.izvedi({ vrsta: "klik", element: { id: "", vloga: "točka", ime: "", obseg: null, polje: false, tocka: [Math.round(d.okvir![2] / 2), 40] } }, signal);
    assert.ok(r.ok, r.opis);
    assert.equal(readdirSync(root).some((i) => /\.png$/.test(i)), false);
    // drugo okno nad njim: slike ni
    await zazeni(OKNO.replace("PESKOVNIK", "Drugo").replace("w.set_default_size(500, 300)", "w.set_default_size(1900, 1000)"));
    await okno((x) => x.okno === "Drugo");
    assert.equal(await z.slika!.pripravi(d), null, "prekrito okno");
    assert.match(await readFile(path.join(root, "upravljanje-zaslona.json"), "utf8"), /ozadje/);
  });

  /*
   * Pregled 22. 12. 2026 (BLOCK): LibreOffice ima svoj profil AppArmor in do vticnikov iz drugega prostora priklopov ne pride. POZOR: Xvfb brez
   * »-nolisten local« bi bil dosegljiv tudi po abstraktnem vticniku in bi ta preizkus lazno uspel; Linin zaslon ga ima izklopljenega.
   */
  it("LibreOffice pride do zaslona in vodila prek posrednika: Writer z vnosom, ob njem Calc in se en Writer; program brez profila posrednika nima", async () => {
    await znova();
    const ukaz = (pid: number) => readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
    const videni = new Set<number>();
    const odpri = async (vnos: string, vloga: string) => {
      await zazeniVnos(vnos);
      const d = await okno((x) => x.pid !== undefined && !videni.has(x.pid) && / — LibreOffice (?:Writer|Calc)$/.test(x.okno) && x.elementi.some((e) => e.polje && e.vloga === vloga), 160);
      videni.add(d.pid!);
      assert.ok(ukaz(d.pid!).includes("/tmp/.izvirniki/x"), "okno ima PID ovojnice s posrednikom");
      return d;
    };
    const d = await odpri("libreoffice-writer", "paragraph"), B = "Pozdrav Ana, račun 1.284,35 EUR.";
    const r = await odvisnostiZanke(root).izvedi({ vrsta: "vnesi", element: d.elementi.find((e) => e.polje && e.vloga === "paragraph")!, besedilo: B }, signal);
    assert.ok(r.ok, r.opis);
    await okno((x) => x.elementi.some((e) => e.besedilo === B));
    await odpri("libreoffice-calc", "table cell");
    await odpri("libreoffice-writer", "paragraph");
    assert.equal(videni.size, 3, "trije hkratni zagoni, vsak s svojim profilom");
    await zazeni(OKNO);
    const p = await okno((x) => x.okno === "PESKOVNIK");
    assert.deepEqual(ukaz(p.pid!).slice(0, 3), ["/usr/bin/python3", "-c", OKNO], "PID okna je program sam");
  });

  /** Prava zanka brez modela: korak = vrsta, vrstica elementa v sporocilu (vzorec) in ostanek. Lastnik vsako vprasanje potrdi. */
  const vodi = async (cilj: string, koraki: readonly (readonly [string, string?, string?])[], premislek = 0, zNarocilom = false) => {
    const vprasanja: string[] = [], dogodki = new Set<string>();
    let i = 0, oddan = false, zeton = "", zadnje = "";
    const z: ZankaZaslona = new ZankaZaslona({ ...odvisnostiZanke(root), najvecKorakov: 40, najvecMs: 900_000, ...(zNarocilom ? { dovoljenje: (n: string) => ({ omejeno: false, zapis: (pot: string) => /popravi|zamenjaj/.test(n) && n.includes(path.basename(pot)) }) } : {}), model: async (_navodilo, sporocilo) => {
      zadnje = sporocilo;
      // zavrnjen korak (okno se je med potrditvijo se sestavljalo) se ponovi
      if (oddan && /^Izid zadnjega koraka: (?:izvedeno|datoteka je (?:na voljo|odprta)|rekel si konec;)/m.test(sporocilo)) i++;
      const [vrsta, element, ostalo = ""] = koraki[i]!;
      const st = element && new RegExp(String.raw`^\[(\d+)\] ${element}`, "m").exec(sporocilo)?.[1];
      oddan = !element || !!st;
      return oddan ? `[[korak: ${[vrsta, st].filter(Boolean).join(" ")}${ostalo}]]` : "[[korak: poglej vse]]";
    } }, (s) => {
      s.potek.forEach((x) => dogodki.add(x));
      if (!s.zeton || s.zeton === zeton) return;
      zeton = s.zeton;
      vprasanja.push(s.vprasanje!.besedilo);
      setTimeout(() => z.odgovor(s.vprasanje!.moznosti[0]!, s.zeton), s.vprasanje!.besedilo.startsWith("ZAMENJAM") ? premislek : 0);
    });
    z.ukaz(cilj, true);
    await z.tek;
    const s = z.stanje();
    assert.equal(s.faza, "koncano", `${s.izid} | korak ${i} | ${vprasanja.at(-1)} | ${zadnje.slice(0, 1500)}`);
    return { izid: s.izid, vprasanja, dovoljeno: [...dogodki].filter((x) => x.startsWith("Dovoljeno z naročilom: ")) };
  };
  const zapisiDokument = async (ime: keyof typeof DOKUMENTI) => {
    const pot = path.join(dom, "Dokumenti", ime);
    await mkdir(path.dirname(pot), { recursive: true });
    await writeFile(pot, DOKUMENTI[ime]());
    return pot;
  };
  const beriDokument = async (pot: string) => (pot.endsWith(".txt") ? readFile(pot, "utf8") : (await izvleciBesedilo(path.basename(pot), await readFile(pot), MEJE_LASTNIKA)).besedilo);
  /** Prek okna za odpiranje v programu, ki ze tece: 5 potrditev. */
  const prekOkna = (ime: string) => [["datoteka spreminjanje", "", `| ~/Dokumenti/${ime}`], ["klik", 'push button "Open"'], ["klik", 'table cell "Dovoljeno"'], ["klik", 'table cell "spreminjanje"'], ["klik", 'table cell "[0-9a-f]{8}"'], ["klik", `table cell "${ime}"`]] as const;
  const DOPIS = [["popravi", 'paragraph "".*15\\. januarja', " | 15. januarja => 31. januarja"], ["tipka Ctrl+S"], ...Array(2).fill(["konec", 'paragraph "".*31\\. januarja', " | Ponudba velja do 31. januarja."])];
  // brez odvisnosti `dovoljenje` odpiranje, vnos in Ctrl+S s svojo potrditvijo; z njo (lastnik 22. 12. 2026 16:34) samo, cesar v narocilu ni (oblika .xlsx)
  for (const [ime, program, potrditev, zNarocilom, cilj, premislek, koraki, povzetek, besedilo] of [
    ["dopis.odt", "LibreOffice Writer", 3, 0, "popravi 15. januarja v 31. januarja in shrani", 0, DOPIS, "Ponudba velja do 31. januarja.", /ponudba velja do 31\. januarja\./],
    // lastnik o celici premisli dlje, kot vmesnik dostopnosti hrani njen predmet (30 s)
    ["cenik.xlsx", "LibreOffice Calc", 4, 1, "zamenjaj ceno 420 s 450 in shrani", 35_000, [["zamenjaj", 'table cell "B2"', " | 450"], ["tipka Ctrl+S"], ["klik", 'push button "Use Excel'], ...Array(2).fill(["konec", 'table cell "B2"', " | Omara stane 450."])], "Omara stane 450.", /Omara\D+450\b/],
    ["zapiski.txt", "", 3, 0, "popravi Novak v Kovač in shrani", 0, [["popravi", 'text "".*Novak', " | Novak => Kovač"], ["tipka Ctrl+S"], ...Array(2).fill(["konec", 'text "".*Kovač', " | Kovač pride v torek."])], "Kovač pride v torek.", /^Prva vrstica\nKovač pride v torek\.\n$/],
  ] as const) for (const dovoljeno of [false, true]) it(`cela pot od praznega zaslona do izvirnika: ${ime}, potrditev ${dovoljeno ? `${zNarocilom} (dovoljenje iz narocila)` : potrditev}`, async () => {
    const pot = await zapisiDokument(ime);
    await znova();
    const r = await vodi(`V dokumentu ~/Dokumenti/${ime} ${cilj}`, [["odpri spreminjanje", "", `| ~/Dokumenti/${ime}`], ...koraki], premislek, dovoljeno);
    assert.ok(r.izid.startsWith(povzetek) && r.izid.includes(`Shranjeno: ${ime}; prejšnja različica je v kopijah.`), r.izid);
    assert.deepEqual([r.vprasanja.length, r.dovoljeno.length], dovoljeno ? [zNarocilom, 4] : [potrditev, 0], [...r.vprasanja, ...r.dovoljeno].join("\n"));
    if (!dovoljeno) assert.match(r.vprasanja[0]!, new RegExp(`^Odprem datoteko »${pot}« \\(\\d+ K?B\\) v programu »${program}.*« na svojem zaslonu\\? Obseg: tudi spreminjanje`));
    assert.match(await beriDokument(pot), besedilo);
  });
  for (const dovoljeno of [false, true]) it(`dokument samo za branje: potrditev ${dovoljeno ? "0 (dovoljenje iz narocila)" : 1}, brez vmesnih oken; odgovor je na zaslonu, izvirnik je nespremenjen`, async () => {
    const pot = await zapisiDokument("dopis.odt"), prej = await readFile(pot);
    await znova();
    const r = await vodi("Odpri ~/Dokumenti/dopis.odt in povej, do kdaj velja ponudba", [["odpri branje", "", "| ~/Dokumenti/dopis.odt"], ...Array(2).fill(["konec", 'paragraph "ponudba velja do 15\\. januarja', " | Do 15. januarja."])], 0, dovoljeno);
    assert.deepEqual([r.vprasanja.length, r.dovoljeno.length], dovoljeno ? [0, 1] : [1, 0], r.vprasanja.join("\n"));
    assert.match(r.izid, /^Do 15\. januarja\. .*Ničesar nisem spremenila\.$/);
    assert.deepEqual(await readFile(pot), prej);
  });
  it("hkratni odpiranji: vsak dokument v svojem oknu", async () => {
    await znova();
    const d = odvisnostiZanke(root).datoteke!;
    const izidi = await Promise.all((["dopis.odt", "cenik.xlsx"] as const).map(async (ime) => {
      const pot = await zapisiDokument(ime), p = await d.predlog(pot, "spreminjanje"), program = await d.program!(pot);
      assert.ok(!("napaka" in p) && "id" in program, JSON.stringify([p, program]));
      const r = await d.dovoli(p);
      assert.ok(!("napaka" in r));
      return d.odpri!(program.id, r.pot, signal);
    }));
    assert.deepEqual(izidi, [{ ok: true }, { ok: true }]);
    await okno((x) => ["dopis.odt — LibreOffice Writer", "cenik.xlsx — LibreOffice Calc"].every((n) => [x.okno, ...(x.okna ?? []).map((o) => o.naslov)].includes(n)), 240);
  });
  it("cela pot v programu, ki ze tece: dovoljena datoteka prek njegovega okna za odpiranje", async () => {
    const pot = await zapisiDokument("dopis.odt");
    await znova();
    await zazeniVnos("libreoffice-writer");
    await okno((x) => x.elementi.some((e) => e.polje), 160);
    const r = await vodi("V dokumentu dopis.odt popravi podatek in shrani", [...prekOkna("dopis.odt"), ...DOPIS] as [string, string?, string?][]);
    assert.ok(r.izid.startsWith("Ponudba velja do 31. januarja.") && r.izid.includes("Shranjeno: dopis.odt; prejšnja različica je v kopijah."), r.izid);
    assert.match(r.vprasanja[0]!, new RegExp(`potrebuje datoteko »${pot}«.*tudi spreminjanje`));
    assert.match(await beriDokument(pot), /ponudba velja do 31\. januarja\./);
  });
});
