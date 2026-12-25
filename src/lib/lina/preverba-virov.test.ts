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
