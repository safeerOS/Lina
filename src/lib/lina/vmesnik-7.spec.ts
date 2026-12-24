/**
 * vmesnik-7: po »Označi vse kot preverjeno« velja za preverjen tudi klic, ki ga lastnik ni nikoli videl (telefon ga zaradi domacega omrezja
 * odda pozneje), gumb »Preverjen« pa na starejsih klicih ne naredi nicesar vec. Cela Lina (react-dom), pravi functions.ts, klici s telefona
 * pridejo s pravo izmenjavo (izmenjajSinhron) v zacasno mapo.
 * V kopiji: src/lib/lina/vmesnik-7.spec.ts, ob njem lov-okolje.ts in lov-dom.ts (najdbe/vmesnik-lov-okolje.ts, vmesnik-lov-dom.ts).
 * Zagon iz korena: node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=180000 src/lib/lina/vmesnik-7.spec.ts
 */
import { afterEach, expect, test, vi } from "vitest";
import { lina, pospravi } from "./lov-okolje.ts";
vi.mock("@tanstack/react-router", async () => (await import("./lov-okolje.ts")).usmerjevalnik());
vi.mock("@tanstack/react-start", async () => (await import("./lov-okolje.ts")).zagon());
vi.mock("@tanstack/react-start/server", async () => (await import("./lov-okolje.ts")).streznik());
vi.mock("@/lib/lina/functions.ts", async (pravi) => (await import("./lov-okolje.ts")).ovij(await pravi() as never));
afterEach(async () => { await pospravi(); globalThis.localStorage?.clear?.(); });

const klic = (id: string, minutNazaj: number, ime: string, sporocilo: string) => ({
  id, casZacetka: Date.now() - minutNazaj * 60_000, stevilka: "+38640000111", trajanjeS: 42, nujno: false, povzetek: sporocilo, nacin: "osebna" as const,
  klicatelj: ime, podjetje: "", sporocilo, sporociloDobesedno: "", brezSporocilaRazlog: "",
});
const sTelefona = async (dir: string, klici: ReturnType<typeof klic>[]) => {
  const { izmenjajSinhron } = await import("./sinhron-telefon.server.ts");
  await izmenjajSinhron({ rev: 0, klici, pogovor: [], navodila: null }, dir);
};
type O = Awaited<ReturnType<typeof lina>>["o"];
const vrstica = (o: O, ime: string) => o.document.documentElement.querySelectorAll("[data-prevzeti-klici] li").find((x) => x.textContent.includes(ime))?.textContent ?? "(klica ni v oknu)";
const nov = (o: O, ime: string) => /Novo/.test(vrstica(o, ime));

test("klic, ki pride s telefona PO »Označi vse kot preverjeno«, je nov (lastnik ga se ni videl)", { timeout: 60_000 }, async () => {
  const { s, o } = await lina({ priprava: (s) => sTelefona(s.dir, [klic("a", 180, "Izmisljena Ana", "Prosi za ponudbo.")]) });
  await o.meni("Klici");
  await o.dokler(() => o.besedilo().includes("Izmisljena Ana"));
  await o.klik(o.gumb(/Označi vse kot preverjeno/));
  await o.pocakaj(200);
  console.log("PO OZNACI VSE:", nov(o, "Izmisljena Ana") ? "nov" : "preverjen");
  // Bojan je klical pred uro; telefon je bil brez domacega omrezja, zato pride zapis sele zdaj
  await sTelefona(s.dir, [klic("b", 60, "Izmisljen Bojan", "Nujno rabi klic nazaj.")]);
  await o.ponovno();
  await o.dokler(() => o.besedilo().includes("Izmisljen Bojan"));
  console.log("BOJAN:", vrstica(o, "Izmisljen Bojan").slice(0, 200));
  expect(nov(o, "Izmisljen Bojan")).toBe(true);
});

for (const [ime, prej] of [
  ["zdaj", false],
  ["v prejsnji razlicici (stanje na strezniku)", true],
] as const) test(`»Označi vse« ${ime}, nato klik na »Preverjen«: klic postane spet nov, drugi ostanejo preverjeni`, async () => {
  const { s, o, beri } = await lina({
    priprava: async (s) => {
      await sTelefona(s.dir, [klic("a", 180, "Izmisljena Ana", "Prosi za ponudbo."), klic("c", 200, "Izmisljen Ciril", "Potrdi termin.")]);
      if (prej) await s.zapisi("preverjeni-klici.json", { sidi: [], ogled: new Date().toISOString() });
    },
  });
  await o.meni("Klici");
  await o.dokler(() => o.besedilo().includes("Izmisljena Ana"));
  if (!prej) await o.klik(o.gumb(/Označi vse kot preverjeno/));
  await o.dokler(() => !nov(o, "Izmisljena Ana"));
  const g = o.document.documentElement.querySelectorAll("[data-prevzeti-klici] li").find((x) => x.textContent.includes("Izmisljena Ana"))!.querySelectorAll("button").find((x) => x.getAttribute("title") === "Kliknite za označitev kot nepreverjeno")!;
  console.log("GUMB:", g.textContent, "| namig:", g.getAttribute("title"));
  await o.klik(g);
  await o.pocakaj(300);
  console.log("PO KLIKU:", vrstica(o, "Izmisljena Ana").slice(0, 160), "| streznik:", JSON.stringify(await beri("preverjeni-klici.json", null)));
  expect(nov(o, "Izmisljena Ana")).toBe(true);
  expect(nov(o, "Izmisljen Ciril")).toBe(false);
  // ostane tudi po ponovnem odprtju strani (streznik je glavni)
  await o.meni("Domov");
  await o.meni("Klici");
  await o.pocakaj(300);
  expect([nov(o, "Izmisljena Ana"), nov(o, "Izmisljen Ciril")]).toEqual([true, false]);
  void s;
});
