import { useCallback, useEffect, useState } from "react";
import { t } from "@/lib/lina/besedila.ts";
import {
  stanjeMrezeRacunalnikovFn,
  dodajSeznanjenRacunalnikFn,
  odstraniSeznanjenRacunalnikFn,
  preveriOddaljeneRacunalnikeFn,
  sinhronizirajKljuceMrezeFn,
  kodaZaRacunalnikFn,
  seznaniRacunalnikFn,
  posodobiNaslovRacunalnikaFn,
  stanjePozarnegaZiduFn,
  dovoliPozarniZidFn,
} from "@/lib/lina/functions.ts";
import type { SeznanjenRacunalnik, StanjeMreze } from "@/lib/lina/racunalniki-mreza.server.ts";
import type { StanjeZidu } from "@/lib/lina/pozarni-zid.server.ts";
import { Ikona } from "./domov.tsx";
import { t2 } from "./besedila.ts";

/** NALOGA-112: izid preverbe novega naslova -> kljuc besedila (nikoli sporocilo streznika). */
const NOV_NASLOV: Record<string, Parameters<typeof t>[0]> = {
  zona: "mrNovNaslov_zona",
  naslov: "mrNovNaslov_naslov",
  "ni-seznanjen": "mrNovNaslov_niSeznanjen",
  odtis: "mrNovNaslov_odtis",
  nedosegljiv: "mrNovNaslov_nedosegljiv",
  "ni-dovoljenja": "mrNovNaslov_niDovoljenja",
};

/** 0.2.44 S3: vmesnik ne obljublja, česar strežnik še ne naredi (izberiRacunalnikZaNalogo se ob zagonu naloge ne kliče; prava izmenjava ključev ni narejena). */
const PREDAJA_NALOG_NAREJENA = false;
const IZMENJAVA_KLJUCEV_NAREJENA = false;

const POLJE = "rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-2 text-sm focus:border-[var(--color-ink)]";

/** NALOGA-115: posten razlog (pozarni zid Windows) namesto golega »Ni dosegljiv« na drugi strani; v javnem omrezju brez gumba. */
export function OpozoriloZidu({ zid, zaposlen, onDovoli }: { zid: StanjeZidu | null; zaposlen: boolean; onDovoli: () => void }) {
  if (zid !== "manjka" && zid !== "blokirano" && zid !== "blokirano-rocno" && zid !== "javno-omrezje") return null;
  // gumb samo, kjer ga skripta res lahko popravi (javno omrezje in blokada za vec profilov: samo besedilo)
  const gumb = zid === "manjka" || zid === "blokirano";
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-xl border border-[var(--color-signal)]/40 bg-[var(--color-signal)]/5 p-3 text-xs">
      <p className="text-[var(--color-signal)]">
        {t(zid === "manjka" ? "mrZid_manjka" : zid === "blokirano" ? "mrZid_blokirano" : zid === "blokirano-rocno" ? "mrZid_blokiranoRocnoOpis" : "mrZid_javnoOmrezje")}
      </p>
      {gumb && (
        <>
          <p className="text-[var(--color-moss)]">{t("mrZid_uac")}</p>
          <button type="button" onClick={onDovoli} disabled={zaposlen} className="lina-gumb-majhen self-start">
            {t("mrZid_gumb")}
          </button>
        </>
      )}
    </div>
  );
}

/**
 * Kartica »Moji računalniki« (NALOGA-34 / NALOGA-35):
 * Upravljanje z omrežjem lastnikovih računalnikov z merjenjem obremenitve,
 * pametno porazdelitvijo nalog ob preobremenitvi in dvosmerno sinhronizacijo ključev.
 */
export function MojiRacunalnikiKartica() {
  const [stanje, setStanje] = useState<StanjeMreze | null>(null);
  const [zaposlen, setZaposlen] = useState(false);
  const [napaka, setNapaka] = useState("");
  const [sporocilo, setSporocilo] = useState("");

  // Obrazec za dodajanje računalnika
  const [pokaziDodaj, setPokaziDodaj] = useState(false);
  const [novoIme, setNovoIme] = useState("");
  const [novNaslov, setNovNaslov] = useState("");
  const [novaVrata, setNovaVrata] = useState(8446);
  const [novOdtis, setNovOdtis] = useState("");
  const [novReleId, setNovReleId] = useState("");
  const [novDovoliPredajo, setNovDovoliPredajo] = useState(true);

  // NALOGA-102: seznanitev s kodo (obojestranska)
  const [pokaziSeznani, setPokaziSeznani] = useState(false);
  const [mojaKoda, setMojaKoda] = useState<{ niz: string; do: number } | null>(null);
  const [tujaKoda, setTujaKoda] = useState("");

  // NALOGA-112 (DHCP): nov naslov seznanjenega racunalnika (preveri se po odtisu, brez nove seznanitve)
  const [naslovZa, setNaslovZa] = useState<string | null>(null);
  const [novNaslovRac, setNovNaslovRac] = useState("");
  // napaka iskanja na novem naslovu ob obrazcu (na dnu kartice je pri 1366x768 pod ukazno vrstico)
  const [napakaNaslova, setNapakaNaslova] = useState("");

  const osvezi = useCallback(async () => {
    try {
      const s = await stanjeMrezeRacunalnikovFn();
      setStanje(s);
    } catch {
      // tiho prezri ob osvezevanju
    }
  }, []);

  // NALOGA-115: pozarni zid Windows (samo, ko asistentka tece v domacem omrezju; na Linuxu »ni-windows«) - loceno, da pocasen
  // PowerShell ne zadrzi kartice
  const [zid, setZid] = useState<StanjeZidu | null>(null);
  const preveriZid = useCallback(async () => {
    try {
      setZid((await stanjePozarnegaZiduFn()).stanje);
    } catch {
      setZid(null);
    }
  }, []);

  useEffect(() => {
    void osvezi();
    void preveriZid();
  }, [osvezi, preveriZid]);

  async function dovoliZid() {
    setNapaka("");
    setSporocilo("");
    setZaposlen(true);
    try {
      const res = await dovoliPozarniZidFn();
      if ("samoLokalno" in res) {
        setNapaka(t("mrZid_samoLokalno"));
        return;
      }
      const s = res.stanje;
      setZid(s);
      if (s === "dovoljeno") setSporocilo(t("mrZid_dovoljeno"));
      else if (s === "blokirano" || s === "blokirano-rocno") setNapaka(t("mrZid_blokiranoRocno"));
      else if (s === "manjka") setNapaka(t("mrZid_neuspeh"));
    } catch {
      setNapaka(t("mrZid_neuspeh"));
    } finally {
      setZaposlen(false);
    }
  }

  async function preveriVse() {
    setNapaka("");
    setSporocilo("");
    setZaposlen(true);
    try {
      const res = await preveriOddaljeneRacunalnikeFn();
      if (res.ok && stanje) {
        setStanje({ ...stanje, racunalniki: res.racunalniki });
      }
    } catch {
      // NALOGA-112: sporocilo streznika se ne prikaze (notranjost, samo en jezik)
      setNapaka(t2("mrNapakaPreveri"));
    } finally {
      setZaposlen(false);
    }
  }

  async function uskladiKljuce() {
    setNapaka("");
    setSporocilo("");
    setZaposlen(true);
    try {
      const res = await sinhronizirajKljuceMrezeFn();
      if (res.ok) {
        setSporocilo(t2("mrKljuciUsklajeni").replace("{n}", String(res.uspesni.length)));
        void osvezi();
      }
    } catch {
      setNapaka(t2("mrNapakaUskladi"));
    } finally {
      setZaposlen(false);
    }
  }

  async function odstrani(id: string) {
    setNapaka("");
    setSporocilo("");
    setZaposlen(true);
    try {
      const res = await odstraniSeznanjenRacunalnikFn({ data: { id } });
      if (res.ok && stanje) {
        setStanje({ ...stanje, racunalniki: res.racunalniki });
        setSporocilo(t(res.obvescen ? "mrOdstranjenObvescen" : "mrOdstranjenNeobvescen"));
      }
    } catch {
      setNapaka(t2("mrNapakaOdstrani"));
    } finally {
      setZaposlen(false);
    }
  }

  async function odpriKodo() {
    setNapaka("");
    setSporocilo("");
    setZaposlen(true);
    try {
      const res = await kodaZaRacunalnikFn();
      if (res.ok) {
        setMojaKoda({ niz: res.niz, do: res.do });
        // koda je mesto, kjer se tok zlomi: drug racunalnik jo bo uporabil prek tega zidu
        void preveriZid();
      } else setNapaka(t(`mrNapakaSeznanitve_${res.razlog}`));
    } catch {
      setNapaka(t("mrNapakaSeznanitve_napaka"));
    } finally {
      setZaposlen(false);
    }
  }

  async function seznani(e: React.FormEvent) {
    e.preventDefault();
    if (!tujaKoda.trim()) return;
    setNapaka("");
    setSporocilo("");
    setZaposlen(true);
    try {
      const res = await seznaniRacunalnikFn({ data: { koda: tujaKoda.trim() } });
      if (res.ok) {
        if (stanje) setStanje({ ...stanje, racunalniki: res.racunalniki });
        setTujaKoda("");
        setPokaziSeznani(false);
        setMojaKoda(null);
        setSporocilo(t("mrSeznanjeno"));
      } else {
        setNapaka(t(`mrNapakaSeznanitve_${res.razlog}`));
      }
    } catch {
      setNapaka(t("mrNapakaSeznanitve_napaka"));
    } finally {
      setZaposlen(false);
    }
  }

  async function poisciNaNaslovu(e: React.FormEvent, id: string) {
    e.preventDefault();
    if (!novNaslovRac.trim()) return;
    setNapakaNaslova("");
    setNapaka("");
    setSporocilo("");
    setZaposlen(true);
    try {
      const res = await posodobiNaslovRacunalnikaFn({ data: { id, naslov: novNaslovRac.trim() } });
      if (res.ok) {
        if (stanje) setStanje({ ...stanje, racunalniki: res.racunalniki });
        setNaslovZa(null);
        setNovNaslovRac("");
        setSporocilo(t("mrNovNaslovOk"));
      } else {
        setNapakaNaslova(t(NOV_NASLOV[res.razlog] ?? "mrNovNaslov_drugo"));
      }
    } catch {
      setNapakaNaslova(t("mrNovNaslov_drugo"));
    } finally {
      setZaposlen(false);
    }
  }

  async function dodaj(e: React.FormEvent) {
    e.preventDefault();
    if (!novoIme.trim() || !novOdtis.trim()) return;
    setNapaka("");
    setSporocilo("");
    setZaposlen(true);
    try {
      const res = await dodajSeznanjenRacunalnikFn({
        data: {
          ime: novoIme.trim(),
          naslov: novNaslov.trim() || undefined,
          vrata: Number(novaVrata) || 8446,
          odtis: novOdtis.trim(),
          releId: novReleId.trim() || undefined,
          dovoliPredajo: novDovoliPredajo,
        },
      });
      if (!res.ok) {
        setNapaka(t(`mrNapakaDodaj_${res.razlog}`));
      } else if (stanje) {
        setStanje({ ...stanje, racunalniki: res.racunalniki });
        setNovoIme("");
        setNovNaslov("");
        setNovOdtis("");
        setNovReleId("");
        setPokaziDodaj(false);
      }
    } catch {
      setNapaka(t2("mrNapakaDodaj"));
    } finally {
      setZaposlen(false);
    }
  }

  return (
    <div className="lina-kartica flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2">
          <Ikona ime="racunalnik" />
          <span>{t("mrNaslov")}</span>
        </h3>
        <button
          type="button"
          onClick={() => void preveriVse()}
          disabled={zaposlen}
          className="text-xs text-[var(--color-moss)] hover:underline"
        >
          {zaposlen ? "..." : t2("splOsvezi")}
        </button>
      </div>

      <p className="text-xs text-[var(--color-moss)]">{t("mrOpis")}</p>

      {/* Lokalni računalnik */}
      {stanje?.lokalni && (
        <div className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] p-3 text-xs">
          <div className="flex items-center justify-between font-medium">
            <span>{t("mrTaRacunalnik")}: {stanje.lokalni.ime}</span>
            <span className="text-[var(--color-ink)] font-semibold">
              {(stanje.lokalni.obremenitev5 ?? 0).toFixed(2)} ({((stanje.lokalni.obremenitev5 ?? 0) / Math.max(1, stanje.lokalni.jedra ?? 1)).toFixed(2)} {t2("mrNaJedro")})
            </span>
          </div>
          <div className="mt-1 flex gap-3 text-[var(--color-moss)]">
            <span>{stanje.lokalni.jedra ?? 1} {t("mrJedra")}</span>
            <span>•</span>
            <span>{t("mrProstRam")}: {stanje.lokalni.prostMb ?? 0} MB</span>
          </div>
        </div>
      )}

      <OpozoriloZidu zid={zid} zaposlen={zaposlen} onDovoli={() => void dovoliZid()} />

      {/* Seznam oddaljenih seznanjenih računalnikov */}
      <div className="flex flex-col gap-2">
        {!stanje || stanje.racunalniki.length === 0 ? (
          <p className="py-2 text-xs text-[var(--color-moss)]">{t("mrPrazno")}</p>
        ) : (
          stanje.racunalniki.map((r: SeznanjenRacunalnik) => {
            const z = r.zadnjaObremenitev;
            // NALOGA-102: brez kljuca drug racunalnik tega ne pozna - »Ni seznanjen« brez preverbe (nikoli lazna zelena ali rdeca)
            const razlog = !r.kljuc ? "ni-seznanjen" : z && !z.dosegljiv ? z.razlog : undefined;
            const dosegljiv = !r.kljuc ? false : z ? z.dosegljiv : undefined;
            return (
              <div
                key={r.id}
                className="flex flex-col gap-1.5 rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] p-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-sm">{r.ime}</span>
                  <div className="flex items-center gap-2">
                    {dosegljiv === true && (
                      <span className="rounded-full bg-[var(--color-moss)]/10 px-2 py-0.5 text-[var(--color-moss)] font-medium">
                        {t("mrDosegljiv")}
                      </span>
                    )}
                    {dosegljiv === false && razlog === "ni-seznanjen" && (
                      <>
                        <span className="rounded-full border border-[var(--color-rule)] px-2 py-0.5 text-[var(--color-moss)] font-medium">
                          {t("mrNiSeznanjen")}
                        </span>
                        <button type="button" onClick={() => setPokaziSeznani(true)} disabled={zaposlen} className="lina-gumb-majhen">
                          {t("mrSeznaniGumb")}
                        </button>
                      </>
                    )}
                    {dosegljiv === false && razlog !== "ni-seznanjen" && (
                      <span className="rounded-full bg-[var(--color-signal)]/10 px-2 py-0.5 text-[var(--color-signal)] font-medium">
                        {t(razlog === "ni-dovoljenja" ? "mrNiNaSeznamu" : razlog === "odtis" ? "mrOdtisNeUjema" : razlog === "rele" ? "mrPrekLinka"
                          : razlog === "odgovor" || razlog === "brez-naslova" ? "mrStanjeNeznano" : "mrNedosegljiv")}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void odstrani(r.id)}
                      disabled={zaposlen}
                      className="text-[var(--color-signal)] hover:underline"
                    >
                      {t("mrOdstraniGumb")}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[var(--color-moss)]">
                  {r.naslov && (
                    <span>
                      {r.naslov}:{r.vrata || 8446}
                    </span>
                  )}
                  {r.releId && <span>Link: {r.releId}</span>}
                  <span className="font-mono text-[13px]">
                    {r.odtis.slice(0, 16)}…
                  </span>
                </div>

                {/* NALOGA-112: po spremembi naslova (DHCP) - poisci isti racunalnik na novem naslovu ali seznani znova */}
                {r.kljuc && dosegljiv === false && (razlog === "nedosegljiv" || razlog === "odtis" || razlog === "brez-naslova") && (
                  <div className="mt-1 flex flex-col gap-1.5">
                    {razlog === "nedosegljiv" && <p className="text-[var(--color-moss)]">{t("mrNedosegljivNamig")}</p>}
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => { setNaslovZa(naslovZa === r.id ? null : r.id); setNovNaslovRac(""); setNapakaNaslova(""); }} aria-expanded={naslovZa === r.id} disabled={zaposlen} className="lina-gumb-majhen">
                        {t("mrNovNaslov")}
                      </button>
                      <button type="button" onClick={() => setPokaziSeznani(true)} disabled={zaposlen} className="lina-gumb-majhen">
                        {t("mrSeznaniZnova")}
                      </button>
                    </div>
                    {naslovZa === r.id && (
                      <form onSubmit={(e) => void poisciNaNaslovu(e, r.id)} className="flex flex-col gap-1">
                        <label className="flex flex-col gap-1">
                          <span className="text-[var(--color-moss)]">{t("mrNovNaslovOpis")}</span>
                          <input type="text" value={novNaslovRac} onChange={(e) => setNovNaslovRac(e.target.value)} className={POLJE} placeholder="192.168.1.100" autoFocus />
                        </label>
                        <button type="submit" disabled={zaposlen || !novNaslovRac.trim()} className="lina-gumb-majhen self-end">
                          {t("mrNovNaslovGumb")}
                        </button>
                        {napakaNaslova && <p role="alert" className="text-[var(--color-signal)]">{napakaNaslova}</p>}
                      </form>
                    )}
                  </div>
                )}

                {z && z.dosegljiv && (
                  <div className="mt-1 flex gap-3 text-[var(--color-moss)]">
                    <span>
                      {t("mrObremenitev")}: {(z.obremenitev5 ?? 0).toFixed(2)}
                    </span>
                    <span>•</span>
                    <span>
                      {t("mrProstRam")}: {z.prostMb ?? 0} MB
                    </span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Akcije */}
      <div className="flex flex-wrap gap-2">
        {IZMENJAVA_KLJUCEV_NAREJENA ? (
          <button
            type="button"
            onClick={() => void uskladiKljuce()}
            disabled={zaposlen || !stanje?.racunalniki.length}
            className="lina-gumb-majhen"
          >
            {t("mrUskladiKljuce")}
          </button>
        ) : (
          <p className="w-full text-xs opacity-70">{t("mrKljuciSeNi")}</p>
        )}
        <button
          type="button"
          onClick={() => setPokaziSeznani(!pokaziSeznani)}
          aria-expanded={pokaziSeznani}
          className="lina-gumb-majhen"
        >
          {pokaziSeznani ? t2("splZapri") : t("mrSeznanitevNaslov")}
        </button>
        <button
          type="button"
          onClick={() => setPokaziDodaj(!pokaziDodaj)}
          className="lina-gumb-majhen"
        >
          {pokaziDodaj ? t2("splZapri") : `+ ${t("mrDodajNaslov")}`}
        </button>
      </div>

      {/* NALOGA-102: seznanitev s kodo */}
      {pokaziSeznani && (
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] p-3 text-xs">
          <p className="font-medium text-sm">{t("mrSeznanitevNaslov")}</p>
          <p className="text-[var(--color-moss)]">{t("mrSeznanitevOpis")}</p>
          {mojaKoda && mojaKoda.do > Date.now() ? (
            <label className="flex flex-col gap-1">
              <span>{t("mrKodaTega").replace("{cas}", new Date(mojaKoda.do).toLocaleTimeString())}</span>
              <div className="flex gap-2">
                <input type="text" readOnly value={mojaKoda.niz} onFocus={(e) => e.currentTarget.select()} className={`${POLJE} flex-1 font-mono text-[13px]`} />
                <button type="button" onClick={() => void navigator.clipboard?.writeText(mojaKoda.niz)} className="lina-gumb-majhen">
                  {t("mrKopiraj")}
                </button>
              </div>
            </label>
          ) : (
            <button type="button" onClick={() => void odpriKodo()} disabled={zaposlen} className="lina-gumb-majhen self-start">
              {t("mrPokaziKodo")}
            </button>
          )}
          <form onSubmit={(e) => void seznani(e)} className="flex flex-col gap-1">
            <label className="flex flex-col gap-1">
              <span>{t("mrPrilepiKodo")}</span>
              <input type="text" value={tujaKoda} onChange={(e) => setTujaKoda(e.target.value)} className={`${POLJE} font-mono text-[13px]`} placeholder="lina-racunalnik-1.…" />
            </label>
            <button type="submit" disabled={zaposlen || !tujaKoda.trim()} className="lina-gumb-majhen self-end">
              {t("mrSeznaniGumb")}
            </button>
          </form>
        </div>
      )}

      {/* Obrazec za dodajanje */}
      {pokaziDodaj && (
        <form onSubmit={(e) => void dodaj(e)} className="flex flex-col gap-2 rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] p-3 text-xs">
          <label className="flex flex-col gap-1">
            <span>{t("mrIme")} *</span>
            <input
              type="text"
              required
              value={novoIme}
              onChange={(e) => setNovoIme(e.target.value)}
              className={POLJE}
              placeholder={t2("mrImeNamig")}
            />
          </label>

          <div className="grid grid-cols-3 gap-2">
            <label className="col-span-2 flex flex-col gap-1">
              <span>{t("mrNaslovPolje")}</span>
              <input
                type="text"
                value={novNaslov}
                onChange={(e) => setNovNaslov(e.target.value)}
                className={POLJE}
                placeholder="192.168.1.100"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span>{t("mrVrata")}</span>
              <input
                type="number"
                value={novaVrata}
                onChange={(e) => setNovaVrata(Number(e.target.value))}
                className={POLJE}
                placeholder="8446"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span>{t("mrOdtis")} * (SHA-256)</span>
            <input
              type="text"
              required
              value={novOdtis}
              onChange={(e) => setNovOdtis(e.target.value)}
              className={POLJE}
              placeholder={t2("moriId")}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span>{t("mrReleId")}</span>
            <input
              type="text"
              value={novReleId}
              onChange={(e) => setNovReleId(e.target.value)}
              className={POLJE}
              placeholder={t2("moriGlobalId")}
            />
          </label>

          {PREDAJA_NALOG_NAREJENA ? (
            <label className="mt-1 flex items-center gap-2">
              <input
                type="checkbox"
                checked={novDovoliPredajo}
                onChange={(e) => setNovDovoliPredajo(e.target.checked)}
              />
              <span>{t("mrDovoliPredajo")}</span>
            </label>
          ) : (
            <p className="mt-1 text-xs opacity-70">{t("mrPredajaSeNi")}</p>
          )}

          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPokaziDodaj(false)}
              className="lina-gumb-majhen"
            >
              {t2("splPreklici")}
            </button>
            <button
              type="submit"
              disabled={zaposlen || !novoIme.trim() || !novOdtis.trim()}
              className="lina-gumb-majhen"
            >
              {t("mrDodajGumb")}
            </button>
          </div>
        </form>
      )}

      {napaka && <p role="alert" className="text-xs text-[var(--color-signal)]">{napaka}</p>}
      {sporocilo && <p className="text-xs text-[var(--color-moss)]">{sporocilo}</p>}
    </div>
  );
}
