import { useEffect, useState } from "react";
import { izbiraMozganovFn, nastaviIzbiroMozganovFn } from "@/lib/lina/functions.ts";
import { t2, type Beseda2 } from "./besedila.ts";
import { jezikVmesnika } from "@/lib/lina/besedila.ts";
import { vrstaMozganov } from "@/lib/lina/delez-lokalnih.ts";
import { PREDNASTAVITVE, type Prednastavitev } from "@/lib/lina/izbira-mozganov.ts";

/** NALOGA-100a: »nedelujoc od HH:MM, vzrok« v ljubljanskem casu in jeziku vmesnika. */
export function opisNedelujocega(n: { od: string; vzrok: string; vzrokEn: string }, jezik = jezikVmesnika()): string {
  const ura = new Date(n.od).toLocaleTimeString(jezik === "en" ? "en-GB" : "sl", { timeZone: "Europe/Ljubljana", hour: "2-digit", minute: "2-digit" });
  return `${t2("mozNedelujoc", jezik)} ${ura}, ${jezik === "en" ? n.vzrokEn : n.vzrok}`;
}

/** NALOGA-42: stikalo »Samodejna izbira možganov po zahtevnosti« (privzeto vklopljeno), prvi model stopnje, poraba po ključu. */
type Stanje = Awaited<ReturnType<typeof izbiraMozganovFn>>;
const STOPNJE = ["preprosto", "srednje", "zahtevno"] as const;
const IME_STOPNJE: Record<(typeof STOPNJE)[number], Beseda2> = { preprosto: "mozPreprosto", srednje: "mozSrednje", zahtevno: "mozZahtevno" };
const BESEDE_PREDNASTAVITVE: Record<Prednastavitev, [Beseda2, Beseda2]> = {
  uravnotezeno: ["mozPredUravnotezeno", "mozPredUravnotezenoOpis"],
  hitro: ["mozPredHitro", "mozPredHitroOpis"],
  varcno: ["mozPredVarcno", "mozPredVarcnoOpis"],
  lokalno: ["mozPredLokalno", "mozPredLokalnoOpis"],
  najmocnejse: ["mozPredNajmocnejse", "mozPredNajmocnejseOpis"],
};

/** Oznaka pod odgovorom: kateri model je odgovoril in zakaj (stopnja). Podatek je z diska, zato samo znani vrednosti. */
export function oznakaMozganov(m: unknown): string | null {
  if (!m || typeof m !== "object") return null;
  const o = m as { model?: unknown; stopnja?: unknown; preklop?: unknown; ponudnik?: unknown };
  if (typeof o.model !== "string" || !STOPNJE.includes(o.stopnja as (typeof STOPNJE)[number])) return null;
  const stopnja = t2(IME_STOPNJE[o.stopnja as (typeof STOPNJE)[number]]);
  return `${t2("mozOdgovoril")} ${o.model.slice(0, 80)} (${t2(vrstaMozganov(o.ponudnik) === "lokalno" ? "mozLokalno" : "mozSvetovalec")}, ${stopnja}${o.preklop === true ? `, ${t2("mozPoPreklopu")}` : ""})`;
}

export function IzbiraMozganovStikalo({ razred }: { razred: string }) {
  const [s, setS] = useState<Stanje | null>(null);
  const [napaka, setNapaka] = useState("");
  // NALOGA-95: med shranjevanjem vrstnega reda gumbi ↑/↓ cakajo (dvojni klik ne povozi prejsnjega), novo mesto se pove bralniku
  const [shranjujem, setShranjujem] = useState(false);
  const [obvestiloVrste, setObvestiloVrste] = useState("");
  useEffect(() => {
    let zivo = true;
    izbiraMozganovFn()
      .then((n) => {
        if (zivo) setS(n);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  async function shrani(data: { samodejno?: boolean; sodelovanje?: boolean; zasebnoLokalno?: boolean; klicTajniceVOblak?: boolean; sprejemTwilioObZasebnem?: boolean; vprasajZasebno?: boolean; stopnja?: string; prvi?: string; veriga?: string[]; prednastavitev?: Prednastavitev }): Promise<boolean> {
    setNapaka("");
    try {
      setS(await nastaviIzbiroMozganovFn({ data }));
      return true;
    } catch {
      setNapaka(t2("mozNapaka"));
      return false;
    }
  }
  if (s === null) return null;
  const ime = (id: string) => s.kandidati.find((k) => k.id === id)?.model ?? id;
  const delezOdst = s.delezLokalnih?.delez == null ? null : Math.round(s.delezLokalnih.delez * 100);
  return (
    <div className="mt-4">
      {delezOdst === null ? null : (
        <p className="text-xs opacity-80" data-delez-lokalnih>
          {t2("mozDelez")} {delezOdst} % ({s.delezLokalnih.lokalno}/{s.delezLokalnih.skupaj})
        </p>
      )}
      <label className={razred}>
        <input type="checkbox" checked={s.samodejno} onChange={(e) => void shrani({ samodejno: e.target.checked })} />
        {t2("mozNaslov")}
      </label>
      <p id="moz-opis" className="mt-1 text-xs text-[var(--color-moss)]">{t2("mozOpis")}</p>
      {/* prednastavitve (zamisel Agent Zero): izvorni radijski gumbi = puscice med moznostmi brez dodatne kode */}
      <fieldset role="radiogroup" className="mt-2" aria-describedby="moz-pred-opis" data-prednastavitve>
        <legend className="text-sm">{t2("mozPrednastavitev")}</legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-5">
          {PREDNASTAVITVE.map((p) => (
            <label key={p} className="flex min-h-11 cursor-pointer flex-col justify-center rounded-lg border border-[var(--color-rule)] px-2 py-1 text-sm has-[:checked]:border-[var(--color-ink)] has-[:checked]:bg-[var(--color-surface)] has-[:focus-visible]:outline has-[:focus-visible]:outline-2">
              <span className="flex items-center gap-2">
                <input type="radio" name="moz-prednastavitev" value={p} checked={s.prednastavitev === p} onChange={() => void shrani({ prednastavitev: p })} />
                {t2(BESEDE_PREDNASTAVITVE[p][0])}
              </span>
              <span className="text-xs text-[var(--color-moss)]">{t2(BESEDE_PREDNASTAVITVE[p][1])}</span>
            </label>
          ))}
        </div>
        <p id="moz-pred-opis" className="mt-1 text-xs text-[var(--color-moss)]">{t2("mozPrednastavitevOpis")}</p>
        {s.prednastavitev === "lokalno" && !s.kandidati.some((k) => k.ponudnik === "custom") ? (
          <p role="status" className="mt-1 text-xs font-semibold">{t2("mozPredLokalnoNi")}</p>
        ) : null}
      </fieldset>
      <label className={`${razred} mt-2`}>
        <input type="checkbox" checked={Boolean((s as { sodelovanje?: boolean }).sodelovanje)} onChange={(e) => void shrani({ sodelovanje: e.target.checked })} />
        {jezikVmesnika() === "en" ? "Allow multi-model collaboration (local + external APIs)" : "Dovoli sodelovanje modelov (lokalni + zunanji API ponudniki)"}
      </label>
      {/* S7 (lastnik 14. 12. 2026): pravilo, izjema za klic v oblak z opozorilom, Twilio kot operater (vidno, ne tiho) */}
      {/* S7 (lastnik 14. 12. 2026): nikoli = pravilo (blokira, ne vprasa); vprasaj = enkrat na nalogo s predogledom; samodejno */}
      <fieldset role="radiogroup" className="mt-2" aria-describedby="moz-nacin-opis">
        <legend className="text-sm">{t2("mozNacin")}</legend>
        <label className={razred}>
          <input type="radio" name="moz-zasebno-nacin" checked={s.zasebnoLokalno} aria-describedby="moz-zasebno-opis" onChange={() => void shrani({ zasebnoLokalno: true, vprasajZasebno: false })} data-zasebno-lokalno data-zasebno-nikoli />
          {t2("mozNikoli")}
        </label>
        <p id="moz-zasebno-opis" className="mt-1 ml-6 text-xs text-[var(--color-moss)]">{t2("mozZasebnoOpis")}</p>
        <label className={razred}>
          <input type="radio" name="moz-zasebno-nacin" checked={!s.zasebnoLokalno && s.vprasajZasebno} onChange={() => void shrani({ zasebnoLokalno: false, vprasajZasebno: true })} data-zasebno-vprasaj />
          {t2("mozVprasaj")}
        </label>
        <label className={razred}>
          <input type="radio" name="moz-zasebno-nacin" checked={!s.zasebnoLokalno && !s.vprasajZasebno} onChange={() => void shrani({ zasebnoLokalno: false, vprasajZasebno: false })} data-zasebno-samodejno />
          {t2("mozSamodejno")}
        </label>
        <p id="moz-nacin-opis" className="mt-1 text-xs text-[var(--color-moss)]">{t2("mozNacinOpis")}</p>
      </fieldset>
      {s.zasebnoLokalno ? (
        <div className="mt-2 ml-6">
          <label className={razred}>
            <input type="checkbox" checked={s.klicTajniceVOblak} aria-describedby="moz-klic-opozorilo" onChange={(e) => void shrani({ klicTajniceVOblak: e.target.checked })} data-klic-v-oblak />
            {t2("mozKlicVOblak")}
          </label>
          <p id="moz-klic-opozorilo" role="note" className="mt-1 text-xs font-semibold">{t2("mozKlicVOblakOpozorilo")}</p>
          <label className={`${razred} mt-2`}>
            <input type="checkbox" checked={s.sprejemTwilioObZasebnem} aria-describedby="moz-twilio-opis" onChange={(e) => void shrani({ sprejemTwilioObZasebnem: e.target.checked })} data-sprejem-twilio />
            {t2("mozTwilio")}
          </label>
          <p id="moz-twilio-opis" className="mt-1 text-xs text-[var(--color-moss)]">{t2("mozTwilioOpis")}</p>
        </div>
      ) : null}
      {s.rocni ? <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("mozRocni")}</p> : null}
      {s.samodejno && !s.rocni && s.kandidati.length > 1 ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {STOPNJE.map((st) => (
            <label key={st} className="flex flex-col gap-1 text-xs">
              <span>
                {t2("mozPrvi")}: {t2(IME_STOPNJE[st])}
              </span>
              <select
                className="rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)] px-2 py-1"
                value={s.prvi[st] ?? ""}
                aria-describedby="moz-opis"
                onChange={(e) => void shrani({ stopnja: st, prvi: e.target.value })}
              >
                <option value="">
                  {t2("mozPrivzeto")} ({ime(s.red[st][0] ?? "")})
                </option>
                {s.kandidati.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.model}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : null}
      {s.veriga.length > 1 ? (
        <div className="mt-3 text-xs">
          <p id="moz-veriga-opis" className="font-medium">{t2("mozVeriga")}</p>
          <p className="text-[var(--color-moss)]">{t2("mozVerigaOpis")}</p>
          <ol className="mt-1 grid gap-1" aria-describedby="moz-veriga-opis">
            {s.veriga.map((k, i) => {
              const premakni = (smer: -1 | 1) => {
                const ids = s.veriga.map((x) => x.id);
                const [x] = ids.splice(i, 1);
                ids.splice(i + smer, 0, x!);
                setShranjujem(true);
                void shrani({ veriga: ids }).then((uspeh) => {
                  setShranjujem(false);
                  if (uspeh) setObvestiloVrste(`${k.model}: ${i + 1 + smer}.`);
                });
              };
              return (
                <li key={k.id} className="flex flex-wrap items-center gap-2">
                  <span>
                    {i + 1}. {k.ponudnik} {k.model}
                    {k.izlocen ? ` - ${t2(k.vzrok === "prijava" ? "mozIzlocenPrijava" : k.vzrok === "dobroimetje" ? "mozIzlocenDobroimetje" : "mozIzlocenKljuc")}` : ""}
                    {k.nedelujoc ? ` - ${opisNedelujocega(k.nedelujoc)}` : ""}
                  </span>
                  <button type="button" className="min-h-11 min-w-11 rounded border border-[var(--color-rule)] px-2 aria-disabled:opacity-50" aria-disabled={i === 0 || shranjujem} aria-label={`${t2("mozVisje")}: ${k.model}`} onClick={() => { if (i > 0 && !shranjujem) premakni(-1); }}>
                    ↑
                  </button>
                  <button type="button" className="min-h-11 min-w-11 rounded border border-[var(--color-rule)] px-2 aria-disabled:opacity-50" aria-disabled={i === s.veriga.length - 1 || shranjujem} aria-label={`${t2("mozNizje")}: ${k.model}`} onClick={() => { if (i < s.veriga.length - 1 && !shranjujem) premakni(1); }}>
                    ↓
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="sr-only" aria-live="polite">
            {obvestiloVrste}
          </p>
          {s.vrstniRedUrejen ? (
            <button type="button" className="mt-1 underline" onClick={() => void shrani({ veriga: [] })}>
              {t2("mozVerigaPrivzeto")}
            </button>
          ) : null}
        </div>
      ) : null}
      {s.poKljucu.length ? (
        <table className="mt-3 w-full text-left text-xs">
          <caption className="text-left font-medium">{t2("mozPoraba")}</caption>
          <thead>
            <tr>
              <th scope="col">{t2("mozKljuc")}</th>
              <th scope="col">{t2("mozKlici")}</th>
              <th scope="col">{t2("mozNapake")}</th>
              <th scope="col">{t2("mozPreklopi")}</th>
              <th scope="col">{t2("mozZetoni")}</th>
            </tr>
          </thead>
          <tbody>
            {s.poKljucu.map((v) => (
              <tr key={`${v.ponudnik}|${v.oznaka}`}>
                <td>
                  {v.ponudnik}
                  {v.oznaka ? ` (${v.oznaka})` : ""}
                </td>
                <td>{v.klici}</td>
                <td>{v.napake}</td>
                <td>{v.preklopi}</td>
                <td>{v.oznaka ? "-" : `${v.vhod}/${v.izhod}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {s.preklopi.length ? (
        <div className="mt-2 text-xs">
          <p className="font-medium">{t2("mozZadnjiPreklopi")}</p>
          <ul>
            {s.preklopi.map((p) => (
              <li key={p.cas}>
                {p.iz} → {p.na}: {p.vzrok}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {napaka ? (
        <p role="alert" className="mt-1 text-xs">
          {napaka}
        </p>
      ) : null}
    </div>
  );
}
