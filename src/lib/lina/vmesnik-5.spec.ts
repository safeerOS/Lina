/**
 * vmesnik-5: Nastavitve in Znanje (lina-desk.tsx) drzijo posnetek podatkov od nalaganja okna.
 * 1. Lastnik v pogovoru naroci »Lina, pricakujem paket, naj ga pustijo pri sosedu« in potrdi z »da«: Nastavitve kazejo prazno polje, »Shrani
 *    pravila« ob drugi spremembi pa navodilo tiho izbrise (ali preklicano obudi).
 * 2. Neshranjeno besedilo v Nastavitvah in Znanju izgine, ko drug gumb Shrani (mozgani, znanje) osvezi podatke okna; isto naredi osvezitev
 *    na 3 s med pripravo glasu.
 * Prava stran (react-dom), pravi functions.ts in strezniske funkcije v zacasni mapi; lazen je samo model.
 * V kopiji: src/lib/lina/vmesnik-5.spec.ts, ob njem lov-okolje.ts in lov-dom.ts (najdbe/vmesnik-lov-okolje.ts, vmesnik-lov-dom.ts).
 * Zagon iz korena: node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=180000 src/lib/lina/vmesnik-5.spec.ts
 */
import { afterEach, expect, test, vi } from "vitest";
import { lina, pospravi } from "./lov-okolje.ts";
vi.mock("@tanstack/react-router", async () => (await import("./lov-okolje.ts")).usmerjevalnik());
vi.mock("@tanstack/react-start", async () => (await import("./lov-okolje.ts")).zagon());
vi.mock("@tanstack/react-start/server", async () => (await import("./lov-okolje.ts")).streznik());
vi.mock("@/lib/lina/functions.ts", async (pravi) => (await import("./lov-okolje.ts")).ovij(await pravi() as never));
afterEach(pospravi);

type Pravila = { paketNavodilo?: string; pozdrav?: string };

/** Osebna tajnica; okno je odprto (podatki nalozeni), nato lastnik govori z Lino v Pogovoru. */
async function okno(pravila: Record<string, unknown> = {}) {
  const l = await lina({ hash: "#pogovor", priprava: (_s, F) => F.savePravilaFn!({ data: { nacinKlica: "osebna", imeLastnika: "Izmisljeni", ...pravila } }) });
  const { o } = l;
  await o.meni("Pogovor");
  const reci = async (b: string, odgovor: RegExp) => {
    await o.vpisi(o.document.querySelector("textarea")!, b);
    await o.klik(o.gumb(/^Pošlji/));
    await o.dokler(() => odgovor.test(o.besedilo()), 15_000, b);
    await o.pocakaj(100);
  };
  const pravilaNaDisku = () => l.beri<Pravila>("pravila.json", {});
  const vNastavitvah = async () => {
    await o.meni("Nastavitve");
    await o.dokler(() => Boolean(o.document.getElementById("paket-navodilo")));
    await o.pocakaj(400);
    return (o.document.getElementById("paket-navodilo") as unknown as { value: string }).value;
  };
  /** Lastnik spremeni nekaj drugega (dodatek k pozdravu) in shrani. */
  const shraniPozdrav = async () => {
    await o.vpisi(o.document.getElementById("pozdrav")!, "Lep pozdrav iz Izmisljenega doma.");
    await o.klik(o.gumb("Shrani pravila"));
    await o.dokler(() => l.klici(/^savePravilaFn$/).length > 1, 10_000, "shranjevanje pravil");
    await o.pocakaj(400);
  };
  return { ...l, reci, pravilaNaDisku, vNastavitvah, shraniPozdrav };
}

test("navodilo za dostavo iz pogovora: Nastavitve ga pokazejo in »Shrani pravila« (drug popravek) ga ne izbrise", { timeout: 60_000 }, async () => {
  const l = await okno();
  await l.reci("Lina, pričakujem paket, naj ga pustijo pri sosedu", /pri sosedu[\s\S]*\?/);
  await l.reci("da", /Shranjeno|shranila/i);
  const po = (await l.pravilaNaDisku()).paketNavodilo;
  const vidno = await l.vNastavitvah();
  await l.shraniPozdrav();
  const p = await l.pravilaNaDisku();
  console.log("PO POGOVORU:", JSON.stringify(po), "| NASTAVITVE KAZEJO:", JSON.stringify(vidno), "| PO »SHRANI PRAVILA«:", JSON.stringify(p.paketNavodilo), "| pozdrav:", p.pozdrav);
  expect(po).toBe("pri sosedu.");
  expect(p.pozdrav).toContain("Izmisljenega doma");
  expect(p.paketNavodilo).toBe("pri sosedu.");
  expect(vidno).toBe("pri sosedu.");
});

test("preklic navodila v pogovoru: »Shrani pravila« ga ne obudi", { timeout: 60_000 }, async () => {
  const l = await okno({ paketNavodilo: "pri sosedu" });
  await l.reci("Paket je že prišel, hvala.", /dostav/i);
  const po = (await l.pravilaNaDisku()).paketNavodilo;
  await l.vNastavitvah();
  await l.shraniPozdrav();
  const p = await l.pravilaNaDisku();
  console.log("PO PREKLICU:", JSON.stringify(po), "| PO »SHRANI PRAVILA«:", JSON.stringify(p.paketNavodilo));
  expect(po).toBe("");
  expect(p.paketNavodilo).toBe("");
});

type L = Awaited<ReturnType<typeof lina>>;
const polje = (l: L, id: string) => (l.o.document.getElementById(id) as unknown as { value: string } | null)?.value;
const vRazdelku = (l: L, podokno: string, gumb: string) => l.o.najdi(gumb).find((g) => { for (let e = g as unknown as { id?: string; parentNode?: unknown } | null; e; e = e.parentNode as typeof e) if (e.id === podokno) return true; return false; });

test("Nastavitve: dodatek k pozdravu ostane, ko lastnik vmes shrani mozgane", { timeout: 60_000 }, async () => {
  const l = await lina({ hash: "#nastavitve", priprava: (_s, F) => F.savePravilaFn!({ data: { nacinKlica: "osebna", imeLastnika: "Izmisljeni" } }) });
  const { o } = l;
  await o.meni("Nastavitve");
  await o.dokler(() => Boolean(o.document.getElementById("pozdrav")));
  await o.klik(o.document.getElementById("nast-zavihek-pozdrav")!);
  await o.vpisi(o.document.getElementById("pozdrav")!, "Lep pozdrav iz Izmisljenega doma, pustite sporocilo.");
  await o.klik(o.document.getElementById("nast-zavihek-mozgani")!);
  await o.vpisi(o.document.getElementById("kljuc")!, "izmisljen-kljuc-za-preizkus-0123456789");
  await o.klik(vRazdelku(l, "nast-podokno-mozgani", "Shrani")!);
  await o.dokler(() => l.klici(/^saveBrainFn$/).length > 0, 10_000);
  await o.pocakaj(1500);
  const okno = o.besedilo();
  await o.klik(o.document.getElementById("nast-zavihek-pozdrav")!);
  console.log("KLICI:", l.klici(/^(saveBrainFn|readPravilaFn|savePravilaFn)$/).join(","), "| SHRANJENO:", /Shranjeno|shranjen/.exec(okno)?.[0], "| POLJE POZDRAV:", JSON.stringify(polje(l, "pozdrav")));
  expect(polje(l, "pozdrav")).toContain("Izmisljenega doma");
});

test("Znanje: navodilo za povprasevanje ostane, ko lastnik shrani podatke podjetja", { timeout: 60_000 }, async () => {
  const l = await lina({ hash: "#znanje", priprava: (_s, F) => F.savePravilaFn!({ data: { nacinKlica: "podjetje" } }) });
  const { o } = l;
  await o.meni("Znanje");
  await o.dokler(() => Boolean(o.document.getElementById("povprasevanje")));
  await o.klik(o.document.getElementById("znanje-zavihek-povprasevanje")!);
  await o.vpisi(o.document.getElementById("povprasevanje")!, "Vprasajte za mere, material in rok; cene ne povejte.");
  await o.klik(o.document.getElementById("znanje-zavihek-podjetje")!);
  await o.vpisi(o.document.getElementById("zn-podjetje")!.querySelectorAll("input")[0]!, "Izmisljena delavnica");
  await o.vpisi(o.document.getElementById("znanje-besedilo")!, "Izmisljena delavnica dela police po meri.");
  await o.klik(vRazdelku(l, "znanje-podokno-podjetje", "Shrani znanje")!);
  await o.dokler(() => l.klici(/^publishLine$/).length > 0, 10_000);
  await o.pocakaj(1500);
  await o.klik(o.document.getElementById("znanje-zavihek-povprasevanje")!);
  console.log("KLICI:", l.klici(/^(publishLine|readLine|readPravilaFn)$/).join(","), "| OPOZORILO:", o.document.documentElement.querySelectorAll("[role=alert]").map((x) => x.textContent).join(" / "));
  console.log("ZNANJE:", JSON.stringify(polje(l, "znanje-besedilo")), "| POVPRASEVANJE:", JSON.stringify(polje(l, "povprasevanje")));
  expect(polje(l, "znanje-besedilo")).toContain("police po meri");
  expect(polje(l, "povprasevanje")).toContain("cene ne povejte");
});
