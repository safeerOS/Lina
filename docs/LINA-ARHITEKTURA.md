# Lina: arhitektura po sklopih (zemljevid kode)

Vir: arhitekturni predlog »Hybrid AI 1.0« (19. 12. 2026). Ta dokument pove, KJE v kodi je vsak sklop, da razvojni agenti ne podvajajo
obstojecega. Ob vsaki vecji spremembi ga posodobi. Varovala so nespremenljiva: seznam zascitenih datotek je v `src/lib/lina/zaveza.ts`
(IZVORI_VAROVAL), ne v tem dokumentu.

| Sklop | Kje je | Stanje |
|---|---|---|
| Koordinator nalog | `orkestrator.server.ts` (stanje na disku, naloga prezivi ponovni zagon), `claude-naloge*.ts` (agenti, git worktree) | obstaja |
| Usmerjevalnik modelov | `izbira-mozganov*.ts` (zahtevnost), `zasebno-varovala.server.ts` (zasebno -> lokalno), `preklop-ponudnikov.ts` (veriga), `usmerjevalnik.ts` (brez omrezja lokalni prvi), `omejitev-lokalnih.server.ts` (ena generacija na GPU, klic ima prednost: `vKlicu`) | obstaja |
| Upravljanje racunalnika | `upravljanje-zaslona.server.ts`, `scripts/lina-atspi.py` (najprej dostopnost), `lina-mcp*.ts` (vrata in potrditev), `racunalnik-pogodba.ts` (imena iz predloga: captureScreen, inspectScreen, click, typeText, pressKey, scroll, openApplication) | Linux obstaja; Windows UI Automation manjka; koordinatni klik namerno ni podprt |
| Telefonija in glas | `voice.server.ts` (Twilio), `sip/`, `openline/`, `glas-telefon.server.ts` (zvok v zivo), `telefonija.ts` (vmesnik ponudnika; LiveKit posteno »ni namesceno«) | obstaja; LiveKit caka pregled odvisnosti in lastnikov »da« |
| Osebna in poslovna tajnica | `osebni-nacin.ts`, `odsotnost.ts`, `posta-pogovor.server.ts`, `eposta.ts` (potrditev pred posiljanjem), `koledar*.ts`, `imenik*.ts` | delno: brez Gmail/Graph adapterjev, brez prostih terminov, brez uvoza vCard |
| Spomin | `spomin.sqlite` (pogovori), `spomin-nalog.server.ts` (projektni spomin: odlocitve, odprto, datoteke, veja Git; popravek, izbris, izvoz) | obstaja |
| API | `api-v1.server.ts`, pot `/api/lina/v1/*` (samo ta racunalnik, Bearer seja lastnika; dejanja caka_potrditev; naloga samo predlog; spomin samo z geslom Line) | obstaja brez WebSocket, chat, calls/transfer, activity (501) |
| Revizija | `revizija*.ts` (verizena z zgoscenami), `dnevnik-dejanj.ts`, `sled-dejanj.server.ts` | obstaja |
| Dovoljenja | tri stopnje na kartici nalog (`stopnje-dovoljenj.ts`); pravila v orkestratorju in `vrata-dejanj.server.ts` | obstaja |
| MCP | `lina-mcp*.ts` (zaslon), `docs/lina-mcp/` | en streznik; lina-files, lina-github ni |
