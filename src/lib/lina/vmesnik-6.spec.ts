/**
 * vmesnik-6: »Hitra analiza kode« (Naloge > Rutine, agenti in nastavitve) z odsekom, daljsim od okoli 3.850 znakov, se nikoli ne zazene: kartica
 * sestavi cilj do 8.000 znakov, orkestrator sprejme najvec 4.000 in vrne »oblika«; lastnik vidi samo »Analize kode ni bilo mogoce zagnati.«
 * Prava stran (react-dom), pravi functions.ts in pravi orkestrator v zacasni mapi; lazen je samo model.
 * V kopiji: src/lib/lina/vmesnik-6.spec.ts, ob njem lov-okolje.ts in lov-dom.ts (najdbe/vmesnik-lov-okolje.ts, vmesnik-lov-dom.ts).
 * Zagon iz korena: node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=180000 src/lib/lina/vmesnik-6.spec.ts
 */
import { afterEach, expect, test, vi } from "vitest";
import { lina, pospravi, prehod } from "./lov-okolje.ts";
vi.mock("@tanstack/react-router", async () => (await import("./lov-okolje.ts")).usmerjevalnik());
vi.mock("@tanstack/react-start", async () => (await import("./lov-okolje.ts")).zagon());
vi.mock("@tanstack/react-start/server", async () => (await import("./lov-okolje.ts")).streznik());
vi.mock("@/lib/lina/functions.ts", async (pravi) => (await import("./lov-okolje.ts")).ovij(await pravi() as never));
// Lina tece v svojem oknu: lupina doda svoj zeton (brez gesla nove naloge drugace ni)
const ZETON = "izmisljen-zeton-lupine-".padEnd(64, "0");
process.env.LINA_LUPINA_ZETON = ZETON;
prehod.glave = { "x-lina-lupina": ZETON };
afterEach(pospravi);

const vrstica = "const vsota = (a: number, b: number) => a + b; // izmisljen primer\n";
for (const [ime, znakov] of [["kratek odsek", 600], ["odsek 4.500 znakov (okoli 90 vrstic)", 4500]] as const) {
  test(`Hitra analiza kode, ${ime}: naloga se zazene ali pa Lina pove, zakaj ne`, { timeout: 60_000 }, async () => {
    const { o, klici, beri } = await lina({ hash: "#racunalnik" });
    prehod.model = () => "Koda sesteje dve stevili.";
    await o.klik(o.gumb("Rutine, agenti in nastavitve"));
    await o.pocakaj(300);
    const koda = vrstica.repeat(Math.ceil(znakov / vrstica.length)).slice(0, znakov).trim();
    await o.vpisi(o.document.documentElement.querySelectorAll("textarea").find((x) => x.getAttribute("placeholder") === "Prilepi odsek kode...")!, koda);
    await o.klik(o.gumb("Analiziraj kodo"));
    await o.dokler(() => /Analiz[ae] kode (je|ni)|znakov/.test(o.document.documentElement.querySelectorAll('[role="status"]').map((x) => x.textContent).join("|")), 15_000, "izid");
    const izid = o.document.documentElement.querySelectorAll('[role="status"],[role="alert"]').map((x) => x.textContent).filter((x) => /Analiz|znakov/.test(x)).join(" | ");
    console.log("ODSEK:", koda.length, "| IZID V OKNU:", izid, "| klicev:", klici(/^ukazOrkestratorjaFn$/).length, "| naloga:", JSON.stringify(await beri("orkestrator/indeks.json", null)).slice(0, 120));
    expect(izid).toMatch(/zagnana|\d+ znakov/);
  });
}
