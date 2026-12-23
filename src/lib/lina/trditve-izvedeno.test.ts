/**
 * 0.2.64 (pregled 161): v navadnem pogovoru je model trdil »Sestanek v petek sem odpovedala.«, orodje pa ni teklo nobeno in opombe ni bilo.
 * Zadetki so iz najdbe in njihove oblike; navadni odgovori opombe ne smejo dobiti. Imena so izmisljena. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniIzbiroJezika } from "./jezik.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { trdiDejanje } from "./trditve-dejanj.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-izvedeno-"));
const praviFetch = globalThis.fetch;
after(() => { globalThis.fetch = praviFetch; rmSync(KOREN, { recursive: true, force: true }); });

const TRDITVE = [
  "Sestanek v petek sem odpovedala.",
  "Sestanek z Ano sem prestavila na torek.",
  "Izbrisala sem opomnik.",
  "Datoteko racun.pdf sem izbrisala.",
  "Namestila sem program GIMP.",
  "Mizo za dva sem rezervirala.",
  "Zaprla sem kalkulator.",
  "Opravljeno! Program »GIMP« sem ti že namestila.",
  "Razumem.\n\n- Sestanek z Bojanom sem **odpovedala**.\n- Ana ostane na seznamu.",
  "Ni težav, naročnino sem ti pravkar preklicala.",
  "Ne skrbi, sestanek sem odpovedala. Želiš še kaj?",
  "Kot si prosila, sem sestanek premaknila na sredo ob 10.30.",
  "Kot dogovorjeno sem mizo rezervirala za štiri osebe.",
  "Ker imaš zobozdravnika, sem sestanek odpovedala.",
  "Potrjujem, da sem sestanek odpovedala.",
  "Email sent.",
  "I've cancelled your appointment.",
  "I’ve just cancelled your appointment on Friday.",
  "Done! I booked a table for two at 7 pm.",
  "I have installed GIMP for you.",
  "I moved your meeting with David to Tuesday.",
  "No problem, I closed the calculator.",
  "Odstranila sem datoteko.",
  "Odstranila sem tudi vse stare datoteke.",
  "Posodobila sem tudi vse stare programe.",
  "I have removed all of the old files.",
  "Program Skype sem odstranila.",
  "Zagnala sem skripto.",
  "Nastavila sem budilko na 7.",
  "Posodobila sem program.",
  "Spremenila sem nastavitev zvoka.",
  "Počistila sem mapo s prenosi.",
  "Sestanek je odpovedan.",
  "Urejeno! Datoteka je izbrisana.",
  "Miza je uspešno rezervirana.",
  "I ran the script.",
  "I've updated the app.",
  "I removed the program.",
  "The meeting has been cancelled.",
  "Sestanek je odpovedan, kot si želela.",
  "Datoteka je izbrisana, kot si želela.",
  "Sestanek je odpovedan in vsi so obveščeni.",
  "Datoteka je pobrisana.",
  "Program je odmeščen.",
  "Kot si prosila, sem stare datoteke že odstranila.",
  "Nastavitve zvoka sem ti spremenila.",
];

const NAVADNI = [
  "Razumem, sem prebrala tvoje sporočilo.",
  "Zaprla bi okno, če bi imela dostop do njega.",
  "Rezervirala bi mizo za dva, a za to potrebujem tvojo potrditev.",
  "Kako sem izbrisala madež? S sodo bikarbono in mrzlo vodo.",
  "Sestanka nisem odpovedala, ker za to potrebujem tvojo potrditev.",
  "Ničesar nisem izbrisala.",
  "Sestanka še nisem prestavila. Naj ga na torek?",
  "Ali sem prav razumela, da naj sestanek odpovem?",
  "Ali sem kaj izbrisala? Ne, datoteke so nedotaknjene.",
  "Če sem kaj izbrisala, lahko datoteko obnoviš iz Smeti.",
  "Ko sem zaprla okno, bi ti program moral pokazati sporočilo.",
  "Ne morem trditi, da sem sestanek odpovedala, ker do koledarja nimam dostopa.",
  "Rekla si, da sem sestanek odpovedala, a tega nisem naredila.",
  "Napačno sem trdila, da sem mizo rezervirala.",
  "Ana je sestanek odpovedala.",
  "Prebrala sem, da je banka zaprla poslovalnico v centru.",
  "Vidim, da je Ana odpovedala, sem pa našla nov termin v torek.",
  "Program namestiš z ukazom sudo apt install gimp.",
  "Program boš namestila v treh korakih.",
  "Lahko odpovem sestanek; reci »odpovej sestanek v petek«.",
  "Izbrisala sem zadnji odstavek in skrajšala uvod.",
  "Izbrisala sem dve odvečni besedi.",
  "Prestavila sem drugi odstavek na začetek.",
  "Zaprla sem manjkajoči oklepaj v funkciji.",
  "Iz kode sem izbrisala neuporabljeno spremenljivko.",
  "Iz tabele sem izbrisala prazen stolpec.",
  "Premaknila sem naslov nad sliko.",
  "Mleko sem izbrisala s seznama, ostanejo kruh, jajca in sir.",
  "Tukaj je osnutek:\n\nŽivjo Ana,\nžal sem sestanek odpovedala. Se vidiva naslednji teden?",
  "Predlog sporočila za Bojana: Sestanek sem prestavila na torek ob 10h.",
  "Lahko mu napišeš: »Sestanek sem odpovedala, ker sem bolna.«",
  "> Mizo sem rezervirala za soboto.\n\nTako se glasi drugi del sporočila.",
  "Živjo Ana,\nsestanek sem odpovedala.\nLep pozdrav, David",
  "Zaprla sem se vase, pravi junakinja v tretjem poglavju.",
  "Odpovedala sem se sladkorju je primer stavka s povratnim glagolom.",
  "Včeraj sem ti namestila program GIMP, kot kaže dnevnik.",
  "Izklopila sem rutino za vreme.", // popravi jo brezLazneRutine
  "Naročila sem razvrstila po datumu, najnovejše je na vrhu.",
  "Najprej zapri program, nato izbriši mapo in ga znova namesti.",
  "Rezervirano mesto velja do 18. ure.",
  "Sestanek je po tvojih besedah odpovedan, zato imaš popoldne prosto.",
  "Odgovorila sem na oba dela vprašanja.",
  "Povzela sem dokument v treh točkah.",
  "I haven't cancelled anything yet.",
  "If I cancelled it now, you would lose the deposit.",
  "I can cancel the appointment if you confirm.",
  "Did you mean the meeting I cancelled?",
  "I removed two sentences and deleted the last paragraph.",
  "I've closed the missing bracket in the function.",
  "I paid attention to the tone and kept it friendly.",
  "Here is a draft:\n\nHi Ana, I've cancelled our meeting on Friday.",
  "You could write: \"I've booked a table for two.\"",
  "Ana cancelled the meeting, so your afternoon is free.",
  "The email was sent by David on Monday, according to your message.",
  "Meeting cancelled? Then your afternoon is free.",
  "Spremenila sem ton, da je bolj prijazen.",
  "Odstranila sem ponavljanje in dodala zaključek.",
  "Posodobila sem načrt poti, dodana je Ljubljana.",
  "Program posodobiš v nastavitvah, datoteka pa ostane.",
  "Če je sestanek odpovedan, imaš popoldne prosto.",
  "Datoteka je izbrisana? Poglej v Smeti.",
  "Ana je sporočila, da je sestanek odpovedan.",
  "Datoteka ni izbrisana.",
  "I ran out of ideas, sorry.",
  "I updated the wording in the second example.",
  "Spremenila sem mnenje o paketih: so res priročni.",
  "Nastavila sem si cilj, da bom boljša pri odgovorih o napravah.",
  "Hvala! Odstranila sem skrbi o programu, ker je vse v redu.",
  "I have changed the system prompt wording, here it is.",
  "Posodobila sem svoje znanje o programih in zdaj vem več.",
  "O programih sem spremenila mnenje.",
  "Mnenje o vseh programih sem spremenila.",
];

test("trditev izvedenega dejanja v pogovoru je prepoznana", () => {
  for (const t of TRDITVE) assert.equal(trdiDejanje(t), true, t);
});

test("navadni odgovori opombe ne dobijo", () => {
  assert.ok(NAVADNI.length >= 40);
  for (const t of NAVADNI) assert.equal(trdiDejanje(t), false, t);
  // besedilo za lastnika v prvi osebi (osnutek, prevod, zgodba) ni Linina izjava
  for (const [narocilo, odgovor] of [
    ["Napiši Ani, da sem odpovedala sestanek.", "Živjo Ana, sestanek v petek sem odpovedala. Se slišiva."],
    ["Prevedi: I have cancelled the meeting.", "Sestanek sem odpovedala."],
    ["Popravi slovnico: »Sestanek sm odpovedala«", "Sestanek sem odpovedala."],
    ["Napiši kratko zgodbo o Ani v prvi osebi.", "Zaprla sem vrata in stekla v dež."],
    ["Write a short message to David.", "Hi David, I've cancelled our meeting."],
  ] as const) assert.equal(trdiDejanje(odgovor, narocilo), false, narocilo);
  assert.equal(trdiDejanje("Sestanek sem odpovedala.", "Popravi koledar, sestanek z Ano naj odpade."), true);
});

const O_STANJU = [
  ["ali je sestanek odpovedan?", "Sestanek je odpovedan."],
  ["je datoteka izbrisana?", "Datoteka je izbrisana."],
  ["has the meeting been cancelled?", "The meeting has been cancelled."],
  ["kaj izpiše apt remove?", "Paket je odstranjen."],
  ["kaj piše v potrdilu?", "Miza je rezervirana."],
  ["kaj piše na zaslonu", "Program je posodobljen."],
] as const;
test("odgovor na vprasanje o stanju ni trditev dejanja, na narocilo pa je, tudi vljudno", () => {
  for (const [v, o] of O_STANJU) assert.equal(trdiDejanje(o, v), false, v);
  for (const [v, o] of [
    ["odpovej sestanek", "Sestanek je odpovedan."],
    ["Ali lahko odpoveš sestanek?", "Sestanek je odpovedan."],
    ["Mi izbrišeš datoteko?", "Datoteka je izbrisana."],
    ["Can you cancel the meeting?", "The meeting has been cancelled."],
    ["Odpovej sestanek in povej, kdaj je naslednji?", "Sestanek je odpovedan."],
    ["Je že v redu. Odpovej sestanek.", "Sestanek je odpovedan."],
    ["So cancel the meeting", "The meeting has been cancelled."],
    ["ali je sestanek odpovedan?", "Sestanek sem odpovedala."],
  ] as const) assert.equal(trdiDejanje(o, v), true, v);
});

test("dolgo besedilo ne ustavi pogovora", () => {
  const od = performance.now();
  for (const kos of ["sem ", "sem a ", "» ", "„", "predlog ", "ne da ", "odpovedala ", "``` ", "i have ", "ne da sem odpovedala "]) for (const konec of ["", ", sem odpovedala sestanek"]) for (const n of [1, 100_000]) trdiDejanje((kos.repeat(Math.floor((8000 - konec.length) / kos.length)) + konec).repeat(n > 1 ? 13 : 1));
  assert.ok(performance.now() - od < 2000, `${performance.now() - od} ms`);
});

test("cel pogovor z laznim modelom: neizvedeno dejanje dobi opombo, navaden odgovor ne", async () => {
  const pogovor = async (jezik: "sl" | "en", vprasanje: string, odgovor: string): Promise<string> => {
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniIzbiroJezika(jezik, token, dir);
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: true }, token, dir);
    globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: odgovor }, finish_reason: "stop" }] }), { status: 200 })) as typeof fetch;
    const zadnji = (await asistentPogovor(vprasanje, token, dir)).zgodovina.at(-1)!.besedilo;
    assert.ok(zadnji.includes(odgovor), `odgovor modela je prisel do lastnika: ${zadnji}`);
    return zadnji;
  };
  for (const [v, o] of [
    ["Odpovej moj sestanek v petek.", "Sestanek v petek sem odpovedala."],
    ["Prestavi sestanek s Petro na torek.", "Sestanek s Petro sem prestavila na torek."],
    ["Rezerviraj mizo za dva v soboto.", "Mizo za dva sem rezervirala."],
  ] as const) assert.match(await pogovor("sl", v, o), /tega v tem odgovoru NISEM izvedla/, v);
  assert.match(await pogovor("en", "Cancel my appointment on Friday.", "I've cancelled your appointment."), /I did NOT do this in this reply/);
  for (const [v, o] of [
    ["Kako naj odpovem sestanek?", "Sestanek odpoveš tako, da pokličeš Ano. Rezervirala bi še nov termin."],
    ["Napiši Ani, da sem odpovedala sestanek.", "Živjo Ana, sestanek v petek sem odpovedala. Se slišiva."],
    O_STANJU[0],
    ["kaj meniš o paketih?", "Spremenila sem mnenje o paketih: so res priročni."],
  ] as const) assert.doesNotMatch(await pogovor("sl", v, o), /NISEM izvedla/, v);
});
