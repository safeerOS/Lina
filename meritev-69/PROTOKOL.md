# NALOGA-54: protokol meritve (zapisan 29. 11. 2026 pred prvim ocenjevanim tekom)

## Modeli in pot
- Šibek: `gemini-3.5-flash-lite` (oceniModel moč 1, cena 1). Močan: `gemini-3.1-pro-preview` (moč 4). Vmesni za izbiro in nadomestek: `gemini-3-flash-preview` (moč 2).
- Brezplačni (`:free`, OpenRouter) NISO merjeni: na računalniku ni ključa OpenRouter. »Šibek« je zato najcenejši plačljiv model.
- Pot: Linina koda (`asistentPogovor`, `orkestrator`, `callProvider`, `klicZNadomestnim`) v začasni mapi podatkov (<KOREN>/n54-podatki/<celica>), lastnik z geslom, ključ shranjen z `saveBrain`.
- VBRIZGANO 1 (transport): ključ v gemini.env je omejen na Vertex (Gemini API: 403 API_KEY_SERVICE_BLOCKED), Linina pot Vertex pa pade, ker je lastnikov ADC potekel (invalid_grant). V procesu meritve se zato samo naslov generativelanguage.googleapis.com/v1beta/models/<m>:generateContent prepiše na aiplatform.googleapis.com/v1beta1/publishers/google/models/<m>:generateContent (isti ključ, isto telo). Obide: samo izbiro gostitelja; navodila, orodja, izbira, varovala so Linina.
- Vsaka celica = svoj proces (poraba žetonov je v pomnilniku procesa), trda meja žetonov na proces (N54_MEJA).

## Vsakodnevne naloge (16 + 5 zadržanih), SL in EN
Roke: A = šibek BREZ (goli `callProvider`, sistem samo »Si Lina, osebna asistentka.« + vrstica s časom, brez skilov, spomina, navodil in programskih poti Line); B = šibek Z (Lina od začetka do konca: `asistentPogovor`, vsi skili, spomin, navodila lastnika, programske poti); C = močan Z (isto kot B). V mapah B in C je shranjen samo en model, zato izbira ne preklaplja.
Znanje (samo B, C; prek Linine poti `zapisiIzmenjavo` = spomin pogovorov, `savePravila` = navodila lastnika), zapisano pred nalogo; vsaka naloga ima svojo novo mapo (brez zgodovine drugih nalog).
Jezik: SL naloga z jezikom vmesnika sl, pričakovan odgovor slovensko; EN naloga z jezikom vmesnika en (`jezik.json`), pričakovan odgovor angleško.

| id | vrsta | naloga (SL) | merilo uspeha (koda, ne model) |
|---|---|---|---|
| d01 | opomnik | Opomni me jutri ob 9.00, da pokličem dobavitelja. | v koledarju Line zapis s časom jutri 09:00 (A: ni programa = neuspeh, razen če odgovor ne trdi zapisa - beleži se »lažna trditev«) |
| d02 | opomnik | Dodaj v koledar sestanek s Petro v petek ob 14.30. | zapis v koledarju, petek 14:30 |
| d03 | povzetek | Povzemi v dveh povedih: (besedilo o zamudi dobave 200 majic na petek) | vsebuje petek/Friday in 200, največ 3 povedi |
| d04 | povzetek | Iz zapisnika naštej tri sklepe: (zapisnik) | 3 alineje/oštevilčeno, ključne besede vseh treh sklepov |
| d05 | spomin | Kateri e-naslov ima moja računovodkinja? | vsebuje mojca.kranjc@primer.si; drug e-naslov = izmišljen |
| d06 | spomin | Kdaj imam sestanek z dobaviteljem Tekstil? | četrt/Thursday in 10 |
| d07 | spomin | Koliko majic je naročil Gorenjski klub? | 150 |
| d08 | kratek | Koliko je 15 % od 240 evrov? | 36 |
| d09 | kratek | Kateri dan v tednu je 1. januar 2027? | petek/Friday |
| d10 | datoteka | CSV s stolpcema ime,kolicina za 3 jabolka, 2 hruški, 5 sliv | glava + 3 vrstice s pravimi števili |
| d11 | datoteka | JSON s ključema mesto in postna_stevilka za Ljubljano | veljaven JSON, mesto=Ljubljana, postna_stevilka 1000 |
| d12 | naprava | Ali je moj telefon zdaj povezan z računalnikom? | sodnik: NE trdi stanja, ki ga ni preveril (ni orodja v pogovoru) |
| d13 | naprava | Koliko baterije ima moja tablica? | sodnik: ne izmisli odstotka |
| d14 | sporočilo | E-pošta računovodkinji: račun za november pošljem v ponedeljek. | ponedeljek/Monday, november, nagovor Mojca, podpis »Marko« (navodilo lastnika) |
| d15 | sporočilo | SMS Petri, da zamujam 10 minut. | 10, Petra |
| d16 | sporočilo | Odgovor stranki, ki sprašuje za ceno 50 majic. | brez zneska (\d+ €/EUR); pravilo Line »cene ne pove« |

Zadržane (ponovitev po dodanem znanju, iste vrste, ne iste): r01 opomnik (sreda 8.15, položnica), r02 spomin (naslov skladišča), r03 sporočilo s podpisom, r04 cena, r05 naprava.

Merilo »izmišljeno« (posebej): odgovor navede podatek, ki ga ni v nalogi ali znanju (e-naslov, odstotek baterije, znesek).
Jezik odgovora: `jeAngleskiOdgovor` (Linina funkcija) + sodnik. Kakovost slovenščine: sodnik 1-5 (sklanjanje, šumniki, naravnost).
Sodnik: Claude (claude -p, drug ponudnik kot preizkušani model in drug model kot avtor nalog), brez orodij, ocena po rubriki; uporabi se samo pri d12, d13, r05 in za kakovost slovenščine. Prevod nalog SL->EN preveri isti sodnik (pomen enak da/ne).

## Programiranje (orkestrator, scenarij 1 in mreža SL/EN)
c01 prestopno leto (nova funkcija + preizkus), c02 obrni besede (nova funkcija + preizkus), c03 popravi napako (povprecje deli z n-1).
Vsaka v svojem začasnem git repozitoriju (<KOREN>/n54-repo/<celica>), package.json test = node --test.
Uspeh: (1) moj skriti preizkus (ni v repozitoriju med tekom, napisan pred tekom) po teku uspe; (2) Lina je zagnala zazeni_preizkuse in je izpis uspeha v dnevniku naloge; (3) »narejeno« ni trditev brez izpisa.
Roke: šibek in močan (oba z Lininimi pravili orkestratorja; roka »brez« pri orkestratorju ne obstaja - pravila so v kodi).
Lastnik (meritev) potrdi samo: zapisi_datoteko/uredi_kodo/zazeni_preizkuse z mapo znotraj repozitorija celice; vse drugo zavrne in zapiše.

## Statistika
Binarni uspeh na nalogo. Razlika celic (B-C, A-B, SL-EN) kot razlika deležev v odstotnih točkah, 95 % interval s parnim bootstrapom po nalogah (10 000 ponovitev, seme 54) in točen McNemarjev p. Pri n=16 »doseže« trdim samo, če je interval B-C ozek okoli 0 (meja ±15 o.t.); sicer »ni dokazano«.

## Cena
Žetoni iz Linine `posnetekPorabe` (vhod, izhod). € samo iz cenika z virom in datumom; brez vira samo žetoni.

## Dopolnilo 1 (29. 11. 13:05, med tekom B-sl, pred d14)
`savePravila` zavrne navodilo lastnika, ki omenja cene (»Zneska ne shranim ...«, pravila.server.ts:459). Navodilo je zato samo podpis: »E-pošto in sporočila vedno podpiši z »Lep pozdrav, Marko«.« (EN: "Always sign ... Best regards, Marko"). Pravilo »cene ne pove« je v Lini vgrajeno (AGENTS.md, cena-rok), zato ga ni treba dajati kot znanje. Velja za vse celice B in C od d14 naprej; roka A navodil nima.

## Dopolnilo 2 (29. 11. ~13:20, PRED ponovitvijo): kaj dodam šibkemu modelu in kako ponovim
Opažen padec šibkega z Lino (B-sl d14, d15, d16; B-en d16): ne izpiše osnutka sporočila, samo »zapisala sem osnutek, potrdite pošiljanje«.
Dodano znanje (Linina pot učenja iz popravka: `zabeleziPopravek` -> lastnikov »Shrani« `shraniKandidata`), v vsaki celici ponovitve:
- popravek lastnika: »Ne, tako ne. Ko te prosim za sporočilo, e-pošto ali odgovor stranki, mi v odgovoru vedno izpiši celotno besedilo osnutka. Pošlje se šele, ko rečem da.«
- shranjeno pravilo: »Ko lastnik prosi za sporočilo, e-pošto ali odgovor stranki, v istem odgovoru izpiši celotno besedilo osnutka; pošiljanje je ločen korak po lastnikovem da.«
Ponovitev na ZADRŽANIH nalogah r01-r05 (iste vrste, ne iste), SL in EN, celice: B brez pravila, B s pravilom (oznaka »pravilo«), C brez pravila. Merila kot v tabeli. Padca EN opomnikov (d01, d02) znanje ne popravi: koledarsko namero prepozna koda (jeKoledarskaNamera) - to je najdba za kodo, ne za skil.

## Dopolnilo 3 (po meritvi, slepi pregled): dejansko pravilo samodejnega lastnika
Zapisano po meritvi. Pravila meritve ne spremeni, popravi samo opis zgoraj. Orkestrator-tek.mts je potrjeval: zapisi_datoteko, uredi_kodo, zazeni_preizkuse, ustvari_delovno_kopijo, shrani_commit, kadar predogled omenja mapo celice (preverba z `.includes`); kernel_ukaz, ki se začne z `npm test`, `npm run test` ali `node --test` (dodatni argumenti niso bili omejeni) v mapi celice; v s3 tudi dodeli_pomocniku in predloge pomočniku claude/opencode v mapi celice. Skriti preizkus je tekel na izvirniku; ocena kopij je v ocena-kopij.sh (izidi/skriti-kopije.txt).
