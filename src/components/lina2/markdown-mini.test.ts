import assert from "node:assert/strict";
import { test } from "node:test";
import { razclemiMarkdown, razclemiVrstico } from "./markdown-mini.ts";

test("C1: seznam, naslov, koda, tabela in poudarki se razclenijo; surovi HTML in nevarne povezave ostanejo besedilo", () => {
  const b = razclemiMarkdown("## Naslov\n\n- **eno**\n- dve\n\n1. prvo\n2. drugo\n\n```ts\nconst a = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nKoncni `kos` besedila.");
  assert.deepEqual(b.map((x) => x.t), ["naslov", "seznam", "seznam", "koda", "tabela", "odstavek"]);
  assert.equal((b[1] as { urejen: boolean }).urejen, false);
  assert.equal((b[2] as { urejen: boolean }).urejen, true);
  assert.equal((b[3] as { besedilo: string }).besedilo, "const a = 1;");
  assert.equal((b[4] as { vrstice: unknown[] }).vrstice.length, 1);
  const v = razclemiVrstico("<img src=x onerror=alert(1)> [klik](javascript:alert(1)) [ok](https://safeer.si/a)");
  assert.ok(v.every((x) => x.t !== "a" || x.href === "https://safeer.si/a"), "samo http/https povezava");
  assert.equal(v.filter((x) => x.t === "a").length, 1);
  assert.match(v.map((x) => x.v).join(""), /<img src=x onerror=alert\(1\)>/);
  assert.deepEqual(razclemiMarkdown("```\nneskoncana"), [{ t: "koda", jezik: "", besedilo: "neskoncana" }]);
});

test("vrstica s celicami brez locilne vrstice (tudi nedokoncana tabela med pretakanjem) ostane besedilo, ne izgine", () => {
  const besedilo = (b: ReturnType<typeof razclemiMarkdown>) => JSON.stringify(b);
  assert.ok(besedilo(razclemiMarkdown("| a | b |")).includes("| a | b |"));
  assert.ok(besedilo(razclemiMarkdown("Uvod\n| a | b |\n|---")).includes("| a | b |"));
  assert.ok(besedilo(razclemiMarkdown("| a | b |\nnadaljevanje")).includes("nadaljevanje"));
  // prava tabela ostane tabela
  assert.equal(razclemiMarkdown("| a | b |\n|---|---|\n| 1 | 2 |")[0]!.t, "tabela");
});

test("pretakanje: osnutek se izrise z markdownom, osvezitev ~100 ms brez kopicenja zahtev", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  const osn = src.slice(src.indexOf('data-osnutek="true"'), src.indexOf('t("pogovorOsnutek")'));
  assert.ok(osn.includes("<MarkdownMini besedilo={osnutek} brezPovezav />"));
  const poll = src.slice(src.indexOf("osnutekOdgovoraFn()") - 300, src.indexOf("osnutekOdgovoraFn()") + 200);
  assert.match(poll, /\}, 100\);/);
  assert.ok(poll.includes("if (vTeku) return;"));
});

test("pretakanje: osnutek je viden tudi v polnem pogovoru, ne samo v kompaktnem oknu Domova (zaslon 14. 12. 2026)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  // polni pogled je za vejo »if (kompakt) { ... return }«: tam mora biti osnutek pred kazalnikom »razmislja«
  const polni = src.slice(src.indexOf("if (kompakt) {"));
  const zaKompakt = polni.slice(polni.indexOf("\n  return (", polni.indexOf("lina-odgovor-gumbi")));
  const osn = zaKompakt.indexOf('data-osnutek="true"');
  assert.ok(osn > 0, "polni pogled nima osnutka");
  assert.ok(zaKompakt.slice(osn, osn + 600).includes("<MarkdownMini besedilo={osnutek} brezPovezav />"));
  // Z6 (posvet zasnove 19. 12. 2026): kazalnik razmisljanja je v eni vrstici stanja nad vnosnim poljem (ZnakStanja), pod pogovorom
  assert.ok(osn < zaKompakt.indexOf("<ZnakStanja"), "osnutek mora biti pred kazalnikom razmisljanja");
});

test("goli naslov https je povezava, locilo in zaklepaj stavka nista del naslova; koda, javascript in http ostanejo besedilo", () => {
  const p = (s: string) => razclemiVrstico(s).filter((x) => x.t === "a").map((x) => x.href);
  assert.deepEqual(razclemiVrstico("glej https://example.com/a. Potem"), [{ t: "x", v: "glej " }, { t: "a", v: "https://example.com/a", href: "https://example.com/a" }, { t: "x", v: ". Potem" }]);
  assert.deepEqual(p("(vir: https://example.com/a_(b)) in https://example.com/x?y=1&z=2, konec"), ["https://example.com/a_(b)", "https://example.com/x?y=1&z=2"]);
  assert.deepEqual(p("`https://example.com` javascript:alert(1) http://example.com https:// ftp://x.si"), []);
  assert.deepEqual(p("[obrazec](https://example.com/o) in **https://example.com/k**"), ["https://example.com/o"], "povezava se ne podvoji");
  assert.equal(razclemiVrstico("a https://example.com/a). b https://x.si!").map((x) => x.v).join(""), "a https://example.com/a). b https://x.si!", "nic besedila ne izgine");
});

test("goli naslov: dolg niz zaklepajev ne zamrzne izrisa, nevidni in obracalni znaki niso del naslova", () => {
  const zac = performance.now();
  const r = razclemiVrstico(`https://a.si/${")".repeat(80_000)}`);
  assert.ok(performance.now() - zac < 1000, `${performance.now() - zac} ms`);
  assert.equal(r[0]!.href, "https://a.si/");
  assert.equal(razclemiVrstico("https://a.si/x\u202Egpj.exe")[0]!.href, "https://a.si/x");
});

test("povezava [x](naslov): par oklepajev v naslovu ostane del naslova; brez para ne; hiter tudi ob dolgem nizu oklepajev", () => {
  const a = (s: string) => razclemiVrstico(s).filter((v) => v.t === "a").map((v) => [v.v, v.href]);
  assert.deepEqual(a("Glej [Merkur](https://sl.wikipedia.org/wiki/Merkur_(planet)) in dalje"), [["Merkur", "https://sl.wikipedia.org/wiki/Merkur_(planet)"]]);
  assert.deepEqual(a("[a](https://a.si/x_(y)_(z)/k)"), [["a", "https://a.si/x_(y)_(z)/k"]]);
  assert.deepEqual(a("[a](https://a.si/x) in [b](https://b.si/y)"), [["a", "https://a.si/x"], ["b", "https://b.si/y"]], "obicajni povezavi ostaneta loceni");
  assert.deepEqual(a("[a](https://a.si/x_((y))) in [b](https://b.si/(1(2(3)))/k)"), [["a", "https://a.si/x_((y))"], ["b", "https://b.si/(1(2(3)))/k"]], "gnezdeno");
  // oklepaj brez para: ni povezava [x](…); naslov ostane klikljiv kot goli naslov, cilj je to, kar je napisano
  assert.deepEqual(a("[a](https://a.si/x_(y) in dalje"), [["https://a.si/x_(y)", "https://a.si/x_(y)"]]);
  assert.deepEqual(a("[a](https://a.si/x_(y"), [["https://a.si/x_(y", "https://a.si/x_(y"]]);
  assert.deepEqual(a("[a](https://a.si/x y)"), [["https://a.si/x", "https://a.si/x"]], "presledek v naslovu ni povezava [x](…)");
  assert.deepEqual(a("[a]() in [b](https://)"), []);
  assert.deepEqual(a("[glej https://a.example/](https://b.example nekaj)"), [["https://a.example/", "https://a.example/"], ["https://b.example", "https://b.example"]], "goli naslov v oznaki okvarjene povezave ostane klikljiv");
  assert.deepEqual(razclemiVrstico("[**a**](https://a.si/x y)").filter((v) => v.t === "b").map((v) => v.v), ["a"], "oblika v oznaki ostane");
  assert.equal(razclemiVrstico("[a](https://a.si/x y) [b](").map((v) => v.v).join(""), "[a](https://a.si/x y) [b](", "besedilo se ne izgubi");
  // znak oblike v oznaki okvarjene povezave se ne spari z znakom za njo: naslov in naslednja povezava ostaneta klikljiva
  // goli naslov se konca pred »](«: cilj je gostitelj, ki ga bralec vidi, ne tisti za »@«
  assert.deepEqual(a("glej https://good.example](@evil.example"), [["https://good.example", "https://good.example"]]);
  assert.deepEqual(a("[*](https://e.example/ *"), [["https://e.example/", "https://e.example/"]]);
  assert.deepEqual(a("[**](https://e.example/ **"), [["https://e.example/", "https://e.example/"]]);
  assert.deepEqual(a("[a`](https://e.example/x y) `"), [["https://e.example/x", "https://e.example/x"]]);
  assert.deepEqual(a("[a**](https://a.example/x y [b](https://b.example) **"), [["https://a.example/x", "https://a.example/x"], ["b", "https://b.example"]]);
  assert.deepEqual(a(`[a](https://a.si/")`), [], "zaprta nevarna povezava ostane besedilo");
  assert.deepEqual(razclemiVrstico(`[a](https://a.si/<b>) x`).map((v) => v.v).join(""), "[a](https://a.si/<b>) x");
  assert.deepEqual(a(`[a](https://a.si/${"x".repeat(2100)})`).map(([v]) => v === "a"), [false], "predolg naslov ni povezava [x](…)");
  assert.deepEqual(a("[a](javascript:alert(1))"), []);
  for (const s of [`[a](https://a.si/${"(".repeat(50_000)}`, `[a](https://a.si/${"()".repeat(50_000)}`, `[a](https://a.si/${"(x".repeat(50_000)})`, "[a](https://a.si/".repeat(12_000), "[a](https://a.si/(".repeat(12_000) + ")".repeat(12_000), "[a](http://".repeat(18_000), "[a](https://a/<".repeat(13_000), "[a](https://*".repeat(15_000), "[a](http://a/(".repeat(14_000)]) {
    // cas procesorja, ne ure: na obremenjenem stroju (CI) ura ni merilo
    const zac = process.cpuUsage();
    razclemiVrstico(s);
    const ms = (process.cpuUsage(zac).user + process.cpuUsage(zac).system) / 1000;
    assert.ok(ms < 1000, `${ms} ms procesorja`);
  }
});

test("lastnost: vsak cilj povezave je dobesedno zapisan v vrstici, je http/https in besedilo vrstice se ne izgubi (4000 nakljucnih vrstic)", () => {
  const kosi = ["[x](", "[", "]", "https://a.example/", "http://b.example", "https://c.example/p_(q)", "(", ")", "_", '"', "<", " ", "b", "**", "`", "*", ".", "@", "javascript:"];
  let seme = 20261225;
  const nakljucno = () => (seme = (seme * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 4000; i++) {
    const vrstica = Array.from({ length: 1 + Math.floor(nakljucno() * 14) }, () => kosi[Math.floor(nakljucno() * kosi.length)]!).join("");
    const deli = razclemiVrstico(vrstica);
    for (const d of deli) {
      if (d.t !== "a") continue;
      assert.match(d.href!, /^https?:\/\/[^\s<>"']+$/i, vrstica);
      assert.ok(vrstica.includes(d.href!), `cilj ni zapisan v vrstici: ${vrstica} -> ${d.href}`);
    }
    // okvarjena povezava (presledek takoj za naslovom): njen naslov mora ostati klikljiv kot goli naslov
    for (const o of vrstica.matchAll(/\[x\]\((https:\/\/a\.example\/) /g)) assert.ok(deli.some((d) => d.t === "a" && d.href === o[1]), `izgubljena povezava: ${vrstica}`);
    // vsak kos besedila je v vrstici, v istem vrstnem redu
    let od = 0;
    for (const d of deli) {
      const kje = vrstica.indexOf(d.v, od);
      assert.ok(kje >= 0, `izgubljeno besedilo: ${vrstica} / ${d.v}`);
      od = kje + d.v.length;
    }
  }
});
