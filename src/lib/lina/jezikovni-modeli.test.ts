/** Znanje o jezikovnih modelih v rabi (17. 12. 2026): pravila v vsakem navodilu, razlaga samo ob temi, temperatura samo, kjer jo Google se podpira. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sestaviAsistenta } from "./asistent-pogovor.server.ts";
import { geminiSprejmeTemperaturo, providerRequest, providerRequestZOrodji } from "./providers.ts";
import { znanjeTeme } from "./skili-asistentka.ts";

const navodilo = (novo: string) => sestaviAsistenta([], novo, undefined, undefined).system;
const nastavitve = (init: RequestInit) => (JSON.parse(String(init.body)) as { generationConfig?: Record<string, unknown> }).generationConfig ?? {};

describe("jezikovni modeli", () => {
  it("pravila veljajo vedno, razlaga samo ob temi", () => {
    assert.match(navodilo("Zdravo"), /\[lina-jezikovni-modeli\] Tvoj odgovor je osnutek/);
    assert.doesNotMatch(navodilo("Zdravo"), /ZNANJE O JEZIKOVNIH MODELIH/);
    assert.match(navodilo("Kaj je RAG?"), /ZNANJE O JEZIKOVNIH MODELIH.*RAG najprej poišče/);
  });

  it("tema: cele besede; zeton za dostop in vreme nista tema", () => {
    for (const da of ["Kaj je LLM?", "razloži jezikovne modele", "zakaj model halucinira", "kaj so žetoni", "kako veliko je kontekstno okno", "what is a context window", "temperatura modela", "kaj je generativna UI"]) assert.notEqual(znanjeTeme(da), "", da);
    for (const ne of ["", "shrani žeton za GitHub", "kakšna bo temperatura jutri", "dragi zapiski", "fragment kode", "model avta", "kopiraj sliko"]) assert.equal(znanjeTeme(ne), "", ne);
  });

  it("Python: tema, ne vpliva na druge pogovore", () => {
    for (const da of ["napiši funkcijo v Pythonu", "popravi racun.py", "kaj je **kwargs", "povzetek s pandas"]) assert.match(znanjeTeme(da), /ZNANJE O PYTHONU.*items=None/, da);
    for (const ne of ["pravljica", "empty", "a.pyramid"]) assert.equal(znanjeTeme(ne), "", ne);
  });

  it("agenti: pojem in gradnja sta tema, dodelitev naloge agentu ni", () => {
    for (const da of ["kaj je AI agent", "Kaj so agenti?", "zgradi mi agenta za poročila", "večagentni sistem", "primerjaj LangGraph in CrewAI"]) assert.match(znanjeTeme(da), /ZNANJE O AGENTIH.*izgubljen cilj/, da);
    for (const ne of ["daj nalogo agentu Claude Code", "kateri agenti so pripravljeni", "agencija"]) assert.equal(znanjeTeme(ne), "", ne);
  });

  it("globoko ucenje: svoj razdelek, loceno od Pythona", () => {
    for (const da of ["nauči nevronsko mrežo", "kaj je overfitting", "popravi model v PyTorch"]) assert.match(znanjeTeme(da), /ZNANJE O GLOBOKEM UČENJU.*zero_grad/, da);
    assert.doesNotMatch(znanjeTeme("napiši funkcijo v Pythonu"), /zero_grad/);
    for (const ne of ["mreža za ograjo", "novice CNN"]) assert.equal(znanjeTeme(ne), "", ne);
  });

  it("analiza podatkov: svoj razdelek", () => {
    for (const da of ["analiziraj podatke o prodaji", "preglej prodaja.csv", "naredi vrtilno tabelo", "analiza mesečne prodaje"]) assert.match(znanjeTeme(da), /ZNANJE O ANALIZI PODATKOV.*validate="many_to_one"/, da);
    for (const ne of ["rezerviraj tabelo v gostilni", "analiza krvi"]) assert.equal(znanjeTeme(ne), "", ne);
  });

  it("avtomatizacija: svoj razdelek, znanje o agentih je ne vsebuje", () => {
    for (const da of ["avtomatiziraj razvrščanje računov", "kaj je AI automation", "naredi n8n tok"]) assert.match(znanjeTeme(da), /ZNANJE O AVTOMATIZACIJI.*obdelanih zapisov/, da);
    assert.doesNotMatch(znanjeTeme("kaj je AI agent"), /obdelanih zapisov/);
    for (const ne of ["avtomat za kavo", "avtomatska pralnica"]) assert.equal(znanjeTeme(ne), "", ne);
  });

  it("poslovna porocila: svoj razdelek", () => {
    for (const da of ["naredi Power BI poročilo", "zakaj je padla marža", "kolikšen je dobiček po regijah", "pripravi KPI"]) assert.match(znanjeTeme(da), /ZNANJE O POSLOVNIH POROČILIH.*odstotnih točkah/, da);
    for (const ne of ["poročilo o vremenu", "Marž je mesto", "dobili smo pošto"]) assert.equal(znanjeTeme(ne), "", ne);
  });

  it("SQL: svoj razdelek", () => {
    for (const da of ["napiši SQL poizvedbo", "preglej podatkovno bazo", "kaj je v bazi podatkov", "kaj dela left join", "odpri shema.sql"]) assert.match(znanjeTeme(da), /ZNANJE O SQL.*NOT EXISTS/, da);
    assert.doesNotMatch(znanjeTeme("naredi vrtilno tabelo"), /NOT EXISTS/);
    for (const ne of ["pošlji mi csv", "imam excel", "pivot v košarki", "kaj je žeton za dostop", "baza za šotor"]) assert.equal(znanjeTeme(ne), "", ne);
  });

  it("izdelava programa: svoj razdelek, samo ob izdelavi nove stvari", () => {
    for (const da of ["naredi mi aplikacijo za račune", "zgradi spletno stran za kavarno", "izdelaj mi majhno igro", "rad bi prototip", "napiši program za inventuro", "build me an app", "naredi maketo zaslona"]) assert.match(znanjeTeme(da), /ZNANJE O IZDELAVI.*na stari kodi pade/, da);
    assert.doesNotMatch(znanjeTeme("napiši funkcijo v Pythonu"), /ZNANJE O IZDELAVI/);
    for (const ne of ["make sure the app is closed", "odpri aplikacijo za vreme", "kateri program je na televiziji", "naredi povzetek strani", "igra se začne ob osmih", "spletna stran ne dela", "naredi stran 3 večjo", "naredi varnostno kopijo programa"]) assert.doesNotMatch(znanjeTeme(ne), /ZNANJE O IZDELAVI/, ne);
  });

  it("temperatura: samo Gemini 1 in 2", () => {
    for (const m of ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-pro"]) assert.equal(geminiSprejmeTemperaturo(m), true, m);
    for (const m of ["gemini-3-flash-preview", "gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-4-neon", "gemini-20-x"]) assert.equal(geminiSprejmeTemperaturo(m), false, m);
  });

  it("zahteva z orodji in besedilna zahteva", () => {
    const orodja = (model: string) => nastavitve(providerRequestZOrodji({ provider: "gemini", model, key: "AIza-izmisljen" }, [{ vloga: "uporabnik", besedilo: "x" }], []).init);
    assert.equal(orodja("gemini-2.5-flash").temperature, 0);
    assert.ok(!("temperature" in orodja("gemini-3.8-flash")));
    assert.ok(Number(orodja("gemini-3.8-flash").maxOutputTokens) > 0);
    const besedilo = (model: string, natancno?: boolean) => nastavitve(providerRequest({ provider: "gemini", model, key: "AIza-izmisljen", text: "x", natancno }).init);
    assert.equal(besedilo("gemini-2.5-flash", true).temperature, 0);
    assert.ok(!("temperature" in besedilo("gemini-2.5-flash")));
    assert.deepEqual(besedilo("gemini-3.8-flash", true), { thinkingConfig: { thinkingLevel: "minimal" } });
  });
});
