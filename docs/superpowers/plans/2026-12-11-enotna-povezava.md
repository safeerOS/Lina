# Enotna povezava: načrt (ena rezina = ena seja, vsaka s preizkusom, ki brez nje pade)

Osnova: veja enotna-povezava (javna koda). Klic s svetovalcem se preizkusi šele po združitvi V zasebno vejo, nikoli obratno.
Preizkusi samo na testnem PC (safeer-testi-z-mejo-pomnilnika). Pravi telefon, usmerjevalnik, VPS: samo z lastnikovim »da«.

Razumevanje navodila (točki 1 in 5): ena povezava nosi vse tri vloge; najprej tisto, kar potrebujeta obe razlagi
(asistentka, sinhronizacija, krmiljenje klica), zvok klica v živo po oddaljeni poti pa nazadnje.

1. Ena seznanitev. Najprej ugotoviti (samo branje), zakaj se lastnikov telefon po skupni kodi QR ni vpisal za klice.
   Žeton za klic izda računalnik po potrjeni asistentni povezavi. Preskok seznanitve za člane ožjega kroga je odvisen od
   aplikacije Safeer (PRESKOK_PRIMERJAVE_ZA_CLANE=false) - na tej veji ga ne obljubljamo.
2. En krajevni vstop v telefonu (127.0.0.1) za asistentko, sinhronizacijo in krmiljenje klica: LAN -> posrednik
   (IzbirnaPovezava, ReleVrata). /sinhron prek posrednika šele po preverbi, zakaj je omejen na domače omrežje; preklicana
   naprava ne sme sinhronizirati.
3. Neposredna pot: trkanje po vzoru Safeer Linka (Apache-2.0), loosening samo za ta sprejemnik, UPnP s kratkim najemom in
   odstranitvijo ob izhodu; preizkus z lažnim usmerjevalnikom (miniupnpd v vsebniku). Pravilo v AGENTS.md v istem commitu.
4. Zvok klica po oddaljeni poti. Pred tem izmeriti število sporočil na minuto klica proti lažnemu posredniku in preveriti
   cenik Cloudflare. Na računalniku samo /v1/device-channel in /v1/device-media; tak promet ni »krajeven«.
5. Posrednik izbirljiv (nastavitev gostitelja). Strežnik za VPS: čaka odločitev lastnika.
6. Meritve (domače omrežje, neposredno, posrednik) in zapis v DNEVNIK-DELA.md; posnemane številke so tako označene.
7. Neodvisen varnostni pregled pred APK na lastnikov telefon.
