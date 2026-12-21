import { useId, useState } from "react";
import type { Pravila } from "@/lib/lina/types.ts";
import { dodajIzjemo, drzaveZaIzbiro } from "@/lib/lina/filter-klicev.ts";
import { jezikVmesnika, sporociloStreznika } from "@/lib/lina/besedila.ts";
import { savePravilaFn } from "@/lib/lina/functions.ts";
import { t2 } from "./besedila.ts";

type Filter = Pick<Pravila, "zavrniTujino" | "tujinaIzjeme">;

/** Zaslon Klici: stikalo »zavrni klice iz tujine« z izjemami in seznam blokiranih stevilk. Shrani samo svoja polja (savePravila zdruzi z diskom). */
export function NezeleniKlici({ pravila, blokirane, zaseden, onOdblokiraj }: { pravila: Filter; blokirane: readonly string[]; zaseden: boolean; onOdblokiraj: (stevilka: string) => void }) {
  const idIzjem = useId();
  const [tujina, setTujina] = useState(pravila.zavrniTujino === true);
  const [izjeme, setIzjeme] = useState(pravila.tujinaIzjeme ?? "");
  const idDrzave = useId();
  const [drzava, setDrzava] = useState("");
  const [shranjujem, setShranjujem] = useState(false);
  const [izid, setIzid] = useState<{ ok: boolean; besedilo: string } | null>(null);

  const shrani = async (popravek: Filter) => {
    if (shranjujem) return;
    setShranjujem(true);
    setIzid(null);
    try {
      const p = await savePravilaFn({ data: popravek });
      setTujina(p.zavrniTujino === true);
      if (popravek.tujinaIzjeme !== undefined) setIzjeme(p.tujinaIzjeme ?? "");
      setIzid({ ok: true, besedilo: t2("nezeleniShranjeno") });
    } catch (e) {
      setIzid({ ok: false, besedilo: e instanceof Error ? sporociloStreznika(e.message) : t2("nezeleniNapaka") });
    } finally {
      setShranjujem(false);
    }
  };

  return (
    <details className="rounded-2xl border border-[var(--color-rule)] bg-[var(--color-surface)] p-5">
      <summary className="cursor-pointer text-base font-bold text-[var(--color-ink)]">
        {t2("nezeleniNaslov")}
        <span className="ml-2 text-xs font-medium text-[var(--color-moss)]">{t2("nezeleniStevilo").replace("{n}", String(blokirane.length))}</span>
      </summary>
      <div className="mt-3 space-y-3 text-sm text-[var(--color-ink)]">
        <label className="flex items-start gap-2 font-semibold">
          <input type="checkbox" checked={tujina} aria-disabled={shranjujem} aria-describedby={`${idIzjem}-opis`} onChange={(e) => void shrani({ zavrniTujino: e.target.checked })} />
          <span>{t2("nezeleniTujina")}</span>
        </label>
        <p id={`${idIzjem}-opis`} className="text-xs text-[var(--color-moss)]">{t2("nezeleniTujinaOpis")}</p>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void shrani({ tujinaIzjeme: izjeme }); }}>
          <label htmlFor={idIzjem} className="text-xs font-medium">{t2("nezeleniIzjeme")}</label>
          <input id={idIzjem} type="text" value={izjeme} maxLength={1000} placeholder="+385, +43, +39" onChange={(e) => setIzjeme(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-1.5 text-sm text-[var(--color-ink)]" />
          <button type="submit" disabled={shranjujem} className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-sheet)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-rule)] disabled:opacity-60">{t2("nezeleniShrani")}</button>
        </form>
        <div className="flex flex-wrap items-end gap-2">
          <label htmlFor={idDrzave} className="text-xs font-medium">{t2("nezeleniDrzava")}</label>
          <select id={idDrzave} value={drzava} onChange={(e) => setDrzava(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-1.5 text-sm text-[var(--color-ink)]">
            <option value="">{t2("nezeleniIzberi")}</option>
            {drzaveZaIzbiro(jezikVmesnika()).map((d) => <option key={d.koda} value={d.koda}>{d.ime}</option>)}
          </select>
          <button type="button" disabled={shranjujem || !drzava} onClick={() => { const nove = dodajIzjemo(izjeme, drzava); setIzjeme(nove); setDrzava(""); void shrani({ tujinaIzjeme: nove }); }} className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-sheet)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-rule)] disabled:opacity-60">{t2("nezeleniDodaj")}</button>
        </div>
        <span role="status" className="text-xs text-[var(--color-moss)]">{izid?.ok ? izid.besedilo : ""}</span>
        {izid && !izid.ok ? <p role="alert" className="text-xs font-medium text-[var(--color-signal)]">{izid.besedilo}</p> : null}
        {blokirane.length ? (
          <ul className="space-y-1" aria-label={t2("nezeleniSeznam")}>
            {blokirane.map((s) => (
              <li key={s} className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs">{s}</span>
                <button type="button" disabled={zaseden} aria-label={`${t2("kliciOdblokiraj")} ${s}`} onClick={() => onOdblokiraj(s)} className="rounded-xl border border-[var(--color-rule)] px-3 py-1 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-sheet)] disabled:opacity-60">{t2("kliciOdblokiraj")}</button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </details>
  );
}
