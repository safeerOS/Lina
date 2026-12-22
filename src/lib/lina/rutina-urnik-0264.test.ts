/**
 * Urnik rutine iz lastnikovega stavka (merilo 20 nalog, 22. 12. 2026): »ob 7h« je postalo 9.00, »vsak ponedeljek in cetrtek« samo ponedeljek,
 * »vsak vikend« enkratna naloga. Cesar Lina ne razume zanesljivo, vprasa; ure ali dneva si ne izmisli.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { naslednjiZagonRutine, nejasenUrnik, opombaEnkrat, razcleniUrnikRutine, urnikRutine, VPRASANJE_URNIKA } from "./openbot/routine-planner.ts";
import { samoBere } from "./ponavljanje.ts";
import { preberiRutine } from "./rutine.server.ts";

const dnevno = (s: string) => {
  const u = razcleniUrnikRutine(s);
  return u?.vrsta === "dnevno" ? `${u.ura}:${String(u.minuta).padStart(2, "0")}${u.samoDelovniki ? " delovniki" : ""}${u.danVTednu === undefined ? "" : ` dan ${u.danVTednu}`}` : (u?.vrsta ?? null);
};

describe("ura rutine", () => {
  for (const [stavek, izid] of [
    ["vsak dan ob 7h preglej mapo Prejeto", "7:00"],
    ["vsak dan ob 7.00 preglej mapo Prejeto", "7:00"],
    ["vsak dan ob 7 preglej mapo", "7:00"],
    ["vsak dan ob 7. uri preglej mapo", "7:00"],
    ["Vsak dan ob 08:30 pripravi pregled", "8:30"],
    ["vsak dan ob 7ih preglej mapo", "7:00"],
    ["vsak dan ob sedmih preglej mapo", "7:00"],
    ["vsak dan ob pol osmih preglej mapo", "7:30"],
    ["vsak dan ob pol 8 preglej mapo", "7:30"],
    ["vsak dan ob četrt na osem preglej mapo", "7:15"],
    ["vsak dan ob tri četrt na 8 preglej mapo", "7:45"],
    ["vsak dan ob 7 zvečer preglej mapo", "19:00"],
    ["vsak dan zvečer ob 7h preglej mapo", "19:00"],
    ["vsak dan ob 3 popoldne preglej mapo", "15:00"],
    ["vsak dan ob 19.30 zvečer preglej mapo", "19:30"],
    ["vsak dan ob 12 popoldne preglej mapo", "12:00"],
    ["vsak dan opoldne preglej mapo", "12:00"],
    ["vsak dan ob polnoči naredi kopijo", "0:00"],
    ["vsak dan okoli 7h preglej mapo", "7:00"],
    ["every day at 7am check the folder", "7:00"],
    ["every day at 7 pm check the folder", "19:00"],
    ["every day at 12am run the backup", "0:00"],
    ["every day at 12 pm run the backup", "12:00"],
    ["vsak dan preveri pošto", "9:00"], // ure ni: privzeta ura, ki jo Lina v odgovoru pove
    ["vsak petek ob 18h pošlji poročilo", "18:00 dan 5"],
    ["vsako sredo ob pol devetih preveri kopijo", "8:30 dan 3"],
    ["vsak delovnik ob 6:45 preveri pošto", "6:45 delovniki"],
    ["od ponedeljka do petka ob 6h preveri pošto", "6:00 delovniki"],
    ["vsak dan ob 7 preveri 3 mape in 2 datoteki", "7:00"],
    ["vsak dan ob 7h preveri, ali je račun za 9.50 EUR plačan", "7:00"],
    ["vsake pol ure preveri pošto", "interval"],
    ["vsakih 30 minut preveri pošto", "interval"],
  ] as const)
    it(`${stavek} -> ${izid}`, () => {
      assert.equal(dnevno(stavek), izid);
      assert.equal(nejasenUrnik(stavek), false);
    });
  it("pol ure = 30 minut", () => {
    const u = razcleniUrnikRutine("vsake pol ure preveri pošto");
    assert.equal(u?.vrsta === "interval" ? u.minut : 0, 30);
  });
});

describe("premik ure (Europe/Ljubljana)", () => {
  /** Zagoni po vrsti; vsak naslednji se racuna 5 s po prejsnjem, kot v uri rutin. */
  const zagoni = (stavek: string, od: string, n: number): string[] => {
    const u = razcleniUrnikRutine(stavek)!;
    const v: string[] = [];
    for (let t = new Date(od).getTime(); v.length < n; t += 5_000) {
      t = naslednjiZagonRutine(u, t);
      const d = new Date(t);
      v.push(`${d.getDate()}. ${d.getMonth() + 1}. ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`);
    }
    return v;
  };
  it("ura, ki je spomladi ni, se premakne samo tisti dan; jeseni je en zagon", () => {
    const prej = process.env.TZ;
    process.env.TZ = "Europe/Ljubljana";
    try {
      assert.deepEqual(zagoni("vsak dan ob 2.30 naredi kopijo", "2027-03-27T12:00:00", 3), ["28. 3. 3:30", "29. 3. 2:30", "30. 3. 2:30"]);
      assert.deepEqual(zagoni("vsak ponedeljek ob 2.30 naredi kopijo", "2027-03-28T03:30:05", 2), ["29. 3. 2:30", "5. 4. 2:30"]);
      assert.deepEqual(zagoni("vsak dan ob 2.30 naredi kopijo", "2027-10-30T12:00:00", 2), ["31. 10. 2:30", "1. 11. 2:30"]);
    } finally {
      if (prej === undefined) delete process.env.TZ;
      else process.env.TZ = prej;
    }
  });
});

describe("nejasen urnik: Lina vprasa, ne ugiba in ne izvede enkratno", () => {
  for (const stavek of [
    "vsak dan ob 7h in ob 19h preglej mapo",
    "vsak dan ob 7 in 19 preglej mapo",
    "vsak dan ob 7.00, 12.00 in 19.00 preglej mapo",
    "vsak dan ob 25h preglej mapo",
    "vsak dan ob 7.75 preglej mapo",
    "vsak dan med 7 in 8h preglej mapo",
    "vsak ponedeljek in četrtek ob 8h preveri kopijo",
    "vsak torek, petek ob 8 preveri kopijo",
    "vsak teden preveri kopijo",
    "vsak mesec pošlji poročilo",
    "vsak vikend preglej mapo",
    "vsako jutro preglej mapo Prejeto",
    "vsak večer preveri pošto",
    "enkrat na teden preveri kopijo",
    "every weekend check the folder",
    "every month send the report",
    "every morning check the folder",
  ])
    it(stavek, () => {
      assert.equal(nejasenUrnik(stavek), true);
      assert.equal(razcleniUrnikRutine(stavek), null);
    });
  for (const stavek of ["Naredi testno skripto", "Naredi tedensko poročilo za november", "preberi mapo ob koncu dneva", "kdo me je danes klical ob 7h", "napiši dnevnik dela"])
    it(`ni urnik: ${stavek}`, () => {
      assert.equal(nejasenUrnik(stavek), false);
      assert.equal(razcleniUrnikRutine(stavek), null);
    });
});

/** Tretji pregled (22. 12. 2026): »4 o'clock pm« je bilo 4.00, napaka v besedi ponavljanja pa enkratna naloga brez opombe. */
describe("tretji pregled: del dneva za »o'clock«, tipkarska napaka, ura ob intervalu", () => {
  const izid = (s: string): string => { const u = urnikRutine(s); return u === null ? "-" : typeof u === "string" ? "?" : u.vrsta === "interval" ? `int${u.minut}` : (dnevno(s) ?? ""); };
  it("del dneva velja tudi za pripono ure, enako kot »4 pm«; brez njega ura ostane", () => {
    for (const [t, h, m] of [["half past 4 pm", 16, 30], ["quarter to 5 pm", 16, 45], ["ten past nine pm", 21, 10], ["half past 4 am", 4, 30]] as const) assert.equal(izid(`every day at ${t} check my mail`), `${h}:${m}`, t);
    for (let h = 1; h <= 12; h++) for (const o of [" o'clock", " o’clock", " o clock", "h", " h", ":00"]) {
      for (const pm of ["pm", "p.m.", "PM"]) assert.equal(izid(`Every day at ${h}${o} ${pm} check ~/Prejeto`), `${(h % 12) + 12}:00`, `${h}${o} ${pm}`);
      assert.equal(izid(`Every day at ${h}${o} am check ~/Prejeto`), `${h % 12}:00`, `${h}${o} am`);
      assert.equal(izid(`Every day at ${h}${o} in the afternoon check ~/Prejeto`), `${(h % 12) + 12}:00`, `${h}${o} in the afternoon`);
      if (h < 12) assert.equal(izid(`Every day at ${h}${o} in the morning check ~/Prejeto`), `${h}:00`);
      if (h > 4 && h < 12) assert.equal(izid(`check ~/Prejeto every day at ${h}${o} in the evening`), `${h + 12}:00`);
      assert.equal(izid(`Every day at ${h}${o} check ~/Prejeto`), `${h}:00`);
    }
  });
  it("tipkarska napaka v besedi ponavljanja ob uri ali »N minut« je vprašanje, nikoli tiha enkratna naloga", () => {
    for (const s of ["dnenvo ob 7h preveri ~/Prejeto", "preveri ~/Prejeto dnveno ob 7h", "Ob delavinkih ob 7h preveri ~/Prejeto", "ob delvanikih ob 7h preveri ~/Prejeto", "ob petikh ob 7h preveri ~/Prejeto", "ob ponedlejkih ob 8.30 preveri ~/Prejeto", "ob nedlejah ob 9h preveri ~/Prejeto", "vsakodenvno ob 7 preveri ~/Prejeto",
      "eevry 20 minutes check ~/Prejeto", "Vsak četrtek ob 8.00 povzemi varnostno kopijo. Ob vikenih ne", "vsal dan preveri pošto", "evrey day check my inbox", "Eevry hour make a backup.", "Trhee times a day at 7:15 check the server", "every day utnil the end of the month at 6:30 tell me the news", "vsak dan rzaen v nedeljo ob 7h preveri pošto", "od ponedeljka do pekta ob 8.00 uri pripravi seznam opravil", "Ob 13.30h vsak delavnki povej mi novice", "Preveri, ali strežnik dela vsak dan v tednu ob 7", "On the frist of every month check if the server is up at 9:45am", "check if the site is up on evvery login at 10:30am", "at ten dialy tell me the weather", "at the end of evrey week at 8 pm archive the invoices", "vsk drugi dan ob 4h odgovori na sporočila", "usak dan ob 7h preveri pošto", "vsal dan ob 7h preveri pošto", "evry day at 7 check the mail", "ob delvnikih ob 22:45 preveri mapo Prejeto", "at the end of eevery week summarize the mail from the last 24 hours", "Vaskih 20 minut preveri ~/Prejeto", "svakih 20 minut preveri ~/Prejeto", "preveri ~/Prejeto vsakhi 15 min", "tednesko ob petek ob 7h preveri ~/Prejeto", "dialy at 7 check ~/Prejeto", "on weekdyas at 7 check ~/Prejeto", "check ~/Prejeto on Modnays at 7", "on Wendesdays at 7:30 check ~/Prejeto", "vsakodenvo ob 7h preveri ~/Prejeto",
      "ob 7h rendo preveri ~/Prejeto", "dvakart na dan ob 7h preveri ~/Prejeto", "od ponedlejka do petka ob 7h preveri ~/Prejeto", "Modnay to Friday at 7 check ~/Prejeto", "dnenvo zjutraj preveri ~/Prejeto", "vsak ponedlejek ob 7h preveri ~/Prejeto", "od zadj naprej ob 7h preveri ~/Prejeto", "form now on check ~/Prejeto at 7", "vsakih 20 mniut preveri ~/Prejeto", "every 20 mintues check ~/Prejeto", "ob ponedeljkih in četrtikh ob 8h preveri ~/Prejeto", "ob ponedeljkih in čertkih ob 8h preveri ~/Prejeto", "Monday to Firday at 7 check ~/Prejeto"]) assert.equal(izid(s), "?", s);
  });
  it("prave besede, ki so tem blizu, ne sprašujejo (čisti pari)", () => {
    for (const s of ["nadaljuj prekinjeno nalogo ob 8h", "ob 7h preveri vsak račun", "ob 7h preveri vsako datoteko", "at 7 check every file", "preveri, ali vlak ob 7h pelje", "ob 7h preveri dnevnik", "ob 7h preberi dnevni časopis", "ob 7h preberi tedenski časopis", "ob 7h preberi dnevna navodila", "jutri ob 7h preveri ~/Prejeto", "počakaj vsaj 20 minut in preveri ~/Prejeto", "ob 7h zalij po gredah", "ob 7h resno preglej ~/Prejeto", "ob 7h preveri neprebrano pošto", "ob 7h zmešaj testo", "ob 7h preveri vedro",
      "ob 7h odpri vaško stran", "ob 7h preglej delovno mapo", "ob delavnicah ob 7h pripravi dvorano", "ob 7h preglej jesensko poročilo", "ob 7h postavljaj mizo", "ob 7h večno preveri", "do ponedeljka ob 7h preveri ~/Prejeto", "ta vikend ob 7h preveri ~/Prejeto", "at 7 read the early news", "at 7 order dairy", "at 7 check the very old files", "at 7 manually check ~/Prejeto", "at 7 check wherever the files are", "on Monday at 7 check ~/Prejeto",
      "this weekend at 7 check ~/Prejeto", "at 7 reach the server"]) assert.notEqual(izid(s), "?", s);
    for (const [t, prav] of [["vsak dan ob 7h preveri, kako topel je bazen", "7:00"], ["vsak dan ob 7h izpiši prazen seznam", "7:00"], ["every day at 7 send me an excerpt from the log", "7:00"]] as const) assert.equal(izid(t), prav, t);
  });
  it("naročilo z uro ali intervalom, ki steče enkrat, to pove; brez ure in ob »zaženi enkrat« ne", () => {
    for (const s of ["ob 7h preveri ~/Prejeto", "jutri ob 7h preveri ~/Prejeto", "preveri ~/Prejeto ob 15.30", "preverjaj ~/Prejeto 20 minut", "at 7 pm check ~/Prejeto", "dnenvo preveri ~/Prejeto"]) {
      assert.match(opombaEnkrat([s], false), /^Nalogo izvedem enkrat\./, s);
      assert.match(opombaEnkrat([s], true), /^I will do this once\./, s);
    }
    for (const s of ["preveri ~/Prejeto", "zaženi enkrat: ob 7h preveri ~/Prejeto", "preveri račun za 12.50 EUR", "preveri različico 0.2.64"]) assert.equal(opombaEnkrat([s], false), "", s);
  });
  it("interval in ura kjer koli v isti povedi, tudi v odvisnem stavku, je vprašanje", () => {
    for (const s of ["Vsakih 20 minut preveri, ali strežnik dela ob 7 in 8", "vsakih 20 minut preveri, ali je vlak ob 7h točen", "vsako uro preveri stran, ki se odpre ob 9h", "every 20 minutes check if the server is up at 7 and 8"]) assert.equal(izid(s), "?", s);
    for (const [s, prav] of [["vsakih 20 minut preveri, ali strežnik dela", "int20"], ["vsakih 20 minut preveri strežnik. Sestanek je ob 9h", "int20"]]) assert.equal(izid(s!), prav, s);
  });
});

/** samoBere je zaprt seznam: rutina, ki ne samo bere, ob zagonu vpraša; tudi varovalo »ena naloga na mapo« ga uporablja. */
describe("tretji pregled: samo branje so le ukazi z zaprtega seznama", () => {
  it("branje in poročanje lastniku", () => {
    for (const s of ["vsak dan ob 7 preglej mapo ~/Prejeto", "vsak dan ob 7 preglej mapo in povej, kaj je novega", "vsak dan ob 7 povzemi pošto", "preglej mapo Prejeto in povzemi", "vsako jutro ob 7h preglej Prejeto, Dokumente in Slike ter povzemi", "vsak dan ob 7h preglej novosti in stvari, ki so nujne", "vsak dan ob 8h preglej račune in povej, koliko je odprtih", "povzemi vprašanja strank vsak petek ob 15h", "vsak dan ob 7h preglej pošto, koledar in vreme", "preglej disk in povej, koliko je prostora", "preglej disk in povej, koliko prostora je še na voljo", "preberi novice in mi povej najpomembnejše", "povej vic", "izračunaj 5+6", "preglej mapo in poročaj o stanju", "Lina, prosim preglej pošto", "preglej strani v mapi Slike", "preglej, kaj je v mapi Prejeto, in povzemi", "vsak dan ob 7h pregled pošte",
 "every day at 7 review my inbox and tell me what is urgent", "check the disk and report", "every day at 7 summarize my mail", "review the folder and list new files", "tell me a joke", "every day at 7am check my inbox and summarize it", "check my mail and the calendar", "review documents and photos"]) assert.equal(samoBere(s), true, s);
  });
  it("sprememba, premik, dejanje, neznan glagol in sporočilo drugemu", () => {
    for (const s of ["vsak dan ob 7 preglej mapo ~/Prejeto in jo razvrsti", "preglej mapo in počisti", "preglej in zbriši", "preglej in uredi", "preglej in odstrani dvojnike", "preglej in arhiviraj", "pregled in čiščenje mape", "pregled mape in brisanje dvojnikov", "preglej mapo, dvojnike naj izbriše", "preglej mapo in jo pospravi", "preglej mapo in naredi red", "preglej mapo in pošlji Ani seznam", "preglej mapo in jo organiziraj", "preglej mapo in jo komprimiraj", "preglej mapo in prestavi stare", "preglej mapo in sortiraj", "preglej mapo, dvojnike v smeti", "preglej mapo, dvojnike v koš", "preglej slike in jih obreži", "preglej mapo in popravi imena", "preglej mapo in daj stare stran", "preglej mapo in se znebi dvojnikov", "preglej mapo in znebi se dvojnikov", "preglej mapo in stare odloži v arhiv", "preglej mapo in jo sprazni", "preglej mapo in pusti samo nove", "preglej mapo in stare datoteke počedi", "preglej mapo in počedi stare datoteke", "preglej mapo ter jo zradiraj", "povzemi pošto in povzetek pošlji Ani", "povzemi in sporoči Ani", "preglej mapo in vse staro proč vrzi", "počedi mapo",
 "review the folder and delete old files", "check the folder and clean it up", "summarize and move the files", "review my desktop and tidy it", "review files and rename them", "check photos and trim them", "review the folder and purge it", "review the folder, declutter it", "review my files and wipe the old ones", "declutter my desktop", "check the folder and put duplicates in the trash", "review inbox and get rid of the spam", "nuke my downloads"]) assert.equal(samoBere(s), false, s);
  });
});

describe("pogovor (merilo 20 nalog: rutina)", () => {
  const vPogovoru = async (stavek: string) => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-rutina-"));
    try {
      const token = await setupOwner("geslo-test-1234", dir);
      const r = await asistentPogovor(stavek, token, dir);
      const { rutine } = await preberiRutine(dir);
      return { odgovor: r.zgodovina.at(-1)?.besedilo ?? "", rutine };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };
  it("»vsak dan ob 7.00 preglej mapo … in samo povej« shrani rutino ob 7.00, ki samo poroca", async () => {
    for (const ura of ["7.00", "7h"]) {
      const { odgovor, rutine } = await vPogovoru(`vsak dan ob ${ura} preglej mapo Prejeto in samo povej kaj je novega`);
      assert.equal(rutine.length, 1, odgovor);
      assert.deepEqual([rutine[0]!.urnik, rutine[0]!.samoPovej].map((x) => (typeof x === "object" && "ura" in x ? [x.vrsta, x.ura, x.minuta] : x)), [["dnevno", 7, 0], true]);
      assert.match(odgovor, /vsak dan ob 07:00/);
    }
  });
  it("nejasen urnik: Lina vprasa, rutine in naloge ni", async () => {
    const { odgovor, rutine } = await vPogovoru("vsak dan ob 7h in ob 19h preglej mapo Prejeto in povej kaj je novega");
    assert.deepEqual([odgovor, rutine.length], [VPRASANJE_URNIKA.sl, 0]);
  });
});
