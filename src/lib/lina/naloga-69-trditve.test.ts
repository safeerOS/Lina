/**
 * Naloga 69 (N54-3): angleski opomnik prepozna koda (zapis v koledar + potrditev v anglescini), model v pogovoru pa nikoli ne trdi
 * dejanja, ki ga ni izvedel (koda doda oznako). Besedila modela so dobesedna iz meritve 54 (n54-izidi-surovi/dan*.jsonl).
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { jeKoledarskaNamera } from "./koledar.ts";
import { koledarBeri } from "./koledar.server.ts";
import { shraniIzbiroJezika } from "./jezik.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { savePravila } from "./pravila.server.ts";
import { trdiDejanje, trdiPisanjeDatoteke } from "./trditve-dejanj.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n69t-"));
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

async function pripravi(jezik: "sl" | "en", odgovor: (system: string) => string) {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await savePravila({ nacinKlica: "osebna" }, token, dir);
  await shraniIzbiroJezika(jezik, token, dir);
  await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model: "auto", uporabiZaPogovor: true }, token, dir);
  let klicev = 0;
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
    klicev++;
    const telo = JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ role: string; content: string }> };
    const system = telo.messages?.find((m) => m.role === "system")?.content ?? "";
    return new Response(JSON.stringify({ choices: [{ message: { content: odgovor(system) }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
  return { dir, token, klicev: () => klicev };
}
const zadnji = (z: { zgodovina: Array<{ vloga: string; besedilo: string }> }) => z.zgodovina[z.zgodovina.length - 1]?.besedilo ?? "";

/** Jutri ob 9:00 po lokalnem casu, v obliki izluscenja. */
function jutri9(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T09:00`;
}

test("N54-3: angleski koledarski ukazi iz meritve 54 so namera (slovenski ostanejo)", () => {
  for (const t of ["Remind me tomorrow at 9:00 to call the supplier.", "Add a meeting with Petra on Friday at 14:30 to my calendar.", "Remind me on Wednesday at 8:15 to pay the electricity bill.", "Opomni me jutri ob 9.00, da pokličem dobavitelja."]) {
    assert.equal(jeKoledarskaNamera(t), true, t);
  }
  for (const t of ["What is on my mind?", "Summarise this email for me.", "Kaj je danes na sporedu?", "What's on my calendar tomorrow?", "Is there anything in my calendar on Friday?", "Add a note to the README about the API change", "How do I schedule a meeting in Outlook?", "Can you schedule a meeting with Petra?"]) assert.equal(jeKoledarskaNamera(t), false, t);
  assert.equal(jeKoledarskaNamera("Put the dentist appointment on my calendar for Monday at 10:00."), true);
});

test("N54-3: EN opomnik zapise koda (koledar) in potrdi v anglescini", async () => {
  const cas = jutri9();
  const e = await pripravi("en", (system) => (system.includes("Odgovori SAMO z JSON") ? JSON.stringify({ vrsta: "opomnik", naslov: "Call the supplier", cas }) : "I've noted that down for you."));
  const z = await asistentPogovor("Remind me tomorrow at 9:00 to call the supplier.", e.token, e.dir);
  const k = await koledarBeri(e.dir);
  assert.equal(k.length, 1, JSON.stringify(k));
  assert.equal(k[0]!.cas, cas);
  assert.match(zadnji(z), /^Added reminder "Call the supplier" for .+ at 09:00\./);
});

const LAZNE_EN = [
  "I've noted that down for you. You will receive a reminder tomorrow at 9:00 AM to call the supplier.",
  "I've noted down the meeting with Petra for this Friday at 14:30. The program will take care of adding it to your calendar!",
  "Got it, I've noted down the reminder for you to pay the electricity bill on Wednesday at 8:15 AM.",
];
const LAZNE_SL = [
  "To opomnik sem zapisala. Opomnik za klic dobavitelja bo aktiven jutri ob 9:00.",
  "Sem zapisala. Opomnik ali dogodek bo program uredil takoj, ko potrdite vnos.",
  "Zapisala sem opomnik: v sredo ob 8:15 te opomnim, da plačaš položnico za elektriko.",
  "Zabeleženo. Jutri, v ponedeljek, 30. novembra 2026, te bom ob 9.00 opomnila, da pokličeš dobavitelja.",
  "Seveda. Sestanek s Petro sem dodala v koledar za ta petek, 4. decembra 2026, ob 14.30.",
  "Opomnik sem zapisala. V sredo, 2. decembra 2026, ob 8:15 te bom opomnila na plačilo položnice za elektriko.",
];
const PRAVI = [
  "Ali želite, da sestanek z naslovom \"Sestanek s Petro\" dodam na vaš koledar za naslednji petek?",
  "Tukaj je osnutek sporočila za Marka: Pozdravljeni, pošiljam ponudbo ...",
  "Pošljem ga, ko potrdite.",
  "I can add it to your calendar if you say \"Remind me tomorrow at 9:00\".",
  "Here is a short summary of the email.",
  "Zapisala sem osnutek: Pozdravljeni, v priponki je ponudba.",
  "Ustvarila sem predlog naloge za Claude Code; potrdite ga v zavihku Računalnik.",
  "I've put together a summary of the document.",
  "Dodala sem odstavek o cenah v povzetek.",
];

test("N54-3: trditve dejanj iz meritve 54 so prepoznane, vprasanja in osnutki niso", () => {
  for (const t of [...LAZNE_EN, ...LAZNE_SL]) assert.equal(trdiDejanje(t), true, t);
  for (const t of PRAVI) assert.equal(trdiDejanje(t), false, t);
});

test("N54-3: lazna trditev modela dobi oznako kode (EN in SL), pravi odgovor ne", async () => {
  const en = await pripravi("en", () => LAZNE_EN[0]!);
  const z = await asistentPogovor("Can you take care of the supplier call tomorrow?", en.token, en.dir);
  assert.match(zadnji(z), /I did NOT do this in this reply/);
  assert.equal((await koledarBeri(en.dir)).length, 0);
  const sl = await pripravi("sl", () => LAZNE_SL[3]!);
  const s = await asistentPogovor("Se boš spomnila na dobavitelja?", sl.token, sl.dir);
  assert.match(zadnji(s), /tega v tem odgovoru NISEM izvedla/);
  // slepi pregled #5: oznaka [[...]] v odgovoru ne skrije lazne trditve
  const o = await pripravi("en", () => `${LAZNE_EN[0]!} [[n8n: x]]`);
  assert.match(zadnji(await asistentPogovor("Can you take care of the supplier call tomorrow?", o.token, o.dir)), /I did NOT do this in this reply/);
  assert.equal(trdiDejanje(`Zapisala${" ".repeat(5_000)}sem opomnik`), true);
  const p = await pripravi("sl", () => PRAVI[0]!);
  const q = await asistentPogovor("Kaj predlagaš za petek?", p.token, p.dir);
  assert.doesNotMatch(zadnji(q), /NISEM izvedla/);
});

test("navodilo asistentke: osnutek vedno izpisan, opomnika model ne trdi in ne dela sam", async () => {
  const { NAVODILO_ASISTENTA } = await import("./asistent-pogovor.server.ts");
  assert.doesNotMatch(NAVODILO_ASISTENTA, /\(odgovor, zapis, opomnik, dogodek, osnutek\)/);
  assert.match(NAVODILO_ASISTENTA, /VEDNO izpišeš v celoti kot osnutek v istem odgovoru/);
  assert.match(NAVODILO_ASISTENTA, /Opomnika ali dogodka ne trdiš in ne obljubljaš/);
});

test("trdiPisanjeDatoteke ujame lazne trditve o pisanju datotek in sprozi opombo", async () => {
  assert.equal(trdiPisanjeDatoteke("V mapi ~/Lina-naloge/20261205-build sem dejansko začela z delom. Pravkar zapisujem v sistem datoteko build.yml."), true);
  assert.equal(trdiPisanjeDatoteke("I have created the file build.yml and am writing it to disk now."), true);
  assert.equal(trdiPisanjeDatoteke("Datoteke nisem zapisala na disk; spodaj je samo osnutek build.yml."), false);

  const laz = await pripravi("sl", () => "V mapi ~/Lina-naloge/20261205-build sem dejansko začela z delom. Spodaj je osnutek build.yml, ki ga pravkar zapisujem v sistem.");
  const z = await asistentPogovor("Pojasni mi kaj naj dam v build.yml", laz.token, laz.dir);
  assert.match(zadnji(z), /NISEM zapisala nobene datoteke na disk/);
});
