/** B (pregled 0.2.64, 22. 12. 2026): skrivnosti v besedilu z zaslona se zakrijejo na enem mestu. Vse vrednosti so izmisljene. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { zakrijZaPosiljanje } from "./varovala-agentov.ts";
import { imaZakrito, poenoti, zaIzpis, zakrijOdgovor, zakrijVozlisca, zakrijZaslon } from "./zakrivanje-zaslona.server.ts";

const z = (s: string) => zakrijZaslon(s).besedilo;

describe("zakrijZaslon", () => {
  for (const [v, pricakovano] of [
    // iz pregleda (najdba 2 in POPR2)
    ["Geslo za WiFi: Tr0ub4dor&3xQ", "Geslo za WiFi: [zakrito]"],
    ["Password: hunter2!Zq9", null], ["password: hunter2!Zq9", null],
    ["PIN: 4821", "PIN: [zakrito]"], ["Koda: 991827", "Koda: [zakrito]"],
    ["Kartica 4111 1111 1111 1111", "Kartica [KARTICA]"], ["IBAN SI56 1910 0000 0123 438", "IBAN [IBAN]"],
    // besede med oznako in vrednostjo, geslo iz vec besed, angleski in nemski napisi
    ["Geslo: kolibri", null], ["Geslo za goste: zeleni konj teče", "Geslo za goste: [zakrito]"], ["Wi-Fi password for guests: blue-42", "Wi-Fi password for guests: [zakrito]"],
    ["Vaše geslo je Kolibri7", null], ["Passwort: Sommer24", "Passwort: [zakrito]"], ["PUK kartice SIM = 12345678", "PUK kartice SIM = [zakrito]"], ["CVV: 123", "CVV: [zakrito]"],
    ["Access token: 7f3a9c2e", "Access token: [zakrito]"], ["Žeton: ab12-cd34", "Žeton: [zakrito]"], ["Authorization: Bearer abcdef0123456789abcdef", null],
    ["Obnovitveni ključ: ABCD-1234-EFGH", "Obnovitveni ključ: [zakrito]"], ["Product key: AAAAA-BBBBB", "Product key: [zakrito]"],
    // enkratne kode
    ["Vaša koda za prijavo je 991 827", "Vaša koda za prijavo je [zakrito]"], ["Your verification code is 482911.", "Your verification code is [zakrito]."], ["482911 je vaša koda za prijavo", "[zakrito] je vaša koda za prijavo"], ["Tvoja koda: 482911", "Tvoja koda: [zakrito]"], ["Pozdravljeni. Koda: 482911", "Pozdravljeni. Koda: [zakrito]"], ["Varnostna koda: G-482911", "Varnostna koda: [zakrito]"],
    // pregled 22. 12. 2026 (obrazec 2): druge oznake; »kljuc«, »tajno« in »secret« samo tik pred »:« ali »=«
    ["tajno: Marija123!", "tajno: [zakrito]"], ["Tajno = kolibri", "Tajno = [zakrito]"], ["My secret is x1", "My secret is [zakrito]"], ["Client secret: kolibri", "Client secret: [zakrito]"], ["wifi key: x1y2", "wifi key: [zakrito]"], ["Wi-Fi key for guests: modra-42", "Wi-Fi key for guests: [zakrito]"],
    ["Parola: hunter2", "Parola: [zakrito]"], ["Parola za goste: kolibri", "Parola za goste: [zakrito]"], ["Kennwort: hunter2", "Kennwort: [zakrito]"], ["Пароль: hunter2", "Пароль: [zakrito]"], ["Ключ: abc123", "Ключ: [zakrito]"], ["Ključ: abc123", "Ključ: [zakrito]"], ["Omrežni ključ = zelenikonj", "Omrežni ključ = [zakrito]"], ["Ključ:\nabc123", "Ključ:\n[zakrito]"],
    // beseda, ki je samo videti latinska: primerja se poenoteno, izpise pa taka, kot je (cirilicni »е«, »Р« in »І«, grski PIN)
    ["G\u0435slo: abc123xyz", "G\u0435slo: [zakrito]"], ["\u0420\u0406N: 4821", "\u0420\u0406N: [zakrito]"], ["\u03a1\u0399\u039d: 4821", "\u03a1\u0399\u039d: [zakrito]"], ["Моја p\u0430ssword: kolibri", "Моја p\u0430ssword: [zakrito]"],
    // oznaka in vrednost v vec vrsticah
    ["Uporabnik\nana\nGeslo\nhunter2!\nKonec", "Uporabnik\nana\nGeslo\n[zakrito]\nKonec"],
  ] as [string, string | null][]) it(`zakrije: ${v.split("\n").join(" / ")}`, () => {
    const b = z(v);
    if (pricakovano) assert.equal(b, pricakovano);
    assert.ok(imaZakrito(b) && !/hunter2|kolibri(?!$)|Kolibri7|4821|991|abc123|Marija|zelenikonj|modra|x1/.test(b), b);
    assert.equal(z(b), b, "drugo zakrivanje nicesar ne spremeni");
    assert.equal(zakrijZaPosiljanje(b).besedilo, b, "most do telefona (zaslon-telefon.server.ts) vprasanje z oznako pusti dovoljivo");
  });
  for (const v of ["Koda izdelka: 8812", "Poštna koda: 1000 Ljubljana", "Naslov: Vrtna 7, poštna koda: 1000", "QR koda: 12345", "Promo code: 2026", "Pozabljeno geslo?", "Geslo mora imeti vsaj 8 znakov", "Spremeni geslo", "Rok plačila: 12. 1. 2027", "Znesek: 1.284,35 EUR", "Telefon: 040 000 000", "ana@primer.si", "Napaka 404", "Št. računa: 2026-118", "Koda napake: NS_ERROR_OFFLINE", "Ključne besede: zelenjava, sadje", "Passenger name: Ana 2", "Tajnica: Ana Novak 1", "Secretary: Ana Novak 1", "Ključavnica: 3 točke", "Ključi: 2 kosa", "Priključek: 230 V", "Zaključek: 12. 1. 2027", "Ključ je pod predpražnikom v 2. nadstropju", "Tajno glasovanje bo 12. 1. 2027",
    "Secret Garden 2", "Kompas: sever 12", "Ключевые слова: сад 12", "Название: Мост 12", "Μήκος: 12 cm", "Špinača: 2 kg", "Koda", "½ … a b"]) it(`pusti: ${v}`, () => assert.deepEqual(zakrijZaslon(v), { besedilo: v, zakrito: false }));
  it("za kratkim geslom besedilo ostane, geslo samo ne", () => assert.equal(z("Geslo: hunter2! velja do petka. Zajtrk je ob 8."), z("Geslo: hunter2!") + " velja do petka. Zajtrk je ob 8."));
  it("nevidni znaki in polnosirinske crke ne skrijejo oznake", () => { for (const v of ["Ge​slo za dom: hunter2!", "ＰＩＮ： 4821"]) assert.ok(!/hunter2|4821/.test(z(v)), z(v)); });
  it("poenotenje: enako dolgo, samo besede, ki so v celoti videti latinske", () => {
    const vse = "\u0430\u0435\u043e\u0440\u0441\u0443\u0445\u0456\u0458\u0455\u0501\u04bb\u04cf\u043a\u0410\u0412\u0415\u041a\u041c\u041d\u041e\u0420\u0421\u0422\u0423\u0425\u0406\u0408\u0405\u04c0\u03b1\u03bf\u03b9\u03bd\u03ba\u03c1\u03c5\u0391\u0392\u0395\u0396\u0397\u0399\u039a\u039c\u039d\u039f\u03a1\u03a4\u03a5\u03a7";
    assert.equal(poenoti(vse), "aeopcyxijsdhlkABEKMHOPCTYXIJSIaoivkpuABEZHIKMNOPTYX");
    for (const x of ["Пароль и ключ", "Κωδικός", "Geslo, ključ 12 😀", ""]) assert.equal(poenoti(x), x);
    assert.equal(poenoti("😀 G\u0435slo in Пароль"), "😀 Geslo in Пароль");
  });
  it("dolgo besedilo brez skrivnosti ni pocasno", () => {
    const t = performance.now();
    for (let i = 0; i < 300; i++) zakrijZaslon(`Odstavek ${i}: ${"geslo koda beseda ".repeat(20)}`);
    assert.ok(performance.now() - t < 1500, `${performance.now() - t} ms`);
  });
});

describe("zakrijVozlisca", () => {
  it("vse vloge enako: napis, celica, alineja, naslov, povezava, meni; odtis loci dve razlicni skrivnosti", () => {
    for (const vloga of ["label", "table cell", "list item", "heading", "link", "static", "menu item", "push button", "paragraph"]) {
      const [a, b, c] = zakrijVozlisca([{ id: "1", vloga, ime: "Geslo za WiFi: Tr0ub4dor&3xQ" }, { id: "1", vloga, ime: "Geslo za WiFi: drugo&3xQ" }, { id: "1", vloga, ime: "Shrani" }]);
      assert.equal(a!.ime, "Geslo za WiFi: [zakrito]", vloga);
      assert.equal(b!.ime, a!.ime);
      assert.notEqual(b!.zakrito, a!.zakrito, "sprememba zakritega dela se vidi");
      assert.deepEqual(c, { id: "1", vloga, ime: "Shrani" });
    }
  });
  it("vrednost v sosednjem elementu (oznaka »Geslo:« in napis, celica ali polje ob njej)", () => {
    const v = zakrijVozlisca([{ vloga: "label", ime: "Geslo:" }, { vloga: "label", ime: "kolibri" }, { vloga: "row header", ime: "PIN" }, { vloga: "table cell", ime: "4821" }, { vloga: "label", ime: "Geslo za goste" }, { vloga: "text", ime: "", besedilo: "hunter2!", stanje: ["urejljivo"], znakov: 8, konec: "hunter2!" },
      { vloga: "label", ime: "Geslo" }, { vloga: "push button", ime: "Pokaži", dejanja: ["click"] }, { vloga: "label", ime: "Koda 7" }, { vloga: "label", ime: "Geslo" }, { vloga: "label", ime: "Vsaj osem znakov, od tega ena številka in en poseben znak, največ pa 64" }]);
    assert.deepEqual(v.map((e) => [e.ime, e.besedilo]), [["Geslo:", undefined], ["[zakrito]", undefined], ["PIN", undefined], ["[zakrito]", undefined], ["Geslo za goste", undefined], ["", "[zakrito]"], ["Geslo", undefined], ["Pokaži", undefined], ["Koda 7", undefined], ["Geslo", undefined], ["Vsaj osem znakov, od tega ena številka in en poseben znak, največ pa 64", undefined]]);
    assert.equal("konec" in v[5]!, false);
  });
  it("polje, ki se imenuje kot skrivnost, vsebine ne pokaze; »Kljuc« brez dvopicja ni oznaka za sosednji element", () => {
    const polje = (ime: string) => ({ vloga: "text", ime, besedilo: "kolibri", konec: "kolibri", znakov: 7, stanje: ["urejljivo"] }), napis = (ime: string) => ({ vloga: "label", ime });
    for (const ime of ["Parola", "Kennwort", "Пароль", "WiFi key", "Client secret", "Ključ", "Omrežni ključ:", "G\u0435slo"]) {
      const [e] = zakrijVozlisca([polje(ime)]);
      assert.deepEqual([e!.ime, e!.besedilo, "konec" in e!, typeof e!.zakrito], [ime, "[zakrito]", false, "string"], ime);
    }
    for (const ime of ["Ime", "Ključne besede", "Koda izdelka", "Tajnica", "Ključ do uspeha"]) assert.deepEqual(zakrijVozlisca([polje(ime)]), [polje(ime)], ime);
    assert.deepEqual(zakrijVozlisca([napis("Ključ:"), napis("kolibri"), napis("G\u0435slo"), napis("kolibri"), napis("Ključ"), napis("kolibri")]).map((e) => e.ime), ["Ključ:", "[zakrito]", "G\u0435slo", "[zakrito]", "Ključ", "kolibri"]);
  });
  it("rob dela ne razreze skrivnosti in ne loci vrednosti od oznake; okolica pomocnika ne gre naprej", () => {
    const pred = "beseda ".repeat(30), geslo = "Geslo za WiFi: Tr0ub4dor&3xQ", po = " konec".repeat(40), celo = pred + geslo + po;
    const i = pred.length;
    for (let rob = i - 3; rob <= i + geslo.length + 2; rob++) {
      const zac = zakrijVozlisca([{ vloga: "paragraph", ime: "", besedilo: celo.slice(0, rob + 200), besediloIzrez: [0, rob, 0, celo.length] }])[0]!;
      const nad = zakrijVozlisca([{ vloga: "paragraph", ime: "", besedilo: celo.slice(Math.max(0, rob - 200)), besediloIzrez: [Math.min(200, rob), celo.length - Math.max(0, rob - 200), rob, celo.length] }])[0]!;
      for (const e of [zac, nad]) {
        assert.ok(!/Tr0ub|b4dor|&3xQ|dor|3xQ/.test(String(e.besedilo)), `rob ${rob - i}: ${String(e.besedilo).slice(-60)} | ${String(e.besedilo).slice(0, 60)}`);
        assert.ok(!("besediloIzrez" in e));
      }
      const d = zac.besediloDel as { od: number; do: number; vseh: number };
      assert.ok(d.do <= rob && d.do > rob - 40 && d.vseh === celo.length, "del pove, do kod je prikazan, da ga je mogoce nadaljevati");
    }
  });
  it("branje po delih katere koli dolzine: nobene skrivnosti, oznake cele, od navadnega besedila ne manjka nic", () => {
    const celo = "Prvi odstavek pred kartico 4111 1111 1111 1111 in za njo. Geslo za WiFi: Tr0ub4dor&3xQ velja do petka. Tretji stavek za koncem.", ROB = 200;
    for (let kos = 5; kos <= 60; kos++) {
      const deli: string[] = [];
      for (let od = 0, n = 0; od < celo.length; n++) {
        assert.ok(n < 200, `kos ${kos}: branje ne napreduje`);
        const a = Math.max(0, od - ROB), e = zakrijVozlisca([{ vloga: "paragraph", ime: "", besedilo: celo.slice(a, od + kos + ROB), besediloIzrez: [od - a, Math.min(celo.length, od + kos) - a, od, celo.length] }])[0]!;
        const d = e.besediloDel as { od: number; do: number };
        deli.push(e.besedilo as string);
        // cel kos je lahko znotraj skrivnosti: naprej za en kos
        od = d.do > od ? d.do : od + kos;
      }
      for (const x of deli) {
        assert.doesNotMatch(x, /4111|1111|ub4dor|&3xQ/, `kos ${kos}: ${x}`);
        assert.doesNotMatch(x.replace(/\[(?:zakrito|KARTICA)\]/g, ""), /[[\]]/, `kos ${kos}: ${x}`);
      }
      const vse = deli.join("");
      for (const b of ["Prvi odstavek pred kartico", "in za njo.", "Geslo za WiFi:", "velja do petka.", "Tretji stavek za koncem."]) assert.ok(vse.includes(b), `kos ${kos} brez »${b}«: ${deli.join("|")}`);
    }
  });
  it("zasebni kljuc, daljsi od dela: tudi sredina brez glave je zakrita", () => {
    const vrstica = (i: number) => createHash("sha512").update(String(i)).digest("base64").slice(0, 64);
    const kljuc = `-----BEGIN PRIVATE KEY-----\n${Array.from({ length: 26 }, (_, i) => vrstica(i)).join("\n")}\n-----END PRIVATE KEY-----`;
    for (const celo of [`Zapiski:\n${kljuc}\nkonec`, `Zapiski: ${kljuc.replace(/\n/g, " ")} konec`, `Zapiski: ${Array.from({ length: 26 }, (_, i) => vrstica(i)).join("")} konec`]) for (let od = 0; od < celo.length; od += 400) {
      const a = Math.max(0, od - 200), e = zakrijVozlisca([{ vloga: "text", ime: "", besedilo: celo.slice(a, od + 600), besediloIzrez: [od - a, Math.min(celo.length, od + 400) - a, od, celo.length] }])[0]!;
      assert.doesNotMatch(e.besedilo as string, /[A-Za-z0-9+/]{40}/, `od ${od}: ${e.besedilo as string}`);
    }
    assert.equal(zakrijZaslon("Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft in dolga pot /home/ana/Dokumenti/projekti/2026/ponudbe/streha/kopija/racun.pdf").zakrito, false);
  });
  it("vrednost ob oznaki: zakrito je tudi podvojeno besedilo elementa in geslo iz vec besed; daljse pojasnilo ostane", () => {
    const pojasnilo = "Geslo ti je dal skrbnik omrežja; če ga nimaš, ga pokliči na interno številko.";
    const v = zakrijVozlisca([{ vloga: "label", ime: "PIN" }, { vloga: "label", ime: "4821", besedilo: "4821" }, { vloga: "label", ime: "Geslo" }, { vloga: "label", ime: "zeleni konj teče" }, { vloga: "label", ime: "Geslo" }, { vloga: "label", ime: pojasnilo }]);
    assert.deepEqual(v.map((e) => [e.ime, e.besedilo]), [["PIN", undefined], ["[zakrito]", undefined], ["Geslo", undefined], ["[zakrito]", undefined], ["Geslo", undefined], [pojasnilo, undefined]]);
  });
  it("izpis v eni vrstici: odrezano ima oznako, celo je ne potrebuje", () => {
    assert.deepEqual([zaIzpis("abcdefghij", 5), zaIzpis("abcde", 5), zaIzpis("Geslo:\n hunter2!x", 50)], ["abcd…", "abcde", "Geslo: [zakrito]"]);
  });
  it("konec polja: zadnjih 60 znakov, geslo na robu zakrito", () => {
    const [e] = zakrijVozlisca([{ vloga: "text", ime: "Zapiski", besedilo: "a", znakov: 5000, konec: `${"x ".repeat(80)}Geslo: hunter2!${" y".repeat(28)}`, stanje: ["urejljivo"], vsebina: "odtis" }]);
    assert.ok(!/hunter|ter2/.test(String(e!.konec)), String(e!.konec));
    assert.equal(e!.vsebina, "odtis");
  });
  it("odgovor pomocnika: seznam, element in odlozisce", () => {
    const h = zakrijOdgovor({ ok: true, vozlisca: [{ vloga: "label", ime: "PIN: 4821" }], seznam: [{ vloga: "label", ime: "PIN: 4821" }], element: { vloga: "label", ime: "PIN: 4821" } }) as Record<string, unknown>;
    assert.ok(!JSON.stringify(h).includes("4821"));
    assert.deepEqual(zakrijOdgovor({ ok: true, besedilo: "PIN: 4821" }), { ok: true, besedilo: "PIN: [zakrito]", zakrito: true });
    assert.deepEqual(zakrijOdgovor({ ok: false, koda: "rok" }), { ok: false, koda: "rok" });
  });
});
