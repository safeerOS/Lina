/**
 * Osnutek odgovora med pretakanjem v pravi strani (Domov in Pogovor): oblikovan, brez klikljivih povezav (preverba virov tece sele na
 * koncnem odgovoru), nad vrstico stanja; povprasevanje po njem na ~100 ms brez kopicenja zahtev. Zamenja preizkusa, ki sta brala izvorno
 * besedilo pogovor.tsx (najdba pregleda 26. 12. 2026).
 * Zagon: node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=180000 src/lib/lina/osnutek-pretoka-ui.spec.ts
 */
import { afterEach, expect, test, vi } from "vitest";
import { lina, pospravi, prehod } from "./lov-okolje.ts";
vi.mock("@tanstack/react-router", async () => (await import("./lov-okolje.ts")).usmerjevalnik());
vi.mock("@tanstack/react-start", async () => (await import("./lov-okolje.ts")).zagon());
vi.mock("@tanstack/react-start/server", async () => (await import("./lov-okolje.ts")).streznik());
vi.mock("@/lib/lina/functions.ts", async (pravi) => (await import("./lov-okolje.ts")).ovij(await pravi() as never));
afterEach(pospravi);

const OSNUTEK = "To je **krepko** in [klik](https://izmisljeno.example/a) ter https://izmisljeno.example/b\n\n- prva\n- druga";
const cas = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const ZGODOVINA = [{ vloga: "lastnik", besedilo: "Zivjo", cas: cas(9) }, { vloga: "lina", besedilo: "Pozdravljeni.", cas: cas(8) }];

/** Lina z vprasanjem, na katero model odgovori sele po klicu `koncaj`; dotlej streznik vraca `OSNUTEK`. */
async function medOdgovorom(pogled: "Domov" | "Pogovor", predPosiljanjem: () => void = () => undefined) {
  const l = await lina({ hash: pogled === "Pogovor" ? "#pogovor" : "", priprava: (s) => s.zapisi("asistent.json", ZGODOVINA) });
  if (pogled === "Pogovor") {
    await l.o.meni("Pogovor");
    await l.o.dokler(() => l.o.besedilo().includes("Pozdravljeni."));
  }
  // iskanje osnutka prejsnje plosce se mora umiriti, sicer se njegov klic sesteje s pravim povprasevanjem
  for (let prej = -1; prej !== prehod.klici.filter((k) => k.ime === "osnutekOdgovoraFn").length; await l.o.pocakaj(700)) prej = prehod.klici.filter((k) => k.ime === "osnutekOdgovoraFn").length;
  let koncaj!: (b: string) => void;
  const odgovor = new Promise<string>((r) => { koncaj = r; });
  let tece = true;
  prehod.model = () => odgovor;
  prehod.po = (ime, izid) => (ime === "osnutekOdgovoraFn" && tece ? { ...(izid as object), besedilo: OSNUTEK } : izid);
  predPosiljanjem();
  await l.o.vpisi(l.o.document.querySelector("textarea")!, "Povej mi nekaj o potici");
  await l.o.klik(l.o.gumb(/^Pošlji/));
  return { ...l, koncaj: (b: string) => { tece = false; koncaj(b); }, osnutek: () => l.o.document.querySelector('[data-osnutek="true"]') };
}

test.each(["Domov", "Pogovor"] as const)("%s: osnutek je oblikovan in brez klikljive povezave, je nad vrstico stanja in ob koncu izgine", { timeout: 60_000 }, async (pogled) => {
  const { o, osnutek, koncaj } = await medOdgovorom(pogled);
  await o.dokler(() => osnutek() !== null, 15_000, "osnutek");
  const el = osnutek()!;
  expect(el.querySelectorAll("strong").map((x) => x.textContent)).toEqual(["krepko"]);
  expect(el.querySelectorAll("li").map((x) => x.textContent)).toEqual(["prva", "druga"]);
  expect(el.querySelectorAll("a")).toHaveLength(0);
  expect(el.textContent).toContain("https://izmisljeno.example/b");
  if (pogled === "Pogovor") {
    const vsi = o.document.documentElement.querySelectorAll('[data-osnutek="true"], .lina-pogovor-nad-poljem');
    expect(vsi.map((x) => x.getAttribute("data-osnutek"))).toEqual(["true", null]);
  }
  koncaj("Koncan **odgovor**.");
  await o.dokler(() => osnutek() === null && o.besedilo().includes("Koncan odgovor."), 20_000, "koncan odgovor");
});

test("povprasevanje po osnutku: na ~100 ms, ob pocasnem strezniku nikoli dve hkrati", { timeout: 60_000 }, async () => {
  const zacetki: number[] = [];
  let hkrati = 0, najvec = 0, zamik = 0;
  const { o, koncaj } = await medOdgovorom("Pogovor", () => {
    prehod.pred = async (ime) => {
      if (ime !== "osnutekOdgovoraFn") return;
      zacetki.push(performance.now());
      najvec = Math.max(najvec, ++hkrati);
      try { if (zamik) await new Promise((r) => setTimeout(r, zamik)); } finally { hkrati--; }
    };
  });
  await o.dokler(() => zacetki.length >= 12, 20_000, "povprasevanja");
  const razmiki = zacetki.slice(1).map((t, i) => t - zacetki[i]!).sort((a, b) => a - b);
  // najkrajsi razmik in sredina, ne povprecje: obremenjen racunalnik razmike samo podaljsa
  expect(razmiki[0]).toBeLessThan(200);
  expect(razmiki[Math.floor(razmiki.length / 2)]).toBeGreaterThan(60);
  zamik = 450;
  const od = zacetki.length;
  await o.dokler(() => zacetki.length >= od + 4, 20_000, "pocasna povprasevanja");
  expect(najvec).toBe(1);
  koncaj("Konec.");
  await o.dokler(() => o.besedilo().includes("Konec."), 20_000);
});
