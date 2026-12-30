import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { jePonudbaPotrditve, jePotrditevMcp, jeSporociloPotrditveN8n, jeVprasanjeMcp, oznaciCakajoce } from "./ponudba-potrditve.ts";
import * as n8n from "./n8n.ts";
import { vprasanjeZaPotrditevIzdaje } from "./cevovod-izdaje.ts";

test("C4: ena presoja za ponudbo potrditve (tudi brez strešic), navadno besedilo ne sproži gumbov", () => {
  for (const b of ["Predlog čaka vašo potrditev.", "Predlog caka vaso potrditev", "Ali pa kar tu odgovorite »da«.", "Shranim? Odgovorite »da« ali pritisnite Potrdi.", "Shall I save it? Reply »yes« or press Confirm."]) {
    assert.equal(jePonudbaPotrditve(b), true, b);
  }
  for (const b of ["Danes je lep dan.", "Potrditev sem prejela včeraj.", "Kako si?"]) assert.equal(jePonudbaPotrditve(b), false, b);
});

test("dejanje MCP: potrdi samo fraza »da, pomočnik« (celo sporočilo, tipkano ali iz govora)", () => {
  for (const b of ["da, pomočnik", "Da, pomočnik.", "DA POMOČNIK!", "da pomocnik", " da,  Pomočnik ", "Da. Pomočnik.", "»da, pomočnik«", "Lina, da, pomočnik", "da, pomočnik".normalize("NFD")]) assert.equal(jePotrditevMcp(b), true, b);
  for (const b of ["da", "da.", "pomočnik", "ne, pomočnik", "da, pomočnik, ampak kasneje", "ne da pomočnik", "dapomočnik", "yes", "ok", ""]) assert.equal(jePotrditevMcp(b), false, b);
});

test("vprašanje MCP je ponudba, a brez gumba »Potrdi«; druga vprašanja ga obdržijo", () => {
  const mcp = "Zunanji pomočnik (MCP) prosi: odpiranje naslova https://example.com/. Odgovorite »da, pomočnik« (velja 1 minuto).";
  assert.deepEqual([jePonudbaPotrditve(mcp), jeVprasanjeMcp(mcp)], [true, true]);
  assert.equal(jeVprasanjeMcp("Kliknem 3: [gumb] »Shrani«? Odgovorite »da« (velja 1 minuto)."), false);
  assert.equal(jeVprasanjeMcp("Kliknem 3: [gumb] »Odgovorite »da, pomočnik« (velja 1 minuto).«? Odgovorite »da« (velja 1 minuto)."), false, "ime elementa ne skrije gumba");
  const koda = readFileSync(new URL("../../components/lina2/pogovor.tsx", import.meta.url), "utf8");
  // pregled delte 20. 12. 2026: »da« pošljeta gumb ob sporočilu in plošča pozornosti; plošča samo prek smePotrditi (namera izrisana, ni fraza MCP, vprašanje še isto)
  assert.equal(koda.split('poslji("da")').length, 3, "gumb ob sporočilu in plošča pozornosti");
  assert.match(koda, /if \(smePotrditi\(\{ prikazano, nameraVidna: true, samoFraza: jeVprasanjeMcp\(prikazano\)[^}]*\}\)\) return void poslji\("da"\);/);
  assert.doesNotMatch(koda, /poslji\(da \? "da" : "ne"\)/, "nobene poti, ki bi »da« poslala mimo štetja");
  assert.match(koda, /\{jeVprasanjeMcp\(s\.besedilo\) \? null : \(\s*<button[^]{0,400}poslji\("da"\)/);
});

test("pregled delte 3: vprašanje cevovoda izdaje (»Odgovori z **»da«**«, »Reply **yes**«) je ponudba potrditve v obeh jezikih", () => {
  const p = { id: "izd-1", mapa: "/home/x/lina-delo/a", veja: "v", vrsta: "racunalnik" as const, ustvarjenoMs: 0, poteceMs: 1 };
  assert.equal(jePonudbaPotrditve(vprasanjeZaPotrditevIzdaje(p, false)), true);
  assert.equal(jePonudbaPotrditve(vprasanjeZaPotrditevIzdaje(p, true)), true);
  // izid cevovoda in zavrnitev nista vprašanje
  for (const b of ["Cevovod izdaje je preklican.", "Release pipeline cancelled.", "Cevovod izdaje je uspešno zaključen:", "Odgovorila sem na vaše vprašanje."]) assert.equal(jePonudbaPotrditve(b), false, b);
});

// Krog 5 (20. 12. 2026, SREDNJE): streznik sprejme goli »da«, ce zadnje Linino sporocilo nosi »(n8n ID: <16 hex>)«, oznako cakaPotrditev pa
// je dobilo samo sporocilo s frazo »Odgovorite »da««. Sporocilo, ki ID ponovi brez fraze, ni bilo oznaceno: zanka in vrsta bi poslali slepi »ja«.
test("krog 5: n8n - oznaka cakaPotrditev uporablja ISTO presojo kot sprejem na strezniku (en vir resnice)", () => {
  const id = "0123456789abcdef";
  const brezFraze = `Zagon toka Jutranji pregled je pripravljen in ga lahko izvedem (n8n ID: ${id}).`;
  assert.equal(jeSporociloPotrditveN8n(brezFraze), id);
  assert.equal(jePonudbaPotrditve(brezFraze), true, "ID brez fraze je ponudba: streznik bi »da« sprejel");
  assert.equal(n8n.jeSporociloPotrditveN8n, jeSporociloPotrditveN8n, "n8n.ts (streznik) in oznaka uporabljata isto funkcijo, ne kopije");
  // kar streznik sprejme, je oznaceno; kar ni veljaven ID, ostane navadno besedilo
  for (const b of [`(n8n ID: ${id})`, `x (N8N id: ${id.toUpperCase()}) y`, brezFraze, "Tok (n8n ID: 0123456789abcde) ni veljaven.", "Tok (ID: wf-10) se je izvedel.", "(n8n ID: zzzzzzzzzzzzzzzz)"]) {
    assert.equal(jePonudbaPotrditve(b), jeSporociloPotrditveN8n(b) !== null, b);
  }
  assert.equal(jeSporociloPotrditveN8n(`(N8N id: ${id.toUpperCase()})`), id, "kot doslej: brez razlikovanja velikosti, vrne male crke");
});

// Krog 5 (nizko): listina se veze po CASU sporocila (ponujenaListina -> linaCas), oznaka pa je bila samo besedilna (vabilo). Ce drugi model
// pri sodelovanju zamenja cel odgovor, vabila ni: sporocilo sprejme »da«, a ni oznaceno. Oznaka se postavi pri izvoru vezave.
test("krog 5: listina - sporocilo, na katero se veze ponujena listina, dobi oznako tudi brez vabila v besedilu", () => {
  const l = (besedilo: string, cas: string) => ({ vloga: "lina" as const, besedilo, cas });
  const nova = [{ vloga: "lastnik" as const, besedilo: "naredi projekt", cas: "1" }, l("Najprej opomba.", "2"), l("Pripravila sem projekt p-1. Narejeno pomeni: ...", "3")];
  assert.deepEqual(oznaciCakajoce(nova, true).map((x) => "cakaPotrditev" in x), [false, false, true], "samo ZADNJE Linino sporocilo (njegov cas postane linaCas)");
  assert.deepEqual(oznaciCakajoce(nova, false).map((x) => "cakaPotrditev" in x), [false, false, false], "brez vezane listine navadno besedilo ostane");
  // besedilna mreza ostane (druga vprasanja), lastnikovo sporocilo oznake nikoli ne dobi
  assert.deepEqual(oznaciCakajoce([{ vloga: "lastnik" as const, besedilo: "Odgovorite »da«", cas: "1" }, l("Shranim? Odgovorite »da«.", "2"), l("Hvala.", "3")], false).map((x) => "cakaPotrditev" in x), [false, true, false]);
  assert.deepEqual(oznaciCakajoce([{ vloga: "lastnik" as const, besedilo: "da", cas: "1" }], true).map((x) => "cakaPotrditev" in x), [false], "brez Lininega sporocila ni vezave");
  const vir = readFileSync(new URL("./asistent-pogovor.server.ts", import.meta.url), "utf8");
  const zapis = vir.slice(vir.indexOf("function dodajVPogovor("), vir.indexOf("export async function zapisiLokalniUkaz"));
  // ista svezina za oznako in za zapomniListino; cas vezave je cas zadnjega Lininega sporocila
  assert.match(zapis, /const vezana = veljavna && zadnja !== undefined && zadnja\.besedilo\.includes\(ponudba\.projekt\);\s*const oznacena = oznaciCakajoce\(nova, vezana\);/);
  assert.match(zapis, /if \(vezana\) await \(await import\("\.\/listina-pogovor\.server\.ts"\)\)\.zapomniListino\(root, \{ projekt: ponudba\.projekt, zgostitev: ponudba\.zgostitev, linaCas: zadnja!\.cas \}\)/);
});
