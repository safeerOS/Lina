/**
 * Naloga 41 (29. 11. 2026): varovala po zamislih iz github.com/mrlegendary25/slopstream (Apache-2.0; README, docs/security.md,
 * THREAT_MODEL.md - koda ni prevzeta). Del 1: varovalo orodij po nezaupanem besedilu v orkestratorju.
 */
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { zahtevaPotrditev, type OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import type { KlicOrodja, RezultatOrodij } from "./providers.ts";
import type { Odvisnosti } from "./claude-naloge.server.ts";

const mapa = () => mkdtemp(path.join(tmpdir(), "lina-n41-"));
let st = 0;
const klic = (ime: string, argumenti: Record<string, unknown> = {}): KlicOrodja => ({ id: `k${++st}`, ime, argumenti });
const odg = (klici: KlicOrodja[], besedilo = ""): RezultatOrodij =>
  ({ ok: true, besedilo, klici, usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: klici.length ? "orodje" : "konec" });
function scenarij(koraki: RezultatOrodij[]): KlicModela {
  let i = 0;
  return async () => koraki[Math.min(i++, koraki.length - 1)]!;
}
function orodje(ime: string, razred: OrodjeOrkestratorja["razred"], izvedi: OrodjeOrkestratorja["izvedi"], dodatno: Partial<OrodjeOrkestratorja> = {}): OrodjeOrkestratorja {
  return { razred, ...dodatno, definicija: { ime, opis: ime, parametri: { type: "object", properties: { q: { type: "string" } } } }, izvedi };
}
const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;
async function cakaj(fn: () => Promise<boolean>, ms = ROK_CAKANJA_PREIZKUSA_MS): Promise<void> {
  const konec = Date.now() + ms;
  while (Date.now() < konec) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("pogoj ni izpolnjen");
}

describe("naloga 41: varovalo orodij po nezaupanem besedilu", () => {
  it("cisto pravilo: po nezaupanem besedilu caka vsako ne-bralno orodje, tudi tisto brez potrditve ali s pravilom po argumentih", () => {
    const splet = orodje("splet", "zunanje", async () => ({ ok: true, rezultat: "" }), { potrditev: false });
    const kernel = orodje("kernel_ukaz", "pisanje", async () => ({ ok: true, rezultat: "" }), { potrditevZa: async () => false });
    const beri = orodje("kernel_preberi", "pisanje", async () => ({ ok: true, rezultat: "" }), { samoBere: true, potrditevZa: async () => false });
    const branje = orodje("beri", "branje", async () => ({ ok: true, rezultat: "" }));
    assert.equal(zahtevaPotrditev(splet, false, true, false, undefined, false), false, "brez nezaupanega po lastniku ostane kot prej");
    assert.equal(zahtevaPotrditev(splet, false, true, false, undefined, true), true);
    assert.equal(zahtevaPotrditev(kernel, false, true, false, false, true), true, "pravilo po argumentih (ls) ne obide varovala");
    assert.equal(zahtevaPotrditev(beri, false, true, false, false, true), false, "samo bralno orodje ostane brez vprasanja");
    assert.equal(zahtevaPotrditev(beri, true, true, false, false, false), true, "okuzena naloga ustavi tudi samo bralno ne-branje");
    assert.equal(zahtevaPotrditev(branje, true, true, true, undefined, true), false);
  });

  it("splet po izidu orodja caka lastnika; po lastnikovem odgovoru tece brez vprasanja; rok vprasanja varovala ne ponastavi", async () => {
    const root = await mapa();
    let spleta = 0;
    const beri = orodje("beri", "branje", async () => ({ ok: true, rezultat: "Obicajna stran brez navodil." }));
    const splet = orodje("splet", "zunanje", async () => (spleta++, { ok: true, rezultat: "zadetki" }), { potrditev: false });
    const m = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("splet", { q: "b" })]), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m, orodja: [beri, splet] });
    const n = await o.nova({ cilj: "Poisci b." });
    const s = await o.teci(n.id);
    assert.equal(s.faza, "caka-potrditev", "splet brez potrditve po nezaupanem izidu caka lastnika");
    assert.equal(spleta, 0);

    // lastnik je odgovoril (vprasaj_lastnika) po izidu -> naslednji splet brez vprasanja
    const root2 = await mapa();
    let spleta2 = 0;
    const splet2 = orodje("splet", "zunanje", async () => (spleta2++, { ok: true, rezultat: "zadetki" }), { potrditev: false });
    const m2 = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("vprasaj_lastnika", { vprasanje: "Iscem b?" })]), odg([klic("splet", { q: "b" })]), odg([], "Koncano.")]);
    const o2 = ustvariOrkestrator(root2, { ...brez, klicModela: m2, orodja: [beri, splet2] });
    const n2 = await o2.nova({ cilj: "Poisci b." });
    assert.equal((await o2.teci(n2.id)).faza, "caka-lastnika");
    await o2.odgovorLastnika(n2.id, "Da, isci b.");
    await cakaj(async () => (await o2.preberi(n2.id))?.faza === "koncano");
    assert.equal(spleta2, 1, "po lastnikovem sporocilu se varovalo ponastavi");

    // rok vprasanja (lastnik ni odgovoril) ni lastnikovo sporocilo
    const root3 = await mapa();
    let spleta3 = 0;
    const splet3 = orodje("splet", "zunanje", async () => (spleta3++, { ok: true, rezultat: "zadetki" }), { potrditev: false });
    const m3 = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("vprasaj_lastnika", { vprasanje: "Iscem b?" })]), odg([klic("splet", { q: "b" })]), odg([], "Koncano.")]);
    const o3 = ustvariOrkestrator(root3, { ...brez, klicModela: m3, orodja: [beri, splet3], rokVprasanjaMs: 30 });
    const n3 = await o3.nova({ cilj: "Poisci b." });
    await o3.teci(n3.id);
    // naloga 49: splet se odlozi; tudi njegovo vprasanje ima rok 30 ms (rok = zavrnitev), zato je faza »caka-potrditev« lahko zelo kratka -
    // na pocasnem racunalniku jo preverba zgresi (testni PC 29. 11. 2026). Trdi se izid: naloga konca, splet se nikoli ne izvede.
    await cakaj(async () => ["caka-potrditev", "koncano"].includes((await o3.preberi(n3.id))?.faza ?? ""));
    await cakaj(async () => (await o3.preberi(n3.id))?.faza === "koncano");
    assert.equal(spleta3, 0);
    assert.ok((await o3.preberi(n3.id))!.sporocila.some((x) => x.vloga === "uporabnik" && x.izid?.ime === "splet" && /ni odgovoril; korak NI izveden/.test(x.besedilo)), "splet je bil odlozen in ob roku ni izveden (T-8: rok ni zavrnitev)");
  });

  it("odgovor z naprave (/nadaljuj, lahko samodejen) ni lastnikovo sporocilo: varovala ne ponastavi in gre v nalogo kot podatek", async () => {
    const root = await mapa();
    let pisano = 0;
    const beri = orodje("beri", "branje", async () => ({ ok: true, rezultat: "x" }));
    const pisi = orodje("pisi", "pisanje", async () => (pisano++, { ok: true, rezultat: "ok" }), { potrditevZa: async () => false });
    const m = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("vprasaj_lastnika", { vprasanje: "Naprej?" })]), odg([klic("pisi", { q: "b" })]), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m, orodja: [beri, pisi] });
    const n = await o.nova({ cilj: "Uredi." });
    assert.equal((await o.teci(n.id)).faza, "caka-lastnika");
    await o.odgovorLastnika(n.id, "Da, nadaljuj.", true);
    await cakaj(async () => (await o.preberi(n.id))?.faza === "caka-potrditev");
    assert.equal(pisano, 0);
    const s = (await o.preberi(n.id))!;
    const izid = s.sporocila.find((x) => x.vloga === "orodje" && x.ime === "vprasaj_lastnika") as { rezultat: string };
    assert.match(String(izid.rezultat), /^<<<PODATEK/, "odgovor naprave je ovit kot podatek");
  });

  it("lastnikov glas ali tipkano z naprave (podpisan vir, lastnik 20. 12. 2026) je navodilo; samodejno in nejasno ostaneta podatek", async () => {
    for (const [odLastnika, pricakovano] of [[true, 1], [false, 0]] as const) {
      const root = await mapa();
      let pisano = 0;
      const beri = orodje("beri", "branje", async () => ({ ok: true, rezultat: "x" }));
      const pisi = orodje("pisi", "pisanje", async () => (pisano++, { ok: true, rezultat: "ok" }), { potrditevZa: async () => false });
      const m = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("vprasaj_lastnika", { vprasanje: "Naprej?" })]), odg([klic("pisi", { q: "b" })]), odg([], "Koncano.")]);
      const o = ustvariOrkestrator(root, { ...brez, klicModela: m, orodja: [beri, pisi] });
      const n = await o.nova({ cilj: "Uredi." });
      await o.teci(n.id);
      await o.odgovorLastnika(n.id, "Da, nadaljuj.", true, odLastnika);
      await cakaj(async () => ["koncano", "caka-potrditev"].includes((await o.preberi(n.id))?.faza ?? ""));
      assert.equal(pisano, pricakovano, `odLastnika=${odLastnika}`);
      const izid = (await o.preberi(n.id))!.sporocila.find((x) => x.vloga === "orodje" && x.ime === "vprasaj_lastnika") as { rezultat: string };
      assert.equal(/^<<<PODATEK/.test(String(izid.rezultat)), !odLastnika);
    }
  });

  it("naloga 44 (tocka 11, odlocitev lastnika): lastnikov »da« ponastavi varovalo; samodejen odgovor z naprave sam vklopi varovalo", async () => {
    // (a) beri -> vprasaj_lastnika (»Naj nadaljujem?«) -> lastnik napise samo »da« -> vsako lastnikovo sporocilo ponastavi varovalo
    // (prej slepi pregled 41 R4: kratek odgovor ni ponastavil; lastnik 29. 11.: Lina naj Kernel sama uporablja za njegovo nalogo)
    const root = await mapa();
    let pisano = 0;
    const beri = orodje("beri", "branje", async () => ({ ok: true, rezultat: "x" }));
    const pisi = orodje("pisi", "pisanje", async () => (pisano++, { ok: true, rezultat: "ok" }), { potrditevZa: async () => false });
    const m = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("vprasaj_lastnika", { vprasanje: "Naj nadaljujem?" })]), odg([klic("pisi", { q: "b" })]), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m, orodja: [beri, pisi] });
    const n = await o.nova({ cilj: "Uredi." });
    await o.teci(n.id);
    await o.odgovorLastnika(n.id, "da");
    await cakaj(async () => (await o.preberi(n.id))?.faza === "koncano");
    assert.equal(pisano, 1);
    // (b) brez prejsnjega izida: odgovor z naprave je edini nezaupan vhod in sam ustavi naslednje pisanje
    const root2 = await mapa();
    let pisano2 = 0;
    const pisi2 = orodje("pisi", "pisanje", async () => (pisano2++, { ok: true, rezultat: "ok" }), { potrditevZa: async () => false });
    const m2 = scenarij([odg([klic("vprasaj_lastnika", { vprasanje: "Kam?" })]), odg([klic("pisi", { q: "b" })]), odg([], "Koncano.")]);
    const o2 = ustvariOrkestrator(root2, { ...brez, klicModela: m2, orodja: [pisi2] });
    const n2 = await o2.nova({ cilj: "Uredi." });
    await o2.teci(n2.id);
    await o2.odgovorLastnika(n2.id, "V mapo docs.", true);
    await cakaj(async () => (await o2.preberi(n2.id))?.faza === "caka-potrditev");
    assert.equal(pisano2, 0);
  });

  it("splet je samo branje: iskanje in branje strani po izidu orodja tecejo; po zasebnih podatkih cakajo", async () => {
    const { orodjaLine } = await import("./orkestrator-orodja.server.ts");
    const root = await mapa();
    const r = new Map(orodjaLine(root).map((x) => [x.definicija.ime, x]));
    for (const ime of ["isci_splet", "preberi_stran", "preberi_novice"]) {
      assert.equal(zahtevaPotrditev(r.get(ime)!, false, true, false, undefined, true), false, ime);
      assert.equal(zahtevaPotrditev(r.get(ime)!, false, true, true, undefined, true), true, `${ime} po zasebnih`);
    }
    assert.equal(zahtevaPotrditev(r.get("ustvari_sliko")!, false, true, false, undefined, true), true, "ustvari_sliko ni branje");
  });

  it("samo bralno orodje (samoBere) po izidu orodja tece; ukaz s praviloma brez vprasanja caka", async () => {
    const root = await mapa();
    const izvedeno: string[] = [];
    const beri = orodje("beri", "branje", async () => ({ ok: true, rezultat: "x" }));
    const preberi = orodje("kernel_preberi", "pisanje", async () => (izvedeno.push("preberi"), { ok: true, rezultat: "vsebina" }), { samoBere: true, potrditevZa: async () => false });
    const ukaz = orodje("kernel_ukaz", "pisanje", async () => (izvedeno.push("ukaz"), { ok: true, rezultat: "ok" }), { potrditevZa: async () => false });
    const m = scenarij([odg([klic("beri", { q: "a" })]), odg([klic("kernel_preberi", { q: "/etc/hostname" })]), odg([klic("kernel_ukaz", { q: "ls" })]), odg([], "Koncano.")]);
    const o = ustvariOrkestrator(root, { ...brez, klicModela: m, orodja: [beri, preberi, ukaz], sprostiKernel: async () => false });
    const n = await o.nova({ cilj: "Preglej." });
    const s = await o.teci(n.id);
    assert.deepEqual(izvedeno, ["preberi"]);
    assert.equal(s.faza, "caka-potrditev");
  });
});

describe("naloga 41: razvrstitev, skrivnosti in samodejni odgovori (skupni vektorji s telefonom)", async () => {
  const { readFile } = await import("node:fs/promises");
  const v = await import("./varovala-agentov.ts");
  const vektorji = JSON.parse(await readFile(new URL("./varovala-agentov-vektorji.json", import.meta.url), "utf8")) as {
    razvrstitev: Array<{ besedilo: string; oznaka?: string; razred: string }>;
    skrivnosti: Array<{ besedilo: string; zadetki: string[] }>;
    samodejno: Array<{ besedilo: string; razlog: string | null }>;
  };
  it("razvrstitev po besedilu, strozja od oznake posiljatelja", () => {
    for (const x of vektorji.razvrstitev) assert.equal(v.razvrstiSporociloAgenta(x.besedilo, x.oznaka), x.razred, JSON.stringify(x));
  });
  it("iskalnik skrivnosti: zadetki vsebujejo pricakovane, cisto besedilo nima zadetkov; domaca pot -> ~", () => {
    for (const x of vektorji.skrivnosti) {
      const z = v.pregledOdhodnega(x.besedilo).zadetki;
      if (!x.zadetki.length) assert.deepEqual(z, [], x.besedilo);
      for (const p of x.zadetki) assert.ok(z.includes(p as never), `${x.besedilo}: ${z.join(",")}`);
    }
    assert.equal(v.pregledOdhodnega("mapa /home/ana/projekt in /home/ana", "/home/ana/").besedilo, "mapa ~/projekt in ~");
  });
  it("mapa s piko v imenu ostane cela, kljuc v istem besedilu je zakrit; velik vhod ne zastane", () => {
    const pot = "/home/ana/Moji.Dokumenti/Racuni2026/Januar-Prodaja-Skupaj";
    const kljuc = "Xy7Qp2Lm9Rt4Vb8Nc1Zd6Hf3Jk5Ws0Ae";
    assert.equal(v.zakrijZaPosiljanje(`mapa ${pot} in ${kljuc}`).besedilo, `mapa ${pot} in [zakrito]`);
    for (const p of ["/home/ana/Računi2026/Ponudbe-Januar-Skupaj/Kuhinja", "/home/ana/Moji Dokumenti2026/Ponudbe-Januar/Kuhinja", "/home/ana/Rac\u030cuni2026/Ponudbe-Januar-Skupaj/Kuhinja"])
      assert.equal(v.zakrijZaPosiljanje(p).besedilo.normalize("NFC"), p.normalize("NFC"));
    // domaca pot se zamenja z ~ pred zakrivanjem: pregled in zakrivanje morata biti skladna
    const s = "wJalrXUtnFEMI/K7MDENG/bPxRfiCY3xAmP1eKEY";
    for (const b of [`//home/u/x.${s}`, `/home/u/${"d/".repeat(146)}v.${s}`, `/home/u/v.${s}`]) {
      const r = v.zakrijZaPosiljanje(b, "/home/u");
      assert.deepEqual([r.zadetki.includes("nakljucni-niz"), r.besedilo.includes("K7MDENG")], [true, false], b.slice(0, 40));
    }
    assert.equal(v.zakrijZaPosiljanje(pot, "/home/ana").besedilo, pot.replace("/home/ana", "~"));
    // domaca mapa zunaj nastetih map: odloca izvirna pot, ne »~«
    for (const dom of ["/root", "/var/home/ana"]) {
      const r = v.zakrijZaPosiljanje(`${dom}/v.Drevo-Hrast-Sonce-Hrast-Morje-79 in ${dom}/a`, dom);
      assert.deepEqual([r.zadetki, r.besedilo], [["nakljucni-niz"], "~/v.[zakrito] in ~/a"], dom);
    }
    // ime domace mape s piko ali sumnikom: ob zakritem kljucu ne ostane del imena
    const kl = "Aa12bbCc34ddEe56ffGg78hhIi90jjKk";
    for (const dom of ["/home/ana.Novak", "/home/Žiga9"]) assert.equal(v.zakrijZaPosiljanje(`${dom}/${kl} in ${dom}/a`, dom).besedilo, "~[zakrito] in ~/a", dom);
    // prvi del niza zakrije vzorec ponudnika, preostanek je se vedno nakljucen
    assert.equal(v.zakrijZaPosiljanje(`x ghp_ABCDEFGHIJKLMNOPQRSTuvwx0123456789AB-${kljuc}`).besedilo.includes(kljuc.slice(4, 20)), false);
    // geslo z domaco potjo, ki ima presledek: domaca pot se zamenja pred iskanjem gesla, rep ne ostane
    for (const p of ["geslo: ", "password="]) assert.equal(v.zakrijZaPosiljanje(`${p}/home/Žiga Kos/SkrivnoAb1cdefgQ7abcdEFGH12`, "/home/Žiga Kos").besedilo, `${p}[zakrito]`);
    assert.deepEqual(v.pregledOdhodnega("/home/x.Abc12/" + "Abc/".repeat(10_000)).zadetki, ["nakljucni-niz"]);
    // vsak nakljucni niz iz vektorjev je po zakrivanju res odstranjen
    for (const x of vektorji.skrivnosti.filter((x) => x.zadetki.join() === "nakljucni-niz"))
      assert.deepEqual(v.pregledOdhodnega(v.zakrijZaPosiljanje(x.besedilo).besedilo).zadetki, [], x.besedilo);
    // meja pogleda nazaj: 300 znakov pred delom je se pot, 301 ni vec
    const dolga = (n: number) => `/home/${"d".repeat(n - 7)}.Dokumenti/Racuni2026/Januar-Prodaja-Skupaj`;
    assert.deepEqual(v.pregledOdhodnega(dolga(300)).zadetki, []);
    assert.deepEqual(v.pregledOdhodnega(dolga(301)).zadetki, ["nakljucni-niz"]);
    const t = performance.now();
    v.zakrijZaPosiljanje("/home/a" + ".Racuni2026/Januar-Prodaja-Skupaj-Vse".repeat(20_000));
    v.zakrijZaPosiljanje(`/home/a.${"B".repeat(50_000)}a1+1`);
    v.zakrijZaPosiljanje("/home/a" + " Računi2026/Januar-Prodaja-Skupaj-Vse".repeat(20_000));
    assert.ok(performance.now() - t < 3000);
  });
  it("samodejni odgovor samo na vprasanje brez obcutljive teme", () => {
    for (const x of vektorji.samodejno) assert.equal(v.razlogBrezSamodejnega(x.besedilo), x.razlog, x.besedilo);
  });
  it("vektorji so enaki kot na telefonu (skupni-vektorji/varovala-agentov-v1.json, VarovalaAgentovTest.SHA_VEKTORJEV)", async () => {
    const { createHash } = await import("node:crypto");
    const b = await readFile(new URL("./varovala-agentov-vektorji.json", import.meta.url));
    assert.equal(createHash("sha256").update(b).digest("hex"), "cc669087889afa0479bb0444e3d75e98ef9835d79662990b9d222494c95aa316");
    assert.equal(v.razlogObcutljivo("Korak 1 je narejen."), null);
    assert.equal(v.razlogObcutljivo("Narejeno, geslo za bazo je v .env."), "skrivnost");
  });
  it("meja obratov: privzeto 4, neveljavna vrednost ni visja", () => {
    assert.equal(v.PRIVZETO_NAJVEC_OBRATOV, 4);
    assert.equal(v.smeSeObrat(3), true);
    assert.equal(v.smeSeObrat(4), false);
    for (const x of [0, 11, 4.5, "9", null, undefined, Number.NaN]) assert.equal(v.normirajObrate(x), 4, String(x));
    assert.equal(v.normirajObrate(2), 2);
    assert.deepEqual([...v.ODLOCITVE_DEJANJA], ["zavrni", "dovoli-enkrat"]);
  });
});

describe("naloga 41: odhodno v oblak in rahljanje samo lastnik", () => {
  it("vhod modela orkestratorja: kljuc v cilju in izidu zakrit, poti ostanejo", async () => {
    const { zakrijZaModel } = await import("./orkestrator.ts");
    const ven = zakrijZaModel([
      { vloga: "uporabnik", besedilo: "Nastavi kljuc sk-ant-api03-AbCdEf0123456789xyzQ v /home/ana/p/.env" },
      { vloga: "orodje", id: "1", ime: "beri", rezultat: "TOKEN=ghp_ABCDEFGHIJKLMNOPQRSTuvwx0123\n/home/ana/p/a.ts\n/home/ana/Projekti/Aplikacija2/src/main/Main2024Kotlin1.kt" },
    ]);
    const vse = JSON.stringify(ven);
    assert.equal(vse.includes("sk-ant-api03"), false);
    assert.equal(vse.includes("ghp_ABCD"), false);
    assert.match(vse, /\/home\/ana\/p\/a\.ts/);
    assert.match(vse, /Aplikacija2\/src\/main\/Main2024Kotlin1\.kt/, "slepi pregled 41 R3: pot z velikimi crkami in stevkami ostane");
    // svetovalec 41: izid z navadno kodo ostane nespremenjen (meritev: 1 od 80 datotek src/lib/lina, namerno lazen zeton v preizkusu)
    const koda = "function prijava(password: string, token: string) {}\nconst storageKey = \"lina-asistent-pogovor-v2\";";
    assert.equal((zakrijZaModel([{ vloga: "orodje", id: "2", ime: "beri", rezultat: koda }])[0] as { rezultat: string }).rezultat, koda);
  });

  it("meja sporocil med agenti: brez seje lastnika se ne spremeni; neveljavna vrednost zavrnjena; neberljiva datoteka = 4", async () => {
    const { nastaviVarovalaAgentov, najvecObratovAgentov } = await import("./varovala-agentov.server.ts");
    const { setupOwner } = await import("./auth.server.ts");
    const { writeFile } = await import("node:fs/promises");
    const root = await mapa();
    assert.equal(await najvecObratovAgentov(root), 4);
    await assert.rejects(nastaviVarovalaAgentov(null, 10, root));
    assert.equal(await najvecObratovAgentov(root), 4);
    const token = await setupOwner("geslo-test-1234", root);
    await assert.rejects(nastaviVarovalaAgentov(token, 99, root));
    assert.equal(await nastaviVarovalaAgentov(token, 6, root), 6);
    assert.equal(await najvecObratovAgentov(root), 6);
    await writeFile(path.join(root, "varovala-agentov.json"), "{pokvarjeno");
    assert.equal(await najvecObratovAgentov(root), 4);
    // slepi pregled 41 R6: program istega uporabnika brez kljuca meje ne zvisa; strozjo vrednost lahko zapise
    await writeFile(path.join(root, "varovala-agentov.json"), JSON.stringify({ najvecObratov: 10 }));
    assert.equal(await najvecObratovAgentov(root), 4);
    await writeFile(path.join(root, "varovala-agentov.json"), JSON.stringify({ najvecObratov: 10, podpis: "0".repeat(64) }));
    assert.equal(await najvecObratovAgentov(root), 4);
    await writeFile(path.join(root, "varovala-agentov.json"), JSON.stringify({ najvecObratov: 2 }));
    assert.equal(await najvecObratovAgentov(root), 2);
    assert.equal(await nastaviVarovalaAgentov(token, 9, root), 9);
    assert.equal(await najvecObratovAgentov(root), 9);
  });

  it("nobeno orodje orkestratorja in nobena pot telefona ne spremeni varoval (datoteka varovala-agentov.json)", async () => {
    const { readdir, readFile } = await import("node:fs/promises");
    const mapaLib = path.dirname(fileURLToPath(import.meta.url));
    const pisejo: string[] = [];
    for (const f of await readdir(mapaLib)) {
      if (!f.endsWith(".ts") || f.endsWith(".test.ts") || f.endsWith(".spec.ts")) continue;
      const b = await readFile(path.join(mapaLib, f), "utf8");
      if (/nastaviVarovalaAgentov\s*\(/.test(b) || /varovala-agentov\.json/.test(b)) pisejo.push(f);
    }
    assert.deepEqual(pisejo.sort(), ["functions.ts", "varovala-agentov.server.ts"], "edina pot je streznisko dejanje lastnika");
    const fn = await readFile(path.join(mapaLib, "functions.ts"), "utf8");
    assert.match(fn, /nastaviVarovalaAgentov\(await sessionToken\(\)/, "streznisko dejanje poda sejo lastnika");
  });
});

describe("naloga 41: predlog naloge agentu s skrivnostjo caka lastnika tudi z dovoljenjem za podobne", () => {
  it("nakljucni kljuc v besedilu -> caka (brez zagona); ista nevtralna naloga se po dovoljenju zazene", async () => {
    const { mkdirSync } = await import("node:fs");
    const { setupOwner } = await import("./auth.server.ts");
    const { potrdiOpozorilo } = await import("./opozorilo.server.ts");
    const { predlagajClaudeNalogo, ukazClaudeNalog } = await import("./claude-naloge.server.ts");
    const { jeTveganoDejanje } = await import("./dovoljenja-podobne.ts");
    const osnova = await mapa();
    const dom = path.join(osnova, "dom");
    const podatki = path.join(osnova, "podatki");
    const projekt = path.join(dom, "projekt");
    mkdirSync(projekt, { recursive: true });
    mkdirSync(podatki, { recursive: true });
    const token = await setupOwner("geslo-test-1234", podatki);
    await potrdiOpozorilo(podatki);
    const klici: string[] = [];
    const o: Odvisnosti = {
      dom,
      platforma: "linux",
      najdi: (p) => (p === "x-terminal-emulator" || p === "claude" ? `/usr/bin/${p}` : null),
      razresi: (p) => (p.endsWith("/x-terminal-emulator") ? "/usr/bin/xterm" : p),
      preveriZagon: async () => ({ koda: 0, izpis: "2.1.331 (Claude Code)", potekel: false }),
      zazeni: async (_program, _args, cwd) => (klici.push(cwd), 4_194_301),
    };
    const p = await ukazClaudeNalog(token, { ukaz: "pripravi", mapa: projekt, besedilo: "prva" }, podatki, o);
    await ukazClaudeNalog(token, { ukaz: "potrdi", id: p.naloge[0]!.id, zgostitev: p.naloge[0]!.zgostitev, podobne: true }, podatki, o);
    const besedilo = "dodaj preizkus za vrednost Xy7Qp2Lm9Rt4Vb8Nc1Zd6Hf3Jk5Ws0Ae v razclenjevalniku";
    assert.equal(jeTveganoDejanje(besedilo), false, "preizkus zahteva besedilo, ki ga obstojece varovalo ne ujame");
    const prej = klici.length;
    const z = await predlagajClaudeNalogo(podatki, projekt, besedilo, o);
    assert.equal(z?.stanje, "caka");
    assert.equal(klici.length, prej);
    const z2 = await predlagajClaudeNalogo(podatki, projekt, "dodaj preizkus za razclenjevalnik datumov", o);
    assert.notEqual(z2?.stanje, "caka", "kontrola: dovoljenje za podobne se vedno deluje");
  });
});

it("geslo v naslovu brez uporabnika ali z @ in za ==, ===, :=, => se zakrije celo; koda ostane (lastnik 26. 12. 2026)", async () => {
  const { zakrijZaPosiljanje } = await import("./varovala-agentov.ts");
  for (const s of ["redis://:Zelena7@h:6379", "postgres://u:Ze@lena7@h/db", 'password == "Zelena7"', "password === 'Zelena7'", "geslo := Zelena7", "pass => Zelena7"]) assert.doesNotMatch(zakrijZaPosiljanje(s).besedilo, /Ze|lena7/, s);
  for (const s of ["password: string", "if (password === undefined) return;", "http://127.0.0.1:8080/x", "pišite na info@safeer.si", "pass == null"]) assert.equal(zakrijZaPosiljanje(s).besedilo, s);
});

it("geslo v naslovu: dolg niz s pikami ali vezaji ne ustavi pregleda, geslo za njim je zakrito", async () => {
  const { zakrijZaPosiljanje } = await import("./varovala-agentov.ts");
  for (const z of ["a.", "a-", "a+"]) {
    const od = process.threadCpuUsage();
    assert.doesNotMatch(zakrijZaPosiljanje(`${z.repeat(32_000)} http://u:Zelena7@h`).besedilo, /Zelena7/);
    const c = process.threadCpuUsage(od);
    assert.ok(c.user + c.system < 1_000_000, `${z}: ${(c.user + c.system) / 1000} ms`);
  }
});
