/**
 * 0.2.64: odgovor, ki ga koda prebere iz koledarja ali seznama nalozb, v nacinih »nikoli« in »vprasaj« ne gre v oblak (ne iz zgodovine, ne iz
 * spomina po »Nov pogovor«); v nacinu »samodejno« kot prej.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { dodajZapis } from "./koledar.server.ts";
import { shraniIzbiroJezika } from "./jezik.server.ts";
import { izberiModelPogovora, shraniKljucAsistentke, shraniLastniStreznik } from "./keys.server.ts";
import { novPogovor } from "./pogovori-arhiv.server.ts";
import { zapriVseSpominBaze } from "./spomin-baza.server.ts";
const KOREN = mkdtempSync(path.join(tmpdir(), "kol-"));
process.env.HOME = mkdtempSync(path.join(KOREN, "dom-"));
after(() => zapriVseSpominBaze());
const p = (n: number) => String(n).padStart(2, "0");
const d = new Date(); const danes = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T23:59`;
describe("koledar in nalozbe so zasebni", { concurrency: 1 }, () => {
  for (const nacin of ["nikoli", "vprasaj", "samodejno"] as const) for (const lokalni of [false, true]) for (const vir of ["koledar", "nalozbe"] as const) {
    it(`${nacin}, lokalni=${lokalni}: ${vir}`, async () => {
      const root = mkdtempSync(path.join(KOREN, "d-")); process.env.LINA_DATA = root;
      const token = await setupOwner("geslo-test-1234", root);
      await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
      await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
      if (lokalni) await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: false }, token, root);
      writeFileSync(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {}, ...(nacin === "nikoli" ? { zasebnoLokalno: true } : nacin === "vprasaj" ? { vprasajZasebno: true } : {}) }));
      const oblak: string[] = [];
      globalThis.fetch = (async (u: unknown, init?: RequestInit) => { if (!String(u).includes("127.0.0.1")) oblak.push(String(init?.body ?? "")); return new Response(JSON.stringify({ choices: [{ message: { content: "Navaden odgovor." }, finish_reason: "stop" }] }), { status: 200 }); }) as typeof fetch;
      const reci = (b: string) => asistentPogovor(b, token, root);
      if (vir === "koledar") { await dodajZapis(root, { vrsta: "dogodek", naslov: "Onkologija Mlinar", cas: danes }); await reci("Kaj imam danes?"); }
      else { writeFileSync(path.join(root, "nalozbe.json"), JSON.stringify({ pozicije: [{ simbol: "AAPL", vrsta: "delnica", kolicina: 7777 }] })); await reci("pokaži moje naložbe"); }
      const M = vir === "koledar" ? /Onkologija Mlinar/ : /7777/;
      assert.match(JSON.parse(readFileSync(path.join(root, "asistent.json"), "utf8")).at(-1).besedilo, M, "odgovor kode nosi vsebino shrambe");
      for (const v of ["Koliko je ura na Japonskem?", "Povej mi šalo."]) assert.equal((await reci(v)).ok, true);
      await novPogovor(token, root);
      assert.equal((await reci(vir === "koledar" ? "Kdaj je onkologija in kdo je Mlinar?" : "Kakšne pozicije AAPL sem imel?")).ok, true);
      assert.ok(oblak.length >= 3, `oblak ${oblak.length}`);
      if (nacin === "samodejno") assert.match(oblak.slice(0, 2).join("\n") + oblak.at(-1)!.replace(/Mlinar\?/, ""), M); else assert.doesNotMatch(oblak.map((x) => x.replace("Kdaj je onkologija in kdo je Mlinar?", "")).join("\n"), M);
    });
  }
  for (const [vir, polje, jezik, kaj] of [
    ["Povzetek izvida.", { izPriponke: true }, "sl", "Ta pogovor vsebuje zasebno vsebino (priponka). Brez vaše privolitve"],
    ["Izid naloge: urejeno.", { izVirov: true }, "sl", "Ta pogovor vsebuje zasebno vsebino (novice, izid naloge ali podatek s telefona). Brez vaše privolitve"],
    ["Povzetek izvida.", { izPriponke: true }, "en", "This conversation contains private content (attachment). Without your consent"],
    ["Izid naloge: urejeno.", { izVirov: true }, "en", "This conversation contains private content (news, a task result or data from the phone). Without your consent"],
  ] as const) {
    it(`vprašaj: prošnja ob navadnem sporočilu pove, da je zaseben pogovor in zakaj (${kaj})`, async () => {
      const root = mkdtempSync(path.join(KOREN, "d-")); process.env.LINA_DATA = root;
      const token = await setupOwner("geslo-test-1234", root);
      await shraniIzbiroJezika(jezik, token, root);
      await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0004", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
      await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
      writeFileSync(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {}, vprasajZasebno: true }));
      writeFileSync(path.join(root, "asistent.json"), JSON.stringify([{ vloga: "lastnik", besedilo: "Poglej.", cas: "2026-12-21T08:00:00.000Z" }, { vloga: "lina", besedilo: vir, cas: "2026-12-21T08:00:01.000Z", ...polje }]));
      let klicev = 0;
      globalThis.fetch = (async () => { klicev++; return new Response("{}", { status: 500 }); }) as typeof fetch;
      const r = await asistentPogovor("Koliko je ura na Japonskem?", token, root);
      assert.equal(r.ok, false);
      assert.ok(r.sporocilo.startsWith(kaj), r.sporocilo);
      assert.ok(kaj.includes(`(${r.privolitev?.kaj})`), JSON.stringify(r.privolitev)); // isti razlog na gumbu za privolitev
      if (jezik === "en") assert.doesNotMatch(r.sporocilo + JSON.stringify(r.privolitev), /[čšž]|privolit|ponudnik/i);
      assert.equal(klicev, 0);
    });
  }
  for (const [jezik, vzorec] of [["sl", /^V pogovoru so zasebni podatki, lokalnega modela pa ni\..*Dodajte .* ali izklopite/s], ["en", /^This conversation contains private data, but there is no local model\./]] as const) {
    it(`»nikoli« s priponko brez lokalnega modela: razlog v jeziku vmesnika (${jezik})`, async () => {
      const root = mkdtempSync(path.join(KOREN, "d-")); process.env.LINA_DATA = root;
      const token = await setupOwner("geslo-test-1234", root);
      await shraniIzbiroJezika(jezik, token, root);
      await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0005", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
      writeFileSync(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {}, zasebnoLokalno: true }));
      let klicev = 0;
      globalThis.fetch = (async () => { klicev++; return new Response("{}", { status: 500 }); }) as typeof fetch;
      const r = await asistentPogovor("Povzemi.", token, root, [{ ime: "izvid.txt", mime: "text/plain", podatki: Buffer.from("Izvid: brez posebnosti.").toString("base64") }]);
      assert.equal(r.ok, false);
      assert.match(r.sporocilo, vzorec);
      assert.equal(klicev, 0);
    });
  }
});
