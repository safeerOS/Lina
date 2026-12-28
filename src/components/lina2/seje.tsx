import { useCallback, useEffect, useState } from "react";
import { dnevnikDelaFn, odpriMapoProjektaFn, stanjeOrkestratorjaFn, ukazOrkestratorjaFn } from "@/lib/lina/functions.ts";
import type { StanjeOrkestratorja } from "@/lib/lina/orkestrator.server.ts";
import { izidDela, type OdlocitevSeje, type VrsticaSeje } from "@/lib/lina/seje.ts";
import type { IzidMapeNaloge } from "@/lib/lina/mapa-naloge.server.ts";
import { datumInUra } from "@/lib/lina/ui-videz.ts";
import { t } from "@/lib/lina/besedila.ts";
import { intervalVidno } from "@/components/vidno-interval.ts";
import { besediloOcene, t2, type Beseda2 } from "./besedila.ts";
import { pokaziKartico } from "./obvestila-vprasanj.ts";

/**
 * Seje: vsaka naloga je ena vrstica v seznamu (naslov in čas), razvrščene v skupine »Čaka tebe«, »Dela« in »Zadnje«;
 * izbrana seja pokaže svoj potek. Kar potrebuje lastnikovo odločitev, je v seji v enem okvirju z enim vprašanjem.
 * Poudarjena barva (signal) je samo na glavnem gumbu in na števcu čakajočih.
 */

type Naloga = StanjeOrkestratorja["naloge"][number];
type Projekt = StanjeOrkestratorja["projekti"][number];
type Ukaz = (u: Record<string, unknown>) => Promise<boolean>;

const VPRASANJE: Record<OdlocitevSeje, Beseda2> = {
  listina: "cakaListina",
  odobritev: "cakaOdobritev",
  vprasanje: "cakaVprasanje",
  nadaljuj: "cakaNadaljuj",
};

/** Zakaj Lina ustavljenega dela ni nadaljevala sama (lastnikova ustavitev in neznan razlog nimata pojasnila). */
const SAMA_NE: Partial<Record<NonNullable<Projekt["samaNe"]>, Beseda2>> = {
  meja: "cakaNeMeja",
  izcrpano: "cakaNeIzcrpano",
  program: "cakaNeProgram",
  okuzeno: "cakaNeOkuzeno",
  varnost: "cakaNeVarnost",
  izklopljeno: "cakaNeIzklopljeno",
};

const GLAVNI = "rounded-full bg-[var(--color-ink-fill)] px-5 py-1.5 text-sm font-medium text-[var(--lina2-na-polnilu)] disabled:opacity-50";
const TIHI = "rounded-full px-4 py-1.5 text-sm text-[var(--color-moss)] hover:text-[var(--color-ink)] disabled:opacity-50";

/** Stanje orkestratorja za seznam sej in dok: hitro osveževanje samo, dokler kaj teče (`mirnoMs`: sicer); skrito okno ne poizveduje. */
export function useStanjeSej(vklopljeno = true, mirnoMs = 30_000): [StanjeOrkestratorja | null, (st: StanjeOrkestratorja) => void] {
  const [st, setSt] = useState<StanjeOrkestratorja | null>(null);
  const osvezi = useCallback(() => void stanjeOrkestratorjaFn().then(setSt).catch(() => undefined), []);
  const dejavno = !!st?.naloge.some((n) => !["koncano", "ustavljeno", "napaka"].includes(n.faza) && !n.nepreverjeno);
  useEffect(() => {
    if (!vklopljeno) return;
    osvezi();
    return intervalVidno(osvezi, dejavno ? 2000 : mirnoMs);
  }, [dejavno, osvezi, vklopljeno, mirnoMs]);
  return [st, setSt];
}

/** Preklop med pogovorom in nalogami na isti strani; ob nalogah je število sej, ki čakajo lastnika. */
export function PreklopNacina({ nacin, onNacin, cakajo }: { nacin: "pogovor" | "naloge"; onNacin: (n: "pogovor" | "naloge") => void; cakajo: number }) {
  const gumb = (aktiven: boolean) => `flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-sm ${aktiven ? "bg-[var(--color-surface)] font-medium text-[var(--color-ink)]" : "text-[var(--color-moss)] hover:text-[var(--color-ink)]"}`;
  return (
    <div role="group" aria-label={t2("sejeNacin")} className="flex gap-1 rounded-full bg-[var(--color-sheet)] p-1">
      <button type="button" aria-pressed={nacin === "pogovor"} className={gumb(nacin === "pogovor")} onClick={() => onNacin("pogovor")}>{t2("sejeNacinPogovor")}</button>
      <button type="button" aria-pressed={nacin === "naloge"} className={gumb(nacin === "naloge")} onClick={() => onNacin("naloge")}>
        {t2("sejeNacinNaloge")}
        {cakajo > 0 ? (
          <span className="min-w-5 rounded-full bg-[var(--color-ink-fill)] px-1.5 text-center text-xs font-medium tabular-nums text-[var(--lina2-na-polnilu)]">
            <span className="sr-only">{t2("sejeSCaka")}: </span>{cakajo}
          </span>
        ) : null}
      </button>
    </div>
  );
}

const VRSTICA = "flex w-full flex-col rounded-xl px-3 py-2 text-left";
const barvaVrstice = (aktivna: boolean) => (aktivna ? "bg-[var(--color-surface)]" : "hover:bg-[var(--color-surface)]");

/** Dnevnik dela: bere se šele ob odprtju. */
function DnevnikDela() {
  const [d, setD] = useState<Awaited<ReturnType<typeof dnevnikDelaFn>> | null>(null);
  const [isci, setIsci] = useState("");
  const q = isci.trim().toLowerCase();
  const zapisi = d?.zapisi.filter((z) => !q || [z.cilj, z.porocilo, ...z.spremembe].join(" ").toLowerCase().includes(q)) ?? [];
  return (
    <details className="px-3 text-sm" onToggle={(e) => { if (e.currentTarget.open) void dnevnikDelaFn().then(setD).catch(() => undefined); }}>
      <summary className="cursor-pointer text-[var(--color-moss)]">{t2("dnevnikDela")}</summary>
      {d ? (
        <>
          <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("dnevnikTeden")} {d.teden.uspele} / {d.teden.vse}</p>
          <p className="text-xs text-[var(--color-moss)]">{t2("dnevnikRacunalnik")} {d.racunalnik.diskProsto ?? "?"} GB · {t2("dnevnikPomnilnik")} {d.racunalnik.pomnilnikProsto} GB · {t2("dnevnikObremenitev")} {d.racunalnik.obremenitev} %</p>
          <p className="text-xs text-[var(--color-moss)]">{t2("dnevnikKopije")} {d.kopije.vse - d.kopije.pokvarjene.length} / {d.kopije.vse}</p>
          {d.kopije.pokvarjene.map((p, i) => <p key={i} className="break-all text-xs">{p}</p>)}
          <input type="search" value={isci} onChange={(e) => setIsci(e.target.value)} placeholder={t2("dnevnikIsci")} aria-label={t2("dnevnikIsci")} className="mt-2 w-full rounded border border-[var(--color-moss)] bg-transparent px-2 py-1" />
          <ul className="mt-1 flex flex-col gap-2">
            {zapisi.map((z) => (
              <li key={`${z.id}-${z.cas}`} className="break-words">
                <p className="text-[var(--color-ink)]">{z.cilj}</p>
                <p className="text-xs text-[var(--color-moss)]">{datumInUra(new Date(z.cas))} · {t2(izidDela(z))}{z.nepreverjene ? ` · ${t2("dnevnikNepreverjene")} ${z.nepreverjene}` : ""}</p>
                {z.spremembe.map((x, i) => <p key={i} className="text-xs text-[var(--color-moss)]">{x}</p>)}
                {z.porocilo ? <p className="text-xs">{z.porocilo}</p> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </details>
  );
}

export function SejeSeznam({
  seje,
  izbrana,
  onIzberi,
  prva,
  onStanje,
}: {
  seje: readonly VrsticaSeje[];
  izbrana: string | null;
  onIzberi: (id: string | null) => void;
  /** Dejanje nad sejami (na strani Pogovor: nova naloga); izbrano je, ko ni izbrana nobena seja. */
  prva?: string;
  /** Podan: seje se da označiti in izbrisati več naenkrat; po brisanju vrne novo stanje. */
  onStanje?: (st: StanjeOrkestratorja) => void;
}) {
  const [oznacene, setOznacene] = useState<ReadonlySet<string> | null>(null);
  const [brise, setBrise] = useState(false);
  const [ostalo, setOstalo] = useState(0);
  // samo Linine seje, ki ne delajo (seje zunanjih agentov imajo drugačen ID)
  const zaBris = seje.filter((s) => s.stanje !== "dela" && /^[op]-/.test(s.id));
  async function izbrisi() {
    const izbrane = zaBris.filter((s) => oznacene?.has(s.id));
    if (!izbrane.length || !window.confirm(`${t2("sejeIzbrisiOznaceneVprasanje")} ${izbrane.length}`)) return;
    setBrise(true);
    let neuspelih = 0;
    for (const s of izbrane) {
      const r = await ukazOrkestratorjaFn({ data: { ukaz: s.id.startsWith("p-") ? { vrsta: "projekt-izbrisi", projekt: s.id } : { vrsta: "izbrisi", id: s.id } } }).catch(() => null);
      if (r?.ok) onStanje?.(r.stanje);
      else neuspelih++;
    }
    setBrise(false);
    setOstalo(neuspelih);
    setOznacene(null);
    onIzberi(null);
  }
  const preklopi = (id: string) => setOznacene((o) => {
    const n = new Set(o);
    if (!n.delete(id)) n.add(id);
    return n;
  });
  // vrstni red skupin je isti kot vrstni red sej iz sejeIzStanja (čaka, dela, ostalo)
  const skupine: Array<{ naslov: Beseda2; seje: VrsticaSeje[] }> = [
    { naslov: "sejeSCaka", seje: seje.filter((s) => s.stanje === "caka") },
    { naslov: "sejeSDela", seje: seje.filter((s) => s.stanje === "dela") },
    { naslov: "sejeZadnje", seje: seje.filter((s) => s.stanje !== "caka" && s.stanje !== "dela") },
  ].filter((g) => g.seje.length > 0) as Array<{ naslov: Beseda2; seje: VrsticaSeje[] }>;
  return (
    <nav aria-label={t2("sejeNaslov")} className="flex max-h-56 shrink-0 flex-col gap-4 overflow-y-auto lg:max-h-none lg:w-60">
      {prva ? (
        <button type="button" aria-current={izbrana === null ? "page" : undefined} className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-[var(--color-ink)] ${barvaVrstice(izbrana === null)}`} onClick={() => onIzberi(null)}>
          <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
          {prva}
        </button>
      ) : null}
      {onStanje && zaBris.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1 px-1">
          {oznacene ? (
            <>
              <button type="button" disabled={brise} className={TIHI} onClick={() => setOznacene(new Set(zaBris.map((s) => s.id)))}>{t2("sejeOznaciVse")}</button>
              <button type="button" disabled={brise || oznacene.size === 0} className={GLAVNI} onClick={() => void izbrisi()}>{t("orkIzbrisi")} ({oznacene.size})</button>
              <button type="button" disabled={brise} className={TIHI} onClick={() => setOznacene(null)}>{t2("sejePreklici")}</button>
            </>
          ) : <button type="button" className={TIHI} onClick={() => { setOstalo(0); setOznacene(new Set()); }}>{t2("sejeOznaci")}</button>}
        </div>
      ) : null}
      {ostalo > 0 ? <p role="alert" className="px-3 text-sm text-[var(--color-signal)]">{t2("sejeNiIzbrisanih")} {ostalo}</p> : null}
      {skupine.map((g) => (
        <section key={g.naslov} aria-label={t2(g.naslov)}>
          <h3 className="px-3 pb-1 text-xs text-[var(--color-moss)]">{t2(g.naslov)}</h3>
          <ul className="flex flex-col gap-0.5">
            {g.seje.map((s) => (
              <li key={s.id} className="flex items-start gap-1">
                {oznacene && zaBris.some((x) => x.id === s.id) ? (
                  <input type="checkbox" className="mt-3 h-4 w-4 shrink-0" aria-label={s.naslov} checked={oznacene.has(s.id)} disabled={brise} onChange={() => preklopi(s.id)} />
                ) : null}
                <button type="button" aria-current={izbrana === s.id ? "page" : undefined} className={`${VRSTICA} ${barvaVrstice(izbrana === s.id)}`} onClick={() => onIzberi(s.id)}>
                  <span className={`line-clamp-2 break-words text-sm text-[var(--color-ink)] ${s.stanje === "caka" ? "font-medium" : ""}`}>{s.naslov}</span>
                  <span className="flex gap-2 text-xs tabular-nums text-[var(--color-moss)]">
                    {/* v skupini »Zadnje« sta dve stanji, zato ustavljena seja to pove z besedo */}
                    {s.stanje === "ustavljeno" ? <span>{t2("sejeSUstavljeno")}</span> : null}
                    {s.delaMs !== undefined && s.delaMs >= 60_000 ? <span>{t2("sejeDelaMin").replace("{n}", String(Math.floor(s.delaMs / 60_000)))}</span> : <span>{datumInUra(new Date(s.cas))}</span>}
                  </span>
                  {/* zamisel »Now« iz dsh-Go (AGPL-3.0); koda je nasa. Besedilo je podatek naloge, zato samo izpis */}
                  {s.zdaj ? <span className="line-clamp-2 break-words text-xs text-[var(--color-moss)]">{s.zdaj}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <DnevnikDela />
      {seje.length === 0 ? <p className="px-3 text-sm text-[var(--color-moss)]">{t2("sejePrazno")}</p> : null}
    </nav>
  );
}

/** En okvir z enim vprašanjem in vsemi odgovori nanj: kaj seja potrebuje od lastnika. Odobritev in odgovor imata podrobnosti tik pod okvirjem. */
export function CakaTebe({ odlocitev, n, p, zaposlen, onUkaz }: { odlocitev: OdlocitevSeje; n: Naloga | null; p: Projekt | null; zaposlen: boolean; onUkaz: Ukaz }) {
  const naOdlocitev = (id: string) => {
    const e = document.getElementById(id);
    if (e) pokaziKartico(e);
  };
  return (
    <section id="seja-caka" tabIndex={-1} aria-label={t2("cakaNaslov")} className="rounded-2xl bg-[var(--color-surface)] p-4 sm:p-5">
      <p role="status" aria-atomic="true" className="text-base font-semibold text-[var(--color-ink)]">
        {odlocitev === "vprasanje" && n?.cakanje?.vprasanje ? n.cakanje.vprasanje : t2(VPRASANJE[odlocitev])}
      </p>
      {odlocitev === "listina" ? <p className="mt-1 text-sm text-[var(--color-moss)]">{t2("cakaListinaNamig")}</p> : null}
      {/* potrditev tukaj potrdi tudi okvirno oceno, zato jo lastnik vidi ob gumbu */}
      {odlocitev === "listina" && p?.listina && !p.listina.potrjeno ? <p className="mt-1 text-sm text-[var(--color-ink)]">{besediloOcene(p.ocena)}</p> : null}
      {odlocitev === "nadaljuj" && p?.samaNe && SAMA_NE[p.samaNe] ? <p className="mt-1 text-sm text-[var(--color-moss)]">{t2(SAMA_NE[p.samaNe]!)}</p> : null}
      <div className="mt-3 flex flex-wrap items-center gap-1">
        {odlocitev === "listina" && p?.listina ? (
          <>
            <button type="button" disabled={zaposlen} className={GLAVNI} onClick={() => void onUkaz({ vrsta: "projekt-potrdi", projekt: p.id, zgostitev: p.listina!.zgostitev })}>{t2("prPotrdi")}</button>
            <button type="button" disabled={zaposlen} className={TIHI} onClick={() => { if (window.confirm(t2("prZavrniVprasanje"))) void onUkaz({ vrsta: "projekt-zavrni", projekt: p.id }); }}>{t2("prZavrni")}</button>
          </>
        ) : null}
        {odlocitev === "nadaljuj" && p ? (
          <button type="button" disabled={zaposlen} className={GLAVNI} onClick={() => void onUkaz({ vrsta: "projekt-nadaljuj", projekt: p.id })}>{t2("prNadaljuj")}</button>
        ) : null}
        {odlocitev === "odobritev" && n ? <button type="button" className={GLAVNI} onClick={() => naOdlocitev(`ork-odl-${n.id}`)}>{t2("cakaNaOdlocitev")}</button> : null}
        {/* S7 »vprasaj«: prosnja za privolitev nima polja za odgovor - neposredno gumb (ukaz preveri sejo lastnika) */}
        {odlocitev === "vprasanje" && n?.cakanje?.zasebno ? <button type="button" disabled={zaposlen} className={GLAVNI} data-dovoli-zasebno onClick={() => void onUkaz({ vrsta: "dovoli-zasebno", id: n.id })}>{t2("orkDovoliZasebno")}</button> : null}
        {odlocitev === "vprasanje" && n && !n.cakanje?.zasebno ? <button type="button" className={GLAVNI} onClick={() => naOdlocitev(`ork-odg-${n.id}`)}>{t2("cakaNaOdgovor")}</button> : null}
      </div>
    </section>
  );
}

const DRUGI = "inline-flex items-center gap-2 rounded-full border border-[var(--color-rule)] px-4 py-1.5 text-sm text-[var(--color-ink)] hover:bg-[var(--color-surface)] disabled:opacity-50";
const IKONA = { "aria-hidden": true, viewBox: "0 0 16 16", className: "h-4 w-4 shrink-0", fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinejoin: "round" } as const;
const POT_MAPE = "M1.75 4.25c0-.83.67-1.5 1.5-1.5h2.9l1.5 1.75h5.1c.83 0 1.5.67 1.5 1.5v5.75c0 .83-.67 1.5-1.5 1.5H3.25c-.83 0-1.5-.67-1.5-1.5v-7.5Z";
const POT_DATOTEKE = "M4.25 1.75h4.5l3 3v8c0 .83-.67 1.5-1.5 1.5h-6c-.83 0-1.5-.67-1.5-1.5v-9.5c0-.83.67-1.5 1.5-1.5ZM8.5 2v3h3";

/** Gumb z mapo: z enim klikom odpre mapo naloge v upravitelju datotek in pod gumbom pokaže pot ter kaj je v njej. */
export function MapaNaloge({ projekt, zacetno = null }: { projekt: string; /** za izris v preizkusu */ zacetno?: IzidMapeNaloge | null }) {
  const [izid, setIzid] = useState<IzidMapeNaloge | null>(zacetno);
  const [zaposlen, setZaposlen] = useState(false);
  const odpri = () => {
    setZaposlen(true);
    void odpriMapoProjektaFn({ data: { projekt } })
      .then(setIzid)
      .catch(() => setIzid({ ok: false, mapa: "", razlog: t2("mapaNalogeNapaka"), datoteke: [], vec: 0 }))
      .finally(() => setZaposlen(false));
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <button type="button" disabled={zaposlen} className={`${DRUGI} self-start`} onClick={odpri}>
        <svg {...IKONA}><path d={POT_MAPE} /></svg>
        {t2("mapaNaloge")}
      </button>
      {izid ? (
        <div role="status" className="flex min-w-0 flex-col gap-2 text-sm">
          <p className="text-[var(--color-moss)]">{izid.ok ? t2("mapaNalogeOdprta") : izid.razlog}</p>
          {izid.mapa ? <p className="select-all break-all text-[var(--color-ink)]">{izid.mapa}</p> : null}
          {izid.mapa && izid.datoteke.length === 0 ? <p className="text-[var(--color-moss)]">{t2("mapaNalogePrazna")}</p> : null}
          {izid.datoteke.length > 0 ? (
            <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              {izid.datoteke.map((d) => (
                <li key={d.ime} className="flex min-w-0 items-center gap-2 text-[var(--color-ink)]">
                  <span className="text-[var(--color-moss)]"><svg {...IKONA}><path d={d.mapa ? POT_MAPE : POT_DATOTEKE} /></svg></span>
                  <span className="truncate">{d.ime}</span>
                  {d.mapa ? <span className="sr-only">({t2("mapaNalogeVnosMapa")})</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
          {izid.vec > 0 ? <p className="text-[var(--color-moss)]">{t2("mapaNalogeVec").replace("{n}", String(izid.vec))}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Polje na dnu končane ali ustavljene seje: lastnik pove popravek, dodelavo ali izboljšavo in delo se nadaljuje. */
export function PopravekSeje({ vrsta, n, p, zaposlen, onUkaz }: { vrsta: "projekt" | "naloga"; n: Naloga | null; p: Projekt | null; zaposlen: boolean; onUkaz: Ukaz }) {
  const [besedilo, setBesedilo] = useState("");
  const id = `seja-popravek-${p?.id ?? n?.id ?? ""}`;
  const poslji = () => {
    if (!besedilo.trim()) return;
    const u = vrsta === "projekt" && p ? { vrsta: "projekt-popravek", projekt: p.id, besedilo } : { vrsta: "popravek", id: n?.id, besedilo };
    // polje se izprazni šele, ko je delo res steklo; ob napaki besedilo ostane
    void onUkaz(u).then((ok) => ok && setBesedilo((b) => (b === besedilo ? "" : b)));
  };
  return (
    <form className="flex flex-col gap-2 border-t border-[var(--color-rule)] pt-4" onSubmit={(e) => { e.preventDefault(); poslji(); }}>
      <label htmlFor={id} className="text-sm font-medium text-[var(--color-ink)]">{t2("popravekNaslov")}</label>
      <textarea id={id} value={besedilo} onChange={(e) => setBesedilo(e.target.value)} rows={2} maxLength={2000} placeholder={t2("popravekNamig")} aria-describedby={vrsta === "naloga" ? `${id}-namig` : undefined}
        className="w-full rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper)] px-3 py-2 text-sm text-[var(--color-ink)]" />
      {vrsta === "naloga" ? <p id={`${id}-namig`} className="text-xs text-[var(--color-moss)]">{t2("popravekNovaSeja")}</p> : null}
      <button type="submit" disabled={zaposlen || !besedilo.trim()} className={`${DRUGI} self-start`}>{t2("popravekPoslji")}</button>
    </form>
  );
}
