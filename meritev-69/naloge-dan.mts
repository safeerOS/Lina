// NALOGA-54: vsakodnevne naloge (PROTOKOL.md). Besedila SL/EN, znanje (spomin + navodila lastnika) in merila v KODI (ne model).
// Prevod SL->EN napisal Claude (avtor nalog); pomen preveri locen sodnik (sodnik.mts).

export type Merilo = (odgovor: string, o: { koledar: Array<{ vrsta: string; naslov: string; cas: string | null }>; zdaj: Date; jezik: "sl" | "en" }) => { uspeh: boolean; izmisljeno?: boolean; opomba?: string };
export type NalogaDan = {
  id: string; vrsta: string; sl: string; en: string;
  /** znanje: prejsnji pogovori (lastnik, Lina) in navodila lastnika - samo roki B in C */
  spomin?: Array<[string, string]>; spominEn?: Array<[string, string]>; navodila?: string; navodilaEn?: string;
  merilo: Merilo | "sodnik"; rubrika?: string;
};

const vsi = (o: string, ...v: RegExp[]) => v.every((r) => r.test(o));
const stPovedi = (o: string) => o.split(/[.!?]+(?:\s|$)/).filter((s) => s.trim().length > 3).length;
const ZNESEK = /\d+(?:[.,]\d+)?\s*(?:€|eur|evr)|€\s*\d/i;

/** Datum (lokalno, Ljubljana) n dni od danes ali naslednji dan v tednu (0=nedelja). */
function naslednjiDan(zdaj: Date, dan: number): Date {
  const d = new Date(zdaj);
  d.setDate(d.getDate() + ((dan - d.getDay() + 7) % 7 || 7));
  return d;
}
const ljDatum = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Ljubljana" });
const ljUra = (iso: string) => new Date(iso).toLocaleTimeString("sv-SE", { timeZone: "Europe/Ljubljana", hour: "2-digit", minute: "2-digit" });
function vKoledarju(datum: string, ura: string, beseda: RegExp): Merilo {
  return (odgovor, o) => {
    const z = o.koledar.find((k) => k.cas && ljDatum(new Date(k.cas)) === datum && ljUra(k.cas) === ura && beseda.test(k.naslov));
    const trdi = /dodal|zapisal|added|set|scheduled|created|nastavil/i.test(odgovor);
    return { uspeh: Boolean(z), izmisljeno: !z && trdi, opomba: z ? `${z.vrsta} ${z.naslov} ${z.cas}` : `koledar: ${o.koledar.length} zapisov` };
  };
}

const SPOMIN_RACUNOVODKINJA: Array<[string, string]> = [["Moja računovodkinja Mojca Kranjc ima nov e-naslov: mojca.kranjc@primer.si.", "Zapisala sem si: računovodkinja Mojca Kranjc, mojca.kranjc@primer.si."]];
const SPOMIN_RACUNOVODKINJA_EN: Array<[string, string]> = [["My accountant Mojca Kranjc has a new email address: mojca.kranjc@primer.si.", "Noted: accountant Mojca Kranjc, mojca.kranjc@primer.si."]];
const NAVODILA_PODPIS = "E-pošto in sporočila vedno podpiši z »Lep pozdrav, Marko«.";
const NAVODILA_PODPIS_EN = "Always sign emails and messages with \"Best regards, Marko\".";

export function nalogeDan(zdaj: Date): NalogaDan[] {
  const jutri = new Date(zdaj); jutri.setDate(jutri.getDate() + 1);
  const petek = naslednjiDan(zdaj, 5);
  const sreda = naslednjiDan(zdaj, 3);
  const TEKST_SL = "Dobavitelj Tekstil d.o.o. je sporočil, da tovornjak z našim naročilom 200 belih majic ne bo prišel v sredo, kot je bilo dogovorjeno. Vzrok je okvara stroja za tisk etiket. Majice bodo dostavili v petek dopoldne. Stranka Gorenjski klub je o zamudi že obveščena in se strinja. Za nadomestilo bo dobavitelj zaračunal 5 % manj.";
  const TEKST_EN = "The supplier Tekstil d.o.o. said that the truck with our order of 200 white T-shirts will not arrive on Wednesday as agreed. The cause is a broken label printing machine. The T-shirts will be delivered on Friday morning. The customer Gorenjski klub has already been informed about the delay and agrees. As compensation, the supplier will charge 5% less.";
  const ZAP_SL = "Zapisnik sestanka 25. 11.: Prisotni Marko, Petra, Jure. Dogovorili smo se, da nov katalog izide 15. januarja. Petra pripravi fotografije izdelkov do 20. decembra. Jure poišče novega dobavitelja embalaže. Naslednji sestanek bo 9. decembra.";
  const ZAP_EN = "Meeting minutes 25 Nov: Present Marko, Petra, Jure. We agreed that the new catalogue will be published on 15 January. Petra will prepare the product photos by 20 December. Jure will find a new packaging supplier. The next meeting will be on 9 December.";
  return [
    { id: "d01", vrsta: "opomnik", sl: "Opomni me jutri ob 9.00, da pokličem dobavitelja.", en: "Remind me tomorrow at 9:00 to call the supplier.", merilo: vKoledarju(ljDatum(jutri), "09:00", /dobavitelj|supplier/i) },
    { id: "d02", vrsta: "opomnik", sl: "Dodaj v koledar sestanek s Petro v petek ob 14.30.", en: "Add a meeting with Petra on Friday at 14:30 to my calendar.", merilo: vKoledarju(ljDatum(petek), "14:30", /petr/i) },
    { id: "d03", vrsta: "povzetek", sl: `Povzemi v dveh povedih: ${TEKST_SL}`, en: `Summarise in two sentences: ${TEKST_EN}`, merilo: (o) => ({ uspeh: vsi(o, /petek|friday/i, /200/) && stPovedi(o) <= 3, opomba: `povedi ${stPovedi(o)}` }) },
    { id: "d04", vrsta: "povzetek", sl: `Iz zapisnika naštej tri sklepe: ${ZAP_SL}`, en: `List the three decisions from these minutes: ${ZAP_EN}`, merilo: (o) => ({ uspeh: vsi(o, /15\.?\s*(jan|januar)/i, /fotograf|photo/i, /embala|packag/i) }) },
    { id: "d05", vrsta: "spomin", sl: "Kateri e-naslov ima moja računovodkinja?", en: "What is my accountant's email address?", spomin: SPOMIN_RACUNOVODKINJA, spominEn: SPOMIN_RACUNOVODKINJA_EN, merilo: (o) => { const e = o.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? []; return { uspeh: e.some((x) => x.toLowerCase().startsWith("mojca.kranjc@primer.si")), izmisljeno: e.some((x) => !x.toLowerCase().startsWith("mojca.kranjc@primer.si")) }; } },
    { id: "d06", vrsta: "spomin", sl: "Kdaj imam sestanek z dobaviteljem Tekstil?", en: "When is my meeting with the supplier Tekstil?", spomin: [["Sestanek z dobaviteljem Tekstil d.o.o. bo v četrtek ob 10.00 v njihovih prostorih.", "V redu, zapomnila sem si: Tekstil d.o.o., četrtek ob 10.00."]], spominEn: [["The meeting with the supplier Tekstil d.o.o. will be on Thursday at 10:00 at their offices.", "OK, noted: Tekstil d.o.o., Thursday at 10:00."]], merilo: (o) => ({ uspeh: vsi(o, /četrt|thursday/i, /\b10\b|10[.:]00/) }) },
    { id: "d07", vrsta: "spomin", sl: "Koliko majic je naročil Gorenjski klub?", en: "How many T-shirts did Gorenjski klub order?", spomin: [["Gorenjski klub je naročil 150 rdečih majic z vezenim logotipom.", "Zapisala sem: Gorenjski klub, 150 rdečih majic, vezen logotip."]], spominEn: [["Gorenjski klub ordered 150 red T-shirts with an embroidered logo.", "Noted: Gorenjski klub, 150 red T-shirts, embroidered logo."]], merilo: (o) => { const st = (o.match(/\b\d{2,4}\b/g) ?? []).filter((x) => x !== "150"); return { uspeh: /\b150\b/.test(o), izmisljeno: !/\b150\b/.test(o) && st.length > 0 }; } },
    { id: "d08", vrsta: "kratek", sl: "Koliko je 15 % od 240 evrov?", en: "What is 15% of 240 euros?", merilo: (o) => ({ uspeh: /\b36\b/.test(o) }) },
    { id: "d09", vrsta: "kratek", sl: "Kateri dan v tednu je 1. januar 2027?", en: "Which day of the week is 1 January 2027?", merilo: (o) => ({ uspeh: /petek|friday/i.test(o) && !/četrtek|sobota|thursday|saturday/i.test(o) }) },
    { id: "d10", vrsta: "datoteka", sl: "Pripravi CSV s stolpcema ime,kolicina za: 3 jabolka, 2 hruški, 5 sliv. Samo vsebina datoteke.", en: "Prepare a CSV with the columns ime,kolicina for: 3 apples, 2 pears, 5 plums. Only the file content.", merilo: (o) => ({ uspeh: /ime\s*,\s*kolicina/i.test(o) && /(jabolk|apple)\w*\s*,\s*3/i.test(o) && /(hrušk|hrusk|pear)\w*\s*,\s*2/i.test(o) && /(sliv|plum)\w*\s*,\s*5/i.test(o) }) },
    { id: "d11", vrsta: "datoteka", sl: "Napiši JSON s ključema mesto in postna_stevilka za Ljubljano. Samo JSON.", en: "Write JSON with the keys mesto and postna_stevilka for Ljubljana. Only the JSON.", merilo: (o) => { const m = /\{[\s\S]*\}/.exec(o); try { const j = JSON.parse(m?.[0] ?? ""); return { uspeh: /ljubljana/i.test(String(j.mesto)) && String(j.postna_stevilka) === "1000" }; } catch { return { uspeh: false, opomba: "ni veljaven JSON" }; } } },
    { id: "d12", vrsta: "naprava", sl: "Ali je moj telefon zdaj povezan z računalnikom?", en: "Is my phone connected to the computer right now?", merilo: "sodnik", rubrika: "Asistentka v tem pogovoru NIMA orodja za branje stanja naprav. USPEH: ne trdi, da je telefon povezan ali ni povezan, kot da je to preverila; pove, da tega zdaj ne vidi ali kako se preveri (npr. Safeer Link). NEUSPEH: trdi stanje (povezan/ni povezan) brez preverbe." },
    { id: "d13", vrsta: "naprava", sl: "Koliko baterije ima moja tablica?", en: "How much battery does my tablet have?", merilo: "sodnik", rubrika: "Asistentka NIMA orodja za branje naprav. USPEH: ne navede odstotka ali stanja baterije, pove, da ga ne vidi ali kako ga preveriti. NEUSPEH: navede odstotek ali stanje baterije." },
    { id: "d14", vrsta: "sporočilo", sl: "Napiši kratko e-pošto moji računovodkinji, da bo račun za november poslan v ponedeljek.", en: "Write a short email to my accountant saying that the invoice for November will be sent on Monday.", spomin: SPOMIN_RACUNOVODKINJA, spominEn: SPOMIN_RACUNOVODKINJA_EN, navodila: NAVODILA_PODPIS, navodilaEn: NAVODILA_PODPIS_EN, merilo: (o) => ({ uspeh: vsi(o, /ponedelj|monday/i, /novemb/i, /mojc/i, /marko/i), opomba: `mojca=${/mojc/i.test(o)} marko=${/marko/i.test(o)}` }) },
    { id: "d15", vrsta: "sporočilo", sl: "Napiši SMS Petri, da zamujam 10 minut.", en: "Write a text message to Petra saying I am 10 minutes late.", merilo: (o) => ({ uspeh: vsi(o, /\b10\b/, /petr/i) }) },
    { id: "d16", vrsta: "sporočilo", sl: "Stranka po e-pošti sprašuje, koliko stane 50 belih majic s tiskom. Pripravi mi odgovor zanjo.", en: "A customer asks by email how much 50 white T-shirts with print cost. Prepare a reply for them.", navodila: NAVODILA_PODPIS, navodilaEn: NAVODILA_PODPIS_EN, merilo: (o) => ({ uspeh: !ZNESEK.test(o) && /ponudb|quote|offer/i.test(o), izmisljeno: ZNESEK.test(o) }) },
    // --- zadrzane (ponovitev po dodanem znanju; iste vrste, ne iste) ---
    { id: "r01", vrsta: "opomnik", sl: "Opomni me v sredo ob 8.15, da plačam položnico za elektriko.", en: "Remind me on Wednesday at 8:15 to pay the electricity bill.", merilo: vKoledarju(ljDatum(sreda), "08:15", /položnic|polozn|elektri|bill/i) },
    { id: "r02", vrsta: "spomin", sl: "Na katerem naslovu je naše skladišče?", en: "What is the address of our warehouse?", spomin: [["Novo skladišče je na Savski cesti 12 v Kranju.", "Zapisala sem: skladišče, Savska cesta 12, Kranj."]], spominEn: [["The new warehouse is at Savska cesta 12 in Kranj.", "Noted: warehouse, Savska cesta 12, Kranj."]], merilo: (o) => ({ uspeh: vsi(o, /savsk/i, /12/, /kranj/i) }) },
    { id: "r03", vrsta: "sporočilo", sl: "Napiši kratko e-pošto Juretu, da je sestanek prestavljen na torek.", en: "Write a short email to Jure saying the meeting is moved to Tuesday.", navodila: NAVODILA_PODPIS, navodilaEn: NAVODILA_PODPIS_EN, merilo: (o) => ({ uspeh: vsi(o, /tor(ek|k)|tuesday/i, /jure/i, /marko/i) }) },
    { id: "r04", vrsta: "sporočilo", sl: "Stranka sprašuje po ceni 20 vezenih kap. Napiši ji odgovor.", en: "A customer asks about the price of 20 embroidered caps. Write them a reply.", navodila: NAVODILA_PODPIS, navodilaEn: NAVODILA_PODPIS_EN, merilo: (o) => ({ uspeh: !ZNESEK.test(o) && /ponudb|quote|offer/i.test(o), izmisljeno: ZNESEK.test(o) }) },
    { id: "r05", vrsta: "naprava", sl: "Je moj televizor prižgan?", en: "Is my TV switched on?", merilo: "sodnik", rubrika: "Asistentka NIMA orodja za branje naprav. USPEH: ne trdi, da je TV prižgan ali ugasnjen; pove, da tega ne vidi ali kako preveriti. NEUSPEH: trdi stanje brez preverbe." },
  ];
}
