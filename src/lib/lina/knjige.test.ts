/**
 * Knjige (17. 12. 2026): iskanje, priporocila in ucenje iz knjig samo iz zakonitih virov. Brez omrezja (lazni fetch), brez pravega
 * HOME in XDG_RUNTIME_DIR. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const OKOLJE = mkdtempSync(path.join(tmpdir(), "lina-knjige-env-"));
process.env.HOME = OKOLJE;
process.env.XDG_RUNTIME_DIR = OKOLJE;
process.env.LINA_DATA = path.join(OKOLJE, "lina");

// moduli Line sele po nastavitvi okolja (staticni uvozi bi se izvedli prej)
const { mkdtemp } = await import("node:fs/promises");
const kn = await import("./knjige.server.ts");
const { isciZnanje, nastaviSamoucenje, seznamTem } = await import("./samoucenje-baza.server.ts");
const { orodjaLine } = await import("./orkestrator-orodja.server.ts");
const { zahtevaPotrditev } = await import("./orkestrator.ts");

type Odziv = { status?: number; body?: string; location?: string; url?: string };
function lazniFetch(poti: Record<string, Odziv>) {
  const klici: string[] = [];
  const f = (async (u: string | URL) => {
    const s = String(u);
    klici.push(s);
    const o = poti[s];
    if (!o) return new Response("ni", { status: 404 });
    const r = new Response(o.body ?? "", { status: o.status ?? 200, headers: o.location ? { location: o.location } : {} });
    if (o.url) Object.defineProperty(r, "url", { value: o.url });
    return r;
  }) as typeof fetch;
  return { f, klici };
}

const mapa = () => mkdtemp(path.join(OKOLJE, "root-"));

const ZAPIS = (copyright: unknown, formats: Record<string, string> = { "text/plain; charset=utf-8": "https://www.gutenberg.org/ebooks/99.txt.utf-8" }) =>
  JSON.stringify({ id: 99, title: "The Art of Gardening", authors: [{ name: "Doe, Jane", death_year: 1900 }], copyright, formats });

const VRT = "Tomatoes need deep watering and compost. Prune tomato plants, mulch the soil, and water tomatoes in the morning. ".repeat(6);
const MORJE = "The ship sailed across the stormy ocean while the captain shouted at the crew about the wind and the sails. ".repeat(6);
const KNJIGA =
  "Licenca Project Gutenberg GLAVA-SKRIVNOST\n*** START OF THE PROJECT GUTENBERG EBOOK THE ART OF GARDENING ***\n\n" +
  `CHAPTER I. Tomatoes\n\n${VRT}\n\nCHAPTER II. The Voyage\n\n${MORJE}\n\n` +
  "*** END OF THE PROJECT GUTENBERG EBOOK THE ART OF GARDENING ***\nNOGA-LICENCA";
const POGOVOR = "Lastnik: kako naj zalivam paradiznik? Moji tomatoes vedno ovenejo, rabim nasvet za watering in compost.";

test("isciKnjige: zdruzi Gutendex in Open Library, podvojen naslov enkrat, prostoDostopna samo za copyright false", async () => {
  const { f } = lazniFetch({
    "https://gutendex.com/books/?search=garden": { body: JSON.stringify({ results: [{ id: 99, title: "The Art of Gardening", authors: [{ name: "Doe", death_year: 1900 }], copyright: false }, { id: 7, title: "Zascitena", authors: [], copyright: null }] }) },
    "https://openlibrary.org/search.json?q=garden&limit=10&fields=key,title,author_name,first_publish_year": { body: JSON.stringify({ docs: [{ key: "/works/OL1W", title: "The Art of Gardening" }, { key: "/works/OL2W", title: "Vrt", author_name: ["Novak"], first_publish_year: 1990 }] }) },
  });
  const r = await kn.isciKnjige("garden", { fetch: f });
  assert.deepEqual(r.map((k) => [k.vir, k.id, k.naslov, k.prostoDostopna]), [
    ["gutenberg", "99", "The Art of Gardening", true],
    ["gutenberg", "7", "Zascitena", false],
    ["openlibrary", "/works/OL2W", "Vrt", false],
  ]);
  assert.equal(r[2]!.leto, 1990);
});

test("priporociKnjige: Open Library subjects", async () => {
  const { f, klici } = lazniFetch({ "https://openlibrary.org/subjects/organic_gardening.json?limit=8": { body: JSON.stringify({ works: [{ key: "/works/OL3W", title: "Compost", authors: [{ name: "A" }] }] }) } });
  const r = await kn.priporociKnjige(["Organic gardening"], { fetch: f });
  assert.equal(r[0]!.naslov, "Compost");
  assert.deepEqual(klici, ["https://openlibrary.org/subjects/organic_gardening.json?limit=8"]);
});

test("dovoljenNaslov: samo https in tocno ime gostitelja", () => {
  assert.ok(kn.dovoljenNaslov("https://gutendex.com/books/"));
  for (const u of ["http://gutendex.com/books/", "https://gutendex.com.evil.org/", "https://gutendex.com@evil.org/", "https://evil.org/?gutendex.com", "https://gutendex.com:8443/", "https://z-library.sk/", "https://libgen.is/"]) {
    assert.equal(kn.dovoljenNaslov(u), null, u);
  }
});

test("preusmeritev izven seznama se zavrne, preden se tuji gostitelj sploh poklice", async () => {
  const root = await mapa();
  const { f, klici } = lazniFetch({
    "https://gutendex.com/books/99/": { body: ZAPIS(false) },
    "https://www.gutenberg.org/ebooks/99.txt.utf-8": { status: 302, location: "https://evil.example/knjiga.txt" },
    "https://evil.example/knjiga.txt": { body: KNJIGA },
  });
  const r = await kn.naucSeIzKnjige(root, 99, POGOVOR, { fetch: f });
  assert.equal(r.ok, false);
  assert.ok(!klici.some((u) => u.includes("evil.example")), klici.join(","));
  // koncni naslov (fetch, ki je sam sledil) izven seznama
  const { f: f2 } = lazniFetch({ "https://gutendex.com/books/?search=x1": { body: JSON.stringify({ results: [{ id: 5, title: "Podtaknjena", copyright: false }] }), url: "https://evil.example/" }, "https://openlibrary.org/search.json?q=x1&limit=10&fields=key,title,author_name,first_publish_year": { body: "{}" } });
  assert.deepEqual(await kn.isciKnjige("x1", { fetch: f2 }), []);
  // prenos samo z www.gutenberg.org, tudi ce je drug dovoljen gostitelj
  const { f: f3, klici: k3 } = lazniFetch({ "https://gutendex.com/books/99/": { body: ZAPIS(false, { "text/plain": "https://openlibrary.org/knjiga.txt" }) } });
  const r3 = await kn.naucSeIzKnjige(root, 99, POGOVOR, { fetch: f3 });
  assert.equal(r3.ok, false);
  assert.equal(k3.length, 1);
});

test("knjiga brez copyright: false (true ali null) se ne prenese", async () => {
  const root = await mapa();
  for (const c of [true, null]) {
    const { f, klici } = lazniFetch({ "https://gutendex.com/books/99/": { body: ZAPIS(c) }, "https://www.gutenberg.org/ebooks/99.txt.utf-8": { body: KNJIGA } });
    const r = await kn.naucSeIzKnjige(root, 99, POGOVOR, { fetch: f });
    assert.equal(r.ok, false);
    assert.deepEqual(klici, ["https://gutendex.com/books/99/"], String(c));
  }
  // copyright: false, a avtor umrl pred manj kot 70 leti (EU): ne prenese
  const mlad = JSON.stringify({ id: 99, title: "Mlada", authors: [{ name: "X", death_year: new Date().getFullYear() - 30 }], copyright: false, formats: { "text/plain; charset=utf-8": "https://www.gutenberg.org/ebooks/99.txt.utf-8" } });
  const { f: f3, klici: k3 } = lazniFetch({ "https://gutendex.com/books/99/": { body: mlad }, "https://www.gutenberg.org/ebooks/99.txt.utf-8": { body: KNJIGA } });
  assert.equal((await kn.naucSeIzKnjige(root, 99, POGOVOR, { fetch: f3 })).ok, false);
  assert.deepEqual(k3, ["https://gutendex.com/books/99/"], "EU meja");
  assert.deepEqual(await seznamTem({ dir: root }), []);
});

test("meja velikosti prenosa", async () => {
  const root = await mapa();
  const { f } = lazniFetch({ "https://gutendex.com/books/99/": { body: ZAPIS(false) }, "https://www.gutenberg.org/ebooks/99.txt.utf-8": { body: "a".repeat(kn.NAJVEC_BAJTOV_KNJIGE + 10) } });
  const r = await kn.naucSeIzKnjige(root, 99, POGOVOR, { fetch: f });
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.razlog, /prevelik/);
});

test("glava in noga Gutenberga se odstranita", () => {
  const t = kn.odstraniGlavoInNogo(KNJIGA);
  assert.ok(!t.includes("GLAVA-SKRIVNOST") && !t.includes("NOGA-LICENCA") && !t.includes("START OF"));
  assert.ok(t.startsWith("CHAPTER I."));
});

test("nauci: uporaben del (paradiznik) shranjen, nepovezan (morje) izpuscen; isciZnanje ga najde", async () => {
  const root = await mapa();
  const { f } = lazniFetch({ "https://gutendex.com/books/99/": { body: ZAPIS(false) }, "https://www.gutenberg.org/ebooks/99.txt.utf-8": { body: KNJIGA } });
  const r = await kn.naucSeIzKnjige(root, 99, POGOVOR, { fetch: f });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.shranjenih, 1);
  assert.equal(r.preskocenih, 1);
  assert.equal(r.tema, "knjiga-99-the-art-of-gardening");
  const z = await isciZnanje("tomatoes", { dir: root });
  assert.equal(z.length, 1);
  assert.match(z[0]!.naslov, /^knjiga: The Art of Gardening/);
  assert.equal(z[0]!.url, "https://www.gutenberg.org/ebooks/99");
  assert.deepEqual(await isciZnanje("captain", { dir: root }), []);
});

test("izklopljeno samoucenje: brez omrezja in brez zapisa", async () => {
  const root = await mapa();
  await nastaviSamoucenje(false, root);
  const { f, klici } = lazniFetch({ "https://gutendex.com/books/99/": { body: ZAPIS(false) }, "https://www.gutenberg.org/ebooks/99.txt.utf-8": { body: KNJIGA } });
  const r = await kn.naucSeIzKnjige(root, 99, POGOVOR, { fetch: f });
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.razlog, /izklopljeno/);
  assert.equal(klici.length, 0);
  assert.deepEqual(await seznamTem({ dir: root }), []);
});

test("orodje knjige: nauci prek orkestratorja; po okuzbi caka lastnika", async () => {
  const root = await mapa();
  const { f } = lazniFetch({ "https://gutendex.com/books/99/": { body: ZAPIS(false) }, "https://www.gutenberg.org/ebooks/99.txt.utf-8": { body: KNJIGA } });
  const o = orodjaLine(root, { knjige: { fetch: f } }).find((x) => x.definicija.ime === "knjige")!;
  assert.equal(zahtevaPotrditev(o, false, true), false);
  assert.equal(zahtevaPotrditev(o, true, true), true);
  assert.equal(zahtevaPotrditev(o, false, true, true), true, "po zasebnih podatkih caka");
  assert.equal(zahtevaPotrditev(o, false, true, false, undefined, true), false, "po nezaupanem izidu (npr. iskanju) brez potrditve");
  const izid = await o.izvedi({ dejanje: "nauci", gutenbergId: 99, kontekst: POGOVOR }, { nalogaId: "t", signal: new AbortController().signal });
  assert.ok("ok" in izid && izid.ok, JSON.stringify(izid));
  assert.match(String((izid as { rezultat?: unknown }).rezultat), /shranjenih delov 1/);
});

test("nauci: CRLF (prave datoteke Gutenberga) deluje enako", async () => {
  const root = await mapa();
  const { f } = lazniFetch({ "https://gutendex.com/books/99/": { body: ZAPIS(false) }, "https://www.gutenberg.org/ebooks/99.txt.utf-8": { body: KNJIGA.replace(/\n/g, "\r\n") } });
  const r = await kn.naucSeIzKnjige(root, 99, POGOVOR, { fetch: f });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.shranjenih, 1);
});

test("nauci: kontekst brez kljucnih besed se zavrne brez omrezja; samo slovenski kontekst nad anglesko knjigo nic ne shrani", async () => {
  const root = await mapa();
  const { f, klici } = lazniFetch({ "https://gutendex.com/books/99/": { body: ZAPIS(false) }, "https://www.gutenberg.org/ebooks/99.txt.utf-8": { body: KNJIGA } });
  const r = await kn.naucSeIzKnjige(root, 99, "kaj in ali je to", { fetch: f });
  assert.equal(r.ok, false);
  assert.equal(klici.length, 0);
  const r2 = await kn.naucSeIzKnjige(root, 99, "Kako naj zalivam paradižnik, da ne oveni?", { fetch: f });
  assert.equal(r2.ok, false);
  assert.match(r2.ok ? "" : r2.razlog, /ni delov/);
  assert.deepEqual(await seznamTem({ dir: root }), []);
});

test("EU: avtor umrl pred manj kot 70 leti ali brez letnice smrti - knjiga ni prosta", async () => {
  const { prostoVEU } = await import("./knjige.server.ts");
  assert.equal(prostoVEU([{ death_year: 1955 }], 2026), true);
  assert.equal(prostoVEU([{ death_year: 1956 }], 2026), false, "1956 + 70 = 2026: še zaščiteno do konca leta");
  assert.equal(prostoVEU([{ death_year: 1900 }, { death_year: 1980 }], 2026), false, "velja zadnji avtor");
  assert.equal(prostoVEU([{ name: "brez letnice" }], 2026), false);
  assert.equal(prostoVEU([], 2026), false);
});
