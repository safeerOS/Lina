import { useEffect, useState } from "react";
import { izbrisiEnotoLHFn, izbrisiVseLHFn, nastaviUcenjeLHFn, stanjeUcenjaLHFn } from "@/lib/lina/functions.ts";
import type { StanjeUcenjaLH } from "@/lib/lina/ucenje-lh-vrata.server.ts";
import { vstavi } from "@/lib/lina/ui-videz.ts";
import { t2 } from "./besedila.ts";

/** Izbris vsega z enim vprasanjem prej (z dodatkom in brez njega). */
function IzbrisVsega({ vprasanje, potrdi, onPotrdi, onIzbrisi }: { vprasanje: string; potrdi: boolean; onPotrdi: (v: boolean) => void; onIzbrisi: () => void }) {
  return potrdi ? (
    <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      {vprasanje}
      <button type="button" className="rounded-full px-3 py-1 text-[var(--color-signal)] hover:bg-[var(--color-surface)]" onClick={onIzbrisi}>
        {t2("spominDa")}
      </button>
      <button type="button" className="rounded-full px-3 py-1 hover:bg-[var(--color-surface)]" onClick={() => onPotrdi(false)}>
        {t2("spominNe")}
      </button>
    </p>
  ) : (
    <button type="button" className="mt-2 rounded-full px-3 py-1 text-xs text-[var(--color-signal)] hover:bg-[var(--color-surface)]" onClick={() => onPotrdi(true)}>
      {t2("lhIzbrisiVse")}
    </button>
  );
}

/** Dodatka ni (ni namescen, nevarna mapa, Windows): vzrok, kaj je ostalo shranjeno in kje, ter izbris te datoteke. */
export function UcenjeBrezDodatka({ s, potrdi, sporocilo, onPotrdi, onIzbrisi }: { s: Pick<StanjeUcenjaLH, "vzrok" | "shranjeno" | "ostankov" | "mapa">; potrdi: boolean; sporocilo: string; onPotrdi: (v: boolean) => void; onIzbrisi: () => void }) {
  return (
    <div className="mt-4">
      <p className="text-xs text-[var(--color-moss)]">{t2(s.vzrok === "nevarna-mapa" ? "lhNevarno" : s.vzrok === "ni-podprto" ? "lhNiPodprto" : "lhNiDodatka")}</p>
      {s.shranjeno ? (
        <>
          <p className="mt-1 break-words text-xs">{vstavi(t2("lhShranjeno"), { n: s.shranjeno.enot, pot: s.shranjeno.pot })}</p>
          <IzbrisVsega vprasanje={t2("lhPotrdiBrez")} potrdi={potrdi} onPotrdi={onPotrdi} onIzbrisi={onIzbrisi} />
        </>
      ) : null}
      {s.ostankov ? <p className="mt-1 break-words text-xs">{t2("lhOstankov")}: {s.ostankov} ({s.mapa})</p> : null}
      {sporocilo ? <p role="status" className="mt-1 text-xs text-[var(--color-brass)]">{sporocilo}</p> : null}
    </div>
  );
}

/**
 * Stikalo v Nastavitvah: ucenje postopkov (samostojen dodatek lina-ucenje-lh; lastnik 25. 11. 2026: privzeto vklopljeno). Seznam ucnih enot
 * s koraki (vidno), izbris posamezne ali vseh. Brez dodatka, ob okvari ali nevarni mapi kartica pove vzrok. Lastna koda Safeer.
 */
export function UcenjeLHStikalo({ razred }: { razred: string }) {
  const [s, setS] = useState<StanjeUcenjaLH | null>(null);
  const [okvara, setOkvara] = useState(false);
  const [potrdi, setPotrdi] = useState(false);
  const [sporocilo, setSporocilo] = useState("");
  useEffect(() => {
    let zivo = true;
    stanjeUcenjaLHFn()
      .then((n) => {
        if (zivo) setS(n);
      })
      .catch(() => {
        if (zivo) setOkvara(true);
      });
    return () => {
      zivo = false;
    };
  }, []);
  async function izvedi(delo: () => Promise<StanjeUcenjaLH>, ok = "", izbrisVsega = false) {
    setSporocilo("");
    setPotrdi(false);
    try {
      const n = await delo();
      setS(n);
      setSporocilo(izbrisVsega && n.ostankov !== 0 ? t2("lhIzbrisNepopoln") : ok);
    } catch {
      setSporocilo(t2(izbrisVsega ? "lhIzbrisNepopoln" : "lhNapaka"));
    }
  }
  if (s === null) return okvara ? <p className="mt-4 text-xs text-[var(--color-moss)]" role="status">{t2("lhOkvara")}</p> : null;
  const izbrisiVse = () => void izvedi(() => izbrisiVseLHFn(), t2("lhIzbrisano"), true);
  if (!s.naVoljo) return <UcenjeBrezDodatka s={s} potrdi={potrdi} sporocilo={sporocilo} onPotrdi={setPotrdi} onIzbrisi={izbrisiVse} />;
  return (
    <div className="mt-4">
      <label className={razred}>
        <input type="checkbox" checked={s.vklopljen} onChange={(e) => void izvedi(() => nastaviUcenjeLHFn({ data: { vklop: e.target.checked } }))} />
        {t2("lhNaslov")}
      </label>
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("lhOpis")}</p>
      {s.neberljivo ? <p className="mt-1 text-xs">{t2("lhNeberljivo")}</p> : null}
      {s.enote.length === 0 ? <p className="mt-1 text-xs">{t2("lhPrazno")}</p> : null}
      {s.izkusenj > 0 ? <p className="mt-1 text-xs">{t2("lhIzkusenj")}: {s.izkusenj}</p> : null}
      {s.ostankov ? <p className="mt-1 text-xs">{t2("lhOstankov")}: {s.ostankov}</p> : null}
      <ul className="mt-1 grid gap-1 text-xs">
        {s.enote.map((e) => (
          <li key={e.id} className="flex items-start gap-2">
            <details className="min-w-0 flex-1">
              <summary className="cursor-pointer">
                {e.naslov} ({e.znanih}/{e.korakov} {t2("lhPreverjenih")})
              </summary>
              <ol className="ml-5 mt-1 list-decimal">
                {e.koraki.map((k, i) => (
                  <li key={i}>{k}</li>
                ))}
              </ol>
            </details>
            <button
              type="button"
              aria-label={`${t2("lhIzbrisi")}: ${e.naslov}`}
              className="shrink-0 rounded-full px-3 py-1 text-[var(--color-signal)] hover:bg-[var(--color-surface)]"
              onClick={() => void izvedi(() => izbrisiEnotoLHFn({ data: { id: e.id } }), t2("lhIzbrisano"))}
            >
              {t2("lhIzbrisi")}
            </button>
          </li>
        ))}
      </ul>
      {s.enote.length > 0 || s.izkusenj > 0 || s.ostankov ? <IzbrisVsega vprasanje={t2("lhPotrdi")} potrdi={potrdi} onPotrdi={setPotrdi} onIzbrisi={izbrisiVse} /> : null}
      {sporocilo ? (
        <p role="status" className="mt-1 text-xs text-[var(--color-brass)]">
          {sporocilo}
        </p>
      ) : null}
    </div>
  );
}
