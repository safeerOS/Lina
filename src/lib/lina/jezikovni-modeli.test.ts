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
    for (const da of ["Kaj je LLM?", "razloži jezikovne modele", "zakaj model halucinira", "kaj so žetoni", "kako veliko je kontekstno okno", "what is a context window", "temperatura modela"]) assert.notEqual(znanjeTeme(da), "", da);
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
