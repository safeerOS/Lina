import { intervalVidno } from "@/components/vidno-interval.ts";
import { tonFaze } from "./faza-znacka.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { jezikVmesnika, t, type Beseda } from "@/lib/lina/besedila.ts";
import { razveljaviZapisFn, stanjeClaudeNalogFn, stanjeOrkestratorjaFn, ukazOrkestratorjaFn } from "@/lib/lina/functions.ts";
import type { StanjeOrkestratorja } from "@/lib/lina/orkestrator.server.ts";
import { cakaLastnika, stanjeIzFazeOrkestratorja, urediOpravila, type OpraviloNaMizi } from "@/lib/lina/openbot/task-groups.ts";
import { deliRutine, odprtiDeli } from "@/lib/lina/openbot/routine-planner.ts";
import { oblikujPredogledDejanja, ponujaTrajnoDovoljenje } from "@/lib/lina/openbot/standing-rules.ts";
import { stavekDejanja } from "@/lib/lina/stavek-dejanja.ts";
import { datumInUra } from "@/lib/lina/ui-videz.ts";
import { stopnjeDovoljenj } from "@/lib/lina/stopnje-dovoljenj.ts";
import { Ikona } from "./domov.tsx";
import { LininZaslon } from "./linin-zaslon.tsx";
import { sl2, t2, type Beseda2 } from "./besedila.ts";
import { oznakaOrodja } from "./oznake-orodij.ts";
import { PredogledDejanja, useCelaPotrditev, VrataDovoli } from "./potrditev.tsx";
import { GumbIzbrisiSejo, ProjektBlok, ProjektKartica } from "./projekt-kartica.tsx";
import { CakaTebe, MapaNaloge, PopravekSeje } from "./seje.tsx";
import { nadaljevanjeSeje, nalogaNarejena, naslovProjekta, odlocitevSeje, sejaPoId } from "@/lib/lina/seje.ts";
import type { DejanjeAgenta, SkupinaDejanja } from "@/lib/lina/dnevnik-dejanj.ts";

// Z8: brez outline-none; viden fokus ostane globalni obroc iz styles.css
const POLJE = "rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-2 text-sm focus:border-[var(--color-ink)]";
const KONCNE = ["koncano", "ustavljeno", "napaka"];
/** Odlocitev o koraku: najmanj 44 px. */
const DOVOLI = "min-h-[44px] min-w-[44px] rounded-full bg-[var(--color-ink)] px-4 text-sm text-[var(--color-paper)] disabled:opacity-50";
const ODLOCITEV = "lina-gumb-majhen min-h-[44px] min-w-[44px]";

type Naloga = StanjeOrkestratorja["naloge"][number];
/** Strežniška meja dolžine cilja (orkestrator.server.ts). */
const NAJVEC_ZNAKOV_CILJA = 4000;

/** NOVA-1: cilj z izbrano mapo; mapa je v svoji zadnji vrstici, da lastnikov ukaz ostane na začetku. Dovoljenja preverijo orodja. */
export function sestaviCilj(cilj: string, mapa: string, pripis = t2("orkMapaPripis")): string {
  // pot s presledkom v narekovajih, sicer jo izluciPoti odreze pri presledku
  return mapa ? `${cilj.trim()}\n\n${pripis} ${/\s/.test(mapa) ? `"${mapa}"` : mapa}` : cilj;
}

/** Seja, ki jo je odprl ukaz (nova naloga ali popravek naloge brez projekta); drugi ukazi seje ne zamenjajo. */
export function novaSejaPoUkazu(vrsta: unknown, prej: ReadonlyArray<Pick<Naloga, "id">>, potem: ReadonlyArray<Pick<Naloga, "id" | "zacetek">>): string | null {
  if (vrsta !== "nova" && vrsta !== "popravek") return null;
  return potem.filter((x) => !prej.some((y) => y.id === x.id)).sort((x, y) => y.zacetek.localeCompare(x.zacetek))[0]?.id ?? null;
}

export type FilterOrkestratorja = "vse" | "cakajoce" | "aktivnost";

function urediNalogePoPrioriteti(naloge: readonly Naloga[]): Naloga[] {
  const opravila: OpraviloNaMizi<Naloga>[] = naloge.map((n) => ({
    id: n.id,
    naslov: n.cilj,
    stanje: stanjeIzFazeOrkestratorja(n.faza, n.nepreverjeno),
    posodobljeno: n.zacetek,
    vir: "orkestrator",
    podatki: n,
  }));
  return urediOpravila(opravila).map((o) => o.podatki);
}

/**
 * Orkestrator (OpenBot/OpenDuet delovna miza): zdruzene naloge z enotnim redosledom (Caka tebe -> V teku -> Koncano),
 * 4-stopenjsko odobritvijo (Dovoli enkrat / Za to nalogo / Vedno v mapi / Zavrni), prevzemom (Prevzemi sam / Predaj nazaj)
 * in zivim seznamom korakov ter dnevnikom dejanj.
 */
export function OrkestratorKartica({
  filter = "vse",
  brezObrazca = false,
  naslov,
  opis,
  praznoBesedilo,
  zunanjeStanje,
  onStanje,
  samo,
  onSeja,
  sStikali = false,
  brezSeznama = false,
  brezZunanjeKode = false,
  samoZunanjaKoda = false,
}: {
  /** Z11: v pogledu Naloge je »Zunanja koda« v zavihku Orodja, ne pod obrazcem. */
  brezZunanjeKode?: boolean;
  /** Z11: samo kartica »Zunanja koda« (zavihek Orodja). */
  samoZunanjaKoda?: boolean;
  filter?: FilterOrkestratorja;
  brezObrazca?: boolean;
  naslov?: string;
  opis?: string;
  praznoBesedilo?: string;
  zunanjeStanje?: StanjeOrkestratorja | null;
  onStanje?: (st: StanjeOrkestratorja) => void;
  /** Pogled ene seje: samo ta naloga ali projekt, brez glave in obrazca, z okvirjem »Čaka tebe« na vrhu. */
  samo?: string;
  /** Nova naloga in popravek naloge brez projekta začneta novo nalogo: pogled sej naj izbere njeno sejo. */
  onSeja?: (id: string) => void;
  /** V pogledu seje pokaže še stikalo Turbo. */
  sStikali?: boolean;
  /** Samo obrazec za novo nalogo (seznam je v stolpcu sej). */
  brezSeznama?: boolean;
} = {}) {
  const [notranje, setNotranje] = useState<StanjeOrkestratorja | null>(null);
  const st = zunanjeStanje !== undefined ? zunanjeStanje : notranje;
  const [cilj, setCilj] = useState("");
  const [mapa, setMapa] = useState("");
  const [mape, setMape] = useState<string[]>([]);
  const [zkVir, setZkVir] = useState<"zip" | "github">("zip");
  const [zkPot, setZkPot] = useState("");
  const [zkUrl, setZkUrl] = useState("");
  const [zkNavodilo, setZkNavodilo] = useState("");
  const [napaka, setNapaka] = useState("");
  const [zaposlen, setZaposlen] = useState(false);
  const osvezi = useCallback(() => {
    void stanjeOrkestratorjaFn().then((s) => {
      setNotranje(s);
      onStanje?.(s);
    }).catch(() => undefined);
  }, [onStanje]);
  useEffect(() => {
    if (zunanjeStanje === undefined) osvezi();
  }, [osvezi, zunanjeStanje]);
  const dejavno = !!st?.naloge.some((n) => !KONCNE.includes(n.faza) && !n.nepreverjeno);
  useEffect(() => {
    if (zunanjeStanje !== undefined) return;
    return intervalVidno(osvezi, dejavno ? 2000 : 30_000);
  }, [dejavno, osvezi, zunanjeStanje]);

  // seznam dovoljenih map samo za obrazec in samo enkrat (stanje agentov je drago branje); brez njega Lina mapo izbere sama
  const obrazec = !!st?.vklopljen && !brezObrazca && !samo && !samoZunanjaKoda;
  useEffect(() => {
    if (obrazec) void stanjeClaudeNalogFn().then((s) => { setMape(s.mape); setMapa((m) => (s.mape.includes(m) ? m : "")); }).catch(() => undefined);
  }, [obrazec]);

  async function ukaz(u: Record<string, unknown>): Promise<boolean> {
    setNapaka("");
    setZaposlen(true);
    try {
      const r = await ukazOrkestratorjaFn({ data: { ukaz: u } });
      if (r.ok) {
        setNotranje(r.stanje);
        onStanje?.(r.stanje);
        const nova = novaSejaPoUkazu(u.vrsta, st?.naloge ?? [], r.stanje.naloge);
        if (nova) onSeja?.(nova);
        return true;
      }
      setNapaka(r.razlog === "izklopljeno" ? t("orkIzklopljeno") : r.razlog === "geslo" ? t("vaGeslo") : t("orkNapaka"));
      osvezi();
      return false;
    } catch {
      setNapaka(t("orkNapaka"));
      return false;
    } finally {
      setZaposlen(false);
    }
  }

  if (!st) return null;
  const urejene = urediNalogePoPrioriteti(st.naloge).filter((n) => {
    const vrsta = stanjeIzFazeOrkestratorja(n.faza, n.nepreverjeno);
    if (filter === "cakajoce") return cakaLastnika(vrsta) || n.odlozene.length > 0;
    if (filter === "aktivnost") return !cakaLastnika(vrsta) && n.odlozene.length === 0;
    return true;
  });
  // projekt brez žive naloge (listina čaka potrditev ali je delo zastalo) nima kartice naloge, zato dobi svojo med čakajočimi;
  // projekt z nalogo se pokaže v kartici te naloge (en seznam, ne dva)
  const projekti = st.projekti ?? [];
  const samostojni = filter === "aktivnost" ? [] : projekti.filter((p) => p.faza === "cakam-listino" || (p.zastal && !st.naloge.some((n) => n.id === p.naloga)));
  if (samo) {
    const { n, p } = sejaPoId(st, samo);
    const odlocitev = odlocitevSeje(n, p);
    const popravek = nadaljevanjeSeje(n, p);
    // odločitev, ki jo ponuja okvir »Čaka tebe«, kartica spodaj ne ponudi še enkrat
    const zgoraj = odlocitev === "listina" || odlocitev === "nadaljuj";
    return (
      <div className="flex min-w-0 flex-col gap-5">
        {st.indeksObnovljen ? <p role="note" className="text-sm text-[var(--color-signal)]">{t("orkIndeksObnovljen")}</p> : null}
        {napaka ? <p role="alert" className="text-sm text-[var(--color-signal)]">{napaka}</p> : null}
        {odlocitev ? <CakaTebe odlocitev={odlocitev} n={n} p={p} zaposlen={zaposlen} onUkaz={ukaz} /> : null}
        {n || p ? (
          <ul className="flex flex-col [&>li]:rounded-none [&>li]:border-0 [&>li]:p-0 [&>li>div:first-child>p]:text-base [&>li>div:first-child>p]:font-semibold">
            {n ? <NalogaOrk key={n.id} n={n} projekt={p} zaposlen={zaposlen} onUkaz={ukaz} brezOdlocitve={zgoraj} /> : <ProjektKartica p={p!} zaposlen={zaposlen} onUkaz={ukaz} brezOdlocitve={zgoraj} />}
          </ul>
        ) : <p className="text-sm text-[var(--color-moss)]">{t2("sejeNiVec")}</p>}
        {p?.delovnaMapa ? <MapaNaloge key={p.id} projekt={p.id} /> : null}
        {popravek ? <PopravekSeje key={p?.id ?? n?.id} vrsta={popravek} n={n} p={p} zaposlen={zaposlen} onUkaz={ukaz} /> : null}
        {sStikali ? (
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={st.turbo} disabled={zaposlen} onChange={(e) => void ukaz({ vrsta: "turbo", vklop: e.target.checked })} />
            <span><span className="font-medium">{t2("turboNaslov")}</span><span className="block text-xs text-[var(--color-moss)]">{t2("turboOpis")}</span></span>
          </label>
        ) : null}
        {sStikali ? (
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={st.brezOmejitve === true} disabled={zaposlen} onChange={(e) => void ukaz({ vrsta: "brez-omejitve", vklop: e.target.checked })} />
            <span><span className="font-medium">{t2("brezOmejitveNaslov")}</span><span className="block text-xs text-[var(--color-moss)]">{t2("brezOmejitveOpis")}</span></span>
          </label>
        ) : null}
        {sStikali ? (
          <section className="text-sm">
            <h3 className="text-sm font-medium">{t2("dovNaslov")}</h3>
            <ul className="mt-1 flex flex-col gap-0.5">
              {stopnjeDovoljenj({ turbo: st.turbo }).map((d) => (
                <li key={d.kljuc} className="flex justify-between gap-3">
                  <span>{t2(d.kljuc === "samodejno" ? "dovSamodejno" : d.kljuc === "omejeno" ? "dovOmejeno" : "dovPotrditev")}</span>
                  <span className={d.stanje === "potrditev" ? "shrink-0 text-right font-medium" : "shrink-0 text-right text-[var(--color-moss)]"}><span className="sr-only">: </span>{t2(d.stanje === "samodejno" ? "dovStanjeSamodejno" : d.stanje === "turbo" ? "dovStanjeTurbo" : "dovStanjePotrditev")}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    );
  }
  const zunanjaKoda = (
          <details open={samoZunanjaKoda || undefined} className="mt-3 rounded-xl border border-[var(--color-rule)] p-3 text-sm">
            <summary className="cursor-pointer font-medium text-[var(--color-ink)]">
              {t("zkNaslov")}
            </summary>
            <p className="mt-1 text-xs text-[var(--color-moss)]">{t("zkOpis")}</p>
            <div className="mt-2 flex flex-col gap-2">
              <div className="flex gap-4 text-xs">
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="zk-vir"
                    value="zip"
                    checked={zkVir === "zip"}
                    onChange={() => setZkVir("zip")}
                  />
                  <span>{t("zkVirZip")}</span>
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="zk-vir"
                    value="github"
                    checked={zkVir === "github"}
                    onChange={() => setZkVir("github")}
                  />
                  <span>{t("zkVirGithub")}</span>
                </label>
              </div>
              {zkVir === "zip" ? (
                <label className="grid gap-1 text-xs" htmlFor="zk-pot">
                  {t("zkPot")}
                  <input
                    id="zk-pot"
                    type="text"
                    value={zkPot}
                    onChange={(e) => setZkPot(e.target.value)}
                    placeholder={t2("orkProjektZip")}
                    className={POLJE}
                  />
                </label>
              ) : (
                <label className="grid gap-1 text-xs" htmlFor="zk-github">
                  {t("zkGithubUrl")}
                  <input
                    id="zk-github"
                    type="text"
                    value={zkUrl}
                    onChange={(e) => setZkUrl(e.target.value)}
                    placeholder="https://github.com/lastnik/repo"
                    className={POLJE}
                  />
                </label>
              )}
              <label className="grid gap-1 text-xs" htmlFor="zk-navodilo">
                {t("zkNavodilo")}
                <input
                  id="zk-navodilo"
                  type="text"
                  value={zkNavodilo}
                  onChange={(e) => setZkNavodilo(e.target.value)}
                  placeholder={t2("orkNamigCilja")}
                  className={POLJE}
                />
              </label>
              <button
                type="button"
                disabled={zaposlen || (zkVir === "zip" ? !zkPot.trim() : !zkUrl.trim())}
                onClick={() => {
                  const virPodatek = zkVir === "zip" ? zkPot.trim() : zkUrl.trim();
                  const ciljNaloge = `Zunanja koda (${virPodatek}): ${zkNavodilo.trim() || sl2.orkNamigCilja}`;
                  void ukaz({ vrsta: "nova", cilj: ciljNaloge }).then((ok) => {
                    if (ok) {
                      setZkPot("");
                      setZkUrl("");
                      setZkNavodilo("");
                    }
                  });
                }}
                className="lina-gumb-majhen self-start"
              >
                {t("zkNalozi")}
              </button>
            </div>
          </details>
  );
  if (samoZunanjaKoda) return st.vklopljen ? <div className="lina-kartica min-w-0">{zunanjaKoda}</div> : null;
  // Z11: Turbo in Linin zaslon v eni vrstici pod obrazcem (en vnosni obrazec je na vrhu)
  const stikala = (
    <div className="mt-3 flex flex-wrap items-start gap-x-6 gap-y-2" data-stikala-nalog="">
      <label className="flex cursor-pointer items-start gap-2 text-sm" title={t2("turboOpis")}>
        <input type="checkbox" className="mt-0.5" checked={st.turbo} disabled={zaposlen} onChange={(e) => void ukaz({ vrsta: "turbo", vklop: e.target.checked })} />
        <span><strong>{t2("turboNaslov")}</strong><span className="sr-only"> — {t2("turboOpis")}</span></span>
      </label>
      <label className="flex cursor-pointer items-start gap-2 text-sm" title={t2("brezOmejitveOpis")}>
        <input type="checkbox" className="mt-0.5" checked={st.brezOmejitve === true} disabled={zaposlen} onChange={(e) => void ukaz({ vrsta: "brez-omejitve", vklop: e.target.checked })} />
        <span><strong>{t2("brezOmejitveNaslov")}</strong>{st.brezOmejitve ? <span className="block text-xs text-[var(--color-moss)]">{t2("brezOmejitveVklopljeno")}</span> : null}<span className="sr-only"> — {t2("brezOmejitveOpis")}</span></span>
      </label>
      <LininZaslon />
    </div>
  );
  return (
    <div className="lina-kartica min-w-0">
      <h3><Ikona ime="racunalnik" /> {naslov ?? t("orkNaslov")}</h3>
      <p className="text-sm text-[var(--color-moss)]">{opis ?? (st.vklopljen ? t("orkNamig") : t("orkIzklopljeno"))}</p>
      {st.indeksObnovljen ? <p role="note" className="mt-2 text-sm text-[var(--color-signal)]">{t("orkIndeksObnovljen")}</p> : null}
      {st.vklopljen && !brezObrazca ? null : stikala}
      {st.vklopljen && !brezObrazca ? (
        <>
          <form
            className="mt-3 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (cilj.trim()) void ukaz({ vrsta: "nova", cilj: sestaviCilj(cilj, mapa) }).then((ok) => ok && setCilj(""));
            }}
          >
            <label className="grid gap-1 text-sm" htmlFor="ork-cilj">
              {t("orkNovaNamig")}
              <textarea id="ork-cilj" value={cilj} onChange={(e) => setCilj(e.target.value)} rows={2} maxLength={NAJVEC_ZNAKOV_CILJA - Math.max(0, ...mape.map((m) => sestaviCilj("", m).length))} className={POLJE} />
            </label>
            <label className="grid gap-1 text-sm" htmlFor="ork-mapa">
              {t2("orkMapa")}
              <select id="ork-mapa" value={mapa} onChange={(e) => setMapa(e.target.value)} aria-describedby="ork-mapa-namig" className={`${POLJE} w-full min-w-0`}>
                <option value="">{t2("orkMapaSama")}</option>
                {mape.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            <p id="ork-mapa-namig" className="text-xs text-[var(--color-moss)]">{t2("orkMapaNamig")}</p>
            <button type="submit" disabled={zaposlen || !cilj.trim()} className="lina-gumb-majhen self-start">{t("orkZacni")}</button>
          </form>
          {stikala}

          {brezZunanjeKode ? null : zunanjaKoda}
        </>
      ) : null}
      {napaka ? <p role="alert" className="mt-2 text-sm text-[var(--color-signal)]">{napaka}</p> : null}
      {brezSeznama ? null : urejene.length === 0 && samostojni.length === 0 ? <p className="mt-3 text-sm text-[var(--color-moss)]">{praznoBesedilo ?? t("orkPrazno")}</p> : (
        <ul className="mt-3 flex flex-col gap-3">
          {samostojni.map((p) => <ProjektKartica key={p.id} p={p} zaposlen={zaposlen} onUkaz={ukaz} />)}
          {urejene.map((n) => <NalogaOrk key={n.id} n={n} projekt={projekti.find((p) => p.id === n.projekt) ?? null} zaposlen={zaposlen} onUkaz={ukaz} />)}
        </ul>
      )}
    </div>
  );
}

/** C2: en izrecen »Dovoli branje za to nalogo«; namig pove obseg (tudi bralniku zaslona). */
function GumbBranja({ zaposlen, naKlik }: { zaposlen: boolean; naKlik: () => void }) {
  return (
    <button type="button" disabled={zaposlen} className={ODLOCITEV} title={t2("orkDovoliBranjeNamig")} aria-description={t2("orkDovoliBranjeNamig")} onClick={naKlik}>
      {t2("orkDovoliBranje")}
    </button>
  );
}

/** Odlozen korak: svoj predogled, svoje branje, svoja odlocitev. */
function OdlozenKorak({ d, naloga, idOdlocitve, ukazi, zaposlen, onUkaz }: { d: Naloga["odlozene"][number]; naloga: string; idOdlocitve?: string; ukazi: boolean; zaposlen: boolean; onUkaz: (u: Record<string, unknown>) => Promise<boolean> }) {
  const opis = d.predogled || d.orodje;
  const zaDovoli = ukazi && !d.odrezano;
  const p = useCelaPotrditev({ zeton: d.zgostitev, opis }, zaDovoli);
  const jezik = jezikVmesnika() === "en" ? "en" : "sl";
  const stavek = stavekDejanja(d.orodje, d.predogled, jezik);
  return (
    <div id={idOdlocitve} tabIndex={-1} className="mt-2 rounded-lg border border-[var(--color-rule)] p-2">
      <p className="text-sm">{t("orkOdlozeno")}: {oznakaOrodja(d.orodje)} <ImeOrodja ime={d.orodje} /></p>
      {stavek ? <p className="mt-1 break-words text-sm font-medium">{stavek}</p> : null}
      <PredogledDejanja p={p} besedilo={opis} meri={zaDovoli} pred={oblikujPredogledDejanja(d.orodje, d.predogled, jezik).podrobnosti} />
      {ukazi ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {zaDovoli ? (
            <VrataDovoli celo={p.celo}>
              <button type="button" disabled={zaposlen} className={DOVOLI}
                onClick={() => void onUkaz({ vrsta: "potrdi", id: naloga, vprasanjeId: d.vprasanjeId, zgostitev: d.zgostitev })}>
                {t("vaDovoli")}
              </button>
              {d.branje ? <GumbBranja zaposlen={zaposlen} naKlik={() => void onUkaz({ vrsta: "dovoli-branje", id: naloga, vprasanjeId: d.vprasanjeId, zgostitev: d.zgostitev })} /> : null}
            </VrataDovoli>
          ) : null}
          <button type="button" disabled={zaposlen} className={ODLOCITEV}
            onClick={() => void onUkaz({ vrsta: "zavrni", id: naloga, vprasanjeId: d.vprasanjeId, zgostitev: d.zgostitev })}>
            {t("orkZavrni")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function NalogaOrk({ n, projekt, zaposlen, onUkaz, brezOdlocitve = false }: { n: Naloga; projekt: StanjeOrkestratorja["projekti"][number] | null; zaposlen: boolean; onUkaz: (u: Record<string, unknown>) => Promise<boolean>; brezOdlocitve?: boolean }) {
  const [odgovor, setOdgovor] = useState("");
  const jezik = jezikVmesnika() === "en" ? "en" : "sl";
  // naloga 14 N3: nepreverjena naloga je samo za branje (brez ustavi/odgovor/potrdi), izbris mozen
  const tece = !KONCNE.includes(n.faza) && !n.nepreverjeno;
  const ukazi = !n.nepreverjeno;
  const deli = deliRutine(n.cilj);
  const idKorakov = `koraki-${n.id}`;
  const odprti = deli.length >= 2 ? odprtiDeli(deli, n.odgovor ?? "") : [];
  const opravljenih = deli.length - odprti.length;
  const predogled = n.potrditev ? oblikujPredogledDejanja(n.cakanje?.orodje ?? "", n.potrditev.predogled, jezik) : null;
  const stavek = n.potrditev ? stavekDejanja(n.cakanje?.orodje ?? "", n.potrditev.predogled, jezik) : null;
  const dovoliTrajno = n.potrditev
    ? ponujaTrajnoDovoljenje({
        orodje: n.cakanje?.orodje,
        besedilo: n.potrditev.predogled,
        okuzeno: n.okuzeno,
        predaja: n.faza === "caka-lastnika",
      })
    : false;
  // isto vprasanje je hkrati na kartici vprasanj (VrsticaVprasanja): »Dovoli« tudi tu sele po celem predogledu
  const caka = ukazi && n.faza === "caka-potrditev" && n.potrditev;
  const opis = n.potrditev?.predogled || n.cakanje?.orodje || "";
  const branje = useCelaPotrditev(n.potrditev ? { zeton: n.potrditev.zgostitev, opis } : undefined, !!caka && !caka.odrezano);
  const neuspela = n.faza === "koncano" && !nalogaNarejena(n);
  const ton = neuspela ? "napaka" : tonFaze(n.faza);
  return (
    <li className="rounded-xl border border-[var(--color-rule)] p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {/* naloga projekta ima tehnični cilj (»PROJEKT p-…«): lastnik vidi svoj cilj */}
        <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm font-medium">{projekt ? naslovProjekta(projekt) : n.cilj}</p>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink)]">
          {ton === "koncano" ? (
            <span aria-hidden className="text-[var(--color-moss)]">✓</span>
          ) : (
            <span
              aria-hidden
              className={`inline-block h-2 w-2 rounded-full ${ton === "dela" ? "animate-pulse motion-reduce:animate-none bg-[var(--color-moss)]" : ton === "caka" ? "bg-[var(--color-brass)]" : ton === "napaka" ? "bg-[var(--color-signal)]" : "bg-[var(--color-rule)]"}`}
            />
          )}
          {n.faza === "caka-lastnika" ? t2("orkCakaLastnika") : neuspela ? t2("dnevnikNiNarejeno") : t(`orkF${n.faza}` as Beseda)}
        </span>
      </div>
      <details className="mt-1 text-xs text-[var(--color-moss)]">
        <summary className="cursor-pointer">{datumInUra(new Date(n.zacetek))} · {t("uiPodrobnosti")}</summary>
        <p className="mt-1">
          {t("orkKoraki")}: {n.koraki}/{n.proracun.najvecKorakov > 0 ? n.proracun.najvecKorakov : "∞"} · {t("orkPoraba")}: {n.poraba.vhod + n.poraba.izhod} {t("orkZetonov")}
          {n.poraba.ocenjeno ? ` (${t("orkOcena")})` : ""}
        </p>
      </details>
      {/* stanje korakov je znano samo iz vrstic »Korak N: opravljeno« v odgovoru; brez njih okvir ne trdi »0/3, odprto« */}
      {deli.length >= 2 && opravljenih > 0 ? (
        <div className="mt-2 rounded-lg border border-[var(--color-rule)] px-2.5 py-2 text-xs">
          <p id={`${idKorakov}-naslov`} className="font-medium text-[var(--color-ink)]">
            {t2("orkKorakiOdprti").replace("{done}", String(opravljenih)).replace("{total}", String(deli.length))}
          </p>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={deli.length}
            aria-valuenow={opravljenih}
            aria-valuetext={`${opravljenih} / ${deli.length}`}
            aria-labelledby={`${idKorakov}-naslov`}
            className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-rule)]"
          >
            <div className="h-full rounded-full bg-[var(--color-moss)] motion-safe:transition-[width]" style={{ width: `${Math.round((opravljenih / deli.length) * 100)}%` }} />
          </div>
          <ul className="mt-1 grid gap-1 text-[var(--color-moss)]">
            {deli.map((korak, idx) => {
              const jeOdprt = odprti.some((o) => o.stevilka === idx + 1);
              return (
                <li key={idx} className="flex items-center gap-1.5">
                  <span className="font-semibold">{idx + 1}.</span>
                  <span className="min-w-0 flex-1 break-words">{korak}</span>
                  <span>({jeOdprt ? t2("orkKorakOdprt") : t2("orkKorakOpravljen")})</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {projekt && !n.nepreverjeno ? <ProjektBlok p={projekt} zaposlen={zaposlen} onUkaz={projekt.naloga === n.id ? onUkaz : undefined} brezOdlocitve={brezOdlocitve} /> : null}
      {n.okuzeno ? <p className="mt-1 text-xs text-[var(--color-signal)]">{t("orkOkuzeno")}</p> : null}
      {n.nepreverjeno ? <p className="mt-1 text-xs text-[var(--color-signal)]">{t("orkNepreverjeno")}</p> : null}
      <ol className="mt-2 max-h-64 overflow-auto text-xs" aria-live="polite">
        {n.dogodki.filter((d) => d.vrsta !== "korak-zacet" || d.orodje).slice(-30).map((d) => (
          <li key={d.st} className={d.vrsta === "vmesno" || d.vrsta === "nacrt" ? "font-medium" : "text-[var(--color-moss)]"}>
            {d.orodje ? `${d.orodje}: ` : ""}{d.besedilo}
          </li>
        ))}
      </ol>
      <DnevnikDejanj dejanja={n.dejanja} izpuscenih={n.dejanjIzpuscenih} />
      {n.potrditev ? (
        <div id={`ork-odl-${n.id}`} tabIndex={-1} className="mt-2 rounded-lg border border-[var(--color-rule)] p-2">
          <p className="text-sm">{n.faza === "caka-lastnika" ? t("orkCakaLastnika") : t("orkCakaPotrditev")}: {n.cakanje ? <>{oznakaOrodja(n.cakanje.orodje)} <ImeOrodja ime={n.cakanje.orodje} /></> : null}</p>
          {stavek ? <p className="mt-1 break-words text-sm font-medium">{stavek}</p> : null}
          <PredogledDejanja p={branje} besedilo={opis} meri={!!caka && !caka.odrezano} pred={predogled?.podrobnosti} />
        </div>
      ) : null}
      {/* brez tekoče potrditve gumb »Čaka tebe« pripelje na prvi odloženi korak */}
      {n.odlozene.map((d, i) => <OdlozenKorak key={d.vprasanjeId} d={d} naloga={n.id} idOdlocitve={!n.potrditev && i === 0 ? `ork-odl-${n.id}` : undefined} ukazi={ukazi} zaposlen={zaposlen} onUkaz={onUkaz} />)}
      {ukazi && n.faza === "caka-pomocnika" ? <p className="mt-2 text-sm">{t("orkCakaPomocnika")}</p> : null}
      {n.odgovor ? (
        <div className="mt-2">
          <p className="text-sm font-medium">{t("orkOdgovor")}</p>
          <p className="whitespace-pre-wrap break-words text-sm">{n.odgovor}</p>
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        {caka ? (
          <>
            {caka.odrezano ? null : (
              <VrataDovoli celo={branje.celo}>
                <button type="button" disabled={zaposlen} className={DOVOLI}
                  onClick={() => void onUkaz({ vrsta: "odobri-pravilo", id: n.id, vprasanjeId: caka.vprasanjeId, zgostitev: caka.zgostitev, nacin: "enkrat" })}>
                  {t2("orkDovoliEnkrat")}
                </button>
                {caka.branje ? <GumbBranja zaposlen={zaposlen} naKlik={() => void onUkaz({ vrsta: "dovoli-branje", id: n.id, vprasanjeId: caka.vprasanjeId, zgostitev: caka.zgostitev })} /> : null}
                {dovoliTrajno ? (
                  <button type="button" disabled={zaposlen} className={ODLOCITEV}
                    onClick={() => void onUkaz({ vrsta: "odobri-pravilo", id: n.id, vprasanjeId: caka.vprasanjeId, zgostitev: caka.zgostitev, nacin: "naloga" })}>
                    {t2("orkZaToNalogo")}
                  </button>
                ) : null}
                {dovoliTrajno && predogled?.pot ? (
                  <button type="button" disabled={zaposlen} className={ODLOCITEV}
                    onClick={() => void onUkaz({ vrsta: "odobri-pravilo", id: n.id, vprasanjeId: caka.vprasanjeId, zgostitev: caka.zgostitev, nacin: "mapa", pot: predogled.pot })}>
                    {t2("orkVednoVMapi")}
                  </button>
                ) : null}
              </VrataDovoli>
            )}
            <button type="button" disabled={zaposlen} className={ODLOCITEV}
              onClick={() => void onUkaz({ vrsta: "prevzemi", id: n.id })}>
              {t2("orkPrevzemiSam")}
            </button>
            <button type="button" disabled={zaposlen} className={ODLOCITEV}
              onClick={() => void onUkaz({ vrsta: "zavrni", id: n.id, vprasanjeId: caka.vprasanjeId, zgostitev: caka.zgostitev })}>
              {t("orkZavrni")}
            </button>
          </>
        ) : null}
        {/* naloga 53: vprasanje za primer ne ustavi naloge - polje za odgovor je vidno tudi med tekom */}
        {ukazi && n.primerCaka && n.faza !== "caka-lastnika" ? <p className="w-full text-sm">{t("orkPrimerVprasanje")}</p> : null}
        {ukazi && n.faza === "caka-lastnika" && n.cakanje?.predlogi?.length ? (
          <div className="flex w-full flex-wrap gap-2">
            {n.cakanje.predlogi.map((p) => (
              <button key={p} type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => void onUkaz({ vrsta: "odgovor", id: n.id, besedilo: p })}>{p}</button>
            ))}
          </div>
        ) : null}
        {/* S7 »vprasaj«: prosnja za privolitev (sestavi jo streznik); odgovor z besedilom je ne odobri, samo ta gumb */}
        {ukazi && n.faza === "caka-lastnika" && n.cakanje?.zasebno ? (
          <button type="button" disabled={zaposlen} className={ODLOCITEV} data-dovoli-zasebno onClick={() => void onUkaz({ vrsta: "dovoli-zasebno", id: n.id })}>
            {t2("orkDovoliZasebno")}
          </button>
        ) : null}
        {ukazi && !(n.faza === "caka-lastnika" && n.cakanje?.zasebno) && (n.faza === "caka-lastnika" || n.faza === "tece" || n.primerCaka) ? (
          <form className="flex flex-1 flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (odgovor.trim()) void onUkaz({ vrsta: "odgovor", id: n.id, besedilo: odgovor }).then((ok) => ok && setOdgovor("")); }}>
            <label className="sr-only" htmlFor={`ork-odg-${n.id}`}>{n.faza === "caka-lastnika" ? t2("orkOpombaPredajeNamig") : t("orkOdgovorNamig")}</label>
            <input id={`ork-odg-${n.id}`} value={odgovor} onChange={(e) => setOdgovor(e.target.value)} maxLength={2000} placeholder={n.faza === "caka-lastnika" ? t2("orkOpombaPredajeNamig") : t("orkOdgovorNamig")} className={`${POLJE} min-w-0 flex-1`} />
            <button type="submit" disabled={zaposlen || !odgovor.trim()} className="lina-gumb-majhen">{t("orkOdgovori")}</button>
            {n.faza === "caka-lastnika" ? (
              <button type="button" disabled={zaposlen} className="rounded-full bg-[var(--color-ink-fill)] px-4 py-1.5 text-sm text-[var(--lina2-na-polnilu)] disabled:opacity-50"
                onClick={() => void onUkaz({ vrsta: "predaj-nazaj", id: n.id, opomba: odgovor.trim() || undefined }).then((ok) => ok && setOdgovor(""))}>
                {t2("orkPredajNazaj")}
              </button>
            ) : null}
          </form>
        ) : null}
        {tece ? (
          <>
            {n.faza === "tece" ? (
              <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => void onUkaz({ vrsta: "prevzemi", id: n.id })}>{t2("orkPrevzemiSam")}</button>
            ) : null}
            <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => void onUkaz({ vrsta: "ustavi", id: n.id })}>{t("orkUstavi")}</button>
          </>
        ) : (
          <>
            {ukazi && (n.faza === "napaka" || n.faza === "ustavljeno") ? (
              <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => void onUkaz({ vrsta: "ponovi", id: n.id })}>{t2("orkPoskusiZnova")}</button>
            ) : null}
            {ukazi && n.dejanja?.some((d) => d.razveljavljivo) ? <RazveljaviZapis id={n.id} klic={n.dejanja.find((d) => d.razveljavljivo)?.klic} zaposlen={zaposlen} premik={n.dejanja.some((d) => d.razveljavljivo && d.orodje === "premakni_datoteke")} /> : null}
            {projekt && !n.nepreverjeno
              ? <GumbIzbrisiSejo projekt={projekt.id} zaposlen={zaposlen} onUkaz={onUkaz} />
              : <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => void onUkaz({ vrsta: "izbrisi", id: n.id })}>{t("orkIzbrisi")}</button>}
          </>
        )}
      </div>
    </li>
  );
}

/** Zadnja datoteka, ki jo je naloga zapisala, nazaj v prejšnje stanje; ali je to varno, odloči strežnik (razveljavi-zapis.server.ts). */
function RazveljaviZapis({ id, klic, zaposlen, premik }: { id: string; klic?: string; zaposlen: boolean; premik: boolean }) {
  const [tece, setTece] = useState(false);
  const [izid, setIzid] = useState<{ ok: boolean; sporocilo: string } | null>(null);
  // dvojni klik pred novim izrisom: vsak klik razveljavi en zapis, zato drugi ne sme steci
  const vTeku = useRef(false);
  async function razveljavi() {
    if (vTeku.current) return;
    vTeku.current = true;
    setIzid(null);
    setTece(true);
    setIzid(await razveljaviZapisFn({ data: { id, klic } }).catch(() => ({ ok: false, sporocilo: t("orkNapaka") })));
    setTece(false);
    vTeku.current = false;
  }
  return (
    <>
      <button type="button" disabled={zaposlen || tece} className="lina-gumb-majhen" onClick={() => void razveljavi()}>{t2(premik ? "orkRazveljaviPremik" : "orkRazveljavi")}</button>
      {izid ? <p role={izid.ok ? "status" : "alert"} className={`order-last w-full break-words text-sm ${izid.ok ? "" : "text-[var(--color-signal)]"}`}>{izid.sporocilo}</p> : null}
    </>
  );
}

const SKUPINE: SkupinaDejanja[] = ["dostop", "sprememba", "zunanje", "peskovnik"];

/** NALOGA-67: dnevnik dejanj agenta - dostopi, spremembe, zunanje storitve in kako se dejanje prekliče (iz celega stanja naloge). */
function DnevnikDejanj({ dejanja, izpuscenih }: { dejanja: DejanjeAgenta[] | null; izpuscenih: number }) {
  // nepreverjena naloga (podtaknjeno ali pokvarjeno stanje): dnevnika ni mogoce preveriti - ne trdi, da dejanj ni
  if (dejanja === null) return <p className="mt-2 text-xs text-[var(--color-signal)]">{t2("ddNepreverjeno")}</p>;
  return (
    <details className="mt-2 rounded-lg border border-[var(--color-rule)] p-2 text-xs">
      <summary className="cursor-pointer font-medium">{t2("ddNaslov")} ({dejanja.length})</summary>
      {dejanja.length === 0 ? <p className="mt-1 text-[var(--color-moss)]">{t2("ddPrazno")}</p> : null}
      {izpuscenih > 0 ? <p className="mt-1 text-[var(--color-moss)]">{t2("ddIzpuscenih").replace("{n}", () => String(izpuscenih))}</p> : null}
      {SKUPINE.map((sk) => {
        const d = dejanja.filter((x) => x.skupina === sk);
        if (!d.length) return null;
        return (
          <section key={sk} className="mt-2">
            <h4 className="font-semibold">{t2(`dd${sk}` as Beseda2)}</h4>
            <ul className="mt-1 flex flex-col gap-0.5">
              {d.map((x, i) => (
                <li key={i} className="break-words">
                  {x.orodje}{x.cilj ? `: ${x.cilj}` : ""} <span className="text-[var(--color-moss)]">({t2(`dd${x.stanje}` as Beseda2)})</span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[var(--color-moss)]">{t2(`ddPreklic${sk}` as Beseda2)}</p>
          </section>
        );
      })}
    </details>
  );
}

/** Naloga 81 (slepi pregled #12): surovo ime orodja ostane vidno (tipkovnica in dotik ne pokazeta title). */
function ImeOrodja({ ime }: { ime: string }) {
  return oznakaOrodja(ime) === ime ? null : <span className="text-xs text-[var(--color-moss)]">({ime})</span>;
}
