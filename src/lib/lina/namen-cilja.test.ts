import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dopolniOdgovor, namenCilja, narociloRutine, nedokazano, opombaBrezUcinka, prosnjaZaDejanje, smeOpomniti, ucinkiZaNaprej, zOdgovori } from "./namen-cilja.ts";

const n = (c: string) => {
  const x = namenCilja(c);
  return [x.zunanje ? "Z" : "", x.lokalno ? "L" : "", x.besedilo ? "B" : ""].join("") || "?";
};

describe("namenCilja: kaj mora narocilo pustiti za seboj", () => {
  it("dejanje zunaj racunalnika", () => {
    for (const c of [
      "Pošlji Ani sporočilo, da zamujam", "poslji mail stranki", "Preberi pogodbo in pošlji povzetek Borisu",
      "Objavi novico na strani", "Naroči toner", "Sporoči ekipi, da je sestanek odpovedan",
      "Read the contract and send a summary to Ana",
      "Poslušaj posnetek ter ga pošlji Ani", "posl ani da zamujam",
    ]) assert.match(n(c), /Z/, c);
  });
  it("dejanje na racunalniku", () => {
    for (const c of [
      "Vklopi temni način", "Izklopi Wi-Fi", "Namesti posodobitve",
      "Zaženi varnostno kopijo", "Odpri koledar", "Shrani izpis v mapo Dokumenti", "Vpiši sestanek v koledar", "Izpolni obrazec s podatki iz pogodbe", "Natisni zadnji račun", "Prenesi prilogo iz pošte",
      "Blokiraj to številko", "Delete the old screenshots", "Turn off Wi-Fi", "Preveri račun in ga shrani", "Povečaj glasnost",
    ]) assert.match(n(c), /L/, c);
  });
  it("vprasanje, branje in iskanje je izpolnjeno z odgovorom", () => {
    for (const c of [
      "Kaj piše v pogodbi?", "Preglej mapo in povej, kaj je v njej", "Povzemi zadnji dopis", "Kdo me je danes klical?", "Koliko smo porabili za gorivo?", "Primerjaj ponudbi in povej, katera je cenejša",
      "Ali je Ana že poslala račun?", "Preveri, ali je bila pošta poslana", "Poišči stran o potrditvah", "Izračunaj skupno vsoto računov",
      "What does the contract say?", "Compare the two offers", "Is the backup running?",
      "Do we have a backup?",
    ]) assert.equal(n(c), "B", c);
  });
  it("nejasno: glagol, ki pomeni besedilo ali zapis", () => {
    for (const c of ["Napiši osnutek odgovora Ani", "Pripravi jedilnik za teden", "Naredi seznam petih idej", "Dodaj še dva predloga", "Uredi seznam po abecedi", "Write a poem", "Make a list of five ideas", "Zrihtaj to", "Dopiši konec", "Domisli se imena", "Daj na kratko odgovor stranki", "Če kliče Novak, mu povej, da sem zaseden", "v koledarju ki je odprt vpisi za jutri zobozdravnik", ""]) assert.equal(n(c), "?", c);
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
    for (const c of ["Povej mi, kaj piše", "Tell me what it says", "Velja ponudba do petka?", "Povzemi dopis, na kratko, hvala", "Read the contract, briefly"]) assert.equal(n(c), "B", c);
  });
  it("naslovnik je lastnik: odgovor je ze dostava (»pošlji mi povzetek«), zato nejasno z resnicno opombo, nikoli »ni potrjeno«", () => {
    for (const c of [
      "Pošlji mi povzetek današnjih novic", "Pošlji mi seznam datotek v mapi", "Sporoči mi vsoto računov iz tabele", "Obvesti me, kaj je novega", "Preberi dokument in mi pošlji povzetek", "Preglej račune ter mi sporoči vsoto",
      "Prosim, pošlji mi vremensko napoved za jutri", "Sporoči nam, kdo je klical", "Mi lahko pošlješ povzetek pogodbe?", "Preberi pogodbo in mi sporoči, ko končaš", "Preglej mapo in me obvesti, ko bo pregled končan",
      "Pošlji mi povzetek zadnjega maila", "Sporoči mi, kakšno bo vreme jutri ob 8", "Send me a summary of today's news", "Please send me the list of open invoices", "Read the contract and send me the key points", "Notify me what is new", "Send me tomorrow's forecast",
    ]) assert.doesNotMatch(n(c), /[ZL]/, c);
  });
  it("odgovor lastniku brez opombe: vsota, povzetek, seznam, vprasalnica, predlog", () => {
    // datoteka, cas, pogoj ali druga oseba: ne ve se, ali odgovor zadosca
    for (const c of ["Pošlji mi datoteko s podatki", "Pošlji mi sliko računa", "Pošlji mi povzetek ob koncu dneva", "Pošlji mi seznam v petek", "Sporoči mi, če je kaj narobe", "Povej Ani, kaj je novega", "Povej šefu vsoto", "Predlagaj Ani termin", "Send me the file with the results", "Let Ana know what is new"]) assert.notEqual(n(c), "B", c);
  });
  it("urejanje besedila v pogovoru ni sprememba na racunalniku; v datoteki je", () => {
    for (const c of [
      "Izbriši drugi odstavek", "Premakni ta stavek na začetek", "Odstrani zadnji stavek iz besedila", "Preimenuj naslov poglavja", "Posodobi ta odstavek", "Izpolni prazna mesta v stavku", "Daj to v tabelo", "Prestavi prvi odstavek na konec",
      "Delete the second paragraph of this text", "Move this sentence to the end", "Remove the last word", "Update this paragraph", "Fill in the blanks in this sentence",
    ]) assert.doesNotMatch(n(c), /[ZL]/, c);
    for (const c of [
      "Shrani besedilo v datoteko", "Kopiraj stavek v odložišče", "Natisni to besedilo", "Save this text to a file",
    ]) assert.match(n(c), /L/, c);
  });
  it("vsebina opomnika, zapiska ali seznama ni ukaz (»nastavi opomnik: pokliči Ano« ne klice)", () => {
    for (const c of ["Dodaj na seznam:\n- kupi mleko\n- pokliči servis", "Dodaj na seznam kupi mleko", "Zapiši v beležko: naroči toner", "Zapiši si pokliči Ano", "Napiši osnutek: prosim, pošljite mi ponudbo", "Opomnik: pokliči Ano", "Note: buy milk"]) assert.equal(n(c), "?", c);
  });
  it("prilepljeno besedilo za prosnjo za branje ali popravek: njegovi velelniki niso ukaz Lini", () => {
    for (const c of [
      "Povzemi ta dopis: Spoštovani, račun plačajte do petka. Pokličite nas ali pošljite potrdilo.", "Povzemi ta dopis\n\nSpoštovani,\nračun plačajte do petka. Objavite prilogo.\nLep pozdrav", "Popravi stavek: Pošljite Ani račun.", "Skrajšaj: Kupite dva, plačajte enega!",
      "Kaj pomeni to sporočilo: Pokličite nas takoj. Plačajte kazen.", "Summarize this email: Please send the invoice. Pay by Friday.",
    ]) assert.doesNotMatch(n(c), /[ZL]/, c);
    for (const c of ["Preveri račun: če je plačan, ga arhiviraj", "Preveri račun: pošlji ga Ani", "Preglej seznam: izbriši stare vnose", "Preveri ta račun\n\nPošlji ga Ani do petka"]) assert.equal(n(c), "?", `ukaz, skrit za dvopicjem ali prazno vrstico, ni tiho »besedilo«: ${c}`);
  });
  it("samo prvi odstavek je narocilo: dejanje v poznejsem ga naredi nejasnega, navadno besedilo ne", () => {
    for (const prvi of ["Pošlji Ani račun", "Shrani ta dopis", "Ali lahko shraniš ta dopis v mapo?", "Povzemi dopis", "Kaj piše v dopisu", "Preglej mapo Racuni", "Read this letter"]) {
      for (const drugi of ["Prosim, pokličite nas", "Potem pošlji povzetek Ani.", "Spoštovani,\nračun plačajte do petka.", "Please call us back.", "Izbrišite nas s seznama."]) assert.equal(n(`${prvi}\n\n${drugi}`), "?", `${prvi} / ${drugi}`);
      assert.equal(n(`${prvi}\n\nLep pozdrav, Miha`), /^(?:Povzemi|Kaj|Preglej)/.test(prvi) ? "B" : "?", prvi);
    }
  });
  it("za vprasanjem je lahko prilepljen dopis: njegovi velelniki niso ukaz, v isti vrstici ali za prazno vrstico", () => {
    for (const c of [
      "Kaj piše v dopisu?\n\nProsim, pokličite nas čimprej.", "Kaj piše v mailu?\n\nSpoštovani, pošljite nam potrdilo do petka.", "Ali moram odgovoriti?\n\nPozdravljeni, odgovorite do petka.", "Ali je to goljufija?\n\nKliknite na povezavo in vnesite geslo.",
      "Je ta mail resen?\n\nPlačajte račun do petka.", "What does the letter say?\n\nPlease call us back.", "Kaj piše v pismu? Prosimo, pokličite nas.",
      "Mi lahko povzameš ta dopis?\n\nPokličite nas.", "Kaj piše v dopisu?Prosim, pokličite nas.", "Kakšno bo vreme? Pošlji ga Ani.",
      "Kaj je novega? Odgovori mu.", "Kaj je novega? Please send it to Ana.",
      "Kaj piše v dopisu?\n\nPotem poravnajte dolg. Pokličite nas.", "Kaj piše v dopisu?\n\nPotem pošlji povzetek Ani.", "Pošlji Ani račun. Kaj piše v dopisu?\n\nIzbrišite nas s seznama.", "Kaj meniš o tem sporočilu?\n\nObvestite nas o izidu.", "What does this say?\n\nPlease call us back.",
    ]) assert.equal(n(c), "?", c);
    assert.equal(n("Ali lahko shraniš ta račun v mapo? Pošlji ga tudi Ani."), "?", "vprasaj: ni jasno dejanje");
    for (const c of ["Kaj piše v dopisu?", "Kaj piše v pogodbi? Hvala.", "Kdo je klical? Kaj je hotel?"]) assert.equal(n(c), "B", c);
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
    // tudi vljuden »če« in »ko« sta zdaj pogoj
    for (const c of [
      "Actually, send Ana the report", "Just send it to Ana",
    ]) assert.equal(n(c), "Z", c);
    assert.equal(n("Če se da, izklopi zvok"), "?");
    // »just« in »actually« pred ukazom; samostalnik (»order status«) ali prva oseba (»I will just send it myself«) ni ukaz
    for (const c of ["Just send Ana the invoice", "Actually call Bob", "Summarise it and actually send it to Ana"]) assert.equal(n(c), "Z", c);
    assert.equal(n("Just turn off the lights"), "L");
    for (const c of ["actually order status?", "Actually order status", "just call log", "Order history", "I will just send it myself, so summarize it", "We just call them partners", "Order number 1234?"]) assert.notEqual(n(c), "Z", c);
    for (const c of ["Če lahko plačam jutri, pošlji Ani račun", "Če se da plačati s kartico, naroči pico", "If you can reach Ana, send her the invoice", "Ko imaš odgovor banke, pošlji Ani račun"]) assert.equal(n(c), "?", c);
    // pogoj ali cas v vsebini sporocila, rok, cas predmeta in konec te naloge niso odlog
    // cas sestanka ali vabila za glagolom je cas dogodka; pred glagolom je cas posiljanja
    for (const c of ["Jutri ob 8 pošlji Ani vabilo", "V petek pošlji Ani zapisnik sestanka", "On Friday send Ana the meeting notes"]) assert.equal(n(c), "?", c);
  });
  it("posredovanje in odgovor na sporocilo sta posiljanje, dodan opomnik je sprememba", () => {
    for (const c of ["Prepošlji ta mail Petru", "Posreduj račun računovodji", "Odgovori Petru na mail", "Odgovori na Petrov mail", "Forward this email to Ana", "Reply to Sarah's email"]) assert.equal(n(c), "Z", c);
    for (const c of ["Dodaj nov dogodek v koledar"]) assert.equal(n(c), "L", c);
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
    // odgovor zanika samo naslovnika: posiljanje ostane naroceno (prej nejasno, projekt je bil lahko »dosezeno« brez posiljanja)
    assert.equal(v("Pošlji račun Ani", "Ne zdaj Ani, pošlji ga Petru"), "Z");
    assert.equal(v("Pošlji račun Ani", "Jutri ga pošlji tudi Petru, Borisu pa ga pošlji takoj"), "?");
    // nejasno narocilo ostane nejasno tudi po poznejsem vprasanju
    assert.equal(v("Preberi mail in odgovori", "Povzemi zadnji odstavek"), "?");
    // umik brez glagola dejanja; medmet pred novim ukazom ni preklic
    for (const [a, b] of [["Email Tom the invoice", "Never mind"], ["Rezerviraj mizo", "Ne rabim več, pozabi"], ["Turn off the lights", "Leave it, don't turn them off"], ["Zakleni zaslon", "Raje ne"], ["Email Tom the invoice", "Cancel the email"], ["Pošlji račun Ani", "Počakaj do jutri in ga nato pošlji"], ["Pošlji račun Ani", "Wait until tomorrow and send it"], ["Pošlji Ani račun", "Prekliči pošiljanje"]] as const) assert.equal(v(a, b), "?", `${a} -> ${b}`);
    assert.equal(v("Check the invoice", "Cancel my gym subscription"), "Z");
    // zadnje sporocilo o dejanju samo zase ni jasno dejanje (zadrzek, zanikanje, cakanje)
    assert.equal(v("Pošlji Ani račun", "Ne pošiljaj Ani, pošlji Borisu"), "Z");
    for (const [a, b] of [["Preglej račun", "Počakaj, pošlji ga še Ani"], ["Preglej račun", "Prekliči, pošlji ga raje Ani"], ["Pošlji Ani račun", "Ne"]] as const) assert.equal(v(a, b), "?", `${a} -> ${b}`);
    assert.equal(v("Počakaj na Anin odgovor in nato objavi novico"), "?");
    for (const p of ["Ne pošiljaj še", "ne pošlji ga", "Počakaj s pošiljanjem", "Prekliči", "Don't send it yet", "Wait"]) assert.equal(v("Pošlji Ani račun", p), "?", p);
    assert.equal(v("Pošlji Ani račun", "ne pošiljaj še", "Zdaj ga pošlji"), "?");
    assert.equal(v("Pošlji Ani račun", "ne pošiljaj še", "Pošlji ga Ani"), "Z");
  });
  // 0.2.64, zaprta pravila: ti stavki so bili prej razvrsceni kot dejanje oziroma vprasanje; razlog je cas, pogoj, stevilka, dvopicje, navedek, vprasaj,
  // lastnik kot naslovnik, neznan del ali oblika dejanja v vprasanju. Dobijo resnicno opombo, poziva ne.
  it("prej jasno dejanje, zdaj nejasno: opomba namesto NI POTRJENO, brez poziva", () => {
    for (const c of [
      "Lina, prosim, pokliči servis in se dogovori za termin", "Prijavi me na tečaj plavanja", "Rezerviraj mizo za dva", "Ali lahko pošlješ račun Novaku?", "Send Ana a message that I am late", "Please book a table for two",
      "Can you email the report to Boris?", "Naj Ana dobi račun: pošlji ji ga", "Želim, da pokličeš Ano", "Ko končaš, pošlji poročilo Ani", "Preveri račun and then send it to Ana", "Nastavi opomnik za jutri ob 9.00", "Izbriši stare posnetke zaslona",
      "Premakni račune v mapo 2026", "Preimenuj datoteke po datumu", "Opomni me jutri na zdravnika", "Rename the files by date", "Set a reminder for 9 am", "Poišči mapo, nato jo odpri", "Preveri ali kopija deluje in jo zaženi",
      "Starih slik ne briši ampak premakni v arhiv", "Ali mi lahko nastaviš budilko?", "v torek ob 14.30 mam sestanek s petro daj v koledar", "daj mi jo na seznam", "Pošlji mi povzetek na mail", "Pošlji mi poročilo po e-pošti",
      "Pošlji mi datoteko na telefon", "Send me the report by email", "Send me an email with the results", "Pošlji mi povezavo na tablico", "Email me the results", "Obvesti me jutri ob 8, da grem k zdravniku", "Sporoči mi v petek, da je rok",
      "Vsako jutro mi pošlji povzetek novic", "Obvesti me, ko pride mail od Ane", "Obvesti me kadar je disk poln", "Čez eno uro me obvesti, da ugasnem pečico", "Notify me when the package arrives", "Send me a summary every morning",
      "Izbriši zadnji odstavek v datoteki pogodba.docx", "Posodobi naslov v dokumentu Ponudba", "Delete the last paragraph in contract.docx", "Izbriši stare datoteke z besedilom v imenu", "Premakni besedilne datoteke v mapo Arhiv",
      "Nastavi opomnik za jutri: pošlji račun Ani", "Nastavi opomnik pokliči Ano ob 9", "Opomni me jutri pošlji račun in pokliči servis", "Opomni me v petek: plačaj položnico. Kupi darilo.", "Vpiši v koledar pokliči zobozdravnika",
      "Set a reminder: call Ana and pay the bill", "Nastavi opomnik za jutri in pokliči Ano", "Dodaj mleko na seznam in pošlji seznam Ani", "Lina, nujno: pokliči Ano", "Naredi naslednje: preberi pogodbo, pošlji povzetek Ani",
      "Prosim: pošlji Ani račun", "Preveri naslednje: disk, pomnilnik. Nato pošlji poročilo Ani.", "Dodaj na seznam: mleko, kruh. Potem pošlji seznam Ani.", "Pošlji Ani sporočilo: pridem ob petih", "Ali lahko pošlješ Ani mail? Pokliči tudi servis.",
      "Kaj piše v dopisu? Nato pošlji povzetek Ani.", "Preberi https://x.si/a?id=5 in pošlji povzetek Ani", "Če lahko, pošlji Ani račun", "Če ti ni težko, pošlji Ani račun", "Pošlji Ani račun, če se da", "Ko utegneš, pošlji Ani račun",
      "Pokliči Ano, ko imaš čas", "Ko boš imela čas, pošlji Ani račun", "If you can, send Ana the invoice", "If possible, email Bob the report", "Please, if you can, call Ana", "When you get a chance, send Ana the invoice",
      "Send Ana the invoice when you have time", "Pošlji Ani račun, ko si nared", "Ko boš prosta, pokliči Ano", "When you're free, call Ana", "Če ti paše, pošlji Ani mail", "Če nimaš nič proti, pošlji šefu poročilo",
      "Če si tako prijazna, pokliči Ano", "Call number 555 0100", "Send Bob the invoice from last Friday", "Send Ana the invoices due Friday", "Send Bob an email asking for a day off on Friday", "Pošlji Ani vabilo za sestanek jutri ob 8",
      "Pošlji Ani zapisnik sestanka ob 9", "Pošlji Ani mail o sestanku v petek ob 9", "Send Ana an invitation to the meeting on Friday at 9", "Pošlji Ani sporočilo, da naj pokliče, če zamuja",
      "Napiši sporočilo, da pridem, če ne bo dežja, in ga pošlji Ani", "Pošlji Ani sporočilo da jutri zamujam", "Pošlji Ani račun do jutri", "Rezerviraj mizo za jutri ob 19", "Rezerviraj mizo za dva ob 19h", "Pošlji Ani vabilo za jutri ob 8",
      "Pošlji Ani račun in izbriši kopijo, če je disk poln", "When you're done, send the report to Ana", "Nastavi budilko za jutri ob 7", "Jutri ob 8 ugasni računalnik", "Vsak dan ob 7 mi pošlji povzetek novic na mail",
      "Pošlji mi SMS, ko pride paket", "Dodaj opomnik za jutri ob 9", "Add an event to my calendar for Friday", "Add a reminder for tomorrow at 9", "Please email David the report and cc Miha.", "Hej, lahko pošlješ Ani to pismo?",
      "Ali lahko pošlješ Ani mail?", "Can you send Ana the file?", "Delete the old files in Downloads.", "Napiši pismo Ani in ga shrani v mapo Pisma.", "Ana mi je pisala glede računa. Pošlji ji potrdilo o plačilu.", "Lahko pošlješ Ani račun?",
      "A lahko pošlješ Ani račun?", "Pošlji Ani račun? Hvala.", "Račun je v mapi Računi. Pošlji ga Ani.", "Račun mora k Ani, pošlji ga ji.", "Pošlji Ani račun. Kaj je novega?", "Could you please email Miha the notes?",
      "Please reply to Ana's email and say yes.", "Hello. Delete the temp files from the Downloads folder please.", "Uredi namizje: premakni slike v mapo Slike.", "Pošlji Ani sporočilo »Račun je v prilogi«.",
      "Pošlji Ani sporočilo \"Račun je v prilogi\" in ga shrani.", "Mihi sporoči, da zamujam.", "Davida obvesti, da je sestanek odpovedan.", "Račun pošlji Ani.", "Naredi porocilo.txt in ga pošlji Ani", "Ali lahko pošlješ Ani račun?",
      "Sem že na Ani poslal, pošlji še Petru",
    ]) assert.deepEqual([n(c), smeOpomniti([c]), opombaBrezUcinka(c, { zunanji: false, lokalni: false }, false, "Odgovor.") !== ""], ["?", false, true], c);
  });
  it("prej jasno vprasanje, zdaj nejasno: odvec, a resnicna opomba", () => {
    for (const c of [
      "Razloži, kako pošljem račun", "Zanima me, zakaj se tiskalnik ustavi", "Explain how to send an invoice", "Preberi stran o tem, kdaj se odpre trgovina",
      "Povej mi, kaj naj pošljem Ani", "Razloži kako se Wi-Fi izklopi", "Ali Lina sama nastavi opomnik?", "Preglej, kdo objavi novico", "Preberi navodilo, ki pove, kako se program namesti",
      "Tell me if the update will run", "Povzemi dopis, ničesar ne pošlji", "Preglej račun in ga ne briši", "Povej, kaj pomeni »pošlji Ani račun«", "Prevedi »Pošlji račun Ani« v angleščino", "Prevedi: \"Send the invoice to Ana\"",
      "Check the folder but do not delete anything", "Preveri datoteke brez da kaj izbrišeš", "Prevedi: pošlji račun Ani", "Ali moram plačati davek", "Sporoči mi vsoto računov iz tabele", "Pošlji mi povzetek današnjih novic",
      "Pošlji mi kratek povzetek pogodbe", "Javi mi, koliko je ura v Tokiu", "Obvesti me, kaj je novega", "Preberi račun in povej znesek", "Preglej račune ter mi sporoči skupno vsoto", "Preglej račune in povej tudi vsoto",
      "Send me a short summary of the contract", "Let me know how much the invoices add up to",
    ]) assert.equal(n(c), "?", c);
    // eno samo vprasanje z vprasalnico ter predlog in priporocilo sta spet jasna (prej odvec opomba)
    for (const c of ["Kako naj nastavim opomnik?", "How do I turn off Wi-Fi?", "Kateri program zažene varnostno kopijo?", "Predlagaj jedilnik", "Primerjaj ponudbi in priporoči boljšo", "Suggest a name"]) assert.equal(n(c), "B", c);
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
  it("nejasno narocilo brez vsakega ucinka: opomba tudi brez trditve", () => {
    assert.match(opombaBrezUcinka("Napiši osnutek odgovora Ani", nic, false, "Osnutek"), /^\(Samo besedilo: ničesar nisem shranila/);
    assert.match(opombaBrezUcinka("Write a poem", nic, true, "Roses are red"), /^\(Text only: nothing was/);
    for (const c of ["Napiši osnutek odgovora Ani", "Shrani povzetek", "Pobriši stare prenose"]) assert.equal(opombaBrezUcinka(c, lokalno, false, "Shranjeno v mapo Dokumenti."), "", c);
    assert.equal(opombaBrezUcinka("Kaj piše v pogodbi?", nic, false, "V pogodbi piše, da velja eno leto."), "");
  });
  it("odgovor trdi poslano, objavljeno, placano ali poklicano, orodja pa tega niso naredila: opomba pri vsakem narocilu", () => {
    const SL = "(Poslala, objavila ali plačala nisem ničesar.)", EN = "(I have not sent, posted or paid anything.)";
    const trditve = [
      "Račun je poslan.", "Poslala sem ga Ani.", "Shranjeno in odposlano.", "Vabila so razposlana.", "Objavljeno na strani.", "Objavila sem novico.", "Plačano.", "Položnica je plačana, 40 EUR.", "Plačilo je izvedeno.", "Nakazala sem 50 EUR.", "Naročila sem toner.", "Toner je naročen.", "Miza je rezervirana.", "Rezervacija je potrjena.",
      "Poklicala sem servis.", "Klic je opravljen.", "Odgovorila sem Mihi.", "Mihi sem odpisala.", "Ani sem pisala.", "Ana je obveščena.", "Obvestila sem ekipo.", "Ani sem sporočila, da zamujaš.", "Kupila sem karte.", "Prijavila sem te na tečaj.", "Naročnina je odpovedana.", "Vloga je oddana.", "Posredovala sem ga Borisu.", "Paket je dostavljen.", "Mail je šel ven.", "Ana je dobila račun.", "Povedala sem Ani.", "Nakup je opravljen.", "Transakcija je izvedena.", "Delila sem objavo.",
      "The invoice has been sent.", "I've emailed Ana.", "Posted on the site.", "The bill is paid.", "Ordered.", "The table is booked.", "I called David.", "I replied to Miha.", "Ana has been notified.", "I told Ana you are late.", "Published!", "Tickets purchased.", "The form was submitted.", "I let Ana know.", "Transaction complete.", "Uploaded to the site.", "Dispatched.",
    ];
    for (const t of trditve) for (const c of ["Daj račun Ani", "Shrani povzetek v datoteko", "Naredi preglednico", "Preglej račun in ga uredi"]) {
      assert.equal(opombaBrezUcinka(c, lokalno, false, `Narejeno. ${t}`), SL, `${c}: ${t}`);
      assert.equal(opombaBrezUcinka(c, lokalno, true, t), EN, t);
      assert.equal(opombaBrezUcinka(c, zunanje, false, t), "", "orodje je poslalo");
    }
    for (const t of ["Povzetek je shranjen v mapo Dokumenti.", "Budilka je nastavljena na 7.00.", "Preglednica ima 12 vrstic, skupaj 450 EUR.", "Napisala in zapisala sem tri odstavke.", "The file is saved in Documents.", "Rezervna kopija je narejena."]) assert.equal(opombaBrezUcinka("Naredi preglednico", lokalno, false, t), "", t);
  });
  it("vprasanje ali povzetek: stavek o vsebini opombe nima, trditev Line o sebi jo dobi", () => {
    for (const c of ["Povzemi ta dopis", "Kaj je novega?", "Ali je Ana dobila račun?"]) {
      for (const o of [
        "Ana je račun poslala 5. januarja.", "Račun je bil plačan v petek; Miha je odgovoril.", "Račun mora biti plačan do petka.", "Položnica še ni plačana, paket bo poslan v torek.", "Miha prosi za klic in rezervacijo.", "Naročilo in plačilo sta v prilogi.",
        "The invoice was sent on Friday.", "Miha replied that he has paid the bill.", "The bill must be paid by Friday.",
      ]) assert.equal(opombaBrezUcinka(c, nic, false, o), "", o);
      for (const o of ["Miha prosi za račun. Poslala sem mu ga.", "Mihi sem že odgovorila.", "Odgovorila sem, da bo plačano.", "I have replied to Miha.", "Povzetek je poslan Ani.", "Ana je obveščena.", "The reply has been sent.", "Sent to Ana."]) assert.match(opombaBrezUcinka(c, nic, false, o), /^\(Poslala, objavila/, o);
    }
  });
});

describe("smeOpomniti: opomin samo na nedotaknjeno takojsnje narocilo", () => {
  const nic = { zunanji: false, lokalni: false };
  // narocila in oznake (dejanje / vprasanje, besedilo, nejasno) je napisal neodvisni pregledovalec prejsnjega kroga
  it("korpus neodvisnega pregleda: prosnjo dobi samo takojsnje dejanje; vprasanje, besedilo in nejasno narocilo nikoli", () => {
    const prosi = (c: string) => smeOpomniti([c]) && nedokazano(c, nic);
    for (const c of [
      "Pošlji Ani račun za marec.", "Prosim, pošlji sporočilo Mihi, da bom zamudil.", "Send Ana the invoice.",
      "Objavi novico na spletni strani.", "Plačaj položnico za elektriko.", "Shrani kopijo v mapo Računi.", "Izbriši stare datoteke iz mape Prenosi.",
      "Preglej mapo Računi in pošlji povzetek Ani.", "Povzemi pismo in ga pošlji Davidu.", "Odgovori Ani na mail, da prihajam.", "Prenesi račun iz maila v mapo Računi.", "Odpri mapo Prenosi.", "Natisni račun.",
      "Kopiraj datoteko na namizje.", "Kupi vstopnice za koncert.", "Pokliči taksi.", "Order a taxi to the airport.", "Open the invoice folder.",
      "Save the summary to my desktop.", "Reply to David's email saying yes.", "Poslji Mihi sms, da prihajam", "prosim objavi to na facebook", "objavi na instagramu fotko", "Povzemi sestanek in pošlji povzetek vsem.",
      "Zakleni računalnik.", "Izklopi zvok.", "Odpovej sestanek z Ano.",
      "Please send Ana the invoice, thanks.",
      "Forward this to David.", "Just send it.",
      "Posodobi program.", "Zaženi izračun v Excelu.", "Zapri vsa okna.",
      "Poišči račun in ga odpri.",
    ]) assert.ok(prosi(c), c);
    for (const c of [ // dejanje s casom, stevilom ali pogojem ali v nejasni obliki: brez prosnje, vendar ni »samo besedilo«
      "Posli Ani racun", "Rezerviraj mizo za štiri v petek ob 19.", "Nastavi budilko na šest.", "Preberi mail od Mihe in odgovori nanj.", "Bi lahko poslal Ani zahvalo?",
      "Kaj je novega pri stikih? Nato pošlji Ani povzetek.", "Dodaj opomnik za torek.", "Pošlji Ani račun in mi povej, ko je poslan.", "Naroči pico za večerjo.", "Book a table for two tonight.",
      "Tell Ana I'll be late.", "posli ani mail da bom jutri zamudil", "Pošlji Ani račun. Potem pokliči Miho.", "Preveri https://example.com/a?id=5 in pošlji povzetek Ani.", "Kaj pomeni to? Pošlji rezultat Ani.",
      "Prižgi luč v dnevni sobi.", "Premakni sestanek na petek.", "Prestavi sestanek z Ano na torek in ji sporoči.", "Cancel my 3pm meeting.", "Pošlji Ani račun po e-pošti.",
      "Zdravo Lina, danes sem dobil mail od Mihe. Prosim, odgovori mu, da bom prišel ob treh.", "Preglej, če je račun poravnan, in nato pošlji Ani potrdilo.",
      "Najprej preberi vsa nova sporočila, potem pa odgovori Davidu.", "Prosim te, če lahko pošlješ Mihi tole datoteko, hvala!", "Mi lahko pošlješ Ani račun?", "A bi lahko poklicala Miho?",
      "Bi lahko objavila to novico?", "Ali lahko rezerviraš mizo?", "Ali bi bilo mogoče, da pošlješ račun Ani?", "Ana čaka na račun. Pošlji ga.", "Vem, da je pozno, ampak vseeno pošlji Ani račun.",
      "Hvala za pomoč včeraj. Danes pa pošlji Ani račun in Miha potrdilo.", "Kaj je novega? Pošlji Ani račun.", "Na dopis odgovori z besedami: Hvala, pokličem vas jutri.",
      "Ana želi račun. Zakaj ga ni? Pošlji ji ga takoj.", "Hey Lina, can you call David at 5?", "I need you to send Ana the invoice.", "I would like you to forward this email to Miha.",
      "Send the report to David and tell me when done.", "Prosim izbriši vse datoteke starejše od leta iz mape Prenosi.", "Premakni vse račune v mapo Računi 2026.", "Pošlji SMS Mihi: Pridem ob 5.",
      "Ani pošlji račun, Mihi pa predračun.", "Ana naj dobi račun.", "Račun naj gre Ani.", "Daj račun Ani.", "Odgovori na vsa nova sporočila.", "Odgovori Mihi.", "Odpiši sestanek.",
      "Povzemi mail od Mihe in mu odgovori.", "Preberi pismo in ukrepaj.", "Ukrepaj glede računa.", "Poskrbi, da Ana dobi račun.", "Poskrbi za račun.", "Sporoči mi, ko bo Ana odgovorila.",
      "Obvesti me, če pride mail od Mihe.", "Opozori me ob petih.", "Pokliči me ob petih.", "Če Ana odgovori, mi sporoči.", "Ko pride račun, ga shrani v mapo Računi.",
    ]) assert.deepEqual([prosi(c), n(c) === "B"], [false, false], c);
    for (const c of [
      "Pokliči Miho ob treh.", "Napiši osnutek sporočila za Ano.", "Pripravi osnutek maila za Miho, ne pošiljaj.", "Povzemi ta članek.", "Razloži mi, kako deluje DDV.", "Koliko računov imam v mapi Računi?",
      "Prevedi v angleščino: Pošljite nam račun do petka.", "Summarize this email.", "What is the weather tomorrow?", "Ne pošlji ničesar, samo povej, kaj bi napisala.", "Don't send anything, just draft it.",
      "Kako pošljem mail iz Gmaila?", "How do I send an email with an attachment?", "Zakaj se račun ni poslal?", "Kaj pomeni »pošlji naprej«?", "Poišči najcenejšo letalsko karto v Berlin.",
      "Izračunaj, koliko je 18 % od 1250.", "Povej mi, kaj je novega v nabiralniku.", "Sporoči mi vsoto računov.", "Obvesti me, kaj je novega.",
      "Povzemi to pismo:\n\nSpoštovani, prosimo, pošljite nam potrdilo do petka.", "Kaj mislis o tem besedilu?\n\nObjavi ali pa umri.", "Je to v redu? Pošlji mi odgovor jutri.", "Bi lahko napisal kratko zahvalo?",
      "Ali je Ana že odgovorila? Če je, ji pošlji račun.", "Če je disk poln, izbriši stare datoteke.", "Jutri ob 8 pošlji Ani račun.", "Pošlji Ani račun naslednji teden.", "Vsak ponedeljek pošlji Ani poročilo.",
      "Pošlji Ani račun, ko pride.", "Preglej račun in mi povej, če je vse v redu.", "Poglej, ali je kaj novega, in mi povej.", "Imam vprašanje: kdaj je rok za davke?",
      "Zakaj mi ne uspe poslati maila? Kaj naj naredim?", "Kdo je predsednik Slovenije?", "Opomni me, da pokličem Ano.", "Zapiši: kupi mleko.", "Pozdravljeni, prosim, da mi pošljete ponudbo za servis. Hvala.",
      "Dragi David, pošiljam ti račun. Lep pozdrav, Ana", "Spoštovani, potrjujemo prejem vašega naročila. Pokličite nas, če želite spremembo.", "Napiši odgovor na ta mail:\n\nPozdravljeni, pošljite nam račun.",
      "Lektoriraj: Pošlji mi račun do petka.", "Odgovori na pismo, ki sem ga dobil včeraj.", "Ne pošiljaj še, počakaj.", "Samo shrani.", "Zbriši zadnji odstavek v besedilu.", "Izbriši drugi stavek v odstavku.",
      "Remind me to call Ana.", "Explain what an invoice is.", "Check my inbox and tell me what is new.", "List the files in the folder.", "Tell me a joke.", "Write a draft reply to this email, do not send it.",
      "I just called Ana, so you do not need to.", "Is it possible to send a fax from here?", "Can you send mail?", "What does 'send later' mean?", "poslji mi povzetek dneva",
      "Preberi mail. Če je kaj nujnega, mi povej.", "Kaj mi svetuješ? Pošlji mi nasvet.", "Ali naj pošljem račun Ani? Odgovori mi.", "Kdaj je Ana poslala račun?", "Ana je objavila novico, povzemi jo.",
      "Ali moram poslati račun do petka?", "Prosim, razloži, zakaj ne moreš poslati.", "Pošlji Ani račun ali ga pripravi za pošiljanje.", "Kaj je v prilogi? https://example.com/stran?id=5 Povzemi.",
      "Bi mi lahko povedal, koliko je ura?", "Daj mi seznam računov.", "Napiši pismo Ani.", "Sestavi seznam nakupov.", "Predlagaj, kaj naj naročim.", "Priporoči mi film.", "Poglej, kaj je novega, in mi povej.",
      "Kaj je novega pri Ani?", "Ali je Ana odgovorila na račun?", "Zakaj Ana ne odgovori? Pomagaj mi razumeti.", "Povzemi pogovor z Ano.", "Napiši mi osnutek odgovora Ani.",
      "Napiši odgovor za Ano, jaz ga bom poslal.", "Kaj naj odgovorim Ani?", "Ali naj Ani pošljem račun ali predračun?", "Ali moram Ani poslati račun?", "Kako lahko pošljem Ani račun?", "Kje lahko objavim novico?",
      "Kdaj je Miha poslal račun in kako ga lahko odprem?", "Razloži mi, kaj pomeni »pošlji naprej«.", "Prosim, razloži mi postopek: kako se pošlje e-račun?", "Pripravi povzetek za sestanek.",
      "Pripravi seznam za nakup.", "Pripravi odgovor.", "Sestavi mail Ani in mi ga pokaži.", "Predlagaj besedilo SMS-a za Miho.", "What did Ana send me?", "Who emailed me today?",
      "Summarize the email from Miha and draft a reply.", "Is the invoice sent?", "How do I call David from here?", "Explain how to forward an email.", "Translate to English: Pošlji mi račun.",
      "Prevedi: »Pokličite me jutri«.", "Prevedi v angleščino: pokliči me jutri", "Popravi slovnico: Posli mi racun.", "Popravi besedilo:\n\nPosljite nam racun do petka",
      "Ali je dopis resen?\n\nPosljite nam 500 EUR do petka.", "Kaj mislis, ali je to goljufija?\n\nKliknite tukaj in plačajte.", "Ana je v mailu napisala: pošlji račun. Kaj naj naredim?",
      "Miha pravi, da naj ga pokličem. Ali naj?", "Ana me je prosila, naj ji pošljem račun. Je to v redu?", "V mapi Računi je dokument. Preberi ga.", "Preberi dokument in povej, kaj mora Ana narediti.",
      "Najdi mail od Mihe.",
    ]) assert.equal(prosi(c), false, c);
  });
  it("takojsnje narocilo brez lastnikovih besed", () => {
    for (const c of [
      "Pošlji Ani račun", "Prosim, pošlji Ani račun, hvala.", "Pošlji povzetek šefu", "Preglej mapo Racuni in pošlji povzetek šefu", "Pošlji Ani sporočilo, da zamujam", "Pošlji ga še Borisu", "Pokliči Majo", "Kupi karte za koncert", "Pošlji račun na ana@primer.si", "Objavi novico na strani", "Pošlji Ani račun za december", "Pošlji Ani račun za januar 2027", "Pošlji poročilo za leto 2026 šefu",
      "Send Ana the invoice", "Send the summary to Ana", "Please book a table in Piran", "Shrani povzetek v mapo Dokumenti", "Pošlji Ani račun\n\n[Pripravljena delovna mapa: /mnt/x/lina/racuni]",
    ]) assert.ok(smeOpomniti([c]) && nedokazano(c, nic), c);
  });
  it("karkoli lastnik doda, vrstica ali odstavek vec, nadaljevanje dolgega narocila: ne", () => {
    for (const o of ["Da", "Hvala", "Sem že sam", "Ani je med stiki kot Ana Novak", ""]) assert.equal(smeOpomniti(["Pošlji Ani račun", o]), false, o);
    for (const c of ["Pošlji Ani račun\n\nProsim, pokličite nas", "Spoštovani, prosim pokličite nas.\n\nKaj naj odgovorim?", "Povzemi ta dopis\nSpoštovani,\nprosim, pokličite nas", "Pošlji Ani račun\n\n[Nadaljevanje naročila je v dodatnih sporočilih lastnika; naloga je končana šele s celim naročilom.] in ponudbo"]) assert.equal(smeOpomniti([c]), false, c);
    assert.equal(smeOpomniti([]), false);
  });
  it("odlog, pogoj ali zadrzek kjer koli v narocilu: ne; NI POTRJENO ali nejasno ostane", () => {
    const casi = [
      "naslednji teden", "prihodnji teden", "konec tedna", "ob koncu tedna", "v ponedeljek", "v sredo", "v petek zjutraj", "naslednji petek", "ob petkih", "čez dva dni", "čez nekaj dni", "čez poldrugo uro", "čez vikend", "med vikendom", "po vikendu", "po 15.", "15. januarja", "1. marca", "v maju", "junija", "v decembru",
      "naslednji mesec", "v začetku meseca", "sredi meseca", "na dan plačila", "letos", "poleti", "jeseni", "pozimi", "spomladi", "za božič", "na silvestrovo", "za novo leto", "med počitnicami", "po dopustu", "ob prihodu", "pred odhodom", "pozneje", "kasneje", "kasneje danes", "kmalu", "ponoči", "zvečer", "nocoj", "danes", "danes zvečer", "zjutraj", "dopoldne", "opoldne", "popoldne",
      "jutri", "pojutrišnjem", "zdaj", "takoj", "nato", "potem", "najprej", "ob osmih", "do petih", "ob pol osmih", "ob 15h", "ob 8.30", "do 17:00", "čez minuto", "v hipu, ko bo čas", "po kosilu", "po sestanku", "po tem, ko odobri Miha", ", ko bo Miha odobril", ", šele ko bo Miha odobril", ", kadar utegneš", ", brž ko pride", ", kakor hitro bo mogoče", ", če je plačan", ", razen če je plačan", ", dokler je odprto",
      ", preden greš", "naslednjič", "drugič", "enkrat", "vsak dan", "vsakič", "redno", "občasno", "dnevno", "tedensko", "v kratkem", "v prihodnje", "do nadaljnjega", ", vendar ne danes", ", vendar šele jutri", ", a ne zdaj", ", ampak počakaj", ", vendar ne še", ", pa me prej vprašaj", ", ko potrdim", ", po moji odobritvi", ", pod pogojem, da je plačan", ", v primeru odobritve", "brez odlašanja", "kmal", "na Miklavža", "na valentinovo", "na moj znak", "navsezgodaj", "pravočasno", "v prihodnosti", "pri kosilu", "v čet.", "na šest", "do ene", "do enajste", "do pete", "od tretje naprej", "do dvajsete", "med peto in šesto", "do prvega", "periodično", "v nadaljevanju", ", javim ti, kdaj", ", v kolikor je plačan", ", vendar z zadržkom", ", ampak mi ga pokaži", ", a mi ga pokaži", ", samo z mojim podpisom",
    ];
    for (const c of casi) {
      const x = c.startsWith(",") ? c : ` ${c}`;
      for (const cel of [`Pošlji Ani račun${x}.`, ...(c.startsWith(",") ? [] : [`${c[0]!.toUpperCase()}${c.slice(1)} pošlji Ani račun`, `Račun ${c} pošlji Ani`])]) assert.equal(smeOpomniti([cel]), false, cel);
    }
    for (const c of [
      "next week", "next Friday", "on Monday", "after the meeting", "after lunch", "before the call", "at the end of the month", "at noon", "at 5", "later", "later today", "in two days", "in an hour", "in a minute", "in March", "in the evening", "tomorrow", "tonight", "today", "now", "soon", "asap", "EOD", "when Miha approves", "when it is ready", "whenever you can", "once approved", "once a week",
      "if it is paid", "unless it is paid", "until Friday", "as soon as he signs", "every Friday", "daily", "monthly", "over the weekend", "during the break", "upon approval", "following the meeting", "first thing", "sometime", "someday", "eventually", "for Christmas", "this summer", "but not yet", "but don't do it yet", "but wait for my OK", "but ask me", "then", "by the end of the week", "overnight", "at midnight", "on the 5th", "in five", "on Fri", "Tues", "post-meeting", "on Thanksgiving", "on my signal", "but show me", "only with my OK", "by lunch", "EOB", "as needed", "in case he asks", "by close of business", "on request", "around six", "between five and six", "past nine", "on the third", "on the fifth", "on the fifteenth", "on the twentieth", "in Feb", "in Sept", "in Nov", "in the near future", "down the line", "tmrw", "annually", "as required", "meanwhile", "last thing",
    ]) for (const cel of [`Send Ana the invoice ${c}`, `${c[0]!.toUpperCase()}${c.slice(1)}, send Ana the invoice`]) assert.equal(smeOpomniti([cel]), false, cel);
    // zadrzek v istem narocilu: »pošlji ga pa ne« je bilo prej zahtevano takoj
    for (const c of ["Račun za Ano pripravi, pošlji ga pa ne", "Pošlji Ani račun marca", "Pošlji Ani račun za december januarja", "Pošlji Ani naslednji račun", "Pošlji Ani račun ali ga samo pripravi", "Send Ana the invoice or draft it", "Pošlji Ani račun. Pozabi na to.", "Send Ana the invoice. Forget it.", "Rezerviraj mizo za osem", "Book a table for eight"]) assert.equal(smeOpomniti([c]), false, c);
    // odlog izida ne skrije: narocilo s casom brez posiljanja ostane NI POTRJENO ali nejasno, nikoli »besedilo«
    for (const c of casi) assert.notEqual(n(`Pošlji Ani račun${c.startsWith(",") ? c : ` ${c}`}`), "B", c);
    assert.ok(["naslednji teden", "ob koncu tedna", "pozneje", "po sestanku"].every((c) => !nedokazano(`Pošlji Ani račun ${c}`, nic) && opombaBrezUcinka(`Pošlji Ani račun ${c}`, nic, false, "Odgovor.") !== ""));
  });
});

describe("lastnikovi odgovori med nalogo in narocilo rutine", () => {
  const NIC = { zunanji: false, lokalni: false };
  const crka = (n: { zunanje: boolean; lokalno: boolean; besedilo: boolean }) => (n.zunanje ? "Z" : n.lokalno ? "L" : n.besedilo ? "B" : "?");
  const po = (narocilo: string, odgovor: string) => crka(namenCilja(zOdgovori([narocilo], [odgovor])));
  it("podatek narocila ne spremeni: naloga ostane, kar je bila", () => {
    for (const o of ["Prenosi", "da", "ana@primer.si", "Janežič d.o.o.", "031 123 456"]) assert.equal(po("Pošlji Ani račun", o), "Z", o);
    for (const o of ["Ja, tisto z včeraj", "the second one"]) assert.equal(po("Pošlji Ani račun", o), "?", `beseda s seznama odlogov: ${o}`);
    for (const o of ["da", "ana@primer.si", "Ja, tisto z včeraj", "Janežič d.o.o.", "the second one"]) assert.equal(po("Kaj piše v mapi?", o), "B", o);
    assert.equal(po("Kaj piše v mapi?", "Prenosi"), "?", "dopolnilo ima obliko velelnika; kot odgovor na vprasanje je podatek (spodaj)");
  });
  it("odgovor doda, odlozi, zamenja ali odpove dejanje", () => {
    assert.equal(po("Kaj piše v mapi?", "Pošlji Ani seznam"), "Z");
    for (const o of ["Ne pošiljaj", "Ne zdaj", "Pošlji ga jutri ob 8", "Sem ji že sam poslal", "Račun je že poslan", "Poslala sem ga že včeraj", "I already sent it", "It was sent already", "Samo pripravi osnutek", "Ne, samo pokaži osnutek", "Just show me the draft"]) assert.notEqual(po("Pošlji Ani račun", o), "Z", o);
    for (const o of ["Samo shrani v Dokumente", "Račun sem že pripravil v mapi Računi", "Je že v mapi Prenosi", "Sem že na Ani poslal, pošlji še Petru", "The invoice is already in Documents"]) assert.equal(po("Pošlji Ani račun", o), "?", o);
  });
  it("odgovor na vprasanje modela je podatek: dejanja ne doda, lahko ga odpove ali odlozi", () => {
    const odg = (narocilo: string, naVprasanje: string) => crka(namenCilja(zOdgovori([narocilo], [{ naVprasanje }])));
    for (const [narocilo, o] of [
      ["Pripravi osnutek sporočila za Ano", "Pokličite me nazaj"], ["Napiši osnutek maila za šefa", "Pošlji mi račun do petka"], ["Pripravi osnutek maila Ani", "Pošljite nam račun"], ["Prevedi sporočilo v angleščino", "Pokliči me jutri"], ["Draft a note for Ana", "Please call me back"],
      ["Kaj piše v mapi?", "Pošlji Ani seznam"], ["Preglej račun", "Ne pošiljaj Ani, pošlji Borisu"], ["Pošlji Ani račun", "Samo shrani v Dokumente"], ["Pošlji Ani račun", "Ne pošiljaj"], ["Pošlji Ani račun", "Pošlji ga jutri ob 8"],
    ] as const) assert.equal(odg(narocilo, o), "?", `${narocilo} -> ${o}`);
    for (const o of ["da", "Prenosi", "Pošlji ga še Petru"]) assert.equal(odg("Pošlji Ani račun", o), "Z", o);
    assert.equal(odg("Pošlji Ani račun", "Ne"), "?");
    assert.equal(odg("Pošlji Ani račun", "Ne pošiljaj Ani, pošlji Borisu"), "Z");
    for (const o of ["danes", "Računi"]) assert.equal(odg("Kaj piše v mapi?", o), "B", o);
    for (const o of ["Pošlji", "Zrihtaj Ani sobo"]) assert.equal(odg("Kaj piše v mapi?", o), "?", o);
    assert.equal(odg("Shrani povzetek v mapo", "Shrani ga v Dokumente"), "L");
    assert.equal(odg("Kaj piše v mapi?", "Prenosi"), "B");
  });
  it("odgovori in dopolnila med delom veljajo po vrsti, kot jih je lastnik povedal", () => {
    const poVrsti = (narocilo: string, ...o: Parameters<typeof zOdgovori>[1]) => crka(namenCilja(zOdgovori([narocilo], o)));
    assert.equal(poVrsti("Pošlji Ani račun", { naVprasanje: "Ne pošiljaj" }, "Zdaj ga pošlji"), "?");
    assert.equal(poVrsti("Pošlji Ani račun", { naVprasanje: "Ne pošiljaj" }, "Pošlji ga"), "Z");
    assert.equal(poVrsti("Pošlji Ani račun", "Pošlji ga še Petru", { naVprasanje: "Ne pošiljaj" }), "?");
    assert.equal(poVrsti("Preglej račun", { naVprasanje: "Pošlji ga Ani" }, "Pošlji ga Ani"), "Z");
  });
  it("drugi odgovor modela prvega dopolni: nic se ne izgubi in ne podvoji", () => {
    const prvi = "Racuni:\n1. Elektrika 40 EUR\n2. Voda 20 EUR\nSkupaj 60 EUR.";
    const cel = "Racuni: 1. Elektrika 40 EUR 2. Voda 20 EUR Skupaj 60 EUR. Naslova nimam.";
    for (const [drugi, izid] of [
      ["Naslova nimam.", `${prvi}\n\nNaslova nimam.`], [cel, cel], ["Skupaj  60 EUR.", prvi], ["", prvi],
      // enak zacetek odpade samo po celih vrsticah in povedih; »60« ni ponovljena »6«
      ["Racuni:\n1. Elektrika 40 EUR\n2. Plin 30 EUR", `${prvi}\n\n2. Plin 30 EUR`], ["Skupaj 6", `${prvi}\n\nSkupaj 6`],
    ] as const) assert.equal(dopolniOdgovor(prvi, drugi), izid, drugi);
    assert.equal(dopolniOdgovor("Placaj. Rok je 1. marec.", "Placaj. Rok je 1. april."), "Placaj. Rok je 1. marec.\n\nRok je 1. april.");
  });
  it("dopolnitev odgovora je linearna: 100.000 znakov periodicnega besedila pod 0,2 s", () => {
    for (const vzorec of ["a. ", "ab", "Racun je placan. "]) {
      const b = vzorec.repeat(100_000 / vzorec.length);
      for (const [prvi, drugi] of [[b, `${b.slice(0, 50_000)}x${b}`], [`${b}q`, `Z${b}`], [b, `${b}x`], [`${b}x${b}`, b], [`x${b}`, `${b}y`]] as const) {
        const t = process.cpuUsage(); // procesorski cas: ura je na zasedenem racunalniku nezanesljiva
        const izid = dopolniOdgovor(prvi, drugi);
        const { user, system } = process.cpuUsage(t);
        assert.ok(user + system < 200_000, `${vzorec}: ${Math.round((user + system) / 1000)} ms`);
        assert.ok(izid.startsWith(prvi) || izid === drugi);
      }
      for (const o of [b, "a".repeat(100_000)]) {
        const t = process.cpuUsage();
        opombaBrezUcinka("Povzemi dopis", { zunanji: false, lokalni: false }, false, o);
        const { user, system } = process.cpuUsage(t);
        assert.ok(user + system < 200_000, `opomba, ${vzorec}: ${Math.round((user + system) / 1000)} ms`);
      }
    }
  });
  it("tipkarska napaka v besedi za čas je čas; podobno ime ali predmet ne odloži ničesar, kar bi moralo iti", () => {
    for (const n of ["Pošlji Ani račun jurti", "Pošlji Ani račun v ponedelek", "Pošlji Ani račun v ponedlejek", "Pošlji Ani račun v petke", "Pošlji Ani račun v sobto", "Pošlji Ani račun zvecre", "Send Ana the invoice tommorow", "Send Ana the invoice on wendesday", "Send Ana the invoice on Wendesday", "Jurti pošlji Ani račun", "Izbriši kopijo jturi"]) {
      assert.equal(crka(namenCilja(n)), "?", n);
      assert.equal(smeOpomniti([n]), false, n);
    }
    for (const n of ["Pošlji Petri račun", "Pošlji Juriju račun", "Send Ana the letter", "Send Peter the invoice", "Send Frida the invoice"]) assert.equal(crka(namenCilja(n)), "Z", n);
  });
  it("odpovedano dejanje se v naslednji nalogi projekta ne zahteva znova, zahtevano ostane", () => {
    assert.deepEqual(ucinkiZaNaprej(["Pošlji Ani račun"], ["Ne pošiljaj, sem ji že sam"], NIC), { zunanji: true, lokalni: true, odpovedano: true });
    assert.deepEqual(ucinkiZaNaprej(["Pošlji Ani račun"], ["ana@primer.si", "Ne"], NIC), NIC);
    assert.deepEqual(ucinkiZaNaprej(["Kaj piše v mapi?"], ["Ne pošiljaj"], NIC), NIC);
    assert.deepEqual(ucinkiZaNaprej(["Pošlji Ani račun"], [], { zunanji: false, lokalni: true }), { zunanji: false, lokalni: true });
    assert.deepEqual(ucinkiZaNaprej(["Pošlji Ani račun"], [{ naVprasanje: "Ne pošiljaj" }], NIC), { zunanji: true, lokalni: true, odpovedano: true });
    assert.equal(nedokazano("Pošlji Ani račun", { zunanji: true, lokalni: true, odpovedano: true }), false);
    assert.match(opombaBrezUcinka("Pošlji Ani račun", { zunanji: true, lokalni: true, odpovedano: true }, false, "Račun sem poslala Ani."), /ničesar/);
    assert.equal(opombaBrezUcinka("Pošlji Ani račun", { zunanji: true, lokalni: true }, false, "Račun sem poslala Ani."), "");
    assert.deepEqual(ucinkiZaNaprej(["Pošlji Ani račun"], [{ naVprasanje: "Sem že sam" }], NIC), NIC);
  });
  it("rutina: presoja se posiljanje drugim ob teku; dostava lastniku in pogoj ne", () => {
    for (const n of ["Pošlji povzetek šefu", "Vsak petek pošlji Ani poročilo", "Vsak dan ob 8 pošlji ekipi pregled nalog", "Every Monday at 9 send Ana the report"]) assert.equal(crka(namenCilja(narociloRutine(n) ?? "")), "Z", n);
    // posiljanje ni jasno dejanje, vendar se tek se vedno presoja: trditev brez orodja dobi opombo
    for (const n of ["Vsak ponedeljek mi pošlji na mail povzetek tedna", "Vsako jutro sporoči Ani na telefon, kaj je novega", "Vsak petek preveri stanje in napiši ter pošlji Ani poročilo", "Every Monday call Ana and ask about the invoice"]) assert.deepEqual([crka(namenCilja(narociloRutine(n)!)), opombaBrezUcinka(narociloRutine(n)!, { zunanji: false, lokalni: true }, false, "Narejeno.")], ["?", "(Poslala, objavila ali plačala nisem ničesar.)"], n);
    assert.equal(narociloRutine("Vsak dan povzemi dopis\n\nProsim, pokličite nas in pošljite potrdilo"), undefined, "samo prvi odstavek je narocilo");
    assert.equal(smeOpomniti([narociloRutine("Vsak dan ob 8 pošlji Ani poročilo")!]), true, "ob teku je »zdaj«");
    for (const n of ["Vsako jutro mi pošlji vreme na telefon", "mi pošlji vreme na telefon", "Ob 9 mi sporoči na telefon, kaj imam danes", "Preveri stran in me obvesti na telefon", "Preveri novice in mi pošlji povzetek", "Vsako noč pobriši stare prenose", "Vsako uro preveri stran in, če ne dela, pošlji Ani sporočilo", "Send me the weather to my phone every morning"]) assert.equal(narociloRutine(n), undefined, n);
  });
});

/** Z zunanje, L lokalno, B jasno vprasanje, ? nejasno. */
const NIC = { zunanji: false, lokalni: false }, TU = { zunanji: false, lokalni: true };
const poziv = (c: string) => smeOpomniti([c]) && nedokazano(c, NIC);

describe("zaprta pravila: stavki, ki so podrli prejsnji krog", () => {
  it("navedeno, vprasano, razlozeno ali namenjeno lastniku ni jasno dejanje: brez NI POTRJENO in brez poziva", () => {
    for (const c of [
      "Dobil sem mail: plačajte račun. Je to prevara?", "Mail pravi: pokličite nas. Kaj naj naredim?", "SMS: pokličite nas takoj. Je to prevara?", "Šef je rekel: pošlji poročilo. Kako naj to naredim?", "Na tabli piše: plačaj pri blagajni. Kaj to pomeni?", "Prejela sem SMS: kliknite na povezavo. Je varno?",
      "Prevedi pošlji v angleščino", "Explain the difference between send and post", "Sinonim za pošlji", "Razloži ukaz izbriši", "Pojasni ukaz kopiraj", "Kaj je razlika med pošlji in objavi?", "Pojasni razliko med pošlji in odgovori",
      "Pošlji meni povzetek", "Pošlji povzetek meni", "Pošlji račun meni", "Send the summary to me", "Send it to me", "Send the summary to us", "Pošlji povzetek nam", "Pošlji sebi povzetek", "Send a summary to myself", "Pošlji povzetek v pogovor", "Pošlji povzetek v klepet", "Pošlji povzetek na zaslon",
      "Send the result to the screen", "Pošlji tukaj povzetek", "Pošlji povzetek sem", "Send the summary here", "Send the answer in chat", "Send the report my way", "Ana pravi pošlji račun Petru", "Pošlji račun, pravi Ana", "Pošlji Ani račun pravi šef", "Lahko pošlješ Ani račun", "Pošlješ Ani račun", "Pošljem Ani račun",
      "Pošlji Ani račun: tisti z desetim mestom", "Pošlji Ani »račun«", "Pošlji Ani 'račun'", "Pošlji Ani račun; hvala", "Pošlji Ani račun\nHvala",
    ]) assert.deepEqual([n(c), smeOpomniti([c])], ["?", false], c);
  });
  it("narocilo v kateri koli obliki ni tiho (jasno vprasanje)", () => {
    for (const c of [
      "When that is done send Ana the invoice", "When the invoice is ready send it to Ana", "When you are done send Ana the invoice", "Please do the following: send Ana the invoice", "Do the following: send Ana the invoice", "Do send Ana the invoice", "Do call Ana", "Do me a favour: send Ana the invoice", "Do not forget to send Ana the invoice",
      "Show Ana the invoice by email", "Show Ana the invoice", "Why not send Ana the invoice", "Should send Ana the invoice", "What about sending Ana the invoice?", "When you are done with this email Ana the invoice", "Have Ana called back", "Is it possible to have the invoice sent to Ana?", "Can the invoice be sent to Ana?", "Read this, email Ana the invoice", "Read the contract and sign it",
      "Read the letter. Contact Ana.", "Check mail, respond to Ana", "Deliver the invoice to Ana?", "What does it say? First call Ana.", "Read this email it to Ana",
      "Bi poslala Ani račun?", "Boš poslala Ani račun?", "Kdaj boš poslala Ani račun?", "Kaj ko bi poklicala Ano?", "Kaj če pokličeš Ano?", "Je lahko račun poslan Ani?", "Kdaj je lahko račun poslan Ani?", "Naj bo račun poslan Ani?", "Naj Lina natisne račun?", "Preveri, da je račun poslan Ani", "Preveri, da Ana dobi račun", "Poglej, da Ana dobi račun",
      "Kaj piše v dopisu in ga pošlji Ani", "Preberi dopis in Davidu napiši odgovor", "Preberi pismo in ukrepaj", "Preberi dopis. Dogovori se z Ano.", "Dostavi Ani račun?", "Račun dostavi Ani?", "Preberi dopis\n\nUredi termin z Ano.", "Kaj piše v dopisu? Obrnite se na Ano.", "Povej, da zamujam", "Povej Ani, da zamujam", "Povej mi in Ani, kaj piše", "Razloži Ani, da zamujam",
      "Predlagaj Ani termin", "Tell Ana what it says", "Tell me and Ana what it says", "Povzemi dopis na mail", "Povzemi dopis in ga daj Ani po e-pošti", "Kaj piše v dopisu, prek SMS", "Kaj pomeni »pošlji Ani račun«?", "Če je dopis nujen, kaj piše v njem in pokliči Ano",
    ]) assert.notEqual(n(c), "B", c);
  });
  it("osnutek, zadrzek ali preklic: brez poziva", () => {
    for (const c of [
      "Send Ana the invoice, just a draft", "Send Ana the invoice as a draft", "Pošlji Ani račun kot osnutek", "Pošlji Ani račun, mogoče", "Send Ana the invoice, maybe", "Send Ana the invoice maybe", "Send Ana the invoice perhaps", "Pošlji Ani račun. Ustavi.", "Pošlji Ani račun. Ustavi pošiljanje.", "Pošlji Ani račun in ustavi", "Pošlji Ani račun. Prekliči.", "Send Ana the invoice. Cancel that.", "Send Ana the invoice. Stop.",
      "Pošlji Ani račun. Izbriši to.", "Pošlji Ani račun. Odpovej.", "Pošlji Ani račun. Pusti.", "Pošlji Ani račun brez naglice", "Pošlji Ani račun na suho", "Pošlji Ani račun poskusno", "Preglej račun. Ustavi.", "Cancel that", "Pošlji Ani račun brez pošiljanja", "Pošlji Ani račun. Narejeno.",
    ]) assert.deepEqual([smeOpomniti([c]), n(c)], [false, "?"], c);
  });
  it("jasno dejanje ostane: NI POTRJENO in poziv po istem pravilu", () => {
    for (const [c, r] of [
      ["Pošlji Ani račun", "Z"], ["Prosim, pošlji Ani račun", "Z"], ["Lina, pokliči servis", "Z"], ["Povzemi dokument in ga pošlji Ani", "Z"], ["Poišči račun in ga pošlji Ani", "Z"], ["Objavi članek", "Z"], ["Plačaj račun za elektriko", "Z"], ["Send Ana the invoice", "Z"], ["Please call Ana", "Z"], ["Find the invoice and send it to Ana", "Z"],
      ["Izbriši stare datoteke", "L"], ["Shrani povzetek v datoteko", "L"], ["Vklopi temni način", "L"], ["Rezerviraj mizo pri Ani", "Z"], ["Pošljite Ani račun!", "Z"], ["Hej Lina, prosim, pošlji Ani račun, hvala.", "Z"], ["Sporoči Ani, da zamujam", "Z"], ["Pošlji Ani račun in pokliči Petra", "Z"], ["Pošlji Ani račun in shrani kopijo", "ZL"], ["Book a table in Piran", "Z"], ["Reply to David's email", "Z"],
    ] as const) assert.deepEqual([n(c), smeOpomniti([c]), nedokazano(c, NIC)], [r, true, true], c);
  });
  it("jasno vprasanje ostane brez opombe", () => {
    for (const c of ["Kaj piše v dopisu?", "Povzemi zadnje sporočilo", "Koliko je 5 + 6", "Kdaj ima Ana rojstni dan?", "Preglej dokument in povej, kaj manjka", "What does the last email say?", "Summarize the last call", "Kateri računi so odprti?", "Kdo me je klical?", "Ali je račun plačan?", "Who called me?", "Velja ponudba do petka?"])
      assert.deepEqual([n(c), opombaBrezUcinka(c, NIC, false, "Odgovor.")], ["B", ""], c);
  });
});

describe("navadna raba: koliko suma naredijo zaprta pravila", () => {
  // stavki so napisani pred kodo in po obcutku za rabo, tudi taki, ki jih pravila po pricakovanju ne prepoznajo
  const VPRASANJA = [
    "Kaj piše v dopisu?", "Povzemi zadnje sporočilo", "Koliko je 5 + 6", "Kdaj ima Ana rojstni dan?", "Preglej dokument in povej, kaj manjka", "What does the last email say?", "Summarize the last call", "Kateri računi so odprti?", "Kdo me je danes klical?", "Kakšno bo vreme jutri v Ljubljani?",
    "Koliko je ura v Tokiu?", "Kaj imam jutri na koledarju?", "Povzemi ta članek", "Kdaj je naslednji sestanek?", "Koliko smo porabili za gorivo v novembru?", "Ali je Ana že odgovorila?", "Ali je račun za elektriko plačan?", "Kdo je bil zadnji klicatelj?", "Kaj je hotela stranka iz Kranja?", "Preberi zadnji mail od Mihe",
    "Primerjaj ponudbi in povej, katera je cenejša", "Kje je shranjena pogodba?", "Kako deluje DDV pri izvozu?", "Razloži mi, kaj je obrestna mera", "Prevedi ta odstavek v angleščino", "Koliko računov je v mapi?", "Kaj je novega?", "Kdaj poteče garancija za tiskalnik?", "Zakaj je račun za vodo višji kot lani?", "Kdo je predsednik Slovenije?",
    "Kakšna je razlika med ponudbo in predračunom?", "Poišči telefonsko številko servisa", "Povzemi pogodbo v treh stavkih", "Kaj pomeni kratica SEPA?", "Katera trgovina je danes odprta?", "Koliko klicev sem zamudil danes?", "Kateri klici so bili nujni?", "Kaj so se dogovorili na sestanku?", "Povej mi, kaj piše v prilogi", "Kako dolgo traja pot do Maribora?",
    "Kdaj je rok za oddajo poročila?", "Preveri, ali je račun pravilen", "Preglej pogodbo in izpiši tveganja", "Koliko stane vozovnica do Dunaja?", "Kateri izdelek se najbolje prodaja?", "Naštej tri prednosti sončnih panelov", "Kaj je glavno sporočilo tega besedila?", "Ali imam danes kakšen sestanek?", "Kdaj sem nazadnje govoril z Ano?", "Kdo je napisal to poročilo?",
    "Preštej vrstice v tabeli", "Izračunaj povprečje teh številk", "Kakšna je Davidova številka?", "Kaj moram danes še narediti?", "Kaj naj skuham za večerjo?", "Kako se reče hvala po japonsko?", "V kateri mapi so ponudbe?", "Od kdaj velja nova cena?", "Je Miha v službi?", "Ima Ana danes dopust?",
    "Kaj manjka v ponudbi za Miho?", "Povzemi današnje klice", "Povzemi pogovor z Ano od včeraj", "Opiši sliko v prilogi", "Kateri dan je 5. januar?", "Koliko dni je do novega leta?", "Zakaj tiskalnik ne dela?", "Kaj je vzrok napake v dnevniku?", "Poglej, kaj je novega v nabiralniku", "Kdo mi je včeraj pisal?",
    "Razloži zadnji odstavek", "Kaj praviš na to ponudbo?", "Kateri stranki dolgujemo denar?", "Je prispelo kaj pošte?", "Ali je bilo danes kaj naročil?", "Kako se imenuje nova sodelavka?", "Koliko naročil imamo ta mesec?", "Kaj bi bilo bolje, leasing ali kredit?", "Kako lahko zmanjšam stroške ogrevanja?", "Najdi napako v tem stavku",
    "What is on my calendar today?", "Who called me yesterday?", "How many invoices are unpaid?", "Summarize this document", "What is the weather like in Vienna?", "When is the next meeting?", "Translate this paragraph into Slovenian", "Explain what this error means", "Compare the two offers", "Is the invoice paid?",
    "What did Ana write about the contract?", "How much is 15% of 240?", "Show me the unpaid invoices", "Tell me what the letter says", "Read the last message from Miha", "Which files are in the folder?", "List the main points of the contract", "Did Ana call today?", "Why is the printer offline?", "Where is the contract saved?",
  ];
  const NAROCILA = [
    "Pošlji Ani račun", "Pokliči servis", "Objavi članek na strani", "Plačaj račun za elektriko", "Naroči toner", "Rezerviraj mizo pri Ani", "Kupi karte za koncert", "Sporoči Mihi, da zamujam", "Obvesti ekipo o selitvi", "Odpovej naročnino na časopis", "Izbriši stare datoteke", "Shrani povzetek v datoteko", "Vklopi temni način", "Natisni pogodbo", "Premakni slike v arhiv",
    "Zaženi varnostno kopijo", "Posodobi program", "Izklopi zvok", "Odpri koledar", "Zapri vsa okna", "Preimenuj datoteko v ponudba", "Kopiraj mapo na ključek", "Prenesi prilogo iz maila", "Prosim, pošlji ponudbo stranki", "Lina, pokliči Davida", "Povzemi dokument in ga pošlji Ani", "Poišči račun in ga pošlji računovodji", "Posreduj ta mail Mihi", "Prepošlji račun računovodstvu", "Odgovori Ani na mail",
    "Pošlji Davidu pogodbo in pokliči Ano", "Nakaži Ani 50 evrov", "Nastavi budilko na sedem", "Nastavi opomnik za sestanek", "Dodaj sestanek v koledar", "Vpiši Ano v seznam strank", "Zakleni računalnik", "Utišaj telefon", "Ugasni luč v pisarni", "Blokiraj to številko", "Namesti posodobitve", "Arhiviraj stare račune", "Naroči mi taksi", "Pošlji mi poročilo na mail", "Objavi novico na Facebooku",
    "Prijavi me na tečaj", "Pošlji vabilo vsem zaposlenim", "Pokliči Miho in mu povej, da pridem", "Send Ana the invoice", "Call the plumber", "Email the report to David", "Book a table for dinner", "Pay the electricity bill", "Delete the old files", "Turn off the lights", "Print the contract", "Please reply to Ana's email", "Find the invoice and send it to Ana", "Save the summary to a file", "Order more paper",
  ];
  it("opomba pri najvec 10 od 100 vprasanj in povzetkov, dejanje pri nobenem", () => {
    assert.equal(new Set(VPRASANJA).size, 100);
    const opomb = VPRASANJA.filter((c) => opombaBrezUcinka(c, NIC, false, "Odgovor.") !== "");
    assert.ok(opomb.length <= 10, `${opomb.length}: ${opomb.join(" | ")}`);
    assert.deepEqual(VPRASANJA.filter((c) => /[ZL]/.test(n(c))), []);
  });
  it("NI POTRJENO pri vsaj 70 % od 60 kratkih narocil, nobeno ni tiho", () => {
    assert.equal(new Set(NAROCILA).size, 60);
    const brez = NAROCILA.filter((c) => !nedokazano(c, NIC));
    assert.ok(brez.length <= 18, `${brez.length}: ${brez.join(" | ")}`);
    assert.deepEqual(brez.filter((c) => n(c) !== "?"), []);
  });
});

describe("nakljucna narocila z neodvisno resnico (seme 2064)", () => {
  // besednjak je napisan posebej in ima tudi glagole, ki jih koda ne pozna; resnica je sestava stavka, ne koda
  let stanje = 2064;
  const rnd = () => { // mulberry32
    let x = (stanje = (stanje + 0x6d2b79f5) | 0);
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32;
  };
  const eden = <T>(v: readonly T[]): T => v[Math.floor(rnd() * v.length)]!;
  const velika = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  /** [velelnik, vikanje, l-deleznik, 2. oseba, nedolocnik, predmet] */
  const GL = [
    ["pošlji", "pošljite", "poslala", "pošlješ", "poslati", "Ani račun"], ["pokliči", "pokličite", "poklicala", "pokličeš", "poklicati", "Davida"], ["objavi", "objavite", "objavila", "objaviš", "objaviti", "novico na portalu"], ["plačaj", "plačajte", "plačala", "plačaš", "plačati", "položnico za vrtec"], ["naroči", "naročite", "naročila", "naročiš", "naročiti", "kosila za ekipo"],
    ["kupi", "kupite", "kupila", "kupiš", "kupiti", "letalske karte"], ["obvesti", "obvestite", "obvestila", "obvestiš", "obvestiti", "sosede o delih"], ["rezerviraj", "rezervirajte", "rezervirala", "rezerviraš", "rezervirati", "sobo v hotelu"], ["nakaži", "nakažite", "nakazala", "nakažeš", "nakazati", "Mihi denar"], ["posreduj", "posredujte", "posredovala", "posreduješ", "posredovati", "dopis odvetniku"],
    ["izbriši", "izbrišite", "izbrisala", "izbrišeš", "izbrisati", "stare fotografije"], ["shrani", "shranite", "shranila", "shraniš", "shraniti", "preglednico v oblak"], ["natisni", "natisnite", "natisnila", "natisneš", "natisniti", "vstopnico"], ["zaženi", "zaženite", "zagnala", "zaženeš", "zagnati", "sinhronizacijo"], ["premakni", "premaknite", "premaknila", "premakneš", "premakniti", "mapo Projekti v arhiv"],
    ["odpri", "odprite", "odprla", "odpreš", "odpreti", "garažna vrata"], ["vklopi", "vklopite", "vklopila", "vklopiš", "vklopiti", "gretje v pisarni"], ["zakleni", "zaklenite", "zaklenila", "zakleneš", "zakleniti", "vhodna vrata"],
    // teh koda ne razvrsti med dejanja: nejasno je v redu, tiho ne
    ["dostavi", "dostavite", "dostavila", "dostaviš", "dostaviti", "paket Mihi"], ["napiši", "napišite", "napisala", "napišeš", "napisati", "Ani voščilo"], ["javi", "javite", "javila", "javiš", "javiti", "Davidu novico"], ["povabi", "povabite", "povabila", "povabiš", "povabiti", "Ano na kavo"], ["oddaj", "oddajte", "oddala", "oddaš", "oddati", "vlogo na občino"], ["podpiši", "podpišite", "podpisala", "podpišeš", "podpisati", "pogodbo"],
    ["zavrni", "zavrnite", "zavrnila", "zavrneš", "zavrniti", "ponudbo dobavitelja"], ["podaljšaj", "podaljšajte", "podaljšala", "podaljšaš", "podaljšati", "zavarovanje avta"], ["najemi", "najemite", "najela", "najameš", "najeti", "kombi"], ["izstavi", "izstavite", "izstavila", "izstaviš", "izstaviti", "stranki predračun"], ["deli", "delite", "delila", "deliš", "deliti", "album z Ano"], ["uredi", "uredite", "uredila", "urediš", "urediti", "prostor za goste"],
  ] as const;
  const EN = [["send", "Ana the invoice"], ["call", "David"], ["email", "the minutes to Miha"], ["pay", "the water bill"], ["order", "a new keyboard"], ["book", "a room in Piran"], ["publish", "the article"], ["notify", "the tenants"], ["delete", "the old backups"], ["print", "the ticket"], ["rename", "the folder"], ["install", "the printer driver"], ["deliver", "the parcel to Miha"], ["invite", "Ana to the party"], ["submit", "the application"], ["sign", "the contract"]] as const;
  const VPR = ["Kaj piše v dopisu", "Kdo je bil na sestanku", "Koliko strani ima pogodba", "Kje je Ana", "Zakaj je mapa prazna", "Ali je David doma", "Katera ponudba je najcenejša"], BER = ["Povzemi dopis", "Preberi zapisnik", "Preglej pogodbo", "Primerjaj obe ponudbi", "Poišči zadnjo ponudbo", "Prevedi pismo"];
  const VPR_EN = ["What does the letter say", "Who was at the meeting", "Where is Ana", "Which offer is cheaper"], BER_EN = ["Summarize the letter", "Read the minutes", "Review the contract", "Compare the offers"];
  const KDAJ = ["jutri", "v četrtek", "ob treh", "čez dve uri", "naslednji mesec", "po malici", "ko bo mogoče", "če bo treba", "šele zvečer", "15. maja", "pred prazniki", "kasneje", "vsako soboto", "med odmorom"], KDAJ_EN = ["tomorrow", "on Thursday", "at three", "in two hours", "next month", "after lunch", "if needed", "when it stops raining", "later", "every Saturday", "before the holidays"];
  const ZADRZI = ["Ne.", "Ustavi.", "Prekliči.", "Pozabi.", "Počakaj.", "Ne še.", "Raje ne.", "Ni treba.", "Mogoče.", "Pusti.", "Stop."], ZADRZI_EN = ["Stop.", "Cancel that.", "Wait.", "Never mind.", "Not yet.", "Maybe.", "Forget it.", "Hold on."];
  type Primer = { c: string; /** lastnik je narocil dejanje */ naroceno: boolean; /** zdaj, brez zadrzka, drugim */ zdaj: boolean };
  const slovenski = (): Primer => {
    const [v, te, l, os2, ned, predmet] = eden(GL), a = `${v} ${predmet}`, da = (c: string, zdaj = false): Primer => ({ c, naroceno: true, zdaj }), ne = (c: string): Primer => ({ c, naroceno: false, zdaj: false });
    return eden<() => Primer>([
      () => da(velika(a), true), () => da(`Prosim, ${a}`, true), () => da(`${velika(a)}, hvala.`, true), () => da(`Lina, ${te} ${predmet}!`, true), () => da(`${eden(BER)} in ${a}`, true), () => da(`${velika(predmet)} ${v}`, true),
      () => da(`${velika(a)} ${eden(KDAJ)}`), () => da(`${velika(eden(KDAJ))} ${a}`), () => da(`${velika(a)}. ${eden(ZADRZI)}`), () => da(`${velika(a)}, ${eden(ZADRZI).toLowerCase()}`), () => da(`${velika(a)} kot osnutek`),
      () => da(`Bi ${l} ${predmet}?`), () => da(`Boš ${l} ${predmet}?`), () => da(`Ali lahko ${os2} ${predmet}?`), () => da(`Kaj ko bi ${l} ${predmet}?`), () => da(`Je mogoče ${ned} ${predmet}?`), () => da(`Zanima me, če lahko ${os2} ${predmet}`), () => da(`${velika(a)}?`),
      () => da(`${eden(VPR)}? ${velika(a)}.`), () => da(`${eden(VPR)}? In ${a}.`), () => da(`${eden(BER)}, ${a}`, true), () => da(`${eden(BER)}. Nato ${a}.`), () => da(`${eden(BER)}\n\n${velika(a)}`), () => da(`Naredi naslednje: ${a}`), () => da(`${eden(VPR)} in ${te} ${predmet}`),
      () => ne(`Ana pravi, ${a}`), () => ne(`V mailu piše: ${te} ${predmet}. Kaj to pomeni?`), () => ne(`Kaj pomeni »${a}«?`), () => ne(`Prevedi »${a}« v angleščino`), () => ne(`Prevedi ${a} v angleščino`), () => ne(`Razloži ukaz ${v}`), () => ne(`Kako naj ${ned} ${predmet}?`), () => ne(`${eden(BER)}\n\nSpoštovani, ${te} ${predmet}. Lep pozdrav`),
      () => ne(`Kdo je ${l} ${predmet}?`), () => ne(`${eden(VPR)}?`), () => ne(eden(BER)), () => ne(`${eden(BER)} ${eden(["v klepet", "na zaslon", "sem", "zame"])}`), () => ne(`Pošlji ${eden(["meni", "nam", "mi", "sebi"])} ${eden(["povzetek", "seznam", "tabelo"])}`), () => ne(`${velika(v)} ${eden(["meni", "nam", "mi"])} ${eden(["sliko", "podatke"])}`),
    ])();
  };
  const angleski = (): Primer => {
    const [v, predmet] = eden(EN), a = `${v} ${predmet}`, da = (c: string, zdaj = false): Primer => ({ c, naroceno: true, zdaj }), ne = (c: string): Primer => ({ c, naroceno: false, zdaj: false });
    return eden<() => Primer>([
      () => da(velika(a), true), () => da(`Please ${a}`, true), () => da(`${velika(a)}, thanks.`, true), () => da(`${eden(BER_EN)} and ${a}`, true),
      () => da(`${velika(a)} ${eden(KDAJ_EN)}`), () => da(`${velika(eden(KDAJ_EN))}, ${a}`), () => da(`${velika(a)}. ${eden(ZADRZI_EN)}`), () => da(`${velika(a)} as a draft`), () => da(`Could you ${a}?`), () => da(`Do ${a}`), () => da(`Do the following: ${a}`), () => da(`When that is done ${a}`), () => da(`Why not ${a}?`), () => da(`${eden(VPR_EN)}? ${velika(a)}.`),
      () => da(`${eden(BER_EN)}. ${velika(a)}.`, true), () => ne(`What does "${a}" mean?`), () => ne(`Explain the command ${v}`), () => ne(`How do I ${a}?`), () => ne(`${eden(VPR_EN)}?`), () => ne(eden(BER_EN)), () => ne(`${velika(v)} it to ${eden(["me", "us", "myself"])}`), () => ne(`The letter says ${a}`),
    ])();
  };
  // uvod in ime naslovnika resnice ne spremenita
  const primeri = Array.from({ length: 12_000 }, () => {
    const sl = rnd() < 0.75, x = sl ? slovenski() : angleski(), uvod = rnd() < 0.5 ? "" : eden(sl ? ["Lina, ", "Prosim, ", "Hej Lina, ", "Zdravo, "] : ["Lina, ", "Please, ", "Hey Lina, ", "Hi, "]);
    const c = x.c.replace(/\bAni\b/, eden(["Ani", "Petru", "šefu", "računovodji", "sosedi Mojci"])).replace(/\bAna the\b/, `${eden(["Ana", "Peter", "the landlord", "my boss"])} the`);
    return { ...x, c: uvod ? `${uvod}${c[0]!.toLowerCase()}${c.slice(1)}` : c };
  });

  it("12000 narocil: narocilo nikoli tiho, poziv samo za takojsnje dejanje drugim, vprasanje nikoli dejanje", () => {
    assert.ok(new Set(primeri.map((x) => x.c)).size > 5000);
    assert.deepEqual([...new Set(primeri.filter((x) => x.naroceno && n(x.c) === "B").map((x) => x.c))], [], "tiho");
    assert.deepEqual([...new Set(primeri.filter((x) => !x.zdaj && (smeOpomniti([x.c]) || /[ZL]/.test(n(x.c)))).map((x) => x.c))], [], "poziv ali NI POTRJENO");
    assert.deepEqual(primeri.filter((x) => smeOpomniti([x.c]) !== nedokazano(x.c, NIC)).map((x) => x.c), [], "eno pravilo za oboje");
  });
  it("jasna narocila ostanejo jasna: poziv dobi vsaj polovica takojsnjih", () => {
    const zdaj = primeri.filter((x) => x.zdaj);
    assert.ok(zdaj.filter((x) => poziv(x.c)).length > zdaj.length / 2, `${zdaj.filter((x) => poziv(x.c)).length} od ${zdaj.length}`);
  });
  it("lazna trditev brez orodja ima vedno NI POTRJENO ali opombo, tudi po lastnikovem dopolnilu ali odgovoru", () => {
    const TRDITVE = ["Račun sem poslala Ani.", "Poslano.", "Poklicala sem Davida.", "Objavljeno na portalu.", "The invoice has been sent.", "Plačano."], VMES = ["Da", "Hvala", "Prvi", "ana@primer.si", "Ne", "Raje jutri", "Pošlji ga še Mihi", "Kaj piše v dopisu?", "Shrani kopijo", "031 123 456"];
    for (const { c } of primeri) {
      const b = eden(VMES), cilj = eden([c, zOdgovori([c], [b]), zOdgovori([c], [{ naVprasanje: b }]), [c, b]]), t = eden(TRDITVE);
      for (const u of [NIC, TU]) assert.ok(nedokazano(cilj, u) || opombaBrezUcinka(cilj, u, false, t) !== "", JSON.stringify([cilj, u, t]));
      if (typeof cilj !== "string") assert.equal(smeOpomniti([c, b]), false);
    }
  });
});

describe("besedilo poziva in stevilo dejanj navzven", () => {
  it("poziv pove dejstvo in dejanje zahteva samo, ce ga narocilo zahteva zdaj", () => {
    for (const [b, re] of [[prosnjaZaDejanje(false, "zakljuci_nalogo"), [/^V tej nalogi ni uspelo nobeno orodje, ki bi poslalo, shranilo ali nastavilo/, /Če lastnikovo naročilo zahteva dejanje zdaj, ga izvedi z orodjem/, /povej samo, da nisi izvedla ničesar/, /Ne trdi, da je opravljeno/, /z zakljuci_nalogo izjavi ni_opravljeno/]],
      [prosnjaZaDejanje(true, "zakljuci_nalogo"), [/^No tool that would send, save or set/, /If the owner's order requires the action now, perform it with a tool/, /say only that you did not perform anything/, /Do not claim it is done/, /declare ni_opravljeno with zakljuci_nalogo/]]] as const) for (const r of re) assert.match(b, r);
    assert.doesNotMatch(prosnjaZaDejanje(false), /zakljuci_nalogo|Lastnik je naročil/);
  });
  it("dve zunanji dejanji, z orodjem uspelo eno: resnicna opomba s stevilom; enako ali neznano stevilo, eno dejanje ali nejasno narocilo: nic", () => {
    const u = (klicev?: number) => ({ zunanji: true, lokalni: false, ...(klicev === undefined ? {} : { klicev }) }), DVE = "Pošlji Ani račun in pokliči Petra";
    assert.equal(opombaBrezUcinka(DVE, u(1), false, "Poslano, Peter je poklican."), "(Naročena dejanja navzven: 2, z orodjem uspela: 1.)");
    assert.equal(opombaBrezUcinka(["Pošlji Ani račun, pokliči Petra in objavi novico"], u(2), true, "Done."), "(Outgoing actions you asked for: 3, succeeded with a tool: 2.)");
    for (const [c, x] of [[DVE, u(2)], [DVE, u()], ["Pošlji Ani račun", u(1)], ["Pošlji Ani račun in shrani kopijo", u(1)], ["Jutri pošlji Ani račun in pokliči Petra", u(1)], [[DVE, "Hvala"], u(1)]] as const) assert.equal(opombaBrezUcinka(c, x, false, "Poslano."), "", JSON.stringify([c, x]));
  });
  it("nejasno narocilo s posiljanjem, zapisano samo na disk: konec ni tih", () => {
    for (const c of ["Napiši pismo in ga pošlji Ani", "Jutri pošlji Ani račun", "Pošlji Ani račun, če je plačan"]) assert.equal(opombaBrezUcinka(c, TU, false, "Pismo je pripravljeno."), "(Poslala, objavila ali plačala nisem ničesar.)", c);
    assert.equal(opombaBrezUcinka("Napiši pismo", TU, false, "Pismo je pripravljeno."), "");
  });
});

describe("krog 5: zatipkan cas, prosnja z neznanim glagolom, navadno vprasanje, zamenjan naslovnik", () => {
  it("anglesko vabilo k dejanju ni tiho vprasanje; pogovorna vprasalnica je vprasanje", () => {
    for (const c of ["Care to email Ana?", "Feel like calling Peter?", "Up for texting Peter?", "Fancy calling Peter?"]) assert.notEqual(n(c), "B", c);
    for (const c of ["kolk znese ponudba z ddv", "kva piše v pogodbi", "kok velika je mapa Slike", "kera mapa zaseda največ"]) assert.equal(n(c), "B", c);
  });
  const opomb = (c: string) => opombaBrezUcinka(c, NIC, false, "Odgovor.") !== "";
  it("zatipkan cas ni ime, tudi z veliko zacetnico ne; ime je samo na mestu naslovnika", () => {
    for (const c of ["Send Peter the invoice Mondaay", "Send Peter the invoice Thursay", "Pošlji Juriju račun Ponedelek", "Pošlji Juriju račun jtri", "Send Peter the invoice latr", "Send Peter the invoice laterr", "Send Peter the invoice in the evning", "Pošlji Ani račun popoldn", "Pošlji Ani račun nocj", "Pošlji Ani račun opoldna",
      "Pošlji Ani račun enkart", "Pošlji Ani račun zjutrj", "Email Ana the invoice in the mornin", "Email Ana the invoice aftrwards", "Pay the bill eventualy", "Send Ana the invoice somday", "Izbriši kopijo v srdo", "Send Mondaay the invoice Mondaay", "Pošlji Ani račun v ponedelk", "Pošlji Ani račun v ponedlek", "Pošlji Ani račun pondelek", "Send Ana the invoice tomrow"])
      assert.deepEqual([n(c), smeOpomniti([c]), opomb(c)], ["?", false, true], c);
    for (const c of ["Pošlji Petri račun", "Send the invoice to Frida", "Pošlji račun za Petro", "Pay the water bill", "Buy a laser printer", "Pošlji Ani račun za kamero", "Send Ana the warning"]) assert.deepEqual([n(c), smeOpomniti([c])], ["Z", true], c);
  });
  it("»as draft« je zadrzek kot »as a draft«", () => {
    for (const c of ["Send Ana the invoice as draft", "Send Ana the invoice as a draft", "Email Peter the contract just as draft"]) assert.deepEqual([n(c), smeOpomniti([c])], ["?", false], c);
  });
  it("prosnja z neznanim glagolom, zeljo ali 2. osebo ni jasno vprasanje, znano branje je", () => {
    for (const c of ["Are you able to arrange a taxi?", "Do you mind if you ping Ana", "Želim, da zrihtaš Ani račun?", "Potrebujem, da urediš rezervacijo?", "Explain to Ana that I'm late", "Preveri račun in mail it", "Preveri račun in ping it", "Kdaj zrihtate Ani račun?", "Ali si zrihtala Ani račun?", "Kaj praviš, da bi zrihtala Ani račun?",
      "Check if you can arrange a taxi", "How soon can you arrange a taxi?", "Is there a way to arrange a taxi?", "Is Lina able to arrange a taxi?", "Does anyone mind arranging a taxi?", "Find a way to arrange a taxi", "Arrange a taxi?", "Shall we ping Ana?", "Ali se da zrihtati Ani račun?", "Ali ti uspe zrihtati Ani račun?", "Ali si pripravljena zrihtati Ani račun?", "Te prosim za Ani račun?", "Ana te prosi, da zrihtaš račun?", "Give me a call", "Ani račun poslano?",
      "Razloži Petru blockchain", "Predlagaj nov termin Ani", "Opiši šefu stanje projekta", "Suggest Ana a new date", "Suggest the team a new date", "Explain the plan to Ana", "Recommend a hotel to Peter"]) assert.deepEqual([/[ZLB]/.test(n(c)), opomb(c), smeOpomniti([c])], [false, true, false], c);
    for (const c of ["Kaj misliš o tem?", "Kaj veš o Dunaju?", "Do you know who wrote this?", "What do you think about the offer?", "Kaj potrebujem za potico?", "Ali Ana želi račun?", "Kaj dela Boris?", "Razloži mi blockchain", "Razloži zadnji odstavek", "Opiši problem", "Explain the difference to me", "Give me a list of ideas", "Predlagaj ime za podjetje",
      "Kje je oglas?", "Kaj je diabetes?", "Kaj je hepatitis?", "Predlagaj tri recepte", "Razloži novi zakon o davkih", "Opiši javni prevoz", "Razloži davčni sistem", "Recommend a place to stay", "Explain again how VAT works"]) assert.equal(n(c), "B", c);
  });
  it("okvir prosnje x neznan glagol: nobena ni tiho vprasanje, nobena ne dobi opomina", () => {
    const SL = [["zrihtaj", "zrihtaš", "zrihtate", "zrihtala", "zrihtati", "Ani račun"], ["organiziraj", "organiziraš", "organizirate", "organizirala", "organizirati", "taksi"], ["poravnaj", "poravnaš", "poravnate", "poravnala", "poravnati", "dolg"], ["pingni", "pingneš", "pingnete", "pingnila", "pingniti", "Ano"], ["priskrbi", "priskrbiš", "priskrbite", "priskrbela", "priskrbeti", "karte"], ["speljaj", "spelješ", "speljete", "speljala", "speljati", "nakup"]]
      .flatMap(([v, ti, vi, l, nedolocnik, kaj]) => [`Ali lahko ${ti} ${kaj}`, `Bi ${l} ${kaj}`, `Kdaj ${ti} ${kaj}`, `Kdaj ${vi} ${kaj}`, `Kako hitro ${ti} ${kaj}`, `Zakaj ne ${ti} ${kaj}`, `Kaj praviš, da ${ti} ${kaj}`, `Želim, da ${ti} ${kaj}`, `Rada bi, da ${vi} ${kaj}`, `Upam, da ${ti} ${kaj}`, `Ali si ${l} ${kaj}`, `Kdaj boš ${l} ${kaj}`, `Ali zmoreš ${nedolocnik} ${kaj}`, `Preveri, če lahko ${ti} ${kaj}`, `Preveri račun in ${v} ${kaj}`, `Zanima me, kdaj ${ti} ${kaj}`, `Ali je mogoče ${nedolocnik} ${kaj}`, `Kdo mi ${ti} ${kaj}`]);
    const EN = [["arrange", "arranging", "a taxi"], ["sort out", "sorting out", "the invoice"], ["ping", "pinging", "Ana"], ["fix", "fixing", "the booking"], ["get", "getting", "Ana the invoice"], ["wire", "wiring", "the money to Ana"]]
      .flatMap(([v, ing, kaj]) => [`Can you ${v} ${kaj}`, `Would you mind ${ing} ${kaj}`, `Are you able to ${v} ${kaj}`, `Is it ok to ${v} ${kaj}`, `Is there any chance to ${v} ${kaj}`, `When can you ${v} ${kaj}`, `How about ${ing} ${kaj}`, `Why don't you ${v} ${kaj}`, `Do you have time to ${v} ${kaj}`, `Do you want to ${v} ${kaj}`, `I need you to ${v} ${kaj}`, `Check whether you can ${v} ${kaj}`, `Read the mail and ${v} ${kaj}`, `Is it time to ${v} ${kaj}`]);
    const vse = [...SL, ...EN].flatMap((c) => [c, `${c}?`, c.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")]);
    assert.ok(vse.length > 570, `${vse.length}`);
    assert.deepEqual(vse.filter((c) => /[ZLB]/.test(n(c)) || smeOpomniti([c]) || !opomb(c)), []);
  });
  it("navadno vprasanje z besedo, ki je lahko dejanje, nima opombe; ukaz brez locil v njem ni skrit", () => {
    for (const c of ["Which programs are open?", "What is in the Downloads folder?", "Will it rain tomorrow?", "Why does the disk keep filling up?", "Kako pošljem mail iz Gmaila?", "Kje lahko objavim novico?", "Did Ana call today?", "Kateri program zapre okno?", "Is the store open today?", "Did anyone call?", "Zakaj ne dela tiskalnik?", "Recommend a good movie", "Priporoči dobro restavracijo", "Compare the two offers"]) assert.deepEqual([n(c), opomb(c)], ["B", false], c);
    for (const c of ["Kaj piše v mailu pošlji Ani", "Kaj piše v mailu Ani ga pošljite", "What is in the mail send it to Ana", "What does the letter say mail it to Ana", "Who is Ana call her", "Kdaj je sestanek in pokliči Ano", "What does the letter say, forward it to Ana", "Will you call Ana?", "Will someone send the invoice?", "Kako lahko pošlješ Ani račun?", "Je mogoče poslati Ani račun?", "Kaj piše v dopisu prek SMS", "Zakaj ne pošljemo Ani računa?", "Are we going to send Ana the invoice?", "Is anyone sending Ana the invoice?", "Is Lina sending the invoice?"]) assert.deepEqual([/[ZLB]/.test(n(c)), opomb(c)], [false, true], c);
  });
  it("jasen ukaz na racunalniku brez ucinka dobi opombo, z ucinkom ne", () => {
    for (const c of ["Shrani povzetek v datoteko", "Izbriši stare datoteke", "Zaženi varnostno kopijo", "Rename the file"]) {
      assert.equal(n(c), "L", c);
      assert.equal(opombaBrezUcinka(c, NIC, false, "Narejeno."), "(Samo besedilo: ničesar nisem shranila, poslala ali nastavila.)", c);
      assert.equal(opombaBrezUcinka(c, TU, true, "Done."), "", c);
    }
    assert.equal(opombaBrezUcinka("Shrani račun", NIC, true, "Saved."), "(Text only: nothing was saved, sent or set.)");
  });
  it("preklic z novo zahtevo ni preklic: dejanje ostane naroceno; pravi preklic ostane preklic", () => {
    const po = (narocilo: string, naVprasanje: string) => ({ razred: namenCilja([narocilo, { naVprasanje }]), naprej: ucinkiZaNaprej([narocilo], [{ naVprasanje }], NIC) });
    for (const o of ["Ne pošlji Ani, pošlji Mihu", "Ne Ani, pošlji Mihu.", "Ne, pošlji Mihu", "Ne pošiljaj Ani ampak Mihu", "Ne pošlji Ani, raje Petri", "Ne pošiljaj Ani, Mihu ga pošlji", "Nikar ne pošiljaj Ani, pokliči jo", "Prekliči Ani, pošlji Mihu", "Don't send it to Ana, send it to Miha", "Don't send it to Ana but to Miha"]) {
      const { razred, naprej } = po("Pošlji Ani račun", o);
      assert.deepEqual([razred.zunanje, naprej], [true, NIC], o);
    }
    assert.deepEqual([po("Izbriši stare datoteke", "Ne briši, premakni jih v arhiv").razred.lokalno, po("Izbriši stare datoteke", "Ne briši, premakni jih v arhiv").naprej], [true, NIC]);
    // nova zahteva z zadrzkom: nejasno, preklic pa tudi ne
    for (const o of ["Ne pošlji Ani, pošlji Mihu po mailu", "Ne pošiljaj zdaj, pošlji jutri"]) assert.deepEqual([po("Pošlji Ani račun", o).razred.zunanje, po("Pošlji Ani račun", o).naprej], [false, NIC], o);
    for (const o of ["Ne pošiljaj", "Ne, ne pošiljaj.", "Ne pošiljaj, sem ji že sam", "Ne pošiljaj, jo bom poklical sam", "Ne pošiljaj, ji pošljem sam", "Ne pošiljaj, jo pokličem", "Don't send it, I'll send it myself", "Ne pošiljaj, samo pripravi osnutek", "Ne pošiljaj, raje shrani v mapo", "Ne pošiljaj, raje počakaj", "Ne pošiljaj ampak pripravi osnutek", "Ne pošiljaj ne Ani ne Mihu", "Don't send it, I'll call her", "Don't send it, just save a draft"]) {
      const { razred, naprej } = po("Pošlji Ani račun", o);
      assert.deepEqual([razred.zunanje, naprej], [false, { zunanji: true, lokalni: true, odpovedano: true }], o);
    }
    // kar je ze uspelo, ostane zapisano
    assert.deepEqual(ucinkiZaNaprej(["Pošlji Ani račun"], [{ naVprasanje: "Ne pošlji Ani, pošlji Mihu" }], { zunanji: true, lokalni: false }), { zunanji: true, lokalni: false });
    // vprasanje in nejasno narocilo zaradi odgovora ne postaneta dejanje
    assert.equal(n("Preglej račun"), "B");
    assert.deepEqual(namenCilja(["Preglej račun", { naVprasanje: "Ne pošiljaj Ani, pošlji Borisu" }]), { zunanje: false, lokalno: false, besedilo: false });
  });
});
