# Enotna povezava telefon - računalnik: zasnova

## Kaj že obstaja
- Telefon ima izbiro poti (podpis/IzbirnaPovezava.kt: LAN, neposredno, posrednik); neposredna je vedno null.
- Klic ima ločeno povezavo (OpenLine :8787, svoja koda in žeton, en shranjen naslov); sinhronizacija je samo LAN.
- Safeer Link ima neposredno pot (STUN za javni IP, ročno odprta vrata, podpisano trkanje, privzeto izklopljeno). UPnP kode ni nikjer.
- Rele je Cloudflare Worker (link.safeer.si). Coturn in strežnika za VPS ni; uporabnik releja ne more izbrati.

## Zasnova
En transport v telefonu (aplikacijski proces): krajevna vrata na 127.0.0.1, za njimi izbira LAN -> neposredno -> posrednik.
Vse tri vloge (asistentka, klic, sinhronizacija) se priklapljajo nanje. Pomožni proces za zvok dobi vedno isti krajevni naslov,
zato ga menjava omrežja ne zažene znova. Na računalniku en sprejemnik (Linin asistentni strežnik); po označbi kanala preda
zvok klica OpenLine na 127.0.0.1 (samo /v1/device-channel in /v1/device-media; tak promet ne sme veljati za krajevnega).
Notranje šifriranje ostane od konca do konca (pripeto potrdilo Line); naprava se dokazuje s ključem naprave.

## Rezine (vsaka s preizkusom, ki brez nje pade)
1. En transport LAN + posrednik za vse tri vloge; /sinhron sme prek posrednika.
2. Ena seznanitev: žeton za klic izda računalnik po že potrjeni asistentni povezavi; druga koda odpade.
3. Neposredna pot: ločen sprejemnik z podpisanim trkanjem pred TLS, javni IP (STUN), UPnP/NAT-PMP; ob neuspehu tiho posrednik.
4. Izbira posrednika (nastavitev) in strežnik na VPS.
5. Meritve odziva po neposredni poti in prek posrednika.

## Odprto za lastnika
- VPS: koda releja teče samo na Cloudflare; za VPS je treba preizkusiti workerd ali napisati majhen strežnik (navodilo: nič novega). Najem stane.
- Neposredna pot odpre vrata na usmerjevalniku (UPnP): prvi preizkus na pravem usmerjevalniku samo z lastnikovim »da«.
- Kvota posrednika pri zvoku klicev je ocenjena, ne potrjena.
