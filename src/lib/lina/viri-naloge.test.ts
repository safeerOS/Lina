/**
 * Register virov naloge (lastnik 25. 12. 2026: »Priklopi register na Brave in TinyFish v nalogah«, »register naj živi v binarni
 * datoteki«): izidi isci_splet, brskaj_splet in preberi_stran dobijo oznako [Vn]; ob dostavi izida naloge v pogovor so klikljivi
 * samo naslovi iz registra te naloge, sporocilo nosi znacke. Brez omrezja (lazni Brave, TinyFish in splet).
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { dodajIzidNaloge, preberiZgodovino } from "./asistent-pogovor.server.ts";
import { dostaviZakljuceneIzide, zabeleziCakajoci } from "./izidi-cakajoci.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { klikljiviNaslovi, precistiVireOdgovora } from "./preverba-virov.ts";
import type { SpletOdv } from "./splet.ts";
import { dodajVirNaloge, izBajtov, NAJVEC_VIROV_NALOGE, NAJVEC_ZNAKOV_VIRA, pozabiVireNaloge, vBajte, viriNaloge } from "./viri-naloge.server.ts";

const N1 = "o-0123456789abcdef";
const N2 = "o-fedcba9876543210";
const mapa = () => mkdtemp(path.join(tmpdir(), "lina-viri-naloge-"));
const ctx = (nalogaId: string) => ({ nalogaId, signal: new AbortController().signal });
const orodje = (root: string, ime: string, odv: Parameters<typeof orodjaLine>[1]) => orodjaLine(root, odv).find((o) => o.definicija.ime === ime)!;
type Izid = { ok: boolean; rezultat: string };
const zadnje = async (root: string) => (await preberiZgodovino(root)).at(-1)!;

describe("binarna datoteka registra", () => {
  it("zapis in branje vrneta isto; datoteka ima glavo LVR1 in ni JSON", async () => {
    const root = await mapa();
    assert.equal(await dodajVirNaloge(root, N1, "https://a.example/š", "Besedilo č, 😀.", "Stran A"), "V1");
    assert.equal(await dodajVirNaloge(root, N1, "https://b.example/", "drugo"), "V2");
    assert.equal(await dodajVirNaloge(root, N2, "https://c.example/", "tretje"), "V1");
    const b = await readFile(path.join(root, "viri-nalog.bin"));
    assert.equal(b.subarray(0, 4).toString("latin1"), "LVR1");
    assert.throws(() => JSON.parse(b.toString("utf8")));
    assert.deepEqual(await viriNaloge(root, N1), [
      { id: "V1", naslov: "https://a.example/š", ime: "Stran A", besedilo: "Besedilo č, 😀." },
      { id: "V2", naslov: "https://b.example/", besedilo: "drugo" },
    ]);
    assert.deepEqual(izBajtov(vBajte({ [N2]: [] })), { [N2]: [] });
  });

  it("isti naslov dobi isto oznako, besedilo se dopise; meja virov; ne-https in neznana naloga nista vpisana", async () => {
    const root = await mapa();
    assert.equal(await dodajVirNaloge(root, N1, "https://a.example/", "prvo"), "V1");
    assert.equal(await dodajVirNaloge(root, N1, "https://a.example/", "drugo"), "V1");
    assert.equal((await viriNaloge(root, N1))[0]!.besedilo, "prvo\n\ndrugo");
    assert.equal(await dodajVirNaloge(root, N1, "http://a.example/", "x"), null);
    assert.equal(await dodajVirNaloge(root, N1, "https://a.example/ javascript:x", "x"), null);
    assert.equal(await dodajVirNaloge(root, undefined, "https://a.example/", "x"), null);
    assert.equal(await dodajVirNaloge(root, "../../x", "https://a.example/", "x"), null);
    for (let i = 2; i <= NAJVEC_VIROV_NALOGE; i++) assert.equal(await dodajVirNaloge(root, N1, `https://a.example/${i}`, "x"), `V${i}`);
    assert.equal(await dodajVirNaloge(root, N1, "https://a.example/prevec", "x"), null);
    await pozabiVireNaloge(root, N1);
    assert.deepEqual(await viriNaloge(root, N1), []);
  });

  it("pokvarjena ali odrezana datoteka se ne razclenja; gre v karanteno in register zacne prazen", async () => {
    const root = await mapa();
    await dodajVirNaloge(root, N1, "https://a.example/", "besedilo");
    const pot = path.join(root, "viri-nalog.bin");
    const b = await readFile(pot);
    for (const slab of [b.subarray(0, b.length - 3), Buffer.concat([b, Buffer.from([0])]), Buffer.from("{}"), Buffer.concat([Buffer.from("XXXX"), b.subarray(4)])]) {
      assert.throws(() => izBajtov(slab));
      await writeFile(pot, slab);
      assert.deepEqual(await viriNaloge(root, N1), []);
      assert.deepEqual(await readFile(`${pot}.pokvarjen`), slab);
      // po karanteni vpis spet deluje
      assert.equal(await dodajVirNaloge(root, N1, "https://b.example/", "x"), "V1");
    }
  });

  it("naslov z uporabniskim imenom, smernim znakom ali osamljenim nadomestkom ni vpisan; odrez ne prereze nadomestnega para", async () => {
    const root = await mapa();
    for (const n of ["https://banka.example@evil.example/", "https://u:g@evil.example/", "https://a.example/\u202Egpj.exe", "https://a.example/\uD83D", "https://"])
      assert.equal(await dodajVirNaloge(root, N1, n, "x"), null, n);
    assert.equal(await dodajVirNaloge(root, N1, "https://a.example/", "a".repeat(NAJVEC_ZNAKOV_VIRA - 1) + "😀"), "V1");
    const [v] = await viriNaloge(root, N1);
    assert.equal(v!.besedilo, "a".repeat(NAJVEC_ZNAKOV_VIRA - 1));
  });
});

describe("napaka branja in dostava z id naloge", () => {
  it("datoteke ni mogoce prebrati (ni ENOENT): napaka, ne prazen register", async () => {
    const root = await mapa();
    await mkdir(path.join(root, "viri-nalog.bin"));
    await assert.rejects(viriNaloge(root, N1));
  });

  it("dostava zakljucene naloge poda id naloge, da se prebere njen register", async () => {
    const root = await mapa();
    await zabeleziCakajoci(root, N1, false);
    const objave: [string, string][] = [];
    await dostaviZakljuceneIzide(root, async () => ({ faza: "koncano", odgovor: "Izid.", dogodki: [] }), async (b, id) => void objave.push([b, id]), (st) => st.odgovor ?? "");
    assert.deepEqual(objave, [["Izid.", N1]]);
  });
});

describe("spletna orodja naloge vpisejo vir", () => {
  it("isci_splet (Brave): vsak zadetek dobi oznako, v registru sta naslov in izvlecek", async () => {
    const root = await mapa();
    const isci = async () => [
      { url: "https://novice.example/a", naslov: "Novica A", izvlecki: ["Prvi izvlecek.", "Drugi."] },
      { url: "https://novice.example/b", naslov: "Novica B", izvlecki: ["Tretji."] },
    ];
    const z = await orodje(root, "isci_splet", { isci }).izvedi({ poizvedba: "novice" }, ctx(N1)) as unknown as Izid;
    assert.ok(z.ok);
    assert.match(z.rezultat, /^- \[V1\] Novica A \(https:\/\/novice\.example\/a\)\n {2}Prvi izvlecek\. Drugi\.\n- \[V2\] Novica B/);
    assert.deepEqual(await viriNaloge(root, N1), [
      { id: "V1", naslov: "https://novice.example/a", ime: "Novica A", besedilo: "Prvi izvlecek. Drugi." },
      { id: "V2", naslov: "https://novice.example/b", ime: "Novica B", besedilo: "Tretji." },
    ]);
  });

  it("brskaj_splet (TinyFish): uspesno brskanje vpise naslov, neuspesno ne", async () => {
    const root = await mapa();
    const ok = await orodje(root, "brskaj_splet", { brskaj: async () => ({ ok: true as const, besedilo: "Cena je 12,90 EUR.", koraki: 3 }) as never })
      .izvedi({ naslov: "https://trgovina.example/izdelek", cilj: "poisci ceno" }, ctx(N1)) as unknown as Izid;
    assert.ok(ok.ok);
    assert.match(ok.rezultat, /^Brskanje \[V1\] https:\/\/trgovina\.example\/izdelek:\nCena je/);
    const ne = await orodje(root, "brskaj_splet", { brskaj: async () => ({ ok: false as const, napaka: "ni kljuca" }) as never })
      .izvedi({ naslov: "https://drugo.example/", cilj: "poisci ceno" }, ctx(N1)) as unknown as Izid;
    assert.equal(ne.ok, false);
    assert.deepEqual((await viriNaloge(root, N1)).map((v) => v.naslov), ["https://trgovina.example/izdelek"]);
  });

  it("preberi_stran: vpisan je naslov, ki je bil res prebran, z besedilom strani", async () => {
    const root = await mapa();
    const splet: Pick<SpletOdv, "razresi" | "povezava"> = {
      razresi: async () => ["93.184.216.34"],
      povezava: async (z) => {
        const robots = z.pot === "/robots.txt";
        const telo = Buffer.from(robots ? "" : "<html><head><title>Cenik</title></head><body><p>Servis stane 40 EUR na uro.</p></body></html>");
        return { status: robots ? 404 : 200, glave: { "content-type": robots ? "text/plain" : "text/html; charset=utf-8" }, telo: (async function* () { yield telo; })(), prekini: () => undefined };
      },
    };
    const z = await orodje(root, "preberi_stran", { splet }).izvedi({ naslov: "https://servis.example/cenik" }, ctx(N1)) as unknown as Izid;
    assert.ok(z.ok);
    assert.match(z.rezultat, /^Stran \[V1\] https:\/\/servis\.example\/cenik/);
    const [vir] = await viriNaloge(root, N1);
    assert.equal(vir!.naslov, "https://servis.example/cenik");
    assert.match(vir!.besedilo, /Servis stane 40 EUR na uro/);
  });
});

describe("novice in MCP vpisejo naslov ob klicu", () => {
  it("preberi_novice: v registru so samo povezave postavk; naslov iz teme in iz naslova novice ni vpisan", async () => {
    const root = await mapa();
    const novice = { razresi: async () => ["93.184.216.34"], povezava: async () => ({ status: 500, glave: {}, telo: (async function* () {})(), prekini: () => undefined }), zdaj: () => new Date("2030-01-01T00:00:00Z"), imaBrave: async () => true };
    const isci = async () => [
      { url: "https://novice.example/cebele", naslov: "Čebele https://vnaslovu.example/a (x): https://vnaslovu.example/b", izvlecki: ["x"] },
      { url: "https://uporabnik@evil.example/x", naslov: "Slaba povezava", izvlecki: [] },
      { url: "https://novice.example/brez-naslova", naslov: "", izvlecki: [] },
      { url: "https://novice.example/a b", naslov: "Presledek", izvlecki: [] },
    ];
    const z = (await orodje(root, "preberi_novice", { novice: novice as never, isci }).izvedi({ tema: "https://tema.example/k?d=1 zzz" }, ctx(N1))) as unknown as Izid;
    assert.ok(z.ok);
    assert.match(z.rezultat, /novice\.example\/cebele/);
    assert.deepEqual((await viriNaloge(root, N1)).map((v) => v.naslov), ["https://novice.example/cebele", "https://novice.example/a%20b"], "samo prikazane postavke, s precisceno povezavo");
    assert.match(z.rezultat, /novice\.example\/a%20b/);
    // naslov, ki ga izrisovalnik skrajsa, ne gre v register (sicer bi preverba zaprla vse povezave odgovora)
    assert.equal(await dodajVirNaloge(root, N1, "https://ok.example/5).", "x"), null);
    // oklepaj v poti: izrisovalnik ga ohrani tudi v obliki [x](naslov), zato gre v register in ne zapre drugih povezav
    assert.equal(await dodajVirNaloge(root, N2, "https://sl.wikipedia.org/wiki/Merkur_(planet)", "x"), "V1");
    assert.equal(await dodajVirNaloge(root, N2, "https://novice.example/cebele", "x"), "V2");
    assert.equal(await dodajVirNaloge(root, N2, "https://a.example/x_(y", "x"), null, "oklepaj brez para se v obliki [x](naslov) ne izrise kot ta naslov");
    await dodajIzidNaloge(root, "Glej [Merkur](https://sl.wikipedia.org/wiki/Merkur_(planet)), [tuje](https://tuje.example/a_(b)) in https://novice.example/cebele", N2);
    assert.deepEqual(klikljiviNaslovi((await zadnje(root)).besedilo).sort(), ["https://novice.example/cebele", "https://sl.wikipedia.org/wiki/Merkur_(planet)"]);
    await dodajIzidNaloge(root, `Novice: https://novice.example/cebele , https://tema.example/k?d=1 , https://vnaslovu.example/a , https://vnaslovu.example/b`, N1);
    assert.deepEqual(klikljiviNaslovi((await zadnje(root)).besedilo), ["https://novice.example/cebele"]);
  });
});

describe("dostava izida naloge v pogovor", () => {
  it("klikljiv je samo naslov iz registra te naloge; sporocilo nosi znacko, register naloge se pobrise", async () => {
    const root = await mapa();
    await dodajVirNaloge(root, N1, "https://servis.example/cenik", "Servis stane 40 EUR na uro.", "Cenik");
    await dodajVirNaloge(root, N2, "https://druga-naloga.example/", "x");
    await dodajIzidNaloge(root, "Servis stane 40 EUR [V1]. Glej https://servis.example/cenik, https://druga-naloga.example/ in https://izmisljeno.example/x", N1);
    const s = await zadnje(root);
    assert.deepEqual(klikljiviNaslovi(s.besedilo), ["https://servis.example/cenik"]);
    assert.equal(s.viri?.length, 1);
    assert.deepEqual({ id: s.viri![0]!.id, naslov: s.viri![0]!.naslov, ime: s.viri![0]!.ime }, { id: "V1", naslov: "https://servis.example/cenik", ime: "Cenik" });
    assert.match(s.viri![0]!.izsek, /40 EUR/);
    assert.equal(s.izVirov, true);
    assert.deepEqual(await viriNaloge(root, N1), []);
    assert.equal((await viriNaloge(root, N2)).length, 1);
  });

  it("znacka nastane tudi, ko odgovor vir navede samo z naslovom, brez oznake [Vn]", async () => {
    const viri = [{ id: "V1", naslov: "https://servis.example/cenik", besedilo: "Servis stane 40 EUR na uro." }];
    const p = precistiVireOdgovora("Cenik je na https://servis.example/cenik.", viri, {});
    assert.deepEqual(p.opombe.map((o) => o.id), ["V1"]);
    assert.deepEqual(precistiVireOdgovora("Nic o spletu.", viri, {}).opombe, []);
  });

  it("naloga brez registra: besedilo brez naslovov ostane, izmisljen naslov ni klikljiv, lastnikov ostane", async () => {
    const root = await mapa();
    await dodajIzidNaloge(root, "Datoteka je urejena [1].", N1);
    let s = await zadnje(root);
    assert.equal(s.besedilo, "Datoteka je urejena [1].");
    assert.equal(s.viri, undefined);
    assert.equal(s.brezPreverjenihVirov, undefined);
    await dodajIzidNaloge(root, "Glej https://izmisljeno.example/x", N1);
    s = await zadnje(root);
    assert.deepEqual(klikljiviNaslovi(s.besedilo), []);
    assert.equal(s.brezPreverjenihVirov, true);
  });

  it("izid rutine: ime rutine v narekovajih ne dobi oznake nepreverjen navedek", async () => {
    const root = await mapa();
    await dodajVirNaloge(root, N1, "https://novice.example/a", "Cena je visja kot lani.");
    // tako besedilo sestavi rutine.server.ts (glava v svojem odstavku)
    await dodajIzidNaloge(root, "Rutina »Dnevne novice 2026«:\n\nDanes: cena je višja [V1].", N1);
    const s = await zadnje(root);
    assert.doesNotMatch(s.besedilo, /nepreverjen/);
    assert.deepEqual(s.viri?.map((v) => v.id), ["V1"]);
  });

  it("ponovna dostava iste naloge (register ze pobrisan) ne vrne klikljivega naslova", async () => {
    const root = await mapa();
    await dodajVirNaloge(root, N1, "https://servis.example/cenik", "Servis stane 40 EUR na uro.");
    const izid = "Glej https://servis.example/cenik in https://izmisljeno.example/x";
    await dodajIzidNaloge(root, izid, N1);
    assert.deepEqual(klikljiviNaslovi((await zadnje(root)).besedilo), ["https://servis.example/cenik"]);
    await dodajIzidNaloge(root, izid, N1);
    assert.deepEqual(klikljiviNaslovi((await zadnje(root)).besedilo), []);
  });

  it("registra ni mogoce prebrati: zaprti svet, nobena povezava ni klikljiva", async () => {
    const root = await mapa();
    await mkdir(path.join(root, "viri-nalog.bin"));
    await dodajIzidNaloge(root, "Glej https://izmisljeno.example/x", N1);
    const s = await zadnje(root);
    assert.deepEqual(klikljiviNaslovi(s.besedilo), []);
    assert.equal(s.brezPreverjenihVirov, true);
  });
});
