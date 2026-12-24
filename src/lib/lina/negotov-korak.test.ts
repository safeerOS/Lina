import assert from "node:assert/strict";
import { it } from "node:test";
import { branjePreveri, ciljiKlica } from "./negotov-korak.ts";

const p = (ime: string, a: object, bIme: string, b: object, izid = "ok") => branjePreveri({ ime, cilji: ciljiKlica(a) }, { ime: bIme, argumenti: b }, izid);

it("branje preveri korak: ista pot, njena mapa, isti cilj ali okno, izid, ki korak navede", () => {
  const pisi = { pot: "/dom/a/b.txt", vsebina: "x", namen: "zapisem" };
  assert.ok(p("zapisi_datoteko", pisi, "preberi_datoteko", { pot: "/dom/a/b.txt" }));
  assert.ok(p("zapisi_datoteko", pisi, "seznam_mape", { pot: "/dom/a/" }));
  assert.ok(p("zapisi_datoteko", pisi, "seznam_mape", { pot: "/dom" }, "a/b.txt 12 B"), "visja mapa samo, ce izpis datoteko navede");
  assert.ok(p("ustvari_mapo", { pot: "/dom/a" }, "seznam_mape", { pot: "/dom/a/c" }));
  assert.ok(p("kernel_ukaz", { ukaz: ["mv", "/dom/x", "/dom/y"] }, "kernel_ukaz", { ukaz: ["ls", "-l", "/dom/y"] }));
  assert.ok(p("poslji", { prejemnik: "Ana Novák", besedilo: "Pridem ob osmih." }, "poslana", { komu: "ana novak" }));
  assert.ok(p("poslji", { prejemnik: "Ana", besedilo: "Pridem ob osmih zvečer." }, "poslana", {}, "12.30 Ana: Pridem ob osmih zvečer."));
  assert.ok(p("dejanje_v_oknu_racunalnika", { id: "7", ime: "Pošlji" }, "drevo_okna_racunalnika", { namen: "pogledam" }));
});
it("nepovezano branje, vmesno porocilo, svetovalec in iskanje po starem izpisu koraka ne preverijo", () => {
  const poslji = { prejemnik: "Ana", besedilo: "Pridem ob osmih." };
  assert.ok(!p("poslji", poslji, "seznam_mape", { pot: "/dom/Prejeto" }, "slika-001.jpg, slika-002.jpg"));
  assert.ok(!p("poslji", {}, "seznam_mape", {}, "slika-001.jpg"));
  assert.ok(!p("poslji", { prejemnik: "Marko" }, "koledar", {}, "Marko ima rojstni dan"), "eno kratko ime je lahko nakljucje");
  assert.ok(!p("poslji", poslji, "isci", { iskanje: "banana" }), "ime sredi druge besede ni isti cilj");
  assert.ok(!p("kernel_ukaz", { ukaz: ["python3", "--max-depth=1", "/dom/a.py"] }, "kernel_ukaz", { ukaz: ["python3", "--max-depth=1", "/dom/b.py"] }), "program in zastavice niso cilj");
  assert.ok(!p("zapisi_datoteko", { pot: "/dom/a/b.txt" }, "seznam_mape", { pot: "/dom" }, "drugo.txt"));
  assert.ok(!p("zapisi_datoteko", { pot: "/dom/a/b.txt" }, "preberi_datoteko", { pot: "/dom/a/b.txt.bak" }));
  for (const ime of ["porocaj_vmesno", "vprasaj_svetovalca", "poisci_orodja", "isci_v_izpisu", "poglej_v_kontekst"]) assert.ok(!p("poslji", poslji, ime, poslji, "Ana: Pridem ob osmih."), ime);
  assert.ok(!p("poslji", { ...poslji, namen: "pozdravim babico" }, "koledar", { namen: "pozdravim babico" }), "namen ni cilj");
});
