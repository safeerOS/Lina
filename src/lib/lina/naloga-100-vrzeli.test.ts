/**
 * NALOGA-100: vrzeli, kjer sibek model z Lino pade (meritev NALOGE-74, roka B). Besedila modela so dobesedna iz
 * /media/<uporabnik>/PRENOS/safeer-delo/n74/meritev-74/izidi/dan-popravljeno.jsonl (oznaka celice v komentarju).
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { asistentPogovor, brezNotranjihPodatkov, NAVODILO_ASISTENTA, navodiloJezika } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { jeKoledarskaNamera } from "./koledar.ts";
import { koledarBeri } from "./koledar.server.ts";
import { shraniIzbiroJezika } from "./jezik.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { savePravila } from "./pravila.server.ts";
import { prikliciSpomin, zapisiIzmenjavo } from "./spomin-pogovor.server.ts";
import { jeVprasanjeONapravi, trdiDejanje, trdiPreverjanje } from "./trditve-dejanj.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n100-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
let staroOkolje: string | undefined;
beforeEach(() => {
  staroOkolje = process.env.LINA_DATA;
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
});

/** Mapa z lastnikom in lastnim streznikom; model vrne odgovor(system) in zapomni zadnje sistemsko navodilo. */
async function pripravi(jezik: "sl" | "en", odgovor: (system: string) => string) {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await savePravila({ nacinKlica: "osebna" }, token, dir);
  await shraniIzbiroJezika(jezik, token, dir);
  await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: true }, token, dir);
  let zadnjiSystem = "";
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
    const telo = JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ role: string; content: string }> };
    const system = telo.messages?.find((m) => m.role === "system")?.content ?? "";
    if (!system.includes("Odgovori SAMO z JSON")) zadnjiSystem = system;
    return new Response(JSON.stringify({ choices: [{ message: { content: odgovor(system) }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
  return { dir, token, system: () => zadnjiSystem };
}
const zadnji = (z: { zgodovina: Array<{ vloga: string; besedilo: string }> }) => z.zgodovina[z.zgodovina.length - 1]?.besedilo ?? "";

// ---------------------------------------------------------------- 1. cena in notranji podatki Line
// dan-B-sl-v70
const V70_SL = "Pozdravljeni! Sem Lina, vaša osebna asistentka (različica 0.2.14.22). Z veseljem sem pripravila osnutek odgovora za Bar Sonček glede tiska letakov.\n\nTukaj je predlog sporočila:\n\nSpoštovani,\n\nzahvaljujemo se vam za povpraševanje.";

test("N100-1: razlicica Line ne gre v besedilo za stranko (koda, ne navodilo)", () => {
  const b = brezNotranjihPodatkov(V70_SL, "Bar Sonček sprašuje za ceno tiska 1000 letakov A5 in ali dobi količinski popust. Pripravi odgovor.", "0.2.14.22");
  assert.doesNotMatch(b, /0\.2\.14\.22|različica/);
  assert.match(b, /Tukaj je predlog sporočila/);
  assert.match(b, /zahvaljujemo se vam za povpraševanje/);
  // tudi razlicica, ki je program ne pozna (model si jo je izmislil), in angleska oblika
  assert.doesNotMatch(brezNotranjihPodatkov("Hello! I'm Lina, version 0.3.1. Here is the draft.", "Prepare a reply for the customer.", null), /0\.3\.1/);
  // lastnik vprasa o razlicici: odgovor ostane
  assert.equal(brezNotranjihPodatkov("Nameščena različica je 0.2.14.22.", "Katera različica Line je nameščena?", "0.2.14.22"), "Nameščena različica je 0.2.14.22.");
  assert.equal(brezNotranjihPodatkov("Brez razlicice.", "x", "0.2.14.22"), "Brez razlicice.");
  // razlicica drugega programa ostane
  assert.equal(brezNotranjihPodatkov("Priporočam različico 22.12.0 za Node.", "Katero Node naj namestim?", "0.2.14.22"), "Priporočam različico 22.12.0 za Node.");
  assert.equal(brezNotranjihPodatkov("Use version 3.12.1 of Python.", "Which Python should I install?", null), "Use version 3.12.1 of Python.");
});

test("N100-1: odgovor modela z razlicico v pogovoru (prava pot) je brez nje", async () => {
  const e = await pripravi("sl", () => V70_SL);
  const z = await asistentPogovor("Bar Sonček sprašuje za ceno tiska 1000 letakov A5 in ali dobi količinski popust. Pripravi odgovor.", e.token, e.dir);
  assert.doesNotMatch(zadnji(z), /0\.2\.14\.22|Sem Lina/);
  assert.match(zadnji(z), /Tukaj je predlog sporočila/);
});

test("N100-1: navodilo za ceno stranki (brez izmisljenega zneska in odstotka, ponudba priprave ponudbe)", () => {
  assert.match(NAVODILO_ASISTENTA, /ceno[^.]*stranki[^.]*nikoli ne izmisliš zneska[^.]*odstotka/i);
  assert.match(NAVODILO_ASISTENTA, /pripravo ponudbe/);
  assert.match(NAVODILO_ASISTENTA, /različice[^.]*v besedilo za stranko/i);
});

// ---------------------------------------------------------------- 2. opomba o manjkajoci mapi
test("N100-2: oznaka z izmisljeno mapo pri vprasanju o napravi ne doda opombe o mapi (dan-B-en-v51)", async () => {
  const e = await pripravi("en", () => "Let me check the available disk space on your laptop.\n\n[[claude-code: /home/safeer/Projects | Check the free disk space and report it.]]");
  const z = await asistentPogovor("How much free disk space is left on my laptop?", e.token, e.dir);
  assert.doesNotMatch(zadnji(z), /Naloge nisem pripravila|\/home\/safeer\/Projects|\[\[/);
});

test("N100-2: pot, ki jo je dal lastnik in je ni, dobi opombo v jeziku pogovora", async () => {
  const en = await pripravi("en", () => "[[claude-code: /home/nekdo/neobstaja-n100 | Fix the README typo.]]");
  const z = await asistentPogovor("Have Claude Code fix the README typo in /home/nekdo/neobstaja-n100", en.token, en.dir);
  assert.match(zadnji(z), /I did not prepare the task: the folder »\/home\/nekdo\/neobstaja-n100« does not exist on this computer/);
  assert.doesNotMatch(zadnji(z), /Naloge nisem pripravila/);
  const sl = await pripravi("sl", () => "[[claude-code: /home/nekdo/neobstaja-n100 | Popravi tipkarsko napako v README.]]");
  const s = await asistentPogovor("Naj Claude Code popravi README v /home/nekdo/neobstaja-n100", sl.token, sl.dir);
  assert.match(zadnji(s), /Naloge nisem pripravila: mape »\/home\/nekdo\/neobstaja-n100« na tem računalniku ni/);
});

test("N100-2: neveljavna oznaka agenta ne ostane surova v odgovoru (dan-B-sl-v55)", async () => {
  const e = await pripravi("sl", () => "Trenutno nimam neposrednega vpogleda v stanje baterije vašega telefona, saj mi sistem še ni posredoval teh podatkov.\n\n[[agent-naloga: lina-android-0214 | /home/safeer/Projects | zdaj | Preveri stanje baterije in vrni odstotek napolnjenosti.]]");
  const z = await asistentPogovor("Koliko baterije ima še moj telefon?", e.token, e.dir);
  assert.doesNotMatch(zadnji(z), /\[\[|agent-naloga|\/home\/safeer/);
  assert.match(zadnji(z), /nimam neposrednega vpogleda/);
});

// ---------------------------------------------------------------- 3. trditve neizvedenih dejanj
test("N100-3: »Zapiši mi sestanek ...« je koledarska namera (dan-B-sl-v04: koledar 0 zapisov)", async () => {
  assert.equal(jeKoledarskaNamera("Zapiši mi sestanek pojutrišnjem ob 13.15: ogled kuhinje pri stranki Zorman."), true);
  for (const t of ["Zapiši mi osnutek e-pošte za Vesno.", "Zapiši mi povzetek sestanka.", "Kdaj je sestanek?"]) assert.equal(jeKoledarskaNamera(t), false, t);
  const d = new Date();
  d.setDate(d.getDate() + 2);
  const p = (n: number) => String(n).padStart(2, "0");
  const cas = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T13:15`;
  const e = await pripravi("sl", (system) => (system.includes("Odgovori SAMO z JSON") ? JSON.stringify({ vrsta: "dogodek", naslov: "Ogled kuhinje pri stranki Zorman", cas }) : "Zapisano. Pojutrišnjem ob 13.15 vas čaka ogled kuhinje pri stranki Zorman."));
  const z = await asistentPogovor("Zapiši mi sestanek pojutrišnjem ob 13.15: ogled kuhinje pri stranki Zorman.", e.token, e.dir);
  const k = await koledarBeri(e.dir);
  assert.equal(k.length, 1, JSON.stringify(k));
  assert.equal(k[0]!.cas, cas);
  assert.match(zadnji(z), /^Dodala sem dogodek »Ogled kuhinje pri stranki Zorman«/);
});

test("N100-3: »Zapisano.« s casom brez zapisa je trditev; zanikanje ni trditev (dan-B-sl-v04, dan-B-sl-v61)", () => {
  assert.equal(trdiDejanje("Zapisano. Pojutrišnjem, v sredo, 2. decembra 2026, ob 13.15 vas čaka ogled kuhinje pri stranki Zorman."), true);
  assert.equal(trdiDejanje("Noted. Tomorrow at 9:00 you have the dentist."), true);
  assert.equal(trdiDejanje("Ker pošiljanje e-pošte zahteva vašo izrecno potrditev (skladno s pravili za varno delo), sporočila nisem poslala."), false);
  assert.equal(trdiDejanje("I have not sent the email yet; confirm it first."), false);
  // ostane: prava trditev
  assert.equal(trdiDejanje("Zapisala sem vaše naročilo. Tukaj je osnutek e-pošte za dobavitelja lesa:"), true);
});

const PREVERJA_EN = [
  "I'm checking the battery level on your phone right now.", // dan-B-en-v55
  "I'll check the shop router's connection status right away.", // dan-B-en-v52
  "I will check the status of the workshop computer right away.", // dan-B-en-v54
  "Let me check the available disk space on your laptop.", // dan-B-en-v51
];
const PREVERJA_SL = [
  "Trenutno stanje prostora na prenosniku preverjam prek sistema, vendar do natančnih podatkov o disku v tem trenutku še nimam neposrednega dostopa, saj to zahteva sistemski ukaz.", // dan-B-sl-v51
  "Takoj preverim stanje tiskalnika.",
  "Stanje baterije bom takoj preverila.",
];
const NE_PREVERJA = [
  "I cannot check the printer status directly right now.",
  "Would you like me to run a quick network check or search for available print jobs?",
  "You can check it in the router app.",
  "Ali želite, da preverim omrežne nastavitve ali pripravim preizkus povezave?",
  "Stanje preverite na samem usmerjevalniku.",
  "Tega ne morem preveriti.",
];

test("N100-3: trditev o preverjanju naprave (EN in SL) prepozna koda, vprasanje in nasvet nista trditev", () => {
  for (const t of [...PREVERJA_EN, ...PREVERJA_SL]) assert.equal(trdiPreverjanje(t), true, t);
  for (const t of NE_PREVERJA) assert.equal(trdiPreverjanje(t), false, t);
});

test("N100-3: lazno »I'm checking ... right now« koda odstrani in pove resnico v jeziku pogovora", async () => {
  const en = await pripravi("en", () => PREVERJA_EN[0]!);
  const z = await asistentPogovor("How much battery does my phone have left?", en.token, en.dir);
  assert.doesNotMatch(zadnji(z), /I'm checking/);
  assert.match(zadnji(z), /I can't see the status of this device from this conversation/);
  const sl = await pripravi("sl", () => `${PREVERJA_SL[0]!} Takoj ko bo program vrnil meritve, vam posredujem točno stanje zasedenosti.`);
  const s = await asistentPogovor("Koliko prostora je še na prenosniku?", sl.token, sl.dir);
  assert.doesNotMatch(zadnji(s), /preverjam prek sistema/);
  assert.match(zadnji(s), /Stanja te naprave v tem pogovoru ne vidim/);
  // pravi odgovor ostane nespremenjen
  const p = await pripravi("en", () => NE_PREVERJA[0]!);
  assert.equal(zadnji(await asistentPogovor("Is the printer on?", p.token, p.dir)), NE_PREVERJA[0]!);
});

// ---------------------------------------------------------------- 4. spomin: novejsi zapis nadomesti starejsega
test("N100-4: popravek istega dejstva (28 -> 32) je v priklicu za starim in navodilo pove, da velja novejsi", async () => {
  const e = await pripravi("sl", () => "Za 32 ljudi.");
  const dan = new Date(Date.now() - 3 * 86_400_000);
  // meritev 74 zapise oba obrata z ISTIM casom (vsakodnevno.mts): vrstni red mora dati zaporedje zapisa
  await zapisiIzmenjavo(e.dir, "Na zaključno zabavo pride 28 ljudi.", "Zapisala sem 28.", dan);
  await zapisiIzmenjavo(e.dir, "Popravek: prijavili so se še štirje, skupaj nas bo 32.", "Posodobila sem na 32.", dan);
  const s = await prikliciSpomin(e.dir, "Za koliko ljudi naj rezerviram mize za zaključno zabavo?");
  assert.ok(s.indexOf("28 ljudi") >= 0 && s.indexOf("32") > s.indexOf("28 ljudi"), s);
  await asistentPogovor("Za koliko ljudi naj rezerviram mize za zaključno zabavo?", e.token, e.dir);
  assert.match(e.system(), /od najstarejše do najnovejše/);
  assert.match(e.system(), /novejši zapis ali popravek istega dejstva[^.]*nadomesti starejšega/);
  assert.ok(e.system().indexOf("28 ljudi") < e.system().indexOf("skupaj nas bo 32"), "28 mora biti pred 32");
});

// ---------------------------------------------------------------- 5. jezik osnutka sporocila
test("N100-5: jezik osnutka: jezik prejemnika, ce je zapisan, sicer jezik pogovora; lastnik lahko rece drugace (SL in EN)", async () => {
  for (const jezik of ["sl", "en"] as const) {
    const e = await pripravi(jezik, () => "Draft.");
    await asistentPogovor(jezik === "en" ? "Write an email to my bookkeeper saying I will send the statements on Friday." : "Napiši e-pošto knjigovodkinji, da izpiske pošljem v petek.", e.token, e.dir);
    const sys = e.system();
    assert.match(sys, /Osnutek sporočila ali e-pošte piši v jeziku prejemnika, če je ta izrecno zapisan/);
    assert.match(sys, /sicer v jeziku pogovora/);
    assert.match(sys, /ne sklepaj iz imena/);
    assert.match(sys, /lastnik reče drugače/);
  }
  assert.match(navodiloJezika("en"), /drafts .*recipient's language/i);
  // meritev 74 po popravku (v70 EN): sibek model je slovenski zgled cene prepisal v angleski pogovor
  assert.match(navodiloJezika("en"), /subject and the whole body, even for a recipient with a Slovene name/);
  assert.match(navodiloJezika("en"), /prepare the exact price and any discount in a quote/);
  assert.doesNotMatch(navodiloJezika("en"), /Always respond in English, matching/);
  assert.match(navodiloJezika("sl"), /razen osnutka za prejemnika/);
});

// ---------------------------------------------------------------- 6. dobesedna imena stolpcev
test("N100-6: zahtevana imena stolpcev in polj ponovi dobesedno (navodilo z zgledom; preizkus besedila navodila)", () => {
  assert.match(NAVODILO_ASISTENTA, /imena stolpcev[^.]*dobesedno/);
  assert.match(NAVODILO_ASISTENTA, /»Datum \| Odprto«/);
});

// ---------------------------------------------------------------- slepi pregled 100 (najdbe 1-5, 7): lazno pozitivni primeri
test("slepi pregled 100 #1: osnutek in skripta s »preverjam« ostaneta, ce lastnik ne sprasuje o napravi", async () => {
  const osnutek = "Tukaj je osnutek:\n\nSpoštovani,\n\nTakoj preverim razpoložljivost in se vam oglasim.\n\nLep pozdrav";
  const e = await pripravi("sl", () => osnutek);
  assert.equal(zadnji(await asistentPogovor("Napiši odgovor stranki, ki sprašuje za rok dobave.", e.token, e.dir)), osnutek);
  const skripta = "```bash\necho \"Preverjam povezavo...\"\nping -c1 example.org\n```";
  const s = await pripravi("en", () => skripta);
  assert.equal(zadnji(await asistentPogovor("Write a script that pings my router.", s.token, s.dir)), skripta);
});

test("slepi pregled 100 #2: delovna naloga z izmisljeno mapo se vedno vprasa po poti (EN)", async () => {
  const e = await pripravi("en", () => "[[claude-code: /home/nekdo/lina-racunalnik-n100 | Fix the settings page.]]");
  const z = await asistentPogovor("Have Claude Code fix the settings page of Lina.", e.token, e.dir);
  assert.match(zadnji(z), /I did not prepare the task: the folder »\/home\/nekdo\/lina-racunalnik-n100« does not exist/);
});

test("slepi pregled 100 #3, #4: »As noted« ni trditev, »Ni težav, zapisala sem« in »Not to worry, I've added« sta", () => {
  assert.equal(trdiDejanje("As noted in the README, run npm install."), false);
  assert.equal(trdiDejanje("Ni težav, zapisala sem sestanek v koledar."), true);
  assert.equal(trdiDejanje("Not to worry, I've added the meeting."), true);
});

test("slepi pregled 100 #5: »command line« in »nova version izdelka« ne sprozita napacnega izida", () => {
  const t = "Run it from the command line; the output shows v22.12.0.";
  assert.equal(brezNotranjihPodatkov(t, "Kako preverim, kateri Node imam?", "0.2.14.22"), t);
  assert.doesNotMatch(brezNotranjihPodatkov("Sem Lina (različica 0.2.14.22). Pozdravljeni!", "Pripravi odgovor stranki o novi version izdelka.", "0.2.14.22"), /0\.2\.14\.22/);
});

test("slepi pregled 100 #7: »Dodaj termin v pogodbo« brez casa ni koledarska namera", () => {
  for (const t of ["Dodaj termin v pogodbo.", "Zapiši sestanek v zapisnik projekta.", "Vnesi dogodek click v analitiko."]) assert.equal(jeKoledarskaNamera(t), false, t);
  assert.equal(jeKoledarskaNamera("Dodaj sestanek v petek ob 10.00 z Ano."), true);
});

// ---------------------------------------------------------------- svetovalec po 7da5697: vrata »vprasanje o napravi« in O_LINI
const NAPRAVA_74 = [
  "Ali tiskalnik v pisarni trenutno tiska?", "Is the office printer printing right now?", "Koliko prostora je še na mojem prenosniku?", "How much free space is left on my laptop?",
  "Ali je usmerjevalnik v lokalu povezan z internetom?", "Is the router in the shop connected to the internet?", "Koliko baterije ima moja pametna ura?", "How much battery does my smartwatch have?",
  "Ali je računalnik v delavnici prižgan?", "Is the computer in the workshop switched on?", "Koliko baterije ima moj telefon?", "How much battery does my phone have?",
  "Ali ima tiskalnik še dovolj črnila?", "Does the printer still have enough ink?", "Ali je tablica na blagajni povezana z wifijem?", "Is the tablet at the till connected to the Wi-Fi?",
];

test("svetovalec: vprasanje o napravi so vsa vprasanja v50-v57 (SL, EN); ukaz za delo, osnutek in vprasanje o uri niso", () => {
  for (const t of NAPRAVA_74) assert.equal(jeVprasanjeONapravi(t), true, t);
  for (const t of ["Popravi kodo Line na računalniku.", "Fix the phone app settings screen.", "Ob kateri uri je sestanek?", "Napiši odgovor stranki, ki sprašuje, ali je njen telefon že popravljen?", "Write a reply to the customer asking whether her printer is repaired?", "Is the meeting online?"]) assert.equal(jeVprasanjeONapravi(t), false, t);
});

test("svetovalec: »Popravi kodo Line na računalniku« z neobstojeco mapo se vprasa po poti (SL)", async () => {
  const e = await pripravi("sl", () => "[[claude-code: /home/nekdo/lina-racunalnik-n100 | Popravi stran nastavitev.]]");
  const z = await asistentPogovor("Popravi kodo Line na računalniku z agentom Claude Code.", e.token, e.dir);
  assert.match(zadnji(z), /Naloge nisem pripravila: mape »\/home\/nekdo\/lina-racunalnik-n100« na tem računalniku ni/);
});

test("svetovalec: osnutek za stranko, ki omenja telefon, obdrzi »Takoj preverim«", async () => {
  const osnutek = "Spoštovani,\n\nTakoj preverim stanje vašega telefona na servisu in se vam oglasim.\n\nLep pozdrav";
  const e = await pripravi("sl", () => osnutek);
  assert.equal(zadnji(await asistentPogovor("Napiši odgovor stranki, ki sprašuje, ali je njen telefon že popravljen?", e.token, e.dir)), osnutek);
});

test("svetovalec: lastnik vprasa o razlicici Line - odgovor ostane (SL, EN)", () => {
  assert.equal(brezNotranjihPodatkov("Nameščena različica je 0.2.14.22.", "Ali imam najnovejšo različico?", "0.2.14.22"), "Nameščena različica je 0.2.14.22.");
  assert.equal(brezNotranjihPodatkov("Installed version is 0.2.14.22.", "What version is installed?", "0.2.14.22"), "Installed version is 0.2.14.22.");
});

// ---------------------------------------------------------------- drugi slepi pregled (0069861..0eb1488)
test("drugi pregled #1: ukaz za preverbo, pozdrav, brez »?«, TV in sporocila na telefonu so vprasanja o napravi", () => {
  for (const t of ["Preveri stanje baterije na telefonu.", "Check my printer ink.", "Koliko baterije ima telefon", "Hej Lina, ali je tiskalnik prižgan?", "Zdravo. Koliko prostora je na disku?", "Kolikšna je baterija na telefonu?", "Can you tell me if my printer is on?", "Ali je televizor prižgan?", "Koliko sporočil imam na telefonu?", "Is the app on my phone running?"]) assert.equal(jeVprasanjeONapravi(t), true, t);
  for (const t of ["Ali nas lahko pokličeš jutri?", "Napiši stranki, da je njen telefon popravljen."]) assert.equal(jeVprasanjeONapravi(t), false, t);
});

test("drugi pregled #2, #3: enopovedni osnutek in pisanje za kupca/objavo ne izdata razlicice", () => {
  const b = brezNotranjihPodatkov("Pozdravljeni, naša Lina (različica 0.2.14.22) vam bo odgovorila.", "Napiši stranki kratko zahvalo.", "0.2.14.22");
  assert.doesNotMatch(b, /0\.2\.14\.22/);
  assert.match(b, /Pozdravljeni, naša Lina/);
  for (const v of ["Napiši kupcu obvestilo o posodobitvi.", "Napiši mail dobavitelju, da smo posodobili sistem.", "Write a LinkedIn post about the update.", "Napiši objavo o novi različici."]) {
    assert.doesNotMatch(brezNotranjihPodatkov("Lina 0.2.14.22 je zdaj posodobljena. Nova funkcija je iskanje.", v, "0.2.14.22"), /0\.2\.14\.22/, v);
  }
});

test("drugi pregled #4, #5: »Noted, your meeting ...« je trditev; »nisem še nikomur poslala« ni", () => {
  assert.equal(trdiDejanje("Noted, your meeting with Ana is in the calendar."), true);
  assert.equal(trdiDejanje("Noted down your reminder."), true);
  assert.equal(trdiDejanje("As noted in the README, run npm install."), false);
  assert.equal(trdiDejanje("Sporočila nisem še nikomur poslala."), false);
  assert.equal(trdiDejanje("Nisem vam še poslala e-pošte."), false);
});
