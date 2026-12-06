/**
 * Linin vgrajeni samostojni izvajalec za orkestrator (lastnik 28. 11. 2026):
 * Lina je sposobna izvajati naloge in programirati povsem samostojno preko svojega večstopenjskega
 * orkestratorja z vgrajenimi orodji (raziskovanje kode, Gradle CLI gradnja, preizkusi, popravki)
 * ali predlagati pomočnika (dodeli_pomocniku), ne da bi bil Claude Code potreben ali nameščen.
 */
import type { Izvajalec, Naloga, Dogodek } from "./asistent.server.ts";
import type { Dokaz } from "./kanal-claude.ts";
import { orkestrator, jeOrkestratorVklopljen, type StanjeNaloge } from "./orkestrator.server.ts";
import { resolveDataDir } from "./store.server.ts";
import { zgostitevPrikaza } from "./kanal-claude.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";

export type MoznostiIzvajalcaOrkestrator = {
  root?: string;
  odmikPoizvedovanjaMs?: number;
};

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
};

export class IzvajalecOrkestrator implements Izvajalec {
  readonly ime = "lina-orkestrator";
  private readonly root: string;
  private readonly intervalMs: number;
  private readonly aktivne = new Map<string, AktivnaNalogaOrkestratorja>();

  constructor(moznosti: MoznostiIzvajalcaOrkestrator = {}) {
    this.root = resolveDataDir(moznosti.root);
    this.intervalMs = moznosti.odmikPoizvedovanjaMs ?? 350;
  }

  async razpolozljiv(): Promise<boolean> {
    return await jeOrkestratorVklopljen(this.root);
  }

  async zacni(naloga: Naloga, naDogodek: (d: Dogodek) => void, preklicana?: () => boolean): Promise<void> {
    if (preklicana?.()) throw new Error("Naloga je bila preklicana pred oddajo.");

    const o = orkestrator(this.root);
    // Lina 0.2.26: za naloge s telefona zadosca ENO potrdilo lastnika (na telefonu ALI racunalniku) za celo nalogo
    // Naloga s telefona dobi isti podpisani Projekt kot naloga z računalnika (ena kartica, ista listina in dokazi). Listina se
    // podpiše takoj: lastnik je nalogo sprožil z enim klikom na svoji napravi.
    const pr = await import("./projekt.server.ts");
    const zagon = await import("./hiter-zagon-orkestratorja.server.ts").then((m) => m.pripraviHitriZagon(this.root, naloga.besedilo)).catch(() => null);
    // delavec mora vedeti, katero mapo sodnik meri (enako kot pri zagonu iz pogovora)
    const cilj = zagon?.delovnaMapa ? `${naloga.besedilo}\n\n[Pripravljena delovna mapa: ${zagon.delovnaMapa}]` : naloga.besedilo;
    const projekt = await pr.odpriProjekt(this.root, cilj, { delovnaMapa: zagon?.delovnaMapa ?? null, potrdiTakoj: true });
    const { naloga: s } = await pr.pripniNalogo(this.root, projekt.id, (ciljNaloge, projektId) =>
      o.nova({ cilj: ciljNaloge, tip: "programiranje", enojnaPotrditev: true, projekt: projektId }),
    ).catch(async (e) => {
      // naloga se ni ustvarila (npr. polna vrsta): projekt ne sme ostati odprt brez delavca
      await pr.oznacNiNarejeno(this.root, projekt.id, "napaka").catch(() => undefined);
      throw e;
    });

    const zapis: AktivnaNalogaOrkestratorja = {
      orkestratorId: s.id,
      posiljatelj: naloga.posiljatelj,
      naDogodek,
      ustavljeno: false,
      poslano: new Map(),
    };
    this.aktivne.set(naloga.id, zapis);

    naDogodek({
      vrsta: "stanje",
      besedilo: "Lina je prevzela nalogo in vzpostavlja avtonomni cikel programiranja.",
    });

    let zadnjiStDogodka = 0;
    let zadnjaFaza = "";
    // naloga 87 (R2-10): vprasanje v odlozenem koraku (faza caka-potrditev brez cakanja) gre telefonu kot odobritev, iz shrambe
    const posljiOdlozeno = (vprasanjeId: string, klic: { ime: string; argumenti?: Record<string, unknown> }) => {
      if (zapis.poslano.has(vprasanjeId)) return;
      const shranjeno = stanjeVprasanjZaRoot(this.root).vprasanja.find((x) => x.id === vprasanjeId && x.stanje === "caka");
      if (!shranjeno) return;
      const orodje = shranjeno.orodje ?? klic.ime;
      const opis = orodje.startsWith("kernel_") ? `Ga izvedem? (${orodje})` : `Potrditev za izvedbo orodja ${orodje}`;
      const predogled = shranjeno.predogled ?? JSON.stringify(klic.argumenti ?? {}).slice(0, 1000);
      const zg = zgostitevPrikaza(orodje, predogled, opis);
      zapis.poslano.set(vprasanjeId, { zgostitev: zg, orodje, predogled });
      naDogodek({ vrsta: "odobritev", zahtevaId: vprasanjeId, orodje, opis, predogled, zgostitev: zg });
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
      const stanje: StanjeNaloge | null = await o.preberi(s.id).catch(() => null);
      if (!stanje) return;

      // Posreduj nove dogodke orkestratorja kot pregledna vmesna stanja (brez nizkonivojskega suma Klic modela / kernel_preberi)
      for (const d of stanje.dogodki) {
        if (d.st > zadnjiStDogodka) {
          zadnjiStDogodka = d.st;
          const jeSum = d.vrsta === "korak-zacet" && /^(?:Klic modela \d+|kernel_preberi|porocaj_vmesno|Naloga sprejeta\.)$/.test(d.besedilo.trim());
          const jePraznoPorocilo = d.vrsta === "izid-orodja" && d.orodje === "porocaj_vmesno";
          if (!jeSum && !jePraznoPorocilo && (d.vrsta === "nacrt" || d.vrsta === "vmesno" || d.vrsta === "napaka" || (d.vrsta === "korak-zacet" && d.besedilo.includes("potrdil")))) {
            naDogodek({ vrsta: "stanje", besedilo: d.besedilo });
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
        const opis = stanje.cakanje.vprasanje ?? (stanje.faza === "caka-pomocnika"
          ? `Lina predlaga pomočnika ${stanje.cakanje.pomocnik ?? "agent"} za obsežnejše delo.`
          // naloga 40: dejanje Lina-Kernel lastnik potrdi kot vprasanje »Ga izvedem?« (en da = en klic)
          : orodje.startsWith("kernel_") ? `Ga izvedem? (${orodje})` : `Potrditev za izvedbo orodja ${orodje}`);
        const predogled = shranjeno?.predogled ?? JSON.stringify(k?.argumenti ?? (stanje.cakanje.pomocnik ? { pomocnik: stanje.cakanje.pomocnik } : {})).slice(0, 1000);
        const zg = zgostitevPrikaza(orodje, predogled, opis);
        zapis.poslano.set(stanje.cakanje.vprasanjeId, { zgostitev: zg, orodje, predogled });
        naDogodek({
          vrsta: "odobritev",
          zahtevaId: stanje.cakanje.vprasanjeId,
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
          naDogodek({ vrsta: "stanje", besedilo: "Potrditev sprejeta — naloga teče samodejno do zaključka." });
        }
        if (stanje.faza === "caka-lastnika" && stanje.cakanje?.vprasanje) {
          naDogodek({ vrsta: "stanje", besedilo: stanje.cakanje.vprasanje, tip: "vprasanje" });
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
        naDogodek({ vrsta: "izid", ok, besedilo });
        this.aktivne.delete(naloga.id);
      }
    };

    zapis.casovnik = setInterval(() => { void opazuj().catch(() => undefined); }, this.intervalMs);
    zapis.casovnik.unref?.();

    // Zaženi orkestratorsko zanko v ozadju
    void o.teci(s.id).catch((err) => {
      if (zapis.casovnik) clearInterval(zapis.casovnik);
      naDogodek({ vrsta: "izid", ok: false, besedilo: `Napaka orkestratorja: ${(err as Error).message}` });
      this.aktivne.delete(naloga.id);
    });
  }

  async odobri(nalogaId: string, zahtevaId: string, dovoli: boolean, posiljatelj: string, _dokaz?: Dokaz, zgostitev?: string): Promise<void> {
    const a = this.aktivne.get(nalogaId);
    if (!a || a.posiljatelj !== posiljatelj) throw new Error("Naloga ni bila najdena ali ne pripada tej napravi.");

    // naloga 38: naprava odobri samo vprasanje, ki ga je ta naloga poslala njej, in samo z zgostitvijo prikaza, ki ga je videla
    // (prej: katero koli cakajoce vprasanje in brez zgostitve je streznik vstavil pravo - odobritev brez ogleda)
    const p = a.poslano.get(zahtevaId);
    if (!p) throw new Error("Vprasanje ne pripada tej nalogi.");
    if (dovoli && (typeof zgostitev !== "string" || zgostitev !== p.zgostitev)) throw new Error("Zgostitev prikaza se ne ujema.");
    const stanje = stanjeVprasanjZaRoot(this.root);
    const vprasanje = stanje.vprasanja.find((x) => x.id === zahtevaId && x.stanje === "caka");
    if (!vprasanje) throw new Error("Vprasanje ne caka vec.");
    // Q1: odobri se samo vprasanje, katerega orodje in predogled je naprava videla (prikaz je bil iz shrambe)
    if (dovoli && (p.orodje !== vprasanje.orodje || p.predogled !== vprasanje.predogled)) throw new Error("Prikaz se ne ujema z vprasanjem.");
    await odgovoriNaVprasanje(this.root, zahtevaId, dovoli ? "dovoli" : "zavrni", vprasanje.zgostitev, `naprava:${posiljatelj}`);
  }

  async ustavi(nalogaId: string, _dokaz?: Dokaz): Promise<void> {
    const a = this.aktivne.get(nalogaId);
    if (!a) return;
    a.ustavljeno = true;
    if (a.casovnik) clearInterval(a.casovnik);
    const o = orkestrator(this.root);
    await o.ustavi(a.orkestratorId, "preklic").catch(() => undefined);
    this.aktivne.delete(nalogaId);
  }

  async nadaljuj(nalogaId: string, besedilo: string, posiljatelj: string, _dokaz?: Dokaz): Promise<void> {
    const a = this.aktivne.get(nalogaId);
    if (!a || a.posiljatelj !== posiljatelj) throw new Error("Naloga ni bila najdena.");
    // naloga 41: odgovor s telefona je lahko samodejni odgovor Line (SamodejniOdgovor) - ne velja kot lastnikovo sporocilo;
    // podpis naprave je ze preveril AsistentStreznik, spletne seje (token) telefon nima
    const o = orkestrator(this.root);
    await o.odgovorLastnika(a.orkestratorId, besedilo, true);
  }
}
