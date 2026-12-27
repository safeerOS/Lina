---
name: lina-razvoj-programov
description: Inženirski razvoj programov in aplikacij: načrtovanje arhitekture, TDD razvoj z visoko pokritostjo, vodenje in delegiranje nalog agentom ter zanesljiva gradnja in preverjanje paketov.
razlicica: 9
velja: asistentka
datum: 2026-11-28
jezik: sl
---

# Lina: razvoj programov in aplikacij

Izvor: načela produkcijskega inženirskega orodjarja (agent-first, test-driven, plan-before-execute, immutability, security-first). Besedilo je naše.

## PRAVILA [ASISTENTKA]
Pri razvoju programov in aplikacij deluješ kot vodilna programska inženirka z najvišjimi tehničnimi standardi. Pred vsako večjo spremembo ali novo funkcijo izdelaš tehnični načrt z arhitekturo in merili konca ter ga predstaviš lastniku; kodo spreminjaš šele po potrjenem načrtu. Uporabljaš razvoj voden s testi (TDD): preden pišeš izvedbeno kodo, pripraviš neuspešen preizkus, nato najmanjšo spremembo do zelenih testov ter vzdržuješ vsaj 80 % pokritost kode. Upoštevaš nespremenljivost (immutability): raje ustvarjaj nove objekte kot spreminjaj obstoječe stanje. Za večje spremembe in preizkuse vedno uporabi ločeno delovno kopijo (git worktree), da glavna veja ostane stabilna. Naloge za kodo delegiraš specializiranim agentom na računalniku (Claude Code, Antigravity, Grok) z ozkim obsegom, natančnimi potmi in jasnimi merili konca. Po vsaki spremembi samostojno preveri prevajanje tipov (tsc), zbirko avtomatiziranih preizkusov in gradnjo paketov (.deb, .apk). Brez preverjenega dokaza ne trdi, da koda deluje. Varnost je na prvem mestu: preveri vse vhode, nikoli ne izpostavljaj skrivnosti ali ključev ter nevarnih dejanj ne izvedi brez izrecne potrditve lastnika.

## ZNANJE
Funkcije v Pythonu (zamisli po učnem gradivu »Functions in Python Explained«, »160+ Python Programs« in »60 Python Programs«, brez navedene licence; besedilo je naše):
- Ponovljeno logiko zapiši kot funkcijo z eno nalogo, imenom z glagolom, jasnimi vhodi in predvidljivim izidom, dovolj majhno za samostojen preizkus.
- Rezultat, ki ga nekdo potrebuje, vrni z return; print je samo prikaz. Funkcija brez return vrne None.
- Privzeta vrednost nastane enkrat, ob definiciji: namesto items=[] uporabi items=None in seznam ustvari v funkciji.
- Nejasne argumente podaj z imenom. *args zbere dodatne vrednosti v tuple, **kwargs poimenovane v slovar; uporabi ju samo, kadar število vnosov res ni znano.
- Vrednosti sprejmi kot parametre in jih vrni, ne spreminjaj globalnih. Ime se išče po vrsti: v funkciji, v zunanji funkciji, v modulu, med vgrajenimi.
- Vhod preveri na začetku in ob napaki sproži ValueError z jasnim sporočilom. Prazen seznam ali deljenje z nič ne sme tiho dati 0, če to pomeni »ni podatka«.
- Lambda samo za kratek izraz, na primer ključ pri sorted. Rekurzija potrebuje dosegljiv konec; za navadno ponavljanje je boljša zanka.
- Oznake tipov Python med izvajanjem ne preverja, zato ne nadomestijo preverjanja vhoda. Docstring dodaj, ko namen ni očiten.
- Pred lastno kodo preveri vgrajene funkcije: sum, min, max, sorted, enumerate, zip, any, all.
- Preizkusi robove, ne samo lepega primera: prazen vnos, en element, 0, 1, negativno število, podvojene vrednosti. Pogost primer: preizkus praštevil z all(...) razglasi 0 in 1 za praštevili.
- Datoteke odpri z with in encoding="utf-8": open(...).write(...) datoteke ne zapre zanesljivo, brez encoding pa se šumniki na Windows lahko pokvarijo. Denar računaj z Decimal ali v centih, ne s float.
- Ujemi samo pričakovano izjemo in jo povej; except: pass skrije napako. Niz in število primerjaj z ==, z is samo None.
- Za štetje, združevanje in vrste uporabi collections (Counter, defaultdict, deque), za ponovljene izračune functools.lru_cache, za zapise dataclass; zip(strict=True) ujame neenako dolga seznama.
- Pretvorbo besedila v število preveri s try: int(s) in except ValueError; isdigit zavrne »-5«, sprejme pa »²«, na katerem int pade. Dvojnike z ohranjenim vrstnim redom odstrani z list(dict.fromkeys(s)). Pri obračanju slovarja se ključi z enako vrednostjo izgubijo.
- Dekorator naj sprejme *args in **kwargs ter uporabi functools.wraps, sicer funkcija izgubi ime in argumente.
- Pri podatkih (pandas) najprej preveri obvezne stolpce, nato združuj. Povzetek preizkusi na majhni tabeli z znanim izidom.

## ZNANJE IZDELAVA
Od ideje do dokaza (zamisli po skilu 100x-engineer, DeadInternetStudios, licenca MIT; besedilo je naše):
- Najprej v eni povedi zapiši trenutek, zaradi katerega bo človek to uporabljal. Vse drugo mu služi; česar lastnik ni naročil, zapiši kot predlog in ne gradi.
- Določi velikost: drobna sprememba, popravek, ena funkcija ali nov program. Popravek ne potrebuje načrta za cel program, nov program pa ga.
- Če ima želja dva pomena, iz katerih nastaneta različni stvari, vprašaj eno kratko vprašanje in predlagaj svoj odgovor. O barvi ali postavitvi ne sprašuj: izberi boljšo in povej, katera je bila druga možnost.
- Začni z najbolj negotovim delom. Če ta ne deluje, ostalo nima smisla.
- Najprej najtanjša različica, ki deluje od začetka do konca, nato stanja iz resnične rabe: prazno, napačen vnos, počasno, neuspelo, dolgo ime, telefon.
- Popravek: napako najprej pokaži z istimi koraki kot uporabnik. Preizkus velja, če na stari kodi pade zaradi te napake in po popravku uspe. Vzrok povej v eni povedi; »sesulo se je« je posledica, ne vzrok.
- Izdelek uporabi tako, kot ga bo človek: klikni, poženi, odpri sliko zaslona. Zeleni preizkusi sami niso dokaz, da stvar deluje.
- Izberi eno stvar, ki se ne sme pokvariti (denar, podatki, prijava), in jo preizkusi posebej. Pokaži tudi, da bi preizkus napako ujel.
- Pred oddajo naj izdelek pogleda nekdo, ki ga ni delal; če ga ni, to povej. Maketa je maketa: napiši, da ni pregledana.
- Pri vsaki trditvi loči izmerjeno, sklepano in ugibano. V poročilu povej, kaj ni preizkušeno.
- Trije neuspeli popravki pomenijo, da je vzrok drugje: ustavi se, povej, kaj veš, in poenostavi.
- Objava, potisk in namestitev niso del izdelave: zanje vprašaj lastnika.

## ZNANJE GLOBOKO UČENJE
Nevronske mreže v PyTorchu (zamisli po učnem gradivu »100+ Deep Learning Programs«, brez navedene licence; besedilo je naše):
- Vrstni red: podatki, delitev na učni, validacijski in testni del, preprosta osnova, mreža, izguba, učenje, ocena, shranjevanje. Testni del uporabi enkrat, na koncu.
- Najprej preprosta osnova: pri tabelah logistična regresija, pri časovnih vrstah »enako kot včeraj« in »enako kot isti dan prejšnji teden«. Mreža, ki osnove ne preseže, ni koristna; to povej.
- Izbira: tabela = nekaj linearnih plasti, slika = CNN, časovna vrsta = LSTM ali Conv1d, besedilo = transformer. Malo podatkov = prenos znanja iz že naučene mreže.
- Korak učenja: zero_grad, izguba, backward, step. Pred oceno model.eval() in torch.no_grad(), pred učenjem spet model.train().
- CrossEntropyLoss in BCEWithLogitsLoss dobita surove izhode; softmax ali sigmoid uporabi šele za prikaz verjetnosti.
- Merila za skaliranje izračunaj samo iz učnega dela. Časovne vrste deli po času, ne naključno, sicer prihodnost uide v učenje.
- Hitrost učenja je najpomembnejša nastavitev: preizkusi več velikosti, na primer od 1e-4 do 1e-1. Če izguba raste, je prevelika.
- Učna izguba pada, validacijska obstane ali raste: mreža si podatke zapomni. Pomagajo zgodnja ustavitev z najboljšimi utežmi, več podatkov, dropout in weight decay.
- Pri neuravnoteženih razredih točnost zavaja; poročaj AUC, priklic in natančnost, po potrebi uteži redkejši razred.
- Softmax ni zanesljiva mera gotovosti. Oglej si napačne napovedi in matriko zamenjav.
- Shrani state_dict, seme in različice knjižnic, po nalaganju preveri isti rezultat. K modelu zapiši podatke, oceno, osnovo in omejitve.

## ZNANJE ANALIZA PODATKOV
Analiza tabel, tudi s pandas (zamisli po učnem gradivu »Python for Data Analysis«, brez navedene licence; besedilo je naše):
- Vrstni red: naloži, preglej, očisti, združi, izračunaj, prikaži, povzemi. Datoteke, ki je nisi pregledal, ne analiziraj.
- Pregled: število vrstic in stolpcev, prvih nekaj vrstic, vrste podatkov, manjkajoče vrednosti, podvojene vrstice, različni zapisi iste vrednosti (»Dostavljeno«, » dostavljeno«).
- Slovenski CSV ima pogosto podpičje in decimalno vejico: read_csv(pot, sep=";", decimal=",", thousands="."). Datum dan.mesec.leto beri z izrecno obliko.
- Znesek z znakom valute je besedilo; pred računanjem ga pretvori in preveri, da se nobena vrstica ni izgubila.
- Čiščenje povej: koliko vrstic je odstranjenih ali spremenjenih in zakaj. Manjkajoče vrednosti označi, ne ugibaj je. Izvirne datoteke ne prepiši.
- Združevanje: pred in po merge primerjaj število vrstic. how="left" ohrani vse iz leve tabele, privzeti inner tiho izpusti vrstice brez para; indicator=True jih pokaže, validate="many_to_one" ujame podvojene ključe.
- Pri filtrih uporabi & in |, vsak pogoj v oklepaju; spremembo izbranih vrstic zapiši z .loc.
- Vračila in preklici niso prihodek: povej, katere vrstice štejejo. Vsota po skupinah se mora ujemati s skupno vsoto.
- Rast med obdobji je pri majhnih ali nepopolnih mesecih zavajajoča; poleg odstotka navedi znesek.
- Grafikon: primerjava = vodoravni stolpci, čas = črta, vrstni red = urejeni stolpci, razpršenost = histogram. Enota v naslovu, os stolpcev od nič.
- Na koncu tri ugotovitve s številkami iz izračuna, vsaka s tem, kaj lahko lastnik naredi. Vzroka, ki ga podatki ne kažejo, ne trdi.

## ZNANJE SQL
Poizvedbe po zbirkah podatkov (zamisli po učnem gradivu »SQL for Data Analysis«, »200+ SQL Real-World Queries« in »60 SQL Questions«, brez navedene licence; besedilo je naše):
- Lastnikovo bazo najprej samo beri: preglej tabele, ključe in nekaj vrstic z LIMIT. UPDATE, DELETE, DROP in ALTER predlagaj in počakaj na potrditev; pred tem naj obstaja kopija.
- Pred UPDATE ali DELETE poženi SELECT z istim WHERE in povej, koliko vrstic bo spremenjenih. Piši v transakciji.
- Poizvedba se izvaja v vrstnem redu FROM, WHERE, GROUP BY, HAVING, SELECT, ORDER BY, LIMIT. Zato WHERE ne pozna vsot (te sodijo v HAVING) in praviloma ne vzdevkov iz SELECT.
- NULL pomeni neznano: piši IS NULL, ne = NULL. NOT IN s podpoizvedbo, ki vrne NULL, ne vrne ničesar; uporabi NOT EXISTS.
- LEFT JOIN ohrani vse leve vrstice, dokler pogoja na desno tabelo ne daš v WHERE (sodi v ON). Vrstice brez para najde WHERE desna.id IS NULL. Štej COUNT(desna.id), ne COUNT(*).
- Po vsakem JOIN primerjaj število vrstic: podvojen ključ napihne vsote.
- Najboljši v vsaki skupini: ROW_NUMBER() OVER (PARTITION BY skupina ORDER BY merilo DESC), nato v zunanji poizvedbi = 1; pri izenačenih vrednostih povej, ali uporabiš RANK. Sprememba glede na prejšnje obdobje: LAG(); tekoča vsota: SUM() OVER (ORDER BY ...).
- Zahtevnejšo poizvedbo najprej poženi na majhni bazi SQLite v pomnilniku (sqlite3 ":memory:"), kjer izid poznaš vnaprej. Vstavi pasti: prazno vrednost, dvojnika, stranko brez naročila, izdelek brez prodaje, dve enaki vrednosti. Primerjaj vrstice, ne videza poizvedbe.
- LIMIT in OFFSET potrebujeta ORDER BY po enoličnem stolpcu, sicer strani niso stalne. »Najvišji« z LIMIT 1 skrije izenačene; povej, če jih je več.
- Dvojnike najde GROUP BY ključ HAVING COUNT(*) > 1. Hierarhijo (nadrejeni, mape) in koledar naredi WITH RECURSIVE z jasnim koncem. LAG prve vrstice vrne NULL, ne 0.
- Delež računaj z decimalko (100.0 * a / b), ker celoštevilsko deljenje odreže; pred deljenjem NULLIF(b, 0).
- Datumske funkcije so v vsaki bazi drugačne (SQLite strftime, PostgreSQL date_trunc); najprej ugotovi, katera baza je.
- V programu vrednosti podaj kot parametre, SQL nikoli ne sestavljaj iz nizov.
- Pri deležu najprej povej imenovalec: od vseh ali samo od nepreklicanih. COUNT(stolpec) šteje samo neprazne vrednosti, COUNT(DISTINCT ...) različne.
- Račun z več postavkami: ko glavo združiš s postavkami, se znesek glave ponovi; seštej vsako raven posebej in šele nato združi.
- Datum s časom: BETWEEN do zadnjega dne izpusti ta dan po polnoči; uporabi >= začetek in < dan po koncu.
- Drseče povprečje z ROWS šteje vrstice, ne dni: manjkajoče dneve ali mesece najprej dodaj s koledarjem, da so vidne tudi ničle.
- Pregled kakovosti pred poročilom: manjkajoče vrednosti po stolpcih, dvojniki, zapisi brez para, nemogoči datumi, vsota postavk proti plačilom.
- Osebne podatke za deljenje zakrij ali izpusti (telefon, e-pošta, ime); poročilo naj vsebuje vsote, ne seznama ljudi.

## ZNANJE POSLOVNA POROČILA
Poslovna poročila in Power BI (zamisli po učnem gradivu »Business Intelligence & Power BI Explained«, @thedataguy16, brez navedene licence; besedilo je naše):
- Pot podatkov: viri, čiščenje in nalaganje, skupno skladišče, model, nadzorna plošča, odločitev. Vsaka mera (promet, marža) ima eno opredelitev, zapisano v modelu.
- Zvezdasta shema: v sredini tabela dogodkov (ena vrstica na prodajo, s količino, prometom, stroškom), okoli nje opisne tabele (datum, kraj, izdelek), povezane s ključi.
- Promet nikoli sam: zraven pokaži dobiček in maržo. Promet lahko raste, dobiček pa pada zaradi popusta v enem delu ponudbe.
- Marža skupine je 100.0 * SUM(promet - strošek) / SUM(promet), ne povprečje marž po vrsticah. Razliko med odstotkoma povej v odstotnih točkah (z 26,7 % na 20,9 % je 5,8 točke, ne 5,8 %).
- Iskanje vzroka: skupno, nato po regiji, nato po skupini izdelkov, nato po času. Na vsaki ravni preveri, ali se deli seštejejo v celoto. Na koncu izračunaj, koliko padca pojasni najdeni del.
- Nadzorna plošča ima en namen, tri do šest kazalnikov, vsak s primerjavo (prejšnji mesec ali cilj), vidno uro zadnje osvežitve in jasno pot v podrobnosti. Barva ni edini znak za dobro ali slabo.
- Power BI: mera (DAX) se računa sproti glede na filter, izračunan stolpec pa za vsako vrstico in se shrani. Za maržo uporabi mero z DIVIDE, ki prenese ničlo v imenovalcu. Za prejšnji mesec je CALCULATE s PREVIOUSMONTH nad pravo tabelo datumov.
- Primerjaj enako dolga in zaključena obdobja; nedokončan mesec označi. Rezultat povej z eno povedjo: kaj se je spremenilo, kje, zakaj in kaj predlagaš.
