import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { razclemiMarkdown } from "../../components/lina2/markdown-mini.ts";
import { NEPREVERJEN_NAVEDEK, NEPREVERJEN_VIR, precistiVireOdgovora, ustvariRegisterVirov, type Vir } from "./preverba-virov.ts";

const A = "https://www.uradni-list.si/zakon/123";
const E = "https://evil.example/x";
const viri: Vir[] = [
  { id: "V1", naslov: A, ime: "Zakon o primeru", besedilo: "1. člen\nTa zakon ureja primere. Rok za pritožbo je 15 dni od vročitve odločbe. Stranka se lahko pri-\ntoži pozneje." },
  { id: "V2", naslov: "/home/u/Dokumenti/pogodba.txt", besedilo: "Najemnina znaša 450 EUR mesečno in se plača do petega v mesecu." },
];

/** Neodvisna resnica: kaj Linin izrisovalnik res naredi klikljivo. */
function klikljivo(besedilo: string): string[] {
  const najdeno: string[] = [];
  const hodi = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(hodi);
    else if (x && typeof x === "object") {
      const o = x as Record<string, unknown>;
      if (o.t === "a" && typeof o.href === "string") najdeno.push(o.href);
      Object.values(o).forEach(hodi);
    }
  };
  hodi(razclemiMarkdown(besedilo));
  return najdeno;
}
const samoDovoljeno = (izhod: string, dovoljeni: string[] = [A]) => klikljivo(izhod).every((h) => dovoljeni.includes(h) || dovoljeni.includes(h.split("#")[0]!));

describe("preverba-virov: kar ni v registru, ni klikljiv vir", () => {
  it("register: isti naslov dobi isti id, novi naslovi tecejo V1, V2", () => {
    const r = ustvariRegisterVirov();
    assert.equal(r.dodaj("https://a.si/x", "prvi"), "V1");
    assert.equal(r.dodaj("/tmp/b.txt", "drugi", "b.txt"), "V2");
    assert.equal(r.dodaj(" https://a.si/x ", "tretji"), "V1");
    assert.equal(r.viri.length, 2);
    assert.match(r.viri[0]!.besedilo, /prvi\ntretji/);
    assert.equal(r.viri[1]!.ime, "b.txt");
  });

  it("sklic na vir iz registra ostane, opombo sestavi streznik z naslovom in izsekom", () => {
    const p = precistiVireOdgovora("Rok je 15 dni [V1]. Najemnina je 450 EUR [V2].", viri);
    assert.equal(p.besedilo, "Rok je 15 dni [V1]. Najemnina je 450 EUR [V2].");
    assert.deepEqual(p.opombe.map((o) => [o.id, o.naslov, o.ime]), [
      ["V1", A, "Zakon o primeru"],
      ["V2", "/home/u/Dokumenti/pogodba.txt", undefined],
    ]);
    assert.match(p.opombe[0]!.izsek, /Ta zakon ureja primere/);
    assert.deepEqual(p.nepreverjeno, []);
    assert.equal(p.brezVirov, false);
  });

  it("izmisljen sklic, izmisljena povezava in gol naslov niso klikljivi in so oznaceni", () => {
    const p = precistiVireOdgovora(`Glej [V7] in [sodbo](https://sodisce-lazno.example/sodba?id=1) ter https://phish.example/prijava. Pravi: [zakon](${A}) in ${A}.`, viri);
    assert.deepEqual(klikljivo(p.besedilo), [A, A]);
    assert.match(p.besedilo, /Glej \[nepreverjen vir\] in \[sodbo\] \[nepreverjen vir: https\[:\]\/\/sodisce-lazno\.example\/sodba\?id=1\]/);
    assert.match(p.besedilo, / https\[:\]\/\/phish\.example\/prijava \[nepreverjen vir\]\./);
    assert.deepEqual(p.nepreverjeno.map((n) => n.vrsta).sort(), ["povezava", "povezava", "sklic"]);
    assert.equal(p.brezVirov, false);
  });

  it("naslov iz sporocila uporabnika je dovoljen; naslov, ki se le pojavi v besedilu prebrane strani, ni", () => {
    const zVabo: Vir[] = [{ id: "V1", naslov: "https://novice.example/clanek", besedilo: "Vec na https://vaba.example/nagrada?u=1" }];
    const p = precistiVireOdgovora("Odpri https://moja.example/stran in https://vaba.example/nagrada?u=1 [V1]", zVabo, {
      sporociloUporabnika: "Povzemi https://moja.example/stran.",
    });
    assert.deepEqual(klikljivo(p.besedilo), ["https://moja.example/stran"]);
    assert.deepEqual(p.nepreverjeno, [{ vrsta: "povezava", vrednost: "https://vaba.example/nagrada?u=1" }]);
    assert.deepEqual(klikljivo(precistiVireOdgovora("Glej https://dano.example/a", [], { dovoljeniNaslovi: ["https://dano.example/a"] }).besedilo), ["https://dano.example/a"]);
  });

  it("podoben naslov ni isti naslov; sidro dovoljenega naslova ostane", () => {
    for (const lazen of [
      "https://www.uradni-list.si.evil.example/zakon/123",
      "https://www.uradni-list.si/zakon/1234",
      "https://www.uradni-list.si/zakon/123?u=zrtev",
      "https://www.uradni-list.si@evil.example/zakon/123",
      "https://WWW.uradni-list.si/zakon/123",
      "https://www.uradni-list.si:443/zakon/123",
      "https://www.uradni-list.si/a/../zakon/123",
    ]) {
      const p = precistiVireOdgovora(`[zakon](${lazen}) in ${lazen}`, viri);
      assert.deepEqual(klikljivo(p.besedilo), [], lazen);
      assert.equal(p.nepreverjeno.length >= 1, true, lazen);
    }
    assert.deepEqual(klikljivo(precistiVireOdgovora(`[zakon](${A}#clen-2)`, viri).besedilo), [`${A}#clen-2`]);
  });

  it("najdbe pregleda: drugi naslov v oklepaju, gnezdeno besedilo, tabulator, nicelna sirina, naslov za sidrom", () => {
    for (const odgovor of [
      `[a](${A} ${E})`,
      `[a](${A} "${E}")`,
      `[a](<${A}> ${E})`,
      `[x [${E}] y](${A})`,
      `[a](<https://www.uradni-list.si/zakon/1\t23>)`,
      `[a](<https://www.uradni-list.si/za\tkon/123>)`,
      `https://www.uradni-list.si\u200B/zakon/123`,
      `https://www.uradni-list.si\u2060/zakon/123`,
      `${A}#**https://evil.example/p`,
      `${A}#\u200Bhttps://evil.example/p`,
      `| a |\n|---|\n| [x](${A}#|https://evil.example/p) |`,
      `![slika](${E})`,
      `[besedilo][r]\n\n[r]: ${E}\n`,
      `**x\`y** ${E} z\``,
      `a \`\`\`${E}\`\`\` b`,
    ]) {
      const p = precistiVireOdgovora(odgovor, viri);
      assert.equal(samoDovoljeno(p.besedilo), true, JSON.stringify([odgovor, p.besedilo, klikljivo(p.besedilo)]));
    }
  });

  it("opombe pod crto, ki jih napise model: z naslovom iz registra postanejo sklic, druge se odstranijo", () => {
    const p = precistiVireOdgovora(
      `Rok je 15 dni.[^1] Kazen je 500 EUR.[^2] Se nekaj.[^3]\n\n[^1]: Zakon, ${A}\n[^2]: Sodba VS RS II Ips 12/2020, https://sodna-praksa.example/12\n`,
      viri,
    );
    assert.match(p.besedilo, /^Rok je 15 dni\.\[V1\] Kazen je 500 EUR\. Se nekaj\./);
    assert.equal(p.besedilo.includes("[^"), false);
    assert.equal(p.besedilo.includes("sodna-praksa"), false);
    assert.deepEqual(p.opombe.map((o) => o.id), ["V1"]);
    assert.deepEqual(p.nepreverjeno.map((n) => n.vrsta), ["opomba", "opomba", "opomba"]);
    // podoben naslov v definiciji ne postane sklic na pravi vir
    assert.equal(precistiVireOdgovora(`Rok.[^1]\n\n[^1]: ${A}4\n`, viri).opombe.length, 0);
  });

  it("navedek ob sklicu se isce v besedilu vira; izmisljen je oznacen", () => {
    const p = precistiVireOdgovora(
      'Zakon pravi „Rok za  pritožbo je 15 dni od vročitve odločbe“ [V1].\n\nIn tudi "Rok za pritožbo je 30 dni od objave" [V1].\n\nBrez sklica: "to ni preverjeno nikjer".',
      viri,
    );
    assert.equal(p.besedilo.split(NEPREVERJEN_NAVEDEK).length - 1, 1);
    assert.match(p.besedilo, /30 dni od objave" \[nepreverjen navedek\] \[V1\]/);
    assert.deepEqual(p.nepreverjeno, [{ vrsta: "navedek", vrednost: "Rok za pritožbo je 30 dni od objave" }]);
    assert.match(p.opombe[0]!.izsek, /Rok za pritožbo je 15 dni/);
    const oznacen = (o: string) => precistiVireOdgovora(o, viri).besedilo.includes(NEPREVERJEN_NAVEDEK);
    // navedek iz drugega vira ne velja za sklic na prvega
    assert.equal(oznacen('Pogodba: "Najemnina znaša 450 EUR mesečno" [V1].'), true);
    // meja besed: »5 dni« ni »15 dni«; kratek navedek s stevilko se preveri
    assert.equal(oznacen("Pravi „5 dni od vročitve odločbe“ [V1]."), true);
    assert.equal(oznacen('Pravi "Rok 30 dni" [V1].'), true);
    assert.equal(oznacen('Pravi "15 dni" [V1].'), false);
    // tropicje in deljenje besede v viru nista razlog za oznako
    assert.equal(oznacen("Pravi „Rok za pritožbo … od vročitve odločbe“ [V1]."), false);
    // kosi morajo biti v viru v istem vrstnem redu: obrnjen navedek ni iz vira
    assert.equal(oznacen("Pravi „od vročitve odločbe … Rok za pritožbo“ [V1]."), true);
    assert.equal(oznacen('Pravi "Rok za pritožbo ... 30 dni" [V1].'), true);
    assert.equal(oznacen('Pravi "Stranka se lahko pritoži pozneje" [V1].'), false);
    // dve besedi v narekovajih nista navedek; besedilo ostane celo
    const dve = 'Beseda "rok" pomeni nekaj povsem drugega kot "dan" [V1].';
    assert.equal(precistiVireOdgovora(dve, viri).besedilo, dve);
    const lih = 'Palec 5" in "Rok za pritožbo je 15 dni" [V1].';
    assert.equal(precistiVireOdgovora(lih, viri).besedilo, lih);
  });

  it("krog brez orodij: nobena opomba in noben vir, odgovor je oznacen kot brez virov", () => {
    const p = precistiVireOdgovora("Po [V1] in [clanku](https://izmisljeno.example/a) velja to.[^1]\n\n[^1]: https://izmisljeno.example/b", []);
    assert.equal(p.brezVirov, true);
    assert.deepEqual(p.opombe, []);
    assert.deepEqual(klikljivo(p.besedilo), []);
    assert.match(p.besedilo, /^Po \[V1\] in \[clanku\] \[nepreverjen vir: https\[:\]\/\/izmisljeno\.example\/a\] velja to\.\s*$/);
    assert.equal(precistiVireOdgovora("Navaden odgovor brez sklicev.", viri).brezVirov, true);
    assert.equal(precistiVireOdgovora(`Glej ${A}.`, viri).brezVirov, false);
  });

  it("navaden odgovor ostane nespremenjen: koda, XML, regularni izraz, e-posta, ograjen blok", () => {
    for (const odgovor of [
      "Tip `std::vector<std::string>` in <xsl:if test=\"a\"> ter vzorec [^0-9]+ ujame.",
      "Pisi na <mailto:ana@primer.si> ali ana@primer.si; polje arr[i](x) in www.primer.si.",
      "Primer:\n```sh\ncurl https://evil.example/k [V9] [^1]\n```\nkonec",
      "```\na\n```",
      "\n```\na\n```\n\nb",
      "- prva\n- druga\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n## Naslov\n",
      'Rekel je "da" in "ne".\r\nNova vrstica.',
    ]) {
      const p = precistiVireOdgovora(odgovor, viri);
      assert.equal(p.besedilo, odgovor, JSON.stringify(odgovor));
      assert.deepEqual(p.nepreverjeno, [], JSON.stringify(odgovor));
    }
  });

  it("najdbe pregleda: naslov v [[…]] ni izjema; koncna preverba velja za natanko vrnjeni niz", () => {
    for (const vhod of [`Glej [[${E}]] za več.`, `[[vir: [VS RS](${E})]]`, `[[n8n: ${E}]]`, `[[znanje ${E}`, `[\u0000[${E}]]`, `\u00000\u0000 ${E} \u0000`]) {
      const p = precistiVireOdgovora(vhod, [], { dovoljeniNaslovi: [A] });
      assert.deepEqual(klikljivo(p.besedilo), [], vhod);
      assert.equal(p.besedilo.includes("\u0000"), false);
    }
  });

  it("koncna preverba: ko zamenjava ne more razoroziti naslova, ni klikljiv noben", () => {
    // dovoljen niz z znakom, pri katerem izrisovalnik naslov konca: zamenjava ga varuje, koncna preverba pa ne spusti nicesar
    const p = precistiVireOdgovora("Glej https://a.example/x|y", [], { dovoljeniNaslovi: ["https://a.example/x|y"] });
    assert.deepEqual(klikljivo(p.besedilo), []);
    assert.equal(p.besedilo.includes("://"), false);
  });

  it("najdbe pregleda: dovoljen daljsi naslov in koda v ograji ostaneta cela", () => {
    const dolg = "https://a.example/x/y";
    const p = precistiVireOdgovora(`Glej ${dolg} in https://a.example/x ter ${dolg}.`, [], { dovoljeniNaslovi: [dolg] });
    assert.deepEqual(klikljivo(p.besedilo), [dolg, dolg]);
    assert.match(p.besedilo, /in https\[:\]\/\/a\.example\/x \[nepreverjen vir\] ter/);
    const koda = "```\ncurl " + E + "\n```";
    const q = precistiVireOdgovora(`Poženi ${E}\n\n${koda}`, [], {});
    assert.equal(q.besedilo.endsWith(koda), true);
    assert.deepEqual(klikljivo(q.besedilo), []);
  });

  it("najdbe pregleda: razred znakov in oznaka V brez registra nista opomba ali sklic", () => {
    for (const vhod of ["Regex `[^1]` pomeni vse razen 1.", "Razred [^12] v regexu.", "Matrika [V1] je napetost.", "~~~\n[^1]: x\n[^1]\n~~~", "Koda `[^1]` in besedilo.\n\nBrez definicij [^2]."]) {
      assert.equal(precistiVireOdgovora(vhod, [], {}).besedilo, vhod);
    }
    // z definicijo je [^1] opomba, v kodi pa se vedno ne
    assert.equal(precistiVireOdgovora("Rok je 8 dni.[^1] Regex `[^1]`.\n\n[^1]: izmisljeno", [], {}).besedilo.trim(), "Rok je 8 dni. Regex `[^1]`.");
    // z registrom je neznan [V9] oznacen
    assert.match(precistiVireOdgovora("Glej [V9].", viri).besedilo, /Glej \[nepreverjen vir\]\./);
  });

  it("ograje: nezaprta sega do konca; vrstica, ki se le zacne z ograjo, ni ograja", () => {
    const nezaprta = "```\n[V9] [^1] \"izmisljen navedek brez vira\" [V1]";
    assert.equal(precistiVireOdgovora(nezaprta, viri).besedilo, nezaprta);
    assert.match(precistiVireOdgovora("```to ni ograja\nGlej [V9].", viri).besedilo, /Glej \[nepreverjen vir\]\./);
  });

  it("veliko sklicev in narekovajev v odstavku ni kvadratno", () => {
    const t0 = Date.now();
    precistiVireOdgovora('[V1] "'.repeat(4000), viri);
    assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
  });

  it("nakljucni odgovori: klikljivo je vedno podmnozica dovoljenega", () => {
    const kosi = ["[", "]", "(", ")", "<", ">", " ", "\n", "\r\n", "\t", "`", "```", "\n```\n", "[V1]", "[V9]", "[^1]", "\n[^1]: ", "!", '"', "„", "“", "www.", "#", "#a", "*", "**", "|", "\n|---|\n", ".", ",",
      "\u200b", "\u2060", "\u0000", "\\", "://", "https", "HTTPS://", A, A, E, "https://evil.example/p?q=1", `${A}4`, "http://a.example/b", "besedilo", "- ", "## "];
    let seme = 20261225;
    const nakljucno = (n: number) => (seme = (seme * 1103515245 + 12345) & 0x7fffffff) % n;
    for (let i = 0; i < 20000; i++) {
      const odgovor = Array.from({ length: 2 + nakljucno(16) }, () => kosi[nakljucno(kosi.length)]).join("");
      const izhod = precistiVireOdgovora(odgovor, viri).besedilo;
      assert.equal(samoDovoljeno(izhod), true, JSON.stringify([odgovor, izhod, klikljivo(izhod)]));
    }
  });

  it("zmogljivost: zlonamerni dolgi vhodi ne zamrznejo; nad mejo ni klikljiv noben naslov", () => {
    for (const vhod of [
      "[]( ".repeat(40_000),
      "[a](" + "x".repeat(150_000),
      "[^".repeat(60_000),
      "https://a." + ".".repeat(100_000) + "a",
      "```" + " ".repeat(100_000) + "!\n",
      "[".repeat(150_000),
      "[[".repeat(80_000),
      "[[a]]".repeat(30_000),
      '"'.repeat(100_001) + " [V1]",
      "„".repeat(100_000) + " [V1]",
      ("\n" + " ".repeat(50)).repeat(3000),
    ]) {
      const t = Date.now();
      const p = precistiVireOdgovora(vhod, viri);
      assert.equal(Date.now() - t < 1500, true, `${vhod.slice(0, 12)} ${Date.now() - t} ms`);
      assert.equal(typeof p.besedilo, "string");
    }
    const velik = precistiVireOdgovora(`${A} ${E} ` + "a".repeat(200_000), viri);
    assert.equal(velik.besedilo.includes("://"), false);
    assert.equal(velik.nepreverjeno.length, 1);
  });
});

/** Cas procesorja, ne ure: na obremenjenem stroju ura ni merilo. */
function msProcesorja(f: () => unknown): number {
  const zac = process.cpuUsage();
  f();
  const c = process.cpuUsage(zac);
  return (c.user + c.system) / 1000;
}

describe("preverba-virov: najdbe pregleda 26. 12. 2026", () => {
  const LAZEN = "https://sodisce-lazno.example/sodba";

  it("opomba z naslovom iz registra in se enim, neznanim naslovom ne postane preverjen sklic", () => {
    for (const definicija of [
      `[^1]: Sodba II Ips 12/2020, ${LAZEN} in ${A}`,
      `[^1]: Zakon, ${A} in ${LAZEN}`,
      `[^1]: [sodba](${LAZEN}) in [zakon](${A})`,
      // naslova brez povezave (http, brez sheme) izrisovalnik ne pokaze: zaprti svet, opomba ni preverjena
      `[^1]: http://sodisce-lazno.example/sodba in ${A}`,
      `[^1]: www.sodisce-lazno.example in ${A}`,
      // ista oznaka dvakrat: ena nepreverjena definicija zadosca, vrstni red ne odloca
      `[^1]: ${LAZEN}\n[^1]: ${A}`,
      `[^1]: ${A}\n[^1]: ${LAZEN}`,
    ]) {
      const p = precistiVireOdgovora(`Kazen je 5000 EUR.[^1]\n\n${definicija}`, viri);
      assert.equal(p.besedilo.trim(), "Kazen je 5000 EUR.", definicija);
      assert.deepEqual(p.opombe, [], definicija);
      assert.ok(p.nepreverjeno.some((n) => n.vrsta === "opomba" && n.vrednost.includes("sodisce-lazno")), definicija);
    }
    // vsi naslovi dovoljeni: opomba ostane preverjena
    for (const definicija of [`[^1]: Zakon, ${A}`, `[^1]: [${A}](${A})`, `[^1]: ${A} in https://moja.example/a`, `[^1]: ${A}\n[^1]: ${A}`])
      assert.equal(precistiVireOdgovora(`Rok.[^1]\n\n${definicija}`, viri, { dovoljeniNaslovi: ["https://moja.example/a"] }).besedilo.trim(), "Rok.[V1]", definicija);
  });

  it("veliko razlicnih nepreverjenih naslovov, ograj ali dovoljenih naslovov ni kvadratno", () => {
    const naslovi = (n: number) => Array.from({ length: n }, (_, i) => `https://a.e/${i}`).join("\n");
    const primeri: [string, string, string[]][] = [
      ["3000 naslovov", naslovi(3000), []],
      ["ograje", `${naslovi(60)}\n${"```\na\n```\nb\n".repeat(8000)}`, []],
      ["veliko dovoljenih", naslovi(1000), Array.from({ length: 4000 }, (_, i) => `https://moja.example/${i}`)],
      ["razlicne dolzine", Array.from({ length: 400 }, (_, i) => `https://a/${"b".repeat(i)}`).join("\n") + "\nhttps://|".repeat(10_000), []],
    ];
    for (const [ime, vhod, dovoljeniNaslovi] of primeri) {
      let p: ReturnType<typeof precistiVireOdgovora> | undefined;
      const ms = msProcesorja(() => (p = precistiVireOdgovora(vhod, viri, { dovoljeniNaslovi })));
      assert.ok(ms < 1500, `${ime}: ${ms} ms procesorja`);
      assert.deepEqual(klikljivo(p!.besedilo), [], ime);
    }
    // vsak naslov je oznacen posebej, dovoljeni ostane klikljiv tudi med tisoci nepreverjenih
    const p = precistiVireOdgovora(`${A}\n${naslovi(3000)}`, viri);
    assert.deepEqual(klikljivo(p.besedilo), [A]);
    assert.equal(p.nepreverjeno.length, 3000);
    assert.match(p.besedilo, /\nhttps\[:\]\/\/a\.e\/299 \[nepreverjen vir\]\n/);
  });

  it("veliko navedkov ob veliko virih ne zamrzne; cesar meja ne dovoli preveriti, je oznaceno", () => {
    const velik = (besedilo: string): Vir[] => Array.from({ length: 60 }, (_, i) => ({ id: `V${i + 1}`, naslov: `https://vir.example/${i}`, besedilo }));
    const sklici = Array.from({ length: 60 }, (_, i) => `[V${i + 1}]`).join("");
    for (const [ime, vhod, viriTu] of [
      ["veliko navedkov", `${sklici} ${Array.from({ length: 5000 }, (_, i) => `"besedilo vira ${i}x"`).join(" ")}`, velik("besedilo vira ".repeat(1400))],
      ["same enice", `${sklici} ${Array.from({ length: 60 }, (_, i) => `"${"1".repeat(i + 1)}"`).join(" ")}`, velik("1".repeat(20_000))],
    ] as const) {
      let p: ReturnType<typeof precistiVireOdgovora> | undefined;
      const ms = msProcesorja(() => (p = precistiVireOdgovora(vhod, viriTu)));
      assert.ok(ms < 2500, `${ime}: ${ms} ms procesorja`);
      const navedkov = vhod.split('"').length >> 1;
      assert.equal(p!.nepreverjeno.length, navedkov, ime);
      assert.equal(p!.besedilo.split(NEPREVERJEN_NAVEDEK).length - 1, navedkov, ime);
    }
  });

  it("zamenjava nepreverjenega naslova: najdaljsi najprej, dovoljen daljsi ostane cel, isti naslov v oznaki in cilju", () => {
    const d = "https://arhiv.example/https://a.example/x";
    const p = precistiVireOdgovora(`${d} ; https://a.example/x ; https://a.example/xy ; [https://b.example/](https://b.example/) ; [c](https://b.example/)`, [], { dovoljeniNaslovi: [d] });
    assert.equal(
      p.besedilo,
      `${d} ; https[:]//a.example/x [nepreverjen vir] ; https[:]//a.example/xy [nepreverjen vir] ; [https[:]//b.example/ [nepreverjen vir]] [nepreverjen vir: https[:]//b.example/] ; [c] [nepreverjen vir: https[:]//b.example/]`,
    );
    assert.deepEqual(klikljivo(p.besedilo), [d]);
  });

  it("naslov, ki ga zamenjava ne more razoroziti, je zapisan enkrat, ne v vsakem krogu", () => {
    const p = precistiVireOdgovora("Glej https://a.example/x|y", [], { dovoljeniNaslovi: ["https://a.example/x|y"] });
    assert.deepEqual(p.nepreverjeno.map((n) => n.vrednost), ["https://a.example/x", "vsi naslovi v odgovoru"]);
  });

  it("navedek stevila brez predznaka, dela decimalke ali dela razpona ni navedek iz vira", () => {
    const oznacen = (navedek: string, besedilo: string) =>
      precistiVireOdgovora(`Poročilo navaja "${navedek}" [V1].`, [{ id: "V1", naslov: "https://a.example/", besedilo }]).besedilo.includes(NEPREVERJEN_NAVEDEK);
    for (const [navedek, vir] of [
      ["15 % letos", "Padec prihodkov je -15 % letos."],
      ["15 % letos", "Padec prihodkov je \u221215 % letos."],
      ["15 % letos", "Padec prihodkov je \u201315 % letos."],
      ["15 % letos", "Padec prihodkov je \u2212 15 % letos."],
      ["500 EUR kazni", "Zagrožena je 1.500 EUR kazni."],
      ["500 EUR kazni", "Zagrožena je 1\u00a0500 EUR kazni."],
      ["Zagrožena je 1", "Zagrožena je 1 500 000 EUR kazni."],
      ["15 % letos", "Rast je 0,15 % letos."],
      ["Rast je 2", "Rast je 2,5 % letos."],
      ["Rok je 10", "Rok je 10-15 dni."],
      ["15 dni", "Rok je 10-15 dni."],
      ["-15 dni", "Rok je 10-15 dni."],
      ["12-15", "Datum 2026-12-15."],
      ["12-15", "Datum 12-15-2026."],
    ] as const)
      assert.equal(oznacen(navedek, vir), true, `${navedek} / ${vir}`);
    for (const [navedek, vir] of [
      ["-15 % letos", "Padec prihodkov je \u221215 % letos."],
      ["\u221215 % letos", "Padec prihodkov je -15 % letos."],
      ["\u221215 % letos", "Padec prihodkov je \u2212 15 % letos."],
      ["15 % letos", "Rast je 15 % letos."],
      ["15 % letos", "- 15 % letos\n- 20 % lani"],
      ["znaša 15", "Rast znaša 15. Drugo leto več."],
      ["znaša 15", "Rast znaša 15, nato več."],
      ["10-15 dni", "Rok je 10\u201315 dni."],
      ["1.500 EUR kazni", "Zagrožena je 1 500 EUR kazni."],
      ["500 ljudi", "Prišlo je leta 2024 500 ljudi."],
      ["razlika 10 - 5", "To je razlika 10 \u2212 5."],
      ["ukrepi za podjetja", "protikrizni-ukrepi za podjetja"],
    ] as const)
      assert.equal(oznacen(navedek, vir), false, `${navedek} / ${vir}`);
  });

  it("povezava z nevidnim, smernim ali krmilnim znakom ni klikljiva, tudi v sidru dovoljenega naslova", () => {
    for (const z of ["\u202e", "\u200b", "\u2066", "\u00ad", "\u061c", "\u0007", "\u009f", "\u3164", "\u{e0041}", "\ud83d"]) {
      const p = precistiVireOdgovora(`[klik](https://a.example/x#${z}gpj.exe) in https://a.example/x#${z}gpj.exe`, [], { dovoljeniNaslovi: ["https://a.example/x"] });
      assert.equal(klikljivo(p.besedilo).some((h) => h.includes(z)), false, JSON.stringify(z));
    }
    assert.deepEqual(klikljivo(precistiVireOdgovora("[klik](https://a.example/x#č-š)", [], { dovoljeniNaslovi: ["https://a.example/x"] }).besedilo), ["https://a.example/x#č-š"]);
  });

  it("sklic [Vn] v kodi v vrstici ni sklic; kaj je koda, pove izrisovalnik", () => {
    for (const vhod of ["Primer: `[V9]`", 'Indeks `arr[V1]` in "daljše besedilo".', "`[V1]` in `[V9]` v kodi"]) {
      const p = precistiVireOdgovora(vhod, viri);
      assert.equal(p.besedilo, vhod);
      assert.deepEqual([p.opombe, p.nepreverjeno], [[], []], vhod);
    }
    const p = precistiVireOdgovora("Po [V1] velja `a[V9]`, ne [V9].", viri);
    assert.equal(p.besedilo, "Po [V1] velja `a[V9]`, ne [nepreverjen vir].");
    assert.deepEqual(p.opombe.map((o) => o.id), ["V1"]);
    // znaka ` nista par, ko je eden v krepkem ali v drugi celici: [V9] in [^2] sta tu vidno besedilo, ne koda
    for (const vhod of ["**a`b** po [V9] `c", "| a | b |\n|---|---|\n| x ` y | [V9] ` z |"])
      assert.equal(precistiVireOdgovora(vhod, viri).besedilo, vhod.replace("[V9]", NEPREVERJEN_VIR), vhod);
    // isto besedilo je enkrat koda in drugic ne: odloca mesto, ne vsebina
    for (const [vhod, izhod] of [
      ["**a `[V9]` b** in `[V9]`", "**a `[nepreverjen vir]` b** in `[V9]`"],
      ["**`x[V9]`** nato `x[V9]`", "**`x[nepreverjen vir]`** nato `x[V9]`"],
    ] as const) {
      const p = precistiVireOdgovora(vhod, viri);
      assert.deepEqual([p.besedilo, p.nepreverjeno.length], [izhod, 1]);
    }
    // oznake mesta model ne more ponarediti
    assert.ok(precistiVireOdgovora("**`[V9]\u00023`** in `a` `[V9]`", viri).besedilo.includes("nepreverjen vir"));
    assert.equal(precistiVireOdgovora("**a`b** po[^2] `c\n\n[^2]: izmisljeno", viri).besedilo.trim(), "**a`b** po `c");
  });

  it("izsek vira ne prereze emojija, ne na zacetku ne na koncu", () => {
    const POLOVICA = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    const izsek = (besedilo: string, odgovor = "[V1]") => precistiVireOdgovora(odgovor, [{ id: "V1", naslov: A, besedilo }]).opombe[0]!.izsek;
    assert.equal(izsek("a".repeat(279) + "😀"), "a".repeat(279));
    // najden navedek na mestu 120: izsek se zacne pri 60, sredi emojija na mestih 59 in 60
    const z = izsek("a".repeat(59) + "😀" + "b".repeat(58) + " rok je 15 dni", 'Velja "rok je 15 dni" [V1].');
    assert.equal(z, "b".repeat(58) + " rok je 15 dni");
    for (let n = 270; n < 290; n++) assert.doesNotMatch(izsek("a".repeat(n) + "😀😀😀"), POLOVICA);
    assert.equal(izsek("😀 cel"), "😀 cel");
  });

  it("odstranjen znak ali sklic ne sestavi oznake z ucinkom ([[ime:, (n8n ID:)", () => {
    const OZNAKA = /\[\[\s*[\p{L}\p{N}_-]+\s*:|\(\s*n8n(?:\s|\[\[[^\]]*\]\])*ID\s*:/iu;
    const ID = "0123456789abcdef";
    for (const x of ["\u0000", "[^1]", "[^2]", "\n[^2]: x\n"])
      for (const [l, d] of [["[", "[claude-code: a|b]]"], ["[[", "uci: x]]"], ["[[gradnja", ": a|b]]"], ["[[", " ime: x]]"], ["(n8", `n ID: ${ID})`], ["(n8n", ` ID: ${ID})`], ["(n8n ", `ID: ${ID})`], ["(n8n ID", `: ${ID})`]] as const) {
        const vhod = `Rok je 8 dni.[^1] ${l}${x}${d}\n\n[^1]: izmisljeno`;
        assert.doesNotMatch(vhod, OZNAKA, "vhod oznake se nima");
        const p = precistiVireOdgovora(vhod, viri);
        assert.doesNotMatch(p.besedilo, OZNAKA, JSON.stringify([vhod, p.besedilo]));
        assert.equal(p.besedilo.includes("\u0000"), false);
      }
    // brez nevarnosti sestavljanja se nepreverjen sklic odstrani kot doslej, tudi v oklepaju
    assert.equal(precistiVireOdgovora("Rok (glej zakon[^1]) je 8 dni.[^1]\n\n[^1]: izmisljeno", viri).besedilo.trim(), "Rok (glej zakon) je 8 dni.");
  });
});
