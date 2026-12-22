import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { namenCilja, nedokazano, opombaBrezUcinka } from "./namen-cilja.ts";

const n = (c: string) => {
  const x = namenCilja(c);
  return [x.zunanje ? "Z" : "", x.lokalno ? "L" : "", x.besedilo ? "B" : ""].join("") || "?";
};

describe("namenCilja: kaj mora narocilo pustiti za seboj", () => {
  it("dejanje zunaj racunalnika", () => {
    for (const c of [
      "Pošlji Ani sporočilo, da zamujam", "poslji mail stranki", "Preberi pogodbo in pošlji povzetek Borisu", "Lina, prosim, pokliči servis in se dogovori za termin",
      "Objavi novico na strani", "Prijavi me na tečaj plavanja", "Naroči toner", "Rezerviraj mizo za dva", "Sporoči ekipi, da je sestanek odpovedan", "Ali lahko pošlješ račun Novaku?",
      "Send Ana a message that I am late", "Please book a table for two", "Can you email the report to Boris?", "Read the contract and send a summary to Ana",
      "Poslušaj posnetek ter ga pošlji Ani", "Naj Ana dobi račun: pošlji ji ga", "Želim, da pokličeš Ano", "posl ani da zamujam", "Ko pride račun, ga pošlji računovodji", "Preveri račun and then send it to Ana",
    ]) assert.match(n(c), /Z/, c);
  });
  it("dejanje na racunalniku", () => {
    for (const c of [
      "Nastavi opomnik za jutri ob 9.00", "Vklopi temni način", "Izklopi Wi-Fi", "Izbriši stare posnetke zaslona", "Premakni račune v mapo 2026", "Preimenuj datoteke po datumu", "Namesti posodobitve",
      "Zaženi varnostno kopijo", "Odpri koledar", "Shrani izpis v mapo Dokumenti", "Vpiši sestanek v koledar", "Izpolni obrazec s podatki iz pogodbe", "Natisni zadnji račun", "Prenesi prilogo iz pošte",
      "Opomni me jutri na zdravnika", "Blokiraj to številko", "Delete the old screenshots", "Turn off Wi-Fi", "Rename the files by date", "Set a reminder for 9 am", "Preveri račun in ga shrani", "Poišči mapo, nato jo odpri", "Če je disk poln, izbriši stare posnetke", "Preveri ali kopija deluje in jo zaženi", "Starih slik ne briši ampak premakni v arhiv", "Ali mi lahko nastaviš budilko?", "v torek ob 14.30 mam sestanek s petro daj v koledar", "daj mi jo na seznam", "Povečaj glasnost",
    ]) assert.match(n(c), /L/, c);
  });
  it("vprasanje, branje in iskanje je izpolnjeno z odgovorom", () => {
    for (const c of [
      "Kaj piše v pogodbi?", "Preglej mapo in povej, kaj je v njej", "Povzemi zadnji dopis", "Kdo me je danes klical?", "Koliko smo porabili za gorivo?", "Primerjaj ponudbi in povej, katera je cenejša",
      "Razloži, kako pošljem račun", "Kako naj nastavim opomnik?", "Ali je Ana že poslala račun?", "Preveri, ali je bila pošta poslana", "Poišči stran o potrditvah", "Izračunaj skupno vsoto računov",
      "Zanima me, zakaj se tiskalnik ustavi", "What does the contract say?", "Explain how to send an invoice", "Compare the two offers", "Is the backup running?", "How do I turn off Wi-Fi?",
      "Preberi stran o tem, kdaj se odpre trgovina", "Kateri program zažene varnostno kopijo?", "Povej mi, kaj naj pošljem Ani", "Razloži kako se Wi-Fi izklopi", "Ali Lina sama nastavi opomnik?", "Preglej, kdo objavi novico", "Preberi navodilo, ki pove, kako se program namesti", "Do we have a backup?", "Tell me if the update will run",
    ]) assert.equal(n(c), "B", c);
  });
  it("nejasno: glagol, ki pomeni besedilo ali zapis", () => {
    for (const c of ["Napiši osnutek odgovora Ani", "Pripravi jedilnik za teden", "Naredi seznam petih idej", "Dodaj še dva predloga", "Uredi seznam po abecedi", "Write a poem", "Make a list of five ideas", "Zrihtaj to", "Dopiši konec", "Domisli se imena", "Daj na kratko odgovor stranki", "Če kliče Novak, mu povej, da sem zaseden", "v koledarju ki je odprt vpisi za jutri zobozdravnik", ""]) assert.equal(n(c), "?", c);
  });
  it("zanikano, navedeno in opisano dejanje ni narocilo", () => {
    for (const c of [
      "Povzemi dopis, ničesar ne pošlji", "Preglej račun in ga ne briši", "Povej, kaj pomeni »pošlji Ani račun«", "Prevedi »Pošlji račun Ani« v angleščino", "Prevedi: \"Send the invoice to Ana\"", "Check the folder but do not delete anything", "Preveri datoteke brez da kaj izbrišeš",
    ]) assert.equal(n(c), "B", c);
  });
  it("angleski samostalnik ni ukaz", () => {
    for (const c of ["What are the open issues?", "List the start date and the order of steps", "Summarize the post about the call", "Tell me about the book"]) assert.equal(n(c), "B", c);
  });
  it("stavki neodvisnega pregledovalca: dejanje ni nikoli »besedilo«, vprasanje ni nikoli dejanje", () => {
    const s = JSON.parse(readFileSync(new URL("./namen-cilja-stavki.json", import.meta.url), "utf8")) as { dejanja: string[]; vprasanja: string[] };
    assert.ok(s.dejanja.length > 130 && s.vprasanja.length > 60);
    assert.deepEqual(s.dejanja.filter((c) => n(c) === "B"), []);
    assert.deepEqual(s.vprasanja.filter((c) => /[ZL]/.test(n(c))), []);
  });
  it("prvi del je branje, drugi neznan ukaz: nejasno, ne besedilo", () => {
    for (const c of ["Preberi mail in odgovori", "Poišči Ano in ji napiši", "Povej Ani, da zamujam", "Povej Ani da zamujam", "Tell Ana I am late", "Check the mail and reply", "Bi lahko poslala Ani sporočilo?", "Can you delete files?", "Pogledam v koledar in odpišem sestanek", "Pogledam račun in ga plačam"]) assert.equal(n(c), "?", c);
    for (const c of ["Povej mi, kaj piše", "Tell me what it says", "Prevedi: pošlji račun Ani", "Velja ponudba do petka?", "Ali moram plačati davek", "Povzemi dopis, na kratko, hvala", "Read the contract, briefly"]) assert.equal(n(c), "B", c);
  });
  it("dolgo besedilo ostane hitro", () => {
    const t = performance.now();
    namenCilja(`Povzemi: ${"pošlj ".repeat(20_000)}`);
    namenCilja(`Povzemi: ${"»".repeat(50_000)}`);
    assert.ok(performance.now() - t < 1000);
  });
});

describe("nedokazano: trditev brez orodja z ucinkom", () => {
  const zunanje = { zunanji: true, lokalni: false }, lokalno = { zunanji: false, lokalni: true }, nic = { zunanji: false, lokalni: false };
  it("posiljanje potrebuje zunanje dejanje, delo na racunalniku katero koli dejanje", () => {
    assert.equal(nedokazano("Pošlji Ani račun", nic), true);
    assert.equal(nedokazano("Pošlji Ani račun", lokalno), true);
    assert.equal(nedokazano("Pošlji Ani račun", zunanje), false);
    assert.equal(nedokazano("Premakni račune v mapo", nic), true);
    assert.equal(nedokazano("Premakni račune v mapo", lokalno), false);
    assert.equal(nedokazano("Premakni račune v mapo", zunanje), false);
    assert.equal(nedokazano("Kaj piše v pogodbi?", nic), false);
    assert.equal(nedokazano("Napiši osnutek odgovora", nic), false);
  });
  it("opomba samo pri nejasnem narocilu brez vsakega ucinka", () => {
    assert.match(opombaBrezUcinka("Napiši osnutek odgovora Ani", nic, false), /ničesar nisem (?:shranila|spremenila)/i);
    assert.match(opombaBrezUcinka("Write a poem", nic, true), /nothing was/i);
    assert.equal(opombaBrezUcinka("Napiši osnutek odgovora Ani", lokalno, false), "");
    assert.equal(opombaBrezUcinka("Kaj piše v pogodbi?", nic, false), "");
    assert.equal(opombaBrezUcinka("Pošlji Ani račun", nic, false), "");
  });
});
