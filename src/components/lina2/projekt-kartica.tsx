import { useState } from "react";
import { t } from "@/lib/lina/besedila.ts";
import { NAJVEC_SAMODEJNIH_NADALJEVANJ } from "@/lib/lina/samopopravilo.ts";
import type { JavniProjekt } from "@/lib/lina/projekt.server.ts";
import type { Preverjanje } from "@/lib/lina/projekt.ts";
import { besediloOcene, t2, type Beseda2 } from "./besedila.ts";

/**
 * Kartica podpisanega projekta (listina, merila, dokazi) za zavihek Računalnik.
 *
 * Vzorci (samo ideje, brez prevzete kode) po OpenMausBot, Apache-2.0 (docs/plans/2026-09-02-goal-mode-v2.md,
 * DESIGN.md): en trajen zapis cilja, ki se na isti kartici sproti dopolnjuje (stanje, poskus x/n, zadnji izpis);
 * ustavitev ima viden razlog in gumb za nadaljevanje; model samo poroča, potrdi ali nadaljuje samo lastnik;
 * mirna kartica z navadnimi besedami namesto imen faz.
 */

const POLJE = "rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-1.5 text-sm focus:border-[var(--color-ink)]";
const GLAVNI = "rounded-full bg-[var(--color-ink-fill)] px-4 py-1.5 text-sm text-[var(--lina2-na-polnilu)] disabled:opacity-50";

type Ukaz = (u: Record<string, unknown>) => Promise<boolean>;

const FAZA: Record<JavniProjekt["faza"], Beseda2> = {
  razumem: "prFPripravljam",
  "cakam-listino": "prFCakaListino",
  izvajam: "prFDela",
  preverjam: "prFPreverja",
  "cakam-lastnika": "prFCakaNate",
  narejeno: "prFNarejeno",
  "ni-narejeno": "prFNiNarejeno",
};

const RAZLOG: Record<NonNullable<JavniProjekt["razlog"]>, Beseda2> = {
  listina: "prRListina",
  meja: "prRMeja",
  ustavil: "prRUstavil",
  "ni-dokaza": "prRNiDokaza",
  napaka: "prRNapaka",
  "brez-meril": "prFBrezMeril",
  delno: "prRDelno",
};

type StanjeMerila = JavniProjekt["merila"][number]["stanje"];
const STANJE: Record<StanjeMerila, Beseda2> = { odprto: "prSOdprto", dokazano: "prSDokazano", padlo: "prSPadlo", cakam: "prSCaka" };

/** Znak stanja merila je narisan (krog, kljukica, križec, ura), stanje pa vedno pove tudi beseda ob merilu. */
function ZnakMerila({ stanje }: { stanje: StanjeMerila }) {
  const pot = { odprto: "", dokazano: "M3.5 8.5l3 3 6-7", padlo: "M4 4l8 8M12 4l-8 8", cakam: "M8 5v3l2 1.5" }[stanje];
  const barva = stanje === "padlo" ? "text-[var(--color-signal)]" : stanje === "dokazano" ? "text-[var(--color-ink)]" : "text-[var(--color-moss)]";
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`mt-0.5 h-4 w-4 shrink-0 ${barva}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {stanje === "odprto" || stanje === "cakam" ? <circle cx="8" cy="8" r="5.5" /> : null}
      {pot ? <path d={pot} /> : null}
    </svg>
  );
}

/** Merila, ki jih lastnik doda z enim klikom (ukazi so s seznama dovoljenih; strežnik jih preveri še enkrat). */
const PREDLOGE: Array<{ kljuc: string; napis: Beseda2; naredi: (pot: string) => Preverjanje | null }> = [
  { kljuc: "datoteka", napis: "prVDatoteka", naredi: (pot) => (pot.trim() ? { vrsta: "datoteka", pot: pot.trim(), minBajtov: 1 } : null) },
  { kljuc: "node", napis: "prVNode", naredi: () => ({ vrsta: "preizkus", ukaz: ["node", "--test"], parser: "tap" }) },
  { kljuc: "pytest", napis: "prVPytest", naredi: () => ({ vrsta: "preizkus", ukaz: ["pytest"], parser: "pytest" }) },
  { kljuc: "gradle", napis: "prVGradle", naredi: () => ({ vrsta: "preizkus", ukaz: ["./gradlew", "test"], parser: "gradle" }) },
  { kljuc: "tipi", napis: "prVTipi", naredi: () => ({ vrsta: "gradnja", ukaz: ["npm", "run", "typecheck"] }) },
  { kljuc: "sprememba", napis: "prVSprememba", naredi: () => ({ vrsta: "sprememba", od: new Date().toISOString() }) },
];

export function opisStanjaProjekta(p: JavniProjekt): string {
  if (p.zastal) return t2("prFUstavljeno");
  if (p.faza === "narejeno" && p.razlog === "brez-meril") return t2("prFBrezMeril");
  return t2(FAZA[p.faza]);
}

/** Ali se projekt lahko nadaljuje z isto potrjeno listino (strežnik to preveri sam). */
export function seLahkoNadaljuje(p: JavniProjekt): boolean {
  return !!p.listina?.potrjeno && (p.zastal || (p.faza === "ni-narejeno" && p.razlog !== "listina"));
}

/** G5: nacrt pred potrditvijo; lastnik korak odstrani ali premakne, »Potrdi« velja za nacrt, ki ga vidi (zgostitev). */
type VnosKoraka = string | { id?: string; besedilo: string };
function Nacrt({ p, zaposlen, onKoraki }: { p: JavniProjekt; zaposlen: boolean; onKoraki: (vrstniRed: VnosKoraka[]) => unknown }) {
  const ids = p.koraki.map((k) => k.id);
  const [urejam, setUrejam] = useState<string | null>(null);
  const [besedilo, setBesedilo] = useState("");
  const [novo, setNovo] = useState("");
  const premakni = (i: number, d: number) => { const n = [...ids]; [n[i], n[i + d]] = [n[i + d]!, n[i]!]; void onKoraki(n); };
  return (
    <>
      <p className="mt-3 font-medium text-[var(--color-ink)]">{t2("prNacrt")}</p>
      <ol className="mt-2 grid list-decimal gap-1.5 pl-5 text-sm">
        {p.koraki.map((k, i) => (
          <li key={k.id}>
            {urejam === k.id ? (
              <form className="inline-flex flex-wrap items-center gap-1" onSubmit={(e) => { e.preventDefault(); if (besedilo.trim().length >= 3) { void onKoraki(ids.map((x) => (x === k.id ? { id: x, besedilo } : x))); setUrejam(null); } }}>
                <input type="text" value={besedilo} maxLength={300} aria-label={t2("prKorakUredi")} onChange={(e) => setBesedilo(e.target.value)} className={`${POLJE} min-w-0 flex-1`} />
                <button type="submit" disabled={zaposlen || besedilo.trim().length < 3} className="lina-gumb-majhen">{t2("prKorakShrani")}</button>
              </form>
            ) : <span className="break-words">{k.naslov}</span>}{" "}
            <button type="button" disabled={zaposlen} className="rounded-full px-2 text-xs text-[var(--color-moss)] hover:text-[var(--color-ink)] disabled:opacity-40" aria-label={`${t2("prKorakUredi")}: ${k.naslov}`} onClick={() => { setUrejam(k.id); setBesedilo(k.naslov); }}>{t2("prKorakUredi")}</button>
            <button type="button" disabled={zaposlen || i === 0} className="rounded-full px-2 text-xs text-[var(--color-moss)] hover:text-[var(--color-ink)] disabled:opacity-40" aria-label={`${t2("prKorakGor")}: ${k.naslov}`} onClick={() => premakni(i, -1)}>↑</button>
            <button type="button" disabled={zaposlen || i === p.koraki.length - 1} className="rounded-full px-2 text-xs text-[var(--color-moss)] hover:text-[var(--color-ink)] disabled:opacity-40" aria-label={`${t2("prKorakDol")}: ${k.naslov}`} onClick={() => premakni(i, 1)}>↓</button>
            <button type="button" disabled={zaposlen || p.koraki.length <= 1} className="rounded-full px-2 text-xs text-[var(--color-moss)] hover:text-[var(--color-ink)] disabled:opacity-40" aria-label={`${t2("prOdstrani")}: ${k.naslov}`} onClick={() => void onKoraki(ids.filter((x) => x !== k.id))}>{t2("prOdstrani")}</button>
          </li>
        ))}
      </ol>
      {p.koraki.length < 6 ? (
        <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (novo.trim().length >= 3) { void onKoraki([...ids, { besedilo: novo }]); setNovo(""); } }}>
          <label className="sr-only" htmlFor={`pr-korak-${p.id}`}>{t2("prKorakDodaj")}</label>
          <input id={`pr-korak-${p.id}`} type="text" value={novo} maxLength={300} placeholder={t2("prKorakDodaj")} onChange={(e) => setNovo(e.target.value)} className={`${POLJE} min-w-0 flex-1`} />
          <button type="submit" disabled={zaposlen || novo.trim().length < 3} className="lina-gumb-majhen">{t2("prKorakDodaj")}</button>
        </form>
      ) : null}
    </>
  );
}

function Merila({ p, onOdstrani, zaposlen }: { p: JavniProjekt; onOdstrani?: (id: string) => void; zaposlen?: boolean }) {
  if (p.merila.length === 0) return <p className="mt-2 text-sm text-[var(--color-signal)]">{t2("prBrezMeril")}</p>;
  return (
    <ul className="mt-2 grid gap-1.5 text-sm">
      {p.merila.map((m) => (
        <li key={m.id} className={`flex gap-2 ${onOdstrani ? "items-center" : "items-start"}`}>
          <ZnakMerila stanje={m.stanje} />
          <span className="min-w-0 flex-1 break-words">
            {m.besedilo}
            {m.opis && !m.besedilo.includes(m.opis) ? <span className="ml-2 text-xs text-[var(--color-moss)]">{m.opis}</span> : null}
            {onOdstrani ? null : <span className="ml-2 text-xs text-[var(--color-moss)]">{t2(STANJE[m.stanje])}</span>}
          </span>
          {onOdstrani ? (
            <button type="button" disabled={zaposlen} className="shrink-0 rounded-full px-3 text-xs text-[var(--color-moss)] hover:text-[var(--color-ink)] disabled:opacity-50" aria-label={`${t2("prOdstrani")}: ${m.besedilo}`} onClick={() => onOdstrani(m.id)}>
              {t2("prOdstrani")}
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Stanje projekta v kartici naloge: merila, poskus, zadnji padli izpis, razlog ustavitve in nadaljevanje. */
/** `brezOdlocitve`: v pogledu seje je odločitev (potrdi, zavrni, nadaljuj) v okvirju »Čaka tebe« nad kartico, ne dvakrat. */
export function ProjektBlok({ p, zaposlen, onUkaz, brezOdlocitve = false }: { p: JavniProjekt; zaposlen: boolean; onUkaz?: Ukaz; brezOdlocitve?: boolean }) {
  const razlog = p.zastal ? t2("prRZastal") : p.faza === "ni-narejeno" && p.razlog ? t2(RAZLOG[p.razlog]) : "";
  return (
    <div className="mt-3 border-t border-[var(--color-rule)] pt-3 text-sm">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-medium text-[var(--color-ink)]">
        <span>{t2("prNarejenoPomeni")}</span>
        {/* bralnik zaslona sliši samo spremembo stanja, ne vseh meril in izpisa ob vsaki osvežitvi */}
        <span className="text-xs font-normal text-[var(--color-moss)]" role="status" aria-atomic="true">
          {opisStanjaProjekta(p)}
          {p.poskusi > 0 ? <span className="ml-2">{t2("prPoskus").replace("{x}", String(p.poskusi)).replace("{n}", String(p.najvecPoskusov))}</span> : null}
          {p.samodejno > 0 ? <span className="ml-2">{t2("prSamodejno").replace("{x}", String(p.samodejno)).replace("{n}", String(NAJVEC_SAMODEJNIH_NADALJEVANJ))}</span> : null}
        </span>
      </p>
      <Merila p={p} />
      {p.zadnjiPadec ? (
        <details className="mt-2" open={p.faza !== "narejeno"}>
          <summary className="cursor-pointer text-[var(--color-ink)]">{t2("prZadnjiPadec")}</summary>
          <pre tabIndex={0} className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all text-xs text-[var(--color-moss)]">{p.zadnjiPadec}</pre>
        </details>
      ) : null}
      {razlog ? <p className="mt-2 text-[var(--color-signal)]">{razlog}</p> : null}
      {onUkaz && !brezOdlocitve && seLahkoNadaljuje(p) ? (
        <button type="button" disabled={zaposlen} className={`${GLAVNI} mt-2`} onClick={() => void onUkaz({ vrsta: "projekt-nadaljuj", projekt: p.id })}>
          {t2("prNadaljuj")}
        </button>
      ) : null}
    </div>
  );
}

/** Samostojna kartica projekta brez žive naloge: listina čaka potrditev ali pa je delo zastalo. */
/** `brezOdlocitve`: v pogledu seje so Potrdi, Zavrni in Nadaljuj v okvirju »Čaka tebe« nad kartico (ena odločitev na enem mestu). */
export function GumbIzbrisiSejo({ projekt, zaposlen, onUkaz }: { projekt: string; zaposlen: boolean; onUkaz: Ukaz }) {
  return (
    <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => { if (window.confirm(t2("sejeIzbrisiVprasanje"))) void onUkaz({ vrsta: "projekt-izbrisi", projekt }); }}>
      {t("orkIzbrisi")}
    </button>
  );
}

export function ProjektKartica({ p, zaposlen, onUkaz, brezOdlocitve = false }: { p: JavniProjekt; zaposlen: boolean; onUkaz: Ukaz; brezOdlocitve?: boolean }) {
  const [vrsta, setVrsta] = useState("datoteka");
  const [pot, setPot] = useState("");
  const cakaListino = p.faza === "cakam-listino" && !!p.listina;
  const nastavi = (merila: Preverjanje[]) => onUkaz({ vrsta: "projekt-merila", projekt: p.id, merila });
  const trenutna = p.merila.map((m) => m.preverjanje);

  return (
    <li className="rounded-xl border border-[var(--color-rule)] p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm font-medium">{p.cilj}</p>
        {cakaListino ? <span className="text-xs text-[var(--color-moss)]" role="status" aria-atomic="true">{opisStanjaProjekta(p)}</span> : null}
      </div>
      {p.delovnaMapa ? <p className="mt-1 break-all text-xs text-[var(--color-moss)]">{t2("prMapa")}: {p.delovnaMapa}</p> : null}

      {cakaListino ? (
        <div className="mt-3 border-t border-[var(--color-rule)] pt-3 text-sm">
          {p.koraki.length > 1 ? <Nacrt p={p} zaposlen={zaposlen} onKoraki={(koraki) => onUkaz({ vrsta: "projekt-koraki", projekt: p.id, koraki })} /> : null}
          <p className="mt-3 font-medium text-[var(--color-ink)]">{t2("prNarejenoPomeni")}</p>
          <Merila p={p} zaposlen={zaposlen} onOdstrani={(id) => void nastavi(p.merila.filter((m) => m.id !== id).map((m) => m.preverjanje))} />
          <form
            className="mt-2 flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const novo = PREDLOGE.find((x) => x.kljuc === vrsta)?.naredi(pot);
              if (novo) void nastavi([...trenutna, novo]).then((ok) => ok && setPot(""));
            }}
          >
            <label className="sr-only" htmlFor={`pr-vrsta-${p.id}`}>{t2("prDodaj")}</label>
            <select id={`pr-vrsta-${p.id}`} value={vrsta} onChange={(e) => setVrsta(e.target.value)} className={POLJE}>
              {PREDLOGE.map((x) => <option key={x.kljuc} value={x.kljuc}>{t2(x.napis)}</option>)}
            </select>
            {vrsta === "datoteka" ? (
              <>
                <label className="sr-only" htmlFor={`pr-pot-${p.id}`}>{t2("prPotDatoteke")}</label>
                <input id={`pr-pot-${p.id}`} type="text" value={pot} maxLength={300} onChange={(e) => setPot(e.target.value)} placeholder={t2("prPotDatoteke")} className={`${POLJE} min-w-0 flex-1`} />
              </>
            ) : null}
            <button type="submit" disabled={zaposlen || (vrsta === "datoteka" && !pot.trim()) || p.merila.length >= 12} className="lina-gumb-majhen">{t2("prDodaj")}</button>
          </form>
          {p.merila.length >= 12 ? <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("prMerilNajvec")}</p> : null}
          {p.listina!.neBom.length ? <p className="mt-3"><span className="font-medium text-[var(--color-ink)]">{t2("prNeBom")}:</span> {p.listina!.neBom.join(", ")}</p> : null}
          {p.listina!.vprasalBomZa.length ? <p className="mt-1"><span className="font-medium text-[var(--color-ink)]">{t2("prVprasalaBom")}:</span> {p.listina!.vprasalBomZa.join(", ")}</p> : null}
          {/* obljuba velja za listino, ki jo lastnik potrdi s klikom; že potrjena brez klika ocene ni videla */}
          {p.listina!.potrjeno ? null : <p className="mt-3 text-sm text-[var(--color-ink)]">{besediloOcene(p.ocena)}</p>}
          <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("prZgostitev")}: <code>{p.listina!.zgostitev.slice(0, 12)}</code></p>
          {brezOdlocitve ? null : (
          <div className="mt-3 flex flex-wrap gap-2">
            {/* potrditev pošlje zgostitev, ki jo lastnik vidi; če se listina vmes spremeni, strežnik potrditev zavrne */}
            {(
              <button type="button" disabled={zaposlen} className={GLAVNI} onClick={() => void onUkaz({ vrsta: "projekt-potrdi", projekt: p.id, zgostitev: p.listina!.zgostitev })}>
                {t2("prPotrdi")}
              </button>
            )}
            <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => { if (window.confirm(t2("prZavrniVprasanje"))) void onUkaz({ vrsta: "projekt-zavrni", projekt: p.id }); }}>
              {t2("prZavrni")}
            </button>
          </div>
          )}
        </div>
      ) : (
        <ProjektBlok p={p} zaposlen={zaposlen} onUkaz={onUkaz} brezOdlocitve={brezOdlocitve} />
      )}
      <div className="mt-2"><GumbIzbrisiSejo projekt={p.id} zaposlen={zaposlen} onUkaz={onUkaz} /></div>
    </li>
  );
}
