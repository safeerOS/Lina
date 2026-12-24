// F3: »Nov pogovor«, seznam prejsnjih pogovorov in iskanje po njih (arhiv: pogovori-arhiv.server.ts).
import { useState } from "react";
import { isciPogovoreFn, izbrisiArhiviranPogovorFn, nadaljujArhiviranPogovorFn, novPogovorFn, preberiArhiviranPogovorFn, seznamPogovorovFn } from "@/lib/lina/functions.ts";
import { t } from "@/lib/lina/besedila.ts";

type Vnos = { id: string; naslov: string; konec: string; stevilo?: number; izsek?: string };
type Odprt = { id: string; naslov: string; sporocila: Array<{ vloga: string; besedilo: string; cas: string }> };

/** `zaseden`: Lina se odgovarja; odgovor bi se zapisal v pogovor, na katerega bi lastnik preklopil. */
export function PrejsnjiPogovori({ zaseden, onNov, onNadaljuj }: { zaseden: boolean; onNov: () => void; onNadaljuj: (sporocila: Array<{ vloga: "lastnik" | "lina"; besedilo: string; cas: string }>) => void }) {
  const [odprto, setOdprto] = useState(false);
  const [vnosi, setVnosi] = useState<Vnos[] | null>(null);
  const [iskano, setIskano] = useState("");
  const [pogled, setPogled] = useState<Odprt | null>(null);
  const [napaka, setNapaka] = useState(false);
  const [niIzbrisan, setNiIzbrisan] = useState<"pogovorNiIzbrisan" | "pogovorNiIzbrisanSpomin" | "pogovorNiIzbrisanNadaljevan" | null>(null);

  const nalozi = async (q: string) => {
    try {
      setNapaka(false);
      setNiIzbrisan(null);
      if (q.trim().length >= 2) setVnosi((await isciPogovoreFn({ data: { iskano: q } })).map((z) => ({ id: z.id, naslov: z.naslov, konec: z.cas, izsek: z.izsek })));
      else setVnosi(await seznamPogovorovFn());
    } catch { setNapaka(true); }
  };
  const nov = async () => {
    try { await novPogovorFn(); onNov(); if (odprto) await nalozi(iskano); } catch { setNapaka(true); }
  };
  const nadaljuj = async (id: string) => {
    try {
      const r = await nadaljujArhiviranPogovorFn({ data: { id } });
      if (r.ok) { onNadaljuj(r.zgodovina); setPogled(null); setOdprto(false); } else setNapaka(true);
    } catch { setNapaka(true); }
  };
  const izbrisi = async (id: string) => {
    if (!window.confirm(t("pogovorIzbrisiPotrdi"))) return;
    const r = await izbrisiArhiviranPogovorFn({ data: { id } }).catch(() => null);
    if (!r?.izbrisan) { setNiIzbrisan(r?.razlog === "spomin" ? "pogovorNiIzbrisanSpomin" : r?.razlog === "nadaljevan" ? "pogovorNiIzbrisanNadaljevan" : "pogovorNiIzbrisan"); return; }
    setPogled(null);
    await nalozi(iskano);
  };

  return (
    <>
      <button type="button" className="lina-gumb-majhen" disabled={zaseden} onClick={() => void nov()}>{t("pogovorNov")}</button>
      <button type="button" className="lina-gumb-majhen" aria-expanded={odprto} onClick={() => { setOdprto(!odprto); if (!odprto) void nalozi(iskano); }}>{t("pogovorPrejsnji")}</button>
      {odprto ? (
        <div role="region" aria-label={t("pogovorPrejsnji")} className="basis-full rounded-xl border border-[var(--color-rule)]/50 bg-[var(--color-surface)]/70 p-3 text-sm">
          <input
            type="search" value={iskano} placeholder={t("pogovorIsci")} aria-label={t("pogovorIsci")}
            className="mb-2 w-full rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)] px-2.5 py-1 text-xs text-[var(--color-ink)]"
            onChange={(e) => { setIskano(e.target.value); void nalozi(e.target.value); }}
          />
          {napaka ? <p role="alert">{t("pogovorNiZadetkov")}</p> : null}
          {niIzbrisan ? <p role="alert">{t(niIzbrisan)}</p> : null}
          {pogled ? (
            <div>
              <p className="font-semibold">{pogled.naslov}</p>
              <ul className="my-2 max-h-64 overflow-y-auto">
                {pogled.sporocila.map((s, i) => <li key={i} className="py-0.5"><span className="text-[var(--color-moss)]">{s.vloga === "lastnik" ? t("pogovorVi") : t("pogovorLina")}: </span>{s.besedilo}</li>)}
              </ul>
              <button type="button" className="lina-gumb-majhen" disabled={zaseden} onClick={() => void nadaljuj(pogled.id)}>{t("pogovorNadaljuj")}</button>{" "}
              <button type="button" className="lina-gumb-majhen" onClick={() => setPogled(null)}>{t("pogovorZapriArhiv")}</button>{" "}
              <button type="button" className="lina-gumb-majhen" onClick={() => void izbrisi(pogled.id)}>{t("pogovorIzbrisiArhiv")}</button>
            </div>
          ) : vnosi && vnosi.length === 0 ? (
            <p>{iskano.trim().length >= 2 ? t("pogovorNiZadetkov") : t("pogovorNiPrejsnjih")}</p>
          ) : (
            <ul className="max-h-64 overflow-y-auto">
              {(vnosi ?? []).map((v) => (
                <li key={v.id}>
                  {v.id === "izrezano" ? (
                    <span className="block py-1 text-xs text-[var(--color-moss)]"><span className="font-medium">{t("pogovorIzrezano")}</span> {v.konec.slice(0, 10)}<span className="block">{v.izsek}</span></span>
                  ) : (
                  <button type="button" className="w-full py-1 text-left hover:underline" onClick={() => void preberiArhiviranPogovorFn({ data: { id: v.id } }).then((a) => { if (a) setPogled(a); }).catch(() => setNapaka(true))}>
                    <span className="font-medium">{v.naslov}</span> <span className="text-xs text-[var(--color-moss)]">{v.konec.slice(0, 10)}</span>
                    {v.izsek ? <span className="block text-xs text-[var(--color-moss)]">{v.izsek}</span> : null}
                  </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </>
  );
}
