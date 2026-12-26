/**
 * Kontekst dolge naloge (lastnik 22. 12. 2026): dolga naloga nikoli ne izgubi odlocitev, dejstev in stevilk, sesutje ne izgubi in ne ponovi koraka.
 * Pravi orkestrator, nadomestni model brez omrezja, ki ve samo to, kar je v pozivu, zacasna mapa podatkov. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, describe, it } from "node:test";
import { KONTEKST_DATOTEKA, PREVIDNO_OKNO, zapriKontekst, ZNAKOV_NA_ZETON } from "./kontekst.server.ts";
import { skrciZgodovino, type OrodjeOrkestratorja } from "./orkestrator.ts";
import { nastaviBrezOmejitev, ustvariOrkestrator, type KlicModela, type StanjeNaloge } from "./orkestrator.server.ts";
import { dolzinaVhodaOrodij, type KlicOrodja, type RezultatOrodij, type SporociloOrodja } from "./providers.ts";

const mape: string[] = [];
after(async () => { zapriKontekst(); for (const m of mape) await rm(m, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
const mapa = async () => { const m = await mkdtemp(path.join(tmpdir(), "lina-kon-")); mape.push(m); return m; };
const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, prostoMb: async () => null } as const;
const odg = (klici: Array<Omit<KlicOrodja, "id">>, besedilo = ""): RezultatOrodij =>
  ({ ok: true, besedilo, klici: klici.map((k, i) => ({ id: `m${i}`, ...k })), usage: null, razlogKonca: klici.length ? "orodje" : "konec" });

/** Ponovljiva psevdonakljucna stevila (stalno seme): padec se ponovi z istimi podatki. */
function nakljucno(seme: number) {
  let s = seme >>> 0;
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  return { r, celo: (od: number, do_: number) => od + Math.floor(r() * (do_ - od + 1)) };
}
const BESEDE = "pogodba račun naročilo dobava les steklo barva mizar okno kuhinja vrata material ponudba termin stranka delavnica načrt izmera preizkus zapisnik".split(" ");
function sum(n: ReturnType<typeof nakljucno>, znakov: number): string {
  let b = "";
  while (b.length < znakov) b += `${BESEDE[n.celo(0, BESEDE.length - 1)]}${n.r() < 0.05 ? ` ${n.celo(1, 9999)}` : ""}${n.r() < 0.1 ? `\n` : " "}`;
  return b;
}

/** Dvajset odlocitev in stevilk iz zacetka naloge: oznaka (kar model pozna) in vrednost (kar se ne sme izgubiti). */
const DEJSTVA = Array.from({ length: 20 }, (_, i) => ({
  oznaka: `postavka-${String.fromCharCode(97 + i)}${String.fromCharCode(97 + ((i * 7) % 26))}`,
  vrednost: `${i + 3}.${String(137 * (i + 1)).padStart(3, "0").slice(-3)},${String(10 + i * 3).slice(-2)} EUR`,
  odlocitev: i % 2 === 0,
}));
const besediloDejstva = (d: (typeof DEJSTVA)[number]) => (d.odlocitev ? `Sklep: za ${d.oznaka} vzamemo ${d.vrednost}.` : `Znesek za ${d.oznaka} je ${d.vrednost}.`);

const vse = (s: readonly SporociloOrodja[]) => s.map((m) => (m.vloga === "orodje" ? String(m.rezultat) : `${m.besedilo ?? ""}${m.vloga === "asistent" ? JSON.stringify(m.klici ?? []) : ""}`)).join("\n");

describe("a: naloga z 200 koraki", () => {
  it("po vsaj treh strnitvah je vseh 20 odlocitev in stevilk iz zacetka v pozivu ali dosegljivih z enim klicem orodja", async () => {
    const dir = await mapa();
    await nastaviBrezOmejitev(true, dir);
    const n = nakljucno(65);
    const beri: OrodjeOrkestratorja = {
      razred: "branje",
      definicija: { ime: "preberi_datoteko", opis: "beri", parametri: { type: "object", properties: { pot: { type: "string" } } } },
      izvedi: async (a) => {
        const i = Number(/(\d+)\.txt$/.exec(String(a.pot))![1]);
        const d = DEJSTVA[i - 1];
        return { ok: true, rezultat: `${sum(n, n.celo(200, 1400))}\n${d && !d.odlocitev ? besediloDejstva(d) : `Vrstica ${i}`}\n${sum(n, n.celo(200, 1400))}` };
      },
    };
    const vPozivu: string[] = [], zEnimKlicem: string[] = [], izgubljeno: string[] = [];
    const strnitve = new Set<string>();
    let korak = 0, isce = -1, najvec = 0;
    const model: KlicModela = async (sporocila, orodja, moznosti) => {
      const poziv = vse(sporocila);
      // vse, kar gre res ponudniku: navodilo, definicije orodij in zgodovina z vrstico merilca
      najvec = Math.max(najvec, dolzinaVhodaOrodij(sporocila, moznosti.system) + JSON.stringify(orodja).length);
      const strnjeno = sporocila.find((m) => m.vloga === "uporabnik" && m.izid?.id === "strnitev");
      if (strnjeno) strnitve.add(vse([strnjeno]));
      if (korak < 200) {
        korak += 1;
        const d = DEJSTVA[korak - 1];
        return d?.odlocitev ? odg([{ ime: "porocaj_vmesno", argumenti: { besedilo: besediloDejstva(d) } }]) : odg([{ ime: "preberi_datoteko", argumenti: { pot: `/projekt/vir/${korak}.txt` } }]);
      }
      // po 200 korakih: vsako dejstvo mora biti v pozivu ali v izidu ENEGA klica orodja, ki ga model res ima
      if (isce >= 0) {
        const d = DEJSTVA[isce]!;
        (String((sporocila.at(-1) as { rezultat?: unknown }).rezultat).includes(d.vrednost) ? zEnimKlicem : izgubljeno).push(d.oznaka);
      }
      for (isce += 1; isce < DEJSTVA.length; isce++) {
        const d = DEJSTVA[isce]!;
        if (poziv.includes(d.vrednost)) { vPozivu.push(d.oznaka); continue; }
        if (!orodja.some((o) => o.ime === "poglej_v_kontekst")) { izgubljeno.push(d.oznaka); continue; }
        return odg([{ ime: "poglej_v_kontekst", argumenti: { iskanje: d.oznaka } }]);
      }
      return odg([], "Koncano.");
    };
    const o = ustvariOrkestrator(dir, { ...brez, klicModela: model, orodja: [beri] });
    const s = await o.teci((await o.nova({ cilj: "Preglej 200 virov in na koncu nastej vse zneske." })).id);
    assert.equal(s.faza, "koncano", `${s.razlog}: ${s.dogodki.at(-1)?.besedilo}`);
    console.log(`a: strnitev ${strnitve.size}, v pozivu ${vPozivu.length}, z enim klicem ${zEnimKlicem.length}, izgubljeno ${izgubljeno.length}, najdaljsi poziv ${najvec} znakov (${((najvec / (PREVIDNO_OKNO * ZNAKOV_NA_ZETON)) * 100).toFixed(1)} % okna)`);
    assert.ok(najvec <= PREVIDNO_OKNO * ZNAKOV_NA_ZETON * 0.75, `poziv ${najvec} znakov`);
    assert.deepEqual(izgubljeno, []);
    assert.equal(vPozivu.length + zEnimKlicem.length, 20);
    assert.ok(strnitve.size >= 3, `strnitev: ${strnitve.size}`);

    // ista zgodovina po starem (samo skrciZgodovino): zneski iz izidov izginejo, orodja za priklic ni
    const staro = vse(skrciZgodovino(s.sporocila.slice(0, 1 + 2 * 200)));
    const staroIzgubljeno = DEJSTVA.filter((d) => !staro.includes(d.vrednost)).length;
    assert.ok(staroIzgubljeno >= 5, `primerjava brez popravka nicesar ne izgubi (${staroIzgubljeno})`);
  });
});

/**
 * b: podproces z istim orkestratorjem, ki ga preizkus ubije s SIGKILL. Vsak korak ima ucinek (vrstica v dnevniku), zato se ponovljen ali
 * izgubljen korak vidi. UBIJ: »ucinek« = tik po ucinku, pred zapisom izida; »pred-zapisom« in »po-zapisu« = tik pred oziroma po COMMIT v
 * kontekst.sqlite, preden je zapisano stanje naloge.
 */
const PODPROCES = `
const [, dir, stKorakov, ubij = "", obKoraku = "0"] = process.argv;
const { appendFileSync, existsSync, readFileSync } = await import("node:fs");
const { DatabaseSync } = await import("node:sqlite");
const { ustvariOrkestrator, nastaviBrezOmejitev } = await import(${JSON.stringify(new URL("./orkestrator.server.ts", import.meta.url).href)});
const { odgovoriNaVprasanje, stanjeVprasanjZaRoot } = await import(${JSON.stringify(new URL("./vprasanja-agentov.server.ts", import.meta.url).href)});
const N = Number(stKorakov), dnevnik = dir + "/ucinki.log";
const umri = () => process.kill(process.pid, "SIGKILL");
let naVrsti = false;
const exec = DatabaseSync.prototype.exec;
DatabaseSync.prototype.exec = function (sql) {
  if (sql !== "COMMIT" || !naVrsti) return exec.call(this, sql);
  if (ubij === "pred-zapisom") umri();
  exec.call(this, sql);
  if (ubij === "po-zapisu") umri();
};
const orodje = (ime, razred, izvedi) => ({ razred, potrditev: false, definicija: { ime, opis: ime, parametri: { type: "object", properties: { korak: { type: "integer" } } } }, izvedi });
const naredi = orodje("naredi", "pisanje", async ({ korak }) => {
  appendFileSync(dnevnik, korak + "\\n");
  if (String(korak) === obKoraku) { if (ubij === "ucinek") umri(); naVrsti = true; }
  return { ok: true, rezultat: "Korak " + korak + " opravljen, znesek " + korak * 37 + ",50 EUR\\n" + ("polnilo " + korak + " ").repeat(150) };
});
const preveri = orodje("preveri", "branje", async () => ({ ok: true, rezultat: "Korak " + readFileSync(dnevnik, "utf8").trim().split("\\n").at(-1) + " opravljen (iz dnevnika)" }));
const model = async (sporocila) => {
  const klic = (ime, argumenti) => ({ ok: true, besedilo: "", klici: [{ id: "x", ime, argumenti }], usage: null, razlogKonca: "orodje" });
  const besedilo = sporocila.map((m) => m.rezultat ?? m.besedilo ?? "").join("\\n");
  const opravljen = Math.max(0, ...[...besedilo.matchAll(/Korak (\\d+) opravljen/g)].map((m) => Number(m[1])));
  // vse od zadnjega klica modela: za izidom lahko Lina doda se svoje sporocilo (npr. meja kroga)
  const novo = sporocila.slice(sporocila.map((m) => m.vloga).lastIndexOf("asistent") + 1).map((m) => m.rezultat ?? m.besedilo ?? "").join("\\n");
  if (/ni znano/.test(novo)) {
    const shranjen = /pred ponovnim zagonom: poglej_v_kontekst id="([^"]+)"/.exec(novo);
    console.log(shranjen ? "PRIKLIC" : "PREVERI");
    return shranjen ? klic("poglej_v_kontekst", { id: shranjen[1] }) : klic("preveri", { korak: opravljen });
  }
  return opravljen >= N ? { ok: true, besedilo: "Koncano.", klici: [], usage: null, razlogKonca: "konec" } : klic("naredi", { korak: opravljen + 1 });
};
const o = ustvariOrkestrator(dir, { oceni: null, ucenje: null, imaGeslo: async () => true, prostoMb: async () => null, razlogKonca: async () => null, klicModela: model, orodja: [naredi, preveri] });
await nastaviBrezOmejitev(true, dir);
setInterval(() => { for (const v of stanjeVprasanjZaRoot(dir).vprasanja) if (v.stanje === "caka") void odgovoriNaVprasanje(dir, v.id, "dovoli", v.zgostitev, "lastnik").catch(() => undefined); }, 3);
if (!existsSync(dir + "/orkestrator")) await o.nova({ cilj: "Opravi vse korake po vrsti, vsakega natanko enkrat." });
await o.nadaljujPoZagonu();
for (;;) {
  const s = (await o.seznam())[0];
  if (["koncano", "ustavljeno", "napaka"].includes(s.faza)) { console.log("KONEC " + s.faza + " " + s.razlog + " " + s.dogodki.at(-1).besedilo); process.exit(0); }
  await new Promise((r) => setTimeout(r, 10));
}
`;

describe("b: sesutje procesa", () => {
  const vrstic = (dir: string) => { try { return readFileSync(path.join(dir, "ucinki.log"), "utf8").trim().split("\n"); } catch { return []; } };
  /** Pozene podproces; [ustavi] ga ubije, ko je v dnevniku toliko ucinkov (poljuben trenutek koraka). Vrne izpis in signal konca. */
  function pozeni(dir: string, korakov: number, args: string[] = [], ustavi?: { ob: number; zamikMs: number }) {
    return new Promise<{ izpis: string; signal: string | null }>((resi, zavrni) => {
      const p = spawn(process.execPath, ["--input-type=module", "-e", PODPROCES, dir, String(korakov), ...args], { stdio: ["ignore", "pipe", "pipe"], env: process.env });
      let izpis = "";
      p.stdout.on("data", (d) => { izpis += d; });
      p.stderr.on("data", (d) => { izpis += d; });
      const ura = ustavi && setInterval(() => { if (vrstic(dir).length >= ustavi.ob) { clearInterval(ura); setTimeout(() => p.kill("SIGKILL"), ustavi.zamikMs); } }, 2);
      p.on("error", zavrni);
      p.on("exit", (_koda, signal) => { clearInterval(ura); resi({ izpis, signal }); });
    });
  }
  /** Vsak ucinek natanko enkrat in po vrsti, stanje z istim ciljem, vsak korak natanko enkrat v zapisih z izidom, datoteka cela. */
  async function preveri(dir: string, korakov: number, konec: string) {
    assert.match(konec, /KONEC koncano/);
    assert.deepEqual(vrstic(dir), Array.from({ length: korakov }, (_, i) => String(i + 1)), "korak je ponovljen ali izgubljen");
    const datoteka = (await readdir(path.join(dir, "orkestrator"))).find((x) => /^o-[a-f0-9]{16}\.json$/.test(x))!;
    assert.equal((JSON.parse(await readFile(path.join(dir, "orkestrator", datoteka), "utf8")) as StanjeNaloge).cilj, "Opravi vse korake po vrsti, vsakega natanko enkrat.");
    const db = new DatabaseSync(path.join(dir, KONTEKST_DATOTEKA));
    assert.equal((db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check, "ok");
    const { inflateSync } = await import("node:zlib");
    const zapisi = (db.prepare("SELECT oznaka, polno FROM zapisi WHERE vrsta = 'korak' ORDER BY mesto").all() as { oznaka: string; polno: Uint8Array }[]).map((x) => ({ oznaka: x.oznaka, t: inflateSync(x.polno).toString("utf8") }));
    db.close();
    assert.equal(new Set(zapisi.map((x) => x.oznaka)).size, zapisi.length);
    const stevilke = zapisi.map((x) => /^Korak (\d+) opravljen(?! \(iz dnevnika)/.exec(x.t)?.[1]).filter(Boolean);
    const izDnevnika = zapisi.map((x) => /^Korak (\d+) opravljen \(iz dnevnika/.exec(x.t)?.[1]).filter(Boolean);
    assert.deepEqual([...new Set([...stevilke, ...izDnevnika])].map(Number).sort((a, b) => a - b), Array.from({ length: korakov }, (_, i) => i + 1), "korak brez zapisa");
    assert.equal(new Set(stevilke).size, stevilke.length, "korak je v zapisih dvakrat");
  }

  for (const [tocka, pricakovano] of [["ucinek", "PREVERI"], ["pred-zapisom", "PREVERI"], ["po-zapisu", "PRIKLIC"]] as const) {
    it(`SIGKILL v tocki »${tocka}«: po zagonu isti cilj, korak ni ponovljen, model izve pravi izid (${pricakovano})`, async () => {
      const dir = await mapa();
      const prvi = await pozeni(dir, 8, [tocka, "5"]);
      // Windows signala ne javi; drugje proces, ki se konca sam, ni sesutje
      if (process.platform !== "win32") assert.equal(prvi.signal, "SIGKILL", prvi.izpis);
      assert.equal(vrstic(dir).length, 5, prvi.izpis);
      const drugi = await pozeni(dir, 8);
      assert.match(drugi.izpis, new RegExp(pricakovano));
      await preveri(dir, 8, drugi.izpis);
    });
  }

  it("SIGKILL v nakljucnih trenutkih dolge naloge s strnitvami: noben korak ni ponovljen ali izgubljen", async () => {
    const dir = await mapa();
    const n = nakljucno(2212);
    const korakov = 70;
    let sesutij = 0;
    for (let ob = 6; ob < korakov - 8; ob += n.celo(8, 16)) {
      const r = await pozeni(dir, korakov, [], { ob, zamikMs: n.celo(0, 25) });
      assert.ok(!/KONEC/.test(r.izpis), r.izpis);
      sesutij++;
    }
    const konec = await pozeni(dir, korakov);
    await preveri(dir, korakov, konec.izpis);
    const db = new DatabaseSync(path.join(dir, KONTEKST_DATOTEKA));
    const meja = Number((db.prepare("SELECT meja FROM naloge").get() as { meja: number }).meja);
    db.close();
    console.log(`b: ${sesutij} nakljucnih sesutij, ${korakov} korakov, vsak natanko enkrat, strnjeno do sporocila ${meja}`);
    assert.ok(sesutij >= 4 && meja > 0);
  });
});
