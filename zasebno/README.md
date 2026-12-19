# Zasebna koda Line (šifrirana)

`zasebna-veja-9ed08429-916792b2.diff.gpg` je en sam diff (`git diff --binary`) med javnim commitom `9ed08429` in vrhom zasebne veje
(svetovalec-vodja, peskovnik svetovalcev, lokalni glas, zasebna tajnica, svetovalci kot možgani pogovora; vrh 916792b2, 17. 12. 2026). Šifriran je simetrično (GnuPG, AES-256). Geslo hrani lastnik
zunaj repozitorija; brez njega vsebine ni mogoče prebrati. Geslo nikoli ne gre v repozitorij, v dnevnike ali v klice zunanjim storitvam.

Obnova (potrebuje geslo v datoteki, ki jo poda lastnik):

    zasebno/obnovi.sh <datoteka-z-geslom> <ciljna-mapa>

Skripta naredi odmaknjeno delovno drevo na `9ed08429`, odšifrira diff in ga uporabi. Drevo mora biti enako kot na zasebni veji
(preverjeno 12. 12. 2026: `git write-tree` je dal enak razpršek). Šifrirano datoteko je treba po vsaki spremembi zasebne veje znova
ustvariti; javno drevo se z njo ne spremeni.
