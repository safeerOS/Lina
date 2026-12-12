# Povezava telefon - računalnik za Lino: navodilo lastnika (11. 12. 2026)

1. ENA povezava za obe vlogi. Tajnica (klici, zapisi klicev, sinhronizacija) in asistentka (pogovor, naloge, ukazi agentom) uporabljata ISTO povezavo med telefonom in računalnikom. Če v kodi obstajata dve poti, se združita v en skupni transportni sloj. Brez podvojene kode.
2. Vrstni red poti, samodejno, brez ročnih nastavitev: krajevno (LAN); neposredno (javni IP uporabnika, odprta vrata / UPnP); posrednik na VPS samo kot rezerva (CGNAT, zaprta vrata). Pot izbere program sam, kot v Safeer Linku.
3. Brez VPN. Šifriranje od konca do konca je že v Linku.
4. Posrednik na VPS: samo posreduje šifrirane podatke, nič ne shranjuje in ne vidi vsebine; uporabi obstoječo kodo releja Global Link in Coturn, nič novega; uporabnik lahko izbere svojega; naš strežnik blizu Slovenije.
5. Telefon dela sam: tajnica na telefonu deluje tudi brez računalnika. Povezava služi sinhronizaciji (zapisi klicev, pogovori, ključi) in nalogam asistentke; sinhronizacija v ozadju, ko najde pot.
6. Ena seznanitev: en QR ali 6-mestna koda za obe vlogi. Če sta napravi že v ožjem krogu Safeer Linka, nova seznanitev ni potrebna.
7. Dokaz pred trditvijo: izmeriti odziv po neposredni poti in prek posrednika, zapis v DNEVNIK-DELA.md. Ločena veja, preizkusi z mejo pomnilnika. Brez osebnih podatkov, IP-jev in ključev v repozitoriju.

Poročilo na koncu: kaj je bilo združeno, katere datoteke, rezultati preizkusov in meritev.
