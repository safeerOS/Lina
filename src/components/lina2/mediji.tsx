import { useCallback, useEffect, useId, useRef, useState } from "react";
import { brezZamika } from "@/lib/lina/stopnja-opazovanja.ts";
import {
  dnevnaMotivacijaFn,
  izbrisiSpominPogovorovFn,
  nastaviSpominPogovorovFn,
  spominPogovorovFn,
  samoucenjeFn,
  zaslonStikaloFn,
  nastaviZaslonStikaloFn,
  povzetkiOpazovanjaFn,
  pozabiPovzetkeOpazovanjaFn,
  nastaviSamoucenjeFn,
  pozabiTemoFn,
  pozabiVseSamoucenjeFn,
  generirajSlikoFn,
  generirajVideoFn,
  knjiznicaSlikFn,
  medijPodatkiFn,
  nastaviCiscenjeKlicevFn,
  nastaviMotivacijoFn,
  motivacijaStanjeFn,
  nastaviSamodejniZagonFn,
  samodejniZagonFn,
  nastavitveZvokaFn,
  nastavitveGlasuFn,
  nastaviGlasTokFn,
  nastaviWhisperFn,
} from "@/lib/lina/functions.ts";
import { jezikVmesnika } from "@/lib/lina/besedila.ts";
import { t2 } from "./besedila.ts";
import { delPozdravaDomov, miselZaUro } from "./domov-povzetek.ts";
import { DOGODEK_POZABI } from "@/lib/lina/spomin-vmesnika.ts";

/**
 * Lina 2.0, 22. 11. 2026: okno Slike in video (generator Gemini image (od naloge 20; Imagen ugasnjen)/Veo iz slike-generator.server.ts in video-generator.server.ts),
 * kartica dnevne motivacije (Domov) in stikalo cistenja zvoka klicev (Nastavitve). Vse samo za lastnika; strezniske funkcije
 * so v functions.ts. Slike in video se berejo kot data URL na zahtevo (medijPodatkiFn), nikoli v klicih tajnice.
 */

type Zapis = { id: string; serija: string; cas: string; opis: string; prevedeno: boolean; vrsta?: "video"; sekund?: number };

const RAZMERJA_SLIKE = ["1:1", "3:4", "4:3", "9:16", "16:9"] as const;
const RAZMERJA_VIDEA = ["16:9", "9:16"] as const;
const DOLZINE = [4, 6, 8] as const;
const OZNAKA = "flex flex-col gap-1 text-sm";
const POLJE = "rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-2";

function sporocilo(e: unknown): string {
  return e instanceof Error && e.message ? e.message : t2("medNapaka");
}

export function MedijiPanel() {
  const [video, setVideo] = useState(false);
  const [opis, setOpis] = useState("");
  const [stevilo, setStevilo] = useState(1);
  const [razmerje, setRazmerje] = useState<string>("1:1");
  const [sekund, setSekund] = useState<number>(8);
  const [zvok, setZvok] = useState(true);
  const [serija, setSerija] = useState<string | null>(null);
  const [zasedeno, setZasedeno] = useState(false);
  const [napaka, setNapaka] = useState("");
  const [zavrnjenih, setZavrnjenih] = useState(0);
  const [zapisi, setZapisi] = useState<Zapis[] | null>(null);
  const [podatki, setPodatki] = useState<Record<string, { mime: string; url: string } | "napaka" | "nalagam">>({});

  const osvezi = useCallback(async () => {
    try {
      setZapisi((await knjiznicaSlikFn()).slike as Zapis[]);
    } catch {
      setZapisi([]);
    }
  }, []);
  useEffect(() => {
    void osvezi();
  }, [osvezi]);

  const nalozi = useCallback(async (id: string) => {
    setPodatki((p) => ({ ...p, [id]: "nalagam" }));
    try {
      const m = await medijPodatkiFn({ data: { id } });
      setPodatki((p) => ({ ...p, [id]: { mime: m.mime, url: m.podatki } }));
    } catch {
      setPodatki((p) => ({ ...p, [id]: "napaka" }));
    }
  }, []);

  function preklopiVrsto(v: boolean) {
    setVideo(v);
    setRazmerje(v ? "16:9" : "1:1");
  }

  async function ustvari() {
    setNapaka("");
    setZavrnjenih(0);
    setZasedeno(true);
    try {
      if (video) {
        const z = await generirajVideoFn({ data: { opis, sekund, razmerje, zvok, serija: serija ?? undefined } });
        setSerija(z.serija);
        await osvezi();
        void nalozi(z.id);
      } else {
        const izid = await generirajSlikoFn({ data: { opis, stevilo, razmerje, serija: serija ?? undefined } });
        setZavrnjenih(izid.zavrnjenih);
        if (izid.slike[0]) setSerija(izid.slike[0].serija);
        await osvezi();
        for (const s of izid.slike) void nalozi(s.id);
      }
    } catch (e) {
      setNapaka(sporocilo(e));
    } finally {
      setZasedeno(false);
    }
  }

  const razmerja = video ? RAZMERJA_VIDEA : RAZMERJA_SLIKE;

  return (
    <section className="mt-5 grid max-w-6xl gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]" aria-label={t2("medNaslov")}>
      <form
        className="flex flex-col gap-4 self-start rounded-3xl bg-[var(--color-sheet)] p-5 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          void ustvari();
        }}
      >
        <h2 className="display text-2xl">{t2("medNaslov")}</h2>
        <p className="text-sm text-[var(--color-moss)]">{t2("medNamig")}</p>
        <fieldset className="flex gap-2" aria-label={t2("medVrsta")}>
          {[false, true].map((v) => (
            <label key={String(v)} className="lina-izbira">
              <input type="radio" name="med-vrsta" checked={video === v} onChange={() => preklopiVrsto(v)} className="sr-only" />
              <span>{v ? t2("medVideo") : t2("medSlika")}</span>
            </label>
          ))}
        </fieldset>
        <label className={OZNAKA}>
          {t2("medOpis")}
          <textarea value={opis} maxLength={2000} rows={4} placeholder={t2("medOpisNamig")} onChange={(e) => setOpis(e.target.value)} className={`${POLJE} resize-y`} />
        </label>
        <label className={OZNAKA}>
          {t2("medRazmerje")}
          <select value={razmerje} onChange={(e) => setRazmerje(e.target.value)} className={POLJE}>
            {razmerja.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        {video ? (
          <>
            <label className={OZNAKA}>
              {t2("medDolzina")}
              <select value={sekund} onChange={(e) => setSekund(Number(e.target.value))} className={POLJE}>
                {DOLZINE.map((d) => (
                  <option key={d} value={d}>
                    {d} {t2("medSekund")}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={zvok} onChange={(e) => setZvok(e.target.checked)} />
              {t2("medZvok")}
            </label>
          </>
        ) : (
          <label className={OZNAKA}>
            {t2("medStevilo")}
            <select value={stevilo} onChange={(e) => setStevilo(Number(e.target.value))} className={POLJE}>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
        {serija ? (
          <p className="flex items-center gap-2 text-xs text-[var(--color-brass)]">
            {t2("medNizAktiven")}
            <button type="button" className="rounded-full px-3 py-1 text-xs text-[var(--color-signal)] hover:bg-[var(--color-surface)]" onClick={() => setSerija(null)}>
              {t2("medNizPrekini")}
            </button>
          </p>
        ) : null}
        {napaka ? (
          <p role="alert" className="text-sm text-[var(--color-signal)]">
            {napaka}
          </p>
        ) : null}
        {zavrnjenih > 0 ? (
          <p role="status" className="text-sm text-[var(--color-brass)]">
            {t2("medZavrnjenih")} {zavrnjenih}
          </p>
        ) : null}
        {zasedeno && video ? <p className="text-xs text-[var(--color-moss)]">{t2("medVideoCaka")}</p> : null}
        <button type="submit" disabled={zasedeno || !opis.trim()} className="self-start rounded-full bg-[var(--color-ink)] px-6 py-2.5 text-sm text-[var(--color-paper)] disabled:opacity-50">
          {zasedeno ? t2("medUstvarjam") : t2("medUstvari")}
        </button>
      </form>

      <div className="min-w-0 rounded-3xl bg-[var(--color-sheet)] p-5 sm:p-6">
        <h3 className="display text-xl">{t2("medKnjiznica")}</h3>
        {zapisi && zapisi.length === 0 ? <p className="mt-3 text-sm text-[var(--color-brass)]">{t2("medPrazno")}</p> : null}
        <ul className="lina-med-mreza mt-3">
          {(zapisi ?? []).map((z) => {
            const p = podatki[z.id];
            return (
              <li key={z.id} className="lina-med-kartica">
                <div className="lina-med-okvir">
                  {p && p !== "napaka" && p !== "nalagam" ? (
                    p.mime.startsWith("video/") ? (
                      <video src={p.url} controls preload="metadata" />
                    ) : (
                      <img src={p.url} alt={z.opis} />
                    )
                  ) : p === "napaka" ? (
                    <span className="text-xs text-[var(--color-signal)]">{t2("medNalaganjeNapaka")}</span>
                  ) : (
                    <button type="button" className="rounded-full px-3 py-1 text-xs hover:bg-[var(--color-surface)]" disabled={p === "nalagam"} onClick={() => void nalozi(z.id)}>
                      {p === "nalagam" ? t2("medNaklada") : `${t2("medPrikazi")} ${z.vrsta === "video" ? t2("medVideo").toLowerCase() : t2("medSlika").toLowerCase()}`}
                    </button>
                  )}
                </div>
                <p className="lina-med-opis" title={z.opis}>
                  {z.opis}
                </p>
                <p className="flex items-center justify-between gap-2 text-xs text-[var(--color-brass)]">
                  <span>{z.vrsta === "video" ? `${t2("medVideo")} · ${z.sekund ?? ""} ${t2("medSekund")}` : t2("medSlika")}</span>
                  <button type="button" className="rounded-full px-2 py-0.5 hover:bg-[var(--color-surface)]" onClick={() => setSerija(z.serija)}>
                    {t2("medNiz")}
                  </button>
                </p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

type PogledMotivacije = Awaited<ReturnType<typeof dnevnaMotivacijaFn>>;

/**
 * Kartica na Domovu: misel dneva (jutro, po 17. uri vecer). Izklopljena misel = kartice ni (lastnik 25. 11. 2026); vklop je v
 * Nastavitvah (MotivacijaStikalo). Dokler stanje ni znano, kartice ni (brez utripa); ob napaki ostane stalno besedilo (`rezerva`).
 */
/** `zdaj` = minutna ura Domova: misel in njena oznaka gresta po isti uri kot pozdrav, ob menjavi dela dneva se prebere znova. */
export function MotivacijaBesedilo({ rezerva, zdaj }: { rezerva: string; zdaj: Date }) {
  const [pogled, setPogled] = useState<PogledMotivacije | null>(null);
  const [napaka, setNapaka] = useState(false);
  // Misel dneva tvori model v slovenscini: v drugem jeziku vmesnika ostane stalno besedilo v tem jeziku (stanje se samo prebere).
  const slovensko = jezikVmesnika() === "sl";
  const delDneva = delPozdravaDomov(zdaj);
  const noc = delDneva === "noc";
  useEffect(() => {
    let zivo = true;
    // ponoci se nova misel ne tvori (jutranja nastane zjutraj): stanje se samo prebere
    (slovensko && !noc ? dnevnaMotivacijaFn() : motivacijaStanjeFn())
      .then((p) => {
        if (zivo) setPogled(p);
      })
      .catch(() => {
        if (zivo) setNapaka(true);
      });
    return () => {
      zivo = false;
    };
  }, [slovensko, noc, delDneva]);
  async function izklopi() {
    try {
      setPogled(await nastaviMotivacijoFn({ data: { popravek: { vklopljena: false } } }));
    } catch {
      /* ostane staro stanje */
    }
  }
  if (!pogled && !napaka) return null;
  if (pogled && !pogled.nastavitve.vklopljena) return null;
  const m = jezikVmesnika() !== "sl" || !pogled ? null : miselZaUro(pogled, zdaj);
  return (
    <aside className="lina-karta lina-majhni">
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7z" fill="var(--color-brass)" />
      </svg>
      {m ? (
        <span className="lina-mot">
          <small>
            {t2("motNaslov")}{m.oznaka ? ` · ${t2(m.oznaka)}` : ""}
          </small>
          <em>{m.besedilo}</em>
          <button type="button" className="lina-mot-gumb" onClick={() => void izklopi()}>
            {t2("motStikalo")}: ✓
          </button>
        </span>
      ) : (
        <em>{rezerva}</em>
      )}
    </aside>
  );
}

/** Stikalo v Nastavitvah: misel dneva na Domovu (privzeto vklopljena; izklop skrije kartico). */
export function MotivacijaStikalo({ razred }: { razred: string }) {
  const [vklop, setVklop] = useState<boolean | null>(null);
  const [napaka, setNapaka] = useState(false);
  useEffect(() => {
    let zivo = true;
    motivacijaStanjeFn()
      .then((p) => {
        if (zivo) setVklop(p.nastavitve.vklopljena);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  async function spremeni(nov: boolean) {
    setNapaka(false);
    const prej = vklop;
    setVklop(nov);
    try {
      setVklop((await nastaviMotivacijoFn({ data: { popravek: { vklopljena: nov } } })).nastavitve.vklopljena);
    } catch {
      setVklop(prej);
      setNapaka(true);
    }
  }
  if (vklop === null) return null;
  return (
    <div className="mt-4">
      <label className={razred}>
        <input type="checkbox" checked={vklop} onChange={(e) => void spremeni(e.target.checked)} />
        {t2("motStikalo")}
      </label>
      {napaka ? (
        <p role="alert" className="text-xs text-[var(--color-signal)]">
          {t2("motNapaka")}
        </p>
      ) : null}
    </div>
  );
}

/** Stikalo v Nastavitvah: zagon ob prijavi (naloga 21, privzeto vklopljeno; Lina tece v ozadju). */
export function SamodejniZagonStikalo({ razred }: { razred: string }) {
  const [stanje, setStanje] = useState<Awaited<ReturnType<typeof samodejniZagonFn>> | null>(null);
  const [napaka, setNapaka] = useState(false);
  useEffect(() => {
    let zivo = true;
    samodejniZagonFn()
      .then((s) => {
        if (zivo) setStanje(s);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  async function spremeni(vklop: boolean) {
    setNapaka(false);
    const prej = stanje;
    if (prej) setStanje({ ...prej, vklop });
    try {
      setStanje(await nastaviSamodejniZagonFn({ data: { vklop } }));
    } catch {
      setStanje(prej);
      setNapaka(true);
    }
  }
  if (!stanje) return null;
  return (
    <div className="mt-4">
      <label className={razred}>
        <input type="checkbox" checked={stanje.vklop} onChange={(e) => void spremeni(e.target.checked)} />
        {t2("zagonStikalo")}
      </label>
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("zagonOpis")}</p>
      {!stanje.naVoljo ? <p className="mt-1 text-xs text-[var(--color-moss)]">{t2(stanje.windows ? "zagonWindowsNepreverjeno" : "zagonNiNaVoljo")}</p> : null}
      {stanje.tuj ? <p className="mt-1 text-xs text-[var(--color-brass)]">{t2("zagonTuj")}</p> : null}
      {napaka ? (
        <p role="alert" className="text-xs text-[var(--color-signal)]">
          {t2("zagonNapaka")}
        </p>
      ) : null}
    </div>
  );
}

/** Stikalo v Nastavitvah: ciscenje zvoka klicev (privzeto vklopljeno, izklop vedno na voljo). */
export function CiscenjeZvokaStikalo({ razred }: { razred: string }) {
  const [vklop, setVklop] = useState<boolean | null>(null);
  const [napaka, setNapaka] = useState(false);
  useEffect(() => {
    let zivo = true;
    nastavitveZvokaFn()
      .then((n) => {
        if (zivo) setVklop(n.ciscenjeKlicev);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  async function spremeni(nov: boolean) {
    setNapaka(false);
    const prej = vklop;
    setVklop(nov);
    try {
      setVklop((await nastaviCiscenjeKlicevFn({ data: { vklop: nov } })).ciscenjeKlicev);
    } catch {
      setVklop(prej);
      setNapaka(true);
    }
  }
  if (vklop === null) return null;
  return (
    <div className="mt-4">
      <label className={razred}>
        <input type="checkbox" checked={vklop} onChange={(e) => void spremeni(e.target.checked)} />
        {t2("zvokCiscenje")}
      </label>
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("zvokCiscenjeOpis")}</p>
      {napaka ? (
        <p role="alert" className="text-xs text-[var(--color-signal)]">
          {t2("zvokNapaka")}
        </p>
      ) : null}
    </div>
  );
}

/**
 * F5 glas v Nastavitvah: takojsnji ukazi med govorjenjem (privzeto vklopljeno) in lokalni Whisper (privzeto izklopljen, ker zahteva
 * prenos). Gumb »Pripravi ukaz« samo PRIKAZE ukaz za lastnika; Lina nicesar ne prenese (prenos potrebuje lastnikov »da«).
 */
export function GlasNastavitve({ razred }: { razred: string }) {
  type Stanje = Awaited<ReturnType<typeof nastavitveGlasuFn>>;
  const [s, setS] = useState<Stanje | null>(null);
  const [ukaz, setUkaz] = useState(false);
  const [napaka, setNapaka] = useState(false);
  useEffect(() => {
    let zivo = true;
    nastavitveGlasuFn()
      .then((n) => {
        if (zivo) setS(n);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  async function tok(vklop: boolean) {
    setNapaka(false);
    try {
      const r = await nastaviGlasTokFn({ data: { vklop } });
      setS((p) => (p ? { ...p, tok: r.vklop } : p));
    } catch {
      setNapaka(true);
    }
  }
  async function whisper(izbran: boolean) {
    setNapaka(false);
    try {
      const w = await nastaviWhisperFn({ data: { izbran } });
      setS((p) => (p ? { ...p, whisper: { ...p.whisper, ...w } } : p));
    } catch {
      setNapaka(true);
    }
  }
  if (!s) return null;
  const w = s.whisper;
  return (
    <div className="mt-4">
      <label className={razred}>
        <input type="checkbox" checked={s.tok} onChange={(e) => void tok(e.target.checked)} />
        {t2("glasTok")}
      </label>
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("glasTokOpis")}</p>
      <label className={`${razred} mt-3`}>
        <input type="checkbox" checked={w.izbran} disabled={!w.pripravljen && !w.izbran} onChange={(e) => void whisper(e.target.checked)} />
        {t2("whisperIzberi")}
      </label>
      <p className="mt-1 text-xs text-[var(--color-moss)]">
        {t2("whisperOpis")} {w.datoteka} ({Math.round(w.velikost / 1_048_576)} MB).
      </p>
      {w.pripravljen ? (
        <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("whisperPripravljen")}</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-[var(--color-moss)]">
            {w.binarka ? null : t2("whisperBrezBinarke")} {w.model ? null : t2("whisperBrezModela")}
          </p>
          <button type="button" className="lina-gumb-majhen mt-2" aria-expanded={ukaz} onClick={() => setUkaz((x) => !x)}>
            {t2("whisperPripravi")}
          </button>
          {ukaz ? (
            <>
              <p className="mt-2 text-xs text-[var(--color-moss)]">{t2("whisperUkazOpis")}</p>
              <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all text-xs" tabIndex={0}>{w.ukaz}</pre>
            </>
          ) : null}
        </>
      )}
      {napaka ? (
        <p role="alert" className="text-xs text-[var(--color-signal)]">
          {t2("zvokNapaka")}
        </p>
      ) : null}
    </div>
  );
}

/** Stikalo v Nastavitvah: spomin pogovorov (lastnik 22. 11. 2026: privzeto vklopljeno, brez potrjevanja) in brisanje z dvostopenjsko potrditvijo. */
export function SpominPogovorovStikalo({ razred }: { razred: string }) {
  const [vklop, setVklop] = useState<boolean | null>(null);
  const [potrdi, setPotrdi] = useState(false);
  const [sporocilo, setSporocilo] = useState("");
  useEffect(() => {
    let zivo = true;
    spominPogovorovFn()
      .then((n) => {
        if (zivo) setVklop(n.vklopljen);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  async function spremeni(nov: boolean) {
    setSporocilo("");
    const prej = vklop;
    setVklop(nov);
    try {
      setVklop((await nastaviSpominPogovorovFn({ data: { vklop: nov } })).vklopljen);
    } catch {
      setVklop(prej);
      setSporocilo(t2("spominNapaka"));
    }
  }
  async function izbrisi() {
    setPotrdi(false);
    try {
      await izbrisiSpominPogovorovFn();
      setSporocilo(t2("spominIzbrisano"));
    } catch {
      setSporocilo(t2("spominNapaka"));
    }
  }
  if (vklop === null) return null;
  return (
    <div className="mt-4">
      <label className={razred}>
        <input type="checkbox" checked={vklop} onChange={(e) => void spremeni(e.target.checked)} />
        {t2("spominNaslov")}
      </label>
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("spominOpis")}</p>
      {potrdi ? (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          {t2("spominPotrdi")}
          <button type="button" className="rounded-full px-3 py-1 text-[var(--color-signal)] hover:bg-[var(--color-surface)]" onClick={() => void izbrisi()}>
            {t2("spominDa")}
          </button>
          <button type="button" className="rounded-full px-3 py-1 hover:bg-[var(--color-surface)]" onClick={() => setPotrdi(false)}>
            {t2("spominNe")}
          </button>
        </p>
      ) : (
        <button type="button" className="mt-2 rounded-full px-3 py-1 text-xs text-[var(--color-signal)] hover:bg-[var(--color-surface)]" onClick={() => setPotrdi(true)}>
          {t2("spominIzbrisi")}
        </button>
      )}
      {sporocilo ? (
        <p role="status" className="text-xs text-[var(--color-brass)]">
          {sporocilo}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Naloga 43 + NALOGA-67: opazovanje racunalnika po stopnjah (Nikoli / Samo ko dam nalogo / Obcasni povzetki / Sproti), privzeto
 * »Samo ko dam nalogo«; pri obcasnih in sprotnih povzetkih seznam, kaj je Lina videla in zakaj, z izbrisom.
 */
const STOPNJE = [
  { id: "nikoli", napis: "opNikoli", opis: "opNikoliOpis" },
  { id: "naloga", napis: "opNaloga", opis: "opNalogaOpis" },
  { id: "obcasno", napis: "opObcasno", opis: "opObcasnoOpis" },
  { id: "sproti", napis: "opSproti", opis: "opSprotiOpis" },
] as const;
type Stopnja = (typeof STOPNJE)[number]["id"];

export function ZaslonStikalo({ razred }: { razred: string }) {
  const [stopnja, setStopnja] = useState<Stopnja | null>(null);
  const [povzetki, setPovzetki] = useState<Array<{ cas: string; okno: string; opis: string; zakaj: "obcasno" | "sproti" }>>([]);
  const [sporocilo, setSporocilo] = useState("");
  const [caka, setCaka] = useState(false);
  const zahteva = useRef(0);
  // zadnja stopnja, ki jo je potrdil streznik (naloga 78: od nje se meri, ali je izbira dvig)
  const potrjena = useRef<Stopnja>("nikoli");
  const ime = useId();
  // »Pozabi« (Zasebnost) izbrise povzetke tudi na strezniku: seznam se izprazni takoj
  useEffect(() => {
    const pozabi = () => setPovzetki([]);
    window.addEventListener(DOGODEK_POZABI, pozabi);
    return () => window.removeEventListener(DOGODEK_POZABI, pozabi);
  }, []);
  useEffect(() => {
    let zivo = true;
    zaslonStikaloFn()
      .then((n) => {
        if (!zivo) return;
        potrjena.current = n.stopnja;
        setStopnja(n.stopnja);
      })
      .catch(() => undefined);
    povzetkiOpazovanjaFn()
      .then((n) => {
        if (zivo) setPovzetki(n.povzetki);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  // prehod s puscicami cez visje stopnje ni izbira: dvig nad potrjeno stopnjo gre na streznik sele, ko ostane izbran 700 ms; umik takoj.
  // Vsaka izbira razveljavi odgovor prejsnje zahteve; ob napaki se prebere pravo stanje streznika.
  const zamik = useRef<number | null>(null);
  function izberi(nov: Stopnja) {
    setSporocilo("");
    ++zahteva.current;
    setStopnja(nov);
    setCaka(true);
    if (zamik.current !== null) window.clearTimeout(zamik.current);
    zamik.current = null;
    if (brezZamika(nov, potrjena.current)) {
      // umik velja takoj tudi za naslednjo izbiro (dvig takoj za njim caka zamik, tudi ce odgovor se ni prisel)
      potrjena.current = nov;
      return void spremeni(nov);
    }
    zamik.current = window.setTimeout(() => {
      zamik.current = null;
      // poslan dvig steje kot potrjen: umik takoj za njim gre takoj (se ob odhodu ne zavrze), dvig nad njim spet caka
      potrjena.current = nov;
      void spremeni(nov);
    }, 700);
  }
  // naloga 78: odhod z zaslona pred iztekom zamika visjo stopnjo zavrze (ob dvomu velja nizja, ki je ze na strezniku)
  useEffect(
    () => () => {
      if (zamik.current !== null) window.clearTimeout(zamik.current);
      zamik.current = null;
    },
    [],
  );
  async function spremeni(nov: Stopnja) {
    const moja = ++zahteva.current;
    try {
      const r = await nastaviZaslonStikaloFn({ data: { stopnja: nov } });
      // odgovor starejse zahteve ne premakne potrjene stopnje (zastarel visji odgovor bi dovolil dvig brez zamika)
      if (moja !== zahteva.current) return;
      potrjena.current = r.stopnja;
      setStopnja(r.stopnja);
      // nizja stopnja izbrise povzetke na strezniku
      if (nov === "nikoli" || nov === "naloga") setPovzetki([]);
    } catch {
      if (moja !== zahteva.current) return;
      setSporocilo(t2("zaslonNapaka"));
      await zaslonStikaloFn()
        .then((n) => {
          if (moja !== zahteva.current) return;
          potrjena.current = n.stopnja;
          setStopnja(n.stopnja);
        })
        .catch(() => undefined);
    } finally {
      if (moja === zahteva.current) setCaka(false);
    }
  }
  async function pozabiPovzetke() {
    setSporocilo("");
    try {
      setPovzetki((await pozabiPovzetkeOpazovanjaFn()).povzetki);
      setSporocilo(t2("opIzbrisano"));
    } catch {
      setSporocilo(t2("zaslonNapaka"));
    }
  }
  if (stopnja === null) return null;
  return (
    <fieldset className="mt-4">
      <legend className="text-xs font-semibold">{t2("opNaslov")}</legend>
      {STOPNJE.map((s) => (
        <div key={s.id}>
          <label className={razred}>
            <input type="radio" name={`op-${ime}`} value={s.id} checked={stopnja === s.id} aria-busy={caka} aria-describedby={`op-${ime}-${s.id}`} onChange={() => izberi(s.id)} />
            {t2(s.napis)}
          </label>
          <p id={`op-${ime}-${s.id}`} className="ml-6 text-xs text-[var(--color-moss)]">{t2(s.opis)}</p>
        </div>
      ))}
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("opSkupno")}</p>
      {povzetki.length ? (
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer">{t2("opPovzetki")} ({povzetki.length})</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {[...povzetki].reverse().map((p) => (
              <li key={p.cas} className="rounded-lg border border-[var(--color-rule)] p-2">
                <p className="font-medium">{new Date(p.cas).toLocaleString()} · {p.okno}</p>
                <p className="text-[var(--color-moss)]">{t2(p.zakaj === "sproti" ? "opZakajSproti" : "opZakajObcasno")}</p>
                <p className="whitespace-pre-wrap break-words">{p.opis}</p>
              </li>
            ))}
          </ul>
          <button type="button" className="lina-gumb-majhen mt-2" onClick={() => void pozabiPovzetke()}>{t2("opPozabiPovzetke")}</button>
        </details>
      ) : null}
      {sporocilo ? (
        <p role="status" className="text-xs text-[var(--color-brass)]">
          {sporocilo}
        </p>
      ) : null}
    </fieldset>
  );
}

/** Stikalo v Nastavitvah: samoucenje Line (lastnik 22. 11. 2026: privzeto vklopljeno), seznam naucenih tem, pozabi posamezno ali vse. */
export function SamoucenjeStikalo({ razred }: { razred: string }) {
  const [s, setS] = useState<{ vklopljen: boolean; teme: Array<{ tema: string; poglavij: number }> } | null>(null);
  const [potrdi, setPotrdi] = useState(false);
  const [sporocilo, setSporocilo] = useState("");
  useEffect(() => {
    let zivo = true;
    samoucenjeFn()
      .then((n) => {
        if (zivo) setS(n);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  async function osvezi(sporoc = "") {
    try {
      setS(await samoucenjeFn());
      setSporocilo(sporoc);
    } catch {
      setSporocilo(t2("uciNapaka"));
    }
  }
  async function spremeni(nov: boolean) {
    setSporocilo("");
    try {
      await nastaviSamoucenjeFn({ data: { vklop: nov } });
      await osvezi();
    } catch {
      setSporocilo(t2("uciNapaka"));
    }
  }
  async function pozabi(tema?: string) {
    setPotrdi(false);
    try {
      if (tema) await pozabiTemoFn({ data: { tema } });
      else await pozabiVseSamoucenjeFn();
      await osvezi(t2("uciIzbrisano"));
    } catch {
      setSporocilo(t2("uciNapaka"));
    }
  }
  if (s === null) return null;
  return (
    <div className="mt-4">
      <label className={razred}>
        <input type="checkbox" checked={s.vklopljen} onChange={(e) => void spremeni(e.target.checked)} />
        {t2("uciNaslov")}
      </label>
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("uciOpis")}</p>
      {s.teme.length === 0 ? <p className="mt-1 text-xs">{t2("uciPrazno")}</p> : null}
      <ul className="mt-1 grid gap-1 text-xs">
        {s.teme.map((x) => (
          <li key={x.tema} className="flex items-center gap-2">
            <span>
              {x.tema} ({x.poglavij})
            </span>
            <button type="button" className="rounded-full px-3 py-1 text-[var(--color-signal)] hover:bg-[var(--color-surface)]" onClick={() => void pozabi(x.tema)}>
              {t2("uciPozabi")}
            </button>
          </li>
        ))}
      </ul>
      {s.teme.length > 0 ? (
        potrdi ? (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            {t2("uciPotrdi")}
            <button type="button" className="rounded-full px-3 py-1 text-[var(--color-signal)] hover:bg-[var(--color-surface)]" onClick={() => void pozabi()}>
              {t2("spominDa")}
            </button>
            <button type="button" className="rounded-full px-3 py-1 hover:bg-[var(--color-surface)]" onClick={() => setPotrdi(false)}>
              {t2("spominNe")}
            </button>
          </p>
        ) : (
          <button type="button" className="mt-2 rounded-full px-3 py-1 text-xs text-[var(--color-signal)] hover:bg-[var(--color-surface)]" onClick={() => setPotrdi(true)}>
            {t2("uciPozabiVse")}
          </button>
        )
      ) : null}
      {sporocilo ? (
        <p role="status" className="text-xs text-[var(--color-brass)]">
          {sporocilo}
        </p>
      ) : null}
    </div>
  );
}
