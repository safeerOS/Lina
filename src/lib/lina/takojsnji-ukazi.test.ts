/**
 * F3 (navidezni zaslon): takojsnji ukazi brez modela. Celoten stavek (z vljudnostno predpono) ali nic; stikalo »takojsnjiUkazi«
 * (ni polja = vklopljeno) samo odloci, ali gre stavek modelu; vrata upravljanja ostanejo ista (lokalni-ukazi.server.test.ts).
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { razberiLokalniUkaz, urlZaOdpiranje, varenZaGlas, type LokalniUkaz } from "./lokalni-ukazi.ts";
import { brezModela } from "./lokalni-ukazi.server.ts";
import { writeJson } from "./store.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-f3-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));

const T = (tipke: string): LokalniUkaz => ({ vrsta: "tipke", tipke });
/** Tabela F3: stavek -> dejanje navideznega zaslona (sl in en). */
const TABELA: Array<[string, LokalniUkaz]> = [
  ["pomakni dol", { vrsta: "drsi", dy: 600 }],
  ["scroll down", { vrsta: "drsi", dy: 600 }],
  ["pomakni gor", { vrsta: "drsi", dy: -600 }],
  ["scroll up", { vrsta: "drsi", dy: -600 }],
  ["naslednji zavihek", T("ctrl+Tab")],
  ["next tab", T("ctrl+Tab")],
  ["prejšnji zavihek", T("ctrl+shift+Tab")],
  ["previous tab", T("ctrl+shift+Tab")],
  ["pojdi nazaj", T("alt+Left")],
  ["go back", T("alt+Left")],
  ["pojdi naprej", T("alt+Right")],
  ["go forward", T("alt+Right")],
  ["stran dol", T("Next")],
  ["page down", T("Next")],
  ["stran gor", T("Prior")],
  ["page up", T("Prior")],
  ["povečaj stran", T("ctrl+plus")],
  ["zoom in", T("ctrl+plus")],
  ["pomanjšaj stran", T("ctrl+minus")],
  ["zoom out", T("ctrl+minus")],
  ["ponastavi povečavo", T("ctrl+0")],
  ["reset zoom", T("ctrl+0")],
  ["zapri pojavno okno", T("Escape")],
  ["zapri pojavni meni", T("Escape")],
  ["close the popup", T("Escape")],
  ["close popup", T("Escape")],
];

describe("F3 tabela stavkov", () => {
  it("vsak stavek iz tabele je takojsnji (varen) ukaz z ustreznim dejanjem", () => {
    for (const [s, u] of TABELA) {
      assert.deepEqual(razberiLokalniUkaz(s), u, s);
      assert.equal(varenZaGlas(razberiLokalniUkaz(s)), true, s);
    }
  });

  it("velike crke, naglasi (tudi NFD), locila, narekovaji in vljudna predpona", () => {
    const ovoji = (s: string) => [
      s.toUpperCase(), `${s}!`, `${s}.`, `${s}…`, `»${s}«`, `"${s}?"`,
      `Lina, ${s}`, `Lina: ${s}`, `prosim ${s}`, `Lina, prosim, ${s}.`, `please ${s}`, `${s}, prosim`, `hej lina, ${s}`,
      s.normalize("NFD"),
    ];
    for (const [s, u] of TABELA) for (const v of ovoji(s)) assert.deepEqual(razberiLokalniUkaz(v), u, v);
    assert.deepEqual(razberiLokalniUkaz("prejsnji zavihek"), T("ctrl+shift+Tab"), "brez sumnikov");
  });

  it("samo cel stavek: del daljse zahteve ni ukaz (gre modelu)", () => {
    for (const s of [
      "pomakni dol ceno na 5 €",
      "naslednji zavihek odpri banko",
      "pojdi nazaj in izbriši datoteko",
      "zapri pojavno okno in plačaj",
      "close the popup and submit the form",
      "go back to the previous topic please explain",
      "zoom in on the photo and send it",
      "page down page down",
      "kaj pomeni pomakni dol",
      "lina pomakni dol ceno",
      // gole besede v klepetu pomenijo kaj drugega
      "zapri", "close", "nazaj", "zapri meni", "close the menu", "naprej", "povečaj", "escape",
      "prosim", "lina,",
    ]) {
      const u = razberiLokalniUkaz(s);
      assert.equal(varenZaGlas(u), false, `${s} -> ${JSON.stringify(u)}`);
    }
  });
});

describe("F3 odpri example.com", () => {
  it("gol gostitelj ali http(s); cel stavek; velike crke poti ostanejo", () => {
    assert.deepEqual(razberiLokalniUkaz("odpri example.com"), { vrsta: "odpri_url", url: "https://example.com/" });
    assert.deepEqual(razberiLokalniUkaz("Lina, prosim, odpri Example.com."), { vrsta: "odpri_url", url: "https://example.com/" });
    assert.deepEqual(razberiLokalniUkaz("open https://example.com/Pot?q=1"), { vrsta: "odpri_url", url: "https://example.com/Pot?q=1" });
    assert.deepEqual(razberiLokalniUkaz("odpri spletno stran www.example.si"), { vrsta: "odpri_url", url: "https://www.example.si/" });
    for (const lokalni of ["http://localhost:8080/", "http://localhost./", "http://192.168.0.1/", "http://127.1/", "http://0x7f.1/", "http://169.254.169.254/latest", "http://[::1]/", "router.local", "foo.internal", "http://nas.home.arpa/", "http://usmerjevalnik/"])
      assert.notEqual(razberiLokalniUkaz(`odpri ${lokalni}`)?.vrsta, "odpri_url", lokalni);
    assert.equal(varenZaGlas(razberiLokalniUkaz("odpri example.com")), false, "ne po hitri glasovni poti");
  });
  it("druge sheme, uporabnik/geslo, datoteke in daljsi stavki niso ukaz", () => {
    for (const s of [
      "odpri javascript:alert(1)", "open JavaScript:alert(1)", "odpri file:///etc/passwd", "odpri data:text/html,<b>x</b>", "odpri ftp://example.com",
      "odpri https://user:pass@example.com", "odpri https://user@example.com", "open http://a:b@example.com/",
      "odpri example.com in se prijavi", "odpri example.com nato vpiši geslo", "odpri zapiski.txt", "odpri main.rs", "odpri Cargo.toml", "odpri index.tsx", "odpri localhost", "odpri https://",
    ]) assert.equal(razberiLokalniUkaz(s), null, s);
    assert.equal(urlZaOdpiranje("vbscript:x"), null);
    assert.equal(urlZaOdpiranje("https://exa mple.com"), null);
  });
});

describe("F3 stikalo takojsnjiUkazi", () => {
  const nav: LokalniUkaz = { vrsta: "tipke", tipke: "ctrl+Tab" };
  const vpis: LokalniUkaz = { vrsta: "vpisi", besedilo: "SkrivnoGeslo1" };

  it("ni datoteke ali ni polja = vklopljeno; izrecni false = navigacija gre modelu, vpis ostane lokalen", async () => {
    const r1 = await mkdtemp(path.join(KOREN, "d-"));
    assert.equal(await brezModela(r1, nav), true);
    const r2 = await mkdtemp(path.join(KOREN, "d-"));
    await writeJson(r2, "upravljanje-zaslona.json", { vklopljen: true, nacin: "vodenje" });
    assert.equal(await brezModela(r2, nav), true);
    const r3 = await mkdtemp(path.join(KOREN, "d-"));
    await writeJson(r3, "upravljanje-zaslona.json", { vklopljen: true, nacin: "vodenje", takojsnjiUkazi: false });
    assert.equal(await brezModela(r3, nav), false);
    assert.equal(await brezModela(r3, { vrsta: "drsi", dy: 600 }), false);
    assert.equal(await brezModela(r3, { vrsta: "odpri_url", url: "https://example.com/" }), false);
    // besedilo vpisa je lahko geslo: nikoli modelu, tudi ko so takojsnji ukazi izklopljeni
    assert.equal(await brezModela(r3, vpis), true);
    assert.equal(await brezModela(r3, { vrsta: "stevilke" }), true, "stevilke in »klikni N« ostanejo skupaj lokalni");
    const r4 = await mkdtemp(path.join(KOREN, "d-"));
    await writeFile(path.join(r4, "upravljanje-zaslona.json"), "{pokvarjeno");
    assert.equal(await brezModela(r4, nav), false, "pokvarjena datoteka: zaprto");
  });

  it("lastnik: stikalo se zapise in ga sprememba nacina ali vklopa ne izbrise", async () => {
    const { setupOwner } = await import("./auth.server.ts");
    const { nastaviUpravljanjeLastnik, stanjeUpravljanjaLastnik, takojsnjiUkaziVklopljeni } = await import("./upravljanje-zaslona.server.ts");
    const root = await mkdtemp(path.join(KOREN, "d-"));
    const token = await setupOwner("geslo-test-1234", root);
    assert.equal((await stanjeUpravljanjaLastnik(token, root, "linux")).takojsnjiUkazi, true);
    await assert.rejects(nastaviUpravljanjeLastnik(undefined, null, root, undefined, false));
    assert.deepEqual(await nastaviUpravljanjeLastnik(undefined, token, root, undefined, false), { vklopljen: true, nacin: "vodenje", takojsnjiUkazi: false });
    await nastaviUpravljanjeLastnik(undefined, token, root, "dry-run");
    await nastaviUpravljanjeLastnik(false, token, root);
    assert.equal(await takojsnjiUkaziVklopljeni(root), false);
    for (const n of ["da", null, 1]) await assert.rejects(nastaviUpravljanjeLastnik(undefined, token, root, undefined, n), /Neveljavna nastavitev/, String(n));
    await nastaviUpravljanjeLastnik(undefined, token, root, undefined, true);
    assert.equal(await takojsnjiUkaziVklopljeni(root), true);
  });
});

/* ------------------------------------------------------------------ pogovor: brez klica modela */

describe("F3 v pogovoru", () => {
  const praviFetch = globalThis.fetch;
  const staroOkolje = process.env.LINA_DATA;
  afterEach(() => {
    globalThis.fetch = praviFetch;
    if (staroOkolje === undefined) delete process.env.LINA_DATA;
    else process.env.LINA_DATA = staroOkolje;
  });

  /** Upravljanje je VEDNO izklopljeno (vklopljen: false): vrata zavrnejo pred vsakim programom, zato preizkus nikoli ne tipka na pravi zaslon. */
  async function pogovor(besedilo: string, takojsnjiUkazi?: boolean) {
    const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
    const { setupOwner } = await import("./auth.server.ts");
    const { savePravila } = await import("./pravila.server.ts");
    const { shraniLastniStreznik } = await import("./keys.server.ts");
    const dir = await mkdtemp(path.join(KOREN, "p-"));
    process.env.LINA_DATA = dir;
    const token = await setupOwner("geslo-test-1234", dir);
    await savePravila({ nacinKlica: "osebna" }, token, dir);
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "gemini-3.1-pro", uporabiZaPogovor: true }, token, dir);
    await writeJson(dir, "upravljanje-zaslona.json", { vklopljen: false, nacin: "vodenje", ...(takojsnjiUkazi === undefined ? {} : { takojsnjiUkazi }) });
    const klici: string[] = [];
    globalThis.fetch = (async (u: unknown) => {
      klici.push(String(u));
      return new Response(JSON.stringify({ choices: [{ message: { content: "Odgovor modela." }, finish_reason: "stop" }] }), { status: 200 });
    }) as typeof fetch;
    const r = await asistentPogovor(besedilo, token, dir);
    return { r, klici, zadnji: r.zgodovina.at(-1)?.besedilo ?? "" };
  }

  it("»Lina, prosim, pomakni dol.« se ne posreduje modelu; izklopljeno upravljanje ga zavrne", { timeout: 60_000 }, async () => {
    const { r, klici, zadnji } = await pogovor("Lina, prosim, pomakni dol.");
    assert.equal(r.ok, true, r.sporocilo);
    assert.deepEqual(klici, [], "model ni klican");
    assert.notEqual(zadnji, "Odgovor modela.");
    assert.doesNotMatch(zadnji, /Pomaknila sem/, "zavrnjeno, ne izvedeno");
  });

  it("stikalo izklopljeno: isti stavek dobi model", { timeout: 60_000 }, async () => {
    const { klici, zadnji } = await pogovor("pomakni dol", false);
    assert.ok(klici.length >= 1, "model je klican");
    assert.equal(zadnji, "Odgovor modela.");
  });

  it("daljsa zahteva z ukazom na zacetku gre modelu", { timeout: 60_000 }, async () => {
    const { klici } = await pogovor("naslednji zavihek odpri banko");
    assert.ok(klici.length >= 1);
  });
});
