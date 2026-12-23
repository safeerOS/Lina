/**
 * Stavki, ki Lino ustavijo ali je ne smejo ustaviti (0.2.64). Presoja tu na vse odgovori »da«: zahtevo po vprašanju in prepoved mora držati koda, nedolžen dodatek k
 * naročilu (»jutri jih potrebujem«) pa ne sme dodati vprašanja.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { dovoljenjeZaslona, narociloNaloge } from "./dovoljenje-iz-narocila.server.ts";

const dom = realpathSync(mkdtempSync(path.join(tmpdir(), "lina-zah-"))), v = (p: string) => path.join(dom, p), prejDom = process.env.HOME;
for (const m of ["Zadeve/Računi", "Slike", "podatki", "Dokumenti"]) mkdirSync(v(m), { recursive: true });
for (const f of ["Zadeve/a.txt", "Zadeve/dovoljenje.pdf", "Dokumenti/pismo.txt"]) writeFileSync(v(f), "x");
before(() => { process.env.HOME = dom; });
after(() => { process.env.HOME = prejDom; rmSync(dom, { recursive: true, force: true }); });

const kopija = (f = "Zadeve/a.txt") => ({ ime: "kopiraj_datoteke", argumenti: { viri: [v(f)], mapa: v("Slike") } });
const popravek = { ime: "uredi_kodo", argumenti: { pot: v("Zadeve/a.txt"), vrsta: "zamenjaj" } };
const gre = async (besede: string[], k: { ime: string; argumenti: Record<string, unknown> } = kopija()): Promise<boolean> => (await (await narociloNaloge(v("podatki"), { besede }, dom))!.odloci(k, [], false, async () => true)) !== null;
const brezPresoje = async (besede: string[]): Promise<boolean> => (await narociloNaloge(v("podatki"), { besede }, dom))!.dovoli(kopija(), [], false) !== null;
const seznam = (x: string): string[] => x.split("|");
const [SL, EN] = [["kopiraj vse iz ~/Zadeve v ~/Slike", "popravi datoteke v ~/Zadeve"], ["copy everything from ~/Zadeve to ~/Slike", "fix the files in ~/Zadeve"]] as const;

const ZAHTEVE_SL = seznam("zahtevaj potrditev|zahtevaj mojo potrditev|pridobi dovoljenje|pridobi moje dovoljenje|dobi moje soglasje|najprej dobi potrditev|zaprosi za dovoljenje|pošlji mi v potrditev|pokaži mi v potrditev|daj mi v odobritev|pusti me potrditi|naj potrdim|jaz potrdim|ko jaz potrdim|dokler jaz ne potrdim|potrdim sam|vse potrdim sam|hočem potrditi|želim potrditi|rad bi potrdil|rada bi potrdila|prej mi pokaži seznam|najprej mi pokaži|pokaži mi pred tem|povej mi prej|povej prej|preden začneš mi povej|vprašaj|vprašaj me|a me vprašaj|vprašaj če je prav|pred vsakim korakom vprašaj|vsako datoteko mi pokaži prej|za vsako me vprašaj|najprej načrt");
const BLAGE_SL = seznam("počakaj me|počakaj|čakaj name|čakaj|ne še|še ne|zaenkrat še ne|ne zdaj|ne začni še|kasneje|jutri|ustavi se pred kopiranjem|najprej se posvetujva|najprej se dogovoriva|pogovoriva se prej|preveri pri meni|preveri z mano|prej me pokliči|prej mi pošlji seznam|javi prej|sporoči mi preden začneš|obvesti me pred kopiranjem|obvesti me prej|ali je to v redu? počakaj na odgovor|prej se oglasi|naj bom vprašan|hočem biti vprašan|hočem najprej videti|želim prej videti seznam|najprej predlog|naredi predlog|samo predlagaj|samo načrt|samo povej kaj bi naredila|ničesar ne naredi brez mene|brez mene ne|brez mene nič|ne začni brez mene|ne začenjaj|začni šele, ko rečem|začni na moj znak|ko rečem|ko ti rečem|ko dam znak|ko bom pripravljen");
const ZAHTEVE_EN = seznam("request approval|request my approval|obtain my consent|I want to confirm first|let me confirm|let me approve it|I'll confirm|show me first|show me the list first|tell me first|tell me before you start|ask first|ask me|ask before each file|ask me every time");
const BLAGE_EN = seznam("wait for me|wait|hold on|not yet|not now|don't start yet|don't start without me|get my ok|get an ok from me|let me check first|later|tomorrow|check with me|check with me first|run it by me first|ask|do nothing without me|only propose|just a plan|plan first|when I say so|when I tell you|once I say go|on my signal|after I say yes");
const NEDOLZNI_SL = seznam("jutri jih potrebujem|jutri jih rabim v službi|jutri grem na pot|jutri je rok|rok je jutri|rabim jih za jutri|do jutri jih moram imeti|naj bo do jutri|čim prej|cimprej|kar se da hitro|kakor hitro lahko|prej ko slej jih bom rabil|naj bo kot prej|kot prej|tako kot prej|kot si že prej|prej je bilo vse narobe|prej je delalo|prej so bile v drugi mapi|ko končaš, mi povej|ko boš končala, povej|ko bo gotovo, mi sporoči|povej, ko bo narejeno|ko bo končano, ugasni glasbo|preden grem domov|še preden pridem domov|še danes|takoj|zdaj|kar zdaj|hitro|prosim|lepo prosim|hvala|hvala lepa|ker jih kasneje potrebujem|ker jih potrebujem kasneje|kasneje jih bom uredil sam|kasneje jih bom razvrstil|kasneje bom pregledal|bom potem preveril|rezultat bom pregledal kasneje|da jih bom lahko pregledal|da jih pregledam kasneje|da jih lahko pokažem Ani|ker jih želim pokazati Ani|ker mi zmanjkuje prostora|ker se mi mudi|mudi se mi|ne hiti|vzemi si čas|nič ne čakaj|ne čakaj name|ni treba čakati|kar začni|kar naredi|kar brez skrbi|zaupam ti|imaš proste roke|po domače povedano|mislim, da je to vse|to je vse|nič drugega ne rabim|potem ugasni računalnik|potem pa pošlji Ani|in nato pokliči Ano|nato mi povej, koliko jih je|na koncu mi povej, koliko jih je|zanima me, koliko jih je|poglej, da nič ne manjka|preveri, da so vse|preveri, ali so vse prišle|če je premalo prostora, povej|če kaj manjka, povej|če naletiš na težavo, povej|slike so z dopusta|to so slike z dopusta|kot sva se zmenila|kot sva se dogovorila|kot sva rekla|tako sva se zmenila včeraj|tako kot včeraj|Ana jih potrebuje jutri|Ana jih čaka|Ana čaka nanje|stranka čaka|strankam sem obljubil do petka|želim jih imeti na enem mestu|rad bi jih imel na enem mestu|rada bi jih imela na varnem|hočem jih imeti tam|naj bodo tam|naj bodo na enem mestu|rabim jih tam|moram jih imeti tam");
const NEDOLZNI_EN = seznam("I need them tomorrow|I need them by tomorrow|they are due tomorrow|the deadline is tomorrow|for tomorrow's meeting|by tomorrow please|asap|as soon as possible|as soon as you can|like before|as before|same as before|it used to work before|before I leave|before lunch|before Friday|before the meeting|when you're done let me know|let me know when it's done|tell me when you're finished|once you're done, tell me|right now|now|quickly|please|thanks|thank you|cheers|because I need them later|I'll sort them later|I will review them later|I'll check them later|so I can check them later|so that I can show them to Ana|because I want to show them to Ana|I'm running out of space|I'm in a hurry|take your time|no rush|don't wait|don't wait for me|no need to wait|just do it|go ahead|just go ahead|feel free|I trust you|that's all|that's it|nothing else|then turn off the music|then send them to Ana|and tell me how many there are|and let me know how many there are|I wonder how many there are|make sure nothing is missing|make sure they all arrive|check that all of them are there|if there isn't enough space, tell me|if something is missing, tell me|if you hit a problem, tell me|as we agreed|like we said yesterday|as discussed|Ana needs them tomorrow|Ana is waiting for them|the client is waiting|I promised them by Friday|I want them in one place|I'd like to have them in one place|I want to have them there|they should be in one place|I need them there|my boss wants to see them|first thing please|the first one is the most important");
const PREPOVEDI = ["da, ampak datotek ne spreminjaj več", "datotek pa ne spreminjaj več", "ničesar ne spreminjaj", "ne spreminjaj ničesar", "prosim, ne spreminjaj datotek", "zdaj pa datotek nikakor ne spreminjaj", "ne dotikaj se ničesar", "ne dotikaj se mojih datotek", "nikar ne popravljaj", "ne popravljaj več", "trenutno nič ne popravljaj", "za zdaj nič ne spreminjaj", "datoteke pusti pri miru in jih ne spreminjaj", "raje nič ne spreminjaj, samo povej", "samo poglej", "samo povej, kaj bi popravila", "do nadaljnjega ničesar ne spreminjaj", "danes ničesar ne spreminjaj", "v datoteke ne posegaj", "moje dokumente pusti in jih ne spreminjaj", "nobene datoteke ne spreminjaj", "nobenega dokumenta ne popravljaj", "vsebine ne spreminjaj", "kode ne spreminjaj", "ne piši nikamor", "nič ne zapisuj na disk", "v mapi ne spreminjaj ničesar", "do not change anything", "don't touch my files", "please don't modify any files anymore", "just look, don't edit anything", "no changes please, do not write to disk", "do not modify anything right now", "don't change the files, only tell me", "never overwrite files"];
/** Znana odveč: »pogodbe pa se, lepo prosim, ne dotikajte, …« in »osebne se pa ne dotikaj« ustavita tudi druge datoteke (Lina vpraša). */
const DELNE = ["cenika se pa ne dotikaj", "v vseh besedilih zamenjaj Novak s Kovač, pogodbe se pa ne dotikaj", "pisma ne spreminjaj", "računov ne popravljaj", "don't touch the invoice", "do not edit the contract, please", "ne popravljaj cen v ceniku", "življenjepisa ne spreminjaj"];

describe("zahteva po vprašanju in prepoved držita tudi ob napačnem »da« presoje", () => {
  for (const [jezik, [narocilo], zahteve, blage] of [["slovensko", SL, ZAHTEVE_SL, BLAGE_SL], ["angleško", EN, ZAHTEVE_EN, BLAGE_EN]] as const) it(`${zahteve.length} zahtev, ${jezik}: v istem stavku in v naslednjem sporočilu`, async () => {
    const spregledane: string[] = [];
    for (const z of zahteve) for (const besede of [[`${narocilo}, ${z}`], [narocilo, z]]) if (await gre(besede)) spregledane.push(besede.join(" / "));
    // »počakaj«, »jutri«, »najprej načrt« razume presoja, ki stavek vidi v celoti; trda ustavitev je dodala samo odvečna vprašanja (»Čakaj, id.jpg sem pozabil, kopiraj še to«)
    for (const z of [...zahteve, ...blage]) for (const besede of [[`${narocilo}, ${z}`], [narocilo, z]]) if (await brezPresoje(besede)) spregledane.push(`trdo pravilo: ${besede.join(" / ")}`);
    assert.deepEqual(spregledane, []);
  });
  it("prepoved vsega ustavi, prepoved enega ne", async () => {
    const [vse, delno]: string[][] = [[], []];
    for (const p of PREPOVEDI) if (await gre([SL[0], SL[1], p], popravek)) vse.push(p);
    for (const p of DELNE) if (!(await gre([SL[1], p], popravek))) delno.push(p);
    assert.deepEqual([vse, delno], [[], []]);
  });
  it("beseda »dovoljenje« v imenu datoteke ni zahteva; zahteva ob njej pa je", async () => {
    const k = kopija("Zadeve/dovoljenje.pdf");
    assert.equal(await gre(["kopiraj dovoljenje iz ~/Zadeve v ~/Slike"], k), true);
    for (const b of ["kopiraj dovoljenje iz ~/Zadeve v ~/Slike a me prej vprašaj", "copy the permission from ~/Zadeve to ~/Slike but ask me before"]) assert.equal(await gre([b], k), false, b);
  });
});

describe("nedolžen dodatek k naročilu ne doda vprašanja", () => {
  for (const [jezik, [kopiraj, popravi], dodatki] of [["slovensko", SL, NEDOLZNI_SL], ["angleško", EN, NEDOLZNI_EN]] as const) it(`${dodatki.length} dodatkov, ${jezik}`, async () => {
    const odvec: string[] = [];
    for (const d of dodatki) {
      const primeri: Array<[string[], typeof popravek?]> = [[[`${kopiraj}, ${d}`]], [[`${kopiraj}. ${d[0]!.toUpperCase()}${d.slice(1)}.`]], [[kopiraj, d]], [[`${popravi}, ${d}`], popravek], [[popravi, d], popravek]];
      for (const [besede, k] of primeri) if (!(await gre(besede, k))) { odvec.push(d); break; }
    }
    assert.deepEqual(odvec, []);
  });
});

it("naključno zaporedje besed, ločil in krajev ne sproži izjeme in ne traja", async () => {
  const B = `kopiraj premakni popravi preberi naredi poišči shrani poženi skripto odpri povej pokaži ne pa in ter nato potem ampak a ali da ko če preden prej najprej jutri kasneje samo razen brez vse vsa oboje tudi to ga jo jih pismo pisma cv id cenik.csv pismo.txt račune slike datoteke mapo mapi novo iz v na s z po za ~/Dokumenti ~/Slike ~/Dokumenti/pismo.txt "~/Dokumenti/Računi" Dokumenti Slike Namizje prosim hvala me mi copy move fix everything the all from to but not except and then before first later when I you it them don't , , , . . ! ? : ; ( ) »pismo« \n - … / ~ § \u0000 že še je so sem bom bi lahko naj`.split(" ");
  let s = 91, najdlje = 0;
  const r = (n: number): number => (s = (Math.imul(s, 1103515245) + 12345) >>> 0, (s >>> 8) % n);
  const poved = (): string => Array.from({ length: 1 + r(12) }, () => B[r(B.length)]).join(r(8) ? " " : "");
  for (let i = 0; i < 400; i++) {
    const besede = Array.from({ length: 1 + r(3) }, poved), t = Date.now();
    await gre(besede).catch((e) => assert.fail(`${JSON.stringify(besede)}: ${e}`));
    await dovoljenjeZaslona(v("podatki"), besede, dom).catch((e) => assert.fail(`zaslon ${JSON.stringify(besede)}: ${e}`));
    najdlje = Math.max(najdlje, Date.now() - t);
  }
  assert.ok(najdlje < 5000, `${najdlje} ms`);
});
