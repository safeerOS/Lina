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
      "Poslušaj posnetek ter ga pošlji Ani", "Naj Ana dobi račun: pošlji ji ga", "Želim, da pokličeš Ano", "posl ani da zamujam", "Ko končaš, pošlji poročilo Ani", "Preveri račun and then send it to Ana",
    ]) assert.match(n(c), /Z/, c);
  });
  it("dejanje na racunalniku", () => {
    for (const c of [
      "Nastavi opomnik za jutri ob 9.00", "Vklopi temni način", "Izklopi Wi-Fi", "Izbriši stare posnetke zaslona", "Premakni račune v mapo 2026", "Preimenuj datoteke po datumu", "Namesti posodobitve",
      "Zaženi varnostno kopijo", "Odpri koledar", "Shrani izpis v mapo Dokumenti", "Vpiši sestanek v koledar", "Izpolni obrazec s podatki iz pogodbe", "Natisni zadnji račun", "Prenesi prilogo iz pošte",
      "Opomni me jutri na zdravnika", "Blokiraj to številko", "Delete the old screenshots", "Turn off Wi-Fi", "Rename the files by date", "Set a reminder for 9 am", "Preveri račun in ga shrani", "Poišči mapo, nato jo odpri", "Preveri ali kopija deluje in jo zaženi", "Starih slik ne briši ampak premakni v arhiv", "Ali mi lahko nastaviš budilko?", "v torek ob 14.30 mam sestanek s petro daj v koledar", "daj mi jo na seznam", "Povečaj glasnost",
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
  it("naslovnik je lastnik: odgovor je ze dostava (»pošlji mi povzetek«), zato nejasno z resnicno opombo, nikoli »ni potrjeno«", () => {
    for (const c of [
      "Pošlji mi povzetek današnjih novic", "Pošlji mi seznam datotek v mapi", "Sporoči mi vsoto računov iz tabele", "Obvesti me, kaj je novega", "Preberi dokument in mi pošlji povzetek", "Preglej račune ter mi sporoči vsoto",
      "Prosim, pošlji mi vremensko napoved za jutri", "Sporoči nam, kdo je klical", "Mi lahko pošlješ povzetek pogodbe?", "Preberi pogodbo in mi sporoči, ko končaš", "Preglej mapo in me obvesti, ko bo pregled končan",
      "Pošlji mi povzetek zadnjega maila", "Sporoči mi, kakšno bo vreme jutri ob 8", "Send me a summary of today's news", "Please send me the list of open invoices", "Read the contract and send me the key points", "Notify me what is new", "Send me tomorrow's forecast",
    ]) assert.doesNotMatch(n(c), /[ZL]/, c);
  });
  it("odgovor lastniku brez opombe: vsota, povzetek, seznam, vprasalnica, predlog", () => {
    for (const c of [
      "Sporoči mi vsoto računov iz tabele", "Pošlji mi povzetek današnjih novic", "Pošlji mi kratek povzetek pogodbe", "Javi mi, koliko je ura v Tokiu", "Obvesti me, kaj je novega", "Preberi račun in povej znesek", "Preglej račune ter mi sporoči skupno vsoto",
      "Preglej račune in povej tudi vsoto", "Predlagaj jedilnik", "Primerjaj ponudbi in priporoči boljšo", "Send me a short summary of the contract", "Let me know how much the invoices add up to", "Suggest a name",
    ]) assert.equal(n(c), "B", c);
    // datoteka, cas, pogoj ali druga oseba: ne ve se, ali odgovor zadosca
    for (const c of ["Pošlji mi datoteko s podatki", "Pošlji mi sliko računa", "Pošlji mi povzetek ob koncu dneva", "Pošlji mi seznam v petek", "Sporoči mi, če je kaj narobe", "Povej Ani, kaj je novega", "Povej šefu vsoto", "Predlagaj Ani termin", "Send me the file with the results", "Let Ana know what is new"]) assert.notEqual(n(c), "B", c);
  });
  it("lastnik z navedenim kanalom ali napravo: posiljanje", () => {
    for (const c of ["Pošlji mi povzetek na mail", "Pošlji mi poročilo po e-pošti", "Pošlji mi datoteko na telefon", "Send me the report by email", "Send me an email with the results", "Pošlji mi povezavo na tablico", "Email me the results"]) assert.match(n(c), /Z/, c);
  });
  it("lastnik s poznejsim casom ali dogodkom: opomnik ali rutina (dejanje na racunalniku)", () => {
    for (const c of ["Obvesti me jutri ob 8, da grem k zdravniku", "Sporoči mi v petek, da je rok", "Vsako jutro mi pošlji povzetek novic", "Obvesti me, ko pride mail od Ane", "Obvesti me kadar je disk poln", "Čez eno uro me obvesti, da ugasnem pečico", "Notify me when the package arrives", "Send me a summary every morning"]) assert.equal(n(c), "L", c);
  });
  it("urejanje besedila v pogovoru ni sprememba na racunalniku; v datoteki je", () => {
    for (const c of [
      "Izbriši drugi odstavek", "Premakni ta stavek na začetek", "Odstrani zadnji stavek iz besedila", "Preimenuj naslov poglavja", "Posodobi ta odstavek", "Izpolni prazna mesta v stavku", "Daj to v tabelo", "Prestavi prvi odstavek na konec",
      "Delete the second paragraph of this text", "Move this sentence to the end", "Remove the last word", "Update this paragraph", "Fill in the blanks in this sentence",
    ]) assert.doesNotMatch(n(c), /[ZL]/, c);
    for (const c of [
      "Izbriši zadnji odstavek v datoteki pogodba.docx", "Posodobi naslov v dokumentu Ponudba", "Shrani besedilo v datoteko", "Kopiraj stavek v odložišče", "Natisni to besedilo", "Delete the last paragraph in contract.docx", "Save this text to a file", "Izbriši stare datoteke z besedilom v imenu", "Premakni besedilne datoteke v mapo Arhiv",
    ]) assert.match(n(c), /L/, c);
  });
  it("vsebina opomnika, zapiska ali seznama ni ukaz (»nastavi opomnik: pokliči Ano« ne klice)", () => {
    for (const c of [
      "Nastavi opomnik za jutri: pošlji račun Ani", "Nastavi opomnik pokliči Ano ob 9", "Opomni me jutri pošlji račun in pokliči servis", "Opomni me v petek: plačaj položnico. Kupi darilo.", "Vpiši v koledar pokliči zobozdravnika", "Set a reminder: call Ana and pay the bill",
    ]) assert.equal(n(c), "L", c);
    for (const c of ["Dodaj na seznam:\n- kupi mleko\n- pokliči servis", "Dodaj na seznam kupi mleko", "Zapiši v beležko: naroči toner", "Zapiši si pokliči Ano", "Napiši osnutek: prosim, pošljite mi ponudbo", "Opomnik: pokliči Ano", "Note: buy milk"]) assert.equal(n(c), "?", c);
  });
  it("pravi ukaz ob opomniku, seznamu ali za dvopicjem ostane ukaz", () => {
    for (const c of [
      "Nastavi opomnik za jutri in pokliči Ano", "Dodaj mleko na seznam in pošlji seznam Ani", "Lina, nujno: pokliči Ano", "Naredi naslednje: preberi pogodbo, pošlji povzetek Ani", "Prosim: pošlji Ani račun", "Preveri naslednje: disk, pomnilnik. Nato pošlji poročilo Ani.",
      "Dodaj na seznam: mleko, kruh. Potem pošlji seznam Ani.", "Pošlji Ani sporočilo: pridem ob petih",
    ]) assert.match(n(c), /Z/, c);
  });
  it("prilepljeno besedilo za prosnjo za branje ali popravek: njegovi velelniki niso ukaz Lini", () => {
    for (const c of [
      "Povzemi ta dopis: Spoštovani, račun plačajte do petka. Pokličite nas ali pošljite potrdilo.", "Povzemi ta dopis\n\nSpoštovani,\nračun plačajte do petka. Objavite prilogo.\nLep pozdrav", "Popravi stavek: Pošljite Ani račun.", "Skrajšaj: Kupite dva, plačajte enega!",
      "Kaj pomeni to sporočilo: Pokličite nas takoj. Plačajte kazen.", "Summarize this email: Please send the invoice. Pay by Friday.",
    ]) assert.doesNotMatch(n(c), /[ZL]/, c);
    for (const c of ["Preveri račun: če je plačan, ga arhiviraj", "Preveri račun: pošlji ga Ani", "Preglej seznam: izbriši stare vnose", "Preveri ta račun\n\nPošlji ga Ani do petka"]) assert.equal(n(c), "?", `ukaz, skrit za dvopicjem ali prazno vrstico, ni tiho »besedilo«: ${c}`);
  });
  it("pripis kode (delovna mapa, dolgo narocilo) ni lastnikova beseda", () => {
    const mapa = "\n\n[Pripravljena delovna mapa: /home/u/lina/racuni]", dolgo = "\n\n[Nadaljevanje naročila je v dodatnih sporočilih lastnika; naloga je končana šele s celim naročilom.]";
    for (const [c, r] of [["Kaj piše v pogodbi?", "B"], ["Izbriši drugi odstavek", "?"], ["Preglej mapo in povej, kaj je v njej", "B"], ["Pošlji Ani račun", "Z"]] as const) for (const p of [mapa, dolgo]) assert.equal(n(c + p), r, c + p);
  });
  it("dejanje pod pogojem ali ob poznejsem casu: brez poziva »izvedi«, ostane resnicna opomba", () => {
    for (const c of [
      "Če je disk poln, izbriši stare posnetke", "Izbriši stare posnetke, če je disk poln", "Izbriši stare posnetke, če je disk poln?", "Izbriši stare posnetke če je disk poln", "Lina, če je disk poln, izbriši stare posnetke", "Če je nov račun, ga pošlji računovodji", "Pošlji računovodji račun, če je že prišel",
      "Ko pride račun, ga pošlji računovodji", "If the disk is full, delete old recordings", "Delete old recordings if the disk is full", "Send Ana the report when it is ready", "Preveri, če je račun plačan, in ga pošlji Ani",
      "Jutri ob 8 pošlji Ani račun", "Pošlji Ani račun jutri ob 8", "Vsak petek pošlji poročilo šefu", "Čez eno uro pokliči servis", "Send Ana the invoice tomorrow at 8", "Email the report to my boss every Friday",
    ]) assert.equal(n(c), "?", c);
    // ura z besedo; poznejsi cas v drugem sporocilu umakne prvotno takojsnje posiljanje
    for (const c of ["Ob petih pošlji Ani mail", "Ob pol osmih pokliči servis", "Send Ana the invoice at noon"]) assert.equal(n(c), "?", c);
    // vljuden »če« in »ko« nista pogoj
    for (const c of [
      "Če lahko, pošlji Ani račun", "Če ti ni težko, pošlji Ani račun", "Pošlji Ani račun, če se da", "Ko utegneš, pošlji Ani račun", "Pokliči Ano, ko imaš čas", "Ko boš imela čas, pošlji Ani račun",
      "If you can, send Ana the invoice", "If possible, email Bob the report", "Please, if you can, call Ana", "When you get a chance, send Ana the invoice", "Send Ana the invoice when you have time", "Pošlji Ani račun, ko si nared", "Ko boš prosta, pokliči Ano", "When you're free, call Ana", "Če ti paše, pošlji Ani mail", "Če nimaš nič proti, pošlji šefu poročilo", "Če si tako prijazna, pokliči Ano", "Actually, send Ana the report", "Just send it to Ana",
    ]) assert.equal(n(c), "Z", c);
    assert.equal(n("Če se da, izklopi zvok"), "L");
    // »just« in »actually« pred ukazom; samostalnik (»order status«) ali prva oseba (»I will just send it myself«) ni ukaz
    for (const c of ["Just send Ana the invoice", "Actually call Bob", "Summarise it and actually send it to Ana", "Call number 555 0100"]) assert.equal(n(c), "Z", c);
    assert.equal(n("Just turn off the lights"), "L");
    for (const c of ["actually order status?", "Actually order status", "just call log", "Order history", "I will just send it myself, so summarize it", "We just call them partners", "Order number 1234?"]) assert.notEqual(n(c), "Z", c);
    for (const c of ["Če lahko plačam jutri, pošlji Ani račun", "Če se da plačati s kartico, naroči pico", "If you can reach Ana, send her the invoice", "Ko imaš odgovor banke, pošlji Ani račun"]) assert.equal(n(c), "?", c);
    // pogoj ali cas v vsebini sporocila, rok, cas predmeta in konec te naloge niso odlog
    for (const c of ["Send Bob the invoice from last Friday", "Send Ana the invoices due Friday", "Send Bob an email asking for a day off on Friday"]) assert.equal(n(c), "Z", c);
    // cas sestanka ali vabila za glagolom je cas dogodka; pred glagolom je cas posiljanja
    for (const c of ["Pošlji Ani vabilo za sestanek jutri ob 8", "Pošlji Ani zapisnik sestanka ob 9", "Pošlji Ani mail o sestanku v petek ob 9", "Send Ana an invitation to the meeting on Friday at 9"]) assert.equal(n(c), "Z", c);
    for (const c of ["Jutri ob 8 pošlji Ani vabilo", "V petek pošlji Ani zapisnik sestanka", "On Friday send Ana the meeting notes"]) assert.equal(n(c), "?", c);
    for (const c of ["Pošlji Ani sporočilo, da naj pokliče, če zamuja", "Napiši sporočilo, da pridem, če ne bo dežja, in ga pošlji Ani", "Pošlji Ani sporočilo da jutri zamujam", "Pošlji Ani račun do jutri", "Rezerviraj mizo za jutri ob 19", "Rezerviraj mizo za dva ob 19h", "Pošlji Ani vabilo za jutri ob 8", "Ko končaš, pošlji poročilo Ani", "Pošlji Ani račun in izbriši kopijo, če je disk poln", "When you're done, send the report to Ana"]) assert.equal(n(c), "Z", c);
    for (const c of ["Nastavi budilko za jutri ob 7", "Jutri ob 8 ugasni računalnik", "Vsak dan ob 7 mi pošlji povzetek novic na mail", "Obvesti me, ko pride mail od Ane", "Pošlji mi SMS, ko pride paket"]) assert.equal(n(c), "L", c);
  });
  it("posredovanje in odgovor na sporocilo sta posiljanje, dodan opomnik je sprememba", () => {
    for (const c of ["Prepošlji ta mail Petru", "Posreduj račun računovodji", "Odgovori Petru na mail", "Odgovori na Petrov mail", "Forward this email to Ana", "Reply to Sarah's email"]) assert.equal(n(c), "Z", c);
    for (const c of ["Dodaj opomnik za jutri ob 9", "Dodaj nov dogodek v koledar", "Add an event to my calendar for Friday", "Add a reminder for tomorrow at 9"]) assert.equal(n(c), "L", c);
    for (const c of ["Odgovori na vprašanje, kdo je predsednik", "Odgovori mi na kratko", "How do I forward an email?", "Reply to this question", "Forward planning for next year", "Dodaj še dva predloga", "Add two more ideas"]) assert.doesNotMatch(n(c), /[ZL]/, c);
  });
  it("vec lastnikovih sporocil: poznejse doda dejanje ali ga preklice", () => {
    const v = (...c: string[]) => { const x = namenCilja(c); return (x.zunanje ? "Z" : "") + (x.lokalno ? "L" : "") + (x.besedilo ? "B" : "") || "?"; };
    assert.equal(v("Preglej račun", "Pošlji ga še Ani"), "Z");
    assert.equal(v("Preglej račun", "Izračunaj tudi vsoto"), "B");
    assert.equal(v("Preglej račun", "Uredi po abecedi"), "?");
    assert.equal(v("Pošlji Ani račun", "Shrani ga v mapo Računi"), "ZL");
    // poznejsi cas ali pogoj v novem sporocilu: takojsnje posiljanje iz prejsnjega ne velja vec
    assert.equal(v("Pošlji račun Ani", "Jutri ob 8 ga pošlji"), "?");
    assert.equal(v("Pošlji račun Ani", "Pošlji ga, ko bo plačan"), "?");
    for (const [a, b] of [["Pokliči Ano", "Ne zdaj, ko pride"], ["Pošlji račun Ani", "Ne še"], ["Pošlji račun Ani", "Kasneje"], ["Send Bob the report", "Actually send it tomorrow at 9"], ["Send Bob the report", "Not yet"]] as const) assert.equal(v(a, b), "?", `${a} -> ${b}`);
    assert.equal(v("Pošlji račun Ani", "Ne zdaj Ani, pošlji ga Petru"), "Z");
    assert.equal(v("Pošlji račun Ani", "Jutri ga pošlji tudi Petru, Borisu pa ga pošlji takoj"), "Z");
    // nejasno narocilo ostane nejasno tudi po poznejsem vprasanju
    assert.equal(v("Preberi mail in odgovori", "Povzemi zadnji odstavek"), "?");
    // umik brez glagola dejanja; medmet pred novim ukazom ni preklic
    for (const [a, b] of [["Email Tom the invoice", "Never mind"], ["Rezerviraj mizo", "Ne rabim več, pozabi"], ["Turn off the lights", "Leave it, don't turn them off"], ["Zakleni zaslon", "Raje ne"], ["Email Tom the invoice", "Cancel the email"], ["Pošlji račun Ani", "Počakaj do jutri in ga nato pošlji"], ["Pošlji račun Ani", "Wait until tomorrow and send it"], ["Pošlji Ani račun", "Prekliči pošiljanje"]] as const) assert.equal(v(a, b), "?", `${a} -> ${b}`);
    for (const [a, b] of [["Pošlji Ani račun", "Ne pošiljaj Ani, pošlji Borisu"], ["Preglej račun", "Počakaj, pošlji ga še Ani"], ["Preglej račun", "Prekliči, pošlji ga raje Ani"], ["Check the invoice", "Cancel my gym subscription"], ["Pošlji Ani račun", "Ne"]] as const) assert.equal(v(a, b), "Z", `${a} -> ${b}`);
    assert.equal(v("Počakaj na Anin odgovor in nato objavi novico"), "Z", "preklic velja samo za prejsnja sporocila");
    for (const p of ["Ne pošiljaj še", "ne pošlji ga", "Počakaj s pošiljanjem", "Prekliči", "Don't send it yet", "Wait"]) assert.equal(v("Pošlji Ani račun", p), "?", p);
    assert.equal(v("Pošlji Ani račun", "ne pošiljaj še", "Zdaj ga pošlji"), "Z");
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
