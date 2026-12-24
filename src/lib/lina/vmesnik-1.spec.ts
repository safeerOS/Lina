/**
 * vmesnik-1: »Ponovno generiraj« in »Uredi in pošlji znova« umakneta napacno (starejso) izmenjavo.
 * Prava stran (react-dom), pravi functions.ts in strezniske funkcije v zacasni mapi; lazen je samo model in odgovor spletne strani z novicami.
 * V kopiji: src/lib/lina/vmesnik-1.spec.ts, ob njem lov-okolje.ts in lov-dom.ts (najdbe/vmesnik-lov-okolje.ts, vmesnik-lov-dom.ts).
 * Zagon iz korena: node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=180000 src/lib/lina/vmesnik-1.spec.ts
 */
import { afterEach, expect, test, vi } from "vitest";
import { lina, pospravi, prehod } from "./lov-okolje.ts";
vi.mock("@tanstack/react-router", async () => (await import("./lov-okolje.ts")).usmerjevalnik());
vi.mock("@tanstack/react-start", async () => (await import("./lov-okolje.ts")).zagon());
vi.mock("@tanstack/react-start/server", async () => (await import("./lov-okolje.ts")).streznik());
vi.mock("@/lib/lina/functions.ts", async (pravi) => (await import("./lov-okolje.ts")).ovij(await pravi() as never));
// zamenjan je samo prenos (DNS in https): pocasna spletna stran z izmisljenimi novicami (4 s); rok ene zahteve je v Lini 8 s
vi.mock("./splet-povezava.server.ts", () => ({
  razresiDns: async () => ["93.184.216.34"],
  poveziHttps: async () => {
    await new Promise((r) => setTimeout(r, 4000));
    const telo = `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title><item><title>Izmisljena novica</title><link>https://primer.si/1</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`;
    return { status: 200, glave: { "content-type": "application/rss+xml" }, telo: (async function* () { yield Buffer.from(telo); })(), prekini() { /* nic */ } };
  },
}));
afterEach(pospravi);
const cas = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const RECEPT = [
  { vloga: "lastnik", besedilo: "Zapisi recept za potico: 1 kg moke, 5 jajc", cas: cas(20) },
  { vloga: "lina", besedilo: "Recept za potico: 1 kg moke, 5 jajc, pecico na 180.", cas: cas(19) }];
const KOSILO = [
  { vloga: "lastnik", besedilo: "Kaj naj skuham za kosilo?", cas: cas(9) },
  { vloga: "lina", besedilo: "Predlagam juho.", cas: cas(8) }];

test("»Ustavi« med branjem novic, nato »Uredi in pošlji znova«: starejsa izmenjava ostane, staro vprasanje ne pride v polje", { timeout: 60_000 }, async () => {
  const { o, zapis } = await lina({ hash: "#pogovor", priprava: (s) => s.zapisi("asistent.json", RECEPT) });
  await o.meni("Pogovor");
  await o.dokler(() => o.besedilo().includes("pecico na 180"));
  const polje = () => (o.document.querySelector("textarea") as unknown as { value: string }).value;
  await o.vpisi(o.document.querySelector("textarea")!, "Kaj je novega v svetu?");
  await o.klik(o.gumb(/^Pošlji/));
  await o.dokler(() => o.najdi("Ustavi").length > 0);
  await o.pocakaj(700);
  await o.klik(o.najdi("Ustavi").at(-1)!);
  await o.pocakaj(1000); // lastnik sekundo pozneje klikne gumb pod svojim ustavljenim sporocilom (branje novic se tece)
  const uredi = o.najdi("Uredi in pošlji znova")[0];
  if (uredi) await o.klik(uredi);
  await o.pocakaj(700);
  const poKliku = { polje: polje(), zapis: await zapis() };
  await o.pocakaj(6000);
  console.log("GUMB:", Boolean(uredi), "PO KLIKU:", JSON.stringify(poKliku), "KASNEJE:", JSON.stringify(await zapis()));
  expect(poKliku.polje).not.toContain("potico");
  expect((await zapis()).slice(0, 2)).toEqual(["lastnik: Zapisi recept za potico: 1 kg moke, 5 jajc", "lina: Recept za potico: 1 kg moke, 5 jajc, pecico na 180."]);
});

test("dvojni klik na »Ponovno generiraj« (zaseden racunalnik) ponovi samo zadnji odgovor; starejsa izmenjava ostane", { timeout: 60_000 }, async () => {
  const { o, zapis, klici } = await lina({ hash: "#pogovor", priprava: (s) => s.zapisi("asistent.json", [...RECEPT, ...KOSILO]) });
  await o.meni("Pogovor");
  await o.dokler(() => o.besedilo().includes("Predlagam juho."));
  prehod.model = () => "Predlagam rizoto.";
  // umik traja na mirnem racunalniku 5 do 17 ms (izmerjeno), klika sta 60 ms narazen; 150 ms = zaseden racunalnik (gradnja, posodobitev)
  prehod.pred = async (i) => { if (i === "pripraviPonovitevFn") await new Promise((r) => setTimeout(r, 150)); };
  await o.dvojni(() => o.najdi("Ponovno generiraj")[0]);
  await o.dokler(() => o.besedilo().includes("Predlagam rizoto."), 20_000);
  await o.pocakaj(300);
  expect({ klici: klici(/pripraviPonovitevFn|^asistentFn$/), zapis: await zapis() }).toEqual({
    klici: ["pripraviPonovitevFn", "asistentFn"],
    zapis: ["lastnik: Zapisi recept za potico: 1 kg moke, 5 jajc", "lina: Recept za potico: 1 kg moke, 5 jajc, pecico na 180.", "lastnik: Kaj naj skuham za kosilo?", "lina: Predlagam rizoto."],
  });
  expect(o.besedilo()).toContain("pecico na 180");
});
