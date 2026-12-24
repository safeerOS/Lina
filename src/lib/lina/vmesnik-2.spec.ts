/**
 * vmesnik-2: sporocilo, na katero Lina ni mogla odgovoriti (model preobremenjen, Lina se ponovno zaganja, brez mozganov), izgine:
 * z Domova, ob »Ponovno generiraj«, iz vrste in ob menjavi strani med cakanjem. Mora ostati v pogovoru, v polju ali v vrstici z gumboma.
 * Prava stran (react-dom), pravi functions.ts in strezniske funkcije v zacasni mapi; lazen je samo model.
 * V kopiji: src/lib/lina/vmesnik-2.spec.ts, ob njem lov-okolje.ts in lov-dom.ts (najdbe/vmesnik-lov-okolje.ts, vmesnik-lov-dom.ts).
 * Zagon iz korena: node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=180000 src/lib/lina/vmesnik-2.spec.ts
 */
import { afterEach, expect, test, vi } from "vitest";
import { izpad, lina, pospravi, prehod } from "./lov-okolje.ts";
vi.mock("@tanstack/react-router", async () => (await import("./lov-okolje.ts")).usmerjevalnik());
vi.mock("@tanstack/react-start", async () => (await import("./lov-okolje.ts")).zagon());
vi.mock("@tanstack/react-start/server", async () => (await import("./lov-okolje.ts")).streznik());
vi.mock("@/lib/lina/functions.ts", async (pravi) => (await import("./lov-okolje.ts")).ovij(await pravi() as never));
afterEach(pospravi);
const DOLGO = "Prosim pripravi seznam za petek: naroci papir A3, poklici Izmisljeno podjetje, preveri racun 2026-118 in mi napisi, kaj se manjka.";
const cas = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const KOSILO = [{ vloga: "lastnik", besedilo: "Kaj naj skuham za kosilo?", cas: cas(9) }, { vloga: "lina", besedilo: "Predlagam juho.", cas: cas(8) }];
type O = Awaited<ReturnType<typeof lina>>["o"];
const polje = (o: O) => (o.document.querySelector("[data-ukazno-polje]") as unknown as { value: string } | null)?.value ?? "";
/** vse, kjer lastnik svoje besedilo se vidi: okno in vnosno polje */
const vidno = (o: O) => o.besedilo() + polje(o);
const poslano = () => prehod.klici.some((k) => k.ime === "asistentFn");
/** model, ki odpove sele, ko preizkus rece */
function zadrzan() {
  let spusti = () => undefined as void;
  const cakaj = new Promise<void>((r) => { spusti = r; });
  prehod.model = async () => { await cakaj; return 503; };
  return () => spusti();
}

for (const [ime, mozgani, pripravi] of [
  ["model je preobremenjen (503)", true, () => { prehod.model = () => 503; }],
  ["Lina se ponovno zaganja (streznik ne odgovori)", true, () => { prehod.pred = (i: string) => { if (i === "asistentFn") throw izpad(); }; }],
  ["mozgani niso nastavljeni", false, () => undefined],
] as const) test(`Domov, ${ime}: natipkano besedilo ostane`, { timeout: 60_000 }, async () => {
  const { o, zapis } = await lina({ mozgani });
  pripravi();
  await o.vpisi(o.document.querySelector("[data-ukazno-polje]")!, DOLGO);
  await o.klik(o.gumb(/^(Pošlji|Pošlji ukaz.*)$/));
  await o.dokler(poslano);
  await o.dokler(() => !o.najdi("Ustavi").length, 20_000);
  await o.pocakaj(500);
  console.log("KLEPET:", o.document.querySelector(".lina-odgovor")!.textContent.slice(0, 500), "| POLJE:", JSON.stringify(polje(o)), "| ZAPIS:", await zapis());
  expect(vidno(o)).toContain("naroci papir A3");
  expect(polje(o)).toBe(DOLGO);
});

for (const [ime, pripravi] of [
  ["model je preobremenjen (503)", () => { prehod.model = () => 503; }],
  ["Lina se ponovno zaganja", () => { prehod.pred = (i: string) => { if (i === "asistentFn") throw izpad(); }; }],
] as const) test(`»Ponovno generiraj«, ${ime}: vprasanje ostane`, { timeout: 60_000 }, async () => {
  const { o, zapis } = await lina({ hash: "#pogovor", priprava: (s) => s.zapisi("asistent.json", KOSILO) });
  await o.meni("Pogovor");
  await o.dokler(() => o.besedilo().includes("Predlagam juho."));
  pripravi();
  await o.klik(o.gumb("Ponovno generiraj"));
  await o.dokler(poslano);
  await o.dokler(() => !o.najdi("Ustavi").length, 20_000);
  await o.pocakaj(500);
  const b = o.besedilo();
  console.log("OKNO:", b.slice(b.indexOf("Pregled dneva"), b.indexOf("Hitra dejanja")), "| POLJE:", JSON.stringify(polje(o)), "| ZAPIS:", await zapis());
  expect(vidno(o)).toContain("Kaj naj skuham za kosilo?");
});

test("Pogovor: lastnik med cakanjem ze tipka naslednje sporocilo, model pade: prvo in novo ostaneta", { timeout: 60_000 }, async () => {
  const { o, zapis } = await lina({ hash: "#pogovor" });
  const spusti = zadrzan();
  await o.meni("Pogovor");
  await o.vpisi(o.document.querySelector("textarea")!, DOLGO);
  await o.klik(o.gumb(/^Pošlji/));
  await o.dokler(poslano);
  await o.pocakaj(300);
  await o.vpisi(o.document.querySelector("textarea")!, "Pa se jutrisnji sestanek");
  spusti();
  await o.dokler(() => !o.najdi("Ustavi").length, 20_000);
  await o.pocakaj(300);
  console.log("POLJE:", JSON.stringify(polje(o)), "| ZAPIS:", await zapis());
  expect(vidno(o)).toContain("jutrisnji sestanek");
  expect(vidno(o)).toContain("naroci papir A3");
});

test("Domov -> »Nadaljuj v pogovoru« med cakanjem, model pade: sporocilo je vidno v Pogovoru in ga je mogoce poslati znova", { timeout: 60_000 }, async () => {
  const { o, zapis } = await lina();
  const spusti = zadrzan();
  await o.vpisi(o.document.querySelector("[data-ukazno-polje]")!, DOLGO);
  await o.klik(o.gumb(/^(Pošlji|Pošlji ukaz.*)$/));
  await o.dokler(poslano);
  await o.pocakaj(500);
  await o.klik(o.gumb(/^Nadaljuj v pogovoru/));
  await o.pocakaj(1000);
  spusti();
  await o.pocakaj(9000); // pogovor se osvezi vsake 4 s
  const b = o.besedilo();
  console.log("OKNO:", b.slice(b.indexOf("Pregled dneva"), b.indexOf("Lina upravlja")), "| POLJE:", JSON.stringify(polje(o)), "| ZAPIS:", await zapis());
  expect(vidno(o)).toContain("naroci papir A3");
  prehod.model = () => "Seznam za petek je pripravljen.";
  await o.klik(o.gumb("Pošlji zdaj"));
  await o.dokler(() => o.besedilo().includes("Seznam za petek je pripravljen."), 20_000);
  expect((await zapis())[0]).toContain("naroci papir A3");
});

test("Pogovor -> Koledar med cakanjem, model pade: ob vrnitvi je sporocilo se tam", { timeout: 60_000 }, async () => {
  const { o, zapis } = await lina({ hash: "#pogovor" });
  const spusti = zadrzan();
  await o.meni("Pogovor");
  await o.vpisi(o.document.querySelector("textarea")!, DOLGO);
  await o.klik(o.gumb(/^Pošlji/));
  await o.dokler(poslano);
  await o.pocakaj(500);
  await o.meni("Koledar");
  await o.pocakaj(500);
  spusti();
  await o.pocakaj(4000);
  await o.meni("Pogovor");
  await o.pocakaj(1500);
  const b = o.besedilo();
  console.log("OKNO:", b.slice(b.indexOf("Pregled dneva"), b.indexOf("Lina upravlja")), "| POLJE:", JSON.stringify(polje(o)), "| ZAPIS:", await zapis());
  expect(vidno(o)).toContain("naroci papir A3");
});
