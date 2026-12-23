/** Vprašanje po sporedu (0.2.64): koda odgovori sama le na stavek, v katerem pozna vsako besedo; drugo presodi ločeno vprašanje modelu, dneve pa preveri koda. */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { izberiModelPogovora, shraniKljucAsistentke, shraniLastniStreznik } from "./keys.server.ts";
import type { KlicModela } from "./orkestrator.server.ts";
import { vprasanjeDneva } from "./koledar.ts";
import { IME_SPOREDA, omenjaSpored, preveriSpored, sporedIzPogovora } from "./spored-iz-pogovora.server.ts";

const SREDA = new Date(2026, 11, 23, 8, 0);
/** Navadna sporočila, ki so v pregledih dobila dnevni spored namesto odgovora. */
const NAVADNA = [
  "imam kakšno obveznost, ki jo lahko odložim? daj mi nasvet", "imam kakšen dogodek, ki ga nočem zamuditi? pomagaj mi razmisliti, kaj je pomembno", "a imam kakšen sestanek preveč? mislim, da delam preveč",
  "ali imam kakšen termin pri zdravniku? ne spomnim se, ampak ne gledaj koledarja, samo svetuj, kako naj ga pokličem", "imam jutri kakšen dogodek na šoli? sama ne vem, vprašala bom učiteljico",
  "imam kakšen opomnik na telefonu, ki ga ne slišim, kaj naj naredim", "imam kakšen termin, ki ga lahko zamenjam z Ano? ne ve se, kdo ima kaj", "what is on the agenda of a typical board meeting", "what is the schedule of a typical marathon training",
  "what is my schedule supposed to look like for a newborn", "show my calendar app settings, where are they", "kaj imam jutri zvečer za večerjo", "kaj imam rad na pici?", "moj dan se začne ob šestih, kako naj ga bolje organiziram",
  "kaj me čaka v Parizu, če grem aprila", "kaj je v koledarju maja običajno praznik", "moj urnik v službi je zmeden, daj mi nasvet, kako ga razporediti", "pregled dneva v šoli: pišem esej o tem", "jutri imam sestanek", "a imam jutri sestanek", "what is today?",
  "kaj naj naredim jutri", "moj dan je bil super", "imam sestanek v petek popoldne", "koliko dni ima teden", "sestanek jutri", "moj sestanek jutri", "napiši Ani, kaj imam jutri", "imam sestanek jutri, kaj naj naredim", "za jutri imam sestanek, kaj naj naredim najprej", "ali imam jutri sestanek? kaj naj naredim", "koliko sestankov naj imam jutri", "what do I have to do tomorrow", "what's on the agenda today for me", "show my day plan",
  "what is my plan for the week", "any plans tomorrow with David", "kaj imam jutri, kar bi lahko odpovedal", "kaj imam petek-zabava", "kaj imam jutri za domov", "kaj imamo jutri", "danes zvečer", "kaj je na programu danes zvečer", 
];
const model = (argumenti: Record<string, unknown> | null, klici: string[] = []): (() => KlicModela) => () => async (sporocila) => {
  klici.push(sporocila.map((m) => (m.vloga === "uporabnik" ? m.besedilo : "")).join("\n"));
  if (!argumenti) throw new Error("ni odgovora");
  return { ok: true, besedilo: "", klici: [{ id: "1", ime: IME_SPOREDA, argumenti }], usage: { vhod: 0, izhod: 0 }, razlogKonca: "orodja" } as unknown as Awaited<ReturnType<KlicModela>>;
};
const spored = (s: string, a: Record<string, unknown> | null, klici?: string[], kdaj = SREDA) => sporedIzPogovora(s, kdaj, model(a, klici), new AbortController().signal);
const da = (od: string, do_ = od) => ({ drugo: false, spored: true, od, do: do_ });

describe("vprašanje po sporedu", () => {
  it("koda sama ne prestreže navadnega sporočila", () => {
    for (const s of NAVADNA) assert.equal(vprasanjeDneva(s, SREDA), null, s);
  });
  it("dolgo ponavljanje istih besed ne zamrzne Line", () => {
    const glave = ["kaj imam", "kaj me caka", "kaj je", "what do i have", "moj urnik", "a"], besede = ["in", "v", "za", "ta", "jutri", "on", "naslednji", "petek", "kaj", "je", "imam", "sporedu", "14.", "?", ","];
    const od = process.cpuUsage();
    for (const g of glave) for (const b of besede) for (const n of [28, 20_000]) for (const konec of ["", " x"]) {
      const s = `${g} ${`${b} `.repeat(n)}${konec}`;
      vprasanjeDneva(s, SREDA);
      omenjaSpored(s);
    }
    const { user, system } = process.cpuUsage(od);
    assert.ok((user + system) / 1000 < 3000, `${(user + system) / 1000} ms`);
  });
  it("navadno sporočilo gre po »ne« presoje naprej, tudi kadar vsebuje »kaj imam« ali »moj dan«", async () => {
    for (const s of NAVADNA) assert.equal(await spored(s, { drugo: true, spored: false }), null, s);
  });
  it("pogovorna oblika dobi dneve iz presoje; model dobi samo lastnikov stavek in današnji dan", async () => {
    for (const [s, a, d] of [
      ["kva mam jutr na sporedu", da("2026-12-24"), [1]], ["sm v cetrtk popoldne kej zaseden", da("2026-12-24"), [1]], ["Sem v ponedeljek dopoldne prosta?", da("2026-12-28"), [5]], ["Kako je videti moj teden?", da("2026-12-21", "2026-12-27"), [0, 1, 2, 3, 4]],
      ["cau, zanima me ce mam 14. januarja kej napisan", da("2027-01-14"), [22]], ["am i free thursday afternoon", da("2026-12-24"), [1]], ["Evening! Quick rundown of tomorrow morning's appointments?", da("2026-12-24"), [1]],
      ["Ker načrtujem izlet z družino, bi rad vedel, kaj je v koledarju za naslednji vikend.", da("2027-01-02", "2027-01-03"), [10, 11]],
    ] as const) {
      const klici: string[] = [];
      assert.deepEqual(await spored(s, a, klici), d, s);
      assert.deepEqual(klici, [`DANES JE sreda, 2026-12-23.\nLASTNIKOVO SPOROČILO:\n${JSON.stringify(s)}`]);
    }
  });
  it("presojo dobijo tudi kratka vprašanja brez glagola", () => {
    for (const s of ["ali imam jutri kaj v koledarju", "imam jutri kakšen sestanek", "kakšen je moj dan danes", "do I have anything the day after tomorrow", "any meetings today", "what's tomorrow looking like", "povzemi mi moj teden", "povzemi mi jutrišnji dan", "when is my first meeting tomorrow", "sporoči mi urnik za jutri", "hey lina whats on tomorrow", "anything planned for next weekend?", "busy day tomorrow or not?", "schedule for sunday pls", "do i have any appointmets on the 3rd", "Could I trouble you for a list of everything I've got on New Year's Eve?", "kaj je na vrsti pojutrišnjem", "am i free on the 30th?", "ob kerih se mi jutri zacne prvi termin", "my schedule for next week pls", "how does my Tuesday look", "New Year's Day, do I have anything at all?", "Dober večer, kaj je še danes do noči na programu?"]) assert.equal(omenjaSpored(s), true, s);
  });
  it("sporočila brez časa in koledarja modela ne vprašajo", async () => {
    for (const s of ["napiši mi pesem o morju", "kako skuham jajca v ponvi", "What day is Christmas on this year?", "kateri koledar je najboljši?", "kdaj jutri vzide sonce?", "opomni me jutri ob 9 na zdravnika", "kopiraj cv.pdf na namizje", "hvala, to je vse", "x".repeat(300) + " kaj imam jutri v koledarju"]) {
      const klici: string[] = [];
      assert.deepEqual([omenjaSpored(s), await spored(s, da("2026-12-24"), klici), klici], [false, null, []], s);
    }
  });
  it("neuporaben ali napačen odgovor modela ne pokaže napačnega dne", () => {
    const s = "a mam v petek kej v koledarju";
    for (const a of [null, {}, { spored: true }, { drugo: false }, { drugo: true, spored: true, od: "2026-12-25", do: "2026-12-25" }, { drugo: false, spored: false }, { drugo: "false", spored: "true", od: "2026-12-25", do: "2026-12-25" },
      da(""), da("jutri"), da("2026-13-45"), da("2026-12-25", "2026-12-24"), da("2026-12-20", "2026-12-22"), da("2026-12-25", "2027-12-25"), da("2029-01-01"), da("2026-12-24"), da("2027-01-01"), { drugo: false, spored: true }]) assert.equal(preveriSpored(s, a, SREDA), null, JSON.stringify(a));
    // brez dneva, ki bi ga koda poznala, drži meja: največ mesec dni skupaj in leto naprej
    for (const [od, do_, izid] of [["2027-01-01", "2027-02-05", null], ["2027-12-23", "2027-12-26", null], ["2026-12-31", "2026-12-31", [8]]] as const) assert.deepEqual(preveriSpored("a mam na silvestrovo kej vpisanga", da(od, do_), SREDA), izid, od);
    assert.deepEqual(preveriSpored(s, da("2026-12-25"), SREDA), [2]);
    assert.equal(preveriSpored(s, { drugo: true, spored: false }, SREDA), "ni");
    assert.deepEqual(preveriSpored("kaj me čaka naslednji petek pri meni v pisarni", da("2027-01-01"), SREDA), [9], "»naslednji petek« je lahko tudi čez en teden");
    for (const [s2, od, izid] of [["kolk sestankov mam v sredo", "2026-12-30", [7]], ["kolk sestankov mam v sredo", "2026-12-23", [0]], ["kolk sestankov mam danes", "2026-12-30", null], ["kaj mam v petek", "2027-01-01", null], ["kaj pa nasledn vikend, mam ze kej", "2027-01-02", [10]],
      ["A sem v soboto, drugega januarja, frej?", "2027-01-02", [10]], ["Čez štirinajst dni, v sredo, a imam takrat že kaj?", "2027-01-06", [14]], ["A sem v soboto, drugega januarja, frej?", "2027-01-03", null], ["a sem v soboto frej?", "2027-01-02", null], ["a imam danes, 23. 12., kaj?", "2026-12-24", null]] as const) assert.deepEqual(preveriSpored(s2, da(od), SREDA), izid, `${s2} ${od}`);
    assert.deepEqual(preveriSpored("od ponedeljka do srede, kolk sestankov mam", da("2026-12-28", "2026-12-30"), SREDA), [5, 6, 7]);
    for (const [od, do_] of [["2026-12-24", "2026-12-26"], ["2026-12-28", "2026-12-29"], ["2026-12-29", "2026-12-30"]] as const) assert.equal(preveriSpored("od ponedeljka do srede, kolk sestankov mam", da(od, do_), SREDA), null, od);
    assert.deepEqual(preveriSpored("jutri grem na pot, kaj vse mam zapisano do konca tedna", da("2026-12-23", "2026-12-27"), SREDA), [0, 1, 2, 3, 4], "povedani dan je del obdobja");
  });
  it("brez odgovora modela velja samo oblika iz 0.2.63", async () => {
    assert.deepEqual(await spored("Kaj imam jutri v službi, da se pripravim?", null), [1]);
    assert.deepEqual(await spored("kaj me čaka v službi", null), [0]);
    assert.equal(await spored("sem v petek kaj zaseden?", null), null);
    assert.deepEqual(await sporedIzPogovora("Kaj imam jutri v službi?", SREDA, () => { throw new Error("ni modela"); }, new AbortController().signal), [1]);
  });
});

describe("ločena vprašanja modelu v zasebnih načinih", () => {
  // presoja naročila, urnik in spored so svoji klici: dobijo samo lastnikov stavek, ob »nikoli« z lokalnim modelom pa oblaka ne vprašajo
  for (const nacin of ["samodejno", "nikoli", "vprasaj"] as const) for (const lokalni of [false, true]) it(`${nacin}, ${lokalni ? "z lokalnim" : "brez lokalnega"}: zasebni pogovor ne gre zraven`, async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-spored-")), prej = { HOME: process.env.HOME, LINA_DATA: process.env.LINA_DATA }, praviFetch = globalThis.fetch;
    Object.assign(process.env, { HOME: path.join(root, "h"), LINA_DATA: root });
    try {
      for (const m of ["Dokumenti", "Slike"]) await mkdir(path.join(root, "h", m), { recursive: true });
      const token = await setupOwner("geslo-test-1234", root), zahteve: Array<{ orodje: string; lokalno: boolean; telo: string }> = [];
      let vPogovoru = 0;
      await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
      await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
      if (lokalni) await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: false }, token, root);
      if (nacin !== "samodejno") await writeFile(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {}, ...(nacin === "nikoli" ? { zasebnoLokalno: true } : { vprasajZasebno: true }) }));
      globalThis.fetch = (async (u: unknown, init?: RequestInit) => {
        const telo = String(init?.body ?? ""), orodje = /"name":"(presoja_narocila|razberi_urnik|vprasanje_o_sporedu)"/.exec(telo)?.[1];
        if (!orodje && telo.includes("ZASEBNO")) vPogovoru++;
        if (orodje) zahteve.push({ orodje, lokalno: String(u).includes("127.0.0.1"), telo });
        return new Response(JSON.stringify({ choices: [{ message: { content: "Navaden odgovor." }, finish_reason: "stop" }] }), { status: 200 });
      }) as typeof fetch;
      for (const [stavek, orodje] of [["a mi lahko poves kva mam jutr zvecer v koledarju", "vprasanje_o_sporedu"], ["vsak drugi dan zjutri mi povej novice", "razberi_urnik"], ["iz dokumentov v slike mi skopiri pismo pa cenik, racun pust pr mir", "presoja_narocila"]] as const) {
        await writeFile(path.join(root, "asistent.json"), JSON.stringify([{ vloga: "lastnik", besedilo: "Preberi ZASEBNO.\n📎 izvid.txt", cas: new Date(Date.now() - 9000).toISOString() }, { vloga: "lina", besedilo: "V izvidu piše ZASEBNO.", izPriponke: true, cas: new Date(Date.now() - 8000).toISOString() }]));
        zahteve.length = 0;
        await asistentPogovor(stavek, token, root);
        const te = zahteve.filter((z) => z.orodje === orodje);
        assert.ok(te.length > 0, `${orodje} je bil vprašan`);
        for (const z of zahteve) assert.ok(!z.telo.includes("ZASEBNO"), `${z.orodje}: brez zasebnega`);
        if (nacin !== "samodejno" && lokalni) assert.deepEqual(zahteve.filter((z) => !z.lokalno).map((z) => z.orodje), [], "samo lokalno");
      }
      if (nacin === "samodejno") assert.ok(vPogovoru > 0, "zgodovina je bila res v pogovoru");
    } finally {
      globalThis.fetch = praviFetch;
      for (const [k, v] of Object.entries(prej)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
    }
  });
});
