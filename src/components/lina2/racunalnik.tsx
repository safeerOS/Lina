import { intervalVidno } from "@/components/vidno-interval.ts";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { razlogiZBesedo, t, vrsticaBrezKopije, vrsticaPregleda, type Beseda } from "@/lib/lina/besedila.ts";
import { PodobneIzbira } from "@/components/podobne-izbira.tsx";
import {
  nacrtClaudeNalogeFn,
  nastaviPregledProjektaFn,
  nastaviSpominNalogFn,
  odgovorVprasanjaAgentaFn,
  stanjeVprasanjAgentovFn,
  stanjeAgentPomociFn,
  stanjeClaudeNalogFn,
  stanjeGradenjFn,
  stanjeN8nFn,
  stanjeOrkestratorjaFn,
  stanjeRutinFn,
  stanjeSlackFn,
  poveziSlackFn,
  pozabiSlackFn,
  ukazClaudeNalogFn,
  ukazGradenjFn,
  ukazN8nFn,
  ukazOrkestratorjaFn,
  ukazRutinFn,
} from "@/lib/lina/functions.ts";
import { t2, type Beseda2 } from "./besedila.ts";
import { idElementaVprasanja, izidOdgovora, pokaziKartico, zeOdgovorjeno } from "./obvestila-vprasanj.ts";
import { PredogledDejanja, useCelaPotrditev, VrataDovoli } from "./potrditev.tsx";
import type { JavnaNaloga, JavnaZdruzitev, JavnoStanjeNalog, StanjeAgenta } from "@/lib/lina/claude-naloge.server.ts";
import { OPIS_AGENTOV, OZNAKA_NACRTA, type AgentId, type RazlogNaloge, type StanjeNaloge } from "@/lib/lina/claude-naloge.ts";
import type { StanjeOrkestratorja } from "@/lib/lina/orkestrator.server.ts";
import type { Rutina, StanjeRutin } from "@/lib/lina/rutine.server.ts";
import { nejasenUrnik, razcleniUrnikRutine, vprasanjeRutine } from "@/lib/lina/openbot/routine-planner.ts";
import { cakaLastnika, stanjeIzFazeOrkestratorja } from "@/lib/lina/openbot/task-groups.ts";
import type { PovzetekTock, RazlogTocke } from "@/lib/lina/tocke-naloge.ts";
import type { JavnoVprasanje, StanjeVprasanj } from "@/lib/lina/vprasanja-agentov.server.ts";
import { jeLininaNaloga, mapaUkaza, stavekDejanja, ukazIzPredogleda } from "@/lib/lina/stavek-dejanja.ts";
import type { FazaVodje, OpisNapake, RazlogVodje, VlogaNaloge, VodjaNaloge } from "@/lib/lina/claude-naloge-vodja.ts";
import type { JavnaGradnja, JavnoStanjeGradenj } from "@/lib/lina/gradnje-github.server.ts";
import type { RazlogGradnje, StanjeGradnje, Tok } from "@/lib/lina/gradnje-github.ts";
import type { JavnoStanjeN8n } from "@/lib/lina/n8n.server.ts";
import { opisRazlogaN8n, type RazlogN8n } from "@/lib/lina/n8n.ts";
import { jezikVmesnika } from "@/lib/lina/besedila.ts";
import { Ikona } from "./domov.tsx";
import { OrkestratorKartica } from "./orkestrator-kartica.tsx";
import { LinaMcpStikalo } from "./lina-mcp-stikalo.tsx";
import { SejeSeznam } from "./seje.tsx";
import { sejeIzStanja, type VrsticaSeje } from "@/lib/lina/seje.ts";
import { MojiRacunalnikiKartica } from "./moji-racunalniki.tsx";
import { StanjeNapaka } from "./ui-lina.tsx";
import { datumInUra, uraGlave, vstavi } from "@/lib/lina/ui-videz.ts";
import { vrsticaTekaZeda } from "@/lib/lina/zed-vrstica.ts";
import { VnosGeslaLastnika } from "@/components/lina-geslo-nastavi.tsx";

/**
 * Zavihek Racunalnik (lastnik 23. 11. 2026): naloge za Claude Code. Lastnik vidi mapo in CELO besedilo naloge, preden jo potrdi;
 * porocilo agenta je samo besedilo (<pre>), nikoli HTML ali navodilo.
 */
const STANJE: Record<StanjeNaloge, Beseda> = {
  caka: "rcCaka",
  zaganja: "rcZaganja",
  tece: "rcTece",
  koncano: "rcKoncano",
  nepopolno: "rcNepopolno",
  odklonjeno: "rcOdklonjeno",
  poteklo: "rcPoteklo",
  napaka: "rcNapaka",
  dodeljeno: "agDodeljeno",
  zamujeno: "agZamujeno",
  preklicano: "agPreklicano",
};

function opisRazloga(r: RazlogNaloge): string {
  switch (r) {
    case "mapa-prepovedana":
      return t("agRPrepovedana");
    case "mapa-povezava":
      return t("agRPovezava");
    case "peskovnik":
      return t("agRPeskovnik");
    case "mapa-zasedena":
      return t("agRMapaZasedena");
    case "besedilo-nevidni":
      return t("rcRNevidni");
    case "agent":
    case "agent-ni-pripravljen":
      return t("agRNiPripravljen");
    case "ni-agenta":
      return t("agRNiAgenta");
    case "agent-izklopljen":
      return t("agRIzklopljen");
    case "agent-brez-poziva":
      return t("agKimiBrezPoziva");
    case "pogoj":
      return t("agRPogoj");
    case "mapa":
    case "mapa-zunaj":
    case "mapa-skrita":
    case "mapa-podatki":
    case "mapa-ni":
      return t("rcRMapa");
    case "besedilo":
      return t("rcRBesedilo");
    case "polno-cakajoce":
    case "polno-hkratne":
      return t("rcRPolno");
    case "zgostitev":
      return t("rcRZgostitev");
    case "poteklo":
      return t("rcRPoteklo");
    case "geslo":
      return t("rcBrezGesla");
    case "ni-na-voljo":
      return t("rcNiNaVoljo");
    case "ni-terminala":
      return t("rcNiTerminala");
    case "ni-claude":
      return t("rcNiClaude");
    case "opozorilo":
      return t("rcROpozorilo");
    case "kopija":
      return t("vdRKopija");
    case "izvirnik":
      return t("vdRIzvirnik");
    case "zaposleno":
      return t("vdRZaposleno");
    case "ni-zdruzitve":
      return t("vdRNiZdruzitve");
    case "ozadje-konec":
      return t("rcROzadjeKonec");
    case "agent-ustavljen":
      return t("rcRAgentUstavljen");
    case "caka-odcep":
      return t("agRCakaOdcep");
    case "prostor":
      return t("agRProstor");
    case "ni-lina-kopija":
      return t("agRNiLinaKopija");
    default:
      return `${t("rcRSplosno")} (${r})`;
  }
}

// Z8: brez outline-none; viden fokus ostane globalni obroc iz styles.css
const POLJE = "rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-2 text-sm focus:border-[var(--color-ink)]";

export const PREDPONA_AGENTA = "agent:";
type ZavihekDelavnice = "miza" | "rutine" | "agenti" | "nastavitve";

/** Naloge zunanjih agentov (Claude Code, Codex …) kot seje za skupni seznam; njihovi ukazi so na zavihku Agenti. */
export function sejeAgentovIz(stanje: JavnoStanjeNalog | null): VrsticaSeje[] {
  return (stanje?.naloge ?? []).map((n) => ({
    id: `${PREDPONA_AGENTA}${n.id}`,
    naslov: `${n.agent}: ${n.besedilo.split("\n")[0]!.slice(0, 120)}`,
    // zamujena naloga čaka lastnikovo ponovno potrditev; dodeljena šteje med čakajoče kot v števcu delavnice
    stanje: n.stanje === "caka" || n.stanje === "dodeljeno" || n.stanje === "zamujeno" ? "caka" : n.stanje === "tece" || n.stanje === "zaganja" ? "dela" : n.stanje === "koncano" ? "narejeno" : "ustavljeno",
    cas: n.koncano ?? n.potrjeno ?? n.ustvarjeno,
    odlocitev: null,
  }));
}

/** Seje zunanjih agentov za seznam na strani Pogovor (bere samo, ko je pogled Naloge odprt). */
export function useSejeAgentov(dejavno: boolean): VrsticaSeje[] {
  const [st, setSt] = useState<JavnoStanjeNalog | null>(null);
  useEffect(() => {
    if (!dejavno) return;
    const osvezi = () => void stanjeClaudeNalogFn().then(setSt).catch(() => undefined);
    osvezi();
    return intervalVidno(osvezi, 15_000); // skrit zavihek ne poizveduje (Grok D I1)
  }, [dejavno]);
  return sejeAgentovIz(st);
}

/**
 * `vNalogah`: plošča je del pogleda Naloge na strani Pogovor; seznam sej in potek seje sta tam, zato tu ostanejo rutine,
 * agenti in nastavitve (brez zavihka Delovna miza in brez števcev, ki jih že kaže seznam sej).
 */
export function RacunalnikPanel({ vNalogah = false, zacetni }: { vNalogah?: boolean; zacetni?: "rutine" | "agenti" | "nastavitve" } = {}) {
  const [zavihek, setZavihek] = useState<ZavihekDelavnice>(zacetni ?? (vNalogah ? "rutine" : "miza"));
  // delovna miza je seznam sej (vsaka naloga ena seja) in potek izbrane seje
  const [izbranaSeja, setIzbranaSeja] = useState<string | null>(null);
  const [stanje, setStanje] = useState<JavnoStanjeNalog | null>(null);
  const [orkStanje, setOrkStanje] = useState<StanjeOrkestratorja | null>(null);
  const [rutineStanje, setRutineStanje] = useState<StanjeRutin | null>(null);
  const [skatlaCilj, setSkatlaCilj] = useState("");
  const [samoPovej, setSamoPovej] = useState(false);
  const [skatlaZaposlena, setSkatlaZaposlena] = useState(false);
  const [skatlaNapaka, setSkatlaNapaka] = useState("");
  const [rutZaposlen, setRutZaposlen] = useState(false);
  const [rutNapaka, setRutNapaka] = useState("");
  const [mapa, setMapa] = useState("");
  const [besedilo, setBesedilo] = useState("");
  const [najprejNacrt, setNajprejNacrt] = useState(false);
  const [mape, setMape] = useState("");
  const [napaka, setNapaka] = useState("");
  const [zaposlen, setZaposlen] = useState(false);

  const osvezi = useCallback(() => {
    void stanjeClaudeNalogFn()
      .then((s) => {
        setStanje(s);
        setMape(s.mape.join("\n"));
      })
      .catch(() => setNapaka(t("rcRSplosno")));
    void stanjeOrkestratorjaFn().then(setOrkStanje).catch(() => undefined);
    void stanjeRutinFn().then(setRutineStanje).catch(() => undefined);
  }, []);
  useEffect(osvezi, [osvezi]);

  const dejavnaKl = !!stanje?.naloge.some((n) => ["dodeljeno", "zaganja", "tece"].includes(n.stanje) || (n.vodja && !KONCNE.includes(n.vodja.faza)));
  const dejavnaOrk = !!orkStanje?.naloge.some((n) => !["koncano", "ustavljeno", "napaka"].includes(n.faza) && !n.nepreverjeno);
  useEffect(() => {
    const ms = dejavnaOrk ? 2000 : dejavnaKl ? 15_000 : 30_000;
    return intervalVidno(() => {
      void stanjeOrkestratorjaFn().then(setOrkStanje).catch(() => undefined);
      void stanjeRutinFn().then(setRutineStanje).catch(() => undefined);
      if (dejavnaKl) {
        void stanjeClaudeNalogFn().then((s) => setStanje(s)).catch(() => undefined);
      }
    }, ms);
  }, [dejavnaOrk, dejavnaKl]);

  async function ukaz(u: Record<string, unknown>): Promise<boolean> {
    setNapaka("");
    setZaposlen(true);
    try {
      const r = await ukazClaudeNalogFn({ data: { ukaz: u } });
      if (!r.ok) {
        setNapaka(opisRazloga(r.razlog));
        osvezi();
        return false;
      }
      setStanje(r.stanje);
      return true;
    } catch {
      setNapaka(t("rcRSplosno"));
      return false;
    } finally {
      setZaposlen(false);
    }
  }

  async function ukazRutinUi(u: Record<string, unknown>): Promise<boolean> {
    setRutNapaka("");
    setRutZaposlen(true);
    try {
      const r = await ukazRutinFn({ data: { ukaz: u } });
      if (!r.ok) {
        setRutNapaka(r.razlog === "geslo" ? t("rcBrezGesla") : t("orkNapaka"));
        return false;
      }
      setRutineStanje(r.stanje);
      if (u.vrsta === "zazeni-zdaj" || u.vrsta === "zazeni") {
        void stanjeOrkestratorjaFn().then(setOrkStanje).catch(() => undefined);
      }
      return true;
    } catch {
      setRutNapaka(t("orkNapaka"));
      return false;
    } finally {
      setRutZaposlen(false);
    }
  }

  const razclenjenUrnik = razcleniUrnikRutine(skatlaCilj);
  const nejasno = nejasenUrnik(skatlaCilj);
  const jezik = jezikVmesnika() === "en" ? "en" : "sl";

  async function zazeniSkatlo(kotRutino: boolean) {
    const cisto = skatlaCilj.trim();
    if (!cisto) return;
    setSkatlaNapaka("");
    setSkatlaZaposlena(true);
    try {
      if (kotRutino && razclenjenUrnik) {
        const ok = await ukazRutinUi({ vrsta: "nova", navodilo: cisto, urnik: razclenjenUrnik, samoPovej });
        if (ok) {
          setSkatlaCilj("");
          setSamoPovej(false);
          setZavihek("rutine");
        } else {
          setSkatlaNapaka(t("orkNapaka"));
        }
        return;
      }
      const r = await ukazOrkestratorjaFn({ data: { ukaz: { vrsta: "nova", cilj: cisto } } });
      if (r.ok) {
        setOrkStanje(r.stanje);
        setSkatlaCilj("");
        if (!vNalogah) setZavihek("miza");
      } else {
        setSkatlaNapaka(r.razlog === "izklopljeno" ? t("orkIzklopljeno") : r.razlog === "geslo" ? t("vaGeslo") : t("orkNapaka"));
      }
    } catch {
      setSkatlaNapaka(t("orkNapaka"));
    } finally {
      setSkatlaZaposlena(false);
    }
  }

  const niNaVoljo = stanje && !stanje.naVoljo && stanje.razlogNiNaVoljo ? opisRazloga(stanje.razlogNiNaVoljo) : "";
  const pripravljeni = stanje?.agenti.filter((a) => a.stanje === "pripravljen") ?? [];
  // listina, ki čaka potrditev, ali zastal projekt brez naloge šteje med »Čaka tebe« (isti pogoj kot samostojna kartica projekta)
  const cakajoProjekti = orkStanje?.projekti?.filter((p) => p.faza === "cakam-listino" || (p.zastal && !orkStanje.naloge.some((n) => n.id === p.naloga))).length ?? 0;
  const cakajoOrk = (orkStanje?.naloge.filter((n) => cakaLastnika(stanjeIzFazeOrkestratorja(n.faza, n.nepreverjeno)) || n.odlozene.length > 0).length ?? 0) + cakajoProjekti;
  const cakajoKl = stanje?.naloge.filter((n) => n.stanje === "caka" || n.stanje === "dodeljeno").length ?? 0;
  const tecejoOrk = orkStanje?.naloge.filter((n) => !["koncano", "ustavljeno", "napaka"].includes(n.faza) && !n.nepreverjeno).length ?? 0;
  const tecejoKl = stanje?.naloge.filter((n) => n.stanje === "tece" || n.stanje === "zaganja").length ?? 0;
  const aktivneRutine = rutineStanje?.rutine.filter((r) => r.vklopljena).length ?? 0;

  const sejeOrk = sejeIzStanja(orkStanje, (orodje, predogled) => stavekDejanja(orodje, predogled, jezik));
  // naloge agentov (Claude Code, Codex …) so v istem seznamu; klik odpre zavihek Agenti, kjer so njihovi ukazi
  const sejeAgentov = sejeAgentovIz(stanje);
  const seja = izbranaSeja && sejeOrk.some((s) => s.id === izbranaSeja) ? izbranaSeja : sejeOrk[0]?.id ?? null;
  return (
    <section className={`${vNalogah ? "" : "mt-5 "}flex flex-col gap-5`}>
      {/* Vrh delovne mize po vzoru OpenBot / OpenDuet: pregled stanja + 4 zavihki */}
      <div className="lina-kartica flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm text-[var(--color-moss)]">{t2("delPodnaslov")}</p>
          <div role="tablist" className="flex flex-wrap gap-1.5">
            {([
              ...(vNalogah ? [] : [["miza", t2("delZavihekMiza"), cakajoOrk + tecejoOrk] as const]),
              ["rutine", t2("delZavihekRutine"), aktivneRutine],
              ["agenti", t2("delZavihekAgenti"), cakajoKl + tecejoKl],
              ["nastavitve", t2("delZavihekNastavitve"), 0],
            ] as const).map(([id, napis, stevilo]) => {
              const aktiven = zavihek === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={aktiven}
                  onClick={() => setZavihek(id)}
                  className={aktiven ? "rounded-full bg-[var(--color-ink-fill)] px-3.5 py-1.5 text-sm font-medium text-[var(--lina2-na-polnilu)]" : "lina-gumb-majhen"}
                >
                  {napis}{stevilo > 0 ? ` (${stevilo})` : ""}
                </button>
              );
            })}
          </div>
        </div>

        <div className={`${vNalogah ? "hidden" : "grid"} grid-cols-2 gap-2 text-xs sm:grid-cols-4`}>
          <button type="button" onClick={() => setZavihek(cakajoOrk === 0 && cakajoKl > 0 ? "agenti" : "miza")}
            className="rounded-lg border border-[var(--color-rule)] px-3 py-2 text-left hover:border-[var(--color-ink)]">
            <div className="text-[var(--color-moss)]">{t2("delKpiCakaTebe")}</div>
            <div className="text-base font-semibold text-[var(--color-ink)]">{cakajoOrk + cakajoKl}</div>
          </button>
          <button type="button" onClick={() => setZavihek("miza")}
            className="rounded-lg border border-[var(--color-rule)] px-3 py-2 text-left hover:border-[var(--color-ink)]">
            <div className="text-[var(--color-moss)]">{t2("delKpiVTeku")}</div>
            <div className="text-base font-semibold text-[var(--color-ink)]">{tecejoOrk + tecejoKl}</div>
          </button>
          <button type="button" onClick={() => setZavihek("rutine")}
            className="rounded-lg border border-[var(--color-rule)] px-3 py-2 text-left hover:border-[var(--color-ink)]">
            <div className="text-[var(--color-moss)]">{t2("delKpiRutine")}</div>
            <div className="text-base font-semibold text-[var(--color-ink)]">{aktivneRutine}</div>
          </button>
          <button type="button" onClick={() => setZavihek("agenti")}
            className="rounded-lg border border-[var(--color-rule)] px-3 py-2 text-left hover:border-[var(--color-ink)]">
            <div className="text-[var(--color-moss)]">{t2("delKpiAgenti")}</div>
            <div className="text-base font-semibold text-[var(--color-ink)]">{pripravljeni.length} / {stanje?.agenti.length ?? 0}</div>
          </button>
        </div>

        {stanje && !stanje.geslo ? (
          <div className="flex flex-col gap-2 rounded-xl border border-[var(--color-rule)] p-3">
            <p className="text-sm text-[var(--color-signal)]">{t("rcBrezGesla")}</p>
            <VnosGeslaLastnika onNastavljeno={osvezi} />
          </div>
        ) : null}

        {(zavihek === "miza" || zavihek === "rutine") && (
          <form
            className="flex flex-col gap-2 rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)]/70 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void zazeniSkatlo(!!razclenjenUrnik);
            }}
          >
            <label htmlFor="lina-skatla" className="text-sm font-medium text-[var(--color-ink)]">{t2("delSkatlaNaslov")}</label>
            <textarea
              id="lina-skatla"
              rows={2}
              maxLength={4000}
              value={skatlaCilj}
              onChange={(e) => setSkatlaCilj(e.target.value)}
              placeholder={t2("delSkatlaNamig")}
              className={POLJE}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--color-moss)]">
                <span>
                  {razclenjenUrnik
                    ? `${t2("delSkatlaKotRutina")}${jezik === "en" ? razclenjenUrnik.opisEn : razclenjenUrnik.opisSl}`
                    : nejasno ? vprasanjeRutine(skatlaCilj)[jezik] : t2("delSkatlaKotNaloga")}
                </span>
                {razclenjenUrnik ? (
                  <label className="flex cursor-pointer items-center gap-1.5 text-[var(--color-ink)]">
                    <input type="checkbox" checked={samoPovej} onChange={(e) => setSamoPovej(e.target.checked)} />
                    <span>{t2("delSkatlaSamoPovej")}</span>
                  </label>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {/* en sam zagon je vedno na voljo, tudi ko urnika ne razumem (stavek je lahko samo videti kot rutina) */}
                {razclenjenUrnik || nejasno ? (
                  <button type="button" disabled={skatlaZaposlena || !skatlaCilj.trim()} className="lina-gumb-majhen"
                    onClick={() => void zazeniSkatlo(false)}>
                    {t2("delSkatlaZazeni")}
                  </button>
                ) : null}
                <button type="submit" disabled={skatlaZaposlena || nejasno || !skatlaCilj.trim()}
                  className="rounded-full bg-[var(--color-ink-fill)] px-4 py-1.5 text-sm text-[var(--lina2-na-polnilu)] disabled:opacity-50">
                  {skatlaZaposlena ? t2("delSkatlaZaganja") : razclenjenUrnik || nejasno ? t2("delSkatlaDodajRutino") : t2("delSkatlaZazeni")}
                </button>
              </div>
            </div>
            {skatlaNapaka ? <p role="alert" className="text-xs text-[var(--color-signal)]">{skatlaNapaka}</p> : null}
          </form>
        )}
      </div>

      {zavihek === "miza" ? (
        <div className="flex min-w-0 flex-col items-start gap-5 lg:flex-row">
          <SejeSeznam
            seje={[...sejeOrk, ...sejeAgentov].sort((a, b) => Number(b.stanje === "caka") - Number(a.stanje === "caka"))}
            izbrana={seja}
            onIzberi={(id) => (id?.startsWith(PREDPONA_AGENTA) ? setZavihek("agenti") : setIzbranaSeja(id))}
            onStanje={setOrkStanje}
          />
          <div className="flex w-full min-w-0 flex-1 flex-col gap-5">
            {seja ? (
              <OrkestratorKartica samo={seja} sStikali zunanjeStanje={orkStanje} onStanje={setOrkStanje} />
            ) : (
              <OrkestratorKartica brezObrazca zunanjeStanje={orkStanje} onStanje={setOrkStanje} praznoBesedilo={t2("delCakaTebePrazno")} />
            )}
            <VprasanjaAgentaKartica />
            <HitraAnalizaKodeKartica
              onZazeni={async (cilj) => {
                const r = await ukazOrkestratorjaFn({ data: { ukaz: { vrsta: "nova", cilj } } });
                if (r.ok) setOrkStanje(r.stanje);
                else throw new Error(r.razlog ?? "napaka");
              }}
            />
          </div>
        </div>
      ) : null}

      {zavihek === "rutine" ? (
        <RutineKartica stanje={rutineStanje} zaposlen={rutZaposlen} napaka={rutNapaka} onUkaz={ukazRutinUi} />
      ) : null}
      {/* Z11: v pogledu Naloge je »Zunanja koda« v zavihku Orodja */}
      {zavihek === "rutine" && vNalogah ? (
        <>
          <OrkestratorKartica samoZunanjaKoda zunanjeStanje={orkStanje} onStanje={setOrkStanje} />
          <HitraAnalizaKodeKartica
            onZazeni={async (cilj) => {
              const r = await ukazOrkestratorjaFn({ data: { ukaz: { vrsta: "nova", cilj } } });
              if (r.ok) setOrkStanje(r.stanje);
              else throw new Error(r.razlog ?? "napaka");
            }}
          />
        </>
      ) : null}

      {zavihek === "agenti" ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="flex min-w-0 flex-col gap-5">
            <div className="lina-kartica flex flex-col gap-3">
              <h3><Ikona ime="racunalnik" /> {t("rcNaslov")}</h3>
              <p className="text-sm text-[var(--color-moss)]">{t("rcNamig")}</p>
              {pripravljeni.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {pripravljeni.map((a) => (
                    <span key={a.id} className="rounded-full border border-[var(--color-rule)] px-2.5 py-0.5 text-xs text-[var(--color-ink)]">
                      {a.ime}
                    </span>
                  ))}
                </div>
              ) : null}
              {niNaVoljo ? <p className="text-sm text-[var(--color-signal)]">{niNaVoljo}</p> : null}
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const b = najprejNacrt && !besedilo.trimStart().startsWith(OZNAKA_NACRTA) ? `${OZNAKA_NACRTA} ${besedilo.trimStart()}` : besedilo;
                  void ukaz({ ukaz: "pripravi", mapa, besedilo: b }).then((ok) => {
                    if (ok) setBesedilo("");
                  });
                }}
              >
                <label className="grid gap-1 text-sm">
                  {t("rcMapa")}
                  <input value={mapa} onChange={(e) => setMapa(e.target.value)} maxLength={512} spellCheck={false} autoComplete="off" className={POLJE} />
                </label>
                <label className="grid gap-1 text-sm">
                  {t("rcBesedilo")}
                  <textarea value={besedilo} onChange={(e) => setBesedilo(e.target.value)} maxLength={8000} rows={5} className={POLJE} />
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4" checked={najprejNacrt} onChange={(e) => setNajprejNacrt(e.target.checked)} />
                  {t("rcNajprejNacrt")}
                </label>
                {napaka ? <p role="alert" className="text-sm text-[var(--color-signal)]">{napaka}</p> : null}
                <button type="submit" disabled={zaposlen || !mapa.trim() || !besedilo.trim()} className="self-start rounded-full bg-[var(--color-ink-fill)] px-5 py-2 text-sm text-[var(--lina2-na-polnilu)] disabled:opacity-50">
                  {t("rcPripravi")}
                </button>
              </form>
            </div>
            <form
              className="lina-kartica flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void ukaz({ ukaz: "mape", mape: mape.split("\n").map((m) => m.trim()).filter(Boolean) });
              }}
            >
              <label className="grid gap-1 text-sm">
                {t("rcMape")}
                <textarea value={mape} onChange={(e) => setMape(e.target.value)} rows={3} spellCheck={false} className={POLJE} />
              </label>
              <button type="submit" disabled={zaposlen} className="lina-gumb-majhen self-start">{t("rcShraniMape")}</button>
            </form>
            {stanje ? <AgentiKartica stanje={stanje} zaposlen={zaposlen} onUkaz={ukaz} /> : null}
            {stanje ? <VodjaKartica stanje={stanje} zaposlen={zaposlen} onUkaz={ukaz} /> : null}
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            <VprasanjaAgentaKartica />
            <div className="lina-kartica min-w-0">
              <h3><Ikona ime="racunalnik" /> {t("rcSeznamNaslov")}</h3>
              {!stanje || stanje.naloge.length === 0 ? (
                <p className="mt-4 text-sm text-[var(--color-moss)]">{t("rcPrazno")}</p>
              ) : (
                <ul className="mt-2 divide-y divide-[var(--color-rule)]">
                  {stanje.naloge.map((n) => (
                    <NalogaVrstica key={n.id} n={n} zaposlen={zaposlen} onUkaz={ukaz} />
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {zavihek === "nastavitve" ? (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-5">
            <AgentPomocStikala />
            <MojiRacunalnikiKartica />
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            <N8nKartica />
            <GradnjeKartica />
          </div>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Naloga 23: vprasanja Claude Code (Dovoli/Zavrni) in dnevnik dela. Med delom ali cakanjem se osvezuje vsake 3 s (agent stoji, dokler
 * lastnik ne odgovori), sicer vsakih 30 s. Predogled je samo besedilo (React ga ubeze).
 */
/** `fokus` (C5): zahteva »Odpri«, naj kartica z vprasanjem dobi fokus, ko je prebrana; `onFokus` jo porabi. `fokusId`: skok z obvestila na TO vrstico. */
export function VprasanjaAgentaKartica({ fokus = 0, fokusId = "", onFokus }: { fokus?: number; fokusId?: string; onFokus?: () => void } = {}) {
  const koren = useRef<HTMLDivElement>(null);
  const [st, setSt] = useState<StanjeVprasanj | null>(null);
  const [napaka, setNapaka] = useState("");
  const [izid, setIzid] = useState("");
  const [zaposlen, setZaposlen] = useState(false);
  /** zahteva za skok, za katero je stanje ze sveze prebrano */
  const [prebranoZa, setPrebranoZa] = useState(0);
  // pocasnejsi starejsi odgovor ne prepise novejsega stanja (vrstica bi za hip izginila, z njo fokus in dokaz branja)
  const branj = useRef({ zadnje: 0, sprejeto: 0 });
  const sprejmi = useCallback((n: StanjeVprasanj, stevilka: number) => {
    if (stevilka < branj.current.sprejeto) return;
    branj.current.sprejeto = stevilka;
    setSt(n);
  }, []);
  const osvezi = useCallback(() => {
    const stevilka = ++branj.current.zadnje;
    return stanjeVprasanjAgentovFn().then((n) => (sprejmi(n, stevilka), n)).catch(() => null);
  }, [sprejmi]);
  useEffect(() => void osvezi(), [osvezi]);
  // skok z obvestila: vprasanje je lahko novejse od zadnjega branja (do 30 s)
  useEffect(() => {
    if (fokus && fokusId) void osvezi().then(() => setPrebranoZa(fokus));
  }, [fokus, fokusId, osvezi]);
  useEffect(() => {
    if (!izid) return;
    const cas = setTimeout(() => setIzid(""), 6000);
    return () => clearTimeout(cas);
  }, [izid]);
  const dejavno = !!st && (st.teki.some((x) => x.stanje === "tece") || st.vprasanja.some((v) => v.stanje === "caka"));
  useEffect(() => {
    return intervalVidno(() => void osvezi(), dejavno ? 3000 : 30_000);
  }, [dejavno, osvezi]);

  async function odgovori(v: JavnoVprasanje, odlocitev: "dovoli" | "zavrni") {
    setNapaka("");
    setIzid("");
    setZaposlen(true);
    const zapis = (n: StanjeVprasanj | null) => n?.vprasanja.find((x) => x.id === v.id);
    try {
      const r = await odgovorVprasanjaAgentaFn({ data: { id: v.id, odlocitev, zgostitev: v.zgostitev } });
      if (r.ok) {
        sprejmi(r.stanje, ++branj.current.zadnje);
        const kaj = izidOdgovora(zapis(r.stanje));
        setIzid(kaj ? t(kaj) : "");
      } else {
        const q = zapis(await osvezi());
        const drugje = r.razlog === "ni-vprasanja" ? zeOdgovorjeno(q) : null;
        setNapaka(r.razlog === "geslo" ? t("vaGeslo") : r.razlog === "odrezano" ? t("vaOdrezano")
          : drugje ? vstavi(t(drugje), { izid: t(q?.stanje === "dovoljeno" ? "vaIzidDovoljeno" : "vaIzidZavrnjeno") }) : t("vaZastarelo"));
      }
    } catch {
      setNapaka(t("rcRSplosno"));
    } finally {
      setZaposlen(false);
    }
  }

  const odprta = st?.vprasanja.filter((v) => v.stanje === "caka") ?? [];
  const jeOdprto = odprta.length > 0;
  useEffect(() => {
    if (!fokus || !st || (fokusId && prebranoZa !== fokus)) return;
    if (jeOdprto) {
      const vrstica = fokusId ? document.getElementById(idElementaVprasanja(fokusId)) : null;
      if (vrstica) pokaziKartico(vrstica);
      else {
        koren.current?.scrollIntoView({ block: "start" });
        koren.current?.focus();
      }
    }
    onFokus?.(); // porabljena tudi, ko nic vec ne caka: poznejse vprasanje fokusa ne prestavi
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onFokus je setState starsa
  }, [fokus, fokusId, prebranoZa, st === null, jeOdprto]);
  const teki = st?.teki ?? [];
  if (!teki.length && !odprta.length && !izid && !napaka) return null;
  return (
    <div ref={koren} tabIndex={-1} className="lina-kartica min-w-0">
      <h3><Ikona ime="racunalnik" /> {t("vaNaslov")}</h3>
      <p className="text-sm text-[var(--color-moss)]">{t("vaNamig")}</p>
      {napaka ? <p role="alert" className="mt-2 text-sm text-[var(--color-signal)]">{napaka}</p> : null}
      <p role="status" className={izid ? "mt-2 text-sm font-medium" : undefined}>{izid}</p>
      {odprta.length === 0 ? <p className="mt-3 text-sm text-[var(--color-moss)]">{t("vaPrazno")}</p> : (
        <ul className="mt-3 flex flex-col gap-3" aria-live="polite">
          {odprta.map((v, i) => (
            <VrsticaVprasanja key={v.id} v={v} katero={odprta.length > 1 ? vstavi(t("vaKatero"), { i: i + 1, n: odprta.length }) : ""} zaposlen={zaposlen} onOdgovor={(o) => void odgovori(v, o)} />
          ))}
        </ul>
      )}
      {teki.map((x) => (
        <details key={x.naloga} className="mt-3" open={x.stanje === "tece"}>
          <summary className="cursor-pointer text-sm">
            {t("vaDnevnik")} {x.naloga} - {t(x.stanje === "tece" ? "vaTece" : x.stanje === "koncano" ? "vaKoncano" : "vaNapaka")}
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">{x.vrstice.slice(-40).map((v) => vrsticaTekaZeda(x.naloga, v, t)).join("\n")}</pre>
        </details>
      ))}
    </div>
  );
}

/** Eno vprasanje. »Dovoli« velja sele, ko je bil cel predogled na zaslonu (isto pravilo kot zanka zaslona in telefon: potrditev.tsx); kratek je takoj. */
export function VrsticaVprasanja({ v, katero, zaposlen, onOdgovor }: { v: JavnoVprasanje; katero: string; zaposlen: boolean; onOdgovor: (o: "dovoli" | "zavrni") => void }) {
  // na vprašanje se odgovori z besedilom na kartici naloge: »Dovoli« tu nima pomena
  const zaDovoli = v.orodje !== "vprasaj_lastnika" && !v.odrezano;
  const predogled = v.predogled || v.orodje;
  const p = useCelaPotrditev({ zeton: v.zgostitev, opis: predogled }, zaDovoli);
  const stavek = v.orodje === "vprasaj_lastnika" ? t("orkCakaLastnika") : jeLininaNaloga(v.naloga) ? stavekDejanja(v.orodje, v.predogled, jezikVmesnika() === "en" ? "en" : "sl") : null;
  const ukaz = ukazIzPredogleda(v.predogled);
  const mapa = ukaz ? mapaUkaza(v.predogled) : null;
  return (
    <li id={idElementaVprasanja(v.id)} tabIndex={-1} className="rounded-xl border border-[var(--color-rule)] p-3">
      {katero ? <p className="mb-1 text-[0.8125rem] tabular-nums text-[var(--color-moss)]">{katero}</p> : null}
      <p className="text-sm font-medium [overflow-wrap:anywhere]">
        {stavek ?? (ukaz ? vstavi(t("vaZeliZagnati"), { orodje: v.orodje }) : v.orodje)}
        {v.nevarno ? <span className="ml-2 text-[var(--color-signal)]">{t("vaNevarno")}: {razlogiZBesedo(v.razlogi, v.orodje)}</span> : null}
      </p>
      {ukaz && !stavek ? <code dir="ltr" className="mt-1 block whitespace-pre-wrap font-mono text-sm [overflow-wrap:anywhere] [unicode-bidi:bidi-override]">{ukaz}</code> : null}
      {mapa ? <p className="mt-1 text-xs [overflow-wrap:anywhere]">{t2("orkMapa")}: <bdo dir="ltr" className="font-mono">{mapa}</bdo></p> : null}
      {v.agentovaPredKoraki !== undefined ? <p className="mt-1 text-sm text-[var(--color-signal)]">{vstavi(t("vaAgentova"), { n: v.agentovaPredKoraki })}</p> : null}
      <PredogledDejanja p={p} besedilo={predogled} meri={zaDovoli} />
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t("vaRok")}: {ura(v.rok)}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {zaDovoli ? (
          <VrataDovoli celo={p.celo}>
            <button type="button" disabled={zaposlen} onClick={() => onOdgovor("dovoli")} className="min-h-[44px] min-w-[44px] rounded-full bg-[var(--color-ink)] px-4 text-sm text-[var(--color-paper)] disabled:opacity-50">
              {t("vaDovoli")}
            </button>
          </VrataDovoli>
        ) : v.odrezano ? <p className="text-sm text-[var(--color-signal)]">{t("vaOdrezano")}</p> : null}
        <button type="button" disabled={zaposlen} onClick={() => onOdgovor("zavrni")} className="lina-gumb-majhen min-h-[44px] min-w-[44px]">
          {t("vaZavrni")}
        </button>
      </div>
    </li>
  );
}

/** Ura v ljubljanskem casu (lastnik je v Sloveniji; tudi ce brskalnik ali streznik tece v drugem pasu), v jeziku vmesnika. */
function ura(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? datumInUra(d) : "";
}

export function NalogaVrstica({ n, zaposlen, onUkaz }: { n: JavnaNaloga; zaposlen: boolean; onUkaz: (u: Record<string, unknown>) => Promise<boolean> }) {
  // »Velja tudi za vse podobne« (isti agent, ista mapa), privzeto obkljukano; preklic v Nastavitvah > Dovoljenja
  const [podobne, setPodobne] = useState(true);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-semibold">{t(STANJE[n.stanje])}</span>
        <span className="text-sm">{n.agent}</span>
        <span className="text-xs text-[var(--color-moss)]">{n.izvor === "lina" ? t("rcIzvorLina") : n.izvor === "telefon" ? t("agIzvorTelefon") : t("rcIzvorLastnik")}</span>
        <span className="ml-auto text-xs tabular-nums text-[var(--color-brass)]">{ura(n.ustvarjeno)}</span>
      </div>
      <p className="mt-1 break-all font-mono text-xs">{n.mapa}</p>
      {n.vloga ? (
        <p className="mt-1 text-xs">
          {t(VLOGA[n.vloga])} · {t("vdZa")} <span className="font-mono">{n.za}</span>
        </p>
      ) : null}
      {n.kopija ? (
        <p className="mt-1 break-all text-xs">
          {t("vdKopija")}: <span className="font-mono">{n.kopija}</span>
        </p>
      ) : null}
      {n.brezKopije ? <p className="mt-1 text-xs text-[var(--color-signal)]">{vrsticaBrezKopije(n.brezKopije, n.brezKopijeVzrok)}</p> : null}
      {n.nadomestil ? <p className="mt-1 text-xs text-[var(--color-signal)]">{t("nmNadomestil")}: {OPIS_AGENTOV[n.nadomestil.agent].ime} ({opisRazloga(n.nadomestil.razlog)})</p> : null}
      {n.posnetek ? (
        <p className="mt-1 break-all text-xs">
          {t("vdPosnetek")}: <span className="font-mono">{n.posnetek}</span>
        </p>
      ) : null}
      {n.vodja ? <VodjaStanje v={n.vodja} /> : null}
      {/* T1: spor pri prenosu agentovega deleza iz posnetka - lastnik zapise svoje spremembe in poskusi znova */}
      {n.vodja?.faza === "lastnik" && n.vodja.razlog === "spor" && n.vodja.sporPrenosa && !n.vodja.odstranjeno ? (
        <>
          <p className="mt-1 text-xs">{t("vdSporPosnetek")}</p>
          <button type="button" className="lina-gumb-majhen mt-2" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "vodja-zdruzi", id: n.id })}>
            {t("vdPoskusiZnova")}
          </button>
        </>
      ) : null}
      {n.vodja?.faza === "lastnik" && n.vodja.razlog === "krogi" ? (
        <button type="button" className="lina-gumb-majhen mt-2" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "vodja-zdruzi", id: n.id })}>
          {t("vdZdruziKljub")}
        </button>
      ) : null}
      {n.pogoj && n.pogoj.vrsta !== "zdaj" ? (
        <p className="mt-1 text-xs">
          {t("agKdaj")}: {n.pogoj.vrsta === "ura" ? ura(n.pogoj.cas) : `${t("agKdajPo")} ${n.pogoj.id}`}
        </p>
      ) : null}
      {n.ocena && (n.stanje === "tece" || n.stanje === "zaganja") ? (
        <p className="mt-1 text-xs">
          {t("agOcena")}: {ura(n.ocena.konec)}
          {n.ocena.groba ? ` (${t("agGroba")})` : ""}
        </p>
      ) : null}
      {n.opomnik && n.opomnik.krog > 0 && (n.stanje === "tece" || n.stanje === "zaganja") ? (
        <p className="mt-1 text-xs text-[var(--color-signal)]">
          {t("agOpomnik")}: {ura(n.opomnik.cas)} · {n.opomnik.razlog === "terminal-zaprt" ? t("agROpTerminal") : n.opomnik.razlog === "brez-porocila" ? t("agROpBrez") : t("agROpTece")}
        </p>
      ) : null}
      {n.razlog && n.stanje === "napaka" ? <p className="mt-1 text-xs text-[var(--color-signal)]">{opisRazloga(n.razlog)}</p> : null}
      {n.stanje === "dodeljeno" || n.stanje === "zamujeno" || n.ustavljiva || (n.agent === "grok-ozadje" && (n.stanje === "tece" || n.stanje === "zaganja")) ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {n.stanje === "zamujeno" ? (
            <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "potrdi", id: n.id, zgostitev: n.zgostitev })}>
              {t("agZamujenoPotrdi")}
            </button>
          ) : null}
          <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "preklici", id: n.id })}>
            {t("agPreklici")}
          </button>
        </div>
      ) : null}
      {n.izvor === "lina" && n.stanje === "caka" ? <p className="mt-1 text-xs text-[var(--color-signal)]">{t("rcLinaPodatek")}</p> : null}
      {/* Celo besedilo brez drsnika (drugi pregled 0.2.10, S2): lastnik pred potrditvijo vidi vse, tudi konec dolgega predloga. */}
      <pre className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-[var(--color-surface)] p-2 text-sm">{n.besedilo}</pre>
      {n.stanje === "caka" ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "potrdi", id: n.id, zgostitev: n.zgostitev, podobne })}>
            {n.agent === "claude" ? t("rcPotrdi") : `${t("agPotrdiAgent")} ${n.agent}`}
          </button>
          <PodobneIzbira id={`podobne-naloga-${n.id}`} izbrano={podobne} onIzbira={setPodobne} onemogoceno={zaposlen} />
          <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "odkloni", id: n.id })}>
            {t("rcOdkloni")}
          </button>
        </div>
      ) : null}
      {n.nacrt ? <NacrtOgled id={n.id} cakaOdgovor={n.stanje === "tece" || n.stanje === "zaganja"} /> : null}
      {n.tocke ? <TockeNaloge tocke={n.tocke} predlog={n.predlogTock} zaposlen={zaposlen} onPredlagaj={() => void onUkaz({ ukaz: "predlagaj-tocke", id: n.id })} /> : null}
      {n.stanje === "tece" || n.stanje === "zaganja" || n.stanje === "koncano" || n.stanje === "nepopolno" ? (
        <details className="mt-2" open={n.porocilo !== null}>
          <summary className="cursor-pointer text-sm">{t("rcPorocilo")}</summary>
          {n.porocilo !== null ? (
            <pre className="mt-1 max-h-96 overflow-auto whitespace-pre-wrap text-sm">{n.porocilo}</pre>
          ) : (
            <p className="mt-1 text-sm text-[var(--color-moss)]">{t("rcBrezPorocila")}</p>
          )}
        </details>
      ) : null}
    </li>
  );
}

const RAZLOG_TOCKE: Record<RazlogTocke, Beseda> = {
  manjka: "rcTRManjka",
  "ni-narejeno": "rcTRNiNarejeno",
  "brez-dokaza": "rcTRBrezDokaza",
  "dokaz-ni-najden": "rcTRDokazNiNajden",
};

/** Tocke naloge s preverjenimi dokazi (24. 11. 2026): »3/5 narejeno«, manjkajoce z razlogom; predlog za manjkajoce samo po potrditvi. */
function TockeNaloge({ tocke, predlog, zaposlen, onPredlagaj }: { tocke: PovzetekTock; predlog: string | null; zaposlen: boolean; onPredlagaj: () => void }) {
  return (
    <div className="mt-2 text-sm">
      <p className={tocke.popolno ? "font-semibold" : "font-semibold text-[var(--color-signal)]"} role="status">
        {tocke.narejeno}/{tocke.skupaj} {t("rcTockeNarejeno")}
      </p>
      {tocke.manjkajoce.length ? (
        <>
          <p className="mt-1 text-xs">{t("rcTockeManjkajo")}:</p>
          <ul className="mt-1 list-none space-y-1 pl-0 text-xs">
            {tocke.manjkajoce.map((m) => (
              <li key={m.st} className="break-words">
                <span className="font-mono">T{m.st}</span> {m.besedilo} <span className="text-[var(--color-moss)]">({t(RAZLOG_TOCKE[m.razlog])})</span>
              </li>
            ))}
          </ul>
          {predlog && predlog !== "napaka" ? (
            <p className="mt-1 text-xs text-[var(--color-moss)]">{t("rcTockePredlog")}</p>
          ) : (
            <button type="button" className="lina-gumb-majhen mt-2" disabled={zaposlen} onClick={onPredlagaj}>
              {t("rcTockePredlagaj")}
            </button>
          )}
        </>
      ) : null}
    </div>
  );
}

/**
 * Nacrt agenta (nacrt.html): HTML pripravi streznik (varno branje, CSP kot prvi del dokumenta). Prikaz samo v okvirju s praznim
 * sandbox (brez skript, obrazcev, vtickov in brez istega izvora), nalozi se sele na lastnikov klik.
 */
function NacrtOgled({ id, cakaOdgovor }: { id: string; cakaOdgovor: boolean }) {
  const [html, setHtml] = useState<string | null>(null);
  const [napaka, setNapaka] = useState(false);
  return (
    <details className="mt-2" onToggle={(e) => {
      if (!(e.currentTarget as HTMLDetailsElement).open || html !== null) return;
      void nacrtClaudeNalogeFn({ data: { id } })
        .then((r) => {
          setNapaka(r.html === null);
          if (r.html !== null) setHtml(r.html);
        })
        .catch(() => setNapaka(true));
    }}>
      <summary className="cursor-pointer text-sm">{t("rcNacrt")} · {t("rcNacrtPokazi")}</summary>
      {cakaOdgovor ? <p className="mt-1 text-sm">{t("rcNacrtOdgovor")}</p> : null}
      {napaka ? <p role="alert" className="mt-1 text-sm text-[var(--color-signal)]">{t("rcNacrtNi")}</p> : null}
      {html !== null ? (
        <iframe sandbox="" srcDoc={html} title={t("rcNacrtOkvir")} referrerPolicy="no-referrer" className="mt-2 h-[32rem] w-full rounded-xl border border-[var(--color-rule)]" />
      ) : null}
    </details>
  );
}

// ------------------------------------------------------------------ Lina kot vodja: pregled in zdruzitev (lastnik 24. 11. 2026)

const KONCNE: readonly FazaVodje[] = ["zdruzeno", "prazno", "lastnik", "uveljavljeno"];
const VLOGA: Record<VlogaNaloge, Beseda> = { pregled: "vdVlogaPregled", popravek: "vdVlogaPopravek", spor: "vdVlogaSpor" };
const FAZA: Record<FazaVodje, Beseda> = {
  dela: "vdFazaDela",
  pregled: "vdFazaPregled",
  popravek: "vdFazaPopravek",
  zdruzi: "vdFazaZdruzi",
  spor: "vdFazaSpor",
  zdruzeno: "vdFazaZdruzeno",
  prazno: "vdFazaPrazno",
  lastnik: "vdFazaLastnik",
  uveljavljeno: "vdFazaUveljavljeno",
};
const RAZLOG_VODJE: Record<RazlogVodje, Beseda> = {
  diff: "vdRDiff",
  korak: "vdRKorak",
  krogi: "vdRKrogi",
  spor: "vdFazaSpor",
  preizkusi: "vdRPreizkusi",
  "brez-meje": "vdRBrezMeje",
  "brez-preizkusov": "vdRPreizkusi",
  zdruzitev: "vdRZdruzitev",
  "brez-peskovnika": "vdRBrezPeskovnika",
  obrati: "vdRObrati",
  skrivnost: "vdRSkrivnost",
  odcep: "vdROdcep",
  "brez-pregleda": "vdRBrezPregleda",
};

/** Tocka 7: besedilo razloga (SL/EN) namesto kode. */
const OPIS_NAPAKE: Record<OpisNapake, Beseda> = {
  "git-nastavitve": "vdOpisGitNastavitve",
  "git-kopije": "vdOpisGitKopije",
  povezava: "vdOpisPovezava",
  binarno: "vdOpisBinarno",
  diff: "vdOpisDiff",
  "kopija-velika": "vdOpisKopijaVelika",
  veja: "vdOpisVeja",
  premaknjen: "vdOpisPremaknjen",
  umazan: "vdOpisUmazan",
  spremenjen: "vdOpisSpremenjen",
  patch: "vdOpisPatch",
  neznano: "vdOpisNeznano",
};

function OpisRazloga({ opis, podrobnost }: { opis: OpisNapake | null | undefined; podrobnost: string | null | undefined }) {
  if (!opis) return null;
  return (
    <span className="block">
      {t(OPIS_NAPAKE[opis] ?? "vdOpisNeznano")}
      {podrobnost ? <> (<span className="font-mono">{podrobnost}</span>)</> : null}
    </span>
  );
}

const RAZLOG_ZDRUZITVE: Record<NonNullable<JavnaZdruzitev["razlog"]>, Beseda> = {
  spor: "vdFazaSpor",
  padlo: "vdRPreizkusi",
  "brez-meje": "vdRBrezMeje",
  vrnjen: "vdRVrnjen",
  "brez-peskovnika": "vdRBrezPeskovnika",
  uveljavi: "vdRUveljavi",
};

/** Faza pregleda in zdruzitve: krog N od 3, najdbe zadnjega pregleda, razlog, zakaj odloci lastnik. */
export function VodjaStanje({ v }: { v: VodjaNaloge }) {
  // T13/T19: »pregleduje« samo med pregledom, prikazno ime agenta, brez pregledovalca pri »Pregleda ni bilo«
  const pregled = vrsticaPregleda({ faza: v.faza, krog: v.krog, razlog: v.razlog, ime: OPIS_AGENTOV[v.pregledovalec]?.ime ?? v.pregledovalec, sam: v.pregledSam, neLocen: v.pregledNeLocen });
  return (
    <p className={`mt-1 text-xs ${v.faza === "lastnik" ? "text-[var(--color-signal)]" : ""}`}>
      {t(FAZA[v.faza])}
      {v.krog > 0 ? ` · ${t("vdKrog")} ${v.krog}/3` : ""}
      {v.najdbe !== null ? ` · ${v.najdbe < 0 ? t("vdNajdbeNeberljivo") : `${t("vdNajdbe")}: ${v.najdbe}`}` : ""}
      {pregled ? ` · ${pregled}` : ""}
      {v.razlog ? ` · ${t(RAZLOG_VODJE[v.razlog])}` : ""}
      <OpisRazloga opis={v.opis} podrobnost={v.podrobnost} />
      {v.sporDatoteke?.length ? <span className="block break-all font-mono text-xs">{t("vdSporDatoteke")}: {v.sporDatoteke.join(", ")}</span> : null}
    </p>
  );
}

/**
 * Projekti z vec agenti: vrsta agentov po projektu (stanje, faza, krog, najdbe, polne poti), pregledovalec, ukazi preizkusov in
 * zdruzeno delo z gumbom »Uveljavi« (poslje zgostitev, ki jo lastnik vidi).
 */
export function VodjaKartica({ stanje, zaposlen, onUkaz }: { stanje: JavnoStanjeNalog; zaposlen: boolean; onUkaz: (u: Record<string, unknown>) => Promise<boolean> }) {
  const projekti = [...new Set([...stanje.naloge.flatMap((n) => (n.vodja ? [n.vodja.projekt] : [])), ...stanje.zdruzitve.map((z) => z.projekt)])];
  const pregledovalci = stanje.agenti.filter((a) => a.vklopljen && a.stanje === "pripravljen" && a.zacetniPoziv);
  return (
    <div className="lina-kartica flex flex-col gap-3">
      <h3><Ikona ime="racunalnik" /> {t("vdNaslov")}</h3>
      <p className="text-sm text-[var(--color-moss)]">{t("vdNamig")}</p>
      <label className="grid gap-1 text-sm">
        {t("vdPregledovalec")}
        <select
          value={stanje.pregledovalec}
          disabled={zaposlen}
          onChange={(e) => void onUkaz({ ukaz: "pregledovalec", agent: e.target.value })}
          className={POLJE}
        >
          {[...new Set([stanje.pregledovalec, ...pregledovalci.map((a) => a.id)])].map((id) => (
            <option key={id} value={id}>
              {stanje.agenti.find((a) => a.id === id)?.ime ?? id}
            </option>
          ))}
        </select>
      </label>
      <MapeAgentov stanje={stanje} zaposlen={zaposlen} onUkaz={onUkaz} />
      {projekti.map((p) => (
        <ProjektVodje
          key={p}
          projekt={p}
          naloge={stanje.naloge.filter((n) => n.mapa === p)}
          zdruzitev={stanje.zdruzitve.find((z) => z.projekt === p) ?? null}
          preizkusi={stanje.preizkusi[p] ?? []}
          zaposlen={zaposlen}
          onUkaz={onUkaz}
        />
      ))}
    </div>
  );
}

/** Naloga 60: stikalo samodejnih map, prag prostora in seznam Lininih delovnih map z »Odstrani« (potrditev v dveh korakih). */
function MapeAgentov({ stanje, zaposlen, onUkaz }: { stanje: JavnoStanjeNalog; zaposlen: boolean; onUkaz: (u: Record<string, unknown>) => Promise<boolean> }) {
  const [prag, setPrag] = useState(String(stanje.pragProstoraMB));
  const [potrdi, setPotrdi] = useState<string | null>(null);
  const mb = (b: number | null) => (b === null ? t("mpNeznano") : `${(b / (1024 * 1024)).toFixed(1)} MB`);
  return (
    <section className="border-t border-[var(--color-rule)] pt-3" aria-label={t("mpNaslov")}>
      <p className="font-semibold text-sm">{t("mpNaslov")}</p>
      <p className="text-sm text-[var(--color-moss)]">{t("mpNamig")}</p>
      <label className="mt-1 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={stanje.samodejneMape}
          disabled={zaposlen}
          onChange={(e) => void onUkaz({ ukaz: "samodejne-mape", vklopljeno: e.target.checked })}
        />
        {t("mpStikalo")}
      </label>
      <form
        className="mt-1 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void onUkaz({ ukaz: "samodejne-mape", vklopljeno: stanje.samodejneMape, pragMB: Number(prag) });
        }}
      >
        <label className="grid gap-1 text-sm">
          {t("mpPrag")}
          <input type="number" min={100} max={1000000} step={1} value={prag} onChange={(e) => setPrag(e.target.value)} className={POLJE} />
        </label>
        <button type="submit" disabled={zaposlen} className="lina-gumb-majhen">{t("mpShrani")}</button>
      </form>
      {stanje.mapeAgentov.length === 0 ? <p className="mt-1 text-sm text-[var(--color-moss)]">{t("mpPrazno")}</p> : null}
      <ul className="mt-1 text-sm">
        {stanje.mapeAgentov.map((m) => (
          <li key={m.id} className="py-1">
            <span className="font-semibold">{m.agent}</span> · {t(STANJE[m.stanje])}
            {m.faza ? ` · ${t(FAZA[m.faza])}` : ""} · {t("mpVelikost")} {mb(m.velikost)}
            <span className="block break-words text-xs">{m.naloga}</span>
            <span className="block break-all font-mono text-xs">{m.pot}</span>
            {m.veja ? <span className="block break-all font-mono text-xs">{t("vdVeja")}: {m.veja}</span> : null}
            {m.odstranljiva && potrdi !== m.id ? (
              <button type="button" className="lina-gumb-majhen mt-1" disabled={zaposlen} onClick={() => setPotrdi(m.id)}>
                {t("mpOdstrani")}
              </button>
            ) : null}
            {potrdi === m.id ? (
              <span className="mt-1 flex flex-wrap items-center gap-2" role="group" aria-label={t("mpPotrdi")}>
                <span>{t("mpPotrdi")}</span>
                <button
                  type="button"
                  className="lina-gumb-majhen"
                  disabled={zaposlen}
                  onClick={() => {
                    setPotrdi(null);
                    void onUkaz({ ukaz: "odstrani-mapo", id: m.id, potrdi: true });
                  }}
                >
                  {t("mpDa")}
                </button>
                <button type="button" className="lina-gumb-majhen" onClick={() => setPotrdi(null)} autoFocus>
                  {t("mpNe")}
                </button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Naloga 30: »Potrdi seznam« podpise natanko prikazani seznam s streznika (ne polja za urejanje); ukaz zahteva geslo lastnika (Z_GESLOM). */
export function ukazPotrdiPrepovedane(s: JavnoStanjeNalog): Record<string, unknown> {
  return { ukaz: "prepovedane", mape: s.prepovedane };
}

/** Ukaz »Uveljavi« veze zgostitev, ki jo lastnik vidi (streznik jo izracuna znova in brez nje zavrne). */
export function ukazUveljavi(z: JavnaZdruzitev): Record<string, unknown> {
  return { ukaz: "uveljavi", projekt: z.projekt, zgostitev: z.zgostitev };
}

function ProjektVodje({ projekt, naloge, zdruzitev, preizkusi, zaposlen, onUkaz }: {
  projekt: string; naloge: JavnaNaloga[]; zdruzitev: JavnaZdruzitev | null; preizkusi: string[][]; zaposlen: boolean;
  onUkaz: (u: Record<string, unknown>) => Promise<boolean>;
}) {
  const [ukazi, setUkazi] = useState(preizkusi.map((a) => a.join(" ")).join("\n"));
  return (
    <section className="border-t border-[var(--color-rule)] pt-3" aria-label={projekt}>
      <p className="break-all font-mono text-xs">{projekt}</p>
      <ul className="mt-1 text-sm">
        {naloge.map((n) => (
          <li key={n.id} className="py-1">
            <span className="font-semibold">{n.agent}</span> · {t(STANJE[n.stanje])}
            {n.vodja ? <VodjaStanje v={n.vodja} /> : null}
            {n.kopija ? <p className="break-all font-mono text-xs">{n.kopija}</p> : null}
            {n.brezKopije ? <p className="text-xs text-[var(--color-signal)]">{vrsticaBrezKopije(n.brezKopije, n.brezKopijeVzrok)}</p> : null}
          </li>
        ))}
      </ul>
      {zdruzitev ? (
        <div className="mt-2 grid gap-1 text-xs">
          <p className="font-semibold">{t("vdZdruzitev")}</p>
          <p className="break-all font-mono">{zdruzitev.pot}</p>
          {zdruzitev.veja ? <p>{t("vdVeja")}: <span className="font-mono">{zdruzitev.veja}</span></p> : null}
          {zdruzitev.diff ? <p className="break-all">{t("vdDiff")}: <span className="font-mono">{zdruzitev.diff}</span></p> : null}
          {zdruzitev.zgostitev ? <p className="break-all">{t("vdZgostitev")}: <span className="font-mono">{zdruzitev.zgostitev}</span></p> : null}
          {zdruzitev.osvezi ? <p>{t("vdOsvezuje")}</p> : null}
          {zdruzitev.razlog ? (
            <p className="text-[var(--color-signal)]">
              {t(RAZLOG_ZDRUZITVE[zdruzitev.razlog])}
              <OpisRazloga opis={zdruzitev.opis} podrobnost={zdruzitev.podrobnost} />
            </p>
          ) : null}
          {/* git nastavitev in neshranjene spremembe lastnik odpravi sam; ponovna zdruzitev bi naletela na isto zavrnitev */}
          {zdruzitev.razlog && zdruzitev.opis !== "git-nastavitve" && zdruzitev.opis !== "umazan" ? (
            <>
              <p className="text-[var(--color-moss)]">{t("vdZnovaNamig")}</p>
              <button type="button" className="lina-gumb-majhen self-start" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "zdruzitev-znova", projekt: zdruzitev.projekt })}>
                {t("vdZnova")}
              </button>
            </>
          ) : null}
          {zdruzitev.diff ? (
            <button type="button" className="lina-gumb-majhen self-start" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "izvozi-zdruzitev", projekt: zdruzitev.projekt })}>
              {t("vdIzvozi")}
            </button>
          ) : null}
          {zdruzitev.izvoz ? (
            <p className="break-all">
              {t("vdIzvozeno")}: <span className="font-mono">{zdruzitev.izvoz}</span>
            </p>
          ) : null}
          <button type="button" className="lina-gumb-majhen self-start" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "opusti-zdruzitev", projekt: zdruzitev.projekt })}>
            {t("vdOpusti")}
          </button>
          {zdruzitev.zgostitev && zdruzitev.naloge.length && !zdruzitev.osvezi ? (
            <>
              <p className="text-[var(--color-moss)]">{t("vdUveljaviNamig")}</p>
              {/* lastnik 27. 12. 2026: delo brez locenega pregleda ni oznaceno kot pregledano - opozorilo tik ob »Uveljavi« */}
              {naloge.some((n) => zdruzitev.naloge.includes(n.id) && n.vodja?.pregledNeLocen) ? (
                <p className="text-[var(--color-signal)]">{t("vdZdruzitevBrezLocenegaPregleda")}</p>
              ) : null}
              <button
                type="button"
                className="lina-gumb-majhen self-start"
                disabled={zaposlen}
                onClick={() => void onUkaz(ukazUveljavi(zdruzitev))}
              >
                {t("vdUveljavi")}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      <form
        className="mt-2 grid gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          // argv brez lupine: presledki locijo dele ukaza
          void onUkaz({ ukaz: "preizkusi", projekt, ukazi: ukazi.split("\n").map((v) => v.trim().split(/\s+/).filter(Boolean)).filter((a) => a.length) });
        }}
      >
        <label className="grid gap-1 text-sm">
          {t("vdPreizkusi")}
          <textarea value={ukazi} onChange={(e) => setUkazi(e.target.value)} rows={2} spellCheck={false} className={POLJE} />
        </label>
        <button type="submit" disabled={zaposlen} className="lina-gumb-majhen self-start">{t("vdShraniPreizkuse")}</button>
      </form>
    </section>
  );
}

// ------------------------------------------------------------------ Agenti na racunalniku (lastnik 24. 11. 2026)

function opisStanjaAgenta(a: StanjeAgenta): string {
  if (a.stanje === "ni-najden") return t("agNiNajden");
  if (a.stanje === "izklopljen") return t("agIzklopljen");
  if (a.stanje === "ne-deluje") return t("agNeDeluje");
  if (a.stanje === "brez-peskovnika") return t("agBrezPeskovnika");
  if (a.stanje === "prijava") return `${t("agPrijava")} (${a.id} login)`;
  return a.razlicica ? `${t("agPripravljen")} · ${a.razlicica}` : t("agPripravljen");
}

/**
 * Zaznani agenti s stikali, prepovedane mape (Gemini/Google agenti) in »Dodeli nalogo« (agent, mapa, besedilo, kdaj). V izbiri so samo
 * vklopljeni, preverjeni agenti z zacetnim pozivom (»ne ponujamo, kar ne deluje«). Kanal in samodejni odgovor ima samo Claude Code.
 */
export function AgentiKartica({ stanje, zaposlen, onUkaz }: { stanje: JavnoStanjeNalog; zaposlen: boolean; onUkaz: (u: Record<string, unknown>) => Promise<boolean> }) {
  const izbira = stanje.agenti.filter((a) => a.vklopljen && a.stanje === "pripravljen" && a.zacetniPoziv);
  const [agent, setAgent] = useState<AgentId | "">(izbira[0]?.id ?? "");
  const [mapa, setMapa] = useState("");
  const [besedilo, setBesedilo] = useState("");
  const [kdaj, setKdaj] = useState<"zdaj" | "ura" | "po">("zdaj");
  const [cas, setCas] = useState("");
  const [po, setPo] = useState("");
  const [prepovedane, setPrepovedane] = useState(stanje.prepovedane.join("\n"));
  const [podobne, setPodobne] = useState(true);
  const prednice = stanje.naloge.filter((n) => ["dodeljeno", "zaganja", "tece"].includes(n.stanje));
  const izbran = izbira.some((a) => a.id === agent) ? agent : izbira[0]?.id ?? "";
  const pogoj = kdaj === "zdaj" ? "zdaj" : kdaj === "ura" ? (cas && Number.isFinite(new Date(cas).getTime()) ? `ura:${new Date(cas).toISOString()}` : "") : po ? `po:${po}` : "";

  return (
    <div className="lina-kartica flex flex-col gap-3">
      <h3><Ikona ime="racunalnik" /> {t("agNaslov")}</h3>
      <p className="text-sm text-[var(--color-moss)]">{t("agNamig")}</p>
      <p className="text-sm">{t("agSamoClaudeKanal")}</p>
      <ul className="grid gap-2">
        {stanje.agenti.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {a.stanje === "ni-najden" ? (
              <span className="font-semibold text-[var(--color-moss)]">{a.ime}</span>
            ) : (
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" aria-label={a.ime} checked={a.vklopljen} disabled={zaposlen} onChange={(e) => void onUkaz({ ukaz: "agenti", agenti: { [a.id]: e.target.checked } })} />
                {a.ime}
              </label>
            )}
            <span className={a.stanje === "pripravljen" ? "text-xs" : "text-xs text-[var(--color-signal)]"}>{opisStanjaAgenta(a)}</span>
            {a.kanal ? <span className="text-xs text-[var(--color-brass)]">{t("agKanalDa")}</span> : null}
            {a.omejeneMape ? <span className="text-xs text-[var(--color-moss)]">{t("agOmejene")}</span> : null}
            {a.ozadje ? <span className="text-xs text-[var(--color-moss)]">{t("agOzadje")}</span> : null}
            {!a.zacetniPoziv && a.stanje !== "ni-najden" ? <span className="text-xs text-[var(--color-moss)]">{t("agKimiBrezPoziva")}</span> : null}
          </li>
        ))}
      </ul>
      {stanje.omrezjeAgentov === "gostitelj" ? (
        <p role="note" className="text-sm text-[var(--color-signal)]">
          {t("rcOmrezjePasta")}
        </p>
      ) : null}
      <button type="button" className="lina-gumb-majhen self-start" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "preveri-agente" })}>
        {t("agPreveri")}
      </button>
      <LinaMcpStikalo />

      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void onUkaz({ ukaz: "dodeli", agent: izbran, mapa, besedilo, pogoj, podobne }).then((ok) => {
            if (ok) setBesedilo("");
          });
        }}
      >
        <h4 className="font-semibold">{t("agDodeli")}</h4>
        <label className="grid gap-1 text-sm">
          {t("agAgent")}
          <select value={izbran} onChange={(e) => setAgent(e.target.value as AgentId)} className={POLJE}>
            {izbira.map((a) => (
              <option key={a.id} value={a.id}>
                {a.ime}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          {t("agMapa")}
          <input value={mapa} onChange={(e) => setMapa(e.target.value)} maxLength={512} spellCheck={false} autoComplete="off" className={POLJE} />
        </label>
        <label className="grid gap-1 text-sm">
          {t("agBesedilo")}
          <textarea value={besedilo} onChange={(e) => setBesedilo(e.target.value)} maxLength={8000} rows={4} className={POLJE} />
        </label>
        <fieldset className="grid gap-1 text-sm">
          <legend>{t("agKdaj")}</legend>
          <div className="flex flex-wrap gap-3">
            {(["zdaj", "ura", "po"] as const).map((k) => (
              <label key={k} className="flex items-center gap-1">
                <input type="radio" name="ag-kdaj" value={k} checked={kdaj === k} onChange={() => setKdaj(k)} />
                {t(k === "zdaj" ? "agKdajZdaj" : k === "ura" ? "agKdajUra" : "agKdajPo")}
              </label>
            ))}
          </div>
          {kdaj === "ura" ? <input type="datetime-local" aria-label={t("agKdajUra")} value={cas} onChange={(e) => setCas(e.target.value)} className={POLJE} /> : null}
          {kdaj === "po" ? (
            <select aria-label={t("agKdajPo")} value={po} onChange={(e) => setPo(e.target.value)} className={POLJE}>
              <option value="">—</option>
              {prednice.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.agent} · {n.besedilo.slice(0, 40)}
                </option>
              ))}
            </select>
          ) : null}
        </fieldset>
        <PodobneIzbira id="podobne-dodeli" izbrano={podobne} onIzbira={setPodobne} onemogoceno={zaposlen} />
        <button type="submit" disabled={zaposlen || !izbran || !mapa.trim() || !besedilo.trim() || !pogoj || !stanje.geslo} className="self-start rounded-full bg-[var(--color-ink-fill)] px-5 py-2 text-sm text-[var(--lina2-na-polnilu)] disabled:opacity-50">
          {t("agDodeli")}
        </button>
      </form>

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void onUkaz({ ukaz: "prepovedane", mape: prepovedane.split("\n").map((m) => m.trim()).filter(Boolean) });
        }}
      >
        <label className="grid gap-1 text-sm">
          {t("agPrepovedane")}
          <textarea value={prepovedane} onChange={(e) => setPrepovedane(e.target.value)} rows={3} spellCheck={false} className={POLJE} />
        </label>
        <button type="submit" disabled={zaposlen} className="lina-gumb-majhen self-start">{t("agShraniPrepovedane")}</button>
      </form>
      {/* vedno vidno, tudi brez gesla (geslo doloca datoteka v mapi podatkov - skrivanje bi lahko izzval pisalec datotek); gumb brez gesla onemogocen, razlog je rcBrezGesla */}
      {stanje.prepovedaneNepotrjene ? (
        <div className="flex flex-col gap-2 text-sm">
          <p role="alert" className="font-semibold text-[var(--color-signal)]">{t("agPrepovedaneNepotrjene")}</p>
          <p>{t("agPrepovedaneNepotrjeneNamig")}</p>
          {stanje.prepovedane.length ? (
            <ul className="list-disc pl-5 font-mono text-xs">{stanje.prepovedane.map((m, i) => <li key={`${i}-${m}`}>{m}</li>)}</ul>
          ) : (
            <p className="text-xs">{t("agPrepovedanePrazen")}</p>
          )}
          <button type="button" disabled={zaposlen || !stanje.geslo} onClick={() => void onUkaz(ukazPotrdiPrepovedane(stanje))} className="lina-gumb-majhen self-start">
            {t("agPotrdiSeznam")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ Gradnje na GitHubu (lastnik 24. 11. 2026)

const STANJE_GRADNJE: Record<StanjeGradnje, Beseda> = {
  caka: "ghSCaka",
  odklonjeno: "ghSOdklonjeno",
  poteklo: "ghSPoteklo",
  zaganja: "ghSZaganja",
  tece: "ghSTece",
  prenasa: "ghSPrenasa",
  koncano: "ghSKoncano",
  neuspesno: "ghSNeuspesno",
  napaka: "ghSNapaka",
};

function opisRazlogaGradnje(r: RazlogGradnje): string {
  switch (r) {
    case "veja":
      return t("ghRVeja");
    case "tok-zaseden":
      return t("ghRZaseden");
    case "zgostitev":
      return t("ghRZgostitev");
    case "poteklo":
      return t("ghRPoteklo");
    case "geslo":
      return t("rcBrezGesla");
    case "izklopljeno":
      return t("ghIzklopljeno");
    case "ni-gh":
      return t("ghNiGh");
    case "ni-teka":
      return t("ghRNiTeka");
    case "artefakt":
      return t("ghRArtefakt");
    case "ni-paketa":
      return t("ghRNiPaketa");
    case "prenos":
      return t("ghRPrenos");
    case "rok":
      return t("ghRRok");
    case "zagon":
      return t("ghRZagon");
    case "polno-cakajoce":
      return t("ghRPolno");
    case "veje":
      return t("ghRVeje");
    case "commit":
      return t("ghRCommit");
    case "pregled":
      return t("ghRPregled");
    case "veja-namestitev":
      return t("ghRVejaNamestitev");
    case "prevelik":
      return t("ghRPrevelik");
    default:
      return `${t("ghRSplosno")} (${r})`;
  }
}

const AKTIVNA_GRADNJA: readonly StanjeGradnje[] = ["zaganja", "tece", "prenasa"];

/** Branje stanja gradenj brez DOM (pregled 0225 B7): napaka da razlog, nikoli tihe praznine. */
export async function preberiStanjeGradenj<T>(beri: () => Promise<T>): Promise<{ stanje: T | null; napaka: string }> {
  try {
    return { stanje: await beri(), napaka: "" };
  } catch {
    return { stanje: null, napaka: t("ghStanjeNapaka") };
  }
}

/** Stanja gradenj ni bilo mogoce prebrati: kartica z razlogom in »Poskusi znova« namesto praznega mesta. */
export function GradnjeNapaka({ razlog, onPonovi }: { razlog: string; onPonovi: () => void }) {
  return <StanjeNapaka naslov={t("ghNaslov")} razlog={razlog} onPonovi={onPonovi} />;
}

/** Kartica »Gradnje na GitHubu«: tok, veja (izbira s seznama GitHuba), Zgradi, stanje, ocena konca, polna pot, Odpri mapo, Namesti. */
export function GradnjeKartica() {
  const [stanje, setStanje] = useState<JavnoStanjeGradenj | null>(null);
  const [tok, setTok] = useState<Tok>("gradnja.yml");
  const [veja, setVeja] = useState("");
  const [napaka, setNapaka] = useState("");
  const [sporocilo, setSporocilo] = useState("");
  const [zaposlen, setZaposlen] = useState(false);
  // naloga 49: predlog lastnika, ki ga je streznik zavrnil zaradi manjkajocega pregleda (ponudi izbiro)
  const [brezPregledaZa, setBrezPregledaZa] = useState<string | null>(null);

  /** »Najprej preglej«: Lina dobi nalogo (lastnik jo je zacel v tem zavihku), da commit pregleda po razvojnem toku; gradnja ostane cakati. */
  async function najprejPreglej(g: JavnaGradnja) {
    if (!g.commit) return;
    setZaposlen(true);
    setNapaka("");
    try {
      // slepi pregled 49 #7: v lastnikov cilj gre samo commit (40 hex) in tok z zaprtega seznama - ime veje je besedilo z GitHuba
      if (!/^[0-9a-f]{40}$/.test(g.commit)) return setNapaka(t("ghRCommit"));
      const cilj = `Preglej kodo commita ${g.commit} pred gradnjo ${g.tok}: ustvari delovno kopijo, zazeni preizkuse in preglej_kodo za ta commit (osnova je privzeta veja, ne ta commit). Ne potiskaj in ne gradi.`;
      const r = await ukazOrkestratorjaFn({ data: { ukaz: { vrsta: "nova", cilj } } });
      if (r.ok) {
        setBrezPregledaZa(null);
        setSporocilo(t("ghPregledZacet"));
      } else setNapaka(`${t("ghRSplosno")} (${r.razlog})`);
    } catch {
      setNapaka(t("ghRSplosno"));
    } finally {
      setZaposlen(false);
    }
  }

  const osvezi = useCallback(() => {
    void preberiStanjeGradenj(() => stanjeGradenjFn()).then((r) => {
      if (!r.stanje) return setNapaka(r.napaka);
      setStanje(r.stanje);
      // uspesna ponovitev pobrise samo napako branja; napaka ukaza (ukaz() spodaj osvezi po neuspehu) ostane vidna
      setNapaka((n) => (n === t("ghStanjeNapaka") ? "" : n));
    });
  }, []);
  useEffect(osvezi, [osvezi]);
  // seznam vej se ob prvem odprtju nalozi sam (sicer bi bila izbira prazna do »Osvezi veje«)
  const brezVej = !!stanje && stanje.veje.length === 0 && stanje.vklopljeno && stanje.geslo && stanje.gh;
  useEffect(() => {
    if (!brezVej) return;
    void ukazGradenjFn({ data: { ukaz: { ukaz: "veje" } } })
      .then((r) => {
        if (r.ok) setStanje(r.stanje);
      })
      .catch(() => undefined);
  }, [brezVej]);
  const aktivna = !!stanje?.gradnje.some((g) => AKTIVNA_GRADNJA.includes(g.stanje));
  useEffect(() => {
    if (!aktivna) return;
    return intervalVidno(osvezi, 30_000);
  }, [aktivna, osvezi]);

  async function ukaz(u: Record<string, unknown>): Promise<boolean> {
    setNapaka("");
    setSporocilo("");
    setZaposlen(true);
    try {
      const r = await ukazGradenjFn({ data: { ukaz: u } });
      if (!r.ok) {
        // naloga 49 (tocka 5): commit brez pregleda - lastnik dobi izbiro »Najprej preglej« ali izrecno »Zgradi brez pregleda«
        if (r.razlog === "pregled" && u.ukaz === "potrdi" && typeof u.id === "string") setBrezPregledaZa(u.id);
        setNapaka(opisRazlogaGradnje(r.razlog));
        osvezi();
        return false;
      }
      setStanje(r.stanje);
      const n = r.stanje.namestitev;
      if (n) setSporocilo(n.ok ? t("ghNamestitevZacela") : n.razlog === "ni_novejsa" ? t("ghNiNovejsa") : `${t("ghNamestitevNe")} (${n.razlog})`);
      return true;
    } catch {
      setNapaka(t("ghRSplosno"));
      return false;
    } finally {
      setZaposlen(false);
    }
  }

  if (!stanje) return napaka ? <GradnjeNapaka razlog={napaka} onPonovi={osvezi} /> : null;
  const veje = stanje.veje;
  return (
    <div className="lina-kartica flex flex-col gap-3">
      <h3><Ikona ime="racunalnik" /> {t("ghNaslov")}</h3>
      <p className="text-sm text-[var(--color-moss)]">{t("ghNamig")}</p>
      {!stanje.vklopljeno ? <p className="text-sm text-[var(--color-signal)]">{t("ghIzklopljeno")}</p> : null}
      {!stanje.geslo ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-[var(--color-signal)]">{t("rcBrezGesla")}</p>
          <VnosGeslaLastnika onNastavljeno={osvezi} />
        </div>
      ) : null}
      {!stanje.gh ? <p className="text-sm text-[var(--color-signal)]">{t("ghNiGh")}</p> : null}
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ukaz({ ukaz: "pripravi", tok, veja });
        }}
      >
        <label className="grid gap-1 text-sm">
          {t("ghTok")}
          <select value={tok} onChange={(e) => setTok(e.target.value as Tok)} className={POLJE}>
            {stanje.tokovi.map((x) => (
              <option key={x.tok} value={x.tok}>
                {x.vrsta === "apk" ? t("ghTokApk") : x.vrsta === "zaupno" ? t("ghTokZaupno") : t("ghTokDeb")}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          {t("ghVeja")}
          <select value={veja} onChange={(e) => setVeja(e.target.value)} className={POLJE}>
            <option value="">—</option>
            {veje.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={zaposlen || !veja || !stanje.vklopljeno} className="rounded-full bg-[var(--color-ink-fill)] px-5 py-2 text-sm text-[var(--lina2-na-polnilu)] disabled:opacity-50">
            {t("ghPripravi")}
          </button>
          <button type="button" disabled={zaposlen || !stanje.vklopljeno} className="lina-gumb-majhen" onClick={() => void ukaz({ ukaz: "veje" })}>
            {t("ghOsveziVeje")}
          </button>
        </div>
      </form>
      {napaka ? <p role="alert" className="text-sm text-[var(--color-signal)]">{napaka}</p> : null}
      {sporocilo ? <p role="status" className="text-sm text-[var(--color-brass)]">{sporocilo}</p> : null}
      {stanje.gradnje.length === 0 ? (
        <p className="text-sm text-[var(--color-moss)]">{t("ghPrazno")}</p>
      ) : (
        <ul className="divide-y divide-[var(--color-rule)]">
          {stanje.gradnje.map((g) => (
            <GradnjaVrstica key={g.id} g={g} zaposlen={zaposlen} onUkaz={ukaz} onSporocilo={setSporocilo} brezPregleda={brezPregledaZa === g.id && g.izvor === "lastnik" && g.tok !== "zaupna-gradnja.yml"} onPreglej={() => void najprejPreglej(g)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function GradnjaVrstica({ g, zaposlen, onUkaz, onSporocilo, brezPregleda = false, onPreglej }: { g: JavnaGradnja; zaposlen: boolean; onUkaz: (u: Record<string, unknown>) => Promise<boolean>; onSporocilo: (s: string) => void; brezPregleda?: boolean; onPreglej?: () => void }) {
  const apk = g.tok === "gradnja.yml";
  const zaupno = g.tok === "zaupna-gradnja.yml";
  // pregled 0225 A-3: deb se namesti kot skrbnik; pred namestitvijo lastnik vidi vejo, commit in sha256 in potrdi se enkrat
  const [potrjujem, setPotrjujem] = useState(false);
  // »Velja tudi za vse podobne« (isti tok, ista veja) velja samo za ZAGON; namestitev se vedno potrdi posebej
  const [podobne, setPodobne] = useState(true);
  const debNiDovoljen = !apk && g.stanje === "koncano" && g.paket !== null && g.commit !== null && !g.lahkoNamesti;
  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-semibold">{t(STANJE_GRADNJE[g.stanje])}</span>
        <span>{apk ? t("ghTokApk") : zaupno ? t("ghTokZaupno") : t("ghTokDeb")} · {g.veja}</span>
        <span className="text-xs text-[var(--color-moss)]">{g.izvor === "lina" ? t("ghIzvorLina") : g.izvor === "telefon" ? t("ghIzvorTelefon") : t("ghIzvorLastnik")}</span>
        <span className="ml-auto text-xs tabular-nums text-[var(--color-brass)]">{ura(g.konec ?? g.ustvarjeno)}</span>
      </div>
      {g.razlog ? <p className="mt-1 text-[var(--color-signal)]">{opisRazlogaGradnje(g.razlog)}</p> : null}
      {g.ocenaKonca ? <p className="mt-1 text-xs">{t("ghOcena")}: {uraGlave(new Date(g.ocenaKonca))}</p> : null}
      {g.mapa ? (
        <p className="mt-1 break-all font-mono text-xs">
          {t("ghMapa")}: {g.paket ? `${g.mapa}/${g.paket.pot}` : g.mapa}
        </p>
      ) : null}
      {g.commit ? <p className="mt-1 break-all font-mono text-xs">{t("ghCommit")} {g.commit}</p> : null}
      {g.paket ? <p className="mt-1 break-all font-mono text-xs">sha256 {g.paket.sha256}</p> : null}
      {debNiDovoljen ? <p className="mt-1 text-xs text-[var(--color-signal)]">{t("ghVejaNiZaNamestitev")}</p> : null}
      {apk && g.podpis ? (
        <p className={`mt-1 text-xs ${g.podpis === "ujema" ? "" : "text-[var(--color-signal)]"}`}>
          {g.podpis === "ujema" ? t("ghPodpisUjema") : g.podpis === "ne-ujema" ? t("ghPodpisNeUjema") : t("ghPodpisNiPreverjen")}
        </p>
      ) : null}
      {g.anotacije.length ? (
        <details className="mt-1">
          <summary className="cursor-pointer">{t("ghOpozorila")} ({g.anotacije.length})</summary>
          <ul className="mt-1 grid gap-1">
            {g.anotacije.map((a, i) => (
              <li key={i} className="whitespace-pre-wrap break-words text-xs">
                {a.raven}: {a.sporocilo}{a.pot ? ` (${a.pot})` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        {g.stanje === "caka" ? (
          <>
            <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "potrdi", id: g.id, zgostitev: g.zgostitev, podobne: podobne && !zaupno })}>
              {t("ghPotrdi")}
            </button>
            {zaupno ? null : <PodobneIzbira id={`podobne-gradnja-${g.id}`} izbrano={podobne} onIzbira={setPodobne} onemogoceno={zaposlen} />}
            <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "odkloni", id: g.id })}>
              {t("ghOdkloni")}
            </button>
          </>
        ) : null}
        {g.stanje === "caka" && brezPregleda ? (
          <div className="flex w-full flex-col gap-2" role="group" aria-label={t("ghRPregled")}>
            <p className="text-xs text-[var(--color-signal)]">{t("ghBrezPregledaOpozorilo")}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => onPreglej?.()}>
                {t("ghNajprejPreglej")}
              </button>
              <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "potrdi", id: g.id, zgostitev: g.zgostitev, brezPregleda: true })}>
                {t("ghBrezPregleda")}
              </button>
            </div>
          </div>
        ) : null}
        {g.mapa ? (
          <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "odpri", id: g.id })}>
            {t("ghOdpriMapo")}
          </button>
        ) : null}
        {g.lahkoNamesti && !potrjujem ? (
          <button
            type="button"
            className="lina-gumb-majhen"
            disabled={zaposlen}
            onClick={() => (apk ? onSporocilo(t("ghNamestiTelefon")) : setPotrjujem(true))}
          >
            {t("ghNamesti")}
          </button>
        ) : null}
        {debNiDovoljen ? (
          <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => void onUkaz({ ukaz: "namestitevVeja", veja: g.veja, dovoli: true })}>
            {t("ghDovoliVejo")}
          </button>
        ) : null}
      </div>
      {potrjujem && g.paket && g.commit ? (
        <div role="group" aria-label={t("ghNamesti")} className="mt-2 grid gap-1 rounded border border-[var(--color-rule)] p-2 text-xs">
          <p>{t("ghNamestiPotrdi")}</p>
          <p className="break-all font-mono">{t("ghVeja")}: {g.veja}</p>
          <p className="break-all font-mono">{t("ghCommit")}: {g.commit}</p>
          <p className="break-all font-mono">sha256: {g.paket.sha256}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            <button
              type="button"
              className="lina-gumb-majhen"
              disabled={zaposlen}
              onClick={() => {
                setPotrjujem(false);
                void onUkaz({ ukaz: "namesti", id: g.id, sha256: g.paket!.sha256, commit: g.commit });
              }}
            >
              {t("ghPotrdiNamestitev")}
            </button>
            <button type="button" className="lina-gumb-majhen" disabled={zaposlen} onClick={() => setPotrjujem(false)}>
              {t("ghPreklici")}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** Stikalo v Nastavitvah: gradnje na GitHubu (lastnik 24. 11. 2026: privzeto vklopljeno). */
export function GradnjeStikalo({ razred }: { razred: string }) {
  const [vklop, setVklop] = useState<boolean | null>(null);
  const [napaka, setNapaka] = useState("");
  const zivo = useRef(true);
  const nalozi = useCallback(() => {
    void preberiStanjeGradenj(() => stanjeGradenjFn()).then((r) => {
      if (!zivo.current) return;
      if (r.stanje) setVklop(r.stanje.vklopljeno);
      setNapaka(r.napaka);
    });
  }, []);
  useEffect(() => {
    zivo.current = true;
    nalozi();
    return () => {
      zivo.current = false;
    };
  }, [nalozi]);
  async function spremeni(nov: boolean) {
    setNapaka("");
    try {
      const r = await ukazGradenjFn({ data: { ukaz: { ukaz: "vklop", vklop: nov } } });
      if (r.ok) setVklop(r.stanje.vklopljeno);
      else setNapaka(opisRazlogaGradnje(r.razlog));
    } catch {
      setNapaka(t("ghRSplosno"));
    }
  }
  if (vklop === null) return napaka ? <GradnjeNapaka razlog={napaka} onPonovi={nalozi} /> : null;
  return (
    <div className="mt-4">
      <label className={razred}>
        <input type="checkbox" checked={vklop} onChange={(e) => void spremeni(e.target.checked)} />
        {t("ghStikalo")}
      </label>
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t("ghStikaloOpis")}</p>
      {napaka ? <p role="alert" className="text-xs text-[var(--color-signal)]">{napaka}</p> : null}
    </div>
  );
}

/** Stikali za spomin nalog agentov (claude-mem) in pregled novega projekta (claude-code-setup); obe privzeto vklopljeni. */
function AgentPomocStikala() {
  const [spomin, setSpomin] = useState<boolean | null>(null);
  const [pregled, setPregled] = useState<boolean | null>(null);
  const [napaka, setNapaka] = useState(false);
  useEffect(() => {
    let zivo = true;
    stanjeAgentPomociFn()
      .then((s) => {
        if (!zivo) return;
        setSpomin(s.spominNalog);
        setPregled(s.pregledProjekta);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  if (spomin === null || pregled === null) return null;
  return (
    <div className="lina-kartica flex flex-col gap-2 text-sm">
      <h4 className="font-semibold">{t2("agPomocNaslov")}</h4>
      <label className="flex cursor-pointer items-start gap-2">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={spomin}
          onChange={(e) => {
            const v = e.target.checked;
            setSpomin(v);
            setNapaka(false);
            // ob napaki vrni prejsnje stanje, da stikalo ne kaze drugega kot streznik (Grok D #20)
            void nastaviSpominNalogFn({ data: { vklop: v } }).then((r) => setSpomin(r.vklopljen)).catch(() => { setSpomin(!v); setNapaka(true); });
          }}
        />
        <span>{t2("agSpominStikalo")}</span>
      </label>
      <label className="flex cursor-pointer items-start gap-2">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={pregled}
          onChange={(e) => {
            const v = e.target.checked;
            setPregled(v);
            setNapaka(false);
            // ob napaki vrni prejsnje stanje, da stikalo ne kaze drugega kot streznik (Grok D #20)
            void nastaviPregledProjektaFn({ data: { vklop: v } }).then((r) => setPregled(r.vklopljen)).catch(() => { setPregled(!v); setNapaka(true); });
          }}
        />
        <span>{t2("agPregledStikalo")}</span>
      </label>
      {napaka ? (
        <p role="status" className="text-xs text-[var(--color-brass)]">
          {t2("agPomocNapaka")}
        </p>
      ) : null}
    </div>
  );
}

/** Lokalni n8n tokovi (24. 11. 2026): seznam, predlogi ustvarjanja/zagona in potrditev lastnika z zgostitvijo. */
function N8nKartica() {
  const [stanje, setStanje] = useState<JavnoStanjeN8n | null>(null);
  const [opis, setOpis] = useState("");
  const [ime, setIme] = useState("");
  const [napaka, setNapaka] = useState("");
  const [zaposlen, setZaposlen] = useState(false);
  // »Velja tudi za vse podobne« samo za ZAGON istega toka (po ID); ustvarjanje toka se vedno potrdi posebej
  const [podobne, setPodobne] = useState(true);

  const osvezi = useCallback(() => {
    void stanjeN8nFn()
      .then((s) => {
        setStanje(s);
        setNapaka(s.napaka ? opisRazlogaN8n(s.napaka, jezikVmesnika()) : "");
      })
      .catch(() => setNapaka(t("n8nNiPovezave")));
  }, []);
  useEffect(osvezi, [osvezi]);

  async function ukaz(u: Record<string, unknown>): Promise<boolean> {
    setNapaka("");
    setZaposlen(true);
    try {
      const r = await ukazN8nFn({ data: { ukaz: u } });
      if (!r.ok) {
        setNapaka(opisRazlogaN8n(r.razlog as RazlogN8n, jezikVmesnika()));
        osvezi();
        return false;
      }
      setStanje(r.stanje);
      return true;
    } catch {
      setNapaka(t("n8nNiPovezave"));
      return false;
    } finally {
      setZaposlen(false);
    }
  }

  if (!stanje) return null;
  return (
    <div className="lina-kartica flex flex-col gap-3">
      <h3><Ikona ime="racunalnik" /> {t("n8nNaslov")}</h3>
      <p className="text-sm text-[var(--color-moss)]">{t("n8nNamig")}</p>
      {!stanje.vklopljeno ? <p className="text-sm text-[var(--color-signal)]">{t("n8nIzklopljeno")}</p> : null}
      {stanje.vklopljeno && !stanje.povezan ? <p className="text-sm text-[var(--color-signal)]">{t("n8nNiPovezave")}</p> : null}
      {stanje.vklopljeno ? (
        <>
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void ukaz({ ukaz: "predlog_ustvari", opis, ...(ime.trim() ? { ime: ime.trim() } : {}) }).then((ok) => {
                if (ok) {
                  setOpis("");
                  setIme("");
                }
              });
            }}
          >
            <label className="grid gap-1 text-sm">
              {t("n8nOpisPolje")}
              <input value={opis} onChange={(e) => setOpis(e.target.value)} maxLength={400} className={POLJE} />
            </label>
            <label className="grid gap-1 text-sm">
              {t("n8nImePolje")}
              <input value={ime} onChange={(e) => setIme(e.target.value)} maxLength={80} className={POLJE} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={zaposlen || opis.trim().length < 3} className="rounded-full bg-[var(--color-ink-fill)] px-4 py-1.5 text-sm text-[var(--lina2-na-polnilu)] disabled:opacity-50">
                {t("n8nUstvariPredlog")}
              </button>
              <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => void ukaz({ ukaz: "seznam" })}>
                {t("n8nOsvezi")}
              </button>
              {!stanje.pripravljen ? (
                <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => void ukaz({ ukaz: "pripravi" })}>
                  {t("n8nPripravi")}
                </button>
              ) : null}
            </div>
          </form>
          {napaka ? <p role="alert" className="text-sm text-[var(--color-signal)]">{napaka}</p> : null}
          {stanje.tokovi.length === 0 ? (
            <p className="text-sm text-[var(--color-moss)]">{t("n8nPraznoTokovi")}</p>
          ) : (
            <ul className="divide-y divide-[var(--color-rule)] text-sm">
              {stanje.tokovi.map((tok) => (
                <li key={tok.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium">{tok.ime}</span>{" "}
                    <span className="text-xs text-[var(--color-moss)]">({tok.id}, {tok.aktiven ? t("n8nAktiven") : t("n8nNeaktiven")})</span>
                  </span>
                  <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => void ukaz({ ukaz: "predlog_zazeni", cilj: tok.id })}>
                    {t("n8nZazeniPredlog")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {stanje.predlogi.length > 0 ? (
            <div className="mt-1">
              <h4 className="text-sm font-semibold">{t("n8nPredlogiNaslov")}</h4>
              <ul className="mt-1 divide-y divide-[var(--color-rule)] text-sm">
                {stanje.predlogi.slice(0, 10).map((p) => (
                  <li key={p.id} className="py-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-medium">{p.imeToka}</span>
                      <span className="text-xs text-[var(--color-moss)]">{p.stanje}</span>
                      <span className="ml-auto text-xs tabular-nums text-[var(--color-brass)]">{ura(p.ustvarjeno)}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--color-moss)]">{p.rezultat ?? p.povzetek}</p>
                    {p.stanje === "caka" ? (
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => void ukaz({ ukaz: "potrdi", id: p.id, zgostitev: p.zgostitev, podobne: p.vrsta === "zazeni" && podobne })}>
                          {t("n8nPotrdi")}
                        </button>
                        {p.vrsta === "zazeni" ? <PodobneIzbira id={`podobne-n8n-${p.id}`} izbrano={podobne} onIzbira={setPodobne} onemogoceno={zaposlen} /> : null}
                        <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => void ukaz({ ukaz: "odkloni", id: p.id })}>
                          {t("n8nOdkloni")}
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** Kartica ponavljajocih rutin in proaktivnih pregledov (po vzoru CopilotKit/OpenBot in OpenDuet). */
export function RutineKartica({
  stanje,
  zaposlen,
  napaka,
  onUkaz,
}: {
  stanje: StanjeRutin | null;
  zaposlen: boolean;
  napaka: string;
  onUkaz: (u: Record<string, unknown>) => Promise<boolean>;
}) {
  const en = jezikVmesnika() === "en";
  const seznam: Rutina[] = stanje?.rutine ?? [];
  return (
    <div className="lina-kartica min-w-0">
      <h2 className="text-base font-semibold text-[var(--color-ink)]"><Ikona ime="racunalnik" /> {t2("rutNaslov")}</h2>
      <p className="text-sm text-[var(--color-moss)]">{t2("rutPodnaslov")}</p>
      {napaka ? <p role="alert" className="mt-2 text-sm text-[var(--color-signal)]">{napaka}</p> : null}
      {seznam.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--color-moss)]">{t2("rutPrazno")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-[var(--color-rule)]">
          {seznam.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-sm text-[var(--color-ink)]">{r.ime}</span>
                <span className="rounded-full border border-[var(--color-rule)] px-2 py-0.5 text-xs text-[var(--color-moss)]">
                  {en ? r.urnik.opisEn : r.urnik.opisSl}
                </span>
                <span className="rounded-full border border-[var(--color-rule)] px-2 py-0.5 text-xs text-[var(--color-ink)]">
                  {r.samoPovej ? t2("rutSamoPovej") : t2("rutIzvedi")}
                </span>
                <span className="ml-auto text-xs text-[var(--color-moss)]">
                  {r.vklopljena ? t2("rutVklopljena") : t2("rutPavza")}
                </span>
              </div>
              <p className="whitespace-pre-wrap break-words text-xs text-[var(--color-moss)]">{r.navodilo}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--color-moss)]">
                <span>{t2("rutNaslednjiTek")} {datumInUra(new Date(r.naslednjiTek))}</span>
                {r.zadnjiTek ? (
                  <span>
                    {t2("rutZadnjiTek")} {datumInUra(new Date(r.zadnjiTek.ob))} ·{" "}
                    {r.zadnjiTek.izid === "uspeh" ? t2("rutStanjeUspeh") : r.zadnjiTek.izid === "tece" ? t2("rutStanjeTece") : t2("rutStanjeNapaka")}
                    {r.zadnjiTek.nalogaId ? ` (${t2("rutOdpriNalogo")} ${r.zadnjiTek.nalogaId})` : ""}
                  </span>
                ) : null}
              </div>
              {r.zadnjiTek?.povzetek ? (
                <p className="whitespace-pre-wrap break-words rounded-lg border border-[var(--color-rule)] p-2 text-xs text-[var(--color-ink)]">{r.zadnjiTek.povzetek}</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={zaposlen} className="lina-gumb-majhen"
                  onClick={() => void onUkaz({ vrsta: "zazeni-zdaj", id: r.id })}>
                  {t2("rutZazeni")}
                </button>
                <button type="button" disabled={zaposlen} className="lina-gumb-majhen"
                  onClick={() => void onUkaz({ vrsta: "preklopi", id: r.id, vklopljena: !r.vklopljena })}>
                  {r.vklopljena ? t2("rutPavziraj") : t2("rutVklopi")}
                </button>
                <button type="button" disabled={zaposlen} className="lina-gumb-majhen"
                  onClick={() => void onUkaz({ vrsta: "izbrisi", id: r.id })}>
                  {t2("rutIzbrisi")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Slack: eno polje (Bot Token ali Webhook URL); poverilnica je sifrirana na strezniku in se v vmesniku nikoli ne prikaze. */
export function SlackKartica() {
  const [stanje, setStanje] = useState<{ povezan: boolean; nacin: "bot" | "webhook" | null; ekipa: string | null } | null>(null);
  const [nalagam, setNalagam] = useState(true);
  const [napakaNalaganja, setNapakaNalaganja] = useState(false);
  const [vnos, setVnos] = useState("");
  const [napaka, setNapaka] = useState("");
  const [zaposlen, setZaposlen] = useState(false);
  const spremembaRef = useRef(0);
  const osveziStanje = () => {
    const gen = spremembaRef.current;
    setNalagam(true);
    setNapakaNalaganja(false);
    void stanjeSlackFn()
      .then((s) => {
        if (spremembaRef.current === gen) setStanje(s);
      })
      .catch(() => {
        if (spremembaRef.current === gen) setNapakaNalaganja(true);
      })
      .finally(() => {
        if (spremembaRef.current === gen) setNalagam(false);
      });
  };
  useEffect(() => {
    osveziStanje();
  }, []);
  async function poveži() {
    spremembaRef.current += 1;
    setNapaka("");
    setZaposlen(true);
    try {
      setStanje(await poveziSlackFn({ data: { vnos } }));
      setVnos("");
    } catch (e) {
      setNapaka(e instanceof Error && e.message ? e.message : t2("slkNapaka"));
    } finally {
      setZaposlen(false);
      setNalagam(false);
    }
  }
  async function pozabi() {
    spremembaRef.current += 1;
    setZaposlen(true);
    try {
      setStanje(await pozabiSlackFn());
    } catch {
      setNapaka(t2("slkNapaka"));
    } finally {
      setZaposlen(false);
      setNalagam(false);
    }
  }
  return (
    <div className="lina-kartica min-w-0">
      <h3><Ikona ime="racunalnik" /> {t2("slkNaslov")}</h3>
      <p className="text-sm text-[var(--color-moss)]">{t2("slkOpis")}</p>
      {napakaNalaganja ? (
        <div className="mt-3 flex items-center gap-2">
          <p className="text-sm text-[var(--color-signal)]">{t2("slkNapaka")}</p>
          <button type="button" className="lina-gumb-majhen" onClick={osveziStanje}>{t2("poskusiZnova")}</button>
        </div>
      ) : stanje?.povezan ? (
        <div className="mt-3 flex flex-col gap-2">
          <p className="text-sm text-[var(--color-ink)]">
            {t2("slkPovezan")} · {stanje.nacin === "bot" ? t2("slkNacinBot") : t2("slkNacinWebhook")}{stanje.ekipa ? ` · ${stanje.ekipa}` : ""}
          </p>
          <button type="button" disabled={zaposlen} className="lina-gumb-majhen self-start" onClick={() => void pozabi()}>{t2("slkPozabiGumb")}</button>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          <label className="grid gap-1 text-sm" htmlFor="slack-vnos">
            {t2("slkNiPovezan")}
            <input id="slack-vnos" type="password" autoComplete="off" spellCheck={false} value={vnos} onChange={(e) => setVnos(e.target.value)} maxLength={300} placeholder={t2("slkNamig")} className={POLJE} disabled={nalagam || zaposlen} />
          </label>
          <button type="button" disabled={nalagam || zaposlen || !vnos.trim()} className="rounded-full bg-[var(--color-ink-fill)] px-4 py-1.5 text-sm text-[var(--lina2-na-polnilu)] self-start disabled:opacity-50" onClick={() => void poveži()}>
            {zaposlen ? t2("slkPovezujem") : t2("slkPoveziGumb")}
          </button>
        </div>
      )}
      {napaka ? <p role="alert" className="mt-2 text-sm text-[var(--color-signal)]">{napaka}</p> : null}
    </div>
  );
}

const JEZIKI_KODE = ["TypeScript", "JavaScript", "Python", "SQL", "Bash", "CSS / Tailwind", "C++"] as const;
const AKCIJE_KODE: ReadonlyArray<{ id: string; oznaka: Beseda2; navodilo: string }> = [
  { id: "debug", oznaka: "analizaAkcijaDebug", navodilo: "Najdi vzrok napake v tej kodi, kratko razloži vzrok in predlagaj popravljeno kodo." },
  { id: "refactor", oznaka: "analizaAkcijaRefaktor", navodilo: "Poenostavi in refaktoriraj to kodo za boljšo berljivost in vzdrževanje brez spremembe delovanja." },
  { id: "explain", oznaka: "analizaAkcijaRazlozi", navodilo: "Jasno in jedrnato razloži, kaj počne ta koda in na katere robne primere je treba paziti." },
  { id: "tests", oznaka: "analizaAkcijaTesti", navodilo: "Napiši enotske preizkuse za to kodo (vključno z robnimi primeri)." },
];

/** Daljsi cilj orkestrator zavrne (NAJVEC_ZNAKOV_CILJA). */
const NAJVEC_CILJA = 4000;

/** Hitra analiza kode (po vzoru Taje): prilepi odsek kode in napako ter z enim klikom sproži orkestrator. */
export function HitraAnalizaKodeKartica({ onZazeni }: { onZazeni: (cilj: string) => Promise<void> }) {
  const [jezik, setJezik] = useState<string>("TypeScript");
  const [akcija, setAkcija] = useState<string>("debug");
  const [koda, setKoda] = useState("");
  const [napakaBesedilo, setNapakaBesedilo] = useState("");
  const [zaposlen, setZaposlen] = useState(false);
  const [sporocilo, setSporocilo] = useState("");

  async function poslji(e: FormEvent) {
    e.preventDefault();
    if (!koda.trim() && !napakaBesedilo.trim()) return;
    const izbrana = AKCIJE_KODE.find((a) => a.id === akcija) ?? AKCIJE_KODE[0]!;
    const deli = [
      `${izbrana.navodilo} (Jezik: ${jezik})`,
      koda.trim() ? `\nKoda:\n\`\`\`\n${koda.trim()}\n\`\`\`` : "",
      napakaBesedilo.trim() ? `\nNapaka / izpis:\n${napakaBesedilo.trim()}` : "",
    ].filter(Boolean);
    const odvec = deli.join("\n").length - NAJVEC_CILJA;
    if (odvec > 0) return setSporocilo(t2("analizaKodePredolga").replace("{n}", String(odvec)));
    setZaposlen(true);
    setSporocilo("");
    try {
      await onZazeni(deli.join("\n"));
      setKoda("");
      setNapakaBesedilo("");
      setSporocilo(t2("analizaKodeZagnana"));
    } catch {
      setSporocilo(t2("analizaKodeNapaka"));
    } finally {
      setZaposlen(false);
    }
  }

  return (
    <details className="lina-kartica min-w-0">
      <summary className="cursor-pointer list-none font-medium text-[var(--color-ink)]">
        <span className="inline-flex items-center gap-2"><Ikona ime="racunalnik" /> {t2("analizaKodeNaslov")}</span>
        <span className="ml-2 text-xs font-normal text-[var(--color-moss)]">{t2("analizaKodePodnaslov")}</span>
      </summary>
      <form onSubmit={(e) => void poslji(e)} className="mt-3 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t2("analizaKodeJezik")}
            value={jezik}
            onChange={(e) => setJezik(e.target.value)}
            className="rounded-lg border border-[var(--color-rule)] bg-transparent px-2.5 py-1.5 text-xs"
          >
            {JEZIKI_KODE.map((j) => <option key={j} value={j}>{j}</option>)}
          </select>
          <div className="flex flex-wrap gap-1">
            {AKCIJE_KODE.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setAkcija(a.id)}
                className={akcija === a.id
                  ? "rounded-full bg-[var(--color-ink-fill)] px-3 py-1 text-xs font-medium text-[var(--lina2-na-polnilu)]"
                  : "lina-gumb-majhen text-xs"}
              >
                {t2(a.oznaka)}
              </button>
            ))}
          </div>
        </div>
        <textarea
          value={koda}
          onChange={(e) => setKoda(e.target.value)}
          rows={5}
          placeholder={t2("analizaKodeOdsek")}
          className={`${POLJE} font-mono text-xs`}
        />
        <input
          value={napakaBesedilo}
          onChange={(e) => setNapakaBesedilo(e.target.value)}
          placeholder={t2("analizaKodeNapakaNamig")}
          className={POLJE}
        />
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={zaposlen || (!koda.trim() && !napakaBesedilo.trim())}
            className="rounded-full bg-[var(--color-ink-fill)] px-4 py-1.5 text-sm font-medium text-[var(--lina2-na-polnilu)] disabled:opacity-50"
          >
            {zaposlen ? t2("analizaKodeZaganjam") : t2("analizaKodeGumb")}
          </button>
          {sporocilo ? <span className="text-xs text-[var(--color-moss)]" role="status">{sporocilo}</span> : null}
        </div>
      </form>
    </details>
  );
}
