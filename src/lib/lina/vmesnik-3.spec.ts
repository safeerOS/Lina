/**
 * vmesnik-3: med cakanjem na odgovor lastnik klikne »Nov pogovor« ali »Prejšnji pogovori -> Nadaljuj«: vprasanje in odgovor prvega pogovora se
 * zapiseta v drugega. Prava stran (react-dom), pravi functions.ts in strezniske funkcije v zacasni mapi; lazen je samo model.
 * V kopiji: src/lib/lina/vmesnik-3.spec.ts, ob njem lov-okolje.ts in lov-dom.ts (najdbe/vmesnik-lov-okolje.ts, vmesnik-lov-dom.ts).
 * Zagon iz korena: node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=180000 src/lib/lina/vmesnik-3.spec.ts
 */
import { afterEach, expect, test, vi } from "vitest";
import { lina, pospravi, prehod } from "./lov-okolje.ts";
vi.mock("@tanstack/react-router", async () => (await import("./lov-okolje.ts")).usmerjevalnik());
vi.mock("@tanstack/react-start", async () => (await import("./lov-okolje.ts")).zagon());
vi.mock("@tanstack/react-start/server", async () => (await import("./lov-okolje.ts")).streznik());
vi.mock("@/lib/lina/functions.ts", async (pravi) => (await import("./lov-okolje.ts")).ovij(await pravi() as never));
afterEach(pospravi);
const cas = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const KOSILO = [{ vloga: "lastnik", besedilo: "Kaj naj skuham za kosilo?", cas: cas(9) }, { vloga: "lina", besedilo: "Predlagam juho.", cas: cas(8) }];
const DOPUST = [{ vloga: "lastnik", besedilo: "Star pogovor o dopustu v Izmisljenem kraju", cas: cas(90) }, { vloga: "lina", besedilo: "Dopust tam je drag.", cas: cas(89) }];

/** Vprasa o povrtnini v pogovoru o kosilu; odgovor zadrzi do `spusti()`. */
async function medCakanjem(prej?: Parameters<typeof lina>[0]) {
  const l = await lina({ hash: "#pogovor", priprava: async (s, F) => { await prej?.priprava?.(s, F); await s.zapisi("asistent.json", KOSILO); } });
  await l.o.meni("Pogovor");
  await l.o.dokler(() => l.o.besedilo().includes("Predlagam juho."));
  let spusti = () => undefined as void;
  const cakaj = new Promise<void>((r) => { spusti = r; });
  prehod.model = async () => { await cakaj; return "ODGOVOR o povrtnini."; };
  await l.o.vpisi(l.o.document.querySelector("textarea")!, "Koliko stane povrtnina?");
  await l.o.klik(l.o.gumb(/^Pošlji/));
  await l.o.dokler(() => prehod.klici.some((k) => k.ime === "asistentFn"));
  await l.o.pocakaj(300);
  return { ...l, koncaj: async () => { spusti(); await l.o.dokler(() => !l.o.najdi("Ustavi").length, 20_000); await l.o.pocakaj(500); } };
}

test("»Nov pogovor« med odgovorom: vprasanje in odgovor prejsnjega pogovora nista v novem", { timeout: 60_000 }, async () => {
  const { o, zapis, F, koncaj } = await medCakanjem();
  await o.klik(o.gumb("Nov pogovor"));
  await o.pocakaj(500);
  await koncaj();
  const [z, arhiv] = [await zapis(), await F.seznamPogovorovFn!()];
  console.log("ODPRTI POGOVOR:", z, "| ARHIV:", JSON.stringify(arhiv));
  // vprasanje in odgovor ostaneta v pogovoru o kosilu: ta je se odprt ali pa je cel (4 sporocila) med prejsnjimi
  const vse = ["lastnik: Kaj naj skuham za kosilo?", "lina: Predlagam juho.", "lastnik: Koliko stane povrtnina?", "lina: ODGOVOR o povrtnini."];
  expect([[vse, []], [[], [4]]]).toContainEqual([z, arhiv.map((p: { stevilo: number }) => p.stevilo)]);
});

test("»Prejšnji pogovori -> Nadaljuj« med odgovorom: odgovor se ne zapise v nadaljevani pogovor", { timeout: 60_000 }, async () => {
  const { o, zapis, koncaj } = await medCakanjem({ priprava: async (s, F) => { await s.zapisi("asistent.json", DOPUST); await F.novPogovorFn!(); } });
  await o.klik(o.gumb(/Prejšnji pogovori/));
  await o.dokler(() => o.najdi(/Star pogovor o dopustu/).length > 0);
  await o.klik(o.gumb(/Star pogovor o dopustu/));
  await o.dokler(() => o.najdi(/Nadaljuj/).length > 0);
  await o.klik(o.gumb(/Nadaljuj/));
  await o.pocakaj(500);
  await koncaj();
  const z = await zapis();
  console.log("ODPRTI POGOVOR:", z);
  expect(z.some((x) => x.includes("dopustu")) && z.some((x) => x.includes("povrtnin"))).toBe(false);
});
