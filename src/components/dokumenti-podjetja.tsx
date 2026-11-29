import { useEffect, useId, useState } from "react";
import { FOKUS } from "@/components/ui-lina.tsx";
import { besedaDokumentov as b } from "@/lib/lina/dokumenti-besedila.ts";
import { dokumentiFn, nastaviDokumenteFn } from "@/lib/lina/functions.ts";

type Stanje = { vklopljen: boolean; mapa: string; datotek: number };

/** Naloga 56: stikalo (privzeto vklopljeno) in mapa dokumentov, po katerih asistentka isce odgovor z virom. */
export function DokumentiPodjetja() {
  const [s, setS] = useState<Stanje | null>(null);
  const [mapa, setMapa] = useState("");
  const [sporocilo, setSporocilo] = useState("");
  const [dela, setDela] = useState(false);
  const idMape = useId();
  useEffect(() => {
    let zivo = true;
    dokumentiFn()
      .then((n) => {
        if (!zivo) return;
        setS(n);
        setMapa(n.mapa);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  async function shrani(vnos: { vklop?: boolean; mapa?: string }) {
    setSporocilo("");
    setDela(true);
    try {
      const n = await nastaviDokumenteFn({ data: vnos });
      setS(n);
      setMapa(n.mapa);
      setSporocilo(b("shranjeno"));
    } catch {
      setSporocilo(b("napaka"));
    } finally {
      setDela(false);
    }
  }
  if (s === null) return null;
  return (
    <div className="mt-3 grid gap-2">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={s.vklopljen} disabled={dela} onChange={(e) => void shrani({ vklop: e.target.checked })} />
        {b("naslov")}
      </label>
      <p className="text-xs text-[var(--color-moss)]">{b("opis")}</p>
      <label htmlFor={idMape} className="text-xs">
        {b("mapa")}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={idMape}
          type="text"
          value={mapa}
          disabled={dela || !s.vklopljen}
          onChange={(e) => setMapa(e.target.value)}
          className={`${FOKUS} min-w-64 flex-1 rounded-full bg-[var(--color-surface)] px-4 py-2 text-sm`}
        />
        <button type="button" disabled={dela || !s.vklopljen} onClick={() => void shrani({ mapa })} className={`${FOKUS} rounded-full bg-[var(--color-surface)] px-4 py-2 text-sm`}>
          {b("shrani")}
        </button>
        {s.mapa ? (
          <button type="button" disabled={dela} onClick={() => void shrani({ mapa: "" })} className={`${FOKUS} rounded-full px-4 py-2 text-sm`}>
            {b("odstrani")}
          </button>
        ) : null}
      </div>
      <p className="text-xs">{s.mapa ? `${s.datotek} ${b("datotek")}` : b("brezMape")}</p>
      {sporocilo ? (
        <p role="status" className="text-xs text-[var(--color-brass)]">
          {sporocilo}
        </p>
      ) : null}
    </div>
  );
}
