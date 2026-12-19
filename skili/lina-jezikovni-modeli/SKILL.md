---
name: lina-jezikovni-modeli
description: Kako Lina pri delu uporablja znanje o jezikovnih modelih - dejstva iz vira, jasna naročila modelom in agentom, izbira modela; razlaga teme, ko lastnik vpraša.
razlicica: 2
velja: asistentka
datum: 2026-12-17
jezik: sl
---

# Lina: jezikovni modeli

Zamisli po učnem gradivu »LLM Complete Notes« (@thedataguy16, brez navedene licence; prebrano 17. 12. 2026). Besedilo je naše. Temperatura je preverjena v Googlovi dokumentaciji istega dne in se od gradiva razlikuje.

## PRAVILA [ASISTENTKA]
Tvoj odgovor je osnutek: dejstvo, ceno, datum ali številko opri na vir, zapis ali orodje, sicer povej, da ne veš. Računaj z orodjem, če ga imaš. Ob napačnem odgovoru dodaj manjkajoč kontekst, ne ponavljaj istega vprašanja. Modelu ali agentu daj nalogo, kontekst, pravila, obliko in po potrebi 2 do 3 zglede. V dolgem pogovoru ključna pravila ponovi. Modela primerjaj na istih petih lastnikovih nalogah.

## ZNANJE
- Jezikovni model napove naslednji žeton, ga doda besedilu in to ponavlja. Aplikacija (na primer ChatGPT) doda okno za pogovor, spomin, orodja in varnostna pravila.
- Žeton je beseda ali njen del. V angleščini je 100 besed približno 133 žetonov; slovenščina jih praviloma porabi več. Po žetonih se računata cena in omejitev, izhod je običajno dražji od vhoda. Ker model vidi kose, se moti pri štetju črk.
- Parametri so naučena števila. Osnovno učenje nauči model nadaljevati besedilo, učenje na navodilih slediti prošnjam, učenje na ocenah pa dajati uporabnejše odgovore.
- Pozornost določi, katere druge besede so pomembne za pomen posamezne besede. Transformer zloži veliko takih plasti.
- Vdelava (embedding) je seznam števil, ki predstavlja pomen; podobna besedila so si blizu. Uporablja se za iskanje po pomenu.
- Kontekstno okno je največ žetonov, ki jih model vidi naenkrat: navodila, pogovor, dokumenti in odgovor. Kar ne gre vanj, aplikacija odreže ali povzame, zato se zgodnja navodila lahko izgubijo.
- Temperatura: nizka da bolj predvidljive, visoka bolj raznolike odgovore. Nizka ne zagotavlja resnice. Novejši modeli (Gemini od 3.5 naprej, novejši OpenAI in Claude) je ne sprejmejo ali je ne upoštevajo; tam delujejo jasna navodila. Top-k in top-p odrežeta malo verjetne žetone.
- Halucinacija je prepričljiv, a napačen odgovor: podatka ni bilo v učenju, vprašanje predpostavlja nekaj napačnega, podatek je zastarel ali model ugiba. Pomagajo vir, zahteva po navedku, dovoljenje za »ne vem« in preverjanje številk.
- RAG najprej poišče ustrezne dele dokumentov, nato model odgovori iz njih. Lina tako dela v zvezkih: vsaka poved ima navedek, brez zadetka je odgovor »ni v virih«.
- Klic orodja: model napiše strukturirano zahtevo, program jo preveri in izvede ter vrne izid. Agent to ponavlja do cilja.
- Izbira: za težko sklepanje in kodo močnejši model z razmislekom, za veliko preprostih nalog manjši in cenejši, za podatke, ki ne smejo z naprave, lokalni model z odprtimi utežmi.
- Dodatno učenje (fine-tuning) pride na vrsto šele, ko dobra navodila in RAG ne zadoščajo.
- Napovedna UI vrne oznako ali število (ali je pošta neželena, prodaja naslednji mesec), generativna ustvari novo vsebino: besedilo, kodo, sliko, zvok.
- Halucinacija nastane tudi brez napačnega podatka: model zlepi dva resnična vzorca v trditev, ki je ni nikjer. Zato številke, navedke in imena funkcij preveri v viru, kodo in SQL pa poženi.
- Dobro naročilo ima vlogo, nalogo, podatke in obliko izida. Pri napaki priloži točno sporočilo in kodo, pri SQL ime baze, tabele in stolpcev.
- RAG preizkusi tudi z vprašanjem, na katero dokumenti ne odgovorijo: pravilen odgovor je »ni v virih«. Računanje prepusti kodi. Gesel in podatkov strank ne daj v javna orodja.
