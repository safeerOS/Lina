/**
 * NALOGA-86 (zamisel »Compare« iz Odysseus, koda napisana na novo): Nastavitve > Mozgani > »Slepa primerjava možganov«.
 * Lastnik izbere dva svoja mozgana in vprasanje; odgovora vidi brez imen, po glasu streznik razkrije, kdo je bil kdo.
 * Imena pred glasom ne pridejo s streznika (primerjava-mozganov.server.ts). Tu tudi stikalo »Razvrsti prejeto pošto«
 * (RazvrscanjePoste, v Nastavitve > Dodatki).
 */
import { useEffect, useRef, useState } from "react";
import { GUMB, GUMB_OBROBA, NAMIG, OZNAKA_POLJA, POLJE, Podrazdelek, Razdelek } from "@/components/ui-lina.tsx";
import { tP } from "@/lib/lina/besedila-primerjava.ts";
import { glasujPrimerjavoFn, nastaviPrimerjavoFn, nastaviRazvrscanjePosteFn, stanjePrimerjaveFn, stanjeRazvrscanjaFn, zacniPrimerjavoFn } from "@/lib/lina/functions.ts";
import { vstavi } from "@/lib/lina/ui-videz.ts";

type Stanje = Awaited<ReturnType<typeof stanjePrimerjaveFn>>;
type Odprta = { id: string; odgovori: [string, string] };

function napaka(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function PrimerjavaMozganov({ busy, onError, onBusy }: { busy: boolean; onError: (message: string) => void; onBusy: (busy: boolean) => void }) {
  const [stanje, setStanje] = useState<Stanje | null>(null);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [vprasanje, setVprasanje] = useState("");
  const [odprta, setOdprta] = useState<Odprta | null>(null);
  const [razkritje, setRazkritje] = useState("");
  const [caka, setCaka] = useState(false);
  // po glasu gumbi izginejo: fokus gre na razkritje, da uporabnik tipkovnice ne izgubi polozaja
  const razkritjeRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (razkritje) razkritjeRef.current?.focus();
  }, [razkritje]);

  const osvezi = async () => {
    const s = await stanjePrimerjaveFn();
    setStanje(s);
    // privzeto prva dva razlicna mozgana (lastnik ju lahko zamenja)
    setA((x) => x || s.mozgani[0]?.id || "");
    setB((x) => x || s.mozgani[1]?.id || "");
  };
  useEffect(() => {
    void osvezi().catch((e) => onError(napaka(e)));
  }, []);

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
  const dovolj = stanje.mozgani.length >= 2;

  return (
    <Razdelek id="nast-primerjava" naslov={tP("naslov")} opis={tP("opis")}>
      <label className="flex min-h-11 items-center gap-3 text-sm" htmlFor="stikalo-primerjava">
        <input
          id="stikalo-primerjava"
          type="checkbox"
          role="switch"
          aria-checked={stanje.vklop}
          className="h-5 w-5"
          disabled={busy}
          checked={stanje.vklop}
          onChange={(e) => {
            const vklop = e.target.checked;
            void izvedi(async () => {
              await nastaviPrimerjavoFn({ data: { vklop } });
              setOdprta(null);
              await osvezi();
            });
          }}
        />
        {tP("stikalo")}
      </label>

      {!stanje.vklop ? <p className={NAMIG}>{tP("izklopljena")}</p> : null}
      {stanje.vklop && !dovolj ? <p className={NAMIG}>{tP("premalo")}</p> : null}

      {stanje.vklop && dovolj ? (
        <Podrazdelek naslov={tP("novaPrimerjava")} opis={tP("zasebnost")} id="primerjava-vprasanje">
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["primerjava-a", tP("prviMozgan"), a, setA],
                ["primerjava-b", tP("drugiMozgan"), b, setB],
              ] as const
            ).map(([id, oznaka, vrednost, nastavi]) => (
              <label key={id} className={OZNAKA_POLJA} htmlFor={id}>
                {oznaka}
                <select id={id} className={POLJE} value={vrednost} disabled={busy || caka} onChange={(e) => nastavi(e.target.value)}>
                  {stanje.mozgani.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.oznaka}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <label className={`${OZNAKA_POLJA} mt-3`} htmlFor="primerjava-besedilo">
            {tP("vprasanje")}
            <textarea id="primerjava-besedilo" className={POLJE} rows={3} maxLength={4000} value={vprasanje} disabled={busy || caka} onChange={(e) => setVprasanje(e.target.value)} />
          </label>
          <button
            type="button"
            className={`${GUMB} mt-3`}
            disabled={busy || caka || !vprasanje.trim() || !a || !b || a === b}
            onClick={() =>
              void izvedi(async () => {
                setRazkritje("");
                setOdprta(null);
                setCaka(true);
                try {
                  setOdprta(await zacniPrimerjavoFn({ data: { vprasanje, a, b } }));
                } finally {
                  setCaka(false);
                }
              })
            }
          >
            {tP("primerjaj")}
          </button>
          {a && a === b ? <p className={NAMIG}>{tP("enaka")}</p> : null}
          <div aria-live="polite" className="mt-2 text-sm text-[var(--color-ink)]">
            {caka ? <p>{tP("caka")}</p> : null}
            {odprta ? <p>{tP("prispela")}</p> : null}
            {razkritje ? (
              <p ref={razkritjeRef} tabIndex={-1} data-razkritje="da">
                {razkritje}
              </p>
            ) : null}
          </div>
          {odprta ? (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {odprta.odgovori.map((t, i) => (
                <section key={i} aria-labelledby={`primerjava-odgovor-${i + 1}`} className="rounded-lg border border-[var(--color-rule)] p-3">
                  <h4 id={`primerjava-odgovor-${i + 1}`} className="font-medium text-[var(--color-ink)]">
                    {vstavi(tP("odgovor"), { st: i + 1 })}
                  </h4>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--color-ink)]">{t}</p>
                </section>
              ))}
              <div className="flex flex-wrap gap-2 md:col-span-2">
                {(["1", "2", "enako"] as const).map((glas) => (
                  <button
                    key={glas}
                    type="button"
                    className={glas === "enako" ? GUMB_OBROBA : GUMB}
                    disabled={busy}
                    onClick={() =>
                      void izvedi(async () => {
                        const r = await glasujPrimerjavoFn({ data: { id: odprta.id, glas } });
                        setOdprta(null);
                        setRazkritje(vstavi(tP("razkritje"), { prvi: r.prvi, drugi: r.drugi }));
                        setStanje({ ...stanje, izidi: r.izidi });
                      })
                    }
                  >
                    {glas === "enako" ? tP("enako") : vstavi(tP("boljsi"), { st: glas })}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </Podrazdelek>
      ) : null}

      {stanje.izidi.length > 0 ? (
        <Podrazdelek naslov={tP("tabela")} id="primerjava-izidi">
          <ul className="grid gap-1 text-sm text-[var(--color-ink)]">
            {stanje.izidi.map((x) => (
              <li key={x.id}>{vstavi(tP("vrsticaIzida"), { oznaka: x.oznaka, zmage: x.zmage, porazi: x.porazi, izenaceno: x.izenaceno })}</li>
            ))}
          </ul>
        </Podrazdelek>
      ) : null}
    </Razdelek>
  );
}

/** Stikalo »Razvrsti prejeto pošto« (privzeto vklopljeno), v Nastavitve > Dodatki pod n8n. */
export function RazvrscanjePoste({ busy, onError }: { busy: boolean; onError: (message: string) => void }) {
  const [vklop, setVklop] = useState<boolean | null>(null);
  // en zahtevek naenkrat: pozen odgovor ne prepise novejse izbire
  const [poteka, setPoteka] = useState(false);
  useEffect(() => {
    void stanjeRazvrscanjaFn()
      .then((s) => setVklop(s.vklop))
      .catch((e) => onError(napaka(e)));
  }, []);
  if (vklop === null) return null;
  return (
    <div className="mt-3">
      <label className="flex min-h-11 items-center gap-3 text-sm" htmlFor="stikalo-razvrscanje-poste">
        <input
          id="stikalo-razvrscanje-poste"
          type="checkbox"
          role="switch"
          aria-checked={vklop}
          disabled={busy || poteka}
          checked={vklop}
          onChange={(e) => {
            const v = e.target.checked;
            setPoteka(true);
            void nastaviRazvrscanjePosteFn({ data: { vklop: v } })
              .then((r) => setVklop(r.vklop))
              .catch((err) => onError(napaka(err)))
              .finally(() => setPoteka(false));
          }}
        />
        {tP("razvrscanje")}
      </label>
      <p className={NAMIG}>{tP("razvrscanjeOpis")}</p>
    </div>
  );
}
