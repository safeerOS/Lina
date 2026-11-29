import { useCallback, useEffect, useState } from "react";
import { ukazOrkestratorjaFn } from "@/lib/lina/functions.ts";
import type { PregledUcenja } from "@/lib/lina/ucenje-izkusenj.server.ts";
import { t2, type Beseda2 } from "./besedila.ts";

const odst = (u: number, n: number) => `${n ? Math.round((u / n) * 100) : 0} % (n=${n})`;
const vstavi = (k: Beseda2, v: Record<string, string>) => Object.entries(v).reduce((s, [a, b]) => s.replace(`{${a}}`, b), t2(k));
const STANJE: Record<string, Beseda2> = { preizkus: "izPreizkus", sprejeta: "izSprejeta", zavrnjena: "izZavrnjena" };

/**
 * Kartica »Ucenje iz izkusenj« (NALOGA-57): stikalo (privzeto vklopljeno), naucene vescine z dokazom (stevila), izklop in izbris vsake,
 * stanje lokalnega modela. Vsebina je iz kod in stevil (ne iz besedila modela).
 */
export function UcenjeIzkusenjKartica() {
  const [stanje, setStanje] = useState<PregledUcenja | null>(null);
  const [napaka, setNapaka] = useState("");
  const [zaposlen, setZaposlen] = useState(false);

  /** Ukazi gredo prek obstojecega ukazOrkestratorjaFn (ukazOrkestratorja preveri lastnika); odgovor nosi ucenjeIzkusenj. */
  const poslji = useCallback(async (ukaz: { vrsta: string; vescina?: string; vklop?: boolean }) => {
    const r = await ukazOrkestratorjaFn({ data: { ukaz } });
    if (!r.ok || !r.stanje.ucenjeIzkusenj) throw new Error("ukaz");
    return r.stanje.ucenjeIzkusenj;
  }, []);
  const osvezi = useCallback(() => {
    void poslji({ vrsta: "ucenje-pregled" })
      .then(setStanje)
      .catch(() => undefined);
  }, [poslji]);
  useEffect(osvezi, [osvezi]);

  async function ukaz(data: { vrsta: string; vescina?: string; vklop?: boolean }) {
    setNapaka("");
    setZaposlen(true);
    try {
      setStanje(await poslji(data));
    } catch {
      setNapaka(t2("izNapaka"));
    } finally {
      setZaposlen(false);
    }
  }

  if (!stanje) return null;
  const m = stanje.model;
  return (
    <div className="flex flex-col gap-2 border-t border-[var(--color-rule)] pt-4">
      <h4 className="text-sm font-semibold">{t2("izNaslov")}</h4>
      <label className="flex cursor-pointer items-start gap-2 text-xs">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[var(--aurora-1)]"
          checked={stanje.vklopljen}
          disabled={zaposlen}
          onChange={(e) => void ukaz({ vrsta: "ucenje-stikalo", vklop: e.target.checked })}
        />
        <span>{t2("izStikalo")}</span>
      </label>
      <p className="text-xs text-[var(--color-moss)]">{t2("izOpis")}</p>
      {napaka ? <p role="alert" className="text-xs text-[var(--color-signal)]">{napaka}</p> : null}
      <p className="text-xs">
        {vstavi("izZapisov", { n: String(stanje.statistike.skupaj) })}
        {stanje.preskocenih > 0 ? ` · ${vstavi("izPreskocenih", { n: String(stanje.preskocenih) })}` : ""}
      </p>
      {stanje.vescine.length === 0 ? (
        <p className="text-xs text-[var(--color-brass)]">{t2("izPrazno")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {stanje.vescine.map((v) => {
            const opis = v.vrsta === "veriga" ? vstavi("izVeriga", { tip: v.tip, veriga: (v.veriga ?? []).join(" → ") }) : vstavi("izMozgani", { tip: v.tip, mozgani: v.mozgani ?? "" });
            return (
            <li key={v.id} className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] p-2.5 text-xs">
              <p className="font-medium">{opis}</p>
              <p className="text-[var(--color-moss)]">
                {v.izklop ? t2("izIzklopljena") : t2(STANJE[v.stanje] ?? "izPreizkus")} ·{" "}
                {vstavi("izOdkritje", { a: odst(v.odkritje.uspehov, v.odkritje.n), b: odst(v.odkritje.uspehovPrimerjava, v.odkritje.nPrimerjava) })}
                {v.ab ? ` · ${vstavi("izAB", { a: odst(v.ab.zUspehov, v.ab.z), b: odst(v.ab.brezUspehov, v.ab.brez) })}` : ""}
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={zaposlen}
                  className="rounded-full border border-[var(--color-rule)] px-3 py-1 text-xs disabled:opacity-50"
                  aria-label={`${v.izklop ? t2("izVklopi") : t2("izIzklopi")}: ${opis}`}
                  onClick={() => void ukaz({ vrsta: "ucenje-vescina", vescina: v.id, vklop: !!v.izklop })}
                >
                  {v.izklop ? t2("izVklopi") : t2("izIzklopi")}
                </button>
                <button
                  type="button"
                  disabled={zaposlen}
                  className="rounded-full border border-[var(--color-rule)] px-3 py-1 text-xs disabled:opacity-50"
                  aria-label={`${t2("izIzbrisi")}: ${opis}`}
                  onClick={() => void ukaz({ vrsta: "ucenje-izbrisi", vescina: v.id })}
                >
                  {t2("izIzbrisi")}
                </button>
              </div>
            </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-[var(--color-moss)]">
        {m
          ? `${vstavi("izModel", { m: `${Math.round(m.natancnostModela * 100)} %`, p: `${Math.round(m.natancnostPravil * 100)} %`, n: String(m.zadrzanih) })} ${t2(m.sprejet ? "izModelDa" : "izModelNe")}`
          : t2("izModelNi")}
      </p>
      {stanje.statistike.skupaj > 0 ? (
        <button type="button" disabled={zaposlen} className="self-start text-xs underline disabled:opacity-50" onClick={() => void ukaz({ vrsta: "ucenje-pozabi-vse" })}>
          {t2("izPozabi")}
        </button>
      ) : null}
    </div>
  );
}
