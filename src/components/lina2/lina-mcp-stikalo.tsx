import { useEffect, useId, useRef, useState } from "react";
import { linaMcpFn, nastaviLinaMcpFn } from "@/lib/lina/functions.ts";
import { t2, type Beseda2 } from "./besedila.ts";

type Stanje = Awaited<ReturnType<typeof linaMcpFn>>;
type Ukaz = { vklop: boolean; novZeton?: true };
const NAPAKE: Record<string, Beseda2> = { windows: "mcpNapakaWindows", skripta: "mcpNapakaSkripta", pot: "mcpNapakaPot", vticnica: "mcpNapakaVticnica", geslo: "mcpNapakaGeslo" };
const PROGRAMI = [["claude", "Claude Code", ".mcp.json"], ["codex", "Codex", "~/.codex/config.toml"], ["cursor", "Cursor", "~/.cursor/mcp.json"]] as const;

/** Prikaz brez stanja (preizkus ga klice neposredno). */
export function LinaMcpPogled({ id, st, zaposlen, sporocilo, napaka, onUkaz, onKopiraj }: {
  id: string; st: Stanje; zaposlen: boolean; sporocilo: string; napaka: string; onUkaz: (u: Ukaz) => void; onKopiraj: (besedilo: string, program: string) => void;
}) {
  const opozorilo = napaka || (st.koda ? t2(NAPAKE[st.koda] ?? "mcpNapaka") : "");
  return (
    <div className="text-sm">
      <label className="izbira font-semibold">
        <input type="checkbox" checked={st.vklopljen} disabled={!st.naVoljo && !st.vklopljen} aria-disabled={zaposlen || undefined} aria-describedby={id} onChange={(e) => onUkaz({ vklop: e.target.checked })} />
        {t2("mcpNaslov")}
      </label>
      <p id={id} className="mt-1 text-xs text-[var(--color-moss)]">{t2("mcpOpis")}</p>
      {st.nastavitve ? (
        <div className="mt-2 flex flex-col gap-3">
          <p className="text-xs">{t2("mcpNastavitve")}</p>
          {PROGRAMI.map(([kljuc, program, datoteka]) => (
            <div key={kljuc} className="grid gap-1">
              <p id={`${id}-${kljuc}`} className="text-xs font-semibold">{program} <code>{datoteka}</code></p>
              <pre tabIndex={0} role="group" aria-labelledby={`${id}-${kljuc}`} className="overflow-x-auto rounded border border-[var(--color-rule)] p-2 text-xs">{st.nastavitve![kljuc]}</pre>
              <button type="button" className="lina-gumb-majhen self-start justify-self-start" onClick={() => onKopiraj(st.nastavitve![kljuc], program)}>{t2("mcpKopiraj").replace("{program}", program)}</button>
            </div>
          ))}
          <button type="button" className="lina-gumb-majhen self-start" aria-disabled={zaposlen || undefined} aria-describedby={`${id}-nov`} onClick={() => { if (window.confirm(t2("mcpNovZetonVprasanje"))) onUkaz({ vklop: true, novZeton: true }); }}>{t2("mcpNovZeton")}</button>
          <p id={`${id}-nov`} className="text-xs text-[var(--color-moss)]">{t2("mcpNovZetonOpis")}</p>
        </div>
      ) : null}
      <p role="status" className="mt-1 text-xs">{sporocilo}</p>
      {opozorilo ? <p role={st.naVoljo || napaka ? "alert" : "note"} className="mt-1 text-xs text-[var(--color-signal)]">{opozorilo}</p> : null}
    </div>
  );
}

/** F6: stikalo za Lina MCP (privzeto izklopljeno). Zeton ostane na strezniku; sem pride samo stanje in vnos brez zetona. */
export function LinaMcpStikalo() {
  const [st, setSt] = useState<Stanje | null>(null);
  const [zaposlen, setZaposlen] = useState(false);
  const [sporocilo, setSporocilo] = useState("");
  const [napaka, setNapaka] = useState("");
  const id = useId();
  const zivo = useRef(true);
  useEffect(() => {
    zivo.current = true;
    linaMcpFn().then((n) => { if (zivo.current) setSt(n); }).catch(() => undefined);
    return () => { zivo.current = false; };
  }, []);
  async function ukaz(u: Ukaz) {
    if (zaposlen) return; // med zahtevkom aria-disabled, ne disabled: tipkovnica ne izgubi fokusa
    setSporocilo("");
    setNapaka("");
    setZaposlen(true);
    try {
      const n = await nastaviLinaMcpFn({ data: u });
      if (!zivo.current) return;
      setSt(n);
      if (u.novZeton && n.vklopljen) setSporocilo(t2("mcpNovZetonNarejen"));
    } catch {
      if (zivo.current) setNapaka(t2("mcpNapaka"));
    } finally {
      if (zivo.current) setZaposlen(false);
    }
  }
  async function kopiraj(besedilo: string, program: string) {
    setSporocilo("");
    setNapaka("");
    try {
      await navigator.clipboard.writeText(besedilo);
      setSporocilo(t2("mcpKopirano").replace("{program}", program));
    } catch {
      setNapaka(t2("mcpKopiranjeNapaka"));
    }
  }
  if (!st) return null;
  return <LinaMcpPogled id={id} st={st} zaposlen={zaposlen} sporocilo={sporocilo} napaka={napaka} onUkaz={(u) => void ukaz(u)} onKopiraj={(b, p) => void kopiraj(b, p)} />;
}
