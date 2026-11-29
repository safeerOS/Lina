import { useEffect, useState } from "react";
import { odzivNaPredlogFn, stanjePredlogovFn } from "@/lib/lina/functions.ts";
import type { Predlog } from "@/lib/lina/predlogi.ts";
import { FOKUS } from "@/components/ui-lina.tsx";
import { NAJVEC_PLOSCIC, type IdPloscice } from "./domov-izbira.ts";
import { t2 } from "./besedila.ts";

const vstavi = (s: string, v: Record<string, string>) => Object.entries(v).reduce((a, [k, x]) => a.replace(`{${k}}`, () => x), s);

/**
 * NALOGA-67: osebni predlog na Domovu (najvec eden): »Ta predlog, ker ...« ter »Dodaj«, »Manj takih« in »Ne predlagaj vec«.
 * Izracuna ga streznik iz lokalnega profila (samo stevila obiskov); izklopljena kategorija = nic.
 */
export function PredlogDomov({ pripete, dovoljene, imePloscice, imeZaslona, onDodaj }: {
  pripete: IdPloscice[];
  /** Ploscice zaslonov, ki so v tem nacinu vidni (skrit zaslon se ne predlaga). */
  dovoljene: IdPloscice[];
  imePloscice: (id: IdPloscice) => string;
  /** Ime zaslona v meniju (za razlog: »ker ste Zapiske odprli ...«). */
  imeZaslona: (stran: string) => string;
  onDodaj: (id: IdPloscice) => void;
}) {
  const [predlog, setPredlog] = useState<Predlog | null>(null);
  const [zaposlen, setZaposlen] = useState(false);
  const kljuc = `${pripete.join(",")}|${dovoljene.join(",")}`;
  useEffect(() => {
    let zivo = true;
    stanjePredlogovFn({ data: { pripete, dovoljene } })
      .then((s) => {
        if (zivo) setPredlog(s.predlog);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, [kljuc]);
  if (!predlog || !dovoljene.includes(predlog.ploscica)) return null;
  const ime = imePloscice(predlog.ploscica);
  const zaslon = imeZaslona(predlog.stran);
  const poln = pripete.length >= NAJVEC_PLOSCIC;
  async function odziv(o: "manj" | "nikoli") {
    setZaposlen(true);
    try {
      setPredlog((await odzivNaPredlogFn({ data: { odziv: o, ploscica: predlog!.ploscica, pripete, dovoljene } })).predlog);
    } catch {
      /* predlog ostane; napaka ne zrusi Domova */
    } finally {
      setZaposlen(false);
    }
  }
  return (
    <aside className="lina-osebni-predlog" aria-labelledby="lina-osebni-predlog-naslov" aria-live="polite">
      {/* en odstavek: pri 1366x768 kartica ne sme seci pod spodnjo vrstico z ukazom (meritev) */}
      <p className="lina-osebni-predlog-ker">
        <strong id="lina-osebni-predlog-naslov" className="lina-osebni-predlog-naslov">{vstavi(t2("prdBesedilo"), { p: ime })}</strong>{" "}
        {vstavi(t2("prdKer"), { s: zaslon, d: String(predlog.dni), n: String(predlog.obiskov) })}
        {poln ? ` ${t2("prdPolno")}` : null}
      </p>
      <div className="lina-osebni-predlog-gumbi">
        {poln ? null : (
          <button type="button" className={`lina-gumb-majhen ${FOKUS}`} disabled={zaposlen} onClick={() => onDodaj(predlog.ploscica)}>
            {t2("prdDodaj")}
          </button>
        )}
        <button type="button" className={`lina-gumb-majhen ${FOKUS}`} disabled={zaposlen} onClick={() => void odziv("manj")}>
          {t2("prdManj")}
        </button>
        <button type="button" className={`lina-gumb-majhen ${FOKUS}`} disabled={zaposlen} aria-label={`${t2("prdNikoli")}: ${ime}`} onClick={() => void odziv("nikoli")}>
          {t2("prdNikoli")}
        </button>
      </div>
    </aside>
  );
}
