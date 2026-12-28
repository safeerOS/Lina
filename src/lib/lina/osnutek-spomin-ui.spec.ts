/**
 * NALOGA-58, osnutek v Pogovoru: cela Lina (react-dom), pravi functions.ts in prave strezniske funkcije v zacasni mapi. Isto Lino lahko odpre se
 * zavihek brskalnika, lupina pa po sesutju streznika stran nalozi na novo; vpisano besedilo mora oboje preziveti.
 */
import { afterEach, expect, test, vi } from "vitest";
import { namestiDom, type Element2 } from "./lov-dom.ts";
import { izpad, lina, pospravi, prehod } from "./lov-okolje.ts";
type Zahteva = { data: { osnutek?: string; vpisan?: number } | number; fetch?: typeof fetch };
const zapisi = vi.hoisted(() => [] as unknown[]) as Zahteva[];
vi.mock("@tanstack/react-router", async () => (await import("./lov-okolje.ts")).usmerjevalnik());
vi.mock("@tanstack/react-start", async () => (await import("./lov-okolje.ts")).zagon());
vi.mock("@tanstack/react-start/server", async () => (await import("./lov-okolje.ts")).streznik());
vi.mock("@/lib/lina/functions.ts", async (pravi) => {
  const m = (await import("./lov-okolje.ts")).ovij(await pravi() as never) as Record<string, (a: unknown) => unknown>;
  const belezi = (ime: string) => (a: unknown) => (zapisi.push(a as Zahteva), m[ime]!(a));
  return { ...m, shraniSpominVmesnikaFn: belezi("shraniSpominVmesnikaFn"), pozabiSpominVmesnikaFn: belezi("pozabiSpominVmesnikaFn") };
});
afterEach(async () => { await pospravi(); globalThis.localStorage?.clear?.(); });

const ZAMIK = 750; // zapis gre na pot 600 ms po zadnjem vpisu
const osnutki = () => zapisi.flatMap(({ data }) => (typeof data === "number" || data.osnutek === undefined ? [] : [data.osnutek]));
const okno = namestiDom().okno as unknown as EventTarget; // spomin.ts se ob uvozu prijavi na dogodke tega okna

async function pogovor(osnutek: string) {
  const { s, o, beri, F } = await lina({ hash: "#klici", mozgani: false });
  await F.pozabiSpominVmesnikaFn!({ data: Date.now() });
  const spomin = await import("@/components/lina2/spomin.ts");
  if (osnutek) spomin.zapomniSi({ osnutek });
  await o.pocakaj(ZAMIK);
  zapisi.length = 0;
  await o.meni("Pogovor");
  const polje = () => o.document.documentElement.querySelectorAll("textarea[data-ukazno-polje]")[0] as Element2 & { value: string };
  await o.dokler(() => polje()?.value === osnutek);
  return { s, o, F, polje, spomin, naDisku: async () => (await beri("spomin-vmesnika.json", { osnutek: "" })).osnutek };
}

test("obnovljeno besedilo se ne zapise nazaj, vsaka sprememba pa se, tudi vrnitev na obnovljeno in izbris", { timeout: 60_000 }, async () => {
  const { o, polje, naDisku } = await pogovor("staro");
  await o.pocakaj(ZAMIK);
  expect(osnutki()).toEqual([]);
  for (const besedilo of ["staro!", "staro", ""]) {
    await o.vpisi(polje(), besedilo);
    await o.pocakaj(ZAMIK);
    expect(await naDisku()).toBe(besedilo);
  }
});

test("dolgo besedilo se ob odhodu na drug zaslon ne skrajsa", { timeout: 60_000 }, async () => {
  const { o, polje } = await pogovor("");
  const dolgo = "beseda ".repeat(12_000);
  await o.vpisi(polje(), dolgo);
  await o.pocakaj(ZAMIK);
  await o.meni("Klici");
  await o.meni("Pogovor");
  await o.dokler(() => polje()?.value !== "");
  expect(polje().value.length).toBe(dolgo.length);
});

test("vpis med izpadom streznika gre na streznik, ko se stran zapira, z zahtevo, ki stran prezivi", { timeout: 60_000 }, async () => {
  const { o, polje, spomin, naDisku } = await pogovor("staro");
  await o.pocakaj(ZAMIK); // polozaj (zaslon Pogovor) je na strezniku
  let tece = false;
  prehod.pred = (ime) => { if (!tece && ime === "shraniSpominVmesnikaFn") throw izpad(); };
  await o.vpisi(polje(), "napisano med izpadom");
  await o.pocakaj(ZAMIK);
  expect([polje().value, await naDisku()]).toEqual(["napisano med izpadom", "staro"]);
  tece = true;
  okno.dispatchEvent(new Event("pagehide"));
  await o.pocakaj(100);
  expect(await naDisku()).toBe("napisano med izpadom");
  await spomin.pozabiVse();
  // telo zahteve v bajtih: najvecje gre brez keepalive, ker jih brskalnik sprejme skupaj za najvec 64 KiB
  const prezivi = ({ data, fetch: pot }: Zahteva) => {
    const poslano: Array<boolean | undefined> = [];
    vi.stubGlobal("fetch", (_naslov: string, m: RequestInit) => poslano.push(m.keepalive));
    for (const bajtov of [20_000, 55_000, 57_000]) void pot?.("/", { body: "č".repeat(bajtov / 2) });
    vi.unstubAllGlobals();
    return [typeof data === "number" ? "pozabi" : Object.keys(data).find((k) => k !== "vpisan"), ...poslano];
  };
  expect(zapisi.map(prezivi)).toEqual([["stran", true, true, false], ["osnutek"], ["osnutek", true, true, false], ["pozabi", true, true, false]]);
});

test("»Pozabi« pove cas klika: osnutek, ki ga je druga stran vpisala prej, se po njem ne sprejme vec, vpisan po kliku pa velja", { timeout: 60_000 }, async () => {
  const { F, spomin, naDisku } = await pogovor("skrivno");
  const zDrugeStrani = async (osnutek: string, vpisan: number) => (await F.shraniSpominVmesnikaFn!({ data: { osnutek, vpisan } }), naDisku());
  const cez = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const prej = Date.now();
  await cez(5);
  prehod.pred = async (ime) => { if (ime === "pozabiSpominVmesnikaFn") await cez(50); };
  const pozabljeno = spomin.pozabiVse();
  await cez(5);
  const potem = Date.now();
  await pozabljeno;
  expect(await zDrugeStrani("skrivno", prej)).toBe("");
  expect(await zDrugeStrani("po kliku", potem)).toBe("po kliku");
});
