# Lina

Lina je AI telefonska tajnica in osebna asistentka iz družine Safeer. Prevzame klice, ki jih uporabnik ne sprejme, zapiše
sporočilo ali naročilo in ga prikaže v programu. Vedno pove, da je umetna inteligenca.

## Zgradba repozitorija

| Mapa | Vsebina |
| --- | --- |
| `openline/` | Android aplikacija Lina (prevzem klicev in asistentka na telefonu) ter strežnik OpenLine |
| `src/`, `server/`, `scripts/`, `public/`, `skili/` | Računalniška Lina za Linux in Windows (TanStack Start + Nitro, strežnik samo na 127.0.0.1) |
| `lupina/` | Electron lupina računalniške Line (okno, ikona v pladnju, zagon lokalnega strežnika) |
| `orodja/` | Meritve in pomožne skripte |

Pravila za pomočnike: `AGENTS.md` (OpenLine, Android) in `AGENTS-RACUNALNIK.md` (računalniška Lina).

## Gradnja

Gradnje tečejo v GitHub Actions, ne na računalniku razvijalca:

- `.github/workflows/gradnja.yml`: Android (APK),
- `.github/workflows/racunalnik.yml`: računalniška Lina in paket `deb` za Linux (zagon ročno, ena gradnja na sklop sprememb).

## Stanje obnove (21. 11. 2026)

Izvorna koda računalniške Line je bila 20. 11. 2026 po pomoti izbrisana z diska; obnovljena je iz nameščenega programa,
iz neobjavljenih kopij in z neposrednim branjem diska. Del datotek je rekonstrukcija iz prevedene kode (v glavi imajo
oznako `// @ts-nocheck`), del preizkusov pa preverja starejše specifikacije in zato ne uspe. Ob vsaki gradnji se
rezultat preverbe tipov in preizkusov zapiše v povzetek teka (`racunalnik.yml`).

## Licenca

GNU AGPL-3.0 (datoteka `LICENSE`). Ločena komercialna licenca velja samo za Safeer Link in strežniško Lino s samo
tajnico (`COMMERCIAL-LICENSE.md`); koda tretjih ohrani svojo licenco (`NOTICE`). Učenje postopkov je ločen program
`lina-ucenje-lh` (AGPL-3.0, prirejeno po LearnHarness), ki ga ta repozitorij ne vsebuje; Lina deluje tudi brez njega.
