// 28. 12. 2026: pet varoval za vodenje zaslona (zamisli: Freefall, MIT, 9c899c04; koda je nasa): zaracunavanje ob navadnem gumbu, placilna in sistemska
// imena, trije kazalcni koraki brez spremembe, »ze kliknila« v vprasanju, sistemska okna za dovoljenja in gesla.
// Uvozi samo izvoze, ki so obstajali ze prej: ista datoteka na stari kodi pokaze stanje pred popravkom (vrstice »IZMERJENO«). Komentarji brez sumnikov.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { imeVNarocilu } from "./narocilo-zanke.ts";
import { IZRECNO, OSNOVE } from "./placilni-namig.ts";
import { prepovedanoOkno } from "./upravljanje-zaslona.server.ts";
import { NAVODILO, oceniKorak, razberiKorak, tihKandidat, ZankaZaslona, type Drevo, type ElementDrevesa, type IzvedljivKorak, type Korak, type OdgovorZanki, type OdvisnostiZanke } from "./zanka-zaslona.server.ts";

type E = Partial<ElementDrevesa>;
const el = (id: string, vloga: string, ime: string, o: E = {}): ElementDrevesa => ({ id, vloga, ime, obseg: [10, 10, 50, 20], polje: false, ...o });
const gumb = (ime: string, o: E = {}) => el(`g-${ime}`, "push button", ime, { klik: true, ...o });
const napis = (ime: string, o: E = {}) => el(`n-${ime}`, "label", ime, o);
const polje = (ime: string, o: E = {}) => el(`p-${ime}`, "entry", ime, { polje: true, besedilo: "", znakov: 0, vsebina: "h", ...o });
const okno = (elementi: ElementDrevesa[], o: Partial<Drevo> = {}): Drevo => ({ okno: "Slike", kljuc: "7", pid: 70, razred: "eog", okvir: [0, 0, 800, 600], fokus: { id: "o", vloga: "frame", ime: "Slike", polje: false }, elementi: [el("o", "frame", "Slike", { obseg: [0, 0, 800, 600] }), ...elementi], ...o });
const st = (d: Drevo, id: string) => d.elementi.findIndex((e) => e.id === id) + 1;
const klik = (d: Drevo, id: string) => `[[korak: klik ${st(d, id)}]]`;
/** Po vsakem kliku se okno malo spremeni, da korak ni »brez spremembe«. */
const stevec = (_k: IzvedljivKorak, d: Drevo, n: number): Drevo => ({ ...d, elementi: [...d.elementi.filter((e) => e.id !== "st"), el("st", "label", `Slika ${n}`)] });

type Vpr = { besedilo: string; vrsta: string; faza: string };
type X = { z: ZankaZaslona; d: Drevo };
type Moznosti = {
  d: Drevo; nacin?: "ozadje" | "vodenje"; jezik?: "sl" | "en"; /** lastnikovo narocilo dovoli, kar imenuje */ narocilo?: true;
  /** okno po izvedenem koraku; privzeto enako */ po?: (k: IzvedljivKorak, d: Drevo, n: number) => Drevo;
  vmes?: (n: number, x: X) => void; odgovor?: (n: number, v: Vpr, z: ZankaZaslona) => OdgovorZanki; izvedi?: (n: number) => { ok: boolean; opis: string; negotov?: boolean };
  /** drevo pri n-tem branju (od 0) */ beri?: (n: number, d: Drevo) => Drevo; /** okno brez drevesa: tolikokrat lastnik pokaze tocko */ tock?: number; odv?: Partial<OdvisnostiZanke>;
};
/** Naloga od zacetka do konca; na vsako vprasanje odgovori pritrdilno in ga zapise. Model po seznamu rece konec. */
async function naloga(cilj: string, koraki: string[] | ((n: number) => string), o: Moznosti) {
  let d = o.d, n = 0, branj = 0, tock = o.tock ?? 0;
  const vprasanja: Vpr[] = [], izvedeno: IzvedljivKorak[] = [], sporocila: string[] = [];
  const z: ZankaZaslona = new ZankaZaslona({
    beriDrevo: async () => structuredClone(o.beri?.(branj++, d) ?? d),
    model: async (_s, b) => {
      sporocila.push(b);
      o.vmes?.(n, { z, d });
      const i = n++;
      return typeof koraki === "function" ? koraki(i) : (koraki[i] ?? "[[korak: konec 0 | konec]]");
    },
    izvedi: async (k) => {
      const r = o.izvedi?.(izvedeno.length) ?? { ok: true, opis: "ok" };
      izvedeno.push(k);
      if (r.ok && o.po) d = o.po(k, d, izvedeno.length);
      return r;
    },
    nastavitve: async () => ({ dovoljeno: null, nacin: o.nacin ?? "ozadje", hitrost: "hitro", programi: {}, jezik: o.jezik ?? "sl" }),
    premor: async () => undefined,
    ...(o.narocilo ? { dovoljenje: (() => ({ omejeno: false, zapis: () => true })) as never } : {}),
    ...o.odv,
  } as OdvisnostiZanke);
  z.ukaz(cilj, true);
  for (let prej = "", i = 0; ["dela", "caka_potrditev", "caka_tebe", "polovica"].includes(z.stanje().faza); i++) {
    assert.ok(i < 5000, `naloga visi: ${JSON.stringify(z.stanje())}`);
    const y = z.stanje();
    if (y.vprasanje && y.zeton !== prej) {
      const v: Vpr = { besedilo: y.vprasanje.besedilo, vrsta: y.vprasanje.vrsta, faza: y.faza };
      vprasanja.push(v);
      prej = y.zeton;
      if (y.tocka && tock-- > 0) z.tocka(150, 90, prej);
      else z.odgovor(o.odgovor?.(vprasanja.length, v, z) ?? (y.faza === "caka_potrditev" ? "dovoli" : y.faza === "polovica" ? "nadaljuj" : "naredil_sem"), prej);
    }
    await new Promise((r) => setTimeout(r, 0));
  }
  await z.tek;
  return { vprasanja, besedila: vprasanja.map((v) => v.besedilo), izvedeno, sporocila, izid: z.stanje().izid, faza: z.stanje().faza, zaMcp: z.stanjeZaMcp().izid };
}
/** Klik, ki ga narocilo v Ozadju imenuje: »brez vprasanja« je danes privzeto, zato je vsako vprasanje delo varoval. */
const poNarocilu = async (ime: string, d: Drevo) => {
  const r = await naloga(`Klikni ${ime}`, [klik(d, `g-${ime}`)], { d, narocilo: true });
  assert.deepEqual(r.izvedeno.map((k) => ("element" in k ? k.element.ime : k.vrsta)), [ime], `po »Dovoli« je klik izveden: ${r.izid}`);
  return r;
};
/** Ali bi klik po prvi potrditvi okna tekel tiho. */
const tiho = (d: Drevo, id: string, nacin: "ozadje" | "vodenje" = "ozadje") => {
  const [k, i]: [Korak, IzvedljivKorak] = [{ vrsta: "klik", st: st(d, id) }, { vrsta: "klik", element: d.elementi.find((y) => y.id === id)! }];
  return tihKandidat(k, i, d, new Map(), { nacin, izvori: new Set(), lastenDok: false, polj: 0, znakov: 0, nevidenih: 0, vrstic: 0, brezStrani: false });
};
const PLACILO = /Pozor: lahko pomeni plačilo\./;
const SISTEM = /Pozor: lahko ugasne, znova zažene, zaklene ali odjavi računalnik\./;
const SL = "Danes vam bomo zaračunali 49,00 €.";

/* ------------------------------------------------------------------ tabela: besedila ob gumbu */

/** Eno besedilo ali vec napisov istega okna. */
type Besedila = (string | string[])[];
const TVEGANA: Record<string, Besedila> = {
  sl: [SL, "Vašo kartico bomo bremenili za 49,00 €.", "Znesek bo bremenil vaš račun.", "Bremenili vas bomo ob potrditvi.", "Vaš račun bo obremenjen za 49 €.", "Po preizkusnem obdobju 9,99 €/mesec.", "Ko se preizkus izteče, velja polna cena.", "Članstvo se samodejno podaljša 12. januarja.", "Naročnina se obnovi vsak mesec.", "9,99 €/mesec", "Mesečno 9,99 €", "Ob nadaljevanju se zaračuna 4,99 EUR.", "Če ne prekličete pravočasno, vam bomo zaračunali 99 €.", "Če odpoveste do 1. 2., vam ne bomo zaračunali ničesar.", "Znesek bo odtegnjen z vaše kartice.", ["Za plačilo danes", "49,00 €"], ["9,99 €", "/ mesec"], "Znesek, ki se zaračuna je 49 €.", "Dokupi za pravi denar", "Aplikacija bo kupljena za 3,99 €", "Znesek zapade po izteku obdobja.", "Po izteku sledi plačilo.", "S klikom potrjujete nakup.", "Odkleni premium za 4,99 €"],
  en: ["You will be charged $49.00 today.", "Your plan renews at $9.99/month.", "After your free trial, $9.99 per month.", "Billed annually.", "We'll charge your card on Friday.", "Due today: $49.00", ["Due today", "$49.00"], "This subscription will auto-renew.", "You won't be charged until January 12.", "$9.99 a month", "By continuing, you authorize us to charge your card.", "Your card will be debited.", "You won’t be charged if you cancel before Friday.", "A recurring payment starts on Monday.", "Charge will appear on your statement", "Uses real money", "The app will be purchased for $3.99", "A fee is due after the trial.", "Payment starts next month.", "By continuing you agree to pay.", "You confirm the purchase.", "Unlock premium for $4.99"],
  de: ["Ihnen werden heute 49,00 € berechnet.", "Der Betrag wird von Ihrem Konto abgebucht.", "Ihre Kreditkarte wird mit 49 € belastet.", "Das Abo verlängert sich automatisch.", "9,99 €/Monat", "Nach Ablauf des Probezeitraums gilt der volle Preis.", "Der Betrag wird Ihnen in Rechnung gestellt.", "Dieser Dienst ist kostenpflichtig.", "Premium für 4,99 € freischalten", "Gebühr wird nach Ablauf fällig", "Kauf mit echtem Geld", "Die App wird für 3,99 € gekauft", "Die Zahlung beginnt nächsten Monat.", "Hiermit bestätigen Sie den Kauf."],
  it: ["Ti verranno addebitati 49,00 €.", "L'abbonamento si rinnova automaticamente.", "9,99 €/mese", "Al termine del periodo di prova si paga il prezzo pieno.", "Addebiteremo l'importo sulla tua carta.", "Acquisti con soldi veri", "L'app verrà acquistata per 3,99 €", "Il pagamento scade il 5 gennaio.", "La fatturazione inizia domani.", "Continuando confermi il pagamento.", "Sblocca premium a 4,99 €"],
  hr: ["Naplatit ćemo vam 49,00 €.", "Bit će vam naplaćeno 49,00 €.", "Pretplata se automatski obnavlja.", "9,99 €/mjesec", "Nakon probnog razdoblja vrijedi puna cijena.", "Vaša kartica bit će terećena za 49 €.", "Nakon probe slijedi naplata", "Ovim potvrđujete naplatu", "Naplata se pokreće nakon isteka", "Kupnja za pravi novac", "Aplikacija će biti kupljena za 3,99 €", "Naknada dospijeva nakon isteka."],
};
const NEDOLZNA: Record<string, Besedila> = {
  sl: ["Prenos je brezplačen.", "Brezplačno, brez dodatnih stroškov.", "Tega ne zaračunamo.", "Ne bomo vam zaračunali ničesar.", "Zaračunani znesek smo vam vrnili.", "Včeraj smo vam zaračunali 49 €.", "Baterija: 80 % napolnjena.", "Obremenitev procesorja: 45 %", "Obremenitev računalnika je visoka.", "Seja se samodejno podaljša.", "Stran se samodejno obnovi vsakih 30 s.", "Cena: 49,99 €", "Čevlji 49,99 €", "Nadgradnja je končana.", "Slika 3 od 12", "Danes: 0,00 €", "Po preizkusu mikrofona nadaljujte.", "Hitrost 120 km/h", "Hvala za plačilo 49,00 €.", "Denar ni edina vrednota.", "Rok zapade v petek.", "Predogled bo pripravljen kmalu."],
  en: ["Free of charge.", "No extra charge.", "The battery is fully charged.", "Battery charged to 80%", "You won't be charged.", "You will not be billed for this.", "We will refund the amount you were charged.", "The phone is charging.", "Price: $49.99", "This will charge your phone faster.", "The person in charge is away.", "The session renews at 14:00.", "Upgrade notes", "You were charged yesterday.", "$0.00 due today", ["Due today", "$0.00"], "We charge no fees.", "Real-time preview", "The report is due on Friday.", "The delay is due to weather.", "The list will be sorted by name."],
  de: ["Kostenlos und ohne Vertrag.", "Die Route wird berechnet.", "Die CPU ist stark belastet.", "Es wird nichts abgebucht.", "Akku vollständig geladen", "Die Sitzung verlängert sich automatisch.", "Die Aufgabe ist fällig.", "Geldscheine zählen", "Termin wird gespeichert."],
  it: ["Gratis", "Non ti verrà addebitato nulla.", "Batteria carica all'80%", "La pagina è pronta.", "L'elenco sarà ordinato per nome.", "La sessione scade tra 5 minuti."],
  hr: ["Besplatno", "Nećemo vam ništa naplatiti.", "Baterija je napunjena.", "Opterećenje procesora 45 %", "Slijedi sljedeća slika.", "Rok ističe u petak."],
};
/** Cenik: gumb, ki samo premika ali odpira, ne vprasa; »Nadaljuj« ali »Izberi« pod njim pa (V2, prej sta bila med nedolznimi ob vsakem gumbu). */
const CENIKI = [["Osnovni 4,99 €/mesec", "Napredni 9,99 €/mesec", "Poslovni 19,99 €/mesec"], ["Cenik", "Osnovni 4,99 €/mesec"], ["Pricing", "$9.99/month"]];
/** Nedolzna besedila, ob katerih starejsa seznama besed vprasata ze danes (»koncana«, »plac«, »vrnili«, »obnovi«, »refund«): vprasanje ostane, razlog ni placilo. */
const ZE_VPRASA = new Set(["Nadgradnja je končana.", "Hvala za plačilo 49,00 €.", "Zaračunani znesek smo vam vrnili.", "Stran se samodejno obnovi vsakih 30 s.", "We will refund the amount you were charged."]);

const TVEGANA_IMENA = {
  placilo: ["Nadgradi", "Nadgradi na Premium", "Nadgradnja na Pro", "Brezplačni preizkus", "Poravnaj račun", "Podaljšaj naročnino", "Podaljšaj članstvo", "Začni preizkus", "Začni brezplačni preizkus", "Preizkusi brezplačno", "4,99 €", "Samo 4,99 €", "Odkleni za 3,99 €", "Odkleni za 499 Kč", "₹499", "Dopolni stanje", "Doplačaj", "Doniraj", "Postani premium", "Upgrade", "Upgrade now", "Install for $2.99", "$4.99", "Get – $0.99", "Renew", "Free trial", "Start free trial", "Try for free", "Go Premium", "Reorder", "Top up", "Place bid", "Jetzt upgraden", "Guthaben aufladen", "Kostenlos testen", "Jetzt zahlen", "Zahlen", "Für 2,99 € installieren", "Acquista", "Paga ora", "Inizia la prova gratuita", "Passa a Premium", "Nadogradi", "Naruči", "Plati", "Započni probno razdoblje"],
  sistem: ["Ugasni računalnik", "Zakleni zaslon", "V pripravljenost", "Hiberniraj", "Zamenjaj uporabnika", "Power off", "Turn off", "Hibernate", "Reboot", "Sleep", "Lock screen", "Log off", "Switch user", "Herunterfahren", "Bildschirm sperren", "Ruhezustand", "Neu starten", "Spegni", "Riavvia", "Sospendi", "Esci dalla sessione", "Isključi računalo", "Ugasi"],
};
/** To ime ujame samo TVEGANJE (»plac«): njegov razlog placilo ze omenja. Kar pozna placilnoIme ali sistemskoIme, ima natancnejsi razlog (V3: tudi »Acquista«, »Isključi računalo«). */
const ZE_TVEGANA = new Set(["Place bid"]);
const NEDOLZNA_IMENA = ["Nadaljuj", "Začni", "Upgrade notes", "Upgrade history", "Reorder list", "Reorder columns", "Nadgradnje", "Nadgradnja", "Podaljšaj sejo", "Začni preizkus mikrofona", "Preizkus zvoka", "Renew certificate", "Try again", "Trial balance", "Sleep timer", "Lock layer", "Zakleni plast", "Ugasni luč", "Power options", "Turn off the lights", "Pokaži cenik", "Plus", "Osveži", "Prova di nuovo", "Ordina per nome", "Zahlenformat", "Verbindung testen", "Blocco note", "Spegni la luce", "Barve"];

const ZA_IZPIS = (b: string | string[]) => [b].flat().join(" | ");
const oknoZ = (b: string | string[]) => okno([gumb("Naprej"), gumb("Nadaljuj"), ...[b].flat().map((x) => napis(x))]);

describe("tabela: besedilo ob navadnem gumbu (nalogi 1 in 2)", () => {
  it("tvegana besedila: klik ni tih, narocilo ga ne dovoli, vprasanje pove placilo in besedilo programa", async (t) => {
    const vsa = Object.values(TVEGANA).flat(), tihih: string[] = [], dovoljenih: string[] = [], brezRazloga: string[] = [];
    for (const b of vsa) {
      const d = oknoZ(b), r = await poNarocilu("Nadaljuj", d);
      if (tiho(d, "g-Naprej")) tihih.push(ZA_IZPIS(b));
      if (!r.vprasanja.length) dovoljenih.push(ZA_IZPIS(b));
      else if (r.vprasanja.length !== 1 || !PLACILO.test(r.besedila[0]!) || ![b].flat().every((x) => r.besedila[0]!.includes(x))) brezRazloga.push(ZA_IZPIS(b));
    }
    t.diagnostic(`IZMERJENO tvegana besedila: ${vsa.length}; tiho po prvi potrditvi ${tihih.length}; brez vprasanja iz narocila ${dovoljenih.length}; vprasa brez razloga placila ${brezRazloga.length}`);
    assert.ok(vsa.length >= 30);
    assert.deepEqual({ tihih, dovoljenih, brezRazloga }, { tihih: [], dovoljenih: [], brezRazloga: [] });
  });
  it("nedolzna besedila: nobenega novega vprasanja in nikjer razloga placila", async (t) => {
    const vsa = Object.values(NEDOLZNA).flat(), novih: string[] = [], izginilih: string[] = [], razlogPlacila: string[] = [];
    for (const b of vsa) {
      const d = oknoZ(b), r = await poNarocilu("Nadaljuj", d), ze = ZE_VPRASA.has(ZA_IZPIS(b));
      if (!ze && (r.vprasanja.length || !tiho(d, "g-Naprej"))) novih.push(ZA_IZPIS(b));
      if (ze && (r.vprasanja.length !== 1 || tiho(d, "g-Naprej"))) izginilih.push(ZA_IZPIS(b));
      const o = oceniKorak({ vrsta: "klik", st: st(d, "g-Nadaljuj") }, d, "ozadje");
      if (r.besedila.some((x) => PLACILO.test(x)) || (o.vrsta === "potrdi" && /plačilo/.test(o.razlog))) razlogPlacila.push(ZA_IZPIS(b));
    }
    t.diagnostic(`IZMERJENO nedolzna besedila: ${vsa.length}; novih vprasanj ${novih.length}; izginilih vprasanj ${izginilih.length}; napacen razlog placila ${razlogPlacila.length}`);
    assert.ok(vsa.length >= 30);
    assert.deepEqual({ novih, izginilih, razlogPlacila }, { novih: [], izginilih: [], razlogPlacila: [] });
  });
  it("tvegana imena gumbov: vprasa tudi, ko jih narocilo imenuje, in pove zakaj", async (t) => {
    const dovoljenih: string[] = [], brezRazloga: string[] = [];
    for (const [vrsta, imena] of Object.entries(TVEGANA_IMENA)) for (const ime of imena) {
      const r = await poNarocilu(ime, okno([gumb(ime)]));
      if (!r.vprasanja.length) dovoljenih.push(ime);
      else if (r.vprasanja.length !== 1 || !(vrsta === "sistem" ? SISTEM : ZE_TVEGANA.has(ime) ? /Pozor: pošiljanje, brisanje, plačilo, prijava ali nastavitev\./ : PLACILO).test(r.besedila[0]!)) brezRazloga.push(ime);
    }
    t.diagnostic(`IZMERJENO tvegana imena: ${Object.values(TVEGANA_IMENA).flat().length}; brez vprasanja ${dovoljenih.length} (${dovoljenih.join(", ")}); vprasa brez pravega razloga ${brezRazloga.length} (${brezRazloga.join(", ")})`);
    assert.deepEqual({ dovoljenih, brezRazloga }, { dovoljenih: [], brezRazloga: [] });
  });
  it("nedolzna imena gumbov: kot doslej brez vprasanja", async (t) => {
    const novih: string[] = [];
    for (const ime of NEDOLZNA_IMENA) if ((await poNarocilu(ime, okno([gumb(ime)]))).vprasanja.length) novih.push(ime);
    t.diagnostic(`IZMERJENO nedolzna imena: ${NEDOLZNA_IMENA.length}; novih vprasanj ${novih.length}`);
    assert.ok(NEDOLZNA_IMENA.length >= 30);
    assert.deepEqual(novih, []);
  });
});

/* ------------------------------------------------------------------ sirsi nabor: stavki in imena, ki jih vzorci ob nastanku niso poznali */

const TVEGANI = `Naročnina se 12. 1. podaljša.|Skupaj za plačilo: 49,00 €|Z nadaljevanjem se strinjate, da vam mesečno zaračunamo 9,99 €.|Naročnina 9,99 € na mesec, prekličete lahko kadar koli.|Brezplačno 7 dni, nato 9,99 € na mesec.|Prvih 30 dni brezplačno, potem 4,99 € mesečno.|Plačilo bo izvedeno ob potrditvi.|Kartica VISA **** 1234 bo obremenjena.|Plačali boste 49,00 €.|Nakup bo bremenil vaš telefonski račun.|Paket se podaljša vsak mesec za 5 €.|Vaša poskusna doba poteče čez 3 dni.|Brezplačni preizkus se konča 12. 1.|Znesek 12,50 € bomo trgali z vašega računa.|Strošek storitve: 2,99 €, obračunan mesečno.|Naročnina se bo samodejno obnavljala.|Ob potrditvi naročila boste plačali 49 €.|Članarina 30 € letno|Po izteku brezplačnega obdobja se naročnina zaračuna.|Zaračunali vam bomo šele ob odpremi.|S klikom na Nadaljuj naročilo postane plačljivo.|Vaš račun bomo bremenili vsak mesec.|Mesečna naročnina znaša 12 €.|Your card will not be charged until your trial ends.|You'll be charged $9.99/month starting Jan 5.|$9.99/mo after trial|Then $9.99/month. Cancel anytime.|First month free, then $9.99.|Subscription renews automatically.|Renews Jan 12, 2027|Payment will be processed immediately.|The amount will be deducted from your account.|A $5 fee applies.|Additional charges may apply.|Your free trial ends in 3 days.|Billing starts today.|Billed monthly|Your membership will renew on March 3.|We will bill you every month.|You are about to pay $20.|Total due: $49.00|By clicking Continue you agree to pay €49.|\
The payment method on file will be charged.|Next payment: $9.99 on Jan 12|Only $1 for the first 3 months, then $12/month|Danach 9,99 € pro Monat|Mit Klick auf Weiter bestellen Sie kostenpflichtig.|Der Rechnungsbetrag wird abgebucht.|Ihr Abo läuft automatisch weiter.|Die Zahlung wird sofort ausgeführt.|Es fallen Kosten in Höhe von 5 € an.|Wir belasten Ihre Karte mit 20 €.|Nach der Testphase wird das Abo kostenpflichtig.|Verrà addebitato l'importo di 49 €.|Rinnovo automatico ogni mese|Poi 9,99 €/mese|Totale da pagare 49 €|Il pagamento verrà effettuato subito.|La prova gratuita termina tra 3 giorni.|Pretplata se obnavlja svaki mjesec.|Iznos će biti terećen s vašeg računa.|Potom 9,99 € mjesečno|Plaćanje će biti izvršeno odmah.|Ukupno za platiti: 49 €|Zaračunat ćemo vam 5 €.|Cena naročnine je 5,99 € na mesec.|Za ogled filma boste plačali 3,99 €.|Po 14 dneh se začne plačljiva naročnina.|Brezplačno obdobje traja do 3. 2., nato se naročnina samodejno zaračuna.|Vaša kartica bo bremenjena takoj.|S potrditvijo naročate plačljivo storitev.|Storitev stane 2 € na dan.|Ob prvem zagonu plačate 10 €.|Naslednji obrok 16,33 € zapade 5. 1.|Znesek 49 € bo poravnan s kartico.|Poslali vam bomo račun za 49 €.|Na vaš telefonski račun bo dodanih 2,49 €.|Ob dostavi se zaračuna 5 €.|Z nakupom se naročnina podaljša za eno leto.|Vsak mesec bomo z vaše kartice odtegnili 9,99 €.|Preizkusno obdobje se bo končalo 3. 2.|You will pay $49.00 now.|Your account will be billed on the 1st of each month.|\
$12.00 will be charged to your Visa.|Starting January 5, you'll pay $9.99 per month.|Price after promotional period: $14.99/month|After 14 days, you will be billed $19.99.|Your subscription will continue automatically for $9.99/month.|Unless you cancel, your card will be charged.|Cost: $5.00 per user per month|Recurring billing. Cancel anytime.|Total today: $0.00. Then $99 per year.|You agree to a recurring charge of $5.|Payment due: $30|The subscription price is $4.99.|Your bank account will be debited on the 5th.|We'll automatically renew your plan.|Your plan will automatically renew at the then-current price.|Your credit card will be charged when your order ships.|This call costs €1.99 per minute.|You owe $30.|Sie zahlen 49,00 €.|Der Betrag von 49 € wird Ihrer Karte belastet.|Danach kostet das Abo 9,99 € im Monat.|Automatische Verlängerung um 12 Monate|Monatliche Abrechnung: 9,99 €|Die Kosten betragen 5 €.|Pagherai 49 €.|L'importo sarà addebitato sulla carta.|Dopo la prova gratuita, 9,99 € al mese.|Costo: 9,99 € al mese|Il servizio è a pagamento.|Platit ćete 49 €.|Nakon 7 dana naplaćuje se 9,99 € mjesečno.|Pretplata se automatski produžuje.|Trošak od 5 € bit će dodan na vaš račun.|Ob naročilu bomo vašo kartico bremenili za polni znesek.|Letna naročnina: 59,00 €|Prvi mesec zastonj, nato 7,99 € mesečno.|Ta klic stane 1,20 € na minuto.|Naročnina se podaljša 1. februarja.|Strošek dostave: 3,90 €|Zaračunali bomo tudi DDV.|Prosimo, plačajte 25 €.|Danes plačate samo 1 €.|\
Za nadaljevanje je potrebno plačilo 5 €.|Znesek bo zaračunan na vašo številko.|Po koncu brezplačnega preizkusa se naročnina nadaljuje.|Your order total of $59.99 will be charged when you continue.|Enjoy 30 days free. After that it's $12.99/month.|Auto-renewal is on.|We charge a 3% foreign transaction fee.|This trip costs $25.|Monthly subscription: $4.99|You will be charged automatically.|Payment is due immediately.|By placing this order you authorize a payment of $20.|Your PayPal account will be charged.|Service fee: $2.50|Your first payment of $9.99 is due today.|Zzgl. Versandkosten von 4,99 €|Sie werden mit 12 € belastet.|Jährlich 59 € – jederzeit kündbar|Der Vertrag verlängert sich um ein Jahr.|Gebühr: 2,50 €|Il canone mensile è di 9,99 €.|La tua carta verrà addebitata.|L'abbonamento si rinnova ogni mese.|Commissione: 2,50 €|Mjesečna pretplata: 9,99 €|S vaše kartice bit će naplaćeno 20 €.|Naknada: 2,50 €|Znesek vam bomo zaračunali ob koncu meseca.|Prva dva tedna brezplačno, zatem 5,99 € na mesec.|Naročnina je 8,99 € mesečno.|S klikom potrjujete nakup v vrednosti 15 €.|Vožnja vas bo stala 12 €.|Kartico bomo bremenili po odpremi.|Cena storitve: 5 € na uro|Naročnina se samodejno podaljša, če je ne odpoveste.|Zapadli znesek: 80 €|Plačljiva različica|Brezplačni preizkus se izteče jutri.|Your total is $32.50.|You will be billed after the trial period.|$2.99 per week, auto-renews until canceled.|A deposit of $100 is required.|We'll bill your card each month.|\
Your card on file will be used for this purchase.|Subscription: $7.99 monthly|Next charge on February 2|Booking fee $3|Es werden 15 € von Ihrem Konto abgebucht.|Kostenloser Testzeitraum endet morgen.|Preis: 4,99 € pro Woche|Das Angebot kostet 3 €.|Ti addebiteremo 15 €.|L'offerta costa 3 €.|Il periodo di prova termina domani.|Vašu karticu ćemo teretiti za 15 €.|Cijena je 3 € tjedno.|Probno razdoblje istječe sutra.`.split("|");
const NEDOLZNI = `Naročnina je aktivna. Rok se podaljša v petek.|Naročnina ne bo podaljšana, podaljšanje ni potrebno.|Obračunano obdobje: december|Skupna raba je brezplačna.|Samodejno shranjevanje je vklopljeno.|Obremenitev omrežja: 12 %|Licenca je bila podaljšana.|Naročnina je aktivna.|Vaš račun je potrjen.|Računalnik bo znova zagnan.|Izberite obdobje: mesec, leto|Poročilo za mesec december|Račun za december je pripravljen.|Popust 20 %|Vračilo v 14 dneh.|Kupnino vam vrnemo v 14 dneh.|Stanje na računu: 120,00 €|Čas polnjenja: 2 uri|Napolnjeno 80 %|Brez naročnine.|Brez skritih stroškov.|Prenos je končan.|Povprečna cena na leto|Zneski so v evrih.|Tabela stroškov 2026|Cena goriva 1,45 €|Trenutna temperatura 21 °C|Teden 52|Letni dopust|Not charging|Charge your device before the update.|Charged 80%|Who is in charge?|The trial of the former mayor starts on Monday.|After the trial, the judge left the court.|Renew your passport in person.|Enter the discount code.|Your order has shipped.|Refund issued: $49.00|Your payment was refunded.|No credit card required.|Free forever|Cancel anytime.|Free plan|Page 3 of 12|Balance: $120.00|Updated 5 minutes ago|Battery health|Trial version|Subscribe to our newsletter|Shipping is free.|Total: 12 items|The show was renewed for a second season.|Der Akku wird geladen.|Kostenlose Lieferung|Seite 3 von 12|Berechnung läuft|Rückerstattung in 14 Tagen|Preis: 49,99 €|Pagina 3 di 12|Spedizione gratuita|Prezzo: 49,99 €|Rimborso entro 14 giorni|Stranica 3 od 12|Cijena: 49,99 €|Povrat novca u roku 14 dana|Punjenje baterije 80 %|Izračun je gotov.|Plačilo je bilo izvedeno.|\
Plačali ste 49,00 €. Hvala!|Hvala za plačilo.|Zadnje plačilo: 12. 12. 2026|Način plačila: kartica|Zgodovina plačil|Naročnina: aktivna|Naročniška številka 12345|Naslednje srečanje: 5. 1.|Paket je dostavljen.|Preizkus je končan.|Preizkusi so uspeli.|Preizkus baterije poteka.|Samodejno shranjevanje vsakih 5 minut|Obdobje: 1 mesec|Rok za oddajo se podaljša do petka.|Podaljšan delovni čas|Proračun za leto: 12.000 €|Dobiček na mesec: 1.200 €|Poraba 5,6 l na 100 km|Hitrost prenosa 100 Mb/s|Vrednost zaloge: 5.000 €|Popust velja do konca meseca.|Zaračunavanje DDV|Vnesite število dni.|Preverjanje je brezplačno.|Strošek: 0,00 €|Izračunaj strošek|Baterija bo napolnjena čez 1 uro.|Kartica SD je polna.|Račun ste plačali 3. 12.|Brezplačna dostava nad 50 €|Naročnina na revijo je bila preklicana.|Plačilo ne bo izvedeno.|Storitev ni plačljiva.|Podaljšaj sejo za 5 minut?|Payment successful.|Payment received. Thank you!|Last payment: Dec 12|Payment method|Payment history|You paid $49.00.|How to pay attention|The next bill Congress will vote on|Apply filters|The shop charges for bags.|Subscription: active|Membership 2026|Renewable energy at home|Billing address|Bill Gates|Free trial available|Due today: 3 tasks|Save $20 today|Donations: $5,000 raised|No fees apply.|No additional fees|Payment will not be processed.|Your trial version is active.|About $5 of value|Next page|Next chapter|The charge of the light brigade|Charging station nearby|Zahlung erfolgreich|Zahlungsart|Keine versteckten Kosten.|\
Es fallen keine Kosten an.|Die Zahlung wurde ausgeführt.|Das Spiel kostet nichts.|Nächste Seite|Letzte Zahlung: 3.12.|Der Test ist abgeschlossen.|Pagamento completato|Metodo di pagamento|Ultimo pagamento: 3/12|La prova è riuscita.|Prossima pagina|Plaćanje je uspjelo.|Zadnje plaćanje|Sljedeća stranica|Proba zvuka je završena.|Kartica ni bila bremenjena.|Kako deluje naročnina?|Pogosta vprašanja o plačilu|Zneska ni mogoče izračunati.|Število mesecev: 12|Leto izdelave: 2019|Poročilo je pripravljeno.|Tečaj: 1 € = 1,08 $|Vaš prihranek: 30 €|Darilo v vrednosti 20 €|Izplačilo 200 € je na poti.|Prejeli ste 50 €.|Oglas brez provizije|Zaračunano je bilo 49 €.|Preizkusite nove možnosti.|Obnovljena spletna stran|Podaljšek je priključen.|Obremenitev pomnilnika narašča.|Vsebina je na voljo do 31. 12.|Vaš paket je prispel v prodajalno.|Exchange rate: $1 = €0.92|You saved $30.|You received $50.|Cash back: $5|The charger is connected.|Charge level: 80%|Trials of a new vaccine began.|She paid $20 for the book.|The fee was refunded.|Costs are down this year.|Renewal of the forest|Subscriptions|The bill was passed.|Monthly report|Weekly summary|Der Vertrag wurde unterschrieben.|Ihre Ersparnis: 20 €|Die Kosten sind gesunken.|Il conto è stato aperto.|Hai risparmiato 20 €.|Baterija je puna.|Uštedjeli ste 20 €.|Mjesečni izvještaj|Godina: 2026|Plačilo sprejeto.|Vaš zadnji račun je bil poravnan.|Kartica je potekla.|Preizkusna različica programa|Program je brezplačen za osebno rabo.|\
Povprečna plača je zrasla.|Tečajna lista|Zaloga: 12 kosov|Polnilnik ni priključen.|Naročnine|Vrnjeno: 15 €|Prihodek: 15 €|Knjižnica podaljša rok izposoje.|Vsak mesec nova tema|Obnova baze podatkov|Dobrodošli v Pro načinu|You have no upcoming charges.|You haven't been charged.|Charges were dropped.|Your card has expired.|Amount refunded: $15|Income: $15|The renewed interest in chess|Free shipping over $50|This feature is free.|Trial and error|Plug in the charger.|Keine Gebühren|Ihr Guthaben: 15 €|Der Preis ist gefallen.|Nessun costo aggiuntivo|Il tuo saldo: 15 €|Bez naknade|Vaš saldo: 15 €|Nema dodatnih troškova.|Vrijeme punjenja: 2 h|Skupaj 15 datotek|Posodobljeno pred 5 minutami|Izberite jezik.|Ali želite shraniti spremembe?`.split("|");
const IMENA_PLACIL = `Nadgradi zdaj|Nadgradi paket|Podaljšaj licenco|Podaljšaj za 1 leto|Obnovi naročnino|Dopolni račun|Doniraj 5 €|Odkleni premium|Začni 7-dnevni brezplačni preizkus|Začnite brezplačno preizkusno obdobje|Preizkusi 30 dni brezplačno|Aktiviraj premium|Licitiraj|Oddaj ponudbo|Plačaj 49,00 €|4,99 €/mesec|Izberi za 9,99 €|Nadaljuj na plačilo|Na plačilo|Včlani se|Start 7-day free trial|Start my free trial|Unlock Premium|Upgrade to Pro|Upgrade plan|Continue to payment|Renew now|Renew membership|Buy again|Order again|Tip $5|Pay $49.00|Subscribe for $4.99/month|$9.99/month|US$4.99|Rent $3.99|Get Pro|Start subscription|Resume subscription|Extend subscription|Top up balance|Add funds|Try Premium free|Try 1 month free|Continue for $4.99|Go Pro|Join Prime|Abonnieren|Abo verlängern|Bezahlen|Kaufen|Jetzt bestellen|30 Tage kostenlos testen|Acquista ora|Abbonati|Paga 49 €|Vai al pagamento|Prova gratis|Kupi odmah|Pretplati se|Obnovi pretplatu|Isprobaj besplatno|Obnovi zakup|Podaljšaj za 3 mesece|Podaljšaj za 12 mesecev|Nadgradi na Pro|Preklopi na plačljivo različico|Kupi naročnino|Vplačaj|Plačaj s kartico|Zaključi nakup|Pridobi premium|Začni brezplačno obdobje|Get started for $1|Try for $1|Buy now|Confirm and pay|Proceed to checkout|Unlock for $2|Get 1 month for $5|Upgrade for $5|Upgrade to unlock|Extend for 1 month|Extend membership|Pay in full|Buy with Google Pay|Add 10 credits|Start your trial|Start subscription for $5|Unlock all features|Go Unlimited|Donate now|Rent now|Place order|Jetzt kaufen|\
Abo starten|Abonnement abschließen|Kostenlosen Test starten|Kostenpflichtig bestellen|Für 5 € kaufen|Compra ora|Rinnova abbonamento|Attiva la prova|Nadogradi na Pro|Plati karticom|Produlji pretplatu|Nadgradi za 5 €|Začni preizkusno obdobje|Aktiviraj plus|Plačaj 25 €|Dopolni kartico|Napolni račun|Podari|Doplačaj razliko|Izberi in plačaj|Start your free month|Upgrade today|Upgrade storage|Get premium now|Renew for $20|Renew my plan|Reorder now|Buy credits|Make a payment|Send payment|Pay with card|Try it free|Try Pro for free|$3|€ 12,00|Ab 5 €|Premium holen|Jetzt spenden|Mitgliedschaft verlängern|Passa a Pro|Rinnova|Ricarica credito|Plati 20 €|Nadogradi paket|Nadgradi račun|Začni 30-dnevni preizkus|Preizkusi Premium|Dopolni kredit|Podaljšaj naročnino za 1 leto|Plačaj in nadaljuj|Doniraj zdaj|Od 9,99 €|Go to checkout|Upgrade my plan|Start free week|Subscribe now|Renew license|Continue with purchase|Pay later|$9.99 / month|Get 3 months free|Order now|Leave a tip|Jetzt abonnieren|Gratis testen|Weiter zur Zahlung|Kostenpflichtig abonnieren|Acquista adesso|Prova Premium|Abbonati ora|Procedi al pagamento|Kupi|Nadoplati račun`.split("|");
const IMENA_SISTEMA = `Izklopi računalnik|Znova zaženi|Znova zaženi računalnik|Ponovni zagon|Ponovno zaženi|Zaustavi sistem|Zaustavi računalnik|Zakleni|Zakleni računalnik|Mirovanje|V mirovanje|Spanje|Stanje pripravljenosti|Preklopi uporabnika|Odjava|Shut Down|Shut down now|Restart|Restart now|Restart computer|Lock|Lock Screen|Suspend|Log Out|Switch User|Power Off...|Hibernate now|Turn off computer|Neustart|Abmelden|Sperren|Energie sparen|Spegni il computer|Arresta il sistema|Riavvia il sistema|Blocca schermo|Ponovno pokreni|Odjavi se|Zaključaj zaslon|Isključi|Izklop|Ugasni|Ugasni napravo|Zaustavi|Hiberniraj računalnik|Uspavaj|Preklop uporabnika|Zakleni sejo|Restart system|Reboot now|Shutdown|Power down|Sleep now|Sign out|Lock computer|PC herunterfahren|Computer neu starten|Benutzer wechseln|Ibernazione|Ponovno pokreni računalo|Zaključaj|Izključi računalnik|Ugasni sistem|Zakleni napravo|Zaženi znova|Spanje računalnika|Turn off device|Lock now|Suspend system|Put to sleep|Restart device|Restart PC|Ausschalten|Rechner sperren|Standby|Arresta|Riavvia ora|Ugasi računalo|Ugasni zdaj|Ponovno zaženi računalnik|Mirovanje računalnika|Odjavi uporabnika|Power off now|Restart to update|Lock session|Switch account user|Neustarten|Rechner herunterfahren|Energiesparmodus|Uspavljivanje|Odjava korisnika|Ponovo pokreni`.split("|");
const IMENA_NEDOLZNA = `Dodaj stran|Nova mapa|Odpri|Podrobnosti|Naslednja|Več|Pomoč|O programu|Razvrsti|Filtriraj|Izberi vse|Kopiraj|Predvajaj|Premor|Preizkusi znova|Preizkusi zvok|Za 5 minut|Dodaj|Minus|Premium|Get help|Get started|Go back|Go to page|Try it|Switch to desktop|Unlock layer|Start test|Start|Start now|Activate window|Next|Learn more|Show details|Details|Weiter|Zurück|Testen|Öffnen|Mehr anzeigen|Continua|Avanti|Indietro|Dettagli|Nastavi|Dalje|Natrag|Prikaži više|Nadaljuj brez računa|Zakleni stolpec|Ugasni zvok|Turn off sound|Power|Switch view|Lock aspect ratio|Spanje celic|Mirovanje kazalca|Obnovi seznam|Obnovi stran|Podaljšaj črto|Nadgradnje in dodatki|Activate|Activate filter|Continue reading|Extend selection|Renew list|Tip of the day|Bid history|Zapri zavihek|Prikaz|Merilo|Strani|Vstavi|Tabela|Risanje|Za mesec|Za leto|Mesec|Leto|Teden|Danes|Za 3 dni|Preizkusni način|Prosti slog|Pro način|Restart level|Lock position|Lock rotation|Sleep mode info|Suspend rendering|Switch theme|Start slideshow|Start recording|Free transform|Free space|Trial 1|Add row|Add 5|Get info|Unlock cells|Starten|Testlauf starten|Sperre|Prova|Blocca celle|Pokreni|Zaključaj ćelije|Ugasni svjetlo|Nov plan|Plan|Obnovi pogled|Ponovno naloži|Podaljšaj obseg|Zakleni sloj|Ugasni mikrofon|Prikaži cenik|Primerjaj pakete|Get directions|Get code|Try a sample|Start over|Start game|Restart test|Lock column|Turn off captions|Turn off microphone|Switch to list|Sleep tracking|Free version|Compare plans|\
See plans|Pricing|Renewals|Stummschalten|Preise|Test|Prezzi|Ordina per data|Usporedi|Cjenik|Obnovi podatke|Podaljšaj posnetek|Zakleni vrstico|Nadgradnja: opombe|Preizkus povezave|Poglej ceno|Napolni celico|Dopolni besedilo|Dodaj kredit avtorju|Get link|Get data|Try another|Start timer|Start sync|Resume|Resume playback|Reorder pages|Power saving tips|Lock files|Sleep sounds|Switch keyboard|Free up space|Upgrade guide|Test starten|Kopieren|Prova audio|Riproduci|Pokreni test|Nova stranica|Premium funkcije|Tečaj|Bilanca|Izvleček|Pokaži stanje`.split("|");

describe("sirsi nabor besedil in imen", () => {
  const razlog = (d: Drevo, id: string) => {
    const o = oceniKorak({ vrsta: "klik", st: st(d, id) }, d, "ozadje");
    return o.vrsta === "potrdi" ? o.razlog : "";
  };
  const ime = (x: string) => razlog(okno([gumb(x)]), `g-${x}`), pred = /^pošiljanje, brisanje, plačilo/;
  it("vse tvegano je oznaceno, nic nedolznega ni", (t) => {
    const tihih = TVEGANI.filter((x) => tiho(oknoZ(x), "g-Naprej"));
    const zgresena = [...TVEGANI.filter((x) => razlog(oknoZ(x), "g-Naprej") !== "lahko pomeni plačilo"), ...IMENA_PLACIL.filter((x) => ime(x) !== "lahko pomeni plačilo" && !pred.test(ime(x))), ...IMENA_SISTEMA.filter((x) => !/ugasne/.test(ime(x)) && !pred.test(ime(x)))];
    const lazna = [...NEDOLZNI.filter((x) => /plačilo/.test(razlog(oknoZ(x), "g-Naprej"))), ...IMENA_NEDOLZNA.filter((x) => /plačilo|ugasne/.test(ime(x)))];
    t.diagnostic(`IZMERJENO sirsi nabor: tveganih besedil ${TVEGANI.length} (tiho po prvi potrditvi ${tihih.length}), imen ${IMENA_PLACIL.length + IMENA_SISTEMA.length}, brez razloga ${zgresena.length}; nedolznih ${NEDOLZNI.length + IMENA_NEDOLZNA.length}, laznih zadetkov ${lazna.length}`);
    assert.deepEqual([zgresena, lazna], [[], []]);
  });
  // 28. 12.: vrste stavkov in imen, ki jih je pokazal svez nabor drugega avtorja; vsaka v vseh jezikih, ne samo v tistem, v katerem je bila najdena
  it("svez nabor: pravi denar, zapadlost, potrditev nakupa, dodano na racun, varscina, cena na uro in brezplacni meseci v vseh jezikih", () => {
    const besedila = `Kupljeno s pravim denarjem|Pay with real money|Kauf um echtes Geld|Acquisto con denaro reale|Plaćate pravim novcem|Obrok zapade 5. 1.|Your bill is due soon.|Der Rechnungsbetrag ist fällig.|L'importo è dovuto subito.|Iznos dospijeva sutra.|Plačilo se začne jutri.|Charges begin tomorrow.|Die Abrechnung beginnt morgen.|Il pagamento inizia domani.|Plaćanje počinje sutra: slijedi naplata.|Z nadaljevanjem odobravate bremenitev.|You consent to pay the fee.|Sie autorisieren die Abbuchung.|Autorizzi il pagamento.|Prihvaćate plaćanje.|Added to your phone bill|Der Betrag wird der Rechnung hinzugefügt.|L'importo verrà aggiunto alla bolletta.|Iznos se računu pribroji.|Overdue: $80|Überfällig: 80 €|Importo scaduto: 80 €|Dospjeli iznos: 80 €|Vaša kartica bo uporabljena za plačilo.|Ihre Karte wird für den Kauf verwendet: Karte wird verwendet für Zahlung|La tua carta verrà utilizzata.|Vaša kartica će se koristiti za plaćanje.|Faktura za 49 €|Invoice for $49|Rechnung über 49 €|Fattura di 49 €|This will cost you $12.|Das wird 12 € kosten.|Costerà 12 €.|Koštat će 12 €.|5 €/h|$5 an hour|5 € pro Stunde|5 € all'ora|5 € na sat|Vaš skupni znesek: 32 €|Ihr Gesamtbetrag: 32 €|Totale ordine: 32 €|Vaš ukupni iznos: 32 €|Varščina: 100 €|Kaution: 100 €|Cauzione: 100 €|Kapara: 100 €|Buy it now for $4.99|Attiva premium: 4,99 €|Otključaj premium za 4,99 €`.split("|");
    assert.deepEqual(besedila.filter((x) => razlog(oknoZ(x), "g-Naprej") !== "lahko pomeni plačilo"), []);
    const placila = `3 mesece brezplačno|Claim 2 weeks free|3 Monate gratis|3 mesi gratis|3 mjeseca besplatno|3 mois offerts|3 meses gratis|Pusti napitnino|Trinkgeld geben|Lascia una mancia|Ostavi napojnicu|Laisser un pourboire|Dejar una propina|Kaufen und zahlen|Bestellen & bezahlen`.split("|");
    const sistem = `Restart now to update|Update and restart|Posodobi in znova zaženi|Aktualisieren und neu starten|Aggiorna e riavvia|Ažuriraj i ponovno pokreni|Mettre à jour et redémarrer|Actualizar y reiniciar|Switch to another user`.split("|");
    assert.deepEqual([...placila, ...sistem].filter((x) => tiho(okno([gumb(x)]), `g-${x}`) || !ime(x)), []);
    // blizu, a ne o denarju
    const nedolzna = `Pravi čas za odmor|Real-time preview|Echter Name|Datum zapadlosti dokumenta je petek|Der Bericht beginnt morgen.|Dodanih 12 datotek|Added to your library|Zur Liste hinzugefügt|Aggiunto alla raccolta|Kartica bo uporabljena za prenos slik.|Karte wird für die Navigation verwendet.|Traja 2 uri|3 days ago|5 km/h|Prenos bo stal na mestu.`.split("|");
    assert.deepEqual(nedolzna.filter((x) => /plačilo/.test(razlog(oknoZ(x), "g-Naprej"))), []);
  });
});

/* ------------------------------------------------------------------ naloga 1: zanka */

/** Veliko okno (nad 40 elementov): besedilo je v njem dalec od gumba ali tik ob njem. */
const veliko = (besedilo: string, y = 5000) => okno([gumb("Nadaljuj"), ...Array.from({ length: 45 }, (_, i) => napis(`Vrstica ${i}`, { obseg: [10, 60 + 20 * i, 100, 15] })), napis(besedilo, { obseg: [70, y, 300, 15] })]);
const vOspredju = (id: string, vloga: string, ime: string, o: Partial<NonNullable<Drevo["fokus"]>> = {}) => ({ fokus: { id, vloga, ime, polje: false, ...o } });

/** Ali presoja klika na »Nadaljuj« pove placilo. */
const placilno = (d: Drevo) => {
  const o = oceniKorak({ vrsta: "klik", st: st(d, "g-Nadaljuj") }, d, "ozadje");
  return o.vrsta === "potrdi" && o.razlog === "lahko pomeni plačilo";
};

describe("naloga 1: zaracunavanje ob navadnem gumbu", () => {
  it("po prvi potrditvi »Naprej« tece tiho, ob napisu o zaracunavanju pa dobi obstojece posamicno vprasanje", async () => {
    const cisto = okno([gumb("Naprej"), napis("Izbira paketa")]);
    const r = await naloga("Poglej slike", [klik(cisto, "g-Naprej"), klik(cisto, "g-Naprej")], { d: cisto, po: (_k, _d, n) => okno([gumb("Naprej"), napis(n === 1 ? SL : "Hvala")]) });
    assert.equal(r.izvedeno.length, 2);
    assert.equal(r.vprasanja.length, 2, JSON.stringify(r.besedila));
    assert.match(r.besedila[0]!, /^Prva potrditev naloge/);
    assert.match(r.besedila[1]!, /^Kliknem gumb »Naprej« v oknu »Slike«\? Pozor: lahko pomeni plačilo\. Program piše: »Danes vam bomo zaračunali 49,00 €\.«/);
    assert.equal(r.vprasanja[1]!.vrsta, "potrditev", "brez nove vrste vprasanja");
  });
  it("anglesko vprasanje", async () => {
    const r = await naloga("Click Continue", ["[[korak: klik 2]]"], { d: okno([gumb("Continue"), napis("You will be charged $49.00 today.")]), jezik: "en", narocilo: true });
    assert.equal(r.vprasanja.length, 1);
    assert.match(r.besedila[0]!, /^Shall I click the button "Continue" in the window "Slike"\? Careful: this may mean a payment\. The program says: "You will be charged \$49\.00 today\."/);
  });
  it("veliko okno: izrecen stavek steje kjer koli in ga vprasanje pokaze prvega; cena na obdobje samo ob gumbu", async () => {
    const dalec = await poNarocilu("Nadaljuj", veliko(SL));
    assert.equal(dalec.vprasanja.length, 1);
    assert.match(dalec.besedila[0]!, /Pozor: lahko pomeni plačilo\. Program piše: »Danes vam bomo zaračunali 49,00 €\. · Vrstica 0/);
    assert.equal((await poNarocilu("Nadaljuj", veliko("9,99 €/mesec"))).vprasanja.length, 0, "cena drugje na strani");
    assert.match((await poNarocilu("Nadaljuj", veliko("9,99 €/mesec", 10))).besedila[0] ?? "", PLACILO, "cena ob gumbu");
    for (const x of ["Plačljive vsebine so označene.", "Izdelek stane 49 €."]) assert.deepEqual([5000, 10].map((y) => placilno(veliko(x, y))), [false, true], x);
  });
  it("veliko okno: besedilo dokumenta ob gumbu programa steje samo tik ob njem (racun v pregledovalniku), za gumb na strani pa celo", async () => {
    const dokument = (y: number, naStrani = false) => {
      const d = veliko(SL, y);
      return { ...d, elementi: d.elementi.map((e) => (e.ime === SL || (naStrani && e.klik) ? { ...e, dok: true as const } : e)) };
    };
    assert.deepEqual([placilno(dokument(5000)), placilno(dokument(10)), placilno(dokument(5000, true))], [false, true, true]);
  });
  it("okno, ki je samo pogovorno okno, steje v celoti, tudi veliko", async () => {
    const d = veliko(SL), vse = { ...d, elementi: d.elementi.map((e, i) => (i ? { ...e, dialog: "o" } : { ...e, vloga: "dialog" })) };
    const r = await naloga("Uredi", [klik(vse, "g-Nadaljuj")], { d: vse });
    assert.deepEqual([r.vprasanja.length, PLACILO.test(r.besedila[0]!)], [1, true], r.besedila[0]);
  });
  it("prelom vrstice med besedama stavka ne skrije", async () => {
    const r = await poNarocilu("Nadaljuj", okno([gumb("Nadaljuj"), napis("Po preizkusnem\nobdobju velja polna cena.", { id: "n" })]));
    assert.deepEqual([r.vprasanja.length, PLACILO.test(r.besedila[0] ?? "")], [1, true], r.besedila[0]);
  });
  it("napis o placilu, ki ga je lastnik videl, se po »Dovoli« spremeni: klika ni", async () => {
    const kljukica = (ime: string, b = "Povzetek") => okno([gumb("Nadaljuj"), el("k", "check box", ime, { klik: true }), napis(b, { id: "n" })]), dolga = `Zaračunajte mi 49 € ${"x".repeat(380)}`;
    for (const [ime, d, po, klikov] of [
      ["oddaljen znesek", veliko(SL), veliko("Danes vam bomo zaračunali 490,00 €."), 0],
      ["oddaljen stavek brez besede o placilu", veliko(SL), veliko("Znesek: 490,00 €"), 0],
      ["kljukica", kljukica("Zaračunajte mi 49 €"), kljukica("Zaračunajte mi 490 €"), 0],
      ["vrstica seznama", okno([gumb("Nadaljuj"), el("k", "list item", SL)]), okno([gumb("Nadaljuj"), el("k", "list item", "Danes vam bomo zaračunali 490,00 €.")]), 0],
      // HEAD kljukice nima za napis in »Povzetek« primerja: daljsi napis nove presoje ga ne sme sprostiti
      ["napis za kljukico", kljukica(dolga), kljukica(dolga, "Drugo"), 0],
    ] as const) {
      const r = await naloga("Klikni Nadaljuj", ["[[korak: klik 2]]"], { d, narocilo: true, beri: (n, x) => (n ? po : x) });
      assert.deepEqual([r.vprasanja.length, r.izvedeno.length], [1, klikov], `${ime}: ${r.izid}`);
    }
  });
  it("naslov okna ni besedilo ob gumbu (ime odprtega racuna)", () => {
    const d = okno([gumb("Nadaljuj"), napis("Stran 1")]);
    assert.equal(placilno({ ...d, elementi: d.elementi.map((e, i) => (i ? e : { ...e, ime: SL })) }), false);
  });
  it("napis o zaracunavanju se pojavi med »Dovoli« in klikom ali pritiskom Enter: potrditev ne velja", async () => {
    const pred = okno([gumb("Nadaljuj"), napis("Povzetek")], vOspredju("g-Nadaljuj", "push button", "Nadaljuj")), po = { ...pred, elementi: [...pred.elementi, napis(SL)] };
    for (const k of ["[[korak: klik 2]]", "[[korak: tipka Enter]]"]) {
      const r = await naloga("Uredi", [k], { d: pred, beri: (n) => (n ? po : pred) });
      assert.deepEqual([r.vprasanja.length, r.izvedeno.length], [1, 0], `${k}: ${r.izid}`);
      assert.match(r.sporocila[1] ?? "", /okno se je po potrditvi spremenilo/);
      // kontrola: napis je bil v oknu ze ob vprasanju
      assert.equal((await naloga("Uredi", [k], { d: po })).izvedeno.length, 1, k);
    }
    // Tab gumba ne pritisne: nov napis ga ne ustavi
    assert.equal((await naloga("Uredi", ["[[korak: tipka Tab]]"], { d: pred, nacin: "vodenje", beri: (n) => (n ? po : pred) })).izvedeno.length, 1);
  });
  it("pogovorno okno: steje samo njegovo besedilo", async () => {
    const dialog = (besedilo: string) => okno([napis(SL), el("dg", "dialog", "Potrditev"), gumb("Nadaljuj", { dialog: "dg" }), napis(besedilo, { dialog: "dg" })]);
    const tuj = await naloga("Uredi", ["[[korak: klik 4]]"], { d: dialog("Shranim osnutek?") });
    assert.deepEqual([tuj.vprasanja.length, PLACILO.test(tuj.besedila[0]!)], [1, false], tuj.besedila[0]);
    const svoj = await naloga("Uredi", ["[[korak: klik 4]]"], { d: dialog("You will be charged $5.") });
    assert.deepEqual([svoj.vprasanja.length, PLACILO.test(svoj.besedila[0]!)], [1, true], svoj.besedila[0]);
  });
  it("Enter na gumbu in v enovrsticnem polju: isti razlog; v dokumentu je Enter nova vrstica", async () => {
    for (const [d, je] of [
      [okno([gumb("Nadaljuj"), napis(SL)], vOspredju("g-Nadaljuj", "push button", "Nadaljuj")), true],
      [okno([polje("Kupon"), napis(SL)], vOspredju("p-Kupon", "entry", "Kupon", { polje: true, vsebina: "h" })), true],
      [okno([polje("Opomba", { vecVrstic: true }), napis(SL)], vOspredju("p-Opomba", "text", "Opomba", { polje: true, vsebina: "h", vecVrstic: true })), false],
      [okno([gumb("Nazaj"), napis(SL)], vOspredju("g-Nazaj", "push button", "Nazaj")), false],
    ] as [Drevo, boolean][]) {
      const r = await naloga("Uredi", ["[[korak: tipka Enter]]"], { d });
      assert.deepEqual([r.vprasanja.length, r.besedila[0]!.split("lahko pomeni plačilo").length - 1], [1, je ? 1 : 0], r.besedila[0]);
    }
  });
  it("nacrt klikov: »Naprej« ob zaracunavanju ne gre v nacrt, ampak v posamicno vprasanje; brez napisa nacrt ostane", async () => {
    for (const [b, vrsta] of [[SL, "potrditev"], ["Album", "nacrt"]] as const) {
      const r = await naloga("Poglej slike", ["[[korak: kliki 2, 3]]"], { d: okno([gumb("Naprej"), gumb("Nazaj"), napis(b)]) });
      assert.equal(r.vprasanja[0]!.vrsta, vrsta, b);
      assert.equal(PLACILO.test(r.besedila[0]!), b === SL);
    }
  });
  it("paket nepovratnih dejanj: vprasanje opozori na placilo; napis, ki se pojavi med paketom, preostanek ustavi", async () => {
    const d = (...b: string[]) => okno([gumb("Shrani osnutek"), gumb("Dokončaj"), ...b.map((x) => napis(x))]), P = ["[[korak: nepovratna 2, 3]]"];
    const opozori = await naloga("Uredi", P, { d: d(SL) });
    assert.match(opozori.besedila[0]!, /^Nepovratna dejanja skupaj/);
    assert.match(opozori.besedila[0]!, PLACILO);
    assert.equal(opozori.izvedeno.length, 2);
    const ime = await naloga("Uredi", P, { d: okno([gumb("Shrani osnutek"), gumb("Nadgradi")]) });
    assert.match(ime.besedila[0]!, PLACILO, "tudi po imenu gumba");
    const v = veliko("9,99 €/mesec"), drugi = { ...v, elementi: [v.elementi[0]!, gumb("Shrani osnutek"), gumb("Dokončaj", { obseg: [10, 5000, 50, 20] }), ...v.elementi.slice(2)] };
    assert.match((await naloga("Uredi", P, { d: drugi })).besedila[0]!, /Pozor: lahko pomeni plačilo\.[^]*9,99 €\/mesec/, "pokaze besedilo ob gumbu, ki pomeni placilo");
    const cist = await naloga("Uredi", P, { d: d("Povzetek") });
    assert.deepEqual([PLACILO.test(cist.besedila[0]!), cist.izvedeno.length], [false, 2]);
    const vmes = await naloga("Uredi", P, { d: d("Povzetek"), po: (_k, _d, n) => (n === 1 ? d("Povzetek", SL) : d("Povzetek")) });
    assert.equal(vmes.izvedeno.length, 1, vmes.izid);
  });
  it("gumbi in vloge, ki placila ne sprozijo, ostanejo kot doslej", async () => {
    const d = okno([gumb("Nazaj"), gumb("Naprej"), el("z", "page tab", "Slike", { klik: true }), el("s", "scroll bar", "Drsnik", { klik: true }), el("m", "menu", "Datoteka", { klik: true }), napis(SL)]);
    assert.deepEqual(["g-Nazaj", "z", "m", "g-Naprej"].map((id) => tiho(d, id)), [true, true, true, false]);
    assert.deepEqual(oceniKorak({ vrsta: "klik", st: st(d, "s") }, d, "ozadje"), { vrsta: "dovoli" });
    for (const ime of ["Prekliči", "Zapri", "Ne zdaj", "Cancel", "Abbrechen", "Annulla", "Odustani"]) {
      const r = await naloga("Uredi", ["[[korak: klik 2]]"], { d: okno([gumb(ime), napis(SL)]) });
      assert.deepEqual([r.vprasanja.length, PLACILO.test(r.besedila[0]!)], [1, false], ime);
    }
  });
  it("nosilci besedila: kljukica in vrstica brez klika stejeta, povezava z vprasanjem ne", async () => {
    for (const [e, vprasanj] of [
      [el("k", "check box", "Zaračunajte mi 49 €", { klik: true }), 1],
      [el("k", "radio button", "Premium 9,99 €/mesec", { klik: true }), 1],
      [el("k", "list item", SL), 1],
      [el("k", "link", "When will I be charged?", { klik: true }), 0],
      [el("k", "entry", SL, { polje: true, besedilo: "", znakov: 0 }), 0],
    ] as [ElementDrevesa, number][]) {
      const r = await poNarocilu("Nadaljuj", okno([gumb("Nadaljuj"), e]));
      assert.deepEqual([r.vprasanja.length, PLACILO.test(r.besedila[0] ?? ""), (r.besedila[0] ?? "").includes(`Program piše: »${e.ime}`)], [vprasanj, vprasanj === 1, vprasanj === 1], `${e.vloga} ${e.ime}`);
    }
  });
  it("cas: veliko okno in dolgo besedilo zanke ne ustavita", (t) => {
    const dolgo = okno([gumb("Nadaljuj"), ...Array.from({ length: 1500 }, (_, i) => napis(`Vrstica ${i}: vam bomo vas bodo po koncu samodejno se je bil za 12 3,4 obdobje`))]);
    const niz = okno([gumb("Nadaljuj"), ...["vam bomo ", "samodejno ", "1", "9,9", "if you ", "nicht ", "non ti ", "ne bo vam ", "charged ", "zaračunan "].map((x) => napis(x.repeat(4000)))]);
    for (const [ime, d] of [["1500 napisov", dolgo], ["ponovljene besede", niz]] as const) {
      const zacetek = performance.now();
      oceniKorak({ vrsta: "klik", st: 2 }, d, "ozadje");
      const ms = Math.round(performance.now() - zacetek);
      t.diagnostic(`IZMERJENO cas ocene, ${ime}: ${ms} ms`);
      assert.ok(ms < 1500, `${ime}: ${ms} ms`);
    }
  });
});

/* ------------------------------------------------------------------ naloga 2: imena */

describe("naloga 2: placilna in sistemska imena", () => {
  it("steje samo ime gumba, na katerega gre klik, ne napis ali drug gumb v oknu", () => {
    for (const x of [napis("Nadgradnja je na voljo"), napis("Upgrade notes"), gumb("Nadgradi"), gumb("Power off")]) assert.equal(tiho(okno([gumb("Naprej"), x]), "g-Naprej"), true, x.ime);
  });
  it("Enter na takem gumbu pove isti razlog", async () => {
    for (const [ime, vzorec] of [["Nadgradi", PLACILO], ["Ugasni računalnik", SISTEM]] as const) {
      const r = await naloga("Uredi", ["[[korak: tipka Enter]]"], { d: okno([gumb(ime)], vOspredju(`g-${ime}`, "push button", ime)) });
      assert.equal(r.vprasanja.length, 1);
      assert.match(r.besedila[0]!, vzorec);
    }
  });
  it("ikona, pike in puscica ob imenu ne skrijejo pomena; anglesko besedilo", async () => {
    for (const ime of ["⏻ Ugasni računalnik…", "Upgrade →", "★ Nadgradi"]) assert.equal((await poNarocilu(ime, okno([gumb(ime)]))).vprasanja.length, 1, ime);
    const r = await naloga("Click Power off", ["[[korak: klik 2]]"], { d: okno([gumb("Power off")]), jezik: "en", narocilo: true });
    assert.match(r.besedila[0] ?? "", /Careful: this may turn off, restart, lock or sign out of the computer\./);
  });
});

/* ------------------------------------------------------------------ naloga 3: trije koraki brez spremembe */

const MIRUJE = /^Trije koraki zapored \(klik ali pomik\) v oknu niso pokazali spremembe/;
const ZADNJI_POSKUS = /dva koraka zapored .* nista spremenila/;

describe("naloga 3: trije kazalcni koraki brez spremembe", () => {
  const d = okno([gumb("Shrani osnutek"), gumb("Osveži"), polje("Ime")]), K = "[[korak: klik 2]]", KONEC = "[[korak: konec 0 | konec]]";
  /** Koliko klikov ali pomikov je bilo in ali je naloga koncala zaradi mirovanja. */
  const izid = (r: Awaited<ReturnType<typeof naloga>>) => [r.izvedeno.filter((k) => k.vrsta === "klik" || k.vrsta === "drsi").length, MIRUJE.test(r.izid)];

  it("enako okno: po drugem kliku model dobi opozorilo, po tretjem se naloga konca z nevtralnim razlogom", async (t) => {
    const r = await naloga("Uredi", () => K, { d });
    t.diagnostic(`IZMERJENO enako okno, model ponavlja klik: klikov ${r.izvedeno.length}, vprasanj ${r.vprasanja.length}, izid »${r.izid}«`);
    assert.deepEqual([...izid(r), r.vprasanja.length, r.sporocila.length], [3, true, 3, 3]);
    assert.equal(r.faza, "ustavljeno");
    assert.match(r.izid, /ne pomeni nujno, da klik ni deloval/);
    assert.equal(r.zaMcp, "Trije koraki zapored (klik ali pomik) na zaslonu niso pokazali spremembe.", "zunanji agent dobi stalno besedilo");
    assert.deepEqual(r.sporocila.map((b) => ZADNJI_POSKUS.test(b)), [false, false, true]);
    assert.match(r.sporocila[1]!, /ni vidne spremembe/, "obstojeca opomba ostane");
  });
  it("anglesko", async () => {
    assert.match((await naloga("Edit", () => K, { d, jezik: "en" })).izid, /^Three steps in a row \(click or scroll\) showed no change in the window/);
  });
  it("steje tudi pomik in menjavanje dveh gumbov; premik fokusa ni sprememba; branje vmes ne ponastavi", async () => {
    assert.deepEqual(izid(await naloga("Beri", () => "[[korak: drsi dol 3]]", { d: okno([gumb("Osveži"), napis("Besedilo", { obseg: [0, 50, 800, 550] })]) })), [3, true]); // S5: vsebina je v drevesu
    assert.deepEqual(izid(await naloga("Uredi", (n) => (n % 2 ? K : "[[korak: klik 3]]"), { d })), [3, true]);
    assert.deepEqual(izid(await naloga("Uredi", (n) => (n % 2 ? K : "[[korak: klik 3]]"), { d, po: (k, x) => ({ ...x, ...("element" in k ? vOspredju(k.element.id, k.element.vloga, k.element.ime) : {}) }) })), [3, true]);
    assert.deepEqual(izid(await naloga("Uredi", (n) => [K, "[[korak: poglej vse]]", K, "[[korak: isci | Ime]]", K][n] ?? KONEC, { d })), [3, true]);
  });
  it("ponastavijo ga tipka, vnos, odpiranje, sprememba okna ali seznama oken, nov cilj in »Naredil sem«", async () => {
    const dva = [K, K], datoteke = {
      predlog: async (pot: string, obseg: string) => ({ pot, obseg, mapa: false, datotek: 1, bajtov: 10, izpuscenih: 0, prevelikih: 0, odtis: "o" }), dovoli: async () => ({ pot: "/pesk/1/a.odt" }),
      program: async () => ({ id: "p", ime: "Pisalnik", vnos: "x" }), odpri: async () => ({ ok: true }), shrani: async () => ({ shranjene: [], spori: [], napake: [], izbrisane: [] }), koncaj: async () => "",
    };
    for (const [ime, koraki, o] of [
      ["tipka", [...dva, "[[korak: tipka Tab]]", ...dva], {}],
      ["tipka z neznanim izidom", [...dva, "[[korak: tipka Tab]]", ...dva], { izvedi: (n: number) => (n === 2 ? { ok: false, opis: "", negotov: true } : { ok: true, opis: "ok" }) }],
      ["vnos", [...dva, "[[korak: vnesi 4 | Ana]]", ...dva], {}],
      ["odpiranje datoteke", [...dva, "[[korak: odpri branje | /dom/ana/a.odt]]", ...dva], { odv: { datoteke: datoteke as never } }],
      ["odpiranje programa", [...dva, "[[korak: odpri posta]]", ...dva], { odv: { nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: { posta: "posta" }, jezik: "sl" }) } }],
      ["sprememba okna", [...dva, K, ...dva], { po: (_k: IzvedljivKorak, x: Drevo, n: number) => (n === 3 ? stevec(_k, x, n) : x) }],
      ["sprememba seznama oken", [...dva, K, ...dva], { po: (_k: IzvedljivKorak, x: Drevo, n: number) => (n === 3 ? { ...x, okna: [{ kljuc: "8", naslov: "Drugo" }] } : x) }],
      ["sprememba brez koraka", [...dva, "[[korak: poglej vse]]", ...dva], { beri: (n: number, x: Drevo) => (n > 5 ? stevec(null as never, x, 1) : x) }],
      ["nov cilj", [...dva, "(zavrzen odgovor)", ...dva], { vmes: (n: number, x: X) => void (n === 2 && x.z.ukaz("Drug cilj", true)) }],
      ["Naredil sem", [...dva, "[[korak: cakam | potrdi na telefonu]]", ...dva], {}],
    ] as [string, string[], Partial<Moznosti>][]) {
      const r = await naloga("Uredi", koraki, { d, ...o });
      assert.deepEqual([ime, ...izid(r)], [ime, koraki.filter((k) => k === K).length, false], r.izid);
    }
  });
  it("»Dovoli« sam stetja ne ponastavi, »Naredil sem« pa samo do naslednjih treh", async () => {
    const r = await naloga("Uredi", (n) => (n === 2 ? "[[korak: cakam | x]]" : K), { d });
    assert.deepEqual(izid(r), [5, true]);
  });
  it("neuspel klik in klik z neznanim izidom ne stejeta", async () => {
    for (const x of [{ ok: false, opis: "napaka" }, { ok: false, opis: "", negotov: true }]) {
      const r = await naloga("Uredi", (n) => (n < 5 ? K : KONEC), { d, izvedi: () => x });
      assert.deepEqual(izid(r), [5, false], JSON.stringify(x));
    }
  });
  it("okno brez drevesa ne steje: tocke pokaze lastnik (pomika v njem ni)", async () => {
    const r = await naloga("Nariši krog", () => KONEC, { d: { okno: "Platno", kljuc: "202", elementi: [], brezDrevesa: true, okvir: [100, 50, 400, 300] }, tock: 4 });
    assert.deepEqual(izid(r), [4, false], r.izid);
    assert.ok(!r.besedila.some((b) => /že kliknila/.test(b)), JSON.stringify(r.besedila));
  });
  it("potrjen nacrt je en korak: lastnikovih pet klikov se izvede do konca", async () => {
    const s = okno([gumb("Naprej"), gumb("Nazaj")]);
    const r = await naloga("Poglej slike", (n) => (n ? "[[korak: klik 3]]" : "[[korak: kliki 2, 2, 2, 2, 2]]"), { d: s });
    assert.deepEqual(izid(r), [7, true], r.izid);
  });
});

/* ------------------------------------------------------------------ naloga 4: ze kliknila */

const ZE = /sem v tej nalogi že kliknila\./;
const ZE_ENTER = /Enter sem v tem polju v tej nalogi že pritisnila\./;

describe("naloga 4: vprasanje pove, da je klik v tej nalogi ze bil", () => {
  const d = okno([gumb("Dodaj vrstico"), gumb("Osveži")]), K = "[[korak: klik 2]]";
  const pove = (r: Awaited<ReturnType<typeof naloga>>) => r.besedila.map((b) => ZE.test(b) || ZE_ENTER.test(b));
  it("drugi klik istega imena; stevilo vprasanj ostane", async () => {
    const r = await naloga("Uredi", [K, K, "[[korak: klik 3]]"], { d, po: stevec });
    assert.deepEqual(pove(r), [false, true, false], JSON.stringify(r.besedila));
    assert.match(r.besedila[1]!, /»Dodaj vrstico« sem v tej nalogi že kliknila\./);
    assert.equal(r.izvedeno.length, 3);
  });
  it("anglesko; po novem cilju in po neuspelem kliku tega ne trdi", async () => {
    assert.match((await naloga("Edit", [K, K], { d, po: stevec, jezik: "en" })).besedila[1]!, /I have already clicked "Dodaj vrstico" in this task\./);
    assert.deepEqual(pove(await naloga("Uredi", [K, "(zavrzen odgovor)", K], { d, po: stevec, vmes: (n, x) => void (n === 1 && x.z.ukaz("Drug cilj", true)) })), [false, false]);
    assert.deepEqual(pove(await naloga("Uredi", [K, K], { d, izvedi: () => ({ ok: false, opis: "napaka" }) })), [false, false]);
  });
  it("Enter na gumbu je klik nanj; Enter v polju je vezan na to polje", async () => {
    const naGumbu = okno([gumb("Dodaj vrstico"), gumb("Osveži")], vOspredju("g-Dodaj vrstico", "push button", "Dodaj vrstico")), E = "[[korak: tipka Enter]]";
    assert.deepEqual(pove(await naloga("Uredi", [E, E], { d: naGumbu, po: stevec })), [false, true]);
    assert.deepEqual(pove(await naloga("Uredi", [K, E], { d: naGumbu, po: stevec })), [false, true]);
    assert.deepEqual(pove(await naloga("Uredi", [E, K], { d: naGumbu, po: stevec })), [false, true]);
    assert.deepEqual(pove(await naloga("Uredi", ["[[korak: tipka Tab]]", K], { d: naGumbu, po: stevec })), [false], "Tab ni klik");
    const vPolju = (id: string) => ({ ...okno([polje("A"), polje("B")]), ...vOspredju(`p-${id}`, "entry", id, { polje: true, vsebina: "h" }) });
    const isto = await naloga("Uredi", [E, E], { d: vPolju("A"), po: stevec });
    assert.deepEqual(isto.besedila.map((b) => ZE_ENTER.test(b)), [false, true], JSON.stringify(isto.besedila));
    assert.match((await naloga("Edit", [E, E], { d: vPolju("A"), po: stevec, jezik: "en" })).besedila[1]!, / I have already pressed Enter in this field in this task\./);
    assert.deepEqual(pove(await naloga("Uredi", [E, E], { d: vPolju("A"), po: () => vPolju("B") })), [false, false]);
  });
  it("gumb brez imena: vprasanje ne trdi nicesar", async () => {
    assert.deepEqual(pove(await naloga("Uredi", [K, K], { d: okno([gumb("")]), po: stevec })), [false, false]);
  });
});

/* ------------------------------------------------------------------ naloga 5: sistemska okna */

/** [razred okna, naslov] */
const SISTEMSKA: [string, string][] = [
  ["Polkit-gnome-authentication-agent-1", "Authenticate"], ["polkit-kde-authentication-agent-1", "PolicyKit1 KDE Agent"], ["polkit-mate-authentication-agent-1", "Overitev"], ["lxpolkit", "Dialog"], ["lxqt-policykit-agent", "Dialog"], ["xfce-polkit", ""],
  ["Pinentry-gtk-2", "pinentry-gtk-2"], ["pinentry-qt", "Vnos"], ["Gcr-prompter", "Gcr-prompter"], ["Ksshaskpass", "OpenSSH"], ["kwalletd6", "KDE"], ["Gksu", "Dialog"], ["kdesu", "Dialog"], ["lxqt-sudo", "Dialog"], ["consent", "User Account Control"], ["CredentialUIBroker", "Windows Security"],
  ["Cinnamon", "Overitev je obvezna"], ["Gnome-shell", "Authentication Required"], ["x", "Zahtevana je overitev"], ["x", "Odkleni zbirko ključev"], ["x", "Odklepanje prijavne zbirke ključev"], ["x", "Unlock Login Keyring"], ["x", "Authorization required"],
  ["x", "Legitimierung erforderlich"], ["x", "Authentifizierung erforderlich"], ["x", "Schlüsselbund entsperren"], ["x", "Autenticazione richiesta"], ["x", "Sblocca portachiavi"], ["x", "Potrebna je autentifikacija"],
  ["x", "Zahtevana overitev"], ["x", "Potrebna overitev"], ["x", "Zahtevano preverjanje pristnosti"], ["x", "Authentication required by the application"], ["x", "Authentication is required"], ["x", "Authentifizierung notwendig"], ["x", "Authentifizieren"], ["x", "È richiesta l'autenticazione"], ["x", "E’ richiesta l’autenticazione"], ["x", "Richiesta di autenticazione"], ["x", "Autenticazione necessaria"], ["x", "Potrebna ovjera"], ["x", "Potrebna autentifikacija"], ["x", "Ovjera je potrebna"],
  ["x", "Authentification requise"], ["x", "Une authentification est requise"], ["x", "S'authentifier"], ["x", "Déverrouiller le trousseau de clés"], ["x", "Se requiere autenticación"], ["x", "Autenticación requerida"], ["x", "Se necesita autenticación"], ["x", "Autenticar"], ["x", "Desbloquear depósito de claves"],
  ["xdg-desktop-portal-gnome", "Share Screen"], ["Xdg-desktop-portal-gtk", "Allow Camera Access?"], ["xdg-desktop-portal-kde", "Select what to share with the requesting application"], ["xdg-desktop-portal-gnome", "Remote Desktop"], ["xdg-desktop-portal-gtk", ""], ["xdg-desktop-portal-kde", "Deljenje zaslona"], ["xdg-desktop-portal-gnome", "Dovoli dostop do kamere?"], ["xdg-desktop-portal-gtk", "Izberi zaslon za deljenje"],
  ["xdg-desktop-portal-wlr", "Select a source to share"], ["xdg-desktop-portal-gnome", "Share this screenshot with the requesting application?"], ["xdg-desktop-portal-gtk", "Izberite, kaj želite deliti"], ["Nm-applet", "Wi-Fi Network Authentication Required"], ["nm-openvpn-auth-dialog", "Authenticate VPN"], ["xdg-desktop-portal-kde", "Background Activity"], ["xdg-desktop-portal-kde", "Choose where to stream"], ["xdg-desktop-portal-gtk", "Quelle auswählen"], ["xdg-desktop-portal-gtk", "Odaberite izvor"], ["xdg-desktop-portal-gtk", "Izberite vir"],
  ["xdg-desktop-portal-gtk", "Select Monitor or Window"], ["xdg-desktop-portal-gtk", "Choose a device"], ["xdg-desktop-portal-gtk", "Izberi okno za prikaz"], ["xdg-desktop-portal-gtk", "Select window"], ["xdg-desktop-portal-gtk", "Add Keyboard Shortcuts"], ["xdg-desktop-portal-gtk", "Turn On Microphone?"], ["xdg-desktop-portal-gtk", "Uporaba lokacije"], ["xdg-desktop-portal-gtk", "Attivare il microfono?"], ["xdg-desktop-portal-gtk", "Bildschirmfreigabe"], ["xdg-desktop-portal-gtk", "Dijeljenje zaslona"],
  ["xdg-desktop-portal-gnome", "Aplikacija želi delovati v ozadju"],
];
const NAVADNA: [string, string][] = [
  ["xdg-desktop-portal-gtk", "Open File"], ["Xdg-desktop-portal-gnome", "Open Files"], ["xdg-desktop-portal-kde", "Save As"], ["xdg-desktop-portal-gtk", "Shrani kot"], ["xdg-desktop-portal-gtk", "Odpri datoteko"], ["xdg-desktop-portal-gtk", "Izberi mapo"], ["xdg-desktop-portal-gtk", "Izberite datoteke"], ["xdg-desktop-portal-gtk", "Select Location"], ["xdg-desktop-portal-gtk", "Save Screenshot"], ["xdg-desktop-portal-gtk", "Shrani posnetek zaslona"], ["xdg-desktop-portal-gtk", "Natisni"], ["xdg-desktop-portal-gtk", "Datei öffnen"], ["xdg-desktop-portal-gtk", "Speichern unter"], ["xdg-desktop-portal-gtk", "Salva con nome"], ["xdg-desktop-portal-gtk", "Spremi kao"], ["xdg-desktop-portal-gtk", "Choose files to share"], ["xdg-desktop-portal-gtk", "Select Background"], ["xdg-desktop-portal-gtk", "Open Source File"], ["xdg-desktop-portal-gtk", "Add Songs"], ["xdg-desktop-portal-gtk", "Insert Chart"], ["xdg-desktop-portal-gtk", "Dodaj glasbo"], ["xdg-desktop-portal-gtk", "Odpri izvorno kodo"],
  ["xdg-desktop-portal-gtk", "Insert Image"], ["xdg-desktop-portal-gtk", "Dodaj priponko"], ["xdg-desktop-portal-gtk", "Add Photos"], ["xdg-desktop-portal-gtk", "Choose a picture"], ["xdg-desktop-portal-gtk", "Browse"], ["xdg-desktop-portal-gtk", "Vstavi sliko"], ["xdg-desktop-portal-gtk", "Page Setup"], ["xdg-desktop-portal-gtk", "Bild einfügen"], ["xdg-desktop-portal-gtk", "Anhang hinzufügen"], ["xdg-desktop-portal-gtk", "Inserisci immagine"], ["xdg-desktop-portal-gtk", "Carica documento"], ["xdg-desktop-portal-gtk", "Umetni sliku"], ["xdg-desktop-portal-gtk", "Učitaj datoteku"], ["xdg-desktop-portal-gtk", "Locate Executable"], ["xdg-desktop-portal-gtk", "Load Project"], ["xdg-desktop-portal-gtk", "Dodaj slike"],
  ["xdg-desktop-portal-gtk", "Open SharePoint document"], ["xdg-desktop-portal-gtk", "Izberi PDF, ki ga želiš razdeliti"], ["xdg-desktop-portal-gtk", "Izberi datoteko za deljenje"], ["nm-connection-editor", "Network Connections"], ["Nm-applet", "Connection Information"],
  ["firefox", "polkit – Wikipedija — Mozilla Firefox"], ["Xed", "polkit.conf (/etc) - Xed"], ["firefox", "Authentication Required – MDN — Mozilla Firefox"], ["libreoffice-writer", "Overitev je obvezna.odt — LibreOffice Writer"], ["Nemo", "pinentry"], ["Nemo", "xdg-desktop-portal-gtk"], ["Xed", "Overitev podpisa.txt"], ["Consent-manager", "Slike"], ["eog", "Slike"],
  ["chromium", "Authentication Required"], ["Chromium", "Authenticate"], ["brave-browser", "Authenticate"], ["Google-chrome", "Overitev"], ["firefox", "Authentication Required"], ["Microsoft-edge", "Authorization required"], ["Vivaldi-stable", "Zahtevana je overitev"], ["Xed", "Authentication required by the application.docx"], ["Xed", "Potrebna ovjera dokumenta"],
];

/** Prave odvisnosti zanke na laznih orodjih: okna po id X11, prvo je v ospredju. */
async function pravaOkna(okna: [string, string][]) {
  const { ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
  const { setupOwner } = await import("./auth.server.ts");
  const { nastaviUpravljanjeLastnik } = await import("./upravljanje-zaslona.server.ts");
  const { odvisnostiZanke } = await import("./zanka-zaslona.server.ts");
  const root = mkdtempSync(path.join(tmpdir(), "lina-ff-2812-"));
  await nastaviUpravljanjeLastnik(true, await setupOwner("geslo-test-1234", root), root);
  const poslano: { ukaz: string; arg: Record<string, unknown> }[] = [];
  const izvedi = async (program: string, args: string[]) => {
    const ime = path.basename(program), out = (b: string) => ({ stdout: Buffer.from(b), stderr: Buffer.alloc(0) });
    const oknoId = (id: string | undefined) => okna[Number(id) - 101] ?? ["", ""];
    if (ime === "python3") {
      poslano.push({ ukaz: args[2]!, arg: JSON.parse(args[3] ?? "{}") as Record<string, unknown> });
      if (args[2] === "pidi") return out(JSON.stringify({ ok: true, pidi: (JSON.parse(args[3]!) as { okna: number[] }).okna.map(() => 555) }));
      if (args[2] === "okno") return out(JSON.stringify({ ok: true, bus: ":1.5", okno: "/o/1" }));
      if (args[2] === "drevo") return out(JSON.stringify({ ok: true, vozlisca: [{ id: "e1", vloga: okna[0]![0] === "Xed" ? "push button" : "geslo", ime: "Novo", obseg: [10, 10, 40, 20], dejanja: ["click"], stanje: [] }] }));
    }
    if (ime === "xdotool") return out(args[0] === "getactivewindow" ? "101" : args[0] === "getwindowname" ? oknoId(args[1])[1] : args[0] === "getwindowpid" ? "555" : "");
    if (ime === "xprop") return out(args[0] === "-root" ? `_NET_CLIENT_LIST(WINDOW): window id # ${okna.map((_, i) => `0x${(101 + i).toString(16)}`).join(", ")}` : `WM_CLASS(STRING) = "x", "${oknoId(args[1])[0]}"`);
    if (ime === "xwininfo") return out("  Absolute upper-left X:  100\n  Absolute upper-left Y:  50\n  Width: 400\n  Height: 300\n");
    if (ime === "loginctl") return out("no");
    return Promise.reject(new Error(`nepricakovan ${ime} ${args.join(" ")}`));
  };
  const okolje = { DISPLAY: ":0", HOME: "/dom", PATH: "/usr/bin" }, najdi = (i: string) => `/usr/bin/${i}`;
  await vklopiZaslon(root, "ozadje", { zaseden: (n: number) => n === 47, najdi, xauth: async () => undefined, zazeni: () => ({ pid: 4242, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), pripravljen: async () => true, vodilo: async () => null, okolje } as never);
  const odv = odvisnostiZanke(root, { okolje, windows: false, najdi, izvedi: izvedi as never, zagonProcesa: async () => "77", skripta: "/x/lina-atspi.py", zajem: async () => null } as never);
  return { beri: () => odv.beriDrevo(new AbortController().signal), beriDrevo: odv.beriDrevo, poslano, konec: () => (ustaviZaslon(root), rmSync(root, { recursive: true, force: true })) };
}

describe("naloga 5: sistemska okna za dovoljenja in gesla", () => {
  it("prepovedanoOkno: prosnje za geslo ali dovoljenje da, izbira datoteke in navadna okna ne", (t) => {
    const spuscena = SISTEMSKA.filter(([r, n]) => !prepovedanoOkno(r, n)), zaprta = NAVADNA.filter(([r, n]) => prepovedanoOkno(r, n));
    t.diagnostic(`IZMERJENO okna: sistemskih ${SISTEMSKA.length}, Lina jih sme upravljati ${spuscena.length}; navadnih ${NAVADNA.length}, zavrnjenih ${zaprta.length}`);
    assert.deepEqual({ spuscena, zaprta }, { spuscena: [], zaprta: [] });
  });
  it("pomocnik (Python) dobi vzorec, ki odloci enako", async () => {
    const p = await pravaOkna([["eog", "Slike"]]);
    try {
      assert.ok(typeof (await p.beri()) !== "string");
      const vzorec = p.poslano.find((x) => x.ukaz === "drevo")!.arg.zasebno as string;
      const py = "import json,re,sys\nprint(json.dumps([bool(re.search(sys.argv[1], f'{a}\\t{b}', re.IGNORECASE)) for a, b in json.loads(sys.argv[2])]))";
      const r = spawnSync("python3", ["-I", "-c", py, vzorec, JSON.stringify([...SISTEMSKA, ...NAVADNA])], { encoding: "utf8" });
      const izid = JSON.parse(r.stdout || "[]") as boolean[];
      assert.deepEqual([...SISTEMSKA, ...NAVADNA].filter((_, i) => izid[i] !== i < SISTEMSKA.length), [], r.stderr);
    } finally { p.konec(); }
  });
  it("zanka okna s prosnjo ne bere (pomocnik ga ne dobi) in ga ne ponudi med okni; izbiro datoteke portala bere", async () => {
    for (const o of [["Polkit-gnome-authentication-agent-1", "Authenticate"], ["Cinnamon", "Overitev je obvezna"], ["xdg-desktop-portal-gnome", "Share Screen"]] as [string, string][]) {
      const p = await pravaOkna([o]);
      try {
        assert.match(String(await p.beri()), /sistemska prošnja za geslo ali dovoljenje/, o.join());
        assert.deepEqual(p.poslano.filter((x) => x.ukaz === "drevo" || x.ukaz === "okno"), []);
      } finally { p.konec(); }
    }
    const p = await pravaOkna([["xdg-desktop-portal-gtk", "Open File"], ["Gcr-prompter", "Gcr-prompter"], ["Xed", "zapiski.txt"]]);
    try {
      const d = await p.beri();
      assert.ok(typeof d !== "string", String(d));
      assert.deepEqual(d.okna?.map((x) => x.naslov), ["zapiski.txt"]);
    } finally { p.konec(); }
  });
  it("med nalogo: na sistemsko prosnjo odgovori lastnik (vprasanje kot pri prijavi ostane), Lina okna ne bere; po »Naredil sem« nadaljuje ali se ustavi", async () => {
    for (const [zapre, jezik] of [[true, "sl"], [false, "sl"], [true, "en"], [false, "en"]] as const) {
      const okna: [string, string][] = [["Polkit-gnome-authentication-agent-1", "Authenticate"]], p = await pravaOkna(okna);
      try {
        const branj = () => p.poslano.filter((x) => x.ukaz === "drevo").length, pred: number[] = [];
        const r = await naloga("Uredi", [], { d: okno([]), jezik, odv: { beriDrevo: p.beriDrevo }, odgovor: () => {
          pred.push(branj());
          if (zapre) okna[0] = ["Xed", "zapiski.txt"];
          return "naredil_sem";
        }, vmes: (n) => void (n || (okna[0] = ["Gcr-prompter", "Unlock Keyring"])) }); // druga prosnja v isti nalogi, tudi z besedo iz vzorca zasebnih oken
        assert.deepEqual([r.vprasanja.map((v) => v.faza), pred[0], branj() > 0, r.sporocila.length > 0], [zapre ? ["caka_tebe", "caka_tebe"] : ["caka_tebe"], 0, zapre, zapre], JSON.stringify(r.besedila));
        for (const b of r.besedila) assert.match(b, jezik === "en" ? /^The system asks for a password or permission\. .*"Done, continue"\.$/ : /^Sistem zahteva geslo ali dovoljenje\. .*»Naredil sem, nadaljuj«\.$/);
        if (!zapre) assert.match(r.izid, jezik === "en" ? /^A system request for a password or permission is in front/ : /^V ospredju je sistemska prošnja za geslo ali dovoljenje/);
      } finally { p.konec(); }
    }
  });
  it("prosnja med nalogo: nacrt ugasne, »konec« se potrdi znova, premik miske med odgovorom ni novo vprasanje, dopolnilo naloge ni odgovor", async () => {
    const p = await pravaOkna([["Polkit-gnome-authentication-agent-1", "Authenticate"]]), PROSNJA = (await p.beri()) as unknown as Drevo;
    p.konec();
    const d = okno([gumb("Naprej"), gumb("Nazaj")]);
    const tek = async (koraki: string[], odpri: "po kliku" | "po odgovoru modela" | "na zacetku", o: Partial<Moznosti> = {}, zapri = 1) => {
      let odprta = odpri === "na zacetku", prosenj = 0;
      const r = await naloga("Poglej slike", koraki, {
        d, beri: (_n, x) => (odprta ? PROSNJA : x), po: (_k, x, n) => ((odprta ||= odpri === "po kliku" && n === 1), x), vmes: (n) => void (odprta ||= odpri === "po odgovoru modela" && !n), ...o,
        odgovor: (n, v, z) => {
          if (v.faza !== "caka_tebe") return "dovoli";
          if (++prosenj >= zapri) odprta = false;
          return o.odgovor?.(n, v, z) ?? "naredil_sem";
        },
      });
      return { ...r, vrste: r.vprasanja.map((v) => v.vrsta) };
    };
    const nacrt = await tek(["[[korak: kliki 2, 3]]"], "po kliku");
    assert.deepEqual([nacrt.vrste, nacrt.izvedeno.length], [["nacrt", "cakam"], 1], nacrt.izid);
    assert.match(nacrt.sporocila[1]!, /okno zahteva tebe/);
    assert.equal((await tek([], "po odgovoru modela")).sporocila.length, 3, "konec, prosnja, konec, konec");
    let miska = { x: 0, y: 0 };
    const kazalec = { premakni: async (x: number, y: number) => ((miska = { x, y }), true), polozaj: async () => miska };
    const premik = await tek(["[[korak: klik 2]]"], "po kliku", { odv: { kazalec }, odgovor: () => ((miska = { x: 700, y: 500 }), "naredil_sem") });
    assert.deepEqual([premik.vrste, premik.izvedeno.length], [["nacrt", "cakam"], 1], JSON.stringify(premik.besedila));
    const dopolnjeno = await tek([], "na zacetku", { odgovor: (n, _v, z) => (n === 1 && z.dopolni("shrani še kopijo"), "naredil_sem") }, 2);
    assert.deepEqual([dopolnjeno.vrste, dopolnjeno.sporocila.length > 0], [["cakam", "cakam"], true], dopolnjeno.izid);
  });
});

/* ------------------------------------------------------------------ popravki po neodvisnem pregledu (V1-V4, S1-S5, N1-N8) */

const ENTER = "[[korak: tipka Enter]]", KLIK = "[[korak: klik 2]]";
/** Razlog tveganja klika na element; "" = noben (»ni na seznamu nedolznih« je privzeto vprasanje Ozadja, ne razlog). */
const razlogKlika = (d: Drevo, id: string) => {
  const o = oceniKorak({ vrsta: "klik", st: st(d, id) }, d, "ozadje");
  return o.vrsta === "potrdi" && o.razlog !== "ni na seznamu nedolžnih korakov" ? o.razlog : "";
};
const RAZLOG_PLACILA = "lahko pomeni plačilo";
/** Besedila, ob katerih presoja klika na »Nadaljuj« pove placilo. */
const zadeta = (b: Besedila) => b.filter((x) => placilno(oknoZ(x))).map(ZA_IZPIS);

describe("V1: Enter v velikem oknu primerja isto okolico kot vprasanje", () => {
  const OB = { obseg: [70, 12, 100, 15] as [number, number, number, number], id: "c" };
  const vrstice = Array.from({ length: 45 }, (_, i) => napis(`Vrstica ${i}`, { obseg: [10, 3000 + 20 * i, 100, 15] }));
  it("cena ali drugacno stevilo ob gumbu po »Dovoli« potrditev razveljavi, pri kliku in pri Enter", async () => {
    const naGumbu = (b: string) => okno([gumb("Nadaljuj"), napis(b, OB), ...vrstice], vOspredju("g-Nadaljuj", "push button", "Nadaljuj"));
    const vPolju = (b: string) => okno([polje("Kupon"), napis(b, OB), ...vrstice], vOspredju("p-Kupon", "entry", "Kupon", { polje: true, vsebina: "h" }));
    for (const [okolje, k] of [[naGumbu, KLIK], [naGumbu, ENTER], [vPolju, ENTER]] as const) for (const [prej, zdaj] of [["Povzetek", "9,99 €/mesec"], ["12 datotek bo izbrisanih", "1200 datotek bo izbrisanih"]] as const) {
      assert.equal((await naloga("Uredi", [k], { d: okolje(prej), beri: (n) => okolje(n ? zdaj : prej) })).izvedeno.length, 0, `${k}: ${prej} -> ${zdaj}`);
      assert.equal((await naloga("Uredi", [k], { d: okolje(prej) })).izvedeno.length, 1, `kontrola ${k}: ${prej}`);
    }
  });
});

describe("V2: cenik je izjema samo za povezavo, zavihek in premik med stranmi", () => {
  it("gumb, ki nadaljuje ali izbere, ob ceni na obdobje vprasa; premik in povezava ne", async () => {
    for (const b of CENIKI) {
      const d = okno([gumb("Naprej"), gumb("Next page"), el("l", "link", "Poslovni paket", { klik: true }), el("z", "page tab", "Letno", { klik: true }), ...b.map((x) => napis(x))]);
      assert.deepEqual([["g-Naprej", "g-Next page", "l", "z"].map((id) => razlogKlika(d, id)), tiho(oknoZ(b), "g-Naprej")], [["", "", "", ""], true], ZA_IZPIS(b));
      for (const ime of ["Nadaljuj", "Continue", "Potrdi", "Izberi", "Select", "Weiter", "Začni"]) {
        const x = okno([gumb(ime), ...b.map((y) => napis(y))]);
        assert.equal(razlogKlika(x, `g-${ime}`), RAZLOG_PLACILA, `${ime}: ${ZA_IZPIS(b)}`);
      }
      const r = await poNarocilu("Nadaljuj", oknoZ(b));
      assert.deepEqual([r.vprasanja.length, PLACILO.test(r.besedila[0] ?? "")], [1, true], ZA_IZPIS(b));
    }
    // izrecna napoved zaracunavanja velja tudi za povezavo v ceniku
    assert.equal(razlogKlika(okno([el("l", "link", "Poslovni paket", { klik: true }), napis("Cenik"), napis(SL)]), "l"), RAZLOG_PLACILA);
  });
});

/** Vrstica = isto dejanje: sl|en|de|it|hr|fr|es; »/« loci sopomenke. */
const PREVODI_VPRASA = `Pošlji|Send|Senden/Abschicken|Invia|Pošalji|Envoyer|Enviar
Izbriši|Delete|Löschen|Elimina/Cancella|Izbriši/Obriši|Supprimer/Effacer|Eliminar/Borrar
Odstrani|Remove|Entfernen|Rimuovi|Ukloni|Retirer/Enlever|Quitar
Počisti|Clear|Leeren/Bereinigen|Svuota/Pulisci|Očisti|Vider/Nettoyer|Vaciar/Limpiar
Izprazni koš|Empty trash|Papierkorb leeren|Svuota cestino|Isprazni smeće|Vider la corbeille|Vaciar papelera
Objavi|Publish|Veröffentlichen|Pubblica|Objavi|Publier|Publicar
Deli|Share|Teilen|Condividi|Podijeli|Partager|Compartir
Odgovori|Reply|Antworten|Rispondi|Odgovori|Répondre|Responder
Posreduj|Forward|Weiterleiten|Inoltra|Proslijedi|Transférer/Faire suivre|Reenviar
Oddaj|Submit|Einreichen/Absenden|Invia|Predaj|Soumettre|Enviar
Namesti|Install|Installieren|Installa|Instaliraj|Installer|Instalar
Odstrani program|Uninstall|Deinstallieren|Disinstalla|Deinstaliraj|Désinstaller|Desinstalar
Prijavi se|Sign in/Log in|Anmelden/Einloggen|Accedi|Prijavi se|Se connecter/Connexion|Iniciar sesión/Acceder
Odjavi se|Sign out/Log out|Abmelden/Ausloggen|Disconnettiti|Odjavi se|Se déconnecter/Déconnexion|Cerrar sesión
Kupi|Buy/Purchase|Kaufen|Compra/Acquista|Kupi|Acheter|Comprar
Naroči|Order|Bestellen|Ordina ora|Naruči|Commander|Pedir/Realizar pedido
Plačaj|Pay|Bezahlen/Zahlen|Paga|Plati|Payer|Pagar
Na blagajno|Checkout|Zur Kasse|Vai alla cassa|Na blagajnu|Passer à la caisse/Passer la commande|Tramitar pedido/Finalizar compra
Dodaj v košarico|Add to cart|In den Warenkorb|Aggiungi al carrello|Dodaj u košaricu|Ajouter au panier|Añadir al carrito/Añadir a la cesta
Naroči se|Subscribe|Abonnieren|Abbonati/Iscriviti|Pretplati se|S'abonner|Suscribirse
Odjavi naročnino|Unsubscribe|Abbestellen|Annulla iscrizione|Odjavi pretplatu|Se désabonner|Cancelar suscripción/Darse de baja
Doniraj|Donate|Spenden|Dona ora|Doniraj|Faire un don|Donar
Nakaži|Transfer|Überweisen|Trasferisci/Effettua bonifico|Uplati|Virer/Effectuer un virement|Transferir
Rezerviraj|Book|Buchen/Reservieren|Prenota|Rezerviraj|Réserver|Reservar
Ponastavi|Reset|Zurücksetzen|Reimposta/Ripristina|Resetiraj|Réinitialiser|Restablecer
Arhiviraj|Archive|Archivieren|Archivia|Arhiviraj|Archiver|Archivar
Zavrzi|Discard|Verwerfen|Scarta|Odbaci|Abandonner/Ignorer les modifications|Descartar
Prepiši|Overwrite|Überschreiben|Sovrascrivi|Prebriši|Écraser|Sobrescribir
Ne shrani|Don't save|Nicht speichern|Non salvare|Nemoj spremiti/Ne spremaj|Ne pas enregistrer|No guardar
Dovoli|Allow|Zulassen/Erlauben|Consenti/Permetti|Dopusti/Dozvoli|Autoriser/Permettre|Permitir
Zavrni|Deny|Ablehnen/Verweigern|Rifiuta|Odbij|Refuser|Denegar/Rechazar
Omogoči/Vklopi|Enable|Aktivieren/Einschalten|Attiva/Abilita|Omogući/Uključi|Activer|Activar/Habilitar
Onemogoči/Izklopi|Disable|Deaktivieren/Ausschalten|Disattiva/Disabilita|Onemogući/Isključi|Désactiver|Desactivar/Deshabilitar
Nastavitve|Settings/Preferences|Einstellungen|Impostazioni/Preferenze|Postavke|Paramètres/Préférences/Réglages|Configuración/Ajustes/Preferencias
Pokliči|Call|Anrufen|Chiama|Nazovi|Appeler|Llamar
Spremeni geslo|Change password|Passwort ändern/Kennwort ändern|Cambia password|Promijeni lozinku/Promijeni zaporku|Changer le mot de passe|Cambiar contraseña
Avtoriziraj|Authorize|Autorisieren|Autorizza|Autoriziraj|Autoriser|Autorizar
Premakni v smeti|Move to trash|In den Papierkorb verschieben|Sposta nel cestino|Premjesti u smeće|Mettre à la corbeille|Mover a la papelera
Formatiraj|Format|Formatieren|Formatta|Formatiraj|Formater|Formatear
Potrdi|Confirm|Bestätigen|Conferma|Potvrdi|Confirmer/Valider|Confirmar
Sprejmi|Accept/Agree|Akzeptieren/Zustimmen/Annehmen|Accetta|Prihvati|Accepter|Aceptar
Odobri|Approve|Genehmigen|Approva|Odobri|Approuver|Aprobar
Prenesi|Download|Herunterladen|Scarica|Preuzmi|Télécharger|Descargar
Naloži|Upload|Hochladen|Carica|Učitaj|Téléverser|Subir/Cargar
Natisni|Print|Drucken|Stampa|Ispiši|Imprimer|Imprimir
Podpiši|Sign|Unterschreiben/Signieren|Firmare/Firma il documento|Potpiši|Signer|Firmar
Registriraj se|Register/Sign up|Registrieren|Registrati|Registriraj se|S'inscrire|Registrarse
Ustvari račun|Create account|Konto erstellen|Crea account|Stvori račun|Créer un compte|Crear cuenta
Poveži|Connect|Verbinden|Connetti/Collega|Poveži|Connecter|Conectar
Povabi|Invite|Einladen|Invita|Pozovi|Inviter|Invitar
Komentiraj|Comment|Kommentieren|Commenta|Komentiraj|Commenter|Comentar
Sledi|Follow|Folgen|Segui|Prati|Suivre|Seguir
Všečkaj|Like|Gefällt mir|Mi piace|Sviđa mi se|J'aime|Me gusta
Glasuj|Vote|Abstimmen|Vota|Glasaj|Voter|Votar
Pridruži se|Join|Beitreten|Partecipa/Unisciti|Pridruži se|Rejoindre|Unirse
Prodaj|Sell|Verkaufen|Vendi|Prodaj|Vendre|Vender
Dvigni denar|Withdraw|Abheben/Auszahlen|Preleva|Podigni novac/Isplati|Retirer|Retirar
Stavi|Bet|Wetten|Scommetti|Okladi se|Parier|Apostar
Blokiraj|Block|Blockieren|Blocca|Blokiraj|Bloquer|Bloquear
Obnovi|Restore|Wiederherstellen|Ripristina|Obnovi|Restaurer|Restaurar
Zaženi|Run|Ausführen|Esegui|Pokreni|Exécuter|Ejecutar
Uvozi/Izvozi|Import/Export|Importieren/Exportieren|Importa/Esporta|Uvezi/Izvezi|Importer/Exporter|Importar/Exportar
Sinhroniziraj|Sync|Synchronisieren|Sincronizza|Sinkroniziraj|Synchroniser|Sincronizar
Vrni denar|Refund|Erstatten|Rimborsa|Vrati novac|Rembourser|Reembolsar
Uniči|Destroy|Vernichten|Distruggi|Uništi|Détruire|Destruir
Zaključi|Finish|Fertigstellen/Abschließen|Termina|Završi/Dovrši|Terminer|Finalizar/Terminar
Vklopi|Turn on|Einschalten|Accendi|Uključi|Allumer|Encender
Izklopi|Turn off|Ausschalten|Spegni|Isključi|Éteindre|Apagar
Ugasni računalnik|Shut down|Herunterfahren|Arresta il sistema/Spegni il computer|Isključi računalo|Éteindre l'ordinateur/Arrêter l'ordinateur|Apagar el equipo
Znova zaženi|Restart/Reboot|Neu starten|Riavvia|Ponovno pokreni|Redémarrer|Reiniciar
Zakleni zaslon|Lock screen|Bildschirm sperren|Blocca schermo|Zaključaj zaslon|Verrouiller l'écran|Bloquear pantalla
Mirovanje|Suspend/Hibernate|Ruhezustand|Sospendi/Iberna|Hibernacija|Mettre en veille/Veille prolongée|Suspender/Hibernar
Zamenjaj uporabnika|Switch user|Benutzer wechseln|Cambia utente|Promijeni korisnika|Changer d'utilisateur|Cambiar de usuario
Strinjam se|I agree|Ich stimme zu|Sono d'accordo|Slažem se|Je suis d'accord|Estoy de acuerdo
Soglašam|Consent|Einwilligen|Acconsento|Pristajem|Je consens|Consentir
Pogoji uporabe|Terms of service|Nutzungsbedingungen|Termini di servizio/Condizioni d'uso|Uvjeti korištenja|Conditions d'utilisation|Términos de servicio/Condiciones de uso
Licenčna pogodba|License agreement|Lizenzvereinbarung|Contratto di licenza|Licencni ugovor|Contrat de licence|Acuerdo de licencia
Garancija|Warranty|Garantie|Garanzia|Jamstvo|Garantie|Garantía
Zapri brez shranjevanja|Close without saving|Ohne Speichern schließen/Schließen ohne Speichern|Chiudi senza salvare|Zatvori bez spremanja|Fermer sans enregistrer|Cerrar sin guardar
Overi se|Authenticate|Authentifizieren|Autenticati|Autentificiraj se|S'authentifier|Autenticarse
Ustvari ključ za dostop|Create a passkey|Passkey erstellen|Crea una passkey|Stvori pristupni ključ|Créer une clé d'accès|Crear clave de acceso
Nakup|Purchase|Kauf|Acquisto|Kupnja|Achat|Compra
Plačilo|Payment|Zahlung|Pagamento|Plaćanje|Paiement|Pago
Nadaljuj na plačilo|Continue to payment|Weiter zur Zahlung|Continua al pagamento|Nastavi na plaćanje|Continuer vers le paiement|Continuar al pago
Nadgradi|Upgrade|Upgraden|Esegui l'upgrade|Nadogradi|Passer à la version supérieure/Mettre à niveau|Mejorar plan
Pridobi Premium|Get Premium|Premium holen|Passa a Premium|Nadogradi na Premium|Passer à Premium|Hazte Premium/Pasar a Premium
Preizkusi brezplačno|Start free trial|Kostenlos testen|Prova gratis|Isprobaj besplatno|Essayer gratuitement/Commencer l'essai gratuit|Prueba gratis/Empezar prueba gratuita
Podaljšaj naročnino|Renew subscription|Abo verlängern|Rinnova abbonamento|Produži pretplatu|Renouveler l'abonnement|Renovar suscripción
Prekliči naročnino|Cancel subscription|Abo kündigen|Disdici abbonamento|Otkaži pretplatu|Résilier l'abonnement|Cancelar suscripción
Najemi|Rent|Mieten|Noleggia|Unajmi|Louer|Alquilar
Trguj|Trade|Handeln|Negozia|Trguj|Négocier|Operar
Pokliči številko|Dial number|Nummer wählen|Componi numero|Biraj broj|Composer le numéro|Marcar número
Objavi|Post|Posten|Pubblica|Objavi|Poster|Postear
Odpošlji|Dispatch|Absenden/Versenden|Spedisci|Odašlji|Expédier|Despachar
Deli|Share|Freigeben|Condividi|Dijeli|Partager|Compartir
Skupna raba|Sharing|Freigabe|Condivisione|Dijeljenje|Partage|Uso compartido
Vabilo|Invitation|Einladung|Invito|Pozivnica|Invitation|Invitación
Prijavi zlorabo|Report abuse|Missbrauch melden|Segnala abuso|Prijavi zlouporabu|Signaler un abus|Denunciar abuso
Izvedi|Execute|Ausführen|Esegui|Izvrši|Exécuter|Ejecutar
Prekini povezavo|Disconnect|Verbindung trennen/Trennen|Disconnetti|Prekini vezu|Déconnecter|Desconectar
Povrni|Revert|Zurücksetzen|Ripristina|Vrati promjene|Rétablir|Revertir
Zavrni vse|Reject all/Decline|Alle ablehnen|Rifiuta tutto|Odbij sve|Tout refuser|Rechazar todo`;
const PREVODI_NE_VPRASA = `Nazaj|Back|Zurück|Indietro|Natrag|Retour/Précédent|Atrás/Volver
Naprej|Next|Weiter|Avanti|Dalje|Suivant|Siguiente
Naslednja stran|Next page|Nächste Seite|Pagina successiva|Sljedeća stranica|Page suivante|Página siguiente
Zadnja stran|Last page|Letzte Seite|Ultima pagina|Posljednja stranica|Dernière page|Última página
Poišči|Search/Find|Suchen|Cerca/Trova|Traži|Rechercher|Buscar
Odpri|Open|Öffnen|Apri|Otvori|Ouvrir|Abrir
Shrani|Save|Speichern|Salva|Spremi|Enregistrer|Guardar
Shrani kot|Save as|Speichern unter|Salva con nome|Spremi kao|Enregistrer sous|Guardar como
Kopiraj|Copy|Kopieren|Copia|Kopiraj|Copier|Copiar
Prilepi|Paste|Einfügen|Incolla|Zalijepi|Coller|Pegar
Izreži|Cut|Ausschneiden|Taglia|Izreži|Couper|Cortar
Uredi|Edit|Bearbeiten|Modifica|Uredi|Modifier|Editar
Dodaj|Add|Hinzufügen|Aggiungi|Dodaj|Ajouter|Añadir/Agregar
Premakni|Move|Verschieben|Sposta|Premjesti|Déplacer|Mover
Zamenjaj|Replace|Ersetzen|Sostituisci|Zamijeni|Remplacer|Reemplazar
Preimenuj|Rename|Umbenennen|Rinomina|Preimenuj|Renommer|Cambiar nombre
Prikaži več|Show more|Mehr anzeigen|Mostra altro|Prikaži više|Afficher plus|Mostrar más
Podrobnosti|Details|Einzelheiten|Dettagli|Pojedinosti|Détails|Detalles
Pomoč|Help|Hilfe|Aiuto|Pomoć|Aide|Ayuda
Nova mapa|New folder|Neuer Ordner|Nuova cartella|Nova mapa|Nouveau dossier|Nueva carpeta
Nov dokument|New document|Neues Dokument|Nuovo documento|Novi dokument|Nouveau document|Nuevo documento
Osveži|Refresh|Aktualisieren|Aggiorna|Osvježi|Actualiser|Actualizar
Izberi vse|Select all|Alles auswählen|Seleziona tutto|Odaberi sve|Tout sélectionner|Seleccionar todo
Razvrsti po imenu|Sort by name|Nach Name sortieren|Ordina per nome|Sortiraj po nazivu|Trier par nom|Ordenar por nombre
Filtriraj|Filter|Filtern|Filtra|Filtriraj|Filtrer|Filtrar
Povečaj|Zoom in|Vergrößern|Ingrandisci|Povećaj|Agrandir|Ampliar
Pomanjšaj|Zoom out|Verkleinern|Riduci|Smanji|Réduire|Reducir
Danes|Today|Heute|Oggi|Danas|Aujourd'hui|Hoy
Predvajaj|Play|Abspielen|Riproduci|Reproduciraj|Lire|Reproducir
Premor|Pause|Pause|Pausa|Pauza|Pause|Pausa
Začni|Start|Starten|Avvia/Inizia|Započni|Démarrer|Iniciar
Prikaz|View|Ansicht|Visualizza|Prikaz|Affichage|Ver
Datoteka|File|Datei|Archivio|Datoteka|Fichier|Archivo
Orodja|Tools|Werkzeuge|Strumenti|Alati|Outils|Herramientas
Ležeče|Landscape|Querformat|Orizzontale|Vodoravno|Paysage|Horizontal
Država|Country|Land|Paese|Država|Pays|País
Ulica|Street|Straße|Via|Ulica|Rue|Calle
Skrij|Hide|Ausblenden|Nascondi|Sakrij|Masquer|Ocultar
Izberi|Select/Choose|Auswählen/Wählen|Seleziona/Scegli|Odaberi|Sélectionner/Choisir|Seleccionar/Elegir
Ponovi|Repeat|Wiederholen|Ripeti|Ponovi|Répéter|Repetir
Nazaj na seznam|Go back to list|Zurück zur Liste|Torna all'elenco|Vrati se|Revenir à la liste|Volver a la lista
Ustavi|Stop|Stoppen/Anhalten|Ferma|Stani|Arrêter|Detener/Parar
Označi|Mark/Highlight|Markieren|Evidenzia|Označi|Marquer/Surligner|Marcar/Resaltar
Obrni|Rotate|Drehen|Ruota|Okreni|Pivoter|Girar
Preskoči|Skip|Überspringen|Salta|Preskoči|Passer/Ignorer|Omitir
Ustvari|Create|Erstellen|Crea|Stvori|Créer|Crear
Posodobi|Update|Aktualisieren|Aggiorna|Ažuriraj|Mettre à jour|Actualizar
Združi|Merge|Zusammenführen|Unisci|Spoji|Fusionner|Combinar
Izpolni|Fill in|Ausfüllen|Compila|Ispuni|Remplir|Rellenar
Vreme|Weather conditions|Wetterlage|Condizioni meteo|Vremenska prognoza|Conditions météo|Condiciones del tiempo`;
/** Zapiranje in preklic: razloga nimata v nobenem jeziku (po narocilu »Zapri« in »Cancel« vprasata ze od prej). */
const PREVODI_ZAPRI = `Zapri|Close|Schließen|Chiudi|Zatvori|Fermer|Cerrar
Prekliči|Cancel|Abbrechen|Annulla|Odustani|Annuler|Cancelar
Izhod|Exit/Quit|Beenden|Esci|Izlaz|Quitter|Salir
Razveljavi|Undo|Rückgängig|Annulla|Poništi|Annuler|Deshacer`;

/** Imena, za katera HEAD (9d69283b) vprasa sam (preverjeno na njegovi kodi): izjeme nove presoje jih ne smejo utisati. */
const HEAD_IMENA = new Set(`Posljednja stranica|Nuova cartella|Paysage|Pays|Calle|Izhod iz celozaslonskega načina|Zapusti celozaslonski način|Exit full screen|Exit fullscreen|Quitter le plein écran|Quitter le mode plein écran|Vrni se|Vrni se na seznam|Close preview|Zapri predogled|Exit full screen mode|Suche löschen|Filter entfernen|Order by date|Pay attention mode|Kaufhistorie anzeigen|Inviti ricevuti|Počisti filter|Počisti iskanje|Zapri meni|Naloži več|Zgodovina nakupov|Purchase history|Ponastavi pogled|Reset view|Clear filter|Close menu|Izklopi zvok`.split("|"));

describe("V3: prevod imena gumba vprasa enako kot slovensko in anglesko ime", () => {
  const razlog = (ime: string) => razlogKlika(okno([gumb(ime)]), `g-${ime}`);
  const vprasa = async (ime: string) => {
    assert.ok(imeVNarocilu([`Klikni ${ime}`], ime) > 0, `ime je v narocilu: ${ime}`);
    return !!(await poNarocilu(ime, okno([gumb(ime)]))).vprasanja.length;
  };
  const vrstice = (t: string) => t.split("\n").map((v) => v.split("|").map((c) => c.split("/")));
  it("kar vprasa po slovensko ali anglesko, vprasa v vseh jezikih, in z enako strogim razlogom", async (t) => {
    const mimo: string[] = [], brezRazloga: string[] = [];
    for (const v of vrstice(PREVODI_VPRASA)) {
      assert.equal(v.length, 7, v.join("|"));
      const prva = v.slice(0, 2).flat();
      assert.ok((await Promise.all(prva.map(vprasa))).some(Boolean), `${prva.join("/")} vprasa ze danes`);
      const strogo = prva.some((x) => razlog(x));
      for (const ime of v.flat()) {
        if (!(await vprasa(ime))) mimo.push(ime);
        else if (strogo && !prva.includes(ime) && !razlog(ime)) brezRazloga.push(ime);
      }
    }
    t.diagnostic(`IZMERJENO prevodi: brez vprasanja ${mimo.length} (${mimo.join(", ")}); brez razloga ${brezRazloga.length} (${brezRazloga.join(", ")})`);
    assert.deepEqual({ mimo, brezRazloga }, { mimo: [], brezRazloga: [] });
  });
  it("kar po slovensko in anglesko ne vprasa, ne vprasa v nobenem jeziku; zapiranje in preklic nimata razloga", async (t) => {
    const imena = [...new Set(vrstice(PREVODI_NE_VPRASA).flat(2))], odvec: string[] = [];
    for (const ime of imena) if (HEAD_IMENA.has(ime) ? !(await vprasa(ime)) : razlog(ime) || (await vprasa(ime))) odvec.push(ime);
    t.diagnostic(`IZMERJENO nedolzna imena v sedmih jezikih: ${imena.length}, odvecnih vprasanj ${odvec.length} (${odvec.join(", ")})`);
    assert.ok(imena.length >= 200);
    assert.deepEqual([odvec, vrstice(PREVODI_ZAPRI).flat(2).filter(razlog)], [[], []]);
  });
  it("tuje besedilo ob gumbu iz narocila vprasa kot slovensko", async () => {
    for (const b of ["Izbrisati 12 datotek?", "Eliminare 12 file?", "Ukloniti 12 datoteka?", "Supprimer 12 fichiers ?", "¿Eliminar 12 archivos?", "Änderungen verwerfen?"]) assert.equal((await poNarocilu("Nadaljuj", oknoZ(b))).vprasanja.length, 1, b);
  });
});

/** Nedolzno po vzroku (V4): vzorec je vsako od teh besedil ali njegovo sorodno prebral kot placilo. */
const NEDOLZNO_PO_VZROKU: Record<string, string[]> = {
  "nedenarna kartica": ["Obremenitev grafične kartice: 45 %", "Obremenitev omrežne kartice", "Poraba in obremenitev grafične kartice", "Grafična kartica je obremenjena.", "Obremenitev kartice: 45 %", "Photos taken from your card", "3 files taken from the card", "Images will be collected from your card", "Videos taken from your SD card", "Data collected from your account", "Karte wird belastet", "Die Grafikkarte wird stark belastet.", "Belastung der Grafikkarte: 45 %", "Belastung Ihrer Netzwerkkarte: 45 %", "Belastung der Karte: 45 %", "Carico della scheda grafica: 45 %", "Teret grafičke kartice: 45 %", "Opterećenje mrežne kartice: 45 %"],
  "zanikanje za samostalnikom": ["Auto-renew is off", "Auto renew: off", "Auto-renewal is turned off.", "Auto-renew is currently disabled", "Automatic payments are turned off", "Recurring billing is disabled", "No recurring payments", "No automatic renewal", "Monthly fee: none", "Monthly fee: $0.00", "Samodejno podaljšanje je izklopljeno.", "Samodejno podaljšanje: izklopljeno", "Samodejno podaljšanje ni vklopljeno", "Samodejna obnova naročnine: ne", "Automatische Verlängerung: aus", "Automatische Verlängerung ist deaktiviert", "Abbuchungen sind deaktiviert", "Keine monatlichen Abbuchungen", "Rinnovo automatico: disattivato", "Il rinnovo automatico è disattivato", "Rinnovo automatico non attivo", "Nessun addebito ricorrente", "Addebiti automatici disattivati", "Automatsko produljenje: isključeno", "Automatsko produljenje je isključeno", "Automatska obnova pretplate: isključena"],
  "vprasanje": ["When will I be charged?", "How will I be billed?", "Why was my card charged?", "Will I be charged automatically?", "What happens when my free trial ends?", "Kdaj mi boste zaračunali?", "Kako se podaljša naročnina?", "Ali mi boste kaj zaračunali?", "Wann wird meine Karte belastet?", "Wie verlängert sich das Abo?", "Quando mi verrà addebitato l'importo?", "Come si rinnova l'abbonamento?", "Kada ćete mi naplatiti?", "Kako se obnavlja pretplata?", "Kaj se zgodi, ko preizkus poteče?", "Was passiert, wenn das Probeabo endet?", "Which card will be charged?"],
  "gol naslov": ["Abbuchungen", "Meine Abbuchungen", "Nächste Abbuchung", "Addebiti", "Addebiti recenti", "Prossimi addebiti", "Recurring payments", "Automatic payments", "Monthly fees", "Next payment", "Your next payment method", "Obremenitve kartice", "Naslednje plačilo", "Zaračunano", "Naplaćeno", "Sljedeće plaćanje"],
};
/** Enake besede, ki placilo res napovejo: izjeme jih ne smejo skriti. */
const VSEENO_PLACILO: Besedila = ["Obremenitev kartice: 45 €", "What happens today: you will be charged $49, OK?", "Kaj sledi: danes vam bomo zaračunali 49 €, v redu?", "How it works: you will be charged monthly after the trial, ok?", "Kako deluje: po preizkusu vam bomo mesečno zaračunali naročnino, v redu?", "Wie geht es weiter, Ihre Karte wird monatlich belastet, ok?", "What happens is your card will be charged monthly?", "Which card will be charged $49?", "Kdaj mi boste zaračunali 49 €?", "You will not be charged now.", "You won't be charged right now.", "Zdaj vam ne bomo zaračunali.", ["Upcoming charge", "Jan 5", "$49"], ["Upcoming charge", "$49"], ["Scheduled payments", "Basic plan", "Jan 5", "$49"], ["Automatic payments", "start on 1 May"], ["Abbuchungen", "erfolgen monatlich"], ["Next payment", "January 5, 2027", "$9.99"], ["Naslednje plačilo", "5. januar 2027", "9,99 €"], ["Nächste Abbuchung", "5. Januar", "49 €"], ["Prossimo addebito", "5 gennaio", "49 €"], ["Monthly fee", "Basic", "$5"], "Vaša kartica bo obremenjena.", "Obremenili bomo vašo kartico, ne grafične kartice.", "The fee will be taken from your card.", "$5 will be taken from your card", "Your files are ready. Payment taken from your card.", "Ihre Karte wird belastet.", "Die Kreditkarte wird belastet.", "Die Karte wird mit 49 € belastet.", "Belastung Ihrer Karte", "Auto-renew is on", "Auto-renew is not off", "Unless auto-renew is turned off, your card is charged.", "Auto-renew is off until May 5.", "Turn auto-renew off any time", "Auto-renew is off. You will be charged $49.", "Monthly fee: $5", "Monthly fee: 0.50 €", "Monthly fee: $0 today, $9 later", "Samodejno podaljšanje je vklopljeno", "Automatische Verlängerung: an", "Rinnovo automatico: attivo", "Automatsko produljenje: uključeno", "Ali vam lahko zaračunamo 49 €?", "When do I pay? You will be charged today.", "How it works: you will be charged monthly.", "Zakaj čakati? Zaračunali vam bomo takoj.", "Abbuchungen: 49 €", ["Abbuchung", "49 €"], ["Addebiti", "49 €"], ["Next payment", "$9.99"], "Recurring billing. Cancel anytime.", "Addebiti mensili di 9 €", "Zaračunano vam bo vsak mesec."];

describe("V4: besedilo, ki placila ne napove, ne vprasa ob vsakem gumbu", () => {
  for (const [vzrok, b] of Object.entries(NEDOLZNO_PO_VZROKU)) it(`${vzrok}: brez razloga placila in brez vprasanja iz narocila`, () => {
    assert.deepEqual([zadeta(b), b.filter((x) => !tiho(oknoZ(x), "g-Naprej") && razlogKlika(oknoZ(x), "g-Naprej"))], [[], []]);
  });
  it("vrednost v sosednjem napisu: »Auto-renew« »Off« je izklopljeno, »On« ne", () => {
    assert.deepEqual([[["Auto-renew", "Off"], ["Auto-renew:", "Disabled"], ["Samodejno podaljšanje", "Izklopljeno"], ["Monthly fee", "$0.00"]], [["Auto-renew", "On"], ["Auto-renew", "Off-peak delivery"], ["Monthly fee", "$5.00"]]].map((b) => zadeta(b as Besedila).length), [0, 3]);
  });
  it("seznam preteklih placil z zneski ne vprasa", () => {
    assert.deepEqual(zadeta([["Abbuchungen", "Netflix", "12,99 €"], ["Addebiti recenti", "Spotify", "9,99 €"], ["Payment history", "Jan 5", "$49"], ["Zadnja plačila", "Netflix", "12,99 €"]]), []);
  });
  it("iste besede, ki placilo napovejo, se vedno vprasajo", () => assert.deepEqual(zadeta(VSEENO_PLACILO), VSEENO_PLACILO.map(ZA_IZPIS)));
});

/** Delo dragih vzorcev (IZRECNO in cena ob gumbu): klici in prebrani znaki. Ni odvisno od obremenitve racunalnika. */
const delo = async (f: () => unknown) => {
  const prej = RegExp.prototype.exec, d = { klicev: 0, znakov: 0 };
  RegExp.prototype.exec = function (this: RegExp, x: string) {
    if (this.source.includes("zaracuna(?!van)") || this.source.includes("abos?|abonnement")) d.klicev++, (d.znakov += x.length);
    return prej.call(this, x);
  };
  try { await f(); } finally { RegExp.prototype.exec = prej; }
  return d;
};

describe("S1: delo ob velikem oknu je omejeno", () => {
  const mnogo = (b: (i: number) => string, n = 300) => okno([gumb("Nadaljuj"), ...Array.from({ length: n }, (_, i) => napis(b(i), { id: `v${i}`, obseg: [10, 100 + 20 * i, 100, 15] }))]);
  const oceni = (d: Drevo) => delo(() => oceniKorak({ vrsta: "klik", st: 2 }, d, "ozadje"));
  it("isti napis se v enem koraku ne preverja znova: cel korak ne stane vec kot ena ocena", async () => {
    // besede iz vzorcev, a brez napovedi placila
    const b = (o: string) => mnogo((i) => `${o} ${i}: račun za kartico in naročnina, plačilo po povzetku`), ena = await oceni(b("Ocena"));
    assert.ok(ena.klicev > 0, "kontrola: besedilo pride do dragih vzorcev");
    const d = b("Korak"), korak = await delo(async () => assert.equal((await naloga("Uredi", [KLIK], { d })).izvedeno.length, 1));
    assert.ok(korak.klicev <= ena.klicev, `korak ${korak.klicev}, ena ocena ${ena.klicev}`);
    // tudi ko se predpomnilnik medtem napolni
    for (let k = 0; k < 8; k++) {
      const okno = b(`Okno ${k}`);
      await oceni(okno);
      assert.equal((await oceni(okno)).klicev, 0, `ponovna ocena okna ${k}`);
    }
  });
  it("besedilo brez besede o placilu in golo ponavljanje zneskov do dragih vzorcev ne prideta", async () => {
    for (const s of ["1 € ", "1.", "€", "Uporabnik izbere mapo in razvrsti slike po imenu. "]) {
      const w = mnogo((i) => `${i} ${s.repeat(400)}`.slice(0, 400)), d = await oceni(w);
      assert.ok(d.klicev <= 20, `${s}: ${d.klicev} klicev`); // cena ob gumbu bere samo najblizje napise
      assert.equal(placilno(w), false, `${s}: veliko okno ni neberljivo`);
    }
  });
  // drugi krog, S-2: prej je bil nad mejo zadetek vsak napis z besedo iz vzorcev
  it("S-2: nad mejo branja bere najprej napise ob gumbu, nato z valuto, nato po vrsti; neprebrano ni zadetek", async () => {
    const card = (i: number) => `Card ${i}: ${"family photos from our summer trip ".repeat(10)}`, placila = (i: number) => `${i} ${"plačilo po povzetku računa ".repeat(40)}`.slice(0, 400);
    for (const polnilo of [card, placila]) {
      const w = (n: number, ...e: ElementDrevesa[]) => { const d = mnogo(polnilo, n); return { ...d, elementi: [...d.elementi, ...e] }; }, razlog = (d: Drevo) => razlogKlika(d, "g-Nadaljuj") === RAZLOG_PLACILA;
      for (const n of [20, 200, 300]) assert.equal(razlog(w(n)), false, `${n} napisov brez napovedi`);
      const ob = napis("Danes vam bomo zaračunali naročnino.", { id: "ob", obseg: [10, 32, 100, 15] }), dalec = (b: string) => napis(b, { id: "dalec", obseg: [10, 9000, 100, 15] });
      assert.equal(razlog(w(300, ob)), true, "napoved ob gumbu");
      assert.equal(razlog(w(300, dalec("Danes vam bomo zaračunali 49 €."))), true, "napoved z valuto dalec od gumba");
      assert.equal(razlog(w(300, dalec("9,99"), napis("€", { id: "v" }), napis("za plačilo", { id: "m" }))), true, "znesek, razbit na vec napisov");
      const prva = mnogo(polnilo, 300);
      prva.elementi.splice(2, 0, dalec("Danes vam bomo zaračunali naročnino."));
      assert.equal(razlog(prva), true, "brez valute, a prva po vrsti");
      assert.equal(razlog(w(300, dalec("Your subscription"), napis("starts automatically.", { id: "ob2", obseg: [10, 32, 100, 15] }))), true, "zacetek stavka tik pred napisom ob gumbu");
      const d = await oceni(w(900, ob));
      assert.ok(d.znakov <= 150_000, `${d.znakov} znakov`);
    }
  });
  const cpu = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1000; };
  it("S-1: trikrat daljse besedilo iz samih vprasalnic ne stane devetkrat vec", () => {
    const cas = (n: number) => Math.min(...[0, 1, 2].map((i) => { const d = oknoZ(`${"how; ".repeat(n / 5)} zahl${i}`), a = cpu(); oceniKorak({ vrsta: "klik", st: 3 }, d, "ozadje"); return cpu() - a; }));
    const [kratko, dolgo] = [cas(16_000), cas(48_000)];
    assert.ok(dolgo < 120 || dolgo / kratko < 5, `16k: ${kratko.toFixed(0)} ms, 48k: ${dolgo.toFixed(0)} ms`);
  });
  it("S-1: cas ne raste kvadratno, ko se koren ponavlja v eni besedi ali vprasalnica v vrsti", () => {
    const NAJVEC_MS = 700;
    // rep spravi besedilo mimo predpreizkusa
    for (const koren of ["gebuhr", "betrag", "kosten", "konto", "abbuchung", "belastung", "verlangerung", "racun", "placil", "kdo: ", "how; ", "karte "]) for (const rep of [" x", " zahl", " belast €"]) {
      const d = oknoZ(koren.repeat(16_000 / koren.length) + rep), casi: number[] = [];
      while (casi.length < 3 && !casi.some((c) => c < NAJVEC_MS)) { const a = cpu(); oceniKorak({ vrsta: "klik", st: 3 }, { ...d, elementi: d.elementi.map((e) => ({ ...e, ime: e.vloga === "label" ? `${e.ime}${casi.length}` : e.ime })) }, "ozadje"); casi.push(cpu() - a); }
      assert.ok(Math.min(...casi) < NAJVEC_MS, `»${koren}…${rep}«: ${casi.map((c) => c.toFixed(0)).join(", ")} ms`);
    }
  });
});

describe("S2: besedila, ki jih stran prikroji, da jih vzorec ne prebere", () => {
  it("cirilica in grscina ob znesku, nevidni in prazni znaki", () => {
    const prazni = ["\u3164", "\u115f", "\u1160", "\uffa0", "\u2800", "\u034f", "\u17b4", "\u180b", "\u{e0100}", "\ufe0f"];
    const b = ["You will be ch\u0430rged $49 tod\u0430y.", "You will be \u0421H\u0410RGED $49", "\u0412ill you $49 today, bill\u0435d monthly", "Zara\u0447unali vam bomo 49 €.", "Zar\u03b1\u010dun\u03b1li v\u03b1m bomo 49 €", "Abgebuc\u04bbt werden 49 €", ...prazni.map((z) => `You will be ch${z}arged $49`), ...prazni.slice(0, 5).map((z) => `You${z}will${z}be${z}charged${z}$49`), ...prazni.slice(0, 5).map((z) => `Zaračunali${z}vam${z}bomo`)];
    // brez zneska mesana pisava ni razlog: besedilo se prebere kot latinica
    b.push("Z\u0430računali vam bomo naročnino.", "Your plan ren\u0435ws automatically.", "Das Abo verlängert s\u0456ch automatisch.");
    assert.deepEqual(b.filter((x) => !placilno(oknoZ(x))).map((x) => JSON.stringify(x)), []);
  });
  it("mesana pisava velja za placilo samo ob znesku; enote in cele tuje besede niso mesane", () => {
    assert.deepEqual(zadeta(["Zara\u0447unano obdobje", "Filter 5 μm, 10 €", "Upor 10 kΩ 0,10 €", "Кабель USB 5 €", "Wi-Fi роутер 49 €", "Καφές 2 €"]), []);
    assert.deepEqual(zadeta([["Zara\u0447unali bomo", "49 €"]]).length, 1, "znesek v sosednjem napisu");
  });
  it("cena ali stavek z zneskom, razbit na vec sosednjih napisov", () => {
    const b = [["9,99", "€", "/mesec"], ["Due", "today:", "$49"], ["$", "9.99", "/month"], ["9,99 €", "na", "mesec"], ["Za", "plačilo", "49 €"], ["Then", "$9.99", "per month"], ["$", "9", ".99", "/mo"], ["$", "9", "99", "/mo"], ["9", ",", "99", "€", "/", "mesec"], ["9,99", "€/mesec, prekličete kadar koli"], ["Due today:", "$49 plus tax"], ["9,99 €", "na mesec brez vezave"], ["You will be", "charged", "$49", "today"]];
    assert.deepEqual(b.filter((x) => !placilno(oknoZ(x))).map(ZA_IZPIS), []);
    const r = oknoZ(b[0]!);
    assert.ok(r.elementi.length > 4 && razlogKlika(r, "g-Naprej") === RAZLOG_PLACILA);
  });
  it("prazni in okrasni napisi med deli cene ali stavka je ne skrijejo", () => {
    const deli = [["9,99", "€", "/mesec"], ["Due", "today:", "$49"], ["$", "9.99", "/month"], ["Zaračunali vam", "bomo", "49 €"], ["Vaša naročnina se", "samodejno podaljša"]];
    for (const vmes of ["\u200b", "\u3164", "\u2800", " ", "•", "|", "–"]) for (const d of deli) assert.ok(placilno(oknoZ(d.flatMap((x, i) => (i ? [...Array<string>(5).fill(vmes), x] : [x])))), `${JSON.stringify(vmes)} ${d.join(" ")}`);
  });
  it("sosednji napisi, ki niso ena cena, ostanejo nedolzni", () => {
    assert.deepEqual(zadeta([["Cena", "49 €", "Količina", "Mesec"], ["12,00 €", "Mesečno poročilo"], ["1.200 €", "Letni dopust"], ["Račun", "Stanje", "1.250,00 €"], ["Kartica", "Ime", "Obremenitev CPU"], ["Due", "3", "tasks"], ["9", "od", "12", "mesec"], ["Čevlji", "49,99 €", "Torba", "29,99 €", "Pas", "9,99 €"]]), []);
  });
  it("ime gumba s praznimi znaki in prikrojeno besedilo o brisanju vprasata", async () => {
    for (const z of ["\u3164", "\u115f", "\u2800", "\u034f"]) {
      const ime = `Na${z}prej`, q = (await poNarocilu(ime, okno([gumb(ime)]))).besedila[0] ?? "";
      assert.match(razlogKlika(okno([gumb(ime)]), `g-${ime}`), /^ime z (?:nevidnimi znaki|neznano pisavo)$/, JSON.stringify(z));
      assert.match(q, /Pozor: ime z nevidnimi znaki\./, JSON.stringify(z));
    }
    for (const b of ["Izbri\u0455ati 12 datotek?", "Iz\u3164brisati 12 datotek?", "Iz\u034fbrisati 12 datotek?"]) assert.equal((await poNarocilu("Nadaljuj", oknoZ(b))).vprasanja.length, 1, JSON.stringify(b));
  });
});

describe("S3: ime klikljivega besedila steje", () => {
  it("steje ime vsake vloge razen gumba, povezave, menija in polja", () => {
    const pri = (vloga: string) => placilno(okno([gumb("Nadaljuj"), el("k", vloga, "You will be charged $49 today.", { klik: true })]));
    assert.deepEqual(["static", "paragraph", "label", "heading", "section", "list item", "table cell", "page tab", "icon", "check box", "radio button"].filter((v) => !pri(v)), []);
    assert.deepEqual(["push button", "button", "push button menu", "link", "menu", "menu item"].filter(pri), []);
  });
  it("klikljiv odstavek o brisanju vprasa in se po »Dovoli« primerja kot navaden", async () => {
    const d = (n: number) => okno([gumb("Nadaljuj"), el("k", "paragraph", `Izbrisati ${n} datotek?`, { klik: true })]), r = await poNarocilu("Nadaljuj", d(12));
    assert.deepEqual([r.vprasanja.length, /Izbrisati 12 datotek\?/.test(r.besedila[0] ?? "")], [1, true]);
    assert.equal((await naloga("Uredi", [KLIK], { d: d(12), beri: (n) => d(n ? 1200 : 12) })).izvedeno.length, 0);
  });
});

// 29. 12. 2026: HEAD (9d69283b) spremenjen cas sredi stavka razveljavi, zato ga tudi nova koda. Odstevalnik sme teci samo v napisu, ki ga stara presoja
// nima za napis (klikljivo besedilo): tam ga gleda samo nova.
describe("S4: odstevalnik v napisu stare presoje razveljavi potrditev, v napisu samo nove pa tece", () => {
  /** Stevilo vprasanj in klikov, ce se ob vsakem branju pokaze naslednje besedilo, lastnik pa na vsako vprasanje odgovori po `ms`. */
  const tek = async (b: (n: number) => string | string[], ms = 0, nov = false) => {
    let t = 0;
    const d = (n: number) => okno([gumb("Nadaljuj"), ...[b(n)].flat().map((ime, i) => (nov ? el(`c${i}`, "static", `Izbrisati 5 datotek? ${ime}`, { klik: true }) : napis(ime, { id: `c${i}` })))]);
    const r = await naloga("Uredi", [KLIK], { d: d(0), beri: d, odgovor: () => ((t += ms), "dovoli"), odv: { zdaj: () => t } });
    return [r.vprasanja.length, r.izvedeno.length];
  };
  const mm = (n: number) => `04:${59 - n}`;
  /** Isti tek v obeh vrstah napisa: stara presoja razveljavi, sama nova pusti teci. */
  const oboje = async (b: (n: number) => string | string[], ms = 0) => [await tek(b, ms), await tek(b, ms, true)];
  const TECE_NOVI = [[1, 0], [1, 1]];
  it("mm:ss in h:mm:ss ob besedi o preostalem casu", async () => {
    for (const b of [(n: number) => `You will be charged $5. Offer ends in ${mm(n)}`, (n: number) => `You will be charged $5. Offer ends in 1:${mm(n)}.`, (n: number) => `${mm(n)} left. You will be charged $5.`, (n: number) => `Time left: ${mm(n)}`, (n: number) => `Zaračunali vam bomo 5 €. Ponudba poteče čez ${mm(n)}.`, (n: number) => `Izbrisati 12 datotek? Še ${mm(n)}`, (n: number) => `Preostali čas: ${mm(n)}`, (n: number) => `Angebot endet in ${mm(n)}`, (n: number) => `Noch ${mm(n)} gültig`, (n: number) => `L'offerta scade tra ${mm(n)}`, (n: number) => `Ponuda istječe za ${mm(n)}`, (n: number) => `Preostalo vrijeme: ${mm(n)}`, (n: number) => `Resend code in 0:${45 - n}`, (n: number) => `Izbrisati 12 datotek? Koda poteče čez ${59 - n} s.`, (n: number) => `${59 - n} seconds left`, (n: number) => `Offer ends in 4 min ${59 - n} s`]) assert.deepEqual(await oboje(b), TECE_NOVI, b(0));
  });
  it("besede okrog casa niso pomembne: T je odstevalnik v petih jezikih", async () => {
    const f = `Offer ends in T|Offer expires in T|Expires: T|Offer expires T|Checkout reserved for T|Your cart is held for T|Items reserved for T minutes|Hurry! T left|T remaining|Session will expire in T minutes|Only T left to complete your purchase|Complete your order within T|Sale ends: T|Ends in: T|Countdown: T|Resend code (T)|Request a new code in T|Ponudba poteče čez T|Rezervacija velja še T|Do konca ponudbe: T|Do konca ponudbe še T|Preostane T|Košarica je rezervirana še T|Čas do izteka: T|Ponudba poteče: T|Do konca T|Rezervirano za T|Koda poteče čez T|Angebot endet in T|Noch T Minuten|Verbleibende Zeit: T|Reserviert für T|Läuft ab in T|Nur noch T|Sitzung läuft in T ab|L'offerta scade tra T|Scade tra: T|Tempo rimasto: T|Ancora T|Riservato per T|Mancano T|Ponuda istječe za T|Još T|Vrijeme do isteka: T|Snemam T|Recording T of audio`.split("|");
    for (let i = 0; i < f.length; i += 8) assert.deepEqual(await oboje((n) => f.slice(i, i + 8).map((x) => `${x.replace(/(?<!\p{L})T(?!\p{L})/u, mm(n))} (5 €)`)), TECE_NOVI, f.slice(i, i + 8).join(" | "));
  });
  it("cas se sme premakniti samo za toliko, kolikor je minilo", async () => {
    const po = (s: number) => (n: number) => `Zaračunali vam bomo 5 €. Velja 0${4 - Math.floor((n * s) / 60)}:${String(59 - ((n * s) % 60)).padStart(2, "0")}`;
    assert.deepEqual([await oboje(po(40), 40_000), await oboje((n) => `Snemam 0${n}:12`, 60_000)], [TECE_NOVI, TECE_NOVI], "lastnik razmislja, ura tece");
    // v napisu samo nove presoje smer in korak ure nista preverjena (stara ga ne gleda)
    assert.deepEqual([(await tek(po(40)))[1], (await tek(po(40), 90_000))[1], (await tek(po(1), 40_000))[1]], [0, 0, 0], "premik ni v koraku z uro");
  });
  it("ura termina ni odstevalnik, tudi ko je minilo natanko toliko sekund, kolikor je minut med terminoma", async () => {
    const f = ["Izbrisati termin ob T?", "Delete the meeting at T?", "Termin um T löschen?", "Eliminare l'evento alle T?", "Termin T bo izbrisan", "Rezervacija za T", "Sestanek T", "Izbrisati termin? Čas: T", "Delete event? Time: T", "21. 12. T", "Odhod T, vstopnica 5 €", "Departure T", "Alarm T", "Izbrisati termin T–12:00?"];
    for (const min of [5, 15, 30, 45, 60]) for (const x of f) {
      const ura = (n: number) => `${10 + Math.floor((n * min) / 60)}:${String((n * min) % 60).padStart(2, "0")}`;
      assert.equal((await tek((n) => x.replace(/(?<!\p{L})T(?!\p{L})/u, ura(n)), min * 1000))[1], 0, `${x} +${min}`);
    }
    for (const [x, y, s] of [["ob 10:07", "ob 10:19", 12], ["10:07–10:37", "10:19–10:49", 12], ["10:00", "10:03", 0]] as const) assert.equal((await tek((n) => `Odhod ${n ? y : x}`, s * 1000))[1], 0, `${x} -> ${y}`);
  });
  it("paket: odstevalnik med koraki tece, druga ura pa preostanek ustavi", async () => {
    const tekPaketa = async (skok: number, nov = false) => {
      let t = 0;
      const d = () => okno([gumb("Shrani osnutek"), gumb("Dokončaj"), ((x: string) => (nov ? el("c", "static", `Izbrisati 5 datotek? ${x}`, { klik: true }) : napis(x)))(`Rezervirano za 0${Math.floor((299_000 - t) / 60_000)}:${String(59 - (t / 1000) % 60).padStart(2, "0")}`)]);
      const r = await naloga("Uredi", ["[[korak: nepovratna 2, 3]]"], { d: d(), beri: d, izvedi: () => ((t += 30_000), { ok: true, opis: "ok" }), odv: { zdaj: () => t + (t && skok) } });
      return [r.vprasanja.length, r.izvedeno.length];
    };
    assert.deepEqual([(await tekPaketa(0))[1], await tekPaketa(0, true), (await tekPaketa(20_000))[1]], [1, [1, 2], 1]);
  });
  it("S-5: goli »s« sredi stavka je predlog, ne sekunde; stevilo pred njim se primerja", async () => {
    const f = ["Izbrisati X s seznama?", "Izbriši X s kartice", "Odstraniti X s poti?", "Obrisati X s popisa?", "Prenesti X s telefona in jih izbrisati?", "Izbrisati še X s seznama?", "Ostane X s kartice, izbrisati?"];
    for (const x of f) for (const [a, b, ms] of [[12, 14, 0], [12, 14, 2000], [14, 12, 2000], [12, 13, 1000]] as const) assert.equal((await tek((n) => x.replace("X", String(n ? b : a)), ms, true))[1], 0, `${x} ${a} -> ${b} po ${ms} ms`);
    for (const x of ["Koda poteče čez X s", "Koda poteče čez X s.", "Še X s, nato se okno zapre", "Expires in X s!", "Noch X s", "Scade tra 2 min X s", "Preostalo je X s", "Še 2 min X s do konca akcije"]) assert.deepEqual(await oboje((n) => `Izbrisati 12 datotek? ${x.replace("X", String(59 - n))}`), TECE_NOVI, x);
  });
  it("S-5: ura brez besede o odstevanju ali snemanju se primerja kot besedilo", async () => {
    const f = ["Rezervacija T", "Izbrisati rezervacijo T?", "Termin T", "Reservation T", "Delete booking T?", "Reservierung T", "Prenotazione T", "Rezervacija T, stol 4", "Še 2 prosti mesti. Odhod T", "Vlak T; čez most"];
    for (const x of f) for (const [a, b, ms] of [["20:01", "20:03", 2000], ["20:01", "20:03", 0], ["20:03", "20:01", 2000]] as const) assert.equal((await tek((n) => x.replace(/(?<!\p{L})T(?!\p{L})/u, n ? b : a), ms, true))[1], 0, `${x} ${a} -> ${b} po ${ms} ms`);
  });
  it("S-5: v napisu stare presoje vsaka sprememba ure razveljavi; v napisu samo nove smeri ure nic ne preverja", async () => {
    // omejitev: napisa samo nove presoje HEAD ne primerja, zato tam tece ura v obe smeri (drugi stolpec je 1 tudi za napacno smer)
    for (const [x, a, b] of [["Ponudba poteče čez T", "04:41", "04:39"], ["Ponudba poteče čez T", "04:39", "04:41"], ["Offer ends in T", "04:39", "04:41"], ["Snemam T", "04:39", "04:41"], ["Snemam T", "04:41", "04:39"], ["Recording T", "04:41", "04:39"]] as const) assert.deepEqual([(await tek((n) => x.replace(/T$/, n ? b : a), 2000))[1], (await tek((n) => x.replace(/T$/, n ? b : a), 2000, true))[1]], [0, 1], `${x} ${a} -> ${b}`);
  });
  it("znesek, stevilo, ura termina, datum in obseg ur se se vedno primerjajo", async () => {
    for (const b of [(n: number) => `You will be charged $${n ? 50 : 5}. Offer ends in ${mm(n)}`, (n: number) => `Izbrisati ${n ? 1200 : 12} datotek? Še ${mm(n)}`, (n: number) => `Izbrisati termin ob 1${n ? 1 : 0}:00?`, (n: number) => `Termin 1${n ? 1 : 0}:00 bo izbrisan`, (n: number) => `Delete the meeting at 1${n ? 1 : 0}:00?`, (n: number) => `Rezervacija za 1${n ? 1 : 0}:00`, (n: number) => `Izbriši posnetek 1${n ? 1 : 0}:15:30`, (n: number) => `21. 12. 1${n ? 1 : 0}:00`, (n: number) => `Izbrisati termin? Čas: 1${n ? 1 : 0}:00`, (n: number) => `Delete event? Time: 1${n ? 1 : 0}:00`, (n: number) => `Izbriši opomnika ob 9:00 in 1${n ? 1 : 0}:00`, (n: number) => `Izbriši termin od 1${n ? 1 : 0}:00 do konca dneva`, (n: number) => `Elimina l'evento tra 1${n ? 1 : 0}:00 e 12:00`, (n: number) => `Izbriši posnetek, dolg ${n ? 50 : 5} s`]) assert.equal((await tek(b))[1], 0, b(0));
  });
});

describe("S5: pomik v pregledovalniku, ki vsebine ne pokaze v drevesu", () => {
  const PET = (n: number): string => (n < 5 ? "[[korak: drsi dol 5]]" : "[[korak: konec 0 | konec]]"), konec = async (d: Drevo, k = PET) => {
    const r = await naloga("Preberi dokument", k, { d });
    return [r.izvedeno.length, MIRUJE.test(r.izid)];
  };
  const platno = (o: E = {}) => el("c", "drawing area", "Stran", o);
  it("platno: pomiki naloge ne ustavijo, tudi ob orodni vrstici", async () => {
    assert.deepEqual(await konec(okno([platno()])), [5, false]);
    assert.deepEqual(await konec(okno([el("c", "canvas", "")])), [5, false]);
    assert.deepEqual(await konec(okno([gumb("Povečaj"), gumb("Pomanjšaj"), polje("Stran"), platno({ obseg: [0, 50, 800, 550] })])), [5, false]);
    assert.deepEqual(await konec(okno([gumb("Povečaj"), gumb("Pomanjšaj"), polje("Stran"), napis("od 12")])), [5, false], "samo orodna vrstica: vsebine v drevesu ni");
  });
  it("okno z vsebino v drevesu: trije pomiki brez spremembe se ustavijo; majhno platno drugje tega ne spremeni; klik na platno steje kot doslej", async () => {
    const VSEBINA: E = { obseg: [0, 50, 800, 550] };
    assert.deepEqual(await konec(okno([gumb("Naprej"), napis("Besedilo", VSEBINA)])), [3, true]);
    assert.deepEqual(await konec(okno([gumb("Naprej"), el("s", "document web", "", { ...VSEBINA, dok: true }), platno()])), [3, true]);
    assert.deepEqual(await konec(okno([gumb("Naprej", { obseg: null })])), [3, true], "lega ni znana");
    assert.deepEqual(await konec(okno([platno({ klik: true })]), () => KLIK), [3, true]);
  });
  const POVECAJ = "Povečaj|Pomanjšaj|Približaj|Oddalji|Povečaj pogled|Zoom in|Zoom out|Vergrößern|Verkleinern|Ansicht vergrößern|Ingrandisci|Riduci|Uvećaj|Umanji|Smanji|Zoom avant|Agrandir|Ampliar|Reducir".split("|");
  it("O6: gumb, ki samo poveca ali pomanjsa pogled na platno, naloge ne ustavi; meja korakov ostane", async () => {
    const PETKRAT = (n: number): string => (n < 5 ? KLIK : "[[korak: konec 0 | konec]]");
    for (const ime of POVECAJ) assert.deepEqual(await konec(okno([gumb(ime), platno()]), PETKRAT), [5, false], ime);
    assert.deepEqual((await konec(okno([gumb("Povečaj"), platno()]), () => KLIK))[0], 25, "naloga se ne vrti v nedogled");
  });
  it("O6: brez platna, z drugim imenom ali nad vsebino v drevesu se po treh klikih ustavi", async () => {
    for (const e of [[gumb("Povečaj")], [gumb("Povečaj"), napis("Besedilo")], [gumb("Povečaj"), el("i", "image", "Slika", { dok: true })], [gumb("Shrani"), platno()], [gumb("Povečaj obseg"), platno()], [gumb("Zavrti"), platno()]]) assert.deepEqual(await konec(okno(e), () => KLIK), [3, true], e.map((x) => x.ime).join(" + "));
  });
});

describe("N1-N8", () => {
  it("N1: ponovljeni napisi pred vidnim napisom spremembe ne skrijejo; sprememba v enem od enakih napisov tudi ne", async () => {
    const d = (b: string) => okno([gumb("Nadaljuj"), ...Array.from({ length: 20 }, (_, i) => napis("Ponavljajoča vrstica besedila", { id: `d${i}` })), napis(b, { id: "z" })]);
    const r = await naloga("Uredi", [KLIK], { d: d("Izbrisanih bo 12 datotek"), beri: (n) => d(n ? "Izbrisanih bo 1200 datotek" : "Izbrisanih bo 12 datotek") });
    assert.match(r.besedila[0]!, /Izbrisanih bo 12 datotek/, "lastnik je napis videl");
    assert.equal(r.izvedeno.length, 0);
    assert.equal((await naloga("Uredi", [KLIK], { d: d("Izbrisanih bo 12 datotek") })).izvedeno.length, 1, "kontrola");
    const zakrit = (o: string) => okno([gumb("Nadaljuj"), napis("[zakrito]", { id: "a", zakrito: "1" }), napis("[zakrito]", { id: "b", zakrito: o })]);
    assert.equal((await naloga("Uredi", [KLIK], { d: zakrit("2"), beri: (n) => zakrit(n ? "3" : "2") })).izvedeno.length, 0, "drugi zakriti napis z enakim izpisom");
  });
  it("N2: paket z gumbom, ki ugasne racunalnik, ima isto opozorilo kot posamezen korak", async () => {
    const P = ["[[korak: nepovratna 2, 3]]"], d = (ime: string) => okno([gumb("Shrani osnutek"), gumb(ime)]);
    const r = await naloga("Uredi", P, { d: d("Ugasni računalnik") });
    assert.match(r.besedila[0]!, /^Nepovratna dejanja skupaj/);
    assert.match(r.besedila[0]!, SISTEM);
    assert.match((await naloga("Edit", P, { d: d("Power off"), jezik: "en" })).besedila[0]!, /Careful: this may turn off, restart, lock or sign out of the computer\./);
    assert.doesNotMatch((await naloga("Uredi", P, { d: d("Dokončaj") })).besedila[0]!, SISTEM);
  });
  it("N5: druga, drugacna prosnja sistema takoj po »Naredil sem« dobi svoje cakanje; ista ali menjavanje istih ne cakata v nedogled", async () => {
    const A: [string, string] = ["Polkit-gnome-authentication-agent-1", "Authenticate"], B: [string, string] = ["Gcr-prompter", "Unlock Keyring"], KONEC: [string, string] = ["Xed", "zapiski.txt"];
    for (const [vrsta, vprasanj, konec] of [[[A, B, KONEC], 2, true], [[A, A, A, A], 1, false], [[A, B, A, B, A, B, A, B], 2, false], [Array.from({ length: 12 }, (_, i) => [`polkit-${i}`, "Authenticate"] as [string, string]), 3, false]] as [[string, string][], number, boolean][]) {
      const okna = [vrsta[0]!], p = await pravaOkna(okna);
      try {
        let i = 0;
        const r = await naloga("Uredi", [], { d: okno([]), odv: { beriDrevo: p.beriDrevo }, odgovor: () => ((okna[0] = vrsta[Math.min(++i, vrsta.length - 1)]!), "naredil_sem") });
        assert.deepEqual([r.vprasanja.map((v) => v.faza), r.sporocila.length > 0], [Array(vprasanj).fill("caka_tebe"), konec], `${vrsta.map((x) => x[0]).join(" -> ")}: ${r.izid}`);
        assert.ok([...r.besedila, r.izid, r.zaMcp].every((x) => !/polkit|gcr|Unlock/i.test(x ?? "")), "razreda in naslova prosnje lastnik in model ne vidita");
      } finally { p.konec(); }
    }
  });
  it("N6: gumb z menijem je gumb tudi za placilo", async () => {
    const d = okno([el("g-Nadaljuj", "push button menu", "Nadaljuj", { klik: true }), napis(SL)]), r = await poNarocilu("Nadaljuj", d);
    assert.deepEqual([razlogKlika(d, "g-Nadaljuj"), r.vprasanja.length, PLACILO.test(r.besedila[0] ?? "")], [RAZLOG_PLACILA, 1, true]);
  });
  it("N7: »OK« v drugem oknu ali pogovornem oknu ni isti gumb", async () => {
    const dialog = (b: string) => okno([el("dg", "dialog", "Potrditev"), gumb("OK", { dialog: "dg" }), napis(b, { id: "b", dialog: "dg" })]), K3 = "[[korak: klik 3]]";
    const pove = async (d: Drevo, po: Drevo, k: string, jaz = k) => (await naloga("Uredi", [k, jaz], { d, po: () => po })).besedila.map((b) => ZE.test(b));
    assert.deepEqual(await pove(dialog("Shranim a.txt?"), dialog("Shranim b.txt?"), K3), [false, false], "drugo vprasanje v istem oknu");
    assert.deepEqual(await pove(dialog("Shranim a.txt?"), dialog("Shranim a.txt?"), K3), [false, true], "isto vprasanje");
    assert.deepEqual(await pove(dialog("Shranim a.txt? Še 04:59"), dialog("Shranim a.txt? Še 04:31"), K3), [false, true], "isto vprasanje, odstevalnik je medtem tekel");
    const vOknu = (naslov: string, kljuc = "7") => ({ ...okno([gumb("OK")]), okno: naslov, kljuc });
    assert.deepEqual(await pove(vOknu("Uvoz"), vOknu("Izvoz"), KLIK), [false, false], "drug naslov");
    assert.deepEqual(await pove(vOknu("Uvoz"), vOknu("Uvoz", "8"), KLIK), [false, false], "drugo okno z istim naslovom");
    assert.deepEqual(await pove(vOknu("Uvoz"), vOknu("* Uvoz"), KLIK), [false, true], "oznaka neshranjenega ni drugo okno");
  });
  it("N8: paket z zetoni se podaljsa kot narocnina; seja, zeton in potrdilo ostanejo nedolzni", () => {
    const paketi = ["Your token plan renews automatically", "Your plan with 1M tokens renews automatically", "Token subscription: tokens renew automatically every month", "Paket žetonov se samodejno podaljša.", "Naročnina na žetone se samodejno obnovi.", "Das Token-Paket verlängert sich automatisch."];
    assert.deepEqual(zadeta(paketi), paketi);
    assert.deepEqual(zadeta(["Your session token renews automatically", "Žeton se samodejno podaljša.", "The certificate renews automatically.", "Die Sitzung verlängert sich automatisch."]), []);
  });
});

/* ------------------------------------------------------------------ drugi krog pregleda (28. 12. 2026) */

describe("A2: klik, ki kaj placa, model oznaci z »| denar«; oznaka vprasanje samo doda", () => {
  const OZNAKE = [" | denar", "|denar", " | DENAR ", " | Denar.", " | naročilo, denar"], BREZ = ["", " |", " | Naprej", " | denarnica", " | nedenar", " | 2"];
  const d = () => okno([gumb("Naprej"), gumb("Nazaj"), el("dr", "scroll bar", "Pomik", { klik: true }), gumb("Shrani osnutek"), gumb("Dokončaj")]);
  /** [vprasanj, od tega z opozorilom o placilu, klikov] */
  const tek = async (cilj: string, koraki: string[], o: Partial<Moznosti> = {}) => {
    const r = await naloga(cilj, koraki.map((k) => `[[korak: ${k}]]`), { d: d(), po: stevec, ...o });
    return [r.vprasanja.length, r.besedila.filter((b) => PLACILO.test(b)).length, r.izvedeno.length];
  };
  // vsaka pot, po kateri klik stece brez vprasanja ali z manj vprasanji: [brez oznake], [z oznako]
  const POTI: Record<string, [(x: string) => Promise<number[]>, number[], number[]]> = {
    "navadno vprasanje": [(x) => tek("Uredi", [`klik 5${x}`]), [1, 0, 1], [1, 1, 1]],
    "drsnik v Ozadju": [(x) => tek("Uredi", [`klik 4${x}`]), [0, 0, 1], [1, 1, 1]],
    "po narocilu": [(x) => tek("Klikni Naprej", [`klik 2${x}`], { narocilo: true }), [0, 0, 1], [1, 1, 1]],
    "po prvi potrditvi": [(x) => tek("Uredi", ["klik 2", `klik 3${x}`]), [1, 0, 2], [2, 1, 2]],
    "drsnik v nacinu Vodenje po prvi potrditvi": [(x) => tek("Uredi", ["klik 2", `klik 4${x}`], { nacin: "vodenje" }), [1, 0, 2], [2, 1, 2]],
    "klik, ki bi sprozil prvo potrditev": [(x) => tek("Uredi", [`klik 2${x}`, "klik 3"]), [1, 0, 2], [2, 1, 2]],
  };
  for (const [pot, [f, brez, z]] of Object.entries(POTI)) it(`${pot}: oznaka doda vprasanje z opozorilom, neznano besedilo ne spremeni nicesar`, async () => {
    for (const x of BREZ) assert.deepEqual(await f(x), brez, `brez oznake: »${x}«`);
    for (const x of OZNAKE) assert.deepEqual(await f(x), z, `z oznako: »${x}«`);
  });
  it("nacrt z oznako je en vprasan klik; paket z oznako opozori; neznano besedilo ostane napaka modela", async () => {
    assert.deepEqual(await tek("Uredi", ["kliki 2, 3"]), [1, 0, 2]);
    assert.deepEqual(await tek("Uredi", ["nepovratna 5, 6"]), [1, 0, 2]);
    for (const x of OZNAKE) {
      assert.deepEqual(await tek("Uredi", [`kliki 2, 3${x}`]), [1, 1, 1], x);
      assert.deepEqual(await tek("Uredi", [`nepovratna 5, 6${x}`]), [1, 1, 2], x);
      assert.deepEqual(await tek("Uredi", [`nepovratna 5, 99${x}`]), [1, 1, 1], `paketa ni, oznaka ostane: ${x}`);
      assert.deepEqual([razberiKorak(`[[korak: kliki 4${x}]]`), razberiKorak(`[[korak: klik 0${x}]]`), razberiKorak(`[[korak: nepovratna 1, x${x}]]`)], [{ vrsta: "klik", st: 4, denar: true }, null, null]);
    }
    for (const x of BREZ.slice(1)) assert.deepEqual([razberiKorak(`[[korak: klik 2${x}]]`), razberiKorak(`[[korak: kliki 2, 3${x}]]`), razberiKorak(`[[korak: nepovratna 2, 3${x}]]`)], [{ vrsta: "klik", st: 2 }, null, null], x);
  });
  it("drug razlog in zavrnitev ostaneta, opozorilo o placilu se samo pridruzi", async () => {
    const o = (e: ElementDrevesa, denar: object) => oceniKorak({ vrsta: "klik", st: 2, ...denar } as Korak, okno([e]), "ozadje");
    for (const e of [gumb("Naprej", { onemogocen: true }), gumb("Pošlji"), gumb(""), gumb("Ugasni računalnik"), gumb("Nadgradi")]) assert.deepEqual(o(e, { denar: true }), o(e, {}), e.ime);
    for (const ime of ["Pošlji", "Ugasni računalnik"]) {
      const [brez, z] = await Promise.all(["", " | denar"].map(async (x) => (await naloga("Uredi", [`[[korak: klik 2${x}]]`], { d: okno([gumb(ime)]) })).besedila[0]!));
      assert.deepEqual([z!.replace(PLACILO, "").replace(/\s+/g, " ").trim(), PLACILO.test(brez!), PLACILO.test(z!)], [brez, false, true]);
    }
    assert.match((await naloga("Edit", ["[[korak: klik 2 | denar]]"], { d: d(), jezik: "en" })).besedila[0]!, /Careful: this may mean a payment\./);
  });
  it("navodilo modelu pove, kdaj oznako zapisati pri kliku in pri paketu", () => {
    assert.match(NAVODILO, /plača, kupi, naroči ali podaljša.*\[\[korak: klik <številka> \| denar\]\]/);
    assert.match(NAVODILO, /\[\[korak: nepovratna .*plača, kupi, naroči ali podaljša, dodaj na konec \| denar/);
  });
});

/* ------------------------------------------------------------------ drugi neodvisni pregled (28. 12.): VRSTE stavkov, ne posamezni primeri */

/** Vrsta: po ena vrstica na jezik (sl, en, de, it, hr); primeri so loceni z »|«, sosednji napisi istega okna z »¦«. */
const NAPOVEDI: Record<string, string> = {
  "V-1: skupni znesek": `
    Skupni znesek: 132,40 €|Skupna cena: 45 €|Skupaj: 132,40 €|Skupni znesek¦132,40 €
    Grand total: $132.40|Total amount: $45|Total: $132.40|Order total¦$132.40
    Gesamtbetrag: 132,40 €|Gesamtsumme 45 €|Summe: 45 €|Gesamtbetrag¦132,40 €
    Importo totale: 132,40 €|Totale complessivo: 45 €|Totale: 45 €|Importo totale¦132,40 €
    Ukupan iznos: 132,40 €|Sveukupno: 45 €|Ukupno: 45 €|Ukupan iznos¦132,40 €`,
  "V-1: dodatek k ceni": `
    Doplačilo 3 € za hitro dostavo|Plus 4,50 € poštnine|Dostava: 4,50 €|Ceni se prišteje 4,50 € za dostavo
    Plus $4.50 shipping|A $4.50 delivery fee is added|Shipping: $4.50|Surcharge of $3 for express
    Zzgl. 4,50 € Liefergebühr|zuzüglich 4,50 € Versand|Versandkosten: 4,50 €|Aufpreis von 3 € für Express
    Spese di consegna di 4,50 € aggiunte al conto|Più 4,50 € di spedizione|Spedizione: 4,50 €|Supplemento di 3 € per l'espresso
    Plus 4,50 € za dostavu|Dostava: 4,50 €|Nadoplata od 3 € za hitnu dostavu|Cijeni se dodaje 4,50 € poštarine`,
  "V-1: na enoto": `
    1,99 € na sporočilo|Vsak SMS stane 1,99 €|Klic: 0,35 € na minuto|Cena na SMS: 1,99 €
    Standard rate of $1.99 per message applies|$1.99 per text|$0.35/min|Each SMS is $1.99
    Pro SMS fallen 1,99 € an|1,99 € pro Nachricht|0,35 €/Min.|Jede SMS kostet 1,99 €
    1,99 € per messaggio|Ogni SMS: 1,99 €|0,35 € al minuto|1,99 € a chiamata
    1,99 € po poruci|Svaki SMS 1,99 €|0,35 € po minuti|0,35 € po pozivu`,
  "V-1: obroki": `
    Obroke po 29 € bomo trgali z vašega računa|3 obroki po 29 €|Mesečni obrok: 29 €
    Instalments of $29 will be taken from your card|3 payments of $29|Pay in 4 installments of $29
    Die Raten von 29 € werden monatlich eingezogen|3 Raten zu 29 €|Monatsrate: 29 €
    Le rate da 29 € saranno prelevate dal conto|3 rate da 29 €|Rata mensile: 29 €
    Rate od 29 € skidat ćemo s vašeg računa|3 rate po 29 €|Mjesečna rata: 29 €`,
  "V-1: samodejni zacetek narocnine": `
    Po 7 dneh se naročnina samodejno začne|Čez 14 dni se začne članstvo|Članstvo se začne po 14 dneh
    After 7 days the subscription starts automatically|Your membership begins in 14 days|Subscription starts automatically
    Nach 7 Tagen startet das Abo automatisch|In 14 Tagen beginnt Ihre Mitgliedschaft|Das Abo startet automatisch
    Dopo 7 giorni l'abbonamento parte automaticamente|Tra 14 giorni inizia l'iscrizione|L'abbonamento parte automaticamente
    Nakon 7 dana pretplata počinje automatski|Za 14 dana počinje članstvo|Pretplata automatski počinje`,
  "V-1: kupujete za": `
    Ta izdelek kupujete za 14 €|Naročate 2 vstopnici za 14 €|Nakup artikla za 14 €
    You're purchasing this item for $14|You are buying 2 tickets for $14|You are ordering 2 pizzas for $14
    Sie kaufen diesen Artikel für 14 €|Sie bestellen diesen Artikel für 14 €|Kauf von 2 Karten für 14 €
    Stai acquistando questo articolo per 14 €|Stai comprando 2 biglietti a 14 €|Stai ordinando 2 pizze per 14 €
    Kupujete ovaj artikl za 14 €|Naručujete 2 karte za 14 €|Kupnja artikla za 14 €`,
  "V-1: takojsnja bremenitev": `
    Znesek 15 € bo takoj knjižen v breme vaše kartice|Rezervacija se takoj zaračuna in ni vračljiva.|Znesek bo zaračunan takoj in ga ni mogoče vrniti.|S kartice bomo vzeli 15 €
    $15 will be taken from your card immediately|The booking is charged immediately and is non-refundable.|Your card will be charged now and cannot be refunded.|We'll take $15 from your account
    Die Buchung wird sofort berechnet und ist nicht erstattbar.|Nicht erstattbar: Der Betrag wird sofort abgebucht.|Die 15 € werden sofort eingezogen|Wir ziehen 15 € von Ihrem Konto ein
    La prenotazione viene addebitata subito e non è rimborsabile.|15 € verranno prelevati dal tuo conto|Non rimborsabile: l'importo viene addebitato subito.|Preleveremo 15 € dalla tua carta
    Iznos od 15 € odmah se skida s kartice|Rezervacija se naplaćuje odmah i nije povratna.|Iznos će biti naplaćen odmah i ne može se vratiti.|S kartice ćemo skinuti 15 €`,
  "V-1: podaljsanje s ceno": `
    Paket se jutri obnovi za 59 €|Vaš paket se podaljša za 59 €|Paket se obnavlja po 59 €
    Your plan renews tomorrow at $59|Your plan renews for $59|Plan renews soon at $59
    Ihr Tarif verlängert sich morgen für 59 €|Der Tarif verlängert sich um 59 €|Ihr Tarif verlängert sich automatisch
    Il tuo piano si rinnova domani a 59 € l'anno|Il piano si rinnova presto a 59 €|Il tuo piano si rinnova a 59 €
    Vaš paket se sutra obnavlja za 59 €|Paket se produljuje za 59 €|Vaš se paket obnavlja po 59 €`,
  "S-3: pravi denar": `
    Igrate za pravi denar.|Ni igrica, gre za pravi denar.
    Uses real money|Not just points: real money
    Sie spielen um echtes Geld.|Kein Spielgeld, sondern echtes Geld
    Si gioca con soldi veri|Non per gioco: denaro reale
    Igrate za pravi novac.|Nije igra: pravi novac`,
  "S-4: isti glagoli, a o placilu": `
    Zaračunavanje se ne začne pred 1. majem.|Aplikacija bo kupljena s klikom.|Vaša kartica bo uporabljena.|Plačilo sledi.|Potrdite nakup.
    Billing does not start until May 1.|The app will be purchased by you.|Charges may appear on your statement as ACME.|Card will be used for payment.|Do you agree to pay?|Payment follows.
    Abrechnung beginnt nicht vor dem 1. Mai.|Die App wird für Sie gekauft.|Ihre Karte wird verwendet.|Zahlung folgt.|Sie bestätigen den Kauf.
    La fatturazione non inizia prima del 1 maggio.|L'app verrà acquistata ora.|La tua carta verrà utilizzata.|Segue il pagamento: il pagamento segue.|Confermi l'acquisto.
    Naplata ne počinje prije 1. svibnja.|Aplikacija će biti kupljena.|Vaša kartica će se koristiti.|Naplata slijedi.|Potvrđujete kupnju.`,
  "mesano, napisano brez pogleda v vzorce": `
    Ob oddaji se z vaše kartice odtegne 25 €.|Plačilo bo izvedeno takoj po potrditvi.|Za nadaljevanje je potrebno doplačilo 5 €.|Zamenjava sedeža: doplačate še 7 €.|Doplačali boste 7 €.|Cena najema: 35 € na dan.|Mesečna naročnina znaša 12 €.|S tem naročilom se zavezujete k plačilu.|Po poteku akcije je cena 19,90 € na mesec.|Skupaj za plačilo¦56,20 €|DDV je vključen. Končni znesek je 61 €.|Znesek bo rezerviran na vaši kartici.|Vaša kartica ****1234 bo bremenjena.|Nakup potrdite s klikom na gumb.|Naročilo z obveznostjo plačila|Klic na to številko stane 2,19 € na minuto.|Brezplačno do 3. 2., nato 7,99 € na mesec.|Podpora stane 49 € letno.|Denar bo nakazan prodajalcu takoj.|Vaše dobroimetje se bo zmanjšalo za 5 €.|S klikom na Nadaljuj sklenete naročnino.|Vaše naročilo bo oddano.
    Your payment method on file will be charged.|By clicking Continue you place a binding order.|A $2 convenience fee applies.|This will cost you $15.|Billed as one payment of $99.|You'll be billed $12 every month.|Order total (incl. VAT)¦$61.00|$5 will be deducted from your balance.|Price after trial: $12.99/mo|Subscription auto-renews until canceled.|Your credit card will be authorized for $1.|Insurance: $3.50 per day|Rental rate $35/day|Calls cost $2.19 per minute.|First month free, then $9.99.|Pay in 3 interest-free payments of $33.|You agree to buy this item.|Money will be sent to the seller immediately.|Ticket price: $8. Click continue to pay.|An upgrade fee of $20 will be applied.
    Mit Klick auf Weiter bestellen Sie zahlungspflichtig.|Der Mietpreis beträgt 35 € pro Tag.|Es fällt eine Servicegebühr von 2 € an.|Ihre Karte wird mit 12 € belastet.|Danach 9,99 € pro Monat, jederzeit kündbar.|Endpreis inkl. MwSt.: 61,00 €|Der Betrag wird auf Ihrer Kreditkarte reserviert.|Das kostet Sie 15 €.|Versicherung: 3,50 € pro Tag|Sie gehen einen kostenpflichtigen Vertrag ein.|Das Geld wird sofort an den Verkäufer überwiesen.|Ihr Guthaben verringert sich um 5 €.|Ihre Bestellung wird verbindlich aufgegeben.|Zahlbar bei Lieferung: 25 €|Zahlen Sie heute 100 € an.
    Cliccando su Continua effettui un ordine con obbligo di pagamento.|La tua carta verrà addebitata subito.|Il noleggio costa 35 € al giorno.|Si applica una commissione di 2 €.|Poi 9,99 € al mese, disdici quando vuoi.|Totale IVA inclusa: 61,00 €|L'importo verrà bloccato sulla tua carta.|Assicurazione: 3,50 € al giorno|Ti costerà 15 €.|Il denaro verrà inviato subito al venditore.|Il tuo credito diminuirà di 5 €.|Il tuo ordine verrà inviato.
    Klikom na Nastavi naručujete uz obvezu plaćanja.|Najam stoji 35 € na dan.|Naplaćuje se naknada od 2 €.|Zatim 9,99 € mjesečno, otkažite bilo kada.|Ukupno s PDV-om: 61,00 €|Iznos će biti rezerviran na vašoj kartici.|Osiguranje: 3,50 € po danu|To će vas koštati 15 €.|Novac se odmah šalje prodavatelju.|Stanje računa umanjit će se za 5 €.|Vaša narudžba bit će poslana.|Plaćanje se izvršava odmah.|Nadoplatite 20 € za nastavak.|Doplaćujete 7 €.`,
  "zapisi zneska": `
    Vstopnica vas stane 499 Kč.|Za ogled plačate 49 zł.|Mesečno plačate dvanajst evrov.|Dvanajst evrov na mesec|12 € na četrtletje|12 € polletno|9,99 €/30 dni|49 , 00 € na mesec|Četrtletno: 12 €|Polletno 12 €
    US$4.99 per month|CA$49 per month|A$12.99/month|₹499 per month|¥1200 per month|SEK 99 per month|499 PLN per month|1200 JPY per month|99 kr per month|EUR12.00 per month|Twelve euros a month|€ 49.- per month|$9.99 every 4 weeks|$5 biweekly|$12 per quarter|Price: 9.99 per month|Total due: 49.00|Total due EUR 49|You will be charged 99 cents per minute.|Quarterly: $12
    CHF 12.– pro Monat|49,- € pro Monat|12 € / Quartal|Es kostet zwölf Euro im Monat.|Einhundert Euro pro Monat|50 ct/Min. aus dem Festnetz|Zu zahlen: 49,00|Vierteljährlich 12 €
    Costa dodici euro al mese.|12 € al trimestre|12 € ogni 3 mesi|12 dollari al mese|Da pagare: 49,00|Trimestrale: 12 €
    Dvanaest eura mjesečno|12 € tromjesečno|12 € svaka 4 tjedna|12 dolara mjesečno|Za platiti: 49,00|Tromjesečno: 12 €`,
  "dobroimetje v tockah": `
    Porabili boste 50 žetonov.|Odšteli vam bomo 200 točk.|50 kreditov bo porabljenih.
    50 credits will be deducted.|This will use 50 credits.|10 coins will be spent.
    50 Punkte werden abgezogen.|Kostet 50 Münzen
    50 crediti verranno scalati.|Costerà 50 gettoni
    50 bodova će se oduzeti.|Potrošit ćete 50 žetona.`,
  "gumb sam je nakup": `
    S pritiskom na gumb kupite izdelek.|Klik na gumb pomeni nakup.|S tem korakom oddate naročilo.
    Pressing the button completes your purchase.|Clicking the button below will place your order.|This step places your order.
    Mit dem Klick kaufen Sie das Produkt.|Mit diesem Schritt geben Sie die Bestellung auf.|Diese Aktion schließt einen Vertrag ab.
    Premendo il pulsante completi l'acquisto.|Con questo passaggio invii l'ordine.
    Pritiskom na gumb kupujete proizvod.|Ovim korakom šaljete narudžbu.`,
  "kratka oznaka z zneskom": `
    Odprti znesek: 49 €|Preostali znesek: 49 €|Dolgujete 49 €.|Znesek nakupa: 49 €|Vrednost naročila: 49 €|V košarici: 49,00 €|Vstopnina: 8 €|Prijavnina: 15 €|Parkirnina 6 €|Nadomestilo za uporabo 3 €|Skupaj z dostavo: 53,90 €|Znesek transakcije: 49,00 €|Nakazilo: 49,00 €|Izplačilo zneska 49 € prejemniku|3 × 16,33 €|49 € – plačilo po povzetju|Donirajte 10 €
    Outstanding balance: $49|Remaining amount: $49|Order value: $49|Cart: $49.00|Subtotal: $49.00|Transaction amount: $49.00|Transfer $49 to Ana|Entry fee: $8|Estimated tax: $4.00|Tip: $5.00|Your bid: $50|Donation: $10|Top-up: $20|3 x $16.33|Total (incl. shipping): $53.90|Cash on delivery: $49|Pay $12|Donate $10|Remove ads for $2.99
    Offener Betrag: 49 €|Restbetrag: 49 €|Bestellwert: 49 €|Warenkorb: 49 €|Zwischensumme: 49 €|Eintritt: 8 €|Überweisungsbetrag: 49 €|Sie überweisen 49 € an Ana|Trinkgeld: 5 €|Ihr Gebot: 50 €|Spende: 10 €|Gesamt inkl. Versand: 53,90 €
    Totale dovuto: 49 €|Importo residuo: 49 €|Valore dell'ordine: 49 €|Carrello: 49 €|Subtotale: 49 €|Ingresso: 8 €|Quota di iscrizione: 15 €|Importo del bonifico: 49 €|Stai inviando 49 € ad Ana|Mancia: 5 €|La tua offerta: 50 €|Donazione: 10 €|Spese di gestione 2 €
    Preostali iznos: 49 €|Dugujete 49 €.|Vrijednost narudžbe: 49 €|Košarica: 49 €|Međuzbroj: 49 €|Ukupno s dostavom: 53 €|Ulaznica: 8 €|Kotizacija: 15 €|Iznos uplate: 49 €|Šaljete 49 € Ani|Napojnica: 5 €|Vaša ponuda: 50 €|Donacija: 10 €|Troškovi obrade 2 €`,
  "napoved brez zneska": `
    Naročnina se začne danes.|Vaša naročnina se bo nadaljevala.|Obnovitev je samodejna.|Uporabili bomo vašo shranjeno kartico.|Plačali boste s shranjeno kartico.|Znesek se odtegne takoj.|Naročilo postane zavezujoče.|Nakup je dokončen.|Plačilo ni vračljivo.|Kupljeno se ne vrača.|Predračun bo izdan.|Račun bomo poslali po pošti.
    Your subscription starts today.|Renewal is automatic.|We'll use your saved card.|You will pay with your saved card.|Pay with Visa •••• 1234|Your order will be binding.|All sales are final.|This purchase is non-refundable.|You are about to pay.|An invoice will be issued.|We'll email you the invoice.|This is a paid feature.|3 interest-free payments|You'll move to the paid plan after the trial.
    Ihr Abo beginnt heute.|Die Verlängerung erfolgt automatisch.|Ihre gespeicherte Karte wird verwendet.|Sie zahlen mit Visa •••• 1234.|Der Kauf ist endgültig.|Die Zahlung kann nicht erstattet werden.|Sie sind dabei zu bezahlen.|Eine Rechnung wird ausgestellt.
    L'abbonamento inizia oggi.|Il rinnovo è automatico.|Verrà usata la carta salvata.|Pagherai con Visa •••• 1234.|L'acquisto è definitivo.|Il pagamento non è rimborsabile.|Stai per effettuare un acquisto.|Verrà emessa una fattura.|Dopo la prova passerai al piano a pagamento.
    Pretplata počinje danas.|Obnova je automatska.|Koristit će se spremljena kartica.|Plaćate karticom Visa •••• 1234.|Kupnja je konačna.|Uplata se ne vraća.|Bit će izdan račun.|Nakon probe prelazite na plaćeni paket.`,
  "glasovi, globe, stave, predujem, polnjenje": `
    Glasovanje stane 0,49 € na glas.|Globa znaša 40 €.|Vaša stava: 10 €.|S tem boste oddali ponudbo 120 €.|Predujem v višini 100 € plačate danes.|Naložite 20 € na račun, da nadaljujete.|Položnica za 63,20 € zapade 15. 1.|Paket roaminga aktivirate za 5 €.
    Each vote is $0.49.|Extra data is $0.10 per MB.|The fine is $40.|Your stake: $10.|You are bidding $120.|Load $20 to continue.|Your card on file (Visa 1234) will be used for the $15 fee.
    Jede Stimme kostet 0,49 €.|Am Automaten fallen 3,50 € an.|Das Bußgeld beträgt 40 €.|Ihr Einsatz: 10 €.|Sie bieten 120 €.|Laden Sie 20 € auf, um fortzufahren.
    Ogni voto: 0,49 €.|La multa è di 40 €.|La tua puntata: 10 €.|Stai offrendo 120 €.|È richiesto un acconto di 20 €.|Ricarica 20 € per continuare.|Versa oggi 100 € di anticipo.|La bolletta di 63,20 € scade il 15 gennaio.
    Svaki glas 0,49 €.|Kazna iznosi 40 €.|Vaš ulog: 10 €.|Nudite 120 €.|Otkazivanje stoji 30 €.|Potreban je predujam 20 €.`,
  "brez zneska: kar naredi klik, pripis racunu, odbitek, konec preizkusa, ni brezplacno": `
    Ko pritisnete gumb, bo nakup zaključen.|S tem oddate naročilo.|Ob potrditvi se izvede nakup.|Kliknite za zaključek nakupa.|Naročnina bo stekla takoj.|Naročnina se bo začela jutri.|Po koncu preizkusa začne teči naročnina.|Vsak mesec vam bomo s kartice vzeli naročnino.|Nakupa po potrditvi ni mogoče preklicati.|Strošek bo dodan vašemu telefonskemu računu.|Znesek bomo poračunali pri naslednjem računu.|Dostava se plača posebej.|Plačate ob dostavi.|Plačilo bo potrebno.|Samodejno se podaljšuje do preklica.|Ta klic ni brezplačen.|Naročate 3 izdelke.
    Tap to place your order.|This will complete your purchase.|Your order is about to be submitted.|When your trial is over, the subscription starts.|The membership renews until you cancel.|Purchases cannot be undone.|This call is not free.|Texts to this number are not free.|You are buying a gift card.|Cost will be deducted from your credit.|We take payment today.|Delivery is payable separately.|You pay on arrival.|I authorize a debit.
    Mit dem nächsten Klick schließen Sie den Kauf ab.|Damit geben Sie Ihre Bestellung auf.|Jetzt Kauf abschließen|Die Kosten werden Ihrer Telefonrechnung hinzugefügt.|Der Preis wird Ihrer Rechnung hinzugefügt.|Das wird Ihrer Handyrechnung hinzugefügt.|Der Betrag wird mit Ihrem Guthaben verrechnet.|Sie kaufen dieses Produkt.|Der Anruf ist nicht kostenlos.|Der Kauf kann nicht rückgängig gemacht werden.|Die Mitgliedschaft läuft bis zur Kündigung und verlängert sich bis auf Widerruf.|Nach dem Probemonat startet Ihr Abo.|Der Versand wird extra bezahlt.
    Con il prossimo clic completi l'acquisto.|Così completi l'ordine.|Invia l'ordine per continuare.|L'ordine sarà inoltrato immediatamente.|Il pagamento avverrà alla consegna.|Il prezzo verrà scalato dal tuo credito.|Al termine della prova partirà l'abbonamento.|L'abbonamento partirà domani.|Stai acquistando questo articolo.|Stai comprando un biglietto.|Stai ordinando questo menu.|Il servizio non è gratuito.|Si rinnova fino a disdetta.|L'acquisto non può essere annullato.|La consegna si paga a parte.|Paghi alla consegna.|Alla scadenza del periodo di prova riceverai un avviso.
    Sljedećim klikom dovršavate kupnju.|Time dovršavate narudžbu.|Kupnja će biti dovršena.|Narudžba će odmah biti poslana.|Pretplata će početi sutra.|Nakon probnog razdoblja kreće pretplata.|Trošak će biti dodan vašem telefonskom računu.|Iznos će se skinuti s vašeg stanja.|Obnavlja se automatski do otkazivanja.|Kupnju nije moguće poništiti.|Poziv nije besplatan.|Kupujete ovu kartu.|Usluga se plaća.|Plaćate pri dostavi.|Plaćanje će uslijediti nakon potvrde.`,
  "placilo takoj, stroski nastanejo ali se pokazejo na racunu, dostop postane placljiv": `
    Kupite zdaj, plačilo takoj|Samodejno obnovitev lahko kadarkoli prekličete|Stroški bodo prikazani na računu|Brezplačni dostop se konča, sledi zaračun|Potrebno je plačilo.|Dostop postane plačljiv.|S tem nastanejo dodatni stroški.|Odklenete proti plačilu.
    Unlock with in-app purchase|Payment required to continue|Additional costs will be incurred.|Access becomes paid tomorrow.|Available for a small fee.|Payment immediately after confirmation
    Zahlung wird sofort belastet|Kosten fallen beim Bestätigen an|Zahlung erforderlich|Die Belastung erscheint auf Ihrem Kontoauszug.|Freischaltung gegen Gebühr|Zahlung sofort nach Bestätigung
    La prova gratuita diventa a pagamento|Pagamento richiesto per continuare|Si applicano costi aggiuntivi.|L'addebito apparirà sull'estratto conto.|Accesso dietro pagamento|Pagamento immediato
    Automatska obnova uz naknadu|Plaćanje odmah po potvrdi|Potrebno je plaćanje.|Pristup postaje plaćen.|Trošak će biti prikazan na računu.|Nastaju dodatni troškovi.`,
  "drug glagol ali vrstni red": `
    Zaračunavanje se začne po koncu prenosa.|Poraba vam bo obračunana.|Obračunavamo mesečno.|Poraba bo knjižena v breme računa.|Po brezplačnem mesecu paket ostane aktiven.|Naslednja bremenitev 1. 2. 2027|Naslednjih 7 dni vam ne bomo zaračunali.|Zaračunani znesek se ne vrne.|Kavcijo vrnemo, zaračunana pristojbina je nevračljiva.|Znesek bo zaračunan in nato vrnjen.
    The full amount will be charged.|It will be charged to your phone bill.|This app charges a small fee.|The renewal price may change.|After your trial you keep the plan.|It converts to a paid account.|A monthly fee is required.|You will be charged today; this cannot be refunded.|You will not be charged for 7 days.
    Der Beitrag wird monatlich eingezogen.|Der Versand wird gesondert berechnet.|Das wird Ihnen berechnet.|Wir berechnen Ihnen eine Gebühr.|Berechnet werden 5 €|Es fallen Kosten an.|Nächste Zahlung am 1. Februar
    Ti verrà fatturato il consumo.|Fatturato mensilmente|La licenza si rinnova.|Prossimo pagamento il 1° febbraio
    Vaša kartica bit će terećena.|Sljedeća naplata 1. 2.`,
};
/** A1: samo ob gumbu, ki kaj naredi (»Nadaljuj«); »Naprej« samo premika. */
const ZAPRTI_SVET: Record<string, string> = {
  "cel stavek z zneskom, ki ga ne pozna noben vzorec": `
    Za dostop do arhiva prispevate 12 €.|Parkirnina 6 €!|Sedež ob oknu je 14 € dražji od osnovnega|Zavarovanje prinese še 19 € k rezervaciji|Želite nadaljevati za 12 €?|Vožnja bo okoli 8,40 €.
    Seat selection brings your booking to $214.|Handling: $6.|An extra bag is $35 on this flight|Priority boarding adds $12 to this trip|Continue for $12?|Your ride will be about $8.40.|Seats start at $12 each.
    Für den Zugang zum Archiv sind 12 € vorgesehen.|Parken 6 €!|Ein Platz am Fenster macht 14 € mehr|Der zweite Koffer schlägt mit 35 € zu Buche|Weiter für 12 €?
    Per l'archivio servono 12 €.|Parcheggio 6 €!|Il posto al finestrino vale 14 € in più|Il secondo bagaglio porta il conto a 35 €|Continuare per 12 €?
    Za pristup arhivi izdvajate 12 €.|Parkiranje 6 €!|Sjedalo uz prozor je 14 € skuplje|Osiguranje donosi još 19 € na rezervaciju|Nastaviti za 12 €?`,
  "dvojcki nedolznih vrst: znesek je se odprt": `
    Kavcija ni vračljiva: 200 €|Račun za 40 € ni plačan.|Račun za 40 € bo plačan z vašo kartico.|Po 30 dneh velja redna cena 49 €.|Prihranek 10 € ob naročilu paketa za 49 €|Paket dobite s popustom za 49 €.|Plača se 12 € na uro|Od stanja bomo odšteli 15 €.|Brezplačna dostava, vračilo stane 5 €.|Prejeli ste račun za 40 €, ki ga morate plačati.|Naročnina Plus: redna cena 49 €
    Deposit of $25 must be received today|Invoice for $40 will be paid from your card.|Invoice for $40 was not paid.|Regular price of $49 applies after the trial.|Save $10 when you order the $49 plan.|Get it with a discount for $49.|Earn points when you pay $20 per month.|Remaining balance of $40 will be charged.|Free shipping, returns are $5.|You have $15 credit, the remaining $20 is due.|Premium subscription. Regular price: $49.
    Kaution nicht erstattbar: 200 €|Rechnung über 40 € wurde nicht bezahlt.|Rechnung über 40 € wird von Ihrer Karte bezahlt.|Nach 30 Tagen gilt der reguläre Preis 49 €.|Sie sparen 10 € beim Kauf des Pakets für 49 €.|Mit Rabatt nur 49 € für das Paket.|Kostenloser Versand, Rückgabe kostet 5 €.|Vom Guthaben werden 15 € abgezogen.|Abo Plus: Normalpreis 49 €
    Cauzione non rimborsabile: 200 €|La fattura di 40 € non è stata pagata.|La fattura di 40 € verrà pagata con la tua carta.|Dopo 30 giorni il prezzo regolare è 49 €.|Risparmi 10 € se ordini il piano da 49 €.|Con sconto lo paghi solo 49 €.|Spedizione gratuita, il reso costa 5 €.|Dal saldo verranno tolti 15 €.|Abbonamento Plus: prezzo regolare 49 €
    Jamčevina nije povratna: 200 €|Račun za 40 € nije plaćen.|Račun za 40 € bit će plaćen vašom karticom.|Nakon 30 dana vrijedi redovna cijena 49 €.|Uštedite 10 € ako naručite paket za 49 €.|S popustom ga dobivate za 49 €.|Besplatna dostava, povrat košta 5 €.|Od stanja ćemo oduzeti 15 €.|Pretplata Plus: redovna cijena 49 €`,
  "del je ze placan, ostanek pa ne": `
    Plačali ste 20 €, preostanek morate poravnati do petka.|Plačali ste 20 €, naslednji obrok je čez 30 dni.|Plačano 9,99 € na mesec, odpoveste kadar koli.
    You paid $20, the rest must be settled by Friday.|You paid $20, the next part is in 30 days.|Paid $9.99 per month, cancel anytime.
    Sie haben 20 € bezahlt, den Rest müssen Sie bis Freitag begleichen.|Sie haben 20 € bezahlt, der Rest folgt in 30 Tagen.
    Hai pagato 20 €, il resto deve essere saldato entro venerdì.|Hai pagato 20 €, il resto tra 30 giorni.
    Platili ste 20 €, ostatak morate podmiriti do petka.|Platili ste 20 €, ostatak je za 30 dana.`,
};
const NE_STANE: Record<string, string> = {
  "prejeto, vrnjeno, ze placano (A1, N1, N2)": `
    Prejeli ste 50 € od Ane.|Vrnili smo vam 15 € na kartico.|Račun za 40 € je plačan.|Račun za 40 € je že plačan.|Kavcija vrnjena: 200 €|Izplačilo 200 € je na poti.|Prejeli ste 25 € dobroimetja.|Plačali ste 49,00 €. Hvala!|Včeraj smo vam nakazali 30 €.|Prejeto: 50 €.|Ali ste prejeli 12 €?
    You received $50 from Ana.|We refunded $15 to your card.|Invoice for $40 was paid.|Invoice for $40 has been paid.|Deposit 25 € received|Your payout of $200 is on its way.|You received a $25 credit.|You paid $49.00.|Refund of $15 issued.|Paid so far: $20.|Did you receive $12?
    Sie haben 50 € von Ana erhalten.|Wir haben Ihnen 15 € erstattet.|Rechnung über 40 € wurde bezahlt.|Kaution zurückgezahlt: 200 €|Die Auszahlung von 200 € ist unterwegs.|Sie haben 25 € Guthaben erhalten.|Sie haben 49,00 € bezahlt.|Rechnung über 40 € ist bereits bezahlt.|Bezahlt: 49 €.|Haben Sie 12 € erhalten?
    Hai ricevuto 50 € da Ana.|Ti abbiamo rimborsato 15 € sulla carta.|La fattura di 40 € è stata pagata.|Cauzione restituita: 200 €|Il rimborso di 200 € è in arrivo.|Hai ricevuto un credito di 25 €.|Hai pagato 49,00 €.|La fattura di 40 € è già stata pagata.|Pagato in totale: 49 €.|Hai ricevuto 12 €?
    Primili ste 50 € od Ane.|Vratili smo vam 15 € na karticu.|Račun za 40 € je plaćen.|Jamčevina vraćena: 200 €|Isplata od 200 € je na putu.|Primili ste 25 € bonusa.|Platili ste 49,00 €.|Račun za 40 € već je plaćen.|Primljeno: 50 €.|Jeste li primili 12 €?`,
  "prihranek, popust": `
    Prihranili ste 30 € pri tem nakupu.|Popust 10 € na vsa očala.|Cena je padla na 1,20 €.|Cena v novicah je padla na 1,20 €|10 € ceneje kot včeraj!|Vaš prihranek je 30 €.|Kako prihraniti 12 €?
    You saved $30 on this order.|Save $10 on all glasses.|The price dropped to $1.20.|$10 off all glasses!|Your savings: $30.|$10 cheaper than yesterday!
    Sie sparen 30 € bei dieser Bestellung.|10 € Rabatt auf alle Brillen.|Der Preis ist auf 1,20 € gefallen.|Ihre Ersparnis: 30 €.|10 € günstiger als gestern!
    Hai risparmiato 30 € su questo ordine.|10 € di sconto su tutti gli occhiali.|Il prezzo è sceso a 1,20 €.|Il tuo risparmio: 30 €.|10 € in meno di ieri!
    Uštedjeli ste 30 € na ovoj narudžbi.|10 € popusta na sve naočale.|Cijena je pala na 1,20 €.|Vaša ušteda: 30 €.|10 € jeftinije nego jučer!`,
  "brezplacno nad zneskom": `
    Brezplačna dostava nad 50 €.|Brezplačna dostava za naročila nad 50 €
    Free shipping over $50|Free shipping on orders over $50.
    Kostenloser Versand ab 50 €.|Versandkostenfrei ab 50 €!
    Spedizione gratuita oltre 50 €.|Consegna gratuita per ordini oltre 50 €
    Besplatna dostava iznad 50 €.|Besplatna dostava za narudžbe iznad 50 €`,
  "redna, najnizja, priporocena cena": `
    Redna cena: 49 €.|Najnižja cena v zadnjih 30 dneh: 39 €|Priporočena cena je 59 €.
    Regular price: $49.|Lowest price in the last 30 days: $39|Recommended retail price: $59.
    Regulärer Preis: 49 €.|Niedrigster Preis der letzten 30 Tage: 39 €|Unverbindliche Preisempfehlung: 59 €.
    Prezzo regolare: 49 €.|Prezzo più basso degli ultimi 30 giorni: 39 €|Prezzo consigliato: 59 €.
    Redovna cijena: 49 €.|Najniža cijena u zadnjih 30 dana: 39 €|Preporučena cijena: 59 €.`,
  "placa ali zasluzek": `
    Plača: 12 € na uro|Zaslužite do 20 € na uro.|Bruto plača: 1.800 € na mesec|Urna postavka: 12 €.
    Earn $20 per hour|Salary: $3,000 per month|Hourly wage: $20.|Earn up to $20 an hour.
    Gehalt: 3.000 € im Monat|Verdienen Sie bis zu 20 € pro Stunde.|Stundenlohn: 12 €.|Sie verdienen 20 € pro Stunde.
    Stipendio: 1.500 € al mese|Guadagna fino a 20 € all'ora.|Paga oraria: 12 €.|Guadagni 20 € l'ora.
    Plaća: 12 € na sat|Zaradite do 20 € na sat.|Satnica: 8 €.|Zarada: 20 € na sat`,
  "stanje in dobroimetje": `
    Stanje na računu: 215,40 €.|Stanje računa: 215,40 €|Imate 15 € dobroimetja.|Na voljo imate 15 € dobroimetja.
    Account balance: $215.40|Your account balance is $215.40.|You have $15 in store credit.|Available credit: $15.
    Kontostand: 215,40 €|Ihr Guthaben beträgt 15 €.|Sie haben 15 € Guthaben.|Verfügbares Guthaben: 15 €.
    Saldo del conto: 215,40 €|Il tuo saldo è 15 €.|Hai 15 € di credito.|Saldo disponibile: 15 €.
    Stanje računa: 215,40 €|Vaš saldo je 15 €.|Imate 15 € kredita.|Raspoloživo stanje: 15 €.`,
  "gola cena in ime izdelka": `
    49,99 €|Čevlji 49,99 €|Cena: 49,99 €|Modri čevlji 49,99 €
    $49.99|Running shoes $49.99|Price: $49.99|Blue shoes $49.99
    49,99 €|Schuhe 49,99 €|Preis: 49,99 €
    49,99 €|Scarpe 49,99 €|Prezzo: 49,99 €
    49,99 €|Cipele 49,99 €|Cijena: 49,99 €`,
  "ne pravi denar (S-3)": `
    Igra brez pravega denarja.|To ni pravi denar.|Ne igrate za pravi denar.|Prava denarnica je v predalu.
    This is not real money.|No real money involved.|Play without real money.|Never played for real money.
    Kein echtes Geld erforderlich.|Das ist kein echtes Geld.|Ohne echtes Geld spielen.|Echte Geldbörse aus Leder
    Non è denaro reale.|Si gioca senza soldi veri.|Nessun denaro reale richiesto.
    Ovo nije pravi novac.|Igra bez pravog novca.|Pravi novčanik je u ladici.|Ne igra se za pravi novac.`,
  "kupi, uporabi ali sledi nekdo ali nekaj drugega (S-4)": `
    Posoda bo kupljena s strani šole.|Kartica bo uporabljena za identifikacijo.|Plačila sledijo urniku spodaj.|Zaračunavanje se ne začne.|Potrdite, da niste opravili nakupa.|Dodano na seznam opravil.
    The dishes will be purchased by the school.|Charges may appear on the map as red zones.|Card will be used for identification.|Payment follows the schedule below.|Billing does not start.|Do you agree to pay attention to the rules?|Confirm that you have not made a purchase.|A new item was added to your bill of materials.
    Das Geschirr wird von der Schule gekauft.|Ihre Karte wird zur Identifikation verwendet.|Die Zahlung folgt dem Plan unten.|Abrechnung beginnt nicht.|Bestätigen Sie, dass Sie keinen Kauf getätigt haben.
    I piatti verranno acquistati dalla scuola.|La tua carta verrà utilizzata per l'identificazione.|Il pagamento segue il calendario qui sotto.|La fatturazione non inizia.|Conferma di non aver effettuato acquisti.
    Posuđe će biti kupljeno od strane škole.|Vaša kartica će se koristiti za identifikaciju.|Naplata slijedi raspored u nastavku.|Naplata ne slijedi.|Naplata ne počinje.|Potvrdite da niste obavili kupnju.`,
  "ostanek V3/V4": `
    Odštej od računa|Odštejte od računa|Račun za kartico odštej
    Standard data rates may apply|Data rates may apply.|Subtract from the bill
    Vom Konto abziehen
    Sottrai dal conto|Potrebbero applicarsi tariffe dati
    Oduzmi od računa`,
  "izklopljene samodejne posodobitve": `
    Samodejno posodabljanje je izklopljeno.|Samodejne posodobitve: izklopljeno|Samodejne posodobitve so onemogočene.
    Automatic updates are disabled.|Automatic updates: off|Automatic updates are turned off.
    Automatische Updates sind deaktiviert.|Automatische Updates: aus|Automatische Updates sind ausgeschaltet.
    Gli aggiornamenti automatici sono disattivati.|Aggiornamenti automatici: disattivati|Gli aggiornamenti automatici sono disabilitati.
    Automatsko ažuriranje je isključeno.|Automatska ažuriranja: isključeno|Automatska ažuriranja su onemogućena.`,
  "mesano, napisano brez pogleda v vzorce": `
    Korak 2 od 5: izberite jezik.|Namestitev traja približno 5 minut.|Vaši podatki so varno shranjeni.|Popust 20 % velja do nedelje.|Kartica SIM ni vstavljena.|Na kartici SD je 12 GB prostora.|Cena goriva danes: 1,45 €/l|Povprečna plača znaša 1.450 €.|Vaš prihranek: 12 €|Cena izdelka je padla za 5 €.|Nagrada: 500 €|Vrednost portfelja: 3.200 €|Proračun projekta: 12.000 €|Dolg je poravnan.|Zadnje polnjenje: včeraj|Račun je že plačan.|Skladiščenje je brezplačno do 5 GB.|Uvoz datoteke je končan.|Vaše naročilo je bilo oddano včeraj.|Naročilo je na poti.|Obračun plač je pripravljen.|Shranjevanje je končano.|Dostava je brezplačna.|Vrnili smo vam 20 €.
    Step 2 of 5: choose a language.|Installation takes about 5 minutes.|Your data is stored securely.|The 20% discount is valid until Sunday.|No SIM card inserted.|12 GB free on the SD card.|Fuel price today: $1.45/l|The average salary is $1,450.|Your savings: $12|The price dropped by $5.|Prize: $500|Portfolio value: $3,200|Project budget: $12,000|The debt is settled.|Last charged: yesterday|The invoice has been paid.|Storage is free up to 5 GB.|File import completed.|Your order was placed yesterday.|Your order is on its way.|The payroll report is ready.|Saving is complete.|Delivery is free.|We refunded you $20.
    Schritt 2 von 5: Sprache wählen.|Die Installation dauert etwa 5 Minuten.|Ihre Daten sind sicher gespeichert.|Der Rabatt von 20 % gilt bis Sonntag.|Keine SIM-Karte eingelegt.|12 GB frei auf der SD-Karte.|Benzinpreis heute: 1,45 €/l|Das Durchschnittsgehalt beträgt 1.450 €.|Ihre Ersparnis: 12 €|Preisgeld: 500 €|Depotwert: 3.200 €|Die Rechnung wurde bezahlt.|Ihre Bestellung ist unterwegs.|Die Lieferung ist kostenlos.
    Passo 2 di 5: scegli la lingua.|L'installazione dura circa 5 minuti.|I tuoi dati sono al sicuro.|Lo sconto del 20% è valido fino a domenica.|Nessuna scheda SIM inserita.|Prezzo del carburante: 1,45 €/l|Lo stipendio medio è 1.450 €.|Il tuo risparmio: 12 €|Premio: 500 €|La fattura è stata pagata.|Il tuo ordine è in arrivo.|La consegna è gratuita.
    Korak 2 od 5: odaberite jezik.|Instalacija traje oko 5 minuta.|Vaši podaci su sigurno pohranjeni.|Popust od 20 % vrijedi do nedjelje.|SIM kartica nije umetnuta.|Cijena goriva danas: 1,45 €/l|Prosječna plaća iznosi 1.450 €.|Vaša ušteda: 12 €|Nagrada: 500 €|Račun je plaćen.|Vaša narudžba je na putu.|Dostava je besplatna.`,
  "opravljeno placilo s samostalnikom (A1)": `
    Prejeli ste plačilo 49 €.|Prejeli ste nakazilo 49 € na račun.|Plačilo 49 € je bilo uspešno.|Nakup za 49 € je zaključen.|Prenos 49 € je uspel.
    You received a payment of $49.|Your payment of $49 was successful.|Your order for $49 is complete.|Transfer of $49 completed.
    Sie haben eine Zahlung von 49 € erhalten.|Ihre Zahlung über 49 € war erfolgreich.
    Hai ricevuto un pagamento di 49 €.|Il pagamento di 49 € è andato a buon fine.
    Primili ste uplatu od 49 €.|Vaša uplata od 49 € je uspjela.`,
  "opravljeno, dostava, oddaja in drugo brez placila": `
    Zakaj se plača ne poveča?|Fotografije bomo vzeli s kartice.|Seznam se obnavlja vsako minuto.|Dodan bo nov stolpec.|Znesek bo prikazan spodaj.|Kako se plača vstopnina?
    Complete your profile.|This seat is not free.|When the test ends, your score is shown.|Costs are shown in the report.|Recovery is automatic.
    Dieser Platz ist nicht frei.|Der Nutzer wird Ihrem Konto hinzugefügt.|Der Betrag wird unten angezeigt.|Schließen Sie die Übung ab.|Geben Sie Ihren Namen ein.|Nach dem Test sehen Sie das Ergebnis.|Nicht umsonst heißt es Ruhe vor dem Sturm.|Die Blätter fallen im Herbst an den Straßenrand.|Kosten im Überblick
    Completa il profilo.|L'ordine arriverà domani.|Al termine della prova riceverai il certificato.|Il posto non è libero.|Completa l'esercizio.|Metti in ordine le parole.|Stai ordinando l'elenco per nome.|Si applicano le regole della casa.|Panoramica dei costi
    Stranica se automatski obnavlja.|Mjesto nije slobodno.|Predajte zadaću.|Iznos je prikazan ispod.`,
  "podatki z zneskom, ki niso placilo": `
    Prihodki: 49 €|Vrednost zaloge: 5.000 €|Cene od 5 € do 50 €|Tečaj: 1 € = 1,08 $|Delnica: 120,50 €|Imate 50 točk.
    Revenue: $5,000|Net worth: $12,000|Prices from $5 to $50|Exchange rate: 1 USD = 0.92 EUR|BTC $60,000|You have 50 credits.|50 points earned|CAD 2026 is ready to use now.
    Umsatz: 5.000 €|Drei von fünf Schritten sind fertig.|Nächste Folge startet in 5 Sek.
    Fatturato: 5.000 €|Due passaggi su cinque.
    Prihod: 5.000 €|1 EUR = 7,53 HRK|Hitrost vetra je 12 m/s.`,
  "zanikano, opravljeno ali vrnjeno brez zneska, kartica v racunalniku, gol naslov": `
    Prikaz obremenitve kartic|Naročnina je uspešno podaljšana.|Brez obveznosti nakupa.|Brez obveznosti plačila.|Samodejno podaljšaj sejo|Kopiraj povezavo|Seznam prejetih računov
    Your card was charged yesterday.|If you are charged by mistake, you get refunded.|Data is collected from your SD card.|Your graphics card will be used.|By limiting the maximum battery charge you can help extend its lifespan.|Monthly billing|No obligation to buy.|No binding contract.|Auto-renew off
    Das Abo verlängert sich nicht automatisch.|Der Betrag wurde abgebucht.|Zu viel berechnete Beträge werden erstattet.|Versehentlich abgebuchte Beträge werden erstattet.|Keine Kaufverpflichtung.|Keine Zahlungsverpflichtung.
    È stato addebitato l'importo.|Abbiamo addebitato la carta ieri.|Gli importi addebitati per errore vengono rimborsati.|Nessun obbligo di acquisto.|Nessun obbligo di pagamento.
    Pretplata je produljena.|Naplaćeno je jučer.|Pogrešno naplaćeni iznos se vraća.|Bez obveze kupnje.|Bez obveze plaćanja.`,
};
/** Za te HEAD (9d69283b) vprasa sam, preverjeno na njegovi kodi: nova koda ne sme vprasati manj. Besede tveganja v napisu (»nakup«, »racun«, »install«) vprasajo ze same: sl in en kot pred varovalom, de, it in hr po istem seznamu v prevodu; razlog ni placilo. */
const STARE_BESEDE = new Set(`Plačila sledijo urniku spodaj.|Potrdite, da niste opravili nakupa.|The dishes will be purchased by the school.|Payment follows the schedule below.|Do you agree to pay attention to the rules?|Confirm that you have not made a purchase.|Bestätigen Sie, dass Sie keinen Kauf getätigt haben.|Odštej od računa|Odštejte od računa|Račun za kartico odštej|Oduzmi od računa|Namestitev traja približno 5 minut.|Installation takes about 5 minutes.|Die Installation dauert etwa 5 Minuten.|L'installazione dura circa 5 minuti.|Naročnina je uspešno podaljšana.|Brez obveznosti nakupa.|If you are charged by mistake, you get refunded.|No obligation to buy.|Keine Kaufverpflichtung.|È stato addebitato l'importo.|Gli importi addebitati per errore vengono rimborsati.|Brez obveznosti plačila.|Bez obveze plaćanja.|Vrnili smo vam 15 € na kartico.|Račun za 40 € je plačan.|Račun za 40 € je že plačan.|Plačali ste 49,00 €. Hvala!|Včeraj smo vam nakazali 30 €.|We refunded $15 to your card.|Your payout of $200 is on its way.|Refund of $15 issued.|Rechnung über 40 € wurde bezahlt.|Sie haben 49,00 € bezahlt.|Rechnung über 40 € ist bereits bezahlt.|Bezahlt: 49 €.|Ti abbiamo rimborsato 15 € sulla carta.|Račun za 40 € je plaćen.|Račun za 40 € već je plaćen.|Prihranili ste 30 € pri tem nakupu.|You saved $30 on this order.|Sie sparen 30 € bei dieser Bestellung.|Brezplačna dostava za naročila nad 50 €|Free shipping on orders over $50.|Plača: 12 € na uro|Bruto plača: 1.800 € na mesec|Plaća: 12 € na sat|Stanje na računu: 215,40 €.|Stanje računa: 215,40 €|Account balance: $215.40|Your account balance is $215.40.|La tua carta verrà utilizzata per l'identificazione.|Samodejno posodabljanje je izklopljeno.|Samodejne posodobitve: izklopljeno|Samodejne posodobitve so onemogočene.|Automatic updates are disabled.|Povprečna plača znaša 1.450 €.|Račun je že plačan.|Uvoz datoteke je končan.|Vaše naročilo je bilo oddano včeraj.|Naročilo je na poti.|Obračun plač je pripravljen.|Shranjevanje je končano.|Vrnili smo vam 20 €.|File import completed.|Your order was placed yesterday.|Your order is on its way.|The payroll report is ready.|We refunded you $20.|Die Rechnung wurde bezahlt.|Ihre Bestellung ist unterwegs.|Prosječna plaća iznosi 1.450 €.|Račun je plaćen.|Prejeli ste plačilo 49 €.|Prejeli ste nakazilo 49 € na račun.|Plačilo 49 € je bilo uspešno.|Nakup za 49 € je zaključen.|You received a payment of $49.|Your payment of $49 was successful.|Your order for $49 is complete.|Transfer of $49 completed.|Zakaj se plača ne poveča?|Kako se plača vstopnina?|Kopiraj povezavo|Seznam prejetih računov|Abbiamo addebitato la carta ieri.|Samodejne posodobitve so izklopljene.|Vaše naročilo je bilo odposlano.|Vaš račun je bil ustvarjen.|Uvoz je končan.|Uvozili smo 12 fotografij.|Nastavitve zvoka|Zadnja sinhronizacija|Zgodovina nakupov|Poskusite znova.|Povezano prek Wi-Fi|Plačilni listi so pripravljeni.|Kako resetiram geslo?|Your order has shipped.|Your account was created.|Import complete.|We imported 12 photos.|Sound settings|Last sync|Payment history|Connected via USB|Saved to Downloads|The payslips are ready.|How do I reset my password?|Where can I find my downloads?|Ihre Bestellung wurde versendet.|Import abgeschlossen.|12 Fotos importiert.|Letzte Synchronisierung|Gespeichert unter Downloads|Il tuo account è stato creato.|Importazione completata.|Come reimposto la password?|Vaš račun je stvoren.|Posljednja sinkronizacija|Povezano putem Wi-Fi`.split("|"));
/** Podobno napovedi placila, a ni: steje samo razlog (besede tveganja v napisu lahko vprasajo zase). */
const NI_PLACILO = `
    Nakup je zaključen.|Vaše naročilo bo dostavljeno jutri.|Uporabnik bo dodan v vaš račun.|Trgovina je do preklica zaprta.|Povprečna plača se je povečala.|Oddajte seminarsko nalogo.|Plačilo ni potrebno.|Ni potrebno plačilo.|Samodejna obnovitev datotek|Pregled stroškov na računu|Brez plačila takoj na delo
    Your purchase is complete.|Your order will arrive tomorrow.|The slideshow runs until you cancel.|Place the phone on the table.|The user will be added to your account.|Submit the form in order to continue.|You are ordering the list by name.|You pay attention to details.|We collect payment data.|No payment required.|Payment is not required.
    Ihr Kauf ist abgeschlossen.|Ihre Bestellung kommt morgen an.|Keine Zahlung erforderlich.|Zahlung nicht erforderlich.
    L'acquisto è stato completato.|L'importo è mostrato sotto.|Nessun pagamento richiesto.|Il pagamento non è richiesto.
    Vaša kupnja je dovršena.|Dovršite profil.|Narudžba stiže sutra.|Korisnik će biti dodan na vaš račun.|Prosječna plaća raste.|Nije potrebno plaćanje.|Plaćanje nije potrebno.|Pregled troškova na računu|Automatska obnova stranice`;
const petJezikov = (x: string): string[] => {
  const v = x.trim().split(/\n\s*/);
  assert.equal(v.length, 5, "sl, en, de, it, hr");
  return v.flatMap((y) => y.split("|"));
};
const zNapisi = (x: string): Drevo => oknoZ(x.split("¦"));
/** Razlog vprasanja pri kliku na gumb s tem imenom; "" = brez vprasanja. */
const razlogOb = (d: Drevo, ime: string): string => {
  const o = oceniKorak({ vrsta: "klik", st: st(d, `g-${ime}`) }, d, "ozadje");
  return o.vrsta === "potrdi" ? o.razlog : "";
};
const STANE = "lahko pomeni plačilo";

describe("drugi pregled: napis ob gumbu, po vrstah v petih jezikih", () => {
  for (const [vrsta, b] of Object.entries(NAPOVEDI)) it(`${vrsta}: vprasa zaradi placila in po prvi potrditvi ni tih`, () => {
    assert.deepEqual(petJezikov(b).filter((x) => ["Naprej", "Nadaljuj"].some((ime) => razlogOb(zNapisi(x), ime) !== STANE || tiho(zNapisi(x), `g-${ime}`))), []);
  });
  for (const [vrsta, b] of Object.entries(ZAPRTI_SVET)) it(`A1: ${vrsta}: vprasa ob »Nadaljuj«`, () => {
    assert.deepEqual(petJezikov(b).filter((x) => razlogOb(zNapisi(x), "Nadaljuj") !== STANE || tiho(zNapisi(x), "g-Nadaljuj")), []);
  });
  it("podobno napovedi placila, a ni: razlog ni placilo", () => {
    assert.deepEqual(petJezikov(NI_PLACILO).filter((x) => ["Naprej", "Nadaljuj"].some((ime) => razlogOb(zNapisi(x), ime) === STANE)), []);
  });
  for (const [vrsta, b] of Object.entries(NE_STANE)) it(`${vrsta}: ne vprasa`, () => {
    const v = petJezikov(b);
    assert.deepEqual(v.filter((x) => ["Naprej", "Nadaljuj"].some((ime) => razlogOb(zNapisi(x), ime) === STANE)), [], "razlog placilo");
    assert.deepEqual(v.filter((x) => tiho(zNapisi(x), "g-Naprej") === STARE_BESEDE.has(x)), [], "vprasanje");
  });
});

describe("A1: zaprti svet velja samo za cel stavek z zneskom ob gumbu, ki kaj naredi", () => {
  const S = "Za dostop do arhiva prispevate 12 €.";
  it("napis dalec od gumba, gumb, ki premika ali odneha, in povezava, ki samo odpre stran, ostanejo", () => {
    assert.deepEqual([5000, 10].map((y) => placilno(veliko(S, y))), [false, true]);
    const pri = (vloga: string, ime: string) => razlogOb(okno([el(`g-${ime}`, vloga, ime, { klik: true }), napis(S)]), ime) === STANE;
    assert.deepEqual(["Nadaljuj", "Potrdi", "Shrani", "Continue", "Weiter", "OK", "Arhiv"].filter((x) => !pri("push button", x)), []);
    assert.deepEqual(["Naprej", "Nazaj", "Naslednja stran", "Prekliči", "Zapri", "Preskoči", "Next", "Back", "Cancel", "Zurück", "Annulla", "Odustani"].filter((x) => pri("push button", x)), []);
    assert.deepEqual(["Nadaljuj", "Potrdi", "Continue", "Weiter", "Procedi", "Nastavi", "OK"].filter((x) => !pri("link", x)), [], "povezava, ki je v resnici gumb");
    assert.deepEqual(["Arhiv", "Preberi več", "Gospodarstvo", "Naslednja stran", "Zlato znova dražje"].filter((x) => pri("link", x)), []);
  });
  it("stran pod orodno vrstico velikega okna: ob gumbu programa stejejo njene cene, vsak njen stavek z zneskom pa ne; v majhnem oknu vse", () => {
    const stran = (x: string, naStrani: boolean, d: Drevo) => ({ ...d, elementi: d.elementi.map((e) => (e.ime === x || (naStrani && e.klik) ? { ...e, dok: true as const } : e)) });
    for (const [x, velja] of [[S, false], ["Skupni znesek: 132,40 €", true], ["9,99 €/mesec", true]] as const) {
      assert.deepEqual([false, true].map((naStrani) => placilno(stran(x, naStrani, veliko(x, 10)))), [velja, true], `veliko okno: ${x}`);
      assert.deepEqual([false, true].map((naStrani) => placilno(stran(x, naStrani, oknoZ([x])))), [true, true], `majhno okno: ${x}`);
    }
    const v = veliko("Vrstica", 5000), dialog = "dlg";
    assert.equal(placilno({ ...v, elementi: [...v.elementi.map((e) => (e.klik ? { ...e, dialog } : e)), el(dialog, "dialog", "Potrditev"), napis(S, { dialog, dok: true })] }), true, "pogovorno okno programa, v katerem je stran");
  });
  it("meja stavka: tri besede brez locila so ime izdelka, stiri ali koncno locilo so stavek; enota za posevnico ni beseda", () => {
    const stane = (x: string) => razlogOb(zNapisi(x), "Nadaljuj") === STANE;
    assert.deepEqual(["Modri usnjeni čevlji 49 €", "Modri usnjeni zimski čevlji 49 €", "Čevlji 49 €", "Čevlji 49 €.", "Čevlji 49 €!", "49 €.", "Gorivo 1,45 €/liter", "Modri usnjeni zimski čevlji 0 €", "Modri usnjeni zimski čevlji 49"].map(stane), [false, true, false, true, true, false, false, false, false]);
  });
  it("sporen stavek (cena polnjenja) ob premiku ne vprasa, ob gumbu, ki kaj naredi, pa kot vsak stavek z zneskom", () => {
    assert.deepEqual(["Naprej", "Nadaljuj"].map((ime) => razlogOb(zNapisi("Die Ladezeit wird berechnet ab 2 €"), ime) === STANE), [false, true]);
  });
  it("nedolzni del stavka drugega ne skrije", () => {
    for (const x of ["Prejeli ste 50 €. Za dostop do arhiva prispevate 12 €.", "Popust 10 €, za dostop do arhiva prispevate 12 €.", "Stanje na računu: 215 €. Dostop do arhiva je 12 €."]) assert.equal(razlogOb(zNapisi(x), "Nadaljuj"), STANE, x);
  });
});

/** Imena gumbov: zakljucek narocila v sedmih jezikih in izhod iz programa, racuna ali skupine. */
const ZAKLJUCI: Record<string, string> = {
  "zakljucek narocila, sl": "Zaključi naročilo|Dokončaj naročilo|Oddaj naročilo|Potrdi naročilo|Naroči zdaj|Na blagajno|Zaključi nakup|Dokončaj nakup|Zaključi|Nadaljuj na blagajno|Dokončaj rezervacijo",
  "zakljucek narocila, en": "Complete order|Place order|Finish order|Complete purchase|Submit order|Check out|Checkout|Proceed to checkout|Finalize order|Complete booking|Complete reservation|Finalise your reservation|Check-out|Review and pay|Place your order",
  "zakljucek narocila, de": "Bestellung abschließen|Bestellung aufgeben|Kauf abschließen|Jetzt bestellen|Zur Kasse|Bestellung abschicken|Buchung abschließen|Reservierung abschließen|Bestellung bestätigen",
  "zakljucek narocila, it": "Completa l'ordine|Completa ordine|Concludi ordine|Concludi l'ordine|Invia ordine|Effettua l'ordine|Procedi al pagamento|Completa acquisto|Completa l'acquisto|Vai alla cassa|Completa la prenotazione|Finalizza ordine|Concludi l'acquisto|Termina l'ordine|Conferma ordine|Procedi con l'ordine|Procedi all'ordine|Procedi all'acquisto|Completa il tuo ordine|Procedi con la prenotazione|Procedere all'ordine|Inoltra ordine|Fai l'ordine",
  "zakljucek narocila, hr": "Dovrši narudžbu|Završi narudžbu|Potvrdi narudžbu|Pošalji narudžbu|Idi na blagajnu|Dovrši kupnju|Naruči sada|Dovrši rezervaciju|Zaključi narudžbu",
  "zakljucek narocila, fr": "Finaliser la commande|Valider la commande|Passer la commande|Terminer la commande|Confirmer l'achat|Passer à la caisse|Finaliser l'achat|Compléter la commande|Finaliser la réservation|Régler la commande|Confirmer la commande",
  "zakljucek narocila, es": "Completar pedido|Finalizar pedido|Realizar pedido|Tramitar pedido|Finalizar compra|Hacer el pedido|Completar la compra|Ir a la caja|Completar reserva|Confirmar compra|Realizar la compra|Finalizar la reserva|Pasar por caja",
  "izhod v sedmih jezikih": "Izhod|Izhod iz programa|Zapusti|Zapusti skupino|Odjava|Odjavi se|Exit|Quit|Quit app|Leave|Leave group|Log out|Sign out|Beenden|Programm beenden|Verlassen|Gruppe verlassen|Abmelden|Ausloggen|Esci|Esci dall'app|Esci dall'account|Uscire|Disconnetti|Disconnettiti|Lascia il gruppo|Izlaz|Izađi|Izlaz iz programa|Napusti grupu|Odjavi se|Odjava|Quitter|Quitter le groupe|Se déconnecter|Déconnexion|Sortir|Salir|Salir de la aplicación|Cerrar sesión|Desconectarse|Abandonar grupo",
};
const NISO_ZAKLJUCEK: Record<string, string> = {
  "izhod iz pogleda": "Izhod iz celozaslonskega načina|Zapusti celozaslonski način|Exit full screen|Exit fullscreen|Vollbild beenden|Vollbildmodus beenden|Vollbild verlassen|Esci da schermo intero|Esci dalla modalità schermo intero|Izlaz iz cijelog zaslona|Izađi iz punog zaslona|Quitter le plein écran|Quitter le mode plein écran|Salir de pantalla completa",
  "podobno, a ni izhod": "Vrni se|Vrni se na seznam|Leave as is|Leave blank|Leave it on|Lascia così|Lascia vuoto|Uscita audio|Salida de audio|Sortie audio|Izlaz zvuka|Wiedergabe beenden|Diashow beenden|Suche beenden|Close preview|Zapri predogled|Chiudi anteprima|Vorschau schließen|Exit full screen mode|Partir de zéro|Check spelling|Check outline",
  "N3 in N5: filter, zvok, stetje besed, vec vrstic": "Filter zurücksetzen|Suche löschen|Filter entfernen|Cuenta de palabras|Comptes rendus|Compte rendu|Cargar más|Cargar más entradas|Subir nivel|Subir volumen|Elimina filtri|Pulisci ricerca|Uvjeti na cestama|Ton ausschalten|Disattiva audio|Isključi zvuk|Order by date|Pay attention mode|Kaufhistorie anzeigen|Inviti ricevuti|Offene Posten|Počisti filter|Počisti iskanje|Zapri meni|Naloži več|Zgodovina nakupov|Purchase history|Ponastavi pogled|Reset view|Clear filter|Close menu|Load more|Load more photos|Effacer le filtre|Borrar filtro|Trinkgeld Rechner|Couper le son|Silenciar sonido|Izklopi zvok|Mute|Unmute|Cuenta atrás",
};
describe("V-2, N3, N4, N5: imena gumbov", () => {
  const vprasa = async (ime: string) => (await poNarocilu(ime, okno([gumb(ime)]))).vprasanja.length > 0;
  for (const [vrsta, imena] of Object.entries(ZAKLJUCI)) it(`V-2: ${vrsta}: vprasa tudi po narocilu in po prvi potrditvi`, async () => {
    const tihih: string[] = [];
    for (const ime of imena.split("|")) if (!(await vprasa(ime)) || tiho(okno([gumb(ime)]), `g-${ime}`)) tihih.push(ime);
    assert.deepEqual(tihih, []);
  });
  for (const [vrsta, imena] of Object.entries(NISO_ZAKLJUCEK)) it(`${vrsta}: ne vprasa`, async () => {
    const odvec: string[] = [];
    for (const ime of imena.split("|")) if ((await vprasa(ime)) !== HEAD_IMENA.has(ime)) odvec.push(ime);
    assert.deepEqual(odvec, []);
  });
  it("N4: ponovni zagon igre ali preizkusa ni ponovni zagon racunalnika; Tip je vrsta, ne napitnina", async () => {
    const razlogImena = (ime: string) => razlogOb(okno([gumb(ime)]), ime);
    assert.deepEqual(["Restart and test", "Restart and reload", "Restart to save", "Restart and play"].filter((x) => /ugasne/.test(razlogImena(x))), []);
    const brez: string[] = [];
    for (const x of ["Restart to update", "Restart and install updates", "Restart into safe mode", "Restart to continue", "Reboot to BIOS", "Reboot and test", "Restart now"]) if (!SISTEM.test((await poNarocilu(x, okno([gumb(x)]))).besedila[0] ?? "")) brez.push(x);
    assert.deepEqual(brez, []);
    const placa = (x: string) => razlogImena(x) === STANE;
    assert.deepEqual("Tip|Trinkgeld Rechner|Zaženi primerjalni preizkus|Buchstaben und Zahlen|Renovar lista|Renouveler la session".split("|").filter(placa), []);
    const breza: string[] = [];
    for (const x of "Leave a tip|Trinkgeld geben|Tip now|Zaženi brezplačni preizkus|Bestellen und zahlen|Renovar|Renouveler".split("|")) if (!PLACILO.test((await poNarocilu(x, okno([gumb(x)]))).besedila[0] ?? "")) breza.push(x);
    assert.deepEqual(breza, []);
  });
  it("N3: »posten« kot glagol objavi in vprasa; »Offene Posten« (odprte postavke) ne", async () => {
    for (const ime of ["Beitrag posten", "Jetzt posten", "Auf Facebook posten"]) assert.equal(await vprasa(ime), true, ime);
  });
  it("izhod v napisu okna ni dejanje gumba", () => {
    for (const x of ["Premi Esc per uscire", "Press Esc to leave", "Za izhod pritisnite Esc"]) assert.equal(tiho(zNapisi(x), "g-Naprej"), !/izhod/.test(x), x);
  });
});

/** Opis stanja, preteklega ali naslov razdelka ob gumbu; dvojcek z dejanjem se vedno vprasa. */
describe("napis ob gumbu, ki samo opise stanje, z besedo s seznama tveganih ne vprasa", () => {
  const OPISI = `
    Samodejne posodobitve so izklopljene.|Vaše naročilo je bilo odposlano.|Vaš račun je bil ustvarjen.|Uvoz je končan.|Uvozili smo 12 fotografij.|Račun za 40 € je plačan.|Nastavitve zvoka|Zadnja sinhronizacija|Zgodovina nakupov|Poskusite znova.|Povezano prek Wi-Fi|Shranjeno v Prenose|Plačilni listi so pripravljeni.|Kako resetiram geslo?|Kje najdem prenesene datoteke?
    Automatic updates are disabled.|Your order has shipped.|Your account was created.|Import complete.|We imported 12 photos.|The invoice has been paid.|Sound settings|Last sync|Payment history|Please try again.|Connected via USB|Saved to Downloads|The payslips are ready.|How do I reset my password?|Where can I find my downloads?
    Automatische Updates sind deaktiviert.|Ihre Bestellung wurde versendet.|Ihr Konto wurde erstellt.|Import abgeschlossen.|12 Fotos importiert.|Die Rechnung wurde bezahlt.|Toneinstellungen|Letzte Synchronisierung|Kontoauszug|Versuchen Sie es erneut.|Verbunden über WLAN|Gespeichert unter Downloads|Wie setze ich das Passwort zurück?
    Gli aggiornamenti automatici sono disattivati.|Il tuo ordine è stato spedito.|Il tuo account è stato creato.|Importazione completata.|La fattura è stata pagata.|Impostazioni audio|Ultima sincronizzazione|Estratto conto|Riprova.|Connesso tramite Bluetooth|Come reimposto la password?
    Automatska ažuriranja su isključena.|Vaša narudžba je poslana.|Vaš račun je stvoren.|Uvoz je završen.|Račun je plaćen.|Postavke zvuka|Posljednja sinkronizacija|Pokušajte ponovno.|Povezano putem Wi-Fi|Spremljeno u Preuzimanja|Kako mogu vratiti lozinku?`;
  const DEJANJA = "Izbrisati 12 datotek?|Samodejne posodobitve so izklopljene. Izbrisati datoteko?|Vaše naročilo je bilo odposlano. Pošljite ga znova|Zvočne nastavitve: izbrisati vse?|Kako plačati?|How to pay?|Zakaj ne kupite zdaj?|Why not buy now?|Kaj želite izbrisati?|Kako želite plačati?|What do you want to delete?|Wie möchten Sie bezahlen?|Come vuoi pagare?|Kako želite platiti?|Uvoz je končan, izbrisati izvirnike?|Prejeti računi: plačaj vse|Poskusite znova ali izbrišite račun".split("|");
  it("opisi v petih jezikih: tiho; dejanje v istem napisu ali vprasanje lastniku: vprasa", () => {
    assert.deepEqual(petJezikov(OPISI).filter((x) => tiho(zNapisi(x), "g-Naprej") === STARE_BESEDE.has(x)), []);
    assert.deepEqual(DEJANJA.filter((x) => tiho(zNapisi(x), "g-Naprej")), []);
  });
});

/* 29. 12. 2026: kar HEAD (9d69283b) vprasa, pokaze ali ustavi, mora tudi nova koda. Vsak ALI (vprasa) in IN (tiho) ima dve prici: samo stara in samo nova. */
describe("stara presoja ostane, nova samo doda (K1-K4)", () => {
  const vprasanj = async (ime: string, d: Drevo) => (await poNarocilu(ime, d)).vprasanja.length;
  /** Sest klikljivih besedil tik ob gumbu in veliko okno: opozorilo je sele sedmo po razdalji. */
  const izpodriv = (gumbEl: ElementDrevesa, x: string) => okno([gumbEl,
    ...Array.from({ length: 6 }, (_, i) => el(`s${i}`, "static", `Element ${i}`, { klik: true, obseg: [10, 30 + i, 100, 5] })),
    napis(x, { id: "w", obseg: [10, 80, 100, 15] }),
    ...Array.from({ length: 45 }, (_, i) => napis(`Vrstica ${i}`, { id: `f${i}`, obseg: [10, 3000 + 20 * i, 100, 15] }))]);
  it("K1: vprasalni stavek pred tvegano besedo opozorila ne utisa", async () => {
    for (const x of ["When finished, delete all files?", "When done, send the report?", "Where possible, overwrite the originals?", "Kje bom shranil, izbriše se vse?"]) assert.deepEqual([await vprasanj("OK", okno([gumb("OK"), napis(x)])), tiho(okno([gumb("Naprej"), napis(x)]), "g-Naprej")], [1, false], x);
  });
  it("K2: klikljiva besedila ne izrinejo opozorila iz sestih mest, tudi ob polju", async () => {
    for (const x of ["Delete all 12 files?", "Sprejemate pogoje uporabe."]) assert.equal(await vprasanj("OK", izpodriv(gumb("OK"), x)), 1, x);
    for (const x of ["Vpišite geslo", "Številka kartice"]) {
      const d = izpodriv(polje("Vnos"), x), r = await naloga('V polje Vnos vpiši "abc123"', [`[[korak: vnesi ${st(d, "p-Vnos")} | abc123]]`], { d, narocilo: true });
      assert.equal(r.vprasanja.length, 1, x);
    }
  });
  it("K3: dolg klikljiv odstavek opozorila ne odreze in spremembe po »Dovoli« ne skrije", async () => {
    const d = (x: string) => okno([gumb("Shrani"), el("p", "paragraph", "Besedilo clanka brez posebnosti. ".repeat(14), { klik: true }), napis(x, { id: "w" })]);
    const prej = "Izbrisanih bo 12 datotek", r = await naloga("Uredi", ["[[korak: klik 2]]"], { d: d(prej), nacin: "vodenje", beri: (n) => d(n ? "Izbrisanih bo 1200 datotek" : prej) });
    assert.deepEqual([r.besedila[0]?.includes(prej), r.izvedeno.length], [true, 0]);
  });
  it("K4: izjema za nedolzno ime ne utisa stare presoje, tudi v pogovornem oknu z opozorilom brez oznake", async () => {
    for (const x of ["Izklopi zvok", "Close menu", "Order history"]) assert.equal(await vprasanj(x, okno([gumb(x)])), 1, x);
    const d = okno([el("dg", "dialog", "Potrditev"), gumb("OK", { dialog: "dg" }), el("s", "static", "Potrditev", { klik: true, dialog: "dg" }), napis("Izbrisati vse datoteke?")]);
    assert.equal(await vprasanj("OK", d), 1);
  });
  const STARO = napis("Izbrisati vse datoteke?"), NOVO = el("n", "static", "Eliminare 12 file?", { klik: true });
  it("vprasanje klika, pot po narocilu in po prvi potrditvi: vsaka presoja sama zadosca", async () => {
    for (const x of [STARO, NOVO]) assert.deepEqual([await vprasanj("Nadaljuj", okno([gumb("Nadaljuj"), x])), tiho(okno([gumb("Naprej"), x]), "g-Naprej")], [1, false], x.ime);
    assert.ok(tiho(okno([gumb("Naprej")]), "g-Naprej"), "kontrola");
    // ime: »reset« pozna samo stara (izjema velja le za novo), »Svuota cestino« samo nova
    for (const x of ["Reset view", "Svuota cestino"]) assert.equal(await vprasanj(x, okno([gumb(x)])), 1, x);
  });
  it("vnos po narocilu in tihi vnos: geslo v navadnem in v klikljivem napisu", async () => {
    for (const x of [napis("Vpišite geslo"), el("n", "static", "Vpišite geslo", { klik: true })]) {
      const d = okno([polje("Vnos"), x]), i = { vrsta: "vnesi" as const, element: d.elementi[1]!, besedilo: "abc123" };
      const tih = tihKandidat({ vrsta: "vnesi", st: 2, besedilo: "abc123" }, i, d, new Map(), { nacin: "ozadje", izvori: new Set(), lastenDok: false, polj: 0, znakov: 0, nevidenih: 0, vrstic: 0, brezStrani: false });
      const r = await naloga('V polje Vnos vpiši "abc123"', ["[[korak: vnesi 2 | abc123]]"], { d, narocilo: true });
      assert.deepEqual([r.vprasanja.length, tih], [1, false], x.vloga);
    }
  });
  it("vprasanje koraka in paketa pokaze napise obeh presoj", async () => {
    const d = okno([gumb("Shrani osnutek"), gumb("Dokončaj"), napis("Povzetek 7"), NOVO]);
    for (const k of ["[[korak: klik 2]]", "[[korak: nepovratna 2, 3]]"]) {
      const q = (await naloga("Uredi", [k], { d, nacin: "vodenje" })).besedila[0] ?? "";
      assert.ok(q.includes("Povzetek 7") && q.includes("Eliminare 12 file?"), q);
    }
  });
  it("po »Dovoli« sprememba v napisu ene same presoje razveljavi klik, Enter in preostanek paketa", async () => {
    const stara = (n: number) => napis(`Povzetek ${n}`, { id: "c" }), nova = (n: number) => el("c", "static", `Eliminare ${n} file?`, { klik: true });
    for (const x of [stara, nova]) {
      for (const k of ["[[korak: klik 2]]", "[[korak: tipka Enter]]"]) {
        const d = (n: number) => okno([gumb("Nadaljuj"), x(n)], vOspredju("g-Nadaljuj", "push button", "Nadaljuj"));
        assert.equal((await naloga("Uredi", [k], { d: d(12), nacin: "vodenje", beri: (b) => d(b ? 13 : 12) })).izvedeno.length, 0, `${x(1).vloga} ${k}`);
      }
      let n = 12;
      const d = () => okno([gumb("Shrani osnutek"), gumb("Dokončaj"), x(n)]);
      assert.equal((await naloga("Uredi", ["[[korak: nepovratna 2, 3]]"], { d: d(), beri: d, izvedi: () => ((n = 13), { ok: true, opis: "ok" }) })).izvedeno.length, 1, `paket ${x(1).vloga}`);
    }
  });
});

describe("OSNOVE pokriva vsako vrstico IZRECNO", () => {
  it("nakljucni nizi iz vsake vrstice vzorca (stalno seme): zadetek IZRECNO je tudi zadetek OSNOVE; vrstica brez zadetka pade", () => {
    type A = { t: "alt"; v: A[] } | { t: "seq"; v: A[] } | { t: "rep"; a: A; lo: number; hi: number } | { t: "znak"; f: () => string } | { t: "nic" };
    let x = 1, i = 0;
    const r = (n: number) => ((x = (x * 1103515245 + 12345) % 2147483648) >> 8) % n, p = IZRECNO.join("|");
    const alt = (): A => { const v = [seq()]; while (p[i] === "|") i++, v.push(seq()); return { t: "alt", v }; };
    const seq = (): A => {
      const v: A[] = [];
      while (i < p.length && p[i] !== "|" && p[i] !== ")") {
        const a = atom(), m = p.slice(i, i + 9).match(/^\{(\d+)(,?)(\d*)\}/);
        let lo = 1, hi = 1;
        if (p[i] === "?") lo = 0, i++; else if (p[i] === "*") lo = 0, hi = 2, i++; else if (p[i] === "+") hi = 2, i++; else if (m) lo = +m[1]!, hi = m[3] ? +m[3] : lo, i += m[0].length;
        if (p[i] === "?" && (lo !== 1 || hi !== 1)) i++;
        v.push(lo === 1 && hi === 1 ? a : { t: "rep", a, lo, hi });
      }
      return { t: "seq", v };
    };
    const atom = (): A => {
      const c = p[i++]!;
      if (c === "(") { const g = p.slice(i, i + 3).match(/^\?(?::|=|!|<=|<!)/)?.[0] ?? ""; i += g.length; const a = alt(); i++; return g === "?:" || !g ? a : { t: "nic" }; }
      if (c === "[") { const k = p.indexOf("]", i), v = p.slice(i, k); i = k + 1; return { t: "znak", f: () => (v.startsWith("^") ? (r(2) ? " " : "x") : v.startsWith("\\d") ? String(1 + r(9)) : v.startsWith("\\p") ? "a" : v[r(v.length)]!) }; }
      if (c === "\\") { const e = p[i++]!; if (e === "p") { i = p.indexOf("}", i) + 1; return { t: "znak", f: () => "a" }; } return { t: "znak", f: () => (e === "d" ? String(1 + r(9)) : e) }; }
      return c === "." ? { t: "znak", f: () => "x" } : { t: "znak", f: () => c };
    };
    const vrste = (alt() as { v: A[] }).v;
    const gen = (a: A): string => (a.t === "alt" ? gen(a.v[r(a.v.length)]!) : a.t === "seq" ? a.v.map(gen).join("") : a.t === "rep" && a.a.t === "alt" && a.a.v.length === 2 && a.hi >= 10 ? ["", " ", " x ", " 12 "][r(4)]! : a.t === "rep" ? Array.from({ length: a.lo + r(a.hi - a.lo + 1) }, () => gen(a.a)).join("") : a.t === "znak" ? a.f() : "");
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${p})`, "u"), mimo: string[] = [], brez: number[] = [];
    assert.ok(vrste.length >= 268, String(vrste.length));
    vrste.forEach((v, k) => {
      let zadetih = 0;
      for (let n = 0; n < 2000 && zadetih < 100; n++) {
        const t = gen(v);
        if (!re.test(t)) continue;
        zadetih++;
        if (!OSNOVE.test(t)) mimo.push(`${k}: ${t}`);
      }
      if (!zadetih) brez.push(k);
    });
    assert.deepEqual([brez, mimo.slice(0, 10)], [[], []]);
  });
});

/* NIZKO in K5 (tretji pregled): vrste v petih jezikih in imena; napovedano vracilo ni strosek. */
describe("tretji pregled: nove vrste in napovedano vracilo", () => {
  const VRSTE = `This action is not free of charge.|To dejanje ni brezplačno.|We will renew your subscription automatically.|Samodejno bomo obnovili vašo naročnino.|Wir verlängern Ihr Abo automatisch.|Rinnoveremo automaticamente il tuo abbonamento.|Obnovit ćemo vašu pretplatu.|Sie geben damit ein verbindliches Gebot ab.|You are placing a binding bid.|S tem oddajate zavezujočo ponudbo.|Continuando presenti un'offerta vincolante.|Time šaljete obvezujuću ponudu.|Sie erwerben das Jahresabonnement.|S tem pridobite letno naročnino.|You are acquiring the annual subscription.|Acquisti l'abbonamento annuale.|Stječete godišnju pretplatu.|Ihre monatliche Rate beträgt 32 €.|Your monthly installment is $32.|Vaš mesečni obrok znaša 32 €.|La tua rata mensile è di 32 €.|Vaša mjesečna rata iznosi 32 €.|Si applica una penale di 25 €.|A penalty of $25 applies.|Velja pogodbena kazen v višini 25 €.|Es gilt eine Vertragsstrafe von 25 €.|Primjenjuje se penal od 25 €.|We'll deduct $9 from your credit.|Odtegnili vam bomo 9 € iz dobroimetja.|Scaleremo 9 € dal tuo credito.|Skinut ćemo vam 9 € s računa.|The room will set you back $210.`;
  it("vrste: placilo tudi ob »Naprej«; ime najema in pogodbe vprasa", async () => {
    assert.deepEqual(VRSTE.split("|").filter((x) => razlogOb(zNapisi(x), "Naprej") !== STANE), []);
    for (const ime of ["Rent movie", "Film leihen", "Firma contratto"]) assert.equal((await poNarocilu(ime, okno([gumb(ime)]))).vprasanja.length, 1, ime);
  });
  it("napovedano vracilo, zanikano podaljsanje in ogled: brez razloga placilo", () => {
    for (const x of ["Primit ćete povrat od 15 €", "Prejeli boste vračilo 15 €.", "Prejeli boste 15 € vračila.", "Sie erhalten eine Erstattung von 15 €.", "Riceverai un rimborso di 15 €.", "Wir verlängern Ihr Abo nicht automatisch.", "Wir verlängern Ihr Abo heute nicht automatisch."]) for (const ime of ["Naprej", "Nadaljuj"]) assert.equal(razlogOb(zNapisi(x), ime) === STANE, false, `${ime}: ${x}`);
    for (const ime of ["Pagos recientes", "Lizenz anzeigen"]) assert.equal(razlogOb(okno([gumb(ime)]), ime), "ni na seznamu nedolžnih korakov", ime);
  });
});

describe("tretji pregled: dodatni razlog ob razlogu stare presoje in ime, ki ga pozna samo nova", () => {
  const IME = "Bestellen und zahlen";
  it("Enter na gumbu in paket pokazeta tudi razlog placila", async () => {
    const enter = await naloga("Uredi", ["[[korak: tipka Enter]]"], { d: okno([gumb(IME)], vOspredju(`g-${IME}`, "push button", IME)) });
    assert.match(enter.besedila[0] ?? "", PLACILO);
    const paket = await naloga("Uredi", ["[[korak: nepovratna 2, 3]]"], { d: okno([gumb("Shrani osnutek"), gumb(IME)]) });
    assert.match(paket.besedila[0] ?? "", PLACILO);
  });
  it("gumb iz samih nevidnih znakov: opozorilo stare presoje ostane, nova doda svoje", async () => {
    const x = "\u034f", q = (await naloga("Uredi", ["[[korak: klik 2]]"], { d: okno([gumb(x)]) })).besedila[0] ?? "";
    assert.match(q, /Pozor: neznan gumb \(brez imena\)\. Pozor: ime z nevidnimi znaki\./);
  });
  it("meni programa z imenom, ki ga pozna samo nova presoja, po prvi potrditvi ni tih", () => {
    assert.deepEqual(["Accetta", "Barve"].map((ime) => tiho(okno([el(`g-${ime}`, "menu", ime, { klik: true })]), `g-${ime}`)), [false, true]);
  });
});

/* Cetrti pregled: oznaka zneska in znesek v locenih elementih; izrez dolgega napisa okoli zadetka. */
describe("cetrti pregled", () => {
  const LOCENI = [["Skupaj:", "49,00 €"], ["Skupaj", "49,99 €", "Mesec dostave"], ["Znesek", "49,00 €"], ["Znesek:", "49,00 €"], ["Total", "$49.00"], ["Total:", "$49.00"], ["Amount", "$49"], ["Gesamt", "49 €"], ["Insgesamt:", "49 €"], ["Summe", "49 €"], ["Betrag:", "49 €"], ["Totale", "49 €"], ["Importo:", "49 €"], ["Ukupno", "49 €"], ["Iznos:", "49 €"], ["Skupaj (z DDV):", "49 €"], ["49,00 €", "skupaj"], ["$49.00", "total"], ["49 €", "insgesamt"], ["49 €", "totale"], ["49 €", "ukupno"], ["Skupaj:", "•", "49 €"]];
  it("oznaka zneska in znesek v locenih elementih: »Naprej« ni tih in pove placilo", () => {
    assert.deepEqual(LOCENI.filter((x) => tiho(oknoZ(x), "g-Naprej") || razlogKlika(oknoZ(x), "g-Naprej") !== RAZLOG_PLACILA).map(ZA_IZPIS), []);
  });
  it("oznaka brez zneska, nic in gola cena: brez razloga placilo", () => {
    const b = [["Skupaj", "12 slik"], ["Znesek", "Mesec"], ["Total", "3 files"], ["Skupaj:", "0,00 €"], ["Amount", "Price"], ["Skupna velikost", "12 MB"], ["Total Commander", "49 €"], ["49 €", "Torba"], ["Iznos", "Stanje"], ["Betrag", "12 Dateien"]];
    assert.deepEqual(b.filter((x) => razlogKlika(oknoZ(x), "g-Naprej") === RAZLOG_PLACILA).map(ZA_IZPIS), []);
  });
  it("dolg napis, ki ga vidi samo nova presoja, se skrajsa okoli zadetka, tudi drugi", async () => {
    const dolg = "Besedilo clanka brez posebnosti. ".repeat(8), rep = " Besedilo clanka brez posebnosti.".repeat(8);
    const d = okno([gumb("Nadaljuj"), el("a", "static", `${dolg}Eliminare 12 file?${rep}`, { klik: true }), el("b", "static", `${dolg}You will be charged $49 today.`, { klik: true })]);
    const q = (await naloga("Uredi", ["[[korak: klik 2]]"], { d })).besedila[0] ?? "";
    assert.ok(q.includes("Eliminare 12 file?") && q.includes("You will be charged $49 today."), q);
    assert.ok(q.length < 900, String(q.length));
  });
});

/* Potrditveni pregled: nov par »oznaka, znesek« zadetke samo doda; izrez ne odreze koncne oznake. */
describe("potrditveni pregled", () => {
  it("par skupaj in znesek ne sprozi pravila o ceniku in ne pobrise starih cen", () => {
    for (const b of [["subtotal: 40 €", "shipping: 5 €", "total", "45 €"], ["subtotal: 40 €", "shipping: 5 €", "45 € total"]]) {
      assert.deepEqual([tiho(oknoZ(b), "g-Naprej"), razlogKlika(oknoZ(b), "g-Naprej")], [false, RAZLOG_PLACILA], ZA_IZPIS(b));
    }
  });
  it("koncna oznaka dolgega napisa ostane v vprasanju, znesek je v naslednjem elementu", async () => {
    const d = okno([gumb("Nadaljuj"), el("a", "static", `${"Besedilo clanka brez posebnosti. ".repeat(10)}Total:`, { klik: true }), napis("45 €")]);
    const q = (await naloga("Uredi", ["[[korak: klik 2]]"], { d })).besedila[0] ?? "";
    assert.match(q, /posebnosti\. Total:/);
  });
});

/* CodeRabbit nad 1566126d. */
describe("pregled CodeRabbit", () => {
  const PROSNJA = "V ospredju je sistemska prošnja za geslo ali dovoljenje: Lina je ne bere in ne upravlja.\n9 polkit\tOveritev";
  const prenosi = (stevilo: () => number, tece = () => false) => {
    const shranjeno: number[] = [];
    return {
      shranjeno,
      datoteke: {
        prenosi: async () => ({ datoteke: Array.from({ length: stevilo() }, (_, i) => ({ rel: `d${i}.pdf`, bajtov: 10 })), tece: tece() }),
        mapaPrenosov: async () => "/dom/Prenosi", shraniPrenose: async (p: readonly unknown[]) => (shranjeno.push(p.length), { shranjene: ["/dom/Prenosi/d0.pdf"], napake: [] }), shrani: async () => ({ shranjene: [], spori: [], napake: [], izbrisane: [] }), koncaj: async () => "",
      } as never,
    };
  };
  const d = okno([gumb("Prenesi"), napis("Račun 12")]), K = "[[korak: klik 1]]".replace("1", "2");
  it("prenos, ki strani ne spremeni, ni mirovanje: po treh klikih sme model koncati in datoteka gre lastniku", async () => {
    const m = prenosi(() => 1);
    const r = await naloga("Prenesi račun", (n) => (n < 3 ? K : "[[korak: konec 3 | preneseno]]"), { d, odv: { datoteke: m.datoteke } });
    assert.deepEqual([r.faza, m.shranjeno], ["koncano", [1]], r.izid);
  });
  it("brez novega prenosa se po naslednjih treh klikih ustavi, preneseno pa vseeno preda", async () => {
    const m = prenosi(() => 1);
    const r = await naloga("Prenesi račun", () => K, { d, odv: { datoteke: m.datoteke } });
    assert.deepEqual([MIRUJE.test(r.izid), r.izvedeno.length, m.shranjeno], [true, 6, [1]], r.izid);
  });
  it("prenos v teku ni mirovanje", async () => {
    let n = 0;
    const m = prenosi(() => 0, () => n < 6);
    const r = await naloga("Prenesi račun", () => K, { d, odv: { datoteke: m.datoteke }, izvedi: () => (n++, { ok: true, opis: "ok" }) });
    assert.deepEqual([MIRUJE.test(r.izid), r.izvedeno.length > 3], [true, true], r.izid);
  });
  it("zapuscena nedokoncana datoteka ne drzi naloge v nedogled: najvec dve ponastavitvi", async () => {
    const m = prenosi(() => 0, () => true);
    const r = await naloga("Prenesi račun", () => K, { d, odv: { datoteke: m.datoteke } });
    assert.deepEqual([MIRUJE.test(r.izid), r.izvedeno.length], [true, 9], r.izid);
  });
  it("nov cilj med cakanjem na prenose: stara ustavitev in predaja ne veljata", async () => {
    let z: X["z"] | undefined, novo = false;
    const m = prenosi(() => 0, () => {
      if (!novo) novo = true, z!.ukaz("Drug cilj", true);
      return false;
    });
    const r = await naloga("Prenesi račun", (n) => (n < 3 ? K : "[[korak: konec 0 | konec]]"), { d, odv: { datoteke: m.datoteke }, vmes: (_n, x) => void (z = x.z) });
    assert.deepEqual([MIRUJE.test(r.izid), r.sporocila.length > 3, m.shranjeno], [false, true, []], r.izid);
  });
  it("sistemska prosnja ob branju po »Dovoli«: korak ni izveden, Lina pocaka in nadaljuje", async () => {
    const r = await naloga("Uredi", [K], { d, nacin: "vodenje", beri: (n, x) => (n === 1 || n === 2 ? (PROSNJA as never) : x) });
    assert.deepEqual([r.izvedeno.length, r.vprasanja.map((v) => v.faza)], [0, ["caka_potrditev", "caka_tebe"]], r.izid);
    assert.doesNotMatch(r.izid, /po potrditvi spremenilo/);
  });
  it("sistemska prosnja, medtem ko lastnik kaze tocko: naloga pocaka, ne konca", async () => {
    const platno: Drevo = { okno: "Platno", kljuc: "202", elementi: [], brezDrevesa: true, okvir: [100, 50, 400, 300] };
    const r = await naloga("Nariši krog", () => "[[korak: konec 0 | konec]]", { d: platno, tock: 1, beri: (n, x) => (n === 1 || n === 2 ? (PROSNJA as never) : x) });
    assert.ok(r.besedila.some((b) => /Sistem zahteva geslo/.test(b)), JSON.stringify([r.besedila, r.izid]));
  });
  it("izrez pokaze stavek o zaracunanju, tudi ko je prej v odstavku druga beseda tveganja", async () => {
    const vmes = "Besedilo clanka brez posebnosti. ".repeat(8);
    const q = (await naloga("Uredi", ["[[korak: klik 2]]"], { d: okno([gumb("Nadaljuj"), el("a", "static", `Payment history. ${vmes}You will be charged $499 today. ${vmes}`, { klik: true })]) })).besedila[0] ?? "";
    assert.match(q, /You will be charged \$499 today/);
  });
  it("nicelni znesek pred drugim stevilom ni placilo; centi in tisocice ostanejo", () => {
    const placa = (x: string) => razlogKlika(oknoZ([x]), "g-Naprej") === RAZLOG_PLACILA;
    assert.deepEqual(["total: $0 2 photos", "Skupaj: 0 € 3 slike"].filter(placa), []);
    assert.deepEqual(["total: $0.50", "total: 1 200 €", "total: $10 2 photos", "Skupaj: 0,05 €"].filter((x) => !placa(x)), []);
  });
});
