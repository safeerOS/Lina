import { useEffect, useId, useRef, useState } from "react";
import { linaMcpFn, nastaviLinaMcpFn } from "@/lib/lina/functions.ts";
import { t2, type Beseda2 } from "./besedila.ts";

type Stanje = Awaited<ReturnType<typeof linaMcpFn>>;
type Ukaz = { vklop: boolean; novZeton?: true };
/** Dva kljuca, nikoli vec: bralni (samo stanje naloge) in kljuc za dejanja. Vklop, nov zeton in stopnja opazovanja ostanejo v Lini. */
export type KljucMcp = "branje" | "dejanja";
/** Privzeto bralni kljuc; vnosi kljuca za dejanja se pokazejo sele po izrecni izbiri. */
export const PRIVZETI_KLJUC: KljucMcp = "branje";
const IME_KLJUCA = { branje: "mcpKljucBranje", dejanja: "mcpKljucDejanja" } as const;
/** Sporocilo stikala; `kljuc` = kljuc, za katerega velja (kopiranje vnosa): ob drugem izbranem kljucu se ne pokaze. */
export type SporociloMcp = { besedilo: string; kljuc?: KljucMcp };
const KLJUCI = [["branje", "mcpKljucBranje", "mcpKljucBranjeOpis"], ["dejanja", "mcpKljucDejanja", "mcpKljucDejanjaOpis"]] as const;
const NAPAKE: Record<string, Beseda2> = { windows: "mcpNapakaWindows", skripta: "mcpNapakaSkripta", pot: "mcpNapakaPot", vticnica: "mcpNapakaVticnica", geslo: "mcpNapakaGeslo" };
const PROGRAMI = [["claude", "Claude Code", ".mcp.json"], ["codex", "Codex", "~/.codex/config.toml"], ["cursor", "Cursor", "~/.cursor/mcp.json"]] as const;

/** Prikaz brez stanja (preizkus ga klice neposredno). */
export function LinaMcpPogled({ id, st, zaposlen, sporocilo, napaka, kljuc, onKljuc, onUkaz, onKopiraj }: {
  id: string; st: Stanje; zaposlen: boolean; sporocilo: SporociloMcp; napaka: string; kljuc: KljucMcp; onKljuc: (k: KljucMcp) => void; onUkaz: (u: Ukaz) => void;
  /** kljuc = kljuc, katerega vnos je kopiran (izbrani, ne nujno stanje izbire: brez bralnega kljuca je to kljuc za dejanja) */
  onKopiraj: (besedilo: string, program: string, kljuc: KljucMcp) => void;
}) {
  const opozorilo = napaka || (st.koda ? t2(NAPAKE[st.koda] ?? "mcpNapaka") : "");
  // bralni kljuc se ni izdan (stara nastavitev): ostane samo kljuc za dejanja, brez izbire
  const izbran: KljucMcp = st.nastavitveBranja ? kljuc : "dejanja";
  const vnosi = izbran === "branje" ? st.nastavitveBranja : st.nastavitve;
  const imeKljuca = t2(IME_KLJUCA[izbran]);
  return (
    <div className="text-sm">
      <label className="izbira font-semibold">
        <input type="checkbox" checked={st.vklopljen} disabled={!st.naVoljo && !st.vklopljen} aria-disabled={zaposlen || undefined} aria-describedby={id} onChange={(e) => onUkaz({ vklop: e.target.checked })} />
        {t2("mcpNaslov")}
      </label>
      <p id={id} className="mt-1 text-xs text-[var(--color-moss)]">{t2("mcpOpis")}</p>
      {st.nastavitve && vnosi ? (
        <div className="mt-2 flex flex-col gap-3">
          {st.nastavitveBranja ? (
            // izvorni radijski gumbi: puscice med kljucema, fokus in oznaka brez dodatne kode; bralni je prvi in privzet
            <fieldset role="radiogroup" className="grid gap-1">
              <legend className="text-xs font-semibold">{t2("mcpKljuci")}</legend>
              {KLJUCI.map(([k, ime, opis]) => (
                <div key={k}>
                  <label className="izbira"><input type="radio" name={`${id}-kljuc`} value={k} checked={izbran === k} aria-describedby={`${id}-kljuc-${k}`} onChange={() => onKljuc(k)} />{t2(ime)}</label>
                  <p id={`${id}-kljuc-${k}`} className="text-xs text-[var(--color-moss)]">{t2(opis)}</p>
                </div>
              ))}
              <p className="text-xs">{t2("mcpKljucMeja")}</p>
            </fieldset>
          ) : (
            <p className="text-xs"><strong>{t2("mcpKljucDejanja")}</strong>: {t2("mcpKljucDejanjaOpis")}</p>
          )}
          <p className="text-xs">{t2("mcpNastavitve")}</p>
          {PROGRAMI.map(([kljuc, program, datoteka]) => (
            <div key={kljuc} className="grid gap-1">
              <p id={`${id}-${kljuc}`} className="text-xs font-semibold">{program}, {imeKljuca} <code>{datoteka}</code></p>
              <pre tabIndex={0} role="group" aria-labelledby={`${id}-${kljuc}`} className="overflow-x-auto rounded border border-[var(--color-rule)] p-2 text-xs">{vnosi[kljuc]}</pre>
              <button type="button" className="lina-gumb-majhen self-start justify-self-start" onClick={() => onKopiraj(vnosi[kljuc], program, izbran)}>{t2("mcpKopiraj").replace("{program}", program)}</button>
            </div>
          ))}
          <button type="button" className="lina-gumb-majhen self-start" aria-disabled={zaposlen || undefined} aria-describedby={`${id}-nov`} onClick={() => { if (window.confirm(t2("mcpNovZetonVprasanje"))) onUkaz({ vklop: true, novZeton: true }); }}>{t2("mcpNovZeton")}</button>
          <p id={`${id}-nov`} className="text-xs text-[var(--color-moss)]">{t2("mcpNovZetonOpis")}</p>
        </div>
      ) : null}
      <p role="status" className="mt-1 text-xs">{!sporocilo.kljuc || sporocilo.kljuc === izbran ? sporocilo.besedilo : ""}</p>
      {opozorilo ? <p role={st.naVoljo || napaka ? "alert" : "note"} className="mt-1 text-xs text-[var(--color-signal)]">{opozorilo}</p> : null}
    </div>
  );
}

/** F6: stikalo za Lina MCP (privzeto izklopljeno). Zeton ostane na strezniku; sem pride samo stanje in vnos brez zetona. */
export function LinaMcpStikalo() {
  const [st, setSt] = useState<Stanje | null>(null);
  const [zaposlen, setZaposlen] = useState(false);
  const [sporocilo, setSporocilo] = useState<SporociloMcp>({ besedilo: "" });
  const [napaka, setNapaka] = useState("");
  const [kljuc, setKljuc] = useState<KljucMcp>(PRIVZETI_KLJUC);
  const id = useId();
  const zivo = useRef(true);
  useEffect(() => {
    zivo.current = true;
    linaMcpFn().then((n) => { if (zivo.current) setSt(n); }).catch(() => undefined);
    return () => { zivo.current = false; };
  }, []);
  async function ukaz(u: Ukaz) {
    if (zaposlen) return; // med zahtevkom aria-disabled, ne disabled: tipkovnica ne izgubi fokusa
    setSporocilo({ besedilo: "" });
    setNapaka("");
    setZaposlen(true);
    try {
      const n = await nastaviLinaMcpFn({ data: u });
      if (!zivo.current) return;
      setSt(n);
      if (u.novZeton && n.vklopljen) setSporocilo({ besedilo: t2("mcpNovZetonNarejen") });
    } catch {
      if (zivo.current) setNapaka(t2("mcpNapaka"));
    } finally {
      if (zivo.current) setZaposlen(false);
    }
  }
  async function kopiraj(besedilo: string, program: string, k: KljucMcp) {
    setSporocilo({ besedilo: "" });
    setNapaka("");
    try {
      await navigator.clipboard.writeText(besedilo);
      setSporocilo({ besedilo: t2("mcpKopirano").replace("{program}", program).replace("{kljuc}", t2(IME_KLJUCA[k])), kljuc: k });
    } catch {
      setNapaka(t2("mcpKopiranjeNapaka"));
    }
  }
  // zamenjava kljuca pobrise sporocilo o kopiranju in napako kopiranja (veljala sta za prejsnji kljuc)
  function izberiKljuc(k: KljucMcp) {
    setKljuc(k);
    setSporocilo({ besedilo: "" });
    setNapaka("");
  }
  if (!st) return null;
  return <LinaMcpPogled id={id} st={st} zaposlen={zaposlen} sporocilo={sporocilo} napaka={napaka} kljuc={kljuc} onKljuc={izberiKljuc} onUkaz={(u) => void ukaz(u)} onKopiraj={(b, p, k) => void kopiraj(b, p, k)} />;
}
