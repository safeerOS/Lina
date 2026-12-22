import { useState } from "react";
import { osnutekKlica, type VrstaAkcije } from "@/lib/lina/akcija-klica.ts";
import { koledarDodajFn, koledarSeznamFn } from "@/lib/lina/functions.ts";
import { prostiTermini, razberiCas, uraBesedilo } from "@/lib/lina/koledar.ts";
import { datumDanes } from "@/lib/lina/ui-videz.ts";
import type { NastavitveUrnika } from "@/lib/lina/urnik.ts";
import { t2, type Beseda2 } from "./besedila.ts";
import { DOGODEK_KOLEDAR } from "./pogovor.tsx";

export const OZNAKA_AKCIJE: Record<VrstaAkcije, Beseda2> = { narocilo: "kliciAkcijaNarocilo", povprasevanje: "kliciAkcijaPovprasevanje", "povratni-klic": "kliciAkcijaPovratni", sporocilo: "kliciAkcijaSporocilo" };

const GUMB = "inline-flex min-h-11 items-center rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors bg-[var(--color-sheet)] text-[var(--color-ink)] hover:bg-[var(--color-rule)] disabled:opacity-60";
const termin = (cas: string) => { const d = razberiCas(cas); return d ? `${datumDanes(d)}, ${uraBesedilo(cas)}` : cas; };

/** T5-T7: naslednji korak po klicu. Osnutek gre v ukazno polje (poslje ga lastnik), opomnik za povratni klic nastane s klikom na prost termin. */
export function DejanjaKlica({ kdo, telefon, cas, sporocilo, povratni, pravila, onVAsistentko }: {
  kdo: string;
  telefon: string;
  cas: string;
  sporocilo: string;
  povratni: boolean;
  pravila: NastavitveUrnika;
  onVAsistentko?: (besedilo: string) => void;
}) {
  const [termini, setTermini] = useState<string[] | "berem" | null>(null);
  const [zaposlen, setZaposlen] = useState(false);
  const [izid, setIzid] = useState<{ napaka: boolean; besedilo: string } | null>(null);
  function opomni() {
    if (termini !== null) return setTermini(null);
    setIzid(null);
    setTermini("berem");
    void koledarSeznamFn()
      .then((zapisi) => setTermini(prostiTermini(zapisi, pravila, new Date())))
      .catch(() => { setTermini(null); setIzid({ napaka: true, besedilo: t2("kliciTerminiNapaka") }); });
  }
  function dodaj(kdaj: string) {
    setZaposlen(true);
    setIzid(null);
    const naslov = t2("kliciOpomnikNaslov").replace("{kdo}", () => [kdo, telefon].filter((x, i, a) => x && a.indexOf(x) === i).join(", ")).slice(0, 200);
    void koledarDodajFn({ data: { vrsta: "opomnik", naslov, cas: kdaj } })
      .then((r) => {
        if (!r.ok) throw new Error("ni zapisano");
        window.dispatchEvent(new Event(DOGODEK_KOLEDAR));
        setTermini(null);
        setIzid({ napaka: false, besedilo: t2("kliciOpomnikDodan").replace("{cas}", () => termin(kdaj)) });
      })
      .catch(() => setIzid({ napaka: true, besedilo: t2("kliciOpomnikNapaka") }))
      .finally(() => setZaposlen(false));
  }
  if (!povratni && !(onVAsistentko && sporocilo)) return null;
  return (
    <div className="mt-3 flex flex-col gap-2" data-dejanja-klica="">
      <div className="flex flex-wrap gap-2">
        {onVAsistentko && sporocilo ? <button type="button" className={GUMB} onClick={() => onVAsistentko(osnutekKlica({ kdo, cas, sporocilo }, t2("kliciOsnutek")))}>{t2("kliciVAsistentki")}</button> : null}
        {povratni ? <button type="button" className={GUMB} aria-expanded={termini !== null} onClick={opomni}>{t2("kliciOpomni")}</button> : null}
      </div>
      {termini === "berem" ? <p role="status" className="text-xs text-[var(--color-moss)]">{t2("kliciTerminiBerem")}</p>
        : termini?.length === 0 ? <p role="status" className="text-xs text-[var(--color-moss)]">{t2("kliciTerminiNi")}</p>
        : termini ? (
          <div role="group" aria-label={t2("kliciTermini")}>
            <p className="text-xs text-[var(--color-moss)]">{t2("kliciTermini")}</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {termini.map((x) => <button key={x} type="button" disabled={zaposlen} className={GUMB} onClick={() => dodaj(x)}>{termin(x)}</button>)}
            </div>
          </div>
        ) : null}
      {izid ? <p role={izid.napaka ? "alert" : "status"} className={`text-xs ${izid.napaka ? "text-[var(--color-signal)]" : "text-[var(--color-ink)]"}`}>{izid.besedilo}</p> : null}
    </div>
  );
}
