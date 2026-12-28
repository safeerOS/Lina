import assert from "node:assert/strict";
import { assertNacin } from "./preizkus-nacin.ts";
import { chmod, mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire, stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { jeHttpsZahteva, moznostiBrisanjaSeje, moznostiPiskotkaSeje } from "./seja-piskotek.ts";
import {
  DATOTEKA_OKNA,
  DATOTEKA_SPOMINA,
  NAJDALJSI_OSNUTEK,
  OHRANI_OB_POZABI,
  PREDPONA_PODOKEN,
  pocistiPodokna,
  PREDPONA_LOKALNIH,
  pocistiLokalnoShrambo,
  pozabiSpomin,
  prazenSpomin,
  razberiSpomin,
  uporabiPopravek,
} from "./spomin-vmesnika.ts";
import { kljucPodokna, NASTAVITVE } from "./podokna-definicije.ts";
import { pozabiSpominVmesnika, preberiSpominVmesnika, shraniSpominVmesnika } from "./spomin-vmesnika.server.ts";

// NALOGA-58 (29. 11. 2026): Lina si zapomni, kje je uporabnik ostal; stikalo (privzeto vklopljeno) in »Pozabi«.
const TU = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(TU, "..", "..");
const zahtevaj = createRequire(import.meta.url);
const lupina = zahtevaj("../../../lupina/pomocniki.js") as {
  oknoZaObnovo: (b: string, d: Array<{ x: number; y: number; width: number; height: number }>) => null | Record<string, number | boolean>;
  smemZapomnitiOkno: (b: string | null) => boolean;
  zapisOkna: (m: { x: number; y: number; width: number; height: number }, p: boolean) => string;
};

async function nova() {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-n58-"));
  const token = await setupOwner("geslo-test-1234", dir);
  return { dir, token };
}

class LaznaShramba {
  m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

describe("NALOGA-58 tocka 3: branje zapisa nikoli ne zrusi vmesnika", () => {
  it("manjkajoc, star ali tuj zapis da privzete vrednosti (stikalo vklopljeno)", () => {
    for (const z of [null, undefined, { v: 0, stran: "koledar" }, { v: 99, osnutek: "a" }, { v: 1, stran: 5, osnutek: {}, drsniki: "x" }]) {
      const s = razberiSpomin(z);
      assert.equal(s.zapomni, true);
      assert.equal(s.stran, null);
      assert.equal(s.osnutek, "");
      assert.deepEqual(s.drsniki, {});
    }
  });
  it("izklop stikala prezivi tudi zapis neznane razlicice; vrednost, ki ni objekt, izklopi", () => {
    assert.equal(razberiSpomin({ v: 99, zapomni: false }).zapomni, false);
    for (const z of ["x", 42, [], true]) assert.deepEqual(razberiSpomin(z), prazenSpomin(false), String(z));
    for (const v of ["false", 0, null, "da"]) assert.equal(razberiSpomin({ v: 1, zapomni: v, stran: "imenik" }).zapomni, false, `zapomni=${JSON.stringify(v)}`);
    assert.equal(razberiSpomin({ v: 1, zapomni: true }).zapomni, true);
  });
  it("pokvarjen JSON na disku: brez zrusitve, stikalo izklopljeno (ne vklopi se tiho), izrecen vklop zapis popravi", async () => {
    const { dir, token } = await nova();
    await writeFile(path.join(dir, DATOTEKA_SPOMINA), "{ to ni json", { mode: 0o600 });
    assert.deepEqual(await preberiSpominVmesnika(token, dir), prazenSpomin(false));
    await shraniSpominVmesnika({ stran: "koledar", osnutek: "zasebno" }, token, dir);
    assert.equal(await readFile(path.join(dir, DATOTEKA_SPOMINA), "utf8"), "{ to ni json", "osnutek se ob izklopu ne zapise");
    await shraniSpominVmesnika({ zapomni: true, stran: "koledar" }, token, dir);
    assert.equal(JSON.parse(await readFile(path.join(dir, DATOTEKA_SPOMINA), "utf8")).stran, "koledar");
  });
  it("vsebina `null` je pokvarjena (izklop), ne »ni datoteke«", async () => {
    const { dir, token } = await nova();
    await writeFile(path.join(dir, DATOTEKA_SPOMINA), "null", { mode: 0o600 });
    assert.equal((await preberiSpominVmesnika(token, dir)).zapomni, false);
  });
  it("neberljiva datoteka: branje, zapis in »Pozabi« javijo napako in ne prepisejo; izrecen izklop uspe", async (t) => {
    if (process.platform === "win32" || process.getuid?.() === 0) return t.skip("chmod 000 ne prepreci branja");
    const { dir, token } = await nova();
    const f = path.join(dir, DATOTEKA_SPOMINA);
    await writeFile(f, JSON.stringify({ v: 1, zapomni: true, stran: "imenik" }), { mode: 0o600 });
    await chmod(f, 0o000);
    try {
      await assert.rejects(preberiSpominVmesnika(token, dir), "odjemalec napake ne predpomni kot izklop");
      await assert.rejects(shraniSpominVmesnika({ stran: "koledar" }, token, dir));
      await assert.rejects(pozabiSpominVmesnika(token, dir));
    } finally {
      await chmod(f, 0o600);
    }
    assert.equal(JSON.parse(await readFile(f, "utf8")).stran, "imenik", "vsebina nespremenjena");
    await chmod(f, 0o000);
    try {
      assert.equal((await shraniSpominVmesnika({ zapomni: false }, token, dir)).zapomni, false);
    } finally {
      await chmod(f, 0o600);
    }
    assert.deepEqual(JSON.parse(await readFile(f, "utf8")), prazenSpomin(false));
  });
  it("izrecen izklop prepise pokvarjeno ali nenormalizirano datoteko s cistim zapisom", async () => {
    const { dir, token } = await nova();
    await writeFile(path.join(dir, DATOTEKA_SPOMINA), JSON.stringify({ v: 1, zapomni: false, osnutek: "geslo123 ostanek" }), { mode: 0o600 });
    await shraniSpominVmesnika({ zapomni: false }, token, dir);
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, DATOTEKA_SPOMINA), "utf8")), prazenSpomin(false));
    assertNacin((await stat(path.join(dir, DATOTEKA_SPOMINA))).mode, 0o600);
  });
});

describe("NALOGA-58 tocka 1: zapomni si zaslon, podokno, osnutek, drsnik in filter", () => {
  it("zapis prezivi novo branje (nova vrata lupine ne vplivajo: zapis je v mapi podatkov)", async () => {
    const { dir, token } = await nova();
    await shraniSpominVmesnika({ stran: "pogovor", osnutek: "Pokliči jutri ob", podokna: { nast: "glas" }, drsniki: { imenik: 840 }, filtri: { "klici.filter": "nujno" } }, token, dir);
    const s = await preberiSpominVmesnika(token, dir);
    assert.equal(s.stran, "pogovor");
    assert.equal(s.osnutek, "Pokliči jutri ob");
    assert.deepEqual(s.podokna, { nast: "glas" });
    assert.deepEqual(s.drsniki, { imenik: 840 });
    assert.deepEqual(s.filtri, { "klici.filter": "nujno" });
  });
  it("pocasi nalozen spomin ne prepise filtra in osnutka, ki ju je lastnik ze izbral ali vpisal", () => {
    // pozene pravi odziv zaslona na nalozen spomin (brez React)
    const vir = (datoteka: string) => readFileSync(path.join(SRC, "components/lina2", datoteka), "utf8");
    const obNalozenem = (datoteka: string, okolje: Record<string, unknown>) => {
      const m = /naloziSpomin\(\)\.then\((\(sp\) => \{[\s\S]*?\n    \})\);/.exec(vir(datoteka));
      assert.ok(m, datoteka);
      return new Function(...Object.keys(okolje), `return ${stripTypeScriptTypes(`(${m[1]})`)}`)(...Object.values(okolje)) as (sp: unknown) => void;
    };
    const stanje = <T,>(v: T) => ({ v, nastavi(n: T | ((prej: T) => T)) { this.v = typeof n === "function" ? (n as (prej: T) => T)(this.v) : n; } });
    const brezIzbire = JSON.parse(/setFilter\] = useState<[^>]*>\(([^)]*)\)/.exec(vir("prevzeti-klici.tsx"))![1]!) as string | null;
    for (const [izbran, prav] of [[brezIzbire, "telefon"], ["racunalnik", "racunalnik"], ["vsi", "vsi"]] as const) {
      const filter = stanje<string | null>(izbran);
      obNalozenem("prevzeti-klici.tsx", { zivo: true, FILTRI_KLICEV: ["vsi", "telefon", "racunalnik"], setFilter: filter.nastavi.bind(filter), setKratkiKlici() {}, setFilterNalozen() {} })({ filtri: { "klici.filter": "telefon" } });
      assert.equal(filter.v, prav);
    }
    for (const [vpisano, vidno, shranjeno] of [["", "star", []], ["nov", "nov", [{ osnutek: "nov" }]]] as Array<[string, string, unknown[]]>) {
      const besedilo = stanje(vpisano);
      const zapisi: unknown[] = [];
      const obnovljen = { current: null };
      obNalozenem("pogovor.tsx", { zivo: true, kompakt: true, osnutekNalozen: {}, obnovljen, polje: { current: { value: vpisano } }, setBesedilo: besedilo.nastavi.bind(besedilo), zapomniSi: (p: unknown) => zapisi.push(p) })({ osnutek: "star", filtri: {} });
      assert.deepEqual([besedilo.v, zapisi], [vidno, shranjeno], "vpisano med nalaganjem se shrani takoj, ne sele ob naslednji tipki");
      assert.equal(obnovljen.current, vpisano ? null : "star");
    }
    // polje je ob kliku na »Pozabi« zaprto (Nastavitve so druga stran): ob dogodku je v njem samo besedilo, napisano po kliku
    assert.doesNotMatch(vir("pogovor.tsx"), /DOGODEK_POZABI/, "novega besedila »Pozabi« ne izbrise");
  });

  it("prazen osnutek (po poslanem sporocilu) izbrise prejsnjega", async () => {
    const { dir, token } = await nova();
    await shraniSpominVmesnika({ osnutek: "pol stavka" }, token, dir);
    await shraniSpominVmesnika({ osnutek: "" }, token, dir);
    assert.equal((await preberiSpominVmesnika(token, dir)).osnutek, "");
  });
  it("zadnja izbira modela za pogovor je ze shranjena na strezniku (ponudniki.json, mozgani-popravki.test.ts M4)", () => {
    const vir = readFileSync(path.join(TU, "keys.server.ts"), "utf8");
    assert.match(vir, /await zapisiPonudnike\(root, \{ ponudniki: trenutno\.ponudniki, pogovor \}\)/);
  });
});

describe("NALOGA-58 tocka 2: samo lastnik, bel seznam polj, meje", () => {
  it("brez seje ni branja ne zapisa (osnutek je vsebina pogovora)", async () => {
    const { dir } = await nova();
    await assert.rejects(preberiSpominVmesnika(null, dir));
    await assert.rejects(shraniSpominVmesnika({ stran: "domov" }, "ponarejen", dir));
    await assert.rejects(pozabiSpominVmesnika(null, dir));
  });
  it("neznana polja, __proto__, NaN in predolge vrednosti se zavrzejo", () => {
    const zlo = JSON.parse('{"__proto__":{"x":1},"kljuc":"sk-skrivnost","stran":"../etc","drsniki":{"a":-1,"b":1e99,"c":12.4},"filtri":{"__proto__":"x","Velike":"x","f":"' + "z".repeat(300) + '"}}');
    const s = uporabiPopravek(prazenSpomin(), zlo);
    assert.deepEqual(Object.keys(s).sort(), ["drsniki", "filtri", "izbrisano", "osnutek", "podokna", "stikalo", "stran", "v", "vpisan", "zapomni"]);
    assert.equal(s.stran, null);
    assert.deepEqual(s.drsniki, { c: 12 });
    assert.deepEqual(s.filtri, {});
    assert.equal(({} as Record<string, unknown>).x, undefined);
    assert.equal(uporabiPopravek(prazenSpomin(), { osnutek: "a".repeat(NAJDALJSI_OSNUTEK + 50) }).osnutek.length, NAJDALJSI_OSNUTEK);
  });
  it("osnutek sprejme toliko znakov kot polje v Pogovoru; krajsa meja bi dolgo besedilo ob vrnitvi na zaslon skrajsala", async () => {
    const { dir, token } = await nova();
    const dolg = "č".repeat(90_000);
    await shraniSpominVmesnika({ osnutek: dolg }, token, dir);
    assert.equal((await preberiSpominVmesnika(token, dir)).osnutek, dolg);
    assert.match(readFileSync(path.join(SRC, "components/lina2/pogovor.tsx"), "utf8"), /maxLength=\{NAJDALJSI_OSNUTEK\}/);
  });
  it("starejsi osnutek (obtical zapis, druga stran iste Line) ne prepise novejsega, pozabljenega ali izklopljenega; ostalo iz istega zapisa velja", async () => {
    const { dir, token } = await nova();
    const shrani = (p: unknown) => shraniSpominVmesnika(p, token, dir);
    const osnutek = async (besedilo: string, vpisan: unknown) => (await shrani({ osnutek: besedilo, vpisan })).osnutek;
    const t = Date.now() - 1000;
    assert.equal(await osnutek("novejsi", t + 2), "novejsi");
    const s = await shrani({ osnutek: "starejsi", vpisan: t + 1, stran: "imenik" });
    assert.deepEqual([s.osnutek, s.stran], ["novejsi", "imenik"]);
    await pozabiSpominVmesnika(token, dir, t + 4);
    assert.equal(await osnutek("vpisan pred klikom »Pozabi«", t + 3), "");
    assert.deepEqual((await shrani({ filtri: { "klici.filter": "skrivno" }, vpisan: t + 3 })).filtri, {}, "tudi iskanje, vpisano pred klikom");
    assert.equal((await shrani({ stran: "klici" })).stran, "klici", "zapis brez casa velja za najnovejsega");
    assert.equal(await osnutek("vpisan po kliku", t + 5), "vpisan po kliku");
    await pozabiSpominVmesnika(token, dir, t); // zapoznel klik druge strani: kar je vpisano po njem, ostane, meja se ne premakne nazaj
    assert.equal(await osnutek("starejsi od izbrisanega", t + 4), "vpisan po kliku");
    await shrani({ zapomni: false, vpisan: t + 7 });
    await shrani({ zapomni: true, vpisan: t + 9 });
    assert.equal(await osnutek("vpisan ob izklopljenem stikalu", t + 8), "");
    assert.equal(await osnutek("vpisan po vklopu", t + 10), "vpisan po vklopu");
    await shrani({ zapomni: false, vpisan: t + 13 });
    await shrani({ zapomni: true, vpisan: t + 11 }); // zapoznel klik druge strani
    assert.equal(await osnutek("vpisan pred izklopom", t + 12), "");
    await pozabiSpominVmesnika(token, dir, t + 20);
    await shrani({ zapomni: false, vpisan: t + 15 }); // tudi zapoznel izklop meje ne premakne nazaj
    await shrani({ zapomni: true, vpisan: t + 16 });
    assert.equal(await osnutek("vpisan pred zadnjim »Pozabi«", t + 18), "");
    await shrani({ osnutek: "vpisan med izklopom in vklopom", vpisan: t + 21 });
    await shrani({ zapomni: true, vpisan: t + 23 });
    await writeFile(path.join(dir, DATOTEKA_OKNA), "{}");
    const po = await shrani({ zapomni: false, vpisan: t + 20 }); // izklop, ki ga je vklop prehitel
    assert.deepEqual([po.zapomni, po.osnutek, readdirSync(dir).includes(DATOTEKA_OKNA)], [true, "", false]);
    assert.equal(await osnutek("vpisan po vklopu", t + 24), "vpisan po vklopu");
  });
  it("vrstni red prihoda (zaprtje strani, dve okni) ne spremeni izida: velja zadnji klik na stikalo, izbrisano se ne vrne", () => {
    let x = 7;
    const nak = (n: number) => (x = (x * 48271) % 2147483647) % n;
    const zdaj = Date.now();
    const VRSTE = ["osnutek", "osnutek", "stran", "pozabi", "izklop", "vklop"] as const;
    for (let krog = 0; krog < 6000; krog++) {
      const dejanja = Array.from({ length: 2 + nak(5) }, (_, i) => ({ cas: zdaj - 100 + i, vrsta: VRSTE[nak(6)]! }));
      // resnica po casu klikov in vpisov
      let vklopljeno = true;
      const veljavno: Record<"osnutek" | "stran", number[]> = { osnutek: [], stran: [] }; // cesar ni nic izbrisalo; ostati mora zadnji osnutek
      for (const { cas, vrsta } of dejanja) {
        if (vrsta === "osnutek" || vrsta === "stran") veljavno[vrsta].push(...(vklopljeno ? [cas] : []));
        else if (vrsta !== "vklop") [veljavno.osnutek, veljavno.stran] = [[], []];
        if (vrsta === "vklop" || vrsta === "izklop") vklopljeno = vrsta === "vklop";
      }
      const prav = veljavno.osnutek.at(-1) ?? 0;
      const prihod = [...dejanja];
      for (let i = krog % 4 ? prihod.length - 1 : 0; i > 0; i--) {
        const j = nak(i + 1);
        [prihod[i], prihod[j]] = [prihod[j]!, prihod[i]!];
      }
      let [s, smeIzostati, trijeKliki] = [prazenSpomin(), false, false];
      for (const { cas, vrsta } of prihod) {
        // ob izklopljenem stikalu se nic ne shrani: osnutek sme izostati samo, ce je prisel takrat ali pred starejsim izklopom
        // (ali ce sta izklop prehitela dva vklopa: trije kliki na poti hkrati so mogoci samo iz treh oken)
        if (cas === prav) smeIzostati = !s.zapomni;
        else if (vrsta === "izklop") [smeIzostati, trijeKliki] = [smeIzostati || cas < prav, trijeKliki || (cas < s.stikalo && prav < s.stikalo)];
        const vpis = { [vrsta]: `x${cas}`, vpisan: cas };
        s = vrsta === "pozabi" ? pozabiSpomin(s, cas) : uporabiPopravek(s, vrsta === "osnutek" || vrsta === "stran" ? vpis : { zapomni: vrsta === "vklop", vpisan: cas });
      }
      const opis = `krog ${krog}: ${prihod.map((d) => `${d.vrsta}@${d.cas - zdaj + 100}`).join(" ")}`;
      const [osnutek, stran] = [s.osnutek, s.stran ?? ""].map((x) => Number(x.slice(1)));
      assert.equal(s.zapomni, vklopljeno, `stikalo; ${opis}`);
      assert.ok(osnutek === prav || ((smeIzostati || trijeKliki) && [0, ...veljavno.osnutek].includes(osnutek!)), `osnutek ${s.osnutek}; ${opis}`);
      assert.ok([0, ...veljavno.stran].includes(stran!) && (krog % 4 || stran === (veljavno.stran.at(-1) ?? 0)), `stran ${s.stran}; ${opis}`);
    }
    const izklopljen = uporabiPopravek(prazenSpomin(), { zapomni: false, vpisan: zdaj });
    assert.equal(uporabiPopravek(izklopljen, { zapomni: true }).zapomni, true, "klik brez casa pomeni zdaj");
  });

  it("prestavljena ura ali neveljaven cas ne ustavi shranjevanja osnutka", async () => {
    const { dir, token } = await nova();
    const osnutek = async (besedilo: string, vpisan: unknown) => (await shraniSpominVmesnika({ osnutek: besedilo, vpisan }, token, dir)).osnutek;
    const jutri = Date.now() + 86_400_000;
    await writeFile(path.join(dir, DATOTEKA_SPOMINA), JSON.stringify({ ...prazenSpomin(), osnutek: "ura je prehitevala", vpisan: jutri }));
    const t = Date.now() - 1000; // vpisano pred branjem datoteke: cas iz nje v prihodnosti ne pomeni zdaj
    assert.equal(await osnutek("ura je spet prava", t), "ura je spet prava");
    for (const vpisan of [jutri, -1, 1.5, "x", null, undefined]) assert.equal(await osnutek(`cas ${vpisan}`, vpisan), `cas ${vpisan}`);
    assert.equal(await osnutek("star", t - 1), "cas undefined", "zadnji veljavni cas ostane");
  });
  it("cas iz prihodnosti (ura je bila vmes prestavljena nazaj) ali »Pozabi« brez casa pomeni zdaj: kar je bilo vpisano prej, ne velja vec", async () => {
    const jutri = Date.now() + 86_400_000;
    for (const [ime, klik] of [["jutri", jutri], ["brez", undefined], ["neveljaven", "x"], ["prazen", null], ["niz", "1"]] as const) {
      const { dir, token } = await nova();
      await pozabiSpominVmesnika(token, dir, klik);
      assert.equal((await shraniSpominVmesnika({ osnutek: "skrivno", vpisan: Date.now() - 1000 }, token, dir)).osnutek, "", `»Pozabi«, cas ${ime}`);
    }
    const { dir, token } = await nova();
    const osnutek = async (besedilo: string, vpisan: number) => (await shraniSpominVmesnika({ osnutek: besedilo, vpisan }, token, dir)).osnutek;
    assert.equal(await osnutek("novejsi", jutri), "novejsi");
    assert.equal(await osnutek("starejsi", Date.now() - 1000), "novejsi");
    assert.equal(await osnutek("najnovejsi", Date.now()), "najnovejsi");
  });
  it("ura se po »Pozabi« prestavi ali racunalnik spi: kar je bilo vpisano pred njim, ne velja, kar pozneje, velja", async (t) => {
    const { dir, token } = await nova();
    const osnutek = async (besedilo: string, vpisan: number) => (await shraniSpominVmesnika({ osnutek: besedilo, vpisan }, token, dir)).osnutek;
    const prej = Date.now();
    await pozabiSpominVmesnika(token, dir, prej - 10);
    const prava = Date.now;
    let premik = -3_600_000; // enakomerna ura (performance.now) se ne premakne
    t.after(() => void (Date.now = prava));
    Date.now = () => prava() + premik;
    assert.equal(await osnutek("skrivno", prej - 20 + premik), "");
    assert.equal(await osnutek("novo", prej - 5 + premik), "novo");
    premik -= 3_600_000; // se enkrat; vmes je bil zapis
    assert.equal(await osnutek("starejse", prej - 7 + premik), "novo");
    premik = 3_600_000; // naprej ali spanje
    assert.equal(await osnutek("starejse", prej - 7 + premik), "novo");
    assert.equal(await osnutek("najnovejse", prej - 4 + premik), "najnovejse");
    const stikalo = async (zapomni: boolean, vpisan: number) => (await shraniSpominVmesnika({ zapomni, vpisan }, token, dir)).zapomni;
    assert.equal(await stikalo(true, prej - 20 + premik), true);
    premik = 0;
    assert.deepEqual([await stikalo(false, prej - 30), await stikalo(false, prej - 10)], [true, false], "starejsi in novejsi izklop");
  });
  it("pregled velikega popravka je omejen tudi pri neveljavnih kljucih", () => {
    const drsniki: Record<string, number> = {};
    for (let i = 0; i < 300; i++) drsniki[`X${i}`] = 1;
    drsniki.veljaven = 5;
    assert.deepEqual(uporabiPopravek(prazenSpomin(), { drsniki }).drsniki, {});
  });
  it("meja vnosov obdrzi najnovejse, ne najstarejse", () => {
    let s = prazenSpomin();
    for (let i = 0; i < 30; i++) s = uporabiPopravek(s, { drsniki: { [`z${i}`]: i } });
    const kljuci = Object.keys(s.drsniki);
    assert.equal(kljuci.length, 24);
    assert.ok(kljuci.includes("z29"), "zadnji vnos ostane");
    assert.ok(!kljuci.includes("z0"), "najstarejsi odpade");
  });
  it("piskotek seje: HttpOnly, SameSite=Strict, pot /, Secure samo pri HTTPS", () => {
    assert.deepEqual(moznostiPiskotkaSeje(false), { httpOnly: true, sameSite: "strict", path: "/", secure: false, maxAge: 1209600 });
    assert.equal(moznostiPiskotkaSeje(true).secure, true);
    assert.equal(moznostiBrisanjaSeje(true).secure, true);
    const glave = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
    assert.equal(jeHttpsZahteva("http://127.0.0.1:41234/", glave({})), false);
    assert.equal(jeHttpsZahteva("https://lina.example/", glave({})), true);
    assert.equal(jeHttpsZahteva("http://127.0.0.1:41234/", glave({ "x-forwarded-proto": "https, http" })), true);
    assert.equal(jeHttpsZahteva("ni url", glave({})), false);
  });
  it("functions.ts zapise in izbrise sejo z zastavicami iz seja-piskotek.ts", () => {
    const vir = readFileSync(path.join(TU, "functions.ts"), "utf8");
    assert.match(vir, /setCookie\(SESSION_COOKIE, token, moznostiPiskotkaSeje\(httpsZahteva\(\)\)\)/);
    assert.match(vir, /deleteCookie\(SESSION_COOKIE, moznostiBrisanjaSeje\(httpsZahteva\(\)\)\)/);
    assert.doesNotMatch(vir, /setCookie\(SESSION_COOKIE, token, \{/);
  });
});

describe("NALOGA-58 tocka 4: stikalo in »Pozabi«", () => {
  it("izklop izbrise vse zapomnjeno in okno lupine; nadaljnji zapisi se zavrzejo", async () => {
    const { dir, token } = await nova();
    await shraniSpominVmesnika({ stran: "koledar", osnutek: "x" }, token, dir);
    await writeFile(path.join(dir, DATOTEKA_OKNA), lupina.zapisOkna({ x: 10, y: 10, width: 900, height: 700 }, false));
    await shraniSpominVmesnika({ zapomni: false }, token, dir);
    await assert.rejects(stat(path.join(dir, DATOTEKA_OKNA)), { code: "ENOENT" });
    await shraniSpominVmesnika({ stran: "imenik", osnutek: "y" }, token, dir);
    const s = await preberiSpominVmesnika(token, dir);
    assert.deepEqual(s, prazenSpomin(false));
    assert.equal(lupina.smemZapomnitiOkno(await readFile(path.join(dir, DATOTEKA_SPOMINA), "utf8")), false);
  });
  it("ponoven vklop spet zapomni", async () => {
    const { dir, token } = await nova();
    await shraniSpominVmesnika({ zapomni: false }, token, dir);
    await shraniSpominVmesnika({ zapomni: true, stran: "imenik" }, token, dir);
    assert.equal((await preberiSpominVmesnika(token, dir)).stran, "imenik");
  });
  it("»Pozabi« izbrise zaslon, osnutek, drsnike, filtre in okno; stikalo in seja ostaneta", async () => {
    const { dir, token } = await nova();
    await shraniSpominVmesnika({ stran: "pogovor", osnutek: "skrivni osnutek", drsniki: { imenik: 5 }, filtri: { "klici.filter": "nujno" } }, token, dir);
    await writeFile(path.join(dir, DATOTEKA_OKNA), "{}");
    const klik = Date.now();
    await pozabiSpominVmesnika(token, dir, klik);
    assert.deepEqual(await preberiSpominVmesnika(token, dir), prazenSpomin(true, { izbrisano: klik }));
    assert.doesNotMatch(await readFile(path.join(dir, DATOTEKA_SPOMINA), "utf8"), /skrivni osnutek/);
    await assert.rejects(stat(path.join(dir, DATOTEKA_OKNA)), { code: "ENOENT" });
  });
  it("»Pozabi« pri izklopljenem stikalu stikalo pusti izklopljeno", async () => {
    const { dir, token } = await nova();
    await shraniSpominVmesnika({ zapomni: false }, token, dir);
    const klik = Date.now();
    assert.deepEqual(await pozabiSpominVmesnika(token, dir, klik), prazenSpomin(false, { izbrisano: klik }));
    assert.equal((await preberiSpominVmesnika(token, dir)).zapomni, false);
  });
  it("izklop v brskalniku odstrani samo zapomnjena podokna (tema, meni ostanejo)", () => {
    assert.ok(kljucPodokna(NASTAVITVE).startsWith(PREDPONA_PODOKEN), "predpona se ujema s podokna-definicije.ts");
    const sh = new LaznaShramba();
    for (const k of [kljucPodokna(NASTAVITVE), "lina.podokno.znanje", "lina-tema", "lina2-menu-zmanjsan"]) sh.setItem(k, "1");
    assert.equal(pocistiPodokna(sh), 2);
    assert.deepEqual([...sh.m.keys()], ["lina-tema", "lina2-menu-zmanjsan"]);
  });
  it("»Pozabi« v brskalniku odstrani vse lokalne zapise Line, tujih ne", () => {
    const sh = new LaznaShramba();
    for (const k of ["lina-tema", "lina2-menu-zmanjsan", "lina.podokno.nast", "lina-glas-odgovor", "tuja-stran", "lina-klici-preverjeni", "lina-klici-ogled"]) sh.setItem(k, "1");
    assert.equal(pocistiLokalnoShrambo(sh), 4);
    assert.deepEqual([...sh.m.keys()], ["tuja-stran", "lina-klici-preverjeni", "lina-klici-ogled"], "preverjeni klici so podatek, ne nastavitev");
    sh.setItem("lina-obvestilo-posodobitve", "0.2.15");
    pocistiLokalnoShrambo(sh);
    assert.equal(sh.getItem("lina-obvestilo-posodobitve"), "0.2.15", "javljena posodobitev se po Pozabi ne javi znova");
  });
  it("ohranjeni kljuci so res kljuci preverjenih klicev (preverjeni-klici.ts) in obvestila posodobitve (okvir.tsx)", () => {
    const vir = readFileSync(path.join(TU, "preverjeni-klici.ts"), "utf8");
    const kljuci = [...vir.matchAll(/export const KLJUC_\w+ = "([^"]+)"/g)].map((m) => m[1]);
    const okvir = readFileSync(path.join(SRC, "components", "lina2", "okvir.tsx"), "utf8");
    kljuci.push(/KLJUC_OBVESTILA_POSODOBITVE = "([^"]+)"/.exec(okvir)?.[1] ?? "");
    assert.deepEqual([...OHRANI_OB_POZABI].sort(), kljuci.sort());
  });
  it("»Pozabi« javi napako, ce okna ne more odstraniti (ne trdi »Pozabljeno«); izklop kljub temu uspe in velja", async () => {
    const { dir, token } = await nova();
    await mkdir(path.join(dir, DATOTEKA_OKNA));
    await assert.rejects(pozabiSpominVmesnika(token, dir));
    assert.equal((await shraniSpominVmesnika({ zapomni: false }, token, dir)).zapomni, false);
    assert.equal(lupina.smemZapomnitiOkno(await readFile(path.join(dir, DATOTEKA_SPOMINA), "utf8")), false);
  });
  it("vsak kljuc localStorage v src ima predpono »lina« (sicer bi ga »Pozabi« izpustil)", () => {
    const datoteke: string[] = [];
    const hodi = (d: string) => {
      for (const ime of readdirSync(d)) {
        const p = path.join(d, ime);
        if (statSync(p).isDirectory()) {
          if (ime !== "live" && ime !== "node_modules") hodi(p);
        } else if (/\.(ts|tsx)$/.test(ime) && !/\.(test|spec)\.tsx?$/.test(ime)) datoteke.push(p);
      }
    };
    hodi(SRC);
    const kljuci: string[] = [];
    for (const f of datoteke) {
      const vir = readFileSync(f, "utf8");
      if (!/localStorage/.test(vir)) continue;
      for (const m of vir.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(\s*["'`]([^"'`]+)["'`]/g)) kljuci.push(m[1]);
      for (const m of vir.matchAll(/\bKLJUC\w*\s*=\s*["'`]([^"'`]+)["'`]/g)) kljuci.push(m[1]);
    }
    for (const m of readFileSync(path.join(TU, "besedila.ts"), "utf8").matchAll(/\bKLJUC_JEZIKA\s*=\s*"([^"]+)"/g)) kljuci.push(m[1]);
    assert.ok(kljuci.length >= 8, `najdenih kljucev ${kljuci.length}: iskanje je pokvarjeno`);
    assert.deepEqual(kljuci.filter((k) => !k.startsWith(PREDPONA_LOKALNIH)), []);
  });
});

describe("NALOGA-58: velikost in polozaj okna lupine (Electron, pomocniki.js)", () => {
  const zaslon = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  it("veljaven zapis se obnovi, prevelik se omeji na zaslon", () => {
    assert.deepEqual(lupina.oknoZaObnovo(lupina.zapisOkna({ x: 100, y: 50, width: 1200, height: 800 }, true), zaslon), { x: 100, y: 50, width: 1200, height: 800, povecano: true });
    assert.deepEqual(lupina.oknoZaObnovo(lupina.zapisOkna({ x: 0, y: 0, width: 5000, height: 4000 }, false), zaslon), { x: 0, y: 0, width: 1920, height: 1040, povecano: false });
  });
  it("pokvarjen zapis, NaN, premajhno okno ali odklopljen zaslon: privzeto ali najmanjse", () => {
    for (const b of ["", "{", "null", '{"v":2,"x":0,"y":0,"width":900,"height":700}', '{"v":1,"x":"a","y":0,"width":900,"height":700}']) assert.equal(lupina.oknoZaObnovo(b, zaslon), null, b);
    assert.equal(lupina.oknoZaObnovo(lupina.zapisOkna({ x: 4000, y: 100, width: 900, height: 700 }, false), zaslon), null);
    const malo = lupina.oknoZaObnovo(lupina.zapisOkna({ x: 10, y: 10, width: 20, height: 20 }, false), zaslon);
    assert.equal(malo?.width, 640);
    assert.equal(malo?.height, 480);
  });
  it("stikalo: manjkajoc spomin = vklopljeno (privzeto lastnika), pokvarjen = izklopljeno", () => {
    assert.equal(lupina.smemZapomnitiOkno(null), true, "datoteke ni = privzeto vklopljeno");
    assert.equal(lupina.smemZapomnitiOkno(""), false, "prazna ali neberljiva = izklopljeno");
    assert.equal(lupina.smemZapomnitiOkno("{"), false, "pokvarjen = izklopljeno, kot na strezniku");
    assert.equal(lupina.smemZapomnitiOkno("[]"), false);
    assert.equal(lupina.smemZapomnitiOkno('{"v":1,"zapomni":"false"}'), false);
    assert.equal(lupina.smemZapomnitiOkno('{"v":1,"zapomni":true}'), true);
    assert.equal(lupina.smemZapomnitiOkno('{"v":1,"zapomni":false}'), false);
  });
  it("main.js okno ustvari iz shranjenega zapisa in ga shrani ob zaprtju", () => {
    const vir = readFileSync(path.resolve(SRC, "..", "lupina", "main.js"), "utf8");
    assert.match(vir, /oknoZaObnovo\(beriPodatek\("okno-lupine\.json"\) \?\? ""/);
    assert.match(vir, /return e && e\.code === "ENOENT" \? null : "";/, "samo manjkajoca datoteka je »ni zapisa«");
    // Nespremenjeno okno se ne zapise znova (»Pozabi« velja do naslednjega premika, ne do zaprtja).
    assert.match(vir, /if \(zapis === zadnjiZapisOkna\) return;/);
    assert.match(vir, /zadnjiZapisOkna = zapisOkna\(okno\.getNormalBounds\(\), okno\.isMaximized\(\)\);/);
    assert.match(vir, /okno\.on\("close", \(e\) => \{ clearTimeout\(zamik\); shraniOkno\(\);/);
    // Dirka z izklopom: po zapisu se stikalo prebere znova in zapis odstrani (pregled N2).
    assert.match(vir, /fs\.renameSync\(zacasna, cilj\);(?:\n[^\n]*){1,4}\n\s*if \(zdaj !== "" && !smemZapomnitiOkno\(zdaj\)\) fs\.unlinkSync\(cilj\);/);
    assert.match(vir, /const zdaj = beriPodatek\("spomin-vmesnika\.json"\);/);
  });
});
