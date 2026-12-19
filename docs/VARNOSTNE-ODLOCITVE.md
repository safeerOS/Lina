# Varnostne odločitve (pregled Suricode, 16. 12. 2026)

Dve skupini opozoril skenerja sta namerni. Ta zapis pove, zakaj, in kaj velja za novo kodo, da odločitev ne bo razveljavljena.

## 1. TLS: pripenjanje po odtisu namesto preverjanja po CA

Kje: `src/lib/lina/racunalniki-mreza.server.ts` (drugi računalniki z Lino), `src/lib/lina/openline-povabilo.server.ts` (lokalni OpenLine), `openline/server/src/tls-pin.ts`.

Zakaj: vsi trije strežniki imajo samopodpisano potrdilo, ki ga nobena CA ne pozna. Ob parjenju se shrani samo odtis SHA-256, zato se povezava odpre z `rejectUnauthorized: false`, odtis vrstnika pa se primerja, PREDEN gre po povezavi karkoli (žeton, ključ API). Ob neujemanju se povezava takoj zapre.

Pravila za novo kodo:
- `rejectUnauthorized: false` samo skupaj s primerjavo odtisa v `secureConnect` pred prvim `write`; brez tega uporabi navadno preverjanje.
- Kjer je celotno potrdilo na voljo, uporabi `ca` s tem potrdilom in preverjanjem odtisa (`mediaTlsOptions`, definirana v `openline/server/src/tls-pin.ts`, uporabljena v `openline/server/src/stream/stream-bridge.ts`).
- `NODE_TLS_REJECT_UNAUTHORIZED=0` ni dovoljen nikjer (`openline/server/src/startup-check.ts` ga zavrne).
- Preizkusi (`*.test.ts`, `*.test.mjs`) smejo izklopiti preverjanje za lastne preizkusne strežnike na 127.0.0.1.

## 2. Python: podprocesi in izjeme v pomožnih skriptah

Kje: `scripts/*.py`, `orodja/*.py` (Bandit B404, B603, B607, B110, B112).

Zakaj: skripte zaganjajo programe samo s seznamom argumentov (nikoli `shell=True`), Kernel ima seznam dovoljenih ukazov, preverbo poti in preizkuse z nevarnimi ukazi (`scripts/test_lina_kernel.py`). Zunanji programi se zaženejo po absolutni poti (`najdi_adb` v `scripts/lina-kernel.py`, `shutil.which` v orodjih).

Pravila za novo kodo:
- `subprocess` samo s seznamom argumentov, brez lupine; program po absolutni poti, kjer skripta teče z Lino.
- Napaka se ne pogoltne brez razloga: izjema naj bo čim ožja; kjer je polje neobvezno (npr. element AT-SPI, ki medtem izgine), uporabi `contextlib.suppress` s komentarjem.
- Preizkusi smejo zaganjati `git` in druge programe po imenu.
