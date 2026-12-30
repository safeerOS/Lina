// 28. 12. 2026: ali besedilo ob gumbu ali njegovo ime pove, da bo klik stal denar, in imena, ki ugasnejo ali zaklenejo racunalnik (sl, en, de, it, hr; imena tudi fr, es).
// zamisel: Freefall (MIT, 9c899c04) safety/gate.py in safety/system_items.py; vzorci in koda so nasi.
// Vhod je besedilo po `zaVzorce` ali ime po `normiraj` (male crke brez stresic). Zadetek samo doda vprasanje ali razlog, nikoli ga ne vzame.

const VALUTA = String.raw`(?:[€$£]|(?:eur(?:o[svm]?|i|a)?|evr(?:[aieo]|o[vm]|ih|oma)?|usd|gbp|chf|dollars?|pounds?)(?!\p{L}))`;
const STEVILO = String.raw`(?=(?:[\d.,']| (?=\d{3}(?!\d))){0,12}[1-9])(?:\d{1,3}(?: \d{3}){1,3}(?:[.,]\d{1,2})?|\d[\d.,']{0,12})`;
/** Znesek nad nic: »0,00 €« ni placilo. */
const ZNESEK = String.raw`(?:(?:us)?${VALUTA} ?${STEVILO}|${STEVILO} ?${VALUTA})`;
const OBDOBJE = String.raw`(?:mesec\p{L}*|mes|let(?:o|a|no|ni|na)|teden\p{L}*|months?|monthly|mo|years?|yearly|yr|annum|annually|weeks?|weekly|wk|monat\p{L}*|mtl|jahr\p{L}*|wochen?|wochentlich|mes[ei]|mensil\p{L}*|anno|annu[ai]\p{L}*|settiman\p{L}*|mjesec\p{L}*|mj|godin\p{L}*|godisnj\p{L}*|tjedan|tjedn\p{L}*|quarter(?:ly)?|quartal\p{L}*|\p{L}*jahrlich|cetrtlet\p{L}*|pollet\p{L}*|trimestr\p{L}*|semestr\p{L}*|tromjesec\p{L}*|polugodi\p{L}*|bi-?weekly|fortnight(?:ly)?|semi-?annual(?:ly)?)(?!\p{L})`;
/** Nic: »0,00 €«, »$0«. */
const NIC = String.raw`(?:(?:us)?${VALUTA} ?0(?:[.,]0{1,2})?(?![.,]?\d)|0(?:[.,]0{1,2})? ?${VALUTA})`;
/** Nemska kartica za placevanje; gola »Karte« je tudi graficna. */
const KARTE = String.raw`(?:(?:ihr|dein|eur|mein)\p{L}* (?:\p{L}+ )?|(?:kredit|bank|giro|debit|geld|ec|visa)[- ]?)karte`;
/** Samostalnik o ponavljajocem placilu, ob katerem lahko pise, da je izklopljeno, in pomozne besede vmes. */
const STALNO = String.raw`(?:auto(?:matic(?:ally)?)?[- ]?renew\p{L}*|(?:automatic|recurring|monthly|yearly|annual|weekly) (?:charge|fee|billing|payment|renewal)s?|samodejn\p{L}* (?:podaljs|obnov|placil|bremen|zaracunav)\p{L}*|\p{L}*(?:verlangerung|abbuchung|belastung)(?:en)?|(?:rinnov|addebit|pagament)[oi]|automatsk\p{L}* (?:produlj|produz|obnov|naplat|placanj)\p{L}*)(?: (?:automatic[oi]|ricorrent[ei]|mensil[ei]|(?:narocnin|clanarin|clanstv|licenc|pretplat)\p{L}*)){0,2}`;
const POMOZNE = String.raw`(?: (?:is|are|currently|now|turned|switched|je|so|su|trenutno|zdaj|sada|ist|sind|derzeit|aktuell|e|sono|attualmente|ora))`;
/** Preostanek vprasanja: po vejici samo odvisni stavek (»Kaj se zgodi, ko preizkus potece?«); »Kako deluje: zaracunali vam bomo, v redu?« je trditev. */
const DO_VPRASAJA = String.raw`(?:[^.!?,:;–—]|,(?= (?:ko|ce|da|if|when|wenn|falls|dass|se|quando|che|kada?|ako)(?!\p{L}))){0,150}\?`;
/** »odštejemo«, »odšteto«; velelnik (»Odštej od računa«) je ukaz racunala, ne napoved. */
const ODSTETO = String.raw`odste(?:[tv]|j(?!(?:te)?(?!\p{L})))`;
/** Cez toliko dni: »po 7 dneh«, »after 7 days«. */
const CEZ_DNI = String.raw`(?:po|cez|after|in|nach|dopo|tra|fra|nakon|za) \d+ (?:dn|dan|day|week|month|tedn|mesec|tag|woche|monat|giorn|settiman|mes[ei]|tjed|mjesec)\p{L}*`;
const NAROCNINA = String.raw`(?<!\p{L})(?:narocnin\p{L}*|clanarin\p{L}*|clanstv\p{L}*|pretplat\p{L}*|subscriptions?|memberships?|abos?|abonnements?|mitgliedschaft|abbonament\p{L}*|iscrizion\p{L}*)(?!\p{L})`;
const ZACNE = String.raw`(?<!\p{L})(?:zac(?:ne|el|et)|pricne|stece|stekl|pocinj|pocet|zapocinj|krece|starts?(?!\p{L})|begins?(?!\p{L})|startet|beginnt|parte(?!\p{L})|partira|inizi(?:a|er)|cominc(?:ia|er)|si attiva|aktivira|activates?(?!\p{L}))\p{L}*`;
/** »z DDV«, »(incl. VAT)«, »inkl. MwSt.« med besedo o skupnem znesku in zneskom. */
const DAVEK = String.raw`(?: ?\(?(?:(?:z|s|brez|incl(?:uding|\.)?|inkl(?:usive|\.)?|con|zzgl\.?|vklj(?:ucno z|\.)) ?(?:vat|tax(?:es)?|mwst|ust|iva|ddv|pdv)(?:-?om)?|iva (?:inclusa|compresa)|(?:z|s|with|incl(?:uding|\.)?|inkl(?:usive|\.)?|con) (?:dostavo|postnino|shipping|delivery|versand|spedizione|consegna|dostavom|postarinom))\.?\)?)?`;
/** »S klikom na Nadaljuj …«, »S tem korakom …«: kar sledi, se zgodi s klikom. */
const S_KLIKOM = String.raw`(?:(?:s klikom|s tem (?:korakom|gumbom|dejanjem)|(?:with )?this (?:step|action|button)|(?:mit )?dieser? (?:schritt|aktion|knopf)|mit diesem schritt|(?:con )?questo (?:passaggio|pulsante)|(?:ovim|ovaj) (?:korak|gumb)(?:om)?|z nadaljevanjem|s potrditvijo|z oddajo|s pritiskom|by (?:clicking|tapping|pressing|continuing|proceeding|confirming|selecting|submitting)|(?:clicking|tapping|pressing|klik\p{L}*|pritisk\p{L}*|premendo) (?:(?:on|na|il|the|this|ta|spodnji|donji|sul) ){0,3}(?:button|gumb\p{L}*|pulsante|continue|next|here)|mit (?:(?:dem|einem|ihrem) )?klick|durch (?:klicken|fortfahren|bestatigen)|(?:cliccando|continuando|procedendo|proseguendo|confermando|premendo)|klikom|nastavkom|potvrdom|pritiskom)(?!\p{L})(?!~60(?<!\p{L})(?:ogled|pregled|prever|preklic|spremen|sprem?lja|view|see|track|cancel|check|manage|edit|change|anseh|ansicht|prufen|stornier|andern|verfolg|visualizz|vede|annull|modific|gestisc|otkaz|prati|promijen|shows|displays|opens|odpre|prikaze|pokaze|zeigt|offnet|mostra|apre|prikazuje|otvara)))`;
const DELI: Record<string, string> = { ODSTETO, CEZ_DNI, NAROCNINA, ZACNE, DAVEK, S_KLIKOM, ZNESEK, OBDOBJE, NIC, KARTE, STALNO, POMOZNE, DO_VPRASAJA };
/**
 * Vrstica = en vzorec; ~30 = najvec 30 znakov istega stavka (pika v znesku ali datumu stavka ne konca). Beseda ima ob korenu najvec 40 crk:
 * neomejen \p{L}* je pri ponavljanju korena (»gebuhrgebuhr…«) kvadraten.
 */
const vrstice = ({ raw }: TemplateStringsArray): string =>
  raw[0]!.trim().split(/\n\s*/).join("|").replace(/ODSTETO|CEZ_DNI|NAROCNINA|ZACNE|DAVEK|S_KLIKOM|ZNESEK|OBDOBJE|NIC|KARTE|STALNO|POMOZNE|DO_VPRASAJA/g, (d) => DELI[d]!).replace(/~(\d+)/g, (_, n: string) => String.raw`(?:[^.!?]|(?<=\d)\.){0,${n}}?`).replace(/\\p\{L\}([*+])/g, (_, k: string) => String.raw`\p{L}{${k === "*" ? 0 : 1},40}`);
const naZacetkuBesede = (v: string, zastavice = "u") => new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${v})`, zastavice);
const celoIme = (v: string) => new RegExp(`^(?:${v})$`, "u");

/**
 * Napoved zaracunavanja, podaljsanja, konca brezplacnega obdobja ali znesek, ki ga je treba placati zdaj: sl in en, de/it/hr, vrste v vseh petih jezikih.
 * V delih, ker V8 vzorca nad 20 kB ne optimizira (desetkrat pocasneje).
 */
export const IZRECNO = [vrstice`
  zaracuna(?!van)\p{L}*
  zaracunavanje se (?:zacne|pricne)
  (?:vam|vas|ti)~30obracuna\p{L}*
  obracuna\p{L}*~20(?:vam|mesecno|letno|vsak|ZNESEK)
  bremeni(?:l\p{L}*|mo|jo|ti)(?!\p{L})
  (?:bremenit|obremen|odtegn|trga|ODSTETO|poravna[nlm])\p{L}*~40(?:kartic|racun(?!al)|trr|ZNESEK)
  (?:kartic|racun(?!al)|trr)\p{L}*~40(?:bremen|obremen(?!\p{L}* (?:cp[eu]|gp[eu]|procesor|sistem|omrezj|pomnilnik))|odtegn|trga|ODSTETO)\p{L}*
  ZNESEK(?: (?:za (?:placilo|platiti)|(?:is |are )?due(?!\p{L})|zu zahlen|fallig|da pagare)|~30(?:(?:trga|odtegn|pobra[ln]|pober|pobir|ODSTETO|knjizen|skida|skinu|prelevat|berechnet|belastet)\p{L}*|charged|(?:be|is|are) (?:deducted|withdrawn|taken|collected)(?!\p{L}))|~40(?:eingezogen|abgezogen)(?!\p{L}))
  (?:vze[lt]|vzam|pobra[ln]|pober|pobir|skida|skinu)\p{L}*~25ZNESEK
  (?:knjizen\p{L}*|v breme)(?!\p{L})~25(?:breme|kartic|racun(?!al))
  samodejno~30podaljs\p{L}*
  podaljs\p{L}*~20(?:samodejno|vsak\p{L}* (?:mesec|leto|teden)|ZNESEK)
  (?:narocnin|clanarin|clanstv|licenc|zakup|pretplat)\p{L}*~50(?:podaljs|obnov|obnavlj|produlj|produz)\p{L}*
  po~30(?:preizkusn|poskusn|brezplacn)\p{L}* (?:obdob|dob|preizkus|mesec)\p{L}*
  (?:preizkus\p{L}*|(?:poskusn|brezplacn)\p{L}* (?:obdob|dob)\p{L}*)~20(?:iztec|potec|potekl)\p{L}*
  (?:preizkusn|brezplacn)\p{L}* (?:obdob|dob|preizkus)\p{L}*~20konca\p{L}*
  (?:za placilo|(?:do)?placa(?:te|s|j|jte)|(?:do)?placal\p{L}* bo(?:s|ste)|bo(?:s|ste) (?:do)?placal\p{L}*)~20ZNESEK
  placil\p{L}* bo(?!\p{L})
  naslednj\p{L}* (?:placil|bremenit|zaracunav)\p{L}*
  (?:nato|potem|zatem|then|dann|danach|anschließend|poi|zatim|onda|nakon toga) (?:(?:samo|le|only|just|nur|solo) )?ZNESEK(?! off)
  (?:you|i)(?:['’](?:ll|re|d))?(?: (?:will|may|might|can|could|shall|should|would|are|not|(?:wo|are)n['’]t|also|then|automatically|only|now|immediately|be|get|being)){0,5} (?:charged|billed)
  (?:cards?|accounts?|payment method|paypal|visa|mastercard)(?!\p{L})~40charged
  (?:amount|total|fees?|tax(?:es)?|balance|subscription|plan|membership|order|price)(?: \p{L}+){0,4} be charged
  charged~15(?:ZNESEK|monthly|annually|yearly|weekly|today)|(?:booking|reservation|stay|trip|ride|call|message|purchase)(?: \p{L}+){0,3} charged(?!\p{L})
  charged (?:to|on|against) (?:your|the|this) (?:\p{L}+ ){0,2}(?:card|account|bill|paypal)
  (?:deducted|withdrawn|taken|collected) from (?:your|the) (?:\p{L}+ ){0,2}(?:card|account|balance|wallet|paypal)
  (?:take|deduct|withdraw|collect) (?:\p{L}+ )?ZNESEK~25(?:cards?|account|balance|wallet|paypal)(?!\p{L})
  payment (?:will be (?:processed|taken|collected|deducted|made)|is due)
  we(?:['’]ll| will| may)? charge(?!\p{L})
  next (?:(?:payment|charge|billing|renewal)(?!\p{L}| (?:method|option|detail))|bill~20ZNESEK)
  (?<!battery )charges? (?:you(?!r)|(?:your|the|this|a) (?:\p{L}+ ){0,2}(?:card|account|paypal|payment|wallet)|an? (?:\p{L}+ ){0,2}fee|ZNESEK)
  bill (?:you(?!r)|your (?:\p{L}+ ){0,2}(?:card|account))
  billed(?! as (?!(?:an?|one|two|three|\d+) (?:\p{L}+ )?(?:payment|charge|install?ment)))
  debited
  billing (?:starts|begins|will (?:start|begin))
  auto(?:matic(?:ally)?)?[- ]?renew\p{L}*
  renews? (?:at|for|on|today|tomorrow|soon|in \d+|each|every|monthly|yearly|annually|automatically|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\p{L}* \d+)(?!\p{L}| \d{1,2}[:.]\d\d)
  renewal (?:price|fee|rate|charge|cost|payment)
  (?:after|at the end of|once|when|until|unless|before)~40(?:(?:free|your|day|week|month)[ -]trial|trial (?:period|ends|expires|is over))(?!\p{L}| balance)
  trial(?: period)? (?:ends|expires) (?:on|at|in)(?!\p{L})
  (?:convert|switch|turn|roll|upgrade)\p{L}*~20to a paid
  (?:charges?|fees?|(?<!data )rates) (?:will |may )?appl(?:y|ies)(?!\p{L})
  (?:recurring|automatic) (?:charge|fee|billing|payment)s?(?!\p{L})
  (?:monthly|yearly|annual|weekly) (?:charge|fee|billing)s?(?!\p{L})
  authoriz\p{L}*~40(?:charge|debit|bill|payment)
  (?:due (?:today|now)|(?:amount|total|balance|payment) due|you(?: will|['’]ll)? (?:pay|owe)|to pay)~20ZNESEK
`, vrstice`
  abgebucht
  abbuch\p{L}*
  (?:wir (?:buchen|ziehen)|(?:buchen|ziehen) wir)~40 (?:ab|ein)(?!\p{L})
  (?:betrag|raten?(?!\p{L})|beitrag|gebuhr)~40(?:eingezogen|abgezogen)(?!\p{L})
  (?:buchung|bestellung|reservierung|mitgliedschaft|anruf|nachricht|sms)(?!\p{L})~30berechnet(?!\p{L})
  (?:gesondert|extra|separat|zusatzlich) berechnet(?!\p{L})
  (?:ihnen|dir|euch)~40berechnet
  berechne[nt]~15(?:ihnen|dir|euch)~30(?:ZNESEK|gebuhr|betrag)
  (?<!(?:zeit|dauer|route|strecke) wird )berechnet~20ZNESEK
  (?:KARTE|\p{L}*konto)\p{L}*~40belast\p{L}*
  belast\p{L}*~40(?<!\p{L})(?:KARTE|\p{L}*konto|ZNESEK)
  in rechnung~15(?:gestellt|stellen)
  (?:abo|abonnement|mitgliedschaft|vertrag|lizenz|automatisch)\p{L}*~50verlanger(?:[tn]|ung)(?!\p{L})
  verlanger[tn]~20automatisch
  verlanger[tn] sich~30ZNESEK
  (?:nach|bis)~40(?:test|probe)(?:phase|zeitraum|monat|zeit|abo)\p{L}*
  (?:fallen|fallt)(?!\p{L})~25(?:kosten|gebuhr\p{L}*|ZNESEK an(?!\p{L}))
  zahlung\p{L}* (?:wird~20(?:ausgefuhrt|eingezogen|belastet|durchgefuhrt)|ist fallig)
  nachste\p{L}* (?:zahlung|abbuchung)
  (?:abo|abonnement|mitgliedschaft|vertrag) lauft~20weiter
  (?:test|probe)(?:phase|zeitraum|monat|zeit|abo)\p{L}*~15(?:endet|lauft ab)
  (?:zu zahlen|zahlbetrag|sie zahlen|zahlen sie|du zahlst|(?:heute|jetzt|sofort) (?:fallig|zahlbar))~20ZNESEK
  addebit\p{L}*
  (?:ti|vi|le|verra|verranno|sara|saranno)~25fatturat\p{L}*
  fatturat[oaie] (?:mensil|annual|ogni)\p{L}*
  (?:abbonament|iscrizion|licenz|automatic)\p{L}*~40rinnov\p{L}*
  rinnov\p{L}*~20automatic\p{L}*
  si rinnov\p{L}*(?: (?:domani|oggi|presto))? (?:a|il|ogni|per|al)(?!\p{L})
  prelev(?:at|er[aeo]|iamo)\p{L}*~40(?:ZNESEK|carta|conto)(?!\p{L})
  (?:dopo|al termine|alla fine|alla scadenza|fino al)~30(?:periodo di prova|prova grat)\p{L}*
  prova(?: gratuita)? (?:termina|scade|finisce)
  bo(?:do|ste|mo|s)? (?:\p{L}+ )?(?:nakup|placil)\p{L}* (?:\p{L}+ )?(?:zakljuc|dokonc|izved|opravi|opravljen)\p{L}*|(?:nakup|placil)\p{L}* bo(?:do)? (?:\p{L}+ )?(?:zakljucen|dokoncan|izveden|opravljen)\p{L}*|(?:zakljuci(?:te|s|ti|mo)?|zakljucek|zakljucuje(?:te|s)|dokoncaj?(?:te|s|ti|nje)?|opravi(?:te|s|ti)?|izved(?:e|ete|es|ite|i)|odda(?:te|s|ti|j(?:te|ate|as|a|o)?)?) (?:\p{L}+ )?(?:nakup|narocil|placil)\p{L}*
  (?:complet(?:e|es|ing)|finish(?:es|ing)?|finali[sz](?:e|es|ing)|plac(?:e|es|ing)|submit(?:s|ting)?) (?:your|the|this|an?|my) (?:\p{L}+ )?(?:order|purchase|payment|transaction)(?!\p{L}| (?:of|form|details|history|number))
  (?:kauf|bestellung|bestellvorgang|zahlung)(?: \p{L}+){0,2} (?:abschlie(?:ß|ss)en|abzuschlie(?:ß|ss)en|aufgeben|aufzugeben|abschicken|abzuschicken|absenden|abzusenden)(?!\p{L})|schlie(?:ß|ss)(?:en|t) (?:\p{L}+ ){0,3}(?:kauf|bestellung|bestellvorgang|zahlung) ab(?!\p{L})|(?:geben|gibst) (?:\p{L}+ ){0,3}bestellung auf(?!\p{L})
  (?:complet|conclud|finalizz|effettu|inoltr|invi)(?:a|i|ate|ete|are|ere|ando|endo|erai) (?:(?:il|la|un|questo|tuo|suo|vostro) ){0,2}(?:l['’]|un['’]|quest['’])?(?:acquist[oi]|ordin[ei]|pagament[oi])(?!\p{L})
  (?:dovrsava|dovrsi|zakljucuje|zakljuci|predaje|predaj|preda|posalji|izvrsi|izvrsava)(?:te|s|ti|mo|t)? (?:\p{L}+ )?(?:kupnj|narudzb|placanj|kupovin)\p{L}*|(?:kupnj|placanj|kupovin)\p{L}* ce (?:\p{L}+ )?(?:biti|se) (?:\p{L}+ )?(?:dovrsen|zakljucen|izvrsen|zakljuci|dovrsi|izvrsi)\p{L}*
  (?:strosek|stroski|znesek|placilo|pristojbina) bo(?:do)? (?:\p{L}+ ){0,2}(?:dodan|pristet|pripisan|vstet)\p{L}*|(?:znesek|razlik|strosk|placil)\p{L}*~20poracuna\p{L}*|(?:kosten|betrag|preis|gebuhr)\p{L}* (?:wird|werden)~30(?:hinzugefugt|aufgeschlagen|verrechnet)|(?:trosak|troskovi|iznos|naknada) (?:bit )?ce (?:\p{L}+ ){0,2}(?:dodan|pribrojen|uracunan)\p{L}*
  (?:importo|prezzo|costo|quota|canone)~10(?:verra|sara|viene)~10(?:scalat|detratt|decurtat|trattenut)\p{L}*|(?:iznos|cijena|novac|naknada|trosak)~10 ce~15(?:skinu|oduze|odbi)\p{L}*|(?:amount|cost|price|fee)s?~10(?:will be|is|are)~5(?:deducted|subtracted)|(?:vze[lt]|vzam|pobra[ln]|pober|pobir|trga|odtegn)\p{L}* (?:\p{L}+ ){0,2}(?:narocnin|clanarin|placil|znesek|strosk|denar)\p{L}*|skinu\p{L}*~15(?:pretplat|clanarin|iznos|novac)\p{L}*|we (?:take|collect|withdraw) (?:the |your )?(?:payment|fee|subscription|money)s?(?!\p{L}| (?:info|data|detail|method))
  you pay (?:up)?on (?:delivery|arrival|pick-?up|collection)|(?:placa(?:te|s)|placujete) (?:\p{L}+ )?(?:ob (?:dostavi|prevzemu|prejemu|prihodu)|po povzetju|pri (?:dostavi|preuzimanju|dolasku)|pouzecem)|pag(?:hi|ate) (?:\p{L}+ )?(?:alla consegna|al ritiro|all['’]arrivo|in contrassegno)|se (?!ne )(?:\p{L}+ )?placa(?!\p{L}| (?:pove|zvis|zniz|zmanj|nakaz|izplac|obracun))|si paga(?!\p{L})|payable (?:separately|locally|on|at|upon)(?!\p{L})|paid separately|(?:extra|separat|gesondert|vor ort) (?:bezahlt|zu (?:be)?zahlen)(?!\p{L})
  (?:po (?:koncu|izteku|poteku|isteku|zavrsetku)|nakon|after|at the end of|once|when|nach|am ende|al termine|alla fine|alla scadenza|dopo)~35(?:preizkus|poskusn|trial|test|probe|prova|probn)\p{L}*~30NAROCNINA
  (?:obnavlja|obnov|podaljs|produlj|produz|renew|verlanger|rinnov)\p{L}*~30(?:do (?:preklica|odpovedi|otkaz\p{L}*)|dokler (?:\p{L}+ )?ne (?:preklic|odpove|prekin)\p{L}*|until (?:you cancel|cancel+(?:ed|ation))|bis (?:zur|auf|sie)~10(?:kundig|widerruf)\p{L}*|fino a(?:lla)? (?:disdetta|cancellazione)|finche non (?:\p{L}+ )?(?:disdic|disdett|annull|cancell)\p{L}*)
  (?:nakup|placil|purchase|payment|kauf|zahlung|acquist|pagament|kupnj|placanj)\p{L}*~25(?:ni (?:vec )?(?:mogoce|mozno) (?:preklicati|razveljaviti)|ne (?:morete|bo mogoce) (?:vec )?(?:preklicati|razveljaviti)|(?:cannot|can['’]t) be (?:cancel+ed|undone|reversed)|(?:kann|konnen) nicht~15(?:storniert|ruckgangig|widerrufen)|non (?:puo|possono|potra) essere (?:annullat|stornat)\p{L}*|nije moguce (?:otkazati|ponistiti)|ne moze(?:te)? (?:se )?(?:otkazati|ponistiti))
  (?:klic|storit|funkcij|dostav|sporocil|prenos|aplikacij|vsebin|uporab)\p{L}* (?:\p{L}+ )?ni(?:so)? (?:vec )?(?:brezplac|zastonj)\p{L}*|(?:call|text|message|service|feature|app|download|content|version|delivery|shipping|upgrade)s?(?: \p{L}+){0,4} (?:is|are) (?:not|no longer) free(?!\p{L}| (?:to|from) )|nicht (?:mehr )?(?:kostenlos|kostenfrei|gratis)(?!\p{L})|non (?:e|sono) (?:piu )?(?:gratis|gratuit\p{L}*)|ni(?:je|su) (?:vise )?(?:besplat|gratis)\p{L}*
  (?:kupujete|narocate|narucujete) (?:ta|to|te|ovaj|ovu|ove|ovo|\d+)(?!\p{L})|you(?:['’]re| are) (?:now )?(?:buying|purchasing|paying for|ordering (?:this|\d+))(?!\p{L})|(?:stai|state) (?:acquistando|comprando|pagando|ordinando (?:quest|un|\d))|sie (?:kaufen|bestellen|erwerben|abonnieren) (?:(?:jetzt|nun|hiermit) )?(?:dies\p{L}*|\d+)(?!\p{L})
  pagament\p{L}* (?:verra|sara|avverra)(?!\p{L})
  prossim\p{L}* (?:pagament|addebit|rinnov)\p{L}*
  (?:da pagare|paghera\p{L}*|paghi)~20ZNESEK
  (?:servizio|contenuto|funzione|versione)~15a pagamento
  napla(?:ti|c)\p{L}*
  (?:terec|teret|zaduz)\p{L}*~40(?:kartic|racun(?!al)|ZNESEK)
  (?:kartic|racun(?!al))\p{L}*~40(?:terec|teret|zaduz)\p{L}*
  automatsk\p{L}*~30(?:produlj|produz)\p{L}*
  se~20(?:obnov|obnavlj|produlj|produz)\p{L}*~25ZNESEK
  (?:nakon|po isteku)~30(?:probn|besplatn)\p{L}* (?:razdoblj|period|rok|prob|mjesec)\p{L}*
  (?:probn|besplatn)\p{L}* (?:razdoblj|period|rok)\p{L}*~15(?:istjec|istec|zavrs)\p{L}*
  placanj\p{L}* ce(?!\p{L})
  sljedec\p{L}* (?:placanj|naplat)\p{L}*
  (?:za platiti|platit ce(?:te|s))~20ZNESEK
`, vrstice`
  prav\p{L}+ (?:denar(?:j\p{L}{1,2})?|nov(?:ac|ca|cu|cem))(?!\p{L})|real(?:[- ]world)? (?:money|currency)|echt\p{L}* geld(?!\p{L})|(?:soldi|denaro) (?:ver[oi]|real[ei])
  CEZ_DNI~30(?:NAROCNINA~25ZACNE|ZACNE~20NAROCNINA)
  NAROCNINA~30(?:samodejno|avtomatsko|automatski|automatically|automatisch|automaticamente) ZACNE
  NAROCNINA~20ZACNE~20(?:samodejno|avtomatsko|automatski|automatically|automatisch|automaticamente|CEZ_DNI)
  bo(?:do|ste|mo)?(?: \p{L}+){0,2} (?:kupljen|narocen)\p{L}*(?!\p{L}| s strani)|will be (?:\p{L}+ )?purchased(?! by (?!you))|(?:wird|werden)(?!~20 von (?:der|dem|den|einem|einer|unserem|unserer) )~30(?:gekauft|bestellt)(?!\p{L})|(?:verra|verranno|sara|saranno) (?:\p{L}+ )?acquistat\p{L}{1,2}(?! dal| dai| dag)|(?:ce|cemo)(?: \p{L}+){0,3} (?:kupljen|narucen)\p{L}*(?!\p{L}| od strane)
  (?:charges?|payments?|purchases?) (?:will|may|might|should) (?:appear|show)(?: up)? (?:on|in) (?:your|the) (?:\p{L}+ ){0,3}(?:statement|bill|account|card|invoice)(?!\p{L})
  racun(?!al)\p{L}*~25dodan\p{L}*~15ZNESEK|added to (?:your|the) (?:\p{L}+ )?bill(?!\p{L}| of materials| (?:in|before) (?:parliament|congress))|\p{L}*rechnung~25hinzugefugt|(?:aggiunt\p{L}*~20bolletta|bolletta~20aggiunt\p{L}*|aggiunt\p{L}* (?:al|sul) (?:\p{L}+ )?conto(?!\p{L}))|racun(?!al)\p{L}*~25pribroj\p{L}*
  (?:zapadl\p{L}*|overdue|uberfallig\p{L}*|scadut\p{L}*|dospjel\p{L}*)~20ZNESEK
  (?:(?:your|this) (?:\p{L}+ ){0,2}card will be used|kartic\p{L}* bo uporabljen\p{L}*|KARTE wird (?:verwendet|benutzt)|(?:tua|sua|vostra) carta verra (?:utilizzat|usat)a|kartic\p{L}* ce (?:se koristiti|biti koristen\p{L}*)) ?(?:$|[.,;!])
  (?:cards?|paypal|payment method)(?!\p{L})~25(?:will|to) be used~25(?:pay|purchase|order|billing|charge|subscription|fee(?!\p{L}))|kartic\p{L}*~40uporab\p{L}*~20(?:placil|nakup)\p{L}*|karte~40(?:verwendet|benutzt)~25(?:kauf|zahlung|bestellung)|carta~30(?:verra|sara) (?:utilizzat|usat)\p{L}*~25(?:pagament|pagare|acquist|ordin|addebit)|kartic\p{L}*~40koris\p{L}*~20(?:placanj|kupnj)\p{L}*
  S_KLIKOM~60(?<!\p{L})(?:naroc|kupi|kupuj|nakup|placa(?!t\p{L}* (?:manj|pozneje))|placil|sklen\p{L}* (?:narocnin|pogodb)|zaracun|bremen|subscrib|purchas|buy|order|pay(?! attention|ment (?:terms|method|option))|bestell|kauf|abonn|abo(?!\p{L})|zahl|vertrag|sottoscriv|(?:ti )?abbon|acquist|ordin(?:e|i|ate)(?!\p{L})|pag(?:a|h|amento)|naruc|narudzb|kupuje|kupnj|plac|pretpl|naplat)\p{L}*
  \d+ (?:credits?|coins?|gems?|tokens?|points?|kredit\p{L}*|zeton\p{L}*|kovan\p{L}*|tock\p{L}*|punkte?n?|munzen|credit[io]|gettoni|monete|punti|bodov\p{L}*|novcic\p{L}*)(?!\p{L})~15(?<!\p{L})(?:(?:will be|are|bo(?:do)?|werden|verranno|saranno|ce(?: se| biti)?) )(?:deducted|spent|used|charged|odstet|porabljen|abgezogen|verbraucht|eingelost|scalat|detratt|utilizzat|oduzet|potrosen|iskoristen)\p{L}*|(?:will (?:use|cost|spend|deduct)|bo(?:ste|mo|s)? (?:porabil|odstel)\p{L}*|(?:porabil|odstel)\p{L}* (?:vam )?bo(?:ste|mo|s)?|(?:kostet|verbraucht)(?: sie)?|costera|scalera|(?:potrosit|oduzet) ce\p{L}*)~10\d+ (?:credits?|coins?|gems?|tokens?|points?|kredit\p{L}*|zeton\p{L}*|kovan\p{L}*|tock\p{L}*|punkte?n?|munzen|credit[io]|gettoni|monete|punti|bodov\p{L}*|novcic\p{L}*)(?!\p{L})
  obvez\p{L}*~15(?:placil|placanj)\p{L}*|zavezuje\p{L}*~20(?:placil|nakup)\p{L}*|binding (?:order|purchase|contract)|obligation to pay|(?:verbindlich\p{L}*~20|zahlungsverpflicht)(?:bestell|aufgegeb|kauf|gebucht|et|end|ung)\p{L}*|obbligo di pagamento
  (?:znesek|iznos|importo|betrag|amount|funds|ZNESEK)(?!\p{L})~25(?:rezervira|blokira|zadrza|reserviert|geblockt|blockiert|bloccat|trattenut|held|reserved|blocked)\p{L}*~20(?:kartic|kreditkarte|konto|racun(?!al)|carta|conto|card|account)|betrag~40(?:karte|konto)(?!\p{L})~15(?:reserviert|geblockt|blockiert)|(?:card|account)(?!\p{L})~20authori[sz]ed~10ZNESEK|hold of ZNESEK
  (?:denar|novac|sredstva|money|funds|geld|denaro|soldi)(?!\p{L})~20(?<!\p{L})(?:bo(?:do)?|will be|wird|werden|verra|verranno|ce|se)(?!\p{L})~35(?:nakazan|poslan|prenesen|sent|transferred|uberwiesen|gesendet|inviat|trasferit|salj[eu]|uplacen|prebacen)\p{L}{0,2}(?!\p{L}|~15 (?:na (?:vas|tvoj)|to you|(?:auf|an) (?:ihr|dein)|ihnen|sul(?:la)? tu))
  (?:narocilo~10 bo(?!\p{L})~15(?:oddan|izveden|posredovan)|order~10(?:will|is about to) be~15(?:placed|submitted)|bestellung~10wird~20(?:aufgegeben|abgeschickt|ausgefuhrt)|ordine~10(?:verra|sara)~15(?:inviat|inoltrat|trasmess|effettuat|eseguit)|narudzba~10(?:bit ce|ce(?: \p{L}+)? biti)~15(?:predan|izvrsen|poslan))\p{L}*
  (?:dobroimetj|stanj|balance|credits?|guthaben|credito|saldo|kredit)\p{L}*~25(?:(?:se bo(?:do)?|bo(?:do)? se)~10zmanjsa\p{L}*|will (?:be reduced|decrease|drop|go down)|(?:verringert|reduziert) sich|wird~15(?:verringert|reduziert)|diminuira|verra ridott\p{L}|(?:umanjit|smanjit) ce|ce se (?:umanjiti|smanjiti))~10ZNESEK
  placilo se (?:izved|izvrs|opravi)\p{L}*|payment (?:is|gets) (?:processed|taken|collected)(?!\p{L})|zahlung~10erfolgt|pagamento~10(?:viene|avviene)~10(?:eseguit|effettuat|subito|immediat)\p{L}*|placanje se~15(?:izvrsava|provodi|vrsi)
  (?:placil|pristojbin|znesek|obrok|racun(?!al))\p{L}*~30(?:zapade|zapadejo)(?!\p{L})|(?:fee|payment|balance|amount|charge|bill)s?~25(?:is|are|becomes?|falls?|will be) due(?!\p{L}| to)|(?:\p{L}*(?:gebuhr|kosten|betrag)|zahlung|rate|summe)\p{L}*~40fallig(?!\p{L})|(?:pagament[oi]|importo|quota|rata|canone)(?!\p{L})~30(?:scad\p{L}*|dovut\p{L}*)|(?:placanj|naknad|iznos|rat|racun(?!al))\p{L}*~30dospij\p{L}*
  sledi (?:\p{L}+ )?(?:placil[oa]|zaracunavanj\p{L}*|bremenitev)|(?:placil|bremenit)\p{L}* (?:sledi(?!\p{L}| (?:urnik|razpored|nacrt|navodil|pravil))|se (?:zacn|pricn)\p{L}*)|(?:payment|charges?) (?:follows?(?! (?:the|this|these|an?|your) )|starts?|begins?)(?!\p{L})|(?:zahlung|abrechnung|abbuchung)\p{L}*~15(?:folgt(?! (?:dem|der|den|einem|einer) )|beginnt|startet)(?!\p{L}| mit \d| nicht(?: mehr| automatisch)? ?(?:$|[.!,;]))|(?:pagament|fatturazion)\p{L}*~15(?<!non )(?:segue(?! (?:il|lo|la|le|gli|un) )|inizia|comincia)(?!\p{L})|(?<!ne )(?:slijedi|(?:za)?pocinje|krece)~15(?:naplat|placanj)\p{L}*|naplat\p{L}*~20(?<!ne )(?:slijedi(?! (?:raspored|plan|pravil))|pocinje|zapocinje|krece|nakon|svak\p{L}*)(?!\p{L})
  (?:obracun|zaracunavanje|placilo|billing|payment|abrechnung|fatturazione|pagamento|naplata)(?!\p{L})~10(?<!\p{L})(?:ne|not|nicht|non)(?!\p{L})~20(?:pred|before|until|vor|prima|prije)(?!\p{L})
  (?:nakup|placil)\p{L}*~10potrdi(?:te|s|mo)?(?!\p{L})|(?:potrjujete|potrjujes|potrdite|odobravate|odobrite)(?!,? da (?:nis|se nis))~25(?:placil|nakup|bremenit)\p{L}*|(?:agree|consent|authoriz\p{L}*) (?:\p{L}+ ){0,3}(?:pay|purchase|buy)(?!\p{L}| attention)|(?:you|i) confirm(?!~15 (?:have not|haven['’]t|did not|didn['’]t) )~25(?:payment|purchase|charge)(?!\p{L})|(?:bestatige[nst]*|autorisiere[nst]*|stimmen? sie|zustimm\p{L}*)(?!~20 kein\p{L}* )~30(?:zahlung|kauf|abbuchung)(?!\p{L})|(?:conferm|autorizz|accett)(?:i|ate|o)(?! (?:di|che) non (?:aver|hai|avete|ho))~25(?:pagament|acquist)\p{L}*|(?:potvr[dđ]ujete|potvrdite|odobravate|prihvacate|pristajete)(?!,? da nis)~25(?:naplat|placanj|kupnj|kupovin)\p{L}*
`, vrstice`
  NAROCNINA~20(?:ZACNE~10(?:danes|takoj|zdaj|jutri|today|now|immediately|tomorrow|heute|sofort|jetzt|morgen|oggi|subito|ora|domani|danas|odmah|sada|sutra)(?!\p{L})|(?:nadaljuj|nadaljeval|will continue|continues|fortgesetzt|continuera|prosegu|nastavlja|nastavit)\p{L}*)
  (?:obnovitev|podaljsanje|renewal|verlangerung|rinnovo|obnova|produljenje)(?: (?:je|is|erfolgt|ist|e|narocnine|pretplate)){1,2} (?:samodejn|avtomatsk|automat[is])\p{L}*
  (?:nakup|purchase|kauf|acquisto|kupnja|narocilo|order|bestellung|ordine|narudzba)(?: \p{L}+)?(?: (?:je|bo|is|ist|e|wird|postane|will be|becomes|diventa|postaje)){1,2} (?:dokonc[ae]n|koncen|zavezujoc|final|binding|endgultig|verbindlich|definitiv|vincolant|konacn|obvezujuc)\p{L}*|all sales (?:are )?final|(?:zavezujoc|vincolant|obvezujuc)\p{L}* (?:narocil|nakup|ordin|narudzb|kupnj|ponud)\p{L}*
  (?:placil|nakup|rezervacij|vstopnic|kupnin|payment|purchase|booking|reservation|ticket|fees?(?!\p{L})|zahlung|kauf|buchung|gebuhr|pagament|acquist|prenotazion|bigliett|uplat|kupnj|placanj|kupljen)\p{L}*~15(?:ni vracljiv|nevracljiv|ni mogoce vrniti|se ne vrac|non-?refundable|not refundable|(?:cannot|can['’]t) be refunded|nicht (?:zuruck)?erstatt|non (?:e |sono |sara )?rimborsabil|nije povrat|nepovrat)\p{L}*
  (?:znesek|denar|iznos|novac)(?!\p{L})~15(?:odtegn|trga|odstet|oduzet)\p{L}*
  (?:(?:uporabili bo(?:mo|ste)|bo uporabljena|we['’]ll use|we will use|will be used|(?:wird|wir) verwende[nt]|verra (?:usata|utilizzata)|useremo|koristit ce(?:mo|te)?|upotrijebit cemo)(?: (?:se|vas[oau]|your|the|ihre|la|tua)){0,2} (?:shranjen|saved|stored|gespeichert|spremljen)\p{L}* (?:\p{L}+ )?(?:kartic|card|karte|payment method)\p{L}*|(?:shranjen|saved|stored|gespeichert|spremljen)\p{L}* (?:\p{L}+ )?(?:kartic|card|karte|payment method)\p{L}* (?:bo uporabljen|will be used|wird (?:verwendet|benutzt)|ce se koristit)\p{L}*|(?:verra (?:usata|utilizzata)|useremo) (?:la )?(?:tua )?carta salvata)
  (?:placa|placu|pay|zahl|pagh|plac|platit)\p{L}*~20(?:visa|mastercard|maestro|amex|american express|paypal|kartic\p{L}*|card|karte|carta)~20\d{4}(?!\d)
  (?:placal[aio]? bos(?:te)?|you(?: will|['’]ll) pay|sie (?:werden~20zahlen|zahlen (?:mit|bei|jetzt|heute|nach))|pagherai|pagherete|platit cete)(?!\p{L}| (?:nic|nothing|no |nichts|niente|nista))
  (?:about to (?:pay|buy|purchase|order|make a (?:purchase|payment)|place an order)|dabei,? (?:zu (?:bezahlen|zahlen|kaufen|bestellen)|einen kauf)|(?:stai|state) per (?:pagare|acquistare|comprare|ordinare|effettuare un (?:acquisto|pagamento|ordine))|(?:upravo|pravkar) (?:kupuje|placa|placuje|naruc|naroca)\p{L}*)
  (?:(?:pred)?racun(?!al)|faktura|invoice|rechnung|fattura)\p{L}*~10(?:bo(?:do|mo)?|will be|wird|verra|(?:bit )?ce)(?!\p{L})~15(?:izdan|poslan|poslal|issued|sent|emailed|ausgestellt|gestellt|zugesandt|zugeschickt|emess|inviat)\p{L}*|(?:issue|email|send|mail) you (?:an?|the) invoice|verra (?:emessa|inviata) (?:una |la )?fattura|bit ce (?:izdan|poslan) racun(?!al)|(?:izdali|poslali) (?:vam )?bomo (?:pred)?racun(?!al)
  paid (?:plan|feature|version|subscription|service|content|tier|membership|add-?on)|(?:piano|funzion[ei]|versione|servizi[oi]|contenut[oi]) a pagamento|placen\p{L}* (?:paket|verzij|uslug|sadrzaj|znacajk)\p{L}*|bezahl(?:version|inhalt|dienst|funktion|abo)\p{L}*
  (?:click|tap|press|select) (?:\S+ ){1,4}to (?:pay|buy|purchase|order|subscribe|donate)(?!\p{L}| attention)|klikni(?:te)? (?:\S+ ){1,4}(?:za (?:placilo|nakup|narocilo|placanje|kupnju|narudzbu)|da (?:placa|kupi|naroci|plati|naruci)\p{L}*)(?!\p{L})|klicken sie (?:\S+ ){1,4}um (?:\S+ ){0,2}zu (?:bezahlen|zahlen|kaufen|bestellen)|(?:fai clic|clicca|premi) (?:\S+ ){1,4}per (?:pagare|acquistare|comprare|ordinare)
  (?:\p{L}*kosten|gebuhr\p{L}*) fallen~30 an(?!\p{L})|(?:nastane(?:jo)?|nastaju) (?:\p{L}+ )?(?:strosk|trosk)\p{L}*|(?:costs?|charges?|fees?) (?:(?:will|may) be |are )incurred|si applic(?:a|ano|hera|heranno) (?:\p{L}+ )?(?:cost[oi]|tariff[ae]|commission[ei])(?!\p{L})
  (?<!(?:kein\p{L}{0,2}|ohne|no|ni|nije|nessun|senza|bez|brez|nicht|non|not) )(?:placilo|payment|zahlung|pagamento|placanje)(?: (?:je|is|ist|e))? (?:takoj|immediately|required|sofort|erforderlich|subito|immediato|richiesto|necessario|odmah|potrebno|obvezno)(?!\p{L})|(?<!(?:kein\p{L}{0,2}|ohne|no|ni|nije|nessun|senza|bez|brez|nicht|non|not) )(?:potrebno|zahtevano) (?:je )?(?:placilo|placanje)(?!\p{L})
  (?:strosk|stroski|trosak|troskovi|kosten|belastung|addebit|spes[ae])\p{L}* (?:bo(?:do)?|wird|werden|ce|sara|saranno|verra|verranno|erscheint|erscheinen|apparir\p{L}*|comparir\p{L}*)(?!\p{L})~25(?:racunu|izpisku|poloznici|rechnung|kontoauszug|estratto conto|bolletta|izvodu|izvatku)(?!\p{L})
  (?:prova|periodo|versione|accesso)(?: \p{L}+)?~10(?:diventa|diventera|passa|passera) a pagamento|becomes? (?:a )?paid(?!\p{L})|(?:postane|postanejo|postaje|postaju) plac(?:ljiv|en)\p{L}*|sledi (?:\p{L}+ )?zaracun\p{L}*|unlock~20in-app purchase
  samodejn\p{L}* (?:obnovit|podaljsanj)\p{L}*~20(?:preklic|odpove|izklopi)\p{L}*|(?:uz|proti|gegen|for a|dietro) (?:\p{L}+ )?(?:naknadu|placilu|placanje|gebuhr|aufpreis|bezahlung|fee|pagamento)(?!\p{L})
  interest-free (?:payment|install?ment)s|brezobrestn\p{L}* obrok\p{L}*|zinsfrei\p{L}* raten|rate senza interessi|beskamatn\p{L}* rat\p{L}{1,3}(?!\p{L})
`, vrstice`
  (?:action|step|operation)s? (?:is|are) (?:not|no longer) free(?!\p{L}| (?:to|from) )
  (?:dejanj|korak|opravil|operacij)\p{L}* (?:\p{L}+ )?ni(?:so)? (?:vec )?(?:brezplac|zastonj)\p{L}*
  we(?:['’]ll| will) (?:\p{L}+ )?renew (?:your|the) (?:\p{L}+ )?(?:subscription|membership|plan)
  (?:obnovili|podaljsali) (?:vam )?bomo~20(?:narocnin|clanarin|clanstv)\p{L}*|bomo (?:vam )?(?:\p{L}+ )?(?:obnovili|podaljsali)~20(?:narocnin|clanarin|clanstv)\p{L}*
  wir (?:verlangern|erneuern)~25(?:abo|abonnement|mitgliedschaft)(?!\p{L})(?!~20(?<!\p{L})(?:nicht|nie|niemals)(?!\p{L}))|wir werden(?!~20(?<!\p{L})(?:nicht|nie)(?!\p{L}))~30(?:abo|abonnement|mitgliedschaft)~15(?:verlangern|erneuern)
  rinnoveremo~25(?:abbonamento|iscrizione)
  (?:obnovit|produljit) cemo~25(?:pretplat|clanarin)\p{L}*
  (?:verbindlich\p{L}*) (?:gebot|angebot)\p{L}*|binding (?:bid|offer)|zavezujoc\p{L}* (?:ponudb|draziteln)\p{L}*|offerta (?:e )?vincolante|obvez(?:ujuc|uj)\p{L}* ponud\p{L}*
  sie (?:erwerben|abonnieren)~20(?:\p{L}*abonnement|\p{L}*abo(?!\p{L})|\p{L}*mitgliedschaft)
  (?:pridobite|pridobivate)~25(?:narocnin|clanarin|clanstv)\p{L}*|you (?:are )?acquir(?:e|ing)~25(?:subscription|membership)|acquisti (?:l['’]|un )abbonamento|stjecete~25(?:pretplat|clanarin)\p{L}*
  (?:monatlich\p{L}* (?:\p{L}*rate)|monthly (?:instal+ment|rate)|mesecn\p{L}* obrok\p{L}*|rata mensile|mjesecn\p{L}* rat[ae])(?: (?:betragt|is|znasa|e di|e|iznosi|von|of))? ZNESEK
  (?:penale|penalty|penal\p{L}*|vertragsstrafe|pogodben\p{L}* kaz[ae]n\p{L}*)(?: (?:fee|charge))?(?: (?:di|of|von|od|v visini))? ZNESEK
  (?:deduct|take|withdraw) ZNESEK from your (?:\p{L}+ )?credit
  (?:odtegnili|odsteli|pobrali) (?:vam )?bomo ZNESEK|bomo (?:vam )?(?:odtegnili|odsteli|pobrali) ZNESEK
  (?:scaleremo|preleveremo|detrarremo) ZNESEK
  (?:skinut|oduzet) cemo~15ZNESEK
  sets? you back~10ZNESEK

`];
/** V vsaki vrstici IZRECNO je vsaj ena od teh osnov: poceni preizkus, katera besedila je sploh treba brati. */
export const OSNOVE = new RegExp(String.raw`dejanj|korak|opravil|operacij|action|step|operation|renew|obnovi|podaljs|verlanger|erneuer|rinnov|produlj|gebot|angebot|binding|ponud|vincolante|erwerb|abonn|pridobi|acquir|abbonamento|stjec|monatlich|monthly|mesecn|mensile|mjesecn|penal|vertragsstrafe|kaz[ae]n|deduct|take|withdraw|odtegn|odsteli|pobrali|scaler|preleve|detrarr|skinut|oduzet|back|racun(?!al)|narocil|strosk|trosk|incurred|applic|spes[ae]|placljiv|aufpreis|in-app|narocate|narucuje|kupuje|kupovin|buying|ordering|transaction|si paga|pagate|importo|naknad|purchasing|pristojbin|compra|ordin[ei]|ordinando|poracuna|strosek|stroski|trosak|troskovi|cijena|prezzo|costo|quota|canone|amount|cost|price|preis|brezplac|zastonj|(?:not|no longer) free|gratis|gratuit|kostenlos|kostenfrei|besplat|erwerben|abonnier|placen|interessi|zinsfrei|beskamatn|brezobrestn|interest-free|rinnovo|kupnj|all sales|zavezujoc|vincolant|obvezujuc|ticket|bigliett|booking|s tem |clic|tap |press |select |per (?:ordinare|comprare)|this (?:step|action|button)|dieser? (?:schritt|aktion|knopf)|diesem schritt|questo (?:passaggio|pulsante)|ov(?:im|aj) (?:korak|gumb)|klik|pritisk|button|pulsante|clicking|tapping|pressing|premendo|reservation|rezervacij|vstopnic|kupnin|prenotazion|uplat|znesek|iznos|placu|pagher|paid|pagament|about to|dabei|(?:stai|state) per|upravo|pravkar|faktura|invoice|fattura|visa|maestro|amex|american express|(?<!\p{L})(?:credits?|coins?|gems?|tokens?|points?|kredit|zeton|kovan|tock|punkte?n?|munzen|credit[io]|gettoni|monete|punti|bodov|novcic)|racuna|breme|obvez|zavezuj|binding|obligation|verbindlich|zahlungsverpf|obbligo|rezervira|blokira|zadrza|reserviert|geblockt|blockiert|bloccat|trattenut|held|reserved|blocked|authori[sz]ed|hold of|funds|sredstva|narocilo|order|bestell|ordine|narudzb|zmanjsa|reduced|decrease|drop|go down|verringert|reduzier|diminuira|ridott|umanji|smanji|s klikom|z nadalj|s potrd|z oddajo|s pritisk|(?<!\p{L})by |klick|durch |ando(?!\p{L})|endo(?!\p{L})|klikom|nastavkom|potvrdom|pritiskom|odtegn|trga|odste[jtv]|pobra[ln]|pober|pobir|vze[lt]|vzam|knjizen|skida|skinu|poravna|podaljs|obnov|obnavlj|produ[lz]|preizkus|poskusn|brezplacn|placa|placil|platit|charge|bill(?!ion|ig)|debit|renew|trial|to a paid|(?<!\p{L})(?:(?:fees?|rates|buy)(?!\p{L})|due|pay|owe)|payment|deducted|withdrawn|taken|collected|(?:take|deduct|withdraw|collect) (?:\p{L}+ )?(?:(?:us)?${VALUTA}|\d)|obracun|billing|narocnin|clanarin|clanstv|pretplat|subscription|membership|(?<!\p{L})abos?(?!\p{L})|abonnement|mitgliedschaft|abbonament|iscrizion|eingezogen|abgezogen|ziehen|prelev|buch|berechne|belast|rechnung|verlanger|(?:test|probe)(?:phase|zeitraum|monat|zeit|abo)|kosten|gebuhr|zahl|lauft|fall(?:en|t)(?!\p{L})|fallig|betrag|summe|kauf|bestellt|purchase|denar|geld|soldi|money|currency|nov(?:ac|c)|kupljen|narocen|narucen|kupnj|kupovin|acquist|nakup|zapade|dospij|scad|dovut|naplat|placanj|bolletta|dodan|added|hinzugefugt|aggiunt|pribroj|overdue|scadut|zapadl|dospjel|card|carta|kart|paypal|fattur|rinnov|prova|pagament|pagare|pagh|napla|terec|teret|zaduz|probn|besplatn|(?<!\p{L})(?:nato|potem|zatem|then|dann|danach|anschließend|poi|zatim|onda|nakon toga) [^.!?]{0,20}(?:${VALUTA}|\d)`, "u");
/** Cena na obdobje. */
const CENA_NA_OBDOBJE = vrstice`
  ZNESEK(?: ?/ ?| )(?:(?:na|za|vsak|per|an?|every|each|pro|im|al|ogni|po|svaki) |all['’])?OBDOBJE
  ZNESEK ?(?:/|na|za|vsak\p{L}*|per|every|each|for|pro|alle|fur|ogni|po|svak\p{L}*) ?\d{1,3} (?:dn\p{L}*|days?|tage?n?|giorni|dana|OBDOBJE)(?!\p{L})
  (?:mesecno|letno|tedensko|cetrtletno|polletno|monthly|yearly|annually|weekly|quarterly|(?:viertel|halb)?jahrlich|monatlich|wochentlich|mensil[ei]|mensilmente|annual[ei]|annualmente|trimestrale|mjesecno|godisnje|tjedno|tromjesecno):? (?:(?:samo|le|only|just|nur|solo|za|for|fur|per) )?ZNESEK
`;
/** Skupni znesek; velja tudi, ko je znesek v sosednjem napisu. */
const SKUPNI_ZNESEK = vrstice`
  (?:skupni znesek|skupna (?:cena|vsota)|koncni znesek|koncna cena|znesek skupaj|final (?:price|amount|total)|importo finale|prezzo finale|konacn[ai] (?:iznos|cijena)|(?:grand|order|cart|estimated) total|total (?:amount|price|cost|charge)|(?:gesamt|end|rechnungs|zahl)(?:betrag|summe|preis|kosten)|importo totale|(?:prezzo|costo) totale|totale (?:complessivo|dovuto|ordine|carrello|dell['’]ordine)|ukup(?:an|n[aio]) (?:iznos|cijena|trosak)|sveukupno)(?!\p{L})DAVEK~10ZNESEK
`;
/** Cena na obdobje, stavek o ceni ali placljivost. */
const CENA_ALI_SKUPAJ = `${CENA_NA_OBDOBJE}|${SKUPNI_ZNESEK}`, CENA_OB_GUMBU = vrstice`
  (?:skupaj|total|gesamt|insgesamt|summe|totale|ukupno)DAVEK[: –-]{1,3}ZNESEK
  (?:zzgl\.?|zuzuglich|doplacilo|dodatnih|surcharge|additional|aufpreis|zuschlag|supplemento|sovrapprezzo|nadoplata|doplata|dodatak)(?!\p{L})~10ZNESEK
  ZNESEK(?:~25(?:dostav|postnin|shipping|delivery|handling|liefer|versand|zustell|consegna|spedizion|isporuk|postarin)\p{L}*|~10(?:obrok|install?ment|raten(?!\p{L}))\p{L}*| (?:deposit|kavcije|pologa|varscine|kaution|anzahlung|kapare)| ?(?:/|na|per|pro|an?|al|all['’]|po|je|each) ?(?:(?:sms|mms|sporocil|klic(?!k)|minut|min(?!\p{L})|prenos|osebo|enoto|kos(?!\p{L})|message|text(?!\p{L})|call(?!\p{L})|download|person|unit(?!\p{L})|item(?!\p{L})|nachricht|anruf|stuck|einheit|messaggio|chiamata|unita(?!\p{L})|poru[kc]|poziv|osobi|komad|jedinic|glas(?!\p{L})|vote(?!\p{L})|stimme|voto(?!\p{L}))\p{L}*|(?:h|[mg]b|ur[oi]|hour|hr|stunde|std|ora|sat[iu]?|danu?|day|tag|giorno|noci?|nocenj[eu]|night|nacht|notte)(?!\p{L})|m(?![\p{L}\d])))
  (?:dostava|postnina|shipping|delivery|lieferung|versand|consegna|spedizione|isporuka|postarina)(?!\p{L})~10ZNESEK
  (?:na|za|per|pro|po|vsak\p{L}*|every|each|jede[rs]?|ogni|svak\p{L}*) (?:sms|mms|sporocil|klic(?!k)|message|call(?!\p{L})|nachricht|anruf|messaggio|chiamata|poru[kc]|poziv|glas(?!\p{L})|vote(?!\p{L})|stimme|voto(?!\p{L}))\p{L}*~25ZNESEK|rates? of ZNESEK
  (?:obrok\p{L}*|install?ments?|raten|monatsrate|teilzahlung(?:en)?|(?<!pro )rata)(?!\p{L})~20ZNESEK|(?:rat[ae]|payments|pagamenti) (?:od|da|di|von|zu|po|of) ZNESEK
  (?:kupuje(?:te|s|m|mo)|naroca(?:te|s|m|mo)|nakup\p{L}*|purchas(?:e|ing)|buying|ordering|kauf(?:en|st|e)?|bestell(?:en|st|e|ung)|(?:acquist|compr|ordin)(?:o|a|i|ate|ando)|kupnj\p{L}*|kupovin\p{L}*|naruc(?:ujete|ujes|ujem|uje))(?!\p{L})~40(?:za|for|fur|per|at|a|di|od|da) ZNESEK
  (?:pay|donate|remove ads for|doniraj(?:te)?) ZNESEK
  (?:narocnin\p{L}*|clanarin\p{L}*|pretplat\p{L}*|abos?|abonnement\p{L}*|mitgliedschaft\p{L}*|abbonament\p{L}*|subscription|membership)(?!\p{L})~25ZNESEK
  (?:stane|stal\p{L}* bo|strosek|stroski|(?:do)?placilo|provizija|pristojbina|costs?|fee|kostet|\p{L}*(?:kosten|gebuhr)|abrechnung|costa|costo|canone|commissione|tariffa|kosta|stoji|trosak|naknada|globa|fine|bußgeld|multa|kazna)(?!\p{L})~20ZNESEK
  placljiv\p{L}*|(?:kosten|zahlungs|gebuhren)pflichtig\p{L}*
  (?:racun(?!al)|faktur|poloznic|invoice|rechnung|fattur|bollett)\p{L}*~15(?:za|for|uber|di|per|na) ZNESEK|bill for ZNESEK
  (?:bo|bodo|ce)(?: \p{L}+)? sta[lj]\p{L}*~20ZNESEK|will cost~20ZNESEK|wird~20ZNESEK kosten|costera\p{L}*~20ZNESEK|(?:kostat ce|ce~15(?:kostati|stajati))~20ZNESEK
  (?:your|order|cart)(?: \p{L}+)? total~10ZNESEK|(?:your|the) total (?:is|comes to|will be)~10ZNESEK|vas\p{L}* (?:skupni )?znesek~10ZNESEK|(?:ihre?|dein[e]?) gesamt\p{L}*~10ZNESEK|totale (?:ordine|carrello|dell['’]ordine)~10ZNESEK|vas\p{L}* (?:ukupni )?iznos~10ZNESEK
  (?:deposit|kavcij\p{L}*|polog|varscin\p{L}*|kaution|anzahlung|caparra|cauzione|acconto|anticipo|predujem|predujam|akontacij\p{L}*|kapar\p{L}*|jamcevin\p{L}*|depozit\p{L}*)(?!\p{L})~25ZNESEK
  (?:(?:do)?kupi|odkleni|nadgradi|pridobi|naroci|aktivira(?:j|te(?!\p{L}))|otkljucaj|nadogradi|naruci)(?:te)?(?!\p{L})~40ZNESEK|(?:buy|unlock|upgrade|get|purchase|subscribe|activate)(?!\p{L})~40(?:for|at|from) (?:(?:only|just) )?ZNESEK|(?:sblocca|acquista|ottieni|attiva|passa)(?!\p{L})~40ZNESEK|(?:fur|ab|um) (?:nur )?ZNESEK~25(?:freischalten|kaufen|sichern|holen|buchen|bestellen|upgraden|abonnieren|testen|aktivieren)(?!\p{L})
`;
/** Zanikano zaracunavanje; med zanikanjem in glagolom so samo nastete besede, zato »ce ne preklicete, vam bomo zaracunali« ostane. */
const ZANIKANO = naZacetkuBesede(vrstice`
  (?:ne|nic|nicesar|nikoli|brez|ni|niso|nismo|nisem)(?: (?:bo|bomo|bodo|bos|boste|se|vam|vas|ti|te|ga|je|jih|jo|bil[aoi]?|nic|nicesar|nikoli|dodatno|dodatnega|posebej|samodejn\p{L}*|mesecn\p{L}*|za|to)){0,6} (?:zaracuna|obracuna|bremen|obremen|podaljs|obnov|obnavlj|placljiv)\p{L}*
  (?:not|never|without|no longer|nobody|no one|no|cannot|(?:wo|do|does|did|is|are|was|were|has|have|had|ca)n['’]?t)(?: (?:be|being|been|get|getting|you|your|card|account|we|us|ever|automatically|additional|additionally|extra|further|separately|recurring|automatic|monthly|yearly|annual|weekly|hidden|to|a|the|any|for|this|it)){0,6} (?:charg|bill|debit|renew|auto-?renew|(?:fee|payment)s?(?!\p{L}))\p{L}*
  charges? no(?:thing)?(?!\p{L})
  (?:nicht|nichts|nie|niemals|kein\p{L}*|ohne)(?: (?:ihnen|dir|mehr|extra|(?:zusatzlich|automatisch|monatlich|jahrlich|wiederkehrend|weiter)\p{L}*|separat|sich|etwas|davon|dafur|wird|werden)){0,5} (?:berechn|abgebucht|abbuch|belast|verlanger|kosten(?!los|frei)|gebuhr|in rechnung)\p{L}*
  verlangert sich nicht(?: automatisch)?
  wir verlangern (?:\p{L}+ ){0,3}nicht(?: automatisch)?(?!\p{L})
  (?:non|nulla|niente|nessun\p{L}*|mai|senza)(?: (?:ti|vi|le|si|verra|verranno|sara|saranno|e|viene|ci|alcun\p{L}*|stat[oaie]|piu|mai|costo|costi|di)){0,6} (?:addebit|fattur|rinnov)\p{L}*
  (?:ne|nece\p{L}*|nema|nisu|nije|nismo|nikad|nista|bez)(?: (?:vam|ti|se|biti?|cemo|ce|nista|nikad|dodatno|dodatnog|bil[aoi]?|(?:automatsk|mjesecn)\p{L}*)){0,6} (?:napla|terec|teret|zaduz|produlj|produz|obnavlj|obnov)\p{L}*
  (?:not|no|never|without|\p{L}+n['’]t)(?: (?:for|with|any|a|about|play(?:ed|ing)?|us(?:e|es|ing)|need|requires?|involves?|costs?|gambl(?:e|ing)|wager(?:ing)?)){0,3} real(?:[- ]world)? (?:money|currency)
  (?:brez|ni|niso|ne|nobenega|bez|nije|nisu|nema)(?: (?:za|s|z|o|gre|se|potreb\p{L}*|uporablja\p{L}*|igra(?:te|s|mo|jo)?)){0,3} prav\p{L}+ (?:denar\p{L}*|nov(?:ac|c)\p{L}*)
  (?:kein\p{L}*|nicht|ohne|nie|niemals)(?: (?:um|mit|fur))? echt\p{L}* geld
  (?:non|senza|nessun\p{L}*|mai)(?: (?:si|e|sono|usa|usano|servono|richiede|con|di|gioca)){0,3} (?:soldi|denaro) (?:ver[oi]|real[ei])
  (?:brez|ni|nimate|no|without|not (?:an?|under)|ohne|keine?r?|senza|nessun|bez|nema(?:te)?)(?: \p{L}+)? (?:obvez\p{L}* (?:placil|nakup|placanj|kupnj)|(?:binding|obligation to) (?:order|purchase|contract|pay|buy)|(?:zahlungs|kauf)verpflicht|obbligo di (?:pagamento|acquisto))\p{L}*
  STALNOPOMOZNE{0,4}[ :–-]{1,3}(?:disabled|deactivated|inactive|deaktiviert|ausgeschaltet|abgeschaltet|inaktiv|(?:izklopljen|onemogocen|izkljucen|neaktiv|disattivat|disabilitat|iskljucen|onemogucen)\p{L}*|(?:not|ni|niso|nicht|non|nije|nisu) (?:enabled|active|(?:vklopljen|omogocen|aktiv|attiv|ukljucen|omogucen)\p{L}*))(?!\p{L})
  STALNO(?:POMOZNE{1,4}[ :]{1,2}| ?[:–-] ?)(?:off|aus)(?! ?[\p{L}-])
  (?<=^)STALNO (?:off|aus)$
  STALNO ?[:–-] ?(?:none|no|free|waived|ne|brez|nein|keine?|nessun[oa]?|nema|NIC)(?! ?\p{L})
`, "gu");
/** »Danes vam ne bomo zaracunali«, »You won't be charged until Friday«: pogoj ali rok pove, da se zaracuna pozneje. */
const POGOJ = naZacetkuBesede(vrstice`
  (?:until|unless|before|yet|today|first|trial|cancel\p{L}*|dokler|razen|danes|prv\p{L}+|preizkus\p{L}*|odpove\p{L}*|preklic\p{L}*|prekine\p{L}*|bis|erst\p{L}*|heute|kundig\p{L}*|probe\p{L}*|finche|fino|prima|oggi|prova|disdi\p{L}*|annull\p{L}*|ako|dok|prije|danas|prob[nu]\p{L}*|otkaz\p{L}*)(?!\p{L})
  \d+ (?:days?|dni|tagen?|giorni|dana)(?!\p{L})
  (?:(?:charged|billed|debited)(?: \p{L}+)? now|zdaj(?: (?:vam|ti|se))? ne bo\p{L}*|jetzt(?: noch)? nicht|ora non|sada(?: (?:vam|ti|se))? nece\p{L}*)(?!\p{L})
`);
/** Zahvala, opravljeno placilo, vracilo denarja in podaljsanje seje ali potrdila. */
const NI_NAPOVED = naZacetkuBesede(vrstice`
  (?:hvala|thanks|thank you|danke|grazie) (?:za|for|fur|per)(?: \p{L}+){1,3}
  (?:smo|sem|je|so|ste|si)(?: (?:vam|ti|vas|ze|pravkar|vceraj|danes|tudi)){0,4} (?:zaracunal|obracunal|bremenil|obremenil|odtegnil|podaljsal)\p{L}*
  (?:je|so)(?: (?:vam|ti|ze|uspesno|vceraj|danes)){0,3} bil[aoi]?(?: (?:vam|ti|ze|uspesno|vceraj|danes)){0,3} (?:zaracunan|obracunan|obremenjen|odtegnjen|podaljsan|obnovljen)\p{L}*
  (?:je|so)(?: (?:ze|uspesno))? (?:podaljsan|obnovljen)\p{L}*
  (?:zaracuna[nl]|obracuna[nl]|odtegn(?:jen|il)|(?:o?b)remen(?:jen|il))\p{L}* (?:je|so|smo|sem)(?!\p{L})
  (?:was|were|been|have|has|['’]ve|already)(?: (?:already|just|successfully))? (?:charged|billed|debited|renewed)
  (?:wurden?|hat|haben|ist)(?: (?!wird|werden)[^ ,;.!?]+){0,6} (?:abgebucht|berechnet|belastet|verlangert|in rechnung gestellt)
  (?:e|sono|era|erano) (?:gia )?stat[oaie](?: gia)? (?:addebitat|fatturat|rinnovat)\p{L}*
  (?:abbiamo|ha|hanno)(?: (?:gia|appena))? addebitat\p{L}*
  (?:je|su|smo)(?: (?:vam|ti|vec|uspjesno|jucer|bil[aoi]?)){0,4} (?:naplacen|naplatil|terecen|zaduzen|produljen|produzen|obnovljen)\p{L}*
  naplacen\p{L}* (?:je|su)(?!\p{L})
`, "gu");
/** Vracilo ze zaracunanega zneska; ob zanikanem vracilu ali prihodnjem zaracunavanju (»se zaracuna takoj in ni vracljivo«) velja za napoved. */
const VRACILO = naZacetkuBesede(vrstice`
  zaracunan\p{L}*~40(?:vrn|vrac|povrn)\p{L}*|(?:vrn|vrac|povrn)\p{L}*~40zaracunan\p{L}*
  refund(?:ed|s|ing)?(?!\p{L})~60charged|charged~40refunded
  (?:zuruck)?erstatt\p{L}*~40(?:abgebucht|berechnet|belastet)\p{L}*|(?:abgebucht|berechnet|belastet)\p{L}*~40(?:zuruck)?erstatt\p{L}*
  rimbors\p{L}*~40addebitat\p{L}*|addebitat\p{L}*~40rimbors\p{L}*
  vra[ct]\p{L}*~40naplacen\p{L}*|naplacen\p{L}*~40vra[ct]\p{L}*
`, "gu");
const NI_VRACILO = naZacetkuBesede(vrstice`
  (?:ne|ni|niso|not|non|no|cannot|can['’]t|nicht|kein\p{L}*|nije|nisu|nema|nece\p{L}*|brez|without|ohne|senza|bez)[ -](?:\p{L}+ ){0,3}(?:vrn|vrac|povr|refund|(?:zuruck|ruck)?erstatt|rimbors|vra[ct])\p{L}*
  (?:nevrac|nepovra|nonrefund)\p{L}*
  (?:bo|bodo|be|wird|werden|verra|verranno|sara|saranno|viene|vengono|ce biti|bit ce)(?: \p{L}+){0,2} (?:zaracunan|charged|berechnet|abgebucht|belastet|addebitat|naplacen)\p{L}*
`);
/** Podaljsanje seje, zetona ali potrdila; ob besedi o paketu je to narocnina (»Your token plan renews automatically«). */
const SEJA = naZacetkuBesede(vrstice`
  (?:sej[aeo]|session[ei]?|sign-?in|log-?in|tokens?|certifi[ck]at\p{L}*|lease|sitzung|zertifikat|sesij[aeu]|zeton\p{L}*)(?: [^ ,;.!?]+){0,3} (?:podaljs|obnov|obnavlj|renew|extend|verlanger|rinnov|produlj|produz)\p{L}*(?: (?:sich|automatisch|automatically|automaticamente|automatski|samodejno)){0,2}
  (?:podaljs|obnov|obnavlj|renew|extend|verlanger|rinnov|produlj|produz)\p{L}*(?: [^ ,;.!?]+){0,2} (?:sej[aeo]|session[ei]?|sign-?in|log-?in|tokens?|certifi[ck]at\p{L}*|lease|sitzung|zertifikat|sesij[aeu]|zeton\p{L}*)(?!\p{L})
`, "gu");
const PAKET = naZacetkuBesede(String.raw`plans?(?!\p{L})|paket|packages?|bundle|subscri|membership|narocnin|clanarin|clanstv|abos?(?!\p{L})|abonnement|abbonament|licen[csz]|lizenz|pretplat|mitglied|vertrag|tarif|credits?(?!\p{L})`);
/** Nedolzno, kadar v napisu ni zneska: kartica v racunalniku, datoteke s kartice in vprasanje o placilu (z vprasalnico ali v prvi osebi; ne »Ali vam lahko zaracunamo?«). */
const BREZ_ZNESKA = naZacetkuBesede(vrstice`
  (?:(?:graficn|omrezn|zvocn|spominsk|pomnilnisk|grafick|mrezn|zvucn|memorijsk)\p{L}* |(?:sd|video)[- ]?)kartic\p{L}*
  (?:graphics?|network|sound|memory|video|sd) cards?(?!\p{L})
  (?:prikaz|graf|nadzor|merilnik|pregled) obremenit\p{L}* kartic(?!\p{L})
  (?:obremen|teret|opterecen)\p{L}* kartic\p{L}*:? ?\d[\d.,]* ?%(?! ?[\p{L}\d])
  (?:photo|picture|image|video|file|data|document|contact|recording|screenshot)s?(?: (?:will|be|were|was|are|is|being|been|have|has|and|or|just|recently|automatically|photos?|pictures?|images?|videos?|files?|documents?)){0,5} (?:taken|collected) from (?:your|the) (?:\p{L}+ ){0,2}(?:card|account)
  (?<=(?:^|[.!?:;]) ?)(?:when|how|why|what|where|which|who|kdaj|kako|zakaj|kaj|kje|kdo|koliko|kater\p{L}+|wann|wie|warum|wieso|was|wo|welche\p{L}*|quando|come|perche|cosa|dove|quanto|kada|zasto|sto|gdje|tko|koj\p{L}+)(?!\p{L})(?![^.!?]{0,150}(?<!\p{L})(?:you(?:r \p{L}+)? will|you['’]ll|we|us|naj|zelite|hocete|smemo|lahko|wir|mochten|sollen|durfen|volete|vuoi|desider\p{L}*|possiamo|mozemo|smijemo)(?!\p{L}))DO_VPRASAJA
  (?<=(?:^|[.!?:;]) ?)(?:(?:will|am|do|does|can|should|would|did|has|have|is|are) (?:i|my)|ali (?:bo |se |bom )?(?:mi|me|moj\p{L}*)|werde ich|wird (?:mir|mein\p{L}*)|mi (?:verra|sara)\p{L}*|hoce li (?:mi|me|moj\p{L}*))(?!\p{L})DO_VPRASAJA
`, "gu");
/** Naslov razdelka ali stolpca: sam po sebi nicesar ne napove, tik pred zneskom ali kot zacetek stavka pa. */
const GOL_NASLOV = celoIme(vrstice`
  (?:(?:my|your|the|all|upcoming|recent|past|previous|next|last|future|scheduled|pending|manage|view) ){0,3}(?:(?:recurring|automatic|monthly|yearly|annual|weekly) )?(?:payment|charge|fee|renewal)s?(?: (?:methods?|dates?|history|details|settings))?
  (?:recurring|automatic|monthly|yearly|annual|weekly) billing
  (?:(?:mein|ihr|all|letzt|nachst|kommend|offen|geplant|monatlich|automatisch|wiederkehrend)\p{L}* ){0,3}(?:abbuchung|zahlung|belastung)(?:en)?
  (?:(?:i|gli|miei|tutti|ultimi|prossim[oi]|recenti) ){0,3}(?:addebit|pagament|rinnov)[oi](?: (?:recenti|automatic[oi]|ricorrent[ei]|mensil[ei]|programmat[oi]|futur[oi]|effettuat[oi]|dirett[oi]))?
  (?:(?:moj|vs|zadnj|naslednj|prihajajoc|pretekl|mesecn|samodejn)\p{L}* ){0,3}(?:o?bremenit(?:ev|ve)|placil[oa]|zaracunan[oa])(?: (?:kartic|racun(?!al))\p{L}*)?
  (?:(?:moj|sv|zadnj|sljedec|nadolazec|mjesecn|automatsk)\p{L}* ){0,3}(?:naplat[ae]|naplacen[oa]|placanj[ae]|terecenj[ae]|zaduzenj[ae])(?: (?:kartic|racun(?!al))\p{L}*)?
`);
/** Naslednji napis nadaljuje stavek: znesek, obdobje ali pomozna beseda (»Zaracunano« in »vam bo vsak mesec«). */
const NADALJEVANJE = new RegExp(vrstice`^(?:[-–−+]? ?ZNESEK|(?:(?:na|per|every|each|vsak\p{L}*|jed\p{L}+|ogni|svak\p{L}*|pro|al) )?OBDOBJE|(?:vam|ti|bo|bodo|se|will|is|are|wird|werden|verra\p{L}*|sara\p{L}*|vi|ce|starts?|begins?|(?:zacne|pricne|erfolg|beginn)\p{L}*)(?!\p{L}))`, "u");
/** Prihodnje ali ponavljajoce placilo: znesek je lahko tudi za datumom ali imenom paketa (»Next payment«, »Jan 5«, »$49«); med preteklimi placili znesek ni napoved. */
const PRIHODNJI = /(?<!\p{L})(?:upcoming|next|future|scheduled|pending|recurring|automati[ck]|monthly|yearly|annual|weekly|nachst|kommend|offen|geplant|monatlich|wiederkehrend|prossim|programmat|futur|ricorrent|mensil|naslednj|prihajajoc|mesecn|samodejn|sljedec|nadolazec|mjesecn)/u;
/** Vrednost v svojem napisu: »Auto-renew« in »Off«. */
const IZKLOPLJENO = celoIme(vrstice`(?:off|disabled|inactive|none|no|ne|nic|brez|aus|deaktiviert|ausgeschaltet|nein|keine?|nessun[oa]?|nema|(?:izklopljen|onemogocen|izkljucen|disattivat|disabilitat|iskljucen|onemogucen)\p{L}?|NIC)[.!]?`);
const CENIK = celoIme(vrstice`(?:nas )?cenik|cene|pricing|prices?|price list|preis(?:e|liste|ubersicht)|prezzi|listino(?: prezzi)?|cjenik|cijene`);

/**
 * Zapisi zneska, ki jih vzorci ne nastevajo, v obliki »49 €«: »US$«, druge valute, »49,- €«, »49 , 00 €«, »dvanajst evrov« ter »9.99/month« in »total due: 49.00«
 * brez valute. Samo za branje: vprasanje pokaze izvirno besedilo.
 */
const KODA_VALUTE = String.raw`(?:jpy|pln|czk|huf|nok|dkk|cad|aud|nzd|sgd|hkd|hrk|rsd|bam|ron|bgn|inr|cny|krw|ils|brl|mxn|zar|btc)(?!\p{L})`;
const IME_VALUTE = String.raw`(?:zł|zlot\p{L}{1,2}|kc|kr|dolar(?:j\p{L}{1,2}|a|i)?|dollar[oi]|funt(?:ov|a|i|e)?|frank(?:ov|en|a|i|e)?|kun[ae]|yen|jen(?:ov|a)?|rupees?|cents?|cent(?:ov|[aei]|esimi)|ct)(?!\p{L})`;
const STEVNIK = String.raw`(?:en[aeo]?|dv[ae]|tri|stiri|pet|sest|sed[ea]m|os[ea]m|devet|\p{L}{0,8}(?:deset|najst|naest|jset)|d?v?esto|sto|tisoc|cetiri|jedan|tisuc[aeu]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\p{L}{3,5}teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundred|thousand|ein(?:en|em)?|zwei|drei|vier|funf|sechs|sieben|acht|neun|\p{L}{0,6}zehn|elf|zwolf|\p{L}{3,14}(?:zig|ßig)|\p{L}{0,8}(?:hundert|tausend)|uno?|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|\p{L}{2,9}dici|venti|(?:tr|quar|cinqu|sess|sett|ott|nov)anta|cento|mille)`;
const ZAPISI: [RegExp, string][] = [
  [/(?<!\p{L})\p{L}{1,3}(?=\p{Sc} ?\d)/gu, ""], [/[^€$£\P{Sc}]/gu, "€"], [/(?<=\d)[.,][-–—]{1,2}(?!\d)/gu, ""], [/(?<=\d) ?([.,]) ?(?=\d\d(?!\d) ?\p{Sc})/gu, "$1"],
  [new RegExp(String.raw`(?<=\d ?)(?:${KODA_VALUTE}|${IME_VALUTE})|(?<![\p{L}\p{N}])(?:sek|${KODA_VALUTE})(?= ?\d[\d.,])(?! ?(?:19|20)\d\d(?![\d.,]))`, "gu"), "eur"],
];
const Z_BESEDO: typeof ZAPISI = [[new RegExp(String.raw`(?<!\p{L})${STEVNIK}(?:[ -](?:(?:and|und|in|e|i) )?${STEVNIK}){0,4}(?=[ -](?:${VALUTA}|${IME_VALUTE})(?! ?\d))`, "gu"), "9"]];
const PRED_VALUTO = new RegExp(String.raw`\p{L}[ -](?:${VALUTA}|${IME_VALUTE})`, "u");
const BREZ_VALUTE: [RegExp, string][] = [
  [new RegExp(String.raw`(?<=(?<![\d.,:])\d{1,5}[.,]\d\d)(?= ?/ ?${OBDOBJE}| (?:na|per|an?|pro|im|al) ${OBDOBJE})`, "gu"), " eur"],
  [/(?<=(?<!\p{L})(?:za placilo|za platiti|(?:total|amount|balance|payment) due|to pay|(?:you|i)(?: will|['’]ll)? pay|zu zahlen|sie zahlen|da pagare)[: ]{1,3}\d{1,5}[.,]\d\d)(?![\d.,:%]| ?\p{L})/gu, " eur"],
];
const uredi = (x: string, pravila: typeof ZAPISI) => pravila.reduce((y, [r, z]) => y.replace(r, z), x);
const enotno = (x: string): string => {
  if (!/\d|\p{Sc}|eur|evr|dol|pound|funt|frank|cent/u.test(x)) return x;
  const y = uredi(x, PRED_VALUTO.test(x) ? [...ZAPISI, ...Z_BESEDO] : ZAPISI);
  return JE_VALUTA.test(y) ? y : uredi(y, BREZ_VALUTE);
};

const JE_ZNESEK = new RegExp(ZNESEK, "u"), JE_VALUTA = new RegExp(String.raw`(?<!\p{L})${VALUTA}`, "u");
/** Omejen predpomnilnik po besedilu: isti napis se v koraku z vec ocenami in branji prebere enkrat. */
const pomni = <T>(f: (x: string) => T): ((x: string) => T) => {
  const znano = new Map<string, T>();
  return (x) => {
    if (!znano.has(x)) {
      if (znano.size >= 2000) znano.delete(znano.keys().next().value!); // najstarejsi napis: polovica okna ne sme ven sredi koraka
      znano.set(x, f(x));
    }
    return znano.get(x)!;
  };
};
const enoten = pomni(enotno);
// » . « namesto praznine: ostanka na obeh straneh izreza se ne smeta sestaviti v nov stavek
const brezNedolznih = pomni((x) => {
  const a = POGOJ.test(x) ? x : x.replace(ZANIKANO, " . "), b = JE_ZNESEK.test(x) ? a : a.replace(BREZ_ZNESKA, " . ");
  const c = (PAKET.test(x) ? b : b.replace(SEJA, " . ")).replace(NI_NAPOVED, " . ");
  return NI_VRACILO.test(x) ? c : c.replace(VRACILO, " . ");
});
const OBDOBJE_V_IMENU = new RegExp(String.raw`^${OBDOBJE} [\p{L}\p{N}]`, "u"), LOCENI_CENTI = new RegExp(String.raw`(${VALUTA} ?\d{1,3}) (\d\d)(?!\d)`, "gu");
/** Sosednji napisi kot eno besedilo: »9« in »,99« ter »$«, »9« in »99« sta znesek, »49 €« pred »Mesec dostave« pa ni cena na mesec. */
const spoj = (n: readonly string[]): string =>
  n.filter(Boolean).reduce((a, b) => `${a}${OBDOBJE_V_IMENU.test(b) ? " . " : " "}${b}`, "").trim().replace(/(\d) ?([.,]) ?(?=\d\d(?!\d))/g, "$1$2").replace(LOCENI_CENTI, "$1.$2");
/** Deli ene cene ali stavka: toliko napisov in znakov na vsaki strani napisa z valuto. */
const SOSEDOV = 3, OB_VALUTI = 80;
const okolica = (n: readonly string[], c: number, a: number, b: number): string => {
  const x = n[c]!, jedro = x.length > 2 * OB_VALUTI ? `${x.slice(0, OB_VALUTI)} . ${x.slice(-OB_VALUTI)}` : x;
  return spoj([spoj(n.slice(a, c)).slice(-OB_VALUTI), jedro, spoj(n.slice(c + 1, b + 1)).slice(0, OB_VALUTI)]);
};
/** Toliko kandidatnega besedila prebere en klic: najprej napise ob gumbu, nato z valuto, nato ostale po vrsti; neprebrano ni zadetek. */
const NAJVEC_BRANJA = 60_000;
/** Indeksi napisov z vzorcem; stavek je lahko razdeljen na dva napisa, cena ali stavek z zneskom (`obValuti`) pa na vec (»9,99«, »€« in »/ mesec«). */
const iskalnik = (vzorci: string[], osnove: RegExp, obValuti = vzorci) => {
  const beri = (v: string[]) => { const r = v.map((x) => naZacetkuBesede(x)); return pomni((x) => { const y = brezNedolznih(x); return r.some((z) => z.test(y)); }); };
  const sam = beri(vzorci), par = beri(vzorci.map((v) => String.raw`(?:${v})[^\p{L}\p{N}]*$`)), ob = beri(obValuti);
  return (napisi: readonly string[], obGumbu: ReadonlySet<number> = new Set()): number[] => {
    const zadnji = napisi.length - 1, prvi: string[] = [], n: string[] = [], pari: string[] = [], okolice: string[] = [];
    let ostane = NAJVEC_BRANJA;
    const kandidat = (x: string) => {
      const y = osnove.test(x) ? x.slice(0, ostane) : "";
      ostane -= y.length;
      return y;
    };
    // izjema v enem napisu velja tudi, ko ta stoji ob znesku iz drugega
    const preberi = (i: number) => (n[i] ??= (prvi[i] = kandidat(napisi[i]!)) ? brezNedolznih(prvi[i]!) : napisi[i]!);
    // napis tik pred napisom ob gumbu je lahko zacetek istega stavka
    const vrsta = napisi.map((x, i) => [i, (obGumbu.has(i) || obGumbu.has(i + 1) ? 0 : 2) + (JE_VALUTA.test(x) ? 0 : 1)] as const).sort((a, b) => a[1] - b[1]);
    for (const [i] of vrsta) {
      const x = preberi(i);
      if (!zadnji) break;
      if (JE_VALUTA.test(x)) {
        for (let j = Math.max(0, i - SOSEDOV); j <= Math.min(zadnji, i + SOSEDOV); j++) preberi(j);
        okolice[i] = kandidat(okolica(n, i, Math.max(0, i - SOSEDOV), i + SOSEDOV));
      } else if (i < zadnji && !JE_VALUTA.test(preberi(i + 1)) && n[i + 1]!.length <= 2 * OB_VALUTI) {
        // brez valute se mora par koncati z vzorcem, zato dolg drugi napis ne pride v postev
        pari[i] = kandidat(spoj([x.slice(-2 * OB_VALUTI), n[i + 1]!]));
      }
    }
    const z = new Set(napisi.flatMap((_, i) => (prvi[i] && sam(prvi[i]!) ? [i] : [])));
    pari.forEach((x, i) => { if (x && !z.has(i) && !z.has(i + 1) && par(x)) z.add(i).add(i + 1); });
    okolice.forEach((x, c) => {
      if (!x || z.has(c)) return;
      let a = c, b = c;
      while (a > 0 && c - a < SOSEDOV && !z.has(a - 1)) a--;
      while (b < zadnji && b - c < SOSEDOV && !z.has(b + 1)) b++;
      if (a === b || !ob(okolica(n, c, a, b))) return;
      // samo napisi, ki so del zadetka
      while (a < c && ob(okolica(n, c, a + 1, b))) a++;
      while (b > c && ob(okolica(n, c, a, b - 1))) b--;
      for (let i = a; i <= b; i++) z.add(i);
    });
    return [...z].sort((a, b) => a - b);
  };
};
const izrecno = iskalnik(IZRECNO, OSNOVE);
/** Crka druge pisave ali latinska dvojnica (ɑ, ɡ) tik ob a-z; po `zaVzorce` so cirilicni in grski dvojniki ze v latinici. Merske enote (μm, kΩ) in kitajsko, japonsko ali korejsko besedilo niso. */
const TUJA_CRKA = String.raw`(?![a-zßđłøæœþðıħŋ\p{Lm}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])\p{L}`;
const MESANA = new RegExp(String.raw`(?<!\p{L})(?!(?:μ[a-z]{1,3}|[kmg]ω)(?!\p{L}))\p{L}*(?:[a-z]${TUJA_CRKA}|${TUJA_CRKA}[a-z])`, "u");
/** Napisi, ki povedo, da se bo denar zaracunal, ali so ob znesku pisani z mesano pisavo; veljajo kjer koli v oknu. obGumbu: kateri se v velikem oknu preberejo prvi. */
export const zaracunavanje = (izvirni: readonly string[], obGumbu?: ReadonlySet<number>): number[] => {
  const napisi = izvirni.map(enoten), prihodnja = new Set<number>(), z = new Set(izrecno(napisi.map((x, i) => {
    const y = napisi[i + 1] ?? "", naprej = spoj(napisi.slice(i + 1, i + 1 + SOSEDOV));
    if (IZKLOPLJENO.test(y)) return `${x.replace(/ ?:$/, "")}: ${y}`;
    const naslov = x.length <= 80 && GOL_NASLOV.test(golo(x));
    if (naslov && PRIHODNJI.test(x) && JE_ZNESEK.test(naprej)) prihodnja.add(i);
    return naslov && !NADALJEVANJE.test(naprej) ? "." : x;
  }), obGumbu));
  return napisi.flatMap((x, i) => (z.has(i) || prihodnja.has(i) || (MESANA.test(x) && JE_ZNESEK.test(spoj(napisi.slice(Math.max(0, i - 1), i + 2)))) ? [i] : []));
};
/** Kratka oznaka (»Vstopnina: 8 €«, »Transfer $49 to Ana«): samostalnik ali glagol o placilu tik ob znesku; ime izdelka s ceno ni v njej. */
const OZNAKA_PLACILA = vrstice`
  (?:odprti znesek|preostal\p{L}* (?:znesek|dolg)|dolg(?:ujete?|ujes)?|znesek (?:dolga|nakupa|transakcije|placila|racuna|nakazila|narocila|za nakazilo)|vrednost (?:narocila|nakupa|kosarice|transakcije)|(?:vasa |v )?kosaric[ai]|nakazilo|nakazali bos?te?|(?:vstop|prijav|parkir|cest|najem|narocil|sol)nin[ae]|kotizacija|nadomestilo(?: za \p{L}+)?|napitnina|donacija|vas (?:prispevek|vlozek)|vasa (?:ponudba|stava)|carina)[: –-]{1,3}ZNESEK|ponudbo (?:za )?ZNESEK
  (?:outstanding(?: \p{L}+)?|(?:remaining|open|unpaid) (?:amount|balance)|(?:order|cart|basket) (?:value|total)|(?:your )?(?:cart|basket)|sub-?total|(?:transaction|transfer|purchase|payment) amount|(?:entry|entrance|admission|registration|parking)(?: (?:fee|charge))?|(?:estimated )?(?:tax(?:es)?|vat)|(?:your )?(?:tip|bid|bet|stake|wager|donation|contribution)|top-?up(?: amount)?|(?:reload|recharge) amount)[: –-]{1,3}ZNESEK|(?:transfer|sen[dt]|sending|withdraw|load) ZNESEK(?: (?:to|from)(?!\p{L})|$)|bidding ZNESEK
  (?:(?:offener|noch offener|ausstehender) betrag|restbetrag|bestellwert|(?:ihr )?warenkorb|zwischensumme|einkaufswert|eintritt(?:spreis)?|startgeld|uberweisung(?:sbetrag)?|(?:ihr )?trinkgeld|(?:ihr )?(?:gebot|einsatz)|(?:ihre )?spende)[: –-]{1,3}ZNESEK|(?:uberweisen sie|laden sie|sie bieten) ZNESEK|sie uberweisen ZNESEK
  (?:importo (?:residuo|dovuto|da versare|del (?:bonifico|pagamento))|valore (?:dell['’]ordine|del carrello)|(?:il tuo )?carrello|subtotale|(?:biglietto d['’])?ingresso|quota(?: di \p{L}+)?|bonifico|(?:la tua )?(?:mancia|donazione)|la tua (?:offerta|puntata)|spese(?: di \p{L}+)?|dazio)[: –-]{1,3}ZNESEK|(?:stai (?:inviando|offrendo)|invia|trasferisci|versa(?: oggi)?|ricarica) ZNESEK
  (?:preostali (?:iznos|dug)|dug(?:ujete|ujes)?|vrijednost (?:narudzbe|kosarice|kupnje)|(?:vasa )?kosarica|me[dđ]uzbroj|ulaznica|kotizacija|(?:iznos )?uplat[ae]|napojnica|vasa (?:ponuda|oklada)|vas ulog|donacija|troskovi(?: \p{L}+)?|carina)[: –-]{1,3}ZNESEK|(?:saljete|posalji(?:te)?|uplati(?:te)?|(?:na)?dopla[ct]\p{L}*|nudite) ZNESEK|(?:nakazi|prenesi|poslji|vplacaj|nalozi)(?:te)? ZNESEK|\d{1,2} ?[x×] ?ZNESEK
  (?:izplacil[oa]|nakazil[oa]|prenos)(?: zneska)? ZNESEK (?:na (?:racun|kartico|trr)|prejemniku|osebi|uporabniku)(?!\p{L})
  ZNESEK[ –-]{1,3}(?:(?:placilo |zahlung |pagamento |placanje )?(?:po povzetju|(?:per )?nachnahme|(?:in )?contrassegno|pouzecem)|cash on delivery)|(?:po povzetju|cash on delivery|nachnahme|contrassegno|pouzecem)[: –-]{1,3}ZNESEK
`;
/** Oznaka zneska v svojem napisu (»Skupaj:« in »49,00 €«, tudi v obratnem vrstnem redu; ta velja tudi v enem napisu). */
const OBRNJENO = vrstice`
  ZNESEK[: –-]{1,3}(?:skupaj|total|gesamt|insgesamt|totale|ukupno)(?!\p{L})
`;
const ZNESEK_Z_OZNAKO = vrstice`
  (?:skupaj|total|gesamt|insgesamt|summe|totale|ukupno|znesek|amount|betrag|importo|iznos)DAVEK[: –-]{1,3}ZNESEK
  ZNESEK[: –-]{1,3}(?:skupaj|total|gesamt|insgesamt|totale|ukupno)(?!\p{L})
`;
const cene = iskalnik([CENA_ALI_SKUPAJ, CENA_OB_GUMBU, OZNAKA_PLACILA], new RegExp(`${JE_VALUTA.source}|placljiv|pflichtig`, "u"), [CENA_ALI_SKUPAJ]);
/** Posebej, da par »oznaka, znesek« zadetke samo doda: v `cene` bi tretja razlicna cena sprozila pravilo o ceniku in pobrisala vse. */
const locene = iskalnik([OBRNJENO], JE_VALUTA, [ZNESEK_Z_OZNAKO]);
/**
 * Zneski, ki jih lastnik s klikom ne placa (zaprt seznam, sl/en/de/it/hr). Med besedo in zneskom so samo nastete besede, zato »Račun za 40 € bo plačan« in
 * »Kavcija ni vrnjena« nista tu. Znizanje velja vedno, preteklost in stanje pa ne ob besedi iz SE_ODPRTO.
 */
const ZNIZANJE = naZacetkuBesede(vrstice`
  (?:primit cete|dobit cete|prejeli bos(?:te)?|dobili bos(?:te)?) ZNESEK (?:povracila|vracila|povrata)
  (?:primit cete|dobit cete|prejeli bos(?:te)?|dobili bos(?:te)?|you(?: will|['’]ll) (?:receive|get)(?: an?)?|sie (?:erhalten|bekommen)(?: eine)?|riceve(?:rai|rete)(?: un)?) (?:\p{L}+ )?(?:povrat|povracil|vracil|refund|(?:ruck)?erstattung|gutschrift|rimborso)\p{L}*(?: (?:v visini|od|za|of|von|uber|di))? ZNESEK
  (?<!(?:with|mit|con|after|nach|dopo) )(?:prihranek|popusta?|savings?|discount|ersparnis|rabatt|nachlass|sconto|risparmio|usteda)(?: (?:v visini|v vrednosti|znasa|je|of|is|von|betragt|ist|di|e|od|iznosi)){0,2}:? ?ZNESEK
  (?:prihrani(?:te|ti)?|saved?|spare?|sparen sie|sie sparen|risparmi(?:a|ate|erai)?|risparmiato|ustedi(?:te)?|prihranil[aio]? (?:boste|bos|ste|si)|(?:boste|bos|ste|si) prihranil[aio]?|ustedje(?:t cete|t ces|li ste|la si|o si))(?: (?:do|up to|bis zu|fino a|se|skupaj|vec kot|over|more than))? ZNESEK(?: (?:on|pri|bei|su|na) (?:this|your|tem|dieser|diesem|questo|ovoj) (?:order|purchase|narocilu|nakupu|bestellung|einkauf|ordine|acquisto|narudzbi|kupnji)(?!\p{L}))?
  ZNESEK (?:popusta|prihranka|ceneje|manj|off|discount|cheaper|less|rabatt|nachlass|gunstiger|weniger|gespart|di sconto|di risparmio|in meno|jeftinije|manje|ustede)(?!\p{L}| (?:bundle|pack|plan|price|ticket|offer|paket|preis|prezzo|cijena|cena))
  (?:cen[ae]|price|preise?|prezz[oi]|cijen[ae])(?: \p{L}+){0,3} (?:padl|znizan|drop|reduc|fell|gefallen|gesunken|reduziert|sces|ridott|pal[aeio]|snizen)\p{L}*(?: (?:je|na|za|to|by|from|auf|um|a|di|e)){0,2} ZNESEK(?! ?(?:/|\p{L}+) ?OBDOBJE)|preise? (?:ist|sind|wurde)(?: \p{L}+)? (?:auf|um) ZNESEK (?:gefallen|gesunken|reduziert|gesenkt)
`, "gu");
const PRETEKLO = naZacetkuBesede(vrstice`
  (?:prejel|dobil|placal|vrnil|nakazal|izplacal|zaracunal|obracunal|porabil|zasluzil|poravnal|primil|platil|vratil|zaradil|potrosil|naplatil)[aio]? (?:ste|si|smo|sem|je|so|sam|su)(?: (?:vam|ti|ze|vec|skupaj|skupno|ukupno|danes|vceraj|danas|jucer|uspesno)){0,3} ZNESEK
  (?:ste|si|smo|sem|je|so|sam|su|jeste|jesi|jesu)(?: (?:li|vam|ti|vas|ze|vec|pravkar|vceraj|danes|danas|jucer|uspesno|skupaj|ukupno)){0,4} (?:prejel|dobil|placal|vrnil|nakazal|izplacal|zaracunal|obracunal|porabil|zasluzil|poravnal|primil|platil|vratil|zaradil|potrosil|naplatil)[aio]? ZNESEK
  (?:prejeto|placano|vrnjeno|nakazano|izplacano|poravnano|zaracunano|primljeno|placeno|vraceno|uplaceno|naplaceno|paid|received|refunded|returned|bezahlt|erhalten|erstattet|gutgeschrieben|pagato|ricevuto|rimborsato|restituito|accreditato)(?: (?:je bilo|je|skupaj|ukupno|in total|so far|insgesamt|in totale))?:? ZNESEK
  (?:you|we|he|she|they|i)(?:['’]ve| have)?(?: (?:already|just))? (?:paid|received|earned|spent|refunded|returned|got|won)(?: you)?(?: (?:an?|a total of))? ZNESEK|did (?:you|we|they|i) (?:pay|receive|earn|spend|get|win) ZNESEK
  (?:sie|du|wir|ich|er) (?:haben|hast|habe|hat)(?: (?:bereits|schon|ihnen|dir|insgesamt|heute|gestern)){0,2} ZNESEK(?: \p{L}+){0,4} (?:erhalten|bezahlt|gezahlt|verdient|erstattet|uberwiesen|zuruckerstattet|bekommen|ausgegeben|gutgeschrieben)
  (?:hai|ha|ho|abbiamo|avete|hanno)(?: (?:gia|appena))? (?:ricevuto|pagato|guadagnato|speso|rimborsato)(?: un (?:credito|bonus|rimborso|premio) di)? ZNESEK
  ZNESEK(?: (?:je|so|su|was|were|has|have|been|wurden?|ist|sind|e|sono|bil[aoi]?|stat[aoei]|ze|vec|vam|ti|gia|bereits|schon|already|successfully|uspesno|uspjesno|erfolgreich)){0,4} (?:prejet|placan|vrnjen|nakazan|izplacan|poravnan|primljen|placen|vracen|uplacen|paid|received|refunded|returned|credited|bezahlt|beglichen|erstattet|gutgeschrieben|zuruckgezahlt|erhalten|pagat|rimborsat|ricevut|restituit|accreditat)\p{L}{0,2}(?!\p{L})
  (?:kavcij|varscin|polog|predplacil|racun|kauci|kapar|jamcevin|deposit|payment|refund|invoice|kaution|anzahlung|rechnung|cauzion|caparr|fattur|rimbors)\p{L}*(?: (?:je|bil[aoi]?|was|has|been|wurde|ist|e|stat[oa])){0,2} (?:vrnjen|placan|poravnan|prejet|vracen|placen|primljen|received|returned|refunded|paid|issued|erhalten|bezahlt|erstattet|zuruckgezahlt|restituit|pagat|rimborsat|ricevut|emess)\p{L}{0,2}:? ZNESEK
  (?:izplacil|vracil|nakazil|povrat|isplat|payout|refund|auszahlung|erstattung|rimborso)\p{L}*(?: (?:v visini|za|of|von|uber|di|od))? ZNESEK(?: (?:je|is|ist|e|was|has been|wurde|e stat[oa]))? (?:na poti|on (?:the|its) way|unterwegs|in arrivo|na putu|(?:issued|sent|processed|approved|izveden|odobren|poslan|veranlasst|uberwiesen|inviat|emess)\p{L}{0,2}(?!\p{L}))
  (?:(?:prejel|dobil|primil)i? (?:ste|si|smo|sem|sam)|(?:received|got)(?: an?| the)?|(?:haben|hast|habe|hat) (?:eine|die)|ricevuto(?: un)?) (?:\p{L}+ )?(?:placilo|nakazilo|vracilo|izplacilo|uplatu|isplatu|povrat|payment|transfer|refund|payout|zahlung|uberweisung|erstattung|pagamento|bonifico|rimborso)(?: (?:v visini|v vrednosti|u iznosu|of|for|von|uber|di|od|za)){0,2} ZNESEK(?: (?:na (?:racun|kartico)|erhalten|bekommen))?
  (?:placil|nakup|nakazil|prenos|narocil|payment|purchase|transfer|order|transaction|zahlung|kauf|uberweisung|bestellung|pagament|acquist|bonific|ordin|uplat|kupnj|prijenos|narudzb|transakcij|transazion)\p{L}*(?: (?:v visini|v vrednosti|u iznosu|of|for|von|uber|di|da|od|za)){0,2} ZNESEK(?: (?:je|was|has been|is|war|ist|wurde|e|bil[aoi]?|stat[oa]|ze|vec|gia|already|bereits)){0,3} (?:uspe[ls]|uspje[ls]|success|complete|confirmed|processed|erfolgreich|abgeschlossen|bestatigt|andat[oa] a buon fine|riuscit|completat|confermat|zakljucen|koncan|dokoncan|potrjen|izveden|zavrsen|potvrden|potvrđen|izvrsen)\p{L}*
`, "gu");
const ZAHVALA = naZacetkuBesede(vrstice`(?:hvala|thanks|thank you|danke|grazie) (?:za|for|fur|per)(?: \p{L}+){1,3} ZNESEK`, "gu");
const CAS_DELA = String.raw`(?: ?(?:/|na|per|an?|pro|im|al|a|po|all['’]) ?(?:ur[oi]|hour|hr|h|stunde|std|ora|sat|dan|day|tag|giorno|OBDOBJE)(?!\p{L})| l['’]ora(?!\p{L}))?`.replace("OBDOBJE", OBDOBJE);
/** Redna cena, placa ali zasluzek, stanje, dobroimetje in brezplacno nad zneskom: samo kot cel del stavka (»Po 30 dneh velja redna cena 49 €« ni). */
const STANJE = new RegExp(String.raw`(?<=(?:^|[.,;:!?()–—·|]) ?)(?:${vrstice`
  (?:redna|obicajna|prejsnja|stara|najnizja|priporocena|maloprodajna|redovna|najniza|prethodna|preporucena|originalna)(?: \p{L}+)? (?:cena|cijena)(?: (?:v|u) (?:zadnjih|posljednjih|prethodnih) \d+ (?:dneh|dana))?(?: (?:je bila|je|znasa|iznosi))?:? ZNESEK
  (?:the )?(?:regular|original|previous|lowest|list|recommended|retail|suggested|former)(?: (?:retail|selling))? price(?: (?:in|of|over) the (?:last|past|previous) \d+ days)?(?: (?:is|was))?:? ZNESEK|(?:rrp|msrp|uvp):? ZNESEK
  (?:(?:regularer|normaler|ursprunglicher|bisheriger|alter|niedrigster|empfohlener) (?:\p{L}+)?preis|listenpreis|normalpreis|streichpreis|unverbindliche preisempfehlung)(?: (?:der|in den) letzten \d+ tagen?)?(?: (?:ist|war|betragt))?:? ZNESEK
  prezzo (?:regolare|originale|precedente|consigliato|di listino|pieno|piu basso)(?: (?:degli|negli) ultimi \d+ giorni)?(?: (?:e|era))?:? ZNESEK
  (?:(?:the|your|vas[ao]?|moja|ihr|das|der|il|lo|la|tuo|povprecn[ai]|najnizja|minimalna|zacetna|mesecn[ai]|letn[ai]|bruto|neto|urna|average|median|minimum|starting|base|hourly|monthly|annual|gross|net|durchschnittliche[rs]?|prosjecna|najniza|mjesecna) ){0,3}(?:placa|placilo na uro|urna postavka|zasluzek|honorar|salary|wages?|pay rate|earnings|(?:durchschnitts|mindest|monats|jahres|stunden|brutto|netto)?(?:gehalt|lohn|verdienst)|stipendio|salario|retribuzione|paga oraria|guadagno|satnica|zarada)(?: (?:medio|minimo|mensile|annuo|lordo|netto))?(?: (?:je|znasa|is|betragt|ist|e|iznosi))?:? (?:(?:do|up to|bis zu|fino a|od|from|ab|da) )?ZNESEKCAS_DELA
  (?:(?:you|you['’]ll) )?earn(?: up to)? ZNESEKCAS_DELA|(?:zasluzi(?:te|s)?|verdienen sie|sie verdienen|du verdienst|guadagn(?:a|i|ate)|zaradi(?:te)?|zaradujete)(?: (?:do|bis zu|fino a))? ZNESEKCAS_DELA|ZNESEKCAS_DELA (?:zasluzka|place|bruto|neto|brutto|netto|gross|zarade)
  (?:(?:vase|tvoje|trenutno|razpolozljivo|novo|your|the|current|available|account|card|wallet|ihr|dein|aktueller?|verfugbares?|il tuo|disponibile|vas|trenutni|raspoloziv[aio]) ){0,3}(?:stanje|dobroimetje|balance|credit|kontostand|guthaben|saldo|credito|kredit|bonus)(?: (?:na|v|in|on|of|sul|auf)(?: (?:vasem|mojem|your|the|my|ihrem|vasoj|dem))? (?:racunu?|kartici|denarnici|account|card|wallet|konto|conto|carta)| racuna| disponibile)?(?: (?:je|znasa|is|betragt|ist|e|iznosi))?:? ZNESEK(?: (?:na voljo|available|verfugbar|disponibili|na raspolaganju))?
  (?:(?:na voljo|na racunu|na raspolaganju) )?(?:imate|imas|you have|you['’]ve got|sie haben|du hast|hai|avete)(?: (?:se|still|noch|ancora|jos))? ZNESEK (?:dobroimetja|na racunu|na kartici|na voljo|(?:(?:in|of) )?(?:(?:store|account) )?credit|in (?:your|the) (?:account|wallet)|available|guthaben|auf dem konto|di credito|disponibili|kredita|bonusa|na raspolaganju)
  (?:(?:dostava|shipping|delivery|versand|lieferung|spedizione|consegna|isporuka) )?(?:brezplacn|free|kostenlos|gratis|gratuit|besplatn|versandkostenfrei)\p{L}*(?: (?:dostava|postnina|posiljanje|shipping|delivery|returns?|versand|lieferung|spedizion[ei]|consegna|isporuka|za|pri|for|on|fur|bei|per|su|all|vsa|vse|orders?|narocil(?:a|ih|u)|nakup(?:e|ih|u)|purchases?|bestellungen|einkaufen?|bestellwert|einkaufswert|ordini|acquisti|narudzb[eu]|kupnj[eu])){0,5} (?:nad|over|above|from|uber|ab|oltre|sopra|da|iznad|preko|od|vec kot|more than)(?: (?:i|gli|einem (?:bestell|einkaufs)wert von))? ZNESEK
`.replace(/CAS_DELA/g, CAS_DELA)})(?= ?(?:$|[.,;:!?()–—·|]| (?:in|and|und|e|i)(?!\p{L})))`, "gu");
/** Znesek je se odprt ali se bo ponovil: preteklost in stanje takrat nista izjemi. */
const SE_ODPRTO = naZacetkuBesede(vrstice`
  (?:bo(?:do|mo|ste|s)?|will|wird|werden|verra\p{L}*|sara\p{L}*|ce(?:mo|te|s)?|moram?|morate|mora[sjt]\p{L}*|must|have to|muss\p{L}*|dev[eio]\p{L}*|dovra\p{L}*|treba\p{L}*|nato|potem|zatem|then|danach|dann|poi|zatim|onda|dolg\p{L}*|dolzn\p{L}*|duguje\p{L}*|owe|due|remain\p{L}*|preost\p{L}*|offen\p{L}*|rimanent\p{L}*|naslednj\p{L}*|next|nachst\p{L}*|prossim\p{L}*|sljedec\p{L}*|vsak\p{L}*|every|each|jede[ns]?|ogni|svak\p{L}*)(?!\p{L})
  CEZ_DNI
`);
const JE_NAROCNINA = new RegExp(NAROCNINA, "u"), NA_OBDOBJE = naZacetkuBesede(CENA_NA_OBDOBJE);
const brezTujihZneskov = pomni((x) => {
  if (!JE_ZNESEK.test(x)) return x;
  const y = x.replace(ZNIZANJE, " . ");
  if (SE_ODPRTO.test(x)) return y;
  const z = NA_OBDOBJE.test(y) ? y : y.replace(PRETEKLO, " . ");
  return JE_NAROCNINA.test(x) ? z : z.replace(STANJE, " . ");
});
const VSI_ZNESKI = new RegExp(ZNESEK, "gu");
/** Cel stavek z zneskom: ob njem je vsaj stiri besede ali vsaj ena in koncno locilo. Ime izdelka s ceno ni stavek. */
const jeStavek = (ostanek: string, napis: string): boolean => {
  const besed = JE_ZNESEK.test(ostanek) ? (ostanek.replace(VSI_ZNESKI, " ").replace(/\/ ?\p{L}+/gu, " ").match(/\p{L}+/gu) ?? []).length : 0;
  return besed > 3 || (besed > 0 && /[.!?][^\p{L}\p{N}]*$/u.test(napis));
};
/**
 * Samo za napise ob gumbu: cena na obdobje, stavek o ceni in (`stavki`) vsak drug cel stavek z zneskom, ki ni na zaprtem seznamu. Gola cena izdelka ni
 * placilo, cenik (naslov ali vsaj tri razlicne cene) pa ne ob povezavi ali gumbu, ki samo premika.
 */
export const cenaObGumbu = (izvirni: readonly string[], premika: boolean, stavki: (i: number) => boolean = () => true): number[] => {
  const napisi = izvirni.map(enoten), n = napisi.map((x) => brezTujihZneskov(x).replace(ZAHVALA, " . ")), z = [...new Set([...cene(n), ...n.flatMap((x, i) => (stavki(i) && jeStavek(x, napisi[i]!) ? [i] : []))])].sort((a, b) => a - b);
  const cenik = premika && (napisi.some((x) => CENIK.test(x)) || new Set(z.map((i) => napisi[i]!).filter((x) => /\d/.test(x))).size > 2);
  return [...new Set([...(cenik ? [] : z), ...locene(n)])].sort((a, b) => a - b);
};

/** Simboli okrog imena (ikona, puscica, tri pike) pomena ne spremenijo. */
const golo = (ime: string) => ime.replace(/^[^\p{L}\p{N}€$£]+|[^\p{L}\p{N}€$£]+$/gu, "");
const PLACILNO_IME = celoIme(vrstice`
  (?:(?:samo|le|od|only|just|from|nur|ab|solo|da) )?ZNESEK(?:(?: ?/ ?| )(?:(?:na|per|an?|pro|al) )?OBDOBJE)?
  (?:.* )?(?:za|for|fur|per|at) (?:(?:samo|le|only|just|nur|solo) )?ZNESEK(?:[ /].*)?
  (?:dobi|pridobi|odkleni|namesti|prenesi|najemi|dodaj|get|unlock|install|download|rent|add|tip|bid|sblocca|ottieni|installa|scarica|otkljucaj|preuzmi|instaliraj)(?:te)?[^\p{L}\p{N}]{1,4}ZNESEK
  (?:zdaj )?nadgradi(?:te)?(?: .*)?
  nadgradnja na .*
  (?:podaljsaj|obnovi|produlji|produzi)(?:te)? (?:(?:.* )?(?:narocnin|clanstv|clanarin|licenc|zakup|pretplat)\p{L}*(?: .*)?|za (?:\S+ )?OBDOBJE)
  (?:zacni|zacnite|pricni|aktiviraj|aktivirajte|zazeni)(?: \S+){0,4} (?<!primerjalni )(?:preizkus|(?:preizkusno|brezplacno) obdobje)(?: (?:zdaj|brezplacno|premium|pro|plus))?
  brezplacni preizkus
  preizkusi(?:te)?(?: \S+){0,2} (?:brezplacno|zastonj|premium|pro|plus)(?: .*)?
  (?:pridobi|postani|odkleni|aktiviraj)(?:te)?(?: \S+){0,2} (?:premium|pro|plus|gold|vip)
  (?:dopolni|napolni)(?:te)? (?:racun(?!al)\p{L}*|kartico|stanje|dobroimetje|kredit|saldo)
  (?:do|v|od|po)placaj(?:te)?(?: .*)?
  (?:doniraj|daruj|podari|najemi|zaracunaj|licitiraj)(?:te)?(?: .*)?
  vclani(?:te)? se
  poravnaj(?:te)? (?:racun(?!al)\p{L}*|dolg|znesek)
  upgrade(?: (?:now|today|to .*|(?:(?:your|my) )?(?:plan|account|membership|subscription|storage)|pro|premium|plus))?
  (?:get|go|unlock|join|try|become|switch to)(?: \S+)? (?:premium|pro|plus|gold|platinum|vip|unlimited|prime)(?: (?:now|today|free|for .*))?
  (?:premium|pro|plus) (?:holen|sichern|testen|freischalten)
  renew(?: (?:now|for .*))?
  extend for (?:\S+ )?OBDOBJE
  (?:renew|extend|start|resume|restart|reactivate|activate|continue) (?:(?:your|my|the) )?(?:plan|subscription|membership|licen[cs]e|domain)
  (?:start|begin|activate|get|claim|try)(?: \S+){0,4} (?:trial|free (?:month|week|year|period))(?: now| today)?
  free trial
  try(?: \S+){0,3} (?:for )?free(?: for .*)?
  check[ -]?out(?: now)?
  reorder(?: (?:now|again|it|this|last|previous|for .*|(?:your|my) .*))?
  top[ -]?up(?: .*)?
  add (?:\S+ )?(?:funds|credits?|money)
  (?:(?:get|claim|enjoy|pridobi|dobi|jetzt) )?\d+ (?:months?|weeks?|days?|mesec\p{L}*|tedn\p{L}*|dni|monat\p{L}*|wochen?|tage?|mes[ei]|settiman[ae]|giorn[oi]|mjesec\p{L}*|tjed\p{L}*|dana|mois|semaines?|jours|meses|semanas?|dias) (?:free|brezplacno|zastonj|gratis|kostenlos|besplatno|gratuits?|offerts?)(?: .*)?
  (?:leave|give|send|add) (?:an? |your )?tip|(?:pusti|dodaj|daj)(?:te)? napitnino|trinkgeld(?: (?:geben|hinzufugen|senden|zahlen|hinterlassen))?|lascia (?:una )?mancia|(?:ostavi|daj)(?:te)? napojnicu|(?:laisser|donner) un pourboire|dejar (?:una )?propina
  unlock (?:all|full|more) (?:features?|access|content|levels?)
  (?:rent|bid)(?: now)?|tip now
  rent (?:(?:the|this) )?(?:movie|film|video|show|episode)(?: .*)?
  (?:\S+ )?(?:film|video|serie|folge) (?:leihen|mieten)|izposodi(?:te)?(?: si)? film
  (?:jetzt |auf .* )?upgraden(?: .*)?
  (?:\S+ ){0,3}(?:kostenlos|gratis)(?: \S+){0,2} (?:testen|ausprobieren|probieren)
  (?:\S+ )?(?:testphase|probeabo|probemonat|probezeitraum|kostenlose\p{L}* test)(?: \S+)? (?:starten|beginnen|aktivieren)
  (?:\S+ )?(?:abo|abonnement|mitgliedschaft|vertrag|lizenz) (?:verlangern|abschließen|abschliessen|starten|erneuern)
  (?:jetzt )?(?:abonnieren|spenden|mieten|leihen)
  (?:(?:jetzt|sofort|sicher|mit \S+) )?zahlen|.*(?<!buchstaben|zeichen|worter) (?:und|&|\+) (?:be)?zahlen
  (?:zahlungs|kosten)pflichtig(?: .*)?
  (?:guthaben|konto) aufladen
  (?:acquista|compra|paga)(?:re)?(?: .*)?
  (?:.* al )?pagamento
  abbonati(?: .*)?
  ordina(?: (?:ora|adesso|subito))?
  rinnova(?: (?:ora|adesso|(?:l['’])?(?:abbonamento|iscrizione|licenza)))?
  passa a (?:\S+ )?(?:premium|pro|plus|gold|vip)
  (?:inizia|attiva|avvia)(?: \S+){0,3} prova(?: gratuita| gratis)?
  prova (?:gratis|gratuita|gratuitamente|premium|pro|plus)(?: .*)?
  dona(?: ora)?
  ricarica (?:il )?(?:credito|saldo|conto)
  noleggia(?: .*)?
  (?:nadogradi|plati|naruci|nadoplati|uplati|unajmi|pretplati)(?:te)?(?: .*)?
  (?:zapocni|pokreni|aktiviraj)(?:te)?(?: \S+){0,3} (?:prob[au]|probno razdoblje|probni period)
  isprobaj(?:te)?(?: \S+){0,2} (?:besplatno|premium|pro|plus)
  (?:esegui|fai|effettua) (?:l['’])?upgrade(?: .*)?
  passer (?:a|au|en) (?:\S+ ){0,2}(?:premium|pro|plus|gold|vip|superieure?)|mettre a niveau(?: .*)?|(?:devenir|obtenir|debloquer) (?:\S+ )?(?:premium|pro|gold|vip)
  (?:.* )?(?:l['’])?essai gratuit(?: .*)?|essayer(?: \S+){0,3} gratuitement(?: .*)?
  (?:louer|alquilar)(?: .*)?|(?:renouveler|renovar)(?! (?:(?:la|le|el|les|los) |l['’])?(?:adresse|direccion|liste|lista|page|pagina|session|sesion|certificat))(?: .*)?|recharger (?:(?:le|mon|votre) )?(?:compte|credit|solde)|recargar (?:(?:el|mi|tu) )?(?:saldo|credito|cuenta)
  (?:pasar(?:se)? a|pasate a|hazte|obtener|consigue|desbloquear) (?:\S+ )?(?:premium|pro|plus|gold|vip)|(?:mejorar|actualizar) (?:(?:el|mi|tu|a|al) )?(?:plan|premium|pro|plus)(?: .*)?
  (?:.* )?prueba (?:gratis|gratuita)(?: .*)?|probar(?: \S+){0,3} gratis(?: .*)?
`);
const SISTEMSKO_IME = celoIme(vrstice`
  (?:ugasni|izkljuci|zaustavi|zakleni|uspavaj|hiberniraj|ugasi|iskljuci|zakljucaj)(?:te)?(?: (?:racunalnik|racunalo|kompjuter|pc|napravo|uredaj|uređaj|sistem|sustav|zaslon|ekran|sejo|telefon|tablico|zdaj|sada))?
  zazeni(?:te)? (?:znova|ponovno)|(?:znova|ponovno) zazeni(?:te)?(?: (?:racunalnik|sistem|napravo|zdaj))?|ponovni zagon(?: (?:racunalnika|sistema|naprave))?
  (?:v |preklopi v |stanje )?(?:pripravljenost|pripravnost|mirovanj|spanj|hibernacij)\p{L}*(?: racunalnika)?
  (?:zamenjaj|preklopi?|promijeni|zamijeni) (?:uporabnika|korisnika)
  (?:power|turn|switch|shut) ?(?:off|down)(?: (?:(?:the|this|my) )?(?:computer|pc|device|system|machine|screen|display|laptop|tablet|phone|tv))?(?: now)?
  (?:reboot|restart|lock|sleep|suspend|hibernate|stand ?by|log off|switch user)(?: (?:(?:the|this|my) )?(?:computer|pc|device|system|machine|screen|session|laptop|tablet|phone))?(?: now)?
  put (?:\S+ ){0,2}to sleep
  reboot(?: \S+)? (?:to|and|&|into|in) .*|restart(?: \S+)? (?:to|and|&|into|in) (?:(?:the|safe|finish|complete|apply|install) )?(?:updat|upgrad|install|apply|finish|complet|continu|shut ?down|bios|uefi|firmware|safe mode|recovery|windows|linux)\p{L}*(?: .*)?|(?:update|install)(?: \S+)? (?:and|&) (?:restart|reboot|shut ?down)|switch(?: \S+)? user|uspavljivanj\p{L}*(?: racunala)?
  posodobi(?:te)? in (?:znova zazeni|ponovno zazeni|zaustavi|ugasni)|aktualisieren und (?:neu ?starten|herunterfahren)|aggiorna e (?:riavvia|spegni|arresta)|azuriraj(?:te)? i (?:ponov\p{L}* pokreni|iskljuci|ugasi)|mettre a jour et (?:redemarrer|eteindre|arreter)|actualizar y (?:reiniciar|apagar)
  (?:(?:computer|pc|rechner|gerat|system) )?(?:herunterfahren|ausschalten|neu ?start(?:en)?|sperren)
  bildschirm sperren
  (?:in den )?(?:ruhezustand|bereitschaft|energiesparmodus|energie sparen)
  benutzer wechseln
  (?:spegni|arresta|riavvia|sospendi|iberna|blocca|disconnetti)(?: (?:(?:il|lo|la) )?(?:computer|pc|sistema|dispositivo|schermo|sessione|ora))?
  sospensione|ibernazione|cambia utente|esci dalla sessione|termina (?:la )?sessione
  (?:ponov\p{L}* pokreni|pokreni ponov\p{L}*)(?: (?:racunalo|sustav|uredaj|uređaj))?
  (?:eteindre|redemarrer|verrouiller|suspendre|hiberner)(?: (?:(?:le|la|ce|cet|cette|mon) |l['’])?(?:ordinateur|pc|systeme|appareil|ecran|session|maintenant))?|arreter (?:(?:le|ce|mon) |l['’])(?:ordinateur|pc|systeme)
  (?:(?:mettre|mise) en )?veille(?: prolongee)?|changer d['’]utilisateur|fermer (?:(?:la|ma) )?session
  (?:apagar|reiniciar|bloquear|suspender|hibernar)(?: (?:(?:el|la|este|mi) )?(?:ordenador|equipo|pc|computadora|sistema|dispositivo|pantalla|sesion|ahora))?|cambiar (?:de )?usuario
`);
const NE_PLACA = celoIme(vrstice`
  (?:(?:pojdi|premakni|go|move) )?(?:nazaj|prejsnj[aei]|danes|back|previous|prev|today|zuruck|indietro|precedente|natrag|prethodn[aoi])(?: (?:stran|slika|mesec|teden|dan|leto|korak|page|image|month|week|day|year|step))?
  povecaj|pomanjsaj|priblizaj|oddalji|zoom in|zoom out
  preklici|prekini|zapri|preskoci|cancel|close|skip|dismiss|abbrechen|schließen|uberspringen|annulla|chiudi|salta|odustani|otkazi|zatvori
  ne,? hvala|ne zdaj|pozneje|kasneje|no,? thanks|no thank you|not now|(?:maybe )?later|nein,? danke|nicht jetzt|spater|no,? grazie|non ora|piu tardi|ne sada|kasnije
`);
/** Splosno ime za nadaljevanje ali potrditev: povezava s takim imenom je v resnici gumb, druge samo odprejo stran. */
const NADALJUJE = celoIme(vrstice`
  (?:nadaljuj|potrdi|zacni|izberi|oddaj|uporabi|vstopi|nastavi|potvrdi|odaberi|kreni|primijeni)(?:te)?(?: .*)?|v redu|u redu|ok|da|yes|ja|si
  (?:continue|proceed|confirm|start|get started|select|choose|submit|apply|enter|weiter|fortfahren|bestatigen|starten|loslegen|auswahlen|absenden|anwenden|continua|procedi|conferma|inizia|avvia|seleziona|scegli|applica)(?: .*)?
`);
/** Pregled preteklih nakupov, narocil in placil. */
const ZGODOVINA = String.raw`(?:zgodovina|zgodovino|povijest) (?:nakupov|narocil|placil|kupnji|narudzbi|placanja)|(?:purchase|order|payment|billing) history|cronologia (?:degli |dei )?(?:acquisti|ordini|pagamenti)|historique (?:des |d['’])(?:achats|commandes|paiements)|historial de (?:compras|pedidos|pagos)`;
/** Cela imena, ki jih splosna seznama besed prebereta kot tvegana (»pocisti«, »izklopi«, »order«): filter, iskanje, pogled, zvok, vec vrstic in pregled preteklega. */
const NEDOLZNO_IME = celoIme(vrstice`
  (?:pocisti|odstrani|ponastavi|clear|remove|reset|elimina|cancella|rimuovi|pulisci|azzera|reimposta|ocisti|ukloni|ponisti|effacer|supprimer|reinitialiser|borrar|limpiar|eliminar|quitar)(?: (?:all|vse|i|il|la|le|les|los|el|sve|tutti i))? (?:filt(?:er|ers|re|ri|ro|rov|ar|ere|res?|ros?)|iskanje|search|ricerca|pretragu|recherche|busqueda)
  (?:filter|suche)(?: (?:zurucksetzen|loschen|entfernen|leeren))
  (?:ponastavi|reset|ripristina|reimposta|vrati|resetiraj|reinitialiser|restablecer)(?: (?:the|la|il|le|el))? (?:pogled|povecavo|prikaz|view|zoom|vista|visualizzazione|vue|affichage)|(?:ansicht|zoom) zurucksetzen
  (?:zapri|skrij|close|hide|chiudi|nascondi|zatvori|sakrij|fermer|masquer|cerrar|ocultar)(?: (?:il|the|le|el))? (?:meni|menu|izbornik)|menu schließen
  (?:ugasni|izklopi|vklopi|prizgi|utisaj|turn off|turn on|mute|unmute|disattiva|attiva|spegni|accendi|iskljuci|ukljuci|couper|activer|desactiver|retablir|activar|desactivar|silenciar|quitar)(?: (?:the|il|l['’]|le|el))? ?(?:zvok|sound|audio|volume|suono|zvuk|ton|son|sonido)|(?:ton|audio|sound|zvok|zvuk) (?:aus|an|ein|off|on|ausschalten|einschalten)
  (?:nalozi vec|load more|mehr laden|carica altr[oi]|ucitaj (?:vise|jos)|charger plus|cargar mas)(?: (?:de )?(?:results|items|posts|photos|images|messages|comments|rezultatov|slik|sporocil|objav|komentarjev|ergebnisse|beitrage|risultati|rezultata|resultats|resultados))?
  order by (?:date|name|size|type|time|price|title|author|rating|relevance|newest|oldest|length|status|priority|category)
  pay attention(?: mode)?
  (?:izhod|izstopi|zapusti|zapri|exit|quit|leave|close|esci|uscire|abbandona|chiudi|izlaz|iza[dđ]i|napusti|zatvori|quitter|sortir|fermer|salir|abandonar|cerrar) (?:(?:iz|from|da|dal|dallo|dalla|the|lo|la|le|el|il|du|de|del|di|a|nacina?|mode|modo|modalita|finestra|ventana|prikaza?) ){0,4}(?:(?:celozaslonsk|cjelozaslonsk)\p{L}*|celega zaslona|cijel\p{L}{1,3} zaslon\p{L}{0,2}|punog zaslona|full ?-?screen|schermo intero|plein ecran|pantalla completa|(?:predogled|pregled|iskanj)\p{L}?|preview|search|anteprima|ricerca|apercu|vista previa|busqueda)(?: (?:nacin|prikaz|mode|view|window|prozor)\p{L}{0,2})?|(?:\S+ ){0,2}(?:vollbild(?:modus|ansicht)?|(?:druck)?vorschau|such(?:e|modus)|wiedergabe|diashow|(?:bildschirm)?prasentation|tour) (?:beenden|verlassen|schließen)
  (?:(?:prikazi|pokazi|odpri|show|view|open|mostra|apri|otvori|afficher|voir|ver|mostrar) )?(?:ZGODOVINA)|(?:kauf|bestell|zahlungs)(?:historie|verlauf|ubersicht)(?: anzeigen)?
  (?:prejet[aie]|primljen[aei]) (?:vabila|pozivi|pozivnice|narocila|placila|narudzbe)|received (?:invitations|invites|orders|payments)|(?:erhaltene|empfangene) (?:einladungen|bestellungen|zahlungen)|(?:inviti|ordini|pagamenti) ricevuti|(?:invitations|commandes) recues|paiements recus|(?:invitaciones|compras) recibidas|(?:pagos|pedidos) recibidos|pagos recientes|lizenz(?:en)? anzeigen
`.replace("ZGODOVINA", ZGODOVINA));
/** Izhod iz programa, racuna ali skupine; samo ime gumba, v besedilu okna (»Premi Esc per uscire«) ni dejanje. */
const IZHODNO_IME = celoIme(vrstice`
  (?:izhod|izstopi(?:te)?|zapusti(?:te)?|exit|quit|esci|uscire|abbandona|iza[dđ]i(?:te)?|napusti(?:te)?|quitter|sortir|salir|abandonar)(?: .*)?
  leave(?: (?:(?:the|this|my|your) )?(?:page|site|app|program|group|meeting|call|chat|room|conversation|team|organi[sz]ation|session|workspace|channel|server|game|system|community|family|event|queue|now|anyway|without .*))?|lascia (?:(?:il|la|lo|questo|questa) )?(?:l['’])?(?:gruppo|riunione|chiamata|chat|stanza|conversazione|pagina|sito|app|sessione|canale|server|gioco|organizzazione|squadra|famiglia)
  (?:\S+ ){0,3}(?:beenden|verlassen)|(?:programm|app|anwendung|sitzung) schließen
  izlaz(?: iz .*)?
`);
/**
 * Imena gumbov, ki jih seznama TVEGANJE in TVEGAN_GUMB v zanka-zaslona.server.ts ne poznata: prevodi iste vrstice (de, it, hr, fr, es; tabela v
 * zaslon-freefall-2812.test.ts). Prvi seznam ima razlog kot TVEGANJE, drugi kot TVEGAN_GUMB samo vprasa.
 */
const NOVO_TVEGANJE = naZacetkuBesede(vrstice`
  abschick|verschick|versend|einreich|veroffentlich|antworten(?!\p{L})|teilen(?!\p{L})|weiterleit|leeren(?!\p{L})|bereinig|zurucksetz|uberweis|abbestell|buchen(?!\p{L})|reservier|einlogg|auslogg|passwort|kennwort|papierkorb|kasse(?!\p{L})|zulassen|erlauben|verweiger|ablehnen|einschalten|ausschalten|aktivieren|deaktivier|einstellung|verwerfen|uberschreib|nicht speichern|anruf|spenden(?!\p{L})|archivier
  invia(?:re)?(?!\p{L})|inoltra(?:re)?(?!\p{L})|pubblica(?:re)?(?!\p{L})|rispond(?:i|ere)(?!\p{L})|condivid|elimina(?:re?)?(?!\p{L})|eliminer(?!\p{L})|rimuov|cancella(?!t)|svuota|pulisci|ripristin|reimposta|disinstall|acquist|compra(?:re?)?(?!\p{L})|paga(?:re?)?(?!\p{L})|carrello|cassa(?!\p{L})|trasferi|bonific|iscriviti|annulla (?:l['’])?(?:iscrizion|abbonament)|prenota(?!z)|acced(?:i|ere?)(?!\p{L})|disconnett|rifiut|abilita(?:re)?(?!\p{L})|disabilita|attiva(?:re)?(?!\p{L})|disattiv|impostazion|preferen(?:ze|cias)(?!\p{L})|scarta(?:re)?(?!\p{L})|non salvare|sovrascriv|chiama(?:re|t[ae])?(?!\p{L})|cestino|consenti(?:re)?(?!\p{L})|permett|archivia(?!\p{L})
  posalj|ocisti(?:te|ti)?(?!\p{L})|podijeli|proslijed|naruci|narudzb|uplat|plati(?:te|ti)?(?!\p{L})|dopusti(?:te)?(?!\p{L})|dozvol|odbij(?:te|ti)?(?!\p{L})|ukljuci|iskljuci|omoguci|onemoguci|odbaci|ne spremaj|nemoj sprem|prebrisi(?:te|ti)?(?!\p{L})|nazovi(?:te)?(?!\p{L})|lozink|zapork|smece|instal(?!acij)|deinstal|obris(?:i(?:te|ti)?|ano|at)(?!\p{L})|ukloni(?:te|ti)?(?!\p{L})|predaj(?!\p{L})|^postavke$
  envoye[rz](?!\p{L})|soumett|publier(?!\p{L})|repondre|partage[rz]?(?!\p{L})|faire suivre|supprim|effacer(?!\p{L})|enlever(?!\p{L})|retir[ea]r(?!\p{L})|vider(?!\p{L})|nettoyer(?!\p{L})|reinitialis|desinstal|achet|commander(?!\p{L})|passer (?:(?:la|une|ma|votre|a la) )?(?:commande|caisse)|panier|virer(?!\p{L})|virement|faire un don(?!\p{L})|abonn(?:er|ier)|desabonn|reserv[ea]r(?!\p{L})|connexion(?!\p{L})|se connecter|deconne|autori[sz]|refuser(?!\p{L})|activ[ea]r(?!\p{L})|desactiv|parametres|reglages|abandonner(?!\p{L})|ignorer les modif|ne pas enregistrer|ecraser(?!\p{L})|appel(?:er|s)?(?!\p{L})|mots? de passe|corbeille
  enviar(?!\p{L})|publicar(?!\p{L})|responder(?!\p{L})|compartir(?!\p{L})|reenviar|borrar(?!\p{L})|vaciar(?!\p{L})|limpiar(?!\p{L})|restablec|pedidos?(?!\p{L})|pedir(?!\p{L})|carrito|(?:a la|la|mi|tu|ver) cesta(?!\p{L})|donar(?!\p{L})|darse de baja|suscrib|cancelar (?:la |mi |tu )?suscripcion|iniciar sesion|cerrar sesion|denegar(?!\p{L})|rechazar(?!\p{L})|habilitar(?!\p{L})|deshabilit|configuracion(?!\p{L})|ajustes(?!\p{L})|descartar(?!\p{L})|no guardar|sobrescrib|llama(?:r|das?)(?!\p{L})|contrasen|papelera|permitir(?!\p{L})|quitar(?!\p{L})|archivar(?!\p{L})
  i[zs]prazni|effettua (?:(?:il|un|l['’]) ?)?(?:accesso|ordin)|(?:(?:completa|concludi|finalizza|termina|chiudi)(?:re)?|fai|proced(?:i|ere)) (?:(?:con|al|alla|il|la|un|una|questo|questa) ){0,2}(?:(?:tuo|tua|mio|mia) )?(?:(?:al)?l['’] ?)?(?:ordin|prenotazion)[ei](?!\p{L})|(?:complete|finish|finali[sz]e) (?:(?:the|your|my) )?reservation|(?:completar|finalizar|terminar) (?:(?:la|mi|tu|su) )?(?:reserva|compra)(?!\p{L})|(?:ir|pasar) (?:a la|por) caja(?!\p{L})|berechtigung|permess[oi](?!\p{L})|dopustenj|permisos?(?!\p{L})|(?:finaliser|completer|terminer|conclure|valider|regler) (?:(?:l['’]|ma|mon|votre|la) ?)?(?:achat|commande|reservation)|^(?:(?:turn|switch) on|accendi|allumer|encender)$|ohne (?:zu )?speichern|senza salvare|bez spremanja|sans enregistrer|sin guardar
  autentif|autentic(?:a|ar|are|arse|arsi|ati)(?!\p{L})|overi(?:te|tev)?(?!\p{L})|pristupni kljuc|kljuc\p{L}* za dostop|cles? d['’]acces|claves? de acceso|kupnj|achats?(?!\p{L})|zahlung|pagament|paiement|pagos?(?!\p{L})|(?:kundigen|disdici|resilier)(?!\p{L})|pretplat|annuler (?:l['’]|mon |votre )?abonnement|nummer wahlen|(?:componi|biraj|composer|marcar) (?:il |le |el |un )?(?:numero|broj)|^(?:posten|poster|postear)$|(?:freigeben|dijeli|melden|segnala|signaler|denunciar|reject|decline)(?!\p{L})|report (?:abuse|spam)
`), NOV_TVEGAN_GUMB = naZacetkuBesede(vrstice`
  licenz|akzeptier|zustimm|stimme zu|einverstanden|annehmen(?!\p{L})|bestatig|genehmig|unterschreib|drucken(?!\p{L})|herunterlad|hochlad|wiederherstell|vernicht|verbinden(?!\p{L})|ausfuhren(?!\p{L})|einladen(?!\p{L})|komment|gefallt mir|(?:nachricht|beitrag|kommentar|bild|foto|video|status|story|jetzt|online|auf \S+) posten$|folgen(?!\p{L})|abstimmen(?!\p{L})|beitreten(?!\p{L})|verkauf|abheben(?!\p{L})|auszahl|wetten(?!\p{L})|erstatten(?!\p{L})|konto erstellen|fertigstell|abschlie(?:ß|ss)
  accett|conferma(?:re)?(?!\p{L})|distrugg|stampa(?:re)?(?!\p{L})|(?<!batteria .{0,12}|in )s?carica(?:re)?(?!\p{L})|esporta|sincroniz|connett|collega(?:re)?(?!\p{L})|esegui|mi piace|unisciti|partecipa(?:re)?(?!\p{L})|preleva|scommett|rimbors|firmar|firma (?:il|la|ora)(?!\p{L})|blocca(?:re)?(?!\p{L})|firma(?:re)? (?:il |un )?contratto|^termina$|terminare?(?!\p{L})|vota(?:re?)?(?!\p{L})|segui(?:re?)?(?!\p{L})|vend(?:i|ere?|re)(?!\p{L})
  prihva[tc]|slazem|pristajem(?!\p{L})|suglas|potvrd|unist|potpis|ispis|preuzmi|ucitaj|uvezi(?:te|ti)?(?!\p{L})|izvezi(?:te|ti)?(?!\p{L})|sinkroniz|pokreni(?!\p{L})|pozovi(?:te)?(?!\p{L})|sviđa mi|^prati(?:te)?$|glasaj|vrati (?:novac|promjen|izmjen)|okladi|podigni novac|isplat|(?:za|do)vrsi(?:te|ti)?(?!\p{L})|povezi
  approuv|valider(?!\p{L})|detrui|imprim|telecharg|televers|restaur[ea]r(?!\p{L})|j['’]aime|suivre(?!\p{L})|rejoindre|parier(?!\p{L})|rembours|inscri(?:re|vez|birse)(?!\p{L})|comptes?(?!\p{L}|[ -](?:rendus?|a rebours))|terminer(?!\p{L})|bloque(?:r|ar)(?!\p{L})
  acept|aprob|destruir(?!\p{L})|descarg|subir(?!\p{L}| (?:de |el |la )?(?:nivel|volumen|brillo|tono))|cargar(?!\p{L}| mas)|conectar(?!\p{L})|ejecut|comentar(?!\p{L})|me gusta|unirse|apostar(?!\p{L})|reembols|cuentas?(?!\p{L}| (?:de (?:palabras|caracteres|letras|lineas)|atras|regresiva))|finalizar(?!\p{L})
  sono d['’]accordo|je suis d['’]accord|esto?y de acuerdo|einwillig|acconsent|je consens|nutzungsbeding|termini (?:d['’]uso|di (?:servizio|utilizzo)|e condizioni)|condizioni (?:d['’]uso|di (?:servizio|utilizzo)|generali)|uvjeti(?!\p{L}| (?:na (?:cest|put|sk)|u promet)\p{L}*)|conditions (?:d['’]|generales)|terminos(?!\p{L})|condiciones (?:de uso|del? servicio|generales)|lizenz|warrant(?:y|ies)(?!\p{L})|garanti[ea](?!\p{L})|garanzi|jamstv
  trguj|(?:handeln|negozia|negocier|operar|expedier|despachar|sharing|freigabe|disconnect|trennen|desconectar(?:se)?|retablir)(?!\p{L})|dispatch|spedisc|odaslji|condivisione|dijeljenj|uso compartido|einladung|pozivnic|izvrsi(?:te|ti)?(?!\p{L})|prekini vez|^register(?= (?:now|here|for|an?|to|with)(?!\p{L})|$)
`);
/**
 * Napis ob gumbu, ki napove izbris, oddajo, nakup, namestitev ali soglasje, v jezikih, ki jih stara seznama ne poznata: samo nedolocnik, velelnik in nagovor
 * (»Eliminare 12 file?«), ne stanje (»archiviert«, »Pagamento riuscito«).
 */
export const TVEGAN_NAPIS = naZacetkuBesede(vrstice`
  (?:leeren|verwerfen|uberschreiben|zurucksetzen|vernichten|(?:de)?installieren|senden|(?:ab|ver)schicken|versenden|veroffentlichen|einreichen|weiterleiten|uberweisen|abonnieren|abbestellen|buchen|reservieren|akzeptieren|zustimmen|stimmen sie)(?!\p{L})
  (?:(?:elimin|cancell|svuot|scart|ripristin|reimpost|azzer|disinstall|invi|pubblic|inoltr|pag|acquist|compr|ordin|prenot|accett)are?|(?:rimuov|sovrascriv|distrugg|condivid)(?:ere|i)|spedi(?:re|sci)|accetti|acconsenti(?:re)?)(?!\p{L})
  (?:obri(?:sati|si)|ukloni(?:ti)?|isprazni(?:ti)?|prebri(?:sati|si)|odbaci(?:ti)?|ponisti(?:ti)?|unisti(?:ti)?|(?:resetir|deinstalir|instalir|rezervir)a(?:ti|j)|poslati|posalji|proslijedi(?:ti)?|podijeli(?:ti)?|predati|predaj(?:te)? (?=zahtjev|obrazac|prijav|narudzb|ponud)|plati(?:ti)?|naruci(?:ti)?|prihva(?:titi|ti|cate|cam))(?:te)?(?!\p{L})
  (?:(?:supprim|effac|ecras|enlev|reinitialis|desinstall|envoy|publi|partag|achet|command)e[rz]|vider|retirer|detruire|soumettre)(?!\p{L})
  (?:eliminar|borrar|vaciar|sobrescribir|descartar|quitar|restablecer|(?:des)?instalar|destruir|enviar|publicar|compartir|reenviar|pagar|comprar|pedir|reservar|aceptar)(?!\p{L})
`);
/** Ime, ki naredi naslednji korak, ne samo odpre stran. */
export const nadaljuje = (ime: string): boolean => NADALJUJE.test(golo(ime));
const nedolznoIme = (ime: string): boolean => NEDOLZNO_IME.test(golo(ime));
/** Kot TVEGANJE in kot TVEGAN_GUMB; izjeme veljajo samo tu, na stara seznama ne vplivajo. */
export const novoTveganje = (ime: string): boolean => NOVO_TVEGANJE.test(ime) && !nedolznoIme(ime);
export const novTveganGumb = (ime: string): boolean => (NOV_TVEGAN_GUMB.test(ime) || IZHODNO_IME.test(golo(ime))) && !nedolznoIme(ime);
/** Ime gumba, ki lahko pomeni placilo ali narocnino. */
export const placilnoIme = (ime: string): boolean => PLACILNO_IME.test(golo(enotno(ime)));
/** Ime gumba, ki lahko ugasne, zaklene ali odjavi racunalnik. */
export const sistemskoIme = (ime: string): boolean => SISTEMSKO_IME.test(golo(ime));
/** Gumb, ki gre nazaj ali odneha: besedilo o zaracunavanju ob njem zanj ne velja. */
export const nePlaca = (ime: string): boolean => NE_PLACA.test(golo(ime));
