import { useState } from "react";
import type { JavniProjekt } from "@/lib/lina/projekt.server.ts";
import type { Preverjanje } from "@/lib/lina/projekt.ts";
import { t2, type Beseda2 } from "./besedila.ts";

/**
 * Kartica podpisanega projekta (listina, merila, dokazi) za zavihek Računalnik.
 *
 * Vzorci (samo ideje, brez prevzete kode) po OpenMausBot, Apache-2.0 (docs/plans/2026-09-02-goal-mode-v2.md,
 * DESIGN.md): en trajen zapis cilja, ki se na isti kartici sproti dopolnjuje (stanje, poskus x/n, zadnji izpis);
 * ustavitev ima viden razlog in gumb za nadaljevanje; model samo poroča, potrdi ali nadaljuje samo lastnik;
 * mirna kartica z navadnimi besedami namesto imen faz.
 */

const POLJE = "rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-1.5 text-sm outline-none focus:border-[var(--aurora-1)]";
const GLAVNI = "rounded-full bg-[var(--color-signal)] px-4 py-1.5 text-sm text-[var(--color-on-ink)] disabled:opacity-50";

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
};

const STANJE: Record<JavniProjekt["merila"][number]["stanje"], { znak: string; beseda: Beseda2 }> = {
  odprto: { znak: "○", beseda: "prSOdprto" },
  dokazano: { znak: "✓", beseda: "prSDokazano" },
  padlo: { znak: "✗", beseda: "prSPadlo" },
  cakam: { znak: "…", beseda: "prSCaka" },
};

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

function Merila({ p, onOdstrani, zaposlen }: { p: JavniProjekt; onOdstrani?: (id: string) => void; zaposlen?: boolean }) {
  if (p.merila.length === 0) return <p className="mt-1 text-xs text-[var(--color-signal)]">{t2("prBrezMeril")}</p>;
  return (
    <ul className="mt-1 grid gap-1 text-xs">
      {p.merila.map((m) => (
        <li key={m.id} className={`flex gap-1.5 ${onOdstrani ? "items-center" : "items-start"}`}>
          <span aria-hidden="true" className={`w-3 shrink-0 font-semibold ${m.stanje === "padlo" ? "text-[var(--color-signal)]" : ""}`}>{STANJE[m.stanje].znak}</span>
          <span className="min-w-0 flex-1 break-words">
            {m.besedilo}
            {m.opis && !m.besedilo.includes(m.opis) ? <span className="text-[var(--color-moss)]"> · {m.opis}</span> : null}
            {onOdstrani ? null : <span className="text-[var(--color-moss)]"> ({t2(STANJE[m.stanje].beseda)})</span>}
          </span>
          {onOdstrani ? (
            <button type="button" disabled={zaposlen} className="lina-gumb-majhen shrink-0 disabled:opacity-50" aria-label={`${t2("prOdstrani")}: ${m.besedilo}`} onClick={() => onOdstrani(m.id)}>
              {t2("prOdstrani")}
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Stanje projekta v kartici naloge: merila, poskus, zadnji padli izpis, razlog ustavitve in nadaljevanje. */
export function ProjektBlok({ p, zaposlen, onUkaz }: { p: JavniProjekt; zaposlen: boolean; onUkaz?: Ukaz }) {
  const razlog = p.zastal ? t2("prRZastal") : p.faza === "ni-narejeno" && p.razlog ? t2(RAZLOG[p.razlog]) : "";
  return (
    <div className="mt-2 rounded-lg border border-[var(--color-rule)] px-2.5 py-2 text-xs">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-medium text-[var(--color-ink)]">
        <span>{t2("prNarejenoPomeni")}</span>
        {/* bralnik zaslona sliši samo spremembo stanja, ne vseh meril in izpisa ob vsaki osvežitvi */}
        <span className="font-normal text-[var(--color-moss)]" role="status" aria-atomic="true">
          {opisStanjaProjekta(p)}
          {p.poskusi > 0 ? ` · ${t2("prPoskus").replace("{x}", String(p.poskusi)).replace("{n}", String(p.najvecPoskusov))}` : ""}
        </span>
      </p>
      <Merila p={p} />
      {p.zadnjiPadec ? (
        <details className="mt-2" open={p.faza !== "narejeno"}>
          <summary className="cursor-pointer text-[var(--color-ink)]">{t2("prZadnjiPadec")}</summary>
          <pre tabIndex={0} className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all text-[var(--color-moss)]">{p.zadnjiPadec}</pre>
        </details>
      ) : null}
      {razlog ? <p className="mt-2 text-[var(--color-signal)]">{razlog}</p> : null}
      {onUkaz && seLahkoNadaljuje(p) ? (
        <button type="button" disabled={zaposlen} className={`${GLAVNI} mt-2`} onClick={() => void onUkaz({ vrsta: "projekt-nadaljuj", projekt: p.id })}>
          {t2("prNadaljuj")}
        </button>
      ) : null}
    </div>
  );
}

/** Samostojna kartica projekta brez žive naloge: listina čaka potrditev ali pa je delo zastalo. */
export function ProjektKartica({ p, zaposlen, onUkaz }: { p: JavniProjekt; zaposlen: boolean; onUkaz: Ukaz }) {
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
        <div className="mt-2 rounded-lg border border-[var(--color-rule)] px-2.5 py-2 text-xs">
          <p className="font-medium text-[var(--color-ink)]">{t2("prNarejenoPomeni")}</p>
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
          {p.merila.length >= 12 ? <p className="mt-1 text-[var(--color-moss)]">{t2("prMerilNajvec")}</p> : null}
          {p.listina!.neBom.length ? <p className="mt-2"><span className="font-medium text-[var(--color-ink)]">{t2("prNeBom")}:</span> {p.listina!.neBom.join(", ")}</p> : null}
          {p.listina!.vprasalBomZa.length ? <p className="mt-1"><span className="font-medium text-[var(--color-ink)]">{t2("prVprasalaBom")}:</span> {p.listina!.vprasalBomZa.join(", ")}</p> : null}
          <p className="mt-1 text-[var(--color-moss)]">{t2("prZgostitev")}: <code>{p.listina!.zgostitev.slice(0, 12)}</code></p>
          <div className="mt-2 flex flex-wrap gap-2">
            {/* potrditev pošlje zgostitev, ki jo lastnik vidi; če se listina vmes spremeni, strežnik potrditev zavrne */}
            <button type="button" disabled={zaposlen} className={GLAVNI} onClick={() => void onUkaz({ vrsta: "projekt-potrdi", projekt: p.id, zgostitev: p.listina!.zgostitev })}>
              {t2("prPotrdi")}
            </button>
            <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => { if (window.confirm(t2("prZavrniVprasanje"))) void onUkaz({ vrsta: "projekt-zavrni", projekt: p.id }); }}>
              {t2("prZavrni")}
            </button>
          </div>
        </div>
      ) : (
        <ProjektBlok p={p} zaposlen={zaposlen} onUkaz={onUkaz} />
      )}
    </li>
  );
}
