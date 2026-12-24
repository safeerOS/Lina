/**
 * vmesnik-4: Koledar in Imenik trdita »je prazen«, ko branje ni uspelo (seja je potekla ali se Lina ponovno zaganja); ze prebran koledar ob
 * neuspeli osvezitvi izgine. Prava stran (react-dom), pravi functions.ts in strezniske funkcije v zacasni mapi.
 * V kopiji: src/lib/lina/vmesnik-4.spec.ts, ob njem lov-okolje.ts in lov-dom.ts (najdbe/vmesnik-lov-okolje.ts, vmesnik-lov-dom.ts).
 * Zagon iz korena: node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=180000 src/lib/lina/vmesnik-4.spec.ts
 */
import { afterEach, expect, test, vi } from "vitest";
import { izpad, lina, pospravi, prehod } from "./lov-okolje.ts";
vi.mock("@tanstack/react-router", async () => (await import("./lov-okolje.ts")).usmerjevalnik());
vi.mock("@tanstack/react-start", async () => (await import("./lov-okolje.ts")).zagon());
vi.mock("@tanstack/react-start/server", async () => (await import("./lov-okolje.ts")).streznik());
vi.mock("@/lib/lina/functions.ts", async (pravi) => (await import("./lov-okolje.ts")).ovij(await pravi() as never));
afterEach(pospravi);
type F = Record<string, (a?: unknown) => Promise<any>>;
const podatki = async (_s: unknown, F: F) => {
  const r = await F.koledarDodajFn!({ data: { vrsta: "opomnik", naslov: "Izmisljen zobozdravnik", cas: "2030-03-04T09:00" } });
  const i = await F.imenikShraniFn!({ data: { ime: "Izmisljena Stranka", telefon: "040 000 111", opomba: "" } });
  if (!r.ok || !i.ok) throw new Error(JSON.stringify([r, i]));
};
const stran = (b: string) => b.slice(b.search(/\d\d:\d\d(pon|tor|sre|čet|pet|sob|ned)\./), b.search(/\d\d:\d\d(pon|tor|sre|čet|pet|sob|ned)\./) + 700);

for (const [ime, prekini] of [
  // geslo je nastavljeno, okno pa seje nima: ista napaka kot po 14 dneh od prijave (»Prijava je obvezna.«)
  ["seja je potekla", async (F: F) => { await F.setupOwnerFn!({ data: { password: "izmisljeno-geslo-1" } }); }],
  ["Lina se ponovno zaganja", async () => { prehod.pred = (i) => { if (/^(koledarSeznamFn|imenikSeznamFn)$/.test(i)) throw izpad(); }; }],
] as const) {
  test(`Koledar, ${ime}: ne trdi, da je prazen`, { timeout: 60_000 }, async () => {
    const { o, F } = await lina({ priprava: podatki });
    await prekini(F);
    await o.meni("Koledar");
    await o.pocakaj(400);
    console.log("OKNO:", stran(o.besedilo()));
    expect(o.besedilo()).not.toContain("Koledar je prazen");
    expect(o.document.documentElement.querySelectorAll("[role=\"alert\"]").map((x) => x.textContent).join()).not.toBe("");
  });
  test(`Imenik, ${ime}: ne trdi, da je prazen`, { timeout: 60_000 }, async () => {
    const { o, F } = await lina({ priprava: podatki });
    await prekini(F);
    await o.meni("Imenik");
    await o.pocakaj(400);
    console.log("OKNO:", stran(o.besedilo()));
    expect(o.besedilo()).not.toContain("Imenik je prazen");
    expect(o.besedilo()).not.toContain("Stiki 0");
    expect(o.document.documentElement.querySelectorAll("[role=\"alert\"]").map((x) => x.textContent).join()).not.toBe("");
  });
}

test("Koledar: ze prebrani zapisi ob neuspeli osvezitvi ostanejo; »Poskusi znova« prebere", { timeout: 60_000 }, async () => {
  const { o } = await lina({ priprava: podatki });
  await o.meni("Koledar");
  await o.dokler(() => o.besedilo().includes("Izmisljen zobozdravnik"));
  prehod.pred = (i) => { if (i === "koledarSeznamFn") throw izpad(); };
  const { DOGODEK_KOLEDAR } = (await import("@/components/lina2/pogovor.tsx")) as unknown as { DOGODEK_KOLEDAR: string };
  await o.act(async () => { (o.okno as unknown as { dispatchEvent: (e: unknown) => void }).dispatchEvent({ type: DOGODEK_KOLEDAR }); });
  await o.pocakaj(300);
  console.log("PO OSVEZITVI: zapis viden", o.besedilo().includes("Izmisljen zobozdravnik"), "| trdi prazen", o.besedilo().includes("Koledar je prazen"));
  expect(o.besedilo()).toContain("Izmisljen zobozdravnik");
  prehod.pred = () => undefined;
  await o.klik(o.gumb("Poskusi znova"));
  await o.pocakaj(300);
  expect(o.besedilo()).toContain("Izmisljen zobozdravnik");
  expect(o.najdi("Poskusi znova").length).toBe(0);
});
