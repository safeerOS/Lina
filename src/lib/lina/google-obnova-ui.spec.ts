/** Kartica Google: uvozen kljuc skrbnika brez obicajne prijave in brez gcloud mora povedati, kaj manjka, in ponuditi korak. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "./besedila.ts";
import type { StanjeGoogleRacuna } from "./google-racun.server.ts";
import { izrisi } from "./lov-okolje.ts";

const lazno = vi.hoisted(() => ({ klici: [] as string[], stanja: [] as unknown[], projekti: [] as unknown[][] }));
/** Strezniske funkcije: vsak klic da naslednji pripravljeni odgovor, zadnji se ponavlja. */
vi.mock("@/lib/lina/functions.ts", () => {
  const naslednji = (v: unknown[]) => (v.length > 1 ? v.shift() : v[0]);
  const stanje = (ime: string) => async () => (lazno.klici.push(ime), naslednji(lazno.stanja));
  return {
    ...Object.fromEntries(["kodaGoogleFn", "namestiGcloudFn", "narediTrajnoFn", "pozabiGoogleFn", "preklicGoogleFn", "potrdiNeznanKljucFn", "preklicTrajneFn", "stanjeGoogleFn", "uvoziTrajnoFn", "zacniGoogleFn"].map((i) => [i, stanje(i)])),
    projektiGoogleFn: async () => (lazno.klici.push("projektiGoogleFn"), naslednji(lazno.projekti)),
  };
});

let google: typeof import("../../components/google-prijava.tsx");
// modul (z functions.ts) se nalozi enkrat in z daljso mejo: pod obremenitvijo nalaganje traja vec
beforeAll(async () => {
  google = await import("../../components/google-prijava.tsx");
}, 120_000);

type Stanje = Parameters<typeof google.ObnovaPrijave>[0]["s"];
const osnova: Stanje = { zdravje: "deluje", obnoviObicajno: true, gcloudNajden: false, namestljiv: true, namestitev: { faza: "mirno", sporocilo: null } };
const klik: string[] = [];
const vhod = (s: Partial<Stanje>) => ({ s: { ...osnova, ...s }, blokirano: false, gumb: "", onPrijava: () => klik.push("prijava"), onNamesti: () => klik.push("namesti") });
const izris = (s: Partial<Stanje>) => renderToStaticMarkup(createElement(google.ObnovaPrijave, vhod(s)));

describe("obnova obicajne prijave Google", () => {
  it("brez gcloud: razlaga in namestitev z dovoljenjem, ne gumb za prijavo, ki ne naredi nic", () => {
    const h = izris({});
    expect(h).toContain(t("gtObnovi"));
    expect(h).toContain(t("gpNamestiRazlaga"));
    expect(h).toContain(`>${t("gpNamestiDa")}</button>`);
    expect(h).not.toContain(`>${t("gpGumb")}</button>`);
  });
  it("gumb sprozi korak, ki ga napoveduje", () => {
    klik.length = 0;
    const gumb = (s: Partial<Stanje>) => {
      const deli = (google.ObnovaPrijave(vhod(s)) as { props: { children: unknown[] } }).props.children as ({ type?: string; props: { onClick: () => void } } | null)[];
      deli.find((d) => d?.type === "button")!.props.onClick();
    };
    gumb({});
    gumb({ gcloudNajden: true });
    expect(klik).toEqual(["namesti", "prijava"]);
  });
  it("gcloud je: prijava; sistem brez podprte namestitve: navodilo brez gumba", () => {
    expect(izris({ gcloudNajden: true })).toContain(`>${t("gpGumb")}</button>`);
    const h = izris({ namestljiv: false });
    expect(h).toContain(t("gpNeDeluje"));
    expect(h).not.toContain("<button");
  });
  it("neuspela namestitev pove razlog; potekla obicajna prijava ima gumb; veljavna nima nicesar", () => {
    expect(izris({ namestitev: { faza: "napaka", sporocilo: "Ni prostora." } })).toContain("Ni prostora.");
    const potekla = izris({ obnoviObicajno: false, zdravje: "potekla", gcloudNajden: true });
    expect(potekla).toContain(`>${t("gpGumb")}</button>`);
    expect(potekla).not.toContain("gt-obnovi");
    expect(izris({ obnoviObicajno: false })).toBe('<div><div role="status"></div></div>');
  });
  it("napacno izbrana velika datoteka: v Lino gre najvec 64 kB, kljuc v celoti", async () => {
    expect((await google.vsebinaKljuca(new Blob(["a".repeat(300_000)]))).length).toBe(64 * 1024);
    expect(await google.vsebinaKljuca(new Blob(["{\"type\":\"service_account\"}"]))).toBe('{"type":"service_account"}');
  });
});

describe("kartica Google v oknu", () => {
  const MIRNO: StanjeGoogleRacuna = {
    gcloudNajden: true, namestljiv: true, namestitev: { faza: "mirno", sporocilo: null }, prijavljen: true,
    prijava: { faza: "mirno", povezava: null, potrebnaKoda: false, kodaPoslana: false, vzrok: null, podrobnosti: [] } as unknown as StanjeGoogleRacuna["prijava"],
    klicTece: false, zdravje: "deluje", preverba: "mirno", vrstaPrijave: "trajna", trajniKljuc: true, obnoviObicajno: false, prejeta: false, neUporabljam: false,
    trajna: { faza: "mirno", razlog: null, koda: null, projekt: "moj-projekt-12", kljucOstal: [] },
  };
  const z = (s: Partial<Omit<StanjeGoogleRacuna, "trajna">> = {}, trajna: Partial<StanjeGoogleRacuna["trajna"]> = {}): StanjeGoogleRacuna => ({ ...MIRNO, ...s, trajna: { ...MIRNO.trajna, ...trajna } });
  const PROJEKT = { id: "moj-projekt-12", ime: "Moj projekt", obracun: true };
  let zadnja: Awaited<ReturnType<typeof izrisi>> | null = null;
  const odpri = async (stanja: StanjeGoogleRacuna[], projekti: unknown[][] = [[PROJEKT]]) => {
    lazno.stanja = stanja;
    lazno.projekti = projekti;
    zadnja = await izrisi(async () => createElement(google.GooglePrijava, { project: "moj-projekt-12", onProject: () => undefined, onError: () => undefined }));
    return zadnja;
  };
  const klicev = (ime: string) => lazno.klici.filter((k) => k === ime).length;
  beforeEach(() => {
    lazno.klici = [];
  });
  afterEach(async () => {
    await zadnja?.odmontiraj();
    vi.restoreAllMocks();
  });

  it("med cakanjem na Google »Prekliči« prekine vzpostavitev trajne prijave in nic drugega", async () => {
    const o = await odpri([z({ vrstaPrijave: "zacasna" }, { faza: "caka" }), z({ vrstaPrijave: "zacasna" })]);
    await o.klik(o.gumb(t("gpPreklici")));
    expect(lazno.klici.filter((k) => k !== "stanjeGoogleFn" && k !== "projektiGoogleFn")).toEqual(["preklicTrajneFn"]);
    expect(o.besedilo()).not.toContain(t("gtCaka"));
  });
  it("prazen seznam projektov: stanje se prebere znova in kartica ponudi obnovo; po njej se projekti nalozijo", async () => {
    const o = await odpri([z(), z({ obnoviObicajno: true }), z()], [[], [PROJEKT]]);
    await o.dokler(() => o.besedilo().includes(t("gtObnovi")));
    expect(klicev("stanjeGoogleFn")).toBe(2);
    await o.klik(o.gumb(t("gpGumb")));
    await o.dokler(() => o.besedilo().includes("Moj projekt"));
    expect(lazno.klici).toContain("zacniGoogleFn");
  });
  it("Google se ni odgovoril (zdravje neznano): kartica stanje bere naprej; ko je znano, neha", async () => {
    const premori = vi.spyOn(globalThis, "setInterval");
    await odpri([z({ zdravje: "neznano" })]);
    expect(premori.mock.calls.map((k) => k[1])).toEqual([10_000]);
    premori.mockClear();
    await zadnja!.odmontiraj();
    await odpri([z()]);
    expect(premori.mock.calls).toEqual([]);
  });
  it("podrocja za bralnik zaslona so v strani ze pred sporocilom", async () => {
    const o = await odpri([z({ vrstaPrijave: "zacasna" })]);
    const podrocja = o.vsebnik.querySelectorAll("[role=\"status\"]").map((x) => x.textContent);
    expect(podrocja).toEqual(["", "", ""]);
  });
  it("neznan kljuc: cas je naveden kot cas, ne kot Googlova koda; brez zapisa besedilo casa ne obljublja", async () => {
    const o = await odpri([z({ vrstaPrijave: "zacasna" }, { faza: "napaka", razlog: "kljuc-neznan", koda: "moj-projekt-12, 2026-12-26 14:30" })]);
    expect(o.besedilo()).toContain(t("gtRazlogKljucNeznan"));
    expect(o.besedilo()).toContain("moj-projekt-12, 2026-12-26 14:30");
    expect(o.besedilo()).not.toContain(t("gtKoda"));
    await o.odmontiraj();
    const brez = await odpri([z({ vrstaPrijave: "zacasna" }, { faza: "napaka", razlog: "kljuc-neznan", koda: null })]);
    expect(brez.besedilo()).toContain(t("gtRazlogKljucNeznanBrezCasa"));
    await brez.odmontiraj();
    const google = await odpri([z({ vrstaPrijave: "zacasna" }, { faza: "napaka", razlog: "pravice", koda: "PERMISSION_DENIED" })]);
    expect(google.besedilo()).toContain(`${t("gtKoda")} PERMISSION_DENIED`);
  });
  it("opozorilo o neznanem kljucu ima gumb »Razumem« tudi ob delujoci trajni prijavi; druga opozorila ga nimajo", async () => {
    const o = await odpri([z({}, { faza: "napaka", razlog: "kljuc-neznan", koda: "moj-projekt-12, 2026-12-26 14:30" }), z()]);
    await o.klik(o.gumb(t("opozRazumem")));
    expect(lazno.klici).toContain("potrdiNeznanKljucFn");
    await o.odmontiraj();
    const drugo = await odpri([z({ vrstaPrijave: "zacasna" }, { faza: "napaka", razlog: "pravice" })]);
    expect(drugo.besedilo()).not.toContain(t("opozRazumem"));
  });
  it("zavrnjen uvozen kljuc ob delujoci trajni prijavi: besedilo ne trdi, da trajna prijava ne dela", async () => {
    const o = await odpri([z({}, { faza: "napaka", razlog: "zavrnjen" })]);
    expect(o.besedilo()).toContain(t("gtRazlogZavrnjenUvoz"));
    expect(o.besedilo()).not.toContain(t("gtRazlogZavrnjen"));
    await o.odmontiraj();
    const brez = await odpri([z({ vrstaPrijave: "zacasna" }, { faza: "napaka", razlog: "zavrnjen" })]);
    expect(brez.besedilo()).toContain(t("gtRazlogZavrnjen"));
  });
});
