/**
 * NALOGA-58: logika odjemalca spomina vmesnika brez strezniskih funkcij (te dobi kot odvisnosti), da jo preizkus pozene v node.
 * - en nalaganje na zagon strani; neuspelo branje se ne predpomni (naslednji klic poskusi znova) in ne obnovi nicesar;
 * - zapomniSi popravek takoj uveljavi v predpomnilniku (ponovno odprt zaslon vidi zadnji osnutek), na streznik gre z zamikom;
 * - »Pozabi« in stikalo pocakata zadnje posiljanje, zavrzeta cakajoce in zastarele odgovore (rod) in zapise iz casovnikov,
 *   ki so nastali pred njima; kar pride za njima (zapis, branje, drug ukaz), pocaka njiju;
 * - osnutek, ki ne pride na streznik, gre z naslednjim zapisom znova; polozaj (zaslon, podokna, drsniki, filtri) gre enkrat: znova
 *   poslan bi prepisal, kar je medtem zapisalo drugo okno. Vsak gre v svoji zahtevi, ker mora polozaj zaprtje strani vedno preziveti,
 *   dolg osnutek pa je za to prevelik;
 * - isto Lino lahko odpre se zavihek brskalnika na istem racunalniku (ista ura), s svojim predpomnilnikom: zapis zato nosi cas vpisa,
 *   »Pozabi« in stikalo pa cas klika. Streznik ne sprejme, kar je vpisano pred zadnjim izbrisom ali zadnjim osnutkom. Okno cas meri po
 *   enakomerni uri (performance.now), ki je prestavitev ure in spanje racunalnika ne premakneta, v uro racunalnika ga pretvori na poti ven.
 */
import { prazenSpomin, razberiSpomin, uporabiPopravek, type PopravekSpomina, type SpominVmesnika } from "./spomin-vmesnika.ts";

export type StrezniskeFunkcije = {
  preberi: () => Promise<unknown>;
  /** `prezivi`: zahteva mora prispeti, tudi ce se stran med potjo zapre. */
  shrani: (popravek: PopravekSpomina, prezivi?: boolean) => Promise<unknown>;
  pozabi: (klik: number) => Promise<unknown>;
};

/** Vrsta, v kateri ukaz dobi mesto takoj, izvede pa se, ko pride na vrsto. */
type Vrsta = (delo: () => Promise<unknown>) => Promise<unknown>;

export type MoznostiOdjemalca = { zamikMs?: number; casovnik?: { nastavi: (f: () => void, ms: number) => unknown; pocisti: (id: unknown) => void } };

function zdruziPopravek(a: PopravekSpomina, b: PopravekSpomina): PopravekSpomina {
  return {
    ...a,
    ...b,
    ...(a.podokna || b.podokna ? { podokna: { ...a.podokna, ...b.podokna } } : {}),
    ...(a.drsniki || b.drsniki ? { drsniki: { ...a.drsniki, ...b.drsniki } } : {}),
    ...(a.filtri || b.filtri ? { filtri: { ...a.filtri, ...b.filtri } } : {}),
  };
}

export function ustvariOdjemalecSpomina(fn: StrezniskeFunkcije, moznosti: MoznostiOdjemalca = {}) {
  const zamik = moznosti.zamikMs ?? 600;
  const cas = moznosti.casovnik ?? { nastavi: (f: () => void, ms: number) => setTimeout(f, ms), pocisti: (id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>) };
  let nalozen: Promise<SpominVmesnika> | null = null;
  let znan: SpominVmesnika | null = null;
  let vklopljeno = true; // zadnje znano stikalo; dokler spomin ni nalozen, privzeto lastnika
  let potrjenoStikalo = true; // v zadnjem odgovoru streznika: velja spet, ce vklop ne uspe
  let osnutek: Pick<PopravekSpomina, "osnutek" | "vpisan"> = {}; // streznik ga se ni potrdil
  let polozaj: PopravekSpomina = {}; // caka na pot; cas ima najstarejsi del, da z njim ne pride nic, vpisano pred »Pozabi« drugega okna
  let predBranjem: PopravekSpomina = {}; // polozaj, zapisan, ko spomin ni nalozen: prebrano ga morda se nima
  let zadnjiVpis = 0; // zadnji vpis osnutka, »Pozabi« ali stikalo v tem oknu (enakomerna ura)
  let casovnik: unknown = null;
  let zadnjePosiljanje: Promise<unknown> = Promise.resolve();
  let zadnjiUkaz: Promise<unknown> = Promise.resolve(); // »Pozabi«, stikalo ali zaprtje strani: bralec pocaka
  let rod = 0;
  let rodStikala = 0; // zadnji klik na stikalo: odgovor na zahtevo pred njim o stikalu ne pove nic vec
  let stikalNaPoti = 0; // poslani kliki na stikalo, na katere odgovora se ni
  const cakajociUkazi = new Set<() => Promise<unknown>>();

  const casVpisa = () => (zadnjiVpis = Math.max(performance.now(), zadnjiVpis + 1));
  const poUri = (vpis: number) => Math.round(Date.now() - performance.now() + vpis);
  const zapis = (p: PopravekSpomina): PopravekSpomina => (p.vpisan === undefined ? p : { ...p, vpisan: poUri(p.vpisan) });

  function nastaviZnan(s: SpominVmesnika) {
    znan = s;
    nalozen = Promise.resolve(s);
    predBranjem = {};
  }

  /**
   * Odgovor je stanje streznika; kar ga se ni doseglo, se uporabi nanj, da predpomnilnik ne skoci nazaj. `prehitel`: zahteva je sla ob
   * zaprtju strani na pot za klikom na stikalo, pa ga je lahko prehitela: stanje stikala v odgovoru morda ni zadnje.
   */
  function sprejmi(z: unknown, moj: number, prehitel = false): SpominVmesnika {
    const s = [predBranjem, polozaj, osnutek].reduce<SpominVmesnika>((v, p) => uporabiPopravek(v, zapis(p)), razberiSpomin(z));
    if (!prehitel) potrjenoStikalo = s.zapomni;
    if (!prehitel && moj >= rodStikala) {
      vklopljeno = s.zapomni;
      if (!vklopljeno) zavrziCakajoce(); // tudi vpis med klikom na izklop in potrditvijo; sicer bi sel na pot ob poznejsem vklopu
    }
    if (moj === rod) nastaviZnan(s);
    return s;
  }

  /** Ukaz ali zaprtje strani: kar je slo na pot prej, predpomnilnika ne spremeni vec, bralec pa pocaka in vprasa streznik. */
  function novRod(): number {
    znan = nalozen = null;
    predBranjem = {};
    return ++rod;
  }

  function nalozi(): Promise<SpominVmesnika> {
    if (nalozen) return nalozen;
    const moj = rod;
    const p: Promise<SpominVmesnika> = zadnjiUkaz
      .then(() => fn.preberi())
      // »Pozabi« ali stikalo med branjem: prebrano je staro, zato se prebere znova
      .then((z) => (moj === rod ? (znan ?? sprejmi(z, moj)) : nalozi()))
      .catch(() => {
        // Ne predpomni napake (odjava, streznik se zaganja): nicesar ne obnovi, naslednji klic poskusi znova.
        if (nalozen === p) nalozen = null;
        return prazenSpomin(false);
      });
    nalozen = p;
    return p;
  }

  /** Zapis se sestavi sele, ko pride na vrsto: kar je medtem odneslo zaprtje strani ali zavrgel ukaz, ne gre se enkrat. */
  async function poslji(del: "polozaj" | "osnutek", moj: number, konec: boolean): Promise<void> {
    const p: PopravekSpomina = del === "polozaj" ? polozaj : osnutek;
    if (moj !== rod || Object.keys(p).length === 0) return; // pred ukazom ne gre nic, kar je nastalo po kliku: ukaz bi ga izbrisal
    if (del === "polozaj") polozaj = {};
    const z = await fn.shrani(zapis(p), konec || del === "polozaj");
    if (konec) return; // ce se stran vrne, gre osnutek se enkrat: ukaz, ki je se cakal, ga je lahko izbrisal
    if (osnutek === p) osnutek = {};
    sprejmi(z, moj);
  }

  /** `konec` (stran se zapira): vse, tudi cakajoci ukaz, gre takoj in mimo vrste, ker bi s stranjo propadlo. Stran se lahko vrne (gumb Nazaj). */
  function izprazni(konec = false): void {
    const moj = konec ? novRod() : rod;
    if (konec) {
      const poslano = [...[...cakajociUkazi].map((ukaz) => ukaz()), poslji("polozaj", moj, true), poslji("osnutek", moj, true)];
      zadnjiUkaz = zadnjePosiljanje = Promise.allSettled([zadnjePosiljanje, ...poslano]);
      return;
    }
    // Posiljanja v verigi (pregled 4): na streznik pridejo po vrsti, »Pozabi« in stikalo pocakata vsa, ne samo zadnjega.
    for (const del of ["polozaj", "osnutek"] as const) zadnjePosiljanje = zadnjePosiljanje.then(() => poslji(del, moj, false)).catch(() => undefined);
  }

  /** Rod ob nastanku zapisa: zapis iz casovnika, ki je nastal pred »Pozabi«/stikalom, se zavrze. */
  function rodZdaj(): number {
    return rod;
  }

  function zapomni(popravek: PopravekSpomina, odRodu = rod): void {
    if (odRodu !== rod || !vklopljeno) return;
    const { osnutek: besedilo, ...ostalo } = popravek;
    const vpisan = casVpisa();
    if (besedilo !== undefined) osnutek = { osnutek: besedilo, vpisan };
    if (Object.keys(ostalo).length) {
      polozaj = zdruziPopravek({ vpisan, ...polozaj }, ostalo);
      if (!znan) predBranjem = zdruziPopravek(predBranjem, ostalo);
    }
    if (znan) nastaviZnan(uporabiPopravek({ ...znan, vpisan: 0 }, popravek)); // lastni vpis je za to okno vedno najnovejsi
    cas.pocisti(casovnik);
    casovnik = cas.nastavi(izprazni, zamik);
  }

  const zavrziCakajoce = () => void (osnutek = polozaj = {});

  function izvedi(f: (klik: number) => Promise<unknown>, vrsta: Vrsta = (delo) => delo()): Promise<SpominVmesnika> {
    const klik = casVpisa();
    const prej = zadnjePosiljanje;
    const moj = novRod(); // starega ne dobi nihce, tudi ce ukaz ne uspe
    // vklop: kar okno kaze ob kliku, si zapomni; za klikom, ker se pretvorba v uro racunalnika zaokrozi vsakic posebej
    if (Object.keys(polozaj).length) polozaj = { ...polozaj, vpisan: casVpisa() };
    predBranjem = polozaj; // gre za ukazom, prebrano ga morda se nima
    let poslan: Promise<unknown> | undefined;
    let prehitel = false;
    const ukaz = () => {
      cakajociUkazi.delete(ukaz);
      if (!poslan) prehitel = stikalNaPoti > 0 && moj !== rodStikala;
      return (poslan ??= f(poUri(klik)));
    };
    cakajociUkazi.add(ukaz);
    const p = vrsta(() => prej.then(ukaz)).then((z) => sprejmi(z, moj, prehitel));
    zadnjiUkaz = zadnjePosiljanje = p.catch(() => undefined);
    return p;
  }

  function nastaviZapomni(vklop: boolean): Promise<SpominVmesnika> {
    if (vklop) vklopljeno = true; // vpis takoj po kliku velja
    else zavrziCakajoce();
    const p = izvedi((klik) => {
      stikalNaPoti++;
      return fn.shrani({ zapomni: vklop, vpisan: klik }, true).finally(() => stikalNaPoti--);
    });
    const moj = (rodStikala = rod);
    p.catch(() => void (moj === rodStikala && (vklopljeno = potrjenoStikalo)));
    if (vklop) izprazni(); // kar je cakalo na casovnik ali prejsnji zapis, gre takoj za ukazom
    return p;
  }
  function pozabiVse(vrsta?: Vrsta): Promise<SpominVmesnika> {
    zavrziCakajoce();
    return izvedi((klik) => fn.pozabi(klik), vrsta);
  }

  /** Zadnje znano stanje stikala (sinhrono). */
  const zapomniVklopljen = () => vklopljeno;

  return { nalozi, zapomni, izprazni, nastaviZapomni, pozabiVse, zapomniVklopljen, rodZdaj };
}
