import { fault } from "@/components/lina-skupno.ts";
import { kopirajBesedilo } from "@/lib/lina/odlozisca.ts";
import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/lina/besedila.ts";
import { casKlica } from "@/lib/lina/ui-videz.ts";
import { FOKUS, GUMB, GUMB_OBROBA, OZNAKA_POLJA, POLJE, Razdelek, StanjeNalaganja, StanjeNapaka, StanjePrazno } from "@/components/ui-lina.tsx";
import { NujnoOznaka } from "@/components/nujno-oznaka.tsx";
import { pogledMapeZapiskovFn, izberiMapoZapiskovFn, odpriMapoZapiskovFn, seznamZapiskovFn, preberiZapisekFn, preberiPosnetekFn, zdruziZapiskeFn, povzetekKlicateljaFn } from "@/lib/lina/functions.ts";
import type { MapaZapiskov, Zapisek, ZapisekVsebina } from "@/lib/lina/zapiski.ts";

function casZapiska(iso: string): string {
  return casKlica(iso);
}

/** Oddelek »Zapiski«: seznam po casu, izbira vec zapiskov, Zdruzi in »Odpri« v vrstici vsakega zapiska. */
export function ZapiskiPanel({ onError, naKlic }: { onError: (message: string) => void; naKlic?: () => void }) {
  const [seznam, setSeznam] = useState<Zapisek[] | null>(null);
  const [izbrani, setIzbrani] = useState<string[]>([]);
  const [odstrani, setOdstrani] = useState(false);
  const [odprt, setOdprt] = useState<ZapisekVsebina | null>(null);
  // Posnetek odprtega klica (data URL) ali razlog, zakaj ga ni mogoce predvajati.
  const [posnetek, setPosnetek] = useState<{ url: string; razlog: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const naslovRef = useRef<HTMLHeadingElement | null>(null);
  // stevec zahtevkov odpri(): pozen odgovor starejsega klika ne povozi zapiska ali posnetka novejsega
  const zahtevaRef = useRef(0);
  // gumb »Odpri«, s katerega je zapisek odprt: ob zaprtju (gumb ali Escape) se fokus vrne nanj
  const sprozevalecRef = useRef<HTMLElement | null>(null);
  async function naloziSeznam() {
    try {
      const vsi = await seznamZapiskovFn();
      setSeznam(vsi);
      setIzbrani((prej) => prej.filter((id) => vsi.some((z) => z.id === id)));
    } catch (cause) {
      setSeznam((prej) => prej ?? []);
      onError(fault(cause));
    }
  }
  useEffect(() => {
    naloziSeznam();
  }, []);
  useEffect(() => {
    if (odprt) naslovRef.current?.focus();
  }, [odprt]);
  function preklopi(id: string) {
    setIzbrani((prej) => (prej.includes(id) ? prej.filter((x) => x !== id) : [...prej, id]));
  }
  function zapriZapisek() {
    zahtevaRef.current++;
    setOdprt(null);
    setPosnetek(null);
    sprozevalecRef.current?.focus();
  }
  async function odpri(id: string, sprozevalec?: HTMLElement) {
    if (sprozevalec) sprozevalecRef.current = sprozevalec;
    const moja = ++zahtevaRef.current;
    onError("");
    setPosnetek(null);
    try {
      const z = await preberiZapisekFn({ data: { id } });
      if (moja !== zahtevaRef.current) return;
      setOdprt(z);
      if (seznam?.find((x) => x.id === id)?.posnetek) {
        const p = await preberiPosnetekFn({ data: { id } });
        if (moja !== zahtevaRef.current) return;
        setPosnetek({ url: p.ok ? p.url : "", razlog: p.ok ? "" : p.razlog });
      }
    } catch (cause) {
      if (moja === zahtevaRef.current) onError(fault(cause));
    }
  }
  // Stevilo klicev istega klicatelja (brez zdruzenih zapiskov); gumb za povzetek je pri najnovejsem zapisku klicatelja.
  const klicevKlicatelja = new Map<string, number>();
  for (const z of seznam ?? []) if (!z.zdruzen) klicevKlicatelja.set(z.klicatelj, (klicevKlicatelja.get(z.klicatelj) ?? 0) + 1);
  const prviKlicatelja = new Set<string>();
  const zGumbom = new Set<string>();
  for (const z of [...(seznam ?? [])].sort((a, b) => b.cas.localeCompare(a.cas))) {
    if (z.zdruzen || prviKlicatelja.has(z.klicatelj)) continue;
    prviKlicatelja.add(z.klicatelj);
    if ((klicevKlicatelja.get(z.klicatelj) ?? 0) > 1) zGumbom.add(z.id);
  }
  async function povzemi(kljuc: string) {
    setBusy(true);
    onError("");
    try {
      const izid = await povzetekKlicateljaFn({ data: { kljuc } });
      setOdprt({ id: `povzetek-${kljuc}`, naslov: izid.naslov, cas: new Date().toISOString(), vsebina: izid.besedilo });
    } catch (cause) {
      onError(fault(cause));
    } finally {
      setBusy(false);
    }
  }
  async function odpriMapo() {
    onError("");
    try {
      const izid = await odpriMapoZapiskovFn();
      if (!izid.ok) setNote(`${izid.razlog} ${izid.mapa}`);
    } catch (cause) {
      onError(fault(cause));
    }
  }
  async function zdruzi() {
    setBusy(true);
    onError("");
    setNote("");
    try {
      await zdruziZapiskeFn({
        data: {
          ids: izbrani,
          odstrani,
        },
      });
      setIzbrani([]);
      setOdstrani(false);
      setNote(t("zapiskiZdruzeno"));
      await naloziSeznam();
    } catch (cause) {
      onError(fault(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" aria-label={t("zapiskiTab")}>
      <div className="grid content-start gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">{t("zapiskiNamig")}</p>
          <button type="button" onClick={() => void odpriMapo()} className={`${GUMB_OBROBA} shrink-0 ${FOKUS}`}>
            {t("zapiskiOdpriMapo")}
          </button>
        </div>
        {seznam === null ? <p className="text-sm">{t("zapiskiNalaganje")}</p> : null}
        {seznam?.length === 0 ? (
          <StanjePrazno
            naslov={t("zapiskiPraznoNaslov")}
            opis={t("zapiskiPrazno")}
            dejanje={naKlic ? { oznaka: t("zapiskiPrazenGumb"), onClick: naKlic } : undefined}
          />
        ) : null}
        {seznam && seznam.length > 0 ? (
          <ul className="grid gap-2" aria-label={t("zapiskiSeznam")}>
            {seznam.map((z) => (
              <li className="flex items-start gap-3 rounded-2xl bg-[var(--color-surface)]/80 p-3" key={z.id}>
                <input
                  type="checkbox"
                  className={`mt-1 h-5 w-5 shrink-0 ${FOKUS}`}
                  checked={izbrani.includes(z.id)}
                  onChange={() => preklopi(z.id)}
                  aria-label={`${t("zapiskiIzberi")}: ${z.naslov}`}
                />
                <div className="min-w-0 flex-1">
                  {z.nujno ? (
                    <p className="mb-1">
                      <NujnoOznaka />
                    </p>
                  ) : null}
                  <p className="break-words text-sm">{z.naslov}</p>
                  <p className="text-xs text-[var(--color-brass)]">
                    {casZapiska(z.cas)}
                    {z.zdruzen ? ` · ${t("zapiskiZdruzenOznaka")}` : ""}
                    {!z.zdruzen && (klicevKlicatelja.get(z.klicatelj) ?? 0) > 1 ? ` · ${t("zapiskiKlicev")}: ${klicevKlicatelja.get(z.klicatelj)}` : ""}
                  </p>
                  {zGumbom.has(z.id) ? (
                    <button type="button" disabled={busy} onClick={() => void povzemi(z.klicatelj)} className={`mt-2 ${GUMB_OBROBA} ${FOKUS}`}>
                      {t("zapiskiPovzetek")}
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={(e) => void odpri(z.id, e.currentTarget)}
                  aria-label={`${t("zapiskiOdpri")}: ${z.naslov}`}
                  className={`${GUMB_OBROBA} shrink-0 ${FOKUS}`}
                >
                  {t("zapiskiOdpri")}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {seznam && seznam.length > 1 ? (
          <div className="grid gap-2 rounded-2xl bg-[var(--color-sheet)] p-4">
            <p className="text-sm" aria-live="polite">
              {t("zapiskiIzbranih")}
              {": "}
              {izbrani.length}
            </p>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className={`mt-1 h-5 w-5 ${FOKUS}`}
                checked={odstrani}
                onChange={(e) => setOdstrani(e.target.checked)}
              />
              <span>
                {t("zapiskiOdstrani")}
                <span className="block text-xs text-[var(--color-brass)]">{t("zapiskiOdstraniNamig")}</span>
              </span>
            </label>
            <div>
              <button
                type="button"
                disabled={busy || izbrani.length < 2}
                onClick={() => void zdruzi()}
                className={`${GUMB} ${FOKUS}`}
              >
                {t("zapiskiZdruzi")}
              </button>
            </div>
            {izbrani.length < 2 ? <p className="text-xs text-[var(--color-brass)]">{t("zapiskiMalo")}</p> : null}
            {note ? (
              <p className="text-sm" role="status">
                {note}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      {odprt ? (
        <article className="min-w-0 rounded-2xl bg-[var(--color-sheet)] p-5" aria-labelledby="zapisek-naslov" onKeyDown={(e) => { if (e.key === "Escape") zapriZapisek(); }}>
          <div className="flex items-start justify-between gap-3">
            <h2 id="zapisek-naslov" ref={naslovRef} tabIndex={-1} className="display text-2xl break-words outline-none">
              {odprt.naslov}
            </h2>
            <button
              type="button"
              onClick={zapriZapisek}
              className={`${GUMB_OBROBA} shrink-0 ${FOKUS}`}
            >
              {t("zapiskiZapri")}
            </button>
          </div>
          {posnetek ? (
            <div className="mt-4">
              <p className="text-sm font-semibold">{t("posnetekKlica")}</p>
              {posnetek.url ? (
                <audio controls preload="none" src={posnetek.url} className="mt-2 w-full" aria-label={t("posnetekKlica")} />
              ) : (
                <p className="mt-1 text-sm">{posnetek.razlog}</p>
              )}
            </div>
          ) : null}
          <pre className="mt-4 text-sm break-words whitespace-pre-wrap">
            {odprt.vsebina.replace(/^<!--\s*lina-[a-z]+:.*-->\n?/gm, "")}
          </pre>
        </article>
      ) : null}
    </section>
  );
}

/** Nastavitev mape zapiskov: polna pot (nikoli ~), »Odpri mapo« in, ce odpiranje ne gre, kopiranje poti. */
export function MapaZapiskovPanel({ onError }: { onError: (message: string) => void }) {
  const [pogled, setPogled] = useState<MapaZapiskov | null>(null);
  const [napakaNalaganja, setNapakaNalaganja] = useState("");
  const [poskus, setPoskus] = useState(0);
  const [vnos, setVnos] = useState("");
  const [note, setNote] = useState("");
  const [neOdpre, setNeOdpre] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let ziv = true;
    setNapakaNalaganja("");
    pogledMapeZapiskovFn()
      .then((p) => {
        if (!ziv) return;
        setPogled(p);
        setVnos(p.jePrivzeta ? "" : p.mapa);
      })
      .catch((cause) => {
        if (!ziv) return;
        setNapakaNalaganja(fault(cause));
        onError(fault(cause));
      });
    return () => {
      ziv = false;
    };
  }, [onError, poskus]);
  async function shrani(izbira: string) {
    setBusy(true);
    onError("");
    setNote("");
    setNeOdpre(false);
    try {
      const izid = await izberiMapoZapiskovFn({ data: { mapa: izbira } });
      if (!izid.ok) onError(izid.razlog);
      else {
        setPogled(izid);
        setVnos(izid.jePrivzeta ? "" : izid.mapa);
        setNote(t("mapaSpremenjena"));
      }
    } catch (cause) {
      onError(fault(cause));
    } finally {
      setBusy(false);
    }
  }
  async function odpriMapo() {
    onError("");
    setNote("");
    try {
      const izid = await odpriMapoZapiskovFn();
      setNeOdpre(!izid.ok);
      if (!izid.ok) setNote(izid.razlog);
    } catch (cause) {
      onError(fault(cause));
    }
  }
  async function kopiraj() {
    const uspeh = await kopirajBesedilo(pogled?.mapa ?? "");
    setNote(uspeh ? t("mapaKopirano") : "");
  }
  return (
    <Razdelek id="mapa-zapiskov" naslov={t("mapaNaslov")}>
      {!pogled && napakaNalaganja ? (
        <StanjeNapaka
          naslov={t("uiNalaganjeNapaka")}
          razlog={napakaNalaganja}
          onPonovi={() => setPoskus((n) => n + 1)}
        />
      ) : null}
      {!pogled && !napakaNalaganja ? <StanjeNalaganja /> : null}
      {pogled ? (
        <>
          <p className="text-xs font-medium text-[var(--color-brass)]">{t("mapaTrenutna")}</p>
          <p className="mt-1 font-mono text-sm break-all text-[var(--color-ink)]">{pogled.mapa}</p>
          {pogled.jePrivzeta ? <p className="mt-1 text-xs text-[var(--color-moss)]">{t("mapaPrivzeta")}</p> : null}
          <label className={`${OZNAKA_POLJA} mt-5`} htmlFor="mapa-zapiskov-vnos">
            {t("mapaNova")}
            <input
              id="mapa-zapiskov-vnos"
              value={vnos}
              onChange={(event) => setVnos(event.target.value)}
              className={POLJE}
            />
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void shrani(vnos)} className={GUMB}>
              {t("mapaShrani")}
            </button>
            <button type="button" onClick={() => void odpriMapo()} className={GUMB_OBROBA}>
              {t("mapaOdpri")}
            </button>
            {!pogled.jePrivzeta ? (
              <button type="button" disabled={busy} onClick={() => void shrani("")} className={GUMB_OBROBA}>
                {t("mapaPrivzetaGumb")}
              </button>
            ) : null}
            {neOdpre ? (
              <button type="button" onClick={() => void kopiraj()} className={GUMB_OBROBA}>
                {t("mapaKopiraj")}
              </button>
            ) : null}
          </div>
          {pogled.opozorila.map((item) => (
            <p className="mt-3 text-sm text-[var(--color-brass)]" role="note" key={item}>
              {item}
            </p>
          ))}
          {note ? (
            <p className="mt-3 text-sm" role="status">
              {note}
            </p>
          ) : null}
        </>
      ) : null}
    </Razdelek>
  );
}

