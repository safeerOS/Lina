import { intervalVidno } from "@/components/vidno-interval.ts";
/**
 * NALOGA-77 (lastnik 29. 11. 2026): Nastavitve > Mozgani > »Lokalni možgani«. Ocena racunalnika v navadnem jeziku, ena potrditev
 * (velikost prenosa in prostor napisana vnaprej), napredek na istem mestu, meritev, uporaba za klice, odstranitev, stikalo
 * »Samo moje naprave« in potrjena naprava v domacem omrezju. Stanje pride s streznika.
 */
import { useEffect, useState } from "react";
import { GUMB, GUMB_OBROBA, NAMIG, OZNAKA_POLJA, POLJE, Podrazdelek, Razdelek } from "@/components/ui-lina.tsx";
import { tL, type BesedaL } from "@/lib/lina/besedila-lokalni.ts";
import {
  namestiLokalneFn,
  nastaviPonudboLokalnihFn,
  nastaviSamoMojeNapraveFn,
  odstraniLokalneFn,
  potrdiNapravoVOmrezjuFn,
  pozabiNapravoFn,
  shraniStreznikSKljucemFn,
  stanjeLokalnihFn,
  uporabiLokalneZaKliceFn,
} from "@/lib/lina/functions.ts";
import type { BrainPublic } from "@/lib/lina/types.ts";
import { vstavi } from "@/lib/lina/ui-videz.ts";

type Stanje = Awaited<ReturnType<typeof stanjeLokalnihFn>>;

const FAZA: Partial<Record<Stanje["faza"], BesedaL>> = {
  izvajalnik: "fazaIzvajalnik",
  model: "fazaModel",
  zagon: "fazaZagon",
  meritev: "fazaMeritev",
};

const gb = (b: number) => (b / 1024 ** 3).toFixed(1);

function napaka(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function LokalniMozgani({
  busy,
  onBrain,
  onError,
  onBusy,
}: {
  busy: boolean;
  onBrain: (brain: BrainPublic) => void;
  onError: (message: string) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [stanje, setStanje] = useState<Stanje | null>(null);
  const [vprasaj, setVprasaj] = useState(false);
  const [naslov, setNaslov] = useState("");
  const [model, setModel] = useState("");
  const [kljuc, setKljuc] = useState("");
  const [shranjen, setShranjen] = useState(false);
  const [zamenjaj, setZamenjaj] = useState(false);

  const osvezi = async () => setStanje(await stanjeLokalnihFn());
  useEffect(() => {
    void osvezi().catch((e) => onError(napaka(e)));
  }, []);
  // Med namestitvijo napredek na istem mestu (vsako sekundo).
  useEffect(() => {
    if (!stanje?.vTeku) return;
    return intervalVidno(() => void osvezi().catch(() => undefined), 1000); // skrit zavihek ne poizveduje (Grok D I1)
  }, [stanje?.vTeku]);

  const izvedi = async (f: () => Promise<void>) => {
    onBusy(true);
    try {
      await f();
    } catch (e) {
      onError(napaka(e));
    } finally {
      onBusy(false);
    }
  };

  if (!stanje) return null;
  const o = stanje.ocena;
  const faza = FAZA[stanje.faza];
  const odstotek = stanje.skupaj > 0 ? Math.min(100, Math.floor((stanje.preneseno / stanje.skupaj) * 100)) : 0;
  const m = stanje.meritev;

  return (
    <Razdelek id="nast-lokalni" naslov={tL("naslov")} opis={tL("opis")}>
      <label className="flex items-center gap-3 text-sm" htmlFor="stikalo-lokalni-ponudba">
        <input
          id="stikalo-lokalni-ponudba"
          type="checkbox"
          role="switch"
          aria-checked={stanje.ponudba}
          className="h-5 w-5"
          disabled={busy}
          checked={stanje.ponudba}
          onChange={(e) => {
            const vklop = e.target.checked;
            void izvedi(async () => {
              await nastaviPonudboLokalnihFn({ data: { vklop } });
              await osvezi();
            });
          }}
        />
        {tL("ponudba")}
      </label>

      {stanje.ponudba ? (
        <Podrazdelek naslov={tL("ocena")} id="lokalni-ocena">
          <p className="text-sm text-[var(--color-ink)]" data-zmore={o.zmore ? "da" : "ne"}>
            {o.besedilo}
          </p>
          {o.zmore && !stanje.namescen && !stanje.vTeku && !vprasaj ? (
            <button type="button" className={`${GUMB} mt-3`} disabled={busy} onClick={() => setVprasaj(true)}>
              {tL("namesti")}
            </button>
          ) : null}
          {o.zmore && vprasaj && !stanje.vTeku ? (
            <div role="group" aria-labelledby="lokalni-vprasanje" className="mt-3 rounded-lg border border-[var(--color-rule)] p-3">
              <p id="lokalni-vprasanje" className="font-medium text-[var(--color-ink)]">
                {tL("potrdiNaslov")}
              </p>
              <p className="mt-1 text-sm text-[var(--color-ink)]">
                {vstavi(tL("potrdiOpis"), { model: o.model.ime, prenos: gb(o.model.velikost), disk: gb(o.potrebnoDiska) })}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={GUMB}
                  disabled={busy}
                  onClick={() =>
                    void izvedi(async () => {
                      setVprasaj(false);
                      setStanje({ ...stanje, ...(await namestiLokalneFn({ data: { soglasje: true } })) });
                    })
                  }
                >
                  {tL("da")}
                </button>
                <button type="button" className={GUMB_OBROBA} disabled={busy} onClick={() => setVprasaj(false)}>
                  {tL("ne")}
                </button>
              </div>
            </div>
          ) : null}
          <div aria-live="polite" className="mt-2 text-sm text-[var(--color-ink)]">
            {stanje.vTeku && faza ? (
              <>
                <p>{vstavi(tL("napredek"), { faza: tL(faza), odstotek })}</p>
                {stanje.skupaj > 0 ? <progress className="mt-1 w-full" max={100} value={odstotek} aria-label={tL(faza)} /> : null}
              </>
            ) : null}
            {stanje.faza === "koncano" ? <p>{tL("fazaKoncano")}</p> : null}
          </div>
          {stanje.napaka ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <p role="alert" className="text-sm text-[var(--color-signal)]">
                {stanje.napaka}
              </p>
              {o.zmore ? (
                <button type="button" className={GUMB_OBROBA} disabled={busy} onClick={() => setVprasaj(true)}>
                  {tL("poskusiZnova")}
                </button>
              ) : null}
            </div>
          ) : null}
          {stanje.namescen && !stanje.vTeku ? (
            <div className="mt-3 grid gap-2 text-sm text-[var(--color-ink)]">
              <p>{vstavi(tL("namescen"), { model: stanje.model ?? "", naslov: stanje.naslov ?? "" })}</p>
              <p>{stanje.tece ? tL("tece") : tL("miruje")}</p>
              {m ? (
                <p>
                  {vstavi(tL("meritev"), {
                    besed: m.besedS ?? tL("neIzmerjeno"),
                    uspesnih: m.uspesnih,
                    nalog: m.nalog,
                    obrat: m.obratMs === null ? tL("neIzmerjeno") : `${(m.obratMs / 1000).toFixed(1)} s`,
                  })}
                </p>
              ) : null}
              {stanje.klic ? <p className={stanje.klic.zivo ? "" : "text-[var(--color-signal)]"}>{stanje.klic.besedilo}</p> : null}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={GUMB_OBROBA} disabled={busy} onClick={() => void izvedi(async () => onBrain(await uporabiLokalneZaKliceFn()))}>
                  {tL("zaKlice")}
                </button>
                <button
                  type="button"
                  className={GUMB_OBROBA}
                  disabled={busy}
                  onClick={() => { if (window.confirm(tL("odstraniPotrdi"))) void izvedi(async () => setStanje({ ...stanje, ...(await odstraniLokalneFn()) })); }}
                >
                  {tL("odstrani")}
                </button>
              </div>
            </div>
          ) : null}
        </Podrazdelek>
      ) : null}

      <Podrazdelek naslov={tL("omrezje")} opis={tL("omrezjeOpis")} id="lokalni-omrezje">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={OZNAKA_POLJA} htmlFor="lokalni-naslov">
            {tL("omrezjeNaslov")}
            <input id="lokalni-naslov" className={POLJE} value={naslov} inputMode="url" autoComplete="off" onChange={(e) => setNaslov(e.target.value)} />
          </label>
          <label className={OZNAKA_POLJA} htmlFor="lokalni-model">
            {tL("omrezjeModel")}
            <input id="lokalni-model" className={POLJE} value={model} autoComplete="off" onChange={(e) => setModel(e.target.value)} />
          </label>
          <label className={OZNAKA_POLJA} htmlFor="lokalni-kljuc">
            {tL("omrezjeKljuc")}
            <input id="lokalni-kljuc" type="password" className={POLJE} value={kljuc} autoComplete="off" onChange={(e) => { setKljuc(e.target.value); setShranjen(false); }} />
          </label>
        </div>
        <button
          type="button"
          className={`${GUMB_OBROBA} mt-3`}
          disabled={busy || !naslov.trim()}
          onClick={() =>
            void izvedi(async () => {
              const r = await potrdiNapravoVOmrezjuFn({ data: { naslov, model } });
              onBrain(r.brain);
              await osvezi();
            })
          }
        >
          {tL("omrezjePotrdi")}
        </button>
        <button
          type="button"
          className={`${GUMB_OBROBA} mt-3 ml-2`}
          disabled={busy || !naslov.trim() || !kljuc.trim()}
          onClick={() =>
            void izvedi(async () => {
              onBrain(await shraniStreznikSKljucemFn({ data: { naslov, model, key: kljuc, zamenjaj } }));
              setKljuc("");
              setShranjen(true);
              await osvezi();
            })
          }
        >
          {tL("omrezjeShraniKljuc")}
        </button>
        <label className="mt-2 flex items-center gap-2 text-sm" htmlFor="lokalni-zamenjaj">
          <input id="lokalni-zamenjaj" type="checkbox" checked={zamenjaj} onChange={(e) => setZamenjaj(e.target.checked)} />
          {tL("omrezjeZamenjaj")}
        </label>
        {shranjen ? <p className={NAMIG} role="status">{tL("omrezjeKljucShranjen")}</p> : null}
        {stanje.naprava ? (
          <p className={NAMIG} data-naprava={stanje.naprava.naslov}>
            {vstavi(tL("naprava"), { naslov: stanje.naprava.naslov, vir: tL(stanje.naprava.vir === "lina" ? "virLina" : "virPotrdil") })}
          </p>
        ) : null}
        {stanje.naprava?.vir === "potrdil" ? (
          <button
            type="button"
            className={`${GUMB_OBROBA} mt-2`}
            disabled={busy}
            onClick={() => {
              if (window.confirm(tL("pozabiNapravoPotrdi")))
                void izvedi(async () => {
                  onBrain(await pozabiNapravoFn());
                  await osvezi();
                });
            }}
          >
            {tL("pozabiNapravo")}
          </button>
        ) : null}
      </Podrazdelek>

      <Podrazdelek naslov={tL("samoMoje")} opis={tL("samoMojeOpis")} id="lokalni-samo-moje">
        <label className="flex items-center gap-3 text-sm" htmlFor="stikalo-samo-moje">
          <input
            id="stikalo-samo-moje"
            type="checkbox"
            role="switch"
            aria-checked={stanje.samoMoje}
            className="h-5 w-5"
            disabled={busy}
            checked={stanje.samoMoje}
            onChange={(e) => {
              const vklop = e.target.checked;
              void izvedi(async () => {
                await nastaviSamoMojeNapraveFn({ data: { vklop } });
                await osvezi();
              });
            }}
          />
          {tL("samoMoje")}
        </label>
      </Podrazdelek>
    </Razdelek>
  );
}
