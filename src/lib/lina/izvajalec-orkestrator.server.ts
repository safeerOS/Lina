/**
 * Linin vgrajeni samostojni izvajalec za orkestrator (lastnik 28. 11. 2026):
 * Lina je sposobna izvajati naloge in programirati povsem samostojno preko svojega večstopenjskega
 * orkestratorja z vgrajenimi orodji (raziskovanje kode, Gradle CLI gradnja, preizkusi, popravki)
 * ali predlagati pomočnika (dodeli_pomocniku), ne da bi bil Claude Code potreben ali nameščen.
 */
import { besediloZPrograni } from "./asistent.server.ts";
import { createHash } from "node:crypto";
import type { Izvajalec, Naloga, Dogodek } from "./asistent.server.ts";
import type { Dokaz, VirNadaljevanja } from "./kanal-claude.ts";
import { orkestrator, jeOrkestratorVklopljen, type StanjeNaloge } from "./orkestrator.server.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import { resolveDataDir } from "./store.server.ts";
import { jeLastnikovVir, zgostitevPrikaza } from "./kanal-claude.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";
import { jeKanalZaslona, priklopiKanal, ukazSKanala, ustaviKanal } from "./zaslon-telefon.server.ts";
import { jeKanalSvetovalca, priklopiSvetovalca, ustaviSvetovalca, vprasajSTelefona } from "./svetovalec-telefon.server.ts";

export type MoznostiIzvajalcaOrkestrator = {
  root?: string;
  odmikPoizvedovanjaMs?: number;
  /** Imena nameščenih cli-anything-* (preizkus); privzeto samo, ko je dodatek Programi vklopljen. */
  programi?: () => Promise<string[]>;
};

/** Zaporedna branja brez veljavnega zapisa (pri 350 ms približno 7 s), preden spremljanje odneha. */
const NAJVEC_NEVELJAVNIH = 20;

type AktivnaNalogaOrkestratorja = {
  orkestratorId: string;
  posiljatelj: string;
  naDogodek: (d: Dogodek) => void;
  ustavljeno: boolean;
  casovnik?: ReturnType<typeof setInterval>;
  /**
   * Naloga 38: vprasanja, poslana napravi te naloge, in zgostitev prikaza, ki jo je naprava videla. Naloga 87 (R2-10): vec hkrati
   * (cakanje + odlozeni koraki), po zahtevaId.
   */
  poslano: Map<string, { zgostitev: string; orodje: string; predogled: string }>;
  /** Ob prevezavi na nov poslušalec: čakajoče vprašanje lastniku in odobritev se pošljeta znova. */
  ponastavi?: () => void;
};

/**
 * Telefon zavrne cel odgovor z dogodki, ce je predogled daljsi od 4000 ali opis od 8000 znakov, zato oboje skrajsamo.
 * Skrajsanega predogleda se s telefona ne da dovoliti (odobri() ga primerja s shranjenim): lastnik ne vidi celote.
 */
/** Zadnja vrstica skrajšanega predogleda; isti niz preverja telefon (DialerActivity). */
const SKRAJSANO = "… [skrajšano]";
const zaTelefon = (predogled: string, opis: string): { predogled: string; opis: string } => {
  const rez = (b: string, n: number) => b.slice(0, n).replace(/[\uD800-\uDBFF]$/, "");
  // oznaka je v predogledu (ne v nepreverjenem opisu modela); telefon ob njej ne ponudi »Dovoli«
  return predogled.length > 4000
    ? { predogled: `${rez(predogled, 4000 - SKRAJSANO.length - 1)}\n${SKRAJSANO}`, opis: rez(opis, 8000) }
    : { predogled, opis: rez(opis, 8000) };
};

/**
 * Id odobritve za telefon: 5 crk po ID_ODOBRITVE (a-z brez l). Telefon in streznik drugih oblik ne sprejmeta, id vprasanja
 * orkestratorja pa ima 16 sestnajstiskih znakov. Izpeljan iz njega, zato je po ponovnem zagonu in prevezavi enak.
 */
export const oznakaOdobritve = (vprasanjeId: string): string =>
  [...createHash("sha256").update(vprasanjeId).digest().subarray(0, 5)].map((b) => "abcdefghijkmnopqrstuvwxyz"[b % 25]).join("");

export class IzvajalecOrkestrator implements Izvajalec {
  readonly ime = "lina-orkestrator";
  private readonly root: string;
  private readonly intervalMs: number;
  private readonly aktivne = new Map<string, AktivnaNalogaOrkestratorja>();
  private readonly programi: () => Promise<string[]>;

  constructor(moznosti: MoznostiIzvajalcaOrkestrator = {}) {
    this.root = resolveDataDir(moznosti.root);
    this.intervalMs = moznosti.odmikPoizvedovanjaMs ?? 350;
    const root = this.root;
    this.programi = moznosti.programi ?? (async () => (await import("./programi-dodatek.server.ts")).programiZaModel(async () => (await import("./pravila.server.ts")).loadPravila(root)));
  }

  async razpolozljiv(): Promise<boolean> {
    return await jeOrkestratorVklopljen(this.root);
  }

  async zacni(naloga: Naloga, naDogodek: (d: Dogodek) => void, preklicana?: () => boolean): Promise<void> {
    if (preklicana?.()) throw new Error("Naloga je bila preklicana pred oddajo.");
    if (jeKanalZaslona(naloga.id)) throw new Error("Ta id velja samo za ukaze Lininemu zaslonu.");
    if (jeKanalSvetovalca(naloga.id)) throw new Error("Ta id velja samo za vprašanje svetovalcu.");
    // ista naprava je isti id zahteve že oddala (ponovitev po izgubljenem odgovoru ali ponovnem zagonu Line): ena naloga, ne dve
    if (await this.obnovi(naloga.id, naloga.posiljatelj, naDogodek)) return;
    // isti id pod drugo napravo ali ustavljen: nova naloga ne sme prepisati žive
    if (this.aktivne.has(naloga.id)) throw new Error("Naloga s tem id ze tece.");

    // odkljukana tocka seznama je opravljena: ne izvede se znova in ne izbere mape (isto kot pogovor na racunalniku)
    const { odprtiDel, VSE_ODKLJUKANO } = await import("./projekt.ts");
    const { odprto, koncano } = odprtiDel(naloga.besedilo);
    if (koncano) return naDogodek({ vrsta: "izid", ok: true, besedilo: VSE_ODKLJUKANO[(await razresiJezikUporabnika(this.root)) === "en" ? "en" : "sl"] });
    // ponavljanje (»vsak dan ob 7h ...«) je rutina ali vprasanje, nikoli enkratna naloga (ista pot kot pogovor na racunalniku)
    const rutina = await (await import("./rutine.server.ts")).rutinaIzBesed(this.root, odprto, { naloga: true, celo: naloga.besedilo, signal: new AbortController().signal });
    if (rutina) return naDogodek({ vrsta: "izid", ok: true, besedilo: rutina.besedilo });

    const o = orkestrator(this.root);
    // Lina 0.2.26: za naloge s telefona zadosca ENO potrdilo lastnika (na telefonu ALI racunalniku) za celo nalogo
    // Naloga s telefona dobi isti podpisani Projekt kot naloga z računalnika (ena kartica, ista listina in dokazi). Listina se
    // podpiše takoj: lastnik je nalogo sprožil z enim klikom na svoji napravi.
    const pr = await import("./projekt.server.ts");
    const zagon = await import("./hiter-zagon-orkestratorja.server.ts").then((m) => m.pripraviHitriZagon(this.root, odprto)).catch(() => null);
    if (zagon?.vprasanje) return naDogodek({ vrsta: "izid", ok: true, besedilo: zagon.vprasanje[(await razresiJezikUporabnika(this.root)) === "en" ? "en" : "sl"] });
    // delavec mora vedeti, katero mapo sodnik meri (enako kot pri zagonu iz pogovora)
    const cilj = zagon?.delovnaMapa ? `${naloga.besedilo}\n\n[Pripravljena delovna mapa: ${zagon.delovnaMapa}]` : naloga.besedilo;
    // dodatek Programi: pripis gre nalogi (ne v cilj projekta); program zažene orodje kernel_ukaz, dejanje potrdi lastnik
    const programi = await this.programi().catch(() => [] as string[]);
    const zProgrami = (c: string) => {
      const z = programi.length ? `${besediloZPrograni(c, programi)}\n[Program zaženi z orodjem kernel_ukaz, npr. ["cli-anything-${programi[0]}", "--json", ...].]` : c;
      return z.length <= 4000 ? z : c; // meja cilja orkestratorja (NAJVEC_ZNAKOV_CILJA): naloga brez pripisa je boljša od zavrnjene
    };
    const projekt = await pr.odpriProjekt(this.root, cilj, { delovnaMapa: zagon?.delovnaMapa ?? null, potrdiTakoj: true });
    const pripeta = await pr.pripniVProstoMapo(this.root, projekt.id, (ciljNaloge, projektId) =>
      o.nova({ cilj: zProgrami(ciljNaloge), tip: pr.tipNalogeProjekta(projekt), enojnaPotrditev: true, projekt: projektId, brezStropa: true, izvor: { naprava: naloga.posiljatelj, zahteva: naloga.id } }),
    ).catch(async (e) => {
      // naloga se ni ustvarila (npr. polna vrsta): projekt ne sme ostati odprt brez delavca
      await pr.oznacNiNarejeno(this.root, projekt.id, "napaka").catch(() => undefined);
      // besedila izjeme telefon ne dobi, zato gre zasedena mapa kot izid
      if (!(e instanceof pr.MapaZasedena)) throw e;
      naDogodek({ vrsta: "izid", ok: false, besedilo: e.message });
      return null;
    });
    if (!pripeta) return;
    const s = pripeta.naloga;

    const enkrat = (await import("./openbot/routine-planner.ts")).opombaEnkrat([odprto], (await razresiJezikUporabnika(this.root)) === "en");
    naDogodek({
      vrsta: "stanje",
      besedilo: `Lina je prevzela nalogo in vzpostavlja avtonomni cikel programiranja.${enkrat && ` ${enkrat}`}`,
      tek: s.id,
    });

    const zapis = this.spremljaj(naloga.id, s.id, naloga.posiljatelj, naDogodek);

    // Zaženi orkestratorsko zanko v ozadju
    void o.teci(s.id).catch((err) => {
      if (zapis.casovnik) clearInterval(zapis.casovnik);
      // poslušalec je lahko medtem prevezan (obnovi): izid gre trenutnemu
      zapis.naDogodek({ vrsta: "izid", ok: false, besedilo: `Napaka orkestratorja: ${(err as Error).message}` });
      if (this.aktivne.get(naloga.id) === zapis) this.aktivne.delete(naloga.id);
    });
  }

  /** Spremlja nalogo orkestratorja in jo prevaja v dogodke za telefon; odDogodka = zadnji dogodek, ki ga telefon ne dobi znova. */
  private spremljaj(nalogaId: string, orkId: string, posiljatelj: string, naDogodek: (d: Dogodek) => void, odDogodka = 0): AktivnaNalogaOrkestratorja {
    const o = orkestrator(this.root);
    const zapis: AktivnaNalogaOrkestratorja = {
      orkestratorId: orkId,
      posiljatelj: posiljatelj,
      naDogodek,
      ustavljeno: false,
      poslano: new Map(),
    };
    this.aktivne.set(nalogaId, zapis);

    let zadnjiStDogodka = odDogodka;
    let zadnjaFaza = "";
    zapis.ponastavi = () => { zadnjaFaza = ""; zapis.poslano.clear(); };
    let neveljavnih = 0;
    // naloga 87 (R2-10): vprasanje v odlozenem koraku (faza caka-potrditev brez cakanja) gre telefonu kot odobritev, iz shrambe
    const posljiOdlozeno = (vprasanjeId: string, klic: { ime: string; argumenti?: Record<string, unknown> }) => {
      if (zapis.poslano.has(vprasanjeId)) return;
      const shranjeno = stanjeVprasanjZaRoot(this.root).vprasanja.find((x) => x.id === vprasanjeId && x.stanje === "caka");
      if (!shranjeno) return;
      const orodje = shranjeno.orodje ?? klic.ime;
      const { predogled, opis } = zaTelefon(shranjeno.predogled ?? JSON.stringify(klic.argumenti ?? {}).slice(0, 1000),
        orodje.startsWith("kernel_") ? `Ga izvedem? (${orodje})` : `Potrditev za izvedbo orodja ${orodje}`);
      const zg = zgostitevPrikaza(orodje, predogled, opis);
      zapis.poslano.set(vprasanjeId, { zgostitev: zg, orodje, predogled });
      zapis.naDogodek({ vrsta: "odobritev", zahtevaId: oznakaOdobritve(vprasanjeId), orodje, opis, predogled, zgostitev: zg });
    };

    let vTeku = false;
    let koncan = false;
    const opazuj = async () => {
      // en poizvedovalni krog naenkrat in izid samo enkrat
      if (vTeku || koncan) return;
      vTeku = true;
      try { await opazujEnkrat(); } finally { vTeku = false; }
    };
    const opazujEnkrat = async () => {
      if (zapis.ustavljeno) return;
      const stanje: StanjeNaloge | null = await o.preberi(orkId).catch(() => null);
      if (zapis.ustavljeno) return;
      // nepodpisan (zamenjan) zapis je samo za branje: telefon iz njega ne dobi ne izida ne vprašanja za odobritev
      if (!stanje || stanje.nepreverjeno) {
        // zapis je izginil ali ni več podpisan: po NAJVEC_NEVELJAVNIH zaporednih branjih telefon dobi konec (ne visi v nedogled), časovnik se ustavi
        if ((neveljavnih += 1) < NAJVEC_NEVELJAVNIH) return;
        if (zapis.casovnik) clearInterval(zapis.casovnik);
        koncan = true;
        zapis.naDogodek({ vrsta: "izid", ok: false, besedilo: "Zapis naloge na računalniku ni več veljaven; stanje preveri na računalniku." });
        if (this.aktivne.get(nalogaId) === zapis) this.aktivne.delete(nalogaId);
        return;
      }
      neveljavnih = 0;

      // Posreduj nove dogodke orkestratorja kot pregledna vmesna stanja (brez nizkonivojskega suma Klic modela / kernel_preberi)
      for (const d of stanje.dogodki) {
        if (d.st > zadnjiStDogodka) {
          zadnjiStDogodka = d.st;
          const jeSum = d.vrsta === "korak-zacet" && /^(?:Klic modela \d+|kernel_preberi|porocaj_vmesno|Naloga sprejeta\.)$/.test(d.besedilo.trim());
          const jePraznoPorocilo = d.vrsta === "izid-orodja" && d.orodje === "porocaj_vmesno";
          if (!jeSum && !jePraznoPorocilo && (d.vrsta === "nacrt" || d.vrsta === "vmesno" || d.vrsta === "napaka" || (d.vrsta === "korak-zacet" && d.besedilo.includes("potrdil")))) {
            zapis.naDogodek({ vrsta: "stanje", besedilo: d.besedilo });
          }
        }
      }

      // Preveri vprašanja in potrditve (npr. dodeli_pomocniku ali tvegano orodje)
      for (const e of stanje.odlozeni ?? []) if (e.vprasanjeId) posljiOdlozeno(e.vprasanjeId, e.klic);

      if (stanje.cakanje && stanje.cakanje.vprasanjeId && !zapis.poslano.has(stanje.cakanje.vprasanjeId)) {
        const k = stanje.odprti.find((x) => x.id === stanje.cakanje!.klicId);
        // naloga 38 (Q1): telefon vidi predogled in orodje SHRANJENEGA vprasanja (to se odobri), ne surovih argumentov modela
        const shranjeno = stanjeVprasanjZaRoot(this.root).vprasanja.find((x) => x.id === stanje.cakanje!.vprasanjeId);
        const orodje = shranjeno?.orodje ?? k?.ime ?? (stanje.faza === "caka-pomocnika" ? "dodeli_pomocniku" : "orodje");
        const celOpis = stanje.cakanje.vprasanje ?? (stanje.faza === "caka-pomocnika"
          ? `Lina predlaga pomočnika ${stanje.cakanje.pomocnik ?? "agent"} za obsežnejše delo.`
          // naloga 40: dejanje Lina-Kernel lastnik potrdi kot vprasanje »Ga izvedem?« (en da = en klic)
          : orodje.startsWith("kernel_") ? `Ga izvedem? (${orodje})` : `Potrditev za izvedbo orodja ${orodje}`);
        const { predogled, opis } = zaTelefon(shranjeno?.predogled ?? JSON.stringify(k?.argumenti ?? (stanje.cakanje.pomocnik ? { pomocnik: stanje.cakanje.pomocnik } : {})).slice(0, 1000), celOpis);
        const zg = zgostitevPrikaza(orodje, predogled, opis);
        zapis.poslano.set(stanje.cakanje.vprasanjeId, { zgostitev: zg, orodje, predogled });
        zapis.naDogodek({
          vrsta: "odobritev",
          zahtevaId: oznakaOdobritve(stanje.cakanje.vprasanjeId),
          orodje,
          opis,
          predogled,
          zgostitev: zg,
        });
      }

      if (stanje.faza !== zadnjaFaza) {
        const prejsnjaFaza = zadnjaFaza;
        zadnjaFaza = stanje.faza;
        if (prejsnjaFaza === "caka-potrditev" && stanje.faza === "tece") {
          zapis.naDogodek({ vrsta: "stanje", besedilo: "Odgovor sprejet — naloga teče naprej." });
        }
        if (stanje.faza === "caka-lastnika" && stanje.cakanje?.vprasanje) {
          zapis.naDogodek({ vrsta: "stanje", besedilo: stanje.cakanje.vprasanje, tip: "vprasanje", ...(stanje.cakanje.predlogi ? { predlogi: stanje.cakanje.predlogi } : {}) });
        }
      }

      if (stanje.faza === "koncano" || stanje.faza === "ustavljeno" || stanje.faza === "napaka") {
        let projektStanje: { faza: string; povzetek?: string; zadnjiPadec?: string } | null = null;
        if (stanje.projekt) {
          const proj = await import("./projekt.server.ts").then((m) => m.preberiProjekt(this.root, stanje.projekt!)).catch(() => null);
          if (proj) {
            // naloga je končana: sodnik je projekt zaprl že pred koncem naloge, zato živ projekt tu pomeni neuspeh (ne čakanja v nedogled)
            projektStanje = {
              faza: proj.faza,
              povzetek: proj.listina?.povzetek,
              zadnjiPadec: [...proj.dokazi].reverse().find((d) => !d.uspeh)?.izpis,
            };
          }
        }
        // med branjem projekta je lahko telefon nalogo ustavil: konec je takrat že dobil
        if (zapis.ustavljeno) return;
        if (zapis.casovnik) clearInterval(zapis.casovnik);
        koncan = true;
        const ok = projektStanje
          ? projektStanje.faza === "narejeno"
          : (stanje.faza === "koncano" && stanje.razlog !== "neuspeh");
        const zadnjaNapaka = [...stanje.dogodki].reverse().find((d) => d.vrsta === "napaka" && d.besedilo)?.besedilo;
        const razlog = stanje.razlog && stanje.razlog !== stanje.faza ? ` (${stanje.razlog})` : "";
        const besedilo = stanje.odgovor || (ok
          ? (projektStanje?.povzetek || "Avtonomni cikel programiranja uspešno zaključen.")
          : (projektStanje?.zadnjiPadec || zadnjaNapaka || `Naloga zaključena: ${stanje.faza}${razlog}.`));
        zapis.naDogodek({ vrsta: "izid", ok, besedilo });
        this.aktivne.delete(nalogaId);
      }
    };

    zapis.casovnik = setInterval(() => { void opazuj().catch(() => undefined); }, this.intervalMs);
    zapis.casovnik.unref?.();
    return zapis;
  }

  /**
   * Ponovni priklop po ponovnem zagonu Line: povezava telefon-naloga je bila samo v pomnilniku, naloga pa teče naprej. Priklopi se samo
   * naloga, ki jo je dala ISTA naprava z ISTIM id zahteve (oboje je v podpisanem zapisu naloge); nepreverjen zapis nikoli.
   */
  async obnovi(nalogaId: string, posiljatelj: string, naDogodek: (d: Dogodek) => void): Promise<boolean> {
    // Linin zaslon (lastnik 22. 12. 2026): ista podpisana pot (dogodki, nadaljuj, ustavi) kot za nalogo, cilj pa je tekoca zanka
    if (jeKanalZaslona(nalogaId)) return priklopiKanal(this.root, nalogaId, posiljatelj, naDogodek);
    if (jeKanalSvetovalca(nalogaId)) return priklopiSvetovalca(this.root, nalogaId, posiljatelj, naDogodek);
    const preveziZivo = (): boolean | null => {
      const ziva = this.aktivne.get(nalogaId);
      if (!ziva) return null;
      if (ziva.posiljatelj !== posiljatelj || ziva.ustavljeno) return false;
      // strežnik je svoj zapis pozabil (čiščenje), izvajalec nalogo še vodi: dogodki gredo novemu poslušalcu, čakajoča odobritev se pošlje znova
      ziva.naDogodek = naDogodek;
      ziva.ponastavi?.();
      return true;
    };
    const ziva = preveziZivo();
    if (ziva !== null) return ziva;
    // napaka branja ni »take naloge ni«: izjema gre klicatelju (telefon dobi napako in poskusi znova; brez groba in brez druge naloge)
    const s = (await orkestrator(this.root).seznam()).find((x) => !x.nepreverjeno && x.izvor?.zahteva === nalogaId && x.izvor.naprava === posiljatelj);
    if (!s) return false;
    // med branjem seznama jo je lahko priklopil sočasen klic: en časovnik na nalogo
    const vmes = preveziZivo();
    if (vmes !== null) return vmes;
    naDogodek({ vrsta: "stanje", besedilo: "Lina se je znova zagnala; spremljanje naloge se nadaljuje.", tek: s.id });
    this.spremljaj(nalogaId, s.id, posiljatelj, naDogodek, s.dogodki.at(-1)?.st ?? 0);
    return true;
  }

  async odobri(nalogaId: string, zahtevaId: string, dovoli: boolean, posiljatelj: string, _dokaz?: Dokaz, zgostitev?: string): Promise<void> {
    const a = this.aktivne.get(nalogaId);
    if (!a || a.posiljatelj !== posiljatelj) throw new Error("Naloga ni bila najdena ali ne pripada tej napravi.");

    // naloga 38: naprava odobri samo vprasanje, ki ga je ta naloga poslala njej, in samo z zgostitvijo prikaza, ki ga je videla
    // (prej: katero koli cakajoce vprasanje in brez zgostitve je streznik vstavil pravo - odobritev brez ogleda)
    const vprasanjeId = [...a.poslano.keys()].find((k) => oznakaOdobritve(k) === zahtevaId) ?? "";
    const p = a.poslano.get(vprasanjeId);
    if (!p) throw new Error("Vprasanje ne pripada tej nalogi.");
    if (dovoli && (typeof zgostitev !== "string" || zgostitev !== p.zgostitev)) throw new Error("Zgostitev prikaza se ne ujema.");
    const stanje = stanjeVprasanjZaRoot(this.root);
    const vprasanje = stanje.vprasanja.find((x) => x.id === vprasanjeId && x.stanje === "caka");
    if (!vprasanje) throw new Error("Vprasanje ne caka vec.");
    // Q1: odobri se samo vprasanje, katerega orodje in predogled je naprava videla (prikaz je bil iz shrambe)
    if (dovoli && (p.orodje !== vprasanje.orodje || p.predogled !== vprasanje.predogled)) throw new Error("Prikaz se ne ujema z vprasanjem.");
    const konca = !dovoli && p.orodje !== "dodeli_pomocniku";
    // spremljanje utihne že pred odgovorom, da vmes ne pošlje nove prošnje za nalogo, ki se končuje
    if (konca) a.ustavljeno = true;
    try {
      await odgovoriNaVprasanje(this.root, vprasanjeId, dovoli ? "dovoli" : "zavrni", vprasanje.zgostitev, `naprava:${posiljatelj}`);
    } catch (e) {
      if (konca) a.ustavljeno = false;
      throw e;
    }
    // zavrnitev na telefonu konča nalogo, sicer Lina išče druge poti in sprašuje znova (zavrnjen pomočnik pomeni le, da dela sama)
    if (konca) await this.ustavi(nalogaId, undefined, "Zavrnili ste dovoljenje, zato sem nalogo ustavila.");
  }

  async ustavi(nalogaId: string, _dokaz?: Dokaz, sporocilo = "Naloga je ustavljena."): Promise<void> {
    if (jeKanalZaslona(nalogaId)) return ustaviKanal(this.root, nalogaId);
    if (jeKanalSvetovalca(nalogaId)) return ustaviSvetovalca(this.root, nalogaId);
    const a = this.aktivne.get(nalogaId);
    if (!a) return;
    a.ustavljeno = true;
    if (a.casovnik) clearInterval(a.casovnik);
    const o = orkestrator(this.root);
    const konec = await o.ustavi(a.orkestratorId, "preklic").catch(() => undefined);
    this.aktivne.delete(nalogaId);
    // brez konca telefon ustavljeno nalogo še naprej kaže kot tekočo; že napisan del odgovora gre zraven
    a.naDogodek({ vrsta: "izid", ok: false, besedilo: konec?.odgovor ? `${konec.odgovor}\n\n${sporocilo}` : sporocilo });
  }

  async nadaljuj(nalogaId: string, besedilo: string, posiljatelj: string, _dokaz?: Dokaz, vir?: VirNadaljevanja): Promise<void> {
    if (jeKanalZaslona(nalogaId)) return ukazSKanala(this.root, nalogaId, besedilo, posiljatelj, vir);
    if (jeKanalSvetovalca(nalogaId)) return vprasajSTelefona(this.root, nalogaId, besedilo, posiljatelj, vir);
    const a = this.aktivne.get(nalogaId);
    if (!a || a.posiljatelj !== posiljatelj) throw new Error("Naloga ni bila najdena.");
    // naloga 41: odgovor s telefona je lahko samodejni odgovor Line (SamodejniOdgovor) - ne velja kot lastnikovo sporocilo;
    // 20. 12. 2026: podpisan vir »glas«/»tipkano« (v2) je lastnikovo navodilo; samodejno, nejasno in stari telefon (v1) ostanejo podatek.
    // Podpis naprave je ze preveril AsistentStreznik, spletne seje (token) telefon nima.
    const o = orkestrator(this.root);
    await o.odgovorLastnika(a.orkestratorId, besedilo, true, jeLastnikovVir(vir));
  }
}
