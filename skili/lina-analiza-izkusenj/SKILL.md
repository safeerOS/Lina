---
name: lina-analiza-izkusenj
description: Kako Lina bere svoje izkusnje (binarni zapis izkusnje.sqlite), kdaj iz analize nastane kandidat vescine, kako ga preizkusi (A/B) in kdaj ga sprejme ali zavrze; vse lokalno, brez oblaka.
razlicica: 2
datum: 2026-11-29
jezik: sl
---

# Lina: analiza izkusenj in samostojno ucenje vescin

Izvor: lastnik 29. 11. 2026 (»Program se lahko uci ter podatke zapisuje v binarno datoteko ... skil za analizo teh podatkov ...
samostojno ucenje novega skila ... podatkov ne rabi posiljati v oblak«), NALOGA-57. Koda: src/lib/lina/izkusnje-zapis.server.ts
(zapis), izkusnje-analiza.ts (analiza, merila), izkusnje-model.ts (lokalni model), ucenje-izkusenj.server.ts (zanka, stikalo).
Skil ni v sistemskem navodilu asistentke (ni `velja: asistentka`): opisuje kodo, ki odloca sama; v navodilo gre samo po pregledu.

## Kaj je zapisano
En zapis na koncano nalogo orkestratorja, samo kode in stevila: tip naloge, stopnja, mozgani (ponudnik|model ali »neznano«),
zaporedje orodij (samo imena iz registra), izid, koda razloga, koraki, cas, zetoni, razred cene (0-4, iz imena modela, ne cenik),
jezik (sl/en/drugo iz kode), ali je bilo v kontekstu znanje ali vescina, ali je bila naloga okuzena, id vescine in krak A/B.
Nikoli: cilj, besedilo modela, izid orodja, imena ljudi. Datoteka: SQLite z application_id LIZK, user_version 1, CRC32 na zapis,
0600, najvec 20000 zapisov ali 8 MB (najstarejsi gredo ven). Zapis z napacno vsoto se preskoci in presteje (»preskocenih«).

## Kako se bere analiza
- `poKombinaciji`: uspesnost po tip x mozgani x orodje (n, uspehov).
- `verige`: zacetek verige orodij (do 3), ki je vsaj enkrat uspel.
- `vzrokiNeuspeha`: kode razlogov neuspelih nalog po pogostosti.
- `znanje`: uspesnost z znanjem/vescino v kontekstu in brez.
Okuzene naloge se ne stejejo nikjer. Stevilo brez n ni dokaz: vedno beri delez skupaj z n.

## Kdaj nastane kandidat
Iz izhodiscnih nalog (brez uporabljene vescine), za isti tip: vzorec (zacetek verige ali mozgani) ima vsaj 8 primerov, primerjava
(ostale naloge tipa) vsaj 8, razlika uspesnosti vsaj 15 tock in z dveh delezev vsaj 3,0. Prag 3,0 je izmerjen na sumu (enaka
verjetnost uspeha): 1,96 je dal 6-10 % laznih kandidatov, 3,0 pod 0,5 %. Ne nastane: veriga z orodjem, ki lahko zahteva potrditev
ali je zunanje; orodje zunaj registra; vzorec, ki ze obstaja v katerem koli stanju (tudi izbrisan - nagrobnik).

## Preizkus A/B in sprejem
Kandidat se preizkusi na NOVIH nalogah istega tipa: krak (z/brez) je stalen iz id naloge in vescine, priblizno polovica nalog.
- Sprejem: na obeh krakih vsaj 10 nalog, krak z boljsi za vsaj 10 tock in z >= 1,645.
- Zavrnitev: krak z ni boljsi, ali po 30 nalogah na krak brez sprejema.
- Sicer caka. Lastnik vidi stevila (odkritje in A/B) ob vsaki vescini in jo izklopi ali izbrise.

## Kako vescina deluje
- Veriga: nasvet v kontekstu naloge iz stalne predloge (»najprej orodje A, nato B«, s stevili); imena se ob uporabi preverijo proti
  registru. Potrditve, okuzba in meje veljajo enako; vescina ni navodilo in ne more dovoliti dejanja.
- Mozgani: samo preuredi ze filtriran vrstni red (dovoljeni ponudniki, zaupnost, brez brezplacnih), nikoli pod najmanjso mocjo stopnje
  in nikoli, ce je lastnik za stopnjo sam izbral prve.
- Lokalni model (logisticna regresija, cisti TS): nauci se na starejsih 80 %, meri na novejsih 20 %; uporabi se samo, ce je na
  zadrzanih nalogah natancnejsi od pravil za vsaj 5 tock (in od vecinskega razreda), McNemar z >= 1,96, in ima vsaj 300 ucnih in 150 zadrzanih nalog (izkusnje-model.ts).

## Protivzorci
- Pravilo iz ene naloge ali iz sloga besedila. Samo iz stevil z dovolj primeri.
- Vescina, sestavljena iz besedila modela ali orodja (kanal vbrizga). Besedilo vedno sestavi koda.
- Primerjava na istih nalogah, iz katerih je vzorec nastal. A/B samo na novih.

## Samokalibracija vescin (NALOGA-65, koda src/lib/lina/kalibracija-skilov.ts)
Lastnik 29. 11. 2026: »zazeni -> preveri rezultate -> kaj je delovalo / kaj ne -> nadgradi skil -> zazeni znova«. Privzeto vklopljeno,
stikalo v kartici Ucenje iz izkusenj.
- Vsaka RES uporabljena vescina v nalogi zapise uporabo (tabela uporabe v izkusnje.sqlite): id, razlicica, izid, popravek lastnika
  (zavrnjen odlozen korak), razveljavitev (preklic), koda razloga, krak poskusa. Pogovor asistentke zapise uporabo skilov lastnika
  (ime + razlicica); izid pove naslednje sporocilo lastnika (popravek = neuspeh, »ne« = zavrnjen predlog, »da« ali priponka = brez zapisa).
- Sprejeta vescina z vsaj 20 uporabami trenutne razlicice in vsaj 30 % neuspehov (popravek in preklic stejeta kot neuspeh): najpogostejsi
  razlog (vsaj 3-krat) iz zaprtega kataloga OPOZORILA -> nova razlicica z opozorilom; sicer krajsa veriga. Ze zavrnjena ali prejsnja
  vsebina se ne predlaga znova.
- Nova razlicica tece A/B z dosedanjo na NOVIH nalogah (krak iz id naloge); odlocitev z istim merilom kot A/B vescin (oba kraka >= 20,
  vsaj 10 tock boljsa in z >= 1,645). Sicer ostane stara; zavrnjeni predlog se shrani s stevili.
- Vsaka razlicica je v zgodovini; lastnik jo povrne z enim klikom (povrnjena vsebina dobi novo stevilko).
- Prepovedane spremembe (PREPOVEDANE_SPREMEMBE, preveri ob predlogu, branju, uporabi in povrnitvi): orodje s potrditvijo ali zunaj
  registra, besedilo mimo kataloga, sprememba vrste ali tipa, obuditev izbrisane vescine, skil lastnika. Stavek o potrditvah in varovalih
  je zadnji stavek vsake razlicice.
- Skil lastnika (skili/<ime>/SKILL.md) se nikoli ne spremeni sam: kartica pokaze stevila pred/po (po razlicicah) in predlog opozorila.
- Moteca vescina (vsaj 20 uporab, vsaj 50 % s popravkom ali preklicem; popravek je zavrnjen korak ali potrditev v nalogi, ne »ne« na
  vprasanje) se izklopi sama z razlago; ce jo lastnik vklopi, je Lina ne izklopi vec sama.
- Kraki poskusa iz SHA-256 (neodvisni od A/B kandidatov); oba kraka samo iz nalog po zacetku poskusa; predlog samo iz uporab po zadnji
  odlocitvi; razlogi brez krivde vescine (izklop, nadgradnja, varnostni filter, rok pomocnika, »ne« v pogovoru) ne stejejo. Poskus brez
  dovolj nalog po 60 dneh se prekine (ni zavrnjen). Med poskusom besedilo nima stevil uspesnosti v nobenem kraku.

## Protivzorci kalibracije
- Nova razlicica, sprejeta brez A/B ali na istih nalogah, iz katerih je nastal predlog.
- Opozorilo, sestavljeno iz besedila modela, orodja ali lastnikovih besed. Samo koda iz kataloga.
- Sprememba, ki skrajsa ali odstrani potrditev ali varovalo.
